import type { ZodType } from 'zod';
import type { CapabilityReport, Locale } from '../../shared/common.js';

export interface ImageInput {
  data: Buffer;
  mime: string;
  /** Short label told to the model, e.g. "front photo" or "garment 2". */
  label?: string;
}
export interface ImageResult {
  data: Buffer;
  mime: string;
}

export interface Structured<T> {
  data: T;
  samples: T[];
  model: string;
  provider: string;
  cached: boolean;
  repaired: boolean;
}

export interface VisionRequest<T> {
  system: string;
  prompt: string;
  images: ImageInput[];
  schema: ZodType<T>;
  schemaName: string;
  samples?: number;
  locale: Locale;
  aggregate?: (samples: T[]) => T;
  noCache?: boolean;
  temperature?: number;
}
export type TextRequest<T> = Omit<VisionRequest<T>, 'images'>;

export interface ImageEditRequest {
  base: ImageInput;
  references?: ImageInput[];
  prompt: string;
  mask?: ImageInput;
}

export interface AiGateway {
  capabilities(opts?: { deep?: boolean; force?: boolean }): Promise<CapabilityReport>;
  vision<T>(req: VisionRequest<T>): Promise<Structured<T>>;
  text<T>(req: TextRequest<T>): Promise<Structured<T>>;
  imageEdit(req: ImageEditRequest): Promise<ImageResult>;
  imageGenerate(req: { prompt: string }): Promise<ImageResult>;
  /** True when this feature class is configured (static check; no network). */
  isConfigured(kind: 'vision' | 'text' | 'imageEdit' | 'imageGenerate'): boolean;
  readonly info: { provider: string; host: string; mock: boolean };
}

export type AiErrorCode = 'not_configured' | 'unavailable' | 'auth' | 'rate_limited' | 'budget_exceeded' | 'timeout' | 'invalid_output' | 'bad_request' | 'unsupported';

export class AiError extends Error {
  constructor(
    public code: AiErrorCode,
    message: string,
    public detail?: string,
  ) {
    super(message);
  }
  get httpStatus(): number {
    switch (this.code) {
      case 'not_configured': return 503;
      case 'unsupported': return 501;
      case 'rate_limited':
      case 'budget_exceeded': return 429;
      case 'auth': return 502;
      case 'timeout': return 504;
      case 'invalid_output': return 502;
      case 'bad_request': return 502;
      default: return 503;
    }
  }
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  text: string;
  images?: ImageInput[];
}

export interface ChatRequest {
  system: string;
  messages: ChatMessage[];
  schemaName: string;
  jsonSchema: Record<string, unknown>;
  temperature: number;
  kind: 'vision' | 'text';
  signal: AbortSignal;
}

export interface Provider {
  readonly name: 'openai-compatible' | 'gemini-native' | 'mock';
  readonly host: string;
  readonly mock: boolean;
  isConfigured(kind: 'vision' | 'text' | 'imageEdit' | 'imageGenerate'): boolean;
  chat(req: ChatRequest): Promise<{ text: string; model: string }>;
  imageEdit(req: ImageEditRequest, signal: AbortSignal): Promise<ImageResult>;
  imageGenerate(req: { prompt: string }, signal: AbortSignal): Promise<ImageResult>;
  /** Cheap live check of image routes (no generation). */
  probeImage(kind: 'imageEdit' | 'imageGenerate', signal: AbortSignal): Promise<{ ok: boolean; detail: string }>;
  envHints(kind: 'imageEdit' | 'imageGenerate' | 'vision' | 'text'): string[];
}
