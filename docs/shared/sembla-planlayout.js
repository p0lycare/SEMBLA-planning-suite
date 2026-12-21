// @ts-check
/**
 * SEMBLA Planlayout (neu) — Wandmontageplan und Positionsplan nach Viktors Vorlagen
 * (T6, Felix Bauroth 12.12.2026).
 *
 * NEBEN DEM ALTEN EXPORT. `sembla-zeichnungspdf.js` bleibt Standard und Rueckfall; dieser
 * Baustein liefert fuer dieselbe Blattfolge (`blaetterFuerGeschoss`, Schalter
 * `planlayout: "neu"`) Seiten in GENAU der Form, die `pdfDateien()` schon kennt
 * (`{art, titel, inhalt, papier_mm, rand_mm, blatt_mm}`) — PDF-Schreiber, Dateinamen und
 * Exportdialog bleiben dieselben.
 *
 * NICHTS NEU GERECHNET. Gezeichnet wird ausschliesslich aus den bestehenden Ableitungen:
 * Steine (`w.courses`, `wandLagenKanten`), Kontur (`topLagen`), Spannachsen und Stangenstuecke
 * (`w.tension_columns`, `stangenStuecke`, `stangenFarbFolge`/`stueckFarbe`), Zwischenspannpunkte
 * (`wirksameZwischenpunkte`), Deckenanschluss (`w.deckenanschlusspunkte`), Ausgleichspunkte,
 * Bodenblech (`bodenblechTeile`, `bodenblechKette`), Verzahnung (`w.interlocks`), Wandenden
 * (`w.anschluss_enden`), Mengen (`bomZeilen`) und im Positionsplan `lageplanDaten()`. Neu ist
 * nur die DARSTELLUNG — und die kommt aus der einen Stiltabelle `sembla-planstil.js`.
 *
 * Masstab Wandmontageplan fest 1:20, Blatthoehe 297 mm, die Breite waechst mit der Wand
 * (Zeichenfeld breiter; Stueckliste rechts, Legende/Hinweise/Schriftfeld unten bleiben gleich
 * gross). Ist eine Wand hoeher, als das A3-Zeichenfeld bei 1:20 traegt, waechst ausnahmsweise
 * auch die Hoehe — abgeschnitten wird nie. Positionsplan: A3 quer.
 *
 * REIN UND LESEND, ohne DOM. ES-Modul.
 */

import { PLANSTIL, SYMBOL, pt } from "./sembla-planstil.js";
import { textBreite } from "./sembla-pdfvektor.js";
import { wandLagenKanten, wirksameZwischenpunkte } from "./sembla-core.js";
import { normBrandklasse, normAbdichtung } from "./storage.js";
import { WANDNAME_PRAEFIX } from "./sembla-projektmappe.js";
import {
  stangenStuecke, stangenFarbFolge, stueckFarbe, topLagen, bodenblechTeile, lagenOberkanteMm,
  angedeuteteAchsen, angedeuteteAchseSvg,
} from "./sembla-montage.js";
import { bomZeilen, bodenblechKette } from "./sembla-zeichnung.js";
import { semblaBomItems, semblaBomMenge, seitenanschlussWinkel, STANGEN_TYP_LABEL, stangenBezeichnung, kimmsteinBezeichnung,
  kimmsteinZuschnittBezeichnung, abdeckblechBelegung, abdeckblechNummer, abdeckblechSteinreihe,
  abdeckblechHinweisText } from "./sembla-bom.js";
import { standardOptionen as lpStandard } from "./sembla-lageplan.js";
import { verzahnteEnden, ANSCHLUSSFUGE } from "./sembla-automass.js";

// ------------------------------------------------------------------ Grundlagen

const ST = PLANSTIL;
const F = ST.farbe, B = ST.blatt, A = ST.ansicht, SY = ST.symbol, BT = ST.bauteil;
const FS = (p) => pt(p);                       // Schriftgroesse pt → Papier-mm
const LW = (p) => pt(p);                       // Linienstaerke pt → Papier-mm

