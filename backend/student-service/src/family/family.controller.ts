import { Body, Controller, Get, HttpCode, HttpStatus, Post, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { CurrentUser, Roles, ZodBody, type AuthUser } from '@tms/common';
import { Id } from '@tms/contracts';
import { ParentProfile, SelfProfile } from '../students/schemas';
import { FamilyService } from './family.service';

const CreateCode = z.object({
  studentId: Id,
  /** Also send the code by e-mail (to the child, or to the guardian). */
  email: z
    .email()
    .transform((e) => e.toLowerCase())
    .optional(),
  /**
   * Defaults by role: a Parent invites their child, a Student a guardian. The primary Parent may
   * ask for STUDENT_INVITES_GUARDIAN to invite a second Parent (docs/hoc-sinh-phu-huynh.md Q4).
   */
  direction: z.enum(['PARENT_INVITES_CHILD', 'STUDENT_INVITES_GUARDIAN']).optional(),
});
const EnterCode = z.object({
  code: z.string().regex(/^\d{6}$/, 'a family link code has 6 digits'),
  /** From the e-mailed link: wrong codes then count against that code, which locks at 5. */
  linkId: Id.optional(),
});

/** Family link codes in both directions (docs/08 §3.1). */
@ApiTags('family')
@Controller('family/codes')
export class FamilyController {
  constructor(private readonly family: FamilyService) {}

  @Roles('PARENT', 'STUDENT')
  @Post()
  create(
    @CurrentUser() actor: AuthUser,
    @Body(new ZodBody(CreateCode)) body: z.infer<typeof CreateCode>,
  ) {
    return this.family.createCode(actor, body);
  }

  @Roles('PARENT', 'STUDENT')
  @Post('inspect')
  @HttpCode(HttpStatus.OK)
  inspect(
    @CurrentUser() actor: AuthUser,
    @Body(new ZodBody(EnterCode)) body: z.infer<typeof EnterCode>,
  ) {
    return this.family.inspect(actor, body);
  }

  @Roles('PARENT', 'STUDENT')
  @Post('accept')
  @HttpCode(HttpStatus.OK)
  accept(
    @CurrentUser() actor: AuthUser,
    @Body(new ZodBody(EnterCode)) body: z.infer<typeof EnterCode>,
  ) {
    return this.family.accept(actor, body);
  }
}

/** The signed-in Parent's own record and the children they add (docs/08 §3.1). */
@ApiTags('parents')
@Controller('parents/me')
export class ParentSelfController {
  constructor(private readonly family: FamilyService) {}

  @Roles('PARENT')
  @Get()
  profile(@CurrentUser() actor: AuthUser) {
    return this.family.parentProfile(actor);
  }

  @Roles('PARENT')
  @Put()
  save(@CurrentUser() actor: AuthUser, @Body(new ZodBody(ParentProfile)) body: ParentProfile) {
    return this.family.saveParentProfile(actor, body);
  }

  @Roles('PARENT')
  @Post('children')
  addChild(@CurrentUser() actor: AuthUser, @Body(new ZodBody(SelfProfile)) body: SelfProfile) {
    return this.family.addChild(actor, body);
  }
}
