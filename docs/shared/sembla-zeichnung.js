// @ts-check
/**
 * SEMBLA Zeichnung — technische Zeichnung (Wandabwicklung) als Planblatt.
 *
 * Erzeugt aus dem KANONISCHEN Wandelement (Single Source of Truth) das
 * masstabsgetreue Zeichnungsblatt: Wandabwicklung mit Verlege- und Vorspannplan,
 * Bemassung, Blatt-Tabellen, Legende und Schriftfeld ([D-1] … [D-8]).
 *
 * Fachliche Herkunft: portiert aus dem Legacy-Modul
 * `legacy/Modul-Fertigung/SEMBLA_Fertigungszeichnung.html` (Wandabwicklung +
 * Bemassung + Schriftfeld), aber auf die heutige Architektur gezogen:
 *   * keine eigene Datenquelle (kein Datei-Upload) — nur das aktive Wandelement,
 *   * kein eigener Datei-Download und kein jsPDF — der ZIP-Export laeuft zentral
 *     ueber Modul 0 (`sembla-export.js`), gedruckt wird aus dem Modul heraus,
 *   * kein BOM-Duplikat — Mengen kommen aus `sembla-bom.js`,
 *   * Stangenstuecke und ihre Stoesse aus `stangenStuecke()` (`sembla-montage.js`), also
 *     aus derselben Ableitung wie Wandansicht und Montageanleitung ([D-4]) — inklusive
 *     des Ueberstands des Reststuecks ueber die Wandoberkante ([Z-6]),
 *   * Zuschnittkonflikte des Kerns stehen als Mangelblock auf dem Blatt ([Z-5]/[Z-6]):
 *     ein unvollstaendiger Zuschnitt wird nie als vollstaendiges Blatt ausgegeben.
 *
 * Verzahnungsbereiche (#82, [G-10]): der vom Rechenkern gerechnete Verband zeigt sie nur
 * als Luecke; das Blatt kennzeichnet sie deshalb ausdruecklich an ihrer Rasterlage
 * (gestrichelte Begrenzung, Schraffur der ausgesparten Zellen, Kurztext) und erklaert das
 * in der Legende. Regelwidrige Bereiche und die dadurch nicht baubaren Restbreiten stehen
 * benannt in einem eigenen Mangelkasten. Gelesen wird nur — angelegt werden sie in Modul 1;
 * abgeleitet wird daraus nichts (Vorspannung bleibt nach [G-11] unberuehrt).
 *
 * Brandschutzklassifikation (#79): das Blatt weist sie als Kurztext im Zeichnungsrand
 * aus und erklaert beide Klassen in der Legende. Sie wird AUSSCHLIESSLICH GELESEN —
 * gewaehlt wird sie in Modul 1 —, ist eine reine Planungskennzeichnung und veraendert
 * an dieser Zeichnung nichts (kein Masstab, keine Geometrie, keine Menge).
 *
 * Masstab: ausnahmslos 1:20 (`MASSTAB`, Felix Bauroth 07.12.2026). Passt die Wand nicht
 * aufs Blatt, waechst das BLATT (`blattFuer()`: Hoehe aus der A-Reihe quer, Breite bei
 * Bedarf in A4-Faltfeldern verlaengert) — der Masstab aendert sich nie. Das SVG traegt
 * `width`/`height` in Papier-mm, ist also im Druck masstabsgetreu ([D-2]).
 *
 * Rein/DOM-frei (Rueckgabe sind SVG-/HTML-Zeichenketten). Eigene Datei nach der
 * shared/-Regel a+b: genutzt von Modul 7 (Vorschau + Druck) UND vom zentralen
 * Export in Modul 0 — beide Wege nutzen `blattHtml()`/`zeichnungSvg()`, es gibt
 * also nur EINE Zeichenableitung ([D-6]). Eigene Tests: `tests/module/test-zeichnung.mjs`.
 *
 * Einheiten: Wandmasse mm, Zeichenkoordinaten Papier-mm.
 */

import { ART_LABEL, ART_SYMBOL, einbauteile, semblaBomItems, semblaBomMenge } from "./sembla-bom.js";
import { stangenStuecke, topLagen, stueckFarbe, STUECK_FARBE, STUECK_LABEL,
         stangenFarbFolge, stangenLegende, wandStangenStuecke,
         bodenblechSvg, bodenblechTeile, bodenblechStoesse,
         // #91: Kennfarbe und Klartext der Blechstossmarke — dieselbe Quelle, aus der das
         // Blatt-SVG die Marke zeichnet; eine zweite Werteliste hier waere Drift ([D-4]).
         BLECHSTOSS, BLECH_SONDER,
         // #138: die kanonischen Bodenblech-Aussparungen und ihr Darstellungsschluessel —
         // dieselbe Quelle, aus der `bodenblechSvg()` die Luecken zeichnet ([A-28]/[D-4]).
         bodenblechAussparungen, AUSSPARUNG,
         // [A-32]/R03: Blech der Partnerwand unter einer Verzahnung am Wandende — dieselbe
         // Quelle, aus der `bodenblechSvg()` das Feld zeichnet ([D-4]).
         bodenblechLeereLuecken, bodenblechVerzahnung, PARTNERBLECH,
         // [A-33]: angedeutete Spannachse der Partnerwand (geteilter Spannpunkt) und der EINE
         // Hinweiswortlaut — dieselben Bausteine wie in Modul 1 und Modul 5 ([D-4]).
         ANGEDEUTETE_ACHSE, angedeuteteAchsen, angedeuteteAchseSvg, spannpunktHinweis,
         // #110: EINE Symbolquelle der Spannkomponenten fuer Wandansicht und Zeichnung ([D-4]).
         // #106: die Symbolmasse sind fest in Papier-mm, `SPANN_EINHEIT.blatt` ist der Faktor 1.
         // `SPANN_MM` liefert seit #121 den realen Stangendurchmesser, aus dem Stange und
         // (seit 2026-09-28) die weisse Haarlinie am Stangenstoss ihre Breite beziehen.
         SPANN_FARBE, SPANN_EINHEIT, SPANN_MM,
         mutterSvg, kopplungsmutterSvg, spannplatteSvg,
         schraubeSvg,
         // [A-14]/#93: Symbol, Kennfarbe und Klartext des Einlegeblechs.
         ZWISCHENPUNKT, zwischenpunktSvg,
         DECKENANSCHLUSS, deckenanschlussSvg,
         // T10: Winkel Seitenanschluss — Ableitung, Klartext und Symbol (dieselbe Quelle wie Modul 1).
         SEITENANSCHLUSS, seitenanschlussSvg, seitenanschlussWinkel,
         // #136: die EINE erlaubte Umrechnung Reihenzahl -> Hoehe. Sie liegt bei der
         // Konturableitung (`topLagen`), deren Ergebnis sie deutet — eine zweite Umrechnung
         // hier waere genau die Drift, die [D-4] verbietet.
         lagenOberkanteMm,
         // [A-20]…[A-24]/#97: Marke, Kennfarbe und Klartext des Ausgleichspunkts — dieselbe
         // Quelle und dieselbe Zeichenfunktion wie die Wandansicht von Modul 1 ([D-4]).
         AUSGLEICHSPUNKT, ausgleichspunktSvg } from "./sembla-montage.js";
// #110: die wirksamen Zwischenspannpunkte kommen aus der EINEN Ableitung des Rechenkerns —
// hier wird nichts nachgerechnet und keine Punkthoehe erfunden.
import { wirksameZwischenpunkte } from "./sembla-core.js";
// #136: die kanonischen Lagenkanten (`unterkante_mm`/`oberkante_mm`/`hoehe_mm` je Lage) des
// FERTIGEN Wandelements. Das Blatt liest sie nur; eine Lagenhoehe entsteht hier NIE mehr aus
// `Lagenindex x course_mm` — sonst zeichnete die obere Ausgleichslage als 200-mm-Lage.
import { wandLagenKanten } from "./sembla-core.js";
// #79: NUR der reine Normalisierer der Brandschutzklassifikation (F0/F30, Standard
// F0) — kein Speicherzugriff, keine Lese- oder Schreibfunktion. Er liegt kanonisch in
// storage.js, weil Modul 1 (der einzige Schreibweg) dieselbe Stelle nutzt; eine zweite
// Werteliste hier waere genau die Drift, die das verhindert.
import { normBrandklasse } from "./storage.js";
// [D-11] Kennfarben der Fugenmarke an den Wandenden (dieselbe Quelle wie Geschoss-/Lageplan).
import { WANDENDE_FUGE } from "./sembla-anschluss.js";
// Kennfarbe und Hoehenketten der Oeffnungen — EINE Quelle fuer alle Module (Felix 07.12.2026).
import { OEFFNUNG_FARBE, oeffnungsKetten } from "./sembla-oeffnung.js";

const GRID_FALLBACK = 125, COURSE_FALLBACK = 200, ROD_FALLBACK = 1100;

const _grid = w => w.grid_mm || GRID_FALLBACK;
const _course = w => w.course_mm || COURSE_FALLBACK;
const _rod = w => w.rod_mm || ROD_FALLBACK;
const _lagen = w => w.lagen || Math.round(w.height_mm / _course(w));

const _fmt = (n, d = 2) => (isFinite(n) ? n : 0).toLocaleString("de-DE", { minimumFractionDigits: d, maximumFractionDigits: d });
const _esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
/** Zahl auf 3 Dezimalen kuerzen — haelt die SVG-Zeichenkette stabil/vergleichbar. */
const _n = v => (Math.round((isFinite(v) ? v : 0) * 1000) / 1000).toString();

/**
 * Massbeschriftung: der Millimeterwert als reine Zahl ([D-3], #64). Ohne Suffix
 * und ohne Tausenderpunkt — die Einheit steht genau einmal im Schriftfeld, und
 * eine Gruppierung waere in einer Massangabe nur ein zweites Trennzeichen neben
 * dem Dezimalkomma. Umgerechnet wird NICHTS: der Wert ist der Wandwert in mm.
 */
const _mm = v => (Math.round((isFinite(v) ? v : 0) * 10) / 10).toString().replace(".", ",");

// ------------------------------------------------------------ Blatt & Masstab

/**
 * DER Masstab der Wandzeichnung: ausnahmslos 1:20 ([D-2], Felix Bauroth 07.12.2026,
 * Todoist „Wandpläne immer im Maßstab 1:20"). Er haengt weder an der Wandlaenge noch an
 * der Wandhoehe noch an einem Blattformat — passt die Wand nicht aufs Blatt, WAECHST DAS
 * BLATT (`blattFuer()`), der Masstab aendert sich nie.
 */
export const MASSTAB = 20;

/** Masstabsreihe der Wandzeichnung — seit 07.12.2026 genau ein Wert ([D-2]). */
export const MASSSTAEBE = [MASSTAB];

/**
 * Grundformate der Wandzeichnung (A-Reihe quer, DIN EN ISO 216). `papier_mm` = reales
 * Papiermass, `rand_mm` = Druckrand (`@page margin`). A4 gibt es seit 07.12.2026 nicht mehr.
 *
 * Das TATSAECHLICHE Blatt einer Wand steht nicht hier, sondern kommt aus `blattFuer()`:
 * Hoehe aus dieser Reihe, Breite bei Bedarf verlaengert. Die druckbare Innenflaeche wird
 * ueber `blattInnen()` aus Papiermass und Rand gerechnet — sonst gaebe es zwei Wahrheiten
 * fuer dieselbe Groesse (#61).
 */
export const BLATT = {
  a3: { label: "A3", papier_mm: { w: 420, h: 297 }, rand_mm: 10 },
  a2: { label: "A2", papier_mm: { w: 594, h: 420 }, rand_mm: 10 },
  a1: { label: "A1", papier_mm: { w: 841, h: 594 }, rand_mm: 10 },
  a0: { label: "A0", papier_mm: { w: 1189, h: 841 }, rand_mm: 10 },
};

/** Grundformate in aufsteigender Hoehe. @type {ReadonlyArray<'a3'|'a2'|'a1'|'a0'>} */
export const FORMATE = ["a3", "a2", "a1", "a0"];

/**
 * A4-Faltfeld (DIN 824): ein verlaengertes Blatt waechst in der Breite in Schritten von
 * 210 mm und (nur wenn selbst A0-Hoehe nicht reicht) in der Hoehe in Schritten von 297 mm —
 * es laesst sich damit ohne Rest auf A4 falten, das Schriftfeld unten rechts liegt obenauf.
 */
export const FALTFELD_MM = { w: 210, h: 297 };

/** CSS-Pixel in Papier-mm (96 px je Zoll) — die Blattaufteilung in `ZEICHNUNG_CSS` steht in px. */
const MM_JE_PX = 25.4 / 96;

/**
 * Blattaufteilung in CSS-px — die EINE Quelle fuer `ZEICHNUNG_CSS` UND fuer die
 * Blattgroessenrechnung in `blattFuer()`. Zwei Wertelisten liefen auseinander, und dann
 * muesste der Browser die Zeichnung im Druck verkleinern: der angeschriebene Masstab waere
 * falsch.
 */
const LAYOUT_PX = Object.freeze({
  rand: 14,          // .zsheet padding
  luecke: 10,        // .zsheet gap
  spalte: 300,       // Breite EINER Tabellenspalte (.zside)
  kasten_luecke: 8,  // .zside gap (zwischen Kaesten und zwischen Tabellenspalten)
  feld_rahmen: 14,   // .zdraw border (2 x 1) + .zsvg padding (2 x 6)
  titelzeile: 29,    // .zcap: 12 px Schrift + 10 px padding + Linie, grosszuegig
  kopf_zeile: 25,    // .ztb-row: 11 px Schrift + 8 px padding + Linie
});

/** Luft der Blattrechnung (Papier-mm): Rundung in x, umbrechende Schriftfeldzeilen in y. */
const LUFT_X_MM = 1, LUFT_Y_MM = 10;

/**
 * Druckbare Innenflaeche eines Blattes in Papier-mm (Papiermass abzueglich Rand) —
 * die kanonische Blattgeometrie fuer Bildschirm UND Druck ([D-6]). `.zsheet` bekommt genau
 * dieses Mass; der Bildschirm skaliert das fertige Blatt nur noch gleichmaessig.
 * @param {any} [blatt] Blatt aus `blattFuer()`/`blattHtml().blatt` oder Schluessel eines
 *   Grundformats (`'a3'` …); unbekannt/fehlend -> A3
 * @returns {{w:number,h:number}}
 */
export function blattInnen(blatt = "a3") {
  const b = (blatt && typeof blatt === "object" && blatt.papier_mm) ? blatt
    : BLATT[FORMATE.includes(/** @type {any} */ (blatt)) ? blatt : "a3"];
  return { w: b.papier_mm.w - 2 * b.rand_mm, h: b.papier_mm.h - 2 * b.rand_mm };
}

/**
 * Zeichenfeld eines Blattes in Papier-mm: die Flaeche, die der Zeichnung (SVG) im Blatt
 * wirklich bleibt — Innenflaeche abzueglich Blattrand, Tabellenspalten, Titelzeile und
 * Schriftfeld (drei Zeilen). `blattFuer()` waehlt das Blatt so, dass die Zeichnung in 1:20
 * hineinpasst; hier steht dieselbe Aufteilung als pruefbare Groesse.
 * @param {any} blatt Blatt aus `blattFuer()` @returns {{w:number,h:number}}
 */
export function blattFeld(blatt) {
  const i = blattInnen(blatt), P = LAYOUT_PX, k = Math.max(1, (blatt && blatt.spalten) || 1);
  return {
    w: i.w - (2 * P.rand + P.luecke + P.feld_rahmen + k * P.spalte + (k - 1) * P.kasten_luecke) * MM_JE_PX,
    h: i.h - (2 * P.rand + P.luecke + 3 + 3 * P.kopf_zeile + P.titelzeile + P.feld_rahmen) * MM_JE_PX,
  };
}

/** Zeichnungsrand (Papier-mm) fuer Masse, Reihennummern und Beschriftung. */
export const PAD_MM = 14;

/**
 * Standard-Darstellungsoptionen des Zeichnungsmoduls. Das sind AUSSCHLIESSLICH
 * Darstellungsoptionen — keine Geometrie-, Statik- oder Produktwerte; nichts
 * davon wird aus dem Wandelement kopiert ([D-7]).
 *
 * `format` ist seit 07.12.2026 KEINE Wahl mehr: das Feld bleibt nur, damit gespeicherte
 * Eingaben ohne Schema-/Formatsprung gueltig bleiben, und ist immer `"a3"` (das kleinste
 * Grundformat). Das tatsaechliche Blatt bestimmt allein `blattFuer()`.
 */
/**
 * Standard-Planinhalt des Wandblatts: „Wandmontageplan“ (Felix Bauroth 08.12.2026, vorher
 * „Wandabwicklung“). Der alte Standardwert steht in vielen gespeicherten Eingaben
 * (`standardEingaben()` hat ihn vorbelegt) und wird beim Lesen wie „nicht gesetzt“
 * behandelt — sonst hiesse jedes Bestandsblatt weiter „Wandabwicklung“.
 */
export const PLANINHALT_STANDARD = "Wandmontageplan";
const PLANINHALT_ALT = "Wandabwicklung";

export function standardOptionen() {
  return { format: "a3", masse: true, steintypen: true, planinhalt: PLANINHALT_STANDARD, wasserzeichen: false };
}

/**
 * Optionen normalisieren (unbekannt/fehlend -> Standard). Ein gespeichertes `format`
 * (auch das fruehere `"a4"`) wird tolerant gelesen und ist danach immer `"a3"` — die
 * Blattgroesse ist keine Wahl mehr ([D-2]).
 */
export function normOptionen(o) {
  const s = standardOptionen();
  const z = o || {};
  return {
    format: s.format,
    masse: z.masse === undefined ? s.masse : !!z.masse,
    steintypen: z.steintypen === undefined ? s.steintypen : !!z.steintypen,
    planinhalt: (z.planinhalt === undefined || z.planinhalt === null || z.planinhalt === ""
      || z.planinhalt === PLANINHALT_ALT) ? s.planinhalt : String(z.planinhalt),
    wasserzeichen: !!z.wasserzeichen,
    // Standardlaengen des Katalogs fuer die Stangenfarben ([D-4], `stangenFarbFolge`) — eine
    // LAUFZEITANGABE des Aufrufers (Modul 7, Export, PDF), keine Darstellungsoption: sie
    // reist nur mit, wenn sie gesetzt ist, und wird nirgends gespeichert.
    ...(Array.isArray(z.stangen_laengen_mm) ? { stangen_laengen_mm: z.stangen_laengen_mm.slice() } : {}),
  };
}

/** Optionen aus dem Eingaben-Modell (`eingaben.zeichnung`) lesen und normalisieren. */
export function optionenAusEingaben(eingaben) {
  return normOptionen(eingaben && eingaben.zeichnung);
}

/**
 * Masstab der Wandzeichnung — immer `MASSTAB` (1:20), unabhaengig von Wandmassen und
 * Blatt ([D-2]). Die Funktion bleibt als benannte Stelle fuer Aufrufer und Tests; die
 * Argumente werden nicht mehr gelesen.
 * @param {number} [_L] @param {number} [_H] @param {string} [_format] @param {number} [_extraX]
 */
