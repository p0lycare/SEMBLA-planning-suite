// @ts-check
/**
 * SEMBLA PDF-Vektor — der SVG→PDF-Umsetzer des Zeichnungs-PDF (Felix Bauroth 07.12.2026,
 * Todoist „Unscharfer Lageplan“).
 *
 * ZWECK. Bis 07.12.2026 trug jede Seite des Zeichnungs-PDF genau EIN Rasterbild des Blattes
 * (300 dpi, JPEG). Damit waren der Planhintergrund ([N-9]) und alles von der Suite Gezeichnete
 * unscharf, und Text war nicht markierbar. Dieser Baustein schreibt das Blatt stattdessen als
 * VEKTOR-PDF: die Geometrie als PDF-Pfade, Text als echten Text (Helvetica, nicht eingebettet),
 * den Planhintergrund als Bild in ORIGINALAUFLOESUNG ohne Neukompression.
 *
 * NUR DIE TEILMENGE. Umgesetzt wird genau das SVG, das `blattSvg()` in
 * `sembla-zeichnungspdf.js` erzeugt (samt der eingebetteten `lageplanSvg()`/`zeichnungSvg()`):
 *
 *     Elemente    svg (auch verschachtelt: x/y/width/height/viewBox/preserveAspectRatio), g,
 *                 rect (rx/ry), circle, ellipse, line, polyline, polygon, path (M L H V C S Q T A Z,
 *                 absolut und relativ), text, image (Data-URL), clipPath, defs, title/desc
 *     Darstellung fill, stroke, stroke-width, stroke-dasharray/-dashoffset, stroke-linecap,
 *                 stroke-linejoin, stroke-miterlimit, fill-rule, fill-opacity, stroke-opacity,
 *                 opacity (nur am Blattelement), transform, clip-path, font-size, font-family,
 *                 font-weight, text-anchor, letter-spacing
 *
 * Alles andere — ein unbekanntes Element, ein unbekanntes Attribut, ein nicht umsetzbarer Wert —
 * ist ein BENANNTER FEHLER und wird nie still weggelassen: ein Blatt, dem ein Bauteil fehlt,
 * saehe vollstaendig aus und waere es nicht. `class`, `id`, `data-*`, `aria-*`, `role` und
 * `xmlns` tragen keine Darstellung und werden ueberlesen.
 *
 * SCHRIFT. Jede Schriftfamilie wird Helvetica (PDF-Standardschrift, WinAnsiEncoding), ab
 * `font-weight` 600 Helvetica-Bold. Textbreiten (fuer `text-anchor`) kommen aus den
 * AFM-Breiten von Adobe. Zeichen ausserhalb von WinAnsi: ■ ◆ ● … aus ZapfDingbats, → ↔ ≠ ≤ ≥ …
 * aus Symbol (beides Standardschriften), ⚠ als gezeichnete Marke; was dann noch fehlt, wird
 * als Grundbuchstabe ohne Akzent („ź“ → „z“) bzw. als „?“ gesetzt UND gemeldet
 * (`nicht_darstellbar`) — nie still verloren.
 *
 * STRICHE. Ein Strich traegt seine echte Breite in Papier-mm; `stroke-width` 0 wird NICHT
 * gestrichen (PDF-Breite 0 waere die Haarlinie des Geraets).
 *
 * BILDER. JPEG wird als `/DCTDecode` durchgereicht (EXIF-Ausrichtung ueber die Platzierung),
 * PNG ohne Entpacken als `/FlateDecode` mit PNG-Praediktor (Graustufen, RGB, Palette; 1–16 Bit).
 * PNG mit Alphakanal, Palettentransparenz oder Zeilensprung wird VERLUSTFREI umkodiert
 * (Alpha als `/SMask`); WebP wird ueber die uebergebene Dekodierhilfe (Browser) gelesen und
 * verlustfrei als Flate geschrieben. NUR wenn ein Bild auf dem Blatt ueber `BILD_DPI_MAX`
 * laege, wird es auf diese Dichte heruntergerechnet.
 *
 * REIN. Keine Fremdbibliothek, kein DOM — bis auf `bildPunkte()`, die Dekodierhilfe des
 * Browsers (WebP, Herunterrechnen von JPEG). Sie wird UEBERGEBEN und ist im Test ersetzbar.
 * Komprimiert wird mit dem `CompressionStream` der Laufzeit (Browser und Node); fehlt er,
 * bleiben die Inhaltsstroeme unkomprimiert — gueltig, nur groesser.
 *
 * DETERMINISTISCH. Kein Datum, keine `/ID`, kein Zufall: dieselben Blaetter ergeben in
 * derselben Laufzeit dieselben Bytes.
 *
 * ES-Modul.
 */

// --------------------------------------------------------------- Konstanten

/** Punkte je Millimeter (1 pt = 1/72 Zoll). */
const PT_JE_MM = 72 / 25.4;

/**
 * Hoechste Bilddichte auf dem Papier in Bildpunkten je Zoll. Darueber wird heruntergerechnet,
 * darunter NIE hochgerechnet oder neu komprimiert (Felix Bauroth 07.12.2026).
 */
export const BILD_DPI_MAX = 600;

/** JPEG-Guete, mit der ein heruntergerechnetes JPEG wieder als JPEG geschrieben wird. */
export const JPEG_GUETE = 0.92;

/** Striche unter dieser Breite (Papier-mm) zaehlt die Blattstatistik als „duenn“. */
export const DUENN_MM = 0.25;

// ------------------------------------------------------------------ Schrift
//
// Breiten der Zeichen 32 … 255 in 1/1000 der Schriftgroesse, WinAnsiEncoding — aus den
// AFM-Dateien der Standardschriften (Adobe Core 14: Helvetica, Helvetica-Bold).

/* eslint-disable */
const _B_NORMAL = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,0,556,0,222,556,333,1000,556,556,333,1000,667,333,1000,0,611,0,0,222,222,333,333,350,556,1000,333,1000,500,333,944,0,500,667,278,333,556,556,556,556,260,556,333,737,370,556,584,333,737,333,400,584,333,333,333,556,537,278,333,333,365,556,834,834,834,611,667,667,667,667,667,667,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,500,556,556,556,556,278,278,278,278,556,556,556,556,556,556,556,584,611,556,556,556,556,500,556,500];
const _B_FETT = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584,0,556,0,278,556,500,1000,556,556,333,1000,667,333,1000,0,611,0,0,278,278,500,500,350,556,1000,333,1000,556,333,944,0,500,667,278,333,556,556,556,556,280,556,333,737,370,556,584,333,737,333,400,584,333,333,333,611,556,278,333,333,365,556,834,834,834,611,722,722,722,722,722,722,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,556,556,556,556,556,278,278,278,278,611,611,611,611,611,611,611,584,611,611,611,611,611,556,611,556];
/* eslint-enable */

/** Unicode → WinAnsi fuer den Bereich 0x80 … 0x9F (der Rest ist deckungsgleich mit Latin-1). */
const _WINANSI_HOCH = new Map([
  [0x20AC, 0x80], [0x201A, 0x82], [0x0192, 0x83], [0x201E, 0x84], [0x2026, 0x85], [0x2020, 0x86],
  [0x2021, 0x87], [0x02C6, 0x88], [0x2030, 0x89], [0x0160, 0x8A], [0x2039, 0x8B], [0x0152, 0x8C],
  [0x017D, 0x8E], [0x2018, 0x91], [0x2019, 0x92], [0x201C, 0x93], [0x201D, 0x94], [0x2022, 0x95],
  [0x2013, 0x96], [0x2014, 0x97], [0x02DC, 0x98], [0x2122, 0x99], [0x0161, 0x9A], [0x203A, 0x9B],
  [0x0153, 0x9C], [0x017E, 0x9E], [0x0178, 0x9F],
]);

/**
 * Zeichen ausserhalb von WinAnsi, die eine andere Standardschrift traegt:
 * Unicode → [Schrift, Code, Breite/1000]. `ZD` = ZapfDingbats, `SY` = Symbol.
 */
const _ERSATZ = new Map([
  [0x25A0, ["ZD", 0x6E, 761]], [0x25C6, ["ZD", 0x75, 788]], [0x25CF, ["ZD", 0x6C, 791]],
  [0x25B2, ["ZD", 0x73, 892]], [0x25BC, ["ZD", 0x74, 892]], [0x2713, ["ZD", 0x33, 755]],
  [0x2714, ["ZD", 0x34, 846]], [0x2715, ["ZD", 0x35, 762]], [0x2716, ["ZD", 0x36, 761]],
  [0x2717, ["ZD", 0x37, 571]], [0x2605, ["ZD", 0x48, 816]],
  [0x2190, ["SY", 0xAC, 987]], [0x2191, ["SY", 0xAD, 603]], [0x2192, ["SY", 0xAE, 987]],
  [0x2193, ["SY", 0xAF, 603]], [0x2194, ["SY", 0xAB, 1042]], [0x2260, ["SY", 0xB9, 549]],
  [0x2264, ["SY", 0xA3, 549]], [0x2265, ["SY", 0xB3, 549]], [0x2248, ["SY", 0xBB, 549]],
  [0x221E, ["SY", 0xA5, 713]], [0x2212, ["SY", 0x2D, 549]], [0x0394, ["SY", 0x44, 612]],
  [0x03A9, ["SY", 0x57, 768]], [0x03B1, ["SY", 0x61, 631]], [0x03B2, ["SY", 0x62, 549]],
  [0x03C0, ["SY", 0x70, 549]], [0x2205, ["SY", 0xC6, 823]], [0x221A, ["SY", 0xD6, 549]],
  [0x2211, ["SY", 0xE5, 713]],
]);

/**
 * Die Dingbats sind in ZapfDingbats versalhoch gezeichnet (■ ist 0,69 em hoch); in den
 * Bildschirmschriften stehen sie deutlich kleiner. Der Faktor haelt Marke und Wort im Gleichgewicht.
 */
const _FAKTOR = { ZD: 0.8, SY: 1 };

/** Breite der gezeichneten Warnmarke ⚠ in 1/1000 der Schriftgroesse. */
const _WARN_BREITE = 900;

/** Zeichen, die ohne Verlust an Aussage zu einem WinAnsi-Zeichen werden. */
const _GLEICH = new Map([
  [0x2009, " "], [0x200A, " "], [0x2002, " "], [0x2003, " "], [0x2007, " "], [0x2008, " "],
  [0x202F, " "], [0x2010, "-"], [0x2011, "-"], [0x2012, "–"], [0x2015, "—"],
  [0x2032, "'"], [0x2033, '"'],
]);

/** Zeichen ohne eigene Darstellung (weiches Trennzeichen, Nullbreite, Variantenwaehler). */
const _UNSICHTBAR = new Set([0x00AD, 0x200B, 0x200C, 0x200D, 0x2060, 0xFEFF, 0xFE0E, 0xFE0F]);

/** WinAnsi-Code eines Unicode-Zeichens oder -1. */
function _winAnsi(cp) {
  if ((cp >= 0x20 && cp <= 0x7E) || (cp >= 0xA0 && cp <= 0xFF)) return cp;
  const c = _WINANSI_HOCH.get(cp);
  return c == null ? -1 : c;
}

/**
 * Einen Text in LAEUFE gleicher Schrift zerlegen.
 * @param {string} text @param {boolean} fett
 * @returns {{laeufe:Array<{art:string, codes:number[], breite:number}>, fehlend:string[]}}
 *   `breite` in 1/1000 der Schriftgroesse (ohne Sperrung), `art`: F1 | F2 | ZD | SY | WARN
 */
export function textLaeufe(text, fett = false) {
  const breiten = fett ? _B_FETT : _B_NORMAL;
  const art0 = fett ? "F2" : "F1";
  /** @type {Array<{art:string, codes:number[], breite:number}>} */
  const laeufe = [];
  /** @type {string[]} */
  const fehlend = [];
  const haenge = (art, code, breite) => {
    const l = laeufe[laeufe.length - 1];
    if (l && l.art === art && art !== "WARN") { l.codes.push(code); l.breite += breite; }
    else laeufe.push({ art, codes: [code], breite });
  };
  let s = String(text == null ? "" : text);
  if (typeof s.normalize === "function") s = s.normalize("NFC");
  for (const roh of s) {
    let cp = /** @type {number} */ (roh.codePointAt(0));
    if (_UNSICHTBAR.has(cp)) continue;
    const gleich = _GLEICH.get(cp);
    if (gleich != null) cp = /** @type {number} */ (gleich.codePointAt(0));
    const w = _winAnsi(cp);
    if (w >= 0) { haenge(art0, w, breiten[w - 32]); continue; }
    const e = _ERSATZ.get(cp);
    if (e) { haenge(e[0], e[1], e[2] * _FAKTOR[e[0]]); continue; }
    if (cp === 0x26A0) { haenge("WARN", 0, _WARN_BREITE); continue; }
    // Nicht darstellbar: gemeldet — nie still verloren. Traegt das Zeichen nur einen Akzent,
    // den WinAnsi nicht kennt („ź“, „č“), steht sein Grundbuchstabe; sonst sichtbar ein „?“.
    fehlend.push(roh);
    const grund = typeof roh.normalize === "function" ? _winAnsi(/** @type {number} */ (roh.normalize("NFD").codePointAt(0))) : -1;
    const ersatz = grund >= 0x41 ? grund : 0x3F;
    haenge(art0, ersatz, breiten[ersatz - 32]);
  }
  return { laeufe, fehlend };
}

/**
 * Breite eines Textes in der Einheit der Schriftgroesse (Helvetica bzw. Helvetica-Bold).
 * @param {string} text @param {number} fs @param {boolean} [fett] @param {number} [sperrung]
 */
export function textBreite(text, fs, fett = false, sperrung = 0) {
  let b = 0, n = 0;
  for (const l of textLaeufe(text, fett).laeufe) { b += l.breite; n += l.codes.length; }
  return b * fs / 1000 + n * sperrung;
}

// ---------------------------------------------------------------- Zahlen

/** Koordinate auf 1/1000 runden — in Papier-mm ist das ein Mikrometer. */
function _z(v) {
  if (!Number.isFinite(v)) throw new Error("SVG→PDF: eine Koordinate ist keine endliche Zahl.");
  const r = Math.round(v * 1000) / 1000;
  return r === 0 ? "0" : String(r);
}

/** Matrixwert auf sechs Dezimalen (Skalen und Drehungen brauchen mehr als Koordinaten). */
function _z6(v) {
  if (!Number.isFinite(v)) throw new Error("SVG→PDF: ein Matrixwert ist keine endliche Zahl.");
  const r = Math.round(v * 1e6) / 1e6;
  return r === 0 ? "0" : String(r);
}

const _EINS = [1, 0, 0, 1, 0, 0];

