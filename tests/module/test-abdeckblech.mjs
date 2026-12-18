// T81 Abdeckbleche (Felix Bauroth 16.12.2026): Stückelung 1:1 aus den unteren Spannblechen,
// Schrauben der Gipsfaserstreifen nach der Lochlogik, Stückliste aus EINER Ableitung,
// Prüfhinweise, Exportoption „Abdeckbleche“ (aus / neben / Seite).
// T116 (Felix 18.12.2026): Schrauben je Blech höchstens 375 mm auseinander, kein Mindestabstand,
// keine Sollzahl mehr (ersetzt Runde 2 vom 16.12.).
//
// Die Wände der Testfälle A–H sind die von Felix freigegebenen (i3 = 375, i2 = 250; Positionen je
// Seite ab Blechanfang; Summe beide Seiten), die Erwartungen nach der Regel vom 18.12.
//
// Aufruf:  node tests/module/test-abdeckblech.mjs

import { readFileSync } from "node:fs";
import { buildWall, Opening } from "../../docs/shared/sembla-core.js";
import * as BOM from "../../docs/shared/sembla-bom.js";
import * as PL from "../../docs/shared/sembla-planlayout.js";
import * as PH from "../../docs/shared/sembla-pruefhinweise.js";
import * as ZP from "../../docs/shared/sembla-zeichnungspdf.js";
import * as MAPPE from "../../docs/shared/sembla-projektmappe.js";
import { stuecklistePositionen } from "../../docs/shared/sembla-export.js";
import { produktrollenPatch, vorspannEingaenge } from "../../docs/shared/sembla-wandanlage.js";
import { PLANSTIL } from "../../docs/shared/sembla-planstil.js";

const checks = [];
const ok = (n, c) => checks.push([n, !!c]);

// --- Hilfen: Wand aus oberster Steinreihe und Blechfolge ------------------------------------
const reihe = (spec, start = 0) => {
  let x = start; const out = [];
  for (const t of spec) { const L = t === "i3" ? 375 : 250; out.push({ type: t, x0: x, x1: x + L }); x += L; }
  return out;
};
/** Synthetische Wand: oberste Reihe `spec` ab 0, Bleche ab `start` (davor Auslassung). */
const wand = (spec, start, bleche, name = "Wand_EG-22") => {
  const stones = reihe(spec, 0);
  let x = start;
  const teile = bleche.map((L) => { const t = { x0_mm: x, raster_mm: L, bauteil_mm: L - 2, art: "standard" }; x += L; return t; });
  return { name, length_mm: Math.max(x, stones[stones.length - 1].x1), height_mm: 400, grid_mm: 125,
    courses: [{ lage: 0, unterkante_mm: 0, oberkante_mm: 200, hoehe_mm: 200, stones: reihe(spec, 0) },
      { lage: 1, unterkante_mm: 200, oberkante_mm: 400, hoehe_mm: 200, stones }],
    base_plate: { teile }, top_plate: null, steps: [] };
};

// --- 1) Testfaelle A–H ------------------------------------------------------------------------
const FAELLE = {
  A: [Array(10).fill("i3"), 0, [1250, 1250, 1250], [[125, 500, 875, 1000], [125, 500, 875, 1125], [250, 625, 1000]], 22],
  B: [["i2", "i2", "i3"], 0, [625, 250], [[125, 375], [125]], 6],
  C: [Array(5).fill("i3"), 0, [1250, 625], [[125, 500, 875, 1000], [125, 500]], 12],
  D: [Array(11).fill("i3"), 0, [1250, 1250, 375, 1250], [[125, 500, 875, 1000], [125, 500, 875, 1125], [250], [250, 625, 1000]], 24],
  // E und G: kein Mindestabstand mehr — im 625er sitzen die Schrauben in benachbarten Loechern
  E: [["i2", ...Array(9).fill("i3")], 0, [1250, 625, 1250, 250, 250], [[125, 500, 875, 1125], [250, 375], [125, 500, 875, 1125], [], [125]], 22],
  F: [Array(3).fill("i3"), 125, [375, 625], [[125], [125, 500]], 6],
  G: [["i2", ...Array(8).fill("i3")], 125, [625, 1250, 1250], [[250, 375], [125, 500, 875, 1125], [250, 625, 1000]], 18],
  H: [Array(2).fill("i3"), 125, [625], [[125, 500]], 4],
};
for (const [k, [spec, start, bleche, erw, summe]] of Object.entries(FAELLE)) {
  const w = wand(spec, start, bleche);
  const bel = BOM.abdeckblechBelegung(w);
  const ist = bel.bleche.map((b) => b.schrauben_mm);
  ok(`Testfall ${k}: Positionen ${JSON.stringify(erw)}, Summe ${summe}`,
    JSON.stringify(ist) === JSON.stringify(erw) && bel.schrauben_gesamt === summe);
}

