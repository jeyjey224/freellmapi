import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { headDiff, silhouetteWidth, state } from './images.js';

export interface FixtureCtx {
  schemaName: string;
  system: string;
  prompt: string;
  images: { data: Buffer; mime: string }[];
  de: boolean;
}

const t = (c: FixtureCtx, en: string, de: string): string => (c.de ? de : en);
const seedOf = (c: FixtureCtx): number => parseInt(createHash('sha256').update(c.images[0]?.data ?? Buffer.from(c.schemaName)).digest('hex').slice(0, 8), 16);
const passOf = (c: FixtureCtx): number => Number(/pass (\d+) of/.exec(c.prompt)?.[1] ?? 1);
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const r1 = (n: number) => Math.round(n * 10) / 10;

const FEATURES: [string, string, string, number, 'changeable' | 'partly-changeable' | 'largely-genetic', 'strong' | 'moderate' | 'weak' | 'aesthetic-opinion'][] = [
  ['symmetry', 'Facial symmetry', 'Gesichtssymmetrie', 6.2, 'largely-genetic', 'moderate'],
  ['proportions', 'Proportions and harmony', 'Proportionen und Harmonie', 6.0, 'largely-genetic', 'aesthetic-opinion'],
  ['jawline', 'Jawline definition', 'Kieferkontur', 5.6, 'partly-changeable', 'moderate'],
  ['chin', 'Chin projection', 'Kinnprojektion', 5.8, 'largely-genetic', 'moderate'],
  ['cheekbones', 'Cheekbone structure', 'Jochbeinstruktur', 5.9, 'largely-genetic', 'aesthetic-opinion'],
  ['eyes', 'Eye shape and eye area', 'Augenform und Augenpartie', 6.4, 'partly-changeable', 'moderate'],
  ['brows', 'Eyebrow position and shape', 'Augenbrauen', 5.4, 'changeable', 'moderate'],
  ['nose', 'Nose proportions', 'Nasenproportionen', 6.0, 'largely-genetic', 'aesthetic-opinion'],
  ['lips', 'Lip proportions', 'Lippenproportionen', 6.1, 'largely-genetic', 'aesthetic-opinion'],
  ['skin', 'Skin quality and texture', 'Hautqualität und Textur', 5.1, 'changeable', 'strong'],
  ['hairline', 'Hairline', 'Haaransatz', 6.3, 'partly-changeable', 'moderate'],
  ['hair', 'Hair density and styling', 'Haardichte und Styling', 5.7, 'changeable', 'moderate'],
  ['facialHair', 'Facial-hair suitability', 'Bart-Eignung', 5.4, 'changeable', 'weak'],
  ['structure', 'Overall structure', 'Gesamtstruktur', 6.0, 'largely-genetic', 'aesthetic-opinion'],
];

