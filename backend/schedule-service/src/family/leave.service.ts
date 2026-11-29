import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { enqueueEvent, recordChange, type AuthUser, type SqlExecutor } from '@tms/common';
import { isCentreRole, type AttendanceStatus } from '@tms/contracts';
import { z } from 'zod';
import type { LeaveRequest, Prisma, Session } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { dateOnly } from '../schedules/calendar';
import { FamilyAccess } from './family-access';

type Tx = Prisma.TransactionClient;
const exec = (tx: Tx) => tx as unknown as SqlExecutor;
const HOUR = 3_600_000;

/**
 * LeaveRequestChanged (docs/10): the request's status after a change, for academic-service's
 * activity timeline and the Tutor's home. Never the reason.
 */
async function announceLeave(tx: Tx, l: LeaveRequest, sessionStart: Date, at: Date) {
  await enqueueEvent(exec(tx), 'LeaveRequestChanged', {
    leaveRequestId: l.id,
    sessionId: l.sessionId,
    classId: l.classId,
    studentId: l.studentId,
    status: l.status,
    late: l.late,
    sessionStartAt: sessionStart.toISOString(),
    changedAt: at.toISOString(),
  });
}

/** C4 / C5: a leave request sent this long before the start or earlier is on time (EXCUSED). */
export const LEAVE_NOTICE_HOURS = 24;
/** Live requests: at most one per Session and Student (partial unique index). */
const LIVE = ['PENDING_PARENT', 'ACCEPTED'] as const;

export const LeaveInput = z.object({
  sessionId: z.uuid(),
  studentId: z.uuid(),
  reason: z.string().trim().min(1).max(500),
});
export type LeaveInput = z.infer<typeof LeaveInput>;

export const LeaveDecision = z.object({ note: z.string().trim().max(500).optional() });
export type LeaveDecision = z.infer<typeof LeaveDecision>;

export const LeaveQuery = z.object({
  studentId: z.uuid().optional(),
  status: z.enum(['PENDING_PARENT', 'ACCEPTED', 'REJECTED', 'CANCELLED']).optional(),
});
export type LeaveQuery = z.infer<typeof LeaveQuery>;

/**
 * What a live request means for the Attendance of a Session that has started (C4, C5): ACCEPTED in
 * time → EXCUSED (not charged, not paid); ACCEPTED late, or a minor's request the primary Parent
 * had not confirmed by the start → ABSENT (charged per chargeAbsent, no pay for that Student).
 */
export function attendanceFor(l: Pick<LeaveRequest, 'status' | 'late'>): AttendanceStatus | null {
  if (l.status === 'ACCEPTED') return l.late ? 'ABSENT' : 'EXCUSED';
  if (l.status === 'PENDING_PARENT') return 'ABSENT';
  return null;
}

/**
 * Who in the family withdraws a live request: whoever sent it, or the primary Parent (who answers
 * for a minor). A secondary Parent or the Student cannot undo someone else's request, which could
 * turn an EXCUSED absence into a charged one.
 */
export function mayCancel(relation: string, submittedBy: string, actorId: string): boolean {
  return submittedBy === actorId || relation === 'primary-parent';
}

const view = (l: LeaveRequest, s?: Session | null) => ({
  id: l.id,
  sessionId: l.sessionId,
  classId: l.classId,
  studentId: l.studentId,
  reason: l.reason,
  status: l.status,
  late: l.late,
  /** What the Attendance will be if nothing changes before the start. */
  attendance: attendanceFor(l),
  submittedRole: l.submittedRole,
  submittedAt: l.submittedAt.toISOString(),
  decidedAt: l.decidedAt?.toISOString() ?? null,
  decisionNote: l.decisionNote,
  session: s
    ? {
        date: dateOnly(s.date),
        startTime: s.startTime,
        endTime: s.endTime,
        startsAt: s.startsAt.toISOString(),
        status: s.status,
      }
    : null,
});

