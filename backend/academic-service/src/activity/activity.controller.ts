import {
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
import { CurrentUser, Roles, ZodBody, type AuthUser } from '@tms/common';
import type { z } from 'zod';
import {
  ActivityService,
  BadgeQuery,
  ClassFilter,
  StudentParam,
  TimelineQuery,
} from './activity.service';
import { CalendarQuery, GradesQuery, ViewsService } from './views.service';

const EVERYONE = ['ADMIN', 'STAFF', 'TUTOR', 'PARENT', 'STUDENT'] as const;

/**
 * The redesign's read models (docs/10): the Student's activity timeline with read / unread, the
 * in-app badge, the calendar, the grades page and the Tutor's home. Who sees a Student follows
 * BR-AC-03 (the family, the Student's Tutors for their Classes, the centre; anyone else 404).
 */
@ApiTags('academic')
@Roles(...EVERYONE)
@Controller('academic')
export class ActivityController {
  constructor(
    private readonly activity: ActivityService,
    private readonly views: ViewsService,
  ) {}

  @Get('students/:id/activity')
  timeline(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query(new ZodBody(TimelineQuery)) q: TimelineQuery,
  ) {
    return this.activity.timeline(actor, id, q);
  }

  @Get('students/:id/activity/unread-count')
  unread(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query(new ZodBody(ClassFilter)) q: z.infer<typeof ClassFilter>,
  ) {
    return this.activity.unread(actor, id, q.classId);
  }

  @Post('students/:id/activity/read-all')
  @HttpCode(HttpStatus.OK)
  readAll(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query(new ZodBody(ClassFilter)) q: z.infer<typeof ClassFilter>,
  ) {
    return this.activity.markAllRead(actor, id, q.classId);
  }

  @Post('activity/:id/read')
  @HttpCode(HttpStatus.OK)
  read(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query(new ZodBody(StudentParam)) q: z.infer<typeof StudentParam>,
  ) {
    return this.activity.markRead(actor, id, q.studentId);
  }

  /**
   * The in-app badge (docs/10): a family account names its Students (`studentIds`) and gets the
   * unread activity of each; a Tutor gets work to grade, leave requests and open disputes.
   */
  @Get('notifications/badge')
  badge(
    @CurrentUser() actor: AuthUser,
    @Query(new ZodBody(BadgeQuery)) q: z.infer<typeof BadgeQuery>,
  ) {
    if (actor.role === 'TUTOR' || (actor.role === 'ADMIN' && !q.studentIds)) {
      return this.views.tutorBadge(actor);
    }
    return this.activity.familyBadge(actor, q.studentIds ?? []);
  }

  @Get('calendar')
  calendar(@CurrentUser() actor: AuthUser, @Query(new ZodBody(CalendarQuery)) q: CalendarQuery) {
    return this.views.calendar(actor, q);
  }

  @Get('students/:id/grades')
  studentGrades(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query(new ZodBody(GradesQuery)) q: z.infer<typeof GradesQuery>,
  ) {
    return this.views.studentGrades(actor, id, q.classId);
  }

  @Get('classes/:id/grades')
  classGrades(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.views.classGrades(actor, id);
  }

  @Roles('TUTOR', 'ADMIN')
  @Get('tutor/home')
  tutorHome(@CurrentUser() actor: AuthUser) {
    return this.views.tutorHome(actor);
  }
}