/** A · B (erst B, dann A) fuer Matrizen [a b c d e f]. */
function _mal(A, B) {
  return [
    A[0] * B[0] + A[2] * B[1], A[1] * B[0] + A[3] * B[1],
    A[0] * B[2] + A[2] * B[3], A[1] * B[2] + A[3] * B[3],
    A[0] * B[4] + A[2] * B[5] + A[4], A[1] * B[4] + A[3] * B[5] + A[5],
  ];
}

/** Flaechentreue Skala einer Matrix — damit wird eine Strichbreite zu Papier-mm. */
const _skala = (M) => Math.sqrt(Math.abs(M[0] * M[3] - M[1] * M[2]));

const _cm = (M) => `${_z6(M[0])} ${_z6(M[1])} ${_z6(M[2])} ${_z6(M[3])} ${_z(M[4])} ${_z(M[5])} cm`;

// ------------------------------------------------------------------- XML

/** @typedef {{tag:string, attr:Record<string,string>, kinder:Knoten[], text:string}} Knoten */

const _ENTITAET = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function _entitaeten(s) {
  if (s.indexOf("&") < 0) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[A-Za-z]\w*);/g, (ganz, n) => {
    if (n[0] === "#") {
      const cp = n[1] === "x" || n[1] === "X" ? parseInt(n.slice(2), 16) : parseInt(n.slice(1), 10);
      return String.fromCodePoint(cp);
    }
    const z = /** @type {any} */ (_ENTITAET)[n];
    if (z == null) throw new Error(`SVG→PDF: unbekannte Entität „${ganz}“.`);
    return z;
  });
}

const _LEER = (c) => c === 32 || c === 9 || c === 10 || c === 13;

/**
 * Das Blatt-SVG in einen Knotenbaum lesen. Ein kleiner, strenger Leser fuer genau das
 * wohlgeformte XML, das die Suite selbst schreibt — die mehrere Megabyte lange Data-URL des
 * Planhintergrunds wird mit `indexOf` uebersprungen, nicht zeichenweise gelesen.
 * @param {string} svg @returns {Knoten}
 */
function _lies(svg) {
  /** @type {Knoten} */
  const wurzel = { tag: "#dokument", attr: {}, kinder: [], text: "" };
  /** @type {Knoten[]} */
  const stapel = [wurzel];
  const n = svg.length;
  let i = 0;
  const oben = () => stapel[stapel.length - 1];
  while (i < n) {
    const lt = svg.indexOf("<", i);
    if (lt < 0) { oben().text += _entitaeten(svg.slice(i)); break; }
    if (lt > i) oben().text += _entitaeten(svg.slice(i, lt));
    if (svg.startsWith("<!--", lt)) {
      const e = svg.indexOf("-->", lt + 4);
      if (e < 0) throw new Error("SVG→PDF: Kommentar ohne Ende.");
      i = e + 3; continue;
    }
    if (svg.startsWith("<?", lt)) {
      const e = svg.indexOf("?>", lt + 2);
      if (e < 0) throw new Error("SVG→PDF: Verarbeitungsanweisung ohne Ende.");
      i = e + 2; continue;
    }
    if (svg.startsWith("<!", lt)) throw new Error("SVG→PDF: DOCTYPE/CDATA wird nicht gelesen.");
    if (svg.charCodeAt(lt + 1) === 47) {                        // </name>
      const e = svg.indexOf(">", lt);
      if (e < 0) throw new Error("SVG→PDF: Endmarke ohne Ende.");
      const name = svg.slice(lt + 2, e).trim();
      if (stapel.length < 2 || oben().tag !== name) {
        throw new Error(`SVG→PDF: </${name}> schließt <${oben().tag}> nicht.`);
      }
      stapel.pop(); i = e + 1; continue;
    }
    let p = lt + 1;
    while (p < n && !_LEER(svg.charCodeAt(p)) && svg[p] !== "/" && svg[p] !== ">") p++;
    /** @type {Knoten} */
    const k = { tag: svg.slice(lt + 1, p), attr: {}, kinder: [], text: "" };
    if (!k.tag) throw new Error("SVG→PDF: Marke ohne Namen.");
    let offen = true;
    for (;;) {
      while (p < n && _LEER(svg.charCodeAt(p))) p++;
      if (p >= n) throw new Error(`SVG→PDF: <${k.tag}> endet nicht.`);
      if (svg[p] === ">") { p++; break; }
      if (svg[p] === "/" && svg[p + 1] === ">") { p += 2; offen = false; break; }
      let q = p;
      while (q < n && svg[q] !== "=" && !_LEER(svg.charCodeAt(q)) && svg[q] !== ">" && svg[q] !== "/") q++;
      const name = svg.slice(p, q);
      while (q < n && _LEER(svg.charCodeAt(q))) q++;
      if (!name || svg[q] !== "=") throw new Error(`SVG→PDF: Attribut ohne Wert an <${k.tag}>.`);
      q++;
      while (q < n && _LEER(svg.charCodeAt(q))) q++;
      const anf = svg[q];
      if (anf !== '"' && anf !== "'") throw new Error(`SVG→PDF: Attribut „${name}“ ohne Anführung.`);
      const ende = svg.indexOf(anf, q + 1);
      if (ende < 0) throw new Error(`SVG→PDF: Attribut „${name}“ endet nicht.`);
      if (name in k.attr) throw new Error(`SVG→PDF: Attribut „${name}“ doppelt an <${k.tag}>.`);
      k.attr[name] = _entitaeten(svg.slice(q + 1, ende));
      p = ende + 1;
    }
    oben().kinder.push(k);
    if (offen) stapel.push(k);
    i = p;
  }
  if (stapel.length !== 1) throw new Error(`SVG→PDF: <${oben().tag}> ist nicht geschlossen.`);
  return wurzel;
}

// ------------------------------------------------------------ Attributwerte

/** Eine Laenge ohne Einheit (Nutzereinheit). */
function _zahl(wert, name, tag, vorgabe) {
  if (wert == null || wert === "") {
    if (vorgabe === undefined) throw new Error(`SVG→PDF: <${tag}> ohne „${name}“.`);
    return vorgabe;
  }
  const t = String(wert).trim();
  if (!/^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/.test(t)) {
    throw new Error(`SVG→PDF: „${name}="${t.slice(0, 40)}"“ an <${tag}> ist keine Zahl ohne Einheit.`);
  }
  return Number(t);
}

const _FARBNAME = { black: "#000000", white: "#ffffff", red: "#ff0000", green: "#008000",
  blue: "#0000ff", gray: "#808080", grey: "#808080", silver: "#c0c0c0", yellow: "#ffff00",
  orange: "#ffa500" };

/**
 * Eine Farbe lesen. @returns {null | {rgb:string, a:number}} null = `none`
 */
function _farbe(wert, name, tag) {
  let t = String(wert).trim().toLowerCase();
  if (t === "none" || t === "transparent") return null;
  if (t in _FARBNAME) t = /** @type {any} */ (_FARBNAME)[t];
  const f = (v) => _z(v / 255);
  let m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(t);
  if (m) {
    return { rgb: [m[1], m[2], m[3]].map((h) => f(parseInt(h + h, 16))).join(" "), a: 1 };
  }
  m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/.exec(t);
  if (m) return { rgb: [m[1], m[2], m[3]].map((h) => f(parseInt(h, 16))).join(" "), a: 1 };
  m = /^rgba?\(\s*([\d.]+)\s*[, ]\s*([\d.]+)\s*[, ]\s*([\d.]+)\s*(?:[,/]\s*([\d.]+)\s*)?\)$/.exec(t);
  if (m) {
    const k = [m[1], m[2], m[3]].map((v) => Math.max(0, Math.min(255, Number(v))));
    const a = m[4] == null ? 1 : Math.max(0, Math.min(1, Number(m[4])));
    return { rgb: k.map(f).join(" "), a };
  }
  throw new Error(`SVG→PDF: Farbe „${name}="${String(wert).slice(0, 40)}"“ an <${tag}> wird nicht umgesetzt.`);
}

/** Eine `transform`-Liste als EINE Matrix. */
function _transform(wert, tag) {
  let M = _EINS;
  const t = String(wert).trim();
  const re = /\s*(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)\s*,?/gy;
  let ende = 0, m;
  while ((m = re.exec(t))) {
    ende = re.lastIndex;
    const a = m[2].trim().split(/[\s,]+/).filter(Boolean).map(Number);
    if (a.some((v) => !Number.isFinite(v))) {
      throw new Error(`SVG→PDF: transform „${t.slice(0, 60)}“ an <${tag}> ist nicht lesbar.`);
    }
    let T;
    const grad = Math.PI / 180;
    if (m[1] === "matrix" && a.length === 6) T = a;
    else if (m[1] === "translate" && (a.length === 1 || a.length === 2)) T = [1, 0, 0, 1, a[0], a[1] || 0];
    else if (m[1] === "scale" && (a.length === 1 || a.length === 2)) T = [a[0], 0, 0, a.length === 2 ? a[1] : a[0], 0, 0];
    else if (m[1] === "rotate" && (a.length === 1 || a.length === 3)) {
      const c = Math.cos(a[0] * grad), s = Math.sin(a[0] * grad);
      T = [c, s, -s, c, 0, 0];
      if (a.length === 3) T = _mal(_mal([1, 0, 0, 1, a[1], a[2]], T), [1, 0, 0, 1, -a[1], -a[2]]);
    } else if (m[1] === "skewX" && a.length === 1) T = [1, 0, Math.tan(a[0] * grad), 1, 0, 0];
    else if (m[1] === "skewY" && a.length === 1) T = [1, Math.tan(a[0] * grad), 0, 1, 0, 0];
    else throw new Error(`SVG→PDF: transform „${t.slice(0, 60)}“ an <${tag}> ist nicht lesbar.`);
    M = _mal(M, T);
  }
  if (ende !== t.length) {
    throw new Error(`SVG→PDF: transform „${t.slice(0, 60)}“ an <${tag}> wird nicht umgesetzt.`);
  }
  return M;
}

// ----------------------------------------------------------------- Pfade

const _KAPPA = 0.5522847498307936;

/** Ein Bogen (SVG-Endpunktform) als Folge kubischer Kurven [x1 y1 x2 y2 x y]. */
function _bogen(x1, y1, rx, ry, phiGrad, gross, lauf, x2, y2) {
  rx = Math.abs(rx); ry = Math.abs(ry);
  if (rx === 0 || ry === 0 || (x1 === x2 && y1 === y2)) return null;      // Gerade bzw. nichts
  const phi = phiGrad * Math.PI / 180, cp = Math.cos(phi), sp = Math.sin(phi);
  const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
  const xs = cp * dx + sp * dy, ys = -sp * dx + cp * dy;
  const lam = (xs * xs) / (rx * rx) + (ys * ys) / (ry * ry);
  if (lam > 1) { const w = Math.sqrt(lam); rx *= w; ry *= w; }
  const zaehl = rx * rx * ry * ry - rx * rx * ys * ys - ry * ry * xs * xs;
  const nenn = rx * rx * ys * ys + ry * ry * xs * xs;
  let k = Math.sqrt(Math.max(0, zaehl / nenn));
  if (gross === lauf) k = -k;
  const cxs = k * rx * ys / ry, cys = -k * ry * xs / rx;
  const cx = cp * cxs - sp * cys + (x1 + x2) / 2, cy = sp * cxs + cp * cys + (y1 + y2) / 2;
  const winkel = (ux, uy, vx, vy) => {
    const w = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    return w;
  };
  const ux = (xs - cxs) / rx, uy = (ys - cys) / ry, vx = (-xs - cxs) / rx, vy = (-ys - cys) / ry;
  const th1 = winkel(1, 0, ux, uy);
  let dth = winkel(ux, uy, vx, vy);
  if (!lauf && dth > 0) dth -= 2 * Math.PI;
  else if (lauf && dth < 0) dth += 2 * Math.PI;
  const teile = Math.max(1, Math.ceil(Math.abs(dth) / (Math.PI / 2) - 1e-9));
  const schritt = dth / teile, t = 4 / 3 * Math.tan(schritt / 4);
  const punkt = (th) => {
    const c = Math.cos(th), s = Math.sin(th);
    return { x: cx + rx * c * cp - ry * s * sp, y: cy + rx * c * sp + ry * s * cp,
      dx: -rx * s * cp - ry * c * sp, dy: -rx * s * sp + ry * c * cp };
  };
  const kurven = [];
  let a = punkt(th1);
  for (let i = 1; i <= teile; i++) {
    const b = punkt(th1 + i * schritt);
    kurven.push([a.x + t * a.dx, a.y + t * a.dy, b.x - t * b.dx, b.y - t * b.dy, b.x, b.y]);
    a = b;
  }
  // Der Endpunkt ist der GENANNTE, nicht der gerechnete — sonst schliesst der Ring nicht dicht.
  kurven[kurven.length - 1][4] = x2; kurven[kurven.length - 1][5] = y2;
  return kurven;
}

/**
 * Pfaddaten (`d`) in PDF-Pfadoperatoren uebersetzen.
 * @param {string} d @param {string} tag @returns {string[]}
 */
