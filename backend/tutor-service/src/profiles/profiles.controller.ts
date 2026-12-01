import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles, ZodBody, type AuthUser } from '@tms/common';
import { download } from '@tms/files';
import type { z } from 'zod';
import { centreAddress, ProfilesService, view } from './profiles.service';
import {
  CredentialInput,
  CvInput,
  InviteInput,
  ListQuery,
  ProfileInput,
  RankUpInput,
  ResultInput,
  ReviewInput,
} from './schemas';

/** The Tutor's own profile (docs/07 §2). An Admin who teaches has one too (BR-AU-01). */
@ApiTags('tutors')
@Roles('TUTOR', 'ADMIN')
@Controller('tutors/me')
export class MyProfileController {
  constructor(private readonly profiles: ProfilesService) {}

  @Get()
  async mine(@CurrentUser() actor: AuthUser) {
    return view(await this.profiles.mine(actor), false);
  }

  @Put()
  async save(@CurrentUser() actor: AuthUser, @Body(new ZodBody(ProfileInput)) body: ProfileInput) {
    return view(await this.profiles.save(actor, body), false);
  }

  @Post('credentials')
  async addCredential(
    @CurrentUser() actor: AuthUser,
    @Body(new ZodBody(CredentialInput)) body: CredentialInput,
  ) {
    return view(await this.profiles.addCredential(actor, body), false);
  }

  @Delete('credentials/:id')
  async removeCredential(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return view(await this.profiles.removeCredential(actor, id), false);
  }

  @Get('credentials/:id/file')
  async file(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    const { file, data } = await this.profiles.credentialFile(actor, actor.id, id);
    return download(file, data);
  }

  @Post('submit')
  @HttpCode(200)
  async submit(@CurrentUser() actor: AuthUser) {
    return view(await this.profiles.submit(actor), false);
  }
}

/** Admins and Staff review Tutors (docs/08 C2). */
@ApiTags('tutors')
@Roles('ADMIN', 'STAFF')
@Controller('tutors')
export class ReviewController {
  constructor(private readonly profiles: ProfilesService) {}

  @Get()
  list(@Query(new ZodBody(ListQuery)) q: z.infer<typeof ListQuery>) {
    return this.profiles.list(q);
  }

  /** The centre's console (docs/08 P7): profiles waiting for a review. */
  @Get('dashboard')
  dashboard() {
    return this.profiles.dashboard();
  }

  /** What the invitation form starts from (docs/11 §4): the centre's address. */
  @Get('recruitment/defaults')
  @Roles('ADMIN')
  recruitmentDefaults() {
    return { centreAddress: centreAddress() };
  }

  @Get(':id')
  async get(@Param('id', ParseUUIDPipe) id: string) {
    return view(await this.profiles.get(id), true);
  }

  @Get(':id/credentials/:cid/file')
  async file(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('cid', ParseUUIDPipe) cid: string,
  ) {
    const { file, data } = await this.profiles.credentialFile(actor, id, cid);
    return download(file, data);
  }

  @Post(':id/review')
  @HttpCode(200)
  async review(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBody(ReviewInput)) body: ReviewInput,
  ) {
    return view(await this.profiles.review(actor, id, body), true);
  }

  /** "Lên rank" by hand (docs/11 §1): ADMIN only, one rank at a time. */
  @Post(':id/rank-up')
  @HttpCode(200)
  @Roles('ADMIN')
  async rankUp(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBody(RankUpInput)) body: RankUpInput,
  ) {
    return view(await this.profiles.rankUp(actor, id, body.reason), true);
  }

  // Recruitment (docs/11 §4): the Admin's steps before hiring with VERIFY.

  @Post(':id/recruitment/cv')
  @HttpCode(200)
  @Roles('ADMIN')
  async passCv(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBody(CvInput)) body: z.infer<typeof CvInput>,
  ) {
    return view(await this.profiles.passCv(actor, id, body.note), true);
  }

  @Post(':id/recruitment/invite')
  @HttpCode(200)
  @Roles('ADMIN')
  async invite(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBody(InviteInput)) body: InviteInput,
  ) {
    return view(await this.profiles.invite(actor, id, body), true);
  }

  @Post(':id/recruitment/results')
  @HttpCode(200)
  @Roles('ADMIN')
  async recordResult(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBody(ResultInput)) body: ResultInput,
  ) {
    return view(await this.profiles.recordResult(actor, id, body), true);
  }
}
