/**
 * The online classroom (docs/08 §5.1, P5): the Tutor writes a Session note, sets the meeting
 * link, gives an assignment and grades a submission; the Student sees the to-do list with due
 * dates, hands work in with a file, then reads the grade and the monthly progress report.
 */
import { expect, test, type Page } from '@playwright/test';
import { createUser, meOf, openMore, signIn, stubApi } from './support';

const menu = (page: Page) => page.getByRole('navigation', { name: 'Menu chính' });
const main = (page: Page) => page.getByRole('main');

const CLASS = 'c1';
const student = {
  id: 'st1',
  fullName: 'Phạm Gia Huy',
  dob: '2010-04-02',
  status: 'ACTIVE',
  hasAccount: true,
  guardianRequired: false,
  parents: [],
};
const studentClass = {
  enrollmentId: 'e1',
  status: 'ACTIVE',
  joinedAt: '2026-11-01',
  paymentDeadline: null,
  class: {
    id: CLASS,
    name: 'Toán 9 nâng cao',
    subject: 'Toán',
    type: 'GROUP',
    feeType: 'MONTHLY',
    tutorId: 't1',
  },
};
const brief = {
  id: 'a1',
  classId: CLASS,
  sessionId: null,
  title: 'Phương trình bậc hai',
  instructions: 'Làm bài 1–5 trang 42',
  dueAt: '2030-01-10T12:00:00.000Z',
  allowLate: false,
  maxScore: 10,
  files: [],
  createdAt: '2026-11-29T00:00:00.000Z',
};
const todoItem = {
  assignmentId: 'a1',
  classId: CLASS,
  title: brief.title,
  dueAt: brief.dueAt,
  allowLate: false,
  maxScore: 10,
  overdue: false,
  canSubmit: true,
  score: null,
  comment: null,
};

