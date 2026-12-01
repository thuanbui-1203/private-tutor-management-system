import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { HttpError, recordChange, type AuthUser, type SqlExecutor } from '@tms/common';
import { type StudentRelation } from '@tms/contracts';
import { z } from 'zod';
import type { LearningRequest, ParentProposal, Prisma } from '../generated/prisma/client';
import { CatalogService, type CatalogItem } from '../classes/catalog.service';
import { StudentClient } from '../enrollments/student.client';
import { recordStep } from '../matching/matching.service';
import { PrismaService } from '../prisma/prisma.service';

type Tx = Prisma.TransactionClient;
const exec = (tx: Tx) => tx as unknown as SqlExecutor;

export const FavouriteKindParam = z.enum(['classes', 'tutors']);
export type FavouriteKindParam = z.infer<typeof FavouriteKindParam>;
const KIND = { classes: 'CLASS', tutors: 'TUTOR' } as const;

export const NewProposal = z
  .object({
    studentId: z.uuid(),
    classId: z.uuid().optional(),
    tutorId: z.uuid().optional(),
    message: z.string().trim().max(500).optional(),
  })
  .refine((p) => (p.classId === undefined) !== (p.tutorId === undefined), {
    message: 'name exactly one of classId or tutorId',
    path: ['classId'],
  });
export type NewProposal = z.infer<typeof NewProposal>;

export const DeclineProposal = z.object({ reason: z.string().trim().min(1).max(500) });
export type DeclineProposal = z.infer<typeof DeclineProposal>;

export const ForStudent = z.object({ studentId: z.uuid() });

const FAMILY: StudentRelation[] = ['self', 'primary-parent', 'secondary-parent'];

/** The Class a proposal or request names, as families may see it. */
type ClassRef = { id: string; name: string; subject: string } | null;
type ClassRefs = Map<string, NonNullable<ClassRef>>;
const classRef = (refs: ClassRefs, id: string | null): ClassRef => (id && refs.get(id)) || null;

const proposalView = (
  p: ParentProposal & { learningRequest?: LearningRequest | null },
  refs: ClassRefs = new Map(),
) => ({
  id: p.id,
  studentId: p.studentId,
  classId: p.classId,
  class: classRef(refs, p.classId),
  tutorId: p.tutorId,
  message: p.message,
  status: p.status,
  decidedAt: p.decidedAt?.toISOString() ?? null,
  declineReason: p.declineReason,
  learningRequestId: p.learningRequest?.id ?? null,
  createdAt: p.createdAt.toISOString(),
});

const requestView = (r: LearningRequest, refs: ClassRefs = new Map()) => ({
  id: r.id,
  studentId: r.studentId,
  classId: r.classId,
  class: classRef(refs, r.classId),
  tutorId: r.tutorId,
  note: r.note,
  status: r.status,
  proposalId: r.proposalId,
  createdAt: r.createdAt.toISOString(),
});

/**
 * Favourites, "Gửi đề xuất cho phụ huynh" and the LearningRequests they lead to (docs/08 §4.1).
 * Who is who in a family is student-service's to say (`/internal/students/{id}/access`).
 */
