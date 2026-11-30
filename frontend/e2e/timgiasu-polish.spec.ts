/**
 * The TimGiaSu design audit fixes (docs/10 2.13): the name in the top bar, avatar letters, the
 * folded family drawer, the child switcher with one child, calendar weekday names, the dialog's
 * focus trap, the Tutor home without closed Classes, and the class page's course index.
 */
import { expect, test, type Page } from '@playwright/test';
import { createUser, meOf, openMore, signIn, stubApi } from './support';

const AN = '11111111-1111-4111-8111-111111111111';
const CLASS_ID = '22222222-2222-4222-8222-222222222222';
const CLOSED_ID = '23232323-2323-4323-8323-232323232323';
const TUTOR_ID = '33333333-3333-4333-8333-333333333333';

const main = (page: Page) => page.getByRole('main');
const menu = (page: Page) => page.getByRole('navigation', { name: 'Menu chính' });
const DAY = 86_400_000;

test('a Parent with one child: name in the top bar, the switcher, one "Tìm gia sư" entry, T2…CN', async ({
  page,
}) => {
  const user = await createUser('PARENT');
  await stubApi(page, {
    'GET /users/me': { body: meOf(user) },
    'GET /parents/me': {
      body: { id: 'p1', fullName: 'Trần Thị Lan', phone: '0900000000', email: user.email },
    },
    'GET /parents/me/children': {
      body: [
        {
          id: AN,
          fullName: 'Nguyễn An',
          email: null,
          dob: '2012-05-04',
          school: null,
          grade: 8,
          status: 'ACTIVE',
          hasAccount: true,
          parents: [{ id: 'p1', fullName: 'Trần Thị Lan', isPrimary: true }],
          payer: 'PRIMARY_PARENT',
        },
      ],
    },
    'GET /students/:id/classes': { body: [] },
    'GET /sessions': { body: [] },
    'GET /academic/calendar': { body: { from: '', to: '', events: [] } },
  });
  await signIn(page, user);
  await expect(page).toHaveURL(/\/parent$/);

  // The name from the Parent's own profile, never the e-mail address; the avatar its given name.
  const top = page.getByRole('banner');
  await expect(top).toContainText('Trần Thị Lan');
  await expect(top).not.toContainText(user.email);
  await expect(top.locator('.avatar')).toHaveText('L');

  // The switcher shows with one child too, with a way to add another; "Tất cả" needs two.
  const switcher = page.getByRole('group', { name: 'Đang xem' });
  await expect(switcher.getByRole('button', { name: /Nguyễn An/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(switcher.getByRole('button', { name: 'Tất cả' })).toHaveCount(0);
  await expect(switcher.getByRole('link', { name: '+ Thêm con' })).toHaveAttribute(
    'href',
    '/parent/family',
  );

  // One search entry (classes and tutors together), the rarer pages folded under "Thêm".
  await expect(menu(page).getByRole('link', { name: 'Tìm gia sư' })).toHaveClass(/primary/);
  await expect(menu(page).getByRole('link', { name: 'Tìm lớp' })).toHaveCount(0);
  await expect(menu(page).getByRole('link', { name: 'Gia sư', exact: true })).toHaveCount(0);
  await expect(menu(page).getByRole('link', { name: 'Chuyên cần' })).toBeHidden();
  await openMore(page);
  await expect(menu(page).getByRole('link', { name: 'Chuyên cần' })).toBeVisible();

  // The month calendar's weekday names, Vietnamese style.
  await page.goto('/parent/calendar');
  const head = main(page).locator('.cal-head');
  await expect(head).toHaveText(['T2T3T4T5T6T7CN'].join(''));
  await expect(head).not.toContainText('THai');
});

test('guest: avatar letters skip "Thầy" / "Cô"; the sign-in dialog keeps Tab inside', async ({
  page,
}) => {
  await stubApi(page, {
    'GET /tutors/directory/:id': {
      body: {
        tutorId: TUTOR_ID,
        displayName: 'Cô Trần Thị Lan',
        kind: 'TEACHER',
        school: null,
        schoolCountry: 'VN',
        subjects: [{ subject: 'Toán', gradeFrom: 6, gradeTo: 9, estimatedFee: null }],
        areas: [],
        certificates: [],
        stats: { sessionsTaught: 0, studentsTaught: 0, averageRating: null, ratingCount: 0 },
        estimatedFeeFrom: null,
        weeklyHours: [],
        freeSlots: [],
        ratings: [],
      },
    },
    'GET /classes/catalog': { body: { items: [], total: 0, page: 1, pageSize: 50 } },
  });
  await page.goto(`/tutors/${TUTOR_ID}`);
  await expect(page.getByRole('heading', { name: 'Cô Trần Thị Lan' })).toBeVisible();
  await expect(main(page).locator('.avatar').first()).toHaveText('L');

  await main(page).getByRole('button', { name: 'Gửi yêu cầu' }).click();
  const dialog = page.getByRole('dialog', { name: 'Đăng nhập để gửi yêu cầu' });
  await expect(dialog.getByRole('button', { name: 'Để sau' })).toBeFocused();
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press('Tab');
    expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
  }
  await dialog.getByRole('button', { name: 'Để sau' }).focus();
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.getByRole('link', { name: 'Đăng nhập' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(main(page).getByRole('button', { name: 'Gửi yêu cầu' })).toBeFocused();
});

test('the Tutor home: their name on top, open Classes only; the class page has a course index', async ({
  page,
}) => {
  const user = await createUser('TUTOR');
  const now = Date.now();
  const at = (days: number) => new Date(now + days * DAY).toISOString();
  const session = (id: string, days: number) => ({
    sessionId: id,
    startsAt: at(days),
    endsAt: at(days + 0.06),
    status: 'SCHEDULED',
    joinOpensAt: at(days - 0.01),
    meetingUrl: null,
    hasMeeting: false,
    note: null,
  });
  const cls = (id: string, name: string, status: string) => ({
    id,
    tutorId: user.userId,
    name,
    subject: 'Toán',
    type: 'GROUP',
    maxStudents: 4,
    feeType: 'MONTHLY',
    feeAmount: 1_000_000,
    chargeAbsent: true,
    feeEffectiveFrom: '2026-11',
    status,
  });
  await stubApi(page, {
    'GET /users/me': { body: meOf(user) },
    'GET /tutors/me': { body: { tutorId: user.userId, displayName: 'Cô Phạm Thu Hạnh' } },
    'GET /classes': {
      body: [cls(CLASS_ID, 'Toán 9 nhóm', 'OPEN'), cls(CLOSED_ID, 'Học thử Toán', 'CLOSED')],
    },
    'GET /academic/tutor/home': {
      body: {
        date: '2026-11-30',
        today: [],
        toGrade: { count: 0, items: [] },
        leaveRequests: { count: 0, items: [] },
        disputes: { count: 0, items: [] },
        classes: [
          {
            classId: CLASS_ID,
            kind: 'REGULAR',
            open: true,
            hasMeeting: false,
            students: 2,
            nextSessionAt: null,
            toGrade: 0,
          },
          {
            classId: CLOSED_ID,
            kind: 'TRIAL',
            open: false,
            hasMeeting: false,
            students: 1,
            nextSessionAt: null,
            toGrade: 0,
          },
        ],
      },
    },
    'GET /classes/:id': { body: cls(CLASS_ID, 'Toán 9 nhóm', 'OPEN') },
    'GET /academic/classes/:id': {
      body: {
        classId: CLASS_ID,
        tutorId: user.userId,
        kind: 'REGULAR',
        open: true,
        view: 'class',
        canTeach: true,
        meetingUrl: null,
        hasMeeting: false,
        members: [],
      },
    },
    // This week, and one five weeks ahead (beyond the two weeks shown at first).
    'GET /academic/classes/:id/sessions': { body: [session('s1', 0), session('s2', 35)] },
    'GET /academic/classes/:id/materials': { body: [] },
    'GET /academic/classes/:id/assignments': { body: [] },
  });
  await signIn(page, user);
  await expect(page).toHaveURL(/\/tutor$/);
  const top = page.getByRole('banner');
  await expect(top).toContainText('Cô Phạm Thu Hạnh');
  await expect(top.locator('.avatar')).toHaveText('H');
  await expect(main(page)).not.toContainText(user.email);

  const classes = main(page).getByRole('region', { name: 'Lớp của tôi' });
  await expect(classes.getByRole('link', { name: /Toán 9 nhóm/ })).toBeVisible();
  await expect(classes.getByRole('link', { name: /Học thử Toán/ })).toHaveCount(0);
  await expect(classes).toContainText('1 lớp đã đóng không hiện ở đây.');

  await page.goto(`/tutor/classes/${CLASS_ID}/learning`);
  const index = main(page).getByRole('navigation', { name: 'Mục lục lớp' });
  await expect(index.getByRole('button')).toHaveCount(2);
  await expect(index.getByRole('button').first()).toHaveAttribute('aria-current', 'date');
  await expect(main(page).locator('details.week')).toHaveCount(1); // later weeks wait
  await index.getByRole('button').last().click();
  const later = main(page).locator('details.week').last();
  await expect(main(page).locator('details.week')).toHaveCount(2);
  await expect(later).toHaveAttribute('open', '');
  await expect(later.getByRole('article')).toBeVisible();
});
