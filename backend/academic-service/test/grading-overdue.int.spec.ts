/**
 * Homework ungraded 7 days after its due date (docs/11 §5, S4): HomeworkGradingOverdue once per
 * homework, for the Class's current Tutor; graded or recent homework is left alone.
 *   docker compose up -d postgres && pnpm --filter @tms/academic-service test:int
 */
import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import { GradingOverdueService } from '../src/classroom/grading-overdue.service';
import { PrismaModule } from '../src/prisma/prisma.module';
import { createTestDb, type TestDb } from './support';

const DAY = 86_400_000;

describe('academic-service: homework grading overdue (docs/11 §5)', () => {
  let env: TestDb;
  let job: GradingOverdueService;
  let close: () => Promise<void>;

  beforeAll(async () => {
    env = await createTestDb('academic_overdue_it');
    const module = await Test.createTestingModule({
      imports: [PrismaModule],
      providers: [GradingOverdueService],
    }).compile();
    await module.init();
    job = module.get(GradingOverdueService);
    close = () => module.close();
  });

  afterAll(async () => {
    await close?.();
    await env?.close();
  });

  async function homework(classId: string, dueAt: Date, statuses: string[]) {
    const id = randomUUID();
    await env.db.query(
      `INSERT INTO assignments (id, class_id, title, instructions, due_at, created_by, updated_at)
       VALUES ($1, $2, 'Bài tập phân số', 'Làm bài 1-5', $3, $4, now())`,
      [id, classId, dueAt, randomUUID()],
    );
    for (const status of statuses) {
      await env.db.query(
        `INSERT INTO submissions (id, assignment_id, student_id, status, on_time, submitted_at,
           submitted_by, updated_at)
         VALUES ($1, $2, $3, $4, true, $5, $3, now())`,
        [randomUUID(), id, randomUUID(), status, dueAt],
      );
    }
    return id;
  }

  it('publishes once for ungraded work past 7 days, to the current Tutor', async () => {
    const classId = randomUUID();
    const tutorId = randomUUID();
    await env.db.query(
      `INSERT INTO academic_classes (class_id, tutor_id, changed_at) VALUES ($1, $2, now())`,
      [classId, tutorId],
    );
    const overdue = await homework(classId, new Date(Date.now() - 8 * DAY), [
      'SUBMITTED',
      'LATE',
      'GRADED',
    ]);
    await homework(classId, new Date(Date.now() - 8 * DAY), ['GRADED']);
    await homework(classId, new Date(Date.now() - 6 * DAY), ['SUBMITTED']);
    await homework(classId, new Date(Date.now() - 20 * DAY), ['SUBMITTED']);

    expect(await job.detect()).toBe(1);
    expect(await job.detect()).toBe(0);
    const { rows } = await env.db.query(
      `SELECT payload->'data' AS d FROM outbox_events WHERE event_type = 'HomeworkGradingOverdue'`,
    );
    expect(rows.map((r) => r.d)).toEqual([
      expect.objectContaining({ homeworkId: overdue, tutorId, classId, ungraded: 2 }),
    ]);
  });
});
