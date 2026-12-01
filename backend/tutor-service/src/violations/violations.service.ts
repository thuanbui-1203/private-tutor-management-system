import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  enqueueEvent,
  periodOf,
  recordChange,
  todayInVietnam,
  type AuthUser,
  type SqlExecutor,
} from '@tms/common';
import {
  EXPLANATION_DAYS,
  GRADING_DUE_DAYS,
  LATE_START_MINUTES,
  LEAVE_NOTICE_HOURS,
  NOTES_DUE_HOURS,
  leaveOrAbsence,
  raisesDismissal,
  tutorCode,
  violationRule,
  type EventEnvelope,
} from '@tms/contracts';
import { z } from 'zod';
import type {
  Prisma,
  TutorViolation,
  ViolationSeverity,
  ViolationStatus,
  ViolationType,
} from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ProfilesService } from '../profiles/profiles.service';

type Tx = Prisma.TransactionClient;
const exec = (tx: Tx) => tx as unknown as SqlExecutor;
const asTx = (sql: SqlExecutor) => sql as unknown as Tx;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/**
 * Detection looks back this far: a replayed SessionChanged of an older Session (a backfill, a
 * redelivery) never records a violation the Tutor could not have been warned about.
 */
export const DETECTION_LOOKBACK_DAYS = 7;

const VIOLATION_TYPES = [
  'LATE_START',
  'EARLY_END',
  'NOTES_MISSING',
  'HOMEWORK_UNGRADED',
  'LATE_CANCEL',
  'PAID_LEAVE',
  'UNEXCUSED_ABSENCE',
  'ATTITUDE',
  'ABANDON_CLASS',
  'QUIT',
] as const;

/** POST /tutors/{id}/violations (Staff, Admin): any kind, usually one the system cannot see. */
export const RecordInput = z.object({
  type: z.enum(VIOLATION_TYPES),
  /** Local date it happened on; today when absent. */
  date: z.iso.date().optional(),
  detail: z.string().trim().min(1).max(500),
  sessionId: z.uuid().optional(),
  classId: z.uuid().optional(),
});
export type RecordInput = z.infer<typeof RecordInput>;

export const ExplainInput = z.object({ explanation: z.string().trim().min(1).max(1000) });
export type ExplainInput = z.infer<typeof ExplainInput>;

export const DecisionInput = z.object({
  accept: z.boolean(),
  note: z.string().trim().max(500).nullable().default(null),
});
export type DecisionInput = z.infer<typeof DecisionInput>;

export const DismissalInput = z.object({
  /** true: dismiss the Tutor (their account was disabled first, BR-CL-08); false: keep them. */
  dismiss: z.boolean(),
  note: z.string().trim().min(1).max(500),
});
export type DismissalInput = z.infer<typeof DismissalInput>;

export const ViolationQuery = z.object({
  q: z.string().trim().max(100).optional(),
  severity: z.enum(['LIGHT', 'LEAVE', 'HEAVY']).optional(),
  status: z
    .enum(['AWAITING_EXPLANATION', 'PENDING_REVIEW', 'ACCEPTED', 'REJECTED', 'AUTO_PENALIZED'])
    .optional(),
  tutorId: z.uuid().optional(),
  /** Accounts whose e-mail matched the search (GET /users?q=), as on Duyệt gia sư. */
  orIds: z
    .string()
    .optional()
    .transform((s) => (s ? s.split(',').filter((x) => z.uuid().safeParse(x).success) : [])),
});
export type ViolationQuery = z.infer<typeof ViolationQuery>;

export interface NewViolation {
  tutorId: string;
  type: ViolationType;
  occurredAt: Date;
  detail: string;
  sessionId?: string | null;
  classId?: string | null;
  /** Auto-detected: `<TYPE>:<source id>`; recording the same one again does nothing. */
  sourceKey?: string;
  recordedBy?: AuthUser;
}

