/**
 * Learning requests and matching (docs/08 P4, §4.2): the primary Parent fills in the request form
 * with a placement survey and later picks a proposed Tutor and rates the trial; Staff take the
 * request, propose Tutors with their pay, schedule the free trial and its Sessions, switch Tutor
 * and enroll; the Tutor sees the request (no family contact) and sends the trial assessment.
 */
import { expect, test, type Page } from '@playwright/test';
import { createUser, meOf, signIn, stubApi } from './support';

const menu = (page: Page) => page.getByRole('navigation', { name: 'Menu chính' });
const main = (page: Page) => page.getByRole('main');
const TUTOR_A = '00000000-0000-4000-8000-0000000000a1';
const TUTOR_B = '00000000-0000-4000-8000-0000000000b2';

const child = {
  id: 'st1',
  fullName: 'Đỗ Khánh Linh',
  dob: '2012-03-02',
  status: 'ACTIVE',
  hasAccount: true,
  guardianRequired: false,
  payer: 'PRIMARY_PARENT',
  parents: [{ id: 'p1', fullName: 'Đỗ Thu Trang', isPrimary: true }],
};

const card = (tutorId: string, displayName: string, rank = 'C') => ({
  tutorId,
  displayName,
  rank,
  kind: 'GRADUATE',
  school: 'Đại học Sư phạm',
  schoolCountry: 'VN',
  subjects: [{ subject: 'Hình học', gradeFrom: 6, gradeTo: 9 }],
  areas: [{ kind: 'ONLINE' }],
  certificates: [],
  stats: { sessionsTaught: 3, studentsTaught: 2, averageRating: null, ratingCount: 0 },
});
const directory = [card(TUTOR_A, 'Cô An'), card(TUTOR_B, 'Thầy Bình', 'TC')];

const baseRequest = {
  id: 'lr1',
  studentId: 'st1',
  studentName: 'Đỗ Khánh Linh',
  classId: null,
  class: null,
  tutorId: null,
  note: null,
  proposalId: null,
  subject: 'Hình học',
  grade: 8,
  goal: 'Vững hình học',
  mode: 'ONLINE',
  provinceCode: null,
  wardCode: null,
  preferredSlots: [{ weekday: 3, startTime: '19:00', endTime: '20:30' }],
  enrollmentId: null,
  cancelReason: null,
  createdAt: '2026-11-29T02:00:00.000Z',
  steps: [
    { from: null, to: 'SUBMITTED', actorRole: 'PARENT', note: null, at: '2026-11-29T02:00:00Z' },
  ],
};
const match = (id: string, tutorId: string, status: string, extra: object = {}) => ({
  id,
  tutorId,
  status,
  note: null,
  trialClassId: null,
  trialClass: null,
  assessment: null,
  plan: null,
  assessedAt: null,
  createdAt: '2026-11-29T03:00:00.000Z',
  feedback: [],
  ...extra,
});

