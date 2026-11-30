/**
 * Discovery (docs/08 P3): a Student filters the catalog, opens a Tutor's public profile, saves a
 * favourite and sends a Class to their Parent; the primary Parent approves one proposal and
 * declines another with a reason.
 */
import { expect, test, type Page } from '@playwright/test';
import { createUser, meOf, signIn, stubApi } from './support';

/** One page of a list (docs/08 P8). */
const paged = <T>(items: T[], total = items.length, page = 1) => ({
  items,
  total,
  page,
  pageSize: 20,
});

const menu = (page: Page) => page.getByRole('navigation', { name: 'Menu chính' });
const main = (page: Page) => page.getByRole('main');
const TUTOR = '00000000-0000-4000-8000-0000000000a1';

const student = {
  id: 'st1',
  fullName: 'Phạm Gia Bảo',
  dob: '2011-03-02',
  status: 'ACTIVE',
  hasAccount: true,
  guardianRequired: false,
  parents: [{ id: 'p1', fullName: 'Phạm Thu Hà', isPrimary: true }],
};

const math = {
  id: 'c1',
  name: 'Toán 9 ôn thi vào 10',
  subject: 'Toán',
  type: 'GROUP',
  tutorId: TUTOR,
  gradeFrom: 9,
  gradeTo: 9,
  mode: 'OFFLINE',
  provinceCode: 79,
  wardCode: null,
  description: 'Mỗi tuần một buổi',
  feeType: 'PER_SESSION',
  feeAmount: 220000,
  maxStudents: 4,
  seatsLeft: 3,
  weeklySlots: [{ weekday: 3, startTime: '18:00', endTime: '19:30' }],
  nextSessionAt: '2030-01-02T11:00:00.000Z',
  available: true,
};

const tutorCard = {
  tutorId: TUTOR,
  displayName: 'Cô Lan',
  kind: 'GRADUATE',
  school: 'Đại học Sư phạm Hà Nội',
  schoolCountry: 'VN',
  subjects: [{ subject: 'Toán', gradeFrom: 8, gradeTo: 9 }],
  areas: [{ kind: 'ONLINE' }],
  certificates: [
    {
      kind: 'CERTIFICATE',
      title: 'IELTS Academic',
      issuer: 'British Council',
      score: '7.5',
      verification: 'Đã xác minh bởi Trung tâm',
    },
  ],
  stats: { sessionsTaught: 12, studentsTaught: 5, averageRating: null, ratingCount: 0 },
};

const locations = {
  'GET /tutors/locations/provinces': {
    body: [
      { code: 1, name: 'Thành phố Hà Nội' },
      { code: 79, name: 'Thành phố Hồ Chí Minh' },
    ],
  },
  'GET /tutors/locations/provinces/:code/wards': { body: [] },
};

