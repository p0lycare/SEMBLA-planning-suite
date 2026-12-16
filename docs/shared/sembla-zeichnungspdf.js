// @ts-check
/**
 * SEMBLA Zeichnungs-PDF — die gesammelte Blattausgabe je Geschoss (Issues #98/#107).
 *
 * ZWECK. Modul 7 und Modul 9 drucken ihr Blatt (`window.print()`); wer die
 * Unterlagen eines Geschosses braucht, druckt sonst Blatt fuer Blatt von Hand — mit
 * einem Zeigerwechsel je Wand. Dieser Baustein macht daraus EINEN Download: je
 * Geschoss genau eine PDF, darin zuerst der Lageplan und danach je zugeordneter Wand
 * genau ein technisches Wandblatt. Ausgeloest wird das im zentralen Exportdialog von
 * Modul 0 (#107) — es gibt keinen zweiten Ausgang.
 *
 * ABLEITUNG ≠ DARSTELLUNG — der Punkt, an dem dieser Baustein haengt. Gerechnet wird
 * hier NICHTS: keine Geometrie, kein Masstab, keine Kontur, keine Menge, kein
 * Schriftfeldinhalt. Die ZEICHNUNGEN kommen unveraendert aus den kanonischen
 * Ableitungen —
 *
 *     `sembla-lageplan.js`  lageplanSvg(daten, opts)  ([N-1] … [N-9])
 *     `sembla-zeichnung.js` zeichnungSvg(w, opts)     ([D-6])
 *
 * — und werden als `inner` in ihr Blattfeld gesetzt, genau wie es
 * `lageplanSvgDatei()`/`zeichnungSvgDatei()` schon tun. Alle Blattzahlen und -texte
 * stammen aus den dort exportierten DATENLISTEN (`bomZeilen`, `vorspannZeilen`,
 * `einbauteilZeilen`, `konfliktZeilen`, `verzahnungZeilen`, `kopfFelder`) und
 * Darstellungsschluesseln (`FARBE`, `BRANDKLASSE`, `VERZAHNUNG`, `ART_SYMBOL`).
 *
 * WARUM DAS BLATT HIER SVG-NATIV GESETZT WIRD (und nicht das Blatt-HTML uebernommen).
 * Bis c74837c wurde `blattHtml()` samt CSS in ein `<foreignObject>` gepackt und als
 * Bild in eine Leinwand gezeichnet. Das ist reproduzierbar gescheitert („Tainted
 * canvases may not be exported": Blink fuehrt ein SVG-Bild mit `foreignObject` als
 * nicht single-origin). Seitdem gilt die Invariante dieses Bausteins: **jedes Blatt
 * ist eine reine, selbstgenuegsame SVG-Zeichenkette** — kein `foreignObject`, kein
 * externer Verweis, kein Stylesheet, keine Fremdbibliothek. Genau diese Zeichenkette
 * liefert `blattSvg()`, und genau sie wird im Test geprueft.
 *
 * Der Preis ist benannt: Tabellen, Legende, Schriftfeld und Fusstexte werden hier
 * SVG-nativ gesetzt (Rechtecke, Linien, `<text>` mit eigener Umbruchrechnung) statt
 * vom Browser aus HTML/CSS gelayoutet. Das Blatt ist damit INHALTSGLEICH, nicht
 * pixelgleich: Wortlaut, Farben, Reihenfolge und Werte sind dieselben, Zeilenumbruch
 * und Kastenhoehen weichen ab. Die Masse der Bloecke sind aus `ZEICHNUNG_CSS`/
 * `LAGEPLAN_CSS` uebernommen (ueber `MM_JE_PX`), damit das Zeichenfeld dieselbe
 * Groesse hat wie im Druck und der Norm-Masstab nach [D-2]/[N-8] unberuehrt bleibt.
 * Die Wortlaute stehen bewusst LOKAL (wie der Brandschutzschluessel in
 * `sembla-zeichnung.js` seit #79): `sembla-zeichnung.js` bleibt unberuehrt, und die
 * Gleichheit sichert der Test statt einer Verdrahtung.
 *
 * PAPIERGENAU OHNE UMRECHNUNG. Das Blatt-SVG rechnet in Papier-mm und ist genau
 * `blattInnen(format)` gross; die PDF-Seite hat `BLATT[format].papier_mm` als
 * MediaBox und setzt das Blatt bei `rand_mm`. Eine reine Platzierung — kein
 * Reskalieren, kein Umbruch.
 *
 * VEKTOR-PDF (Felix Bauroth 07.12.2026, Todoist „Unscharfer Lageplan“). Bis dahin trug
 * jede Seite genau EIN Rasterbild des Blattes (300 dpi, JPEG): Planhintergrund ([N-9])
 * und Zeichnung waren unscharf, Text nicht markierbar. Jetzt uebersetzt
 * `sembla-pdfvektor.js` GENAU die Zeichenkette aus `blattSvg()` in PDF-Pfade und echten
 * Text (Helvetica, nicht eingebettet); der Planhintergrund bleibt ein Bild, wird aber
 * in ORIGINALAUFLOESUNG ohne Neukompression eingebettet und nur ueber 600 dpi auf dem
 * Blatt heruntergerechnet (`BILD_DPI_MAX`). Der Umsetzer kennt nur die Teilmenge, die
 * hier entsteht; ein unbekanntes Element/Attribut ist ein benannter Fehler (Test
 * `test-zeichnungspdf.mjs`). „Blatt drucken“ in Modul 7/9 und die Bildschirmdarstellung
 * sind davon unberuehrt — sie benutzen diesen Baustein nicht.
 *
 * TEXTBREITEN. Seit dem Vektor-PDF ist die Schrift bekannt (Helvetica): der Umbruch
 * rechnet mit ihren echten Zeichenbreiten (`textBreite`) statt mit einer Schaetzung.
 *
 * REIN UND LESEND. Kein Speicherzugriff, kein aktiver Zeiger, keine Mutation. Kein
 * neues gespeichertes Feld, kein Schema-/Formatversionssprung, keine neue Regel-ID.
 *
 * DOM. Dieser Baustein nutzt das DOM nicht. Die einzige DOM-nutzende Funktion des
 * Exports ist `bildPunkte()` in `sembla-pdfvektor.js` (Dekodierhilfe fuer WebP und fuer
 * das Herunterrechnen eines JPEG); sie wird an `pdfDateien()` UEBERGEBEN. Blattfolge,
 * Blatt-SVG, Seiteninhalt und PDF-Struktur sind deshalb in Node deterministisch pruefbar.
 *
 * ES-Modul.
 */

import { ART_LABEL, ART_SYMBOL, mitAbdeckblechSoll } from "./sembla-bom.js";
import { SEITEN } from "./sembla-constraints.js";
import {
  BLATT as BLATT_LP, blattInnen as blattInnenLp, BRANDKLASSE as BRAND_LP,
  FARBE as FARBE_LP, kopfFelder, lageplanDaten, lageplanSvg, lageplanTitel,
  MASSSTAEBE as MASSSTAEBE_LP, normOptionen as normOptionenLp, NUMMERNBLASE_TEXT,
  VERZAHNUNG as VERZAHNUNG_LP,
  // 02.12.2026: bedingte Legendeneintraege (Anschlussfugen, Durchbruch, automatische Masse) —
  // dieselbe Datenliste wie im Blatt.
  zusatzLegende, ZUSATZ_LEGENDE_TITEL,
} from "./sembla-lageplan.js";
import { bodenblechStoesse, bodenblechTeile, STUECK_LABEL,
         // #91: Kennfarbe und Klartext der Blechstossmarke — dieselbe Quelle, aus der das
         // eingebettete Blatt-SVG die Marke zeichnet; eine zweite Werteliste waere Drift.
         BLECHSTOSS, BLECH_SONDER,
         // #110: Kennfarbe und Klartext des Einlegeblechs — derselbe Schluessel, den das
         // Blatt-SVG benutzt; eine zweite Werteliste hier waere Drift ([D-4]).
         ZWISCHENPUNKT, DECKENANSCHLUSS, AUSGLEICHSPUNKT,
         // T10: Winkel Seitenanschluss — Ableitung und Klartext wie im Blatt-SVG.
         SEITENANSCHLUSS, seitenanschlussWinkel } from "./sembla-montage.js";
// #110: die wirksamen Zwischenspannpunkte kommen aus der EINEN Ableitung des Rechenkerns —
// dieselbe Abfrage wie in `legendeHtml()`, damit der bedingte Eintrag gekoppelt bleibt.
import { wirksameZwischenpunkte } from "./sembla-core.js";
import * as MAPPE from "./sembla-projektmappe.js";
import { natVergleich } from "./sembla-projektmappe.js";
// [D-11] Kennzeichnung der Wandenden: Nummer der anschliessenden Wand frisch aus dem Geschoss.
import { mitAnschlussAusOrt } from "./sembla-anschluss.js";
import {
  blattFuer as blattFuerZ, bomZeilen, BRANDKLASSE as BRAND_Z,
  einbauteilZeilen, EINBAUTEIL_TITEL, FARBE as FARBE_Z, konfliktZeilen, MANGEL_TITEL,
  normOptionen as normOptionenZ, optionenAusEingaben, verzahnungZeilen,
  VERZAHNUNG as VERZAHNUNG_Z, VERZAHNUNG_TITEL, vorspannZeilen, zeichnungSvg,
  // [A-33] Geteilter Spannpunkt an Verzahnungen — derselbe Kasten wie im HTML-Blatt.
  geteiltZeilen, GETEILT_TITEL,
  // [D-11] Fugenmarken an den Wandenden (Legende).
  wandendenLegende,
  zeichnungTitel, stangenLegendeZ,
} from "./sembla-zeichnung.js";
// Vektor-PDF (07.12.2026): SVG-Teilmenge → PDF-Pfade/Text, Bilder, PDF-Schreiber.
import * as VEKTOR from "./sembla-pdfvektor.js";
// Dateiname „_DB“ (Felix Bauroth 08.12.2026): hat die Wand einen Durchbruch (nur die
// Oeffnungsart „Durchbruch“ aus Modul 1, nicht Tuer/Fenster)? Dieselbe Erkennung wie [G-20].
import { durchbrueche } from "./sembla-durchbruch.js";
// Planlayout neu (T6, 12.12.2026) — Seiten nach Viktors Vorlagen, wahlweise statt der alten.
import * as PLANLAYOUT from "./sembla-planlayout.js";

// Der PDF-Schreiber und die Grenze der Bilddichte gehoeren zur Ausgabe dieses Bausteins.
export { pdfBytes, BILD_DPI_MAX } from "./sembla-pdfvektor.js";

// --------------------------------------------------------------- Konstanten

/**
 * 1 CSS-Pixel in Papier-mm (1/96 Zoll, fest in jedem Browser). Damit werden die
 * Blockmasse der beiden Blatt-Stylesheets in die mm-Welt des Blatt-SVG uebernommen,
 * statt neue zu erfinden — das Zeichenfeld ist dadurch so gross wie im Druck.
 */
const MM_JE_PX = 25.4 / 96;
const _mmPx = (px) => px * MM_JE_PX;

// Blattraster — woertlich `.zsheet`/`.lpsheet` (padding 14px, Spalte 300px, gap 10px).
const RAND_MM = _mmPx(14), SPALTE_MM = _mmPx(300), LUECKE_MM = _mmPx(10);
// Kasten (`.zbox`/`.lpbox`: padding 7px 9px) und Abstand der Kaesten (gap 8px).
const KASTEN_PAD_X = _mmPx(9), KASTEN_PAD_Y = _mmPx(7), KASTEN_LUECKE = _mmPx(8);

