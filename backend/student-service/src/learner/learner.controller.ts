import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentUser, ZodBody, type AuthUser } from '@tms/common';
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
