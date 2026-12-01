'use client';

import type { InputHTMLAttributes } from 'react';
import { groupThousands } from '@/lib/format';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> & {
  /** Digits only ("1500000"), or '' when empty: what the form keeps and sends. */
  value: string | number | null | undefined;
  /** Called with digits only, never with the dots shown to the user. */
  onValueChange: (digits: string) => void;
};

/** Digits of a typed or pasted amount: "1.500.000 VND" → "1500000". */
export const moneyDigits = (text: string) => text.replace(/\D/g, '').replace(/^0+(?=\d)/, '');

/**
 * The one money input of the app: shows "1.500.000" with a "VND" unit while the user types,
 * and hands the form a clean integer string. `id` and `aria-describedby` reach the <input>,
 * so <Field> labels it as usual.
 */
export function CurrencyInput({ value, onValueChange, className, ...rest }: Props) {
  const digits = value == null ? '' : moneyDigits(String(value));
  return (
    <span className={`currency-input ${className ?? ''}`.trim()}>
      <input
        {...rest}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        value={digits === '' ? '' : groupThousands(digits)}
        onChange={(e) => onValueChange(moneyDigits(e.target.value).slice(0, 12))}
      />
      <span className="currency-unit" aria-hidden="true">
        VND
      </span>
    </span>
  );
}