// Keine Schraube auf einem Steinstoss oder ohne Stein; Hinweise wie vorgegeben (Fall E)
{
  const w = wand(...FAELLE.E.slice(0, 3));
  const bel = BOM.abdeckblechBelegung(w);
  const top = w.courses[1].stones;
  ok("keine Schraube auf Steinstoss: jede gesetzte Schraube liegt strikt innerhalb eines Steins",
    bel.bleche.every((b) => b.schrauben_mm.every((p) => top.some((s) => s.x0 < b.x0_mm + p && b.x0_mm + p < s.x1))));
  ok("Fall E: Blech 4 ohne nutzbares Loch (einziger Hinweis), Blech 2 mit Schrauben in benachbarten Loechern",
    bel.bleche[3].hinweis === "kein_loch" && bel.bleche[3].hinweis_text === "kein nutzbares Loch"
    && bel.bleche[1].hinweis === null && bel.bleche[1].hinweis_text === null
    && bel.bleche.filter((b) => b.hinweis).length === 1);
  ok("Lochzahl je Seite: 1250 → 9, 625 → 4, 375 → 2, 250 → 1",
    [1250, 625, 375, 250].map(BOM.abdeckblechLochzahl).join() === "9,4,2,1");
  // ein Stoss mitten im Blech: die Kette weicht aus, bleibt aber unter 375 mm
  const w2 = wand(["i3", "i3", "i2", "i3", "i3"], 0, [1250, 375]);
  const b2 = BOM.abdeckblechBelegung(w2).bleche;
  ok("gesperrte Loecher in der Kette: weitestes nutzbares Loch <= 375 mm, kein Hinweis",
    JSON.stringify(b2.map((b) => b.schrauben_mm)) === "[[125,500,875,1125],[250]]" && b2.every((b) => b.hinweis === null));
}

// Regel vom 18.12.2026 (Felix): Kette mit hoechstens 375 mm, Endschraube bei > 250 mm Rest
{
  const R = BOM.abdeckblechSchraubenRegel;
  const j = (x) => JSON.stringify(x);
  const frei = (L) => Array.from({ length: BOM.abdeckblechLochzahl(L) }, (_, i) => (i + 1) * 125);
  ok("alle Loecher frei: 1250 → 125/500/875/1125, 625 → 125/500, 375 → 125, 250 → 125",
    j(R(frei(1250), 1250)) === j({ schrauben: [125, 500, 875, 1125], hinweis: null, max_abstand_mm: 375 })
    && j(R(frei(625), 625)) === j({ schrauben: [125, 500], hinweis: null, max_abstand_mm: 375 })
    && j(R(frei(375), 375)) === j({ schrauben: [125], hinweis: null, max_abstand_mm: 0 })
    && j(R(frei(250), 250)) === j({ schrauben: [125], hinweis: null, max_abstand_mm: 0 }));
  ok("375er-Blech: genau 1 Schraube, auch wenn das zweite Loch frei ist; nur das zweite frei → dort",
    j(R([125, 250], 375).schrauben) === "[125]" && j(R([250], 375).schrauben) === "[250]");
  ok("Schritt +375, sonst +250, sonst +125 (weitestes nutzbares Loch im Fenster)",
    j(R([125, 375, 500, 750, 1125], 1250).schrauben) === "[125,500,750,1125]"
    && j(R([125, 375, 625, 1000], 1250).schrauben) === "[125,375,625,1000]"
    && j(R([125, 250, 375, 625, 1000], 1250).schrauben) === "[125,375,625,1000]");
  ok("kein Mindestabstand: Schrauben in benachbarten Loechern (625er 250/375)",
    j(R([250, 375], 625)) === j({ schrauben: [250, 375], hinweis: null, max_abstand_mm: 125 }));
  ok("erzwungene Luecke > 375: naechstes nutzbares Loch + Hinweis „Abstand X mm > 375 mm“ (X = groesste Luecke)",
    j(R([125, 625], 1250)) === j({ schrauben: [125, 625], hinweis: "abstand", max_abstand_mm: 500 })
    && j(R([125, 250, 1000], 1250)) === j({ schrauben: [125, 250, 1000], hinweis: "abstand", max_abstand_mm: 750 })
    && BOM.abdeckblechHinweisText("abstand", 750) === "Abstand 750 mm > 375 mm");
  ok("Endregel: Rest > 250 mm → Schraube ins letzte nutzbare Loch; Rest = 250 → keine",
    j(R([125, 500, 875, 1000], 1250).schrauben) === "[125,500,875,1000]"     // 1250 − 875 = 375 > 250
    && j(R([250, 625, 1000, 1125], 1250).schrauben) === "[250,625,1000]"     // 1250 − 1000 = 250
    && j(R([125, 250], 625).schrauben) === "[125,250]");                     // 625 − 125 = 500 > 250
  ok("dahinter kein nutzbares Loch: Kette endet ohne Hinweis; keins nutzbar → „kein_loch“",
    j(R([125, 250], 1250)) === j({ schrauben: [125, 250], hinweis: null, max_abstand_mm: 125 })
    && j(R([], 1250)) === j({ schrauben: [], hinweis: "kein_loch", max_abstand_mm: 0 })
    && BOM.abdeckblechHinweisText("kein_loch") === "kein nutzbares Loch" && BOM.abdeckblechHinweisText(null) === null);
  ok("Sollzahl-Parameter und Mindestabstand entfallen",
    !("ABDECKBLECH_SCHRAUBEN_SOLL_START" in BOM) && !("mitAbdeckblechSoll" in BOM)
    && !("ABDECKBLECH_SCHRAUBEN_MINDESTABSTAND_MM" in BOM) && BOM.ABDECKBLECH_SCHRAUBEN_HOECHSTABSTAND_MM === 375);
}