const _n = (v) => (Math.round((Number.isFinite(v) ? v : 0) * 1000) / 1000).toString();
const _esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g,
  (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const _tb = (t, fsMm, fett = false) => textBreite(String(t == null ? "" : t), fsMm, !!fett);
/** Ganze Millimeter ohne Tausenderpunkt (wie die Vorlage: „5250“). */
const _mm = (v) => String(Math.round(v * 10) / 10).replace(".", ",");

/**
 * @param {number} x @param {number} y @param {any} t
 * @param {{fs?:number, fett?:boolean, farbe?:string, anker?:"start"|"middle"|"end", dreh?:number}} [o]
 */
function _text(x, y, t, o = {}) {
  const fs = o.fs != null ? o.fs : FS(ST.schrift.grund);
  const attr = `font-size="${_n(fs)}" fill="${o.farbe || F.text}"`
    + (o.fett ? ` font-weight="700"` : "")
    + (o.anker && o.anker !== "start" ? ` text-anchor="${o.anker}"` : "");
  if (o.dreh) {
    return `<g transform="translate(${_n(x)} ${_n(y)}) rotate(${_n(o.dreh)})">`
      + `<text x="0" y="0" ${attr}>${_esc(t)}</text></g>`;
  }
  return `<text x="${_n(x)}" y="${_n(y)}" ${attr}>${_esc(t)}</text>`;
}

/** @param {number} x @param {number} y @param {number} w @param {number} h @param {any} [o] */
function _rect(x, y, w, h, o = {}) {
  return `<rect x="${_n(x)}" y="${_n(y)}" width="${_n(w)}" height="${_n(h)}"`
    + (o.rx ? ` rx="${_n(o.rx)}"` : "")
    + ` fill="${o.fill || "none"}"`
    + (o.stroke ? ` stroke="${o.stroke}" stroke-width="${_n(o.sw != null ? o.sw : LW(ST.linie.fein))}"` : "")
    + "/>";
}

function _linie(x1, y1, x2, y2, farbe, sw, dash) {
  return `<line x1="${_n(x1)}" y1="${_n(y1)}" x2="${_n(x2)}" y2="${_n(y2)}" stroke="${farbe}" `
    + `stroke-width="${_n(sw)}"${dash ? ` stroke-dasharray="${dash}"` : ""}/>`;
}

/** Diagonalschraffur eines Rechtecks, exakt gekappt (kein Muster, kein Clip). */
function _schraffur(x, y, w, h, farbe, abstand, sw, richtung = 1) {
  if (!(w > 0) || !(h > 0)) return "";
  let s = "";
  if (richtung > 0) {
    // Linien „/“: x + y = c
    for (let c = x + y + abstand; c < x + w + y + h; c += abstand) {
      const xa = Math.max(x, c - (y + h)), xb = Math.min(x + w, c - y);
      if (xb > xa) s += _linie(xa, c - xa, xb, c - xb, farbe, sw);
    }
  } else {
    for (let c = x - (y + h) + abstand; c < x + w - y; c += abstand) {
      const xa = Math.max(x, c + y), xb = Math.min(x + w, c + y + h);
      if (xb > xa) s += _linie(xa, xa - c, xb, xb - c, farbe, sw);
    }
  }
  return s;
}

/** Zeilenumbruch nach Helvetica-Breiten; harte Umbrueche (\n) bleiben. */
function _umbruch(text, breite, fs, fett = false) {
  const out = [];
  for (const absatz of String(text == null ? "" : text).split(/\n/)) {
    let zeile = "";
    for (const wort of absatz.split(/\s+/).filter(Boolean)) {
      const probe = zeile ? zeile + " " + wort : wort;
      if (zeile && _tb(probe, fs, fett) > breite) { out.push(zeile); zeile = wort; } else zeile = probe;
    }
    out.push(zeile);
  }
  return out;
}

const _rahmen = (x, y, w, h, sw = LW(ST.linie.rahmen)) =>
  _rect(x, y, w, h, { stroke: F.rahmen, sw, rx: B.ecke_r });

// ------------------------------------------------------------------ Kopfdaten

/** Die Planverfasser-Zeilen, wenn das Projekt keine eigenen fuehrt (Polycare). */
export const PLANVERFASSER_STANDARD = "Polycare Research Technology GmbH\nGlasmacherstrasse 11\n"
  + "98528 Suhl OT Gehlberg Germany";

/** Fester Hinweis am Fuss der Stueckliste (Vorlage). */
export const STUECKLISTE_FUSS = [
  { t: "Nur von Polycare gelieferte Bauteile verwenden!", fett: true },
  { t: "Falls Bauteile fehlen oder beschädigt sind:" },
  { t: "036845 40877 Mo.–Fr. 7–16 Uhr" },
  { t: "" },
  { t: "Technischer Support:" },
  { t: "support@polycare.de" },
];

/**
 * Vorlagen der Hinweise-Kaesten (T93, Felix 16.12.2026) als einfaches Markdown: jede Zeile ein
 * Absatz, `**Text**` fett (auch nur ein Teil der Zeile), eine Leerzeile = Absatzabstand. Das
 * Projekt kann sie ueberschreiben (`mappe.projekt.hinweise`); ohne eigenen Text gilt die Vorlage
 * — so wirken spaetere Vorlagenaenderungen auf bestehende Projekte weiter. Die Vorlagen sind so
 * gewaehlt, dass die Blaetter genau wie vorher aussehen.
 */
export const HINWEISE_VORLAGE = Object.freeze({
  wand: "Wandmontage darf nur durch vorher geschultes Personal erfolgen.\n\n"
    + "Kontrolle der Ausführungsart der Wand durch Auftraggeber.\n\n"
    + "Detail zu den einzelnen Bauteilen ist den Systemzeichnungen zu entnehmen.\n\n"
    + "Maße sind am Bau zu prüfen.",
  positionsplan: "Nicht maßstabsgerechter Positionsplan der Wände.\n"
    + "**Nicht für Einmaß verwenden!**\n\n"
    + "Technischer Support:\nsupport@polycare.de",
});

/** Die beiden Hinweise-Kaesten (Schluessel in `HINWEISE_VORLAGE` und `mappe.projekt.hinweise`). */
export const HINWEISE_ARTEN = Object.freeze(["wand", "positionsplan"]);

/** Nenn-Vorspannung der Wand in kN oder null. @param {any} w */
function _vorspannungKN(w) {
  // T102: die feste Planungsangabe `nennvorspannung_kN` hat Vorrang; fehlt sie, gilt die Auslegungskraft.
  if (w && w.nennvorspannung_kN != null && Number.isFinite(+w.nennvorspannung_kN) && +w.nennvorspannung_kN > 0) {
    return +w.nennvorspannung_kN;
  }
  return w && w.prestress && w.prestress.force_kN != null && Number.isFinite(+w.prestress.force_kN)
    ? +w.prestress.force_kN : null;
}

/** Die automatisch angehaengte Vorspannungszeile der Wand (oder null ohne Wert). @param {any} w */
export function vorspannungZeile(w) {
  const kn = _vorspannungKN(w);
  return kn == null ? null : `Nenn-Vorspannung ${_mm(kn)} kN.`;
}

/**
 * Wirksamer Hinweistext (Markdown) eines Kastens: eigener Text des Projekts, sonst die Vorlage.
 * Beim Wandmontageplan haengt — wenn nicht abgeschaltet — die wandabhaengige Vorspannungszeile
 * als eigener Absatz an.
 * @param {"wand"|"positionsplan"} art @param {any} [hinweise] `mappe.projekt.hinweise`
 * @param {any} [w] Wandelement (nur `wand`)
 */
export function hinweiseText(art, hinweise, w) {
  const h = (hinweise && typeof hinweise === "object") ? hinweise : {};
  let t = typeof h[art] === "string" ? h[art] : HINWEISE_VORLAGE[art];
  if (art === "wand" && h.vorspannung !== false) {
    const z = vorspannungZeile(w);
    if (z) {
      t = t.replace(/\s+$/, "");
      t = t ? `${t}\n\n${z}` : z;
    }
  }
  return t;
}

/**
 * Einfaches Markdown der Hinweise zerlegen: je Zeile `{leer:true}` (Absatzabstand) oder
 * `{teile:[{t, fett}]}`. `**` schaltet fett um; ein ungepaartes `**` bleibt als Text stehen.
 * @param {string} md @returns {Array<{leer?:boolean, teile?:Array<{t:string, fett:boolean}>}>}
 */
export function hinweiseZeilen(md) {
  return String(md == null ? "" : md).replace(/\r\n?/g, "\n").split("\n").map((zeile) => {
    if (!zeile.trim()) return { leer: true };
    const stuecke = zeile.split("**");
    if (stuecke.length % 2 === 0) {           // ungerade Zahl von ** — das letzte ist Text
      const rest = stuecke.splice(stuecke.length - 2, 2).join("**");
      stuecke.push(rest);
    }
    const teile = [];
    stuecke.forEach((t, i) => { if (t) teile.push({ t, fett: i % 2 === 1 }); });
    return { teile };
  });
}

/** @deprecated Altes Format der Wandhinweise (Liste), nur noch fuer Leser ausserhalb. */
export function hinweiseWand(w) {
  return hinweiseText("wand", null, w).split(/\n\n/).map((x) => x.replace(/\*\*/g, ""));
}

/** Ueberschriften der Kaesten unten (Korrekturrunde 2, Felix 13.12.2026). */
export const KASTEN_TITEL = Object.freeze({ legende: "Zeichenerklärung", hinweise: "Hinweise" });

/** Datum TT.MM.JJJJ (lokal). @param {Date} [d] */
export function planDatum(d = new Date()) {
  const z = (n) => String(n).padStart(2, "0");
  return `${z(d.getDate())}.${z(d.getMonth() + 1)}.${d.getFullYear()}`;
}

/**
 * Automatische Plan-Nr. (bestaetigt Felix 13.12.2026): die Wandnummer ohne „Wand“ — aus dem
 * Wandnamen `Wand_<Kuerzel>-<NN>` → `<Kuerzel>-<NN>` (z. B. „EG-01“); ohne solchen Namen
 * `<Geschosskuerzel>-<NN>`. Positionsplan `<Geschosskuerzel>-00`.
 * @param {{projekt_nr?:string}} kopf @param {string} gk @param {number|null} nr
 * @param {string} [name] Wandname
 */
export function planNummer(kopf, gk, nr, name) {
  if (nr != null && typeof name === "string" && name.startsWith(WANDNAME_PRAEFIX)
    && name.length > WANDNAME_PRAEFIX.length) return name.slice(WANDNAME_PRAEFIX.length);
  const nn = nr == null ? "00" : String(nr).padStart(2, "0");
  return `${gk || "X"}-${nn}`;
}

/**
 * Bezeichnungen der Wandart (Kopfzeile und Schriftfeld) — EINE Stelle. Korrekturrunde 2 (Felix
 * 13.12.2026): kein Feld „Schallschutzanforderung“ mehr; stattdessen steht immer die
 * Stossfugenabdichtung. Seit 21.12.2026 (Felix Bauroth) mit den einheitlichen Namen
 * „Einschiebling 8 mm“ / „Vlies-Einschiebling“ (wie Stueckliste und Modul 1).
 */
export const WANDART_TEXT = Object.freeze({
  f30: "F30",
  abdichtung: "Stoßfugenabdichtung: {wert}",
  trenner: "; ",
});

/**
 * Stossfugenabdichtung im Plan je Wert (storage.js `ABDICHTUNGEN`). Der Altwert `abgedichtet`
 * erscheint nicht mehr eigens: `normAbdichtung` liest ihn als `einschiebling_8` (21.12.2026).
 */
export const STOSSFUGE_TEXT = Object.freeze({
  nicht_abgedichtet: "keine",
  einschiebling_8: "Einschiebling 8 mm",
  vlies: "Vlies-Einschiebling",
});

/**
 * Wandart als Text, z. B. „F30; Stoßfugenabdichtung: Einschiebling 8 mm“ oder „Stoßfugenabdichtung: keine“.
 * F30 nur, wenn die Wand es traegt; die Stossfugenabdichtung steht immer (Korrekturrunde 2).
 * @param {any} w
 */
export function wandart(w) {
  const T = WANDART_TEXT, t = [];
  if (normBrandklasse(w && w.brandklasse) === "F30") t.push(T.f30);
  const a = normAbdichtung(w && w.abdichtung);
  t.push(T.abdichtung.replace("{wert}", STOSSFUGE_TEXT[a] || STOSSFUGE_TEXT.nicht_abgedichtet));
  return t.join(T.trenner);
}

// ------------------------------------------------------------------ Schriftfeld

/**
 * Schriftfeld nach Vorlage (179 × 50,1 mm). `f` traegt die Werte; leere Felder bleiben leer.
 * @param {number} x @param {number} y
 * @param {{bauvorhaben?:string, bauherr?:string, planverfasser?:string, plantitel?:string,
 *   wandart?:string|null, planinhalt?:string, plan_nr?:string, index?:string, blatt?:string,
 *   blattformat?:string, projekt_nr?:string, masstab?:string, datum?:string, gez?:string,
 *   freigabe?:string}} f
 */
function _schriftfeld(x, y, f) {
  const W = B.schriftfeld_b, Z = B.sf_zeilen;
  const y1 = y + Z[0], y2 = y1 + Z[1], y3 = y2 + Z[2], y4 = y3 + Z[3];
  const fs = FS(ST.schrift.grund), zl = fs * ST.schrift.zeile_faktor;
  let s = _rahmen(x, y, W, y4 - y);
  const hl = (yy) => _linie(x, yy, x + W, yy, F.rahmen, LW(ST.linie.rahmen));
  const vl = (xx, ya, yb) => _linie(x + xx, ya, x + xx, yb, F.rahmen, LW(ST.linie.rahmen));
  s += hl(y1) + hl(y2) + hl(y3);
  for (const c of B.sf_z1.slice(1)) s += vl(c, y, y1);
  if (f.wandart !== null) for (const c of B.sf_z2.slice(1)) s += vl(c, y1, y2);
  for (const c of B.sf_z34.slice(1)) s += vl(c, y2, y4);
  // Passt ein einzeiliger Wert (oder die Feldbezeichnung) nicht in die Spalte, wird die
  // Schrift bis auf die kleine Schriftgroesse verkleinert — umgebrochen wird dort nicht.
  const passend = (t, breite, f0, fett) => {
    const b = _tb(t, f0, fett);
    return b > breite ? Math.max(FS(ST.schrift.klein), f0 * breite / b) : f0;
  };
  const feld = (cx, cy, breite, k, v, o = {}) => {
    let t = _text(x + cx + 1.3, cy + fs * 0.95, k, { fs: passend(k, breite - 2.0, fs, false) });
    let vfs = o.fs || fs;
    if ((o.max || 4) === 1) vfs = passend(String(v || ""), breite - 2.6, vfs, !!o.fett);
    const zeilen = _umbruch(v || "", breite - 2.6, vfs, !!o.fett).slice(0, o.max || 4);
    zeilen.forEach((z, i) => { t += _text(x + cx + 1.3, cy + fs * 0.95 + 1.2 + vfs * 0.95 + i * zl, z, { fs: vfs, fett: o.fett }); });
    return t;
  };
  const c1 = B.sf_z1, c34 = B.sf_z34;
  s += feld(c1[0], y, c1[1] - c1[0], "Bauvorhaben:", f.bauvorhaben);
  s += feld(c1[1], y, c1[2] - c1[1], "Bauherr:", f.bauherr);
  // Planverfasser: links das Logo (K3, Felix 14.12.2026 — wie in Viktors Vorlage), lokal
  // hochgeladen (`store.planLogo`, nie im Repo). Ohne Logo bleibt der Platz leer.
  {
    const lx = c1[2], logo_b = B.logo_b;
    s += _text(x + lx + 1.3, y + fs * 0.95, "Planverfasser:");
    if (f.logo && /^data:image\/(png|jpeg);base64,/.test(f.logo)) {
      const lx0 = x + lx + 1.3, ly0 = y + fs * 0.95 + 1.6, lw = logo_b - 3.3, lh = Z[0] - (fs * 0.95 + 1.6) - 1.6;
      s += `<image class="pl-logo" x="${_n(lx0)}" y="${_n(ly0)}" width="${_n(lw)}" height="${_n(lh)}" `
        + `preserveAspectRatio="xMidYMid meet" href="${f.logo}"/>`;
    }
    _umbruch(f.planverfasser || PLANVERFASSER_STANDARD, W - lx - logo_b - 2, fs).slice(0, 4)
      .forEach((z, i) => { s += _text(x + lx + logo_b, y + fs * 0.95 + 1.6 + fs * 0.95 + i * zl, z); });
  }
  s += feld(0, y1, f.wandart === null ? W : B.sf_z2[1], "Plantitel:", f.plantitel,
    { fs: FS(ST.schrift.plantitel), fett: true, max: 1 });
  if (f.wandart !== null) s += feld(B.sf_z2[1], y1, W - B.sf_z2[1], "Wandart:", f.wandart, { max: 1 });
  const r3 = [["Planinhalt:", f.planinhalt], ["Plan-Nr.:", f.plan_nr], ["Index:", f.index],
    ["Blatt:", f.blatt], ["Blattformat:", f.blattformat]];
  const r4 = [["Projekt-Nr.:", f.projekt_nr], ["Maßstab:", f.masstab], ["Datum:", f.datum],
    ["Gezeichnet:", f.gez], ["Freigabe:", f.freigabe]];
  for (let i = 0; i < 5; i++) {
    const a = c34[i], b = i < 4 ? c34[i + 1] : W;
    s += feld(a, y2, b - a, r3[i][0], r3[i][1], { max: 1 });
    s += feld(a, y3, b - a, r4[i][0], r4[i][1], { max: 1 });
  }
  return s;
}

/** Versalhoehe der Helvetica (Anteil der Schriftgroesse) — fuer gleiche Innenabstaende. */
const VERSAL = 0.72;

/**
 * Grundlinie der ersten Zeile eines Kastens: Abstand Text ↔ Rahmen oben = links
 * (`kasten_innen`, Korrekturrunde 2, Felix 13.12.2026).
 */
const _kastenErsteZeile = (y) => y + B.kasten_innen + FS(ST.schrift.grund) * VERSAL;

/** Ueberschrift eines Kastens (fett, oben links); liefert SVG und die naechste Grundlinie. */
function _kastenTitel(x, y, titel) {
  const yy = _kastenErsteZeile(y), zl = FS(ST.schrift.grund) * ST.schrift.zeile_faktor;
  return { svg: _text(x + B.kasten_innen, yy, titel, { fett: true }), weiter: yy + zl + B.kasten_titel_luft };
}

/**
 * Hinweis-Markdown in Zeilen umbrechen (Woerter mit Fett-Kennung, Helvetica-Breiten). Eine
 * Zeile ist eine Liste von Laeufen gleicher Schnittart; Leerzeilen werden `{leer:true}`.
 * @param {string} md @param {number} breite @param {number} fs
 */
function _hinweisUmbruch(md, breite, fs) {
  const out = [];
  // Laeufe einer Zeile aus Woertern; ein Wort besteht aus Teilen (Fett-Grenze mitten im Wort).
  const laeufeAus = (woerter) => {
    const l = [];
    woerter.forEach((wd, i) => wd.forEach((tl, j) => {
      const t = (i && !j ? " " : "") + tl.t;
      const letzt = l[l.length - 1];
      if (letzt && letzt.fett === tl.fett) letzt.t += t; else l.push({ t, fett: tl.fett });
    }));
    return l;
  };
  const breiteAus = (woerter) => laeufeAus(woerter).reduce((b, l) => b + _tb(l.t, fs, l.fett), 0);
  for (const z of hinweiseZeilen(md)) {
    if (z.leer) { out.push({ leer: true }); continue; }
    /** @type {Array<Array<{t:string, fett:boolean}>>} */
    const woerter = [];
    let klebt = false;
    for (const teil of z.teile) {
      for (const st of teil.t.split(/(\s+)/)) {
        if (!st) continue;
        if (/^\s+$/.test(st)) { klebt = false; continue; }
        if (klebt && woerter.length) woerter[woerter.length - 1].push({ t: st, fett: teil.fett });
        else woerter.push([{ t: st, fett: teil.fett }]);
        klebt = true;
      }
    }
    // Zeilen fuellen wie `_umbruch`: passt das naechste Wort nicht mehr, beginnt eine neue Zeile.
    let zeile = [];
    for (const wd of woerter) {
      const probe = zeile.concat([wd]);
      if (zeile.length && breiteAus(probe) > breite) { out.push({ laeufe: laeufeAus(zeile) }); zeile = [wd]; }
      else zeile = probe;
    }
    out.push({ laeufe: laeufeAus(zeile) });
  }
  return out;
}

/**
 * Textkasten (Hinweise) mit Ueberschrift und Markdown-Text (T93, `hinweiseZeilen`): jede Zeile
 * ein Absatz ohne Zwischenraum, eine Leerzeile gibt Absatzabstand. Passt der Text nicht, wird
 * abgeschnitten (`abgeschnitten: true`), der Kasten bleibt gleich gross.
 * @returns {{svg:string, abgeschnitten:boolean}}
 */
function _hinweiskasten(x, y, w, h, md, titel) {
  const fs = FS(ST.schrift.grund), zl = fs * ST.schrift.zeile_faktor, pad = B.kasten_innen;
  let s = _rahmen(x, y, w, h), yy = _kastenErsteZeile(y), abgeschnitten = false;
  if (titel) { const k = _kastenTitel(x, y, titel); s += k.svg; yy = k.weiter; }
  for (const z of _hinweisUmbruch(md, w - 2 * pad, fs)) {
    if (z.leer) { yy += zl * 0.75; continue; }
    if (yy > y + h - 1.5) { abgeschnitten = true; break; }
    if (z.laeufe.length <= 1) {
      const l = z.laeufe[0] || { t: "", fett: false };
      s += _text(x + pad, yy, l.t, { fett: l.fett });
    } else {
      // gemischte Zeile: je Lauf ein eigenes <text> (der PDF-Wandler kennt kein <tspan>)
      // Leerzeichen am Laufrand verschluckt SVG — sie ruecken nur die Lage weiter.
      let xx = x + pad;
      for (const l of z.laeufe) {
        const vorn = l.t.length - l.t.trimStart().length, kern = l.t.trim();
        xx += _tb(" ".repeat(vorn), fs, l.fett);
        if (kern) s += _text(xx, yy, kern, { fett: l.fett });
        xx += _tb(l.t.trimStart(), fs, l.fett);
      }
    }
    yy += zl;
  }
  return { svg: s, abgeschnitten };
}

/** Innenmasse der beiden Hinweise-Kaesten (Breite × Hoehe in Papier-mm). */
function _hinweisKastenMasse(art) {
  return art === "positionsplan" ? { b: PP.hb, h: PP.uh } : { b: B.hinweise_b, h: B.unten_h };
}

/**
 * Passt der Hinweistext in seinen Kasten? Fuer die Warnung im Panel (T93).
 * @param {"wand"|"positionsplan"} art @param {any} [hinweise] @param {any} [w]
 * @returns {boolean} true = wird abgeschnitten
 */
export function hinweiseAbgeschnitten(art, hinweise, w) {
  const m = _hinweisKastenMasse(art);
  return _hinweiskasten(0, 0, m.b, m.h, hinweiseText(art, hinweise, w), KASTEN_TITEL.hinweise).abgeschnitten;
}

// ------------------------------------------------------------------ Stueckliste

/**
 * Wortlaut der losen Teile im Wandmontageplan (Runde 3, Felix 13.12.2026). Die Stangenzeilen selbst
 * kommen aus `stangenBezeichnung` (sembla-bom.js) — EIN Wortlaut fuer Tool und Plan.
 */
export const STANGEN_ZEILE_TEXT = Object.freeze({
  lose: "lose",
});

/**
 * Bezeichnung einer Gewindestangen-Position im Plan: dieselbe wie in der Stueckliste des Tools
 * (`stangenBezeichnung`: Typ, Laenge, die vormontierten Teile, die WIRKLICH dran sind — nie
 * „ohne …“), das Spannstueck nur mit Laenge („Spannstück 100 mm“; K5: alle Laengen in mm). Andere Positionen: `null`.
 * @param {any} it Position aus `semblaBomItems`
 * @returns {string|null}
 */
export function stangenZeile(it) {
  if (!it || !Number.isFinite(+it.mass_mm)) return null;
  if (it.art === "rest") return `${STANGEN_TYP_LABEL.spannstueck} ${Math.round(it.mass_mm).toLocaleString("de-DE")} mm`;
  if (!it.typ || !STANGEN_TYP_LABEL[it.typ] || !it.baugruppe) return null;
  return stangenBezeichnung({ typ: it.typ, art: it.art, len_mm: +it.mass_mm,
    kopplungsmutter: it.baugruppe.kopplungsmutter, einlegeblech: it.baugruppe.einlegeblech });
}

/**
 * Zeilen der Stueckliste im Wandmontageplan (Runde 3, Felix 13.12.2026): die Positionen von
 * `semblaBomItems` in ihrer Montagereihenfolge, Wortlaut und Menge wie `bomZeilen(w)` — mit zwei
 * Abweichungen, damit die Werker sehen, was sie heraussuchen muessen:
 * - je Gewindestange EINE Zeile mit ihren vormontierten Teilen (`stangenZeile`);
 * - Teile, die an einer Stange vormontiert sind (`bestandteil`: Kopplungsmutter Stangenstoss,
 *   Mutter des Zwischenspannpunkts), stehen NICHT noch einmal; nur ihr loser Rest (`lose` > 0)
 *   bekommt eine eigene Zeile. Lose Teile (z. B. Kopplungsmutter Fuss) bleiben eigene Zeilen.
 * - Das Einlegeblech ist NICHT vormontiert (Felix Bauroth 16.12.2026): eigene Zeile mit voller
 *   Menge, in der Gruppe der Gewindestangen direkt nach den Stangen (Reihenfolge aus
 *   `semblaBomItems`, Gruppe `_SL_STANGE`).
 * Die Position reist fuer das Symbol mit.
 * @returns {Array<{label:string, menge:string, item:any}>}
 */
export function stuecklistenZeilen(w) {
  const items = semblaBomItems(w).filter((it) => it.menge > 0);
  const zeilen = bomZeilen(w);
  const gleich = items.length === zeilen.length;
  const out = [];
  items.forEach((it, i) => {
    const r = gleich ? zeilen[i] : { label: it.label, menge: semblaBomMenge(it) };
    if (it.bestandteil) {
      const n = +it.lose || 0;
      if (n > 0) {
        const basis = r.label.replace(/\s*\(.*\)\s*$/, "");
        out.push({ label: `${basis} (${STANGEN_ZEILE_TEXT.lose})`,
          menge: semblaBomMenge({ ...it, menge: n }), item: { ...it, menge: n } });
      }
      return;
    }
    // Runde 4: die Gesamtlaenge der Stossfugen-Abdichtung steht nur im Tool (Platz im Plan).
    if (it.key === "dicht") return;
    const label = stangenZeile(it) || _abdeckZeile(it) || _spannblechUntenZeile(it)
      || kimmsteinZeile(it) || r.label;
    out.push({ label: _planWortlaut(label), menge: r.menge, item: it });
  });
  // Korrektur Stueckliste (Felix 16.12.2026): Gipsfaserstreifen stehen als eigene Zeilen (Laenge,
  // Anzahl) — in der Baugruppe Abdeckblech erst alle Abdeckbleche, dann alle Gipsfaserstreifen,
  // dann die Bohrschraube. Die Reihenfolge der uebrigen Zeilen bleibt.
  const rang = (z) => _ABDECK_RANG[z.item && z.item.key];
  const abdeck = out.filter((z) => rang(z) != null);
  if (!abdeck.length) return out;
  const sortiert = abdeck.map((z, i) => [z, i]).sort((a, b) => rang(a[0]) - rang(b[0]) || a[1] - b[1])
    .map((p) => p[0]);
  let k = 0;
  return out.map((z) => (rang(z) != null ? sortiert[k++] : z));
}

/** Reihenfolge in der Baugruppe Abdeckblech (Felix 16.12.2026). */
const _ABDECK_RANG = Object.freeze({ abdeckblech: 0, abdeckblech_sonder: 0, gipsfaser_abdeckblech: 1,
  gipsfaser_abdeckblech_sonder: 1, bohrschraube_gipsfaser: 2 });

/**
 * Spannblech unten im Plan (Felix 16.12.2026): nur Laenge, ohne Klammerzusatz — Rastermass,
 * beim Sonderzuschnitt das Bauteilmass. Tool und Modul 4 fuehren weiter Bauteilmass und Dicke.
 * @param {any} it Position aus `semblaBomItems`
 */
function _spannblechUntenZeile(it) {
  if (!it) return null;
  const L = (mm) => Math.round(+mm).toLocaleString("de-DE") + " mm";
  if (it.key === "blech_boden" && Number.isFinite(+it.mass_mm) && it.mass_mm != null)
    return `Spannblech unten ${L(it.mass_mm)}`;
  if (it.key === "blech_boden_sonder" && Number.isFinite(+it.fertigmass_mm) && it.fertigmass_mm != null)
    return `Spannblech unten Sonderzuschnitt ${L(it.fertigmass_mm)}`;
  return null;
}

/**
 * Wortlaut im Plan. Korrekturrunde 2 (Felix 13.12.2026) ersetzte hier nur im Plan „Fuß“ durch
 * „Spannblech“. Seit Runde 4 (Felix 13.12.2026, 20:53) heisst das untere Blech UEBERALL
 * „Spannblech unten“ (Tool, Modul 4, Katalog, Export) — die Positionen bringen den Wortlaut
 * schon mit („Kopplungsmutter (Spannblech unten)“, „Sechskantschraube M10×25 (Spannblech
 * unten)“), der Plan ersetzt nichts mehr. Die Liste bleibt als Haken fuer kuenftige Kurzformen.
 */
export const PLAN_WORTLAUT = Object.freeze([]);
function _planWortlaut(label) {
  let t = String(label);
  for (const [re, neu] of PLAN_WORTLAUT) t = t.replace(re, neu);
  return t;
}

/**
 * Kurzer Wortlaut der Baugruppe Abdeckblech im Plan (Runde 3): nur Bauteil und Laenge — die
 * Stueckliste im Tool fuehrt Bauteilmass und Dicke. Andere Positionen: `null`.
 * @param {any} it Position aus `semblaBomItems`
 */
function _abdeckZeile(it) {
  if (!it) return null;
  const L = (mm) => Math.round(+mm).toLocaleString("de-DE") + " mm";
  if (it.key === "abdeckblech") return `Abdeckblech ${L(it.mass_mm)}`;
  if (it.key === "abdeckblech_sonder") return `Abdeckblech Sonderzuschnitt ${L(it.fertigmass_mm)}`;
  if (it.key === "gipsfaser_abdeckblech") return `Gipsfaserstreifen ${L(it.mass_mm)}`;
  if (it.key === "gipsfaser_abdeckblech_sonder") return `Gipsfaserstreifen Sonderzuschnitt ${L(it.fertigmass_mm)}`;
  if (it.key === "bohrschraube_gipsfaser") return "Bohrschraube Gipsfaserstreifen";
  return null;
}

/**
 * Korrekturrunde 5/6 (Felix 14.12.2026): die Steine der Ausgleichslage stehen im Plan mit dem
 * Katalognamen und ihrer Hoehe — „Kimmstein i3 (Höhe 170 mm)“ (`kimmsteinBezeichnung`, dieselbe
 * Quelle wie Tool und Modul 4) — fuer Katalogstein und Sonderzuschnitt gleich; der Pruefhinweis
 * „geringe Höhe/konstruktive Ausführung prüfen (Fertigmaß …)“ steht nur im Tool.
 * Korrekturrunde 7 (Felix 16.12.2026): der Sonderzuschnitt heisst „Kimmstein i3 – Zuschnitt auf
 * 155 mm“ (`kimmsteinZuschnittBezeichnung`, Produkt + Sondermass), wie in Tool und Modul 4.
 */
const _KIMM_KEY = /^ausgl_(i[23])(?:_sonder)?$/;
/**
 * Wortlaut einer Kimmstein-Position im Plan. Sonst `null`.
 * @param {any} it Position aus `semblaBomItems`
 */
export function kimmsteinZeile(it) {
  const m = it && _KIMM_KEY.exec(it.key || "");
  if (!m) return null;
  const typ = /** @type {"i2"|"i3"} */ (m[1]), h = +it.fertigmass_mm || +it.mass_mm;
  return /_sonder$/.test(it.key) ? kimmsteinZuschnittBezeichnung(typ, h) : kimmsteinBezeichnung(typ, h);
}

/** Zeile einer Gewindestange bzw. eines Spannstuecks (Wortlaut beginnt damit, ggf. nach ■/◆). */
const _IST_STANGE = /^(?:\S\s+)?(?:Gewindestange|Spannstück)/;

/** Symbol der Stuecklistenzeile — aus der Position bzw. dem Wortlaut der Zeile. */
function _slSymbol(label, x, y, w, folge, it) {
  const q = 2.1, sq = (fill, stroke) => _rect(x - q / 2, y - q / 2, q, q,
    { fill, stroke, sw: stroke ? LW(ST.linie.mittel) : 0 });
  // K5: Kimmstein = Icon des regulaeren Steins + Schraffur der Ausgleichslage
  const kimm = it && _KIMM_KEY.exec(it.key || "");
  if (kimm) return sq(kimm[1] === "i3" ? F.stein_i3 : F.stein_i2, F.stein_rand)
    + `<g class="pl-sl-kimmstein">` + _schraffur(x - q / 2, y - q / 2, q, q, F.ausgleichslage,
      Math.max(0.35, q / 4), LW(ST.linie.fein), -1).replace(/<line /g, `<line stroke-opacity="${A.ausgleichslage_deckung}" `)
    + `</g>`;
  if (/^Stein i3/.test(label)) return sq(F.stein_i3, F.stein_rand);
  if (/^Stein i2/.test(label)) return sq(F.stein_i2, F.stein_rand);
  if (it && stangenZeile(it)) {
    if (it.art === "sonder") return sq(F.stange_sonder);
    if (it.art === "rest") return sq(F.stange_rest);
    return sq(stueckFarbe("standard", +it.mass_mm, folge));
  }
  // Teile, die „vormontiert an der Gewindestange“ heissen, sind keine Stangenzeile.
  if (/^Kopplungsmutter/.test(label)) return SYMBOL.kupplung(x, y);
  if (/^Einlegeblech/.test(label)) return SYMBOL.einlegeblech(x, y);
  if (/^Mutter Einlegeblech/.test(label)) return "";
  if (_IST_STANGE.test(label)) {
    if (/Sonderzuschnitt/.test(label)) return sq(F.stange_sonder);
    if (/Reststück|Spannstück/.test(label)) return sq(F.stange_rest);
    // T10: die Baugruppen tragen den Typ vor der Laenge („Gewindestange Mitte 1.050 mm …“, K5 mm).
    const m = /Gewindestange\s+(?:(?:Unten|Mitte|Oben)\s+)?([\d.]+)\s*mm/.exec(label);
    const len = m ? parseInt(m[1].replace(/\./g, ""), 10) : null;
    return sq(len ? stueckFarbe("standard", len, folge) : F.achse);   // grau wie bisher (T103: F.mass jetzt schwarz)
  }
  if (/^Kopplungsmutter/.test(label)) return SYMBOL.kupplung(x, y);
  if (/^Sechskantschraube/.test(label)) return SYMBOL.schraube(x, y + 1.3);
  if (/^Spannplatte/.test(label)) return sq(F.spannplatte);
  if (/^Einlegeblech/.test(label)) return SYMBOL.einlegeblech(x, y);
  if (/^Spannblech unten/.test(label)) return _rect(x - q / 2, y - 0.8, q, 1.6, { fill: F.bodenblech, stroke: F.bodenblech_rand, sw: LW(ST.linie.fein) });
  if (/^Ausgleich/.test(label)) return SYMBOL.ausgleich(x, y - 1);
  if (/^Winkel Seitenanschluss/.test(label)) return SYMBOL.seitenanschluss(x + 0.63, y + 1.05, 1, 0.035);  // T132: rot, innerhalb der Zelle (Symbolmasse x 0,035)
  return "";
}

/**
 * Stueckliste rechts (Vorlage): Symbolspalte, Bezeichnung, Menge. Die Zeilen sind
 * `stuecklistenZeilen(w)` (= `bomZeilen(w)`, Gewindestangen nach Stueck benannt); die Deckenanschluss-Teile stehen wie in der Vorlage unter
 * einer gemeinsamen Ueberschrift.
 */
/**
 * Zeilenmasse der Stueckliste. Runde 4 (Felix 13.12.2026): die Stueckliste schneidet nie Zeilen ab
 * — wird es eng, rueckt sie erst die Zeilen etwas zusammen (`kompakt`), sonst waechst das Blatt
 * nach unten (`wandmontageplanSeite`).
 */
function _slMasse(kompakt) {
  const fs = FS(ST.schrift.grund);
  return kompakt
    ? { fs, zl: fs * ST.schrift.zeile_faktor * SL_KOMPAKT.zeile_faktor, zeile: B.sl_zeile * SL_KOMPAKT.zeile,
      luft: 1.4 * SL_KOMPAKT.zeile, oben: 1.2 * SL_KOMPAKT.zeile,
      trenn_oben: SL_GRUPPE_LUFT.kompakt, trenn: 0.4 + SL_GRUPPE_LUFT.kompakt }
    : { fs, zl: fs * ST.schrift.zeile_faktor, zeile: B.sl_zeile, luft: 1.8, oben: 1.2,
      trenn_oben: SL_GRUPPE_LUFT.normal, trenn: 0.6 + SL_GRUPPE_LUFT.normal };
}

/**
 * Linienstaerken der Stueckliste (Felix 16.12.2026): Baugruppenwechsel kraeftiger, hoechstens so
 * stark wie die Rahmenlinie; zwischen den Teilen die feine graue Linie.
 */
export const SL_LINIE = Object.freeze({ gruppe: ST.linie.rahmen, teil: ST.linie.fein });

/**
 * T103 (Felix 17.12.2026): zusaetzliche Luft (Papier-mm) ueber UND unter der Baugruppenlinie;
 * `trenn_oben` steht vor der Linie, `trenn` (bisher 0,6 bzw. 0,4) plus dieselbe Luft danach.
 */
export const SL_GRUPPE_LUFT = Object.freeze({ normal: 0.7, kompakt: 0.5 });

/** Wie stark die Stueckliste zusammenruecken darf, bevor das Blatt waechst (Runde 4). */
export const SL_KOMPAKT = Object.freeze({ zeile: 0.84, zeile_faktor: 0.92 });

/**
 * Hoehe, die die Zeilen der Stueckliste brauchen (ab Oberkante bis Fusslinie, ohne Fuss).
 * Dieselbe Schleife wie `_stueckliste` — Gruppenlinien, Deckenanschluss-Kopf, Umbrueche.
 */
function _slBedarf(w, kompakt) {
  const M = _slMasse(kompakt);
  const tb = B.stueckliste_b - B.sl_menge_rechts - B.sl_text_x - 9;
  let yy = B.kopf_h + M.oben, letzte = null, deckenKopf = false;
  for (const r of stuecklistenZeilen(w)) {
    const g = _slGruppe(r);
    if (letzte && g !== letzte) yy += M.trenn_oben + M.trenn;
    letzte = g;
    let label = r.label, einzug = 0;
    if (g === "decke") {
      einzug = 2.6;
      if (!deckenKopf) { deckenKopf = true; yy += M.zeile; }
      label = label.replace(/^Deckenanschluss\s*[–-]\s*/, "");
    }
    const z = _umbruch(label, tb - einzug, M.fs);
    yy += Math.max(M.zeile, M.luft + z.length * M.zl);
  }
  return yy + 1;
}

/**
 * Gruppe einer Stuecklistenzeile (Runde 3: Montagereihenfolge, Trennlinie je Gruppe).
 * @param {{label:string, item:any}} r
 */
function _slGruppe(r) {
  const l = r.label, k = r.item && r.item.key;
  if (k && _SL_BODEN.has(k)) return "boden";
  if (k && _SL_ABDECK.has(k)) return "abdeck";
  if (k && _SL_STANGE.has(k)) return "stange";
  // Stossfugenabdichtung gehoert zu den Steinen — ueber die Kennung, weil der Name seit 21.12.2026
  // kein Praefix „Stoßfugen…“ mehr traegt („Einschiebling 8 mm“, „Vlies-Einschiebling“).
  if (k && _SL_DICHT.has(k)) return "stein";
  return /^(?:\S\s+)?(?:Kimm)?[Ss]tein/.test(l) || /^Stoßfug/.test(l) ? "stein" : _IST_STANGE.test(l) ? "stange"
    : /^(Spannmutter|Spannplatte|Spannblech oben)/.test(l) ? "spann" : /^Deckenanschluss/.test(l) ? "decke"
    : /^Spannblech unten/.test(l) ? "boden" : /Seitenanschluss/.test(l) ? "seite" : "rest";
}
const _SL_DICHT = new Set(["dicht_einschiebling", "dicht_vlies"]);
const _SL_BODEN = new Set(["blech_boden", "blech_boden_sonder", "ausgleichsblech", "senkkopf", "kupplung_fuss"]);
const _SL_STANGE = new Set(["kupplung", "einlegeblech", "zp_mutter"]);
const _SL_ABDECK = new Set(["abdeckblech", "abdeckblech_sonder", "gipsfaser_abdeckblech",
  "gipsfaser_abdeckblech_sonder", "bohrschraube_gipsfaser"]);

/**
 * Platzbedarf der Stueckliste fuer ein Zeichenfeld der Hoehe `fh` (Runde 4): passt sie normal,
 * bleibt alles; sonst kompakt; passt auch das nicht, um wie viel mm das Blatt wachsen muss.
 * @returns {{kompakt:boolean, mehr_mm:number}}
 */
export function stuecklistePlatz(w, fh) {
  const frei = fh - B.stueckliste_fuss_h - 1;
  if (_slBedarf(w, false) <= frei) return { kompakt: false, mehr_mm: 0 };
  const k = _slBedarf(w, true);
  return { kompakt: true, mehr_mm: k <= frei ? 0 : Math.ceil(k - frei) };
}

function _stueckliste(x, y, h, w, laengen, kompakt = false) {
  const W = B.stueckliste_b, M = _slMasse(kompakt), fs = M.fs, zl = M.zl;
  let s = _rahmen(x, y, W, h);
  s += _linie(x, y + B.kopf_h, x + W, y + B.kopf_h, F.rahmen, LW(ST.linie.rahmen));
  s += _text(x + 4.8, y + 5.0, "STÜCKLISTE", { fett: true });
  const fussY = y + h - B.stueckliste_fuss_h;
  s += _linie(x, fussY, x + W, fussY, F.rahmen, LW(ST.linie.rahmen));
  // Fuss
  const ffs = FS(ST.schrift.klein);
  STUECKLISTE_FUSS.forEach((z, i) => {
    if (z.t) s += _text(x + W / 2, fussY + 3.0 + i * ffs * 1.25, z.t, { fs: ffs, fett: z.fett, anker: "middle" });
  });
  // Zeilen
  const folge = stangenFarbFolge(w, laengen);
  const zeilen = stuecklistenZeilen(w);
  const tx = x + B.sl_text_x, mx = x + W - B.sl_menge_rechts, tb = mx - tx - 9;
  let yy = y + B.kopf_h + M.oben, deckenKopf = false, letzteGruppe = null;
  for (const r of zeilen) {
    const g = _slGruppe(r);
    // Korrektur Stueckliste (Felix 16.12.2026): zwischen Baugruppen eine kraeftigere Linie (nie
    // staerker als die Rahmenlinie), zwischen allen anderen Teilen die feine Linie gekuerzt von der
    // Textspalte (tx) bis zur rechten Kante der Mengenspalte (mx) — Nachkorrektur Felix 16.12.;
    // auch im Deckenanschluss (Beginn tx, ohne Einzug).
    if (letzteGruppe && g !== letzteGruppe) {
      yy += M.trenn_oben;
      s += `<g class="pl-sl-gruppe">${_linie(x, yy, x + W, yy, F.rahmen, LW(SL_LINIE.gruppe))}</g>`;
      yy += M.trenn;
    } else if (letzteGruppe) {
      s += `<g class="pl-sl-teil">${_linie(tx, yy, mx, yy, F.rahmen, LW(SL_LINIE.teil))}</g>`;
    }
    letzteGruppe = g;
    let label = r.label, einzug = 0;
    // Textlage in der Zeile: bei kompakter Liste mit der Zeilenhoehe nach oben geschoben.
    const dy = M.zeile - 1.6;
    if (g === "decke") {
      einzug = 2.6;
      if (!deckenKopf) {
        deckenKopf = true;
        s += `<g>${_dcSymbolKlein(x + B.sl_symbol_x + 1.4, yy + 1.4 - (B.sl_zeile - M.zeile) / 2)}</g>`;
        s += _text(tx, yy + dy, "Deckenanschluss");
        yy += M.zeile;
        // Felix 16.12.2026: unter der Kopfzeile dieselbe feine Linie (tx bis mx) wie zwischen den Teilen.
        s += `<g class="pl-sl-teil">${_linie(tx, yy, mx, yy, F.rahmen, LW(SL_LINIE.teil))}</g>`;
      }
      label = label.replace(/^Deckenanschluss\s*[–-]\s*/, "");
    }
    const z = _umbruch(label, tb - einzug, fs);
    const hz = Math.max(M.zeile, M.luft + z.length * zl);
    // Runde 4: kein Abschneiden mehr — `wandmontageplanSeite` sorgt ueber `stuecklistePlatz`
    // fuer genug Hoehe. Passt es trotzdem nicht (Aufruf ohne Platzpruefung), steht ein Hinweis.
    if (yy + hz > fussY - 1 + 0.01) {
      s += _text(tx, fussY - 2, "… weitere Positionen siehe Stückliste (Modul 4)", { fs: ffs });
      break;
    }
    if (g !== "decke") s += _slSymbol(r.label, x + B.sl_symbol_x + 1.05, yy + dy - 1.0, w, folge, r.item);
    z.forEach((t, i) => { s += _text(tx + einzug, yy + dy + i * zl, t); });
    s += _text(mx, yy + dy, String(r.menge).replace("×", "x"), { fett: true, anker: "end" });
    yy += hz;
  }
  return s;
}

/** Kleines Deckenanschluss-Zeichen fuer Stueckliste/Legende. */
function _dcSymbolKlein(x, y) {
  return `<g transform="translate(${_n(x)} ${_n(y)}) scale(0.5)">${SYMBOL.deckenanschluss(0, 4.2)}</g>`;
}

// ------------------------------------------------------------------ Masskette

/**
 * Waagrechte Masskette: Linie, Teilstriche an den Punkten, Zahl mittig ueber/auf der Linie
 * (die Linie ist um die Zahl unterbrochen — wie in der Vorlage).
 * @param {number[]} xs Papier-x der Kettenpunkte @param {number[]} werte Masse (mm) je Glied
 */
function _ketteH(xs, y, werte, farbe, textFarbe) {
  const fs = FS(ST.schrift.grund), sw = LW(ST.linie.mittel), t = A.massstrich;
  let s = "";
  for (let i = 0; i + 1 < xs.length; i++) {
    const a = xs[i], b = xs[i + 1], m = (a + b) / 2, txt = _mm(werte[i]);
    const tw = _tb(txt, fs) + 2 * A.masstext_luft;
    if (b - a > tw + 1) {
      s += _linie(a, y, m - tw / 2, y, farbe, sw) + _linie(m + tw / 2, y, b, y, farbe, sw);
      s += _text(m, y + fs * 0.35, txt, { anker: "middle", farbe: textFarbe });
    } else {
      s += _linie(a, y, b, y, farbe, sw);
      s += _text(m, y - 0.8, txt, { anker: "middle", farbe: textFarbe });
    }
  }
  for (const x of xs) s += _linie(x, y - t / 2, x, y + t / 2, farbe, LW(ST.linie.symbol));
  return s;
}

/** Senkrechte Masskette (Zahl um 90° gedreht, links der Linie lesbar). */
function _ketteV(x, ys, werte, farbe, textFarbe) {
  const fs = FS(ST.schrift.grund), sw = LW(ST.linie.mittel), t = A.massstrich;
  let s = "";
  for (let i = 0; i + 1 < ys.length; i++) {
    const a = Math.min(ys[i], ys[i + 1]), b = Math.max(ys[i], ys[i + 1]), m = (a + b) / 2;
    const txt = _mm(werte[i]), tw = _tb(txt, fs) + 2 * A.masstext_luft;
    if (b - a > tw + 1) {
      s += _linie(x, a, x, m - tw / 2, farbe, sw) + _linie(x, m + tw / 2, x, b, farbe, sw);
      s += _text(x + fs * 0.35, m, txt, { anker: "middle", farbe: textFarbe, dreh: -90 });
    } else {
      s += _linie(x, a, x, b, farbe, sw);
      s += _text(x - 0.8, m, txt, { anker: "middle", farbe: textFarbe, dreh: -90 });
    }
  }
  for (const y of ys) s += _linie(x - t / 2, y, x + t / 2, y, farbe, LW(ST.linie.symbol));
  return s;
}

/**
 * Zeile je Masszahl des Bundmasses (T103, Felix 17.12.2026): die Zahlen stehen waagrecht mittig
 * unter ihrem Teilstrich; kaeme eine Zahl ihrer linken Nachbarin in derselben Zeile naeher als
 * `bund_text_abstand`, rueckt sie eine Zeile tiefer (dieselbe Schriftgroesse). Gierig von links:
 * erste Zeile, in der sie frei steht.
 * @param {number[]} xs Papier-x der Punkte (aufsteigend) @param {number[]} werte mm je Punkt
 * @returns {number[]} Zeilenindex (0 = direkt unter der Linie) je Punkt
 */
function _bundZeilen(xs, werte) {
  const fs = FS(ST.schrift.grund), rechts = [];
  return xs.map((x, i) => {
    const b = _tb(_mm(werte[i]), fs), l = x - b / 2;
    let z = 0;
    while (rechts[z] != null && l < rechts[z] + A.bund_text_abstand) z++;
    rechts[z] = x + b / 2;
    return z;
  });
}

/**
 * Waagrechte steigende Bemassung (Bundmass, DIN 406; Felix 16.12.2026): EINE Masslinie vom
 * Nullpunkt bis zum letzten Punkt, Teilstrich je Punkt. T103 (Felix 17.12.2026): am Nullpunkt
 * derselbe kurze Teilstrich wie an den anderen Punkten (kein Ursprungskreis, keine „0“), Masszahl
 * waagrecht mittig UNTER dem Strich, `ausgleich_text_luft` unter der Linie; zu enge Zahlen eine
 * Zeile tiefer (`_bundZeilen`).
 * @param {number} x0 Papier-x des Nullpunkts @param {number[]} xs Papier-x der Punkte
 * @param {number[]} werte Abstand ab Nullpunkt (mm) je Punkt
 */
function _bundH(x0, xs, y, werte, farbe, textFarbe) {
  const fs = FS(ST.schrift.grund), sw = LW(ST.linie.mittel), t = A.massstrich;
  const xe = Math.max(x0, ...xs), zeilen = _bundZeilen(xs, werte);
  const y1 = y + A.ausgleich_text_luft + fs * VERSAL, zl = fs * ST.schrift.zeile_faktor;
  let s = _linie(x0, y, xe, y, farbe, sw)
    + `<g class="pl-bund-null">${_linie(x0, y - t / 2, x0, y + t / 2, farbe, LW(ST.linie.symbol))}</g>`;
  xs.forEach((x, i) => {
    s += _linie(x, y - t / 2, x, y + t / 2, farbe, LW(ST.linie.symbol));
    s += _text(x, y1 + zeilen[i] * zl, _mm(werte[i]), { anker: "middle", farbe: textFarbe });
  });
  return s;
}

// ------------------------------------------------------------------ Wandansicht

/** Lokale Wandoberkante an x (Staffelung) — wie `_obenBei` in sembla-zeichnung.js. */
function _obenBei(w, x) {
  for (const st of (w.steps || [])) if (x >= st.x0_mm && x < st.x1_mm) return st.height_mm;
  return w.height_mm;
}
function _segmente(w, col) {
  if (Array.isArray(col.segments) && col.segments.length) return col.segments;
  return [{ z0_mm: 0, z1_mm: w.height_mm, anker_unten: "bodenblech", anker_oben: "kopfblech" }];
}

/** Platzbedarf der Ansicht um die Wand (Papier-mm): links, rechts, oben, unten. */
export const ANSICHT_RAND = Object.freeze({ links: 22.8, rechts: 12.1, oben: 27.8, unten: 36.7 });

/**
 * Hoehenketten links der Wand von innen nach aussen (K3, Felix 14.12.2026): Oeffnungen, dann die
 * unterteilte Kette „Rest + Ausgleichslage“, dann die Gesamthoehe. Gibt es beides, rueckt alles
 * Aeussere (Gesamthoehe, Text „Angrenzendes Bauteil“) um einen Kettenabstand nach aussen.
 */
function _hketten(w, mitOeffnungen) {
  const agl = !!ausgleichslageKante(w);
  const schritt = A.gesamt_hkette_abstand - A.oeffnung_hkette_abstand;
  const extra = agl && mitOeffnungen ? schritt : 0;
  return { oeffnung: A.oeffnung_hkette_abstand,
    ausgleich: mitOeffnungen ? A.gesamt_hkette_abstand : A.oeffnung_hkette_abstand,
    gesamt: A.gesamt_hkette_abstand + extra, bauteil: A.bauteil_text_abstand + extra, extra };
}

/** Platzbedarf der Ansicht fuer EINE Wand (links ggf. breiter, s. `_hketten`). */
export function ansichtRand(w) {
  const extra = _hketten(w, (w.openings || []).length > 0).extra;
  return extra ? { ...ANSICHT_RAND, links: ANSICHT_RAND.links + extra } : ANSICHT_RAND;
}

/**
 * Die Wandansicht (Vorderseite) im Stil der Vorlage, Masstab 1:20. Ursprung: linke
 * Unterkante der Wand bei (x0, yb) in Papier-mm.
 * @param {any} w Wandelement (mit `anschluss_enden`, wenn das Geschoss bekannt ist)
 * @param {number} x0 @param {number} yb
 * @param {{verzahnung_partner?:Map<number,string>, stangen_laengen_mm?:number[], masstab?:number}} [o]
 *   `masstab`: nur fuer „Auf A3 einpassen“; sonst fest 1:20.
 */
/**
 * Bauteilname in „ANGRENZENDES BAUTEIL: …“ (K3, Felix 14.12.2026): bei einer SEMBLA-Wand nur
 * ihr Name (ohne „SEMBLA-Wand“), sonst der Anzeigename des Bauteils (K4: auch „Rohbau“).
 * @param {any} e Eintrag aus `anschluss_enden`
 */
export function bauteilKurz(e) {
  if (!e) return "";
  if (e.bauteil === "sembla" && e.partner_name) return String(e.partner_name);
  if (e.bauteil === "rohbau") return "Rohbau";
  if (e.bauteil === "tuer") return "Tür";
  return String(e.text || "").split(" · ").slice(-1)[0] || "";
}

/**
 * Seitenbeschriftung eines Wandendes im Wandmontageplan (K4, Felix 14.12.2026) — deckt alle
 * Anschlussarten aus Modul 1 ab (`anschlussEnden`, sembla-anschluss.js):
 *  - SEMBLA-Wand (verzahnt oder stumpf) → „ANGRENZENDES BAUTEIL: WAND_EG-41“ (ohne Nummer:
 *    „…: SEMBLA-WAND“);
 *  - Rohbau / Tür (mit oder ohne Fuge) → „ANGRENZENDES BAUTEIL: ROHBAU“ / „…: TÜR“ (K5: so
 *    auch in Modul 1, die Nennung folgt allein der Eingabe im Wandmodul);
 *  - freies Wandende → „FREIES WANDENDE“;
 *  - nur Fuge, kein Bauteil → „ANGRENZENDES BAUTEIL“;
 *  - keine Angabe (`null`) → "" (keine Beschriftung, Altbestand bleibt gleich).
 * @param {any} e Eintrag aus `anschluss_enden` @returns {string} in Versalien
 */
export function wandendeText(e) {
  if (!e) return "";
  if (e.bauteil === "frei") return "FREIES WANDENDE";
  const teil = e.bauteil ? bauteilKurz(e) : "";
  return ("Angrenzendes Bauteil" + (teil ? ": " + teil : "")).toUpperCase();
}

/**
 * Kopfbeschriftungen ueber der Wand kollisionsfrei legen (K3, Felix 14.12.2026). Jede hat eine
 * Fahnenlinie bei `x` und laeuft in Richtung `dir`. Ueberlappen zwei, zeigt die linke nach links
 * und die rechte nach rechts; bleibt eine Ueberlappung, rueckt die rechte eine Zeile hoeher.
 * @param {Array<{x:number, dir:number, text:string}>} liste @param {number} fs Schrift (Papier-mm)
 * @returns {Array<{x:number, dir:number, text:string, zeile:number, x0:number, x1:number}>}
 */
export function kopfLayout(liste, fs) {
  // Ausdehnung des TEXTES (Fahne 2,4 mm neben der Linie); die Fahnenlinien selbst duerfen eng stehen.
  const L = liste.map((k) => ({ ...k, zeile: 0, b: _tb(k.text, fs) })).sort((a, b) => a.x - b.x);
  const span = (k) => (k.dir > 0 ? [k.x + 2.4, k.x + 2.4 + k.b] : [k.x - 2.4 - k.b, k.x - 2.4]);
  const ueber = (a, b) => {
    const [a0, a1] = span(a), [b0, b1] = span(b);
    return a.zeile === b.zeile && a0 < b1 + A.kopf_text_luft && b0 < a1 + A.kopf_text_luft;
  };
  for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
    if (ueber(L[i], L[j])) { L[i].dir = -1; L[j].dir = 1; }
  }
  for (let j = 0; j < L.length; j++) {
    let guard = 0;
    while (guard++ < L.length && L.some((k, i) => i !== j && ueber(k, L[j]))) L[j].zeile++;
  }
  return L.map((k) => { const [x0, x1] = span(k); return { ...k, x0, x1 }; });
}