test('the primary Parent sends a request with a survey, picks a proposed Tutor and rates the trial', async ({
  page,
}) => {
  const user = await createUser('PARENT');
  let request = null as Record<string, unknown> | null;
  const api = await stubApi(page, {
    'GET /users/me': { body: meOf(user) },
    'GET /parents/me/children': { body: [child] },
    'GET /students/:id/classes': { body: [] },
    'GET /sessions': { body: [] },
    'GET /tutors/locations/provinces': { body: [{ code: 79, name: 'Thành phố Hồ Chí Minh' }] },
    'GET /tutors/locations/provinces/:code/wards': { body: [] },
    'GET /tutors/directory': {
      body: { items: directory, total: directory.length, page: 1, pageSize: 50 },
    },
    'GET /learning-requests': () => ({ body: request ? [request] : [] }),
    'POST /learning-requests': (req) => {
      request = {
        ...baseRequest,
        ...(req.body as object),
        status: 'SUBMITTED',
        matches: [],
        canDecide: true,
      };
      return { status: 201, body: request };
    },
    'POST /students/:id/placement-surveys': { status: 201, body: { id: 'sv1' } },
    'POST /learning-requests/:id/choose': (req) => {
      const chosen = (req.body as { matchId: string }).matchId;
      request = {
        ...request,
        matches: (request!.matches as { id: string }[]).map((m) => ({
          ...m,
          status: m.id === chosen ? 'CHOSEN' : 'NOT_CHOSEN',
        })),
      };
      return { body: request };
    },
    'POST /learning-requests/:id/feedback': { body: {} },
  });
  await signIn(page, user);
  await menu(page).getByRole('link', { name: 'Yêu cầu học' }).click();
  await expect(main(page)).toContainText('Chưa có yêu cầu học nào.');
  await main(page).getByRole('link', { name: 'Gửi yêu cầu học mới' }).click();

  const form = page.getByRole('form', { name: 'Phiếu yêu cầu học' });
  await form.getByLabel('Môn học').fill('Hình học');
  await form.getByLabel('Khối lớp').selectOption('8');
  await form.getByLabel('Hình thức').selectOption('ONLINE');
  await form.getByLabel('Mục tiêu').fill('Vững hình học');
  await form.getByLabel('Thứ (khung 1)').selectOption('3');
  await form.getByLabel('Từ (khung 1)').fill('19:00');
  await form.getByLabel('Đến (khung 1)').fill('20:30');
  await form.getByLabel('Ngân sách mỗi buổi (VND)').fill('250000');
  await form.getByLabel('Tự đánh giá mức độ (1–5)').selectOption('2');
  await form.getByLabel('Phần còn yếu').fill('Tam giác đồng dạng');
  await form.getByRole('button', { name: 'Gửi yêu cầu' }).click();

  await expect(main(page)).toContainText('Đã gửi yêu cầu học');
  expect(api.find('POST', '/learning-requests')[0].body).toEqual({
    studentId: 'st1',
    subject: 'Hình học',
    grade: 8,
    goal: 'Vững hình học',
    mode: 'ONLINE',
    preferredSlots: [{ weekday: 3, startTime: '19:00', endTime: '20:30' }],
    budget: 250000,
  });
  expect(api.find('POST', '/students/st1/placement-surveys')[0].body).toMatchObject({
    subject: 'Hình học',
    selfLevel: 2,
    weakAreas: 'Tam giác đồng dạng',
    learningRequestId: 'lr1',
  });

  // Staff proposed two Tutors: the Parent picks one.
  request = {
    ...request,
    status: 'PROPOSED',
    matches: [
      match('m1', TUTOR_A, 'PROPOSED', { note: 'Kinh nghiệm ôn hình học' }),
      match('m2', TUTOR_B, 'PROPOSED'),
    ],
  };
  await page.reload();
  const tracker = main(page).getByRole('article', { name: 'Yêu cầu học Hình học' });
  await expect(tracker).toContainText('Đã có đề xuất gia sư');
  await expect(tracker).toContainText('Kinh nghiệm ôn hình học');
  await tracker
    .getByRole('group', { name: 'Gia sư Cô An' })
    .getByRole('button', { name: 'Chọn gia sư này' })
    .click();
  await expect(main(page)).toContainText('Đã chọn gia sư');
  expect(api.find('POST', '/learning-requests/lr1/choose')[0].body).toEqual({ matchId: 'm1' });

  // After the trial: the Tutor's assessment is shown and the family rates the fit.
  request = {
    ...request,
    status: 'TRIAL_DONE',
    matches: [
      match('m1', TUTOR_A, 'CHOSEN', {
        trialClassId: 'tc1',
        trialClass: { id: 'tc1', name: 'Học thử Hình học – Đỗ Khánh Linh', subject: 'Hình học' },
        assessment: 'Chưa vững tam giác đồng dạng',
        plan: '16 buổi',
      }),
      match('m2', TUTOR_B, 'NOT_CHOSEN'),
    ],
  };
  await page.reload();
  await expect(tracker).toContainText('Chưa vững tam giác đồng dạng');
  await expect(tracker).toContainText('miễn phí');
  const feedback = tracker.getByRole('form', { name: 'Đánh giá buổi học thử' });
  await feedback.getByLabel('Mức độ phù hợp (1–5)').selectOption('4');
  await feedback.getByLabel('Nhận xét').fill('Con thích cách cô giảng');
  await feedback.getByRole('button', { name: 'Gửi đánh giá' }).click();
  await expect(main(page)).toContainText('Đã gửi đánh giá buổi học thử.');
  expect(api.find('POST', '/learning-requests/lr1/feedback')[0].body).toEqual({
    fit: 4,
    comment: 'Con thích cách cô giảng',
  });
  // The family never sees a Tutor's pay.
  await expect(main(page)).not.toContainText('Đơn giá công');
});

