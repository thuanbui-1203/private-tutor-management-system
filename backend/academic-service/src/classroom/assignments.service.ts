import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { enqueueEvent, recordChange, type AuthUser, type SqlExecutor } from '@tms/common';
import { recordActivity, removeActivity } from '../activity/projection';
import type { Assignment, Prisma, Submission } from '../generated/prisma/client';
import { AccessService, memberUntil, type ClassAccess } from '../access/access.service';
import { FilesService, type FileView } from '../files/files.service';
import { PrismaService } from '../prisma/prisma.service';
import { ClassroomService, mustBeOpen, mustTeach } from './classroom.service';
import type { AssignmentInput, GradeInput, SubmissionInput } from './schemas';

const exec = (tx: Prisma.TransactionClient) => tx as unknown as SqlExecutor;

/** NOT_SUBMITTED is a member without a Submission (docs/08 §5.1). */
export type WorkStatus = 'NOT_SUBMITTED' | Submission['status'];

/** A score on the 0–10 scale of GradeRecorded and the progress report. */
export const outOfTen = (score: number, maxScore: number) =>
  Math.round((score / maxScore) * 10 * 100) / 100;

/**
 * Whether a submission made `at` is late, and whether it may be made at all: after `dueAt` only
 * when the Assignment allows late work, or when the Tutor returned it to be redone.
 */
export function lateness(
  assignment: Pick<Assignment, 'dueAt' | 'allowLate'>,
  at: Date,
  returned: boolean,
): { late: boolean; allowed: boolean } {
  const late = at.getTime() > assignment.dueAt.getTime();
  return { late, allowed: !late || assignment.allowLate || returned };
}