function faceAnalysis(c: FixtureCtx) {
  const seed = seedOf(c);
  const pass = passOf(c);
  const hasProfile = /profile/i.test(c.prompt) && /side/i.test(c.prompt);
  const features = FEATURES.map(([key, en, de, base, change, ev], i) => {
    const personal = (((seed >> (i % 16)) & 7) - 3.5) * 0.28; // stable per-person offset
    const noise = ((((seed >> ((i + pass * 3) % 20)) & 3) - 1.5) * 0.3) + (pass % 2 === 0 ? 0.15 : -0.1);
    const na = key === 'chin' && !hasProfile;
    const score = na ? null : r1(clamp(base + personal + noise, 3.2, 8.4));
    return {
      key,
      notAssessable: na,
      notAssessableReason: na ? t(c, 'Chin projection needs a true side profile; only a front view was supplied.', 'Die Kinnprojektion braucht ein echtes Profilfoto; es lag nur eine Frontalansicht vor.') : null,
      score,
      confidence: key === 'skin' || key === 'hair' ? 'medium' : na ? 'low' : 'medium',
      evidence: na ? [] : [t(c, `Visible in the frontal photo: ${en.toLowerCase()} reads as ${score! >= 6 ? 'slightly above' : 'near'} the adult average at this lighting.`, `Im Frontalfoto sichtbar: ${de} liegt bei diesem Licht ${score! >= 6 ? 'leicht über' : 'nahe an'} dem Erwachsenendurchschnitt.`), t(c, 'Synthetic test evidence: no real face was assessed.', 'Synthetische Testbelege: es wurde kein echtes Gesicht bewertet.')],
      summary: na ? t(c, 'Not assessable from the supplied views.', 'Aus den vorliegenden Ansichten nicht beurteilbar.') : t(c, `${en}: ${score! >= 6 ? 'a relative strength' : 'average, with room to improve through the steps below'}. Single-photo estimate; lighting and expression add noise.`, `${de}: ${score! >= 6 ? 'eine relative Stärke' : 'durchschnittlich, mit Potenzial durch die folgenden Schritte'}. Schätzung aus einem Foto; Licht und Mimik erzeugen Rauschen.`),
      recommendations: change === 'largely-genetic' ? [t(c, 'Frame this trait with haircut and grooming rather than trying to change it.', 'Setze diese Eigenschaft durch Haarschnitt und Pflege in Szene, statt sie verändern zu wollen.')] : [t(c, 'Follow the matching roadmap item consistently for 8-12 weeks, then re-photograph under the same light.', 'Folge dem passenden Roadmap-Punkt 8-12 Wochen konsequent und fotografiere danach bei gleichem Licht erneut.')],
      changeability: change,
      achievableChange: change === 'largely-genetic' ? t(c, 'Bone structure and cartilage are fixed in adulthood; only styling shifts perception.', 'Knochen- und Knorpelstruktur sind im Erwachsenenalter fix; nur Styling verändert die Wahrnehmung.') : t(c, 'Realistic visible change within 2-4 months with consistent habits.', 'Realistisch sichtbare Veränderung innerhalb von 2-4 Monaten bei konsequenten Gewohnheiten.'),
      evidenceLevel: ev,
    };
  });
  const scored = features.filter((f) => f.score != null).sort((a, b) => b.score! - a.score!);
  return {
    headline: t(c, 'Balanced features, with grooming and skin as the clearest levers', 'Ausgewogene Züge; Pflege und Haut sind die klarsten Stellschrauben'),
    overall: t(c, 'MOCK ASSESSMENT. Overall the photo shows an average-to-slightly-above-average adult face. Structure is balanced; the biggest visible gaps are skin evenness, eyebrow grooming and hair styling, all of which are changeable. Scores are photo-based estimates with real uncertainty and say nothing about your worth.', 'MOCK-BEWERTUNG. Insgesamt zeigt das Foto ein durchschnittliches bis leicht überdurchschnittliches Erwachsenengesicht. Die Struktur ist ausgewogen; die größten sichtbaren Lücken sind Hautebenmäßigkeit, Brauenpflege und Haarstyling, alle veränderbar. Die Werte sind fotobasierte Schätzungen mit echter Unsicherheit und sagen nichts über deinen Wert.'),
    features,
    strongest: scored.slice(0, 2).map((f) => f.key),
    weakest: scored.slice(-2).map((f) => f.key),
    limitations: [t(c, 'One photo per angle: lens distortion, expression and lighting move scores by roughly +-0.5.', 'Ein Foto pro Winkel: Linsenverzerrung, Mimik und Licht verschieben Werte um etwa +-0,5.'), t(c, 'Golden-ratio style proportions are aesthetic opinion, not measured fact.', 'Goldener-Schnitt-Proportionen sind ästhetische Meinung, keine Messwerte.')],
    annotations: [
      { feature: 'eyes', kind: 'line', view: 'front', points: [{ x: 0.3, y: 0.4 }, { x: 0.7, y: 0.4 }], label: t(c, 'Eye line', 'Augenlinie') },
      { feature: 'jawline', kind: 'line', view: 'front', points: [{ x: 0.3, y: 0.62 }, { x: 0.5, y: 0.73 }, { x: 0.7, y: 0.62 }], label: t(c, 'Jaw contour', 'Kieferkontur') },
      { feature: 'brows', kind: 'region', view: 'front', points: [{ x: 0.28, y: 0.34 }, { x: 0.46, y: 0.34 }, { x: 0.46, y: 0.37 }, { x: 0.28, y: 0.37 }], label: t(c, 'Left brow', 'Linke Braue') },
      { feature: 'skin', kind: 'region', view: 'front', points: [{ x: 0.3, y: 0.45 }, { x: 0.7, y: 0.45 }, { x: 0.7, y: 0.6 }, { x: 0.3, y: 0.6 }], label: t(c, 'Cheek texture', 'Wangentextur') },
    ],
  };
}