test('Staff work the queue: take, propose (no pay), schedule the trial, switch, enroll', async ({
  page,
}) => {
  const user = await createUser('STAFF');
  let request: Record<string, unknown> = {
    ...baseRequest,
    status: 'SUBMITTED',
    tutorWishes: 'Cô giáo kiên nhẫn',
    budget: 250000,
    matches: [],
  };
  const sessions: unknown[] = [];
  const api = await stubApi(page, {
    'GET /users/me': { body: meOf(user) },
    'GET /tutors': { body: [] },
    'GET /billing/invoices': { body: [] },
    // The Staff home: the centre console counts the request waiting for a Tutor (docs/08 P7).
    'GET /learning-requests/dashboard': {
      body: {
        counts: { SUBMITTED: 1, MATCHING: 0, PROPOSED: 0, TRIAL_SCHEDULED: 0, TRIAL_DONE: 0 },
        waitingForMatch: 1,
        waiting: [],
        trials: [],
      },
    },
    'GET /learning-requests': (req) => ({
      body: !req.query.get('status') || req.query.get('status') === request.status ? [request] : [],
    }),
    'GET /learning-requests/:id': () => ({ body: request }),
    'GET /students/:id/placement-surveys': {
      body: [
        {
          id: 'sv1',
          subject: 'Hình học',
          selfLevel: 2,
          lastScore: '5.5',
          weakAreas: 'Tam giác đồng dạng',
          goal: null,
          actedBy: null,
          learningRequestId: 'lr1',
          createdAt: '2026-11-29T02:00:00Z',
        },
      ],
    },
    'GET /tutors/directory': {
      body: { items: directory, total: directory.length, page: 1, pageSize: 50 },
    },
    'POST /learning-requests/:id/take': () => {
      request = { ...request, status: 'MATCHING' };
      return { body: request };
    },
    'POST /learning-requests/:id/matches': (req) => {
      const tutors = (req.body as { tutors: { tutorId: string }[] }).tutors;
      request = {
        ...request,
        status: 'PROPOSED',
        matches: tutors.map((t, i) => match(`m${i + 1}`, t.tutorId, 'PROPOSED', { payRate: null })),
      };
      return { body: request };
    },
    'POST /learning-requests/:id/choose': () => {
      request = {
        ...request,
        matches: [
          match('m1', TUTOR_A, 'CHOSEN', { payRate: null }),
          match('m2', TUTOR_B, 'NOT_CHOSEN', { payRate: null }),
        ],
      };
      return { body: request };
    },
    'POST /learning-requests/:id/trial': () => {
      request = {
        ...request,
        status: 'TRIAL_SCHEDULED',
        matches: [
          match('m1', TUTOR_A, 'CHOSEN', {
            payRate: 180000,
            trialClassId: 'tc1',
            trialClass: {
              id: 'tc1',
              name: 'Học thử Hình học – Đỗ Khánh Linh',
              subject: 'Hình học',
            },
          }),
          match('m2', TUTOR_B, 'NOT_CHOSEN', { payRate: 200000 }),
        ],
      };
      return { body: request };
    },
    'GET /sessions': () => ({ body: sessions }),
    'POST /sessions': (req) => {
      sessions.push({
        id: `s${sessions.length + 1}`,
        status: 'SCHEDULED',
        kind: 'TRIAL',
        ...(req.body as object),
      });
      return { status: 201, body: sessions.at(-1) };
    },
    'POST /learning-requests/:id/switch-tutor': () => {
      request = {
        ...request,
        status: 'MATCHING',
        matches: [
          match('m1', TUTOR_A, 'ENDED', { payRate: 180000, endReason: 'Chưa hợp' }),
          match('m2', TUTOR_B, 'NOT_CHOSEN', { payRate: 200000 }),
        ],
      };
      return { body: request };
    },
    'GET /classes': {
      body: [
        {
          id: 'trial',
          name: 'Học thử',
          subject: 'Hình học',
          tutorId: TUTOR_B,
          kind: 'TRIAL',
          status: 'OPEN',
        },
        {
          id: 'rb',
          name: 'Hình học 8 nhóm nhỏ',
          subject: 'Hình học',
          tutorId: TUTOR_B,
          kind: 'REGULAR',
          status: 'OPEN',
        },
      ],
    },
    'POST /learning-requests/:id/enroll': () => {
      request = { ...request, status: 'ENROLLED', enrollmentId: 'e1' };
      return { status: 201, body: { request, enrollment: { id: 'e1' } } };
    },
  });
  await signIn(page, user);
  await expect(
    main(page).getByRole('region', { name: 'Yêu cầu chờ ghép gia sư' }).locator('.big'),
  ).toHaveText('1');
  await menu(page).getByRole('link', { name: 'Yêu cầu học' }).click();
  const queue = page.getByRole('table', { name: 'Hàng đợi yêu cầu học' });
  await expect(queue).toContainText('Đỗ Khánh Linh');
  await queue.getByRole('link', { name: 'Mở' }).click();

  // The need, the Staff-only wishes and budget, and the placement survey.
  const need = main(page).getByRole('region', { name: 'Nhu cầu' });
  await expect(need).toContainText('Cô giáo kiên nhẫn');
  await expect(need).toContainText('tự đánh giá 2/5');
  await main(page).getByRole('button', { name: 'Nhận xử lý' }).click();
  await expect(main(page)).toContainText('Đã nhận xử lý yêu cầu.');

  // Propose two Tutors. Staff never set pay (P0): no pay field, no payRate sent.
  const propose = main(page).getByRole('region', { name: 'Đề xuất gia sư' });
  await propose.getByRole('checkbox', { name: /Cô An/ }).check();
  await propose.getByRole('checkbox', { name: /Thầy Bình/ }).check();
  await expect(propose.getByLabel(/Đơn giá công/)).toHaveCount(0);
  await propose.getByLabel('Ghi chú – Cô An').fill('Kinh nghiệm ôn hình học');
  await propose.getByRole('button', { name: 'Gửi đề xuất' }).click();
  await expect(main(page)).toContainText('Đã gửi đề xuất gia sư cho gia đình.');
  expect(api.find('POST', '/learning-requests/lr1/matches')[0].body).toEqual({
    tutors: [{ tutorId: TUTOR_A, note: 'Kinh nghiệm ôn hình học' }, { tutorId: TUTOR_B }],
  });

  // The family told the centre: Staff record the choice and schedule the free trial at once:
  // it is paid at the Tutor's rank (docs/11 §1); Staff never see a pay field.
  await main(page)
    .getByRole('group', { name: 'Đề xuất Cô An' })
    .getByRole('button', { name: 'Ghi nhận gia đình chọn' })
    .click();
  await expect(main(page)).toContainText('Đơn giá công theo cấp độ của gia sư.');
  await expect(main(page).getByRole('button', { name: 'Lưu đơn giá' })).toHaveCount(0);
  expect(api.find('PUT', '/learning-requests/lr1/matches/m1/pay-rate')).toEqual([]);
  await main(page).getByRole('button', { name: 'Xếp học thử' }).click();
  await expect(main(page)).toContainText('Đã tạo lớp học thử miễn phí');
  const trial = main(page).getByRole('group', { name: 'Buổi học thử' });
  await trial.getByLabel('Ngày học thử').fill('2030-01-02');
  await trial.getByLabel('Bắt đầu').fill('19:00');
  await trial.getByLabel('Kết thúc').fill('20:30');
  await trial.getByRole('button', { name: 'Thêm buổi học thử' }).click();
  await expect.poll(() => api.find('POST', '/sessions').length).toBe(1);
  expect(api.find('POST', '/sessions')[0].body).toEqual({
    classId: 'tc1',
    date: '2030-01-02',
    startTime: '19:00',
    endTime: '20:30',
  });

  // After the Tutor's assessment: switch Tutor on the same request.
  request = { ...request, status: 'TRIAL_DONE' };
  await page.reload();
  const sw = main(page).getByRole('region', { name: 'Đổi gia sư' });
  await sw.getByLabel('Lý do đổi gia sư').fill('Chưa hợp');
  await sw.getByRole('button', { name: 'Đổi gia sư' }).click();
  await expect(main(page)).toContainText('yêu cầu quay lại bước ghép gia sư');
  expect(api.find('POST', '/learning-requests/lr1/switch-tutor')[0].body).toEqual({
    reason: 'Chưa hợp',
  });

  // Tutor B's trial went well: enroll into B's regular Class (never the trial Class).
  request = {
    ...request,
    status: 'TRIAL_DONE',
    matches: [
      match('m1', TUTOR_A, 'ENDED', { payRate: 180000 }),
      match('m3', TUTOR_B, 'CHOSEN', { payRate: 200000, trialClassId: 'tc2' }),
    ],
  };
  await page.reload();
  const enroll = main(page).getByRole('region', { name: 'Ghi danh chính thức' });
  const options = enroll.getByLabel('Lớp chính thức').locator('option');
  await expect(options).toHaveText(['—', 'Hình học 8 nhóm nhỏ (Hình học)']);
  await enroll.getByLabel('Lớp chính thức').selectOption('rb');
  await enroll.getByRole('button', { name: 'Ghi danh' }).click();
  await expect(main(page)).toContainText('Đã ghi danh học sinh vào lớp chính thức.');
  expect(api.find('POST', '/learning-requests/lr1/enroll')[0].body).toEqual({ classId: 'rb' });
});

