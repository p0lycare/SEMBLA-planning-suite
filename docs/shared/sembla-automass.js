// @ts-check
/**
 * SEMBLA Automatische Maße — die EINE Ableitung der automatischen Wandbemaßung, der
 * Durchbrüche und der Anschlussfugen-Enden für Geschossplan (Modul 0,5) UND Lageplan
 * (Modul 9). Felix Bauroth 01./02.12.2026 (Todoist „Automatische Bemaßung aller Wände“,
 * „Bemaßungen im Lageplan einblendbar“).
 *
 * Bis 02.12. stand diese Rechnung inline in `geschossplan.html`. Seit der Lageplan dieselben
 * Ketten zeigt, liegt sie hier — beide Oberflächen rufen GENAU diese Funktionen und zeigen
 * damit dieselben Werte; gezeichnet wird weiter in der jeweiligen Oberfläche (Schirmpixel
 * im Editor, Papier-mm im Lageplan). Es gibt keine zweite Rechnung.
 *
 * Reine Anzeige: nichts davon wird gespeichert, ist Bemaßung der Mappe, Bezug für den Löser
 * oder Undo-Gegenstand. Durchbrüche und Anschlussfugen werden ausschließlich in Modul 1
 * festgelegt und hier nur GELESEN.
 *
 * Rein und DOM-frei. Importe: Geometrie aus `sembla-constraints.js`, die kanonischen
 * Lagenkanten aus `sembla-core.js` (`wandLagenKanten`, #139) und aus `storage.js`
 * ausschließlich die reinen Normalisierer/Konstanten der Anschlussfugen
 * (`normAnschlussfugen`/`ANSCHLUSSFUGE_MM`, kein Speicherzugriff).
 * Tests: `tests/module/test-automass.mjs`, Blöcke „Automass“/„Durchbruch“ in
 * `smoke_geschossplan.mjs`, Block „Automatische Maße“ in `test-lageplan.mjs`.
 */

import { GRID_MM, normLage, wandRechteck, verzahnungsBereiche } from "./sembla-constraints.js";
import { wandLagenKanten } from "./sembla-core.js";
import { normAnschlussfugen, ANSCHLUSSFUGE_MM } from "./storage.js";
// Kennfarbe des Deckenanschlusses — dieselbe wie das Z-Winkel-Symbol in Modul 1 ([D-4]).
import { DECKENANSCHLUSS } from "./sembla-montage.js";

// ------------------------------------------------------------------ Durchbrüche

/**
 * Unterkante eines Durchbruchs (Fachfestlegung Felix Bauroth 01.12.2026): gemessen ab
 * Unterkante SEMBLA-Wand = tiefster Punkt OHNE Toleranzausgleich für Bodenunebenheiten,
 * Nullpunkt ist die Ebene, auf der SEMBLA steht (z. B. Estrich). Darunter liegen das
 * Spannblech (Bodenblech) und der Kopf der Sechskantschraube (Fuß); die Lagen beginnen auf
 * der Oberkante Bodenblech ([A-19]), Lage 0 unten, je 200 mm. Die Ausgleichslage liegt OBEN
 * ([G-14]) und verschiebt die Unterkante nicht.
 *
 *   UK = Schraubenkopf + Spannblech + l0 · 200 mm   (Standard: 8 + 10 + l0 · 200)
 *
 * - `blech_dicke_mm`: RÜCKFALL. Maßgebend ist die Bodenblechdicke der Wand aus dem
 *   Bauteilkatalog (`wandelement.prestress.blech_dicke_mm`, [A-1], Standardkatalog 10 mm);
 *   nur wenn die Wand keine trägt, gilt dieser Wert (Quelle: Felix Bauroth 01.12.2026).
 * - `schraubenkopf_mm`: Kopfhöhe der Sechskantschraube Fuß, Quelle: Felix Bauroth 01.12.2026.
 *   ⚠ Bewusst NICHT `SPANN_MM.kopf_h_mm` (sembla-montage.js, 7 mm = Normmaß DIN 933 M10 für
 *   die maßstäbliche Zeichnung) — die beiden Werte weichen voneinander ab; Felix' Beispiel
 *   (13 Lagen → UK 2618) setzt 8 mm voraus. Offener Abgleich.
 */
