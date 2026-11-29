import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { applicationDefault, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getDatabase, type Database } from 'firebase-admin/database';

/**
 * Where file contents live (docs/07 §5). Business code knows only this port. Every file records
 * the `location` it was written to and is always read from there, so a new backend (another
 * database instance, S3, R2...) takes new files without moving or rewriting old ones.
 */
export interface FileStorage {
  /** Where this storage writes, e.g. `rtdb:default`. */
  readonly location: string;
  /** Stores the content; returns how many parts it used. */
  put(fileId: string, data: Buffer): Promise<number>;
  get(fileId: string, parts: number): Promise<Buffer>;
  delete(fileId: string): Promise<void>;
  close?(): void;
}

/** Nest injection token for the list of storages, newest first: new files go to the first. */
export const FILE_STORAGES = Symbol('FILE_STORAGES');

/** 512 KB per part: well under the 10 MB string and 16 MB write limits. */
export const PART_BYTES = 512 * 1024;
export const KEY_VERSION = 'v1';

/** AES-256-GCM with FILE_DATA_KEY, the file id as authenticated data: a part moved to another file fails. */
export class FileCipher {
  private constructor(private readonly key: Buffer) {}

  static fromEnv(value = process.env.FILE_DATA_KEY): FileCipher | undefined {
    const key = value ? Buffer.from(value, 'base64') : Buffer.alloc(0);
    return key.length === 32 ? new FileCipher(key) : undefined;
  }

  seal(plain: Buffer, aad: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    cipher.setAAD(Buffer.from(aad));
    const data = Buffer.concat([cipher.update(plain), cipher.final()]);
    return [iv, cipher.getAuthTag(), data].map((b) => b.toString('base64')).join('.');
  }

  open(sealed: string, aad: string): Buffer {
    const [iv, tag, data] = sealed.split('.').map((p) => Buffer.from(p, 'base64'));
    const decipher = createDecipheriv('aes-256-gcm', this.key, iv);
    decipher.setAAD(Buffer.from(aad));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]);
  }
}

/** The database calls RtdbFileStorage makes: a narrow seam so tests can use a plain map. */
export interface BlobDatabase {
  set(path: string, value: Record<string, string>): Promise<void>;
  get(path: string): Promise<Record<string, string> | null>;
  remove(path: string): Promise<void>;
  close?(): void;
}

/** BlobDatabase over the Firebase Admin SDK. */
export function adminBlobDatabase(db: Database): BlobDatabase {
  return {
    set: (path, value) => db.ref(path).set(value),
    get: async (path) => (await db.ref(path).get()).val() as Record<string, string> | null,
    remove: (path) => db.ref(path).remove(),
    close: () => db.goOffline(),
  };
}

/**
 * Firebase Realtime Database as file storage. Only backend services reach it (Admin SDK); the
 * database rules deny every client. Paths are sharded by the first byte of the id so no single
 * node grows without bound: `/blobs/<shard>/<fileId>/<n>`. File ids are UUIDs, so services that
 * share the database never collide; each keeps its own metadata table.
 */
export class RtdbFileStorage implements FileStorage {
  readonly location: string;

  constructor(
    private readonly db: BlobDatabase,
    private readonly cipher: FileCipher,
    instance = 'default',
  ) {
    this.location = `rtdb:${instance}`;
  }

  /**
   * From env: FIREBASE_DATABASE_URL (+ FIREBASE_DATABASE_EMULATOR_HOST locally) and
   * FILE_DATA_KEY. `appName` names this service's Firebase app, e.g. `tutor-files`.
   */
  static fromEnv(
    appName: string,
    env: NodeJS.ProcessEnv = process.env,
  ): RtdbFileStorage | undefined {
    const cipher = FileCipher.fromEnv(env.FILE_DATA_KEY);
    const databaseURL = env.FIREBASE_DATABASE_URL;
    if (!cipher || !databaseURL) return undefined;
    const app: App =
      getApps().find((a) => a.name === appName) ??
      initializeApp(
        env.FIREBASE_DATABASE_EMULATOR_HOST
          ? { projectId: env.FIREBASE_PROJECT_ID, databaseURL }
          : { projectId: env.FIREBASE_PROJECT_ID, databaseURL, credential: applicationDefault() },
        appName,
      );
    return new RtdbFileStorage(adminBlobDatabase(getDatabase(app)), cipher);
  }

