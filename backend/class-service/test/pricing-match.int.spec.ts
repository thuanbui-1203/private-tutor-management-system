/**
 * TimGiaSu backend (docs/10): the centre's listed price list (Admin writes, Staff read all, anyone
 * reads the rows in force, PriceListChanged in the outbox), the catalog for guests (public fields
 * only) and the schedule match of the catalog ("Khớp x/y khung giờ", sorted across pages).
 *   docker compose up -d postgres && pnpm --filter @tms/class-service test:int
 */
import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { createEvent, type EventData } from '@tms/contracts';
import { CatalogService } from '../src/classes/catalog.service';
import { EnrollmentsService } from '../src/enrollments/enrollments.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { as, createTestDb, creator, type TestDb } from './support';

const DAY = 86_400_000;
const VN = 7 * 3_600_000;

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

const todayVn = () => new Date(Date.now() + VN).toISOString().slice(0, 10);
const shift = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);

describe('Class: price list, guests and the schedule match (docs/10)', () => {
  let env: TestDb;
  let app: INestApplication;
  let fakeStudents: Server;
  /** `${userId}|${studentId ?? 'mine'}` → free slots, as student-service would answer. */
  const learnerSlots = new Map<string, { studentId: string; slots: object[] }>();
  const admin = as('ADMIN');
  const tutor = as('TUTOR');

  beforeAll(async () => {
    env = await createTestDb('class_price_it');
    fakeStudents = createServer((req, res) => {
      const url = new URL(req.url!, 'http://x');
      const json = (status: number, body: unknown = {}) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(body));
      };
      if (url.pathname === '/internal/learners/free-slots') {
        const key = `${url.searchParams.get('userId')}|${url.searchParams.get('studentId') ?? 'mine'}`;
        const found = learnerSlots.get(key);
        return found ? json(200, found) : json(404);
      }
      json(404);
    });
    await new Promise<void>((r) => fakeStudents.listen(0, '127.0.0.1', r));
    process.env.STUDENT_SERVICE_URL = `http://127.0.0.1:${(fakeStudents.address() as AddressInfo).port}`;
    const { AppModule } = await import('../src/app.module');
    app = (
      await Test.createTestingModule({ imports: [AppModule] }).compile()
    ).createNestApplication();
    await app.init();
    const event = createEvent(
      'TutorStatusChanged',
      { tutorId: tutor['x-user-id'], from: 'SUBMITTED', to: 'VERIFIED' },
      { correlationId: randomUUID() },
    );
    const service = app.get(EnrollmentsService);
    await app
      .get(PrismaService)
      .$transaction((tx) => service.onTutorStatus(event as never, tx as never));
  });

  afterAll(async () => {
    await app?.close();
    await new Promise((r) => fakeStudents?.close(r));
    await env?.close();
  });

  const http = () => request(app.getHttpServer());
  const outbox = async () =>
    (
      await env.db.query(
        `SELECT payload FROM outbox_events WHERE event_type = 'PriceListChanged'
          ORDER BY created_at DESC, id`,
      )
    ).rows.map((r) => r.payload.data.prices as { id: string; amount: number }[]);

  describe('the listed price list', () => {
    const row = {
      subject: 'Toán',
      gradeFrom: 6,
      gradeTo: 9,
      mode: 'OFFLINE',
      feeType: 'PER_SESSION',
      amount: 250_000,
      effectiveFrom: shift(todayVn(), -30),
    };
    let current: string;

    it('only the Admin writes it; each change publishes the whole live list', async () => {
      for (const who of [as('STAFF'), tutor, as('PARENT'), as('STUDENT')]) {
        await http().post('/price-list').set(who).send(row).expect(403);
      }
      await http().post('/price-list').send(row).expect(401);
      current = (await http().post('/price-list').set(admin).send(row).expect(201)).body.id;
      // A later price for the same key: announced now, in force from next month.
      const next = await http()
        .post('/price-list')
        .set(admin)
        .send({ ...row, amount: 280_000, effectiveFrom: shift(todayVn(), 20) })
        .expect(201);
      // The same key and date twice → 409, any case of the subject.
      await http()
        .post('/price-list')
        .set(admin)
        .send({ ...row, subject: 'toán' })
        .expect(409);
      const online = await http()
        .post('/price-list')
        .set(admin)
        .send({ ...row, mode: 'ONLINE', amount: 200_000 })
        .expect(201);
      await http()
        .post('/price-list')
        .set(admin)
        .send({ ...row, gradeFrom: 9, gradeTo: 6 })
        .expect(400);
      await http()
        .post('/price-list')
        .set(admin)
        .send({ ...row, amount: 0 })
        .expect(400);

      const [latest] = await outbox();
      expect(latest.map((p) => p.id).sort()).toEqual(
        [current, next.body.id, online.body.id].sort(),
      );
      const changes = await env.db.query(
        `SELECT action FROM audit_log WHERE entity_type = 'PriceListEntry' ORDER BY occurred_at`,
      );
      expect(changes.rows.map((r) => r.action)).toEqual([
        'price.create',
        'price.create',
        'price.create',
      ]);
    });

    it('anyone, guests too, reads the rows in force; Staff and the Admin read every row', async () => {
      const guest = await http().get('/price-list').expect(200);
      expect(guest.body.items).toHaveLength(2);
      expect(guest.body.items[0]).toEqual({
        id: expect.any(String),
        subject: 'Toán',
        gradeFrom: 6,
        gradeTo: 9,
        mode: expect.stringMatching(/OFFLINE|ONLINE/),
        feeType: 'PER_SESSION',
        amount: expect.any(Number),
        effectiveFrom: expect.any(String),
      });
      expect(guest.body.upcoming).toHaveLength(1);
      // No author, no timestamps: nothing about who keeps the list.
      expect(JSON.stringify(guest.body)).not.toMatch(/createdBy|updatedBy|createdAt/);
      expect((await http().get('/price-list?mode=ONLINE').expect(200)).body.items).toHaveLength(1);
      expect((await http().get('/price-list?grade=10').expect(200)).body.items).toHaveLength(0);

      // `all` is for the centre only; anyone else just gets the live list.
      const staff = await http().get('/price-list?all=true').set(as('STAFF')).expect(200);
      expect(staff.body.items.map((r: { state: string }) => r.state).sort()).toEqual([
        'CURRENT',
        'CURRENT',
        'UPCOMING',
      ]);
      const parent = await http().get('/price-list?all=true').set(as('PARENT')).expect(200);
      expect(parent.body.items).toHaveLength(2);
    });

    it('the Admin edits and removes a row; each one is a Change record and a new list', async () => {
      await http().patch(`/price-list/${current}`).set(as('STAFF')).send({ amount: 1 }).expect(403);
      const edited = await http()
        .patch(`/price-list/${current}`)
        .set(admin)
        .send({ amount: 260_000 })
        .expect(200);
      expect(edited.body.amount).toBe(260_000);
      await http().patch(`/price-list/${current}`).set(admin).send({ gradeFrom: 10 }).expect(409);
      await http().patch(`/price-list/${randomUUID()}`).set(admin).send({ amount: 1 }).expect(404);
      expect((await outbox())[0].find((p) => p.id === current)?.amount).toBe(260_000);
      await http().delete(`/price-list/${current}`).set(admin).expect(204);
      expect((await outbox())[0].some((p) => p.id === current)).toBe(false);
      await http().delete(`/price-list/${current}`).set(admin).expect(404);
    });
  });

  describe('the catalog for guests and the schedule match', () => {
    const subject = `Hóa ${randomUUID().slice(0, 6)}`;
    const made: { id: string; slots: [number, string, string][] }[] = [];
    const sessionChanged = async (data: EventData<'SessionChanged'>) => {
      const event = createEvent('SessionChanged', data, { correlationId: randomUUID() });
      const catalog = app.get(CatalogService);
      await app
        .get(PrismaService)
        .$transaction((tx) => catalog.onSessionChanged(event as never, tx as never));
    };

    beforeAll(async () => {
      // 25 Classes: every fifth meets Monday 18:00–19:30 and Wednesday 18:00–19:30 (2 slots),
      // the others meet only Saturday morning.
      for (let i = 0; i < 25; i++) {
        const { id } = (
          await http()
            .post('/classes')
            .set(creator(tutor).headers)
            .send({
              ...creator(tutor).body,
              name: `Hóa ${String(i).padStart(2, '0')}`,
              subject,
              type: 'GROUP',
              maxStudents: 4,
              feeType: 'PER_SESSION',
              feeAmount: 200_000,
              description: 'Ôn thi học kỳ',
            })
            .expect(201)
        ).body;
        const slots: [number, string, string][] =
          i % 5 === 3
            ? [
                [1, '18:00', '19:30'],
                [3, '18:00', '19:30'],
              ]
            : [[6, '08:00', '09:30']];
        for (const [weekday, start, end] of slots) {
          const startAt = nextVn(weekday, start);
          const minutes = (Number(end.slice(0, 2)) - Number(start.slice(0, 2))) * 60 + 30;
          await sessionChanged({
            sessionId: randomUUID(),
            classId: id,
            tutorId: tutor['x-user-id'],
            startAt: startAt.toISOString(),
            endAt: new Date(startAt.getTime() + minutes * 60_000).toISOString(),
            status: 'SCHEDULED',
            presentStudentIds: [],
          });
        }
        made.push({ id, slots });
      }
    });

    it('a guest sees the public fields only: no enrollments, no Students, no fee history', async () => {
      const student = randomUUID();
      await env.db.query(
        `INSERT INTO enrollments (id, class_id, student_id, student_name, status, updated_at)
         VALUES ($1, $2, $3, 'Phạm Bí Mật', 'ACTIVE', now())`,
        [randomUUID(), made[0].id, student],
      );
      const res = await http().get('/classes/catalog').query({ subject }).expect(200);
      expect(res.body.total).toBe(25);
      const text = JSON.stringify(res.body);
      expect(text).not.toContain('Phạm Bí Mật');
      expect(text).not.toContain(student);
      expect(text).not.toMatch(/chargeAbsent|enrollments|payer|studentName/);
      expect(Object.keys(res.body.items[0]).sort()).toEqual(
        [
          'available',
          'description',
          'feeAmount',
          'feeType',
          'gradeFrom',
          'gradeTo',
          'id',
          'maxStudents',
          'mode',
          'name',
          'nextSessionAt',
          'provinceCode',
          'seatsLeft',
          'slotMatch',
          'subject',
          'tutorId',
          'type',
          'wardCode',
          'weeklySlots',
        ].sort(),
      );
      // A guest may compare explicit slots, not a learning profile (that needs an account).
      await http().get('/classes/catalog').query({ subject, slotsOf: 'mine' }).expect(401);
    });

    it('says how each Class fits the free slots, and sort=match is right across pages', async () => {
      const free = '1@17:30-20:00,3@18:00-19:30,5@18:00-21:00';
      const page = async (p: number) =>
        (
          await http()
            .get('/classes/catalog')
            .query({ subject, slots: free, sort: 'match', page: p, pageSize: 4 })
            .expect(200)
        ).body;
      const first = await page(1);
      expect(first.total).toBe(25);
      const evening = made.filter((m) => m.slots.length === 2).map((m) => m.id);
      expect(first.items.map((i: { id: string }) => i.id)).toEqual(evening.slice(0, 4));
      const second = await page(2);
      expect(second.items[0].id).toBe(evening[4]);
      expect(second.items[0].slotMatch).toEqual({ matched: 2, total: 2 });
      expect(second.items[1].slotMatch).toEqual({ matched: 0, total: 1 });
      // Without sort=match the usual order stays, still with the match.
      const plain = (
        await http().get('/classes/catalog').query({ subject, slots: free }).expect(200)
      ).body;
      expect(plain.items[0]).toMatchObject({ id: made[0].id, slotMatch: { matched: 0, total: 1 } });
      expect(plain.items[3].slotMatch).toEqual({ matched: 2, total: 2 });
      // No slots asked: no match.
      const none = (await http().get('/classes/catalog').query({ subject }).expect(200)).body;
      expect(none.items[0].slotMatch).toBeNull();
      await http().get('/classes/catalog').query({ subject, sort: 'match' }).expect(400);
      await http().get('/classes/catalog').query({ subject, slots: '9@1-2' }).expect(400);
    });

    it("compares with a learning profile: the Student's own ('mine') or a child's", async () => {
      const me = as('STUDENT');
      const studentId = randomUUID();
      learnerSlots.set(`${me['x-user-id']}|mine`, {
        studentId,
        slots: [{ weekday: 6, start: '07:30', end: '10:00' }],
      });
      const mine = (
        await http()
          .get('/classes/catalog')
          .query({ subject, slotsOf: 'mine', sort: 'match', pageSize: 50 })
          .set(me)
          .expect(200)
      ).body;
      expect(mine.items[0].slotMatch).toEqual({ matched: 1, total: 1 });
      expect(mine.items[24].slotMatch).toEqual({ matched: 0, total: 2 });
      const parent = as('PARENT');
      learnerSlots.set(`${parent['x-user-id']}|${studentId}`, { studentId, slots: [] });
      const child = (
        await http()
          .get('/classes/catalog')
          .query({ subject, slotsOf: studentId })
          .set(parent)
          .expect(200)
      ).body;
      expect(child.items[0].slotMatch).toEqual({ matched: 0, total: 1 });
      // Someone else's child: student-service says 404, so does the catalog.
      await http()
        .get('/classes/catalog')
        .query({ subject, slotsOf: randomUUID() })
        .set(parent)
        .expect(404);
    });
  });
});
