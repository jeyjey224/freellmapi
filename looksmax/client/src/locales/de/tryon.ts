import type { tryon as en } from '../en/tryon';
export const tryon: Record<keyof typeof en, string> = {
  'cmp.before': 'Vorher', 'cmp.after': 'Nachher', 'cmp.slider': 'Ziehen, um Vorher und Nachher zu vergleichen',
  'try.title1': 'Anprobieren,', 'try.title2': 'und dem Ergebnis trauen', 'try.lead': 'Jede Vorschau wird vor der Anzeige gegen Ihr eigenes Foto geprüft. Weichen Gesicht, Körper oder Hintergrund ab, wird das Ergebnis wiederholt, gekennzeichnet oder zurückgehalten.',
  'try.step1': 'Foto wählen', 'try.step2': 'Kleidung wählen', 'try.oneSlot': 'Eins pro Platz', 'try.usePhoto': 'Dieses Foto verwenden', 'try.newPhoto': 'Ganzkörperfoto hinzufügen', 'try.yourPhoto': 'Ihr Foto',
  'try.needPhoto': 'Zuerst ein Ganzkörperfoto', 'try.needPhotoBody': 'Gerade stehen, gleichmäßiges Licht, ganzer Körper im Bild, damit Kleidung genau platziert werden kann.',
  'try.run': 'Vorschau erstellen ({n} Teile)', 'try.working': 'Wird erstellt und geprüft', 'try.disclaimer': 'Vorschauen zeigen, wie Kleidung wirken könnte; Passform und Fall des Stoffs sind Annäherungen. Das Modell darf Gesicht und Körper nie verändern.',
  'try.gallery': 'Galerie', 'try.open': 'Diese Anprobe öffnen', 'try.favourite': 'Favorit', 'try.firstTime': 'Wählen Sie ein Foto und ein paar Kleidungsstücke für Ihre erste geprüfte Vorschau.',
  'lock.title': 'Identitätssperre', 'lock.verified': 'Bestätigt', 'lock.warning': 'Mit Warnung gezeigt', 'lock.withheld': 'Zurückgehalten',
  'lock.verifiedBody': 'Gesicht, Körper und Hintergrund stimmen mit dem Original überein. Nach {n} Versuchen bestätigt.', 'lock.verifiedFirst': 'Gesicht, Körper und Hintergrund stimmen mit dem Original überein. Beim ersten Versuch bestätigt.',
  'lock.identity': 'Gleiches Gesicht, gleiche Haare und Hautfarbe', 'lock.body': 'Körperform unverändert', 'lock.garment': 'Kleidung entspricht Ihren Teilen', 'lock.background': 'Hintergrund erhalten',
  'lock.metrics': 'Gemessene Ähnlichkeit', 'lock.headSsim': 'Gesichtsstruktur', 'lock.headHist': 'Hauttonabweichung', 'lock.headPhash': 'Gesichts-Hash-Abstand', 'lock.bgSsim': 'Hintergrund', 'lock.rawDrift': 'Vor dem Zurücksetzen geschützter Bereiche stimmte die rohe Modellausgabe zu {v} mit dem Gesicht überein.',
  'lock.attempts': '{n} Versuche', 'lock.attemptPassed': 'Alle Prüfungen bestanden.', 'lock.attemptFailed': 'Prüfung nicht bestanden.',
  'lock.how': 'Gesicht, Haare und Hintergrund werden aus Ihrem Original zurückgesetzt; ein zweites Modell prüft dann das Ergebnis. Die Anzeigen zeigen den Messwert gegenüber der Bestehensgrenze.',
  'lock.toast.verified': 'Vorschau bestätigt.', 'lock.toast.warning': 'Vorschau fertig, mit Warnung.', 'lock.toast.withheld': 'Die Vorschau wurde zurückgehalten: Sie hat die Identitätsprüfung nicht bestanden.',
};
