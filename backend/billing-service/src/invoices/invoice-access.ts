import {
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { AuthUser } from '@tms/common';
import { isCentreRole } from '@tms/contracts';
import type { Invoice, Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { StudentClient } from './student.client';

/** Invoices with at least one line of this Tutor's Classes (docs/08 P1). */
export const invoicesOfTutor = (tutorId: string): Prisma.InvoiceWhereInput => ({
  items: { some: { tutorId } },
});

/**
 * Who may see an Invoice: Admin, Staff, a Tutor with a line on it (a Student may learn from
 * several Tutors, docs/08 C9), and the Payer (the primary Parent of a Student paid for by their
 * Parent, or the adult Student who pays for themselves, BR-ST-05). Anyone else, a secondary
 * Parent included, gets 404: the Invoice's existence is not revealed.
 */
@Injectable()
export class InvoiceAccess {
  constructor(
    private readonly prisma: PrismaService,
    private readonly students: StudentClient,
  ) {}

  async check(actor: AuthUser, invoice: Invoice | null): Promise<Invoice> {
    if (invoice && (await this.mayRead(actor, invoice))) return invoice;
    throw new NotFoundException('invoice not found');
  }

  /**
   * For a change to the Invoice's money (record or reverse a Payment, void, VietQR): as `check`,
   * and a Tutor only on an Invoice whose lines are all their own Classes'. An Invoice shared with
   * another Tutor (docs/08 C9) is the centre's to manage (Staff, Admin): 403, since the Tutor
   * can see it.
   */
  async checkManage(actor: AuthUser, invoice: Invoice | null): Promise<Invoice> {
    const found = await this.check(actor, invoice);
    if (actor.role === 'TUTOR') {
      const others = await this.prisma.invoiceItem.count({
        // A carried balance has no Tutor (null) and does not make the Invoice shared.
        where: {
          invoiceId: found.id,
          AND: [{ tutorId: { not: null } }, { tutorId: { not: actor.id } }],
        },
      });
      if (others > 0) {
        throw new ForbiddenException(
          'this Invoice also bills another Tutor’s Classes: Staff or an Admin manage it',
        );
      }
    }
    return found;
  }

  private async mayRead(actor: AuthUser, invoice: Invoice): Promise<boolean> {
    if (isCentreRole(actor.role)) return true;
    if (actor.role === 'TUTOR') {
      const mine = await this.prisma.invoice.count({
        where: { id: invoice.id, ...invoicesOfTutor(actor.id) },
      });
      return mine > 0;
    }
    return this.isPayer(actor, invoice.studentId);
  }

  /**
   * May `actor` see the money of this Student (all their Invoices, the balance)? A Tutor: only a
   * Student they teach or taught, as student-service derives it from enrollments.
   */
  async allowed(actor: AuthUser, studentId: string): Promise<boolean> {
    if (isCentreRole(actor.role)) return true;
    if (actor.role === 'TUTOR') return (await this.relation(actor, studentId)) === 'tutor';
    return this.isPayer(actor, studentId);
  }

  private async isPayer(actor: AuthUser, studentId: string): Promise<boolean> {
    if (actor.role !== 'PARENT' && actor.role !== 'STUDENT') return false;
    return (await this.access(actor, studentId)).isPayer;
  }

  private async relation(actor: AuthUser, studentId: string) {
    return (await this.access(actor, studentId)).relation;
  }

  private async access(actor: AuthUser, studentId: string) {
    try {
      return await this.students.access(studentId, actor.id);
    } catch {
      throw new ServiceUnavailableException('student service unavailable; try again shortly');
    }
  }
}