/** Kante der oberen Ausgleichslage (#136) — `null` ohne Ausgleichslage. */
export function ausgleichslageKante(w, kanten = wandLagenKanten(w)) {
  const cs = (w && w.courses) || [];
  const ag = cs.length && cs[cs.length - 1] && cs[cs.length - 1].ausgleich === true ? cs[cs.length - 1] : null;
  const k = ag ? kanten[ag.lage] : null;
  return k && k.hoehe_mm > 0 ? k : null;
}

/** Bis zu diesem Massstab (1:n) steht die Kette der Ausgleichsbleche im Plan (Runde 4; 1:30 statt
 *  1:20 seit Felix Bauroth 14.12.2026, z. B. „Auf A3 einpassen“ bis 1:30). */
export const AUSGLEICH_KETTE_BIS_MASSTAB = 30;

/**
 * Bundmass der Ausgleichsbleche (Felix 16.12.2026): Nullpunkt = linke Kante des ERSTEN unteren
 * Spannblechs (kleinstes `x0_mm` aus `bodenblechTeile`, ohne Blechdaten der Wandanfang 0), Punkte
 * = Plattenachsen aus `w.ausgleichspunkte` (unveraendert aus dem Rechenkern), Werte = Abstand ab
 * Nullpunkt. Beispiel 2500-mm-Wand ohne Aussparung: 25, 331, 638, …, 2475.
 * @returns {{null_mm:number, punkte_mm:number[], werte_mm:number[]}}
 */