/** Leave requests (docs/08 §5.2): a Student or Parent tells the centre ahead of a Session. */
@Injectable()
export class LeaveService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly family: FamilyAccess,
  ) {}

  /**
   * POST /leave-requests. A Parent (primary or not), the Student, or the centre on the family's
   * behalf; before the start only. A minor's own request waits for the primary Parent.
   */
  async submit(actor: AuthUser, input: LeaveInput, now = new Date()) {
    let pendingParent = false;
    if (!isCentreRole(actor.role)) {
      const m = await this.family.member(actor, input.studentId);
      if (actor.role === 'STUDENT' && m.relation !== 'self') {
        throw new NotFoundException('student not found');
      }
      if (actor.role === 'PARENT' && m.relation === 'self') {
        throw new NotFoundException('student not found');
      }
      pendingParent = m.relation === 'self' && m.minor;
    }
    return this.prisma.$transaction(async (tx) => {
      const s = await this.lockSession(tx, input.sessionId);
      const onRoster = await tx.rosterEntry.findFirst({
        where: {
          classId: s.classId,
          studentId: input.studentId,
          joinedAt: { lte: s.date },
          OR: [{ leftAt: null }, { leftAt: { gt: s.date } }],
        },
      });
      // Same answer as an unknown Session: no hint about other families' Classes.
      if (!onRoster) throw new NotFoundException('session not found');
      this.beforeStart(s, now);
      const live = await tx.leaveRequest.findFirst({
        where: { sessionId: s.id, studentId: input.studentId, status: { in: [...LIVE] } },
      });
      if (live) {
        throw new ConflictException({
          message: 'a leave request for this session is already there',
          code: 'LEAVE_EXISTS',
          leaveRequestId: live.id,
        });
      }
      const created = await tx.leaveRequest.create({
        data: {
          sessionId: s.id,
          classId: s.classId,
          studentId: input.studentId,
          reason: input.reason,
          status: pendingParent ? 'PENDING_PARENT' : 'ACCEPTED',
          late: s.startsAt.getTime() - now.getTime() < LEAVE_NOTICE_HOURS * HOUR,
          submittedBy: actor.id,
          submittedRole: actor.role,
          submittedAt: now,
        },
      });
      await announceLeave(tx, created, s.startsAt, now);
      await recordChange(exec(tx), {
        action: 'leave.submit',
        entityType: 'LeaveRequest',
        entityId: created.id,
        after: created,
        personal: ['reason'],
      });
      return view(created, s);
    });
  }

  /** GET /leave-requests: a family their Student's; the centre any (by Student or status). */
  async list(actor: AuthUser, q: LeaveQuery, now = new Date()) {
    let relation: string | null = null;
    if (!isCentreRole(actor.role)) {
      if (!q.studentId) throw new BadRequestException('studentId is required');
      relation = (await this.family.member(actor, q.studentId)).relation;
    }
    const rows = await this.prisma.leaveRequest.findMany({
      where: {
        ...(q.studentId && { studentId: q.studentId }),
        ...(q.status && { status: q.status }),
      },
      orderBy: { submittedAt: 'desc' },
      take: 200,
    });
    const sessions = new Map(
      (
        await this.prisma.session.findMany({
          where: { id: { in: [...new Set(rows.map((r) => r.sessionId))] } },
        })
      ).map((s) => [s.id, s]),
    );
    return rows.map((r) => {
      const s = sessions.get(r.sessionId);
      const open = !!s && s.status === 'SCHEDULED' && now < s.startsAt;
      return {
        ...view(r, s),
        /** The viewer is the primary Parent and may still answer this minor's request. */
        canAnswer: open && r.status === 'PENDING_PARENT' && relation === 'primary-parent',
        canCancel:
          open &&
          (r.status === 'PENDING_PARENT' || r.status === 'ACCEPTED') &&
          (relation === null || mayCancel(relation, r.submittedBy, actor.id)),
      };
    });
  }

  /** The primary Parent confirms a minor's own request, before the start (C4 otherwise). */
  approve(actor: AuthUser, id: string, input: LeaveDecision, now = new Date()) {
    return this.decide(actor, id, 'ACCEPTED', input, now);
  }

  /** The primary Parent turns a minor's request down: the Student is expected at the Session. */
  reject(actor: AuthUser, id: string, input: LeaveDecision, now = new Date()) {
    return this.decide(actor, id, 'REJECTED', input, now);
  }

  /** Withdraw a live request before the start: whoever in the family may send one, or the centre. */
  async cancel(actor: AuthUser, id: string, now = new Date()) {
    const l = await this.find(id);
    if (!isCentreRole(actor.role)) {
      const m = await this.family.member(actor, l.studentId);
      if (!mayCancel(m.relation, l.submittedBy, actor.id)) {
        throw new ForbiddenException({
          message: 'only who sent the request, or the primary Parent, withdraws it',
          code: 'NOT_YOUR_REQUEST',
        });
      }
    }
    return this.transition(actor, l, ['PENDING_PARENT', 'ACCEPTED'], 'CANCELLED', {}, now);
  }

  /**
   * The Attendance each Student with a live request gets at this Session (C4, C5), decided at its
   * start: by then a request still waiting for the primary Parent counts as late.
   */
  async expected(
    db: Tx | PrismaService,
    sessionId: string,
  ): Promise<Map<string, AttendanceStatus>> {
    const live = await db.leaveRequest.findMany({
      where: { sessionId, status: { in: [...LIVE] } },
    });
    return new Map(
      live.flatMap((l) => {
        const status = attendanceFor(l);
        return status ? [[l.studentId, status] as const] : [];
      }),
    );
  }

  /** Live requests of a Session, for the Tutor's sheet. */
  live(db: Tx | PrismaService, sessionId: string) {
    return db.leaveRequest.findMany({ where: { sessionId, status: { in: [...LIVE] } } });
  }

  // ---------------------------------------------------------------- helpers

  private async decide(
    actor: AuthUser,
    id: string,
    to: 'ACCEPTED' | 'REJECTED',
    input: LeaveDecision,
    now: Date,
  ) {
    const l = await this.find(id);
    const m = await this.family.member(actor, l.studentId);
    if (m.relation !== 'primary-parent') {
      throw new ForbiddenException({
        message: "only the primary Parent answers a minor's leave request",
        code: 'PRIMARY_PARENT_ONLY',
      });
    }
    return this.transition(actor, l, ['PENDING_PARENT'], to, input, now);
  }

  private async transition(
    actor: AuthUser,
    l: LeaveRequest,
    from: LeaveRequest['status'][],
    to: LeaveRequest['status'],
    input: LeaveDecision,
    now: Date,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const s = await this.lockSession(tx, l.sessionId);
      this.beforeStart(s, now);
      const { count } = await tx.leaveRequest.updateMany({
        where: { id: l.id, status: { in: from } },
        data: { status: to, decidedBy: actor.id, decidedAt: now, decisionNote: input.note || null },
      });
      if (count === 0) {
        throw new ConflictException({
          message: `the request is no longer ${from.join(' or ')}`,
          code: 'LEAVE_CHANGED',
        });
      }
      const after = await tx.leaveRequest.findUniqueOrThrow({ where: { id: l.id } });
      await announceLeave(tx, after, s.startsAt, now);
      await recordChange(exec(tx), {
        action: `leave.${to === 'ACCEPTED' ? 'approve' : to === 'REJECTED' ? 'reject' : 'cancel'}`,
        entityType: 'LeaveRequest',
        entityId: l.id,
        before: { status: l.status },
        after: { status: after.status, decisionNote: after.decisionNote },
        personal: ['decisionNote'],
      });
      return view(after, s);
    });
  }

  private async find(id: string) {
    const l = await this.prisma.leaveRequest.findUnique({ where: { id } });
    if (!l) throw new NotFoundException('leave request not found');
    return l;
  }

  /** The Session row, locked: a request and the Attendance sheet never cross at the start. */
  private async lockSession(tx: Tx, sessionId: string) {
    await tx.$executeRawUnsafe('SELECT 1 FROM sessions WHERE id = $1::uuid FOR UPDATE', sessionId);
    const s = await tx.session.findUnique({ where: { id: sessionId } });
    if (!s) throw new NotFoundException('session not found');
    return s;
  }

  /** Requests are sent, answered and withdrawn before the Session starts. */
  private beforeStart(s: Session, now: Date) {
    if (s.status !== 'SCHEDULED') {
      throw new UnprocessableEntityException({
        message: `the session is ${s.status}`,
        code: 'SESSION_NOT_SCHEDULED',
      });
    }
    if (now >= s.startsAt) {
      throw new UnprocessableEntityException({
        message: 'the session has already started (docs/08 §5.2)',
        code: 'SESSION_STARTED',
      });
    }
  }
}
