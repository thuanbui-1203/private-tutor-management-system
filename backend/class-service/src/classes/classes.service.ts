import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  currentPeriod,
  enqueueEvent,
  nextPeriod,
  recordChange,
  type AuthUser,
  type SqlExecutor,
} from '@tms/common';
import {
  isCentreRole,
  type InternalClassRosterResponse,
  type InternalOpenClassesResponse,
  type InternalStudentClassesResponse,
  type InternalStudentTutorsResponse,
} from '@tms/contracts';
import { z } from 'zod';
import type { Class, Prisma } from '../generated/prisma/client';
import { listedPriceOf } from '../pricing/pricing.service';
import { PrismaService } from '../prisma/prisma.service';

type Tx = Prisma.TransactionClient;
const exec = (tx: Tx) => tx as unknown as SqlExecutor;

/** Enrollment statuses that hold a seat (BR-CL-06). */
export const SEAT_HOLDING = ['PENDING', 'AWAITING_PAYMENT', 'ACTIVE'] as const;
/** Enrollment statuses a Class closure withdraws (BR-CL-05). */
const LIVE = ['PENDING', 'AWAITING_PAYMENT', 'ACTIVE', 'PAUSED'] as const;
/** Enrollments whose Student joined the Class (StudentEnrolled was published), now or before. */
const JOINED = ['AWAITING_PAYMENT', 'ACTIVE', 'PAUSED', 'WITHDRAWN'] as const;

const fee = {
  feeType: z.enum(['PER_SESSION', 'MONTHLY']),
  feeAmount: z.number().int().positive(),
  chargeAbsent: z.boolean(),
};

const grade = z.number().int().min(1).max(12);
/** What the catalog shows and filters on (docs/08 §4.1). All optional; null clears a field. */
const listing = {
  gradeFrom: grade.nullable(),
  gradeTo: grade.nullable(),
  mode: z.enum(['OFFLINE', 'ONLINE']).nullable(),
  provinceCode: z.number().int().positive().nullable(),
  wardCode: z.number().int().positive().nullable(),
  description: z.string().trim().max(1000).nullable(),
};
type Listing = { [K in keyof typeof listing]?: z.infer<(typeof listing)[K]> };

/** Grades in order; a place only for a Class that meets at one, a ward only inside a province. */
export function listingProblem(l: Listing): string | null {
  if ((l.gradeFrom == null) !== (l.gradeTo == null)) return 'gradeFrom and gradeTo go together';
  if (l.gradeFrom != null && l.gradeTo != null && l.gradeFrom > l.gradeTo)
    return 'gradeFrom must not be above gradeTo';
  if (l.mode === 'ONLINE' && (l.provinceCode != null || l.wardCode != null))
    return 'an ONLINE class has no province or ward';
  if (l.wardCode != null && l.provinceCode == null) return 'a ward needs its province';
  return null;
}

export const CreateClass = z
  .object({
    /** Admin / Staff: create for a Tutor. An Admin defaults to themselves (BR-AU-01); Staff must say. */
    tutorId: z.uuid().optional(),
    name: z.string().trim().min(1).max(100),
    subject: z.string().trim().min(1).max(50),
    type: z.enum(['ONE_ON_ONE', 'GROUP']),
    /** GROUP only, 2–8 (docs/01 §1); ONE_ON_ONE is always 1 (BR-CL-01). */
    maxStudents: z.number().int().min(2).max(8).optional(),
    /** Admin / Staff only: a Tutor's Class takes the centre's listed price (docs/10 2.1, C10). */
    feeType: fee.feeType.optional(),
    feeAmount: fee.feeAmount.optional(),
    chargeAbsent: fee.chargeAbsent.default(true),
    ...z.object(listing).partial().shape,
  })
  .refine((c) => (c.type === 'GROUP') === (c.maxStudents !== undefined), {
    message: 'a GROUP class needs maxStudents (2–8); a ONE_ON_ONE class has exactly one seat',
    path: ['maxStudents'],
  })
  .superRefine((c, ctx) => {
    const problem = listingProblem(c);
    if (problem) ctx.addIssue({ code: 'custom', message: problem });
  });
export type CreateClass = z.infer<typeof CreateClass>;

export const UpdateClass = z
  .object({
    name: z.string().trim().min(1).max(100),
    subject: z.string().trim().min(1).max(50),
    maxStudents: z.number().int().min(2).max(8),
    ...fee,
    ...listing,
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'nothing to update' });
export type UpdateClass = z.infer<typeof UpdateClass>;

@Injectable()
export class ClassesService {
  constructor(private readonly prisma: PrismaService) {}

