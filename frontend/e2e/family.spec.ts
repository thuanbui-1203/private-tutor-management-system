/**
 * Family accounts and the learner profile (docs/08 P2): a Student finishing sign-up and inviting a
 * guardian, a Parent confirming a code, adding a child and acting for them ("Xem như con").
 */
import { expect, test, type Page } from '@playwright/test';
import { createUser, meOf, openMore, signIn, stubApi } from './support';

const menu = (page: Page) => page.getByRole('navigation', { name: 'Menu chính' });
const emptyProfile = (studentId: string, fullName: string) => ({
  studentId,
  fullName,
  school: null,
  grade: null,
  programme: null,
  subjectLevels: [],
  goals: null,
  area: null,
  mode: null,
  freeSlots: [],
  updatedBy: null,
  actedBy: null,
  updatedAt: null,
});

test('a Student without a profile finishes it, then invites a guardian with a code', async ({
  page,
}) => {
  const student = await createUser('STUDENT');
  let me: Record<string, unknown> | null = null;
  const api = await stubApi(page, {
    'GET /users/me': { body: meOf(student) },
    'GET /students/me': () =>
      me ? { body: me } : { status: 404, body: { message: 'no Student is linked' } },
    'POST /students/me': (req) => {
      me = {
        id: 'st1',
        ...(req.body as object),
        parents: [],
        status: 'ACTIVE',
        hasAccount: true,
        guardianRequired: true,
        payer: 'PRIMARY_PARENT',
      };
      return { status: 201, body: me };
    },
    'GET /students/:id/classes': { body: [] },
    'GET /sessions': { body: [] },
    'POST /family/codes': {
      status: 201,
      body: {
        linkId: '00000000-0000-4000-8000-000000000001',
        direction: 'STUDENT_INVITES_GUARDIAN',
        code: '482915',
        expiresAt: '2030-01-04T03:00:00.000Z',
        emailSent: true,
      },
    },
  });
  await signIn(page, student);
  await expect(page.getByRole('heading', { name: 'Hoàn tất hồ sơ học sinh' })).toBeVisible();
  await page.getByLabel('Họ và tên').fill('Lê Minh Châu');
  await page.getByLabel('Ngày sinh').fill('2010-06-01');
  await page.getByRole('button', { name: 'Tạo hồ sơ' }).click();
  await expect(page.getByRole('heading', { name: 'Lịch học của Lê Minh Châu' })).toBeVisible();
  expect(api.find('POST', '/students/me')[0].body).toEqual({
    fullName: 'Lê Minh Châu',
    dob: '2010-06-01',
  });

  await openMore(page);
  await menu(page).getByRole('link', { name: 'Gia đình' }).click();
  await expect(page.getByText(/Bạn dưới 18 tuổi và chưa có phụ huynh chính/)).toBeVisible();
  await page.getByLabel('Email phụ huynh').fill('me.guardian@example.com');
  await page.getByRole('button', { name: 'Tạo mã mời phụ huynh' }).click();
  await expect(page.getByText('482915')).toBeVisible();
  await expect(page.getByText(/Đã gửi mã qua email/)).toBeVisible();
  expect(api.find('POST', '/family/codes')[0].body).toEqual({
    studentId: 'st1',
    email: 'me.guardian@example.com',
  });
});

