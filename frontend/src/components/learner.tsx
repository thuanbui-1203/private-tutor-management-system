'use client';
/**
 * The learner profile and placement surveys (docs/08 §3.2), for the Student and their Parents
 * (also in "Xem như con"). What a Parent saves is recorded as done by them (`actedBy`).
 */
import { useState } from 'react';
import { useFamily } from '@/components/family';
import { useLocations } from '@/components/locations';
import {
  ActionButton,
  DateTime,
  Empty,
  ErrorBox,
  Field,
  Loaded,
  Notice,
  useLoad,
} from '@/components/ui';
import { api } from '@/lib/api';
import {
  familyErrorText,
  LEVEL_LABEL,
  MODE_LABEL,
  PROGRAMME_LABEL,
  SELF_LEVEL_LABEL,
  type FreeSlot,
  type LearnerArea,
  type LearningMode,
  type LearningProfileView,
  type Level,
  type PlacementSurveyView,
  type Programme,
} from '@/lib/family';
import { WEEKDAY_LABEL } from '@/lib/format';

export function LearnerProfilePage() {
  const { current } = useFamily();
  const profile = useLoad(
    () => api.get<LearningProfileView>(`/students/${current.id}/learning-profile`),
    [current.id],
  );
  return (
    <>
      <h1>Hồ sơ học tập của {current.fullName}</h1>
      <Loaded state={profile}>
        {(p) => <ProfileForm key={p.studentId} initial={p} onSaved={profile.setData} />}
      </Loaded>
    </>
  );
}

const TIMEZONES = [
  'Asia/Tokyo',
  'Asia/Seoul',
  'Asia/Singapore',
  'Australia/Sydney',
  'Europe/London',
  'Europe/Paris',
  'Europe/Berlin',
  'America/New_York',
  'America/Chicago',
  'America/Los_Angeles',
];

