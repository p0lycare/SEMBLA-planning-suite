// Fokussierter Test: technische Zeichnung (Issue #36, Regeln [D-1] … [D-8]).
//
// Prueft den PRODUKTIONS-Baustein docs/shared/sembla-zeichnung.js und seine Verdrahtung
// im zentralen Export (sembla-export.js/baueDateien) direkt — nicht ueber Stubs:
//   * [D-1] Zeichnung entsteht allein aus dem kanonischen Wandelement,
//   * [D-2] Norm-Masstab + mm-genaues SVG (Zeichnung passt wirklich ins Blattfeld),
//   * [D-3] Bemassung: ALLE Masszahlen als reine Millimeterwerte ohne Suffix,
//           Einheit genau einmal im Schriftfeld (#64),
//   * [D-4] Darstellung von Steinen/Oeffnungen/Kontur/Blechen/Stangen inkl. realer
//           Stangenstuecke (Kopplungen, Sonderlaengen) aus stangenEnden(),
//   * [D-5] keine Regellisten auf dem Blatt — die Regel verlangt Aussagewahrheit,
//           keine Darstellung (#61),
//   * [D-6] EINE Ableitung fuer Vorschau und Export,
//   * [D-7] eingaben.zeichnung enthaelt nur Darstellungsoptionen,
//   * [D-8] Schriftfeld nur mit den zwingenden Angaben, ohne Nachweis (#61).
//
// Checkout-autark: alle Waende kommen synthetisch aus dem Core, keine Fixture-Dateien,
// keine vertrauliche Geometrie.

import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
// #136: `wandLagenKanten` ist der PRUEFMASSSTAB der Lagenhoehen — der Test vergleicht die
// Zeichnung gegen die kanonischen Kanten und rechnet keine zweite Geometrie nach.
import { buildWall, Opening, wandLagenKanten } from "../../docs/shared/sembla-core.js";
import { standardEingaben } from "../../docs/shared/storage.js";
import { einbauteile, semblaBomItems } from "../../docs/shared/sembla-bom.js";
import { stangenEnden, stangenStuecke, STUECK_FARBE, STUECK_LABEL,
         bodenblechTeile, bodenblechStoesse, BLECHSTOSS, BLECH_SONDER, abschnittSvg, montageAbschnitte,
         // #138: die kanonischen Bodenblech-Aussparungen und ihr Darstellungsschluessel ([A-28]).
         bodenblechAussparungen, AUSSPARUNG,
         // #110: die gemeinsame Symbolquelle der Spannkomponenten — das Blatt darf dafuer
         // keine eigene Geometrie und keine eigenen Hex-Werte fuehren ([D-4]).
         SPANN_FARBE, SPANN_MM, SPANN_EINHEIT, kupplungDurchmesser, mutterSvg,
         // #97: nur fuer den Vergleich Modul 1 <-> Modul 7 — die Wandansicht ruft genau diese
         // Funktion mit ihrer eigenen Einheit auf, das Blatt mit seiner.
         spannplatteSvg as Z_spannplatteSvg,
         kopplungsmutterSvg as Z_kopplungsmutterSvg,
         ZWISCHENPUNKT, DECKENANSCHLUSS,
         // [A-20]…[A-24]/#97: der Darstellungsschluessel des Ausgleichspunkts und die EINE
         // Zeichenfunktion — das Blatt darf dafuer keine eigene Marke fuehren ([D-4]).
         AUSGLEICHSPUNKT, ausgleichspunktSvg } from "../../docs/shared/sembla-montage.js";
import { wirksameZwischenpunkte } from "../../docs/shared/sembla-core.js";
import * as Z from "../../docs/shared/sembla-zeichnung.js";
import * as OEF from "../../docs/shared/sembla-oeffnung.js";
import { baueDateien, zeichnungHtml, zeichnungSvgText } from "../../docs/shared/sembla-export.js";
// #79 NUR als Vergleichsmassstab fuer Wortlaut und Kennfarbe (Drift-Waechter). Der
// Produktivcode der Zeichnung importiert daraus AUSDRUECKLICH NICHTS — zwei
// Ausgabemodule duerfen nicht aneinanderhaengen; genau das prueft dieser Test mit.
import * as LP from "../../docs/shared/sembla-lageplan.js";

const checks = []; const ok = (n, c) => checks.push([n, !!c]);

// --- Referenzfaelle (synthetisch aus dem Core) -----------------------------
// W  : Wand mit Tuer, gestaffelt -> Oeffnungs-, Bruestungs- und Staffelungsmasse
// W ist ein ausdruecklicher KOPFBLECH-Fall: das Blatt zeigt Boden- UND Kopfblech. Der obere
// Anschluss wird deshalb AUSGESPROCHEN und nicht dem allgemeinen Default ueberlassen.
const W = buildWall("IW-01", 3000, 2600, [new Opening(6, 12, 0, 10, "tuer")], null,
  { top_connection: "blech" },
  [{ x0_mm: 1500, x1_mm: 2250, height_mm: 2000 }]);
// WF : Fenster mit Bruestung (l0 > 0)
const WF = buildWall("IW-02", 4000, 2600, [new Opening(8, 14, 4, 10, "fenster")]);
// WL : lange Wand -> groberer Masstab
const WL = buildWall("IW-03", 12000, 4000, []);
// WSP: oberer Anschluss SPANNPLATTE ([A-2]) -> das Blatt zeigt die Platte am Strangende (#110)
const WSP = buildWall("IW-05", 3000, 2600, [], null, { top_connection: "spannplatte" });
// WSP8: dieselbe Wand, aber MIT dem realen Katalogmass der Spannplattendicke (#92/#97).
// Der Kopfzuschlag IST die Plattendicke; ueber ihn kommt sie in die Zeichnung ([D-4]).
const WSP8 = buildWall("IW-06", 3000, 2600, [], null,
  { top_connection: "spannplatte", rod_kopf_zuschlag_mm: 8 });
// WSPB: buchstaeblich DIESELBE Wand wie WSP — gleicher Name, gleiche Geometrie —, nur mit der
// realen Plattenbreite aus dem Katalog (#97). Genau daran laesst sich zeigen, dass die
// Aenderung eine reine Zeichenaenderung ist: alles ausser den Plattenrechtecken muss byte-gleich
// bleiben. Modul 1 leitet das Feld beim Auslegen ab; das Blatt liest es nur ([D-1]).
const WSPB = buildWall("IW-05", 3000, 2600, [], null,
  { top_connection: "spannplatte", spannplatte_b_mm: 120 });
// WKU30/WKU45: dieselbe Wand mit der REALEN Kopplungsmutterhoehe (#92/#97). Im Wandelement
// steht die HALBE Hoehe als Fussoffset ([A-19]) — gezeichnet wird das Doppelte. Es gibt dafuer
// kein eigenes Feld, und es wird auch keines angelegt.
const WKU30 = buildWall("IW-07", 3000, 2600, [], null, { rod_fuss_offset_mm: 15 });
const WKU45 = buildWall("IW-08", 3000, 2600, [], null, { rod_fuss_offset_mm: 22.5 });
// WSW17/WSW24: dieselbe Wand mit gefuehrter SCHLUESSELWEITE (#97). Sie steht als
// `prestress.kupplung_sw_mm` im Wandelement — abgeleitet beim Auslegen aus dem gewaehlten
// Katalogprodukt. Das Blatt liest sie nur; der Katalog wird hier nie angefasst ([D-1]).
const WSW17 = buildWall("IW-09", 3000, 2600, [], null,
  { rod_fuss_offset_mm: 15, kupplung_sw_mm: 17 });
const WSW24 = buildWall("IW-10", 3000, 2600, [], null,
  { rod_fuss_offset_mm: 15, kupplung_sw_mm: 24 });
// WSM/WSMG: oberer Anschluss SPANNPLATTE mit gefuehrten SPANNMUTTERmassen (#97). Beide stehen
// als `prestress.spannmutter_h_mm`/`spannmutter_sw_mm` im Wandelement — abgeleitet beim
// Auslegen aus dem gewaehlten Katalogprodukt. Das Blatt liest sie nur ([D-1]). WSMG ist
// dieselbe Wand mit einem deutlich groesseren Produkt.
const WSM = buildWall("IW-11", 3000, 2600, [], null,
  { top_connection: "spannplatte", rod_kopf_zuschlag_mm: 8,
    spannmutter_h_mm: 10, spannmutter_sw_mm: 17 });
// Bewusst DERSELBE Wandname wie WSM: die Bit-Gleichheitsprobe unten vergleicht die Blaetter
// zeichenweise, und der Name steht im Schriftfeld — es soll sich nur das Produkt unterscheiden.
const WSMG = buildWall("IW-11", 3000, 2600, [], null,
  { top_connection: "spannplatte", rod_kopf_zuschlag_mm: 8,
    spannmutter_h_mm: 24, spannmutter_sw_mm: 30 });

const eingaben = standardEingaben();
eingaben.projekt.name = "Rettungswache";
eingaben.projekt.bauherr = "Landkreis";
eingaben.projekt.plan_nr = "A-12";
eingaben.projekt.index = "2";
eingaben.projekt.gez = "TB";

// --- 1) [D-7] Darstellungsoptionen: Standard, Normalisierung, Eingaben-Modell ---
const std = Z.standardOptionen();
ok("Standardoptionen: A3, Masse und Steintypen an, ohne Wasserzeichen",
  std.format === "a3" && std.masse === true && std.steintypen === true && std.wasserzeichen === false);
ok("standardEingaben() enthaelt den Zeichnungsabschnitt mit denselben Werten",
  JSON.stringify(standardEingaben().zeichnung) === JSON.stringify(std));
ok("eingaben.zeichnung enthaelt NUR Darstellungsoptionen (keine Geometrie/Statik/Produkte)",
  Object.keys(std).sort().join(",") === "format,masse,planinhalt,steintypen,wasserzeichen");
ok("Format ist keine Wahl mehr: jedes gespeicherte Format wird zu a3 (Grundformat)",
  ["a0", "a4", "a3", undefined, 7].every(f => Z.normOptionen({ format: f }).format === "a3"));
ok("leerer Planinhalt faellt auf den Standard zurueck", Z.normOptionen({ planinhalt: "" }).planinhalt === "Wandmontageplan");
// Umbenennung (Felix 08.12.2026): der alte Standard „Wandabwicklung“ steht in vielen gespeicherten
// Eingaben und gilt beim Lesen als „nicht gesetzt“; ein eigener Planinhalt bleibt.
ok("alter Standard-Planinhalt „Wandabwicklung“ wird als Standard gelesen",
  Z.normOptionen({ planinhalt: "Wandabwicklung" }).planinhalt === "Wandmontageplan"
  && Z.normOptionen({ planinhalt: "Verlegeplan" }).planinhalt === "Verlegeplan"
  && standardEingaben().zeichnung.planinhalt === "Wandmontageplan");
ok("Altprojekt ohne eingaben.zeichnung liefert die Standardoptionen",
  JSON.stringify(Z.optionenAusEingaben({})) === JSON.stringify(std));
ok("gespeicherte Optionen werden uebernommen",
  Z.optionenAusEingaben({ zeichnung: { planinhalt: "Ansicht Nord", masse: false } }).planinhalt === "Ansicht Nord"
  && Z.optionenAusEingaben({ zeichnung: { format: "a4", masse: false } }).masse === false);
// Altbestand: `format: "a4"` (bis 07.12.2026 waehlbar) wird tolerant gelesen — kein Fehler,
// kein Schema-/Formatsprung, und das Blatt ist dasselbe wie ohne die Angabe.
ok("[D-2] altes eingaben.zeichnung.format \"a4\" wird toleriert und wirkt wie der Standard",
  Z.optionenAusEingaben({ zeichnung: { format: "a4" } }).format === "a3"
  && Z.blattHtml(W, {}, Z.optionenAusEingaben({ zeichnung: { format: "a4" } })).html === Z.blattHtml(W, {}, {}).html
  && Z.zeichnungSvg(W, { format: "a4" }).svg === Z.zeichnungSvg(W, {}).svg);

// --- 2) [D-2] Masstab: AUSNAHMSLOS 1:20 — das Blatt waechst, nie der Masstab ---
// (Felix Bauroth 07.12.2026, Todoist „Wandplaene immer im Massstab 1:20")
ok("[D-2] Masstab ist fest 1:20", Z.MASSTAB === 20 && Z.MASSSTAEBE.length === 1 && Z.MASSSTAEBE[0] === 20);
ok("[D-2] waehleMasstab() liefert unabhaengig von Wand und Format 20",
  [[1000, 1000], [3000, 2600], [12000, 4000], [40000, 9000]].every(([l, h]) =>
    Z.waehleMasstab(l, h, "a3") === 20 && Z.waehleMasstab(l, h, "a4") === 20 && Z.waehleMasstab(l, h) === 20));
{
  const DINQ = { a3: [420, 297], a2: [594, 420], a1: [841, 594], a0: [1189, 841] };
  const B = (L, H, o) => Z.blattHtml(buildWall("B", L, H, []), {}, o || {});
  // kurze Wand: kein groesserer Masstab mehr (frueher 1:10/1:15) — A3, 1:20
  const kurz = B(1000, 1000);
  ok("[D-2] kurze Wand: 1:20 auf A3 (kein 1:10/1:15 mehr)",
    kurz.masstab === 20 && kurz.blatt.format === "a3" && !kurz.blatt.verlaengert && kurz.blatt.label === "A3"
    && kurz.papier_mm.w === 420 && kurz.papier_mm.h === 297 && kurz.rand_mm === 10);
  // lange, niedrige Wand: A3-Hoehe, Breite in A4-Faltfeldern verlaengert
  const lang = B(7000, 2600), sehrLang = B(15750, 2600);
  ok("[D-2] lange Wand (> 6,3 m): 1:20, A3-Hoehe, Breite verlaengert in 210-mm-Schritten",
    lang.masstab === 20 && lang.blatt.format === "a3" && lang.blatt.verlaengert
    && lang.papier_mm.h === 297 && lang.papier_mm.w > 420 && lang.papier_mm.w % 210 === 0
    && lang.blatt.label === `A3 verlängert 297 × ${lang.papier_mm.w}`);
  ok("[D-2] sehr lange Wand: Blatt waechst weiter, Masstab bleibt",
    sehrLang.masstab === 20 && sehrLang.papier_mm.w > lang.papier_mm.w && sehrLang.papier_mm.w % 210 === 0);
  // hohe Wand: naechste Hoehe der A-Reihe
  const hoch = B(3000, 4200), sehrHoch = B(3000, 8000), riesig = B(4000, 17000);
  ok("[D-2] hohe Wand (> 3,4 m): 1:20 auf A2, noch hoeher auf A1",
    hoch.masstab === 20 && hoch.blatt.format === "a2" && hoch.blatt.label === "A2"
    && hoch.papier_mm.w === 594 && hoch.papier_mm.h === 420
    && sehrHoch.masstab === 20 && sehrHoch.blatt.format === "a1" && sehrHoch.papier_mm.h === 594);
  ok("[D-2] reicht selbst A0-Hoehe nicht: Hoehe waechst in 297-mm-Schritten, Masstab bleibt 1:20",
    riesig.masstab === 20 && riesig.blatt.format === "sonder" && riesig.papier_mm.h > 841
    && (riesig.papier_mm.h - 841) % 297 === 0 && /^Sonderformat \d+ × \d+$/.test(riesig.blatt.label));
  // Fuer JEDE Wand: Zeichnung passt unverkleinert ins Zeichenfeld ihres Blattes, das Blatt ist
  // das kleinste der Regel, und Blatt, Schriftfeld und @page nennen dasselbe Papier.
  let passt = true, hoeheMinimal = true, normOderFaltfeld = true, einheitlich = true;
  for (const [L, H] of [[500, 600], [1000, 1000], [3000, 2600], [5500, 2600], [6000, 2600], [6500, 2600],
    [9000, 3400], [12000, 3000], [15750, 2400], [25000, 2600], [3000, 3600], [3000, 4200], [2000, 8000],
    [30000, 9000], [4000, 17000]]) {
    for (const o of [{}, { masse: false }]) {
      const w = buildWall("B", L, H, L > 2500 ? [new Opening(6, 12, 0, 10, "tuer")] : []);
      const b = Z.blattHtml(w, {}, o), z = Z.zeichnungSvg(w, o), feld = Z.blattFeld(b.blatt);
      if (b.masstab !== 20 || z.masstab !== 20) passt = false;
      if (z.breite_mm > feld.w + 1e-9 || z.hoehe_mm > feld.h + 1e-9) passt = false;
      const i = Z.FORMATE.indexOf(b.blatt.format);
      if (i > 0) {                                  // das naechstkleinere Format haette nicht gereicht …
        const kl = Z.BLATT[Z.FORMATE[i - 1]], platzH = Z.blattFeld({ ...kl, spalten: 1 }).h;
        const kaestenZuHoch = b.blatt.spalten >= 1 && z.hoehe_mm <= platzH;   // … oder ein Kasten war zu hoch
        if (z.hoehe_mm + 10 <= platzH && !kaestenZuHoch) hoeheMinimal = false;
      }
      const norm = DINQ[b.blatt.format];
      if (norm && b.papier_mm.h !== norm[1]) normOderFaltfeld = false;
      if (norm && !(b.papier_mm.w === norm[0] || (b.blatt.verlaengert && b.papier_mm.w > norm[0] && b.papier_mm.w % 210 === 0)))
        normOderFaltfeld = false;
      if (b.blatt.verlaengert) {                    // genau so breit wie noetig: ein Faltfeld weniger reicht nicht
        const enger = Z.blattFeld({ ...b.blatt, papier_mm: { w: b.papier_mm.w - 210, h: b.papier_mm.h } });
        if (z.breite_mm + 1 <= enger.w && b.papier_mm.w - 210 >= (norm ? norm[0] : 1189)) normOderFaltfeld = false;
      }
      const dok = Z.zeichnungDokument(w, {}, o);
      const seite = (b.papier_mm.w === 420 && b.papier_mm.h === 297) ? "A3 landscape" : `${b.papier_mm.w}mm ${b.papier_mm.h}mm`;
      if (!dok.includes(`@page{size:${seite};margin:10mm}`)
        || !b.html.includes(`style="width:${b.papier_mm.w - 20}mm;height:${b.papier_mm.h - 20}mm;`)
        || !b.html.includes(`<div class="k">Blatt</div><div class="v">${b.blatt.label}</div>`)
        || !b.html.includes(`<div class="k">Maßstab</div><div class="v">1 : 20</div>`)) einheitlich = false;
    }
  }
  ok("[D-2] jede Wand: 1:20 und die Zeichnung passt unverkleinert ins Zeichenfeld ihres Blattes", passt);
  ok("[D-2] Blatthoehe ist die kleinste der A-Reihe, die reicht", hoeheMinimal);
  ok("[D-2] Blatt ist Normformat oder in A4-Faltfeldern (210 mm) verlaengert — nie breiter als noetig", normOderFaltfeld);
  ok("[D-2] Blattgroesse am Blatt, Schriftfeld (Blatt/Massstab) und @page nennen dasselbe Papier", einheitlich);
  // Tabellen: passen sie nicht untereinander, stehen sie in Spalten nebeneinander
  const b3 = B(3000, 2600);
  ok("[D-2] Tabellenspalten: Blatt reserviert die Spaltenbreite (grid-template-columns)",
    b3.blatt.spalten >= 1 && b3.html.includes(`grid-template-columns:1fr ${b3.blatt.spalten * 300 + (b3.blatt.spalten - 1) * 8}px`)
    && /\.zside\{[^}]*flex-wrap:wrap/.test(Z.ZEICHNUNG_CSS));
}
let passtImmer = true, masstabTreu = true;
for (const w of [W, WF, WL, buildWall("k", 1000, 1000, []), buildWall("g", 9000, 3400, [])]) {
  for (const f of ["a3", "a4"]) {
    const z = Z.zeichnungSvg(w, { format: f });
    const feld = Z.blattFeld(Z.blattFuer(w, { format: f }));
    if (z.breite_mm > feld.w + 1e-9 || z.hoehe_mm > feld.h + 1e-9) passtImmer = false;
    // Zeichenmass im SVG = Wandmass / Masstab + Rand
    // … plus je Hoehenkette der Oeffnungen ein Zusatzrand links (Felix 12/2026).
    const ketten = (z.svg.match(/<g class="kette" /g) || []).length;
    const sollB = w.length_mm / z.masstab + 2 * Z.PAD_MM + ketten * Z.OEFFNUNG_KETTE_MM;
    if (Math.abs(z.breite_mm - sollB) > 1e-6) masstabTreu = false;
    // Die SVG-Attribute sind auf 3 Dezimalen gekuerzt (stabile Zeichenkette).
    const mm = z.svg.match(/width="([\d.]+)mm" height="([\d.]+)mm"/);
    if (!mm || Math.abs(+mm[1] - z.breite_mm) > 5e-4 || Math.abs(+mm[2] - z.hoehe_mm) > 5e-4) masstabTreu = false;
  }
}
ok("gewaehlter Masstab haelt das Blattfeld inkl. Zeichnungsrand ein", passtImmer);
ok("SVG traegt mm-Masse und ist exakt 1:Masstab", masstabTreu);
const zA3 = Z.zeichnungSvg(W, { format: "a3" });
ok("SVG hat viewBox in Papier-mm", zA3.viewBox === `0 0 ${zA3.breite_mm} ${zA3.hoehe_mm}`);

// --- 3) [D-1]/[D-4] Zeichnungsinhalt aus dem Wandelement -------------------
const svg = zA3.svg;
const steine = W.courses.reduce((s, c) => s + c.stones.length, 0);
ok("jeder Stein des Wandelements ist gezeichnet", (svg.match(/<rect/g) || []).length >= steine);
ok("i3- und i2-Steine sind unterscheidbar dargestellt",
  svg.includes(Z.FARBE.i3) && svg.includes(Z.FARBE.i2));
ok("Steintypen beschriftet (Option an)", />i3</.test(svg));
ok("Steintyp-Beschriftung abschaltbar", !/>i3</.test(Z.zeichnungSvg(W, { steintypen: false }).svg));
ok("Oeffnung ist mit ihrer Art beschriftet", />Tür</.test(svg) && svg.includes(Z.FARBE.oeffnung));
ok("Fensteroeffnung wird als Fenster beschriftet", />Fenster</.test(Z.zeichnungSvg(WF, {}).svg));
// #123: die dicke schwarze AEUSSERE UMRISSLINIE der Wand ist ERSATZLOS entfallen. Hier stand
// bis dahin `ok("gestufte Wandkontur als Polylinie", /<polyline/…)`. Geprueft wird jetzt das
// Fehlen — und zwar an der GESTUFTEN Kontur selbst, nicht an `<polyline`: Einlegebleche und
// Deckenanschluss zeichnen ebenfalls klassenlose Polylinien innerhalb ihrer Gruppe, ein
// blosses `/<polyline/` waere nach dem Wegfall also weiterhin wahr und sagte nichts.
ok("[#123] das Blatt fuehrt keine aeussere Wandkonturlinie mehr", (() => {
  // Der Konturzug lief ueber die ganze Wandbreite und trug die Konturfarbe als STRICH.
  // Beides darf im Blatt nicht mehr vorkommen; `FARBE.kontur` bleibt Schriftfeldtext (fill).
  const ohneGruppen = svg.replace(/<g class="(zsp|dcs|agp)">[\s\S]*?<\/g>/g, "");
  return !new RegExp(`stroke="${Z.FARBE.kontur}"`).test(svg)
    && !/<polyline points=/.test(ohneGruppen); })());
ok("[#123] es tritt keine Ersatzlinie an ihre Stelle (kein zweiter starker Zug)", (() => {
  // Vorher war die Kontur mit `SW * 2.4` = 0.528 die staerkste Linie des Blattes. Danach ist
  // die staerkste Linie die Gewindestange; kein Zug darf die alte Konturstaerke tragen.
  const sw = [...svg.matchAll(/stroke-width="([-\d.]+)"/g)].map(m => +m[1]);
  return sw.length > 0 && sw.every(v => Math.abs(v - 0.22 * 2.4) > 1e-9); })());
ok("[#123] Steinrechtecke, Oeffnungen und Bleche sind unveraendert vorhanden",
  svg.includes(Z.FARBE.i3) && svg.includes(Z.FARBE.i2)
  && new RegExp(`stroke="${Z.FARBE.stein_rand}"`).test(svg)
  && new RegExp(`stroke="${Z.FARBE.oeffnung}"`).test(svg)
  && (svg.match(new RegExp(Z.FARBE.stahl, "g")) || []).length >= 2);
ok("Spannblech unten und Kopfblech gezeichnet", (svg.match(new RegExp(Z.FARBE.stahl, "g")) || []).length >= 2);
ok("Steinreihen sind nummeriert (1 … lagen)",
  svg.includes(">" + W.lagen + "</text>") && svg.includes(">1</text>"));

// Stangenstuecke: Anzahl der gezeichneten Linien = Summe der realen Stuecke (stangenStuecke)
let stueckSoll = 0, sonderSoll = 0;
for (const col of W.tension_columns) {
  for (const sg of col.segments) {
    stueckSoll += stangenStuecke(W, sg).length;
    for (const st of (sg.stuecke || [])) if (st.art === "sonder") sonderSoll++;
  }
}
const stangenLinien = (svg.match(new RegExp(`stroke="${Z.FARBE.stange}"`, "g")) || []).length;
const sonderLinien = (svg.match(new RegExp(`stroke="${Z.FARBE.stange_sonder}"`, "g")) || []).length;
ok("Stangen werden stueckweise aus den realen `stuecke` gezeichnet",
  stangenLinien + sonderLinien === stueckSoll && stueckSoll > W.tension_columns.length);
ok("Sonderlaengen sind eigens gekennzeichnet", sonderSoll > 0 && sonderLinien === sonderSoll);
// Kopplungen und Verankerungen sind markiert — seit #110 als ZYLINDER in Seitenansicht
// (Rechteck + zwei Stirnkanten) statt als Kreis. Die Aussage der Pruefung ist unveraendert:
// die Anker- und Kopplungsstellen sind im Blatt gekennzeichnet, und zwar in der Mutterfarbe.
const RE_MUTTER = new RegExp(`<rect x="[-\\d.]+" y="[-\\d.]+" width="[-\\d.]+" `
  + `height="([-\\d.]+)" fill="${Z.FARBE.mutter}"/>`, "g");
const mutterHoehen = svg => [...svg.matchAll(RE_MUTTER)].map(m => +m[1]);
// Seit 2026-10-07 tragen Kopplungsmutter (Pink) und Fussschraube eigene Kennfarben.
const RE_KUPPL = new RegExp(`<rect x="[-\\d.]+" y="[-\\d.]+" width="[-\\d.]+" `
  + `height="([-\\d.]+)" fill="${Z.FARBE.kupplung}"/>`, "g");
const RE_SCHR = new RegExp(`<rect x="[-\\d.]+" y="([-\\d.]+)" width="([-\\d.]+)" `
  + `height="([-\\d.]+)" fill="${Z.FARBE.schraube}"/>`, "g");
const schrRects = svg => [...svg.matchAll(RE_SCHR)].map(m => ({ y: +m[1], b: +m[2], h: +m[3] }));
ok("Kopplungen/Verankerungen sind markiert",
  svg.includes(Z.FARBE.mutter) && mutterHoehen(svg).length > 0);
// #97: `<polygon>` ist seither nicht mehr pauschal verboten — die Ausgleichspunktmarke IST ein
// gefuelltes Dreieck ([A-20]…[A-24]). Die Aussage von #110 gilt unveraendert und wird jetzt an
// der FARBE gefuehrt statt am Elementnamen: keine Spannkomponente (Mutter, Kopplungsmutter,
// Spannplatte) wird als Kreis oder Vieleck gezeichnet.
ok("[#110] keine Kreis- oder Sechseckdarstellung der Spannkomponenten im Blatt",
  !/<circle/.test(svg)
  && [...svg.matchAll(/<polygon[^>]*fill="([^"]+)"/g)].every(m =>
    m[1] !== Z.FARBE.mutter && m[1] !== Z.FARBE.platte));

