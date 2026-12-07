// SEMBLA Planungs-Suite — Kennfarbe und Hoehenketten der Oeffnungen (DOM-frei, ohne Importe).
//
// Oeffnungen (Tuer, Fenster, Durchbruch) tragen in JEDER Ausgabe dieselbe Kennfarbe: Wandansicht
// (Modul 1), Wandaufbau (Modul 2), Baugruppenbilder (Modul 5), Zeichnungsblatt (Modul 7),
// Geschossplan (Modul 0) und Lageplan (Modul 9) samt PDF/Druck. Der Wert liegt GENAU HIER
// (Felix Bauroth 07.12.2026, [D-3]); die Module importieren ihn, statt ihn zu wiederholen.
//
// Wahl des Tons: das zuerst gewaehlte #14b8c6 erreicht gegen Weiss nur 2,4:1 und ist in duennen
// Linien und kleiner Schrift im Druck zu hell. #0e9aa7 ist derselbe Farbton (≈ 185°), dunkler,
// und erreicht 3,4:1 (Richtwert >= 3:1). Weil er damit dem frueheren Petrol der Staffelungsmasse
// (#0a7f8c) zu nahe kommt, stehen die Staffelungsmasse seither in Massgrau (Entscheid Felix).

/** Kennfarbe der Oeffnungen (Umriss, Kennzeichen in der Wand, Beschriftung, alle Oeffnungsmasse). */
export const OEFFNUNG_FARBE = "#0e9aa7";

/**
 * Senkrechte Massketten der Oeffnungen (Felix Bauroth 12/2026, Modul 7 und Modul 1): je Kette
 * die Punkte Wandunterkante -> Bruestung -> Oberkante Oeffnung (Wand-mm). Oeffnungen, die sich in
 * der Hoehe nicht ueberlappen, teilen sich eine Kette; sonst bekommt jede eine eigene, weiter
 * aussen. Oeffnungen mit identischer Hoehenlage teilen sich ebenfalls eine Kette (gleiche Masse).
 * Reihenfolge: nach Unterkante, gierig in die innerste freie Kette.
 * @param {Array<{x0:number,x1:number,y0:number,y1:number}>} ops
 * @returns {Array<{punkte:number[], oeffnungen:Array<any>}>}
 */
export function oeffnungsKetten(ops) {
  const sortiert = (ops || []).filter(o => o.y1 - o.y0 > 1e-6)
    .slice().sort((a, b) => a.y0 - b.y0 || a.y1 - b.y1 || a.x0 - b.x0);
  const gleich = (a, b) => Math.abs(a.y0 - b.y0) < 1e-6 && Math.abs(a.y1 - b.y1) < 1e-6;
  const ueber = (a, b) => a.y0 < b.y1 - 1e-6 && b.y0 < a.y1 - 1e-6;
  /** @type {Array<{oeffnungen:any[]}>} */
  const ketten = [];
  for (const op of sortiert) {
    const k = ketten.find(k => k.oeffnungen.every(o => gleich(o, op) || !ueber(o, op)));
    if (k) k.oeffnungen.push(op); else ketten.push({ oeffnungen: [op] });
  }
  return ketten.map(k => {
    const p = [0];
    for (const o of k.oeffnungen) for (const z of [o.y0, o.y1])
      if (!p.some(q => Math.abs(q - z) < 1e-6)) p.push(z);
    return { punkte: p.sort((a, b) => a - b), oeffnungen: k.oeffnungen };
  });
}
