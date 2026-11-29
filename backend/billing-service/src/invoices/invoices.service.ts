import { Injectable, NotFoundException } from '@nestjs/common';
import type { AuthUser } from '@tms/common';
import { InvoiceKind, InvoiceStatus, Period } from '@tms/contracts';
import { z } from 'zod';
import { PrismaService } from '../prisma/prisma.service';
import { InvoiceAccess, invoicesOfTutor } from './invoice-access';
import { invoiceView, invoiceViewFor } from './views';

export const InvoiceQuery = z.object({
  period: Period.optional(),
  status: InvoiceStatus.optional(),
  kind: InvoiceKind.optional(),
  studentId: z.uuid().optional(),
});
export type InvoiceQuery = z.infer<typeof InvoiceQuery>;

/** Reading Invoices (Tutor / Admin / Payer only). */
@Injectable()
export class InvoicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: InvoiceAccess,
  ) {}

  /** GET /billing/invoices: a Tutor sees Invoices with a line of their Classes; Admin, Staff all. */
  async list(actor: AuthUser, q: InvoiceQuery) {
    const rows = await this.prisma.invoice.findMany({
      where: {
        ...(actor.role === 'TUTOR' && invoicesOfTutor(actor.id)),
        ...(q.period && { period: q.period }),
        ...(q.status && { status: q.status }),
        ...(q.kind && { kind: q.kind }),
        ...(q.studentId && { studentId: q.studentId }),
      },
      orderBy: [{ period: 'desc' }, { createdAt: 'desc' }],
      take: 500,
      include: { items: true },
    });
    return rows.map((r) => invoiceViewFor(actor, r, false));
  }

  /**
   * GET /billing/invoices/dashboard (Admin, Staff; docs/08 P7): overdue Invoices (how many, what
   * is still owed on them, the oldest five) and how many issued ones are still waiting for money.
   */
  async dashboard() {
    const [owed] = await this.prisma.$queryRaw<{ overdue: number; owed: bigint }[]>`
      SELECT count(*)::int AS overdue,
             coalesce(sum(i.total - coalesce(p.paid, 0)), 0)::bigint AS owed
        FROM invoices i
        LEFT JOIN (SELECT invoice_id,
                          sum(CASE WHEN kind = 'PAYMENT' THEN amount ELSE -amount END) AS paid
                     FROM payments GROUP BY invoice_id) p ON p.invoice_id = i.id
       WHERE i.status = 'OVERDUE'`;
    const [awaitingPayment, oldest] = await Promise.all([
      this.prisma.invoice.count({ where: { status: { in: ['ISSUED', 'PARTIALLY_PAID'] } } }),
      this.prisma.invoice.findMany({
        where: { status: 'OVERDUE' },
        orderBy: [{ dueDate: 'asc' }, { createdAt: 'asc' }],
        take: 5,
        include: { payments: true },
      }),
    ]);
    return {
      overdue: owed.overdue,
      overdueOwed: Number(owed.owed),
      awaitingPayment,
      oldestOverdue: oldest.map((i) => {
        const v = invoiceView(i);
        return {
          id: v.id,
          studentName: v.studentName,
          period: v.period,
          total: v.total,
          outstanding: v.outstanding,
          dueDate: v.dueDate,
        };
      }),
    };
  }

  /** GET /billing/invoices/{id}: with its lines; 404 for anyone but Tutor, Admin and the Payer. */
  async get(actor: AuthUser, id: string) {
    const invoice = await this.prisma.invoice.findUnique({
      where: { id },
      include: {
        items: { orderBy: { createdAt: 'asc' } },
        payments: { orderBy: { createdAt: 'asc' } },
      },
    });
    await this.access.check(actor, invoice);
    return invoiceViewFor(actor, invoice!);
  }

  /**
   * GET /billing/students/{id}/invoices: one Student's issued Invoices (both kinds, paid or
   * not; drafts are not bills yet), for Admin, Staff, a Tutor who teaches them and their Payer.
   */
  async ofStudent(actor: AuthUser, studentId: string) {
    const student = await this.prisma.studentSnapshot.findUnique({ where: { studentId } });
    if (!student || !(await this.access.allowed(actor, studentId))) {
      throw new NotFoundException('student not found');
    }
    const rows = await this.prisma.invoice.findMany({
      where: {
        studentId,
        status: { not: 'DRAFT' },
        // A Tutor: only the Invoices with lines of their Classes, the ones they can open.
        ...(actor.role === 'TUTOR' && invoicesOfTutor(actor.id)),
      },
      orderBy: [{ period: 'desc' }, { createdAt: 'desc' }],
      include: { items: true },
    });
    return rows.map((r) => invoiceViewFor(actor, r, false));
  }

  async enrollmentInvoice(actor: AuthUser, enrollmentId: string) {
    const invoice = await this.prisma.invoice.findFirst({
      where: { enrollmentId, kind: 'ENROLLMENT', status: { not: 'VOID' } },
      include: {
        items: { orderBy: { createdAt: 'asc' } },
        payments: { orderBy: { createdAt: 'asc' } },
      },
    });
    await this.access.check(actor, invoice);
    return invoiceViewFor(actor, invoice!);
  }
}