function _pfadOps(d, tag) {
  const s = String(d);
  const n = s.length;
  let i = 0;
  /** @type {string[]} */
  const ops = [];
  const trenner = () => { while (i < n && (_LEER(s.charCodeAt(i)) || s[i] === ",")) i++; };
  const fehler = () => new Error(`SVG→PDF: Pfad an <${tag}> ist bei Zeichen ${i} nicht lesbar („${s.slice(Math.max(0, i - 12), i + 12)}“).`);
  const NUM = /[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/y;
  const zahl = () => {
    trenner();
    NUM.lastIndex = i;
    const m = NUM.exec(s);
    if (!m) throw fehler();
    i = NUM.lastIndex;
    return Number(m[0]);
  };
  const flagge = () => {
    trenner();
    const c = s[i];
    if (c !== "0" && c !== "1") throw fehler();
    i++;
    return c === "1";
  };
  let x = 0, y = 0, x0 = 0, y0 = 0;            // laufender Punkt, Anfang des Teilpfads
  let kx = 0, ky = 0, letzter = "";            // letzter Kontrollpunkt (fuer S/T)
  let offen = false;
  const kurve = (a, b, c, e, f, g) => { ops.push(`${_z(a)} ${_z(b)} ${_z(c)} ${_z(e)} ${_z(f)} ${_z(g)} c`); };
  trenner();
  let bef = "";
  while (i < n) {
    trenner();
    if (i >= n) break;
    const c = s[i];
    if (/[MmLlHhVvCcSsQqTtAaZz]/.test(c)) { bef = c; i++; }
    else if (!bef || !/[-+.\d]/.test(c)) throw fehler();
    else if (bef === "M") bef = "L"; else if (bef === "m") bef = "l";
    else if (bef === "Z" || bef === "z") throw fehler();
    if (!ops.length && bef !== "M" && bef !== "m") throw fehler();
    const rel = bef === bef.toLowerCase();
    const B = bef.toUpperCase();
    if (B === "Z") {
      if (offen) ops.push("h");
      x = x0; y = y0; offen = false; letzter = "Z";
      continue;
    }
    // Nach „Z“ beginnt ohne neues „M“ ein Teilpfad am alten Anfang.
    if (!offen && B !== "M") { ops.push(`${_z(x)} ${_z(y)} m`); offen = true; }
    if (B === "M") {
      const nx = zahl() + (rel ? x : 0), ny = zahl() + (rel ? y : 0);
      x = x0 = nx; y = y0 = ny;
      ops.push(`${_z(x)} ${_z(y)} m`); offen = true;
    } else if (B === "L") {
      const nx = zahl() + (rel ? x : 0), ny = zahl() + (rel ? y : 0);
      x = nx; y = ny; ops.push(`${_z(x)} ${_z(y)} l`);
    } else if (B === "H") {
      x = zahl() + (rel ? x : 0); ops.push(`${_z(x)} ${_z(y)} l`);
    } else if (B === "V") {
      y = zahl() + (rel ? y : 0); ops.push(`${_z(x)} ${_z(y)} l`);
    } else if (B === "C" || B === "S") {
      let ax, ay;
      if (B === "C") { ax = zahl() + (rel ? x : 0); ay = zahl() + (rel ? y : 0); }
      else if (letzter === "C" || letzter === "S") { ax = 2 * x - kx; ay = 2 * y - ky; }
      else { ax = x; ay = y; }
      const bx = zahl() + (rel ? x : 0), by = zahl() + (rel ? y : 0);
      const nx = zahl() + (rel ? x : 0), ny = zahl() + (rel ? y : 0);
      kurve(ax, ay, bx, by, nx, ny);
      kx = bx; ky = by; x = nx; y = ny;
    } else if (B === "Q" || B === "T") {
      let qx, qy;
      if (B === "Q") { qx = zahl() + (rel ? x : 0); qy = zahl() + (rel ? y : 0); }
      else if (letzter === "Q" || letzter === "T") { qx = 2 * x - kx; qy = 2 * y - ky; }
      else { qx = x; qy = y; }
      const nx = zahl() + (rel ? x : 0), ny = zahl() + (rel ? y : 0);
      kurve(x + 2 / 3 * (qx - x), y + 2 / 3 * (qy - y), nx + 2 / 3 * (qx - nx), ny + 2 / 3 * (qy - ny), nx, ny);
      kx = qx; ky = qy; x = nx; y = ny;
    } else if (B === "A") {
      const rx = zahl(), ry = zahl(), phi = zahl(), gross = flagge(), lauf = flagge();
      const nx = zahl() + (rel ? x : 0), ny = zahl() + (rel ? y : 0);
      const kurven = _bogen(x, y, rx, ry, phi, gross, lauf, nx, ny);
      if (!kurven) { if (x !== nx || y !== ny) ops.push(`${_z(nx)} ${_z(ny)} l`); }
      else for (const k of kurven) kurve(k[0], k[1], k[2], k[3], k[4], k[5]);
      x = nx; y = ny;
    }
    letzter = B;
  }
  return ops;
}

/** Ein Rechteck, wahlweise mit runden Ecken. */
function _rechteckOps(x, y, w, h, rx, ry) {
  if (!(rx > 0) || !(ry > 0)) return [`${_z(x)} ${_z(y)} ${_z(w)} ${_z(h)} re`];
  rx = Math.min(rx, w / 2); ry = Math.min(ry, h / 2);
  const kx = rx * _KAPPA, ky = ry * _KAPPA, r = x + w, u = y + h;
  const c = (a, b, cc, d, e, f) => `${_z(a)} ${_z(b)} ${_z(cc)} ${_z(d)} ${_z(e)} ${_z(f)} c`;
  return [
    `${_z(x + rx)} ${_z(y)} m`, `${_z(r - rx)} ${_z(y)} l`,
    c(r - rx + kx, y, r, y + ry - ky, r, y + ry), `${_z(r)} ${_z(u - ry)} l`,
    c(r, u - ry + ky, r - rx + kx, u, r - rx, u), `${_z(x + rx)} ${_z(u)} l`,
    c(x + rx - kx, u, x, u - ry + ky, x, u - ry), `${_z(x)} ${_z(y + ry)} l`,
    c(x, y + ry - ky, x + rx - kx, y, x + rx, y), "h",
  ];
}

/** Eine Ellipse aus vier Kurven. */
function _ellipseOps(cx, cy, rx, ry) {
  const kx = rx * _KAPPA, ky = ry * _KAPPA;
  const c = (a, b, cc, d, e, f) => `${_z(a)} ${_z(b)} ${_z(cc)} ${_z(d)} ${_z(e)} ${_z(f)} c`;
  return [
    `${_z(cx + rx)} ${_z(cy)} m`,
    c(cx + rx, cy + ky, cx + kx, cy + ry, cx, cy + ry), c(cx - kx, cy + ry, cx - rx, cy + ky, cx - rx, cy),
    c(cx - rx, cy - ky, cx - kx, cy - ry, cx, cy - ry), c(cx + kx, cy - ry, cx + rx, cy - ky, cx + rx, cy),
    "h",
  ];
}

/** Punktliste von polyline/polygon. */
function _punkte(wert, tag) {
  const z = String(wert || "").trim().split(/[\s,]+/).filter(Boolean).map(Number);
  if (z.length % 2 || z.some((v) => !Number.isFinite(v))) {
    throw new Error(`SVG→PDF: Punktliste an <${tag}> ist nicht lesbar.`);
  }
  return z;
}

// ------------------------------------------------------- Bildkopf (rein)

const _B64 = (() => {
  const t = new Int16Array(128).fill(-1);
  const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  for (let i = 0; i < abc.length; i++) t[abc.charCodeAt(i)] = i;
  t[45] = 62; t[95] = 63;                                   // URL-sichere Schreibweise
  return t;
})();

/** Base64 → Bytes, ohne `atob` und ohne Zwischenzeichenkette (mehrere MB gross). */
function _base64(s, von) {
  const n = s.length;
  const out = new Uint8Array(Math.floor((n - von) * 3 / 4) + 3);
  let o = 0, puffer = 0, bits = 0;
  for (let i = von; i < n; i++) {
    const c = s.charCodeAt(i);
    const v = c < 128 ? _B64[c] : -1;
    if (v < 0) {
      if (c === 61 || _LEER(c)) continue;                   // „=“ und Leerraum
      throw new Error("Die Bilddaten sind kein gültiges Base64.");
    }
    puffer = (puffer << 6) | v; bits += 6;
    if (bits >= 8) { bits -= 8; out[o++] = (puffer >> bits) & 0xFF; }
  }
  return out.subarray(0, o);
}

/**
 * Eine Data-URL in Bytes lesen. @returns {{mime:string, bytes:Uint8Array}}
 */
export function datenUrlBytes(url) {
  const u = String(url);
  if (!u.startsWith("data:")) {
    throw new Error("Ein Bild ist keine Data-URL — externe Verweise werden nicht eingebettet.");
  }
  const komma = u.indexOf(",");
  if (komma < 0) throw new Error("Die Data-URL eines Bildes hat keinen Inhalt.");
  const kopf = u.slice(5, komma);
  const mime = (kopf.split(";")[0] || "").trim().toLowerCase();
  if (/;base64$/i.test(kopf)) return { mime, bytes: _base64(u, komma + 1) };
  const text = decodeURIComponent(u.slice(komma + 1));
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i) & 0xFF;
  return { mime, bytes };
}

const _PNG_SIG = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];
const _str4 = (b, p) => String.fromCharCode(b[p], b[p + 1], b[p + 2], b[p + 3]);

/**
 * Die Bloecke eines PNG lesen (ohne zu entpacken).
 * @param {Uint8Array} bytes
 */
function _pngKopf(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let p = 8, breite = 0, hoehe = 0, tiefe = 0, farbtyp = -1, sprung = 0;
  /** @type {Uint8Array[]} */
  const idat = [];
  /** @type {Uint8Array|null} */
  let plte = null, trns = null;
  while (p + 8 <= bytes.length) {
    const len = dv.getUint32(p);
    const typ = _str4(bytes, p + 4);
    const von = p + 8;
    if (von + len > bytes.length) throw new Error("Das PNG ist abgeschnitten.");
    if (typ === "IHDR") {
      breite = dv.getUint32(von); hoehe = dv.getUint32(von + 4);
      tiefe = bytes[von + 8]; farbtyp = bytes[von + 9]; sprung = bytes[von + 12];
    } else if (typ === "PLTE") plte = bytes.subarray(von, von + len);
    else if (typ === "tRNS") trns = bytes.subarray(von, von + len);
    else if (typ === "IDAT") idat.push(bytes.subarray(von, von + len));
    else if (typ === "IEND") break;
    p = von + len + 4;
  }
  const kanaele = /** @type {any} */ ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 })[farbtyp];
  if (!breite || !hoehe || !kanaele || ![1, 2, 4, 8, 16].includes(tiefe) || !idat.length
    || (farbtyp === 3 && (!plte || tiefe === 16)) || (farbtyp !== 0 && farbtyp !== 3 && tiefe < 8)
    || sprung > 1) {
    throw new Error("Das PNG hat einen unlesbaren Kopf.");
  }
  return { breite, hoehe, tiefe, farbtyp, sprung, kanaele, idat, plte, trns };
}

/** EXIF-Ausrichtung (1 … 8) aus einem APP1-Segment, sonst 1. */
function _exifAusrichtung(b, von, len) {
  if (len < 14 || _str4(b, von) !== "Exif") return 1;
  const t = von + 6;
  const klein = b[t] === 0x49;
  const u16 = (p) => (klein ? b[p] | (b[p + 1] << 8) : (b[p] << 8) | b[p + 1]);
  const u32 = (p) => (klein ? (b[p] | (b[p + 1] << 8) | (b[p + 2] << 16) | (b[p + 3] << 24)) >>> 0
    : ((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) >>> 0);
  const ende = von + len;
  const ifd = t + u32(t + 4);
  if (ifd + 2 > ende) return 1;
  const anzahl = u16(ifd);
  for (let i = 0; i < anzahl; i++) {
    const e = ifd + 2 + i * 12;
    if (e + 12 > ende) break;
    if (u16(e) === 0x0112) { const v = u16(e + 8); return v >= 1 && v <= 8 ? v : 1; }
  }
  return 1;
}

/**
 * Der Kopf eines JPEG: Masse, Komponenten, Verfahren, Ausrichtung.
 * @param {Uint8Array} b
 */
function _jpegKopf(b) {
  let p = 2, ausrichtung = 1, adobe = false;
  while (p + 4 <= b.length) {
    if (b[p] !== 0xFF) throw new Error("Das JPEG ist beschädigt (Segmentmarke fehlt).");
    const m = b[p + 1];
    if (m === 0xFF) { p++; continue; }                              // Fuellbyte
    if (m === 0xD8 || (m >= 0xD0 && m <= 0xD7) || m === 0x01) { p += 2; continue; }
    const len = (b[p + 2] << 8) | b[p + 3];
    if (m === 0xE1) ausrichtung = _exifAusrichtung(b, p + 4, len - 2);
    else if (m === 0xEE && len >= 14 && _str4(b, p + 4) === "Adob") adobe = true;
    else if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) {
      return { breite: (b[p + 7] << 8) | b[p + 8], hoehe: (b[p + 5] << 8) | b[p + 6],
        tiefe: b[p + 4], komponenten: b[p + 9], verfahren: m, ausrichtung, adobe };
    } else if (m === 0xDA || m === 0xD9) break;
    p += 2 + len;
  }
  throw new Error("Das JPEG hat keinen lesbaren Bildkopf.");
}

/**
 * Art und Bildmasse eines Bildes aus seinen ersten Bytes — rein und synchron. Die MASSE
 * braucht schon der Umsetzer (Dichte auf dem Blatt, `preserveAspectRatio`).
 * @param {Uint8Array} bytes
 * @returns {{art:'jpeg'|'png'|'webp', breite:number, hoehe:number, ausrichtung:number, kopf:any}}
 *   `breite`/`hoehe` wie GESEHEN (bei EXIF-Ausrichtung 5 … 8 also getauscht)
 */
export function bildKopf(bytes) {
  if (bytes.length > 3 && bytes[0] === 0xFF && bytes[1] === 0xD8) {
    const k = _jpegKopf(bytes);
    const quer = k.ausrichtung >= 5;
    return { art: "jpeg", breite: quer ? k.hoehe : k.breite, hoehe: quer ? k.breite : k.hoehe,
      ausrichtung: k.ausrichtung, kopf: k };
  }
  if (bytes.length > 24 && _PNG_SIG.every((v, i) => bytes[i] === v)) {
    const k = _pngKopf(bytes);
    return { art: "png", breite: k.breite, hoehe: k.hoehe, ausrichtung: 1, kopf: k };
  }
  if (bytes.length > 30 && _str4(bytes, 0) === "RIFF" && _str4(bytes, 8) === "WEBP") {
    const typ = _str4(bytes, 12);
    let breite = 0, hoehe = 0;
    if (typ === "VP8X") {
      breite = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16));
      hoehe = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16));
    } else if (typ === "VP8L") {
      const v = (bytes[21] | (bytes[22] << 8) | (bytes[23] << 16) | (bytes[24] << 24)) >>> 0;
      breite = 1 + (v & 0x3FFF); hoehe = 1 + ((v >>> 14) & 0x3FFF);
    } else if (typ === "VP8 ") {
      breite = (bytes[26] | (bytes[27] << 8)) & 0x3FFF; hoehe = (bytes[28] | (bytes[29] << 8)) & 0x3FFF;
    }
    if (!breite || !hoehe) throw new Error("Das WebP hat einen unlesbaren Kopf.");
    return { art: "webp", breite, hoehe, ausrichtung: 1, kopf: null };
  }
  throw new Error("Das Bildformat wird nicht erkannt (erwartet: JPEG, PNG oder WebP).");
}

/**
 * EXIF-Ausrichtung als Abbildung des GESPEICHERTEN Bildes (u nach rechts, v nach unten) auf
 * das GESEHENE (X nach rechts, Y nach unten): X = a·u + b·v + c, Y = d·u + e·v + f.
 */
const _AUSRICHTUNG = [null,
  [1, 0, 0, 0, 1, 0], [-1, 0, 1, 0, 1, 0], [-1, 0, 1, 0, -1, 1], [1, 0, 0, 0, -1, 1],
  [0, 1, 0, 1, 0, 0], [0, -1, 1, 1, 0, 0], [0, -1, 1, -1, 0, 1], [0, 1, 0, -1, 0, 1]];

