// Logik-Test des neuen Planlayouts (T6, Felix Bauroth 12.12.2026) —
// docs/shared/sembla-planlayout.js + docs/shared/sembla-planstil.js.
//
// Geprueft wird an einem nachgebauten, anonymen Testgeschoss (planlayout-testprojekt.mjs):
//   * die Blattfolge mit `planlayout: "neu"`: Positionsplan zuerst, je Wand ein Wandmontageplan,
//     dieselben Dateinamen-Angaben wie bisher; ohne Schalter das bisherige Layout unveraendert;
//   * Blattformat: Wandmontageplan 297 mm hoch, Breite waechst mit der Wand, Stueckliste und
//     Schriftfeld bleiben gleich gross; Positionsplan A3 quer;
//   * Inhalte: Schriftfeld mit den Projektinfos, Planinhalt-Texte, Stueckliste = bomZeilen,
//     Achsleiste mit einer Nummer je Rasterachse;
//   * jedes Blatt laesst sich in ein Vektor-PDF uebersetzen (SVG-Teilmenge von sembla-pdfvektor);
//   * EINE Stiltabelle: der Blattbaustein fuehrt keine eigenen Farbwerte, und die alten Bausteine
//     (Modul 7/9, alter Export) haengen nicht an ihr.
//
// Aufruf:  node tests/module/test-planlayout.mjs

import { readFileSync } from "node:fs";
import { buildWall, Opening } from "../../docs/shared/sembla-core.js";
import * as MAPPE from "../../docs/shared/sembla-projektmappe.js";
import * as PDF from "../../docs/shared/sembla-zeichnungspdf.js";
import * as PL from "../../docs/shared/sembla-planlayout.js";
import { PLANSTIL } from "../../docs/shared/sembla-planstil.js";
import { bomZeilen } from "../../docs/shared/sembla-zeichnung.js";
import { semblaBomItems } from "../../docs/shared/sembla-bom.js";
import { testprojekt } from "./planlayout-testprojekt.mjs";
import { anschlussEnden } from "../../docs/shared/sembla-anschluss.js";
import * as KAT from "../../docs/shared/sembla-katalog.js";
import { ANSCHLUSSFUGE } from "../../docs/shared/sembla-automass.js";

const checks = []; const ok = (n, c) => checks.push([n, !!c]);
const text = (s) => [...s.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]
  .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"'));

const T = testprojekt();
T.mappe = MAPPE.setzeKopfdaten(T.mappe, { bauvorhaben: "Neubau Musterhaus\nMusterstraße 5",
  projekt_nr: "P-0000", freigabe: "13.12.2026", datum: "12.12.2026" });

// --- 1) Blattfolge ----------------------------------------------------------
const neu = PDF.blaetterFuerGeschoss({ ...T, planlayout: "neu" });
const alt = PDF.blaetterFuerGeschoss({ ...T });
ok("Blattfolge neu: Positionsplan zuerst, danach je Wand ein Wandmontageplan",
  neu.seiten.length === 6 && neu.seiten[0].art === "lageplan"
  && neu.seiten.slice(1).every((s) => s.art === "wand"));
ok("Blattfolge neu: Wandfolge und Dateinamen-Angaben wie im bisherigen Export",
  JSON.stringify(neu.seiten.map((s) => s.wand || null)) === JSON.stringify(alt.seiten.map((s) => s.wand || null)));
ok("ohne Schalter bleibt das bisherige Layout (Seiteninhalt unveraendert)",
  alt.seiten[1].inhalt === PDF.blaetterFuerGeschoss({ ...T, planlayout: null }).seiten[1].inhalt
  && !/pl-steine/.test(alt.seiten[1].inhalt) && /pl-steine/.test(neu.seiten[1].inhalt));
ok("keine Luecken im Testgeschoss", neu.luecken.length === 0);

// --- 2) Blattformat ----------------------------------------------------------
const w1 = neu.seiten[1];
ok("Wandmontageplan 5250 × 3000 passt auf DIN A3 (420 × 297)",
  w1.papier_mm.w === 420 && w1.papier_mm.h === 297 && w1.rand_mm === 0);
ok("Positionsplan A3 quer", neu.seiten[0].papier_mm.w === 420 && neu.seiten[0].papier_mm.h === 297);

const lang = buildWall("Lang", 9000, 3000, [], null, { rod_lengths_mm: [1050, 820], rod_rest_mm: 100 });
const sLang = PL.wandmontageplanSeite(lang, { name: "Wand_EG-99", nr: 99, geschoss_kuerzel: "EG", kopf: {} });
ok("lange Wand: das Blatt waechst in der Breite, die Hoehe bleibt 297 mm",
  sLang.papier_mm.w > 420 && sLang.papier_mm.h === 297
  && Math.abs(sLang.papier_mm.w - 420 - (9000 - 5250) / 20) < 2 && sLang.warnungen.length === 0);
const xStk = (s) => +(/<text x="([\d.]+)"[^>]*font-weight="700"[^>]*>STÜCKLISTE</.exec(s.inhalt) || [])[1];
ok("lange Wand: Stueckliste bleibt am rechten Rand gleich gross",
  Math.abs((sLang.papier_mm.w - xStk(sLang)) - (420 - xStk(w1))) < 1e-6);
ok("lange Wand: Blattformat im Schriftfeld = tatsaechliches Format",
  text(sLang.inhalt).includes(`A3 verlängert ${sLang.papier_mm.w} × 297 mm`)
  && text(w1.inhalt).includes("DIN A3 420 × 297 mm"));
const hoch = buildWall("Hoch", 2000, 3600, [], null, { rod_lengths_mm: [1050, 820], rod_rest_mm: 100 });
const sHoch = PL.wandmontageplanSeite(hoch, { name: "Wand_EG-98", kopf: {} });
ok("zu hohe Wand: das Blatt wird hoeher statt abgeschnitten, mit Warnung",
  sHoch.papier_mm.h > 297 && sHoch.warnungen.length === 1);

const sEin = PL.wandmontageplanSeite(lang, { name: "Wand_EG-99", kopf: {}, einpassen: true });
ok("Auf A3 einpassen: lange Wand auf DIN A3 mit gerundetem Massstab im Schriftfeld",
  sEin.papier_mm.w === 420 && sEin.papier_mm.h === 297 && sEin.masstab > 20
  && PLANSTIL.ansicht.einpass_masstaebe.includes(sEin.masstab)
  && text(sEin.inhalt).includes(`1:${sEin.masstab}`) && text(sEin.inhalt).includes("DIN A3 420 × 297 mm"));
ok("Auf A3 einpassen: eine Wand, die bei 1:20 passt, bleibt 1:20",
  PL.wandmontageplanSeite(T.elemente[0].wandelement, { kopf: {}, einpassen: true }).masstab === 20);
const neuEin = PDF.blaetterFuerGeschoss({ ...T, planlayout: "neu", einpassen: true });
ok("Auf A3 einpassen reist durch die Blattfolge", neuEin.seiten.slice(1).every((x) => x.papier_mm.w === 420));

// --- 3) Inhalte ----------------------------------------------------------------
const t1 = text(w1.inhalt);
ok("Schriftfeld: Projektinfos aus der Projektmappe",
  t1.includes("Neubau Musterhaus") && t1.includes("Musterstraße 5") && t1.includes("Muster Bauherr GmbH")
  && t1.includes("P-0000") && t1.includes("12.12.2026") && t1.includes("13.12.2026") && t1.includes("XY")
  && t1.includes("A") && t1.includes("1/1") && t1.includes("1:20"));
ok("Schriftfeld: Plantitel, Planinhalt und automatische Plan-Nr.",
  t1.includes("Wand_EG-01") && t1.includes("Wandmontageplan – Ansicht") && t1.includes("EG-01")
  && text(neu.seiten[0].inhalt).includes("Positionsplan – Grundriss")
  && text(neu.seiten[0].inhalt).includes("Positionsplan EG") && text(neu.seiten[0].inhalt).includes("EG-00"));
ok("Kopfzeile: Wand, Masse, Wandart, Blickrichtung",
  t1.includes("Wand_EG-01 • 5250 x 3000mm") && t1.includes("F30; Stoßfugenabdichtung: Einschiebling 8 mm")   // Altwert „abgedichtet“ = 8 mm (21.12.2026)
  && t1.includes("Ansicht: Vorderseite*"));
