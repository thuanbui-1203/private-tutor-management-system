/**
 * TimGiaSu screens (docs/10 2.13–2.33): the public landing search for guests, the Parent's child
 * switcher with "Tất cả", the tuition card with VietQR and "Gửi hóa đơn qua email", and the
 * activity timeline's read / unread marks.
 */
import { expect, test, type Page } from '@playwright/test';
import { createUser, meOf, signIn, stubApi } from './support';

const AN = '11111111-1111-4111-8111-111111111111';
const BINH = '12121212-1212-4212-8212-121212121212';
const CLASS_ID = '22222222-2222-4222-8222-222222222222';
const TUTOR_ID = '33333333-3333-4333-8333-333333333333';
const INVOICE_ID = '77777777-7777-4777-8777-777777777777';

const main = (page: Page) => page.getByRole('main');

const child = (id: string, fullName: string, over: object = {}) => ({
  id,
  fullName,
  email: null,
  dob: '2012-05-04',
  school: null,
  grade: 8,
  status: 'ACTIVE',
  parents: [{ id: 'p1', fullName: 'Trần Lan', isPrimary: true }],
  payer: 'PRIMARY_PARENT',
  payerContact: { name: 'Trần Lan', email: 'lan@example.com' },
  ...over,
});

const catalogItem = {
  id: CLASS_ID,
  name: 'Toán 9 ôn thi vào 10',
  subject: 'Toán',
  type: 'GROUP',
  tutorId: TUTOR_ID,
  gradeFrom: 9,
  gradeTo: 9,
  mode: 'OFFLINE',
  provinceCode: 79,
  wardCode: null,
  description: null,
  feeType: 'PER_SESSION',
  feeAmount: 250_000,
  maxStudents: 6,
  seatsLeft: 4,
  weeklySlots: [{ weekday: 3, startTime: '18:00', endTime: '19:30' }],
  nextSessionAt: '2026-12-02T11:00:00.000Z',
  available: true,
  slotMatch: { matched: 1, total: 1 },
};

const tutor = {
  tutorId: TUTOR_ID,
  displayName: 'Cô Lan',
  kind: 'TEACHER',
  school: 'THCS Nguyễn Du',
  schoolCountry: 'VN',
  subjects: [
    {
      subject: 'Toán',
      gradeFrom: 6,
      gradeTo: 9,
      estimatedFee: { amount: 250_000, feeType: 'PER_SESSION', mode: 'OFFLINE' },
    },
  ],
  areas: [{ kind: 'LOCAL', provinceCode: 79, wardCode: null }],
  certificates: [],
  stats: { sessionsTaught: 40, studentsTaught: 9, averageRating: 4.8, ratingCount: 5 },
  estimatedFeeFrom: 250_000,
  slotMatch: { matched: 2, total: 3 },
};

const page1 = <T>(items: T[]) => ({ items, total: items.length, page: 1, pageSize: 10 });

