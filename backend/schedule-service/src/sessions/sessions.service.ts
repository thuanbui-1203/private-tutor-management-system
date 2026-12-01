import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  enqueueEvent,
  recordChange,
  todayInVietnam,
  type AuthUser,
  type SqlExecutor,
} from '@tms/common';
import { isCentreRole } from '@tms/contracts';
import { z } from 'zod';
import type { Prisma, Session, SessionKind, SessionStatus } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { addDays, dateOnly, toInstant, type PlannedSession } from '../schedules/calendar';
import { BUSY, SchedulesService, TRIAL_SESSION_LIMIT } from '../schedules/schedules.service';
import { StudentClient } from './student.client';

type Tx = Prisma.TransactionClient;
const exec = (tx: Tx) => tx as unknown as SqlExecutor;
const HOUR = 3_600_000;
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'expected HH:MM');

/** A Tutor may open a Session this long before it starts (state diagram: "trong khung giờ học"). */
export const START_EARLY_MINUTES = 15;
/** BR-SC-06: no Attendance this long after the end → MISSED. */
export const MISSED_AFTER_HOURS = 24;
/** BR-SC-09: a MISSED Session can still be handled (attendance, cancel) this long after its end. */
export const editWindowHours = () => Number(process.env.ATTENDANCE_EDIT_WINDOW_HOURS ?? 48);

const Slot = z
  .object({ date: z.iso.date(), startTime: time, endTime: time })
  .refine((s) => s.startTime < s.endTime, {
    message: 'endTime must be after startTime',
    path: ['endTime'],
  });

export const SessionInput = z
  .object({
    classId: z.uuid(),
    date: z.iso.date(),
    startTime: time,
    endTime: time,
    /** Makeup session: the CANCELLED / MISSED Session it replaces (BR-SC-05). */
    makeupOf: z.uuid().optional(),
  })
  .refine((s) => s.startTime < s.endTime, {
    message: 'endTime must be after startTime',
    path: ['endTime'],
  });
export type SessionInput = z.infer<typeof SessionInput>;

export const RescheduleInput = Slot;
export type RescheduleInput = z.infer<typeof RescheduleInput>;

export const CancelInput = z.object({ reason: z.string().trim().min(1).max(500) });
export type CancelInput = z.infer<typeof CancelInput>;