export function ausgleichBundmass(w) {
  const L = +w.length_mm || 0;
  const teile = bodenblechTeile(w).filter((t) => Number.isFinite(t.x0_mm));
  const null_mm = teile.length ? Math.min(...teile.map((t) => t.x0_mm)) : 0;
  const punkte_mm = [...new Set((w.ausgleichspunkte || [])
    .map((p) => Math.min(Math.max(+p.x_mm, 0), L)).filter(Number.isFinite))].sort((a, b) => a - b);
  return { null_mm, punkte_mm, werte_mm: punkte_mm.map((x) => Math.round((x - null_mm) * 10) / 10) };
}

/** Zeilen der Bundmass-Zahlen bei Massstab 1:`masstab` (T103): Index je Punkt, 0 = oberste. */
export function ausgleichBundZeilen(bund, masstab = A.masstab) {
  return _bundZeilen(bund.punkte_mm.map((x) => x / masstab), bund.werte_mm);
}

/** Wie weit die Ketten unter dem Bundmass nachruecken (Papier-mm): die unterste Zeile der
 *  waagrechten Zahlen plus Luft muss ueber der Zahl der Spannblechkette enden (T103). */
export function ausgleichBundPlatz(bund, masstab = A.masstab) {
  const fs = FS(ST.schrift.grund);
  const n = Math.max(0, ...ausgleichBundZeilen(bund, masstab));
  const ende = A.ausgleich_kette_abstand + A.ausgleich_text_luft + fs * VERSAL
    + n * fs * ST.schrift.zeile_faktor + A.ausgleich_kette_luft;
  return Math.max(0, Math.round((ende + fs * VERSAL / 2 - A.blech_kette_abstand) * 100) / 100);
}

