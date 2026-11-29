import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { todayInVietnam, type AuthUser } from '@tms/common';
import { z } from 'zod';
import { AccessService, memberFrom, memberUntil } from '../access/access.service';
import type { ClassMember } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { outOfTen } from '../classroom/assignments.service';

const DAY = 86_400_000;
/** Vietnam is UTC+7 all year (BR-SYS-02). */
const VN_OFFSET = 7 * 3_600_000;
/** The family gets the meeting link from this long before the start (BR-AC-02). */
const JOIN_EARLY_MS = 15 * 60_000;
/** The calendar shows at most this many days at once. */
export const CALENDAR_MAX_DAYS = 62;

const date = z.iso.date();
export const CalendarQuery = z
  .object({
    from: date,
    to: date,
    studentId: z.uuid().optional(),
    classId: z.uuid().optional(),
  })
  .refine((q) => q.from <= q.to, { message: 'to must not be before from', path: ['to'] })
  .refine((q) => (Date.parse(q.to) - Date.parse(q.from)) / DAY < CALENDAR_MAX_DAYS, {
    message: `at most ${CALENDAR_MAX_DAYS} days`,
    path: ['to'],
  });
export type CalendarQuery = z.infer<typeof CalendarQuery>;

export const GradesQuery = z.object({ classId: z.uuid().optional() });

/** The instant a Vietnam date starts. */
const vnStart = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) - VN_OFFSET);

const round2 = (n: number) => Math.round(n * 100) / 100;
const average = (xs: number[]) =>
  xs.length ? round2(xs.reduce((a, b) => a + b, 0) / xs.length) : null;

/**
 * Read models for the redesigned screens (docs/10): the calendar (Sessions and due dates), the
 * grades page (bảng điểm), and the Tutor's home in one call. Everything comes from this service's
 * own data and its copies; nothing calls another service per request.
 */
