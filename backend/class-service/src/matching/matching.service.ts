import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  enqueueEvent,
  HttpError,
  recordChange,
  todayInVietnam,
  type AuthUser,
  type SqlExecutor,
} from '@tms/common';
import { isCentreRole, type InternalStudentResponse, type StudentRelation } from '@tms/contracts';
import { z } from 'zod';
import type {
  LearningMatch,
  LearningRequest,
  LearningRequestStatus,
  LearningRequestStep,
  Prisma,
  TrialFeedback,
} from '../generated/prisma/client';
import { CatalogService } from '../classes/catalog.service';
import { ClassesService, listingProblem } from '../classes/classes.service';
import { EnrollmentsService } from '../enrollments/enrollments.service';
import { StudentClient } from '../enrollments/student.client';
import { PrismaService } from '../prisma/prisma.service';

type Tx = Prisma.TransactionClient;
const exec = (tx: Tx) => tx as unknown as SqlExecutor;

// ---------------------------------------------------------------- inputs

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'expected HH:MM');
const Slot = z
  .object({ weekday: z.number().int().min(1).max(7), startTime: time, endTime: time })
  .refine((s) => s.startTime < s.endTime, { message: 'endTime must be after startTime' });

export const NewLearningRequest = z
  .object({
    studentId: z.uuid(),
    /** Scenario 1 (docs/08 §4.2): a Class from the catalog, or a VERIFIED Tutor by name. */
    classId: z.uuid().optional(),
    tutorId: z.uuid().optional(),
    /** Scenario 2: the request form. */
    subject: z.string().trim().min(1).max(50).optional(),
    grade: z.number().int().min(1).max(12).optional(),
    goal: z.string().trim().max(1000).optional(),
    mode: z.enum(['OFFLINE', 'ONLINE', 'HYBRID']).optional(),
    provinceCode: z.number().int().positive().optional(),
    wardCode: z.number().int().positive().optional(),
    preferredSlots: z.array(Slot).max(14).default([]),
    tutorWishes: z.string().trim().max(500).optional(),
    budget: z.number().int().positive().max(100_000_000).optional(),
    note: z.string().trim().max(500).optional(),
  })
  .refine((r) => !(r.classId && r.tutorId), {
    message: 'name a class or a tutor, not both',
    path: ['tutorId'],
  })
  .refine((r) => r.classId || r.subject, {
    message: 'say which subject (or pick a class)',
    path: ['subject'],
  })
  .superRefine((r, ctx) => {
    const problem = listingProblem({
      mode: r.mode === 'ONLINE' ? 'ONLINE' : null,
      provinceCode: r.provinceCode ?? null,
      wardCode: r.wardCode ?? null,
    });
    if (problem) ctx.addIssue({ code: 'custom', message: problem });
  });
export type NewLearningRequest = z.infer<typeof NewLearningRequest>;

export const RequestQuery = z.object({
  studentId: z.uuid().optional(),
  status: z
    .enum([
      'SUBMITTED',
      'MATCHING',
      'PROPOSED',
      'TRIAL_SCHEDULED',
      'TRIAL_DONE',
      'ENROLLED',
      'CANCELLED',
    ])
    .optional(),
  /** Centre only: the Student's name or the subject (docs/11 S1). */
  q: z.string().trim().max(100).optional(),
});
export type RequestQuery = z.infer<typeof RequestQuery>;

const PayRateAmount = z.number().int().positive().max(100_000_000);
export const SetPayRate = z.object({ payRate: PayRateAmount });

export const ProposeTutors = z.object({
  tutors: z
    .array(
      z.object({
        tutorId: z.uuid(),
        /**
         * VND per hour the Tutor is paid in the Class the Student then joins, instead of their
         * rank's rate (docs/11 §1); the trial is always paid at the rank's rate. Only an Admin
         * may set it (P0: Staff never touch payroll); left out, the Class follows the rank.
         */
        payRate: PayRateAmount.optional(),
        note: z.string().trim().max(500).optional(),
      }),
    )
    .min(1)
    .max(3)
    .refine((t) => new Set(t.map((x) => x.tutorId)).size === t.length, {
      message: 'each tutor at most once',
    }),
});
export type ProposeTutors = z.infer<typeof ProposeTutors>;

export const ChooseMatch = z.object({ matchId: z.uuid() });
export const Assessment = z.object({
  assessment: z.string().trim().min(1).max(2000),
  plan: z.string().trim().min(1).max(2000),
});
export type Assessment = z.infer<typeof Assessment>;
export const Feedback = z.object({
  fit: z.number().int().min(1).max(5),
  comment: z.string().trim().max(1000).optional(),
});
export type Feedback = z.infer<typeof Feedback>;
export const Reason = z.object({ reason: z.string().trim().min(1).max(500) });
export const EnrollInto = z.object({ classId: z.uuid() });

// ---------------------------------------------------------------- views

