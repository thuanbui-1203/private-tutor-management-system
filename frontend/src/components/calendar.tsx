'use client';
/**
 * The month calendar (docs/10 2.8): Sessions and assignment due dates of one month from
 * `GET /academic/calendar`, as a grid on wide screens and a day-by-day agenda on phones.
 */
import Link from 'next/link';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { EmptyState, Loaded, useLoad } from '@/components/ui';
import { WORK_STATUS_LABEL } from '@/lib/academic';
import { api } from '@/lib/api';
import {
  addDays,
  formatDate,
  monthEnd,
  todayVn,
  weekdayOf,
  WEEKDAY_LABEL,
  WEEKDAY_SHORT,
} from '@/lib/format';
import { SESSION_STATUS_LABEL } from '@/lib/labels';
import { vnDate, vnTime, type CalendarEvent, type CalendarView } from '@/lib/timgiasu';

const MONTHS = (m: string) => `Tháng ${Number(m.slice(5, 7))}/${m.slice(0, 4)}`;

function shiftMonth(month: string, by: number) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return d.toISOString().slice(0, 7);
}

const dayOf = (e: CalendarEvent) => vnDate(e.kind === 'SESSION' ? e.startsAt : e.dueAt);

function label(e: CalendarEvent, className: (id: string) => string) {
  if (e.kind === 'SESSION') return `${vnTime(e.startsAt)} ${className(e.classId)}`;
  return `Hạn nộp ${vnTime(e.dueAt)}: ${e.title}`;
}

function detail(e: CalendarEvent) {
  if (e.kind === 'SESSION')
    return e.status === 'SCHEDULED' ? '' : ` (${SESSION_STATUS_LABEL[e.status] ?? e.status})`;
  return e.work ? ` (${WORK_STATUS_LABEL[e.work]})` : '';
}

export function MonthCalendar({
  studentId,
  classNames,
  hrefOf,
}: {
  studentId?: string;
  classNames: Map<string, string>;
  hrefOf?: (e: CalendarEvent) => string | undefined;
}) {
  const today = todayVn();
  const [month, setMonth] = useState(today.slice(0, 7));
  const from = `${month}-01`;
  const to = monthEnd(from);
  const cal = useLoad(
    () => api.get<CalendarView>('/academic/calendar', { from, to, studentId }),
    [from, studentId],
  );
  const className = (id: string) => classNames.get(id) ?? 'Lớp học';
  // A Monday-first grid that covers the whole month.
  const firstWd = new Date(`${from}T00:00:00Z`).getUTCDay() || 7;
  const start = addDays(from, 1 - firstWd);
  const days: string[] = [];
  for (let d = start; d <= to || days.length % 7 !== 0; d = addDays(d, 1)) days.push(d);

  return (
    <section aria-label="Lịch tháng">
      <div className="row between" style={{ marginBottom: 'var(--s-3)' }}>
        <h2 style={{ margin: 0 }} aria-live="polite">
          {MONTHS(month)}
        </h2>
        <div className="row">
          <button
            type="button"
            className="btn secondary small"
            onClick={() => setMonth(shiftMonth(month, -1))}
            aria-label="Tháng trước"
          >
            <ChevronLeft size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="btn secondary small"
            onClick={() => setMonth(today.slice(0, 7))}
          >
            Tháng này
          </button>
          <button
            type="button"
            className="btn secondary small"
            onClick={() => setMonth(shiftMonth(month, 1))}
            aria-label="Tháng sau"
          >
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </div>
      </div>
      <div className="row" style={{ marginBottom: 'var(--s-3)' }}>
        <span className="cal-ev" style={{ display: 'inline-block' }}>
          Buổi học
        </span>
        <span className="cal-ev due" style={{ display: 'inline-block' }}>
          Hạn nộp bài
        </span>
      </div>
      <Loaded state={cal}>
        {(c) => {
          const byDay = new Map<string, CalendarEvent[]>();
          for (const e of c.events) byDay.set(dayOf(e), [...(byDay.get(dayOf(e)) ?? []), e]);
          const ev = (e: CalendarEvent) => {
            const href = hrefOf?.(e);
            const cls = `cal-ev${e.kind === 'DUE' ? ' due' : ''}${e.kind === 'SESSION' && (e.status === 'CANCELLED' || e.status === 'RESCHEDULED') ? ' cancelled' : ''}`;
            const text = label(e, className) + detail(e);
            return href ? (
              <Link key={e.id} className={cls} href={href} title={text}>
                {text}
              </Link>
            ) : (
              <span key={e.id} className={cls} title={text}>
                {text}
              </span>
            );
          };
          const agendaDays = [...byDay.keys()].sort();
          return (
            <>
              <div className="cal">
                <div className="cal-head" aria-hidden="true">
                  {[1, 2, 3, 4, 5, 6, 7].map((d) => (
                    <div key={d} title={WEEKDAY_LABEL[d]}>
                      {WEEKDAY_SHORT[d]}
                    </div>
                  ))}
                </div>
                <div className="cal-grid">
                  {days.map((d) => (
                    <div
                      key={d}
                      className={`cal-day${d.slice(0, 7) !== month ? ' other' : ''}${d === today ? ' today' : ''}`}
                    >
                      <span className="num" aria-hidden="true">
                        {Number(d.slice(8))}
                      </span>
                      <span className="sr-only">{formatDate(d)}</span>
                      {(byDay.get(d) ?? []).map(ev)}
                    </div>
                  ))}
                </div>
                <div className="cal-agenda">
                  {agendaDays.length === 0 ? (
                    <div style={{ padding: 'var(--s-4)' }}>
                      <EmptyState
                        icon={CalendarDays}
                        title="Tháng này chưa có buổi học hay hạn nộp"
                      />
                    </div>
                  ) : (
                    <ul className="list" style={{ border: 0 }}>
                      {agendaDays.map((d) => (
                        <li key={d} style={{ display: 'block' }}>
                          <div className="title">
                            {weekdayOf(d)}, {formatDate(d)}
                            {d === today && <span className="badge violet"> Hôm nay</span>}
                          </div>
                          {byDay.get(d)!.map(ev)}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
              {c.events.length === 0 && (
                <p className="hint" style={{ marginTop: 'var(--s-2)' }}>
                  Tháng này chưa có buổi học hay hạn nộp nào.
                </p>
              )}
            </>
          );
        }}
      </Loaded>
    </section>
  );
}