test('a Student filters the catalog, saves a favourite, sees a Tutor and proposes the Class', async ({
  page,
}) => {
  const user = await createUser('STUDENT');
  let favourites = { classes: [] as unknown[], tutorIds: [] as string[] };
  const api = await stubApi(page, {
    'GET /users/me': { body: meOf(user) },
    'GET /students/me': { body: student },
    'GET /students/:id/classes': { body: [] },
    'GET /sessions': { body: [] },
    ...locations,
    'GET /classes/catalog': { body: paged([math]) },
    'GET /tutors/directory': { body: paged([tutorCard]) },
    'GET /tutors/directory/:id': {
      body: {
        ...tutorCard,
        weeklyHours: [
          { weekday: 3, startTime: '17:00', endTime: '21:00', timezone: 'Asia/Ho_Chi_Minh' },
        ],
        freeSlots: [
          {
            date: '2030-01-02',
            weekday: 3,
            startTime: '17:00',
            endTime: '18:00',
            timezone: 'Asia/Ho_Chi_Minh',
          },
        ],
      },
    },
    'GET /favourites': () => ({ body: favourites }),
    'PUT /favourites/classes/:id': () => {
      favourites = { ...favourites, classes: [math] };
      return { body: favourites };
    },
    'POST /proposals': (req) => ({
      status: 201,
      body: { id: 'pr1', status: 'PENDING', ...(req.body as object) },
    }),
  });
  await signIn(page, user);
  // The drawer has one "Tìm gia sư" entry now (docs/10 2.13); the catalog page stays.
  await page.goto('/student/catalog');
  await expect(page.getByRole('heading', { name: 'Tìm lớp' })).toBeVisible();
  const card = main(page).getByRole('article', { name: 'Toán 9 ôn thi vào 10' });
  await expect(card).toContainText('Thứ Tư 18:00–19:30');
  await expect(card).toContainText('Lớp 9');
  await expect(card).toContainText('Thành phố Hồ Chí Minh');
  await expect(card.getByRole('link', { name: 'Cô Lan' })).toBeVisible();

  // Filters go to the API as query parameters.
  const filters = page.getByRole('form', { name: 'Bộ lọc lớp' });
  await filters.getByLabel('Môn học').fill('Toán');
  await filters.getByLabel('Khối lớp').selectOption('9');
  await filters.getByLabel('Hình thức').selectOption('OFFLINE');
  await filters.getByLabel('Tỉnh / thành phố').selectOption('79');
  await filters.getByLabel('Thứ', { exact: true }).selectOption('3');
  await filters.getByLabel('Bắt đầu từ').fill('17:00');
  await filters.getByLabel('Kết thúc trước').fill('20:00');
  await filters.getByLabel('Học phí tối đa (VND)').fill('250000');
  await filters.getByRole('button', { name: 'Tìm lớp' }).click();
  await expect.poll(() => api.find('GET', '/classes/catalog').length).toBeGreaterThan(1);
  const query = api.find('GET', '/classes/catalog').at(-1)!.query;
  expect(Object.fromEntries(query)).toEqual({
    subject: 'Toán',
    grade: '9',
    mode: 'OFFLINE',
    provinceCode: '79',
    weekday: '3',
    from: '17:00',
    to: '20:00',
    feeMax: '250000',
    page: '1',
    pageSize: '20',
  });

  await card.getByRole('button', { name: 'Yêu thích Toán 9 ôn thi vào 10' }).click();
  await expect(
    card.getByRole('button', { name: 'Bỏ yêu thích Toán 9 ôn thi vào 10' }),
  ).toBeVisible();
  expect(api.find('PUT', '/favourites/classes/c1')).toHaveLength(1);

  await card.getByRole('button', { name: 'Gửi đề xuất cho phụ huynh' }).click();
  await card.getByLabel('Lời nhắn cho phụ huynh').fill('Con muốn học lớp này');
  await card.getByRole('button', { name: 'Gửi đề xuất', exact: true }).click();
  await expect(card.getByText('Đã gửi đề xuất cho phụ huynh.')).toBeVisible();
  expect(api.find('POST', '/proposals')[0].body).toEqual({
    studentId: 'st1',
    classId: 'c1',
    message: 'Con muốn học lớp này',
  });

  // The Tutor's public profile: verified certificates, real free slots, stats.
  await card.getByRole('link', { name: 'Cô Lan' }).click();
  await expect(page.getByRole('heading', { name: 'Cô Lan' })).toBeVisible();
  const certs = main(page).getByRole('region', { name: 'Chứng chỉ' });
  await expect(certs).toContainText('IELTS Academic');
  await expect(certs).toContainText('điểm 7.5');
  await expect(certs).toContainText('Đã xác minh bởi Trung tâm');
  await expect(main(page).getByRole('region', { name: 'Lịch trống' })).toContainText('17:00–18:00');
  await expect(main(page)).toContainText('12 buổi đã dạy');
  expect(api.unmatched).toEqual([]);
});

