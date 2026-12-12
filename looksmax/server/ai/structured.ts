import { createHash } from 'node:crypto';
import { z, type ZodType } from 'zod';
import { AiError, type ChatMessage, type ImageInput, type Provider } from './types.js';

export function extractJson(raw: string): unknown {
  let t = raw.trim();
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(t);
  if (fence?.[1]) t = fence[1].trim();
  const first = t.indexOf('{');
  const last = t.lastIndexOf('}');
  if (first >= 0 && last > first) t = t.slice(first, last + 1);
  return JSON.parse(t);
}

export function schemaText(schema: ZodType): Record<string, unknown> {
  const js = z.toJSONSchema(schema, { unrepresentable: 'any', io: 'input' }) as Record<string, unknown>;
  delete js.$schema;
  return js;
}

export const hashImages = (imgs: ImageInput[]): string[] => imgs.map((i) => createHash('sha256').update(i.data).digest('hex').slice(0, 24));

export interface RunResult<T> {
  data: T;
  repaired: boolean;
  model: string;
}

/**
 * Calls the provider, parses and validates against the zod schema. On failure performs exactly one
 * repair round-trip that feeds back the validation error; then raises a typed, user-readable AiError.
 */
export async function runStructured<T>(
  provider: Provider,
  args: { system: string; prompt: string; images: ImageInput[]; schema: ZodType<T>; schemaName: string; temperature: number; kind: 'vision' | 'text'; signal: AbortSignal },
): Promise<RunResult<T>> {
  const jsonSchema = schemaText(args.schema);
  const instruction = `${args.prompt}\n\nSchema name: ${args.schemaName}\nReturn ONLY one JSON object (no markdown, no commentary) that validates against this JSON Schema:\n${JSON.stringify(jsonSchema)}`;
  const messages: ChatMessage[] = [{ role: 'user', text: instruction, images: args.images }];
  const call = () => provider.chat({ system: args.system, messages, schemaName: args.schemaName, jsonSchema, temperature: args.temperature, kind: args.kind, signal: args.signal });

  const first = await call();
  const attempt = (text: string): { ok: true; data: T } | { ok: false; error: string } => {
    let parsed: unknown;
    try {
      parsed = extractJson(text);
    } catch (e) {
      return { ok: false, error: `Output was not valid JSON: ${(e as Error).message}` };
    }
    const r = args.schema.safeParse(parsed);
    return r.success ? { ok: true, data: r.data } : { ok: false, error: r.error.issues.slice(0, 12).map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ') };
  };
  const a = attempt(first.text);
  if (a.ok) return { data: a.data, repaired: false, model: first.model };

  messages.push({ role: 'assistant', text: first.text.slice(0, 12_000) }, { role: 'user', text: `Your previous answer failed validation: ${a.error}\nReturn the corrected JSON object only, fixing exactly those problems.` });
  const second = await call();
  const b = attempt(second.text);
  if (b.ok) return { data: b.data, repaired: true, model: second.model };
  throw new AiError('invalid_output', 'The AI returned an answer that could not be validated, even after one automatic correction. Please try again.', b.error);
}
