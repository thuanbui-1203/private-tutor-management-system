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
import { CurrentUser, Roles, ZodBody, type AuthUser } from '@tms/common';
import {
  ConfirmationQuery,
  ConfirmationsService,
  ConfirmInput,
  DisputeInput,
  ModerationInput,
  RatingQuery,
  ResolveInput,
} from './confirmations.service';
import { LeaveDecision, LeaveInput, LeaveQuery, LeaveService } from './leave.service';

/** Leave requests (docs/08 §5.2, C4, C5). */
@ApiTags('leave-requests')
@Controller('leave-requests')
export class LeaveController {
  constructor(private readonly leave: LeaveService) {}

  /** Before the start; a minor's own request waits for the primary Parent (PENDING_PARENT). */
  @Post()
  @Roles('PARENT', 'STUDENT', 'STAFF', 'ADMIN')
  submit(@CurrentUser() actor: AuthUser, @Body(new ZodBody(LeaveInput)) body: LeaveInput) {
    return this.leave.submit(actor, body);
  }

  @Get()
  @Roles('PARENT', 'STUDENT', 'STAFF', 'ADMIN')
  list(@CurrentUser() actor: AuthUser, @Query(new ZodBody(LeaveQuery)) q: LeaveQuery) {
    return this.leave.list(actor, q);
  }

  /** The primary Parent confirms their child's request (before the start). */
  @Post(':id/approve')
  @Roles('PARENT')
  @HttpCode(HttpStatus.OK)
  approve(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBody(LeaveDecision)) body: LeaveDecision,
  ) {
    return this.leave.approve(actor, id, body);
  }

  @Post(':id/reject')
  @Roles('PARENT')
  @HttpCode(HttpStatus.OK)
  reject(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBody(LeaveDecision)) body: LeaveDecision,
  ) {
    return this.leave.reject(actor, id, body);
  }

  @Post(':id/cancel')
  @Roles('PARENT', 'STUDENT', 'STAFF', 'ADMIN')
  @HttpCode(HttpStatus.OK)
  cancel(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.leave.cancel(actor, id);
  }
}

/** Confirming a taught Session or disputing it within 48 hours (docs/08 §5.2, C6). */
@ApiTags('session-confirmations')
@Controller('session-confirmations')
export class ConfirmationsController {
  constructor(private readonly confirmations: ConfirmationsService) {}

  /** Families pass `studentId`; Staff and Admin may pass `status=DISPUTED` (the dispute queue). */
  @Get()
  @Roles('PARENT', 'STUDENT', 'STAFF', 'ADMIN')
  list(
    @CurrentUser() actor: AuthUser,
    @Query(new ZodBody(ConfirmationQuery)) q: ConfirmationQuery,
  ) {
    return this.confirmations.list(actor, q);
  }

  /** The Student from 18, or the primary Parent; may carry a rating of the Tutor. */
  @Post(':id/confirm')
  @Roles('PARENT', 'STUDENT')
  @HttpCode(HttpStatus.OK)
  confirm(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBody(ConfirmInput)) body: ConfirmInput,
  ) {
    return this.confirmations.confirm(actor, id, body);
  }

  @Post(':id/dispute')
  @Roles('PARENT', 'STUDENT')
  @HttpCode(HttpStatus.OK)
  dispute(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBody(DisputeInput)) body: DisputeInput,
  ) {
    return this.confirmations.dispute(actor, id, body);
  }

  /** Staff resolve a dispute: UPHOLD (optionally correcting the Attendance) or DISMISS. */
  @Post(':id/resolve')
  @Roles('STAFF', 'ADMIN')
  @HttpCode(HttpStatus.OK)
  resolve(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBody(ResolveInput)) body: ResolveInput,
  ) {
    return this.confirmations.resolve(actor, id, body);
  }
}

/** Ratings of Tutors waiting for Staff before they are public (BR-TU-05). */
@ApiTags('tutor-ratings')
@Controller('tutor-ratings')
export class RatingsController {
  constructor(private readonly confirmations: ConfirmationsService) {}

  @Get()
  @Roles('STAFF', 'ADMIN')
  list(@Query(new ZodBody(RatingQuery)) q: RatingQuery) {
    return this.confirmations.ratings(q);
  }

  @Post(':id/approve')
  @Roles('STAFF', 'ADMIN')
  @HttpCode(HttpStatus.OK)
  approve(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBody(ModerationInput)) body: ModerationInput,
  ) {
    return this.confirmations.approveRating(actor, id, body);
  }

  @Post(':id/reject')
  @Roles('STAFF', 'ADMIN')
  @HttpCode(HttpStatus.OK)
  reject(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBody(ModerationInput)) body: ModerationInput,
  ) {
    return this.confirmations.rejectRating(actor, id, body);
  }
}