export const DURCHBRUCH_UK = Object.freeze({ blech_dicke_mm: 10, schraubenkopf_mm: 8 });

/** Lagenhöhe der Öffnungsrasterung (Modul 1: l in 200-mm-Lagen, = `COURSE` des Kerns) —
 *  nur Rückfall, wenn die kanonischen Lagenkanten nicht vorliegen. */
export const DURCHBRUCH_LAGE_MM = 200;

/**
 * Die darstellbaren Durchbrüche EINER Wand aus ihrem Wandelement — nur `art: 'durchbruch'`
 * (Türen und Fenster bleiben unberücksichtigt) und nur, was ganz in die gezeichnete
 * Rasterlänge passt. Festgelegt werden Durchbrüche ausschließlich in Modul 1 (Zellgruppe →
 * ein Durchbruch, `voidOpenings`). Nichts davon ist Bezug für Verortung, Löser oder Bemaßung.
 *
 * Höhe und UK aus den REALEN Lagenkanten der Wand (`wandLagenKanten`) — ein Durchbruch in
 * der Ausgleichslage ist so hoch wie deren Resthöhe, nicht 200 mm (Felix 01.12.).
 *
 * @param {{wandelement?:any}|null|undefined} el Eintrag des Wandspeichers
 * @param {any} lage normalisierte Lage (`normLage`) der Wand in der Mappe
 * @returns {{g0:number,g1:number,l0:number,l1:number,b_mm:number,h_mm:number,uk_mm:number,
 *            blech_mm:number,blech_katalog:boolean}[]}
 */
export function durchbruecheVon(el, lage) {
  const we = el && el.wandelement;
  const n = lage ? Number(lage.laenge_grid) : 0;
  if (!we || !Array.isArray(we.openings) || !(n > 0)) return [];
  const bd = we.prestress && Number(we.prestress.blech_dicke_mm);
  const katalog = Number.isFinite(bd) && bd > 0;
  const blech = katalog ? bd : DURCHBRUCH_UK.blech_dicke_mm;
  const K = wandLagenKanten(we);
  const uk = (l) => (K[l] ? K[l].unterkante_mm : l * DURCHBRUCH_LAGE_MM);
  const ok = (l) => (l > 0 && K[l - 1] ? K[l - 1].oberkante_mm : l * DURCHBRUCH_LAGE_MM);
  return we.openings
    .filter((o) => o && o.art === "durchbruch"
      && [o.g0, o.g1, o.l0, o.l1].every(Number.isInteger)
      && o.g0 >= 0 && o.g1 > o.g0 && o.g1 <= n && o.l0 >= 0 && o.l1 > o.l0)
    .map((o) => ({ g0: o.g0, g1: o.g1, l0: o.l0, l1: o.l1,
      b_mm: (o.g1 - o.g0) * GRID_MM,
      h_mm: ok(o.l1) - uk(o.l0),
      uk_mm: DURCHBRUCH_UK.schraubenkopf_mm + blech + uk(o.l0),
      blech_mm: blech, blech_katalog: katalog }))
    .sort((a, b) => a.g0 - b.g0 || a.g1 - b.g1);
}

/** Beschriftung eines Durchbruchs in einer Zeile: „B × H / UK …“ in mm (Geschossplan). */
export function durchbruchText(d) { return `${d.b_mm} × ${d.h_mm} / UK ${d.uk_mm}`; }

/** Tooltip eines Durchbruchs (Rechteck und Beschriftung). */
export function durchbruchTitel(d, name) {
  return `Durchbruch in „${name}“, Raster ${d.g0}–${d.g1}, Lage ${d.l0}–${d.l1}: `
    + `${d.b_mm} × ${d.h_mm} mm, UK ${d.uk_mm} mm ab Unterkante SEMBLA-Wand (Schraubenkopf `
    + `${DURCHBRUCH_UK.schraubenkopf_mm} mm + Spannblech ${d.blech_mm} mm`
    + `${d.blech_katalog ? " laut Katalog" : ""} + ${d.l0} Lagen × ${DURCHBRUCH_LAGE_MM} mm). `
    + "Festgelegt in Modul 1; hier nur angezeigt.";
}