// --- 2) Sonderzuschnitt: Raster 125, Stueckliste wie naechstgroessere Standardlaenge ----------
{
  const w = wand(Array(4).fill("i3"), 0, [1000, 500]);
  w.base_plate.teile[1].art = "sonder";
  w.base_plate.teile[0].art = "sonder";
  const bel = BOM.abdeckblechBelegung(w);
  ok("Sonderzuschnitt 500/1000: Loecher im 125er Raster, Regel mit der eigenen Laenge",
    bel.bleche[1].loecher.map((l) => l.pos_mm).join() === "125,250,375"
    && JSON.stringify(bel.bleche.map((b) => b.schrauben_mm)) === "[[125,500,875],[250]]"
    && bel.bleche[1].std_mm === 625 && bel.bleche[0].std_mm === 1250);
  const its = BOM.semblaBomItems(w);
  const ab = its.filter((i) => /^abdeckblech/.test(i.key)), gf = its.filter((i) => /^gipsfaser_abdeckblech/.test(i.key));
  ok("Sonderzuschnitt in der Stueckliste als naechstgroesseres Standardblech (auch Gipsfaserstreifen)",
    ab.map((i) => i.key + "@" + i.mass_mm + "x" + i.menge).join() === "abdeckblech@1250x1,abdeckblech@625x1"
    && gf.map((i) => i.key + "@" + i.mass_mm + "x" + i.menge).join()
      === "gipsfaser_abdeckblech@1250x2,gipsfaser_abdeckblech@625x2");
}