export function waehleMasstab(_L, _H, _format, _extraX) {
  return MASSTAB;
}

/**
 * Tabellenspalten des Blattes aus den geschaetzten Kastenhoehen: dieselbe Reihenfolge wie
 * der Spaltenumbruch im Blatt (`.zside`, `flex-wrap`) — ein Kasten, der nicht mehr unter den
 * vorigen passt, beginnt die naechste Spalte. `null`, wenn EIN Kasten allein hoeher ist als
 * die Spalte (dann braucht es ein hoeheres Blatt).
 * @param {number[]} hoehen_px @param {number} platz_px @returns {number|null}
 */
function _tabellenSpalten(hoehen_px, platz_px) {
  let spalten = 1, y = 0;
  for (const h of hoehen_px) {
    if (h > platz_px) return null;
    if (y > 0 && y + LAYOUT_PX.kasten_luecke + h > platz_px) { spalten++; y = h; }
    else y += (y > 0 ? LAYOUT_PX.kasten_luecke : 0) + h;
  }
  return spalten;
}

/**
 * Das Blatt einer Wandzeichnung im festen Masstab 1:20 ([D-2], Felix Bauroth 07.12.2026).
 * Der Masstab steht fest, also richtet sich das BLATT nach der Wand:
 *
 *   1. HOEHE: die kleinste Hoehe der A-Reihe quer (297 / 420 / 594 / 841 mm), in die die
 *      Zeichnung samt Druckrand, Titelzeile, Schriftfeld und Tabellen passt.
 *   2. BREITE: die Normbreite dieses Formats (420 / 594 / 841 / 1189 mm), solange sie
 *      reicht — sonst ein VERLAENGERTES Format: die Breite ist das naechste Vielfache des
 *      A4-Faltfelds von 210 mm (630, 840, 1050 …; Faltung auf A4 nach DIN 824). Eine
 *      niedrige, lange Wand bekommt so einen langen Streifen in A3-Hoehe statt eines
 *      unnoetig hohen Blattes.
 *   3. Passen die Tabellen nicht untereinander, stehen sie in mehreren Spalten
 *      nebeneinander (`spalten`), das Blatt wird entsprechend breiter. Erst wenn ein
 *      einzelner Kasten hoeher ist als die Spalte, gilt die naechste Blatthoehe.
 *   4. Reicht selbst 841 mm Hoehe nicht, waechst die Hoehe in Schritten von 297 mm.
 *
 * Abgeschnitten oder verkleinert wird nichts. Die Kastenhoehen sind eine Schaetzung (das
 * Modul ist DOM-frei) — bewusst reichlich, damit im Zweifel eine Spalte mehr entsteht.
 *
 * @param {object} w Wandelement @param {object} [opts] Darstellungsoptionen
 * @param {{breite_mm:number,hoehe_mm:number}} [z] bereits abgeleitete Zeichnung (spart die
 *   zweite Ableitung; ohne Angabe wird sie hier gerechnet)
 * @returns {{format:string, label:string, verlaengert:boolean, papier_mm:{w:number,h:number},
 *   rand_mm:number, innen_mm:{w:number,h:number}, spalten:number, masstab:number}}
 */
export function blattFuer(w, opts = {}, z) {
  const o = normOptionen(opts);
  const zz = z || zeichnungSvg(w, o);
  const P = LAYOUT_PX;
  const hoehen = _seitenKaesten(w, o).map(k => k.hoehe_px);
  const kopf_px = 3 + P.kopf_zeile * 3;     // Schriftfeld: hoechstens drei Zeilen je Spalte
  // Was das Blattinnere ausser Zeichnung bzw. Tabellen in der Hoehe traegt (px):
  const fest_px = 2 * P.rand + P.luecke + kopf_px;
  const brauchtH = zz.hoehe_mm + (fest_px + P.titelzeile + P.feld_rahmen) * MM_JE_PX + LUFT_Y_MM;
  const brauchtW = k => zz.breite_mm + LUFT_X_MM
    + (2 * P.rand + P.luecke + P.feld_rahmen + k * P.spalte + (k - 1) * P.kasten_luecke) * MM_JE_PX;

  const kandidaten = FORMATE.map(f => ({ format: f, ...BLATT[f] }));
  const a0 = BLATT.a0;
  for (let n = 1; n <= 40; n++)
    kandidaten.push({ format: "sonder", label: "Sonderformat", rand_mm: a0.rand_mm,
      papier_mm: { w: a0.papier_mm.w, h: a0.papier_mm.h + n * FALTFELD_MM.h } });

  let wahl = null;
  for (const [i, k] of kandidaten.entries()) {
    const innenH = k.papier_mm.h - 2 * k.rand_mm;
    if (innenH < brauchtH && i < kandidaten.length - 1) continue;
    const platz_px = (innenH - LUFT_Y_MM) / MM_JE_PX - fest_px;
    let spalten = _tabellenSpalten(hoehen, platz_px);
    if (spalten === null) {
      if (i < kandidaten.length - 1) continue;
      spalten = hoehen.length || 1;          // letzter Ausweg: jeder Kasten eine Spalte
    }
    wahl = { k, spalten };
    break;
  }
  const { k, spalten } = /** @type {any} */ (wahl);
  const nenn = k.papier_mm.w, bedarf = brauchtW(spalten) + 2 * k.rand_mm;
  const breite = bedarf <= nenn ? nenn : Math.ceil(bedarf / FALTFELD_MM.w) * FALTFELD_MM.w;
  const verlaengert = breite !== nenn;
  const papier_mm = { w: breite, h: k.papier_mm.h };
  const label = k.format === "sonder" ? `Sonderformat ${papier_mm.h} × ${papier_mm.w}`
    : (verlaengert ? `${k.label} verlängert ${papier_mm.h} × ${papier_mm.w}` : k.label);
  return { format: k.format, label, verlaengert, papier_mm, rand_mm: k.rand_mm,
    innen_mm: { w: papier_mm.w - 2 * k.rand_mm, h: papier_mm.h - 2 * k.rand_mm },
    spalten, masstab: MASSTAB };
}

// ------------------------------------------------------------------- Farben

/**
 * Darstellungsschluessel der Zeichnung ([D-4]) — identisch in Vorschau und Export.
 * Die Stangenfarben kommen aus `STUECK_FARBE` (`sembla-montage.js`), damit Wandansicht
 * (Modul 1), Baugruppenbild (Modul 5) und Zeichnung denselben Zuschnitt gleich zeigen.
 */
export const FARBE = {
  i3: "#e3e6ea", i2: "#cbd0d6", stein_rand: "#9aa1a9", stein_text: "#7c838c",
  oeffnung: OEFFNUNG_FARBE, kontur: "#13202e", stahl: "#5b6673", stahl_rand: "#3a4350",
  stange: STUECK_FARBE.standard, stange_sonder: STUECK_FARBE.sonder, stange_rest: STUECK_FARBE.rest,
  // #110: Kennfarben der Spannkomponenten kommen — wie die Stangenfarben — aus
  // sembla-montage.js; die WERTE sind unveraendert.
  platte: SPANN_FARBE.platte, mutter: SPANN_FARBE.mutter,
  schraube: SPANN_FARBE.schraube, kupplung: SPANN_FARBE.kupplung,
  // Oeffnungen (Tuer, Fenster, Durchbruch) einheitlich Tuerkis — Umriss, Beschriftung und
  // alle Oeffnungsmasse (Felix Bauroth 12/2026); Wert aus `sembla-oeffnung.js`, alle Module
  // zeigen denselben. Staffelung seit 07.12.2026 in Massgrau (vorher Petrol #0a7f8c, zu nah
  // am Tuerkis der Oeffnungen).
  mass: "#46505e", staffel: "#46505e", reihe: "#8f96a0",
  // Verzahnung (#82): bewusst NICHT die Oeffnungsfarbe — ein Verzahnungsbereich ist
  // keine Oeffnung und kein Durchbruch ([G-10]) und darf mit ihnen nicht verwechselt
  // werden. Derselbe Kennwert wie in der Wandansicht von Modul 1.
  verzahnung: "#8b5cf6",
};

/**
 * Brandschutzklassifikation auf dem Blatt (#79) — Darstellung, sonst nichts. Die
 * Klassifikation ist eine reine PLANUNGSKENNZEICHNUNG: aus ihr wird kein Nachweis,
 * keine Freigabe und keine Materialregel abgeleitet, und sie veraendert weder
 * Wandabwicklung noch Masstab, Bemassung, Stueckliste oder Schriftfeld.
 *
 * Getragen wird die Unterscheidung OHNE Farbe: der `kuerzel`-Kurztext steht im
 * freien oberen Zeichnungsrand des Blattes, `name` benennt ihn in Worten in der
 * Legende. Beides bleibt im Schwarz-Weiss-Ausdruck lesbar; `farbe` kommt nur
 * additiv dazu.
 *
 * Anders als im Lageplan (Modul 9) und im Geschosseditor gibt es hier BEWUSST
 * KEINE Schraffur: dort ist die Wand ein leeres Rechteck der Draufsicht, hier ist
 * die Wandflaeche der Zeichnungsinhalt selbst (Steine je Lage, Oeffnungen,
 * Vorspannstraenge, Stangenstuecke, Bleche). Ein Muster darueber verdeckte genau
 * das Ausfuehrungsnoetige.
 *
 * Wortlaut und Kennfarbe muessen zu `BRANDKLASSE` in `sembla-lageplan.js` und in
 * `geschossplan.html` passen. Importiert wird von dort NICHTS: zwei Ausgabemodule
 * duerfen nicht aneinanderhaengen, und die Geometrie ist ohnehin verschieden
 * (dort Draufsicht, hier Abwicklung). Kanonisch sind allein die WERTE F0/F30 samt
 * Standard — sie kommen aus `storage.js` (`normBrandklasse`), nicht von hier.
 */
export const BRANDKLASSE = Object.freeze({
  F0: Object.freeze({ kuerzel: "F0", name: "ohne Brandschutzklassifikation", farbe: "#5b6673" }),
  F30: Object.freeze({ kuerzel: "F30", name: "Brandschutzklassifikation F30", farbe: "#0b7285" }),
});

/**
 * Der Kurztext im Blatt wird ausgeschrieben („Brandschutz F30"), weil die
 * eigenstaendige SVG-Datei keine Legende traegt und fuer sich lesbar sein muss.
 * Legendenschluessel bleibt das blosse Kuerzel.
 */
export const BRAND_PRAEFIX = "Brandschutz ";

/**
 * Lage des Kurztextes in PAPIER-mm: Abstand von der rechten Zeichnungskante,
 * Grundlinie von oben, Schriftgroesse. Er sitzt im ohnehin vorhandenen
 * Zeichnungsrand (`PAD_MM`) UEBER der Wandoberkante — die einzige nachweislich
 * freie Zone: unten liegt die Gesamtlaengenkette, links Hoehenkette und
 * Reihennummern, in der Flaeche die Wand selbst. `PAD_MM` bleibt damit unberuehrt — die Angabe kostet keinen
 * Millimeter Zeichenfeld und vergroessert das Blatt nicht.
 */
const BRAND_RAND_MM = 1, BRAND_BASIS_MM = 3.4, BRAND_FS_MM = 3;

/**
 * Verzahnungsbereich auf dem Blatt (#82, [G-10]) — Darstellung, sonst nichts.
 *
 * Ein Verzahnungsbereich ist ein Laengsabschnitt der Wand, in dem alternierend in jeder
 * zweiten Lage die Steine fehlen, damit eine rechtwinklig kreuzende Wand konstruktiv
 * eingreifen kann. Im Verband ist er bisher nur eine LUECKE und damit von einem Fehler
 * nicht zu unterscheiden; das Blatt weist ihn deshalb ausdruecklich aus.
 *
 * Getragen wird die Unterscheidung OHNE Farbe, durch zwei nicht farbliche Merkmale:
 * die GESTRICHELTEN Begrenzungslinien an den beiden Bereichsraendern (ueber die volle
 * Hoehe des Bereichs) und die SCHRAFFUR in den ausgesparten Zellen. `name` benennt
 * beides in Worten in der Legende, `kuerzel` ist der Kurztext im Bereich selbst;
 * `FARBE.verzahnung` kommt nur additiv dazu.
 *
 * Anders als bei der Brandschutzklassifikation (#79) ist die Schraffur hier zulaessig
 * und sogar das treffende Mittel: sie liegt AUSSCHLIESSLICH auf den ausgesparten,
 * also steinfreien Zellen und verdeckt damit nichts vom Ausfuehrungsnoetigen.
 *
 * Gelesen wird ausschliesslich `wandelement.interlocks` — die vom Rechenkern bereits
 * normalisierten und validierten Bereiche. Abgeleitet wird daraus NICHTS: Tiling,
 * Vorspannung ([G-11]), Stueckliste und Nachweis bleiben unberuehrt.
 */
export const VERZAHNUNG = Object.freeze({
  kuerzel: "Verzahnung",
  name: "Verzahnungsbereich — gestrichelt begrenzt, in jeder zweiten Lage schraffierte "
    + "Aussparung für den Anschluss einer rechtwinklig kreuzenden Wand",
});

/**
 * Kennzeichnung der Wandenden ([D-11], Felix Bauroth 06.12.2026) — Darstellung, sonst nichts.
 * Gelesen wird ausschliesslich die LESENDE Sicht `w.anschluss_enden` (`sembla-anschluss.js`:
 * Fuge, anschliessendes Bauteil, Nummer der anschliessenden SEMBLA-Wand frisch aus dem
 * Geschoss). Gezeichnet wird KEINE Nachbarwand, nur eine Beschriftung neben dem Wandende
 * (senkrecht, im freien aeusseren Zeichnungsrand ausserhalb von Hoehenkette und
 * Reihennummern) und bei einer Fuge eine kleine Fugenmarke an der Stirnseite. Fehlt die Sicht
 * (Altbestand ohne Angabe), entsteht nichts — das Blatt bleibt zeichengleich.
 *
 * Kennfarben aus `WANDENDE_FUGE` (`sembla-anschluss.js`, = `ANSCHLUSSFUGE` des Geschoss- und
 * Lageplans: Stossfuge blau, Brandschutzfuge rot); die Brandschutzfuge ist breiter, damit beide
 * auch ohne Farbe unterscheidbar bleiben. Der Text nennt die Fuge ohnehin in Worten.
 * Die Fugenmarke ist GESTRICHELT (Felix 06.12.2026, 23:14): eine durchgezogene Linie an der
 * Stirnseite las sich wie eine Wandkante.
 *
 * Kollision mit der Hoehenkette (Felix 06.12.2026, 23:14): steht links eine Beschriftung und
 * wird bemasst, wird der linke Zeichnungsrand um `WE_MASS_VERSATZ_MM` breiter und die
 * Gesamthoehe um genau so viel nach aussen geschoben — die Beschriftung bleibt, wo sie war
 * (relativ zur Wand), und liegt dann zwischen Reihennummern und Hoehenkette. Das Blatt
 * rechnet den breiteren Rand mit (`blattFuer()`), abgeschnitten wird nichts.
 * Ohne Beschriftung links bleibt das Blatt zeichengleich. Rechts steht keine Gesamthoehe (die
 * Ausgleichslagen-Kette liegt mit Abstand innen), dort bleibt es beim bisherigen Rand.
 */
/** Strichbreite der Fugenmarke (Papier-mm); die Brandschutzfuge ist breiter. */
const WE_FUGE_LW = Object.freeze({ stoss: 0.35, brandschutz: 0.7 });
/** Strichmuster der Fugenmarke (Papier-mm) — dasselbe wie die anderen Strichlinien des Blattes. */
export const WE_FUGE_DASH = "1.6 1.1";
/** Schriftgroesse und Abstand der Wandenden-Beschriftung vom Blattrand (Papier-mm). */
const WE_FS_MM = 2.2, WE_RAND_MM = 3.2;
/** Zusaetzlicher linker Rand und Versatz der Gesamthoehe bei Beschriftung links (Papier-mm). */
export const WE_MASS_VERSATZ_MM = 8;

/** Steht am linken Ende eine Beschriftung (dann weicht die Hoehenkette aus)? @param {any} w */
export function wandendeLinksBeschriftet(w) {
  return wandendenKennzeichnung(w).some((e) => e.seite === "links");
}

/** Die gekennzeichneten Wandenden (`[]` ohne Sicht). @param {any} w */
export function wandendenKennzeichnung(w) {
  const ae = w && w.anschluss_enden;
  if (!ae) return [];
  return ["links", "rechts"].filter((s) => ae[s] && ae[s].text).map((s) => ({ seite: s, ...ae[s] }));
}

/**
 * Legendeneintraege der Fugenmarken — nur die, die im Blatt auch stehen (HTML und PDF).
 * @param {any} w @returns {Array<{fuge:'stoss'|'brandschutz', farbe:string, text:string}>}
 */
export function wandendenLegende(w) {
  const da = new Set(wandendenKennzeichnung(w).map((e) => e.fuge).filter(Boolean));
  return ["stoss", "brandschutz"].filter((f) => da.has(f))
    .map((f) => ({ fuge: /** @type {'stoss'|'brandschutz'} */ (f), farbe: WANDENDE_FUGE[f].farbe,
      text: `${WANDENDE_FUGE[f].name} (Anschlussfuge am Wandende)` }));
}

/** SVG der Wandenden-Kennzeichnung ([D-11]); `zLinks`/`zRechts`: Hoehe der Stirnseite (mm). */
function _wandendenSvg(w, X, Y, vbW, L, zLinks, zRechts) {
  const enden = wandendenKennzeichnung(w);
  if (!enden.length) return "";
  let s = `<g class="wandenden">`;
  for (const e of enden) {
    const links = e.seite === "links";
    const z = links ? zLinks : zRechts;
    const xe = X(links ? 0 : L), ym = Y(z / 2);
    if (e.fuge && WANDENDE_FUGE[e.fuge]) {
      const f = WANDENDE_FUGE[e.fuge], xm = xe + (links ? -0.6 : 0.6);
      const lw = WE_FUGE_LW[e.fuge];
      s += `<line class="fuge" data-fuge="${e.fuge}" x1="${_n(xm)}" y1="${_n(Y(0))}" x2="${_n(xm)}" y2="${_n(Y(z))}" `
        + `stroke="${f.farbe}" stroke-width="${_n(lw)}" stroke-dasharray="${WE_FUGE_DASH}"/>`;
    }
    // Links relativ zur Wandkante (bei breiterem Rand wandert die Beschriftung mit der Wand).
    const xt = links ? xe - PAD_MM + WE_RAND_MM : vbW - WE_RAND_MM + WE_FS_MM * 0.75;
    const farbe = e.fuge && WANDENDE_FUGE[e.fuge] ? WANDENDE_FUGE[e.fuge].farbe : FARBE.mass;
    s += `<text data-seite="${e.seite}" x="${_n(xt)}" y="${_n(ym)}" font-size="${_n(WE_FS_MM)}" fill="${farbe}" `
      + `text-anchor="middle" transform="rotate(-90 ${_n(xt)} ${_n(ym)})">${_esc(e.text)}</text>`;
  }
  return s + `</g>`;
}