/**
 * Längsabschnitt [a, b] (Welt-mm) eines Rasterbereichs — dieselbe Verankerung wie die
 * Verzahnungsbereiche: lokaler Nullpunkt ist das Min-Ende der Wand.
 * @param {{x_min:number,x_max:number,y_min:number,y_max:number}} rect
 * @param {boolean} laengs Wand in x-Richtung
 * @param {{g0:number,g1:number}} d
 * @returns {[number, number]}
 */
export function durchbruchLaengs(rect, laengs, d) {
  const a0 = laengs ? rect.x_min : rect.y_min;
  return [a0 + d.g0 * GRID_MM, a0 + d.g1 * GRID_MM];
}

// ------------------------------------------------------------- Anschlussfugen

/**
 * Darstellungsschlüssel der Anschlussfugen (Felix Bauroth): Name und Kennfarbe — Stoßfuge
 * blau, Brandschutzfuge rot. Die Strichbreiten legt jede Oberfläche selbst fest (Schirm-
 * pixel bzw. Papier-mm); die Brandschutzfuge ist dort immer breiter, damit beide auch ohne
 * Farbe unterscheidbar bleiben. Breiten in mm: `ANSCHLUSSFUGE_MM` (storage.js).
 */
export const ANSCHLUSSFUGE = Object.freeze({
  stoss: Object.freeze({ name: "Stoßfuge 7,5 mm", farbe: "#1c7ed6" }),
  brandschutz: Object.freeze({ name: "Brandschutzfuge 15 mm", farbe: "#e03131" }),
});

/**
 * Welche Wandenden VERZAHNT sind — eigener Verzahnungsbereich am Ende (`g0 == 0` bzw.
 * `g1 == N`). Dort läuft die Wand in die Partnerwand, eine Anschlussfuge gibt es nicht
 * (Felix Bauroth). Die eine Erkennung für Fugenlinie (`fugenEnden`), Lageplan und den
 * Sammel-Editor des Geschosseditors (Fugen dort überspringen); Modul 1 sperrt mit
 * derselben Regel (`verzahnteEnden` in `wandplanung.html`).
 * @param {any} we Wandelement
 * @returns {{links:boolean, rechts:boolean}}
 */
export function verzahnteEnden(we) {
  const N = Math.round((Number(we && we.length_mm) || 0) / GRID_MM);
  const il = we && Array.isArray(we.interlocks) ? we.interlocks : [];
  return { links: il.some((i) => i && i.g0 === 0), rechts: il.some((i) => i && i.g1 === N) };
}

/**
 * Welche Fugenlinie an welchem Wandende gezeichnet wird. `links` = Wandanfang = Min-Ende,
 * `rechts` = Max-Ende. An einem Ende mit EIGENEM Verzahnungsbereich gilt keine Fuge (wie
 * die Sperre in Modul 1) — dort `null`, ebenso ohne Fuge.
 * @param {any} we Wandelement
 * @returns {{links:'stoss'|'brandschutz'|null, rechts:'stoss'|'brandschutz'|null}}
 */
export function fugenEnden(we) {
  const leer = { links: null, rechts: null };
  if (!we || we.anschlussfugen == null) return leer;
  const af = normAnschlussfugen(we.anschlussfugen);
  const verzahnt = verzahnteEnden(we);
  /** @param {'links'|'rechts'} s */
  const typ = (s) => (!verzahnt[s] && Object.prototype.hasOwnProperty.call(ANSCHLUSSFUGE, af[s])
    ? /** @type {'stoss'|'brandschutz'} */ (af[s]) : null);
  return { links: typ("links"), rechts: typ("rechts") };
}

// --------------------------------------------------------- Automatische Ketten

/** Maßzahl einer automatischen Kette: ganze mm ohne Nachkomma, sonst eine Stelle mit Komma. */
export function autoMassText(m) {
  const r = Math.round(m * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1).replace(".", ",");
}