test('a Parent confirms a code, adds a child and acts for them ("Xem như con")', async ({
  page,
}) => {
  const parent = await createUser('PARENT');
  let profile: Record<string, unknown> | null = null;
  const children: Record<string, unknown>[] = [];
  const minh = {
    id: 'st2',
    fullName: 'Lê Minh Châu',
    dob: '2010-06-01',
    status: 'ACTIVE',
    hasAccount: true,
    guardianRequired: false,
    payer: 'PRIMARY_PARENT',
    parents: [{ id: 'p1', fullName: 'Lê Thu Hà', isPrimary: true }],
  };
  const api = await stubApi(page, {
    'GET /users/me': { body: meOf(parent) },
    'GET /parents/me/children': () => ({ body: children }),
    'GET /parents/me': () =>
      profile ? { body: profile } : { status: 404, body: { code: 'PARENT_PROFILE_REQUIRED' } },
    'PUT /parents/me': (req) => {
      profile = { id: 'p1', email: parent.email, ...(req.body as object) };
      return { body: profile };
    },
    'POST /family/codes/inspect': (req) =>
      (req.body as { code: string }).code === '111111'
        ? {
            status: 422,
            body: { code: 'FAMILY_CODE_INVALID', attemptsLeft: 3, message: 'wrong' },
          }
        : {
            body: {
              linkId: 'l1',
              direction: 'STUDENT_INVITES_GUARDIAN',
              studentName: 'Lê Minh Châu',
              inviterName: 'Lê Minh Châu',
              expiresAt: '2030-01-04T03:00:00.000Z',
            },
          },
    'POST /family/codes/accept': () => {
      children.push(minh);
      return { body: minh };
    },
    'POST /parents/me/children': (req) => {
      const child = {
        id: 'st3',
        ...(req.body as object),
        status: 'ACTIVE',
        hasAccount: false,
        guardianRequired: false,
        payer: 'PRIMARY_PARENT',
        parents: [{ id: 'p1', fullName: 'Lê Thu Hà', isPrimary: true }],
      };
      children.push(child);
      return { status: 201, body: child };
    },
    'GET /students/:id/classes': { body: [] },
    'GET /sessions': { body: [] },
    'GET /students/:id/learning-profile': (req) => ({
      body: emptyProfile(req.path.split('/')[2], 'Ngô Bé'),
    }),
    'PUT /students/:id/learning-profile': (req) => ({
      body: {
        ...emptyProfile('st3', 'Ngô Bé'),
        ...(req.body as object),
        actedBy: parent.userId,
        updatedAt: '2026-11-29T03:00:00.000Z',
      },
    }),
    'GET /tutors/locations/provinces': { body: [{ code: 79, name: 'Thành phố Hồ Chí Minh' }] },
    'GET /tutors/locations/provinces/:code/wards': { body: [] },
  });
  await signIn(page, parent);
  await expect(page.getByText(/Tài khoản chưa liên kết với học sinh nào/)).toBeVisible();
  await page.getByRole('link', { name: 'Vào trang Gia đình' }).click();
  await expect(page.getByRole('heading', { name: 'Gia đình', level: 1 })).toBeVisible();

  await page.getByLabel('Họ tên phụ huynh').fill('Lê Thu Hà');
  await page.getByLabel('Số điện thoại').fill('0903334455');
  await page.getByRole('button', { name: 'Lưu thông tin' }).click();
  await expect(page.getByText('Đã lưu thông tin của bạn.')).toBeVisible();

  const code = page.getByLabel('Mã liên kết gia đình');
  await code.fill('111111');
  await page.getByRole('button', { name: 'Kiểm tra mã' }).click();
  await expect(page.getByText('Mã không đúng. Còn 3 lần thử.')).toBeVisible();
  await code.fill('482915');
  await page.getByRole('button', { name: 'Kiểm tra mã' }).click();
  await expect(page.getByText(/Học sinh Lê Minh Châu mời bạn làm phụ huynh/)).toBeVisible();
  await page.getByRole('button', { name: 'Xác nhận liên kết' }).click();
  await expect(page.getByText('Đã liên kết với Lê Minh Châu.')).toBeVisible();
  expect(api.find('POST', '/family/codes/accept')[0].body).toEqual({ code: '482915' });

  // A child without an e-mail of their own.
  await page.getByLabel('Họ và tên').fill('Ngô Bé');
  await page.getByLabel('Ngày sinh').fill('2017-01-01');
  await page.getByRole('button', { name: 'Thêm con' }).click();
  await expect(page.getByText('Đã thêm hồ sơ Ngô Bé.')).toBeVisible();

  // "Xem như con": only for the child without an account; billing leaves the menu.
  await page
    .getByRole('group', { name: 'Đang xem' })
    .getByRole('button', { name: 'Ngô Bé' })
    .click();
  await page.getByRole('button', { name: 'Xem như con' }).click();
  await expect(page.getByText(/Đang xem như con/)).toBeVisible();
  await expect(menu(page).getByRole('link', { name: 'Gia đình' })).toHaveCount(0);
  await openMore(page);
  await menu(page).getByRole('link', { name: 'Hồ sơ học tập' }).click();
  await expect(page.getByRole('heading', { name: 'Hồ sơ học tập của Ngô Bé' })).toBeVisible();
  await page.getByLabel('Chương trình').selectOption('MOET');
  await page.getByRole('button', { name: 'Thêm môn' }).click();
  await page.getByLabel('Môn 1', { exact: true }).fill('Toán');
  await page.getByLabel('Học lực môn 1').selectOption('WEAK');
  await page.getByRole('button', { name: 'Lưu hồ sơ học tập' }).click();
  await expect(page.getByText('Đã lưu hồ sơ học tập.')).toBeVisible();
  expect(api.find('PUT', '/students/st3/learning-profile')[0].body).toMatchObject({
    programme: 'MOET',
    subjectLevels: [{ subject: 'Toán', level: 'WEAK' }],
  });
  await page.getByRole('button', { name: 'Thoát chế độ xem như con' }).click();
  await expect(menu(page).getByRole('link', { name: 'Gia đình' })).toBeVisible();
});

test('the e-mailed family link sends a signed-out reader to sign in first', async ({ page }) => {
  await stubApi(page, {});
  await page.goto('/family/link?id=00000000-0000-4000-8000-000000000001');
  await expect(page.getByRole('heading', { name: 'Liên kết gia đình' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Đăng nhập' })).toHaveAttribute(
    'href',
    `/login?next=${encodeURIComponent('/family/link?id=00000000-0000-4000-8000-000000000001')}`,
  );
});
