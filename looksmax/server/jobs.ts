import { randomUUID } from 'node:crypto';
import type { Db } from './db.js';
import { now } from './db.js';
import { AiError } from './ai/types.js';
import { HttpError, j } from './lib/http.js';

export interface JobView {
  id: string;
  kind: string;
  status: 'running' | 'done' | 'failed';
  progress: number;
  stage: string | null;
  result: unknown;
  error: { code: string; message: string } | null;
  createdAt: string;
  finishedAt: string | null;
}

interface Row {
  id: string; kind: string; status: JobView['status']; progress: number; stage: string | null; result_json: string | null; error_json: string | null; created_at: string; finished_at: string | null;
}

/** Async jobs persisted in SQLite; clients poll GET /api/jobs/:id (no request blocks > 30 s). */
export class JobRunner {
  constructor(private db: Db) {
    this.db.prepare("UPDATE ai_jobs SET status='failed', error_json=?, finished_at=?, updated_at=? WHERE status='running'").run(JSON.stringify({ code: 'interrupted', message: 'The server restarted while this job was running. Please start it again.' }), now(), now());
  }

  start<T>(userId: string, kind: string, input: unknown, fn: (u: { progress: (p: number, stage?: string) => void }) => Promise<T>, opts: { maxConcurrent?: number } = {}): string {
    const running = (this.db.prepare("SELECT COUNT(*) c FROM ai_jobs WHERE user_id=? AND status='running' AND kind=?").get(userId, kind) as { c: number }).c;
    if (running >= (opts.maxConcurrent ?? 1)) throw new HttpError(409, 'job_running', 'A job of this type is already running. Wait for it to finish.');
    const id = randomUUID();
    const t = now();
    this.db.prepare("INSERT INTO ai_jobs(id,user_id,kind,status,progress,input_json,created_at,updated_at) VALUES (?,?,?,'running',0,?,?,?)").run(id, userId, kind, JSON.stringify(input ?? {}), t, t);
    const update = (p: number, stage?: string) => {
      this.db.prepare('UPDATE ai_jobs SET progress=?, stage=COALESCE(?, stage), updated_at=? WHERE id=?').run(Math.min(1, Math.max(0, p)), stage ?? null, now(), id);
    };
    void (async () => {
      try {
        const result = await fn({ progress: update });
        this.db.prepare("UPDATE ai_jobs SET status='done', progress=1, result_json=?, finished_at=?, updated_at=? WHERE id=?").run(JSON.stringify(result ?? null), now(), now(), id);
      } catch (e) {
        const err = e instanceof AiError ? { code: e.code, message: e.message } : e instanceof HttpError ? { code: e.code, message: e.message } : { code: 'internal', message: 'The job failed unexpectedly.' };
        if (!(e instanceof AiError) && !(e instanceof HttpError)) console.error('[job]', kind, e);
        this.db.prepare("UPDATE ai_jobs SET status='failed', error_json=?, finished_at=?, updated_at=? WHERE id=?").run(JSON.stringify(err), now(), now(), id);
      }
    })();
    return id;
  }

  get(userId: string, id: string): JobView {
    const r = this.db.prepare('SELECT id,kind,status,progress,stage,result_json,error_json,created_at,finished_at FROM ai_jobs WHERE id=? AND user_id=?').get(id, userId) as Row | undefined;
    if (!r) throw new HttpError(404, 'not_found', 'Job not found.');
    return { id: r.id, kind: r.kind, status: r.status, progress: r.progress, stage: r.stage, result: j(r.result_json, null), error: j(r.error_json, null), createdAt: r.created_at, finishedAt: r.finished_at };
  }
}
