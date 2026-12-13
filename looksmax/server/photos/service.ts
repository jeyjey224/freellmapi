import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import type { Db } from '../db.js';
import { now } from '../db.js';
import { hmac } from '../lib/crypto.js';
import { HttpError, j } from '../lib/http.js';
import type { Comparability, PhotoKind, Pose, QualityReport } from '../../shared/common.js';
import type { GeometryMetrics } from '../../shared/schemas-photo.js';
import type { ImageInput } from '../ai/types.js';
import { hardenImage } from './pipeline.js';
import type { BlobStore } from './store.js';

export interface PhotoRow {
  id: string;
  user_id: string;
  kind: PhotoKind;
  pose: Pose | null;
  content_hash: string;
  blob_ref: string;
  thumb_ref: string;
  width: number;
  height: number;
  bytes: number;
  quality_json: string | null;
  comparability_json: string | null;
  geometry_json: string | null;
  meta_json: string | null;
  created_at: string;
}

export interface PhotoView {
  id: string;
  kind: PhotoKind;
  pose: Pose | null;
  width: number;
  height: number;
  createdAt: string;
  quality: QualityReport | null;
  comparability: Comparability | null;
  geometry: GeometryMetrics | null;
  meta: Record<string, unknown>;
}

export interface IngestOptions {
  kind: PhotoKind;
  pose?: Pose | null;
  quality?: QualityReport | null;
  comparability?: Comparability | null;
  geometry?: GeometryMetrics | null;
  meta?: Record<string, unknown>;
  alpha?: boolean;
  maxEdge?: number;
}

export interface PhotoLimits {
  maxPhotosPerUser: number;
  maxBytesPerUser: number;
}

export class PhotoService {
  constructor(
    private db: Db,
    private blobs: BlobStore,
    private limits: PhotoLimits = { maxPhotosPerUser: 1500, maxBytesPerUser: 2048 * 1024 * 1024 },
  ) {}

  async ingest(userId: string, input: Buffer, o: IngestOptions): Promise<PhotoRow> {
    const h = await hardenImage(input, { alpha: o.alpha, maxEdge: o.maxEdge });
    return this.storeHardened(userId, h.main, h.thumb, h.width, h.height, o);
  }

  /** Stores already-processed bytes (e.g. server-generated cut-outs, try-on results). */
  async storeHardened(userId: string, main: Buffer, thumb: Buffer, width: number, height: number, o: IngestOptions): Promise<PhotoRow> {
    const key = this.blobs.userKey(userId);
    const contentHash = hmac(key, main); // keyed: does not leak whether someone else has the same image
    const dupe = this.db.prepare('SELECT * FROM photos WHERE user_id=? AND kind=? AND content_hash=?').get(userId, o.kind, contentHash) as PhotoRow | undefined;
    if (dupe) return dupe;
    // Every stored image (uploads, cut-outs, previews, try-on results) passes through here, so this is the one place
    // that enforces the per-account ceiling. It runs before anything is written to disk.
    const used = this.db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(bytes), 0) AS bytes FROM photos WHERE user_id=?').get(userId) as { n: number; bytes: number };
    if (used.n >= this.limits.maxPhotosPerUser || used.bytes + main.length > this.limits.maxBytesPerUser) {
      throw new HttpError(403, 'quota_exceeded', 'Your photo storage is full. Delete photos you no longer need (progress entries, wardrobe items, old previews) or ask the operator to raise MAX_PHOTOS_PER_USER / MAX_STORAGE_MB_PER_USER.', { photos: used.n, limit: this.limits.maxPhotosPerUser });
    }
    const blobRef = this.blobs.put(userId, main);
    const thumbRef = this.blobs.put(userId, thumb);
    const id = randomUUID();
    this.db
      .prepare('INSERT INTO photos(id,user_id,kind,pose,content_hash,blob_ref,thumb_ref,width,height,bytes,quality_json,comparability_json,geometry_json,meta_json,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(id, userId, o.kind, o.pose ?? null, contentHash, blobRef, thumbRef, width, height, main.length, o.quality ? JSON.stringify(o.quality) : null, o.comparability ? JSON.stringify(o.comparability) : null, o.geometry ? JSON.stringify(o.geometry) : null, JSON.stringify(o.meta ?? {}), now());
    return this.row(userId, id);
  }

