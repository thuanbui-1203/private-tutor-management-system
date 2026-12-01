import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { enqueueEvent, recordChange, type AuthUser, type SqlExecutor } from '@tms/common';
import {
  isCentreRole,
  type Contact,
  type EventEnvelope,
  type InternalStudentAccessResponse,
  type InternalStudentResponse,
  type InternalTutorPayersResponse,
} from '@tms/contracts';
import type { Parent, Prisma, Student, StudentParent } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CurrentTutors } from './class.client';
import { IdentityClient, type InvitationOutcome } from './identity.client';
import { checkPayer, checkSinglePrimary, isMinor, type PayerKind } from './rules';
import { assignStudentCode, codeOfStudent } from './student-code';
import type { CreateStudent, ParentLink, SelfProfile, UpdateStudent } from './schemas';

export type StudentRecord = Student & { parents: (StudentParent & { parent: Parent })[] };
type Tx = Prisma.TransactionClient;

/** Personal fields of a Student / Parent on top of @tms/common's PERSONAL_FIELDS (ADR-0005). */
export const STUDENT_PERSONAL = ['school'];

/**
 * How the caller relates to a Student; decides what they may see (BR-ST-06, BR-ST-07). A Tutor
 * who teaches the Student sees the learner, never the family's contact (docs/11 S1).
 */
export type Relation = 'staff' | 'tutor' | 'primary-parent' | 'secondary-parent' | 'self';

/** 'staff' for Admins and Staff, 'tutor' for a Tutor (who only gets here for a Student they see). */
export const relationOf = (actor: AuthUser): Relation =>
  isCentreRole(actor.role) ? 'staff' : 'tutor';

export const WITH_PARENTS = {
  parents: { include: { parent: true }, orderBy: { isPrimary: 'desc' } },
} as const;
const dateOnly = (d: Date) => d.toISOString().slice(0, 10);
export const primaryOf = (s: StudentRecord) => s.parents.find((p) => p.isPrimary)?.parent;

/** Under 18 today (Vietnam date) and no primary Parent linked (docs/08 §3.1). */
export const guardianRequired = (s: StudentRecord) => isMinor(dateOnly(s.dob)) && !primaryOf(s);

/**
 * Why this Student may not join a paid Class yet, or null (docs/hoc-sinh-phu-huynh.md §7):
 * - GUARDIAN_REQUIRED: under 18 with no primary Parent (BR-ST-11);
 * - PAYER_REQUIRED: 18 or over, Payer still PRIMARY_PARENT but no Parent linked (G2): link one, or
 *   choose "Tôi tự thanh toán" (POST /students/me/self-pay);
 * - PARENT_NOT_VERIFIED: the primary Parent pays but signed up on their own and Staff or an Admin
 *   has not verified them yet (G1).
 */
export type PaidEnrollmentBlock = 'GUARDIAN_REQUIRED' | 'PARENT_NOT_VERIFIED' | 'PAYER_REQUIRED';
export function paidEnrollmentBlock(s: StudentRecord): PaidEnrollmentBlock | null {
  const primary = primaryOf(s);
  const minor = isMinor(dateOnly(s.dob));
  if (!primary && minor) return 'GUARDIAN_REQUIRED';
  if (s.payer !== 'PRIMARY_PARENT') return null;
  if (!primary) return 'PAYER_REQUIRED';
  return primary.verification === 'VERIFIED' ? null : 'PARENT_NOT_VERIFIED';
}

export function payerContact(student: StudentRecord): Contact {
  const primary = primaryOf(student);
  if (student.payer === 'PRIMARY_PARENT' && primary) {
    return {
      name: primary.fullName,
      phone: primary.phone,
      ...(primary.email && { email: primary.email }),
    };
  }
  return { name: student.fullName, ...(student.email && { email: student.email }) };
}

