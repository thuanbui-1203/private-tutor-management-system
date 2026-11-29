/**
 * Staff (Giáo vụ, docs/08 C2): their home and menu, the screens they may not open, a Class they
 * create for a Tutor they pick, and the Admin granting the role on the users screen.
 */
import { expect, test, type Page } from '@playwright/test';
import { createUser, meOf, signIn, stubApi, type Role, type TestUser } from './support';

const TUTOR = {
  id: '33333333-3333-4333-8333-333333333333',
  email: 'co.giao@example.com',
  role: 'TUTOR',
  status: 'ACTIVE',
  createdAt: '2026-10-01T03:00:00.000Z',
};

const users: Partial<Record<Role, TestUser>> = {};
async function as(role: Role, page: Page, stubs: Parameters<typeof stubApi>[1]) {
  users[role] ??= await createUser(role);
  const user = users[role]!;
  const api = await stubApi(page, { 'GET /users/me': { body: meOf(user) }, ...stubs });
  await signIn(page, user);
  return api;
}
const main = (page: Page) => page.getByRole('main');
const menu = (page: Page) => page.getByRole('navigation', { name: 'Menu chính' });

test('Staff land on their home; the menu has centre operations only, and payroll, audit, bank accounts stay closed', async ({
  page,
}) => {
  await as('STAFF', page, {
    'GET /tutors/dashboard': { body: { waitingReview: 2, verified: 5, waiting: [] } },
  });
  await expect(page).toHaveURL(/\/staff$/);
  await expect(page.getByRole('heading', { name: 'Tổng quan giáo vụ' })).toBeVisible();
  await expect(main(page).getByRole('region', { name: 'Hồ sơ gia sư chờ duyệt' })).toContainText(
    '2',
  );
  for (const label of ['Duyệt gia sư', 'Người dùng', 'Học sinh', 'Lớp học', 'Hóa đơn'])
    await expect(menu(page).getByRole('link', { name: label })).toBeVisible();
  for (const label of ['Trả công', 'Nhật ký', 'Doanh thu', 'TK phụ huynh', 'Công dạy'])
    await expect(menu(page).getByRole('link', { name: label })).toHaveCount(0);

  for (const path of ['/admin', '/admin/payroll', '/admin/audit', '/tutor/pay', '/tutor/revenue']) {
    await page.goto(path);
    await expect(
      page.getByRole('heading', { name: 'Bạn không có quyền xem trang này' }),
    ).toBeVisible();
  }
});

test('Staff create a Class for the Tutor they pick (Staff do not teach)', async ({ page }) => {
  const api = await as('STAFF', page, {
    'GET /tutors': { body: [] },
    'GET /billing/invoices': { body: [] },
    'GET /users': (req) => ({ body: req.query.get('role') === 'TUTOR' ? [TUTOR] : [] }),
    'POST /classes': (req) => ({
      status: 201,
      body: { id: 'c1', ...(req.body as object), status: 'OPEN' },
    }),
    'GET /classes/:id': { body: {} },
    'GET /classes/:id/students': { body: [] },
    'GET /students': { body: { items: [], total: 0, page: 1, pageSize: 100 } },
  });
  await page.goto('/tutor/classes/new');
  await page.getByLabel('Tên lớp').fill('Toán 9 nhóm');
  await page.getByLabel('Môn học').fill('Toán');
  await page.getByLabel('Học phí mỗi buổi (VND)').fill('200000');
  await page.getByRole('button', { name: 'Tạo lớp' }).click();
  await expect(main(page).getByRole('alert')).toContainText('Cần chọn giáo viên phụ trách');
  expect(api.find('POST', '/classes')).toHaveLength(0);

  await page.getByLabel('Giáo viên phụ trách').selectOption(TUTOR.id);
  await page.getByRole('button', { name: 'Tạo lớp' }).click();
  await expect.poll(() => api.find('POST', '/classes').length).toBe(1);
  expect(api.find('POST', '/classes')[0].body).toMatchObject({
    tutorId: TUTOR.id,
    name: 'Toán 9 nhóm',
  });
});

