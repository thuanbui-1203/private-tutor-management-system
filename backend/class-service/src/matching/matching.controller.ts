import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Res,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import type { z } from 'zod';
import { CurrentUser, Roles, ZodBody, type AuthUser } from '@tms/common';
import {
  Assessment,
  ChooseMatch,
  EnrollInto,
  Feedback,
  MatchingService,
  NewLearningRequest,
  ProposeTutors,
  Reason,
  RequestQuery,
  SetPayRate,
} from './matching.service';

/** LearningRequests, matching and trials (docs/08 §4.2, C3). */
@ApiTags('learning-requests')
@Controller('learning-requests')
export class LearningRequestsController {
  constructor(private readonly matching: MatchingService) {}

  @Roles('ADMIN', 'STAFF', 'STUDENT', 'PARENT')
  @Post()
  create(
    @CurrentUser() actor: AuthUser,
    @Body(new ZodBody(NewLearningRequest)) body: NewLearningRequest,
  ) {
    return this.matching.create(actor, body);
  }

  /** Admin / Staff all, the family their Student's (`studentId`), a Tutor those they were proposed for. */
  @Roles('ADMIN', 'STAFF', 'STUDENT', 'PARENT', 'TUTOR')
  @Get()
  list(@CurrentUser() actor: AuthUser, @Query(new ZodBody(RequestQuery)) query: RequestQuery) {
    return this.matching.list(actor, query);
  }

  /** The centre's console (docs/08 P7): counts per open step, oldest waiting, trials scheduled. */
  @Roles('ADMIN', 'STAFF')
  @Get('dashboard')
  dashboard() {
    return this.matching.dashboard();
  }

  @Roles('ADMIN', 'STAFF', 'STUDENT', 'PARENT', 'TUTOR')
  @Get(':id')
  get(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.matching.get(actor, id);
  }

  @Roles('ADMIN', 'STAFF')
  @Post(':id/take')
  @HttpCode(HttpStatus.OK)
  take(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.matching.take(actor, id);
  }

  @Roles('ADMIN', 'STAFF')
  @Post(':id/matches')
  @HttpCode(HttpStatus.OK)
  propose(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBody(ProposeTutors)) body: ProposeTutors,
  ) {
    return this.matching.propose(actor, id, body);
  }

  /** The pay of a proposal before its trial: Admin only (P0, Staff never touch payroll). */
  @Roles('ADMIN')
  @Put(':id/matches/:matchId/pay-rate')
  setPayRate(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('matchId', ParseUUIDPipe) matchId: string,
    @Body(new ZodBody(SetPayRate)) body: z.infer<typeof SetPayRate>,
  ) {
    return this.matching.setPayRate(actor, id, matchId, body.payRate);
  }

  /** The primary Parent or the Student from 18; Staff when the family tells them. */
  @Roles('ADMIN', 'STAFF', 'STUDENT', 'PARENT')
  @Post(':id/choose')
  @HttpCode(HttpStatus.OK)
  choose(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBody(ChooseMatch)) body: z.infer<typeof ChooseMatch>,
  ) {
    return this.matching.choose(actor, id, body.matchId);
  }

  @Roles('ADMIN', 'STAFF')
  @Post(':id/trial')
  @HttpCode(HttpStatus.OK)
  trial(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.matching.scheduleTrial(actor, id);
  }

  @Roles('TUTOR')
  @Post(':id/assessment')
  @HttpCode(HttpStatus.OK)
  assess(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBody(Assessment)) body: Assessment,
  ) {
    return this.matching.assess(actor, id, body);
  }

  @Roles('STUDENT', 'PARENT')
  @Post(':id/feedback')
  @HttpCode(HttpStatus.OK)
  feedback(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBody(Feedback)) body: Feedback,
  ) {
    return this.matching.feedback(actor, id, body);
  }

  @Roles('ADMIN', 'STAFF')
  @Post(':id/switch-tutor')
  @HttpCode(HttpStatus.OK)
  switchTutor(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBody(Reason)) body: z.infer<typeof Reason>,
  ) {
    return this.matching.switchTutor(actor, id, body.reason);
  }

  /** 201 with the request and the Enrollment (202 when the Enrollment is PENDING). */
  @Roles('ADMIN', 'STAFF')
  @Post(':id/enroll')
  async enroll(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBody(EnrollInto)) body: z.infer<typeof EnrollInto>,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { httpStatus, request, enrollment } = await this.matching.enroll(actor, id, body.classId);
    res.status(httpStatus);
    return { request, enrollment };
  }

  @Roles('ADMIN', 'STAFF', 'STUDENT', 'PARENT')
  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBody(Reason)) body: z.infer<typeof Reason>,
  ) {
    return this.matching.cancel(actor, id, body.reason);
  }
}