/** Schraffurabstand und Strichstaerken der Verzahnungskennzeichnung in PAPIER-mm. */
const VZ_SCHRAFFUR_MM = 1.6, VZ_LW = 0.18, VZ_RAND_LW = 0.3;

// --------------------------------------------------------- Blatt-Ueberschriften

/**
 * Das Blatt fuehrt KEINE Regellisten (#61). Weder die vom Rechenkern eingehaltenen
 * Vorspannregeln noch die noch ungerechneten Zielregeln stehen darauf, und damit auch
 * keine erklaerende Fussnote dazu: gebraucht wird auf dem Blatt die Wand mit ihren
 * Massen, Stuecken und IDs, nicht Regelkunde. [D-5] ist eine Regel der
 * AUSSAGEWAHRHEIT und keine Darstellungspflicht — Geprueftes und Ungeprueftes nie zu
 * vermischen heisst nicht, beides auflisten zu muessen; das Weglassen behauptet nichts.
 * Die offenen Zielregeln (Oeffnung > 750 mm beidseitig zwei Achsen; jedes Blech von zwei
 * Achsen gehalten) stehen unveraendert im Handbuch, Kapitel 16.8.
 */

/** Ueberschrift des Mangelblocks — Zuschnittkonflikte des Kerns ([Z-5]/[Z-6]). */
export const MANGEL_TITEL = "Zuschnittkonflikte – Blatt unvollständig";

/**
 * Ueberschrift des Verzahnungs-Mangelblocks ([G-10]/[G-12], #82).
 *
 * Bewusst ein EIGENER Kasten neben den Zuschnittkonflikten und nicht deren Ueberschrift:
 * ein abgewiesener Verzahnungsbereich ist nach [G-12] ausdruecklich KEIN
 * Baubarkeitsausschluss, das Blatt darf sich deshalb nicht pauschal fuer unvollstaendig
 * erklaeren. Was gezeichnet ist, ist vollstaendig — der abgewiesene Bereich ist schlicht
 * nicht ausgefuehrt, und genau das steht hier ([D-5]: Geprueftes und Ungeprueftes nie
 * vermischen).
 */
export const VERZAHNUNG_TITEL = "Verzahnung – regelwidrige Bereiche";

/**
 * Ueberschrift des Kastens „Geteilter Spannpunkt" ([A-33]). Kein Mangel: eine geteilte Achse an
 * einer Verzahnung ist der Regelfall; der Kasten sagt, welche Wand sie fuehrt.
 */
export const GETEILT_TITEL = "Geteilter Spannpunkt (Verzahnung)";

/**
 * [A-33] Zeilen je geteiltem Spannpunkt der Wand — leer ohne Befund (kein leerer Kasten).
 * Gelesen wird allein die lesende Sicht `geteilte_spannpunkte`; der Wortlaut ist derselbe wie in
 * Modul 1 (`spannpunktHinweis`).
 */
export function geteiltZeilen(w) {
  const z = (w && Array.isArray(w.geteilte_spannpunkte)) ? w.geteilte_spannpunkte : [];
  return z.map((p) => ({ k: p.k, text: spannpunktHinweis(p) }));
}
/** [A-33] Kasteninhalt „Geteilter Spannpunkt" (HTML-Blatt) — leer ohne Befund. */
export function geteiltHtml(w) {
  const z = geteiltZeilen(w);
  if (!z.length) return "";
  return `<div class="zmangel geteilt">`
    + z.map((e) => `<div><span class="chip"></span><span>${_esc(e.text)}</span></div>`).join("")
    + `</div>`;
}

/** Titel der Einbauteil-ID-Tabelle des Blattes ([P-19]). */
export const EINBAUTEIL_TITEL = "Einbauteile Gewindestangen – IDs je Spannachse";

// ------------------------------------------------------------------ Zeichnung

/** Segmente eines Strangs (Fallback fuer Alt-Bundles ohne `segments`). */
function _segmente(w, col) {
  if (Array.isArray(col.segments) && col.segments.length) return col.segments;
  return [{ z0_mm: 0, z1_mm: w.height_mm, gewindestangen: col.gewindestangen, anker_unten: "bodenblech", anker_oben: "kopfblech" }];
}

/** Lokale Wandoberkante an der x-Position (Staffelung, mm). */
function _obenBei(w, x_mm) {
  for (const st of (w.steps || [])) if (x_mm >= st.x0_mm && x_mm < st.x1_mm) return st.height_mm;
  return w.height_mm;
}

/**
 * Diagonalschraffur eines Rechtecks (Papier-mm) als einzelne Linien.
 *
 * Bewusst OHNE `<pattern>`/`url(#…)`: das Blatt-SVG wird in Vorschau, Druck-HTML und
 * eigenstaendiger Datei ausgeliefert und kann mehrfach in einem Dokument stehen — eine
 * Musterdefinition braeuchte eine dokumentweit eindeutige ID und waere damit ein zweiter,
 * kontextabhaengiger Mechanismus. Die Linien werden exakt am Rechteck GEKAPPT (kein
 * Clip-Pfad), die Ausgabe ist deshalb rein rechnerisch und deterministisch.
 */
function _schraffur(x, y, w, h, farbe) {
  if (!(w > 0) || !(h > 0)) return "";
  let s = "";
  // Geradenschar x + y = c (Richtung „/"), c laeuft ueber die Diagonale des Rechtecks.
  const c0 = x + y, c1 = x + w + y + h;
  for (let c = c0 + VZ_SCHRAFFUR_MM; c < c1; c += VZ_SCHRAFFUR_MM) {
    const xa = Math.max(x, c - (y + h)), xb = Math.min(x + w, c - y);
    if (!(xb > xa)) continue;
    s += `<line x1="${_n(xa)}" y1="${_n(c - xa)}" x2="${_n(xb)}" y2="${_n(c - xb)}" `
      + `stroke="${farbe}" stroke-width="${VZ_LW}"/>`;
  }
  return s;
}

/**
 * Kennzeichnung der Verzahnungsbereiche (#82, [G-10]) als eigene SVG-Gruppe.
 *
 * Gelesen wird ausschliesslich `w.interlocks` — die vom Rechenkern normalisierten,
 * GUELTIGEN Bereiche; ein abgewiesener Bereich steht dort nicht und wird deshalb auch
 * nicht gezeichnet (er erscheint benannt im Mangelblock). Die Hoehe kommt je Rasterspalte
 * aus `topLagen()`, also aus derselben kanonischen Kontur wie Wandumriss und Spannblech oben
 * ([D-4]): ueber einer Spalte ohne Wand (Staffelung, lokale Hoehe 0) wird NICHTS
 * gezeichnet, statt eine Kennzeichnung ins Leere zu setzen.
 *
 * Drei Bestandteile, davon zwei ohne jede Farbe lesbar:
 *   (a) Schraffur GENAU in den ausgesparten Zellen (Lage `li` mit `li % 2 === start_parity`,
 *       zusammenhaengende Spaltenlaeufe der Bereichsbreite) — dort steht kein Stein,
 *       es wird also nichts verdeckt,
 *   (b) gestrichelte Begrenzungslinien an beiden Bereichsraendern ueber die volle
 *       lokale Hoehe,
 *   (c) der Kurztext im obersten ausgesparten Feld — dieses ist konstruktionsbedingt
 *       steinfrei; er entfaellt, wenn das Feld dafuer zu klein ist (wie die
 *       Steintyp-Beschriftung).
 *
 * Ohne Verzahnungsbereich wird die leere Zeichenkette geliefert — keine leere Gruppe.
 */
function _verzahnungSvg(w, X, Y, sc, tl, G, KA, OK, LF) {
  const ils = (w.interlocks || []);
  if (!ils.length) return "";
  const F = FARBE.verzahnung;
  let s = `<g class="verzahnung">`;
  for (const il of ils) {
    const k0 = Math.max(0, Math.round(il.g0)), k1 = Math.min(tl.length, Math.round(il.g1));
    if (!(k1 > k0)) continue;
    const par = il.start_parity === 1 ? 1 : 0;
    let obenLage = 0;
    for (let k = k0; k < k1; k++) obenLage = Math.max(obenLage, tl[k]);
    if (obenLage <= 0) continue;                     // keine Wand -> keine Kennzeichnung
    s += `<g data-verzahnung="${k0}-${k1}">`;
    // (a) Schraffur je ausgesparter Lage, zusammenhaengende Spaltenlaeufe in einem Zug
    let letzteLage = -1, textLauf = null;
    for (let li = par; li < obenLage; li += 2) {
      let a = null;
      for (let k = k0; k <= k1; k++) {
        const da = k < k1 && tl[k] > li;
        if (da && a === null) a = k;
        if (!da && a !== null) {
          s += _schraffur(X(a * G), Y(KA(li).oberkante_mm), (k - a) * G * sc, KA(li).hoehe_mm * sc, F);
          if (li > letzteLage) { letzteLage = li; textLauf = [a, k]; }
          else if (textLauf && (k - a) > (textLauf[1] - textLauf[0])) textLauf = [a, k];
          a = null;
        }
      }
    }
    // (b) Begrenzungslinien an den Bereichsraendern (gestrichelt, volle lokale Hoehe)
    for (const [k, h] of [[k0, tl[k0]], [k1, tl[k1 - 1]]]) {
      if (h <= 0) continue;
      s += `<line x1="${_n(X(k * G))}" y1="${_n(Y(0))}" x2="${_n(X(k * G))}" y2="${_n(Y(OK(h)))}" `
        + `stroke="${F}" stroke-width="${VZ_RAND_LW}" stroke-dasharray="1.6 1.1"/>`;
    }
    // (c) Kurztext im obersten ausgesparten Feld (steinfrei) — nur, wenn er dort hinpasst
    if (textLauf) {
      const [a, b] = textLauf, breite = (b - a) * G * sc, fs = Math.min(2.6, LF);
      const kt = KA(letzteLage), mitte = kt.unterkante_mm + kt.hoehe_mm / 2;
      if (breite > VERZAHNUNG.kuerzel.length * fs * 0.6 && kt.hoehe_mm * sc > 3) {
        s += `<text x="${_n(X((a + b) / 2 * G))}" y="${_n(Y(mitte) + fs * 0.35)}" `
          + `font-size="${_n(fs)}" fill="${F}" text-anchor="middle">${VERZAHNUNG.kuerzel}`
          + `<title>${_esc(VERZAHNUNG.name)}</title></text>`;
      }
    }
    s += `</g>`;
  }
  return s + `</g>`;
}

/** Abstand der Hoehenketten der Oeffnungen am linken Rand (Papier-mm je Kette). */
export const OEFFNUNG_KETTE_MM = 5;

// Hoehenketten der Oeffnungen: die Ableitung liegt im gemeinsamen Baustein (Modul 1 nutzt sie
// ebenso); hier nur weitergereicht, damit bestehende Aufrufer sie unveraendert finden.
export { oeffnungsKetten };

/**
 * Bemassungsschicht (Papier-mm): Gesamt-, Oeffnungs-, Bruestungs- und
 * Staffelungsmasse ALLE als reine Millimeterzahl ([D-3]). Es gibt genau eine
 * Einheit, sie steht einmal im Schriftfeld — nicht an jeder Masszahl.
 */
function _bemassung(w, X, Y, pad, wPx, hPx, sc, L, H, openings, kanten = null, hoeheVersatz = 0, ketten = []) {
  const C = FARBE.mass, A = FARBE.oeffnung, STP = FARBE.staffel;
  const T = 1.3, F = 2.4, LW = 0.3;
  const tk = (x, y, v) => v
    ? `<line x1="${_n(x - T)}" y1="${_n(y - T)}" x2="${_n(x + T)}" y2="${_n(y + T)}" stroke="${C}" stroke-width="${LW}"/>`
    : `<line x1="${_n(x - T)}" y1="${_n(y + T)}" x2="${_n(x + T)}" y2="${_n(y - T)}" stroke="${C}" stroke-width="${LW}"/>`;
  const lab = (x, y, t, c) => `<rect x="${_n(x - (t.length * 0.72 + 0.8))}" y="${_n(y - 2.7)}" width="${_n(t.length * 1.44 + 1.6)}" height="3.1" rx="0.5" fill="#fff" fill-opacity="0.85"/>`
    + `<text x="${_n(x)}" y="${_n(y - 0.4)}" font-size="${F}" fill="${c || C}" text-anchor="middle">${t}</text>`;
  const hD = (ax, bx, yp, t, c) => {
    const cc = c || C;
    return `<line x1="${_n(ax)}" y1="${_n(yp)}" x2="${_n(bx)}" y2="${_n(yp)}" stroke="${cc}" stroke-width="${LW}"/>` + tk(ax, yp) + tk(bx, yp) + lab((ax + bx) / 2, yp, t, cc);
  };
  const vD = (ay, by, xp, t, c) => {
    const cc = c || C, m = (ay + by) / 2;
    return `<line x1="${_n(xp)}" y1="${_n(ay)}" x2="${_n(xp)}" y2="${_n(by)}" stroke="${cc}" stroke-width="${LW}"/>` + tk(xp, ay, 1) + tk(xp, by, 1)
      + `<text x="${_n(xp - 1)}" y="${_n(m + 1)}" font-size="${F}" fill="${cc}" text-anchor="middle" transform="rotate(-90 ${_n(xp - 1)} ${_n(m + 1)})">${t}</text>`;
  };
  let s = "";
  // `pad` ist hier der LINKE Rand (Wandkante links); oben/unten kommen aus `Y`.
  const left0 = pad, right0 = pad + wPx, bot0 = Y(0), top0 = Y(H);
  s += hD(left0, right0, bot0 + 7, _mm(L));
  // Gesamthoehe: `H` ist die REALE Zielhoehe des Wandelements — bei freier Wandhoehe also
  // z. B. 2570 und nicht die regulaere Lagensumme 2400 (#136).
  // [D-11] Mit Beschriftung am linken Wandende um `hoeheVersatz` nach aussen (sonst 0).
  s += vD(top0, bot0, left0 - 7 - hoeheVersatz, _mm(H));
  // Hoehe der oberen Ausgleichslage (#136): eigene Massketten-Angabe RECHTS der Wand, damit
  // sie die Gesamthoehe links nicht beruehrt. Sie entsteht NUR, wenn der Rechenkern an genau
  // einer Lage `ausgleich: true` gesetzt hat; eine reine 200-mm-Wand bleibt zeichengleich.
  {
    const cs = (w.courses || []);
    const ag = cs.length && cs[cs.length - 1] && cs[cs.length - 1].ausgleich === true
      ? cs[cs.length - 1] : null;
    const kag = (ag && kanten && kanten[ag.lage]) ? kanten[ag.lage] : null;
    if (ag && kag)
      s += `<g class="ausgleichslage" data-ausgleich-hoehe="${_n(kag.hoehe_mm)}">`
        + vD(Y(kag.oberkante_mm), Y(kag.unterkante_mm), right0 + 7, _mm(kag.hoehe_mm))
        + `</g>`;
  }
  // Breite: direkt ueber der Oeffnung. Hoehe und Bruestung stehen seit Felix (12/2026) NICHT
  // mehr mitten in der Wand, sondern als eigene Kette(n) am LINKEN Wandrand, ausserhalb der
  // Gesamthoehe (s. `oeffnungsKetten`): Wandunterkante -> Bruestung -> Oberkante Oeffnung.
  for (const op of openings) {
    const L_ = Math.min(X(op.x0), X(op.x1)), R_ = Math.max(X(op.x0), X(op.x1)), T_ = Y(op.y1);
    s += hD(L_, R_, T_ - 2, _mm(op.x1 - op.x0), A);
  }
  if (ketten.length) {
    s += `<g class="oeffnung-hoehen" data-ketten="${ketten.length}">`;
    ketten.forEach((k, i) => {
      const xk = left0 - 7 - hoeheVersatz - OEFFNUNG_KETTE_MM * (i + 1);
      // Hilfslinien: vom linken Oeffnungsrand waagrecht bis knapp ueber die Kette hinaus
      // (duenn, gestrichelt); die Wandunterkante ist schon die Wandkante selbst.
      for (const op of k.oeffnungen)
        for (const z of [op.y0, op.y1]) {
          if (z <= 1e-6) continue;
          s += `<line class="hilfslinie" x1="${_n(xk - 1)}" y1="${_n(Y(z))}" x2="${_n(Math.min(X(op.x0), X(op.x1)))}" y2="${_n(Y(z))}" `
            + `stroke="${A}" stroke-width="0.15" stroke-dasharray="0.8 0.6"/>`;
        }
      s += `<g class="kette" data-kette="${i}">`;
      for (let j = 1; j < k.punkte.length; j++)
        s += vD(Y(k.punkte[j]), Y(k.punkte[j - 1]), xk, _mm(k.punkte[j] - k.punkte[j - 1]), A);
      s += `</g>`;
    });
    s += `</g>`;
  }
  for (const st of (w.steps || [])) {
    const L_ = Math.min(X(st.x0_mm), X(st.x1_mm)), R_ = Math.max(X(st.x0_mm), X(st.x1_mm)), T_ = Y(st.height_mm);
    s += hD(L_, R_, T_ - 2, _mm(st.x1_mm - st.x0_mm), STP);
    s += vD(T_, bot0, R_ + 2, _mm(st.height_mm), STP);
  }
  return s;
}

/**
 * Bodenblech-MASSKETTE als Daten (Modul 7, Entscheid 2026-10-07: Masskette statt Blasen).
 *
 * Je realem Bodenblechteil ein Glied — GELESEN aus `bodenblechTeile()` (`sembla-montage.js`),
 * also aus derselben Quelle, aus der `bodenblechSvg()` die Bleche zeichnet; eine zweite
 * Blechzerlegung gibt es nicht ([A-1]/[D-4]).
 *
 *  - LAGE (`x0_mm`/`x1_mm`) ist das Rastermass: die Teilstriche stehen genau auf den
 *    gezeichneten Blechgrenzen bzw. Stossmarken.
 *  - ANGESCHRIEBEN wird das Mass, unter dem das Teil in der Stueckliste steht
 *    (`sembla-bom.js`): beim Standardblech das Rastermass („Bodenblech 1000 mm"), beim
 *    Sonderzuschnitt sein Fertigmass `bauteil_mm` („Bodenblech Sonderzuschnitt 498 mm"),
 *    dort mit dem Teileart-Symbol ◆ ([P-19]) voran, damit die Abweichung um das Blechspiel
 *    ([A-12]) als Sonderzuschnitt lesbar ist und nicht als Rechenfehler.
 *  - Eine AUSSPARUNG ([A-28]) hat kein Teil und damit kein Glied: sie bleibt eine Luecke in
 *    der Kette.
 *
 * Damit geht die Kette GEOMETRISCH immer mit der Wandlaenge auf (Σ Raster + Σ Aussparungen =
 * Wandlaenge, [A-29]); die angeschriebenen Zahlen weichen davon um die Aussparungen und um
 * 2 mm je Sonderzuschnitt ab — gewollt, denn die Kette beantwortet „welches Blech liegt wo",
 * nicht ein zweites Mal die Wandlaenge (die steht unveraendert als Gesamtmass darueber).
 *
 * Ein Alt-Wandelement ohne `base_plate.teile` liefert die LEERE Liste: dort gibt es keine
 * reale Teilung und kein Stuecklistenmass je Teil — eine Kette waere erfunden.
 *
 * @param {any} w Wandelement
 * @returns {Array<{x0_mm:number,x1_mm:number,art:"standard"|"sonder",mass_mm:number|null,text:string}>}
 */
