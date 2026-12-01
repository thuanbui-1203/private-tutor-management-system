import {
  ConflictException,
  ForbiddenException,
  GoneException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { recordChange, type AuthUser } from '@tms/common';
import type { FamilyLink, Parent, Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { IdentityClient } from '../students/identity.client';
import { assignStudentCode } from '../students/student-code';
import type { ParentProfile, SelfProfile } from '../students/schemas';
import {
  links,
  primaryOf,
  STUDENT_PERSONAL,
  StudentsService,
  viewFor,
  WITH_PARENTS,
  type StudentRecord,
} from '../students/students.service';
import {
  FAMILY_CODE_FAILURE_WINDOW_MS,
  FAMILY_CODE_MAX_TRIES,
  FAMILY_CODE_TTL_MS,
  familyCodeMatches,
  hashFamilyCode,
  newFamilyCode,
} from './codes';

type Tx = Prisma.TransactionClient;
type LinkWithStudent = FamilyLink & { student: StudentRecord };

/** Error codes the frontend turns into messages (docs/02, student-service). */
export const FamilyError = {
  PARENT_PROFILE_REQUIRED: 'PARENT_PROFILE_REQUIRED',
  CHILD_HAS_ACCOUNT: 'FAMILY_CHILD_HAS_ACCOUNT',
  ALREADY_HAS_PROFILE: 'FAMILY_ALREADY_HAS_PROFILE',
  ALREADY_LINKED: 'FAMILY_ALREADY_LINKED',
  CODE_INVALID: 'FAMILY_CODE_INVALID',
  CODE_LOCKED: 'FAMILY_CODE_LOCKED',
  CODE_EXPIRED: 'FAMILY_CODE_EXPIRED',
  CODE_WRONG_ROLE: 'FAMILY_CODE_WRONG_ROLE',
  TOO_MANY_TRIES: 'FAMILY_CODE_TOO_MANY_TRIES',
} as const;

const invalid = (attemptsLeft: number) =>
  new UnprocessableEntityException({
    message: 'this family link code is wrong',
    code: FamilyError.CODE_INVALID,
    attemptsLeft: Math.max(0, attemptsLeft),
  });
const locked = () =>
  new UnprocessableEntityException({
    message: 'this family link code was entered wrong 5 times and is locked; ask for a new one',
    code: FamilyError.CODE_LOCKED,
  });
const gone = () =>
  new GoneException({
    message: 'this family link code was used, replaced by a newer one, or has expired',
    code: FamilyError.CODE_EXPIRED,
  });
const parentProfileRequired = () =>
  new UnprocessableEntityException({
    message: 'fill in your name and phone number first (PUT /parents/me)',
    code: FamilyError.PARENT_PROFILE_REQUIRED,
  });

const parentView = (p: Parent) => ({
  id: p.id,
  fullName: p.fullName,
  phone: p.phone,
  email: p.email,
  provinceCode: p.provinceCode,
  /** Staff / Admin verify a Parent who signed up on their own (docs/hoc-sinh-phu-huynh.md Q1a). */
  verification: p.verification,
  rejectionReason: p.rejectionReason,
});

/** A guardian code made by a Parent (the primary one, Q4) rather than by the Student. */
const invitedByParent = (link: LinkWithStudent) =>
  link.direction === 'STUDENT_INVITES_GUARDIAN' && link.createdBy !== link.student.userId;

/** The kind of code each kind of account enters; none for other roles. */
const codeFor = (actor: AuthUser): FamilyLink['direction'] | undefined =>
  actor.role === 'STUDENT'
    ? 'PARENT_INVITES_CHILD'
    : actor.role === 'PARENT'
      ? 'STUDENT_INVITES_GUARDIAN'
      : undefined;

/**
 * Family accounts (docs/08 §3.1): a Parent's own contact, the children they add, and family link
 * codes in both directions. A code is the only way an account joins a family on its own: never
 * an e-mail match (ADR-0004).
 */
@Injectable()
export class FamilyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly students: StudentsService,
    private readonly identity: IdentityClient,
  ) {
    // The development key is in this public repo: with it, a database dump would give away
    // live codes (10^6 HMACs). Refuse to start rather than run with it in production.
    if (process.env.NODE_ENV === 'production' && !process.env.FAMILY_CODE_SECRET) {
      throw new Error('FAMILY_CODE_SECRET must be set in production');
    }
  }

  // ------------------------------------------------------------ the Parent's own record

  /** The Parent record of this account: the oldest one when Tutors entered them twice. */
  private ownParent(db: Tx | PrismaService, userId: string) {
    return db.parent.findFirst({ where: { userId }, orderBy: { createdAt: 'asc' } });
  }

  /** GET /parents/me. 404 until the Parent fills it in. */
  async parentProfile(actor: AuthUser) {
    const parent = await this.ownParent(this.prisma, actor.id);
    if (!parent) {
      throw new NotFoundException({
        message: 'no Parent profile yet',
        code: FamilyError.PARENT_PROFILE_REQUIRED,
      });
    }
    return parentView(parent);
  }

  /**
   * PUT /parents/me: the signed-in Parent's name and phone (the Payer contact Billing uses for
   * their children, BR-ST-05). The e-mail is the account's own, when Identity can tell.
   */
  async saveParentProfile(actor: AuthUser, body: ParentProfile) {
    const email = await this.identity
      .user(actor.id)
      .then((u) => u.email)
      .catch(() => undefined);
    return this.prisma.$transaction(async (tx) => {
      const current = await this.ownParent(tx, actor.id);
      if (!current) {
        const created = await tx.parent.create({
          data: { ...body, email, userId: actor.id, createdBy: actor.id },
        });
        await recordChange(tx, {
          action: 'parent.create',
          entityType: 'Parent',
          entityId: created.id,
          after: created,
        });
        await this.students.publishContact(tx, created, 'PARENT');
        return parentView(created);
      }
      const updated = await tx.parent.update({
        where: { id: current.id },
        data: {
          ...body,
          ...(email && !current.email && { email }),
          // A rejected Parent who corrects their details goes back to the centre's queue.
          ...(current.verification === 'REJECTED' && {
            verification: 'PENDING',
            rejectionReason: null,
          }),
        },
      });
      await recordChange(tx, {
        action: 'parent.update',
        entityType: 'Parent',
        entityId: current.id,
        before: current,
        after: updated,
      });
      await this.students.publishForParent(tx, current.id);
      await this.students.publishContact(tx, updated, 'PARENT');
      return parentView(updated);
    });
  }

  /**
   * POST /parents/me/children: a Parent adds their child's profile and becomes its primary Parent
   * (and Payer). The child has no account yet: the Parent may act for them ("Xem như con") and
   * later invite them with a family link code.
   */
  async addChild(actor: AuthUser, body: SelfProfile) {
    const parent = await this.ownParent(this.prisma, actor.id);
    if (!parent) throw parentProfileRequired();
    const child = await this.prisma.$transaction(async (tx) => {
      const created = await tx.student.create({
        data: {
          fullName: body.fullName,
          dob: new Date(`${body.dob}T00:00:00Z`),
          school: body.school,
          grade: body.grade,
          payer: 'PRIMARY_PARENT',
        },
      });
      await assignStudentCode(tx, created.id);
      await tx.studentParent.create({
        data: { studentId: created.id, parentId: parent.id, isPrimary: true },
      });
      const full = await tx.student.findUniqueOrThrow({
        where: { id: created.id },
        include: WITH_PARENTS,
      });
      await this.students.publish(tx, 'StudentCreated', full);
      await recordChange(tx, {
        action: 'student.create',
        entityType: 'Student',
        entityId: full.id,
        after: full,
        personal: STUDENT_PERSONAL,
      });
      return full;
    });
    return viewFor(child, 'primary-parent');
  }

  // ------------------------------------------------------------ family link codes

  /**
   * POST /family/codes: a Parent invites a child (who has no account yet) to their profile, or a
   * Student invites a guardian. A new code revokes the older live one of the same Student and
   * direction. The code is returned once and, with `email`, sent by e-mail through Identity.
   */
  async createCode(
    actor: AuthUser,
    body: { studentId: string; email?: string; direction?: FamilyLink['direction'] },
  ) {
    const { student, relation } = await this.students.visible(actor, body.studentId);
    let direction: FamilyLink['direction'];
    let inviterName: string;
    if (
      actor.role === 'PARENT' &&
      body.direction === 'STUDENT_INVITES_GUARDIAN' &&
      relation === 'primary-parent'
    ) {
      // The primary Parent invites a second Parent (docs/hoc-sinh-phu-huynh.md G4, Q4): whoever
      // enters it always joins as a secondary Parent.
      direction = 'STUDENT_INVITES_GUARDIAN';
      inviterName =
        student.parents.find((p) => p.parent.userId === actor.id)?.parent.fullName ?? 'Phụ huynh';
    } else if (actor.role === 'PARENT' && body.direction === 'STUDENT_INVITES_GUARDIAN') {
      throw new ForbiddenException({
        message: 'only the primary Parent invites another Parent',
        code: 'PRIMARY_PARENT_ONLY',
      });
    } else if (actor.role === 'PARENT' && relation !== 'staff' && relation !== 'self') {
      if (student.userId) {
        throw new ConflictException({
          message: 'this child already signs in with their own account',
          code: FamilyError.CHILD_HAS_ACCOUNT,
        });
      }
      direction = 'PARENT_INVITES_CHILD';
      inviterName =
        student.parents.find((p) => p.parent.userId === actor.id)?.parent.fullName ?? 'Phụ huynh';
    } else if (actor.role === 'STUDENT' && relation === 'self') {
      direction = 'STUDENT_INVITES_GUARDIAN';
      inviterName = student.fullName;
    } else {
      throw new NotFoundException('student not found');
    }

    const { link, code } = await this.prisma.$transaction(async (tx) => {
      // Serialises code creation per Student: two requests at once would otherwise each miss the
      // other's uncommitted code and both stay live.
      await tx.$queryRawUnsafe(
        'SELECT id FROM students WHERE id = $1::uuid FOR UPDATE',
        student.id,
      );
      const now = new Date();
      const revoked = await tx.familyLink.updateMany({
        where: {
          studentId: student.id,
          direction,
          usedAt: null,
          revokedAt: null,
          lockedAt: null,
          expiresAt: { gt: now },
        },
        data: { revokedAt: now },
      });
      // Two live codes never share a hash, so a code entered on its own finds one link only.
      let code = newFamilyCode();
      for (let i = 0; i < 20 && (await this.liveByHash(tx, hashFamilyCode(code), now)); i++) {
        code = newFamilyCode();
      }
      const link = await tx.familyLink.create({
        data: {
          studentId: student.id,
          direction,
          codeHash: hashFamilyCode(code),
          createdBy: actor.id,
          sentTo: body.email,
          expiresAt: new Date(now.getTime() + FAMILY_CODE_TTL_MS),
        },
      });
      await recordChange(tx, {
        action: 'family-link.create',
        entityType: 'FamilyLink',
        entityId: link.id,
        after: {
          studentId: link.studentId,
          direction,
          expiresAt: link.expiresAt,
          sentTo: link.sentTo,
          revokedOlder: revoked.count,
        },
        personal: ['sentTo'],
      });
      return { link, code };
    });

    const emailSent = body.email
      ? await this.identity.sendFamilyInvitation({
          to: body.email,
          direction,
          inviterName,
          studentName: student.fullName,
          linkId: link.id,
          code,
          expiresAt: link.expiresAt.toISOString(),
        })
      : undefined;
    return {
      linkId: link.id,
      direction,
      code,
      expiresAt: link.expiresAt.toISOString(),
      ...(emailSent !== undefined && { emailSent }),
    };
  }

  /** POST /family/codes/inspect: whose code this is, before confirming. Wrong codes count. */
  async inspect(actor: AuthUser, body: { code: string; linkId?: string }) {
    const link = await this.resolve(actor, body.code, body.linkId);
    return {
      linkId: link.id,
      direction: link.direction,
      studentName: link.student.fullName,
      inviterName:
        link.direction === 'STUDENT_INVITES_GUARDIAN' && link.createdBy === link.student.userId
          ? link.student.fullName
          : (link.student.parents.find((p) => p.parent.userId === link.createdBy)?.parent
              .fullName ?? 'Phụ huynh'),
      /** A Parent's invitation always makes a secondary Parent (Q4). */
      asSecondary: invitedByParent(link),
      expiresAt: link.expiresAt.toISOString(),
    };
  }

  /**
   * POST /family/codes/accept. A Student takes the profile their Parent made (it becomes their
   * own record, history kept); a Parent confirms a Student's invitation and becomes their Parent,
   * primary when the Student has none yet (and so the Payer of a minor, BR-ST-05).
   */
  async accept(actor: AuthUser, body: { code: string; linkId?: string }) {
    if (actor.role === 'STUDENT') return this.childJoins(actor, body);
    if (actor.role === 'PARENT') return this.guardianConfirms(actor, body);
    throw new NotFoundException('family link codes are for Students and Parents');
  }

  private async childJoins(actor: AuthUser, body: { code: string; linkId?: string }) {
    // Checked before the code, so a refused account never uses up the code's tries.
    if (await this.prisma.student.findFirst({ where: { userId: actor.id } })) {
      throw new ConflictException({
        message:
          'this account already has a Student profile: give your Parent your own code instead',
        code: FamilyError.ALREADY_HAS_PROFILE,
      });
    }
    const link = await this.resolve(actor, body.code, body.linkId);
    if (link.student.userId) {
      throw new ConflictException({
        message: 'this profile already belongs to another account',
        code: FamilyError.CHILD_HAS_ACCOUNT,
      });
    }
    const email = await this.identity
      .user(actor.id)
      .then((u) => u.email)
      .catch(() => null);
    const student = await this.prisma.$transaction(async (tx) => {
      await this.claim(tx, link, actor);
      await tx.student.update({
        where: { id: link.studentId },
        data: { userId: actor.id, email: link.student.email ?? email },
      });
      const full = await tx.student.findUniqueOrThrow({
        where: { id: link.studentId },
        include: WITH_PARENTS,
      });
      await this.students.publish(tx, 'StudentUpdated', full);
      await recordChange(tx, {
        action: 'student.link-account',
        entityType: 'Student',
        entityId: full.id,
        before: { userId: link.student.userId },
        after: { userId: actor.id },
      });
      return full;
    });
    return viewFor(student, 'self');
  }

  private async guardianConfirms(actor: AuthUser, body: { code: string; linkId?: string }) {
    const parent = await this.ownParent(this.prisma, actor.id);
    if (!parent) throw parentProfileRequired();
    const link = await this.resolve(actor, body.code, body.linkId);
    if (link.student.parents.some((p) => p.parent.userId === actor.id)) {
      throw new ConflictException({
        message: 'you are already a Parent of this Student',
        code: FamilyError.ALREADY_LINKED,
      });
    }
    // A second Parent invited by the primary one never takes over as primary (Q4).
    const isPrimary = !primaryOf(link.student) && !invitedByParent(link);
    const student = await this.prisma.$transaction(async (tx) => {
      await this.claim(tx, link, actor);
      await tx.studentParent.create({
        data: { studentId: link.studentId, parentId: parent.id, isPrimary },
      });
      const full = await tx.student.findUniqueOrThrow({
        where: { id: link.studentId },
        include: WITH_PARENTS,
      });
      await this.students.publish(tx, 'StudentUpdated', full);
      await recordChange(tx, {
        action: 'student.add-parent',
        entityType: 'Student',
        entityId: full.id,
        before: { parentLinks: links(link.student) },
        after: { parentLinks: links(full) },
      });
      return full;
    });
    return viewFor(student, isPrimary ? 'primary-parent' : 'secondary-parent');
  }

  // ------------------------------------------------------------ helpers

  private liveByHash(
    tx: Tx | PrismaService,
    codeHash: string,
    now: Date,
    direction?: FamilyLink['direction'],
  ) {
    return tx.familyLink.findFirst({
      where: {
        codeHash,
        ...(direction && { direction }),
        usedAt: null,
        revokedAt: null,
        lockedAt: null,
        expiresAt: { gt: now },
      },
      include: { student: { include: WITH_PARENTS } },
    });
  }

  /**
   * The live link this code opens, for this kind of account, or an error. With `linkId` (the
   * e-mailed link), a wrong code counts against that link and the 5th locks it. Without one there
   * is no single code to lock, so wrong codes count against the user instead (5 an hour), and a
   * code meant for the other kind of account counts as wrong too: it never tells a prober that a
   * code is live.
   */
  private async resolve(actor: AuthUser, code: string, linkId?: string): Promise<LinkWithStudent> {
    const now = new Date();
    let link: LinkWithStudent;
    if (linkId) {
      const found = await this.prisma.familyLink.findUnique({
        where: { id: linkId },
        include: { student: { include: WITH_PARENTS } },
      });
      if (!found || found.student.anonymisedAt) throw invalid(0);
      if (found.lockedAt) throw locked();
      if (found.usedAt || found.revokedAt || found.expiresAt <= now) throw gone();
      if (!familyCodeMatches(code, found.codeHash)) await this.wrongTry(found);
      link = found;
    } else {
      type Outcome = { blocked: true } | { link: LinkWithStudent } | { attemptsLeft: number };
      const outcome = await this.prisma.$transaction(async (tx): Promise<Outcome> => {
        // One evaluation at a time per user, so counting, looking up and recording a failure is
        // atomic: a burst of requests cannot all read "fewer than 5" and get past the limit.
        await tx.$executeRawUnsafe(
          'SELECT pg_advisory_xact_lock(hashtext($1))',
          `family-code:${actor.id}`,
        );
        const failures = await tx.familyCodeFailure.count({
          where: {
            userId: actor.id,
            at: { gte: new Date(now.getTime() - FAMILY_CODE_FAILURE_WINDOW_MS) },
          },
        });
        if (failures >= FAMILY_CODE_MAX_TRIES) return { blocked: true };
        const direction = codeFor(actor);
        const found = direction
          ? await this.liveByHash(tx, hashFamilyCode(code), now, direction)
          : null;
        if (found && !found.student.anonymisedAt) return { link: found as LinkWithStudent };
        // Recorded in this transaction and returned, not thrown, so it is committed.
        await tx.familyCodeFailure.create({ data: { userId: actor.id } });
        return { attemptsLeft: FAMILY_CODE_MAX_TRIES - failures - 1 };
      });
      if ('blocked' in outcome) {
        throw new HttpException(
          {
            message:
              'too many wrong family link codes: try again in an hour, or open the e-mailed link',
            code: FamilyError.TOO_MANY_TRIES,
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      if (!('link' in outcome)) throw invalid(outcome.attemptsLeft);
      link = outcome.link;
    }
    // Only reachable with `linkId`, where the code itself was right.
    if (link.direction !== codeFor(actor)) {
      throw new UnprocessableEntityException({
        message:
          link.direction === 'PARENT_INVITES_CHILD'
            ? 'this code is for the child to enter, with a Student account'
            : 'this code is for a Parent to enter, with a Parent account',
        code: FamilyError.CODE_WRONG_ROLE,
      });
    }
    return link;
  }

  /** Counts a wrong code against the link; the 5th locks it (Change record). Always throws. */
  private async wrongTry(link: FamilyLink): Promise<never> {
    const rows = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.$queryRawUnsafe<{ failed_attempts: number; locked: boolean }[]>(
        `UPDATE family_links
            SET failed_attempts = failed_attempts + 1,
                locked_at = CASE WHEN failed_attempts + 1 >= $2 THEN now() ELSE locked_at END
          WHERE id = $1::uuid AND locked_at IS NULL
          RETURNING failed_attempts, locked_at IS NOT NULL AS locked`,
        link.id,
        FAMILY_CODE_MAX_TRIES,
      );
      if (updated[0]?.locked) {
        await recordChange(tx, {
          action: 'family-link.lock',
          entityType: 'FamilyLink',
          entityId: link.id,
          before: { lockedAt: null },
          after: { lockedAt: new Date(), failedAttempts: updated[0].failed_attempts },
        });
      }
      return updated;
    });
    const row = rows[0];
    if (!row || row.locked) throw locked();
    throw invalid(FAMILY_CODE_MAX_TRIES - row.failed_attempts);
  }

  /** Uses the link once: two people entering the same code at once cannot both succeed. */
  private async claim(tx: Tx, link: FamilyLink, actor: AuthUser): Promise<void> {
    const usedAt = new Date();
    const claimed = await tx.familyLink.updateMany({
      where: {
        id: link.id,
        usedAt: null,
        revokedAt: null,
        lockedAt: null,
        expiresAt: { gt: usedAt },
      },
      data: { usedAt, usedBy: actor.id },
    });
    if (claimed.count === 0) throw gone();
    await recordChange(tx, {
      action: 'family-link.accept',
      entityType: 'FamilyLink',
      entityId: link.id,
      before: { usedAt: null },
      after: { usedAt, usedBy: actor.id },
    });
  }
}