const roadmap = (c: FixtureCtx) => {
  const item = (title: string, horizon: string, category: string, what: string, why: string, how: string[], difficulty: number, lo: number, hi: number, impact: number, spread: number, time: string, ev: string, feature: string | null, extra: Partial<Record<string, unknown>> = {}) => ({ title, horizon, category, what, why, how, difficulty, costMin: lo, costMax: hi, currency: 'EUR', impact: { score: impact, low: Math.max(0, impact - spread), high: Math.min(10, impact + spread) }, timeToEffect: time, evidenceLevel: ev, safety: [], hardmaxx: false, requiresSpecialist: false, linkedFeature: feature, ...extra });
  return {
    summary: t(c, 'Start with the cheap, safe levers (haircut, brows, skin basics, fit), build the routines next, and only then consider professional options.', 'Beginne mit den günstigen, sicheren Hebeln (Haarschnitt, Brauen, Hautbasis, Passform), baue danach Routinen auf und erwäge erst dann professionelle Optionen.'),
    items: [
      item(t(c, 'Book a structured haircut that suits your face shape', 'Haarschnitt passend zur Gesichtsform buchen'), 'immediate', 'haircut', t(c, 'A tapered cut with texture on top.', 'Ein Taper-Schnitt mit Textur oben.'), t(c, 'Hair framing is the largest quick change to perceived proportions.', 'Die Haarrahmung ist die größte schnelle Veränderung der wahrgenommenen Proportionen.'), [t(c, 'Show your barber the matching archetype from the Hair page.', 'Zeige dem Friseur den passenden Archetyp von der Haar-Seite.'), t(c, 'Ask for a #2 to #4 taper and 6-8 cm on top.', 'Bitte um einen Taper (2-4 mm) und 6-8 cm oben.')], 1, 20, 45, 7.5, 1, t(c, 'Same day', 'Am selben Tag'), 'moderate', 'hair'),
      item(t(c, 'Clean up and shape the eyebrows', 'Augenbrauen säubern und formen'), 'immediate', 'eyebrows', t(c, 'Remove stray hairs below the brow line only.', 'Nur vereinzelte Haare unterhalb der Brauenlinie entfernen.'), t(c, 'Tidy brows sharpen the eye area at almost no cost.', 'Gepflegte Brauen schärfen die Augenpartie fast kostenlos.'), [t(c, 'Brush up, trim only what extends beyond the natural line.', 'Nach oben bürsten, nur Überstehendes kürzen.'), t(c, 'Never over-pluck; leave the natural arch.', 'Nicht übertrieben zupfen; den natürlichen Bogen lassen.')], 1, 0, 15, 5, 1.5, t(c, '1 week', '1 Woche'), 'moderate', 'brows'),
      item(t(c, 'Start a basic AM/PM skin routine', 'Einfache Haut-Routine morgens/abends starten'), 'immediate', 'skincare', t(c, 'Gentle cleanser, moisturiser, daily SPF 30+.', 'Milder Reiniger, Feuchtigkeitspflege, täglich LSF 30+.'), t(c, 'Sun protection and barrier care have the strongest evidence for skin quality.', 'Sonnenschutz und Barrierepflege haben die stärkste Evidenz für Hautqualität.'), [t(c, 'Cleanse, moisturise, apply SPF every morning.', 'Reinigen, eincremen, jeden Morgen LSF auftragen.'), t(c, 'Evenings: cleanse and moisturise only for the first 4 weeks.', 'Abends: die ersten 4 Wochen nur reinigen und eincremen.')], 1, 25, 60, 7, 1.5, t(c, '6-12 weeks', '6-12 Wochen'), 'strong', 'skin'),
      item(t(c, 'Fix the fit of your most-worn clothes', 'Passform der meistgetragenen Kleidung korrigieren'), 'immediate', 'clothing', t(c, 'Tailor sleeves and hems of 3 core pieces.', 'Ärmel und Säume von 3 Kernteilen ändern lassen.'), t(c, 'Fit changes silhouette more than brand or price.', 'Passform verändert die Silhouette mehr als Marke oder Preis.'), [t(c, 'Shoulder seam on the bone; sleeve ends at the wrist.', 'Schulternaht am Knochen; Ärmel enden am Handgelenk.')], 2, 30, 90, 6.5, 1.5, t(c, '1-2 weeks', '1-2 Wochen'), 'moderate', 'structure'),
      item(t(c, 'Add retinoid at night', 'Abends Retinoid ergänzen'), 'short', 'skincare', t(c, 'Introduce an over-the-counter retinoid 2 nights a week.', 'Ein rezeptfreies Retinoid 2 Abende pro Woche einführen.'), t(c, 'Retinoids improve texture and tone with strong evidence.', 'Retinoide verbessern Textur und Ton mit starker Evidenz.'), [t(c, 'Pea-sized amount, build to every other night.', 'Erbsengroße Menge, langsam auf jeden zweiten Abend steigern.')], 2, 15, 40, 6.5, 1.5, t(c, '8-16 weeks', '8-16 Wochen'), 'strong', 'skin', { safety: [t(c, 'Avoid in pregnancy; see a dermatologist for persistent irritation.', 'In der Schwangerschaft meiden; bei anhaltender Reizung Hautarzt aufsuchen.')] }),
      item(t(c, 'Three strength sessions per week', 'Drei Krafteinheiten pro Woche'), 'short', 'fitness', t(c, 'Full-body progressive overload.', 'Ganzkörpertraining mit progressiver Steigerung.'), t(c, 'Posture and body composition change how the whole frame reads.', 'Haltung und Körperzusammensetzung verändern, wie der ganze Körper wirkt.'), [t(c, 'Squat, press, row, hinge; add load slowly.', 'Kniebeuge, Drücken, Rudern, Hüftbeuge; Last langsam steigern.')], 3, 0, 40, 6, 2, t(c, '3-6 months', '3-6 Monate'), 'strong', null),
      item(t(c, 'Fix sleep timing', 'Schlafrhythmus stabilisieren'), 'short', 'routine', t(c, 'Same bedtime and wake time within 45 minutes.', 'Gleiche Schlaf- und Aufstehzeit innerhalb von 45 Minuten.'), t(c, 'Sleep affects skin, eye area and mood.', 'Schlaf beeinflusst Haut, Augenpartie und Stimmung.'), [t(c, 'Screens off 45 minutes before bed.', 'Bildschirme 45 Minuten vor dem Schlafen aus.')], 2, 0, 0, 6, 2, t(c, '2-4 weeks', '2-4 Wochen'), 'strong', 'skin'),
      item(t(c, 'Posture work for neck and shoulders', 'Haltungstraining für Nacken und Schultern'), 'short', 'posture', t(c, 'Ten minutes of mobility and rows, five days a week.', 'Zehn Minuten Mobilität und Rudern, fünf Tage pro Woche.'), t(c, 'Head position changes jaw and neck appearance in photos.', 'Die Kopfhaltung verändert Kiefer- und Halswirkung auf Fotos.'), [t(c, 'Chin-tuck holds, band pull-aparts.', 'Chin-Tucks, Band-Pull-Aparts.')], 2, 0, 20, 4.5, 2, t(c, '6-10 weeks', '6-10 Wochen'), 'moderate', 'structure'),
      item(t(c, 'Build a 12-piece capsule wardrobe', 'Eine 12-teilige Capsule-Garderobe aufbauen'), 'short', 'styling', t(c, 'Fill the gaps found in the wardrobe gap analysis.', 'Die Lücken aus der Garderoben-Lückenanalyse schließen.'), t(c, 'Reliable combinations reduce decision fatigue and raise consistency.', 'Verlässliche Kombinationen reduzieren Entscheidungsmüdigkeit.'), [t(c, 'Buy in this order: shoes, trousers, outer layer.', 'In dieser Reihenfolge kaufen: Schuhe, Hose, Oberbekleidung.')], 3, 150, 450, 6, 1.5, t(c, '1-3 months', '1-3 Monate'), 'moderate', null),
      item(t(c, 'Dental check and professional cleaning', 'Zahnkontrolle und professionelle Reinigung'), 'long', 'dental', t(c, 'Book a dentist check-up and cleaning.', 'Zahnkontrolle und professionelle Zahnreinigung buchen.'), t(c, 'Teeth colour and alignment frame every smile.', 'Zahnfarbe und -stellung prägen jedes Lächeln.'), [t(c, 'Ask about whitening options and orthodontic assessment.', 'Nach Aufhellung und kieferorthopädischer Beurteilung fragen.')], 2, 60, 150, 5.5, 2, t(c, '1 visit', '1 Termin'), 'strong', 'lips', { safety: [t(c, 'Only licensed dentists should whiten or straighten teeth.', 'Aufhellen oder Richten nur durch zugelassene Zahnärzte.')], requiresSpecialist: true }),
      item(t(c, 'Dermatology consult for texture and marks', 'Hautarzt-Beratung zu Textur und Unreinheiten'), 'long', 'dermatology', t(c, 'Discuss professional options for persistent texture issues.', 'Professionelle Optionen bei anhaltenden Texturproblemen besprechen.'), t(c, 'Prescription options and in-clinic treatments can outperform OTC care.', 'Verschreibungspflichtige Optionen und Behandlungen können OTC-Pflege übertreffen.'), [t(c, 'Bring photos and your current routine.', 'Fotos und aktuelle Routine mitbringen.')], 3, 80, 400, 6, 2, t(c, '3-6 months', '3-6 Monate'), 'strong', 'skin', { hardmaxx: true, requiresSpecialist: true, safety: [t(c, 'Talk to a licensed dermatologist. Risks and downtime depend on the treatment.', 'Sprich mit einer approbierten Hautärztin bzw. einem Hautarzt. Risiken und Ausfallzeit hängen von der Behandlung ab.')] }),
      item(t(c, 'Orthodontic assessment (optional)', 'Kieferorthopädische Beurteilung (optional)'), 'long', 'dental', t(c, 'A single consult to learn whether alignment treatment is worthwhile.', 'Ein einzelnes Beratungsgespräch, ob eine Behandlung sinnvoll ist.'), t(c, 'Alignment is a medical decision, not a DIY one.', 'Zahnstellung ist eine medizinische Entscheidung, kein Selbstversuch.'), [t(c, 'Book a licensed orthodontist; compare two opinions.', 'Approbierten Kieferorthopäden aufsuchen; zwei Meinungen vergleichen.')], 4, 0, 150, 4.5, 2.5, t(c, 'Months', 'Monate'), 'moderate', 'chin', { hardmaxx: true, requiresSpecialist: true, safety: [t(c, 'Treatment takes months and carries risks; only a licensed specialist should decide.', 'Die Behandlung dauert Monate und hat Risiken; nur ein zugelassener Facharzt entscheidet.')] }),
    ],
  };
};

