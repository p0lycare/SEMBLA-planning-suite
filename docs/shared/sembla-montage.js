// @ts-check
/**
 * SEMBLA Montage — ereignis-/baugruppenbasierte Ableitung der Montageanleitung.
 *
 * Gliedert den Wandaufbau nicht mehr lagenweise, sondern nach den tatsaechlichen
 * Montageereignissen (erste Gewindestange, Kopplung/neue Stange, oberer Abschluss)
 * und den dazugehoerigen, durchgehend nummerierten Steinreihen.
 *
 * Voran steht der steinfreie **Schnitt 0** ([A-9]): nur Bodenblech/Grundplatte und
 * die ersten Gewindestangen. Er ist rein additiv — die Fussereignisse bleiben
 * zusaetzlich in ihrem regulaeren Abschnitt, es wird nichts verschoben. Alle
 * Baugruppenbilder nutzen denselben globalen Massstab (`abschnitt.z_top_mm`), damit
 * die Darstellung mit fortschreitendem Montagestand nicht waechst oder schrumpft.
 *
 * Quelle ist AUSSCHLIESSLICH das Wandelement (Single Source of Truth):
 *   * `tension_columns[].segments[]` — je Strang die realen Segmente mit
 *     `z0_mm/z1_mm`, `gewindestangen`, `anker_unten`, `anker_oben`,
 *   * `courses[].stones` + `steps` — Steinreihen und Wandkontur.
 * Es wird NIE aus einer globalen/pauschalen Stangenhoehe oder aus einem
 * Repraesentanten-Strang hochgerechnet: Straenge duerfen unterschiedlich viele
 * Stangen und unterschiedliche Endhoehen haben (gestaffelte Waende).
 *
 * Kopplungshoehen innerhalb eines Segments liegen bei `z0_mm + j·rod_mm`
 * (Vollstangen zuerst, Reststange oben) — genau die Arithmetik, aus der der Core
 * `letzte_stange_mm = h − (stueck−1)·rod_mm` bildet. Der Core wird dafuer nicht
 * geaendert; hier wird nur gelesen.
 *
 * Eigene Datei (shared/-Regel a+b): genutzt von Modul 5 (Vorschau/Druck) UND vom
 * zentralen Export (`sembla-export.js`), mit eigenen Tests
 * (`tests/module/test-montage.mjs`). Rein/DOM-frei: die Funktionen liefern Daten
 * bzw. SVG-/HTML-Zeichenketten, greifen aber nie auf `document`/`window` zu.
 *
 * Einheiten: mm (intern), Ausgabe in cm/m (Labels).
 */

import { semblaBomItems, semblaBomMenge, seitenanschlussWinkel, stangenTypen, STANGEN_TYP_KURZ } from "./sembla-bom.js";
// T10: die EINE Ableitung der Winkel Seitenanschluss — hier weitergereicht, damit Modul 1/7 und
// das Planlayout sie zusammen mit dem Symbol aus derselben Datei beziehen.
export { seitenanschlussWinkel };
// #136 Die Lagenkanten sind KANONISCH und werden hier nur GELESEN: `wandLagenKanten()` liefert
// je Lage `unterkante_mm`/`oberkante_mm`/`hoehe_mm` aus `courses[]` des Rechenkerns (mit dessen
// eigenem Rueckfall fuer Altbestand). Eine Lagenhoehe darf in diesem Modul deshalb NIE mehr aus
// `Lagenindex x course_mm` entstehen — sonst zeichnete die obere Ausgleichslage als 200-mm-Lage.
import { wandLagenKanten, wirksameZwischenpunkte } from "./sembla-core.js";
// Kennfarbe der Oeffnungen — EINE Quelle fuer alle Module (Felix 07.12.2026).
import { OEFFNUNG_FARBE } from "./sembla-oeffnung.js";

const COURSE_FALLBACK = 200;
const GRID_FALLBACK = 125;
const ROD_FALLBACK = 1100;

/** Sichtbarer Stangenueberstand ueber die letzte dargestellte Steinreihe (mm). */
export const UEBERSTAND_MM = 80;

/**
 * Farbschluessel der Stangenstuecke ([D-4]) — EINE Quelle fuer alle Ausgaben, die den
 * Zuschnitt zeigen: Modul 1 (Wandansicht), Modul 5 (Baugruppenbilder) und Modul 7
 * (technische Zeichnung samt Zeichnungs-PDF). Er liegt hier, weil dieselbe Datei schon die
 * Stueckableitung (`stangenEnden`/`stueckArt`) haelt — ein zweiter Farbschluessel waere Drift.
 *
 * `standard` ist die Farbe der LAENGSTEN Standardlaenge (Rang 0 der Palette, s.
 * `STANGEN_PALETTE`); jede weitere Standardlaenge hat ihre eigene Farbe ([D-4]).
 * `sonder` (Orange) bleibt allein dem Sonderzuschnitt vorbehalten. `rest` ist seit dem
 * 2026-10-07 PINK statt Violett: das fruehere `#7a3fd6` lag mit ΔE ≈ 10 unmittelbar neben dem
 * Verzahnungs-Violett `#8b5cf6` (`FARBE.verzahnung`, gestrichelte senkrechte Grenzen) und war
 * davon im Blatt nicht zu unterscheiden.
 */
export const STUECK_FARBE = { standard: "#1f6feb", sonder: "#e8702a", rest: "#e64980" };

/** Klartext der Stueckarten — identisch in Wandansicht, Baugruppenbild und Zeichnungslegende. */
// T10 (Felix Bauroth 13.12.2026): das Reststueck heisst wie im Leitfaden „Spannstück“.
export const STUECK_LABEL = { standard: "Standardlänge", sonder: "Sonderzuschnitt", rest: "Spannstück" };

/**
 * Geordnete Palette der STANDARDLAENGEN ([D-4]): Rang 0 = laengste Standardlaenge (Blau),
 * Rang 1 = zweitlaengste (Gruen). Reicht sie nicht, erzeugt `stangenFarbe()` weitere Farben
 * deterministisch. Hier stehen bewusst KEINE Laengen — welche Laenge welchen Rang hat, folgt
 * allein aus dem Katalog (`stangenFarbFolge`).
 */
export const STANGEN_PALETTE = Object.freeze(["#1f6feb", "#3a9d23"]);

/**
 * Kennfarben, die NICHT in dieser Datei definiert sind, aber im selben Blatt neben den
 * Stangen stehen (`FARBE`/`BRANDKLASSE` in `sembla-zeichnung.js`, Steinfarben). Sie gehen
 * nur in die Abstandspruefung der erzeugten Stangenfarben ein; dass die Liste vollstaendig
 * ist, sichert der Test gegen `FARBE` (Drift faellt dort auf).
 */
const _FREMDE_KENNFARBEN = [
  "#8b5cf6", "#c9461c", OEFFNUNG_FARBE, "#0a7f8c", "#0b7285", "#5b6673", "#3a4350", "#13202e", "#46505e",
  "#e3e6ea", "#cbd0d6", "#9aa1a9", "#7c838c", "#8f96a0", "#cfd3d8", "#bcc2c9", "#7d848c",
  "#e9ebee", "#c3c8cf", "#8a93a0", "#6b7682", "#ffffff",
];

/** Alle belegten Kennfarben, gegen die eine erzeugte Stangenfarbe geprueft wird. */
export function belegteKennfarben() {
  return [STUECK_FARBE.sonder, STUECK_FARBE.rest, BLECHSTOSS.farbe, AUSSPARUNG.farbe,
    BLECH_SONDER.farbe,
    AUSGLEICHSPUNKT.farbe, SPANN_FARBE.platte, SPANN_FARBE.mutter, SPANN_FARBE.schraube,
    SPANN_FARBE.kupplung, ZWISCHENPUNKT.farbe,
    DECKENANSCHLUSS.farbe, SEITENANSCHLUSS.farbe, ..._FREMDE_KENNFARBEN];
}

/** Mindestabstand (CIE76, ΔE) einer erzeugten Stangenfarbe zu allen belegten Farben. */
export const STANGEN_ABSTAND_MIN = 30;

function _lab(hex) {
  let h = String(hex).replace("#", "");
  if (h.length === 3) h = [...h].map((c) => c + c).join("");
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(h.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const f = (t) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  const fx = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const fy = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const fz = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

/** Farbabstand ΔE (CIE76) zweier Hex-Farben. */
export function farbAbstand(a, b) {
  const A = _lab(a), B = _lab(b);
  return Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]);
}