// Schriftgroessen in Papier-mm — dieselben Werte wie im Blatt-CSS.
const FS_CAP = _mmPx(12);        // .zcap/.lpcap
const FS_H4 = _mmPx(10);         // .zbox h4/.lpbox h4
const FS_TAB = _mmPx(11);        // table.ztab
const FS_TAB_LP = _mmPx(10.5);   // Listenzeilen der Seitenspalte (Verzahnungen)
const FS_IDS = _mmPx(9);         // .zbox.zids table.ztab
const FS_KLEIN = _mmPx(10);      // .zlegende/.lplegende/.zmangel/.lpbg-info
const FS_FUSS = _mmPx(9.5);      // .zfuss
const FS_WARN = _mmPx(10.5);     // .lpzugross
const FS_KOPF_V = _mmPx(11);     // .ztb-row .v
const FS_KOPF_K = _mmPx(9.5);    // .ztb-row .k

/** Zeilenabstand als Vielfaches der Schriftgroesse (CSS: line-height ~1.4). */
const ZEILE_F = 1.4;

/**
 * Breite eines Textes in Papier-mm. SVG kennt keinen Umbruch, das Blatt bricht selbst um —
 * seit dem Vektor-PDF (07.12.2026) mit den ECHTEN Zeichenbreiten der Schrift, in der das PDF
 * setzt (Helvetica bzw. Helvetica-Bold), statt mit der frueheren Schaetzung 0,5 · Schriftgroesse.
 * @param {any} text @param {number} fs @param {boolean} [fett]
 */
const _tb = (text, fs, fett = false) => VEKTOR.textBreite(String(text == null ? "" : text), fs, !!fett);

/** Schriftfamilie des Blatt-SVG. */
const SCHRIFT = "sans-serif";

// Farben der Blattbeigaben — woertlich aus `ZEICHNUNG_CSS`/`LAGEPLAN_CSS`.
const TINTE = "#1c2430", GRAU = "#6b7682", RAHMEN = "#dfe3e8", LINIE = "#f1f3f6";
const TRENN = "#e3e7ec", KOPF_GRUND = "#f4f6f8", KOPF_RAHMEN = "#13202e";
const CAP_FARBE = "#33414f", MANGEL_FARBE = "#c9461c", INFO_FARBE = "#4a5663";
const WARN_GRUND = "#fbe6dd", WARN_RAHMEN = "#f0cdbe", WARN_FARBE = "#7d2a10";

/** Kennungen der Klipppfade des Blattes — je Seite genau ein SVG, also eindeutig. */
const CLIP_SPALTE = "zpdf-spalte", CLIP_FELD = "zpdf-feld";

// ------------------------------------------------------------- SVG-Bausteine

const _esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g,
  (c) => /** @type {any} */ ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

/** Zahl auf 3 Dezimalen kuerzen — haelt die SVG-Zeichenkette stabil/vergleichbar. */
const _n = (v) => (Math.round((Number.isFinite(v) ? v : 0) * 1000) / 1000).toString();

/** Deutsche Zahlschreibweise — dieselbe wie in den Blattbausteinen. */
const _fmt = (n, d = 0) => (Number.isFinite(n) ? n : 0)
  .toLocaleString("de-DE", { minimumFractionDigits: d, maximumFractionDigits: d });

/**
 * Millimetermass im Schriftfeld der Wandzeichnung — woertlich `_mm()` aus
 * `sembla-zeichnung.js` (eine Dezimale, Komma, KEIN Tausenderpunkt). Eine andere
 * Schreibweise waere hier ein zweites Mass fuer dieselbe Wand.
 */
const _mmMass = (v) => (Math.round((Number.isFinite(v) ? v : 0) * 10) / 10)
  .toString().replace(".", ",");

/** Eine Textzeile. @param {{fs?:number, farbe?:string, fett?:boolean, anker?:string}} [o] */
function _text(x, y, text, o = {}) {
  const t = String(text == null ? "" : text);
  if (t === "") return "";
  return `<text x="${_n(x)}" y="${_n(y)}" font-size="${_n(o.fs || FS_TAB)}"`
    + ` font-family="${SCHRIFT}"${o.fett ? ` font-weight="600"` : ""}`
    + `${o.anker ? ` text-anchor="${o.anker}"` : ""} fill="${o.farbe || TINTE}">${_esc(t)}</text>`;
}

/** Ein Rechteck (Flaeche und/oder Rahmen). */
function _rect(x, y, w, h, o = {}) {
  return `<rect x="${_n(x)}" y="${_n(y)}" width="${_n(Math.max(0, w))}"`
    + ` height="${_n(Math.max(0, h))}" fill="${o.fuellung || "none"}"`
    + `${o.rahmen ? ` stroke="${o.rahmen}" stroke-width="${_n(o.lw || 0.2)}"` : ""}`
    + `${o.rund ? ` rx="${_n(o.rund)}"` : ""}/>`;
}

/** Eine waagerechte Linie. */
function _hlinie(x, y, w, farbe) {
  return `<line x1="${_n(x)}" y1="${_n(y)}" x2="${_n(x + w)}" y2="${_n(y)}"`
    + ` stroke="${farbe}" stroke-width="0.15"/>`;
}

/**
 * Text auf eine Kastenbreite umbrechen. Ein einzelnes ueberlanges Wort (eine
 * Einbauteil-ID-Kette etwa) wird hart getrennt statt aus dem Kasten geschoben.
 * @returns {string[]} mindestens eine (moeglicherweise leere) Zeile
 */
function _umbruch(text, breite, fs, fett = false) {
  const passt = (t) => _tb(t, fs, fett) <= breite + 1e-6;
  const worte = String(text == null ? "" : text).split(/\s+/).filter(Boolean);
  /** @type {string[]} */
  const zeilen = [];
  let akt = "";
  const schiebe = () => { if (akt) { zeilen.push(akt); akt = ""; } };
  for (let wort of worte) {
    // Hart getrennt wird zeichenweise nach Breite, aber nie unter vier Zeichen je Stueck —
    // sonst zerfiele ein Wort in einem sehr schmalen Kasten in Einzelbuchstaben.
    while (!passt(wort)) {
      const z = [...wort];
      if (z.length <= 4) break;
      let n = 4;
      while (n < z.length - 1 && passt(z.slice(0, n + 1).join(""))) n++;
      schiebe();
      zeilen.push(z.slice(0, n).join(""));
      wort = z.slice(n).join("");
    }
    if (!akt) akt = wort;
    else if (passt(akt + " " + wort)) akt += " " + wort;
    else { schiebe(); akt = wort; }
  }
  schiebe();
  return zeilen.length ? zeilen : [""];
}

/**
 * Die Marke eines Legenden- oder Mangeleintrags. `bar`/`plate`/`dot` sind woertlich
 * die `<i>`-Kaestchen der HTML-Legende (14 × 4, 11 × 9, 8 × 8 Pixel), `chip` der
 * Mangelpunkt (10 × 10) und `kuerzel` der Buchstabenschluessel (#79/#82) — er traegt
 * schwarz-weiss und haengt deshalb nicht an einer Farbe.
 * @returns {{svg:string, breite:number}}
 */
function _marke(x, basis, fs, z) {
  if (z.form === "kuerzel") {
    const t = String(z.kuerzel || "");
    return { svg: _text(x, basis, t, { fs, farbe: z.marke_farbe, fett: true }),
      breite: _tb(t, fs, true) + fs * 0.5 };
  }
  if (z.form === "dot") {
    const r = _mmPx(4);
    return { svg: `<circle cx="${_n(x + r)}" cy="${_n(basis - fs * 0.32)}" r="${_n(r)}"`
      + ` fill="${z.marke_farbe}"/>`, breite: 2 * r + fs * 0.4 };
  }
  // #110: stehender Zylinder (Mutter/Kopplungsmutter, 6 x 11) und offenes C-Profil
  // (Einlegeblech, 12 x 6 ohne Fuellung) — woertlich die `<i class="zyl">`- und
  // `<i class="zsp">`-Kaestchen der HTML-Legende. `dot` (Kreis) waere genau die
  // Darstellung, die #110 abgeschafft hat, `bar`/`plate` gefuellte Balken statt eines
  // offenen Profils. Beide Formen liefern nur `svg`/`breite` an den Flusssetzer und
  // beruehren Blattmass, Masstab, Bemassung, Tabellen und Schriftfeld nicht.
  if (z.form === "zyl") {
    const w = _mmPx(6), h = _mmPx(11);
    return { svg: _rect(x, basis - h * 0.85, w, h,
      { fuellung: z.marke_farbe, rund: _mmPx(1) }), breite: w + fs * 0.4 };
  }
  if (z.form === "profil") {
    const w = _mmPx(12), h = _mmPx(6), lw = _mmPx(2);
    const y0 = basis - h * 1.1, y1 = y0 + h;
    return { svg: `<polyline points="${_n(x)},${_n(y1)} ${_n(x)},${_n(y0)}`
      + ` ${_n(x + w)},${_n(y0)} ${_n(x + w)},${_n(y1)}" fill="none"`
      + ` stroke="${z.marke_farbe}" stroke-width="${_n(lw)}" stroke-linejoin="miter"/>`,
      breite: w + fs * 0.4 };
  }
  // [P-24]/[D-10]: das Z des Deckenanschlusses (13 x 8 ohne Fuellung, oberer Schenkel links,
  // unterer rechts) — woertlich das `<i class="dcs">`-Kaestchen der HTML-Legende. Ein gefuellter
  // Balken zeigte nicht die Form, die das Blatt zeichnet, und waere damit ein zweiter Schluessel.
  if (z.form === "zform") {
    const w = _mmPx(13), h = _mmPx(8), lw = _mmPx(2), b = w / 2;
    const y0 = basis - h * 1.1, y1 = y0 + h;
    return { svg: `<polyline points="${_n(x)},${_n(y0)} ${_n(x + b)},${_n(y0)}`
      + ` ${_n(x + b)},${_n(y1)} ${_n(x + w)},${_n(y1)}" fill="none"`
      + ` stroke="${z.marke_farbe}" stroke-width="${_n(lw)}" stroke-linejoin="miter"/>`,
      breite: w + fs * 0.4 };
  }
  // T10: das L des Winkels Seitenanschluss (10 x 9, ohne Fuellung) — woertlich das
  // `<i class="sas">`-Kaestchen der HTML-Legende.
  if (z.form === "lform") {
    const w = _mmPx(10), h = _mmPx(9), lw = _mmPx(2);
    const y0 = basis - h * 1.1, y1 = y0 + h;
    return { svg: `<polyline points="${_n(x)},${_n(y0)} ${_n(x)},${_n(y1)} ${_n(x + w)},${_n(y1)}" fill="none"`
      + ` stroke="${z.marke_farbe}" stroke-width="${_n(lw)}" stroke-linejoin="miter"/>`,
      breite: w + fs * 0.4 };
  }
  // [A-20]…[A-24]/#97: die Ausgleichspunktmarke — ein gefuelltes Dreieck mit der Spitze nach
  // OBEN (10 x 8), woertlich das `<i class="agp">`-Kaestchen der HTML-Legende und dieselbe Form,
  // die das Blatt unter dem Bodenblech zeichnet. Ein gefuellter Balken (`bar`) zeigte die Form
  // nicht und waere damit ein zweiter Darstellungsschluessel ([D-4]).
  if (z.form === "dreieck") {
    const w = _mmPx(10), h = _mmPx(8);
    const y0 = basis - h * 1.1, y1 = y0 + h;
    return { svg: `<polygon points="${_n(x + w / 2)},${_n(y0)} ${_n(x)},${_n(y1)}`
      + ` ${_n(x + w)},${_n(y1)}" fill="${z.marke_farbe}"/>`, breite: w + fs * 0.4 };
  }
  // #91: die Blechstossmarke — ein stahlfarbenes Blechfeld (11 x 9 wie `plate`) mit der
  // WEISSEN Marke darin, also genau das, was das Blatt zeigt und woertlich das
  // `<i class="plate">`-Kaestchen mit Verlauf der HTML-Legende. Ein einfarbiges Feld in der
  // Markenfarbe waere auf dem hellen Blattgrund unsichtbar, ein dunkles zeigte eine Farbe,
  // die es im Blatt nicht mehr gibt.
  if (z.form === "stoss") {
    const w = _mmPx(11), h = _mmPx(9), y0 = basis - h * 0.85;
    return { svg: _rect(x, y0, w, h, { fuellung: z.marke_farbe, rund: _mmPx(2) })
      + `<line x1="${_n(x + w / 2)}" y1="${_n(y0)}" x2="${_n(x + w / 2)}" y2="${_n(y0 + h)}"`
      + ` stroke="${z.strich_farbe}" stroke-width="${_n(_mmPx(1.6))}"/>`,
      breite: w + fs * 0.4 };
  }
  // 02.12.2026: Durchbruch — weisses Feld mit dunklem Rand und Diagonalkreuz, wie im Blatt.
  if (z.form === "durchbruch") {
    const w = _mmPx(11), h = _mmPx(9), y0 = basis - h * 0.85, lw = _mmPx(1);
    return { svg: `<rect x="${_n(x)}" y="${_n(y0)}" width="${_n(w)}" height="${_n(h)}" fill="#ffffff"`
      + ` stroke="${z.marke_farbe}" stroke-width="${_n(lw)}"/>`
      + `<path d="M${_n(x)} ${_n(y0)}L${_n(x + w)} ${_n(y0 + h)}M${_n(x + w)} ${_n(y0)}L${_n(x)} ${_n(y0 + h)}"`
      + ` fill="none" stroke="${z.marke_farbe}" stroke-width="${_n(lw)}"/>`, breite: w + fs * 0.4 };
  }
  // Deckenanschluss im Lageplan (Felix 07.12.2026): rotes Diagonalkreuz ohne Feld, wie im Blatt.
  if (z.form === "kreuz") {
    const w = _mmPx(9), y0 = basis - w * 0.85, lw = _mmPx(1.6);
    return { svg: `<path d="M${_n(x)} ${_n(y0)}L${_n(x + w)} ${_n(y0 + w)}M${_n(x + w)} ${_n(y0)}L${_n(x)} ${_n(y0 + w)}"`
      + ` fill="none" stroke="${z.marke_farbe}" stroke-width="${_n(lw)}"/>`, breite: w + fs * 0.4 };
  }
  // [D-11] Fugenmarke am Wandende: gestrichelter Strich (14 breit), woertlich das
  // `<i class="wef">`-Kaestchen der HTML-Legende und die Strichelung im Blatt.
  if (z.form === "strich") {
    const w = _mmPx(14), lw = _mmPx(2), y = basis - fs * 0.32;
    return { svg: `<line x1="${_n(x)}" y1="${_n(y)}" x2="${_n(x + w)}" y2="${_n(y)}"`
      + ` stroke="${z.marke_farbe}" stroke-width="${_n(lw)}" stroke-dasharray="${_n(_mmPx(3))} ${_n(_mmPx(2))}"/>`,
      breite: w + fs * 0.4 };
  }
  if (z.form === "chip") {
    const s = _mmPx(10);
    return { svg: _rect(x, basis - s * 0.85, s, s, { fuellung: MANGEL_FARBE, rund: _mmPx(2) }),
      breite: s + fs * 0.5 };
  }
  const w = z.form === "plate" ? _mmPx(11) : _mmPx(14);
  const h = z.form === "plate" ? _mmPx(9) : _mmPx(4);
  return { svg: _rect(x, basis - h * (z.form === "plate" ? 0.85 : 1.1), w, h,
    { fuellung: z.marke_farbe, rund: _mmPx(2) }), breite: w + fs * 0.4 };
}