test('a guest searches from the landing page and is asked to sign in only to enrol', async ({
  page,
}) => {
  const api = await stubApi(page, {
    'GET /tutors/locations/provinces': { body: [{ code: 79, name: 'Thành phố Hồ Chí Minh' }] },
    'GET /tutors/locations/provinces/:code/wards': {
      body: [{ code: 26740, name: 'Phường Sài Gòn' }],
    },
    'GET /price-list': {
      body: {
        asOf: '2026-11-30',
        items: [
          {
            id: 'p1',
            subject: 'Toán',
            gradeFrom: 6,
            gradeTo: 9,
            mode: 'OFFLINE',
            feeType: 'PER_SESSION',
            amount: 250_000,
            effectiveFrom: '2026-11-01',
          },
        ],
      },
    },
    'GET /classes/catalog': { body: page1([catalogItem]) },
    'GET /tutors/directory': { body: page1([tutor]) },
  });
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: 'Tìm gia sư hợp lịch, đúng giá, gần nhà.' }),
  ).toBeVisible();
  await expect(main(page).getByRole('cell', { name: 'Toán' })).toBeVisible(); // listed prices
  const search = page.getByRole('search', { name: 'Tìm gia sư, lớp học' });
  await search.getByLabel('Môn học').fill('Toán');
  await search.getByLabel('Khối lớp').selectOption('9');
  await search.getByLabel('Tỉnh / thành phố').selectOption('79');
  await search.getByLabel('Phường / xã').selectOption('26740');
  await search.getByLabel('Học phí mỗi buổi').selectOption('200000-300000');
  await search.getByLabel('Chọn giờ rảnh để xem lớp, gia sư hợp lịch').check();
  await search.getByRole('button', { name: 'Thứ Tư, tối 18:00–21:30' }).click();
  await search.getByRole('button', { name: 'Tìm gia sư' }).click();

  await expect(page).toHaveURL(/\/search\?/);
  const card = main(page).getByRole('article', { name: 'Toán 9 ôn thi vào 10' });
  await expect(card).toContainText('Khớp 1/1 khung giờ');
  await expect(card).toContainText('250.000');
  const q = api.find('GET', '/classes/catalog').at(-1)!.query;
  expect(Object.fromEntries(q)).toMatchObject({
    subject: 'Toán',
    grade: '9',
    provinceCode: '79',
    wardCode: '26740',
    feeMax: '300000',
    slots: '3@18:00-21:30',
    sort: 'match',
  });
  // Guests never send a learning profile (slotsOf) nor an ID token.
  for (const c of api.calls) {
    expect(c.query.get('slotsOf')).toBeNull();
    expect(c.authorization).toBeUndefined();
  }
  // The search itself, not the name lookup of the class cards (`ids=`).
  const dq = api
    .find('GET', '/tutors/directory')
    .filter((c) => !c.query.get('ids'))
    .at(-1)!.query;
  expect(dq.get('feeMin')).toBe('200000');
  expect(dq.get('feeMax')).toBe('300000');

  await main(page).getByRole('tab', { name: 'Gia sư (1)' }).click();
  const t = main(page).getByRole('article', { name: 'Cô Lan' });
  await expect(t).toContainText('Học phí dự kiến từ');
  await expect(t).toContainText('Khớp 2/3 khung giờ');

  await main(page)
    .getByRole('tab', { name: /Lớp đang tuyển sinh/ })
    .click();
  await card.getByRole('button', { name: 'Đăng ký học' }).click();
  const dialog = page.getByRole('dialog', { name: 'Đăng nhập để đăng ký học' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('link', { name: 'Đăng nhập' })).toHaveAttribute(
    'href',
    /^\/login\?next=%2Fsearch%3F/,
  );
  expect(api.find('POST', '/learning-requests')).toHaveLength(0);
});

const balance = (id: string, outstanding: number, overdue = 0) => ({
  studentId: id,
  studentName: 'x',
  outstanding,
  overdue,
  currentMonthDraft: 0,
  invoices: outstanding
    ? [
        {
          invoiceId: INVOICE_ID,
          kind: 'MONTHLY',
          period: '2026-11',
          status: overdue ? 'OVERDUE' : 'ISSUED',
          dueDate: '2026-12-10',
          total: outstanding,
          paid: 0,
          outstanding,
        },
      ]
    : [],
});

async function parent(page: Page, extra: Parameters<typeof stubApi>[1] = {}) {
  const user = await createUser('PARENT');
  const api = await stubApi(page, {
    'GET /users/me': { body: meOf(user) },
    'GET /parents/me/children': { body: [child(AN, 'Nguyễn An'), child(BINH, 'Nguyễn Bình')] },
    'GET /students/:id/classes': {
      body: [
        {
          enrollmentId: 'e1',
          status: 'ACTIVE',
          joinedAt: '2026-09-01',
          paymentDeadline: null,
          class: { id: CLASS_ID, name: 'Toán 8 nhóm', subject: 'Toán', type: 'GROUP' },
        },
      ],
    },
    'GET /sessions': { body: [] },
    'GET /academic/notifications/badge': {
      body: {
        total: 3,
        students: [
          { studentId: AN, unread: 2 },
          { studentId: BINH, unread: 1 },
        ],
      },
    },
    'GET /billing/students/:id/balance': (req) => ({
      body: req.path.includes(AN) ? balance(AN, 1_200_000, 1_200_000) : balance(BINH, 0),
    }),
    ...extra,
  });
  await signIn(page, user);
  await expect(page).toHaveURL(/\/parent$/);
  return api;
}