// #110/#106: dieselben Symbolformen wie in der Wandansicht von Modul 1 — geprueft an der
// GEMEINSAMEN Quelle. Die Hoehen im Blatt sind seit #106 die FESTEN Papier-mm aus `SPANN_MM`
// und haengen nicht mehr am Blattmasstab; die Kopplungsmutter bleibt messbar laenger.
{
  const E = SPANN_EINHEIT.blatt;
  const rnd = v => Math.round(v * 1000) / 1000;
  const hM = rnd(SPANN_MM.mutter_h * E), hK = rnd(SPANN_MM.kupplung_h * E);
  const hKopf = rnd(SPANN_MM.kopf_h * E);
  // Erwartete Stellen aus dem realen Wandelement: je innerem Stoss eine Kopplungsmutter,
  // je Fussanschluss eine AUFLIEGENDE Kopplungsmutter samt Schraube ([A-19]/#97), je
  // oberem Mutteranschluss eine kurze Spannmutter.
  let stoesse = 0, fuesse = 0, koepfe = 0, platten = 0;
  for (const col of W.tension_columns)
    for (const sg of col.segments) {
      stoesse += Math.max(0, stangenStuecke(W, sg).length - 1);
      const au = sg.anker_unten || (sg.z0_mm === 0 ? "bodenblech" : "spannplatte");
      const ao = sg.anker_oben || (sg.z1_mm === W.height_mm ? "blech" : "spannplatte");
      if (au === "bodenblech") fuesse++; else platten++;
      if (ao !== "spannplatte") koepfe++; else platten++;
    }
  ok("[#106] alle Kopplungsmuttern stehen im VORDERGRUND, als eigene Gruppe",
    /<g class="kop">/.test(svg)
    && svg.indexOf('<g class="kop">') > svg.indexOf('<g class="zsp">'));
  const kop = /<g class="kop">([\s\S]*?)<\/g>/.exec(svg);
  const kopH = kop ? [...kop[1].matchAll(RE_KUPPL)].map(m => +m[1]) : [];
  ok("[#106] die Vordergrundgruppe traegt genau die Kopplungen und die Fussanschluesse",
    stoesse > 0 && fuesse > 0 && kopH.length === stoesse + fuesse
    && kopH.every(h => Math.abs(h - hK) < 1e-9));
  ok("[#110] die Kopplungsmutter ist im Blatt messbar laenger als die normale Mutter",
    hK > hM && Math.abs(hK / hM - 2.5) < 1e-6);
  // #97: die Schraube am Fuss — Kopf und Schaft, je Fussanschluss einmal. Seit 2026-10-07 in
  // eigener Kennfarbe, der Kopf masstaeblich 7 mm hoch (DIN 933 M10).
  const alleH = mutterHoehen(svg);
  ok("[#97] je Fussanschluss steht eine Schraube mit Kopf im Blatt",
    schrRects(svg).length === 2 * fuesse
    && schrRects(svg).filter(r => Math.abs(r.h - hKopf) < 1e-9).length === fuesse);
  // Kurze Muttern im Blatt: je Kopfblech-Anschluss eine Spannmutter, je Einlegeblech eine
  // Mutter ([A-16]) — und seit #97 je SPANNPLATTE eine Spannmutter, oben wie unten. Der
  // Rechenkern zaehlt genau so (`segSpannmutter` faellt mit `segSpannplatten` zusammen).
  ok("[#97] je Kopfblech, je Einlegeblech UND je Spannplatte genau eine kurze Mutter",
    koepfe > 0 && platten > 0 && alleH.filter(h => Math.abs(h - hM) < 1e-9).length
      === koepfe + platten + wirksameZwischenpunkte(W).length);
  ok("[#97] die Zahl der gezeichneten Spannmuttern deckt sich mit der Stueckliste",
    koepfe + platten === (W.bom && W.bom.spannmuttern));
  ok("[#110] Symbolgeometrie und Kennfarben kommen geteilt aus sembla-montage.js",
    Z.FARBE.mutter === SPANN_FARBE.mutter && Z.FARBE.platte === SPANN_FARBE.platte
    && svg.includes(mutterSvg(0, 0, E, { n: v => rnd(v) }).slice(0, 9)));

  // --- #106: das Blatt zeichnet dasselbe Bauteil in JEDEM Masstab gleich gross -----------
  // Das ist der eigentliche Fehler, den #106 behebt: `sc = 1/masstab` und der Masstab kommt
  // aus der Wandgroesse — eine kleine Wand bekam damit ein Mehrfaches der Symbolgroesse.
  {
    const klein = Z.zeichnungSvg(buildWall("IW-K1", 2000, 2200, [], null, null), { format: "a3" });
    const gross = Z.zeichnungSvg(buildWall("IW-K2", 9000, 3000, [], null, null), { format: "a3" });
    const h = z => [...z.svg.matchAll(RE_MUTTER)].map(m => +m[1]);
    // Seit 07.12.2026 ist der Masstab fest 1:20 ([D-2]) — die Wandgroesse aendert ihn nicht
    // mehr; die Gleichheit der Symbolgroessen unten gilt damit erst recht.
    ok("[#106]/[D-2] verschiedene Wandgroessen, derselbe Blattmasstab 1:20",
      klein.masstab === 20 && gross.masstab === 20);
    ok("[#106] dasselbe Bauteil ist auf beiden Blaettern GLEICH GROSS (keine Wandabhaengigkeit)",
      h(klein).length > 0 && h(gross).length > 0
      && new Set([...h(klein), ...h(gross)].map(v => rnd(v))).size
         === new Set(h(klein).map(v => rnd(v))).size
      && Math.max(...h(klein)) === Math.max(...h(gross))
      && Math.min(...h(klein)) === Math.min(...h(gross)));
    // Vollstaendig: die vorkommenden Hoehen sind GENAU die vier festen Symbolmasse. Der
    // Schraubenschaft ist dabei das einzige Mass, das eine Blechdicke mitnimmt (er reicht von
    // der Mutternmitte bis an die Blechunterkante) — auch die ist ein Zeichenmass des Blattes.
    // Seit 2026-10-07 in drei Kennfarben (Mutter, Kopplungsmutter, Schraube) gelesen; ohne
    // Katalogmasse bleiben alle Hoehen die festen Symbolmasse.
    const schaft = z => rnd(SPANN_MM.kupplung_h / 2 + Math.max(1.2, 15 / z.masstab));
    const soll = z => new Set([hKopf, hM, schaft(z), hK].map(v => rnd(v)));
    const h3 = z => [...h(z), ...[...z.svg.matchAll(RE_KUPPL)].map(m => +m[1]),
      ...schrRects(z.svg).map(r => r.h)];
    ok("[#106] die Symbolhoehen sind genau die festen Papier-mm aus SPANN_MM",
      [klein, gross].every(z => {
        const ist = new Set(h3(z).map(v => rnd(v)));
        return ist.size === soll(z).size && [...ist].every(v => soll(z).has(v)); }));
  }

  // Die Spannplatte ist ein langgezogenes flaches Rechteck: an einer Wand mit Spannplatte
  // oben steht sie im Blatt mit der Bauteilbreite (110 mm) und der festen Dicke, und sie
  // LIEGT AUF der Kante — nicht in der Wand (#106).
  const zSp = Z.zeichnungSvg(WSP, {}), svgSp = zSp.svg, mSp = zSp.masstab;
  const re = new RegExp(`<rect x="[-\\d.]+" y="[-\\d.]+" width="([-\\d.]+)" `
    + `height="([-\\d.]+)" fill="${Z.FARBE.platte}"/>`);
  const mm = re.exec(svgSp);
  ok("[#106] die Spannplatte ist ein langgezogenes, flaches Rechteck (Bauteilbreite 110 mm)",
    !!mm && Math.abs(+mm[1] - rnd(SPANN_MM.platte_b_mm / mSp)) < 1e-3
    && Math.abs(+mm[2] - rnd(SPANN_MM.platte_h * E)) < 1e-3 && +mm[1] > 4 * +mm[2]);
  ok("[#106] die obere Spannplatte liegt AUF der Wandoberkante, nicht in der Wand", (() => {
    // Der Plattenrahmen muss vollstaendig OBERHALB der Oberkante liegen. Die Oberkante ist
    // die kleinste y-Koordinate der Wandkontur; in SVG ist "oberhalb" das kleinere y.
    const alle = [...svgSp.matchAll(new RegExp(`<rect x="[-\\d.]+" y="([-\\d.]+)" `
      + `width="[-\\d.]+" height="([-\\d.]+)" fill="${Z.FARBE.platte}"/>`, "g"))]
      .map(m => ({ y: +m[1], h: +m[2] }));
    // Die Wandoberkante kommt seit #123 aus der EXPLIZITEN Quelle statt aus der (entfallenen)
    // Konturpolylinie: WSP ist ungestaffelt, ihre Oberkante ist damit der Zeichnungsrand
    // `PAD_MM` (`Y(H) = pad + (hPx - H*sc) = pad`). Ueber `<polyline points=` gemessen traefe
    // die Suche jetzt ein Einlegeblech- oder Deckenanschlusspolygon — falsch gruen.
    const oben = Z.PAD_MM;
    return alle.length > 0 && alle.some(r => Math.abs((r.y + r.h) - oben) < 1e-3)
      && alle.every(r => r.y + r.h <= oben + 1e-3);
  })());

  // --- #97: die Platte wird mit ihrer REALEN Katalogdicke gezeichnet ----------------------
  // Gebaut wird ueber den echten Core-Pfad; die Dicke kommt allein aus dem Wandelement
  // (`prestress.rod_kopf_zuschlag_mm`, #92) und wird hier nur gezeichnet. Geprueft wird am
  // REALEN Blatt-SVG, nicht am Zeichenbaustein.
  const zSp8 = Z.zeichnungSvg(WSP8, {}), svgSp8 = zSp8.svg, mSp8 = zSp8.masstab;
  const plattenVon = t => [...t.matchAll(new RegExp(`<rect x="[-\\d.]+" y="([-\\d.]+)" `
    + `width="([-\\d.]+)" height="([-\\d.]+)" fill="${Z.FARBE.platte}"/>`, "g"))]
    .map(m => ({ y: +m[1], b: +m[2], h: +m[3] }));
  ok("[#97] das Wandelement fuehrt die Plattendicke als Katalogmass",
    WSP8.prestress.rod_kopf_zuschlag_mm === 8
    && WSP.prestress.rod_kopf_zuschlag_mm === undefined);
  ok("[#97] im Blatt ist die Plattenhoehe 8 mm mal Blattmasstab", (() => {
    const p8 = plattenVon(svgSp8);
    return p8.length > 0 && p8.every(r => Math.abs(r.h - rnd(8 / mSp8)) < 1e-3);
  })());
  ok("[#97] die Spannmutter sitzt im Blatt unmittelbar auf der Plattenoberkante", (() => {
    const p8 = plattenVon(svgSp8);
    const mu = [...svgSp8.matchAll(new RegExp(`<rect x="[-\\d.]+" y="([-\\d.]+)" `
      + `width="[-\\d.]+" height="([-\\d.]+)" fill="${Z.FARBE.mutter}"/>`, "g"))]
      .map(m => ({ y: +m[1], h: +m[2] }));
    return p8.length > 0 && p8.every(r =>
      mu.some(m => Math.abs((m.y + m.h) - r.y) < 1e-3 && Math.abs(m.h - rnd(hM)) < 1e-3));
  })());
  ok("[#97] die Platte liegt auch mit realer Dicke AUF der Wandoberkante", (() => {
    const oben = Z.PAD_MM;   // s. o.: explizite Quelle statt entfallener Kontur (#123)
    return plattenVon(svgSp8).every(r => r.y + r.h <= oben + 1e-3);
  })());
  ok("[#97] Breite, Farben und Plattenzahl bleiben gegenueber dem Symbolstand unveraendert",
    plattenVon(svgSp8).length === plattenVon(svgSp).length
    && plattenVon(svgSp8).every(r => Math.abs(r.b - rnd(SPANN_MM.platte_b_mm / mSp8)) < 1e-3));
  // Ohne bekanntes Mass wird NICHTS erfunden — das Blatt von WSP bleibt der Altstand.
  ok("[#97] ohne Katalogmass bleibt das Blatt beim festen Symbolmass",
    plattenVon(svgSp).every(r => Math.abs(r.h - rnd(SPANN_MM.platte_h * E)) < 1e-3)
    && mSp === mSp8 && plattenVon(svgSp8)[0].h !== plattenVon(svgSp)[0].h);
  // [D-4]/#97 Muss: Modul 1 und Modul 7 messen dieselbe Plattendicke. Das Blatt rechnet in
  // Papier-mm (`1/masstab`), die Wandansicht in ihren viewBox-Einheiten — verglichen wird
  // deshalb das ZURUECKGERECHNETE Bauteilmass in mm, und das muss beidseits 8 mm sein.
  ok("[#97] Modul 1 und Modul 7 zeigen dieselbe masstaebliche Dicke", (() => {
    const scM1 = (1000 - 2 * 46) / WSP8.length_mm;
    const m1 = Z_spannplatteSvg(0, 0, SPANN_EINHEIT.ansicht, scM1,
      { dicke_mm: WSP8.prestress.rod_kopf_zuschlag_mm });
    const hM1 = +/height="([-\d.]+)"/.exec(m1)[1] / scM1;
    const hM7 = plattenVon(svgSp8)[0].h * mSp8;
    return Math.abs(hM1 - 8) < 1e-9 && Math.abs(hM7 - 8) < 1e-2;
  })());

  // --- #97: die Platte wird mit ihrer REALEN Katalogbreite gezeichnet ---------------------
  // Wieder ueber den echten Core-Pfad; die Breite kommt allein aus dem Wandelement
  // (`prestress.spannplatte_b_mm`) und wird hier nur gezeichnet. Geprueft wird am REALEN
  // Blatt-SVG, nicht am Zeichenbaustein.
  const zSpB = Z.zeichnungSvg(WSPB, {}), svgSpB = zSpB.svg, mSpB = zSpB.masstab;
  ok("[#97] das Wandelement fuehrt die Plattenbreite als Katalogmass",
    WSPB.prestress.spannplatte_b_mm === 120
    && WSP.prestress.spannplatte_b_mm === undefined);
  // Beide Blaetter liegen OBERHALB der Sichtbarkeitsuntergrenze — nur dort ist die gezeichnete
  // Breite ueberhaupt das Bauteilmass. Ohne diese Vorpruefung verglichen die Zeilen darunter
  // zwei geklemmte Werte und waeren auch dann gruen, wenn nichts durchgereicht wuerde.
  ok("[#97] die Probe laeuft im ungeklemmten Masstab (Untergrenze greift hier nicht)",
    mSp === mSpB && 110 / mSp > SPANN_MM.platte_b_min * E
    && 120 / mSpB > SPANN_MM.platte_b_min * E);
  ok("[#97] im Blatt ist die Plattenbreite 120 mm mal Blattmasstab", (() => {
    const pB = plattenVon(svgSpB);
    return pB.length > 0 && pB.every(r => Math.abs(r.b - rnd(120 / mSpB)) < 1e-3);
  })());
  // Ohne bekanntes Mass wird NICHTS erfunden — das Blatt von WSP bleibt der Altstand.
  ok("[#97] ohne Katalogmass bleibt die Breite beim festen Bauteilmass (110 mm)",
    plattenVon(svgSp).every(r => Math.abs(r.b - rnd(SPANN_MM.platte_b_mm / mSp)) < 1e-3)
    && plattenVon(svgSpB)[0].b !== plattenVon(svgSp)[0].b);
  ok("[#97] Dicke, Lage und Plattenzahl bleiben gegenueber dem Altstand unveraendert",
    plattenVon(svgSpB).length === plattenVon(svgSp).length
    && plattenVon(svgSpB).every((r, i) =>
      Math.abs(r.h - plattenVon(svgSp)[i].h) < 1e-9
      && Math.abs(r.y - plattenVon(svgSp)[i].y) < 1e-9));
  // Wertgleichheit des ganzen Blattes: alles ausser den Plattenrechtecken ist byte-gleich —
  // Masstab, Bemassung, Tabellen, Schriftfeld, Muttern, Bleche, Straenge.
  ok("[#97] ausser der Platte selbst aendert sich am Blatt nichts", (() => {
    const ohnePlatte = t => t.replace(new RegExp(`<rect x="[-\\d.]+" y="[-\\d.]+" `
      + `width="[-\\d.]+" height="[-\\d.]+" fill="${Z.FARBE.platte}"/>`, "g"), "");
    return ohnePlatte(svgSpB) === ohnePlatte(svgSp);
  })());
  // [D-4]/#97 Muss: Modul 1 und Modul 7 messen dieselbe Plattenbreite. Verglichen wird — wie
  // bei der Dicke — das ZURUECKGERECHNETE Bauteilmass in mm, und das muss beidseits 120 sein.
  // Die Wandansicht rechnet in ihren viewBox-Einheiten, das Blatt in Papier-mm.
  ok("[#97] Modul 1 und Modul 7 zeigen dieselbe masstaebliche Breite", (() => {
    const scM1 = (1000 - 2 * 46) / WSPB.length_mm;
    const m1 = Z_spannplatteSvg(0, 0, SPANN_EINHEIT.ansicht, scM1,
      { breite_mm: WSPB.prestress.spannplatte_b_mm });
    const bM1 = +/width="([-\d.]+)"/.exec(m1)[1] / scM1;
    const bM7 = plattenVon(svgSpB)[0].b * mSpB;
    // Gegenprobe, dass auch die Wandansicht hier ungeklemmt rechnet.
    return 120 * scM1 > SPANN_MM.platte_b_min * SPANN_EINHEIT.ansicht
      && Math.abs(bM1 - 120) < 1e-9 && Math.abs(bM7 - 120) < 1e-2;
  })());
}

// --- #97: die Kopplungsmutter wird mit ihrer REALEN Einbauhoehe gezeichnet -----------------
// Gebaut wird ueber den echten Core-Pfad; die Hoehe ist das DOPPELTE des Fussoffsets aus #92
// ([A-19]) und wird hier nur gezeichnet. Geprueft wird am REALEN Blatt-SVG.
{
  const E = SPANN_EINHEIT.blatt;
  const rnd = v => Math.round(v * 1000) / 1000;
  const zK30 = Z.zeichnungSvg(WKU30, {}), zK45 = Z.zeichnungSvg(WKU45, {});
  // Dieselbe Wand OHNE das Mass — identische Geometrie, identischer Masstab, identische
  // Stueckelung; der EINZIGE Unterschied ist die Zeichenvorgabe der Mutter. Genau daran laesst
  // sich zeigen, dass die Aenderung eine reine Zeichenaenderung ist.
  const WKUo = { ...WKU30, prestress: { ...WKU30.prestress } };
  delete WKUo.prestress.rod_fuss_offset_mm;
  const zKo = Z.zeichnungSvg(WKUo, {});
  const kopGruppe = t => { const m = /<g class="kop">([\s\S]*?)<\/g>/.exec(t);
    return m ? [...m[1].matchAll(RE_KUPPL)].map(q => +q[1]) : []; };

  ok("[#97] das Wandelement fuehrt die halbe Mutternhoehe als Fussoffset (kein neues Feld)",
    WKU30.prestress.rod_fuss_offset_mm === 15 && WKU45.prestress.rod_fuss_offset_mm === 22.5
    && WSP.prestress.rod_fuss_offset_mm === undefined
    && !("rod_kupplung_hoehe_mm" in WKU30.prestress));
  ok("[#97] im Blatt ist die Mutternhoehe 30 mm mal Blattmasstab", (() => {
    const h = kopGruppe(zK30.svg);
    return h.length > 0 && h.every(v => Math.abs(v - rnd(30 / zK30.masstab)) < 1e-3); })());
  ok("[#97] zwei Katalogprodukte ergeben im Blatt sichtbar verschieden hohe Muttern", (() => {
    const a = kopGruppe(zK30.svg), b = kopGruppe(zK45.svg);
    return a.length > 0 && a.length === b.length && zK30.masstab === zK45.masstab
      && b.every(v => Math.abs(v - rnd(45 / zK45.masstab)) < 1e-3) && b[0] > a[0]; })());
  ok("[#97] ohne Hoehenmass bleibt das Blatt beim festen Symbolmass", (() => {
    const h = kopGruppe(zKo.svg);
    return h.length > 0 && h.every(v => Math.abs(v - rnd(SPANN_MM.kupplung_h * E)) < 1e-3)
      && h[0] !== kopGruppe(zK30.svg)[0]; })());
  ok("[#97] die Fussmutter LIEGT weiterhin auf dem Spannblech unten, der Stoss bleibt zentriert",
    (() => {
      const fuss = WKU30.tension_columns.flatMap(c => c.segments)
        .filter(g => (g.anker_unten || (g.z0_mm === 0 ? "bodenblech" : "spannplatte"))
          === "bodenblech").length;
      // Die Fussmuttern sitzen genau auf der Steinunterkante (z = 0): Unterkante = Y(0). Sie
      // kommt seit #123 aus der EXPLIZITEN Quelle statt aus der entfallenen Konturpolylinie —
      // `Y(0) = PAD_MM + Wandhoehe * Blattmasstab`, unabhaengig von jeder Staffelung.
      const unten = Z.PAD_MM + WKU30.height_mm / zK30.masstab;
      const kop = /<g class="kop">([\s\S]*?)<\/g>/.exec(zK30.svg);
      const rects = [...kop[1].matchAll(new RegExp(`<rect x="[-\\d.]+" y="([-\\d.]+)" `
        + `width="[-\\d.]+" height="([-\\d.]+)" fill="${Z.FARBE.kupplung}"/>`, "g"))]
        .map(m => ({ y: +m[1], h: +m[2] }));
      const auf = rects.filter(r => Math.abs((r.y + r.h) - unten) < 1e-3);
      return fuss > 0 && auf.length === fuss && auf.every(r => r.y < unten); })());
  // RUECKFALL-Gegenprobe: WKU30 fuehrt KEINE Schluesselweite, der Durchmesser bleibt deshalb
  // das Symbolmass. Die masstabsgetreue Breite steht im eigenen Block darunter.
  ok("[#97] ohne Schluesselweite bleibt der Durchmesser das feste Symbolmass", (() => {
    const kop = /<g class="kop">([\s\S]*?)<\/g>/.exec(zK30.svg)[1];
    const b = [...kop.matchAll(/width="([-\d.]+)"/g)].map(m => +m[1]);
    return b.length > 0 && b.every(v => Math.abs(v - rnd(SPANN_MM.d * E)) < 1e-3); })());
  // Der Nachweis, dass NUR Vorspannsymbole und Stangengeometrie am Offset haengen (#128):
  // alles ausser den mutterfarbenen Rechtecken (Kopplungsmuttern, Schraube, Spannmuttern),
  // der Kopplungsgruppe und der Stangengruppe ist zwischen "mit Mass" und "ohne Mass"
  // BYTEGLEICH — Steine, Bleche, Bemassung und Masstab inbegriffen. Die Stangengruppe selbst
  // darf seit #128 NICHT mehr gleich sein: die Stange beginnt mit Mass eine halbe
  // Mutternhoehe hoeher ([A-19]).
  ok("[#97]/[#128] Steine, Bleche, Bemassung und Masstab bleiben wertgleich", (() => {
    const strip = t => t.replace(new RegExp(`<rect[^>]*fill="(?:${Z.FARBE.mutter}|`
        + `${Z.FARBE.kupplung}|${Z.FARBE.schraube})"/>`, "g"), "")
      .replace(/<g class="kop">[\s\S]*?<\/g>/, "")
      .replace(/<g class="stg">[\s\S]*?<\/g>/, "");
    const stg = t => /<g class="stg">([\s\S]*?)<\/g>/.exec(t)[1];
    return zK30.masstab === zKo.masstab && strip(zK30.svg) === strip(zKo.svg)
      && strip(zK30.svg).length > 0 && stg(zK30.svg) !== stg(zKo.svg); })());
  // Die STUECKLISTE (Mengen, Fertigmasse) bleibt wertgleich — der Offset ist Einbaulage,
  // kein Material. Die gezeichneten Stuecke wandern dagegen um GENAU den Offset nach oben
  // (#128/[A-19]): gleicher Zuschnitt, am Bodenblech-Segment um 15 mm angehobene Spannen.
  ok("[#97]/[#128] Stueckliste wertgleich, Stuecke um den Fussoffset angehoben", (() => {
    if (JSON.stringify(semblaBomItems(WKU30)) !== JSON.stringify(semblaBomItems(WKUo)))
      return false;
    const segs30 = WKU30.tension_columns.flatMap(c => c.segments);
    const segsO = WKUo.tension_columns.flatMap(c => c.segments);
    return segs30.every((g, i) => {
      const a = stangenStuecke(WKU30, g), b = stangenStuecke(WKUo, segsO[i]);
      const fo = (g.anker_unten || (g.z0_mm === 0 ? "bodenblech" : "spannplatte"))
        === "bodenblech" ? 15 : 0;
      return a.length === b.length && a.every((s, j) =>
        s.len_mm === b[j].len_mm && s.art === b[j].art
        && Math.abs(s.z0_mm - (b[j].z0_mm + fo)) < 1e-9
        // Das LETZTE Stueck endet beidseits am Segmentende/Materialende ([Z-6]) — nur die
        // inneren Stoesse wandern mit.
        && (j === a.length - 1 || Math.abs(s.z1_mm - (b[j].z1_mm + fo)) < 1e-9));
    }); })());
  ok("[#128] die gezeichnete Stange beginnt eine halbe Mutternhoehe ueber dem Spannblech unten",
    WKU30.tension_columns.flatMap(c => c.segments)
      .filter(g => (g.anker_unten || (g.z0_mm === 0 ? "bodenblech" : "spannplatte"))
        === "bodenblech")
      .every(g => stangenStuecke(WKU30, g)[0].z0_mm === g.z0_mm + 15
        && stangenEnden(WKU30, g)[0] === g.z0_mm + 15 + g.stuecke[0].len_mm));
  // [D-4]/#97 Muss: Modul 1 und Modul 7 messen dieselbe Mutternhoehe. Das Blatt rechnet in
  // Papier-mm (`1/masstab`), die Wandansicht in ihren viewBox-Einheiten — verglichen wird das
  // ZURUECKGERECHNETE Bauteilmass in mm, und das muss beidseits 30 mm sein.
  ok("[#97] Modul 1 und Modul 7 zeigen dieselbe masstaebliche Mutternhoehe", (() => {
    const scM1 = 60 / 200;   // Modul 1: fester Ansichtsmasstab, viewBox-Einheiten je mm
    const m1 = Z_kopplungsmutterSvg(0, 0, SPANN_EINHEIT.ansicht,
      { hoehe_mm: 2 * WKU30.prestress.rod_fuss_offset_mm, sc: scM1 });
    const hM1 = +/height="([-\d.]+)"/.exec(m1)[1] / scM1;
    const hM7 = kopGruppe(zK30.svg)[0] * zK30.masstab;
    return Math.abs(hM1 - 30) < 1e-9 && Math.abs(hM7 - 30) < 1e-2; })());
}

// --- #97: die Kopplungsmutter wird mit ihrer REALEN Schluesselweite gezeichnet -------------
// Gebaut wird ueber den echten Core-Pfad; die Breite ist `kupplung_sw_mm` aus dem Wandelement
// und wird hier nur gezeichnet. Geprueft wird am REALEN Blatt-SVG — Vorschau, Druck-HTML und
// SVG-Datei tragen dieselbe Zeichenkette, weil sie alle aus `zeichnungSvg()` stammen ([D-6]).
{
  const E = SPANN_EINHEIT.blatt;
  const rnd = v => Math.round(v * 1000) / 1000;
  const z17 = Z.zeichnungSvg(WSW17, {}), z24 = Z.zeichnungSvg(WSW24, {});
  // Dieselbe Wand OHNE das Mass — identische Geometrie, identischer Masstab, identische
  // Stueckelung; der EINZIGE Unterschied ist die Zeichenvorgabe der Mutterbreite.
  const WSWo = { ...WSW17, prestress: { ...WSW17.prestress } };
  delete WSWo.prestress.kupplung_sw_mm;
  const zo = Z.zeichnungSvg(WSWo, {});
  const kopBreiten = t => { const m = /<g class="kop">([\s\S]*?)<\/g>/.exec(t);
    return m ? [...m[1].matchAll(/width="([-\d.]+)"/g)].map(q => +q[1]) : []; };
  const kopHoehen = t => { const m = /<g class="kop">([\s\S]*?)<\/g>/.exec(t);
    return m ? [...m[1].matchAll(RE_KUPPL)].map(q => +q[1]) : []; };
  // Waagerechte weisse Linien = die Haarlinien am Stangenstoss (#112); die senkrechte
  // Blechstossmarke aus #91 wird an der Geometrie ausgeschlossen, nicht an der Farbe.
  const haarB = t => [...t.matchAll(
    /<line x1="([-\d.]+)" y1="([-\d.]+)" x2="([-\d.]+)" y2="([-\d.]+)" stroke="#fff"/g)]
    .filter(m => +m[2] === +m[4]).map(m => +m[3] - +m[1]);

  ok("[#97] das Wandelement fuehrt die Schluesselweite (kein neues Feld, nur gelesen)",
    WSW17.prestress.kupplung_sw_mm === 17 && WSW24.prestress.kupplung_sw_mm === 24
    && WKU30.prestress.kupplung_sw_mm === undefined);
  ok("[#97] im Blatt ist die Mutternbreite 17 mm mal Blattmasstab", (() => {
    const b = kopBreiten(z17.svg);
    return b.length > 0 && b.every(v => Math.abs(v - rnd(17 / z17.masstab)) < 1e-3); })());
  ok("[#97] zwei Schluesselweiten ergeben im Blatt verschieden breite Muttern", (() => {
    const a = kopBreiten(z17.svg), b = kopBreiten(z24.svg);
    return a.length > 0 && a.length === b.length && z17.masstab === z24.masstab
      && b.every(v => Math.abs(v - rnd(24 / z24.masstab)) < 1e-3) && b[0] > a[0]; })());
  ok("[#97] die gezeichnete HOEHE aendert sich dabei nicht", (() => {
    const a = kopHoehen(z17.svg), b = kopHoehen(z24.svg);
    return a.length > 0 && a.length === b.length
      && a.every((v, i) => Math.abs(v - b[i]) < 1e-9); })());
  // Bit-Gleichheit ueber den ECHTEN Core-Pfad: dieselbe Wand, nie mit Schluesselweite gebaut,
  // ergibt zeichenweise dasselbe Blatt wie die Wand, der das Feld entnommen wurde.
  ok("[#97] ohne Schluesselweite ist das Blatt BIT-GLEICH zum Stand davor", (() => {
    const WNie = buildWall("IW-09", 3000, 2600, [], null, { rod_fuss_offset_mm: 15 });
    const zNie = Z.zeichnungSvg(WNie, {});
    return zo.svg === zNie.svg && zo.svg !== z17.svg && zo.masstab === z17.masstab
      && kopBreiten(zo.svg).length > 0
      && kopBreiten(zo.svg).every(v => Math.abs(v - rnd(SPANN_MM.d * E)) < 1e-3); })());
  // Der eigentliche Nachweis, dass NUR gezeichnet wurde: alles ausser den mutterfarbenen
  // Rechtecken und den Haarlinien ist zwischen "mit Mass" und "ohne Mass" BYTEGLEICH.
  ok("[#97] Stangenzuschnitt, Bleche, Bemassung und Masstab bleiben wertgleich", (() => {
    const strip = t => t.replace(new RegExp(`<rect[^>]*fill="${Z.FARBE.mutter}"/>`, "g"), "")
      .replace(/<g class="kop">[\s\S]*?<\/g>/, "")
      .replace(/<line [^>]*stroke="#fff"[^>]*\/>/g, "");
    return z17.masstab === zo.masstab && strip(z17.svg) === strip(zo.svg)
      && strip(z17.svg).length > 0; })());
  // [#112] Die Haarlinie ist seit dem AGW-Termin vom 2026-09-28 GENAU so breit wie die
  // gezeichnete Gewindestange (buendig, kein Ueberstand) — unabhaengig von der Mutternbreite.
  ok("[#112] die Haarlinie ist mit und ohne Schluesselweite genau stangenbreit", (() => {
    return [z17, z24, zo].every(z => {
      const hb = haarB(z.svg);
      const soll = Math.max(SPANN_MM.rod_d_min * E, SPANN_MM.rod_d_mm / z.masstab);
      return hb.length > 0 && hb.every(v => Math.abs(v - rnd(soll)) < 1e-3); }); })());
  // [D-4]/#97 Muss: Modul 1 und Modul 7 messen dieselbe Schluesselweite. Verglichen wird das
  // ZURUECKGERECHNETE Bauteilmass in mm, und das muss beidseits 17 mm sein.
  ok("[#97] Modul 1 und Modul 7 zeigen dieselbe masstaebliche Mutternbreite", (() => {
    const scM1 = 60 / 200;   // Modul 1: fester Ansichtsmasstab, viewBox-Einheiten je mm
    const m1 = Z_kopplungsmutterSvg(0, 0, SPANN_EINHEIT.ansicht,
      { sw_mm: WSW17.prestress.kupplung_sw_mm, sc: scM1 });
    const bM1 = +/width="([-\d.]+)"/.exec(m1)[1] / scM1;
    const bM7 = kopBreiten(z17.svg)[0] * z17.masstab;
    return Math.abs(bM1 - 17) < 1e-9 && Math.abs(bM7 - 17) < 1e-2; })());
  // Das Blatt darf die Breite nicht selbst nachrechnen — sie kommt aus der EINEN Funktion.
  ok("[#97] das Blatt zeichnet genau `kupplungDurchmesser()`", (() => {
    const b = kopBreiten(z17.svg)[0];
    return Math.abs(b - rnd(kupplungDurchmesser(E, { sw_mm: 17, sc: 1 / z17.masstab })))
      < 1e-3; })());
}