function _hsl(h, s, l) {
  const a = s * Math.min(l, 1 - l);
  const f = (n) => {
    const k = (n + h / 30) % 12;
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return "#" + [f(0), f(8), f(4)].map((x) => Math.round(x * 255).toString(16).padStart(2, "0")).join("");
}

/**
 * Zustand des Farberzeugers. Die Folge ist rein deterministisch und wird deshalb fortlaufend
 * zwischengespeichert — MIT Zaehler und Schwelle, damit dasselbe Rang-Ergebnis entsteht,
 * gleich in welcher Reihenfolge die Raenge abgefragt werden.
 * @type {{farben:string[], k:number, schwelle:number, ohne:number}|null}
 */
let _gen = null;

/**
 * Farbe des Rangs `rang` (0 = laengste Standardlaenge). Jenseits von `STANGEN_PALETTE` wird
 * deterministisch weitergezaehlt: Farbton im goldenen Winkel (137,5°) rotiert, drei
 * Helligkeitsstufen im Wechsel, und angenommen wird nur ein Kandidat mit mindestens
 * `STANGEN_ABSTAND_MIN` zu allen belegten Kennfarben UND allen frueheren Stangenfarben.
 * Findet sich lange keiner mehr, sinkt die Schwelle stufenweise — so endet die Folge immer,
 * und sie haengt an nichts als an ihrem Rang (keine Wand, kein Zufall).
 * @param {number} rang
 */
export function stangenFarbe(rang) {
  const n = Number.isInteger(rang) && rang >= 0 ? rang : 0;
  if (!_gen) _gen = { farben: STANGEN_PALETTE.slice(), k: 0, schwelle: STANGEN_ABSTAND_MIN, ohne: 0 };
  const g = _gen;
  if (n < g.farben.length) return g.farben[n];
  const belegt = [...belegteKennfarben(), ...g.farben];
  while (g.farben.length <= n) {
    const c = _hsl((g.k * 137.508) % 360, 0.75, [0.4, 0.3, 0.5][Math.floor(g.k / 40) % 3]);
    g.k++;
    if (Math.min(...belegt.map((x) => farbAbstand(c, x))) >= g.schwelle) {
      g.farben.push(c); belegt.push(c); g.ohne = 0;
    } else if (++g.ohne >= 120) { g.schwelle = Math.max(0, g.schwelle - 5); g.ohne = 0; }
  }
  return g.farben[n];
}

/** Laengenschluessel (0,1 mm) — Kommastellen aus Fliesskomma duerfen keine Farbe wechseln. */
const _lk = (x) => Math.round(+x * 10) / 10;
const _laengen = (arr) => [...new Set((Array.isArray(arr) ? arr : [])
  .map(Number).filter((x) => Number.isFinite(x) && x > 0).map(_lk))].sort((a, b) => b - a);

/** Alle gezeichneten Stangenstuecke der Wand (alle Straenge, alle Segmente). */
export function wandStangenStuecke(w) {
  const out = [];
  for (const col of ((w && w.tension_columns) || []))
    for (const sg of _segmente(w, col)) out.push(...stangenStuecke(w, sg));
  return out;
}

/**
 * Rangfolge der Standardlaengen fuer die Farbe ([D-4]) — absteigend, laengste zuerst.
 *
 * Maßgebend sind die STANDARDLAENGEN DES KATALOGS (`katalogLaengen`, aus
 * `stangenKatalogLaengen()` in `sembla-katalog.js`), NICHT die Stuecke der einzelnen Wand:
 * sonst bekaeme dieselbe Laenge je Wand eine andere Farbe. Kommt eine Laenge in den Katalog,
 * waechst die Folge von selbst mit.
 *
 * Fehlt die Katalogliste (Alt-Bundle, Aufruf ohne Katalog), gilt die im Wandelement
 * gefuehrte Auswahl `prestress.rod_lengths_mm`. Laengen der Wand, die in der Basis nicht
 * vorkommen (Auswahl oder reale Standardstuecke), werden HINTEN angehaengt — sie verschieben
 * die Katalograenge also nie. Es wird keine Laenge erfunden.
 * @param {any} w Wandelement @param {number[]} [katalogLaengen]
 * @returns {number[]}
 */
export function stangenFarbFolge(w, katalogLaengen) {
  const kat = _laengen(katalogLaengen);
  const wand = _laengen(w && w.prestress && w.prestress.rod_lengths_mm);
  const basis = kat.length ? kat : wand;
  const stuecke = wandStangenStuecke(w).filter((p) => p.art === "standard").map((p) => p.len_mm);
  const extra = _laengen([...wand, ...stuecke]).filter((x) => !basis.includes(x));
  return [...basis, ...extra];
}

/**
 * Farbe eines Stangenstuecks ([D-4]). `sonder` und `rest` haben je eine feste Farbe; eine
 * Standardlaenge die Farbe ihres Rangs in `folge` (`stangenFarbFolge`). Unbekannte Art,
 * fehlende Laenge oder fehlende Folge gelten als Rang 0 — der bisherige Standard, nie eine
 * erfundene Farbe.
 * @param {string} art @param {number} [lenMm] @param {number[]} [folge]
 */
export function stueckFarbe(art, lenMm, folge) {
  if (art === "sonder") return STUECK_FARBE.sonder;
  if (art === "rest") return STUECK_FARBE.rest;
  const i = (Array.isArray(folge) && lenMm != null) ? folge.indexOf(_lk(lenMm)) : -1;
  return stangenFarbe(i >= 0 ? i : 0);
}

/** Laenge fuer die Legende: ganze mm ohne, sonst mit Dezimalkomma. */
const _mmText = (x) => String(_lk(x)).replace(".", ",") + " mm";

/**
 * Legendeneintraege der Stangen ([D-4]) — NUR was in `stuecke` wirklich vorkommt: jede
 * Standardlaenge mit ihrer Laenge (in Rangfolge), dann der Sonderzuschnitt, dann das
 * Reststueck mit seiner Laenge. Kein Eintrag fuer eine nicht gezeichnete Laenge.
 * @param {Array<{art:string,len_mm:number}>} stuecke @param {number[]} folge
 * @returns {Array<{art:string,len_mm:number|null,farbe:string,label:string}>}
 */
export function stangenLegende(stuecke, folge) {
  const st = Array.isArray(stuecke) ? stuecke : [];
  const std = _laengen(st.filter((p) => p.art !== "sonder" && p.art !== "rest").map((p) => p.len_mm));
  const rang = (x) => { const i = (folge || []).indexOf(x); return i >= 0 ? i : Infinity; };
  std.sort((a, b) => rang(a) - rang(b) || b - a);
  // T10: je Eintrag die Typen der Baugruppen, in denen die Laenge vorkommt („Unten, Mitte“) —
  // nur wenn die Stuecke ihren Typ tragen (sonst bleibt der Wortlaut wie bisher).
  const TYP_KURZ = STANGEN_TYP_KURZ; // Runde 3: „Unten, Mitte, Oben“ (alle groß)
  const typen = (f) => {
    const t = [...new Set(st.filter(f).map((p) => p.typ).filter((x) => TYP_KURZ[x]))]
      .sort((a, b) => Object.keys(TYP_KURZ).indexOf(a) - Object.keys(TYP_KURZ).indexOf(b));
    return t.length ? ` (${t.map((x) => TYP_KURZ[x]).join(", ")})` : "";
  };
  const out = std.map((x) => ({ art: "standard", len_mm: x, farbe: stueckFarbe("standard", x, folge),
    label: `Gewindestange ${_mmText(x)}` + typen((p) => p.art !== "sonder" && p.art !== "rest" && _lk(p.len_mm) === x) }));
  if (st.some((p) => p.art === "sonder"))
    out.push({ art: "sonder", len_mm: null, farbe: STUECK_FARBE.sonder,
      label: STUECK_LABEL.sonder + typen((p) => p.art === "sonder") });
  for (const x of _laengen(st.filter((p) => p.art === "rest").map((p) => p.len_mm)))
    out.push({ art: "rest", len_mm: x, farbe: STUECK_FARBE.rest, label: `${STUECK_LABEL.rest} (${_mmText(x)})` });
  return out;
}

/**
 * Darstellungsschluessel der BLECHSTOSSMARKE ([D-4], [A-11]/#91) — Kennfarbe und Klartext
 * der Marke, die zwei Bodenblechteile voneinander trennt.
 *
 * Er liegt hier neben `STUECK_FARBE`/`SPANN_FARBE`, weil dieselbe Datei schon die
 * Blechzerlegung liest (`bodenblechTeile`/`bodenblechStoesse`) und die Marke zeichnet
 * (`bodenblechSvg`): Blatt und Legende muessen dieselbe Farbe zeigen, und ein Hex-Wert
 * unmittelbar in der Zeichenzeile waere genau die Drift, die [D-4] ausschliesst.
 *
 * WEISS, weil die Marke IM stahlfarbenen Blechstreifen liegt (#91): die frueher benutzte
 * Konturfarbe las sich dort wie ein eigenes Bauteil unter dem Blech.
 */
export const BLECHSTOSS = { farbe: "#fff", label: "Blechstoß" };

/**
 * Darstellungsschluessel der BODENBLECH-AUSSPARUNG ([D-4], [A-28]/[A-29]/#138) — Kennfarbe und
 * Klartext der Marke, die einen manuell ausgesparten Bereich OHNE Bodenblech ausweist.
 *
 * Er liegt hier neben `BLECHSTOSS`, weil dieselbe Datei die Fusszone zeichnet (`bodenblechSvg`)
 * und die Marke in Modul 1, Modul 5 und Modul 7 gleich aussehen muss; ein modul-eigener
 * Schluessel oder ein Hex-Wert in der Zeichenzeile waere genau die Drift, die [D-4] ausschliesst.
 *
 * Die Farbe ist ausdruecklich NICHT die des Blechstosses (`BLECHSTOSS.farbe`, weiss) und auch
 * keine der Zuschnitt-, Anschluss- oder Bauteilfarben: Aussparung und Blechstoss sind ZWEI
 * verschiedene Aussagen — dort endet gar kein Blech, hier stossen zwei Bleche aneinander —, und
 * sie duerfen weder dieselbe Farbe noch dasselbe Symbol tragen. Der Stoss ist eine schmale
 * senkrechte Linie IM Streifen, die Aussparung ein UMRISS ueber die ganze Luecke mit Kreuz
 * darin; die Unterscheidung traegt damit auch im Schwarz-Weiss-Ausdruck.
 */
export const AUSSPARUNG = { farbe: "#8a6a00", label: "Aussparung Spannblech unten" };

/**
 * Darstellungsschluessel des BODENBLECH-SONDERZUSCHNITTS ([D-4], [A-10], Felix Bauroth
 * 08.12.2026): ROT gefuellt mit rotem Rand — im Wandmodul (Modul 1), in Modul 5 und auf den
 * Plaenen (Modul 7, Zeichnungs-PDF), alle ueber `bodenblechSvg()`. Rot heisst hier „pruefen":
 * der Bereich geht mit den zulaessigen Standardlaengen nicht exakt auf (Pruefhinweis
 * `a10_bodenblech_sonder`). Der Sonderzuschnitt der GEWINDESTANGEN bleibt orange
 * (`STUECK_FARBE.sonder`). Ohne Farbe kennzeichnet ihn die Bodenblech-Masskette (Modul 7) mit
 * ◆ und Fertigmass — dasselbe Symbol wie in der Stueckliste.
 */
export const BLECH_SONDER = { farbe: "#e60000", label: "Spannblech unten Sonderzuschnitt – prüfen" };

/**
 * Darstellungsschluessel des PARTNERBLECHS ([D-4], [A-32], Miro R03) — Kennfarbe und Klartext
 * der Marke unter einem Verzahnungsbereich am Wandende, unter dem das eigene Bodenblech
 * entfaellt, weil dort das Bodenblech der PARTNERWAND durchlaeuft.
 *
 * Bewusst NICHT das Aussparungssymbol: unter dem Feld liegt sehr wohl ein Blech — nur gehoert es
 * nicht zu dieser Wand (keine Stuecklistenposition hier). Eine Spannachse im Feld steht darauf.
 * Gezeichnet wird ein blass stahlfarbenes Feld mit gestricheltem Umriss OHNE Kreuz; die
 * Unterscheidung zur Aussparung (Kreuz) und zum eigenen Blech (voll, durchgezogen) traegt damit
 * auch im Schwarz-Weiss-Ausdruck.
 */
export const PARTNERBLECH = { farbe: "#4a6a8a", label: "Spannblech unten der Partnerwand (Verzahnung)" };

/**
 * Darstellungsschluessel der ANGEDEUTETEN SPANNACHSE ([D-4], [A-33], Fachentscheid Felix Bauroth
 * 04.11.2026). An einem geteilten Spannpunkt einer Verzahnung fuehrt die blechstellende Wand die
 * Achse; die Partnerwand zeigt sie nur ANGEDEUTET — gestrichelt und blass, ohne Anker, ohne
 * Stuecke, ohne Stuecklisteneintrag und ohne Einbauteil-ID. Gestrichelt ist sie auch im
 * Schwarz-Weiss-Ausdruck von der echten (durchgezogenen, farbigen) Stange zu unterscheiden.
 * Modul 1, 5 und 7 zeichnen sie mit demselben Baustein `angedeuteteAchseSvg`.
 */
export const ANGEDEUTETE_ACHSE = { farbe: "#4a6a8a", deckkraft: 0.6,
  label: "Spannachse der Partnerwand (geteilter Spannpunkt, angedeutet)" };

/** Bezeichnung einer Wand im Hinweis: der feste Wandname ([L-14]) steht fuer sich. */
export function wandBezeichnung(name) {
  const n = String(name || "").trim();
  if (!n) return "Wand ohne Namen";
  return /^Wand[_\s-]/.test(n) ? n : `Wand „${n}“`;
}

/**
 * [A-33] Hinweistext je geteiltem Spannpunkt — EIN Wortlaut fuer Modul 1, Modul 7 und alle
 * Ausgaben. `p` ist ein Eintrag aus `geteilte_spannpunkte`.
 */
export function spannpunktHinweis(p) {
  const achse = `Spannachse Raster ${p.k}`;
  if (p.unverortet)
    return `Geteilter Spannpunkt (Partnerwand nicht verortet) an ${achse} — die Achse wird `
      + "vorläufig in dieser Wand geführt; die Zuordnung zur blechstellenden Wand folgt erst mit "
      + "der verorteten Partnerwand im Geschossplan. [A-33]";
  const mit = `Geteilter Spannpunkt mit ${wandBezeichnung(p.partner_name)} (${achse})`;
  if (p.fuehrt === "selbst")
    return `${mit}: diese Wand stellt dort das Spannblech unten und führt die Spannachse in Stückliste `
      + "und Einbauteilen (Sechskantschraube von unten und Kopplungsmutter von oben vor dem "
      + "Platzieren vorbereiten)"
      + (p.uebernommen ? " — die Achse stammt aus der Partnerwand und ist hier übernommen" : "")
      + (p.doppelt ? " — die Achse der Partnerwand an derselben Stelle ist dort nur angedeutet" : "")
      + ". [A-33]";
  if (p.fuehrt === "partner")
    return `${mit}: geführt von der Partnerwand, die dort das Spannblech unten stellt — hier nur `
      + "angedeutet, ohne Stücklisteneintrag. [A-33]";
  return `${mit}: Zuordnung offen — die Spannbleche unten überlagern sich an der Verzahnung ([A-32]), `
    + "die Achse bleibt in jeder Wand, die sie rechnet; manuell prüfen. [A-33]";
}

/** [A-33] Die angedeuteten Achsen eines Wandelements (lesende Sicht, nie gespeichert). */
export function angedeuteteAchsen(w) {
  return Array.isArray(w && w.angedeutete_achsen) ? w.angedeutete_achsen : [];
}

/**
 * [A-33] Eine angedeutete Spannachse als gestrichelte, blasse Linie — EIN Baustein fuer Modul 1,
 * 5 und 7. `x`, `y0`, `y1` und `sw` sind Bildeinheiten des Aufrufers; das Strichmuster haengt an
 * der Strichstaerke und ist damit in jedem Massstab gleich proportioniert.
 * @param {number} x @param {number} y0 @param {number} y1 @param {number} sw Strichstaerke
 * @param {{k?:number, n?:(v:number)=>any}} [o]
 */
export function angedeuteteAchseSvg(x, y0, y1, sw, o = {}) {
  const n = o.n || ((v) => v);
  return `<line class="achse-angedeutet"${o.k != null ? ` data-k="${o.k}"` : ""} `
    + `x1="${n(x)}" y1="${n(y0)}" x2="${n(x)}" y2="${n(y1)}" stroke="${ANGEDEUTETE_ACHSE.farbe}" `
    + `stroke-width="${n(sw)}" stroke-opacity="${ANGEDEUTETE_ACHSE.deckkraft}" `
    + `stroke-dasharray="${n(sw * 4)} ${n(sw * 3)}" stroke-linecap="butt" fill="none"/>`;
}

/**
 * Darstellungsschluessel des AUSGLEICHSPUNKTS ([D-4], [A-20]…[A-24]/#96/#97) — Kennfarbe und
 * Klartext der Marke, die ein Ausgleichsblech UNTER dem Bodenblech ausweist.
 *
 * Er liegt hier neben `BLECHSTOSS`/`ZWISCHENPUNKT`/`DECKENANSCHLUSS`, weil dieselbe Datei schon
 * die Fusszone zeichnet (`bodenblechSvg`) und dieselbe Marke in der Wandansicht (Modul 1) und im
 * Zeichnungsblatt (Modul 7) gleich aussehen muss; ein modul-eigener Schluessel oder ein Hex-Wert
 * unmittelbar in der Zeichenzeile waere genau die Drift, die [D-4] ausschliesst.
 *
 * Die Farbe ist bewusst KEINE der Zuschnittfarben (`STUECK_FARBE` — insbesondere nicht das
 * Reststueck, bis 2026-10-07 Violett `#7a3fd6`, seither Pink), keine der Anschlussfarben
 * (`SPANN_FARBE`), nicht die des
 * Einlegeblechs (`ZWISCHENPUNKT`), nicht die des Deckenanschlusses (`DECKENANSCHLUSS`) und nicht
 * die des Blechs selbst (`FARBE.stahl`/`stahl_rand`): das Ausgleichsblech ist ein eigenes Bauteil
 * und darf mit keinem davon verwechselbar sein. Bis #97 war das Violett `#8a5cf6` nur die Farbe
 * der EDITORGRIFFE in Modul 1 und lag dem Reststueck damit zu nahe; die Griffe nehmen ihre Farbe
 * seither aus diesem Schluessel.
 */
export const AUSGLEICHSPUNKT = { farbe: "#b5179e", label: "Ausgleichsblech (Ausgleichspunkt)" };

/**
 * Darstellungsschluessel der Spannkomponenten ([D-4], #110/#106) — Kennfarben und Symbolmasse
 * der Schrauben, Muttern, Kopplungsmuttern und Spannplatten.
 *
 * Er liegt hier, weil dieselbe Datei schon den Zuschnittschluessel (`STUECK_FARBE`), den
 * Zwischenpunkt (`ZWISCHENPUNKT`) und das Bodenblech (`bodenblechSvg`) fuehrt: die
 * Zeichengeometrie desselben Bauteils muss in Wandansicht (Modul 1) und technischer Zeichnung
 * (Modul 7) gleich aussehen, ein modul-eigener Schluessel waere genau die Drift, die [D-4]
 * ausschliesst.
 *
 * Seit dem 2026-10-07 tragen SCHRAUBE und KOPPLUNGSMUTTER eigene Farben (vorher beide die
 * Mutterfarbe). `kupplung` ist ein kraeftiges Pink/Fuchsia, damit sich der Stoss klar von den
 * Gewindestangen abhebt — bewusst NICHT das Reststueck-Pink (`STUECK_FARBE.rest`, ΔE ≈ 73) und
 * NICHT das Magenta des Ausgleichspunkts (`AUSGLEICHSPUNKT.farbe`, ΔE ≈ 43); der Pinkraum
 * zwischen beiden ist eng, der Wert ist der mit dem groessten Abstand zu allen belegten Farben.
 * `schraube` ist ein dunkles Braun (ΔE ≥ 34 zu allen belegten Farben). `platte`/`mutter`
 * (Spannplatte, Spannmutter, Mutter des Einlegeblechs) bleiben unveraendert.
 */
export const SPANN_FARBE = { platte: "#14559c", mutter: "#0b3a73", schraube: "#5c3d1e", kupplung: "#ff00ff" };

/**
 * Symbolmasse der Spannkomponenten in PAPIER-MM — FEST, unabhaengig von Wandgroesse,
 * Blattmasstab und Zoom (#106).
 *
 * WARUM NICHT MEHR "Vielfache der Lagenhoehe" (#110): die Lagenhoehe in Zeichenkoordinaten
 * haengt in BEIDEN Ausgaben an der Wandgroesse. Modul 1 rechnet `sc = (1000-2*pad)/L`, der
 * Maszstab folgt also allein der WANDLAENGE; Modul 7 waehlte (bis 07.12.2026; seither fest 1:20, [D-2])
 * den Blattmasstab nach Wandlaenge und -hoehe. Eine 2-m-Wand bekam damit rund vierfach
 * groessere Muttern als eine 8-m-Wand — dasselbe Bauteil in derselben Ansicht in
 * verschiedenen Groessen. #110 wollte Zoom-Unabhaengigkeit erreichen und hat dafuer
 * Wandgroessen-ABHAENGIGKEIT eingebaut.
 *
 * Fest in Papier-mm ist deshalb der Massstab dieser Symbole. Das ist KEINE neue Konvention,
 * sondern genau die, mit der beide Module ihre Strichstaerken und Schriftgroessen schon immer
 * fuehren (`SW = 0.22` in Modul 7, `font-size` in viewBox-Einheiten in Modul 1): ein Symbol
 * ist eine Darstellungsmarke und kein gemessenes Bauteil. Bewusst KEINE Bauteilmasse: fuer die
 * normale Mutter kommt die Einbauhoehe aus dem Katalog ([A-19]/[Z-8]) und darf nicht aus einem
 * Symbol zurueckgelesen werden.
 *
 * Masstabstreu sind allein die Masse, die der Aufrufer als REALES Bauteilmass hereingibt: seit
 * #97 BREITE und DICKE der Spannplatte sowie HOEHE und DURCHMESSER (Schluesselweite) der
 * Kopplungsmutter. Fuer alle vier bleiben `platte_b_mm`, `platte_h`, `kupplung_h` und `d` der
 * Rueckfall, wenn das Mass fehlt; erfunden wird nie eines.
 *
 * DURCHMESSER DER GEWINDESTANGE (#121): `rod_d_mm` ist — wie `platte_b_mm` — KEIN Symbolmass in
 * Papier-mm, sondern das REALE Bauteilmass in Millimetern (10 mm). Gezeichnet wird die Stange
 * damit in BEIDEN Ansichten als `rod_d_mm * sc`, also masstabsgetreu: bis #121 trug sie eine
 * feste Strichstaerke (Blatt `SW * 2.6`, Wandansicht `2.4`), die im Blatt fast so breit war wie
 * die seit #97 masstabsgetreue Kopplungsmutter am selben Stoss — die Stange verdeckte damit
 * genau das Bauteil, das an ihr abgelesen werden muss.
 *
 * `rod_d_min` ist die zugehoerige Sichtbarkeitsuntergrenze in Papier-mm, wortgleich zum Muster
 * `platte_b_mm`/`platte_b_min`: sie wird vom Aufrufer AUSSEN um das masstabsgetreue Mass gelegt
 * (`Math.max(rod_d_min * e, rod_d_mm * sc)`) und gilt damit fuer beide Zweige gleich. Der Wert
 * ist die duennste Linie, die das Blatt ohnehin fuehrt (die weisse Haarlinie am Stangenstoss,
 * `SW * 0.6`); darunter verschwaende die Stange. Er greift erst unterhalb von etwa 1:77 und
 * liegt in jedem Fall unter jedem Mutterndurchmesser — die Mutter bleibt also immer breiter als
 * die Stange, die durch sie laeuft.
 *
 * Verrechnet wird beides in den Ansichten selbst (`sembla-zeichnung.js`,
 * `docs/wandplanung.html` und seit 2026-10-07 auch `abschnittSvg` fuer Modul 5); hier stehen
 * NUR die Werte. ⚠ Nachziehpunkt [P-6]/[D-4] — die `Math.max`-Zeile steht dreimal, die
 * Gleichheit der Ansichten sichert der Test (`test-bauteilgleichheit.mjs`). Seit dem
 * AGW-Termin vom 2026-09-28 hat die weisse Haarlinie am Stangenstoss (#112) GENAU diese
 * Breite (buendig mit der Stange, kein Ueberstand); das Baugruppenbild fuehrt keine Haarlinie,
 * und die Kontur (`konturSvg`) bleibt unberuehrt.
 *
 * WARUM die Symbolmasse in DARSTELLUNGSEINHEITEN stehen und nicht in Wand-mm (offene Frage,
 * 2026-10-07): Modul 1 zeichnet mit festem Ansichtsmassstab, Modul 7 im Norm-Massstab nach
 * Wandgroesse ([D-2]). Ein Symbol, das in beiden RELATIV ZUR WAND gleich gross waere, haette
 * im Blatt je Massstab eine andere Papiergroesse — genau das schliesst [D-9] aus („auf einem
 * 1:25-Blatt genauso gross wie auf einem 1:100-Blatt"). Ohne Katalogmass sind Schraube,
 * Muttern und Einlegeblech deshalb in Wand-mm je Modul verschieden gross; Schenkel und Strich
 * des Einlegeblechs immer. Mit Katalogmass ist jedes andere Teil in allen drei Modulen gleich.
 */
export const SPANN_MM = {
  mutter_h: 1.8,       // Hoehe der normalen Mutter / Spannmutter
  kupplung_h: 4.5,     // Symbolhoehe der Kopplungsmutter, wenn das reale Mass fehlt (#97)
  d: 2.4,              // Durchmesser der Mutter; Rueckfall der Kopplungsmutter ohne SW (#97)
  kopf_h: 1.6,         // Hoehe des Schraubenkopfs, wenn kein Massstab (`sc`) vorliegt
  kopf_h_mm: 7,        // Kopfhoehe der Sechskantschraube in mm — REALES Normmass DIN 933 M10
  kopf_d: 3.4,         // Durchmesser des Schraubenkopfs ohne SW (groesser als der Schaft)
  schaft_d: 1.4,       // Durchmesser des Schraubenschafts ohne Gewindemass
  platte_h: 1.2,       // Dicke der Spannplatte
  platte_b_mm: 110,    // Breite der Spannplatte in mm, wenn das reale Mass fehlt (#97)
  platte_b_min: 3.2,   // Sichtbarkeitsuntergrenze der Plattenbreite (Symbolmass)
  rod_d_mm: 10,        // Durchmesser der Gewindestange in mm — REALES Bauteilmass (#121)
  rod_d_min: 0.13,     // Sichtbarkeitsuntergrenze der Stangenbreite (Symbolmass, #121)
  blech_b: 4.4,        // Balkenbreite des Einlegeblechs ([A-14]), wenn das Katalogmass fehlt
  blech_schenkel: 0.5, // Schenkellaenge des Einlegeblechs
  dc_schenkel: 3.6,    // Schenkellaenge je Winkel des Deckenanschlusses ([P-24])
  dc_h: 4.0,           // Hoehe des Z ueber der Wandoberkante (Winkelstoss bis Decke)
  dc_versatz: 1.6,     // Versatz des senkrechten Z-Zuges nach LINKS neben die Spannachse (#97)
  sa_schenkel: 3.0,    // T10 Winkel Seitenanschluss: Schenkel in der Lagerfuge (in die Wand)
  sa_h: 3.0,           // T10 Schenkel am angrenzenden Bauteil (von der Lagerfuge nach oben)
  sa_versatz: 0.75,    // T10 Abstand dieses Schenkels vor der Stirnseite (≈ Fuge 15 mm bei 1:20)
  ag_b: 3.2,           // Basisbreite der Ausgleichspunktmarke ([A-20]/#97)
  ag_h: 2.0,           // Hoehe der Ausgleichspunktmarke unter der Blechunterkante (#97)
  strich: 0.40,        // Strichstaerke offener Profile
  blech_strich: 0.20,  // Strichstaerke des Einlegeblechs
};

/**
 * ZEICHENKOORDINATEN JE PAPIER-MM — die eine Stelle, an der die beiden Einheitensysteme
 * aufeinandertreffen ([D-4], #106).
 *
 * `blatt`: Modul 7 rechnet unmittelbar in Papier-mm ([D-2]), der Faktor ist 1.
 * `ansicht`: Modul 1 rechnet in viewBox-Einheiten seines FESTEN Ansichtsmasstabs (#106): eine
 * Lage ist dort immer 60 Einheiten hoch. Der Faktor 5 macht daraus die Symbolgroessen
 * Mutter 9, Kopplungsmutter 22,5 und Zylinderdurchmesser 12 Einheiten — also 15 %, 37,5 %
 * und 20 % der LAGENHOEHE. Weil der Masstab der Ansicht fest ist, ist ein festes Zeichenmass
 * dort GLEICHBEDEUTEND mit einem konstanten Verhaeltnis zum Stein; die Symbole brauchen dafuer
 * keine eigene Rechnung. (Vor #106 hing der Ansichtsmasstab an der Wandlaenge — dann war
 * genau das nicht gleichbedeutend, und keine Wahl am Symbol konnte beides erfuellen.)
 *
 * `montage`: das Baugruppenbild von Modul 5 (`abschnittSvg`, viewBox 900 Einheiten breit,
 * gedruckt rund 180 mm) — 5 Einheiten je Papier-mm wie die Wandansicht. Seit 2026-10-07 zeichnet
 * es Schraube, Muttern, Spannplatte und Einlegeblech mit denselben Bausteinen wie Modul 1/7;
 * die Einheit traegt dort nur noch die Symbolmasse OHNE Katalogmass ([D-9]).
 */
export const SPANN_EINHEIT = { blatt: 1, ansicht: 5, montage: 5 };

/**
 * Vereinfachte Seitenansicht eines Zylinders (Mutter/Kopplungsmutter) mit Hoehe und
 * Durchmesser in ZEICHENKOORDINATEN — die eine Stelle, an der das Rechteck entsteht, und EIN
 * Zeichenweg fuer Wandansicht und Zeichnung ([D-4], #110/#106/#97).
 *
 * Gezeichnet wird ein kantiger, gefuellter Koerper OHNE ueberstehende Stirnkanten. Die
 * ueberstehenden Kantenlinien aus #110 sind ersatzlos entfallen: sie sollten den Zylinder
 * andeuten, lasen sich in beiden Ausgaben aber als Serifen am Bauteil und machten die Mutter
 * breiter als sie ist. Kreis und Sechseck entfallen weiterhin ausdruecklich — ein Kreis liest
 * sich nicht als Mutter, und zwei Kreise unterscheiden Mutter und Kopplungsmutter nicht.
 *
 * Die Masse kommen in Zeichenkoordinaten herein, seit die Muttern ihre Hoehe und Breite
 * wahlweise aus dem realen Bauteilmass beziehen (#97): dort ist die Hoehe `hoehe_mm * sc` und
 * laesst sich nicht mehr als Papier-mm ausdruecken, ohne durch `e` zu teilen. Der Symbolzweig
 * gibt unveraendert `symMm * e` herein (s. `_zylinderMass`).
 *
 * @param {number} x Zeichenkoordinate der Spannachse
 * @param {number} y Zeichenkoordinate der Einbauhoehe (Mitte; mit `opts.auf` die UNTERKANTE)
 * @param {number} h Hoehe @param {number} b Durchmesser
 * @param {{n?:(v:number)=>any,farbe?:string,klasse?:string,auf?:boolean}} [opts]
 *        `auf`: das Bauteil SITZT AUF `y` (Unterkante), statt darauf zentriert zu sein.
 * @returns {string} SVG-Fragment
 */
function _zylinderSvgZ(x, y, h, b, opts = {}) {
  const n = opts.n || (v => v);
  const farbe = opts.farbe || SPANN_FARBE.mutter;
  const kl = opts.klasse ? ` class="${opts.klasse}"` : "";
  const yo = opts.auf ? y - h : y - h / 2;
  return `<rect${kl} x="${n(x - b / 2)}" y="${n(yo)}" width="${n(b)}" height="${n(h)}" `
    + `fill="${farbe}"/>`;
}

/**
 * Zeichenmass EINER Achse eines Zylinders: reales Bauteilmass, wenn es zeichenbar ist — sonst
 * das benannte Symbolmass ([D-4], #97).
 *
 * Die Entscheidung ist wortgleich mit der der Kopplungsmutter (`kupplungHoehe`/
 * `kupplungDurchmesser`) und der Spannplatte (`_plattenDicke`): geprueft wird das
 * ZEICHENERGEBNIS und nicht nur die Eingabe, damit ein Bauteil nie auf 0 zusammenfaellt.
 * Ausdruecklich KEINE Untergrenze auf dem masstabsgetreuen Zweig — ein kleines Bauteil in
 * kleinem Masstab IST klein, und eine Untergrenze waere ein zweites, verstecktes Mass, das
 * dem abgemessenen Wert widerspraeche.
 *
 * Die drei aelteren Funktionen fuehren dieselbe Entscheidung weiterhin selbst: sie sind
 * exportierte Bausteine mit eigenen Aufrufern (Haarlinie, Schraubenschaft, Deckenanschluss),
 * und ihre Bit-Gleichheit soll nicht an einem Umbau haengen.
 *
 * @param {number} e Zeichenkoordinaten je Papier-mm (`SPANN_EINHEIT`)
 * @param {any} mm reales Bauteilmass in mm oder fehlend
 * @param {any} sc Zeichenkoordinaten je mm
 * @param {number} symMm Symbolmass in Papier-mm (`SPANN_MM`)
 * @returns {number} Mass in Zeichenkoordinaten
 */
function _zylinderMass(e, mm, sc, symMm) {
  const vMm = +mm, vSc = +sc;
  const real = (isFinite(vMm) && vMm > 0 && isFinite(vSc) && vSc > 0) ? vMm * vSc : 0;
  return real > 0 ? real : symMm * e;
}

/**
 * Normale Mutter / Spannmutter als kurzer Zylinder in Seitenansicht ([D-4], #110/#106/#97).
 *
 * Seit #97 sind HOEHE und DURCHMESSER masstabsgetreu, sobald der Aufrufer die realen
 * Bauteilmasse als `opts.hoehe_mm` (Einbauhoehe) und `opts.sw_mm` (Schluesselweite) samt
 * `opts.sc` hereingibt: die Mutter ist dann `hoehe_mm * sc` hoch und `sw_mm * sc` breit und
 * laesst sich im Blatt abmessen. Die Masse sind KEINE neuen Felder — sie stehen als
 * `prestress.spannmutter_h_mm`/`spannmutter_sw_mm` am Wandelement, abgeleitet beim Auslegen
 * aus dem gewaehlten Katalogprodukt; hier werden sie nur gezeichnet und nichts daraus
 * abgeleitet. Bis dahin war beides IMMER symbolisch: dieselbe Marke fuer eine M12- wie fuer
 * eine M20-Mutter.
 *
 * Der Weg ist bewusst derselbe wie bei Plattendicke und Kopplungsmutter: gleiche
 * Optionsnamen, gleiches `sc`, Rueckfall auf `SPANN_MM.mutter_h` bzw. `SPANN_MM.d` je Achse
 * getrennt, und ausdruecklich KEINE Untergrenze auf dem masstabsgetreuen Zweig (s.
 * `_zylinderMass`). OHNE die Masse ist das Ergebnis bit-gleich zum Stand davor — es wird
 * weder eine Hoehe noch eine Breite erfunden, und die Mutter entfaellt nie.
 *
 * Seit dem Folgepaket zu #97 gibt auch die Mutter des EINLEGEBLECHS (`zwischenpunktSvg`) ihre
 * realen Masse herein — `prestress.zp_mutter_h_mm`/`zp_mutter_sw_mm` am Wandelement, gefuehrt
 * ueber die Rolle „Mutter Einlegeblech" ([A-16]). Sie ist damit dieselbe Mutter wie jede andere
 * und laeuft durch DIESEN einen Baustein; ein eigener Zylinder im Zwischenpunkt waere die
 * zweite Fassung, die [D-4] ausschliesst. Der Deckenanschluss gibt weiterhin bewusst KEINE
 * Masse herein: fuer seine Winkel liegen keine bestaetigten Abmessungen vor, er bleibt also
 * symbolisch — und er zeichnet ohnehin keine Mutter.
 *
 * @param {number} x @param {number} y Einbauhoehe (Mitte; mit `opts.auf` die Unterkante)
 * @param {number} e Zeichenkoordinaten je Papier-mm (`SPANN_EINHEIT`)
 * @param {{n?:(v:number)=>any,farbe?:string,klasse?:string,auf?:boolean,
 *          hoehe_mm?:number,sw_mm?:number,sc?:number}} [opts]
 *        `hoehe_mm`/`sc`: reale Einbauhoehe in mm und Zeichenkoordinaten je mm (#97).
 *        `sw_mm`: reale Schluesselweite in mm (#97) — masstabsgetreu statt Symbolmass.
 * @returns {string} SVG-Fragment
 */
export function mutterSvg(x, y, e, opts = {}) {
  return _zylinderSvgZ(x, y,
    _zylinderMass(e, opts.hoehe_mm, opts.sc, SPANN_MM.mutter_h),
    _zylinderMass(e, opts.sw_mm, opts.sc, SPANN_MM.d), opts);
}

/**
 * Kopplungsmutter als DEUTLICH laengerer Zylinder in Seitenansicht ([D-4], #110/#106/#97) —
 * dieselbe Grundform wie `mutterSvg`, nur die Hoehe unterscheidet sich.
 *
 * Seit #97 ist die HOEHE masstabsgetreu, sobald der Aufrufer das reale Bauteilmass als
 * `opts.hoehe_mm` samt `opts.sc` hereingibt: sie ist dann `hoehe_mm * sc` und laesst sich im
 * Blatt abmessen. Das Mass ist KEIN neues Feld — es ist die doppelte Einbaulage, die seit #92
 * als `prestress.rod_fuss_offset_mm` (halbe Kopplungsmutterhoehe, [A-19]) im Wandelement steht;
 * hier wird sie nur gezeichnet und nichts daraus abgeleitet. OHNE das Mass bleibt es beim
 * bisherigen festen Symbolmass `SPANN_MM.kupplung_h` — es wird keine Hoehe erfunden und keine
 * nachgerechnet, und das Ergebnis ist dann wertgleich zum Stand vor #97. Bis dahin war die
 * Hoehe IMMER symbolisch: dieselbe Marke fuer eine 30-mm- wie fuer eine 45-mm-Mutter.
 *
 * Der Weg ist bewusst derselbe wie bei der Spannplattendicke (s. `spannplatteSvg`): gleicher
 * Optionsschalter, gleicher Rueckfall, und ausdruecklich KEINE Untergrenze auf dem
 * masstabsgetreuen Zweig — eine kurze Mutter in kleinem Masstab IST kurz, und eine Untergrenze
 * waere ein zweites, verstecktes Mass, das dem abgemessenen Wert widerspraeche. Nur ein nicht
 * zeichenbares Ergebnis faellt auf das Symbolmass zurueck; die Mutter entfaellt nie.
 *
 * Seit dem Folgepaket zu #97 gilt dasselbe fuer den DURCHMESSER, sobald der Aufrufer die reale
 * SCHLUESSELWEITE als `opts.sw_mm` hereingibt (s. `kupplungDurchmesser`) — gleicher
 * Optionsschalter, gleiches `sc`, gleicher Rueckfall auf `SPANN_MM.d`. Bis dahin war die Breite
 * IMMER symbolisch: dieselbe Marke fuer eine SW-17- wie fuer eine SW-24-Mutter, und weil das
 * Symbolmass grosszuegig gewaehlt ist, war sie deutlich zu breit.
 *
 * @param {number} x @param {number} y Stosshoehe (Mitte; mit `opts.auf` die Unterkante)
 * @param {number} e Zeichenkoordinaten je Papier-mm (`SPANN_EINHEIT`)
 * @param {{n?:(v:number)=>any,farbe?:string,klasse?:string,auf?:boolean,
 *          hoehe_mm?:number,sw_mm?:number,sc?:number}} [opts]
 *        `hoehe_mm`/`sc`: reale Einbauhoehe in mm und Zeichenkoordinaten je mm (#97).
 *        `sw_mm`: reale Schluesselweite in mm (#97) — masstabsgetreu statt Symbolmass.
 * @returns {string} SVG-Fragment
 */
export function kopplungsmutterSvg(x, y, e, opts = {}) {
  // Eigene Kennfarbe seit 2026-10-07 (`SPANN_FARBE.kupplung`), vorher die Mutterfarbe.
  return _zylinderSvgZ(x, y, kupplungHoehe(e, opts), kupplungDurchmesser(e, opts),
    { ...opts, farbe: opts.farbe || SPANN_FARBE.kupplung });
}

/**
 * Zeichenbreite der Kopplungsmutter — die EINE Stelle, an der ueber reale Schluesselweite und
 * Symbolmass entschieden wird ([D-4], #97).
 *
 * Sie liegt hier und nicht bei den Aufrufern, damit Mutter und Pruefungen dieselbe Breite
 * sehen; zwei getrennte Rechnungen waeren die Drift, die [D-4] ausschliesst. Die weisse
 * Stoss-Haarlinie nach #112 leitet ihre Breite seit dem AGW-Termin vom 2026-09-28 NICHT mehr
 * hieraus ab, sondern ist genau so breit wie die gezeichnete Gewindestange.
 *
 * Die Schluesselweite ist KEIN neues Feld — sie steht als `prestress.kupplung_sw_mm` am
 * Wandelement, abgeleitet beim Auslegen aus dem gewaehlten Katalogprodukt; hier wird sie nur
 * gezeichnet und nichts daraus abgeleitet. OHNE das Mass bleibt es beim festen Symbolmass
 * `SPANN_MM.d`, und das Ergebnis ist dann bit-gleich zum Stand davor.
 *
 * Ausdruecklich KEINE Untergrenze auf dem masstabsgetreuen Zweig (Entscheid zu #97, wie bei
 * Plattendicke und Mutternhoehe): eine schmale Mutter in kleinem Masstab IST schmal. Bei
 * SW 17 und 1:100 sind das 0,17 Papier-mm — schmaler als die Gewindestangenlinie. Das ist
 * gewollt; eine Untergrenze waere ein zweites, verstecktes Mass, das dem abgemessenen Wert
 * widerspraeche. Nur ein nicht zeichenbares Ergebnis faellt zurueck; die Mutter entfaellt nie.
 *
 * Geprueft wird das ZEICHENERGEBNIS und nicht nur die Eingabe: nur ein Wert > 0 darf die Mutter
 * tragen, damit sie nie zu einer Breite von 0 zusammenfaellt.
 *
 * @param {number} e Zeichenkoordinaten je Papier-mm (`SPANN_EINHEIT`)
 * @param {{sw_mm?:number,sc?:number}} [opts]
 * @returns {number} Durchmesser in Zeichenkoordinaten
 */
export function kupplungDurchmesser(e, opts = {}) {
  const swMm = +opts.sw_mm, sc = +opts.sc;
  const bMass = (isFinite(swMm) && swMm > 0 && isFinite(sc) && sc > 0) ? swMm * sc : 0;
  return bMass > 0 ? bMass : SPANN_MM.d * e;
}

/**
 * Zeichenhoehe der Kopplungsmutter — die EINE Stelle, an der ueber reales Mass und Symbolmass
 * entschieden wird ([D-4], #97).
 *
 * Sie liegt hier und nicht bei den Aufrufern, weil zwei Zeichnungen davon abhaengen: die Mutter
 * selbst und der Schaftbeginn der Sechskantschraube, der nach [A-19] ihre halbe Hoehe ist. Zwei
 * getrennte Rechnungen waeren die Drift, die [D-4] ausschliesst.
 *
 * Geprueft wird das ZEICHENERGEBNIS und nicht nur die Eingabe: nur ein Wert > 0 darf die Mutter
 * tragen, damit sie nie zu einer Hoehe von 0 zusammenfaellt.
 *
 * @param {number} e Zeichenkoordinaten je Papier-mm (`SPANN_EINHEIT`)
 * @param {{hoehe_mm?:number,sc?:number}} [opts]
 * @returns {number} Hoehe in Zeichenkoordinaten
 */
export function kupplungHoehe(e, opts = {}) {
  const hMm = +opts.hoehe_mm, sc = +opts.sc;
  const hMass = (isFinite(hMm) && hMm > 0 && isFinite(sc) && sc > 0) ? hMm * sc : 0;
  return hMass > 0 ? hMass : SPANN_MM.kupplung_h * e;
}

/**
 * Sechskantschraube am Wandfuss als ZWEI Zylinder in Seitenansicht: Schaft und Kopf
 * ([A-19], #97).
 *
 * Die Bauteilfolge am Fuss ist von unten nach oben Schraubenkopf, Bodenblech,
 * Kopplungsmutter — der KOPF ragt unter dem Bodenblech frei heraus, die Kopplungsmutter
 * LIEGT AUF dem Blech, und Schraube und erste Gewindestange stecken je zur Haelfte in der
 * Mutter ([A-19]). Genau diese Folge zeichnet die Funktion: der Schaft beginnt in der MITTE
 * der aufsitzenden Kopplungsmutter, laeuft durch das Blech und endet an dessen Unterkante,
 * darunter sitzt der breitere Kopf. Bis #97 stand am Fuss eine normale Mutter, halb im
 * Bodenblech, und die Schraube fehlte ganz.
 *
 * Die Blechdicke ist ein ZEICHENMASS des Aufrufers (beide Module skalieren die 10 mm mit
 * ihrer eigenen Sichtbarkeitsuntergrenze) — sie wird hier nicht nachgerechnet.
 *
 * MASSTAEBLICH seit dem 2026-10-07 (Auftrag Tibor; hebt den Paketentscheid aus #97 auf, Kopf
 * und Schaft gleich breit zu zeichnen) — sobald der Aufrufer `opts.sc` hereingibt:
 * - SCHAFT: `d_mm * sc` — der Nenndurchmesser des gepflegten Gewindes (M10 → 10 mm), am
 *   Wandelement als `prestress.senkkopf_d_mm`, abgeleitet beim Auslegen aus dem Katalogprodukt
 *   der Rolle „Sechskantschraube Fuss" (`gewindeDurchmesserMm`, `sembla-katalog.js`).
 * - KOPFBREITE: `sw_mm * sc` — die Schluesselweite (`prestress.senkkopf_sw_mm`, 17 mm).
 * - KOPFHOEHE: `SPANN_MM.kopf_h_mm * sc` — das Normmass DIN 933 M10 (7 mm). Bewusst KEIN
 *   Katalogfeld (einfachste Loesung, Auftrag 2026-10-07); ⚠ es gilt fuer M10 — wird je eine
 *   andere Fussschraube gewaehlt, braucht die Kopfhoehe ein Katalogfeld.
 * Der Kopf ist damit wieder BREITER als der Schaft. Schaft und Kopf fallen je fuer sich auf
 * ihr Symbolmass zurueck (`schaft_d` bzw. `kopf_d`/`kopf_h`), wenn ihr Mass oder `sc` fehlt;
 * der Kopf dabei GANZ (Breite und Hoehe), damit er nie halb symbolisch, halb real ist. Ohne
 * Masse ist das Ergebnis bit-gleich zum Stand davor; erfunden wird keines. Ausdruecklich KEINE
 * Untergrenze auf dem masstabsgetreuen Zweig (Entscheid zu #97, wie bei Plattendicke und
 * Mutternmassen); die Schraube entfaellt nie.
 *
 * Kennfarbe ist seit dem 2026-10-07 `SPANN_FARBE.schraube` (vorher die Mutterfarbe).
 *
 * @param {number} x Zeichenkoordinate der Spannachse
 * @param {number} y Zeichenkoordinate der OBERKANTE Bodenblech (= Steinunterkante, z = 0)
 * @param {number} e Zeichenkoordinaten je Papier-mm (`SPANN_EINHEIT`)
 * @param {number} blech Blechdicke in Zeichenkoordinaten
 * @param {{n?:(v:number)=>any,farbe?:string,klasse?:string,hoehe_mm?:number,sw_mm?:number,
 *          d_mm?:number,sc?:number}} [opts]
 *        `hoehe_mm`/`sc`: reale Kopplungsmutterhoehe (#97) — das FREMDE Mass des Nachbarteils,
 *        es bestimmt allein den Schaftbeginn ([A-19]).
 *        `sw_mm`: reale Schluesselweite der Schraube selbst — Breite des Kopfs.
 *        `d_mm`: Gewinde-Nenndurchmesser der Schraube — Breite des Schafts.
 * @returns {string} SVG-Fragment (Schaft, dann Kopf)
 */
export function schraubeSvg(x, y, e, blech, opts = {}) {
  const n = opts.n || (v => v);
  const farbe = opts.farbe || SPANN_FARBE.schraube;
  const kl = opts.klasse ? ` class="${opts.klasse}"` : "";
  // Alle Masse aus derselben einen Entscheidung wie jedes andere Bauteilmass
  // (`_zylinderMass`): Kopfbreite = Schluesselweite, Schaft = Gewinde-Nenndurchmesser, je mit
  // EIGENEM Rueckfall. Der KOPF ist entweder ganz masstaeblich oder ganz Symbol: seine Hoehe
  // (Normmass DIN 933 M10) gilt nur zusammen mit der realen Breite — sonst laege ein
  // symbolbreiter, aber real flacher Strich unter dem Blech.
  const kdReal = _zylinderMass(e, opts.sw_mm, opts.sc, 0);
  const kd = kdReal > 0 ? kdReal : SPANN_MM.kopf_d * e,
    kh = kdReal > 0 ? _zylinderMass(e, SPANN_MM.kopf_h_mm, opts.sc, SPANN_MM.kopf_h)
      : SPANN_MM.kopf_h * e,
    sd = _zylinderMass(e, opts.d_mm, opts.sc, SPANN_MM.schaft_d);
  // Schaft: von der Mitte der aufsitzenden Kopplungsmutter ([A-19]: je zur Haelfte) durch das
  // Bodenblech bis an dessen Unterkante. Kopf: unmittelbar darunter, ragt frei heraus.
  //
  // #97: Der Schaftbeginn ist ein aus der Mutternhoehe ABGELEITETER Wert und kein eigenes
  // Bauteilmass der Schraube — er folgt deshalb derselben Entscheidung wie die Mutter und wird
  // ueber `kupplungHoehe()` aus derselben Quelle geholt. Ohne reales Mass bleibt er bit-gleich.
  // Von der Mutternhoehe unberuehrt bleiben die eigenen Masse der Schraube (s. o.).
  const y0 = y - kupplungHoehe(e, opts) / 2, y1 = y + blech;
  return `<rect${kl} x="${n(x - sd / 2)}" y="${n(y0)}" width="${n(sd)}" `
    + `height="${n(y1 - y0)}" fill="${farbe}"/>`
    + `<rect${kl} x="${n(x - kd / 2)}" y="${n(y1)}" width="${n(kd)}" height="${n(kh)}" `
    + `fill="${farbe}"/>`;
}

/**
 * HOEHE der Spannplatte in Zeichenkoordinaten — die EINE Fassung dieser Regel ([D-4], #97).
 *
 * Sie liegt als eigener Baustein hier, seit ein zweiter Leser sie braucht: das Z des
 * Deckenanschlusses legt seinen unteren Schenkel auf die PLATTENOBERKANTE (#97) und muss
 * dieselbe Hoehe rechnen wie die Platte selbst. Zwei Fassungen derselben Regel waeren die
 * Drift, die [D-4]/[P-6] ausschliessen — der Schenkel schwebte oder saesse in der Platte,
 * sobald sich eine der beiden aendert.
 *
 * DICKE: das reale Bauteilmass, wenn der Aufrufer es kennt — sonst unveraendert das feste
 * Symbolmass. Geprueft wird das ZEICHENERGEBNIS und nicht nur die Eingabe: nur ein Wert
 * > 0 darf die Platte tragen, damit sie nie zu einer Hoehe von 0 zusammenfaellt.
 *
 * @param {number} e Zeichenkoordinaten je Papier-mm (`SPANN_EINHEIT`)
 * @param {number} sc Zeichenkoordinaten je mm
 * @param {any} dickeMm reale Plattendicke in mm (`prestress.rod_kopf_zuschlag_mm`) oder fehlend
 * @returns {number} Hoehe in Zeichenkoordinaten
 */
function _plattenDicke(e, sc, dickeMm) {
  const dMm = +dickeMm;
  const hMass = (isFinite(dMm) && dMm > 0 && sc > 0) ? dMm * sc : 0;
  return hMass > 0 ? hMass : SPANN_MM.platte_h * e;
}

/**
 * BREITE der Spannplatte in Zeichenkoordinaten OHNE Untergrenze — die EINE Stelle, an der das
 * reale Bauteilmass gegen das feste `SPANN_MM.platte_b_mm` entschieden wird ([D-4], #97).
 *
 * Bis hierher war die Breite zwar masstabstreu, ihr Ausgangswert aber eine Konstante: dieselben
 * 110 mm fuer eine 110-mm- wie fuer eine 120-mm-Platte, und wer im Blatt nachmass, mass ein
 * Bauteil, das er nicht gewaehlt hatte. Gezeichnet wird jetzt `breite_mm * sc` — dasselbe
 * Verfahren, mit dem die Dicke seit #97 ein Bauteilmass ist (s. `_plattenDicke`).
 *
 * Geprueft wird wie dort das ZEICHENERGEBNIS und nicht nur die Eingabe: nur ein Wert > 0 darf
 * die Platte tragen, damit sie nie auf eine Breite von 0 zusammenfaellt. Fehlt das Mass, bleibt
 * es beim benannten festen Bauteilmass — erfunden wird nie eine Breite.
 *
 * Die Sichtbarkeitsuntergrenze (`platte_b_min`/`opts.min`) gehoert bewusst NICHT hierher: sie
 * liegt in `spannplatteSvg()` um dieses Ergebnis herum und gilt fuer beide Zweige gleich (s.
 * dort). Das ist der Unterschied zu Dicke und Mutternmassen, die auf dem masstabsgetreuen Zweig
 * ausdruecklich KEINE Untergrenze haben.
 *
 * @param {number} sc Zeichenkoordinaten je mm
 * @param {any} breiteMm reale Plattenbreite in mm (`prestress.spannplatte_b_mm`) oder fehlend
 * @returns {number} Breite in Zeichenkoordinaten, vor der Untergrenze
 */
function _plattenBreite(sc, breiteMm) {
  const bMm = +breiteMm;
  const bMass = (isFinite(bMm) && bMm > 0 && sc > 0) ? bMm * sc : 0;
  return bMass > 0 ? bMass : SPANN_MM.platte_b_mm * sc;
}

/**
 * Spannplatte MIT ihrer Spannmutter als Anschlusssymbol ([A-3]/[D-4], #110/#106/#97).
 *
 * Die Platte LIEGT AUF der Auflagerkante — immer, oben wie unten. Bis #106 zeichnete der
 * obere Anschluss sie von der Kante nach UNTEN und damit in die Wand hinein; das war falsch,
 * die obere Spannplatte liegt auf der Wandoberkante auf.
 *
 * Auf der Platte SITZT die SPANNMUTTER, und sie wird hier mitgezeichnet statt vom Aufrufer:
 * der Rechenkern zaehlt je Spannplatten-Anker zwingend genau eine Spannmutter
 * (`sembla-core.js`, `segSpannmutter++` gemeinsam mit `segSpannplatten++` — oben wie unten),
 * eine Platte OHNE Mutter ist also kein Zustand, den es gibt. Bis #97 fehlte sie in beiden
 * Ansichten, weil beide Aufrufer sie einzeln haetten zeichnen muessen; genau diese Trennung
 * war die Fehlerquelle. Die Stueckliste war davon nie betroffen — sie zaehlt aus dem
 * Rechenkern und nicht aus der Zeichnung.
 *
 * KEINE Unterlegscheibe: im normalen Wandabschluss gibt es sie am Spannglied nicht. Scheiben
 * treten allein am Deckenanschluss auf und kommen dort im Set des Deckenanschlusses mit
 * (Fachauskunft 2026-09-08). Die Stuecklistenposition „Unterlegscheibe (Wandabschluss)"
 * (#92, Menge je Spannplatte) widerspricht dem und ist als MENGENfrage offen — sie wird hier
 * ausdruecklich nicht nachgezeichnet, statt eine Scheibe zu zeigen, die es nicht gibt.
 *
 * Die BREITE ist ein Bauteilmass und wird mit `sc` masstabsgetreu umgerechnet — sie liegt als
 * Auflagerflaeche entlang der Wand und kann abgemessen werden. Seit dem Folgepaket zu #97 ist
 * es das REALE Mass, sobald der Aufrufer es als `opts.breite_mm` hereingibt: die Platte ist
 * dann `breite_mm * sc` breit. Das Mass ist KEIN neues Feld — es steht als
 * `prestress.spannplatte_b_mm` am Wandelement, abgeleitet beim Auslegen aus dem gewaehlten
 * Katalogprodukt; hier wird es nur gezeichnet und nichts daraus abgeleitet. OHNE das Mass
 * bleibt es beim festen Bauteilmass `SPANN_MM.platte_b_mm` (110 mm) und das Ergebnis ist
 * wertgleich zum Stand davor — es wird keine Breite erfunden und keine nachgerechnet. Bis
 * dahin waren es IMMER 110 mm, auch wenn der Katalog 120 mm fuehrte.
 *
 * Seit #97 gilt dasselbe fuer die DICKE, sobald der Aufrufer sie als `opts.dicke_mm`
 * hereingibt: sie ist dann `dicke_mm * sc` und laesst sich im Blatt abmessen. Das Mass ist
 * KEIN neues Feld — es ist die Spannplattendicke, die seit #92 als
 * `prestress.rod_kopf_zuschlag_mm` im Wandelement steht; hier wird sie nur gezeichnet und
 * nichts daraus abgeleitet. OHNE das Mass bleibt es beim bisherigen festen Symbolmass
 * `SPANN_MM.platte_h` — es wird keine Dicke erfunden, und das Ergebnis ist dann wertgleich
 * zum Stand vor #97. Bis dahin war die Dicke IMMER symbolisch: dieselbe flache Marke fuer
 * eine 6-mm- wie fuer eine 15-mm-Platte, und wer nachmass, mass ein Symbol.
 *
 * Auf dem masstabsgetreuen Zweig gibt es ausdruecklich KEINE Untergrenze (Entscheid zu #97):
 * eine duenne Platte in kleinem Masstab IST duenn, und eine Untergrenze waere ein zweites,
 * verstecktes Mass, das dem abgemessenen Wert widerspraeche. Nur ein nicht zeichenbares
 * Ergebnis (`dicke_mm * sc` nicht > 0) faellt auf das Symbolmass zurueck — die Platte
 * entfaellt nie. Die BREITEN-Untergrenze unten bleibt davon unberuehrt; sie ist eine andere
 * Achse und loest ein anderes Problem (Verwechslung mit dem schmaleren Bauteil).
 *
 * Die Breite hat aber — anders als die Dicke — eine UNTERGRENZE im Symbolmass
 * (`platte_b_min`, #106): bei kleinem
 * Blattmasstab wird die masstabstreue Breite kleiner als der feste Mutternzylinder, und die
 * Platte laese sich dann als das schmalere Bauteil lesen, das sie nicht ist. Die Untergrenze
 * greift erst weit unterhalb der Masstaebe, in denen man ein Bauteil abmisst; oberhalb bleibt
 * die Breite unveraendert masstabstreu. `opts.min` ueberschreibt sie (Aufrufer-Untergrenze).
 *
 * @param {number} x Zeichenkoordinate der Spannachse
 * @param {number} y Zeichenkoordinate der Auflagerkante
 * @param {number} e Zeichenkoordinaten je Papier-mm (`SPANN_EINHEIT`)
 * @param {number} sc Zeichenkoordinaten je mm
 * Seit dem Folgepaket zu #97 gilt dasselbe fuer die aufsitzende SPANNMUTTER: `mutter_h_mm`
 * und `mutter_sw_mm` werden unveraendert an `mutterSvg()` durchgereicht (dort als
 * `hoehe_mm`/`sw_mm`) und mit demselben `sc` gerechnet wie die Platte. Die Optionsnamen sind
 * hier eigene, weil `dicke_mm` schon der Platte gehoert — es ist trotzdem dieselbe eine
 * Entscheidung (`_zylinderMass`), kein zweiter Darstellungsschluessel. Der AUFSITZPUNKT
 * bleibt davon unberuehrt: er ist die Plattenoberkante `y - h` und haengt allein an der
 * Plattendicke; die Mutter waechst nach OBEN.
 *
 * @param {{n?:(v:number)=>any,farbe?:string,klasse?:string,min?:number,dicke_mm?:number,
 *          breite_mm?:number,mutter_farbe?:string,mutter_h_mm?:number,
 *          mutter_sw_mm?:number}} [opts]
 *        `dicke_mm`: reale Plattendicke in mm (#97) — masstabsgetreu statt Symbolmass.
 *        `breite_mm`: reale Plattenbreite in mm (#97) — masstabsgetreu statt festem
 *        Bauteilmass; die Untergrenze bleibt davon unberuehrt.
 *        `mutter_h_mm`/`mutter_sw_mm`: reale Einbauhoehe und Schluesselweite der Spannmutter
 *        in mm (#97) — masstabsgetreu statt Symbolmass, je Achse mit eigenem Rueckfall.
 * @returns {string} SVG-Fragment
 */
export function spannplatteSvg(x, y, e, sc, opts = {}) {
  const n = opts.n || (v => v);
  // DICKE aus dem einen Baustein (s. `_plattenDicke`) — wertgleich zum Stand davor.
  const h = _plattenDicke(e, sc, opts.dicke_mm);
  // BREITE aus dem einen Baustein (s. `_plattenBreite`) — ohne Mass wertgleich zum Stand
  // davor. Die Sichtbarkeitsuntergrenze liegt bewusst HIER aussen herum und gilt damit fuer
  // reales wie festes Mass gleich.
  const b = Math.max(opts.min != null ? opts.min : SPANN_MM.platte_b_min * e,
    _plattenBreite(sc, opts.breite_mm));
  const farbe = opts.farbe || SPANN_FARBE.platte;
  const kl = opts.klasse ? ` class="${opts.klasse}"` : "";
  // Platte zuerst, dann die aufsitzende Spannmutter auf ihrer Oberkante (`y - h`).
  return `<rect${kl} x="${n(x - b / 2)}" y="${n(y - h)}" `
    + `width="${n(b)}" height="${n(h)}" fill="${farbe}"/>`
    + mutterSvg(x, y - h, e, { n: opts.n, klasse: opts.klasse, auf: true,
      farbe: opts.mutter_farbe || SPANN_FARBE.mutter,
      hoehe_mm: opts.mutter_h_mm, sw_mm: opts.mutter_sw_mm, sc });
}

/**
 * BALKENBREITE des Einlegeblechs in Zeichenkoordinaten — die EINE Stelle, an der das reale
 * Bauteilmass (`breite_mm` aus dem Katalog) gegen das Symbolmass `SPANN_MM.blech_b` entschieden
 * wird ([D-4]). Dasselbe Verfahren wie `_plattenBreite`: nur ein zeichenbares Ergebnis > 0
 * traegt, sonst Symbolmass. KEINE Untergrenze.
 *
 * @param {number} bez Zeichenkoordinaten je Papier-mm (`e`, ohne `e` 1)
 * @param {any} sc Zeichenkoordinaten je mm
 * @param {any} breiteMm reale Blechbreite in Wandrichtung in mm oder fehlend
 * @returns {number} Breite in Zeichenkoordinaten
 */
function _blechBreite(bez, sc, breiteMm) {
  const bMm = +breiteMm, s = +sc;
  const bMass = (isFinite(bMm) && bMm > 0 && isFinite(s) && s > 0) ? bMm * s : 0;
  return bMass > 0 ? bMass : SPANN_MM.blech_b * bez;
}

/**
 * Darstellungsschluessel des Zwischenspannpunkts ([A-14], #93) — Kennfarbe und Klartext.
 *
 * Er liegt hier und nicht im Modul, weil die Zeichengeometrie desselben Bauteils in mehreren
 * Ausgaben gleich aussehen muss ([D-4]); ein modul-eigener Schluessel waere Drift. Die Farbe
 * ist bewusst KEINE der Zuschnittfarben (`STUECK_FARBE`) und keine der Anschlussfarben
 * (`FARBE.platte`/`FARBE.mutter`): das Einlegeblech ist ein eigenes Bauteil und darf mit
 * Stangenstueck, Spannplatte ([A-3]) und Mutter nicht verwechselt werden.
 */
export const ZWISCHENPUNKT = { farbe: "#0a7d6b", label: "Einlegeblech (Zwischenspannpunkt)" };

/**
 * Symbol eines Zwischenspannpunkts: nach unten geoeffnetes eckiges C-Profil auf der
 * Lagen-Oberkante ([A-14]).
 *
 * Schenkel und Strichstaerke des BLECHS sind FESTE SYMBOLMASSE aus `SPANN_MM` (#106) und
 * bewusst KEINE Bauteilmasse (das C-Profil ist eine ausdruecklich offene Frage zu #97). Aus dem
 * Symbol wird nichts abgeleitet. Bis #106 gaben die Aufrufer die Masse als Vielfache der
 * Lagenhoehe herein — dasselbe Blech war damit je Wandgroesse verschieden gross.
 *
 * Die BALKENBREITE ist dagegen das REALE Blechmass in Wandrichtung, sobald der Aufrufer es als
 * `opts.breite_mm` samt `opts.sc` hereingibt: der Balken ist dann `breite_mm * sc` breit und
 * laesst sich im Blatt abmessen ([D-9]: abgemessene Masse bleiben masstabstreu). Das Mass ist
 * KEIN Wert im Code — es steht als `prestress.einlegeblech_b_mm` am Wandelement, abgeleitet aus
 * `breite_mm` des gewaehlten Katalogprodukts der Rolle „Einlegeblech". Es gibt bewusst KEINE
 * Untergrenze: ein 30-mm-Blech IST in kleinem Masstab schmal, und eine Untergrenze waere ein
 * zweites, verstecktes Mass. OHNE Mass (oder nicht zeichenbar) bleibt es beim bisherigen festen
 * Symbolmass `SPANN_MM.blech_b`, und das Ergebnis ist bit-gleich zum Stand davor.
 * `opts.breite` (Zeichenkoordinaten) schlaegt beides und bleibt fuer Aufrufer mit eigenem Mass.
 *
 * Auf dem Querbalken sitzt real GENAU EINE Mutter von oben ([A-16]). Sie wird gezeichnet,
 * sobald `opts.e` (Zeichenkoordinaten je Papier-mm) vorliegt — als eigener kurzer Zylinder
 * aus `mutterSvg()`, also demselben Symbol wie jede andere Mutter ([D-4], #110), und sie
 * SITZT AUF dem Balken statt auf ihm zentriert zu sein. Ohne `e` bleibt das Ergebnis der
 * unveraenderte Polylinienzug; der Zug steht in jedem Fall ZUERST in der Zeichenkette.
 *
 * Seit dem Folgepaket zu #97 ist DIESE MUTTER masstabsgetreu, sobald der Aufrufer ihre realen
 * Masse als `opts.mutter_h_mm`/`opts.mutter_sw_mm` samt `opts.sc` hereingibt: sie ist dann
 * `mutter_h_mm * sc` hoch und `mutter_sw_mm * sc` breit und laesst sich im Blatt abmessen. Die
 * Masse sind KEINE neuen Felder — sie stehen als `prestress.zp_mutter_h_mm`/`zp_mutter_sw_mm`
 * am Wandelement, abgeleitet beim Auslegen aus dem gewaehlten Katalogprodukt der Rolle „Mutter
 * Einlegeblech"; hier werden sie nur DURCHGEREICHT und nichts daraus abgeleitet.
 *
 * Die Optionsnamen tragen bewusst das Praefix `mutter_` — genau wie in `spannplatteSvg()`, wo
 * `dicke_mm`/`breite_mm` dem Traeger und `mutter_*_mm` der aufsitzenden Mutter gehoeren. Hier
 * gehoeren `breite`/`schenkel`/`strich` dem BLECH, ein blankes `sw_mm` waere also
 * verwechselbar. Entschieden wird trotzdem an genau EINER Stelle (`mutterSvg` ->
 * `_zylinderMass`, je Achse eigener Rueckfall, KEINE Untergrenze) — kein zweiter
 * Darstellungsschluessel. OHNE die Masse ist das Ergebnis bit-gleich zum Stand davor, und die
 * Mutter entfaellt nie. Der AUFSITZPUNKT bleibt die Balkenoberkante `y`; die Mutter waechst
 * nach OBEN, das Blech selbst bleibt unberuehrt.
 *
 * @param {number} x Zeichenkoordinate der Spannachse
 * @param {number} y Zeichenkoordinate der Lagen-Oberkante
 * @param {{breite?:number,breite_mm?:number,schenkel?:number,strich?:number,farbe?:string,
 *          klasse?:string,e?:number,n?:(v:number)=>any,mutter_farbe?:string,
 *          mutter_h_mm?:number,mutter_sw_mm?:number,sc?:number}} [opts]
 *        `breite_mm`: reale Blechbreite in Wandrichtung in mm — masstabsgetreu (× `sc`) statt
 *        Symbolmass, ohne Untergrenze.
 *        `mutter_h_mm`/`mutter_sw_mm`/`sc`: reale Einbauhoehe und Schluesselweite der
 *        aufsitzenden Mutter in mm samt Zeichenkoordinaten je mm (#97) — masstabsgetreu statt
 *        Symbolmass, je Achse mit eigenem Rueckfall.
 * @returns {string} SVG-Fragment (offener Polylinienzug, ggf. plus Mutter)
 */
export function zwischenpunktSvg(x, y, opts = {}) {
  const e = opts.e > 0 ? opts.e : 0;
  const bez = e > 0 ? e : 1;   // ohne `e` bleiben die Zeichenmasse in Zeichenkoordinaten
  const b = (opts.breite != null ? opts.breite
    : _blechBreite(bez, opts.sc, opts.breite_mm)) / 2;
  const h = opts.schenkel != null ? opts.schenkel : SPANN_MM.blech_schenkel * bez;
  const sw = opts.strich != null ? opts.strich : SPANN_MM.blech_strich * bez;
  const farbe = opts.farbe || ZWISCHENPUNKT.farbe;
  const kl = opts.klasse ? ` class="${opts.klasse}"` : "";
  const n = opts.n || (v => v);
  // Querbalken auf der Oberkante, beide Schenkel nach UNTEN -> die Oeffnung zeigt nach unten.
  const pts = `${n(x - b)},${n(y + h)} ${n(x - b)},${n(y)} ${n(x + b)},${n(y)} `
    + `${n(x + b)},${n(y + h)}`;
  let s = `<polyline${kl} points="${pts}" fill="none" stroke="${farbe}" `
    + `stroke-width="${n(sw)}" stroke-linejoin="miter"/>`;
  // Die Mutter SITZT AUF dem Querbalken ([A-16]) — Unterkante auf der Oberkante des Balkens.
  // Ihre realen Masse (#97) werden UNVERAENDERT durchgereicht — dieselbe eine Entscheidung wie
  // bei jeder anderen Mutter; ohne Masse bleibt der Aufruf wertgleich zum Stand davor.
  if (e > 0)
    s += mutterSvg(x, y, e, { n: opts.n, klasse: opts.klasse, auf: true,
      farbe: opts.mutter_farbe || SPANN_FARBE.mutter,
      hoehe_mm: opts.mutter_h_mm, sw_mm: opts.mutter_sw_mm, sc: opts.sc });
  return s;
}

/**
 * Darstellungsschluessel des Deckenanschlusses ([P-24]/[D-4], #95/#97) — Kennfarbe und Klartext.
 *
 * Er liegt hier aus demselben Grund wie der Zwischenpunkt: dieselbe Baugruppe muss in der
 * Wandansicht (Modul 1) und im Zeichnungsblatt (Modul 7) gleich aussehen, ein modul-eigener
 * Schluessel waere die Drift, die [D-4] ausschliesst.
 *
 * Die Farbe ist ROT (Fachvorgabe 2026-09-08) und bewusst KEINE der Zuschnittfarben
 * (`STUECK_FARBE`), keine der Anschlussfarben (`SPANN_FARBE`) und nicht die des Einlegeblechs
 * (`ZWISCHENPUNKT`): der Deckenanschluss ist eine eigene Baugruppe und darf mit Stangenstueck,
 * Spannplatte, Mutter und Einlegeblech nicht verwechselbar sein.
 */
export const DECKENANSCHLUSS = { farbe: "#c0392b", label: "Deckenanschluss" };

/**
 * Symbol des Deckenanschlusses ([P-24]/[D-4], #95/#97): ein rotes Z ueber der Wandoberkante —
 * oberer Schenkel nach LINKS, unterer nach RECHTS (Fachvorgabe 2026-09-08).
 *
 * Gezeichnet wird die BAUGRUPPE als eine Marke, nicht ihre neun Einzelteile: die beiden Winkel
 * bilden die zwei Schenkel, der senkrechte Zug dazwischen den Winkelstoss an der Spannachse.
 * Schrauben, Scheiben, Anker und Bohrschrauben werden ausdruecklich NICHT gezeichnet — sie
 * stehen in der Stueckliste ([P-24]), und ein Symbol ist eine Darstellungsmarke und kein
 * Montagebild.
 *
 * Schenkellaenge, Hoehe, Versatz und Strichstaerke sind FESTE SYMBOLMASSE aus `SPANN_MM`
 * ([D-9]) und bewusst KEINE Bauteilmasse: die Masse der beiden Winkel liegen nicht vor und stehen im
 * Katalog als ausdruecklich vorlaeufige Platzhalter — ein hier gesetztes mm-Mass liesse sich
 * als Bauteilmass zurueckzulesen. Aus dem Symbol wird nichts abgeleitet.
 *
 * Das Symbol ist ein OFFENER Polylinienzug ohne Fuellung und traegt damit auch im
 * Schwarz-Weiss-Ausdruck seine eigene Form — wie das Einlegeblech und anders als die
 * gefuellten Zylinder.
 *
 * LAGE (#97): Bis dahin lag der senkrechte Zug GENAU auf der Spannachse und der untere
 * Schenkel GENAU auf der Wandoberkante — also auf den beiden Linien, die schon belegt sind:
 * die Gewindestange liegt seit #112 als letzte Bauteilgruppe im Vordergrund und verdeckte den
 * senkrechten Zug, die Spannplatte sitzt auf der Oberkante und verschluckte den Schenkel.
 * Beides ist reine Darstellung und wird deshalb hier geloest, nicht durch eine andere Achse:
 *
 *  - der senkrechte Zug steht um das feste Symbolmass `dc_versatz` LINKS NEBEN der Achse.
 *    Der Versatz ist groesser als die halbe Mutternbreite des Symbolmasses (`d`/2), der Zug
 *    laeuft also am Symbolzweig sicher an der Spannmutter vorbei. Verschoben wird in
 *    ZEICHENKOORDINATEN und nicht auf eine physische Wandseite: Modul 1 spiegelt in der
 *    Rueckansicht, und eine Seitenwahl spraenge dort.
 *  - der untere Schenkel liegt unmittelbar OBERHALB der Plattenoberkante — die Strichstaerke
 *    vollstaendig ausserhalb des Plattenrechtecks, nicht auf dessen Kante zentriert.
 *
 * Der BEZUG des Schenkels ist damit ausschliesslich die PLATTE, nie die Mutter: gerechnet wird
 * aus `_plattenDicke`, und daran aendert sich nichts, seit die Spannmutter ihre realen Masse
 * zeichnet (Folgepaket zu #97). Die frueher hier gegebene Zusatzbegruendung, der Schenkel liege
 * im Hoehenband der aufsitzenden Mutter (`mutter_h` > `strich`), galt fuer die Symbolmutter und
 * gilt fuer eine masstabsgetreue nicht mehr allgemein — eine flache Mutter in kleinem Masstab
 * kann niedriger sein als die Strichstaerke. Das ist hingenommen und wird NICHT durch eine
 * Untergrenze an der Mutter behoben: die gaebe es an keinem anderen masstabsgetreuen Mass, und
 * sie widerspraeche dem abgemessenen Wert. Lage und Geometrie des Z sind unveraendert.
 *  - weil `dc_schenkel` > `dc_versatz` ist, KREUZT der untere Schenkel die Spannachse nach
 *    rechts. Die feste Orientierung (oben links, unten rechts) bleibt unveraendert.
 *
 * Der Bezug fuer die Plattenoberkante ist die schon vorhandene Plattendicke
 * (`prestress.rod_kopf_zuschlag_mm`), gerechnet mit DEMSELBEN Baustein wie die Platte selbst
 * (`_plattenDicke`) — es entsteht keine zweite Fassung dieser Regel ([D-4]). OHNE das Mass —
 * und ebenso an einer Achse, die oben ein SPANNBLECH OBEN statt einer Spannplatte traegt und damit
 * gar keine Platte hat — bleibt es beim benannten festen Symbolmass `SPANN_MM.platte_h * e`.
 * Es wird kein Mass erfunden und kein Sonderfall gebaut.
 *
 * @param {number} x Zeichenkoordinate der Spannachse (= Lage des Anschlusspunkts)
 * @param {number} y Zeichenkoordinate der Wandoberkante (Auflagerkante der Spannplatte)
 * @param {number} e Zeichenkoordinaten je Papier-mm (`SPANN_EINHEIT`)
 * @param {{n?:(v:number)=>any,farbe?:string,klasse?:string,strich?:number,
 *          dicke_mm?:number,sc?:number}} [opts]
 *        `dicke_mm`/`sc`: reale Plattendicke in mm und Zeichenkoordinaten je mm (#97).
 * @returns {string} SVG-Fragment (offener Polylinienzug)
 */
export function deckenanschlussSvg(x, y, e, opts = {}) {
  const n = opts.n || (v => v);
  const b = SPANN_MM.dc_schenkel * e, h = SPANN_MM.dc_h * e;
  const sw = opts.strich != null ? opts.strich : SPANN_MM.strich * e;
  const farbe = opts.farbe || DECKENANSCHLUSS.farbe;
  const kl = opts.klasse ? ` class="${opts.klasse}"` : "";
  // Senkrechter Zug LINKS neben der Spannachse (#97) und unterer Schenkel unmittelbar oberhalb
  // der Plattenoberkante — die halbe Strichstaerke haelt ihn vollstaendig aus der Platte heraus.
  const xv = x - SPANN_MM.dc_versatz * e;
  const yu = y - _plattenDicke(e, opts.sc, opts.dicke_mm) - sw / 2;
  // Oberer Schenkel (Winkel Decke) nach LINKS, senkrechter Stoss dazwischen, unterer Schenkel
  // (Winkel Wand) nach RECHTS ueber die Spannachse — die Reihenfolge ist die Fachvorgabe und
  // nicht frei.
  const pts = `${n(xv - b)},${n(yu - h)} ${n(xv)},${n(yu - h)} ${n(xv)},${n(yu)} `
    + `${n(xv + b)},${n(yu)}`;
  return `<polyline${kl} points="${pts}" fill="none" stroke="${farbe}" `
    + `stroke-width="${n(sw)}" stroke-linejoin="miter"/>`;
}

/**
 * Winkel Seitenanschluss (T10, Felix Bauroth 13.12.2026): Kennfarbe und Klartext. Ein Stahlteil
 * — fast schwarz, nicht rot: Rot traegt schon die Brandschutzfuge daneben und der
 * Deckenanschluss.
 */
export const SEITENANSCHLUSS = { farbe: "#212529", label: "Winkel Seitenanschluss" };

/**
 * Symbol des Winkels Seitenanschluss ([D-4]-Prinzip: EIN Zeichenweg fuer Modul 1, Modul 7 und
 * das Planlayout): ein einfaches L. Der waagrechte Schenkel liegt in der Lagerfuge und zeigt
 * in die Wand, der senkrechte steht kurz vor der Stirnseite (in der Fuge, am angrenzenden
 * Bauteil) und geht von der Lagerfuge nach OBEN (Skizze Felix 13.12.2026). Feste Symbolmasse
 * aus `SPANN_MM` — die Katalogmasse des Winkels sind Platzhalter und tragen keine Zeichnung.
 *
 * @param {number} xEnde Stirnseite der Wand (Zeichenkoordinate)
 * @param {number} yFuge Hoehe der Lagerfuge (Zeichenkoordinate)
 * @param {1|-1} aussen Richtung zum angrenzenden Bauteil im Bild (+1 rechts, −1 links)
 * @param {number} e Zeichenkoordinaten je Papier-mm (`SPANN_EINHEIT`)
 * @param {{n?:(v:number)=>any, strich?:number, farbe?:string, klasse?:string, seite?:string}} [opts]
 */
export function seitenanschlussSvg(xEnde, yFuge, aussen, e, opts = {}) {
  const n = opts.n || (v => v);
  const b = SPANN_MM.sa_schenkel * e, h = SPANN_MM.sa_h * e, v = SPANN_MM.sa_versatz * e;
  const sw = opts.strich != null ? opts.strich : SPANN_MM.strich * e;
  const farbe = opts.farbe || SEITENANSCHLUSS.farbe;
  const kl = opts.klasse ? ` class="${opts.klasse}"` : "";
  const ds = opts.seite ? ` data-seite="${opts.seite}"` : "";
  const xv = xEnde + aussen * v;
  const pts = `${n(xv)},${n(yFuge - h)} ${n(xv)},${n(yFuge)} ${n(xEnde - aussen * b)},${n(yFuge)}`;
  return `<polyline${kl}${ds} points="${pts}" fill="none" stroke="${farbe}" `
    + `stroke-width="${n(sw)}" stroke-linejoin="miter"/>`;
}

/**
 * Reale Bodenblechteile einer Wand ([A-10]/[A-11]/[A-12]) — KANONISCHER LESER.
 *
 * Zerlegt wird ausschliesslich im Rechenkern (`zerlegeBodenblech()` in `sembla-core.js`);
 * `w.base_plate.teile` ist die einzige Quelle fuer Teilgrenzen, Rastermasse und
 * Sonderzuschnittart. Diese Funktion RECHNET NICHTS NACH — sie liest, normalisiert die
 * Art auf `standard`/`sonder` und liefert den Alt-Fallback. Eine zweite Zerlegung in
 * einem Ausgabemodul waere nach [A-1]/[D-4] unzulaessig.
 *
 * Gezeichnet wird `raster_mm` (die Teile summieren sich per Konstruktion exakt auf
 * `length_mm`), NIE das um `BLECH_SPIEL` = 2 mm kuerzere `bauteil_mm`: das ist das
 * Fertigungsmass und im Bild keine Luecke.
 *
 * Alt-Wandelemente ohne das Feld (vor der Core-Zerlegung gebaut) liefern GENAU EIN
 * Teil ueber die volle Wandlaenge — die bisherige durchgehende Darstellung, ohne eine
 * Teilung zu erfinden.
 *
 * `bauteil_mm` (das Fertigmass aus dem Rechenkern) wird seit der Bodenblech-Masskette
 * (Modul 7) unveraendert MITGELESEN, nie nachgerechnet: die Kette nennt beim
 * Sonderzuschnitt das Mass, unter dem er in der Stueckliste steht. Fehlt es (Alt-Fallback),
 * fehlt es auch hier — es wird kein Mass erfunden.
 *
 * @param {any} w Wandelement
 * @returns {Array<{x0_mm:number,raster_mm:number,art:"standard"|"sonder",bauteil_mm?:number}>}
 */
export function bodenblechTeile(w) {
  const L = (w && +w.length_mm) || 0;
  const t = (w && w.base_plate && Array.isArray(w.base_plate.teile)) ? w.base_plate.teile : null;
  if (!t || !t.length) return [{ x0_mm: 0, raster_mm: L, art: "standard" }];
  return t.map(p => ({ x0_mm: +p.x0_mm, raster_mm: +p.raster_mm,
                       art: p.art === "sonder" ? "sonder" : "standard",
                       ...(isFinite(+p.bauteil_mm) && p.bauteil_mm != null
                         ? { bauteil_mm: +p.bauteil_mm } : {}) }));
}

/**
 * INNERE Stossfugen des Bodenblechs als absolute x-Positionen in mm — die kumulierten
 * Rastermasse aus `bodenblechTeile()`. Das Wandende ist kein Stoss (dort endet das Blech
 * ohnehin), ein einteiliges bzw. Alt-Blech liefert deshalb eine leere Liste.
 * @param {any} w @returns {number[]}
 */
export function bodenblechStoesse(w) {
  const t = bodenblechTeile(w), out = [];
  // [A-29]/#138 Ein Stoss ist NUR, wo zwei Bleche wirklich aneinanderstossen. Endet ein Teil an
  // einer Aussparung, beginnt das naechste erst hinter der Luecke — dort endet das Blech frei,
  // und eine Stossmarke behauptete eine Teilgrenze, die es nicht gibt. Dieselbe Pruefung steht
  // im Rechenkern fuer die Pflichtpunkte ([A-21]); ohne Aussparungen ist die Liste bit-genau
  // die bisherige, weil die Teile dann lueckenlos aneinanderliegen.
  for (let i = 0; i < t.length - 1; i++) {
    const e = t[i].x0_mm + t[i].raster_mm;
    if (e === t[i + 1].x0_mm) out.push(e);
  }
  return out;
}

/**
 * Kanonische BODENBLECH-AUSSPARUNGEN eines Wandelements ([A-28]/#138) — die vom Rechenkern
 * gerechneten Luecken, GELESEN und nicht nachgerechnet.
 *
 * Die Wahl selbst steht als Rasterindizes in `prestress.base_plate_aussparungen_grid`; die
 * daraus gebildeten, zusammengefassten Intervalle stehen als `base_plate.aussparungen`. Hier
 * wird ausschliesslich das ERGEBNIS gelesen — keine zweite Slicing- oder Zusammenfasslogik.
 * Eine Wand ohne Aussparungen (und jedes Alt-Wandelement) liefert eine leere Liste.
 *
 * @param {any} w Wandelement
 * @returns {Array<{g0:number,g1:number,x0_mm:number,x1_mm:number,laenge_mm:number}>}
 */
export function bodenblechAussparungen(w) {
  const a = (w && w.base_plate && Array.isArray(w.base_plate.aussparungen))
    ? w.base_plate.aussparungen : [];
  return a.map(l => ({ g0: +l.g0, g1: +l.g1, x0_mm: +l.x0_mm, x1_mm: +l.x1_mm,
                       laenge_mm: +l.laenge_mm }));
}

/**
 * Abgeleitete Bodenblech-KUERZUNGEN unter Verzahnungsbereichen am Wandende ([A-32]) — gelesen
 * aus `base_plate.verzahnung_kuerzungen`, nie nachgerechnet. Sie sind in den Aussparungen
 * enthalten; ohne Verzahnung am Wandende (und fuer jedes Alt-Wandelement) leer.
 * @param {any} w Wandelement
 * @returns {Array<{g0:number,g1:number,x0_mm:number,x1_mm:number,laenge_mm:number,ende:string}>}
 */
export function bodenblechVerzahnung(w) {
  const a = (w && w.base_plate && Array.isArray(w.base_plate.verzahnung_kuerzungen))
    ? w.base_plate.verzahnung_kuerzungen : [];
  return a.map(k => ({ g0: +k.g0, g1: +k.g1, x0_mm: +k.x0_mm, x1_mm: +k.x1_mm,
                       laenge_mm: +k.laenge_mm, ende: String(k.ende) }));
}

/**
 * Die Teile der Aussparungen, unter denen WIRKLICH kein Blech liegt — also ohne die Felder, an
 * denen nach [A-32] das Blech der Partnerwand durchlaeuft. Reine Mengenrechnung ueber die zwei
 * gelesenen Listen; ohne Kuerzungen ist das Ergebnis bit-genau `bodenblechAussparungen(w)`.
 * @param {any} w Wandelement
 * @returns {Array<{g0:number,g1:number,x0_mm:number,x1_mm:number,laenge_mm:number}>}
 */
export function bodenblechLeereLuecken(w) {
  const lu = bodenblechAussparungen(w);
  const vk = bodenblechVerzahnung(w);
  if (!vk.length) return lu;
  const g = _grid(w);
  const out = [];
  for (const l of lu) {
    let s = null;
    for (let k = l.g0; k <= l.g1; k++) {
      const frei = k < l.g1 && !vk.some(v => v.g0 <= k && k < v.g1);
      if (frei && s === null) s = k;
      if (!frei && s !== null) {
        out.push({ g0: s, g1: k, x0_mm: s * g, x1_mm: k * g, laenge_mm: (k - s) * g });
        s = null;
      }
    }
  }
  return out;
}

/** Reihenfolge mehrerer Ereignisse auf derselben Hoehe: erst schliessen, dann koppeln, dann neu ansetzen. */
const ART_RANG = { abschluss: 0, kopplung: 1, fuss: 2, neustart: 3 };

const _fmt = (n, d = 0) => (isFinite(n) ? n : 0).toLocaleString("de-DE", { minimumFractionDigits: d, maximumFractionDigits: d });
const _esc = s => String(s == null ? "" : s).replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));

