'use client';
/**
 * The online classroom (docs/08 §5.1): the Tutor's workspace (meeting link, Session notes,
 * materials, assignments and grading) and the family's side (to-do with due dates, handing work
 * in, grades and feedback, the Class's notes and materials). Who sees what is the API's call
 * (BR-AC-03); these screens only show what comes back.
 */
import Link from 'next/link';
import {
  CalendarCheck,
  CalendarRange,
  ClipboardCheck,
  FileText,
  GraduationCap,
  ListChecks,
  NotebookPen,
  Settings2,
  Users,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { hueOf } from '@/components/course-card';
import { useClassNames, useFamily } from '@/components/family';
import {
  ActionButton,
  Badge,
  Confirm,
  DateTime,
  Empty,
  EmptyState,
  ErrorBox,
  Field,
  Loaded,
  Notice,
  TabPanel,
  Tabs,
  useLoad,
} from '@/components/ui';
import {
  ACCEPT,
  MAX_FILES,
  WORK_STATUS_LABEL,
  WORK_STATUS_TONE,
  formatSize,
  uploadFile,
  type AssignmentDetail,
  type AssignmentView,
  type ClassSessionView,
  type ClassroomView,
  type FileView,
  type MaterialView,
  type SubmissionView,
  type TodoItem,
  type TodoView,
  type WorkStatus,
} from '@/lib/academic';
import { api, describeError, downloadFile } from '@/lib/api';
import { addDays, formatDate, formatDateTime, mondayOf, todayVn, weekdayOf } from '@/lib/format';
import { vnDate, type ClassGrades } from '@/lib/timgiasu';
import { SESSION_STATUS_LABEL } from '@/lib/labels';
import type { SessionStatus } from '@/lib/types';

const academicErrors = {
  404: 'Không tìm thấy (có thể bạn không thuộc lớp này).',
  413: 'Tệp lớn hơn 5 MB.',
  507: 'Kho tệp của trung tâm đã đầy. Hãy dán liên kết thay cho tệp.',
};
const errorText = (err: unknown) =>
  err instanceof Error && !('status' in err) ? err.message : describeError(err, academicErrors);

export const WorkBadge = ({ status }: { status: WorkStatus }) => (
  <Badge tone={WORK_STATUS_TONE[status]}>{WORK_STATUS_LABEL[status]}</Badge>
);

/** Files as download buttons (`studentId` for a family viewer). */
export function FileLinks({ files, studentId }: { files: FileView[]; studentId?: string }) {
  const [error, setError] = useState('');
  if (files.length === 0) return null;
  return (
    <>
      <ul className="stack" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
        {files.map((f) => (
          <li key={f.id}>
            <button
              type="button"
              className="link"
              onClick={() =>
                downloadFile(
                  `/academic/files/${f.id}${studentId ? `?studentId=${studentId}` : ''}`,
                  f.name,
                ).catch((err) => setError(errorText(err)))
              }
            >
              {f.name}
            </button>{' '}
            <span className="hint">({formatSize(f.size)})</span>
          </li>
        ))}
      </ul>
      <ErrorBox error={error} />
    </>
  );
}

/** Picks files and uploads each at once (5 MB each, at most `max`). */
export function FilePicker({
  label,
  files,
  onChange,
  max = MAX_FILES,
}: {
  label: string;
  files: FileView[];
  onChange(files: FileView[]): void;
  max?: number;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  async function pick(list: FileList | null) {
    setError('');
    const chosen = Array.from(list ?? []);
    if (files.length + chosen.length > max) {
      setError(`Tối đa ${max} tệp.`);
      return;
    }
    setBusy(true);
    const added: FileView[] = [];
    try {
      for (const f of chosen) added.push(await uploadFile(f));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
      onChange([...files, ...added]);
      if (input.current) input.current.value = '';
    }
  }
  return (
    <div className="stack">
      <Field
        label={label}
        hint={`Ảnh, PDF, Word, Excel, PowerPoint hoặc âm thanh; mỗi tệp tối đa 5 MB, tối đa ${max} tệp.`}
      >
        <input
          ref={input}
          type="file"
          multiple={max > 1}
          accept={ACCEPT}
          disabled={busy || files.length >= max}
          onChange={(e) => void pick(e.target.files)}
        />
      </Field>
      {busy && <p className="hint">Đang tải tệp lên…</p>}
      {files.length > 0 && (
        <ul style={{ margin: 0 }}>
          {files.map((f) => (
            <li key={f.id}>
              {f.name} <span className="hint">({formatSize(f.size)})</span>{' '}
              <button
                type="button"
                className="link"
                onClick={() => onChange(files.filter((x) => x.id !== f.id))}
              >
                Bỏ
              </button>
            </li>
          ))}
        </ul>
      )}
      <ErrorBox error={error} />
    </div>
  );
}

/** "Vào lớp": a link that opens from 15 minutes before the start (BR-AC-02). */
function JoinButton({ s }: { s: ClassSessionView }) {
  if (!s.hasMeeting) return null;
  if (!s.meetingUrl)
    return <span className="hint">Link vào lớp mở lúc {formatDateTime(s.joinOpensAt)}</span>;
  return (
    <a className="btn primary small" href={s.meetingUrl} target="_blank" rel="noreferrer noopener">
      Vào lớp
    </a>
  );
}

const sessionLabel = (status: string) => SESSION_STATUS_LABEL[status as SessionStatus] ?? status;

// ---------------------------------------------------------------- the Tutor's workspace

type RoomTab = 'weeks' | 'students' | 'grades' | 'setup';

/**
 * The Tutor's class page (docs/10 G3), organised like a course page: week by week (Sessions with
 * their notes and Attendance, materials, assignments), the Students, the grades, and the class
 * settings (meeting link, adding materials and assignments).
 */
export function TutorClassroom({ classId, className }: { classId: string; className?: string }) {
  const room = useLoad(() => api.get<ClassroomView>(`/academic/classes/${classId}`), [classId]);
  const [tab, setTab] = useState<RoomTab>('weeks');
  return (
    <Loaded state={room}>
      {(r) => (
        <>
          <div
            className="class-hero"
            style={{ ['--hue' as string]: hueOf(classId) } as React.CSSProperties}
          >
            <div>
              <p className="class-kicker">{r.kind === 'TRIAL' ? 'Lớp học thử' : 'Lớp học'}</p>
              <h1>{className ?? 'Lớp học'}</h1>
              <div className="meta on-dark">
                <span>
                  <Users size={14} aria-hidden="true" />
                  {r.members.filter((m) => !m.leftAt).length} học sinh
                </span>
                <span>{r.hasMeeting ? 'Có link phòng học online' : 'Chưa có link phòng học'}</span>
              </div>
            </div>
            <div className="row">
              <Link className="btn secondary small on-dark" href={`/tutor/classes/${classId}`}>
                Thông tin lớp
              </Link>
              <Link className="btn secondary small on-dark" href="/tutor/calendar">
                Lịch tháng
              </Link>
            </div>
          </div>
          {!r.open && <Notice tone="warning">Lớp đã đóng: chỉ còn xem.</Notice>}
          {!r.canTeach && (
            <Notice>
              Bạn đang xem lớp với vai trò Giáo vụ: chỉ gia sư của lớp mới giao bài, chấm bài.
            </Notice>
          )}
          <Tabs
            label="Trang lớp"
            value={tab}
            onChange={setTab}
            tabs={[
              { key: 'weeks', label: 'Theo tuần', icon: CalendarRange },
              { key: 'students', label: 'Học sinh', icon: Users },
              { key: 'grades', label: 'Điểm', icon: GraduationCap },
              { key: 'setup', label: 'Quản lý lớp', icon: Settings2 },
            ]}
          />
          <TabPanel id={tab}>
            {tab === 'weeks' && <WeeksView room={r} />}
            {tab === 'students' && <StudentsTab room={r} />}
            {tab === 'grades' && <GradesTab classId={classId} />}
            {tab === 'setup' && (
              <>
                <MeetingSection room={r} onSaved={room.reload} />
                <SessionsSection room={r} />
                <MaterialsSection room={r} />
                <AssignmentsSection room={r} />
              </>
            )}
          </TabPanel>
        </>
      )}
    </Loaded>
  );
}

/** Monday (Vietnam calendar date) of the week of an instant. */
const weekOf = (iso: string) => mondayOf(vnDate(iso));

interface Week {
  sessions: ClassSessionView[];
  materials: MaterialView[];
  assignments: AssignmentView[];
}

/** The class week by week, newest first; this week and its neighbours open by themselves. */
function WeeksView({ room }: { room: ClassroomView }) {
  const data = useLoad(
    () =>
      Promise.all([
        api.get<ClassSessionView[]>(`/academic/classes/${room.classId}/sessions`),
        api.get<MaterialView[]>(`/academic/classes/${room.classId}/materials`),
        api.get<AssignmentView[]>(`/academic/classes/${room.classId}/assignments`),
      ]),
    [room.classId],
  );
  const [editing, setEditing] = useState<string | null>(null);
  const [showLater, setShowLater] = useState(false);
  // The course index (Moodle's course-index drawer): open a week and scroll to it; a week still
  // behind "Hiện n tuần sau" is shown first, then opened once it is rendered.
  const pending = useRef<string | null>(null);
  const openWeek = (w: string) => {
    const el = document.getElementById(`w-${w}`) as HTMLDetailsElement | null;
    if (!el) return false;
    el.open = true;
    el.scrollIntoView({ block: 'start' });
    el.querySelector('summary')?.focus();
    return true;
  };
  useEffect(() => {
    if (pending.current && openWeek(pending.current)) pending.current = null;
  }, [showLater]);
  const thisWeek = mondayOf(todayVn());
  // Attendance and the meeting link make sense from 15 minutes before a Session.
  const [now] = useState(() => Date.now());
  const started = (s: ClassSessionView) => Date.parse(s.startsAt) - 15 * 60_000 <= now;
  return (
    <Loaded state={data}>
      {([sessions, materials, assignments]) => {
        const weeks = new Map<string, Week>();
        const at = (w: string) => {
          let x = weeks.get(w);
          if (!x) weeks.set(w, (x = { sessions: [], materials: [], assignments: [] }));
          return x;
        };
        for (const s of sessions) at(weekOf(s.startsAt)).sessions.push(s);
        for (const m of materials) at(weekOf(m.createdAt)).materials.push(m);
        for (const a of assignments) at(weekOf(a.dueAt)).assignments.push(a);
        // Oldest first, like a course page; weeks more than two ahead wait behind a button.
        const all = [...weeks.keys()].sort();
        const horizon = addDays(thisWeek, 14);
        const order = showLater ? all : all.filter((w) => w <= horizon);
        const later = all.length - order.length;
        if (all.length === 0)
          return (
            <EmptyState icon={CalendarRange} title="Lớp chưa có buổi học, tài liệu hay bài tập">
              Lịch học do trung tâm xếp; tài liệu và bài tập thêm ở tab Quản lý lớp.
            </EmptyState>
          );
        return (
          <div className="course-layout">
            <nav className="course-index" aria-label="Mục lục lớp">
              <span className="course-index-title">Mục lục</span>
              <ol>
                {all.map((w) => {
                  const x = weeks.get(w)!;
                  const n = x.sessions.length + x.materials.length + x.assignments.length;
                  return (
                    <li key={w}>
                      <button
                        type="button"
                        className={w === thisWeek ? 'current' : undefined}
                        aria-current={w === thisWeek ? 'date' : undefined}
                        onClick={() => {
                          if (openWeek(w)) return;
                          pending.current = w;
                          setShowLater(true);
                        }}
                      >
                        <span>
                          {formatDate(w).slice(0, 5)} – {formatDate(addDays(w, 6)).slice(0, 5)}
                        </span>
                        <span className="hint">{w === thisWeek ? 'Tuần này' : `${n} mục`}</span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </nav>
            <div aria-label="Nội dung buổi học" role="region" className="course-weeks">
              {order.map((w) => {
                const x = weeks.get(w)!;
                const current = w === thisWeek;
                const near = Math.abs(Date.parse(w) - Date.parse(thisWeek)) <= 7 * 86_400_000;
                return (
                  <details
                    key={w}
                    id={`w-${w}`}
                    className={`week${current ? ' current' : ''}`}
                    open={near}
                  >
                    <summary>
                      <span>
                        Tuần {formatDate(w).slice(0, 5)} – {formatDate(addDays(w, 6))}
                        {current && <span className="badge violet">Tuần này</span>}
                      </span>
                      <span className="hint">
                        {x.sessions.length} buổi · {x.materials.length} tài liệu ·{' '}
                        {x.assignments.length} bài tập
                      </span>
                    </summary>
                    <div className="week-body">
                      {[...x.sessions]
                        .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
                        .map((s) => (
                          <article
                            key={s.sessionId}
                            id={`s-${s.sessionId}`}
                            className="activity-row"
                            aria-label={`Buổi ${formatDateTime(s.startsAt)}`}
                          >
                            <CalendarCheck size={20} aria-hidden="true" />
                            <div className="grow stack">
                              <div className="row between">
                                <b>
                                  {weekdayOf(vnDate(s.startsAt))} {formatDateTime(s.startsAt)}
                                </b>
                                <Badge
                                  tone={
                                    s.status === 'COMPLETED'
                                      ? 'green'
                                      : s.status === 'CANCELLED'
                                        ? 'red'
                                        : 'violet'
                                  }
                                >
                                  {sessionLabel(s.status)}
                                </Badge>
                              </div>
                              {editing === s.sessionId ? (
                                <NoteForm
                                  s={s}
                                  onDone={() => {
                                    setEditing(null);
                                    data.reload();
                                  }}
                                />
                              ) : s.note ? (
                                <NoteText note={s.note} />
                              ) : (
                                <p className="hint">Chưa ghi nội dung buổi.</p>
                              )}
                              {room.canTeach && editing !== s.sessionId && (
                                <div className="row">
                                  {started(s) && s.status !== 'CANCELLED' && (
                                    <Link
                                      className="btn secondary small"
                                      href={`/tutor/sessions/${s.sessionId}/attendance`}
                                    >
                                      <ClipboardCheck size={16} aria-hidden="true" />
                                      Điểm danh
                                    </Link>
                                  )}
                                  <button
                                    type="button"
                                    className="btn secondary small"
                                    onClick={() => setEditing(s.sessionId)}
                                  >
                                    <NotebookPen size={16} aria-hidden="true" />
                                    {s.note ? 'Sửa nội dung' : 'Ghi nội dung buổi'}
                                  </button>
                                  {started(s) && s.status !== 'CANCELLED' && <JoinButton s={s} />}
                                </div>
                              )}
                            </div>
                          </article>
                        ))}
                      {x.materials.map((m) => (
                        <div key={m.id} className="activity-row">
                          <FileText size={20} aria-hidden="true" />
                          <div className="grow">
                            <b>{m.title}</b>{' '}
                            {m.kind === 'LINK' && m.url ? (
                              <a href={m.url} target="_blank" rel="noreferrer noopener">
                                Mở liên kết
                              </a>
                            ) : (
                              m.file && <FileLinks files={[m.file]} />
                            )}
                            <div className="hint">
                              Tài liệu · thêm {formatDateTime(m.createdAt)}
                            </div>
                          </div>
                        </div>
                      ))}
                      {x.assignments.map((a) => (
                        <div key={a.id} className="activity-row">
                          <ListChecks size={20} aria-hidden="true" />
                          <div className="grow">
                            <Link href={`/tutor/classes/${room.classId}/learning/${a.id}`}>
                              <b>{a.title}</b>
                            </Link>
                            <div className="hint">
                              Bài tập · hạn {formatDateTime(a.dueAt)} · đã nộp{' '}
                              {a.counts?.submitted ?? 0}/{a.counts?.members ?? 0}
                            </div>
                          </div>
                          {(a.counts?.toGrade ?? 0) > 0 && (
                            <span className="badge amber">{a.counts!.toGrade} chờ chấm</span>
                          )}
                        </div>
                      ))}
                    </div>
                  </details>
                );
              })}
              {later > 0 && (
                <button type="button" className="btn secondary" onClick={() => setShowLater(true)}>
                  Hiện {later} tuần sau
                </button>
              )}
            </div>
          </div>
        );
      }}
    </Loaded>
  );
}

function StudentsTab({ room }: { room: ClassroomView }) {
  const now = room.members.filter((m) => !m.leftAt);
  const left = room.members.filter((m) => m.leftAt);
  if (room.members.length === 0) return <EmptyState icon={Users} title="Lớp chưa có học sinh" />;
  return (
    <ul className="list" aria-label="Học sinh của lớp">
      {[...now, ...left].map((m) => (
        <li key={m.studentId}>
          <div className="row">
            <span className="avatar" aria-hidden="true">
              {m.studentName.split(' ').pop()?.slice(0, 1)}
            </span>
            <div>
              <Link className="title" href={`/tutor/students/${m.studentId}`}>
                {m.studentName}
              </Link>
              <div className="hint">
                Vào lớp {formatDate(m.joinedAt.slice(0, 10))}
                {m.leftAt && ` · đã rời lớp ${formatDate(m.leftAt.slice(0, 10))}`}
              </div>
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** "Điểm" (docs/10 2.9): every member's score on every assignment, and the 0–10 average. */
function GradesTab({ classId }: { classId: string }) {
  const grades = useLoad(
    () => api.get<ClassGrades>(`/academic/classes/${classId}/grades`),
    [classId],
  );
  return (
    <Loaded state={grades}>
      {(g) =>
        g.assignments.length === 0 ? (
          <EmptyState icon={GraduationCap} title="Chưa có bài tập nào để chấm" />
        ) : (
          <div className="table-wrap">
            <table className="grades-table">
              <thead>
                <tr>
                  <th scope="col">Học sinh</th>
                  {g.assignments.map((a) => (
                    <th key={a.id} scope="col" className="num">
                      <Link href={`/tutor/classes/${classId}/learning/${a.id}`}>{a.title}</Link>
                      <div className="hint">/{a.maxScore}</div>
                    </th>
                  ))}
                  <th scope="col" className="num">
                    TB (thang 10)
                  </th>
                </tr>
              </thead>
              <tbody>
                {g.students.map((st) => (
                  <tr key={st.studentId}>
                    <th scope="row">
                      <Link href={`/tutor/students/${st.studentId}`}>{st.studentName}</Link>
                      {st.left && <div className="hint">Đã rời lớp</div>}
                    </th>
                    {g.assignments.map((a) => {
                      const x = st.scores.find((y) => y.assignmentId === a.id);
                      return (
                        <td key={a.id} className="num">
                          {x?.score != null ? (
                            x.score
                          ) : x && (x.status === 'SUBMITTED' || x.status === 'LATE') ? (
                            <span className="badge amber">Chờ chấm</span>
                          ) : (
                            <span className="hint">—</span>
                          )}
                        </td>
                      );
                    })}
                    <td className="num">
                      <b>{st.average10 === null ? '—' : st.average10.toFixed(1)}</b>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      }
    </Loaded>
  );
}

function MeetingSection({ room, onSaved }: { room: ClassroomView; onSaved(): void }) {
  const [url, setUrl] = useState(room.meetingUrl ?? '');
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  return (
    <section className="card" aria-label="Link phòng học">
      <h2>Link phòng học</h2>
      <p className="hint">
        Google Meet hoặc Zoom (https). Học sinh thấy nút vào lớp từ 15 phút trước giờ học; bấm vào
        lớp không thay cho điểm danh.
      </p>
      {room.canTeach ? (
        <div className="row">
          <Field label="Link Meet / Zoom của lớp">
            <input
              value={url}
              placeholder="https://meet.google.com/..."
              onChange={(e) => {
                setUrl(e.target.value);
                setSaved(false);
              }}
              style={{ minWidth: 320 }}
            />
          </Field>
          <ActionButton
            onClick={async () => {
              setError('');
              try {
                await api.put(`/academic/classes/${room.classId}/meeting`, {
                  meetingUrl: url.trim() || null,
                });
                setSaved(true);
                onSaved();
              } catch (err) {
                setError(
                  describeError(err, {
                    400: 'Chỉ nhận link https của meet.google.com hoặc zoom.us.',
                  }),
                );
              }
            }}
          >
            Lưu link
          </ActionButton>
        </div>
      ) : (
        <p>
          {room.meetingUrl ??
            (room.hasMeeting
              ? 'Lớp đã có link phòng học: nút "Vào lớp" hiện ở từng buổi, từ 15 phút trước giờ học.'
              : 'Chưa có link.')}
        </p>
      )}
      {saved && <Notice tone="success">Đã lưu link phòng học.</Notice>}
      <ErrorBox error={error} />
    </section>
  );
}

function SessionsSection({ room }: { room: ClassroomView }) {
  const sessions = useLoad(
    () => api.get<ClassSessionView[]>(`/academic/classes/${room.classId}/sessions`),
    [room.classId],
  );
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <section className="card" aria-label="Nội dung buổi học">
      <h2>Nội dung buổi học</h2>
      <Loaded state={sessions}>
        {(list) =>
          list.length === 0 ? (
            <Empty>Lớp chưa có buổi học nào.</Empty>
          ) : (
            <div className="stack">
              {list.map((s) => (
                <article
                  key={s.sessionId}
                  className="card"
                  aria-label={`Buổi ${formatDateTime(s.startsAt)}`}
                >
                  <div className="row between">
                    <b>
                      {formatDateTime(s.startsAt)} · {sessionLabel(s.status)}
                    </b>
                    {room.canTeach && editing !== s.sessionId && (
                      <button
                        type="button"
                        className="btn secondary small"
                        onClick={() => setEditing(s.sessionId)}
                      >
                        {s.note ? 'Sửa nội dung' : 'Ghi nội dung buổi'}
                      </button>
                    )}
                  </div>
                  {editing === s.sessionId ? (
                    <NoteForm
                      s={s}
                      onDone={() => {
                        setEditing(null);
                        sessions.reload();
                      }}
                    />
                  ) : s.note ? (
                    <NoteText note={s.note} />
                  ) : (
                    <p className="hint">Chưa ghi nội dung.</p>
                  )}
                </article>
              ))}
            </div>
          )
        }
      </Loaded>
    </section>
  );
}

function NoteText({ note }: { note: NonNullable<ClassSessionView['note']> }) {
  return (
    <dl>
      {note.topic && (
        <>
          <dt className="hint">Chủ đề</dt>
          <dd>{note.topic}</dd>
        </>
      )}
      {note.summary && (
        <>
          <dt className="hint">Tóm tắt</dt>
          <dd style={{ whiteSpace: 'pre-wrap' }}>{note.summary}</dd>
        </>
      )}
      {note.homework && (
        <>
          <dt className="hint">Dặn dò</dt>
          <dd style={{ whiteSpace: 'pre-wrap' }}>{note.homework}</dd>
        </>
      )}
    </dl>
  );
}

function NoteForm({ s, onDone }: { s: ClassSessionView; onDone(): void }) {
  const [topic, setTopic] = useState(s.note?.topic ?? '');
  const [summary, setSummary] = useState(s.note?.summary ?? '');
  const [homework, setHomework] = useState(s.note?.homework ?? '');
  const [meetingUrl, setMeetingUrl] = useState(s.note?.meetingUrl ?? '');
  const [error, setError] = useState('');
  return (
    <form className="stack" onSubmit={(e) => e.preventDefault()}>
      <Field label="Chủ đề">
        <input value={topic} onChange={(e) => setTopic(e.target.value)} />
      </Field>
      <Field label="Tóm tắt sau buổi">
        <textarea rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} />
      </Field>
      <Field label="Dặn dò">
        <textarea rows={2} value={homework} onChange={(e) => setHomework(e.target.value)} />
      </Field>
      <Field label="Link riêng cho buổi này" hint="Để trống thì dùng link của lớp.">
        <input value={meetingUrl} onChange={(e) => setMeetingUrl(e.target.value)} />
      </Field>
      <div className="row">
        <ActionButton
          type="submit"
          onClick={async () => {
            setError('');
            try {
              await api.put(`/academic/sessions/${s.sessionId}/note`, {
                topic,
                summary,
                homework,
                meetingUrl: meetingUrl.trim() || null,
              });
              onDone();
            } catch (err) {
              setError(
                describeError(err, { 400: 'Kiểm tra lại: link chỉ nhận Meet hoặc Zoom (https).' }),
              );
            }
          }}
        >
          Lưu nội dung buổi
        </ActionButton>
        <button type="button" className="btn secondary" onClick={onDone}>
          Hủy
        </button>
      </div>
      <ErrorBox error={error} />
    </form>
  );
}

function MaterialsSection({ room }: { room: ClassroomView }) {
  const materials = useLoad(
    () => api.get<MaterialView[]>(`/academic/classes/${room.classId}/materials`),
    [room.classId],
  );
  const [kind, setKind] = useState<'FILE' | 'LINK'>('FILE');
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [files, setFiles] = useState<FileView[]>([]);
  const [error, setError] = useState('');
  const [removing, setRemoving] = useState<MaterialView | null>(null);
  return (
    <section className="card" aria-label="Tài liệu">
      <h2>Tài liệu</h2>
      <Loaded state={materials}>
        {(list) =>
          list.length === 0 ? (
            <Empty>Chưa có tài liệu.</Empty>
          ) : (
            <MaterialList
              list={list}
              onRemove={room.canTeach ? (m) => setRemoving(m) : undefined}
            />
          )
        }
      </Loaded>
      {room.canTeach && room.open && (
        <form className="stack" onSubmit={(e) => e.preventDefault()} aria-label="Thêm tài liệu">
          <h3>Thêm tài liệu</h3>
          <div className="row">
            <Field label="Tên tài liệu">
              <input value={title} onChange={(e) => setTitle(e.target.value)} />
            </Field>
            <Field label="Loại">
              <select value={kind} onChange={(e) => setKind(e.target.value as 'FILE' | 'LINK')}>
                <option value="FILE">Tệp (tối đa 5 MB)</option>
                <option value="LINK">Liên kết (Drive, YouTube…)</option>
              </select>
            </Field>
          </div>
          {kind === 'LINK' ? (
            <Field label="Liên kết (https)">
              <input value={url} onChange={(e) => setUrl(e.target.value)} />
            </Field>
          ) : (
            <FilePicker label="Tệp tài liệu" files={files} onChange={setFiles} max={1} />
          )}
          <ActionButton
            type="submit"
            onClick={async () => {
              setError('');
              try {
                await api.post(`/academic/classes/${room.classId}/materials`, {
                  title,
                  kind,
                  ...(kind === 'LINK' ? { url: url.trim() } : { fileId: files[0]?.id }),
                });
                setTitle('');
                setUrl('');
                setFiles([]);
                materials.reload();
              } catch (err) {
                setError(
                  describeError(err, {
                    400: 'Cần tên tài liệu và một tệp hoặc một liên kết https.',
                  }),
                );
              }
            }}
          >
            Thêm tài liệu
          </ActionButton>
          <ErrorBox error={error} />
        </form>
      )}
      <Confirm
        open={!!removing}
        title="Xóa tài liệu?"
        confirmLabel="Xóa"
        onCancel={() => setRemoving(null)}
        onConfirm={async () => {
          try {
            await api.delete(`/academic/materials/${removing!.id}`);
            materials.reload();
          } catch (err) {
            setError(describeError(err));
          } finally {
            setRemoving(null);
          }
        }}
      >
        Học sinh sẽ không còn thấy “{removing?.title}”.
      </Confirm>
    </section>
  );
}

function MaterialList({
  list,
  studentId,
  onRemove,
}: {
  list: MaterialView[];
  studentId?: string;
  onRemove?: (m: MaterialView) => void;
}) {
  return (
    <ul className="stack" style={{ paddingLeft: '1.2rem' }}>
      {list.map((m) => (
        <li key={m.id}>
          <b>{m.title}</b>{' '}
          {m.kind === 'LINK' && m.url ? (
            <a href={m.url} target="_blank" rel="noreferrer noopener">
              Mở liên kết
            </a>
          ) : (
            m.file && <FileLinks files={[m.file]} studentId={studentId} />
          )}
          {m.note && <div className="hint">{m.note}</div>}
          {onRemove && (
            <button type="button" className="link" onClick={() => onRemove(m)}>
              Xóa
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

/** `datetime-local` value (Vietnam time) → ISO instant. */
const localToIso = (value: string) => new Date(`${value}:00+07:00`).toISOString();

function AssignmentsSection({ room }: { room: ClassroomView }) {
  const list = useLoad(
    () => api.get<AssignmentView[]>(`/academic/classes/${room.classId}/assignments`),
    [room.classId],
  );
  const [title, setTitle] = useState('');
  const [instructions, setInstructions] = useState('');
  const [due, setDue] = useState('');
  const [allowLate, setAllowLate] = useState(false);
  const [maxScore, setMaxScore] = useState(10);
  const [files, setFiles] = useState<FileView[]>([]);
  const [error, setError] = useState('');
  return (
    <section className="card" aria-label="Bài tập">
      <h2>Bài tập</h2>
      <Loaded state={list}>
        {(rows) =>
          rows.length === 0 ? (
            <Empty>Chưa giao bài tập nào.</Empty>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Bài tập</th>
                    <th>Hạn nộp</th>
                    <th>Đã nộp</th>
                    <th>Chờ chấm</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((a) => (
                    <tr key={a.id}>
                      <td>
                        <Link href={`/tutor/classes/${room.classId}/learning/${a.id}`}>
                          {a.title}
                        </Link>
                      </td>
                      <td>
                        <DateTime value={a.dueAt} />
                        {a.allowLate && <div className="hint">Nhận bài muộn</div>}
                      </td>
                      <td>
                        {a.counts?.submitted ?? 0}/{a.counts?.members ?? 0}
                      </td>
                      <td>{a.counts?.toGrade ?? 0}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        }
      </Loaded>
      {room.canTeach && room.open && (
        <form className="stack" onSubmit={(e) => e.preventDefault()} aria-label="Giao bài tập">
          <h3>Giao bài tập</h3>
          <Field label="Tiêu đề">
            <input value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <Field label="Hướng dẫn">
            <textarea
              rows={3}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
            />
          </Field>
          <div className="row">
            <Field label="Hạn nộp">
              <input type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} />
            </Field>
            <Field label="Thang điểm">
              <input
                type="number"
                min={1}
                max={100}
                value={maxScore}
                onChange={(e) => setMaxScore(Number(e.target.value))}
                style={{ maxWidth: 100 }}
              />
            </Field>
            <label className="checkbox">
              <input
                type="checkbox"
                checked={allowLate}
                onChange={(e) => setAllowLate(e.target.checked)}
              />
              Nhận bài nộp muộn
            </label>
          </div>
          <FilePicker label="Tệp đề bài" files={files} onChange={setFiles} />
          <ActionButton
            type="submit"
            onClick={async () => {
              setError('');
              if (!due) {
                setError('Chọn hạn nộp.');
                return;
              }
              try {
                await api.post(`/academic/classes/${room.classId}/assignments`, {
                  title,
                  instructions,
                  dueAt: localToIso(due),
                  allowLate,
                  maxScore,
                  fileIds: files.map((f) => f.id),
                });
                setTitle('');
                setInstructions('');
                setDue('');
                setFiles([]);
                list.reload();
              } catch (err) {
                setError(describeError(err, { 400: 'Cần tiêu đề, hướng dẫn và hạn nộp.' }));
              }
            }}
          >
            Giao bài
          </ActionButton>
          <ErrorBox error={error} />
        </form>
      )}
    </section>
  );
}

/** One Assignment for its Tutor: every member's work, with grading. */
export function AssignmentGrading({
  classId,
  assignmentId,
}: {
  classId: string;
  assignmentId: string;
}) {
  const detail = useLoad(
    () => api.get<AssignmentDetail>(`/academic/assignments/${assignmentId}`),
    [assignmentId],
  );
  return (
    <Loaded state={detail}>
      {(a) => (
        <>
          <div className="row between">
            <h1>{a.title}</h1>
            <Link href={`/tutor/classes/${classId}/learning`}>← Lớp học trực tuyến</Link>
          </div>
          <AssignmentInfo a={a} />
          <section className="card" aria-label="Bài làm của học sinh">
            <h2>Bài làm của học sinh</h2>
            <div className="stack">
              {a.work.map((w) => (
                <article key={w.studentId} className="card" aria-label={`Bài của ${w.studentName}`}>
                  <div className="row between">
                    <b>
                      {w.studentName}
                      {w.left && <span className="hint"> (đã rời lớp)</span>}
                    </b>
                    <WorkBadge status={w.status} />
                  </div>
                  {w.submission ? (
                    <>
                      <SubmissionText s={w.submission} />
                      <GradeForm s={w.submission} onDone={detail.reload} />
                    </>
                  ) : (
                    <p className="hint">Chưa nộp.</p>
                  )}
                </article>
              ))}
            </div>
          </section>
        </>
      )}
    </Loaded>
  );
}

function AssignmentInfo({ a, studentId }: { a: AssignmentView; studentId?: string }) {
  return (
    <section className="card" aria-label="Đề bài">
      <p style={{ whiteSpace: 'pre-wrap' }}>{a.instructions}</p>
      <p>
        Hạn nộp: <DateTime value={a.dueAt} />
        {a.allowLate ? ' (nhận bài muộn)' : ' (không nhận bài muộn)'} · Thang điểm {a.maxScore}
      </p>
      <FileLinks files={a.files} studentId={studentId} />
    </section>
  );
}

function SubmissionText({ s, studentId }: { s: SubmissionView; studentId?: string }) {
  return (
    <div className="stack">
      <p className="hint">
        Nộp lúc {formatDateTime(s.submittedAt)}
        {s.attempts > 1 && ` (lần ${s.attempts})`}
        {!s.onTime && ' · nộp muộn'}
        {s.actedBy && ' · phụ huynh nộp thay'}
      </p>
      {s.text && <p style={{ whiteSpace: 'pre-wrap' }}>{s.text}</p>}
      <FileLinks files={s.files} studentId={studentId} />
    </div>
  );
}

function GradeForm({ s, onDone }: { s: SubmissionView; onDone(): void }) {
  const [score, setScore] = useState(s.score === null ? '' : String(s.score));
  const [comment, setComment] = useState(s.comment ?? '');
  const [files, setFiles] = useState<FileView[]>([]);
  const [error, setError] = useState('');
  async function send(action: 'GRADE' | 'RETURN') {
    setError('');
    try {
      await api.post(`/academic/submissions/${s.id}/grade`, {
        action,
        ...(action === 'GRADE' && { score: Number(score) }),
        comment,
        fileIds: files.map((f) => f.id),
      });
      setFiles([]);
      onDone();
    } catch (err) {
      setError(
        describeError(err, {
          400: action === 'GRADE' ? 'Nhập điểm hợp lệ.' : 'Ghi rõ cần làm lại phần nào.',
          422: `Điểm tối đa là ${s.maxScore}.`,
        }),
      );
    }
  }
  return (
    <form className="stack" onSubmit={(e) => e.preventDefault()} aria-label="Chấm bài">
      {s.feedbackFiles.length > 0 && (
        <div>
          <div className="hint">Tệp chữa đã gửi</div>
          <FileLinks files={s.feedbackFiles} />
        </div>
      )}
      <div className="row">
        <Field label={`Điểm (trên ${s.maxScore})`}>
          <input
            type="number"
            min={0}
            max={s.maxScore}
            step={0.25}
            value={score}
            onChange={(e) => setScore(e.target.value)}
            style={{ maxWidth: 120 }}
          />
        </Field>
      </div>
      <Field label="Nhận xét">
        <textarea rows={2} value={comment} onChange={(e) => setComment(e.target.value)} />
      </Field>
      <FilePicker label="Tệp chữa bài" files={files} onChange={setFiles} />
      <div className="row">
        <ActionButton onClick={() => send('GRADE')} disabled={score === ''}>
          Chấm điểm
        </ActionButton>
        <ActionButton variant="secondary" onClick={() => send('RETURN')}>
          Trả lại để làm lại
        </ActionButton>
      </div>
      <ErrorBox error={error} />
    </form>
  );
}

// ---------------------------------------------------------------- the family's side

/** The current Student's to-do list, handed-in work with grades, and their Classes. */
export function FamilyLearning() {
  const { current, base } = useFamily();
  const names = useClassNames(current.id);
  const todo = useLoad(
    () => api.get<TodoView>(`/academic/students/${current.id}/todo`),
    [current.id],
  );
  const row = (t: TodoItem, done: boolean) => (
    <tr key={t.assignmentId}>
      <td className="cell-title">
        <Link href={`${base}/learning/${t.assignmentId}`}>{t.title}</Link>
      </td>
      <td data-label="Lớp">{names.get(t.classId) ?? '—'}</td>
      <td data-label="Hạn nộp">
        <DateTime value={t.dueAt} />
        {!done && t.overdue && (
          <div className="hint warn">
            {t.canSubmit ? 'Quá hạn: vẫn nộp được (muộn)' : 'Quá hạn'}
          </div>
        )}
      </td>
      <td data-label="Trạng thái">
        <WorkBadge status={t.status} />
      </td>
      {done && (
        <td data-label="Điểm">
          {t.score === null ? '—' : `${t.score}/${t.maxScore}`}
          {t.comment && <div className="hint">{t.comment}</div>}
        </td>
      )}
    </tr>
  );
  return (
    <>
      <h1>Bài tập của {current.fullName}</h1>
      <Loaded state={todo}>
        {(t) => (
          <>
            <section className="card" aria-label="Cần làm">
              <h2>Cần làm</h2>
              {t.todo.length === 0 ? (
                <Empty>Không có bài tập nào cần làm.</Empty>
              ) : (
                <div className="table-wrap stack-sm">
                  <table>
                    <thead>
                      <tr>
                        <th>Bài tập</th>
                        <th>Lớp</th>
                        <th>Hạn nộp</th>
                        <th>Trạng thái</th>
                      </tr>
                    </thead>
                    <tbody>{t.todo.map((x) => row(x, false))}</tbody>
                  </table>
                </div>
              )}
            </section>
            <section className="card" aria-label="Đã nộp">
              <h2>Đã nộp</h2>
              {t.done.length === 0 ? (
                <Empty>Chưa nộp bài nào.</Empty>
              ) : (
                <div className="table-wrap stack-sm">
                  <table>
                    <thead>
                      <tr>
                        <th>Bài tập</th>
                        <th>Lớp</th>
                        <th>Hạn nộp</th>
                        <th>Trạng thái</th>
                        <th>Điểm, nhận xét</th>
                      </tr>
                    </thead>
                    <tbody>{t.done.map((x) => row(x, true))}</tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}
      </Loaded>
      <section className="card" aria-label="Lớp học">
        <h2>Lớp học</h2>
        {names.size === 0 ? (
          <Empty>Chưa học lớp nào.</Empty>
        ) : (
          <ul>
            {[...names].map(([id, name]) => (
              <li key={id}>
                <Link href={`${base}/learning/classes/${id}`}>{name}</Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

/** One Assignment for the family: the brief, handing work in, then the grade and feedback. */
export function FamilyAssignment({ assignmentId }: { assignmentId: string }) {
  const { current, base, actingAsChild } = useFamily();
  const detail = useLoad(
    () =>
      api.get<AssignmentDetail>(`/academic/assignments/${assignmentId}`, {
        studentId: current.id,
      }),
    [assignmentId, current.id],
  );
  return (
    <Loaded state={detail}>
      {(a) => {
        const mine = a.work[0];
        const s = mine?.submission ?? null;
        const open =
          mine &&
          !mine.left &&
          (mine.status === 'NOT_SUBMITTED' ||
            mine.status === 'RETURNED' ||
            mine.status === 'SUBMITTED' ||
            mine.status === 'LATE');
        return (
          <>
            <div className="row between">
              <h1>{a.title}</h1>
              <Link href={`${base}/learning`}>← Bài tập</Link>
            </div>
            <AssignmentInfo a={a} studentId={current.id} />
            <section className="card" aria-label="Bài làm">
              <h2>Bài làm {mine && <WorkBadge status={mine.status} />}</h2>
              {s && <SubmissionText s={s} studentId={current.id} />}
              {s && (s.status === 'GRADED' || s.status === 'RETURNED') && (
                <div className="card" aria-label="Nhận xét của gia sư">
                  {s.status === 'GRADED' && (
                    <p>
                      Điểm: <b>{s.score}</b>/{s.maxScore}
                    </p>
                  )}
                  {s.comment && <p style={{ whiteSpace: 'pre-wrap' }}>{s.comment}</p>}
                  <FileLinks files={s.feedbackFiles} studentId={current.id} />
                </div>
              )}
              {open && (
                <SubmitForm
                  assignment={a}
                  previous={s}
                  studentId={current.id}
                  actingAsChild={actingAsChild}
                  onDone={detail.reload}
                />
              )}
            </section>
          </>
        );
      }}
    </Loaded>
  );
}

function SubmitForm({
  assignment,
  previous,
  studentId,
  actingAsChild,
  onDone,
}: {
  assignment: AssignmentView;
  previous: SubmissionView | null;
  studentId: string;
  actingAsChild: boolean;
  onDone(): void;
}) {
  const [text, setText] = useState(previous?.text ?? '');
  const [files, setFiles] = useState<FileView[]>(previous?.files ?? []);
  const [error, setError] = useState('');
  const late = new Date(assignment.dueAt) < new Date();
  return (
    <form className="stack" onSubmit={(e) => e.preventDefault()} aria-label="Nộp bài">
      <h3>{previous ? 'Nộp lại' : 'Nộp bài'}</h3>
      {late && (
        <Notice tone="warning">
          Đã quá hạn nộp.{' '}
          {assignment.allowLate || previous?.status === 'RETURNED'
            ? 'Bài nộp bây giờ được ghi là nộp muộn.'
            : 'Bài này không nhận bài nộp muộn.'}
        </Notice>
      )}
      {actingAsChild && <Notice>Bạn đang nộp thay cho con; bài nộp ghi là phụ huynh nộp.</Notice>}
      <Field label="Bài làm (văn bản)">
        <textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} />
      </Field>
      <FilePicker label="Tệp bài làm" files={files} onChange={setFiles} />
      <ActionButton
        type="submit"
        onClick={async () => {
          setError('');
          try {
            await api.put(`/academic/assignments/${assignment.id}/submission`, {
              studentId,
              text,
              fileIds: files.map((f) => f.id),
            });
            onDone();
          } catch (err) {
            setError(
              describeError(err, {
                400: 'Cần viết bài làm hoặc đính kèm ít nhất một tệp.',
                409: 'Bài đã được chấm, không nộp lại được.',
                ...academicErrors,
              }),
            );
          }
        }}
      >
        {previous ? 'Nộp lại' : 'Nộp bài'}
      </ActionButton>
      <ErrorBox error={error} />
    </form>
  );
}

/** One Class for the family: Sessions with the Tutor's notes and the join button, materials. */
export function FamilyClass({ classId }: { classId: string }) {
  const { current, base } = useFamily();
  const names = useClassNames(current.id);
  const q = { studentId: current.id };
  const sessions = useLoad(
    () => api.get<ClassSessionView[]>(`/academic/classes/${classId}/sessions`, q),
    [classId, current.id],
  );
  const materials = useLoad(
    () => api.get<MaterialView[]>(`/academic/classes/${classId}/materials`, q),
    [classId, current.id],
  );
  return (
    <>
      <div className="row between">
        <h1>{names.get(classId) ?? 'Lớp học'}</h1>
        <Link href={`${base}/learning`}>← Bài tập</Link>
      </div>
      <section className="card" aria-label="Buổi học">
        <h2>Buổi học</h2>
        <Loaded state={sessions}>
          {(list) =>
            list.length === 0 ? (
              <Empty>Chưa có buổi học nào.</Empty>
            ) : (
              <div className="stack">
                {[...list].reverse().map((s) => (
                  <article key={s.sessionId} className="card">
                    <div className="row between">
                      <b>
                        {formatDateTime(s.startsAt)} · {sessionLabel(s.status)}
                      </b>
                      <JoinButton s={s} />
                    </div>
                    {s.note ? (
                      <NoteText note={s.note} />
                    ) : (
                      <p className="hint">Chưa có nội dung buổi.</p>
                    )}
                  </article>
                ))}
              </div>
            )
          }
        </Loaded>
      </section>
      <section className="card" aria-label="Tài liệu">
        <h2>Tài liệu</h2>
        <Loaded state={materials}>
          {(list) =>
            list.length === 0 ? (
              <Empty>Chưa có tài liệu.</Empty>
            ) : (
              <MaterialList list={list} studentId={current.id} />
            )
          }
        </Loaded>
      </section>
    </>
  );
}
