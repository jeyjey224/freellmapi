import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

/** AES-256-GCM envelope: [12-byte iv][16-byte tag][ciphertext]. */
export function seal(key: Buffer, plain: Buffer, aad?: Buffer): Buffer {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  if (aad) c.setAAD(aad);
  const enc = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), enc]);
}

export function open(key: Buffer, blob: Buffer, aad?: Buffer): Buffer {
  if (blob.length < 29) throw new Error('ciphertext too short');
  const d = createDecipheriv('aes-256-gcm', key, blob.subarray(0, 12));
  d.setAuthTag(blob.subarray(12, 28));
  if (aad) d.setAAD(aad);
  return Buffer.concat([d.update(blob.subarray(28)), d.final()]);
}

export const newDataKey = (): Buffer => randomBytes(32);
export const wrapKey = (master: Buffer, dataKey: Buffer, userId: string): Buffer => seal(master, dataKey, Buffer.from(`user:${userId}`));
export const unwrapKey = (master: Buffer, wrapped: Buffer, userId: string): Buffer => open(master, wrapped, Buffer.from(`user:${userId}`));

export const sha256 = (b: Buffer | string): string => createHash('sha256').update(b).digest('hex');
export const hmac = (key: Buffer, b: Buffer | string): string => createHmac('sha256', key).update(b).digest('hex');
export const randomToken = (bytes = 32): string => randomBytes(bytes).toString('base64url');

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

// OWASP password-storage guidance: N=2^15, r=8, p=3 is the lowest-memory setting that matches the strength of
// N=2^17, r=8, p=1 (about 32 MiB and 200 ms per hash here, instead of 128 MiB per concurrent login). The
// parameters are stored inside every hash, so they can be raised again later without breaking existing accounts.
const SCRYPT = { N: 32768, r: 8, p: 3, keylen: 64 };

export function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return new Promise((res, rej) =>
    scrypt(password.normalize('NFKC'), salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p, maxmem: 64 * 1024 * 1024 }, (e, dk) =>
      e ? rej(e) : res(`scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${dk.toString('base64')}`),
    ),
  );
}

export function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [alg, n, r, p, salt, hash] = stored.split('$');
  if (alg !== 'scrypt' || !n || !r || !p || !salt || !hash) return Promise.resolve(false);
  const expected = Buffer.from(hash, 'base64');
  return new Promise((res) =>
    scrypt(password.normalize('NFKC'), Buffer.from(salt, 'base64'), expected.length, { N: +n, r: +r, p: +p, maxmem: 64 * 1024 * 1024 }, (e, dk) =>
      res(!e && timingSafeEqual(dk, expected)),
    ),
  );
}
