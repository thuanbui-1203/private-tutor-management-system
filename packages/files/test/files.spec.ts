import { randomBytes, randomUUID } from 'node:crypto';
import {
  FileCipher,
  FileStore,
  JPEG,
  M4A,
  MP3,
  PART_BYTES,
  PDF,
  PNG,
  RtdbFileStorage,
  sniff,
  type BlobDatabase,
  type FileRecords,
  type NewFileRecord,
  type StoredFileRecord,
} from '../src';

/** The Realtime Database as a plain map. */
function memoryDb(): BlobDatabase & { paths: Map<string, Record<string, string>> } {
  const paths = new Map<string, Record<string, string>>();
  return {
    paths,
    set: async (p, v) => void paths.set(p, v),
    get: async (p) => paths.get(p) ?? null,
    remove: async (p) => void paths.delete(p),
  };
}

function memoryRecords(): FileRecords<StoredFileRecord> & { rows: Map<string, StoredFileRecord> } {
  const rows = new Map<string, StoredFileRecord>();
  return {
    rows,
    async create(data: NewFileRecord) {
      const row: StoredFileRecord = {
        ...data,
        id: randomUUID(),
        chunks: 0,
        status: 'UPLOADING',
        createdAt: new Date(),
      };
      rows.set(row.id, row);
      return row;
    },
    async markReady(id, chunks) {
      const row = { ...rows.get(id)!, chunks, status: 'READY' as const };
      rows.set(id, row);
      return row;
    },
    find: async (id) => rows.get(id) ?? null,
    delete: async (id) => void rows.delete(id),
    totalBytes: async () => [...rows.values()].reduce((n, r) => n + r.size, 0),
    staleUploads: async (before) =>
      [...rows.values()].filter((r) => r.status === 'UPLOADING' && r.createdAt < before),
  };
}

const key = randomBytes(32).toString('base64');
const pdf = (size = 100) => Buffer.concat([Buffer.from('%PDF-1.4\n'), randomBytes(size)]);

function setUp(quota = 50 * 1024 * 1024) {
  const db = memoryDb();
  const records = memoryRecords();
  const storage = new RtdbFileStorage(db, FileCipher.fromEnv(key)!);
  const store = new FileStore(records, [storage], {
    accept: [PDF, PNG],
    acceptMessage: 'PDF or PNG only',
    quotaBytes: () => quota,
  });
  return { db, records, storage, store };
}

const b64 = (b: Buffer) => b.toString('base64');

describe('FileStore with RtdbFileStorage (docs/07 §5)', () => {
  it('stores a file encrypted in 512 KB parts and reads it back', async () => {
    const { db, store } = setUp();
    const data = pdf(PART_BYTES * 2 + 10);
    const file = await store.upload(randomUUID(), { name: 'đề bài.pdf', contentBase64: b64(data) });
    expect(file).toMatchObject({ status: 'READY', chunks: 3, mime: PDF, location: 'rtdb:default' });
    const stored = db.paths.get(`blobs/${file.id.slice(0, 2)}/${file.id}`)!;
    expect(Object.keys(stored)).toEqual(['0', '1', '2']);
    expect(stored['0']).not.toContain(data.subarray(0, 20).toString('base64'));
    expect((await store.content(file.id)).data.equals(data)).toBe(true);
  });

  it('refuses empty, too large, unknown and over-quota files', async () => {
    const { store } = setUp(1000);
    const owner = randomUUID();
    await expect(store.upload(owner, { name: 'a', contentBase64: '' })).rejects.toMatchObject({
      status: 422,
    });
    await expect(
      store.upload(owner, { name: 'a.pdf', contentBase64: b64(pdf(5 * 1024 * 1024)) }),
    ).rejects.toMatchObject({ status: 413 });
    await expect(
      store.upload(owner, { name: 'a.txt', contentBase64: b64(Buffer.from('hello')) }),
    ).rejects.toMatchObject({ status: 422, message: 'PDF or PNG only' });
    await expect(
      store.upload(owner, { name: 'a.pdf', contentBase64: b64(pdf(2000)) }),
    ).rejects.toMatchObject({ status: 507 });
  });

  it('detects tampering: a part moved to another file does not decrypt', async () => {
    const { db, store } = setUp();
    const a = await store.upload(randomUUID(), { name: 'a.pdf', contentBase64: b64(pdf()) });
    const b = await store.upload(randomUUID(), { name: 'b.pdf', contentBase64: b64(pdf()) });
    const pathOf = (id: string) => `blobs/${id.slice(0, 2)}/${id}`;
    db.paths.set(pathOf(b.id), db.paths.get(pathOf(a.id))!);
    await expect(store.content(b.id)).rejects.toThrow();
  });

  it('removes content and row; clean-up drops interrupted uploads only', async () => {
    const { db, records, store } = setUp();
    const done = await store.upload(randomUUID(), { name: 'a.pdf', contentBase64: b64(pdf()) });
    const stuck = await records.create({
      ownerId: randomUUID(),
      name: 'x.pdf',
      mime: PDF,
      size: 1,
      sha256: 'x',
      location: 'rtdb:default',
      keyVersion: 'v1',
    });
    records.rows.set(stuck.id, { ...stuck, createdAt: new Date(Date.now() - 2 * 3_600_000) });
    expect(await store.cleanUp()).toBe(1);
    expect(records.rows.has(stuck.id)).toBe(false);
    expect(records.rows.has(done.id)).toBe(true);
    await store.remove(done.id);
    expect(records.rows.size).toBe(0);
    expect(db.paths.size).toBe(0);
  });

  it('answers 503 when no storage is configured', async () => {
    const store = new FileStore(memoryRecords(), [], {
      accept: [PDF],
      acceptMessage: 'x',
      quotaBytes: () => 1e9,
    });
    await expect(
      store.upload(randomUUID(), { name: 'a.pdf', contentBase64: b64(pdf()) }),
    ).rejects.toMatchObject({ status: 503 });
  });
});

