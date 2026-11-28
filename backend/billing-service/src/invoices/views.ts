import type { Invoice, InvoiceItem, Payment } from '../generated/prisma/client';
import { dateOnly } from './ledger.service';

/** The public shape of an Invoice (dates as YYYY-MM-DD, instants as ISO). */
export function invoiceView(invoice: Invoice & { items?: InvoiceItem[]; payments?: Payment[] }) {
  const paid = invoice.payments?.reduce(
    (sum, p) => sum + (p.kind === 'PAYMENT' ? p.amount : -p.amount),
    0,
  );
  return {
    id: invoice.id,
    kind: invoice.kind,
    studentId: invoice.studentId,
    enrollmentId: invoice.enrollmentId,
    studentName: invoice.studentName,
    payerContact: invoice.payerContact,
    period: invoice.period,
    total: invoice.total,
    status: invoice.status,
    issuedAt: invoice.issuedAt?.toISOString() ?? null,
    dueDate: invoice.dueDate ? dateOnly(invoice.dueDate) : null,
    replacesInvoiceId: invoice.replacesInvoiceId,
    ...(invoice.payments && {
      paid,
      outstanding:
        invoice.status === 'DRAFT' || invoice.status === 'VOID' ? 0 : invoice.total - paid!,
      payments: invoice.payments.map((p) => ({
        id: p.id,
        kind: p.kind,
        reversesPaymentId: p.reversesPaymentId,
        amount: p.amount,
        method: p.method,
        paidAt: p.paidAt.toISOString(),
        note: p.note,
      })),
    }),
    ...(invoice.items && {
      items: invoice.items.map((i) => ({
        id: i.id,
        type: i.type,
        classId: i.classId,
        sessionId: i.sessionId,
        enrollmentId: i.enrollmentId,
        adjustsItemId: i.adjustsItemId,
        servicePeriod: i.servicePeriod,
        attendanceStatus: i.attendanceStatus,
        description: i.description,
        amount: i.amount,
      })),
    }),
  };
}

type WithLines = Invoice & { items: InvoiceItem[]; payments?: Payment[] };

/** Does this Invoice carry lines of another Tutor's Classes than `tutorId` (docs/08 C9)? */
export const sharedWithOthers = (items: Pick<InvoiceItem, 'tutorId'>[], tutorId: string) =>
  items.some((i) => i.tutorId !== null && i.tutorId !== tutorId);

/**
 * An Invoice as `actor` may see it. A Student may learn from several Tutors (docs/08 C9), so one
 * Invoice can carry the lines of several Tutors' Classes. A Tutor never sees another Tutor's
 * fees (C10): on such a shared Invoice they get only their own lines, a `total` of those lines,
 * no Payments (they pay the whole Invoice), and `shared: true`. Staff manage shared Invoices.
 * `withLines: false` is the list shape (no lines, no Payments).
 */
export function invoiceViewFor(
  actor: { id: string; role: string },
  invoice: WithLines,
  withLines = true,
) {
  if (actor.role !== 'TUTOR' || !sharedWithOthers(invoice.items, actor.id)) {
    return invoiceView(withLines ? invoice : { ...invoice, items: undefined, payments: undefined });
  }
  const own = invoice.items.filter((i) => i.tutorId === actor.id);
  return {
    ...invoiceView({ ...invoice, items: withLines ? own : undefined, payments: undefined }),
    total: own.reduce((sum, i) => sum + i.amount, 0),
    shared: true as const,
  };
}
