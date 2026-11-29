import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { enqueueEvent, recordChange, type AuthUser, type SqlExecutor } from '@tms/common';
import { AttendanceStatus, isCentreRole } from '@tms/contracts';
import { z } from 'zod';
import { AttendanceService } from '../attendance/attendance.service';
import type {
  ConfirmationStatus,
  Prisma,
  Session,
  SessionConfirmation,
  TutorRating,
} from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { dateOnly } from '../schedules/calendar';
import { FamilyAccess } from './family-access';
import { ReviewsService } from './reviews.service';

type Tx = Prisma.TransactionClient;
const exec = (tx: Tx) => tx as unknown as SqlExecutor;

export const RatingInput = z.object({
  score: z.number().int().min(1).max(5),
  comment: z.string().trim().max(1000).optional(),
});

export const ConfirmInput = z.object({
  /** Rate the Tutor with the confirmation: once per Student, Tutor and month (BR-TU-05). */
  rating: RatingInput.optional(),
});
export type ConfirmInput = z.infer<typeof ConfirmInput>;

export const DisputeInput = z.object({ reason: z.string().trim().min(1).max(1000) });
export type DisputeInput = z.infer<typeof DisputeInput>;

export const ResolveInput = z
  .object({
    /** UPHOLD: the family is right; DISMISS: the Session stands as recorded. */
    decision: z.enum(['UPHOLD', 'DISMISS']),
    note: z.string().trim().min(1).max(1000),
    /** UPHOLD only: the Student's corrected Attendance (none = no change to the Attendance). */
    attendance: AttendanceStatus.optional(),
  })
  .refine((r) => r.decision === 'UPHOLD' || r.attendance === undefined, {
    message: 'attendance is corrected only when the dispute is upheld',
    path: ['attendance'],
  });
export type ResolveInput = z.infer<typeof ResolveInput>;

export const ConfirmationQuery = z.object({
  studentId: z.uuid().optional(),
  status: z
    .enum(['PENDING', 'CONFIRMED', 'AUTO_CONFIRMED', 'DISPUTED', 'UPHELD', 'DISMISSED'])
    .optional(),
});
export type ConfirmationQuery = z.infer<typeof ConfirmationQuery>;

export const ModerationInput = z.object({ note: z.string().trim().max(500).optional() });
export type ModerationInput = z.infer<typeof ModerationInput>;

export const RatingQuery = z.object({
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED']).default('PENDING'),
});
export type RatingQuery = z.infer<typeof RatingQuery>;

/** Vietnam month of a Session's local date. */
const monthOf = (s: Pick<Session, 'date'>) => dateOnly(s.date).slice(0, 7);

/**
 * Confirming a taught Session, disputing it, Staff resolving the dispute (docs/08 §5.2, C6), and
 * the Tutor's rating that may come with a confirmation, which Staff approve before it is public.
 */
