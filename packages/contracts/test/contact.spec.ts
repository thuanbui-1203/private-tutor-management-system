import { isProvinceCode, provinceCodesMatching, provinceName, VnPhone } from '../src';

describe('VnPhone', () => {
  it.each([
    ['0912345678', '0912345678'],
    ['0912 345 678', '0912345678'],
    ['091.234.5678', '0912345678'],
    ['+84 912 345 678', '0912345678'],
    ['84912345678', '0912345678'],
    ['0387654321', '0387654321'],
  ])('accepts %s as %s', (input, stored) => {
    expect(VnPhone.parse(input)).toBe(stored);
  });

  it.each(['091234567', '09123456789', '0212345678', '1234567890', 'abc', ''])(
    'refuses %s',
    (input) => {
      expect(VnPhone.safeParse(input).success).toBe(false);
    },
  );
});

describe('provinces', () => {
  it('names a province and finds it without accents', () => {
    expect(provinceName(1)).toBe('Thành phố Hà Nội');
    expect(isProvinceCode(79)).toBe(true);
    expect(isProvinceCode(2)).toBe(false);
    expect(provinceCodesMatching('ha noi')).toEqual([1]);
    expect(provinceCodesMatching('Hồ Chí Minh')).toEqual([79]);
    expect(provinceCodesMatching('x')).toEqual([]);
  });
});