  /** Owner-scoped lookup: another user's id behaves exactly like a missing id. */
  row(userId: string, id: string): PhotoRow {
    const r = this.db.prepare('SELECT * FROM photos WHERE id=? AND user_id=?').get(id, userId) as PhotoRow | undefined;
    if (!r) throw new HttpError(404, 'not_found', 'Photo not found.');
    return r;
  }

  tryRow(userId: string, id: string | null | undefined): PhotoRow | null {
    if (!id) return null;
    return (this.db.prepare('SELECT * FROM photos WHERE id=? AND user_id=?').get(id, userId) as PhotoRow | undefined) ?? null;
  }

  view(r: PhotoRow): PhotoView {
    return { id: r.id, kind: r.kind, pose: r.pose, width: r.width, height: r.height, createdAt: r.created_at, quality: j(r.quality_json, null), comparability: j(r.comparability_json, null), geometry: j(r.geometry_json, null), meta: j(r.meta_json, {}) };
  }

  list(userId: string, kind?: string): PhotoView[] {
    const rows = (kind ? this.db.prepare('SELECT * FROM photos WHERE user_id=? AND kind=? ORDER BY created_at DESC LIMIT 300').all(userId, kind) : this.db.prepare('SELECT * FROM photos WHERE user_id=? ORDER BY created_at DESC LIMIT 300').all(userId)) as PhotoRow[];
    return rows.map((r) => this.view(r));
  }

  async read(userId: string, id: string, variant: 'full' | 'thumb' = 'full'): Promise<{ data: Buffer; mime: string }> {
    const r = this.row(userId, id);
    const data = this.blobs.get(userId, variant === 'thumb' ? r.thumb_ref : r.blob_ref);
    const fmt = (await sharp(data).metadata()).format;
    return { data, mime: fmt === 'webp' ? 'image/webp' : fmt === 'png' ? 'image/png' : 'image/jpeg' };
  }

  /** Downscaled copy for AI providers (cost/latency hygiene: <= 1280px long edge). */
  async forAi(userId: string, id: string, label?: string, maxEdge = 1280): Promise<ImageInput> {
    const { data } = await this.read(userId, id, 'full');
    const out = await sharp(data).resize({ width: maxEdge, height: maxEdge, fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' }).jpeg({ quality: 85 }).toBuffer();
    return { data: out, mime: 'image/jpeg', ...(label ? { label } : {}) };
  }

  setGeometry(userId: string, id: string, g: GeometryMetrics | null): void {
    this.row(userId, id);
    this.db.prepare('UPDATE photos SET geometry_json=? WHERE id=? AND user_id=?').run(g ? JSON.stringify(g) : null, id, userId);
  }

  setMeta(userId: string, id: string, patch: Record<string, unknown>): void {
    const r = this.row(userId, id);
    this.db.prepare('UPDATE photos SET meta_json=? WHERE id=?').run(JSON.stringify({ ...j(r.meta_json, {}), ...patch }), id);
  }

  remove(userId: string, id: string): void {
    const r = this.row(userId, id);
    this.db.prepare('DELETE FROM photos WHERE id=? AND user_id=?').run(id, userId);
    this.blobs.remove(r.blob_ref);
    this.blobs.remove(r.thumb_ref);
  }

  /** Removes encrypted files for every photo of a user (used by hard delete before cascading rows). */
  removeAllBlobs(userId: string): number {
    const rows = this.db.prepare('SELECT blob_ref, thumb_ref FROM photos WHERE user_id=?').all(userId) as { blob_ref: string; thumb_ref: string }[];
    for (const r of rows) {
      this.blobs.remove(r.blob_ref);
      this.blobs.remove(r.thumb_ref);
    }
    return rows.length;
  }
}
