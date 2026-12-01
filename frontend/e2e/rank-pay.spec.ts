/**
 * docs/11 S2: codes in the Admin's lists ("Mã GS", "Mã định danh"), the read-only "Xem thông tin"
 * of a Tutor with "Lên rank", and of a Student's account; Staff see it without pay or bank data.
 */
import { expect, test, type Page } from '@playwright/test';
import { createUser, meOf, signIn, stubApi, type Role, type TestUser } from './support';

const T1 = '11111111-1111-4111-8111-111111111111';
const S1 = '44444444-4444-4444-8444-444444444444';
const main = (page: Page) => page.getByRole('main');

const tutorAccount = {
  id: T1,
  email: 'an.gs@example.com',
  role: 'TUTOR',
  status: 'ACTIVE',
  createdAt: '2026-10-01T00:00:00.000Z',
  fullName: 'Nguyễn Thị An',
  phone: '0912345678',
  provinceCode: 1,
  code: 'GS.C.26123',
};
const studentAccount = {
  id: S1,
  email: 'linh@example.com',
  role: 'STUDENT',
  status: 'ACTIVE',
  createdAt: '2026-10-02T00:00:00.000Z',
  fullName: 'Đỗ Khánh Linh',
  phone: null,
  provinceCode: null,
  code: 'HS.26007',
};
const profile = (over: object = {}) => ({
  tutorId: T1,
  status: 'VERIFIED',
  rank: 'C',
  code: 'GS.C.26123',
  hiredAt: '2026-10-05T03:00:00.000Z',
  rankChangedAt: '2026-10-05T03:00:00.000Z',
  kind: 'GRADUATE',
  displayName: 'Nguyễn Thị An',
  bio: null,
  school: 'Đại học Sư phạm Hà Nội',
  schoolCountry: 'VN',
  reportedToPrincipal: false,
  noOwnPupils: false,
  gpa: null,
  gpaScale: null,
  transcriptPublic: false,
  phone: '0912345678',
  provinceCode: 1,
  submittedAt: null,
  verifiedAt: '2026-10-05T03:00:00.000Z',
  credentials: [
    {
      id: 'c1',
      kind: 'DEGREE',
      title: 'Cử nhân Toán',
      issuer: 'ĐHSP Hà Nội',
      country: 'VN',
      number: null,
      score: null,
      issuedOn: null,
      expiresOn: null,
      status: 'VERIFIED',
      reviewNote: null,
      file: { name: 'bang.pdf', mime: 'application/pdf', size: 1000 },
    },
  ],
  subjects: [
    {
      id: 's1',
      subject: 'Toán',
      gradeFrom: 6,
      gradeTo: 9,
      suggestedFee: null,
      status: 'VERIFIED',
      reviewNote: null,
    },
  ],
  areas: [
    {
      kind: 'ONLINE',
      provinceCode: null,
      wardCode: null,
      country: null,
      city: null,
      timezone: null,
    },
  ],
  availability: [
    { weekday: 2, startTime: '18:00', endTime: '20:00', timezone: 'Asia/Ho_Chi_Minh' },
  ],
  reviews: [
    { decision: 'VERIFY', reason: null, reviewerId: 'a', createdAt: '2026-10-05T03:00:00.000Z' },
  ],
  codeHistory: [
    {
      code: 'GS.C.26123',
      rank: 'C',
      change: 'HIRED',
      payFrom: '2026-10',
      changedBy: 'a',
      reason: null,
      createdAt: '2026-10-05T03:00:00.000Z',
    },
  ],
  ...over,
});
const detailStubs = (state: { profile: ReturnType<typeof profile> }) => ({
  'GET /users': { body: [tutorAccount, studentAccount] },
  'GET /tutors/locations/provinces': { body: [{ code: 1, name: 'Thành phố Hà Nội' }] },
  'GET /tutors/directory/:id': {
    body: {
      ...state.profile,
      certificates: [],
      stats: { sessionsTaught: 12, studentsTaught: 3, averageRating: 4.8, ratingCount: 5 },
      weeklyHours: [],
      freeSlots: [
        {
          weekday: 2,
          startTime: '18:00',
          endTime: '20:00',
          date: '2026-12-08',
          timezone: 'Asia/Ho_Chi_Minh',
        },
      ],
      ratings: [{ score: 5, comment: null, month: '2026-11' }],
    },
  },
  'GET /tutors/:id': () => ({ body: state.profile }),
  'GET /classes': {
    body: [
      {
        id: 'k1',
        tutorId: T1,
        name: 'Toán 8 nhóm nhỏ',
        subject: 'Toán',
        type: 'GROUP',
        maxStudents: 4,
        feeType: 'MONTHLY',
        feeAmount: 1_000_000,
        chargeAbsent: true,
        feeEffectiveFrom: '2026-11',
        status: 'OPEN',
      },
    ],
  },
});

const users: Partial<Record<Role, TestUser>> = {};
async function as(role: Role, page: Page, stubs: Parameters<typeof stubApi>[1]) {
  users[role] ??= await createUser(role);
  const user = users[role]!;
  const api = await stubApi(page, { 'GET /users/me': { body: meOf(user) }, ...stubs });
  await signIn(page, user);
  return api;
}

