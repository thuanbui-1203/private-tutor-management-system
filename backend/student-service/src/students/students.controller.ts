import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { CurrentUser, Public, Roles, ZodBody, type AuthUser } from '@tms/common';
import { ParentsService } from './parents.service';
import {
  ContactsQuery,
  CreateStudent,
  ListStudents,
  NewParent,
  ParentLink,
  ParentReview,
  ParentVerificationQuery,
  SelfProfile,
  UpdateParent,
  UpdateStudent,
} from './schemas';
import { StudentsService } from './students.service';

@ApiTags('students')
@Controller('students')
export class StudentsController {
  constructor(private readonly students: StudentsService) {}

  @Roles('TUTOR', 'ADMIN', 'STAFF')
  @Get()
  list(
    @CurrentUser() actor: AuthUser,
    @Query(new ZodBody(ListStudents)) query: z.infer<typeof ListStudents>,
  ) {
    return this.students.list(actor, query);
  }

  /** "Xem thông tin" of a Student's or Parent's account (docs/11 §8). */
  @Roles('ADMIN', 'STAFF')
  @Get('accounts/:userId')
  account(@Param('userId', ParseUUIDPipe) userId: string) {
    return this.students.account(userId);
  }

  @Roles('TUTOR', 'ADMIN', 'STAFF')
  @Post()
  create(@CurrentUser() actor: AuthUser, @Body(new ZodBody(CreateStudent)) body: CreateStudent) {
    return this.students.create(actor, body);
  }

  /**
   * Who to call about each Student (docs/11 S1): their own phone, else the primary Parent's.
   * Centre only: Tutors never get the family's contact.
   */
  @Roles('ADMIN', 'STAFF')
  @Get('contacts')
  contacts(@Query(new ZodBody(ContactsQuery)) query: z.infer<typeof ContactsQuery>) {
    return this.students.contacts(query.ids);
  }

  /** The signed-in Student's own record (declared before ':id' so "me" is not read as an id). */
  @Roles('STUDENT')
  @Get('me')
  me(@CurrentUser() actor: AuthUser) {
    return this.students.me(actor);
  }

  /** A Student who signed up without name and date of birth finishes their profile (docs/08 §3.1). */
  @Roles('STUDENT')
  @Post('me')
  completeSelf(@CurrentUser() actor: AuthUser, @Body(new ZodBody(SelfProfile)) body: SelfProfile) {
    return this.students.completeSelf(actor, body);
  }

  /**
   * Admin, Staff and the Tutors who teach them see everything; Parents their children; a
   * Student themselves. Others 404.
   */
  @Get(':id')
  get(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.students.get(actor, id);
  }

  /** "Tôi tự thanh toán" (docs/hoc-sinh-phu-huynh.md Q2b): an adult with no Parent pays themselves. */
  @Roles('STUDENT')
  @Post('me/self-pay')
  @HttpCode(HttpStatus.OK)
  selfPay(@CurrentUser() actor: AuthUser) {
    return this.students.selfPay(actor);
  }

  /**
   * Who the family is and who pays is the centre's (docs/hoc-sinh-phu-huynh.md A1): a Tutor no
   * longer changes a Student's details or Parents, only Staff and Admins do.
   */
  @Roles('ADMIN', 'STAFF')
  @Patch(':id')
  update(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBody(UpdateStudent)) body: UpdateStudent,
  ) {
    return this.students.update(actor, id, body);
  }

  @Roles('ADMIN', 'STAFF')
  @Post(':id/parents')
  addParent(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBody(ParentLink)) link: ParentLink,
  ) {
    return this.students.addParent(actor, id, link);
  }

  @Roles('ADMIN', 'STAFF')
  @Delete(':id/parents/:parentId')
  removeParent(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('parentId', ParseUUIDPipe) parentId: string,
  ) {
    return this.students.removeParent(actor, id, parentId);
  }
}

@ApiTags('parents')
@Controller('parents')
export class ParentsController {
  constructor(private readonly parents: ParentsService) {}

  @Roles('PARENT')
  @Get('me/children')
  myChildren(@CurrentUser() actor: AuthUser) {
    return this.parents.myChildren(actor);
  }

  /** "Duyệt phụ huynh" (docs/hoc-sinh-phu-huynh.md Q1a): Parents who signed up on their own. */
  @Roles('ADMIN', 'STAFF')
  @Get('verifications')
  verifications(
    @Query(new ZodBody(ParentVerificationQuery)) query: z.infer<typeof ParentVerificationQuery>,
  ) {
    return this.parents.verifications(query);
  }

  @Roles('ADMIN', 'STAFF')
  @Post(':id/review')
  @HttpCode(HttpStatus.OK)
  review(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBody(ParentReview)) body: ParentReview,
  ) {
    return this.parents.review(actor, id, body);
  }

  @Roles('ADMIN', 'STAFF')
  @Post()
  create(
    @CurrentUser() actor: AuthUser,
    @Body(new ZodBody(NewParent)) body: z.infer<typeof NewParent>,
  ) {
    return this.parents.create(actor, body);
  }

  @Roles('ADMIN', 'STAFF')
  @Patch(':id')
  update(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBody(UpdateParent)) body: z.infer<typeof UpdateParent>,
  ) {
    return this.parents.update(actor, id, body);
  }
}

/** Service-to-service; the gateway never routes /internal/**. */
@ApiTags('internal')
@Public()
@Controller('internal/students')
export class InternalStudentsController {
  constructor(private readonly students: StudentsService) {}

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.students.internal(id);
  }

  /** InternalStudentAccessResponse: the caller's relation to the Student, or null. */
  @Get(':id/access')
  access(@Param('id', ParseUUIDPipe) id: string, @Query('userId', ParseUUIDPipe) userId: string) {
    return this.students.access(id, userId);
  }
}

/** Service-to-service; the gateway never routes /internal/**. */
@ApiTags('internal')
@Public()
@Controller('internal/tutors')
export class InternalTutorPayersController {
  constructor(private readonly students: StudentsService) {}

  /** InternalTutorPayersResponse: who pays for this Tutor's Students. */
  @Get(':id/payers')
  payers(@Param('id', ParseUUIDPipe) id: string) {
    return this.students.payersOf(id);
  }
}
