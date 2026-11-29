import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import {
  FILE_STORAGES,
  FileStore,
  JPEG,
  PDF,
  PNG,
  quotaFromEnv,
  type FileRecords,
  type FileStorage,
} from '@tms/files';
import type { StoredFile } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';

/**
 * This service's share of the free Realtime Database (docs/07 §5): with academic-service's
 * 500 MB, the two stay under 700 MB. Credentials are small; FILE_QUOTA_BYTES overrides it.
 */
const QUOTA_BYTES = 200 * 1024 * 1024;

/** Credentials' files (`stored_files`), content in the shared FileStorage (@tms/files). */
@Injectable()
export class FilesService
  extends FileStore<StoredFile>
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  constructor(prisma: PrismaService, @Inject(FILE_STORAGES) storages: FileStorage[]) {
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
      // Degrees and cards: documents and scans only.
      accept: [PDF, PNG, JPEG],
      acceptMessage: 'only PDF, PNG or JPEG files are accepted',
      quotaBytes: quotaFromEnv(QUOTA_BYTES),
    });
  }

  onApplicationBootstrap(): void {
    // The default share fell from 700 MB to 200 MB with academic-service: say so loudly if the
    // credentials already held are above it (docs/06 §5.8).
    if (process.env.NODE_ENV !== 'test') void this.checkQuota().catch(() => undefined);
    this.startHourlyJob();
  }

  onApplicationShutdown(): void {
    this.stop();
  }
}