/**
 * Die automatischen Maßketten eines Geschosses — eine je verorteter Wand, gerechnet bei
 * jedem Aufruf aus Lage, Löserposition, Verzahnungspaaren (`erg.verzahnungen` von
 * `pruefeGeschoss`) und den Durchbrüchen. Nichts davon wird gespeichert.
 *
 * - **Freistehend** (keine gültige Verzahnung): EINE Zeile auf der −Quer-Seite (über bzw.
 *   links der Wand): Wandanfang → Kanten der Durchbrüche → Wandende; ohne Durchbruch nur die
 *   Wandlänge.
 * - **Cluster** (alle über gültige Verzahnungen verbundenen Wände, transitiv): je Wand eine
 *   Kette auf der AUSSENSEITE des Clusters — der Seite, zu der keine verzahnte Wand abgeht
 *   (gehen auf beiden Seiten welche ab oder keine, entscheidet die Lage zur Mitte des
 *   Cluster-Umrisses). Zweizeilig: innen die Teilmaße (Wandende = Clusterecke → BEIDE
 *   Oberflächen jeder verzahnten Wand → Kanten der Durchbrüche → Ende), außen das Gesamtmaß
 *   (= Wandlänge). Gibt es nur ein Teilmaß, bleibt die Gesamtzeile allein.
 * - Gemessen wird an Wandkanten (Enden, Oberflächen), nie an Achsen. Türen/Fenster zählen
 *   nicht (nur `durchbruecheVon`). Es gibt nur SEMBLA-Wände der Mappe.
 * - **Anschlussfugen** (`wandelement.anschlussfugen`): die Fuge gehört zur Wand und steht als
 *   eigenes Teilmaß VOR bzw. HINTER der Wand in deren Kette (Stoßfuge 7,5 / Brandschutzfuge
 *   15 mm, `ANSCHLUSSFUGE_MM`). An einem verzahnten Ende (gültige Verzahnung oder eigener
 *   Bereich am Ende) gibt es keine Fuge. Das Gesamtmaß bleibt die Wandlänge; trägt eine
 *   freistehende Wand eine Fuge UND weitere Teilmaße, kommt dafür die zweite Zeile hinzu.
 *
 * @param {{waende:Array<{id:string, lage:any}>, erg:any,
 *          durch?:Map<string, any[]>, elemente?:Map<string, any>,
 *          position?:(id:string)=>any}} p
 *   `durch`: Durchbrüche je Wand (`durchbruecheVon`); `elemente`: Wandspeicher-Karte (für die
 *   Anschlussfugen); `position`: Lage des Wandanfangs je Wand — Standard ist die Löserposition
 *   `erg.positionen[id]` (der Editor fällt zusätzlich auf die gespeicherte Lage zurück).
 * @returns {{wand:string, cluster:string|null, achse:'x'|'y', seite:number,
 *            a0:number, a1:number, face:number, punkte:number[], teile:number[], gesamt:number,
 *            fugen:{links:number, rechts:number}, gesamtZeile:boolean,
 *            fugenArt:{links:string, rechts:string}}[]}
 */