type Full = LearningRequest & {
  matches: (LearningMatch & { feedback: TrialFeedback[] })[];
  steps: LearningRequestStep[];
};
type ClassRef = { id: string; name: string; subject: string };
/** One change to a locked request: what to record as its Change. */
type Work = (
  tx: Tx,
  r: Full,
) => Promise<{
  action: string;
  entityType?: string;
  entityId?: string;
  before?: unknown;
  after: unknown;
  personal?: string[];
}>;

const FAMILY: StudentRelation[] = ['self', 'primary-parent', 'secondary-parent'];
const OPEN_STATES: LearningRequestStatus[] = [
  'SUBMITTED',
  'MATCHING',
  'PROPOSED',
  'TRIAL_SCHEDULED',
  'TRIAL_DONE',
];
const ENROLLABLE: LearningRequestStatus[] = ['SUBMITTED', 'MATCHING', 'PROPOSED', 'TRIAL_DONE'];
const LIVE_MATCH = ['PROPOSED', 'CHOSEN'] as const;
/** A Tutor reads a request only while their own proposal is live (or became the enrollment). */
const TUTOR_SEES: LearningMatch['status'][] = ['PROPOSED', 'CHOSEN', 'ENROLLED'];
/** The open steps the centre's console counts (docs/08 P7); ENROLLED and CANCELLED are done. */
const DASHBOARD_STATUSES = [
  'SUBMITTED',
  'MATCHING',
  'PROPOSED',
  'TRIAL_SCHEDULED',
  'TRIAL_DONE',
] as const satisfies readonly LearningRequestStatus[];
/** How many of the oldest waiting requests the console lists. */
const DASHBOARD_ITEMS = 5;
const PERSONAL = ['studentName', 'note', 'goal', 'tutorWishes', 'cancelReason'];

const iso = (d: Date | null) => d?.toISOString() ?? null;
const slots = (v: Prisma.JsonValue) => (Array.isArray(v) ? v : []);

/** What a proposed Tutor sees (docs/08 §4.2): the learner's needs at ward level, no family contact. */
function tutorView(r: LearningRequest, m: LearningMatch) {
  return {
    id: r.id,
    status: r.status,
    studentName: r.studentName,
    subject: r.subject,
    grade: r.grade,
    goal: r.goal,
    mode: r.mode,
    provinceCode: r.provinceCode,
    wardCode: r.wardCode,
    preferredSlots: slots(r.preferredSlots),
    createdAt: r.createdAt.toISOString(),
    match: {
      id: m.id,
      status: m.status,
      payRate: m.payRate,
      note: m.note,
      trialClassId: m.trialClassId,
      assessment: m.assessment,
      plan: m.plan,
      assessedAt: iso(m.assessedAt),
    },
  };
}

/**
 * Staff see everything; the family sees their request, the Tutors proposed and the trial's
 * outcome, never a Tutor's pay (C10), who at the centre did what, nor the centre's internal
 * reasons for ending a proposal (a switch of Tutor, a new list): they may judge the Tutor.
 */
function fullView(r: Full, refs: Map<string, ClassRef>, centre: boolean) {
  return {
    id: r.id,
    studentId: r.studentId,
    studentName: r.studentName,
    classId: r.classId,
    class: (r.classId && refs.get(r.classId)) || null,
    tutorId: r.tutorId,
    note: r.note,
    status: r.status,
    proposalId: r.proposalId,
    subject: r.subject,
    grade: r.grade,
    goal: r.goal,
    mode: r.mode,
    provinceCode: r.provinceCode,
    wardCode: r.wardCode,
    preferredSlots: slots(r.preferredSlots),
    enrollmentId: r.enrollmentId,
    cancelReason: r.cancelReason,
    createdAt: r.createdAt.toISOString(),
    ...(centre && {
      tutorWishes: r.tutorWishes,
      budget: r.budget,
      assignedTo: r.assignedTo,
      createdBy: r.createdBy,
    }),
    matches: r.matches.map((m) => ({
      id: m.id,
      tutorId: m.tutorId,
      status: m.status,
      note: m.note,
      trialClassId: m.trialClassId,
      trialClass: (m.trialClassId && refs.get(m.trialClassId)) || null,
      assessment: m.assessment,
      plan: m.plan,
      assessedAt: iso(m.assessedAt),
      createdAt: m.createdAt.toISOString(),
      feedback: m.feedback.map((f) => ({
        role: f.role,
        fit: f.fit,
        comment: f.comment,
        ...(centre && { userId: f.userId }),
        createdAt: f.createdAt.toISOString(),
      })),
      ...(centre && {
        payRate: m.payRate,
        payRateSetBy: m.payRateSetBy,
        proposedBy: m.proposedBy,
        endReason: m.endReason,
      }),
    })),
    steps: r.steps.map((s) => ({
      from: s.fromStatus,
      to: s.toStatus,
      actorRole: s.actorRole,
      note: centre || !isInternalNote(s) ? s.note : null,
      at: s.at.toISOString(),
      ...(centre && { actorId: s.actorId }),
    })),
  };
}

