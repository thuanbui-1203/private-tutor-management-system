/**
 * The online classroom (academic-service, docs/08 §5.1): what the API returns, Vietnamese labels
 * and the file upload. Files go up one at a time (5 MB each), then are attached by id.
 */
import { api } from './api';

export type WorkStatus = 'NOT_SUBMITTED' | 'SUBMITTED' | 'LATE' | 'RETURNED' | 'GRADED';

export const WORK_STATUS_LABEL: Record<WorkStatus, string> = {
  NOT_SUBMITTED: 'Chưa nộp',
  SUBMITTED: 'Đã nộp',
  LATE: 'Nộp muộn',
  RETURNED: 'Cần làm lại',
  GRADED: 'Đã chấm',
};
export const WORK_STATUS_TONE: Record<WorkStatus, string> = {
  NOT_SUBMITTED: 'neutral',
  SUBMITTED: 'blue',
  LATE: 'amber',
  RETURNED: 'red',
  GRADED: 'green',
};

export interface FileView {
  id: string;
  name: string;
  mime: string;
  size: number;
}

export interface ClassroomView {
  classId: string;
  tutorId: string;
  kind: 'REGULAR' | 'TRIAL';
  open: boolean;
  view: 'class' | 'student';
  canTeach: boolean;
  /** Only in the Class view; a family gets the link per Session (BR-AC-02). */
  meetingUrl: string | null;
  hasMeeting: boolean;
  members: { studentId: string; studentName: string; joinedAt: string; leftAt: string | null }[];
}

export interface SessionNoteView {
  topic: string | null;
  summary: string | null;
  homework: string | null;
  meetingUrl?: string | null;
  updatedAt: string;
}

export interface ClassSessionView {
  sessionId: string;
  startsAt: string;
  endsAt: string;
  status: string;
  joinOpensAt: string;
  meetingUrl: string | null;
  hasMeeting: boolean;
  note: SessionNoteView | null;
}

export interface MaterialView {
  id: string;
  classId: string;
  sessionId: string | null;
  title: string;
  kind: 'FILE' | 'LINK';
  url: string | null;
  note: string | null;
  file: FileView | null;
  createdAt: string;
}

export interface AssignmentView {
  id: string;
  classId: string;
  sessionId: string | null;
  title: string;
  instructions: string;
  dueAt: string;
  allowLate: boolean;
  maxScore: number;
  files: FileView[];
  createdAt: string;
  /** Class view only. */
  counts?: { members: number; submitted: number; toGrade: number; graded: number };
  /** A family's view: their own status. */
  status?: WorkStatus;
}

export interface SubmissionView {
  id: string;
  studentId: string;
  status: Exclude<WorkStatus, 'NOT_SUBMITTED'>;
  text: string | null;
  onTime: boolean;
  attempts: number;
  submittedAt: string;
  submittedBy: string;
  actedBy: string | null;
  files: FileView[];
  score: number | null;
  maxScore: number;
  comment: string | null;
  gradedAt: string | null;
  feedbackFiles: FileView[];
}

export interface AssignmentDetail extends AssignmentView {
  work: {
    studentId: string;
    studentName: string;
    left: boolean;
    status: WorkStatus;
    submission: SubmissionView | null;
  }[];
}

export interface TodoItem {
  assignmentId: string;
  classId: string;
  title: string;
  dueAt: string;
  allowLate: boolean;
  maxScore: number;
  status: WorkStatus;
  overdue: boolean;
  canSubmit: boolean;
  score: number | null;
  comment: string | null;
}

export interface TodoView {
  studentId: string;
  todo: TodoItem[];
  done: TodoItem[];
}

export interface ClassProgress {
  classId: string;
  attendance: {
    attended: number;
    total: number;
    rate: number | null;
    byStatus: Record<string, number>;
  };
  assignments: {
    total: number;
    due: number;
    onTime: number;
    submitted: number;
    onTimeRate: number | null;
  };
  scores: {
    assignmentId: string;
    title: string;
    dueAt: string;
    score: number;
    maxScore: number;
    outOfTen: number;
    comment: string | null;
  }[];
  averageScore: number | null;
  sessions: {
    sessionId: string;
    startsAt: string;
    attendance: string | null;
    topic: string | null;
    summary: string | null;
    homework: string | null;
  }[];
}

export interface ProgressView {
  studentId: string;
  month: string;
  summary: {
    attendanceRate: number | null;
    onTimeRate: number | null;
    averageScore: number | null;
    previousAverageScore: number | null;
    trend: 'UP' | 'DOWN' | 'FLAT' | null;
  };
  classes: ClassProgress[];
}

export const TREND_LABEL = { UP: 'Tăng', DOWN: 'Giảm', FLAT: 'Giữ nguyên' } as const;

/** docs/08 §5.1: 5 MB per file, at most 5 files. */
export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_FILES = 5;
export const ACCEPT =
  'image/*,application/pdf,audio/*,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.mp3,.m4a,.wav,.ogg';

/** Reads a browser File as base64 (without the data: prefix). */
function base64Of(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

/** Uploads one file; the caller attaches it by id. Refuses over 5 MB before sending. */
export async function uploadFile(file: File): Promise<FileView> {
  if (file.size > MAX_FILE_BYTES) throw new Error(`"${file.name}" lớn hơn 5 MB.`);
  const { data } = await api.post<FileView>('/academic/files', {
    name: file.name,
    contentBase64: await base64Of(file),
  });
  return data;
}

/** A percentage for a 0–1 rate, or a dash when there is nothing to count. */
export const percent = (rate: number | null) =>
  rate === null ? '—' : `${Math.round(rate * 100)}%`;

export const formatSize = (bytes: number) =>
  bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