export function bodenblechKette(w) {
  const real = w && w.base_plate && Array.isArray(w.base_plate.teile) && w.base_plate.teile.length;
  if (!real) return [];
  return bodenblechTeile(w).map(t => {
    const sonder = t.art === "sonder";
    const mass = sonder ? (t.bauteil_mm != null ? t.bauteil_mm : null) : t.raster_mm;
    return { x0_mm: t.x0_mm, x1_mm: t.x0_mm + t.raster_mm, art: t.art, mass_mm: mass,
             text: (sonder ? ART_SYMBOL.sonder + (mass != null ? " " : "") : "")
               + (mass != null ? _mm(mass) : "") };
  });
}

/**
 * Lage der Bodenblech-Masskette unter der Wand (Papier-mm ab Wandunterkante). Sie liegt
 * UNTER dem Gesamtmass (+7, Beschriftungskasten bis +7,4, Teilstriche bis +8,3; die Zahlen der
 * Kette beginnen bei +8,3) — der Raum zwischen Blech und Gesamtmass gehoert den
 * Ausgleichspunktmarken — und bleibt mit ihren Ausweichzeilen (bis +17,9) im vorhandenen
 * unteren Zeichnungsrand (`PAD_MM` + 4 = 18):
 * Blattmasstab, viewBox und Gesamtmass bleiben bit-gleich.
 */
export const BLECHKETTE_Y_MM = 11;

/**
 * Bodenblech-Masskette als SVG (Papier-mm) — Masslinie je Teil, Teilstriche an den Teilgrenzen,
 * Zahl mittig. Passt die Zahl nicht zwischen ihre Teilstriche (kurzes Blech, grober Masstab),
 * weicht sie deterministisch in eine von ZWEI Zeilen UNTER der Linie aus — die erste, in der sie
 * keine schon gesetzte Zahl beruehrt. Die Kette verdeckt so weder das Gesamtmass noch die
 * Ausgleichspunktmarken, und kurze Bleche bleiben lesbar.
 */
function _bodenblechKetteSvg(w, X, bot0) {
  const glieder = bodenblechKette(w);
  if (!glieder.length) return "";
  const C = FARBE.mass, T = 1.3, F = 2.4, LW = 0.3, yk = bot0 + BLECHKETTE_Y_MM;
  const breite = t => t.length * 1.44 + 1.6;               // wie die Beschriftung in `_bemassung`
  // [A-10] Der Sonderzuschnitt steht mit ◆ und in der Kennfarbe `BLECH_SONDER` (rot, „pruefen").
  const lab = (x, y, t, f = C) => `<rect x="${_n(x - breite(t) / 2)}" y="${_n(y - 2.7)}" width="${_n(breite(t))}" `
    + `height="3.1" rx="0.5" fill="#fff" fill-opacity="0.85"/>`
    + `<text x="${_n(x)}" y="${_n(y - 0.4)}" font-size="${F}" fill="${f}" text-anchor="middle">${t}</text>`;
  const strich = x => `<line x1="${_n(x - T)}" y1="${_n(yk + T)}" x2="${_n(x + T)}" y2="${_n(yk - T)}" `
    + `stroke="${C}" stroke-width="${LW}"/>`;
  // Zeile 0 = ueber der Linie (nur wenn die Zahl zwischen die eigenen Teilstriche passt),
  // Zeilen 1/2 = darunter. Je Ausweichzeile das rechte Ende der zuletzt gesetzten Zahl.
  const ZEILE_Y = [yk, yk + 3.4, yk + 6.5], frei = [-Infinity, -Infinity];
  let s = `<g class="bbkette">`;
  for (const g of glieder) {
    const a = Math.min(X(g.x0_mm), X(g.x1_mm)), b = Math.max(X(g.x0_mm), X(g.x1_mm));
    const m = (a + b) / 2, bw = breite(g.text);
    s += `<line class="bbk" data-art="${g.art}" data-mass="${g.mass_mm == null ? "" : _n(g.mass_mm)}" `
      + `x1="${_n(a)}" y1="${_n(yk)}" x2="${_n(b)}" y2="${_n(yk)}" stroke="${C}" stroke-width="${LW}"/>`
      + strich(a) + strich(b);
    if (!g.text) continue;
    let z = 0;
    if (bw > b - a - 1) {
      const l = m - bw / 2, ab = 0.6;
      z = frei[0] + ab <= l ? 1 : (frei[1] + ab <= l ? 2 : (frei[0] <= frei[1] ? 1 : 2));
      frei[z - 1] = m + bw / 2;
    }
    s += lab(m, ZEILE_Y[z], g.text, g.art === "sonder" ? BLECH_SONDER.farbe : C);
  }
  return s + `</g>`;
}

/** Bildunterschrift/Kopfzeile der Zeichnung (Wand, Masse, Masstab). */
export function zeichnungTitel(w, masstab, planinhalt = PLANINHALT_STANDARD) {
  // Direkt aus `length_mm`/`height_mm` — keine Meter-Schattenumrechnung (#64).
  return planinhalt + " · " + (w.name || "Wand") + " · "
    + _mm(w.length_mm) + " × " + _mm(w.height_mm) + " · M 1:" + masstab;
}

/**
 * Masstabsgetreue Wandabwicklung als SVG.
 *
 * Zeichnet ausschliesslich aus dem Wandelement: Steine je Lage (i2/i3), Oeffnungen,
 * gestufte Kontur, Bodenblech / Spannblech oben, Vorspannstraenge mit den REALEN Stangenstuecken
 * (Kopplungen, Sonderlaengen) und Ankerungen, Bemassung, Steinreihen-Nummerierung.
 *
 * @param {object} w Wandelement
 * @param {object} [opts] Darstellungsoptionen (siehe `normOptionen`)
 * @returns {{svg:string,inner:string,masstab:number,breite_mm:number,hoehe_mm:number,viewBox:string}}
 */
