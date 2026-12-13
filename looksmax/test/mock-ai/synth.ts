/** Generic JSON-Schema -> value synthesiser, used when no hand-written fixture exists. Output is obviously synthetic. */
type S = { type?: string | string[]; properties?: Record<string, S>; required?: string[]; items?: S; enum?: unknown[]; const?: unknown; anyOf?: S[]; minimum?: number; maximum?: number; minItems?: number; maxLength?: number; format?: string; pattern?: string };

export function synth(schema: S, key = 'value', depth = 0): unknown {
  if (schema.const !== undefined) return schema.const;
  if (schema.enum) return schema.enum[0];
  if (schema.anyOf) {
    const nn = schema.anyOf.find((s) => s.type !== 'null') ?? schema.anyOf[0]!;
    return synth(nn, key, depth);
  }
  const t = Array.isArray(schema.type) ? schema.type.find((x) => x !== 'null') : schema.type;
  switch (t) {
    case 'object': {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(schema.properties ?? {})) out[k] = synth(v, k, depth + 1);
      return out;
    }
    case 'array':
      return depth > 5 ? [] : Array.from({ length: Math.max(1, schema.minItems ?? 1) }, () => synth(schema.items ?? {}, key, depth + 1));
    case 'integer':
    case 'number': {
      const lo = schema.minimum ?? 0, hi = schema.maximum ?? lo + 10;
      const v = (lo + hi) / 2;
      return t === 'integer' ? Math.round(v) : v;
    }
    case 'boolean':
      return true;
    case 'string':
      if (schema.pattern?.includes('#')) return '#808080';
      return `Synthetic mock value for ${key}`.slice(0, schema.maxLength ?? 80);
    default:
      return null;
  }
}