const W1 = T.elemente[0].wandelement;
const SLZ = PL.stuecklistenZeilen(W1);
// Runde 3 (Felix 13.12.2026): die Zeilen sind die Positionen in Montagereihenfolge; vormontierte
// Teile (Bestandteil einer Stange) stehen nicht noch einmal, nur ihr loser Rest.
const BZ = bomZeilen(W1), BI = semblaBomItems(W1).filter((it) => it.menge > 0);
const ohneBestandteil = BZ.filter((r, i) => !BI[i].bestandteil);
// Runde 4: ohne die Dicht-Gesamtlaenge. Seit 16.12.2026 stehen die Gipsfaserstreifen wieder als
// eigene Zeilen (Baugruppe Abdeckblech umsortiert: Bleche, Streifen, Bohrschraube).
const gleichePos = (a, b) => a.key === b.key && a.mass_mm === b.mass_mm && a.fertigmass_mm === b.fertigmass_mm;
const erwartet = BZ.map((r, i) => ({ r, it: BI[i] }))
  .filter(({ it }) => !it.bestandteil && it.key !== "dicht");
ok("Stueckliste: jede Zeile aus bomZeilen mit ihrer Menge, ohne vormontierte Teile",
  BZ.length === BI.length
  && SLZ.length === erwartet.length + BI.filter((it) => it.bestandteil && it.lose > 0).length
  && erwartet.every(({ r, it }) => SLZ.some((z) => gleichePos(z.item, it) && z.menge === r.menge))
  && SLZ.every((r) => t1.includes(String(r.menge).replace("×", "x"))));
// Runde 4 (Felix 13.12.2026): die Stueckliste schneidet nie ab — jede Zeile steht auf dem Blatt.
ok("Runde 4 Stueckliste: keine Zeile abgeschnitten, kein Verweis auf weitere Positionen",
  SLZ.every((r) => { const l = r.label.replace(/^Deckenanschluss\s*–\s*/, "");
    return t1.includes(l) || t1.some((z) => l.startsWith(z) && z.length > 8); })
  && !t1.some((z) => /weitere Positionen/.test(z)));
ok("Runde 4 Stueckliste: keine Dicht-Gesamtlaenge",
  !SLZ.some((r) => /Gesamtlänge/.test(r.label)));
