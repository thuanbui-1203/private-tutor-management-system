import { Injectable, type OnModuleInit } from '@nestjs/common';
import { Messaging, type SqlExecutor } from '@tms/common';
import type { EventEnvelope } from '@tms/contracts';
import type { Prisma } from '../generated/prisma/client';
import { StudentsService } from './students.service';

/**
 * Consumes UserRegistered: when an invited Student or Parent activates their account,
 * link Identity's users.id to the matching record by email, so X-User-Id finds them.
 * A Student who signs up on their own with a name and date of birth gets a new centre
 * Student record of their own instead (docs/08 §3.1).
 */
@Injectable()
export class UserLinker implements OnModuleInit {
  constructor(
    private readonly messaging: Messaging,
    private readonly students: StudentsService,
  ) {}

  onModuleInit(): Promise<void> {
    return this.messaging.subscribe('UserRegistered', (event, tx) => this.link(event, tx));
  }

  async link(event: EventEnvelope<'UserRegistered'>, tx: SqlExecutor): Promise<void> {
    const { userId, email, role, selfRegistered, fullName, dob } = event.data;
    // Only accepting an invitation agrees to the link. Otherwise any Tutor could attach someone
    // to a Student (and to what that gives access to) just by typing in their e-mail.
    if (selfRegistered) {
      if (role === 'STUDENT' && fullName && dob) {
        // The consumer's transaction is a Prisma interactive transaction (prismaDatabase).
        await this.students.createSelf(
          tx as unknown as Prisma.TransactionClient,
          { userId, email, fullName, dob },
          { id: userId, role: 'STUDENT' },
        );
      }
      return;
    }
    const table = role === 'STUDENT' ? 'students' : role === 'PARENT' ? 'parents' : undefined;
    if (!table) return; // Tutors and Admins have no record here
    await tx.$executeRawUnsafe(
      `UPDATE ${table} SET user_id = $1::uuid, updated_at = now()
        WHERE lower(email) = lower($2) AND user_id IS NULL`,
      userId,
      email,
    );
    // The account now has a name (and maybe a phone) here: identity copies it (docs/11 S1).
    const [linked] = await tx.$queryRawUnsafe<
      {
        full_name: string;
        phone: string | null;
        province_code: number | null;
        code_number?: string | null;
      }[]
    >(
      `SELECT full_name, phone, province_code${table === 'students' ? ', code_number' : ''}
         FROM ${table} WHERE user_id = $1::uuid ORDER BY created_at LIMIT 1`,
      userId,
    );
    if (linked) {
      await this.students.publishContact(
        tx as unknown as Prisma.TransactionClient,
        {
          userId,
          fullName: linked.full_name,
          phone: linked.phone,
          provinceCode: linked.province_code,
          codeNumber: linked.code_number ?? null,
        },
        role === 'STUDENT' ? 'STUDENT' : 'PARENT',
      );
    }
  }
}