export const SessionQuery = z
  .object({
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    classId: z.uuid().optional(),
    /** Required for PARENT / STUDENT: whose Sessions to show. */
    studentId: z.uuid().optional(),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, {
    message: 'to is before from',
    path: ['to'],
  });
export type SessionQuery = z.infer<typeof SessionQuery>;
/** The longest window GET /sessions returns (a quarter). */
const MAX_RANGE_DAYS = 93;
/** How many upcoming trial Sessions the centre console lists (docs/08 P7). */
const DASHBOARD_TRIALS = 10;

export interface SessionView {
  id: string;
  classId: string;
  tutorId: string;
  scheduleId: string | null;
  date: string;
  startTime: string;
  endTime: string;
  startsAt: string;
  endsAt: string;
  status: SessionStatus;
  kind: SessionKind;
  makeupOf: string | null;
  cancelReason: string | null;
  /** The Tutor's Join / Start / End presses (docs/11 §4.2). */
  joinedAt: string | null;
  startedAt: string | null;
  endedAt: string | null;
}

const iso = (d: Date | null) => d?.toISOString() ?? null;

export const view = (s: Session): SessionView => ({
  id: s.id,
  classId: s.classId,
  tutorId: s.tutorId,
  scheduleId: s.scheduleId,
  date: dateOnly(s.date),
  startTime: s.startTime,
  endTime: s.endTime,
  startsAt: s.startsAt.toISOString(),
  endsAt: s.endsAt.toISOString(),
  status: s.status,
  kind: s.kind,
  makeupOf: s.makeupOf,
  cancelReason: s.cancelReason,
  joinedAt: iso(s.joinedAt),
  startedAt: iso(s.startedAt),
  endedAt: iso(s.endedAt),
});

const planned = (date: string, startTime: string, endTime: string): PlannedSession => ({
  date,
  startTime,
  endTime,
  startsAt: toInstant(date, startTime),
  endsAt: toInstant(date, endTime),
});

/** Session state changes: docs/diagrams/09-state-lifecycle.puml (Session), docs/01 §4.4. */
@Injectable()
export class SessionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly schedules: SchedulesService,
    private readonly students: StudentClient,
  ) {}

  /** POST /sessions: a one-off Session, or a Makeup session when `makeupOf` is set. */
  async create(actor: AuthUser, input: SessionInput, now = new Date()) {
    const cls = await this.schedules.ownedClass(actor, input.classId);
    const slot = this.futureSlot(input, now);
    return this.prisma.$transaction(async (tx) => {
      await this.lockTutor(tx, cls.tutorId);
      if (cls.kind === 'TRIAL') await this.checkTrialRoom(tx, cls.classId);
      if (input.makeupOf) await this.checkMakeupTarget(tx, input.makeupOf, input.classId);
      await this.refuseConflicts(tx, cls.tutorId, slot);
      const [session] = await this.schedules.insertSessions(
        tx,
        { classId: cls.classId, tutorId: cls.tutorId },
        [slot],
        input.makeupOf,
      );
      await recordChange(exec(tx), {
        action: 'session.create',
        entityType: 'Session',
        entityId: session.id,
        after: session,
      });
      return view(session);
    });
  }

  /**
   * The Tutor's "Vào lớp" (docs/11 §4.2): records when they first opened the room (or arrived, for
   * an OFFLINE class), from 15 minutes before the start until the end. Only the Session's own
   * Tutor, never someone acting for them. Pressing again keeps the first time.
   */
  async join(actor: AuthUser, id: string, now = new Date()) {
    const s = await this.prisma.session.findUnique({ where: { id } });
    if (!s || s.tutorId !== actor.id) throw new NotFoundException('session not found');
    this.expect(s, ['SCHEDULED', 'IN_PROGRESS', 'COMPLETED']);
    this.inTeachingWindow(s, now, 'joined');
    if (s.joinedAt) return view(s);
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.session.updateMany({
        where: { id, joinedAt: null },
        data: { joinedAt: now },
      });
      const after = await tx.session.findUniqueOrThrow({ where: { id } });
      if (count > 0) {
        await recordChange(exec(tx), {
          action: 'session.join',
          entityType: 'Session',
          entityId: id,
          after: { joinedAt: after.joinedAt },
        });
      }
      return view(after);
    });
  }

  /**
   * SCHEDULED → IN_PROGRESS, only from 15 minutes before the start until the end, recording
   * `startedAt` (docs/11 §4.2). A Session whose Attendance was taken before anyone pressed Start
   * (COMPLETED, or IN_PROGRESS without a time) only gets its `startedAt`, inside the same window.
   */
  async start(actor: AuthUser, id: string, now = new Date()) {
    const s = await this.owned(actor, id);
    const late = s.startedAt === null && (s.status === 'IN_PROGRESS' || s.status === 'COMPLETED');
    if (!late) this.expect(s, ['SCHEDULED']);
    this.inTeachingWindow(s, now, 'started');
    if (late) return view(await this.stamp('session.start', s, { startedAt: now }));
    return view(
      await this.transition(
        'session.start',
        id,
        'SCHEDULED',
        { status: 'IN_PROGRESS', startedAt: now },
        async () => undefined,
      ),
    );
  }

  /**
   * The Tutor's "Kết thúc" (docs/11 §4.2): records `endedAt` once, after Start, until 24 hours after
   * the scheduled end. Does not complete the Session: the first Attendance save still does.
   */
  async end(actor: AuthUser, id: string, now = new Date()) {
    const s = await this.owned(actor, id);
    this.expect(s, ['IN_PROGRESS', 'COMPLETED']);
    if (!s.startedAt) throw new ConflictException('start the session before ending it');
    if (s.endedAt) throw new ConflictException('the session has already been ended');
    if (now.getTime() > s.endsAt.getTime() + MISSED_AFTER_HOURS * HOUR) {
      throw new UnprocessableEntityException(
        `a session can only be ended until ${MISSED_AFTER_HOURS}h after it was due to end`,
      );
    }
    return view(await this.stamp('session.end', s, { endedAt: now }));
  }

  /** SCHEDULED / IN_PROGRESS / MISSED (within the edit window) → CANCELLED; nobody is charged (BR-SC-04). */
  async cancel(actor: AuthUser, id: string, input: CancelInput, now = new Date()) {
    const s = await this.owned(actor, id);
    this.expect(s, ['SCHEDULED', 'IN_PROGRESS', 'MISSED']);
    if (s.status === 'MISSED' && now.getTime() > s.endsAt.getTime() + editWindowHours() * HOUR) {
      throw new UnprocessableEntityException(
        `this missed session is locked (more than ${editWindowHours()}h after it ended, BR-SC-09)`,
      );
    }
    const cancelled = await this.transition(
      'session.cancel',
      id,
      s.status,
      {
        status: 'CANCELLED',
        cancelReason: input.reason,
        cancelledAt: now,
        cancelledBy: actor.id,
        cancelledByRole: actor.role,
      },
      (tx) =>
        enqueueEvent(exec(tx), 'SessionCancelled', {
          sessionId: id,
          reason: input.reason,
          cancelledBy: actor.id,
        }),
    );
    return view(cancelled);
  }

  /**
   * SCHEDULED → RESCHEDULED plus a new Session at the new time (makeup_of = the old one).
   * Publishes exactly one SessionRescheduled: not a SessionCancelled + SessionScheduled pair.
   */
  async reschedule(actor: AuthUser, id: string, input: RescheduleInput, now = new Date()) {
    const s = await this.owned(actor, id);
    this.expect(s, ['SCHEDULED']);
    const slot = this.futureSlot(input, now);
    if (
      slot.startsAt.getTime() === s.startsAt.getTime() &&
      slot.endsAt.getTime() === s.endsAt.getTime()
    ) {
      throw new BadRequestException('the new time is the same as the current one');
    }
    return this.prisma.$transaction(async (tx) => {
      await this.lockTutor(tx, s.tutorId);
      await this.refuseConflicts(tx, s.tutorId, slot, id);
      const moved = await tx.session.updateMany({
        where: { id, status: 'SCHEDULED' },
        data: { status: 'RESCHEDULED' },
      });
      if (moved.count === 0) throw new ConflictException('the session changed; reload and retry');
      const next = await this.schedules.createSession(
        tx,
        { id: s.scheduleId, classId: s.classId, tutorId: s.tutorId },
        slot,
        id,
        s.kind,
      );
      await enqueueEvent(exec(tx), 'SessionRescheduled', {
        oldSessionId: id,
        newSessionId: next.id,
        classId: s.classId,
        newStartAt: next.startsAt.toISOString(),
        studentIds: await this.schedules.roster(tx, s.classId),
      });
      await this.schedules.publishChanged(tx, { ...s, status: 'RESCHEDULED' });
      await this.schedules.publishChanged(tx, next);
      await recordChange(exec(tx), {
        action: 'session.reschedule',
        entityType: 'Session',
        entityId: id,
        before: { status: s.status, startsAt: s.startsAt, endsAt: s.endsAt },
        after: { status: 'RESCHEDULED', newSessionId: next.id, newStartsAt: next.startsAt },
      });
      return { old: view({ ...s, status: 'RESCHEDULED' }), session: view(next) };
    });
  }

  /** GET /sessions: Tutors their own, Admin / Staff all, Parents / Students one Student's. */
  async list(actor: AuthUser, q: SessionQuery) {
    const from = q.from ?? todayInVietnam();
    const to = q.to ?? addDays(from, 30);
    if (addDays(from, MAX_RANGE_DAYS) < to) {
      throw new BadRequestException(`at most ${MAX_RANGE_DAYS} days per request`);
    }
    const range = {
      gte: new Date(`${from}T00:00:00Z`),
      lte: new Date(`${to}T00:00:00Z`),
    };
    let scope: Prisma.SessionWhereInput;
    if (isCentreRole(actor.role)) scope = {};
    else if (actor.role === 'TUTOR') scope = { tutorId: actor.id };
    else scope = await this.studentScope(actor, q.studentId);
    const rows = await this.prisma.session.findMany({
      where: { AND: [scope, { date: range }, ...(q.classId ? [{ classId: q.classId }] : [])] },
      orderBy: [{ startsAt: 'asc' }],
    });
    return rows.map(view);
  }

  /**
   * GET /sessions/dashboard (Admin, Staff; docs/08 P7): what waits for the centre after and before
   * Sessions. Disputes still open, Tutor ratings still to moderate, minors' leave requests still
   * waiting for the primary Parent, and the free trial Sessions not taught yet (the nearest first).
   */
  async dashboard(now = new Date()) {
    const upcoming: Prisma.SessionWhereInput = {
      kind: 'TRIAL',
      status: { in: ['SCHEDULED', 'IN_PROGRESS'] },
      endsAt: { gt: now },
    };
    const [openDisputes, pendingRatings, leaveAwaitingParent, upcomingTrials, nextTrials] =
      await Promise.all([
        this.prisma.sessionConfirmation.count({ where: { status: 'DISPUTED' } }),
        this.prisma.tutorRating.count({ where: { status: 'PENDING' } }),
        this.prisma.leaveRequest.count({ where: { status: 'PENDING_PARENT' } }),
        this.prisma.session.count({ where: upcoming }),
        this.prisma.session.findMany({
          where: upcoming,
          orderBy: { startsAt: 'asc' },
          take: DASHBOARD_TRIALS,
        }),
      ]);
    return {
      openDisputes,
      pendingRatings,
      leaveAwaitingParent,
      upcomingTrials,
      nextTrials: nextTrials.map(view),
    };
  }

  /** Hourly (BR-SC-06): SCHEDULED / IN_PROGRESS Sessions 24h past their end without Attendance → MISSED. */
  async markMissed(now = new Date()): Promise<number> {
    const { count } = await this.prisma.session.updateMany({
      where: {
        status: { in: ['SCHEDULED', 'IN_PROGRESS'] },
        endsAt: { lt: new Date(now.getTime() - MISSED_AFTER_HOURS * HOUR) },
      },
      data: { status: 'MISSED' },
    });
    return count;
  }

  // ---------------------------------------------------------------- helpers

  /**
   * A Parent / Student sees the Sessions of the Classes the Student is (or was) on the Roster of,
   * only while they were enrolled. Sessions carry no other Student's data (BR-SC-10).
   */
  private async studentScope(actor: AuthUser, studentId?: string) {
    if (!studentId) throw new BadRequestException('studentId is required');
    let relation;
    try {
      relation = await this.students.relation(studentId, actor.id);
    } catch {
      throw new ServiceUnavailableException('student service unavailable; try again shortly');
    }
    if (!relation || relation === 'tutor') throw new NotFoundException('student not found');
    const memberships = await this.prisma.rosterEntry.findMany({ where: { studentId } });
    if (memberships.length === 0) return { id: { in: [] } } satisfies Prisma.SessionWhereInput;
    return {
      OR: memberships.map((m) => ({
        classId: m.classId,
        date: { gte: m.joinedAt, ...(m.leftAt && { lt: m.leftAt }) },
      })),
    } satisfies Prisma.SessionWhereInput;
  }

  private async owned(actor: AuthUser, id: string): Promise<Session> {
    const s = await this.prisma.session.findUnique({ where: { id } });
    if (!s || (!isCentreRole(actor.role) && s.tutorId !== actor.id)) {
      throw new NotFoundException('session not found');
    }
    return s;
  }

  /** Join and Start: from START_EARLY_MINUTES before the start until the scheduled end. */
  private inTeachingWindow(s: Session, now: Date, what: string) {
    if (now.getTime() < s.startsAt.getTime() - START_EARLY_MINUTES * 60_000 || now >= s.endsAt) {
      throw new UnprocessableEntityException(
        `a session can only be ${what} from ${START_EARLY_MINUTES} minutes before it begins until it ends`,
      );
    }
  }

  /**
   * Sets one press time once (compare-and-set on it still being empty), publishes the Session's
   * new state and records the change. The status is left as it is.
   */
  private stamp(
    action: string,
    s: Session,
    data: { startedAt: Date } | { endedAt: Date },
  ): Promise<Session> {
    const field = 'startedAt' in data ? 'startedAt' : 'endedAt';
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.session.updateMany({
        where: { id: s.id, status: s.status, [field]: null },
        data,
      });
      if (count === 0) throw new ConflictException('the session changed; reload and retry');
      const after = await tx.session.findUniqueOrThrow({ where: { id: s.id } });
      await this.schedules.publishChanged(tx, after, await this.present(tx, after));
      await recordChange(exec(tx), {
        action,
        entityType: 'Session',
        entityId: s.id,
        after: { [field]: after[field] },
      });
      return after;
    });
  }

  /** Who was there, so a SessionChanged for a COMPLETED Session keeps its presentStudentIds. */
  private async present(tx: Tx, s: Session): Promise<string[]> {
    if (s.status !== 'COMPLETED') return [];
    const rows = await tx.attendance.findMany({
      where: { sessionId: s.id, status: { in: ['PRESENT', 'LATE'] } },
      select: { studentId: true },
    });
    return rows.map((r) => r.studentId);
  }

  private expect(s: Session, allowed: SessionStatus[]) {
    if (!allowed.includes(s.status)) {
      throw new ConflictException(`not allowed while the session is ${s.status}`);
    }
  }

  /** Compare-and-set on the status, so two concurrent requests cannot both win. */
  private transition(
    action: string,
    id: string,
    from: SessionStatus,
    data: Prisma.SessionUpdateManyMutationInput,
    publish: (tx: Tx) => Promise<unknown>,
  ): Promise<Session> {
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.session.updateMany({ where: { id, status: from }, data });
      if (count === 0) throw new ConflictException('the session changed; reload and retry');
      await publish(tx);
      const after = await tx.session.findUniqueOrThrow({ where: { id } });
      await this.schedules.publishChanged(tx, after);
      await recordChange(exec(tx), {
        action,
        entityType: 'Session',
        entityId: id,
        before: { status: from },
        after: {
          status: after.status,
          ...(data.cancelReason ? { cancelReason: after.cancelReason } : {}),
          ...(data.startedAt ? { startedAt: after.startedAt } : {}),
        },
      });
      return after;
    });
  }

  private futureSlot(s: { date: string; startTime: string; endTime: string }, now: Date) {
    const slot = planned(s.date, s.startTime, s.endTime);
    if (slot.startsAt <= now)
      throw new UnprocessableEntityException('the time must be in the future');
    return slot;
  }

  private lockTutor(tx: Tx, tutorId: string) {
    return tx.$executeRawUnsafe('SELECT pg_advisory_xact_lock(hashtext($1))', tutorId);
  }

  private async refuseConflicts(tx: Tx, tutorId: string, slot: PlannedSession, ignore?: string) {
    const conflicts = await this.schedules.conflicts(tx, tutorId, [slot], ignore);
    if (conflicts.length) {
      throw new ConflictException({
        message: "the time overlaps the Tutor's other Sessions (BR-SC-01)",
        conflicts,
      });
    }
  }

  /** A trial Class has at most TRIAL_SESSION_LIMIT Sessions that are or were held (C3). */
  private async checkTrialRoom(tx: Tx, classId: string) {
    const held = await tx.session.count({ where: { classId, status: { in: [...BUSY] } } });
    if (held >= TRIAL_SESSION_LIMIT) {
      throw new UnprocessableEntityException({
        message: `a trial has at most ${TRIAL_SESSION_LIMIT} Sessions (docs/08 §4.2)`,
        code: 'TRIAL_SESSION_LIMIT',
      });
    }
  }

  /** BR-SC-05: a Makeup session replaces a CANCELLED / MISSED Session of the same Class, once. */
  private async checkMakeupTarget(tx: Tx, makeupOf: string, classId: string) {
    const original = await tx.session.findUnique({ where: { id: makeupOf } });
    if (!original || original.classId !== classId) {
      throw new UnprocessableEntityException('makeupOf must be a session of the same class');
    }
    if (original.status !== 'CANCELLED' && original.status !== 'MISSED') {
      throw new UnprocessableEntityException('only a cancelled or missed session can be made up');
    }
    const existing = await tx.session.findFirst({
      where: { makeupOf, status: { not: 'CANCELLED' } },
    });
    if (existing) {
      throw new ConflictException({
        message: 'this session already has a makeup session',
        sessionId: existing.id,
      });
    }
  }
}