export function wandAnsichtSvg(w, x0, yb, o = {}) {
  const sc = 1 / (o.masstab || A.masstab), G = w.grid_mm || 125, L = w.length_mm, H = w.height_mm;
  const X = (v) => x0 + v * sc, Y = (v) => yb - v * sc;
  const KANTEN = wandLagenKanten(w);
  const KA = (li) => KANTEN[li] || { unterkante_mm: 0, oberkante_mm: 0, hoehe_mm: 0 };
  const OK = (n) => lagenOberkanteMm(w, n, KANTEN);
  const tl = topLagen(w);
  const fein = LW(ST.linie.fein), mittel = LW(ST.linie.mittel);
  // Bauteile in Zeichnungsmass × Blattmassstab (Korrekturrunde 1, Felix 13.12.2026): bei 1:40
  // genauso gross zur Wand wie bei 1:20. Schrift, Ketten und Achsleiste bleiben Blattgroesse.
  const stark = BT.stange_b * sc, fb = BT.fuge_breite * sc;
  const ANDEUT = angedeuteteAchsen(w);
  let s = "";

  // 1) Steine
  s += `<g class="pl-steine">`;
  for (const c of (w.courses || [])) {
    const k = KA(c.lage);
    for (const st of (c.stones || [])) {
      s += _rect(X(st.x0), Y(k.oberkante_mm), (st.x1 - st.x0) * sc, k.hoehe_mm * sc,
        { fill: st.type === "i3" ? F.stein_i3 : F.stein_i2, stroke: F.stein_rand, sw: mittel });
    }
  }
  s += `</g>`;

  // 1b) Ausgleichslage (K3, Felix 14.12.2026): die ganze Lage schraffiert, leicht deckend —
  //     Kennzeichnung „besondere Lage“, die Steine bleiben erkennbar.
  const AGL = ausgleichslageKante(w, KANTEN);
  if (AGL) {
    s += `<g class="pl-ausgleichslage">`
      + _schraffur(X(0), Y(AGL.oberkante_mm), L * sc, AGL.hoehe_mm * sc, F.ausgleichslage,
        A.schraffur_abstand, mittel, -1).replace(/<line /g, `<line stroke-opacity="${A.ausgleichslage_deckung}" `)
      + `</g>`;
  }

  // 2) Verzahnung: Schraffur in den ausgesparten Zellen, gestrichelte Raender, Mittellinie
  const vzText = [];
  for (const il of (w.interlocks || [])) {
    const k0 = Math.max(0, Math.round(il.g0)), k1 = Math.min(tl.length, Math.round(il.g1));
    if (!(k1 > k0)) continue;
    const par = il.start_parity === 1 ? 1 : 0;
    let oben = 0;
    for (let k = k0; k < k1; k++) oben = Math.max(oben, tl[k]);
    if (oben <= 0) continue;
    s += `<g class="pl-verzahnung">`;
    for (let li = par; li < oben; li += 2) {
      const kk = KA(li);
      s += _schraffur(X(k0 * G), Y(kk.oberkante_mm), (k1 - k0) * G * sc, kk.hoehe_mm * sc,
        F.verzahnung, A.schraffur_abstand, mittel);
    }
    for (const k of [k0, k1]) s += _linie(X(k * G), Y(0), X(k * G), Y(OK(oben)), F.verzahnung, fein, ST.strich.verzahnung_rand);
    const xm = X((k0 + k1) / 2 * G);
    // K3 (Felix 14.12.2026): liegt dort eine angedeutete (geteilte) Spannachse, ist SIE die
    // gestrichelte Linie — zwei Strichmuster uebereinander ergaben ein unsauberes Bild.
    const unterAchse = ANDEUT.some((a) => Math.abs(X(a.x_mm) - xm) < stark);
    if (!unterAchse)
      s += _linie(xm, Y(0), xm, Y(OK(oben)), F.verzahnung_mitte, LW(ST.linie.verzahnung_mitte), ST.strich.verzahnung_mitte);
    s += `</g>`;
    const partner = o.verzahnung_partner && o.verzahnung_partner.get(k0);
    vzText.push({ x: X(k0 * G), text: partner ? `Verzahnung ${partner}` : "Verzahnung" });
  }

  // 3) Oeffnungen: weiss, Umriss und Kreuz in Oeffnungsfarbe
  const OPS = (w.openings || []).map((op) => ({ x0: op.g0 * G, x1: op.g1 * G, y0: OK(op.l0), y1: OK(op.l1) }));
  for (const op of OPS) {
    const xa = X(op.x0), xb = X(op.x1), ya = Y(op.y1), yb2 = Y(op.y0);
    s += _rect(xa, ya, xb - xa, yb2 - ya, { fill: F.papier, stroke: F.oeffnung, sw: mittel })
      + _linie(xa, ya, xb, yb2, F.oeffnung, fein) + _linie(xa, yb2, xb, ya, F.oeffnung, fein);
  }

  // 4) Bodenblech (reale Teilfolge) mit Blechstoessen
  const bh = BT.bodenblech_h * sc;
  const teile = bodenblechTeile(w);
  if (teile.length) {
    s += `<g class="pl-bodenblech">`;
    for (const t of teile) {
      s += _rect(X(t.x0_mm), yb, t.raster_mm * sc, bh, { fill: F.bodenblech, stroke: F.bodenblech_rand, sw: LW(ST.linie.blech) });
    }
    for (const t of teile.slice(1)) s += _linie(X(t.x0_mm), yb, X(t.x0_mm), yb + bh, F.blechstoss, BT.blechstoss_b * sc);
    s += `</g>`;
  } else {
    s += _rect(X(0), yb, L * sc, bh, { fill: F.bodenblech, stroke: F.bodenblech_rand, sw: LW(ST.linie.blech) });
  }

  // 5) Ausgleichsplatten unter dem Bodenblech
  for (const p of (w.ausgleichspunkte || [])) {
    const x = Math.min(Math.max(p.x_mm, 0), L);
    s += SYMBOL.ausgleich(X(x), yb + bh, sc);
  }

  // 6) Spannachsen: Stangenstuecke, Stoesse, Kupplungen, Fuss und Kopf
  const FOLGE = stangenFarbFolge(w, o.stangen_laengen_mm);
  const farbe = (st) => st.art === "sonder" ? F.stange_sonder : st.art === "rest" ? F.stange_rest
    : stueckFarbe(st.art, st.len_mm, FOLGE);
  const topConn = (w.prestress && w.prestress.top_connection) || "blech";
  // K2 (Felix 13.12.2026): zwischen den Stuecken keine Luecke (keine weisse Stosslinie); das
  // Spannstueck (oberstes Stueck unter einer Spannplatte) liegt in der Ebene VOR Spannplatte und
  // Deckenanschluss und steht an jeder Achse gleich sichtbar ueber die Spannplatte.
  let stangen = "", vorn = "", platten = "", spannst = "";
  for (const col of (w.tension_columns || [])) {
    const x = X(col.x_mm), lt = _obenBei(w, col.x_mm);
    for (const sg of _segmente(w, col)) {
      const stuecke = stangenStuecke(w, sg);
      const au = sg.anker_unten || (sg.z0_mm === 0 ? "bodenblech" : "spannplatte");
      const ao = sg.anker_oben || (sg.z1_mm === lt ? topConn : "spannplatte");
      stuecke.forEach((st, i) => {
        const letztes = i === stuecke.length - 1;
        if (letztes && ao === "spannplatte" && (st.art === "rest" || st.typ === "spannstueck")) {
          const zTop = Math.max(st.z1_mm, sg.z1_mm + BT.spannplatte_h + BT.spannstueck_ueber);
          spannst += _linie(x, Y(st.z0_mm), x, Y(zTop), farbe(st), stark);
        } else {
          stangen += _linie(x, Y(st.z0_mm), x, Y(st.z1_mm), farbe(st), stark);
        }
        if (!letztes) vorn += SYMBOL.kupplung(x, Y(st.z1_mm), sc);
      });
      if (au === "bodenblech") {
        platten += SYMBOL.schraube(x, yb + bh + BT.schraube_luft * sc, sc);
        vorn += SYMBOL.kupplung(x, Y(sg.z0_mm) - BT.kupplung_h * sc / 2, sc);
      } else {
        platten += SYMBOL.spannplatteUnten(x, Y(sg.z0_mm), sc);
      }
      if (ao === "spannplatte") platten += SYMBOL.spannplatte(x, Y(sg.z1_mm), sc);
    }
  }
  // [A-33] Geteilte Spannachse an einer Verzahnung, die die Partnerwand fuehrt (deren
  // durchlaufendes Spannblech stellt die Achse): hier nur angedeutet — gestrichelt, ohne Anker,
  // ohne Stuecklisteneintrag (Felix 13.12.2026, wie Modul 1/5/7).
  // K3 (Felix 14.12.2026): die gestrichelte Linie endet auf derselben Hoehe wie eine regulaere
  // Achse (Oberkante Spannstueck), oben grau eine Spannplatte; ein Deckenanschluss am geteilten
  // Spannpunkt steht wie an regulaeren Achsen, aber grau (= geteilt).
  let andeut = "", andeutOben = "";
  for (const a of ANDEUT) {
    const x = X(a.x_mm), zTop = a.z1_mm + BT.spannplatte_h + BT.spannstueck_ueber;
    andeut += angedeuteteAchseSvg(x, Y(a.z0_mm), Y(zTop), stark, { k: a.k, n: _n });
    andeutOben += SYMBOL.spannplatte(x, Y(a.z1_mm), sc, F.geteilt);
    if (a.decke) andeutOben += SYMBOL.deckenanschluss(x, Y(a.z1_mm) - BT.spannplatte_h * sc, sc, F.geteilt);
  }
  if (andeut) s += `<g class="pl-angedeutet">${andeutOben}${andeut}</g>`;
  s += `<g class="pl-stangen">${stangen}</g><g class="pl-platten">${platten}</g>`;

  // 7) Einlegebleche (Zwischenspannpunkte)
  const zp = wirksameZwischenpunkte(w);
  if (zp.length) s += `<g class="pl-einlegeblech">${zp.map((p) => SYMBOL.einlegeblech(X(p.x_mm), Y(p.z_mm), sc)).join("")}</g>`;
  if (vorn) s += `<g class="pl-kupplung">${vorn}</g>`;

  // 8) Deckenanschluss auf der Spannplatte
  const dcK = new Set((w.deckenanschlusspunkte || []).map((p) => p.k));
  const dcCols = (w.tension_columns || []).filter((c) => dcK.has(c.k)).sort((a, b) => a.x_mm - b.x_mm);
  for (const col of dcCols) {
    s += SYMBOL.deckenanschluss(X(col.x_mm), Y(_obenBei(w, col.x_mm)) - BT.spannplatte_h * sc, sc);
  }
  if (spannst) s += `<g class="pl-spannstueck">${spannst}</g>`;

  // 9) Lagennummern links
  const nLagen = KANTEN.length || (w.courses || []).length;
  for (let r = 0; r < nLagen; r++) {
    const k = KA(r);
    s += _text(X(0) - A.lagennr_abstand, Y(k.unterkante_mm + k.hoehe_mm / 2) + FS(ST.schrift.grund) * 0.35,
      String(r + 1), { farbe: F.lagennummer, anker: "end" });
  }

  // 10) Bemassung
  //  unten: Ausgleichsbleche (Unterlegplatten, K2 Felix 13.12.2026), Bodenblechkette, Gesamtlaenge.
  //  Felix 16.12.2026: Bundmass (steigende Bemassung, DIN 406) statt Kettenmass — EINE Masslinie
  //  mit Nullpunkt an der linken Kante des ersten Spannblechs unten (auch wenn es wegen einer
  //  Aussparung erst nach dem Wandanfang beginnt), Teilstrich je Platte (Plattenachse), Masszahl
  //  = Abstand ab Nullpunkt. T103 (Felix 17.12.2026): Nullpunkt als Teilstrich ohne „0“, Zahlen
  //  waagrecht darunter, zu enge eine Zeile tiefer. Kein eigener Wert am Wandende (steht in der
  //  Gesamtlaengenkette). Die Ketten darunter ruecken um `dyUnten` nach, damit die Zahlen frei stehen.
  // Runde 4 (Felix 13.12.2026): die Kette der Ausgleichsbleche nur bis 1:30 (14.12.2026, vorher
  // 1:20) — bei kleineren Massstaeben (z. B. „Auf A3 einpassen“ 1:40) wird sie zu eng und entfaellt.
  const mitAusglKette = (o.masstab || A.masstab) <= AUSGLEICH_KETTE_BIS_MASSTAB;
  const bund = mitAusglKette ? ausgleichBundmass(w) : null;
  let dyUnten = 0;
  if (bund && bund.punkte_mm.length) {
    const yk = yb + A.ausgleich_kette_abstand;
    s += `<g class="pl-ausgleich-kette">${_bundH(X(bund.null_mm), bund.punkte_mm.map(X), yk, bund.werte_mm,
      F.mass, F.mass_text)}</g>`;
    dyUnten = ausgleichBundPlatz(bund, o.masstab || A.masstab);
  }
  const kette = bodenblechKette(w);
  if (kette.length) {
    const xs = [X(kette[0].x0_mm), ...kette.map((g) => X(g.x1_mm))];
    s += _ketteH(xs, yb + A.blech_kette_abstand + dyUnten, kette.map((g) => g.x1_mm - g.x0_mm), F.mass, F.mass_text);
  }
  s += _ketteH([X(0), X(L)], yb + A.gesamt_kette_abstand + dyUnten, [L], F.mass, F.mass_text);
  //  links: Gesamthoehe und Oeffnungshoehen
  const HK = _hketten(w, OPS.length > 0);
  s += _ketteV(X(0) - HK.gesamt, [Y(0), Y(H)], [H], F.mass, F.mass_text);
  //  K3: Hoehe der Ausgleichslage + Rest der Wand (zusaetzlich zur Gesamthoehe)
  if (AGL) {
    const u = AGL.unterkante_mm;
    s += `<g class="pl-ausgleichslage-kette">${_ketteV(X(0) - HK.ausgleich, [Y(0), Y(u), Y(H)],
      [u, H - u], F.mass, F.mass_text)}</g>`;
  }
  if (OPS.length) {
    const hs = [...new Set([0, H, ...OPS.flatMap((op) => [op.y0, op.y1])])].sort((a, b) => a - b);
    s += _ketteV(X(0) - HK.oeffnung, hs.map(Y), hs.slice(1).map((v, i) => v - hs[i]), F.oeffnung, F.oeffnung);
    //  oben: Lage der Oeffnungen (ab Wandanfang bis Ende der letzten Oeffnung)
    const bs = [...new Set([0, ...OPS.flatMap((op) => [op.x0, op.x1])])].sort((a, b) => a - b);
    s += _ketteH(bs.map(X), Y(H) - A.oeffnung_bkette_abstand, bs.slice(1).map((v, i) => v - bs[i]), F.oeffnung, F.oeffnung);
  }
  //  oben: Abstaende der Deckenanschlussachsen
  if (dcCols.length > 1) {
    const xs = dcCols.map((c) => c.x_mm);
    s += _ketteH(xs.map(X), Y(H) - A.decken_kette_abstand, xs.slice(1).map((v, i) => v - xs[i]), F.mass, F.mass_text);
  }

  // 11) Wandenden: Fugenstreifen, Fugen- und Bauteilbeschriftung
  const enden = w.anschluss_enden || {};
  const fugen = w.anschlussfugen || {};
  const yTop = Y(H) - A.fuge_text_abstand;
  /** Kopfbeschriftungen ueber der Wand (Fugen, Verzahnungen): `dir` +1 Text nach rechts. */
  const kopfText = [];
  // K5 (Felix 14.12.2026): an einem verzahnten Ende keine Fuge — auch wenn eine eingetragen ist.
  const vzEnde = verzahnteEnden(w);
  for (const seite of ["links", "rechts"]) {
    const e = enden[seite] || null;
    const fuge = vzEnde[seite] || (e && e.verzahnt) ? null
      : (e && e.fuge) || (fugen[seite] && fugen[seite] !== "keine" ? fugen[seite] : null);
    const xw = seite === "links" ? X(0) : X(L);
    const dir = seite === "links" ? -1 : 1;
    if (fuge === "brandschutz" || fuge === "stoss") {
      const fc = fuge === "brandschutz" ? F.fuge_brandschutz : F.fuge_stoss;
      const xa = seite === "links" ? xw - fb : xw;
      // K2: nur Schraffur, kein Rahmen
      s += _rect(xa, Y(H), fb, H * sc, { fill: F.papier });
      // T132 (Felix 21.12.2026, Korrektur): Winkel Seitenanschluss zuerst an die Wand (Rohbau): senkrechter
      // Schenkel buendig an der Aussenkante des Fugenstreifens, waagrechter Schenkel in Richtung Steinwand.
      // Gezeichnet NACH dem Weissgrund, VOR der Schraffur: die Mineralwolle umschliesst den Winkel.
      // Nur bei Brandschutzfuge (Ableitung: sembla-bom.js); kein Legendeneintrag.
      if (fuge === "brandschutz") {
        const sa = seitenanschlussWinkel(w).winkel.filter((p) => p.seite === seite);
        if (sa.length) s += `<g class="pl-seitenanschluss">${sa.map((p) => SYMBOL.seitenanschluss(
          xw + dir * (fb / 2 - 0.12), Y(p.z_mm), dir, sc)).join("")}</g>`;
      }
      s += _schraffur(xa, Y(H), fb, H * sc, fc, A.schraffur_abstand, fein);
      const txt = fuge === "brandschutz" ? "Fuge 15mm" : "Fuge 7,5mm";
      kopfText.push({ x: xw + dir * fb / 2, dir: -dir, text: txt, farbe: fc });
    }
    // K3/K4 (Felix 14.12.2026): angrenzendes Bauteil (SEMBLA-Wand nur mit Namen, Rohbau, Tür)
    // bzw. „FREIES WANDENDE“ — alle Anschlussarten aus Modul 1, s. `wandendeText`.
    const txt = wandendeText(e);
    if (txt) {
      // K2: mehr Luft zwischen Fugenstreifen und Text (gedreht: die Schrift liegt links der Grundlinie)
      const xt = seite === "links" ? X(0) - HK.bauteil + FS(ST.schrift.grund) * 0.8
        : X(L) + fb + A.bauteil_text_luft + FS(ST.schrift.grund) * VERSAL;
      s += _text(xt, Y(H / 2), txt, { anker: "middle", dreh: -90 });
    }
  }
  for (const v of vzText) kopfText.push({ x: v.x, dir: 1, text: v.text, farbe: F.verzahnung });
  // K3 (Felix 14.12.2026): keine ueberlappenden Kopfbeschriftungen — erst die Richtung umdrehen
  // (die linke Beschriftung nach links, die rechte nach rechts), reicht das nicht, eine Zeile hoeher.
  for (const k of kopfLayout(kopfText, FS(ST.schrift.grund))) {
    const yk = yTop - k.zeile * FS(ST.schrift.grund) * ST.schrift.zeile_faktor * 1.15;
    s += _linie(k.x, Y(H) - 1.5, k.x, yk - 0.6, k.farbe, fein)
      + _linie(k.x, yk - 0.6, k.x + k.dir * 1.8, yk - 0.6, k.farbe, fein)
      + _text(k.x + k.dir * 2.4, yk, k.text, { farbe: k.farbe, anker: k.dir > 0 ? "start" : "end" });
  }

  // 12) Achsleiste = Lochraster des unteren Spannblechs (K2, Felix 13.12.2026): je Blech erstes
  //     Loch `loch_erstes_mm` (61,5) von der Blechkante (Bauteilmass mittig im Raster), dann alle
  //     `grid_mm`; Nummern links ab 1 je Loch, damit Leiste und Blech in einer Flucht liegen.
  //     „|“ Spannachse (Schraube + Kopplungsmutter), „T“ mit Deckenanschluss, „○“ leeres Loch.
  //     Wo kein Blech liegt (Aussparung, [A-28]), gibt es kein Loch und keine Nummer.
  const loecher = achsleisteLoecher(w);
  const ya = yb + A.achsleiste_abstand + dyUnten, yn = yb + A.achsnr_abstand + dyUnten;
  let leiste = "";
  loecher.forEach((l, i) => {
    const x = X(l.x_mm);
    leiste += l.spann ? (l.decke ? SYMBOL.achseDecke(x, ya) : SYMBOL.achseSpann(x, ya)) : SYMBOL.achseLeer(x, ya);
    leiste += _text(x, yn, String(i + A.achsnummer_ab), { fs: FS(ST.schrift.achse), anker: "middle" });
  });
  s += `<g class="pl-achsleiste">${leiste}</g>`;
  return s;
}

/**
 * Loecher der Achsleiste (K2): Lochraster der unteren Spannbleche aus `bodenblechTeile` — je Blech
 * erstes Loch `loch_erstes_mm` von der Bauteilkante, dann alle `grid_mm`. Eine Spannachse sitzt
 * auf dem Loch, dessen Rasterfeld sie traegt. Ohne Blechdaten: die Rastermitten.
 * @returns {Array<{x_mm:number, spann:boolean, decke:boolean}>}
 */
export function achsleisteLoecher(w) {
  const G = w.grid_mm || 125, L = w.length_mm;
  const cols = w.tension_columns || [];
  const dcK = new Set((w.deckenanschlusspunkte || []).map((p) => p.k));
  const xs = [];
  const teile = bodenblechTeile(w);
  if (teile.length) {
    for (const t of teile) {
      const bt = Number.isFinite(+t.bauteil_mm) ? +t.bauteil_mm : +t.raster_mm;
      const kante = t.x0_mm + (t.raster_mm - bt) / 2;
      for (let h = kante + A.loch_erstes_mm; h < kante + bt - 1e-6; h += G) xs.push(h);
    }
  } else {
    const n = w.N_grid || Math.round(L / G);
    for (let k = 0; k < n; k++) xs.push((k + 0.5) * G);
  }
  return xs.map((x) => {
    const col = cols.find((c) => Math.abs(c.x_mm - x) < G / 2);
    return { x_mm: x, spann: !!col, decke: !!col && dcK.has(col.k) };
  });
}

// ------------------------------------------------------------------ Abdeckbleche (T81)
//
// Draufsicht der Abdeckblechreihe je Wand mit Schraubenpositionen ueber der obersten
// Steinreihe, Vorbereitungsliste, Zeichenerklaerung und Vorbereitungsschritten — nach Felix'
// „Darstellungsvorgabe final“ (16.12.2026, Runde 2; vorher „Mustervorlage V2“). NICHTS NEU GERECHNET: alles kommt aus `abdeckblechBelegung`
// (sembla-bom.js), derselben Ableitung wie die Stueckliste. Nur im Export (Option
// „Abdeckbleche“): neben der Wandansicht (Blatt wird breiter, Massstab bleibt) oder als eigene
// Seite je Wand.

const AB = ST.abdeckblech;

/** Exportoptionen „Abdeckbleche“ im Wandmontageplan. */
export const ABDECKBLECH_OPTIONEN = Object.freeze(["aus", "neben", "seite"]);
/** @param {any} v @returns {"aus"|"neben"|"seite"} */
export function normAbdeckblechOption(v) {
  return v === "neben" || v === "seite" ? v : "aus";
}

/** Vorbereitungsschritte (Wortlaut der Vorgabe; „\n“ = Umbruch, eingerueckt weiter). */
export const ABDECKBLECH_SCHRITTE = Object.freeze([
  "1. Blech nach Länge heraussuchen,\nNummer und Dreieck mit Edding aufzeichnen.",
  "2. Gipsfaserstreifen auf beiden Seiten einlegen.",
  "3. Schrauben an den grünen Positionen setzen,\nauf beiden Seiten gleich.",
  "4. Bleche in Reihenfolge der Nummern bereitlegen.",
]);

/** Kurztexte der Vorbereitungsliste je Hinweis. */
function _abHinweis(b) {
  if (b.hinweis === "kein_loch") return "Kein nutzbares Loch, nicht verschrauben";
  if (b.hinweis === "abstand") return abdeckblechHinweisText(b.hinweis, b.max_abstand_mm);
  return "";
}

/** Laengentext einer Zeile (Sonderzuschnitt: aus dem naechstgroesseren Standardblech). */
function _abLaenge(b) {
  return b.art === "sonder" || b.raster_mm !== b.std_mm
    ? `${b.raster_mm} mm (aus ${b.std_mm})` : `${b.raster_mm} mm`;
}

/** Dreieck (Spitze nach unten = zur Vorderseite) mit der Grundlinie bei y. */
function _abDreieck(x, y, a, farbe) {
  const h = a * 0.866;
  return `<polygon points="${_n(x)},${_n(y)} ${_n(x + a)},${_n(y)} ${_n(x + a / 2)},${_n(y + h)}" `
    + `fill="none" stroke="${farbe}" stroke-width="${_n(LW(ST.linie.mittel))}"/>`;
}