// --- 3) Abgetreppte Oberkante: am Loch zaehlt der dort oberste Stein -------------------------
{
  // unten 2000 mm durchgehend (i3/i2 frei), oben nur 0..1000; Stufe 1000..2000 auf 1 Lage
  const unten = [...reihe(["i2", "i3", "i3", "i3", "i3", "i3"], 0)];      // 0..2125 → kuerzen
  const w = { name: "Wand_EG-07", length_mm: 2000, height_mm: 400, grid_mm: 125,
    courses: [{ lage: 0, oberkante_mm: 200, stones: [{ type: "i3", x0: 0, x1: 375 }, { type: "i3", x0: 375, x1: 750 },
      { type: "i2", x0: 750, x1: 1000 }, { type: "i3", x0: 1000, x1: 1375 }, { type: "i3", x0: 1375, x1: 1750 },
      { type: "i2", x0: 1750, x1: 2000 }] },
    { lage: 1, oberkante_mm: 400, stones: [{ type: "i2", x0: 0, x1: 250 }, { type: "i3", x0: 250, x1: 625 },
      { type: "i3", x0: 625, x1: 1000 }] }],
    steps: [{ x0_mm: 1000, x1_mm: 2000, height_mm: 200 }],
    base_plate: { teile: [{ x0_mm: 0, raster_mm: 1250, bauteil_mm: 1248, art: "standard" },
      { x0_mm: 1250, raster_mm: 750, bauteil_mm: 748, art: "sonder" }] }, top_plate: null };
  void unten;
  ok("Staffelung: Loch ueber der unteren Stufe liest deren Stein (1125 → Nut in Lage 1 bei 1000..1375)",
    BOM.abdeckblechLochStatus(w, 1125) === "nut" && BOM.abdeckblechLochStatus(w, 1375) === "stoss");
  ok("Staffelung: Loch an der Stufenkante liegt auf dem Rand des hoeheren Steins (gesperrt)",
    BOM.abdeckblechLochStatus(w, 1000) === "stoss" && BOM.abdeckblechLochStatus(w, 500) === "nut");
}

// --- 4) Echte Waende: Abdeckbleche = Spannbleche unten, Stueckliste = Plan, Parameter ----------
const V14 = JSON.parse(readFileSync(new URL("../../docs/vorlagen/SEMBLA_Standardkatalog-v14.json", import.meta.url), "utf8"));
const E14 = produktrollenPatch(V14).patch;
const PS = vorspannEingaenge(E14, V14, "spannplatte");
const W1 = buildWall("Wand_EG-22", 5250, 3000, [], null, PS, [], [{ g0: 20, g1: 21, start_parity: 0 }], false, null);
const W2 = buildWall("Wand_EG-23", 4000, 2600, [new Opening(10, 18, 0, 10, "tuer")], null,
  { ...PS, base_plate_aussparungen_grid: [12, 13, 14, 15, 16, 17] }, [], null, false, null);
const W3 = buildWall("Wand_EG-24", 3000, 2400, [], null, PS, [{ x0_mm: 1500, x1_mm: 3000, height_mm: 1600 }], null, false, null);
for (const w of [W1, W2, W3]) {
  const bel = BOM.abdeckblechBelegung(w);
  const its = BOM.semblaBomItems(w);
  const sum = (re) => its.filter((i) => re.test(i.key)).reduce((a, i) => a + i.menge, 0);
  ok(`${w.name}: Abdeckbleche = Spannbleche unten (Lage, Laenge, Anzahl)`,
    JSON.stringify(bel.bleche.map((b) => [b.x0_mm, b.raster_mm]))
      === JSON.stringify(w.base_plate.teile.map((t) => [t.x0_mm, t.raster_mm]))
    && sum(/^abdeckblech$/) === sum(/^blech_boden/));
  ok(`${w.name}: Gipsfaserstreifen = Abdeckbleche × 2, Bohrschrauben = gesetzte Schrauben`,
    sum(/^gipsfaser_abdeckblech$/) === 2 * sum(/^abdeckblech$/)
    && sum(/^bohrschraube_gipsfaser$/) === bel.schrauben_gesamt);
  const top = (x) => BOM.abdeckblechLochStatus(w, x);
  ok(`${w.name}: keine Schraube auf Steinstoss oder ohne Stein`,
    bel.bleche.every((b) => b.schrauben_mm.every((p) => top(b.x0_mm + p) === "nut")));
  const pl = PL.stuecklistenZeilen(w).find((r) => r.item && r.item.key === "bohrschraube_gipsfaser");
  const sl = stuecklistePositionen(w, E14, V14).find((r) => r.key === "bohrschraube_gipsfaser");
  ok(`${w.name}: Schraubenzahl in Plan-Stueckliste, Modul-4-Stueckliste und Draufsicht gleich`,
    pl && pl.item.menge === bel.schrauben_gesamt && sl && sl.menge === bel.schrauben_gesamt
    && PL.abdeckblechBlock(w, 0, 0, 20, { nr: 22 }).schrauben === bel.schrauben_gesamt);
}
ok("Verzahnung/Aussparung: Auslassungen benannt (W2 hat eine Luecke im Spannblech unten)",
  BOM.abdeckblechBelegung(W2).luecken.length >= 1);