export function zeichnungSvg(w, opts = {}) {
  const o = normOptionen(opts);
  const G = _grid(w), C = _course(w), L = w.length_mm, H = w.height_mm;
  // [D-11] Beschriftung am linken Wandende + Bemassung: linker Rand breiter, Hoehenkette aussen.
  const weV = o.masse && wandendeLinksBeschriftet(w) ? WE_MASS_VERSATZ_MM : 0;
  // #136 EINE Quelle fuer jede z-Koordinate einer Steinlage: die kanonischen Kanten des
  // Wandelements. `KA(li)` ist die Kante der Lage `li`, `OK(n)` die Oberkante nach `n` Lagen
  // (die Deutung der Konturwerte aus `topLagen()`). Fuer eine reine 200-mm-Wand liefern beide
  // exakt `li x 200` bzw. `n x 200` — das Blatt bleibt dort zeichengleich.
  const KANTEN = wandLagenKanten(w);
  const KA = li => KANTEN[li] || { unterkante_mm: 0, oberkante_mm: 0, hoehe_mm: 0 };
  const OK = n => lagenOberkanteMm(w, n, KANTEN);
  // Oeffnungen in Wand-mm; ihre Hoehenketten liegen links ausserhalb der Gesamthoehe und
  // verbreitern den linken Rand um `extraL` (nur mit Bemassung und Oeffnungen, sonst 0).
  // Die Blattgroesse rechnet diesen Rand mit (`blattFuer()` liest `breite_mm`).
  const OPS = (w.openings || []).map(op => ({ x0: op.g0 * G, x1: op.g1 * G, y0: OK(op.l0), y1: OK(op.l1) }));
  const KETTEN = o.masse ? oeffnungsKetten(OPS) : [];
  const extraL = KETTEN.length * OEFFNUNG_KETTE_MM;
  const masstab = MASSTAB;                       // [D-2]: immer 1:20, das Blatt waechst
  const sc = 1 / masstab, pad = PAD_MM, padL = pad + weV;   // sc: Papier-mm je Wand-mm
  // `vbW0`: Breite OHNE den Zusatzrand der Oeffnungsketten (der kommt per translate dazu, s. u.).
  const wPx = L * sc, hPx = H * sc, vbW0 = wPx + padL + pad, vbW = vbW0 + extraL, vbH = hPx + 2 * pad + 4;
  const X = x => padL + x * sc, Y = y => pad + (hPx - y * sc);
  // `LF` ist eine SCHRIFTGROESSE des Blattes, keine Geometrie: sie haengt bewusst weiter an der
  // REGULAEREN Lagenhoehe, damit die Beschriftung ueber das ganze Blatt gleich gross bleibt. Ob
  // ein Text in eine Lage passt, wird dagegen an deren REALER Hoehe entschieden (s. u., #136).
  const SW = 0.22, LF = Math.min(3.2, C * sc * 0.55);
  let s = "";

  // Steine je Lage — maßstäblich mit der REALEN Lagenhoehe und Lagenkante ([D-4]/#136).
  for (const c of (w.courses || [])) {
    const k = KA(c.lage), y1 = k.oberkante_mm, y0 = k.unterkante_mm, hc = k.hoehe_mm;
    for (const st of (c.stones || [])) {
      const fill = st.type === "i3" ? FARBE.i3 : FARBE.i2;
      s += `<rect x="${_n(X(st.x0))}" y="${_n(Y(y1))}" width="${_n((st.x1 - st.x0) * sc)}" height="${_n(hc * sc)}" `
        + `fill="${fill}" stroke="${FARBE.stein_rand}" stroke-width="${SW}"/>`;
      if (o.steintypen && (st.x1 - st.x0) * sc > 7 && hc * sc > 4.5)
        s += `<text x="${_n(X((st.x0 + st.x1) / 2))}" y="${_n(Y((y0 + y1) / 2) + LF * 0.35)}" font-size="${_n(LF)}" `
          + `fill="${FARBE.stein_text}" text-anchor="middle">${st.type}</text>`;
    }
  }

  // Oeffnungen
  for (const op of (w.openings || [])) {
    const x0 = op.g0 * G, x1 = op.g1 * G, y0 = OK(op.l0), y1 = OK(op.l1);
    s += `<rect x="${_n(X(x0))}" y="${_n(Y(y1))}" width="${_n((x1 - x0) * sc)}" height="${_n((y1 - y0) * sc)}" `
      + `fill="#fff" stroke="${FARBE.oeffnung}" stroke-width="${_n(SW * 1.6)}" stroke-dasharray="1.6 1.1"/>`;
    s += `<text x="${_n(X((x0 + x1) / 2))}" y="${_n(Y((y0 + y1) / 2) + 1)}" font-size="${_n(Math.min(3.4, LF * 1.2))}" `
      + `fill="${FARBE.oeffnung}" text-anchor="middle">${op.art === "fenster" ? "Fenster" : (op.art === "durchbruch" ? "Durchbruch" : "Tür")}</text>`;
  }

  // Wandkontur je Rasterspalte (lokale Oberkante) — die kanonische Ableitung aus
  // `sembla-montage.js`. Sie traegt Wandumriss, Spannbleche oben UND die Verzahnungskennzeichnung;
  // eine zweite Konturrechnung waere nach [A-1]/[D-4] unzulaessig.
  const tl = topLagen(w), N = tl.length;

  // Verzahnungsbereiche (#82, [G-10]): eigene Gruppe unmittelbar NACH den Steinen und
  // VOR Kontur, Blechen, Straengen, Bemassung und Brandschutz-Kurztext. Damit verdeckt sie
  // nichts vom Ausfuehrungsnoetigen, und die Brandschutzgruppe bleibt die letzte des SVG.
  s += _verzahnungSvg(w, X, Y, sc, tl, G, KA, OK, LF);

  // Die dicke schwarze AEUSSERE UMRISSLINIE der Wand ist mit #123 ERSATZLOS entfallen — hier
  // stand die gestufte Konturpolylinie (`stroke-width = SW * 2.4`). Sie war die staerkste Linie
  // des Blattes und lief ueber die Bauteillinien am Wandrand hinweg; die Steinrechtecke tragen
  // ihre eigenen Raender und zeichnen den Umriss damit ohnehin. Es tritt KEINE Ersatzlinie an
  // ihre Stelle — auch keine duennere und keine andere Farbe.
  //
  // `tl`/`N` bleiben: sie tragen weiterhin Spannblech oben, Verzahnungskennzeichnung, Anker und
  // Bemassung. Die Konturableitung selbst (`topLagen`) ist unberuehrt, ebenso `FARBE.kontur`
  // (Schriftfeldtext) und die Konturen der Baugruppenbilder von Modul 5.

  // Anschluesse: Bodenblech als REALE TEILFOLGE mit Stoessen ([A-10]/[A-11]/[A-12]),
  // Spannblech oben unveraendert je Rasterspalte (wenn oben Blech).
  //
  // Gezeichnet wird ueber `bodenblechSvg()` aus `sembla-montage.js` — dieselbe
  // Ableitung, die Baugruppenbild und Wandueberblick von Modul 5 benutzen. Damit sind
  // Teilgrenzen und Stosspositionen zwischen den Ausgaben zwangslaeufig gleich, und es
  // entsteht KEINE zweite Blechzerlegung im Ausgabemodul ([A-1]/[D-4]) — genau dasselbe
  // Muster wie bei `topLagen()` und `stangenStuecke()`. Weil das Blatt-SVG hier
  // entsteht, tragen Vorschau, Druck-HTML und die eigenstaendige SVG-Datei dieselbe
  // Zeichenkette ([D-6]). Masstab, Bemassung und Spannblech oben bleiben unberuehrt.
  // [A-1]/[D-9] Die Blechdicke ist ein Katalogmass; fehlt es, bleibt hier ein reines
  // ZEICHENMASS uebrig — gezeichnet wird das Blech trotzdem, ein Bauteilmass wird daraus
  // ausdruecklich NICHT zurueckgelesen.
  const bth = Math.max(1.2, (w.bom && w.bom.stahlblech_dicke_mm ? w.bom.stahlblech_dicke_mm : 10) * sc);
  const topConn = (w.prestress && w.prestress.top_connection) || "blech";
  // [D-4]/#97 Plattendicke: das reale Katalogmass der Spannplatte steht seit #92 als
  // `rod_kopf_zuschlag_mm` im Wandelement. Es wird hier NUR GELESEN und unveraendert an
  // `spannplatteSvg()` durchgereicht — dieselbe Zahl, die Modul 1 durchreicht, damit dasselbe
  // Bauteil in beiden Ausgaben gleich dick ist. Fehlt es (Spannblech oben oder kein eindeutiges
  // Katalogmass), bleibt es beim festen Symbolmass; nachgerechnet und ersetzt wird nichts.
  const plD = (w.prestress && w.prestress.rod_kopf_zuschlag_mm) || 0;
  // [D-4]/#97 Kopplungsmutterhoehe: die reale Einbauhoehe ist das DOPPELTE des seit #92 im
  // Wandelement stehenden Fussoffsets (`rod_fuss_offset_mm` = halbe Mutternhoehe, [A-19]).
  // Auch das wird hier NUR GELESEN und unveraendert an `kopplungsmutterSvg()`/`schraubeSvg()`
  // durchgereicht — dieselbe Zahl, die Modul 1 durchreicht, damit dasselbe Bauteil in beiden
  // Ausgaben gleich hoch ist. Fehlt es (kein eindeutiges Katalogmass), bleibt es beim festen
  // Symbolmass; nachgerechnet und ersetzt wird nichts.
  const kuH = 2 * ((w.prestress && w.prestress.rod_fuss_offset_mm) || 0);
  // [D-4]/#97 Schluesselweite der Kopplungsmutter: ihr realer Durchmesser steht als
  // `kupplung_sw_mm` im Wandelement (Modul 1 leitet ihn beim Auslegen aus dem gewaehlten
  // Katalogprodukt ab). Auch das wird hier NUR GELESEN und unveraendert an
  // `kopplungsmutterSvg()` durchgereicht — dieselbe Zahl, die Modul 1 durchreicht, damit
  // dasselbe Bauteil in beiden Ausgaben gleich breit ist. Der Katalog wird hier nicht
  // angefasst ([D-1]). Fehlt das Mass, bleibt es beim festen Symbolmass `SPANN_MM.d`.
  const kuSw = (w.prestress && w.prestress.kupplung_sw_mm) || 0;
  // [D-4]/#97 Einbauhoehe und Schluesselweite der SPANNMUTTER: beide stehen als
  // `spannmutter_h_mm`/`spannmutter_sw_mm` im Wandelement (Modul 1 leitet sie beim Auslegen aus
  // dem gewaehlten Katalogprodukt ab). Auch sie werden hier NUR GELESEN und unveraendert an
  // `mutterSvg()`/`spannplatteSvg()` durchgereicht — dieselben Zahlen, die Modul 1 durchreicht,
  // damit dasselbe Bauteil in beiden Ausgaben gleich gross ist. Der Katalog wird hier nicht
  // angefasst ([D-1]). Fehlt ein Mass, bleibt es fuer DIESE Achse beim festen Symbolmass
  // (`SPANN_MM.mutter_h` bzw. `SPANN_MM.d`); erfunden wird nie eines.
  const smH = (w.prestress && w.prestress.spannmutter_h_mm) || 0;
  const smSw = (w.prestress && w.prestress.spannmutter_sw_mm) || 0;
  // [D-4]/#97 BREITE der Spannplatte: ihr reales Bauteilmass steht als `spannplatte_b_mm` im
  // Wandelement (Modul 1 leitet es beim Auslegen aus dem gewaehlten Katalogprodukt ab). Auch das
  // wird hier NUR GELESEN und unveraendert an `spannplatteSvg()` durchgereicht — dieselbe Zahl,
  // die Modul 1 durchreicht, damit dasselbe Bauteil in beiden Ausgaben gleich breit ist. Der
  // Katalog wird hier nicht angefasst ([D-1]). Fehlt das Mass, bleibt es beim festen Bauteilmass
  // `SPANN_MM.platte_b_mm` (110 mm); erfunden wird nie eines. Die Sichtbarkeitsuntergrenze
  // `platte_b_min` bleibt unveraendert in Kraft — bei kleinem Blattmasstab zeigt das Blatt
  // deshalb weiterhin die geklemmte Breite, real wie fest.
  const spB = (w.prestress && w.prestress.spannplatte_b_mm) || 0;
  // [D-4]/#97 Einbauhoehe und Schluesselweite der MUTTER DES EINLEGEBLECHS ([A-16]) und
  // Schluesselweite der SECHSKANTSCHRAUBE FUSS ([A-19]): alle drei stehen als
  // `zp_mutter_h_mm`/`zp_mutter_sw_mm`/`senkkopf_sw_mm` im Wandelement (Modul 1 leitet sie beim
  // Auslegen aus den gewaehlten Katalogprodukten ab). Auch sie werden hier NUR GELESEN und
  // unveraendert an `zwischenpunktSvg()`/`schraubeSvg()` durchgereicht — dieselben Zahlen, die
  // Modul 1 durchreicht, damit dieselbe Wand in beiden Ausgaben dieselben Bauteilmasse zeigt.
  // Der Katalog wird hier nicht angefasst ([D-1]). Fehlt ein Mass, bleibt es fuer DIESES Mass
  // beim festen Symbolmass; erfunden wird nie eines, und kein Bauteil entfaellt.
  const zpH = (w.prestress && w.prestress.zp_mutter_h_mm) || 0;
  const zpSw = (w.prestress && w.prestress.zp_mutter_sw_mm) || 0;
  const skSw = (w.prestress && w.prestress.senkkopf_sw_mm) || 0;
  // Schaftdurchmesser der Schraube (2026-10-07): `senkkopf_d_mm` am Wandelement (Nenndurchmesser
  // des Gewindes), gelesen wie in Modul 1. Fehlt es, bleibt der Schaft Symbolmass.
  const skD = (w.prestress && w.prestress.senkkopf_d_mm) || 0;
  // [D-4] BREITE des EINLEGEBLECHS in Wandrichtung ([A-14]): `einlegeblech_b_mm` am Wandelement
  // (Modul 1 leitet es aus `breite_mm` des gewaehlten Katalogprodukts ab). NUR GELESEN und an
  // `zwischenpunktSvg()` durchgereicht — dieselbe Zahl wie in Modul 1. Fehlt es, bleibt die
  // Balkenbreite das feste Symbolmass `SPANN_MM.blech_b`.
  const ebB = (w.prestress && w.prestress.einlegeblech_b_mm) || 0;
  s += bodenblechSvg(w, X, Y, sc, bth, { n: _n, rand: SW * 0.5 });
  // Ausgleichspunkte als Marken UNTER dem Bodenblech ([A-20]…[A-24], #96/#97) — eigene Gruppe
  // unmittelbar nach dem Blech, an dessen Unterkante sie haengen, und VOR Deckenanschluss-,
  // Einlegeblech-, Kopplungs- und Stangengruppe: sie liegen ausserhalb der Wandflaeche und
  // verdecken damit kein Ausfuehrungsmass. Gezeichnet wird ueber `ausgleichspunktSvg()` aus
  // `sembla-montage.js` — dieselbe Funktion, denselben Darstellungsschluessel und damit dieselbe
  // Form und Kennfarbe wie die Wandansicht von Modul 1 ([D-4]); eine eigene Marke hier waere
  // Drift. Massgebend ist allein `w.ausgleichspunkte` des Rechenkerns: hier wird keine Position
  // gerechnet, verschoben oder erfunden. Eine Wand ohne Punkte und ein Alt-Wandelement ohne das
  // Feld liefern die leere Zeichenkette — dann entsteht auch keine Gruppe, das Blatt bleibt
  // zeichengleich zum Stand davor. Weil das Blatt-SVG hier entsteht, tragen Vorschau, Druck-HTML
  // und die eigenstaendige SVG-Datei dieselbe Zeichenkette ([D-6]).
  {
    // `SPANN_EINHEIT.blatt` ist derselbe Faktor, den die Vorspannsymbole weiter unten als `SYM`
    // fuehren (#106); er steht hier ausgeschrieben, weil diese Gruppe VOR jener Deklaration
    // entsteht — dieselbe eine Quelle, keine zweite Zahl.
    const ag = ausgleichspunktSvg(w, X, Y, sc, bth, { n: _n, e: SPANN_EINHEIT.blatt });
    if (ag) s += `<g class="agp">${ag}</g>`;
  }
  if (topConn === "blech") {
    for (let k = 0; k < N; k++) {
      // #136 Das Spannblech oben liegt auf der REALEN lokalen Oberkante (bei Ausgleichslage also
      // auf der Wandhoehe, nicht auf dem naechsten 200er-Raster).
      const h = OK(tl[k]);
      if (h <= 0) continue;
      s += `<rect x="${_n(X(k * G))}" y="${_n(Y(h) - bth)}" width="${_n(G * sc)}" height="${_n(bth)}" `
        + `fill="${FARBE.stahl}" stroke="${FARBE.stahl_rand}" stroke-width="${_n(SW * 0.4)}"/>`;
    }
  }

  // Vorspannstraenge: reale Segmente + reale Stangenstuecke (Kopplungen, Sonderlaengen)
  //
  // Bezugsmass aller Spannkomponenten-Symbole (#106): FESTE Papier-mm. Vorher stand hier
  // `C * sc`, also die Lagenhoehe auf dem Blatt — und weil `sc = 1/masstab` ist und der
  // Blattmasstab aus der WANDGROESSE gewaehlt wird, war dasselbe Bauteil auf einem 1:25-Blatt
  // viermal so gross wie auf einem 1:100-Blatt. Symbolmasse gehoeren zur Darstellung und
  // stehen deshalb fest, genau wie `SW` und die Schriftgroessen dieses Blattes. Die frueher
  // hier gefuehrte Untergrenze der Plattenbreite (`pw = 2.2`) ist entfallen: sie liegt jetzt
  // als `SPANN_MM.platte_b_min` beim Symbol selbst, also fuer beide Ausgaben gleich ([D-4]).
  const SYM = SPANN_EINHEIT.blatt;
  // STRICHSTAERKE DER GEWINDESTANGE (#121): der reale Durchmesser mal dem Blattmasstab, also
  // `SPANN_MM.rod_d_mm * sc` — dieselbe Rechnung, mit der Kopplungsmutter und Spannplatte seit
  // #97 masstabsgetreu sind. Vorher stand hier eine FESTE Papier-mm-Staerke (`SW * 2.6`, fuer das
  // Reststueck `SW * 3.4`): bei 1:50 waren das 0,57 mm gegen 0,60 mm Mutternbreite — die Stange
  // verdeckte die Mutter an ihrem eigenen Stoss, seit #112 zusaetzlich, weil sie VOR ihr liegt.
  //
  // Die Sichtbarkeitsuntergrenze liegt — wie bei der Plattenbreite ([D-4]/#97) — AUSSEN um das
  // masstabsgetreue Mass und gilt damit fuer jeden Masstab gleich; sie bleibt in jedem Fall
  // unter dem Mutterndurchmesser. ⚠ Nachziehpunkt [P-6]/[D-4]: dieselbe `Math.max`-Zeile steht
  // ein zweites Mal in der Wandansicht von Modul 1 (`docs/wandplanung.html`) — nur die WERTE
  // kommen aus der einen Quelle in `sembla-montage.js`. Die Gleichheit beider Ansichten sichert
  // der Test.
  //
  // Das RESTSTUECK traegt dadurch KEINE groessere Staerke mehr als das Standardstueck (eine
  // Stange ist ueberall gleich dick): unterschieden werden die Arten weiter ueber `stueckFarbe()`
  // und die weisse Stueckelungs-Haarlinie (#112) — beide unveraendert.
  const STANGE_SW = Math.max(SPANN_MM.rod_d_min * SYM, SPANN_MM.rod_d_mm * sc);
  // Farbrang der Standardlaengen ([D-4]): aus den Katalog-Standardlaengen, sonst aus der
  // Auswahl der Wand — dieselbe Folge wie in Legende, Modul 1 und Modul 5.
  const FOLGE = stangenFarbFolge(w, o.stangen_laengen_mm);
  // Weisse HAARLINIE am Stangenstoss (#112): sie macht die Stueckelung ablesbar, wo zwei
  // Stuecke DERSELBEN Art aneinanderstossen — die Kopplungsmutter sagt nur, DASS gekoppelt
  // wird, nicht wo die Grenze liegt. Seit der Rueckmeldung vom 2026-09-09 liegt sie zusammen
  // mit der Stange VOR der Mutter (s. u.).
  //
  // Breite (AGW-Termin 2026-09-28): GENAU die gezeichnete Strichbreite der Gewindestange,
  // also `STANGE_SW` — buendig, ohne Ueberstand. Bis dahin war sie aus dem Durchmesser der
  // Kopplungsmutter mit Faktor 1,5 abgeleitet und ragte beidseits ueber Mutter und Stange
  // hinaus. ⚠ Nachziehpunkt [P-6]/[D-4]: dieselbe Zuweisung steht ein zweites Mal in der
  // Wandansicht von Modul 1 (`docs/wandplanung.html`); die Gleichheit beider Ansichten sichert
  // der Test.
  const HAAR_B = STANGE_SW, HAAR_SW = SW * 0.6, HAAR_FARBE = "#fff";
  // Alle KOPPLUNGSMUTTERN kommen in den VORDERGRUND (#106): gesammelt in `vorn` und als eigene
  // Gruppe NACH Einlegeblechen, Deckenanschluss-Symbolen, Platten und Blechen gesetzt, damit
  // keines davon sie ueberdeckt.
  // Vor ihr liegt seit #112 nur noch die Stangengruppe (s. u.); Bemassung und Brandschutzgruppe
  // bleiben danach.
  // Alle STANGENLINIEN kommen in den Vordergrund (#112): gesammelt in `stangen` und als eigene
  // Gruppe ZULETZT gesetzt — nach Steinen, Blechen, Deckenanschluss-Symbolen, Einlegeblechen
  // UND nach den Kopplungsmuttern. Die Gewindestange ist das Bauteil, an dem die Vorspannung
  // abgelesen wird — sie darf von KEINEM Bauteil verdeckt werden, auch nicht von der Mutter
  // an ihrem eigenen Stoss. Anker (Spannplatte, Schraube, Spannmutter) bleiben, wo sie sind,
  // und rutschen damit HINTER die Stange. Die weissen Haarlinien laufen im selben Akkumulator
  // mit und liegen damit ebenfalls vor der Mutter — genau das verlangt die Rueckmeldung.
  let vorn = "", stangen = "";
  for (const col of (w.tension_columns || [])) {
    const x = X(col.x_mm), lt = _obenBei(w, col.x_mm);
    for (const sg of _segmente(w, col)) {
      // Gezeichnet werden die REALEN Stuecke samt Ueberstand des Reststuecks ([Z-6]/[D-4]) —
      // dieselbe Geometrie wie in Modul 1/5, deshalb aus `stangenStuecke()` und nicht aus den
      // Kopplungshoehen: die kappen den Ueberstand ab und liessen ein kurzes Reststueck
      // verschwinden. Ein leeres Ergebnis heisst gemeldeter Zuschnittkonflikt — dann wird
      // NICHTS gezeichnet, statt eine Stange zu erfinden (die Meldung steht im Blatt).
      const stuecke = stangenStuecke(w, sg);
      for (let i = 0; i < stuecke.length; i++) {
        const st = stuecke[i], letzter = i === stuecke.length - 1;
        stangen += `<line x1="${_n(x)}" y1="${_n(Y(st.z0_mm))}" x2="${_n(x)}" y2="${_n(Y(st.z1_mm))}" `
          + `stroke="${stueckFarbe(st.art, st.len_mm, FOLGE)}" stroke-width="${_n(STANGE_SW)}"/>`;
        // Der Stoss traegt die KOPPLUNGSMUTTER — als langer Zylinder in Seitenansicht (#110),
        // aus derselben Funktion wie die Wandansicht von Modul 1. Kreis und Sechseck entfallen.
        // Dazu seit #112 die weisse HAARLINIE quer zur Stange, genau auf `z1_mm` des UNTEREN
        // Stuecks: die Stueckelungsgrenze. Sie steht unmittelbar nach ihrer Stangenlinie im
        // selben Akkumulator — also vor der Stange — und dieser Akkumulator wird als letzte
        // Bauteilgruppe ausgegeben: Haarlinie und Stange liegen damit auch vor der
        // Kopplungsmutter. Das letzte Stueck bekommt keine: dort ist kein Stoss, sondern das
        // Segmentende.
        if (!letzter) {
          const yS = Y(st.z1_mm);
          stangen += `<line x1="${_n(x - HAAR_B / 2)}" y1="${_n(yS)}" x2="${_n(x + HAAR_B / 2)}" `
            + `y2="${_n(yS)}" stroke="${HAAR_FARBE}" stroke-width="${_n(HAAR_SW)}"/>`;
          vorn += kopplungsmutterSvg(x, yS, SYM, { n: _n, hoehe_mm: kuH, sw_mm: kuSw, sc });
        }
      }
      const au = sg.anker_unten || (sg.z0_mm === 0 ? "bodenblech" : "spannplatte");
      const ao = sg.anker_oben || (sg.z1_mm === lt ? topConn : "spannplatte");
      // Mutter als kurzer, Spannplatte als langgezogenes flaches Rechteck — Geometrie und
      // Kennfarbe geteilt ([D-4]/#110). Die Symbolmasse sind fest (#106) und in Modul 1
      // dieselben; masstabstreue Bauteilmasse sind die Plattenbreite (`spB`, Untergrenze wie
      // bisher), seit #97 die Plattendicke (`plD`, oben wie unten dasselbe Bauteil), Hoehe
      // (`kuH`) und Schluesselweite (`kuSw`) der Kopplungsmutter sowie Hoehe (`smH`) und
      // Schluesselweite (`smSw`) der SPANNMUTTER — gleich, ob sie auf der Platte sitzt oder
      // unter einem Spannblech oben allein steht. Die Platte LIEGT AUF der Kante — oben wie unten.
      if (au === "bodenblech") {
        // Fussfolge nach [A-19] (#97): von unten die Sechskantschraube (ihr Kopf ragt unter
        // dem Bodenblech heraus), darauf das Blech, darauf AUFLIEGEND die Kopplungsmutter.
        // Bis #97 stand hier eine normale Mutter, zur Haelfte im Blech, ohne Schraube.
        // `hoehe_mm` ist das FREMDE Mass der Kopplungsmutter (Schaftbeginn nach [A-19]);
        // Die eigenen Masse der Schraube (2026-10-07): `sw_mm` = Kopfbreite, `d_mm` = Schaft
        // (Gewinde-Nenndurchmesser), Kopfhoehe = Normmass DIN 933 M10 aus `SPANN_MM.kopf_h_mm`.
        s += schraubeSvg(x, Y(sg.z0_mm), SYM, bth, { n: _n, hoehe_mm: kuH, sw_mm: skSw, d_mm: skD, sc });
        vorn += kopplungsmutterSvg(x, Y(sg.z0_mm), SYM,
          { n: _n, auf: true, hoehe_mm: kuH, sw_mm: kuSw, sc });
      } else s += spannplatteSvg(x, Y(sg.z0_mm), SYM, sc,
        { n: _n, dicke_mm: plD, breite_mm: spB, mutter_h_mm: smH, mutter_sw_mm: smSw });
      if (ao === "spannplatte")
        s += spannplatteSvg(x, Y(sg.z1_mm), SYM, sc,
          { n: _n, dicke_mm: plD, breite_mm: spB, mutter_h_mm: smH, mutter_sw_mm: smSw });
      else s += mutterSvg(x, Y(sg.z1_mm), SYM,
        { n: _n, auf: true, hoehe_mm: smH, sw_mm: smSw, sc });
    }
  }

  // Deckenanschluss ([P-24]/[D-4], #95/#97): rotes Z je Anschlusspunkt, eigene Gruppe NACH den
  // Ankern (Spannplatte, Spannmutter, Schraube) und VOR Einlegeblechen, Kopplungsmuttern und
  // Straengen. Bis #97 stand sie VOR den Ankern und lag damit unter der Spannmutter, die den
  // 3,6-mm-Schenkel ueber zwei Drittel seiner Laenge verschluckte. Die GEWINDESTANGE bleibt
  // unveraendert im Vordergrund (#112) — sie ist die letzte Bauteilgruppe und kreuzt das Symbol;
  // die Anker selbst sind unveraendert gezeichnet.
  // Gezeichnet werden die Punkte des Rechenkerns ([A-26]/[A-27]); gelaufen wird ueber die realen
  // Spannachsen, der Punkt liefert nur die Zugehoerigkeit — es wird keine Achse erfunden. Symbol
  // und Kennfarbe kommen aus sembla-montage.js, also dieselbe Form wie in der Wandansicht von
  // Modul 1, ohne eigene Geometrie und ohne Bemassung am Bauteil.
  // Bezugskante ist die LOKALE Oberkante der Achse (`_obenBei`) — dort liegt auch ihre
  // Spannplatte; eine Achse unter einer Staffelstufe traegt ihr Symbol an der Stufenoberkante.
  // `plD`/`sc` sind dieselben Zahlen, die auch die Spannplatte bekommt (#97): der untere Schenkel
  // liegt unmittelbar ueber deren Oberkante. Ohne Plattenmass — und ebenso an einer Achse mit
  // Spannblech oben, die gar keine Platte hat — bleibt es beim festen Symbolmass der geteilten
  // Funktion; hier wird nichts nachgerechnet und kein Sonderfall gebaut.
  {
    const dcK = new Set((w.deckenanschlusspunkte || []).map(p => p.k));
    const dc = (w.tension_columns || []).filter(c => dcK.has(c.k));
    if (dc.length) {
      s += `<g class="dcs">`;
      for (const col of dc)
        s += deckenanschlussSvg(X(col.x_mm), Y(_obenBei(w, col.x_mm)), SYM,
          { n: _n, dicke_mm: plD, sc });
      s += `</g>`;
    }
  }

  // Einlegebleche der Zwischenspannpunkte ([A-14]/#110): eigene Gruppe VOR den Stangenlinien
  // und VOR Bemassung und Brandschutzgruppe — sie verdeckt damit kein Ausfuehrungsmass, und die
  // Brandschutzgruppe bleibt die letzte des Blattes. Bis #112 stand sie NACH den Straengen und
  // legte sich damit ueber die durchlaufende Gewindestange; das war genau der gemeldete
  // Fehler. Die Gruppe selbst ist unveraendert — nur ihre Stelle in der Zeichenkette. Gezeichnet werden die WIRKSAMEN Punkte
  // des Rechenkerns; Symbol, Kennfarbe und die aufsitzende Mutter kommen aus
  // sembla-montage.js — dieselben Formen wie in der Wandansicht von Modul 1, ohne eigene
  // Geometrie, ohne neue Kennfarbe und ohne Bemassung am Bauteil.
  {
    const zp = wirksameZwischenpunkte(w);
    if (zp.length) {
      s += `<g class="zsp">`;
      for (const p of zp)
        // Formgleich zur Wandansicht: Schenkel und Strichstaerke sind FESTE Symbolmasse aus
        // `SPANN_MM` (#106). Die BALKENBREITE ist das reale Blechmass in Wandrichtung
        // (`breite_mm`, × sc, ohne Untergrenze) — ohne Katalogmass Symbolmass.
        // Die aufsitzende Mutter ([A-16]) bekommt seit #97 ihre realen Masse ueber
        // `mutter_h_mm`/`mutter_sw_mm` und denselben `sc` wie alle anderen Bauteilmasse des
        // Blattes.
        s += zwischenpunktSvg(X(p.x_mm), Y(p.z_mm),
          { n: _n, e: SYM, breite_mm: ebB, mutter_h_mm: zpH, mutter_sw_mm: zpSw, sc });
      s += `</g>`;
    }
  }

  // Vordergrund der Kopplungsmuttern (#106) — eigene Gruppe, NACH Straengen und
  // Einlegeblechen und VOR Bemassung und Brandschutzgruppe: sie verdeckt damit kein
  // Ausfuehrungsmass, und die Brandschutzgruppe bleibt die letzte des Blattes.
  //
  // Sie steht seit #112 (Rueckmeldung 2026-09-09) VOR der Stangengruppe und nicht mehr
  // dahinter: die Mutter ist ein OPAKES Bauteil ueber genau dem Stoss, den die weisse
  // Haarlinie markiert — lag sie obenauf, verschluckte sie Stangenende und Haarlinie und
  // damit die beiden Angaben, wegen derer ueberhaupt hingesehen wird (Stosspunkt und
  // Stueckelung). Verdeckt wird von ihr also nur, was ohnehin hinter ihr liegt. Auf ihre
  // Breite laesst sich das seit #97 NICHT mehr stuetzen: mit gefuehrter Schluesselweite ist
  // sie masstabstreu und bei kleinem Blattmasstab schmaler als die Stangenlinie (SW 17 bei
  // 1:100 = 0,17 Papier-mm). Das ist gewollt — abgemessen wird das Bauteil, nicht das Symbol.
  // [A-33] Angedeutete Spannachse der Partnerwand (geteilter Spannpunkt an der Verzahnung):
  // gestrichelt und blass, ohne Anker und ohne Stuecke — sie gehoert nicht zu dieser Wand und
  // steht deshalb weder in der Stueckliste noch in den Einbauteil-IDs. Vor den Bauteilgruppen,
  // damit sie nichts verdeckt.
  const andeut = angedeuteteAchsen(w).map((a) =>
    angedeuteteAchseSvg(X(a.x_mm), Y(a.z0_mm), Y(a.z1_mm), STANGE_SW, { k: a.k, n: _n })).join("");
  if (andeut) s += `<g class="ach">${andeut}</g>`;
  if (vorn) s += `<g class="kop">${vorn}</g>`;

  // Vordergrund der GEWINDESTANGEN (#112) — eigene Gruppe, ZULETZT von allen Bauteilen:
  // nach Steinen, Blechen, Deckenanschluss-Symbolen, Einlegeblechen UND nach dem
  // Kopplungsvordergrund. Keine Stangenlinie wird mehr von irgendeinem Bauteil ueberdeckt,
  // die weissen Haarlinien der Stoesse sind darin enthalten und damit ebenfalls frei
  // sichtbar. Bemassung und Brandschutzgruppe bleiben danach und damit unverdeckt.
  if (stangen) s += `<g class="stg">${stangen}</g>`;

  // Bemassung + Steinreihen-Nummerierung
  if (o.masse) {
    s += _bemassung(w, X, Y, padL, wPx, hPx, sc, L, H, OPS, KANTEN, weV, KETTEN);
    // Bodenblech-Masskette (Entscheid 2026-10-07): welches Stuecklistenblech wo liegt. Sie
    // gehoert zur Bemassung und folgt deshalb derselben Option; Vorschau, Druck-HTML,
    // SVG-Datei und das Zeichnungs-PDF (bettet dieses SVG ein) tragen dieselbe Zeichenkette.
    s += _bodenblechKetteSvg(w, X, Y(0));
  }
  // Steinreihen-Nummerierung: je Reihe an ihrer REALEN Mitte — die Ausgleichslage bekommt
  // damit ihre eigene fortlaufende Nummer an ihrer tatsaechlichen Hoehe (#136).
  for (let r = 0; r < _lagen(w); r++) {
    const kr = KA(r), yc = Y(kr.unterkante_mm + kr.hoehe_mm / 2);
    s += `<text x="${_n(padL - 3)}" y="${_n(yc + 1)}" font-size="${_n(Math.min(3, LF))}" fill="${FARBE.reihe}" text-anchor="end">${r + 1}</text>`;
  }

  // Wandenden-Kennzeichnung ([D-11]): Beschriftung im aeusseren Rand, vor der Brandschutzgruppe.
  s += _wandendenSvg(w, X, Y, vbW0, L, N ? OK(tl[0]) : H, N ? OK(tl[N - 1]) : H);

  // T10 Winkel Seitenanschluss: an jedem Wandende mit Brandschutzfuge in der untersten und
  // obersten Lagerfuge — Ableitung und Symbol aus sembla-montage.js, hier nichts nachgerechnet.
  {
    const sa = seitenanschlussWinkel(w).winkel;
    if (sa.length) {
      s += `<g class="sas">`;
      for (const p of sa)
        s += seitenanschlussSvg(X(p.seite === "links" ? 0 : L), Y(p.z_mm), p.seite === "links" ? -1 : 1, SYM,
          { n: _n, klasse: "sa", seite: p.seite });
      s += `</g>`;
    }
  }

  // Brandschutzklassifikation (#79): eigene Gruppe ZULETZT — sie kann damit von
  // nichts ueberzeichnet werden und verdeckt selbst nichts, weil sie im freien
  // oberen Zeichnungsrand steht (s. BRAND_*). Anders als im Lageplan gibt es keine
  // Auszeichnung Wand fuer Wand: das Blatt zeigt GENAU EINE Wand, die Angabe gilt
  // also dem Blatt. Gelesen wird nur; gewaehlt wird sie ausschliesslich in Modul 1.
  // Fehlt das Feld oder traegt es einen unbekannten Wert, gilt F0 — nie eine
  // geratene oder als geprueft dargestellte Angabe.
  {
    const bk = BRANDKLASSE[normBrandklasse(w.brandklasse)];
    s += `<g class="brand" data-brandklasse="${bk.kuerzel}">`
      + `<text x="${_n(vbW0 - BRAND_RAND_MM)}" y="${_n(BRAND_BASIS_MM)}" font-size="${_n(BRAND_FS_MM)}" `
      + `text-anchor="end" fill="${bk.farbe}">${BRAND_PRAEFIX}${bk.kuerzel}`
      + `<title>${_esc(bk.name)} — Planungskennzeichnung, kein Nachweis; `
      + `gewählt wird sie in Modul 1.</title></text></g>`;
  }

  // Linker Zusatzrand der Oeffnungs-Hoehenketten: der ganze Inhalt rueckt um `extraL` nach
  // rechts — innen bleiben alle Koordinaten (X/Y, PAD_MM) wie ohne Oeffnungen.
  if (extraL > 0) s = `<g class="rand-links" transform="translate(${_n(extraL)} 0)">${s}</g>`;
  const viewBox = `0 0 ${_n(vbW)} ${_n(vbH)}`;
  // width/height in Papier-mm => im Druck exakt 1:masstab ([D-2])
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="${_n(vbW)}mm" height="${_n(vbH)}mm" `
    + `preserveAspectRatio="xMidYMid meet" role="img" aria-label="${_esc(zeichnungTitel(w, masstab, o.planinhalt))}">${s}</svg>`;
  return { svg, inner: s, masstab, breite_mm: vbW, hoehe_mm: vbH, viewBox };
}

// ---------------------------------------------------------------- Blatt-Daten

/**
 * Stuecklisten-Zeilen des Blattes (Mengen aus `sembla-bom.js`, nur Menge > 0).
 *
 * Gewindestangenstuecke tragen ihr Teileart-SYMBOL voran ([P-19]): das Blatt kennzeichnet
 * Standardteil und Sonderteil damit auch ohne Farbe (das Reststueck ist ein Standardteil,
 * Entscheid 2026-09-14, und bleibt als eigene Position mit Fertigmass lesbar). Die Beplankung
 * (Latten/Platten/Modul-2-Verbinder) hat hier ohnehin nie eine Zeile — das Blatt liest
 * allein das Wandelement ([D-1]).
 */
export function bomZeilen(w) {
  return semblaBomItems(w).filter(it => it.menge > 0)
    .map(it => ({ label: (it.art ? ART_SYMBOL[it.art] + " " : "") + it.label, menge: semblaBomMenge(it) }));
}

/** Vorspann-Kennzahlen des Blattes (reine Ablesewerte aus dem Wandelement). */
export function vorspannZeilen(w) {
  const ps = w.prestress || {};
  const cols = w.tension_columns || [];
  let stangen = 0, sonder = new Set(), rest = new Set(), restAnz = 0;
  for (const col of cols) {
    for (const sg of _segmente(w, col)) {
      const stuecke = stangenStuecke(w, sg);
      stangen += stuecke.length;
      for (const st of stuecke) {
        // [Z-6] Reststuecke werden GETRENNT ausgewiesen: eigenes Bauteil, eigene Katalogrolle —
        // sie duerfen nicht unter den Sonderlaengen mitlaufen.
        if (st.art === "rest") {
          restAnz++;
          if (st.len_mm != null) rest.add(Math.round(st.len_mm));
          continue;
        }
        if (st.art !== "sonder") continue;
        // Materiallaenge, nicht die gezeichnete Spanne — das Fertigmass steht im Blatt.
        const len = st.len_mm != null ? st.len_mm : sg.letzte_stange_mm;
        if (len != null) sonder.add(Math.round(len));
      }
    }
  }
  const rows = [
    { label: "Spannachsen", wert: String(cols.length) },
    { label: "max. Achsabstand", wert: ps.max_span_grid != null ? ps.max_span_grid + " Raster" : "–" },
    { label: "Vorspannkraft N", wert: ps.force_kN != null ? _fmt(ps.force_kN, 0) + " kN" : "–" },
    { label: "Gewindestange", wert: _fmt(_rod(w) / 10, 0) + " cm" },
    { label: "Stangenstücke", wert: stangen + "×" },
    { label: "Sonderlängen", wert: sonder.size ? [...sonder].sort((a, b) => a - b).map(m => _fmt(m / 10, 0) + " cm").join(", ") : "–" },
    // [Z-6]: Ohne Reststueck ist der obere Abschluss OFFEN. Das wird beim Namen genannt und
    // nicht als „–" verschwiegen (ein „–" liest sich wie „nicht erforderlich"); ersetzt wird
    // es nie durch eine Standardlaenge. Die betroffenen Segmente stehen im Mangelblock.
    { label: "Spannstück", wert: rest.size
        ? [...rest].sort((a, b) => a - b).map(m => _fmt(m / 10, 1) + " cm").join(", ") + " · " + restAnz + "×"
        : (konfliktZeilen(w).length ? "fehlt — siehe Zuschnittkonflikte" : "–") },
    { label: "oberer Anschluss", wert: ((w.prestress && w.prestress.top_connection) || "blech") === "blech" ? "Spannblech oben" : "Spannplatte" },
  ];
  return rows;
}

/**
 * Strangtabelle (je Spannachse Position, Stangenzahl und die KONKRETEN Einbauteil-IDs
 * ihrer Stücke) — Datenzugriff/Detailblatt.
 *
 * Die IDs stehen hier und nicht an jedem Stück im SVG: bei 1:50 sind die Stücke wenige
 * Millimeter hoch, eine Beschriftung je Stück würde das Blatt zusetzen. Die Achse `k` ist
 * am gezeichneten Strang angeschrieben, Segment und Stück werden von unten gezählt — damit
 * ist jede ID der Baustellenstückliste eindeutig einem gezeichneten Stück zuzuordnen
 * ([P-19]). Gerechnet wird nichts: die IDs kommen aus `einbauteile()` ([D-1]).
 */
export function strangZeilen(w) {
  const nachAchse = new Map();
  for (const t of einbauteile(w)) {
    const l = nachAchse.get(t.k) || [];
    l.push(t); nachAchse.set(t.k, l);
  }
  return (w.tension_columns || []).map(col => {
    let stangen = 0;
    for (const sg of _segmente(w, col)) stangen += stangenStuecke(w, sg).length;
    const teile = nachAchse.get(col.k) || [];
    return {
      label: "k" + col.k + " · x = " + _fmt(col.x_mm / 10, 1) + " cm",
      wert: stangen + "×",
      ids: teile.map(t => t.id),
      // Jede ID traegt ihr Teileart-SYMBOL unmittelbar voran: so sind Standardteil und
      // Sonderteil auch im Schwarz-Weiss-Druck am Blatt ablesbar, ohne
      // die Fertigmaße zu wiederholen (die stehen in der Stücklisten-Tabelle des Blattes).
      teile: teile.map(t => ART_SYMBOL[t.art] + t.id),
    };
  });
}

/**
 * Blattzeilen der Einbauteil-IDs je Spannachse ([P-19]) — nur Achsen mit Stücken. Eine Achse
 * traegt selten mehr als fuenf Stücke; die Zeile bleibt damit kurz genug fuer die Seitenspalte
 * des Blattes, und es muss keine ID ans gezeichnete Stück geschrieben werden.
 */
export function einbauteilZeilen(w) {
  return strangZeilen(w).filter(r => r.teile.length)
    .map(r => ({ label: r.label, wert: r.teile.join(" ") }));
}

/**
 * Klartext der Zuschnittkonflikte ([Z-5]/[Z-6]) — je Grund ein Satz. Die Gruende sind die
 * des Rechenkerns (`validation.zuschnitt_konflikte[].grund`); ein unbekannter Grund wird
 * unveraendert benannt statt weggelassen.
 */
export const KONFLIKT_TEXT = {
  kein_reststueck: "Oberer Wandabschluss offen: kein Spannstück gewählt ([Z-6]) — Vorspannung nicht bestückbar.",
  reststueck_zu_lang: "Gewähltes Spannstück ist länger als das Segment ([Z-6]) — keine Zerlegung möglich.",
  mindestmass: "Fertigmaß unter dem Mindestmaß ([Z-5]) — weitere Standardlänge wählen.",
  kein_ausgangsprodukt: "Kein Ausgangsprodukt für das nötige Fertigmaß ([Z-2]/[Z-5]).",
  keine_standardlaenge: "Keine Standardlänge gewählt ([Z-1]) — Zerlegung nicht bestimmt.",
};

/**
 * Zuschnittkonflikte des Wandelements als Blattzeilen, gruppiert nach Grund.
 *
 * Das Blatt darf einen unvollstaendigen Zuschnitt NICHT als vollstaendig zeigen: fehlt das
 * Reststueck des oberen Abschlusses ([Z-6]), sind Zeichnung UND Stueckliste unvollstaendig,
 * und beides muss auf dem Blatt stehen — bisher war der Befund nur in Modul 1 sichtbar.
 * Gelesen wird ausschliesslich `validation.zuschnitt_konflikte`; hier wird nichts
 * nachgerechnet und nichts bewertet ([D-1]).
 */
export function konfliktZeilen(w) {
  const zk = (w.validation && w.validation.zuschnitt_konflikte) || [];
  const nach = new Map();
  for (const k of zk) {
    const g = String(k.grund || "unbekannt");
    const e = nach.get(g) || { grund: g, anzahl: 0, straenge: new Set() };
    e.anzahl++; if (k.k != null) e.straenge.add(k.k);
    nach.set(g, e);
  }
  return [...nach.values()].map(e => ({
    grund: e.grund,
    text: KONFLIKT_TEXT[e.grund] || e.grund,
    anzahl: e.anzahl,
    straenge: [...e.straenge].sort((a, b) => a - b),
  }));
}

/**
 * Klartext der Verzahnungsbefunde ([G-10]/[G-12], #82) — je Grund ein Satz. Die Gruende sind
 * die des Rechenkerns (`validation.interlock_fehler[].grund`); ein unbekannter Grund wird
 * unveraendert benannt statt weggelassen.
 */
export const VERZAHNUNG_GRUND = {
  nicht_ganzzahlig: "Position oder Breite nicht ganzzahlig ([G-10]) — Bereich abgewiesen.",
  leeres_intervall: "Leeres Intervall, Breite kleiner oder gleich null ([G-10]) — Bereich abgewiesen.",
  ausserhalb_wand: "Bereich liegt außerhalb der Wandgrenzen ([G-10]) — Bereich abgewiesen.",
  ungueltige_paritaet: "Ungültige Startlage, erwartet wird die unterste oder die zweite Lage ([G-10]) — Bereich abgewiesen.",
  ueberlappt_oeffnung: "Bereich überlappt eine Öffnung ([G-10]) — Bereich abgewiesen.",
  ueberlappt_verzahnung: "Bereich überlappt einen anderen Verzahnungsbereich ([G-10]) — Bereich abgewiesen.",
};

/** Klartext der nicht baubaren Restbreite, die erst durch die Aussparung entsteht ([G-6]). */
export const VERZAHNUNG_RESTSEGMENT = "Restbreite neben der Aussparung nicht baubar ([G-6]) — "
  + "Bereichsbreite oder Wandlänge ändern.";

/** Klartext der Fehler am T-Anschluss der durchlaufenden Wand ([G-21]). */
export const VERZAHNUNG_T_FEHLER = {
  luecke_restbreite: "T-Anschluss: neben dem Stein der Partnerwand bleibt eine nicht baubare "
    + "Restbreite ([G-6]/[G-21]) — Anschluss verschieben.",
  kein_brueckenstein: "T-Anschluss: kein Brückenstein über dem Anschlussfeld möglich, weder mittig "
    + "noch wechselseitig ([G-21]) — Stoßfuge liefe durch alle Lagen.",
};

/**
 * Verzahnungsbefunde des Wandelements als Blattzeilen ([G-10]/[G-12], #82).
 *
 * Zwei Quellen, beide unveraendert aus dem Rechenkern gelesen und hier weder nachgerechnet
 * noch bewertet ([D-1]):
 *   * `validation.interlock_fehler` — abgewiesene Bereiche samt Grund und Rasterlage. Sie
 *     stehen NICHT in `wandelement.interlocks` und sind deshalb im Verband auch nicht
 *     ausgefuehrt; genau darum muessen sie benannt werden ([P-9]).
 *   * `validation.interlock_invalid_segments` — Restbreiten, die erst durch die Aussparung
 *     nicht mehr baubar sind ([G-6]), mit Steinreihe und Rasterlage.
 * Die Rasterlage eines abgewiesenen Bereichs kann roh und damit unbrauchbar sein (z.B. nicht
 * ganzzahlig) — sie wird dann als fehlend benannt statt gerundet.
 */
export function verzahnungZeilen(w) {
  const v = (w && w.validation) || {};
  const zeilen = [];
  for (const f of (v.interlock_fehler || [])) {
    const g = String(f.grund || "unbekannt");
    const b = f.bereich || {};
    const ganz = Number.isInteger(b.g0) && Number.isInteger(b.g1);
    zeilen.push({
      art: "bereich", grund: g, text: VERZAHNUNG_GRUND[g] || g,
      wo: ganz ? `Raster ${b.g0}–${b.g1}` : "Rasterlage nicht auswertbar",
    });
  }
  for (const seg of (v.interlock_invalid_segments || [])) {
    zeilen.push({
      art: "restsegment", grund: "restbreite_nicht_baubar", text: VERZAHNUNG_RESTSEGMENT,
      wo: `Steinreihe ${seg.lage + 1}, Raster ${seg.start_grid}, Breite ${seg.breite_grid} Raster`,
    });
  }
  // [G-21] T-Anschluss ohne aufgehenden Brueckenstein (nur mit T-Anschluss vorhanden).
  for (const f of (v.t_anschluss_fehler || [])) {
    zeilen.push({
      art: "t_anschluss", grund: String(f.grund), text: VERZAHNUNG_T_FEHLER[f.grund] || String(f.grund),
      wo: `Raster ${f.g0}–${f.g1}`,
    });
  }
  return zeilen;
}

/**
 * Verzahnungs-Mangelblock des Blattes ([G-10]/[G-12], #82) — leer, wenn es keinen Befund
 * gibt (kein leerer Kasten, wie bei der Legende in [D-4]).
 *
 * Der Schlusssatz sagt genau, was gilt: der abgewiesene Bereich ist im gezeichneten Verband
 * nicht ausgefuehrt. Er behauptet ausdruecklich NICHT, das Blatt sei unvollstaendig — nach
 * [G-12] ist das kein Baubarkeitsausschluss, und die Zeichnung zeigt den tatsaechlich
 * gerechneten Verband.
 */
export function verzahnungMaengelHtml(w) {
  const z = verzahnungZeilen(w);
  if (!z.length) return "";
  return `<div class="zmangel">`
    + z.map(e => `<div><span class="chip"></span><span>${_esc(e.text)} ${_esc(e.wo)}.</span></div>`).join("")
    + `</div><div class="zfuss">Abgewiesene Bereiche sind im gezeichneten Verband `
    + `<b>nicht ausgeführt</b>: die Steine stehen dort wie ohne Verzahnung. Der Anschluss ist `
    + `in „Wandplanung" zu berichtigen — hier wird nichts angenommen und nichts stillschweigend `
    + `zurechtgerückt.</div>`;
}