/**
 * Eine Zeilenliste in eine Kastenbreite setzen — der eine Fluss-Setzer des Blattes.
 *
 * Zeilenarten: `tab` (Bezeichnung links, Wert rechts — die HTML-Tabellen der
 * Seitenspalte), `spalten` (mehrspaltige Tabellenzeile mit Anteilen), `punkte`
 * (Legendenreihe, fliessend wie flex-wrap), `punkt` (Marke + Text, ein Eintrag
 * je Zeile: die Mangelpunkte), `text` (Fliesstext) und `luecke`.
 * Jede Art bricht innerhalb ihrer Spaltenbreite um; abgeschnitten wird nichts.
 * @returns {{svg:string, hoehe:number}}
 */
function _fluss(x, y, breite, zeilen) {
  let s = "", yy = y;
  for (const z of zeilen) {
    if (!z) continue;
    const fs = z.fs || FS_TAB;
    const zh = fs * ZEILE_F;
    if (z.art === "luecke") { yy += z.hoehe == null ? zh * 0.35 : z.hoehe; continue; }
    if (z.art === "tab") {
      // Der Wert steht rechtsbuendig wie `td.r`, und die Bezeichnung bekommt den
      // Platz, den sie braucht — genau wie in der HTML-Tabelle, deren Wertspalte nur
      // so breit ist wie ihr Inhalt (seit dem Vektor-PDF mit den echten Textbreiten
      // gerechnet). Bei der ID-Tabelle ([P-19]) ist es umgekehrt: dort ist die
      // Bezeichnung kurz und die ID-Kette lang, also richtet sich die
      // Bezeichnungsspalte nach ihrem Text und der Wert steht linksbuendig.
      const wertNat = _tb(z.wert, fs, true);
      // Braucht der Wert mehr als die halbe Kastenbreite, bekommt er eigene Zeilen UNTER
      // der Bezeichnung — quer ueber die ganze Kastenbreite. Sonst muesste ein langes Wort
      // („Zuschnittkonflikte") mitten im Wort getrennt werden, und das liest sich wie
      // ein anderer Begriff.
      const eigen = !z.wertLinks && wertNat > breite * 0.5;
      const labelB = z.wertLinks
        ? Math.min(breite * 0.45, _tb(z.label, fs) + fs)
        : eigen ? breite : breite - wertNat - fs * 0.5;
      const wertB = breite - labelB - fs * 0.5;
      const l = _umbruch(z.label, labelB, fs);
      const v = _umbruch(z.wert, eigen ? breite : wertB, fs, !z.wertLinks);
      l.forEach((t, i) => { s += _text(x, yy + (i + 1) * zh, t, { fs }); });
      const vy = eigen ? l.length : 0;
      v.forEach((t, i) => {
        s += z.wertLinks
          ? _text(x + labelB + fs * 0.5, yy + (i + 1) * zh, t, { fs })
          : _text(x + breite, yy + (vy + i + 1) * zh, t, { fs, anker: "end", fett: true });
      });
      yy += (eigen ? l.length + v.length : Math.max(l.length, v.length)) * zh;
      continue;
    }
    if (z.art === "spalten") {
      const summe = z.zellen.reduce((a, c) => a + (c.anteil || 1), 0);
      let zx = x, reihen = 1;
      const teile = [];
      for (const c of z.zellen) {
        const cb = breite * (c.anteil || 1) / summe;
        const t = _umbruch(c.text, cb - fs * 0.4, fs, !!c.fett);
        reihen = Math.max(reihen, t.length);
        teile.push({ t, zx, cb, c });
        zx += cb;
      }
      for (const p of teile) {
        p.t.forEach((t, i) => {
          const yb = yy + (i + 1) * zh;
          s += p.c.anker === "end"
            ? _text(p.zx + p.cb - fs * 0.4, yb, t, { fs, fett: p.c.fett, farbe: p.c.farbe, anker: "end" })
            : _text(p.zx, yb, t, { fs, fett: p.c.fett, farbe: p.c.farbe });
        });
      }
      yy += reihen * zh;
      if (z.linie) s += _hlinie(x, yy + zh * 0.12, breite, z.linie);
      continue;
    }
    if (z.art === "punkte") {
      // Wie `.zlegende`/`.lplegende` (display:flex;flex-wrap:wrap): die Eintraege
      // fliessen nebeneinander und brechen erst am Kastenrand um. Einer je Zeile
      // waere kein anderer Inhalt, aber ein deutlich hoeherer Kasten — und in der
      // Seitenspalte kostet Hoehe am Ende sichtbare Eintraege.
      const lueckeX = _mmPx(10);
      /** @type {Array<Array<{e:any, b:number}>>} */
      const reihen = [];
      let reihe = [], frei = breite;
      for (const e of z.eintraege) {
        const mb = _marke(0, 0, fs, e).breite;
        const b = mb + _tb(e.text, fs);
        if (reihe.length && b > frei) { reihen.push(reihe); reihe = []; frei = breite; }
        reihe.push({ e, b: Math.min(b, breite) });
        frei -= b + lueckeX;
      }
      if (reihe.length) reihen.push(reihe);
      for (const r of reihen) {
        let hoch = 1, rx = x;
        for (const { e, b } of r) {
          const basis = yy + zh;
          const m = _marke(rx, basis, fs, e);
          const t = _umbruch(e.text, Math.max(b, breite / r.length) - m.breite, fs);
          hoch = Math.max(hoch, t.length);
          s += m.svg;
          t.forEach((tt, i) => { s += _text(rx + m.breite, basis + i * zh, tt, { fs, farbe: e.farbe }); });
          rx += b + lueckeX;
        }
        yy += hoch * zh;
      }
      continue;
    }
    if (z.art === "punkt") {
      const basis = yy + zh;
      const m = _marke(x, basis, fs, z);
      const t = _umbruch(z.text, breite - m.breite, fs);
      s += m.svg;
      t.forEach((tt, i) => { s += _text(x + m.breite, basis + i * zh, tt, { fs, farbe: z.farbe }); });
      yy += t.length * zh;
      continue;
    }
    for (const t of _umbruch(z.text, breite, fs, !!z.fett)) {
      yy += zh;
      s += _text(x, yy, t, { fs, farbe: z.farbe, fett: z.fett });
    }
  }
  return { svg: s, hoehe: yy - y };
}

/**
 * Ein Kasten der Seitenspalte (`.zbox`/`.lpbox`): Rahmen, Ueberschrift, Fluss.
 * Die Ueberschrift bleibt in ihrer Originalschreibweise — `text-transform` ist eine
 * Darstellungsangabe des Stylesheets und kein anderer Wortlaut.
 * @returns {{svg:string, hoehe:number}}
 */
function _kasten(x, y, breite, titel, zeilen, o = {}) {
  const innen = breite - 2 * KASTEN_PAD_X;
  const kopfH = titel ? FS_H4 * ZEILE_F + _mmPx(5) : 0;
  const f = _fluss(x + KASTEN_PAD_X, y + KASTEN_PAD_Y + kopfH, innen, zeilen);
  const hoehe = 2 * KASTEN_PAD_Y + kopfH + f.hoehe;
  let s = _rect(x, y, breite, hoehe, {
    rahmen: o.mangel ? MANGEL_FARBE : RAHMEN, lw: o.mangel ? 0.4 : 0.25, rund: _mmPx(3),
  });
  if (titel) {
    s += _text(x + KASTEN_PAD_X, y + KASTEN_PAD_Y + FS_H4, titel,
      { fs: FS_H4, farbe: o.mangel ? MANGEL_FARBE : GRAU, fett: true });
  }
  return { svg: s + f.svg, hoehe };
}

/**
 * Das Schriftfeld (`.ztitleblock`/`.lptitleblock`): Spalten mit Anteilen, je Spalte
 * k/v-Zeilen. Die Reihenhoehe folgt dem groessten Umbruchbedarf der Reihe — ein
 * langer Projektname bekommt eine zweite Zeile, statt abgeschnitten zu werden.
 * Zurueckgegeben wird erst das MASS: die Blattaufteilung braucht die Hoehe, bevor
 * gezeichnet werden kann.
 * @returns {{hoehe:number, zeichne:(x:number,y:number)=>string}}
 */
