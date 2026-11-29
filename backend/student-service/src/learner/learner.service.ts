import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { recordChange, type AuthUser } from '@tms/common';
import { isCentreRole } from '@tms/contracts';
import type { LearningProfile, PlacementSurvey, Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CurrentTutors } from '../students/class.client';
import { StudentsService, type StudentRecord } from '../students/students.service';
import type { LearningProfileBody, PlacementSurveyBody } from './learner.schemas';

/** Where a Student lives and studies is personal data: a Change record only says it changed. */
const PROFILE_PERSONAL = ['school', 'provinceCode', 'wardCode', 'country', 'timezone', 'area'];

const areaOf = (p: LearningProfile | null) =>
  !p?.areaKind
    ? null
    : p.areaKind === 'VN'
      ? { kind: 'VN' as const, provinceCode: p.provinceCode, wardCode: p.wardCode }
      : { kind: 'ABROAD' as const, country: p.country, timezone: p.timezone };

const surveyView = (s: PlacementSurvey) => ({
  id: s.id,
  subject: s.subject,
  selfLevel: s.selfLevel,
  lastScore: s.lastScore,
  weakAreas: s.weakAreas,
  goal: s.goal,
  learningRequestId: s.learningRequestId,
  submittedBy: s.submittedBy,
  actedBy: s.actedBy,
  createdAt: s.createdAt.toISOString(),
});

/**
 * The learner profile and placement surveys (docs/08 §3.2). The Student and their Parents (primary
 * or not) read and change them; when a Parent does, `actedBy` names them ("Xem như con"). Staff
 * and Admins see and change everything; a Tutor only reads, and only while teaching the Student
 * (class-service says who teaches now). Anyone else gets 404.
 */
@Injectable()
export class LearnerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly students: StudentsService,
    private readonly currentTutors: CurrentTutors,
  ) {}

  async profile(actor: AuthUser, studentId: string) {
    const student = await this.readable(actor, studentId);
    const profile = await this.prisma.learningProfile.findUnique({ where: { studentId } });
    return this.profileView(student, profile);
  }

  async saveProfile(actor: AuthUser, studentId: string, body: LearningProfileBody) {
    const student = await this.writable(actor, studentId);
    const data = {
      programme: body.programme,
      subjectLevels: body.subjectLevels as Prisma.InputJsonValue,
      goals: body.goals,
      areaKind: body.area?.kind ?? null,
      provinceCode: body.area?.kind === 'VN' ? body.area.provinceCode : null,
      wardCode: body.area?.kind === 'VN' ? body.area.wardCode : null,
      country: body.area?.kind === 'ABROAD' ? body.area.country : null,
      timezone: body.area?.kind === 'ABROAD' ? body.area.timezone : null,
      mode: body.mode,
      freeSlots: body.freeSlots as Prisma.InputJsonValue,
      updatedBy: actor.id,
      actedBy: actor.role === 'PARENT' ? actor.id : null,
    };
    const saved = await this.prisma.$transaction(async (tx) => {
      const before = await tx.learningProfile.findUnique({ where: { studentId } });
      const profile = await tx.learningProfile.upsert({
        where: { studentId },
        create: { studentId, ...data },
        update: data,
      });
      const updated = await tx.student.update({
        where: { id: studentId },
        data: { school: body.school, grade: body.grade },
      });
      await recordChange(tx, {
        action: 'learning-profile.update',
        entityType: 'LearningProfile',
        entityId: studentId,
        before: before && { ...before, school: student.school, grade: student.grade },
        after: { ...profile, school: updated.school, grade: updated.grade },
        personal: PROFILE_PERSONAL,
      });
      return { profile, student: { ...student, school: updated.school, grade: updated.grade } };
    });
    return this.profileView(saved.student, saved.profile);
  }

  async surveys(actor: AuthUser, studentId: string) {
    await this.readable(actor, studentId);
    const rows = await this.prisma.placementSurvey.findMany({
      where: { studentId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(surveyView);
  }

  async addSurvey(actor: AuthUser, studentId: string, body: PlacementSurveyBody) {
    await this.writable(actor, studentId);
    const survey = await this.prisma.$transaction(async (tx) => {
      const created = await tx.placementSurvey.create({
        data: {
          studentId,
          ...body,
          submittedBy: actor.id,
          actedBy: actor.role === 'PARENT' ? actor.id : null,
        },
      });
      await recordChange(tx, {
        action: 'placement-survey.create',
        entityType: 'PlacementSurvey',
        entityId: created.id,
        after: created,
      });
      return created;
    });
    return surveyView(survey);
  }

  /**
   * GET /internal/learners/free-slots (InternalLearnerSlotsResponse): the free weekly slots of a
   * Student the caller may read (the Student, a Parent, a Tutor teaching them now, the centre), for
   * the schedule match of the catalog and the Tutor directory (docs/10). Without `studentId` it is
   * the calling Student's own record. Anyone else, or no record: 404.
   */
  async freeSlotsFor(actor: AuthUser, studentId?: string) {
    let id = studentId;
    if (!id) {
      if (actor.role !== 'STUDENT') throw new NotFoundException('student not found');
      const own = await this.prisma.student.findFirst({
        where: { userId: actor.id, anonymisedAt: null },
        select: { id: true },
      });
      if (!own) throw new NotFoundException('student not found');
      id = own.id;
    }
    await this.readable(actor, id);
    const profile = await this.prisma.learningProfile.findUnique({ where: { studentId: id } });
    const slots = ((profile?.freeSlots ?? []) as { weekday: number; start: string; end: string }[])
      .filter((s) => s && typeof s.weekday === 'number' && s.start < s.end)
      .map((s) => ({ weekday: s.weekday, start: s.start, end: s.end }));
    return { studentId: id, slots };
  }

  // ---------------------------------------------------------------- helpers

  private profileView(student: StudentRecord, p: LearningProfile | null) {
    return {
      studentId: student.id,
      fullName: student.fullName,
      school: student.school,
      grade: student.grade,
      programme: p?.programme ?? null,
      subjectLevels: (p?.subjectLevels ?? []) as unknown[],
      goals: p?.goals ?? null,
      area: areaOf(p),
      mode: p?.mode ?? null,
      freeSlots: (p?.freeSlots ?? []) as unknown[],
      updatedBy: p?.updatedBy ?? null,
      actedBy: p?.actedBy ?? null,
      updatedAt: p?.updatedAt.toISOString() ?? null,
    };
  }

  private async readable(actor: AuthUser, studentId: string): Promise<StudentRecord> {
    const { student } = await this.students.visible(actor, studentId);
    if (actor.role === 'TUTOR') {
      // Only the Tutors of the Classes the Student is in now, not every Tutor who once taught them.
      const now = await this.currentTutors.of(studentId);
      if (!now.includes(actor.id)) throw new NotFoundException('student not found');
    }
    return student;
  }

  private async writable(actor: AuthUser, studentId: string): Promise<StudentRecord> {
    const { student, relation } = await this.students.visible(actor, studentId);
    const may =
      isCentreRole(actor.role) ||
      relation === 'self' ||
      relation === 'primary-parent' ||
      relation === 'secondary-parent';
    if (may) return student;
    // A Tutor who sees the Student reads the profile but never changes it.
    if (actor.role === 'TUTOR')
      throw new ForbiddenException('a Tutor only reads the learner profile');
    throw new NotFoundException('student not found');
  }
}