/** A dismissal alert stays up until the Admin decides, unless the explanation was accepted. */
const alertOpen = (v: Pick<TutorViolation, 'outcome' | 'status' | 'dismissal'>) =>
  raisesDismissal(v.outcome) && v.status !== 'ACCEPTED' && v.dismissal === null;

const minutesBetween = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / MINUTE);

/**
 * Tutor violations (docs/11 §5, S4): detection from the Session facts and homework, recording by
 * hand, the Tutor's explanation within 3 days, the Admin's decision, the penalty taken from that
 * month's pay (TutorPenaltyApplied) and the dismissal alert, which the Admin always confirms.
 */
@Injectable()
export class ViolationsService {
  private readonly logger = new Logger(ViolationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly profiles: ProfilesService,
  ) {}

  // ---------------------------------------------------------------- recording

  /**
   * Records one violation inside `tx`. Its occurrence is counted under a per-Tutor lock: the
   * earlier ones of the same type that were not ACCEPTED (all time; a leave: that month), plus
   * one. A leave beyond PAID_LEAVES_PER_MONTH in a month becomes an UNEXCUSED_ABSENCE. Returns
   * null for a Tutor not hired (nothing to record) or a source already recorded.
   */
  async record(tx: Tx, v: NewViolation, now = new Date()): Promise<TutorViolation | null> {
    await tx.$executeRawUnsafe(
      `SELECT pg_advisory_xact_lock(hashtext('violations:' || $1))`,
      v.tutorId,
    );
    const profile = await tx.tutorProfile.findUnique({
      where: { tutorId: v.tutorId },
      select: { codeNumber: true },
    });
    if (!profile?.codeNumber) {
      if (v.recordedBy) {
        throw new ConflictException({ message: 'the tutor is not hired', code: 'NOT_HIRED' });
      }
      return null;
    }
    if (v.sourceKey) {
      const seen = await tx.tutorViolation.findUnique({ where: { sourceKey: v.sourceKey } });
      if (seen) return null;
    }
    const period = periodOf(todayInVietnam(v.occurredAt));
    let type = v.type;
    let detail = v.detail;
    let occurrence: number;
    if (type === 'PAID_LEAVE') {
      const leaves = await tx.tutorViolation.count({
        where: { tutorId: v.tutorId, type: 'PAID_LEAVE', period, status: { not: 'ACCEPTED' } },
      });
      type = leaveOrAbsence(leaves);
      if (type === 'PAID_LEAVE') occurrence = leaves + 1;
      else detail = `${detail} (lần nghỉ thứ ${leaves + 1} trong tháng: tính là nghỉ không phép)`;
    }
    occurrence ??=
      (await tx.tutorViolation.count({
        where: { tutorId: v.tutorId, type, status: { not: 'ACCEPTED' } },
      })) + 1;
    const rule = violationRule(type, occurrence);
    const created = await tx.tutorViolation.create({
      data: {
        tutorId: v.tutorId,
        type,
        severity: rule.severity,
        occurrence,
        outcome: rule.outcome,
        penalty: rule.penalty,
        occurredAt: v.occurredAt,
        period,
        sessionId: v.sessionId ?? null,
        classId: v.classId ?? null,
        detail,
        sourceKey: v.sourceKey ?? null,
        recordedBy: v.recordedBy?.id ?? null,
        recordedByRole: v.recordedBy?.role ?? null,
        explainBy: new Date(now.getTime() + EXPLANATION_DAYS * DAY),
      },
    });
    await recordChange(exec(tx), {
      action: 'violation.record',
      entityType: 'TutorViolation',
      entityId: created.id,
      after: {
        tutorId: created.tutorId,
        type,
        occurrence,
        outcome: rule.outcome,
        penalty: rule.penalty,
        source: v.recordedBy ? 'MANUAL' : 'AUTO',
      },
    });
    if (raisesDismissal(rule.outcome)) {
      this.logger.warn(`tutor ${v.tutorId}: ${type} #${occurrence} reaches ${rule.outcome}`);
    }
    return created;
  }

