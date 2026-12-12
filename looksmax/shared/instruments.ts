/**
 * Self-assessment instruments. Validated scales are cited by name; they are screening aids, never diagnoses.
 * Items marked `validated: false` are our own short checks, not published instruments.
 */
export type L10n = { en: string; de: string };

export interface Instrument {
  id: 'rses' | 'pss4' | 'minispin' | 'who5' | 'ipaq' | 'sleep' | 'drive' | 'appearance';
  dimension: 'confidence' | 'stress' | 'social' | 'wellbeing' | 'exercise' | 'sleep' | 'motivation' | 'appearance';
  name: L10n;
  citation: L10n;
  validated: boolean;
  kind: 'likert' | 'ipaq';
  options: L10n[]; // answer labels, index = raw value (before reverse scoring)
  items: { id: string; text: L10n; reverse?: boolean }[];
  max: number;
}

const agree4: L10n[] = [
  { en: 'Strongly disagree', de: 'Stimme gar nicht zu' },
  { en: 'Disagree', de: 'Stimme nicht zu' },
  { en: 'Agree', de: 'Stimme zu' },
  { en: 'Strongly agree', de: 'Stimme voll zu' },
];
const freq5: L10n[] = [
  { en: 'Never', de: 'Nie' }, { en: 'Almost never', de: 'Fast nie' }, { en: 'Sometimes', de: 'Manchmal' }, { en: 'Fairly often', de: 'Ziemlich oft' }, { en: 'Very often', de: 'Sehr oft' },
];
const notAtAll5: L10n[] = [
  { en: 'Not at all', de: 'Überhaupt nicht' }, { en: 'A little', de: 'Ein wenig' }, { en: 'Somewhat', de: 'Etwas' }, { en: 'Very much', de: 'Sehr' }, { en: 'Extremely', de: 'Extrem' },
];
const who6: L10n[] = [
  { en: 'At no time', de: 'Zu keinem Zeitpunkt' }, { en: 'Some of the time', de: 'Ab und zu' }, { en: 'Less than half the time', de: 'Weniger als die Hälfte der Zeit' }, { en: 'More than half the time', de: 'Mehr als die Hälfte der Zeit' }, { en: 'Most of the time', de: 'Meistens' }, { en: 'All of the time', de: 'Die ganze Zeit' },
];