describe('sniff', () => {
  it('names a file from its bytes, never its declared name', () => {
    expect(sniff(pdf(), 'anh.png')).toBe(PDF);
    expect(sniff(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]))).toBe(JPEG);
    expect(sniff(Buffer.from('ID3\x03\x00'))).toBe(MP3);
    expect(sniff(Buffer.from('PK\x03\x04rest'), 'bai-lam.docx')).toContain('wordprocessingml');
    expect(sniff(Buffer.from('PK\x03\x04rest'), 'virus.exe')).toBeUndefined();
    expect(sniff(Buffer.from('MZ\x90\x00'), 'bai.pdf')).toBeUndefined();
  });

  /** An `ftyp` box: size, 'ftyp', major brand, minor version, compatible brands. */
  const ftyp = (major: string, ...compatible: string[]) => {
    const body = Buffer.from(`ftyp${major}\0\0\0\0${compatible.join('')}`, 'latin1');
    const size = Buffer.alloc(4);
    size.writeUInt32BE(body.length + 4);
    return Buffer.concat([size, body, Buffer.alloc(32)]);
  };

  it('takes an MPEG-4 file as audio only when its brands say so, never a video', () => {
    expect(sniff(ftyp('M4A ', 'M4A ', 'mp42', 'isom'), 'bai-doc.m4a')).toBe(M4A);
    // Some encoders write a generic major brand and list M4A among the compatible ones.
    expect(sniff(ftyp('mp42', 'isom', 'M4A '), 'bai-doc.m4a')).toBe(M4A);
    expect(sniff(ftyp('isom', 'isom', 'iso2', 'avc1', 'mp41'), 'video.m4a')).toBeUndefined();
    expect(sniff(ftyp('mp42', 'mp42', 'isom'), 'video.mp4')).toBeUndefined();
    expect(sniff(ftyp('qt  ', 'qt  '), 'video.mov')).toBeUndefined();
  });
});

describe('FileStore.checkQuota', () => {
  it('reports the bytes used and whether the files held are already over the quota', async () => {
    const { store } = setUp(1000);
    await store.upload(randomUUID(), { name: 'a.pdf', contentBase64: b64(pdf(500)) });
    expect(await store.checkQuota()).toEqual({ used: 509, quota: 1000, over: false });
    // Files held before the quota was lowered (tutor-service: 700 MB → 200 MB).
    const { records } = setUp();
    await records.create({
      ownerId: randomUUID(),
      name: 'x.pdf',
      mime: PDF,
      size: 509,
      sha256: 'x',
      location: 'rtdb:default',
      keyVersion: 'v1',
    });
    const lowered = new FileStore(records, [], {
      accept: [PDF],
      acceptMessage: 'x',
      quotaBytes: () => 100,
    });
    expect(await lowered.checkQuota()).toEqual({ used: 509, quota: 100, over: true });
  });
});
