/**
 * Before and after a Session (docs/08 §5.2, P6): a Student asks for a day off (late → warned it is
 * charged), a Parent answers their child's request and confirms a Session with a rating or
 * disputes another, and Staff resolve the dispute and approve the rating.
 */
import { expect, test, type Page } from '@playwright/test';
import { createUser, meOf, signIn, stubApi } from './support';

const STUDENT_ID = '11111111-1111-4111-8111-111111111111';
const CLASS_ID = '22222222-2222-4222-8222-222222222222';
const SESSION_ID = '33333333-3333-4333-8333-333333333333';
const menu = (page: Page) => page.getByRole('navigation', { name: 'Menu chính' });
const main = (page: Page) => page.getByRole('main');
const HOUR = 3_600_000;

/** Local Vietnam date and time of an instant. */
const vn = (d: Date) => new Date(d.getTime() + 7 * HOUR).toISOString();

const student = (over: object = {}) => ({
  id: STUDENT_ID,
  fullName: 'Lê Minh Châu',
  email: null,
  dob: '2000-06-01',
  school: null,
  grade: null,
  status: 'ACTIVE',
  hasAccount: true,
  guardianRequired: false,
  payer: 'SELF',
  parents: [],
  ...over,
});
const classes = [{ class: { id: CLASS_ID, name: 'Toán 9 nâng cao' } }];

test('a Student asks for a day off less than 24 hours ahead and is told it counts as absent', async ({
  page,
}) => {
  const user = await createUser('STUDENT');
  const startsAt = new Date(Date.now() + 5 * HOUR);
  const session = {
    id: SESSION_ID,
    classId: CLASS_ID,
    scheduleId: null,
    date: vn(startsAt).slice(0, 10),
    startTime: vn(startsAt).slice(11, 16),
    endTime: vn(new Date(startsAt.getTime() + HOUR)).slice(11, 16),
    startsAt: startsAt.toISOString(),
    endsAt: new Date(startsAt.getTime() + HOUR).toISOString(),
    status: 'SCHEDULED',
    kind: 'REGULAR',
    makeupOf: null,
    cancelReason: null,
  };
  const requests: object[] = [];
  const api = await stubApi(page, {
    'GET /users/me': { body: meOf(user) },
    'GET /students/me': { body: student() },
    'GET /students/:id/classes': { body: classes },
    'GET /sessions': { body: [session] },
    'GET /leave-requests': () => ({ body: requests }),
    'POST /leave-requests': (req) => {
      const r = {
        id: 'l1',
        ...(req.body as object),
        classId: CLASS_ID,
        status: 'ACCEPTED',
        late: true,
        attendance: 'ABSENT',
        submittedRole: 'STUDENT',
        submittedAt: new Date().toISOString(),
        decidedAt: null,
        decisionNote: null,
        session,
        canAnswer: false,
        canCancel: true,
      };
      requests.push(r);
      return { status: 201, body: r };
    },
  });
  await signIn(page, user);
  await menu(page).getByRole('link', { name: 'Xin nghỉ' }).click();
  await expect(
    main(page).getByRole('heading', { name: 'Xin nghỉ học của Lê Minh Châu' }),
  ).toBeVisible();
  await main(page).getByRole('button', { name: 'Xin nghỉ buổi này' }).click();
  await expect(
    main(page).getByText(/dưới 24 giờ trước giờ học: tính là vắng không phép/),
  ).toBeVisible();
  await main(page).getByRole('button', { name: 'Gửi đơn xin nghỉ' }).click();
  await expect(main(page).getByText('Nhập lý do xin nghỉ.')).toBeVisible();
  await main(page).getByLabel('Lý do xin nghỉ').fill('Em bị sốt');
  await main(page).getByRole('button', { name: 'Gửi đơn xin nghỉ' }).click();
  await expect(main(page).getByRole('cell', { name: 'Em bị sốt' })).toBeVisible();
  await expect(main(page).getByText('Báo dưới 24 giờ: vắng không phép')).toBeVisible();
  expect(api.find('POST', '/leave-requests')[0].body).toEqual({
    sessionId: SESSION_ID,
    studentId: STUDENT_ID,
    reason: 'Em bị sốt',
  });
});