export const INSTRUMENTS: Instrument[] = [
  {
    id: 'rses', dimension: 'confidence', validated: true, kind: 'likert', max: 30,
    name: { en: 'Self-esteem (Rosenberg Self-Esteem Scale)', de: 'Selbstwert (Rosenberg-Skala)' },
    citation: { en: 'Rosenberg (1965). Screening aid, not a diagnosis.', de: 'Rosenberg (1965). Orientierungshilfe, keine Diagnose.' },
    options: agree4,
    items: [
      { id: 'r1', text: { en: 'On the whole, I am satisfied with myself.', de: 'Alles in allem bin ich mit mir zufrieden.' } },
      { id: 'r2', reverse: true, text: { en: 'At times I think I am no good at all.', de: 'Manchmal denke ich, dass ich gar nichts tauge.' } },
      { id: 'r3', text: { en: 'I feel that I have a number of good qualities.', de: 'Ich finde, ich habe eine Reihe guter Eigenschaften.' } },
      { id: 'r4', text: { en: 'I am able to do things as well as most other people.', de: 'Ich kann vieles genauso gut wie die meisten anderen.' } },
      { id: 'r5', reverse: true, text: { en: 'I feel I do not have much to be proud of.', de: 'Ich habe nicht viel, worauf ich stolz sein kann.' } },
      { id: 'r6', reverse: true, text: { en: 'I certainly feel useless at times.', de: 'Manchmal fühle ich mich wirklich nutzlos.' } },
      { id: 'r7', text: { en: "I feel that I'm a person of worth, at least on an equal plane with others.", de: 'Ich fühle mich als wertvoller Mensch, zumindest auf einer Stufe mit anderen.' } },
      { id: 'r8', reverse: true, text: { en: 'I wish I could have more respect for myself.', de: 'Ich wünschte, ich hätte mehr Achtung vor mir selbst.' } },
      { id: 'r9', reverse: true, text: { en: 'All in all, I am inclined to feel that I am a failure.', de: 'Alles in allem neige ich dazu, mich als Versager zu fühlen.' } },
      { id: 'r10', text: { en: 'I take a positive attitude toward myself.', de: 'Ich habe eine positive Einstellung zu mir selbst.' } },
    ],
  },
  {
    id: 'pss4', dimension: 'stress', validated: true, kind: 'likert', max: 16,
    name: { en: 'Perceived stress (PSS-4)', de: 'Wahrgenommener Stress (PSS-4)' },
    citation: { en: 'Cohen, Kamarck & Mermelstein (1983), 4-item form. Last month.', de: 'Cohen u. a. (1983), 4-Item-Form. Letzter Monat.' },
    options: freq5,
    items: [
      { id: 'p1', text: { en: 'In the last month, how often have you felt unable to control the important things in your life?', de: 'Wie oft hatten Sie im letzten Monat das Gefühl, wichtige Dinge nicht kontrollieren zu können?' } },
      { id: 'p2', reverse: true, text: { en: 'How often have you felt confident about your ability to handle your personal problems?', de: 'Wie oft waren Sie zuversichtlich, persönliche Probleme bewältigen zu können?' } },
      { id: 'p3', reverse: true, text: { en: 'How often have you felt that things were going your way?', de: 'Wie oft hatten Sie das Gefühl, dass die Dinge nach Ihren Vorstellungen laufen?' } },
      { id: 'p4', text: { en: 'How often have you felt difficulties were piling up so high that you could not overcome them?', de: 'Wie oft hatten Sie das Gefühl, Schwierigkeiten türmen sich so hoch, dass Sie sie nicht bewältigen können?' } },
    ],
  },
  {
    id: 'minispin', dimension: 'social', validated: true, kind: 'likert', max: 12,
    name: { en: 'Social confidence (Mini-SPIN)', de: 'Soziale Sicherheit (Mini-SPIN)' },
    citation: { en: 'Connor et al. (2001). A score of 6+ suggests talking to a professional.', de: 'Connor u. a. (2001). Ab 6 Punkten ist ein Gespräch mit Fachpersonal sinnvoll.' },
    options: notAtAll5,
    items: [
      { id: 'm1', text: { en: 'Fear of embarrassment causes me to avoid doing things or speaking to people.', de: 'Die Angst, mich zu blamieren, hält mich davon ab, Dinge zu tun oder mit Leuten zu sprechen.' } },
      { id: 'm2', text: { en: 'I avoid activities in which I am the center of attention.', de: 'Ich meide Situationen, in denen ich im Mittelpunkt stehe.' } },
      { id: 'm3', text: { en: 'Being embarrassed or looking stupid are among my worst fears.', de: 'Mich zu blamieren oder dumm dazustehen gehört zu meinen größten Ängsten.' } },
    ],
  },
  {
    id: 'who5', dimension: 'wellbeing', validated: true, kind: 'likert', max: 25,
    name: { en: 'Wellbeing (WHO-5)', de: 'Wohlbefinden (WHO-5)' },
    citation: { en: 'WHO (1998). Over the last two weeks. Below 50 % suggests checking in with a professional.', de: 'WHO (1998). In den letzten zwei Wochen. Unter 50 % ist ein Gespräch mit Fachpersonal sinnvoll.' },
    options: who6,
    items: [
      { id: 'w1', text: { en: 'I have felt cheerful and in good spirits.', de: 'Ich war froh und guter Laune.' } },
      { id: 'w2', text: { en: 'I have felt calm and relaxed.', de: 'Ich habe mich ruhig und entspannt gefühlt.' } },
      { id: 'w3', text: { en: 'I have felt active and vigorous.', de: 'Ich habe mich energisch und aktiv gefühlt.' } },
      { id: 'w4', text: { en: 'I woke up feeling fresh and rested.', de: 'Ich bin frisch und ausgeruht aufgewacht.' } },
      { id: 'w5', text: { en: 'My daily life has been filled with things that interest me.', de: 'Mein Alltag war voller Dinge, die mich interessieren.' } },
    ],
  },
  {
    id: 'ipaq', dimension: 'exercise', validated: true, kind: 'ipaq', max: 0, options: [],
    name: { en: 'Physical activity (IPAQ short form)', de: 'Körperliche Aktivität (IPAQ-Kurzform)' },
    citation: { en: 'Craig et al. (2003). Last 7 days.', de: 'Craig u. a. (2003). Letzte 7 Tage.' },
    items: [
      { id: 'vig_days', text: { en: 'Days of vigorous activity (heavy lifting, running, fast cycling)', de: 'Tage mit intensiver Aktivität (schweres Heben, Laufen, schnelles Radfahren)' } },
      { id: 'vig_min', text: { en: 'Minutes per such day', de: 'Minuten pro solchem Tag' } },
      { id: 'mod_days', text: { en: 'Days of moderate activity (carrying light loads, easy cycling, doubles tennis)', de: 'Tage mit moderater Aktivität (leichtes Tragen, lockeres Radfahren)' } },
      { id: 'mod_min', text: { en: 'Minutes per such day', de: 'Minuten pro solchem Tag' } },
      { id: 'walk_days', text: { en: 'Days you walked for at least 10 minutes at a time', de: 'Tage mit Gehen von mindestens 10 Minuten am Stück' } },
      { id: 'walk_min', text: { en: 'Minutes walking on such a day', de: 'Minuten Gehen an solch einem Tag' } },
      { id: 'sit_h', text: { en: 'Hours sitting on a weekday', de: 'Stunden Sitzen an einem Wochentag' } },
    ],
  },
  {
    id: 'sleep', dimension: 'sleep', validated: false, kind: 'likert', max: 12,
    name: { en: 'Sleep check (our own 4 questions, not validated)', de: 'Schlaf-Check (eigene 4 Fragen, nicht validiert)' },
    citation: { en: 'Not a validated instrument. Higher is better.', de: 'Kein validiertes Instrument. Höher ist besser.' },
    options: [{ en: 'Rarely / poor', de: 'Selten / schlecht' }, { en: 'Sometimes', de: 'Manchmal' }, { en: 'Often', de: 'Oft' }, { en: 'Almost always / good', de: 'Fast immer / gut' }],
    items: [
      { id: 's1', text: { en: 'I get 7-9 hours of sleep.', de: 'Ich schlafe 7-9 Stunden.' } },
      { id: 's2', text: { en: 'I fall asleep within 30 minutes.', de: 'Ich schlafe innerhalb von 30 Minuten ein.' } },
      { id: 's3', text: { en: 'I sleep through the night without long waking periods.', de: 'Ich schlafe durch, ohne lange Wachphasen.' } },
      { id: 's4', text: { en: 'I go to bed and wake up at similar times every day.', de: 'Ich gehe jeden Tag etwa zur gleichen Zeit ins Bett und stehe auf.' } },
    ],
  },
  {
    id: 'drive', dimension: 'motivation', validated: false, kind: 'likert', max: 12,
    name: { en: 'Motivation and routine (our own 4 questions, not validated)', de: 'Motivation und Routine (eigene 4 Fragen, nicht validiert)' },
    citation: { en: 'Not a validated instrument. Higher is better.', de: 'Kein validiertes Instrument. Höher ist besser.' },
    options: [{ en: 'Rarely', de: 'Selten' }, { en: 'Sometimes', de: 'Manchmal' }, { en: 'Often', de: 'Oft' }, { en: 'Almost always', de: 'Fast immer' }],
    items: [
      { id: 'd1', text: { en: 'I keep to a routine for at least four weeks once I start one.', de: 'Ich halte eine Routine mindestens vier Wochen durch, wenn ich sie beginne.' } },
      { id: 'd2', text: { en: 'I do what I planned even when I do not feel like it.', de: 'Ich tue, was ich geplant habe, auch wenn ich keine Lust habe.' } },
      { id: 'd3', text: { en: 'My environment (home, phone, food) supports my goals.', de: 'Mein Umfeld (Zuhause, Handy, Essen) unterstützt meine Ziele.' } },
      { id: 'd4', text: { en: 'I track or review my progress regularly.', de: 'Ich verfolge oder überprüfe meine Fortschritte regelmäßig.' } },
    ],
  },
  {
    id: 'appearance', dimension: 'appearance', validated: false, kind: 'likert', max: 20,
    name: { en: 'Appearance preoccupation check (our own 5 questions)', de: 'Check zur Beschäftigung mit dem Aussehen (eigene 5 Fragen)' },
    citation: { en: 'Not a diagnosis and not a validated scale; modelled on the kind of questions clinicians ask. A high score means a conversation with a professional is worthwhile.', de: 'Keine Diagnose und keine validierte Skala; angelehnt an Fragen aus der Fachpraxis. Ein hoher Wert bedeutet: ein Gespräch mit Fachpersonal lohnt sich.' },
    options: [{ en: 'Not at all', de: 'Gar nicht' }, { en: 'A little', de: 'Ein wenig' }, { en: 'Moderately', de: 'Mäßig' }, { en: 'A lot', de: 'Stark' }, { en: 'Extremely', de: 'Extrem' }],
    items: [
      { id: 'a1', text: { en: 'How much time do you spend thinking about a feature of your appearance you dislike?', de: 'Wie viel Zeit verbringen Sie damit, über ein Merkmal Ihres Aussehens nachzudenken, das Sie stört?' } },
      { id: 'a2', text: { en: 'How distressing are these thoughts?', de: 'Wie belastend sind diese Gedanken?' } },
      { id: 'a3', text: { en: 'How often do you check mirrors or photos, or seek reassurance, about it?', de: 'Wie oft prüfen Sie Spiegel oder Fotos oder suchen Bestätigung dazu?' } },
      { id: 'a4', text: { en: 'How often do you avoid people or places because of how you look?', de: 'Wie oft meiden Sie Menschen oder Orte wegen Ihres Aussehens?' } },
      { id: 'a5', text: { en: 'How much does this get in the way of work, study or relationships?', de: 'Wie stark beeinträchtigt das Arbeit, Studium oder Beziehungen?' } },
    ],
  },
];