test('an Admin proposes Tutors by rank with the hourly pay prefilled, and may change it', async ({
  page,
}) => {
  const user = await createUser('ADMIN');
  let request: Record<string, unknown> = { ...baseRequest, status: 'MATCHING', matches: [] };
  const api = await stubApi(page, {
    'GET /users/me': { body: meOf(user) },
    'GET /learning-requests/:id': () => ({ body: request }),
    'GET /students/:id/placement-surveys': { body: [] },
    'GET /tutors/directory': {
      body: { items: directory, total: directory.length, page: 1, pageSize: 50 },
    },
    'POST /learning-requests/:id/matches': () => {
      request = {
        ...request,
        status: 'PROPOSED',
        matches: [
          match('m1', TUTOR_A, 'PROPOSED', { payRate: 60000 }),
          match('m2', TUTOR_B, 'PROPOSED', { payRate: null }),
        ],
      };
      return { body: request };
    },
  });
  await signIn(page, user);
  await page.goto('/admin/requests/lr1');
  const propose = main(page).getByRole('region', { name: 'Đề xuất gia sư' });
  // "<Tên> - <Cấp độ> - <Môn>", without the count of Sessions taught.
  await expect(propose).toContainText('Cô An - Cơ bản - Hình học');
  await expect(propose).toContainText('Thầy Bình - Tiêu chuẩn - Hình học');
  await expect(propose).not.toContainText('buổi đã dạy');
  await propose.getByRole('checkbox', { name: /Cô An/ }).check();
  await propose.getByRole('checkbox', { name: /Thầy Bình/ }).check();
  const rateA = propose.getByLabel('Đơn giá công (VND/giờ) – Cô An');
  await expect(rateA).toHaveValue('50.000');
  await expect(propose.getByLabel('Đơn giá công (VND/giờ) – Thầy Bình')).toHaveValue('70.000');
  await rateA.fill('60000');
  await propose.getByLabel('Ghi chú – Cô An').fill('Kiên nhẫn');
  await propose.getByRole('button', { name: 'Gửi đề xuất' }).click();
  await expect(main(page)).toContainText('Đã gửi đề xuất gia sư cho gia đình.');
  // Only the changed rate is sent: Thầy Bình's Class will follow his rank.
  expect(api.find('POST', '/learning-requests/lr1/matches')[0].body).toEqual({
    tutors: [{ tutorId: TUTOR_A, payRate: 60000, note: 'Kiên nhẫn' }, { tutorId: TUTOR_B }],
  });
});