function _schriftfeld(breite, spalten, kBreite) {
  const summe = spalten.reduce((a, c) => a + c.anteil, 0);
  const breiten = spalten.map((c) => breite * c.anteil / summe);
  const reihen = spalten.reduce((m, c) => Math.max(m, c.felder.length), 0);
  const teile = spalten.map((c, i) => c.felder.map(
    (f) => _umbruch(f.v, breiten[i] - kBreite - _mmPx(12), FS_KOPF_V, true)));
  /** @type {number[]} */
  const reihenH = [];
  for (let r = 0; r < reihen; r++) {
    let n = 1;
    for (const sp of teile) if (sp[r]) n = Math.max(n, sp[r].length);
    reihenH.push(n * FS_KOPF_V * ZEILE_F + _mmPx(8));
  }
  const hoehe = reihenH.reduce((a, b) => a + b, 0);
  return {
    hoehe,
    zeichne(x, y) {
      let s = _rect(x, y, breite, hoehe, { fuellung: "#ffffff", rahmen: KOPF_RAHMEN, lw: 0.4, rund: _mmPx(3) });
      let cx = x;
      spalten.forEach((c, ci) => {
        const cb = breiten[ci];
        if (ci) s += `<line x1="${_n(cx)}" y1="${_n(y)}" x2="${_n(cx)}" y2="${_n(y + hoehe)}"`
          + ` stroke="#cfd5db" stroke-width="0.15"/>`;
        let fy = y;
        c.felder.forEach((f, ri) => {
          const rh = reihenH[ri];
          s += _rect(cx, fy, kBreite, rh, { fuellung: KOPF_GRUND });
          if (ri) s += _hlinie(cx, fy, cb, TRENN);
          s += _text(cx + _mmPx(6), fy + FS_KOPF_K + _mmPx(4), f.k, { fs: FS_KOPF_K, farbe: GRAU });
          teile[ci][ri].forEach((t, i) => {
            s += _text(cx + kBreite + _mmPx(6), fy + FS_KOPF_V * ZEILE_F * (i + 1) - _mmPx(1), t,
              { fs: FS_KOPF_V, fett: true, farbe: f.warn ? WARN_FARBE : TINTE });
          });
          fy += rh;
        });
        cx += cb;
      });
      return s;
    },
  };
}

/**
 * Die kanonische Zeichnung in ihr Blattfeld setzen — in NATUERLICHER Papier-mm-Groesse
 * und zentriert; nur wenn sie nicht ins Feld passt, wird sie gleichmaessig verkleinert
 * (genau das tut `.zsvg svg{max-width:100%;max-height:100%;width:auto}` im Blatt).
 * Vergroessert wird NIE — der angeschriebene Masstab waere sonst unwahr ([D-2]/[N-8]).
 * Eingebettet wird `inner` unveraendert in einem verschachtelten `<svg>` mit der
 * originalen viewBox, wie in `lageplanSvgDatei()`/`zeichnungSvgDatei()`.
 */
function _zeichnungInFeld(feld, inner, vb) {
  const sc = Math.min(1, feld.w / Math.max(0.001, vb.w), feld.h / Math.max(0.001, vb.h));
  const w = vb.w * sc, h = vb.h * sc;
  const x = feld.x + (feld.w - w) / 2, y = feld.y + (feld.h - h) / 2;
  return `<svg x="${_n(x)}" y="${_n(y)}" width="${_n(w)}" height="${_n(h)}"`
    + ` viewBox="${_n(vb.x)} ${_n(vb.y)} ${_n(vb.w)} ${_n(vb.h)}"`
    + ` preserveAspectRatio="xMidYMid meet">${inner}</svg>`;
}

/**
 * Wasserzeichen „Vorabzug" (`.zwm`/`.lpwm`) — dieselbe Farbe und Drehung wie im
 * Blatt. Gross geschrieben, weil das Stylesheet `text-transform:uppercase` setzt.
 */
function _wasserzeichen(blatt) {
  const cx = blatt.w / 2, cy = blatt.h / 2;
  return `<g class="wm" transform="rotate(-32 ${_n(cx)} ${_n(cy)})">`
    + `<text x="${_n(cx)}" y="${_n(cy + _mmPx(50))}" font-size="${_n(_mmPx(150))}"`
    + ` font-family="${SCHRIFT}" font-weight="800" letter-spacing="${_n(_mmPx(8))}"`
    + ` text-anchor="middle" fill="rgba(201,70,28,.14)">VORABZUG</text></g>`;
}

/**
 * Die drei Felder des Blattes aus Blattmass und Schriftfeldhoehe. `spalten` ist die Zahl
 * der Tabellenspalten nebeneinander (Wandblatt: aus `blattFuer()`, [D-2]; sonst 1).
 */
function _blattfelder(blatt, kopfH, spalten = 1) {
  const innen = blatt.w - 2 * RAND_MM;
  const h = blatt.h - 2 * RAND_MM - LUECKE_MM - kopfH;
  const sp = spalten * SPALTE_MM + (spalten - 1) * KASTEN_LUECKE;
  return {
    zeichnung: { x: RAND_MM, y: RAND_MM, w: innen - sp - LUECKE_MM, h },
    spalte: { x: RAND_MM + innen - sp, y: RAND_MM, w: sp, h },
    kopf: { x: RAND_MM, y: blatt.h - RAND_MM - kopfH, w: innen, h: kopfH },
  };
}

/**
 * Die Kaesten der Seitenspalte stapeln — geklippt wie `overflow:hidden` im Blatt. Ist das
 * Feld breiter als eine Spalte (Wandblatt mit mehreren Tabellenspalten, [D-2]), beginnt ein
 * Kasten, der nicht mehr unter den vorigen passt, die naechste Spalte — wie `.zside` im
 * HTML-Blatt. Ein einspaltiges Feld bleibt zeichengleich.
 */
function _seitenspalte(feld, kaesten) {
  let s = `<clipPath id="${CLIP_SPALTE}">`
    + _rect(feld.x, feld.y, feld.w, feld.h, { fuellung: "#000" }) + `</clipPath>`
    + `<g clip-path="url(#${CLIP_SPALTE})">`;
  const breite = Math.min(feld.w, SPALTE_MM);
  let x = feld.x, y = feld.y;
  for (const k of kaesten) {
    if (!k) continue;
    let box = _kasten(x, y, breite, k.titel, k.zeilen, k);
    if (y > feld.y && y + box.hoehe > feld.y + feld.h
        && x + 2 * breite + KASTEN_LUECKE <= feld.x + feld.w + 1e-6) {
      x += breite + KASTEN_LUECKE; y = feld.y;
      box = _kasten(x, y, breite, k.titel, k.zeilen, k);
    }
    s += box.svg;
    y += box.hoehe + KASTEN_LUECKE;
  }
  return s + `</g>`;
}

/** Der Zeichnungskasten mit Titelzeile und optionalen Warnabsaetzen. */
function _zeichnungskasten(feld, titel, warnungen, inner, vb) {
  let s = _rect(feld.x, feld.y, feld.w, feld.h, { rahmen: RAHMEN, lw: 0.25, rund: _mmPx(3) });
  let y = feld.y;
  const capH = FS_CAP * ZEILE_F + _mmPx(4);
  s += _text(feld.x + _mmPx(8), y + FS_CAP + _mmPx(5), titel, { fs: FS_CAP, fett: true, farbe: CAP_FARBE });
  y += capH;
  s += _hlinie(feld.x, y, feld.w, RAHMEN);
  for (const text of (warnungen || [])) {
    const z = _umbruch(text, feld.w - 2 * _mmPx(8), FS_WARN);
    const h = z.length * FS_WARN * ZEILE_F + _mmPx(6);
    s += _rect(feld.x, y, feld.w, h, { fuellung: WARN_GRUND });
    z.forEach((t, i) => {
      s += _text(feld.x + _mmPx(8), y + _mmPx(3) + (i + 1) * FS_WARN * ZEILE_F, t,
        { fs: FS_WARN, farbe: WARN_FARBE });
    });
    y += h;
    s += _hlinie(feld.x, y, feld.w, WARN_RAHMEN);
  }
  const innenFeld = { x: feld.x + _mmPx(6), y: y + _mmPx(6),
    w: feld.w - 2 * _mmPx(6), h: feld.y + feld.h - y - 2 * _mmPx(6) };
  return s + _zeichnungInFeld(innenFeld, inner, vb);
}

// ------------------------------------------------- Wortlaut der Blattbeigaben
//
// Diese Texte stehen bewusst LOKAL — dasselbe Muster wie der
// Brandschutz-Darstellungsschluessel in `sembla-zeichnung.js` seit #79: zwei
// Ausgabewege duerfen nicht aneinanderhaengen, `sembla-zeichnung.js` bleibt
// unberuehrt, und die Wortlaut- und Farbgleichheit zu `legendeHtml()`/
// `maengelHtml()`/`schriftfeldHtml()` sichert der Test — nicht eine Verdrahtung.
// Alle Kennfarben, Kuerzel und Bauteilnamen kommen dagegen aus den kanonischen
// Konstanten (`FARBE`, `BRANDKLASSE`, `VERZAHNUNG`, `ART_*`, `STUECK_LABEL`,
// `SEITEN`); eine zweite Werteliste gaebe es hier nicht.

/** Fusstext des Mangelblocks der Wandzeichnung ([Z-5]/[Z-6]). */
export const MANGEL_FUSS = "Bis zur Behebung sind Zeichnung und Stückliste dieses Blattes "
  + "unvollständig: Für die betroffenen Segmente ist kein Zuschnitt bestimmt — es wird "
  + "ausdrücklich keine Länge und keine Ersatzstange angenommen.";

/** Fusstext des Verzahnungs-Mangelblocks ([G-10]/[G-12]). */
export const VERZAHNUNG_FUSS = "Abgewiesene Bereiche sind im gezeichneten Verband "
  + "nicht ausgeführt: die Steine stehen dort wie ohne Verzahnung. Der Anschluss ist "
  + "in „Wandplanung\" zu berichtigen — hier wird nichts angenommen und nichts "
  + "stillschweigend zurechtgerückt.";

/**
 * Kennzeichnungsschluessel der Einbauteile unter der Legende ([P-19]). Das Reststueck ist
 * ein Standardteil (Entscheid 2026-09-14) und steht nicht mehr eigens.
 */
export const EINBAUTEIL_FUSS = `${ART_SYMBOL.standard} ${ART_LABEL.standard} · `
  + `${ART_SYMBOL.sonder} ${ART_LABEL.sonder} · `
  + "Einbauteil-ID GS-k<Spannachse>.<Segment von unten>.<Stück von unten> — "
  + "dieselben IDs führt die Baustellenstückliste (Modul 4).";

/** Erklaerung des Verzahnungskastens im Lageplanblatt (#83). */
export const VERZAHNUNG_INFO = "Diese Wände greifen an ihren Verzahnungsbereichen "
  + "ineinander — zulässige Verbindung, keine Kollision ([K-13]/[G-10]). Im Plan ist "
  + `die Stelle als ${VERZAHNUNG_LP.merkmal} gekennzeichnet.`;

/**
 * Der Darstellungsschluessel des LAGEPLANblattes (#79/#83/#84) als Datenliste —
 * dieselben Eintraege, dieselbe Reihenfolge und derselbe Wortlaut wie
 * `legendeHtml()` in `sembla-lageplan.js`.
 */
export function legendeLageplan() {
  return [
    { form: "plate", marke_farbe: FARBE_LP.wand, text: "Wand (125 mm breit)" },
    { form: "bar", marke_farbe: FARBE_LP.mittellinie, text: "Mittellinie (Bezug, [K-2])" },
    { form: "bar", marke_farbe: SEITEN.vorder.farbe,
      text: `Kante in Kennfarbe: ${SEITEN.vorder.name} der Wand` },
    { form: "bar", marke_farbe: SEITEN.rueck.farbe,
      text: `Kante in Kennfarbe: ${SEITEN.rueck.name} der Wand` },
    { form: "bar", marke_farbe: BRAND_LP.F0.farbe,
      text: `${BRAND_LP.F0.kuerzel} ${BRAND_LP.F0.name} — Wandfläche ${BRAND_LP.F0.merkmal}` },
    { form: "plate", marke_farbe: BRAND_LP.F30.farbe,
      text: `${BRAND_LP.F30.kuerzel} ${BRAND_LP.F30.name} — Wandfläche `
        + `${BRAND_LP.F30.merkmal} (Planungskennzeichnung, kein Nachweis)` },
    { form: "bar", marke_farbe: FARBE_LP.mass, text: "treibende Bemaßung ([K-3])" },
    { form: "kuerzel", kuerzel: "1", marke_farbe: TINTE,
      text: NUMMERNBLASE_TEXT },
    { form: "plate", marke_farbe: FARBE_LP.fehler, text: "Widerspruch / Kollision ([K-6]/[K-13])" },
  ];
}

