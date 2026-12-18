// Logik-Test der Prüfleiste in Modul 1 (T114, Felix Bauroth 18.12.2026,
// docs/shared/sembla-pruefleiste.js).
//
// Geprüft wird:
//   * Klassifizierung: fehler → Warnung, hinweis/Text → Prüfhinweis, ℹ → nichts;
//   * Zählung: geprüfte Prüfhinweise zählen nicht, Verzahnungsmeldungen zählen bei den Warnungen;
//   * „Durchbrüche“ = alle Durchbrüche der Wand (Türen/Fenster nicht);
//   * „manuell angepasst“ = Spannachsen, Deckenanschluss, Zwischenspannpunkte, Ausgleichspunkte
//     (leere Override-Liste zählt mit, Aussparungen nicht);
//   * Orte: Spannachse k (x = 62,5 + 125·k), Lage, Durchbruch, Deckenanschluss (oben),
//     Ausgleichspunkt (Wandfuß); ohne Daten kein Ort; Höhenauflösung `ortHoehe`.
//
// Synthetische Wände, keine Kundendaten. Aufruf:  node tests/module/test-pruefleiste.mjs

import { buildWall, Opening } from "../../docs/shared/sembla-core.js";
import * as PL from "../../docs/shared/sembla-pruefleiste.js";
import * as PH from "../../docs/shared/sembla-pruefhinweise.js";

const checks = []; const ok = (n, c) => checks.push([n, !!c]);

// ---------------------------------------------------------------- Klassifizierung
ok("fehler ⇒ Warnung", PL.kategorie({ text: "x", fehler: true }) === "warn");
ok("hinweis(art) ⇒ Prüfhinweis", PL.kategorie({ art: "z5_zuschnitt", text: "x" }) === "hinw");
ok("bloßer Text ⇒ Prüfhinweis", PL.kategorie("⚠ irgendwas") === "hinw");
ok("ℹ ⇒ zählt nirgends", PL.kategorie({ text: "ℹ x", info: true }) === "info");

// ---------------------------------------------------------------- Zählung
{
  const z = PL.zaehle({
    warns: [{ fehler: true }, { fehler: true }, { art: "a" }, { art: "b", geprueft: true }, { info: true }, { art: "c" }],
    verzahnung: [{ fehler: true }, { art: "g12_verzahnung" }, { art: "g21_wechselseitig", geprueft: true }, { info: true }],
    durchbrueche: [{}, {}], manuell: [{}],
  });
  ok("Warnungen: 2 fehler + 2 offene Verzahnungsmeldungen", z.warn === 4);
  ok("Prüfhinweise: geprüfte zählen nicht, ℹ nicht", z.hinw === 2);
  ok("Durchbrüche/manuell: Anzahl der Einträge", z.durch === 2 && z.man === 1);
  const leer = PL.zaehle();
  ok("ohne Einträge alles 0", leer.warn === 0 && leer.hinw === 0 && leer.durch === 0 && leer.man === 0);
}
ok("Regelkennung aus dem Text", PL.regelKennung("⚠ Deckenanschluss [A-26]: …") === "A-26"
  && PL.regelKennung("⚠ Geteilt [K-13.1]") === "K-13.1" && PL.regelKennung("ohne") === "");
ok("Zähler in fester Reihenfolge", PL.ZAEHLER.map(z => z.kat).join(",") === "warn,hinw,durch,man");

// ---------------------------------------------------------------- Durchbrüche
{
  const w = buildWall("T", 4000, 2600, [new Opening(4, 8, 2, 4, "durchbruch"), new Opening(20, 27, 0, 10, "tuer"),
    new Opening(12, 14, 5, 6, "durchbruch")]);
  const db = PL.durchbruchEintraege(w);
  ok("Durchbrüche: nur art 'durchbruch', sortiert", db.length === 2 && db[0].durchbruch.g0 === 4 && db[1].durchbruch.g0 === 12);
  ok("Durchbruch-Titel nennt Breite, Lagen, Raster", db[0].titel === "Durchbruch 0,50 m breit, Lage 3–4 (Raster 4–8)"
    && db[1].titel === "Durchbruch 0,25 m breit, Lage 6 (Raster 12–14)");
  ok("Durchbruch-Ort: Mitte, Lagen l0–l1", db[0].orte[0].x_mm === 750 && db[0].orte[0].lage === 2 && db[0].orte[0].lage_bis === 4);
  ok("ohne Wand keine Durchbrüche", PL.durchbruchEintraege(null).length === 0);
}