// --- #97: die SPANNMUTTER wird mit ihrer REALEN Hoehe und Schluesselweite gezeichnet -------
// Gebaut wird ueber den echten Core-Pfad; beide Masse kommen allein aus dem Wandelement
// (`prestress.spannmutter_h_mm`/`spannmutter_sw_mm`) und werden hier nur gezeichnet. Geprueft
// wird am REALEN Blatt-SVG — Vorschau, Druck-HTML und die eigenstaendige SVG-Datei tragen
// dieselbe Zeichenkette, weil sie alle aus `zeichnungSvg()` stammen ([D-6]).
{
  const E = SPANN_EINHEIT.blatt;
  const rnd = v => Math.round(v * 1000) / 1000;
  const zSm = Z.zeichnungSvg(WSM, {}), zSmG = Z.zeichnungSvg(WSMG, {});
  // Dieselbe Wand OHNE die beiden Masse, ueber den echten Core-Pfad nie damit gebaut.
  const WSMo = buildWall("IW-11", 3000, 2600, [], null,
    { top_connection: "spannplatte", rod_kopf_zuschlag_mm: 8 });
  const zSmo = Z.zeichnungSvg(WSMo, {});
  const platten = t => [...t.matchAll(new RegExp(`<rect x="[-\\d.]+" y="([-\\d.]+)" `
    + `width="[-\\d.]+" height="([-\\d.]+)" fill="${Z.FARBE.platte}"/>`, "g"))]
    .map(m => ({ y: +m[1], h: +m[2] }));
  // Spannmuttern: mutterfarbene Rechtecke, die mit ihrer UNTERKANTE auf einer
  // Plattenoberkante sitzen — genau die Definition aus [A-3]/#97. Die Auswahl darf nicht
  // einfach "alle mutterfarbenen Rechtecke" sein: die Kopplungsgruppe ist zwar ausgenommen,
  // die Sechskantschraube am Fuss traegt aber dieselbe Kennfarbe ([A-19]).
  const spannMu = t => { const pl = platten(t);
    return [...t.replace(/<g class="kop">[\s\S]*?<\/g>/, "")
      .matchAll(new RegExp(`<rect x="([-\\d.]+)" y="([-\\d.]+)" width="([-\\d.]+)" `
        + `height="([-\\d.]+)" fill="${Z.FARBE.mutter}"/>`, "g"))]
      .map(m => ({ x: +m[1], y: +m[2], b: +m[3], h: +m[4] }))
      .filter(r => pl.some(q => Math.abs((r.y + r.h) - q.y) < 1e-3)); };

  ok("[#97] das Wandelement fuehrt beide Spannmuttermasse (kein neues Feld, nur gelesen)",
    WSM.prestress.spannmutter_h_mm === 10 && WSM.prestress.spannmutter_sw_mm === 17
    && WSMG.prestress.spannmutter_h_mm === 24 && WSMG.prestress.spannmutter_sw_mm === 30
    && WSMo.prestress.spannmutter_h_mm === undefined
    && WSMo.prestress.spannmutter_sw_mm === undefined);
  ok("[#97] im Blatt kommen GENAU diese Masse an (Mass mal Blattmasstab)", (() => {
    const m = spannMu(zSm.svg);
    return m.length > 0 && m.every(r => Math.abs(r.h - rnd(10 / zSm.masstab)) < 1e-3
      && Math.abs(r.b - rnd(17 / zSm.masstab)) < 1e-3); })());
  ok("[#97] ein deutlich groesseres Produkt zeichnet eine hoehere UND breitere Mutter", (() => {
    const a = spannMu(zSm.svg), b = spannMu(zSmG.svg);
    return a.length > 0 && a.length === b.length && zSm.masstab === zSmG.masstab
      && b.every(r => Math.abs(r.h - rnd(24 / zSmG.masstab)) < 1e-3
        && Math.abs(r.b - rnd(30 / zSmG.masstab)) < 1e-3)
      && b[0].h > a[0].h && b[0].b > a[0].b; })());
  ok("[#97] sie sitzt auch mit realem Mass unmittelbar auf der Plattenoberkante", (() => {
    // Jede Platte traegt genau eine Spannmutter, und keine davon ragt in die Platte hinein
    // (`y < Plattenoberkante`). Ohne die Aufsitzlage waere die Auswahl oben leer — geprueft
    // wird deshalb zusaetzlich, dass ueberhaupt so viele gefunden werden wie Platten da sind.
    const pl = platten(zSmG.svg), mu = spannMu(zSmG.svg);
    return pl.length > 0 && mu.length === pl.length
      && pl.every(r => mu.some(m => Math.abs((m.y + m.h) - r.y) < 1e-3 && m.y < r.y)); })());
  ok("[#97] ohne die Masse ist das Blatt BIT-GLEICH zum Symbolstand", (() => {
    const m = spannMu(zSmo.svg);
    return zSmo.svg !== zSm.svg && zSmo.masstab === zSm.masstab && m.length > 0
      && m.every(r => Math.abs(r.h - rnd(SPANN_MM.mutter_h * E)) < 1e-3
        && Math.abs(r.b - rnd(SPANN_MM.d * E)) < 1e-3); })());
  // Der eigentliche Nachweis, dass NUR gezeichnet wurde: alles ausser den mutterfarbenen
  // Rechtecken ist zwischen "mit Mass" und "ohne Mass" BYTEGLEICH — Stangenzuschnitt, Platten,
  // Bleche, Bemassung, Tabellen, Schriftfeld und Masstab.
  ok("[#97] Zuschnitt, Platten, Mengen, Bemassung und Masstab bleiben wertgleich", (() => {
    const strip = t => t.replace(new RegExp(`<rect[^>]*fill="${Z.FARBE.mutter}"/>`, "g"), "");
    return zSm.masstab === zSmo.masstab && strip(zSm.svg) === strip(zSmo.svg)
      && strip(zSmG.svg) === strip(zSmo.svg) && strip(zSm.svg).length > 0; })());
  // [D-4]/#97 Muss: Modul 1 und Modul 7 zeigen fuer DIESELBE Wand dieselbe Groesse. Verglichen
  // wird das ZURUECKGERECHNETE Bauteilmass in mm — beidseits 24 mm hoch und 30 mm breit.
  ok("[#97] Modul 1 und Modul 7 zeigen dieselbe masstaebliche Spannmuttergroesse", (() => {
    const scM1 = 60 / 200;   // Modul 1: fester Ansichtsmasstab, viewBox-Einheiten je mm
    const m1 = Z_spannplatteSvg(0, 0, SPANN_EINHEIT.ansicht, scM1,
      { dicke_mm: WSMG.prestress.rod_kopf_zuschlag_mm,
        mutter_h_mm: WSMG.prestress.spannmutter_h_mm,
        mutter_sw_mm: WSMG.prestress.spannmutter_sw_mm });
    const r = [...m1.matchAll(/width="([-\d.]+)" height="([-\d.]+)"/g)].map(q =>
      ({ b: +q[1], h: +q[2] }));
    const m7 = spannMu(zSmG.svg)[0];
    return r.length === 2 && Math.abs(r[1].h / scM1 - 24) < 1e-9
      && Math.abs(r[1].b / scM1 - 30) < 1e-9
      && Math.abs(m7.h * zSmG.masstab - 24) < 1e-2
      && Math.abs(m7.b * zSmG.masstab - 30) < 1e-2; })());
  // [D-6]: eine Zeichenableitung — dieselbe Zeichenkette in Vorschau, Druck und SVG-Datei.
  // Der Exportweg rechnet mit `optionenAusEingaben`; seine Marke wird deshalb aus genau diesen
  // Optionen gebildet, wie beim Deckenanschluss-Nachweis weiter unten.
  const marke = (z) => { const mu = spannMu(z.svg);
    return mu.length ? `<rect x="${mu[0].x}" y="${mu[0].y}" width="${mu[0].b}" `
      + `height="${mu[0].h}" fill="${Z.FARBE.mutter}"/>` : null; };
  ok("[#97]/[D-6] Vorschau, Druck-HTML und SVG-Datei tragen dieselbe Spannmutter", (() => {
    const a3 = marke(Z.zeichnungSvg(WSMG, Z.normOptionen({ format: "a3" })));
    const ex = marke(Z.zeichnungSvg(WSMG, Z.optionenAusEingaben(eingaben)));
    return !!a3 && !!ex
      && Z.zeichnungDokument(WSMG, eingaben, { format: "a3" }).includes(a3)
      && Z.zeichnungSvgDatei(WSMG, eingaben, { format: "a3" }).includes(a3)
      && zeichnungHtml(WSMG, eingaben).includes(ex)
      && zeichnungSvgText(WSMG, eingaben).includes(ex); })());
  // Der Katalog wird in Modul 7 nie angefasst ([D-1]/N2): das Blatt kennt nur das Wandelement.
  ok("[#97] Modul 7 importiert dafuer nichts aus dem Katalog",
    !/sembla-katalog/.test(readFileSync("docs/shared/sembla-zeichnung.js", "utf8")));
}

// #110: das Einlegeblech des Zwischenspannpunkts steht jetzt AUCH im Blatt — dieselbe
// Symbolform wie in Modul 1, aus derselben Quelle, mit genau einer Mutter obenauf ([A-16]).
{
  const zp = wirksameZwischenpunkte(W);
  const grp = /<g class="zsp">([\s\S]*?)<\/g>/.exec(svg);
  ok("[#110] Zwischenspannpunkte werden als eigene Gruppe gezeichnet",
    zp.length > 0 && !!grp);
  const profile = grp ? (grp[1].match(/<polyline /g) || []).length : 0;
  const muttern = grp ? (grp[1].match(/<rect /g) || []).length : 0;
  ok("[#110] je wirksamem Punkt genau ein C-Profil und genau eine Mutter",
    profile === zp.length && muttern === zp.length);
  ok("[#110] das C-Profil ist nach unten geoeffnet und nicht gefuellt",
    grp && /fill="none"/.test(grp[1]) && (() => {
      const pts = /points="([^"]+)"/.exec(grp[1])[1].split(" ").map(t => t.split(",").map(Number));
      return pts.length === 4 && pts[1][1] === pts[2][1]
        && pts[0][1] > pts[1][1] && pts[3][1] > pts[2][1]; })());
  ok("[#110] es traegt die Kennfarbe des Einlegeblechs, keine neue Farbe",
    grp && grp[1].includes(ZWISCHENPUNKT.farbe));
  // Die Gruppe liegt VOR Bemassung und Brandschutz: sie verdeckt kein Ausfuehrungsmass,
  // und die Brandschutzgruppe bleibt die letzte des Blattes ([D-4]/#79).
  //
  // UMGEKEHRT MIT #112: bis dahin verlangte diese Stelle ausdruecklich, dass das Einlegeblech
  // NACH den Straengen steht. Genau das war der gemeldete Fehler — das C-Profil legte sich
  // ueber die durchlaufende Gewindestange. Die Stange ist das Bauteil, an dem die Vorspannung
  // abgelesen wird, und liegt seither im Vordergrund; das Einlegeblech steht deshalb jetzt
  // DAVOR. Die uebrige Aussage von #110 bleibt: die Gruppe verdeckt kein Ausfuehrungsmass.
  ok("[#112] die Einlegeblech-Gruppe steht VOR den Straengen und vor Bemassung/Brandschutz",
    svg.indexOf('<g class="zsp">') < svg.indexOf('<g class="stg">')
    && svg.indexOf('<g class="zsp">') > svg.indexOf('<g class="dcs">')
    && svg.indexOf('<g class="zsp">') < svg.indexOf('<g class="brand"'));
  // #106: der Vordergrund der Kopplungsmuttern kommt danach, bleibt aber vor Bemassung und
  // Brandschutzgruppe — er verdeckt kein Ausfuehrungsmass.
  ok("[#106] der Kopplungs-Vordergrund liegt vor Bemassung und Brandschutzgruppe",
    svg.indexOf('<g class="kop">') < svg.indexOf('<g class="brand"'));
  ok("[#110] die Legende benennt das Einlegeblech in Worten",
    Z.legendeHtml(W).includes(ZWISCHENPUNKT.label)
    && !Z.legendeHtml(W).includes('class="dot" style="background:' + Z.FARBE.mutter));
}

// [P-24]/[D-10]/#95/#97: der Deckenanschluss steht als rotes Z im Blatt — dieselbe Symbolform
// wie in Modul 1, aus derselben Quelle, je Anschlusspunkt des Rechenkerns genau einmal.
{
  const dc = W.deckenanschlusspunkte || [];
  const grp = /<g class="dcs">([\s\S]*?)<\/g>/.exec(svg);
  ok("[#95] Deckenanschlusspunkte werden als eigene Gruppe gezeichnet",
    dc.length > 0 && !!grp);
  ok("[#95] je Anschlusspunkt genau ein Symbol, und keine Achse wird erfunden",
    grp && (grp[1].match(/<polyline /g) || []).length === dc.length
    && dc.every(p => (W.tension_columns || []).some(c => c.k === p.k)));
  ok("[#95] das Z ist offen, oberer Schenkel links, unterer rechts", (() => {
    if (!grp) return false;
    const pts = /points="([^"]+)"/.exec(grp[1])[1].split(" ").map(t => t.split(",").map(Number));
    // SVG-y waechst nach unten: der obere Schenkel liegt LINKS und HOEHER, der untere RECHTS.
    return /fill="none"/.test(grp[1]) && pts.length === 4
      && pts[0][1] === pts[1][1] && pts[2][1] === pts[3][1] && pts[0][1] < pts[2][1]
      && pts[0][0] < pts[1][0] && pts[1][0] === pts[2][0] && pts[2][0] < pts[3][0]; })());
  ok("[#95] es traegt die Kennfarbe des Deckenanschlusses, keine neue Farbe",
    grp && grp[1].includes(DECKENANSCHLUSS.farbe));
  // [D-9]: die Zeichenmasse sind die FESTEN Symbolmasse in Papier-mm — nicht aus der Wandgroesse
  // oder dem Blattmasstab gerechnet. Geprueft an der gezeichneten Geometrie selbst.
  ok("[D-9] Schenkellaenge, Hoehe und Strichstaerke sind die festen Symbolmasse", (() => {
    if (!grp) return false;
    const e = SPANN_EINHEIT.blatt;
    const pts = /points="([^"]+)"/.exec(grp[1])[1].split(" ").map(t => t.split(",").map(Number));
    const sw = +/stroke-width="([-\d.]+)"/.exec(grp[1])[1];
    return Math.abs((pts[1][0] - pts[0][0]) - SPANN_MM.dc_schenkel * e) < 1e-6
      && Math.abs((pts[3][0] - pts[2][0]) - SPANN_MM.dc_schenkel * e) < 1e-6
      && Math.abs((pts[2][1] - pts[1][1]) - SPANN_MM.dc_h * e) < 1e-6
      && Math.abs(sw - SPANN_MM.strich * e) < 1e-6; })());
  // Die Gruppe steht VOR den Straengen: Gewindestange, Spannplatte und Kopplungsmutter liegen
  // damit im Vordergrund (#112) und werden vom Symbol nicht verdeckt.
  ok("[#112] die Gruppe steht vor den Straengen — die Gewindestange bleibt im Vordergrund",
    svg.indexOf('<g class="dcs">') < svg.indexOf(`stroke="${Z.FARBE.stange}"`)
    && svg.indexOf('<g class="dcs">') < svg.indexOf('<g class="kop">'));
  ok("[#95] die Legende benennt den Deckenanschluss in Worten",
    Z.legendeHtml(W).includes(DECKENANSCHLUSS.label)
    && !Z.legendeHtml({}).includes(DECKENANSCHLUSS.label));
  ok("[#95] Modul 7 fuehrt fuer das Symbol keine eigene Geometrie und keinen eigenen Hex-Wert",
    (() => {
      const q = readFileSync(new URL("../../docs/shared/sembla-zeichnung.js", import.meta.url), "utf8");
      return /deckenanschlussSvg/.test(q) && !/"#c0392b"/.test(q); })());

  // --- #97: die LAGE des Z am realen Blatt ------------------------------------------------
  // Gemeldet war: der senkrechte Zug lag auf der Gewindestangenachse und wurde von ihr
  // verdeckt, der untere Schenkel lag auf der Wandoberkante und damit unter der Spannplatte.
  // Geprueft wird am erzeugten Blatt-SVG gegen die dort wirklich gezeichneten Bauteile — die
  // Achse kommt aus den STANGENLINIEN, die Plattenoberkante aus der PLATTE bzw. aus der auf der
  // Wandoberkante sitzenden Spannmutter. Nichts davon wird nachgerechnet.
  const E97 = SPANN_EINHEIT.blatt, rnd97 = v => Math.round(v * 1000) / 1000;
  const dcPunkte = t => [...(/<g class="dcs">([\s\S]*?)<\/g>/.exec(t) || ["", ""])[1]
    .matchAll(/<polyline points="([^"]+)"[^>]*stroke-width="([-\d.]+)"/g)]
    .map(m => ({ p: m[1].split(" ").map(q => q.split(",").map(Number)), sw: +m[2] }));
  // Senkrechte Stangenlinien (x1 === x2) — die Achsen, an denen gezeichnet wurde.
  const stangenX = t => [...(/<g class="stg">([\s\S]*?)<\/g>/.exec(t) || ["", ""])[1]
    .matchAll(/<line x1="([-\d.]+)" y1="[-\d.]+" x2="([-\d.]+)"/g)]
    .filter(m => m[1] === m[2]).map(m => +m[1]);
  const rects97 = (t, fill) => [...t.matchAll(new RegExp(`<rect x="([-\\d.]+)" y="([-\\d.]+)" `
    + `width="([-\\d.]+)" height="([-\\d.]+)" fill="${fill}"/>`, "g"))]
    .map(m => ({ x: +m[1], y: +m[2], b: +m[3], h: +m[4] }));
  const achseVon = z => z.p[1][0] + SPANN_MM.dc_versatz * E97;

  ok("[#97] der senkrechte Zug steht LINKS neben der Gewindestangenachse", (() => {
    const zz = dcPunkte(svg), ax = stangenX(svg);
    return zz.length > 0 && zz.every(z => z.p[1][0] === z.p[2][0]
      && ax.some(x => Math.abs(x - achseVon(z)) < 2e-3 && z.p[1][0] < x)); })());
  ok("[#97] der untere Schenkel kreuzt die Achse nach rechts", (() => {
    const zz = dcPunkte(svg);
    return zz.length > 0 && zz.every(z => z.p[2][0] < achseVon(z)
      && z.p[3][0] > achseVon(z)); })());
  // W traegt oben ein KOPFBLECH und damit GAR KEINE Spannplatte: dort gilt derselbe benannte
  // feste Symbolrueckfall wie bei fehlender Dicke — kein Sonderfall, kein erfundenes Mass.
  // Bezugskante ist die Spannmutter, die auf der lokalen Wandoberkante sitzt.
  ok("[#97] mit Kopfblech steht das Symbol an der benannten festen Symbollage", (() => {
    const zz = dcPunkte(svg);
    const mu = rects97(svg, Z.FARBE.mutter)
      .filter(r => Math.abs(r.h - rnd97(SPANN_MM.mutter_h * E97)) < 2e-3);
    return W.prestress.top_connection === "blech" && zz.length > 0 && zz.every(z => {
      const ax = achseVon(z);
      const treffer = mu.filter(r => Math.abs((r.x + r.b / 2) - ax) < 2e-3)
        .sort((a, b) => a.y - b.y)[0];
      const oben = treffer.y + treffer.h;   // Unterkante der Mutter = lokale Wandoberkante
      return Math.abs((z.p[2][1] + z.sw / 2) - (oben - SPANN_MM.platte_h * E97)) < 3e-3; }); })());
  // Mit realer Spannplatte ist der Bezug die PLATTENOBERKANTE: der Schenkel liegt vollstaendig
  // darueber und bleibt im Hoehenband der aufsitzenden Spannmutter.
  const svg97 = Z.zeichnungSvg(WSP8, {}).svg;
  ok("[#97] mit Spannplatte liegt der Schenkel vollstaendig ueber deren Oberkante", (() => {
    const zz = dcPunkte(svg97), pl = rects97(svg97, Z.FARBE.platte);
    return zz.length > 0 && pl.length > 0 && zz.every(z => {
      const ax = achseVon(z);
      const p = pl.filter(r => Math.abs((r.x + r.b / 2) - ax) < 2e-3)
        .sort((a, b) => a.y - b.y)[0];
      return !!p && (z.p[2][1] + z.sw / 2) <= p.y + 2e-3; }); })());
  ok("[#97] und er bleibt unterhalb der Spannmutteroberkante", (() => {
    const zz = dcPunkte(svg97), pl = rects97(svg97, Z.FARBE.platte);
    return zz.length > 0 && zz.every(z => {
      const ax = achseVon(z);
      const p = pl.filter(r => Math.abs((r.x + r.b / 2) - ax) < 2e-3)
        .sort((a, b) => a.y - b.y)[0];
      return !!p && (z.p[2][1] - z.sw / 2)
        >= p.y - SPANN_MM.mutter_h * E97 - 2e-3; }); })());
  // REIHENFOLGE (#97): Platte und Spannmutter zuerst, dann das Symbol, dann die Stange.
  ok("[#97] Reihenfolge im Blatt: Platte/Mutter -> Symbol -> Gewindestange",
    svg97.lastIndexOf(`fill="${Z.FARBE.platte}"`) < svg97.indexOf('<g class="dcs">')
    && svg97.indexOf('<g class="dcs">') < svg97.indexOf('<g class="stg">')
    && svg97.indexOf('<g class="dcs">') < svg97.indexOf('<g class="kop">'));
  // [D-6]: eine Zeichenableitung — Vorschau, Druck-HTML und die eigenstaendige SVG-Datei
  // (auch die des zentralen Exports) tragen dieselbe Zeichenkette.
  ok("[#97]/[D-6] Vorschau, Druck-HTML und SVG-Datei tragen dieselbe Symbolgruppe", (() => {
    const g = /<g class="dcs">[\s\S]*?<\/g>/.exec(svg)[0];
    return Z.zeichnungDokument(W, eingaben, { format: "a3" }).includes(g)
      && Z.zeichnungSvgDatei(W, eingaben, { format: "a3" }).includes(g)
      && zeichnungHtml(W, eingaben).includes(
        /<g class="dcs">[\s\S]*?<\/g>/.exec(Z.zeichnungSvg(W,
          Z.optionenAusEingaben(eingaben)).svg)[0])
      && zeichnungSvgText(W, eingaben).includes(
        /<g class="dcs">[\s\S]*?<\/g>/.exec(Z.zeichnungSvg(W,
          Z.optionenAusEingaben(eingaben)).svg)[0]); })());
}

