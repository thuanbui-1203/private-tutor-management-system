import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentUser, Public, Roles, ZodBody, type AuthUser } from '@tms/common';
import type { InternalClassSessionsResponse } from '@tms/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { dateOnly } from '../schedules/calendar';
import {
  CancelInput,
  RescheduleInput,
  SessionInput,
  SessionQuery,
  SessionsService,
} from './sessions.service';

@ApiTags('sessions')
@Controller('sessions')
export class SessionsController {
  constructor(private readonly sessions: SessionsService) {}

  /** Calendar view; Parents / Students pass `studentId`. */
  @Get()
  @Roles('TUTOR', 'ADMIN', 'STAFF', 'PARENT', 'STUDENT')
  list(@CurrentUser() actor: AuthUser, @Query(new ZodBody(SessionQuery)) query: SessionQuery) {
    return this.sessions.list(actor, query);
  }

  /** The centre's console (docs/08 P7): open disputes, ratings to moderate, upcoming trials. */
  @Get('dashboard')
  @Roles('ADMIN', 'STAFF')
  dashboard() {
    return this.sessions.dashboard();
  }

  /** One-off Session or Makeup session (`makeupOf`); 409 on overlap (BR-SC-01). */
  @Post()
  @Roles('TUTOR', 'ADMIN', 'STAFF')
  create(@CurrentUser() actor: AuthUser, @Body(new ZodBody(SessionInput)) body: SessionInput) {
    return this.sessions.create(actor, body);
  }

  /** "Vào lớp" (docs/11 §4.2): only the Session's own Tutor (an Admin who teaches included). */
  @Post(':id/join')
  @Roles('TUTOR', 'ADMIN')
  @HttpCode(HttpStatus.OK)
  join(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.sessions.join(actor, id);
  }

  @Post(':id/start')
  @Roles('TUTOR', 'ADMIN', 'STAFF')
  @HttpCode(HttpStatus.OK)
  start(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.sessions.start(actor, id);
  }

  /** "Kết thúc" (docs/11 §4.2): records endedAt; the Session still completes with Attendance. */
  @Post(':id/end')
  @Roles('TUTOR', 'ADMIN', 'STAFF')
  @HttpCode(HttpStatus.OK)
  end(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.sessions.end(actor, id);
  }

  @Post(':id/cancel')
  @Roles('TUTOR', 'ADMIN', 'STAFF')
  @HttpCode(HttpStatus.OK)
  cancel(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBody(CancelInput)) body: CancelInput,
  ) {
    return this.sessions.cancel(actor, id, body);
  }

  /** Publishes one SessionRescheduled (not a cancel + schedule pair). */
  @Post(':id/reschedule')
  @Roles('TUTOR', 'ADMIN', 'STAFF')
  @HttpCode(HttpStatus.OK)
  reschedule(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBody(RescheduleInput)) body: RescheduleInput,
  ) {
    return this.sessions.reschedule(actor, id, body);
  }
}

/** Service-to-service; the gateway never routes /internal/**. */
@ApiTags('internal')
@Public()
@Controller('internal/classes')
export class InternalSessionsController {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * InternalClassSessionsResponse: every Session of a Class and its Attendance, for
   * academic-service's first copy of a Class made before it existed (docs/08 §5.1).
   */
  @Get(':id/sessions')
  async ofClass(
    @Param('id', ParseUUIDPipe) classId: string,
  ): Promise<InternalClassSessionsResponse> {
    const sessions = await this.prisma.session.findMany({
      where: { classId },
      include: { attendances: true },
      orderBy: { startsAt: 'asc' },
    });
    return {
      classId,
      sessions: sessions.map((s) => ({
        sessionId: s.id,
        startAt: s.startsAt.toISOString(),
        endAt: s.endsAt.toISOString(),
        status: s.status,
      })),
      attendance: sessions.flatMap((s) =>
        s.attendances.map((a) => ({
          sessionId: s.id,
          studentId: a.studentId,
          status: a.status,
          date: dateOnly(s.date),
        })),
      ),
    };
  }
}