test("a Parent answers their child's leave request, confirms one Session with a rating and disputes another", async ({
  page,
}) => {
  const user = await createUser('PARENT');
  const startsAt = new Date(Date.now() + 30 * HOUR);
  const leave = {
    id: 'l2',
    sessionId: SESSION_ID,
    classId: CLASS_ID,
    studentId: STUDENT_ID,
    reason: 'Đi khám răng',
    status: 'PENDING_PARENT',
    late: false,
    attendance: 'ABSENT',
    submittedRole: 'STUDENT',
    submittedAt: new Date().toISOString(),
    decidedAt: null,
    decisionNote: null,
    session: {
      date: vn(startsAt).slice(0, 10),
      startTime: '18:00',
      endTime: '19:30',
      startsAt: startsAt.toISOString(),
      status: 'SCHEDULED',
    },
    canAnswer: true,
    canCancel: true,
  };
  const confirmation = (id: string, date: string) => ({
    id,
    sessionId: `${id}-s`,
    classId: CLASS_ID,
    tutorId: '44444444-4444-4444-8444-444444444444',
    studentId: STUDENT_ID,
    status: 'PENDING',
    openedAt: new Date().toISOString(),
    dueAt: new Date(Date.now() + 40 * HOUR).toISOString(),
    respondedAt: null,
    disputeReason: null,
    resolvedAt: null,
    resolutionNote: null,
    session: {
      date,
      startTime: '18:00',
      endTime: '19:30',
      kind: 'REGULAR',
      reviewStatus: 'AWAITING',
    },
    rating: null,
    attendance: 'PRESENT',
    canRespond: true,
    canRate: true,
  });
  const confirmations = [confirmation('c1', '2026-11-27'), confirmation('c2', '2026-11-28')];
  const api = await stubApi(page, {
    'GET /users/me': { body: meOf(user) },
    'GET /parents/me/children': {
      body: [student({ dob: '2011-06-01', payer: 'PRIMARY_PARENT', guardianRequired: false })],
    },
    'GET /students/:id/classes': { body: classes },
    'GET /sessions': { body: [] },
    'GET /leave-requests': { body: [leave] },
    'POST /leave-requests/:id/approve': () => {
      Object.assign(leave, { status: 'ACCEPTED', attendance: 'EXCUSED', canAnswer: false });
      return { body: leave };
    },
    'GET /session-confirmations': { body: confirmations },
    'POST /session-confirmations/:id/confirm': (req) => {
      Object.assign(confirmations[0], {
        status: 'CONFIRMED',
        canRespond: false,
        rating: {
          id: 'r1',
          tutorId: confirmations[0].tutorId,
          month: '2026-11',
          status: 'PENDING',
          createdAt: new Date().toISOString(),
          comment: null,
          ...((req.body as { rating: object }).rating ?? {}),
        },
      });
      return { body: confirmations[0] };
    },
    'POST /session-confirmations/:id/dispute': (req) => {
      Object.assign(confirmations[1], {
        status: 'DISPUTED',
        canRespond: false,
        disputeReason: (req.body as { reason: string }).reason,
      });
      return { body: confirmations[1] };
    },
  });
  await signIn(page, user);

  await menu(page).getByRole('link', { name: 'Xin nghỉ' }).click();
  await expect(main(page).getByText('Chờ phụ huynh xác nhận')).toBeVisible();
  await main(page).getByRole('button', { name: 'Đồng ý cho con nghỉ' }).click();
  await expect(main(page).getByText('Đã nhận đơn')).toBeVisible();
  expect(api.find('POST', '/leave-requests/l2/approve')).toHaveLength(1);

  await menu(page).getByRole('link', { name: 'Xác nhận buổi học' }).click();
  const items = main(page).getByRole('listitem');
  await items.nth(0).getByRole('button', { name: 'Xác nhận buổi học' }).click();
  await main(page).getByLabel('Đánh giá gia sư (không bắt buộc)').selectOption('5');
  await main(page).getByLabel('Nhận xét về gia sư').fill('Thầy giảng dễ hiểu');
  await main(page).getByRole('button', { name: 'Xác nhận', exact: true }).click();
  await expect(items.nth(0).getByText('Đã xác nhận')).toBeVisible();
  expect(api.find('POST', '/session-confirmations/c1/confirm')[0].body).toEqual({
    rating: { score: 5, comment: 'Thầy giảng dễ hiểu' },
  });

  await items.nth(1).getByRole('button', { name: 'Gửi phản ánh' }).click();
  await main(page).getByLabel('Nội dung phản ánh').fill('Buổi học kết thúc sớm 40 phút');
  await main(page).getByRole('button', { name: 'Gửi phản ánh' }).click();
  await expect(items.nth(1).getByText('Đang phản ánh')).toBeVisible();
  expect(api.find('POST', '/session-confirmations/c2/dispute')[0].body).toEqual({
    reason: 'Buổi học kết thúc sớm 40 phút',
  });
});