// ------------------------------------------------------- Der Umsetzer

/** Attribute ohne Darstellung. */
const _STUMM = new Set(["class", "id", "role", "xmlns", "xmlns:xlink", "version", "xml:space", "lang"]);

/** Darstellungsattribute — an jedem zeichnenden Element und an Gruppen erlaubt. */
const _DARSTELLUNG = new Set(["fill", "stroke", "stroke-width", "stroke-dasharray",
  "stroke-dashoffset", "stroke-linecap", "stroke-linejoin", "stroke-miterlimit", "fill-rule",
  "fill-opacity", "stroke-opacity", "opacity", "font-size", "font-family", "font-weight",
  "text-anchor", "letter-spacing", "transform", "clip-path"]);

/** Eigene Attribute je Element. Was hier nicht steht, ist ein Fehler. */
const _EIGEN = {
  svg: ["x", "y", "width", "height", "viewBox", "preserveAspectRatio"],
  g: [], defs: [], title: [], desc: [], clipPath: ["clipPathUnits"],
  rect: ["x", "y", "width", "height", "rx", "ry"],
  circle: ["cx", "cy", "r"], ellipse: ["cx", "cy", "rx", "ry"],
  line: ["x1", "y1", "x2", "y2"], polyline: ["points"], polygon: ["points"], path: ["d"],
  text: ["x", "y"],
  image: ["x", "y", "width", "height", "href", "xlink:href", "preserveAspectRatio"],
};

/** Die Elemente der Teilmenge — fuer Test und Doku. */
export const SVG_ELEMENTE = Object.freeze(Object.keys(_EIGEN));
/** Die Darstellungsattribute der Teilmenge — fuer Test und Doku. */
export const SVG_DARSTELLUNG = Object.freeze([..._DARSTELLUNG]);
/** Alle Attribute, die der Umsetzer kennt (eigene, Darstellung, stumme) — fuer den Test. */
export const SVG_ATTRIBUTE = Object.freeze([...new Set([...Object.values(_EIGEN).flat(), ..._DARSTELLUNG, ..._STUMM])]);

const _STIL0 = Object.freeze({
  fill: /** @type {null|{rgb:string,a:number}} */ ({ rgb: "0 0 0", a: 1 }),
  stroke: /** @type {null|{rgb:string,a:number}} */ (null),
  sw: 1, dash: "", dashoff: 0, cap: 0, join: 0, miter: 4, evenodd: false,
  fillOp: 1, strokeOp: 1, fs: 16, fett: false, anker: "start", sperrung: 0,
});

/** `preserveAspectRatio` lesen. */
function _par(wert, tag) {
  const t = String(wert == null ? "xMidYMid meet" : wert).trim();
  if (t === "none") return { keine: true, ax: 0, ay: 0, schnitt: false };
  const m = /^x(Min|Mid|Max)Y(Min|Mid|Max)(?:\s+(meet|slice))?$/.exec(t);
  if (!m) throw new Error(`SVG→PDF: preserveAspectRatio „${t}“ an <${tag}> wird nicht umgesetzt.`);
  const f = { Min: 0, Mid: 0.5, Max: 1 };
  return { keine: false, ax: /** @type {any} */ (f)[m[1]], ay: /** @type {any} */ (f)[m[2]], schnitt: m[3] === "slice" };
}

/**
 * Ein Blatt-SVG in einen PDF-Inhaltsstrom uebersetzen — rein und synchron.
 *
 * Das Wurzel-`<svg>` wird mit seiner `viewBox` in das Rechteck `platz` gesetzt (Papier-mm von
 * der OBEREN linken Papierecke); die Einheit des Inhaltsstroms ist danach Papier-mm.
 *
 * @param {string} svg
 * @param {{x_mm:number, y_mm:number, breite_mm:number, hoehe_mm:number, papier_hoehe_mm:number}} platz
 * @param {{dpi_max?:number}} [opt]  Grenze der Bilddichte (Vorgabe `BILD_DPI_MAX`)
 * @returns {{inhalt:string, schriften:string[], deckungen:Array<{name:string, ca:number, CA:number}>,
 *   bilder:Array<{name:string, url:string, kopf:ReturnType<typeof bildKopf>, bytes:Uint8Array,
 *     breite_mm:number, hoehe_mm:number, dpi:number, ziel:null|{breite:number, hoehe:number},
 *     durchgereicht:boolean}>,
 *   nicht_darstellbar:string[],
 *   statistik:{pfade:number, texte:number, bilder:number, striche:Record<string,number>,
 *     strich_min_mm:number|null, striche_duenn:number}}}
 */