/**
 * Der Darstellungsschluessel des WANDblattes ([D-4]/[P-19], #79/#82/#110) als Datenliste —
 * dieselben Eintraege, dieselbe Reihenfolge und derselbe Wortlaut wie `legendeHtml(w)`
 * in `sembla-zeichnung.js`. Die bedingten Eintraege haengen an genau denselben
 * Abfragen: ein Alt-Wandelement ohne reale Blechteile bekommt sie nicht ([D-4]).
 * Die Stangeneintraege kommen aus `stangenLegendeZ()` — derselben Ableitung wie im HTML
 * (je vorkommende Standardlaenge eine eigene Farbe, nur Gezeichnetes).
 * @param {any} w @param {{stangen_laengen_mm?:number[]}} [opts]
 */
export function legendeWand(w, opts = {}) {
  const el = w || {};
  return [
    ...stangenLegendeZ(w, opts).map((e) => ({ form: "bar", marke_farbe: e.farbe, text: e.text })),
    // #110: stehender Zylinder statt Punkt — dieselbe Markenform wie im HTML-Spiegel.
    // 2026-10-07: Kopplungsmutter und Fussschraube mit eigenen Kennfarben — dieselben drei
    // Eintraege wie im HTML-Spiegel (`legendeHtml`).
    { form: "zyl", marke_farbe: FARBE_Z.kupplung, text: "Kopplungsmutter" },
    { form: "zyl", marke_farbe: FARBE_Z.mutter, text: "Verankerung (Mutter)" },
    { form: "zyl", marke_farbe: FARBE_Z.schraube, text: "Sechskantschraube (Spannblech unten)" },
    { form: "plate", marke_farbe: FARBE_Z.platte, text: "Spannplatte" },
    { form: "plate", marke_farbe: FARBE_Z.stahl, text: "Spannblech unten / oben" },
    ...(bodenblechStoesse(el).length
      ? [{ form: "stoss", marke_farbe: FARBE_Z.stahl, strich_farbe: BLECHSTOSS.farbe,
        text: `${BLECHSTOSS.label} (Spannblech unten)` }] : []),
    ...(bodenblechTeile(el).some((t) => t.art === "sonder")
      ? [{ form: "plate", marke_farbe: BLECH_SONDER.farbe,
        text: BLECH_SONDER.label }] : []),
    // #110: Einlegeblech der Zwischenspannpunkte — an GENAU DERSELBEN Abfrage wie im
    // HTML (`wirksameZwischenpunkte`), an derselben Stelle der Reihe, mit demselben
    // Wortlaut und derselben Kennfarbe. Eine Wand ohne wirksamen Punkt bekommt ihn nicht.
    ...(wirksameZwischenpunkte(el).length
      ? [{ form: "profil", marke_farbe: ZWISCHENPUNKT.farbe, text: ZWISCHENPUNKT.label }] : []),
    // [P-24]/[D-10]: der Deckenanschluss — an GENAU DERSELBEN Abfrage wie im HTML (die vom
    // Rechenkern gerechnete Punktliste), an derselben Stelle der Reihe, mit demselben Wortlaut
    // und derselben Kennfarbe. Eine Wand ohne Anschlusspunkt bekommt ihn in keiner der beiden.
    ...((el.deckenanschlusspunkte || []).length
      ? [{ form: "zform", marke_farbe: DECKENANSCHLUSS.farbe, text: DECKENANSCHLUSS.label }] : []),
    // T10: Winkel Seitenanschluss — dieselbe Abfrage wie im HTML (`legendeHtml`).
    ...(seitenanschlussWinkel(el).winkel.length
      ? [{ form: "lform", marke_farbe: SEITENANSCHLUSS.farbe, text: SEITENANSCHLUSS.label }] : []),
    // [A-20]…[A-24]/#97: der Ausgleichspunkt — an GENAU DERSELBEN Abfrage wie im HTML (die vom
    // Rechenkern gerechnete Punktliste), an derselben Stelle der Reihe, mit demselben Wortlaut
    // und derselben Kennfarbe. Eine Wand ohne Punkt bekommt ihn in KEINER der beiden.
    ...((el.ausgleichspunkte || []).length
      ? [{ form: "dreieck", marke_farbe: AUSGLEICHSPUNKT.farbe,
        text: `${AUSGLEICHSPUNKT.label}` }] : []),
    { form: "plate", marke_farbe: FARBE_Z.i3, text: "i3 (37,5 cm)" },
    { form: "plate", marke_farbe: FARBE_Z.i2, text: "i2 (25 cm)" },
    { form: "kuerzel", kuerzel: BRAND_Z.F0.kuerzel, marke_farbe: BRAND_Z.F0.farbe,
      text: BRAND_Z.F0.name },
    { form: "kuerzel", kuerzel: BRAND_Z.F30.kuerzel, marke_farbe: BRAND_Z.F30.farbe,
      text: BRAND_Z.F30.name },
    ...((el.interlocks || []).length
      ? [{ form: "kuerzel", kuerzel: VERZAHNUNG_Z.kuerzel, marke_farbe: FARBE_Z.verzahnung,
        text: VERZAHNUNG_Z.name }] : []),
    // [D-11] Fugenmarken an den Wandenden — dieselbe Abfrage wie im HTML (`legendeHtml`).
    // Form `strich`: gestrichelt wie die Marke im Blatt (Felix 06.12.2026, 23:14).
    ...wandendenLegende(el).map((e) => ({ form: "strich", marke_farbe: e.farbe, text: e.text })),
  ];
}

// -------------------------------------------------------- Blattkomposition

/**
 * Das LAGEPLANblatt als reine, selbstgenuegsame SVG-Zeichenkette ([N-1] … [N-9]).
 *
 * Gerechnet wird nichts: `lageplanSvg()` liefert Zeichnung und Masstab,
 * `kopfFelder()` das Schriftfeld ([N-6]/[L-11]) und `daten.hintergrund`/
 * `daten.verzahnungen` die beiden bedingten Kaesten (die Wandtabelle ist seit dem
 * Entscheid vom 03.11.2026 entfallen). Der
 * Planhintergrund steckt als Data-URL in `inner` und reist unveraendert mit ([N-9]).
 * @returns {{inhalt:string, titel:string, format:string, masstab:number, blatt_mm:{w:number,h:number}}}
 */
export function lageplanBlattInhalt(daten, opts) {
  const o = normOptionenLp(opts);
  const z = lageplanSvg(daten, o);
  const blatt = blattInnenLp(/** @type {any} */ (o.format));
  const titel = lageplanTitel(daten, z.masstab);

  // Schriftfeld zuerst: die Blattaufteilung braucht seine Hoehe. Fuenf Spalten zu je
  // zwei Feldern — genau die Aufteilung von `schriftfeldHtml()` (#59).
  const felder = kopfFelder({ ...daten, _passt: z.passt }, z.masstab);
  const spalten = [];
  const anteile = [1.5, 1.2, 1, 1, 0.9];
  for (let i = 0; i < felder.length; i += 2) {
    spalten.push({ anteil: anteile[spalten.length] || 1, felder: felder.slice(i, i + 2) });
  }
  const kopf = _schriftfeld(blatt.w - 2 * RAND_MM, spalten, _mmPx(70));
  const f = _blattfelder(blatt, kopf.hoehe);

  // Warnabsaetze: zwei GETRENNTE Gruende mit verschiedenen Auswegen ([N-8], #59).
  const warnungen = [];
  if (!z.passt) {
    warnungen.push(z.benoetigt > z.masstab
      ? `Das Geschoss ist für dieses Blatt zu groß: selbst 1 : `
        + `${MASSSTAEBE_LP[MASSSTAEBE_LP.length - 1]} genügt nicht (benötigt wären 1 : `
        + `${Math.ceil(z.benoetigt)}). Die Zeichnung bleibt vollständig und wird weder `
        + `beschnitten noch gekachelt — der Ausdruck ist dann aber nicht maßstabsgetreu. `
        + `Größeres Blattformat wählen oder das Geschoss fachlich teilen ([N-8]).`
      : `Der Maßstab 1 : ${z.masstab} passt, aber die ausgewichenen Nummernblasen `
        + `brauchen mehr Zeichnungsrand, als dieses Blattfeld hergibt `
        + `(${_fmt(z.voll_breite_mm, 1)} × ${_fmt(z.voll_hoehe_mm, 1)} mm bei einem Feld von `
        + `${_fmt((BLATT_LP[o.format] || BLATT_LP.a3).feld_mm.w)} × `
        + `${_fmt((BLATT_LP[o.format] || BLATT_LP.a3).feld_mm.h)} mm). Jede Blase bleibt `
        + `vollständig sichtbar und wird nicht beschnitten — der Ausdruck ist dann aber `
        + `nicht maßstabsgetreu. Größeres Blattformat wählen ([N-8]).`);
  }

  // Die fruehere Wandtabelle „Wände im Geschoss" (Nr. | Wand | Höhe) ist mit dem Entscheid
  // vom 03.11.2026 ersatzlos entfallen — die Blase traegt die feste Wandnummer.

  // Planhintergrund (#80/[N-9]) und Verzahnungen (#83) nur, wenn es sie gibt — sonst
  // waere es ein Kasten ueber eine Sache, die es nicht gibt.
  const hg = daten.hintergrund || null;
  let hgZeile = null;
  if (hg && hg.status !== "keiner") {
    const gezeigt = hg.status === "gesetzt" && o.transparenz < 100;
    const zusatz = hg.status !== "gesetzt" ? ""
      : gezeigt
        ? ` Dargestellt mit ${_fmt(o.transparenz)} % Transparenz${hg.name ? ` (${hg.name})` : ""}.`
        : " Die Transparenz steht auf 100 % — der Hintergrund ist deshalb ausgeblendet.";
    hgZeile = { art: "text", fs: FS_KLEIN, farbe: INFO_FARBE, text: hg.text + zusatz };
  }
  const zusatz = zusatzLegende(daten, o);
  const verz = (daten.verzahnungen || []).map((v) => ({
    art: "text", fs: FS_TAB_LP,
    text: `• „${v.name_a}“ und „${v.name_b}“ — Rasterfeld ${v.raster.a} bzw. ${v.raster.b}`,
  }));

  const inhalt = _rect(0, 0, blatt.w, blatt.h, { fuellung: "#ffffff" })
    + (o.wasserzeichen ? _wasserzeichen(blatt) : "")
    + _zeichnungskasten(f.zeichnung, titel, warnungen, z.inner,
      { x: z.rand.links ? -z.rand.links : 0, y: z.rand.oben ? -z.rand.oben : 0,
        w: z.voll_breite_mm, h: z.voll_hoehe_mm })
    + _seitenspalte(f.spalte, [
      { titel: "Darstellung", zeilen: [
        { art: "punkte", fs: FS_KLEIN, eintraege: legendeLageplan() }] },
      // 02.12.2026: nur vorhanden, wenn das Blatt Fugen, Durchbrueche oder automatische Masse zeigt.
      zusatz.length ? { titel: ZUSATZ_LEGENDE_TITEL, zeilen: [{ art: "punkte", fs: FS_KLEIN,
        eintraege: zusatz.map((e) => ({ form: e.form, marke_farbe: e.farbe, text: e.text })) }] } : null,
      hgZeile ? { titel: "Planhintergrund", zeilen: [hgZeile] } : null,
      verz.length ? { titel: "Verzahnungen", zeilen: [
        { art: "text", fs: FS_KLEIN, farbe: INFO_FARBE, text: VERZAHNUNG_INFO }, ...verz,
      ] } : null,
    ])
    + kopf.zeichne(f.kopf.x, f.kopf.y);

  return { inhalt, titel, format: o.format, masstab: z.masstab, blatt_mm: blatt };
}

