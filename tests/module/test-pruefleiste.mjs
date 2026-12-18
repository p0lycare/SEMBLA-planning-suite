// Logik-Test der Prüfleiste in Modul 1 (T114, Felix Bauroth 18.12.2026,
// docs/shared/sembla-pruefleiste.js).
//
// Geprüft wird:
//   * Klassifizierung: fehler → Warnung, hinweis/Text → Prüfhinweis, ℹ → Hinweis (eigener Zähler,
//     Felix 18.12.: gezählt = gelistet, nicht quittierbar);
//   * Zählung aus derselben Liste wie die Anzeige (jeder gezählte Eintrag steht drin; Fall aus
//     Felix' Screenshot 18.12.: normiertes ℹ der Verzahnung wurde gezählt, aber nicht gelistet);
//     geprüfte Prüfhinweise zählen nicht, Verzahnungsmeldungen zählen bei den Warnungen;
//     kein Zähler „Durchbrüche“ mehr;
//   * „manuell angepasst“ = Spannachsen, Deckenanschluss, Zwischenspannpunkte, Ausgleichspunkte
//     (leere Override-Liste zählt mit, Aussparungen nicht); markiert nur die Abweichung von Auto;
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
ok("ℹ ⇒ Hinweis", PL.kategorie({ text: "ℹ x", info: true }) === "info");