  /** POST /tutors/{id}/violations: Staff or the Admin record one by hand. */
  async recordByHand(actor: AuthUser, tutorId: string, input: RecordInput, now = new Date()) {
    const date = input.date ?? todayInVietnam(now);
    if (date > todayInVietnam(now)) {
      throw new UnprocessableEntityException('the date cannot be in the future');
    }
    // Noon in Vietnam: the date stays the same whatever the time zone of the reader.
    const occurredAt = new Date(`${date}T05:00:00Z`);
    return this.prisma.$transaction(async (tx) => {
      const created = await this.record(
        tx,
        {
          tutorId,
          type: input.type,
          occurredAt,
          detail: input.detail,
          sessionId: input.sessionId,
          classId: input.classId,
          recordedBy: actor,
        },
        now,
      );
      return this.view(created!, true);
    });
  }

  // ---------------------------------------------------------------- detection

  /**
   * SessionChanged, in the consumer's transaction: keeps the check-in facts and records what they
   * show (docs/11 §5): started LATE_START_MINUTES or more late, ended before the scheduled end, or
   * cancelled by the Tutor (a leave when at least LEAVE_NOTICE_HOURS before, else LATE_CANCEL).
   */
  async onSessionChanged(
    event: EventEnvelope<'SessionChanged'>,
    sql: SqlExecutor,
    now = new Date(),
  ) {
    const d = event.data;
    const tx = asTx(sql);
    await sql.$executeRawUnsafe(
      `INSERT INTO session_checks
         (session_id, cancelled_at, cancelled_by_role, started_at, ended_at, notes_at, changed_at)
       VALUES ($1::uuid, $2::timestamptz, $3, $4::timestamptz, $5::timestamptz, $6::timestamptz, $7::timestamptz)
       ON CONFLICT (session_id) DO UPDATE SET
         cancelled_at = EXCLUDED.cancelled_at, cancelled_by_role = EXCLUDED.cancelled_by_role,
         started_at = EXCLUDED.started_at, ended_at = EXCLUDED.ended_at,
         notes_at = EXCLUDED.notes_at, changed_at = EXCLUDED.changed_at
       WHERE session_checks.changed_at <= EXCLUDED.changed_at`,
      d.sessionId,
      d.cancelledAt ?? null,
      d.cancelledByRole ?? null,
      d.startedAt ?? null,
      d.endedAt ?? null,
      d.notesAt ?? null,
      event.occurredAt,
    );
    const startAt = new Date(d.startAt);
    const endAt = new Date(d.endAt);
    if (endAt.getTime() < now.getTime() - DETECTION_LOOKBACK_DAYS * DAY) return;
    const base = { tutorId: d.tutorId, sessionId: d.sessionId, classId: d.classId };
    const when = `buổi ${todayInVietnam(startAt).split('-').reverse().join('/')}`;

    if (d.startedAt) {
      const late = minutesBetween(startAt, new Date(d.startedAt));
      if (late >= LATE_START_MINUTES) {
        await this.record(
          tx,
          {
            ...base,
            type: 'LATE_START',
            occurredAt: startAt,
            detail: `Bắt đầu muộn ${late} phút (${when})`,
            sourceKey: `LATE_START:${d.sessionId}`,
          },
          now,
        );
      }
    }
    if (d.endedAt) {
      const early = minutesBetween(new Date(d.endedAt), endAt);
      if (early >= 1) {
        await this.record(
          tx,
          {
            ...base,
            type: 'EARLY_END',
            occurredAt: startAt,
            detail: `Kết thúc sớm ${early} phút (${when})`,
            sourceKey: `EARLY_END:${d.sessionId}`,
          },
          now,
        );
      }
    }
    if (d.status === 'CANCELLED' && d.cancelledByRole === 'TUTOR' && d.cancelledAt) {
      const notice = startAt.getTime() - new Date(d.cancelledAt).getTime();
      const inTime = notice >= LEAVE_NOTICE_HOURS * HOUR;
      await this.record(
        tx,
        {
          ...base,
          type: inTime ? 'PAID_LEAVE' : 'LATE_CANCEL',
          occurredAt: startAt,
          detail: inTime
            ? `Nghỉ có xin phép (${when})`
            : `Hủy ${when} khi chỉ còn ${Math.max(0, Math.round(notice / MINUTE))} phút`,
          sourceKey: `LEAVE:${d.sessionId}`,
        },
        now,
      );
    }
  }