function ProfileForm({
  initial,
  onSaved,
}: {
  initial: LearningProfileView;
  onSaved(p: LearningProfileView): void;
}) {
  const [school, setSchool] = useState(initial.school ?? '');
  const [grade, setGrade] = useState(initial.grade ? String(initial.grade) : '');
  const [programme, setProgramme] = useState<Programme | ''>(initial.programme ?? '');
  const [levels, setLevels] = useState(initial.subjectLevels);
  const [goals, setGoals] = useState(initial.goals ?? '');
  const [area, setArea] = useState<LearnerArea | null>(initial.area);
  const [mode, setMode] = useState<LearningMode | ''>(initial.mode ?? '');
  const [slots, setSlots] = useState<FreeSlot[]>(initial.freeSlots);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const { provinces, wards, loadWards } = useLocations();

  return (
    <form className="stack card" onSubmit={(e) => e.preventDefault()}>
      <ErrorBox error={error} />
      {saved && <Notice tone="success">{saved}</Notice>}
      <div className="grid">
        <Field label="Trường">
          <input value={school} onChange={(e) => setSchool(e.target.value)} maxLength={150} />
        </Field>
        <Field label="Lớp">
          <select value={grade} onChange={(e) => setGrade(e.target.value)}>
            <option value="">—</option>
            {Array.from({ length: 12 }, (_, i) => i + 1).map((g) => (
              <option key={g} value={g}>
                Lớp {g}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Chương trình">
          <select value={programme} onChange={(e) => setProgramme(e.target.value as Programme)}>
            <option value="">—</option>
            {Object.entries(PROGRAMME_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Hình thức mong muốn">
          <select value={mode} onChange={(e) => setMode(e.target.value as LearningMode)}>
            <option value="">—</option>
            {Object.entries(MODE_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <fieldset className="stack">
        <legend>Học lực hiện tại theo môn</legend>
        {levels.map((l, i) => (
          <div className="row" key={i}>
            <Field label={`Môn ${i + 1}`}>
              <input
                value={l.subject}
                maxLength={50}
                onChange={(e) =>
                  setLevels(levels.map((x, j) => (j === i ? { ...x, subject: e.target.value } : x)))
                }
              />
            </Field>
            <Field label={`Học lực môn ${i + 1}`}>
              <select
                value={l.level}
                onChange={(e) =>
                  setLevels(
                    levels.map((x, j) => (j === i ? { ...x, level: e.target.value as Level } : x)),
                  )
                }
              >
                {Object.entries(LEVEL_LABEL).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </Field>
            <button
              type="button"
              className="btn secondary small"
              onClick={() => setLevels(levels.filter((_, j) => j !== i))}
            >
              Bỏ
            </button>
          </div>
        ))}
        <div>
          <button
            type="button"
            className="btn secondary small"
            onClick={() => setLevels([...levels, { subject: '', level: 'AVERAGE' }])}
          >
            Thêm môn
          </button>
        </div>
      </fieldset>

      <Field label="Mục tiêu">
        <textarea
          value={goals}
          onChange={(e) => setGoals(e.target.value)}
          maxLength={1000}
          rows={3}
        />
      </Field>

      <fieldset className="stack">
        <legend>Khu vực</legend>
        <Field label="Nơi học">
          <select
            value={area?.kind ?? ''}
            onChange={(e) =>
              setArea(
                e.target.value === 'VN'
                  ? { kind: 'VN', provinceCode: provinces[0]?.code ?? 1, wardCode: null }
                  : e.target.value === 'ABROAD'
                    ? { kind: 'ABROAD', country: '', timezone: TIMEZONES[0] }
                    : null,
              )
            }
          >
            <option value="">—</option>
            <option value="VN">Việt Nam</option>
            <option value="ABROAD">Nước ngoài</option>
          </select>
        </Field>
        {area?.kind === 'VN' && (
          <div className="grid">
            <Field label="Tỉnh / thành phố">
              <select
                value={area.provinceCode}
                onChange={(e) => {
                  const code = Number(e.target.value);
                  loadWards(code);
                  setArea({ kind: 'VN', provinceCode: code, wardCode: null });
                }}
                onFocus={() => loadWards(area.provinceCode)}
              >
                {provinces.map((p) => (
                  <option key={p.code} value={p.code}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Phường / xã">
              <select
                value={area.wardCode ?? ''}
                onFocus={() => loadWards(area.provinceCode)}
                onChange={(e) =>
                  setArea({ ...area, wardCode: e.target.value ? Number(e.target.value) : null })
                }
              >
                <option value="">—</option>
                {(wards[area.provinceCode] ?? []).map((w) => (
                  <option key={w.code} value={w.code}>
                    {w.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        )}
        {area?.kind === 'ABROAD' && (
          <div className="grid">
            <Field label="Mã quốc gia" hint="2 chữ cái, ví dụ JP, US, AU">
              <input
                value={area.country}
                maxLength={2}
                onChange={(e) => setArea({ ...area, country: e.target.value.toUpperCase() })}
              />
            </Field>
            <Field label="Múi giờ">
              <select
                value={area.timezone}
                onChange={(e) => setArea({ ...area, timezone: e.target.value })}
              >
                {TIMEZONES.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        )}
      </fieldset>

      <fieldset className="stack">
        <legend>Khung giờ rảnh trong tuần</legend>
        {slots.map((s, i) => (
          <div className="row" key={i}>
            <Field label={`Thứ (khung ${i + 1})`}>
              <select
                value={s.weekday}
                onChange={(e) =>
                  setSlots(
                    slots.map((x, j) => (j === i ? { ...x, weekday: Number(e.target.value) } : x)),
                  )
                }
              >
                {[1, 2, 3, 4, 5, 6, 7].map((d) => (
                  <option key={d} value={d}>
                    {WEEKDAY_LABEL[d]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={`Từ (khung ${i + 1})`}>
              <input
                type="time"
                value={s.start}
                onChange={(e) =>
                  setSlots(slots.map((x, j) => (j === i ? { ...x, start: e.target.value } : x)))
                }
              />
            </Field>
            <Field label={`Đến (khung ${i + 1})`}>
              <input
                type="time"
                value={s.end}
                onChange={(e) =>
                  setSlots(slots.map((x, j) => (j === i ? { ...x, end: e.target.value } : x)))
                }
              />
            </Field>
            <button
              type="button"
              className="btn secondary small"
              onClick={() => setSlots(slots.filter((_, j) => j !== i))}
            >
              Bỏ
            </button>
          </div>
        ))}
        <div>
          <button
            type="button"
            className="btn secondary small"
            onClick={() => setSlots([...slots, { weekday: 1, start: '18:00', end: '20:00' }])}
          >
            Thêm khung giờ
          </button>
        </div>
      </fieldset>

      <ActionButton
        type="submit"
        onClick={async () => {
          setError('');
          setSaved('');
          try {
            const res = await api.put<LearningProfileView>(
              `/students/${initial.studentId}/learning-profile`,
              {
                school: school.trim() || null,
                grade: grade ? Number(grade) : null,
                programme: programme || null,
                subjectLevels: levels
                  .map((l) => ({ ...l, subject: l.subject.trim() }))
                  .filter((l) => l.subject),
                goals: goals.trim() || null,
                area,
                mode: mode || null,
                freeSlots: slots,
              },
            );
            setSaved('Đã lưu hồ sơ học tập.');
            onSaved(res.data);
          } catch (err) {
            setError(familyErrorText(err));
          }
        }}
      >
        Lưu hồ sơ học tập
      </ActionButton>
      {initial.updatedAt && (
        <p className="hint">
          Cập nhật lần cuối <DateTime value={initial.updatedAt} />
          {initial.actedBy && ' (phụ huynh làm thay)'}.
        </p>
      )}
    </form>
  );
}

export function SurveyPage() {
  const { current } = useFamily();
  const surveys = useLoad(
    () => api.get<PlacementSurveyView[]>(`/students/${current.id}/placement-surveys`),
    [current.id],
  );
  const [subject, setSubject] = useState('');
  const [selfLevel, setSelfLevel] = useState('3');
  const [lastScore, setLastScore] = useState('');
  const [weakAreas, setWeakAreas] = useState('');
  const [goal, setGoal] = useState('');
  const [error, setError] = useState('');
  return (
    <>
      <h1>Khảo sát đầu vào của {current.fullName}</h1>
      <p className="muted">
        Bảng hỏi ngắn theo môn để gia sư hiểu em trước buổi đầu. Đây không phải bài kiểm tra và
        không được chấm điểm.
      </p>
      <form className="stack card" onSubmit={(e) => e.preventDefault()}>
        <ErrorBox error={error} />
        <div className="grid">
          <Field label="Môn">
            <input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={50} />
          </Field>
          <Field label="Tự đánh giá mức độ">
            <select value={selfLevel} onChange={(e) => setSelfLevel(e.target.value)}>
              {Object.entries(SELF_LEVEL_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Điểm gần nhất">
            <input
              value={lastScore}
              onChange={(e) => setLastScore(e.target.value)}
              maxLength={20}
            />
          </Field>
        </div>
        <Field label="Phần còn yếu">
          <textarea
            value={weakAreas}
            onChange={(e) => setWeakAreas(e.target.value)}
            maxLength={1000}
            rows={2}
          />
        </Field>
        <Field label="Mục tiêu môn này">
          <textarea
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            maxLength={1000}
            rows={2}
          />
        </Field>
        <ActionButton
          type="submit"
          disabled={!subject.trim()}
          onClick={async () => {
            setError('');
            try {
              await api.post(`/students/${current.id}/placement-surveys`, {
                subject: subject.trim(),
                selfLevel: Number(selfLevel),
                ...(lastScore.trim() && { lastScore: lastScore.trim() }),
                ...(weakAreas.trim() && { weakAreas: weakAreas.trim() }),
                ...(goal.trim() && { goal: goal.trim() }),
              });
              setSubject('');
              setLastScore('');
              setWeakAreas('');
              setGoal('');
              surveys.reload();
            } catch (err) {
              setError(familyErrorText(err));
            }
          }}
        >
          Gửi khảo sát
        </ActionButton>
      </form>
      <Loaded state={surveys}>
        {(list) =>
          list.length === 0 ? (
            <Empty>Chưa có khảo sát nào.</Empty>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Ngày</th>
                    <th>Môn</th>
                    <th>Tự đánh giá</th>
                    <th>Điểm gần nhất</th>
                    <th>Phần còn yếu</th>
                    <th>Mục tiêu</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((s) => (
                    <tr key={s.id}>
                      <td>
                        <DateTime value={s.createdAt} />
                        {s.actedBy && <div className="hint">Phụ huynh làm thay</div>}
                      </td>
                      <td>{s.subject}</td>
                      <td>{SELF_LEVEL_LABEL[s.selfLevel]}</td>
                      <td>{s.lastScore ?? '—'}</td>
                      <td>{s.weakAreas ?? '—'}</td>
                      <td>{s.goal ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        }
      </Loaded>
    </>
  );
}
