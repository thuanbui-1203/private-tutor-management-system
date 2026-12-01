/**
 * The public directory of VERIFIED Tutors (docs/08 §4.1, P3) against a throwaway database and
 * the Realtime Database emulator: public fields only (never contact details, files or document
 * numbers), filters, real free slots and stats from the copy of the Sessions.
 *   docker compose up -d postgres && pnpm emulators   # in another terminal
 *   pnpm --filter @tms/tutor-service test:int
 */
import { randomBytes, randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { createEvent, type EventData } from '@tms/contracts';
import { DirectoryService } from '../src/directory/directory.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { as, createTestDb, cvCredential, recruit, type TestDb } from './support';

const RTDB = process.env.TEST_RTDB ?? '127.0.0.1:9002';
const NS = `tutor-dir-it-${randomUUID().slice(0, 8)}`;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const VN = 7 * HOUR;

/** Everything private on the profile below: none of it may reach the directory. */
const SECRET = {
  number: 'SO-HIEU-BANG-998877',
  fileName: 'bang-cu-nhan-bi-mat.pdf',
  bio: 'Liên hệ 0909123456 hoặc gia.su.rieng@example.com',
  phone: '0909123456',
  email: 'gia.su.rieng@example.com',
  studentCard: 'Thẻ sinh viên số 2024-001',
};

/** The next instant (after tomorrow) on ISO `weekday` at `hhmm` Vietnam time. */
function nextVn(weekday: number, hhmm: string): Date {
  const [h, m] = hhmm.split(':').map(Number);
  for (let i = 2; i < 10; i++) {
    const local = new Date(Date.now() + VN + i * DAY);
    if ((local.getUTCDay() || 7) !== weekday) continue;
    local.setUTCHours(h, m, 0, 0);
    return new Date(local.getTime() - VN);
  }
  throw new Error('unreachable');
}

describe('Tutor directory (docs/08 P3)', () => {
  let env: TestDb;
  let app: INestApplication;
  let fakeStudents: Server;
  /** `${userId}|${studentId ?? 'mine'}` → free slots, as student-service would answer. */
  const learnerSlots = new Map<string, { studentId: string; slots: object[] }>();
  const admin = as('ADMIN');

  beforeAll(async () => {
    env = await createTestDb('tutor_dir_it');
    fakeStudents = createServer((req, res) => {
      const url = new URL(req.url!, 'http://x');
      const key = `${url.searchParams.get('userId')}|${url.searchParams.get('studentId') ?? 'mine'}`;
      const found = url.pathname === '/internal/learners/free-slots' && learnerSlots.get(key);
      res.writeHead(found ? 200 : 404, { 'content-type': 'application/json' });
      res.end(JSON.stringify(found || {}));
    });
    await new Promise<void>((r) => fakeStudents.listen(0, '127.0.0.1', r));
    process.env.STUDENT_SERVICE_URL = `http://127.0.0.1:${(fakeStudents.address() as AddressInfo).port}`;
    process.env.FIREBASE_PROJECT_ID = 'demo-tms';
    process.env.FIREBASE_DATABASE_EMULATOR_HOST = RTDB;
    process.env.FIREBASE_DATABASE_URL = `http://${RTDB}?ns=${NS}`;
    process.env.FILE_DATA_KEY = randomBytes(32).toString('base64');
    const { AppModule } = await import('../src/app.module');
    app = (
      await Test.createTestingModule({ imports: [AppModule] }).compile()
    ).createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    await new Promise((r) => fakeStudents?.close(r));
    await env?.close();
    await fetch(`http://${RTDB}/.json?ns=${NS}`, {
      method: 'DELETE',
      headers: { authorization: 'Bearer owner' },
    });
  });

  const http = () => request(app.getHttpServer());
  const pdf = Buffer.from('%PDF-1.4\nnoi dung\n%%EOF\n');
  const credential = (over: object) => ({
    kind: 'CERTIFICATE',
    title: 'IELTS Academic',
    issuer: 'British Council',
    country: 'VN',
    number: SECRET.number,
    score: '7.5',
    file: { name: SECRET.fileName, contentBase64: pdf.toString('base64') },
    ...over,
  });

  /** A Tutor with a profile, verified (every item approved unless `reject`) when `verify`. */
  async function tutor(
    profile: object,
    { verify = true, extra = [] as object[], reject = [] as string[] } = {},
  ) {
    const who = as('TUTOR');
    await http()
      .put('/tutors/me')
      .set(who)
      .send({
        kind: 'STUDENT',
        displayName: 'Gia sư',
        phone: '0912345678',
        provinceCode: 79,
        bio: SECRET.bio,
        school: 'Đại học Sư phạm TP.HCM',
        schoolCountry: 'VN',
        gpa: 3.6,
        gpaScale: 4,
        subjects: [{ subject: 'Toán', gradeFrom: 6, gradeTo: 9, suggestedFee: 250_000 }],
        areas: [{ kind: 'LOCAL', provinceCode: 79, wardCode: 26740 }],
        availability: [{ weekday: 2, startTime: '18:00', endTime: '21:00' }],
        ...profile,
      })
      .expect(200);
    await http()
      .post('/tutors/me/credentials')
      .set(who)
      .send(
        credential({
          kind: 'STUDENT_CARD',
          title: SECRET.studentCard,
          issuer: 'ĐHSP',
          score: null,
        }),
      )
      .expect(201);
    let p;
    for (const c of [cvCredential(), credential({}), ...extra]) {
      p = (await http().post('/tutors/me/credentials').set(who).send(c).expect(201)).body;
    }
    if (verify) {
      await http().post('/tutors/me/submit').set(who).expect(200);
      await recruit(
        (path, b) => http().post(path).set(admin).send(b).expect(200),
        who['x-user-id'],
      );
      await http()
        .post(`/tutors/${who['x-user-id']}/review`)
        .set(admin)
        .send({
          decision: 'VERIFY',
          credentials: p.credentials.map((c: { id: string; title: string }) => ({
            id: c.id,
            status: reject.includes(c.title) ? 'REJECTED' : 'VERIFIED',
          })),
          subjects: p.subjects.map((s: { id: string }) => ({ id: s.id, status: 'VERIFIED' })),
        })
        .expect(200);
    }
    return who;
  }
  async function sessionChanged(data: EventData<'SessionChanged'>, occurredAt = new Date()) {
    const event = createEvent('SessionChanged', data, { correlationId: randomUUID(), occurredAt });
    const directory = app.get(DirectoryService);
    await app
      .get(PrismaService)
      .$transaction((tx) => directory.onSessionChanged(event as never, tx as never));
  }
  const directory = (query: Record<string, string | number> = {}, who = as('PARENT')) =>
    http().get('/tutors/directory').query(query).set(who);

  let an: Record<string, string>;
  let binh: Record<string, string>;
  let hidden: Record<string, string>;

  beforeAll(async () => {
    an = await tutor(
      { displayName: 'Nguyễn Văn An' },
      {
        extra: [credential({ title: 'Chứng chỉ bị từ chối', score: '5.0' })],
        reject: ['Chứng chỉ bị từ chối'],
      },
    );
    binh = await tutor({
      displayName: 'Trần Thị Bình',
      kind: 'TEACHER',
      reportedToPrincipal: true,
      noOwnPupils: true,
      subjects: [{ subject: 'Tiếng Anh', gradeFrom: 10, gradeTo: 12, suggestedFee: 300_000 }],
      areas: [{ kind: 'ONLINE' }],
      availability: [{ weekday: 6, startTime: '08:00', endTime: '11:00' }],
    });
    hidden = await tutor({ displayName: 'Chưa duyệt' }, { verify: false });
  });

  it('never returns contact details, files, document numbers, GPA, bio or fees (JSON)', async () => {
    const list = await directory().expect(200);
    const detail = await http()
      .get(`/tutors/directory/${an['x-user-id']}`)
      .set(as('STUDENT'))
      .expect(200);
    for (const body of [list.body.items, detail.body]) {
      const json = JSON.stringify(body);
      for (const secret of Object.values(SECRET)) expect(json).not.toContain(secret);
      for (const key of [
        'email',
        'phone',
        'file',
        'fileId',
        'number',
        'bio',
        'gpa',
        'gpaScale',
        'suggestedFee',
        'reviews',
        'reviewNote',
        'reportedToPrincipal',
        'noOwnPupils',
        'transcriptPublic',
      ]) {
        expect(json).not.toContain(`"${key}"`);
      }
    }
    expect(detail.body).toMatchObject({
      tutorId: an['x-user-id'],
      displayName: 'Nguyễn Văn An',
      kind: 'STUDENT',
      school: 'Đại học Sư phạm TP.HCM',
      subjects: [{ subject: 'Toán', gradeFrom: 6, gradeTo: 9 }],
      areas: [{ kind: 'LOCAL', provinceCode: 79, wardCode: 26740 }],
      // Only verified certificates and degrees, never the student card or a rejected one.
      certificates: [
        {
          kind: 'CERTIFICATE',
          title: 'IELTS Academic',
          issuer: 'British Council',
          score: '7.5',
          verification: 'Đã xác minh bởi Trung tâm',
        },
      ],
      stats: { sessionsTaught: 0, studentsTaught: 0, averageRating: null, ratingCount: 0 },
    });
  });

  it('lists only VERIFIED Tutors; 404 for others; any signed-in role', async () => {
    const ids = (await directory({ pageSize: 50 }).expect(200)).body.items.map(
      (t: { tutorId: string }) => t.tutorId,
    );
    expect(ids).toEqual(expect.arrayContaining([an['x-user-id'], binh['x-user-id']]));
    expect(ids).not.toContain(hidden['x-user-id']);
    await http().get(`/tutors/directory/${hidden['x-user-id']}`).set(as('PARENT')).expect(404);
    await http().get(`/tutors/directory/${randomUUID()}`).set(as('PARENT')).expect(404);
    for (const role of ['STUDENT', 'TUTOR', 'STAFF', 'ADMIN'])
      await directory({}, as(role)).expect(200);
    // Guests read it too (docs/10: public search); a half identity does not pass.
    await http().get('/tutors/directory').expect(200);
    await http().get('/tutors/directory').set('x-user-role', 'PARENT').expect(401);
    // The Admin review screen keeps its own routes.
    await http().get(`/tutors/${an['x-user-id']}`).set(as('PARENT')).expect(403);
  });

  it('filters by subject, grade, province, online, weekday, name and ids', async () => {
    const ids = async (query: Record<string, string | number>) =>
      (
        (await directory({ pageSize: 50, ...query }).expect(200)).body.items as {
          tutorId: string;
        }[]
      )
        .map((t) => t.tutorId)
        .filter((id) => id === an['x-user-id'] || id === binh['x-user-id']);
    const [a, b] = [an['x-user-id'], binh['x-user-id']];
    expect(await ids({ subject: 'toán' })).toEqual([a]);
    expect(await ids({ subject: 'anh' })).toEqual([b]);
    expect(await ids({ grade: 7 })).toEqual([a]);
    expect(await ids({ grade: 11 })).toEqual([b]);
    expect(await ids({ provinceCode: 79 })).toEqual([a]);
    expect(await ids({ online: 'true' })).toEqual([b]);
    expect(await ids({ weekday: 6 })).toEqual([b]);
    expect(await ids({ q: 'bình' })).toEqual([b]);
    expect(await ids({ ids: `${b},${hidden['x-user-id']}` })).toEqual([b]);
    await directory({ grade: 0 }).expect(400);
    await directory({ ids: 'not-a-uuid' }).expect(400);
  });

  it('real free slots: weekly hours minus SCHEDULED Sessions; stats from COMPLETED ones', async () => {
    const tutorId = an['x-user-id'];
    const classId = randomUUID();
    const tuesday = nextVn(2, '19:00');
    const busy = {
      sessionId: randomUUID(),
      classId,
      tutorId,
      startAt: tuesday.toISOString(),
      endAt: new Date(tuesday.getTime() + HOUR).toISOString(),
      status: 'SCHEDULED' as const,
      presentStudentIds: [],
    };
    await sessionChanged(busy);
    const day = new Date(tuesday.getTime() + VN).toISOString().slice(0, 10);
    const slotsOn = async (date: string) =>
      (
        (await http().get(`/tutors/directory/${tutorId}`).set(as('PARENT')).expect(200)).body
          .freeSlots as { date: string; startTime: string; endTime: string }[]
      ).filter((s) => s.date === date);
    expect(await slotsOn(day)).toEqual([
      expect.objectContaining({ startTime: '18:00', endTime: '19:00', weekday: 2 }),
      expect.objectContaining({ startTime: '20:00', endTime: '21:00', weekday: 2 }),
    ]);
    // Cancelled: the hour is free again. An older event arriving late changes nothing.
    await sessionChanged({ ...busy, status: 'CANCELLED' }, new Date(Date.now() + 60_000));
    await sessionChanged({ ...busy, status: 'SCHEDULED' }, new Date(Date.now() - 60_000));
    expect(await slotsOn(day)).toEqual([
      expect.objectContaining({ startTime: '18:00', endTime: '21:00' }),
    ]);

    // Two lessons taught: one with An and Bình, one with An again.
    const [s1, s2] = [randomUUID(), randomUUID()];
    const [p1, p2] = [randomUUID(), randomUUID()];
    const past = (sessionId: string, daysAgo: number, present: string[]) =>
      sessionChanged({
        sessionId,
        classId,
        tutorId,
        startAt: new Date(Date.now() - daysAgo * DAY).toISOString(),
        endAt: new Date(Date.now() - daysAgo * DAY + HOUR).toISOString(),
        status: 'COMPLETED',
        presentStudentIds: present,
      });
    await past(s1, 7, [p1, p2]);
    await past(s2, 3, [p1]);
    const { body } = await http().get(`/tutors/directory/${tutorId}`).set(as('PARENT')).expect(200);
    expect(body.stats).toEqual({
      sessionsTaught: 2,
      studentsTaught: 2,
      averageRating: null,
      ratingCount: 0,
    });
  });

  it('BR-TU-05: approved ratings make the average and the public comments, with no Student', async () => {
    const tutorId = binh['x-user-id'];
    const approved = async (score: number, comment?: string, ratingId = randomUUID()) => {
      const event = createEvent(
        'TutorRatingApproved',
        { ratingId, tutorId, score, ...(comment && { comment }), month: '2026-11' },
        { correlationId: randomUUID() },
      );
      const directory = app.get(DirectoryService);
      await app
        .get(PrismaService)
        .$transaction((tx) => directory.onRatingApproved(event as never, tx as never));
      return ratingId;
    };
    const first = await approved(5, 'Cô dạy rất dễ hiểu');
    await approved(4);
    await approved(4);
    await approved(5, 'Cô dạy rất dễ hiểu', first); // redelivered: counted once
    const { body } = await http()
      .get(`/tutors/directory/${tutorId}`)
      .set(as('STUDENT'))
      .expect(200);
    expect(body.stats).toMatchObject({ averageRating: 4.3, ratingCount: 3 });
    expect(body.ratings).toHaveLength(3);
    expect(body.ratings).toContainEqual({
      score: 5,
      comment: 'Cô dạy rất dễ hiểu',
      month: '2026-11',
    });
    expect(Object.keys(body.ratings[0]).sort()).toEqual(['comment', 'month', 'score']);
    const list = await directory({ ids: tutorId }).expect(200);
    expect(list.body.items[0].stats).toMatchObject({ averageRating: 4.3, ratingCount: 3 });
  });

  it('pages: page + pageSize (default 20, max 50) with the total; filters before paging (docs/08 P8)', async () => {
    // 53 VERIFIED Tutors of a subject of their own (straight into the database: the review flow
    // is tested above); every fourth also teaches on Sundays.
    const subject = `Hóa ${randomUUID().slice(0, 6)}`;
    const made: string[] = [];
    const base = Date.parse('2030-01-01T00:00:00Z');
    for (let i = 0; i < 53; i++) {
      const tutorId = randomUUID();
      made.push(tutorId);
      await app.get(PrismaService).tutorProfile.create({
        data: {
          tutorId,
          kind: 'STUDENT',
          displayName: `Gia sư ${i}`,
          status: 'VERIFIED',
          verifiedAt: new Date(base + i * 60_000),
          subjects: { create: [{ subject, gradeFrom: 6, gradeTo: 9, status: 'VERIFIED' }] },
          availability: {
            create: [{ weekday: i % 4 === 3 ? 7 : 2, startTime: '18:00', endTime: '20:00' }],
          },
        },
      });
    }
    const page = (query: Record<string, string | number>) =>
      directory({ subject, ...query }).expect(200);
    const first = await page({});
    expect(first.body).toMatchObject({ total: 53, page: 1, pageSize: 20 });
    expect(first.body.items).toHaveLength(20);
    const seen: string[] = [];
    for (let p = 1; p <= 2; p++) {
      const { body } = await page({ page: p, pageSize: 50 });
      expect(body.total).toBe(53);
      seen.push(...body.items.map((t: { tutorId: string }) => t.tutorId));
    }
    // Oldest verified first, the same order on every page, nobody twice.
    expect(seen).toEqual(made);
    await directory({ pageSize: 51 }).expect(400);

    const sunday = made.filter((_, i) => i % 4 === 3);
    expect(sunday).toHaveLength(13);
    const found: string[] = [];
    for (let p = 1; p <= 3; p++) {
      const { body } = await page({ weekday: 7, page: p, pageSize: 6 });
      expect(body.total).toBe(13);
      found.push(...body.items.map((t: { tutorId: string }) => t.tutorId));
    }
    expect(found).toEqual(sunday);
    // `ids` without a pageSize: all of them on one page.
    const many = await directory({ ids: made.slice(0, 30).join(',') }).expect(200);
    expect(many.body).toMatchObject({ total: 30, pageSize: 50 });
    expect(many.body.items).toHaveLength(30);
  });
  describe('TimGiaSu (docs/10): guests, the listed price, the ward and the schedule match', () => {
    const priceList = async (prices: object[], occurredAt = new Date()) => {
      const event = createEvent('PriceListChanged', { prices } as EventData<'PriceListChanged'>, {
        correlationId: randomUUID(),
        occurredAt,
      });
      const directory = app.get(DirectoryService);
      await app
        .get(PrismaService)
        .$transaction((tx) => directory.onPriceList(event as never, tx as never));
    };
    const price = (over: object) => ({
      id: randomUUID(),
      subject: 'Toán',
      gradeFrom: 6,
      gradeTo: 9,
      mode: 'OFFLINE',
      feeType: 'PER_SESSION',
      amount: 250_000,
      effectiveFrom: '2026-01-01',
      ...over,
    });
    const pick = async (query: Record<string, string | number>, keep: string[]) =>
      (
        (await directory({ pageSize: 50, ...query }).expect(200)).body.items as {
          tutorId: string;
        }[]
      )
        .map((t) => t.tutorId)
        .filter((id) => keep.includes(id));

    it('a guest gets public fields only: the same no-leak rules as a signed-in family', async () => {
      const list = await http().get('/tutors/directory').query({ pageSize: 50 }).expect(200);
      const detail = await http().get(`/tutors/directory/${an['x-user-id']}`).expect(200);
      for (const body of [list.body, detail.body]) {
        const json = JSON.stringify(body);
        for (const secret of Object.values(SECRET)) expect(json).not.toContain(secret);
        for (const key of ['email', 'phone', 'file', 'number', 'bio', 'gpa', 'suggestedFee']) {
          expect(json).not.toContain(`"${key}"`);
        }
      }
      // A guest may not use a learning profile ("mine" needs an account).
      await http().get('/tutors/directory').query({ slotsOf: 'mine' }).expect(401);
    });

    it('estimated fee from the copied price list; a price range filtered in the database', async () => {
      const [a, b] = [an['x-user-id'], binh['x-user-id']];
      const before = await http().get(`/tutors/directory/${a}`).expect(200);
      expect(before.body.subjects[0].estimatedFee).toBeNull();
      expect(before.body.estimatedFeeFrom).toBeNull();

      await priceList([
        price({ amount: 250_000 }),
        // A newer price for the same key, already in force: it wins.
        price({ amount: 270_000, effectiveFrom: '2026-06-01' }),
        // Announced for later: not used yet.
        price({ amount: 999_000, effectiveFrom: '2099-01-01' }),
        price({ mode: 'ONLINE', amount: 200_000 }),
        price({
          subject: 'tiếng anh',
          gradeFrom: 10,
          gradeTo: 12,
          mode: 'ONLINE',
          amount: 320_000,
        }),
        price({
          subject: 'Tiếng Anh',
          gradeFrom: 10,
          gradeTo: 12,
          feeType: 'MONTHLY',
          amount: 2_000_000,
        }),
      ]);
      const detail = (await http().get(`/tutors/directory/${a}`).expect(200)).body;
      expect(detail.subjects[0].estimatedFee).toEqual({
        amount: 270_000,
        feeType: 'PER_SESSION',
        mode: 'OFFLINE',
      });
      expect(detail.estimatedFeeFrom).toBe(270_000);
      const online = (await http().get(`/tutors/directory/${a}?mode=ONLINE`).expect(200)).body;
      expect(online.subjects[0].estimatedFee.amount).toBe(200_000);
      // Bình teaches online only: the online price, whatever the case of the subject.
      const binhCard = (await directory({ ids: b }).expect(200)).body.items[0];
      expect(binhCard.subjects[0].estimatedFee).toBeNull(); // OFFLINE asked by default
      const binhOnline = (await directory({ ids: b, online: 'true' }).expect(200)).body.items[0];
      expect(binhOnline.subjects[0].estimatedFee.amount).toBe(320_000);

      expect(await pick({ feeMax: 280_000 }, [a, b])).toEqual([a]);
      expect(await pick({ feeMin: 280_000 }, [a, b])).toEqual([]);
      expect(await pick({ feeMin: 300_000, online: 'true' }, [a, b])).toEqual([b]);
      expect(await pick({ feeMax: 210_000, mode: 'ONLINE' }, [a, b])).toEqual([a]);
      expect(await pick({ feeMax: 280_000, grade: 11 }, [a, b])).toEqual([]);
      await directory({ feeMin: 5, feeMax: 1 }).expect(400);

      // An older list arriving late changes nothing; a newer one replaces the whole copy.
      await priceList([price({ amount: 1 })], new Date(Date.now() - 3_600_000));
      const still = await http().get(`/tutors/directory/${a}`).expect(200);
      expect(still.body.estimatedFeeFrom).toBe(270_000);
      await priceList([price({ amount: 240_000 })]);
      const replaced = await http().get(`/tutors/directory/${a}`).expect(200);
      expect(replaced.body.estimatedFeeFrom).toBe(240_000);
    });

    it('filters by ward: a Tutor of that ward or of the whole province', async () => {
      const a = an['x-user-id'];
      const whole = (
        await tutor({
          displayName: 'Cả tỉnh',
          areas: [{ kind: 'LOCAL', provinceCode: 79, wardCode: null }],
        })
      )['x-user-id'];
      expect((await pick({ provinceCode: 79, wardCode: 26740 }, [a, whole])).sort()).toEqual(
        [a, whole].sort(),
      );
      expect(await pick({ provinceCode: 79, wardCode: 26734 }, [a, whole])).toEqual([whole]);
      await directory({ wardCode: 26740 }).expect(400);
    });

    it('schedule match with the real free slots, sorted across pages', async () => {
      // 12 Tutors of their own subject: every third is free Thursday evening, the others Monday.
      const subject = `Sinh ${randomUUID().slice(0, 6)}`;
      const made: string[] = [];
      const base = Date.parse('2031-01-01T00:00:00Z');
      for (let i = 0; i < 12; i++) {
        const tutorId = randomUUID();
        made.push(tutorId);
        await app.get(PrismaService).tutorProfile.create({
          data: {
            tutorId,
            kind: 'STUDENT',
            displayName: `Gia sư Sinh ${i}`,
            status: 'VERIFIED',
            verifiedAt: new Date(base + i * 60_000),
            subjects: { create: [{ subject, gradeFrom: 6, gradeTo: 9, status: 'VERIFIED' }] },
            availability: {
              create: [
                i % 3 === 2
                  ? { weekday: 4, startTime: '18:00', endTime: '21:00' }
                  : { weekday: 1, startTime: '08:00', endTime: '10:00' },
              ],
            },
          },
        });
      }
      // One of the Thursday Tutors is busy every Thursday evening: no longer free then.
      const busyOne = made[2];
      for (let w = 0; w < 6; w++) {
        const start = new Date(nextVn(4, '18:00').getTime() + (w - 1) * 7 * DAY);
        await sessionChanged({
          sessionId: randomUUID(),
          classId: randomUUID(),
          tutorId: busyOne,
          startAt: start.toISOString(),
          endAt: new Date(start.getTime() + 3 * HOUR).toISOString(),
          status: 'SCHEDULED',
          presentStudentIds: [],
        });
      }
      const slots = '4@19:00-20:30,6@08:00-10:00';
      const page = async (p: number) =>
        (await directory({ subject, slots, sort: 'match', page: p, pageSize: 2 }).expect(200)).body;
      const first = await page(1);
      expect(first.total).toBe(12);
      const thursday = made.filter((id, i) => i % 3 === 2 && id !== busyOne);
      expect(first.items.map((t: { tutorId: string }) => t.tutorId)).toEqual(thursday.slice(0, 2));
      expect(first.items[0].slotMatch).toEqual({ matched: 1, total: 2 });
      const second = await page(2);
      expect(second.items[0].tutorId).toBe(thursday[2]);
      expect(second.items[1].slotMatch).toEqual({ matched: 0, total: 2 });
      // The Tutor's profile says the same, and "mine" reads the learning profile.
      const me = as('STUDENT');
      learnerSlots.set(`${me['x-user-id']}|mine`, {
        studentId: randomUUID(),
        slots: [{ weekday: 4, start: '19:00', end: '20:30' }],
      });
      const profile = await http()
        .get(`/tutors/directory/${thursday[0]}`)
        .query({ slotsOf: 'mine' })
        .set(me)
        .expect(200);
      expect(profile.body.slotMatch).toEqual({ matched: 1, total: 1 });
      const busy = await http()
        .get(`/tutors/directory/${busyOne}`)
        .query({ slotsOf: 'mine' })
        .set(me)
        .expect(200);
      expect(busy.body.slotMatch).toEqual({ matched: 0, total: 1 });
      await http()
        .get('/tutors/directory')
        .query({ slotsOf: randomUUID() })
        .set(as('PARENT'))
        .expect(404);
      await directory({ subject, sort: 'match' }).expect(400);
    });
  });
});