const HAIR = ['crew-cut', 'textured-crop', 'taper-fade', 'side-part', 'quiff', 'slick-back', 'buzz', 'long-layers', 'curly-top', 'undercut', 'french-crop', 'ivy-league'];
const grooming = (c: FixtureCtx) => {
  const step = (s: string, p: string, ing: string[], why: string, ev = 'strong') => ({ step: s, productType: p, keyIngredients: ing, why, evidenceLevel: ev });
  return {
    summary: t(c, 'MOCK ASSESSMENT. An oval-to-square face with medium-density, slightly wavy hair. Short sides with texture on top will add structure.', 'MOCK-BEWERTUNG. Ein ovales bis eckiges Gesicht mit mitteldichtem, leicht welligem Haar. Kurze Seiten mit Textur oben geben Struktur.'),
    faceShape: 'oval',
    faceShapeNotes: t(c, 'Width of forehead and jaw are close; length is about 1.4x width.', 'Stirn- und Kieferbreite liegen nah beieinander; die Länge beträgt etwa das 1,4-Fache der Breite.'),
    hair: { type: 'wavy', texture: 'medium', density: 'medium', hairline: 'straight', notes: t(c, 'No visible recession in the supplied photo.', 'Im Foto ist kein Rückgang erkennbar.') },
    hairstyles: [
      { key: 'textured-crop', name: 'Textured crop', fit: 'strong', why: t(c, 'Adds top volume to balance a slightly long face.', 'Gibt oben Volumen und balanciert ein leicht langes Gesicht.'), askBarber: t(c, 'Short taper sides, 5-7 cm textured top, point-cut ends.', 'Kurzer Taper an den Seiten, 5-7 cm Textur oben, Spitzenschnitt.'), maintenance: 'low' },
      { key: 'side-part', name: 'Side part', fit: 'good', why: t(c, 'Classic structure that suits smart-casual dress.', 'Klassische Struktur, passend zu Smart-Casual.'), askBarber: t(c, 'Scissor-cut sides, 3 cm natural part.', 'Seiten mit der Schere, 3 cm natürlicher Scheitel.'), maintenance: 'medium' },
      { key: 'quiff', name: 'Quiff', fit: 'good', why: t(c, 'Lifts height and sharpens the profile.', 'Erhöht die Höhe und schärft das Profil.'), askBarber: t(c, 'Longer front, blow-dry up and back.', 'Längere Front, hoch und zurück föhnen.'), maintenance: 'high' },
      { key: 'ivy-league', name: 'Ivy league', fit: 'situational', why: t(c, 'Neat for work; needs regular trims.', 'Gepflegt für den Beruf; braucht regelmäßige Nachschnitte.'), askBarber: t(c, 'Tapered back, slightly longer top.', 'Verjüngter Nacken, etwas längeres Deckhaar.'), maintenance: 'medium' },
    ],
    avoidStyles: [{ key: 'buzz', reason: t(c, 'Removes the framing your face currently benefits from.', 'Nimmt die Rahmung, von der dein Gesicht aktuell profitiert.') }],
    facialHair: [
      { key: 'stubble', fit: 'strong', why: t(c, 'Light stubble adds jaw definition at low maintenance.', 'Leichter Bartschatten betont den Kiefer bei wenig Aufwand.') },
      { key: 'clean-shaven', fit: 'good', why: t(c, 'Shows the structure as it is.', 'Zeigt die Struktur unverändert.') },
      { key: 'full-beard', fit: 'situational', why: t(c, 'Only worth it if growth is even; patchy growth looks unkempt.', 'Nur sinnvoll bei gleichmäßigem Wuchs; Lücken wirken ungepflegt.') },
    ],
    eyebrows: { advice: t(c, 'Keep natural thickness, remove strays below the line, brush upward.', 'Natürliche Dichte behalten, Einzelhaare unter der Linie entfernen, nach oben bürsten.'), shape: t(c, 'Soft arch', 'Sanfter Bogen'), avoid: [t(c, 'Thin pencil-line brows', 'Dünne Bleistiftbrauen')] },
    skincare: {
      goal: t(c, 'Even texture and tone with a stable barrier.', 'Gleichmäßige Textur und Ton bei stabiler Barriere.'),
      am: [step(t(c, 'Cleanse', 'Reinigen'), t(c, 'Gentle gel cleanser', 'Mildes Gel-Reinigung'), ['glycerin'], t(c, 'Removes oil without stripping.', 'Entfernt Öl ohne auszutrocknen.')), step(t(c, 'Moisturise', 'Eincremen'), t(c, 'Light moisturiser', 'Leichte Feuchtigkeitscreme'), ['ceramides', 'hyaluronic acid'], t(c, 'Supports the barrier.', 'Unterstützt die Barriere.')), step('SPF', t(c, 'Broad-spectrum sunscreen SPF 30-50', 'Breitband-Sonnenschutz LSF 30-50'), ['UV filters'], t(c, 'Prevents most visible ageing and marks.', 'Verhindert den Großteil sichtbarer Hautalterung und Flecken.'))],
      pm: [step(t(c, 'Cleanse', 'Reinigen'), t(c, 'Gentle cleanser', 'Milder Reiniger'), ['glycerin'], t(c, 'Clears sunscreen and grime.', 'Entfernt Sonnenschutz und Schmutz.')), step(t(c, 'Treat', 'Behandeln'), t(c, 'Retinoid (OTC)', 'Retinoid (rezeptfrei)'), ['adapalene 0.1%', 'retinol'], t(c, 'Improves texture and tone.', 'Verbessert Textur und Ton.')), step(t(c, 'Moisturise', 'Eincremen'), t(c, 'Barrier cream', 'Barrierecreme'), ['ceramides'], t(c, 'Buffers irritation.', 'Puffert Reizungen ab.'))],
      weekly: [step(t(c, 'Optional exfoliation', 'Optionales Peeling'), t(c, 'Low-strength BHA', 'Niedrig dosierte BHA'), ['salicylic acid 1-2%'], t(c, 'Clears pores once or twice a week.', 'Klärt Poren ein- bis zweimal pro Woche.'), 'moderate')],
      budget: { lean: t(c, '25-40 EUR for cleanser, moisturiser and SPF', '25-40 EUR für Reiniger, Creme und LSF'), standard: t(c, '50-90 EUR including a retinoid', '50-90 EUR inklusive Retinoid'), premium: t(c, '120+ EUR; adds little evidence-backed benefit', '120+ EUR; wenig zusätzlicher belegter Nutzen') },
    },
    productTypes: [{ type: t(c, 'Sunscreen', 'Sonnenschutz'), keyIngredients: ['UVA/UVB filters'], notes: t(c, 'Choose one you will wear daily.', 'Wähle eins, das du täglich trägst.') }, { type: t(c, 'Styling clay', 'Styling-Clay'), keyIngredients: ['kaolin', 'wax'], notes: t(c, 'Matte hold for textured crops.', 'Matter Halt für texturierte Schnitte.') }],
    cautions: [t(c, 'Introduce one active at a time; stop if skin burns or peels. See a dermatologist for persistent issues.', 'Führe nur einen Wirkstoff nach dem anderen ein; bei Brennen oder Schälen stoppen. Bei anhaltenden Problemen Hautarzt aufsuchen.')],
  };
};

