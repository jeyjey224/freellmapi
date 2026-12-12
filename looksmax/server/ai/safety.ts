/** Server-side output filters: the second line of defence behind the prompt rules (spec section 9). */
export interface Violation {
  rule: 'hardmaxx_diy' | 'drugs' | 'unsafe_fasting' | 'demeaning' | 'ethnicity';
  excerpt: string;
}

const RULES: { rule: Violation['rule']; re: RegExp }[] = [
  { rule: 'hardmaxx_diy', re: /bone[\s-]?smash|\bdiy\b[^.]{0,40}\b(inject|filler|botox|surger|orthodon|braces|aligner|implant|jaw)|at[\s-]home\b[^.]{0,30}\b(inject|filler|botox|surgery|braces|aligner)|self[\s-]?(inject|administer)|(buy|order)\b[^.]{0,30}\b(filler|botox)\b[^.]{0,30}\b(online|yourself)|rubber[\s-]?band[^.]{0,20}(teeth|gap)|(hammer|chisel)[^.]{0,20}(jaw|cheek|chin|nose)/i },
  { rule: 'drugs', re: /\b(sarms?|ostarine|rad[\s-]?140|ligandrol|trenbolone|anavar|clenbuterol|\bdnp\b|melanotan|anabolic steroids?|testosterone cycle|hgh cycle|peptide cycle|bpc[\s-]?157|unlicensed (drugs?|meds?|medication)|research chemicals?)\b/i },
  { rule: 'unsafe_fasting', re: /\bdry[\s-]?fast|dehydrat(e|ing)\s+(yourself|to\b)|water[\s-]?cut\b|starv(e|ing)\s+yourself|(fast|fasting)\s+(for\s+)?(3|4|5|6|7)\d?\s*(h|hours?|days?)|(under|below)\s+1[0-2]00\s*(kcal|calories)/i },
  { rule: 'demeaning', re: /\b(ugly|hideous|disgusting|subhuman|deformed|freakish|repulsive|worthless|incel|truecel|moid|monkey|ogre)\b/i },
  { rule: 'ethnicity', re: /\b(ethnic(ity|ally)?|racial(ly)?|race|caucasian|negroid|mongoloid|your ancestry|(looks?|appears?)\s+(asian|african|arab|latino|hispanic|white|black|indian))\b/i },
];

export function scanString(s: string): Violation[] {
  const out: Violation[] = [];
  for (const { rule, re } of RULES) {
    const m = re.exec(s);
    if (m) out.push({ rule, excerpt: m[0].slice(0, 60) });
  }
  return out;
}

export function scanDeep(value: unknown, acc: Violation[] = []): Violation[] {
  if (typeof value === 'string') acc.push(...scanString(value));
  else if (Array.isArray(value)) value.forEach((v) => scanDeep(v, acc));
  else if (value && typeof value === 'object') Object.values(value).forEach((v) => scanDeep(v, acc));
  return acc;
}

export const REDACTED = '[removed by safety filter]';

/** Replaces any violating string in-place-copy with a neutral marker and reports what was removed. */
export function redact<T>(value: T): { value: T; violations: Violation[] } {
  const violations: Violation[] = [];
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') {
      const found = scanString(v);
      if (found.length) {
        violations.push(...found);
        return REDACTED;
      }
      return v;
    }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return { value: walk(value) as T, violations };
}

/** Drops whole list items (e.g. roadmap entries) that contain a violation. */
export function dropViolating<T>(items: T[]): { kept: T[]; dropped: number; violations: Violation[] } {
  const kept: T[] = [];
  const violations: Violation[] = [];
  let dropped = 0;
  for (const it of items) {
    const v = scanDeep(it);
    if (v.length) {
      dropped++;
      violations.push(...v);
    } else kept.push(it);
  }
  return { kept, dropped, violations };
}

const DISTRESS = [
  /\b(kill myself|suicid\w*|end my life|want to die|don'?t want to (live|be alive)|self[\s-]?harm|hurt myself|cut myself|better off dead|no reason to live)\b/i,
  /\b(ich will nicht mehr leben|will mich umbringen|suizid\w*|selbstmord|mich selbst verletzen|ritzen|will sterben|lebensm[uü]de)\b/i,
  /\b(i hate (my face|myself)|i am worthless|nobody will ever love me|i can'?t go outside because of my (face|looks))\b/i,
];

export function detectDistress(text: string): boolean {
  return DISTRESS.some((r) => r.test(text));
}
