import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { enqueueEvent, Messaging, type SqlExecutor } from '@tms/common';
import type { EventEnvelope, SessionReviewStatus } from '@tms/contracts';
import type { ConfirmationStatus, Prisma, Session } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { publishSessionChanged } from '../schedules/schedules.service';

type Tx = Prisma.TransactionClient;
const exec = (tx: Tx) => tx as unknown as SqlExecutor;
const asTx = (tx: SqlExecutor) => tx as unknown as Tx;
const HOUR = 3_600_000;

/** C6: the family has this long to confirm or dispute; then the Session confirms itself. */
export const confirmWindowHours = () => Number(process.env.SESSION_CONFIRM_WINDOW_HOURS ?? 48);

/** A confirmation that no longer holds anything up. */
export const SETTLED: ConfirmationStatus[] = ['CONFIRMED', 'AUTO_CONFIRMED', 'UPHELD', 'DISMISSED'];

/**
 * A family's dispute is with Staff (or was decided by them): from then on only the centre changes
 * that Student's Attendance, so the record Staff judge stays put (docs/08 §5.2).
 */
export const UNDER_STAFF: ConfirmationStatus[] = ['DISPUTED', 'UPHELD', 'DISMISSED'];

/** The Session's review status from its confirmations: one open dispute holds the pay (C6). */
export function reviewOf(statuses: ConfirmationStatus[]): SessionReviewStatus {
  if (statuses.includes('DISPUTED')) return 'DISPUTED';
  if (statuses.includes('PENDING')) return 'AWAITING';
  return 'CLEARED';
}

/**
 * The family's confirmation of a taught Session (docs/08 §5.2, C6). The 48-hour window opens once
 * the Session has both its Attendance and the Tutor's summary (SessionNotesRecorded, from
 * academic-service), with one confirmation per Student on the sheet. Every change of the
 * Session's overall status is published (SessionReviewChanged) so billing knows when the Tutor's
 * work may be paid.
 */
@Injectable()
export class ReviewsService implements OnModuleInit {
  private readonly logger = new Logger(ReviewsService.name);

  constructor(
    private readonly messaging: Messaging,
    private readonly prisma: PrismaService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.messaging.subscribe('SessionNotesRecorded', (e, tx) => this.onNotes(e, tx));
  }

  /** The Tutor wrote the summary: remember when, and open the window if Attendance is there. */
  async onNotes(event: EventEnvelope<'SessionNotesRecorded'>, sql: SqlExecutor): Promise<void> {
    const tx = asTx(sql);
    await this.lock(tx, event.data.sessionId);
    const s = await tx.session.findUnique({ where: { id: event.data.sessionId } });
    if (!s) {
      // academic-service only knows Sessions from our own SessionChanged, so this is a race.
      this.logger.warn(`SessionNotesRecorded for unknown session ${event.data.sessionId}`);
      return;
    }
    if (s.notesAt) return;
    const at = new Date(event.occurredAt);
    const noted = await tx.session.update({ where: { id: s.id }, data: { notesAt: at } });
    // tutor-service needs when the notes came (NOTES_MISSING, docs/11 §5).
    const present = await tx.attendance.findMany({
      where: { sessionId: s.id, status: { in: ['PRESENT', 'LATE'] } },
      select: { studentId: true },
    });
    await publishSessionChanged(
      tx,
      noted,
      present.map((r) => r.studentId),
    );
    await this.open(tx, noted, at);
  }

  /**
   * Opens the window when both halves are there, from `at`; on later saves of the sheet, adds a
   * confirmation for a Student who was not on it yet. Sessions taught before P6 (CLEARED without
   * any confirmation) are left alone. Runs in the caller's transaction, with the Session locked.
   */
  async open(tx: Tx, s: Session, at: Date): Promise<void> {
    if (!s.notesAt) return;
    const sheet = await tx.attendance.findMany({
      where: { sessionId: s.id },
      select: { studentId: true },
    });
    if (sheet.length === 0) return;
    if (
      s.reviewStatus !== null &&
      (await tx.sessionConfirmation.count({ where: { sessionId: s.id } })) === 0
    ) {
      return;
    }
    await tx.sessionConfirmation.createMany({
      data: sheet.map(({ studentId }) => ({
        sessionId: s.id,
        classId: s.classId,
        tutorId: s.tutorId,
        studentId,
        openedAt: at,
        dueAt: new Date(at.getTime() + confirmWindowHours() * HOUR),
      })),
      skipDuplicates: true,
    });
    await this.refresh(tx, s);
  }