/**
 * Das WANDblatt als reine, selbstgenuegsame SVG-Zeichenkette ([D-1] … [D-8]).
 *
 * Zeichnung, Mengen, Kennzahlen, IDs und Maengel kommen unveraendert aus
 * `sembla-zeichnung.js`; das Format folgt der in Modul 7 getroffenen
 * Darstellungswahl dieser Wand ([D-7]).
 * @returns {{inhalt:string, titel:string, format:string, masstab:number, blatt_mm:{w:number,h:number}}}
 */
export function wandBlattInhalt(w, eingaben = {}, opts = {}) {
  const o = normOptionenZ(opts);
  const z = zeichnungSvg(w, o);
  // [D-2] Das Blatt der Wand (fester Masstab 1:20, das Blatt waechst) — dieselbe Ableitung
  // wie das HTML-Blatt von Modul 7: Papiermass, Rand, Innenflaeche, Tabellenspalten.
  const B = blattFuerZ(w, o, z);
  const blatt = B.innen_mm;
  const titel = zeichnungTitel(w, z.masstab, o.planinhalt);

  // Schriftfeld: GENAU die zwingenden Angaben ([D-8], #61). Ein leeres optionales
  // Feld erzeugt keine Zeile — kein „–", kein „###".
  const p = (eingaben && eingaben.projekt) || {};
  const dim = _mmMass(w.length_mm) + " × " + _mmMass(w.height_mm);
  const nurGesetzt = (arr) => arr.filter((f) => f.v !== undefined && f.v !== null && String(f.v) !== "");
  const kopf = _schriftfeld(blatt.w - 2 * RAND_MM, [
    { anteil: 2.2, felder: nurGesetzt([
      { k: "Projekt", v: p.name || w.name }, { k: "Wand", v: (w.name || "") + " · " + dim },
      { k: "Blatt", v: B.label }]) },
    { anteil: 1.2, felder: nurGesetzt([
      { k: "Planinhalt", v: o.planinhalt }, { k: "Plan Nr.", v: p.plan_nr },
      { k: "Index", v: p.index }]) },
    { anteil: 1.1, felder: nurGesetzt([
      { k: "Maßstab", v: `1 : ${z.masstab}` }, { k: "Einheit", v: "mm" },
      { k: "Gez.", v: p.gez }]) },
  ], _mmPx(96));
  const f = _blattfelder(blatt, kopf.hoehe, B.spalten);

  const ids = einbauteilZeilen(w);
  const mangel = konfliktZeilen(w);
  const vz = verzahnungZeilen(w);
  const gt = geteiltZeilen(w);

  const inhalt = _rect(0, 0, blatt.w, blatt.h, { fuellung: "#ffffff" })
    + (o.wasserzeichen ? _wasserzeichen(blatt) : "")
    + _zeichnungskasten(f.zeichnung, titel, null, z.inner,
      { x: 0, y: 0, w: z.breite_mm, h: z.hoehe_mm })
    + _seitenspalte(f.spalte, [
      { titel: "Baustellenstückliste (Mengen)", zeilen: bomZeilen(w)
        .map((r) => ({ art: "tab", fs: FS_TAB, label: r.label, wert: r.menge })) },
      ids.length ? { titel: EINBAUTEIL_TITEL, zeilen: ids
        .map((r) => ({ art: "tab", fs: FS_IDS, wertLinks: true, label: r.label, wert: r.wert })) } : null,
      { titel: "Vorspannung", zeilen: vorspannZeilen(w)
        .map((r) => ({ art: "tab", fs: FS_TAB, label: r.label, wert: r.wert })) },
      gt.length ? { titel: GETEILT_TITEL, zeilen: gt
        .map((e) => ({ art: "punkt", form: "chip", fs: FS_KLEIN, text: e.text })) } : null,
      mangel.length ? { titel: MANGEL_TITEL, mangel: true, zeilen: [
        ...mangel.map((e) => ({ art: "punkt", form: "chip", fs: FS_KLEIN,
          text: `${e.text} Betrifft ${e.anzahl} Segment(e)`
            + (e.straenge.length ? ` in Spannachse ${e.straenge.map((k) => "k" + k).join(", ")}` : "")
            + "." })),
        { art: "text", fs: FS_FUSS, farbe: GRAU, text: MANGEL_FUSS },
      ] } : null,
      vz.length ? { titel: VERZAHNUNG_TITEL, mangel: true, zeilen: [
        ...vz.map((e) => ({ art: "punkt", form: "chip", fs: FS_KLEIN,
          text: `${e.text} ${e.wo}.` })),
        { art: "text", fs: FS_FUSS, farbe: GRAU, text: VERZAHNUNG_FUSS },
      ] } : null,
      { titel: "Darstellung", zeilen: [
        { art: "punkte", fs: FS_KLEIN, eintraege: legendeWand(w, o) },
        { art: "text", fs: FS_FUSS, farbe: GRAU, text: EINBAUTEIL_FUSS },
      ] },
    ])
    + kopf.zeichne(f.kopf.x, f.kopf.y);

  return { inhalt, titel, format: B.format, masstab: z.masstab, blatt_mm: blatt,
    papier_mm: { ...B.papier_mm }, rand_mm: B.rand_mm, blatt: B };
}

/**
 * Die Zeichenkette, die TATSAECHLICH ins PDF uebersetzt wird — der Ort der Invariante
 * aus #98/#107: kein `foreignObject`, kein externer Verweis, kein Stylesheet.
 *
 * Ohne Pixelmasse traegt das Wurzelelement seine Papier-mm und ist damit eine
 * eigenstaendig lesbare Blattdatei; mit Pixelmassen traegt dieselbe `viewBox` eine
 * Zielgroesse in Bildpunkten (fuer eine Rasterung von aussen — der Export selbst
 * rastert seit dem 07.12.2026 nicht mehr).
 * @param {{titel?:string, inhalt:string, blatt_mm:{w:number,h:number}}} seite
 * @param {{breite_px?:number, hoehe_px?:number}} [px]
 */
export function blattSvg(seite, px = {}) {
  const w = seite.blatt_mm.w, h = seite.blatt_mm.h;
  const mitPx = Number.isFinite(px.breite_px) && Number.isFinite(px.hoehe_px);
  const groesse = mitPx
    ? ` width="${_n(px.breite_px)}" height="${_n(px.hoehe_px)}"`
    : ` width="${_n(w)}mm" height="${_n(h)}mm"`;
  return `<svg xmlns="http://www.w3.org/2000/svg"${groesse}`
    + ` viewBox="0 0 ${_n(w)} ${_n(h)}">`
    + `<title>${_esc(seite.titel || "")}</title>`
    + `<clipPath id="${CLIP_FELD}">${_rect(0, 0, w, h, { fuellung: "#000" })}</clipPath>`
    + `<g clip-path="url(#${CLIP_FELD})">${seite.inhalt}</g></svg>`;
}

// ------------------------------------------------------------- Dateinamen

/**
 * Dateisicherer Namensstamm. Bewusst LOKAL und nicht aus `sembla-archiv.js`
 * importiert: der Zeichnungsexport haengt fachlich nicht am Projektarchiv, und
 * `sembla-lageplan.js` haelt sich fuer `dateiRumpf()` aus demselben Grund eine
 * eigene Fassung. Es ist eine Schreibweise, keine Fachregel.
 * @param {any} name @returns {string}
 */
export function sicherStamm(name) {
  const um = { "ä": "ae", "ö": "oe", "ü": "ue", "Ä": "Ae", "Ö": "Oe",
    "Ü": "Ue", "ß": "ss" };
  return String(name == null ? "" : name)
    // Umlaute werden UEBERTRAGEN statt getilgt: „Gebaeude" liest sich, „Geb_ude"
    // nicht. Das ist eine Schreibweise fuer Dateinamen und beruehrt keinen
    // gespeicherten Namen — in Mappe und Blatt steht weiter der echte.
    .replace(/[äöüÄÖÜß]/g, (c) => um[c])
    .replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^_+|_+$/g, "") || "unbenannt";
}

/**
 * Verstaendliche und zugleich kollisionsfreie Dateinamen je Geschoss.
 *
 * Zuerst der sprechende Name `Gebaeude_Geschoss`. Weil das Gebaeude darin steht,
 * kollidieren zwei „EG" in verschiedenen Gebaeuden gar nicht erst; erst wenn ein
 * Gebaeude zwei gleichnamige Geschosse fuehrt, bekommen ALLE Mitglieder dieser
 * Gruppe ihre Kennung angehaengt — nicht nur die spaeteren. Sonst haenge die
 * Benennung an der Reihenfolge, und dasselbe Geschoss hiesse in zwei
 * Exportlaeufen verschieden.
 * @param {Array<{id:string, gebaeude:string, geschoss:string}>} eintraege
 * @returns {string[]}
 */
export function pdfNamen(eintraege) {
  const roh = eintraege.map((e) => `${sicherStamm(e.gebaeude)}_${sicherStamm(e.geschoss)}`);
  const zaehler = new Map();
  for (const r of roh) zaehler.set(r, (zaehler.get(r) || 0) + 1);
  return roh.map((r, i) => (zaehler.get(r) > 1 ? `${r}__${sicherStamm(eintraege[i].id)}` : r) + ".pdf");
}

/** Name des ZIP-Archivs (ohne Endung) — der Bezug ist das gewaehlte Projekt. */
export function zipName(mappe) {
  const m = MAPPE.normMappe(mappe);
  return "SEMBLA_Zeichnungen_" + sicherStamm(m.projekt.name || "Projekt");
}

// ------------------------------------------------------------- Blattfolge

/**
 * Die Seiten EINES Geschosses: Lageplan zuerst, danach je zugeordneter Wand
 * genau ein Wandblatt — die Wandblaetter in alphabetischer NAMENSFOLGE (#107),
 * die Folge der Geschossdateien bleibt die Reihenfolge der Projektmappe.
 *
 * Gerechnet wird nichts: `lageplanDaten()` leitet nach [N-3] bei jedem Aufruf
 * frisch aus Mappe und kanonischem Loeserergebnis ab. Fehlt das Wandelement, ist
 * das ein verwaister Eintrag ([L-4]): er wird BENANNT und uebersprungen, nie
 * durch geratene Werte ersetzt.
 *
 * `format` betrifft AUSSCHLIESSLICH den Lageplan (Modul 9 kennt keine gespeicherte
 * Formatwahl, Standard A3); das Wandblatt folgt `eingaben.zeichnung` ([D-7]).
 *
 * @param {{mappe:any, geschossId:string, elemente:any[],
 *   leseEingaben:(id:string)=>any, hintergrund?:any, format?:string,
 *   stangen_laengen_mm?:number[]}} p  `stangen_laengen_mm`: Standardlaengen des Katalogs
 *   fuer die Stangenfarben ([D-4]); ohne Angabe gilt die Auswahl der jeweiligen Wand.
 * @returns {{seiten:Array<object>, luecken:string[]}}
 */