export function svgInhalt(svg, platz, opt = {}) {
  const dpiMax = Number.isFinite(opt.dpi_max) ? Number(opt.dpi_max) : BILD_DPI_MAX;
  const dok = _lies(String(svg));
  const wurzeln = dok.kinder.filter((k) => k.tag === "svg");
  if (wurzeln.length !== 1 || dok.kinder.length !== 1) {
    throw new Error("SVG→PDF: erwartet wird genau ein <svg>-Wurzelelement.");
  }

  // --- Zustand des Inhaltsstroms: nur AENDERUNGEN werden geschrieben ---------------------
  /** @type {string[]} */
  const aus = [];
  /** @type {Record<string,string>} */
  let zs = { fill: "", stroke: "", w: "", dash: "", cap: "", join: "", miter: "", gs: "1|1", tc: "0" };
  /** @type {Array<Record<string,string>>} */
  const zsStapel = [];
  const q = () => { aus.push("q"); zsStapel.push(zs); zs = { ...zs }; };
  const Q = () => { aus.push("Q"); zs = /** @type {any} */ (zsStapel.pop()); };
  const setze = (feld, wert, op) => { if (zs[feld] !== wert) { zs[feld] = wert; aus.push(op); } };

  /** @type {Map<string, {name:string, ca:number, CA:number}>} */
  const deckungen = new Map();
  const deckung = (ca, CA) => {
    const key = `${_z(ca)}|${_z(CA)}`;
    if (zs.gs === key) return;
    let d = deckungen.get(key);
    if (!d) { d = { name: "GS" + deckungen.size, ca: Number(_z(ca)), CA: Number(_z(CA)) }; deckungen.set(key, d); }
    zs.gs = key; aus.push(`/${d.name} gs`);
  };

  /** @type {Set<string>} */
  const schriften = new Set();
  /** @type {Map<string, any>} */
  const bilder = new Map();
  /** Bildplatzierungen: ihre Matrix steht erst fest, wenn die Dichte jedes Bildes bekannt ist. */
  /** @type {Array<{idx:number, e:any, bx:number, by:number, bw:number, bh:number}>} */
  const platzierungen = [];
  /** @type {Set<string>} */
  const fehlend = new Set();
  const stat = { pfade: 0, texte: 0, bilder: 0, striche: /** @type {Record<string,number>} */ ({}),
    strich_min_mm: /** @type {number|null} */ (null), striche_duenn: 0 };

  // --- Klipppfade: Kennung → Knoten (ein Verweis darf vor der Definition stehen) -------------
  /** @type {Map<string, Knoten>} */
  const klipp = new Map();
  (function sammle(k) {
    if (k.tag === "clipPath") {
      if (!k.attr.id) throw new Error("SVG→PDF: <clipPath> ohne id.");
      if (klipp.has(k.attr.id)) throw new Error(`SVG→PDF: clipPath „${k.attr.id}“ ist doppelt definiert.`);
      klipp.set(k.attr.id, k);
    }
    for (const c of k.kinder) sammle(c);
  })(dok);

  /** Attribute pruefen und den geerbten Stil fortschreiben. */
  function stil(k, eltern) {
    const eigen = /** @type {any} */ (_EIGEN)[k.tag];
    if (!eigen) throw new Error(`SVG→PDF: das Element <${k.tag}> wird nicht umgesetzt.`);
    const s = { ...eltern };
    /** @type {{transform:number[]|null, clip:string|null, opacity:number}} */
    const lokal = { transform: null, clip: null, opacity: 1 };
    for (const name of Object.keys(k.attr)) {
      const wert = k.attr[name];
      if (_STUMM.has(name) || name.startsWith("data-") || name.startsWith("aria-")) continue;
      if (eigen.includes(name)) continue;
      if (!_DARSTELLUNG.has(name)) {
        throw new Error(`SVG→PDF: das Attribut „${name}“ an <${k.tag}> wird nicht umgesetzt.`);
      }
      const nichtDa = () => new Error(`SVG→PDF: „${name}="${String(wert).slice(0, 40)}"“ an <${k.tag}> wird nicht umgesetzt.`);
      switch (name) {
        case "fill": s.fill = _farbe(wert, name, k.tag); break;
        case "stroke": s.stroke = _farbe(wert, name, k.tag); break;
        case "stroke-width": s.sw = _zahl(wert, name, k.tag); if (s.sw < 0) throw nichtDa(); break;
        case "stroke-dasharray": {
          const t = String(wert).trim();
          if (t === "none" || t === "") { s.dash = ""; break; }
          const z = t.split(/[\s,]+/).filter(Boolean).map(Number);
          if (z.some((v) => !Number.isFinite(v) || v < 0)) throw nichtDa();
          s.dash = z.every((v) => v === 0) ? "" : z.map(_z).join(" ");
          break;
        }
        case "stroke-dashoffset": s.dashoff = _zahl(wert, name, k.tag); break;
        case "stroke-linecap": {
          const i = ["butt", "round", "square"].indexOf(String(wert).trim());
          if (i < 0) throw nichtDa();
          s.cap = i; break;
        }
        case "stroke-linejoin": {
          const i = ["miter", "round", "bevel"].indexOf(String(wert).trim());
          if (i < 0) throw nichtDa();
          s.join = i; break;
        }
        case "stroke-miterlimit": s.miter = _zahl(wert, name, k.tag); if (s.miter < 1) throw nichtDa(); break;
        case "fill-rule": {
          const t = String(wert).trim();
          if (t !== "evenodd" && t !== "nonzero") throw nichtDa();
          s.evenodd = t === "evenodd"; break;
        }
        case "fill-opacity": s.fillOp = Math.max(0, Math.min(1, _zahl(wert, name, k.tag))); break;
        case "stroke-opacity": s.strokeOp = Math.max(0, Math.min(1, _zahl(wert, name, k.tag))); break;
        case "opacity": lokal.opacity = Math.max(0, Math.min(1, _zahl(wert, name, k.tag))); break;
        case "font-size": s.fs = _zahl(wert, name, k.tag); if (!(s.fs > 0)) throw nichtDa(); break;
        case "font-family": break;                       // jede Familie wird Helvetica
        case "font-weight": {
          const t = String(wert).trim();
          if (t === "bold" || t === "bolder") s.fett = true;
          else if (t === "normal" || t === "lighter") s.fett = false;
          else if (/^\d{3,4}$/.test(t)) s.fett = Number(t) >= 600;
          else throw nichtDa();
          break;
        }
        case "text-anchor": {
          const t = String(wert).trim();
          if (!["start", "middle", "end"].includes(t)) throw nichtDa();
          s.anker = t; break;
        }
        case "letter-spacing": {
          const t = String(wert).trim();
          s.sperrung = t === "normal" ? 0 : _zahl(t, name, k.tag); break;
        }
        case "transform": lokal.transform = _transform(wert, k.tag); break;
        case "clip-path": {
          const t = String(wert).trim();
          if (t === "none") break;
          const m = /^url\(\s*["']?#([^"')\s]+)["']?\s*\)$/.exec(t);
          if (!m) throw nichtDa();
          if (!klipp.has(m[1])) throw new Error(`SVG→PDF: clip-path verweist auf „#${m[1]}“ — den Klipppfad gibt es nicht.`);
          lokal.clip = m[1]; break;
        }
        default: throw nichtDa();
      }
    }
    return { s, lokal };
  }

  /** Die Pfadoperatoren einer Grundform (ohne Malen), oder null fuer „nichts zu zeichnen“. */
  function formOps(k) {
    const a = k.attr, t = k.tag;
    if (t === "rect") {
      const w = _zahl(a.width, "width", t), h = _zahl(a.height, "height", t);
      if (!(w > 0) || !(h > 0)) return null;
      let rx = a.rx == null ? null : _zahl(a.rx, "rx", t), ry = a.ry == null ? null : _zahl(a.ry, "ry", t);
      if (rx == null) rx = ry; if (ry == null) ry = rx;
      return _rechteckOps(_zahl(a.x, "x", t, 0), _zahl(a.y, "y", t, 0), w, h, rx || 0, ry || 0);
    }
    if (t === "circle") {
      const r = _zahl(a.r, "r", t);
      return r > 0 ? _ellipseOps(_zahl(a.cx, "cx", t, 0), _zahl(a.cy, "cy", t, 0), r, r) : null;
    }
    if (t === "ellipse") {
      const rx = _zahl(a.rx, "rx", t), ry = _zahl(a.ry, "ry", t);
      return rx > 0 && ry > 0 ? _ellipseOps(_zahl(a.cx, "cx", t, 0), _zahl(a.cy, "cy", t, 0), rx, ry) : null;
    }
    if (t === "line") {
      return [`${_z(_zahl(a.x1, "x1", t, 0))} ${_z(_zahl(a.y1, "y1", t, 0))} m`,
        `${_z(_zahl(a.x2, "x2", t, 0))} ${_z(_zahl(a.y2, "y2", t, 0))} l`];
    }
    if (t === "polyline" || t === "polygon") {
      const z = _punkte(a.points, t);
      if (z.length < 4) return null;
      const ops = [`${_z(z[0])} ${_z(z[1])} m`];
      for (let i = 2; i < z.length; i += 2) ops.push(`${_z(z[i])} ${_z(z[i + 1])} l`);
      if (t === "polygon") ops.push("h");
      return ops;
    }
    if (t === "path") {
      if (a.d == null) throw new Error("SVG→PDF: <path> ohne „d“.");
      const ops = _pfadOps(a.d, t);
      return ops.length ? ops : null;
    }
    return null;
  }

  /** Einen Klipppfad im AKTUELLEN Nutzerraum setzen (nach `q`). */
  function klippe(id) {
    const k = /** @type {Knoten} */ (klipp.get(id));
    if (k.attr.clipPathUnits && k.attr.clipPathUnits !== "userSpaceOnUse") {
      throw new Error("SVG→PDF: clipPathUnits wird nur als userSpaceOnUse umgesetzt.");
    }
    let evenodd = false, etwas = false;
    for (const c of k.kinder) {
      if (c.tag === "title" || c.tag === "desc") continue;
      if (!["rect", "circle", "ellipse", "polygon", "path"].includes(c.tag)) {
        throw new Error(`SVG→PDF: <${c.tag}> in einem Klipppfad wird nicht umgesetzt.`);
      }
      for (const name of Object.keys(c.attr)) {
        if (_STUMM.has(name) || name.startsWith("data-") || /** @type {any} */ (_EIGEN)[c.tag].includes(name)
          || name === "fill" || name === "stroke") continue;
        if (name === "clip-rule" || name === "fill-rule") { evenodd = c.attr[name].trim() === "evenodd"; continue; }
        throw new Error(`SVG→PDF: das Attribut „${name}“ in einem Klipppfad wird nicht umgesetzt.`);
      }
      const ops = formOps(c);
      if (ops) { aus.push(ops.join(" ")); etwas = true; }
    }
    // Ein leerer Klipppfad klippt ALLES weg — ein leeres Rechteck sagt genau das.
    if (!etwas) aus.push("0 0 0 0 re");
    aus.push(evenodd ? "W* n" : "W n");
  }

  /** Fuellung und Strich einer Form setzen und malen. */
  function male(ops, s, lokal, M, nurStrich) {
    const fill = nurStrich ? null : s.fill;
    const fa = fill ? fill.a * s.fillOp * lokal.opacity : 0;
    const sa = s.stroke ? s.stroke.a * s.strokeOp * lokal.opacity : 0;
    // PDF-Breite 0 waere die Haarlinie des Geraets: ein Strich ohne Breite wird NICHT gestrichen.
    const mitStrich = !!s.stroke && s.sw > 0 && sa > 0;
    const mitFill = !!fill && fa > 0;
    if (!mitFill && !mitStrich) return;
    deckung(mitFill ? fa : 1, mitStrich ? sa : 1);
    if (mitFill) setze("fill", /** @type {any} */ (fill).rgb, `${/** @type {any} */ (fill).rgb} rg`);
    if (mitStrich) {
      setze("stroke", s.stroke.rgb, `${s.stroke.rgb} RG`);
      setze("w", _z(s.sw), `${_z(s.sw)} w`);
      const dash = s.dash ? `[${s.dash}] ${_z(s.dashoff)}` : "[] 0";
      setze("dash", dash, `${dash} d`);
      setze("cap", String(s.cap), `${s.cap} J`);
      setze("join", String(s.join), `${s.join} j`);
      setze("miter", _z(s.miter), `${_z(s.miter)} M`);
      const mm = Math.round(s.sw * _skala(M) * 1000) / 1000;
      const key = String(mm);
      stat.striche[key] = (stat.striche[key] || 0) + 1;
      if (stat.strich_min_mm == null || mm < stat.strich_min_mm) stat.strich_min_mm = mm;
      if (mm < DUENN_MM) stat.striche_duenn++;
    }
    const op = mitFill && mitStrich ? (s.evenodd ? "B*" : "B") : mitFill ? (s.evenodd ? "f*" : "f") : "S";
    aus.push(ops.join(" ") + " " + op);
    stat.pfade++;
  }

  /** PDF-Zeichenkette aus WinAnsi-Codes. */
  const pdfKette = (codes) => {
    let t = "(";
    for (const c of codes) {
      if (c === 0x28 || c === 0x29 || c === 0x5C) t += "\\" + String.fromCharCode(c);
      else if (c < 32 || c > 126) t += "\\" + c.toString(8).padStart(3, "0");
      else t += String.fromCharCode(c);
    }
    return t + ")";
  };

  function text(k, s, lokal) {
    for (const c of k.kinder) {
      if (c.tag !== "title" && c.tag !== "desc") {
        throw new Error(`SVG→PDF: <${c.tag}> in <text> wird nicht umgesetzt.`);
      }
    }
    // Leerraum wie im Browser (xml:space="default"): zusammenziehen und beschneiden.
    const inhalt = k.text.replace(/[\t\n\r ]+/g, " ").trim();
    if (!inhalt) return;
    if (s.stroke && s.sw > 0) {
      throw new Error("SVG→PDF: umrandeter Text (stroke an <text>) wird nicht umgesetzt.");
    }
    if (!s.fill) return;
    const fa = s.fill.a * s.fillOp * lokal.opacity;
    if (!(fa > 0)) return;
    const x = _zahl(k.attr.x, "x", "text", 0), y = _zahl(k.attr.y, "y", "text", 0);
    const { laeufe, fehlend: f } = textLaeufe(inhalt, s.fett);
    for (const z of f) fehlend.add(z);
    let breite = 0;
    for (const l of laeufe) breite += l.breite * s.fs / 1000 + l.codes.length * s.sperrung;
    let cx = s.anker === "middle" ? x - breite / 2 : s.anker === "end" ? x - breite : x;
    deckung(fa, 1);
    setze("fill", s.fill.rgb, `${s.fill.rgb} rg`);
    let offen = false;
    const BT = () => { if (!offen) { aus.push("BT"); offen = true; } };
    const ET = () => { if (offen) { aus.push("ET"); offen = false; } };
    for (const l of laeufe) {
      const b = l.breite * s.fs / 1000 + l.codes.length * s.sperrung;
      if (l.art === "WARN") {
        // ⚠ steht in keiner Standardschrift: gezeichnet als Dreieck mit Ausrufezeichen.
        ET();
        const e = s.fs, X = (v) => _z(cx + v * e), Y = (v) => _z(y - v * e);
        aus.push(`${X(0.05)} ${Y(0)} m ${X(0.85)} ${Y(0)} l ${X(0.45)} ${Y(0.72)} l h `
          + `${X(0.19)} ${Y(0.08)} m ${X(0.45)} ${Y(0.55)} l ${X(0.71)} ${Y(0.08)} l h `
          + `${X(0.415)} ${Y(0.2)} m ${X(0.485)} ${Y(0.2)} l ${X(0.485)} ${Y(0.42)} l ${X(0.415)} ${Y(0.42)} l h `
          + `${X(0.415)} ${Y(0.11)} m ${X(0.485)} ${Y(0.11)} l ${X(0.485)} ${Y(0.17)} l ${X(0.415)} ${Y(0.17)} l h f*`);
        stat.pfade++;
      } else {
        BT();
        const fs = s.fs * (l.art === "ZD" || l.art === "SY" ? /** @type {any} */ (_FAKTOR)[l.art] : 1);
        schriften.add(l.art);
        aus.push(`/${l.art} ${_z(fs)} Tf`);
        setze("tc", _z(s.sperrung), `${_z(s.sperrung)} Tc`);
        // Der Nutzerraum laeuft nach UNTEN; die Textmatrix dreht die Zeichen wieder aufrecht.
        aus.push(`1 0 0 -1 ${_z(cx)} ${_z(y)} Tm`);
        aus.push(`${pdfKette(l.codes)} Tj`);
      }
      cx += b;
    }
    ET();
    stat.texte++;
  }

  function bild(k, s, lokal, M) {
    const a = k.attr;
    const url = a.href != null ? a.href : a["xlink:href"];
    if (url == null) throw new Error("SVG→PDF: <image> ohne href.");
    const w = _zahl(a.width, "width", "image"), h = _zahl(a.height, "height", "image");
    if (!(w > 0) || !(h > 0)) return;
    const deck = lokal.opacity;
    if (!(deck > 0)) return;
    let e = bilder.get(url);
    if (!e) {
      const d = datenUrlBytes(url);
      e = { name: "Im" + bilder.size, url, bytes: d.bytes, kopf: bildKopf(d.bytes), breite_mm: 0, hoehe_mm: 0,
        dpi: 0, ziel: null, durchgereicht: false };
      bilder.set(url, e);
    }
    const x = _zahl(a.x, "x", "image", 0), y = _zahl(a.y, "y", "image", 0);
    const par = _par(a.preserveAspectRatio, "image");
    let bx = x, by = y, bw = w, bh = h;
    if (!par.keine) {
      const f = par.schnitt ? Math.max(w / e.kopf.breite, h / e.kopf.hoehe) : Math.min(w / e.kopf.breite, h / e.kopf.hoehe);
      bw = e.kopf.breite * f; bh = e.kopf.hoehe * f;
      bx = x + (w - bw) * par.ax; by = y + (h - bh) * par.ay;
    }
    // Groesste Darstellung auf dem Papier — daran haengt die Dichte (BILD_DPI_MAX).
    const sk = _skala(M);
    const breiteMm = bw * sk, hoeheMm = bh * sk;
    if (breiteMm * hoeheMm > e.breite_mm * e.hoehe_mm) {
      e.breite_mm = breiteMm; e.hoehe_mm = hoeheMm;
      e.dpi = Math.max(e.kopf.breite / (breiteMm / 25.4), e.kopf.hoehe / (hoeheMm / 25.4));
    }
    q();
    if (par.schnitt) aus.push(`${_z(x)} ${_z(y)} ${_z(w)} ${_z(h)} re W n`);
    deckung(deck, 1);
    platzierungen.push({ idx: aus.length, e, bx, by, bw, bh });
    aus.push("");                                       // die Matrix folgt nach dem Durchlauf
    aus.push(`/${e.name} Do`);
    Q();
    stat.bilder++;
    void s;
  }

  /** Ein (verschachteltes) `<svg>`: Sichtfenster, Klippung, viewBox-Abbildung. */
  function sichtfenster(k, s, M, x, y, w, h) {
    if (!(w > 0) || !(h > 0)) return;
    let vb = [0, 0, w, h];
    if (k.attr.viewBox != null) {
      vb = String(k.attr.viewBox).trim().split(/[\s,]+/).map(Number);
      if (vb.length !== 4 || vb.some((v) => !Number.isFinite(v)) || !(vb[2] > 0) || !(vb[3] > 0)) {
        throw new Error(`SVG→PDF: viewBox „${k.attr.viewBox}“ ist nicht lesbar.`);
      }
    }
    const par = _par(k.attr.preserveAspectRatio, "svg");
    let sx = w / vb[2], sy = h / vb[3], tx = x, ty = y;
    if (!par.keine) {
      const f = par.schnitt ? Math.max(sx, sy) : Math.min(sx, sy);
      tx = x + (w - vb[2] * f) * par.ax; ty = y + (h - vb[3] * f) * par.ay;
      sx = sy = f;
    }
    const T = [sx, 0, 0, sy, tx - vb[0] * sx, ty - vb[1] * sy];
    q();
    // Ein <svg> klippt auf sein Sichtfenster (overflow: hidden ist dort die Vorgabe).
    aus.push(`${_z(x)} ${_z(y)} ${_z(w)} ${_z(h)} re W n`);
    const einheit = T[0] === 1 && T[3] === 1 && T[4] === 0 && T[5] === 0;
    if (!einheit) aus.push(_cm(T));
    const M2 = _mal(M, T);
    for (const c of k.kinder) zeichne(c, s, M2);
    Q();
  }

  function zeichne(k, eltern, M) {
    const t = k.tag;
    if (t === "title" || t === "desc") {
      if (k.kinder.length) throw new Error(`SVG→PDF: <${t}> mit Kindelementen wird nicht umgesetzt.`);
      return;
    }
    const { s, lokal } = stil(k, eltern);
    if (t === "clipPath") return;                       // wirkt nur ueber clip-path
    if (t === "defs") {
      for (const c of k.kinder) {
        if (c.tag !== "clipPath") throw new Error(`SVG→PDF: <${c.tag}> in <defs> wird nicht umgesetzt.`);
      }
      return;
    }
    const gruppe = t === "g" || t === "svg";
    if (gruppe && lokal.opacity !== 1) {
      throw new Error(`SVG→PDF: „opacity“ an <${t}> (Gruppendeckung) wird nicht umgesetzt.`);
    }
    if (!gruppe && t !== "text" && k.kinder.some((c) => c.tag !== "title" && c.tag !== "desc")) {
      throw new Error(`SVG→PDF: Kindelemente in <${t}> werden nicht umgesetzt.`);
    }
    const eigenerRaum = !!lokal.transform || !!lokal.clip;
    let M2 = M;
    if (eigenerRaum) {
      q();
      if (lokal.transform) { aus.push(_cm(lokal.transform)); M2 = _mal(M, lokal.transform); }
      if (lokal.clip) klippe(lokal.clip);
    }
    if (t === "g") {
      for (const c of k.kinder) zeichne(c, s, M2);
    } else if (t === "svg") {
      sichtfenster(k, s, M2, _zahl(k.attr.x, "x", t, 0), _zahl(k.attr.y, "y", t, 0),
        _zahl(k.attr.width, "width", t), _zahl(k.attr.height, "height", t));
    } else if (t === "text") {
      text(k, s, lokal);
    } else if (t === "image") {
      bild(k, s, lokal, M2);
    } else {
      const ops = formOps(k);
      // Linie und offener Linienzug: die Linie hat keine Flaeche; der Linienzug fuellt wie im SVG.
      if (ops) male(ops, s, lokal, M2, t === "line");
    }
    if (eigenerRaum) Q();
  }

  // --- Das Blatt: Papier-mm von oben links, y nach unten ------------------------------------
  const w0 = wurzeln[0];
  const { s: s0, lokal: l0 } = stil(w0, _STIL0);
  if (l0.transform || l0.clip || l0.opacity !== 1) {
    throw new Error("SVG→PDF: transform/clip-path/opacity am Wurzelelement werden nicht umgesetzt.");
  }
  q();
  aus.push(`${_z6(PT_JE_MM)} 0 0 ${_z6(-PT_JE_MM)} 0 ${_z(platz.papier_hoehe_mm * PT_JE_MM)} cm`);
  sichtfenster(w0, s0, _EINS, platz.x_mm, platz.y_mm, platz.breite_mm, platz.hoehe_mm);
  Q();

  // --- Bilder: Dichte auf dem Blatt → Durchreichen oder Herunterrechnen -----------------------
  for (const e of bilder.values()) {
    // Zielgroesse nur, wenn die Dichte die Grenze ueberschreitet (mit etwas Luft gegen Rundung:
    // ein Plan mit „genau 600 dpi“ wird nicht angefasst). Hochgerechnet wird nie.
    if (e.dpi > dpiMax * 1.005 && e.breite_mm > 0 && e.hoehe_mm > 0) {
      const zb = Math.max(1, Math.round(e.breite_mm / 25.4 * dpiMax));
      const zh = Math.max(1, Math.round(e.hoehe_mm / 25.4 * dpiMax));
      if (zb < e.kopf.breite && zh < e.kopf.hoehe) e.ziel = { breite: zb, hoehe: zh };
    }
    e.durchgereicht = !e.ziel && (e.kopf.art === "png"
      ? !!_pngDurchreichbar(e.kopf.kopf) : e.kopf.art === "jpeg" && _jpegDurchreichbar(e.kopf.kopf));
  }
  for (const p of platzierungen) {
    // Ein DURCHGEREICHTES JPEG liegt gespeichert wie aufgenommen; seine EXIF-Ausrichtung traegt
    // die Platzierung. Dekodierte Bildpunkte kommen schon ausgerichtet aus dem Browser.
    const jpegRoh = p.e.kopf.art === "jpeg" && p.e.durchgereicht;
    const o = /** @type {number[]} */ ((jpegRoh && _AUSRICHTUNG[p.e.kopf.ausrichtung]) || _AUSRICHTUNG[1]);
    // Bildraum des PDF: Einheitsquadrat, Ursprung UNTEN links (u = a, v = 1 − b).
    aus[p.idx] = _cm([p.bw * o[0], p.bh * o[3], -p.bw * o[1], -p.bh * o[4],
      p.bx + p.bw * (o[1] + o[2]), p.by + p.bh * (o[4] + o[5])]);
  }

  return {
    inhalt: aus.join("\n") + "\n",
    schriften: [...schriften].sort(),
    deckungen: [...deckungen.values()],
    bilder: [...bilder.values()],
    nicht_darstellbar: [...fehlend],
    statistik: stat,
  };
}