  async create(actor: AuthUser, body: CreateClass): Promise<Class> {
    const tutorId = isCentreRole(actor.role) ? (body.tutorId ?? actor.id) : actor.id;
    // Staff do not teach (docs/08 C2): their Class always belongs to a Tutor they name.
    if (actor.role === 'STAFF' && tutorId === actor.id)
      throw new BadRequestException('Staff must say which Tutor teaches the Class (tutorId)');
    // Tuition belongs to the centre (docs/08 C10, docs/10 2.1): a Tutor's Class takes the listed
    // price for its subject, grades and mode, whatever the request says; Admin / Staff set it.
    let price: { feeType: Class['feeType']; feeAmount: number; chargeAbsent: boolean };
    if (isCentreRole(actor.role)) {
      if (body.feeType === undefined || body.feeAmount === undefined)
        throw new BadRequestException('feeType and feeAmount are required');
      price = { feeType: body.feeType, feeAmount: body.feeAmount, chargeAbsent: body.chargeAbsent };
    } else {
      const listed = await listedPriceOf(this.prisma, body);
      if (!listed) {
        throw new UnprocessableEntityException({
          message: 'the centre lists no price for this subject, grade range and mode',
          code: 'NO_LISTED_PRICE',
        });
      }
      price = { feeType: listed.feeType, feeAmount: listed.amount, chargeAbsent: true };
    }
    return this.prisma.$transaction(async (tx) => {
      const created = await tx.class.create({
        data: {
          tutorId,
          name: body.name,
          subject: body.subject,
          type: body.type,
          maxStudents: body.type === 'ONE_ON_ONE' ? 1 : body.maxStudents!,
          ...price,
          feeEffectiveFrom: currentPeriod(),
          gradeFrom: body.gradeFrom ?? null,
          gradeTo: body.gradeTo ?? null,
          mode: body.mode ?? null,
          provinceCode: body.provinceCode ?? null,
          wardCode: body.wardCode ?? null,
          description: body.description || null,
        },
      });
      await this.publishFee(tx, 'ClassCreated', created);
      await recordChange(exec(tx), {
        action: 'class.create',
        entityType: 'Class',
        entityId: created.id,
        after: created,
      });
      return created;
    });
  }

  list(actor: AuthUser, status?: 'OPEN' | 'CLOSED') {
    return this.prisma.class.findMany({
      where: { ...(!isCentreRole(actor.role) && { tutorId: actor.id }), ...(status && { status }) },
      orderBy: { createdAt: 'desc' },
    });
  }

  /** The Class, if the caller owns it or is Admin / Staff; 404 otherwise (never reveal others'). */
  async owned(actor: AuthUser, id: string): Promise<Class> {
    const found = await this.prisma.class.findUnique({ where: { id } });
    if (!found || (!isCentreRole(actor.role) && found.tutorId !== actor.id)) {
      throw new NotFoundException('class not found');
    }
    return found;
  }

