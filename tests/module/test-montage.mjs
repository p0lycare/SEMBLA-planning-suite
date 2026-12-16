// Fokussierter Test: ereignis-/baugruppenbasierte Montageanleitung (Issue #23).
//
// Prueft die DOM-freie Ableitung (docs/shared/sembla-montage.js) und den ECHTEN
// Export-Produktpfad (montageHtml/baueDateien aus docs/shared/sembla-export.js) —
// kein Stub, kein Hilfs-Nachbau. Der Vorschau-Produktpfad von Modul 5 und die
// Deckungsgleichheit Vorschau <-> Export liegen in smoke_montage.mjs.
//
// Schwerpunkte:
//   * Abschnitte aus den REALEN tension_columns[].segments + Wandkontur
//     (keine globale Stangenhoehe, keine Annahme gleicher Segmentzahl/-hoehe),
//   * durchgehende, lueckenlose Steinreihen-Nummerierung 1..lagen,
//   * Ereignis + Steinreihenbereich je Abschnitt,
//   * gestaffelte Waende: getrennte Stangenendhoehen/Wandabschluesse,
//   * Kopplungsregel: Ereignis bei z liegt nach floor(z/200) Reihen und vor der naechsten,
//     Stange ragt sichtbar ueber die letzte dargestellte Reihe,
//   * wenige, paginierte A4-Seiten statt einer Seite pro Steinreihe,
//   * Schnitt 0 nach [A-9]: steinfreie Fuss-Baugruppe als zusaetzliche erste
//     Darstellung, streng additiv (die regulaeren Abschnitte bleiben unveraendert),
//   * global konstanter Massstab/Viewport ueber ALLE Baugruppenbilder.
//
// Testwaende sind synthetisch aus dem Core gebaut -> checkout-autark, keine realen
// oder gitignorierten Geometrien.

import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { buildWall, Opening } from "../../docs/shared/sembla-core.js";
import { standardEingaben } from "../../docs/shared/storage.js";
import {
  montageEreignisse, montageAbschnitte, abschnittSvg, konturSvg,
  // 2026-10-07: Bildmassstab und Bauteilmasse des Baugruppenbilds (Vergleich Modul 1/5/7).
  abschnittMasstab, bauteilMasse,
  montageSeiten, montageSeitenHtml, montageDokument, posCm, UEBERSTAND_MM,
  STUECK_FARBE, STUECK_LABEL, stueckFarbe, stueckArt, stangenEnden, stangenStuecke,
  topLagen, oberkantenAbschnitte, bodenblechTeile, bodenblechStoesse, BLECHSTOSS, BLECH_SONDER,
  // #138: die kanonischen Bodenblech-Aussparungen und ihr Darstellungsschluessel ([A-28]).
  bodenblechAussparungen, AUSSPARUNG,
  SPANN_FARBE, SPANN_MM, SPANN_EINHEIT, kupplungDurchmesser,
  mutterSvg, kopplungsmutterSvg, spannplatteSvg,
  schraubeSvg,
  ZWISCHENPUNKT, zwischenpunktSvg,
  DECKENANSCHLUSS, deckenanschlussSvg,
  AUSGLEICHSPUNKT, ausgleichspunktSvg,
  // #136: die EINE erlaubte Umrechnung Reihenzahl -> Hoehe (Pruefmassstab, kein Nachbau).
  lagenOberkanteMm, lagenKantenVonWand,
  // [D-4] Farbrang der Standardlaengen (2026-10-07): Palette, Folge, Legende.
  STANGEN_PALETTE, STANGEN_ABSTAND_MIN, stangenFarbe, stangenFarbFolge, stangenLegende,
  wandStangenStuecke, belegteKennfarben, farbAbstand,
} from "../../docs/shared/sembla-montage.js";
// 2026-10-07: die Gewindestange im Baugruppenbild ist — wie in Modul 1/7 (#121) — Durchmesser
// mal Bildmassstab (statt fester 2,4 Einheiten); gepruefte Strichstaerke also aus der Quelle.
const stangeSw = (w) => String(Math.max(SPANN_MM.rod_d_min * SPANN_EINHEIT.montage,
  SPANN_MM.rod_d_mm * abschnittMasstab(w, montageAbschnitte(w)[0])));
const reEsc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
import { stangenKatalogLaengen } from "../../docs/shared/sembla-katalog.js";
import { BRANDKLASSE as Z_BRAND } from "../../docs/shared/sembla-zeichnung.js";
// #136: die kanonischen Lagenkanten des Rechenkerns — der Test vergleicht die Darstellung
// GEGEN sie und rechnet keine zweite Geometrie nach.
import { wandLagenKanten } from "../../docs/shared/sembla-core.js";
import { semblaBom } from "../../docs/shared/sembla-bom.js";
import { FARBE as Z_FARBE } from "../../docs/shared/sembla-zeichnung.js";
import { montageHtml, baueDateien } from "../../docs/shared/sembla-export.js";

const checks = []; const ok = (n, c) => checks.push([n, !!c]);

// --- Testwaende ------------------------------------------------------------
// (1) Rechteckwand, (2) gestaffelte Wand wie die Musterwand AWG (3,00 x 2,60 m,
// ohne Oeffnungen, drei Hoehenstufen -> Stangenendhoehen 2600/2000/1400),
// (3) Tuerwand (Segment oberhalb der Oeffnung -> neue Stange mitten in der Wand).
// Alle drei sind ausdrueckliche KOPFBLECH-Faelle: ihre Abschluss-Ereignisse, `anker_oben` und
// die Seitentexte haengen am oberen Anschluss. `top_connection` wird deshalb AUSGESPROCHEN und
// nicht dem allgemeinen Default ueberlassen.
const PS_BLECH = { top_connection: "blech" };
const WR = buildWall("IW-Rechteck", 3000, 2600, [], null, PS_BLECH);
const WAWG = buildWall("Musterwand AWG", 3000, 2600, [], null, PS_BLECH,
  [{ x0_mm: 1500, x1_mm: 2250, height_mm: 2000 }, { x0_mm: 2250, x1_mm: 3000, height_mm: 1400 }]);
const WT = buildWall("Tuerwand", 3000, 2600, [new Opening(6, 12, 0, 10, "tuer")], null, PS_BLECH);
// (4)/(5) Waende MIT bestimmtem Reststueck ([Z-6]): einmal reines Rechteck (alle Segmente mit
// Oberkantenbezug), einmal mit Fenster (Bruestung/Sturz OHNE Oberkantenbezug daneben) — nur so
// ist die Fallunterscheidung des Ueberstands ueberhaupt pruefbar.
const PS_REST = { rod_lengths_mm: [1000], rod_rest_mm: 100, rod_overhang_mm: 10 };
const WU5 = buildWall("IW-Reststueck", 2000, 2600, [], null, PS_REST);
const WFB = buildWall("IW-Rest-Fenster", 3000, 2600, [new Opening(6, 10, 4, 10, "fenster")], null, PS_REST);

const eingaben = standardEingaben();
eingaben.projekt.name = "Rettungswache";
eingaben.projekt.plan_nr = "A-12";

const alleR = montageAbschnitte(WR), alleA = montageAbschnitte(WAWG), alleT = montageAbschnitte(WT);
// Schnitt 0 ([A-9]) ist additiv vorangestellt; die regulaeren Baugruppenabschnitte
// sind die uebrigen — alle Alt-Zusicherungen gelten unveraendert fuer diese.
const echte = abs => abs.filter(a => a.art !== "schnitt0");
const absR = echte(alleR), absA = echte(alleA), absT = echte(alleT);
const absU5 = echte(montageAbschnitte(WU5)), absFB = echte(montageAbschnitte(WFB));

// --- 1) Erste Darstellung: Bodenblech + erste Stangen + mehrere Reihen -----
for (const [name, w, abs] of [["Rechteck", WR, absR], ["AWG", WAWG, absA]]) {
  const a1 = abs[0], ev = a1.ereignisse[0];
  const fussK = new Set(w.tension_columns.filter(c => (c.segments || []).some(s => s.z0_mm === 0)).map(c => c.k));
  ok(`${name}: Abschnitt 1 beginnt mit dem Fuss-Ereignis (Spannblech unten, erste Stangen)`,
    ev.art === "fuss" && ev.z_mm === 0 && /Spannblech unten/.test(ev.text) && /Sechskantschraube/.test(ev.text));
  ok(`${name}: Abschnitt 1 nennt ALLE Fussstraenge`,
    ev.straenge.length === fussK.size && ev.straenge.every(s => fussK.has(s.k)));
  ok(`${name}: Abschnitt 1 zeigt mehrere erste Steinreihen`,
    a1.reihen.von === 1 && a1.reihen.bis >= 2);
  const svg = abschnittSvg(w, a1, 900, 430);
  ok(`${name}: Abschnitt-1-Bild zeigt Spannblech unten, Stangen und Reihennummern`,
    svg.includes("#5b6673") && svg.includes("#1f6feb")
    && new RegExp(`>${a1.reihen.von}</text>`).test(svg) && new RegExp(`>${a1.reihen.bis}</text>`).test(svg));
}

// --- 2) Durchgehende, lueckenlose Steinreihen-Nummerierung -----------------
for (const [name, w, abs] of [["Rechteck", WR, absR], ["AWG", WAWG, absA], ["Tuer", WT, absT]]) {
  const reihen = abs.flatMap(a => { const r = []; for (let i = a.reihen.von; i <= a.reihen.bis; i++) r.push(i); return r; });
  ok(`${name}: Reihenbereiche decken 1..${w.lagen} lueckenlos und ohne Ueberlappung ab`,
    reihen.length === w.lagen && reihen.every((r, i) => r === i + 1));
  ok(`${name}: Reihenbereiche sind aufsteigend und anschliessend`,
    abs.every((a, i) => i === 0 ? a.reihen.von === 1 : a.reihen.von === abs[i - 1].reihen.bis + 1));
  // Jedes Baugruppenbild beschriftet genau die Reihen seines Abschnitts
  const alleNummern = abs.every(a => {
    const svg = abschnittSvg(w, a, 900, 430);
    const nums = [...svg.matchAll(/font-weight="600"[^>]*>(\d+)<\/text>/g)].map(m => +m[1]).sort((x, y) => x - y);
    const soll = []; for (let i = a.reihen.von; i <= a.reihen.bis; i++) soll.push(i);
    return nums.join(",") === soll.join(",");
  });
  ok(`${name}: jedes Baugruppenbild nummeriert genau seine Steinreihen`, alleNummern);
}

// --- 3) Ableitung aus den REALEN Segmenten je Strang -----------------------
// AWG: Straenge haben unterschiedlich viele Stangen (2 und 3) und drei Endhoehen.
const stangenZahlen = new Set(WAWG.tension_columns.flatMap(c => c.segments.map(s => s.gewindestangen)));
const endHoehen = new Set(WAWG.tension_columns.flatMap(c => c.segments.map(s => s.z1_mm)));
ok("AWG-Testwand hat unterschiedliche Stangenzahlen je Strang (Voraussetzung des Tests)",
  stangenZahlen.size > 1 && endHoehen.size === 3);
// Manipulierte Stangenzahl im ERSTEN Strang darf die Ableitung der anderen nicht verschieben
const wManip = JSON.parse(JSON.stringify(WAWG));
wManip.tension_columns[0].gewindestangen = 99;
ok("kein Hochrechnen aus tension_columns[0]: Aggregat des ersten Strangs bleibt wirkungslos",
  JSON.stringify(montageAbschnitte(wManip).map(a => [a.reihen, a.ereignisse.map(e => e.art + e.z_mm)]))
  === JSON.stringify(alleA.map(a => [a.reihen, a.ereignisse.map(e => e.art + e.z_mm)])));
// Ein zusaetzliches Segment eines einzelnen Strangs erzeugt ein zusaetzliches Ereignis
const wExtra = JSON.parse(JSON.stringify(WR));
wExtra.tension_columns[2].segments = [{ z0_mm: 0, z1_mm: 1000, lage0: 0, lage1: 5, gewindestangen: 1, anker_unten: "bodenblech", anker_oben: "spannplatte" },
  { z0_mm: 1000, z1_mm: 2600, lage0: 5, lage1: 13, gewindestangen: 2, anker_unten: "spannplatte", anker_oben: "kopfblech" }];
const evExtra = montageEreignisse(wExtra);
ok("Segmente eines EINZELNEN Strangs erzeugen eigene Ereignisse (Zwischenabschluss + Neustart)",
  evExtra.some(e => e.art === "abschluss" && e.z_mm === 1000 && e.straenge.length === 1)
  && evExtra.some(e => e.art === "neustart" && e.z_mm === 1000 && e.straenge.length === 1));
const src = readFileSync(new URL("../../docs/shared/sembla-montage.js", import.meta.url), "utf8")
  .replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
ok("sembla-montage.js greift nirgends auf einen Repraesentanten-Strang zu",
  !/tension_columns\s*\[\s*0\s*\]/.test(src) && !/tc\s*\[\s*0\s*\]/.test(src));
ok("sembla-montage.js ist DOM-frei", !/\bdocument\b/.test(src) && !/\bwindow\b/.test(src));

// --- 4) Ereignis + Steinreihenbereich je Abschnitt -------------------------
const ARTEN = new Set(["fuss", "neustart", "kopplung", "abschluss"]);
for (const [name, w, abs] of [["Rechteck", WR, absR], ["AWG", WAWG, absA], ["Tuer", WT, absT]]) {
  ok(`${name}: jeder Abschnitt nennt Ereignis(se) mit Hoehe und Straengen`,
    abs.every(a => a.ereignisse.length >= 1 && a.ereignisse.every(e =>
      ARTEN.has(e.art) && e.straenge.length >= 1 && e.text.includes(posCm(e.z_mm)))));
  ok(`${name}: jeder Abschnitt nennt seinen Steinreihenbereich`,
    abs.every(a => a.reihen_text === (a.reihen.von === a.reihen.bis
      ? "Reihe " + a.reihen.von : "Reihen " + a.reihen.von + "–" + a.reihen.bis)));
  const seiten = montageSeiten(w, eingaben);
  ok(`${name}: jede Abschnittsseite zeigt Ereignis-Label und Reihenbereich`,
    seiten.filter(s => s.art === "abschnitt").every((s, i) => s.html.includes(abs[i].reihen_text)
      && abs[i].ereignisse.every(e => s.html.includes(posCm(e.z_mm)))));
}

// --- 5) Gestaffelte Bereiche werden korrekt getrennt -----------------------
const abschluesse = absA.flatMap(a => a.ereignisse.filter(e => e.art === "abschluss").map(e => ({ nr: a.nr, z: e.z_mm, e })));
ok("AWG: drei getrennte Abschluss-Ereignisse (140/200/260 cm)",
  abschluesse.length === 3 && abschluesse.map(x => x.z).join(",") === "1400,2000,2600");
ok("AWG: die drei Abschluesse liegen in verschiedenen Abschnitten",
  new Set(abschluesse.map(x => x.nr)).size === 3);
ok("AWG: je Abschluss nur die Straenge der jeweiligen Hoehenstufe",
  abschluesse.every(x => x.e.straenge.every(s => s.seg_z1_mm === x.z)
    && x.e.straenge.length === WAWG.tension_columns.filter(c => c.segments.some(s => s.z1_mm === x.z)).length));
ok("AWG: Kopplung auf 110 cm betrifft alle Straenge, Kopplung auf 220 cm nur die hohen",
  (() => {
    const k110 = absA.flatMap(a => a.ereignisse).find(e => e.art === "kopplung" && e.z_mm === 1100);
    const k220 = absA.flatMap(a => a.ereignisse).find(e => e.art === "kopplung" && e.z_mm === 2200);
    return k110 && k220 && k110.straenge.length === WAWG.tension_columns.length
      && k220.straenge.length < k110.straenge.length
      && k220.straenge.every(s => s.seg_z1_mm === 2600);
  })());
// Stufenweise abgeschlossene Straenge werden erst im Abschluss-Abschnitt gedeckelt
const abA3 = absA.find(a => a.ereignisse.some(e => e.art === "abschluss" && e.z_mm === 1400));
ok("AWG: 140-cm-Straenge im Abschluss-Abschnitt mit Kopfblech dargestellt",
  abA3.straenge.filter(s => s.seg_z1_mm === 1400).every(s => s.abgeschlossen && s.anker_oben === "kopfblech")
  && abschnittSvg(WAWG, abA3, 900, 430).includes("Abschluss 140 cm"));
// Tuerwand: neue Stange oberhalb der Oeffnung als eigenes Ereignis
const neustart = absT.flatMap(a => a.ereignisse).filter(e => e.art === "neustart");
ok("Tuerwand: neue Stange ueber der Oeffnung als eigenes Ereignis (Spannplatte)",
  neustart.length === 1 && neustart[0].z_mm === 2000
  && neustart[0].straenge.every(s => s.anker === "spannplatte") && /Spannplatte/.test(neustart[0].text));