test('only an Admin sets the hourly pay of a proposal; the trial never waits for it', async ({
  page,
}) => {
  const user = await createUser('ADMIN');
  let request: Record<string, unknown> = {
    ...baseRequest,
    status: 'PROPOSED',
    matches: [
      match('m1', TUTOR_A, 'CHOSEN', { payRate: null }),
      match('m2', TUTOR_B, 'NOT_CHOSEN', { payRate: null }),
    ],
  };
  const api = await stubApi(page, {
    'GET /users/me': { body: meOf(user) },
    'GET /learning-requests/:id': () => ({ body: request }),
    'GET /students/:id/placement-surveys': { body: [] },
    'GET /tutors/directory': {
      body: { items: directory, total: directory.length, page: 1, pageSize: 50 },
    },
    'PUT /learning-requests/:id/matches/:matchId/pay-rate': (req) => {
      request = {
        ...request,
        matches: [
          match('m1', TUTOR_A, 'CHOSEN', { payRate: (req.body as { payRate: number }).payRate }),
          match('m2', TUTOR_B, 'NOT_CHOSEN', { payRate: null }),
        ],
      };
      return { body: request };
    },
  });
  await signIn(page, user);
  await page.goto('/admin/requests/lr1');
  await expect(main(page).getByRole('button', { name: 'Xếp học thử' })).toBeEnabled();
  // Only the live (chosen) proposal can be priced.
  const pay = main(page).getByRole('group', { name: /^Đặt đơn giá công/ });
  await expect(pay).toHaveCount(1);
  await pay.getByLabel(/Đơn giá công \(VND\/giờ\)/).fill('65000');
  await pay.getByRole('button', { name: 'Lưu đơn giá' }).click();
  await expect(main(page)).toContainText('Đã đặt đơn giá công.');
  expect(api.find('PUT', '/learning-requests/lr1/matches/m1/pay-rate')[0].body).toEqual({
    payRate: 65000,
  });
  await expect(main(page)).toContainText('Đơn giá công riêng: 65.000 VND / giờ');
});