// ---------------------------------------------------------------- Zählung = Liste
{
  const z = PL.zaehle({
    warns: [{ fehler: true }, { fehler: true }, { art: "a" }, { art: "b", geprueft: true }, { info: true }, { art: "c" }],
    verzahnung: [{ fehler: true }, { art: "g12_verzahnung" }, { art: "g21_wechselseitig", geprueft: true }, { info: true }],
    manuell: [{}],
  });
  ok("Warnungen: 2 fehler + 2 offene Verzahnungsmeldungen", z.warn === 4);
  ok("Prüfhinweise: geprüfte zählen nicht, ℹ nicht", z.hinw === 2);
  ok("Hinweise: ℹ aus Warnliste und Verzahnung", z.info === 2);
  ok("manuell: Anzahl der Einträge; kein Zähler Durchbrüche", z.man === 1 && !("durch" in z));
  const leer = PL.zaehle();
  ok("ohne Einträge alles 0", leer.warn === 0 && leer.hinw === 0 && leer.info === 0 && leer.man === 0);
}
{
  // Abnahme 18.12. (Screenshot Felix): Wand 0,375 m mit Verzahnung — der Zähler zeigte
  // „1 Warnungen“, die Liste unter „Warnungen“ war leer. Die Einträge kommen NORMIERT an (Feld
  // `kat`, kein `info`/`fehler` mehr); der ℹ-Eintrag „Spannblech unten unter Verzahnung entfällt“
  // wurde gezählt, aber nicht gelistet. Nachgebaut mit erfundenen Daten.
  const warns = [
    { id: "warns:0", kat: "hinw", art: "a26_deckenanschluss_rand", text: "⚠ Deckenanschluss [A-26]: …", quittierbar: true, geprueft: false },
    { id: "warns:1", kat: "hinw", art: "a26_deckenanschluss_abstand", text: "⚠ Deckenanschluss [A-26]: …", quittierbar: true, geprueft: false },
    { id: "warns:2", kat: "hinw", art: "g17_ausgleichslage", text: "⚠ Ausgleichslage [G-17]: …", quittierbar: true, geprueft: true },
  ];
  const verzahnung = [{ id: "interlockWarns:0", kat: "info", text: "ℹ Spannblech unten unter Verzahnung 1 (Raster 0–1) entfällt …" }];
  const manuell = [{ id: "man:man_decke", titel: "Deckenanschluss manuell (2)" }];
  const liste = PL.listenEintraege({ warns, verzahnung, manuell });
  const z = PL.zaehle(liste);
  ok("Screenshot-Fall: ℹ der Verzahnung zählt NICHT als Warnung", z.warn === 0 && z.hinw === 2 && z.man === 1);
  ok("Screenshot-Fall: ℹ steht unter Hinweise (gezählt und gelistet)", z.info === 1
    && liste.some(e => e.id === "interlockWarns:0" && e.kat === "info" && e.verzahnung));
  ok("normierter Fehler (kat 'warn') zählt als Warnung, nicht als Prüfhinweis",
    PL.zaehle({ warns: [{ id: "warns:0", kat: "warn", text: "⚠ Versatz" }] }).warn === 1
    && PL.zaehle({ warns: [{ id: "warns:0", kat: "warn", text: "⚠ Versatz" }] }).hinw === 0);
  // Regel: jeder gezählte Eintrag steht in der Liste (je Kategorie, auch gemischte Quellen).
  const quellen = {
    warns: [{ kat: "warn" }, { kat: "hinw" }, { kat: "hinw", geprueft: true }, { kat: "info" }, { fehler: true }, { info: true }, "⚠ Text"],
    verzahnung: [{ kat: "info" }, { kat: "warn" }, { kat: "hinw", art: "g12_verzahnung" }, { info: true }, { fehler: true }],
    manuell: [{}, {}],
  };
  const L = PL.listenEintraege(quellen), Z = PL.zaehle(quellen);
  ok("jeder gezählte Eintrag steht in der Liste (Zähler = offene Einträge je Kategorie)",
    ["warn", "hinw", "info", "man"].every(k => Z[k] === L.filter(e => e.kat === k && (k === "man" || k === "info" || !e.geprueft)).length)
    && Z.warn === 5 && Z.hinw === 2 && Z.info === 4);
  ok("Reihenfolge der Liste: Warnungen · Prüfhinweise · Hinweise · manuell",
    L.map(e => e.kat).join(",") === "warn,warn,warn,warn,warn,hinw,hinw,hinw,info,info,info,info,man,man");
}
{
  // Felix 18.12. (Hinweise): Verzahnung am Wandanfang (Raster 0–1) + geteilter Spannpunkt,
  // erfundene Daten. ℹ-Einträge → Hinweise (mit Ort), ⚠ Zuordnung offen → Warnung.
  const verzahnung = [
    { id: "iw:0", kat: "info", titel: "Geteiltes Spannblech unten (Verzahnung 1, Raster 0–1)",
      text: "ℹ Spannblech unten unter Verzahnung 1 (Raster 0–1) entfällt — … [A-32]",
      orte: PL.orte("a32_kuerzung", null, { g0: 0, g1: 1 }) },
    { id: "iw:1", kat: "info", text: "ℹ Geteilter Spannpunkt mit Wand_B (Spannachse Raster 0): diese Wand stellt … [A-33]",
      orte: PL.orte("a33_spannpunkt", null, { k: 0, x_mm: 62.5, fuehrt: "selbst" }) },
    { id: "iw:2", kat: "warn", text: "⚠ Geteilter Spannpunkt mit Wand_C (Spannachse Raster 3): Zuordnung offen … [A-33]",
      orte: PL.orte("a33_spannpunkt", null, { k: 3, fuehrt: null }) },
  ];
  const L = PL.listenEintraege({ warns: [{ kat: "hinw", art: "a26_deckenanschluss_rand", text: "⚠ [A-26]" }], verzahnung });
  const Z = PL.zaehle(L);
  ok("Hinweise-Fall: 2 Hinweise, 1 Warnung, 1 Prüfhinweis — gezählt = gelistet",
    Z.info === 2 && Z.warn === 1 && Z.hinw === 1
    && ["warn", "hinw", "info"].every(k => Z[k] === L.filter(e => e.kat === k).length));
  ok("Hinweise-Fall: Kurztitel [A-32] bleibt, voller Text daneben",
    L.find(e => e.id === "iw:0").titel.startsWith("Geteiltes Spannblech unten (Verzahnung 1")
    && /entfällt/.test(L.find(e => e.id === "iw:0").text));
  ok("Hinweise-Fall: Orte — Raster 0–1 am Fuß (x 62,5), Achse k 3 in halber Höhe (x 437,5)",
    JSON.stringify(verzahnung[0].orte) === JSON.stringify([{ x_mm: 62.5, z_mm: 0 }])
    && JSON.stringify(verzahnung[1].orte) === JSON.stringify([{ x_mm: 62.5, mitte: true }])
    && JSON.stringify(verzahnung[2].orte) === JSON.stringify([{ x_mm: 437.5, mitte: true }]));
  ok("Hinweise: ohne Daten kein Ort", PL.orte("a32_kuerzung", null, {}).length === 0
    && PL.orte("a33_spannpunkt", null, null).length === 0);
}
ok("Regelkennung aus dem Text", PL.regelKennung("⚠ Deckenanschluss [A-26]: …") === "A-26"
  && PL.regelKennung("⚠ Geteilt [K-13.1]") === "K-13.1" && PL.regelKennung("ohne") === "");