/** Hoehe/Position in cm, ohne unnoetige Nullen (z. B. 62,5 mm -> "6,25 cm"). */
export function posCm(mm) {
  let t = (mm / 10).toFixed(2).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
  return t.replace(".", ",") + " cm";
}

const _course = w => w.course_mm || COURSE_FALLBACK;
const _grid = w => w.grid_mm || GRID_FALLBACK;
const _rod = w => w.rod_mm || ROD_FALLBACK;
const _lagen = w => w.lagen || Math.round(w.height_mm / _course(w));

// ---------------------------------------------------- Lagenkanten (#136, [D-4])
// EINE Quelle fuer jede z-Koordinate einer Steinreihe in diesem Modul. Die Kanten kommen
// unveraendert aus dem Rechenkern; hier wird nur nachgeschlagen.

/** Kanonische Lagenkanten des Wandelements (gelesen, nie gerechnet). */
export const lagenKantenVonWand = w => wandLagenKanten(w);

/**
 * Zahl der Steinreihen, die VOLLSTAENDIG unterhalb der Hoehe `hMm` liegen.
 * Fuer eine reine 200-mm-Wand ist das `floor(h/200)` — bit-gleich zum Altstand; mit oberer
 * Ausgleichslage zaehlt sie die reale Kantenliste ab und erfindet keine 200er-Lage.
 */