test('the Parent switches child or picks "Tất cả"; the choice drives every screen', async ({
  page,
}) => {
  const api = await parent(page);
  const switcher = page.getByRole('group', { name: 'Đang xem' });
  await expect(switcher.getByRole('button', { name: /Nguyễn An/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(switcher.getByRole('button', { name: /Nguyễn An/ })).toContainText('2');
  await expect(page.getByRole('heading', { name: 'Tổng quan của Nguyễn An' })).toBeVisible();

  await switcher.getByRole('button', { name: /Nguyễn Bình/ }).click();
  await expect(page.getByRole('heading', { name: 'Tổng quan của Nguyễn Bình' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Lịch học của Nguyễn Bình' })).toBeVisible();
  expect(api.find('GET', '/sessions').at(-1)!.query.get('studentId')).toBe(BINH);

  await switcher.getByRole('button', { name: 'Tất cả' }).click();
  await expect(page.getByRole('heading', { name: 'Tổng quan gia đình' })).toBeVisible();
  const an = main(page).getByRole('article', { name: 'Nguyễn An' });
  await expect(an).toContainText('1.200.000');
  await expect(main(page).getByRole('article', { name: 'Nguyễn Bình' })).toBeVisible();
  await page.reload(); // remembered
  await expect(page.getByRole('heading', { name: 'Tổng quan gia đình' })).toBeVisible();

  // A screen about one child asks which.
  await page.goto('/parent/grades');
  await expect(main(page).getByText('Trang này xem cho từng con')).toBeVisible();
  await main(page).getByRole('button', { name: 'Nguyễn Bình', exact: true }).last().click();
  await expect(page.getByRole('heading', { name: 'Bảng điểm của Nguyễn Bình' })).toBeVisible();
});

test('the tuition screen: "Cần đóng" with VietQR, invoices by month, history, e-mail to the Payer', async ({
  page,
}) => {
  const api = await parent(page, {
    'GET /parents/me/children': { body: [child(AN, 'Nguyễn An')] },
    'GET /billing/students/:id/invoices': {
      body: [
        {
          id: INVOICE_ID,
          kind: 'MONTHLY',
          studentId: AN,
          enrollmentId: null,
          studentName: 'Nguyễn An',
          payerContact: {},
          period: '2026-11',
          total: 1_200_000,
          status: 'OVERDUE',
          issuedAt: '2026-11-30T00:00:00.000Z',
          dueDate: '2026-11-25',
          replacesInvoiceId: null,
          paid: 0,
          outstanding: 1_200_000,
          payments: [],
        },
        {
          id: 'paid-1',
          kind: 'MONTHLY',
          studentId: AN,
          enrollmentId: null,
          studentName: 'Nguyễn An',
          payerContact: {},
          period: '2026-10',
          total: 800_000,
          status: 'PAID',
          issuedAt: '2026-10-31T00:00:00.000Z',
          dueDate: '2026-11-10',
          replacesInvoiceId: null,
          paid: 800_000,
          outstanding: 0,
          payments: [
            {
              id: 'pay-1',
              kind: 'PAYMENT',
              reversesPaymentId: null,
              amount: 800_000,
              method: 'BANK_TRANSFER',
              paidAt: '2026-11-05T03:00:00.000Z',
              note: null,
            },
          ],
        },
      ],
    },
    'GET /billing/invoices/:id/qr': {
      body: {
        invoiceId: INVOICE_ID,
        amount: 1_200_000,
        bankBin: '970436',
        accountNumber: '001',
        accountName: 'TRUNG TAM TIMGIASU',
        description: 'TMS 77777777',
        payload: '000201',
      },
    },
    'POST /billing/invoices/:id/email': { body: { to: 'l**@example.com', withQr: true, left: 2 } },
  });
  await page
    .getByRole('navigation', { name: 'Menu chính' })
    .getByRole('link', { name: 'Học phí' })
    .click();
  const due = main(page).getByRole('region', { name: 'Cần đóng' });
  await expect(due).toContainText('1.200.000');
  await expect(due).toContainText('Hạn 10/12/2026');
  await expect(due.getByRole('status')).toContainText('Quá hạn');
  await expect(due.getByRole('region', { name: 'VietQR' })).toContainText('TMS 77777777');
  const nov = main(page).getByRole('article', { name: 'Tháng 11/2026' });
  await expect(nov.locator('li.overdue')).toHaveCount(1);
  await expect(main(page).getByRole('article', { name: 'Tháng 10/2026' })).toContainText(
    'Đã thanh toán',
  );
  await expect(
    main(page).getByRole('region', { name: 'Lịch sử thanh toán' }).getByText('Chuyển khoản'),
  ).toBeVisible();
  await due.getByRole('button', { name: 'Gửi hóa đơn qua email' }).click();
  await expect(
    page.getByText(/Đã gửi hóa đơn tới l\*\*@example.com \(kèm mã VietQR\)/),
  ).toBeVisible();
  expect(api.find('POST', `/billing/invoices/${INVOICE_ID}/email`)).toHaveLength(1);
});

test('a Student under 18 reads their own tuition: no e-mail button, the Parent pays', async ({
  page,
}) => {
  const user = await createUser('STUDENT');
  const me = child(AN, 'Nguyễn An', { payer: undefined, payerContact: undefined });
  await stubApi(page, {
    'GET /users/me': { body: meOf(user) },
    'GET /students/me': { body: me },
    'GET /students/:id/classes': { body: [] },
    'GET /sessions': { body: [] },
    'GET /billing/students/:id/balance': { body: balance(AN, 500_000) },
    'GET /billing/students/:id/invoices': { body: [] },
    'GET /billing/invoices/:id/qr': {
      body: {
        invoiceId: INVOICE_ID,
        amount: 500_000,
        bankBin: '970436',
        accountNumber: '001',
        accountName: null,
        description: 'TMS 77777777',
        payload: '000201',
      },
    },
  });
  await signIn(page, user);
  await page
    .getByRole('navigation', { name: 'Menu chính' })
    .getByRole('link', { name: 'Học phí' })
    .click();
  await expect(main(page).getByText(/Phụ huynh chính là người nhận hóa đơn/)).toBeVisible();
  await expect(main(page).getByRole('region', { name: 'Cần đóng' })).toContainText('500.000');
  await expect(page.getByRole('button', { name: 'Gửi hóa đơn qua email' })).toHaveCount(0);
});

test('the activity timeline: unread marks, a class filter, mark one and mark all read', async ({
  page,
}) => {
  let unread = 2;
  const items = [
    {
      id: 'a1',
      kind: 'GRADED',
      classId: CLASS_ID,
      forClass: false,
      occurredAt: '2026-11-29T03:00:00.000Z',
      data: { assignmentId: 'as1', title: 'Phương trình', score: 8.5, maxScore: 10 },
      read: false,
    },
    {
      id: 'a2',
      kind: 'MATERIAL',
      classId: CLASS_ID,
      forClass: true,
      occurredAt: '2026-11-28T03:00:00.000Z',
      data: { materialId: 'm1', title: 'Đề cương', materialKind: 'LINK' },
      read: false,
    },
    {
      id: 'a3',
      kind: 'LEAVE',
      classId: CLASS_ID,
      forClass: false,
      occurredAt: '2026-11-27T03:00:00.000Z',
      data: { status: 'ACCEPTED', sessionStartAt: '2026-12-02T11:00:00.000Z' },
      read: true,
    },
  ];
  const api = await parent(page, {
    'GET /parents/me/children': { body: [child(AN, 'Nguyễn An')] },
    'GET /academic/notifications/badge': () => ({
      body: { total: unread, students: [{ studentId: AN, unread }] },
    }),
    'GET /academic/students/:id/activity': (req) => ({
      body: {
        studentId: AN,
        items: req.query.get('unread') === 'true' ? items.filter((i) => !i.read) : items,
        nextCursor: null,
        unread,
      },
    }),
    'POST /academic/activity/:id/read': () => {
      unread = 1;
      return { body: { read: true } };
    },
    'POST /academic/students/:id/activity/read-all': () => {
      unread = 0;
      for (const i of items) i.read = true;
      return { body: { read: true } };
    },
  });
  await expect(page.getByRole('link', { name: 'Hoạt động mới: 2 mục mới' })).toBeVisible();
  await page
    .getByRole('navigation', { name: 'Menu chính' })
    .getByRole('link', { name: /Hoạt động/ })
    .click();
  await expect(page.getByRole('heading', { name: 'Hoạt động của Nguyễn An' })).toBeVisible();
  const timeline = main(page).getByRole('list', { name: 'Dòng thời gian' });
  await expect(timeline.locator('li.unread')).toHaveCount(2);
  await expect(timeline).toContainText('Đã chấm "Phương trình": 8.5/10');
  await expect(timeline).toContainText('Đơn xin nghỉ buổi');

  await main(page).getByRole('button', { name: 'Toán 8 nhóm' }).click();
  expect(api.find('GET', `/academic/students/${AN}/activity`).at(-1)!.query.get('classId')).toBe(
    CLASS_ID,
  );

  await timeline.getByRole('button', { name: /Đánh dấu đã xem: Tài liệu mới: Đề cương/ }).click();
  await expect(timeline.locator('li.unread')).toHaveCount(1);
  expect(api.find('POST', '/academic/activity/a2/read')[0].query.get('studentId')).toBe(AN);
  await expect(page.getByRole('link', { name: 'Hoạt động mới: 1 mục mới' })).toBeVisible();

  await main(page).getByRole('button', { name: 'Đánh dấu đã xem tất cả' }).click();
  await expect(page.getByText('Đã đánh dấu đã xem tất cả.')).toBeVisible();
  await expect(timeline.locator('li.unread')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Hoạt động mới', exact: true })).toBeVisible();
  expect(
    api.find('POST', `/academic/students/${AN}/activity/read-all`)[0].query.get('classId'),
  ).toBe(CLASS_ID);
});
