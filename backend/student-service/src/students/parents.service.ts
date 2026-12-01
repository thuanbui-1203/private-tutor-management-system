import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { recordChange, type AuthUser } from '@tms/common';
import { isCentreRole } from '@tms/contracts';
import type { z } from 'zod';
import { PrismaService } from '../prisma/prisma.service';
import type { NewParent, UpdateParent } from './schemas';
import { NOT_YOURS_TO_CHANGE, parentsKnownTo, StudentsService, viewFor } from './students.service';

@Injectable()
export class ParentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly students: StudentsService,
  ) {}

  create(actor: AuthUser, body: z.infer<typeof NewParent>) {
    return this.prisma.$transaction(async (tx) => {
      const created = await tx.parent.create({ data: { ...body, createdBy: actor.id } });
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
