import {
  Body,
  Controller,
  Module,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { Public, ZodBody } from '@tms/common';
import { z } from 'zod';
import { FamilyCoreModule } from '../family/family.module';
import { ReviewsService } from '../family/reviews.service';
import { PrismaService } from '../prisma/prisma.service';
import { SchedulesModule } from '../schedules/schedules.module';
import { SchedulesService } from '../schedules/schedules.service';
import { view } from '../sessions/sessions.service';

const At = z.object({
  classId: z.uuid(),
  startsAt: z.iso.datetime(),
  minutes: z.number().int().min(15).max(300).default(90),
});
const Move = z.object({
  startsAt: z.iso.datetime(),
  minutes: z.number().int().min(15).max(300).default(90),
});
const Now = z.object({ now: z.iso.datetime() });

/** Vietnam local `YYYY-MM-DD` and `HH:MM` of an instant (UTC+7, no DST). */
const local = (d: Date) => new Date(d.getTime() + 7 * 3_600_000).toISOString();

/**
 * End-to-end test hook (#21): a Session at any instant, including one already under way
 * (the API only schedules the future). Publishes SessionScheduled like any other Session.
 * Mounted only when E2E_HOOKS=true; never routed by the gateway.
 */
@Public()
@Controller('internal/test')
class E2eHooksController {
  constructor(
    private readonly schedules: SchedulesService,
    private readonly prisma: PrismaService,
    private readonly reviews: ReviewsService,
  ) {}

  @Post('sessions')
  async session(@Body(new ZodBody(At)) body: z.infer<typeof At>) {
    const cls = await this.prisma.classView.findUnique({ where: { classId: body.classId } });
    if (!cls) throw new NotFoundException('class not synced yet');
    const startsAt = new Date(body.startsAt);
    const endsAt = new Date(startsAt.getTime() + body.minutes * 60_000);
    const [session] = await this.prisma.$transaction((tx) =>
      this.schedules.insertSessions(tx, { classId: cls.classId, tutorId: cls.tutorId }, [
        {
          date: local(startsAt).slice(0, 10),
          startTime: local(startsAt).slice(11, 16),
          endTime: local(endsAt).slice(11, 16),
          startsAt,
          endsAt,
        },
      ]),
    );
    return view(session);
  }

  /**
   * Moves a Session to another instant without any event, as if time had passed: a leave request
   * sent before the start, then the Session under way so the Tutor can record it (docs/08 §5.2).
   */
  @Post('sessions/:id/move')
  async move(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBody(Move)) body: z.infer<typeof Move>,
  ) {
    const startsAt = new Date(body.startsAt);
    const endsAt = new Date(startsAt.getTime() + body.minutes * 60_000);
    const moved = await this.prisma.session.update({
      where: { id },
      data: {
        date: new Date(`${local(startsAt).slice(0, 10)}T00:00:00Z`),
        startTime: local(startsAt).slice(11, 16),
        endTime: local(endsAt).slice(11, 16),
        startsAt,
        endsAt,
      },
    });
    return view(moved);
  }

  /** Runs the hourly auto-confirmation (C6) as if it were `now`. */
  @Post('confirmations/auto')
  async autoConfirm(@Body(new ZodBody(Now)) body: z.infer<typeof Now>) {
    return { confirmed: await this.reviews.autoConfirm(new Date(body.now)) };
  }
}

@Module({ imports: [SchedulesModule, FamilyCoreModule], controllers: [E2eHooksController] })
export class E2eHooksModule {}