// --- #112: die Gewindestangen liegen im Vordergrund, jeder Stoss traegt eine Haarlinie ----
// Gemeldet war: Bleche, Einlegebleche und Symbole legten sich ueber die Stangenlinie, und die
// Stueckelung war am Blatt nicht ablesbar, wo zwei Stuecke DERSELBEN Art aneinanderstossen.
// Beides ist reine AUSGABEREIHENFOLGE plus eine zusaetzliche Marke — Stueckgeometrie und
// Stossposition kommen unveraendert aus `stangenStuecke()`.
{
  const grp = /<g class="stg">([\s\S]*?)<\/g>/.exec(svg);
  ok("[#112] die Stangenlinien stehen in einer eigenen Gruppe", !!grp);
  // Die Gruppe kommt NACH allem, was die Stange bisher verdecken konnte: Steine, Kontur,
  // Boden-/Kopfblech, Deckenanschluss-Symbole und Einlegebleche. Seit der Rueckmeldung vom
  // 2026-09-09 gehoert dazu auch der Kopplungsvordergrund (#106) — er stand bis dahin
  // ausdruecklich DAHINTER, s. die naechste Zusicherung. Danach folgen nur noch Bemassung
  // und Brandschutzgruppe (#79).
  ok("[#112] sie steht nach Steinen, Blechen, Deckenanschluss und Einlegeblechen", (() => {
    // Ohne die Brandschutzgruppe gesucht: deren Kennfarbe fuer F0 ist zufaellig dieselbe wie
    // die des Blechs, und sie steht bauartbedingt ZULETZT (#79) — sie ist kein Bauteil.
    const bis = svg.slice(0, svg.indexOf('<g class="brand"'));
    const stg = bis.indexOf('<g class="stg">');
    return stg > bis.lastIndexOf(`fill="${Z.FARBE.stahl}"`)        // Boden- und Kopfblech
      && stg > bis.lastIndexOf(`fill="${Z.FARBE.i3}"`)             // Steine
      // Die Wandkontur ist mit #123 entfallen und kann hier deshalb kein Anker mehr sein;
      // dass sie fehlt, prueft der eigene #123-Block oben.
      && stg > bis.indexOf('<g class="dcs">')                      // Deckenanschluss-Symbole
      && stg > bis.indexOf('<g class="zsp">'); })());              // Einlegebleche
  // UMGEDREHT MIT DER RUECKMELDUNG VOM 2026-09-09: bis dahin verlangte diese Stelle
  // ausdruecklich, dass die Stangengruppe VOR den Kopplungsmuttern steht — die Mutter lag
  // damit obenauf. Sie ist aber ein OPAKES Bauteil ueber genau dem Stoss, den die weisse
  // Haarlinie markiert, und verschluckte damit Stangenende und Haarlinie: also genau die
  // beiden Angaben, wegen derer hingesehen wird. Jetzt gilt die umgekehrte Forderung. Die
  // Aussage gegen Bemassung und Brandschutzgruppe bleibt unveraendert.
  ok("[#112] die Kopplungsmuttern stehen DAVOR — Stange und Haarlinie liegen obenauf",
    svg.indexOf('<g class="kop">') < svg.indexOf('<g class="stg">')
    && svg.indexOf('<g class="stg">') < svg.indexOf('<g class="brand"'));
  // Die Mutter bleibt trotzdem als Bauteil erkennbar: sie ist deutlich breiter als die
  // Stangenlinie und schaut beidseits hervor — die Stange laeuft durch sie hindurch, sie
  // verschwindet nicht unter ihr.
  ok("[#112] die Kopplungsmutter ist breiter als die Stange, die davor liegt", (() => {
    const g = /<g class="kop">([\s\S]*?)<\/g>/.exec(svg);
    const br = [...g[1].matchAll(/width="([-\d.]+)"/g)].map(m => +m[1]);
    const sw = [...grp[1].matchAll(/stroke-width="([-\d.]+)"/g)].map(m => +m[1]);
    return br.length > 0 && sw.length > 0 && Math.min(...br) > Math.max(...sw); })());
  // Kein Stangenstrich liegt mehr ausserhalb der Gruppe — sonst waere die Aussage nur
  // teilweise wahr, und genau ein vergessener Strich bliebe verdeckt.
  ok("[#112] ALLE Stangenstriche liegen in der Gruppe, keiner davor oder danach", (() => {
    const ohne = svg.replace(/<g class="stg">[\s\S]*?<\/g>/, "");
    return !new RegExp(`stroke="${Z.FARBE.stange}"`).test(ohne)
      && !new RegExp(`stroke="${Z.FARBE.stange_sonder}"`).test(ohne)
      && !new RegExp(`stroke="${Z.FARBE.stange_rest}"`).test(ohne); })());
  // Die weisse Haarlinie: genau eine je Stoss, gezaehlt gegen die REALEN Stuecke.
  const HAAR = /<line x1="([-\d.]+)" y1="([-\d.]+)" x2="([-\d.]+)" y2="([-\d.]+)" stroke="#fff" stroke-width="([-\d.]+)"\/>/g;
  // Seit #91 ist auch die Blechstossmarke weiss. Sie ist SENKRECHT, die Haarlinie am
  // Stangenstoss WAAGERECHT — unterschieden wird deshalb an der Geometrie, nicht an der
  // Farbe; eine Klasse am Blatt-SVG waere eine Aenderung an der Zeichnung fuer den Test.
  const haare = svg => [...svg.matchAll(HAAR)]
    .filter(m => +m[2] === +m[4])
    .map(m => ({ x1: +m[1], y: +m[2], x2: +m[3], sw: +m[5] }));
  let stoesseSoll = 0;
  for (const col of W.tension_columns)
    for (const sg of col.segments) stoesseSoll += Math.max(0, stangenStuecke(W, sg).length - 1);
  ok("[#112] je Stangenstoss genau eine weisse Haarlinie",
    stoesseSoll > 0 && haare(svg).length === stoesseSoll);
  ok("[#112] sie liegen alle in der Stangengruppe, also vor der Stange",
    grp && haare(grp[1]).length === stoesseSoll);
  // Sie sitzt quer zur Stange auf `z1_mm` des UNTEREN Stuecks — geprueft an der gezeichneten
  // Geometrie gegen die Stossposition aus `stangenStuecke()`, nicht gegen eine Nachrechnung.
  ok("[#112] sie steht waagerecht auf der Stossposition z1_mm des unteren Stuecks", (() => {
    const sc = 1 / zA3.masstab, pad = Z.PAD_MM;   // Zeichnungsrand unveraendert (#112)
    const hPx = W.height_mm * sc;
    const soll = [];
    for (const col of W.tension_columns)
      for (const sg of col.segments) {
        const st = stangenStuecke(W, sg);
        for (let i = 0; i < st.length - 1; i++)
          soll.push({ x: pad + col.x_mm * sc, y: pad + (hPx - st[i].z1_mm * sc) });
      }
    const ist = haare(svg);
    return soll.length === ist.length && soll.every(q => ist.some(h =>
      Math.abs((h.x1 + h.x2) / 2 - q.x) < 1e-3 && Math.abs(h.y - q.y) < 1e-3
      && h.x2 > h.x1)); })());
  // Breite (AGW-Termin 2026-09-28): GENAU die gezeichnete Strichbreite der Gewindestange —
  // buendig, kein Ueberstand ueber die Stange. Gemessen gegen die Stangenlinien desselben
  // Blattes, nicht gegen eine nachgerechnete Zahl. Die Gegenprobe MIT Schluesselweite steht im
  // Blattbreiten-Block weiter unten.
  ok("[#112] die Haarlinie ist genau so breit wie die gezeichnete Stange", (() => {
    const grpS = /<g class="stg">([\s\S]*?)<\/g>/.exec(svg);
    const sw = grpS ? [...grpS[1].matchAll(/<line [^>]*stroke="(?!#fff)[^"]*" stroke-width="([-\d.]+)"\/>/g)]
      .map(m => +m[1]) : [];
    const ist = haare(svg);
    return ist.length > 0 && sw.length > 0 && new Set(sw).size === 1
      && ist.every(h => Math.abs((h.x2 - h.x1) - sw[0]) < 1e-3); })());
  ok("[#112] sie ist eine Haarlinie — duenner als jede Stangenlinie", (() => {
    const ist = haare(svg);
    return ist.length > 0 && ist.every(h => h.sw < 0.22 * 2.6); })());
  // Ein Strang aus EINEM Stueck hat keinen Stoss — dann darf auch keine Haarlinie entstehen.
  ok("[#112] ein einstueckiger Strang bekommt keine Haarlinie", (() => {
    const W1 = buildWall("IW-H1", 1000, 800, [], null, { rod_lengths_mm: [3000] });
    const s1 = Z.zeichnungSvg(W1, {}).svg;
    const stuecke = W1.tension_columns.flatMap(c => c.segments)
      .reduce((a, sg) => a + stangenStuecke(W1, sg).length, 0);
    const stoesse = W1.tension_columns.flatMap(c => c.segments)
      .reduce((a, sg) => a + Math.max(0, stangenStuecke(W1, sg).length - 1), 0);
    return stuecke > 0 && stoesse === 0 && haare(s1).length === 0; })());
  // Die FARBEN der Stuecke sind unveraendert (#112) — die STRICHSTAERKE ist es seit #121
  // ausdruecklich nicht mehr: sie ist der reale Durchmesser mal dem Blattmasstab, fuer jede
  // Stueckart dieselbe (s. den eigenen #121-Block unten). Geprueft wird hier deshalb Farbe je
  // Stueckart gegen die kanonische Quelle, verbunden mit genau dieser einen Staerke.
  ok("[#121] jedes Stueck traegt seine Kennfarbe mit der masstabsgetreuen Staerke", (() => {
    const soll = Math.round(Math.max(SPANN_MM.rod_d_min * SPANN_EINHEIT.blatt,
      SPANN_MM.rod_d_mm / zA3.masstab) * 1000) / 1000;
    let n = 0;
    for (const col of W.tension_columns)
      for (const sg of col.segments)
        for (const st of stangenStuecke(W, sg)) {
          const re = new RegExp(`stroke="${STUECK_FARBE[st.art]}" stroke-width="${soll}"`);
          if (!re.test(svg)) return false;
          n++;
        }
    return n > 0; })());

  // MUSS-NICHT der Rueckmeldung vom 2026-09-09: ausser der Reihenfolge aendert sich NICHTS.
  // Belegt wird das nicht an einem eingefrorenen Abzug (der verschoebe sich mit jeder anderen
  // Blattaenderung mit), sondern gegen die KANONISCHE Quelle: Anzahl und Koordinaten jedes
  // Stangenstrichs, jeder Haarlinie und jeder Kopplungsmutter werden aus `stangenStuecke()`
  // und den realen Segmenten nachgebaut und muessen exakt getroffen sein. Eine verschobene,
  // verlorene oder doppelt gezeichnete Marke faellt damit auf, eine reine Umsortierung nicht.
  const SOLL = (() => {
    const sc = 1 / zA3.masstab, pad = Z.PAD_MM, hPx = W.height_mm * sc;
    const X = x => pad + x * sc, Y = z => pad + (hPx - z * sc);
    const stangen = [], haare = [], kop = [];
    for (const col of W.tension_columns)
      for (const sg of col.segments) {
        const st = stangenStuecke(W, sg);
        for (let i = 0; i < st.length; i++) {
          stangen.push({ x: X(col.x_mm), y0: Y(st[i].z0_mm), y1: Y(st[i].z1_mm) });
          if (i < st.length - 1) {
            haare.push({ x: X(col.x_mm), y: Y(st[i].z1_mm) });
            kop.push({ x: X(col.x_mm), y: Y(st[i].z1_mm) });   // Mutter am Stoss
          }
        }
        // Fussmutter: nur wo der untere Anker das Bodenblech ist ([A-19]).
        const au = sg.anker_unten || (sg.z0_mm === 0 ? "bodenblech" : "spannplatte");
        if (au === "bodenblech") kop.push({ x: X(col.x_mm), y: Y(sg.z0_mm) });
      }
    return { stangen, haare, kop };
  })();
  const nah = (a, b) => Math.abs(a - b) < 1e-3;

  ok("[#112] Anzahl und Koordinaten der Stangenstriche sind unveraendert", (() => {
    const ist = [...grp[1].matchAll(
      /<line x1="([-\d.]+)" y1="([-\d.]+)" x2="([-\d.]+)" y2="([-\d.]+)" stroke="(?!#fff)/g)]
      .map(m => ({ x: +m[1], y0: +m[2], y1: +m[4] }));
    return ist.length === SOLL.stangen.length && SOLL.stangen.length > 0
      && SOLL.stangen.every(q => ist.some(i =>
        nah(i.x, q.x) && nah(i.y0, q.y0) && nah(i.y1, q.y1))); })());

  ok("[#112] Anzahl und Koordinaten der Haarlinien sind unveraendert", (() => {
    const ist = haare(svg);
    return ist.length === SOLL.haare.length && SOLL.haare.length > 0
      && SOLL.haare.every(q => ist.some(h =>
        nah((h.x1 + h.x2) / 2, q.x) && nah(h.y, q.y))); })());

  // Die Kopplungsmuttern sind gefuellte Rechtecke; der Bezugspunkt ist ihre MITTE, das
  // Rechteck steht also eine halbe Hoehe hoeher. Die Fussmutter sitzt AUF dem Blech, ihre
  // Unterkante liegt damit auf der Ankerhoehe — beide Faelle werden zugelassen, weil hier
  // die MENGE geprueft wird und nicht die Einbaulage (die haengt an #97 und ist unberuehrt).
  ok("[#112] Anzahl und Koordinaten der Kopplungsmuttern sind unveraendert", (() => {
    const g = /<g class="kop">([\s\S]*?)<\/g>/.exec(svg);
    const ist = [...g[1].matchAll(
      /x="([-\d.]+)" y="([-\d.]+)" width="([-\d.]+)" height="([-\d.]+)"/g)]
      .map(m => ({ x: +m[1] + +m[3] / 2, y: +m[2], h: +m[4] }));
    return ist.length === SOLL.kop.length && SOLL.kop.length > 0
      && SOLL.kop.every(q => ist.some(i => nah(i.x, q.x)
        && (nah(i.y + i.h / 2, q.y) || nah(i.y + i.h, q.y)))); })());
}

{
  ok("[#110] Modul 7 fuehrt keine eigene Symbolgeometrie und keine eigenen Hex-Werte", (() => {
    const q = readFileSync(new URL("../../docs/shared/sembla-zeichnung.js", import.meta.url), "utf8");
    return /import \{[\s\S]*?mutterSvg[\s\S]*?\} from "\.\/sembla-montage\.js"/.test(q)
      && !/"#14559c"/.test(q) && !/"#0b3a73"/.test(q)
      && !/<circle cx=[^]]*FARBE\.mutter/.test(q); })());
}

// [D-4] gemeinsamer Farbschluessel: Modul 1, 5 und 7 einfaerben denselben Zuschnitt gleich.
ok("Stangenfarben kommen aus STUECK_FARBE (sembla-montage.js), kein eigener Farbsatz",
  Z.FARBE.stange === STUECK_FARBE.standard && Z.FARBE.stange_sonder === STUECK_FARBE.sonder
  && Z.FARBE.stange_rest === STUECK_FARBE.rest);
ok("die Zeichnung leitet Stueckart und Stueckgeometrie nicht selbst ab (beide kommen geteilt)", (() => {
  const q = readFileSync(new URL("../../docs/shared/sembla-zeichnung.js", import.meta.url), "utf8");
  return /import \{[^}]*stangenStuecke[^}]*\} from "\.\/sembla-montage\.js"/.test(q)
    && !/function _stueckArt/.test(q)
    // keine eigene Kumulation der Stuecklaengen im Zeichenbaustein ([P-6])
    && !/\+=\s*st\.len_mm|\+\s*st\.len_mm/.test(q);
})());

// Reststueck am oberen Wandabschluss ([Z-6]) ist in der Zeichnung eigens erkennbar.
// Standardlaengen 100/50 cm, Reststueck 30 cm, Ueberstand 1 cm -> 100+100+31(Sonder)+30(Rest).
const WR6 = buildWall("IW-04", 3000, 2600, [], null,
  { rod_lengths_mm: [1000, 500], rod_rest_mm: 300, rod_overhang_mm: 10 });
const svgR6 = Z.zeichnungSvg(WR6, {}).svg;
const zaehl = (t, f) => (t.match(new RegExp(`stroke="${f}"`, "g")) || []).length;
const sollArt = a => WR6.tension_columns.flatMap(c => c.segments)
  .reduce((n, sg) => n + (sg.stuecke || []).filter(p => p.art === a).length, 0);
ok("Testwand enthaelt alle drei Stueckarten (Voraussetzung des Tests)",
  ["standard", "sonder", "rest"].every(a => sollArt(a) > 0));
ok("Reststueck, Sonderzuschnitt und Standardlaenge sind getrennt eingefaerbt",
  ["standard", "sonder", "rest"].every(a => zaehl(svgR6, STUECK_FARBE[a]) === sollArt(a)));
ok("Legende erklaert auch das Reststueck am oberen Abschluss (mit seiner Laenge)",
  Z.legendeHtml(WR6).includes(STUECK_LABEL.rest + " (300 mm)")
  && Z.blattHtml(WR6, eingaben, {}).html.includes(STUECK_LABEL.rest + " (300 mm)"));
// [D-4] seit 2026-10-07: die Stangen stehen nur in der Legende, wenn sie gezeichnet wurden.
ok("[D-4] ohne Wandelement steht keine Stange in der Legende (keine leeren Felder)",
  !Z.legendeHtml().includes(STUECK_LABEL.rest) && !/Gewindestange \d/.test(Z.legendeHtml()));
ok("ohne Reststueck steht die Reststueck-Farbe nicht im Blatt-SVG (nichts erfinden)",
  !Z.zeichnungSvg(W, {}).svg.includes(STUECK_FARBE.rest));

// --- [D-4] Stangenfarben je Standardlaenge (2026-10-07) ----------------------
// Jede Standardlaenge bekommt die Farbe ihres Rangs in den Standardlaengen DES KATALOGS;
// Modul 7 bekommt die Liste als Laufzeitangabe (`stangen_laengen_mm`), die Legende nennt
// jede gezeichnete Laenge. Keine Laenge ist im Code verdrahtet.
{
  const { STANGEN_PALETTE, stangenFarbe } = await import("../../docs/shared/sembla-montage.js");
  const { stangenKatalogLaengen } = await import("../../docs/shared/sembla-katalog.js");
  const KAT5 = JSON.parse(readFileSync(new URL("../../docs/vorlagen/SEMBLA_Standardkatalog-v5.json", import.meta.url), "utf8"));
  const KL = stangenKatalogLaengen(KAT5);
  const PSV = { rod_lengths_mm: [1050, 820], rod_rest_mm: 100, rod_overhang_mm: 10 };
  const WN = buildWall("IW-N", 3000, 1200, [], null, PSV);       // nur 820 + Sonder + Rest ([Z-9]-Rueckfall)
  const WH = buildWall("IW-H", 3000, 2200, [], null, PSV);       // 1050 + 820 + Sonder + Rest
  const stroke = f => new RegExp(`stroke="${f}" stroke-width="[\\d.]+"`);
  const svgN = Z.zeichnungSvg(WN, { stangen_laengen_mm: KL }).svg;
  ok("[D-4] Modul 7: das 820er Stueck ist gruen (Katalograng 2), kein Blau-Strich",
    stroke(STANGEN_PALETTE[1]).test(svgN) && !stroke(STANGEN_PALETTE[0]).test(svgN));
  const svgH = Z.zeichnungSvg(WH, { stangen_laengen_mm: KL }).svg;
  ok("[D-4] Modul 7: hohe Wand zeigt 1050 blau und 820 gruen",
    stroke(STANGEN_PALETTE[0]).test(svgH) && stroke(STANGEN_PALETTE[1]).test(svgH));
  const legN = Z.legendeHtml(WN, { stangen_laengen_mm: KL });
  ok("[D-4] Modul-7-Legende nennt nur die gezeichnete Laenge mit ihrer Farbe",
    legN.includes(`background:${STANGEN_PALETTE[1]}"></i>Gewindestange 820 mm`)
    && !/Gewindestange 1050 mm/.test(legN)
    && legN.includes(`${STUECK_LABEL.sonder} / abgelängt`)
    && legN.includes(`background:${STUECK_FARBE.rest}"></i>${STUECK_LABEL.rest} (100 mm)`));
  ok("[D-4] Blatt reicht die Laufzeitangabe an Zeichnung und Legende durch",
    (() => { const b = Z.blattHtml(WN, eingaben, { stangen_laengen_mm: KL }).html;
      return b.includes(`background:${STANGEN_PALETTE[1]}"></i>Gewindestange 820 mm`)
        && stroke(STANGEN_PALETTE[1]).test(b); })());
  ok("[D-4] die Laufzeitangabe ist keine gespeicherte Darstellungsoption",
    !("stangen_laengen_mm" in Z.normOptionen({})) && !("stangen_laengen_mm" in Z.optionenAusEingaben(eingaben)));
  // Neue, laengere Standardlaenge im Katalog: Farben wachsen ohne Codeaenderung mit.
  const KAT6 = JSON.parse(JSON.stringify(KAT5));
  KAT6.produkte.push({ ...KAT6.produkte.find(p => p.id === "gewindestange-m10-1050"),
    id: "gewindestange-m10-1200", laenge_mm: 1200 });
  const legN6 = Z.legendeHtml(WN, { stangen_laengen_mm: stangenKatalogLaengen(KAT6) });
  ok("[D-4] neue Katalogfassung: 820 mm bekommt Rang 3 — dieselbe Farbe in allen Waenden",
    legN6.includes(`background:${stangenFarbe(2)}"></i>Gewindestange 820 mm`)
    && Z.legendeHtml(WH, { stangen_laengen_mm: stangenKatalogLaengen(KAT6) })
      .includes(`background:${stangenFarbe(2)}"></i>Gewindestange 820 mm`));
  // Zentraler Export: der zugeordnete Katalog bestimmt die Farben auch in SVG und HTML-Blatt.
  ok("[D-4] zentraler Export (SVG + Blatt) faerbt nach dem Katalog",
    zeichnungSvgText(WN, eingaben, KAT6).includes(`stroke="${stangenFarbe(2)}"`)
    && zeichnungHtml(WN, eingaben, KAT6).includes(`stroke="${stangenFarbe(2)}"`)
    && zeichnungHtml(WN, eingaben).includes(`stroke="${STANGEN_PALETTE[1]}"`));
}

// --- 4) [D-3] Bemassung: reine Millimeterwerte ohne Suffix (#64) -----------
// Geprueft wird an den gezeichneten MASSTEXTKNOTEN, nicht an einem globalen
// mm-Zaehler: `width="…mm"` am SVG-Wurzelelement, Materialangaben in Tabellen
// und Meldungstexte duerfen ihre Einheit selbstverstaendlich behalten.
/** Alle Textknoten eines SVG mit ihrer Farbe. */
const textKnoten = (s) => [...s.matchAll(/<text\b[^>]*fill="([^"]+)"[^>]*>([^<]*)<\/text>/g)]
  .map(m => ({ farbe: m[1], text: m[2] }));
/**
 * Textknoten, die eine Massbeschriftung sind (Mass-, Oeffnungs-, Staffelfarbe).
 * Die Art-Beschriftung IN der Oeffnung („Tür"/„Fenster"/„Durchbruch") traegt
 * dieselbe Farbe, ist aber kein Mass und wird deshalb ausgenommen — die
 * Reihennummern haben mit `FARBE.reihe` ohnehin eine eigene Farbe.
 */
const ART_TEXTE = ["Tür", "Fenster", "Durchbruch"];
const massTexte = (s) => textKnoten(s)
  .filter(t => [Z.FARBE.mass, Z.FARBE.oeffnung, Z.FARBE.staffel].includes(t.farbe))
  .map(t => t.text)
  .filter(t => !ART_TEXTE.includes(t));

const mt = massTexte(svg);
// W = 3000 x 2600, Tuer 750 breit / 2000 hoch, Staffelstufe 750 lang / 2000 hoch.
ok("Gesamtlaenge und -hoehe stehen als reine mm-Zahl (3000 / 2600)",
  mt.includes("3000") && mt.includes("2600"));
ok("Oeffnungsbreite und -hoehe stehen als reine mm-Zahl (750 / 2000)",
  mt.includes("750") && mt.includes("2000"));
ok("Staffelungsmass steht in der Staffelungsfarbe und als reine mm-Zahl",
  textKnoten(svg).filter(t => t.farbe === Z.FARBE.staffel).map(t => t.text)
    .some(t => t === "750") && svg.includes(Z.FARBE.staffel));
ok("KEIN Masstext traegt ein Einheitensuffix (mm/cm/m)",
  mt.length > 0 && mt.every(t => !/\s(?:mm|cm|m)$/.test(t)));
ok("keine Meter-/Zentimeter-Schattenumrechnung in den Masstexten",
  mt.every(t => !/^\d+,\d{2,3}$/.test(t)) && !mt.includes("3,000") && !mt.includes("2,60"));

const bruestung = Z.zeichnungSvg(WF, {}).svg;
const mtF = massTexte(bruestung);
// WF = 4000 x 2600, Fenster 750 breit, 1200 hoch, Bruestung 800.
ok("Bruestungshoehe wird bemasst (Fenster mit l0 > 0) — reine mm-Zahl",
  mtF.includes("800") && mtF.includes("1200") && mtF.includes("750"));
ok("auch beim Fenster traegt kein Masstext ein Suffix",
  mtF.length > 0 && mtF.every(t => !/\s(?:mm|cm|m)$/.test(t)));
ok("Bemassung abschaltbar", massTexte(Z.zeichnungSvg(W, { masse: false }).svg).length === 0);

// [#64] Titel und Wandangabe fuehren direkt auf length_mm/height_mm zurueck.
const titel = Z.zeichnungTitel(W, 25);
ok("Zeichnungstitel nennt die Wandmasse in mm ohne Umrechnung",
  titel.includes(W.length_mm + " × " + W.height_mm) && !/\bm ·/.test(titel));

// --- 5) Blatt: Tabellen, Legende, Hinweise, Schriftfeld --------------------
const blatt = Z.blattHtml(W, eingaben, { format: "a3" });
ok("Blatt nennt Masstab und Wand in der Kopfzeile",
  blatt.html.includes("M 1:" + blatt.masstab) && blatt.html.includes("IW-01"));
const bomLabels = semblaBomItems(W).filter(it => it.menge > 0).map(it => it.label);
ok("Stueckliste im Blatt kommt aus sembla-bom.js (kein eigenes Mengenmodell)",
  bomLabels.length > 0 && bomLabels.every(l => blatt.html.includes(l)));
ok("Vorspann-Kennzahlen im Blatt",
  blatt.html.includes("Spannachsen") && blatt.html.includes("Gewindestange") && blatt.html.includes("Sonderlängen"));
ok("Spannachsen-Zahl stimmt mit dem Wandelement",
  Z.vorspannZeilen(W).find(r => r.label === "Spannachsen").wert === String(W.tension_columns.length));
// [#104] Die Startachse ist ersatzlos zurueckgebaut: [V-5] ist durch [V-3]/[V-11] abgeloest,
// das Feld ist wirkungslos und wird im Blatt nicht mehr genannt. Die uebrigen Kennzahlen
// bleiben in Reihenfolge und Wortlaut unveraendert stehen.
ok("[#104] Vorspann-Kennzahlen fuehren keine Startachse mehr",
  !Z.vorspannZeilen(W).some(r => r.label === "Startachse")
  && !/Startachse/.test(blatt.html));
ok("[#104] die uebrigen Vorspann-Kennzahlen stehen unveraendert in dieser Reihenfolge",
  JSON.stringify(Z.vorspannZeilen(W).map(r => r.label))
  === JSON.stringify(["Spannachsen", "max. Achsabstand", "Vorspannkraft N", "Gewindestange",
    "Stangenstücke", "Sonderlängen", "Spannstück", "oberer Anschluss"]));
ok("Strangzeilen je Spannachse", Z.strangZeilen(W).length === W.tension_columns.length);

// --- [P-19] Einbauteil-IDs: Liste und Zeichnung benennen dieselben KONKRETEN Stuecke -------
// Geprueft wird kein erklaertes Schema, sondern die Gleichheit der ausgegebenen IDs. Quelle ist
// beidseitig `einbauteile()`; das Blatt fuehrt sie in seiner Strangtabelle ([D-6]).
{
  const teile = einbauteile(W);
  const idsBlatt = Z.einbauteilZeilen(W).flatMap(r => r.wert.split(" ").map(s => s.replace(/^[^A-Z]+/, "")));
  ok("[P-19] Blatt-ID-Tabelle enthaelt jede konkrete Einbauteil-ID",
    teile.length > 0 && teile.every(t => idsBlatt.includes(t.id)));
  ok("[P-19] Blatt-ID-Tabelle enthaelt KEINE ID, die es nicht gibt",
    idsBlatt.length === teile.length && new Set(idsBlatt).size === teile.length);
  ok("[P-19] jede ID steht im gerenderten Blatt-HTML", teile.every(t => blatt.html.includes(t.id)));
  ok("[P-19] Zeichnung und Stueckliste nutzen dieselben IDs (kein zweites Schema)", (() => {
    const ausListe = semblaBomItems(W).filter(it => it.ids && it.ids.length).flatMap(it => it.ids);
    return ausListe.sort().join() === teile.map(t => t.id).sort().join(); })());
  ok("[P-19] jede ID traegt ihr Art-Symbol unmittelbar voran (schwarz-weiss lesbar)",
    Z.strangZeilen(W).every(r => r.teile.every(s => /^[■◆▲]GS-k\d+\.\d+\.\d+$/.test(s))));
  // Entscheid 2026-09-14: das Reststueck ist ein Standardteil und steht nicht mehr eigens
  // in der Legende; sein Symbol ist das Standardteil-Symbol.
  ok("[P-19] Blatt erklaert Symbole UND ID-Schema in der Legende",
    /■ Standardteil/.test(blatt.html) && /◆ Sonderteil/.test(blatt.html)
    && !/Spannstück ·/.test(blatt.html) && !/▲/.test(blatt.html)
    && /Einbauteil-ID GS-k&lt;Spannachse&gt;/.test(blatt.html));
  ok("[P-19] Mengentabelle des Blattes kennzeichnet die Stueckart mit Symbol",
    // T10: nur die Stangenzeilen selbst (Baugruppen + Spannstueck) — die Bestandteile nennen die
    // Gewindestange nur im Zusatz „vormontiert an …“.
    Z.bomZeilen(W).filter(r => /^([■◆▲] )?(Gewindestange|Spannstück)/.test(r.label)).every(r => /^[■◆▲] /.test(r.label))
    && Z.bomZeilen(W).filter(r => /^([■◆▲] )?(Gewindestange|Spannstück)/.test(r.label)).length > 0
    && Z.bomZeilen(W).filter(r => /Stein i/.test(r.label)).every(r => !/^[■◆▲] /.test(r.label)));
  ok("[P-19] ID-Ableitung ist deterministisch (zweimal bitgleich)",
    JSON.stringify(Z.einbauteilZeilen(W)) === JSON.stringify(Z.einbauteilZeilen(W)));
  // Der zentrale Export nutzt dieselbe Blattableitung ([D-6]) — also auch dieselben IDs.
  ok("[P-19] Export-Blatt fuehrt dieselben IDs wie die Vorschau",
    teile.every(t => zeichnungHtml(W, eingaben).includes(t.id)));
}
ok("Legende erklaert den Darstellungsschluessel",
  /Gewindestange \d+ mm/.test(blatt.html) && /Sonderlänge/.test(blatt.html)
  && /Spannblech unten \/ oben/.test(blatt.html));

// [D-4]/[Z-6] Das Reststueck am oberen Wandabschluss ist ein EIGENES Bauteil und muss auf dem
// Blatt als solches erkennbar sein: eigene Farbe, eigener Legendeneintrag, eigene Kennzahl.
// Es darf weder wie eine Standardlaenge aussehen noch unter den Sonderlaengen mitlaufen.
{
  const WR = buildWall("IW-Rest", 2000, 2600, [], null, { rod_lengths_mm: [1000], rod_rest_mm: 100 });
  const stuecke = WR.tension_columns.flatMap(c => c.segments).flatMap(g => g.stuecke || []);
  ok("[Z-6] Referenzwand traegt Reststuecke im Wandelement (Slicing steht im JSON)",
    stuecke.some(s => s.art === "rest"));
  const svg = Z.zeichnungSvg(WR, {}).svg;
  ok("[D-4] Reststueck wird in eigener Farbe gezeichnet",
    svg.includes(Z.FARBE.stange_rest) && Z.FARBE.stange_rest !== Z.FARBE.stange
    && Z.FARBE.stange_rest !== Z.FARBE.stange_sonder);
  ok("[D-4] Legende benennt das Reststueck (T10: Spannstück)", /Spannstück \(100 mm\)/.test(Z.legendeHtml(WR)));
  const zr = Z.vorspannZeilen(WR).find(r => r.label === "Spannstück");
  ok("[Z-6] Reststueck als eigene Kennzahl mit Laenge und Anzahl",
    !!zr && /10,0 cm/.test(zr.wert) && zr.wert.includes(stuecke.filter(s => s.art === "rest").length + "×"));
  ok("[Z-6] Reststueck laeuft NICHT unter den Sonderlaengen mit", (() => {
    const so = Z.vorspannZeilen(WR).find(r => r.label === "Sonderlängen").wert;
    return !/10,0 cm/.test(so) && !/^10 cm/.test(so);
  })());
  ok("[Z-6] ohne Reststueck wird keine Laenge erfunden (keine ersatzweise Standardlaenge)", (() => {
    const WO = buildWall("IW-ohne", 2000, 2600, [], null, { rod_lengths_mm: [1000] });
    const wert = Z.vorspannZeilen(WO).find(r => r.label === "Spannstück").wert;
    return !/cm/.test(wert) && !Z.zeichnungSvg(WO, {}).svg.includes(Z.FARBE.stange_rest);
  })());
}

// [Z-6]/[D-4] Das Reststueck wird mit seiner REALEN Materiallaenge gezeichnet — der Ueberstand
// ueber die Wandoberkante ist eingebautes Material und darf nicht abgeschnitten werden. Vorher
// kappte die Zeichnung das letzte Stueck auf das Segmentende: das Reststueck war um genau den
// Ueberstand zu kurz und bei rod_rest_mm <= rod_overhang_mm gar nicht mehr sichtbar.
console.log("\n[Z-6] Reststueck: Geometrie inkl. Ueberstand");
{
  // Laengen der im SVG mit `farbe` gezeichneten senkrechten Linien (in Papier-mm).
  const linien = (svg, farbe) => [...svg.matchAll(
    /<line x1="([-\d.]+)" y1="([-\d.]+)" x2="([-\d.]+)" y2="([-\d.]+)" stroke="([^"]+)"/g)]
    .filter(m => m[5] === farbe).map(m => Math.abs(+m[2] - +m[4]));

  const WR = buildWall("IW-Rest", 2000, 2600, [], null,
    { rod_lengths_mm: [1000], rod_rest_mm: 100, rod_overhang_mm: 10 });
  const zr = Z.zeichnungSvg(WR, {});
  const sc = 1 / zr.masstab;
  const restL = linien(zr.svg, Z.FARBE.stange_rest);
  const segR = WR.tension_columns[0].segments[0];
  const restStueck = segR.stuecke[segR.stuecke.length - 1];
  ok("Testwand: Reststueck 100 mm mit 10 mm Ueberstand (Voraussetzung)",
    restStueck.art === "rest" && restStueck.len_mm === 100 && segR.ueberstand_mm === 10);
  ok("[Z-6] gezeichnete Reststuecklaenge == Materiallaenge (Ueberstand nicht gekappt)",
    restL.length === WR.tension_columns.length
    && restL.every(l => Math.abs(l - restStueck.len_mm * sc) < 0.01));
  ok("[Z-6] das Reststueck ragt ueber die Wandoberkante hinaus (Ueberstand sichtbar)", (() => {
    // y der Wandoberkante = PAD_MM; das obere Ende des Reststuecks liegt darueber (kleineres y)
    const oben = [...zr.svg.matchAll(
      /<line x1="([-\d.]+)" y1="([-\d.]+)" x2="([-\d.]+)" y2="([-\d.]+)" stroke="([^"]+)"/g)]
      .filter(m => m[5] === Z.FARBE.stange_rest).map(m => Math.min(+m[2], +m[4]));
    return oben.length > 0 && oben.every(y => y < Z.PAD_MM - 1e-9
      && Math.abs(y - (Z.PAD_MM - segR.ueberstand_mm * sc)) < 0.01);
  })());
  ok("[Z-6] Kopplungshoehen bleiben das Segmentende (stangenEnden unveraendert)",
    stangenEnden(WR, segR)[segR.stuecke.length - 1] === segR.z1_mm);

  // Der Fall, der das Stueck ganz verschwinden liess: Reststueck == Ueberstand.
  const WK = buildWall("IW-kurz", 2000, 2600, [], null,
    { rod_lengths_mm: [1000], rod_rest_mm: 10, rod_overhang_mm: 10 });
  const zk = Z.zeichnungSvg(WK, {});
  const kurzL = linien(zk.svg, Z.FARBE.stange_rest);
  ok("[Z-6] Reststueck bleibt sichtbar, wenn es so lang ist wie der Ueberstand",
    kurzL.length === WK.tension_columns.length
    && kurzL.every(l => Math.abs(l - 10 * (1 / zk.masstab)) < 0.01));
  ok("[Z-6] auch dieses kurze Stueck steht als eigene Position in der Blatt-Stueckliste",
    Z.bomZeilen(WK).some(r => /Spannstück/.test(r.label)));
}

