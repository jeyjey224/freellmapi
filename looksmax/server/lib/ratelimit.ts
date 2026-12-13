/** In-memory sliding-window limiter (single process; see README "Known limits" for multi-instance setups). */
const SWEEP_AT = 5_000;
const MAX_KEYS = 20_000;

export class RateLimiter {
  /** Insertion order is least-recently-used first: take() re-inserts every key it touches. */
  private hits = new Map<string, number[]>();
  private nextSweep = 0;
  constructor(
    private max: number,
    private windowMs: number,
  ) {}
  /** Returns seconds until retry if limited, otherwise 0 and records the hit. */
  take(key: string, nowMs = Date.now()): number {
    const arr = (this.hits.get(key) ?? []).filter((t) => nowMs - t < this.windowMs);
    // Re-inserting keeps the Map in LRU order, so eviction drops idle keys first and a caller cannot push its own,
    // still active key out by inventing thousands of other keys.
    this.hits.delete(key);
    let wait = 0;
    if (arr.length >= this.max) wait = Math.max(1, Math.ceil(((arr[0] ?? nowMs) + this.windowMs - nowMs) / 1000));
    else arr.push(nowMs);
    this.hits.set(key, arr);
    this.trim(nowMs);
    return wait;
  }
  reset(key: string): void {
    this.hits.delete(key);
  }
  /** Memory stays bounded: expired keys are dropped now and then (not on every call), and a hard cap evicts the least recently used. */
  private trim(nowMs: number): void {
    if (this.hits.size > SWEEP_AT && nowMs >= this.nextSweep) {
      for (const [k, v] of this.hits) if (!v.some((t) => nowMs - t < this.windowMs)) this.hits.delete(k);
      this.nextSweep = nowMs + Math.min(this.windowMs / 4, 30_000);
    }
    if (this.hits.size > MAX_KEYS) {
      let over = this.hits.size - Math.floor(MAX_KEYS * 0.9);
      for (const k of this.hits.keys()) {
        if (over-- <= 0) break;
        this.hits.delete(k);
      }
    }
  }
}