function _lagenBis(kanten, hMm) {
  let n = 0;
  for (const c of kanten) { if (c.oberkante_mm <= hMm + 1e-9) n++; else break; }
  return n;
}

/**
 * z-Koordinate der Oberkante der `n`-ten Steinreihe (n = Reihenzahl von unten, 0 = Fussboden).
 * Das ist die EINE erlaubte Umrechnung Reihenzahl -> Hoehe ([D-4]) — `n * course_mm` waere fuer
 * die obere Ausgleichslage schlicht falsch.
 */
export function lagenOberkanteMm(w, n, kanten = null) {
  const K = kanten || wandLagenKanten(w);
  if (!(n > 0) || !K.length) return 0;
  return K[Math.min(n, K.length) - 1].oberkante_mm;
}

/** Segmente eines Strangs (Fallback fuer Alt-Bundles ohne `segments`). */
function _segmente(w, col) {
  if (Array.isArray(col.segments) && col.segments.length) return col.segments;
  return [{ z0_mm: 0, z1_mm: w.height_mm, gewindestangen: col.gewindestangen, anker_unten: "bodenblech", anker_oben: "kopfblech" }];
}

/** Stangenzahl eines Segments (aus dem Segment, nie aus einem anderen Strang). */
function _stueck(w, sg) {
  if (Array.isArray(sg.stuecke) && sg.stuecke.length) return sg.stuecke.length;
  if (sg.gewindestangen != null) return Math.max(1, sg.gewindestangen);
  return Math.max(1, Math.ceil((sg.z1_mm - sg.z0_mm) / _rod(w)));
}