export function autoKetten({ waende, erg, durch, elemente, position }) {
  const pos = position || ((id) => (erg && erg.positionen ? erg.positionen[id] : undefined));
  /** @type {Map<string, {w:any, l:any, rect:any, laengs:boolean}>} */
  const info = new Map();
  for (const w of (waende || [])) {
    const l = normLage(w.lage);
    const rect = l ? wandRechteck(w.lage, pos(w.id)) : null;
    if (rect) info.set(w.id, { w, l, rect, laengs: l.richtung === "x" });
  }
  // Cluster: Vereinigungsmengen über die GÜLTIGEN Verzahnungspaare des Kerns.
  const eltern = new Map([...info.keys()].map((id) => [id, id]));
  const wurzel = (id) => { while (eltern.get(id) !== id) id = eltern.get(id); return id; };
  /** @type {Map<string, Set<string>>} */
  const partner = new Map();
  for (const v of ((erg && erg.verzahnungen) || [])) {
    if (!info.has(v.a) || !info.has(v.b) || v.a === v.b) continue;
    eltern.set(wurzel(v.a), wurzel(v.b));
    for (const [x, y] of [[v.a, v.b], [v.b, v.a]]) {
      if (!partner.has(x)) partner.set(x, new Set());
      /** @type {Set<string>} */ (partner.get(x)).add(y);
    }
  }
  const umriss = new Map();                            // Cluster → Rechteck aller Wände
  for (const [id, i] of info) {
    if (!partner.has(id)) continue;
    const k = wurzel(id), u = umriss.get(k), r = i.rect;
    umriss.set(k, u ? { x_min: Math.min(u.x_min, r.x_min), x_max: Math.max(u.x_max, r.x_max),
      y_min: Math.min(u.y_min, r.y_min), y_max: Math.max(u.y_max, r.y_max) } : { ...r });
  }
  const ketten = [];
  for (const [id, i] of info) {
    const { rect, laengs } = i;
    const achse = laengs ? "x" : "y";
    const a0 = laengs ? rect.x_min : rect.y_min, a1 = laengs ? rect.x_max : rect.y_max;
    const qmin = laengs ? rect.y_min : rect.x_min, qmax = laengs ? rect.y_max : rect.x_max;
    const pk = new Set([a0, a1]);
    for (const d of ((durch && durch.get(id)) || [])) durchbruchLaengs(rect, laengs, d).forEach((p) => pk.add(p));
    const ps = partner.get(id);
    let seite = -1;
    let verzA0 = false, verzA1 = false;               // Ende liegt in einer Verzahnung
    if (ps) {
      let minus = false, plus = false;
      for (const pid of ps) {
        const r = /** @type {any} */ (info.get(pid)).rect;
        const lo = laengs ? r.y_min : r.x_min, hi = laengs ? r.y_max : r.x_max;
        if (lo < qmin) minus = true;
        if (hi > qmax) plus = true;
        const pa = laengs ? r.x_min : r.y_min, pb = laengs ? r.x_max : r.y_max;
        if (pa <= a0 && pb > a0) verzA0 = true;
        if (pa < a1 && pb >= a1) verzA1 = true;
        // Beide Oberflächen der verzahnten Wand, soweit sie auf dieser Wand liegen.
        for (const p of (laengs ? [r.x_min, r.x_max] : [r.y_min, r.y_max])) if (p >= a0 && p <= a1) pk.add(p);
      }
      if (minus !== plus) seite = minus ? 1 : -1;
      else {
        const u = umriss.get(wurzel(id));
        const mitte = laengs ? (u.y_min + u.y_max) / 2 : (u.x_min + u.x_max) / 2;
        const wq = (qmin + qmax) / 2;
        seite = wq > mitte ? 1 : -1;
      }
    }
    const innen = [...pk].sort((p, q) => p - q);
    const el = elemente && elemente.get(id);
    const we = el ? el.wandelement : null;
    const af = normAnschlussfugen(we ? we.anschlussfugen : null);
    // Verzahnt ist ein Ende auch dann, wenn die Wand dort selbst einen Bereich führt (dieselbe
    // Regel wie `fugenEnden` und die Sperre in Modul 1).
    const n = Number(i.l.laenge_grid);
    const eigene = verzahnungsBereiche(we ? we.interlocks : null);
    if (eigene.some((bz) => bz.g0 === 0)) verzA0 = true;
    if (eigene.some((bz) => bz.g1 === n)) verzA1 = true;
    const fugen = { links: verzA0 ? 0 : (ANSCHLUSSFUGE_MM[af.links] || 0),
                    rechts: verzA1 ? 0 : (ANSCHLUSSFUGE_MM[af.rechts] || 0) };
    const punkte = [...(fugen.links ? [a0 - fugen.links] : []), ...innen,
                    ...(fugen.rechts ? [a1 + fugen.rechts] : [])];
    const teile = punkte.slice(1).map((p, j) => p - punkte[j]);
    const gesamtZeile = ps ? true : (fugen.links || fugen.rechts) ? innen.length > 2 : false;
    ketten.push({ wand: id, cluster: ps ? wurzel(id) : null, achse, seite, a0, a1,
      face: seite > 0 ? qmax : qmin, punkte, teile, gesamt: a1 - a0, fugen, gesamtZeile,
      fugenArt: { links: fugen.links ? af.links : "keine", rechts: fugen.rechts ? af.rechts : "keine" } });
  }
  return ketten;
}

/**
 * Die Zeilen einer Kette, wie beide Oberflächen sie zeichnen: Zeile 1 (innen) die Teilmaße,
 * Zeile 2 (außen) das Gesamtmaß. Jede Zeile als Liste ihrer Abschnitte; ein Abschnitt vor
 * `a0` bzw. hinter `a1` ist ein Fugenabschnitt (`fuge: 'links'|'rechts'`).
 * @param {ReturnType<typeof autoKetten>[number]} k
 * @returns {{klasse:'auto-teilmass'|'auto-gesamtmass', abschnitte:{v1:number, v2:number,
 *            mass:number, fuge:'links'|'rechts'|null}[]}[]}
 */
