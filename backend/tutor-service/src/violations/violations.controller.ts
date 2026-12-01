import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles, ZodBody, type AuthUser } from '@tms/common';
import {
  DecisionInput,
  DismissalInput,
  ExplainInput,
  RecordInput,
  ViolationQuery,
  ViolationsService,
} from './violations.service';

/** "Vi phạm của tôi" (docs/11 §5): the Tutor's own violations and their explanation. */
@ApiTags('tutors')
@Roles('TUTOR')
@Controller('tutors/me/violations')
export class MyViolationsController {
  constructor(private readonly violations: ViolationsService) {}

  @Get()
  mine(@CurrentUser() actor: AuthUser) {
    return this.violations.mine(actor);
  }

  @Post(':id/explanation')
  @HttpCode(200)
  explain(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBody(ExplainInput)) body: ExplainInput,
  ) {
    return this.violations.explain(actor, id, body);
  }
}

/** "Quản lý vi phạm" (docs/11 §5): Staff and the Admin list and record; only the Admin decides. */
@ApiTags('tutors')
@Roles('ADMIN', 'STAFF')
@Controller('tutors')
export class ViolationsController {
  constructor(private readonly violations: ViolationsService) {}

  @Get('violations')
  list(@Query(new ZodBody(ViolationQuery)) q: ViolationQuery) {
    return this.violations.list(q);
  }

  @Post('violations/:id/decision')
  @HttpCode(200)
  @Roles('ADMIN')
  decide(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBody(DecisionInput)) body: DecisionInput,
  ) {
    return this.violations.decide(actor, id, body);
  }

  @Post('violations/:id/dismissal')
  @HttpCode(200)
  @Roles('ADMIN')
  dismissal(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBody(DismissalInput)) body: DismissalInput,
  ) {
    return this.violations.dismissal(actor, id, body);
  }

  @Post(':id/violations')
  recordByHand(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBody(RecordInput)) body: RecordInput,
  ) {
    return this.violations.recordByHand(actor, id, body);
  }
}
