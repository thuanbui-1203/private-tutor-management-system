import { Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { AuthUser } from '@tms/common';
import { isCentreRole } from '@tms/contracts';
import type { Invoice } from '../generated/prisma/client';
import { StudentClient } from './student.client';

/**
 * Who may see an Invoice: the centre (Admin, Staff) and the Payer (the primary Parent of a Student
 * paid for by their Parent, or the adult Student who pays for themselves, BR-ST-05). Tuition is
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
    if (actor.role !== 'PARENT' && actor.role !== 'STUDENT') return false;
    try {
      return (await this.students.access(studentId, actor.id)).isPayer;
    } catch {
      throw new ServiceUnavailableException('student service unavailable; try again shortly');
    }
  }
}
