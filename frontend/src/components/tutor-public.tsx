'use client';
/**
 * A Tutor's public profile (docs/08 §4.1, docs/10 2.2–2.5), the same for guests and families:
 * verified subjects with "Học phí dự kiến" from the centre's listed prices, verified credentials,
 * real free slots for the next 4 weeks ("Khớp x/y khung giờ" with the learner's free slots),
 * approved ratings without names, and open Classes. Never contact details: requests go through
 * the centre.
 */
import { BadgeCheck, CalendarClock, GraduationCap, MapPin, Star } from 'lucide-react';
import { useState } from 'react';
import { useFavourites } from '@/components/discovery';
import { useLocations } from '@/components/locations';
import { ClassResult, MatchChip, RequestAction, type Audience } from '@/components/search';
import { EmptyState, ErrorBox, Loaded, SectionTitle, useLoad } from '@/components/ui';
import { api } from '@/lib/api';
import {
  gradeRange,
  MODE_LABEL,
  type CatalogItem,
  type ClassMode,
  type FreeSlot,
  type TutorPublicProfile,
} from '@/lib/discovery';
import { formatDate, formatMoney, initialOf, WEEKDAY_LABEL } from '@/lib/format';
import { CREDENTIAL_LABEL, KIND_LABEL } from '@/lib/tutors';
import type { Page } from '@/lib/types';

