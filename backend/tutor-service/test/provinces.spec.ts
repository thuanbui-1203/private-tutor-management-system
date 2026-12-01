import { PROVINCES as CONTACT_PROVINCES } from '@tms/contracts';
import { PROVINCES } from '../src/locations/vn-locations';

describe('provinces', () => {
  it("the contact provinces of @tms/contracts are this service's reference list", () => {
    expect(CONTACT_PROVINCES.map(([code, name]) => [code, name])).toEqual(
      PROVINCES.map(([code, name]) => [code, name]),
    );
  });
});