test('Staff add a centre Student without picking a Tutor (docs/08 C9)', async ({ page }) => {
  const api = await as('STAFF', page, {
    'GET /tutors': { body: [] },
    'GET /billing/invoices': { body: [] },
    'POST /students': (req) => ({
      status: 201,
      body: {
        id: '11111111-1111-4111-8111-111111111111',
        ...(req.body as object),
        email: null,
        school: null,
        grade: null,
        status: 'ACTIVE',
        parents: [],
        invitation: { status: 'skipped' },
      },
    }),
  });
  await page.goto('/tutor/students/new');
  await expect(main(page).getByText('không thuộc riêng giáo viên nào')).toBeVisible();
  await expect(main(page).getByLabel('Giáo viên phụ trách')).toHaveCount(0);
  await page.getByLabel('Họ tên học sinh').fill('Lê Chi');
  await page.getByLabel('Ngày sinh').fill('2014-03-02');
  await page.getByLabel('Họ tên phụ huynh 1').fill('Trần Lan');
  await page.getByLabel('Số điện thoại phụ huynh 1').fill('0901234567');
  await page.getByRole('button', { name: 'Lưu học sinh' }).click();
  await expect(main(page).getByText('Đã thêm học sinh Lê Chi')).toBeVisible();
  const body = api.find('POST', '/students')[0].body;
  expect(body).toMatchObject({ fullName: 'Lê Chi' });
  expect(body).not.toHaveProperty('tutorId');
});

test("Staff record a payment and show the family the centre's VietQR (docs/08 C10)", async ({
  page,
}) => {
  const id = '77777777-7777-4777-8777-777777777777';
  const api = await as('STAFF', page, {
    'GET /billing/invoices/:id': {
      body: {
        id,
        kind: 'MONTHLY',
        studentId: '11111111-1111-4111-8111-111111111111',
        enrollmentId: null,
        studentName: 'Nguyễn An',
        payerContact: { name: 'Trần Lan', email: 'lan@example.com' },
        period: '2026-12',
        total: 1_300_000,
        status: 'ISSUED',
        issuedAt: '2026-12-31T17:00:00.000Z',
        dueDate: '2027-01-10',
        replacesInvoiceId: null,
        paid: 0,
        outstanding: 1_300_000,
        payments: [],
        items: [],
      },
    },
    'GET /billing/invoices/:id/qr': {
      body: {
        invoiceId: id,
        amount: 1_300_000,
        bankBin: '970436',
        accountNumber: '0011001234567',
        accountName: 'TRUNG TAM',
        description: 'TMS 77777777',
        payload: 'x',
      },
    },
  });
  await page.goto(`/tutor/invoices/${id}`);
  await expect(main(page).getByRole('button', { name: 'Ghi nhận' })).toBeVisible();
  // Always the centre's account, never a Tutor's: Staff may show it to the family.
  const qr = main(page).getByRole('region', { name: 'VietQR' });
  await expect(qr.getByText('Nội dung chuyển khoản: TMS 77777777')).toBeVisible();
  expect(api.find('GET', `/billing/invoices/${id}/qr`).length).toBeGreaterThan(0);
});

test('Staff read the users list but cannot change roles', async ({ page }) => {
  await as('STAFF', page, { 'GET /users': { body: [TUTOR] } });
  await page.goto('/admin/users');
  await expect(main(page).getByRole('cell', { name: TUTOR.email })).toBeVisible();
  await expect(main(page).getByText('Chỉ quản trị viên mới đổi được vai trò')).toBeVisible();
  await expect(main(page).getByRole('button', { name: 'Đổi vai trò' })).toHaveCount(0);
});

test('the Admin grants the Staff role on the users screen', async ({ page }) => {
  const parent = {
    ...TUTOR,
    id: '44444444-4444-4444-8444-444444444444',
    email: 'me.lan@example.com',
    role: 'PARENT',
  };
  const api = await as('ADMIN', page, {
    'GET /users': { body: [TUTOR, parent] },
    'PATCH /users/:id': (req) => ({ body: { ...parent, ...(req.body as object) } }),
  });
  await page.goto('/admin/users');
  await main(page)
    .getByRole('row', { name: /me\.lan/ })
    .getByRole('button', { name: 'Đổi vai trò' })
    .click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Vai trò mới')).toHaveValue('STAFF');
  await expect(dialog.getByRole('option', { name: 'Quản trị viên' })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Đổi vai trò' }).click();
  await expect(
    main(page).getByText('Đã đổi vai trò của me.lan@example.com thành Giáo vụ.'),
  ).toBeVisible();
  expect(api.find('PATCH', `/users/${parent.id}`)[0].body).toEqual({ role: 'STAFF' });
});