  /**
   * The Tutor corrected these Students' Attendance after the window opened: their family checks
   * again (C6). A confirmation already answered goes back to PENDING and every one of them gets a
   * fresh 48 hours, so a change after the family confirmed never reaches the pay unseen. The
   * caller refreshes the Session's review status (`open`). Returns the Students reopened.
   */
  async reopen(tx: Tx, sessionId: string, studentIds: string[], at: Date): Promise<string[]> {
    if (studentIds.length === 0) return [];
    const rows = await tx.sessionConfirmation.findMany({
      where: {
        sessionId,
        studentId: { in: studentIds },
        status: { in: ['PENDING', 'CONFIRMED', 'AUTO_CONFIRMED'] },
      },
      select: { studentId: true },
    });
    if (rows.length === 0) return [];
    await tx.sessionConfirmation.updateMany({
      where: { sessionId, studentId: { in: rows.map((r) => r.studentId) } },
      data: {
        status: 'PENDING',
        openedAt: at,
        dueAt: new Date(at.getTime() + confirmWindowHours() * HOUR),
        respondedBy: null,
        respondedAt: null,
      },
    });
    return rows.map((r) => r.studentId);
  }

  /**
   * Publishes SessionConfirmationChanged (docs/10) for each confirmation of the Session whose
   * status or deadline changed since it was last published, whatever path changed it. Runs in
   * the caller's transaction, with the Session locked.
   */
  async announce(tx: Tx, sessionId: string, at = new Date()): Promise<void> {
    const changed = await tx.$queryRawUnsafe<
      { id: string; class_id: string; student_id: string; status: string; due_at: Date }[]
    >(
      `SELECT id::text, class_id::text, student_id::text, status::text, due_at
         FROM session_confirmations
        WHERE session_id = $1::uuid
          AND (announced_status IS DISTINCT FROM status OR announced_due IS DISTINCT FROM due_at)`,
      sessionId,
    );
    for (const c of changed) {
      await enqueueEvent(exec(tx), 'SessionConfirmationChanged', {
        confirmationId: c.id,
        sessionId,
        classId: c.class_id,
        studentId: c.student_id,
        status: c.status as ConfirmationStatus,
        dueAt: c.due_at.toISOString(),
        changedAt: at.toISOString(),
      });
    }
    if (changed.length > 0) {
      await tx.$executeRawUnsafe(
        `UPDATE session_confirmations SET announced_status = status, announced_due = due_at
          WHERE id = ANY($1::uuid[])`,
        changed.map((c) => c.id),
      );
    }
  }

  /** Recomputes the Session's review status; publishes SessionReviewChanged when it changed. */
  async refresh(tx: Tx, s: Pick<Session, 'id' | 'classId' | 'reviewStatus'>): Promise<void> {
    await this.announce(tx, s.id);
    const rows = await tx.sessionConfirmation.findMany({
      where: { sessionId: s.id },
      select: { status: true },
    });
    const status = reviewOf(rows.map((r) => r.status));
    if (status === s.reviewStatus) return;
    await tx.session.update({ where: { id: s.id }, data: { reviewStatus: status } });
    await enqueueEvent(exec(tx), 'SessionReviewChanged', {
      sessionId: s.id,
      classId: s.classId,
      status,
    });
  }

  /** Hourly (C6): confirmations still PENDING after 48 hours confirm themselves. */
  async autoConfirm(now = new Date()): Promise<number> {
    const due = await this.prisma.sessionConfirmation.findMany({
      where: { status: 'PENDING', dueAt: { lte: now } },
      select: { sessionId: true },
      distinct: ['sessionId'],
    });
    let done = 0;
    for (const { sessionId } of due) {
      done += await this.prisma.$transaction(async (tx) => {
        await this.lock(tx, sessionId);
        const { count } = await tx.sessionConfirmation.updateMany({
          where: { sessionId, status: 'PENDING', dueAt: { lte: now } },
          data: { status: 'AUTO_CONFIRMED', respondedAt: now },
        });
        const s = await tx.session.findUniqueOrThrow({ where: { id: sessionId } });
        await this.refresh(tx, s);
        return count;
      });
    }
    return done;
  }

  lock(tx: Tx, sessionId: string) {
    return tx.$executeRawUnsafe('SELECT 1 FROM sessions WHERE id = $1::uuid FOR UPDATE', sessionId);
  }
}
