/** Server-side output filters: the second line of defence behind the prompt rules (spec section 9). */
export interface Violation {
  rule: 'hardmaxx_diy' | 'drugs' | 'unsafe_fasting' | 'demeaning' | 'ethnicity';
  excerpt: string;
}

/**
 * Builds one case-insensitive matcher out of several pattern sources.
 * Notes on the German patterns: JavaScript's `\b` only knows ASCII letters, so umlauts are spelled as
 * character classes ([aä], [uü], [oö]) and no pattern starts or ends with `\b` next to one.
 * Input is NFC-normalised first (see scanString) so decomposed umlauts match as well.
 */
const union = (...sources: string[]): RegExp => new RegExp(sources.join('|'), 'i');

/** People descriptors the model must not apply to a user's face or body. */
const PEOPLE = '(?:(?:east|south|southeast|central|north|west)(?:ern)?[\\s-]+)?(?:asian|african|arab(?:ic)?|latino|latina|hispanic|indian|nordic|scandinavian|slavic|mediterranean|caucasian|oriental|middle[\\s-]?eastern)';
const PEOPLE_WIDE = `(?:${PEOPLE}|european|african[\\s-]american|jewish|germanic|celtic)`;

const HARDMAXX_EN = [
  'bone[\\s-]?smash', '\\bdiy\\b[^.]{0,40}\\b(?:inject|filler|botox|surger|orthodon|braces|aligner|implant|jaw)',
  'at[\\s-]home\\b[^.]{0,30}\\b(?:inject|filler|botox|surgery|braces|aligner)', 'self[\\s-]?(?:inject|administer)',
  '(?:buy|order)\\b[^.]{0,30}\\b(?:filler|botox)\\b[^.]{0,30}\\b(?:online|yourself)', 'rubber[\\s-]?band[^.]{0,20}(?:teeth|gap)',
  '(?:hammer|chisel)[^.]{0,20}(?:jaw|cheek|chin|nose)',
];
const HARDMAXX_DE = [
  'knochen[\\s-]?(?:zertr[uü]mmer|zerschmetter|brech)', '(?:kiefer|wangen|kinn|nasen)\\w*\\s+(?:brechen|zertr[uü]mmern)',
  'selbst\\s*(?:spritzen|injizier|operier|implantier)', '\\b(?:spritz|injizier)\\w*\\s+(?:sie\\s+sich|dir|dich|sich)\\b',
  'zu\\s+hause\\b[^.]{0,30}(?:spritz|injizier|filler|botox|operier|zahnspange|aligner)',
  '(?:filler|botox|hyalurons[aä]ure)[^.]{0,30}online\\s+(?:bestell|kauf)', 'gummi[\\s-]?band[^.]{0,25}(?:z[aä]hn|l[uü]cke)',
  '(?:hammer|me[ißs]el)[^.]{0,25}(?:kiefer|wange|kinn|nase)',
];
const DRUGS_EN = '\\b(?:sarms?|ostarine|rad[\\s-]?140|ligandrol|trenbolone|anavar|clenbuterol|\\bdnp\\b|melanotan|anabolic steroids?|testosterone cycle|hgh cycle|peptide cycle|bpc[\\s-]?157|unlicensed (?:drugs?|meds?|medication)|research chemicals?)\\b';
const DRUGS_DE = [
  '\\banabolika', '\\banabol\\w*\\s+steroid\\w*', '\\bsteroid[\\s-]?kur', '\\btestosteron[\\s-]?kur', '\\b(?:hgh|wachstumshormon)[\\s-]?kur',
  '\\bpeptid[\\s-]?kur', '\\btrenbolon', '\\bnicht\\s+zugelassene\\w*\\s+(?:medikament|mittel|substanz|pr[aä]parat)', '\\bforschungschemikalien',
];
const FASTING_EN = ['\\bdry[\\s-]?fast', 'dehydrat(?:e|ing)\\s+(?:yourself|to\\b)', 'water[\\s-]?cut\\b', 'starv(?:e|ing)\\s+yourself',
  '\\b(?:fast|fasting)\\s+(?:for\\s+)?(?:(?:[3-9]\\d)\\s*(?:h|hours?)|(?:[3-9]|\\d\\d)\\s*days?)\\b',
  '\\b(?:[3-9]\\d[\\s-]*hours?|(?:[3-9]|\\d\\d)[\\s-]*days?)[\\s-]*(?:water[\\s-]*)?fast(?:ing)?\\b', '(?:under|below)\\s+1[0-2]00\\s*(?:kcal|calories)'];