/**
 * Realer STANGENBEGINN eines Segments ueber dem Segmentfuss ([A-19]/#92, #128).
 *
 * Am Bodenblech steckt die Sechskantschraube von unten zur Haelfte in der aufliegenden
 * Kopplungsmutter; die erste Gewindestange greift von oben in DIESELBE Mutter und beginnt
 * damit eine HALBE Mutternhoehe ueber dem Segmentfuss — genau der Fussoffset, um den der
 * Core seit #92 den Bedarf verkuerzt (`kombiniereSegment`, `prestress.rod_fuss_offset_mm`).
 * Bis #128 stapelten die zeichnenden Leser ihre Stuecke trotzdem ab `z0_mm` (die in
 * sembla-core.js benannte, bewusst offene Luecke aus #97); seit #128 beginnt die gezeichnete
 * Stange dort, wo der gerechnete Bedarf beginnt — Stuecke und Kopplungshoehen wandern also
 * gemeinsam um den Offset nach oben. Anker (Schraube, Fuss-Kopplungsmutter, Spannplatte)
 * bleiben unveraendert an ihrer Position.
 *
 * Der Offset gilt NUR am Bodenblech (ein Segment auf einer Spannplatte beginnt unveraendert
 * am Segmentfuss — dieselbe Weiche wie im Core) und nur, wenn das Katalogmass gefuehrt ist;
 * ohne Mass ist er 0 und alles bleibt bit-genau. Hier wird nichts nachgerechnet: gelesen
 * wird dasselbe Feld, das der Core beim Auslegen geschrieben hat.
 */
function _fussOffset(w, sg) {
  const au = sg.anker_unten || (sg.z0_mm === 0 ? "bodenblech" : "spannplatte");
  return au === "bodenblech" ? ((w.prestress && w.prestress.rod_fuss_offset_mm) || 0) : 0;
}

/**
 * Oberkanten der einzelnen Stangen eines Segments (letzter Wert = Segmentende).
 *
 * Quelle ist die KANONISCHE Stueckliste des Segments (`stuecke`, [Z-2]/[Z-3]): die
 * Kopplungshoehen sind deren Kumulativsummen. Weil die Stuecke echte, unterschiedliche
 * Standardlaengen sein koennen, gibt es hier bewusst keine Rechnung „z0 + j·rod" mehr —
 * sonst entstuende ein zweites Stueckmodell neben dem Core ([P-6]). Alt-Bundles ohne
 * `stuecke` behalten die gleichmaessige Aufteilung ueber eine Pauschallaenge.
 *
 * ACHTUNG — das sind KOPPLUNGSHOEHEN, keine Zeichengeometrie: der letzte Wert ist
 * ausdruecklich das SEGMENTENDE und enthaelt deshalb den Ueberstand des Reststuecks
 * ([Z-6]) NICHT. Weil Σ`stuecke` = `bedarf_mm` = Segmenthoehe + Ueberstand ist, waere
 * ein Zeichnen bis zu diesem Wert um genau den Ueberstand zu kurz (und bei
 * `rod_rest_mm ≤ rod_overhang_mm` sogar null lang). Wer STUECKE zeichnet, nimmt
 * `stangenStuecke()`; wer Montageereignisse an Stoessen bildet, nimmt diese Funktion.
 */
export function stangenEnden(w, sg) {
  const out = [];
  // #128 Kumuliert wird ab dem realen STANGENBEGINN (Fussoffset [A-19]), nicht ab dem
  // Segmentfuss: die Stoesse liegen um genau den Offset hoeher — dieselbe Geometrie, aus der
  // der Core den Bedarf rechnet. Ohne gefuehrtes Katalogmass ist der Offset 0 (bit-genau).
  const fo = _fussOffset(w, sg);
  if (Array.isArray(sg.stuecke) && sg.stuecke.length) {
    let z = sg.z0_mm + fo;
    for (const st of sg.stuecke) { z += st.len_mm; out.push(z); }
    out[out.length - 1] = sg.z1_mm;           // Rundungsschutz: letztes Ende ist das Segmentende
    return out;
  }
  const rod = _rod(w), st = _stueck(w, sg);
  for (let j = 1; j < st; j++) out.push(sg.z0_mm + fo + j * rod);
  out.push(sg.z1_mm);
  return out;
}

/**
 * Gezeichnete Stuecke eines Segments in Wandkoordinaten ([D-4]/[Z-6]) — die EINE
 * Geometriequelle fuer jede Ansicht, die den Zuschnitt stueckweise zeigt (Modul 1,
 * Modul 5, Modul 7 und der zentrale Export).
 *
 * Jedes Stueck traegt seine reale Materiallaenge `len_mm` aus dem Wandelement und die
 * Spanne `z0_mm…z1_mm`, in der es zu zeichnen ist. Beim LETZTEN Stueck eines Segments
 * mit Spannstueck (Wandoberkante, seit 07.12.2026 auch unter einem Durchbruch) liegt
 * `z1_mm` um den Ueberstand [Z-6] UEBER der Steinkante: Spannplattendicke + Spannmutterhoehe
 * + Ueberstand fuer das Spannwerkzeug ([Z-8]), bei einer ungeschnitten verbauten
 * Standardlaenge zusaetzlich deren Mehrueberstand ([Z-9]). Das ist eingebautes Material
 * und wird deshalb dargestellt, nicht auf die Oberkante gekappt. Nach
 * unten bleibt der Rundungsschutz aus `stangenEnden()` erhalten (nie kuerzer als das
 * Segmentende).
 *
 * Ein Segment mit VORHANDENEM, aber LEEREM `stuecke` ist ein gemeldeter
 * Zuschnittkonflikt ([Z-6]: `reststueck_zu_lang`/`kein_ausgangsprodukt`) — dort gibt es
 * nichts zu zeichnen, und es wird auch nichts erfunden (keine Ersatzstange). Nur
 * Alt-Bundles OHNE das Feld fallen auf die gleichmaessige Aufteilung zurueck.
 *
 * @param {any} w @param {any} sg Segment
 * @returns {Array<{z0_mm:number,z1_mm:number,len_mm:number,art:string}>}
 */
export function stangenStuecke(w, sg) {
  const hat = Array.isArray(sg.stuecke);
  if (hat && !sg.stuecke.length) return [];
  const out = [];
  // #128 Gestapelt wird ab dem realen STANGENBEGINN ([A-19]): am Bodenblech eine halbe
  // Kopplungsmutterhoehe ueber dem Segmentfuss — dort, wo der gerechnete Bedarf beginnt.
  const fo = _fussOffset(w, sg);
  if (hat) {
    let z = sg.z0_mm + fo;
    const arten = sg.stuecke.map((_, i) => stueckArt(w, sg, i, i === sg.stuecke.length - 1));
    // T10: Typ der Baugruppe je Position (unten/Mitte/oben/Spannstueck) — dieselbe Ableitung wie
    // die Stueckliste (`stangenTypen`, sembla-bom.js).
    const typen = stangenTypen(arten);
    for (let i = 0; i < sg.stuecke.length; i++) {
      const st = sg.stuecke[i], letzter = i === sg.stuecke.length - 1;
      const ende = z + st.len_mm;
      out.push({ z0_mm: z, z1_mm: letzter ? Math.max(sg.z1_mm, ende) : ende,
        len_mm: st.len_mm, art: arten[i], typ: typen[i] });
      z = ende;
    }
    return out;
  }
  const enden = stangenEnden(w, sg);
  let z = sg.z0_mm + fo;
  for (let i = 0; i < enden.length; i++) {
    out.push({ z0_mm: z, z1_mm: enden[i], len_mm: enden[i] - z,
      art: stueckArt(w, sg, i, i === enden.length - 1) });
    z = enden[i];
  }
  return out;
}

/**
 * Art des i-ten Stangenstuecks eines Segments (`standard`/`sonder`/`rest`) aus den
 * kanonischen `stuecke` ([Z-2]/[Z-3]/[Z-6]).
 *
 * Hier — und nicht in den einzelnen Ausgaben — weil Modul 1, Modul 5 und Modul 7 die
 * Stuecke gleich einfaerben muessen ([D-4]). Alt-Bundles ohne `stuecke` behalten den
 * bisherigen Fallback: nur das LETZTE Stueck kann eine Sonderlaenge sein, ein Reststueck
 * wird nie erraten.
 * @param {any} w @param {any} sg Segment @param {number} i Stueckindex @param {boolean} letzter
 */
export function stueckArt(w, sg, i, letzter) {
  const st = Array.isArray(sg.stuecke) ? sg.stuecke[i] : null;
  if (st && st.art) return st.art;
  if (letzter && sg.letzte_stange_mm != null && Math.round(sg.letzte_stange_mm) !== Math.round(_rod(w))) return "sonder";
  return "standard";
}

/**
 * Sichtbare Stangenstuecke eines Segments bis zum aktuellen Montagestand.
 *
 * `echtMm` = reale Oberkante des zuletzt gesetzten Stuecks, `obenMm` = gezeichnete
 * Oberkante (kann den Ueberstand nach [A-9]/UEBERSTAND_MM enthalten). Der Ueberstand
 * wird dem LETZTEN wirklich gesetzten Stueck zugeschlagen — nie dem naechsten, das
 * noch nicht montiert ist. Alt-Bundles ohne `stuecke` liefern eine leere Liste; die
 * Zeichnung faellt dann auf die Einzellinie zurueck.
 *
 * Am ABGESCHLOSSENEN Segment ist `obenMm` das Segmentende; das reicht fuer das
 * Reststueck [Z-6] nicht, weil dessen Ueberstand oberhalb der Wandoberkante liegt und
 * eingebautes Material ist. Gezeichnet wird deshalb bis zur realen Materialoberkante,
 * wenn die hoeher liegt als die Montage-Darstellung ([D-4]: dieselbe Geometrie wie
 * `stangenStuecke()`).
 */
function _stueckeSicht(w, sg, echtMm, obenMm) {
  if (!Array.isArray(sg.stuecke) || !sg.stuecke.length) return [];
  const out = [];
  // #128 Auch der Montagestand stapelt ab dem realen Stangenbeginn ([A-19]) — dieselbe
  // Geometrie wie `stangenStuecke()`/`stangenEnden()`, sonst laege der Zwischenstand tiefer
  // als das fertige Blatt.
  const fo = _fussOffset(w, sg);
  let z = sg.z0_mm + fo, material = sg.z0_mm + fo;
  // T10: Typ der Baugruppe je Stueck — fuer die Legende des Baugruppenbilds (wie Modul 1/7).
  const typen = stangenTypen(sg.stuecke.map((_, i) => stueckArt(w, sg, i, i === sg.stuecke.length - 1)));
  for (let i = 0; i < sg.stuecke.length; i++) {
    const art = stueckArt(w, sg, i, i === sg.stuecke.length - 1);
    const z1 = z + sg.stuecke[i].len_mm;
    out.push({ z0_mm: z, z1_mm: Math.min(z1, echtMm), len_mm: sg.stuecke[i].len_mm, art, typ: typen[i] });
    z = z1; material = z1;
    if (z >= echtMm - 1e-9) break;
  }
  if (out.length) out[out.length - 1].z1_mm = Math.max(obenMm, material);
  return out;
}

/** Lokale Oberkante je Rasterspalte (Lagenzahl) — Wandkontur inkl. Staffelung. */
export function topLagen(w) {
  const G = _grid(w), L = _lagen(w), K = wandLagenKanten(w);
  const N = w.N_grid || Math.round(w.length_mm / G);
  const out = [];
  for (let k = 0; k < N; k++) {
    const xc = (k + 0.5) * G; let h = w.height_mm;
    for (const s of (w.steps || [])) { if (xc >= s.x0_mm && xc < s.x1_mm) { h = s.height_mm; break; } }
    // #136 Abgezaehlt wird an der kanonischen Kantenliste statt `round(h/course_mm)`: die
    // Staffelung liegt im 200-mm-Raster (Core-Normalisierung) und ergibt damit unveraendert
    // dieselbe Zahl, die volle Wandhoehe einer Wand MIT Ausgleichslage aber die reale
    // Reihenzahl inklusive der niedrigeren obersten Lage.
    out.push(Math.max(0, Math.min(L, _lagenBis(K, h))));
  }
  return out;
}

/**
 * Horizontale Abschnitte der TATSAECHLICH GEBAUTEN Wandoberkante ([A-1]/[D-4]).
 *
 * Faltet `topLagen()` zu maximalen Laeufen gleicher lokaler Oberkante — die kanonische
 * Ableitung fuer jede Ansicht, die den oberen Wandabschluss zeigt (Spannblech oben in der
 * technischen Zeichnung und in der 3D-Vorschau). Rasterspalten OHNE Wand (lokale
 * Oberkante 0, z. B. eine Aussparung ueber die volle Hoehe) liefern KEINEN Abschnitt:
 * dort steht nichts, worauf ein Blech liegen koennte — es entsteht eine echte Luecke
 * statt eines schwebenden Abschnitts.
 *
 * Die Summe der Abschnittslaengen ist konstruktionsbedingt `top_plate.laenge_mm` des
 * Rechenkerns (dort `occCols * GRID`), damit Darstellung und Mengen dieselbe fachliche
 * Kontur benutzen und nicht auseinanderlaufen koennen. REIN GEOMETRISCH: die Art des
 * oberen Anschlusses (`prestress.top_connection`) aendert die Kontur nicht und wird
 * hier bewusst nicht ausgewertet.
 *
 * @param {any} w Wandelement
 * @returns {Array<{x0_mm:number,x1_mm:number,hoehe_mm:number,lagen:number}>}
 */
export function oberkantenAbschnitte(w) {
  const G = _grid(w), K = wandLagenKanten(w), tl = topLagen(w);
  const out = [];
  for (let k = 0; k < tl.length; k++) {
    if (tl[k] <= 0) continue;
    const letzte = out[out.length - 1];
    if (letzte && letzte.lagen === tl[k] && letzte.x1_mm === k * G) letzte.x1_mm = (k + 1) * G;
    // #136 `hoehe_mm` ist die REALE Oberkante aus der Kantenliste, nicht `lagen x course_mm`.
    else out.push({ x0_mm: k * G, x1_mm: (k + 1) * G,
      hoehe_mm: lagenOberkanteMm(w, tl[k], K), lagen: tl[k] });
  }
  return out;
}

// ---------------------------------------------------------------- Ereignisse

/**
 * Alle Montageereignisse der Wand, aufsteigend nach Hoehe.
 *
 * Ereignisarten:
 *   `fuss`      — Segmentbeginn auf dem Bodenblech (erste Gewindestange),
 *   `neustart`  — Segmentbeginn oberhalb des Bodens (Spannplatte, neue Stange),
 *   `kopplung`  — Stangenstoss innerhalb eines Segments,
 *   `abschluss` — Segmentende (Spannblech oben an der Wandoberkante oder Spannplatte).
 *
 * Ereignisse gleicher Art auf gleicher Hoehe werden zu EINEM Ereignis mit allen
 * betroffenen Straengen zusammengefasst; jeder Strang bleibt einzeln sichtbar.
 * `reihe_vor` = Zahl der vollstaendig darunterliegenden Steinreihen
 * (`floor(z/COURSE)`): das Ereignis liegt NACH dieser Reihe und VOR der naechsten.
 * @param {any} w Wandelement
 */
export function montageEreignisse(w) {
  // #136 `reihe_vor` zaehlt die vollstaendig darunterliegenden Reihen an der kanonischen
  // Kantenliste ab — fuer eine reine 200-mm-Wand identisch zu `floor(z/200)`.
  const K = wandLagenKanten(w);
  const roh = [];
  for (const col of (w.tension_columns || [])) {
    for (const sg of _segmente(w, col)) {
      const st = _stueck(w, sg);
      const ankerU = sg.anker_unten || (sg.z0_mm === 0 ? "bodenblech" : "spannplatte");
      const ankerO = sg.anker_oben || "spannplatte";
      roh.push({ art: ankerU === "bodenblech" ? "fuss" : "neustart", z_mm: sg.z0_mm, col, sg, anker: ankerU });
      for (const [i, z] of stangenEnden(w, sg).slice(0, -1).entries())
        roh.push({ art: "kopplung", z_mm: z, col, sg, stange_nr: i + 1, anker: "kopplungsmutter" });
      roh.push({ art: "abschluss", z_mm: sg.z1_mm, col, sg, anker: ankerO });
    }
  }
  /** @type {Map<string, any>} */
  const map = new Map();
  for (const r of roh) {
    const key = r.art + "@" + r.z_mm;
    let e = map.get(key);
    if (!e) { e = { art: r.art, z_mm: r.z_mm, reihe_vor: _lagenBis(K, r.z_mm), straenge: [] }; map.set(key, e); }
    e.straenge.push({
      k: r.col.k, x_mm: r.col.x_mm, anker: r.anker, stange_nr: r.stange_nr || null,
      seg_z0_mm: r.sg.z0_mm, seg_z1_mm: r.sg.z1_mm, stangen: _stueck(w, r.sg),
      letzte_stange_mm: r.sg.letzte_stange_mm != null ? r.sg.letzte_stange_mm : null,
    });
  }
  const evs = [...map.values()].sort((a, b) => (a.z_mm - b.z_mm) || (ART_RANG[a.art] - ART_RANG[b.art]));
  for (const e of evs) {
    e.straenge.sort((p, q) => p.x_mm - q.x_mm);
    Object.assign(e, _ereignisTexte(e));
  }
  return evs;
}

