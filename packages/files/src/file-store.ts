import {
  HttpException,
  HttpStatus,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  StreamableFile,
  UnprocessableEntityException,
} from '@nestjs/common';
import { KEY_VERSION, sha256, sniff, type FileStorage } from './storage';

/** docs/07 §5: 5 MB per file. */
export const MAX_FILE_BYTES = 5 * 1024 * 1024;
const STALE_UPLOAD_MS = 60 * 60_000;

/** A file's metadata row, as each service stores it in its own database. */
export interface StoredFileRecord {
  id: string;
  ownerId: string;
  name: string;
  mime: string;
  size: number;
  sha256: string;
  location: string;
  chunks: number;
  keyVersion: string;
  status: 'UPLOADING' | 'READY';
  createdAt: Date;
}

export type NewFileRecord = Pick<
  StoredFileRecord,
  'ownerId' | 'name' | 'mime' | 'size' | 'sha256' | 'location' | 'keyVersion'
>;

/**
 * The metadata table of one service. The service owns the table (and any columns it adds, such
 * as what a file is attached to); the store only needs these operations.
 */
export interface FileRecords<R extends StoredFileRecord> {
  /** Inserts an UPLOADING row with no parts yet. */
  create(data: NewFileRecord): Promise<R>;
  markReady(id: string, chunks: number): Promise<R>;
  find(id: string): Promise<R | null>;
  delete(id: string): Promise<void>;
  /** Bytes of every file this service holds, for the quota. */
  totalBytes(): Promise<number>;
  /** UPLOADING rows created before `before`: uploads that never finished. */
  staleUploads(before: Date): Promise<R[]>;
}

export interface FileRules {
  /** Accepted kinds, by `sniff`; anything else is refused with `acceptMessage`. */
  accept: readonly string[];
  acceptMessage: string;
  /** Default MAX_FILE_BYTES. */
  maxBytes?: number;
  /** This service's share of the storage (507 beyond it). */
  quotaBytes: () => number;
}

export interface Upload {
  name: string;
  contentBase64: string;
}

/**
 * File metadata in the service's PostgreSQL, content in the FileStorage of its `location`
 * (docs/07 §5). A file is written as UPLOADING, its content stored, then marked READY; a crash in
 * between leaves an UPLOADING row that the hourly clean-up removes with whatever content it had.
 */
export class FileStore<R extends StoredFileRecord> {
  private readonly logger = new Logger(FileStore.name);
  private timer?: NodeJS.Timeout;
  /** Where new files go: the first storage. Older ones are found by their location. */
  private readonly writer?: FileStorage;

  constructor(
    private readonly records: FileRecords<R>,
    private readonly storages: FileStorage[],
    private readonly rules: FileRules,
  ) {
    this.writer = storages[0];
  }

  get maxBytes(): number {
    return this.rules.maxBytes ?? MAX_FILE_BYTES;
  }

  private storageOf(location: string): FileStorage {
    const storage = this.storages.find((s) => s.location === location);
    if (!storage)
      throw new ServiceUnavailableException(`file storage ${location} is not configured`);
    return storage;
  }

  /** Checks, stores and returns a READY file owned by `ownerId`. */
  async upload(ownerId: string, upload: Upload): Promise<R> {
    if (!this.writer) {
      throw new ServiceUnavailableException(
        'file storage is not configured (FIREBASE_DATABASE_URL, FILE_DATA_KEY)',
      );
    }
    const data = Buffer.from(upload.contentBase64, 'base64');
    if (data.length === 0) throw new UnprocessableEntityException('the file is empty');
    if (data.length > this.maxBytes) {
      const mb = Math.round(this.maxBytes / (1024 * 1024));
      throw new HttpException(`a file may be at most ${mb} MB`, HttpStatus.PAYLOAD_TOO_LARGE);
    }
    const mime = sniff(data, upload.name);
    if (!mime || !this.rules.accept.includes(mime)) {
      throw new UnprocessableEntityException(this.rules.acceptMessage);
    }
    if ((await this.records.totalBytes()) + data.length > this.rules.quotaBytes()) {
      throw new HttpException('file storage is full', HttpStatus.INSUFFICIENT_STORAGE);
    }
    const file = await this.records.create({
      ownerId,
      name: upload.name.slice(0, 200),
      mime,
      size: data.length,
      sha256: sha256(data),
      location: this.writer.location,
      keyVersion: KEY_VERSION,
    });
    const chunks = await this.writer.put(file.id, data);
    return this.records.markReady(file.id, chunks);
  }

  async content(fileId: string): Promise<{ file: R; data: Buffer }> {
    const file = await this.records.find(fileId);
    if (!file || file.status !== 'READY') throw new NotFoundException('file not found');
    const data = await this.storageOf(file.location).get(file.id, file.chunks);
    if (sha256(data) !== file.sha256) throw new Error(`file ${file.id} does not match its hash`);
    return { file, data };
  }

  /** Removes the content, then the row. Call after the row is no longer referenced. */
  async remove(fileId: string): Promise<void> {
    const file = await this.records.find(fileId);
    if (!file) return;
    await this.storageOf(file.location).delete(file.id);
    await this.records.delete(file.id);
  }

  /** Uploads interrupted more than an hour ago. Safe to run any time. */
  async cleanUp(now = new Date()): Promise<number> {
    const stale = await this.records.staleUploads(new Date(now.getTime() - STALE_UPLOAD_MS));
    for (const f of stale) await this.remove(f.id);
    return stale.length;
  }

  /**
   * Bytes used against the quota. Logs an error when the files already held exceed it (every
   * upload would then get 507: raise FILE_QUOTA_BYTES), a warning from 80 %. Run at start-up.
   */
  async checkQuota(): Promise<{ used: number; quota: number; over: boolean }> {
    const used = await this.records.totalBytes();
    const quota = this.rules.quotaBytes();
    const mb = (n: number) => `${Math.round(n / (1024 * 1024))} MB`;
    if (used > quota) {
      this.logger.error(
        `files use ${mb(used)}, over the ${mb(quota)} quota: every upload is refused until FILE_QUOTA_BYTES is raised`,
      );
    } else if (used > quota * 0.8) {
      this.logger.warn(`files use ${mb(used)} of the ${mb(quota)} quota`);
    }
    return { used, quota, over: used > quota };
  }

  /** Runs `job` (by default the clean-up above) every hour; never in tests. */
  startHourlyJob(job: () => Promise<unknown> = () => this.cleanUp()): void {
    if (process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => {
      job().catch((err) => this.logger.error(`file clean-up: ${(err as Error).message}`));
    }, STALE_UPLOAD_MS);
  }

  /** Stops the job and closes every storage, so the process can exit. */
  stop(): void {
    clearInterval(this.timer);
    for (const s of this.storages) s.close?.();
  }
}

/** Bytes from `FILE_QUOTA_BYTES`, or the service's default share. */
export const quotaFromEnv = (defaultBytes: number) => () =>
  Number(process.env.FILE_QUOTA_BYTES || defaultBytes);

/** A stored file as a download: never rendered by the browser as a page. */
export function download(file: { name: string; mime: string }, data: Buffer): StreamableFile {
  return new StreamableFile(data, {
    type: file.mime,
    disposition: `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`,
    length: data.length,
  });
}
