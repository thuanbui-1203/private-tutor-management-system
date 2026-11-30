import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  enqueueEvent,
  recordChange,
  todayInVietnam,
  type AuthUser,
  type SqlExecutor,
} from '@tms/common';
import { isCentreRole, type EventData } from '@tms/contracts';
import { z } from 'zod';
import { Prisma, type PriceListEntry } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';

type Tx = Prisma.TransactionClient;
const exec = (tx: Tx) => tx as unknown as SqlExecutor;

const Fields = {
  subject: z.string().trim().min(1).max(50),
  gradeFrom: z.number().int().min(1).max(12),
  gradeTo: z.number().int().min(1).max(12),
  mode: z.enum(['OFFLINE', 'ONLINE']),
  feeType: z.enum(['PER_SESSION', 'MONTHLY']),
  amount: z.number().int().min(1).max(1_000_000_000),
  effectiveFrom: z.iso.date(),
};

const gradesInOrder = (p: { gradeFrom?: number; gradeTo?: number }) =>
  p.gradeFrom === undefined || p.gradeTo === undefined || p.gradeFrom <= p.gradeTo;

/** POST /price-list (Admin). */
export const NewPrice = z
  .object(Fields)
  .refine(gradesInOrder, { message: 'gradeTo must not be below gradeFrom', path: ['gradeTo'] });
export type NewPrice = z.infer<typeof NewPrice>;

/** PATCH /price-list/{id} (Admin): any field. */
export const PriceUpdate = z
  .object(Fields)
  .partial()
  .refine((p) => Object.keys(p).length > 0, { message: 'nothing to change' })
  .refine(gradesInOrder, { message: 'gradeTo must not be below gradeFrom', path: ['gradeTo'] });
export type PriceUpdate = z.infer<typeof PriceUpdate>;

export const PriceListQuery = z.object({
  /** Every row, past and future ones too (Admin, Staff); otherwise the rows in force today. */
  all: z.enum(['true', 'false']).optional(),
  subject: z.string().trim().min(1).max(50).optional(),
  grade: z.coerce.number().int().min(1).max(12).optional(),
  mode: z.enum(['OFFLINE', 'ONLINE']).optional(),
});
export type PriceListQuery = z.infer<typeof PriceListQuery>;

export interface PriceView {
  id: string;
  subject: string;
  gradeFrom: number;
  gradeTo: number;
  mode: PriceListEntry['mode'];
  feeType: PriceListEntry['feeType'];
  amount: number;
  effectiveFrom: string;
}

const view = (p: PriceListEntry): PriceView => ({
  id: p.id,
  subject: p.subject,
  gradeFrom: p.gradeFrom,
  gradeTo: p.gradeTo,
  mode: p.mode,
  feeType: p.feeType,
  amount: p.amount,
  effectiveFrom: p.effectiveFrom.toISOString().slice(0, 10),
});

const asDate = (d: string) => new Date(`${d}T00:00:00Z`);

/** The key one price is listed under; rows with the same key replace each other over time. */
const keyOf = (p: PriceView) =>
  [p.subject.toLowerCase(), p.gradeFrom, p.gradeTo, p.mode, p.feeType].join('|');

const order = (a: PriceView, b: PriceView) =>
  a.subject.localeCompare(b.subject, 'vi') ||
  a.gradeFrom - b.gradeFrom ||
  a.mode.localeCompare(b.mode) ||
  a.feeType.localeCompare(b.feeType) ||
  a.effectiveFrom.localeCompare(b.effectiveFrom);

/**
 * The rows in force on `today` (per key, the latest start on or before it) and the announced
 * future ones. Superseded rows are history only.
 */
export function liveRows(rows: PriceView[], today: string) {
  const current = new Map<string, PriceView>();
  const upcoming: PriceView[] = [];
  for (const r of rows) {
    if (r.effectiveFrom > today) {
      upcoming.push(r);
      continue;
    }
    const k = keyOf(r);
    const known = current.get(k);
    if (!known || known.effectiveFrom < r.effectiveFrom) current.set(k, r);
  }
  return { current: [...current.values()].sort(order), upcoming: upcoming.sort(order) };
}

/**
 * The listed price of a Class with this subject, grade range and mode, in force today: the row
 * whose grade range covers the Class's, a per-session row first. Null when the centre lists none.
 * The same rule as the frontend's listedPriceFor (frontend/src/lib/timgiasu.ts).
 */