ok("Zähler in fester Reihenfolge, ohne Durchbrüche", PL.ZAEHLER.map(z => z.kat).join(",") === "warn,hinw,info,man"
  && PL.ZAEHLER[2].label === "Hinweise"
  && !("durchbruchEintraege" in PL));

// ---------------------------------------------------------------- manuell angepasst
{
  ok("Auto-Wand: nichts manuell", PL.manuellEintraege(buildWall("A", 3000, 2600, [])).length === 0);
  const w = { prestress: { columns_grid: [1, 5], deckenanschluss_grid: [], zwischenpunkte_mm: [1200],
    ausgleich_override_mm: [300, 900], base_plate_aussparungen_grid: [3] } };
  const m = PL.manuellEintraege(w);
  ok("vier Arten manuell (Aussparung zählt nicht)", m.map(x => x.id).join(",") === "man_achsen,man_decke,man_zp,man_ag");
  ok("ohne Auto-Referenz: alle gesetzten Achsen markiert (und so benannt)", m[0].titel === "Spannachsen manuell (2)"
    && m[0].orte.map(o => o.x_mm).join(",") === "187.5,687.5" && m[0].markiert === "alle" && /alle gesetzten/.test(m[0].text));
  ok("leere Deckenanschluss-Liste ist eine Aussage („keiner“)", m[1].titel === "Deckenanschluss manuell: keiner");
  ok("Ausgleichspunkte manuell: Orte am Wandfuß", m[3].orte.every(o => o.z_mm === 0) && m[3].orte[1].x_mm === 900);
  ok("columns_grid leer ⇒ nicht manuell", PL.manuellEintraege({ prestress: { columns_grid: [] } }).length === 0);
  // Mit Auto-Referenz: nur die Abweichung markiert.
  const w2 = { prestress: { columns_grid: [1, 4, 7, 9], deckenanschluss_grid: [2, 6], ausgleich_override_mm: [100, 420.4, 800] } };
  const r = PL.manuellEintraege(w2, { achsen_k: [1, 5, 9], decke_k: [2, 7], ausgleich_mm: [100, 420, 700] });
  ok("Spannachsen: nur die von Auto abweichenden markiert (k 4, 7), entfallene (k 5) benannt",
    r[0].markiert === "abweichend" && r[0].orte.map(o => o.x_mm).join(",") === [PL.achsX(4), PL.achsX(7)].join(",")
    && /entfallen bei 0,69 m/.test(r[0].text));
  ok("Deckenanschluss: nur der manuell gewählte Punkt (k 6), oben", r[1].orte.length === 1
    && r[1].orte[0].x_mm === PL.achsX(6) && r[1].orte[0].oben);
  ok("Ausgleichspunkte: Toleranz 0,5 mm, nur 800 markiert", r[2].orte.map(o => o.x_mm).join(",") === "800");
  const gl = PL.manuellEintraege({ prestress: { columns_grid: [1, 5] } }, { achsen_k: [1, 5] });
  ok("manuell = Auto: gezählt, aber nichts markiert", gl.length === 1 && gl[0].orte.length === 0 && /nichts markiert/.test(gl[0].text));
  const d = PL.abweichung([1, 2, 3], [2, 3, 4]);
  ok("abweichung: dazu/weg", d.dazu.join() === "1" && d.weg.join() === "4");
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
