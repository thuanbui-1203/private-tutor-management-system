import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentUser, Public, ZodBody, type AuthUser } from '@tms/common';
import { Role } from '@tms/contracts';
import { z } from 'zod';
import { LearningProfileBody, PlacementSurveyBody } from './learner.schemas';
import { LearnerService } from './learner.service';

/** The learner profile and placement surveys of a Student (docs/08 §3.2). */
@ApiTags('students')
@Controller('students/:id')
export class LearnerController {
  constructor(private readonly learner: LearnerService) {}

  @Get('learning-profile')
  profile(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.learner.profile(actor, id);
  }

  @Put('learning-profile')
  saveProfile(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBody(LearningProfileBody)) body: LearningProfileBody,
  ) {
    return this.learner.saveProfile(actor, id, body);
  }

  @Get('placement-surveys')
  surveys(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.learner.surveys(actor, id);
  }

  @Post('placement-surveys')
  addSurvey(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBody(PlacementSurveyBody)) body: PlacementSurveyBody,
  ) {
    return this.learner.addSurvey(actor, id, body);
  }
}

const SlotsQuery = z.object({
  userId: z.uuid(),
  role: Role,
  studentId: z.uuid().optional(),
});

/** Service-to-service; the gateway never routes /internal/**. */
@ApiTags('internal')
@Public()
@Controller('internal/learners')
export class InternalLearnerController {
  constructor(private readonly learner: LearnerService) {}

  /** InternalLearnerSlotsResponse: free weekly slots for the schedule match (docs/10). */
  @Get('free-slots')
  freeSlots(@Query(new ZodBody(SlotsQuery)) q: z.infer<typeof SlotsQuery>) {
    return this.learner.freeSlotsFor({ id: q.userId, role: q.role }, q.studentId);
  }
}