export function blaetterFuerGeschoss(p) {
  // Darstellung des Positionsplans (Felix Bauroth 08.12.2026): die in Modul 9 bzw. im Popup
  // „Darstellung“ des Exportdialogs gemerkte Einstellung (`store.positionsplanDarstellung`).
  // Ohne Angabe gilt der bisherige Stand (A3, automatische Masse an).
  const darst = (p.darstellung && typeof p.darstellung === "object") ? p.darstellung : null;
  const fRoh = p.format !== undefined ? p.format : (darst ? darst.format : undefined);
  const format = (fRoh === "a4" || fRoh === "a3") ? fRoh : "a3";
  /** @type {Array<object>} */
  const seiten = [];
  /** @type {string[]} */
  const luecken = [];
  const treffer = MAPPE.findeGeschoss(p.mappe, p.geschossId);
  if (!treffer) throw new Error(`Geschoss „${p.geschossId}“ gibt es in dieser Projektmappe nicht.`);
  const gs = treffer.geschoss;
  const ort = `${treffer.gebaeude.name} · ${gs.name}`;

  // --- Seite 1: der Lageplan des Geschosses ([N-1] … [N-9]) ---------------
  const daten = lageplanDaten({
    mappe: p.mappe, geschossId: p.geschossId, elemente: p.elemente,
    hintergrund: p.hintergrund,
  });
  // Automatische Masse (Felix Bauroth 02.12.2026): die gesammelte Ausgabe soll Wand-, Fugen- und
  // Durchbruchmasse enthalten — eingeschaltet wie im vorbelegten Haekchen von Modul 9.
  // Ohne gemerkten Stand gelten die gemeinsamen Standards (`LP.standardOptionen`), keine eigenen.
  // Planlayout neu (T6, Felix Bauroth 12.12.2026): dieselbe Blattfolge, die Seiten aber aus
  // `sembla-planlayout.js` (Vorlagen von Viktor). Ohne Schalter bleibt alles beim Alten.
  const neu = p.planlayout === "neu";
  // K3 (Felix 14.12.2026): Logo im Plankopf — lokal hochgeladen, vom Aufrufer hereingereicht.
  // T93 (Felix 16.12.2026): die Hinweistexte des Projekts reisen im Kopf mit (`kopf.hinweise`).
  const kopfNeu = neu ? { ...MAPPE.kopfdaten(p.mappe), hinweise: MAPPE.hinweise(p.mappe),
    ...(p.logo ? { logo: p.logo } : {}) } : null;
  const gkNeu = gs.kuerzel || gs.name || "";
  if (neu) {
    const pp = PLANLAYOUT.positionsplanSeite(daten, { kopf: kopfNeu, geschoss_kuerzel: gkNeu,
      datum: p.datum, transparenz: darst && Number.isFinite(darst.transparenz) ? darst.transparenz : undefined });
    for (const t of pp.warnungen) luecken.push(`${ort}: ${t}`);
    seiten.push(pp);
  }
  const lp = neu ? null : lageplanBlattInhalt(daten, darst ? { ...darst, format } : { format });
  if (lp) seiten.push({
    art: "lageplan",
    titel: lp.titel,
    inhalt: lp.inhalt,
    format: lp.format,
    papier_mm: { ...BLATT_LP[lp.format].papier_mm },
    rand_mm: BLATT_LP[lp.format].rand_mm,
    blatt_mm: lp.blatt_mm,
  });

  // --- Danach je Wand ein vollstaendiges Wandblatt ([D-6]) ----------------
  const nachId = new Map();
  for (const e of (Array.isArray(p.elemente) ? p.elemente : [])) {
    if (e && e.id != null) nachId.set(String(e.id), e);
  }
  // #107: sortiert wird ausschliesslich die AUSGABEFOLGE dieser Schleife, nach dem
  // vollstaendigen Wandnamen, ohne Bedienelement. Seit 08.12.2026 (Felix) NATUERLICH wie im
  // Rest der Suite (vorher schlichte Zeichenkettenfolge): Ziffernfolgen zaehlen als Zahl,
  // „Wand_EG-99“ steht vor „Wand_EG-100“ (`MAPPE.natVergleich`, ICU-unabhaengig, dieselbe
  // Funktion wie die Wandauswahl der Navbar). Gearbeitet wird auf einer FLACHEN KOPIE —
  // `gs.waende` bleibt unberuehrt, und `lageplanDaten()` (oben) hat die unsortierte Mappe
  // bekommen, damit die Nummernblasen wertgleich bleiben (Modul 9 unberuehrt). Bei
  // Namensgleichheit sticht der urspruengliche Mappenindex.
  const wandFolge = gs.waende
    .map((w, i) => ({ w, i }))
    .sort((a, b) => natVergleich(a.w.name ?? "", b.w.name ?? "") || a.i - b.i)
    .map((e) => e.w);
  for (const w of wandFolge) {
    const el = nachId.get(String(w.id));
    if (!el || !el.wandelement) {
      luecken.push(`${ort} · „${w.name || w.id}“: kein Wandelement im Wandspeicher — `
        + "verwaister Eintrag ([L-4]); kein Wandmontageplan in der PDF.");
      continue;
    }
    // Kopfdaten nach [L-11] und Darstellungsoptionen nach [D-7] kommen aus
    // GENAU den Funktionen, die auch Modul 7 benutzt — hier wird nichts vorbelegt.
    const eingaben = p.leseEingaben(String(w.id)) || {};
    // KEINE Formatvorgabe von aussen: `eingaben.zeichnung` ist die in Modul 7
    // getroffene Darstellungswahl dieser Wand ([D-7]). Die Seite ist damit
    // buchstaeblich das Blatt, das Modul 7 druckt — auch wenn dadurch verschieden grosse
    // Seiten in einer Datei stehen ([D-2]: 1:20, das Blatt waechst; PDF bemasst jede Seite
    // fuer sich).
    let blatt;
    /** @type {any} */
    let abSeite = null;
    try {
      // Die Katalog-Standardlaengen ([D-4]) reisen als Laufzeitangabe mit — sie sind keine
      // Darstellungswahl der Wand und stehen deshalb nicht in `eingaben.zeichnung`.
      // [D-11] Lesende Sicht mit der Wandenden-Kennzeichnung (Geschoss dieses Blattes);
      // ohne Angabe dasselbe Wandelement — das Blatt bleibt dann zeichengleich.
      const weZ = mitAnschlussAusOrt(el.wandelement, { geschoss: gs, wand: w }, String(w.id),
        (id) => nachId.get(String(id)) || null);
      if (neu) {
        // Verzahnungspartner je Bereich (Rasterfeld → Name der anderen Wand) aus der
        // Geschossableitung — dieselbe Liste, die der Positionsplan zeigt.
        const vp = new Map();
        for (const v of (daten.verzahnungen || [])) {
          if (String(v.a) === String(w.id)) vp.set(v.raster.a, v.name_b);
          if (String(v.b) === String(w.id)) vp.set(v.raster.b, v.name_a);
        }
        // T81 Exportoption „Abdeckbleche“: „neben“ zeichnet den Block auf das Wandblatt, „seite“
        // haengt je Wand eine eigene Seite an (Blatt 1/2 und 2/2). Ohne Abdeckbleche (Spannblech
        // oben) bleibt das Wandblatt unveraendert.
        const abOpt = PLANLAYOUT.normAbdeckblechOption(p.abdeckbleche);
        const pAll = { name: w.name || String(w.id), nr: w.nr ?? null,
          geschoss_kuerzel: gkNeu, kopf: kopfNeu, datum: p.datum, einpassen: !!p.einpassen };
        abSeite = abOpt === "seite" ? PLANLAYOUT.abdeckblechSeite(weZ, { ...pAll, blatt: "2/2" }) : null;
        blatt = PLANLAYOUT.wandmontageplanSeite(weZ, { ...pAll, verzahnung_partner: vp,
          stangen_laengen_mm: Array.isArray(p.stangen_laengen_mm) ? p.stangen_laengen_mm : undefined,
          abdeckbleche: abOpt, ...(abSeite ? { blatt: "1/2" } : {}) });
        for (const t of blatt.warnungen) luecken.push(`${ort} · ${t}`);
      } else blatt = wandBlattInhalt(weZ, eingaben, {
        ...optionenAusEingaben(eingaben),
        ...(Array.isArray(p.stangen_laengen_mm) ? { stangen_laengen_mm: p.stangen_laengen_mm } : {}),
      });
    } catch (e) {
      luecken.push(`${ort} · „${w.name || w.id}“: der Wandmontageplan ist nicht ableitbar `
        + `(${e && e.message ? e.message : String(e)}); kein Wandmontageplan in der PDF.`);
      continue;
    }
    const wandInfo = { id: String(w.id), name: w.name || String(w.id), nr: w.nr ?? null,
      durchbruch: durchbrueche(el.wandelement).length > 0 };
    seiten.push({
      art: "wand",
      // Fuer die Dateinamen des Exports (08.12.2026): Name, Nummer, Durchbruch ja/nein.
      wand: wandInfo,
      titel: blatt.titel,
      inhalt: blatt.inhalt,
      format: blatt.format,
      papier_mm: blatt.papier_mm,
      rand_mm: blatt.rand_mm,
      blatt_mm: blatt.blatt_mm,
    });
    // T81: die eigene Abdeckblech-Seite folgt direkt ihrem Wandblatt (Sammelmappe und Wand-PDF).
    if (abSeite) seiten.push({ art: "abdeckblech", wand: wandInfo, titel: abSeite.titel,
      inhalt: abSeite.inhalt, format: abSeite.format, papier_mm: abSeite.papier_mm,
      rand_mm: abSeite.rand_mm, blatt_mm: abSeite.blatt_mm });
  }
  return { seiten, luecken };
}

/**
 * Die Blattfolge des GANZEN Projekts — eine PDF je Geschoss, in der Reihenfolge
 * der Projektmappe. Ein Geschoss ohne Wand bekommt trotzdem seine Datei: sein
 * Lageplan ist eine vollwertige Aussage ueber ein leeres Geschoss.
 *
 * Rein und synchron: das ist die Fassung, ueber die VOR dem Download geredet
 * wird ([P-9]) — erst danach wird das PDF geschrieben.
 *
 * @param {{mappe:any, elemente:any[], leseEingaben:(id:string)=>any,
 *   hintergruende?:Map<string,any>, format?:string, stangen_laengen_mm?:number[]}} p
 * @returns {{geschosse:Array<{id:string,name:string,datei:string,seiten:Array<object>}>,
 *   luecken:string[], zipName:string}}
 */
export function blaetterProjekt(p) {
  // T81: die Abdeckblech-Schrauben rechnen mit der Sollzahl DIESES Projekts (nicht der des
  // gerade aktiven) — fuer Wandblatt, Plan-Stueckliste und Abdeckblech-Seite.
  return mitAbdeckblechSoll(MAPPE.abdeckblechSoll(p.mappe), () => _blaetterProjekt(p));
}

function _blaetterProjekt(p) {
  const m = MAPPE.normMappe(p.mappe);
  const orte = MAPPE.alleGeschosse(m);
  const namen = pdfNamen(orte.map((o) => ({
    id: o.geschoss.id, gebaeude: o.gebaeude.name, geschoss: o.geschoss.name,
  })));
  /** @type {Array<{id:string,name:string,datei:string,seiten:Array<object>}>} */
  const geschosse = [];
  /** @type {string[]} */
  const luecken = [];
  orte.forEach((o, i) => {
    const ort = `${o.gebaeude.name} · ${o.geschoss.name}`;
    let erg;
    try {
      erg = blaetterFuerGeschoss({
        mappe: m, geschossId: o.geschoss.id, elemente: p.elemente,
        leseEingaben: p.leseEingaben, format: p.format, darstellung: p.darstellung,
        stangen_laengen_mm: p.stangen_laengen_mm, planlayout: p.planlayout, datum: p.datum,
        einpassen: p.einpassen, logo: p.logo, abdeckbleche: p.abdeckbleche,
        hintergrund: p.hintergruende ? p.hintergruende.get(o.geschoss.id) : undefined,
      });
    } catch (e) {
      // Ein nicht ableitbares Geschoss bekommt KEINE halbe PDF, sondern einen Satz.
      luecken.push(`${ort}: der Positionsplan ist nicht ableitbar `
        + `(${e && e.message ? e.message : String(e)}); keine PDF für dieses Geschoss.`);
      return;
    }
    for (const l of erg.luecken) luecken.push(l);
    geschosse.push({ id: o.geschoss.id, name: ort, datei: namen[i], seiten: erg.seiten,
      kuerzel: o.geschoss.kuerzel || "", gebaeude: o.gebaeude.name });
  });
  return { geschosse, luecken, zipName: zipName(m), projektKuerzel: MAPPE.projektKuerzel(m) };
}

// ------------------------------------------------- Dateien des Exports (08.12.2026)