  /** HomeworkGradingOverdue: HOMEWORK_UNGRADED, once per homework. */
  async onHomeworkOverdue(event: EventEnvelope<'HomeworkGradingOverdue'>, sql: SqlExecutor) {
    const d = event.data;
    const dueAt = new Date(d.dueAt);
    await this.record(asTx(sql), {
      tutorId: d.tutorId,
      classId: d.classId,
      type: 'HOMEWORK_UNGRADED',
      occurredAt: new Date(dueAt.getTime() + GRADING_DUE_DAYS * DAY),
      detail: `Bài tập "${d.title}": ${d.ungraded} bài nộp chưa chấm ${GRADING_DUE_DAYS} ngày sau hạn`,
      sourceKey: `HOMEWORK_UNGRADED:${d.homeworkId}`,
    });
  }

  /**
   * Hourly: a taught (COMPLETED) Session whose notes had not arrived NOTES_DUE_HOURS after its
   * scheduled end is NOTES_MISSING (docs/11 §5). Notes that came in time are never flagged.
   */
  async detectMissingNotes(now = new Date()): Promise<number> {
    const rows = await this.prisma.$queryRawUnsafe<
      { session_id: string; tutor_id: string; class_id: string; starts_at: Date; ends_at: Date }[]
    >(
      `SELECT s.session_id, s.tutor_id, s.class_id, s.starts_at, s.ends_at
         FROM tutor_sessions s
         LEFT JOIN session_checks c ON c.session_id = s.session_id
        WHERE s.status = 'COMPLETED'
          AND s.ends_at < $1::timestamptz - make_interval(hours => $2)
          AND s.ends_at > $1::timestamptz - make_interval(days => $3)
          AND (c.notes_at IS NULL OR c.notes_at > s.ends_at + make_interval(hours => $2))
          AND NOT EXISTS (SELECT 1 FROM tutor_violations v
                           WHERE v.source_key = 'NOTES_MISSING:' || s.session_id::text)`,
      now,
      NOTES_DUE_HOURS,
      DETECTION_LOOKBACK_DAYS,
    );
    let n = 0;
    for (const r of rows) {
      const created = await this.prisma.$transaction((tx) =>
        this.record(
          tx,
          {
            tutorId: r.tutor_id,
            sessionId: r.session_id,
            classId: r.class_id,
            type: 'NOTES_MISSING',
            occurredAt: r.starts_at,
            detail: `Chưa ghi nội dung buổi ${todayInVietnam(r.starts_at).split('-').reverse().join('/')} sau ${NOTES_DUE_HOURS} giờ`,
            sourceKey: `NOTES_MISSING:${r.session_id}`,
          },
          now,
        ),
      );
      if (created) n++;
    }
    return n;
  }

  // ---------------------------------------------------------------- explanation and decision

  /** POST /tutors/me/violations/{id}/explanation: within 3 days, once. */
  async explain(actor: AuthUser, id: string, input: ExplainInput, now = new Date()) {
    return this.prisma.$transaction(async (tx) => {
      const v = await this.lock(tx, id);
      if (v.tutorId !== actor.id) throw new NotFoundException('violation not found');
      if (v.status !== 'AWAITING_EXPLANATION') {
        throw new ConflictException({
          message: 'this violation no longer takes an explanation',
          code: 'EXPLANATION_CLOSED',
        });
      }
      if (now > v.explainBy) {
        throw new ConflictException({
          message: `explanations are taken for ${EXPLANATION_DAYS} days`,
          code: 'EXPLANATION_CLOSED',
        });
      }
      const after = await tx.tutorViolation.update({
        where: { id },
        data: { status: 'PENDING_REVIEW', explanation: input.explanation, explainedAt: now },
      });
      await recordChange(exec(tx), {
        action: 'violation.explain',
        entityType: 'TutorViolation',
        entityId: id,
        before: { status: v.status },
        after: { status: after.status },
      });
      return this.view(after, false);
    });
  }