/**
 * Mangelblock des Blattes ([Z-5]/[Z-6]) — leer, wenn es keinen Konflikt gibt (kein leerer
 * Kasten, wie bei der Legende in [D-4]).
 */
export function maengelHtml(w) {
  const z = konfliktZeilen(w);
  if (!z.length) return "";
  return `<div class="zmangel">`
    + z.map(e => `<div><span class="chip"></span><span>${_esc(e.text)} `
      + `Betrifft ${e.anzahl} Segment(e)`
      + (e.straenge.length ? ` in Spannachse ${e.straenge.map(k => "k" + k).join(", ")}` : "")
      + `.</span></div>`).join("")
    + `</div><div class="zfuss">Bis zur Behebung sind Zeichnung und Stückliste dieses Blattes `
    + `unvollständig: Für die betroffenen Segmente ist kein Zuschnitt bestimmt — es wird `
    + `ausdrücklich keine Länge und keine Ersatzstange angenommen.</div>`;
}

// ------------------------------------------------------------------ Blatt-HTML

const _tab = rows => `<table class="ztab"><tbody>`
  + rows.map(r => `<tr><td>${r.label}</td><td class="r">${_esc(r.wert !== undefined ? r.wert : r.menge)}</td></tr>`).join("")
  + `</tbody></table>`;