// Spannblech oben: keine Abdeckbleche, keine Darstellung
{
  const PSb = { ...vorspannEingaenge(E14, V14, "blech"), top_connection: "blech" };
  const wb = buildWall("Wand_EG-30", 3000, 2400, [], null, PSb, [], null, false, null);
  ok("Spannblech oben: keine Abdeckbleche, kein Block, keine eigene Seite, Plan unveraendert",
    BOM.abdeckblechBelegung(wb) === null && PL.abdeckblechBlock(wb, 0, 0, 20) === null
    && PL.abdeckblechSeite(wb, {}) === null
    && PL.wandmontageplanSeite(wb, { abdeckbleche: "neben" }).inhalt === PL.wandmontageplanSeite(wb, {}).inhalt);
}

// Sollzahl-Parameter entfaellt (Felix 18.12.2026): alte Mappen mit Wert laden weiter, Wert ignoriert
{
  const m1 = MAPPE.normMappe({ projekt: { id: "p1", name: "P", abdeckblech_schrauben: { 1250: 4 } }, gebaeude: [] });
  ok("Projektmappe: gespeicherte Sollzahl einer alten Mappe wird ignoriert, Laden bricht nicht",
    m1.projekt.id === "p1" && !("abdeckblech_schrauben" in m1.projekt)
    && !("abdeckblech_schrauben" in MAPPE.mappeObjekt(m1).projekt) && !("abdeckblechSoll" in MAPPE));
}

// --- 5) Pruefhinweise mit Blechnummer --------------------------------------------------------
{
  const w = wand(...FAELLE.E.slice(0, 3), "Wand_EG-41");
  const h = PH.abdeckblechHinweise(w);
  const hk = h.find((x) => /41\.4/.test(x.text));
  ok("Pruefhinweis „kein nutzbares Loch“ mit Blechnummer Wand.Blech (41.4), quittierbar",
    h.length === 1 && hk && /Abdeckblech 41\.4 \(250 mm\): kein nutzbares Loch/.test(hk.text)
    && hk.vermerk === null && PH.abdruckFuerArt(w, hk.art) === hk.fingerabdruck
    && PH.pruefhinweise(w).some((x) => x.art === hk.art) && PH.wandBefund(w).rot);
  ok("Fall E: kein Hinweis mehr fuer Schrauben in benachbarten Loechern (41.2)", !h.some((x) => /41\.2/.test(x.text)));
  const w3 = wand(["i3", "i3", "i3", "i3"], 0, [1250, 250], "Wand_EG-05");
  // oberste Reihe nur ueber 0..375 und 1250..1625 (dazwischen z. B. ein Durchbruch)
  w3.courses[1].stones = [{ type: "i3", x0: 0, x1: 375 }, { type: "i3", x0: 1250, x1: 1625 }];
  ok("nur 125/250 nutzbar: zwei Schrauben nebeneinander, Kette endet ohne Hinweis",
    PH.abdeckblechHinweise(w3).length === 0
    && JSON.stringify(BOM.abdeckblechBelegung(w3).bleche[0].schrauben_mm) === "[125,250]");
  // nutzbar 125/250 und 1000/1125: Luecke 250 → 1000 nicht unter 375 mm zu schliessen
  w3.courses[1].stones = [{ type: "i3", x0: 0, x1: 375 }, { type: "i3", x0: 875, x1: 1250 }, { type: "i3", x0: 1250, x1: 1625 }];
  const h4 = PH.abdeckblechHinweise(w3);
  ok("erzwungene Luecke: Pruefhinweis „Abstand 750 mm > 375 mm“ mit Blechnummer (05.1), quittierbar",
    h4.length === 1 && /Abdeckblech 05\.1 \(1250 mm\): Abstand 750 mm > 375 mm/.test(h4[0].text)
    && h4[0].art === "t81_abdeckblech:1" && PH.abdruckFuerArt(w3, h4[0].art) === h4[0].fingerabdruck
    && JSON.stringify(BOM.abdeckblechBelegung(w3).bleche[0].schrauben_mm) === "[125,250,1000]");
  const blk3 = PL.abdeckblechBlock(w3, 0, 0, 10, { nr: 5 });
  ok("Vorbereitungsliste: Hinweis „Abstand 750 mm > 375 mm“ rot, Blech selbst nicht rot",
    blk3.svg.includes(`fill="${PLANSTIL.abdeckblech.farbe_rot}">Abstand 750 mm &gt; 375 mm<`)
    // hellrote Fuellung nur einmal: das Symbol der Zeichenerklaerung, kein Blech
    && blk3.svg.split(`fill="${PLANSTIL.abdeckblech.farbe_kein_loch}"`).length === 2);
  ok("Blechnummer = Wandnummer.Blechnummer aus der aktuellen Wandnummer",
    BOM.abdeckblechNummer(22, 1) === "22.1" && BOM.abdeckblechNummer(3, 2) === "03.2"
    && BOM.abdeckblechNummer(null, 4) === "4" && BOM.abdeckblechNummer(105, 1) === "105.1");
}

