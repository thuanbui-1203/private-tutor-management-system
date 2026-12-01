/**
 * The 34 Vietnamese provinces after the 2025 reform, `[code, name]`: the province of a contact
 * (phone + province, docs/11 §S1). The same codes as tutor-service's generated
 * `vn-locations.ts` (a test there checks they agree); wards stay in tutor-service only.
 */
export const PROVINCES: readonly (readonly [number, string])[] = [
  [1, 'Thành phố Hà Nội'],
  [4, 'Tỉnh Cao Bằng'],
  [8, 'Tỉnh Tuyên Quang'],
  [11, 'Tỉnh Điện Biên'],
  [12, 'Tỉnh Lai Châu'],
  [14, 'Tỉnh Sơn La'],
  [15, 'Tỉnh Lào Cai'],
  [19, 'Tỉnh Thái Nguyên'],
  [20, 'Tỉnh Lạng Sơn'],
  [22, 'Thành phố Quảng Ninh'],
  [24, 'Thành phố Bắc Ninh'],
  [25, 'Tỉnh Phú Thọ'],
  [31, 'Thành phố Hải Phòng'],
  [33, 'Tỉnh Hưng Yên'],
  [37, 'Tỉnh Ninh Bình'],
  [38, 'Tỉnh Thanh Hóa'],
  [40, 'Tỉnh Nghệ An'],
  [42, 'Tỉnh Hà Tĩnh'],
  [44, 'Tỉnh Quảng Trị'],
  [46, 'Thành phố Huế'],
  [48, 'Thành phố Đà Nẵng'],
  [51, 'Tỉnh Quảng Ngãi'],
  [52, 'Tỉnh Gia Lai'],
  [56, 'Tỉnh Khánh Hòa'],
  [66, 'Tỉnh Đắk Lắk'],
  [68, 'Tỉnh Lâm Đồng'],
  [75, 'Thành phố Đồng Nai'],
  [79, 'Thành phố Hồ Chí Minh'],
  [80, 'Tỉnh Tây Ninh'],
  [82, 'Tỉnh Đồng Tháp'],
  [86, 'Tỉnh Vĩnh Long'],
  [91, 'Tỉnh An Giang'],
  [92, 'Thành phố Cần Thơ'],
  [96, 'Tỉnh Cà Mau'],
];

const names = new Map<number, string>(PROVINCES);

export const isProvinceCode = (code: number) => names.has(code);
export const provinceName = (code: number | null | undefined) =>
  code == null ? null : (names.get(code) ?? null);

/** Lower case, no Vietnamese accents: "Hồ Chí Minh" → "ho chi minh". */
export const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();

/** Provinces whose name contains `q`, accents ignored ("ha noi" finds Hà Nội): for searches. */
export function provinceCodesMatching(q: string): number[] {
  const needle = fold(q);
  if (needle.length < 2) return [];
  return PROVINCES.filter(([, name]) => fold(name).includes(needle)).map(([code]) => code);
}