/**
 * Schriftfeld des Blattes — GENAU die zwingenden Angaben ([D-8], #61): Projekt, Wand mit
 * ihren Massen, Planinhalt, Plan-Nr., Index, Masstab, Einheit und Zeichner. Kopfdaten
 * kommen aus `eingaben.projekt` (Modul 0), die Zeichnung fuehrt keine eigenen
 * Projektfelder ([D-7]).
 *
 * Bauherrenschaft, Planverfasser und Phase stehen NICHT mehr hier: sie entscheiden am
 * Blatt nichts und sind am Projekt gepflegt ([L-11]). Ebenso entfaellt das frueher
 * verpflichtende Statik-Feld — die Zeichnung weist ohnehin nichts nach, und ein leeres
 * Erklaerfeld ist kein Nachweis ([D-8] unveraendert: kein Ergebnis, kein Rechenmodell).
 *
 * Eine FEHLENDE optionale Angabe erzeugt keine Zeile (kein „–", kein „###"): ein
 * Platzhalter liest sich wie eine gepflegte Angabe, die es nicht gibt.
 */
export function schriftfeldHtml(w, eingaben = {}, masstab = MASSTAB, opts = {}, blatt = null) {
  const o = normOptionen(opts);
  const p = (eingaben && eingaben.projekt) || {};
  const dim = _mm(w.length_mm) + " × " + _mm(w.height_mm);   // reine mm-Werte (#64)
  const row = (k, v) => (v === undefined || v === null || String(v) === "")
    ? "" : `<div class="ztb-row"><div class="k">${k}</div><div class="v">${_esc(v)}</div></div>`;
  return `<div class="ztitleblock">`
    + `<div class="col">${row("Projekt", p.name || w.name)}${row("Wand", (w.name || "") + " · " + dim)}`
    // Blattformat ([D-2]): wer das Blatt druckt oder faltet, liest hier, welches Papier es
    // braucht („A3", „A3 verlängert 297 × 840", „A2") — der Masstab ist immer 1:20.
    + `${row("Blatt", blatt && blatt.label)}</div>`
    + `<div class="col">${row("Planinhalt", o.planinhalt)}${row("Plan Nr.", p.plan_nr)}${row("Index", p.index)}</div>`
    + `<div class="col">`
    + `<div class="ztb-row"><div class="k">Maßstab</div><div class="v">1 : ${masstab}</div></div>`
    // Die EINE Einheitenangabe des Blattes (#64): alle Masszahlen der Zeichnung
    // sind reine Millimeterwerte und tragen deshalb kein Suffix ([D-3]).
    + `<div class="ztb-row"><div class="k">Einheit</div><div class="v">mm</div></div>`
    + row("Gez.", p.gez)
    + `</div></div>`;
}

/**
 * Stangeneintraege der Blattlegende ([D-4]) — EINE Ableitung fuer das HTML-Blatt
 * (`legendeHtml`) und das Zeichnungs-PDF (`legendeWand` in `sembla-zeichnungspdf.js`).
 * Eintraege und Farben kommen aus `stangenLegende` (`sembla-montage.js`), also aus
 * derselben Quelle wie Modul 1 und Modul 5; das Blatt haengt nur an den Sonderzuschnitt
 * „/ abgelängt" an.
 * @param {any} [w] @param {{stangen_laengen_mm?:number[]}} [opts]
 * @returns {Array<{art:string,len_mm:number|null,farbe:string,text:string}>}
 */
export function stangenLegendeZ(w, opts = {}) {
  if (!w) return [];
  const folge = stangenFarbFolge(w, opts && opts.stangen_laengen_mm);
  return stangenLegende(wandStangenStuecke(w), folge).map(e => ({ art: e.art, len_mm: e.len_mm,
    // T10: der Typzusatz („(oben)“) steht hinter „/ abgelängt“.
    farbe: e.farbe, text: e.art === "sonder"
      ? e.label.replace(STUECK_LABEL.sonder, STUECK_LABEL.sonder + " / abgelängt") : e.label }));
}

/**
 * Legende des Darstellungsschluessels ([D-4]).
 *
 * Das Wandelement ist OPTIONAL und wird nur fuer die Eintraege gebraucht, die es nicht
 * immer gibt: der Verzahnungseintrag (#82) erscheint ausschliesslich, wenn die Wand
 * wirklich einen Verzahnungsbereich fuehrt — ein Schluessel fuer eine nicht gezeichnete
 * Kennzeichnung waere derselbe leere Kasten, den [D-4] schon fuer die Legende ausschliesst.
 *
 * Die STANGEN stehen seit 2026-10-07 ebenfalls nur, wenn sie gezeichnet wurden
 * (`stangenLegende`): jede vorkommende Standardlaenge mit ihrer Laenge und eigenen Farbe,
 * der Sonderzuschnitt, das Reststueck mit Laenge. Ohne Wandelement steht keine Stange da.
 * @param {any} [w] Wandelement
 * @param {{stangen_laengen_mm?:number[]}} [opts] Standardlaengen des Katalogs ([D-4])
 */
export function legendeHtml(w, opts = {}) {
  const i = (c, cls) => `<i class="${cls || ""}" style="background:${c}"></i>`;
  // #110: das Einlegeblech ist ein offenes Profil, kein Farbblock — sein Legendenfeld traegt
  // deshalb die Kontur (Rand statt Fuellung) und damit dieselbe Form wie im Blatt.
  const ip = c => `<i class="zsp" style="border-color:${c}"></i>`;
  return `<div class="zlegende">`
    + stangenLegendeZ(w, opts).map(e => `<span>${i(e.farbe)}${_esc(e.text)}</span>`).join("")
    // #110: Legendenfeld ist der stehende Zylinder, nicht mehr der Punkt — die Formen im
    // Blatt und in der Legende muessen dasselbe Bauteil zeigen ([D-4]). Wortlaut unveraendert.
    // Seit 2026-10-07 drei Eintraege statt „Kopplung / Verankerung": Kopplungsmutter und
    // Fussschraube tragen eigene Kennfarben, die Mutterfarbe bleibt Spannmutter und Mutter des
    // Einlegeblechs. Dieselben Farben wie in der Zuschnittlegende von Modul 1 ([D-4]).
    + `<span>${i(FARBE.kupplung, "zyl")}Kopplungsmutter</span>`
    + `<span>${i(FARBE.mutter, "zyl")}Verankerung (Mutter)</span>`
    + `<span>${i(FARBE.schraube, "zyl")}Sechskantschraube (Spannblech unten)</span>`
    + `<span>${i(FARBE.platte, "plate")}Spannplatte</span>`
    + `<span>${i(FARBE.stahl, "plate")}Spannblech unten / oben</span>`
    // Reale Bodenblechteile ([A-10]/[A-11]/[A-12]): Stoss und Sonderzuschnitt stehen
    // NUR dann in der Legende, wenn sie im Blatt auch gezeichnet wurden — ein
    // Alt-Wandelement ohne `base_plate.teile` zeigt eine durchgehende Platte und
    // bekommt deshalb keinen dieser Eintraege ([D-4]). Der Sonderzuschnitt ist seit dem
    // AGW-Termin vom 2026-09-28 NUR orange gefuellt (keine Schraffur mehr) — im
    // Schwarz-Weiss-Ausdruck bewusst nicht mehr unterscheidbar, die Plaene gehen in Farbe raus.
    // #91: Das Legendenfeld zeigt die Marke SO, WIE SIE IM BLATT STEHT — eine weisse Linie
    // IN einem stahlfarbenen Blechfeld. Ein weisses Feld allein waere auf dem hellen
    // Blattgrund unsichtbar, ein dunkles zeigte eine Farbe, die es im Blatt nicht gibt.
    + (bodenblechStoesse(w).length
        ? `<span>${i(`linear-gradient(90deg,${FARBE.stahl} 0 40%,${BLECHSTOSS.farbe} 40% 60%,`
            + `${FARBE.stahl} 60% 100%)`, "plate")}${BLECHSTOSS.label} (Spannblech unten)</span>` : "")
    + (bodenblechTeile(w).some(t => t.art === "sonder")
        ? `<span>${i(BLECH_SONDER.farbe, "plate")}${BLECH_SONDER.label}</span>` : "")
    // Bodenblech-Aussparung ([A-28]/#138): genannt GENAU DANN, wenn die Wand wirklich eine
    // Luecke fuehrt. Das Feld traegt — wie im Blatt — einen LEEREN, gestrichelten Umriss statt
    // eines Blechfeldes: dort liegt kein Blech, und die Aussparung darf mit der weissen
    // Stossmarke weder farblich noch in der Form verwechselbar sein ([D-4]).
    // [A-32] Seit R03 nur, wo WIRKLICH kein Blech liegt; unter einer Verzahnung am Wandende
    // liegt das Blech der Partnerwand und hat einen eigenen Eintrag.
    + ((w && bodenblechLeereLuecken(w).length)
        ? `<span><i class="bas" style="color:${AUSSPARUNG.farbe}"></i>`
          + `${AUSSPARUNG.label} (kein Spannblech unten)</span>` : "")
    + ((w && bodenblechVerzahnung(w).length)
        ? `<span><i class="bpp" style="color:${PARTNERBLECH.farbe}"></i>`
          + `${PARTNERBLECH.label}</span>` : "")
    // [A-33] Angedeutete Spannachse der Partnerwand — nur, wenn sie im Blatt steht.
    + ((w && angedeuteteAchsen(w).length)
        ? `<span><i class="ach" style="color:${ANGEDEUTETE_ACHSE.farbe}"></i>`
          + `${ANGEDEUTETE_ACHSE.label}</span>` : "")
    // Einlegeblech der Zwischenspannpunkte ([A-14]/#110): genannt nur, wenn die Wand
    // wirklich einen wirksamen Punkt fuehrt, und mit dem Klartext aus sembla-montage.js.
    + ((w && wirksameZwischenpunkte(w).length)
        ? `<span>${ip(ZWISCHENPUNKT.farbe)}${ZWISCHENPUNKT.label}</span>` : "")
    // Deckenanschluss ([P-24]/#95): genannt nur, wenn die Wand wirklich einen Anschlusspunkt
    // fuehrt. Das Legendenfeld traegt — wie das Einlegeblech — die KONTUR statt einer Fuellung,
    // hier als Z mit oberem Schenkel links und unterem rechts, also dieselbe Form wie im Blatt.
    + ((w && (w.deckenanschlusspunkte || []).length)
        ? `<span><i class="dcs" style="border-color:${DECKENANSCHLUSS.farbe}"></i>`
          + `${DECKENANSCHLUSS.label}</span>` : "")
    // T10 Winkel Seitenanschluss — genannt nur, wenn das Blatt einen zeichnet; Feld = das L.
    + ((w && seitenanschlussWinkel(w).winkel.length)
        ? `<span><i class="sas" style="border-color:${SEITENANSCHLUSS.farbe}"></i>`
          + `${SEITENANSCHLUSS.label}</span>` : "")
    // Ausgleichspunkte ([A-20]…[A-24]/#97): genannt GENAU DANN, wenn im Blatt auch Marken
    // gezeichnet wurden — dieselbe Abfrage wie dort, kein leeres Legendenfeld. Das Feld traegt
    // die Dreiecksform der Marke (also ihr NICHT FARBLICHES Merkmal) und nennt die Lage in
    // Worten, damit sie im Schwarz-Weiss-Ausdruck aufloesbar bleibt.
    + ((w && (w.ausgleichspunkte || []).length)
        ? `<span><i class="agp" style="border-bottom-color:${AUSGLEICHSPUNKT.farbe}"></i>`
          + `${AUSGLEICHSPUNKT.label} — unter dem Spannblech unten</span>` : "")
    + `<span>${i(FARBE.i3, "plate")}i3 (37,5 cm)</span>`
    + `<span>${i(FARBE.i2, "plate")}i2 (25 cm)</span>`
    // Brandschutzklassifikation (#79): BEIDE Klassen stehen hier, jede mit ihrer
    // Bedeutung in Worten — der Kurztext auf dem Blatt ist sonst nicht aufloesbar.
    // Schluessel ist das KUERZEL, kein Farbfeld: `FARBE.stahl` ist dieselbe Farbe
    // wie die kanonische F0-Kennfarbe, ein Farbfeld hiesse also zugleich
    // „Bodenblech / Spannblech oben". Der Buchstabenschluessel folgt ohnehin dem ■/◆/▲-Muster
    // aus [P-19] und traegt schwarz-weiss.
    + `<span><b style="color:${BRANDKLASSE.F0.farbe}">${BRANDKLASSE.F0.kuerzel}</b>`
    + ` ${BRANDKLASSE.F0.name}</span>`
    + `<span><b style="color:${BRANDKLASSE.F30.farbe}">${BRANDKLASSE.F30.kuerzel}</b>`
    + ` ${BRANDKLASSE.F30.name}</span>`
    // Verzahnung (#82): NUR bei vorhandenem Bereich, und wie beim Brandschutz als
    // BUCHSTABENSCHLUESSEL statt Farbfeld — die Kennzeichnung selbst traegt ohne Farbe
    // (gestrichelte Begrenzung + Schraffur der Aussparungen), also darf auch ihr
    // Legendeneintrag nicht an einer Farbe haengen.
    + (((w && w.interlocks) || []).length
        ? `<span><b style="color:${FARBE.verzahnung}">${VERZAHNUNG.kuerzel}</b>`
          + ` ${VERZAHNUNG.name}</span>`
        : "")
    // [D-11] Fugenmarken an den Wandenden — nur, wenn sie im Blatt stehen.
    // Gestrichelt wie im Blatt (Felix 06.12.2026, 23:14).
    + wandendenLegende(w).map(e => `<span><i class="wef" style="color:${e.farbe}"></i>${_esc(e.text)}</span>`).join("")
    + `</div>`
    // [P-19] Der Kennzeichnungsschluessel der Einbauteile steht ausdruecklich MIT Symbolen
    // dabei: Farbe allein waere im Schwarz-Weiss-Druck keine Kennzeichnung.
    // Wortlaut aus ART_LABEL — genau der der Baustellenstückliste, damit Blatt und Liste
    // dieselben Begriffe benutzen und nicht zwei Namen für dasselbe Bauteil führen.
    // Das Reststueck ist ein Standardteil (Entscheid 2026-09-14) und steht nicht mehr eigens;
    // Normteile kennt das Blatt nicht (keine Preis-/Produktaufloesung in der Zeichnung).
    + `<div class="zfuss">${ART_SYMBOL.standard} ${ART_LABEL.standard} · `
    + `${ART_SYMBOL.sonder} ${ART_LABEL.sonder} · `
    + `Einbauteil-ID GS-k&lt;Spannachse&gt;.&lt;Segment von unten&gt;.&lt;Stück von unten&gt; — `
    + `dieselben IDs führt die Baustellenstückliste (Modul 4).</div>`;
}

/** Sichtbarer Text eines HTML-Bausteins (fuer die Hoehenschaetzung der Kaesten). */
const _klartext = h => String(h == null ? "" : h).replace(/<[^>]*>/g, "").replace(/&[a-z]+;/g, "x");

/**
 * Hoehenschaetzung der Blattkaesten in CSS-px — das Modul ist DOM-frei, die Blattgroesse
 * muss aber VOR dem Layout feststehen (`blattFuer()`). Gerechnet wird mit den Schriftgroessen
 * aus `ZEICHNUNG_CSS`, einer mittleren Zeichenbreite und reichlicher Zeilenhoehe: lieber
 * eine Tabellenspalte zu viel als ein abgeschnittener Kasten.
 */
const SCHAETZ = Object.freeze({ zeichen: 0.53, zeile: 1.36, innen: LAYOUT_PX.spalte - 20 });
const _zeilen = (zeichen, fs, breite) => Math.max(1, Math.ceil(zeichen * fs * SCHAETZ.zeichen / Math.max(20, breite)));
/** Tabelle `.ztab` (11 px; Einbauteil-IDs 9 px mit umbrechender Wertspalte). */
function _hoeheTab(rows, fs, wertUmbricht) {
  let h = 0;
  for (const r of rows) {
    const l = _klartext(r.label).length, v = String(r.wert !== undefined ? r.wert : r.menge).length;
    const n = wertUmbricht
      ? _zeilen(v, fs, SCHAETZ.innen - Math.min(120, 8 + l * fs * SCHAETZ.zeichen))
      : _zeilen(l + v + 3, fs, SCHAETZ.innen);
    h += n * fs * SCHAETZ.zeile + 3;
  }
  return h;
}
/** Mangel-/Hinweisblock `.zmangel` (10 px) samt Fusstext `.zfuss` (9,5 px). */
function _hoeheMangel(html) {
  const [liste, fuss] = String(html).split('<div class="zfuss">');
  let h = 0;
  for (const m of liste.matchAll(/<div><span class="chip"><\/span>(.*?)<\/div>/g))
    h += _zeilen(_klartext(m[1]).length, 10, SCHAETZ.innen - 16) * 14 + 6;
  if (fuss) h += _zeilen(_klartext(fuss).length, 9.5, SCHAETZ.innen) * 13.3 + 4;
  return h;
}
/** Legende `.zlegende` (10 px, umbrechende Eintraege) samt Fusstext. */
function _hoeheLegende(html) {
  const [liste, fuss] = String(html).split('<div class="zfuss">');
  let h = 0, x = 0, zeilen = 0;
  for (const m of liste.matchAll(/<span>(.*?)<\/span>/g)) {
    const b = 20 + _klartext(m[1]).length * 10 * SCHAETZ.zeichen;
    if (b > SCHAETZ.innen) {                       // langer Eintrag: eigener, umbrechender Block
      if (x > 0) { zeilen++; x = 0; }
      zeilen += Math.ceil(b / (SCHAETZ.innen - 20));
      continue;
    }
    if (x > 0 && x + 10 + b > SCHAETZ.innen) { zeilen++; x = b; }
    else x += (x > 0 ? 10 : 0) + b;
  }
  if (x > 0) zeilen++;
  h += zeilen * (10 * SCHAETZ.zeile + 3);
  if (fuss) h += _zeilen(_klartext(fuss).length, 9.5, SCHAETZ.innen) * 13.3 + 4;
  return h;
}

