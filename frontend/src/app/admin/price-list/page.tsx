'use client';
/**
 * The centre's listed price list (docs/10 2.1): the Admin adds, edits and removes rows; Staff
 * read every row, past and upcoming. Families see the rows in force on the public page and as
 * "Học phí dự kiến" in the Tutor directory, never a Tutor's pay.
 */
import { CurrencyInput } from '@/components/currency-input';
import { Pencil, Plus, Tags, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { gradeText } from '@/components/public';
import {
  ActionButton,
  Badge,
  Confirm,
  EmptyState,
  ErrorBox,
  Field,
  Loaded,
  PageHead,
  useLoad,
  useToast,
} from '@/components/ui';
import { SUBJECTS } from '@/components/search';
import { api, describeError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { MODE_LABEL } from '@/lib/discovery';
import { formatDate, formatMoney, todayVn } from '@/lib/format';
import { FEE_TYPE_LABEL } from '@/lib/labels';
import type { PriceList, PriceRow } from '@/lib/timgiasu';

const STATE: Record<NonNullable<PriceRow['state']>, [string, string]> = {
  CURRENT: ['Đang áp dụng', 'green'],
  UPCOMING: ['Sắp áp dụng', 'violet'],
  PAST: ['Đã thay', 'neutral'],
};

type Draft = Omit<PriceRow, 'id' | 'state' | 'amount' | 'gradeFrom' | 'gradeTo'> & {
  amount: string;
  gradeFrom: string;
  gradeTo: string;
};

const EMPTY: Draft = {
  subject: '',
  gradeFrom: '1',
  gradeTo: '12',
  mode: 'OFFLINE',
  feeType: 'PER_SESSION',
  amount: '',
  effectiveFrom: todayVn(),
};

const priceErrors = {
  409: 'Đã có dòng giá cùng môn, khối, hình thức, loại phí và ngày áp dụng (hoặc khối bị ngược).',
  400: 'Kiểm tra lại: cần môn, khối từ 1 đến 12 (từ ≤ đến), số tiền và ngày áp dụng.',
};

export default function PriceListPage() {
  const isAdmin = useAuth().session?.role === 'ADMIN';
  const list = useLoad(() => api.get<PriceList>('/price-list', { all: 'true' }));
  const [editing, setEditing] = useState<PriceRow | 'new' | null>(null);
  const [removing, setRemoving] = useState<PriceRow | null>(null);
  const [error, setError] = useState('');
  const toast = useToast();
  return (
    <>
      <PageHead
        title="Bảng học phí niêm yết"
        sub="Giá mỗi buổi (hoặc tháng) theo môn × khối × hình thức. Gia đình chỉ thấy giá này, không bao giờ thấy công của gia sư."
      >
        {isAdmin && editing === null && (
          <button type="button" className="btn primary" onClick={() => setEditing('new')}>
            <Plus size={18} aria-hidden="true" />
            Thêm dòng giá
          </button>
        )}
      </PageHead>
      {!isAdmin && (
        <p className="hint">Giáo vụ xem được cả bảng; chỉ quản trị viên thêm, sửa, xóa.</p>
      )}
      {editing !== null && (
        <PriceForm
          row={editing === 'new' ? null : editing}
          onDone={(saved) => {
            setEditing(null);
            if (saved) {
              toast(saved);
              list.reload();
            }
          }}
        />
      )}
      <ErrorBox error={error} />
      <Loaded state={list}>
        {(p) =>
          p.items.length === 0 ? (
            <EmptyState icon={Tags} title="Chưa có dòng giá nào">
              {isAdmin ? 'Thêm dòng đầu tiên: môn, khối, hình thức và số tiền.' : null}
            </EmptyState>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Môn</th>
                    <th>Khối</th>
                    <th>Hình thức</th>
                    <th>Loại phí</th>
                    <th className="num">Số tiền</th>
                    <th>Áp dụng từ</th>
                    <th>Trạng thái</th>
                    {isAdmin && <th aria-label="Thao tác" />}
                  </tr>
                </thead>
                <tbody>
                  {[...p.items]
                    .sort(
                      (a, b) =>
                        a.subject.localeCompare(b.subject, 'vi') ||
                        a.gradeFrom - b.gradeFrom ||
                        a.mode.localeCompare(b.mode) ||
                        b.effectiveFrom.localeCompare(a.effectiveFrom),
                    )
                    .map((r) => (
                      <tr key={r.id}>
                        <td>
                          <b>{r.subject}</b>
                        </td>
                        <td>{gradeText(r)}</td>
                        <td>{MODE_LABEL[r.mode]}</td>
                        <td>{FEE_TYPE_LABEL[r.feeType]}</td>
                        <td className="num">{formatMoney(r.amount)}</td>
                        <td>{formatDate(r.effectiveFrom)}</td>
                        <td>
                          {r.state && <Badge tone={STATE[r.state][1]}>{STATE[r.state][0]}</Badge>}
                        </td>
                        {isAdmin && (
                          <td className="row end">
                            <button
                              type="button"
                              className="btn ghost small"
                              onClick={() => setEditing(r)}
                              aria-label={`Sửa giá ${r.subject} ${gradeText(r)} ${MODE_LABEL[r.mode]}`}
                            >
                              <Pencil size={16} aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              className="btn ghost small"
                              onClick={() => setRemoving(r)}
                              aria-label={`Xóa giá ${r.subject} ${gradeText(r)} ${MODE_LABEL[r.mode]}`}
                            >
                              <Trash2 size={16} aria-hidden="true" />
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )
        }
      </Loaded>
      <Confirm
        open={!!removing}
        title="Xóa dòng giá?"
        confirmLabel="Xóa"
        onCancel={() => setRemoving(null)}
        onConfirm={async () => {
          setError('');
          try {
            await api.delete(`/price-list/${removing!.id}`);
            toast('Đã xóa dòng giá.');
            list.reload();
          } catch (err) {
            setError(describeError(err));
          } finally {
            setRemoving(null);
          }
        }}
      >
        <p>
          {removing &&
            `${removing.subject}, ${gradeText(removing)}, ${MODE_LABEL[removing.mode]}: ${formatMoney(removing.amount)}. Học phí dự kiến trong danh bạ gia sư sẽ cập nhật theo.`}
        </p>
      </Confirm>
    </>
  );
}

function PriceForm({ row, onDone }: { row: PriceRow | null; onDone: (saved?: string) => void }) {
  const [d, setD] = useState<Draft>(
    row
      ? {
          ...row,
          amount: String(row.amount),
          gradeFrom: String(row.gradeFrom),
          gradeTo: String(row.gradeTo),
        }
      : EMPTY,
  );
  const [error, setError] = useState('');
  const set = (k: keyof Draft) => (e: { target: { value: string } }) =>
    setD((x) => ({ ...x, [k]: e.target.value }));
  const grades = Array.from({ length: 12 }, (_, i) => i + 1);
  return (
    <form
      className="card stack"
      aria-label={row ? 'Sửa dòng giá' : 'Thêm dòng giá'}
      onSubmit={(e) => e.preventDefault()}
    >
      <h2>{row ? 'Sửa dòng giá' : 'Thêm dòng giá'}</h2>
      <div className="grid">
        <Field label="Môn học">
          <input value={d.subject} list="price-subjects" onChange={set('subject')} />
        </Field>
        <datalist id="price-subjects">
          {SUBJECTS.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
        <Field label="Từ lớp">
          <select value={d.gradeFrom} onChange={set('gradeFrom')}>
            {grades.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Đến lớp">
          <select value={d.gradeTo} onChange={set('gradeTo')}>
            {grades.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Hình thức">
          <select value={d.mode} onChange={set('mode')}>
            <option value="OFFLINE">{MODE_LABEL.OFFLINE}</option>
            <option value="ONLINE">{MODE_LABEL.ONLINE}</option>
          </select>
        </Field>
        <Field label="Loại phí">
          <select value={d.feeType} onChange={set('feeType')}>
            <option value="PER_SESSION">{FEE_TYPE_LABEL.PER_SESSION}</option>
            <option value="MONTHLY">{FEE_TYPE_LABEL.MONTHLY}</option>
          </select>
        </Field>
        <Field label="Số tiền (VND)">
          <CurrencyInput
            value={d.amount}
            onValueChange={(v) => set('amount')({ target: { value: v } })}
          />
        </Field>
        <Field label="Áp dụng từ ngày">
          <input type="date" value={d.effectiveFrom} onChange={set('effectiveFrom')} />
        </Field>
      </div>
      <ErrorBox error={error} />
      <div className="row">
        <ActionButton
          type="submit"
          busyLabel="Đang lưu…"
          onClick={async () => {
            setError('');
            const body = {
              subject: d.subject.trim(),
              gradeFrom: Number(d.gradeFrom),
              gradeTo: Number(d.gradeTo),
              mode: d.mode,
              feeType: d.feeType,
              amount: Number(d.amount),
              effectiveFrom: d.effectiveFrom,
            };
            if (!body.subject || !body.amount) {
              setError('Cần tên môn và số tiền.');
              return;
            }
            if (body.gradeFrom > body.gradeTo) {
              setError('Khối "từ" phải nhỏ hơn hoặc bằng khối "đến".');
              return;
            }
            try {
              if (row) await api.patch(`/price-list/${row.id}`, body);
              else await api.post('/price-list', body);
              onDone(row ? 'Đã lưu dòng giá.' : 'Đã thêm dòng giá.');
            } catch (err) {
              setError(describeError(err, priceErrors));
            }
          }}
        >
          {row ? 'Lưu dòng giá' : 'Thêm dòng giá'}
        </ActionButton>
        <button type="button" className="btn secondary" onClick={() => onDone()}>
          Hủy
        </button>
      </div>
    </form>
  );
}
