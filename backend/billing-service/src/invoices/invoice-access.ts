import {
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { AuthUser } from '@tms/common';
import { isCentreRole } from '@tms/contracts';
import type { Invoice } from '../generated/prisma/client';
import { StudentClient } from './student.client';

/**
 * Who may see an Invoice: the centre (Admin, Staff), the Payer (the primary Parent of a Student
 * paid for by their Parent, or the adult Student who pays for themselves, BR-ST-05), and a Student
 * under 18 for their own Invoices, read only (docs/10): they see what is owed and the VietQR, but
 * every money action stays with the centre and every e-mail with the Payer. Tuition is
 * the centre's (docs/08 C10, P8): a Tutor sees no Invoice, Payment or balance; the controllers
 * refuse them (403) and this check would 404 them. Anyone else, a secondary Parent included,
 * gets 404: the Invoice's existence is not revealed.
 */
@Injectable()
export class InvoiceAccess {
  constructor(private readonly students: StudentClient) {}

  async check(actor: AuthUser, invoice: Invoice | null): Promise<Invoice> {
    if (invoice && (await this.allowed(actor, invoice.studentId))) return invoice;
    throw new NotFoundException('invoice not found');
  }

  /** May `actor` see the money of this Student (all their Invoices, the balance)? */
  async allowed(actor: AuthUser, studentId: string): Promise<boolean> {
    if (isCentreRole(actor.role)) return true;
    const a = await this.relation(actor, studentId);
    // docs/10: a minor Student reads their own Invoices; the primary Parent stays the Payer.
    return !!a && (a.isPayer || (a.relation === 'self' && a.minor));
  }

  /** The centre or the Payer: who may act on an Invoice for the family (e-mail it, docs/10). */
  async mayActFor(actor: AuthUser, studentId: string): Promise<boolean> {
    if (isCentreRole(actor.role)) return true;
    return (await this.relation(actor, studentId))?.isPayer ?? false;
  }

  /** 404 unless the centre or the Payer; a reader who is not the Payer gets 403. */
  async checkActor(actor: AuthUser, invoice: Invoice | null): Promise<Invoice> {
    const found = await this.check(actor, invoice);
    if (!(await this.mayActFor(actor, found.studentId))) {
      throw new ForbiddenException({
        message: "only the Payer (or the centre) may do this with the Student's Invoice",
        code: 'PAYER_ONLY',
      });
    }
    return found;
  }

  private async relation(actor: AuthUser, studentId: string) {
    if (actor.role !== 'PARENT' && actor.role !== 'STUDENT') return null;
    try {
      return await this.students.access(studentId, actor.id);
    } catch {
      throw new ServiceUnavailableException('student service unavailable; try again shortly');
    }
  }
}