@Injectable()
export class ConfirmationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly family: FamilyAccess,
    private readonly reviews: ReviewsService,
    private readonly attendance: AttendanceService,
  ) {}

  /**
   * GET /session-confirmations: a family their Student's (with what the viewer may do), the centre
   * any Student's or every one in a status (the dispute queue: `status=DISPUTED`).
   */
  async list(actor: AuthUser, q: ConfirmationQuery, now = new Date()) {
    let mayAct = false;
    if (!isCentreRole(actor.role)) {
      if (!q.studentId) throw new BadRequestException('studentId is required');
      mayAct = FamilyAccess.mayConfirm(await this.family.member(actor, q.studentId));
    } else if (!q.studentId && !q.status) {
      throw new BadRequestException('studentId or status is required');
    }
    const rows = await this.prisma.sessionConfirmation.findMany({
      where: {
        ...(q.studentId && { studentId: q.studentId }),
        ...(q.status && { status: q.status }),
      },
      orderBy: { openedAt: 'desc' },
      take: 200,
    });
    const ids = (pick: (r: SessionConfirmation) => string) => [...new Set(rows.map(pick))];
    const [sessions, attendance, ratings, names] = await Promise.all([
      this.prisma.session.findMany({ where: { id: { in: ids((r) => r.sessionId) } } }),
      this.prisma.attendance.findMany({ where: { sessionId: { in: ids((r) => r.sessionId) } } }),
      this.prisma.tutorRating.findMany({
        where: { confirmationId: { in: rows.map((r) => r.id) } },
      }),
      isCentreRole(actor.role)
        ? this.prisma.rosterEntry.findMany({
            where: { studentId: { in: ids((r) => r.studentId) } },
          })
        : Promise.resolve([]),
    ]);
    const sessionOf = new Map(sessions.map((s) => [s.id, s]));
    const statusOf = new Map(attendance.map((a) => [`${a.sessionId}:${a.studentId}`, a.status]));
    const ratingOf = new Map(ratings.map((r) => [r.confirmationId, r]));
    const nameOf = new Map(names.map((n) => [n.studentId, n.studentName]));
    // Months already rated per Tutor, for `canRate` (one rating per Student, Tutor, month).
    const rated = q.studentId
      ? new Set(
          (
            await this.prisma.tutorRating.findMany({
              where: { studentId: q.studentId },
              select: { tutorId: true, month: true },
            })
          ).map((r) => `${r.tutorId}:${r.month}`),
        )
      : new Set<string>();
    return rows.map((c) => {
      const s = sessionOf.get(c.sessionId)!;
      const open = c.status === 'PENDING' && now < c.dueAt;
      return {
        ...this.view(c, s, ratingOf.get(c.id)),
        attendance: statusOf.get(`${c.sessionId}:${c.studentId}`) ?? null,
        ...(isCentreRole(actor.role) && { studentName: nameOf.get(c.studentId) ?? null }),
        canRespond: mayAct && open,
        canRate:
          mayAct &&
          open &&
          ['PRESENT', 'LATE'].includes(statusOf.get(`${c.sessionId}:${c.studentId}`) ?? '') &&
          !rated.has(`${c.tutorId}:${monthOf(s)}`),
      };
    });
  }

  /** POST …/{id}/confirm: the Session happened as recorded; optionally rate the Tutor. */
  async confirm(actor: AuthUser, id: string, input: ConfirmInput, now = new Date()) {
    const c = await this.find(id);
    await this.family.confirmer(actor, c.studentId);
    const done = this.prisma.$transaction(async (tx) => {
      await this.reviews.lock(tx, c.sessionId);
      const s = await tx.session.findUniqueOrThrow({ where: { id: c.sessionId } });
      await this.answer(tx, c, 'CONFIRMED', { respondedBy: actor.id, respondedAt: now }, now);
      let rating: TutorRating | undefined;
      if (input.rating) {
        // BR-TU-05 (docs/07): only a Student who was there rates the Tutor.
        const here = await tx.attendance.findUnique({
          where: { sessionId_studentId: { sessionId: c.sessionId, studentId: c.studentId } },
        });
        if (here?.status !== 'PRESENT' && here?.status !== 'LATE') {
          throw new UnprocessableEntityException({
            message: 'only a Student who attended the Session rates the Tutor (BR-TU-05)',
            code: 'RATING_NOT_ATTENDED',
          });
        }
        const month = monthOf(s);
        const already = await tx.tutorRating.findUnique({
          where: {
            studentId_tutorId_month: { studentId: c.studentId, tutorId: c.tutorId, month },
          },
        });
        if (already) {
          throw new ConflictException({
            message: 'this Tutor was already rated for this Student this month (BR-TU-05)',
            code: 'RATING_LIMIT',
          });
        }
        rating = await tx.tutorRating.create({
          data: {
            confirmationId: c.id,
            sessionId: c.sessionId,
            tutorId: c.tutorId,
            studentId: c.studentId,
            month,
            score: input.rating.score,
            comment: input.rating.comment || null,
            submittedBy: actor.id,
          },
        });
        await recordChange(exec(tx), {
          action: 'tutor-rating.submit',
          entityType: 'TutorRating',
          entityId: rating.id,
          after: rating,
        });
      }
      await this.reviews.refresh(tx, s);
      await recordChange(exec(tx), {
        action: 'session-confirmation.confirm',
        entityType: 'SessionConfirmation',
        entityId: c.id,
        before: { status: c.status },
        after: { status: 'CONFIRMED' },
      });
      return this.view({ ...c, status: 'CONFIRMED', respondedAt: now }, s, rating);
    });
    // Two confirmations of the same month racing for the one rating (unique index).
    return done.catch((err: { code?: string }) => {
      if (err?.code !== 'P2002') throw err;
      throw new ConflictException({
        message: 'this Tutor was already rated for this Student this month (BR-TU-05)',
        code: 'RATING_LIMIT',
      });
    });
  }

  /** POST …/{id}/dispute: something is wrong with the Session; the Tutor's pay waits (C6). */
  async dispute(actor: AuthUser, id: string, input: DisputeInput, now = new Date()) {
    const c = await this.find(id);
    await this.family.confirmer(actor, c.studentId);
    return this.prisma.$transaction(async (tx) => {
      await this.reviews.lock(tx, c.sessionId);
      const s = await tx.session.findUniqueOrThrow({ where: { id: c.sessionId } });
      await this.answer(
        tx,
        c,
        'DISPUTED',
        { respondedBy: actor.id, respondedAt: now, disputeReason: input.reason },
        now,
      );
      await this.reviews.refresh(tx, s);
      await recordChange(exec(tx), {
        action: 'session-confirmation.dispute',
        entityType: 'SessionConfirmation',
        entityId: c.id,
        before: { status: c.status },
        after: { status: 'DISPUTED', disputeReason: input.reason },
        personal: ['disputeReason'],
      });
      return this.view({ ...c, status: 'DISPUTED', disputeReason: input.reason }, s);
    });
  }

  /**
   * POST …/{id}/resolve (Staff, Admin): UPHOLD, correcting the Student's Attendance through the
   * usual path if asked (billing adjusts charge and pay), or DISMISS. Either way the Session no
   * longer holds the Tutor's pay on this dispute.
   */
  async resolve(actor: AuthUser, id: string, input: ResolveInput, now = new Date()) {
    const c = await this.find(id);
    return this.prisma.$transaction(async (tx) => {
      await this.reviews.lock(tx, c.sessionId);
      const s = await tx.session.findUniqueOrThrow({ where: { id: c.sessionId } });
      const to: ConfirmationStatus = input.decision === 'UPHOLD' ? 'UPHELD' : 'DISMISSED';
      const { count } = await tx.sessionConfirmation.updateMany({
        where: { id: c.id, status: 'DISPUTED' },
        data: { status: to, resolvedBy: actor.id, resolvedAt: now, resolutionNote: input.note },
      });
      if (count === 0) {
        throw new ConflictException({
          message: 'only an open dispute can be resolved',
          code: 'NOT_DISPUTED',
        });
      }
      const corrected = input.attendance
        ? await this.attendance.correctForDispute(tx, actor, s, c.studentId, input.attendance)
        : null;
      await this.reviews.refresh(tx, s);
      await recordChange(exec(tx), {
        action: `session-confirmation.${input.decision === 'UPHOLD' ? 'uphold' : 'dismiss'}`,
        entityType: 'SessionConfirmation',
        entityId: c.id,
        before: { status: 'DISPUTED' },
        after: { status: to, resolutionNote: input.note, attendance: corrected },
        personal: ['resolutionNote'],
      });
      return {
        ...this.view({ ...c, status: to, resolutionNote: input.note, resolvedAt: now }, s),
        attendanceCorrected: corrected,
      };
    });
  }

  // ---------------------------------------------------------------- ratings

  /** GET /tutor-ratings?status= (Staff, Admin): the moderation queue, with the Student's name. */
  async ratings(q: RatingQuery) {
    const rows = await this.prisma.tutorRating.findMany({
      where: { status: q.status },
      orderBy: { createdAt: 'asc' },
      take: 200,
    });
    const names = new Map(
      (
        await this.prisma.rosterEntry.findMany({
          where: { studentId: { in: [...new Set(rows.map((r) => r.studentId))] } },
        })
      ).map((n) => [n.studentId, n.studentName]),
    );
    return rows.map((r) => ({
      ...this.ratingView(r),
      studentId: r.studentId,
      studentName: names.get(r.studentId) ?? null,
      sessionId: r.sessionId,
      moderationNote: r.moderationNote,
    }));
  }

  /** Approve: the rating becomes public in the directory, without the Student's name. */
  approveRating(actor: AuthUser, id: string, input: ModerationInput, now = new Date()) {
    return this.moderate(actor, id, 'APPROVED', input, now);
  }

  rejectRating(actor: AuthUser, id: string, input: ModerationInput, now = new Date()) {
    return this.moderate(actor, id, 'REJECTED', input, now);
  }

  private moderate(
    actor: AuthUser,
    id: string,
    to: 'APPROVED' | 'REJECTED',
    input: ModerationInput,
    now: Date,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.tutorRating.updateMany({
        where: { id, status: 'PENDING' },
        data: {
          status: to,
          moderatedBy: actor.id,
          moderatedAt: now,
          moderationNote: input.note || null,
        },
      });
      if (count === 0) {
        if (!(await tx.tutorRating.findUnique({ where: { id } }))) {
          throw new NotFoundException('rating not found');
        }
        throw new ConflictException({
          message: 'the rating was already moderated',
          code: 'MODERATED',
        });
      }
      const r = await tx.tutorRating.findUniqueOrThrow({ where: { id } });
      if (to === 'APPROVED') {
        await enqueueEvent(exec(tx), 'TutorRatingApproved', {
          ratingId: r.id,
          tutorId: r.tutorId,
          score: r.score,
          ...(r.comment && { comment: r.comment }),
          month: r.month,
        });
      }
      await recordChange(exec(tx), {
        action: `tutor-rating.${to === 'APPROVED' ? 'approve' : 'reject'}`,
        entityType: 'TutorRating',
        entityId: id,
        before: { status: 'PENDING' },
        after: { status: to, moderationNote: r.moderationNote },
      });
      return this.ratingView(r);
    });
  }

  // ---------------------------------------------------------------- helpers

  /** PENDING → CONFIRMED / DISPUTED, only within the 48 hours (C6). */
  private async answer(
    tx: Tx,
    c: SessionConfirmation,
    to: 'CONFIRMED' | 'DISPUTED',
    data: Prisma.SessionConfirmationUpdateManyMutationInput,
    now: Date,
  ) {
    if (now >= c.dueAt) {
      throw new UnprocessableEntityException({
        message: 'the 48 hours to confirm or dispute this session are over (C6)',
        code: 'CONFIRMATION_CLOSED',
      });
    }
    const { count } = await tx.sessionConfirmation.updateMany({
      where: { id: c.id, status: 'PENDING' },
      data: { ...data, status: to },
    });
    if (count === 0) {
      throw new ConflictException({
        message: 'this session was already confirmed or disputed',
        code: 'ALREADY_ANSWERED',
      });
    }
  }

  private async find(id: string) {
    const c = await this.prisma.sessionConfirmation.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('confirmation not found');
    return c;
  }

  private view(c: SessionConfirmation, s: Session, rating?: TutorRating) {
    return {
      id: c.id,
      sessionId: c.sessionId,
      classId: c.classId,
      tutorId: c.tutorId,
      studentId: c.studentId,
      status: c.status,
      openedAt: c.openedAt.toISOString(),
      dueAt: c.dueAt.toISOString(),
      respondedAt: c.respondedAt?.toISOString() ?? null,
      disputeReason: c.disputeReason,
      resolvedAt: c.resolvedAt?.toISOString() ?? null,
      resolutionNote: c.resolutionNote,
      session: {
        date: dateOnly(s.date),
        startTime: s.startTime,
        endTime: s.endTime,
        kind: s.kind,
        reviewStatus: s.reviewStatus,
      },
      rating: rating ? this.ratingView(rating) : null,
    };
  }

  private ratingView(r: TutorRating) {
    return {
      id: r.id,
      tutorId: r.tutorId,
      month: r.month,
      score: r.score,
      comment: r.comment,
      status: r.status,
      createdAt: r.createdAt.toISOString(),
    };
  }
}
