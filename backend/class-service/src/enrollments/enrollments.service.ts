import {
  ConflictException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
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
import type { EventEnvelope, InternalStudentResponse, WithdrawReason } from '@tms/contracts';
import type { Class, Enrollment, Prisma } from '../generated/prisma/client';
import { ClassesService, SEAT_HOLDING } from '../classes/classes.service';
import { PrismaService } from '../prisma/prisma.service';
import { StudentClient } from './student.client';

type Tx = Prisma.TransactionClient;
const exec = (tx: Tx) => tx as unknown as SqlExecutor;
const DAY_MS = 86_400_000;
/** BR-CL-07 */
export const PAYMENT_WINDOW_DAYS = 7;
/** A PENDING enrollment whose Student cannot be confirmed within a day is rejected. */
export const PENDING_TIMEOUT_MS = DAY_MS;
const LIVE = ['PENDING', 'AWAITING_PAYMENT', 'ACTIVE', 'PAUSED'] as const;
const PLACEHOLDER_NAME = '(đang xác minh)';
/** The Student's name copied on the Enrollment is personal data (ADR-0005). */
const PERSONAL = ['studentName'];

/**
 * Whether joining this Class needs a primary Parent for a minor (docs/08 §3.1): every Class with
 * a fee. A free trial Class (`Class.kind = TRIAL`, C3) does not.
 */
export const needsGuardian = (cls: Pick<Class, 'feeAmount' | 'kind'>): boolean =>
  cls.kind === 'REGULAR' && cls.feeAmount > 0;

type PaidEnrollmentBlock = NonNullable<InternalStudentResponse['paidEnrollmentBlock']>;

/** Why this Student may not join a paid Class yet; an older student-service only says `guardianRequired`. */
export const paidEnrollmentBlock = (s: InternalStudentResponse): PaidEnrollmentBlock | null =>
  s.paidEnrollmentBlock ?? (s.guardianRequired ? 'GUARDIAN_REQUIRED' : null);

const BLOCK_MESSAGE: Record<PaidEnrollmentBlock, string> = {
  GUARDIAN_REQUIRED:
    'a Student under 18 needs a linked primary Parent before joining a paid class (docs/08 §3.1)',
  PARENT_NOT_VERIFIED:
    'the primary Parent must be verified by Staff or an Admin before the first paid enrollment',
  PAYER_REQUIRED:
    'this adult Student has no one to pay: link a primary Parent or choose to pay for yourself',
};

export interface EnrollResult {
  httpStatus: HttpStatus.CREATED | HttpStatus.ACCEPTED;
  enrollment: Enrollment;
}

@Injectable()
export class EnrollmentsService {
  private readonly logger = new Logger(EnrollmentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly classes: ClassesService,
    private readonly students: StudentClient,
  ) {}

  /**
   * POST /classes/{id}/enrollments (docs/diagrams/07-sequence-enrollment-saga.puml).
   * 201 ACTIVE (PER_SESSION) or AWAITING_PAYMENT (MONTHLY); 202 PENDING when
   * student-service cannot answer; 409 full / closed / already enrolled; 422 invalid Student.
   *
   * `within` runs in the same transaction once the Enrollment is saved (a LearningRequest
   * becoming ENROLLED): if it throws, neither the Enrollment nor its events exist.
   */
  async enroll(
    actor: AuthUser,
    classId: string,
    studentId: string,
    within?: (tx: Tx, saved: Enrollment) => Promise<void>,
  ): Promise<EnrollResult> {
    const cls = await this.classes.owned(actor, classId);
    this.checkOpen(cls);
    if (cls.kind === 'TRIAL') {
      throw new UnprocessableEntityException({
        message: 'a trial class takes its one Student through the learning request (docs/08 §4.2)',
        code: 'TRIAL_CLASS',
      });
    }
    await this.checkTutorVerified(cls);
    const existing = await this.prisma.enrollment.findUnique({
      where: { classId_studentId: { classId, studentId } },
    });
    if (existing && (LIVE as readonly string[]).includes(existing.status)) {
      throw new ConflictException('this Student is already enrolled in the class (BR-CL-03)');
    }

    const requestedByTutor = actor.role === 'TUTOR' ? actor.id : null;
    const lookup = await this.students.lookup(studentId);
    if (lookup.kind === 'not-found') throw new UnprocessableEntityException('unknown Student');
    let confirmed = lookup.kind === 'found';
    if (lookup.kind === 'found') {
      // The Tutor check comes first: a Tutor never learns anything (not even the status) about
      // a Student they do not teach, so they get the same answer as for an unknown id.
      if (requestedByTutor) {
        const may = await this.tutorMayEnroll(requestedByTutor, studentId);
        if (may === 'no') throw new UnprocessableEntityException('unknown Student');
        confirmed = may === 'yes';
      }
      this.checkStudent(lookup.student);
      this.checkGuardian(cls, lookup.student);
    }

    const enrollment = await this.prisma.$transaction(async (tx) => {
      await this.lockSeat(tx, cls);
      const data = {
        requestedByTutor,
        ...(confirmed && lookup.kind === 'found'
          ? this.admitted(cls, lookup.student.fullName)
          : { status: 'PENDING' as const, studentName: PLACEHOLDER_NAME, paymentDeadline: null }),
      };
      const saved = existing
        ? await tx.enrollment.update({
            where: { id: existing.id },
            data: {
              ...data,
              withdrawReason: null,
              leftAt: null,
              rosterConfirmedAt: null,
              joinedAt: new Date(),
            },
          })
        : await tx.enrollment.create({ data: { classId, studentId, ...data } });
      if (saved.status !== 'PENDING') await this.publishEnrolled(tx, cls, saved);
      await recordChange(exec(tx), {
        action: 'enrollment.create',
        entityType: 'Enrollment',
        entityId: saved.id,
        before: existing,
        after: saved,
        personal: PERSONAL,
      });
      if (within) await within(tx, saved);
      return saved;
    });
    return {
      httpStatus: enrollment.status === 'PENDING' ? HttpStatus.ACCEPTED : HttpStatus.CREATED,
      enrollment,
    };
  }

  /** PATCH /classes/{id}/enrollments/{eid}: pause, resume or withdraw (reason REQUESTED). */
  async change(
    actor: AuthUser,
    classId: string,
    id: string,
    to: 'ACTIVE' | 'PAUSED' | 'WITHDRAWN',
  ) {
    await this.classes.owned(actor, classId);
    const e = await this.prisma.enrollment.findFirst({ where: { id, classId } });
    if (!e) throw new NotFoundException('enrollment not found');
    const allowed =
      (to === 'PAUSED' && e.status === 'ACTIVE') ||
      (to === 'ACTIVE' && e.status === 'PAUSED') ||
      (to === 'WITHDRAWN' && (LIVE as readonly string[]).includes(e.status));
    if (!allowed) throw new ConflictException(`a ${e.status} enrollment cannot become ${to}`);
    return this.prisma.$transaction(async (tx) => {
      const saved =
        to === 'WITHDRAWN'
          ? await this.withdraw(tx, e, 'REQUESTED')
          : await tx.enrollment.update({ where: { id }, data: { status: to } });
      const verb = { ACTIVE: 'resume', PAUSED: 'pause', WITHDRAWN: 'withdraw' }[to];
      await recordChange(exec(tx), {
        action: `enrollment.${verb}`,
        entityType: 'Enrollment',
        entityId: id,
        before: e,
        after: saved,
        personal: PERSONAL,
      });
      return saved;
    });
  }

  /** GET /students/{studentId}/classes: Tutors see their own classes, Parents / the Student all. */
  async classesOf(actor: AuthUser, studentId: string) {
    if (actor.role === 'PARENT' || actor.role === 'STUDENT') {
      const relation = await this.students.relation(studentId, actor.id);
      if (!relation || relation === 'tutor') throw new NotFoundException('student not found');
    }
    const rows = await this.prisma.enrollment.findMany({
      where: {
        studentId,
        status: { in: [...LIVE] },
        ...(actor.role === 'TUTOR' && { class: { tutorId: actor.id } }),
      },
      include: {
        class: {
          select: {
            id: true,
            name: true,
            subject: true,
            type: true,
            feeType: true,
            tutorId: true,
            kind: true,
          },
        },
      },
      orderBy: { joinedAt: 'asc' },
    });
    if (actor.role === 'TUTOR' && rows.length === 0) {
      // Do not reveal whether the Student exists for another Tutor.
      const relation = await this.students.relation(studentId, actor.id).catch(() => null);
      if (relation !== 'tutor') throw new NotFoundException('student not found');
    }
    return rows.map(({ class: c, status, joinedAt, paymentDeadline, id }) => ({
      enrollmentId: id,
      status,
      joinedAt,
      paymentDeadline,
      class: c,
    }));
  }

  // ---------------------------------------------------------------- event handlers

  /** EnrollmentConfirmed: Schedule added the Student to the roster. */
  async onConfirmed(event: EventEnvelope<'EnrollmentConfirmed'>, tx: SqlExecutor) {
    await (tx as unknown as Tx).enrollment.updateMany({
      where: { id: event.data.enrollmentId, rosterConfirmedAt: null },
      data: { rosterConfirmedAt: new Date(event.occurredAt) },
    });
  }

  /** EnrollmentSyncFailed: compensate (REJECTED, seat released, StudentWithdrawn SYNC_FAILED). */
  async onSyncFailed(event: EventEnvelope<'EnrollmentSyncFailed'>, tx: SqlExecutor) {
    const t = tx as unknown as Tx;
    const e = await t.enrollment.findUnique({ where: { id: event.data.enrollmentId } });
    if (!e || !(LIVE as readonly string[]).includes(e.status)) return;
    await t.enrollment.update({
      where: { id: e.id },
      data: { status: 'REJECTED', withdrawReason: 'SYNC_FAILED', leftAt: new Date() },
    });
    await enqueueEvent(tx, 'StudentWithdrawn', {
      enrollmentId: e.id,
      classId: e.classId,
      studentId: e.studentId,
      reason: 'SYNC_FAILED',
    });
  }

  /** PaymentReceived for a fully paid Enrollment invoice: AWAITING_PAYMENT → ACTIVE (BR-CL-07). */
  async onPayment(event: EventEnvelope<'PaymentReceived'>, tx: SqlExecutor) {
    const { invoiceKind, invoiceStatus, enrollmentId } = event.data;
    if (invoiceKind !== 'ENROLLMENT' || invoiceStatus !== 'PAID' || !enrollmentId) return;
    await (tx as unknown as Tx).enrollment.updateMany({
      where: { id: enrollmentId, status: 'AWAITING_PAYMENT' },
      data: { status: 'ACTIVE', paymentDeadline: null },
    });
  }

  /** StudentStatusChanged (BR-ST-03): pause / resume, or withdraw when the Student leaves. */
  async onStudentStatus(event: EventEnvelope<'StudentStatusChanged'>, tx: SqlExecutor) {
    const t = tx as unknown as Tx;
    const { studentId, to } = event.data;
    if (to === 'PAUSED') {
      await t.enrollment.updateMany({
        where: { studentId, status: 'ACTIVE' },
        data: { status: 'PAUSED' },
      });
    } else if (to === 'ACTIVE') {
      await t.enrollment.updateMany({
        where: { studentId, status: 'PAUSED' },
        data: { status: 'ACTIVE' },
      });
    } else {
      const live = await t.enrollment.findMany({ where: { studentId, status: { in: [...LIVE] } } });
      for (const e of live) await this.withdraw(t, e, 'STUDENT_STATUS');
    }
  }

  // ---------------------------------------------------------------- jobs (now injectable)

  /** BR-CL-07: AWAITING_PAYMENT past the 7-day deadline → WITHDRAWN (UNPAID), seat released. */
  async expireUnpaid(now: Date = new Date()): Promise<number> {
    const due = await this.prisma.enrollment.findMany({
      where: { status: 'AWAITING_PAYMENT', paymentDeadline: { lt: now } },
    });
    for (const e of due) await this.prisma.$transaction((tx) => this.withdraw(tx, e, 'UNPAID'));
    if (due.length) this.logger.log(`withdrew ${due.length} unpaid enrollment(s)`);
    return due.length;
  }

  /** Re-checks PENDING enrollments with student-service; rejects them after a day. */
  async reconcilePending(now: Date = new Date()): Promise<number> {
    const pending = await this.prisma.enrollment.findMany({
      where: { status: 'PENDING' },
      include: { class: true },
    });
    let resolved = 0;
    for (const e of pending) {
      // One enrollment that cannot be resolved never holds up the others.
      try {
        if (await this.reconcileOne(e, now)) resolved++;
      } catch (err) {
        this.logger.warn(
          `PENDING enrollment ${e.id} not reconciled: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
    return resolved;
  }

  /** Resolves one PENDING enrollment; false when it stays PENDING until the next run. */
  private async reconcileOne(e: Enrollment & { class: Class }, now: Date): Promise<boolean> {
    const lookup = await this.students.lookup(e.studentId);
    const may =
      lookup.kind === 'found' && e.requestedByTutor
        ? // A 4xx from /access (e.g. the Student was anonymised meanwhile) is a real "no".
          await this.tutorMayEnroll(e.requestedByTutor, e.studentId).catch((err: unknown) => {
            if (err instanceof HttpError) return 'no' as const;
            throw err;
          })
        : 'yes';
    if (lookup.kind === 'unavailable' || may === 'unavailable') {
      if (now.getTime() - e.createdAt.getTime() <= PENDING_TIMEOUT_MS) return false;
      await this.prisma.enrollment.update({
        where: { id: e.id },
        data: { status: 'REJECTED', leftAt: now },
      });
      return true;
    }
    const valid =
      lookup.kind === 'found' &&
      may === 'yes' &&
      lookup.student.status === 'ACTIVE' &&
      !(paidEnrollmentBlock(lookup.student) && needsGuardian(e.class));
    await this.prisma.$transaction(async (tx) => {
      if (!valid || e.class.status !== 'OPEN') {
        await tx.enrollment.update({
          where: { id: e.id },
          data: { status: 'REJECTED', leftAt: now },
        });
        return;
      }
      const saved = await tx.enrollment.update({
        where: { id: e.id },
        data: this.admitted(
          e.class,
          lookup.kind === 'found' ? lookup.student.fullName : e.studentName,
          now,
        ),
      });
      await this.publishEnrolled(tx, e.class, saved);
    });
    return true;
  }

  // ---------------------------------------------------------------- helpers

  private checkOpen(cls: Class) {
    if (cls.status !== 'OPEN') throw new ConflictException('the class is closed');
  }

  /**
   * BR-TU-01: only a VERIFIED Tutor takes Students. An unverified Tutor may still prepare
   * Classes (docs/07 §1). REQUIRE_VERIFIED_TUTOR=false turns the rule off.
   */
  private async checkTutorVerified(cls: Class) {
    if (process.env.REQUIRE_VERIFIED_TUTOR === 'false') return;
    const standing = await this.prisma.tutorStanding.findUnique({
      where: { tutorId: cls.tutorId },
    });
    if (standing?.status !== 'VERIFIED') {
      throw new UnprocessableEntityException({
        message: "the class's Tutor is not verified yet, so it cannot take Students (BR-TU-01)",
        code: 'TUTOR_NOT_VERIFIED',
      });
    }
  }

  /** TutorStatusChanged: keeps the newest status of each Tutor. */
  async onTutorStatus(event: EventEnvelope<'TutorStatusChanged'>, sql: SqlExecutor) {
    await sql.$executeRawUnsafe(
      `INSERT INTO tutor_standings (tutor_id, status, changed_at)
       VALUES ($1::uuid, $2, $3::timestamptz)
       ON CONFLICT (tutor_id) DO UPDATE SET status = EXCLUDED.status, changed_at = EXCLUDED.changed_at
         WHERE tutor_standings.changed_at < EXCLUDED.changed_at`,
      event.data.tutorId,
      event.data.to,
      event.occurredAt,
    );
  }

  /**
   * A Student belongs to the centre (docs/08 C9). Admin / Staff enroll anyone. A Tutor follows
   * the same rule as for changing the Student (student-service StudentsService.tutorMayChange):
   * no *other* Tutor teaches the Student now, and the Tutor either teaches them now or added the
   * record (CREATED, or LEGACY: their own Student before P1). A former Tutor (history only) is
   * refused. Who teaches now comes from this service's own live Enrollments; a PENDING one of
   * the Tutor's own is not checked yet, so it does not count as teaching.
   */
  private async tutorMayEnroll(
    tutorId: string,
    studentId: string,
  ): Promise<'yes' | 'no' | 'unavailable'> {
    let access;
    try {
      access = await this.students.access(studentId, tutorId);
    } catch (err) {
      if (err instanceof HttpError) throw err; // a real answer (4xx), not an outage
      return 'unavailable';
    }
    if (access?.relation !== 'tutor') return 'no';
    // A trial (docs/08 §4.2) does not make its Tutor one who teaches the Student.
    const live = await this.prisma.enrollment.findMany({
      where: { studentId, status: { in: [...LIVE] }, class: { kind: 'REGULAR' } },
      select: { status: true, class: { select: { tutorId: true } } },
    });
    if (live.some((e) => e.class.tutorId !== tutorId)) return 'no';
    const teachesNow = live.some((e) => e.status !== 'PENDING');
    return teachesNow || access.addedRecord ? 'yes' : 'no';
  }

  private checkStudent(student: InternalStudentResponse) {
    if (student.status !== 'ACTIVE') {
      throw new UnprocessableEntityException(`a ${student.status} Student cannot be enrolled`);
    }
  }

  /**
   * docs/08 §3.1 and docs/hoc-sinh-phu-huynh.md §7: a Student joins a paid Class only when someone
   * of age, known to the centre, pays. student-service works out why not
   * (`paidEnrollmentBlock`); this service only decides which Classes need it.
   */
  private checkGuardian(cls: Class, student: InternalStudentResponse) {
    const block = paidEnrollmentBlock(student);
    if (block && needsGuardian(cls)) {
      throw new UnprocessableEntityException({ message: BLOCK_MESSAGE[block], code: block });
    }
  }

  /** Locks the class row, then counts seats: two enrollments cannot take the last seat (BR-CL-01/02/06). */
  private async lockSeat(tx: Tx, cls: Class) {
    await tx.$queryRawUnsafe('SELECT id FROM classes WHERE id = $1::uuid FOR UPDATE', cls.id);
    const taken = await tx.enrollment.count({
      where: { classId: cls.id, status: { in: [...SEAT_HOLDING] } },
    });
    if (taken >= cls.maxStudents) throw new ConflictException('the class is full');
  }

  private admitted(cls: Class, studentName: string, now: Date = new Date()) {
    return cls.feeType === 'MONTHLY'
      ? {
          status: 'AWAITING_PAYMENT' as const,
          studentName,
          paymentDeadline: new Date(now.getTime() + PAYMENT_WINDOW_DAYS * DAY_MS),
        }
      : { status: 'ACTIVE' as const, studentName, paymentDeadline: null };
  }

  private publishEnrolled(tx: Tx, cls: Class, e: Enrollment) {
    return enqueueEvent(exec(tx), 'StudentEnrolled', {
      enrollmentId: e.id,
      classId: cls.id,
      tutorId: cls.tutorId,
      studentId: e.studentId,
      studentName: e.studentName,
      feeType: cls.feeType,
      status: e.status as 'ACTIVE' | 'AWAITING_PAYMENT',
      joinedAt: todayInVietnam(),
      classKind: cls.kind,
    });
  }

  /**
   * The Student joins their match's TRIAL Class (docs/08 §4.2), inside the caller's transaction:
   * ACTIVE at once, no fee, no primary Parent needed (C3, BR-ST-11).
   */
  async enrollTrial(tx: Tx, cls: Class, studentId: string, studentName: string) {
    const saved = await tx.enrollment.create({
      data: { classId: cls.id, studentId, studentName, status: 'ACTIVE', paymentDeadline: null },
    });
    await this.publishEnrolled(tx, cls, saved);
    await recordChange(exec(tx), {
      action: 'enrollment.create',
      entityType: 'Enrollment',
      entityId: saved.id,
      after: saved,
      personal: PERSONAL,
    });
    return saved;
  }

  private async withdraw(tx: Tx, e: Enrollment, reason: WithdrawReason) {
    const saved = await tx.enrollment.update({
      where: { id: e.id },
      data: {
        status: 'WITHDRAWN',
        withdrawReason: reason,
        leftAt: new Date(),
        paymentDeadline: null,
      },
    });
    await enqueueEvent(exec(tx), 'StudentWithdrawn', {
      enrollmentId: e.id,
      classId: e.classId,
      studentId: e.studentId,
      reason,
    });
    return saved;
  }
}
