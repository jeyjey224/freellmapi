import type { Db } from './db.js';
import { now } from './db.js';

export function audit(db: Db, userId: string | null, action: string, detail: Record<string, unknown> = {}, ip?: string): void {
  // Never log secrets: callers pass identifiers and counts only.
  db.prepare('INSERT INTO audit_log(user_id, action, detail_json, ip, created_at) VALUES (?, ?, ?, ?, ?)').run(userId, action, JSON.stringify(detail), ip ?? null, now());
}
