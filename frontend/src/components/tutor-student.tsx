'use client';
/**
 * A Student as their Tutor sees them (docs/10 G3): goals and level from the learner profile,
 * scores over time with a chart, and every assignment's status in the Tutor's Classes. The API
 * shows a Tutor only their own Classes (BR-AC-03).
 */
import Link from 'next/link';
import { GraduationCap, LineChart, Target } from 'lucide-react';
import { ScoreChart } from '@/components/chart';
import { WorkBadge } from '@/components/classroom';
import { EmptyState, Loaded, SectionTitle, useLoad } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { LEVEL_LABEL, PROGRAMME_LABEL, type LearningProfileView } from '@/lib/family';
import { LEARNING_MODE_LABEL } from '@/lib/discovery';
import { formatDate, formatDateTime, WEEKDAY_LABEL } from '@/lib/format';
import type { StudentGrades } from '@/lib/timgiasu';

export function StudentLearning({
  studentId,
  classNames,
}: {
  studentId: string;
  classNames: Map<string, string>;
}) {
  const grades = useLoad(
    () => api.get<StudentGrades>(`/academic/students/${studentId}/grades`),
    [studentId],
  );
  const profile = useLoad(
    () =>
      api
        .get<LearningProfileView>(`/students/${studentId}/learning-profile`)
        .catch((err: unknown) => {
          if (err instanceof ApiError && (err.kind === 'not-found' || err.kind === 'forbidden'))
            return null;
          throw err;
        }),
    [studentId],
  );
  return (
    <div className="two-col student-learning">
      <section aria-labelledby="scores-h">
        <SectionTitle icon={LineChart} id="scores-h" title="Điểm theo thời gian" />
        <Loaded state={grades}>
          {(g) => {
            const items = g.classes.flatMap((c) =>
              c.items.map((i) => ({ ...i, classId: c.classId })),
            );
            const graded = items
              .filter((i) => i.score10 !== null && i.gradedAt)
              .sort((a, b) => a.gradedAt!.localeCompare(b.gradedAt!));
            if (items.length === 0)
              return (
                <EmptyState icon={GraduationCap} title="Chưa có bài tập nào">
                  Giao bài ở trang lớp; điểm sẽ hiện ở đây khi bạn chấm.
                </EmptyState>
              );
            return (
              <>
                <div className="card">
                  <div className="row between">
                    <span className="hint">Điểm trung bình (thang 10)</span>
                    <b className="big">{g.average10 === null ? '—' : g.average10.toFixed(1)}</b>
                  </div>
                  {graded.length > 0 ? (
                    <ScoreChart
                      caption="Điểm thang 10 của từng bài đã chấm, theo ngày chấm."
                      points={graded.map((i) => ({
                        label: formatDate(i.gradedAt!.slice(0, 10)).slice(0, 5),
                        title: `${i.title} (${formatDate(i.gradedAt!.slice(0, 10))})`,
                        value: i.score10!,
                      }))}
                    />
                  ) : (
                    <p className="hint">Chưa có bài nào được chấm.</p>
                  )}
                </div>
                <div className="table-wrap stack-sm" aria-label="Bài nộp">
                  <table>
                    <thead>
                      <tr>
                        <th>Bài tập</th>
                        <th>Hạn nộp</th>
                        <th>Bài nộp</th>
                        <th className="num">Điểm</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...items]
                        .sort((a, b) => b.dueAt.localeCompare(a.dueAt))
                        .map((i) => (
                          <tr key={i.assignmentId}>
                            <td className="cell-title">
                              <Link href={`/tutor/classes/${i.classId}/learning/${i.assignmentId}`}>
                                {i.title}
                              </Link>
                              <div className="hint">{classNames.get(i.classId) ?? 'Lớp học'}</div>
                            </td>
                            <td data-label="Hạn nộp">{formatDateTime(i.dueAt)}</td>
                            <td data-label="Bài nộp">
                              <WorkBadge status={i.status} />
                            </td>
                            <td className="num" data-label="Điểm">
                              {i.score === null ? '—' : `${i.score}/${i.maxScore}`}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </>
            );
          }}
        </Loaded>
      </section>
      <section aria-labelledby="goals-h">
        <SectionTitle icon={Target} id="goals-h" title="Mục tiêu và hồ sơ học tập" />
        <Loaded state={profile}>
          {(p) =>
            !p ? (
              <p className="hint">Gia đình chưa điền hồ sơ học tập.</p>
            ) : (
              <div className="card">
                <dl className="facts">
                  <div>
                    <dt>Mục tiêu</dt>
                    <dd>{p.goals || '—'}</dd>
                  </div>
                  <div>
                    <dt>Trường, khối</dt>
                    <dd>
                      {[p.school, p.grade && `Lớp ${p.grade}`].filter(Boolean).join(' · ') || '—'}
                      {p.programme && ` · ${PROGRAMME_LABEL[p.programme]}`}
                    </dd>
                  </div>
                  <div>
                    <dt>Học lực theo môn</dt>
                    <dd>
                      {p.subjectLevels.length
                        ? p.subjectLevels
                            .map((l) => `${l.subject}: ${LEVEL_LABEL[l.level]}`)
                            .join('; ')
                        : '—'}
                    </dd>
                  </div>
                  <div>
                    <dt>Hình thức</dt>
                    <dd>{p.mode ? LEARNING_MODE_LABEL[p.mode] : '—'}</dd>
                  </div>
                  <div>
                    <dt>Giờ rảnh</dt>
                    <dd>
                      {p.freeSlots.length
                        ? p.freeSlots
                            .map((s) => `${WEEKDAY_LABEL[s.weekday]} ${s.start}–${s.end}`)
                            .join('; ')
                        : '—'}
                    </dd>
                  </div>
                </dl>
              </div>
            )
          }
        </Loaded>
      </section>
    </div>
  );
}