/**
 * Die Kaesten der Tabellenspalte in Blattreihenfolge — EINE Liste fuer das Blatt
 * (`blattHtml()`) und fuer die Blattgroesse (`blattFuer()`), damit beide dieselben Kaesten
 * kennen. `hoehe_px` ist die Schaetzung des fertigen Kastens (Rahmen, Innenabstand, Titel).
 * @returns {Array<{klasse:string,titel:string,inhalt:string,hoehe_px:number}>}
 */
function _seitenKaesten(w, o) {
  const k = [];
  const kasten = (klasse, titel, inhalt, h) => k.push({ klasse, titel, inhalt,
    hoehe_px: Math.ceil(16 + _zeilen(titel.length, 10.8, SCHAETZ.innen) * 14 + 5 + h) });
  const bom = bomZeilen(w), ids = einbauteilZeilen(w), vs = vorspannZeilen(w);
  kasten("zbox", "Baustellenstückliste (Mengen)", _tab(bom), _hoeheTab(bom, 11, false));
  // [P-19] Konkrete Einbauteil-IDs je Spannachse — Liste und Zeichnung benennen dieselben
  // Stücke. Leer (kein Kasten), wenn die Wand keine bestückte Spannachse hat.
  if (ids.length) kasten("zbox zids", EINBAUTEIL_TITEL, _tab(ids), _hoeheTab(ids, 9, true));
  kasten("zbox", "Vorspannung", _tab(vs), _hoeheTab(vs, 11, false));
  // [A-33] Geteilte Spannpunkte an Verzahnungen: welche Wand die Achse fuehrt — kein Mangel.
  const gt = geteiltHtml(w);
  if (gt) kasten("zbox", GETEILT_TITEL, gt, _hoeheMangel(gt));
  // [Z-5]/[Z-6] Zuschnittkonflikte stehen VOR der Legende und nur, wenn es welche gibt:
  // ein unvollstaendiger Zuschnitt darf auf dem Blatt nicht als vollstaendig erscheinen.
  const mg = maengelHtml(w);
  if (mg) kasten("zbox mangel", MANGEL_TITEL, mg, _hoeheMangel(mg));
  // [G-10]/[G-12] Regelwidrige Verzahnungsbereiche und die dadurch nicht mehr baubaren
  // Restbreiten stehen als EIGENER Kasten daneben (#82) — sie sind kein Zuschnittkonflikt
  // und ausdruecklich kein Baubarkeitsausschluss; ohne Befund gibt es keinen Kasten.
  const vz = verzahnungMaengelHtml(w);
  if (vz) kasten("zbox mangel", VERZAHNUNG_TITEL, vz, _hoeheMangel(vz));
  // Der Darstellungsschluessel bleibt — ohne ihn sind Stueckart und Einbauteil-ID am
  // Blatt nicht lesbar ([D-4]/[P-19]). Regellisten stehen hier NICHT mehr (#61, s. o.).
  const lg = legendeHtml(w, o);
  kasten("zbox", "Darstellung", lg, _hoeheLegende(lg));
  return k;
}

/**
 * Das komplette Zeichnungsblatt als HTML-Baustein (Zeichnung + Tabellen + Legende
 * + Schriftfeld). Vorschau (Modul 7) und zentraler Export nutzen GENAU
 * diese Funktion — es gibt keine zweite Blatt-/Zeichenlogik ([D-6]).
 *
 * Das Blatt traegt seine Groesse selbst (`style` in Papier-mm aus `blattFuer()`): sie ist
 * je Wand verschieden, weil der Masstab fest 1:20 ist ([D-2]). `blatt` nennt Format,
 * Papiermass, Rand und Innenflaeche fuer Vorschau, Druck (`druckCss(blatt)`) und PDF.
 *
 * @param {object} w @param {object} [eingaben] @param {object} [opts]
 * @returns {{html:string,masstab:number,format:string,svg:string,
 *   blatt:ReturnType<typeof blattFuer>,papier_mm:{w:number,h:number},rand_mm:number}}
 */
export function blattHtml(w, eingaben = {}, opts = {}) {
  const o = normOptionen(opts);
  const z = zeichnungSvg(w, o);
  const blatt = blattFuer(w, o, z);
  const P = LAYOUT_PX;
  const spalteB = blatt.spalten * P.spalte + (blatt.spalten - 1) * P.kasten_luecke;
  const html = `<div class="zsheet fmt-${blatt.format}${blatt.verlaengert ? " lang" : ""}${o.wasserzeichen ? " wm" : ""}" `
    + `style="width:${_n(blatt.innen_mm.w)}mm;height:${_n(blatt.innen_mm.h)}mm;`
    + `grid-template-columns:1fr ${spalteB}px" data-blatt="${_esc(blatt.label)}">`
    + (o.wasserzeichen ? `<div class="zwm"><span>Vorabzug</span></div>` : "")
    + `<div class="zdraw"><div class="zcap">${_esc(zeichnungTitel(w, z.masstab, o.planinhalt))}</div>`
    + `<div class="zsvg">${z.svg}</div></div>`
    + `<aside class="zside">`
    + _seitenKaesten(w, o).map(k => `<div class="${k.klasse}"><h4>${k.titel}</h4>${k.inhalt}</div>`).join("")
    + `</aside>`
    + schriftfeldHtml(w, eingaben, z.masstab, o, blatt)
    + `</div>`;
  return { html, masstab: z.masstab, format: blatt.format, svg: z.svg, blatt,
    papier_mm: { ...blatt.papier_mm }, rand_mm: blatt.rand_mm };
}

/**
 * CSS des Blattes — von Vorschau (Modul 7) und Export-Dokument gemeinsam genutzt.
 *
 * Die Blattgroesse steht FEST in Papier-mm am Blatt selbst (`style` aus `blattFuer()`,
 * je Wand verschieden — der Masstab ist fest 1:20, [D-2]) statt als Seitenverhaeltnis: eine nur bildschirmbreite Box haette dieselben Pixelmasse im
 * Blattinneren (Seitenspalte 300px, Raender, Schriftgroessen) zu einer ganz anderen
 * Bezugsbreite gestellt als der Druck — die Vorschau haette also umbrochen statt
 * skaliert (#61). Der Rahmen ist bewusst `outline`, weil er die Boxgeometrie nicht
 * veraendern darf; im Druck faellt er weg.
 */
export const ZEICHNUNG_CSS = `
  .zsheet{position:relative;box-sizing:border-box;background:#fff;color:#1c2430;
          font-family:system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;
          outline:1px solid #b9c0c8;padding:${LAYOUT_PX.rand}px;display:grid;
          grid-template-columns:1fr ${LAYOUT_PX.spalte}px;grid-template-rows:1fr auto;gap:${LAYOUT_PX.luecke}px;overflow:hidden}
  .zwm{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;
       pointer-events:none;z-index:20;overflow:hidden}
  .zwm span{transform:rotate(-32deg);font-size:150px;font-weight:800;letter-spacing:8px;
            text-transform:uppercase;color:rgba(201,70,28,.14);white-space:nowrap;
            -webkit-print-color-adjust:exact;print-color-adjust:exact}
  .zdraw{grid-column:1;grid-row:1;border:1px solid #dfe3e8;border-radius:3px;
         display:flex;flex-direction:column;min-height:0;overflow:hidden}
  .zcap{font-size:12px;font-weight:600;padding:5px 8px;border-bottom:1px solid #dfe3e8;color:#33414f;flex:0 0 auto}
  .zsvg{flex:1;display:flex;align-items:center;justify-content:center;padding:6px;min-height:0}
  .zsvg svg{max-width:100%;max-height:100%;width:auto;height:auto;display:block}
  /* Tabellen: Kaesten untereinander; passen sie nicht, beginnt die naechste Spalte
     (blattFuer() hat das Blatt dafuer breiter gemacht) — abgeschnitten wird nichts. */
  .zside{grid-column:2;grid-row:1;display:flex;flex-direction:column;flex-wrap:wrap;
         align-content:flex-start;gap:${LAYOUT_PX.kasten_luecke}px;min-height:0;overflow:hidden}
  .zbox{box-sizing:border-box;width:${LAYOUT_PX.spalte}px;border:1px solid #dfe3e8;border-radius:3px;padding:7px 9px}
  .zbox h4{margin:0 0 5px;font-size:10px;text-transform:uppercase;letter-spacing:.4px;color:#6b7682}
  table.ztab{width:100%;border-collapse:collapse;font-size:11px}
  table.ztab td{padding:1.5px 2px;vertical-align:top}
  table.ztab td.r{text-align:right;font-variant-numeric:tabular-nums;font-weight:600}
  /* Einbauteil-IDs ([P-19]): dichter Satz, damit die konkreten IDs je Spannachse in die
     Seitenspalte passen — die Zelle darf umbrechen, damit keine ID abgeschnitten wird. */
  .zbox.zids table.ztab{font-size:9px}
  .zbox.zids table.ztab td.r{text-align:left;font-weight:500;word-break:break-word}
  .zbox.mangel{border-color:#c9461c;border-width:1.5px}
  .zbox.mangel h4{color:#c9461c}
  .zmangel{font-size:10px;line-height:1.4}
  .zmangel div{display:flex;gap:6px;margin:3px 0}
  .zmangel .chip{flex:0 0 10px;height:10px;border-radius:2px;margin-top:1px;background:#c9461c;
                 -webkit-print-color-adjust:exact;print-color-adjust:exact}
  .zfuss{font-size:9.5px;color:#6b7682;margin-top:4px;line-height:1.4}
  .zlegende{display:flex;flex-wrap:wrap;gap:3px 10px;font-size:10px}
  .zlegende span{display:flex;align-items:center;gap:4px}
  .zlegende i{width:14px;height:4px;border-radius:2px;display:inline-block}
  .zlegende i.plate{height:9px;width:11px}
  .zlegende i.dot{height:8px;width:8px;border-radius:50%}
  /* #110: stehender Zylinder (Mutter/Kopplungsmutter) und offenes C-Profil (Einlegeblech) */
  .zlegende i.zyl{height:11px;width:6px;border-radius:1px}
  .zlegende i.zsp{background:none;height:6px;width:12px;border-radius:0;
                  border-top:2px solid;border-left:2px solid;border-right:2px solid}
  /* Deckenanschluss ([P-24]): Z — oberer Schenkel links, unterer rechts. Zwei Pseudoelemente,
     weil der Zug aus drei Strecken besteht; die Farbe setzt der Aufrufer als border-color. */
  .zlegende i.dcs{background:none;height:8px;width:13px;border-radius:0;position:relative;
                  border-color:inherit}
  .zlegende i.dcs::before{content:"";position:absolute;left:0;top:0;width:6px;height:0;
                  border-top:2px solid;border-color:inherit}
  .zlegende i.dcs::after{content:"";position:absolute;left:5px;top:0;width:8px;height:8px;
                  border-left:2px solid;border-bottom:2px solid;border-color:inherit}
  /* Winkel Seitenanschluss (T10): einfaches L; Farbe als border-color vom Aufrufer. */
  .zlegende i.sas{background:none;height:9px;width:10px;border-radius:0;
                  border-left:2px solid;border-bottom:2px solid}
  /* Ausgleichspunkt (#97): gefuelltes Dreieck mit der Spitze nach OBEN — dieselbe Form wie die
     Marke im Blatt. Gebaut aus Raendern, weil ein Dreieck kein Rechteck ist; die Farbe setzt der
     Aufrufer als border-bottom-color. */
  .zlegende i.agp{background:none;height:0;width:0;border-radius:0;
                  border-left:5px solid transparent;border-right:5px solid transparent;
                  border-bottom:8px solid}
  /* Bodenblech-Aussparung (#138): LEERER, gestrichelter Umriss mit Kreuz — bewusst kein
     gefuelltes Blechfeld und keine weisse Marke darin, damit sie mit dem Blechstoss weder
     farblich noch in der Form zu verwechseln ist ([D-4]). */
  .zlegende i.bas{background:none;height:9px;width:13px;border-radius:0;position:relative;
                  border:1px dashed currentColor}
  .zlegende i.bas::after{content:"";position:absolute;left:-1px;top:-1px;right:-1px;bottom:-1px;
                  background:linear-gradient(to bottom right,transparent 45%,currentColor 45%,currentColor 55%,transparent 55%),
                             linear-gradient(to top right,transparent 45%,currentColor 45%,currentColor 55%,transparent 55%)}
  /* Blech der Partnerwand ([A-32]/R03): blass stahlfarbenes Feld, gestrichelter Rand, OHNE
     Kreuz — dort liegt ein Blech, nur nicht das dieser Wand. */
  .zlegende i.bpp{height:9px;width:13px;border-radius:0;border:1px dashed currentColor;
                  background:rgba(91,102,115,.35)}
  /* Fugenmarke am Wandende ([D-11]): gestrichelter Strich in der Kennfarbe, wie im Blatt. */
  .zlegende i.wef{background:none;height:0;width:14px;border-radius:0;border-top:2px dashed currentColor}
  /* Angedeutete Spannachse der Partnerwand ([A-33]): senkrechter, gestrichelter, blasser Strich. */
  .zlegende i.ach{width:0;height:11px;border-radius:0;background:none;
                  border-left:2px dashed currentColor;opacity:.6;margin:0 5px}
  .zmangel.geteilt .chip{background:#4a6a8a}
  .ztitleblock{grid-column:1 / span 2;grid-row:2;display:grid;
               grid-template-columns:2.2fr 1.2fr 1.1fr;border:1.5px solid #13202e;
               border-radius:3px;overflow:hidden;font-size:11px}
  .ztitleblock .col{border-right:1px solid #cfd5db}
  .ztitleblock .col:last-child{border-right:none}
  .ztb-row{display:grid;grid-template-columns:96px 1fr;border-bottom:1px solid #e3e7ec}
  .ztb-row:last-child{border-bottom:none}
  .ztb-row .k{background:#f4f6f8;color:#6b7682;font-size:9.5px;text-transform:uppercase;
              letter-spacing:.3px;padding:4px 7px;border-right:1px solid #e3e7ec;display:flex;align-items:center}
  .ztb-row .v{padding:4px 7px;font-weight:600;display:flex;align-items:center}
`;

/**
 * Druck-CSS des Blattes (eine Seite) — `@page` aus dem TATSAECHLICHEN Blatt der Wand
 * (`blattHtml().blatt`), damit der Druck echt 1:20 bleibt ([D-2]). Nur A3 traegt den
 * Formatnamen (den der Druckdialog kennt); jedes andere Blatt — A2 … A0, verlaengert —
 * steht mit seinen Papiermassen in mm da.
 *
 * Die Blattgeometrie selbst steht am Blatt; hier wird sie NICHT noch einmal gesetzt (#61) —
 * uebrig bleiben Seitenformat, Rand und die reine Druckkosmetik.
 * @param {any} [blatt] Blatt aus `blattFuer()`/`blattHtml().blatt`; fehlend/unbekannt -> A3
 */
export function druckCss(blatt) {
  const b = (blatt && typeof blatt === "object" && blatt.papier_mm) ? blatt : BLATT.a3;
  const p = b.papier_mm;
  const seite = (p.w === 420 && p.h === 297) ? "A3 landscape" : `${p.w}mm ${p.h}mm`;
  return `@page{size:${seite};margin:${b.rand_mm}mm}`
    + `@media print{html,body{background:#fff;margin:0;padding:0}`
    + `.zsheet{outline:none;box-shadow:none}`
    + `.zwm span{color:rgba(201,70,28,.22)}}`;
}

/**
 * Vollstaendiges, selbsttragendes Zeichnungsblatt als HTML-Dokument (druckbar,
 * „Als PDF speichern" liefert das Blatt in seiner Papiergroesse). Kein Fremd-Lib, kein jsPDF.
 */
export function zeichnungDokument(w, eingaben = {}, opts = {}) {
  const b = blattHtml(w, eingaben, opts);
  const titel = "SEMBLA Wandmontageplan — " + (w.name || "Wandelement");
  return `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>${_esc(titel)}</title>`
    + `<style>body{margin:0;padding:8mm;background:#eceef1}${ZEICHNUNG_CSS}${druckCss(b.blatt)}</style>`
    + `</head><body>${b.html}</body></html>`;
}

/**
 * Die Zeichnung als eigenstaendige SVG-Datei (masstabsgetreu, mm-Masse im
 * Wurzelelement). Enthaelt zusaetzlich die Kopfzeile mit Wand, Massen und Masstab,
 * damit die Datei fuer sich lesbar ist ([D-2]).
 */
export function zeichnungSvgDatei(w, eingaben = {}, opts = {}) {
  const o = normOptionen(opts);
  const z = zeichnungSvg(w, o);
  const kopf = 6;                                     // Papier-mm fuer die Kopfzeile
  const vbW = z.breite_mm, vbH = z.hoehe_mm + kopf;
  const titel = zeichnungTitel(w, z.masstab, o.planinhalt);
  const p = (eingaben && eingaben.projekt) || {};
  // Dieselbe Reduktion wie im Schriftfeld (#61): Projekt, Plan-Nr. und Index — kein
  // erklaerender Statik-Satz. Fehlt eine Angabe, entfaellt sie ganz statt als Platzhalter.
  const sub = [p.name, p.plan_nr ? "Plan " + p.plan_nr : "", p.index ? "Index " + p.index : ""]
    .filter(Boolean).join(" · ");
  return `<?xml version="1.0" encoding="UTF-8"?>\n`
    + `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${_n(vbW)} ${_n(vbH)}" `
    + `width="${_n(vbW)}mm" height="${_n(vbH)}mm">\n`
    + `<title>${_esc(titel)}</title>\n`
    + `<rect x="0" y="0" width="${_n(vbW)}" height="${_n(vbH)}" fill="#ffffff"/>\n`
    + `<text x="3" y="4" font-size="2.8" font-family="sans-serif" fill="${FARBE.kontur}">${_esc(titel)}</text>\n`
    + `<text x="3" y="${_n(vbH - 1.4)}" font-size="2" font-family="sans-serif" fill="${FARBE.mass}">${_esc(sub)}</text>\n`
    + `<g transform="translate(0 ${kopf})">${z.inner}</g>\n`
    + `</svg>\n`;
}
