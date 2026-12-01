'use client';
/**
 * The Tutor's Join / Start / End buttons for one Session (docs/11 §4.2), shown in order: "Vào lớp"
 * opens the room (or says the Tutor has arrived, for a class with no link), "Bắt đầu" starts the
 * lesson, "Kết thúc" ends it. The times pressed are what late starts and early ends are checked
 * against; they are not Attendance.
 */
import { DoorOpen, Play, Square, Video } from 'lucide-react';
import { useState } from 'react';
import { ActionButton, ErrorBox } from './ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { vnTime } from '@/lib/timgiasu';
import type { SessionView } from '@/lib/types';

const OPENS_EARLY_MS = 15 * 60_000;
const END_UNTIL_MS = 24 * 3_600_000;
const LIVE = ['SCHEDULED', 'IN_PROGRESS', 'COMPLETED'];

export function SessionCheckIn({
  session: s,
  joinUrl,
  offline = false,
  onChanged,
}: {
  session: SessionView;
  /** The room link, opened by "Vào lớp"; none when the class has no link yet. */
  joinUrl?: string | null;
  /** An OFFLINE class: the first button says the Tutor has arrived. */
  offline?: boolean;
  onChanged: (message: string) => void;
}) {
  const { session: me } = useAuth();
  const [error, setError] = useState<unknown>(null);
  const [now] = useState(Date.now); // the time the card was shown
  const startsAt = Date.parse(s.startsAt);
  const endsAt = Date.parse(s.endsAt);
  const inWindow = now >= startsAt - OPENS_EARLY_MS && now < endsAt;
  const own = !!me?.userId && me.userId === s.tutorId;

  const canJoin = own && LIVE.includes(s.status) && inWindow && !s.joinedAt;
  // Attendance taken before Start still lets the Tutor record when the lesson began.
  const canStart = LIVE.includes(s.status) && inWindow && !s.startedAt;
  const canEnd =
    (s.status === 'IN_PROGRESS' || s.status === 'COMPLETED') &&
    !!s.startedAt &&
    !s.endedAt &&
    now <= endsAt + END_UNTIL_MS;
  const reopen = own && !!joinUrl && !!s.joinedAt && LIVE.includes(s.status) && now < endsAt;

  async function press(path: 'join' | 'start' | 'end', done: string) {
    setError(null);
    try {
      await api.post(`/sessions/${s.id}/${path}`);
      onChanged(done);
    } catch (err) {
      setError(err);
    }
  }

  function join() {
    // Open the room first, inside the click, so the browser does not block the new tab.
    if (joinUrl) window.open(joinUrl, '_blank', 'noopener,noreferrer');
    return press('join', offline ? 'Đã ghi nhận bạn tới lớp.' : 'Đã vào lớp.');
  }

  const pressed = [
    s.joinedAt && `Vào lớp ${vnTime(s.joinedAt)}`,
    s.startedAt && `Bắt đầu ${vnTime(s.startedAt)}`,
    s.endedAt && `Kết thúc ${vnTime(s.endedAt)}`,
  ].filter(Boolean);

  if (!canJoin && !canStart && !canEnd && !reopen && pressed.length === 0) return null;
  return (
    <div className="stack" style={{ gap: '0.25rem' }}>
      <div className="row">
        {canJoin && (
          <ActionButton onClick={join}>
            {offline ? (
              <DoorOpen size={16} aria-hidden="true" />
            ) : (
              <Video size={16} aria-hidden="true" />
            )}
            {offline ? 'Đã tới lớp' : 'Vào lớp'}
          </ActionButton>
        )}
        {reopen && (
          <a
            className="btn secondary small"
            href={joinUrl!}
            target="_blank"
            rel="noreferrer noopener"
          >
            <Video size={16} aria-hidden="true" />
            Mở lại phòng học
          </a>
        )}
        {canStart && (
          <ActionButton
            variant={canJoin ? 'secondary' : 'primary'}
            onClick={() => press('start', 'Đã bắt đầu buổi học.')}
          >
            <Play size={16} aria-hidden="true" />
            Bắt đầu
          </ActionButton>
        )}
        {canEnd && (
          <ActionButton variant="secondary" onClick={() => press('end', 'Đã kết thúc buổi học.')}>
            <Square size={16} aria-hidden="true" />
            Kết thúc
          </ActionButton>
        )}
      </div>
      {pressed.length > 0 && <span className="hint">{pressed.join(' · ')}</span>}
      <ErrorBox error={error} />
    </div>
  );
}