  /**
   * A fee change applies from the next billing period and never touches issued
   * Invoices (BR-CL-04): ClassUpdated carries effectiveFrom = next period.
   */
  async update(actor: AuthUser, id: string, body: UpdateClass): Promise<Class> {
    if (
      !isCentreRole(actor.role) &&
      (body.feeType !== undefined ||
        body.feeAmount !== undefined ||
        body.chargeAbsent !== undefined)
    ) {
      throw new ForbiddenException('only the centre sets tuition (docs/08 C10)');
    }
    const current = await this.owned(actor, id);
    if (current.status === 'CLOSED')
      throw new ConflictException('a closed class cannot be changed');
    if (current.kind === 'TRIAL')
      throw new UnprocessableEntityException('a trial class is free and fixed (docs/08 C3)');
    const problem = listingProblem({ ...current, ...body });
    if (problem) throw new UnprocessableEntityException(problem);
    if (body.maxStudents !== undefined) {
      if (current.type === 'ONE_ON_ONE') {
        throw new UnprocessableEntityException('a ONE_ON_ONE class always has one seat');
      }
      const taken = await this.prisma.enrollment.count({
        where: { classId: id, status: { in: [...SEAT_HOLDING] } },
      });
      if (body.maxStudents < taken) {
        throw new ConflictException(`${taken} seats are taken; maxStudents cannot go below that`);
      }
    }
    // A Tutor who moves the Class to another subject, grade range or mode gets that listing's
    // price: the listed price cannot be dodged by creating a cheap Class and editing it (C10).
    if (!isCentreRole(actor.role)) {
      const next = { ...current, ...body };
      const keysChanged =
        next.subject !== current.subject ||
        next.gradeFrom !== current.gradeFrom ||
        next.gradeTo !== current.gradeTo ||
        next.mode !== current.mode;
      if (keysChanged) {
        const listed = await listedPriceOf(this.prisma, next);
        if (!listed) {
          throw new UnprocessableEntityException({
            message: 'the centre lists no price for this subject, grade range and mode',
            code: 'NO_LISTED_PRICE',
          });
        }
        body = { ...body, feeType: listed.feeType, feeAmount: listed.amount };
      }
    }
    const feeChanged =
      (body.feeType !== undefined && body.feeType !== current.feeType) ||
      (body.feeAmount !== undefined && body.feeAmount !== current.feeAmount) ||
      (body.chargeAbsent !== undefined && body.chargeAbsent !== current.chargeAbsent);

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.class.update({
        where: { id },
        data: { ...body, ...(feeChanged && { feeEffectiveFrom: nextPeriod(currentPeriod()) }) },
      });
      if (feeChanged) await this.publishFee(tx, 'ClassUpdated', updated);
      await recordChange(exec(tx), {
        action: 'class.update',
        entityType: 'Class',
        entityId: id,
        before: current,
        after: updated,
      });
      return updated;
    });
  }

  /**
   * POST /classes/{id}/transfer (Admin only, BR-CL-08): an open Class goes to another VERIFIED
   * Tutor, e.g. before a dismissed Tutor's account is disabled (docs/11 §5). ClassTutorChanged
   * moves its open Schedules and future Sessions (schedule-service) and its classroom (academic);
   * Sessions already taught stay paid to the old Tutor, and a Class's own pay rate stays with the
   * Tutor it was set for.
   */
  async transfer(actor: AuthUser, id: string, toTutorId: string): Promise<Class> {
    if (actor.role !== 'ADMIN') throw new ForbiddenException('only the Admin moves a class');
    const current = await this.owned(actor, id);
    if (current.status === 'CLOSED') throw new ConflictException('a closed class cannot be moved');
    if (current.tutorId === toTutorId) {
      throw new UnprocessableEntityException('the class already belongs to this tutor');
    }
    const standing = await this.prisma.tutorStanding.findUnique({ where: { tutorId: toTutorId } });
    if (standing?.status !== 'VERIFIED') {
      throw new UnprocessableEntityException({
        message: 'the new Tutor must be VERIFIED (BR-TU-01)',
        code: 'TUTOR_NOT_VERIFIED',
      });
    }
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.class.updateMany({
        where: { id, tutorId: current.tutorId, status: 'OPEN' },
        data: { tutorId: toTutorId },
      });
      if (count === 0) throw new ConflictException('the class changed; reload and retry');
      await enqueueEvent(exec(tx), 'ClassTutorChanged', {
        classId: id,
        fromTutorId: current.tutorId,
        toTutorId,
        changedBy: actor.id,
      });
      await recordChange(exec(tx), {
        action: 'class.transfer',
        entityType: 'Class',
        entityId: id,
        before: { tutorId: current.tutorId },
        after: { tutorId: toTutorId },
      });
      return tx.class.findUniqueOrThrow({ where: { id } });
    });
  }

  /** BR-CL-05: every live Enrollment is withdrawn (StudentWithdrawn each), then ClassClosed. */
  async close(actor: AuthUser, id: string): Promise<Class> {
    const current = await this.owned(actor, id);
    if (current.status === 'CLOSED') throw new ConflictException('the class is already closed');
    // A trial Class ends with its LearningRequest (enroll, switch Tutor, cancel): closing it on
    // its own would leave the request TRIAL_SCHEDULED with no way forward but a cancel.
    if (current.kind === 'TRIAL') {
      throw new UnprocessableEntityException({
        message: 'a trial class closes with its learning request (enroll, switch tutor or cancel)',
        code: 'TRIAL_CLASS',
      });
    }
    return this.prisma.$transaction((tx) => this.closeIn(tx, current));
  }

  /** Closes `current` inside the caller's transaction (also ends a trial, docs/08 §4.2). */
  async closeIn(tx: Tx, current: Class): Promise<Class> {
    const id = current.id;
    const live = await tx.enrollment.findMany({
      where: { classId: id, status: { in: [...LIVE] } },
    });
    for (const e of live) {
      await tx.enrollment.update({
        where: { id: e.id },
        data: { status: 'WITHDRAWN', withdrawReason: 'CLASS_CLOSED', leftAt: new Date() },
      });
      await enqueueEvent(exec(tx), 'StudentWithdrawn', {
        enrollmentId: e.id,
        classId: id,
        studentId: e.studentId,
        reason: 'CLASS_CLOSED',
      });
    }
    const closed = await tx.class.update({ where: { id }, data: { status: 'CLOSED' } });
    await recordChange(exec(tx), {
      action: 'class.close',
      entityType: 'Class',
      entityId: id,
      before: current,
      after: { ...closed, withdrawnEnrollmentIds: live.map((e) => e.id) },
    });
    await enqueueEvent(exec(tx), 'ClassClosed', { classId: id });
    return closed;
  }

  /**
   * The free TRIAL Class of a LearningRequest match (docs/08 §4.2, C3), inside the caller's
   * transaction: one seat, PER_SESSION at 0 VND (no invoice), ClassCreated carrying the match's
   * pay (set by an Admin) so billing pays the Tutor the full rate.
   */
  async createTrial(
    tx: Tx,
    t: {
      tutorId: string;
      subject: string;
      studentName: string;
    },
  ): Promise<Class> {
    const created = await tx.class.create({
      data: {
        tutorId: t.tutorId,
        kind: 'TRIAL',
        name: `Học thử ${t.subject} – ${t.studentName}`.slice(0, 100),
        subject: t.subject.slice(0, 50),
        type: 'ONE_ON_ONE',
        maxStudents: 1,
        feeType: 'PER_SESSION',
        feeAmount: 0,
        chargeAbsent: false,
        feeEffectiveFrom: currentPeriod(),
      },
    });
    await this.publishFee(tx, 'ClassCreated', created);
    await recordChange(exec(tx), {
      action: 'class.create',
      entityType: 'Class',
      entityId: created.id,
      after: created,
      personal: ['name'],
    });
    return created;
  }

  /** GET /classes/{id}/students: who currently holds a seat or is paused. */
  async students(actor: AuthUser, id: string) {
    await this.owned(actor, id);
    return this.prisma.enrollment.findMany({
      where: { classId: id, status: { in: [...LIVE] } },
      orderBy: { studentName: 'asc' },
      select: {
        id: true,
        studentId: true,
        studentName: true,
        status: true,
        paymentDeadline: true,
        joinedAt: true,
      },
    });
  }

  /** identity-service, before disabling a Tutor (BR-CL-08). */
  async openClasses(tutorId: string): Promise<InternalOpenClassesResponse> {
    const open = await this.prisma.class.findMany({
      where: { tutorId, status: 'OPEN' },
      select: { id: true },
    });
    return { tutorId, classIds: open.map((c) => c.id) };
  }

  /**
   * student-service asks who teaches a Student right now before letting a Tutor change them
   * (docs/08 P1): the Tutors of every Class with a live Enrollment of this Student.
   */
  async currentTutorsOf(studentId: string): Promise<InternalStudentTutorsResponse> {
    // A trial Tutor does not teach the Student yet (docs/08 §4.2).
    const rows = await this.prisma.class.findMany({
      where: {
        kind: 'REGULAR',
        enrollments: { some: { studentId, status: { in: [...LIVE] } } },
      },
      select: { tutorId: true },
      distinct: ['tutorId'],
    });
    return { studentId, tutorIds: rows.map((r) => r.tutorId) };
  }

  /**
   * academic-service's first copy of a Class (docs/08 §5.1): its Tutor and everyone who joined it
   * (StudentEnrolled was published for them). PENDING and REJECTED Enrollments never joined.
   */
  async rosterOf(classId: string): Promise<InternalClassRosterResponse> {
    const c = await this.prisma.class.findUnique({
      where: { id: classId },
      include: {
        enrollments: {
          where: { status: { in: [...JOINED] } },
          orderBy: { studentName: 'asc' },
        },
      },
    });
    if (!c) throw new NotFoundException('class not found');
    const day = (d: Date) => d.toISOString().slice(0, 10);
    return {
      classId: c.id,
      tutorId: c.tutorId,
      kind: c.kind,
      open: c.status === 'OPEN',
      members: c.enrollments.map((e) => ({
        studentId: e.studentId,
        studentName: e.studentName,
        joinedAt: day(e.joinedAt),
        leftAt: e.status === 'WITHDRAWN' ? day(e.leftAt ?? e.updatedAt) : null,
      })),
    };
  }

  /** academic-service: every Class this Student joined, as in `rosterOf`. */
  async classesOf(studentId: string): Promise<InternalStudentClassesResponse> {
    const rows = await this.prisma.enrollment.findMany({
      where: { studentId, status: { in: [...JOINED] } },
      select: { classId: true },
    });
    return { studentId, classIds: rows.map((r) => r.classId) };
  }

  private publishFee(tx: Tx, type: 'ClassCreated' | 'ClassUpdated', c: Class) {
    const data = {
      classId: c.id,
      tutorId: c.tutorId,
      feeType: c.feeType,
      feeAmount: c.feeAmount,
      chargeAbsent: c.chargeAbsent,
      effectiveFrom: c.feeEffectiveFrom,
      kind: c.kind,
    };
    return enqueueEvent(exec(tx), type, data);
  }
}