  private path(fileId: string) {
    return `blobs/${fileId.slice(0, 2)}/${fileId}`;
  }

  async put(fileId: string, data: Buffer): Promise<number> {
    const parts: Record<string, string> = {};
    let n = 0;
    for (let at = 0; at < data.length; at += PART_BYTES, n++) {
      parts[String(n)] = this.cipher.seal(data.subarray(at, at + PART_BYTES), `${fileId}:${n}`);
    }
    await this.db.set(this.path(fileId), parts);
    return n;
  }

  async get(fileId: string, parts: number): Promise<Buffer> {
    const value = await this.db.get(this.path(fileId));
    if (!value) throw new Error(`file ${fileId} has no content`);
    const out: Buffer[] = [];
    for (let n = 0; n < parts; n++) {
      if (!value[String(n)]) throw new Error(`file ${fileId} is missing part ${n}`);
      out.push(this.cipher.open(value[String(n)], `${fileId}:${n}`));
    }
    return Buffer.concat(out);
  }

  async delete(fileId: string): Promise<void> {
    await this.db.remove(this.path(fileId));
  }

  /** Closes the connection, so the process can exit. */
  close(): void {
    this.db.close?.();
  }
}

export const sha256 = (data: Buffer) => createHash('sha256').update(data).digest('hex');

/** Kinds of file recognised from their bytes. */
export const PDF = 'application/pdf';
export const PNG = 'image/png';
export const JPEG = 'image/jpeg';
export const GIF = 'image/gif';
export const WEBP = 'image/webp';
export const MP3 = 'audio/mpeg';
export const WAV = 'audio/wav';
export const OGG = 'audio/ogg';
export const M4A = 'audio/mp4';
export const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const PPTX = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

const OFFICE: Record<string, string> = { docx: DOCX, xlsx: XLSX, pptx: PPTX };
const ascii = (data: Buffer, from: number, to: number) =>
  data.subarray(from, to).toString('latin1');

/** Brands of an audio-only MPEG-4 file (M4A, audiobook, protected audio, Flash audio). */
const AUDIO_BRANDS = new Set(['M4A ', 'M4B ', 'M4P ', 'F4A ', 'F4B ']);

/**
 * Whether an ISO-BMFF file (`ftyp` box first) is audio: its major brand, or one of its
 * compatible brands, is an audio brand. An MP4 / MOV video has none of them.
 */
function isAudioMp4(data: Buffer): boolean {
  if (data.length < 12) return false;
  if (AUDIO_BRANDS.has(ascii(data, 8, 12))) return true;
  const end = Math.min(data.readUInt32BE(0), data.length, 256);
  // Compatible brands follow the major brand and its 4-byte minor version.
  for (let at = 16; at + 4 <= end; at += 4) {
    if (AUDIO_BRANDS.has(ascii(data, at, at + 4))) return true;
  }
  return false;
}

/**
 * What the bytes are, from their first bytes: never trust the declared type. The name is used
 * only to tell apart Office files, which are all zip archives inside.
 */
export function sniff(data: Buffer, name = ''): string | undefined {
  if (ascii(data, 0, 5) === '%PDF-') return PDF;
  if (data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    return PNG;
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return JPEG;
  if (ascii(data, 0, 6) === 'GIF87a' || ascii(data, 0, 6) === 'GIF89a') return GIF;
  if (ascii(data, 0, 4) === 'RIFF' && ascii(data, 8, 12) === 'WEBP') return WEBP;
  if (ascii(data, 0, 4) === 'RIFF' && ascii(data, 8, 12) === 'WAVE') return WAV;
  if (ascii(data, 0, 4) === 'OggS') return OGG;
  if (ascii(data, 0, 3) === 'ID3' || (data[0] === 0xff && (data[1] & 0xe0) === 0xe0)) return MP3;
  if (ascii(data, 4, 8) === 'ftyp') return isAudioMp4(data) ? M4A : undefined;
  if (data.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))) {
    return OFFICE[name.toLowerCase().split('.').pop() ?? ''];
  }
  return undefined;
}