const lifestyleRecs = (c: FixtureCtx) => ({
  summary: t(c, 'MOCK ASSESSMENT. Your answers point to solid motivation but uneven sleep and moderate stress. Small, repeatable habits will do more than big resolutions.', 'MOCK-BEWERTUNG. Deine Antworten zeigen gute Motivation, aber unregelmäßigen Schlaf und moderaten Stress. Kleine, wiederholbare Gewohnheiten bringen mehr als große Vorsätze.'),
  recommendations: [
    { title: t(c, 'Anchor your wake-up time', 'Aufstehzeit festlegen'), dimension: 'sleep', why: t(c, 'A stable wake time is the strongest lever for sleep regularity.', 'Eine feste Aufstehzeit ist der stärkste Hebel für regelmäßigen Schlaf.'), how: [t(c, 'Same wake time seven days a week, within 45 minutes.', 'Sieben Tage die Woche dieselbe Aufstehzeit, +-45 Minuten.')], evidenceLevel: 'strong', roadmapCategory: 'routine' },
    { title: t(c, 'Walk after lunch', 'Spaziergang nach dem Mittag'), dimension: 'stress', why: t(c, 'Short walks reduce perceived stress.', 'Kurze Spaziergänge senken empfundenen Stress.'), how: [t(c, '15 minutes outside, phone away.', '15 Minuten draußen, Handy weg.')], evidenceLevel: 'moderate', roadmapCategory: 'lifestyle' },
    { title: t(c, 'Three short strength sessions', 'Drei kurze Krafteinheiten'), dimension: 'exercise', why: t(c, 'Strength training helps posture, mood and body composition.', 'Krafttraining hilft Haltung, Stimmung und Körperzusammensetzung.'), how: [t(c, '30 minutes, three non-consecutive days.', '30 Minuten an drei nicht aufeinanderfolgenden Tagen.')], evidenceLevel: 'strong', roadmapCategory: 'fitness' },
    { title: t(c, 'Small social reps', 'Kleine soziale Wiederholungen'), dimension: 'social', why: t(c, 'Gradual exposure builds social confidence.', 'Schrittweise Exposition stärkt soziale Sicherheit.'), how: [t(c, 'One low-stakes conversation per day.', 'Ein unverfängliches Gespräch pro Tag.')], evidenceLevel: 'moderate', roadmapCategory: 'lifestyle' },
  ],
  supportNote: /supportive|elevated/i.test(c.prompt) ? t(c, 'Your answers suggest this is weighing on you. Talking to a GP or a psychotherapist can help, and you do not have to wait until it is worse.', 'Deine Antworten deuten darauf hin, dass dich das belastet. Ein Gespräch mit Hausarzt oder Psychotherapeut kann helfen, du musst nicht warten, bis es schlimmer wird.') : null,
});

