/**
 * The centre console (docs/08 P7): Staff and the Admin land on it and see, with counts and links,
 * the learning requests waiting for a Tutor, the upcoming free trials, open disputes, overdue
 * invoices, Tutor profiles and ratings waiting for a review. A service that is down only blanks
 * its own cards.
 */
import { expect, test, type Page } from '@playwright/test';
import { createUser, meOf, signIn, stubApi, type Role, type TestUser } from './support';

const REQUEST_ID = '11111111-1111-4111-8111-111111111111';
const TRIAL_CLASS = '22222222-2222-4222-8222-222222222222';
const INVOICE_ID = '33333333-3333-4333-8333-333333333333';

const CONSOLE = {
  'GET /learning-requests/dashboard': {
    body: {
      counts: { SUBMITTED: 2, MATCHING: 1, PROPOSED: 4, TRIAL_SCHEDULED: 1, TRIAL_DONE: 3 },
      waitingForMatch: 3,
      waiting: [
        {
          id: REQUEST_ID,
          studentName: 'Đỗ Khánh Linh',
          subject: 'Toán',
          grade: 9,
          status: 'SUBMITTED',
          createdAt: '2026-11-20T03:00:00.000Z',
        },
      ],
      trials: [
        {
          requestId: REQUEST_ID,
          trialClassId: TRIAL_CLASS,
          tutorId: 't1',
          studentName: 'Đỗ Khánh Linh',
          subject: 'Toán',
        },
      ],
    },
  },
  'GET /sessions/dashboard': {
    body: {
      openDisputes: 5,
      pendingRatings: 6,
      leaveAwaitingParent: 1,
      upcomingTrials: 7,
      nextTrials: [
        {
          id: 's1',
          classId: TRIAL_CLASS,
          scheduleId: null,
          date: '2026-12-02',
          startTime: '19:00',
          endTime: '20:30',
          startsAt: '2026-12-02T12:00:00.000Z',
          endsAt: '2026-12-02T13:30:00.000Z',
          status: 'SCHEDULED',
          kind: 'TRIAL',
          makeupOf: null,
          cancelReason: null,
        },
      ],
    },
  },
  'GET /billing/invoices/dashboard': {
    body: {
      overdue: 8,
      overdueOwed: 2_400_000,
      awaitingPayment: 2,
      oldestOverdue: [
        {
          id: INVOICE_ID,
          studentName: 'Trần Gia Bảo',
          period: '2026-10',
          total: 1_200_000,
          outstanding: 1_200_000,
          dueDate: '2026-10-10',
        },
      ],
    },
  },
  'GET /tutors/dashboard': {
    body: {
      waitingReview: 9,
      verified: 4,
      waiting: [
        {
          tutorId: 't9',
          displayName: 'Cô Phạm Hạnh',
          status: 'SUBMITTED',
          submittedAt: '2026-11-25T03:00:00.000Z',
        },
      ],
    },
  },
};

const users: Partial<Record<Role, TestUser>> = {};
async function as(role: Role, page: Page, stubs: Parameters<typeof stubApi>[1] = {}) {
  users[role] ??= await createUser(role);
  const user = users[role]!;
  const api = await stubApi(page, {
    'GET /users/me': { body: meOf(user) },
    ...CONSOLE,
    ...stubs,
  });
  await signIn(page, user);
  return api;
}
const main = (page: Page) => page.getByRole('main');
const card = (page: Page, name: string) => main(page).getByRole('region', { name });

for (const [role, path, heading] of [
  ['STAFF', /\/staff$/, 'Tổng quan giáo vụ'],
  ['ADMIN', /\/admin\/overview$/, 'Tổng quan trung tâm'],
] as const) {
  test(`${role} land on the centre console: every count with its link`, async ({ page }) => {
    const api = await as(role, page);
    await expect(page).toHaveURL(path);
    await expect(page.getByRole('heading', { name: heading })).toBeVisible();
    for (const [name, count, link, href] of [
      ['Yêu cầu chờ ghép gia sư', '3', 'Ghép gia sư', '/admin/requests'],
      ['Học thử sắp tới', '7', 'Xem yêu cầu học', '/admin/requests'],
      ['Phản ánh đang mở', '5', 'Xử lý phản ánh', '/admin/disputes'],
      ['Hóa đơn quá hạn', '8', 'Xem hóa đơn quá hạn', '/tutor/invoices?status=OVERDUE'],
      ['Hồ sơ gia sư chờ duyệt', '9', 'Duyệt hồ sơ', '/admin/tutors'],
      ['Đánh giá chờ duyệt', '6', 'Duyệt đánh giá', '/admin/ratings'],
    ] as const) {
      await expect(card(page, name).locator('.big')).toHaveText(count);
      await expect(card(page, name).getByRole('link', { name: link })).toHaveAttribute(
        'href',
        href,
      );
    }
    await expect(card(page, 'Yêu cầu chờ ghép gia sư')).toContainText(
      '2 mới gửi · 1 đang tìm gia sư · 4 chờ gia đình chọn',
    );
    await expect(card(page, 'Học thử sắp tới')).toContainText('3 yêu cầu đã học thử');
    await expect(card(page, 'Hóa đơn quá hạn')).toContainText('Còn phải thu 2.400.000');
    await expect(card(page, 'Hồ sơ gia sư chờ duyệt')).toContainText('4 gia sư đã xác minh');

    // The lists lead to the item itself: the trial is joined to its request.
    await expect(
      card(page, 'Chờ ghép lâu nhất').getByRole('link', { name: 'Đỗ Khánh Linh' }),
    ).toHaveAttribute('href', `/admin/requests/${REQUEST_ID}`);
    await expect(
      card(page, 'Lịch học thử').getByRole('link', { name: 'Đỗ Khánh Linh (Toán)' }),
    ).toHaveAttribute('href', `/admin/requests/${REQUEST_ID}`);
    await expect(
      card(page, 'Quá hạn lâu nhất').getByRole('link', { name: 'Trần Gia Bảo' }),
    ).toHaveAttribute('href', `/tutor/invoices/${INVOICE_ID}`);
    await expect(card(page, 'Hồ sơ chờ duyệt lâu nhất')).toContainText('Cô Phạm Hạnh');
    expect(api.unmatched).toEqual([]);
  });
}

test('a service that is down blanks only its own cards', async ({ page }) => {
  await as('STAFF', page, {
    'GET /billing/invoices/dashboard': { status: 503, body: { message: 'unavailable' } },
  });
  await expect(card(page, 'Hóa đơn quá hạn').locator('.big')).toHaveCount(0);
  await expect(card(page, 'Hóa đơn quá hạn').getByRole('alert')).toBeVisible();
  await expect(card(page, 'Phản ánh đang mở').locator('.big')).toHaveText('5');
  await expect(card(page, 'Hồ sơ gia sư chờ duyệt').locator('.big')).toHaveText('9');
});

test('the console link opens the overdue invoices of every period', async ({ page }) => {
  const api = await as('STAFF', page, { 'GET /billing/invoices': { body: [] } });
  await card(page, 'Hóa đơn quá hạn').getByRole('link', { name: 'Xem hóa đơn quá hạn' }).click();
  await expect(page).toHaveURL(/\/tutor\/invoices\?status=OVERDUE$/);
  await expect(main(page).getByLabel('Trạng thái')).toHaveValue('OVERDUE');
  await expect.poll(() => api.find('GET', '/billing/invoices').length).toBeGreaterThan(0);
  const query = api.find('GET', '/billing/invoices').at(-1)!.query;
  expect(query.get('status')).toBe('OVERDUE');
  expect(query.has('period')).toBe(false);
});