  /** POST /tutors/violations/{id}/decision (Admin only): accept or reject the explanation. */
  async decide(actor: AuthUser, id: string, input: DecisionInput, now = new Date()) {
    if (actor.role !== 'ADMIN') throw new ForbiddenException('only the Admin decides');
    if (!input.accept && !input.note) {
      throw new UnprocessableEntityException('give the Tutor a reason for rejecting');
    }
    return this.prisma.$transaction(async (tx) => {
      const v = await this.lock(tx, id);
      if (v.status !== 'PENDING_REVIEW') {
        throw new ConflictException(`not allowed while the violation is ${v.status}`);
      }
      const status: ViolationStatus = input.accept ? 'ACCEPTED' : 'REJECTED';
      let after = await tx.tutorViolation.update({
        where: { id },
        data: { status, decidedBy: actor.id, decidedAt: now, decisionNote: input.note },
      });
      if (!input.accept) after = await this.applyPenalty(tx, after, now);
      await recordChange(exec(tx), {
        action: input.accept ? 'violation.accept' : 'violation.reject',
        entityType: 'TutorViolation',
        entityId: id,
        before: { status: v.status },
        after: { status, penalty: input.accept ? 0 : v.penalty, note: input.note },
      });
      return this.view(after, true);
    });
  }

  /**
   * Hourly: no explanation within 3 days → AUTO_PENALIZED, and its penalty is taken from that
   * month's pay. Compare-and-set on the status: an explanation that just arrived wins.
   */
  async expire(now = new Date()): Promise<number> {
    const due = await this.prisma.tutorViolation.findMany({
      where: { status: 'AWAITING_EXPLANATION', explainBy: { lt: now } },
      select: { id: true },
    });
    let n = 0;
    for (const { id } of due) {
      await this.prisma.$transaction(async (tx) => {
        const { count } = await tx.tutorViolation.updateMany({
          where: { id, status: 'AWAITING_EXPLANATION', explainBy: { lt: now } },
          data: { status: 'AUTO_PENALIZED', decidedAt: now },
        });
        if (count === 0) return;
        const v = await tx.tutorViolation.findUniqueOrThrow({ where: { id } });
        await this.applyPenalty(tx, v, now);
        await recordChange(exec(tx), {
          action: 'violation.auto-penalize',
          entityType: 'TutorViolation',
          entityId: id,
          before: { status: 'AWAITING_EXPLANATION' },
          after: { status: 'AUTO_PENALIZED', penalty: v.penalty },
        });
        n++;
      });
    }
    return n;
  }

  /** A penalty above 0 goes to billing for the month of the violation, once. */
  private async applyPenalty(tx: Tx, v: TutorViolation, now: Date) {
    if (v.penalty <= 0 || v.penaltyAt) return v;
    await enqueueEvent(exec(tx), 'TutorPenaltyApplied', {
      violationId: v.id,
      tutorId: v.tutorId,
      type: v.type,
      occurrence: v.occurrence,
      amount: v.penalty,
      period: v.period,
      date: todayInVietnam(v.occurredAt),
      classId: v.classId,
    });
    return tx.tutorViolation.update({ where: { id: v.id }, data: { penaltyAt: now } });
  }