function _abSchraube(cx, cy) {
  return `<circle cx="${_n(cx)}" cy="${_n(cy)}" r="${_n(AB.schraube_r)}" fill="${AB.farbe_schraube}"/>`;
}
/** Freies Loch: kleiner grauer Kreis. */
function _abLoch(cx, cy) {
  return `<circle cx="${_n(cx)}" cy="${_n(cy)}" r="${_n(AB.loch_r)}" fill="none" stroke="${AB.farbe_loch}" `
    + `stroke-width="${_n(LW(ST.linie.fein))}"/>`;
}
/** Gesperrtes Loch: kleines rotes X, ohne Hintergrund. */
function _abKreuz(cx, cy) {
  const k = AB.kreuz, sw = LW(ST.linie.mittel);
  return _linie(cx - k, cy - k, cx + k, cy + k, AB.farbe_gesperrt, sw)
    + _linie(cx - k, cy + k, cx + k, cy - k, AB.farbe_gesperrt, sw);
}
/** Grosses Loch (Ø 11) als einfacher Kreis im Blattmassstab, ohne Achskreuz. */
function _abLochGross(cx, cy, sc) {
  return `<circle cx="${_n(cx)}" cy="${_n(cy)}" r="${_n(AB.loch_gross_d_mm / 2 * sc)}" fill="none" `
    + `stroke="${AB.farbe_loch_gross}" stroke-width="${_n(LW(ST.linie.fein))}"/>`;
}
/** Stein wie im Wandmontageplan (Fuellung i3/i2, Rand), Kimmstein schraffiert wie die Ausgleichslage. */
function _abStein(x, y, w, h, type, kimm) {
  let s = _rect(x, y, w, h, { fill: type === "i2" ? F.stein_i2 : F.stein_i3, stroke: F.stein_rand,
    sw: LW(ST.linie.mittel) });
  if (kimm) {
    s += _schraffur(x, y, w, h, F.ausgleichslage, A.schraffur_abstand, LW(ST.linie.mittel), -1)
      .replace(/<line /g, `<line stroke-opacity="${A.ausgleichslage_deckung}" `);
  }
  return s;
}
/** Nut im Stein: zwei feine Linien im Abstand `nut_abstand_mm` (Blattmassstab). */
function _abNut(x, y, h, sc) {
  const d = AB.nut_abstand_mm / 2 * sc, sw = LW(ST.linie.fein);
  return _linie(x - d, y, x - d, y + h, F.stein_rand, sw) + _linie(x + d, y, x + d, y + h, F.stein_rand, sw);
}

/** Zeilen der Zeichenerklaerung: [Symbol(x, yc), Text]. Zwei Spalten wie die Vorgabe. */
function _abLegende() {
  const q = 2.4;
  const quad = (fill, kimm) => (x, yc) => _abStein(x - q / 2, yc - q / 2, q, q, kimm ? "i3" : (fill === "i2" ? "i2" : "i3"), !!kimm);
  return [
    [
      [(x, yc) => _abSchraube(x, yc), "Schraube, Position in mm ab linkem Blechende"],
      [(x, yc) => _abKreuz(x, yc), "Loch gesperrt (kein Stein oder Steinstoß darunter)"],
      [(x, yc) => _abLoch(x, yc), "Loch bleibt frei"],
      [(x, yc) => _abDreieck(x - 1.2, yc - 0.9, 2.4, F.text), "Dreieck auf dem Blech zeigt zur Vorderseite"],
      [(x, yc) => _rect(x - 1.4, yc - 1.0, 2.8, 2.0, { fill: AB.farbe_kein_loch, stroke: AB.farbe_kein_loch_rand,
        sw: LW(ST.linie.mittel) }), "Blech ohne nutzbares Loch (keine Schraube)"],
    ],
    [
      [quad("i3"), "Stein i3 (375 mm)"],
      [quad("i2"), "Stein i2 (250 mm)"],
      [quad("i3", true), "Kimmstein (i3 hell, i2 dunkel)"],
      [(x, yc) => _linie(x - 0.35, yc - 1.2, x - 0.35, yc + 1.2, F.stein_rand, LW(ST.linie.fein))
        + _linie(x + 0.35, yc - 1.2, x + 0.35, yc + 1.2, F.stein_rand, LW(ST.linie.fein)), "Nut im Stein"],
    ],
  ];
}

/** Spaltenlagen von Zeichenerklaerung (2 Spalten) und Vorbereitung ab dem linken Rand. */
function _abUntenSpalten(tabB) {
  const fsL = FS(ST.schrift.klein);
  const leg = _abLegende();
  const tw = (z) => Math.max(...z.map((r) => _tb(r[1], fsL)));
  const symB = 6;
  const c2 = Math.max(tabB * 0.29, symB + tw(leg[0]) + 8);
  const c3 = Math.max(tabB * 0.55, c2 + symB + tw(leg[1]) + 10);
  const vb = Math.max(...ABDECKBLECH_SCHRITTE.flatMap((t) => t.split("\n")).map((t) => _tb(t, fsL))) + 3;
  return { c2, c3, ende: c3 + vb };
}

/** Breite der Zeichnung bzw. des ganzen Blocks bei Massstab 1:m (Papier-mm). */
function _abBreiten(w, m) {
  const zeich = (+w.length_mm || 0) / m;
  const tab = AB.tab_spalten.reduce((a, b) => a + b, 0);
  const unten = _abUntenSpalten(tab).ende;
  return { zeich, tab, block: Math.max(zeich, tab, unten) + 2 * AB.block_rand };
}

/**
 * Masse des Abdeckblech-Blocks einer Wand bei Massstab 1:m (ohne Zeichnen) oder null, wenn die
 * Wand keine Abdeckbleche hat (Spannblech oben, Altbundle).
 * @param {any} w @param {number} m @param {{breite?:number, weit?:boolean}} [p]
 */
export function abdeckblechBlockMasse(w, m, p = {}) {
  const blk = abdeckblechBlock(w, 0, 0, m, p);
  return blk ? { breite: blk.breite, hoehe: blk.hoehe } : null;
}

/**
 * Der Abdeckblech-Block einer Wand (T81 Runde 2, „Darstellungsvorgabe final“ Felix 16.12.2026):
 * Titel, Masskette der Blechlaengen, Nummer + Dreieck, Bleche (Kontur, Kantlinie, Loecher,
 * Schrauben), Positionen, oberste Steinreihe 1:1 aus dem Wandmontageplan mit Nuten,
 * Gesamtlaenge, „Vorderseite“, Vorbereitungsliste, Zeichenerklaerung und Vorbereitung.
 * Links oben bei (x, y), Massstab 1:m. `null` ohne Abdeckbleche. `breite` (optional) = Breite,
 * auf die der Block gestreckt wird (eigene Seite: das Zeichenfeld); die Zeichnung steht mittig.
 * @param {any} w Wandelement @param {number} x @param {number} y @param {number} m
 * @param {{nr?:number|null, name?:string, breite?:number, format?:string, weit?:boolean}} [p]
 *   `nr` = aktuelle Wandnummer, `format` = Blattformat im Untertitel (z. B. „A3“), `weit` = mehr
 *   Luft zwischen den Abschnitten (eigene Seite)
 * @returns {null|{svg:string, breite:number, hoehe:number, bleche:number, schrauben:number}}
 */
export function abdeckblechBlock(w, x, y, m, p = {}) {
  const bel = abdeckblechBelegung(w);
  if (!bel || !bel.bleche.length) return null;
  const nrW = p.nr ?? null;
  const name = p.name || w.name || "Wand";
  const sc = 1 / m;
  const br0 = _abBreiten(w, m);
  const blockB = Math.max(br0.block, +p.breite || 0);
  const innenB = blockB - 2 * AB.block_rand;
  const fsG = FS(ST.schrift.grund), fsP = FS(AB.pos_fs), fsK = FS(AB.klein_fs), fsL = FS(ST.schrift.klein);
  const xl = x + AB.block_rand;                                   // linker Rand des Inhalts
  const xw = xl + Math.max(0, (innenB - br0.zeich) / 2);          // Wand links (Zeichnung mittig)
  const xr = xw + br0.zeich;
  const X = (v) => xw + v * sc;
  let s = `<g class="pl-abdeckbleche">`;

  // Titel und Untertitel
  let yy = y + FS(AB.titel_fs) * 0.9 + 1;
  s += _text(xl, yy, `${name} · Abdeckbleche Deckenanschluss`, { fett: true, fs: FS(AB.titel_fs) });
  yy += fsG * 1.6;
  s += _text(xl, yy, `Wandlänge ${_mm(w.length_mm)} mm · ${bel.bleche.length} Bleche · `
    + `${bel.schrauben_gesamt} Schrauben (beide Seiten) · Maßstab 1:${m}` + (p.format ? ` · ${p.format}` : ""),
  { farbe: AB.farbe_seite_grau });
  const luft = p.weit ? AB.seite_luft : [0, AB.abschnitt_luft, AB.abschnitt_luft];
  yy = y + AB.kopf_h + luft[0];

  // Masskette der Blechlaengen UEBER den Blechen (Auslassungen grau dazwischen)
  const yK = yy + AB.kette_h / 2;
  {
    let lauf = [];
    const zeichne = () => {
      if (!lauf.length) return;
      const xs = [X(lauf[0].x0_mm), ...lauf.map((b) => X(b.x1_mm))];
      s += _ketteH(xs, yK, lauf.map((b) => b.raster_mm), F.mass, F.mass_text);
      lauf = [];
    };
    for (const b of bel.bleche) {
      if (lauf.length && Math.abs(lauf[lauf.length - 1].x1_mm - b.x0_mm) > 0.5) zeichne();
      lauf.push(b);
    }
    zeichne();
    for (const l of bel.luecken) {
      s += _ketteH([X(l.x0_mm), X(l.x1_mm)], yK, [l.laenge_mm], AB.farbe_auslassung_text, AB.farbe_auslassung_text);
    }
  }
  yy += AB.kette_h;

  // Nummer + Dreieck UEBER dem Blech, dann die Bleche
  const yNr = yy + AB.nr_h - 1.0;
  yy += AB.nr_h;
  const T = (+w.thickness_mm > 0 ? +w.thickness_mm : AB.tiefe_mm);
  const hS = T * sc, yS = yy;
  const yLo = yS + AB.kante_mm / 2 * sc, yLu = yS + hS - AB.kante_mm / 2 * sc;
  const yPos = yS + hS + 0.9 + fsP * 0.9;                         // Grundlinie der Positionszahlen
  const yR = yS + hS + AB.pos_h;                                  // Oberkante Steinreihe
  const G = w.grid_mm || 125;
  const gruen = [];                                               // gruene Linien (ueber den Steinen)
  for (const b of bel.bleche) {
    const a = X(b.x0_mm), e = X(b.x1_mm), bw = e - a;
    const rot = b.hinweis === "kein_loch";
    s += _rect(a, yS, bw, hS, { fill: rot ? AB.farbe_kein_loch : "none",
      stroke: rot ? AB.farbe_kein_loch_rand : AB.farbe_blech_rand, sw: LW(ST.linie.mittel) });
    // feine Kantlinie 15 mm vom Rand (beide Randstreifen)
    const sk = LW(ST.linie.fein), fk = rot ? AB.farbe_kein_loch_rand : AB.farbe_blech_rand;
    s += _linie(a, yS + AB.kante_mm * sc, e, yS + AB.kante_mm * sc, fk, sk)
      + _linie(a, yS + hS - AB.kante_mm * sc, e, yS + hS - AB.kante_mm * sc, fk, sk);
    // grosse Loecher (Ø 11) in der Mitte, Raster des Spannblechs
    for (let q = A.loch_erstes_mm; q < b.raster_mm - 1; q += G) s += _abLochGross(a + q * sc, yS + hS / 2, sc);
    // kleine Loecher beider Randstreifen
    for (const l of b.loecher) {
      const cx = a + l.pos_mm * sc;
      for (const cy of [yLo, yLu]) {
        if (l.schraube) s += _abSchraube(cx, cy);
        else if (l.status === "nut") s += _abLoch(cx, cy);
        else s += _abKreuz(cx, cy);
      }
      if (l.schraube) {
        s += _text(cx, yPos, String(l.pos_mm), { anker: "middle", fs: fsP, fett: true, farbe: AB.farbe_schraube });
        gruen.push(cx);
      }
    }
    // Nummer + Dreieck zur Vorderseite, ueber dem Blech
    const nrT = abdeckblechNummer(nrW, b.nr);
    let fsN = FS(AB.nr_fs);
    const dA = () => fsN * 0.75;
    const breiteNr = () => _tb(nrT, fsN, true) + 0.8 + dA();
    while (breiteNr() > bw - 0.6 && fsN > FS(AB.klein_fs)) fsN -= pt(0.5);
    const xt = (a + e) / 2 - breiteNr() / 2;
    s += _text(xt, yNr, nrT, { fett: true, fs: fsN, farbe: rot ? AB.farbe_rot : F.text });
    s += _abDreieck(xt + _tb(nrT, fsN, true) + 0.8, yNr - fsN * 0.62, dA(), F.text);
  }

  // Oberste Steinreihe 1:1 aus dem Wandmontageplan, Nuten als zwei feine Linien
  const reihe = abdeckblechSteinreihe(w);
  const hR = reihe.length ? Math.max(...reihe.map((r) => r.hoehe_mm)) * sc : 200 * sc;
  let steine = `<g class="pl-ab-steine">`;
  for (const r of reihe) {
    const h = r.hoehe_mm * sc;
    steine += _abStein(X(r.x0), yR, (r.x1 - r.x0) * sc, h, r.type, r.kimm);
    for (const xn of r.nuten) steine += _abNut(X(xn), yR, h, sc);
  }
  s += steine + `</g>`;
  // gruene Linie: Blechunterkante → Positionszahl, darunter weiter in die Nut der Steinreihe
  const swG = LW(ST.linie.mittel);
  for (const cx of gruen) {
    s += _linie(cx, yS + hS, cx, yPos - fsP * 0.85, AB.farbe_schraube, swG)
      + _linie(cx, yPos + 0.5, cx, yR + hR * AB.nut_tief, AB.farbe_schraube, swG);
  }
  yy = yR + hR;

  // Gesamtlaenge unter der Steinreihe, darunter „Vorderseite“ grau
  const yG = yy + AB.gesamt_h;
  s += _ketteH([xw, xr], yG, [+w.length_mm || 0], F.mass, F.mass_text);
  yy = yG + AB.gesamt_h / 2;
  s += _text((xw + xr) / 2, yy + fsG * 1.2, "Vorderseite", { anker: "middle", farbe: AB.farbe_seite_grau });
  yy += AB.vorderseite_h + luft[1];

  // Vorbereitungsliste (Spalten auf die Blockbreite gestreckt)
  const sp0 = AB.tab_spalten, sum0 = sp0.reduce((a, b) => a + b, 0);
  const f = Math.max(1, innenB / sum0);
  const sp = sp0.map((v) => v * f), tabB = sum0 * f;
  const sx = [xl];
  for (const v of sp) sx.push(sx[sx.length - 1] + v);
  s += _text(xl, yy, "Vorbereitungsliste", { fett: true });
  yy += AB.tab_kopf * 0.4;
  const kopf = ["Blech", "Länge", "Schrauben je Seite", "Position ab linkem Ende (mm)", "Schrauben gesamt", "Hinweis"];
  const yKopf = yy + AB.tab_zeile * 0.7;
  kopf.forEach((t, i) => { s += _text(sx[i], yKopf, t, { fs: fsL, fett: true, farbe: AB.farbe_seite_grau }); });
  yy += AB.tab_zeile;
  s += _linie(xl, yy, xl + tabB, yy, F.text, LW(ST.linie.mittel));
  for (const b of bel.bleche) {
    const rot = b.hinweis === "kein_loch", farbe = rot ? AB.farbe_rot : F.text_tabelle;
    const yz = yy + AB.tab_zeile * 0.66;
    const zellen = [abdeckblechNummer(nrW, b.nr), _abLaenge(b), String(b.je_seite),
      b.schrauben_mm.length ? b.schrauben_mm.join(" / ") : "·", String(b.gesamt), _abHinweis(b)];
    zellen.forEach((t, i) => {
      let fz = fsG;
      const fett = !rot && (i === 0 || i === 3);
      const max = sp[i] - 1.5;
      if (_tb(t, fz, fett) > max) fz = Math.max(fsK, fz * max / _tb(t, fz, fett));
      // Abstand > 375 mm: nur die Hinweiszelle rot (das Blech wird verschraubt, nur prüfen)
      const fzz = !rot && i === 5 && b.hinweis === "abstand" ? AB.farbe_rot : farbe;
      s += _text(sx[i], yz, t, { fs: fz, fett, farbe: fzz });
    });
    yy += AB.tab_zeile;
    s += _linie(xl, yy, xl + tabB, yy, AB.farbe_linie, LW(ST.linie.fein));
  }
  s += _text(sx[0], yy + AB.tab_zeile * 0.66, "Summe", { fett: true });
  s += _text(sx[4], yy + AB.tab_zeile * 0.66, String(bel.schrauben_gesamt), { fett: true });
  yy += AB.tab_zeile + luft[2];

  // Zeichenerklaerung (zwei Spalten) und Vorbereitung
  const us = _abUntenSpalten(tabB);
  const xV = xl + us.c3;
  s += _text(xl, yy + fsG, "Zeichenerklärung", { fett: true });
  s += _text(xV, yy + fsG, "Vorbereitung", { fett: true });
  const yl = yy + fsG * 1.6 + AB.legende_zeile * 0.7;
  const leg = _abLegende();
  let zeilenMax = 0;
  leg.forEach((spalte, si) => {
    const xs = xl + (si ? us.c2 : 0);
    spalte.forEach(([sym, t], i) => {
      const yc = yl + i * AB.legende_zeile;
      s += sym(xs + 2, yc) + _text(xs + 6, yc + fsL * 0.36, t, { fs: fsL });
    });
    zeilenMax = Math.max(zeilenMax, spalte.length);
  });
  let iz = 0;
  for (const t of ABDECKBLECH_SCHRITTE) {
    t.split("\n").forEach((z, j) => {
      s += _text(xV + (j ? 2.2 : 0), yl + iz * AB.legende_zeile * 0.8 + fsL * 0.36, z, { fs: fsL });
      iz++;
    });
  }
  zeilenMax = Math.max(zeilenMax, Math.ceil(iz * 0.8));
  yy = yl + (zeilenMax - 1) * AB.legende_zeile + 3;
  s += "</g>";
  return { svg: s, breite: blockB, hoehe: yy - y, bleche: bel.bleche.length,
    schrauben: bel.schrauben_gesamt };
}

