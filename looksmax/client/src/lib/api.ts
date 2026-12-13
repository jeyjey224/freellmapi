export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public body: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

let csrf = '';
export const setCsrf = (t: string | null | undefined): void => { csrf = t ?? ''; };

async function parse(res: Response): Promise<unknown> {
  const text = await res.text();
  try { return text ? JSON.parse(text) : null; } catch { return null; }
}

export async function api<T = unknown>(method: string, path: string, body?: unknown, form?: FormData): Promise<T> {
  const headers: Record<string, string> = {};
  if (csrf) headers['x-csrf-token'] = csrf;
  let payload: BodyInit | undefined;
  if (form) payload = form;
  else if (body !== undefined) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
  let res: Response;
  try {
    res = await fetch(path, { method, headers, body: payload, credentials: 'same-origin' });
  } catch {
    throw new ApiError(0, 'network', 'The server could not be reached. Check your connection and try again.');
  }
  const json = (await parse(res)) as (Record<string, unknown> & { error?: { code?: string; message?: string } & Record<string, unknown> }) | null;
  if (!res.ok) {
    const e = json?.error;
    throw new ApiError(res.status, e?.code ?? 'error', e?.message ?? `Request failed (${res.status}).`, { ...(e ?? {}), ...(json ?? {}) });
  }
  return json as T;
}

export const get = <T>(p: string) => api<T>('GET', p);
export const post = <T>(p: string, b?: unknown) => api<T>('POST', p, b ?? {});
export const put = <T>(p: string, b?: unknown) => api<T>('PUT', p, b ?? {});
export const patch = <T>(p: string, b?: unknown) => api<T>('PATCH', p, b ?? {});
export const del = <T>(p: string) => api<T>('DELETE', p);
export const upload = <T>(p: string, f: FormData) => api<T>('POST', p, undefined, f);

export interface JobView<R = unknown> { id: string; kind: string; status: 'running' | 'done' | 'failed'; progress: number; stage: string | null; result: R; error: { code: string; message: string } | null }

/** Polls a server job until it finishes (jobs never block a request for more than a moment). */
export async function pollJob<R = unknown>(id: string, onTick?: (j: JobView<R>) => void, signal?: AbortSignal): Promise<JobView<R>> {
  for (;;) {
    if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
    const j = await get<JobView<R>>(`/api/jobs/${id}`);
    onTick?.(j);
    if (j.status === 'done') return j;
    if (j.status === 'failed') throw new ApiError(502, j.error?.code ?? 'job_failed', j.error?.message ?? 'The job failed.');
    await new Promise((r) => setTimeout(r, 650));
  }
}

export const photoUrl = (id: string | null | undefined, variant: 'full' | 'thumb' = 'full'): string => (id ? `/api/photos/${id}/image${variant === 'thumb' ? '?variant=thumb' : ''}` : '');