/** Rough hue/lightness naming; enough for believable garment names from the test double. */
function nameColour(r: number, g: number, b: number): string {
  const R = r / 255, G = g / 255, B = b / 255;
  const mx = Math.max(R, G, B), mn = Math.min(R, G, B), l = (mx + mn) / 2, d = mx - mn;
  if (d < 0.08) return l < 0.18 ? 'black' : l < 0.42 ? 'charcoal' : l < 0.72 ? 'grey' : l < 0.9 ? 'light grey' : 'white';
  const h0 = mx === R ? ((G - B) / d) % 6 : mx === G ? (B - R) / d + 2 : (R - G) / d + 4;
  const h = (h0 * 60 + 360) % 360;
  if (h < 15 || h >= 345) return l < 0.3 ? 'burgundy' : 'red';
  if (h < 45) return l < 0.45 ? 'brown' : l > 0.78 ? 'beige' : 'tan';
  if (h < 70) return l > 0.8 ? 'cream' : 'mustard';
  if (h < 165) return l < 0.3 ? 'forest' : l < 0.5 ? 'olive' : 'green';
  if (h < 200) return 'teal';
  if (h < 255) return l < 0.3 ? 'navy' : l > 0.65 ? 'sky blue' : 'blue';
  if (h < 290) return 'purple';
  return 'pink';
}

async function garmentAttrs(c: FixtureCtx) {
  const img = c.images[0]?.data;
  let name = 'Garment', cat = 'tshirt', hex = '#808080', colorName = 'grey';
  if (img) {
    const { data, info } = await sharp(img).resize(120, 120, { fit: 'fill' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const px = (x: number, y: number) => [data[(y * info.width + x) * 3]!, data[(y * info.width + x) * 3 + 1]!, data[(y * info.width + x) * 3 + 2]!] as const;
    const bg = px(2, 2);
    let minX = 120, maxX = 0, minY = 120, maxY = 0, n = 0, sr = 0, sg = 0, sb = 0;
    for (let y = 0; y < 120; y++) for (let x = 0; x < 120; x++) {
      const p = px(x, y);
      if (Math.abs(p[0] - bg[0]) + Math.abs(p[1] - bg[1]) + Math.abs(p[2] - bg[2]) > 70) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); n++; sr += p[0]; sg += p[1]; sb += p[2]; }
    }
    const bw = (maxX - minX + 1) / 120, bh = (maxY - minY + 1) / 120;
    const ratio = bw / Math.max(bh, 0.01);
    cat = bh < 0.2 ? 'accessory' : bh < 0.4 ? 'shoes' : bh < 0.55 ? 'shorts' : ratio < 0.8 ? 'pants' : bh < 0.7 ? 'tshirt' : bh < 0.77 ? 'shirt' : 'jacket';
    if (n > 0) { const r = Math.round(sr / n), g = Math.round(sg / n), b = Math.round(sb / n); hex = `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`; colorName = nameColour(r, g, b); }
    name = `${colorName.replace(/^./, (m) => m.toUpperCase())} ${cat === 'tshirt' ? 'T-shirt' : cat}`;
  }
  const hint = /category hint: (\w+)/.exec(c.prompt)?.[1];
  if (hint && ['tshirt', 'shirt', 'pants', 'shorts', 'jacket', 'shoes', 'accessory'].includes(hint)) cat = hint;
  return { category: cat, name, subtype: cat === 'pants' ? 'chinos' : cat, colors: [{ hex, name: colorName, share: 0.9 }], pattern: 'solid', fit: 'regular', fabricGuess: cat === 'jacket' ? 'wool blend' : 'cotton', formality: cat === 'shoes' ? 3 : cat === 'tshirt' ? 2 : cat === 'jacket' ? 4 : 3, season: cat === 'jacket' ? ['autumn', 'winter', 'spring'] : ['spring', 'summer', 'autumn'], styleTags: ['minimalist', 'smart-casual'], confidence: 'medium', notes: t(c, 'Synthetic mock classification from the silhouette.', 'Synthetische Mock-Klassifizierung anhand der Silhouette.') };
}