/** Titel + erklaerender Text eines Ereignisses (nennt Hoehe und alle Straenge). */
function _ereignisTexte(e) {
  const n = e.straenge.length;
  const xs = e.straenge.map(s => posCm(s.x_mm)).join(", ");
  const h = posCm(e.z_mm);
  const straenge = n === 1 ? "1 Strang" : n + " Stränge";
  if (e.art === "fuss") {
    return {
      titel: "Spannblech unten und erste Gewindestangen",
      text: `<b>Spannblech unten</b> (10 mm, in Modulen) auf Höhe ${h} verlegen und ausrichten. An `
        + `${straenge} je eine <b>Sechskantschraube von unten</b> und eine <b>Kopplungsmutter oben</b> `
        + `setzen, dann die erste <b>Gewindestange</b> einschrauben. Strangpositionen x = ${xs}.`,
    };
  }
  if (e.art === "neustart") {
    return {
      titel: "Neue Gewindestange ansetzen auf " + h,
      text: `Auf ${h} je Strang eine <b>Spannplatte</b> auf die Steinkante legen und eine <b>neue `
        + `Gewindestange</b> ansetzen (Segmentbeginn über Öffnung/Aussparung). ${straenge} · x = ${xs}.`,
    };
  }
  if (e.art === "kopplung") {
    return {
      titel: "Kopplung auf " + h,
      text: `Auf ${h} — also nach Reihe ${e.reihe_vor} und <b>vor</b> Reihe ${e.reihe_vor + 1} — die `
        + `Gewindestangen mit <b>Kopplungsmuttern</b> verlängern und handfest sichern `
        + `(Zwischenspannpunkt, Lagesicherung). ${straenge} · x = ${xs}.`,
    };
  }
  const kopf = e.straenge.filter(s => s.anker === "kopfblech");
  const platte = e.straenge.filter(s => s.anker !== "kopfblech");
  const teile = [];
  if (kopf.length) teile.push(`<b>Spannblech oben</b> (10 mm, in Modulen) auflegen und die <b>Spannmuttern</b> `
    + `anziehen (Endvorspannung) — x = ${kopf.map(s => posCm(s.x_mm)).join(", ")}`);
  if (platte.length) teile.push(`je Strang die <b>Spannplatte</b> auf die obere Steinkante legen und die `
    + `<b>Spannmutter</b> anziehen — x = ${platte.map(s => posCm(s.x_mm)).join(", ")}`);
  return {
    titel: "Oberer Abschluss auf " + h,
    text: `Oberkante ${h} erreicht (${straenge}): ` + teile.join("; ") + ".",
  };
}

// -------------------------------------------------------------- Abschnitte

/**
 * Baugruppenabschnitte: je Abschnitt die Ereignisse einer Ankerreihe und der
 * anschliessend zu montierende Steinreihenbereich.
 *
 * Regeln:
 *   * Ereignisse derselben Ankerreihe bilden EINEN Abschnitt (keine unnoetigen
 *     Seiten); jede Hoehe und jeder Strang bleibt darin einzeln sichtbar.
 *   * Ein Abschnitt beginnt mit seinen Ereignissen und endet vor den Ereignissen
 *     des naechsten Abschnitts.
 *   * Ereignisgruppen ohne eigene Steinreihen (typisch: oberer Abschluss nach der
 *     letzten Reihe) erzeugen KEINEN eigenen Abschnitt, sondern gehen sichtbar in
 *     den letzten Abschnitt ein.
 *   * Die Reihenbereiche decken 1..w.lagen lueckenlos und ohne Ueberlappung ab.
 * @param {any} w Wandelement
 */
export function montageAbschnitte(w) {
  const lagen = _lagen(w);
  const evs = montageEreignisse(w);
  // 1) nach Ankerreihe gruppieren (Ereignisse sind nach Hoehe sortiert, also auch nach Ankerreihe)
  const gruppen = [];
  for (const e of evs) {
    const g = gruppen[gruppen.length - 1];
    if (g && g.anker === e.reihe_vor) g.ereignisse.push(e);
    else gruppen.push({ anker: e.reihe_vor, ereignisse: [e] });
  }
  // 2) Reihenbereiche zuordnen — lueckenlos, ohne leere Abschnitte
  const abschnitte = []; let cursor = 1; let offen = [];
  gruppen.forEach((g, i) => {
    const bis = (i + 1 < gruppen.length) ? gruppen[i + 1].anker : lagen;
    const von = cursor;
    const ereignisse = offen.concat(g.ereignisse); offen = [];
    if (bis < von) {                                  // keine eigenen Reihen -> nicht als Seite fuehren
      if (abschnitte.length) abschnitte[abschnitte.length - 1].ereignisse.push(...ereignisse);
      else offen = ereignisse;                        // ganz unten: dem ersten Abschnitt voranstellen
      return;
    }
    abschnitte.push({ anker_reihe: g.anker, ereignisse, reihen: { von, bis } });
    cursor = bis + 1;
  });
  if (offen.length && abschnitte.length) abschnitte[0].ereignisse.unshift(...offen);
  // 3) Kennwerte je Abschnitt (Straenge, Hoehen, Titel)
  const C = _course(w), K = wandLagenKanten(w);
  abschnitte.forEach((ab, i) => {
    ab.art = "abschnitt";
    ab.nr = i + 1;
    // #136 Fuss und Kopf des Reihenbereichs sind REALE Kanten aus der Kantenliste.
    ab.z_von_mm = lagenOberkanteMm(w, ab.reihen.von - 1, K);
    ab.z_bis_mm = lagenOberkanteMm(w, ab.reihen.bis, K);
    ab.straenge = _strangZustand(w, ab);
    const weiter = ab.straenge.filter(s => !s.abgeschlossen);
    ab.stange_oberkante_mm = Math.max(ab.z_bis_mm, ...ab.straenge.map(s => s.zeichen_oben_mm));
    ab.stange_weiter_mm = weiter.length ? Math.max(...weiter.map(s => s.zeichen_oben_mm)) : null;
    ab.reihen_text = ab.reihen.von === ab.reihen.bis ? "Reihe " + ab.reihen.von : "Reihen " + ab.reihen.von + "–" + ab.reihen.bis;
    ab.titel = "Abschnitt " + ab.nr + " · " + ab.ereignisse[0].titel;
  });
  // 4) Schnitt 0 ([A-9]) additiv voranstellen — die bestehenden Abschnitte bleiben unveraendert
  const s0 = _schnittNull(w, evs);
  if (s0) abschnitte.unshift(s0);
  // 5) globaler Massstab/Viewport fuer ALLE Baugruppenbilder (auch Schnitt 0)
  const zTop = Math.max(w.height_mm, C, ...abschnitte.map(a => a.stange_oberkante_mm));
  abschnitte.forEach(ab => { ab.z_top_mm = zTop; });
  return abschnitte;
}

/**
 * Schnitt 0 nach [A-9]: steinfreie Fuss-Baugruppe (Bodenblech/Grundplatte + erste
 * Gewindestangen) als zusaetzliche, vorgelagerte Darstellung.
 *
 * Streng additiv: die Fussereignisse bleiben zusaetzlich in ihrem regulaeren
 * Abschnitt; hier werden dieselben Ereignisobjekte nur ein weiteres Mal gezeigt.
 * Ohne Fussereignis (kein Segment auf dem Bodenblech) entsteht KEIN Schnitt 0 und
 * damit keine leere Seite (sicherer Leerfall, [P-9]).
 * @param {any} w @param {any[]} evs Ereignisse aus montageEreignisse()
 */
function _schnittNull(w, evs) {
  const fuss = evs.filter(e => e.art === "fuss");
  if (!fuss.length) return null;
  const straenge = _fussZustand(w);
  if (!straenge.length) return null;
  return {
    art: "schnitt0", nr: 0, anker_reihe: 0,
    ereignisse: fuss,                               // dieselben Objekte, nicht verschoben
    reihen: { von: 1, bis: 0 },                     // leerer Bereich = keine Steinreihen
    z_von_mm: 0, z_bis_mm: 0,
    straenge,
    stange_oberkante_mm: Math.max(0, ...straenge.map(s => s.zeichen_oben_mm)),
    stange_weiter_mm: null,
    reihen_text: "ohne Steinreihen",
    titel: "Schnitt 0 · Spannblech unten und erste Gewindestangen",
  };
}

/**
 * Strangzustand des Schnitts 0: je Segment auf dem Bodenblech nur die ERSTE
 * Gewindestange, bis zu ihrer ersten Kopplungs- bzw. Segmentoberkante. Noch keine
 * Kopplungsmutter gesetzt; oben abgeschlossen nur, wenn das Segment aus genau
 * einer Stange besteht.
 */
function _fussZustand(w) {
  const out = [];
  for (const col of (w.tension_columns || [])) {
    for (const sg of _segmente(w, col)) {
      const ankerU = sg.anker_unten || (sg.z0_mm === 0 ? "bodenblech" : "spannplatte");
      if (ankerU !== "bodenblech") continue;
      const enden = stangenEnden(w, sg);
      const eins = enden.length === 1;                // einzige Stange = zugleich Segmentende
      out.push({
        k: col.k, x_mm: col.x_mm,
        z_unten_mm: sg.z0_mm, seg_z1_mm: sg.z1_mm,
        z_oben_real_mm: enden[0], zeichen_oben_mm: enden[0], abgeschlossen: eins,
        anker_unten: ankerU, anker_oben: sg.anker_oben || "spannplatte",
        stangen: _stueck(w, sg), kopplungen_mm: [],
        stuecke_sicht: _stueckeSicht(w, sg, enden[0], enden[0]),
      });
    }
  }
  return out.sort((a, b) => a.x_mm - b.x_mm);
}

/** Schluessel eines Segments (Strang + Segmentgrenzen) — verbindet Ereignis und Zeichnung. */
const _segKey = (k, z0, z1) => k + ":" + z0 + "-" + z1;

/**
 * Zustand der Vorspannstraenge in einem Abschnitt — je Segment, das Reihen dieses
 * Abschnitts belegt oder in einem seiner Ereignisse vorkommt.
 *
 * `abgeschlossen` ist genau dann wahr, wenn das Abschluss-Ereignis des Segments in
 * DIESEM Abschnitt liegt — dann wird die Stange bis zur Segmentoberkante mit
 * Spannblech oben/Spannplatte gezeichnet. Andernfalls laeuft die Stange weiter und wird
 * sichtbar ueber die letzte dargestellte Steinreihe hinaus gezeichnet
 * (offenes Stangenende, Kopplung folgt).
 */
function _strangZustand(w, ab) {
  const zVon = ab.z_von_mm, zBis = ab.z_bis_mm;
  const beteiligt = new Map();                       // segKey -> {abschluss:boolean}
  for (const e of ab.ereignisse) for (const st of e.straenge) {
    const key = _segKey(st.k, st.seg_z0_mm, st.seg_z1_mm);
    const v = beteiligt.get(key) || { abschluss: false };
    if (e.art === "abschluss") v.abschluss = true;
    beteiligt.set(key, v);
  }
  const out = [];
  for (const col of (w.tension_columns || [])) {
    for (const sg of _segmente(w, col)) {
      const key = _segKey(col.k, sg.z0_mm, sg.z1_mm);
      const bet = beteiligt.get(key);
      const belegt = sg.z0_mm < zBis && sg.z1_mm > zVon;
      if (!belegt && !bet) continue;
      const enden = stangenEnden(w, sg);
      const abgeschlossen = !!(bet && bet.abschluss);
      const echt = abgeschlossen ? sg.z1_mm : (enden.find(z => z >= zBis) != null ? enden.find(z => z >= zBis) : sg.z1_mm);
      // Am abgeschlossenen Segment ist die gezeichnete Oberkante die MATERIALoberkante: das
      // Reststueck ragt um den Ueberstand ueber das Segmentende ([Z-6]) und ist eingebautes
      // Material. Für Zwischenstände bleibt der reine Darstellungsüberstand maßgebend.
      const stuecke = abgeschlossen ? stangenStuecke(w, sg) : [];
      const materialOben = stuecke.length ? stuecke[stuecke.length - 1].z1_mm : sg.z1_mm;
      const oben = abgeschlossen ? materialOben : Math.max(echt, zBis + UEBERSTAND_MM);
      out.push({
        k: col.k, x_mm: col.x_mm,
        z_unten_mm: sg.z0_mm, seg_z1_mm: sg.z1_mm,
        z_oben_real_mm: echt, zeichen_oben_mm: oben, abgeschlossen,
        anker_unten: sg.anker_unten || (sg.z0_mm === 0 ? "bodenblech" : "spannplatte"),
        anker_oben: sg.anker_oben || "spannplatte",
        stangen: _stueck(w, sg),
        // bereits gesetzte Kopplungsmuttern = Stangenstoesse unterhalb der aktuellen Oberkante
        kopplungen_mm: enden.slice(0, -1).filter(z => z < echt),
        // reale Stuecke bis zum Montagestand — Zeichenfeedback des Zuschnitts ([D-4])
        stuecke_sicht: _stueckeSicht(w, sg, echt, oben),
      });
    }
  }
  return out.sort((a, b) => a.x_mm - b.x_mm);
}

// ------------------------------------------------------------ Zeichenbausteine

// Stangenfarben kommen aus STUECK_FARBE ([D-4]) — kein zweiter Farbschluessel.
// `platte` ist bewusst NICHT mehr die Sonderzuschnittsfarbe: die Spannplatte ist ein
// Bauteil, kein Zuschnitt, und darf mit ihm nicht verwechselt werden.
const FARBE = {
  i3: "#cfd3d8", i2: "#bcc2c9", stein_rand: "#7d848c",
  fertig: "#e9ebee", fertig_rand: "#c3c8cf",
  stange: STUECK_FARBE.standard, stange_sonder: STUECK_FARBE.sonder, stange_rest: STUECK_FARBE.rest,
  stahl: "#5b6673", stahl_rand: "#3a4350",
  platte: SPANN_FARBE.platte, mutter: SPANN_FARBE.mutter, kontur: "#13202e",
  raster: "#8a93a0", oeffnung: OEFFNUNG_FARBE, text: "#6b7682",
  // Ereignishoehen (gestrichelte Linien) behalten das bisherige Orange — sie sind keine Oeffnung.
  ereignis: "#c9461c",
};

/**
 * Bodenblech als REALE TEILFOLGE zeichnen — EIN Zeichenweg fuer alle Ausgaben ([D-4]).
 *
 * Genutzt vom Baugruppenbild und vom Wandueberblick (Modul 5) UND von der technischen
 * Zeichnung (Modul 7, per Import). Damit koennen Teilgrenzen und Stosspositionen
 * zwischen den Modulen nicht auseinanderlaufen; eine modul-eigene Blechzeichnung waere
 * genau die zweite Wahrheit, die [A-1]/[D-4] ausschliessen.
 *
 * Getragen wird die Unterscheidung Standardteil/Sonderzuschnitt von der Kennfarbe
 * `BLECH_SONDER`: seit 08.12.2026 (Felix Bauroth, [A-10]) ist der Sonderzuschnitt ROT GEFUELLT
 * mit rotem Rand (vorher orange wie der Stangenzuschnitt), OHNE Schraffur. Die frueher zusaetzlich gezeichneten
 * senkrechten Schraffurstriche sind nach dem AGW-Termin vom 2026-09-28 entfallen (von Tibor
 * freigegeben). Bewusst in Kauf genommen: im Schwarz-Weiss-Ausdruck ist
 * der Sonderzuschnitt damit nicht mehr vom Standardteil zu unterscheiden; die Plaene gehen
 * in Farbe heraus. Die weisse Stossmarke zwischen den Teilen bleibt unveraendert.
 *
 * Das 2-mm-Spiel zwischen den realen Bauteilen wird BEWUSST NICHT gezeichnet — bei
 * 1:50 waeren das 0,04 mm Papier: als Luecke unsichtbar, als Mass irrefuehrend. Der
 * Stoss ist eine Linie, keine Luecke.
 *
 * @param {any} w Wandelement
 * @param {(x:number)=>number} X Weltkoordinate x (mm) -> Zeichenkoordinate
 * @param {(z:number)=>number} Y Weltkoordinate z (mm) -> Zeichenkoordinate
 * @param {number} sc Massstabsfaktor (Zeichenkoordinaten je mm)
 * @param {number} bth Blechdicke in Zeichenkoordinaten
 * @param {{n?:(v:number)=>any,rand?:number,stoss?:number}} [opts]
 *        `n` = Zahlenformatierer des aufrufenden Moduls (Modul 7 rundet auf Papier-mm),
 *        `rand`/`stoss` = Strichstaerken in Zeichenkoordinaten.
 */
export function bodenblechSvg(w, X, Y, sc, bth, opts = {}) {
  const n = opts.n || (v => v);
  const rand = opts.rand != null ? opts.rand : 0.6;
  const sStoss = opts.stoss != null ? opts.stoss : Math.max(0.8, rand * 2.2);
  const y0 = Y(0);
  let s = "";
  for (const t of bodenblechTeile(w)) {
    // Linke Kante SPIEGELFEST: die Wandansicht von Modul 1 zeigt die Rueckseite mit
    // fallendem `X` ([D-4]/#91). Bei steigendem `X` ist `Math.min` bitgenau `X(t.x0_mm)`,
    // die Ausgaben von Modul 5 und Modul 7 bleiben also zeichengleich.
    const bw = t.raster_mm * sc;
    const x = Math.min(X(t.x0_mm), X(t.x0_mm + t.raster_mm));
    const sonder = t.art === "sonder";
    s += `<rect${sonder ? ` class="bbsonder"` : ""} x="${n(x)}" y="${n(y0)}" width="${n(bw)}" `
      + `height="${n(bth)}" fill="${sonder ? BLECH_SONDER.farbe : FARBE.stahl}" `
      + `stroke="${sonder ? BLECH_SONDER.farbe : FARBE.stahl_rand}" `
      + `stroke-width="${n(sonder ? rand * 1.6 : rand)}"/>`;
  }
  // Stossfugen an den KUMULIERTEN Rastermassen — WEISS und genau blechhoch (#91).
  // Sie liegen vollstaendig IM Blechstreifen (Oberkante `y0` bis Unterkante `y0 + bth`):
  // die frueher nach unten herausgezogene Marke in Konturfarbe las sich wie ein eigenes
  // Bauteil oder eine Fuge UNTER dem Blech statt wie eine Teilgrenze DARIN. Weiss steht
  // auf dem stahlfarbenen Streifen und traegt die Marke auch im Schwarz-Weiss-Ausdruck.
  for (const xm of bodenblechStoesse(w))
    s += `<line x1="${n(X(xm))}" y1="${n(y0)}" x2="${n(X(xm))}" y2="${n(y0 + bth)}" `
      + `stroke="${BLECHSTOSS.farbe}" stroke-width="${n(sStoss)}"/>`;
  // [A-28]/[A-29]/#138 Die kanonischen AUSSPARUNGEN — massstaeblich ueber ihre ganze Laenge und
  // mit einem eigenen, vom Blechstoss klar verschiedenen Symbol: ein gestrichelter UMRISS im
  // Blechstreifen mit Kreuz darin, wo gar kein Blech liegt. Der Stoss bleibt die schmale weisse
  // Linie zwischen zwei Blechen; hier steht kein Blech, das man teilen koennte. Gezeichnet wird
  // allein `base_plate.aussparungen` aus dem Rechenkern — ohne Aussparungen entsteht nichts,
  // und die Ausgabe bleibt bit-genau die bisherige.
  // [A-32] Seit R03 nur noch die Teile ohne jedes Blech — unter einer Verzahnungskuerzung liegt
  // das Blech der Partnerwand und steht unten mit eigenem Symbol.
  for (const lu of bodenblechLeereLuecken(w)) {
    const bw = (lu.x1_mm - lu.x0_mm) * sc;
    const x = Math.min(X(lu.x0_mm), X(lu.x1_mm));
    const d = Math.max(1.2, bth * 0.45);
    s += `<rect class="bbaus" x="${n(x)}" y="${n(y0)}" width="${n(bw)}" height="${n(bth)}" `
      + `fill="none" stroke="${AUSSPARUNG.farbe}" stroke-width="${n(rand * 1.6)}" `
      + `stroke-dasharray="${n(d)} ${n(d)}"/>`;
    s += `<line x1="${n(x)}" y1="${n(y0)}" x2="${n(x + bw)}" y2="${n(y0 + bth)}" `
      + `stroke="${AUSSPARUNG.farbe}" stroke-width="${n(rand * 1.2)}"/>`;
    s += `<line x1="${n(x)}" y1="${n(y0 + bth)}" x2="${n(x + bw)}" y2="${n(y0)}" `
      + `stroke="${AUSSPARUNG.farbe}" stroke-width="${n(rand * 1.2)}"/>`;
  }
  // [A-32] Unter einer Verzahnung am Wandende liegt das Bodenblech der PARTNERWAND: blass
  // stahlfarben mit gestricheltem Umriss, ohne Kreuz — keine Teilgrenze, keine eigene Position.
  // Ohne Kuerzung entsteht nichts; die Ausgabe bleibt bit-genau die bisherige.
  for (const vk of bodenblechVerzahnung(w)) {
    const bw = (vk.x1_mm - vk.x0_mm) * sc;
    const x = Math.min(X(vk.x0_mm), X(vk.x1_mm));
    const d = Math.max(1.2, bth * 0.45);
    s += `<rect class="bbpartner" x="${n(x)}" y="${n(y0)}" width="${n(bw)}" height="${n(bth)}" `
      + `fill="${FARBE.stahl}" fill-opacity="0.35" stroke="${PARTNERBLECH.farbe}" `
      + `stroke-width="${n(rand * 1.6)}" stroke-dasharray="${n(d)} ${n(d)}"/>`;
  }
  return s;
}

/**
 * AUSGLEICHSPUNKTE als Marken unter dem Bodenblech zeichnen ([A-20]…[A-24], #96/#97) —
 * EIN Zeichenweg fuer alle Ausgaben, die sie dauerhaft zeigen ([D-4]).
 *
 * Genutzt von der Wandansicht (Modul 1) UND von der technischen Zeichnung (Modul 7, per Import).
 * Modul 5 ruft sie ausdruecklich NICHT: Baugruppenbilder und Wandueberblick bleiben zeichengleich
 * (#97). Die Funktion liegt trotzdem hier, weil dieselbe Datei schon das Bodenblech zeichnet und
 * die Marke an dessen Unterkante haengt.
 *
 * MASSGEBEND ist allein `w.ausgleichspunkte` aus dem Rechenkern ([A-20]…[A-24]) — die Liste wird
 * GELESEN, nicht sortiert, nicht gefiltert und nicht nachgerechnet; `art` (`wandende`/
 * `blechstoss`/`auffuellung`/`manuell`) unterscheidet die Marke bewusst nicht: gezeichnet wird das
 * Bauteil, und es ist an jedem Punkt dasselbe. Eine leere Liste und ein Alt-Wandelement ohne das
 * Feld ergeben die LEERE Zeichenkette — es wird kein Punkt erfunden und keine leere Gruppe
 * ausgegeben.
 *
 * FORM: gefuelltes Dreieck mit der Spitze nach OBEN an der Blechunterkante (`Y(0) + bth`), der
 * Koerper vollstaendig DARUNTER — die klassische Auflagermarke. Das ist das NICHT FARBLICHE
 * Merkmal (#15): Blechstoss (weisse senkrechte Linie) und Sonderzuschnitt (orange Fuellung) liegen
 * beide IM Blechstreifen, das Einlegeblech ist ein OFFENES Profil auf einer Lagen-Oberkante. Diese Marke
 * ist als einzige gefuellt UND liegt als einzige ausserhalb und unterhalb des Blechs; sie bleibt
 * damit im Schwarz-Weiss-Ausdruck aufloesbar, Farbe kommt nur additiv dazu.
 *
 * Basisbreite und Hoehe sind FESTE SYMBOLMASSE aus `SPANN_MM` ([D-9]) und bewusst KEINE
 * Bauteilmasse: fuer das Ausgleichsblech liegen keine bestaetigten Abmessungen vor, und ein hier
 * gesetztes mm-Mass liesse sich als solches zurueckzulesen. Aus dem Symbol wird nichts abgeleitet —
 * insbesondere keine Menge (die entsteht nach [A-18] in `sembla-bom.js` aus der LAENGE der Liste).
 *
 * Die Signatur ist absichtlich die von `bodenblechSvg()`: beide zeichnen dieselbe Fusszone, und
 * beide Aufrufer halten diese Werte schon. Die Marke ist spiegelfest — sie ist symmetrisch um `x`,
 * die Rueckansicht von Modul 1 (fallendes `X`) zeigt sie also unveraendert.
 *
 * @param {any} w Wandelement
 * @param {(x:number)=>number} X Weltkoordinate x (mm) -> Zeichenkoordinate
 * @param {(z:number)=>number} Y Weltkoordinate z (mm) -> Zeichenkoordinate
 * @param {number} sc Massstabsfaktor (Zeichenkoordinaten je mm) — nur der Vollstaendigkeit der
 *        Fusszonen-Signatur wegen entgegengenommen; die Marke ist ein Symbol und skaliert mit `e`.
 * @param {number} bth Blechdicke in Zeichenkoordinaten
 * @param {{n?:(v:number)=>any,e?:number,breite?:number,hoehe?:number,farbe?:string,
 *          klasse?:string}} [opts]
 *        `e` = Zeichenkoordinaten je Papier-mm (`SPANN_EINHEIT`), `n` = Zahlenformatierer des
 *        aufrufenden Moduls.
 * @returns {string} SVG-Fragment (gefuellte Dreiecke) oder ""
 */