  /**
   * POST /tutors/violations/{id}/dismissal (Admin only). Dismiss: the account was disabled first
   * (PATCH /users/{id}, which refuses while the Tutor has open Classes, BR-CL-08); the profile is
   * suspended and every open alert of the Tutor closes. Keep: only this alert closes.
   */
  async dismissal(actor: AuthUser, id: string, input: DismissalInput, now = new Date()) {
    if (actor.role !== 'ADMIN') throw new ForbiddenException('only the Admin decides a dismissal');
    const v = await this.prisma.tutorViolation.findUnique({ where: { id } });
    if (!v) throw new NotFoundException('violation not found');
    if (!alertOpen(v)) {
      throw new ConflictException('this violation has no open dismissal alert');
    }
    if (input.dismiss) {
      const profile = await this.prisma.tutorProfile.findUnique({
        where: { tutorId: v.tutorId },
        select: { status: true },
      });
      if (profile?.status === 'VERIFIED') {
        await this.profiles.review(actor, v.tutorId, {
          decision: 'SUSPEND',
          reason: `Cho thôi việc: ${input.note}`,
          credentials: [],
          subjects: [],
        });
      }
    }
    return this.prisma.$transaction(async (tx) => {
      const data = {
        dismissal: input.dismiss ? ('DISMISSED' as const) : ('KEPT' as const),
        dismissalBy: actor.id,
        dismissalAt: now,
        dismissalNote: input.note,
      };
      const where: Prisma.TutorViolationWhereInput = input.dismiss
        ? {
            tutorId: v.tutorId,
            dismissal: null,
            status: { not: 'ACCEPTED' },
            outcome: { in: ['DISMISSAL', 'ADMIN_DECIDES'] },
          }
        : { id, dismissal: null };
      const { count } = await tx.tutorViolation.updateMany({ where, data });
      if (count === 0) throw new ConflictException('the alert changed; reload and retry');
      await recordChange(exec(tx), {
        action: input.dismiss ? 'violation.dismiss' : 'violation.keep',
        entityType: 'TutorViolation',
        entityId: id,
        after: { tutorId: v.tutorId, dismissal: data.dismissal, note: input.note },
      });
      return this.view(await tx.tutorViolation.findUniqueOrThrow({ where: { id } }), true);
    });
  }

  // ---------------------------------------------------------------- views

  /** GET /tutors/me/violations: the Tutor's own, newest first, with the penalties in force. */
  async mine(actor: AuthUser) {
    const rows = await this.prisma.tutorViolation.findMany({
      where: { tutorId: actor.id },
      orderBy: [{ occurredAt: 'desc' }, { createdAt: 'desc' }],
      take: 500,
    });
    return {
      violations: rows.map((v) => this.view(v, false)),
      counts: this.counts(rows),
    };
  }

  /**
   * GET /tutors/violations (Admin, Staff): newest first, with the Tutor's code, name and phone;
   * search by code, name or phone (and the accounts whose e-mail matched, `orIds`); the open
   * dismissal alerts on top of the page.
   */
  async list(q: ViolationQuery) {
    const search = q.q?.trim();
    let tutorIds: string[] | undefined;
    if (search) {
      const digits = search.replace(/\D/g, '');
      const matched = await this.prisma.tutorProfile.findMany({
        where: {
          OR: [
            { displayName: { contains: search, mode: 'insensitive' } },
            ...(digits.length >= 3 ? [{ phone: { contains: digits } }] : []),
            ...(digits.length >= 3 && digits.length <= 5
              ? [{ codeNumber: { contains: digits } }]
              : []),
          ],
        },
        select: { tutorId: true },
        take: 500,
      });
      tutorIds = [...matched.map((m) => m.tutorId), ...q.orIds];
    }
    const where: Prisma.TutorViolationWhereInput = {
      ...(q.severity && { severity: q.severity as ViolationSeverity }),
      ...(q.status && { status: q.status }),
      // A search together with one Tutor: that Tutor only if the search matched them.
      ...(tutorIds
        ? { tutorId: { in: q.tutorId ? tutorIds.filter((id) => id === q.tutorId) : tutorIds } }
        : q.tutorId && { tutorId: q.tutorId }),
    };
    const [rows, alerts] = await Promise.all([
      this.prisma.tutorViolation.findMany({
        where,
        orderBy: [{ occurredAt: 'desc' }, { createdAt: 'desc' }],
        take: 300,
      }),
      this.prisma.tutorViolation.findMany({
        where: {
          ...(q.tutorId && { tutorId: q.tutorId }),
          outcome: { in: ['DISMISSAL', 'ADMIN_DECIDES'] },
          status: { not: 'ACCEPTED' },
          dismissal: null,
        },
        orderBy: [{ occurredAt: 'desc' }, { createdAt: 'desc' }],
      }),
    ]);
    const tutors = await this.tutors([...rows, ...alerts].map((v) => v.tutorId));
    const withTutor = (v: TutorViolation) => ({
      ...this.view(v, true),
      tutor: tutors.get(v.tutorId),
    });
    return { violations: rows.map(withTutor), alerts: alerts.map(withTutor) };
  }