/** The Student as each kind of caller may see them. Unknown relation → never called (404 earlier). */
export function viewFor(student: StudentRecord, relation: Relation) {
  const seesBilling =
    relation === 'staff' ||
    relation === 'primary-parent' ||
    (relation === 'self' && student.payer === 'SELF');
  const centre = relation === 'staff';
  return {
    id: student.id,
    /** HS.<YYXXX> (docs/11 §2). */
    code: codeOfStudent(student),
    fullName: student.fullName,
    // The family's contact is the centre's to use, not the Tutor's (docs/11 S1).
    ...(relation !== 'tutor' && { email: student.email }),
    ...(centre && { phone: student.phone, provinceCode: student.provinceCode }),
    dob: dateOnly(student.dob),
    school: student.school,
    grade: student.grade,
    status: student.status,
    /** The Student signs in with their own account (a Parent may "Xem như con" only without). */
    hasAccount: student.userId !== null,
    /** Under 18 with no primary Parent yet: no paid enrollment until one links (docs/08 §3.1). */
    guardianRequired: guardianRequired(student),
    // Why no paid enrollment yet (docs/hoc-sinh-phu-huynh.md §7); a Tutor does not need to know.
    ...(relation !== 'tutor' && { paidEnrollmentBlock: paidEnrollmentBlock(student) }),
    ...(centre && { note: student.note }),
    // A Tutor may know who pays (the kind), never how to reach them (docs/11 S1).
    ...((seesBilling || relation === 'tutor') && { payer: student.payer }),
    ...(seesBilling && { payerContact: payerContact(student) }),
    parents: student.parents.map(({ parent, isPrimary }) => ({
      id: parent.id,
      fullName: parent.fullName,
      isPrimary,
      ...((centre || relation === 'primary-parent') && {
        phone: parent.phone,
        email: parent.email,
      }),
      ...(centre && {
        provinceCode: parent.provinceCode,
        verification: parent.verification,
      }),
    })),
  };
}

/** Parents a Tutor already knows: added by them, or a Parent of a Student they teach. */
export const parentsKnownTo = (userId: string): Prisma.ParentWhereInput => ({
  OR: [
    { createdBy: userId },
    { students: { some: { student: { tutors: { some: { tutorId: userId } } } } } },
  ],
});

/** 403 for a Tutor who sees a Student but may not change them (StudentsService.tutorMayChange). */
export const NOT_YOURS_TO_CHANGE =
  'only Staff or an Admin can change this Student: another Tutor teaches them too, or you no longer teach them';

/** Which Parents are linked and who is primary: ids only, no personal data. */
export const links = (s: StudentRecord) =>
  s.parents.map(({ parentId, isPrimary }) => ({ parentId, isPrimary }));

