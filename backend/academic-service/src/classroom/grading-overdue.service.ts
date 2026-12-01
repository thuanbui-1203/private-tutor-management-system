import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { enqueueEvent, type SqlExecutor } from '@tms/common';
import { GRADING_DUE_DAYS } from '@tms/contracts';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';

const DAY = 86_400_000;
/** Homework due longer ago than this is never flagged (the first run after a deploy, replays). */
const LOOKBACK_DAYS = 7;
const exec = (tx: Prisma.TransactionClient) => tx as unknown as SqlExecutor;

/**
 * Hourly (docs/11 §5, S4): homework with submissions still not graded GRADING_DUE_DAYS after its
 * due date publishes HomeworkGradingOverdue once, for the Tutor who teaches the Class now;
 * tutor-service records it as the light violation HOMEWORK_UNGRADED.
 */
@Injectable()
export class GradingOverdueService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(GradingOverdueService.name);
  private timer?: NodeJS.Timeout;

  constructor(private readonly prisma: PrismaService) {}

  onApplicationBootstrap(): void {
    if (process.env.NODE_ENV === 'test') return;
    const run = () =>
      void this.detect()
        .then((n) => n && this.logger.log(`${n} homework(s) ungraded past the deadline`))
        .catch((err) => this.logger.error(`grading overdue failed: ${err.message}`));
    this.timer = setInterval(run, 60 * 60 * 1000);
    run();
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }

  async detect(now = new Date()): Promise<number> {
    const due = new Date(now.getTime() - GRADING_DUE_DAYS * DAY);
    const candidates = await this.prisma.assignment.findMany({
      where: {
        gradingOverdueAt: null,
        dueAt: { lt: due, gt: new Date(due.getTime() - LOOKBACK_DAYS * DAY) },
        submissions: { some: { status: { in: ['SUBMITTED', 'LATE'] } } },
      },
      select: { id: true },
    });
    let n = 0;
    for (const { id } of candidates) {
      await this.prisma.$transaction(async (tx) => {
        const { count } = await tx.assignment.updateMany({
          where: { id, gradingOverdueAt: null },
          data: { gradingOverdueAt: now },
        });
        if (count === 0) return;
        const a = await tx.assignment.findUniqueOrThrow({
          where: { id },
          include: {
            _count: {
              select: { submissions: { where: { status: { in: ['SUBMITTED', 'LATE'] } } } },
            },
          },
        });
        const cls = await tx.academicClass.findUnique({ where: { classId: a.classId } });
        if (!cls) return;
        await enqueueEvent(exec(tx), 'HomeworkGradingOverdue', {
          homeworkId: a.id,
          classId: a.classId,
          tutorId: cls.tutorId,
          title: a.title,
          dueAt: a.dueAt.toISOString(),
          ungraded: a._count.submissions,
        });
        n++;
      });
    }
    return n;
  }
}