  private async tutors(ids: string[]) {
    const rows = await this.prisma.tutorProfile.findMany({
      where: { tutorId: { in: [...new Set(ids)] } },
      select: {
        tutorId: true,
        displayName: true,
        phone: true,
        rank: true,
        codeNumber: true,
        status: true,
      },
    });
    return new Map(
      rows.map((r) => [
        r.tutorId,
        {
          tutorId: r.tutorId,
          displayName: r.displayName,
          phone: r.phone,
          code: r.rank && r.codeNumber ? tutorCode(r.rank, r.codeNumber) : null,
          status: r.status,
        },
      ]),
    );
  }

  /** Per type: how many count (not ACCEPTED), all time; leaves: this month. */
  private counts(rows: TutorViolation[], now = new Date()) {
    const month = periodOf(todayInVietnam(now));
    const counted = rows.filter((v) => v.status !== 'ACCEPTED');
    const byType: Partial<Record<ViolationType, number>> = {};
    for (const v of counted) {
      if (v.type === 'PAID_LEAVE' && v.period !== month) continue;
      byType[v.type] = (byType[v.type] ?? 0) + 1;
    }
    return {
      byType,
      penaltiesApplied: counted.filter((v) => v.penaltyAt).reduce((sum, v) => sum + v.penalty, 0),
    };
  }

  /** `internal` adds who recorded it and the dismissal decision (Admin / Staff). */
  view(v: TutorViolation, internal: boolean) {
    return {
      id: v.id,
      tutorId: v.tutorId,
      type: v.type,
      severity: v.severity,
      occurrence: v.occurrence,
      outcome: v.outcome,
      penalty: v.penalty,
      status: v.status,
      occurredAt: v.occurredAt.toISOString(),
      period: v.period,
      sessionId: v.sessionId,
      classId: v.classId,
      detail: v.detail,
      source: v.recordedBy ? 'MANUAL' : 'AUTO',
      explainBy: v.explainBy.toISOString(),
      explanation: v.explanation,
      explainedAt: v.explainedAt?.toISOString() ?? null,
      decidedAt: v.decidedAt?.toISOString() ?? null,
      decisionNote: v.decisionNote,
      penaltyApplied: v.penaltyAt !== null,
      dismissalAlert: alertOpen(v),
      dismissal: v.dismissal,
      ...(internal && {
        recordedBy: v.recordedBy,
        recordedByRole: v.recordedByRole,
        decidedBy: v.decidedBy,
        dismissalNote: v.dismissalNote,
        dismissalAt: v.dismissalAt?.toISOString() ?? null,
      }),
    };
  }

  private async lock(tx: Tx, id: string): Promise<TutorViolation> {
    await tx.$executeRawUnsafe('SELECT 1 FROM tutor_violations WHERE id = $1::uuid FOR UPDATE', id);
    const v = await tx.tutorViolation.findUnique({ where: { id } });
    if (!v) throw new NotFoundException('violation not found');
    return v;
  }
}