// --- 6) Darstellung im Export: aus / neben / eigene Seite, auch „Auf A3 einpassen“ ------------
{
  const p = { name: "Wand_EG-22", nr: 22, geschoss_kuerzel: "EG", kopf: {}, datum: "16.12.2026" };
  const aus = PL.wandmontageplanSeite(W1, p);
  const aus2 = PL.wandmontageplanSeite(W1, { ...p, abdeckbleche: "aus" });
  const neben = PL.wandmontageplanSeite(W1, { ...p, abdeckbleche: "neben" });
  const seite = PL.abdeckblechSeite(W1, { ...p, blatt: "2/2" });
  ok("Option aus: Plan unveraendert (Standard)", aus.inhalt === aus2.inhalt && !/pl-abdeckbleche/.test(aus.inhalt));
  ok("Option neben: Block auf dem Wandblatt, Blatt breiter, Massstab bleibt 1:20",
    /pl-abdeckbleche/.test(neben.inhalt) && neben.papier_mm.w > aus.papier_mm.w && neben.masstab === 20
    && /A3 verlängert/.test(neben.inhalt));
  ok("Option Seite: eigene Seite A3 quer 1:20 mit Draufsicht, Steinreihe, Vorbereitungsliste, Zeichenerklaerung, Vorbereitung",
    seite && seite.art === "abdeckblech" && /pl-abdeckbleche/.test(seite.inhalt) && /pl-ab-steine/.test(seite.inhalt)
    && seite.masstab === 20 && seite.papier_mm.w === 420 && seite.papier_mm.h === 297
    && ["Vorbereitungsliste", "Zeichenerklärung", "Vorbereitung", ">Vorderseite<", "Maßstab 1:20 · A3",
      "Abdeckbleche – Draufsicht", "22.1", "2/2", "Nut im Stein", "Kimmstein (i3 hell, i2 dunkel)",
      "Schrauben an den grünen Positionen setzen,"].every((t) => seite.inhalt.includes(t))
    && !["Rückseite", ">Links<", ">Rechts<", "VORDERSEITE"].some((t) => seite.inhalt.includes(t)));
  const bel = BOM.abdeckblechBelegung(W1);
  ok("Darstellung: jede Schraubenposition steht in der Vorbereitungsliste",
    bel.bleche.every((b) => !b.schrauben_mm.length || seite.inhalt.includes(b.schrauben_mm.join(" / "))));
  // Blech ohne Loch rot hinterlegt (Fall E)
  const wE = wand(...FAELLE.E.slice(0, 3), "Wand_EG-41");
  const blkE = PL.abdeckblechBlock(wE, 0, 0, 10, { nr: 41 });
  const AB = PLANSTIL.abdeckblech;
  ok("Blech ohne nutzbares Loch: rot umrandet, hellrot gefuellt, Nummer rot, Zeile rot mit Hinweis",
    blkE.svg.includes(`fill="${AB.farbe_kein_loch}" stroke="${AB.farbe_kein_loch_rand}"`)
    && blkE.svg.includes(`fill="${AB.farbe_rot}" font-weight="700">41.4<`)   // Nummer ueber dem Blech
    && blkE.svg.includes(`fill="${AB.farbe_rot}">41.4<`)                      // Zeile der Liste
    && blkE.svg.includes(`fill="${AB.farbe_rot}">Kein nutzbares Loch, nicht verschrauben<`)
    && blkE.svg.includes(`fill="${AB.farbe_rot}">·<`));
  ok("Schraube gruen, Positionszahl gruen; Bleche sonst nur Kontur (keine Fuellung)",
    blkE.svg.includes(`fill="${AB.farbe_schraube}"/>`) && new RegExp(`fill="${AB.farbe_schraube}" font-weight="700"[^>]*>500<`).test(blkE.svg)
    && blkE.svg.includes(`fill="none" stroke="${AB.farbe_blech_rand}"`));
  // Steinreihe: oberste Reihe 1:1, Nuten im Raster strikt im Stein, Luecken leer
  const reihe = BOM.abdeckblechSteinreihe(wE);
  ok("Steinreihe = oberste Lage, Nuten im 125er-Raster strikt im Stein (i2: 1, i3: 2)",
    reihe.length === 10 && reihe[0].type === "i2" && JSON.stringify(reihe[0].nuten) === "[125]"
    && JSON.stringify(reihe[1].nuten) === "[375,500]" && reihe.every((r) => !r.kimm));
  ok("jede Schraube sitzt ueber einer Nut der Steinreihe",
    BOM.abdeckblechBelegung(wE).bleche.every((b) => b.schrauben_mm.every((q) =>
      reihe.some((r) => r.nuten.includes(b.x0_mm + q)))));
  const wL = wand(["i3", "i3", "i3", "i3"], 0, [1250, 250]);
  wL.courses[1].stones = [{ type: "i3", x0: 0, x1: 375 }, { type: "i3", x0: 1250, x1: 1625 }];
  wL.courses[1].ausgleich = true;
  const rL = BOM.abdeckblechSteinreihe(wL);
  ok("Steinreihe: Luecke (kein Stein oben) bleibt leer, Ausgleichslage = Kimmstein",
    rL.length === 2 && rL.every((r) => r.kimm) && rL[1].x0 === 1250);
  // Einpassen: bricht nicht; die Wand wird wegen des Blocks nie kleiner als ohne
  const lang = buildWall("Wand_EG-50", 9000, 3000, [], null, PS, [], null, false, null);
  const e0 = PL.wandmontageplanSeite(lang, { ...p, einpassen: true });
  const e1 = PL.wandmontageplanSeite(lang, { ...p, einpassen: true, abdeckbleche: "neben" });
  const e2 = PL.abdeckblechSeite(lang, { ...p, einpassen: true });
  ok("„Auf A3 einpassen“ mit Abdeckblechen: kein Bruch, Wandmassstab wie ohne Block, Seite auf A3",
    e1.masstab === e0.masstab && /pl-abdeckbleche/.test(e1.inhalt) && e2 && e2.papier_mm.w === 420
    && e2.papier_mm.h === 297);
  // PDF-Uebersetzung der neuen Blaetter
  let pdfOk = true;
  for (const s of [neben, seite, e1, e2]) {
    try { const v = ZP.blattPdfInhalt(s); if (v.nicht_darstellbar && v.nicht_darstellbar.length) pdfOk = false; }
    catch { pdfOk = false; }
  }
  ok("Vektor-PDF: alle neuen Blaetter uebersetzbar, alle Zeichen darstellbar", pdfOk);
  // Exportdateien: die eigene Seite reist in der Wand-PDF mit, direkt hinter dem Wandblatt
  const plan = { geschosse: [{ id: "g", name: "EG", kuerzel: "EG", seiten: [
    { art: "lageplan" }, { art: "wand", wand: { id: "a", name: "Wand_EG-01" } },
    { art: "abdeckblech", wand: { id: "a", name: "Wand_EG-01" } },
    { art: "wand", wand: { id: "b", name: "Wand_EG-02" } }] }] };
  const d = ZP.exportDateien(plan, { wand: true, sammel: true, datum: "261216", projektKuerzel: "X" });
  const wa = d.dateien.find((f) => f.art === "wand" && /EG-01/.test(f.datei));
  const wb = d.dateien.find((f) => f.art === "wand" && /EG-02/.test(f.datei));
  ok("Export: Wand-PDF enthaelt Wandblatt + Abdeckblech-Seite, Sammelmappe alle Blaetter",
    wa.seiten.map((s) => s.art).join() === "wand,abdeckblech" && wb.seiten.length === 1
    && d.dateien.find((f) => f.art === "sammel").seiten.length === 4);
  ok("Optionswerte: aus (Standard), neben, seite",
    PL.normAbdeckblechOption(undefined) === "aus" && PL.normAbdeckblechOption("neben") === "neben"
    && PL.normAbdeckblechOption("seite") === "seite" && PL.normAbdeckblechOption("x") === "aus");
}

let fail = 0; for (const [n, c] of checks) { console.log((c ? "  ok  " : "FAIL  ") + n); if (!c) fail++; }
console.log(`\n${checks.length - fail}/${checks.length} ok`); process.exit(fail ? 1 : 0);