export function ausgleichspunktSvg(w, X, Y, sc, bth, opts = {}) {
  const punkte = (w && Array.isArray(w.ausgleichspunkte)) ? w.ausgleichspunkte : [];
  if (!punkte.length) return "";
  const n = opts.n || (v => v);
  const e = opts.e > 0 ? opts.e : 1;
  const b = (opts.breite != null ? opts.breite : SPANN_MM.ag_b * e) / 2;
  const h = opts.hoehe != null ? opts.hoehe : SPANN_MM.ag_h * e;
  const farbe = opts.farbe || AUSGLEICHSPUNKT.farbe;
  const kl = opts.klasse ? ` class="${opts.klasse}"` : "";
  // Bezugskante ist die UNTERKANTE des Blechs — dieselbe Zahl, mit der `bodenblechSvg()` seine
  // Rechtecke schliesst. Die Spitze beruehrt sie, der Koerper haengt darunter.
  const yo = Y(0) + bth;
  let s = "";
  for (const p of punkte) {
    const x = X(+p.x_mm);
    s += `<polygon${kl} points="${n(x)},${n(yo)} ${n(x - b)},${n(yo + h)} `
      + `${n(x + b)},${n(yo + h)}" fill="${farbe}"/>`;
  }
  return s;
}

/** Konturzug der Wand (Aussenkante inkl. Staffelung) als Punktliste in mm. */
function _konturPunkte(w) {
  // #136 Die lokale Oberkante kommt aus der kanonischen Kantenliste (`lagenOberkanteMm`);
  // eine Wand mit Ausgleichslage schliesst damit real oben ab, nicht auf dem 200er-Raster.
  const G = _grid(w), K = wandLagenKanten(w), tl = topLagen(w);
  const ok = n => lagenOberkanteMm(w, n, K);
  const pts = [[0, 0], [0, ok(tl[0])]];
  for (let k = 0; k < tl.length; k++) {
    pts.push([(k + 1) * G, ok(tl[k])]);
    if (k < tl.length - 1 && tl[k + 1] !== tl[k]) pts.push([(k + 1) * G, ok(tl[k + 1])]);
  }
  pts.push([w.length_mm, 0], [0, 0]);
  return pts;
}

/** Raender des Baugruppenbilds (viewBox-Einheiten) — `abschnittSvg`/`abschnittMasstab`. */
const AB_PAD = { l: 52, r: 34, t: 34, b: 26 };

/**
 * Massstab eines Baugruppenbilds (viewBox-Einheiten je mm) — die EINE Stelle, an der er
 * entsteht; `abschnittSvg()` rechnet damit, und Pruefungen lesen ihn hier statt ihn
 * nachzubauen (Vergleich der Bauteilmasse Modul 1/5/7, 2026-10-07).
 * @param {any} w @param {any} ab Abschnitt aus montageAbschnitte()
 * @param {number} [vbW] @param {number} [vbH]
 * @returns {number}
 */
export function abschnittMasstab(w, ab, vbW = 900, vbH = 430) {
  const C = _course(w), L = w.length_mm;
  // Massstab: global konstant ueber alle Baugruppenbilder ([A-9]); `z_top_mm` setzt
  // montageAbschnitte(). Fallback nur fuer direkt gebaute Abschnitte ohne dieses Feld.
  const zTop = ab.z_top_mm != null ? ab.z_top_mm : Math.max(ab.stange_oberkante_mm, ab.z_bis_mm, C);
  return Math.min((vbW - AB_PAD.l - AB_PAD.r) / L, (vbH - AB_PAD.t - AB_PAD.b) / zTop);
}

/**
 * Die realen Bauteilmasse der Spannkomponenten einer Wand, so wie sie die Zeichenbausteine
 * (`schraubeSvg`, `kopplungsmutterSvg`, `spannplatteSvg`, `mutterSvg`, `zwischenpunktSvg`)
 * erwarten — gelesen AUSSCHLIESSLICH aus `w.prestress` (dieselben Felder, die Modul 1 und
 * Modul 7 lesen). Fehlt ein Mass, steht dort 0 und der Baustein faellt auf sein Symbolmass
 * zurueck; erfunden wird keines.
 * @param {any} w Wandelement
 */
export function bauteilMasse(w) {
  const p = (w && w.prestress) || {};
  const v = (/** @type {string} */ f) => (p[f] > 0 ? +p[f] : 0);
  const kuH = 2 * v("rod_fuss_offset_mm"), kuSw = v("kupplung_sw_mm");
  const smH = v("spannmutter_h_mm"), smSw = v("spannmutter_sw_mm");
  return {
    kupplung: { hoehe_mm: kuH, sw_mm: kuSw },
    schraube: { hoehe_mm: kuH, sw_mm: v("senkkopf_sw_mm"), d_mm: v("senkkopf_d_mm") },
    spannplatte: { dicke_mm: v("rod_kopf_zuschlag_mm"), breite_mm: v("spannplatte_b_mm"),
      mutter_h_mm: smH, mutter_sw_mm: smSw },
    spannmutter: { hoehe_mm: smH, sw_mm: smSw },
    einlegeblech: { breite_mm: v("einlegeblech_b_mm"), mutter_h_mm: v("zp_mutter_h_mm"),
      mutter_sw_mm: v("zp_mutter_sw_mm") },
  };
}

/**
 * Baugruppenbild eines Abschnitts (reines SVG-Innere, mm-basiert).
 * Zeigt: bereits montierte Reihen (blass), die Reihen dieses Abschnitts mit
 * Nummern, Bodenblech/Spannblech oben/Spannplatten, die Gewindestangen mit
 * Positionsangabe und die Ereignishoehen.
 * @param {any} w @param {any} ab Abschnitt aus montageAbschnitte()
 * @param {number} [vbW] @param {number} [vbH]
 * @param {{stangen_laengen_mm?:number[]}} [opts] Standardlaengen des Katalogs fuer die
 *   Stangenfarbe ([D-4], `stangenFarbFolge`); ohne Angabe gilt die Auswahl der Wand.
 */
export function abschnittSvg(w, ab, vbW = 900, vbH = 430, opts = {}) {
  const C = _course(w), G = _grid(w), L = w.length_mm;
  const folge = stangenFarbFolge(w, opts && opts.stangen_laengen_mm);
  // #136 Jede Reihenhoehe und jede Reihenkante kommt aus der kanonischen Kantenliste. Die
  // obere Ausgleichslage erscheint dadurch als GENAU EINE eigene, real niedrigere oberste
  // Reihe mit fortlaufender Nummer — es gibt keine 200-mm-Ersatzgeometrie mehr.
  const K = wandLagenKanten(w);
  const ok = n => lagenOberkanteMm(w, n, K);
  const kante = li => K[li] || { unterkante_mm: 0, oberkante_mm: 0, hoehe_mm: 0 };
  const padL = AB_PAD.l, padR = AB_PAD.r, padT = AB_PAD.t;
  const zTop = ab.z_top_mm != null ? ab.z_top_mm : Math.max(ab.stange_oberkante_mm, ab.z_bis_mm, C);
  const sc = abschnittMasstab(w, ab, vbW, vbH);
  const yBase = padT + zTop * sc;
  const X = x => padL + x * sc, Y = z => yBase - z * sc;
  const li0 = ab.reihen.von - 1, li1 = ab.reihen.bis - 1;
  let s = "";

  // bereits montierte Reihen (Orientierung, blass)
  for (const c of (w.courses || [])) {
    if (c.lage >= li0) continue;
    const kc = kante(c.lage);
    for (const st of c.stones)
      s += `<rect x="${X(st.x0)}" y="${Y(kc.oberkante_mm)}" width="${(st.x1 - st.x0) * sc}" height="${kc.hoehe_mm * sc}" `
        + `fill="${FARBE.fertig}" stroke="${FARBE.fertig_rand}" stroke-width="0.6"/>`;
  }
  // Reihen dieses Abschnitts
  for (const c of (w.courses || [])) {
    if (c.lage < li0 || c.lage > li1) continue;
    const kc = kante(c.lage);
    for (const st of c.stones) {
      const bw = (st.x1 - st.x0) * sc;
      s += `<rect x="${X(st.x0)}" y="${Y(kc.oberkante_mm)}" width="${bw}" height="${kc.hoehe_mm * sc}" `
        + `fill="${st.type === "i3" ? FARBE.i3 : FARBE.i2}" stroke="${FARBE.stein_rand}" stroke-width="1.1"/>`;
      if (bw > 24) s += `<text x="${X((st.x0 + st.x1) / 2)}" y="${Y(kc.unterkante_mm) - kc.hoehe_mm * sc / 2 + 3.5}" `
        + `font-size="9.5" fill="#5b6670" text-anchor="middle">${st.type}</text>`;
    }
    // Reihennummer (durchgehende Nummerierung, 1-basiert)
    const yc = Y(kc.unterkante_mm) - kc.hoehe_mm * sc / 2 + 3.5;
    s += `<text x="${X(0) - 8}" y="${yc}" font-size="10" font-weight="600" fill="#46505e" text-anchor="end">${c.lage + 1}</text>`;
  }
  // Öffnungen im dargestellten Bereich
  for (const o of (w.openings || [])) {
    if (o.l1 <= 0 || o.l0 > li1) continue;
    const oy1 = Math.min(o.l1, li1 + 1), ox = X(o.g0 * G), ow = (o.g1 - o.g0) * G * sc;
    s += `<rect x="${ox}" y="${Y(ok(oy1))}" width="${ow}" height="${(ok(oy1) - ok(o.l0)) * sc}" fill="#fff" `
      + `stroke="${FARBE.oeffnung}" stroke-width="1.2" stroke-dasharray="5 4"/>`;
    if (ow > 46) s += `<text x="${ox + ow / 2}" y="${Y(ok(o.l0)) - 6}" font-size="9.5" fill="${FARBE.oeffnung}" `
      + `text-anchor="middle">${o.art === "fenster" ? "Fenster" : o.art === "durchbruch" ? "Durchbruch" : "Tür"}</text>`;
  }
  // Wandkontur (Staffelung sichtbar) — in Schnitt 0 nicht: dort nur die Fuss-Baugruppe ([A-9])
  if (ab.art !== "schnitt0")
    s += `<polyline points="${_konturPunkte(w).map(p => X(p[0]) + "," + Y(Math.min(p[1], zTop))).join(" ")}" `
      + `fill="none" stroke="${FARBE.kontur}" stroke-width="1.2" stroke-opacity="0.55"/>`;
  // Bodenblech als reale Teilfolge mit Stoessen ([A-10]/[A-11]/[A-12]) — gezeichnet
  // ueber den gemeinsamen `bodenblechSvg()`, also identisch zu Wandueberblick und
  // technischer Zeichnung. Alt-Wandelemente ohne `base_plate.teile` ergeben dort
  // genau ein Teil ueber die volle Laenge und damit die bisherige Vollplatte.
  const bth = Math.max(3, 15 * sc);
  s += bodenblechSvg(w, X, Y, sc, bth, { rand: 0.6 });

  // Abschnitte Spannblech oben der in diesem Abschnitt abgeschlossenen Straenge
  for (const e of ab.ereignisse) {
    if (e.art !== "abschluss") continue;
    const kopf = e.straenge.filter(x => x.anker === "kopfblech");
    if (!kopf.length) continue;
    const x0 = Math.max(0, Math.min(...kopf.map(x => x.x_mm)) - G / 2);
    const x1 = Math.min(L, Math.max(...kopf.map(x => x.x_mm)) + G / 2);
    s += `<rect x="${X(x0)}" y="${Y(e.z_mm) - bth}" width="${(x1 - x0) * sc}" height="${bth}" `
      + `fill="${FARBE.stahl}" stroke="${FARBE.stahl_rand}" stroke-width="0.5"/>`;
  }

  // Spannkomponenten und Gewindestangen — seit 2026-10-07 mit DENSELBEN Bausteinen und
  // DENSELBEN Bauteilmassen wie die Wandansicht (Modul 1) und das Blatt (Modul 7): Schraube
  // am Fuss mit aufliegender Kopplungsmutter ([A-19]), Kopplungsmutter am Stoss, Spannplatte
  // samt Spannmutter ([A-3]), Spannmutter unter dem Spannblech oben, Einlegeblech samt Mutter
  // ([A-14]/[A-16]). Bis dahin standen hier eigene Altformen (Kreis, 9 x 6-Rechteck, flacher
  // Balken) in festen Bildeinheiten — dasselbe Bauteil sah in Modul 5 anders aus als in
  // Modul 1/7 ([D-4]/[D-9], benannter Nachziehpunkt [P-6] aus #106/#110).
  // Masstaeblich (× `sc`) ist jedes Teil, dessen Katalogmass am Wandelement steht; fehlt es,
  // gilt das Symbolmass der Bausteine in `SPANN_EINHEIT.montage`.
  // Reihenfolge wie in Modul 1/7 (#106/#112): Anker hinten, dann Einlegebleche, dann
  // Kopplungsmuttern, die Gewindestangen ganz vorn; Positionsmarken zuletzt.
  const E = SPANN_EINHEIT.montage, M = bauteilMasse(w);
  // Sichtbarkeitsuntergrenze der Plattenbreite ([D-9]): ihr Zweck ist, dass die Platte nie
  // schmaler gezeichnet wird als die Mutter, die auf ihr sitzt. Das Baugruppenbild hat keinen
  // Papiermassstab, an dem die feste Symbol-Untergrenze haengen koennte — sie griffe hier schon
  // bei der realen 120-mm-Platte und machte sie breiter als in Modul 1/7. Untergrenze ist
  // deshalb die gezeichnete Breite der Spannmutter selbst (dieselbe Entscheidung wie dort).
  const plMin = _zylinderMass(E, M.spannmutter.sw_mm, sc, SPANN_MM.d);
  const PL = { ...M.spannplatte, min: plMin };
  const STANGE_SW = Math.max(SPANN_MM.rod_d_min * E, SPANN_MM.rod_d_mm * sc);
  let anker = "", vorn = "", stangen = "", marken = "";
  ab.straenge.forEach((st, i) => {
    const x = X(st.x_mm);
    // Stueckweise nach dem gemeinsamen Farbschluessel ([D-4]): Standardlaenge,
    // Sonderzuschnitt und Reststueck sind auch im Baugruppenbild unterscheidbar.
    // Alt-Bundles ohne `stuecke` fallen auf die Einzellinie zurueck.
    if (st.stuecke_sicht && st.stuecke_sicht.length) {
      for (const p of st.stuecke_sicht)
        stangen += `<line x1="${x}" y1="${Y(p.z0_mm)}" x2="${x}" y2="${Y(p.z1_mm)}" `
          + `stroke="${stueckFarbe(p.art, p.len_mm, folge)}" stroke-width="${STANGE_SW}"/>`;
    } else {
      stangen += `<line x1="${x}" y1="${Y(st.z_unten_mm)}" x2="${x}" y2="${Y(st.zeichen_oben_mm)}" `
        + `stroke="${FARBE.stange}" stroke-width="${STANGE_SW}"/>`;
    }
    // Fussanschluss
    if (st.anker_unten === "bodenblech") {
      anker += schraubeSvg(x, Y(st.z_unten_mm), E, bth, { ...M.schraube, sc });
      vorn += kopplungsmutterSvg(x, Y(st.z_unten_mm), E, { ...M.kupplung, auf: true, sc });
    } else anker += spannplatteSvg(x, Y(st.z_unten_mm), E, sc, PL);
    // Kopplungen in diesem Abschnitt
    for (const zk of st.kopplungen_mm)
      vorn += kopplungsmutterSvg(x, Y(zk), E, { ...M.kupplung, sc });
    // Kopf: abgeschlossen -> Platte/Mutter, sonst offenes Stangenende (ueberstehend)
    if (st.abgeschlossen) {
      if (st.anker_oben === "kopfblech")
        anker += mutterSvg(x, Y(st.seg_z1_mm), E, { ...M.spannmutter, auf: true, sc });
      else anker += spannplatteSvg(x, Y(st.seg_z1_mm), E, sc, PL);
    } else {
      marken += `<circle cx="${x}" cy="${Y(st.zeichen_oben_mm)}" r="2.2" fill="#fff" stroke="${FARBE.stange}" stroke-width="1.4"/>`;
    }
    // Positions-Chip (gestaffelt gegen Überlappung)
    const cy = Y(st.zeichen_oben_mm) - ((i % 2) ? 8 : 19);
    const lbl = posCm(st.x_mm).replace(" cm", "");
    marken += `<rect x="${x - 17}" y="${cy - 9}" width="34" height="11" rx="2" fill="${FARBE.stange}"/>`
      + `<text x="${x}" y="${cy - 0.8}" font-size="8" fill="#fff" text-anchor="middle">${lbl}</text>`;
  });
  // Einlegebleche ([A-14]): die WIRKSAMEN Punkte des Rechenkerns, soweit sie bis zur
  // Oberkante dieses Abschnitts montiert sind — an Straengen, die das Bild zeigt.
  const xs = new Set(ab.straenge.map(st => st.x_mm));
  const zp = (ab.art === "schnitt0" ? [] : wirksameZwischenpunkte(w))
    .filter(p => p.z_mm <= ab.z_bis_mm && xs.has(p.x_mm));
  let zsp = "";
  for (const p of zp)
    zsp += zwischenpunktSvg(X(p.x_mm), Y(p.z_mm), { e: E, ...M.einlegeblech, sc });
  // [A-33] Angedeutete Achse der Partnerwand (geteilter Spannpunkt): gestrichelt, blass, ohne
  // Anker — bis zur Oberkante der dargestellten Reihen. Schnitt 0 zeigt nur die Fussbaugruppe
  // dieser Wand und bleibt ohne.
  let angedeutet = "";
  if (ab.art !== "schnitt0") {
    const zBis = ok(li1 + 1);
    for (const a of angedeuteteAchsen(w)) {
      const z1 = Math.min(a.z1_mm, zBis);
      if (z1 > a.z0_mm) angedeutet += angedeuteteAchseSvg(X(a.x_mm), Y(a.z0_mm), Y(z1), STANGE_SW, { k: a.k });
    }
  }
  s += anker + (zsp ? `<g class="zsp">${zsp}</g>` : "") + angedeutet + vorn + stangen + marken;

  // Ereignishoehen als gestrichelte Linie mit Beschriftung
  for (const e of ab.ereignisse) {
    const y = Y(Math.min(e.z_mm, zTop));
    s += `<line x1="${X(0) - 6}" y1="${y}" x2="${X(L) + 6}" y2="${y}" stroke="${FARBE.ereignis}" `
      + `stroke-width="0.8" stroke-dasharray="4 3" stroke-opacity="0.75"/>`;
    const t = _kurzEreignis(e);
    s += `<rect x="${X(L) + 6 - (t.length * 4.6 + 6)}" y="${y - 12}" width="${t.length * 4.6 + 6}" height="10.5" fill="#fff" fill-opacity="0.85"/>`
      + `<text x="${X(L) + 4}" y="${y - 3.8}" font-size="8" fill="${FARBE.ereignis}" text-anchor="end">${t}</text>`;
  }

  // Zuschnitt-Legende — Teil des SVG, damit Vorschau (Modul 5) und Export garantiert
  // dasselbe Bild zeigen. Nur die Arten, die in DIESEM Abschnitt gezeichnet wurden;
  // ohne `stuecke` (Alt-Bundle) entfaellt sie ersatzlos ([D-4]).
  s += _zuschnittLegende(w, ab, padL, vbH - 6, folge, vbW - padR);

  // Kopfzeile
  if (ab.art === "schnitt0") {
    s += `<text x="${padL - 6}" y="14" font-size="11" fill="${FARBE.text}">`
      + `Schnitt 0 · Spannblech unten und erste Gewindestangen · ohne Steinreihen · `
      + `${ab.straenge.length} Vorspannstränge · Blick von vorne, x ab links · Raster 12,5 cm</text>`;
    s += `<text x="${padL - 6}" y="26" font-size="9" fill="${FARBE.text}">`
      + `Zahl im Chip = Strangposition ab links (cm) · offenes Stangenende = Kopplung folgt · Maßstab wie in allen Abschnitten</text>`;
  } else {
    s += `<text x="${padL - 6}" y="14" font-size="11" fill="${FARBE.text}">`
      + `Abschnitt ${ab.nr} · ${ab.reihen_text} · Höhe ${posCm(ab.z_von_mm)}–${posCm(ab.z_bis_mm)} · `
      + `${ab.straenge.length} Vorspannstränge · Blick von vorne, x ab links · Raster 12,5 cm</text>`;
    s += `<text x="${padL - 6}" y="26" font-size="9" fill="${FARBE.text}">`
      + `Zahl links = Steinreihe · Zahl im Chip = Strangposition ab links (cm) · offenes Stangenende = Kopplung folgt</text>`;
  }
  return s;
}

/**
 * Legende des Zuschnitts fuer ein Baugruppenbild — dieselben Eintraege und Texte wie in
 * Modul 1 und Modul 7 ([D-4], `stangenLegende`): jede vorkommende Standardlaenge mit ihrer
 * Laenge und Farbe, der Sonderzuschnitt, das Reststueck mit Laenge. Leer, wenn nichts
 * stueckweise gezeichnet wurde.
 *
 * Seit der realen Bodenblechzerlegung fuehrt sie zusaetzlich den Blechstoss und — nur
 * bei tatsaechlich vorhandenem Teil — den Sonderzuschnitt des Bodenblechs samt seinem
 * NICHT FARBLICHEN Merkmal in Worten. Beides steht ausdruecklich nur dann da, wenn es
 * auch gezeichnet wurde: eine Kennzeichnung ohne Gegenstand waere derselbe leere
 * Kasten, den [D-4] schon fuer die Stueckarten ausschliesst.
 *
 * Passt die Zeile nicht bis `xMax`, bricht sie in eine zweite Zeile UEBER der ersten um
 * (der untere Rand des Bildes reicht fuer zwei Zeilen); sonst bleibt sie einzeilig.
 */