test('Admin: "Mã GS" in the list, "Xem thông tin" read-only, bank masked, "Lên rank"', async ({
  page,
}) => {
  const state = { profile: profile() };
  const api = await as('ADMIN', page, {
    ...detailStubs(state),
    'GET /billing/banks': { body: [{ bin: '970436', shortName: 'Vietcombank' }] },
    'GET /billing/bank-accounts/tutors/:id': {
      body: {
        account: {
          bankBin: '970436',
          accountNumberMasked: '••••5678',
          accountName: 'NGUYEN THI AN',
          status: 'ACTIVE',
        },
      },
    },
    'POST /tutors/:id/rank-up': () => {
      state.profile = profile({ rank: 'TC', code: 'GS.TC.26123' });
      return { body: state.profile };
    },
  });
  await page.goto('/admin');
  const row = main(page).getByRole('row', { name: /Nguyễn Thị An/ });
  await expect(row).toContainText('GS.C.26123');
  await row.getByRole('link', { name: 'Xem thông tin' }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/tutors/${T1}$`));

  await expect(main(page)).toContainText('GS.C.26123');
  await expect(main(page)).toContainText('Cơ bản (50.000 VND/giờ)');
  await expect(main(page)).toContainText('Toán 8 nhóm nhỏ');
  await expect(main(page)).toContainText('4.8 / 5 (5 đánh giá)');
  const bank = main(page).getByRole('region', { name: 'Tài khoản ngân hàng' });
  await expect(bank).toContainText('••••5678');
  await expect(bank).toContainText('Vietcombank');
  // Read-only: no review decision here.
  await expect(main(page).getByRole('button', { name: 'Xác minh' })).toHaveCount(0);

  await main(page).getByRole('button', { name: 'Lên rank' }).click();
  await page.getByLabel('Lý do (không bắt buộc)').fill('Đánh giá tốt');
  await page.getByRole('button', { name: 'Lên rank' }).last().click();
  await expect(main(page)).toContainText('Đã nâng lên Tiêu chuẩn, mã mới GS.TC.26123');
  expect(api.find('POST', `/tutors/${T1}/rank-up`)[0].body).toEqual({ reason: 'Đánh giá tốt' });
});

test('Users: "Mã định danh" before the name, and "Xem thông tin" of a Student', async ({
  page,
}) => {
  await as('ADMIN', page, {
    'GET /users': { body: [tutorAccount, studentAccount] },
    'GET /tutors/locations/provinces': { body: [{ code: 1, name: 'Thành phố Hà Nội' }] },
    'GET /students/accounts/:id': {
      body: {
        role: 'STUDENT',
        student: {
          id: 'st1',
          code: 'HS.26007',
          fullName: 'Đỗ Khánh Linh',
          email: 'linh@example.com',
          phone: null,
          provinceCode: 1,
          dob: '2012-04-05',
          school: 'THCS Cầu Giấy',
          grade: 8,
          status: 'ACTIVE',
          note: 'Cần ôn hình',
          parents: [{ id: 'p1', fullName: 'Đỗ Thu Trang', isPrimary: true, phone: '0901234567' }],
        },
      },
    },
    'GET /students/:id/classes': {
      body: [
        {
          enrollmentId: 'e1',
          status: 'ACTIVE',
          joinedAt: '2026-11-01',
          paymentDeadline: null,
          class: {
            id: 'k1',
            name: 'Toán 8 nhóm nhỏ',
            subject: 'Toán',
            type: 'GROUP',
            feeType: 'MONTHLY',
            tutorId: T1,
          },
        },
      ],
    },
  });
  await page.goto('/admin/users');
  const headers = main(page).getByRole('columnheader');
  await expect(headers.nth(0)).toHaveText('Mã định danh');
  await expect(headers.nth(1)).toHaveText('Họ và tên');
  const tutorRow = main(page).getByRole('row', { name: /Nguyễn Thị An/ });
  await expect(tutorRow.getByRole('link', { name: 'Xem thông tin' })).toHaveAttribute(
    'href',
    `/admin/tutors/${T1}`,
  );
  const row = main(page).getByRole('row', { name: /Đỗ Khánh Linh/ });
  await expect(row).toContainText('HS.26007');
  await row.getByRole('button', { name: 'Xem thông tin' }).click();
  const info = main(page).getByRole('region', { name: 'Thông tin tài khoản' });
  await expect(info).toContainText('HS.26007');
  await expect(info).toContainText('THCS Cầu Giấy');
  await expect(info).toContainText('Đỗ Thu Trang (chính)');
  await expect(info).toContainText('Toán 8 nhóm nhỏ');
  await expect(info).toContainText('Cần ôn hình');
});

test('Staff open "Xem thông tin" of a Tutor without pay, bank or actions', async ({ page }) => {
  const state = { profile: profile() };
  const api = await as('STAFF', page, detailStubs(state));
  await page.goto(`/admin/tutors/${T1}`);
  await expect(main(page)).toContainText('GS.C.26123');
  await expect(main(page)).toContainText('Cơ bản');
  await expect(main(page)).not.toContainText('VND/giờ');
  await expect(main(page).getByRole('region', { name: 'Tài khoản ngân hàng' })).toHaveCount(0);
  await expect(main(page).getByRole('button', { name: 'Lên rank' })).toHaveCount(0);
  await expect(main(page).getByRole('button', { name: 'Vô hiệu hóa' })).toHaveCount(0);
  expect(
    api.calls.filter((c) => /^\/billing\/(bank|banks|payroll)/.test(c.path)).map((c) => c.path),
  ).toEqual([]);
});
