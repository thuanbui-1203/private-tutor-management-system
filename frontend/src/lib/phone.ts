/** Vietnamese mobile numbers (docs/11 S1), the same rule as VnPhone in @tms/contracts. */

/** "0912 345 678" / "+84 912 345 678" → "0912345678"; '' when empty. */
export const phoneDigits = (text: string) =>
  text.replace(/[\s.()-]/g, '').replace(/^(\+84|84)(?=\d{9}$)/, '0');

/** A Vietnamese mobile: 10 digits starting 03, 05, 07, 08 or 09 (same rule as the API). */
export const isVnPhone = (text: string) => /^0[35789]\d{8}$/.test(phoneDigits(text));

export const PHONE_HINT = 'Số di động Việt Nam, 10 chữ số, ví dụ 0912 345 678';

/** "0912345678" → "0912 345 678" for reading; anything else as it is. */
export const formatPhone = (phone: string | null | undefined) =>
  phone ? phone.replace(/^(\d{4})(\d{3})(\d{3})$/, '$1 $2 $3') : '—';
