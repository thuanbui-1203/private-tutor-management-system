import {
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { enqueueEvent, recordChange, type AuthUser, type SqlExecutor } from '@tms/common';
import { recordActivity, removeActivity } from '../activity/projection';
import type { Prisma } from '../generated/prisma/client';
import { AccessService, memberFrom, memberUntil, type ClassAccess } from '../access/access.service';
import { FilesService, type FileView } from '../files/files.service';
import { PrismaService } from '../prisma/prisma.service';
import type { MaterialInput, MeetingInput, NoteInput } from './schemas';

/** The join button opens 15 minutes before the start (BR-AC-02). */
export const JOIN_OPENS_MS = 15 * 60_000;

const exec = (tx: Prisma.TransactionClient) => tx as unknown as SqlExecutor;

/** Only the Class's Tutor (and an Admin, who may teach) writes in it (BR-AC-03). */
export function mustTeach(
  access: ClassAccess,
): asserts access is Extract<ClassAccess, { view: 'class' }> {
  if (access.view !== 'class' || !access.canTeach) {
    throw new ForbiddenException("only the Class's Tutor or an Admin may do this");
  }
}

/** A closed Class is read-only. */
export function mustBeOpen(access: ClassAccess) {
  if (!access.cls.open) {
    throw new UnprocessableEntityException({
      message: 'the class is closed',
      code: 'CLASS_CLOSED',
    });
  }
}

/** Session notes, the meeting link and materials (docs/08 §5.1). */
@Injectable()
export class ClassroomService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly files: FilesService,
  ) {}

  /** The Class as the viewer sees it: the whole Roster only for the Class view. */
  async overview(actor: AuthUser, classId: string, studentId?: string) {
    const a = await this.access.toClass(actor, classId, studentId);
    const members =
      a.view === 'class'
        ? await this.prisma.classMember.findMany({
            where: { classId },
            orderBy: { studentName: 'asc' },
          })
        : [a.member];
    return {
      classId,
      tutorId: a.cls.tutorId,
      kind: a.cls.kind,
      open: a.cls.open,
      view: a.view,
      canTeach: a.view === 'class' && a.canTeach,
      // A family gets the link only per Session, from 15 minutes before it (BR-AC-02).
      meetingUrl: a.view === 'class' ? a.cls.meetingUrl : null,
      hasMeeting: !!a.cls.meetingUrl,
      members: members.map((m) => ({
        studentId: m.studentId,
        studentName: m.studentName,
        joinedAt: m.joinedAt.toISOString().slice(0, 10),
        leftAt: m.leftAt?.toISOString().slice(0, 10) ?? null,
      })),
    };
  }

  async setMeeting(actor: AuthUser, classId: string, input: MeetingInput) {
    const a = await this.access.toClass(actor, classId);
    mustTeach(a);
    return this.prisma.$transaction(async (tx) => {
      const after = await tx.academicClass.update({
        where: { classId },
        data: { meetingUrl: input.meetingUrl },
      });
      await recordChange(exec(tx), {
        action: 'class.meeting',
        entityType: 'AcademicClass',
        entityId: classId,
        before: { meetingUrl: a.cls.meetingUrl },
        after: { meetingUrl: after.meetingUrl },
      });
      return { classId, meetingUrl: after.meetingUrl };
    });
  }

  /**
   * Every Session of the Class with its note. A family sees only the Sessions while the Student
   * was in the Class, and the meeting link only from 15 minutes before the start to the end, never
   * after the Student left (BR-AC-02, BR-AC-03).
   */
  async sessions(actor: AuthUser, classId: string, studentId?: string, now = new Date()) {
    const a = await this.access.toClass(actor, classId, studentId);
    const until = a.view === 'student' ? memberUntil(a.member) : null;
    const sessions = await this.prisma.classSession.findMany({
      where: {
        classId,
        ...(a.view === 'student' && {
          startsAt: { gte: memberFrom(a.member), ...(until && { lt: until }) },
        }),
      },
      orderBy: { startsAt: 'asc' },
    });
    const notes = new Map(
      (
        await this.prisma.sessionNote.findMany({
          where: { sessionId: { in: sessions.map((s) => s.sessionId) } },
        })
      ).map((n) => [n.sessionId, n]),
    );
    return sessions.map((s) => {
      const note = notes.get(s.sessionId);
      const link = note?.meetingUrl ?? a.cls.meetingUrl;
      const opensAt = new Date(s.startsAt.getTime() - JOIN_OPENS_MS);
      const live =
        now >= opensAt &&
        now <= s.endsAt &&
        s.status !== 'CANCELLED' &&
        (a.view === 'class' || !a.member.leftAt);
      return {
        sessionId: s.sessionId,
        startsAt: s.startsAt.toISOString(),
        endsAt: s.endsAt.toISOString(),
        status: s.status,
        joinOpensAt: opensAt.toISOString(),
        meetingUrl: a.view === 'class' || live ? link : null,
        hasMeeting: !!link,
        note: note
          ? {
              topic: note.topic,
              summary: note.summary,
              homework: note.homework,
              meetingUrl: a.view === 'class' ? note.meetingUrl : undefined,
              updatedAt: note.updatedAt.toISOString(),
            }
          : null,
      };
    });
  }

  /** PUT /academic/sessions/{id}/note: the Tutor writes or rewrites the Session's note. */
  async saveNote(actor: AuthUser, sessionId: string, input: NoteInput) {
    const session = await this.prisma.classSession.findUnique({ where: { sessionId } });
    if (!session) throw new NotFoundException('session not found');
    const a = await this.access.toClass(actor, session.classId);
    mustTeach(a);
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.sessionNote.findUnique({ where: { sessionId } });
      const after = await tx.sessionNote.upsert({
        where: { sessionId },
        create: { sessionId, classId: session.classId, authorId: actor.id, ...input },
        update: { authorId: actor.id, ...input },
      });
      // The summary after the Session opens the family's confirmation window (docs/08 §5.2);
      // schedule-service keeps only the first one.
      if (!before?.summary && after.summary) {
        await enqueueEvent(exec(tx), 'SessionNotesRecorded', {
          sessionId,
          classId: session.classId,
        });
      }
      // The timeline (docs/10): the Session's notes, once they have a summary.
      if (after.summary) {
        await recordActivity(exec(tx), {
          key: `note:${sessionId}`,
          classId: session.classId,
          studentId: null,
          kind: 'SESSION_NOTE',
          refId: sessionId,
          occurredAt: before?.summary ? before.updatedAt : after.updatedAt,
          data: { sessionId, topic: after.topic, startsAt: session.startsAt.toISOString() },
        });
      }
      await recordChange(exec(tx), {
        action: before ? 'session-note.update' : 'session-note.create',
        entityType: 'SessionNote',
        entityId: sessionId,
        before,
        after,
      });
      return after;
    });
  }

  /** A Student who left sees only the materials posted while they were in the Class. */
  async materials(actor: AuthUser, classId: string, studentId?: string) {
    const a = await this.access.toClass(actor, classId, studentId);
    const until = a.view === 'student' ? memberUntil(a.member) : null;
    const rows = await this.prisma.material.findMany({
      where: { classId, ...(until && { createdAt: { lt: until } }) },
      orderBy: { createdAt: 'desc' },
    });
    const files = await this.files.attachedTo(rows.map((m) => m.id));
    return rows.map((m) => materialView(m, files.get(`MATERIAL:${m.id}`)?.[0] ?? null));
  }

  async addMaterial(actor: AuthUser, classId: string, input: MaterialInput) {
    const a = await this.access.toClass(actor, classId);
    mustTeach(a);
    mustBeOpen(a);
    await this.sessionOf(classId, input.sessionId);
    return this.prisma.$transaction(async (tx) => {
      const m = await tx.material.create({
        data: {
          classId,
          sessionId: input.sessionId ?? null,
          title: input.title,
          kind: input.kind,
          url: input.url ?? null,
          note: input.note,
          createdBy: actor.id,
        },
      });
      if (input.fileId) {
        await this.files.attach(tx, actor.id, [input.fileId], {
          purpose: 'MATERIAL',
          classId,
          parentId: m.id,
        });
      }
      await recordActivity(exec(tx), {
        key: `material:${m.id}`,
        classId,
        studentId: null,
        kind: 'MATERIAL',
        refId: m.id,
        occurredAt: m.createdAt,
        data: { materialId: m.id, title: m.title, materialKind: m.kind, sessionId: m.sessionId },
      });
      await recordChange(exec(tx), {
        action: 'material.create',
        entityType: 'Material',
        entityId: m.id,
        after: { ...m, fileId: input.fileId ?? null },
      });
      const file = input.fileId
        ? await tx.storedFile.findUnique({ where: { id: input.fileId } })
        : null;
      return materialView(
        m,
        file && { id: file.id, name: file.name, mime: file.mime, size: file.size },
      );
    });
  }

  async removeMaterial(actor: AuthUser, id: string) {
    const m = await this.prisma.material.findUnique({ where: { id } });
    if (!m) throw new NotFoundException('material not found');
    mustTeach(await this.access.toClass(actor, m.classId));
    const fileIds = await this.prisma.$transaction(async (tx) => {
      const files = await tx.storedFile.findMany({
        where: { purpose: 'MATERIAL', parentId: id },
        select: { id: true },
      });
      // Detached now, removed with their content below (or by the hourly clean-up).
      await tx.storedFile.updateMany({
        where: { purpose: 'MATERIAL', parentId: id },
        data: { purpose: null, parentId: null, classId: null },
      });
      await tx.material.delete({ where: { id } });
      await removeActivity(exec(tx), id);
      await recordChange(exec(tx), {
        action: 'material.delete',
        entityType: 'Material',
        entityId: id,
        before: m,
      });
      return files.map((f) => f.id);
    });
    for (const f of fileIds) await this.files.remove(f);
  }

  /** 422 when `sessionId` is not a Session of this Class. */
  async sessionOf(classId: string, sessionId?: string) {
    if (!sessionId) return;
    const s = await this.prisma.classSession.findUnique({ where: { sessionId } });
    if (!s || s.classId !== classId) {
      throw new UnprocessableEntityException('the session is not one of this class');
    }
  }
}

const materialView = (
  m: {
    id: string;
    classId: string;
    sessionId: string | null;
    title: string;
    kind: string;
    url: string | null;
    note: string | null;
    createdAt: Date;
  },
  file: FileView | null,
) => ({
  id: m.id,
  classId: m.classId,
  sessionId: m.sessionId,
  title: m.title,
  kind: m.kind,
  url: m.url,
  note: m.note,
  file,
  createdAt: m.createdAt.toISOString(),
});