function _zuschnittLegende(w, ab, x0, y, folge, xMax = Infinity) {
  const stuecke = (ab.straenge || []).flatMap(st => st.stuecke_sicht || []);
  const stangen = stangenLegende(stuecke, folge);
  const stoss = bodenblechStoesse(w).length > 0;
  const sonderBlech = bodenblechTeile(w).some(t => t.art === "sonder");
  // #138 Die Aussparung steht nur da, wenn es wirklich eine gibt — dieselbe Regel wie beim
  // Blechstoss und beim Sonderzuschnitt.
  const ausgespart = bodenblechLeereLuecken(w).length > 0;
  // [A-32] Ebenso das Blech der Partnerwand unter einer Verzahnung am Wandende.
  const partner = bodenblechVerzahnung(w).length > 0;
  // [A-33] Ebenso die angedeutete Spannachse der Partnerwand (nur ausserhalb von Schnitt 0).
  const angedeutet = ab.art !== "schnitt0" && angedeuteteAchsen(w).length > 0;
  if (!stangen.length && !stoss && !sonderBlech && !ausgespart && !partner && !angedeutet) return "";
  const txt = (lx, yy, t) => `<text x="${lx + 18}" y="${yy}" font-size="9" fill="${FARBE.text}">${t}</text>`;
  /** @type {Array<{t:string, svg:(lx:number, yy:number)=>string}>} */
  const teile = [];
  for (const e of stangen)
    teile.push({ t: e.label, svg: (lx, yy) =>
      `<line x1="${lx}" y1="${yy - 3}" x2="${lx + 14}" y2="${yy - 3}" stroke="${e.farbe}" stroke-width="2.6"/>`
      + txt(lx, yy, e.label) });
  if (stoss) {
    const t = BLECHSTOSS.label;
    // Das Feld zeigt die Marke SO, WIE SIE IM BLATT STEHT (#91): eine weisse Linie IN
    // einem stahlfarbenen Blechfeld. Eine weisse Linie auf dem hellen Blattgrund allein
    // waere unsichtbar, eine schwarze zeigte eine Farbe, die es im Blatt nicht mehr gibt.
    teile.push({ t, svg: (lx, yy) =>
      `<rect x="${lx}" y="${yy - 7}" width="14" height="6" fill="${FARBE.stahl}" `
      + `stroke="${FARBE.stahl_rand}" stroke-width="0.5"/>`
      + `<line x1="${lx + 7}" y1="${yy - 7}" x2="${lx + 7}" y2="${yy - 1}" stroke="${BLECHSTOSS.farbe}" stroke-width="1.6"/>`
      + txt(lx, yy, t) });
  }
  if (sonderBlech) {
    const t = BLECH_SONDER.label;
    teile.push({ t, svg: (lx, yy) =>
      `<rect x="${lx}" y="${yy - 7}" width="14" height="6" fill="${BLECH_SONDER.farbe}" `
      + `stroke="${BLECH_SONDER.farbe}" stroke-width="0.8"/>` + txt(lx, yy, t) });
  }
  if (ausgespart) {
    // Das Feld zeigt die Marke SO, WIE SIE IM BLATT STEHT: ein leerer, gestrichelter Umriss mit
    // Kreuz — ausdruecklich KEIN stahlfarbenes Feld, denn dort liegt gar kein Blech.
    const t = AUSSPARUNG.label;
    teile.push({ t, svg: (lx, yy) =>
      `<rect x="${lx}" y="${yy - 7}" width="14" height="6" fill="none" `
      + `stroke="${AUSSPARUNG.farbe}" stroke-width="0.9" stroke-dasharray="2 2"/>`
      + `<line x1="${lx}" y1="${yy - 7}" x2="${lx + 14}" y2="${yy - 1}" stroke="${AUSSPARUNG.farbe}" stroke-width="0.7"/>`
      + `<line x1="${lx}" y1="${yy - 1}" x2="${lx + 14}" y2="${yy - 7}" stroke="${AUSSPARUNG.farbe}" stroke-width="0.7"/>`
      + txt(lx, yy, t) });
  }
  if (partner) {
    const t = PARTNERBLECH.label;
    teile.push({ t, svg: (lx, yy) =>
      `<rect x="${lx}" y="${yy - 7}" width="14" height="6" fill="${FARBE.stahl}" fill-opacity="0.35" `
      + `stroke="${PARTNERBLECH.farbe}" stroke-width="0.9" stroke-dasharray="2 2"/>`
      + txt(lx, yy, t) });
  }
  if (angedeutet) {
    const t = ANGEDEUTETE_ACHSE.label;
    teile.push({ t, svg: (lx, yy) => angedeuteteAchseSvg(lx + 7, yy - 9, yy + 1, 1.6) + txt(lx, yy, t) });
  }
  // Zeilen bilden: erste Zeile hinter „Zuschnitt:", Umbruch, sobald `xMax` ueberschritten wuerde.
  const zeilen = [[]];
  let lx = x0 + 52;
  for (const e of teile) {
    const breite = 26 + e.t.length * 5;
    if (lx + breite > xMax && zeilen[zeilen.length - 1].length) { zeilen.push([]); lx = x0 + 52; }
    zeilen[zeilen.length - 1].push({ e, lx });
    lx += breite;
  }
  const y0 = y - 11 * (zeilen.length - 1);
  let s = `<text x="${x0}" y="${y0}" font-size="9" fill="${FARBE.text}">Zuschnitt:</text>`;
  zeilen.forEach((z, zi) => { for (const { e, lx: x } of z) s += e.svg(x, y0 + 11 * zi); });
  return s;
}

/** Kurzlabel eines Ereignisses fuer die Zeichnung. */
function _kurzEreignis(e) {
  const h = posCm(e.z_mm);
  if (e.art === "fuss") return "Spannblech unten + 1. Stange " + h;
  if (e.art === "neustart") return "neue Stange " + h;
  if (e.art === "kopplung") return "Kopplung " + h;
  return "Abschluss " + h;
}

/**
 * Bemaßungsschicht (mm) — einheitlich mit den anderen Modulen: Wandlänge/-höhe und
 * Öffnungsmaße, optional das 12,5-cm-/20-cm-Raster.
 */
function _dimLayer(X, Y, w, opts) {
  const G = _grid(w), L = w.length_mm, H = w.height_mm;
  if (!opts.masse && !opts.raster) return "";
  // #136 Lagenraster und Oeffnungsmasse lesen die kanonischen Kanten; `H` ist ohnehin die
  // reale Gesamthoehe des Wandelements.
  const K = wandLagenKanten(w);
  const ok = n => lagenOberkanteMm(w, n, K);
  const CO = "#46505e", A = FARBE.oeffnung, GR = "#9aa3ad";
  const mC = mm => _fmt(mm / 10, (mm / 10) % 1 !== 0 ? 1 : 0) + " cm", mM = mm => _fmt(mm / 1000, 2) + " m";
  const tk = (x, y, v) => v ? `<line x1="${x - 3}" y1="${y - 3}" x2="${x + 3}" y2="${y + 3}" stroke="${CO}" stroke-width="1"/>`
    : `<line x1="${x - 3}" y1="${y + 3}" x2="${x + 3}" y2="${y - 3}" stroke="${CO}" stroke-width="1"/>`;
  const lab = (x, y, t, c) => `<rect x="${x - (t.length * 2.9 + 3)}" y="${y - 9.6}" width="${t.length * 5.8 + 6}" height="11" rx="1.5" fill="#fff" fill-opacity="0.82"/>`
    + `<text x="${x}" y="${y - 1.5}" font-size="9" fill="${c || CO}" text-anchor="middle">${t}</text>`;
  const hD = (ax, bx, yp, t, c) => { const cc = c || CO; return `<line x1="${ax}" y1="${yp}" x2="${bx}" y2="${yp}" stroke="${cc}" stroke-width="1"/>` + tk(ax, yp) + tk(bx, yp) + lab((ax + bx) / 2, yp, t, cc); };
  const vD = (ay, by, xp, t, c) => { const cc = c || CO; const m = (ay + by) / 2; return `<line x1="${xp}" y1="${ay}" x2="${xp}" y2="${by}" stroke="${cc}" stroke-width="1"/>` + tk(xp, ay, 1) + tk(xp, by, 1)
    + `<text x="${xp - 3.5}" y="${m + 3}" font-size="9" fill="${cc}" text-anchor="middle" transform="rotate(-90 ${xp - 3.5} ${m + 3})">${t}</text>`; };
  let s = "";
  if (opts.raster) {
    for (let gx = 0; gx <= L + 1e-6; gx += G) s += `<line x1="${X(gx)}" y1="${Y(H)}" x2="${X(gx)}" y2="${Y(0)}" stroke="${GR}" stroke-width="0.6" stroke-opacity="0.3"/>`;
    for (const gy of [0, ...K.map(c => c.oberkante_mm)]) s += `<line x1="${X(0)}" y1="${Y(gy)}" x2="${X(L)}" y2="${Y(gy)}" stroke="${GR}" stroke-width="0.6" stroke-opacity="0.3"/>`;
  }
  if (opts.masse) {
    s += hD(X(0), X(L), Y(0) + 20, mM(L));
    s += vD(Y(H), Y(0), X(0) - 20, mM(H));
    for (const o of (w.openings || [])) {
      const l = X(o.g0 * G), r = X(o.g1 * G), t = Y(ok(o.l1)), b = Y(ok(o.l0));
      s += hD(l, r, t - 6, mC((o.g1 - o.g0) * G), A);
      s += vD(t, b, l - 6, mC(ok(o.l1) - ok(o.l0)), A);
      if (o.l0 > 0) s += vD(b, Y(0), l - 6, mC(ok(o.l0)), A);
    }
  }
  return s;
}

/**
 * Wandueberblick (Kontur, Öffnungen, Reihennummern) — Orientierungsbild.
 * Mit `ab` wird der Reihenbereich dieses Abschnitts hervorgehoben.
 * @param {any} w @param {any} [ab] @param {number} [vbW] @param {number} [vbH]
 * @param {{masse?:boolean,raster?:boolean}} [opts]
 */
export function konturSvg(w, ab = null, vbW = 900, vbH = 250, opts = {}) {
  const G = _grid(w), L = w.length_mm, H = w.height_mm;
  // #136 Auch der Wandueberblick zeichnet jede Reihe mit ihrer REALEN Hoehe und Lage.
  const K = wandLagenKanten(w);
  const ok = n => lagenOberkanteMm(w, n, K);
  const kante = li => K[li] || { unterkante_mm: 0, oberkante_mm: 0, hoehe_mm: 0 };
  const zeig_masse = opts.masse !== false, zeig_raster = !!opts.raster;
  const padL = zeig_masse ? 62 : 44, padR = 24, padT = 16, padB = zeig_masse ? 40 : 26;
  const sc = Math.min((vbW - padL - padR) / L, (vbH - padT - padB) / H);
  const yBase = padT + H * sc;
  const X = x => padL + x * sc, Y = z => yBase - z * sc;
  const von = ab ? ab.reihen.von : 0, bis = ab ? ab.reihen.bis : -1;
  let s = "";
  for (const c of (w.courses || [])) {
    const hi = (c.lage + 1 >= von && c.lage + 1 <= bis), kc = kante(c.lage);
    for (const st of c.stones)
      s += `<rect x="${X(st.x0)}" y="${Y(kc.oberkante_mm)}" width="${(st.x1 - st.x0) * sc}" height="${kc.hoehe_mm * sc}" `
        + `fill="${hi ? FARBE.stange : (st.type === "i3" ? "#dfe2e6" : FARBE.i3)}" fill-opacity="${hi ? 0.8 : 1}" `
        + `stroke="#aeb3ba" stroke-width="0.6"/>`;
  }
  for (const o of (w.openings || []))
    s += `<rect x="${X(o.g0 * G)}" y="${Y(ok(o.l1))}" width="${(o.g1 - o.g0) * G * sc}" height="${(ok(o.l1) - ok(o.l0)) * sc}" `
      + `fill="#fff" stroke="${FARBE.oeffnung}" stroke-width="1.1" stroke-dasharray="4 3"/>`;
  s += `<polyline points="${_konturPunkte(w).map(p => X(p[0]) + "," + Y(p[1])).join(" ")}" fill="none" `
    + `stroke="${FARBE.kontur}" stroke-width="1.3"/>`;
  // Auch der Wandueberblick zeigt die realen Bodenblechteile und ihre Stoesse — sonst
  // stuende ueber dem Baugruppenbild eine widerspruechliche Vollplatte. Derselbe
  // gemeinsame Zeichenweg, dieselben kumulierten Stosspositionen.
  const bth = Math.max(2.5, 15 * sc);
  s += bodenblechSvg(w, X, Y, sc, bth, { rand: 0.5 });
  for (const col of (w.tension_columns || [])) for (const sg of _segmente(w, col))
    s += `<line x1="${X(col.x_mm)}" y1="${Y(sg.z0_mm)}" x2="${X(col.x_mm)}" y2="${Y(sg.z1_mm)}" `
      + `stroke="${FARBE.stange}" stroke-width="0.9" stroke-opacity="0.55"/>`;
  const L_ = _lagen(w);
  for (let r = 0; r < L_; r++) {
    const kr = kante(r);
    const yc = Y(kr.unterkante_mm) - kr.hoehe_mm * sc / 2 + 3;
    const zeig = (kr.hoehe_mm * sc >= 9) || (r === 0) || (r === L_ - 1) || ((r + 1) % 5 === 0) || (r + 1 === von) || (r + 1 === bis);
    if (zeig) s += `<text x="${X(0) - 6}" y="${yc}" font-size="8.5" fill="${(r + 1 >= von && r + 1 <= bis) ? "#1f6feb" : "#8f96a0"}" text-anchor="end">${r + 1}</text>`;
  }
  s += _dimLayer(X, Y, w, { masse: zeig_masse, raster: zeig_raster });
  s += `<text x="${padL}" y="${vbH - 4}" font-size="9.5" fill="${FARBE.text}">`
    + `Wand ${_fmt(L / 1000, 3)} × ${_fmt(H / 1000, 2)} m · ${L_} Steinreihen · Blick von vorne, x ab links`
    + (ab ? ` · hervorgehoben: ${ab.reihen_text}` : "") + "</text>";
  return s;
}

// ------------------------------------------------------------------- Seiten

/** Gemeinsames Stylesheet der Montageanleitung (Vorschau-Druck UND Export). */
export const MONTAGE_CSS = `
  @page{size:A4 portrait;margin:12mm}
  .mdoc{font-family:system-ui,Arial,sans-serif;color:#1c2430;font-size:12px;line-height:1.45}
  .mseite{page-break-after:always;break-after:page;page-break-inside:avoid;padding:0 0 6px}
  .mseite:last-child{page-break-after:auto;break-after:auto}
  .mkopf{display:flex;justify-content:space-between;font-size:10px;color:#6b7682;border-bottom:1px solid #e5e7eb;padding-bottom:3px;margin-bottom:8px}
  .mdoc h1{font-size:17px;margin:0 0 6px} .mdoc h2{font-size:13.5px;margin:12px 0 6px;color:#333}
  .mdoc h3{font-size:12px;margin:10px 0 4px;color:#46505e}
  .mdoc p{margin:4px 0}
  .mbild{border:1px solid #e5e7eb;border-radius:6px;margin:8px 0;page-break-inside:avoid}
  .mbild svg{width:100%;height:auto;display:block}
  ol.mev{margin:6px 0;padding-left:18px} ol.mev li{margin:5px 0}
  .mev .art{display:inline-block;font-size:9.5px;font-weight:700;text-transform:uppercase;letter-spacing:.4px;color:#1f6feb;margin-right:5px}
  table.mtab{width:100%;border-collapse:collapse;font-size:11.5px}
  table.mtab td,table.mtab th{padding:3px 4px;border-bottom:1px solid #e5e7eb;text-align:left;vertical-align:top}
  table.mtab td:last-child,table.mtab th:last-child{text-align:right;font-variant-numeric:tabular-nums}
  .mhinweis{font-size:10.5px;color:#6b7682;border-top:1px solid #e5e7eb;margin-top:10px;padding-top:6px;line-height:1.5}
`;

/** Kurzlabel der Ereignisarten (Vorschau UND Dokument). */
export const ART_LABEL = { fuss: "Erste Stange", neustart: "Neue Stange", kopplung: "Kopplung", abschluss: "Oberer Abschluss" };

/**
 * Die obere Ausgleichslage des Wandelements (#136) — oder `null`.
 *
 * Gelesen wird ausschliesslich das Feld `ausgleich` an `courses[]`, das der Rechenkern an GENAU
 * EINER, immer der obersten Lage setzt. Hier wird nichts erkannt, geraten oder nachgerechnet:
 * eine reine 200-mm-Wand (und jeder Altbestand) liefert `null`, und dann bleibt jede Ausgabe
 * zeichengleich zum Stand davor.
 */
function _ausgleichslage(w) {
  const cs = (w && Array.isArray(w.courses)) ? w.courses : [];
  for (let i = cs.length - 1; i >= 0; i--) if (cs[i] && cs[i].ausgleich === true) return cs[i];
  return null;
}

/** Kurz-Stückliste (nur Menge > 0) als HTML-Zeilen — Mengen aus sembla-bom.js. */
function _bomRows(w) {
  return semblaBomItems(w).filter(it => it.menge > 0)
    .map(it => `<tr><td>${it.label}</td><td>${semblaBomMenge(it)}</td></tr>`).join("");
}

/**
 * Seiten der Montageanleitung: Übersichtsseite + je Baugruppenabschnitt eine Seite.
 * Dieselbe Ableitung/Zeichnung nutzen die Vorschau in Modul 5 und der zentrale Export.
 * @param {any} w Wandelement @param {any} [eingaben] Eingaben-Modell (genutzt: `projekt`)
 * @param {{stangen_laengen_mm?:number[]}} [opts] Standardlaengen des Katalogs fuer die
 *   Stangenfarben ([D-4]) — durchgereicht an `abschnittSvg`
 * @returns {Array<{art:string,titel:string,html:string,abschnitt:any}>}
 */
export function montageSeiten(w, eingaben = {}, opts = {}) {
  const projekt = (eingaben && eingaben.projekt) || {};
  const abschnitte = montageAbschnitte(w);
  const anzahl = abschnitte.length + 1;
  const pName = projekt.name || w.name || "SEMBLA-Projekt";
  const wName = w.name || "Wandelement";
  const kopf = nr => `<div class="mkopf"><span>${_esc(pName)} · Wand ${_esc(wName)}</span>`
    + `<span>Montageanleitung · Seite ${nr} von ${anzahl}</span></div>`;
  const seiten = [];

  // --- Seite 1: Übersicht (Wand-/Projektbezug, Kontur, Ablauf, Kurz-Stückliste)
  let u = kopf(1);
  u += `<h1>Montageanleitung — ${_esc(wName)}</h1>`;
  u += `<p>Projekt <b>${_esc(pName)}</b>${projekt.plan_nr ? " · Plan-Nr. " + _esc(projekt.plan_nr) : ""}`
    + `${projekt.index ? " · Index " + _esc(projekt.index) : ""}. Maße `
    + `${_fmt(w.length_mm / 1000, 3)} × ${_fmt(w.height_mm / 1000, 2)} m · ${w.N_grid} Raster · `
    + `${_lagen(w)} Steinreihen`
    // #136 Die oberste Reihe ist bei freier Wandhoehe die Ausgleichslage — sie wird mit ihrer
    // REALEN Hoehe benannt, statt sie als weitere 20-cm-Reihe auszugeben.
    + (_ausgleichslage(w)
        ? ` (oberste Reihe ${_lagen(w)} = Ausgleichslage, ${_fmt(_ausgleichslage(w).hoehe_mm, 0)} mm)` : "")
    + ` · ${(w.tension_columns || []).length} Vorspannstränge · `
    + `${abschnitte.filter(ab => ab.art !== "schnitt0").length} Baugruppenabschnitte`
    + `${abschnitte.some(ab => ab.art === "schnitt0") ? " (zzgl. Schnitt 0)" : ""}.</p>`;
  u += `<div class="mbild"><svg viewBox="0 0 900 250" preserveAspectRatio="xMidYMid meet">${konturSvg(w, null, 900, 250)}</svg></div>`;
  u += "<h2>Ablauf der Baugruppenabschnitte</h2><table class=\"mtab\">"
    + "<tr><th>Abschnitt</th><th>Ereignis(se)</th><th>Steinreihen</th></tr>"
    + abschnitte.map(ab => `<tr><td>${ab.art === "schnitt0" ? "Schnitt 0" : ab.nr}</td>`
      + `<td>${ab.ereignisse.map(e => _esc(e.titel)).join("<br>")}</td>`
      + `<td>${ab.art === "schnitt0" ? "—" : ab.reihen.von + "–" + ab.reihen.bis}</td></tr>`).join("")
    + "</table>";
  u += `<h2>Stückliste (Kurzform)</h2><table class="mtab">${_bomRows(w)}</table>`;
  const agL = _ausgleichslage(w);
  u += `<div class="mhinweis"><b>Hinweis.</b> Aufbau von unten, Steinreihen durchgehend nummeriert
    (Reihe 1 = unterste Reihe, je 20 cm)${agL
      ? `; die oberste Reihe ${_lagen(w)} ist die <b>Ausgleichslage</b> mit ${_fmt(agL.hoehe_mm, 0)} mm `
        + `(Oberkante ${_fmt(agL.oberkante_mm, 0)} mm)` : ""}. i3-Steine maximiert, i2 nur als Abschluss an den Enden,
    Versatz beachten. Vorspannung in den durchgehenden Hohlkammern; Zwischenkopplungen handfest
    (Lagesicherung), Endvorspannung über die Stahlbleche/Spannplatten. Eine Kopplung wird immer
    <b>vor</b> der Steinreihe gesetzt, die die Stangenoberkante überschneidet — die Mutter bleibt
    zugänglich. Die vollständige Stückliste mit Preisen liefert Modul „Stückliste“.</div>`;
  seiten.push({ art: "uebersicht", titel: "Übersicht", abschnitt: null, html: `<section class="mseite">${u}</section>` });

  // --- Folgeseiten: Schnitt 0 (falls vorhanden) und je Abschnitt eine Seite
  abschnitte.forEach((ab, i) => {
    const s0 = ab.art === "schnitt0";
    let b = kopf(i + 2);
    b += `<h1>${_esc(ab.titel)}</h1>`;
    b += s0
      ? `<p><b>Vorbereitende Baugruppe Spannblech unten</b> · ${ab.straenge.length} Stränge · noch <b>keine Steinreihen</b>. `
        + `Diese Darstellung zeigt ausschließlich Spannblech unten/Grundplatte und die ersten Gewindestangen; `
        + `die Steinreihen folgen ab Abschnitt 1.</p>`
      : `<p><b>${ab.reihen_text}</b> · Höhe ${posCm(ab.z_von_mm)} bis ${posCm(ab.z_bis_mm)} · `
        + `${ab.straenge.length} Stränge in diesem Abschnitt.</p>`;
    b += `<h3>Ereignisse in ${s0 ? "Schnitt 0" : "diesem Abschnitt"}</h3><ol class="mev">`
      + ab.ereignisse.map(e => `<li><span class="art">${ART_LABEL[e.art]} · ${posCm(e.z_mm)}</span>${e.text}</li>`).join("")
      + "</ol>";
    b += s0 ? "<h3>Baugruppe Spannblech unten ohne Steinreihen</h3>" : `<h3>Danach montieren: ${ab.reihen_text}</h3>`;
    b += `<div class="mbild"><svg viewBox="0 0 900 430" preserveAspectRatio="xMidYMid meet">${abschnittSvg(w, ab, 900, 430, opts)}</svg></div>`;
    if (!s0) b += `<div class="mbild"><svg viewBox="0 0 900 210" preserveAspectRatio="xMidYMid meet">${konturSvg(w, ab, 900, 210)}</svg></div>`;
    b += `<h3>Bauteilpositionen ${s0 ? "in Schnitt 0" : "dieses Abschnitts"}</h3><table class="mtab">`
      + "<tr><th>Strang x (ab links)</th><th>Stange von–bis</th><th>Anschluss oben</th></tr>"
      + ab.straenge.map(st => `<tr><td>${posCm(st.x_mm)}</td>`
        + `<td>${posCm(st.z_unten_mm)} – ${posCm(st.z_oben_real_mm)}</td>`
        + `<td>${st.abgeschlossen ? (st.anker_oben === "kopfblech" ? "Spannblech oben + Spannmutter" : "Spannplatte + Spannmutter") : "Kopplungsmutter (Stange läuft weiter)"}</td></tr>`).join("")
      + "</table>";
    seiten.push({ art: s0 ? "schnitt0" : "abschnitt", titel: ab.titel, abschnitt: ab, html: `<section class="mseite">${b}</section>` });
  });
  return seiten;
}

/** Seiten-HTML (ohne Dokumenthülle) — identisch in Vorschau-Druck und Export. */
export function montageSeitenHtml(w, eingaben, opts = {}) {
  return `<div class="mdoc">${montageSeiten(w, eingaben, opts).map(s => s.html).join("")}</div>`;
}

/** Vollstaendiges, selbsttragendes Dokument (A4, druckbar). */
export function montageDokument(w, eingaben, opts = {}) {
  const titel = "SEMBLA Montageanleitung — " + (w.name || "Wandelement");
  return `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>${_esc(titel)}</title>`
    + `<style>body{margin:0 auto;max-width:190mm;padding:10mm}${MONTAGE_CSS}</style></head>`
    + `<body>${montageSeitenHtml(w, eingaben, opts)}</body></html>`;
}