test('a Student sees the to-do list, hands work in with a file and reads the grade', async ({
  page,
}) => {
  const user = await createUser('STUDENT');
  let submission: Record<string, unknown> | null = null;
  const api = await stubApi(page, {
    'GET /users/me': { body: meOf(user) },
    'GET /students/me': { body: student },
    'GET /students/:id/classes': { body: [studentClass] },
    'GET /sessions': { body: [] },
    'GET /academic/students/:id/todo': () => ({
      body: submission
        ? {
            studentId: 'st1',
            todo: [],
            done: [{ ...todoItem, status: 'GRADED', score: 8.5, comment: 'Trình bày rõ ràng' }],
          }
        : { studentId: 'st1', todo: [{ ...todoItem, status: 'NOT_SUBMITTED' }], done: [] },
    }),
    'GET /academic/assignments/:id': () => ({
      body: {
        ...brief,
        work: [
          {
            studentId: 'st1',
            studentName: student.fullName,
            left: false,
            status: submission ? 'SUBMITTED' : 'NOT_SUBMITTED',
            submission,
          },
        ],
      },
    }),
    'POST /academic/files': (req) => ({
      status: 201,
      body: {
        id: 'f1',
        name: (req.body as { name: string }).name,
        mime: 'application/pdf',
        size: 20,
      },
    }),
    'PUT /academic/assignments/:id/submission': (req) => {
      submission = {
        id: 's1',
        studentId: 'st1',
        status: 'SUBMITTED',
        text: (req.body as { text: string }).text,
        onTime: true,
        attempts: 1,
        submittedAt: '2026-11-29T03:00:00.000Z',
        submittedBy: user.userId,
        actedBy: null,
        files: [{ id: 'f1', name: 'bai-lam.pdf', mime: 'application/pdf', size: 20 }],
        score: null,
        maxScore: 10,
        comment: null,
        gradedAt: null,
        feedbackFiles: [],
      };
      return { body: submission };
    },
    'GET /academic/students/:id/progress': {
      body: {
        studentId: 'st1',
        month: '2026-11',
        summary: {
          attendanceRate: 0.75,
          onTimeRate: 1,
          averageScore: 8.5,
          previousAverageScore: 7,
          trend: 'UP',
        },
        classes: [
          {
            classId: CLASS,
            attendance: {
              attended: 3,
              total: 4,
              rate: 0.75,
              byStatus: { PRESENT: 3, LATE: 0, EXCUSED: 1, ABSENT: 0 },
            },
            assignments: { total: 1, due: 1, onTime: 1, submitted: 1, onTimeRate: 1 },
            scores: [
              {
                assignmentId: 'a1',
                title: brief.title,
                dueAt: brief.dueAt,
                score: 8.5,
                maxScore: 10,
                outOfTen: 8.5,
                comment: 'Trình bày rõ ràng',
              },
            ],
            averageScore: 8.5,
            sessions: [
              {
                sessionId: 'se1',
                startsAt: '2026-11-20T11:00:00.000Z',
                attendance: 'PRESENT',
                topic: 'Định lý Vi-ét',
                summary: 'Hiểu bài, cần luyện thêm',
                homework: null,
              },
            ],
          },
        ],
      },
    },
  });
  await signIn(page, user);
  await menu(page).getByRole('link', { name: 'Bài tập' }).click();
  const todo = main(page).getByRole('region', { name: 'Cần làm' });
  await expect(todo).toContainText('Phương trình bậc hai');
  await expect(todo).toContainText('Toán 9 nâng cao');
  await expect(todo).toContainText('10/01/2030');
  await expect(todo).toContainText('Chưa nộp');

  await todo.getByRole('link', { name: 'Phương trình bậc hai' }).click();
  await expect(main(page)).toContainText('Làm bài 1–5 trang 42');
  const form = main(page).getByRole('form', { name: 'Nộp bài' });
  // Over 5 MB is refused before anything is sent.
  await form.getByLabel('Tệp bài làm').setInputFiles({
    name: 'qua-lon.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.alloc(5 * 1024 * 1024 + 1),
  });
  await expect(form).toContainText('lớn hơn 5 MB');
  expect(api.find('POST', '/academic/files')).toHaveLength(0);
  await form.getByLabel('Tệp bài làm').setInputFiles({
    name: 'bai-lam.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4 bai lam'),
  });
  await expect(form).toContainText('bai-lam.pdf');
  await form.getByLabel('Bài làm (văn bản)').fill('Đáp số: x = 2, x = 3');
  await form.getByRole('button', { name: 'Nộp bài' }).click();
  await expect(main(page).getByRole('region', { name: 'Bài làm' })).toContainText('Đã nộp');
  expect(api.find('PUT', '/academic/assignments/a1/submission')[0].body).toEqual({
    studentId: 'st1',
    text: 'Đáp số: x = 2, x = 3',
    fileIds: ['f1'],
  });
  expect(api.find('GET', '/academic/assignments/a1')[0].query.get('studentId')).toBe('st1');

  await menu(page).getByRole('link', { name: 'Bài tập' }).click();
  const done = main(page).getByRole('region', { name: 'Đã nộp' });
  await expect(done).toContainText('Đã chấm');
  await expect(done).toContainText('8.5/10');
  await expect(done).toContainText('Trình bày rõ ràng');

  await openMore(page);
  await menu(page).getByRole('link', { name: 'Tiến trình' }).click();
  const summary = main(page).getByRole('region', { name: 'Tổng quan tháng' });
  await expect(summary).toContainText('75%');
  await expect(summary).toContainText('100%');
  await expect(summary).toContainText('Tăng so với tháng trước');
  await expect(main(page)).toContainText('Định lý Vi-ét');
});