test('a proposed Tutor sees the need and their pay, and sends the trial assessment', async ({
  page,
}) => {
  const user = await createUser('TUTOR');
  let view = {
    id: 'lr1',
    status: 'TRIAL_SCHEDULED',
    studentName: 'Đỗ Khánh Linh',
    subject: 'Hình học',
    grade: 8,
    goal: 'Vững hình học',
    mode: 'ONLINE',
    provinceCode: null,
    wardCode: null,
    preferredSlots: [{ weekday: 3, startTime: '19:00', endTime: '20:30' }],
    createdAt: '2026-11-29T02:00:00.000Z',
    match: {
      id: 'm1',
      status: 'CHOSEN',
      payRate: 180000,
      note: 'Kinh nghiệm ôn hình học',
      trialClassId: 'tc1',
      assessment: null as string | null,
      plan: null as string | null,
      assessedAt: null,
    },
  };
  const api = await stubApi(page, {
    'GET /users/me': { body: meOf(user) },
    'GET /learning-requests': () => ({ body: [view] }),
    'POST /learning-requests/:id/assessment': (req) => {
      view = { ...view, status: 'TRIAL_DONE', match: { ...view.match, ...(req.body as object) } };
      return { body: view };
    },
  });
  await signIn(page, user);
  await menu(page).getByRole('link', { name: 'Yêu cầu học' }).click();
  const item = main(page).getByRole('article', { name: 'Yêu cầu của Đỗ Khánh Linh' });
  await expect(item).toContainText('Hình học, lớp 8');
  await expect(item).toContainText('Thứ Tư 19:00–20:30');
  await expect(item).toContainText('180.000');
  await expect(item.getByRole('link', { name: 'Lớp học thử' })).toHaveAttribute(
    'href',
    '/tutor/classes/tc1',
  );
  const form = item.getByRole('form', { name: 'Đánh giá đầu vào' });
  await form.getByLabel('Đánh giá đầu vào').fill('Chưa vững tam giác đồng dạng');
  await form.getByLabel('Lộ trình đề xuất').fill('16 buổi, 2 buổi mỗi tuần');
  await form.getByRole('button', { name: 'Gửi đánh giá' }).click();
  await expect(main(page)).toContainText('Đã gửi đánh giá đầu vào và lộ trình.');
  expect(api.find('POST', '/learning-requests/lr1/assessment')[0].body).toEqual({
    assessment: 'Chưa vững tam giác đồng dạng',
    plan: '16 buổi, 2 buổi mỗi tuần',
  });
  expect(api.unmatched).toEqual([]);
});

test('the queue fetches phones in chunks of 100 and warns when they cannot load', async ({
  page,
}) => {
  const user = await createUser('ADMIN');
  const id = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
  const requests = Array.from({ length: 101 }, (_, i) => ({
    ...baseRequest,
    id: `lr${i}`,
    studentId: id(i),
    studentName: `Học sinh ${i}`,
    status: 'SUBMITTED',
    matches: [],
  }));
  const api = await stubApi(page, {
    'GET /users/me': { body: meOf(user) },
    'GET /learning-requests': { body: requests },
    'GET /students/contacts': (req) => {
      const ids = req.query.get('ids')!.split(',');
      // The second chunk fails: its rows show '—' and the page says so.
      if (ids.includes(id(100))) return { status: 503, body: { message: 'down' } };
      return {
        body: ids.map((s) => ({
          studentId: s,
          phone: '0901234567',
          from: 'STUDENT',
          parentName: null,
        })),
      };
    },
  });
  await signIn(page, user);
  await page.goto('/admin/requests');
  const queue = page.getByRole('table', { name: 'Hàng đợi yêu cầu học' });
  await expect(queue.getByRole('row', { name: /Học sinh 99\b/ })).toContainText('0901 234 567');
  await expect(main(page)).toContainText('Không tải được số điện thoại của một số học sinh');
  // Two chunks (100 + 1); the dev server may load the page twice.
  const sizes = api
    .find('GET', '/students/contacts')
    .map((c) => c.query.get('ids')!.split(',').length);
  expect([...new Set(sizes)].sort((a, b) => a - b)).toEqual([1, 100]);
});