export function kettenZeilen(k) {
  /** @type {{klasse:'auto-teilmass'|'auto-gesamtmass', punkte:number[]}[]} */
  const zeilen = [];
  if (!k.gesamtZeile || k.teile.length > 1) zeilen.push({ klasse: "auto-teilmass", punkte: k.punkte });
  if (k.gesamtZeile) zeilen.push({ klasse: "auto-gesamtmass", punkte: [k.a0, k.a1] });
  return zeilen.map((z) => ({ klasse: z.klasse, abschnitte: z.punkte.slice(1).map((p, i) => {
    const v1 = z.punkte[i], v2 = p;
    /** @type {'links'|'rechts'|null} */
    const fuge = v2 <= k.a0 ? "links" : v1 >= k.a1 ? "rechts" : null;
    return { v1, v2, mass: v2 - v1, fuge };
  }) }));
}

/** Nur weitergereicht, damit Aufrufer die Breiten nicht aus einem zweiten Baustein holen. */
export { ANSCHLUSSFUGE_MM };

/** Kennfarbe der Oeffnungen (Durchbruch im Geschossplan), weitergereicht aus `sembla-oeffnung.js`. */
export { OEFFNUNG_FARBE } from "./sembla-oeffnung.js";

// ------------------------------------------------------------ Deckenanschlüsse

/**
 * Deckenanschlüsse im Grundriss (Felix Bauroth 07.12.2026, Todoist „Deckenanschlüsse im
 * Geschossplan darstellen“) — REINE ANZEIGE zur Kontrolle der Lage. Die Punkte selbst kommen
 * aus `deckenanschlussPunkte()` (`sembla-wandanlage.js`): dieselben, die Modul 1 zeichnet.
 *
 * Symbol (Felix 07.12.): ein Kreuz mittig in der Wanddicke, etwa so groß wie die Wanddicke, in
 * der ROTEN Kennfarbe des Z-Winkel-Symbols aus Modul 1 (`DECKENANSCHLUSS.farbe`, sembla-montage.js
 * — EINE Quelle, kein lokaler Hex-Wert), Strich etwas kräftiger als die Wandkontur; ohne Maße und
 * Nummern. Weil Rot im Geschossplan auch „Fehler“ heißt, benennt die Legende es ausdrücklich.
 *
 * `strich_anteil` (Felix 08.12.2026): Strichstärke des Kreuzes als ANTEIL DER WANDDICKE — EINE
 * Quelle für Geschossplan und Lageplan, damit das Kreuz in beiden gleich aussieht. Im
 * Geschossplan gilt es in Weltmaß (125 mm × 0,096 = 12 mm) und zoomt mit der Wand mit, ohne
 * Schirmpixel-Mindestgröße (nur nah herangezoomt dort auf wenige Pixel begrenzt). Im Lageplan ist es das 1,6-Fache des
 * Wandumriss-Anteils (0,06), dort wie der Umriss auf druckbare Papierbreiten begrenzt.
 */
export const DECKENANSCHLUSS_PLAN = Object.freeze({
  farbe: DECKENANSCHLUSS.farbe,
  strich_anteil: 0.096,
  name: "Deckenanschluss",
  legende: "Deckenanschluss — rotes Kreuz in der Wand (kein Fehler)",
});

/**
 * Mittelpunkt (Welt-mm) eines Deckenanschlusses `p` (`{x_mm}` ab Wandanfang, wie in Modul 1)
 * in der Wand `rect`: längs am Achsort, quer mittig in der Wanddicke. Derselbe Bezug wie
 * `durchbruchLaengs` (Wandanfang = Min-Ende des Rechtecks). `halb` = halbe Wanddicke.
 * @returns {{x:number, y:number, halb:number}}
 */
export function deckenanschlussOrt(rect, laengs, p) {
  const a = (laengs ? rect.x_min : rect.y_min) + Number(p.x_mm);
  const qm = laengs ? (rect.y_min + rect.y_max) / 2 : (rect.x_min + rect.x_max) / 2;
  const halb = laengs ? (rect.y_max - rect.y_min) / 2 : (rect.x_max - rect.x_min) / 2;
  return laengs ? { x: a, y: qm, halb } : { x: qm, y: a, halb };
}