// [Z-5]/[Z-6] Zuschnittkonflikte: das Blatt darf einen unvollstaendigen Zuschnitt nicht als
// vollstaendig ausgeben. Bisher stand der Befund NUR in Modul 1; Blatt und Export schwiegen.
console.log("\n[Z-5]/[Z-6] Zuschnittkonflikte stehen auf dem Blatt");
{
  const WO = buildWall("IW-ohne", 2000, 2600, [], null, { rod_lengths_mm: [1000] });
  const zk = Z.konfliktZeilen(WO);
  ok("konfliktZeilen liest validation.zuschnitt_konflikte (kein_reststueck)",
    zk.length === 1 && zk[0].grund === "kein_reststueck"
    && zk[0].anzahl === WO.validation.zuschnitt_konflikte.length
    && zk[0].straenge.length === WO.tension_columns.length);
  const blattO = Z.blattHtml(WO, eingaben, {}).html;
  ok("Blatt benennt den Konflikt im Mangelblock", blattO.includes(Z.MANGEL_TITEL)
    && blattO.includes("zmangel") && blattO.includes(Z.KONFLIKT_TEXT.kein_reststueck));
  ok("Blatt sagt, dass es damit unvollstaendig ist", /unvollständig/.test(blattO));
  ok("Kennzahl „Spannstück\" verschweigt den Mangel nicht als „–\"",
    Z.vorspannZeilen(WO).find(r => r.label === "Spannstück").wert !== "–");
  ok("derselbe Mangel steht im zentralen Export ([D-6])",
    zeichnungHtml(WO, eingaben, {}).includes(Z.KONFLIKT_TEXT.kein_reststueck));

  // Ohne Konflikt gibt es keinen leeren Kasten (wie bei der Legende in [D-4]).
  const WG = buildWall("IW-gut", 2000, 2600, [], null,
    { rod_lengths_mm: [1000], rod_rest_mm: 100, rod_overhang_mm: 10 });
  ok("ohne Konflikt kein Mangelblock", Z.konfliktZeilen(WG).length === 0
    && Z.maengelHtml(WG) === "" && !Z.blattHtml(WG, eingaben, {}).html.includes(Z.MANGEL_TITEL));

  // [A-26] Kurzwand-Pruefhinweis (Fassung 2026-11-10) gehoert in Modul 1, NICHT aufs Blatt:
  // weder Mangelblock noch Blatt-HTML noch SVG-Datei tragen ihn.
  const WK = buildWall("IW-kurz", 250, 2600, [], null, { max_span_grid: 3 });
  const kurzText = WK.validation.deckenanschluss_kurzwand[0].text;
  ok("[A-26] Kurzwand-Hinweis steht nicht auf dem Zeichnungsblatt",
    !Z.blattHtml(WK, eingaben, {}).html.includes(kurzText)
    && !Z.zeichnungSvgDatei(WK, eingaben, {}).includes("Kurze Wand")
    && !zeichnungHtml(WK, eingaben, {}).includes("Kurze Wand"));

  // Unbestimmter Zuschnitt: nichts zeichnen und nichts erfinden.
  const WL2 = buildWall("IW-lang", 2000, 2600, [], null,
    { rod_lengths_mm: [1000], rod_rest_mm: 5000, rod_overhang_mm: 10 });
  const segL = WL2.tension_columns[0].segments[0];
  ok("Testwand: Zerlegung unbestimmt (reststueck_zu_lang, leeres `stuecke`)",
    segL.zuschnitt_konflikt === "reststueck_zu_lang" && segL.stuecke.length === 0);
  const svgL = Z.zeichnungSvg(WL2, {}).svg;
  ok("[Z-6] unbestimmtes Segment wird NICHT gezeichnet (keine Ersatzstange)",
    !svgL.includes(Z.FARBE.stange_rest) && !svgL.includes(`stroke="${Z.FARBE.stange}"`)
    && !svgL.includes(`stroke="${Z.FARBE.stange_sonder}"`));
  ok("Blatt benennt reststueck_zu_lang",
    Z.blattHtml(WL2, eingaben, {}).html.includes(Z.KONFLIKT_TEXT.reststueck_zu_lang));
  ok("[P-6] Blatt-Stueckliste erfindet dafuer keine Gewindestangen-Position",
    !Z.bomZeilen(WL2).some(r => /Gewindestange/.test(r.label)));
}

// [D-5] (#61) Das Blatt fuehrt KEINE Regellisten — weder eingehaltene noch offene Zielregeln,
// und keinen erklaerenden Fusstext dazu. [D-5] bleibt als Aussagewahrheitsregel scharf: wo keine
// Regel genannt ist, kann auch nichts vermischt werden. Geprueft wird die Abwesenheit an den
// wortwoertlichen Texten der frueheren Bloecke, damit ein Rueckfall auffaellt.
ok("keine Liste eingehaltener Vorspannregeln mehr im Blatt",
  !/eingehaltene Vorspannregeln/.test(blatt.html)
  && !/mindestens einer Spannachse gehalten/.test(blatt.html)
  && !/mittig im i3-Stein/.test(blatt.html));
ok("keine Liste ungepruefter Zielregeln mehr im Blatt",
  !/nicht automatisch geprüft/.test(blatt.html)
  && !/Planungshinweis/.test(blatt.html) && !/Zielregel/.test(blatt.html)
  && !/750 mm/.test(blatt.html)
  && !/von mindestens zwei Spannachsen gehalten/.test(blatt.html));
ok("kein erklaerender Regel-Fusstext mehr im Blatt",
  !/Zielvorgaben für die Planung/.test(blatt.html)
  && !/planerisch zu prüfen/.test(blatt.html)
  && !/eingehalten/.test(blatt.html) && !/erfüllt/i.test(blatt.html));
ok("der Baustein exportiert die Regellisten gar nicht mehr",
  !("PLANUNGSHINWEISE" in Z) && !("GEPRUEFTE_REGELN" in Z) && !("GEPRUEFT_TITEL" in Z)
  && !("HINWEIS_TITEL" in Z) && !("HINWEIS_FUSS" in Z)
  && !("hinweiseHtml" in Z) && !("gepruefteHtml" in Z));
ok("die Regeln selbst sind unberuehrt: [V-2] ist am Wandelement weiter erfuellt",
  W.validation.ungehaltene_steine.length === 0);
// Der zentrale Export ist dieselbe Ableitung ([D-6]) und damit ebenso reduziert.
ok("auch das Export-Blatt traegt keine Regeltexte", (() => {
  const h = zeichnungHtml(W, eingaben);
  return !/nicht automatisch geprüft/.test(h) && !/eingehaltene Vorspannregeln/.test(h)
    && !/Zielvorgaben für die Planung/.test(h); })());

// [D-8]/(#61) Schriftfeld: genau die zwingenden Angaben, kein Platzhalter, kein Nachweis.
const feldNamen = [...blatt.html.matchAll(/<div class="ztb-row"><div class="k">([^<]*)<\/div>/g)]
  .map(m => m[1]);
ok("Schriftfeld fuehrt GENAU die festgelegten Felder in dieser Reihenfolge",
  feldNamen.join("|") === "Projekt|Wand|Blatt|Planinhalt|Plan Nr.|Index|Maßstab|Einheit|Gez.");
ok("Schriftfeld nutzt die Projekt-Kopfdaten aus Modul 0",
  blatt.html.includes("Rettungswache") && blatt.html.includes("A-12")
  && blatt.html.includes("TB"));
ok("Verwaltungsangaben stehen nicht mehr auf dem Blatt (am Projekt gepflegt, [L-11])",
  !/Bauherrenschaft/.test(blatt.html) && !/Planverfasser/.test(blatt.html)
  && !/>Phase</.test(blatt.html) && !blatt.html.includes("Landkreis"));
// Fehlende optionale Angabe: keine Zeile, kein "–" und kein "###" — ein Platzhalter liest sich
// wie eine gepflegte Angabe. Geprueft an einer Wand ohne jede Kopfdatenpflege.
{
  const leer = Z.blattHtml(W, {}, {}).html;
  const namenLeer = [...leer.matchAll(/<div class="ztb-row"><div class="k">([^<]*)<\/div>/g)].map(m => m[1]);
  ok("ohne Kopfdaten entfallen die optionalen Zeilen ganz",
    namenLeer.join("|") === "Projekt|Wand|Blatt|Planinhalt|Maßstab|Einheit"
    && !/Plan Nr\./.test(leer) && !/>Index</.test(leer) && !/>Gez\.</.test(leer));
  ok("kein Platzhaltertext im Schriftfeld",
    !/<div class="v">–<\/div>/.test(leer) && !leer.includes("###")
    && !/<div class="v">–<\/div>/.test(blatt.html) && !blatt.html.includes("###"));
}
ok("Schriftfeld nennt den Masstab", blatt.html.includes("1 : " + blatt.masstab));
// [D-3]/#64: die Einheit steht GENAU EINMAL im Schriftfeld — und nur dort.
const einheitFelder = [...blatt.html.matchAll(
  /<div class="ztb-row"><div class="k">Einheit<\/div><div class="v">([^<]*)<\/div><\/div>/g)];
ok("Schriftfeld hat genau ein Feld „Einheit“ mit dem Wert mm",
  einheitFelder.length === 1 && einheitFelder[0][1] === "mm");
ok("Wandangabe im Schriftfeld steht in mm (keine Meter-Schattenumrechnung)",
  blatt.html.includes("IW-01 · " + W.length_mm + " × " + W.height_mm));
// (#61) Das Blatt fuehrt gar kein Statik-Feld mehr: dass die Zeichnung nichts nachweist, folgt
// daraus, dass sie kein Nachweisfeld hat — ein Erklaersatz dazu war Blattballast. [D-8] bleibt
// unveraendert scharf: kein Ergebnis und kein Zugriff auf ein Nachweismodell.
ok("kein Statik-/Erklaerfeld mehr im Schriftfeld",
  !/>Statik</.test(blatt.html) && !/separat prüfen/.test(blatt.html)
  && !/nicht Bestandteil dieser Zeichnung/.test(blatt.html)
  && !("NACHWEIS_TEXT" in Z));
ok("kein Nachweis-Ergebnis im Blatt (kein bestanden/erfüllt/η)",
  !/bestanden/i.test(blatt.html) && !/η/.test(blatt.html));