// --- 6) Wenige, paginierte A4-Seiten --------------------------------------
for (const [name, w, abs] of [["Rechteck", WR, absR], ["AWG", WAWG, absA], ["Tuer", WT, absT]]) {
  const seiten = montageSeiten(w, eingaben);
  ok(`${name}: Seitenzahl = Uebersicht + Abschnitte und deutlich unter der Reihenzahl`,
    seiten.length === echte(montageAbschnitte(w)).length + 1 + (seiten.some(s => s.art === "schnitt0") ? 1 : 0)
    && seiten.length < w.lagen);
  const doc = montageDokument(w, eingaben);
  ok(`${name}: A4-Paginierung im Dokument, keine Seite pro Steinreihe`,
    /@page\{size:A4 portrait/.test(doc) && /page-break-after:always/.test(doc)
    && (doc.match(/class="mseite"/g) || []).length === seiten.length && !/pcourse/.test(doc));
}
// Keine leere Zusatzseite nur fuer den oberen Abschluss
for (const [name, w, abs] of [["Rechteck", WR, absR], ["AWG", WAWG, absA], ["Tuer", WT, absT]]) {
  const letzter = abs[abs.length - 1];
  ok(`${name}: oberer Abschluss steckt im letzten Abschnitt (keine leere Zusatzseite)`,
    letzter.reihen.bis === w.lagen && letzter.reihen.von <= w.lagen
    && letzter.ereignisse.some(e => e.art === "abschluss" && e.z_mm === w.height_mm));
  ok(`${name}: kein Abschnitt ohne Steinreihen`, abs.every(a => a.reihen.bis >= a.reihen.von));
}

// --- 7) Kopplungsregel + Stangenueberstand (bestaetigte Fachregel) --------
const k1100 = absR.flatMap(a => a.ereignisse).find(e => e.art === "kopplung" && e.z_mm === 1100);
ok("Kopplung bei 1100 mm: nach Reihe 5, vor Reihe 6",
  k1100 && k1100.reihe_vor === 5 && /nach Reihe 5 und <b>vor<\/b> Reihe 6/.test(k1100.text));
ok("Kopplung bei 1100 mm eroeffnet den Abschnitt, der mit Reihe 6 beginnt",
  absR.some(a => a.reihen.von === 6 && a.ereignisse.includes(k1100))
  && absR.some(a => a.reihen.bis === 5 && !a.ereignisse.includes(k1100)));
// Randfall: Ereignishoehe genau auf einer Reihengrenze (Stangenlaenge 1200 mm)
const W12 = buildWall("Rod1200", 3000, 2600, [], null, { rod_mm: 1200 });
const abs12 = echte(montageAbschnitte(W12));
const k1200 = abs12.flatMap(a => a.ereignisse).find(e => e.art === "kopplung" && e.z_mm === 1200);
const ab12 = abs12.find(a => a.ereignisse.includes(k1200));
ok("Randfall 1200 mm (genau Reihengrenze): nach Reihe 6, vor Reihe 7",
  k1200 && k1200.reihe_vor === 6 && /nach Reihe 6 und <b>vor<\/b> Reihe 7/.test(k1200.text)
  && ab12 && ab12.reihen.von === 7
  && abs12.some(a => a.reihen.bis === 6 && !a.ereignisse.includes(k1200)));
ok("Randfall 1200 mm: Stange endet genau auf der Reihengrenze und wird sichtbar verlaengert dargestellt",
  abs12[0].z_bis_mm === 1200 && abs12[0].straenge.every(s =>
    s.z_oben_real_mm === 1200 && s.zeichen_oben_mm === 1200 + UEBERSTAND_MM));
// Stange ragt sichtbar ueber die letzte dargestellte Reihe hinaus
for (const [name, w, abs] of [["Rechteck", WR, absR], ["AWG", WAWG, absA], ["Tuer", WT, absT]]) {
  const weiter = abs.filter(a => a.straenge.some(s => !s.abgeschlossen));
  ok(`${name}: weiterlaufende Stangen ragen ueber die letzte dargestellte Reihe`,
    weiter.length > 0 && weiter.every(a => a.straenge.filter(s => !s.abgeschlossen)
      .every(s => s.zeichen_oben_mm > a.z_bis_mm)));
  ok(`${name}: Ueberstand mindestens ${UEBERSTAND_MM} mm oder bis zum echten Stangenende`,
    weiter.every(a => a.straenge.filter(s => !s.abgeschlossen).every(s =>
      s.zeichen_oben_mm >= Math.min(a.z_bis_mm + UEBERSTAND_MM, s.z_oben_real_mm)
      && s.zeichen_oben_mm === Math.max(s.z_oben_real_mm, a.z_bis_mm + UEBERSTAND_MM))));
  // Geometrie im SVG: Stangenende liegt oberhalb (kleineres y) der Oberkante der letzten Reihe
  const a = weiter[0];
  const svg = abschnittSvg(w, a, 900, 430);
  const yStange = [...svg.matchAll(/<line x1="([\d.]+)" y1="[\d.]+" x2="\1" y2="([\d.]+)" stroke="#1f6feb"/g)].map(m => +m[2]);
  const yReihe = [...svg.matchAll(/<rect x="[\d.]+" y="([\d.]+)"[^>]*stroke="#7d848c"/g)].map(m => +m[1]);
  ok(`${name}: im Bild endet die Stange oberhalb der obersten Steinreihe`,
    yStange.length && yReihe.length && Math.min(...yStange) < Math.min(...yReihe));
  ok(`${name}: offenes Stangenende markiert (Kopplung folgt)`, svg.includes('fill="#fff" stroke="#1f6feb"'));
}
// Ein abgeschlossener Strang endet GENAU an der Materialoberkante seines Segments:
// Segmentende + `ueberstand_mm`. Der Ueberstand ist nach [Z-6] ausschliesslich an Segmenten
// MIT Oberkantenbezug bestimmt (dort > 0, weil dort das Reststueck sitzt); Bruestung und Sturz
// an einer Oeffnung haben keinen und enden bit-genau am Segmentende. Beides steht hier in
// EINER Zusicherung, damit kein Fall durch eine „>=„-Schranke rutscht.
const segZu = (w, s) => (w.tension_columns.find(c => c.k === s.k) || { segments: [] })
  .segments.find(g => g.z0_mm === s.z_unten_mm && g.z1_mm === s.seg_z1_mm);
for (const [name, w, abs] of [["Rechteck", WR, absR], ["AWG", WAWG, absA], ["Tuer", WT, absT],
  ["Reststueck", WU5, absU5], ["Reststueck+Fenster", WFB, absFB]]) {
  const zu = abs.flatMap(a => a.straenge).filter(s => s.abgeschlossen);
  ok(`${name}: abgeschlossene Straenge enden genau an der Materialoberkante ([Z-6])`,
    zu.length > 0 && zu.every(s => {
      const g = segZu(w, s);
      return !!g && s.zeichen_oben_mm === s.seg_z1_mm + (g.ueberstand_mm || 0);
    }));
}
// Die Fallunterscheidung selbst muss an der gemischten Wand wirklich vorkommen, sonst
// pruefte die Zusicherung oben nur einen der beiden Faelle.
{
  const zu = absFB.flatMap(a => a.straenge).filter(s => s.abgeschlossen);
  const mitOk = zu.filter(s => (segZu(WFB, s).ueberstand_mm || 0) > 0);
  const ohneOk = zu.filter(s => !(segZu(WFB, s).ueberstand_mm || 0));
  ok("gemischte Wand enthaelt Segmente MIT und OHNE Oberkantenbezug (Voraussetzung)",
    mitOk.length > 0 && ohneOk.length > 0);
  ok("[Z-6] nur Segmente mit Oberkantenbezug ragen ueber ihr Segmentende hinaus",
    mitOk.every(s => s.zeichen_oben_mm > s.seg_z1_mm)
    && ohneOk.every(s => s.zeichen_oben_mm === s.seg_z1_mm));
}

// --- 8) Wand-/Projektbezug, Orientierung, Bauteilpositionen ---------------
const seitenR = montageSeiten(WR, eingaben);
ok("jede Seite tragt Projekt- und Wandbezug",
  seitenR.every(s => s.html.includes("Rettungswache") && s.html.includes("IW-Rechteck"))
  && seitenR.every(s => /Seite \d+ von \d+/.test(s.html)));
ok("Uebersichtsseite: Masse, Reihen, Straenge, Ablauftabelle, Kurz-Stueckliste",
  /Raster/.test(seitenR[0].html) && /13 Steinreihen/.test(seitenR[0].html)
  && /Ablauf der Baugruppenabschnitte/.test(seitenR[0].html)
  && /Stückliste \(Kurzform\)/.test(seitenR[0].html) && /Stein i3/.test(seitenR[0].html));
ok("Abschnittsseiten: Orientierung + Bauteilpositionen der Straenge",
  seitenR.filter(s => s.art === "abschnitt").every((s, i) => /Blick von vorne, x ab links/.test(s.html)
    && /Bauteilpositionen dieses Abschnitts/.test(s.html)
    && absR[i].straenge.every(st => s.html.includes(posCm(st.x_mm)))));
ok("Anschluss oben je Strang benannt (Spannblech oben/Spannplatte/Kopplung)",
  /Spannblech oben \+ Spannmutter/.test(seitenR[seitenR.length - 1].html)
  && /Kopplungsmutter \(Stange läuft weiter\)/.test(seitenR[1].html));
ok("Uebersichtsseite nennt die bestaetigte Kopplungsregel",
  /vor<\/b> der Steinreihe/.test(seitenR[0].html));
ok("Wandueberblick zeigt Reihennummern und den hervorgehobenen Bereich",
  konturSvg(WR, absR[1], 900, 210).includes("hervorgehoben: " + absR[1].reihen_text));

// --- 9) Export-Produktpfad ------------------------------------------------
ok("montageHtml ist selbsttragendes HTML ohne externe Nachladepfade",
  /^<!DOCTYPE html>/.test(montageHtml(WAWG, eingaben)) && /<\/html>$/.test(montageHtml(WAWG, eingaben))
  && !/<script/i.test(montageHtml(WAWG, eingaben)) && !/https?:\/\//.test(montageHtml(WAWG, eingaben)));
ok("montageHtml == montageDokument (Export nutzt die geteilte Ableitung, kein Stub)",
  montageHtml(WAWG, eingaben) === montageDokument(WAWG, eingaben)
  && montageHtml(WAWG, eingaben).includes(montageSeitenHtml(WAWG, eingaben)));
const projekt = { format: "SEMBLA-Projekt", version: 2, name: "Rettungswache AWG", wandelement: WAWG, eingaben };
const nurMontage = baueDateien(projekt, ["montage"]);
ok("baueDateien(['montage']) liefert genau eine HTML-Datei",
  nurMontage.length === 1 && nurMontage[0].name === "Montageanleitung_Rettungswache_AWG.html");
ok("Dateiinhalt ist der Generator-Output inkl. Projektbezug aus den Eingaben",
  nurMontage[0].data === montageHtml(WAWG, eingaben) && nurMontage[0].data.includes("Rettungswache"));
ok("Projektname aus eingaben.projekt schlaegt im Export durch",
  !baueDateien({ ...projekt, eingaben: standardEingaben() }, ["montage"])[0].data.includes("Rettungswache"));
const exportSrc = readFileSync(new URL("../../docs/shared/sembla-export.js", import.meta.url), "utf8");
ok("sembla-export.js hat keine eigene Montage-Zeichenlogik mehr (kein Duplikat)",
  /from "\.\/sembla-montage\.js"/.test(exportSrc)
  && !/_courseStrip/.test(exportSrc) && !/vorspannSteps/.test(exportSrc));

// --- 10) Schnitt 0: steinfreie Fuss-Baugruppe, additiv ([A-9]) ------------
for (const [name, w, alle, abs] of [["Rechteck", WR, alleR, absR], ["AWG", WAWG, alleA, absA], ["Tuer", WT, alleT, absT]]) {
  const s0 = alle[0];
  ok(`${name}: Schnitt 0 ist die ALLERERSTE Darstellung`,
    s0.art === "schnitt0" && s0.nr === 0 && alle.slice(1).every(a => a.art !== "schnitt0"));
  ok(`${name}: Schnitt 0 fuehrt keine Steinreihen`,
    s0.reihen.bis < s0.reihen.von && s0.z_von_mm === 0 && s0.z_bis_mm === 0 && s0.reihen_text === "ohne Steinreihen");
  // Nur die Fuss-Segmente, nur die ERSTE Stange je Strang
  const fussSeg = w.tension_columns.flatMap(c => c.segments.filter(sg => sg.z0_mm === 0).map(sg => ({ c, sg })));
  ok(`${name}: Schnitt 0 zeigt genau die Straenge auf dem Spannblech unten`,
    s0.straenge.length === fussSeg.length
    && s0.straenge.every(st => st.z_unten_mm === 0 && st.anker_unten === "bodenblech"));
  ok(`${name}: Schnitt 0 zeigt je Strang nur die erste Gewindestange`,
    s0.straenge.every(st => {
      const sg = fussSeg.find(x => x.c.x_mm === st.x_mm).sg;
      const ersteOK = sg.gewindestangen > 1 ? Math.min(sg.z1_mm, w.rod_mm) : sg.z1_mm;
      return st.z_oben_real_mm === ersteOK && st.zeichen_oben_mm === ersteOK && st.kopplungen_mm.length === 0;
    }));
  ok(`${name}: Schnitt 0 nennt nur Fuss-Ereignisse`,
    s0.ereignisse.length >= 1 && s0.ereignisse.every(e => e.art === "fuss" && e.z_mm === 0));
  // Bild: Bodenblech + Stangen, aber KEINE Steine, KEINE Reihennummern, KEINE Kontur/Oeffnung
  const svg0 = abschnittSvg(w, s0, 900, 430);
  ok(`${name}: Schnitt-0-Bild zeigt Spannblech unten und Gewindestangen`,
    svg0.includes(`fill="#5b6673"`) && svg0.includes(`stroke="#1f6feb" stroke-width="${stangeSw(w)}"`)
    && /Spannblech unten und erste Gewindestangen/.test(svg0));
  ok(`${name}: Schnitt-0-Bild zeigt KEINE Steine, Reihennummern, Kontur oder Oeffnungen`,
    !/stroke="#7d848c"/.test(svg0)              // Steinreihen dieses Abschnitts
    && !/fill="#e9ebee"/.test(svg0)             // bereits montierte Reihen
    && !/font-weight="600"/.test(svg0)          // Reihennummern
    && !/<polyline/.test(svg0)                  // Wandkontur
    && !/stroke-dasharray="5 4"/.test(svg0));   // Oeffnungen
  // ADDITIV: die regulaeren Abschnitte sind unveraendert (Ereignisse bleiben dort)
  ok(`${name}: Abschnitt 1 behaelt sein Fuss-Ereignis (nichts herausgezogen)`,
    abs[0].ereignisse.some(e => e.art === "fuss" && e.z_mm === 0)
    && s0.ereignisse.every(e => abs[0].ereignisse.includes(e)));
  ok(`${name}: Abschnitt 1 bleibt selbsterklaerend (Titel, Reihen, Ereignistext)`,
    abs[0].nr === 1 && abs[0].reihen.von === 1 && /^Abschnitt 1 · /.test(abs[0].titel)
    && abs[0].ereignisse[0].text.length > 0);
  // Seiten: Schnitt 0 als eigene erste Abschnittsseite, danach die Abschnitte
  const seiten = montageSeiten(w, eingaben);
  ok(`${name}: Seite 2 ist Schnitt 0, danach folgen die Abschnitte`,
    seiten[0].art === "uebersicht" && seiten[1].art === "schnitt0"
    && seiten.slice(2).every(s => s.art === "abschnitt")
    && seiten.length === alle.length + 1);
  ok(`${name}: Schnitt-0-Seite nennt sich so und fuehrt keine Steinreihen`,
    /Schnitt 0/.test(seiten[1].html) && /keine Steinreihen<\/b>/.test(seiten[1].html)
    && !/Danach montieren/.test(seiten[1].html));
  ok(`${name}: Uebersichtstabelle listet Schnitt 0 ohne Reihenbereich`,
    /<td>Schnitt 0<\/td>/.test(seiten[0].html) && /<td>—<\/td>/.test(seiten[0].html));
  ok(`${name}: Seitenzaehlung bleibt luecken- und dublettenfrei`,
    seiten.every((s, i) => s.html.includes(`Seite ${i + 1} von ${seiten.length}`)));
}
// Sicherer Leerfall: ohne Fussereignis KEIN Schnitt 0 und keine leere Seite
const wOhneFuss = JSON.parse(JSON.stringify(WR));
for (const c of wOhneFuss.tension_columns)
  c.segments = c.segments.map(sg => ({ ...sg, z0_mm: 200, anker_unten: "spannplatte" }));
const absOhneFuss = montageAbschnitte(wOhneFuss);
ok("ohne Fussereignis entsteht KEIN Schnitt 0 (sicherer Leerfall, keine leere Seite)",
  absOhneFuss.every(a => a.art !== "schnitt0")
  && montageSeiten(wOhneFuss, eingaben).every(s => s.art !== "schnitt0"));

// --- 11) Global konstanter Massstab/Viewport ueber alle Bilder ------------
// Bezugspunkt: Oberkante von Steinreihe 1 (identische Weltkoordinate 200 mm) muss in
// JEDEM Baugruppenbild auf derselben y-Position liegen; ebenso Bodenblech und Skalierung.
const yBoden = svg => +(/<rect x="[\d.]+" y="([\d.]+)"[^>]*fill="#5b6673"/.exec(svg) || [])[1];
// Das Bodenblech ist seit der Core-Zerlegung eine TEILFOLGE ([A-10]): die Skalierung
// steckt in der SUMME der Teilbreiten, nicht in der ersten. Gefiltert wird auf die
// y-Position des Wandfusses, damit das Farbfeld der Legende nicht mitzaehlt.
const bodenRects = svg => {
  const y = yBoden(svg);
  return [...svg.matchAll(/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)"[^>]*fill="(?:#5b6673|#e8702a)"/g)]
    .filter(m => +m[2] === y);
};
const bodenBreite = svg => bodenRects(svg).reduce((a, m) => a + +m[3], 0);
for (const [name, w, alle] of [["Rechteck", WR, alleR], ["AWG", WAWG, alleA], ["Tuer", WT, alleT]]) {
  const bilder = alle.map(a => abschnittSvg(w, a, 900, 430));
  const yB = bilder.map(yBoden), bB = bilder.map(bodenBreite);
  ok(`${name}: Wandfuss liegt in ALLEN Bildern auf derselben y-Position`,
    yB.every(v => isFinite(v)) && new Set(yB.map(v => v.toFixed(4))).size === 1);
  ok(`${name}: Massstab (Breite Spannblech unten = Wandlaenge) ist in ALLEN Bildern identisch`,
    bB.every(v => isFinite(v)) && new Set(bB.map(v => v.toFixed(4))).size === 1);
  const yOben = alle.map(a => a.z_top_mm);
  ok(`${name}: alle Abschnitte tragen denselben globalen Viewport-Oberrand`,
    yOben.every(v => v === yOben[0]) && yOben[0] >= w.height_mm);
  // EINE gemeinsame Abbildung Y(z) = yBoden − z·sc: die Oberkante der jeweils obersten
  // Reihe muss in jedem Bild exakt auf ihrer echten Welthoehe liegen (kein Verschieben/Zoomen).
  const sc = bB[0] / w.length_mm, C = w.course_mm || 200;
  const treffer = alle.filter(a => a.art !== "schnitt0").map(a => {
    const ys = [...abschnittSvg(w, a, 900, 430)
      .matchAll(/<rect x="[\d.]+" y="([\d.]+)"[^>]*stroke="#7d848c"/g)].map(m => +m[1]);
    return Math.abs(Math.min(...ys) - (yB[0] - a.reihen.bis * C * sc)) < 1e-6;
  });
  ok(`${name}: Steinreihen liegen in JEDEM Bild auf ihrer echten Welthoehe (eine Abbildung)`,
    treffer.length > 1 && treffer.every(Boolean));
  // Der Fortschritt darf die Wanddarstellung nicht wachsen lassen: gleiche Reihe -> gleiche Hoehe
  const hoehe = a => { const m = [...abschnittSvg(w, a, 900, 430).matchAll(/<rect x="[\d.]+" y="[\d.]+" width="[\d.]+" height="([\d.]+)"[^>]*stroke="#7d848c"/g)].map(x => +x[1]); return m.length ? m[0] : null; };
  const hs = alle.map(hoehe).filter(v => v != null);
  ok(`${name}: eine Steinreihe ist in jedem Abschnitt gleich hoch gezeichnet`,
    hs.length > 1 && new Set(hs.map(v => v.toFixed(4))).size === 1);
}
// Staffelwand: der globale Oberrand richtet sich nach der HOECHSTEN Stelle, nicht nach der Stufe
ok("AWG (Staffelwand): globaler Oberrand deckt die volle Wandhoehe ab",
  alleA.every(a => a.z_top_mm >= WAWG.height_mm)
  && alleA.every(a => a.z_top_mm >= a.stange_oberkante_mm));

// --- 12) Zuschnitt im Baugruppenbild: EIN Farbschluessel fuer Modul 1/5/7 ([D-4]) ---
// Testwand mit allen drei Stueckarten: Standardlaengen 100/50 cm, Reststueck 30 cm,
// Ueberstand 1 cm -> 2610 mm zu bestuecken = 100 + 100 + 31 (Sonder) + 30 (Rest).
const WZ = buildWall("Zuschnitt", 3000, 2600, [], null,
  { rod_lengths_mm: [1000, 500], rod_rest_mm: 300, rod_overhang_mm: 10 });
const alleZ = montageAbschnitte(WZ);
const arten = new Set(WZ.tension_columns.flatMap(c => c.segments).flatMap(g => g.stuecke || []).map(p => p.art));
ok("Testwand enthaelt alle drei Stueckarten (Voraussetzung des Tests)",
  arten.has("standard") && arten.has("sonder") && arten.has("rest"));

ok("Farbschluessel hat genau die drei Stueckarten mit unterschiedlichen Farben",
  Object.keys(STUECK_FARBE).sort().join(",") === "rest,sonder,standard"
  && new Set(Object.values(STUECK_FARBE)).size === 3);
ok("unbekannte/fehlende Stueckart gilt als Standardlaenge (keine erfundene Farbe)",
  stueckFarbe("quatsch") === STUECK_FARBE.standard && stueckFarbe(undefined) === STUECK_FARBE.standard
  && stueckFarbe("hasOwnProperty") === STUECK_FARBE.standard);
ok("Modul 7 verdrahtet genau diesen Schluessel (kein zweiter Farbsatz)",
  Z_FARBE.stange === STUECK_FARBE.standard && Z_FARBE.stange_sonder === STUECK_FARBE.sonder
  && Z_FARBE.stange_rest === STUECK_FARBE.rest);
ok("Spannplatte ist NICHT mehr die Sonderzuschnittsfarbe (Bauteil != Zuschnitt)",
  Z_FARBE.platte !== STUECK_FARBE.sonder
  && !Object.values(STUECK_FARBE).includes(Z_FARBE.platte));
ok("stueckArt liest die kanonischen `stuecke` (Art des letzten Stuecks = rest)",
  (() => { const sg = WZ.tension_columns[0].segments[0]; const n = sg.stuecke.length;
    return stueckArt(WZ, sg, n - 1, true) === "rest" && stueckArt(WZ, sg, 0, false) === "standard"; })());

// stuecke_sicht deckt die gezeichnete Stange lueckenlos ab und endet an ihrer
// Materialoberkante (bei Abschluss inklusive [Z-6]-Ueberstand).
let sichtOk = true, kopplungOk = true, restZuOben = true;
for (const ab of alleZ) for (const st of ab.straenge) {
  const ps = st.stuecke_sicht;
  if (!ps.length) { sichtOk = false; continue; }
  if (Math.abs(ps[0].z0_mm - st.z_unten_mm) > 1e-9) sichtOk = false;
  if (Math.abs(ps[ps.length - 1].z1_mm - st.zeichen_oben_mm) > 1e-9) sichtOk = false;
  if (ps.some((p, i) => i > 0 && Math.abs(p.z0_mm - ps[i - 1].z1_mm) > 1e-9)) sichtOk = false;
  if (ps.some(p => p.z1_mm < p.z0_mm - 1e-9)) sichtOk = false;
  // Der Ueberstand gehoert dem LETZTEN gesetzten Stueck — nicht dem noch nicht montierten
  if (ps.length !== st.kopplungen_mm.length + 1) kopplungOk = false;
  if (st.abgeschlossen && ps[ps.length - 1].art !== "rest") restZuOben = false;
}
ok("stuecke_sicht deckt die gezeichnete Stange lueckenlos bis zur Materialoberkante ab", sichtOk);
ok("Ueberstand zaehlt zum letzten gesetzten Stueck (Stuecke = Kopplungen + 1)", kopplungOk);
ok("abgeschlossene Straenge schliessen mit dem Reststueck ab ([Z-6])", restZuOben);

// Bild: ein Strich je Stueck in der Farbe seiner Art (kein Strich je Strang)
const abZ = alleZ[alleZ.length - 1];
const svgZ = abschnittSvg(WZ, abZ, 900, 430);
const striche = f => (svgZ.match(new RegExp(`<line x1="([\\d.]+)" y1="[\\d.]+" x2="\\1" y2="[\\d.]+" stroke="${f}" stroke-width="${reEsc(stangeSw(WZ))}"`, "g")) || []).length;
const sollJeArt = a => abZ.straenge.reduce((n, st) => n + st.stuecke_sicht.filter(p => p.art === a).length, 0);
ok("Baugruppenbild zeichnet je Stueck einen Strich in der Farbe seiner Art",
  ["standard", "sonder", "rest"].every(a => sollJeArt(a) > 0 && striche(STUECK_FARBE[a]) === sollJeArt(a)));
ok("Baugruppenbild traegt die Zuschnitt-Legende mit den gezeichneten Arten",
  /Zuschnitt:/.test(svgZ) && /Gewindestange 1000 mm/.test(svgZ)
  && svgZ.includes(STUECK_LABEL.sonder) && svgZ.includes(STUECK_LABEL.rest + " (300 mm)"));
ok("die Legende nennt nur Arten, die auch gezeichnet wurden",
  (() => { const s0 = abschnittSvg(WZ, alleZ[0], 900, 430);   // Schnitt 0: nur die erste Stange
    return !s0.includes(STUECK_LABEL.rest) && /Gewindestange 1000 mm/.test(s0)
      && !/Gewindestange 500 mm/.test(s0); })());
ok("Vorschau == Export: die Legende steckt im geteilten SVG, nicht im Modul",
  montageSeitenHtml(WZ, eingaben).includes(svgZ) && montageDokument(WZ, eingaben).includes("Zuschnitt:"));

// Alt-Bundle ohne `stuecke`: leere Sichtliste, Einzellinie, keine Stueckart-Legende (Entscheidung 5)
const wAlt = JSON.parse(JSON.stringify(WZ));
for (const col of wAlt.tension_columns) for (const sg of col.segments) delete sg.stuecke;
const alleAlt = montageAbschnitte(wAlt);
const svgAlt = abschnittSvg(wAlt, alleAlt[alleAlt.length - 1], 900, 430);
ok("Alt-Bundle ohne `stuecke`: stuecke_sicht bleibt leer",
  alleAlt.every(a => a.straenge.every(st => Array.isArray(st.stuecke_sicht) && st.stuecke_sicht.length === 0)));
ok("Alt-Bundle faellt auf die Einzellinie je Strang zurueck (kein Zeichenfehler)",
  (svgAlt.match(new RegExp(`stroke="${STUECK_FARBE.standard}" stroke-width="${reEsc(stangeSw(wAlt))}"`, "g")) || []).length
    === alleAlt[alleAlt.length - 1].straenge.length);
// Der Legendenkasten selbst kann durch die realen Bodenblechstoesse belegt sein (die
// WERDEN gezeichnet und muessen nach [D-4] aufloesbar bleiben); ohne `stuecke` darf aber
// keine STUECKART des Stangenzuschnitts darin stehen. Der Sonderzuschnitt wird als exakter
// Textknoten geprueft, damit der Bodenblech-Eintrag nicht mit ihm verwechselt wird.
ok("Alt-Bundle zeigt KEINE Stueckart-Legende des Stangenzuschnitts (nichts erfinden)",
  !svgAlt.includes(STUECK_LABEL.rest) && !/>Gewindestange \d/.test(svgAlt)
  && !new RegExp(`>${STUECK_LABEL.sonder}<`).test(svgAlt));

// --- Farbrang der Standardlaengen ([D-4], 2026-10-07) -------------------------
// Jede Standardlaenge hat ihre eigene Farbe; maßgebend ist der Rang der Laenge in den
// Standardlaengen DES KATALOGS (absteigend), nicht in den Stuecken einer Wand. Keine Laenge
// ist im Code verdrahtet — die Tests benutzen bewusst Katalogwerte und eine erfundene Fassung.
{
  const KAT5 = JSON.parse(readFileSync(new URL("../../docs/vorlagen/SEMBLA_Standardkatalog-v5.json", import.meta.url), "utf8"));
  const KL = stangenKatalogLaengen(KAT5);
  ok("[D-4] Katalog-Standardlaengen: v5 liefert 1050/820, das Reststueck (rod_rest) zaehlt nicht",
    JSON.stringify(KL) === "[1050,820]" && stangenKatalogLaengen(null).length === 0);
  const KAT6 = JSON.parse(JSON.stringify(KAT5));
  const vorlage = KAT6.produkte.find(p => p.id === "gewindestange-m10-1050");
  KAT6.produkte.push({ ...vorlage, id: "gewindestange-m10-1200", laenge_mm: 1200 },
    { ...vorlage, id: "gewindestange-m10-600", laenge_mm: 600 });
  const KL6 = stangenKatalogLaengen(KAT6);
  ok("[D-4] neue Standardlaenge im Katalog -> waechst ohne Codeaenderung mit (absteigend)",
    JSON.stringify(KL6) === "[1200,1050,820,600]");

  const PSV = { rod_lengths_mm: [1050, 820], rod_rest_mm: 100, rod_overhang_mm: 10 };
  // Hohe Wand (2200 mm): je ein 1050er und 820er Stueck + Sonderzuschnitt + Reststueck;
  // niedrige Wand (1200 mm): NUR ein 820er Stueck (+ Sonderzuschnitt + Reststueck). Beide
  // Hoehen sind Rueckfaelle der festen Folge [Z-9] (Rest unter 200 mm), es gilt [Z-2]; bei
  // 1000 mm entstuende nach [Z-9] ein Zuschnitt aus 1050 und gar kein 820er Stueck.
  const WH = buildWall("Hoch", 3000, 2200, [], null, PSV);
  const WN = buildWall("Niedrig", 3000, 1200, [], null, PSV);
  const stdL = w => [...new Set(wandStangenStuecke(w).filter(p => p.art === "standard").map(p => p.len_mm))].sort((a, b) => b - a);
  ok("[D-4] Voraussetzung: hohe Wand nutzt 1050 und 820, niedrige nur 820",
    JSON.stringify(stdL(WH)) === "[1050,820]" && JSON.stringify(stdL(WN)) === "[820]");
  const f820 = w => stueckFarbe("standard", 820, stangenFarbFolge(w, KL));
  ok("[D-4] 820 mm hat in jeder Wand dieselbe Farbe (Rang im Katalog, nicht in der Wand)",
    f820(WH) === f820(WN) && f820(WN) === STANGEN_PALETTE[1]
    && stueckFarbe("standard", 1050, stangenFarbFolge(WH, KL)) === STANGEN_PALETTE[0]);
  ok("[D-4] ohne Katalogliste gilt die Auswahl der Wand (rod_lengths_mm) — dieselbe Zuordnung",
    stueckFarbe("standard", 820, stangenFarbFolge(WN)) === STANGEN_PALETTE[1]
    && JSON.stringify(stangenFarbFolge(WN)) === "[1050,820]");
  ok("[D-4] Alt-Bundle ohne Laengenliste: deterministisch aus den vorhandenen Laengen",
    (() => { const alt = JSON.parse(JSON.stringify(WH)); delete alt.prestress.rod_lengths_mm;
      return JSON.stringify(stangenFarbFolge(alt)) === "[1050,820]"; })());
  ok("[D-4] Wandlaengen ausserhalb des Katalogs werden HINTEN angehaengt (Katalograng bleibt)",
    JSON.stringify(stangenFarbFolge(WH, [1200, 820])) === "[1200,820,1050]");
  const F6 = stangenFarbFolge(WH, KL6);
  ok("[D-4] neue laengere Katalogfassung: jede Laenge eine eigene Farbe, ueber Waende gleich",
    new Set(KL6.map(x => stueckFarbe("standard", x, F6))).size === 4
    && stueckFarbe("standard", 820, F6) === stueckFarbe("standard", 820, stangenFarbFolge(WN, KL6))
    && stueckFarbe("standard", 820, F6) === stangenFarbe(2));

  // Palette und Erzeugung
  const zehn = Array.from({ length: 12 }, (_, i) => stangenFarbe(i));
  const belegt = belegteKennfarben();
  ok("[D-4] Palette beginnt mit Blau (laengste) und Gruen (zweite)",
    STANGEN_PALETTE[0] === "#1f6feb" && STANGEN_PALETTE[1] === "#3a9d23"
    && STUECK_FARBE.standard === STANGEN_PALETTE[0]);
  ok("[D-4] erzeugte Farben: alle verschieden, keine ist Sonder-Orange oder Reststueckfarbe",
    new Set(zehn).size === zehn.length && !zehn.includes(STUECK_FARBE.sonder)
    && !zehn.includes(STUECK_FARBE.rest) && zehn.every(c => /^#[0-9a-f]{6}$/.test(c)));
  ok("[D-4] die ersten erzeugten Farben halten den Mindestabstand zu allen Kennfarben und Stangen",
    zehn.slice(0, 6).every((c, i) => [...belegt, ...zehn.slice(0, i)]
      .every(x => farbAbstand(c, x) >= STANGEN_ABSTAND_MIN)));
  ok("[D-4] Erzeugung ist deterministisch (gleicher Rang -> gleiche Farbe)",
    stangenFarbe(7) === zehn[7] && stangenFarbe(2) === zehn[2]);
  ok("[D-4] Reststueck ist nicht mehr mit dem Verzahnungs-Violett verwechselbar",
    farbAbstand(STUECK_FARBE.rest, Z_FARBE.verzahnung) >= STANGEN_ABSTAND_MIN
    && farbAbstand(STUECK_FARBE.rest, STUECK_FARBE.sonder) >= STANGEN_ABSTAND_MIN
    && farbAbstand(STANGEN_PALETTE[1], ZWISCHENPUNKT.farbe) >= STANGEN_ABSTAND_MIN);
  ok("[D-4] Driftschutz: jede Kennfarbe der Zeichnung steht in der Abstandspruefung",
    Object.entries(Z_FARBE).filter(([k]) => !k.startsWith("stange"))
      .every(([, v]) => belegt.includes(v))
    && Object.values(Z_BRAND).every(b => belegt.includes(b.farbe)));

  // Legende: nur Gezeichnetes, jede Laenge mit ihrer Farbe
  const LN = stangenLegende(wandStangenStuecke(WN), stangenFarbFolge(WN, KL));
  const LH = stangenLegende(wandStangenStuecke(WH), stangenFarbFolge(WH, KL));
  // T10: je Eintrag die Typen der Baugruppen; STUECK_LABEL.rest heisst „Spannstück“.
  ok("[D-4] Legende der niedrigen Wand: nur 820 mm, Sonderzuschnitt, Spannstueck mit Laenge",
    JSON.stringify(LN.map(e => e.label)) === JSON.stringify(
      ["Gewindestange 820 mm (Unten)", STUECK_LABEL.sonder + " (Oben)", STUECK_LABEL.rest + " (100 mm)"])
    && STUECK_LABEL.rest === "Spannstück"
    && LN[0].farbe === STANGEN_PALETTE[1] && LN[2].farbe === STUECK_FARBE.rest);
  ok("[D-4] Legende der hohen Wand: beide Laengen in Katalogreihenfolge",
    LH.filter(e => e.art === "standard").map(e => e.label).join("|")
      === "Gewindestange 1050 mm (Unten)|Gewindestange 820 mm (Mitte)");
  ok("[D-4] Kopplungsmuttern bekommen keine eigene Stangenfarbe",
    !LH.some(e => /Kopplung/.test(e.label)) && !zehn.includes(SPANN_FARBE.mutter));

  // Baugruppenbild: Striche in der Farbe ihrer Laenge, ueber den Katalog durchgereicht
  const abN = montageAbschnitte(WN);
  const bild = abN.map(a => abschnittSvg(WN, a, 900, 430, { stangen_laengen_mm: KL })).join("");
  ok("[D-4] Modul 5: das 820er Stueck der niedrigen Wand ist gruen, kein Blau-Strich",
    bild.includes(`stroke="${STANGEN_PALETTE[1]}" stroke-width="${stangeSw(WN)}"`)
    && !bild.includes(`stroke="${STANGEN_PALETTE[0]}" stroke-width="${stangeSw(WN)}"`)
    && /Gewindestange 820 mm/.test(bild) && !/Gewindestange 1050 mm/.test(bild));
  ok("[D-4] Modul 5: Seiten und Dokument reichen die Katalogliste an jedes Bild durch",
    montageSeitenHtml(WN, eingaben, { stangen_laengen_mm: KL }).includes(bild.slice(0, 200))
    && montageDokument(WN, eingaben, { stangen_laengen_mm: KL }).includes(`stroke="${STANGEN_PALETTE[1]}"`));
  ok("[D-4] zentraler Export: Montageanleitung faerbt nach dem Katalog",
    montageHtml(WN, eingaben, KAT6).includes(`stroke="${stangenFarbe(2)}" stroke-width="${stangeSw(WN)}"`));
}

// --- Abschnitte der lokalen Wandoberkante (Issue #24, [A-1]/[D-4]) ---------
// `oberkantenAbschnitte()` ist die KANONISCHE Ableitung der horizontalen Abschnitte der
// tatsaechlich gebauten Oberkante — dieselbe Kontur wie `topLagen()`, nur zu maximalen
// Laeufen gleicher Hoehe gefaltet. Sie ist REIN GEOMETRISCH: die Art des oberen
// Anschlusses (Kopfblech/Spannplatte) aendert die Kontur nicht.
{
  // Rechteckwand: genau EIN Abschnitt ueber die volle Laenge
  const aR = oberkantenAbschnitte(WR);
  ok("Rechteck: genau ein Oberkanten-Abschnitt ueber die volle Wandlaenge",
    aR.length === 1 && aR[0].x0_mm === 0 && aR[0].x1_mm === 3000
    && aR[0].hoehe_mm === 2600 && aR[0].lagen === 13);

  // Musterwand AWG mit vier Hoehen 2600/2200/1800/1400 (Fall aus Issue #24)
  const W4 = buildWall("AWG vier Stufen", 4000, 2600, [], null, PS_BLECH, [
    { x0_mm: 1000, x1_mm: 2000, height_mm: 2200 },
    { x0_mm: 2000, x1_mm: 3000, height_mm: 1800 },
    { x0_mm: 3000, x1_mm: 4000, height_mm: 1400 },
  ]);
  const a4 = oberkantenAbschnitte(W4);
  ok("AWG-Staffelung: vier Abschnitte 2600/2200/1800/1400",
    a4.length === 4 && a4.map(a => a.hoehe_mm).join(",") === "2600,2200,1800,1400");
  ok("AWG-Staffelung: Abschnittsgrenzen lueckenlos 0/1000/2000/3000/4000",
    a4[0].x0_mm === 0 && a4[3].x1_mm === 4000
    && a4.every((a, i) => i === 0 || a.x0_mm === a4[i - 1].x1_mm));
  ok("AWG-Staffelung: jeder Abschnitt liegt auf der lokalen Oberkante JEDER seiner Spalten",
    (() => { const tl = topLagen(W4), G = W4.grid_mm, C = W4.course_mm;
      return a4.every(a => { for (let k = a.x0_mm / G; k < a.x1_mm / G; k++)
        if (tl[k] * C !== a.hoehe_mm) return false; return true; }); })());
  // Summenparitaet zu top_plate und zur Stuecklisten-BOM ([A-1])
  const summe4 = a4.reduce((s, a) => s + (a.x1_mm - a.x0_mm), 0);
  ok("AWG-Staffelung: Summe der Abschnittslaengen == top_plate.laenge_mm",
    summe4 === W4.top_plate.laenge_mm);
  ok("AWG-Staffelung: Modulzahl aus den Abschnitten == BOM-Kopfblechmodule",
    Math.ceil(summe4 / W4.prestress.blech_mm) === semblaBom(W4).stahlblech_module_kopf);

  // Rein geometrisch: Spannplatte statt Kopfblech laesst die Kontur unveraendert
  const W4sp = buildWall("AWG vier Stufen (Spannplatte)", 4000, 2600, [], null,
    { top_connection: "spannplatte" }, W4.steps);
  ok("Kontur ist unabhaengig von der Anschlussart (Spannplatte == Blech)",
    JSON.stringify(oberkantenAbschnitte(W4sp)) === JSON.stringify(a4) && W4sp.top_plate === null);

  // Stufe auf Hoehe 0: dort steht keine Wand -> kein Abschnitt, echte Luecke
  const W0 = buildWall("Wand mit Aussparung", 4000, 2600, [], null, PS_BLECH,
    [{ x0_mm: 1000, x1_mm: 2000, height_mm: 0 }]);
  const a0 = oberkantenAbschnitte(W0);
  ok("Stufe auf Hoehe 0 erzeugt keinen schwebenden Abschnitt (echte Luecke)",
    a0.length === 2 && a0[0].x1_mm === 1000 && a0[1].x0_mm === 2000
    && a0.reduce((s, a) => s + (a.x1_mm - a.x0_mm), 0) === W0.top_plate.laenge_mm);
}

// --- 13) stangenStuecke(): die EINE Zeichengeometrie der Stuecke ([D-4]/[Z-6]) ----------
// Getrennt von stangenEnden(): dort sind es KOPPLUNGSHOEHEN (letzter Wert = Segmentende, ohne
// Ueberstand), hier die zu zeichnenden Spannen (letztes Stueck bis zur Materialoberkante).
{
  const WU = buildWall("Ueberstand", 2000, 2600, [], null,
    { rod_lengths_mm: [1000], rod_rest_mm: 100, rod_overhang_mm: 10 });
  const sg = WU.tension_columns[0].segments[0];
  const st = stangenStuecke(WU, sg);
  ok("stangenStuecke: ein Eintrag je reales Stueck", st.length === sg.stuecke.length);
  ok("stangenStuecke: Laengen und Arten kommen unveraendert aus dem Wandelement",
    st.every((p, i) => p.len_mm === sg.stuecke[i].len_mm && p.art === sg.stuecke[i].art));
  ok("stangenStuecke: die Stuecke stossen luecken- und ueberlappungsfrei aneinander",
    st[0].z0_mm === sg.z0_mm && st.every((p, i) => i === 0 || p.z0_mm === st[i - 1].z1_mm));
  ok("[Z-6] das letzte Stueck reicht um den Ueberstand ueber das Segmentende",
    st[st.length - 1].z1_mm === sg.z1_mm + sg.ueberstand_mm
    && st[st.length - 1].z1_mm - st[st.length - 1].z0_mm === st[st.length - 1].len_mm);
  ok("[Z-6] gezeichnete Gesamtlaenge == bestuecktes Material (`bedarf_mm`)",
    st.reduce((a, p) => a + (p.z1_mm - p.z0_mm), 0) === sg.bedarf_mm);
  ok("stangenEnden bleibt die Kopplungsableitung (letzter Wert = Segmentende)",
    stangenEnden(WU, sg)[sg.stuecke.length - 1] === sg.z1_mm);

  // Reststueck == Ueberstand: die Spanne darf nicht auf 0 zusammenfallen.
  const WK = buildWall("kurz", 2000, 2600, [], null,
    { rod_lengths_mm: [1000], rod_rest_mm: 10, rod_overhang_mm: 10 });
  const sk = stangenStuecke(WK, WK.tension_columns[0].segments[0]);
  ok("[Z-6] Reststueck == Ueberstand behaelt eine Spanne > 0",
    sk[sk.length - 1].art === "rest" && sk[sk.length - 1].z1_mm - sk[sk.length - 1].z0_mm === 10);

  // Segment ohne Oberkantenbezug (Bruestung an einer Oeffnung) bleibt bit-genau wie zuvor.
  const WF = buildWall("Fenster", 3000, 2600, [new Opening(6, 10, 4, 10, "fenster")], null,
    { rod_lengths_mm: [1000], rod_rest_mm: 100, rod_overhang_mm: 10 });
  const bru = WF.tension_columns.flatMap(c => c.segments).find(g => g.z1_mm < WF.height_mm);
  ok("Testwand hat ein Segment ohne Oberkantenbezug (Voraussetzung)", !!bru && !bru.ueberstand_mm);
  ok("[Z-6] Segment ohne Oberkantenbezug endet exakt am Segmentende",
    stangenStuecke(WF, bru).slice(-1)[0].z1_mm === bru.z1_mm);

  // Unbestimmte Zerlegung: leeres `stuecke` heisst Konflikt, nicht Altstand.
  const WL = buildWall("lang", 2000, 2600, [], null,
    { rod_lengths_mm: [1000], rod_rest_mm: 5000, rod_overhang_mm: 10 });
  const sl = WL.tension_columns[0].segments[0];
  ok("[Z-6] leeres `stuecke` (Konflikt) liefert keine Zeichengeometrie",
    sl.zuschnitt_konflikt === "reststueck_zu_lang" && stangenStuecke(WL, sl).length === 0);

  // Alt-Bundle OHNE das Feld faellt weiterhin auf die gleichmaessige Aufteilung zurueck.
  const alt = { ...WU, rod_mm: 1100,
    tension_columns: [{ k: 0, x_mm: 62.5, segments: [{ z0_mm: 0, z1_mm: 2200, gewindestangen: 2 }] }] };
  const sa = stangenStuecke(alt, alt.tension_columns[0].segments[0]);
  ok("Alt-Bundle ohne `stuecke`: gleichmaessige Aufteilung, Ende am Segmentende",
    sa.length === 2 && sa[0].z1_mm === 1100 && sa[1].z1_mm === 2200
    && sa.every(p => p.art === "standard"));
}

// --- 14) Modul 5: das abgeschlossene Segment zeigt den Ueberstand ebenfalls ([D-4]) -----
{
  const WU = buildWall("Ueberstand-M5", 2000, 2600, [], null,
    { rod_lengths_mm: [1000], rod_rest_mm: 100, rod_overhang_mm: 10 });
  const letzte = montageAbschnitte(WU).slice(-1)[0];
  const mitRest = letzte.straenge.filter(s => (s.stuecke_sicht || []).some(p => p.art === "rest"));
  ok("letzter Baugruppenabschnitt zeigt Reststuecke (Voraussetzung)", mitRest.length > 0);
  ok("[Z-6] das Reststueck im Baugruppenbild endet an der Materialoberkante, nicht am Segmentende",
    mitRest.every(s => {
      const p = s.stuecke_sicht[s.stuecke_sicht.length - 1];
      return p.art === "rest" && p.z1_mm === s.seg_z1_mm + 10 && p.z1_mm - p.z0_mm === 100;
    }));
}


// --- 15) Reale Bodenblechteile und ihre Stoesse im Bild (#91, [A-10]/[A-11]/[A-12]) ----
// Die Zerlegung gehoert dem Rechenkern; Modul 5 darf sie nur ZEIGEN. Geprueft wird am
// echten Pfad: buildWall -> abschnittSvg/konturSvg -> erzeugtes SVG.
{
  // Alle Blechrechtecke eines Bildes an der y-Position des Wandfusses, in Zeichenreihenfolge.
  // Literale Regexe (keine `new RegExp`-Zeichenketten): die Farbwerte stehen ausgeschrieben,
  // damit die Zusicherung nicht an einer Escaping-Ebene haengt. #5b6673 = FARBE.stahl,
  // #e60000 = BLECH_SONDER.farbe ([A-10], rot seit 08.12.2026), #13202e = FARBE.kontur.
  const RE_BLECH = /<rect(?: class="bbsonder")? x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"[^>]*fill="(#5b6673|#e60000)"/g;
  ok("[D-4] Testfarben sind die kanonischen Werte des Darstellungsschluessels",
    BLECH_SONDER.farbe === "#e60000" && Z_FARBE.stahl === "#5b6673"
    && BLECHSTOSS.farbe === "#fff" && STUECK_FARBE.sonder === "#e8702a");
  const rects = (svg) => {
    const alle = [...svg.matchAll(RE_BLECH)]
      .map(m => ({ x: +m[1], y: +m[2], w: +m[3], h: +m[4], sonder: m[5] === "#e60000" }));
    return alle.length ? alle.filter(r => r.y === alle[0].y) : [];
  };
  // Stosslinien beginnen auf der OBERKANTE des Blechstreifens; die gleichfarbige weisse
  // Linie des Legendenfeldes steht tiefer im Blatt und wird ueber ihre y-Position
  // ausgeschlossen. Erfasst werden beide Enden, damit die Blechhoehe pruefbar bleibt (#91).
  const stossLinien = (svg) => {
    const r = rects(svg);
    if (!r.length) return [];
    return [...svg.matchAll(/<line x1="([\d.]+)" y1="([\d.]+)" x2="([\d.]+)" y2="([\d.]+)" stroke="#fff"/g)]
      .filter(m => +m[2] === r[0].y && +m[1] === +m[3])
      .map(m => ({ x: +m[1], y0: +m[2], y1: +m[4] }))
      .sort((a, b) => a.x - b.x);
  };
  const stossX = (svg) => stossLinien(svg).map(l => l.x);

  // (a) Mehrteilig, ungleiche Teile -> genau die kanonischen Stoesse, KEINE Modulfugen
  const WM = buildWall("Blech-mehr", 4625, 2600, [], null, { blech_lengths_mm: [1250, 625, 375, 250] });
  const teileM = bodenblechTeile(WM);
  ok("[A-10] Testwand hat mehrere Teile Spannblech unten ungleicher Laenge (Voraussetzung)",
    teileM.length > 2 && new Set(teileM.map(t => t.raster_mm)).size > 1
    && teileM.every(t => t.art === "standard"));
  const abM = montageAbschnitte(WM), bildM = abschnittSvg(WM, abM[abM.length - 1], 900, 430);
  const rM = rects(bildM);
  ok("Modul 5 zeichnet je Teil Spannblech unten genau ein Rechteck, in Reihenfolge",
    rM.length === teileM.length
    && rM.every((r, i) => Math.abs(r.x - rM[0].x - teileM[i].x0_mm * (rM[0].w / teileM[0].raster_mm)) < 1e-6));
  const scM = rM[0].w / teileM[0].raster_mm;
  ok("[#91] Σ gezeichnete Teilbreiten == Wandlaenge (Rastermass, nicht Bauteilmass)",
    Math.abs(rM.reduce((a, r) => a + r.w, 0) - WM.length_mm * scM) < 1e-9
    // jede Breite ist das RASTERMASS; das um BLECH_SPIEL kuerzere Bauteilmass waere messbar
    // schmaler und wuerde die Summe unter die Wandlaenge druecken.
    && rM.every((r, i) => Math.abs(r.w - teileM[i].raster_mm * scM) < 1e-9)
    && rM.every((r, i) => Math.abs(r.w - (teileM[i].raster_mm - 2) * scM) > 1e-6)
    && teileM.some(t => t.raster_mm !== teileM[0].raster_mm));
  ok("[A-11] Stosslinien liegen genau an den kumulierten Rastermassen",
    stossX(bildM).length === bodenblechStoesse(WM).length
    && bodenblechStoesse(WM).every((xm, i) => Math.abs(stossX(bildM)[i] - (rM[0].x + xm * scM)) < 1e-6));
  ok("[#91] keine fiktiven gleichmaessigen Modulfugen (Stoesse != Vielfache von modul_mm)",
    bodenblechStoesse(WM).some(xm => xm % WM.base_plate.modul_mm !== 0));
  // #91: die Marke ist WEISS und liegt vollstaendig IM Blechstreifen. Geprueft wird beides
  // am erzeugten Bild: die Farbe ueber den Darstellungsschluessel, die Hoehe gegen die
  // Blechhoehe des gezeichneten Teilrechtecks — sie darf nicht darunter herausragen.
  ok("[#91] jede Stossmarke ist weiss und reicht hoechstens von Blechober- bis -unterkante",
    (() => {
      const ls = stossLinien(bildM);
      if (ls.length !== bodenblechStoesse(WM).length || !ls.length) return false;
      const oben = rM[0].y, unten = rM[0].y + rM[0].h;
      return ls.every(l => l.y0 === oben && l.y1 > l.y0 && l.y1 <= unten + 1e-9);
    })());
  ok("[#91] die alte Konturfarbe kommt als Stossmarke nicht mehr vor",
    BLECHSTOSS.farbe === "#fff"
    && ![...bildM.matchAll(/<line x1="([\d.]+)" y1="([\d.]+)" [^>]*stroke="#13202e"/g)]
      .some(m => +m[2] === rM[0].y));
  ok("Wandueberblick zeigt dieselben kanonischen Stosspositionen wie das Baugruppenbild",
    (() => {
      const k = konturSvg(WM, null, 900, 250), rk = rects(k), sk = stossX(k);
      const sck = rk[0].w / teileM[0].raster_mm;
      return rk.length === teileM.length && sk.length === bodenblechStoesse(WM).length
        && bodenblechStoesse(WM).every((xm, i) => Math.abs(sk[i] - (rk[0].x + xm * sck)) < 1e-6);
    })());

  // (b) Erzwungener Sonderzuschnitt: eigene Position, Farbe UND nicht farbliches Merkmal
  const WS = buildWall("Blech-sonder", 2000, 2600, [], null, { blech_lengths_mm: [1250] });
  const teileS = bodenblechTeile(WS);
  ok("[A-10] erzwungener Sonderzuschnitt am Wandende (Voraussetzung)",
    teileS.length === 2 && teileS[1].art === "sonder" && teileS[1].x0_mm === 1250
    && teileS[1].raster_mm === 750);
  const abS = montageAbschnitte(WS), bildS = abschnittSvg(WS, abS[abS.length - 1], 900, 430);
  const rS = rects(bildS);
  ok("Sonderzuschnitt steht an seiner Position und ist farblich gekennzeichnet",
    rS.length === 2 && !rS[0].sonder && rS[1].sonder
    && Math.abs(rS[1].x - (rS[0].x + rS[0].w)) < 1e-9);
  // Seit dem AGW-Termin vom 2026-09-28 ohne Schraffur; seit 08.12.2026 ([A-10], Felix Bauroth)
  // ROT gefuellt mit rotem Rand statt orange: die frueheren senkrechten Schraffurstriche
  // INNERHALB des Teils duerfen nicht mehr vorkommen.
  const schraffur = (svg, r) =>
    [...svg.matchAll(/<line x1="([\d.]+)" y1="([\d.]+)" x2="([\d.]+)" y2="([\d.]+)" stroke="#3a4350"/g)]
      .map(m => ({ x1: +m[1], y0: +m[2], x2: +m[3], y1: +m[4] }))
      .filter(t => t.x1 === t.x2 && t.y1 > t.y0 && t.x1 > r.x && t.x1 < r.x + r.w);
  ok("[A-10] Sonderzuschnitt ist rot gefuellt und rot umrandet, ohne Schraffur",
    schraffur(bildS, rS[1]).length === 0 && schraffur(bildS, rS[0]).length === 0
    && /<rect class="bbsonder" [^>]*fill="#e60000" stroke="#e60000"/.test(bildS)
    && !/fill="#e8702a"[^>]*\/>/.test(bildS.slice(0, bildS.indexOf('class="bbsonder"') + 200)));
  ok("[D-4] die Legende benennt Blechstoss und Spannblech unten – Sonderzuschnitt in Worten",
    /Blechstoß/.test(bildS) && bildS.includes(BLECH_SONDER.label + "<")
    && !/schraffiert/.test(bildS));

  // (c) Alt-Wandelement ohne `teile`: EIN durchgehendes Blech, nichts erfunden
  const WA = JSON.parse(JSON.stringify(WM));
  delete WA.base_plate.teile;
  // (d) Bodenblech-AUSSPARUNGEN (#138, [A-28]/[A-29]): massstaeblich gezeichnet und vom
  // Blechstoss EINDEUTIG unterschieden — andere Farbe UND anderes Symbol.
  {
    const WL = buildWall("Blech-luecke", 4000, 2600, [], null,
      { blech_lengths_mm: [1250, 625, 375, 250],
        base_plate_aussparungen_grid: [0, 16, 17] });
    const luecken = bodenblechAussparungen(WL);
    ok("[A-28] Testwand fuehrt zwei kanonische Luecken, davon eine aus zwei Feldern",
      luecken.length === 2 && luecken[0].laenge_mm === 125 && luecken[1].laenge_mm === 250
      && JSON.stringify(luecken) === JSON.stringify(WL.base_plate.aussparungen));
    const abL = montageAbschnitte(WL), bildL = abschnittSvg(WL, abL[abL.length - 1], 900, 430);
    const rL = rects(bildL), scL = rL.length ? rL[0].w / bodenblechTeile(WL)[0].raster_mm : 0;
    // Zeichennullpunkt der Wand aus dem ERSTEN gezeichneten Teil und seiner Weltlage.
    const x0L = rL.length ? rL[0].x - bodenblechTeile(WL)[0].x0_mm * scL : 0;
    ok("[A-29] je belegtem Bereich Teile, aber KEIN Rechteck ueber einer Luecke",
      rL.length === bodenblechTeile(WL).length
      && !rL.some(r => luecken.some(l => r.x < x0L + l.x1_mm * scL - 1e-9
        && r.x + r.w > x0L + l.x0_mm * scL + 1e-9)));
    ok("[#138] die Summe der gezeichneten Teilbreiten ist die BELEGTE Laenge",
      Math.abs(rL.reduce((a, r) => a + r.w, 0) - WL.base_plate.laenge_mm * scL) < 1e-9
      && WL.base_plate.laenge_mm === WL.length_mm - luecken.reduce((a, l) => a + l.laenge_mm, 0));
    // Die Marke: je Luecke genau ein gestrichelter Umriss in der Kennfarbe, massstaeblich.
    const marken = [...bildL.matchAll(/<rect class="bbaus" x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)" fill="none" stroke="([^"]+)"/g)]
      .map(m => ({ x: +m[1], y: +m[2], w: +m[3], h: +m[4], farbe: m[5] }));
    ok("[#138] je kanonischer Luecke genau eine massstaebliche Marke",
      marken.length === luecken.length
      && marken.every((r, i) => Math.abs(r.w - luecken[i].laenge_mm * scL) < 1e-9)
      && marken.every(r => Math.abs(r.h - rL[0].h) < 1e-9 && r.y === rL[0].y));
    ok("[D-4] die Marke traegt die Kennfarbe des Darstellungsschluessels",
      marken.every(r => r.farbe === AUSSPARUNG.farbe)
      && AUSSPARUNG.farbe !== BLECHSTOSS.farbe && AUSSPARUNG.farbe !== Z_FARBE.stahl);
    // Nicht farbliches Merkmal: das Kreuz (zwei SCHRAEGE Linien je Luecke). Die Stossmarke ist
    // eine senkrechte Linie und hat nie eine schraege — die beiden sind damit auch im
    // Schwarz-Weiss-Ausdruck nicht zu verwechseln.
    const schraeg = [...bildL.matchAll(new RegExp('<line x1="([\\d.]+)" y1="([\\d.]+)" x2="([\\d.]+)" y2="([\\d.]+)" stroke="' + AUSSPARUNG.farbe + '"', "g"))]
      // Nur die Linien IM Blechstreifen — das gleichfarbige Legendenfeld steht tiefer im Bild.
      .filter(m => m[1] !== m[3] && m[2] !== m[4]
        && Math.min(+m[2], +m[4]) >= rL[0].y - 1e-9
        && Math.max(+m[2], +m[4]) <= rL[0].y + rL[0].h + 1e-9);
    ok("[#138] Aussparung und Blechstoss sind NICHT dasselbe Symbol",
      // Der Stoss: senkrechte weisse Linie IM Streifen, genau an den realen Stoessen.
      stossLinien(bildL).length === bodenblechStoesse(WL).length
      && stossLinien(bildL).every(l => l.y0 === rL[0].y)
      // Die Aussparung: offener Umriss in eigener Farbe PLUS zwei schraege Linien je Luecke —
      // eine Form, die die Stossmarke nie hat.
      && schraeg.length === 2 * luecken.length
      && marken.every(r => r.farbe !== BLECHSTOSS.farbe));
    ok("[A-21]/[#138] eine Aussparungskante wird NICHT als Blechstoss gezeichnet",
      bodenblechStoesse(WL).every(x => !luecken.some(l => l.x0_mm === x || l.x1_mm === x)));
    ok("[D-4] die Legende benennt die Aussparung in Worten, getrennt vom Blechstoss",
      bildL.includes(AUSSPARUNG.label) && bildL.includes(BLECHSTOSS.label));
    // Gegenprobe: ohne Aussparungen entsteht nichts Neues.
    ok("[#138] eine Wand ohne Aussparungen bleibt bildgleich (keine Marke, keine Legende)",
      !/<rect class="bbaus"/.test(bildM) && !bildM.includes(AUSSPARUNG.label)
      && bodenblechAussparungen(WM).length === 0);
  }

  ok("Alt-Fall: bodenblechTeile liefert genau ein Teil ueber die volle Laenge",
    (() => { const t = bodenblechTeile(WA);
      return t.length === 1 && t[0].x0_mm === 0 && t[0].raster_mm === WA.length_mm
        && t[0].art === "standard" && bodenblechStoesse(WA).length === 0; })());
  const abA = montageAbschnitte(WA), bildA = abschnittSvg(WA, abA[abA.length - 1], 900, 430);
  const rA = rects(bildA);
  ok("Alt-Fall: Baugruppenbild zeigt EIN durchgehendes Spannblech unten ohne Stosslinie",
    rA.length === 1 && Math.abs(rA[0].w - WA.length_mm * scM) < 1e-9
    && stossX(bildA).length === 0 && !rA[0].sonder);
  ok("Alt-Fall: Wandueberblick zeigt ebenfalls EIN durchgehendes Spannblech unten",
    (() => { const k = konturSvg(WA, null, 900, 250);
      return rects(k).length === 1 && stossX(k).length === 0; })());
  ok("Alt-Fall: keine erfundene Blech-Legende (weder Stoss noch Sonderzuschnitt)",
    !/Blechstoß/.test(bildA) && !/Spannblech unten Sonderzuschnitt/.test(bildA));

  // (d) Vorschau == Export: das Blech steckt im GETEILTEN SVG, nicht im Modul
  ok("[D-6] die Teilfolge steckt im geteilten Baugruppen-SVG (Vorschau == Export)",
    montageDokument(WS, eingaben).includes(bildS));
}

// --- Spannkomponenten als vereinfachte Seitenansicht ([D-4], #110/#106) ----
//
// Geprueft wird die GEMEINSAME Symbolquelle, aus der Modul 1 und Modul 7 zeichnen: eine
// Funktion je Bauteil, FESTE Symbolmasse in Papier-mm und die Kennfarben unveraendert. Das
// Kernkriterium von #106 ist die Unabhaengigkeit von der Wandgroesse: derselbe Aufruf muss
// bei jeder Wandlaenge und auf jedem Blattmasstab dieselbe Zeichenkette liefern.
{
  const E1 = SPANN_EINHEIT.ansicht, E7 = SPANN_EINHEIT.blatt;
  const scM1 = (1000 - 2 * 46) / WR.length_mm;   // Modul-1-Ansicht dieses Wandelements
  const scM7 = 1 / 20;                           // Blatt 1:20
  const num = (s, attr) => [...s.matchAll(new RegExp(attr + '="([-\\d.]+)"', "g"))].map(m => +m[1]);
  const hoehe = s => num(s, "height")[0];
  const breite = s => num(s, "width")[0];

  ok("[#110] Kennfarben von Spannplatte und Mutter sind die bisherigen Werte",
    SPANN_FARBE.platte === "#14559c" && SPANN_FARBE.mutter === "#0b3a73");
  // 2026-10-07: Schraube und Kopplungsmutter tragen eigene Kennfarben. Die Kopplungsmutter ist
  // ein kraeftiges Pink, das weder mit dem Reststueck noch mit dem Ausgleichspunkt verwechselbar
  // ist (Abstand mindestens wie bei den erzeugten Stangenfarben), und beide sind belegt.
  ok("[2026-10-07] Schraube und Kopplungsmutter haben eigene, unterscheidbare Kennfarben",
    Object.keys(SPANN_FARBE).sort().join() === "kupplung,mutter,platte,schraube"
    && new Set(Object.values(SPANN_FARBE)).size === 4
    && farbAbstand(SPANN_FARBE.kupplung, STUECK_FARBE.rest) >= STANGEN_ABSTAND_MIN
    && farbAbstand(SPANN_FARBE.kupplung, AUSGLEICHSPUNKT.farbe) >= STANGEN_ABSTAND_MIN
    && [...STANGEN_PALETTE, STUECK_FARBE.standard].every(c =>
      farbAbstand(SPANN_FARBE.kupplung, c) >= STANGEN_ABSTAND_MIN
      && farbAbstand(SPANN_FARBE.schraube, c) >= STANGEN_ABSTAND_MIN)
    && belegteKennfarben().includes(SPANN_FARBE.kupplung)
    && belegteKennfarben().includes(SPANN_FARBE.schraube)
    && belegteKennfarben().filter(c => c !== SPANN_FARBE.schraube)
      .every(c => farbAbstand(SPANN_FARBE.schraube, c) >= STANGEN_ABSTAND_MIN));
  ok("[#110] die Zeichnung (Modul 7) verdrahtet genau diesen Schluessel, kein zweiter Farbsatz",
    Z_FARBE.platte === SPANN_FARBE.platte && Z_FARBE.mutter === SPANN_FARBE.mutter);

  const mu = mutterSvg(100, 200, E1), ku = kopplungsmutterSvg(100, 200, E1);
  // #106: die ueberstehenden Stirnkanten aus #110 sind ERSATZLOS entfallen — sie lasen sich
  // als Serifen am Bauteil. Das Symbol ist genau EIN Rechteck, ohne Kreis und ohne Vieleck.
  ok("[#106] Mutter und Kopplungsmutter sind ein reines Rechteck OHNE Stirnkanten (keine Serifen)",
    /^<rect /.test(mu) && !/<line /.test(mu) && (mu.match(/<rect /g) || []).length === 1
    && !/<circle/.test(mu) && !/<polygon/.test(mu)
    && /^<rect /.test(ku) && !/<line /.test(ku) && !/<circle/.test(ku) && !/<polygon/.test(ku));
  ok("[2026-10-07] die Mutter traegt die Mutterfarbe, die Kopplungsmutter ihre eigene (Pink)",
    mu.includes(SPANN_FARBE.mutter) && ku.includes(SPANN_FARBE.kupplung)
    && !ku.includes(SPANN_FARBE.mutter));
  // Das Akzeptanzkriterium aus #110 gilt weiter: MESSBAR laenger, nicht nur "etwas groesser".
  ok("[#110] die Kopplungsmutter ist messbar laenger als die normale Mutter (Faktor 2,5)",
    hoehe(ku) > hoehe(mu) && Math.abs(hoehe(ku) / hoehe(mu) - 2.5) < 1e-9);
  ok("[#110] beide Zylinder haben dieselbe Breite (dasselbe Gewinde)",
    Math.abs(breite(ku) - breite(mu)) < 1e-9);
  ok("[#110] der Zylinder ist auf seine Einbauhoehe zentriert",
    Math.abs((num(mu, "y")[0] + hoehe(mu) / 2) - 200) < 1e-9);
  // #106/[A-19]: `auf` ist der Unterschied zwischen "zentriert auf der Kante" und "liegt auf
  // der Kante". Genau das fehlte am Fuss und an der Spannmutter.
  ok("[#106] mit `auf` SITZT das Bauteil auf der Kante, statt sie zu halbieren",
    (() => { const a = mutterSvg(100, 200, E1, { auf: true });
      return Math.abs((num(a, "y")[0] + hoehe(a)) - 200) < 1e-9 && num(a, "y")[0] < 200; })());

  // --- Das Kernkriterium von #106: KEINE Abhaengigkeit von der Wandgroesse -----------------
  // Gilt fuer den MASSLOSEN Zweig: seit #97 zeichnet die Kopplungsmutter ihre Hoehe
  // masstabsgetreu, sobald der Aufrufer `hoehe_mm`/`sc` hereingibt (eigener Block unten). Ohne
  // dieses Mass — und fuer die normale Mutter immer — bleibt das Symbolmass die eine Groesse.
  ok("[#106] OHNE reales Mass ist die Hoehe fest in Papier-mm (Hoehe = SPANN_MM x Einheit)",
    Math.abs(hoehe(mutterSvg(0, 0, E7)) - SPANN_MM.mutter_h) < 1e-9
    && Math.abs(hoehe(kopplungsmutterSvg(0, 0, E7)) - SPANN_MM.kupplung_h) < 1e-9
    && Math.abs(breite(mutterSvg(0, 0, E7)) - SPANN_MM.d) < 1e-9);
  ok("[#106] OHNE reales Mass zeichnet dieselbe Ansicht dasselbe Bauteil bei JEDER Wandlaenge gleich",
    mutterSvg(0, 0, E1) === mutterSvg(0, 0, SPANN_EINHEIT.ansicht)
    && kopplungsmutterSvg(0, 0, E1) === kopplungsmutterSvg(0, 0, SPANN_EINHEIT.ansicht));
  // #97: `sc` ist seit dem Spannmutter-Paket ein regulaerer Optionsweg der normalen Mutter —
  // die Quelltextprobe darauf ist damit hinfaellig und durch die VERHALTENSprobe ersetzt:
  // OHNE reales Bauteilmass bleibt `sc` wirkungslos, die Mutter haengt also weder an
  // Lagenhoehe noch an Wandmasstab. Die Lagenprobe bleibt unveraendert.
  ok("[#106] ohne reales Mass ist die Mutter unabhaengig von jedem Wandmasstab",
    mutterSvg(0, 0, E7).length > 0
    && [1 / 20, 1 / 50, 1 / 100, 60 / 200].every(q => mutterSvg(0, 0, E7, { sc: q })
      === mutterSvg(0, 0, E7))
    && !/lage/.test(mutterSvg.toString()) && !/lage/.test(kopplungsmutterSvg.toString()));
  ok("[#106] Ansicht und Blatt fuehren dasselbe Symbol in ihren eigenen Einheiten",
    Math.abs(hoehe(mutterSvg(0, 0, E1)) / E1 - hoehe(mutterSvg(0, 0, E7)) / E7) < 1e-12
    && E7 === 1 && E1 > 1);

  // --- Schraube am Wandfuss ([A-19], #97) --------------------------------------------------
  {
    const blech = 6, yb = 300;
    const sr = schraubeSvg(100, yb, E1, blech);
    const ys = num(sr, "y"), hs = num(sr, "height"), bs = num(sr, "width");
    ok("[#97] die Schraube sind ZWEI Zylinder: Schaft und Kopf",
      (sr.match(/<rect /g) || []).length === 2 && !/<circle/.test(sr) && !/<polygon/.test(sr)
      && sr.includes(SPANN_FARBE.schraube) && !sr.includes(SPANN_FARBE.mutter));
    // Aussage des SYMBOLZWEIGS (Aufruf ohne Masse). Seit 2026-10-07 gilt sie auch auf dem
    // masstabsgetreuen Zweig wieder: Kopf = SW, Schaft = Gewinde (s. eigener Block unten).
    ok("[#97] ohne Schluesselweite ist der Kopf dicker als der Schaft (Symbolzweig)",
      bs[1] > bs[0] && Math.abs(bs[0] - SPANN_MM.schaft_d * E1) < 1e-9
      && Math.abs(bs[1] - SPANN_MM.kopf_d * E1) < 1e-9);
    ok("[#97] der Kopf ragt UNTER dem Spannblech unten heraus (vollstaendig unter der Blechunterkante)",
      Math.abs(ys[1] - (yb + blech)) < 1e-9 && ys[1] + hs[1] > yb + blech);
    ok("[#97] der Schaft steckt zur HAELFTE in der aufsitzenden Kopplungsmutter ([A-19])",
      Math.abs(ys[0] - (yb - SPANN_MM.kupplung_h * E1 / 2)) < 1e-9
      && Math.abs((ys[0] + hs[0]) - (yb + blech)) < 1e-9);
    ok("[#97] Kopf und Schaft schliessen an der Blechunterkante lueckenlos aneinander",
      Math.abs((ys[0] + hs[0]) - ys[1]) < 1e-9);
    ok("[#106] auch die Schraube ist masstabsunabhaengig (feste Papier-mm)",
      Math.abs(num(schraubeSvg(0, 0, E7, 0), "width")[1] - SPANN_MM.kopf_d) < 1e-9);
  }

  // --- Masstabsgetreue Hoehe der Kopplungsmutter (#97) --------------------------------------
  // Dieselbe Zusicherungsreihe wie bei der Plattendicke: reales Mass, Unterscheidbarkeit zweier
  // Katalogprodukte, keine Untergrenze, Lagerichtigkeit, unveraenderter Durchmesser und
  // Bit-Gleichheit ohne Mass. Die Hoehe ist das DOPPELTE des Fussoffsets aus #92 ([A-19]) —
  // gerechnet wird das beim Aufrufer, hereingegeben wird hier das fertige Bauteilmass.
  {
    const scM1 = 60 / 200;          // Modul 1: viewBox-Einheiten je mm (fester Ansichtsmasstab)
    const kuU = kopplungsmutterSvg(100, 200, E1);          // ohne Mass = Symbolmass
    ok("[#97] die Mutternhoehe ist masstabsgetreu `hoehe_mm * sc`",
      Math.abs(hoehe(kopplungsmutterSvg(100, 200, E1, { hoehe_mm: 30, sc: scM1 })) - 30 * scM1)
        < 1e-9);
    ok("[#97] zwei Katalogprodukte ergeben sichtbar verschieden hohe Muttern",
      (() => {
        const h30 = hoehe(kopplungsmutterSvg(0, 0, E1, { hoehe_mm: 30, sc: scM1 }));
        const h45 = hoehe(kopplungsmutterSvg(0, 0, E1, { hoehe_mm: 45, sc: scM1 }));
        return Math.abs(h45 - 45 * scM1) < 1e-9 && h45 > h30
          && Math.abs(h45 / h30 - 1.5) < 1e-9; })());
    // RUECKFALL-Gegenprobe: OHNE Schluesselweite bleibt der Durchmesser das Symbolmass, auch
    // wenn die Hoehe real ist. Die masstabsgetreue Breite steht im eigenen Block weiter unten.
    ok("[#97] ohne Schluesselweite bleibt der Durchmesser das feste Symbolmass",
      Math.abs(breite(kopplungsmutterSvg(0, 0, E1, { hoehe_mm: 30, sc: scM1 }))
        - SPANN_MM.d * E1) < 1e-9
      && Math.abs(breite(kuU) - SPANN_MM.d * E1) < 1e-9);
    ok("[#97] sie bleibt auf ihre Stosshoehe zentriert — auch mit realem Mass",
      (() => { const k = kopplungsmutterSvg(100, 200, E1, { hoehe_mm: 30, sc: scM1 });
        return Math.abs((num(k, "y")[0] + hoehe(k) / 2) - 200) < 1e-9; })());
    ok("[#97] mit `auf` LIEGT sie weiterhin auf der Kante — auch mit realem Mass",
      (() => { const k = kopplungsmutterSvg(100, 200, E1, { hoehe_mm: 30, sc: scM1, auf: true });
        return Math.abs((num(k, "y")[0] + hoehe(k)) - 200) < 1e-9 && num(k, "y")[0] < 200; })());
    ok("[#97] eine kurze Mutter in kleinem Masstab bekommt KEINE Untergrenze",
      (() => { const h = hoehe(kopplungsmutterSvg(0, 0, E7, { hoehe_mm: 30, sc: 1 / 100 }));
        return Math.abs(h - 30 / 100) < 1e-9 && h > 0 && h < SPANN_MM.kupplung_h * E7; })());
    ok("[#97] ohne Hoehenmass bleibt es beim festen Symbolmass (wertgleich zum Altstand)",
      kopplungsmutterSvg(100, 200, E1, { hoehe_mm: 0, sc: scM1 }) === kuU
      && kopplungsmutterSvg(100, 200, E1, { hoehe_mm: null, sc: scM1 }) === kuU
      && kopplungsmutterSvg(100, 200, E1, { hoehe_mm: undefined, sc: scM1 }) === kuU
      && kopplungsmutterSvg(100, 200, E1, { hoehe_mm: 30 }) === kuU          // ohne `sc`
      && kopplungsmutterSvg(100, 200, E1, { hoehe_mm: 30, sc: 0 }) === kuU
      && Math.abs(hoehe(kuU) - SPANN_MM.kupplung_h * E1) < 1e-9);
    // Der Schaftbeginn ist ein ABGELEITETER Wert ([A-19]) und kein eigenes Bauteilmass der
    // Schraube — er folgt derselben Entscheidung. Die eigenen Symbolmasse bleiben unberuehrt.
    ok("[#97] der Schaft steckt auch mit realem Mass zur HAELFTE in der Kopplungsmutter",
      (() => { const yb = 300, blech = 6, opt = { hoehe_mm: 30, sc: scM1 };
        const sr = schraubeSvg(100, yb, E1, blech, opt);
        const kop = kopplungsmutterSvg(100, yb, E1, { ...opt, auf: true });
        const yS = num(sr, "y")[0], hK = hoehe(kop);
        return Math.abs(yS - (yb - hK / 2)) < 1e-9 && yS > num(kop, "y")[0]; })());
    // Die Mutternhoehe beruehrt die eigenen Masse der Schraube nicht. Ohne SW bleibt der Kopf
    // (seit 2026-10-07: ganz, Breite UND Hoehe) Symbolmass, ohne Gewinde der Schaft.
    ok("[#97] ohne Mass bleibt die Schraube bit-gleich, und ihre Symbolmasse aendern sich nie",
      schraubeSvg(100, 300, E1, 6, { hoehe_mm: 0, sc: scM1 }) === schraubeSvg(100, 300, E1, 6)
      && num(schraubeSvg(0, 0, E1, 0, { hoehe_mm: 30, sc: scM1 }), "width")
        .join() === num(schraubeSvg(0, 0, E1, 0), "width").join()
      && Math.abs(num(schraubeSvg(0, 0, E1, 0, { hoehe_mm: 30, sc: scM1 }), "height")[1]
        - SPANN_MM.kopf_h * E1) < 1e-9);
    // #97 (Spannmutter-Paket): die normale Mutter kennt das Mass jetzt EBENFALLS — dieselben
    // Optionsnamen, dasselbe `sc`, derselbe Rueckfall. Bis dahin war sie immer symbolisch.
    ok("[#97] auch die normale Mutter zeichnet ihre reale Einbauhoehe `hoehe_mm * sc`",
      Math.abs(hoehe(mutterSvg(100, 200, E1, { hoehe_mm: 24, sc: scM1 })) - 24 * scM1) < 1e-9
      && Math.abs(hoehe(mutterSvg(0, 0, E7, { hoehe_mm: 10, sc: 1 / 50 })) - 10 / 50) < 1e-9);
    ok("[#97] ohne Hoehenmass bleibt die normale Mutter bit-gleich beim Symbolmass",
      mutterSvg(100, 200, E1, { hoehe_mm: 0, sc: scM1 }) === mutterSvg(100, 200, E1)
      && mutterSvg(100, 200, E1, { hoehe_mm: null, sc: scM1 }) === mutterSvg(100, 200, E1)
      && mutterSvg(100, 200, E1, { hoehe_mm: 24 }) === mutterSvg(100, 200, E1)   // ohne `sc`
      && mutterSvg(100, 200, E1, { hoehe_mm: 24, sc: 0 }) === mutterSvg(100, 200, E1));
  }

  // --- Masstabsgetreue BREITE der Kopplungsmutter (#97) -------------------------------------
  // Dieselbe Zusicherungsreihe wie bei Hoehe und Plattendicke: reales Mass (die Schluesselweite
  // aus `prestress.kupplung_sw_mm`), Unterscheidbarkeit zweier Produkte, KEINE Untergrenze,
  // unveraenderte Hoehe, unveraenderte normale Mutter und Bit-Gleichheit ohne Mass. Der Wert
  // kommt beim Aufrufer aus dem Wandelement; hier wird das fertige Bauteilmass hereingegeben.
  {
    const scM1 = 60 / 200;          // Modul 1: viewBox-Einheiten je mm
    const kuU = kopplungsmutterSvg(100, 200, E1);          // ohne Mass = Symbolmass
    ok("[#97] die Mutternbreite ist masstabsgetreu `sw_mm * sc`",
      Math.abs(breite(kopplungsmutterSvg(100, 200, E1, { sw_mm: 17, sc: scM1 })) - 17 * scM1)
        < 1e-9);
    ok("[#97] zwei Schluesselweiten ergeben zwei verschieden breite Muttern",
      (() => {
        const b17 = breite(kopplungsmutterSvg(0, 0, E1, { sw_mm: 17, sc: scM1 }));
        const b24 = breite(kopplungsmutterSvg(0, 0, E1, { sw_mm: 24, sc: scM1 }));
        return Math.abs(b24 - 24 * scM1) < 1e-9 && b24 > b17
          && Math.abs(b24 / b17 - 24 / 17) < 1e-9; })());
    ok("[#97] die gezeichnete HOEHE aendert sich dabei nicht",
      (() => {
        const h17 = hoehe(kopplungsmutterSvg(0, 0, E1, { sw_mm: 17, sc: scM1 }));
        const h24 = hoehe(kopplungsmutterSvg(0, 0, E1, { sw_mm: 24, sc: scM1 }));
        return h17 === h24 && Math.abs(h17 - SPANN_MM.kupplung_h * E1) < 1e-9; })());
    ok("[#97] Hoehe und Breite sind unabhaengig — beide Masse wirken gemeinsam",
      (() => { const k = kopplungsmutterSvg(0, 0, E1, { hoehe_mm: 30, sw_mm: 17, sc: scM1 });
        return Math.abs(hoehe(k) - 30 * scM1) < 1e-9
          && Math.abs(breite(k) - 17 * scM1) < 1e-9; })());
    ok("[#97] sie bleibt auf ihre Spannachse zentriert — auch mit realer Breite",
      (() => { const k = kopplungsmutterSvg(100, 200, E1, { sw_mm: 17, sc: scM1 });
        return Math.abs((num(k, "x")[0] + breite(k) / 2) - 100) < 1e-9; })());
    ok("[#97] eine schmale Mutter in kleinem Masstab bekommt KEINE Untergrenze",
      (() => { const b = breite(kopplungsmutterSvg(0, 0, E7, { sw_mm: 17, sc: 1 / 100 }));
        return Math.abs(b - 17 / 100) < 1e-9 && b > 0 && b < SPANN_MM.d * E7; })());
    ok("[#97] ohne Schluesselweite bleibt es beim Symbolmass (wertgleich zum Altstand)",
      kopplungsmutterSvg(100, 200, E1, { sw_mm: 0, sc: scM1 }) === kuU
      && kopplungsmutterSvg(100, 200, E1, { sw_mm: null, sc: scM1 }) === kuU
      && kopplungsmutterSvg(100, 200, E1, { sw_mm: undefined, sc: scM1 }) === kuU
      && kopplungsmutterSvg(100, 200, E1, { sw_mm: 17 }) === kuU             // ohne `sc`
      && kopplungsmutterSvg(100, 200, E1, { sw_mm: 17, sc: 0 }) === kuU
      && Math.abs(breite(kuU) - SPANN_MM.d * E1) < 1e-9);
    // #97 (Spannmutter-Paket): auch die Schluesselweite gilt jetzt fuer die normale Mutter.
    ok("[#97] auch die normale Mutter zeichnet ihre reale Schluesselweite `sw_mm * sc`",
      Math.abs(breite(mutterSvg(100, 200, E1, { sw_mm: 17, sc: scM1 })) - 17 * scM1) < 1e-9
      && Math.abs(breite(mutterSvg(0, 0, E1)) - SPANN_MM.d * E1) < 1e-9);
    ok("[#97] ohne Schluesselweite bleibt die normale Mutter bit-gleich beim Symbolmass",
      mutterSvg(100, 200, E1, { sw_mm: 0, sc: scM1 }) === mutterSvg(100, 200, E1)
      && mutterSvg(100, 200, E1, { sw_mm: null, sc: scM1 }) === mutterSvg(100, 200, E1)
      && mutterSvg(100, 200, E1, { sw_mm: 17 }) === mutterSvg(100, 200, E1)      // ohne `sc`
      && mutterSvg(100, 200, E1, { sw_mm: 17, sc: 0 }) === mutterSvg(100, 200, E1));
    // Bis zum Folgepaket zu #97 stand hier die Gegenaussage: `schraubeSvg` NAHM `sw_mm` an und
    // ignorierte es, ihre Breiten waren immer Symbolmass. Das ist jetzt aufgeloest — die
    // Schluesselweite der Schraube ist ihr EIGENES gefuehrtes Bauteilmass
    // (`prestress.senkkopf_sw_mm`), waehrend `sw_mm` der Kopplungsmutter deren eigenes bleibt.
    // Beide Teile haben getrennte Aufrufe und teilen keinen Optionswert; geprueft wird das im
    // eigenen Block weiter unten. Hier bleibt nur die Trennung der ZUSTAENDIGKEITEN stehen:
    // die Schluesselweite der Kopplungsmutter aendert an der Schraube nichts.
    ok("[#97] die Schluesselweite der Schraube ist ihr eigenes Mass (nicht das der Mutter)",
      schraubeSvg(100, 300, E1, 6, { sw_mm: 17, sc: scM1 })
        !== schraubeSvg(100, 300, E1, 6)
      && schraubeSvg(100, 300, E1, 6, { hoehe_mm: 30, sc: scM1 })
        === schraubeSvg(100, 300, E1, 6, { hoehe_mm: 30, sc: scM1, sw_mm: 0 }));
    // `kupplungDurchmesser()` ist die EINE Entscheidung ueber die Mutternbreite ([D-4]). Die
    // Haarlinie nach #112 leitet ihre Breite seit 2026-09-28 NICHT mehr daraus ab — sie ist
    // stangenbreit (geprueft in test-zeichnung.mjs und smoke_wp.mjs).
    ok("[#97] `kupplungDurchmesser()` ist genau die Breite der gezeichneten Mutter",
      (() => {
        const f = (o) => Math.abs(breite(kopplungsmutterSvg(0, 0, E1, o))
          - kupplungDurchmesser(E1, o)) < 1e-9;
        return f({ sw_mm: 17, sc: scM1 }) && f({ sw_mm: 24, sc: scM1 }) && f({})
          && Math.abs(kupplungDurchmesser(E7, {}) - SPANN_MM.d * E7) < 1e-9; })());
  }

  // --- Masstabsgetreue MASSE DER MUTTER DES EINLEGEBLECHS (#97) ----------------------------
  // Dieselbe Zusicherungsreihe wie bei Spannmutter und Kopplungsmutter: reale Masse, je Achse
  // eigener Rueckfall, KEINE Untergrenze, unberuehrtes Traegerteil und Bit-Gleichheit ohne
  // Masse. Die Werte kommen beim Aufrufer aus `prestress.zp_mutter_h_mm`/`zp_mutter_sw_mm`;
  // hier werden die fertigen Bauteilmasse hereingegeben. Gezeichnet wird die Mutter durch
  // DENSELBEN `mutterSvg`-Baustein — ein eigener Zylinder waere die zweite Fassung, die [D-4]
  // ausschliesst.
  {
    const mut = t => t.slice(t.indexOf("<rect"));      // nur die Mutter, ohne den Polylinienzug
    const zpU = zwischenpunktSvg(100, 200, { e: E1 }); // ohne Masse = Symbolmass
    const zp = zwischenpunktSvg(100, 200,
      { e: E1, mutter_h_mm: 8, mutter_sw_mm: 17, sc: scM1 });
    ok("[#97] die Mutter des Einlegeblechs ist `mutter_h_mm * sc` hoch und `mutter_sw_mm * sc` breit",
      Math.abs(hoehe(mut(zp)) - 8 * scM1) < 1e-9
      && Math.abs(breite(mut(zp)) - 17 * scM1) < 1e-9);
    ok("[#97] gezeichnet wird sie durch DENSELBEN mutterSvg-Baustein (kein eigener Zylinder)",
      zp.endsWith(mutterSvg(100, 200, E1, { auf: true, hoehe_mm: 8, sw_mm: 17, sc: scM1 }))
      && (zp.match(/<rect /g) || []).length === 1);
    ok("[#97] zwei Katalogprodukte ergeben sichtbar verschieden grosse Muttern",
      (() => {
        const a = mut(zwischenpunktSvg(0, 0, { e: E1, mutter_h_mm: 8, mutter_sw_mm: 17, sc: scM1 }));
        const b = mut(zwischenpunktSvg(0, 0, { e: E1, mutter_h_mm: 6.5, mutter_sw_mm: 13, sc: scM1 }));
        return hoehe(a) > hoehe(b) && breite(a) > breite(b)
          && Math.abs(hoehe(b) - 6.5 * scM1) < 1e-9 && Math.abs(breite(b) - 13 * scM1) < 1e-9; })());
    ok("[#97] sie SITZT weiterhin auf der Balkenoberkante und waechst nach oben",
      (() => { const m = mut(zp);
        return Math.abs((num(m, "y")[0] + hoehe(m)) - 200) < 1e-9 && num(m, "y")[0] < 200; })());
    ok("[#97] das Einlegeblech selbst bleibt bit-gleich (Balken, Schenkel, Strich, Farbe)",
      zp.slice(0, zp.indexOf("<rect")) === zpU.slice(0, zpU.indexOf("<rect")));
    ok("[#97] jede Achse hat ihren EIGENEN Rueckfall",
      (() => {
        const nurH = mut(zwischenpunktSvg(0, 0, { e: E1, mutter_h_mm: 8, sc: scM1 }));
        const nurB = mut(zwischenpunktSvg(0, 0, { e: E1, mutter_sw_mm: 17, sc: scM1 }));
        return Math.abs(hoehe(nurH) - 8 * scM1) < 1e-9
          && Math.abs(breite(nurH) - SPANN_MM.d * E1) < 1e-9
          && Math.abs(breite(nurB) - 17 * scM1) < 1e-9
          && Math.abs(hoehe(nurB) - SPANN_MM.mutter_h * E1) < 1e-9; })());
    ok("[#97] eine kleine Mutter in kleinem Masstab bekommt KEINE Untergrenze",
      (() => { const m = mut(zwischenpunktSvg(0, 0,
        { e: E7, mutter_h_mm: 8, mutter_sw_mm: 17, sc: 1 / 100 }));
        return Math.abs(hoehe(m) - 8 / 100) < 1e-9 && Math.abs(breite(m) - 17 / 100) < 1e-9
          && hoehe(m) > 0 && hoehe(m) < SPANN_MM.mutter_h * E7
          && breite(m) < SPANN_MM.d * E7; })());
    ok("[#97] ohne brauchbares Mass ist das Einlegeblech BIT-GLEICH zum Stand davor",
      zwischenpunktSvg(100, 200, { e: E1, mutter_h_mm: 0, mutter_sw_mm: 0, sc: scM1 }) === zpU
      && zwischenpunktSvg(100, 200,
        { e: E1, mutter_h_mm: null, mutter_sw_mm: null, sc: scM1 }) === zpU
      && zwischenpunktSvg(100, 200,
        { e: E1, mutter_h_mm: undefined, mutter_sw_mm: undefined, sc: scM1 }) === zpU
      && zwischenpunktSvg(100, 200, { e: E1, mutter_h_mm: "", mutter_sw_mm: "" , sc: scM1 }) === zpU
      && zwischenpunktSvg(100, 200,
        { e: E1, mutter_h_mm: "krumm", mutter_sw_mm: "krumm", sc: scM1 }) === zpU
      && zwischenpunktSvg(100, 200,
        { e: E1, mutter_h_mm: -8, mutter_sw_mm: -17, sc: scM1 }) === zpU
      && zwischenpunktSvg(100, 200, { e: E1, mutter_h_mm: 8, mutter_sw_mm: 17 }) === zpU  // kein `sc`
      && zwischenpunktSvg(100, 200,
        { e: E1, mutter_h_mm: 8, mutter_sw_mm: 17, sc: 0 }) === zpU);
    ok("[#97] ohne `e` gibt es weiterhin gar keine Mutter — auch mit gefuehrten Massen",
      zwischenpunktSvg(100, 200, { mutter_h_mm: 8, mutter_sw_mm: 17, sc: scM1 })
        === zwischenpunktSvg(100, 200, {}));
  }

  // --- Masstabsgetreue BALKENBREITE DES EINLEGEBLECHS ([A-14], Katalogfassung v5) -----------
  // Die Balkenbreite ist das reale Blechmass in Wandrichtung (`breite_mm` aus dem Katalog,
  // beim Aufrufer `prestress.einlegeblech_b_mm`) mal `sc` — ohne Untergrenze. Ohne Mass bleibt
  // es beim Symbolmass `SPANN_MM.blech_b`. Schenkel, Strich und Mutter bleiben unberuehrt.
  {
    const pts = t => t.match(/points="([^"]+)"/)[1].split(" ").map(q => q.split(",").map(Number));
    const bb = t => { const p = pts(t); return p[2][0] - p[1][0]; };   // Balken: x(+b) - x(-b)
    const ohne = zwischenpunktSvg(100, 200, { e: E1, mutter_h_mm: 8, mutter_sw_mm: 17, sc: scM1 });
    const mit = zwischenpunktSvg(100, 200,
      { e: E1, breite_mm: 30, mutter_h_mm: 8, mutter_sw_mm: 17, sc: scM1 });
    ok("Einlegeblech: Balken ist `breite_mm * sc` breit (Modul 1)",
      Math.abs(bb(mit) - 30 * scM1) < 1e-9);
    ok("Einlegeblech: im Blatt (1:50) ebenso masstabsgetreu, KEINE Untergrenze",
      (() => { const t = zwischenpunktSvg(0, 0, { e: E7, breite_mm: 30, sc: 1 / 50 });
        return Math.abs(bb(t) - 30 / 50) < 1e-9 && bb(t) < SPANN_MM.blech_b * E7; })());
    ok("Einlegeblech: ohne Mass Symbolmass `SPANN_MM.blech_b` (bit-gleich zum Stand davor)",
      Math.abs(bb(ohne) - SPANN_MM.blech_b * E1) < 1e-9
      && [0, null, undefined, "", "krumm", -30].every(v => zwischenpunktSvg(100, 200,
        { e: E1, breite_mm: v, mutter_h_mm: 8, mutter_sw_mm: 17, sc: scM1 }) === ohne)
      && zwischenpunktSvg(100, 200, { e: E1, breite_mm: 30, mutter_h_mm: 8, mutter_sw_mm: 17 })
        === zwischenpunktSvg(100, 200, { e: E1, mutter_h_mm: 8, mutter_sw_mm: 17 }));
    ok("Einlegeblech: Schenkel, Strich und aufsitzende Mutter bleiben unveraendert",
      (() => { const a = pts(ohne), b = pts(mit);
        return Math.abs((a[0][1] - a[1][1]) - (b[0][1] - b[1][1])) < 1e-9
          && ohne.match(/stroke-width="[^"]+"/)[0] === mit.match(/stroke-width="[^"]+"/)[0]
          && ohne.slice(ohne.indexOf("<rect")) === mit.slice(mit.indexOf("<rect")); })());
    ok("Einlegeblech: `breite` (Zeichenkoordinaten) schlaegt das Katalogmass",
      Math.abs(bb(zwischenpunktSvg(0, 0, { e: E1, breite: 7, breite_mm: 30, sc: scM1 })) - 7) < 1e-9);
  }

  // --- Masstaebliche SECHSKANTSCHRAUBE FUSS (#97, Auftrag 2026-10-07) ---------------------
  // Der Paketentscheid aus #97 (Kopf = Schaft = SW) ist aufgehoben: der SCHAFT ist der
  // Gewinde-Nenndurchmesser (`d_mm`, M10 -> 10 mm), der KOPF so breit wie die Schluesselweite
  // (`sw_mm`, 17 mm) und mit `sc` so hoch wie das Normmass DIN 933 M10 (`kopf_h_mm`, 7 mm).
  // Jede Achse faellt fuer sich auf ihr Symbolmass zurueck; erfunden wird keines.
  {
    const blech = 6, yb = 300;
    const srU = schraubeSvg(100, yb, E1, blech);                       // ohne Mass = Symbolmass
    const sr = schraubeSvg(100, yb, E1, blech, { sw_mm: 17, d_mm: 10, sc: scM1 });
    const bs = num(sr, "width"), hs = num(sr, "height"), ys = num(sr, "y");
    ok("[2026-10-07] Schaft = Gewinde `d_mm * sc`, Kopf = `sw_mm * sc` — der Kopf ist breiter",
      Math.abs(bs[0] - 10 * scM1) < 1e-9 && Math.abs(bs[1] - 17 * scM1) < 1e-9 && bs[1] > bs[0]);
    ok("[2026-10-07] die KOPFHOEHE ist das Normmass DIN 933 M10 (7 mm) mal Masstab",
      SPANN_MM.kopf_h_mm === 7 && Math.abs(hs[1] - 7 * scM1) < 1e-9);
    ok("[2026-10-07] Schaft und Kopf haengen je an IHREM Mass",
      (() => { const b13 = num(schraubeSvg(0, 0, E1, 0, { sw_mm: 13, d_mm: 10, sc: scM1 }), "width");
        const d8 = num(schraubeSvg(0, 0, E1, 0, { sw_mm: 17, d_mm: 8, sc: scM1 }), "width");
        return Math.abs(b13[1] - 13 * scM1) < 1e-9 && Math.abs(b13[0] - bs[0]) < 1e-9
          && Math.abs(d8[0] - 8 * scM1) < 1e-9 && Math.abs(d8[1] - bs[1]) < 1e-9; })());
    ok("[#97] der Kopf ragt weiterhin UNTER dem Spannblech unten heraus, beide bleiben zentriert",
      Math.abs(ys[1] - (yb + blech)) < 1e-9 && ys[1] + hs[1] > yb + blech
      && Math.abs((num(sr, "x")[0] + bs[0] / 2) - 100) < 1e-9
      && Math.abs((num(sr, "x")[1] + bs[1] / 2) - 100) < 1e-9);
    ok("[#97] der Schaftbeginn haengt allein an der Kopplungsmutter, nicht an den eigenen Massen",
      (() => { const a = num(schraubeSvg(100, yb, E1, blech,
        { hoehe_mm: 30, sw_mm: 17, d_mm: 10, sc: scM1 }), "y")[0];
        return Math.abs(a - (yb - 30 * scM1 / 2)) < 1e-9
          && Math.abs(num(sr, "y")[0] - (yb - SPANN_MM.kupplung_h * E1 / 2)) < 1e-9; })());
    ok("[#97] eine Schraube in kleinem Masstab bekommt KEINE Untergrenze",
      (() => { const q = schraubeSvg(0, 0, E7, 0, { sw_mm: 17, d_mm: 10, sc: 1 / 100 });
        const b = num(q, "width"), h = num(q, "height");
        return Math.abs(b[0] - 10 / 100) < 1e-9 && Math.abs(b[1] - 17 / 100) < 1e-9
          && Math.abs(h[1] - 7 / 100) < 1e-9 && b[1] < SPANN_MM.kopf_d * E7; })());
    ok("[2026-10-07] ohne brauchbares Mass ist die Schraube BIT-GLEICH zum Stand davor",
      [0, null, undefined, "", "krumm", -17].every(v =>
        schraubeSvg(100, yb, E1, blech, { sw_mm: v, d_mm: v, sc: scM1 }) === srU)
      && schraubeSvg(100, yb, E1, blech, { sw_mm: 17, d_mm: 10 }) === srU    // ohne `sc`
      && schraubeSvg(100, yb, E1, blech, { sw_mm: 17, d_mm: 10, sc: 0 }) === srU
      && Math.abs(num(srU, "height")[1] - SPANN_MM.kopf_h * E1) < 1e-9);
    ok("[2026-10-07] Kopf und Schaft fallen GETRENNT zurueck — der Kopf aber immer ganz",
      (() => { const nurD = schraubeSvg(0, 0, E1, 0, { d_mm: 10, sc: scM1 });
        const nurSw = schraubeSvg(0, 0, E1, 0, { sw_mm: 17, sc: scM1 });
        const bD = num(nurD, "width"), hD = num(nurD, "height");
        const bS = num(nurSw, "width"), hS = num(nurSw, "height");
        return Math.abs(bD[0] - 10 * scM1) < 1e-9 && Math.abs(bD[1] - SPANN_MM.kopf_d * E1) < 1e-9
          && Math.abs(hD[1] - SPANN_MM.kopf_h * E1) < 1e-9
          && Math.abs(bS[0] - SPANN_MM.schaft_d * E1) < 1e-9
          && Math.abs(bS[1] - 17 * scM1) < 1e-9 && Math.abs(hS[1] - 7 * scM1) < 1e-9; })());
    ok("[#97] es bleiben ZWEI Rechtecke in der Schraubenfarbe — kein Bauteil entfaellt",
      (sr.match(/<rect /g) || []).length === 2
      && (sr.match(new RegExp('fill="' + SPANN_FARBE.schraube + '"', "g")) || []).length === 2);
  }

  // --- Spannplatte: liegt AUF der Kante, Breite bleibt Bauteilmass -------------------------
  const plU = spannplatteSvg(100, 200, E1, scM1);
  ok("[#110] die Spannplatte ist ein langgezogenes, flaches Rechteck in der Plattenfarbe",
    /^<rect /.test(plU) && plU.includes(SPANN_FARBE.platte)
    && breite(plU) > 4 * hoehe(plU) && !/<circle/.test(plU));
  ok("[#106] Plattenbreite bleibt masstabstreues Bauteilmass (110 mm), die Dicke ist fest",
    Math.abs(breite(plU) - SPANN_MM.platte_b_mm * scM1) < 1e-9
    && Math.abs(hoehe(plU) - SPANN_MM.platte_h * E1) < 1e-9);
  // #106: der obere Anschluss zeichnete die Platte bis dahin von der Kante nach UNTEN, also
  // in die Wand hinein. Es gibt nur noch EINEN Auflagersinn: die Platte liegt auf der Kante.
  // #97: auf der Platte SITZT die Spannmutter — sie kommt aus derselben Funktion, weil der
  // Rechenkern je Spannplatten-Anker zwingend genau eine Spannmutter zaehlt. Eine Platte ohne
  // Mutter ist kein Zustand, den es gibt; getrennte Aufrufe waren die Fehlerquelle.
  ok("[#97] die Spannplatte traegt die Spannmutter aus derselben Funktion",
    (plU.match(/<rect /g) || []).length === 2
    && plU.endsWith(mutterSvg(100, 200 - SPANN_MM.platte_h * E1, E1, { auf: true }))
    && plU.includes(SPANN_FARBE.platte) && plU.includes(SPANN_FARBE.mutter));
  ok("[#97] die Mutter sitzt AUF der Plattenoberkante, nicht in der Platte", (() => {
    const r = [...plU.matchAll(/y="([-\d.]+)" width="[-\d.]+" height="([-\d.]+)"/g)]
      .map(m => ({ y: +m[1], h: +m[2] }));
    return r.length === 2 && Math.abs((r[1].y + r[1].h) - r[0].y) < 1e-9 && r[1].y < r[0].y;
  })());
  // KEINE Unterlegscheibe: im normalen Wandabschluss gibt es sie am Spannglied nicht
  // (Fachauskunft 2026-09-08) — zwei Rechtecke, nicht drei.
  ok("[#97] es wird KEINE Unterlegscheibe gezeichnet",
    (plU.match(/<rect /g) || []).length === 2);
  ok("[#106] die Platte liegt AUF der Kante — oben wie unten, nie in der Wand",
    Math.abs((num(plU, "y")[0] + hoehe(plU)) - 200) < 1e-9
    && spannplatteSvg(100, 200, E1, scM1, { oben: true }) === plU);
  // #106: die Platte darf NIE schmaler werden als der feste Mutternzylinder — sonst liest
  // sie sich als das schmalere Bauteil. Bei langen Waenden bzw. kleinem Blattmasstab war
  // genau das der Fall, weil die Breite masstabstreu mitschrumpft und die Mutter nicht.
  ok("[#106] die Platte ist in JEDEM Masstab breiter als der Mutternzylinder",
    [scM1, 1 / 20, 1 / 50, 1 / 100, 1 / 200].every(q =>
      breite(spannplatteSvg(0, 0, E1, q)) > breite(mutterSvg(0, 0, E1))));
  ok("[#106] oberhalb der Untergrenze bleibt die Breite unveraendert masstabstreu",
    Math.abs(breite(spannplatteSvg(0, 0, E7, 1 / 20)) - SPANN_MM.platte_b_mm / 20) < 1e-9);
  ok("[#106] die Sichtbarkeitsuntergrenze des Aufrufers ueberschreibt die eigene",
    Math.abs(breite(spannplatteSvg(0, 0, E7, 1 / 500, { min: 2.2 })) - 2.2) < 1e-9);

  // --- Spannplattendicke: reales Katalogmass statt Symbolmass (#97) ------------------------
  // Bis #97 war die Dicke IMMER `platte_h` — dieselbe flache Marke fuer eine 6-mm- wie fuer
  // eine 15-mm-Platte. Gezeichnet wird jetzt `dicke_mm * sc`, also dasselbe Verfahren, mit dem
  // die Breite schon immer ein Bauteilmass ist. Die Mutter haengt an derselben Zahl und
  // wandert zwingend mit; die uebrigen Merkmale duerfen sich nicht bewegen.
  {
    const pl8 = spannplatteSvg(100, 200, E1, scM1, { dicke_mm: 8 });
    ok("[#97] die Plattendicke ist masstabsgetreu `dicke_mm * sc`",
      Math.abs(hoehe(pl8) - 8 * scM1) < 1e-9);
    ok("[#97] eine andere Katalogdicke ergibt eine andere Plattenhoehe (kein Symbolmass mehr)",
      Math.abs(hoehe(spannplatteSvg(100, 200, E1, scM1, { dicke_mm: 15 })) - 15 * scM1) < 1e-9
      && hoehe(spannplatteSvg(100, 200, E1, scM1, { dicke_mm: 15 })) > hoehe(pl8));
    ok("[#97] die Platte liegt weiterhin AUF der Kante — auch mit realer Dicke",
      Math.abs((num(pl8, "y")[0] + hoehe(pl8)) - 200) < 1e-9);
    ok("[#97] die Spannmutter sitzt unmittelbar auf der Plattenoberkante und wandert mit",
      pl8.endsWith(mutterSvg(100, 200 - 8 * scM1, E1, { auf: true })) && (() => {
        const r = [...pl8.matchAll(/y="([-\d.]+)" width="[-\d.]+" height="([-\d.]+)"/g)]
          .map(m => ({ y: +m[1], h: +m[2] }));
        return r.length === 2 && Math.abs((r[1].y + r[1].h) - r[0].y) < 1e-9;
      })());
    ok("[#97] Breite, Farben und Mutterngeometrie bleiben unberuehrt",
      Math.abs(breite(pl8) - SPANN_MM.platte_b_mm * scM1) < 1e-9
      && pl8.includes(SPANN_FARBE.platte) && pl8.includes(SPANN_FARBE.mutter)
      && (pl8.match(/<rect /g) || []).length === 2
      && Math.abs(breite(pl8.slice(pl8.indexOf("/>") + 2)) - SPANN_MM.d * E1) < 1e-9);
    // Entscheid zu #97: auf dem masstabsgetreuen Zweig gibt es KEINE Untergrenze — eine duenne
    // Platte in kleinem Masstab ist duenn. Gezeichnet werden muss sie trotzdem.
    ok("[#97] eine sehr duenne Platte bekommt KEINE Untergrenze, bleibt aber zeichenbar", (() => {
      const h = hoehe(spannplatteSvg(0, 0, E7, 1 / 20, { dicke_mm: 8 }));
      return Math.abs(h - 8 / 20) < 1e-9 && h > 0 && h < SPANN_MM.platte_h * E7;
    })());
    // Ohne Mass wird NICHTS erfunden: das Ergebnis ist byte-gleich zum Stand vor #97.
    ok("[#97] ohne Dickenmass bleibt es beim festen Symbolmass (wertgleich zum Altstand)",
      spannplatteSvg(100, 200, E1, scM1, { dicke_mm: 0 }) === plU
      && spannplatteSvg(100, 200, E1, scM1, { dicke_mm: null }) === plU
      && spannplatteSvg(100, 200, E1, scM1, { dicke_mm: undefined }) === plU
      && spannplatteSvg(100, 200, E1, scM1, { dicke_mm: "" }) === plU
      && Math.abs(hoehe(plU) - SPANN_MM.platte_h * E1) < 1e-9);
  }

  // --- Spannplattenbreite: reales Katalogmass statt festem Bauteilmass (#97) --------------
  // Bis hierher war die Breite zwar masstabstreu, ihr Ausgangswert aber die Konstante 110 mm —
  // dieselbe Platte fuer ein 110-mm- wie fuer ein 120-mm-Produkt. Gezeichnet wird jetzt
  // `breite_mm * sc`, also dasselbe Verfahren wie bei der Dicke. Die Untergrenze bleibt.
  {
    const pl120 = spannplatteSvg(100, 200, E1, scM1, { breite_mm: 120 });
    ok("[#97] die Plattenbreite ist masstabsgetreu `breite_mm * sc`",
      Math.abs(breite(pl120) - 120 * scM1) < 1e-9);
    ok("[#97] eine andere Katalogbreite ergibt eine andere Plattenbreite (kein festes Mass mehr)",
      Math.abs(breite(spannplatteSvg(100, 200, E1, scM1, { breite_mm: 90 })) - 90 * scM1) < 1e-9
      && breite(pl120) > breite(spannplatteSvg(100, 200, E1, scM1, { breite_mm: 90 })));
    ok("[#97] die Platte bleibt um ihre Mitte zentriert und liegt AUF der Kante",
      Math.abs(num(pl120, "x")[0] + breite(pl120) / 2 - 100) < 1e-9
      && Math.abs((num(pl120, "y")[0] + hoehe(pl120)) - 200) < 1e-9);
    ok("[#97] Dicke, Farben und Mutterngeometrie bleiben von der Breite unberuehrt",
      Math.abs(hoehe(pl120) - SPANN_MM.platte_h * E1) < 1e-9
      && pl120.includes(SPANN_FARBE.platte) && pl120.includes(SPANN_FARBE.mutter)
      && (pl120.match(/<rect /g) || []).length === 2
      && pl120.endsWith(mutterSvg(100, 200 - SPANN_MM.platte_h * E1, E1, { auf: true })));
    // Ohne Mass wird NICHTS erfunden: das Ergebnis ist byte-gleich zum Stand davor.
    ok("[#97] ohne Breitenmass bleibt es beim festen Bauteilmass (wertgleich zum Altstand)",
      spannplatteSvg(100, 200, E1, scM1, { breite_mm: 0 }) === plU
      && spannplatteSvg(100, 200, E1, scM1, { breite_mm: null }) === plU
      && spannplatteSvg(100, 200, E1, scM1, { breite_mm: undefined }) === plU
      && spannplatteSvg(100, 200, E1, scM1, { breite_mm: "" }) === plU
      && spannplatteSvg(100, 200, E1, scM1, { breite_mm: "krumm" }) === plU
      && spannplatteSvg(100, 200, E1, scM1, { breite_mm: -120 }) === plU
      && Math.abs(breite(plU) - SPANN_MM.platte_b_mm * scM1) < 1e-9);
    // Muss 4: die Sichtbarkeitsuntergrenze gilt fuer das REALE Mass genauso wie fuer das feste.
    // Das ist der Unterschied zur Dicke, die auf dem masstabsgetreuen Zweig keine Grenze hat.
    ok("[#97] bei kleinem Masstab greift `platte_b_min` auch mit realer Breite", (() => {
      const b = breite(spannplatteSvg(0, 0, E7, 1 / 500, { breite_mm: 120 }));
      return Math.abs(b - SPANN_MM.platte_b_min * E7) < 1e-9 && b > 120 / 500;
    })());
    ok("[#97] die Untergrenze des Aufrufers ueberschreibt sie auch mit realer Breite",
      Math.abs(breite(spannplatteSvg(0, 0, E7, 1 / 500, { breite_mm: 120, min: 2.2 })) - 2.2)
        < 1e-9);
    ok("[#97] oberhalb der Untergrenze bleibt die reale Breite unveraendert masstabstreu",
      Math.abs(breite(spannplatteSvg(0, 0, E7, 1 / 20, { breite_mm: 120 })) - 120 / 20) < 1e-9);
    // Beide Bauteilmasse sind unabhaengige Achsen und duerfen sich nicht gegenseitig ziehen.
    ok("[#97] Breite und Dicke wirken getrennt", (() => {
      const q = spannplatteSvg(100, 200, E1, scM1, { breite_mm: 120, dicke_mm: 8 });
      return Math.abs(breite(q) - 120 * scM1) < 1e-9 && Math.abs(hoehe(q) - 8 * scM1) < 1e-9;
    })());
  }

  // --- Spannmuttermasse: reales Katalogmass statt Symbolmass (#97) -------------------------
  // Bis hierher war die Spannmutter IMMER symbolisch — dieselbe Marke fuer eine M12- wie fuer
  // eine M20-Mutter. Gezeichnet wird jetzt `spannmutter_h_mm * sc` bzw. `spannmutter_sw_mm * sc`,
  // also dasselbe Verfahren wie bei Plattendicke und Kopplungsmutter. Geprueft wird die
  // Zeichenfunktion; der Wert kommt beim Aufrufer aus dem Wandelement.
  {
    const sm = { mutter_h_mm: 24, mutter_sw_mm: 30 };
    // M1/M2 an der Funktion selbst stehen oben im Mutternblock. Hier zaehlt die Mutter, die
    // `spannplatteSvg()` MITZEICHNET: dieselben zwei Masse, derselbe `sc` wie die Platte.
    const pl = spannplatteSvg(100, 200, E1, scM1, { dicke_mm: 8, ...sm });
    const teil = (svg) => [...svg.matchAll(
      /y="([-\d.]+)" width="([-\d.]+)" height="([-\d.]+)"/g)]
      .map(m => ({ y: +m[1], b: +m[2], h: +m[3] }));
    ok("[#97] die Mutter der Spannplatte ist `mutter_h_mm * sc` hoch und `mutter_sw_mm * sc` breit",
      (() => { const r = teil(pl);
        return r.length === 2 && Math.abs(r[1].h - 24 * scM1) < 1e-9
          && Math.abs(r[1].b - 30 * scM1) < 1e-9; })());
    ok("[#97] sie SITZT weiterhin unmittelbar auf der Plattenoberkante auf", (() => {
      const r = teil(pl);
      return Math.abs((r[1].y + r[1].h) - r[0].y) < 1e-9 && r[1].y < r[0].y
        && Math.abs(r[0].y - (200 - 8 * scM1)) < 1e-9; })());
    ok("[#97] sie bleibt auf ihre Spannachse zentriert — auch mit realer Breite",
      (() => { const r = teil(pl);
        return Math.abs((num(pl, "x")[1] + r[1].b / 2) - 100) < 1e-9; })());
    ok("[#97] die Platte selbst bleibt unveraendert (Dicke, Breite, Farben)",
      (() => { const o = teil(spannplatteSvg(100, 200, E1, scM1, { dicke_mm: 8 }))[0],
        r = teil(pl)[0];
        return o.y === r.y && o.b === r.b && o.h === r.h
          && pl.includes(SPANN_FARBE.platte) && pl.includes(SPANN_FARBE.mutter); })());
    ok("[#97] zwei Produkte ergeben zwei verschieden grosse Muttern, Achsen unabhaengig",
      (() => {
        const a = teil(spannplatteSvg(0, 0, E1, scM1, { mutter_h_mm: 10, mutter_sw_mm: 17 }))[1];
        const b = teil(spannplatteSvg(0, 0, E1, scM1, { mutter_h_mm: 24, mutter_sw_mm: 30 }))[1];
        const nurH = teil(spannplatteSvg(0, 0, E1, scM1, { mutter_h_mm: 24 }))[1];
        const nurB = teil(spannplatteSvg(0, 0, E1, scM1, { mutter_sw_mm: 30 }))[1];
        return b.h > a.h && b.b > a.b
          && Math.abs(nurH.h - 24 * scM1) < 1e-9
          && Math.abs(nurH.b - SPANN_MM.d * E1) < 1e-9        // Rueckfall NUR dieser Achse
          && Math.abs(nurB.b - 30 * scM1) < 1e-9
          && Math.abs(nurB.h - SPANN_MM.mutter_h * E1) < 1e-9; })());
    // M6: kein zweites, verstecktes Mass — eine kleine Mutter in kleinem Masstab IST klein.
    ok("[#97] eine kleine Spannmutter bekommt KEINE Untergrenze, bleibt aber zeichenbar",
      (() => {
        const m = mutterSvg(0, 0, E7, { hoehe_mm: 10, sw_mm: 17, sc: 1 / 100 });
        return Math.abs(hoehe(m) - 10 / 100) < 1e-9 && Math.abs(breite(m) - 17 / 100) < 1e-9
          && hoehe(m) > 0 && hoehe(m) < SPANN_MM.mutter_h * E7
          && breite(m) > 0 && breite(m) < SPANN_MM.d * E7; })());
    // M5: ohne Mass wird NICHTS erfunden — byte-gleich zum Stand vor diesem Paket.
    const plO = spannplatteSvg(100, 200, E1, scM1, { dicke_mm: 8 });
    ok("[#97] ohne Spannmuttermasse bleibt die Platte samt Mutter bit-gleich",
      spannplatteSvg(100, 200, E1, scM1, { dicke_mm: 8, mutter_h_mm: 0, mutter_sw_mm: 0 }) === plO
      && spannplatteSvg(100, 200, E1, scM1,
        { dicke_mm: 8, mutter_h_mm: null, mutter_sw_mm: null }) === plO
      && spannplatteSvg(100, 200, E1, scM1,
        { dicke_mm: 8, mutter_h_mm: undefined, mutter_sw_mm: undefined }) === plO);
    // Die Mutter des Einlegeblechs laeuft durch DENSELBEN Baustein ([A-16]/[D-4]) — OHNE
    // gefuehrte Masse bleibt sie unveraendert symbolisch (der masstabsgetreue Zweig steht im
    // eigenen Block unten).
    ok("[#97] die Mutter des Einlegeblechs bleibt ohne Masse symbolisch",
      zwischenpunktSvg(100, 200, { e: E1 })
        .endsWith(mutterSvg(100, 200, E1, { auf: true })));
  }

  // --- Einlegeblech: nach unten offenes C-Profil MIT genau einer Mutter obenauf ([A-16]) ---
  const zp0 = zwischenpunktSvg(100, 200, { klasse: "zsp" });
  const zpM = zwischenpunktSvg(100, 200, { klasse: "zsp", e: E1 });
  const pts = /points="([^"]+)"/.exec(zpM)[1].split(" ").map(t => t.split(",").map(Number));
  ok("[#110] das C-Profil bleibt nach unten geoeffnet (beide Schenkel unter dem Querbalken)",
    /^<polyline/.test(zpM) && /fill="none"/.test(zpM) && pts.length === 4
    && pts[1][1] === 200 && pts[2][1] === 200 && pts[0][1] > 200 && pts[3][1] > 200);
  ok("[#110] das Profil traegt GENAU EINE zusaetzliche Mutter ([A-16])",
    (zpM.match(/<rect /g) || []).length === 1
    && (zp0.match(/<rect /g) || []).length === 0);
  ok("[#110] die Mutter sitzt OBEN AUF dem Querbalken (vollstaendig darueber)",
    (() => { const y = num(zpM.slice(zpM.indexOf("<rect")), "y")[0];
      const h = hoehe(zpM.slice(zpM.indexOf("<rect")));
      return y + h <= 200 + 1e-9 && y < 200; })());
  ok("[#106] die aufsitzende Mutter ist dasselbe Symbol wie jede andere Mutter",
    zpM.includes(mutterSvg(100, 200, E1, { klasse: "zsp", auf: true,
      farbe: SPANN_FARBE.mutter })));
  ok("[#110] das Profil behaelt seine eigene Kennfarbe (keine Verwechslung mit der Mutter)",
    zpM.includes(ZWISCHENPUNKT.farbe) && ZWISCHENPUNKT.farbe !== SPANN_FARBE.mutter
    && ZWISCHENPUNKT.farbe !== SPANN_FARBE.platte);
  ok("[#106] auch Balken, Schenkel und Strich des Blechs sind feste Symbolmasse",
    (() => { const a = zwischenpunktSvg(0, 0, { e: E7 }), b = zwischenpunktSvg(0, 0, { e: E7 });
      const q = /points="([^"]+)"/.exec(a)[1].split(" ").map(s => s.split(",").map(Number));
      return a === b && Math.abs((q[2][0] - q[1][0]) - SPANN_MM.blech_b) < 1e-9
        && Math.abs(q[0][1] - SPANN_MM.blech_schenkel) < 1e-9
        && new RegExp('stroke-width="' + SPANN_MM.blech_strich + '"').test(a); })());

  // --- Deckenanschluss: Lage des roten Z ([P-24]/[D-4], #97) ------------------------------
  // Gemeldet war (#97): der senkrechte Zug lag GENAU auf der Spannachse und wurde von der
  // Gewindestange verdeckt, der untere Schenkel lag GENAU auf der Wandoberkante, also unter der
  // Spannplatte. Beides ist reine Darstellung und wird hier — in der EINEN Symbolquelle —
  // geprueft: an der Punktfolge selbst, gegen Achslage und Plattenoberkante.
  {
    const X0 = 100, Y0 = 200, DICKE = 8;
    const pkt = t => /points="([^"]+)"/.exec(t)[1].split(" ").map(q => q.split(",").map(Number));
    const strich = t => +/stroke-width="([-\d.]+)"/.exec(t)[1];
    const dcM1 = deckenanschlussSvg(X0, Y0, E1, { dicke_mm: DICKE, sc: scM1 });
    const pM1 = pkt(dcM1), swM1 = strich(dcM1);
    // Plattenoberkante aus der PLATTE selbst — nicht nachgerechnet: beide Funktionen muessen
    // dieselbe Zahl liefern, sonst schwebte der Schenkel oder saesse in der Platte ([D-4]).
    const platte = spannplatteSvg(X0, Y0, E1, scM1, { dicke_mm: DICKE });
    const plOben = +/y="([-\d.]+)"/.exec(platte)[1];

    ok("[#97] der senkrechte Zug steht LINKS neben der Spannachse (nicht mehr auf ihr)",
      pM1[1][0] === pM1[2][0]
      && Math.abs(pM1[1][0] - (X0 - SPANN_MM.dc_versatz * E1)) < 1e-9
      && pM1[1][0] < X0);
    ok("[#97] der Versatz ist groesser als die halbe Spannmutter — er laeuft auch an ihr vorbei",
      SPANN_MM.dc_versatz > SPANN_MM.d / 2);
    ok("[#97] der untere Schenkel KREUZT die Spannachse nach rechts",
      pM1[2][0] < X0 && pM1[3][0] > X0);
    ok("[#97] der untere Schenkel liegt vollstaendig OBERHALB der Plattenoberkante",
      pM1[2][1] + swM1 / 2 <= plOben + 1e-9);
    ok("[#97] er bleibt UNTERHALB der Spannmutteroberkante (im Band der aufsitzenden Mutter)",
      pM1[2][1] - swM1 / 2 >= plOben - SPANN_MM.mutter_h * E1 - 1e-9);
    ok("[#97] die feste Orientierung bleibt: oben LINKS, unten RECHTS, offen und ohne Fuellung",
      pM1.length === 4 && pM1[0][1] === pM1[1][1] && pM1[2][1] === pM1[3][1]
      && pM1[0][1] < pM1[2][1] && pM1[0][0] < pM1[1][0] && pM1[2][0] < pM1[3][0]
      && /fill="none"/.test(dcM1) && dcM1.includes(DECKENANSCHLUSS.farbe));
    ok("[#97] Schenkellaenge, Hoehe und Strichstaerke bleiben die festen Symbolmasse ([D-9])",
      Math.abs((pM1[1][0] - pM1[0][0]) - SPANN_MM.dc_schenkel * E1) < 1e-9
      && Math.abs((pM1[3][0] - pM1[2][0]) - SPANN_MM.dc_schenkel * E1) < 1e-9
      && Math.abs((pM1[2][1] - pM1[1][1]) - SPANN_MM.dc_h * E1) < 1e-9
      && Math.abs(swM1 - SPANN_MM.strich * E1) < 1e-9);
    // Der Bezug ist das REALE Mass: eine andere Katalogdicke verschiebt den Schenkel mit.
    ok("[#97] eine andere Plattendicke verschiebt den Schenkel mit (kein Symbolmass mehr)",
      (() => {
        const p15 = pkt(deckenanschlussSvg(X0, Y0, E1, { dicke_mm: 15, sc: scM1 }));
        const o15 = +/y="([-\d.]+)"/.exec(
          spannplatteSvg(X0, Y0, E1, scM1, { dicke_mm: 15 }))[1];
        return p15[2][1] < pM1[2][1]
          && Math.abs((p15[2][1] + swM1 / 2) - o15) < 1e-9; })());
    // OHNE Mass — und ebenso an einer Achse mit KOPFBLECH, die gar keine Platte hat — bleibt es
    // beim benannten festen Symbolmass `platte_h`. Es wird nichts erfunden und nichts gerundet.
    ok("[#97] ohne Plattendicke gilt die benannte feste Symbollage (kein erfundenes Mass)",
      (() => {
        const ohne = deckenanschlussSvg(X0, Y0, E1, {});
        const q = pkt(ohne);
        return Math.abs((q[2][1] + strich(ohne) / 2)
            - (Y0 - SPANN_MM.platte_h * E1)) < 1e-9
          && ohne === deckenanschlussSvg(X0, Y0, E1, { dicke_mm: 0, sc: scM1 })
          && ohne === deckenanschlussSvg(X0, Y0, E1, { dicke_mm: null, sc: scM1 })
          && ohne === deckenanschlussSvg(X0, Y0, E1, { dicke_mm: DICKE })
          && ohne === deckenanschlussSvg(X0, Y0, E1, { dicke_mm: DICKE, sc: 0 }); })());
    // Ansicht (Modul 1) und Blatt (Modul 7) fuehren dasselbe Symbol in ihren eigenen Einheiten:
    // dieselbe Regel, dieselben Verhaeltnisse — verglichen wird das zurueckgerechnete Papier-mm.
    ok("[#97] Modul 1 und Modul 7 legen das Symbol nach derselben Regel",
      (() => {
        const p7 = pkt(deckenanschlussSvg(X0, Y0, E7, { dicke_mm: DICKE, sc: scM1 * E7 / E1 }));
        const relM1 = (X0 - pM1[1][0]) / E1, rel7 = (X0 - p7[1][0]) / E7;
        return Math.abs(relM1 - rel7) < 1e-9
          && Math.abs(relM1 - SPANN_MM.dc_versatz) < 1e-9; })());
  }

  // Die Symbolmasse sind ZEICHENMASSE: sie duerfen nirgends als Bauteilmass auftauchen.
  // 2026-10-07: der Nachziehpunkt [P-6] aus #106/#110 ist geschlossen — Modul 5 zeichnet die
  // Spannkomponenten mit DENSELBEN Bausteinen wie Modul 1/7; die Altformen sind entfallen.
  ok("[#106] Modul 5 zeichnet mit den gemeinsamen Bausteinen, keine Altformen mehr",
    (() => { const q = readFileSync(new URL("../../docs/shared/sembla-montage.js",
      import.meta.url), "utf8");
      return !/NACHZIEHPUNKT \[P-6\] \(#110\/#106\)/.test(q)
        && !/r="2\.8" fill="\$\{FARBE\.mutter\}"/.test(q)
        && !/width="9" height="6" rx="1\.5"/.test(q)
        && /anker \+= schraubeSvg\(/.test(q) && /vorn \+= kopplungsmutterSvg\(/.test(q); })());
}

// ---- Issue #97: Ausgleichspunkte als dauerhafte Marke unter dem Bodenblech ---------------
//
// Geprueft wird die EINE exportierte Zeichenfunktion am ECHTEN Wandelement aus `buildWall`
// ([A-20]…[A-24]): Zahl und Lage der Marken, die leere Liste, die Herkunft der Kennfarbe und —
// als Gegenprobe zum ausdruecklichen Nicht-Ziel des Pakets — die ZEICHENGLEICHHEIT von
// `konturSvg()` und den Baugruppenbildern gegen einen eingefrorenen Vergleich.
{
  // Zeichenabbildung, wie ein Aufrufer sie stellt: mm -> Zeichenkoordinaten, y von unten.
  const scAG = 0.1, bthAG = 1.5, eAG = SPANN_EINHEIT.blatt;
  const XAG = v => 10 + v * scAG, YAG = v => 300 - v * scAG;
  const UK = YAG(0) + bthAG;   // Unterkante des Spannblechs unten — die Bezugskante der Marke
  /** Dreiecke einer Zeichenkette als {spitze_x, spitze_y, unten_y, breite, farbe}. */
  const dreiecke = t => [...String(t).matchAll(
    /<polygon(?: class="([^"]*)")? points="([-\d.]+),([-\d.]+) ([-\d.]+),([-\d.]+) ([-\d.]+),([-\d.]+)" fill="([^"]+)"\/>/g)]
    .map(m => ({ klasse: m[1], x: +m[2], y: +m[3], lx: +m[4], ly: +m[5], rx: +m[6], ry: +m[7],
      farbe: m[8] }));

  const WAG = buildWall("AG-Wand", 3000, 2600, [], null, PS_BLECH);
  const svgAG = ausgleichspunktSvg(WAG, XAG, YAG, scAG, bthAG, { e: eAG });
  const dAG = dreiecke(svgAG);
  ok("[#97] die Marken kommen aus w.ausgleichspunkte — eine je Punkt, in Reihenfolge",
    WAG.ausgleichspunkte.length > 2 && dAG.length === WAG.ausgleichspunkte.length
    && dAG.every((d, i) => Math.abs(d.x - XAG(WAG.ausgleichspunkte[i].x_mm)) < 1e-9));
  ok("[#97] jede Marke haengt UNTER der Blechunterkante: Spitze auf der Kante, Koerper darunter",
    dAG.length > 0 && dAG.every(d => Math.abs(d.y - UK) < 1e-9
      && d.ly > UK && Math.abs(d.ly - d.ry) < 1e-9));
  ok("[#97] sie ist symmetrisch um die Punktlage und damit spiegelfest",
    dAG.every(d => Math.abs((d.x - d.lx) - (d.rx - d.x)) < 1e-9 && d.rx > d.lx));
  // Genau der Fall des Pakets: eine Wand mit DREI Punkten ([A-24] Override) — die Marken stehen
  // an genau diesen x-Positionen, nichts wird aufgefuellt.
  {
    const W3 = buildWall("AG-3", 3250, 2600, [], null,
      { top_connection: "blech", ausgleich_override_mm: [300, 1700, 2900] });
    const d3 = dreiecke(ausgleichspunktSvg(W3, XAG, YAG, scAG, bthAG, { e: eAG }));
    ok("[#97] drei Ausgleichspunkte ergeben drei Marken an genau diesen x-Positionen",
      W3.ausgleichspunkte.length === 3 && d3.length === 3
      && [300, 1700, 2900].every((xm, i) => Math.abs(d3[i].x - XAG(xm)) < 1e-9));
  }
  // Leere Liste und Alt-Wandelement ohne das Feld: LEERE Zeichenkette, kein erfundener Punkt.
  ok("[#97] leere Liste, fehlendes Feld und fehlendes Wandelement ergeben die leere Zeichenkette",
    (() => {
      const leer = JSON.parse(JSON.stringify(WAG)); leer.ausgleichspunkte = [];
      const alt = JSON.parse(JSON.stringify(WAG)); delete alt.ausgleichspunkte;
      const f = w => ausgleichspunktSvg(w, XAG, YAG, scAG, bthAG, { e: eAG });
      return f(leer) === "" && f(alt) === "" && f(null) === "" && f({}) === ""; })());
  // Die Kennfarbe kommt aus dem Darstellungsschluessel — nicht aus einem Hex-Wert in der
  // Zeichenzeile ([D-4]).
  ok("[#97] die Kennfarbe kommt aus AUSGLEICHSPUNKT.farbe",
    dAG.every(d => d.farbe === AUSGLEICHSPUNKT.farbe)
    && /#[0-9a-f]{3,6}/i.test(AUSGLEICHSPUNKT.farbe)
    && !!AUSGLEICHSPUNKT.label
    && dreiecke(ausgleichspunktSvg(WAG, XAG, YAG, scAG, bthAG, { e: eAG, farbe: "#123456" }))
      .every(d => d.farbe === "#123456"));
  // [D-4] Kollisionsfreiheit: die Marke darf mit Zuschnitt, Spannkomponenten, Einlegeblech,
  // Deckenanschluss und dem Blech selbst nicht verwechselbar sein — insbesondere nicht mit dem
  // Reststueck-Violett, dem die frueheren Editorgriffe (#8a5cf6) zu nahe lagen.
  ok("[#97] die Kennfarbe kollidiert mit keinem anderen Darstellungsschluessel ([D-4])",
    (() => {
      const fremd = [...Object.values(STUECK_FARBE), ...Object.values(SPANN_FARBE),
        BLECHSTOSS.farbe, ZWISCHENPUNKT.farbe, DECKENANSCHLUSS.farbe,
        Z_FARBE.stahl, Z_FARBE.stahl_rand, Z_FARBE.i2, Z_FARBE.i3, Z_FARBE.stein_rand,
        Z_FARBE.kontur, Z_FARBE.oeffnung, Z_FARBE.text, Z_FARBE.raster];
      const f = AUSGLEICHSPUNKT.farbe.toLowerCase();
      return !fremd.map(c => String(c).toLowerCase()).includes(f)
        && f !== "#7a3fd6" && f !== "#8a5cf6"; })());
  // Symbolmass: die Marke skaliert mit `e` (Papier-mm), NICHT mit dem Wandmasstab — dieselbe
  // Regel wie bei Einlegeblech und Deckenanschluss ([D-9]/#106).
  ok("[#97] Basisbreite und Hoehe sind Symbolmasse aus SPANN_MM und skalieren mit `e`",
    (() => {
      const d1 = dreiecke(ausgleichspunktSvg(WAG, XAG, YAG, scAG, bthAG, { e: 1 }))[0];
      const d5 = dreiecke(ausgleichspunktSvg(WAG, XAG, YAG, scAG, bthAG, { e: 5 }))[0];
      return Math.abs((d1.rx - d1.lx) - SPANN_MM.ag_b) < 1e-9
        && Math.abs((d1.ly - d1.y) - SPANN_MM.ag_h) < 1e-9
        && Math.abs((d5.rx - d5.lx) - 5 * SPANN_MM.ag_b) < 1e-9
        && Math.abs((d5.ly - d5.y) - 5 * SPANN_MM.ag_h) < 1e-9; })());
  // Nicht-Ziel des Pakets: Modul 5 zeigt die Marke NICHT und bleibt zeichengleich. Geprueft
  // an der Farbe, an der Form UND an einem eingefrorenen Vergleich der ganzen Zeichenkette.
  {
    const absAG = montageAbschnitte(WR);
    const bilder = absAG.map(a => abschnittSvg(WR, a, 900, 430)).join("");
    const kontur = konturSvg(WR, null, 900, 250);
    const kurz = t => createHash("sha256").update(t).digest("hex").slice(0, 16);
    ok("[#97] Nicht-Ziel: Modul 5 zeichnet keine Ausgleichspunktmarke",
      WR.ausgleichspunkte.length > 0
      && !kontur.includes(AUSGLEICHSPUNKT.farbe) && !bilder.includes(AUSGLEICHSPUNKT.farbe)
      && dreiecke(kontur).length === 0 && dreiecke(bilder).length === 0);
    ok("[#97] Nicht-Ziel: konturSvg und die Baugruppenbilder bleiben zeichengleich (eingefroren)",
      // 2026-10-07 ([D-4]) neu eingefroren: allein der Legendentext der Stangen hat sich
      // geaendert („Standardlänge" -> „Gewindestange <Länge> mm"); Geometrie gleich.
      // 2026-10-07 (Bauteile Modul 1/5/7 gleich) neu eingefroren: die Baugruppenbilder
      // zeichnen Schraube, Muttern und Spannplatte mit den gemeinsamen Bausteinen und die
      // Stange masstaeblich; Kontur, Reihen und Ausgleichspunkte (keine) unveraendert.
      // 2026-10-29 ([V-3]/[V-11]/[V-12], Miro R01) neu eingefroren: allein die Achslage hat sich
      // geaendert — der alte Kern mit den neuen Achsen als manuelle Achsen ([V-9]) zeichnet
      // zeichengleich.
      // 2026-12-08 ([A-10], Felix: nur noch 1250/625/375/250 mm) neu eingefroren: allein die
      // Bodenblechteilung hat sich geaendert — mit der alten vollen Reihe als zulaessigem Satz
      // ergeben sich exakt die vorigen Werte.
      // 2026-12-11 ([A-15], Felix: Einlegeblech-Vorgabereihe aus der hoechsten Stelle der Wand,
      // Gleichstand nach oben) neu eingefroren: allein die Einlegeblech-Symbole sind um eine Lage
      // gewandert — gegen den Stand davor Element fuer Element verglichen, sonst zeichengleich.
      // 2026-12-13 (T10, Gewindestangen-Baugruppen) neu eingefroren: allein der Legendentext
      // der Bilder nennt je Laenge den Typ („(unten)“ …); Kontur unveraendert.
      // 2026-12-13 (Runde 3, Schreibweise „Unten / Mitte / Oben“) neu eingefroren: allein die
      // Grossschreibung im Legendentext — gegen den Stand davor Zeile fuer Zeile verglichen.
      // 2026-12-13 (Runde 4, „Spannblech unten“ statt „Bodenblech“/„Fuß“) neu eingefroren: allein
      // dieser Wortlaut und die Breite des weissen Textschilds dahinter (folgt der Textlaenge) —
      // gegen den Stand davor Zeile fuer Zeile verglichen.
      kurz(kontur) === "f164b959961f894a" && kurz(bilder) === "9d0028912931622c");
  }
  // Die Marke ist DARSTELLUNG: aus ihr wird nichts abgeleitet, und die Punktliste bleibt die
  // eine Quelle der Menge ([A-18]).
  ok("[#97] keine Rechenwirkung: Stueckliste und Punktzahl bleiben unberuehrt",
    (() => {
      const vor = JSON.stringify(semblaBom(WAG));
      ausgleichspunktSvg(WAG, XAG, YAG, scAG, bthAG, { e: eAG });
      return JSON.stringify(semblaBom(WAG)) === vor
        && semblaBom(WAG).ausgleichspunkte === WAG.ausgleichspunkte.length; })());
}

// ---- Issue #136: obere Ausgleichslage in der Montagedarstellung -------------------------------
//
// Die Montage zeigt GENAU EINE obere Ausgleichsreihe mit ihrer REALEN Hoehe und ihrer realen
// z-Lage, fortlaufend nummeriert. Jede Reihenhoehe kommt aus den kanonischen Lagenkanten des
// Rechenkerns (`courses[]`/`wandLagenKanten`) — es gibt keine 200-mm-Ersatzgeometrie und keine
// zweite Hoehenrechnung in diesem Modul. Die Nummerierung der regulaeren Lagen bleibt unberuehrt,
// und eine reine 200-mm-Wand ist zeichenkettengleich zum Stand davor (eingefroren).
{
  // 2570 mm = 12 reguläre Lagen (2400) + EINE Ausgleichslage 170 mm (2400 … 2570).
  const WAGL = buildWall("IW-AGL", 3000, 2570, [], null, { top_connection: "blech" }, [], null, true);
  const KAGL = wandLagenKanten(WAGL);
  const letzteK = KAGL[KAGL.length - 1];
  const kurz = t => createHash("sha256").update(String(t)).digest("hex").slice(0, 16);

  ok("[#136] Vorbedingung: der Core liefert 13 Lagen mit EINER Ausgleichslage 170 mm",
    WAGL.lagen === 13 && WAGL.height_mm === 2570
    && WAGL.courses.filter(c => c.ausgleich === true).length === 1
    && letzteK.lage === 12 && letzteK.unterkante_mm === 2400
    && letzteK.oberkante_mm === 2570 && letzteK.hoehe_mm === 170);

  // (a) Die Kontur der Wand schliesst REAL auf 2570 ab — nicht auf dem naechsten 200er-Raster.
  ok("[#136] topLagen/oberkantenAbschnitte fuehren die reale Oberkante 2570",
    topLagen(WAGL).every(n => n === 13)
    && oberkantenAbschnitte(WAGL).every(a => a.hoehe_mm === 2570 && a.lagen === 13)
    && lagenOberkanteMm(WAGL, 13) === 2570 && lagenOberkanteMm(WAGL, 12) === 2400);

  // (b) GENAU EINE oberste Ausgleichsreihe im Baugruppenbild, real 170 mm hoch, an z = 2400…2570.
  const absAGL = montageAbschnitte(WAGL);
  const letzterAb = absAGL[absAGL.length - 1];
  const svgAGL = abschnittSvg(WAGL, letzterAb, 900, 430);
  // Dieselbe Abbildung wie im Produktivcode — hier nur nachvollzogen, nicht nachgerechnet.
  const scAGL = Math.min((900 - 52 - 34) / WAGL.length_mm, (430 - 34 - 26) / letzterAb.z_top_mm);
  const yAGL = z => 34 + letzterAb.z_top_mm * scAGL - z * scAGL;
  const reAGL = [...svgAGL.matchAll(/<rect x="[-\d.e]+" y="([-\d.e]+)" width="[-\d.e]+" height="([-\d.e]+)" fill="(#[0-9a-f]+)"/g)]
    .map(m => ({ y: +m[1], h: +m[2], f: m[3] }))
    // Steinfarben des Baugruppenbildes (i3/i2 und die blassen, bereits montierten Reihen).
    .filter(r => ["#cfd3d8", "#bcc2c9", "#e9ebee"].includes(r.f));
  const obenAGL = reAGL.filter(r => Math.abs(r.y - yAGL(2570)) < 1e-6);
  ok("[#136] Baugruppenbild: die oberste Steinreihe liegt real bei 2400…2570 mm",
    obenAGL.length > 0
    && obenAGL.every(r => Math.abs(r.h - 170 * scAGL) < 1e-6)
    && reAGL.every(r => r.y >= yAGL(2570) - 1e-6));
  ok("[#136] Baugruppenbild: KEINE 200-mm-Ersatzgeometrie fuer die Ausgleichslage",
    obenAGL.every(r => Math.abs(r.h - 200 * scAGL) > 1e-6));

  // (c) Fortlaufende Nummerierung: die Ausgleichsreihe ist Reihe 13, die regulaeren 1…12.
  ok("[#136] Baugruppenbild: die Ausgleichsreihe traegt die fortlaufende Nummer 13",
    letzterAb.reihen.bis === 13 && letzterAb.z_bis_mm === 2570
    && />13<\/text>/.test(svgAGL));
  ok("[#136] die Reihenbereiche decken 1…13 lueckenlos ab (Nummerierung unveraendert)",
    (() => {
      const echte = absAGL.filter(a => a.art !== "schnitt0");
      let c = 1;
      for (const a of echte) { if (a.reihen.von !== c) return false; c = a.reihen.bis + 1; }
      return c === 14; })());

  // (d) Wandueberblick: jede Reihe steht auf ihrer kanonischen Kante, die Nummer 13 ist sichtbar.
  const konAGL = konturSvg(WAGL, letzterAb, 900, 250);
  ok("[#136] Wandueberblick: Reihenhoehen == kanonische Lagenkanten, Nummer 13 sichtbar",
    (() => {
      const sc = Math.min((900 - 62 - 24) / WAGL.length_mm, (250 - 16 - 40) / WAGL.height_mm);
      const yB = 16 + WAGL.height_mm * sc;
      const soll = KAGL.map(k => ({ y: yB - k.oberkante_mm * sc, h: k.hoehe_mm * sc }));
      // Nur die STEINRECHTECKE (sie tragen `stroke="#aeb3ba"`) — Oeffnungen und Bleche
      // haben eigene Kanten und gehoeren nicht zur Lagenpruefung.
      const re = [...konAGL.matchAll(/<rect x="[-\d.e]+" y="([-\d.e]+)" width="[-\d.e]+" height="([-\d.e]+)"[^>]*stroke="#aeb3ba"/g)]
        .map(m => ({ y: +m[1], h: +m[2] }));
      return re.length > 0
        && re.every(r => soll.some(s => Math.abs(s.y - r.y) < 1e-6 && Math.abs(s.h - r.h) < 1e-6))
        && soll.some(s => re.some(r => Math.abs(r.h - 170 * sc) < 1e-6))
        && />13<\/text>/.test(konAGL); })());

  // (e) Die Anleitung BENENNT die Ausgleichslage mit ihrem realen Mass — sie behauptet nicht
  // weiterhin „je 20 cm" fuer die oberste Reihe.
  const seitenAGL = montageSeiten(WAGL);
  ok("[#136] die Uebersichtsseite nennt die oberste Reihe als Ausgleichslage mit 170 mm",
    /oberste Reihe 13 = Ausgleichslage, 170 mm/.test(seitenAGL[0].html)
    && /oberste Reihe 13 ist die <b>Ausgleichslage<\/b> mit 170 mm/.test(seitenAGL[0].html));

  // (f) Die Hoehen stammen aus der EINEN kanonischen Quelle — kein Nachbau im Modul.
  ok("[#136] lagenKantenVonWand liefert unveraendert die Kanten des Rechenkerns",
    JSON.stringify(lagenKantenVonWand(WAGL)) === JSON.stringify(wandLagenKanten(WAGL)));
  ok("[#136] keine Lagenhoehe mehr aus `Lagenindex x course_mm` im Montagecode", (() => {
    const q = readFileSync(new URL("../../docs/shared/sembla-montage.js", import.meta.url), "utf8");
    return !/\(c\.lage \+ 1\) \* C/.test(q) && !/tl\[k\] \* C/.test(q)
      && !/Math\.floor\(r\.z_mm \/ C\)/.test(q) && !/Math\.round\(h \/ C\)/.test(q)
      && /import \{ wandLagenKanten, wirksameZwischenpunkte \} from "\.\/sembla-core\.js"/.test(q); })());

  // (g) MUSS-NICHT: eine reine 200-mm-Wand bleibt zeichenkettengleich — eingefroren.
  // `montageSeiten` neu eingefroren am 2026-10-07: einzige Aenderung ist die Stueckliste, in
  // der die Kopplungsmutter nach [P-18] in Stangenstoss und Fuss getrennt steht; Kontur und
  // Baugruppenbilder sind unveraendert.
  const W200 = buildWall("IW-200", 3000, 2600, [new Opening(6, 12, 0, 10, "tuer")], null,
    { top_connection: "blech" }, [{ x0_mm: 1500, x1_mm: 2250, height_mm: 2000 }]);
  const bilder200 = montageAbschnitte(W200).map(a => abschnittSvg(W200, a, 900, 430)).join("");
  // 2026-12-06 (Felix, Oeffnungen tuerkis) alle drei neu eingefroren: allein die Oeffnungsfarbe
  // #c9461c -> #14b8c6; mit der alten Farbe zurueckgetauscht ergeben sich exakt die alten Werte.
  // 2026-12-07 (Felix, einheitliches dunkleres Tuerkis) alle drei neu eingefroren: allein
  // #14b8c6 -> #0e9aa7; zurueckgetauscht ergeben sich exakt die Werte vom 06.12.
  ok("[#136] Nicht-Ziel: die 200-mm-Referenzwand bleibt zeichenkettengleich (eingefroren)",
    // 2026-12-08 ([A-10], nur noch 1250/625/375/250 mm) alle drei neu eingefroren: allein die
    // Bodenblechteilung; mit der alten vollen Reihe als Satz ergeben sich exakt die Werte davor.
    // 2026-12-11 ([A-15], Felix: Einlegeblech-Vorgabereihe aus der hoechsten Stelle der Wand,
    // Gleichstand nach oben) neu eingefroren: allein die Einlegeblech-Symbole sind um eine Lage
    // gewandert — gegen den Stand davor Element fuer Element verglichen, sonst zeichengleich.
    // 2026-12-11 erneut (Felix: Segmente ohne Vorgabereihe ohne Einlegeblech): allein die
    // Einlegeblech-Symbole ueber der Tuer entfallen, in der Stueckliste Einlegeblech und Mutter
    // 14x -> 11x (gegen den Stand davor Element fuer Element verglichen).
    // 2026-12-11 erneut ([V-7] entfallen, [V-15] keine Nachbarachsen): alle drei neu eingefroren —
    // allein die Achslage; der alte Kern mit den neuen Achsen als manuelle Achsen liefert dasselbe
    // Wandelement.
    kurz(konturSvg(W200, null, 900, 250)) === "97c9dc8d0a85dc7b"
    // 2026-10-07 ([D-4]) neu eingefroren: nur der Stangen-Legendentext der Bilder hat sich
    // geaendert („Gewindestange <Länge> mm"), und die Sichtstuecke der Abschnitte tragen
    // zusaetzlich ihre reale `len_mm`; Reihen, Kanten und Geometrie sind gleich.
    // 2026-10-07 erneut: Spannkomponenten der Bilder aus den gemeinsamen Bausteinen, Stange
    // masstaeblich (Bauteile Modul 1/5/7 gleich); Reihen, Kanten und Kontur unveraendert.
    // 2026-12-13 (T10, Felix: Gewindestangen-Baugruppen) neu eingefroren: allein der
    // Legendentext nennt je Laenge den Typ („Gewindestange 1100 mm (unten)“) und die Legende
    // rueckt entsprechend; Geometrie und Bauteile gegen den Stand davor Element fuer Element gleich.
    // 2026-12-13 (Runde 3) neu eingefroren: allein die Grossschreibung „(Unten, Mitte)“/„(Oben)“
    // im Legendentext — gegen den Stand davor Zeile fuer Zeile verglichen.
    // 2026-12-13 (Runde 4, „Spannblech unten“ statt „Bodenblech“/„Fuß“) neu eingefroren: allein
    // dieser Wortlaut und die Breite des weissen Textschilds dahinter (folgt der Textlaenge) —
    // gegen den Stand davor Zeile fuer Zeile verglichen.
    && kurz(bilder200) === "588426a7d516192e"
    // 2026-10-29 ([V-3]/[V-11]/[V-12], Miro R01) neu eingefroren: allein die Achslage hat sich
    // geaendert — der alte Kern mit den neuen Achsen als manuelle Achsen ([V-9]) liefert
    // Kontur, Baugruppenbilder und Zeichnung zeichengleich.
    // 2026-12-13 (T10) neu eingefroren: Stueckliste (Kurzform) mit den Baugruppen unten/Mitte/
    // oben und den Bestandteil-Namen, dazu der Legendentext der Bilder (s. o.); sonst gleich.
    // 2026-12-13 (Runde 3) neu eingefroren: Stueckliste in Montagereihenfolge, Namen mit den
    // vormontierten Teilen (kein „ohne …“), Baugruppe Abdeckblech, Legendentext gross; sonst gleich.
    // 2026-12-13 (Runde 4) neu eingefroren: „Kopfblech“ heisst „Spannblech oben“, und weil die
    // Referenzwand ein Spannblech oben hat, entfaellt die Baugruppe Abdeckblech — gegen den Stand
    // davor verglichen (alter Text mit diesen Ersetzungen und ohne die fuenf Zeilen = neuer Text).
    // 2026-12-13 (Runde 4, „Spannblech unten“ statt „Bodenblech“/„Fuß“) neu eingefroren: allein
    // dieser Wortlaut und die Breite des weissen Textschilds dahinter (folgt der Textlaenge) —
    // gegen den Stand davor Zeile fuer Zeile verglichen.
    // 2026-12-14 (Felix: „Ausgleichsblech“ ohne Zusatz „(unter dem Spannblech unten)“) neu
    // eingefroren: alter Text mit dieser einen Ersetzung = neuer Text; Kontur und Bilder gleich.
    // 2026-12-14 (Felix, Ausgleichsplatten 30 x 100, Hoechstabstand 350 mm) Seiten neu
    // eingefroren: allein die Menge „Ausgleichsblech 9× -> 11×“ — gegen den Stand davor verglichen.
    // 2026-12-14 (K5, Felix: Stueckliste einheitlich in mm) neu eingefroren: alter Text mit
    // cm -> mm in den Bezeichnungen (Gewindestange, Spannstueck, Stein) = neuer Text.
    // 2026-12-16 (Felix: „Ausgleichsplatte“ statt „Ausgleichsblech“) neu eingefroren: alter Text
    // mit dieser einen Ersetzung = neuer Text.
    // 2026-12-16 (Felix: Einlegeblech NICHT vormontiert) neu eingefroren: allein die Stueckliste —
    // Stangennamen ohne „Einlegeblech“, Einlegeblech eigene Zeile ohne „vormontiert“ hinter der
    // Mutter — gegen den Stand davor Zeile fuer Zeile verglichen; Kontur und Bilder gleich.
    && kurz(JSON.stringify(montageSeiten(W200))) === "d6bd6218b8066b49");
  ok("[#136] Nicht-Ziel: die 200-mm-Referenzwand nennt keine Ausgleichslage",
    !/Ausgleichslage/.test(montageSeiten(W200).map(s => s.html).join("")));
}

let fail = 0; for (const [n, c] of checks) { console.log((c ? "  ok  " : "FAIL  ") + n); if (!c) fail++; }
console.log(`\n${checks.length - fail}/${checks.length} ok`); process.exit(fail ? 1 : 0);
