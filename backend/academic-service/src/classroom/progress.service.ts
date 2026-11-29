import { Injectable, NotFoundException } from '@nestjs/common';
import { currentPeriod, nextPeriod, type AuthUser } from '@tms/common';
import { AccessService, memberFrom, memberUntil } from '../access/access.service';
import type { ClassMember } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { outOfTen } from './assignments.service';

const ATTENDED = new Set(['PRESENT', 'LATE']);
const round = (n: number) => Math.round(n * 100) / 100;
const avg = (xs: number[]) => (xs.length ? round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
/** The instant a month starts in Vietnam. */
const vnStart = (month: string) => new Date(`${month}-01T00:00:00+07:00`);
const previousPeriod = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
};

/**
 * Progress and the monthly report (docs/08 §5.1): attendance rate from the Attendance events,
 * on-time rate of the Assignments due that month, scores on a 0–10 scale and their trend against
 * the month before, and the Tutor's notes after each Session.
 */
@Injectable()
export class ProgressService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
  ) {}

  async report(
    actor: AuthUser,
    studentId: string,
    q: { month?: string; classId?: string },
    now = new Date(),
  ) {
    let members = await this.access.classesOfStudent(actor, studentId);
    if (q.classId) {
      members = members.filter((m) => m.classId === q.classId);
      if (members.length === 0) throw new NotFoundException('class not found');
    }
    const month = q.month ?? currentPeriod(now);
    const classes = [];
    for (const m of members) classes.push(await this.ofClass(m, studentId, month, now));
    const scores = classes.flatMap((c) => c.scores.map((s) => s.outOfTen));
    const before = await this.scoresIn(
      members.map((m) => m.classId),
      studentId,
      previousPeriod(month),
    );
    const average = avg(scores);
    const previousAverage = avg(before);
    const attendance = classes.reduce(
      (t, c) => ({
        attended: t.attended + c.attendance.attended,
        total: t.total + c.attendance.total,
      }),
      { attended: 0, total: 0 },
    );
    const work = classes.reduce(
      (t, c) => ({ onTime: t.onTime + c.assignments.onTime, due: t.due + c.assignments.due }),
      { onTime: 0, due: 0 },
    );
    return {
      studentId,
      month,
      summary: {
        attendanceRate: attendance.total ? round(attendance.attended / attendance.total) : null,
        onTimeRate: work.due ? round(work.onTime / work.due) : null,
        averageScore: average,
        previousAverageScore: previousAverage,
        trend:
          average === null || previousAverage === null
            ? null
            : average - previousAverage >= 0.5
              ? 'UP'
              : previousAverage - average >= 0.5
                ? 'DOWN'
                : 'FLAT',
      },
      classes,
    };
  }

  /** Only what happened while the Student was in the Class counts (BR-AC-03). */
  private async ofClass(member: ClassMember, studentId: string, month: string, now: Date) {
    const classId = member.classId;
    const from = vnStart(month);
    const to = vnStart(nextPeriod(month));
    const until = memberUntil(member);
    const records = await this.prisma.attendanceRecord.findMany({
      where: {
        classId,
        studentId,
        date: {
          gte: new Date(`${month}-01T00:00:00Z`),
          lt: new Date(`${nextPeriod(month)}-01T00:00:00Z`),
        },
      },
      orderBy: { date: 'asc' },
    });
    const byStatus: Record<string, number> = { PRESENT: 0, LATE: 0, EXCUSED: 0, ABSENT: 0 };
    for (const r of records) byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
    const attended = records.filter((r) => ATTENDED.has(r.status)).length;

    const assignments = await this.prisma.assignment.findMany({
      where: {
        classId,
        dueAt: { gte: from, lt: to },
        ...(until && { createdAt: { lt: until } }),
      },
      include: { submissions: { where: { studentId } } },
      orderBy: { dueAt: 'asc' },
    });
    // The on-time rate counts only Assignments already due.
    const due = assignments.filter((a) => a.dueAt <= now);
    const onTime = due.filter((a) => a.submissions[0]?.onTime).length;
    const scores = assignments
      .filter((a) => a.submissions[0]?.status === 'GRADED')
      .map((a) => {
        const score = Number(a.submissions[0].score);
        return {
          assignmentId: a.id,
          title: a.title,
          dueAt: a.dueAt.toISOString(),
          score,
          maxScore: a.maxScore,
          outOfTen: outOfTen(score, a.maxScore),
          comment: a.submissions[0].comment,
        };
      });

    const sessions = await this.prisma.classSession.findMany({
      where: {
        classId,
        AND: [
          { startsAt: { gte: from, lt: to } },
          { startsAt: { gte: memberFrom(member), ...(until && { lt: until }) } },
        ],
      },
      orderBy: { startsAt: 'asc' },
    });
    const notes = await this.prisma.sessionNote.findMany({
      where: { sessionId: { in: sessions.map((s) => s.sessionId) } },
    });
    const noteOf = new Map(notes.map((n) => [n.sessionId, n]));
    const statusOf = new Map(records.map((r) => [r.sessionId, r.status]));

    return {
      classId,
      attendance: {
        attended,
        total: records.length,
        rate: records.length ? round(attended / records.length) : null,
        byStatus,
      },
      assignments: {
        total: assignments.length,
        due: due.length,
        onTime,
        submitted: due.filter((a) => a.submissions.length > 0).length,
        onTimeRate: due.length ? round(onTime / due.length) : null,
      },
      scores,
      averageScore: avg(scores.map((s) => s.outOfTen)),
      sessions: sessions
        .filter((s) => noteOf.has(s.sessionId) || statusOf.has(s.sessionId))
        .map((s) => {
          const n = noteOf.get(s.sessionId);
          return {
            sessionId: s.sessionId,
            startsAt: s.startsAt.toISOString(),
            attendance: statusOf.get(s.sessionId) ?? null,
            topic: n?.topic ?? null,
            summary: n?.summary ?? null,
            homework: n?.homework ?? null,
          };
        }),
    };
  }

  private async scoresIn(classIds: string[], studentId: string, month: string) {
    const rows = await this.prisma.assignment.findMany({
      where: {
        classId: { in: classIds },
        dueAt: { gte: vnStart(month), lt: vnStart(nextPeriod(month)) },
      },
      include: { submissions: { where: { studentId, status: 'GRADED' } } },
    });
    return rows
      .filter((a) => a.submissions.length)
      .map((a) => outOfTen(Number(a.submissions[0].score), a.maxScore));
  }
}
