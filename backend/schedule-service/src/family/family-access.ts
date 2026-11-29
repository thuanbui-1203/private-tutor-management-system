import {
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { AuthUser } from '@tms/common';
import { isCentreRole, type StudentRelation } from '@tms/contracts';
import { StudentClient } from '../sessions/student.client';

/** How a Parent or Student stands to one Student, as student-service says (BR-ST-06). */
export interface FamilyMember {
  relation: Exclude<StudentRelation, 'tutor'>;
  /** The Student is under 18 today (docs/08 §3.1). */
  minor: boolean;
}

/**
 * Who in a family may do what (docs/08 §5.2): any linked Parent or the Student sees their
 * Sessions; the primary Parent answers a minor's leave request; the Student from 18, otherwise the
 * primary Parent, confirms or disputes a Session and rates the Tutor.
 */
@Injectable()
export class FamilyAccess {
  constructor(private readonly students: StudentClient) {}

  /** The viewer's place in the Student's family; 404 for anyone else (no hint the Student exists). */
  async member(actor: AuthUser, studentId: string): Promise<FamilyMember> {
    let relation: StudentRelation | null;
    try {
      relation = await this.students.relation(studentId, actor.id);
    } catch {
      throw new ServiceUnavailableException('student service unavailable; try again shortly');
    }
    if (!relation || relation === 'tutor') throw new NotFoundException('student not found');
    return { relation, minor: await this.minor(studentId) };
  }

  async minor(studentId: string): Promise<boolean> {
    try {
      return await this.students.isMinor(studentId);
    } catch {
      throw new ServiceUnavailableException('student service unavailable; try again shortly');
    }
  }

  /** The Student from 18, or the primary Parent: who confirms, disputes and rates (C6). */
  static mayConfirm(m: FamilyMember): boolean {
    return m.relation === 'primary-parent' || (m.relation === 'self' && !m.minor);
  }

  /** 403 unless the viewer may confirm for the Student. */
  async confirmer(actor: AuthUser, studentId: string): Promise<FamilyMember> {
    const m = await this.member(actor, studentId);
    if (!FamilyAccess.mayConfirm(m)) {
      throw new ForbiddenException({
        message: 'only the Student from 18, or the primary Parent, confirms a Session',
        code: 'NOT_THE_CONFIRMER',
      });
    }
    return m;
  }

  /** Centre roles see every family; Parents and Students only their own Student. */
  async mayView(actor: AuthUser, studentId: string): Promise<FamilyMember | null> {
    if (isCentreRole(actor.role)) return null;
    return this.member(actor, studentId);
  }
}