// ------------------------------------------------------------ Kompression

const _ENC = new TextEncoder();
const _ascii = (s) => _ENC.encode(s);

/** Gibt es den `CompressionStream` der Laufzeit? */
const _hatFlate = () => typeof CompressionStream === "function";

/**
 * Bytes als zlib-Strom (`/FlateDecode`) packen. Ohne `CompressionStream` → null.
 * @param {Uint8Array} bytes @returns {Promise<Uint8Array|null>}
 */
export async function flate(bytes) {
  if (!_hatFlate()) return null;
  const cs = new CompressionStream("deflate");
  const fertig = new Response(cs.readable).arrayBuffer();
  const w = cs.writable.getWriter();
  await w.write(bytes);
  await w.close();
  return new Uint8Array(await fertig);
}

/** Eine laufende Flate-Senke: Zeilen hinein, am Ende der gepackte Strom heraus. */
function _flateSenke() {
  const cs = new CompressionStream("deflate");
  const fertig = new Response(cs.readable).arrayBuffer();
  const w = cs.writable.getWriter();
  let puffer = new Uint8Array(1 << 18), voll = 0;
  return {
    /** @param {Uint8Array} b */
    async schreibe(b) {
      if (voll + b.length > puffer.length) {
        if (voll) { await w.write(puffer.subarray(0, voll)); puffer = new Uint8Array(Math.max(1 << 18, b.length)); voll = 0; }
        if (b.length > puffer.length) puffer = new Uint8Array(b.length);
      }
      puffer.set(b, voll); voll += b.length;
    },
    async ende() {
      if (voll) await w.write(puffer.subarray(0, voll));
      await w.close();
      return new Uint8Array(await fertig);
    },
  };
}

// ------------------------------------------------------- PNG lesen/schreiben

/** Die Zeilen eines PNG entfiltern (in place). `bpp` = Bytes je Bildpunkt (mindestens 1). */
function _entfiltere(typ, zeile, vor, bpp) {
  const n = zeile.length;
  if (typ === 0) return;
  if (typ === 1) { for (let i = bpp; i < n; i++) zeile[i] = (zeile[i] + zeile[i - bpp]) & 0xFF; return; }
  if (typ === 2) { for (let i = 0; i < n; i++) zeile[i] = (zeile[i] + vor[i]) & 0xFF; return; }
  if (typ === 3) {
    for (let i = 0; i < n; i++) zeile[i] = (zeile[i] + (((i >= bpp ? zeile[i - bpp] : 0) + vor[i]) >> 1)) & 0xFF;
    return;
  }
  if (typ === 4) {
    for (let i = 0; i < n; i++) {
      const a = i >= bpp ? zeile[i - bpp] : 0, b = vor[i], c = i >= bpp ? vor[i - bpp] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      zeile[i] = (zeile[i] + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 0xFF;
    }
    return;
  }
  throw new Error("Das PNG benutzt einen unbekannten Zeilenfilter.");
}

/** Die entpackten IDAT-Daten als Folge von Bytebloecken. */
async function* _pngEntpackt(idat) {
  if (typeof DecompressionStream !== "function") {
    throw new Error("Dieser Browser kann PNG-Daten nicht entpacken (DecompressionStream fehlt).");
  }
  // Entpackt wird der ROHE Deflate-Strom: der zlib-Rahmen (2 Bytes Kopf, 4 Bytes Adler-32) wird
  // abgestreift. Browser pruefen die Adler-Summe eines PNG nicht; ein Bild, das im Lageplan zu
  // sehen ist, darf hier nicht an einer falschen Pruefsumme scheitern.
  const gesamt = idat.reduce((n, b) => n + b.length, 0);
  if (gesamt < 7) throw new Error("Die Bilddaten des PNG sind unvollständig.");
  const ds = new DecompressionStream("deflate-raw");
  const w = ds.writable.getWriter();
  const schreiben = (async () => {
    let pos = 0;
    for (const b of idat) {
      const von = Math.max(0, 2 - pos), bis = Math.min(b.length, gesamt - 4 - pos);
      if (bis > von) await w.write(b.subarray(von, bis));
      pos += b.length;
    }
    await w.close();
  })();
  schreiben.catch(() => {});
  const r = ds.readable.getReader();
  try {
    for (;;) {
      const { value, done } = await r.read();
      if (done) break;
      if (value && value.length) yield value;
    }
    await schreiben;
  } catch (e) {
    const grund = e && ((e.cause && e.cause.message) || e.message || e.code || e.name);
    throw new Error("Die Bilddaten des PNG sind beschädigt" + (grund ? ` (${grund})` : "") + ".");
  }
}

/** Abtastwerte unter 8 Bit einer Zeile auf je ein Byte entpacken (`skaliere`: auf 0 … 255 strecken). */
function _entpackeBits(zeile, tiefe, anzahl, skaliere, ziel) {
  const max = (1 << tiefe) - 1, f = skaliere ? 255 / max : 1;
  for (let i = 0; i < anzahl; i++) {
    const bit = i * tiefe;
    const v = (zeile[bit >> 3] >> (8 - tiefe - (bit & 7))) & max;
    ziel[i] = Math.round(v * f);
  }
}

const _ADAM7 = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]];

/**
 * Die Zeilen eines PNG ENTFILTERT liefern — je Zeile `kanaele` Abtastwerte je Bildpunkt mit
 * `tiefeAus` Bit (8 oder 16; Werte unter 8 Bit werden auf ein Byte entpackt, Graustufen dabei
 * auf 0 … 255 gestreckt, Palettenindizes bleiben Indizes). Ohne Zeilensprung laufend (der
 * Speicher bleibt bei zwei Zeilen), mit Zeilensprung nach vollstaendigem Entpacken.
 * @param {ReturnType<typeof _pngKopf>} k
 */
async function* _pngZeilen(k) {
  const tiefeAus = k.tiefe === 16 ? 16 : 8;
  const byteJeWert = tiefeAus / 8;
  const ausLen = k.breite * k.kanaele * byteJeWert;
  const bpp = Math.max(1, (k.kanaele * k.tiefe) >> 3);
  const zeilenBytes = (b) => Math.ceil(b * k.kanaele * k.tiefe / 8);
  const gestreckt = k.farbtyp === 0;
  if (!k.sprung) {
    const zb = zeilenBytes(k.breite);
    let vor = new Uint8Array(zb), akt = new Uint8Array(zb);
    let filter = -1, voll = 0, zeile = 0;
    for await (const block of _pngEntpackt(k.idat)) {
      let p = 0;
      while (p < block.length && zeile < k.hoehe) {
        if (filter < 0) { filter = block[p++]; voll = 0; continue; }
        const n = Math.min(zb - voll, block.length - p);
        akt.set(block.subarray(p, p + n), voll);
        voll += n; p += n;
        if (voll === zb) {
          _entfiltere(filter, akt, vor, bpp);
          let aus = akt;
          if (k.tiefe < 8) { aus = new Uint8Array(ausLen); _entpackeBits(akt, k.tiefe, k.breite, gestreckt, aus); }
          yield aus;
          const t = vor; vor = akt; akt = t;
          filter = -1; zeile++;
        }
      }
    }
    if (zeile !== k.hoehe) throw new Error("Die Bilddaten des PNG sind unvollständig.");
    return;
  }
  // Zeilensprung (Adam7): alles entpacken, die sieben Teilbilder einsortieren.
  /** @type {Uint8Array[]} */
  const teile = [];
  let gesamt = 0;
  for await (const block of _pngEntpackt(k.idat)) { teile.push(block); gesamt += block.length; }
  const roh = new Uint8Array(gesamt);
  { let o = 0; for (const t of teile) { roh.set(t, o); o += t.length; } }
  const bild = new Uint8Array(ausLen * k.hoehe);
  const pxLen = k.kanaele * byteJeWert;
  let p = 0;
  for (const [x0, y0, dx, dy] of _ADAM7) {
    const pb = Math.ceil((k.breite - x0) / dx), ph = Math.ceil((k.hoehe - y0) / dy);
    if (pb <= 0 || ph <= 0) continue;
    const zb = zeilenBytes(pb);
    let vor = new Uint8Array(zb);
    const entp = k.tiefe < 8 ? new Uint8Array(pb) : null;
    for (let r = 0; r < ph; r++) {
      if (p + 1 + zb > roh.length) throw new Error("Die Bilddaten des PNG sind unvollständig.");
      const filter = roh[p++];
      const akt = roh.subarray(p, p + zb); p += zb;
      _entfiltere(filter, akt, vor, bpp);
      vor = akt;
      let quelle = akt;
      if (entp) { _entpackeBits(akt, k.tiefe, pb, gestreckt, entp); quelle = entp; }
      const zy = (y0 + r * dy) * ausLen;
      for (let c = 0; c < pb; c++) {
        const z = zy + (x0 + c * dx) * pxLen, qp = c * pxLen;
        for (let b = 0; b < pxLen; b++) bild[z + b] = quelle[qp + b];
      }
    }
  }
  for (let y = 0; y < k.hoehe; y++) yield bild.subarray(y * ausLen, (y + 1) * ausLen);
}

/**
 * Eine Zeile PNG-filtern (Wahl nach der kleinsten Betragssumme unter None/Sub/Up/Paeth) und
 * samt Filterbyte nach `aus` schreiben. Der Praediktor 15 des PDF liest genau das.
 */