// ---------------------------------------------------------------- manuell angepasst
{
  ok("Auto-Wand: nichts manuell", PL.manuellEintraege(buildWall("A", 3000, 2600, [])).length === 0);
  const w = { prestress: { columns_grid: [1, 5], deckenanschluss_grid: [], zwischenpunkte_mm: [1200],
    ausgleich_override_mm: [300, 900], base_plate_aussparungen_grid: [3] } };
  const m = PL.manuellEintraege(w);
  ok("vier Arten manuell (Aussparung zählt nicht)", m.map(x => x.id).join(",") === "man_achsen,man_decke,man_zp,man_ag");
  ok("Spannachsen manuell (n) mit Orten auf den Achsen", m[0].titel === "Spannachsen manuell (2)"
    && m[0].orte.map(o => o.x_mm).join(",") === "187.5,687.5");
  ok("leere Deckenanschluss-Liste ist eine Aussage („keiner“)", m[1].titel === "Deckenanschluss manuell: keiner");
  ok("Ausgleichspunkte manuell: Orte am Wandfuß", m[3].orte.every(o => o.z_mm === 0) && m[3].orte[1].x_mm === 900);
  ok("columns_grid leer ⇒ nicht manuell", PL.manuellEintraege({ prestress: { columns_grid: [] } }).length === 0);
}