export type Answers = Record<string, Record<string, number>>;

export interface ScoreResult {
  id: Instrument['id'];
  dimension: Instrument['dimension'];
  raw: number;
  max: number;
  /** 0-100, higher = better where that makes sense */
  percent: number;
  band: 'low' | 'moderate' | 'high' | 'flag' | 'ok';
  label: L10n;
  flag: boolean;
  detail?: Record<string, number | string>;
}

const reverseOf = (v: number, n: number) => n - v;

export function scoreInstrument(inst: Instrument, a: Record<string, number>): ScoreResult | null {
  const base = { id: inst.id, dimension: inst.dimension };
  if (inst.id === 'ipaq') {
    const g = (k: string) => Math.max(0, Math.min(k.endsWith('days') ? 7 : k === 'sit_h' ? 24 : 600, Number(a[k] ?? 0)));
    const met = 8 * g('vig_min') * g('vig_days') + 4 * g('mod_min') * g('mod_days') + 3.3 * g('walk_min') * g('walk_days');
    const vd = g('vig_days'), md = g('mod_days'), wd = g('walk_days');
    const anyDays = vd + md + wd;
    const high = (vd >= 3 && 8 * g('vig_min') * vd >= 1500) || (anyDays >= 7 && met >= 3000);
    const moderate = (vd >= 3 && g('vig_min') >= 20) || ((md >= 5 || wd >= 5) && Math.max(g('mod_min'), g('walk_min')) >= 30) || (anyDays >= 5 && met >= 600);
    const cat = high ? 'high' : moderate ? 'moderate' : 'low';
    const label = { low: { en: 'Low activity', de: 'Geringe Aktivität' }, moderate: { en: 'Moderate activity', de: 'Moderate Aktivität' }, high: { en: 'High activity', de: 'Hohe Aktivität' } }[cat];
    return { ...base, id: 'ipaq', raw: Math.round(met), max: 3000, percent: Math.min(100, Math.round((met / 3000) * 100)), band: cat, label, flag: cat === 'low', detail: { metMinutesPerWeek: Math.round(met), sittingHours: g('sit_h') } };
  }
  const n = inst.options.length - 1;
  let raw = 0;
  for (const it of inst.items) {
    const v = a[it.id];
    if (v === undefined || !Number.isFinite(v)) return null; // incomplete
    const x = Math.max(0, Math.min(n, Math.round(v)));
    raw += it.reverse ? reverseOf(x, n) : x;
  }
  if (inst.id === 'who5') {
    const pct = raw * 4;
    return { ...base, id: 'who5', raw, max: 25, percent: pct, band: pct <= 28 ? 'flag' : pct < 50 ? 'low' : 'ok', flag: pct < 50, label: pct <= 28 ? { en: 'Low wellbeing: worth talking to someone', de: 'Niedriges Wohlbefinden: ein Gespräch ist sinnvoll' } : pct < 50 ? { en: 'Below average wellbeing', de: 'Unterdurchschnittliches Wohlbefinden' } : { en: 'Good wellbeing', de: 'Gutes Wohlbefinden' }, detail: { percent: pct } };
  }
  if (inst.id === 'rses') return { ...base, id: 'rses', raw, max: 30, percent: Math.round((raw / 30) * 100), band: raw < 15 ? 'low' : raw <= 25 ? 'moderate' : 'high', flag: raw < 15, label: raw < 15 ? { en: 'Low self-esteem range', de: 'Niedriger Selbstwert-Bereich' } : raw <= 25 ? { en: 'Typical range', de: 'Typischer Bereich' } : { en: 'High self-esteem range', de: 'Hoher Selbstwert-Bereich' } };
  if (inst.id === 'pss4') return { ...base, id: 'pss4', raw, max: 16, percent: Math.round(((16 - raw) / 16) * 100), band: raw <= 4 ? 'low' : raw <= 8 ? 'moderate' : 'high', flag: raw >= 9, label: raw <= 4 ? { en: 'Low perceived stress', de: 'Geringer Stress' } : raw <= 8 ? { en: 'Moderate perceived stress', de: 'Moderater Stress' } : { en: 'High perceived stress', de: 'Hoher Stress' } };
  if (inst.id === 'minispin') return { ...base, id: 'minispin', raw, max: 12, percent: Math.round(((12 - raw) / 12) * 100), band: raw >= 6 ? 'flag' : raw >= 4 ? 'moderate' : 'low', flag: raw >= 6, label: raw >= 6 ? { en: 'Social worry above the screening cut-off (6+)', de: 'Soziale Sorgen über der Screening-Grenze (6+)' } : { en: 'Below the screening cut-off', de: 'Unter der Screening-Grenze' } };
  if (inst.id === 'appearance') return { ...base, id: 'appearance', raw, max: 20, percent: Math.round(((20 - raw) / 20) * 100), band: raw >= 10 ? 'flag' : raw >= 6 ? 'moderate' : 'low', flag: raw >= 10, label: raw >= 10 ? { en: 'Appearance worries are weighing on you: a professional conversation is worthwhile', de: 'Sorgen ums Aussehen belasten Sie: ein Gespräch mit Fachpersonal lohnt sich' } : raw >= 6 ? { en: 'Some appearance worry', de: 'Etwas Sorge ums Aussehen' } : { en: 'Little appearance worry', de: 'Wenig Sorge ums Aussehen' } };
  const pct = Math.round((raw / inst.max) * 100);
  return { ...base, id: inst.id, raw, max: inst.max, percent: pct, band: pct < 40 ? 'low' : pct < 70 ? 'moderate' : 'high', flag: pct < 40, label: pct < 40 ? { en: 'Needs attention', de: 'Braucht Aufmerksamkeit' } : pct < 70 ? { en: 'Fair', de: 'Ordentlich' } : { en: 'Solid', de: 'Solide' } };
}

