import { Injectable } from '@nestjs/common';
import { currentPeriod } from '@tms/common';
import { PrismaService } from '../prisma/prisma.service';
import { WorkService } from './work.service';

/** One Class's line of the payroll page (docs/11 §3). */
export interface ClassPayRow {
  classId: string;
  tutorId: string | null;
  /** TRIAL: its pay is "Phí học thử" (rank × hours, the family pays nothing). */
  kind: 'REGULAR' | 'TRIAL';
  /** The Tutor's rank that month (C, TC, TT). */
  rank: string | null;
  /** Taught Sessions someone came to, and their scheduled minutes. */
  sessions: number;
  minutes: number;
  /** The hourly rates of those Sessions (one, unless it changed within the month). */
  rates: number[];
  /** OVERRIDE when the Admin gave the Class its own rate, else RANK. */
  rateSource: 'RANK' | 'OVERRIDE' | null;
  /** Sum of the work and adjustments of the month; `unpriced` items are not in it yet. */
  pay: number;
  unpriced: number;
  /** Fees of the month's invoices for this Class (issued, not void) and what was received. */
  revenueIssued: number;
  revenueReceived: number;
  /** revenueReceived − pay. */
  centreShare: number;
}

/** The payroll page per Class (docs/11 §3): what each Class cost and brought in a month. */
@Injectable()
export class PayrollReportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly work: WorkService,
  ) {}

  async byClass(period: string) {
    // Fines (docs/11 §5) are the Tutor's, not a Class's cost: shown apart, in the totals.
    const all = await this.prisma.workItem.findMany({ where: { period } });
    const items = all.filter((i) => i.kind !== 'PENALTY');
    const penalties = all
      .filter((i) => i.kind === 'PENALTY')
      .reduce((n, i) => n + (i.amount ?? 0), 0);
    // Fees of the month per Class: the lines of invoices issued to the family (not DRAFT, not
    // VOID), and the part of each line paid, in proportion to what its invoice received.
    const revenue = await this.prisma.$queryRawUnsafe<
      { class_id: string; issued: bigint; received: number }[]
    >(
      `WITH paid AS (
         SELECT invoice_id,
                SUM(CASE WHEN kind = 'PAYMENT' THEN amount ELSE -amount END) AS paid
           FROM payments GROUP BY invoice_id
       )
       SELECT ii.class_id,
              SUM(ii.amount)::bigint AS issued,
              ROUND(SUM(CASE WHEN i.total > 0
                THEN ii.amount * LEAST(1, GREATEST(0, COALESCE(p.paid, 0))::numeric / i.total)
                ELSE 0 END))::float8 AS received
         FROM invoice_items ii
         JOIN invoices i ON i.id = ii.invoice_id
         LEFT JOIN paid p ON p.invoice_id = ii.invoice_id
        WHERE ii.service_period = $1 AND NOT ii.superseded AND ii.class_id IS NOT NULL
          AND i.status IN ('ISSUED', 'PARTIALLY_PAID', 'PAID', 'OVERDUE')
        GROUP BY ii.class_id`,
      period,
    );
    const classIds = [
      ...new Set([...items.map((i) => i.classId), ...revenue.map((r) => r.class_id)]),
    ];
    const policies = await this.prisma.feePolicy.findMany({
      where: { classId: { in: classIds } },
      orderBy: { effectiveFrom: 'desc' },
    });
    const rows: ClassPayRow[] = [];
    for (const classId of classIds) {
      const mine = items.filter((i) => i.classId === classId);
      const taught = mine.filter((i) => i.kind === 'WORK' && i.attended);
      const policy = policies.find((p) => p.classId === classId);
      const tutorId = mine[0]?.tutorId ?? policy?.tutorId ?? null;
      const money = revenue.find((r) => r.class_id === classId);
      const pay = mine.reduce((n, i) => n + (i.amount ?? 0), 0);
      const received = Number(money?.received ?? 0);
      const sources = new Set(taught.flatMap((i) => (i.rateSource ? [i.rateSource] : [])));
      rows.push({
        classId,
        tutorId,
        kind: policies.some((p) => p.classId === classId && p.kind === 'TRIAL')
          ? 'TRIAL'
          : 'REGULAR',
        rank: tutorId ? await this.work.rankIn(this.prisma, tutorId, period) : null,
        sessions: taught.length,
        minutes: taught.reduce((n, i) => n + (i.minutes ?? 0), 0),
        rates: [...new Set(taught.flatMap((i) => (i.hourly && i.rate !== null ? [i.rate] : [])))],
        rateSource: sources.has('OVERRIDE') ? 'OVERRIDE' : sources.has('RANK') ? 'RANK' : null,
        pay,
        unpriced: mine.filter((i) => i.amount === null).length,
        revenueIssued: Number(money?.issued ?? 0),
        revenueReceived: received,
        centreShare: received - pay,
      });
    }
    rows.sort((a, b) => a.kind.localeCompare(b.kind) || b.pay - a.pay);
    const total = (k: 'pay' | 'revenueIssued' | 'revenueReceived' | 'centreShare') =>
      rows.reduce((n, r) => n + r[k], 0);
    return {
      period,
      rows,
      totals: {
        pay: total('pay'),
        revenueIssued: total('revenueIssued'),
        revenueReceived: total('revenueReceived'),
        centreShare: total('centreShare'),
        /** Fines taken from the Tutors' pay this month, negative. */
        penalties,
      },
    };
  }

  /** The rate of each rank this month, VND per hour. */
  async rankRates(now = new Date()) {
    const period = currentPeriod(now);
    const rows = await this.prisma.rankRate.findMany({
      where: { effectiveFrom: { lte: period } },
      orderBy: { effectiveFrom: 'desc' },
    });
    const out: Record<string, number> = {};
    for (const r of rows) out[r.rank] ??= r.amount;
    return out;
  }
}
