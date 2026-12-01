import { ConflictException } from '@nestjs/common';
import { pickCodeNumber, studentCode, yearDigits } from '@tms/contracts';
import type { Prisma } from '../generated/prisma/client';

type Tx = Prisma.TransactionClient;

/** How many times a number is drawn again when another Student took it meanwhile. */
const ATTEMPTS = 5;

/**
 * Gives a new Student their code HS.<YY><XXX> (docs/11 §2): YY = the year the record is created,
 * XXX random among the free numbers of that year. The UNIQUE index settles a race; a savepoint
 * keeps the caller's transaction alive so the loser draws again. 1000 Students a year at most.
 */
export async function assignStudentCode(
  tx: Tx,
  studentId: string,
  now = new Date(),
): Promise<string> {
  const yy = yearDigits(now);
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const taken = await tx.student.findMany({
      where: { codeNumber: { startsWith: yy } },
      select: { codeNumber: true },
    });
    const number = pickCodeNumber(yy, new Set(taken.map((t) => t.codeNumber!)));
    if (!number) {
      throw new ConflictException({
        message: `all 1000 student codes of 20${yy} are taken`,
        code: 'STUDENT_CODES_EXHAUSTED',
      });
    }
    await tx.$executeRawUnsafe('SAVEPOINT student_code');
    try {
      await tx.$executeRawUnsafe(
        'UPDATE students SET code_number = $2 WHERE id = $1::uuid',
        studentId,
        number,
      );
      await tx.$executeRawUnsafe('RELEASE SAVEPOINT student_code');
      return studentCode(number);
    } catch (err) {
      await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT student_code');
      if (!/code_number|unique/i.test(String((err as Error).message))) throw err;
    }
  }
  throw new ConflictException('could not draw a free student code; try again');
}

/** `HS.<YYXXX>`, or null for a record without a number yet. */
export const codeOfStudent = (s: { codeNumber?: string | null }) =>
  s.codeNumber ? studentCode(s.codeNumber) : null;