test('Staff resolve a dispute with a corrected Attendance and approve a rating', async ({
  page,
}) => {
  const user = await createUser('STAFF');
  let disputes = [
    {
      id: 'c9',
      sessionId: SESSION_ID,
      classId: CLASS_ID,
      tutorId: '44444444-4444-4444-8444-444444444444',
      studentId: STUDENT_ID,
      status: 'DISPUTED',
      openedAt: new Date().toISOString(),
      dueAt: new Date().toISOString(),
      respondedAt: new Date().toISOString(),
      disputeReason: 'Con không đi học hôm đó',
      resolvedAt: null,
      resolutionNote: null,
      session: {
        date: '2026-11-27',
        startTime: '18:00',
        endTime: '19:30',
        kind: 'REGULAR',
        reviewStatus: 'DISPUTED',
      },
      rating: null,
      attendance: 'PRESENT',
      studentName: 'Lê Minh Châu',
      canRespond: false,
      canRate: false,
    },
  ];
  let ratings = [
    {
      id: 'r7',
      tutorId: '44444444-4444-4444-8444-444444444444',
      month: '2026-11',
      score: 4,
      comment: 'Cô nhiệt tình',
      status: 'PENDING',
      createdAt: new Date().toISOString(),
      studentId: STUDENT_ID,
      studentName: 'Lê Minh Châu',
    },
  ];
  const api = await stubApi(page, {
    'GET /users/me': { body: meOf(user) },
    'GET /tutors': { body: [] },
    'GET /billing/invoices': { body: [] },
    'GET /session-confirmations': () => ({ body: disputes }),
    'POST /session-confirmations/:id/resolve': () => {
      disputes = [];
      return { body: {} };
    },
    'GET /tutor-ratings': () => ({ body: ratings }),
    'POST /tutor-ratings/:id/approve': () => {
      ratings = [];
      return { body: {} };
    },
  });
  await signIn(page, user);
  await menu(page).getByRole('link', { name: 'Phản ánh' }).click();
  await expect(main(page).getByText('Phản ánh: Con không đi học hôm đó')).toBeVisible();
  await main(page).getByRole('button', { name: 'Phản ánh đúng' }).click();
  await expect(main(page).getByText(/Nhập ghi chú xử lý/)).toBeVisible();
  await main(page).getByLabel('Ghi chú xử lý').fill('Đã đối chiếu với gia sư');
  await main(page).getByLabel('Sửa điểm danh (khi phản ánh đúng)').selectOption('ABSENT');
  await main(page).getByRole('button', { name: 'Phản ánh đúng' }).click();
  await expect(main(page).getByText('Không có phản ánh nào đang chờ xử lý.')).toBeVisible();
  expect(api.find('POST', '/session-confirmations/c9/resolve')[0].body).toEqual({
    decision: 'UPHOLD',
    note: 'Đã đối chiếu với gia sư',
    attendance: 'ABSENT',
  });
  expect(api.find('GET', '/session-confirmations')[0].query.get('status')).toBe('DISPUTED');

  await menu(page).getByRole('link', { name: 'Duyệt đánh giá' }).click();
  await expect(main(page).getByText('“Cô nhiệt tình”')).toBeVisible();
  await main(page).getByRole('button', { name: 'Duyệt, công khai' }).click();
  await expect(main(page).getByText('Không có đánh giá nào chờ duyệt.')).toBeVisible();
  expect(api.find('POST', '/tutor-ratings/r7/approve')).toHaveLength(1);
});
