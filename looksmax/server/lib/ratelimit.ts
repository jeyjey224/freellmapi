/** Small in-memory sliding-window limiter. Sufficient for a single-node deployment. */
export class RateLimiter {
  private hits = new Map<string, number[]>();
  constructor(
    private max: number,
    private windowMs: number,
  ) {}
  /** Returns seconds until retry if limited, otherwise 0 and records the hit. */
  take(key: string, nowMs = Date.now()): number {
    const arr = (this.hits.get(key) ?? []).filter((t) => nowMs - t < this.windowMs);
    if (arr.length >= this.max) {
      this.hits.set(key, arr);
      return Math.max(1, Math.ceil(((arr[0] ?? nowMs) + this.windowMs - nowMs) / 1000));
    }
    arr.push(nowMs);
    this.hits.set(key, arr);
    if (this.hits.size > 5000) this.sweep(nowMs);
    return 0;
  }
  reset(key: string): void {
    this.hits.delete(key);
  }
  private sweep(nowMs: number): void {
    for (const [k, v] of this.hits) if (!v.some((t) => nowMs - t < this.windowMs)) this.hits.delete(k);
  }
}
