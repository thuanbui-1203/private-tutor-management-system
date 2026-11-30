/**
 * Types of the TimGiaSu read models (docs/10 §2, docs/02): the Tutor's home, the activity
 * timeline, the in-app badge, the calendar, the grades page and the listed price list.
 */
import type { WorkStatus } from './academic';
import type { ClassMode } from './discovery';

export interface TutorHome {
  date: string;
  today: {
    sessionId: string;
    classId: string;
    startsAt: string;
    endsAt: string;
    status: string;
    joinUrl: string | null;
    joinOpensAt: string;
    attendanceTaken: boolean;
    notesWritten: boolean;
    students: number;
  }[];
  toGrade: {
    count: number;
    items: {
      submissionId: string;
      assignmentId: string;
      title: string;
      classId: string;
      studentId: string;
      studentName: string | null;
      status: WorkStatus;
      submittedAt: string;
    }[];
  };
  leaveRequests: {
    count: number;
    items: {
      leaveRequestId: string;
      sessionId: string;
      classId: string;
      studentId: string;
      studentName: string | null;
      status: string;
      late: boolean;
      sessionStartAt: string;
      changedAt: string;
    }[];
  };
  disputes: {
    count: number;
    items: {
      confirmationId: string;
      sessionId: string;
      classId: string;
      studentId: string;
      studentName: string | null;
      changedAt: string;
    }[];
  };
  classes: {
    classId: string;
    kind: 'REGULAR' | 'TRIAL';
    open: boolean;
    hasMeeting: boolean;
    students: number;
    nextSessionAt: string | null;
    toGrade: number;
  }[];
}

export interface WorkSummary {
  period: string;
  sessions: number;
  total: number;
  paid: number;
  inRun: number;
  payable: number;
  waiting: number;
  disputed: number;
  withoutRate: number;
}

export type ActivityKind =
  | 'SESSION_HELD'
  | 'SESSION_NOTE'
  | 'MATERIAL'
  | 'ASSIGNMENT'
  | 'GRADED'
  | 'RETURNED'
  | 'LEAVE'
  | 'CONFIRMATION';

export interface ActivityItem {
  id: string;
  kind: ActivityKind;
  classId: string;
  forClass: boolean;
  occurredAt: string;
  data: Record<string, unknown>;
  read: boolean;
}

export interface ActivityPage {
  studentId: string;
  items: ActivityItem[];
  nextCursor: string | null;
  unread: number;
}

export interface FamilyBadge {
  total: number;
  students: { studentId: string; unread: number }[];
}

export interface TutorBadge {
  total: number;
  toGrade: number;
  leaveRequests: number;
  disputes: number;
}

export type CalendarEvent =
  | {
      kind: 'SESSION';
      id: string;
      classId: string;
      startsAt: string;
      endsAt: string;
      status: string;
    }
  | {
      kind: 'DUE';
      id: string;
      classId: string;
      title: string;
      dueAt: string;
      work?: WorkStatus;
    };

export interface CalendarView {
  from: string;
  to: string;
  events: CalendarEvent[];
}

export interface GradeItem {
  assignmentId: string;
  title: string;
  dueAt: string;
  maxScore: number;
  status: WorkStatus;
  score: number | null;
  score10: number | null;
  gradedAt: string | null;
  comment: string | null;
}

export interface StudentGrades {
  studentId: string;
  classes: { classId: string; left: boolean; items: GradeItem[]; average10: number | null }[];
  average10: number | null;
}

export interface ClassGrades {
  classId: string;
  assignments: { id: string; title: string; dueAt: string; maxScore: number }[];
  students: {
    studentId: string;
    studentName: string;
    left: boolean;
    scores: {
      assignmentId: string;
      status: WorkStatus;
      score: number | null;
      score10: number | null;
    }[];
    average10: number | null;
  }[];
}

export interface PriceRow {
  id: string;
  subject: string;
  gradeFrom: number;
  gradeTo: number;
  mode: ClassMode;
  feeType: 'PER_SESSION' | 'MONTHLY';
  amount: number;
  effectiveFrom: string;
  state?: 'CURRENT' | 'UPCOMING' | 'PAST';
}

export interface PriceList {
  asOf: string;
  items: PriceRow[];
  upcoming?: PriceRow[];
}

export interface SlotMatch {
  matched: number;
  total: number;
}

/** "Khớp x/y khung giờ" (docs/10 2.4). */
export const matchText = (m: SlotMatch) => `Khớp ${m.matched}/${m.total} khung giờ`;

/** The `slots` query of a free-slot list: `1@18:00-20:00,3@19:00-21:00`. */
export const slotsParam = (slots: { weekday: number; start: string; end: string }[]) =>
  slots.map((s) => `${s.weekday}@${s.start}-${s.end}`).join(',');

/** A Vietnam date (YYYY-MM-DD) of an instant. */
export const vnDate = (iso: string) =>
  new Date(Date.parse(iso) + 7 * 3_600_000).toISOString().slice(0, 10);

/** HH:MM in Vietnam time. */
export const vnTime = (iso: string) =>
  new Date(Date.parse(iso) + 7 * 3_600_000).toISOString().slice(11, 16);

const norm = (s: string) => s.normalize('NFC').trim().toLocaleLowerCase('vi');

/**
 * The centre's listed price of a Class (docs/10 2.1): the current row for its subject and mode
 * whose grade range covers all of the Class's grades; per Session before monthly. Null when the
 * centre lists no price for it, or the Class spans grades priced differently.
 */
export function listedPriceFor(
  rows: PriceRow[],
  c: { subject: string; gradeFrom: number | null; gradeTo: number | null; mode: ClassMode | null },
): PriceRow | null {
  if (!c.subject.trim() || c.gradeFrom === null || c.gradeTo === null || !c.mode) return null;
  const fits = rows.filter(
    (r) =>
      norm(r.subject) === norm(c.subject) &&
      r.mode === c.mode &&
      r.gradeFrom <= c.gradeFrom! &&
      c.gradeTo! <= r.gradeTo,
  );
  return fits.find((r) => r.feeType === 'PER_SESSION') ?? fits[0] ?? null;
}