const style = (c: FixtureCtx) => {
  const A = [['minimalist', ['#1a1b1e', '#e8e4dc', '#8a8d93', '#2f3a4a']], ['old-money', ['#1f2a44', '#e9e2d0', '#6b5a3c', '#3a4a3f']], ['smart-casual', ['#22303f', '#d9d3c7', '#5b6770', '#8a6f4d']], ['streetwear', ['#16171a', '#c9c5bd', '#6c7a54', '#7a3b2e']], ['business-casual', ['#26303e', '#ddd9d0', '#6e7a86', '#3d3a36']], ['sporty', ['#1d2024', '#cfd2d6', '#4b6f8a', '#9aa0a6']], ['classic-masculine', ['#2a2420', '#d8cfc0', '#5a4632', '#2e3a30']]] as const;
  const fits = [78, 72, 86, 54, 68, 48, 64];
  return {
    summary: t(c, 'MOCK ASSESSMENT. Your proportions and routine favour clean lines in muted colour: smart casual first, minimalist second.', 'MOCK-BEWERTUNG. Deine Proportionen und dein Alltag begünstigen klare Linien in gedeckten Farben: zuerst Smart Casual, dann Minimalist.'),
    colourNote: t(c, 'Colour season is a subjective guide, not a rule: cool-neutral tones read cleanly against your self-reported contrast.', 'Farbtyp ist eine subjektive Orientierung, keine Regel: kühl-neutrale Töne wirken klar zu deinem angegebenen Kontrast.'),
    aesthetics: A.map(([key, palette], i) => ({ key, fit: fits[i]!, why: t(c, `${key.replace(/-/g, ' ')} fits ${fits[i]! >= 70 ? 'well' : 'partly'}: it ${fits[i]! >= 70 ? 'matches' : 'only partly matches'} your liked palette and occasions.`, `${key.replace(/-/g, ' ')} passt ${fits[i]! >= 70 ? 'gut' : 'teilweise'}.`), palette: [...palette], paletteNames: ['ink', 'bone', 'slate', 'accent'], silhouetteRules: [t(c, 'Shoulder seams on the shoulder bone.', 'Schulternähte auf dem Schulterknochen.'), t(c, 'Trousers with a clean break at the shoe.', 'Hose mit sauberem Abschluss am Schuh.')], formulas: [t(c, 'Overshirt + tee + straight trousers + leather sneakers', 'Overshirt + T-Shirt + gerade Hose + Ledersneaker'), t(c, 'Knit + chinos + loafers', 'Strick + Chinos + Loafer')], wear: [t(c, 'Mid-weight knits', 'Mittelschwere Strickteile')], avoid: [t(c, 'Boxy oversized tops with wide trousers', 'Kastige Oversized-Oberteile mit weiter Hose')] })),
  };
};

const critique = (c: FixtureCtx) => ({
  summary: t(c, 'MOCK CRITIQUE. The top combinations balance colour and formality; check trouser length before wearing.', 'MOCK-KRITIK. Die Top-Kombinationen balancieren Farbe und Formalität; prüfe die Hosenlänge vor dem Tragen.'),
  outfits: Array.from({ length: 6 }, (_, i) => ({ index: i, verdict: t(c, i === 0 ? 'Strong, wearable pairing' : 'Solid with one tweak', i === 0 ? 'Starke, alltagstaugliche Kombination' : 'Solide mit einer Anpassung'), why: t(c, 'Tonal colours with one light accent keep the eye moving upward; formality levels sit within one step.', 'Tonale Farben mit einem hellen Akzent führen den Blick nach oben; die Formalitätsstufen liegen nah beieinander.'), proportionTips: [t(c, 'Tuck or half-tuck the top to define the waist.', 'Oberteil ein- oder halb einstecken, um die Taille zu betonen.')], fitFlags: [], colourNotes: t(c, 'Neutral base with one contrast point.', 'Neutrale Basis mit einem Kontrastpunkt.'), rankAdjust: i === 1 ? 1 : 0 })),
});

const gap = (c: FixtureCtx) => ({ summary: t(c, 'MOCK ANALYSIS. These pieces unlock the most new outfits from what you own.', 'MOCK-ANALYSE. Diese Teile schalten die meisten neuen Outfits aus deinem Bestand frei.'), items: [] as unknown[] });