test('the Tutor writes a Session note, gives an assignment and grades the work', async ({
  page,
}) => {
  const tutor = await createUser('TUTOR');
  const assignments: Record<string, unknown>[] = [];
  const api = await stubApi(page, {
    'GET /users/me': { body: meOf(tutor) },
    'GET /classes/:id': { body: { id: CLASS, name: 'Toán 9 nâng cao', status: 'OPEN' } },
    'GET /academic/classes/:id': {
      body: {
        classId: CLASS,
        tutorId: tutor.userId,
        kind: 'REGULAR',
        open: true,
        view: 'class',
        canTeach: true,
        meetingUrl: null,
        members: [
          { studentId: 'st1', studentName: 'Phạm Gia Huy', joinedAt: '2026-11-01', leftAt: null },
        ],
      },
    },
    'PUT /academic/classes/:id/meeting': (req) => ({ body: req.body }),
    'GET /academic/classes/:id/sessions': {
      body: [
        {
          sessionId: 'se1',
          startsAt: '2026-11-20T11:00:00.000Z',
          endsAt: '2026-11-20T12:30:00.000Z',
          status: 'COMPLETED',
          joinOpensAt: '2026-11-20T10:45:00.000Z',
          meetingUrl: null,
          hasMeeting: false,
          note: null,
        },
      ],
    },
    'PUT /academic/sessions/:id/note': (req) => ({ body: req.body }),
    'GET /academic/classes/:id/materials': { body: [] },
    'GET /academic/classes/:id/assignments': () => ({ body: assignments }),
    'POST /academic/classes/:id/assignments': (req) => {
      const a = {
        ...brief,
        ...(req.body as object),
        counts: { members: 1, submitted: 1, toGrade: 1, graded: 0 },
      };
      assignments.push(a);
      return { status: 201, body: a };
    },
    'GET /academic/assignments/:id': {
      body: {
        ...brief,
        work: [
          {
            studentId: 'st1',
            studentName: 'Phạm Gia Huy',
            left: false,
            status: 'LATE',
            submission: {
              id: 's1',
              studentId: 'st1',
              status: 'LATE',
              text: 'Đáp số: x = 2, x = 3',
              onTime: false,
              attempts: 1,
              submittedAt: '2026-11-29T03:00:00.000Z',
              submittedBy: 'u1',
              actedBy: null,
              files: [],
              score: null,
              maxScore: 10,
              comment: null,
              gradedAt: null,
              feedbackFiles: [],
            },
          },
        ],
      },
    },
    'POST /academic/submissions/:id/grade': { body: {} },
  });
  await signIn(page, tutor);
  await page.goto(`/tutor/classes/${CLASS}/learning`);
  await expect(main(page).getByRole('heading', { name: 'Toán 9 nâng cao' })).toBeVisible();
  // The class page by week (docs/10 2.28); writing notes and giving work also sit in the last tab.
  await expect(main(page).getByRole('tab', { name: 'Theo tuần' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await main(page).getByRole('tab', { name: 'Quản lý lớp' }).click();

  // BR-AC-02: the Class's meeting link.
  await main(page)
    .getByLabel('Link Meet / Zoom của lớp')
    .fill('https://meet.google.com/abc-defg-hij');
  await main(page).getByRole('button', { name: 'Lưu link' }).click();
  await expect(main(page)).toContainText('Đã lưu link phòng học');
  expect(api.find('PUT', `/academic/classes/${CLASS}/meeting`)[0].body).toEqual({
    meetingUrl: 'https://meet.google.com/abc-defg-hij',
  });

  const notes = main(page).getByRole('region', { name: 'Nội dung buổi học' });
  await notes.getByRole('button', { name: 'Ghi nội dung buổi' }).click();
  await notes.getByLabel('Chủ đề').fill('Định lý Vi-ét');
  await notes.getByLabel('Tóm tắt sau buổi').fill('Hiểu bài, cần luyện thêm');
  await notes.getByLabel('Dặn dò').fill('Bài 1–5 trang 42');
  await notes.getByRole('button', { name: 'Lưu nội dung buổi' }).click();
  await expect.poll(() => api.find('PUT', '/academic/sessions/se1/note').length).toBe(1);
  expect(api.find('PUT', '/academic/sessions/se1/note')[0].body).toEqual({
    topic: 'Định lý Vi-ét',
    summary: 'Hiểu bài, cần luyện thêm',
    homework: 'Bài 1–5 trang 42',
    meetingUrl: null,
  });

  const give = main(page).getByRole('form', { name: 'Giao bài tập' });
  await give.getByLabel('Tiêu đề').fill('Phương trình bậc hai');
  await give.getByLabel('Hướng dẫn').fill('Làm bài 1–5 trang 42');
  await give.getByLabel('Hạn nộp').fill('2030-01-10T19:00');
  await give.getByLabel('Nhận bài nộp muộn').check();
  await give.getByRole('button', { name: 'Giao bài' }).click();
  await expect(main(page).getByRole('region', { name: 'Bài tập' })).toContainText(
    'Phương trình bậc hai',
  );
  expect(api.find('POST', `/academic/classes/${CLASS}/assignments`)[0].body).toEqual({
    title: 'Phương trình bậc hai',
    instructions: 'Làm bài 1–5 trang 42',
    dueAt: '2030-01-10T12:00:00.000Z',
    allowLate: true,
    maxScore: 10,
    fileIds: [],
  });

  await main(page).getByRole('link', { name: 'Phương trình bậc hai' }).click();
  const work = main(page).getByRole('article', { name: 'Bài của Phạm Gia Huy' });
  await expect(work).toContainText('Nộp muộn');
  await expect(work).toContainText('Đáp số: x = 2, x = 3');
  await work.getByLabel('Điểm (trên 10)').fill('8.5');
  await work.getByLabel('Nhận xét').fill('Trình bày rõ ràng');
  await work.getByRole('button', { name: 'Chấm điểm' }).click();
  await expect.poll(() => api.find('POST', '/academic/submissions/s1/grade').length).toBe(1);
  expect(api.find('POST', '/academic/submissions/s1/grade')[0].body).toEqual({
    action: 'GRADE',
    score: 8.5,
    comment: 'Trình bày rõ ràng',
    fileIds: [],
  });
});
