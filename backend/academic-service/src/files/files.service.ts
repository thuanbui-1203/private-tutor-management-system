import {
  Inject,
  Injectable,
  UnprocessableEntityException,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import {
  DOCX,
  FILE_STORAGES,
  FileStore,
  GIF,
  JPEG,
  M4A,
  MP3,
  OGG,
  PDF,
  PNG,
  PPTX,
  quotaFromEnv,
  WAV,
  WEBP,
  XLSX,
  type FileRecords,
  type FileStorage,
} from '@tms/files';
import type { FilePurpose, Prisma, StoredFile } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';

/**
 * This service's share of the free Realtime Database (docs/07 §5): with tutor-service's 200 MB,
 * the two stay under 700 MB. FILE_QUOTA_BYTES overrides it.
 */
const QUOTA_BYTES = 500 * 1024 * 1024;
/** A file uploaded but never attached is removed after a day. */
const UNATTACHED_MS = 24 * 3_600_000;
/** docs/08 §5.1: a submission, an assignment or a correction carries at most 5 files. */
export const MAX_FILES = 5;

/** What a file is attached to. */
export interface Attachment {
  purpose: FilePurpose;
  classId: string;
  parentId: string;
  studentId?: string;
}

/**
 * Files of materials, assignments, submissions and corrections (docs/08 §5.1): pictures, PDF,
 * Office documents and audio, 5 MB each, content in the shared FileStorage (@tms/files). A file
 * is uploaded first (POST /academic/files), then attached by id to what it belongs to.
 */
@Injectable()
export class FilesService
  extends FileStore<StoredFile>
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  constructor(
    private readonly prisma: PrismaService,
    @Inject(FILE_STORAGES) storages: FileStorage[],
  ) {
    const records: FileRecords<StoredFile> = {
      create: (data) => prisma.storedFile.create({ data: { ...data, chunks: 0 } }),
      markReady: (id, chunks) =>
        prisma.storedFile.update({ where: { id }, data: { chunks, status: 'READY' } }),
      find: (id) => prisma.storedFile.findUnique({ where: { id } }),
      delete: async (id) => void (await prisma.storedFile.delete({ where: { id } })),
      totalBytes: async () =>
        (await prisma.storedFile.aggregate({ _sum: { size: true } }))._sum.size ?? 0,
      staleUploads: (before) =>
        prisma.storedFile.findMany({ where: { status: 'UPLOADING', createdAt: { lt: before } } }),
    };
    super(records, storages, {
      accept: [PDF, PNG, JPEG, GIF, WEBP, MP3, WAV, OGG, M4A, DOCX, XLSX, PPTX],
      acceptMessage:
        'accepted files: pictures (JPG, PNG, GIF, WEBP), PDF, Word, Excel, PowerPoint or audio (MP3, M4A, WAV, OGG)',
      quotaBytes: quotaFromEnv(QUOTA_BYTES),
    });
  }

  /**
   * Attaches the viewer's own uploaded files, in the same transaction as what they belong to.
   * 422 when a file is not theirs, not ready, or already attached elsewhere.
   */
  async attach(
    tx: Prisma.TransactionClient,
    ownerId: string,
    fileIds: string[],
    to: Attachment,
  ): Promise<void> {
    const ids = [...new Set(fileIds)];
    if (ids.length === 0) return;
    if (ids.length > MAX_FILES) {
      throw new UnprocessableEntityException(`at most ${MAX_FILES} files`);
    }
    const done = await tx.storedFile.updateMany({
      where: { id: { in: ids }, ownerId, status: 'READY', purpose: null },
      data: {
        purpose: to.purpose,
        classId: to.classId,
        parentId: to.parentId,
        studentId: to.studentId ?? null,
        attachedAt: new Date(),
      },
    });
    if (done.count !== ids.length) {
      throw new UnprocessableEntityException({
        message: 'a file is unknown, not yours, or already attached',
        code: 'FILE_NOT_ATTACHABLE',
      });
    }
  }

  /** The files attached to these parents, by parent. */
  async attachedTo(
    parentIds: string[],
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<Map<string, FileView[]>> {
    const rows = parentIds.length
      ? await db.storedFile.findMany({
          where: { parentId: { in: parentIds }, status: 'READY' },
          orderBy: { createdAt: 'asc' },
        })
      : [];
    const out = new Map<string, FileView[]>();
    for (const r of rows) {
      const key = `${r.purpose}:${r.parentId}`;
      out.set(key, [...(out.get(key) ?? []), fileView(r)]);
    }
    return out;
  }

  /** Detached and uploaded files nobody attached within a day, and interrupted uploads. */
  async cleanUpAll(now = new Date()): Promise<number> {
    const orphans = await this.prisma.storedFile.findMany({
      where: { purpose: null, createdAt: { lt: new Date(now.getTime() - UNATTACHED_MS) } },
      select: { id: true },
    });
    for (const f of orphans) await this.remove(f.id);
    return orphans.length + (await this.cleanUp(now));
  }

  onApplicationBootstrap(): void {
    if (process.env.NODE_ENV !== 'test') void this.checkQuota().catch(() => undefined);
    this.startHourlyJob(() => this.cleanUpAll());
  }

  onApplicationShutdown(): void {
    this.stop();
  }
}

export interface FileView {
  id: string;
  name: string;
  mime: string;
  size: number;
}

export const fileView = (f: StoredFile): FileView => ({
  id: f.id,
  name: f.name,
  mime: f.mime,
  size: f.size,
});