/** Staff's reason for switching Tutor (TRIAL_DONE → MATCHING) stays inside the centre. */
const isInternalNote = (s: LearningRequestStep) =>
  s.fromStatus === 'TRIAL_DONE' && s.toStatus === 'MATCHING';

const INCLUDE = {
  matches: { include: { feedback: true }, orderBy: { createdAt: 'asc' } },
  steps: { orderBy: { at: 'asc' } },
} as const satisfies Prisma.LearningRequestInclude;

/** One status step (docs/08 §4.2: who did it and when). */
export async function recordStep(
  tx: Tx,
  requestId: string,
  from: LearningRequestStatus | null,
  to: LearningRequestStatus,
  actor: Pick<AuthUser, 'id' | 'role'>,
  note?: string,
) {
  await tx.learningRequestStep.create({
    data: {
      requestId,
      fromStatus: from,
      toStatus: to,
      actorId: actor.id,
      actorRole: actor.role,
      note: note ?? null,
    },
  });
}

/**
 * LearningRequests and their matching (docs/08 §4.2, C3): the family asks, Staff propose 1–3
 * Tutors, the family picks one, a free trial of up to 2 Sessions (a TRIAL Class), the Tutor's
 * assessment and the family's fit, then a regular enrollment or another Tutor.
 */