/** Assignments, Submissions and grading (docs/08 §5.1). */
@Injectable()
export class AssignmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly classroom: ClassroomService,
    private readonly files: FilesService,
  ) {}

  async list(actor: AuthUser, classId: string, studentId?: string) {
    const a = await this.access.toClass(actor, classId, studentId);
    // A Student who left sees only the Assignments given while they were in the Class.
    const until = a.view === 'student' ? memberUntil(a.member) : null;
    const rows = await this.prisma.assignment.findMany({
      where: { classId, ...(until && { createdAt: { lt: until } }) },
      orderBy: { dueAt: 'desc' },
      include: {
        submissions: a.view === 'student' ? { where: { studentId: a.studentId } } : true,
      },
    });
    const files = await this.files.attachedTo(rows.map((r) => r.id));
    const members =
      a.view === 'class' ? await this.prisma.classMember.count({ where: { classId } }) : 0;
    return rows.map((r) => ({
      ...assignmentView(r, files.get(`ASSIGNMENT:${r.id}`) ?? []),
      ...(a.view === 'class'
        ? {
            counts: {
              members,
              submitted: r.submissions.length,
              toGrade: r.submissions.filter((s) => s.status === 'SUBMITTED' || s.status === 'LATE')
                .length,
              graded: r.submissions.filter((s) => s.status === 'GRADED').length,
            },
          }
        : { status: (r.submissions[0]?.status ?? 'NOT_SUBMITTED') as WorkStatus }),
    }));
  }

  async create(actor: AuthUser, classId: string, input: AssignmentInput) {
    const a = await this.access.toClass(actor, classId);
    mustTeach(a);
    mustBeOpen(a);
    await this.classroom.sessionOf(classId, input.sessionId);
    return this.prisma.$transaction(async (tx) => {
      const created = await tx.assignment.create({
        data: {
          classId,
          sessionId: input.sessionId ?? null,
          title: input.title,
          instructions: input.instructions,
          dueAt: new Date(input.dueAt),
          allowLate: input.allowLate,
          maxScore: input.maxScore,
          createdBy: actor.id,
        },
      });
      await this.files.attach(tx, actor.id, input.fileIds, {
        purpose: 'ASSIGNMENT',
        classId,
        parentId: created.id,
      });
      await recordActivity(exec(tx), {
        key: `assignment:${created.id}`,
        classId,
        studentId: null,
        kind: 'ASSIGNMENT',
        refId: created.id,
        occurredAt: created.createdAt,
        data: {
          assignmentId: created.id,
          title: created.title,
          dueAt: created.dueAt.toISOString(),
          sessionId: created.sessionId,
        },
      });
      await recordChange(exec(tx), {
        action: 'assignment.create',
        entityType: 'Assignment',
        entityId: created.id,
        after: { ...created, fileIds: input.fileIds },
      });
      const files = await this.files.attachedTo([created.id], tx);
      return assignmentView(created, files.get(`ASSIGNMENT:${created.id}`) ?? []);
    });
  }

  /** The Class view lists every member's work (NOT_SUBMITTED included); a family only theirs. */
  async get(actor: AuthUser, id: string, studentId?: string) {
    const { assignment, access } = await this.find(actor, id, studentId);
    const submissions = await this.prisma.submission.findMany({
      where: {
        assignmentId: id,
        ...(access.view === 'student' && { studentId: access.studentId }),
      },
    });
    const files = await this.files.attachedTo([id, ...submissions.map((s) => s.id)]);
    const members =
      access.view === 'class'
        ? await this.prisma.classMember.findMany({
            where: { classId: assignment.classId },
            orderBy: { studentName: 'asc' },
          })
        : [access.member];
    const byStudent = new Map(submissions.map((s) => [s.studentId, s]));
    return {
      ...assignmentView(assignment, files.get(`ASSIGNMENT:${id}`) ?? []),
      work: members.map((m) => {
        const s = byStudent.get(m.studentId);
        return {
          studentId: m.studentId,
          studentName: m.studentName,
          left: m.leftAt !== null,
          status: (s?.status ?? 'NOT_SUBMITTED') as WorkStatus,
          submission: s ? submissionView(s, assignment, files) : null,
        };
      }),
    };
  }

  /** Only an Assignment nobody has handed anything in for may be removed. */
  async remove(actor: AuthUser, id: string) {
    const { assignment, access } = await this.find(actor, id);
    mustTeach(access);
    const fileIds = await this.prisma.$transaction(async (tx) => {
      if (await tx.submission.count({ where: { assignmentId: id } })) {
        throw new ConflictException('students have already handed work in');
      }
      const files = await tx.storedFile.findMany({
        where: { purpose: 'ASSIGNMENT', parentId: id },
        select: { id: true },
      });
      await tx.storedFile.updateMany({
        where: { purpose: 'ASSIGNMENT', parentId: id },
        data: { purpose: null, parentId: null, classId: null },
      });
      await tx.assignment.delete({ where: { id } });
      await removeActivity(exec(tx), id);
      await recordChange(exec(tx), {
        action: 'assignment.delete',
        entityType: 'Assignment',
        entityId: id,
        before: assignment,
      });
      return files.map((f) => f.id);
    });
    for (const f of fileIds) await this.files.remove(f);
  }

  /**
   * PUT /academic/assignments/{id}/submission: the Student, or their Parent for them (then
   * `actedBy`), hands work in or replaces it until it is graded. In time → SUBMITTED; after the
   * due time → LATE when the Assignment allows it (or the Tutor returned it), else 422.
   */
  async submit(actor: AuthUser, id: string, input: SubmissionInput, now = new Date()) {
    if (actor.role !== 'STUDENT' && actor.role !== 'PARENT') {
      throw new NotFoundException('assignment not found');
    }
    const { assignment, access } = await this.find(actor, id, input.studentId);
    if (access.view !== 'student') throw new NotFoundException('assignment not found');
    if (access.member.leftAt) {
      throw new UnprocessableEntityException({
        message: 'the student has left the class',
        code: 'NOT_IN_CLASS',
      });
    }
    mustBeOpen(access);
    return this.prisma.$transaction(async (tx) => {
      // One submission per Student and Assignment, even with two requests at once.
      await tx.$executeRawUnsafe(
        'SELECT 1 FROM assignments WHERE id = $1::uuid FOR UPDATE',
        assignment.id,
      );
      const before = await tx.submission.findUnique({
        where: { assignmentId_studentId: { assignmentId: id, studentId: access.studentId } },
      });
      if (before?.status === 'GRADED') {
        throw new ConflictException({ message: 'already graded', code: 'ALREADY_GRADED' });
      }
      const { late, allowed } = lateness(assignment, now, before?.status === 'RETURNED');
      if (!allowed) {
        throw new UnprocessableEntityException({
          message: 'the due time has passed and late work is not accepted',
          code: 'DEADLINE_PASSED',
        });
      }
      const data = {
        text: input.text,
        status: late ? ('LATE' as const) : ('SUBMITTED' as const),
        submittedAt: now,
        submittedBy: actor.id,
        actedBy: actor.role === 'PARENT' ? actor.id : null,
      };
      const after = before
        ? await tx.submission.update({
            where: { id: before.id },
            data: { ...data, attempts: { increment: 1 } },
          })
        : await tx.submission.create({
            data: { ...data, assignmentId: id, studentId: access.studentId, onTime: !late },
          });
      // A new hand-in replaces the files of the previous one; the ones named again stay.
      const kept = new Set<string>();
      if (before) {
        const old = await tx.storedFile.findMany({
          where: { purpose: 'SUBMISSION', parentId: before.id },
          select: { id: true },
        });
        for (const f of old) if (input.fileIds.includes(f.id)) kept.add(f.id);
        await tx.storedFile.updateMany({
          where: { id: { in: old.map((f) => f.id).filter((f) => !kept.has(f)) } },
          data: { purpose: null, parentId: null, classId: null, studentId: null },
        });
      }
      await this.files.attach(
        tx,
        actor.id,
        input.fileIds.filter((f) => !kept.has(f)),
        {
          purpose: 'SUBMISSION',
          classId: assignment.classId,
          parentId: after.id,
          studentId: access.studentId,
        },
      );
      await recordChange(exec(tx), {
        action: before ? 'submission.update' : 'submission.create',
        entityType: 'Submission',
        entityId: after.id,
        before,
        after: { ...after, fileIds: input.fileIds },
      });
      const files = await this.files.attachedTo([after.id], tx);
      return submissionView(after, assignment, files);
    });
  }

  /**
   * POST /academic/submissions/{id}/grade: GRADE (score, comment, corrected files) → GRADED and
   * GradeRecorded; RETURN (what to redo) → RETURNED. A graded piece may be graded again.
   */
  async grade(actor: AuthUser, submissionId: string, input: GradeInput) {
    const submission = await this.prisma.submission.findUnique({
      where: { id: submissionId },
      include: { assignment: true },
    });
    if (!submission) throw new NotFoundException('submission not found');
    const { assignment } = submission;
    const a = await this.access.toClass(actor, assignment.classId);
    mustTeach(a);
    if (input.score !== undefined && input.score > assignment.maxScore) {
      throw new UnprocessableEntityException(`the score is out of ${assignment.maxScore}`);
    }
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.submission.findUniqueOrThrow({ where: { id: submissionId } });
      const after = await tx.submission.update({
        where: { id: submissionId },
        data: {
          status: input.action === 'GRADE' ? 'GRADED' : 'RETURNED',
          score: input.action === 'GRADE' ? input.score : null,
          comment: input.comment,
          gradedBy: actor.id,
          gradedAt: new Date(),
        },
      });
      await this.files.attach(tx, actor.id, input.fileIds, {
        purpose: 'FEEDBACK',
        classId: assignment.classId,
        parentId: submissionId,
        studentId: submission.studentId,
      });
      const graded = input.action === 'GRADE';
      await recordActivity(exec(tx), {
        key: `${graded ? 'graded' : 'returned'}:${submissionId}:${after.gradedAt!.getTime()}`,
        classId: assignment.classId,
        studentId: submission.studentId,
        kind: graded ? 'GRADED' : 'RETURNED',
        refId: submissionId,
        occurredAt: after.gradedAt!,
        data: {
          assignmentId: assignment.id,
          submissionId,
          title: assignment.title,
          score: graded ? input.score : null,
          maxScore: assignment.maxScore,
        },
      });
      await recordChange(exec(tx), {
        action: input.action === 'GRADE' ? 'submission.grade' : 'submission.return',
        entityType: 'Submission',
        entityId: submissionId,
        before,
        after: { ...after, feedbackFileIds: input.fileIds },
      });
      if (input.action === 'GRADE') {
        await enqueueEvent(exec(tx), 'GradeRecorded', {
          studentId: submission.studentId,
          classId: assignment.classId,
          type: 'HOMEWORK',
          score: outOfTen(input.score!, assignment.maxScore),
        });
      }
      const files = await this.files.attachedTo([submissionId], tx);
      return submissionView(after, assignment, files);
    });
  }

  /**
   * GET /academic/students/{id}/todo: the Student's Assignments in every Class they are in,
   * open work first by due time, then the rest (graded, returned...) newest first.
   */
  async todo(actor: AuthUser, studentId: string, now = new Date()) {
    const members = await this.access.classesOfStudent(actor, studentId);
    const current = members.filter((m) => !m.leftAt);
    const rows = await this.prisma.assignment.findMany({
      where: { classId: { in: current.map((m) => m.classId) } },
      include: { submissions: { where: { studentId } } },
      orderBy: { dueAt: 'asc' },
    });
    const items = rows.map((r) => {
      const s = r.submissions[0];
      const status = (s?.status ?? 'NOT_SUBMITTED') as WorkStatus;
      const open = status === 'NOT_SUBMITTED' || status === 'RETURNED';
      return {
        assignmentId: r.id,
        classId: r.classId,
        title: r.title,
        dueAt: r.dueAt.toISOString(),
        allowLate: r.allowLate,
        maxScore: r.maxScore,
        status,
        overdue: open && r.dueAt < now,
        canSubmit: open && lateness(r, now, status === 'RETURNED').allowed,
        score: s?.score === null || s?.score === undefined ? null : Number(s.score),
        comment: s?.comment ?? null,
      };
    });
    return {
      studentId,
      todo: items.filter((i) => i.status === 'NOT_SUBMITTED' || i.status === 'RETURNED'),
      done: items.filter((i) => i.status !== 'NOT_SUBMITTED' && i.status !== 'RETURNED').reverse(),
    };
  }

  private async find(actor: AuthUser, id: string, studentId?: string) {
    const assignment = await this.prisma.assignment.findUnique({ where: { id } });
    if (!assignment) throw new NotFoundException('assignment not found');
    const access: ClassAccess = await this.access.toClass(actor, assignment.classId, studentId);
    if (access.view === 'student') {
      const until = memberUntil(access.member);
      if (until && assignment.createdAt >= until) {
        throw new NotFoundException('assignment not found');
      }
    }
    return { assignment, access };
  }
}

export const assignmentView = (a: Assignment, files: FileView[]) => ({
  id: a.id,
  classId: a.classId,
  sessionId: a.sessionId,
  title: a.title,
  instructions: a.instructions,
  dueAt: a.dueAt.toISOString(),
  allowLate: a.allowLate,
  maxScore: a.maxScore,
  files,
  createdAt: a.createdAt.toISOString(),
});

export const submissionView = (
  s: Submission,
  a: Pick<Assignment, 'maxScore'>,
  files: Map<string, FileView[]>,
) => ({
  id: s.id,
  studentId: s.studentId,
  status: s.status,
  text: s.text,
  onTime: s.onTime,
  attempts: s.attempts,
  submittedAt: s.submittedAt.toISOString(),
  submittedBy: s.submittedBy,
  actedBy: s.actedBy,
  files: files.get(`SUBMISSION:${s.id}`) ?? [],
  score: s.score === null ? null : Number(s.score),
  maxScore: a.maxScore,
  comment: s.comment,
  gradedAt: s.gradedAt?.toISOString() ?? null,
  feedbackFiles: files.get(`FEEDBACK:${s.id}`) ?? [],
});