export async function listedPriceOf(
  db: Pick<PrismaService, 'priceListEntry'>,
  c: { subject: string; gradeFrom?: number | null; gradeTo?: number | null; mode?: string | null },
): Promise<PriceView | null> {
  if (c.gradeFrom == null || c.gradeTo == null || !c.mode) return null;
  const rows = (
    await db.priceListEntry.findMany({
      where: {
        subject: { equals: c.subject.trim(), mode: 'insensitive' },
        mode: c.mode as PriceListEntry['mode'],
        gradeFrom: { lte: c.gradeFrom },
        gradeTo: { gte: c.gradeTo },
      },
    })
  ).map(view);
  const { current } = liveRows(rows, todayInVietnam());
  return current.find((r) => r.feeType === 'PER_SESSION') ?? current[0] ?? null;
}

/**
 * The centre's listed price list (docs/10, option b): subject × grade range × mode × fee type →
 * amount, from a date. The Admin changes it; Staff read every row; anyone, guests included, reads
 * the rows in force today. Each change publishes the whole live list (PriceListChanged), so
 * tutor-service shows "Học phí dự kiến" without calling this service per request.
 */
@Injectable()
export class PricingService {
  constructor(private readonly prisma: PrismaService) {}

  async list(actor: AuthUser | undefined, q: PriceListQuery) {
    const rows = (
      await this.prisma.priceListEntry.findMany({
        where: {
          ...(q.subject && { subject: { equals: q.subject, mode: 'insensitive' } }),
          ...(q.grade !== undefined && { gradeFrom: { lte: q.grade }, gradeTo: { gte: q.grade } }),
          ...(q.mode && { mode: q.mode }),
        },
      })
    ).map(view);
    const today = todayInVietnam();
    const { current, upcoming } = liveRows(rows, today);
    if (q.all === 'true' && actor && isCentreRole(actor.role)) {
      const inForce = new Set(current.map((r) => r.id));
      return {
        asOf: today,
        items: rows.sort(order).map((r) => ({
          ...r,
          state: inForce.has(r.id) ? 'CURRENT' : r.effectiveFrom > today ? 'UPCOMING' : 'PAST',
        })),
      };
    }
    return { asOf: today, items: current, upcoming };
  }

  async create(actor: AuthUser, body: NewPrice) {
    return this.write(async (tx) => {
      const row = await tx.priceListEntry.create({
        data: {
          ...body,
          effectiveFrom: asDate(body.effectiveFrom),
          createdBy: actor.id,
          updatedBy: actor.id,
        },
      });
      await recordChange(exec(tx), {
        action: 'price.create',
        entityType: 'PriceListEntry',
        entityId: row.id,
        after: view(row),
      });
      return view(row);
    });
  }

  async update(actor: AuthUser, id: string, body: PriceUpdate) {
    return this.write(async (tx) => {
      const before = await tx.priceListEntry.findUnique({ where: { id } });
      if (!before) throw new NotFoundException('price not found');
      const next = { ...view(before), ...body };
      if (next.gradeFrom > next.gradeTo) {
        throw new ConflictException({
          message: 'gradeTo must not be below gradeFrom',
          code: 'GRADES_OUT_OF_ORDER',
        });
      }
      const row = await tx.priceListEntry.update({
        where: { id },
        data: {
          ...body,
          ...(body.effectiveFrom && { effectiveFrom: asDate(body.effectiveFrom) }),
          updatedBy: actor.id,
        },
      });
      await recordChange(exec(tx), {
        action: 'price.update',
        entityType: 'PriceListEntry',
        entityId: id,
        before: view(before),
        after: view(row),
      });
      return view(row);
    });
  }

  async remove(id: string) {
    await this.write(async (tx) => {
      const before = await tx.priceListEntry.findUnique({ where: { id } });
      if (!before) throw new NotFoundException('price not found');
      await tx.priceListEntry.delete({ where: { id } });
      await recordChange(exec(tx), {
        action: 'price.delete',
        entityType: 'PriceListEntry',
        entityId: id,
        before: view(before),
      });
    });
  }

  /** Runs one change and publishes the live list in the same transaction. */
  private async write<T>(change: (tx: Tx) => Promise<T>): Promise<T> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        // One change of the list at a time, so every event carries a list that really existed.
        await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(hashtext('price_list'))`);
        const result = await change(tx);
        const rows = (await tx.priceListEntry.findMany()).map(view);
        const { current, upcoming } = liveRows(rows, todayInVietnam());
        const prices: EventData<'PriceListChanged'>['prices'] = [...current, ...upcoming];
        await enqueueEvent(exec(tx), 'PriceListChanged', { prices });
        return result;
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException({
          message:
            'a price for this subject, grades, mode and fee type starts on that date already',
          code: 'PRICE_EXISTS',
        });
      }
      throw err;
    }
  }
}
