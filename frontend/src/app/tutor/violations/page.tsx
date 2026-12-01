'use client';
/**
 * "Vi phạm của tôi" (docs/11 §5): the Tutor's violations, newest first, with the penalty, where
 * each stands and a form to explain it within 3 days. Only the Admin accepts or rejects.
 */
import Link from 'next/link';
import { useState } from 'react';
import {
  ActionButton,
  Badge,
  DateText,
  DateTime,
  Empty,
  ErrorBox,
  Field,
  Loaded,
  Notice,
  useLoad,
} from '@/components/ui';
import { api, describeError } from '@/lib/api';
import { formatMoney } from '@/lib/format';
import {
  penaltyText,
  SEVERITY_LABEL,
  STATUS_LABEL,
  VIOLATION_LABEL,
  type ViolationType,
  type ViolationView,
} from '@/lib/violations';

interface Mine {
  violations: ViolationView[];
  counts: { byType: Partial<Record<ViolationType, number>>; penaltiesApplied: number };
}

function Explain({ v, onDone }: { v: ViolationView; onDone: (v: ViolationView) => void }) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  return (
    <div className="stack">
      <Field label="Giải trình của bạn (gửi một lần, Admin xem xét)">
        <textarea
          rows={3}
          maxLength={1000}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </Field>
      <ErrorBox error={error} />
      <div>
        <ActionButton
          disabled={!text.trim()}
          onClick={async () => {
            setError('');
            try {
              const { data } = await api.post<ViolationView>(
                `/tutors/me/violations/${v.id}/explanation`,
                { explanation: text.trim() },
              );
              onDone(data);
            } catch (err) {
              setError(describeError(err));
            }
          }}
        >
          Gửi giải trình
        </ActionButton>
      </div>
    </div>
  );
}

export default function MyViolationsPage() {
  const state = useLoad(() => api.get<Mine>('/tutors/me/violations'), []);
  const [message, setMessage] = useState('');

  return (
    <>
      <h1>Vi phạm của tôi</h1>
      <p className="hint">
        Bạn có 3 ngày để giải trình một vi phạm. Quá hạn hoặc Admin không chấp nhận thì tiền phạt
        được trừ vào tiền công của tháng xảy ra vi phạm. Xem mức phạt ở{' '}
        <Link href="/tutor/rules">Nội quy &amp; Quy định</Link>.
      </p>
      {message && <Notice tone="success">{message}</Notice>}
      <Loaded state={state}>
        {(data) =>
          data.violations.length === 0 ? (
            <Empty>Chưa có vi phạm nào được ghi nhận. Cảm ơn bạn đã dạy đúng quy định.</Empty>
          ) : (
            <>
              <p>
                Tiền phạt đã trừ: <b>{formatMoney(data.counts.penaltiesApplied)}</b>
              </p>
              <ul className="stack" style={{ listStyle: 'none', padding: 0 }}>
                {data.violations.map((v) => {
                  const open =
                    v.status === 'AWAITING_EXPLANATION' && new Date(v.explainBy) > new Date();
                  return (
                    <li key={v.id} className="card stack">
                      <div className="row between">
                        <b>
                          {VIOLATION_LABEL[v.type]} – lần {v.occurrence}
                        </b>
                        <span className="row">
                          <Badge tone={SEVERITY_LABEL[v.severity][1]}>
                            {SEVERITY_LABEL[v.severity][0]}
                          </Badge>
                          <Badge tone={STATUS_LABEL[v.status][1]}>
                            {STATUS_LABEL[v.status][0]}
                          </Badge>
                        </span>
                      </div>
                      <span>{v.detail}</span>
                      <span className="hint">
                        Ngày <DateText value={v.occurredAt} /> · {penaltyText(v)}
                        {v.source === 'AUTO' ? ' · hệ thống tự phát hiện' : ' · trung tâm ghi nhận'}
                      </span>
                      {v.explanation && (
                        <span>
                          Giải trình (<DateTime value={v.explainedAt} />
                          ): {v.explanation}
                        </span>
                      )}
                      {v.decisionNote && <span>Ý kiến của Admin: {v.decisionNote}</span>}
                      {open && (
                        <>
                          <span className="hint">
                            Hạn giải trình: <DateTime value={v.explainBy} />
                          </span>
                          <Explain
                            v={v}
                            onDone={(next) => {
                              state.setData({
                                ...data,
                                violations: data.violations.map((x) =>
                                  x.id === next.id ? next : x,
                                ),
                              });
                              setMessage('Đã gửi giải trình. Admin sẽ xem xét.');
                            }}
                          />
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
            </>
          )
        }
      </Loaded>
    </>
  );
}
