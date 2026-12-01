import { Injectable, type OnModuleInit } from '@nestjs/common';
import { Messaging, periodOf, todayInVietnam, type AuthUser, type SqlExecutor } from '@tms/common';
import { VIOLATION_LABEL, type AttendanceStatus, type EventEnvelope } from '@tms/contracts';
import type { Prisma, ReviewStatus, WorkItem } from '../generated/prisma/client';
import { CopiesService, NotYetKnownError } from '../copies/copies.service';
import { dateOnly, day } from '../invoices/ledger.service';
import { PrismaService } from '../prisma/prisma.service';

export type Tx = Prisma.TransactionClient;
export const exec = (tx: Tx) => tx as unknown as SqlExecutor;
const asTx = (tx: SqlExecutor) => tx as unknown as Tx;

/** Advisory lock: changes to work share it, taking items into a run holds it alone. */
const PAYROLL_LOCK = 7061;
export const lockExclusive = (tx: Tx) =>
  tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(${PAYROLL_LOCK})`);

/** Attendance can still be corrected this long after the Session (BR-SC-03). */
const editWindowHours = () => Number(process.env.ATTENDANCE_EDIT_WINDOW_HOURS || 48);

/**
 * Sessions dated before this are locked: their Attendance cannot change any more. Billing
 * knows the date of a Session, not its end, so the window is counted from the end of that day.
 */
export const lockedBefore = (now: Date) =>
  day(todayInVietnam(new Date(now.getTime() - editWindowHours() * 3_600_000)));

export interface AttendanceWork {
  sessionId: string;
  studentId: string;
  classId: string;
  /** Local date of the Session. */
  date: string;
  status: AttendanceStatus;
  /** When the event happened: an older one arriving late is ignored. */
  occurredAt: string;
}

export type WorkStatus =
  | 'NO_RATE'
  | 'NOT_PAYABLE'
  | 'WAITING_LOCK'
  | 'AWAITING_CONFIRMATION'
  | 'DISPUTED'
  | 'ELIGIBLE'
  | 'IN_RUN'
  | 'PAID';

export interface ReviewFact {
  sessionId: string;
  classId: string;
  status: ReviewStatus;
  occurredAt: string;
}

/**
 * Where an item stands (BR-PY-01 as extended by docs/08 §5.2): payable once the 48-hour edit
 * window is over, a rate is set, someone came, and the family's confirmation is settled
 * (`review` CLEARED: confirmed, 48 hours passed, or Staff resolved the dispute).
 */
export function workStatus(
  i: Pick<WorkItem, 'amount' | 'kind' | 'date' | 'payoutId'>,
  payout: string | undefined,
  locked: Date,
  review: ReviewStatus | undefined,
): WorkStatus {
  if (i.payoutId !== null) return payout === 'PAID' ? 'PAID' : 'IN_RUN';
  if (i.date >= locked) return 'WAITING_LOCK';
  if (i.amount === null) return 'NO_RATE';
  // A fine (docs/11 §5) waits for no family: it is taken in the next run.
  if (i.kind === 'PENALTY') return 'ELIGIBLE';
  if (i.kind === 'WORK' && i.amount === 0) return 'NOT_PAYABLE';
  if (review === 'DISPUTED') return 'DISPUTED';
  return review === 'CLEARED' ? 'ELIGIBLE' : 'AWAITING_CONFIRMATION';
}

/** Legacy work (before docs/11 S2): a rate per Session. */
const payFor = (attended: boolean, rate: number | null) =>
  rate === null ? null : attended ? rate : 0;

/**
 * What a Session is worth by the hour (docs/11 §1): rate × scheduled minutes / 60, rounded to the
 * đồng; 0 when nobody came; null while the Session's length is unknown.
 */
export const hourlyPay = (attended: boolean, rate: number, minutes: number | null) =>
  !attended ? 0 : minutes === null ? null : Math.round((rate * minutes) / 60);

/** What an item is worth for this attendance, by its own rule (hourly or legacy). */
const worth = (i: Pick<WorkItem, 'hourly' | 'rate' | 'minutes'>, attended: boolean) =>
  i.hourly && i.rate !== null ? hourlyPay(attended, i.rate, i.minutes) : payFor(attended, i.rate);

/** The rate of a Session: the Class's override, else the Tutor's rank's in that month. */
export interface Pricing {
  rate: number;
  rateSource: 'RANK' | 'OVERRIDE';
  /** The Tutor's rank that month (also when an override applies). */
  rank: string;
}

/** A fine not tied to a Class (a violation recorded by hand): the nil UUID. */
export const NO_CLASS = '00000000-0000-0000-0000-000000000000';

/** Every hired Tutor starts at C (docs/11 §1): no TutorRankChanged yet means C. */
const FIRST_RANK = 'C';

/**
 * Pay for teaching (docs/07 §6, docs/11 §1): one WorkItem per Session, worth its hourly rate ×
 * its scheduled hours when at least one Student came (PRESENT or LATE) and nothing when nobody
 * did. The rate is the Class's override if an Admin gave one, else the Tutor's rank's in the
 * month of the Session. Once an item is in a run it is never edited; a later change becomes an
 * ADJUSTMENT for the next run (as ADR-0002).
 */
@Injectable()
export class WorkService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly copies: CopiesService,
    private readonly messaging: Messaging,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.messaging.subscribe('SessionChanged', (e, tx) => this.onSessionTimes(asTx(tx), e));
    await this.messaging.subscribe('TutorRankChanged', (e, tx) => this.onRankChanged(asTx(tx), e));
    await this.messaging.subscribe('ClassPayRateSet', (e, tx) => this.onClassRate(asTx(tx), e));
    await this.messaging.subscribe('TutorPenaltyApplied', (e, tx) => this.onPenalty(asTx(tx), e));
  }

  /** AttendanceRecorded / AttendanceCorrected, in the consumer's transaction. */
  async onAttendance(tx: Tx, a: AttendanceWork): Promise<void> {
    await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock_shared(${PAYROLL_LOCK})`);
    await tx.$executeRawUnsafe('SELECT pg_advisory_xact_lock(hashtext($1))', a.sessionId);
    await tx.$executeRawUnsafe(
      `INSERT INTO session_attendance (session_id, student_id, status, occurred_at)
       VALUES ($1::uuid, $2::uuid, $3::"AttendanceStatus", $4::timestamptz)
       ON CONFLICT (session_id, student_id) DO UPDATE
         SET status = EXCLUDED.status, occurred_at = EXCLUDED.occurred_at
         WHERE session_attendance.occurred_at < EXCLUDED.occurred_at`,
      a.sessionId,
      a.studentId,
      a.status,
      a.occurredAt,
    );
    await this.reconcile(tx, a);
  }

  /**
   * SessionReviewChanged (docs/08 §5.2, C6): keep where the family's confirmation stands. The
   * work itself does not change: only whether a run may take it (see `cleared`).
   */
  async onReview(tx: Tx, r: ReviewFact): Promise<void> {
    await tx.$executeRawUnsafe(
      `INSERT INTO session_reviews (session_id, class_id, status, occurred_at)
       VALUES ($1::uuid, $2::uuid, $3::"ReviewStatus", $4::timestamptz)
       ON CONFLICT (session_id) DO UPDATE
         SET status = EXCLUDED.status, occurred_at = EXCLUDED.occurred_at
         WHERE session_reviews.occurred_at < EXCLUDED.occurred_at`,
      r.sessionId,
      r.classId,
      r.status,
      r.occurredAt,
    );
  }

  /** Each Session's review status (missing = not settled yet). */
  async reviews(db: Tx | PrismaService, sessionIds: string[]) {
    const rows = await db.sessionReview.findMany({
      where: { sessionId: { in: [...new Set(sessionIds)] } },
      select: { sessionId: true, status: true },
    });
    return new Map(rows.map((r) => [r.sessionId, r.status]));
  }

  /** Makes what the Session is worth match its Attendance. Safe to run again. */
  async reconcile(tx: Tx, s: { sessionId: string; classId: string; date: string }): Promise<void> {
    const attended =
      (await tx.sessionAttendance.count({
        where: { sessionId: s.sessionId, status: { in: ['PRESENT', 'LATE'] } },
      })) > 0;
    const items = await tx.workItem.findMany({ where: { sessionId: s.sessionId } });
    const work = items.find((i) => i.kind === 'WORK');

    if (!work) {
      const period = periodOf(s.date);
      const policy = await this.copies.policyFor(tx, s.classId, period);
      if (!policy) throw new NotYetKnownError(`class ${s.classId} is not copied yet`);
      // The Session's own Tutor (a Class may have moved, BR-CL-08), else the Class's.
      const time = await tx.sessionTime.findUnique({ where: { sessionId: s.sessionId } });
      const tutorId = time?.tutorId ?? policy.tutorId;
      const pricing = await this.pricing(tx, s.classId, tutorId, s.date);
      const minutes = time
        ? Math.round((time.endsAt.getTime() - time.startsAt.getTime()) / 60_000)
        : null;
      await tx.workItem.create({
        data: {
          kind: 'WORK',
          sessionId: s.sessionId,
          classId: s.classId,
          tutorId,
          date: day(s.date),
          period,
          attended,
          hourly: true,
          minutes,
          ...pricing,
          amount: hourlyPay(attended, pricing.rate, minutes),
        },
      });
      return;
    }

    if (work.payoutId === null) {
      await tx.workItem.update({
        where: { id: work.id },
        data: work.hourly
          ? await this.priced(tx, work, attended)
          : { attended, amount: payFor(attended, work.rate) },
      });
      return;
    }

    // Already in a run: the difference goes to the next one.
    const settled = items
      .filter((i) => i.payoutId !== null)
      .reduce((sum, i) => sum + (i.amount ?? 0), 0);
    const delta = (worth(work, attended) ?? 0) - settled;
    const open = items.find((i) => i.kind === 'ADJUSTMENT' && i.payoutId === null);
    if (delta === 0) {
      if (open) await tx.workItem.delete({ where: { id: open.id } });
    } else if (open) {
      await tx.workItem.update({ where: { id: open.id }, data: { attended, amount: delta } });
    } else {
      await tx.workItem.create({
        data: {
          kind: 'ADJUSTMENT',
          sessionId: work.sessionId,
          classId: work.classId,
          tutorId: work.tutorId,
          date: work.date,
          period: work.period,
          attended,
          rate: work.rate,
          hourly: work.hourly,
          minutes: work.minutes,
          rateSource: work.rateSource,
          rank: work.rank,
          amount: delta,
        },
      });
    }
  }

  // ---------------------------------------------------------------- rates (docs/11 §1)

  /** The Tutor's rank in `period`: the latest one paid from that month or before (else C). */
  async rankIn(db: Tx | PrismaService, tutorId: string, period: string): Promise<string> {
    const row = await db.tutorRankCopy.findFirst({
      where: { tutorId, effectiveFrom: { lte: period } },
      orderBy: { effectiveFrom: 'desc' },
    });
    return row?.rank ?? FIRST_RANK;
  }

  /**
   * The hourly rate of a Session of `classId` taught by `tutorId` on `date` (YYYY-MM-DD). The
   * Class's own rate is the one in force that day, and only for the Tutor it was given to: after
   * the Class moved to another Tutor (BR-CL-08) the new one is paid their rank's rate.
   */
  async pricing(db: Tx | PrismaService, classId: string, tutorId: string, date: string) {
    const period = periodOf(date);
    const rank = await this.rankIn(db, tutorId, period);
    const override = await db.classPayOverride.findFirst({
      where: { classId, effectiveFrom: { lte: day(date) } },
      orderBy: { effectiveFrom: 'desc' },
    });
    if (override?.tutorId === tutorId)
      return { rate: override.ratePerHour, rateSource: 'OVERRIDE', rank } as Pricing;
    const rate = await db.rankRate.findFirst({
      where: { rank, effectiveFrom: { lte: period } },
      orderBy: { effectiveFrom: 'desc' },
    });
    if (!rate) throw new Error(`no rate for rank ${rank} in ${period}`);
    return { rate: rate.amount, rateSource: 'RANK', rank } as Pricing;
  }

  /**
   * An open hourly WORK item valued again from the current facts. The Session's own Tutor wins:
   * a SessionChanged that moved it to another Tutor (BR-CL-08) after the item was made moves the
   * pay to that Tutor, at their rate.
   */
  private async priced(tx: Tx, w: WorkItem, attended = w.attended) {
    const time = await tx.sessionTime.findUnique({ where: { sessionId: w.sessionId } });
    const tutorId = time?.tutorId ?? w.tutorId;
    const pricing = await this.pricing(tx, w.classId, tutorId, dateOnly(w.date));
    const minutes = time
      ? Math.round((time.endsAt.getTime() - time.startsAt.getTime()) / 60_000)
      : null;
    return {
      tutorId,
      attended,
      minutes,
      ...pricing,
      amount: hourlyPay(attended, pricing.rate, minutes),
    };
  }

  /**
   * Values again the open hourly WORK items `where` selects (not in a run: earned pay that was
   * paid never changes). Run when a fact arrives that may come after the attendance: the
   * Session's length, a rank, a Class's override.
   */
  private async reprice(tx: Tx, where: Prisma.WorkItemWhereInput) {
    await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock_shared(${PAYROLL_LOCK})`);
    const open = await tx.workItem.findMany({
      where: { ...where, kind: 'WORK', hourly: true, payoutId: null },
    });
    for (const w of open) {
      await tx.workItem.update({ where: { id: w.id }, data: await this.priced(tx, w) });
    }
  }

  /** SessionChanged: keeps the scheduled start and end; the newest event wins. */
  async onSessionTimes(tx: Tx, e: Pick<EventEnvelope<'SessionChanged'>, 'data' | 'occurredAt'>) {
    const { sessionId, classId, tutorId, startAt, endAt } = e.data;
    await tx.$executeRawUnsafe(
      `INSERT INTO session_times (session_id, class_id, tutor_id, starts_at, ends_at, changed_at)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4::timestamptz, $5::timestamptz, $6::timestamptz)
       ON CONFLICT (session_id) DO UPDATE
         SET tutor_id = EXCLUDED.tutor_id, starts_at = EXCLUDED.starts_at,
             ends_at = EXCLUDED.ends_at, changed_at = EXCLUDED.changed_at
         WHERE session_times.changed_at <= EXCLUDED.changed_at`,
      sessionId,
      classId,
      tutorId,
      startAt,
      endAt,
      e.occurredAt,
    );
    await this.reprice(tx, { sessionId });
  }

  /** TutorRankChanged: the new rank pays from `effectiveFrom` on, never before. */
  async onRankChanged(tx: Tx, e: Pick<EventEnvelope<'TutorRankChanged'>, 'data' | 'occurredAt'>) {
    const { tutorId, to, code, effectiveFrom } = e.data;
    await tx.$executeRawUnsafe(
      `INSERT INTO tutor_ranks (tutor_id, effective_from, rank, code, changed_at)
       VALUES ($1::uuid, $2, $3, $4, $5::timestamptz)
       ON CONFLICT (tutor_id, effective_from) DO UPDATE
         SET rank = EXCLUDED.rank, code = EXCLUDED.code, changed_at = EXCLUDED.changed_at
         WHERE tutor_ranks.changed_at <= EXCLUDED.changed_at`,
      tutorId,
      effectiveFrom,
      to,
      code,
      e.occurredAt,
    );
    await this.reprice(tx, { tutorId, period: { gte: effectiveFrom } });
  }

  /** ClassPayRateSet: the Class's own hourly rate from `effectiveFrom` (a date) on. */
  async onClassRate(tx: Tx, e: Pick<EventEnvelope<'ClassPayRateSet'>, 'data'>) {
    const { classId, tutorId, ratePerHour, setBy, effectiveFrom } = e.data;
    await tx.$executeRawUnsafe(
      `INSERT INTO class_pay_overrides (class_id, effective_from, tutor_id, rate_per_hour, set_by)
       VALUES ($1::uuid, $2::date, $3::uuid, $4, $5::uuid)
       ON CONFLICT (class_id, effective_from) DO UPDATE
         SET rate_per_hour = EXCLUDED.rate_per_hour, set_by = EXCLUDED.set_by`,
      classId,
      effectiveFrom,
      tutorId,
      ratePerHour,
      setBy,
    );
    await this.reprice(tx, { classId, date: { gte: day(effectiveFrom) } });
  }

  /**
   * TutorPenaltyApplied (docs/11 §5): one negative PENALTY line in the pay of `period`, the month
   * of the violation, once per violation. A run that already paid that month takes it next time.
   */
  async onPenalty(tx: Tx, e: Pick<EventEnvelope<'TutorPenaltyApplied'>, 'data'>) {
    const d = e.data;
    await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock_shared(${PAYROLL_LOCK})`);
    await tx.$executeRawUnsafe('SELECT pg_advisory_xact_lock(hashtext($1))', d.violationId);
    const seen = await tx.workItem.findFirst({
      where: { sessionId: d.violationId, kind: 'PENALTY' },
    });
    if (seen) return;
    await tx.workItem.create({
      data: {
        kind: 'PENALTY',
        sessionId: d.violationId,
        classId: d.classId ?? NO_CLASS,
        tutorId: d.tutorId,
        date: day(d.date),
        period: d.period,
        attended: false,
        amount: -d.amount,
        note: `${VIOLATION_LABEL[d.type]}, lần ${d.occurrence}`,
      },
    });
  }

  // ---------------------------------------------------------------- views

  /** GET /billing/payroll/work: a Tutor sees their own, an Admin anyone's. */
  async list(actor: AuthUser, q: { period: string; tutorId?: string }, now = new Date()) {
    const items = await this.prisma.workItem.findMany({
      where: {
        period: q.period,
        ...(actor.role === 'ADMIN' ? q.tutorId && { tutorId: q.tutorId } : { tutorId: actor.id }),
      },
      include: { payout: { select: { status: true } } },
      orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
    });
    const locked = lockedBefore(now);
    const reviews = await this.reviews(
      this.prisma,
      items.map((i) => i.sessionId),
    );
    return items.map((i) => ({
      id: i.id,
      kind: i.kind,
      sessionId: i.sessionId,
      classId: i.classId,
      tutorId: i.tutorId,
      date: dateOnly(i.date),
      attended: i.attended,
      hourly: i.hourly,
      rate: i.rate,
      minutes: i.minutes,
      rateSource: i.rateSource,
      amount: i.amount,
      note: i.note,
      status: workStatus(i, i.payout?.status, locked, reviews.get(i.sessionId)),
    }));
  }

  /**
   * GET /billing/payroll/work/summary (docs/10, the Tutor's home): this period's pay at a glance,
   * from the same lines as `list`: sessions counted, amount by state (paid, in a run, payable,
   * still waiting for the lock, the family or Staff), and lines without a rate yet.
   */
  async summary(actor: AuthUser, q: { period: string; tutorId?: string }, now = new Date()) {
    const items = await this.list(actor, q, now);
    const sum = (states: WorkStatus[]) =>
      items.filter((i) => states.includes(i.status)).reduce((n, i) => n + (i.amount ?? 0), 0);
    return {
      period: q.period,
      sessions: items.filter((i) => i.kind === 'WORK').length,
      total: sum([
        'PAID',
        'IN_RUN',
        'ELIGIBLE',
        'WAITING_LOCK',
        'AWAITING_CONFIRMATION',
        'DISPUTED',
      ]),
      paid: sum(['PAID']),
      inRun: sum(['IN_RUN']),
      payable: sum(['ELIGIBLE']),
      waiting: sum(['WAITING_LOCK', 'AWAITING_CONFIRMATION']),
      disputed: sum(['DISPUTED']),
      withoutRate: items.filter((i) => i.status === 'NO_RATE').length,
      /** Fines of violations taken this month (docs/11 §5), a negative sum. */
      penalties: items.filter((i) => i.kind === 'PENALTY').reduce((n, i) => n + (i.amount ?? 0), 0),
    };
  }
}