ok("Zeichnung nutzt kein Statik-/Engine-Modell",
  !/sembla-statik|sembla-engine|nachweise\(/.test(readFileSync(new URL("../../docs/shared/sembla-zeichnung.js", import.meta.url), "utf8")));

// Wasserzeichen nur auf Wunsch
ok("Wasserzeichen standardmaessig aus", !/Vorabzug/.test(blatt.html));
ok("Wasserzeichen zuschaltbar", /Vorabzug/.test(Z.blattHtml(W, eingaben, { wasserzeichen: true }).html));

// --- 6) Dokument + SVG-Datei ----------------------------------------------
const dok = Z.zeichnungDokument(W, eingaben, { format: "a4" });   // altes Format: toleriert
ok("Dokument ist selbsttragendes HTML", /^<!DOCTYPE html>/.test(dok) && /<\/html>$/.test(dok.trim()));
ok("Dokument bringt das Blatt-CSS mit", dok.includes(".ztitleblock"));
ok("Dokument setzt @page auf das Blatt der Wand (A4 gibt es nicht mehr)", /@page\{size:A3 landscape/.test(dok) && !/A4/.test(dok));
{
  const wl = buildWall("lang", 9000, 2600, []), bl = Z.blattHtml(wl, eingaben, {});
  ok("[D-2] lange Wand: @page traegt das verlaengerte Papiermass in mm",
    Z.zeichnungDokument(wl, eingaben, {}).includes(`@page{size:${bl.papier_mm.w}mm 297mm;margin:10mm}`)
    && Z.druckCss(bl.blatt).startsWith(`@page{size:${bl.papier_mm.w}mm 297mm;margin:10mm}`));
}
ok("A3 setzt @page auf A3 landscape", /@page\{size:A3 landscape/.test(Z.zeichnungDokument(W, eingaben, { format: "a3" })));
// Keine Fremd-Lib und kein CDN im Betrieb: weder Nutzung noch Ladeadresse (Erwaehnung in
// einem erklaerenden Kommentar ist erlaubt, ein Aufruf/eine URL nicht).
const zSrc = readFileSync(new URL("../../docs/shared/sembla-zeichnung.js", import.meta.url), "utf8");
// Erlaubt ist allein der SVG-Namensraum (xmlns), sonst keine externe Adresse.
const fremdUrls = (zSrc.match(/https?:\/\/[^" ]*/g) || []).filter(u => u !== "http://www.w3.org/2000/svg");
ok("kein jsPDF/html2canvas-Aufruf und keine CDN-Adresse im Zeichnungsbaustein",
  fremdUrls.length === 0 && !/jsPDF\s*\(|new\s+jsPDF|html2canvas\s*\(|import\s+.*jspdf/i.test(zSrc));
ok("Modul 7 laedt keine externe Bibliothek",
  !/<script[^>]+src=/.test(readFileSync(new URL("../../docs/zeichnung.html", import.meta.url), "utf8")));

const datei = Z.zeichnungSvgDatei(W, eingaben, { format: "a3" });
ok("SVG-Datei ist eigenstaendig (XML-Prolog + xmlns)",
  /^<\?xml/.test(datei) && datei.includes('xmlns="http://www.w3.org/2000/svg"'));
ok("SVG-Datei traegt mm-Masse", /width="[\d.]+mm"/.test(datei) && /height="[\d.]+mm"/.test(datei));
ok("SVG-Datei nennt Wand, Masse und Masstab", datei.includes("IW-01") && datei.includes("M 1:"));
// (#61) Auch die eigenstaendige SVG-Ausgabe ist reduziert: Projekt, Plan-Nr., Index — kein
// erklaerender Statik-Satz. Der zentrale Export ist damit durchgaengig gleich knapp.
ok("SVG-Datei traegt keinen Statik-Erklaersatz",
  !/separat prüfen/.test(datei) && !/nicht Bestandteil dieser Zeichnung/.test(datei)
  && !/Statik/.test(datei));
ok("SVG-Datei nennt Projekt, Plan-Nr. und Index", datei.includes("Rettungswache")
  && datei.includes("Plan A-12") && datei.includes("Index 2"));
ok("SVG-Datei enthaelt die Zeichnung selbst", (datei.match(/<rect/g) || []).length >= steine);

// --- 6c) #79 Brandschutzklassifikation: Kurztext + Legende, schwarz-weiss lesbar ---
// Reine PLANUNGSKENNZEICHNUNG: gelesen aus dem Wandelement, normalisiert ueber die
// kanonische Stelle (storage.js). Geprueft wird (a) dass sie auf dem Blatt steht,
// (b) dass sie ohne Farbe lesbar ist, (c) dass Vorschau, Druck-HTML und SVG-Datei
// DIESELBE Zeichenkette tragen ([D-6]) und (d) dass sonst nichts anders wird.
console.log("\n[#79] Brandschutzklassifikation auf dem Zeichnungsblatt");
{
  // Dieselbe Wand dreimal — nur das Feld unterscheidet sich. Nur so ist der
  // Bitvergleich „ausser der Kennzeichnung unveraendert" ueberhaupt aussagekraeftig.
  const W79 = buildWall("IW-79", 3000, 2600, [new Opening(6, 12, 0, 10, "tuer")]);
  const W79ohne = JSON.parse(JSON.stringify(W79));                       // kein Feld -> F0
  const W79f30 = JSON.parse(JSON.stringify(W79)); W79f30.brandklasse = "F30";
  const W79f0 = JSON.parse(JSON.stringify(W79)); W79f0.brandklasse = "F0";
  const W79krumm = JSON.parse(JSON.stringify(W79)); W79krumm.brandklasse = "F90";

  /** Die Kennzeichnungsgruppe des SVG als Zeichenkette (leer, wenn es keine gibt). */
  const gruppe = s => (s.match(/<g class="brand"[\s\S]*?<\/g>/) || [])[0] || "";
  const svg30 = Z.zeichnungSvg(W79f30, { format: "a3" }).svg;
  const svgOhne = Z.zeichnungSvg(W79ohne, { format: "a3" }).svg;
  const g30 = gruppe(svg30), gOhne = gruppe(svgOhne);

  ok("[#79] F30-Wand traegt den Kurztext F30 im Blatt-SVG",
    g30.includes("Brandschutz F30") && /data-brandklasse="F30"/.test(g30));
  ok("[#79] Wand OHNE das Feld wird als F0 ausgewiesen (Standard, nichts geraten)",
    gOhne.includes("Brandschutz F0") && /data-brandklasse="F0"/.test(gOhne)
    && !("brandklasse" in W79ohne));
  ok("[#79] unbekannter Wert gilt als F0 und wird nie als F30 dargestellt",
    gruppe(Z.zeichnungSvg(W79krumm, {}).svg).includes("Brandschutz F0")
    && !gruppe(Z.zeichnungSvg(W79krumm, {}).svg).includes("F30"));
  ok("[#79] ausdruecklich gesetztes F0 zeichnet wie ein fehlendes Feld",
    gruppe(Z.zeichnungSvg(W79f0, {}).svg) === gruppe(Z.zeichnungSvg(W79ohne, {}).svg));

  // Der Kurztext steht im ohnehin vorhandenen Zeichnungsrand UEBER der Wandoberkante
  // (y < PAD_MM) und liegt damit nachweislich nicht auf der Wandflaeche.
  const y30 = +(g30.match(/ y="([\d.]+)"/) || [])[1];
  ok("[#79] der Kurztext liegt im Zeichnungsrand, nicht auf der Wand",
    y30 > 0 && y30 < Z.PAD_MM);
  // Zuletzt gezeichnet: nichts kann ihn ueberdecken.
  ok("[#79] die Kennzeichnung ist die letzte Gruppe des SVG",
    svg30.endsWith(g30 + "</svg>") || svg30.endsWith(g30 + "</g></svg>"));

  // Legende: BEIDE Klassen, jede mit ihrer Bedeutung in Worten.
  const leg = Z.legendeHtml();
  ok("[#79] Legende benennt beide Klassifikationen mit ihrer Bedeutung in Worten",
    leg.includes(Z.BRANDKLASSE.F0.name) && leg.includes(Z.BRANDKLASSE.F30.name)
    && /<b[^>]*>F0<\/b>/.test(leg) && /<b[^>]*>F30<\/b>/.test(leg));
  const blatt30 = Z.blattHtml(W79f30, eingaben, { format: "a3" }).html;
  ok("[#79] die Legendeneintraege stehen im gerenderten Blatt",
    blatt30.includes(Z.BRANDKLASSE.F0.name) && blatt30.includes(Z.BRANDKLASSE.F30.name));

  // Schwarz-weiss: nach Entfernen ALLER Farbangaben bleibt die Angabe lesbar und
  // F0/F30 unterscheidbar. Farbe ist damit nachweislich nur additiv.
  const ohneFarbe = s => s.replace(/(?:fill|stroke)="#[0-9a-fA-F]{3,8}"/g, "")
    .replace(/style="color:#[0-9a-fA-F]{3,8}"/g, "");
  ok("[#79] die Angabe haengt nicht an einer Farbe (Schwarz-Weiss-Ausdruck)",
    ohneFarbe(g30).includes("Brandschutz F30")
    && !ohneFarbe(g30).includes("Brandschutz F0")
    && ohneFarbe(gOhne).includes("Brandschutz F0")
    && ohneFarbe(Z.legendeHtml()).includes(Z.BRANDKLASSE.F30.name)
    && ohneFarbe(Z.legendeHtml()).includes(Z.BRANDKLASSE.F0.name));

  // [D-6] EIN Pfad: Vorschau, Druck-HTML, eigenstaendige SVG-Datei und die Dateien des
  // zentralen Exports tragen BYTEWEISE dieselbe Kennzeichnungsgruppe.
  ok("[#79] Druck-Dokument und SVG-Datei tragen dieselbe Angabe wie die Vorschau",
    g30.length > 0
    && Z.zeichnungDokument(W79f30, eingaben, { format: "a3" }).includes(g30)
    && Z.zeichnungSvgDatei(W79f30, eingaben, { format: "a3" }).includes(g30));
  ok("[#79] der zentrale Export nutzt dieselbe Ableitung (HTML + SVG)",
    zeichnungHtml(W79f30, eingaben).includes(g30)
    && zeichnungSvgText(W79f30, eingaben).includes(g30));
  {
    const p79 = { format: "SEMBLA-Projekt", version: 2, name: "IW-79", wandelement: W79f30, eingaben };
    const d79 = baueDateien(p79, ["zeichnung"]);
    ok("[#79] beide Zeichnungsdateien des ZIP-Exports tragen die Angabe",
      d79.length === 2 && d79.every(f => f.data.includes(g30)));
  }

  // Nichts sonst aendert sich: Masstab, Blattmasse, Steine, Masstexte, Schriftfeld.
  const z30 = Z.zeichnungSvg(W79f30, { format: "a3" }), z0 = Z.zeichnungSvg(W79ohne, { format: "a3" });
  ok("[#79] Masstab und Blattmasse sind mit und ohne F30 identisch",
    z30.masstab === z0.masstab && z30.breite_mm === z0.breite_mm && z30.hoehe_mm === z0.hoehe_mm
    && z30.viewBox === z0.viewBox);
  ok("[#79] die Wandabwicklung ist ausser der Kennzeichnung bitgleich",
    svg30.replace(g30, "") === svgOhne.replace(gOhne, ""));
  ok("[#79] keine Schraffur/kein Muster ueber der Wandflaeche (nichts verdeckt)",
    !/<pattern/.test(svg30) && !/url\(#/.test(svg30)
    && (svg30.match(/<rect/g) || []).length === (svgOhne.match(/<rect/g) || []).length);
  ok("[#79] die Bemassung bleibt unveraendert",
    massTexte(svg30).join("|") === massTexte(svgOhne).join("|") && massTexte(svg30).length > 0);
  ok("[#79] der Schriftfeld-Feldsatz bleibt unveraendert", (() => {
    const felder = t => [...t.matchAll(/<div class="ztb-row"><div class="k">([^<]*)<\/div>/g)]
      .map(m => m[1]).join("|");
    return felder(blatt30) === felder(Z.blattHtml(W79ohne, eingaben, { format: "a3" }).html)
      && felder(blatt30) === "Projekt|Wand|Blatt|Planinhalt|Plan Nr.|Index|Maßstab|Einheit|Gez.";
  })());
  ok("[#79] die Klassifikation steht NICHT im Schriftfeld", (() => {
    const tb = (blatt30.match(/<div class="ztitleblock">[\s\S]*?$/) || [""])[0];
    return !/Brandschutz/.test(tb) && !/F30/.test(tb);
  })());

  // Keine Ableitung, kein Nachweisanspruch, keine Regelkunde auf dem Blatt.
  ok("[#79] aus der Klassifikation folgt nichts (Stueckliste/Kennzahlen unveraendert)",
    JSON.stringify(Z.bomZeilen(W79f30)) === JSON.stringify(Z.bomZeilen(W79ohne))
    && JSON.stringify(Z.vorspannZeilen(W79f30)) === JSON.stringify(Z.vorspannZeilen(W79ohne))
    && JSON.stringify(Z.konfliktZeilen(W79f30)) === JSON.stringify(Z.konfliktZeilen(W79ohne)));
  ok("[#79] das F30-Blatt behauptet keine Pruefung und traegt keinen Regel-Fusstext",
    !/bestanden/i.test(blatt30) && !/erfüllt/i.test(blatt30) && !/eingehalten/.test(blatt30)
    && !/Zielregel/.test(blatt30) && !/Planungshinweis/.test(blatt30)
    && !/Freigabe/.test(blatt30) && !/>Statik</.test(blatt30));

  // Nur gelesen: das Wandelement wird durch keine Ausgabe veraendert.
  {
    const vorher = JSON.stringify(W79f30);
    Z.blattHtml(W79f30, eingaben, {});
    Z.zeichnungDokument(W79f30, eingaben, {});
    Z.zeichnungSvgDatei(W79f30, eingaben, {});
    zeichnungHtml(W79f30, eingaben); zeichnungSvgText(W79f30, eingaben);
    ok("[#79] die Zeichnung liest nur — das Wandelement bleibt unveraendert",
      JSON.stringify(W79f30) === vorher);
  }

  // Herkunft der Werte: genau EIN storage.js-Import, und der holt nur den reinen
  // Normalisierer. Kein Speicherzugriff, kein Schreibweg, keine zweite Werteliste.
  // Die Importliste steht bewusst als `{…}` im Muster: `[\s\S]*?` liefe sonst vom
  // ERSTEN import der Datei bis hierher und pruefte gar nicht die eigene Zeile.
  const storageImporte = [...zSrc.matchAll(/import\s+(\{[^}]*\})\s+from\s+"\.\/storage\.js"/g)];
  ok("[#79] aus dem Speicher kommt genau EIN Import — und der holt nur normBrandklasse",
    storageImporte.length === 1 && storageImporte[0][1].trim() === "{ normBrandklasse }"
    && (zSrc.match(/from\s+"\.\/storage\.js"/g) || []).length === 1);
  ok("[#79] der Zeichnungsbaustein hat keinen Speicher-/Schreibpfad",
    !/localStorage|setItem|getItem|mergeEingaben|setzeAktiv|speichere/.test(zSrc));
  ok("[#79] kein Produktionsimport aus sembla-lageplan.js und kein dynamischer Import",
    !/from\s+"\.\/sembla-lageplan\.js"/.test(zSrc) && !/import\s*\(/.test(zSrc));
  ok("[#79] die Zeichnung fuehrt keine eigene Werteliste F0/F30",
    !/BRANDKLASSEN|BRANDKLASSE_DEFAULT/.test(zSrc)
    && (zSrc.match(/normBrandklasse\(/g) || []).length === 1);
  // Wortlaut und Kennfarbe muessen zum Lageplan passen — geprueft, nicht verdrahtet.
  ok("[#79] Wortlaut und Kennfarbe stimmen mit dem Lageplan ueberein (kein Drift)",
    ["F0", "F30"].every(k => Z.BRANDKLASSE[k].kuerzel === LP.BRANDKLASSE[k].kuerzel
      && Z.BRANDKLASSE[k].name === LP.BRANDKLASSE[k].name
      && Z.BRANDKLASSE[k].farbe === LP.BRANDKLASSE[k].farbe));
  ok("[#79] die Klassifikation ist keine gespeicherte Darstellungsoption",
    !("brandklasse" in Z.standardOptionen())
    && Object.keys(Z.standardOptionen()).sort().join(",") === "format,masse,planinhalt,steintypen,wasserzeichen");
}

// --- 6b) #61 Blattgeometrie: Vorschau und Druck aus DENSELBEN BLATT-Daten ---
// Die Vorschau darf nicht das aeussere Papierverhaeltnis zeigen, waehrend gedruckt der
// Innenbereich ausgegeben wird — und die Blattgroesse darf nur EINMAL definiert sein.
// Referenz sind hier die echten DIN-Querformatmasse, nicht der Code selbst.
const DIN = { a3: { w: 420, h: 297 }, a2: { w: 594, h: 420 }, a1: { w: 841, h: 594 }, a0: { w: 1189, h: 841 } };
let papierEcht = true, druckOhneGeometrie = true, seitenverhaeltnis = true;
ok("Grundformate: A3 bis A0 quer, kein A4 mehr", Z.FORMATE.join(",") === "a3,a2,a1,a0" && !("a4" in Z.BLATT));
for (const f of Z.FORMATE) {
  const b = Z.BLATT[f], i = Z.blattInnen(f);
  if (b.papier_mm.w !== DIN[f].w || b.papier_mm.h !== DIN[f].h) papierEcht = false;
  // Innenflaeche = Papier abzueglich des Randes, den druckCss() als @page-margin setzt
  if (i.w !== DIN[f].w - 2 * b.rand_mm || i.h !== DIN[f].h - 2 * b.rand_mm) papierEcht = false;
  // Druck-CSS: @page passt zum Blatt und definiert KEINE zweite Blattgeometrie
  const d = Z.druckCss(b);
  const seite = f === "a3" ? "A3 landscape" : `${DIN[f].w}mm ${DIN[f].h}mm`;
  if (!d.startsWith(`@page{size:${seite};margin:${b.rand_mm}mm}`)) druckOhneGeometrie = false;
  const regel = (d.match(/\.zsheet\{([^}]*)\}/) || [])[1] || "";
  if (/width|height|aspect-ratio/.test(regel)) druckOhneGeometrie = false;
  // Seitenverhaeltnis Vorschau == Druck (beide sind die druckbare Innenflaeche)
  const cssV = i.w / i.h, druckV = (DIN[f].w - 2 * b.rand_mm) / (DIN[f].h - 2 * b.rand_mm);
  if (Math.abs(cssV - druckV) > 1e-12) seitenverhaeltnis = false;
}
ok("BLATT fuehrt das reale Papiermass; die Innenflaeche wird daraus gerechnet", papierEcht);
ok("blattInnen() nimmt auch das Blatt einer Wand (Papiermass abzueglich Rand)",
  (() => { const b = Z.blattFuer(buildWall("x", 9000, 2600, []));
    const i = Z.blattInnen(b); return i.w === b.papier_mm.w - 20 && i.h === 277 && i.w === b.innen_mm.w; })());
ok("druckCss() setzt nur @page — keine zweite Blattgeometrie", druckOhneGeometrie);
ok("druckCss() ohne Blatt faellt auf A3 zurueck", Z.druckCss().startsWith("@page{size:A3 landscape;margin:10mm}")
  && Z.druckCss("a4") === Z.druckCss());
ok("Vorschau und Druck haben dasselbe Seitenverhaeltnis", seitenverhaeltnis);
ok("kein aeusseres Papierverhaeltnis mehr in der Blatt-CSS-Basis", !/aspect-ratio/.test(Z.ZEICHNUNG_CSS));
// Die Blattgroesse ist je Wand verschieden ([D-2]) und steht deshalb genau EINMAL: am Blatt
// selbst (style in Papier-mm) — nicht im gemeinsamen CSS und nicht im Druck-CSS.
ok("die Blattgroesse ist genau einmal definiert (am Blatt selbst, nicht im CSS)",
  !/\.zsheet\.fmt-/.test(Z.ZEICHNUNG_CSS) && !/\.zsheet\{[^}]*(width|height):\d/.test(Z.ZEICHNUNG_CSS)
  && (blatt.html.match(/style="width:[\d.]+mm;height:[\d.]+mm;/g) || []).length === 1
  && !/\.zsheet\.fmt-/.test(Z.druckCss(blatt.blatt)));
// Der Rahmen der Vorschau darf die Boxgeometrie nicht veraendern (sonst waere das
// gedruckte Blatt um die Rahmenstaerke anders proportioniert als die Vorschau).
ok("Blattrahmen liegt ausserhalb der Boxgeometrie (outline, box-sizing)",
  /\.zsheet\{[^}]*box-sizing:border-box/.test(Z.ZEICHNUNG_CSS)
  && /\.zsheet\{[^}]*outline:1px/.test(Z.ZEICHNUNG_CSS)
  && !/\.zsheet\{[^}]*border:1px/.test(Z.ZEICHNUNG_CSS));
// Das Blatt selbst bleibt derselbe eine Inhaltsbaustein
ok("blattHtml() traegt weiterhin genau die Formatklasse des Blattes",
  Z.blattHtml(W, eingaben, { format: "a3" }).html.includes('class="zsheet fmt-a3"')
  && Z.blattHtml(W, eingaben, { format: "a4" }).html.includes('class="zsheet fmt-a3"')
  && Z.blattHtml(buildWall("h", 3000, 4200, []), eingaben, {}).html.includes('class="zsheet fmt-a2"')
  && Z.blattHtml(buildWall("l", 9000, 2600, []), eingaben, {}).html.includes('class="zsheet fmt-a3 lang"'));

// --- 7) [D-6] Eine Ableitung: Export == Modulbaustein ---------------------
ok("zeichnungHtml() des Exports ist genau zeichnungDokument() mit den Eingaben-Optionen",
  zeichnungHtml(W, eingaben) === Z.zeichnungDokument(W, eingaben, Z.optionenAusEingaben(eingaben)));
ok("zeichnungSvgText() des Exports ist genau zeichnungSvgDatei()",
  zeichnungSvgText(W, eingaben) === Z.zeichnungSvgDatei(W, eingaben, Z.optionenAusEingaben(eingaben)));
const eingA4 = JSON.parse(JSON.stringify(eingaben)); eingA4.zeichnung = { format: "a4" };
eingA4.zeichnung.wasserzeichen = true;
ok("gespeicherte Optionen wirken im zentralen Export; altes a4 wird toleriert (Blatt der Wand)",
  /Vorabzug/.test(zeichnungHtml(W, eingA4)) && /@page\{size:A3 landscape/.test(zeichnungHtml(W, eingA4)));
const exportSrc = readFileSync(new URL("../../docs/shared/sembla-export.js", import.meta.url), "utf8");
ok("sembla-export.js delegiert an sembla-zeichnung.js (keine eigene Zeichenlogik)",
  /from "\.\/sembla-zeichnung\.js"/.test(exportSrc) && !/<polyline|<rect x=/.test(exportSrc));

// --- 8) Verdrahtung in baueDateien ---------------------------------------
const projekt = { format: "SEMBLA-Projekt", version: 2, name: "Rettungswache IW-01", wandelement: W, eingaben };
const nurZ = baueDateien(projekt, ["zeichnung"]);
ok("baueDateien(['zeichnung']) liefert SVG + HTML", nurZ.length === 2
  && nurZ.some(f => f.name === "Zeichnung_Rettungswache_IW-01.svg")
  && nurZ.some(f => f.name === "Zeichnung_Rettungswache_IW-01.html"));
ok("Dateiinhalte sind der Generator-Output (kein Stub)",
  nurZ.find(f => f.name.endsWith(".svg")).data === zeichnungSvgText(W, eingaben)
  && nurZ.find(f => f.name.endsWith(".html")).data === zeichnungHtml(W, eingaben));
ok("ohne Auswahl keine Zeichnungsdatei",
  !baueDateien(projekt, ["projekt", "stueckliste"]).some(f => /^Zeichnung_/.test(f.name)));

// --- 9) Robustheit: Alt-Bundle ohne `stuecke`/`segments` ------------------
const alt = JSON.parse(JSON.stringify(W));
for (const col of alt.tension_columns) for (const sg of col.segments) delete sg.stuecke;
const altSvg = Z.zeichnungSvg(alt, {}).svg;
ok("Alt-Bundle ohne `stuecke` zeichnet weiterhin Stangen", altSvg.includes(Z.FARBE.stange));
const alt2 = JSON.parse(JSON.stringify(W));
for (const col of alt2.tension_columns) delete col.segments;
ok("Alt-Bundle ohne `segments` zeichnet weiterhin ein Blatt",
  Z.blattHtml(alt2, eingaben, {}).html.includes("ztitleblock"));

// --- 10) Modul 7 (Oberflaeche) liest nur, schreibt nur seinen Abschnitt --
const modul = readFileSync(new URL("../../docs/zeichnung.html", import.meta.url), "utf8");
ok("Modul 7 schreibt ausschliesslich eingaben.zeichnung",
  /mergeEingaben\('zeichnung'/.test(modul)
  && !/setzeWandelement|speichereWandelement|store\.setzeAktiv\(/.test(modul));
ok("Modul 7 hat keinen eigenen Datei-Download",
  !/downloadZip|download\s*=|createObjectURL|type="file"/.test(modul));
ok("Modul 7 verweist fuer Dateien auf den zentralen Export", /Export in „Start"/.test(modul));
ok("Modul 7 nutzt den gemeinsamen Baustein (kein eigenes SVG-Zeichnen)",
  /sembla-zeichnung\.js/.test(modul) && !/<polyline|COURSE\s*\*/.test(modul));
ok("Modul 7 haengt sich als Modul 7 in die Navbar", /mountNavbar\(7\)/.test(modul));
ok("Modul 7 zeigt ohne aktives Wandelement einen Verweis auf Modul 0 (kein Demo)",
  /Kein aktives Wandelement/.test(modul) && !/function demo\(/.test(modul));
// [#79] Die Klassifikation wird angezeigt, nie gesetzt: kein Auswahlfeld, kein
// Schreibweg, keine eigene Werteliste — normalisiert wird ueber die kanonische Stelle.
ok("[#79] Modul 7 hat KEIN Bedienelement fuer die Brandschutzklassifikation",
  !/<select[^>]*brandklasse/i.test(modul) && !/<input[^>]*brandklasse/i.test(modul)
  && !/value="F30"/.test(modul));
ok("[#79] Modul 7 zeigt die Klassifikation nur an und schreibt sie nicht",
  /ovBrand/.test(modul) && /store\.normBrandklasse\(/.test(modul)
  && !/\.brandklasse\s*=/.test(modul)
  && !/mergeEingaben\('(?!zeichnung)/.test(modul));
ok("[#79] Modul 7 fuehrt keine eigene F0/F30-Liste und zeichnet die Angabe nicht selbst",
  !/BRANDKLASSEN|'F30'\s*:/.test(modul) && !/<g class="brand"/.test(modul));
// #61: keine unabhaengigen Papiermasse und kein zweiter Renderer in der Oberflaeche —
// die Papiergroesse kommt ausschliesslich aus BLATT/blattInnen().
ok("Modul 7 hat keine eigenen Papiermasse und kein eigenes Seitenverhaeltnis",
  !/\b(420|297|277|281|210|194)\b/.test(modul) && !/aspect-ratio/.test(modul));
ok("Modul 7 bezieht die Blattgeometrie aus dem gemeinsamen Baustein",
  /blattInnen/.test(modul) && /S\.blattInnen/.test(modul));
ok("Modul 7 skaliert nur den Bildschirm (ein Faktor auf das ganze Blatt)",
  /transform:scale\(var\(--zskala/.test(modul) && /Math\.min\(1,/.test(modul)
  && /transform:none/.test(modul));

// --- Reale Bodenblechteile und ihre Stoesse im Blatt (#91, [A-10]/[A-11]/[A-12]) -------
// Modul 7 ZEIGT die Zerlegung des Rechenkerns, es leitet keine eigene ab: gezeichnet wird
// ueber `bodenblechSvg()` aus `sembla-montage.js` — dieselbe Ableitung wie in Modul 5.
// Geprueft wird am echten Pfad buildWall -> zeichnungSvg und zusaetzlich, dass Vorschau,
// Druck-HTML und die eigenstaendige SVG-Datei dieselbe Zeichenkette tragen ([D-6]).
{
  // Blechrechtecke an der y-Position des Wandfusses; #5b6673 = FARBE.stahl,
  // #e60000 = BLECH_SONDER.farbe ([A-10], rot seit 08.12.2026), #fff = BLECHSTOSS.farbe (#91).
  const rects = (svg) => {
    const alle = [...svg.matchAll(/<rect(?: class="bbsonder")? x="([-\d.]+)" y="([-\d.]+)" width="([-\d.]+)" height="([-\d.]+)"[^>]*fill="(#5b6673|#e60000)"/g)]
      .map(m => ({ x: +m[1], y: +m[2], w: +m[3], h: +m[4], sonder: m[5] === "#e60000" }));
    return alle.length ? alle.filter(r => r.y === alle[0].y) : [];
  };
  const stossX = (svg) => {
    const r = rects(svg);
    if (!r.length) return [];
    return stossLinien(svg).map(l => l.x);
  };
  // #91: beide Enden der Marke, damit die Blechhoehe pruefbar bleibt.
  const stossLinien = (svg) => {
    const r = rects(svg);
    if (!r.length) return [];
    return [...svg.matchAll(/<line x1="([-\d.]+)" y1="([-\d.]+)" x2="([-\d.]+)" y2="([-\d.]+)" stroke="#fff"/g)]
      .filter(m => +m[2] === r[0].y && +m[1] === +m[3])
      .map(m => ({ x: +m[1], y0: +m[2], y1: +m[4] }))
      .sort((a, b) => a.x - b.x);
  };
  ok("[D-4] Testfarben sind die kanonischen Werte (Blech, Sonderzuschnitt, Stossmarke)",
    Z.FARBE.stahl === "#5b6673" && BLECH_SONDER.farbe === "#e60000"
    && BLECHSTOSS.farbe === "#fff");

  // (a) Mehrteilig mit ungleichen Teilen: genau die kanonischen Stoesse, keine Modulfugen
  const WBM = buildWall("Blech-mehr", 4625, 2600, [], null,
    { blech_lengths_mm: [1250, 625, 375, 250], top_connection: "blech" });
  const tM = bodenblechTeile(WBM);
  ok("[A-10] Testwand hat mehrere Teile Spannblech unten ungleicher Laenge (Voraussetzung)",
    tM.length > 2 && new Set(tM.map(t => t.raster_mm)).size > 1);
  const svgM = Z.zeichnungSvg(WBM, { format: "a3" }).svg;
  const rM = rects(svgM), scM = rM.length ? rM[0].w / tM[0].raster_mm : 0;
  ok("Modul 7 zeichnet je Teil Spannblech unten genau ein Rechteck, in Reihenfolge",
    rM.length === tM.length
    && rM.every((r, i) => Math.abs(r.x - (rM[0].x + tM[i].x0_mm * scM)) < 5e-3));
  ok("[#91] Σ gezeichnete Teilbreiten == Wandlaenge (Rastermass, nicht Bauteilmass)",
    Math.abs(rM.reduce((a, r) => a + r.w, 0) - WBM.length_mm * scM) < 5e-3
    && rM.every((r, i) => Math.abs(r.w - tM[i].raster_mm * scM) < 5e-3)
    && rM.every((r, i) => Math.abs(r.w - (tM[i].raster_mm - 2) * scM) > 1e-9));
  ok("[A-11] Stosslinien liegen genau an den kumulierten Rastermassen",
    stossX(svgM).length === bodenblechStoesse(WBM).length
    && bodenblechStoesse(WBM).every((xm, i) => Math.abs(stossX(svgM)[i] - (rM[0].x + xm * scM)) < 5e-3));
  ok("[#91] keine fiktiven gleichmaessigen Modulfugen (Stoesse != Vielfache von modul_mm)",
    bodenblechStoesse(WBM).some(xm => xm % WBM.base_plate.modul_mm !== 0));
  // #91: die Marke ist WEISS und liegt vollstaendig im Blechstreifen — sie ragt nicht
  // unter das Blech heraus und traegt damit keine Fuge vor, die es nicht gibt.
  ok("[#91] jede Stossmarke ist weiss und reicht hoechstens von Blechober- bis -unterkante",
    (() => {
      const ls = stossLinien(svgM);
      if (!ls.length || ls.length !== bodenblechStoesse(WBM).length) return false;
      const oben = rM[0].y, unten = rM[0].y + rM[0].h;
      return ls.every(l => l.y0 === oben && l.y1 > l.y0 && l.y1 <= unten + 5e-3);
    })());

  // (b) Modul 5 und Modul 7 zeigen DIESELBE Teilfolge: gleiche Anzahl, gleiche
  // Sonderarten und gleiche RELATIVE Stosslagen (die Massstaebe sind verschieden).
  const rel = (r, st) => st.map(x => (x - r[0].x) / r.reduce((a, z) => a + z.w, 0));
  const abM5 = montageAbschnitte(WBM);
  const svg5 = abschnittSvg(WBM, abM5[abM5.length - 1], 900, 430);
  const r5 = rects(svg5);
  ok("[#91] Modul 5 und Modul 7 zeigen dieselbe Teilfolge und dieselben relativen Stoesse",
    r5.length === rM.length
    && r5.every((r, i) => r.sonder === rM[i].sonder)
    && rel(r5, stossX(svg5)).every((v, i) => Math.abs(v - rel(rM, stossX(svgM))[i]) < 1e-6));

  // (c) Erzwungener Sonderzuschnitt: eigene Position und Farbe — seit dem AGW-Termin vom
  // 2026-09-28 OHNE Schraffur, seit 08.12.2026 ([A-10]) ROT statt orange.
  const WBS = buildWall("Blech-sonder", 2000, 2600, [], null, { blech_lengths_mm: [1250] });
  const tS = bodenblechTeile(WBS);
  ok("[A-10] erzwungener Sonderzuschnitt am Wandende (Voraussetzung)",
    tS.length === 2 && tS[1].art === "sonder" && tS[1].x0_mm === 1250 && tS[1].raster_mm === 750);
  const svgS = Z.zeichnungSvg(WBS, { format: "a3" }).svg;
  const rS = rects(svgS);
  ok("Sonderzuschnitt steht an seiner Position und ist farblich gekennzeichnet",
    rS.length === 2 && !rS[0].sonder && rS[1].sonder
    && Math.abs(rS[1].x - (rS[0].x + rS[0].w)) < 5e-3);
  // Keine senkrechten Schraffurstriche mehr — weder im Sonderteil noch im Standardteil.
  const schraffur = (svg, r) =>
    [...svg.matchAll(/<line x1="([-\d.]+)" y1="([-\d.]+)" x2="([-\d.]+)" y2="([-\d.]+)" stroke="#3a4350"/g)]
      .map(m => ({ x1: +m[1], y0: +m[2], x2: +m[3], y1: +m[4] }))
      .filter(t => t.x1 === t.x2 && t.y1 > t.y0 && t.x1 > r.x && t.x1 < r.x + r.w);
  ok("[A-10] Sonderzuschnitt ist rot gefuellt und rot umrandet, ohne Schraffur",
    schraffur(svgS, rS[1]).length === 0 && schraffur(svgS, rS[0]).length === 0
    && /<rect class="bbsonder" [^>]*fill="#e60000" stroke="#e60000"/.test(svgS));
  ok("[D-4] die Legende benennt Blechstoss und Spannblech unten – Sonderzuschnitt in Worten",
    /Blechstoß \(Spannblech unten\)/.test(Z.legendeHtml(WBS))
    && Z.legendeHtml(WBS).includes(`${BLECH_SONDER.label}</span>`)
    && Z.legendeHtml(WBS).includes(BLECH_SONDER.farbe)
    && !Z.legendeHtml(WBS).includes("schraffiert"));

  // (d) EIN Zeichenpfad: Vorschau, Druck-HTML und eigenstaendige SVG-Datei sind gleich
  const blechGruppe = svgS.slice(svgS.indexOf(`fill="${BLECH_SONDER.farbe}"`) - 120,
                                svgS.indexOf(`fill="${BLECH_SONDER.farbe}"`) + 40);
  ok("[D-6] Vorschau, Druck-HTML und SVG-Datei tragen dieselbe Blech-Zeichenkette",
    blechGruppe.length > 40
    && Z.blattHtml(WBS, eingaben, { format: "a3" }).html.includes(blechGruppe)
    && Z.zeichnungDokument(WBS, eingaben, { format: "a3" }).includes(blechGruppe)
    && Z.zeichnungSvgDatei(WBS, eingaben, { format: "a3" }).includes(blechGruppe)
    && zeichnungHtml(WBS, eingaben, { format: "a3" }).includes(blechGruppe));

  // (d2) Bodenblech-AUSSPARUNGEN (#138, [A-28]/[A-29]): dieselbe kanonische Luecke im Blatt
  // wie in Modul 5 — massstaeblich und mit einem eigenen, vom Blechstoss verschiedenen Symbol.
  {
    const WBL = buildWall("Blech-luecke", 4000, 2600, [], null,
      { blech_lengths_mm: [1250, 625, 375, 250],
        base_plate_aussparungen_grid: [0, 16, 17] });
    const luecken = bodenblechAussparungen(WBL);
    ok("[A-28] Testwand fuehrt zwei kanonische Luecken (Voraussetzung)",
      luecken.length === 2 && luecken[0].laenge_mm === 125 && luecken[1].laenge_mm === 250);
    const svgL = Z.zeichnungSvg(WBL, { format: "a3" }).svg;
    const rL = rects(svgL), tL = bodenblechTeile(WBL);
    const scL = rL.length ? rL[0].w / tL[0].raster_mm : 0;
    const x0L = rL.length ? rL[0].x - tL[0].x0_mm * scL : 0;
    ok("[A-29] das Blatt zeichnet kein Blech ueber einer Aussparung",
      rL.length === tL.length
      && !rL.some(r => luecken.some(l => r.x < x0L + l.x1_mm * scL - 5e-3
        && r.x + r.w > x0L + l.x0_mm * scL + 5e-3)));
    const marken = [...svgL.matchAll(/<rect class="bbaus" x="([-\d.]+)" y="([-\d.]+)" width="([-\d.]+)" height="([-\d.]+)" fill="none" stroke="([^"]+)"/g)]
      .map(m => ({ x: +m[1], y: +m[2], w: +m[3], h: +m[4], farbe: m[5] }));
    ok("[#138] je kanonischer Luecke genau eine massstaebliche Marke im Blatt",
      marken.length === luecken.length
      && marken.every((r, i) => Math.abs(r.w - luecken[i].laenge_mm * scL) < 5e-3)
      && marken.every((r, i) => Math.abs(r.x - (x0L + luecken[i].x0_mm * scL)) < 5e-3)
      && marken.every(r => r.y === rL[0].y && Math.abs(r.h - rL[0].h) < 5e-3));
    const schraeg = [...svgL.matchAll(new RegExp('<line x1="([-\\d.]+)" y1="([-\\d.]+)" x2="([-\\d.]+)" y2="([-\\d.]+)" stroke="' + AUSSPARUNG.farbe + '"', "g"))]
      .filter(m => m[1] !== m[3] && m[2] !== m[4]);
    ok("[#138] Aussparung und Blechstoss sind WEDER farb- NOCH formgleich",
      AUSSPARUNG.farbe !== BLECHSTOSS.farbe
      && marken.every(r => r.farbe === AUSSPARUNG.farbe)
      && schraeg.length === 2 * luecken.length
      && stossX(svgL).length === bodenblechStoesse(WBL).length);
    ok("[A-21]/[#138] eine Aussparungskante wird NICHT als Blechstoss gezeichnet",
      bodenblechStoesse(WBL).every(x => !luecken.some(l => l.x0_mm === x || l.x1_mm === x)));
    ok("[D-4] die Legende benennt die Aussparung in Worten, getrennt vom Blechstoss",
      Z.legendeHtml(WBL).includes(`${AUSSPARUNG.label} (kein Spannblech unten)`)
      && /Blechstoß \(Spannblech unten\)/.test(Z.legendeHtml(WBL)));
    // [D-4] Modul 5 und Modul 7 zeigen DIESELBEN Luecken — gleiche Anzahl, gleiche relative Lage.
    const ab5 = montageAbschnitte(WBL);
    const s5 = abschnittSvg(WBL, ab5[ab5.length - 1], 900, 430);
    const r5 = rects(s5);
    const m5 = [...s5.matchAll(/<rect class="bbaus" x="([-\d.]+)" y="[-\d.]+" width="([-\d.]+)"/g)]
      .map(m => ({ x: +m[1], w: +m[2] }));
    const relL = (r, x, w) => [(x - r[0].x) / r.reduce((a, z) => a + z.w, 0),
                               w / r.reduce((a, z) => a + z.w, 0)];
    ok("[D-4] Modul 5 und Modul 7 zeigen dieselben Luecken an derselben relativen Stelle",
      m5.length === marken.length
      && m5.every((r, i) => relL(r5, r.x, r.w)
        .every((v, j) => Math.abs(v - relL(rL, marken[i].x, marken[i].w)[j]) < 1e-6)));
    ok("[#138] eine Wand ohne Aussparungen bleibt blattgleich (keine Marke, keine Legende)",
      !/<rect class="bbaus"/.test(svgM) && !Z.legendeHtml(WBM).includes(AUSSPARUNG.label));
  }

  // (d3) Bodenblech-MASSKETTE (Entscheid 2026-10-07: Masskette statt Blasen). Je Teil ein
  // Glied aus `bodenblechTeile()`; angeschrieben das Stuecklistenmass, Aussparung = Luecke.
  {
    const kette = (svg) => {
      const g = /<g class="bbkette">(.*?)<\/g>/.exec(svg);
      if (!g) return null;
      const glieder = [...g[1].matchAll(/<line class="bbk" data-art="(\w+)" data-mass="([-\d.]*)" x1="([-\d.]+)" y1="([-\d.]+)" x2="([-\d.]+)"/g)]
        .map(m => ({ art: m[1], mass: m[2], x1: +m[3], y: +m[4], x2: +m[5] }));
      const texte = [...g[1].matchAll(/<text x="([-\d.]+)" y="([-\d.]+)"[^>]*>([^<]*)<\/text>/g)]
        .map(m => ({ x: +m[1], y: +m[2], t: m[3] }));
      const kaesten = [...g[1].matchAll(/<rect x="([-\d.]+)" y="([-\d.]+)" width="([-\d.]+)" height="([-\d.]+)"/g)]
        .map(m => ({ x: +m[1], y: +m[2], w: +m[3], h: +m[4] }));
      return { glieder, texte, kaesten };
    };
    // (i) dieselbe Teilfolge wie die Blechzeichnung, Teilstriche auf den gezeichneten Grenzen
    const kM = kette(svgM), dM = Z.bodenblechKette(WBM);
    ok("[Masskette] je Teil Spannblech unten genau ein Glied, aus bodenblechTeile() gelesen",
      kM && kM.glieder.length === tM.length && dM.length === tM.length
      && dM.every((g, i) => g.x0_mm === tM[i].x0_mm && g.x1_mm === tM[i].x0_mm + tM[i].raster_mm));
    ok("[Masskette] die Glieder liegen genau auf den gezeichneten Blechrechtecken",
      kM.glieder.every((g, i) => Math.abs(g.x1 - rM[i].x) < 5e-3
        && Math.abs(g.x2 - (rM[i].x + rM[i].w)) < 5e-3));
    ok("[Masskette] geht geometrisch mit der Wandlaenge auf (ohne Aussparung lueckenlos 0…L)",
      dM[0].x0_mm === 0 && dM[dM.length - 1].x1_mm === WBM.length_mm
      && dM.every((g, i) => i === 0 || g.x0_mm === dM[i - 1].x1_mm)
      && dM.reduce((a, g) => a + (g.x1_mm - g.x0_mm), 0) === WBM.length_mm);
    ok("[Masskette] Standardblech traegt sein Rastermass = Stuecklistenmass („Spannblech unten 1125 mm\")",
      dM.every((g, i) => g.art === "standard" && g.mass_mm === tM[i].raster_mm && g.text === String(tM[i].raster_mm))
      && dM.every(g => (() => { const p = semblaBomItems(WBM)
        .find(q => q.key === "blech_boden" && q.mass_mm === g.mass_mm);
        return !!p && p.label.startsWith("Spannblech unten ") && !p.label.includes("Sonderzuschnitt"); })())
      && kM.texte.map(t => t.t).join("|") === dM.map(g => g.text).join("|"));
    // (ii) Sonderzuschnitt: Fertigmass aus dem Rechenkern, mit ◆ — wie in der Stueckliste
    const svgSk = Z.zeichnungSvg(WBS, { format: "a3" }).svg, kS = kette(svgSk), dS = Z.bodenblechKette(WBS);
    const posS = semblaBomItems(WBS).find(q => q.key === "blech_boden_sonder");
    ok("[Masskette] Sonderzuschnitt traegt sein Fertigmass (= Stueckliste) mit Symbol ◆",
      dS.length === 2 && dS[1].art === "sonder" && dS[1].mass_mm === WBS.base_plate.teile[1].bauteil_mm
      && dS[1].mass_mm === 748 && dS[1].text === "◆ 748"
      && !!posS && posS.fertigmass_mm === 748 && posS.label.startsWith("Spannblech unten Sonderzuschnitt 748 mm")
      && kS.glieder[1].art === "sonder" && kS.glieder[1].mass === "748");
    ok("[A-10] Masskette: die Zahl des Sonderzuschnitts steht rot, die der Standardbleche nicht",
      new RegExp('fill="' + BLECH_SONDER.farbe + '" text-anchor="middle">◆ 748<').test(svgSk)
      && !new RegExp('fill="' + BLECH_SONDER.farbe + '" text-anchor="middle">1250<').test(svgSk));
    ok("[Masskette] Lage bleibt Rastermass: der Sonderzuschnitt schliesst exakt an der Wandkante",
      dS[1].x1_mm === WBS.length_mm && Math.abs(kS.glieder[1].x2 - (rS[1].x + rS[1].w)) < 5e-3);
    // (iii) Aussparungen sind eine Luecke in der Kette — kein Glied, keine Zahl darueber
    const WBLk = buildWall("Blech-luecke-k", 4000, 2600, [], null,
      { blech_lengths_mm: [1250, 625, 375, 250],
        base_plate_aussparungen_grid: [0, 16, 17] });
    const dL = Z.bodenblechKette(WBLk), lL = bodenblechAussparungen(WBLk);
    ok("[Masskette] [A-28] jede Aussparung ist eine Luecke der Kette (kein Glied ueberdeckt sie)",
      dL.length === bodenblechTeile(WBLk).length
      && lL.every(l => !dL.some(g => g.x0_mm < l.x1_mm && g.x1_mm > l.x0_mm))
      && dL[0].x0_mm === lL[0].x1_mm && dL.some((g, i) => i > 0 && g.x0_mm > dL[i - 1].x1_mm));
    ok("[Masskette] [A-29] Σ Glieder + Σ Aussparungen = Wandlaenge",
      dL.reduce((a, g) => a + g.x1_mm - g.x0_mm, 0) + lL.reduce((a, l) => a + l.laenge_mm, 0)
        === WBLk.length_mm);
    // (iv) Ueberdeckungsfreiheit: unter dem Gesamtmass, unter den Ausgleichspunkten, im Blatt
    const zB = Z.zeichnungSvg(WBM, { format: "a3" });
    const bot = rM[0].y;                               // Wandunterkante = Blechoberkante
    const gesamt = /<line x1="([-\d.]+)" y1="([-\d.]+)" x2="([-\d.]+)" y2="\2" stroke="#46505e"/.exec(zB.svg);
    const agpMax = Math.max(...[...zB.svg.matchAll(/<polygon points="([^"]+)" fill="#b5179e"/g)]
      .flatMap(m => m[1].split(" ").map(p => +p.split(",")[1])));
    ok("[Masskette] liegt unter Gesamtmass und Ausgleichspunktmarken, innerhalb der viewBox",
      !!gesamt && Math.abs(+gesamt[2] - (bot + 7)) < 5e-3
      && kM.glieder.every(g => Math.abs(g.y - (bot + Z.BLECHKETTE_Y_MM)) < 5e-3)
      && (WBM.ausgleichspunkte || []).length > 0 && agpMax < +gesamt[2]
      && kM.kaesten.every(k => k.y >= +gesamt[2] + 1.3 - 5e-3 && k.y + k.h <= zB.hoehe_mm));
    // [D-3] Felix 07.12.2026 („untere Masskette kollidiert mit Ausgleichsblechmarkierungen“ —
    // betraf Modul 1): auch im Blatt beginnt die MASSZAHL des Gesamtmasses (Kasten ab +4,3 mm)
    // mit Luft unter den Marken (bis +3,2 mm) — nicht nur die Masslinie.
    {
      const kG = /<rect x="[-\d.]+" y="([-\d.]+)" width="[-\d.]+" height="3.1"/.exec(zB.svg.slice(zB.svg.indexOf(gesamt[0])));
      ok("[D-3] Blatt: Masszahl des Gesamtmasses beginnt mindestens 1 mm unter den Ausgleichspunktmarken",
        !!kG && +kG[1] - agpMax >= 1);
    }
    const WBAk = JSON.parse(JSON.stringify(WBM));
    delete WBAk.base_plate.teile;                      // Alt-Fall: ohne Kette
    ok("[Masskette] Nicht-Ziel: Masstab und viewBox bleiben unberuehrt",
      zB.masstab === Z.zeichnungSvg(WBAk, { format: "a3" }).masstab
      && zB.hoehe_mm === Z.zeichnungSvg(WBAk, { format: "a3" }).hoehe_mm
      && zB.breite_mm === Z.zeichnungSvg(WBAk, { format: "a3" }).breite_mm);
    // (v) kurze Bleche: seit dem festen Masstab 1:20 ([D-2]) ist ein 250-mm-Blech 12,5 mm lang —
    // jede Zahl passt ueber die Linie, nichts ueberlappt (frueher 1:50/1:75 mit Ausweichreihe).
    const WK = buildWall("Blech-kurz", 12000, 2600, [], null, { blech_lengths_mm: [250] });
    const zK = Z.zeichnungSvg(WK, { format: "a4" }), kK = kette(zK.svg);
    const ueberlapp = (ks) => ks.some((a, i) => ks.some((b, j) => j > i
      && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h));
    ok("[Masskette] kurze Bleche (250 mm, 1:" + zK.masstab + "): jede Zahl lesbar, keine Ueberdeckung",
      zK.masstab === 20 && kK.glieder.length === 48 && kK.texte.length === 48
      && kK.texte.every(t => t.t === "250") && !ueberlapp(kK.kaesten)
      && kK.kaesten.every(k => k.x >= 0 && k.x + k.w <= zK.breite_mm && k.y + k.h <= zK.hoehe_mm)
      && new Set(kK.texte.map(t => t.y)).size >= 1);
    ok("[Masskette] passende Zahlen stehen ueber der Linie zwischen den eigenen Teilstrichen",
      kM.texte.every((t, i) => t.y < kM.glieder[i].y
        && kM.kaesten[i].x >= kM.glieder[i].x1 && kM.kaesten[i].x + kM.kaesten[i].w <= kM.glieder[i].x2));
    // (vi) gehoert zur Bemassung: Option „masse" aus ⇒ keine Kette; Alt-Wandelement ⇒ keine Kette
    ok("[Masskette] folgt der Option Bemassung (masse:false ⇒ keine Kette)",
      !Z.zeichnungSvg(WBM, { format: "a3", masse: false }).svg.includes("bbkette"));
    // (vii) EIN Zeichenpfad: Vorschau, Druck-HTML, SVG-Datei tragen dieselbe Kette
    const gM = /<g class="bbkette">.*?<\/g>/.exec(svgM)[0];
    ok("[Masskette] [D-6] Vorschau, Druck-HTML und SVG-Datei tragen dieselbe Kette",
      Z.blattHtml(WBM, eingaben, { format: "a3" }).html.includes(gM)
      && Z.zeichnungDokument(WBM, eingaben, { format: "a3" }).includes(gM)
      && Z.zeichnungSvgDatei(WBM, eingaben, { format: "a3" }).includes(gM));
  }

  // (e) Alt-Wandelement ohne `teile`: EIN durchgehendes Blech, nichts erfunden
  const WBA = JSON.parse(JSON.stringify(WBM));
  delete WBA.base_plate.teile;
  const svgA = Z.zeichnungSvg(WBA, { format: "a3" }).svg, rA = rects(svgA);
  ok("Alt-Fall: Blatt zeigt EIN durchgehendes Spannblech unten ohne Stosslinie",
    rA.length === 1 && !rA[0].sonder && stossX(svgA).length === 0
    && Math.abs(rA[0].w - WBA.length_mm * scM) < 5e-3);
  ok("[Masskette] Alt-Fall: keine Kette (keine reale Teilung, kein Stuecklistenmass je Teil)",
    Z.bodenblechKette(WBA).length === 0 && !svgA.includes("bbkette"));
  ok("Alt-Fall: keine erfundene Blech-Legende (weder Stoss noch Sonderzuschnitt)",
    !/Blechstoß/.test(Z.legendeHtml(WBA)) && !/Spannblech unten Sonderzuschnitt/.test(Z.legendeHtml(WBA)));
  ok("Alt-Fall: die Legende ohne Argument bleibt zeichengleich zum bisherigen Stand",
    !/Blechstoß/.test(Z.legendeHtml()) && !/Spannblech unten Sonderzuschnitt/.test(Z.legendeHtml()));

  // (f) Nicht-Ziele: Masstab und Kopfblech bleiben unberuehrt
  ok("[#91] Nicht-Ziel: der Blattmasstab bleibt unveraendert",
    Z.zeichnungSvg(WBM, { format: "a3" }).masstab === Z.zeichnungSvg(WBA, { format: "a3" }).masstab);
  ok("[#91] Nicht-Ziel: das Kopfblech bleibt eine Modulfolge je Rasterspalte",
    (() => {
      const kopf = (svg) => [...svg.matchAll(/<rect x="([-\d.]+)" y="([-\d.]+)" width="([-\d.]+)"[^>]*fill="#5b6673"/g)]
        .map(m => ({ y: +m[2], w: +m[3] })).filter(r => r.y !== rects(svg)[0].y);
      const a = kopf(svgM), b = kopf(svgA);
      return a.length > 1 && a.length === b.length
        && a.every((r, i) => Math.abs(r.w - b[i].w) < 1e-9 && Math.abs(r.y - b[i].y) < 1e-9);
    })());
}

// ---- Issue #97: Ausgleichspunkte im Blatt und in der Legende ---------------------------------
//
// Derselbe Weg wie in der Wandansicht von Modul 1, hier ueber `blattHtml`, das druckbare
// Dokument und die eigenstaendige SVG-Datei: EINE Zeichenableitung ([D-6]). Der
// Legendeneintrag steht GENAU DANN im Blatt, wenn dort auch Marken gezeichnet wurden.
{
  const W97 = buildWall("IW-AG", 3000, 2600, [], null, { top_connection: "blech" });
  const svg97 = Z.zeichnungSvg(W97, {}).svg;
  const grp97 = svg97.match(/<g class="agp">.*?<\/g>/s);
  const marken97 = t => (String(t).match(new RegExp(
    `<polygon points="[^"]+" fill="${AUSGLEICHSPUNKT.farbe}"/>`, "g")) || []).length;
  ok("[#97] das Blatt zeichnet eine Marke je Ausgleichspunkt in einer eigenen Gruppe",
    W97.ausgleichspunkte.length > 2 && !!grp97
    && marken97(svg97) === W97.ausgleichspunkte.length);
  // Gezeichnet wird ueber die GEMEINSAME Funktion — nicht mit einer blatt-eigenen Marke ([D-4]).
  ok("[#97] die Marken kommen aus ausgleichspunktSvg() von sembla-montage.js",
    (() => {
      const q = readFileSync(new URL("../../docs/shared/sembla-zeichnung.js", import.meta.url),
        "utf8");
      return /ausgleichspunktSvg\(w, X, Y, sc, bth,/.test(q)
        && /AUSGLEICHSPUNKT, ausgleichspunktSvg \} from "\.\/sembla-montage\.js"/.test(q)
        && !new RegExp(AUSGLEICHSPUNKT.farbe, "i").test(q); })());
  // Die Marke haengt unter der Blechunterkante — geprueft am Blatt selbst: ihre Spitze liegt
  // unterhalb JEDER Steinreihe und unterhalb der Blechoberkante.
  ok("[#97] die Marken liegen unter dem Spannblech unten, nicht in der Wandflaeche",
    (() => {
      const bl = [...svg97.matchAll(new RegExp(
        `<rect x="[-\\d.]+" y="([-\\d.]+)" width="[-\\d.]+" height="([-\\d.]+)" `
        + `fill="${Z.FARBE.stahl}"`, "g"))].map(m => ({ y: +m[1], h: +m[2] }));
      if (!bl.length) return false;
      const uk = Math.max(...bl.map(r => r.y + r.h));
      const spitzen = [...svg97.matchAll(new RegExp(
        `<polygon points="[-\\d.]+,([-\\d.]+) `, "g"))].map(m => +m[1]);
      return spitzen.length === W97.ausgleichspunkte.length
        && spitzen.every(y => y >= uk - 1e-6); })());
  // [D-6] Vorschau, Druck-HTML und eigenstaendige SVG-Datei tragen DIESELBE Zeichenkette.
  ok("[#97] Vorschau, Druck-HTML und SVG-Datei tragen dieselbe Markengruppe ([D-6])",
    !!grp97
    && Z.blattHtml(W97, eingaben, { format: "a3" }).html.includes(grp97[0])
    && Z.zeichnungDokument(W97, eingaben, { format: "a3" }).includes(grp97[0])
    && Z.zeichnungSvgDatei(W97, eingaben, { format: "a3" }).includes(grp97[0]));
  // Legende: der Eintrag nennt das Bauteil in Worten und traegt die Dreiecksform (das nicht
  // farbliche Merkmal). Er steht genau dann da, wenn Marken vorkommen.
  const legAg = Z.legendeHtml(W97);
  ok("[#97] die Legende nennt den Ausgleichspunkt mit Klartext, Form und Kennfarbe",
    legAg.includes(AUSGLEICHSPUNKT.label) && legAg.includes('class="agp"')
    && legAg.includes(AUSGLEICHSPUNKT.farbe)
    && /\.zlegende i\.agp\{/.test(Z.ZEICHNUNG_CSS)
    && Z.blattHtml(W97, eingaben, { format: "a3" }).html.includes(AUSGLEICHSPUNKT.label));
  // Ohne Punkte: keine Marke, kein Legendeneintrag, keine leere Gruppe — und die Ausgabe ist
  // zeichengleich zu derselben Wand ohne das Feld (Altbestand).
  {
    const W0 = buildWall("IW-AG0", 3000, 2600, [], null,
      { top_connection: "blech", ausgleich_override_mm: [] });
    const svg0 = Z.zeichnungSvg(W0, {}).svg;
    const alt = JSON.parse(JSON.stringify(W0)); delete alt.ausgleichspunkte;
    ok("[#97] ohne Ausgleichspunkte: keine Marke, keine Gruppe, kein Legendeneintrag",
      W0.ausgleichspunkte.length === 0 && marken97(svg0) === 0
      && !svg0.includes('class="agp"') && !svg0.includes(AUSGLEICHSPUNKT.farbe)
      && !Z.legendeHtml(W0).includes(AUSGLEICHSPUNKT.label)
      && !Z.legendeHtml({}).includes(AUSGLEICHSPUNKT.label));
    ok("[#97] Altbestand ohne das Feld ist zeichengleich zur Wand ohne Punkte",
      Z.zeichnungSvg(alt, {}).svg === svg0
      && Z.legendeHtml(alt) === Z.legendeHtml(W0)
      && ausgleichspunktSvg(alt, v => v, v => v, 1, 1, {}) === "");
  }
  // Nicht-Ziel: Blattmasstab, Bemassung und Schriftfeld bleiben unberuehrt — die Marke liegt im
  // ohnehin vorhandenen Zeichnungsrand unter der Wand.
  ok("[#97] Nicht-Ziel: Masstab und Blattmass bleiben unveraendert",
    (() => {
      const ohne = JSON.parse(JSON.stringify(W97)); ohne.ausgleichspunkte = [];
      const a = Z.zeichnungSvg(W97, {}), b = Z.zeichnungSvg(ohne, {});
      return a.masstab === b.masstab && a.svg.length > b.svg.length
        && a.svg.replace(/<g class="agp">.*?<\/g>/s, "") === b.svg; })());
}

// ---- #121: die Gewindestange ist so breit, wie sie real ist -----------------------------
// Gemeldet war: die Stange verdeckt die Muttern. Sie trug eine FESTE Papier-mm-Staerke
// (`SW * 2.6`, Reststueck `SW * 3.4`), waehrend Kopplungsmutter und Spannplatte seit #97
// masstabsgetreu sind — bei 1:50 waren das 0,57 mm Stange gegen 0,60 mm Mutter, und seit #112
// liegt die Stange VOR der Mutter. Geprueft wird am REALEN Blatt-SVG gegen die kanonische
// Quelle `SPANN_MM` und den Blattmasstab; nachgerechnet wird nichts.
{
  const E121 = SPANN_EINHEIT.blatt, rnd121 = v => Math.round(v * 1000) / 1000;
  const sollSw = z => rnd121(Math.max(SPANN_MM.rod_d_min * E121, SPANN_MM.rod_d_mm / z.masstab));
  // Stangenlinien = alles in der Gruppe `stg` AUSSER der weissen Haarlinie (#112).
  const stgSw = t => [...(/<g class="stg">([\s\S]*?)<\/g>/.exec(t) || ["", ""])[1]
    .matchAll(/stroke="(#[0-9a-f]{3,6})" stroke-width="([-\d.]+)"/g)]
    .filter(m => m[1] !== "#fff").map(m => +m[2]);

  ok("[#121] der Durchmesser steht als benannte Konstante mit dem realen Wert 10 mm",
    SPANN_MM.rod_d_mm === 10 && SPANN_MM.rod_d_min > 0);
  ok("[#121] jede Stangenlinie ist Durchmesser mal Blattmasstab (bzw. die Untergrenze)",
    (() => {
      const sw = stgSw(svg);
      return sw.length > 0 && sw.every(v => Math.abs(v - sollSw(zA3)) < 1e-9); })());
  ok("[#121] Reststueck und Standardstueck tragen DIESELBE Strichstaerke", (() => {
    // WR6 ist der Reststueck-Fall ([Z-6]); gefordert ist genau EIN Staerkewert im Blatt.
    const sw = new Set(stgSw(svgR6).map(rnd121));
    const arten = new Set(WR6.tension_columns.flatMap(c => c.segments)
      .flatMap(sg => stangenStuecke(WR6, sg)).map(q => q.art));
    return arten.has("rest") && arten.size > 1 && sw.size === 1; })());
  ok("[#121] unterschieden werden die Arten weiter ueber Farbe und Haarlinie", (() => {
    const g = /<g class="stg">([\s\S]*?)<\/g>/.exec(svgR6)[1];
    return g.includes(STUECK_FARBE.rest) && g.includes(STUECK_FARBE.standard)
      && /stroke="#fff"/.test(g); })());
  ok("[#121] die Stange ist in jedem Fall schmaler als die Kopplungsmutter am Stoss", (() => {
    const g = /<g class="kop">([\s\S]*?)<\/g>/.exec(svg);
    const br = [...g[1].matchAll(/width="([-\d.]+)"/g)].map(m => +m[1]);
    return br.length > 0 && Math.min(...br) > Math.max(...stgSw(svg)); })());
  ok("[#121] auch mit masstabsgetreuer Mutter bleibt die Stange schmaler", (() => {
    // WSW17 fuehrt die reale Schluesselweite ([A-19]/#97) — dann ist die Mutter nicht mehr
    // das feste Symbolmass, und die Aussage muss trotzdem tragen.
    const z = Z.zeichnungSvg(WSW17, {});
    const g = /<g class="kop">([\s\S]*?)<\/g>/.exec(z.svg);
    const br = [...g[1].matchAll(/width="([-\d.]+)"/g)].map(m => +m[1]);
    return br.length > 0 && Math.min(...br) > sollSw(z); })());
  ok("[#121] die Untergrenze greift im groben Masstab und macht die Stange nicht duenner",
    (() => {
      const z = Z.zeichnungSvg(WL, {});      // lange Wand -> groberer Blattmasstab
      const sw = stgSw(z.svg);
      return sw.length > 0 && sw.every(v => v >= rnd121(SPANN_MM.rod_d_min * E121) - 1e-9)
        && sw.every(v => Math.abs(v - sollSw(z)) < 1e-9); })());
  ok("[#121] keine Stangenart wird zur Hervorhebung breiter gezeichnet als real", (() => {
    const q = readFileSync(new URL("../../docs/shared/sembla-zeichnung.js", import.meta.url), "utf8");
    return !/art === "rest" \? 3\.4/.test(q) && /SPANN_MM\.rod_d_mm \* sc/.test(q); })());
  // [D-6] EIN Zeichenpfad: Vorschau, Druck-HTML und die eigenstaendige SVG-Datei tragen
  // dieselbe Stangengruppe — geprueft an der Zeichenkette, nicht an einer zweiten Rechnung.
  ok("[#121]/[D-6] Vorschau, Druck-HTML und SVG-Datei tragen dieselbe Stangengruppe", (() => {
    const grp = t => (/<g class="stg">[\s\S]*?<\/g>/.exec(t) || [""])[0];
    const eig = Z.zeichnungSvgDatei(W, standardEingaben(), { format: "a3" });
    const dok = Z.zeichnungDokument(W, standardEingaben(), { format: "a3" });
    const g = grp(svg);
    return g.length > 0 && grp(eig) === g && grp(dok) === g; })());
  // MUSS-NICHT: an den Rechenergebnissen aendert sich nichts. Belegt gegen die kanonischen
  // Quellen — Stueckliste, Zuschnittstuecke und Spannachsen der Wand sind vor und nach dem
  // Zeichnen wertgleich, und das Zeichnen fasst das Wandelement nicht an.
  ok("[#121] Stueckliste, Zuschnittstuecke und Spannachsen bleiben wertgleich", (() => {
    const vor = JSON.stringify([W, semblaBomItems(W), einbauteile(W),
      W.tension_columns.map(c => c.x_mm),
      W.tension_columns.flatMap(c => c.segments).map(sg => stangenStuecke(W, sg))]);
    Z.zeichnungSvg(W, { format: "a3" }); Z.blattHtml(W, standardEingaben(), { format: "a3" });
    const nach = JSON.stringify([W, semblaBomItems(W), einbauteile(W),
      W.tension_columns.map(c => c.x_mm),
      W.tension_columns.flatMap(c => c.segments).map(sg => stangenStuecke(W, sg))]);
    return vor === nach; })());
}

// ---- Issue #136: obere Ausgleichslage in der technischen Zeichnung ---------------------------
//
// Das Blatt zeichnet die obere Ausgleichslage MASSSTAEBLICH mit ihrer realen Hoehe und ihrer
// realen z-Lage und bemasst beides (Ausgleichshoehe + reale Gesamtwandhoehe). Alle Lagenhoehen
// stammen aus den kanonischen Lagenkanten des Rechenkerns — keine Ableitung `Lagenindex x 200`
// und keine 200-mm-Ersatzgeometrie. Vorschau, Druck-HTML und die eigenstaendige SVG-Datei
// tragen dieselbe Zeichenkette ([D-6]).
{
  // 2570 mm = 12 reguläre Lagen (2400) + EINE Ausgleichslage 170 mm (2400 … 2570), M 1:20.
  const W136 = buildWall("IW-AGL", 3000, 2570, [], null, { top_connection: "blech" }, [], null, true);
  const K136 = wandLagenKanten(W136);
  const z136 = Z.zeichnungSvg(W136, {});
  const sc136 = 1 / z136.masstab, hPx136 = W136.height_mm * sc136;
  const Y136 = y => Z.PAD_MM + (hPx136 - y * sc136);
  const steine136 = [...z136.svg.matchAll(
    /<rect x="[-\d.]+" y="([-\d.]+)" width="[-\d.]+" height="([-\d.]+)" fill="(#[0-9a-f]+)" stroke="([^"]+)" stroke-width="0\.22"/g)]
    .map(m => ({ y: +m[1], h: +m[2] }));
  const kurz = t => createHash("sha256").update(String(t)).digest("hex").slice(0, 16);

  ok("[#136] Vorbedingung: der Core liefert EINE Ausgleichslage 170 mm bei 2400 … 2570",
    W136.lagen === 13 && W136.height_mm === 2570 && z136.masstab === 20
    && W136.courses.filter(c => c.ausgleich === true).length === 1
    && K136[12].unterkante_mm === 2400 && K136[12].oberkante_mm === 2570
    && K136[12].hoehe_mm === 170);

  // (a) MUSS 1: die oberste Lage ist 170 mm x Masstab hoch und liegt an z = 2400 … 2570.
  const oben136 = steine136.filter(r => Math.abs(r.y - Y136(2570)) < 1e-9);
  ok("[#136] die oberste Lage ist 170 mm x Masstab hoch und liegt an z = 2400 … 2570",
    oben136.length > 0
    && oben136.every(r => Math.abs(r.h - 170 * sc136) < 1e-9)
    && steine136.every(r => r.y >= Y136(2570) - 1e-9));
  // MUSS-NICHT: keine 200-mm-Ersatzgeometrie — weder als Hoehe noch als Oberkante.
  ok("[#136] keine 200-mm-Ersatzgeometrie fuer die Ausgleichslage im Blatt",
    oben136.every(r => Math.abs(r.h - 200 * sc136) > 1e-9)
    && !steine136.some(r => r.y < Y136(2570) - 1e-9));

  // (b) MUSS 5: JEDE Steinreihe steht auf ihrer kanonischen Kante — nichts aus Index x 200.
  ok("[#136] alle Lagenhoehen/-kanten des Blattes stammen aus den kanonischen Lagenkanten",
    (() => {
      const soll = K136.map(k => ({ y: Y136(k.oberkante_mm), h: k.hoehe_mm * sc136 }));
      return steine136.length > 0 && steine136.every(r =>
        soll.some(s => Math.abs(s.y - r.y) < 1e-9 && Math.abs(s.h - r.h) < 1e-9)); })());
  // Das Kopfblech liegt auf der REALEN Oberkante 2570, nicht auf dem naechsten 200er-Raster.
  ok("[#136] das Kopfblech sitzt auf der realen Wandoberkante 2570",
    (() => {
      const bl = [...z136.svg.matchAll(new RegExp(
        `<rect x="[-\\d.]+" y="([-\\d.]+)" width="[-\\d.]+" height="([-\\d.]+)" fill="${Z.FARBE.stahl}"`,
        "g"))].map(m => ({ y: +m[1], h: +m[2] }));
      const oben = bl.filter(r => r.y < Y136(1000));
      return oben.length > 0
        && oben.every(r => Math.abs(r.y + r.h - Y136(2570)) < 1e-9); })());

  // (c) MUSS 2: die Hoehenbemassung weist 170 mm UND 2570 mm aus.
  ok("[#136] die Bemassung nennt die reale Ausgleichshoehe 170 und die Gesamthoehe 2570",
    (() => {
      const grp = /<g class="ausgleichslage" data-ausgleich-hoehe="170">[\s\S]*?<\/g>/.exec(z136.svg);
      const zahlen = [...z136.svg.matchAll(/>(\d+)<\/text>/g)].map(m => m[1]);
      return !!grp && /">170<\/text>/.test(grp[0])
        && zahlen.includes("2570") && zahlen.includes("170")
        // GENAU EINE Ausgleichs-Massangabe, nicht je Lage eine.
        && (z136.svg.match(/class="ausgleichslage"/g) || []).length === 1; })());
  // Die Massangabe steht an der realen z-Lage der Ausgleichslage.
  ok("[#136] die Ausgleichs-Massangabe steht an z = 2400 … 2570",
    (() => {
      const grp = /<g class="ausgleichslage"[^>]*>([\s\S]*?)<\/g>/.exec(z136.svg);
      if (!grp) return false;
      const li = /<line x1="[-\d.]+" y1="([-\d.]+)" x2="[-\d.]+" y2="([-\d.]+)"/.exec(grp[1]);
      return !!li && Math.abs(+li[1] - Y136(2570)) < 1e-9 && Math.abs(+li[2] - Y136(2400)) < 1e-9; })());

  // (d) MUSS 3/[D-6]: EIN Zeichenpfad — Vorschau, Druck-HTML und SVG-Datei tragen dieselbe
  // Zeichenkette. Geprueft an der Zeichenkette selbst, nicht an einer zweiten Rechnung.
  ok("[#136]/[D-6] Vorschau, Druck-HTML und SVG-Datei tragen dieselbe Zeichenkette", (() => {
    const blatt = Z.blattHtml(W136, standardEingaben(), {});
    const dok = Z.zeichnungDokument(W136, standardEingaben(), {});
    const datei = Z.zeichnungSvgDatei(W136, standardEingaben(), {});
    const exp = zeichnungSvgText(W136, standardEingaben(), {});
    // Vorschau/Blatt und Druck-HTML tragen das ganze Blatt-SVG; die eigenstaendige
    // SVG-Datei bettet dessen Zeicheninhalt (`inner`) unter ihrer Kopfzeile ein — in beiden
    // Faellen dieselbe, in `zeichnungSvg()` entstandene Zeichenkette ([D-6]).
    return blatt.svg === z136.svg && blatt.html.includes(z136.svg)
      && dok.includes(z136.svg)
      && datei.includes(z136.inner) && exp.includes(z136.inner)
      // und die Ausgleichslage steckt nachweislich in dieser einen Zeichenkette
      && z136.inner.includes('<g class="ausgleichslage" data-ausgleich-hoehe="170">'); })());

  // (e) Quelltext-Waechter: keine eigene Hoehenrechnung, keine zweite Geometriequelle.
  ok("[#136] keine Lagenhoehe mehr aus `Lagenindex x course_mm` im Zeichnungscode", (() => {
    const q = readFileSync(new URL("../../docs/shared/sembla-zeichnung.js", import.meta.url), "utf8");
    return !/\(c\.lage \+ 1\) \* C/.test(q) && !/op\.l0 \* C/.test(q) && !/tl\[k\] \* C/.test(q)
      && !/\(r \+ 0\.5\) \* C/.test(q)
      && /import \{ wandLagenKanten \} from "\.\/sembla-core\.js"/.test(q)
      && /lagenOberkanteMm,/.test(q); })());

  // (f) MUSS 6: eine reine 200-mm-Wand bleibt zeichenkettengleich — eingefroren.
  // Neu eingefroren am 2026-10-07: einzige Aenderung sind die weissen Haarlinien am
  // Stangenstoss, die seit dem AGW-Termin vom 2026-09-28 stangenbreit sind.
  const W136r = buildWall("IW-200", 3000, 2600, [new Opening(6, 12, 0, 10, "tuer")], null,
    { top_connection: "blech" }, [{ x0_mm: 1500, x1_mm: 2250, height_mm: 2000 }]);
  // Seit der Bodenblech-Masskette (2026-10-07) traegt das Blatt eine zusaetzliche Gruppe
  // `bbkette`. OHNE sie ist das Blatt weiterhin bit-gleich zum eingefrorenen Stand — die Kette
  // ist rein additiv; der neue Gesamtstand ist daneben eingefroren. Der Stand OHNE Kette ist
  // zugleich neu eingefroren, weil die Einlegeblech-Kosmetik (9658e68, Strich halbiert) ihn
  // veraendert hatte, ohne den Freeze nachzuziehen — er ist bit-gleich zu jenem Commit.
  // Das Blatt-HTML ist am 2026-10-07 erneut eingefroren: einzige Aenderung ist die
  // Stuecklistentabelle, in der die Kopplungsmutter nach [P-18] in Stangenstoss und Fuss
  // getrennt steht. Die Zeichnung (SVG) ist unveraendert.
  const ohneKette = t => String(t).replace(/<g class="bbkette">.*?<\/g>/g, "");
  // Erneut eingefroren am 2026-10-07 (Schraube/Kopplungsmutter): geaendert sind allein die
  // Kennfarben von Kopplungsmutter (Pink) und Fussschraube (Braun) — Lage und Masse aller
  // Rechtecke unveraendert, weil diese Wand keine Katalogmasse fuehrt — und im Blatt-HTML die
  // Legende („Kopplungsmutter", „Verankerung (Mutter)", „Sechskantschraube Fuß" statt
  // „Kopplung / Verankerung").
  // 2026-10-29 ([V-3]/[V-11]/[V-12], Miro R01) alle vier neu eingefroren: allein die Achslage
  // hat sich geaendert — der alte Kern mit den neuen Achsen als manuelle Achsen ([V-9])
  // zeichnet das SVG zeichengleich.
  // 2026-12-06 ([A-26] erst Randpunkte, dann gleichmaessig, >= 750 mm) alle vier neu
  // eingefroren: allein die Deckenanschluss-Symbole sind gewandert (k 2/11/20/21 -> 2/9/15/21;
  // vorher zwei Anschluesse auf Nachbarachsen 125 mm auseinander) — SVG und Blatt sonst gleich.
  // 2026-12-06 (Felix, Bemassung von Oeffnungen) alle vier neu eingefroren: Oeffnungsfarbe
  // Tuerkis statt Orange, Hoehe/Bruestung der Tuer als Kette am linken Rand (Zusatzrand 5 mm,
  // Inhalt in `<g class="rand-links">` verschoben) — Steine, Achsen und Bauteile unveraendert.
  // 2026-12-07 (Felix, einheitliches Tuerkis) alle vier neu eingefroren: allein die Farben —
  // Oeffnung #14b8c6 -> #0e9aa7 und Staffelungsmasse #0a7f8c -> Massgrau #46505e (gegen den
  // Stand davor Element fuer Element verglichen, keine Koordinate geaendert).
  // 2026-12-07 (Felix, Wandplaene immer 1:20, [D-2]) die zwei Blatt-HTML-Hashes neu eingefroren:
  // das Blatt traegt seine Groesse jetzt selbst (`style`/`data-blatt` am `.zsheet`) und das
  // Schriftfeld die Zeile „Blatt" — sonst zeichengleich; das SVG ist unveraendert (die Wand
  // lag schon bei 1:20).
  // 2026-12-08 (Felix, Umbenennung „Wandmontageplan“) alle vier neu eingefroren: allein der
  // Standard-Planinhalt im Titel bzw. `aria-label` („Wandmontageplan“ statt „Wandabwicklung“)
  // — mit dem alten Wort zurueckersetzt sind SVG und Blatt bit-gleich zum Stand davor.
  // 2026-12-08 ([A-10], Felix: nur noch 1250/625/375/250 mm) alle vier neu eingefroren: allein
  // die Bodenblechteilung (Bleche, Stossmarken, Kette, Ausgleichspunkte) — mit der alten vollen
  // Reihe als zulaessigem Satz ergeben sich exakt die vorigen Werte.
  ok("[#136] Nicht-Ziel: die 200-mm-Referenzwand bleibt zeichenkettengleich (eingefroren)",
    // 2026-12-11 ([A-15], Felix: Einlegeblech-Vorgabereihe aus der hoechsten Stelle der Wand,
    // Gleichstand nach oben) neu eingefroren: allein die Einlegeblech-Symbole sind um eine Lage
    // gewandert — gegen den Stand davor Element fuer Element verglichen, sonst zeichengleich.
    // 2026-12-11 erneut (Felix: Segmente ohne Vorgabereihe ohne Einlegeblech): allein die
    // Einlegeblech-Symbole ueber der Tuer entfallen, in der Stueckliste Einlegeblech und Mutter
    // 14x -> 11x (gegen den Stand davor Element fuer Element verglichen).
    // 2026-12-11 erneut ([V-7] entfallen, [V-15] keine Nachbarachsen): alle vier neu eingefroren —
    // allein die Achslage (0,2,3,5,7,9,11,12,15,17,18,20,21,23 -> 1,3,5,7,10,12,15,17,19,21,23);
    // der alte Kern mit den neuen Achsen als manuelle Achsen liefert dasselbe Wandelement.
    // 2026-12-14 (Felix: nur noch „Ausgleichsblech“) Blatt neu eingefroren: allein Legende und
    // Stueckliste ohne Zusatz — alter Text mit diesen Ersetzungen = neuer Text; SVG unveraendert.
    // 2026-12-14 (Felix, Ausgleichsplatten 30 x 100, Hoechstabstand 350 mm) alle vier neu
    // eingefroren: allein die Ausgleichspunkt-Marken (9 -> 11, Rand 25 mm innen) und im Blatt die
    // Menge „Ausgleichsblech 9× -> 11×“ — gegen den Stand davor Element fuer Element verglichen.
    // 2026-12-18 (Felix, Ausgleichspunkte auf volle 5 mm) alle vier neu eingefroren: allein die
    // Ausgleichspunkt-Marken um <= 2 mm verschoben (5 Dreiecke) — gegen 144434d Element fuer
    // Element verglichen, sonst zeichengleich.
    kurz(ohneKette(Z.zeichnungSvg(W136r, {}).svg)) === "96b80ff1abeecba5"
    // 2026-10-07 ([D-4], Stangenfarben je Laenge): das Blatt-HTML neu eingefroren — geaendert
    // ist allein die Legende („Gewindestange 1100 mm" statt „Gewindestange (Standardlänge)",
    // kein Reststueck-Eintrag mehr, weil diese Wand keines hat). Das SVG ist unveraendert.
    // 2026-12-13 (T10, Felix: Gewindestangen-Baugruppen, Spannstueck, Halterung
    // Seitenverkleidung) die zwei Blatt-HTML-Hashes neu eingefroren: allein Texte der
    // Mengentabelle (Baugruppen unten/Mitte/oben, Bestandteile „vormontiert an …“, neue Zeile
    // Halterung Seitenverkleidung), der Kennzahl/Meldung „Spannstück“ und der Legende (Typen je
    // Laenge) — gegen den Stand davor Zeile fuer Zeile verglichen; das SVG ist unveraendert.
    // 2026-12-13 (Runde 3, Felix) die zwei Blatt-HTML-Hashes neu eingefroren: allein die
    // Mengentabelle (Montagereihenfolge, Namen mit den vormontierten Teilen statt „ohne …“,
    // Baugruppe Abdeckblech) und die Grossschreibung „(Unten, Mitte)“ der Legende — gegen den
    // Stand davor Zeile fuer Zeile verglichen; das SVG ist unveraendert.
    // 2026-12-13 (Runde 4, Felix) die zwei Blatt-HTML-Hashes neu eingefroren: „Kopfblech“ heisst
    // „Spannblech oben“ (Mengentabelle, Kennzahl, Legende), und weil die Wand ein Spannblech oben
    // hat, entfaellt die Baugruppe Abdeckblech — gegen den Stand davor verglichen; SVG unveraendert.
    // 2026-12-13 (Runde 4, „Spannblech unten“) die zwei Blatt-HTML-Hashes neu eingefroren: allein
    // der Wortlaut „Bodenblech“ -> „Spannblech unten“ (Mengentabelle, Legende) — verglichen.
    // 2026-12-14 (K5, Felix: Stueckliste einheitlich in mm) die zwei Blatt-HTML-Hashes neu
    // eingefroren: alter Text mit cm -> mm in den Bezeichnungen = neuer Text; SVG unveraendert.
    // 2026-12-16 (Felix: „Ausgleichsplatte“ statt „Ausgleichsblech“) die zwei Blatt-HTML-Hashes neu
    // eingefroren: alter Text mit dieser einen Ersetzung = neuer Text; SVG unveraendert.
    // 2026-12-16 (Felix: Einlegeblech NICHT vormontiert) die zwei Blatt-HTML-Hashes neu
    // eingefroren: allein die Mengentabelle — Stangennamen „mit Kopplungsmutter und Mutter“ bzw.
    // „mit Mutter (vormontiert)“, Einlegeblech als eigene Zeile ohne „vormontiert“ hinter der
    // Mutter — gegen den Stand davor Zeile fuer Zeile verglichen; SVG unveraendert.
    && kurz(ohneKette(Z.blattHtml(W136r, standardEingaben(), {}).html)) === "4edcda527c8a4be0"
    && kurz(Z.zeichnungSvg(W136r, {}).svg) === "b49d5c74a8ae7960"
    && kurz(Z.blattHtml(W136r, standardEingaben(), {}).html) === "0eef3452311f152d");
  ok("[#136] Nicht-Ziel: ohne Ausgleichslage entsteht keine Ausgleichs-Massangabe",
    !Z.zeichnungSvg(W136r, {}).svg.includes("ausgleichslage"));

  // (g) MUSS-NICHT: das Zeichnen aendert nichts am Rechenergebnis.
  ok("[#136] keine Rechenwirkung: Wandelement und Stueckliste bleiben unberuehrt", (() => {
    const vor = JSON.stringify([W136, semblaBomItems(W136)]);
    Z.zeichnungSvg(W136, {}); Z.blattHtml(W136, standardEingaben(), {});
    return JSON.stringify([W136, semblaBomItems(W136)]) === vor; })());
}

// ---- Issue #140: Modul 7 ist der Massstab, dem Modul 1 folgt ---------------------------------
//
// Die Wandansicht von Modul 1 zeichnete ihre Steinlagen bis #140 pauschal mit `lage x 200`.
// Geprueft wird hier die andere Haelfte des Vertrags: das Blatt gibt die MODELL-z-Koordinaten
// seiner Steinkanten exakt aus den kanonischen Lagenkanten aus (Rueckrechnung aus den echten
// SVG-Geometrieattributen, nicht aus einem Datenobjekt), und beide Module beziehen diese
// Koordinaten aus DERSELBEN Quelle — es gibt keinen zweiten Renderer und keine zweite
// Berechnung variabler Lagenhoehen ([D-4]/[P-6]).
{
  const W140 = buildWall("IW-140", 3000, 2570, [], null, { top_connection: "spannplatte" }, [], null, true);
  const K140 = wandLagenKanten(W140);
  const z140 = Z.zeichnungSvg(W140, {});
  const sc140 = 1 / z140.masstab, hPx140 = W140.height_mm * sc140;
  const zMm = y => (Z.PAD_MM + hPx140 - y) / sc140;          // Blatt-y -> Modell-mm
  const st140 = [...z140.svg.matchAll(
    /<rect x="[-\d.]+" y="([-\d.]+)" width="[-\d.]+" height="([-\d.]+)" fill="(?:#[0-9a-f]+)" stroke="[^"]+" stroke-width="0\.22"\/>/g)]
    .map(m => ({ y: +m[1], h: +m[2] }));

  ok("[#140] Vorbedingung: EINE Ausgleichslage 170 mm bei 2400 … 2570",
    W140.height_mm === 2570 && W140.lagen === 13
    && K140[12].unterkante_mm === 2400 && K140[12].oberkante_mm === 2570
    && K140[12].hoehe_mm === 170);

  // `_n()` rundet auf 1/1000 Papier-mm; bei M 1:20 sind das 0,02 Modell-mm.
  const rnd = v => Math.round(v * 20) / 20;
  ok("[#140] die Modell-z der Steinkanten des Blattes sind genau die kanonischen Lagenkanten",
    (() => {
      const ist = [...new Set(st140.flatMap(r => [rnd(zMm(r.y)), rnd(zMm(r.y + r.h))]))]
        .sort((a, b) => a - b);
      const soll = [...new Set(K140.flatMap(k => [k.unterkante_mm, k.oberkante_mm]))]
        .sort((a, b) => a - b);
      return ist.length > 0 && JSON.stringify(ist) === JSON.stringify(soll); })());
  // Die Spannplatte sitzt auf der REALEN Wandoberkante — dieselbe Kante, an der auch die
  // oberste Steinreihe endet. Genau dieses Verhaeltnis prueft Modul 1 gegen dieses Blatt.
  ok("[#140] die Spannplatte sitzt auf der Oberkante der obersten Steinreihe (2570)",
    (() => {
      const pl = [...z140.svg.matchAll(new RegExp(
        '<rect x="[-\\d.]+" y="([-\\d.]+)" width="[-\\d.]+" height="([-\\d.]+)" '
        + 'fill="' + SPANN_FARBE.platte + '"/>', "g"))].map(m => ({ y: +m[1], h: +m[2] }));
      const oben = st140.filter(r => Math.abs(rnd(zMm(r.y)) - 2570) < 1e-9);
      return pl.length > 0 && oben.length > 0
        && pl.every(q => Math.abs(rnd(zMm(q.y + q.h)) - 2570) < 1e-9); })());

  // EINE Quelle fuer beide Module: Modul 1 bindet dieselben kanonischen Funktionen und rechnet
  // keine Lagenhoehe mehr aus dem Lagenindex.
  ok("[#140] Modul 1 bezieht seine Lagen-z aus derselben kanonischen Quelle wie das Blatt",
    (() => {
      const m1 = readFileSync(new URL("../../docs/wandplanung.html", import.meta.url), "utf8");
      return /const KANTEN=wandLagenKanten\(w\);/.test(m1)
        && /const OK=n=>lagenOberkanteMm\(w,n,KANTEN\);/.test(m1)
        && /wandLagenKanten,/.test(m1) && /lagenOberkanteMm,/.test(m1)
        && !/c\.lage\*COURSE/.test(m1) && !/\(c\.lage\+1\)\*COURSE/.test(m1)
        && !/op\.l1\*COURSE/.test(m1); })());
}

// ---- [D-11] Kennzeichnung der Wandenden (Felix Bauroth 06.12.2026) ----------------------
{
  const AN = await import("../../docs/shared/sembla-anschluss.js");
  const AM = await import("../../docs/shared/sembla-automass.js");
  const ZP = await import("../../docs/shared/sembla-zeichnungspdf.js");
  const w0 = buildWall("WE", 2000, 2400, []);
  const roh = Z.zeichnungSvg(w0).svg;
  ok("[D-11] Altbestand ohne Angabe: Sicht ist dasselbe Objekt, Blatt ohne Wandenden-Gruppe",
    AN.anschlussAusSpeicher(null, null, w0) === w0 && !/class="wandenden"/.test(roh)
    && Z.zeichnungSvg(AN.anschlussAusSpeicher(null, null, w0)).svg === roh
    && Z.wandendenLegende(w0).length === 0);
  const w1 = AN.anschlussAusSpeicher(null, null, { ...w0,
    anschlussfugen: { links: "stoss", rechts: "brandschutz" },
    anschlussbauteile: { links: "rohbau", rechts: "tuer" } });
  const z1 = Z.zeichnungSvg(w1);
  ok("[D-11] Beschriftung links/rechts neben dem Wandende, keine Nachbarwand",
    /<text data-seite="links"[^>]*>Fuge 7,5 mm · Rohbau<\/text>/.test(z1.svg)
    && /<text data-seite="rechts"[^>]*>BS-Fuge 15 mm F30 · Tür<\/text>/.test(z1.svg)
    && (z1.svg.match(/<rect /g) || []).length === (roh.match(/<rect /g) || []).length);
  ok("[D-11] Fugenmarken in den Kennfarben des Geschoss-/Lageplans, Brandschutzfuge breiter",
    new RegExp(`data-fuge="stoss"[^>]*stroke="${AM.ANSCHLUSSFUGE.stoss.farbe}" stroke-width="0.35"`).test(z1.svg)
    && new RegExp(`data-fuge="brandschutz"[^>]*stroke="${AM.ANSCHLUSSFUGE.brandschutz.farbe}" stroke-width="0.7"`).test(z1.svg));
  ok("[D-11] Beschriftung liegt im Zeichnungsrand, ausserhalb der Wand",
    (() => { const xs = [...z1.svg.matchAll(/<text data-seite="(links|rechts)" x="([\d.]+)"/g)];
      const padL = Z.PAD_MM + Z.WE_MASS_VERSATZ_MM;
      return xs.length === 2 && +xs[0][2] < padL - 7 && +xs[0][2] > 0 && +xs[1][2] > z1.breite_mm - 7; })());
  ok("[D-11] Brandschutzgruppe bleibt die letzte des Blattes",
    z1.inner.lastIndexOf('<g class="wandenden">') < z1.inner.lastIndexOf('<g class="brand"'));
  ok("[D-11] Legende (HTML und PDF) nennt die Fugenmarken nur, wenn sie im Blatt stehen",
    /Stoßfuge 7,5 mm \(Anschlussfuge am Wandende\)/.test(Z.legendeHtml(w1))
    && /Brandschutzfuge 15 mm \(Anschlussfuge am Wandende\)/.test(Z.legendeHtml(w1))
    && ZP.legendeWand(w1).filter(e => /Anschlussfuge am Wandende/.test(e.text)).length === 2
    && !/Anschlussfuge am Wandende/.test(Z.legendeHtml(w0))
    && !ZP.legendeWand(w0).some(e => /Anschlussfuge am Wandende/.test(e.text)));
  const w2 = AN.anschlussAusSpeicher(null, null, { ...w0, anschlussbauteile: { rechts: "frei" } });
  const z2 = Z.zeichnungSvg(w2).svg;
  ok("[D-11] freies Wandende: nur Text, keine Fugenmarke; anderes Ende leer",
    /data-seite="rechts"[^>]*>freies Wandende</.test(z2) && !/data-fuge=/.test(z2)
    && !/data-seite="links"/.test(z2));
  // ---- Nachtrag Felix 06.12.2026, 23:14: Fugenmarke gestrichelt, Hoehenkette weicht aus ----
  ok("[D-11] Fugenmarken gestrichelt (beide Fugenarten)",
    (z1.svg.match(/<line class="fuge" data-fuge="(stoss|brandschutz)"[^>]*stroke-dasharray="1\.6 1\.1"\/>/g) || []).length === 2
    && !/<line class="fuge"(?![^>]*stroke-dasharray)[^>]*\/>/.test(z1.svg));
  ok("[D-11] Legende zeigt die Fugenmarke gestrichelt (HTML-Klasse wef, PDF-Form strich)",
    (Z.legendeHtml(w1).match(/<i class="wef" style="color:[^"]+"><\/i>[^<]*Anschlussfuge am Wandende/g) || []).length === 2
    && /\.zlegende i\.wef\{[^}]*dashed/.test(Z.ZEICHNUNG_CSS)
    && ZP.legendeWand(w1).filter(e => /Anschlussfuge am Wandende/.test(e.text)).every(e => e.form === "strich"));
  // Hoehenkette: x der Masslinie (senkrechte Linie ueber die volle Wandhoehe) und ihrer Zahl.
  const hoehe = (z, w) => {
    const top = Z.PAD_MM, bot = Z.PAD_MM + w.height_mm / z.masstab;
    const l = [...z.svg.matchAll(/<line x1="([-\d.]+)" y1="([-\d.]+)" x2="([-\d.]+)" y2="([-\d.]+)" stroke="#46505e"/g)]
      .find(m => m[1] === m[3] && Math.abs(+m[2] - top) < 1e-3 && Math.abs(+m[4] - bot) < 1e-3);
    const t = [...z.svg.matchAll(/<text x="([-\d.]+)" y="[-\d.]+" font-size="2\.4"[^>]*rotate\(-90[^>]*>([^<]+)<\/text>/g)]
      .find(m => m[2] === String(w.height_mm).replace(".", ","));
    return l && t ? { linie: +l[1], text: +t[1] } : null;
  };
  {
    const h0 = hoehe(Z.zeichnungSvg(w0), w0), h1 = hoehe(z1, w1);
    const xl = +z1.svg.match(/<text data-seite="links" x="([\d.]+)"/)[1];
    // Ausdehnung (Papier-mm): Hinweis 2,2er-Schrift links der Grundlinie, Hoehenzahl 2,4er-Schrift,
    // Teilstriche ±1,3 um die Masslinie.
    ok("[D-11] Hoehenkette weicht der Beschriftung links nach aussen aus (Abstand > 1 mm)",
      !!h0 && !!h1
      // relativ zur Wandkante um genau den Versatz weiter aussen
      && Math.abs((h1.linie - (Z.PAD_MM + Z.WE_MASS_VERSATZ_MM)) - ((h0.linie - Z.PAD_MM) - Z.WE_MASS_VERSATZ_MM)) < 1e-6
      && (xl - 2.2 * 0.8) - (h1.linie + 1.3) > 1
      && h1.text - 2.4 * 0.8 > 0);
    ok("[D-11] Beschriftung bleibt relativ zur Wand, wo sie war (Wandkante − 10,8 mm)",
      Math.abs(xl - (Z.PAD_MM + Z.WE_MASS_VERSATZ_MM - Z.PAD_MM + 3.2)) < 1e-6);
  }
  // Nur rechts beschriftet: links nichts zu verschieben — Blatt bis auf die Wandenden-Gruppe
  // zeichengleich zum Altbestand.
  {
    const wr = AN.anschlussAusSpeicher(null, null, { ...w0,
      anschlussfugen: { links: "keine", rechts: "brandschutz" }, anschlussbauteile: { rechts: "rohbau" } });
    const zr = Z.zeichnungSvg(wr);
    ok("[D-11] Nur rechts beschriftet: Blatt ohne Wandenden-Gruppe bit-gleich (Bemassung unveraendert)",
      // T10 [A-35]/[D-12]: das rechte Ende mit Brandschutzfuge traegt zusaetzlich die Winkel Seitenanschluss.
      zr.svg.replace(/<g class="wandenden">.*?<\/g>/, "").replace(/<g class="sas">.*?<\/g>/, "") === roh
      && zr.breite_mm === Z.zeichnungSvg(w0).breite_mm);
    const zm = Z.zeichnungSvg(w1, { masse: false });
    ok("[D-11] Ohne Bemassung kein breiterer Rand", zm.breite_mm === Z.zeichnungSvg(w0, { masse: false }).breite_mm);
  }
  // Breiterer Rand geht in die BLATTGROESSE ein ([D-2]: Masstab fest 1:20): nichts wird abgeschnitten.
  {
    const lang = buildWall("WL", 15750, 2400, []);
    const mit = AN.anschlussAusSpeicher(null, null, { ...lang, anschlussbauteile: { links: "rohbau" } });
    const zl0 = Z.zeichnungSvg(lang), zl1 = Z.zeichnungSvg(mit);
    ok("[D-11] Blatt rechnet den breiteren Rand mit (1:20 bleibt, Zeichnung passt ins Zeichenfeld)",
      zl0.masstab === 20 && zl1.masstab === 20 && zl1.breite_mm === zl0.breite_mm + Z.WE_MASS_VERSATZ_MM
      && [2000, 5500, 6000, 15750].every(L => {
        const wl = AN.anschlussAusSpeicher(null, null, { ...buildWall("WL", L, 2400, []), anschlussbauteile: { links: "tuer" } });
        const z = Z.zeichnungSvg(wl), b = Z.blattFuer(wl);
        return z.masstab === 20 && z.breite_mm <= Z.blattFeld(b).w + 1e-9 && z.hoehe_mm <= Z.blattFeld(b).h + 1e-9; }));
  }
  ok("[D-11] Text wird maskiert (Wandname aus dem Geschoss)",
    /&lt;x&gt;/.test(Z.zeichnungSvg({ ...w0, anschluss_enden: { links: { text: "verzahnt · SEMBLA-Wand <x>", fuge: null } } }).svg));
}

// --- Bemassung von Oeffnungen (Felix Bauroth, 12/2026) ---------------------------------
// Oeffnungen einheitlich Tuerkis; Hoehe/Bruestung als Kette(n) am LINKEN Rand ausserhalb der
// Gesamthoehe; Ketten teilen sich eine Linie, wenn sich die Oeffnungen in der Hoehe nicht
// ueberlappen; Breite bleibt ueber der Oeffnung.
{
  // Felix 07.12.2026: EIN dunkleres Tuerkis fuer alle Module (Kontrast gegen Weiss >= 3:1);
  // die Staffelung steht seither in Massgrau (das Petrol #0a7f8c lag zu nah am Tuerkis).
  const TK = "#0e9aa7";
  ok("[Oeff] Oeffnungsfarbe ist Tuerkis aus sembla-oeffnung.js, Staffelung in Massgrau",
    Z.FARBE.oeffnung === TK && OEF.OEFFNUNG_FARBE === TK && Z.FARBE.staffel === Z.FARBE.mass);
  {
    const lum = h => { const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255)
      .map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
    const kontrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
    ok("[Oeff] Tuerkis gegen Weiss >= 3:1 (Druck, duenne Linien, kleine Schrift)", kontrast(TK, "#ffffff") >= 3);
    // Unterscheidbar von Massgrau (Staffelung, Gesamtmasse): eigener Farbton, nicht nur heller/dunkler.
    ok("[Oeff] Tuerkis klar von Massgrau der Staffelung unterscheidbar",
      kontrast(TK, Z.FARBE.staffel) >= 1.5 && Z.FARBE.staffel !== "#0a7f8c");
    // Einheitlich in allen Modulen: Modul 5, Lageplan, Geschossplan (ueber sembla-automass.js),
    // Modul 1/2 und die CSS-Legende des Geschossplans (CSS kann nicht importieren).
    const fs = await import("node:fs");
    const datei = f => fs.readFileSync(new URL("../../docs/" + f, import.meta.url), "utf8");
    const LP = await import("../../docs/shared/sembla-lageplan.js");
    const AMM = await import("../../docs/shared/sembla-automass.js");
    ok("[Oeff] Lageplan-Durchbruch, Geschossplan (AM) und Modul 5 nutzen denselben Wert",
      LP.FARBE.durchbruch === TK && AMM.OEFFNUNG_FARBE === TK
      && /oeffnung: OEFFNUNG_FARBE/.test(datei("shared/sembla-montage.js")));
    ok("[Oeff] Lageplan-Legende nennt Tuerkis statt Magenta",
      /Durchbruch \(türkis/.test(JSON.stringify(LP.zusatzLegende({ waende: [{ id: "a", rechteck: {}, durchbrueche: [{}] }] }, {}))));
    ok("[Oeff] Geschossplan: Durchbruch ueber AM.OEFFNUNG_FARBE, Legende im selben Ton",
      /function durchbruchFarbe\(\)\{ return AM\.OEFFNUNG_FARBE; \}/.test(datei("geschossplan.html"))
      && /\.legende i\.durchbruch\{background:#fff;border:1px solid #0e9aa7;/.test(datei("geschossplan.html"))
      && !/DURCHBRUCH_FARBE/.test(datei("geschossplan.html")));
    ok("[Oeff] Modul 1/2: kein altes Tuerkis, Orange oder Petrol mehr fuer Oeffnungen/Staffelung",
      ["wandplanung.html", "wandaufbau.html", "wandaufbau-konfigurator.html", "geschossplan.html",
        "shared/sembla-zeichnung.js", "shared/sembla-lageplan.js", "shared/sembla-montage.js"]
        .every(f => !/#14b8c6|#c2187a/.test(datei(f)))
      && ["wandaufbau.html", "wandaufbau-konfigurator.html"].every(f => (datei(f).match(/#0e9aa7/g) || []).length === 2)
      && /A=OEFFNUNG_FARBE, G='#9aa3ad', STP=C;/.test(datei("wandplanung.html")));
  }
  // Ketten-Zuordnung (rein, Wand-mm)
  const kA = Z.oeffnungsKetten([{ x0: 0, x1: 1, y0: 200, y1: 600 }, { x0: 2, x1: 3, y0: 1000, y1: 1800 }]);
  ok("[Oeff] nicht ueberlappende Oeffnungen teilen eine Kette 0 -> Bruestung -> OK",
    kA.length === 1 && JSON.stringify(kA[0].punkte) === "[0,200,600,1000,1800]");
  const kB = Z.oeffnungsKetten([{ x0: 0, x1: 1, y0: 0, y1: 2000 }, { x0: 2, x1: 3, y0: 1000, y1: 1800 }]);
  ok("[Oeff] ueberlappende Oeffnungen: je eine Kette",
    kB.length === 2 && JSON.stringify(kB[0].punkte) === "[0,2000]" && JSON.stringify(kB[1].punkte) === "[0,1000,1800]");
  const kC = Z.oeffnungsKetten([{ x0: 0, x1: 1, y0: 800, y1: 1800 }, { x0: 5, x1: 6, y0: 800, y1: 1800 }]);
  ok("[Oeff] gleich hohe Oeffnungen teilen eine Kette", kC.length === 1 && kC[0].oeffnungen.length === 2);

  const WO = buildWall("IW-OE", 4000, 2400, [new Opening(2, 8, 0, 10, "tuer"),
    new Opening(12, 18, 5, 9, "fenster"), new Opening(22, 26, 1, 3, "durchbruch")], null, null);
  for (const f of ["a3", "a4"]) {
    const z = Z.zeichnungSvg(WO, { format: f }), svg = z.svg, sc = 1 / z.masstab;
    const X = x => Z.PAD_MM + x * sc, Y = y => Z.PAD_MM + (WO.height_mm - y) * sc;
    const ketten = (svg.match(/<g class="kette" /g) || []).length;
    ok(`[Oeff] ${f}: zwei Ketten (Tuer ueberlappt Fenster und Durchbruch, die teilen sich eine)`,
      ketten === 2 && /data-ketten="2"/.test(svg));
    ok(`[Oeff] ${f}: Blatt um 2 x ${Z.OEFFNUNG_KETTE_MM} mm breiter, Inhalt nach rechts verschoben, passt ins Feld`,
      Math.abs(z.breite_mm - (WO.length_mm * sc + 2 * Z.PAD_MM + 2 * Z.OEFFNUNG_KETTE_MM)) < 1e-6
      && svg.includes(`<g class="rand-links" transform="translate(${2 * Z.OEFFNUNG_KETTE_MM} 0)">`)
      && z.breite_mm <= Z.blattFeld(Z.blattFuer(WO, { format: f })).w + 1e-9
      && z.hoehe_mm <= Z.blattFeld(Z.blattFuer(WO, { format: f })).h + 1e-9);
    // Alle senkrechten Kettenlinien links ausserhalb der Gesamthoehe (x = PAD-7) und innerhalb des Blattes.
    const grp = (/<g class="oeffnung-hoehen"[\s\S]*?<\/g><\/g>/.exec(svg) || [""])[0];
    const vert = [...grp.matchAll(/<line x1="([-\d.]+)" y1="([-\d.]+)" x2="([-\d.]+)" y2="([-\d.]+)" stroke="#0e9aa7" stroke-width="0.3"/g)]
      .map(m => m.slice(1).map(Number)).filter(l => Math.abs(l[0] - l[2]) < 1e-9 && Math.abs(l[1] - l[3]) > 2);
    const xs = [...new Set(vert.map(l => l[0]))].sort((a, b) => b - a);
    ok(`[Oeff] ${f}: Ketten bei PAD-12 und PAD-17, gestaffelt nach aussen, im Blatt`,
      xs.length === 2 && Math.abs(xs[0] - (Z.PAD_MM - 12)) < 1e-9 && Math.abs(xs[1] - (Z.PAD_MM - 17)) < 1e-9
      && xs[1] - 3 > -2 * Z.OEFFNUNG_KETTE_MM);
    const texte = [...grp.matchAll(/>(\d+)<\/text>/g)].map(m => +m[1]);
    ok(`[Oeff] ${f}: Kettenmasse 2000 | 200, 400, 400, 800 (Durchbruch + Fenster)`,
      JSON.stringify(texte.slice().sort((a, b) => a - b)) === "[200,400,400,800,2000]");
    ok(`[Oeff] ${f}: Hilfslinien vom Oeffnungsrand zur Kette (ohne Wandunterkante)`,
      (grp.match(/class="hilfslinie"/g) || []).length === 5
      && new RegExp(`class="hilfslinie" x1="${Z.PAD_MM - 18}" y1="[\\d.]+" x2="${+X(12 * 125).toFixed(3)}"`).test(grp));
    // Keine senkrechte Oeffnungsmasslinie mehr in der Wandflaeche
    const inWand = [...svg.matchAll(/<line x1="([-\d.]+)" y1="[-\d.]+" x2="([-\d.]+)" y2="[-\d.]+" stroke="#0e9aa7" stroke-width="0.3"/g)]
      .some(m => +m[1] === +m[2] && +m[1] > Z.PAD_MM);
    ok(`[Oeff] ${f}: keine Hoehenmasse mehr mitten in der Wand, Breite bleibt ueber der Oeffnung`, !inWand
      && new RegExp(`<line x1="${+X(2 * 125).toFixed(3)}" y1="${+(Y(2000) - 2).toFixed(3)}" x2="${+X(8 * 125).toFixed(3)}"[^>]*stroke="#0e9aa7"`).test(svg));
    ok(`[Oeff] ${f}: Umriss und Beschriftung Tuerkis, kein altes Orange`,
      /stroke="#0e9aa7" stroke-width="[\d.]+" stroke-dasharray="1.6 1.1"/.test(svg) && /fill="#0e9aa7" text-anchor="middle">Fenster</.test(svg)
      && !svg.includes("#c9461c"));
  }
  const W0 = buildWall("IW-OHNE", 4000, 2400, [], null, null), z0 = Z.zeichnungSvg(W0, {});
  ok("[Oeff] ohne Oeffnungen: kein Zusatzrand, keine Kettengruppe",
    !z0.svg.includes("rand-links") && !z0.svg.includes("oeffnung-hoehen")
    && Math.abs(z0.breite_mm - (W0.length_mm / z0.masstab + 2 * Z.PAD_MM)) < 1e-6);
  // Zusammen mit der Wandenden-Beschriftung links ([D-11], Gesamthoehe um WE_MASS_VERSATZ_MM
  // nach aussen): Reihenfolge von der Wand nach aussen Reihennummern -> Beschriftung ->
  // Gesamthoehe -> Oeffnungsketten; Blatt passt weiter ins Feld.
  {
    const WE = { ...WO, anschluss_enden: { links: { text: "Fuge 7,5 mm · Rohbau", fuge: "stoss" } } };
    const z = Z.zeichnungSvg(WE, { format: "a3" }), padL = Z.PAD_MM + Z.WE_MASS_VERSATZ_MM;
    const grp = (/<g class="oeffnung-hoehen"[\s\S]*?<\/g><\/g>/.exec(z.svg) || [""])[0];
    const xs = [...new Set([...grp.matchAll(/<line x1="([-\d.]+)" y1="([-\d.]+)" x2="\1" y2="([-\d.]+)" stroke="#0e9aa7" stroke-width="0.3"/g)]
      .map(m => +m[1]))].sort((a, b) => b - a);
    const gesamt = padL - 7 - Z.WE_MASS_VERSATZ_MM;
    const xt = +(/<text data-seite="links" x="([-\d.]+)"/.exec(z.svg) || [])[1];
    ok("[Oeff]+[D-11] Ketten aussen neben der verschobenen Gesamthoehe, Beschriftung innen",
      xs.length === 2 && Math.abs(xs[0] - (gesamt - 5)) < 1e-9 && Math.abs(xs[1] - (gesamt - 10)) < 1e-9
      && xt > gesamt + 2 && xt < padL - 3
      && Math.abs(z.breite_mm - (WE.length_mm / z.masstab + 2 * Z.PAD_MM + Z.WE_MASS_VERSATZ_MM + 10)) < 1e-6
      && z.breite_mm <= Z.blattFeld(Z.blattFuer(WE)).w + 1e-9);
  }
  ok("[Oeff] Bemassung aus: kein Zusatzrand",
    !Z.zeichnungSvg(WO, { masse: false }).svg.includes("rand-links"));
}

let fail = 0;
for (const [n, c] of checks) { console.log((c ? "  ok  " : "FAIL  ") + n); if (!c) fail++; }
console.log(`\n${checks.length - fail}/${checks.length} ok`);
process.exit(fail ? 1 : 0);