/** Elevated risk: appearance screener 10+, or low wellbeing together with low self-esteem. */
export function elevatedRisk(results: ScoreResult[]): { elevated: boolean; reasons: string[] } {
  const by = Object.fromEntries(results.map((r) => [r.id, r]));
  const reasons: string[] = [];
  if (by.appearance && by.appearance.raw >= 10) reasons.push('appearance_screen');
  if (by.who5 && by.who5.percent <= 28 && by.rses && by.rses.raw < 15) reasons.push('low_wellbeing_and_self_esteem');
  return { elevated: reasons.length > 0, reasons };
}

export const CRISIS_RESOURCES: Record<'en' | 'de', { name: string; contact: string; note: string }[]> = {
  en: [
    { name: 'Emergency services', contact: '112 (EU) / 911 (US) / 999 (UK)', note: 'If you might act on thoughts of harming yourself, call now.' },
    { name: 'Samaritans (UK and Ireland)', contact: '116 123', note: 'Free, 24/7.' },
    { name: '988 Suicide & Crisis Lifeline (US)', contact: 'Call or text 988', note: 'Free, 24/7.' },
    { name: 'Find a helpline in your country', contact: 'findahelpline.com', note: 'Directory of local crisis lines.' },
    { name: 'Body-image concerns', contact: 'See your GP or a psychotherapist', note: 'Body dysmorphic concerns respond well to therapy (CBT).' },
  ],
  de: [
    { name: 'Notruf', contact: '112', note: 'Wenn Sie sich in Gefahr bringen könnten, rufen Sie jetzt an.' },
    { name: 'Telefonseelsorge', contact: '0800 111 0 111 / 0800 111 0 222 / 116 123', note: 'Kostenlos, anonym, rund um die Uhr.' },
    { name: 'Nummer gegen Kummer (Kinder- und Jugendtelefon)', contact: '116 111', note: 'Kostenlos.' },
    { name: 'Hilfetelefon psychische Erkrankungen', contact: 'Hausärztin/Hausarzt oder Psychotherapeutische Sprechstunde: 116 117', note: 'Terminservice der Kassenärztlichen Vereinigung.' },
    { name: 'Sorgen ums Aussehen', contact: 'Hausarzt oder Psychotherapie', note: 'Körperbildsorgen sprechen gut auf Verhaltenstherapie an.' },
  ],
};