export function TutorProfileView({
  tutorId,
  audience,
  slots,
}: {
  tutorId: string;
  audience: Audience;
  /** A guest's picked slots (`1@18:00-21:00,…`), to show "Khớp x/y". */
  slots?: string;
}) {
  const [mode, setMode] = useState<ClassMode>('OFFLINE');
  const family = audience.kind === 'family' ? audience : null;
  const profile = useLoad(
    () =>
      api.get<TutorPublicProfile>(`/tutors/directory/${tutorId}`, {
        mode,
        grade: family?.grade ?? undefined,
        ...(family ? { slotsOf: family.slotsOf } : slots ? { slots } : {}),
      }),
    [tutorId, mode, family?.slotsOf, slots],
  );
  const classes = useLoad(
    () =>
      api
        .get<Page<CatalogItem>>('/classes/catalog', { tutorId, pageSize: 50 })
        .then((p) => p.items),
    [tutorId],
  );
  const fav = useFavourites(!!family);
  const { label } = useLocations(profile.data?.areas ?? []);
  return (
    <Loaded state={profile}>
      {(t) => {
        const name = t.displayName ?? 'Gia sư';
        return (
          <>
            <header className="profile-head">
              <span className="avatar huge" aria-hidden="true">
                {initialOf(name)}
              </span>
              <div className="stack">
                <h1>{name}</h1>
                <div className="meta">
                  <span className="badge green">
                    <BadgeCheck size={14} aria-hidden="true" />
                    Đã xác minh bởi Trung tâm
                  </span>
                  <span>
                    <GraduationCap size={14} aria-hidden="true" />
                    {t.kind ? KIND_LABEL[t.kind] : 'Gia sư'}
                    {t.school && ` · ${t.school}`}
                  </span>
                  <span>
                    <MapPin size={14} aria-hidden="true" />
                    {t.areas.map(label).join('; ') || 'Chưa ghi khu vực'}
                  </span>
                </div>
                <div className="row">
                  <span className="badge">{t.stats.sessionsTaught} buổi đã dạy</span>
                  <span className="badge">{t.stats.studentsTaught} học sinh</span>
                  {t.stats.averageRating === null ? (
                    <span className="badge">Chưa có đánh giá</span>
                  ) : (
                    <span className="badge star">
                      <Star size={12} aria-hidden="true" fill="currentColor" />
                      {t.stats.averageRating.toFixed(1)}/5 ({t.stats.ratingCount} đánh giá)
                    </span>
                  )}
                  <MatchChip m={t.slotMatch} />
                </div>
              </div>
              <div className="profile-actions">
                {family && (
                  <button
                    type="button"
                    className="btn secondary"
                    aria-pressed={fav.hasTutor(t.tutorId)}
                    onClick={() => void fav.toggle('tutors', t.tutorId, !fav.hasTutor(t.tutorId))}
                  >
                    {fav.hasTutor(t.tutorId) ? '★ Đã yêu thích' : '☆ Yêu thích'}
                  </button>
                )}
                <RequestAction
                  audience={audience}
                  target={{
                    tutorId: t.tutorId,
                    subjects: [...new Set(t.subjects.map((s) => s.subject))],
                  }}
                  name={name}
                />
              </div>
            </header>
            <ErrorBox error={fav.error} />
            <p className="hint">
              Trung tâm không hiện số điện thoại hay email của gia sư: mọi yêu cầu, buổi học thử và
              học phí đều qua trung tâm.
            </p>

            <div className="two-col">
              <div>
                <section className="card" aria-label="Môn dạy">
                  <div className="row between">
                    <h2>Môn dạy và học phí dự kiến</h2>
                    <div className="chips" role="group" aria-label="Hình thức để tính học phí">
                      {(['OFFLINE', 'ONLINE'] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          className="chip"
                          aria-pressed={mode === m}
                          onClick={() => setMode(m)}
                        >
                          {MODE_LABEL[m]}
                        </button>
                      ))}
                    </div>
                  </div>
                  <ul className="list flat">
                    {t.subjects.map((s) => (
                      <li key={`${s.subject}-${s.gradeFrom}-${s.gradeTo}`}>
                        <span>
                          <b>{s.subject}</b> <span className="hint">{gradeRange(s)}</span>
                        </span>
                        <span>
                          {s.estimatedFee ? (
                            <>
                              <span className="fee">{formatMoney(s.estimatedFee.amount)}</span>
                              <span className="hint">/buổi</span>
                            </>
                          ) : (
                            <span className="hint">Chưa có giá niêm yết</span>
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="hint">
                    Học phí dự kiến lấy từ bảng học phí niêm yết của trung tâm
                    {family?.grade ? ` cho lớp ${family.grade}` : ''}, áp dụng khi trung tâm xếp lớp
                    mới theo yêu cầu của bạn. Lớp đang tuyển sinh có học phí riêng của lớp (cũng do
                    trung tâm niêm yết). Học phí luôn đóng cho trung tâm.
                  </p>
                </section>

                <section className="card" aria-label="Chứng chỉ">
                  <h2>Bằng cấp, chứng chỉ</h2>
                  {t.certificates.length === 0 ? (
                    <p className="hint">Chưa có chứng chỉ công khai.</p>
                  ) : (
                    <ul className="list flat">
                      {t.certificates.map((c, i) => (
                        <li key={i}>
                          <span>
                            {CREDENTIAL_LABEL[c.kind]}: <b>{c.title}</b>{' '}
                            <span className="hint">({c.issuer})</span>
                            {c.score && <> · điểm {c.score}</>}
                          </span>
                          <span className="badge green">{c.verification}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                {t.ratings && t.ratings.length > 0 && (
                  <section className="card" aria-label="Đánh giá">
                    <h2>Đánh giá của học sinh, phụ huynh</h2>
                    <p className="hint">Đã được trung tâm duyệt; không hiện tên người đánh giá.</p>
                    <ul className="list flat">
                      {t.ratings.map((r, i) => (
                        <li key={i}>
                          <span>
                            <span className="stars" aria-label={`${r.score} trên 5 sao`}>
                              {'★'.repeat(r.score)}
                              {'☆'.repeat(5 - r.score)}
                            </span>{' '}
                            {r.comment && <>“{r.comment}”</>}
                          </span>
                          <span className="hint">
                            tháng {r.month.slice(5)}/{r.month.slice(0, 4)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
              </div>

              <section className="card" aria-label="Lịch trống">
                <h2>
                  <CalendarClock size={18} aria-hidden="true" /> Lịch trống 4 tuần tới
                </h2>
                <p className="hint">Khung giờ dạy của gia sư, đã trừ các buổi đã xếp.</p>
                <FreeSlots slots={t.freeSlots} />
              </section>
            </div>

            <section aria-label="Lớp đang tuyển sinh">
              <SectionTitle title="Lớp đang tuyển sinh" />
              <Loaded state={classes}>
                {(items) =>
                  items.length === 0 ? (
                    <EmptyState title="Gia sư chưa có lớp nào đang tuyển sinh">
                      Gửi yêu cầu để trung tâm xếp lớp riêng với gia sư này.
                    </EmptyState>
                  ) : (
                    <div className="result-list">
                      {items.map((c) => (
                        <ClassResult
                          key={c.id}
                          c={c}
                          tutorName={name}
                          audience={audience}
                          favourite={family ? fav.hasClass(c.id) : undefined}
                          onFavourite={family ? (on) => fav.toggle('classes', c.id, on) : undefined}
                        />
                      ))}
                    </div>
                  )
                }
              </Loaded>
            </section>
          </>
        );
      }}
    </Loaded>
  );
}

/** Free slots grouped by date. */
function FreeSlots({ slots }: { slots: FreeSlot[] }) {
  if (slots.length === 0)
    return <p className="hint">Gia sư chưa còn giờ trống trong 4 tuần tới.</p>;
  const byDate = new Map<string, FreeSlot[]>();
  for (const s of slots) byDate.set(s.date, [...(byDate.get(s.date) ?? []), s]);
  return (
    <ul className="free-slots">
      {[...byDate].map(([date, list]) => (
        <li key={date}>
          <span className="free-date">
            {WEEKDAY_LABEL[list[0].weekday]} {formatDate(date).slice(0, 5)}
          </span>
          <span className="chips">
            {list.map((s) => (
              <span key={s.startTime} className="slot-chip">
                {s.startTime}–{s.endTime}
                {s.timezone !== 'Asia/Ho_Chi_Minh' && ` (${s.timezone})`}
              </span>
            ))}
          </span>
        </li>
      ))}
    </ul>
  );
}
