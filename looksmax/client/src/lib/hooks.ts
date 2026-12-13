import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, pollJob, type JobView } from './api';

export interface Async<T> { data: T | null; error: ApiError | null; loading: boolean; reload: () => Promise<void>; set: (v: T | null) => void }

/** Loads on mount and whenever deps change. Stale responses are ignored. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[] = []): Async<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(true);
  const seq = useRef(0);
  const run = useCallback(async () => {
    const n = ++seq.current;
    setLoading(true);
    try {
      const v = await fn();
      if (n === seq.current) { setData(v); setError(null); }
    } catch (e) {
      if (n === seq.current) setError(e instanceof ApiError ? e : new ApiError(0, 'error', String(e)));
    } finally {
      if (n === seq.current) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => { void run(); }, [run]);
  return { data, error, loading, reload: run, set: setData };
}

export function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => { const h = setTimeout(() => setV(value), ms); return () => clearTimeout(h); }, [value, ms]);
  return v;
}

export function useObjectUrl(blob: Blob | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob) { setUrl(null); return; }
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url;
}

/** Starts a server job and follows it to completion, exposing progress for the UI. */
export function useJob<R = unknown>() {
  const [st, setSt] = useState<{ running: boolean; progress: number; stage: string | null; error: ApiError | null }>({ running: false, progress: 0, stage: null, error: null });
  const run = useCallback(async (start: () => Promise<{ jobId: string }>): Promise<JobView<R> | null> => {
    setSt({ running: true, progress: 0.02, stage: null, error: null });
    try {
      const { jobId } = await start();
      const done = await pollJob<R>(jobId, (j) => setSt((s) => ({ ...s, progress: j.progress, stage: j.stage })));
      setSt({ running: false, progress: 1, stage: null, error: null });
      return done;
    } catch (e) {
      setSt({ running: false, progress: 0, stage: null, error: e instanceof ApiError ? e : new ApiError(0, 'error', String(e)) });
      return null;
    }
  }, []);
  return { ...st, run, clearError: () => setSt((s) => ({ ...s, error: null })) };
}