function _filtere(zeile, vor, bpp, aus, t1, t2, t4) {
  const n = zeile.length;
  let s0 = 0, s1 = 0, s2 = 0, s4 = 0;
  for (let i = 0; i < n; i++) {
    const x = zeile[i], a = i >= bpp ? zeile[i - bpp] : 0, b = vor[i], c = i >= bpp ? vor[i - bpp] : 0;
    const v1 = (x - a) & 0xFF, v2 = (x - b) & 0xFF;
    const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
    const v4 = (x - (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 0xFF;
    t1[i] = v1; t2[i] = v2; t4[i] = v4;
    s0 += x < 128 ? x : 256 - x; s1 += v1 < 128 ? v1 : 256 - v1;
    s2 += v2 < 128 ? v2 : 256 - v2; s4 += v4 < 128 ? v4 : 256 - v4;
  }
  let typ = 0, quelle = zeile, s = s0;
  if (s1 < s) { typ = 1; quelle = t1; s = s1; }
  if (s2 < s) { typ = 2; quelle = t2; s = s2; }
  if (s4 < s) { typ = 4; quelle = t4; }
  aus[0] = typ;
  aus.set(quelle, 1);
}

/**
 * Ein Zeilenschreiber: nimmt entfilterte Zeilen (Farbe, wahlweise Alpha getrennt) und liefert
 * die fertigen PDF-Bildstroeme — verlustfrei, Flate mit PNG-Praediktor.
 * @param {{breite:number, hoehe:number, farben:number, bits:number, alpha:boolean}} f
 */
function _bildSchreiber(f) {
  if (!_hatFlate()) {
    throw new Error("Dieser Browser kann Bilddaten nicht packen (CompressionStream fehlt).");
  }
  const bw = f.bits / 8;
  const fl = f.breite * f.farben * bw, al = f.breite * bw;
  const kanal = (len, bpp) => ({ len, bpp, senke: _flateSenke(), vor: new Uint8Array(len),
    aus: new Uint8Array(len + 1), t1: new Uint8Array(len), t2: new Uint8Array(len), t4: new Uint8Array(len) });
  const farbe = kanal(fl, f.farben * bw);
  const alpha = f.alpha ? kanal(al, bw) : null;
  let deckend = true;
  const eine = async (k, zeile) => {
    _filtere(zeile, k.vor, k.bpp, k.aus, k.t1, k.t2, k.t4);
    await k.senke.schreibe(k.aus);
    k.vor.set(zeile);
  };
  return {
    farbLaenge: fl, alphaLaenge: al,
    /** @param {Uint8Array} farbZeile @param {Uint8Array} [alphaZeile] */
    async zeile(farbZeile, alphaZeile) {
      await eine(farbe, farbZeile);
      if (alpha && alphaZeile) {
        if (deckend) for (let i = 0; i < al; i++) if (alphaZeile[i] !== 0xFF) { deckend = false; break; }
        await eine(alpha, alphaZeile);
      }
    },
    async ende() {
      const parms = (farben) => `/DecodeParms << /Predictor 15 /Colors ${farben} /BitsPerComponent ${f.bits} /Columns ${f.breite} >>`;
      const strom = await farbe.senke.ende();
      const maskenStrom = alpha ? await alpha.senke.ende() : null;
      return {
        breite: f.breite, hoehe: f.hoehe,
        woerterbuch: `/ColorSpace ${f.farben === 3 ? "/DeviceRGB" : "/DeviceGray"} /BitsPerComponent ${f.bits}`
          + ` /Filter /FlateDecode ${parms(f.farben)}`,
        strom,
        // Ein durchweg deckender Alphakanal ist keine Aussage — er wird nicht mitgeschrieben.
        maske: maskenStrom && !deckend ? {
          woerterbuch: `/ColorSpace /DeviceGray /BitsPerComponent ${f.bits} /Filter /FlateDecode ${parms(1)}`,
          strom: maskenStrom,
        } : null,
        pdf15: f.bits === 16,
      };
    },
  };
}

/** Flaechenmittelndes Verkleinern, zeilenweise: RGBA-Zeilen (8 Bit) hinein, RGBA-Zeilen heraus. */
function _verkleinerer(qb, qh, zb, zh, abgabe) {
  const fx = zb / qb, fy = zh / qh;
  const ix = new Int32Array(qb), wx = new Float64Array(qb);
  for (let x = 0; x < qb; x++) {
    const a = x * fx, e = (x + 1) * fx;
    const i = Math.min(zb - 1, Math.floor(a));
    ix[x] = i; wx[x] = Math.min(e, i + 1) - a;              // Anteil in Zielspalte i, Rest in i + 1
  }
  let akk = new Float64Array(zb * 5), naechste = new Float64Array(zb * 5);   // r·a g·a b·a a gewicht
  let zy = 0, y = 0;
  const gib = async () => {
    const aus = new Uint8Array(zb * 4);
    for (let i = 0; i < zb; i++) {
      const a = akk[i * 5 + 3], g = akk[i * 5 + 4];
      if (a > 0) {
        aus[i * 4] = Math.round(akk[i * 5] / a); aus[i * 4 + 1] = Math.round(akk[i * 5 + 1] / a);
        aus[i * 4 + 2] = Math.round(akk[i * 5 + 2] / a);
      }
      aus[i * 4 + 3] = g > 0 ? Math.round(a / g) : 0;
    }
    await abgabe(aus);
    const t = akk; akk = naechste; naechste = t; naechste.fill(0);
    zy++;
  };
  const addiere = (ziel, zeile, gy) => {
    for (let x = 0; x < qb; x++) {
      const p = x * 4, a = zeile[p + 3];
      const r = zeile[p] * a, g = zeile[p + 1] * a, b = zeile[p + 2] * a;
      const i = ix[x], w0 = wx[x] * gy, w1 = (fx - wx[x]) * gy;
      let o = i * 5;
      ziel[o] += r * w0; ziel[o + 1] += g * w0; ziel[o + 2] += b * w0; ziel[o + 3] += a * w0; ziel[o + 4] += w0;
      if (w1 > 1e-12 && i + 1 < zb) {
        o += 5;
        ziel[o] += r * w1; ziel[o + 1] += g * w1; ziel[o + 2] += b * w1; ziel[o + 3] += a * w1; ziel[o + 4] += w1;
      }
    }
  };
  return {
    /** @param {Uint8Array|Uint8ClampedArray} zeile RGBA */
    async zeile(zeile) {
      const a = y * fy, e = (y + 1) * fy;
      const i = Math.min(zh - 1, Math.floor(a));
      while (zy < i) await gib();
      const g0 = Math.min(e, i + 1) - a, g1 = fy - g0;
      addiere(akk, zeile, g0);
      if (g1 > 1e-12 && i + 1 < zh) addiere(naechste, zeile, g1);
      y++;
    },
    async ende() { while (zy < zh) await gib(); },
  };
}

/**
 * Der Farbschluessel (tRNS bei Graustufen/RGB) in der Schreibweise der gelieferten Zeilen:
 * ein Bildpunkt mit genau diesen Bytes ist durchsichtig.
 */
function _pngSchluessel(k) {
  const t = k.trns;
  if (!t || k.farbtyp === 3 || k.farbtyp === 4 || k.farbtyp === 6) return null;
  const n = k.farbtyp === 2 ? 3 : 1;
  if (t.length < n * 2) return null;
  /** @type {number[]} */
  const key = [];
  for (let i = 0; i < n; i++) {
    const v = (t[i * 2] << 8) | t[i * 2 + 1];
    if (k.tiefe === 16) key.push(t[i * 2], t[i * 2 + 1]);
    else if (k.tiefe === 8) key.push(v & 0xFF);
    else key.push(Math.round(v * 255 / ((1 << k.tiefe) - 1)));
  }
  return key;
}

/** Eine entfilterte PNG-Zeile als RGBA mit 8 Bit (16 Bit: das hohe Byte). */
function _pngRgba(k, zeile, aus, key) {
  const n = k.breite, s = k.tiefe === 16 ? 2 : 1, px = k.kanaele * s;
  const t = k.trns, grau = k.farbtyp === 0 || k.farbtyp === 4;
  for (let i = 0; i < n; i++) {
    const o = i * 4, p = i * px;
    if (k.farbtyp === 3) {
      const idx = zeile[i];
      aus[o] = k.plte[idx * 3] || 0; aus[o + 1] = k.plte[idx * 3 + 1] || 0; aus[o + 2] = k.plte[idx * 3 + 2] || 0;
      aus[o + 3] = t && idx < t.length ? t[idx] : 255;
      continue;
    }
    if (grau) {
      aus[o] = aus[o + 1] = aus[o + 2] = zeile[p];
      aus[o + 3] = k.farbtyp === 4 ? zeile[p + s] : 255;
    } else {
      aus[o] = zeile[p]; aus[o + 1] = zeile[p + s]; aus[o + 2] = zeile[p + 2 * s];
      aus[o + 3] = k.farbtyp === 6 ? zeile[p + 3 * s] : 255;
    }
    if (key) {
      let gleich = true;
      for (let b = 0; b < key.length; b++) if (zeile[p + b] !== key[b]) { gleich = false; break; }
      if (gleich) aus[o + 3] = 0;
    }
  }
}

/** RGBA-Zeilen (8 Bit) in den Zeilenschreiber geben — Farbe und Alpha getrennt. */
function _rgbaSenke(breite, hoehe) {
  const sch = _bildSchreiber({ breite, hoehe, farben: 3, bits: 8, alpha: true });
  const farbe = new Uint8Array(breite * 3), alpha = new Uint8Array(breite);
  return {
    async zeile(z) {
      for (let i = 0, p = 0, o = 0; i < breite; i++, p += 4, o += 3) {
        farbe[o] = z[p]; farbe[o + 1] = z[p + 1]; farbe[o + 2] = z[p + 2]; alpha[i] = z[p + 3];
      }
      await sch.zeile(farbe, alpha);
    },
    ende: () => sch.ende(),
  };
}

/**
 * Ein PNG OHNE Entpacken als PDF-Bildstrom: `/FlateDecode` mit `/Predictor 15` ist woertlich
 * das Zeilenfilter-Verfahren von PNG, die aneinandergehaengten IDAT-Bloecke stehen deshalb
 * unveraendert im PDF. Geht fuer Graustufen, RGB und Palette ohne Zeilensprung; ein
 * Farbschluessel (tRNS bei Graustufen/RGB) wird zur `/Mask`.
 * @returns {null | object} null, wenn dieses PNG umkodiert werden muss
 */
function _pngDurchreichbar(k) {
  return !(k.sprung || k.farbtyp === 4 || k.farbtyp === 6
    || (k.farbtyp === 3 && k.trns && k.trns.some((v) => v !== 255)));
}

function _pngDurchreichen(k) {
  if (!_pngDurchreichbar(k)) return null;
  let farbraum, maske = "";
  if (k.farbtyp === 3) {
    const n = Math.floor(k.plte.length / 3);
    let hex = "";
    for (let i = 0; i < n * 3; i++) hex += k.plte[i].toString(16).padStart(2, "0");
    farbraum = `[/Indexed /DeviceRGB ${n - 1} <${hex}>]`;
  } else {
    farbraum = k.farbtyp === 2 ? "/DeviceRGB" : "/DeviceGray";
    if (k.trns) {
      const werte = [];
      for (let i = 0; i + 1 < k.trns.length && werte.length < (k.farbtyp === 2 ? 6 : 2); i += 2) {
        const v = (k.trns[i] << 8) | k.trns[i + 1];
        werte.push(v, v);
      }
      maske = ` /Mask [${werte.join(" ")}]`;
    }
  }
  const farben = k.farbtyp === 2 ? 3 : 1;
  const gesamt = k.idat.reduce((s, b) => s + b.length, 0);
  const strom = new Uint8Array(gesamt);
  let o = 0;
  for (const b of k.idat) { strom.set(b, o); o += b.length; }
  return {
    breite: k.breite, hoehe: k.hoehe,
    woerterbuch: `/ColorSpace ${farbraum} /BitsPerComponent ${k.tiefe} /Filter /FlateDecode`
      + ` /DecodeParms << /Predictor 15 /Colors ${farben} /BitsPerComponent ${k.tiefe} /Columns ${k.breite} >>${maske}`,
    strom, maske: null, pdf15: k.tiefe === 16, weg: "png-durchgereicht",
  };
}

/** Ein PNG verlustfrei umkodieren (Alphakanal, Palettentransparenz, Zeilensprung). */
async function _pngUmkodieren(k) {
  const palette = k.farbtyp === 3;
  const grau = k.farbtyp === 0 || k.farbtyp === 4;
  const mitAlpha = k.farbtyp === 4 || k.farbtyp === 6 || !!k.trns;
  const bits = k.tiefe === 16 ? 16 : 8, bw = bits / 8;
  const farben = grau ? 1 : 3;
  const sch = _bildSchreiber({ breite: k.breite, hoehe: k.hoehe, farben, bits, alpha: mitAlpha });
  const farbe = new Uint8Array(sch.farbLaenge), alpha = new Uint8Array(sch.alphaLaenge);
  const rgba = new Uint8Array(k.breite * 4);
  const key = _pngSchluessel(k);
  for await (const zeile of _pngZeilen(k)) {
    if (palette || k.trns) {
      // Palette bzw. Farbschluessel: ueber die RGBA-Sicht (8 Bit; 16-Bit-Schluessel s. unten).
      if (bits === 8) {
        _pngRgba(k, zeile, rgba, key);
        for (let i = 0; i < k.breite; i++) {
          if (grau) farbe[i] = rgba[i * 4];
          else { farbe[i * 3] = rgba[i * 4]; farbe[i * 3 + 1] = rgba[i * 4 + 1]; farbe[i * 3 + 2] = rgba[i * 4 + 2]; }
          alpha[i] = rgba[i * 4 + 3];
        }
      } else {
        // 16 Bit mit Farbschluessel: Farbe unveraendert, Alpha 0 genau am Schluessel.
        farbe.set(zeile);
        _pngRgba(k, zeile, rgba, key);
        for (let i = 0; i < k.breite; i++) { const a = rgba[i * 4 + 3] ? 0xFF : 0; alpha[i * 2] = a; alpha[i * 2 + 1] = a; }
      }
      await sch.zeile(farbe, alpha);
    } else if (mitAlpha) {
      const px = k.kanaele * bw, fb = farben * bw;
      for (let i = 0; i < k.breite; i++) {
        const p = i * px;
        for (let b = 0; b < fb; b++) farbe[i * fb + b] = zeile[p + b];
        for (let b = 0; b < bw; b++) alpha[i * bw + b] = zeile[p + fb + b];
      }
      await sch.zeile(farbe, alpha);
    } else {
      await sch.zeile(zeile);                           // nur Zeilensprung: Farbe unveraendert
    }
  }
  return { ...(await sch.ende()), weg: "png-umkodiert" };
}

/** Ein PNG auf die Zielgroesse herunterrechnen (rein, flaechenmittelnd) und verlustfrei schreiben. */
async function _pngVerkleinern(k, zb, zh) {
  const senke = _rgbaSenke(zb, zh);
  const v = _verkleinerer(k.breite, k.hoehe, zb, zh, (z) => senke.zeile(z));
  const rgba = new Uint8Array(k.breite * 4);
  const key = _pngSchluessel(k);
  for await (const zeile of _pngZeilen(k)) { _pngRgba(k, zeile, rgba, key); await v.zeile(rgba); }
  await v.ende();
  return { ...(await senke.ende()), weg: "verkleinert-flate" };
}

/** Fertige Bildpunkte (RGBA, 8 Bit) verlustfrei als PDF-Bild schreiben. */
async function _punkteAlsBild(p, weg) {
  if (!p || !(p.rgba && p.rgba.length === p.breite * p.hoehe * 4)) {
    throw new Error("Die Dekodierhilfe hat keine Bildpunkte geliefert.");
  }
  const senke = _rgbaSenke(p.breite, p.hoehe);
  const n = p.breite * 4;
  for (let y = 0; y < p.hoehe; y++) await senke.zeile(p.rgba.subarray(y * n, (y + 1) * n));
  return { ...(await senke.ende()), weg };
}

/** Kennt das PDF dieses JPEG woertlich? (8 Bit; Baseline, erweitert oder progressiv.) */
function _jpegDurchreichbar(k) {
  return k.tiefe === 8 && [1, 3, 4].includes(k.komponenten) && [0xC0, 0xC1, 0xC2].includes(k.verfahren);
}

/** Ein JPEG als `/DCTDecode`-Strom, unveraendert. */
function _jpegObjekt(bytes, k, weg) {
  if (!_jpegDurchreichbar(k)) return null;
  const farbraum = k.komponenten === 1 ? "/DeviceGray" : k.komponenten === 3 ? "/DeviceRGB" : "/DeviceCMYK";
  // Adobe-CMYK-JPEG sind invertiert gespeichert.
  const decode = k.komponenten === 4 && k.adobe ? " /Decode [1 0 1 0 1 0 1 0]" : "";
  return { breite: k.breite, hoehe: k.hoehe,
    woerterbuch: `/ColorSpace ${farbraum} /BitsPerComponent 8 /Filter /DCTDecode${decode}`,
    strom: bytes, maske: null, pdf15: false, weg };
}

/**
 * Ein Bild fuer das PDF vorbereiten.
 *
 * Regel (Felix Bauroth 07.12.2026): Originalaufloesung OHNE Neukompression — JPEG und PNG
 * werden durchgereicht, wo das PDF ihr Verfahren woertlich kennt, sonst verlustfrei umkodiert.
 * NUR wenn die Dichte auf dem Blatt ueber `dpi_max` liegt, wird heruntergerechnet.
 *
 * Ob heruntergerechnet wird, hat `svgInhalt()` schon entschieden (`ziel`, im GESEHENEN Format):
 * daran haengt auch die Platzierung im Blatt.
 *
 * @param {{bytes:Uint8Array, kopf:ReturnType<typeof bildKopf>, ziel?:null|{breite:number, hoehe:number},
 *   dpi?:number}} b
 * @param {{dekodiere?:null|((bytes:Uint8Array, mime:string, ziel:{breite?:number, hoehe?:number, alsJpeg?:boolean})=>Promise<any>)}} [p]
 * @returns {Promise<{breite:number, hoehe:number, woerterbuch:string, strom:Uint8Array,
 *   maske:null|{woerterbuch:string, strom:Uint8Array}, pdf15:boolean, weg:string}>}
 */
export async function bildObjekt(b, p = {}) {
  const k = b.kopf;
  const mime = "image/" + k.art;
  const ziel = b.ziel || null;
  const ohneHilfe = (was) => new Error(`Der Planhintergrund (${k.art.toUpperCase()}, ${k.breite} × ${k.hoehe} Bildpunkte) `
    + `${was} — das geht nur im Browser (Dekodierhilfe fehlt).`);
  if (k.art === "jpeg") {
    if (!ziel) {
      const o = _jpegObjekt(b.bytes, k.kopf, "jpeg-durchgereicht");
      if (o) return o;
      // Verlustfreies/arithmetisches JPEG kennt das PDF nicht: verlustfrei ueber die Bildpunkte.
      if (!p.dekodiere) throw ohneHilfe("muss dekodiert werden");
      return _punkteAlsBild(await p.dekodiere(b.bytes, mime, {}), "dekodiert-flate");
    }
    if (!p.dekodiere) {
      throw ohneHilfe(`muss von ${Math.round(b.dpi || 0)} dpi auf dem Blatt heruntergerechnet werden`);
    }
    // Ein JPEG bleibt nach dem Herunterrechnen ein JPEG (es war schon verlustbehaftet).
    const erg = await p.dekodiere(b.bytes, mime, { ...ziel, alsJpeg: true });
    if (erg && erg.jpeg instanceof Uint8Array) {
      const o = _jpegObjekt(erg.jpeg, _jpegKopf(erg.jpeg), "verkleinert-jpeg");
      if (o) return o;
    }
    return _punkteAlsBild(erg, "verkleinert-flate");
  }
  if (k.art === "png") {
    if (ziel) return _pngVerkleinern(k.kopf, ziel.breite, ziel.hoehe);
    return _pngDurchreichen(k.kopf) || _pngUmkodieren(k.kopf);
  }
  // WebP: das PDF kennt das Verfahren nicht — dekodieren (Browser) und verlustfrei schreiben.
  if (!p.dekodiere) throw ohneHilfe("muss dekodiert werden");
  return _punkteAlsBild(await p.dekodiere(b.bytes, mime, ziel || {}), ziel ? "verkleinert-flate" : "dekodiert-flate");
}

/**
 * Die Dekodierhilfe des Browsers — die EINZIGE DOM-nutzende Funktion dieses Bausteins.
 * Gebraucht wird sie nur fuer WebP (das PDF kennt das Verfahren nicht) und zum
 * Herunterrechnen eines JPEG ueber `BILD_DPI_MAX`; JPEG und PNG in Originalaufloesung
 * kommen ohne sie aus.
 * @param {Uint8Array} bytes @param {string} mime
 * @param {{breite?:number, hoehe?:number, alsJpeg?:boolean}} [ziel]
 * @returns {Promise<{breite:number, hoehe:number, rgba?:Uint8ClampedArray, jpeg?:Uint8Array}>}
 */
export async function bildPunkte(bytes, mime, ziel = {}) {
  const blob = new Blob([bytes], { type: mime });
  // `createImageBitmap` richtet nach EXIF aus — die Bildpunkte sind also wie GESEHEN, und
  // `svgInhalt` platziert dekodierte Bilder deshalb ohne eigene Ausrichtung.
  const bmp = await createImageBitmap(blob);
  const breite = ziel.breite || bmp.width, hoehe = ziel.hoehe || bmp.height;
  /** @type {any} */
  let lw;
  if (typeof OffscreenCanvas === "function") lw = new OffscreenCanvas(breite, hoehe);
  else { lw = document.createElement("canvas"); lw.width = breite; lw.height = hoehe; }
  const ctx = lw.getContext("2d");
  if (!ctx) throw new Error("Dieser Browser stellt keine 2D-Zeichenfläche dieser Größe bereit.");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  if (ziel.alsJpeg) { ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, breite, hoehe); }   // JPEG kennt keine Transparenz
  ctx.drawImage(bmp, 0, 0, breite, hoehe);
  if (typeof bmp.close === "function") bmp.close();
  if (ziel.alsJpeg) {
    const jb = typeof lw.convertToBlob === "function"
      ? await lw.convertToBlob({ type: "image/jpeg", quality: JPEG_GUETE })
      : await new Promise((ja) => lw.toBlob(ja, "image/jpeg", JPEG_GUETE));
    if (jb) return { breite, hoehe, jpeg: new Uint8Array(await jb.arrayBuffer()) };
  }
  return { breite, hoehe, rgba: ctx.getImageData(0, 0, breite, hoehe).data };
}

// --------------------------------------------------------------- PDF-Bytes

/** Byteweiser Anhaenger mit laufender Laenge — die xref braucht echte Offsets. */
function _puffer() {
  /** @type {Uint8Array[]} */
  const teile = [];
  let laenge = 0;
  return {
    get laenge() { return laenge; },
    schreibe(x) {
      const b = (x instanceof Uint8Array) ? x : _ascii(String(x));
      teile.push(b); laenge += b.length; return b.length;
    },
    fertig() {
      const out = new Uint8Array(laenge);
      let o = 0;
      for (const t of teile) { out.set(t, o); o += t.length; }
      return out;
    },
  };
}

/**
 * PDF-Textzeichenkette als UTF-16BE-Hexstring. Umlaute und typografische
 * Anfuehrungszeichen stehen in den Blatt-Titeln; PDFDocEncoding traefe sie nur
 * halb, und Klammern muessten einzeln maskiert werden.
 */
function _pdfText(s) {
  let hex = "FEFF";
  for (const zeichen of String(s == null ? "" : s)) {
    let cp = /** @type {number} */ (zeichen.codePointAt(0));
    if (cp > 0xFFFF) {                                   // Ersatzpaar
      cp -= 0x10000;
      hex += (0xD800 + (cp >> 10)).toString(16).padStart(4, "0").toUpperCase();
      hex += (0xDC00 + (cp & 0x3FF)).toString(16).padStart(4, "0").toUpperCase();
    } else {
      hex += cp.toString(16).padStart(4, "0").toUpperCase();
    }
  }
  return "<" + hex + ">";
}

/** Millimeter in PDF-Punkte (1 pt = 1/72 Zoll), auf 1/1000 gerundet. */
function _pt(mm) { return Math.round(mm * PT_JE_MM * 1000) / 1000; }

const _SCHRIFT = {
  F1: "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
  F2: "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
  ZD: "<< /Type /Font /Subtype /Type1 /BaseFont /ZapfDingbats >>",
  SY: "<< /Type /Font /Subtype /Type1 /BaseFont /Symbol >>",
};

/** Die `/ToUnicode`-Zuordnung einer Ersatzschrift (ZD, SY) als CMap-Strom, sonst null. */
function _zuUnicode(schrift) {
  const paare = [..._ERSATZ].filter(([, e]) => e[0] === schrift)
    .map(([cp, e]) => `<${e[1].toString(16).padStart(2, "0").toUpperCase()}> <${cp.toString(16).padStart(4, "0").toUpperCase()}>`);
  if (!paare.length) return null;
  return _ascii("/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n"
    + "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n"
    + "/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n"
    + "1 begincodespacerange\n<00> <FF>\nendcodespacerange\n"
    + `${paare.length} beginbfchar\n${paare.join("\n")}\nendbfchar\n`
    + "endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n");
}

/**
 * Die Seiten als PDF-Bytes. Bewusst ein kleiner eigener Schreiber statt einer
 * Fremdbibliothek. Erzeugt wird ausdruecklich DETERMINISTISCH: kein Datum, keine `/ID`,
 * keine Zufallszahl. Dieselben Seiten ergeben dieselben Bytes.
 *
 * Zur Orientierung im fertigen Dokument bekommt jede Seite ihr Lesezeichen mit
 * dem Blatt-Titel — dieselbe Zeichenkette, die auch oben auf dem Blatt steht.
 *
 * @param {Array<{titel:string, papier_mm:{w:number,h:number},
 *   inhalt:Uint8Array, gepackt?:boolean, schriften?:string[],
 *   deckungen?:Array<{name:string, ca:number, CA:number}>,
 *   bilder?:Array<{name:string, objekt:{breite:number, hoehe:number, woerterbuch:string,
 *     strom:Uint8Array, maske?:null|{woerterbuch:string, strom:Uint8Array}, pdf15?:boolean}}>}>} seiten
 * @returns {Uint8Array}
 */
export function pdfBytes(seiten) {
  if (!Array.isArray(seiten) || !seiten.length) throw new Error("Ohne Seite gibt es keine PDF.");
  /** @type {any[]} */
  const objekte = [];                         // Index 0 = Objekt 1
  const nr = () => objekte.length + 1;

  const KATALOG = nr(); objekte.push("");     // 1 (spaeter gefuellt)
  const BAUM = nr(); objekte.push("");        // 2
  const UMRISS = nr(); objekte.push("");      // 3

  // Schriften: je benutzte Standardschrift EIN Objekt fuer das ganze Dokument.
  /** @type {Map<string, number>} */
  const schriftNr = new Map();
  for (const s of seiten) {
    for (const f of (s.schriften || [])) {
      if (!(/** @type {any} */ (_SCHRIFT)[f])) throw new Error(`Die Schrift „${f}“ kennt der PDF-Schreiber nicht.`);
      if (schriftNr.has(f)) continue;
      const cmap = _zuUnicode(f);
      if (!cmap) { schriftNr.set(f, nr()); objekte.push(/** @type {any} */ (_SCHRIFT)[f]); continue; }
      // ZapfDingbats/Symbol haben eine eigene Belegung: die Zuordnung zu Unicode macht ■ ◆ → …
      // such- und kopierbar.
      const cNr = nr();
      objekte.push({ kopf: `<< /Length ${cmap.length} >>`, strom: cmap });
      schriftNr.set(f, nr());
      objekte.push(/** @type {any} */ (_SCHRIFT)[f].replace(/ >>$/, ` /ToUnicode ${cNr} 0 R >>`));
    }
  }

  let pdf15 = false;
  /** @type {number[]} */
  const seitenNr = [];
  for (const s of seiten) {
    if (!(s.inhalt instanceof Uint8Array)) {
      throw new Error(`Für die Seite „${s.titel}“ liegt kein Seiteninhalt vor.`);
    }
    /** @type {string[]} */
    const xobj = [];
    let durchsichtig = (s.deckungen || []).some((d) => d.ca < 1 || d.CA < 1);
    for (const b of (s.bilder || [])) {
      const o = b.objekt;
      if (!o || !(o.strom instanceof Uint8Array) || !o.strom.length) {
        throw new Error(`Für ein Bild der Seite „${s.titel}“ liegen keine Daten vor.`);
      }
      if (o.pdf15) pdf15 = true;
      let maske = "";
      if (o.maske) {
        const mNr = nr();
        objekte.push({
          kopf: `<< /Type /XObject /Subtype /Image /Width ${o.breite} /Height ${o.hoehe}`
            + ` ${o.maske.woerterbuch} /Length ${o.maske.strom.length} >>`,
          strom: o.maske.strom,
        });
        maske = ` /SMask ${mNr} 0 R`;
        durchsichtig = true;
      }
      const bNr = nr();
      objekte.push({
        kopf: `<< /Type /XObject /Subtype /Image /Width ${o.breite} /Height ${o.hoehe}`
          + ` ${o.woerterbuch}${maske} /Length ${o.strom.length} >>`,
        strom: o.strom,
      });
      xobj.push(`/${b.name} ${bNr} 0 R`);
    }
    const inhaltNr = nr();
    objekte.push({
      kopf: `<< ${s.gepackt ? "/Filter /FlateDecode " : ""}/Length ${s.inhalt.length} >>`,
      strom: s.inhalt,
    });
    const res = [];
    if ((s.schriften || []).length) {
      res.push(`/Font << ${(s.schriften || []).map((f) => `/${f} ${schriftNr.get(f)} 0 R`).join(" ")} >>`);
    }
    if ((s.deckungen || []).length) {
      res.push(`/ExtGState << ${(s.deckungen || []).map((d) => `/${d.name} << /ca ${d.ca} /CA ${d.CA} >>`).join(" ")} >>`);
    }
    if (xobj.length) res.push(`/XObject << ${xobj.join(" ")} >>`);
    const seiteNr = nr();
    objekte.push(`<< /Type /Page /Parent ${BAUM} 0 R /MediaBox [0 0 ${_pt(s.papier_mm.w)} ${_pt(s.papier_mm.h)}]`
      + ` /Resources << ${res.join(" ")} >>`
      + (durchsichtig ? " /Group << /S /Transparency /CS /DeviceRGB >>" : "")
      + ` /Contents ${inhaltNr} 0 R >>`);
    seitenNr.push(seiteNr);
  }

  // Lesezeichen: eines je Seite, in Seitenreihenfolge verkettet.
  const marken = seiten.map(() => { const n = nr(); objekte.push(""); return n; });
  seiten.forEach((s, i) => {
    objekte[marken[i] - 1] = `<< /Title ${_pdfText(s.titel)} /Parent ${UMRISS} 0 R`
      + (i > 0 ? ` /Prev ${marken[i - 1]} 0 R` : "")
      + (i < seiten.length - 1 ? ` /Next ${marken[i + 1]} 0 R` : "")
      + ` /Dest [${seitenNr[i]} 0 R /Fit] >>`;
  });

  objekte[KATALOG - 1] = `<< /Type /Catalog /Pages ${BAUM} 0 R /Outlines ${UMRISS} 0 R /PageMode /UseOutlines >>`;
  objekte[BAUM - 1] = `<< /Type /Pages /Kids [${seitenNr.map((n) => n + " 0 R").join(" ")}]`
    + ` /Count ${seitenNr.length} >>`;
  objekte[UMRISS - 1] = `<< /Type /Outlines /First ${marken[0]} 0 R`
    + ` /Last ${marken[marken.length - 1]} 0 R /Count ${marken.length} >>`;

  const buf = _puffer();
  // 1.4 traegt Transparenz; 16-Bit-Bilder brauchen 1.5.
  buf.schreibe(pdf15 ? "%PDF-1.5\n" : "%PDF-1.4\n");
  // Binaerkennung in der zweiten Zeile: sie sagt jedem Werkzeug, dass die Datei
  // nicht als Text behandelt werden darf.
  buf.schreibe(new Uint8Array([0x25, 0xE2, 0xE3, 0xCF, 0xD3, 0x0A]));
  /** @type {number[]} */
  const offsets = [];
  objekte.forEach((o, i) => {
    offsets.push(buf.laenge);
    buf.schreibe(`${i + 1} 0 obj\n`);
    if (typeof o === "string") {
      buf.schreibe(o + "\n");
    } else {
      buf.schreibe(/** @type {any} */ (o).kopf + "\nstream\n");
      buf.schreibe(/** @type {any} */ (o).strom);
      buf.schreibe("\nendstream\n");
    }
    buf.schreibe("endobj\n");
  });
  const xref = buf.laenge;
  buf.schreibe(`xref\n0 ${objekte.length + 1}\n`);
  buf.schreibe("0000000000 65535 f \n");
  for (const o of offsets) buf.schreibe(String(o).padStart(10, "0") + " 00000 n \n");
  buf.schreibe(`trailer\n<< /Size ${objekte.length + 1} /Root ${KATALOG} 0 R >>\n`);
  buf.schreibe(`startxref\n${xref}\n%%EOF\n`);
  return buf.fertig();
}

/** Text → Bytes eines Inhaltsstroms (der Strom ist reines ASCII). */
export const inhaltBytes = (s) => _ascii(s);
