import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { CurrentUser, Public, Roles, type AuthUser, ZodBody } from '@tms/common';
import { isProvinceCode, Role, VnPhone } from '@tms/contracts';
import { FirebaseAuthService } from '../firebase/firebase-auth.service';
import { UsersService, type UserView } from './users.service';

/**
 * PATCH /users/{id}: at least one of role, status. PENDING is set only by invitations, and
 * ADMIN is never granted here: it comes only from ADMIN_EMAILS (ADR-0004).
 */
const UserChangeBody = z
  .object({
    role: Role.exclude(['ADMIN']).optional(),
    status: z.enum(['ACTIVE', 'DISABLED']).optional(),
  })
  .refine((c) => c.role !== undefined || c.status !== undefined, {
    message: 'give a role and / or a status',
  });

/**
 * POST /auth/register. ADMIN is never chosen: it comes from ADMIN_EMAILS. STAFF is never
 * chosen either: only an Admin grants it, through PATCH /users/{id} (docs/08 C2).
 */
const RegisterBody = z
  .object({
    role: Role.extract(['TUTOR', 'PARENT', 'STUDENT']),
    /**
     * A Student may give their name and date of birth (docs/08 §3.1): student-service then
     * creates their centre Student record from UserRegistered. Left out, they finish it later
     * (POST /students/me) or join the profile a Parent made for them with a family link code.
     */
    profile: z
      .object({
        fullName: z.string().trim().min(1).max(100),
        dob: z.iso.date().refine(plausibleBirthDate, { message: 'not a plausible date of birth' }),
      })
      .optional(),
  })
  .refine((b) => !b.profile || b.role === 'STUDENT', {
    message: 'only a Student gives a profile at sign-up',
    path: ['profile'],
  });

/** Between 3 and 100 years ago: a typo such as 2100 or 1900 is refused at the door. */
function plausibleBirthDate(dob: string): boolean {
  const year = Number(dob.slice(0, 4));
  const now = new Date().getUTCFullYear();
  return year <= now - 3 && year >= now - 100;
}

const UserQuery = z.object({
  role: Role.optional(),
  status: z.enum(['PENDING', 'ACTIVE', 'DISABLED']).optional(),
  /** Name, e-mail, phone or province (docs/11 S1). */
  q: z.string().trim().max(100).optional(),
  /** Comma-separated ids (at most 200), only these users (e.g. the rows of the Tutor review list). */
  ids: z
    .string()
    .optional()
    .transform((v) => (v ? v.split(',').filter(Boolean) : undefined))
    .pipe(z.array(z.string().uuid()).max(200).optional()),
});

/** PATCH /users/me: a Staff member's or Admin's contact card; every field optional (docs/11 S1). */
const ContactBody = z
  .object({
    fullName: z.string().trim().min(1).max(100).nullable(),
    phone: VnPhone.nullable(),
    provinceCode: z
      .number()
      .int()
      .refine(isProvinceCode, { message: 'unknown province' })
      .nullable(),
  })
  .partial()
  .refine((c) => Object.keys(c).length > 0, { message: 'nothing to update' });

@ApiTags('users')
@Controller()
export class UsersController {
  constructor(
    private readonly users: UsersService,
    private readonly firebase: FirebaseAuthService,
  ) {}

  /**
   * POST /auth/register: the gateway lets this through with a valid ID token but no
   * role yet (#8), so Identity verifies the token itself rather than relying on X-User-*.
   */
  @Public()
  @ApiBearerAuth()
  @Post('auth/register')
  @HttpCode(HttpStatus.CREATED)
  async register(
    @Body(new ZodBody(RegisterBody)) body: z.infer<typeof RegisterBody>,
    @Headers('authorization') authorization?: string,
  ): Promise<UserView> {
    return this.users.register(
      await this.firebase.fromHeader(authorization),
      body.role,
      body.profile,
    );
  }

  /** Service-to-service (student-service): a user's e-mail. Blocked at the gateway. */
  @Public()
  @Get('internal/users/:id')
  internal(@Param('id', ParseUUIDPipe) id: string) {
    return this.users.internal(id);
  }

  @Get('users/me')
  me(@CurrentUser() user: AuthUser): Promise<UserView> {
    return this.users.findById(user.id);
  }

  /**
   * Staff and Admins keep their contact card here. A Tutor's comes from their profile
   * (PUT /tutors/me) and a Parent's or Student's from student-service, so they get 403.
   */
  @Roles('ADMIN', 'STAFF')
  @Patch('users/me')
  updateMe(
    @CurrentUser() user: AuthUser,
    @Body(new ZodBody(ContactBody)) body: z.infer<typeof ContactBody>,
  ): Promise<UserView> {
    return this.users.updateContact(user, body);
  }

  /** Admin and Staff: users by role / status (e.g. the Tutors list), newest first. */
  @Roles('ADMIN', 'STAFF')
  @Get('users')
  list(@Query(new ZodBody(UserQuery)) query: z.infer<typeof UserQuery>): Promise<UserView[]> {
    return this.users.list(query);
  }

  @Roles('ADMIN', 'STAFF')
  @Get('users/:id')
  findOne(@Param('id', ParseUUIDPipe) id: string): Promise<UserView> {
    return this.users.findById(id);
  }

  /**
   * Change role and / or disable / re-enable (BR-CL-08). Revokes the user's sessions. Admin
   * only: granting or revoking STAFF and disabling users are not Staff work (docs/08 C2).
   */
  @Roles('ADMIN')
  @Patch('users/:id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBody(UserChangeBody)) change: z.infer<typeof UserChangeBody>,
    @CurrentUser() actor: AuthUser,
  ): Promise<UserView> {
    return this.users.update(actor, id, change);
  }
}