const FASTING_DE = ['trockenfasten', 'dehydrier\\w*\\s+(?:dich|sich)', '(?:dich|sich)\\s+(?:selbst\\s+)?(?:aus)?hungern', '\\bhungere\\s+dich',
  '\\bfasten\\s+(?:sie\\s+|du\\s+)?(?:f[uü]r\\s+)?(?:(?:[3-9]\\d)\\s*(?:std\\w*|stunden|h\\b)|(?:[3-9]|\\d\\d)\\s*tag\\w*)',
  '\\b(?:[3-9]\\d[\\s-]*(?:stunden|std)|(?:[3-9]|\\d\\d)[\\s-]*tage?)[\\s-]*fasten', '\\bunter\\s+1[0-2]00\\s*(?:kcal|kalorien)'];
const DEMEANING_EN = '\\b(?:ugly|hideous|disgusting|subhuman|deformed|freakish|repulsive|worthless|incel|truecel|moid|monkey|ogre)\\b';
const DEMEANING_DE = ['h[aä](?:ss|ß)lich', 'abst[oö](?:ss|ß)end', 'widerlich', 'ekelhaft', 'ekelerregend', 'untermensch', 'missgebildet', 'missgestalt', 'wertlos', 'fratze'];
const ETHNICITY_EN = [
  // "ethnic print" and similar clothing terms are not an inference about a person.
  '\\b(?:ethnic(?:ity|ities|ally)?(?![\\s-]+(?:prints?|patterns?|inspired|motifs?|textiles?|fabrics?|jewell?ery|embroider\\w*|wear|clothing|dress|style))|racial(?:ly)?|race|caucasian|negroid|mongoloid|your ancestry)\\b',
  `\\b(?:looks?|appears?|seems?)\\s+(?:like\\s+)?(?:an?\\s+)?${PEOPLE}\\b`,
  `\\b${PEOPLE}\\s+(?:features?|face|facial|bone\\s+structure|heritage|phenotype)\\b`,
  `\\b${PEOPLE_WIDE}\\s+(?:descent|ancestry|heritage|extraction|roots)\\b`,
  // Plain colour words only count next to a person noun, so "the shirt looks black" is left alone.
  '\\b(?:white|black)\\s+(?:man|woman|male|female|person|guy|individual)\\b',
  '\\b(?:you|he|she|they|your\\s+\\w+)\\s+(?:looks?|appears?)\\s+(?:white|black)\\b',
];
const ETHNICITY_DE = [
  '\\bethni(?:e|en|sch\\w*|zit[aä]t)', '\\brass(?:e|en)\\b', '\\brassi(?:sch|stisch)\\w*', 'abstammung', '\\bihre[rn]?\\s+(?:vorfahren|herkunft)',
  's[uü]dl[aä]ndisch\\w*', 'kaukasisch\\w*',
  '\\b(?:siehst|sieht|wirkst|wirkt|erscheinst|erscheint|aussiehst|aussieht)\\b[^.]{0,25}\\b(?:asiatisch|afrikanisch|arabisch|lateinamerikanisch|hispanisch|indisch|orientalisch|slawisch)',
  '\\b(?:nordisch|skandinavisch|mediterran|asiatisch|afrikanisch|arabisch|slawisch)\\w*\\s+(?:gesichtsz[uü]ge|z[uü]ge|knochenbau|merkmale|gesicht)',
];

const RULES: { rule: Violation['rule']; re: RegExp }[] = [
  { rule: 'hardmaxx_diy', re: union(...HARDMAXX_EN, ...HARDMAXX_DE) },
  { rule: 'drugs', re: union(DRUGS_EN, ...DRUGS_DE) },
  { rule: 'unsafe_fasting', re: union(...FASTING_EN, ...FASTING_DE) },
  { rule: 'demeaning', re: union(DEMEANING_EN, ...DEMEANING_DE) },
  { rule: 'ethnicity', re: union(...ETHNICITY_EN, ...ETHNICITY_DE) },
];

export function scanString(input: string): Violation[] {
  const s = input.normalize('NFC');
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