/**
 * Datum des Exporttags als `JJMMTT` — ortsueblich (lokale Zeit), nicht UTC.
 * @param {Date} [d] @returns {string} z. B. „261208“
 */
export function exportDatum(d = new Date()) {
  const z = (n) => String(n).padStart(2, "0");
  return z(d.getFullYear() % 100) + z(d.getMonth() + 1) + z(d.getDate());
}

/** Die drei waehlbaren Dateiarten des Zeichnungsexports (Felix Bauroth 08.12.2026). */
export const EXPORT_ARTEN = Object.freeze(["sammel", "wand", "positionsplan"]);

/**
 * Die Dateien des Zeichnungsexports aus der Blattfolge (Felix Bauroth 08.12.2026,
 * Todoist „Zeichnungsexport in Modul 0: Auswahl zw. Einzel-PDFs oder Sammel-PDF“).
 * Drei kombinierbare Arten, alle FLACH in einem Ordner `JJMMTT-<Projektkuerzel>/`:
 *
 *   sammel         je Geschoss Positionsplan + alle Wandmontageplaene
 *                  → `JJMMTT-<Projektkuerzel>_<Geschosskuerzel>.pdf`
 *   wand           je Wand ein Wandmontageplan
 *                  → `JJMMTT-Wand_<Geschosskuerzel>-<NN>.pdf`, mit Durchbruch `…_DB.pdf`
 *   positionsplan  je Geschoss der Positionsplan → `JJMMTT-Positionsplan_<Geschosskuerzel>.pdf`
 *
 * Die Blaetter sind dieselben Objekte wie in `plan.geschosse` (nichts wird neu gerechnet).
 * Dateinamen sind von unzulaessigen Zeichen gesaeubert (`sicherStamm`); kollidieren zwei
 * Namen (z. B. gleiches Geschosskuerzel in zwei Gebaeuden), bekommen ALLE betroffenen die
 * Kennung angehaengt — wie `pdfNamen`.
 *
 * @param {{geschosse:Array<{id:string,name:string,kuerzel?:string,seiten:Array<any>}>,
 *   projektKuerzel?:string}} plan
 * @param {{sammel?:boolean, wand?:boolean, positionsplan?:boolean, datum?:string,
 *   projektKuerzel?:string}} wahl
 * @returns {{ordner:string, dateien:Array<{name:string, datei:string, pfad:string, art:string,
 *   seiten:Array<any>}>}}
 */
export function exportDateien(plan, wahl = {}) {
  const datum = wahl.datum || exportDatum();
  const pk = sicherStamm(wahl.projektKuerzel || plan.projektKuerzel || "Projekt");
  const ordner = `${datum}-${pk}`;
  /** @type {Array<{stamm:string, id:string, name:string, art:string, seiten:Array<any>}>} */
  const roh = [];
  for (const g of plan.geschosse || []) {
    const gk = sicherStamm(g.kuerzel || g.name);
    const lp = g.seiten.filter((x) => x.art === "lageplan");
    const waende = g.seiten.filter((x) => x.art === "wand");
    // T81: eigene Abdeckblech-Seite einer Wand reist in deren Wand-PDF mit.
    const abSeiten = g.seiten.filter((x) => x.art === "abdeckblech");
    if (wahl.sammel) {
      roh.push({ stamm: `${datum}-${pk}_${gk}`, id: g.id, name: g.name, art: "sammel", seiten: g.seiten });
    }
    if (wahl.positionsplan && lp.length) {
      roh.push({ stamm: `${datum}-Positionsplan_${gk}`, id: g.id, name: `${g.name} · Positionsplan`,
        art: "positionsplan", seiten: lp });
    }
    if (wahl.wand) {
      for (const sw of waende) {
        const w = sw.wand || {};
        const stamm = `${datum}-${sicherStamm(w.name || w.id)}${w.durchbruch ? "_DB" : ""}`;
        roh.push({ stamm, id: String(w.id || ""), name: `${g.name} · ${w.name || w.id}`,
          art: "wand", seiten: [sw, ...abSeiten.filter((x) => x.wand && String(x.wand.id) === String(w.id))] });
      }
    }
  }
  const zaehler = new Map();
  for (const r of roh) zaehler.set(r.stamm, (zaehler.get(r.stamm) || 0) + 1);
  const dateien = roh.map((r) => {
    const datei = (zaehler.get(r.stamm) > 1 ? `${r.stamm}__${sicherStamm(r.id)}` : r.stamm) + ".pdf";
    return { name: r.name, datei, pfad: `${ordner}/${datei}`, art: r.art, seiten: r.seiten };
  });
  return { ordner, dateien };
}

// ------------------------------------------------------------- Vektor-PDF

/** Seiteninhalte je Blatt — `pdfHinweise()` und `pdfDateien()` uebersetzen jedes Blatt nur einmal. */
const _INHALT = new WeakMap();

/**
 * Ein Blatt als PDF-Seiteninhalt — rein und synchron: GENAU die Zeichenkette aus
 * `blattSvg()`, uebersetzt in PDF-Pfade, Text und Bildplatzierungen (Einheit Papier-mm).
 * Die Bilddaten selbst bereitet erst `pdfDateien()` auf (asynchron).
 *
 * @param {{titel?:string, inhalt:string, blatt_mm:{w:number,h:number},
 *   papier_mm:{w:number,h:number}, rand_mm:number}} seite
 * @returns {ReturnType<typeof VEKTOR.svgInhalt>}
 */
export function blattPdfInhalt(seite) {
  let v = _INHALT.get(seite);
  if (!v) {
    // Das Blatt sitzt am Papierrand und ist exakt blattInnen() gross — eine reine
    // Platzierung, keine Skalierung des Zeichnungsinhalts ([D-2]/[N-8]).
    v = VEKTOR.svgInhalt(blattSvg(seite), {
      x_mm: seite.rand_mm, y_mm: seite.rand_mm,
      breite_mm: seite.blatt_mm.w, hoehe_mm: seite.blatt_mm.h,
      papier_hoehe_mm: seite.papier_mm.h,
    });
    _INHALT.set(seite, v);
  }
  return v;
}

/**
 * Was das PDF NICHT genau so zeigen kann wie das Blatt — als Saetze fuer die Rueckfrage VOR
 * dem Download ([P-9]). Bisher genau ein Fall: Zeichen, die keine der Standardschriften
 * traegt (sie stehen im PDF ohne ihren Akzent bzw. als „?“). Ein Blatt, das sich gar nicht uebersetzen laesst,
 * meldet erst `pdfDateien()` — mit Abbruch des ganzen Laufs.
 * @param {{geschosse:Array<{name:string, seiten:Array<any>}>}} plan @returns {string[]}
 */
export function pdfHinweise(plan) {
  /** @type {string[]} */
  const hinweise = [];
  for (const g of (plan && plan.geschosse) || []) {
    for (const s of g.seiten) {
      let v;
      try { v = blattPdfInhalt(s); } catch { continue; }
      if (v.nicht_darstellbar.length) {
        hinweise.push(`„${g.name}“, Blatt „${s.titel}“: die PDF-Schrift (Helvetica) kennt `
          + `${v.nicht_darstellbar.length === 1 ? "das Zeichen" : "die Zeichen"} `
          + `${v.nicht_darstellbar.map((z) => `„${z}“`).join(", ")} nicht — im PDF steht dafür der `
          + `Buchstabe ohne Akzent bzw. „?“.`);
      }
    }
  }
  return hinweise;
}

/**
 * Die Blattfolge als Vektor-PDF schreiben — je Geschoss eine Datei.
 *
 * Je Blatt: `blattPdfInhalt()` (rein), Bilder aufbereiten (`VEKTOR.bildObjekt`: durchreichen,
 * verlustfrei umkodieren oder — nur ueber `BILD_DPI_MAX` — herunterrechnen), Inhaltsstrom
 * packen (Flate). `dekodiere` ist die Dekodierhilfe des Browsers (`VEKTOR.bildPunkte`); ohne
 * Angabe wird sie benutzt, wenn die Laufzeit sie hergibt. JPEG und PNG in Originalaufloesung
 * brauchen sie nicht — deshalb entsteht auch in Node eine echte, vollstaendige PDF.
 *
 * Scheitert eine einzelne Seite, wird der GANZE Lauf mit Nennung abgebrochen:
 * eine PDF, der eine Wand fehlt, sieht vollstaendig aus und ist es nicht.
 *
 * Jede Datei traegt neben `name`/`data` die Blattstatistik (`seiten`): Bytes des
 * Seiteninhalts, Zahl der Pfade/Texte/Bilder, Strichbreiten, Weg jedes Bildes.
 *
 * @param {{geschosse?:Array<{name:string,datei:string,seiten:Array<any>}>,
 *   dateien?:Array<{name:string,datei:string,seiten:Array<any>}>}} plan
 * @param {{dekodiere?:null|((bytes:Uint8Array, mime:string, ziel:any)=>Promise<any>),
 *   melde?:(seite:any, nr:number, gesamt:number)=>void}} [p]
 *   `melde` wird VOR jedem Blatt gerufen (Fortschrittsanzeige)
 * @returns {Promise<Array<{name:string, data:Uint8Array, seiten:Array<object>}>>}
 */
export async function pdfDateien(plan, p = {}) {
  const dekodiere = p.dekodiere !== undefined ? p.dekodiere
    : (typeof createImageBitmap === "function" ? VEKTOR.bildPunkte : null);
  // Seit 08.12.2026 auch die Dateiliste aus `exportDateien()` (`{dateien}`); sonst wie
  // bisher eine Datei je Geschoss (`{geschosse}`).
  const liste = Array.isArray(plan.dateien) ? plan.dateien : plan.geschosse;
  /** @type {Map<any, any>} */
  const bildCache = new Map();
  const gesamt = liste.reduce((n, g) => n + g.seiten.length, 0);
  let nr = 0;
  /** @type {Array<{name:string, data:Uint8Array, seiten:Array<object>}>} */
  const dateien = [];
  for (const g of liste) {
    const seiten = [], berichte = [];
    for (const s of g.seiten) {
      nr++;
      try {
        if (typeof p.melde === "function") p.melde(s, nr, gesamt);
        const v = blattPdfInhalt(s);
        const bilder = [];
        for (const b of v.bilder) {
          // Dasselbe Blatt kann in mehreren Dateien stehen (Sammelmappe UND Einzel-PDF,
          // 08.12.2026): sein Bild wird nur einmal aufbereitet.
          if (!bildCache.has(b)) bildCache.set(b, await VEKTOR.bildObjekt(b, { dekodiere }));
          bilder.push({ name: b.name, objekt: bildCache.get(b), quelle: b });
        }
        const roh = VEKTOR.inhaltBytes(v.inhalt);
        const gepackt = await VEKTOR.flate(roh);
        seiten.push({ titel: s.titel, papier_mm: s.papier_mm, inhalt: gepackt || roh, gepackt: !!gepackt,
          schriften: v.schriften, deckungen: v.deckungen, bilder });
        berichte.push({ titel: s.titel, art: s.art, inhalt_bytes: roh.length,
          inhalt_gepackt_bytes: (gepackt || roh).length, ...v.statistik,
          bild_bytes: bilder.reduce((n, b) => n + b.objekt.strom.length + (b.objekt.maske ? b.objekt.maske.strom.length : 0), 0),
          bild_wege: bilder.map((b) => ({ weg: b.objekt.weg, breite: b.objekt.breite, hoehe: b.objekt.hoehe,
            dpi_quelle: Math.round(b.quelle.dpi) })),
          nicht_darstellbar: v.nicht_darstellbar });
      } catch (e) {
        throw new Error(`„${g.name}“, Blatt „${s.titel}“ konnte nicht dargestellt werden `
          + `(${e && e.message ? e.message : String(e)}). Es wurde nichts heruntergeladen.`);
      }
    }
    dateien.push({ name: g.datei, data: VEKTOR.pdfBytes(seiten), seiten: berichte });
  }
  return dateien;
}