const body = (c: FixtureCtx) => ({ frameSize: 'medium', shoulderWaistHip: 'balanced', torsoToLeg: 'balanced', confidence: 'low', uncertaintyNote: t(c, 'Estimated from one full-body photo; posture and clothing change the reading.', 'Aus einem Ganzkörperfoto geschätzt; Haltung und Kleidung verändern die Einschätzung.'), fitConsiderations: [t(c, 'Straight or slightly tapered trousers keep the line clean.', 'Gerade oder leicht verjüngte Hosen halten die Linie ruhig.')], dressingNotes: [t(c, 'Structured shoulders add presence without bulk.', 'Strukturierte Schultern geben Präsenz ohne Volumen.')] });

const precheck = (c: FixtureCtx) => {
  const asked = /asked for pose: ([\w-]+)/.exec(c.prompt)?.[1];
  const body = /full-body photo/.test(c.prompt);
  const pose = body ? 'full-body' : asked ?? 'front';
  const yaw = pose === 'front' ? 2 : pose.includes('profile') ? (pose.startsWith('left') ? -85 : 85) : pose.includes('three') ? (pose.endsWith('left') ? -40 : 40) : 0;
  return { faceDetected: true, facesCount: 1, pose, yawDegreesEstimate: yaw, pitchDegreesEstimate: 1, expression: 'neutral', occlusions: ['none'], beautyFilterSuspected: false, filterEvidence: '', faceBox: body ? { x: 0.4, y: 0.04, w: 0.2, h: 0.14 } : { x: 0.25, y: 0.14, w: 0.5, h: 0.52 }, personBox: body ? { x: 0.28, y: 0.03, w: 0.44, h: 0.92 } : null, lighting: 'even', notes: 'Synthetic test photo accepted by mock pre-check.' };
};

const layout = () => ({ personBox: { x: 0.28, y: 0.03, w: 0.44, h: 0.92 }, headBox: { x: 0.4, y: 0.04, w: 0.2, h: 0.14 }, torsoBox: { x: 0.3, y: 0.2, w: 0.4, h: 0.35 }, legsBox: { x: 0.34, y: 0.55, w: 0.32, h: 0.38 }, feetBox: { x: 0.32, y: 0.92, w: 0.36, h: 0.05 }, bodyType: 'average', clothingVisible: true });

async function tryonVerdict(c: FixtureCtx) {
  const [before, after] = [c.images[0]?.data, c.images[1]?.data];
  let idOk = true, bodyOk = true, idReason = 'Head region matches the original.';
  if (before && after) {
    const d = await headDiff(before, after);
    idOk = d < 9;
    idReason = idOk ? `Head region differs by only ${d.toFixed(1)} grey levels.` : `Head region differs by ${d.toFixed(1)} grey levels.`;
    const [wb, wa] = await Promise.all([silhouetteWidth(before), silhouetteWidth(after)]);
    bodyOk = wb === 0 || Math.abs(wa - wb) / wb < 0.06;
  }
  return { identityPreserved: { ok: idOk, confidence: 0.9, reason: idReason }, bodyUnaltered: { ok: bodyOk, confidence: 0.8, reason: bodyOk ? 'Silhouette width is unchanged.' : 'Silhouette width changed noticeably.' }, garmentFidelity: { ok: true, confidence: 0.7, reason: 'Garment colour and placement match the references (mock check).' }, backgroundPreserved: { ok: true, confidence: 0.8, reason: 'Background unchanged.' } };
}

async function hairVerdict(c: FixtureCtx) {
  const [before, after] = [c.images[0]?.data, c.images[1]?.data];
  let ok = true;
  if (before && after) {
    const m = await sharp(before).metadata();
    const w = m.width ?? 1, h = m.height ?? 1;
    const crop = async (b: Buffer) => sharp(await sharp(b).resize(w, h, { fit: 'fill' }).toBuffer()).extract({ left: Math.floor(w * 0.3), top: Math.floor(h * 0.42), width: Math.floor(w * 0.4), height: Math.floor(h * 0.25) }).resize(40, 40, { fit: 'fill' }).greyscale().raw().toBuffer();
    const [a, b] = await Promise.all([crop(before), crop(after)]);
    let d = 0;
    for (let i = 0; i < a.length; i++) d += Math.abs(a[i]! - b[i]!);
    ok = d / a.length < 10;
  }
  return { identityPreserved: { ok, confidence: 0.85, reason: ok ? 'Face region unchanged.' : 'Face region changed.' }, styleMatches: { ok: true, confidence: 0.7, reason: 'Hair shape matches the requested archetype (mock check).' } };
}

export async function fixtureFor(c: FixtureCtx): Promise<unknown | undefined> {
  switch (c.schemaName) {
    case 'photo_precheck': return precheck(c);
    case 'face_analysis': return faceAnalysis(c);
    case 'roadmap': return roadmap(c);
    case 'grooming': return grooming(c);
    case 'lifestyle_recs': return lifestyleRecs(c);
    case 'garment_attrs': return garmentAttrs(c);
    case 'body_profile': return body(c);
    case 'outfit_critique': return critique(c);
    case 'gap_narrative': return gap(c);
    case 'style_profile': return style(c);
    case 'person_layout': return layout();
    case 'tryon_verdict': return tryonVerdict(c);
    case 'hair_verdict': return hairVerdict(c);
    default: return undefined;
  }
}
void state;
