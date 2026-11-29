'use client';
/**
 * Progress and the monthly report (docs/08 §5.1) for the current Student: attendance rate,
 * on-time rate, scores out of 10 and their trend, and the Tutor's notes after each Session.
 * A page to read (and print); nothing is e-mailed.
 */
import { useState } from 'react';
import { useClassNames, useFamily } from '@/components/family';
import { Empty, Field, Loaded, useLoad } from '@/components/ui';
import { TREND_LABEL, percent, type ProgressView } from '@/lib/academic';
import { api } from '@/lib/api';
import { formatDateTime, formatPeriod, todayVn } from '@/lib/format';
import { ATTENDANCE_LABEL } from '@/lib/labels';
import type { AttendanceStatus } from '@/lib/types';

export function FamilyProgress() {
  const { current } = useFamily();
  const names = useClassNames(current.id);
  const [month, setMonth] = useState(todayVn().slice(0, 7));
  const report = useLoad(
    () => api.get<ProgressView>(`/academic/students/${current.id}/progress`, { month }),
    [current.id, month],
  );
  return (
    <>
      <h1>Tiến trình học tập của {current.fullName}</h1>
      <div className="row">
        <Field label="Báo cáo tháng">
          <input
            type="month"
            value={month}
            onChange={(e) => e.target.value && setMonth(e.target.value)}
            style={{ maxWidth: 200 }}
          />
        </Field>
        <button type="button" className="btn secondary small" onClick={() => window.print()}>
          In báo cáo
        </button>
      </div>
      <Loaded state={report}>
        {(r) => (
          <>
            <section className="card" aria-label="Tổng quan tháng">
              <h2>Tháng {formatPeriod(r.month)}</h2>
              <div className="grid">
                <div>
                  <div className="hint">Chuyên cần</div>
                  <span className="big">{percent(r.summary.attendanceRate)}</span>
                </div>
                <div>
                  <div className="hint">Nộp bài đúng hạn</div>
                  <span className="big">{percent(r.summary.onTimeRate)}</span>
                </div>
                <div>
                  <div className="hint">Điểm trung bình (thang 10)</div>
                  <span className="big">{r.summary.averageScore ?? '—'}</span>
                  {r.summary.trend && (
                    <div className="hint">
                      {TREND_LABEL[r.summary.trend]} so với tháng trước (
                      {r.summary.previousAverageScore})
                    </div>
                  )}
                </div>
              </div>
            </section>
            {r.classes.length === 0 && <Empty>Chưa học lớp nào.</Empty>}
            {r.classes.map((c) => (
              <section
                key={c.classId}
                className="card"
                aria-label={`Lớp ${names.get(c.classId) ?? ''}`}
              >
                <h2>{names.get(c.classId) ?? 'Lớp học'}</h2>
                <p className="row">
                  <span>
                    Chuyên cần: <b>{percent(c.attendance.rate)}</b> ({c.attendance.attended}/
                    {c.attendance.total} buổi)
                  </span>
                  {(Object.keys(ATTENDANCE_LABEL) as AttendanceStatus[]).map((s) => (
                    <span key={s} className="hint">
                      {ATTENDANCE_LABEL[s]}: {c.attendance.byStatus[s] ?? 0}
                    </span>
                  ))}
                </p>
                <p>
                  Bài tập đến hạn: {c.assignments.due}, đã nộp {c.assignments.submitted}, đúng hạn{' '}
                  {c.assignments.onTime} ({percent(c.assignments.onTimeRate)})
                </p>
                {c.scores.length > 0 && (
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Bài tập</th>
                          <th>Hạn nộp</th>
                          <th>Điểm</th>
                          <th>Thang 10</th>
                          <th>Nhận xét</th>
                        </tr>
                      </thead>
                      <tbody>
                        {c.scores.map((s) => (
                          <tr key={s.assignmentId}>
                            <td>{s.title}</td>
                            <td>{formatDateTime(s.dueAt)}</td>
                            <td>
                              {s.score}/{s.maxScore}
                            </td>
                            <td>{s.outOfTen}</td>
                            <td>{s.comment ?? ''}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {c.sessions.some((s) => s.topic || s.summary) && (
                  <>
                    <h3>Nhận xét sau buổi</h3>
                    <ul>
                      {c.sessions
                        .filter((s) => s.topic || s.summary)
                        .map((s) => (
                          <li key={s.sessionId}>
                            <b>{formatDateTime(s.startsAt)}</b>
                            {s.topic && <> · {s.topic}</>}
                            {s.summary && <div style={{ whiteSpace: 'pre-wrap' }}>{s.summary}</div>}
                          </li>
                        ))}
                    </ul>
                  </>
                )}
              </section>
            ))}
          </>
        )}
      </Loaded>
    </>
  );
}
