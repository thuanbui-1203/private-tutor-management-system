'use client';
/**
 * Phone and province of a person (docs/11 S1): a Vietnamese mobile (10 digits) and one of the 34
 * provinces. Required for Tutors (phone + province) and Parents (phone), optional otherwise.
 */
import { useLocations } from './locations';

export { formatPhone, isVnPhone, PHONE_HINT, phoneDigits } from '@/lib/phone';

export function PhoneInput({
  value,
  onChange,
  required,
  ...rest
}: {
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  id?: string;
  'aria-describedby'?: string;
}) {
  return (
    <input
      {...rest}
      type="tel"
      inputMode="tel"
      autoComplete="tel"
      maxLength={16}
      required={required}
      placeholder="0912 345 678"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

export function ProvinceSelect({
  value,
  onChange,
  required,
  ...rest
}: {
  value: number | null;
  onChange: (code: number | null) => void;
  required?: boolean;
  id?: string;
  'aria-describedby'?: string;
}) {
  const { provinces } = useLocations();
  return (
    <select
      {...rest}
      required={required}
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}
    >
      <option value="">{required ? 'Chọn tỉnh / thành' : '—'}</option>
      {provinces.map((p) => (
        <option key={p.code} value={p.code}>
          {p.name}
        </option>
      ))}
    </select>
  );
}

/** The name of a province code, for tables ("—" when none). */
export function useProvinceName() {
  const { provinces } = useLocations();
  return (code: number | null | undefined) =>
    code == null ? '—' : (provinces.find((p) => p.code === code)?.name ?? `Mã ${code}`);
}
