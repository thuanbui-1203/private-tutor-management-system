import {
  Body,
  Controller,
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
import { z } from 'zod';
import {
  CurrentUser,
  GuestAllowed,
  LearnerSlotsClient,
  Public,
  resolveSlots,
  Roles,
  ZodBody,
  type AuthUser,
} from '@tms/common';
import { CatalogQuery, CatalogService } from './catalog.service';
import { ClassesService, CreateClass, UpdateClass } from './classes.service';

const ListQuery = z.object({ status: z.enum(['OPEN', 'CLOSED']).optional() });

@ApiTags('classes')
@Roles('TUTOR', 'ADMIN', 'STAFF')
@Controller('classes')
export class ClassesController {
  private readonly learners = new LearnerSlotsClient();

  constructor(
    private readonly classes: ClassesService,
    private readonly catalogue: CatalogService,
  ) {}

  /**
   * The catalog of open Classes (docs/08 §4.1), for anyone, guests included (docs/10: public
   * fields only, the gateway rate-limits guests). With the Student's free slots (`slots`, or
   * `slotsOf` = `mine` / a Student's id) each Class says how its weekly slots fit ("Khớp x/y"),
   * and `sort=match` puts the best fit first. Declared before ':id' so "catalog" is no id.
   */
  @GuestAllowed()
  @Roles('ADMIN', 'STAFF', 'TUTOR', 'PARENT', 'STUDENT')
  @Get('catalog')
  async catalog(
    @CurrentUser() actor: AuthUser | undefined,
    @Query(new ZodBody(CatalogQuery)) query: CatalogQuery,
  ) {
    const slots = await resolveSlots(this.learners, actor, query);
    return this.catalogue.catalog(query, slots);
  }

  @Get()
  list(
    @CurrentUser() actor: AuthUser,
    @Query(new ZodBody(ListQuery)) query: z.infer<typeof ListQuery>,
  ) {
    return this.classes.list(actor, query.status);
  }

  @Post()
  create(@CurrentUser() actor: AuthUser, @Body(new ZodBody(CreateClass)) body: CreateClass) {
    return this.classes.create(actor, body);
  }

  @Get(':id')
  get(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.classes.owned(actor, id);
  }

  @Patch(':id')
  update(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBody(UpdateClass)) body: UpdateClass,
  ) {
    return this.classes.update(actor, id, body);
  }

  @Post(':id/close')
  @HttpCode(HttpStatus.OK)
  close(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.classes.close(actor, id);
  }

  @Get(':id/students')
  students(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.classes.students(actor, id);
  }
}

/** Service-to-service; the gateway never routes /internal/**. */
@ApiTags('internal')
@Public()
@Controller('internal')
export class InternalClassesController {
  constructor(private readonly classes: ClassesService) {}

  @Get('tutors/:id/open-classes')
  openClasses(@Param('id', ParseUUIDPipe) tutorId: string) {
    return this.classes.openClasses(tutorId);
  }

  /** InternalClassRosterResponse: the Class and who joined it, for academic-service. */
  @Get('classes/:id/roster')
  roster(@Param('id', ParseUUIDPipe) classId: string) {
    return this.classes.rosterOf(classId);
  }

  /** InternalStudentClassesResponse: every Class this Student joined, for academic-service. */
  @Get('students/:id/classes')
  classesOf(@Param('id', ParseUUIDPipe) studentId: string) {
    return this.classes.classesOf(studentId);
  }

  /** InternalStudentTutorsResponse: who teaches this Student right now (docs/08 P1). */
  @Get('students/:id/tutors')
  currentTutors(@Param('id', ParseUUIDPipe) studentId: string) {
    return this.classes.currentTutorsOf(studentId);
  }
}
