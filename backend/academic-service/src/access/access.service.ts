import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { AuthUser } from '@tms/common';
import { isCentreRole } from '@tms/contracts';
import type { AcademicClass, ClassMember } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ClassClient, StudentClient } from './clients';
import { CopiesService } from './copies.service';

/**
 * What a viewer may see of a Class (BR-AC-03):
 * - `class`: the Class's Tutor, Staff and Admins see the whole Class;
 * - `student`: a Student, or their Parent (also in "Xem như con"), sees only that Student's part.
 */
export type ClassAccess =
  | { view: 'class'; cls: AcademicClass; canTeach: boolean }
  | { view: 'student'; cls: AcademicClass; member: ClassMember; studentId: string };

/** Vietnam is UTC+7 all year. */
const VN_OFFSET_MS = 7 * 3_600_000;

/**
 * When a Student left the Class, or null while they are in it. A withdrawn Student keeps seeing
 * their own old work, but nothing made after they left and no meeting link (BR-AC-02, BR-AC-03).
 * `leftAt` is only a date; the StudentWithdrawn event's time (`changedAt`, the member's last
 * change) is the instant, bounded by the end of that day (Vietnam time) for a member copied
 * later from class-service's Roster.
 */
export function memberUntil(member: Pick<ClassMember, 'leftAt' | 'changedAt'>): Date | null {
  if (!member.leftAt) return null;
  const endOfDay = member.leftAt.getTime() + 24 * 3_600_000 - VN_OFFSET_MS;
  return new Date(Math.min(endOfDay, member.changedAt.getTime()));
}

/** The start (Vietnam time) of the day a Student joined the Class. */
export function memberFrom(member: Pick<ClassMember, 'joinedAt'>): Date {
  return new Date(member.joinedAt.getTime() - VN_OFFSET_MS);
}

/** Relations to a Student that see the Student's own work. */
const FAMILY = new Set(['self', 'primary-parent', 'secondary-parent']);

/** Everyone outside the Roster gets 404: they never learn whether a Class exists (BR-AC-03). */
const notFound = () => new NotFoundException('class not found');

@Injectable()
export class AccessService {
  private readonly logger = new Logger(AccessService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly copies: CopiesService,
    private readonly students: StudentClient,
    private readonly classes: ClassClient,
  ) {}

  /**
   * The viewer's access to a Class. A Student or a Parent names the Student (`studentId`); the
   * Student must be the viewer or their child, and have joined the Class.
   */
  async toClass(actor: AuthUser, classId: string, studentId?: string): Promise<ClassAccess> {
    if (actor.role === 'TUTOR') {
      // The local copy answers for a Tutor of another Class without any call.
      const known = await this.prisma.academicClass.findUnique({ where: { classId } });
      if (known && known.tutorId !== actor.id) throw notFound();
    }
    const cls = await this.copies.ensureClass(classId);
    if (isCentreRole(actor.role)) {
      // The Admin may teach (BR-AU-01); Staff look after Classes but do not teach them.
      return { view: 'class', cls, canTeach: actor.role === 'ADMIN' };
    }
    if (actor.role === 'TUTOR') {
      if (cls.tutorId !== actor.id) throw notFound();
      return { view: 'class', cls, canTeach: true };
    }
    if (!studentId) throw new BadRequestException('studentId is required');
    await this.familyOf(actor, studentId);
    const member = await this.prisma.classMember.findUnique({
      where: { classId_studentId: { classId, studentId } },
    });
    if (!member) throw notFound();
    return { view: 'student', cls, member, studentId };
  }

  /** 404 unless the viewer is this Student or one of their Parents. */
  async familyOf(actor: AuthUser, studentId: string): Promise<void> {
    if (actor.role !== 'STUDENT' && actor.role !== 'PARENT') throw notFound();
    const relation = await this.students.relation(studentId, actor.id);
    if (!relation || !FAMILY.has(relation)) throw new NotFoundException('student not found');
  }

  /**
   * The Classes whose work on this Student the viewer may see: every Class of the Student for
   * the family, Staff and Admins; for a Tutor only their own Classes (404 when none).
   */
  async classesOfStudent(actor: AuthUser, studentId: string): Promise<ClassMember[]> {
    if (actor.role === 'STUDENT' || actor.role === 'PARENT') await this.familyOf(actor, studentId);
    await this.copyClassesOf(studentId);
    const members = await this.prisma.classMember.findMany({
      where: { studentId },
      orderBy: { joinedAt: 'asc' },
    });
    if (actor.role !== 'TUTOR') return members;
    const own = await this.prisma.academicClass.findMany({
      where: { classId: { in: members.map((m) => m.classId) }, tutorId: actor.id },
      select: { classId: true },
    });
    const ids = new Set(own.map((c) => c.classId));
    const mine = members.filter((m) => ids.has(m.classId));
    if (mine.length === 0) throw new NotFoundException('student not found');
    return mine;
  }

  /**
   * Copies the Student's Classes that have no complete copy yet (made before this service).
   * When class-service cannot answer, the copies already here are used.
   */
  private async copyClassesOf(studentId: string): Promise<void> {
    let classIds: string[];
    try {
      classIds = await this.classes.classesOf(studentId);
    } catch (err) {
      this.logger.warn(`classes of ${studentId} unavailable: ${(err as Error).message}`);
      return;
    }
    const synced = await this.prisma.academicClass.findMany({
      where: { classId: { in: classIds }, syncedAt: { not: null } },
      select: { classId: true },
    });
    const done = new Set(synced.map((c) => c.classId));
    for (const id of classIds.filter((c) => !done.has(c))) {
      await this.copies.ensureClass(id).catch((err) => {
        this.logger.warn(`copy of class ${id} failed: ${(err as Error).message}`);
      });
    }
  }
}