// ---------------------------------------------------------------- Orte
ok("Spannachse k ⇒ x = 62,5 + 125·k", PL.achsX(0) === 62.5 && PL.achsX(4) === 562.5);
{
  const w = { length_mm: 3000, validation: {
    stangenschema_rueckfall: [{ k: 2, z0_mm: 0, z1_mm: 1000 }, { k: 2, z0_mm: 0, z1_mm: 1000 }],
    ungehaltene_steine: [{ lage: 3, start_grid: 4, breite_grid: 2, typ: "i2" }],
    deckenanschluss_rand: [{ ende: "links", grund: "feld_1", k: 0 }, { ende: "rechts", grund: "fehlt_feld_2_3", k: null }],
    deckenanschluss_abstand: [{ von_k: 3, bis_k: 4, abstand_mm: 125 }],
    ausgleich_abstand: [{ grund: "abstand_gross", x_mm: 100, bis_mm: 500, abstand_mm: 400 }, { grund: "achse_nah", x_mm: 70, abstand_mm: 7.5 }],
    bodenblech_sonderzuschnitte: [{ x0_mm: 1000, x1_mm: 1250 }],
    blech_konflikte: [{ grund: "bereich_unbaubar", x0_mm: 600, laenge_mm: 200 }],
    versatz_violations: [{ zwischen_lagen: [1, 2], fugen_grid: [6] }],
    achsen_nebeneinander: [{ k: [3, 4], x_mm: [437.5, 562.5], grund: "manuell" }],
    deckenanschluss_durchbruch: [{ grund: "unter_durchbruch", k: 7 }, { grund: "abstand", von_k: 2, bis_k: 14 }],
  } };
  const o = (s, d) => PL.orte(s, w, d);
  ok("[Z-9] Achse k, Segmentmitte; doppelte Orte nur einmal",
    o("z9_stangenfolge").length === 1 && o("z9_stangenfolge")[0].x_mm === 312.5 && o("z9_stangenfolge")[0].z_mm === 500);
  ok("[V-9] ungehaltener Stein: Steinmitte in seiner Lage", o("v9_ungehaltene_steine")[0].x_mm === 625 && o("v9_ungehaltene_steine")[0].lage === 3);
  const rand = o("a26_deckenanschluss_rand");
  ok("[A-26] Rand: Achse oben; fehlt der Anschluss, Feld 2/3 am Wandende", rand[0].x_mm === 62.5 && rand[0].oben
    && rand[1].x_mm === 2750 && rand[1].oben);
  ok("[A-26] Abstand: zwischen den Achsen oben", o("a26_deckenanschluss_abstand")[0].x_mm === 500);
  ok("[A-34] Punkt auf Achse bzw. Mitte des Abstands", o("a34_deckenanschluss_durchbruch")[0].x_mm === 937.5
    && o("a34_deckenanschluss_durchbruch")[1].x_mm === (PL.achsX(2) + PL.achsX(14)) / 2);
  const ag = o("a24_ausgleich_abstand");
  ok("[A-24] Abstand: Mitte der Lücke, Achsnähe: der Punkt, am Wandfuß", ag[0].x_mm === 300 && ag[1].x_mm === 70 && ag.every(x => x.z_mm === 0));
  ok("[A-10] Sonderzuschnitt: Mitte am Fuß", o("a10_bodenblech_sonder")[0].x_mm === 1125);
  ok("[A-29] (fehler) Bereich am Fuß", o("a29_bereich")[0].x_mm === 700 && o("a29_bereich")[0].z_mm === 0);
  ok("Versatz (fehler): Stoßfuge an der Lagenkante", o("versatz")[0].x_mm === 750 && o("versatz")[0].kante === 2);
  ok("[V-15] Mitte der beiden Achsen", o("v15_achsen_nebeneinander")[0].x_mm === 500);
  ok("[G-20] Ort aus den Befunddaten (Durchbruch)", o("g20_durchbruch_breite:x", { durchbrueche: [{ g0: 4, g1: 12, l0: 1, l1: 3 }] })[0].x_mm === 1000);
  ok("[G-22] Steg zwischen zwei Durchbrüchen", o("g22_steg_zwei_felder:x", { links: { g0: 2, g1: 6 }, rechts: { g0: 8, g1: 10 } })[0].x_mm === 875);
  ok("T81 Abdeckblech: Mitte oben", o("t81_abdeckblech:2", { x0_mm: 1250, raster_mm: 625 })[0].x_mm === 1562.5);
  ok("ohne Ortsdaten kein Ort ([G-17], [A-17] abgewiesen, unbekannt)",
    o("g17_ausgleichslage").length === 0 && o("a17_zwischenpunkt").length === 0 && o("text:abc").length === 0);
  ok("leere Validierung: kein Ort", PL.orte("z9_stangenfolge", {}).length === 0);
}
{
  const ctx = { kante: n => n * 200, lage: li => ({ unterkante_mm: li * 200, oberkante_mm: li * 200 + 200 }), oben: () => 2600, H: 2600 };
  ok("Höhe: z_mm fest", PL.ortHoehe({ x_mm: 0, z_mm: 123 }, ctx) === 123);
  ok("Höhe: Lagenmitte", PL.ortHoehe({ x_mm: 0, lage: 3 }, ctx) === 700);
  ok("Höhe: Lagen l0–l1", PL.ortHoehe({ x_mm: 0, lage: 2, lage_bis: 4 }, ctx) === 600);
  ok("Höhe: Lagenkante", PL.ortHoehe({ x_mm: 0, kante: 2 }, ctx) === 400);
  ok("Höhe: oben / Mitte", PL.ortHoehe({ x_mm: 0, oben: true }, ctx) === 2600 && PL.ortHoehe({ x_mm: 0, mitte: true }, ctx) === 1300);
  ok("Höhe: ohne Angabe null", PL.ortHoehe({ x_mm: 0 }, ctx) === null);
}

// ---------------------------------------------------------------- echte Wand: [G-20] am Durchbruch
{
  const w = buildWall("G20", 3000, 2600, [new Opening(1, 3, 2, 3, "durchbruch")]);
  const h = PH.durchbruchHinweise(w).find(x => x.regel === "G-20");
  const orte = h ? PL.orte(h.art, w, h.daten) : [];
  ok("echte Wand: [G-20]-Hinweis (Rand) liegt am Durchbruch", !!h && orte.length === 1 && orte[0].x_mm === 250 && orte[0].lage === 2);
}

let fail = 0;
for (const [n, c] of checks) { console.log((c ? "  ok  " : "FAIL  ") + n); if (!c) fail++; }
console.log(`\n${checks.length - fail}/${checks.length} ok`);
if (fail) process.exit(1);