@Injectable()
export class ViewsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
  ) {}

  /**
   * GET /academic/calendar: Sessions and assignment due dates between two Vietnam dates. A Tutor
   * sees their Classes; a family names the Student and sees the time they were in each Class;
   * Staff name a Class (the Admin may also see the Classes they teach).
   */
  async calendar(actor: AuthUser, q: CalendarQuery) {
    const from = vnStart(q.from);
    const until = new Date(vnStart(q.to).getTime() + DAY);
    let windows: { classId: string; from: Date | null; until: Date | null; studentId?: string }[];
    if (actor.role === 'STUDENT' || actor.role === 'PARENT') {
      if (!q.studentId) throw new BadRequestException('studentId is required');
      const members = await this.access.classesOfStudent(actor, q.studentId);
      windows = members
        .filter((m) => !q.classId || m.classId === q.classId)
        .map((m) => ({
          classId: m.classId,
          from: memberFrom(m),
          until: memberUntil(m),
          studentId: m.studentId,
        }));
      if (q.classId && windows.length === 0) throw new NotFoundException('class not found');
    } else if (q.classId) {
      await this.access.toClass(actor, q.classId);
      windows = [{ classId: q.classId, from: null, until: null }];
    } else if (actor.role === 'STAFF') {
      throw new BadRequestException('classId is required');
    } else {
      const own = await this.prisma.academicClass.findMany({
        where: { tutorId: actor.id },
        select: { classId: true },
      });
      windows = own.map((c) => ({ classId: c.classId, from: null, until: null }));
    }
    const classIds = windows.map((w) => w.classId);
    const byClass = new Map(windows.map((w) => [w.classId, w]));
    const inWindow = (classId: string, at: Date) => {
      const w = byClass.get(classId)!;
      return (!w.from || at >= w.from) && (!w.until || at < w.until);
    };
    const [sessions, assignments] = await Promise.all([
      this.prisma.classSession.findMany({
        where: { classId: { in: classIds }, startsAt: { gte: from, lt: until } },
        orderBy: { startsAt: 'asc' },
      }),
      this.prisma.assignment.findMany({
        where: { classId: { in: classIds }, dueAt: { gte: from, lt: until } },
        include: q.studentId ? { submissions: { where: { studentId: q.studentId } } } : undefined,
        orderBy: { dueAt: 'asc' },
      }),
    ]);
    const events = [
      ...sessions
        .filter((s) => inWindow(s.classId, s.startsAt))
        .map((s) => ({
          kind: 'SESSION' as const,
          id: s.sessionId,
          classId: s.classId,
          startsAt: s.startsAt.toISOString(),
          endsAt: s.endsAt.toISOString(),
          status: s.status,
        })),
      ...assignments
        // A family sees an assignment given while the Student was in the Class (BR-AC-03).
        .filter((a) => inWindow(a.classId, a.createdAt))
        .map((a) => {
          const subs = (a as { submissions?: { status: string }[] }).submissions;
          return {
            kind: 'DUE' as const,
            id: a.id,
            classId: a.classId,
            title: a.title,
            dueAt: a.dueAt.toISOString(),
            ...(subs && { work: subs[0]?.status ?? 'NOT_SUBMITTED' }),
          };
        }),
    ].sort((a, b) =>
      ('startsAt' in a ? a.startsAt : a.dueAt).localeCompare(
        'startsAt' in b ? b.startsAt : b.dueAt,
      ),
    );
    return { from: q.from, to: q.to, events };
  }

  /**
   * GET /academic/students/{id}/grades: per Class the graded work of the Student with scores, the
   * average on the 10 scale, and the overall average. The family, the Student's Tutors (their
   * Classes only) and the centre.
   */
  async studentGrades(actor: AuthUser, studentId: string, classId?: string) {
    const members = (await this.access.classesOfStudent(actor, studentId)).filter(
      (m) => !classId || m.classId === classId,
    );
    if (classId && members.length === 0) throw new NotFoundException('class not found');
    const classes = [];
    for (const m of members) classes.push(await this.gradesOf(m, studentId));
    const all = classes.flatMap((c) =>
      c.items.flatMap((i) => (i.score10 === null ? [] : [i.score10])),
    );
    return { studentId, classes, average10: average(all) };
  }

  /** GET /academic/classes/{id}/grades: the whole Class, one row per member (Tutor, centre). */
  async classGrades(actor: AuthUser, classId: string) {
    // A family reads its own Student's grades (studentGrades), never the Class's sheet.
    if (actor.role === 'STUDENT' || actor.role === 'PARENT') {
      throw new NotFoundException('class not found');
    }
    const a = await this.access.toClass(actor, classId);
    if (a.view !== 'class') throw new NotFoundException('class not found');
    const [assignments, members] = await Promise.all([
      this.prisma.assignment.findMany({
        where: { classId },
        include: { submissions: true },
        orderBy: { dueAt: 'asc' },
      }),
      this.prisma.classMember.findMany({ where: { classId }, orderBy: { studentName: 'asc' } }),
    ]);
    return {
      classId,
      assignments: assignments.map((x) => ({
        id: x.id,
        title: x.title,
        dueAt: x.dueAt.toISOString(),
        maxScore: x.maxScore,
      })),
      students: members.map((m) => {
        const scores = assignments.map((x) => {
          const s = x.submissions.find((y) => y.studentId === m.studentId);
          const score = s?.status === 'GRADED' && s.score !== null ? Number(s.score) : null;
          return {
            assignmentId: x.id,
            status: s?.status ?? 'NOT_SUBMITTED',
            score,
            score10: score === null ? null : outOfTen(score, x.maxScore),
          };
        });
        return {
          studentId: m.studentId,
          studentName: m.studentName,
          left: m.leftAt !== null,
          scores,
          average10: average(scores.flatMap((s) => (s.score10 === null ? [] : [s.score10]))),
        };
      }),
    };
  }

  /**
   * GET /academic/tutor/home (docs/10): what the Tutor's home needs in one call. Today's Sessions
   * (join link, notes and Attendance done or not), work waiting to be graded, new leave requests
   * for coming Sessions and open disputes (from schedule-service's events; never a reason), and
   * one card per Class. This month's pay is billing-service's `GET /billing/payroll/work/summary`.
   */
  async tutorHome(actor: AuthUser, now = new Date()) {
    const classes = await this.prisma.academicClass.findMany({
      where: { tutorId: actor.id },
      orderBy: { changedAt: 'asc' },
    });
    const classIds = classes.map((c) => c.classId);
    const today = todayInVietnam(now);
    const dayStart = vnStart(today);
    const dayEnd = new Date(dayStart.getTime() + DAY);
    const [sessions, members, waiting, leaves, disputes, upcoming] = await Promise.all([
      this.prisma.classSession.findMany({
        where: { classId: { in: classIds }, startsAt: { gte: dayStart, lt: dayEnd } },
        orderBy: { startsAt: 'asc' },
      }),
      this.prisma.classMember.findMany({ where: { classId: { in: classIds } } }),
      this.prisma.submission.findMany({
        where: {
          status: { in: ['SUBMITTED', 'LATE'] },
          assignment: { classId: { in: classIds } },
        },
        include: { assignment: { select: { id: true, title: true, classId: true } } },
        orderBy: { submittedAt: 'asc' },
      }),
      this.prisma.leaveCopy.findMany({
        where: {
          classId: { in: classIds },
          status: { in: ['ACCEPTED', 'PENDING_PARENT'] },
          sessionStartAt: { gte: dayStart },
        },
        orderBy: { sessionStartAt: 'asc' },
      }),
      this.prisma.confirmationCopy.findMany({
        where: { classId: { in: classIds }, status: 'DISPUTED' },
        orderBy: { changedAt: 'asc' },
      }),
      this.prisma.classSession.findMany({
        where: { classId: { in: classIds }, status: 'SCHEDULED', startsAt: { gte: now } },
        orderBy: { startsAt: 'asc' },
      }),
    ]);
    const [notes, sheets] = await Promise.all([
      this.prisma.sessionNote.findMany({
        where: { sessionId: { in: sessions.map((s) => s.sessionId) } },
      }),
      this.prisma.attendanceRecord.groupBy({
        by: ['sessionId'],
        where: { sessionId: { in: sessions.map((s) => s.sessionId) } },
        _count: { _all: true },
      }),
    ]);
    const noteOf = new Map(notes.map((n) => [n.sessionId, n]));
    const taken = new Set(sheets.map((s) => s.sessionId));
    const classOf = new Map(classes.map((c) => [c.classId, c]));
    const nameOf = new Map(members.map((m) => [`${m.classId}|${m.studentId}`, m.studentName]));
    const current = (m: ClassMember) => m.leftAt === null;
    const nextOf = new Map<string, Date>();
    for (const s of upcoming) if (!nextOf.has(s.classId)) nextOf.set(s.classId, s.startsAt);
    const toGradeBy = new Map<string, number>();
    for (const w of waiting) {
      toGradeBy.set(w.assignment.classId, (toGradeBy.get(w.assignment.classId) ?? 0) + 1);
    }
    return {
      date: today,
      today: sessions.map((s) => {
        const note = noteOf.get(s.sessionId);
        return {
          sessionId: s.sessionId,
          classId: s.classId,
          startsAt: s.startsAt.toISOString(),
          endsAt: s.endsAt.toISOString(),
          status: s.status,
          joinUrl: note?.meetingUrl ?? classOf.get(s.classId)?.meetingUrl ?? null,
          joinOpensAt: new Date(s.startsAt.getTime() - JOIN_EARLY_MS).toISOString(),
          attendanceTaken: taken.has(s.sessionId),
          notesWritten: !!note?.summary,
          students: members.filter((m) => m.classId === s.classId && current(m)).length,
        };
      }),
      toGrade: {
        count: waiting.length,
        items: waiting.slice(0, 10).map((w) => ({
          submissionId: w.id,
          assignmentId: w.assignment.id,
          title: w.assignment.title,
          classId: w.assignment.classId,
          studentId: w.studentId,
          studentName: nameOf.get(`${w.assignment.classId}|${w.studentId}`) ?? null,
          status: w.status,
          submittedAt: w.submittedAt.toISOString(),
        })),
      },
      leaveRequests: {
        count: leaves.length,
        items: leaves.slice(0, 20).map((l) => ({
          leaveRequestId: l.leaveRequestId,
          sessionId: l.sessionId,
          classId: l.classId,
          studentId: l.studentId,
          studentName: nameOf.get(`${l.classId}|${l.studentId}`) ?? null,
          status: l.status,
          late: l.late,
          sessionStartAt: l.sessionStartAt.toISOString(),
          changedAt: l.changedAt.toISOString(),
        })),
      },
      disputes: {
        count: disputes.length,
        items: disputes.slice(0, 20).map((d) => ({
          confirmationId: d.confirmationId,
          sessionId: d.sessionId,
          classId: d.classId,
          studentId: d.studentId,
          studentName: nameOf.get(`${d.classId}|${d.studentId}`) ?? null,
          changedAt: d.changedAt.toISOString(),
        })),
      },
      classes: classes.map((c) => ({
        classId: c.classId,
        kind: c.kind,
        open: c.open,
        hasMeeting: !!c.meetingUrl,
        students: members.filter((m) => m.classId === c.classId && current(m)).length,
        nextSessionAt: nextOf.get(c.classId)?.toISOString() ?? null,
        toGrade: toGradeBy.get(c.classId) ?? 0,
      })),
      pay: { from: 'GET /billing/payroll/work/summary', period: today.slice(0, 7) },
    };
  }

  /** The in-app badge of a Tutor: work to grade, leave requests to note, open disputes. */
  async tutorBadge(actor: AuthUser, now = new Date()) {
    const home = await this.tutorHome(actor, now);
    const total = home.toGrade.count + home.leaveRequests.count + home.disputes.count;
    return {
      total,
      toGrade: home.toGrade.count,
      leaveRequests: home.leaveRequests.count,
      disputes: home.disputes.count,
    };
  }

  private async gradesOf(m: ClassMember, studentId: string) {
    const until = memberUntil(m);
    const rows = await this.prisma.assignment.findMany({
      where: { classId: m.classId, ...(until && { createdAt: { lt: until } }) },
      include: { submissions: { where: { studentId } } },
      orderBy: { dueAt: 'asc' },
    });
    const items = rows.map((r) => {
      const s = r.submissions[0];
      const score = s?.status === 'GRADED' && s.score !== null ? Number(s.score) : null;
      return {
        assignmentId: r.id,
        title: r.title,
        dueAt: r.dueAt.toISOString(),
        maxScore: r.maxScore,
        status: s?.status ?? 'NOT_SUBMITTED',
        score,
        score10: score === null ? null : outOfTen(score, r.maxScore),
        gradedAt: s?.gradedAt?.toISOString() ?? null,
        comment: s?.status === 'GRADED' ? s.comment : null,
      };
    });
    return {
      classId: m.classId,
      left: m.leftAt !== null,
      items,
      average10: average(items.flatMap((i) => (i.score10 === null ? [] : [i.score10]))),
    };
  }
}