/**
 * Eigene Seite „Abdeckbleche“ je Wand (Exportoption c, T81 Runde 2): A3 quer, 1:20 wie der
 * Wandmontageplan, Wand mittig. Ueber `wand_a3_max_mm` (7.500 mm) Wandlaenge wird das Blatt
 * verbreitert wie beim Wandmontageplan; mit „Auf A3 einpassen“ gilt der kleinste passende
 * Massstab. Schriftfeld unten rechts. `null` ohne Abdeckbleche.
 * @param {any} w @param {{name?:string, nr?:number|null, geschoss_kuerzel?:string,
 *   kopf?:Record<string,any>, datum?:string, einpassen?:boolean, blatt?:string, logo?:string}} [p]
 */
export function abdeckblechSeite(w, p = {}) {
  const kopf = p.kopf || {};
  const name = p.name || w.name || "Wand";
  const fx = B.rand_links, fy = B.rand_oben;
  const feldB = B.breite_a3 - B.rand_links - B.rand_rechts;
  const L = +w.length_mm || 0;
  const feldH = B.hoehe - B.rand_oben - B.rand_unten - B.unten_h - B.unten_luecke;
  const kandidaten = p.einpassen ? [AB.masstab_seite[0], ...A.einpass_masstaebe] : AB.masstab_seite;
  const passt = (m) => {
    const mm = abdeckblechBlockMasse(w, m, { weit: true });
    return !!mm && L / m <= AB.wand_a3_max_mm / AB.masstab_seite[0] + 0.05 && mm.breite <= feldB + 0.05;
  };
  const masstab = kandidaten.find(passt) ?? kandidaten[kandidaten.length - 1];
  // Luft zwischen den Abschnitten nur, solange die Seite dadurch nicht hoeher als A3 wird
  const mW = abdeckblechBlockMasse(w, masstab, { weit: true });
  if (!mW) return null;
  const weit = mW.hoehe + 2 + 4 <= feldH + 0.05;
  const masse0 = weit ? mW : abdeckblechBlockMasse(w, masstab);
  if (!masse0) return null;
  // Verbreitern wie beim Wandmontageplan: um das, was die Wand ueber 7.500 mm (bei 1:20) braucht
  const mehrB = Math.max(0, L / masstab - AB.wand_a3_max_mm / AB.masstab_seite[0], masse0.breite - feldB);
  const breite = Math.max(B.breite_a3, Math.ceil(B.breite_a3 + mehrB - 0.05));
  const hoehe = Math.max(B.hoehe, Math.ceil(masse0.hoehe + B.rand_oben + B.rand_unten + B.unten_h + B.unten_luecke + 4 - 0.05));
  const fw = breite - B.rand_links - B.rand_rechts;
  const fh = hoehe - B.rand_oben - B.rand_unten - B.unten_h - B.unten_luecke;
  const istA3 = breite === B.breite_a3 && hoehe === B.hoehe;
  let s = _rect(0, 0, breite, hoehe, { fill: F.papier });
  s += _rahmen(fx, fy, fw, fh);
  const blk = abdeckblechBlock(w, fx, fy + 2, masstab, { nr: p.nr, name, breite: fw, weit,
    format: istA3 ? "A3" : "A3 verlängert" });
  if (blk) s += blk.svg;
  const uy = fy + fh + B.unten_luecke;
  const wa = wandart(w);
  const gk = p.geschoss_kuerzel || "";
  s += _schriftfeld(breite - B.rand_rechts - B.schriftfeld_b, uy, {
    bauvorhaben: kopf.bauvorhaben || kopf.name || "", bauherr: kopf.bauherr || "",
    planverfasser: kopf.planverfasser || "", logo: kopf.logo || p.logo || null,
    plantitel: name, wandart: wa,
    planinhalt: "Abdeckbleche – Draufsicht", plan_nr: planNummer(kopf, gk, p.nr ?? null, name),
    index: kopf.index || "", blatt: p.blatt || "1/1",
    blattformat: istA3 ? "DIN A3 420 × 297 mm" : `A3 verlängert ${breite} × ${hoehe} mm`,
    projekt_nr: kopf.projekt_nr || "", masstab: `1:${masstab}`,
    datum: kopf.datum || p.datum || planDatum(), gez: kopf.gez || "", freigabe: kopf.freigabe || "",
  });
  return { art: "abdeckblech", titel: `Abdeckbleche · ${name}`, inhalt: s,
    format: istA3 ? "a3" : "a3-lang",
    papier_mm: { w: breite, h: hoehe }, rand_mm: 0, blatt_mm: { w: breite, h: hoehe }, masstab, warnungen: [] };
}

// ------------------------------------------------------------------ Wandmontageplan

/**
 * Das Blatt „Wandmontageplan – Ansicht“ einer Wand.
 * @param {any} w Wandelement (lesende Sicht, ggf. mit `anschluss_enden`)
 * @param {{name?:string, nr?:number|null, geschoss_kuerzel?:string, kopf?:Record<string,any>,
 *   datum?:string, verzahnung_partner?:Map<number,string>, stangen_laengen_mm?:number[],
 *   einpassen?:boolean}} p  `einpassen`: Backup-Option „Auf A3 einpassen“ (Felix 12.12.2026) —
 *   statt 1:20 mit Ueberlaenge der kleinste Massstab aus `PLANSTIL.ansicht.einpass_masstaebe`, mit
 *   dem die Wand auf DIN A3 passt; er steht im Schriftfeld.
 * @returns {{art:"wand", titel:string, inhalt:string, format:string, papier_mm:{w:number,h:number},
 *   rand_mm:number, blatt_mm:{w:number,h:number}, warnungen:string[]}}
 */
export function wandmontageplanSeite(w, p = {}) {
  const kopf = p.kopf || {};
  const name = p.name || w.name || "Wand";
  const R = ansichtRand(w);
  // Zeichenfeld bei A3: Breite 420 − Raender − Stueckliste − Luecke
  const feldA3 = B.breite_a3 - B.rand_links - B.rand_rechts - B.stueckliste_b - B.luecke;
  const feldH0 = B.hoehe - B.rand_oben - B.rand_unten - B.unten_h - B.unten_luecke;   // 221,8
  // T81 Exportoption „Abdeckbleche“ = „neben“: der Block steht rechts neben der Wandansicht im
  // Zeichenfeld, im SELBEN Massstab; das Blatt wird dafuer breiter (wie „A3 verlaengert“).
  const mitAb = normAbdeckblechOption(p.abdeckbleche) === "neben";
  const abMasse = (m) => (mitAb ? abdeckblechBlockMasse(w, m) : null);
  const abPlatz = (m) => { const mm = abMasse(m); return mm ? mm.breite + AB.luft : 0; };
  let masstab = A.masstab;
  if (p.einpassen) {
    const passtWand = (m) => w.length_mm / m + R.links + R.rechts <= feldA3 + 0.05
      && w.height_mm / m + R.oben + R.unten + B.kopf_h <= feldH0 + 0.05;
    const passt = (m) => passtWand(m) && w.length_mm / m + R.links + R.rechts + abPlatz(m) <= feldA3 + 0.05
      && (!abMasse(m) || abMasse(m).hoehe + B.kopf_h <= feldH0 + 0.05);
    // T81: passt die Wand MIT dem Abdeckblech-Block auf kein A3, gilt der Massstab, mit dem die
    // Wand allein passt, und das Blatt wird um den Block breiter (die Wand wird nie kleiner
    // gerechnet, nur weil der Block daneben steht).
    masstab = A.einpass_masstaebe.find(passt) || A.einpass_masstaebe.find(passtWand)
      || A.einpass_masstaebe[A.einpass_masstaebe.length - 1];
  }
  const sc = 1 / masstab;
  const wb = w.length_mm * sc, wh = w.height_mm * sc;
  const ab = abMasse(masstab);
  const abB = ab ? ab.breite + AB.luft : 0;
  const bedarfB = wb + R.links + R.rechts + abB;
  const breite = Math.max(B.breite_a3, Math.ceil(B.breite_a3 + Math.max(0, bedarfB - feldA3) - 0.05));
  const bedarfH = Math.max(wh + R.oben + R.unten, ab ? ab.hoehe + 2 : 0) + B.kopf_h;
  const zuHochWand = Math.max(0, Math.ceil(bedarfH - feldH0));
  // Runde 4: die Stueckliste schneidet nie ab — erst enger, sonst waechst das Blatt nach unten.
  const slPlatz = stuecklistePlatz(w, feldH0 + zuHochWand);
  const zuHoch = zuHochWand + slPlatz.mehr_mm;
  const hoehe = B.hoehe + zuHoch;
  const warnungen = [];
  if (zuHochWand) warnungen.push(`${name}: die Wand ist für die A3-Höhe bei 1:${masstab} zu hoch — `
    + `das Blatt wurde auf ${hoehe} mm Höhe verlängert.`);
  if (slPlatz.mehr_mm) warnungen.push(`${name}: die Stückliste passt nicht auf die A3-Höhe — `
    + `das Blatt wurde auf ${hoehe} mm Höhe verlängert.`);

  const fx = B.rand_links, fy = B.rand_oben;
  const fw = breite - B.rand_links - B.rand_rechts - B.stueckliste_b - B.luecke;
  const fh = hoehe - B.rand_oben - B.rand_unten - B.unten_h - B.unten_luecke;
  const sx = fx + fw + B.luecke;
  const uy = fy + fh + B.unten_luecke;

  let s = _rect(0, 0, breite, hoehe, { fill: F.papier });
  // Zeichenfeld mit Kopfzeile
  s += _rahmen(fx, fy, fw, fh) + _linie(fx, fy + B.kopf_h, fx + fw, fy + B.kopf_h, F.rahmen, LW(ST.linie.rahmen));
  const wa = wandart(w);
  const kopfz = `${name} • ${_mm(w.length_mm)} x ${_mm(w.height_mm)}mm`;
  let kx = fx + 2.7;
  s += _text(kx, fy + 5.0, kopfz, { fett: true });
  kx += _tb(kopfz, FS(ST.schrift.grund), true) + 6;
  s += _text(kx, fy + 5.0, wa, { fett: true });
  kx += _tb(wa, FS(ST.schrift.grund), true) + 12;
  s += _text(Math.max(kx, fx + fw * 0.55), fy + 5.0, "Ansicht: Vorderseite*", { fett: true });
  // Wand: waagrecht mittig im Zeichenfeld, Unterkante fest ueber den unteren Ketten (mit
  // Abdeckblech-Block: mittig im Feld links davon)
  const fwW = fw - abB;
  const x0 = fx + R.links + Math.max(0, (fwW - (wb + R.links + R.rechts)) / 2);
  // senkrecht mittig: der Block aus oberem Rand, Wand und unteren Ketten sitzt in der Mitte
  // des Zeichenfelds (bei einer 3-m-Wand auf A3 fuellt er es genau aus)
  const frei = Math.max(0, fh - B.kopf_h - (R.oben + wh + R.unten));
  const yb = fy + B.kopf_h + frei / 2 + R.oben + wh;
  s += wandAnsichtSvg(w, x0, yb, { verzahnung_partner: p.verzahnung_partner, stangen_laengen_mm: p.stangen_laengen_mm,
    masstab });

  if (ab) {
    const xa = fx + fwW;
    s += _linie(xa, fy + B.kopf_h, xa, fy + fh, F.rahmen, LW(ST.linie.fein));
    const blk = abdeckblechBlock(w, xa + AB.luft / 2, fy + B.kopf_h + 2, masstab, { nr: p.nr ?? null, name });
    if (blk) s += blk.svg;
  }

  // Stueckliste
  s += _stueckliste(sx, fy, fh, w, p.stangen_laengen_mm, slPlatz.kompakt);

  // Untere Reihe: Legende, Hinweise, Schriftfeld — beide Kaesten mit Ueberschrift im Feld und
  // gleichem Innenabstand oben wie links (K2, Felix 13.12.2026)
  const lgx = fx - 0.2;
  let lg = _rahmen(lgx, uy, B.legende_b, B.unten_h);
  const kt = _kastenTitel(lgx, uy, KASTEN_TITEL.legende);
  lg += kt.svg;
  const zeile = 5.4, symX = lgx + B.kasten_innen + 0.5, txX = fx + 8.8;
  const lzeilen = [
    { sym: (y) => SYMBOL.achseLeer(symX, y), t: "Achse ohne Spannelement" },
    { sym: (y) => SYMBOL.achseSpann(symX, y), t: "Achse mit Spannelement" },
    { sym: (y) => SYMBOL.achseDecke(symX, y), t: "Achse mit Spannelement und Deckenanschluss" },
  ];
  // Winkel Seitenanschluss: seit K2 nicht gezeichnet → kein Legendeneintrag
  lzeilen.forEach((z, i) => {
    const yy = kt.weiter + i * zeile;
    lg += z.sym(yy - SY.achse_h + 0.4) + _text(txX, yy, z.t);
  });
  const ySt = kt.weiter + lzeilen.length * zeile + 1.6;
  lg += _text(lgx + B.kasten_innen, ySt, "*") + _text(txX, ySt,
    "Pfeil im Positionsplan kennzeichnet die Blickrichtung und somit die Vorderseite");
  s += lg;
  const hk = _hinweiskasten(lgx + B.legende_b + B.kasten_luecke + 0.5, uy, B.hinweise_b, B.unten_h,
    hinweiseText("wand", kopf.hinweise, w), KASTEN_TITEL.hinweise);
  s += hk.svg;
  if (hk.abgeschnitten) warnungen.push(`${name}: der Hinweistext passt nicht in den Kasten „Hinweise“ — er ist abgeschnitten.`);
  const sfx = breite - B.rand_rechts - B.schriftfeld_b;
  const gk = p.geschoss_kuerzel || "";
  s += _schriftfeld(sfx, uy, {
    bauvorhaben: kopf.bauvorhaben || kopf.name || "", bauherr: kopf.bauherr || "",
    planverfasser: kopf.planverfasser || "", logo: kopf.logo || p.logo || null,
    plantitel: name, wandart: wa,
    planinhalt: "Wandmontageplan – Ansicht", plan_nr: planNummer(kopf, gk, p.nr ?? null, name),
    index: kopf.index || "", blatt: p.blatt || "1/1",
    blattformat: breite === B.breite_a3 && hoehe === B.hoehe ? "DIN A3 420 × 297 mm"
      : `A3 verlängert ${breite} × ${hoehe} mm`,
    projekt_nr: kopf.projekt_nr || "", masstab: `1:${masstab}`,
    datum: kopf.datum || p.datum || planDatum(), gez: kopf.gez || "", freigabe: kopf.freigabe || "",
  });
  return { art: "wand", titel: `Wandmontageplan – Ansicht · ${name}`, inhalt: s,
    format: breite === B.breite_a3 ? "a3" : "a3-lang", papier_mm: { w: breite, h: hoehe }, rand_mm: 0,
    blatt_mm: { w: breite, h: hoehe }, masstab, warnungen };
}

// ------------------------------------------------------------------ Positionsplan

/** Positionsplan-Raster (A3 quer), ausgemessen aus der Leer-Vorlage. */
const PP = Object.freeze({ fx: 20.0, fy: 10.0, fw: 390.8, fh: 222.1, kopf: 7.3,
  uy: 237.1, uh: 50.1, lb: 131.0, hx: 156.4, hb: 70.6, rand: 8 });

/** Anschlussfugen-Streifen im Positionsplan (Papier-mm, T106 v3): Tiefe in Wandlaengsrichtung, beide Arten gleich. */
const PP_FUGE_T = 0.4;
/** Wandkontur / F30-Schraffur nur im Positionsplan (Papier-mm, T106 v3). */
const PP_KONTUR = 0.13, PP_SCHRAFFUR_SW = 0.06;

/** Wand laeuft in Plan-x-Richtung? */
function _ppLaengsX(w) {
  const r = w.rechteck;
  return w.richtung ? w.richtung === "x" : (r.x_max - r.x_min) >= (r.y_max - r.y_min);
}

function _blase(cx, cy, nr, f30) {
  const r = SY.blase_r, fs = SY.blase_fs * 25.4 / 72;
  return `<circle cx="${_n(cx)}" cy="${_n(cy)}" r="${_n(r)}" fill="${f30 ? F.pp_blase : F.pp_blase_f0}" `
    + `stroke="${F.pp_blase}" stroke-width="${_n(LW(ST.linie.mittel))}"/>`
    + _text(cx, cy + fs * 0.36, nr, { fs, fett: true, anker: "middle", farbe: f30 ? F.pp_blase_f0 : F.pp_blase });
}
function _pfeil(x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1, l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l;
  const sp = SY.pfeil_spitze, bx = x2 - ux * sp, by = y2 - uy * sp;
  return _linie(x1, y1, bx, by, F.pp_blase, LW(ST.linie.mittel))
    + `<polygon points="${_n(x2)},${_n(y2)} ${_n(bx - uy * sp * 0.45)},${_n(by + ux * sp * 0.45)} `
    + `${_n(bx + uy * sp * 0.45)},${_n(by - ux * sp * 0.45)}" fill="${F.pp_blase}"/>`;
}

