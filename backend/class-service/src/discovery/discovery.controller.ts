import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { CurrentUser, Roles, ZodBody, type AuthUser } from '@tms/common';
import {
  DeclineProposal,
  DiscoveryService,
  FavouriteKindParam,
  ForStudent,
  LearningRequestQuery,
  NewProposal,
} from './discovery.service';

/** A Student's or Parent's favourite Classes and Tutors (docs/08 §4.1). */
@ApiTags('favourites')
@Roles('STUDENT', 'PARENT')
@Controller('favourites')
export class FavouritesController {
  constructor(private readonly discovery: DiscoveryService) {}

  @Get()
  list(@CurrentUser() actor: AuthUser) {
    return this.discovery.favourites(actor);
  }

  @Put(':kind/:id')
  add(
    @CurrentUser() actor: AuthUser,
    @Param('kind', new ZodBody(FavouriteKindParam)) kind: FavouriteKindParam,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.discovery.addFavourite(actor, kind, id);
  }

  @Delete(':kind/:id')
  remove(
    @CurrentUser() actor: AuthUser,
    @Param('kind', new ZodBody(FavouriteKindParam)) kind: FavouriteKindParam,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.discovery.removeFavourite(actor, kind, id);
  }
}

/** "Gửi đề xuất cho phụ huynh" (docs/08 §4.1). */
@ApiTags('proposals')
@Controller('proposals')
export class ProposalsController {
  constructor(private readonly discovery: DiscoveryService) {}

  @Roles('STUDENT')
  @Post()
  propose(@CurrentUser() actor: AuthUser, @Body(new ZodBody(NewProposal)) body: NewProposal) {
    return this.discovery.propose(actor, body);
  }

  @Roles('STUDENT', 'PARENT')
  @Get()
  list(
    @CurrentUser() actor: AuthUser,
    @Query(new ZodBody(ForStudent)) query: z.infer<typeof ForStudent>,
  ) {
    return this.discovery.proposals(actor, query.studentId);
  }

  @Roles('PARENT')
  @Post(':id/approve')
  @HttpCode(HttpStatus.OK)
  approve(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.discovery.approve(actor, id);
  }

  @Roles('PARENT')
  @Post(':id/decline')
  @HttpCode(HttpStatus.OK)
  decline(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBody(DeclineProposal)) body: DeclineProposal,
  ) {
    return this.discovery.decline(actor, id, body);
  }
}

/** LearningRequests (docs/08 §4.2): P3 makes them from approved proposals; P4 works them. */
@ApiTags('learning-requests')
@Roles('ADMIN', 'STAFF', 'STUDENT', 'PARENT')
@Controller('learning-requests')
export class LearningRequestsController {
  constructor(private readonly discovery: DiscoveryService) {}

  @Get()
  list(
    @CurrentUser() actor: AuthUser,
    @Query(new ZodBody(LearningRequestQuery)) query: z.infer<typeof LearningRequestQuery>,
  ) {
    return this.discovery.learningRequests(actor, query.studentId);
  }
}