@Injectable()
export class DiscoveryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalog: CatalogService,
    private readonly students: StudentClient,
  ) {}

  // ---------------------------------------------------------------- favourites

  /** The caller's favourite Classes (catalog entries, `available` false once they stop taking Students) and Tutors. */
  async favourites(actor: AuthUser): Promise<{ classes: CatalogItem[]; tutorIds: string[] }> {
    const rows = await this.prisma.favourite.findMany({
      where: { userId: actor.id },
      orderBy: { createdAt: 'desc' },
    });
    const classIds = rows.filter((r) => r.kind === 'CLASS').map((r) => r.targetId);
    const byId = new Map((await this.catalog.byIds(classIds)).map((c) => [c.id, c]));
    return {
      classes: classIds.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : [])),
      tutorIds: rows.filter((r) => r.kind === 'TUTOR').map((r) => r.targetId),
    };
  }

  /** Only something families can find is saved: a listed Class, a VERIFIED Tutor (else 404). */
  async addFavourite(actor: AuthUser, kind: FavouriteKindParam, id: string) {
    const findable =
      kind === 'classes' ? await this.catalog.isListed(id) : await this.catalog.isVerifiedTutor(id);
    if (!findable)
      throw new NotFoundException(kind === 'classes' ? 'class not found' : 'tutor not found');
    await this.prisma.favourite.upsert({
      where: { userId_kind_targetId: { userId: actor.id, kind: KIND[kind], targetId: id } },
      create: { userId: actor.id, kind: KIND[kind], targetId: id },
      update: {},
    });
    return this.favourites(actor);
  }

  async removeFavourite(actor: AuthUser, kind: FavouriteKindParam, id: string) {
    await this.prisma.favourite.deleteMany({
      where: { userId: actor.id, kind: KIND[kind], targetId: id },
    });
    return this.favourites(actor);
  }

  // ---------------------------------------------------------------- proposals

  /**
   * POST /proposals: a Student under 18 sends a Class or Tutor to their Parents. An adult asks
   * for lessons themselves (P4); a minor with no primary Parent yet has nobody to send it to.
   */
  async propose(actor: AuthUser, body: NewProposal) {
    if ((await this.relation(body.studentId, actor.id)) !== 'self')
      throw new NotFoundException('student not found');
    const lookup = await this.students.lookup(body.studentId);
    if (lookup.kind === 'unavailable')
      throw new ServiceUnavailableException('student service unavailable; try again shortly');
    if (lookup.kind === 'not-found') throw new NotFoundException('student not found');
    if (!lookup.student.minor) {
      throw new UnprocessableEntityException({
        message: 'from 18 a Student asks the centre for lessons themselves, no proposal needed',
        code: 'NOT_A_MINOR',
      });
    }
    if (lookup.student.guardianRequired) {
      throw new UnprocessableEntityException({
        message: 'link a primary Parent first: they are the one who decides',
        code: 'GUARDIAN_REQUIRED',
      });
    }
    if (body.classId && !(await this.catalog.isListed(body.classId)))
      throw new NotFoundException('class not found');
    if (body.tutorId && !(await this.catalog.isVerifiedTutor(body.tutorId)))
      throw new NotFoundException('tutor not found');

    return this.prisma.$transaction(async (tx) => {
      // One pending proposal per Student and target, even with two requests at once.
      await tx.$executeRawUnsafe('SELECT pg_advisory_xact_lock(hashtext($1))', body.studentId);
      const pending = await tx.parentProposal.findFirst({
        where: {
          studentId: body.studentId,
          status: 'PENDING',
          classId: body.classId ?? null,
          tutorId: body.tutorId ?? null,
        },
      });
      if (pending) throw new ConflictException('this proposal is already waiting for a Parent');
      const created = await tx.parentProposal.create({
        data: {
          studentId: body.studentId,
          proposedBy: actor.id,
          classId: body.classId ?? null,
          tutorId: body.tutorId ?? null,
          message: body.message || null,
        },
      });
      await recordChange(exec(tx), {
        action: 'proposal.create',
        entityType: 'ParentProposal',
        entityId: created.id,
        after: created,
        personal: ['message'],
      });
      return proposalView(created, await this.classRefs([created.classId]));
    });
  }

  /** GET /proposals?studentId=: the Student and their Parents; only the primary Parent decides. */
  async proposals(actor: AuthUser, studentId: string) {
    const relation = await this.relation(studentId, actor.id);
    if (!relation || !FAMILY.includes(relation)) throw new NotFoundException('student not found');
    const rows = await this.prisma.parentProposal.findMany({
      where: { studentId },
      include: { learningRequest: true },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    const refs = await this.classRefs(rows.map((r) => r.classId));
    return {
      canDecide: relation === 'primary-parent',
      items: rows.map((r) => proposalView(r, refs)),
    };
  }

  /** The primary Parent approves: a LearningRequest SUBMITTED to the centre (docs/08 §4.2). */
  async approve(actor: AuthUser, id: string) {
    const proposal = await this.decidable(actor, id);
    // The Class may have left the catalog (closed, full, unlisted) since the Student sent it
    // (docs/hoc-sinh-phu-huynh.md G6, Q10a): no learning request for a Class that takes no one.
    if (proposal.classId && !(await this.catalog.isListed(proposal.classId))) {
      throw new UnprocessableEntityException({
        message: 'this class no longer takes new students; decline the proposal or ask the centre',
        code: 'CLASS_NOT_LISTED',
      });
    }
    if (proposal.tutorId && !(await this.catalog.isVerifiedTutor(proposal.tutorId))) {
      throw new UnprocessableEntityException({
        message: 'this tutor no longer takes new students; decline the proposal or ask the centre',
        code: 'TUTOR_NOT_LISTED',
      });
    }
    return this.prisma.$transaction(async (tx) => {
      const moved = await tx.parentProposal.updateMany({
        where: { id, status: 'PENDING' },
        data: { status: 'APPROVED', decidedBy: actor.id, decidedAt: new Date() },
      });
      if (moved.count === 0) throw new ConflictException('this proposal was already decided');
      const subject = proposal.classId
        ? ((await tx.class.findUnique({ where: { id: proposal.classId } }))?.subject ?? null)
        : null;
      const request = await tx.learningRequest.create({
        data: {
          studentId: proposal.studentId,
          classId: proposal.classId,
          tutorId: proposal.tutorId,
          subject,
          note: proposal.message,
          createdBy: actor.id,
          proposalId: id,
        },
      });
      await recordStep(tx, request.id, null, 'SUBMITTED', actor);
      const after = await tx.parentProposal.findUniqueOrThrow({ where: { id } });
      await recordChange(exec(tx), {
        action: 'proposal.approve',
        entityType: 'ParentProposal',
        entityId: id,
        before: { status: proposal.status },
        after: { status: after.status, learningRequestId: request.id },
      });
      await recordChange(exec(tx), {
        action: 'learning-request.create',
        entityType: 'LearningRequest',
        entityId: request.id,
        after: request,
        personal: ['note'],
      });
      const refs = await this.classRefs([request.classId]);
      return {
        proposal: proposalView({ ...after, learningRequest: request }, refs),
        learningRequest: requestView(request, refs),
      };
    });
  }

  async decline(actor: AuthUser, id: string, body: DeclineProposal) {
    const proposal = await this.decidable(actor, id);
    return this.prisma.$transaction(async (tx) => {
      const moved = await tx.parentProposal.updateMany({
        where: { id, status: 'PENDING' },
        data: {
          status: 'DECLINED',
          decidedBy: actor.id,
          decidedAt: new Date(),
          declineReason: body.reason,
        },
      });
      if (moved.count === 0) throw new ConflictException('this proposal was already decided');
      const after = await tx.parentProposal.findUniqueOrThrow({ where: { id } });
      await recordChange(exec(tx), {
        action: 'proposal.decline',
        entityType: 'ParentProposal',
        entityId: id,
        before: { status: proposal.status },
        after: { status: after.status, declineReason: after.declineReason },
        personal: ['declineReason'],
      });
      return proposalView(after, await this.classRefs([after.classId]));
    });
  }

  // ---------------------------------------------------------------- helpers

  private async classRefs(ids: (string | null)[]): Promise<ClassRefs> {
    const wanted = [...new Set(ids.filter((id): id is string => id !== null))];
    if (wanted.length === 0) return new Map();
    const rows = await this.prisma.class.findMany({
      where: { id: { in: wanted } },
      select: { id: true, name: true, subject: true },
    });
    return new Map(rows.map((r) => [r.id, r]));
  }

  /** A PENDING proposal the caller, the Student's primary Parent, may decide. */
  private async decidable(actor: AuthUser, id: string): Promise<ParentProposal> {
    const proposal = await this.prisma.parentProposal.findUnique({ where: { id } });
    if (!proposal) throw new NotFoundException('proposal not found');
    const relation = await this.relation(proposal.studentId, actor.id);
    if (!relation || !FAMILY.includes(relation)) throw new NotFoundException('proposal not found');
    if (relation !== 'primary-parent')
      throw new ForbiddenException('only the primary Parent decides a proposal');
    if (proposal.status !== 'PENDING')
      throw new ConflictException('this proposal was already decided');
    return proposal;
  }

  private async relation(studentId: string, userId: string): Promise<StudentRelation | null> {
    try {
      return await this.students.relation(studentId, userId);
    } catch (err) {
      if (err instanceof HttpError && err.status < 500) return null;
      throw new ServiceUnavailableException('student service unavailable; try again shortly');
    }
  }
}