/**
 * Gruene Verzahnungsmarke (K2, Felix 13.12.2026): das Kreuzungsfeld der beiden Wandrechtecke und
 * je Seite, auf der eine der Waende weiterlaeuft, ein Schenkel von der Dicke des Feldes und der
 * Laenge Wanddicke × `verzahnung_arm` (hoechstens bis zum Wandende). Ecke → L, T-Stoss → T,
 * Kreuzung → +. Gleiche Einheiten wie die Rechtecke.
 * @param {{x_min:number,x_max:number,y_min:number,y_max:number}} ra
 * @param {{x_min:number,x_max:number,y_min:number,y_max:number}} rb
 * @returns {Array<{x0:number,y0:number,x1:number,y1:number}>} leer ohne Ueberlappung
 */
export function verzahnungsMarke(ra, rb) {
  const ix0 = Math.max(ra.x_min, rb.x_min), ix1 = Math.min(ra.x_max, rb.x_max);
  const iy0 = Math.max(ra.y_min, rb.y_min), iy1 = Math.min(ra.y_max, rb.y_max);
  if (!(ix1 > ix0 && iy1 > iy0)) return [];
  const f = SY.verzahnung_arm, eps = 1e-6, dx = ix1 - ix0, dy = iy1 - iy0;
  const out = [{ x0: ix0, y0: iy0, x1: ix1, y1: iy1 }];
  const quer = (r, a, b, lo, hi) => r[lo] <= a + eps && r[hi] >= b - eps;   // deckt das Feld quer ab
  let l = ix0, rr = ix1, o = iy0, u = iy1;
  for (const r of [ra, rb]) {
    if (quer(r, iy0, iy1, "y_min", "y_max")) {
      if (r.x_min < ix0 - eps) l = Math.min(l, Math.max(r.x_min, ix0 - dy * f));
      if (r.x_max > ix1 + eps) rr = Math.max(rr, Math.min(r.x_max, ix1 + dy * f));
    }
    if (quer(r, ix0, ix1, "x_min", "x_max")) {
      if (r.y_min < iy0 - eps) o = Math.min(o, Math.max(r.y_min, iy0 - dx * f));
      if (r.y_max > iy1 + eps) u = Math.max(u, Math.min(r.y_max, iy1 + dx * f));
    }
  }
  if (l < ix0) out.push({ x0: l, y0: iy0, x1: ix0, y1: iy1 });
  if (rr > ix1) out.push({ x0: ix1, y0: iy0, x1: rr, y1: iy1 });
  if (o < iy0) out.push({ x0: ix0, y0: o, x1: ix1, y1: iy0 });
  if (u > iy1) out.push({ x0: ix0, y0: iy1, x1: ix1, y1: u });
  return out;
}

/**
 * Das Blatt „Positionsplan – Grundriss“ eines Geschosses aus `lageplanDaten()`.
 * @param {any} daten Ergebnis von `lageplanDaten()`
 * @param {{kopf?:Record<string,any>, geschoss_kuerzel?:string, datum?:string,
 *   transparenz?:number}} p
 */
export function positionsplanSeite(daten, p = {}) {
  const kopf = p.kopf || {}, W = B.breite_a3, H = B.hoehe;
  const gk = p.geschoss_kuerzel || (daten.geschoss && daten.geschoss.name) || "";
  const titel = `Positionsplan ${gk}`.trim();
  const waende = (daten.waende || []).filter((w) => w.rechteck);
  const warnungen = [];
  let s = _rect(0, 0, W, H, { fill: F.papier });

  // Zeichenfeld (unter der Kopfzeile)
  const zx = PP.fx, zy = PP.fy + PP.kopf, zw = PP.fw, zh = PP.fh - PP.kopf;
  const rand = PP.rand + SY.blase_abstand + 2 * SY.blase_r + SY.pfeil_l;
  let ext = null;
  for (const w of waende) {
    const r = w.rechteck;
    ext = ext ? { x0: Math.min(ext.x0, r.x_min), y0: Math.min(ext.y0, r.y_min), x1: Math.max(ext.x1, r.x_max),
      y1: Math.max(ext.y1, r.y_max) } : { x0: r.x_min, y0: r.y_min, x1: r.x_max, y1: r.y_max };
  }
  if (!ext) ext = { x0: 0, y0: 0, x1: 1000, y1: 1000 };
  const bw = Math.max(125, ext.x1 - ext.x0), bh = Math.max(125, ext.y1 - ext.y0);
  const bedarf = Math.max(bw / (zw - 2 * rand), bh / (zh - 2 * rand));
  // Nicht massstabsgerecht (Vorlage): eingepasst, aber nie groesser als `pp_masstab_min`.
  const m = Math.max(ST.ansicht.pp_masstab_min, Math.ceil(bedarf));
  const ox = zx + (zw - bw / m) / 2 - ext.x0 / m, oy = zy + (zh - bh / m) / 2 - ext.y0 / m;
  const X = (v) => ox + v / m, Y = (v) => oy + v / m;

  s += `<clipPath id="pl-pp-feld"><rect x="${_n(zx)}" y="${_n(zy)}" width="${_n(zw)}" height="${_n(zh)}"/></clipPath>`;
  let z = "";
  // Planhintergrund ([N-9]) — wie im Lageplan, nur wenn kalibriert und gesetzt
  const hg = daten.hintergrund;
  const tr = Number.isFinite(p.transparenz) ? /** @type {number} */ (p.transparenz) : lpStandard().transparenz;
  if (hg && hg.status === "gesetzt" && hg.url && tr < 100) {
    z += `<image href="${_esc(hg.url)}" x="${_n(X(hg.x))}" y="${_n(Y(hg.y))}" width="${_n(hg.breite / m)}" `
      + `height="${_n(hg.hoehe / m)}" preserveAspectRatio="none" opacity="${_n((100 - tr) / 100)}"/>`;
  }
  // Waende
  for (const w of waende) {
    const r = w.rechteck, x = X(r.x_min), y = Y(r.y_min), ww = (r.x_max - r.x_min) / m, hh = (r.y_max - r.y_min) / m;
    z += _rect(x, y, ww, hh, { fill: F.pp_wand });
    if (normBrandklasse(w.brandklasse) === "F30") {
      z += _schraffur(x, y, ww, hh, F.pp_schraffur, Math.max(0.6, Math.min(ww, hh) * 0.9), PP_SCHRAFFUR_SW);
    }
    z += _rect(x, y, ww, hh, { stroke: F.pp_wand_rand, sw: PP_KONTUR });
  }
  // Verzahnungen: gruene Marke, die der Geometrie folgt (K2, Felix 13.12.2026) — T-Stoss als
  // gruenes T, Ecke als gruenes L (`verzahnungsMarke`)
  for (const v of (daten.verzahnungen || [])) {
    const a = waende.find((w) => w.id === v.a), b = waende.find((w) => w.id === v.b);
    if (!a || !b) continue;
    for (const r of verzahnungsMarke(a.rechteck, b.rechteck)) {
      z += _rect(X(r.x0), Y(r.y0), (r.x1 - r.x0) / m, (r.y1 - r.y0) / m,
        { fill: F.pp_verzahnung, stroke: F.pp_verzahnung, sw: PP_KONTUR });
    }
  }
  // Anschlussfugen je Wandende (T106, Felix 18.12.2026, v3): farbiger Streifen ueber die volle
  // Wanddicke EINSCHLIESSLICH Kontur, `PP_FUGE_T` tief (Wandlaengsrichtung), buendig am Wandende auf
  // der eigenen Wand, ohne Abstand, ueber der Kontur. Freies Wandende: der Streifen deckt die
  // Stirnkontur mit ab. T-Stoss/Ecke: der Streifen beginnt an der Aussenkante der anderen Wand und
  // liegt nur auf dem Teil der eigenen Wand ausserhalb davon. Farben aus ANSCHLUSSFUGE (Brandschutz-
  // fuge rot, Stossfuge blau), beide gleich breit. Nur Darstellung; an verzahnten Enden keine Fuge.
  const fugenVorkommen = new Set();
  for (const w of waende) {
    if (!w.fugen) continue;
    const r = w.rechteck, lxr = _ppLaengsX(w);
    const a0 = lxr ? r.x_min : r.y_min, a1 = lxr ? r.x_max : r.y_max;      // Laengsachse (Modell)
    const q0 = lxr ? r.y_min : r.x_min, q1 = lxr ? r.y_max : r.x_max;      // Querachse
    for (const ende of /** @type {const} */ (["links", "rechts"])) {
      const typ = w.fugen[ende];
      if (!typ || !ANSCHLUSSFUGE[typ]) continue;
      fugenVorkommen.add(typ);
      const min = ende === "links";
      let e = min ? a0 : a1, frei = true;
      for (const o of waende) {
        if (o === w || !o.rechteck || _ppLaengsX(o) === lxr) continue;
        const ro = o.rechteck, o0 = lxr ? ro.x_min : ro.y_min, o1 = lxr ? ro.x_max : ro.y_max;
        const p0 = lxr ? ro.y_min : ro.x_min, p1 = lxr ? ro.y_max : ro.x_max;
        if (!(Math.min(q1, p1) - Math.max(q0, p0) > 1e-6)) continue;       // liegt nicht quer vor dem Ende
        if (min ? (o0 <= e + 1e-6 && o1 >= e - 1e-6) : (o1 >= e - 1e-6 && o0 <= e + 1e-6)) {
          frei = false;
          e = min ? Math.max(e, Math.min(o1, a1)) : Math.min(e, Math.max(o0, a0));
        }
      }
      const eP = lxr ? X(e) : Y(e), ext = frei ? PP_KONTUR / 2 : 0, tiefe = PP_FUGE_T + ext;
      const l0 = min ? eP - ext : eP - PP_FUGE_T;
      const lq0 = (lxr ? Y(q0) : X(q0)) - PP_KONTUR / 2, lqw = (q1 - q0) / m + PP_KONTUR;
      z += `<g class="ppfuge" data-wand="${_esc(w.id)}" data-fuge="${ende}" data-fugentyp="${typ}" data-tiefe="${_n(tiefe)}">`
        + (lxr ? _rect(l0, lq0, tiefe, lqw, { fill: ANSCHLUSSFUGE[typ].farbe })
          : _rect(lq0, l0, lqw, tiefe, { fill: ANSCHLUSSFUGE[typ].farbe })) + `</g>`;
    }
  }
  // Nummernblasen mit Pfeil auf die Vorderseite
  for (const w of waende) {
    if (w.nr == null) continue;
    const r = w.rechteck, sv = w.seiten && w.seiten.vorder;
    const au = sv ? sv.aussen : { x: 0, y: 1 };
    const mx = (r.x_min + r.x_max) / 2, my = (r.y_min + r.y_max) / 2;
    // Punkt auf der Vorderseite (Papier), Blase davor in Richtung „aussen“
    const fx = au.x > 0 ? X(r.x_max) : au.x < 0 ? X(r.x_min) : X(mx);
    const fy = au.y > 0 ? Y(r.y_max) : au.y < 0 ? Y(r.y_min) : Y(my);
    const d = SY.blase_r + SY.pfeil_l + SY.blase_abstand;
    const bx = fx + au.x * d, by = fy + au.y * d;
    z += _pfeil(bx - au.x * SY.blase_r, by - au.y * SY.blase_r, fx, fy);
    z += _blase(bx, by, String(w.nr).padStart(2, "0"), normBrandklasse(w.brandklasse) === "F30");
  }
  s += `<g clip-path="url(#pl-pp-feld)">${z}</g>`;
  // Rahmen und Kopf (ueber der Zeichnung)
  s += _rahmen(PP.fx, PP.fy, PP.fw, PP.fh, LW(ST.linie.rahmen_pp))
    + _linie(PP.fx, PP.fy + PP.kopf, PP.fx + PP.fw, PP.fy + PP.kopf, F.rahmen, LW(ST.linie.rahmen_pp));
  s += _text(PP.fx + 3.7, PP.fy + 5.3, titel, { fs: FS(ST.schrift.blatttitel), fett: true });

  // Legende: Ueberschrift „Zeichenerklärung“ im Feld (K2), darunter zwei Spalten mit Ueberschrift
  // (T106 v3, nach Felix' Vorlage 18.12.): links „Wände“, rechts „Wandstöße“, Zeilentrenner ueber beide
  // Spalten (Fugen nur, wenn im Blatt vorhanden)
  const lx = PP.fx, ly = PP.uy, kt = _kastenTitel(lx, ly, KASTEN_TITEL.legende);
  const yk = kt.weiter - FS(ST.schrift.grund) * ST.schrift.zeile_faktor + 0.4;   // Linie unter der Ueberschrift
  const fs = 2.65, kh = 5.16, rh = (ly + PP.uh - yk - kh) / 3, y0 = yk + kh;
  const c2 = lx + 80.89;                                                          // Spaltentrenner
  const ls = LW(ST.linie.rahmen);
  let lg = _rahmen(lx, ly, PP.lb, PP.uh) + kt.svg;
  for (const yy of [yk, y0, y0 + rh, y0 + 2 * rh]) lg += _linie(lx, yy, lx + PP.lb, yy, F.rahmen, ls);
  lg += _linie(c2, yk, c2, ly + PP.uh, F.rahmen, ls);
  lg += _text(lx + 2.9, yk + kh / 2 + fs * 0.35, "Wände", { fs, fett: true })
    + _text(c2 + 2.9, yk + kh / 2 + fs * 0.35, "Wandstöße", { fs, fett: true });
  const tx = lx + 18.7, WD = 1.76, WL = 13.3;
  const wr = (x, y, w, h) => _rect(x, y, w, h, { fill: F.pp_wand });
  const kr = (x, y, w, h) => _rect(x, y, w, h, { stroke: F.pp_wand_rand, sw: PP_KONTUR });
  const txt = (x, yc, t) => _text(x, yc + fs * 0.35, t, { fs });
  const kopfBlase = (y, nr, f30) => (nr ? _blase(lx + 5.2, y, nr, f30)
      : `<circle cx="${_n(lx + 5.2)}" cy="${_n(y)}" r="${_n(SY.blase_r)}" fill="${F.pp_blase_f0}" stroke="${F.pp_blase}" stroke-width="${_n(LW(ST.linie.mittel))}"/>`)
    + _pfeil(lx + 7.6, y, lx + 11.4, y);
  // links 1: Pfeil zur Vorderseite
  lg += kopfBlase(y0 + rh / 2, null) + txt(tx, y0 + rh / 2, "Der Pfeil zeigt immer auf die Vorderseite der Wand");
  // links 2 und 3: Wand ohne / mit F30 (Blase mit Pfeil, darunter der Wandstreifen)
  for (const [i, nr, f30, t] of [[1, "18", false, "SEMBLA-Wand ohne besondere Anforderungen"],
    [2, "35", true, "SEMBLA-Wand mit F30 Brandschutzanforderung"]]) {
    const y = y0 + i * rh, wy = y + 7.5;
    lg += kopfBlase(y + 4.15, nr, f30) + wr(lx + 2.9, wy, WL, WD)
      + (f30 ? _schraffur(lx + 2.9, wy, WL, WD, F.pp_schraffur, 2.6, PP_SCHRAFFUR_SW) : "")
      + kr(lx + 2.9, wy, WL, WD) + txt(tx, y + rh / 2, t);
  }
  // rechts: Wandstoesse
  {
    const sx = c2 + 2.83, rx = c2 + 15.53, wl = 10.58, wd = 1.66;
    let zi = 0;
    // Verzahnter Stoss — T an zwei kleinen Wandstuecken
    {
      const yt = y0 + rh / 2 - 2.11, d = 1.69, cx = sx + wl / 2;
      lg += wr(sx, yt, wl, wd) + kr(sx, yt, wl, wd) + wr(cx - d / 2, yt + wd, d, 2.58) + kr(cx - d / 2, yt + wd, d, 2.58);
      for (const r of verzahnungsMarke({ x_min: sx, x_max: sx + wl, y_min: yt, y_max: yt + wd },
        { x_min: cx - d / 2, x_max: cx + d / 2, y_min: yt, y_max: yt + wd + 2.58 })) {
        lg += _rect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0, { fill: F.pp_verzahnung, stroke: F.pp_verzahnung, sw: 0.088 });
      }
      lg += txt(rx, y0 + rh / 2, "Verzahnter Stoß");
      zi++;
    }
    for (const typ of /** @type {const} */ (["brandschutz", "stoss"])) {
      if (!fugenVorkommen.has(typ)) continue;
      const yc = y0 + zi * rh + rh / 2, yt = yc - wd / 2;
      lg += `<g class="ppfuge-legende" data-fugentyp="${typ}">` + wr(sx, yt, wl, wd) + kr(sx, yt, wl, wd)
        + _rect(sx + wl - 0.78, yt - 0.15, 0.84, wd + 0.3, { fill: ANSCHLUSSFUGE[typ].farbe }) + `</g>`
        + txt(rx, yc, typ === "brandschutz" ? "Brandschutzfuge (15 mm)" : "Stoßfuge (7,5 mm)");
      zi++;
    }
  }
  s += lg;
  const hk = _hinweiskasten(PP.hx, PP.uy, PP.hb, PP.uh, hinweiseText("positionsplan", kopf.hinweise),
    KASTEN_TITEL.hinweise);
  s += hk.svg;
  if (hk.abgeschnitten) warnungen.push("Positionsplan: der Hinweistext passt nicht in den Kasten „Hinweise“ — er ist abgeschnitten.");
  s += _schriftfeld(W - B.rand_rechts + 0.4 - B.schriftfeld_b, PP.uy, {
    bauvorhaben: kopf.bauvorhaben || kopf.name || "", bauherr: kopf.bauherr || "",
    planverfasser: kopf.planverfasser || "", logo: kopf.logo || p.logo || null, plantitel: titel, wandart: null,
    planinhalt: "Positionsplan – Grundriss", plan_nr: planNummer(kopf, gk, null), index: kopf.index || "",
    blatt: "1/1", blattformat: "DIN A3 420 × 297 mm", projekt_nr: kopf.projekt_nr || "", masstab: "",
    datum: kopf.datum || p.datum || planDatum(), gez: kopf.gez || "", freigabe: kopf.freigabe || "",
  });
  return { art: "lageplan", titel: `Positionsplan – Grundriss · ${titel}`, inhalt: s, format: "a3",
    papier_mm: { w: W, h: H }, rand_mm: 0, blatt_mm: { w: W, h: H }, masstab: m, warnungen };
}