@Injectable()
export class StudentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly identity: IdentityClient,
    private readonly currentTutors: CurrentTutors,
  ) {}

  /**
   * POST /students. The Student belongs to the centre (docs/08 C9). A Tutor who adds one sees
   * them at once (`CREATED`), so they can enroll them in one of their Classes; everyone else
   * who teaches them later sees them through that enrollment (`ENROLLED`).
   */
  async create(actor: AuthUser, body: CreateStudent) {
    checkSinglePrimary(body.parents);
    const hasPrimaryParent = body.parents.some((p) => p.isPrimary);
    const payer: PayerKind = body.payer ?? (hasPrimaryParent ? 'PRIMARY_PARENT' : 'SELF');
    checkPayer({ dob: body.dob, payer, hasPrimaryParent, email: body.email });

    const student = await this.prisma.$transaction(async (tx) => {
      const created = await tx.student.create({
        data: {
          fullName: body.fullName,
          dob: new Date(`${body.dob}T00:00:00Z`),
          email: body.email,
          school: body.school,
          grade: body.grade,
          note: body.note,
          payer,
        },
      });
      await assignStudentCode(tx, created.id);
      if (actor.role === 'TUTOR') {
        await tx.tutorStudent.create({
          data: { tutorId: actor.id, studentId: created.id, source: 'CREATED' },
        });
      }
      for (const link of body.parents) await this.link(tx, actor, created.id, link);
      const full = await tx.student.findUniqueOrThrow({
        where: { id: created.id },
        include: WITH_PARENTS,
      });
      await this.publish(tx, 'StudentCreated', full);
      await recordChange(tx, {
        action: 'student.create',
        entityType: 'Student',
        entityId: full.id,
        after: full,
        personal: STUDENT_PERSONAL,
      });
      return full;
    });

    if (!body.invite) {
      return {
        ...viewFor(student, relationOf(actor)),
        invitation: { status: 'skipped', reason: 'not requested' },
      };
    }
    const invitation = await this.sendInvitation(actor, student);
    const parentInvitation = await this.sendParentInvitation(actor, student);
    return {
      ...viewFor(student, relationOf(actor)),
      invitation,
      ...(parentInvitation && { parentInvitation }),
    };
  }

  async list(
    actor: AuthUser,
    query: { status?: Student['status']; q?: string; page: number; pageSize: number },
  ) {
    const where: Prisma.StudentWhereInput = {
      ...(actor.role === 'TUTOR' && { tutors: { some: { tutorId: actor.id } } }),
      ...(query.status && { status: query.status }),
      ...(query.q && {
        OR: [
          { fullName: { contains: query.q, mode: 'insensitive' } },
          // A code: "HS.26123" or "26123" (docs/11 §2).
          ...(/^(HS\.?)?\d{3,5}$/i.test(query.q.trim())
            ? [{ codeNumber: { contains: query.q.replace(/\D/g, '') } }]
            : []),
        ],
      }),
      anonymisedAt: null,
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.student.findMany({
        where,
        include: WITH_PARENTS,
        orderBy: { fullName: 'asc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.student.count({ where }),
    ]);
    return {
      items: items.map((s) => viewFor(s, relationOf(actor))),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  /**
   * GET /students/accounts/{userId} (Admin, Staff; docs/11 §8 "Xem thông tin"): the record behind
   * a Student's or Parent's account. A Parent comes with their linked children.
   */
  async account(userId: string) {
    const student = await this.prisma.student.findFirst({
      where: { userId, anonymisedAt: null },
      include: WITH_PARENTS,
    });
    if (student) return { role: 'STUDENT' as const, student: viewFor(student, 'staff') };
    const parent = await this.prisma.parent.findFirst({
      where: { userId },
      orderBy: { createdAt: 'asc' },
      include: { students: { include: { student: true } } },
    });
    if (!parent) throw new NotFoundException('no record is linked to this account');
    return {
      role: 'PARENT' as const,
      parent: {
        id: parent.id,
        fullName: parent.fullName,
        phone: parent.phone,
        email: parent.email,
        provinceCode: parent.provinceCode,
        verification: parent.verification,
        rejectionReason: parent.rejectionReason,
      },
      children: parent.students
        .filter((l) => l.student.anonymisedAt === null)
        .map((l) => ({
          id: l.student.id,
          code: codeOfStudent(l.student),
          fullName: l.student.fullName,
          isPrimary: l.isPrimary,
          status: l.student.status,
        })),
    };
  }

  /** GET /students/me: the Student linked to this account (after accepting their Invitation). */
  async me(actor: AuthUser) {
    const student = await this.prisma.student.findFirst({
      where: { userId: actor.id, anonymisedAt: null },
      include: WITH_PARENTS,
    });
    if (!student) throw new NotFoundException('no Student is linked to this account');
    return viewFor(student, 'self');
  }

  /**
   * POST /students/me: a Student who signed up without giving their name and date of birth
   * finishes their profile (docs/08 §3.1). 409 when this account already has a Student.
   */
  async completeSelf(actor: AuthUser, body: SelfProfile) {
    const user = await this.identity.user(actor.id);
    const student = await this.prisma
      .$transaction((tx) =>
        this.createSelf(tx, { userId: actor.id, email: user.email, ...body }, actor),
      )
      .catch((err: unknown) => {
        if ((err as { code?: string })?.code === 'P2002') return null;
        throw err;
      });
    if (!student) throw new ConflictException('this account already has a Student profile');
    return viewFor(student, 'self');
  }

  /**
   * The centre Student record of someone who signed up as a Student themselves (docs/08 §3.1),
   * from UserRegistered or POST /students/me. Linked to that account only: never matched to a
   * record someone else made by e-mail (ADR-0004). An adult pays for themselves; a minor's Payer
   * is the primary Parent who links later, and until then no paid enrollment (GUARDIAN_REQUIRED).
   * Returns null when the account already has a Student.
   */
  async createSelf(
    tx: Tx,
    input: SelfProfile & { userId: string; email: string },
    actor: AuthUser,
  ): Promise<StudentRecord | null> {
    const existing = await tx.student.findUnique({ where: { userId: input.userId } });
    if (existing) return null;
    const { id } = await tx.student.create({
      data: {
        userId: input.userId,
        email: input.email.toLowerCase(),
        fullName: input.fullName,
        dob: new Date(`${input.dob}T00:00:00Z`),
        school: input.school,
        grade: input.grade,
        payer: isMinor(input.dob) ? 'PRIMARY_PARENT' : 'SELF',
        selfRegistered: true,
      },
    });
    await assignStudentCode(tx, id);
    const created = await tx.student.findUniqueOrThrow({ where: { id }, include: WITH_PARENTS });
    await this.publish(tx, 'StudentCreated', created);
    await this.publishContact(tx, created, 'STUDENT');
    await recordChange(tx, {
      action: 'student.self-register',
      entityType: 'Student',
      entityId: created.id,
      after: created,
      personal: STUDENT_PERSONAL,
      actor,
    });
    return created;
  }

  /**
   * POST /students/me/self-pay ("Tôi tự thanh toán", docs/hoc-sinh-phu-huynh.md G2, Q2b): a
   * Student of 18 or over whose Payer is still PRIMARY_PARENT but who has no Parent linked (they
   * signed up at 17 and never linked one) becomes their own Payer. Never done silently: only on
   * the Student's own request, with a Change record. With a primary Parent, the centre decides
   * (BR-ST-05).
   */
  async selfPay(actor: AuthUser) {
    const current = await this.prisma.student.findFirst({
      where: { userId: actor.id, anonymisedAt: null },
      include: WITH_PARENTS,
    });
    if (!current) throw new NotFoundException('no Student is linked to this account');
    if (current.payer === 'SELF') {
      throw new ConflictException({
        message: 'you already pay for yourself',
        code: 'ALREADY_SELF',
      });
    }
    if (isMinor(dateOnly(current.dob))) {
      throw new UnprocessableEntityException({
        message: 'under 18, the primary Parent pays (BR-ST-05)',
        code: 'MINOR_CANNOT_SELF_PAY',
      });
    }
    if (primaryOf(current)) {
      throw new UnprocessableEntityException({
        message: 'a primary Parent pays for you: ask the centre to change the Payer (BR-ST-05)',
        code: 'ASK_THE_CENTRE',
      });
    }
    if (!current.email) {
      throw new UnprocessableEntityException('a Student who pays for themselves needs an email');
    }
    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.student.update({ where: { id: current.id }, data: { payer: 'SELF' } });
      const full = await tx.student.findUniqueOrThrow({
        where: { id: current.id },
        include: WITH_PARENTS,
      });
      await this.publish(tx, 'StudentUpdated', full);
      await recordChange(tx, {
        action: 'student.self-pay',
        entityType: 'Student',
        entityId: full.id,
        before: { payer: current.payer },
        after: { payer: full.payer },
      });
      return full;
    });
    return viewFor(updated, 'self');
  }

  async get(actor: AuthUser, id: string) {
    const { student, relation } = await this.visible(actor, id);
    return viewFor(student, relation);
  }

  async update(actor: AuthUser, id: string, body: UpdateStudent) {
    const current = await this.managedRecord(actor, id);
    const next = {
      dob: body.dob ?? dateOnly(current.dob),
      payer: (body.payer ?? current.payer) as PayerKind,
      email: body.email === undefined ? current.email : body.email,
    };
    checkPayer({
      ...next,
      hasPrimaryParent: Boolean(primaryOf(current)),
      guardianMayFollow: current.selfRegistered,
    });

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.student.update({
        where: { id },
        data: {
          ...body,
          ...(body.dob && { dob: new Date(`${body.dob}T00:00:00Z`) }),
        },
      });
      const full = await tx.student.findUniqueOrThrow({ where: { id }, include: WITH_PARENTS });
      await this.publish(tx, 'StudentUpdated', full);
      await this.publishContact(tx, full, 'STUDENT');
      await recordChange(tx, {
        action: 'student.update',
        entityType: 'Student',
        entityId: id,
        before: current,
        after: full,
        personal: STUDENT_PERSONAL,
      });
      return full;
    });
    return viewFor(updated, relationOf(actor));
  }

  async addParent(actor: AuthUser, id: string, link: ParentLink) {
    const current = await this.managedRecord(actor, id);
    const updated = await this.prisma.$transaction(async (tx) => {
      if (link.isPrimary) {
        await tx.studentParent.updateMany({ where: { studentId: id }, data: { isPrimary: false } });
      }
      await this.link(tx, actor, id, link);
      const full = await tx.student.findUniqueOrThrow({ where: { id }, include: WITH_PARENTS });
      await this.publish(tx, 'StudentUpdated', full);
      await recordChange(tx, {
        action: 'student.add-parent',
        entityType: 'Student',
        entityId: id,
        before: { parentLinks: links(current) },
        after: { parentLinks: links(full) },
      });
      return full;
    });
    return viewFor(updated, relationOf(actor));
  }

  async removeParent(actor: AuthUser, id: string, parentId: string) {
    const current = await this.managedRecord(actor, id);
    const link = current.parents.find((p) => p.parentId === parentId);
    if (!link) throw new NotFoundException('this Parent is not linked to the Student');
    if (link.isPrimary) {
      throw new UnprocessableEntityException(
        'make another Parent primary before removing the primary one',
      );
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.studentParent.delete({
        where: { studentId_parentId: { studentId: id, parentId } },
      });
      await recordChange(tx, {
        action: 'student.remove-parent',
        entityType: 'Student',
        entityId: id,
        before: { parentLinks: links(current) },
        after: { parentLinks: links(current).filter((l) => l.parentId !== parentId) },
      });
    });
    return viewFor(
      await this.prisma.student.findUniqueOrThrow({ where: { id }, include: WITH_PARENTS }),
      relationOf(actor),
    );
  }

  /** class-service: `GET /internal/students/{id}` (InternalStudentResponse). */
  async internal(id: string): Promise<InternalStudentResponse> {
    const student = await this.prisma.student.findUnique({ where: { id }, include: WITH_PARENTS });
    if (!student || student.anonymisedAt) throw new NotFoundException('student not found');
    return {
      id: student.id,
      fullName: student.fullName,
      status: student.status,
      payerContact: payerContact(student),
      guardianRequired: guardianRequired(student),
      minor: isMinor(dateOnly(student.dob)),
      paidEnrollmentBlock: paidEnrollmentBlock(student),
    };
  }

  /** Does `tutorId` teach (or did they teach, or did they add) this Student? (docs/08 P1) */
  async teaches(tutorId: string, studentId: string): Promise<boolean> {
    const row = await this.prisma.tutorStudent.findUnique({
      where: { tutorId_studentId: { tutorId, studentId } },
    });
    return Boolean(row);
  }

  /**
   * StudentEnrolled: the Class's Tutor now teaches the Student. Idempotent; the first reason a
   * Tutor could see the Student is kept. A Student unknown here (anonymised and gone, or an id
   * that never existed) is skipped: there is no one to show.
   */
  async onEnrolled(event: EventEnvelope<'StudentEnrolled'>, tx: SqlExecutor): Promise<void> {
    const { tutorId, studentId, classKind } = event.data;
    // Events published before P1 carry no tutorId; the migration backfilled those enrollments.
    if (!tutorId) return;
    // A trial Tutor does not teach the Student yet: no access to the record or the family's
    // contact details (docs/08 §4.2). A regular enrollment later grants it.
    if (classKind === 'TRIAL') return;
    await tx.$executeRawUnsafe(
      `INSERT INTO tutor_students (tutor_id, student_id, source, since)
       SELECT $1::uuid, id, 'ENROLLED', $3::timestamptz FROM students WHERE id = $2::uuid
       ON CONFLICT (tutor_id, student_id) DO NOTHING`,
      tutorId,
      studentId,
      event.occurredAt,
    );
  }

  /**
   * Other services (Class, Schedule, Billing) ask how a user relates to a Student, so they
   * apply the same visibility rules. Admins and Staff are not resolved here: callers already
   * know the role and let them see everything.
   */
  async access(id: string, userId: string): Promise<InternalStudentAccessResponse> {
    const student = await this.prisma.student.findUnique({ where: { id }, include: WITH_PARENTS });
    if (!student || student.anonymisedAt) throw new NotFoundException('student not found');
    const link = student.parents.find((p) => p.parent.userId === userId);
    const taught =
      student.userId === userId
        ? null
        : await this.prisma.tutorStudent.findUnique({
            where: { tutorId_studentId: { tutorId: userId, studentId: id } },
          });
    const relation = taught
      ? 'tutor'
      : student.userId === userId
        ? 'self'
        : link
          ? link.isPrimary
            ? 'primary-parent'
            : 'secondary-parent'
          : null;
    const isPayer =
      (relation === 'primary-parent' && student.payer === 'PRIMARY_PARENT') ||
      (relation === 'self' && student.payer === 'SELF');
    // Who teaches the Student now is class-service's to say; it combines the two (docs/08 P1).
    const addedRecord = taught?.source === 'CREATED' || taught?.source === 'LEGACY';
    // A minor Student reads their own Invoices without paying them (docs/10).
    const minor = isMinor(dateOnly(student.dob));
    return { studentId: id, userId, relation, isPayer, addedRecord, minor };
  }

  /** billing-service: the accounts of whoever pays for the Students this Tutor teaches (BR-ST-05). */
  async payersOf(tutorId: string): Promise<InternalTutorPayersResponse> {
    const students = await this.prisma.student.findMany({
      where: { tutors: { some: { tutorId } }, anonymisedAt: null },
      include: WITH_PARENTS,
    });
    const userIds = new Set<string>();
    for (const s of students) {
      const payer = s.payer === 'SELF' ? s.userId : primaryOf(s)?.userId;
      if (payer) userIds.add(payer);
    }
    return { tutorId, userIds: [...userIds] };
  }

  /** Re-publishes StudentUpdated for every Student whose Payer contact may have changed. */
  async publishForParent(tx: Tx, parentId: string): Promise<void> {
    const students = await tx.student.findMany({
      where: { parents: { some: { parentId } } },
      include: WITH_PARENTS,
    });
    for (const s of students) await this.publish(tx, 'StudentUpdated', s);
  }

  // ---------------------------------------------------------------- helpers

  /** Loads a Student the caller may see, or 404 (never 403: do not reveal it exists). */
  async visible(
    actor: AuthUser,
    id: string,
  ): Promise<{ student: StudentRecord; relation: Relation }> {
    const student = await this.prisma.student.findUnique({ where: { id }, include: WITH_PARENTS });
    if (student && !student.anonymisedAt) {
      if (
        isCentreRole(actor.role) ||
        (actor.role === 'TUTOR' && (await this.teaches(actor.id, student.id)))
      ) {
        return { student, relation: relationOf(actor) };
      }
      if (actor.role === 'STUDENT' && student.userId === actor.id)
        return { student, relation: 'self' };
      if (actor.role === 'PARENT') {
        const link = student.parents.find((p) => p.parent.userId === actor.id);
        if (link)
          return { student, relation: link.isPrimary ? 'primary-parent' : 'secondary-parent' };
      }
    }
    throw new NotFoundException('student not found');
  }

  /**
   * The Student, for a change by the caller (docs/08 P1). Admin and Staff change any Student.
   * A Tutor who can see the Student but may not change them (see tutorMayChange) gets 403;
   * anyone else 404, as for reading.
   */
  async managedRecord(actor: AuthUser, id: string): Promise<StudentRecord> {
    const { student, relation } = await this.visible(actor, id);
    if (relation !== 'staff' && relation !== 'tutor')
      throw new NotFoundException('student not found');
    if (actor.role === 'TUTOR' && !(await this.tutorMayChange(actor.id, id))) {
      throw new ForbiddenException(NOT_YOURS_TO_CHANGE);
    }
    return student;
  }

  /**
   * A Student belongs to the centre, and their status, details and Parents (the Payer contact
   * Billing uses) matter to every Tutor who teaches them: a status change pauses or withdraws
   * every Enrollment (BR-ST-03). So a Tutor may change a Student only while no *other* Tutor
   * teaches them now, and only if they teach them now themselves or added the record (CREATED,
   * or LEGACY: their own Student before P1). A former Tutor only reads. Who teaches the Student
   * now is asked of class-service, never taken from the `tutor_students` history.
   */
  async tutorMayChange(tutorId: string, studentId: string): Promise<boolean> {
    const now = await this.currentTutors.of(studentId);
    if (now.some((t) => t !== tutorId)) return false;
    if (now.includes(tutorId)) return true;
    const row = await this.prisma.tutorStudent.findUnique({
      where: { tutorId_studentId: { tutorId, studentId } },
    });
    return row?.source === 'CREATED' || row?.source === 'LEGACY';
  }

  private async link(tx: Tx, actor: AuthUser, studentId: string, link: ParentLink): Promise<void> {
    let parentId: string;
    if ('parentId' in link) {
      const parent = await tx.parent.findFirst({
        where: {
          id: link.parentId,
          ...(!isCentreRole(actor.role) && parentsKnownTo(actor.id)),
        },
      });
      if (!parent) throw new NotFoundException(`parent ${link.parentId} not found`);
      parentId = parent.id;
    } else {
      // The same Parent typed in again for a sibling: reuse the record this Tutor already has.
      const existing = link.email
        ? await tx.parent.findFirst({
            where: {
              email: { equals: link.email, mode: 'insensitive' },
              ...parentsKnownTo(actor.id),
            },
          })
        : null;
      parentId =
        existing?.id ??
        (
          await tx.parent.create({
            data: {
              fullName: link.fullName,
              phone: link.phone,
              email: link.email,
              createdBy: actor.id,
              // Entered by the centre or a Tutor who met the family: nothing to verify (G1).
              verification: 'VERIFIED',
              reviewedBy: actor.id,
              reviewedAt: new Date(),
            },
          })
        ).id;
    }
    await tx.studentParent.upsert({
      where: { studentId_parentId: { studentId, parentId } },
      create: { studentId, parentId, isPrimary: link.isPrimary },
      update: { isPrimary: link.isPrimary },
    });
  }

  async publish(
    tx: Tx,
    type: 'StudentCreated' | 'StudentUpdated',
    s: StudentRecord,
  ): Promise<void> {
    await enqueueEvent(tx as unknown as SqlExecutor, type, {
      studentId: s.id,
      fullName: s.fullName,
      payerContact: payerContact(s),
    });
  }

  /**
   * FamilyContactChanged (docs/11 S1): identity-service copies the name, phone and province of a
   * Parent or Student who has an account onto that account, for the Admin's lists.
   */
  async publishContact(
    tx: Tx,
    who: {
      userId: string | null;
      fullName: string;
      phone: string | null;
      provinceCode: number | null;
      codeNumber?: string | null;
    },
    role: 'PARENT' | 'STUDENT',
  ): Promise<void> {
    if (!who.userId) return;
    await enqueueEvent(tx as unknown as SqlExecutor, 'FamilyContactChanged', {
      userId: who.userId,
      role,
      fullName: who.fullName,
      // Parent phones entered before docs/11 S1 may not be 10 digits: no copy then.
      phone: who.phone && /^0\d{9}$/.test(who.phone) ? who.phone : null,
      provinceCode: who.provinceCode,
      ...(role === 'STUDENT' && { code: codeOfStudent(who) }),
    });
  }

  /**
   * GET /students/contacts (Admin, Staff): who to call about each Student, for the learning
   * request queue: the Student's own phone, or else their primary Parent's (docs/11 S1).
   */
  async contacts(ids: string[]) {
    const students = await this.prisma.student.findMany({
      where: { id: { in: ids }, anonymisedAt: null },
      include: WITH_PARENTS,
    });
    return students.map((s) => {
      const primary = primaryOf(s);
      return {
        studentId: s.id,
        phone: s.phone ?? primary?.phone ?? null,
        from: s.phone ? ('STUDENT' as const) : primary ? ('PARENT' as const) : null,
        parentName: !s.phone && primary ? primary.fullName : null,
      };
    });
  }

  /** BR-ST-04: invite the Student, or the primary Parent when the Student has no email. */
  private async sendInvitation(
    actor: AuthUser,
    student: StudentRecord,
  ): Promise<InvitationOutcome> {
    if (student.email) {
      return this.identity.invite({
        email: student.email,
        fullName: student.fullName,
        role: 'STUDENT',
        invitedBy: actor.id,
      });
    }
    const primary = primaryOf(student);
    if (primary?.email) {
      return this.identity.invite({
        email: primary.email,
        fullName: primary.fullName,
        role: 'PARENT',
        invitedBy: actor.id,
      });
    }
    return {
      status: 'skipped',
      reason: isMinor(dateOnly(student.dob))
        ? 'the primary Parent has no email'
        : 'the Student has no email',
    };
  }

  /**
   * When the Student was invited directly, the primary Parent (if they have an email)
   * is invited too, so they can follow schedule and fees with their own account.
   * Returns undefined when sendInvitation already went to the Parent or there is no one.
   */
  private async sendParentInvitation(
    actor: AuthUser,
    student: StudentRecord,
  ): Promise<InvitationOutcome | undefined> {
    const primary = primaryOf(student);
    if (!student.email || !primary?.email || primary.userId) return undefined;
    if (primary.email.toLowerCase() === student.email.toLowerCase()) return undefined;
    return this.identity.invite({
      email: primary.email,
      fullName: primary.fullName,
      role: 'PARENT',
      invitedBy: actor.id,
    });
  }
}
