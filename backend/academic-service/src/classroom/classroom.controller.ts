import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentUser, recordChange, Roles, ZodBody, type AuthUser } from '@tms/common';
import { download } from '@tms/files';
import { AccessService, memberUntil } from '../access/access.service';
import { FilesService, fileView } from '../files/files.service';
import { PrismaService } from '../prisma/prisma.service';
import { AssignmentsService } from './assignments.service';
import { ClassroomService } from './classroom.service';
import { ProgressService } from './progress.service';
import {
  AssignmentInput,
  FileUpload,
  GradeInput,
  MaterialInput,
  MeetingInput,
  NoteInput,
  ProgressQuery,
  StudentQuery,
  SubmissionInput,
} from './schemas';

const EVERYONE = ['ADMIN', 'STAFF', 'TUTOR', 'PARENT', 'STUDENT'] as const;

/**
 * The online classroom (docs/08 §5.1). Who sees what is decided per Class (BR-AC-03): its Tutor,
 * Staff and Admins see the whole Class; a Student or a Parent passes `studentId` and sees only
 * that Student's part; anyone else gets 404.
 */
@ApiTags('academic')
@Roles(...EVERYONE)
@Controller('academic')
export class ClassroomController {
  constructor(
    private readonly classroom: ClassroomService,
    private readonly assignments: AssignmentsService,
    private readonly progress: ProgressService,
  ) {}

  @Get('classes/:id')
  overview(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query(new ZodBody(StudentQuery)) q: StudentQuery,
  ) {
    return this.classroom.overview(actor, id, q.studentId);
  }

  @Roles('TUTOR', 'ADMIN')
  @Put('classes/:id/meeting')
  meeting(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBody(MeetingInput)) body: MeetingInput,
  ) {
    return this.classroom.setMeeting(actor, id, body);
  }

  @Get('classes/:id/sessions')
  sessions(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query(new ZodBody(StudentQuery)) q: StudentQuery,
  ) {
    return this.classroom.sessions(actor, id, q.studentId);
  }

  @Roles('TUTOR', 'ADMIN')
  @Put('sessions/:id/note')
  note(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBody(NoteInput)) body: NoteInput,
  ) {
    return this.classroom.saveNote(actor, id, body);
  }

  @Get('classes/:id/materials')
  materials(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query(new ZodBody(StudentQuery)) q: StudentQuery,
  ) {
    return this.classroom.materials(actor, id, q.studentId);
  }

  @Roles('TUTOR', 'ADMIN')
  @Post('classes/:id/materials')
  addMaterial(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBody(MaterialInput)) body: MaterialInput,
  ) {
    return this.classroom.addMaterial(actor, id, body);
  }

  @Roles('TUTOR', 'ADMIN')
  @Delete('materials/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeMaterial(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.classroom.removeMaterial(actor, id);
  }

  @Get('classes/:id/assignments')
  listAssignments(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query(new ZodBody(StudentQuery)) q: StudentQuery,
  ) {
    return this.assignments.list(actor, id, q.studentId);
  }

  @Roles('TUTOR', 'ADMIN')
  @Post('classes/:id/assignments')
  createAssignment(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBody(AssignmentInput)) body: AssignmentInput,
  ) {
    return this.assignments.create(actor, id, body);
  }

  @Get('assignments/:id')
  assignment(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query(new ZodBody(StudentQuery)) q: StudentQuery,
  ) {
    return this.assignments.get(actor, id, q.studentId);
  }

  @Roles('TUTOR', 'ADMIN')
  @Delete('assignments/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeAssignment(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.assignments.remove(actor, id);
  }

  @Roles('STUDENT', 'PARENT')
  @Put('assignments/:id/submission')
  submit(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBody(SubmissionInput)) body: SubmissionInput,
  ) {
    return this.assignments.submit(actor, id, body);
  }

  @Roles('TUTOR', 'ADMIN')
  @Post('submissions/:id/grade')
  @HttpCode(HttpStatus.OK)
  grade(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBody(GradeInput)) body: GradeInput,
  ) {
    return this.assignments.grade(actor, id, body);
  }

  @Get('students/:id/todo')
  todo(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.assignments.todo(actor, id);
  }

  /** Progress, and the monthly report for Students and Parents (`month=YYYY-MM`). */
  @Get('students/:id/progress')
  report(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query(new ZodBody(ProgressQuery)) q: ProgressQuery,
  ) {
    return this.progress.report(actor, id, q);
  }
}

/**
 * Files: uploaded one per request (5 MB each), then attached by id to a material, an
 * assignment, a submission or a correction. Downloaded by whoever may see what it is attached to.
 */
@ApiTags('academic')
@Roles(...EVERYONE)
@Controller('academic/files')
export class FilesController {
  constructor(
    private readonly files: FilesService,
    private readonly access: AccessService,
    private readonly prisma: PrismaService,
  ) {}

  @Post()
  async upload(@CurrentUser() actor: AuthUser, @Body(new ZodBody(FileUpload)) body: FileUpload) {
    const file = await this.files.upload(actor.id, body);
    await this.prisma.$transaction((tx) =>
      recordChange(tx as never, {
        action: 'file.upload',
        entityType: 'StoredFile',
        entityId: file.id,
        after: { name: file.name, mime: file.mime, size: file.size, sha256: file.sha256 },
      }),
    );
    return fileView(file);
  }

  @Get(':id')
  async get(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query(new ZodBody(StudentQuery)) q: StudentQuery,
  ) {
    const file = await this.prisma.storedFile.findUnique({ where: { id } });
    const missing = () => new NotFoundException('file not found');
    if (!file || file.status !== 'READY') throw missing();
    if (file.ownerId !== actor.id) {
      if (!file.purpose || !file.classId) throw missing();
      const a = await this.access.toClass(actor, file.classId, q.studentId);
      const personal = file.purpose === 'SUBMISSION' || file.purpose === 'FEEDBACK';
      if (a.view === 'student' && personal && file.studentId !== a.studentId) throw missing();
      // A Student who left gets no material or assignment posted after they left (BR-AC-03).
      const until = a.view === 'student' ? memberUntil(a.member) : null;
      if (until && !personal && file.parentId) {
        const parent =
          file.purpose === 'MATERIAL'
            ? await this.prisma.material.findUnique({ where: { id: file.parentId } })
            : await this.prisma.assignment.findUnique({ where: { id: file.parentId } });
        if (!parent || parent.createdAt >= until) throw missing();
      }
    }
    const { data } = await this.files.content(id);
    return download(file, data);
  }
}
