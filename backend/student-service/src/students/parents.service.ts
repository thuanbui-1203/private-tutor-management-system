import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { recordChange, type AuthUser } from '@tms/common';
import { isCentreRole } from '@tms/contracts';
import type { z } from 'zod';
import { PrismaService } from '../prisma/prisma.service';
import type { Prisma } from '../generated/prisma/client';
import type { NewParent, ParentReview, ParentVerificationQuery, UpdateParent } from './schemas';
import { codeOfStudent } from './student-code';
import { NOT_YOURS_TO_CHANGE, parentsKnownTo, StudentsService, viewFor } from './students.service';

@Injectable()
export class ParentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly students: StudentsService,
  ) {}

  create(actor: AuthUser, body: z.infer<typeof NewParent>) {
    return this.prisma.$transaction(async (tx) => {
      // Entered by the centre: nothing to verify (docs/hoc-sinh-phu-huynh.md G1).
      const created = await tx.parent.create({
        data: {
          ...body,
          createdBy: actor.id,
          verification: 'VERIFIED',
          reviewedBy: actor.id,
          reviewedAt: new Date(),
        },
      });
      await recordChange(tx, {
        action: 'parent.create',
        entityType: 'Parent',
        entityId: created.id,
        after: created,
      });
      return created;
    });
  }

  /** Changing a primary Parent's contact changes the Payer contact Billing keeps (StudentUpdated). */
  async update(actor: AuthUser, id: string, body: z.infer<typeof UpdateParent>) {
    const parent = await this.prisma.parent.findFirst({
      where: { id, ...(!isCentreRole(actor.role) && parentsKnownTo(actor.id)) },
    });
    if (!parent) throw new NotFoundException('parent not found');
    if (!isCentreRole(actor.role)) await this.checkTutorMayChange(actor, parent.id);
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.parent.update({ where: { id }, data: body });
      await recordChange(tx, {
        action: 'parent.update',
        entityType: 'Parent',
        entityId: id,
        before: parent,
        after: updated,
      });
      await this.students.publishForParent(tx, id);
      await this.students.publishContact(tx, updated, 'PARENT');
      // The family's contact is the centre's, not the Tutor's (docs/11 S1): a Tutor who may change
      // it gets no read-back of it, so a no-op update cannot be used to read it.
      if (!isCentreRole(actor.role)) return { id: updated.id, fullName: updated.fullName };
      return updated;
    });
  }

  /**
   * A Parent's contact is the Payer contact of their children (StudentUpdated → Billing), so a
   * Tutor may change it only if they may change every Student this Parent belongs to
   * (StudentsService.tutorMayChange). Knowing the Parent (a Student they once taught) is not enough.
   */
  private async checkTutorMayChange(actor: AuthUser, parentId: string): Promise<void> {
    const links = await this.prisma.studentParent.findMany({
      where: { parentId },
      select: { studentId: true },
    });
    for (const { studentId } of links) {
      if (!(await this.students.tutorMayChange(actor.id, studentId))) {
        throw new ForbiddenException(NOT_YOURS_TO_CHANGE);
      }
    }
  }

  /**
   * GET /parents/verifications (Admin, Staff; "Duyệt phụ huynh", docs/hoc-sinh-phu-huynh.md Q1a):
   * Parents who signed up on their own, by verification status (PENDING first by default), with
   * the children they are linked to. Search by name, phone, e-mail or a child's code / name.
   */
  async verifications(query: ParentVerificationQuery) {
    const q = query.q?.trim();
    const digits = q?.replace(/\D/g, '') ?? '';
    const where: Prisma.ParentWhereInput = {
      userId: { not: null },
      verification: query.status,
      ...(q && {
        OR: [
          { fullName: { contains: q, mode: 'insensitive' } },
          { email: { contains: q, mode: 'insensitive' } },
          ...(digits.length >= 3 ? [{ phone: { contains: digits } }] : []),
          {
            students: {
              some: {
                student: {
                  OR: [
                    { fullName: { contains: q, mode: 'insensitive' } },
                    ...(/^(HS\.?)?\d{3,5}$/i.test(q) ? [{ codeNumber: { contains: digits } }] : []),
                  ],
                },
              },
            },
          },
        ],
      }),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.parent.findMany({
        where,
        include: { students: { include: { student: true } } },
        orderBy: { createdAt: 'asc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.parent.count({ where }),
    ]);
    return {
      items: rows.map((p) => ({
        id: p.id,
        userId: p.userId,
        fullName: p.fullName,
        phone: p.phone,
        email: p.email,
        provinceCode: p.provinceCode,
        verification: p.verification,
        rejectionReason: p.rejectionReason,
        reviewedAt: p.reviewedAt?.toISOString() ?? null,
        createdAt: p.createdAt.toISOString(),
        children: p.students
          .filter((l) => l.student.anonymisedAt === null)
          .map((l) => ({
            id: l.student.id,
            code: codeOfStudent(l.student),
            fullName: l.student.fullName,
            dob: l.student.dob.toISOString().slice(0, 10),
            isPrimary: l.isPrimary,
            hasAccount: l.student.userId !== null,
          })),
      })),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  /**
   * POST /parents/{id}/verify | /reject (Admin, Staff): the centre checked (e.g. called the phone
   * given) that this Parent really is the family's. Only a verified primary Parent's children may
   * join a paid Class (PARENT_NOT_VERIFIED). A rejected Parent sees the reason and may correct
   * their details, which sends them back to the queue.
   */
  async review(actor: AuthUser, id: string, body: ParentReview) {
    const parent = await this.prisma.parent.findUnique({ where: { id } });
    if (!parent) throw new NotFoundException('parent not found');
    const verification = body.decision === 'VERIFY' ? 'VERIFIED' : 'REJECTED';
    if (parent.verification === verification) {
      throw new ConflictException(`this Parent is already ${verification}`);
    }
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.parent.update({
        where: { id },
        data: {
          verification,
          reviewedBy: actor.id,
          reviewedAt: new Date(),
          rejectionReason: body.decision === 'REJECT' ? body.reason : null,
        },
      });
      await recordChange(tx, {
        action: verification === 'VERIFIED' ? 'parent.verify' : 'parent.reject',
        entityType: 'Parent',
        entityId: id,
        before: { verification: parent.verification },
        after: { verification, rejectionReason: updated.rejectionReason },
      });
      return {
        id: updated.id,
        verification: updated.verification,
        rejectionReason: updated.rejectionReason,
      };
    });
  }

  /** GET /parents/me/children: only this Parent's own children (BR-SC-10 spirit, BR-ST-06). */
  async myChildren(actor: AuthUser) {
    const links = await this.prisma.studentParent.findMany({
      where: { parent: { userId: actor.id }, student: { anonymisedAt: null } },
      include: {
        student: {
          include: { parents: { include: { parent: true }, orderBy: { isPrimary: 'desc' } } },
        },
      },
    });
    return links.map((l) =>
      viewFor(l.student, l.isPrimary ? 'primary-parent' : 'secondary-parent'),
    );
  }
}
