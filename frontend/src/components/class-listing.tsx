'use client';
/**
 * What families see of a Class in the catalog (docs/08 §4.1): grades, online or at a place, and a
 * short description. Shared by the new-Class form and the Class page.
 */
import { useState } from 'react';
import { useLocations } from '@/components/locations';
import { ActionButton, ErrorBox, Field } from '@/components/ui';
import { api, describeError } from '@/lib/api';
import { gradeRange, MODE_LABEL, type ClassMode } from '@/lib/discovery';
import type { ClassView } from '@/lib/types';

export interface Listing {
  gradeFrom: string;
  gradeTo: string;
  mode: '' | ClassMode;
  provinceCode: string;
  wardCode: string;
  description: string;
}

export const EMPTY_LISTING: Listing = {
  gradeFrom: '',
  gradeTo: '',
  mode: '',
  provinceCode: '',
  wardCode: '',
  description: '',
};

export const listingOf = (c: ClassView): Listing => ({
  gradeFrom: c.gradeFrom?.toString() ?? '',
  gradeTo: c.gradeTo?.toString() ?? '',
  mode: c.mode ?? '',
  provinceCode: c.provinceCode?.toString() ?? '',
  wardCode: c.wardCode?.toString() ?? '',
  description: c.description ?? '',
});

/** A Vietnamese problem with the listing, or null. */
export function listingError(l: Listing): string | null {
  if (!!l.gradeFrom !== !!l.gradeTo) return 'Chọn cả khối từ và khối đến, hoặc để trống cả hai.';
  if (l.gradeFrom && Number(l.gradeFrom) > Number(l.gradeTo))
    return 'Khối từ không được lớn hơn khối đến.';
  return null;
}

/** The request body for the listing fields (null clears one). */
export function listingBody(l: Listing) {
  const num = (v: string) => (v ? Number(v) : null);
  const offline = l.mode === 'OFFLINE';
  return {
    gradeFrom: num(l.gradeFrom),
    gradeTo: num(l.gradeTo),
    mode: l.mode || null,
    provinceCode: offline ? num(l.provinceCode) : null,
    wardCode: offline && l.provinceCode ? num(l.wardCode) : null,
    description: l.description.trim() || null,
  };
}

const GRADES = Array.from({ length: 12 }, (_, i) => i + 1);

export function ListingFields({
  value,
  onChange,
}: {
  value: Listing;
  onChange: (l: Listing) => void;
}) {
  // The wards of a province already chosen are loaded too (useLocations loads the wards of the
  // LOCAL areas that name a ward, so any ward code will do here).
  const chosen = Number(value.provinceCode);
  const { provinces, wards, loadWards } = useLocations(
    chosen ? [{ kind: 'LOCAL', provinceCode: chosen, wardCode: Number(value.wardCode) || 1 }] : [],
  );
  const set = (patch: Partial<Listing>) => onChange({ ...value, ...patch });
  return (
    <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0 }}>
      <legend className="field-label">Thông tin tuyển sinh (hiển thị ở trang Tìm lớp)</legend>
      <div className="grid">
        <Field label="Khối từ">
          <select value={value.gradeFrom} onChange={(e) => set({ gradeFrom: e.target.value })}>
            <option value="">Không theo khối</option>
            {GRADES.map((g) => (
              <option key={g} value={g}>
                Lớp {g}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Khối đến">
          <select value={value.gradeTo} onChange={(e) => set({ gradeTo: e.target.value })}>
            <option value="">Không theo khối</option>
            {GRADES.map((g) => (
              <option key={g} value={g}>
                Lớp {g}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Hình thức học">
          <select
            value={value.mode}
            onChange={(e) => set({ mode: e.target.value as Listing['mode'] })}
          >
            <option value="">Chưa chọn</option>
            <option value="OFFLINE">{MODE_LABEL.OFFLINE}</option>
            <option value="ONLINE">{MODE_LABEL.ONLINE}</option>
          </select>
        </Field>
        {value.mode === 'OFFLINE' && (
          <>
            <Field label="Tỉnh / thành phố học">
              <select
                value={value.provinceCode}
                onChange={(e) => {
                  set({ provinceCode: e.target.value, wardCode: '' });
                  if (e.target.value) loadWards(Number(e.target.value));
                }}
              >
                <option value="">Chưa chọn</option>
                {provinces.map((p) => (
                  <option key={p.code} value={p.code}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
            {value.provinceCode && (
              <Field label="Phường / xã">
                <select value={value.wardCode} onChange={(e) => set({ wardCode: e.target.value })}>
                  <option value="">Cả tỉnh</option>
                  {(wards[Number(value.provinceCode)] ?? []).map((w) => (
                    <option key={w.code} value={w.code}>
                      {w.name}
                    </option>
                  ))}
                </select>
              </Field>
            )}
          </>
        )}
      </div>
      <Field label="Giới thiệu lớp" hint="Không ghi số điện thoại hay email">
        <textarea
          maxLength={1000}
          value={value.description}
          onChange={(e) => set({ description: e.target.value })}
        />
      </Field>
    </fieldset>
  );
}

/** The listing on the Class page, with an editor while the Class is open. */
export function ListingSection({
  cls,
  onSaved,
}: {
  cls: ClassView;
  onSaved: (c: ClassView) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState<Listing>(() => listingOf(cls));
  const [error, setError] = useState('');
  const { label } = useLocations(
    cls.provinceCode
      ? [{ kind: 'LOCAL', provinceCode: cls.provinceCode, wardCode: cls.wardCode }]
      : [],
  );
  if (!editing) {
    return (
      <section className="card stack" aria-label="Thông tin tuyển sinh">
        <div className="row between">
          <h2 style={{ margin: 0 }}>Thông tin tuyển sinh</h2>
          {cls.status === 'OPEN' && (
            <button
              type="button"
              className="btn secondary small"
              onClick={() => {
                setValue(listingOf(cls));
                setEditing(true);
              }}
            >
              Sửa thông tin tuyển sinh
            </button>
          )}
        </div>
        <div className="grid">
          <div>
            <div className="hint">Khối lớp</div>
            {gradeRange(cls)}
          </div>
          <div>
            <div className="hint">Hình thức</div>
            {cls.mode ? MODE_LABEL[cls.mode] : 'Chưa chọn'}
            {cls.mode === 'OFFLINE' &&
              cls.provinceCode &&
              `: ${label({ kind: 'LOCAL', provinceCode: cls.provinceCode, wardCode: cls.wardCode })}`}
          </div>
        </div>
        {cls.description && <p style={{ margin: 0 }}>{cls.description}</p>}
      </section>
    );
  }
  return (
    <form className="card stack" onSubmit={(e) => e.preventDefault()}>
      <ListingFields value={value} onChange={setValue} />
      <ErrorBox error={error} />
      <div className="row">
        <ActionButton
          type="submit"
          busyLabel="Đang lưu…"
          onClick={async () => {
            setError('');
            const problem = listingError(value);
            if (problem) return setError(problem);
            try {
              const res = await api.patch<ClassView>(`/classes/${cls.id}`, listingBody(value));
              setEditing(false);
              onSaved(res.data);
            } catch (err) {
              setError(describeError(err));
            }
          }}
        >
          Lưu thông tin tuyển sinh
        </ActionButton>
        <button type="button" className="btn secondary" onClick={() => setEditing(false)}>
          Hủy
        </button>
      </div>
    </form>
  );
}