@Injectable()
export class MatchingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalog: CatalogService,
    private readonly classes: ClassesService,
    private readonly enrollments: EnrollmentsService,
    private readonly students: StudentClient,
  ) {}

  // ---------------------------------------------------------------- family

  /**
   * POST /learning-requests. The primary Parent, or the Student from 18 (a minor sends a
   * proposal to their Parent instead, BR-CL-09); Staff for any Student (a walk-in or a call).
   */
  async create(actor: AuthUser, body: NewLearningRequest) {
    const student = await this.student(body.studentId);
    if (!isCentreRole(actor.role)) {
      const relation = await this.relation(body.studentId, actor.id);
      if (!relation || !FAMILY.includes(relation)) throw new NotFoundException('student not found');
      if (relation === 'secondary-parent')
        throw new ForbiddenException('the primary Parent asks the centre for lessons');
      if (relation === 'self' && student.minor) {
        throw new UnprocessableEntityException({
          message: 'under 18, send the class or tutor to your Parent as a proposal',
          code: 'ASK_A_PARENT',
        });
      }
    }
    if (student.status !== 'ACTIVE')
      throw new UnprocessableEntityException(`a ${student.status} Student cannot ask for lessons`);
    let subject = body.subject ?? null;
    if (body.classId) {
      if (!(await this.catalog.isListed(body.classId)))
        throw new NotFoundException('class not found');
      subject ??= (await this.prisma.class.findUniqueOrThrow({ where: { id: body.classId } }))
        .subject;
    }
    if (body.tutorId && !(await this.catalog.isVerifiedTutor(body.tutorId)))
      throw new NotFoundException('tutor not found');

    return this.prisma.$transaction(async (tx) => {
      // One open request per Student and subject, even with two submissions at once.
      await tx.$executeRawUnsafe('SELECT pg_advisory_xact_lock(hashtext($1))', body.studentId);
      const open = await tx.learningRequest.findFirst({
        where: {
          studentId: body.studentId,
          status: { in: OPEN_STATES },
          subject: { equals: subject!, mode: 'insensitive' },
        },
      });
      if (open)
        throw new ConflictException('this Student already has an open request for this subject');
      const created = await tx.learningRequest.create({
        data: {
          studentId: body.studentId,
          studentName: student.fullName,
          classId: body.classId ?? null,
          tutorId: body.tutorId ?? null,
          subject,
          grade: body.grade ?? null,
          goal: body.goal || null,
          mode: body.mode ?? null,
          provinceCode: body.provinceCode ?? null,
          wardCode: body.wardCode ?? null,
          preferredSlots: body.preferredSlots,
          tutorWishes: body.tutorWishes || null,
          budget: body.budget ?? null,
          note: body.note || null,
          createdBy: actor.id,
        },
      });
      await recordStep(tx, created.id, null, 'SUBMITTED', actor);
      await recordChange(exec(tx), {
        action: 'learning-request.create',
        entityType: 'LearningRequest',
        entityId: created.id,
        after: created,
        personal: PERSONAL,
      });
      return this.view(tx, created.id, actor);
    });
  }

  /** The family picks one of the proposed Tutors (the primary Parent, or the Student from 18). */
  async choose(actor: AuthUser, id: string, matchId: string) {
    await this.mustDecide(actor, id);
    return this.change(actor, id, ['PROPOSED'], async (tx, r) => {
      const match = r.matches.find((m) => m.id === matchId && m.status === 'PROPOSED');
      if (!match) throw new NotFoundException('proposal not found');
      if (r.matches.some((m) => m.status === 'CHOSEN'))
        throw new ConflictException('a Tutor was already chosen');
      await tx.learningMatch.update({ where: { id: matchId }, data: { status: 'CHOSEN' } });
      await tx.learningMatch.updateMany({
        where: { requestId: id, status: 'PROPOSED', id: { not: matchId } },
        data: { status: 'NOT_CHOSEN' },
      });
      await recordStep(tx, id, 'PROPOSED', 'PROPOSED', actor, `Chọn gia sư ${match.tutorId}`);
      return { action: 'learning-request.choose', after: { chosenMatchId: matchId } };
    });
  }

  /** The Student or a Parent: how well the trial fitted, 1–5 with a comment (once each, editable). */
  async feedback(actor: AuthUser, id: string, body: Feedback) {
    const r = await this.prisma.learningRequest.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('learning request not found');
    const relation = await this.relation(r.studentId, actor.id);
    if (!relation || !FAMILY.includes(relation))
      throw new NotFoundException('learning request not found');
    return this.change(actor, id, ['TRIAL_SCHEDULED', 'TRIAL_DONE'], async (tx, req) => {
      const match = this.chosen(req);
      await this.mustHaveTrialHeld(tx, match.trialClassId);
      const key = { matchId_userId: { matchId: match.id, userId: actor.id } };
      const before = await tx.trialFeedback.findUnique({ where: key });
      const saved = await tx.trialFeedback.upsert({
        where: key,
        create: {
          matchId: match.id,
          userId: actor.id,
          role: actor.role,
          fit: body.fit,
          comment: body.comment || null,
        },
        update: { fit: body.fit, comment: body.comment || null },
      });
      return {
        action: 'trial-feedback.save',
        entityType: 'TrialFeedback',
        entityId: match.id,
        before,
        after: saved,
        personal: ['comment'],
      };
    });
  }

  // ---------------------------------------------------------------- reading

  /**
   * GET /learning-requests: Admin / Staff every request (filters), the family their Student's
   * (`studentId` required), a Tutor only those they are proposed for, while that proposal is
   * live (PROPOSED, CHOSEN) or became the enrollment (docs/08 §4.2): not chosen or ended → gone.
   */
  async list(actor: AuthUser, q: RequestQuery) {
    if (actor.role === 'TUTOR') {
      const matches = await this.prisma.learningMatch.findMany({
        where: { tutorId: actor.id, status: { in: TUTOR_SEES } },
        include: { request: true },
        orderBy: { createdAt: 'desc' },
        take: 200,
      });
      return matches
        .filter((m) => !q.status || m.request.status === q.status)
        .map((m) => tutorView(m.request, m));
    }
    const centre = isCentreRole(actor.role);
    let canDecide = centre;
    if (!centre) {
      if (!q.studentId) throw new UnprocessableEntityException('studentId is required');
      canDecide = await this.familyDecides(q.studentId, actor.id);
    }
    const rows = await this.prisma.learningRequest.findMany({
      where: {
        ...(q.studentId && { studentId: q.studentId }),
        ...(q.status && { status: q.status }),
        ...(centre &&
          q.q && {
            OR: [
              { studentName: { contains: q.q, mode: 'insensitive' as const } },
              { subject: { contains: q.q, mode: 'insensitive' as const } },
            ],
          }),
      },
      include: INCLUDE,
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    const refs = await this.refs(this.prisma, rows);
    return rows.map((r) => ({ ...fullView(r, refs, centre), canDecide }));
  }

  /** GET /learning-requests/{id}: the same people as the list; anyone else gets 404. */
  async get(actor: AuthUser, id: string) {
    if (actor.role === 'TUTOR') {
      const match = await this.prisma.learningMatch.findFirst({
        where: { requestId: id, tutorId: actor.id, status: { in: TUTOR_SEES } },
        include: { request: true },
        orderBy: { createdAt: 'desc' },
      });
      if (!match) throw new NotFoundException('learning request not found');
      return tutorView(match.request, match);
    }
    let canDecide = true;
    if (!isCentreRole(actor.role)) {
      const r = await this.prisma.learningRequest.findUnique({ where: { id } });
      if (!r) throw new NotFoundException('learning request not found');
      canDecide = await this.familyDecides(r.studentId, actor.id, 'learning request not found');
    }
    return { ...(await this.view(this.prisma, id, actor)), canDecide };
  }

  /**
   * The viewer belongs to the Student's family (404 otherwise); true when they are the one who
   * decides (choose a Tutor, cancel): the primary Parent, or the Student from 18.
   */
  private async familyDecides(studentId: string, userId: string, notFound = 'student not found') {
    const relation = await this.relation(studentId, userId);
    if (!relation || !FAMILY.includes(relation)) throw new NotFoundException(notFound);
    if (relation === 'primary-parent') return true;
    if (relation === 'self') return !(await this.student(studentId)).minor;
    return false;
  }

  /**
   * GET /learning-requests/dashboard (Admin, Staff; docs/08 P7): how many requests wait at each
   * step of the centre's work, the oldest ones waiting for a Tutor, and the requests whose free
   * trial is scheduled with their TRIAL Class, so the console can join schedule-service's
   * upcoming trial Sessions to a request.
   */
  async dashboard() {
    const counted = await Promise.all(
      DASHBOARD_STATUSES.map((status) => this.prisma.learningRequest.count({ where: { status } })),
    );
    const counts = Object.fromEntries(DASHBOARD_STATUSES.map((s, i) => [s, counted[i]])) as Record<
      (typeof DASHBOARD_STATUSES)[number],
      number
    >;
    const waiting = await this.prisma.learningRequest.findMany({
      where: { status: { in: ['SUBMITTED', 'MATCHING'] } },
      orderBy: { createdAt: 'asc' },
      take: DASHBOARD_ITEMS,
    });
    const trials = await this.prisma.learningMatch.findMany({
      where: {
        status: 'CHOSEN',
        trialClassId: { not: null },
        request: { status: 'TRIAL_SCHEDULED' },
      },
      include: { request: true },
      orderBy: { updatedAt: 'asc' },
      take: 200,
    });
    return {
      counts,
      waitingForMatch: counts.SUBMITTED + counts.MATCHING,
      waiting: waiting.map((r) => ({
        id: r.id,
        studentName: r.studentName,
        subject: r.subject,
        grade: r.grade,
        status: r.status,
        createdAt: r.createdAt.toISOString(),
      })),
      trials: trials.map((m) => ({
        requestId: m.requestId,
        trialClassId: m.trialClassId!,
        tutorId: m.tutorId,
        studentName: m.request.studentName,
        subject: m.request.subject,
      })),
    };
  }

  // ---------------------------------------------------------------- Staff

  /** SUBMITTED → MATCHING: a Staff member takes the request (and copies the Student's name). */
  async take(actor: AuthUser, id: string) {
    const current = await this.prisma.learningRequest.findUnique({ where: { id } });
    if (!current) throw new NotFoundException('learning request not found');
    const name = current.studentName ?? (await this.student(current.studentId)).fullName;
    return this.change(actor, id, ['SUBMITTED'], async (tx) => {
      await tx.learningRequest.update({
        where: { id },
        data: { status: 'MATCHING', assignedTo: actor.id, studentName: name },
      });
      await recordStep(tx, id, 'SUBMITTED', 'MATCHING', actor);
      return {
        action: 'learning-request.take',
        after: { status: 'MATCHING', assignedTo: actor.id },
      };
    });
  }

  /**
   * MATCHING → PROPOSED: 1–3 VERIFIED Tutors. An Admin may give each the pay of the assignment
   * at once; Staff may not (P0: payroll is the Admin's), an Admin sets it later (setPayRate).
   * Before the family chooses, a new list may be sent: the old proposals end.
   */
  async propose(actor: AuthUser, id: string, body: ProposeTutors) {
    if (actor.role !== 'ADMIN' && body.tutors.some((t) => t.payRate !== undefined)) {
      throw new ForbiddenException({
        message: "only an Admin sets a Tutor's pay rate",
        code: 'PAY_RATE_ADMIN_ONLY',
      });
    }
    for (const t of body.tutors) {
      if (!(await this.catalog.isVerifiedTutor(t.tutorId))) {
        throw new UnprocessableEntityException({
          message: 'only a VERIFIED Tutor can be proposed (BR-TU-01)',
          code: 'TUTOR_NOT_VERIFIED',
          tutorId: t.tutorId,
        });
      }
    }
    return this.change(actor, id, ['MATCHING', 'PROPOSED'], async (tx, r) => {
      if (r.matches.some((m) => m.status === 'CHOSEN'))
        throw new ConflictException('the family already chose a Tutor');
      const tried = new Set(
        r.matches.filter((m) => m.status === 'ENDED' && m.trialClassId).map((m) => m.tutorId),
      );
      const again = body.tutors.find((t) => tried.has(t.tutorId));
      if (again)
        throw new ConflictException(
          'this Tutor already had a trial for this request; propose another',
        );
      await tx.learningMatch.updateMany({
        where: { requestId: id, status: 'PROPOSED' },
        data: { status: 'ENDED', endReason: 'Giáo vụ gửi danh sách đề xuất mới' },
      });
      const created = [];
      for (const t of body.tutors) {
        created.push(
          await tx.learningMatch.create({
            data: {
              requestId: id,
              tutorId: t.tutorId,
              payRate: t.payRate ?? null,
              payRateSetBy: t.payRate !== undefined ? actor.id : null,
              note: t.note || null,
              proposedBy: actor.id,
            },
          }),
        );
      }
      await tx.learningRequest.update({ where: { id }, data: { status: 'PROPOSED' } });
      await recordStep(tx, id, r.status, 'PROPOSED', actor, `${created.length} gia sư`);
      return {
        action: 'learning-request.propose',
        before: { status: r.status },
        after: { status: 'PROPOSED', matches: created },
      };
    });
  }

  /**
   * PUT /learning-requests/{id}/matches/{matchId}/pay-rate, ADMIN only (the controller): the
   * hourly pay of a live proposal (docs/11 §1), until the Student joins a Class: it becomes that
   * Class's rate then (ClassPayRateSet).
   */
  async setPayRate(actor: AuthUser, id: string, matchId: string, payRate: number) {
    if (actor.role !== 'ADMIN') {
      throw new ForbiddenException({
        message: "only an Admin sets a Tutor's pay rate",
        code: 'PAY_RATE_ADMIN_ONLY',
      });
    }
    return this.change(actor, id, ['PROPOSED', 'TRIAL_SCHEDULED', 'TRIAL_DONE'], async (tx, r) => {
      const match = r.matches.find(
        (m) => m.id === matchId && (LIVE_MATCH as readonly string[]).includes(m.status),
      );
      if (!match) throw new NotFoundException('proposal not found');
      await tx.learningMatch.update({
        where: { id: matchId },
        data: { payRate, payRateSetBy: actor.id },
      });
      return {
        action: 'learning-match.pay-rate',
        entityType: 'LearningMatch',
        entityId: matchId,
        before: { payRate: match.payRate, payRateSetBy: match.payRateSetBy },
        after: { payRate, payRateSetBy: actor.id },
      };
    });
  }

  /**
   * PROPOSED (a Tutor chosen) → TRIAL_SCHEDULED: the free TRIAL Class with the Student in it,
   * paid at the Tutor's rank × hours (docs/11 §1, "Phí học thử"). Its 1–2 Sessions are then
   * planned with schedule-service (POST /sessions), which allows no more than 2. No primary
   * Parent is needed: it is free (C3, BR-ST-11).
   */
  async scheduleTrial(actor: AuthUser, id: string) {
    const current = await this.prisma.learningRequest.findUnique({
      where: { id },
      include: { matches: true },
    });
    if (!current) throw new NotFoundException('learning request not found');
    const student = await this.student(current.studentId);
    if (student.status !== 'ACTIVE')
      throw new UnprocessableEntityException(`a ${student.status} Student cannot take a trial`);
    const pick = current.matches.find((m) => m.status === 'CHOSEN');
    if (pick && !(await this.catalog.isVerifiedTutor(pick.tutorId)) && this.requireVerified()) {
      throw new UnprocessableEntityException({
        message: 'the chosen Tutor is no longer verified (BR-TU-01)',
        code: 'TUTOR_NOT_VERIFIED',
      });
    }
    return this.change(actor, id, ['PROPOSED'], async (tx, r) => {
      const match = this.chosen(r);
      const cls = await this.classes.createTrial(tx, {
        tutorId: match.tutorId,
        subject: r.subject ?? 'Học thử',
        studentName: student.fullName,
      });
      await this.enrollments.enrollTrial(tx, cls, r.studentId, student.fullName);
      await tx.learningMatch.update({ where: { id: match.id }, data: { trialClassId: cls.id } });
      await tx.learningRequest.update({ where: { id }, data: { status: 'TRIAL_SCHEDULED' } });
      await recordStep(tx, id, 'PROPOSED', 'TRIAL_SCHEDULED', actor);
      return {
        action: 'learning-request.trial',
        before: { status: r.status },
        after: { status: 'TRIAL_SCHEDULED', trialClassId: cls.id },
      };
    });
  }

  /**
   * TRIAL_DONE → MATCHING: another Tutor, same request (docs/08 §4.2). The match ends and its
   * trial Class closes (its future Sessions are cancelled).
   */
  async switchTutor(actor: AuthUser, id: string, reason: string) {
    return this.change(actor, id, ['TRIAL_DONE'], async (tx, r) => {
      const match = this.chosen(r);
      await this.endMatch(tx, match, reason);
      await tx.learningRequest.update({ where: { id }, data: { status: 'MATCHING' } });
      await recordStep(tx, id, 'TRIAL_DONE', 'MATCHING', actor, reason);
      return {
        action: 'learning-request.switch-tutor',
        before: { status: r.status, matchId: match.id },
        after: { status: 'MATCHING', reason },
        personal: ['reason'],
      };
    });
  }

  /**
   * → ENROLLED: the Student joins a regular Class through the usual enrollment (fees, invoice,
   * AWAITING_PAYMENT for a Monthly Class, a primary Parent for a minor in a paid Class). Once
   * Tutors are proposed the family must have chosen one, and the Class must be theirs. The trial
   * Class closes.
   *
   * The request changes in the Enrollment's own transaction, locked FOR UPDATE: of two enrolls
   * (or an enroll and a cancel) at once, the loser gets 409 and leaves no Enrollment, no event,
   * no invoice behind.
   */
  async enroll(actor: AuthUser, id: string, classId: string) {
    const current = await this.prisma.learningRequest.findUnique({
      where: { id },
      include: { matches: true },
    });
    if (!current) throw new NotFoundException('learning request not found');
    this.mustBeEnrollable(current);
    const cls = await this.prisma.class.findUnique({ where: { id: classId } });
    if (!cls) throw new NotFoundException('class not found');
    if (cls.kind !== 'REGULAR')
      throw new UnprocessableEntityException('enroll into a regular class, not a trial');
    this.mustBeChosenTutors(current, cls.tutorId);

    let view: Awaited<ReturnType<MatchingService['view']>> | undefined;
    const { enrollment, httpStatus } = await this.enrollments.enroll(
      actor,
      classId,
      current.studentId,
      async (tx, saved) => {
        view = await this.changeIn(tx, actor, id, ENROLLABLE, async (t, r) => {
          // Checked again under the lock: the request may have moved since.
          this.mustBeEnrollable(r);
          this.mustBeChosenTutors(r, cls.tutorId);
          const match = r.matches.find((m) => m.status === 'CHOSEN');
          if (match) {
            await t.learningMatch.update({ where: { id: match.id }, data: { status: 'ENROLLED' } });
            await this.closeTrial(t, match.trialClassId);
            // The Admin's hourly pay of this assignment becomes the Class's (docs/11 §1).
            if (match.payRate !== null && match.payRateSetBy !== null) {
              await enqueueEvent(exec(t), 'ClassPayRateSet', {
                classId,
                tutorId: cls.tutorId,
                ratePerHour: match.payRate,
                setBy: match.payRateSetBy,
                effectiveFrom: todayInVietnam(),
              });
            }
          }
          await t.learningRequest.update({
            where: { id },
            data: { status: 'ENROLLED', enrollmentId: saved.id, classId },
          });
          await recordStep(t, id, r.status, 'ENROLLED', actor);
          return {
            action: 'learning-request.enroll',
            before: { status: r.status },
            after: { status: 'ENROLLED', classId, enrollmentId: saved.id },
          };
        });
      },
    );
    return { httpStatus, request: view!, enrollment };
  }

  /** SUBMITTED, MATCHING, TRIAL_DONE, or PROPOSED once the family chose a Tutor (409 otherwise). */
  private mustBeEnrollable(r: LearningRequest & { matches: LearningMatch[] }) {
    if (!ENROLLABLE.includes(r.status)) {
      throw new ConflictException(
        `a ${r.status} request cannot be enrolled${r.status === 'TRIAL_SCHEDULED' ? ' before the trial is assessed' : ''}`,
      );
    }
    if (r.status === 'PROPOSED' && !r.matches.some((m) => m.status === 'CHOSEN')) {
      throw new ConflictException({
        message: 'the family has not chosen a Tutor yet',
        code: 'NOT_CHOSEN_YET',
      });
    }
  }

  private mustBeChosenTutors(r: { matches: LearningMatch[] }, tutorId: string) {
    const pick = r.matches.find((m) => m.status === 'CHOSEN');
    if (pick && tutorId !== pick.tutorId) {
      throw new UnprocessableEntityException({
        message: "the class must be the chosen Tutor's",
        code: 'NOT_THE_CHOSEN_TUTOR',
      });
    }
  }

  // ---------------------------------------------------------------- Tutor

  /**
   * The chosen Tutor, once at least one trial Session was held: placement assessment and plan.
   * TRIAL_SCHEDULED → TRIAL_DONE; may be edited while TRIAL_DONE.
   */
  async assess(actor: AuthUser, id: string, body: Assessment) {
    const mine = await this.prisma.learningMatch.findFirst({
      where: { requestId: id, tutorId: actor.id, status: 'CHOSEN' },
    });
    if (!mine) throw new NotFoundException('learning request not found');
    return this.change(actor, id, ['TRIAL_SCHEDULED', 'TRIAL_DONE'], async (tx, r) => {
      const match = this.chosen(r);
      if (match.tutorId !== actor.id) throw new NotFoundException('learning request not found');
      await this.mustHaveTrialHeld(tx, match.trialClassId);
      const saved = await tx.learningMatch.update({
        where: { id: match.id },
        data: { assessment: body.assessment, plan: body.plan, assessedAt: new Date() },
      });
      if (r.status === 'TRIAL_SCHEDULED') {
        await tx.learningRequest.update({ where: { id }, data: { status: 'TRIAL_DONE' } });
        await recordStep(tx, id, 'TRIAL_SCHEDULED', 'TRIAL_DONE', actor);
      }
      return {
        action: 'trial-assessment.save',
        entityType: 'LearningMatch',
        entityId: match.id,
        before: { assessment: match.assessment, plan: match.plan },
        after: { assessment: saved.assessment, plan: saved.plan },
      };
    });
  }

  // ---------------------------------------------------------------- any

  /** → CANCELLED: the family (the one who decides) or Staff. Live proposals end, a trial closes. */
  async cancel(actor: AuthUser, id: string, reason: string) {
    if (!isCentreRole(actor.role)) await this.mustDecide(actor, id);
    return this.change(actor, id, OPEN_STATES, async (tx, r) => {
      for (const m of r.matches.filter((x) => (LIVE_MATCH as readonly string[]).includes(x.status)))
        await this.endMatch(tx, m, reason);
      await tx.learningRequest.update({
        where: { id },
        data: { status: 'CANCELLED', cancelReason: reason },
      });
      await recordStep(tx, id, r.status, 'CANCELLED', actor, reason);
      return {
        action: 'learning-request.cancel',
        before: { status: r.status },
        after: { status: 'CANCELLED', cancelReason: reason },
        personal: ['cancelReason'],
      };
    });
  }

  // ---------------------------------------------------------------- helpers

  /**
   * Runs `work` on the request locked FOR UPDATE, if its status is one of `from` (409
   * otherwise), records the Change and returns the caller's view of the request.
   */
  private change(actor: AuthUser, id: string, from: LearningRequestStatus[], work: Work) {
    return this.prisma.$transaction((tx) => this.changeIn(tx, actor, id, from, work));
  }

  /** `change` inside the caller's transaction. */
  private async changeIn(
    tx: Tx,
    actor: AuthUser,
    id: string,
    from: LearningRequestStatus[],
    work: Work,
  ) {
    await tx.$queryRawUnsafe('SELECT id FROM learning_requests WHERE id = $1::uuid FOR UPDATE', id);
    const r = await tx.learningRequest.findUnique({ where: { id }, include: INCLUDE });
    if (!r) throw new NotFoundException('learning request not found');
    if (!from.includes(r.status))
      throw new ConflictException(`not possible while the request is ${r.status}`);
    const change = await work(tx, r);
    await recordChange(exec(tx), {
      action: change.action,
      entityType: change.entityType ?? 'LearningRequest',
      entityId: change.entityId ?? id,
      before: change.before as object | undefined,
      after: change.after as object,
      personal: change.personal,
    });
    return this.view(tx, id, actor);
  }

  private async view(db: Tx | PrismaService, id: string, actor: AuthUser) {
    const r = await db.learningRequest.findUniqueOrThrow({ where: { id }, include: INCLUDE });
    if (actor.role === 'TUTOR') {
      const mine = r.matches
        .filter((m) => m.tutorId === actor.id && TUTOR_SEES.includes(m.status))
        .at(-1);
      if (!mine) throw new NotFoundException('learning request not found');
      return tutorView(r, mine);
    }
    return fullView(r, await this.refs(db, [r]), isCentreRole(actor.role));
  }

  private async refs(db: Tx | PrismaService, rows: Full[]): Promise<Map<string, ClassRef>> {
    const ids = new Set<string>();
    for (const r of rows) {
      if (r.classId) ids.add(r.classId);
      for (const m of r.matches) if (m.trialClassId) ids.add(m.trialClassId);
    }
    if (ids.size === 0) return new Map();
    const classes = await db.class.findMany({
      where: { id: { in: [...ids] } },
      select: { id: true, name: true, subject: true },
    });
    return new Map(classes.map((c) => [c.id, c]));
  }

  private chosen(r: Full) {
    const m = r.matches.find((x) => x.status === 'CHOSEN');
    if (!m) throw new ConflictException('the family has not chosen a Tutor yet');
    return m;
  }

  /** At least one trial Session was taught (COMPLETED, from SessionChanged). */
  private async mustHaveTrialHeld(tx: Tx, trialClassId: string | null) {
    const held =
      trialClassId &&
      (await tx.classSession.count({ where: { classId: trialClassId, status: 'COMPLETED' } }));
    if (!held) {
      throw new ConflictException({
        message: 'no trial Session has been taught yet',
        code: 'TRIAL_NOT_HELD',
      });
    }
  }

  private async endMatch(tx: Tx, m: LearningMatch, reason: string) {
    await tx.learningMatch.update({
      where: { id: m.id },
      data: { status: 'ENDED', endReason: reason },
    });
    await this.closeTrial(tx, m.trialClassId);
  }

  private async closeTrial(tx: Tx, trialClassId: string | null) {
    if (!trialClassId) return;
    const cls = await tx.class.findUnique({ where: { id: trialClassId } });
    if (cls && cls.status === 'OPEN') await this.classes.closeIn(tx, cls);
  }

  /** The family member who decides: the primary Parent, or the Student from 18. */
  private async mustDecide(actor: AuthUser, id: string) {
    if (isCentreRole(actor.role)) return;
    const r = await this.prisma.learningRequest.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('learning request not found');
    const relation = await this.relation(r.studentId, actor.id);
    if (!relation || !FAMILY.includes(relation))
      throw new NotFoundException('learning request not found');
    if (relation === 'secondary-parent') throw new ForbiddenException('the primary Parent decides');
    if (relation === 'self' && (await this.student(r.studentId)).minor)
      throw new ForbiddenException('your primary Parent decides');
  }

  private requireVerified() {
    return process.env.REQUIRE_VERIFIED_TUTOR !== 'false';
  }

  private async student(studentId: string): Promise<InternalStudentResponse> {
    const lookup = await this.students.lookup(studentId);
    if (lookup.kind === 'unavailable')
      throw new ServiceUnavailableException('student service unavailable; try again shortly');
    if (lookup.kind === 'not-found') throw new NotFoundException('student not found');
    return lookup.student;
  }

  private async relation(studentId: string, userId: string): Promise<StudentRelation | null> {
    try {
      return await this.students.relation(studentId, userId);
    } catch (err) {
      if (err instanceof HttpError && err.status < 500) return null;
      throw new ServiceUnavailableException('student service unavailable; try again shortly');
    }
  }
}