// Korrektur Stueckliste (Felix 16.12.2026): Gipsfaserstreifen eigene Zeilen mit Laenge und Anzahl;
// in der Baugruppe erst alle Abdeckbleche, dann alle Streifen, dann die Bohrschraube.
{
  const ab = SLZ.filter((r) => /^(Abdeckblech|Gipsfaserstreifen|Bohrschraube)/.test(r.label)).map((r) => r.label);
  const art = (l) => /^Abdeckblech/.test(l) ? 0 : /^Gipsfaserstreifen/.test(l) ? 1 : 2;
  ok("16.12. Stueckliste: Gipsfaserstreifen eigene Zeilen, nicht mehr in der Abdeckblech-Zeile",
    !SLZ.some((r) => /\+\s*\d+\s*Gipsfaser/.test(r.label))
    && SLZ.some((r) => r.label === "Abdeckblech 1.250 mm")
    && SLZ.some((r) => r.label === "Gipsfaserstreifen 1.250 mm" && /\d/.test(String(r.menge))));
  ok("16.12. Stueckliste: Reihenfolge Abdeckbleche, Gipsfaserstreifen, Bohrschraube",
    ab.length >= 3 && ab.every((l, i) => i === 0 || art(ab[i - 1]) <= art(l))
    && art(ab[ab.length - 1]) === 2);
  // Wand mit Sonderzuschnitt (nur 1.250er Bleche). T81 (Felix 16.12.2026): der Sonderzuschnitt
  // wird aus dem naechstgroesseren Standardblech geschnitten und steht als dieses in der Liste.
  const WS = buildWall("Sonder", 2000, 2600, [], null, { blech_lengths_mm: [1250] });
  const zs = PL.stuecklistenZeilen(WS);
  const ls = zs.map((r) => r.label);
  const i = (re) => ls.findIndex((l) => re.test(l));
  const mengeVon = (re) => { const z = zs.find((r) => re.test(r.label)); return z ? parseInt(z.menge, 10) : 0; };
  ok("16.12./T81 Stueckliste Sonderzuschnitt: als 1.250er Abdeckblech, dann Gipsfaserstreifen, dann Bohrschraube",
    WS.base_plate.teile.some((t) => t.art === "sonder") && i(/^(Abdeckblech|Gipsfaserstreifen) Sonderzuschnitt/) < 0
    && mengeVon(/^Abdeckblech 1\.250 mm$/) === WS.base_plate.teile.length
    && mengeVon(/^Gipsfaserstreifen 1\.250 mm$/) === 2 * WS.base_plate.teile.length
    && i(/^Gipsfaserstreifen 1\.250 mm$/) > i(/^Abdeckblech 1\.250 mm$/)
    && i(/^Bohrschraube Gipsfaserstreifen$/) > i(/^Gipsfaserstreifen 1\.250 mm$/));
  const sb = semblaBomItems(WS).find((it) => it.key === "blech_boden_sonder");
  ok("16.12. Stueckliste: Spannblech unten Sonderzuschnitt nur mit Bauteilmass",
    !!sb && ls.includes(`Spannblech unten Sonderzuschnitt ${Math.round(sb.fertigmass_mm).toLocaleString("de-DE")} mm`)
    && !ls.some((l) => /^Spannblech unten.*(Raster|\()/.test(l)));
  // Trennlinien: Baugruppenwechsel hoechstens rahmenstark, sonst die feine Linie ueber volle Breite
  const sv = PL.wandmontageplanSeite(WS, { kopf: {} }).inhalt;
  const breiten = (cls) => [...sv.matchAll(new RegExp(`<g class="${cls}"><line x1="([\\d.]+)"[^>]*x2="([\\d.]+)"[^>]*stroke-width="([\\d.]+)"`, "g"))]
    .map((m) => ({ b: +m[2] - +m[1], sw: +m[3] }));
  const gr = breiten("pl-sl-gruppe"), te = breiten("pl-sl-teil");
  // je Zeile eine Linie darueber, ausser der ersten — plus die unter der Kopfzeile „Deckenanschluss“
  const nZ = ls.length - 1 + (ls.some((l) => /^Deckenanschluss/.test(l)) ? 1 : 0);
  ok("16.12. Trennlinien: Gruppenlinie kraeftiger, aber nicht staerker als der Rahmen",
    PL.SL_LINIE.gruppe > PL.SL_LINIE.teil && PL.SL_LINIE.gruppe <= PLANSTIL.linie.rahmen
    && PL.SL_LINIE.teil === PLANSTIL.linie.fein && gr.length > 0
    && gr.every((g) => g.sw > te[0].sw));
  const pos = (cls) => [...sv.matchAll(new RegExp(`<g class="${cls}"><line x1="([\\d.]+)"[^>]*x2="([\\d.]+)"`, "g"))]
    .map((m) => ({ x1: +m[1], x2: +m[2] }));
  const gp = pos("pl-sl-gruppe"), tp = pos("pl-sl-teil");
  ok("16.12. Trennlinien: zwischen allen Teilen eine Linie, Gruppenlinien ueber die volle Breite",
    gr.length + te.length === nZ && gr.every((l) => Math.abs(l.b - gr[0].b) < 1e-6));
  // Nachkorrektur Felix 16.12.: Teillinien gekuerzt von Textspalte (tx) bis Mengenspalte (mx),
  // auch im Deckenanschluss gleich (kein Einzug).
  ok("16.12. Trennlinien: Teillinien von Textspalte bis Mengenkante, gleich im Deckenanschluss",
    te.length > 0 && tp.every((l) => Math.abs(l.x1 - (gp[0].x1 + PLANSTIL.blatt.sl_text_x)) < 1e-3
      && Math.abs(l.x2 - (gp[0].x2 - PLANSTIL.blatt.sl_menge_rechts)) < 1e-3));
  // T103 (Felix 17.12.2026): Baugruppenlinie wie der Rahmen (Rahmengrau, ~0,18 mm), Teillinie fein
  // grau (~0,09 mm); ueber und unter der Baugruppenlinie je 0,7 mm mehr Luft; „Deckenanschluss“ nicht fett.
  const ly = (cls) => [...sv.matchAll(new RegExp(`<g class="${cls}"><line [^>]*y1="([\\d.]+)"[^>]*stroke="([^"]+)" stroke-width="([\\d.]+)"`, "g"))]
    .map((m) => ({ y: +m[1], f: m[2], sw: +m[3] }));
  const gy = ly("pl-sl-gruppe"), ty = ly("pl-sl-teil"), alle = [...gy, ...ty].map((l) => l.y).sort((a, b) => a - b);
  const B = PLANSTIL.blatt, M0 = B.sl_zeile;
  const txS = gp[0].x1 + B.sl_text_x;   // nur Texte der Stueckliste (Textspalte)
  const tY = [...sv.matchAll(/<text x="([\d.]+)" y="([\d.]+)"/g)].filter((m) => Math.abs(+m[1] - txS) < 0.01).map((m) => +m[2]);
  const nachGruppe = gy.map((g) => Math.min(...tY.filter((y) => y > g.y)) - g.y);
  const vorGruppe = gy.map((g) => g.y - Math.max(...alle.filter((y) => y < g.y - 1e-6)));
  ok("T103 Stueckliste: Gruppenlinie rahmengrau 0,18 mm, Teillinie grau 0,09 mm",
    gy.every((l) => l.f === PLANSTIL.farbe.rahmen && Math.abs(l.sw - 0.176) < 0.005)
    && ty.every((l) => l.f === PLANSTIL.farbe.rahmen && Math.abs(l.sw - 0.088) < 0.005));
  ok("T103 Stueckliste: je 0,7 mm mehr Luft ueber und unter der Baugruppenlinie",
    PL.SL_GRUPPE_LUFT.normal === 0.7 && gy.length > 0
    && nachGruppe.every((d) => Math.abs(d - (0.6 + 0.7 + M0 - 1.6)) < 0.01)
    && vorGruppe.every((d) => d >= M0 + 0.7 - 0.01)
    && /<text [^>]*>Deckenanschluss<\/text>/.test(sv) && !/font-weight="700"[^>]*>Deckenanschluss</.test(sv));
}
// Korrektur Stueckliste (Felix 16.12.2026): Spannblech unten im Plan ohne Klammerzusatz.
ok("16.12. Stueckliste: Spannblech unten nur mit Laenge, Sonderzuschnitt mit Bauteilmass",
  SLZ.some((r) => /^Spannblech unten [\d.]+ mm$/.test(r.label))
  && !SLZ.some((r) => /^Spannblech unten.*\(/.test(r.label))
  && bomZeilen(W1).some((r) => /^Spannblech unten [\d.]+ mm \(Bauteilmaß/.test(r.label)));
ok("Runde 4 Stueckliste: passt normal auf A3, wird eng erst kompakt, sonst waechst das Blatt",
  (() => { const a = PL.stuecklistePlatz(W1, 221.8), b = PL.stuecklistePlatz(W1, 120);
    return !a.kompakt && a.mehr_mm === 0 && b.kompakt && b.mehr_mm > 0; })());
// Runde 4 (Felix 13.12.2026): Kette der Ausgleichsbleche nur bei grossem Massstab; seit 14.12.2026
// bis 1:30 (AUSGLEICH_KETTE_BIS_MASSTAB), ab 1:40 nicht mehr.
ok("Ausgleichsblech-Kette bis 1:30 ja (20/25/30), ab 1:40 (Auf A3 einpassen) nein",
  W1.ausgleichspunkte.length > 0 && PL.AUSGLEICH_KETTE_BIS_MASSTAB === 30
  && [20, 25, 30].every((m) => PL.wandAnsichtSvg(W1, 0, 0, { masstab: m }).includes("pl-ausgleich-kette"))
  && [40, 50].every((m) => !PL.wandAnsichtSvg(W1, 0, 0, { masstab: m }).includes("pl-ausgleich-kette"))
  && sEin.inhalt.includes("pl-ausgleich-kette") === (sEin.masstab <= 30) && sEin.masstab > 20);
// Felix 16.12.2026: Bundmass (steigende Bemassung, DIN 406) statt Kettenmass — EINE Masslinie mit
// Nullpunkt an der linken Kante des ersten unteren Spannblechs, je Platte ein Teilstrich und
// der Abstand ab Nullpunkt; kein eigener Wert am Wandende. T103 (Felix 17.12.2026): Nullpunkt als
// Teilstrich (kein Kreis, keine „0“), Zahlen waagrecht mittig unter dem Strich.
const bundZahlen = (sv) => { const i = sv.indexOf('<g class="pl-ausgleich-kette">');
  const j = i < 0 ? -1 : sv.indexOf("</g>", sv.indexOf('<g class="pl-bund-null">', i)) + 4;
  const g = i < 0 ? "" : sv.slice(i, sv.indexOf("</g>", j) + 4);   // Null-Teilstrich + Kette
  const t = [...g.matchAll(/<text x="([-\d.]+)" y="([-\d.]+)"[^>]*text-anchor="middle">([0-9,]+)<\/text>/g)];
  return { g, z: t.map((m) => m[3]), tx: t.map((m) => +m[1]), ty: t.map((m) => +m[2]) }; };
{
  const w25 = buildWall("B", 2500, 3000, [], null, { rod_lengths_mm: [1050, 820], rod_rest_mm: 100 });
  const bm = PL.ausgleichBundmass(w25), { g, z } = bundZahlen(PL.wandAnsichtSvg(w25, 0, 0, { masstab: 20 }));
  ok("Bundmass Ausgleichsbleche: Nullpunkt Blechkante, je Platte ein senkrechter Wert ab Nullpunkt",
    bm.null_mm === 0 && bm.werte_mm.length === w25.ausgleichspunkte.length
    && bm.werte_mm[0] === 25 && bm.werte_mm[bm.werte_mm.length - 1] === 2475
    && bm.werte_mm.every((v, i) => v === w25.ausgleichspunkte[i].x_mm)
    && JSON.stringify(z) === JSON.stringify(bm.werte_mm.map(String)));
  ok("Bundmass: EINE Masslinie, Null-Teilstrich ohne Kreis und ohne „0“, kein Wert am Wandende",
    !g.includes("<circle") && (g.match(/<g class="pl-bund-null"><line /g) || []).length === 1
    && !z.includes("2500") && !z.includes("0")
    && (g.match(/<line /g) || []).length === 2 + z.length && !g.includes("rotate("));
  // Aussparung am Wandanfang (Felder 0 und 1): das Blech beginnt bei 250 mm — dort liegt der Nullpunkt.
  const wA = buildWall("B", 2500, 3000, [], null, { rod_lengths_mm: [1050, 820], rod_rest_mm: 100,
    base_plate_aussparungen_grid: [0, 1] });
  const bA = PL.ausgleichBundmass(wA);
  ok("Bundmass mit Aussparung am Anfang: Nullpunkt = linke Kante des ersten Spannblechs",
    bA.null_mm === 250 && bA.werte_mm[0] === 25
    && bA.werte_mm.every((v, i) => Math.abs(v - (wA.ausgleichspunkte[i].x_mm - 250)) < 1e-9)
    && /<g class="pl-bund-null"><line x1="12\.5" y1="[-\d.]+" x2="12\.5"/.test(PL.wandAnsichtSvg(wA, 0, 0, { masstab: 20 })));
  // Platz: die senkrechten Zahlen kollidieren nicht mit der Spannblechkette, die Ketten darunter
  // ruecken nach, die Blatthoehe bleibt (3-m-Wand auf A3 bei 1:20).
  const dy = PL.ausgleichBundPlatz(bm), A = PLANSTIL.ansicht;
  const fs = 8 * 25.4 / 72, ende = A.ausgleich_kette_abstand + A.ausgleich_text_luft + 0.72 * fs;
  ok("Bundmass: Spannblechkette, Gesamtlaenge und Achsleiste ruecken nach, Blatt bleibt A3",
    dy > 0 && A.blech_kette_abstand + dy - fs * 0.36 > ende
    && A.achsnr_abstand + dy < PL.ANSICHT_RAND.unten - 3
    && PL.wandmontageplanSeite(w25, { kopf: {} }).papier_mm.h === 297
    && PL.wandmontageplanSeite(W1, { kopf: {} }).papier_mm.h === 297);
  const ohne = PL.wandAnsichtSvg(w25, 0, 0, { masstab: 40 }), mit = PL.wandAnsichtSvg(w25, 0, 0, { masstab: 20 });
  const yAchsnr = (sv) => +(/<g class="pl-achsleiste">[\s\S]*?<text x="[\d.]+" y="([\d.]+)"/.exec(sv) || [])[1];
  ok("Bundmass: ohne Kette (1:40) ruecken die unteren Ketten nicht",
    Math.abs(yAchsnr(ohne) - A.achsnr_abstand) < 1e-6 && Math.abs(yAchsnr(mit) - A.achsnr_abstand - dy) < 1e-6);
  // T103 (Felix 17.12.2026): waagrechte Zahlen mittig unter dem Teilstrich; zwei Platten nur 150 mm
  // auseinander (vierstellig so eng wie 10875/11062 im Referenzprojekt: 187 mm, fuenfstellig) → die
  // zweite Zahl eine Zeile tiefer, gleiche Schrift; keine zwei Zahlen einer Zeile ueberlappen; die
  // Ketten darunter ruecken um eine Zeile weiter nach.
  const eng = { ...w25, ausgleichspunkte: [{ x_mm: 25 }, { x_mm: 1875 }, { x_mm: 2025 }, { x_mm: 2475 }] };
  const be = PL.ausgleichBundmass(eng), ze = PL.ausgleichBundZeilen(be, 20);
  const r = bundZahlen(PL.wandAnsichtSvg(eng, 0, 0, { masstab: 20 }));
  const zl = fs * 1.2, tbx = (t) => t.length * 0.556 * fs;
  const frei = (q) => q.z.every((t, i) => q.z.every((u, k) => k <= i || Math.abs(q.ty[i] - q.ty[k]) > 1e-6
    || Math.abs(q.tx[i] - q.tx[k]) >= (tbx(t) + tbx(u)) / 2 + A.bund_text_abstand - 1e-6));
  ok("T103 Bundmass: enge Zahlen eine Zeile tiefer (gleiche Schrift), sonst eine Zeile, nie Ueberlappung",
    JSON.stringify(ze) === "[0,0,1,0]" && Math.abs(r.ty[2] - r.ty[1] - zl) < 1e-2 && r.ty[0] === r.ty[1]
    && r.tx.every((x, i) => Math.abs(x - be.punkte_mm[i] / 20) < 1e-2) && frei(r)
    && PL.ausgleichBundZeilen(bm, 20).every((v) => v === 0) && frei(bundZahlen(mit))
    && Math.abs(PL.ausgleichBundPlatz(be, 20) - dy - zl) < 0.02
    && new Set(r.g.match(/font-size="[\d.]+"/g)).size === 1);
  ok("T103 Bemassung schwarz (Masslinien und Teilstriche), Teilstriche wie bisher 1 pt",
    PLANSTIL.farbe.mass === "#000000" && !mit.includes('stroke="#46505e" stroke-width="0.18"')
    && /<g class="pl-bund-null"><line [^>]*stroke="#000000" stroke-width="0\.35/.test(mit));
}
const SL = SLZ.map((r) => r.label);
ok("Stueckliste Runde 3: je Stange eine Zeile mit den vormontierten Teilen (Unten/Mitte/Oben)",
  SL.includes("Gewindestange Unten 1.050 mm mit Kopplungsmutter (vormontiert)")
  && SL.includes("Gewindestange Mitte 1.050 mm mit Kopplungsmutter und Mutter (vormontiert)")
  && SL.includes("Gewindestange Oben 820 mm mit Kopplungsmutter (vormontiert)")
  && SL.includes("Spannstück 100 mm")
  && SL.some((l) => /^Gewindestange Oben [\d.]+ mm Sonderzuschnitt mit Kopplungsmutter \(vormontiert\)$/.test(l))
  && !SL.some((l) => /ohne/.test(l)));
ok("Stueckliste Runde 3: vormontierte Teile nicht doppelt, lose Teile (Kopplungsmutter am Spannblech) eigene Zeile",
  !SL.some((l) => /^Kopplungsmutter Stangenstoß|^Mutter Einlegeblech/.test(l))
  && SL.includes("Kopplungsmutter (Spannblech unten)"));
// Felix 16.12.2026: das Einlegeblech ist NICHT vormontiert — eigene Zeile mit voller Menge, in der
// Gruppe der Gewindestangen direkt nach den Gewindestangen-Zeilen; nirgends „vormontiert“.
{
  const iEb = SLZ.findIndex((r) => r.item && r.item.key === "einlegeblech");
  const ebBom = semblaBomItems(W1).find((it) => it.key === "einlegeblech");
  const istStange = (r) => r && r.item && (/^gs_/.test(r.item.key) || r.item.key === "rod_rest");
  ok("Stueckliste 16.12.: Einlegeblech eigene Zeile, volle Menge, direkt nach den Gewindestangen",
    iEb > 0 && SLZ[iEb].label === "Einlegeblech (Zwischenspannpunkt)"
    && ebBom.menge > 0 && SLZ[iEb].item.menge === ebBom.menge
    && SLZ[iEb].menge === bomZeilen(W1).find((r) => /^Einlegeblech/.test(r.label)).menge
    && istStange(SLZ[iEb - 1]) && !SLZ.slice(iEb + 1).some(istStange)
    && SLZ.filter((r) => /Einlegeblech/.test(r.label)).length === 1
    && !SL.some((l) => /Einlegeblech[^)]*vormontiert/.test(l)));
}
// Runde 4 (Felix 13.12.2026, 20:53): „Spannblech unten“ statt „Fuß“ ueberall — Plan und Tool gleich.
ok("Runde 4 Stueckliste: „Spannblech unten“ statt „Fuß“ in Plan und Tool",
  SL.includes("Sechskantschraube M10×25 (Spannblech unten)") && !SL.some((l) => /Fuß|Bodenblech/.test(l))
  && !bomZeilen(W1).some((r) => /Fuß|Bodenblech/.test(r.label))
  && bomZeilen(W1).some((r) => r.label === "Kopplungsmutter (Spannblech unten)"));
const achsNr = [...w1.inhalt.matchAll(/<g class="pl-achsleiste">([\s\S]*?)<\/g>/g)][0][1];
ok("Achsleiste: eine Nummer je Rasterachse (1 … N)",
  text(achsNr).length === W1.N_grid && text(achsNr)[0] === "1" && text(achsNr)[W1.N_grid - 1] === String(W1.N_grid));
ok("Wandenden: Fugen und angrenzendes Bauteil (K4: Rohbau benannt), Verzahnung mit Partnerwand",
  t1.includes("Fuge 15mm") && t1.includes("Fuge 7,5mm") && t1.includes("ANGRENZENDES BAUTEIL: ROHBAU")
  && t1.includes("Verzahnung Wand_EG-02"));
ok("Hinweise: Nenn-Vorspannung aus dem Wandelement", t1.includes("Nenn-Vorspannung 20 kN."));
{ // T102: feste Planungsangabe hat Vorrang vor force_kN; ohne sie bleibt force_kN
  const w = { prestress: { force_kN: 20 } };
  ok("T102 Vorspannungszeile: ohne nennvorspannung_kN gilt force_kN", PL.vorspannungZeile(w) === "Nenn-Vorspannung 20 kN.");
  ok("T102 Vorspannungszeile: nennvorspannung_kN hat Vorrang", PL.vorspannungZeile({ ...w, nennvorspannung_kN: 35 }) === "Nenn-Vorspannung 35 kN.");
  ok("T102 Vorspannungszeile: ungueltiger Wert faellt auf force_kN zurueck", PL.vorspannungZeile({ ...w, nennvorspannung_kN: 0 }) === "Nenn-Vorspannung 20 kN.");
}
const pp = neu.seiten[0].inhalt;
ok("Positionsplan: je verorteter Wand eine Nummernblase (F30 schwarz)",
  ["01", "02", "03", "04", "05"].every((n) => text(pp).includes(n))
  && (pp.match(new RegExp(`fill="${PLANSTIL.farbe.pp_blase}" stroke`, "g")) || []).length >= 3);

// --- 3b) Korrekturrunde 1 (Felix Bauroth 13.12.2026) ---------------------------------
const breiteVon = (svg, farbe) => [...svg.matchAll(new RegExp(`<rect [^>]*width="([\\d.]+)"[^>]*fill="${farbe}"`, "g"))]
  .map((m) => +m[1]);
const spB20 = breiteVon(PL.wandAnsichtSvg(lang, 0, 0, { masstab: 20 }), PLANSTIL.farbe.spannplatte);
const spB40 = breiteVon(PL.wandAnsichtSvg(lang, 0, 0, { masstab: 40 }), PLANSTIL.farbe.spannplatte);
ok("K1 Skalierung: Spannplatte in Zeichnungsmass — bei 1:40 halb so breit wie bei 1:20",
  spB20.length && spB40.length && Math.abs(spB20[0] - PLANSTIL.bauteil.spannplatte_b / 20) < 1e-3
  && Math.abs(spB40[0] - spB20[0] / 2) < 1e-3);
const strich = (svg) => +(/<g class="pl-stangen"><line [^>]*stroke-width="([\d.]+)"/.exec(svg) || [])[1];
ok("K1 Skalierung: Gewindestange skaliert mit, Schrift (Achsnummern) bleibt Blattgroesse",
  Math.abs(strich(sEin.inhalt) - PLANSTIL.bauteil.stange_b / sEin.masstab) < 1e-3
  && /font-size="2.117"[^>]*>1</.test(sEin.inhalt.split('class="pl-achsleiste"')[1] || ""));
ok("K1 Kopf: Deckenanschluss-Kasten nur Umriss — das Spannstueck bleibt sichtbar wie an jeder Achse",
  /<rect [^>]*fill="none" stroke="#000000"/.test(w1.inhalt) && !/fill="#ffffff" stroke="#000000" stroke-width="0.176"/.test(w1.inhalt));
ok("K1 Plan-Nr. = Wandnummer ohne „Wand“", PL.planNummer({}, "EG", 1, "Wand_EG-01") === "EG-01"
  && PL.planNummer({}, "OG", 12, "Wand_OG-12") === "OG-12" && PL.planNummer({}, "EG", null) === "EG-00");
ok("K2 Wandart: immer „Stoßfugenabdichtung: keine|Einschiebling 8 mm|Vlies-Einschiebling“, kein Schallschutzfeld",
  PL.wandart({ brandklasse: "F30", abdichtung: "einschiebling_8" }) === "F30; Stoßfugenabdichtung: Einschiebling 8 mm"
  && PL.wandart({ brandklasse: "F30", abdichtung: "abgedichtet" }) === "F30; Stoßfugenabdichtung: Einschiebling 8 mm"
  && PL.wandart({ abdichtung: "vlies", schallschutz: true }) === "Stoßfugenabdichtung: Vlies-Einschiebling"
  && PL.wandart({ brandklasse: "F30", abdichtung: "nicht_abgedichtet" }) === "F30; Stoßfugenabdichtung: keine"
  && PL.wandart({}) === "Stoßfugenabdichtung: keine");
{
  // Achsleiste: ○ nur, wo Bodenblech liegt (Wand 2: Aussparung an der Verzahnung, Raster 0)
  const W2 = T.elemente[1].wandelement;
  const leiste = /<g class="pl-achsleiste">([\s\S]*?)<\/g>/.exec(neu.seiten[2].inhalt)[1];
  const kreise = (leiste.match(/<circle /g) || []).length;
  const spann = new Set((W2.tension_columns || []).map((c) => c.k));
  let erwartet = 0;
  const { bodenblechAussparungen } = await import("../../docs/shared/sembla-montage.js");
  const aus = bodenblechAussparungen(W2);
  let mitBlech = 0;
  for (let k = 0; k < W2.N_grid; k++) if (!aus.some((a) => k >= a.g0 && k < a.g1)) { mitBlech++; if (!spann.has(k)) erwartet++; }
  ok("K2 Achsleiste: je Loch des Spannblechs eine Nummer 1…N, ○ nur auf Spannblech unten",
    kreise === erwartet && text(leiste).join(",") === Array.from({ length: mitBlech }, (_, i) => i + 1).join(","));
  const L2 = PL.achsleisteLoecher(W2);
  ok("K2 Achsleiste: erstes Loch 61,5 mm ab Kante des Spannblechs, dann alle 125 mm",
    Math.abs(L2[0].x_mm - (125 + 1 + 61.5)) < 1e-6 && L2.slice(1).every((l, i) => Math.abs(l.x_mm - L2[i].x_mm - 125) < 1e-6 || l.x_mm - L2[i].x_mm > 125));
}

// --- 3c) Korrekturrunde 2 (Felix Bauroth 13.12.2026) ---------------------------------
ok("K2 Gewindestangen: keine weisse Stosslinie, Spannstueck vor Spannplatte und Deckenanschluss",
  !/stroke="#ffffff" stroke-width="0.13"/.test(w1.inhalt)
  && w1.inhalt.indexOf('class="pl-spannstueck"') > w1.inhalt.indexOf('class="pl-platten"')
  && /fill="none" stroke="#000000"/.test(w1.inhalt.slice(w1.inhalt.indexOf('class="pl-platten"'),
    w1.inhalt.indexOf('class="pl-spannstueck"'))));
ok("T132 Winkel Seitenanschluss: rot gezeichnet (2 am Ende mit Brandschutzfuge), kein Legendeneintrag, in der Stueckliste",
  /pl-seitenanschluss/.test(w1.inhalt) && (w1.inhalt.match(/stroke="#c00000"/g) || []).length >= 3
  && t1.filter((z) => z === "Winkel Seitenanschluss").length === 1);
ok("K2 Kette der Ausgleichsbleche", /pl-ausgleich-kette/.test(w1.inhalt));
ok("K2 Ueberschriften „Zeichenerklärung“/„Hinweise“ in beiden Plaenen",
  ["Zeichenerklärung", "Hinweise"].every((h) => t1.includes(h) && text(neu.seiten[0].inhalt).includes(h)));
ok("K2 Positionsplan: Legende „Verzahnter Stoß“, „Nicht für Einmaß verwenden!“ fett",
  text(neu.seiten[0].inhalt).includes("Verzahnter Stoß") && !text(neu.seiten[0].inhalt).some((z) => /Verzahnung$/.test(z))
  && /font-weight="700">Nicht für Einmaß verwenden!</.test(neu.seiten[0].inhalt));
{
  const R = (x0, x1, y0, y1) => ({ x_min: x0, x_max: x1, y_min: y0, y_max: y1 });
  const T_ = PL.verzahnungsMarke(R(0, 5000, 0, 250), R(2000, 2250, 0, 3000));
  const L_ = PL.verzahnungsMarke(R(0, 5000, 0, 250), R(4750, 5000, 0, 3000));
  ok("K2 Verzahnungsmarke folgt der Geometrie: T-Stoss → T (Feld + 3 Schenkel), Ecke → L (Feld + 2)",
    T_.length === 4 && L_.length === 3 && PL.verzahnungsMarke(R(0, 1, 0, 1), R(5, 6, 5, 6)).length === 0);
}
{
  // [A-33] geteilte Spannachse: die Partnerwand zeigt sie nur angedeutet
  const W2 = T.elemente[1].wandelement;
  const sicht = { ...W2, tension_columns: W2.tension_columns.filter((c) => c.k !== 0),
    angedeutete_achsen: [{ k: 0, x_mm: 62.5, z0_mm: 0, z1_mm: 3000 }] };
  const sv = PL.wandAnsichtSvg(sicht, 0, 300);
  ok("K2 [A-33] geteilte Spannachse in der Partnerwand nur angedeutet (gestrichelt)",
    /class="pl-angedeutet"[\s\S]*stroke-dasharray/.test(sv));
}

// --- K3 (Felix Bauroth 14.12.2026) --------------------------------------------------------
{
  const GR = PLANSTIL.farbe.geteilt;
  const W2 = T.elemente[1].wandelement;
  const basis = { ...W2, tension_columns: W2.tension_columns.filter((c) => c.k !== 0) };
  const mit = PL.wandAnsichtSvg({ ...basis, angedeutete_achsen: [{ k: 0, x_mm: 62.5, z0_mm: 0, z1_mm: 3000, decke: true }] }, 0, 300);
  const ohne = PL.wandAnsichtSvg({ ...basis, angedeutete_achsen: [{ k: 0, x_mm: 62.5, z0_mm: 0, z1_mm: 3000 }] }, 0, 300);
  const g = (sv) => (sv.match(/<g class="pl-angedeutet">([\s\S]*?)<\/g>/) || [])[1] || "";
  ok("K3 geteilte Achse: graue Spannplatte oben, Deckenanschluss grau nur mit `decke`",
    g(ohne).includes(`fill="${GR}"`) && !g(ohne).includes(`stroke="${GR}"`) && g(mit).includes(`stroke="${GR}"`));
  // Linie endet auf Hoehe Oberkante Spannstueck (wie regulaere Achse)
  const sc = 1 / 20, zTop = 3000 + PLANSTIL.bauteil.spannplatte_h + PLANSTIL.bauteil.spannstueck_ueber;
  const y2 = Number((g(ohne).match(/class="achse-angedeutet"[^>]*y2="([-\d.]+)"/) || [])[1]);
  ok("K3 geteilte Achse endet auf Hoehe der regulaeren Achsen (Oberkante Spannstueck)",
    Math.abs(y2 - (300 - zTop * sc)) < 0.01);
  ok("K3 keine Verzahnungs-Mittellinie unter der angedeuteten Achse (ein sauberes Strichmuster)",
    !ohne.includes(`stroke-dasharray="${PLANSTIL.strich.verzahnung_mitte}"`));
}
{
  const e = { fuge: "stoss", bauteil: "sembla", partner_name: "Wand_EG-41", text: "Fuge 7,5 mm · SEMBLA-Wand Wand_EG-41" };
  ok("K3 angrenzende SEMBLA-Wand: nur ihr Name", PL.bauteilKurz(e) === "Wand_EG-41"
    && PL.bauteilKurz({ bauteil: "rohbau", text: "Fuge 7,5 mm · Rohbau" }) === "Rohbau"
    && PL.bauteilKurz({ bauteil: "tuer", text: "Fuge 7,5 mm · Tür" }) === "Tür");
  const w = buildWall("x", 2000, 2000, [], null, { rod_lengths_mm: [1050, 820], rod_rest_mm: 100 });
  const sv = PL.wandAnsichtSvg({ ...w, anschluss_enden: { links: null, rechts: e } }, 0, 300);
  ok("K3 „ANGRENZENDES BAUTEIL: WAND_EG-41“ ohne „SEMBLA-WAND“",
    text(sv).includes("ANGRENZENDES BAUTEIL: WAND_EG-41") && !text(sv).some((z) => /SEMBLA-WAND/.test(z)));
}
{
  // K4 (Felix 14.12.2026): alle Anschlussarten aus Modul 1 an den Wandenden beschriftet
  const w = buildWall("x", 2000, 2000, [], null, { rod_lengths_mm: [1050, 820], rod_rest_mm: 100 });
  const fall = (bauteile, fugen) => {
    const ae = anschlussEnden({ ...w, anschlussbauteile: bauteile, anschlussfugen: fugen }, null);
    return text(PL.wandAnsichtSvg({ ...w, anschluss_enden: ae }, 0, 300));
  };
  const t1 = fall({ links: "rohbau", rechts: "frei" }, { links: "stoss" });
  ok("K4 Rohbau mit Fuge → „ANGRENZENDES BAUTEIL: ROHBAU“, frei → „FREIES WANDENDE“",
    t1.includes("ANGRENZENDES BAUTEIL: ROHBAU") && t1.includes("FREIES WANDENDE") && t1.includes("Fuge 7,5mm"));
  const t2 = fall({ links: "rohbau", rechts: "tuer" }, {});
  ok("K4 Rohbau/Tür ohne Fuge: ausdrückliche Angabe gilt im Plan (nicht „freies Wandende“)",
    t2.includes("ANGRENZENDES BAUTEIL: ROHBAU") && t2.includes("ANGRENZENDES BAUTEIL: TÜR") && !t2.includes("FREIES WANDENDE"));
  const t3 = fall({ rechts: "sembla" }, { links: "brandschutz" });
  ok("K4 nur Fuge → „ANGRENZENDES BAUTEIL“, SEMBLA-Wand ohne Nummer → „…: SEMBLA-WAND“",
    t3.includes("ANGRENZENDES BAUTEIL") && t3.includes("ANGRENZENDES BAUTEIL: SEMBLA-WAND") && t3.includes("Fuge 15mm"));
  const t4 = fall({}, {});
  ok("K4 keine Angabe → keine Wandenden-Beschriftung (Altbestand)",
    !t4.some((z) => /ANGRENZENDES|FREIES/.test(z)));
  ok("K4 wandendeText deckt alle Bauteile ab",
    PL.wandendeText({ bauteil: "frei" }) === "FREIES WANDENDE"
    && PL.wandendeText({ bauteil: "rohbau", text: "Rohbau" }) === "ANGRENZENDES BAUTEIL: ROHBAU"
    && PL.wandendeText({ bauteil: "sembla", verzahnt: true, partner_name: "Wand_EG-07" }) === "ANGRENZENDES BAUTEIL: WAND_EG-07"
    && PL.wandendeText(null) === "");
}
{
  const fs = 2.82;   // 8 pt in Papier-mm
  // Fall Screenshot 3: Verzahnung (Fahne nach rechts) knapp links der Fuge am rechten Ende (Fahne nach links)
  const lay = PL.kopfLayout([{ x: 100, dir: -1, text: "Fuge 7,5mm" }, { x: 96, dir: 1, text: "Verzahnung Wand_EG-41" }], fs);
  const vz = lay.find((k) => /Verz/.test(k.text)), fu = lay.find((k) => /Fuge/.test(k.text));
  ok("K3 Kopfbeschriftungen: bei Kollision zeigt die Verzahnung nach links, die Fuge nach rechts",
    vz.dir === -1 && fu.dir === 1 && vz.zeile === 0 && fu.zeile === 0 && vz.x1 < fu.x0);
  const frei = PL.kopfLayout([{ x: 0, dir: 1, text: "Fuge 7,5mm" }, { x: 200, dir: -1, text: "Fuge 7,5mm" }], fs);
  ok("K3 Kopfbeschriftungen ohne Kollision bleiben, wie sie sind", frei[0].dir === 1 && frei[1].dir === -1);
  const drei = PL.kopfLayout([{ x: 50, dir: 1, text: "Verzahnung Wand_EG-01" }, { x: 52, dir: 1, text: "Verzahnung Wand_EG-02" },
    { x: 54, dir: 1, text: "Verzahnung Wand_EG-03" }], fs);
  const ueber = drei.some((a, i) => drei.some((b, j) => i < j && a.zeile === b.zeile && a.x0 < b.x1 && b.x0 < a.x1));
  ok("K3 Kopfbeschriftungen ueberlappen nie (notfalls eine Zeile hoeher)", !ueber);
}
{
  const PS = { rod_lengths_mm: [1050, 820], rod_rest_mm: 100 };
  const agl = buildWall("AGL", 3000, 2570, [], null, PS, [], null, true);
  const sv = PL.wandAnsichtSvg(agl, 0, 300);
  ok("K3 Ausgleichslage ganz schraffiert, leicht deckend", /class="pl-ausgleichslage"><line stroke-opacity="0\.\d+"/.test(sv));
  ok("K3 Hoehenkette unterteilt: Rest 2400 + Ausgleichslage 170 (zusaetzlich zur Gesamthoehe)",
    /class="pl-ausgleichslage-kette"/.test(sv) && text(sv).includes("2400") && text(sv).includes("170") && text(sv).includes("2570"));
  const normal = PL.wandAnsichtSvg(buildWall("N", 3000, 2600, [], null, PS), 0, 300);
  ok("K3 ohne Ausgleichslage: keine Schraffur, keine Zusatzkette", !/pl-ausgleichslage/.test(normal));
}
{
  // K5 (Felix 14.12.2026): Ausgleichslage schwarz, Stueckliste in mm, Kimmsteine, keine Fuge an Verzahnungen
  const PS = { rod_lengths_mm: [1050, 820], rod_rest_mm: 100 };
  // mit Tuer: Kimmsteine i3 UND i2 in der Ausgleichslage
  const agl = buildWall("AGL", 3000, 2570, [new Opening(4, 11, 0, 11, "tuer")], null, PS, [], null, true);
  ok("K5 Ausgleichslage schwarz schraffiert, leicht deckend",
    PLANSTIL.farbe.ausgleichslage === "#000000" && PLANSTIL.ansicht.ausgleichslage_deckung < 0.5
    && /class="pl-ausgleichslage"><line stroke-opacity="0\.\d+"[^>]*stroke="#000000"/.test(PL.wandAnsichtSvg(agl, 0, 300)));
  const zl = PL.stuecklistenZeilen(agl).map((r) => r.label);
  ok("K5 Stueckliste: alle Laengen in mm, keine cm",
    zl.every((l) => !/\d\s*cm\b/.test(l)) && zl.includes("Stein i3 (375 mm)") && zl.includes("Stein i2 (250 mm)")
    && zl.includes("Spannstück 100 mm") && zl.some((l) => /^Gewindestange Unten 1\.050 mm/.test(l)));
  // K7 (Felix 16.12.2026): ohne exakt passenden Kimmstein ist es ein Zuschnitt — „Kimmstein i3 –
  // Zuschnitt auf 170 mm“ (Produkt + Sondermass) statt „Kimmstein i3 (Höhe 170 mm)“.
  ok("K5/K7 Ausgleichslage-Steine heissen Kimmstein mit Zuschnittmass, ohne Pruefhinweis",
    zl.includes("Kimmstein i3 – Zuschnitt auf 170 mm") && zl.includes("Kimmstein i2 – Zuschnitt auf 170 mm")
    && !zl.some((l) => /Ausgleichsstein|Kimmstein . Sonderzuschnitt|geringe Höhe|Fertigmaß/.test(l)));
  ok("K5 kimmsteinZeile nur fuer Kimmsteine",
    PL.kimmsteinZeile({ key: "ausgl_i3", mass_mm: 155, fertigmass_mm: 155 }) === "Kimmstein i3 (Höhe 155 mm)"
    && PL.kimmsteinZeile({ key: "i3" }) === null);
  // K6: Katalogname statt eigenem Text — die Plan-Zeile folgt dem Rollenlabel, Tool/Modul 4 ebenso
  ok("K6 Kimmstein: Katalogname der Rolle in Plan und Tool-Stueckliste",
    KAT.rolle("ausgl_i3").label === "Kimmstein i3" && KAT.rolle("ausgl_i2").label === "Kimmstein i2"
    && KAT.rolle("ausgl_i3_sonder").label === "Kimmstein i3 – Sonderzuschnitt"
    && PL.kimmsteinZeile({ key: "ausgl_i2_sonder", mass_mm: 90, fertigmass_mm: 90 }) === "Kimmstein i2 – Zuschnitt auf 90 mm"
    && semblaBomItems(agl).filter((it) => /^ausgl_i[23](_sonder)?$/.test(it.key)).every((it) => it.label === PL.kimmsteinZeile(it)));
  // K7 (Felix 16.12.2026): Tool, Modul 4 und Plan nennen den Zuschnitt gleich; der Pruefhinweis
  // [G-18] steht unveraendert am Wandelement (Wortlaut des Rechenkerns, Pruefvermerke bleiben gueltig).
  ok("K7 Sonderzuschnitt: „Kimmstein i3 – Zuschnitt auf 170 mm“ in BOM und Plan, Pruefhinweis am Wandelement", (() => {
    const it = semblaBomItems(agl).find((x) => x.key === "ausgl_i3_sonder");
    const v = (agl.validation || {}).ausgleich_sonderzuschnitte || [];
    return it && it.label === "Kimmstein i3 – Zuschnitt auf 170 mm" && it.fertigmass_mm === 170
      && it.art === "sonder" && PL.kimmsteinZeile(it) === it.label
      && v.some((h) => h.text === "Kimmstein i3 Sonderzuschnitt 170 mm – geringe Höhe/konstruktive Ausführung prüfen");
  })());
  const sAgl = PL.wandmontageplanSeite(agl, { name: "Wand_EG-07", kopf: {} }).inhalt;
  ok("K5 Kimmstein-Icon: Stein-Icon mit Schraffur der Ausgleichslage",
    (sAgl.match(/class="pl-sl-kimmstein"/g) || []).length === 2);
  // Verzahnung am rechten Ende mit eingetragener Fuge: keine Fuge im Plan
  const vz = buildWall("VZ", 3125, 3000, [], null, PS, [], [{ g0: 24, g1: 25, start_parity: 0 }]);
  const ae = anschlussEnden({ ...vz, anschlussbauteile: { links: "rohbau" }, anschlussfugen: { links: "stoss", rechts: "stoss" } }, null);
  const tv = text(PL.wandAnsichtSvg({ ...vz, anschlussfugen: { links: "stoss", rechts: "stoss" }, anschluss_enden: ae }, 0, 300));
  ok("K5 keine Fuge am verzahnten Ende, am anderen Ende bleibt sie",
    tv.filter((z) => z === "Fuge 7,5mm").length === 1 && tv.includes("ANGRENZENDES BAUTEIL: ROHBAU"));
  const tv2 = text(PL.wandAnsichtSvg({ ...vz, anschlussfugen: { rechts: "stoss" } }, 0, 300));
  ok("K5 keine Fuge am verzahnten Ende auch ohne anschluss_enden", !tv2.includes("Fuge 7,5mm"));
}
{
  // Logo im Plankopf: nur ein PNG/JPEG-Data-URL, im Feld Planverfasser; ohne Logo wie bisher
  const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  const mitL = PDF.blaetterFuerGeschoss({ ...T, planlayout: "neu", logo: png });
  ok("K3 Logo im Plankopf beider Plaene", mitL.seiten.every((s) => s.inhalt.includes('class="pl-logo"')));
  ok("K3 ohne Logo: kein Bild im Plankopf", neu.seiten.every((s) => !s.inhalt.includes("pl-logo")));
  let fehlerL = "";
  for (const s of mitL.seiten.slice(0, 2)) {
    try { const v = PDF.blattPdfInhalt(s); if (v.nicht_darstellbar.length) fehlerL = v.nicht_darstellbar.join(); } catch (e) { fehlerL = e.message; }
  }
  ok("K3 Blatt mit Logo laesst sich ins Vektor-PDF uebersetzen" + (fehlerL ? " — " + fehlerL : ""), !fehlerL);
}

// --- 4) Vektor-PDF ------------------------------------------------------------------
let pdfOk = true, fehler = "";
for (const s of [...neu.seiten, sLang, sHoch, sEin]) {
  try { const v = PDF.blattPdfInhalt(s); if (!v.inhalt || v.nicht_darstellbar.length) { pdfOk = false; fehler = s.titel + " " + v.nicht_darstellbar; } }
  catch (e) { pdfOk = false; fehler = s.titel + ": " + e.message; }
}
ok("jedes neue Blatt laesst sich ins Vektor-PDF uebersetzen (ohne Ersatzzeichen)" + (fehler ? ` — ${fehler}` : ""), pdfOk);
const dateien = await PDF.pdfDateien({ dateien: [{ name: "EG", datei: "x.pdf", seiten: neu.seiten }] }, { dekodiere: null });
const kopfPdf = new TextDecoder("latin1").decode(dateien[0].data.slice(0, 8));
ok("pdfDateien schreibt eine PDF mit allen Seiten", kopfPdf.startsWith("%PDF-") && dateien[0].seiten.length === 6);

// --- 5) Eine Stiltabelle, nur fuer die neuen Blaetter ------------------------------------
const src = (f) => readFileSync(new URL(`../../docs/shared/${f}`, import.meta.url), "utf8");
ok("der Blattbaustein fuehrt keine eigenen Farbwerte (alles aus sembla-planstil.js)",
  !/#[0-9a-fA-F]{6}\b/.test(src("sembla-planlayout.js")));
ok("Modul 7/9 und der bisherige Export haengen nicht an der neuen Stiltabelle",
  !/sembla-planstil/.test(src("sembla-zeichnung.js")) && !/sembla-planstil/.test(src("sembla-lageplan.js"))
  && !/sembla-planstil/.test(src("sembla-montage.js")));
ok("Kopfdaten: die neuen Projektinfos sind zulaessige Felder der Projektmappe",
  ["bauvorhaben", "projekt_nr", "freigabe", "datum"].every((k) => MAPPE.KOPFDATEN_FELDER.includes(k))
  && MAPPE.kopfdaten(T.mappe).projekt_nr === "P-0000");

// --- T106 (Felix Bauroth 18.12.2026): Anschlussfugen und Legende im Positionsplan --------------
{
  const FA = ANSCHLUSSFUGE;
  const mit = (af) => PDF.blaetterFuerGeschoss({ ...T, planlayout: "neu",
    elemente: T.elemente.map((e) => e.id !== "w1" ? e : { ...e, wandelement: { ...e.wandelement, anschlussfugen: af } }) }).seiten[0].inhalt;
  const fugen = (svg) => [...svg.matchAll(/class="ppfuge" data-wand="(\w+)" data-fuge="(\w+)" data-fugentyp="(\w+)"/g)]
    .map((m) => `${m[1]}:${m[2]}:${m[3]}`);
  const beide = mit({ links: "brandschutz", rechts: "stoss" });
  ok("T106 Fugen: Flaeche je Wandende, Farben aus ANSCHLUSSFUGE (rot/blau)",
    JSON.stringify(fugen(beide)) === JSON.stringify(["w1:links:brandschutz", "w1:rechts:stoss"])
    && beide.includes(`fill="${FA.brandschutz.farbe}"`) && beide.includes(`fill="${FA.stoss.farbe}"`));
  const rects = (svg) => [...svg.matchAll(/<g class="ppfuge"[^>]*><rect x="([\d.-]+)" y="([\d.-]+)" width="([\d.]+)" height="([\d.]+)"/g)]
    .map((m) => ({ x: +m[1], y: +m[2], w: +m[3], h: +m[4] }));
  const rr = rects(beide);
  ok("T106 v3 Fugen (freie Enden): beide gleich gross, 0,4 mm + halbe Kontur tief (Vorlage Felix: 0,465)",
    rr.length === 2 && rr.every((r) => Math.abs(r.w - 0.465) < 1e-6) && Math.abs(rr[0].h - rr[1].h) < 1e-6);
  // Geometrie: T-Stoss (Wand a laeuft durch, Wand b stoesst von unten an, ueberlappt a)
  const rect = (x0, y0, x1, y1) => ({ x_min: x0, y_min: y0, x_max: x1, y_max: y1 });
  const dt = { geschoss: { name: "EG" }, verzahnungen: [], waende: [
    { id: "a", nr: 1, richtung: "x", rechteck: rect(0, 0, 4000, 100), fugen: { links: "stoss", rechts: null } },
    { id: "b", nr: 2, richtung: "y", rechteck: rect(1950, 0, 2050, 3000), fugen: { links: "stoss", rechts: "brandschutz" } },
    { id: "c", nr: 3, richtung: "y", rechteck: rect(3000, 100, 3100, 2000), fugen: { links: "stoss", rechts: null } },
  ] };
  const svgT = PL.positionsplanSeite(dt, {}).inhalt;
  const gf = (id, ende) => rects(svgT)[["a:links", "b:links", "b:rechts", "c:links"].indexOf(`${id}:${ende}`)];
  const fb = gf("b", "links"), fa = gf("a", "links"), fc = gf("c", "links");
  // Wand b (y-Richtung, links = y_min=0): ueberlappt Wand a (y 0..100) → Streifen beginnt an a's Unterkante (y=100)
  // Papiermassstab m: Quer-/Laengsmasse aus dem Blatt ableiten
  ok("T106 v3 T-Stoss: Streifen von Wand b liegt nicht auf der durchlaufenden Wand a",
    fb && fc && fb.h === 0.4 && Math.abs(fa.w - 0.465) < 1e-6);
  const waerea = [...svgT.matchAll(/<rect x="([\d.-]+)" y="([\d.-]+)" width="([\d.]+)" height="([\d.]+)" fill="#d7dbe0"/g)].map((m) => ({ x: +m[1], y: +m[2], w: +m[3], h: +m[4] }));
  const wa = waerea[0];
  ok("T106 v3 T-Stoss: b-Streifen beginnt an der Unterkante von a (kein Ueberstand auf a), c stoesst an",
    Math.abs(fb.y - (wa.y + wa.h)) < 0.01 && Math.abs(fc.y - (wa.y + wa.h)) < 0.01);
  ok("T106 v3 freies Wandende: Streifen deckt die Stirnkontur (reicht 0,065 mm ueber die Wandkante hinaus), Breite = Dicke + Kontur",
    Math.abs(fa.x - (wa.x - 0.065)) < 0.01 && Math.abs(fa.h - (wa.h + 0.13)) < 0.01);
  ok("T106 v3 Strichstaerken: Kontur 0,13 mm, F30-Schraffur 0,06 mm grau",
    svgT.includes('stroke-width="0.13"') && !svgT.includes('stroke-width="0.18"'));
  const f30 = PL.positionsplanSeite({ ...dt, waende: dt.waende.map((w) => w.id === "a" ? { ...w, brandklasse: "F30" } : w) }, {}).inhalt;
  ok("T106 v3 F30-Schraffur: 0,06 mm, grau statt schwarz",
    /<line [^>]*stroke="#8c8c8c" stroke-width="0.06"/.test(f30) || /stroke="#8c8c8c"[^>]*stroke-width="0.06"/.test(f30));
  ok("T106 Legende: zweite Spalte „Brandschutzfuge (15 mm)“ und „Stoßfuge (7,5 mm)“",
    text(beide).includes("Brandschutzfuge (15 mm)") && text(beide).includes("Stoßfuge (7,5 mm)")
    && (beide.match(/class="ppfuge-legende"/g) || []).length === 2);
  const nurStoss = mit({ links: "stoss", rechts: "stoss" });
  ok("T106 Legende: nur vorkommende Arten (nur Stossfuge)",
    text(nurStoss).includes("Stoßfuge (7,5 mm)") && !text(nurStoss).includes("Brandschutzfuge (15 mm)"));
  const keine = mit({ links: "keine", rechts: "keine" });
  const ohne = PDF.blaetterFuerGeschoss({ ...T, planlayout: "neu",
    elemente: T.elemente.map((e) => e.id !== "w1" ? e : { ...e, wandelement: { ...e.wandelement, anschlussfugen: undefined } }) }).seiten[0].inhalt;
  ok("T106 ohne Fugen: keine Flaechen, keine Legendeneintraege, Blatt gleich wie ohne Angabe",
    fugen(keine).length === 0 && !/ppfuge/.test(keine) && !text(keine).some((z) => /fuge \(/.test(z)) && keine === ohne);
  ok("T106 v3 Legende zweispaltig: Ueberschriften „Wände“ / „Wandstöße“ und alle Eintraege",
    ["Wände", "Wandstöße", "Der Pfeil zeigt immer auf die Vorderseite der Wand", "SEMBLA-Wand ohne besondere Anforderungen",
      "SEMBLA-Wand mit F30 Brandschutzanforderung", "Verzahnter Stoß"].every((z) => text(keine).includes(z)));
}

// --- Ausgabe ----------------------------------------------------------------------
let bad = 0;
for (const [n, c] of checks) { if (!c) bad++; console.log(`${c ? "  ok " : "FAIL "} ${n}`); }
console.log(`\n${checks.length - bad}/${checks.length} ok`);
if (bad) process.exit(1);