test('the primary Parent approves one proposal and declines another with a reason', async ({
  page,
}) => {
  const parent = await createUser('PARENT');
  const items = [
    {
      id: 'pr1',
      studentId: 'st1',
      classId: 'c1',
      class: { id: 'c1', name: 'Toán 9 ôn thi vào 10', subject: 'Toán' },
      tutorId: null,
      message: 'Con muốn học lớp này',
      status: 'PENDING',
      decidedAt: null,
      declineReason: null,
      learningRequestId: null,
      createdAt: '2026-11-29T03:00:00.000Z',
    },
    {
      id: 'pr2',
      studentId: 'st1',
      classId: null,
      class: null,
      tutorId: TUTOR,
      message: null,
      status: 'PENDING',
      decidedAt: null,
      declineReason: null,
      learningRequestId: null,
      createdAt: '2026-11-29T02:00:00.000Z',
    },
  ];
  const requests: unknown[] = [];
  const api = await stubApi(page, {
    'GET /users/me': { body: meOf(parent) },
    'GET /parents/me/children': { body: [{ ...student, payer: 'PRIMARY_PARENT' }] },
    'GET /students/:id/classes': { body: [] },
    'GET /sessions': { body: [] },
    'GET /tutors/directory': { body: paged([tutorCard]) },
    'GET /proposals': () => ({ body: { canDecide: true, items } }),
    'GET /learning-requests': () => ({ body: requests }),
    'POST /proposals/pr1/approve': () => {
      items[0].status = 'APPROVED';
      requests.push({
        id: 'lr1',
        studentId: 'st1',
        classId: 'c1',
        class: items[0].class,
        tutorId: null,
        note: items[0].message,
        status: 'SUBMITTED',
        proposalId: 'pr1',
        createdAt: '2026-11-29T04:00:00.000Z',
      });
      return { body: { proposal: items[0], learningRequest: requests[0] } };
    },
    'POST /proposals/pr2/decline': (req) => {
      items[1].status = 'DECLINED';
      (items[1] as { declineReason: string | null }).declineReason = (
        req.body as { reason: string }
      ).reason;
      return { body: items[1] };
    },
  });
  await signIn(page, parent);
  await menu(page).getByRole('link', { name: 'Đề xuất của con' }).click();
  await expect(page.getByRole('heading', { name: 'Đề xuất của Phạm Gia Bảo' })).toBeVisible();
  const [first, second] = [
    main(page).getByRole('article').filter({ hasText: 'Toán 9 ôn thi vào 10' }),
    main(page).getByRole('article').filter({ hasText: 'Cô Lan' }),
  ];
  await expect(first).toContainText('Con muốn học lớp này');
  await first.getByRole('button', { name: 'Đồng ý, gửi yêu cầu học' }).click();
  await expect(page.getByText('Đã đồng ý. Yêu cầu học đã được gửi cho trung tâm.')).toBeVisible();
  await expect(first).toContainText('Đã đồng ý');
  await expect(main(page).getByRole('table')).toContainText('Đã gửi trung tâm');
  expect(api.find('POST', '/proposals/pr1/approve')).toHaveLength(1);

  await second.getByRole('button', { name: 'Không đồng ý' }).click();
  await expect(second.getByRole('button', { name: 'Gửi lý do' })).toBeDisabled();
  await second.getByLabel('Lý do').fill('Đã đủ lớp học thêm');
  await second.getByRole('button', { name: 'Gửi lý do' }).click();
  await expect(second).toContainText('Lý do: Đã đủ lớp học thêm');
  expect(api.find('POST', '/proposals/pr2/decline')[0].body).toEqual({
    reason: 'Đã đủ lớp học thêm',
  });
  expect(api.unmatched).toEqual([]);
});

test('the catalog and the directory page by 20: the pager asks for the next page with the same filters (docs/08 P8)', async ({
  page,
}) => {
  const user = await createUser('STUDENT');
  const api = await stubApi(page, {
    'GET /users/me': { body: meOf(user) },
    'GET /students/me': { body: student },
    'GET /students/:id/classes': { body: [] },
    'GET /sessions': { body: [] },
    ...locations,
    'GET /classes/catalog': (req) => {
      const p = Number(req.query.get('page') ?? 1);
      return { body: paged([{ ...math, id: `c${p}`, name: `Toán trang ${p}` }], 45, p) };
    },
    'GET /tutors/directory': (req) => {
      const p = Number(req.query.get('page') ?? 1);
      return { body: paged([{ ...tutorCard, displayName: `Gia sư trang ${p}` }], 21, p) };
    },
    'GET /favourites': { body: { classes: [], tutorIds: [] } },
  });
  await signIn(page, user);
  // The drawer has one "Tìm gia sư" entry now (docs/10 2.13); the catalog page stays.
  await page.goto('/student/catalog');
  const pager = main(page).getByRole('navigation', { name: 'Trang danh mục lớp' });
  await expect(pager).toContainText('45 lớp · trang 1/3');
  await expect(main(page).getByText('45 lớp phù hợp')).toBeVisible();
  await expect(pager.getByRole('button', { name: 'Trang trước' })).toBeDisabled();
  const filters = page.getByRole('form', { name: 'Bộ lọc lớp' });
  await filters.getByLabel('Môn học').fill('Toán');
  await filters.getByRole('button', { name: 'Tìm lớp' }).click();
  await pager.getByRole('button', { name: 'Trang sau' }).click();
  await expect(main(page).getByRole('article', { name: 'Toán trang 2' })).toBeVisible();
  await pager.getByRole('button', { name: 'Trang sau' }).click();
  await expect(pager).toContainText('trang 3/3');
  await expect(pager.getByRole('button', { name: 'Trang sau' })).toBeDisabled();
  const last = api.find('GET', '/classes/catalog').at(-1)!.query;
  expect([last.get('subject'), last.get('page'), last.get('pageSize')]).toEqual([
    'Toán',
    '3',
    '20',
  ]);
  // New filters start again from page 1.
  await filters.getByRole('button', { name: 'Tìm lớp' }).click();
  await expect(pager).toContainText('trang 1/3');

  await page.goto('/student/tutors');
  const tutors = main(page).getByRole('navigation', { name: 'Trang danh bạ gia sư' });
  await expect(tutors).toContainText('21 gia sư · trang 1/2');
  await tutors.getByRole('button', { name: 'Trang sau' }).click();
  await expect(main(page).getByRole('link', { name: 'Gia sư trang 2' })).toBeVisible();
  expect(api.find('GET', '/tutors/directory').at(-1)!.query.get('page')).toBe('2');
});
