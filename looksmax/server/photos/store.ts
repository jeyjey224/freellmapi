import { mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import type { Db } from '../db.js';
import { open, seal, unwrapKey } from '../lib/crypto.js';
import { HttpError } from '../lib/http.js';

const REF = /^[0-9a-f]{32}$/;

/** Encrypted blob storage. Plain image bytes never touch disk. Refs are server-generated hex only. */
export class BlobStore {
  private keyCache = new Map<string, Buffer>();
  private root: string;
  constructor(
    dataDir: string,
    private master: Buffer,
    private db: Db,
  ) {
    this.root = resolve(dataDir, 'blobs');
    mkdirSync(this.root, { recursive: true });
  }

  userKey(userId: string): Buffer {
    const hit = this.keyCache.get(userId);
    if (hit) return hit;
    const row = this.db.prepare('SELECT wrapped_key FROM users WHERE id = ?').get(userId) as { wrapped_key: Buffer } | undefined;
    if (!row) throw new HttpError(404, 'not_found', 'Account not found.');
    const key = unwrapKey(this.master, row.wrapped_key, userId);
    if (this.keyCache.size > 200) this.keyCache.clear();
    this.keyCache.set(userId, key);
    return key;
  }

  forget(userId: string): void {
    this.keyCache.delete(userId);
  }

  private path(ref: string): string {
    if (!REF.test(ref)) throw new HttpError(400, 'bad_ref', 'Invalid blob reference.');
    return resolve(this.root, ref.slice(0, 2), `${ref}.enc`);
  }

  put(userId: string, data: Buffer): string {
    const ref = randomBytes(16).toString('hex');
    const p = this.path(ref);
    mkdirSync(resolve(p, '..'), { recursive: true });
    writeFileSync(p, seal(this.userKey(userId), data, Buffer.from(ref)), { mode: 0o600 });
    return ref;
  }

  get(userId: string, ref: string): Buffer {
    const p = this.path(ref);
    if (!existsSync(p)) throw new HttpError(404, 'not_found', 'Image not found.');
    try {
      return open(this.userKey(userId), readFileSync(p), Buffer.from(ref));
    } catch {
      throw new HttpError(500, 'blob_corrupt', 'The stored image could not be decrypted.');
    }
  }

  remove(ref: string): void {
    rmSync(this.path(ref), { force: true });
  }

  /** Raw ciphertext length helper for tests. */
  rawPath(ref: string): string {
    return this.path(ref);
  }
}
