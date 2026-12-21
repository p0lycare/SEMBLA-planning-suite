// Paritaets- und Regeltests fuer den JS-Core. Lauf: node test-sembla-core.mjs
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  buildWall, buildReference, Opening, isBuildable, REFERENCE_WALLS,
  GRID, ROD, CHAMBER_OFFSET, MAX_SPAN_GRID, FORBIDDEN_N,
  InvalidDimensionError, InvalidOpeningError,
  kombiniereLaengen, quelleFuerMass, kombiniereSegment, kombiniereStangenschema,
  zerlegeBodenblech, verzahnungsKuerzungen, normBlechLaengen, BLECH_LAENGEN, BLECH_SPIEL,
  BLECH_LAENGEN_ZULAESSIG, blechLaengeZulaessig, blechAuswahlVeraltet,
  lagenOberkantenInnen, autoZwischenpunkt, normZwischenpunkte, zwischenpunkteSegment,
  wirksameZwischenpunkte, vorgabeZwischenpunkt, einlegeblechVorgabe, COURSE,
  lagenKanten, wandLagenKanten, hoehenZerlegung, AUSGLEICH_KONFLIKT,
  AUSGLEICH_ACHSVERSATZ, AUSGLEICH_MAX_ABSTAND, AUSGLEICH_RASTER, rundeAusgleich, AUSGLEICH_ACHSMASS, AUSGLEICH_PLATTE_B,
  AUSGLEICH_KANTENABSTAND, verteileAusgleichspunkte, normAusgleichspunkte, ausgleichAbstandBefunde,
  DECKENANSCHLUSS_MAX_MM, verteileDeckenanschluss, deckenanschlussLuecken, normDeckenanschluss,
  DECKENANSCHLUSS_RANDFELD, deckenanschlussRand, deckenanschlussAbstand,
  DECKENANSCHLUSS_DA3_AB_FELDERN, deckenanschlussKurzwand, istTAnschluss,
} from "../../docs/shared/sembla-core.js";
// Der Auslegungsadapter gehoert zum Paritaetsvertrag: `psOf()` ist eine WHITELIST, und ein
// dort fehlendes Feld faellt in jeder Iteration still weg. Deshalb wird der ECHTE Adapter
// geladen und nicht nachgebaut.
import { autoAuslegung, nachweisPruefen } from "../../docs/shared/sembla-engine.js";

const FIX = join(dirname(fileURLToPath(import.meta.url)), "fixtures");
let pass = 0, fail = 0;
const t = (name, fn) => { try { fn(); pass++; console.log("  ok  " + name); }
  catch (e) { fail++; console.log("FAIL  " + name + "\n        " + e.message); } };
const assert = (c, m) => { if (!c) throw new Error(m || "assertion failed"); };
function deepEqual(a, b, path = "") {
  if (a === b) return;
  if (typeof a !== typeof b) throw new Error(`Typ-Mismatch @${path}: ${typeof a} vs ${typeof b}`);
  if (Array.isArray(a) || Array.isArray(b)) {
    assert(Array.isArray(a) && Array.isArray(b), `Array-Mismatch @${path}`);
    assert(a.length === b.length, `Laenge @${path}: ${a.length} vs ${b.length}`);
    for (let i = 0; i < a.length; i++) deepEqual(a[i], b[i], `${path}[${i}]`);
    return;
  }
  if (a && b && typeof a === "object") {
    const ka = Object.keys(a).sort(), kb = Object.keys(b).sort();
    assert(ka.length === kb.length && ka.every((k, i) => k === kb[i]),
      `Keys @${path}: [${ka}] vs [${kb}]`);
    for (const k of ka) deepEqual(a[k], b[k], `${path}.${k}`);
    return;
  }
  throw new Error(`Wert @${path}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`);
}

console.log("PARITAET gegen goldene Python-Fixtures:");
for (const key of Object.keys(REFERENCE_WALLS)) {
  t(`${key} == fixture`, () => {
    const golden = JSON.parse(readFileSync(join(FIX, `${key}.json`), "utf8"));
    deepEqual(buildReference(key), golden);
  });
}

console.log("REGELN & EIGENSCHAFTEN:");
t("alle Referenzwaende buildable", () => {
  for (const k of Object.keys(REFERENCE_WALLS)) assert(isBuildable(buildReference(k)), k);
});
t("Versatz fuer N nicht durch 3 teilbar", () => {
  for (let n = 2; n <= 40; n++) {
    if (FORBIDDEN_N.has(n) || n % 3 === 0) continue;
    const w = buildWall("t", n * GRID, 2000, []);
    assert(w.validation.versatz_ok && isBuildable(w), `N=${n}`);
  }
});
t("Versatz bei Vielfachen von 3 erzwungen", () => {
  for (const n of [6, 9, 12, 15, 18]) {
    const w = buildWall("t", n * GRID, 2000, []);
    assert(w.validation.versatz_ok && isBuildable(w) && w.bom.i2 > 0, `N=${n}`);
  }
});
t("i3 maximiert fuer N nicht durch 3 (i2 je Lage = {1:2,2:1})", () => {
  const per = { 1: 2, 2: 1 };
  for (let n = 5; n < 30; n++) { if (FORBIDDEN_N.has(n) || n % 3 === 0) continue;
    const w = buildWall("t", n * GRID, 1000, []);
    assert(w.bom.i2 === 5 * per[n % 3], `N=${n}`); }
});
t("i2 nur an den Enden (auch bei erzwungenem Versatz)", () => {
  for (const n of [5,6,7,8,9,10,12,15]) {
    const w = buildWall("t", n*GRID, 800, []);
    for (const c of w.courses) {
      const types=c.stones.map(s=>s.type); let i=0,j=types.length;
      while(i<j && types[i]==='i2') i++;
      while(j>i && types[j-1]==='i2') j--;
      assert(!types.slice(i,j).includes('i2'), `N=${n} L${c.lage}: ${types}`);
    }
  }
});
t("N=4 nicht buildable", () => {
  const w = buildWall("starr", 4 * GRID, 800, []);
  assert(!isBuildable(w) && w.validation.invalid_segments.length > 0);
});
t("Saeulen auf Kammer-Lattice", () => {
  for (const c of buildReference("ref3_wand_fenster").tension_columns)
    assert(c.x_mm === CHAMBER_OFFSET + GRID * c.k, `k=${c.k}`);
});
t("beide Wandenden spaetestens in Feld 3 gespannt + neben Tuer haben Saeulen", () => {
  // [V-3]/[V-11]/[V-12] (29.10.2026): Steinmitte (1 bzw. N-2), [V-11] am i2-Rand oder nach
  // KKI 2 Feld 1 UND Feld 3 des ersten/letzten i3 (dann liegt eine Achse im Randfeld).
  for (const key of Object.keys(REFERENCE_WALLS)) {
    const w = buildReference(key);
    const ks = w.tension_columns.map(c => c.k).sort((x, y) => x - y);
    assert(ks[0] <= 2 && ks.at(-1) >= w.N_grid - 3, `${key}: Wandenden ${JSON.stringify(ks)}`);
  }
  const w = buildReference("ref2_wand_tuer");
  const ks = new Set(w.tension_columns.map(c => c.k));
  const op = w.openings[0];
  assert(ks.has(op.g0 - 1) && ks.has(op.g1), "neben Tuer");
});
t("kein Segment in der Oeffnung; über/unter Öffnung vorhanden; Abstand<=375 ok", () => {
  const w = buildReference("ref3_wand_fenster");
  const op = w.openings[0];
  for (const c of w.tension_columns) for (const g of c.segments) {
    const inx = op.g0 <= c.k && c.k < op.g1, iny = g.lage0 < op.l1 && g.lage1 > op.l0;
    assert(!(inx && iny), "Segment in Öffnung");
  }
  const span = w.tension_columns.filter(c => op.g0 <= c.k && c.k < op.g1);
  assert(span.some(c => c.segments.some(g => g.lage1 <= op.l0)), "keine Vorspannung unter Fenster");
  assert(span.some(c => c.segments.some(g => g.lage0 >= op.l1)), "keine Vorspannung über Fenster");
  assert(w.validation.tension_span_ok);
});
// ---- [V-3]/[V-11]/[V-12] Grundachsen aus den KOPFSTEINEN (Fassung 29.10.2026) ----
// Miro R01 (Felix Bauroth, 28./29.10.2026): SA 2, KKI 2, SA 3a (#122), SA 3b/KKI 5. DIESELBEN
// Faelle stehen in test_sembla_core.py; die Achslisten sind eingefroren, weil genau ihre Lage die
// Fachregel ist. Der Abgleich mit dem echten Python-Orakel steht weiter unten.
const ksOf = (ps, L = 2000, ops = [], H = 2600, steps = [], aus = false) =>
  buildWall("sa", L, H, ops, null, ps, steps, null, aus).tension_columns.map(c => c.k);
const obenOf = (L, H = 2600, ops = [], aus = false) =>
  buildWall("ob", L, H, ops, null, null, [], null, aus).courses.at(-1).stones.map(s => (s.x1 - s.x0) / GRID);

t("[V-12] KKI-2-Skizze: erster i3 in Feld 1 und Feld 3 statt Mitte + Zusatzachse", () => {
  deepEqual(obenOf(3750, 3000), Array(10).fill(3));
  deepEqual(ksOf({ max_span_grid: 3 }, 3750, [], 3000), [0, 2, 4, 7, 10, 13, 16, 19, 22, 25, 28]);
});
t("[V-12] spiegelbildlich am Wandende; unter einem i2-Kopfstein genuegt eine Achse", () => {
  deepEqual(obenOf(2000), [2, 2, 3, 3, 3, 3]);
  deepEqual(ksOf({ max_span_grid: 3 }, 2000), [1, 3, 5, 8, 11, 13, 15]);
});
t("[V-3] Bezugslage ist die OBERSTE Lage, nicht die unterste", () => {
  deepEqual(obenOf(2000, 2400), [3, 3, 3, 3, 2, 2]);
  const ks = ksOf({ max_span_grid: 3 }, 2000, [], 2400);
  // [V-15] (11.12.2026): keine Nachbarachsen — der innere i2 [12,14) wird bei 12 gehalten, nicht 13 neben 14.
  deepEqual(ks, [0, 2, 4, 7, 10, 12, 14]);
  for (const m of [4, 7, 10]) assert(ks.includes(m), `i3-Mitte ${m} fehlt`);
});
t("[V-3] die Ausgleichslage ist die oberste Lage (Entscheid 29.10.2026)", () => {
  deepEqual(obenOf(2000, 2500, [], true), obenOf(2000, 2600));
  deepEqual(ksOf({ max_span_grid: 3 }, 2000, [], 2500, [], true), ksOf({ max_span_grid: 3 }, 2000));
});
t("[V-11] i2-Stapel: beide Kammern (SA 3a, #122)", () => {
  deepEqual(obenOf(2 * GRID), [2]);
  deepEqual(ksOf({ max_span_grid: 3 }, 2 * GRID), [0, 1]);
});
t("[V-3] i3-Stapel: eine Achse mittig (SA 3b, KKI 5)", () => {
  deepEqual(obenOf(3 * GRID), [3]);
  deepEqual(ksOf({ max_span_grid: 3 }, 3 * GRID), [1]);
});
t("[V-11] i2 am Anfang der obersten Lage: 2. Rasterachse", () => {
  deepEqual(obenOf(5 * GRID), [2, 3]);
  deepEqual(ksOf({ max_span_grid: 3 }, 5 * GRID), [1, 3]);
});
t("[V-11] ein i2 im Inneren der obersten Lage erzeugt KEINE Grundachse", () => {
  const ks = ksOf({ max_span_grid: 3 }, 2000, [], 2400);
  assert(ks.includes(14), "letzter i2 -> 2. Rasterachse von rechts");
  // [V-15] (11.12.2026): gehalten wird er bei 12 (nicht 13 direkt neben 14).
  assert(ks.includes(12) && !ks.includes(13), "[V-2] im inneren i2-Kopfstein [12,14)");
});
t("[V-12] jeder i3 der obersten Lage symmetrisch; [V-2]/[V-4] bleiben erfuellt", () => {
  for (let N = 2; N <= 40; N++) for (const H of [2200, 2400, 2600]) for (const sp of [1, 2, 3]) {
    const w = buildWall("sym", N * GRID, H, [], null, { max_span_grid: sp });
    const ks = new Set(w.tension_columns.map(c => c.k));
    assert(w.validation.ungehaltene_steine.length === 0 && w.validation.tension_span_ok, `N=${N} H=${H} sp=${sp}`);
    for (const st of w.courses.at(-1).stones) {
      const a = st.x0 / GRID;
      if ((st.x1 - st.x0) / GRID !== 3) continue;
      assert(ks.has(a) === ks.has(a + 2) && (ks.has(a + 1) || ks.has(a)), `N=${N} H=${H} sp=${sp}: i3 [${a},${a + 3})`);
    }
  }
});
t("[V-12] Mitte entfaellt nur, wenn [V-4] 2 Raster erlaubt", () => {
  // [V-15] (11.12.2026): ohne Nachbarachsen (vorher 1,3,4,6,8,10,12,13,15).
  deepEqual(ksOf({ max_span_grid: 2 }, 2000), [0, 2, 4, 6, 8, 10, 12, 14]);
  deepEqual(ksOf({ max_span_grid: 1 }, 2000), Array.from({ length: 15 }, (_, i) => i + 1));
});
t("[V-12] Zusatzachse an einer Oeffnung bleibt, die Gegenseite wird ergaenzt", () => {
  // [V-15] (11.12.2026): die Kantenachse 4 bleibt, statt 3 neben ihr wird der erste i3 in Feld 1+3 gespannt.
  deepEqual(ksOf({ max_span_grid: 3 }, 2000, [new Opening(5, 11, 0, 10, "tuer")]), [0, 2, 4, 6, 8, 11, 13, 15]);
});
t("[V-12] Staffelung: Kopfsteine an der lokalen Oberkante", () => {
  deepEqual(ksOf({ max_span_grid: 3 }, 3000, [], 2600, [{ x0_mm: 1500, x1_mm: 3000, height_mm: 1600 }]),
    // [V-7] entfallen, [V-15] (11.12.2026): keine Zusatzachsen beidseitig der Stufe, keine Nachbarachsen.
    [0, 2, 4, 7, 10, 12, 14, 17, 20, 22]);
});
t("[V-3] JEDE i3-Mitte der obersten Lage ist Grundachse — oder Feld 1 und 3 ([V-12])", () => {
  for (const L of [2000, 5000, 3000]) {
    const w = buildWall("v3", L, 2600, [], null, { max_span_grid: 3 });
    const ks = new Set(w.tension_columns.map(c => c.k));
    const i3 = w.courses.at(-1).stones.filter(s => (s.x1 - s.x0) / GRID === 3).map(s => s.x0 / GRID);
    assert(i3.length > 0, `Testwand L=${L} ohne i3 in der obersten Lage`);
    for (const a of i3) assert(ks.has(a + 1) || (ks.has(a) && ks.has(a + 2)), `L=${L}: i3 [${a},${a + 3})`);
  }
  for (const key of Object.keys(REFERENCE_WALLS)) {
    const w = buildReference(key);
    const ks = new Set(w.tension_columns.map(c => c.k));
    for (const s of w.courses.at(-1).stones) {
      const a = s.x0 / GRID;
      if ((s.x1 - s.x0) / GRID === 3)
        assert(ks.has(a + 1) || (ks.has(a) && ks.has(a + 2)), `${key}: i3 [${a},${a + 3})`);
    }
  }
});
t("[V-5] abgeloest: die gespeicherte Startachse wirkt nicht mehr (M5)", () => {
  for (const L of [2 * GRID, 4 * GRID, 5 * GRID, 2000, 3000]) {
    const a = buildWall("sa0", L, 2600, [], null, { max_span_grid: 3, start_axis_grid: 0 });
    const b = buildWall("sa1", L, 2600, [], null, { max_span_grid: 3, start_axis_grid: 1 });
    deepEqual(a.tension_columns, b.tension_columns);
    // Das Feld bleibt lesbarer Altbestand — es wird nur nicht mehr angewendet ([N5]).
    assert(a.prestress.start_axis_grid === 0 && b.prestress.start_axis_grid === 1,
      `L=${L}: Feld muss unveraendert mitreisen`);
  }
  const ohne = buildWall("ohne", 2000, 2600, [], null, { max_span_grid: 3 });
  deepEqual(ohne.tension_columns.map(c => c.k), [1, 3, 5, 8, 11, 13, 15]);
});
t("Zusatzachsen bleiben additiv, columns_grid hat Vorrang", () => {
  // [M6] Oeffnungskanten ([V-8]) ergaenzen die Grundachsen weiterhin.
  const op = [new Opening(5, 11, 0, 10, "tuer")];
  const w = buildWall("sa", 2000, 2600, op, null, { max_span_grid: 3 });
  const ks = new Set(w.tension_columns.map(c => c.k));
  assert(ks.has(4) && ks.has(11), "Oeffnungskanten");
  assert(ks.has(13) && ks.has(15) && !ks.has(14), "letzter i3 in Feld 1 und 3 (KKI 2)");
  // [N1]/[V-9] Manuelle Achsen werden weder ergaenzt noch verschoben.
  const m = buildWall("sa", 2000, 2600, [], null,
    { max_span_grid: 3, start_axis_grid: 1, columns_grid: [0, 8, 15] });
  deepEqual(m.tension_columns.map(c => c.k), [0, 8, 15]);
});
// [V-2] MUSS: jeder Stein jeder Lage wird von mindestens einer Spannachse durchgangen.
const ungehalten = (w) => {
  const ks = new Set(w.tension_columns.map(c => c.k));
  const out = [];
  for (const c of w.courses) for (const st of c.stones) {
    const a = st.x0 / 125, b = st.x1 / 125;
    let hit = false; for (let k = a; k < b; k++) if (ks.has(k)) { hit = true; break; }
    if (!hit) out.push([c.lage, a, b]);
  }
  return out;
};
t("[V-2] jeder Stein wird von einer Spannachse gehalten (Referenzwaende)", () => {
  for (const key of Object.keys(REFERENCE_WALLS)) {
    const w = buildReference(key);
    assert(ungehalten(w).length === 0, `${key}: ${JSON.stringify(ungehalten(w))}`);
    assert(w.validation.ungehaltene_steine.length === 0, key);
  }
});
t("[V-2] traegt auch ohne Maximalabstand ([V-4] abgeschaltet)", () => {
  for (const [L, H] of [[2000, 2400], [2500, 2400], [3000, 2600], [5000, 3000], [10000, 2800]])
    for (const sa of [0, 1]) {
      const w = buildWall("v2", L, H, [], null, { max_span_grid: 999, start_axis_grid: sa });
      assert(ungehalten(w).length === 0, `${L}x${H} sa=${sa}: ${JSON.stringify(ungehalten(w))}`);
    }
});
t("[V-2] gilt bei Oeffnungen und Staffelung", () => {
  const a = buildWall("v2o", 4000, 2600, [new Opening(8, 16, 0, 11, "tuer")], null, { max_span_grid: 3 });
  assert(ungehalten(a).length === 0, JSON.stringify(ungehalten(a)));
  const b = buildWall("v2s", 3000, 2600, [], null, { max_span_grid: 3 }, [{ x0_mm: 1500, x1_mm: 3000, height_mm: 1600 }]);
  assert(ungehalten(b).length === 0, JSON.stringify(ungehalten(b)));
});
t("[V-9] manuelle Achsen: [V-2]-Verletzung wird gemeldet, nicht still korrigiert", () => {
  const w = buildWall("v9", 2000, 2600, [], null, { columns_grid: [0, 15] });
  assert(JSON.stringify(w.tension_columns.map(c => c.k)) === "[0,15]", "Vorrang der manuellen Achsen");
  assert(w.validation.ungehaltene_steine.length > 0, "Verletzung muss gemeldet werden");
  assert(w.validation.buildable, "kein Baubarkeitsausschluss");
});
t("Ablaengen: 2600mm -> 3 Stangen (durchgehendes Segment)", () => {
  const c = buildWall("t", 1000, 2600, []).tension_columns[0];
  assert(c.durchgehend, "durchgehend");
  const g = c.segments[0];
  assert(g.gewindestangen === 3 && g.verbindungsmuttern === 2);
  assert(g.letzte_stange_mm === 2600 - 2 * ROD && g.verschnitt_mm === 3 * ROD - 2600);
});

console.log("FEHLERFAELLE:");
const throws = (Err, fn) => { try { fn(); return false; } catch (e) { return e instanceof Err; } };
t("Laenge nicht im Raster -> Fehler", () => assert(throws(InvalidDimensionError, () => buildWall("x", 300, 2000))));
t("Hoehe nicht im Lagenraster -> Fehler", () => assert(throws(InvalidDimensionError, () => buildWall("x", 1000, 250))));
t("zu kurz -> Fehler", () => assert(throws(InvalidDimensionError, () => buildWall("x", 125, 2000))));
t("Oeffnung ausserhalb -> Fehler", () => assert(throws(InvalidOpeningError, () => buildWall("x", 1000, 2000, [new Opening(2, 99, 0, 5)]))));
t("Oeffnungen ueberlappen -> Fehler", () => assert(throws(InvalidOpeningError, () => buildWall("x", 4000, 2600, [new Opening(2, 10, 0, 8), new Opening(6, 14, 0, 8)]))));
t("kaputte Oeffnungsgeometrie -> Fehler", () => assert(throws(InvalidOpeningError, () => new Opening(6, 4, 0, 5))));

t("Gewindestangenlänge: Default 1100, parametrisierbar", () => {
  const a = buildWall("a", 1000, 2600, []);
  const b = buildWall("b", 1000, 2600, [], null, { rod_mm: 600 });
  assert(a.rod_mm === 1100, "default rod_mm");
  assert(b.rod_mm === 600, "custom rod_mm");
  const sa = a.tension_columns[0].segments[0], sb = b.tension_columns[0].segments[0];
  assert(sb.gewindestangen > sa.gewindestangen, "kürzere Stange -> mehr Stangen");
  assert(sb.verbindungsmuttern === sb.gewindestangen - 1, "Muttern = Stangen-1");
  assert(sb.verschnitt_mm === sb.gewindestangen * 600 - (sb.z1_mm - sb.z0_mm), "Verschnitt korrekt");
});
t("Gewindestangenlänge: ungültig -> Default", () => {
  assert(buildWall("a", 1000, 2600, [], null, { rod_mm: 0 }).rod_mm === 1100);
  assert(buildWall("a", 1000, 2600, [], null, { rod_mm: -5 }).rod_mm === 1100);
});

// ---- Zuschnitt aus ausgewaehlten Standardlaengen ([Z-2]/[Z-5]) ----
// DIESELBEN Faelle stehen wortgleich in test_sembla_core.py — sie sind der Paritaetsvertrag
// der Kombinationsregel zwischen Betriebskopie und Python-Orakel.
console.log("ZUSCHNITT [Z-2]/[Z-5] (Paritaetsvertrag mit dem Python-Orakel):");
const kurz = (r) => r.stuecke.map(s => s.len_mm + (s.art === "sonder" ? "S/" + s.quelle_mm : "")).join("+");
t("170 cm aus 100/50 -> 100+50+20 (Sonderzuschnitt aus 50)", () => {
  const r = kombiniereLaengen(1700, [1000, 500]);
  assert(kurz(r) === "1000+500+200S/500", kurz(r));
  assert(r.konflikt === null);
});
t("Eingabereihenfolge und Doppelte ohne Wirkung", () => {
  assert(kurz(kombiniereLaengen(1700, [500, 1000, 500])) === "1000+500+200S/500");
});
t("exakt teilbar -> nur Standardstuecke", () => {
  assert(kurz(kombiniereLaengen(3000, [1000])) === "1000+1000+1000");
});
t("Bedarf < kleinste Groesse -> Sonderzuschnitt aus kleinstem geeigneten Produkt", () => {
  assert(kurz(kombiniereLaengen(400, [1000, 600])) === "400S/600");
});
t("[Z-5] unloesbares Restmaß wird gemeldet, nie still ausgegeben", () => {
  const r = kombiniereLaengen(1200, [1100]);
  assert(kurz(r) === "1100+100S/1100", kurz(r));
  assert(r.konflikt === "mindestmass");
  const alt = kombiniereLaengen(1200, [1100, 500]);
  assert(alt.konflikt === null && alt.stuecke.every(s => s.len_mm >= 200), kurz(alt));
});
t("ohne Standardlaenge: Konflikt statt erfundener Laenge", () => {
  const r = kombiniereLaengen(1700, []);
  assert(r.stuecke.length === 0 && r.konflikt === "keine_standardlaenge");
});
t("quelleFuerMass = kleinstes geeignetes Ausgangsprodukt", () => {
  assert(quelleFuerMass(400, [1000, 500, 300]) === 500);
  assert(quelleFuerMass(1500, [1000, 500]) === null);
});
t("Laengensatz reist im Wandelement mit, rod_mm = groesste Groesse", () => {
  const w = buildWall("z", 1000, 2600, [], null, { rod_lengths_mm: [600, 1000] });
  assert(JSON.stringify(w.prestress.rod_lengths_mm) === "[1000,600]");
  assert(w.rod_mm === 1000);
  const sg = w.tension_columns[0].segments[0];
  assert(kurz({ stuecke: sg.stuecke }) === "1000+1000+600", kurz({ stuecke: sg.stuecke }));
  assert(sg.gewindestangen === 3 && sg.verbindungsmuttern === 2 && sg.verschnitt_mm === 0);
});
t("Fallback ohne Laengensatz ist bit-genau der Altstand", () => {
  for (const h of [2000, 2200, 2400, 2600, 3000, 3400]) {
    const sg = buildWall("f", 1000, h, []).tension_columns[0].segments[0];
    const st = Math.ceil(h / ROD);
    assert(sg.gewindestangen === st && sg.letzte_stange_mm === h - (st - 1) * ROD
      && sg.verschnitt_mm === st * ROD - h, "h=" + h);
  }
});

// ---- Bodenblech aus Standardlaengen ([A-10]/[A-11]/[A-12]) ----
// DIESELBEN Faelle stehen wortgleich in test_sembla_core.py — sie sind der Paritaetsvertrag
// der Bodenblech-Zerlegung zwischen Betriebskopie und Python-Orakel.
console.log("BODENBLECH [A-10]/[A-11]/[A-12] (Paritaetsvertrag mit dem Python-Orakel):");
const blechKurz = (w) => w.base_plate.teile
  .map(tl => tl.raster_mm + "/" + tl.bauteil_mm + (tl.art === "sonder" ? "S" : "")).join("+");
t("[A-10] Fallback ist der zulaessige Satz 1250/625/375/250 mm (Felix 08.12.2026)", () => {
  assert(JSON.stringify(BLECH_LAENGEN_ZULAESSIG) === "[1250,625,375,250]", "Satz");
  assert(JSON.stringify(BLECH_LAENGEN) === "[1250,625,375,250]", "Fallback = Satz");
  const w = buildWall("bb", 5000, 2600, []);
  assert(JSON.stringify(w.prestress.blech_lengths_mm) === "[1250,625,375,250]",
    JSON.stringify(w.prestress.blech_lengths_mm));
  assert(JSON.stringify(normBlechLaengen([1250, 300, 1500, 1000, 1000, 0, 625]))
    === "[1250,625]", "nur zulaessige Laengen");
});
t("[A-10] alte Auswahl mit 1125/875 wird GANZ auf den zulaessigen Satz zurueckgesetzt", () => {
  const w = buildWall("bba", 5000, 2600, [], null, { blech_lengths_mm: [1250, 1125, 875, 375, 250] });
  assert(JSON.stringify(w.prestress.blech_lengths_mm) === "[1250,625,375,250]",
    JSON.stringify(w.prestress.blech_lengths_mm));
  assert(!w.base_plate.teile.some(tl => tl.raster_mm === 1125 || tl.raster_mm === 875), blechKurz(w));
  // Felix 08.12.2026: 1125 + 625 hiess bisher „nur 625" und Reststuecke — jetzt der ganze Satz.
  const r = buildWall("bbr", 3000, 2600, [], null, { blech_lengths_mm: [1125, 625] });
  assert(JSON.stringify(r.prestress.blech_lengths_mm) === "[1250,625,375,250]",
    JSON.stringify(r.prestress.blech_lengths_mm));
  assert(r.base_plate.teile.every(tl => tl.art === "standard"), blechKurz(r));
  // Bewusst eingeschraenkt (nur zulaessige Laengen) bleibt unveraendert — auch mit Reststueck.
  const b = buildWall("bbb", 3000, 2600, [], null, { blech_lengths_mm: [625] });
  assert(JSON.stringify(b.prestress.blech_lengths_mm) === "[625]", JSON.stringify(b.prestress.blech_lengths_mm));
  assert(b.base_plate.teile.some(tl => tl.art === "sonder"), blechKurz(b));
  assert(blechAuswahlVeraltet([1125, 625]) && !blechAuswahlVeraltet([625]) && !blechAuswahlVeraltet([]),
    "blechAuswahlVeraltet");
  // Bleibt nach dem Filter nichts uebrig, gilt der zulaessige Satz (kein Sonderzuschnitt).
  const n = buildWall("bbn", 5000, 2600, [], null, { blech_lengths_mm: [1125, 875] });
  assert(JSON.stringify(n.prestress.blech_lengths_mm) === "[1250,625,375,250]",
    JSON.stringify(n.prestress.blech_lengths_mm));
  assert(n.base_plate.teile.every(tl => tl.art === "standard"), blechKurz(n));
  assert(!("bodenblech_sonderzuschnitte" in n.validation), "kein Pruefhinweis");
  // Auch die reine Zerlegung verbaut eine unzulaessige Laenge nie.
  assert(zerlegeBodenblech(2625, [1125, 875, 375], []).teile.every(tl => tl.raster_mm === 375),
    "nur 375");
  assert(!blechLaengeZulaessig(1125) && !blechLaengeZulaessig(875) && blechLaengeZulaessig(625),
    "blechLaengeZulaessig");
});
t("[A-10] jede Rasterlaenge ab 250 mm geht mit dem Satz exakt auf", () => {
  for (let n = 2; n <= 48; n++)
    assert(zerlegeBodenblech(n * GRID, BLECH_LAENGEN, []).teile.every(tl => tl.art === "standard"),
      "Sonderzuschnitt bei " + n * GRID);
});
t("[A-10]/[A-11] 5000-mm-Wand: nur Standardteile, Summe = Wandlaenge, stossfrei", () => {
  const w = buildWall("bb5", 5000, 2600, [], null, { top_connection: "blech" });
  assert(blechKurz(w) === "625/623+1250/1248+625/623+1250/1248+1250/1248", blechKurz(w));
  assert(!("bodenblech_sonderzuschnitte" in w.validation), "kein Sonderzuschnitt-Hinweis");
  assert(w.base_plate.teile.every(tl => tl.art === "standard"), "nur Standardlaengen");
  assert(w.base_plate.teile.reduce((a, tl) => a + tl.raster_mm, 0) === 5000, "Summe");
  assert(w.base_plate.module === 5 && w.bom.stahlblech_module === 5 + w.top_plate.module, "Aggregat");
  assert(w.validation.blech_konflikte.length === 0, "keine Konflikte");
  // Das Ausweichen ist echt: 4x1250 waere groesser, liegt aber auf dem Steinstoss bei Raster 10.
  const fugen = new Set(w.courses[0].joints_grid);
  assert(fugen.has(10), "Gegenprobe: Raster 10 IST ein Steinstoss");
  let x = 0;
  for (const tl of w.base_plate.teile) { x += tl.raster_mm;
    assert(x >= 5000 || !fugen.has(x / GRID), "Stoss auf Steinstoss bei " + x); }
});
t("[A-12] jedes Teil fuehrt Rastermass und Bauteilmass (Rastermass - 2 mm)", () => {
  for (const L of [1000, 2000, 3000, 5000, 250]) {
    const w = buildWall("bbm", L, 2600, []);
    assert(w.base_plate.teile.every(tl => tl.bauteil_mm === tl.raster_mm - BLECH_SPIEL), "L=" + L);
    assert(w.base_plate.teile.every(tl => tl.raster_mm % GRID === 0), "Raster L=" + L);
  }
});
t("[A-11] kein stossfreies Ausweichen moeglich -> deterministisch + benannter Konflikt", () => {
  const w = buildWall("bb1250", 5000, 2600, [], null, { blech_lengths_mm: [1250] });
  assert(blechKurz(w) === "1250/1248+1250/1248+1250/1248+1250/1248", blechKurz(w));
  assert(JSON.stringify(w.validation.blech_konflikte)
    === '[{"grund":"stoss_auf_steinstoss","x_mm":1250,"grid":10}]',
    JSON.stringify(w.validation.blech_konflikte));
  assert(w.validation.buildable, "kein Baubarkeitsausschluss");
});
t("[A-10] nicht deckbare Laenge -> genau EIN gekennzeichneter Sonderzuschnitt", () => {
  // Seit der Vorratssatz 250 mm fuehrt, deckt ihn eine 250er Wand exakt ab. Der Sonderpfad
  // wird deshalb ueber einen eingeschraenkten Vorratssatz geprueft: 375 mm passt arithmetisch
  // nicht in 250 mm, also bleibt genau EIN Sonderzuschnitt.
  const w = buildWall("bbs", 250, 2600, [], null, { blech_lengths_mm: [375] });
  assert(blechKurz(w) === "250/248S", blechKurz(w));
  assert(w.base_plate.teile.filter(tl => tl.art === "sonder").length === 1, "genau einer");
  // [A-10] (08.12.2026) Jeder Sonderzuschnitt ist zugleich ein Pruefhinweis.
  assert(JSON.stringify(w.validation.bodenblech_sonderzuschnitte)
    === '[{"x0_mm":0,"x1_mm":250,"raster_mm":250,"bauteil_mm":248}]',
    JSON.stringify(w.validation.bodenblech_sonderzuschnitte));
  assert(w.validation.blech_konflikte.length === 0 && w.validation.buildable, "kein Konflikt");
});
t("[A-10] ausdruecklich leerer Vorratssatz: gemeldet, keine Laenge erfunden", () => {
  const w = buildWall("bb0", 5000, 2600, [], null, { blech_lengths_mm: [] });
  assert(JSON.stringify(w.prestress.blech_lengths_mm) === "[]", "leer bleibt leer");
  assert(blechKurz(w) === "5000/4998S", blechKurz(w));
  assert(w.validation.blech_konflikte.some(k => k.grund === "keine_standardlaenge"), "gemeldet");
});
t("[A-11] `blech_mm` bleibt allein die Kopfblech-Modullaenge", () => {
  const a = buildWall("bbk", 3000, 2600, [], null, { top_connection: "blech" });
  const b = buildWall("bbk", 3000, 2600, [], null, { blech_mm: 500, top_connection: "blech" });
  assert(blechKurz(a) === blechKurz(b), "Spannblech unten unabhaengig von blech_mm");
  assert(b.top_plate.module === 6 && a.top_plate.module === 3, "Kopfblech folgt blech_mm");
});
// [A-2]/#92: DEFAULT ist die Spannplatte. Geprueft werden alle Faelle nebeneinander —
// fehlend, leer, ungueltig und ausdruecklich `blech`. Das Python-Orakel traegt denselben
// Default (`sembla_core.py`), sodass die Paritaetsfixtures unveraendert bleiben.
t("[A-2] oberer Anschluss: Default Spannplatte, `blech` nur ausgesprochen", () => {
  const fehlt = buildWall("a2f", 2000, 2600, []);
  const leer = buildWall("a2l", 2000, 2600, [], null, {});
  const falsch = buildWall("a2x", 2000, 2600, [], null, { top_connection: "kopfblech" });
  const blech = buildWall("a2b", 2000, 2600, [], null, { top_connection: "blech" });
  for (const w of [fehlt, leer, falsch]) {
    assert(w.prestress.top_connection === "spannplatte", w.name + ": " + w.prestress.top_connection);
    assert(w.top_plate === null, w.name + ": kein Kopfblech");
  }
  assert(blech.prestress.top_connection === "blech" && blech.top_plate !== null,
    "ausdruecklich gewaehltes Kopfblech bleibt erhalten");
});
// Gegenfall der Abnahme: die frueher benutzte Tiefensuche nahm einen Sonderabschluss als
// Erfolg und brach damit im ersten grossen Ast ab — 1000+625+625+250S —, obwohl 4 x 625 exakt
// deckt. [A-10] verlangt: existiert IRGENDEINE exakte Standardkombination, entsteht KEIN
// Sonderzuschnitt.
t("[A-10] exakte Standardkombination schlaegt jeden Sonderzuschnitt (2500 aus 1000/625/375)", () => {
  const r = zerlegeBodenblech(2500, [1000, 625, 375], []);
  assert(r.teile.map(tl => tl.raster_mm).join("+") === "625+625+625+625",
    JSON.stringify(r.teile.map(tl => tl.raster_mm)));
  assert(r.teile.every(tl => tl.art === "standard"), "kein Sonderzuschnitt");
  assert(r.teile.reduce((a, tl) => a + tl.raster_mm, 0) === 2500 && r.konflikte.length === 0);
});
t("[A-10] exakte Kombination schlaegt die reine Groessenpraeferenz (750 aus dem Satz)", () => {
  // Groesste zuerst ergaebe 625+125S (davon einer Sonder); exakt sind 2 x 375.
  const r = zerlegeBodenblech(750, BLECH_LAENGEN, []);
  assert(r.teile.map(tl => tl.raster_mm).join("+") === "375+375",
    JSON.stringify(r.teile.map(tl => tl.raster_mm)));
  assert(r.teile.every(tl => tl.art === "standard") && r.konflikte.length === 0);
});
t("[A-11] Stossregel schlaegt die geringste Teilezahl (2500, Steinstoss auf Raster 10)", () => {
  // Ohne Stoss ist 1250+1250 die kuerzeste exakte Kombination; der Steinstoss bei 1250 mm
  // sperrt sie, also gilt die kuerzeste STOSSFREIE exakte Kombination — und die ist laenger.
  assert(zerlegeBodenblech(2500, BLECH_LAENGEN, []).teile.map(tl => tl.raster_mm).join("+")
    === "1250+1250", "Gegenprobe ohne Stoss");
  const r = zerlegeBodenblech(2500, BLECH_LAENGEN, [10]);
  assert(r.teile.map(tl => tl.raster_mm).join("+") === "625+1250+625",
    JSON.stringify(r.teile.map(tl => tl.raster_mm)));
  assert(r.teile.every(tl => tl.art === "standard"), "kein Sonderzuschnitt zum Ausweichen");
  assert(r.konflikte.length === 0, "stossfrei, also nichts zu melden");
});
t("zerlegeBodenblech ist eine reine Funktion (ohne Stossmenge keine Konflikte)", () => {
  const r = zerlegeBodenblech(3000, BLECH_LAENGEN, []);
  assert(r.teile.map(tl => tl.raster_mm).join("+") === "1250+1250+250+250", JSON.stringify(r.teile));
  assert(r.konflikte.length === 0);
});

// ---- Verzahnungsbereich ([G-10]/[G-11]/[G-12]) ----
// DIESELBEN Erwartungswerte stehen wortgleich in test_sembla_core.py — sie sind der Paritaetsvertrag.
console.log("VERZAHNUNG [G-10]/[G-11]/[G-12] (Paritaetsvertrag mit dem Python-Orakel):");
t("[G-10] Verzahnung start_parity=0: Lage 0 ausgespart", () => {
  // 1000mm = 8 Raster, 800mm = 4 Lagen
  const w = buildWall("vz0", 1000, 800, [], null, null, [], [{ g0: 0, g1: 3, start_parity: 0 }]);
  assert(w.interlocks.length === 1, "ein gueltiger Bereich");
  assert(w.validation.interlock_fehler.length === 0, "keine Fehler");
  // Lage 0 und 2 (gerade) sind im Bereich [0,3) ausgespart
  // Lage 1 und 3 (ungerade) haben Steine im Bereich [0,3)
  const steineMenge = w.courses.map(c => c.stones.filter(s => s.x0 / GRID < 3).length);
  // Erwartet: gerade Lagen (0, 2) = 0 Steine im Bereich, ungerade Lagen (1, 3) > 0
  assert(steineMenge[0] === 0, `Lage 0 sollte 0 Steine im Bereich haben: ${steineMenge[0]}`);
  assert(steineMenge[1] > 0, `Lage 1 sollte Steine im Bereich haben: ${steineMenge[1]}`);
  assert(steineMenge[2] === 0, `Lage 2 sollte 0 Steine im Bereich haben: ${steineMenge[2]}`);
  assert(steineMenge[3] > 0, `Lage 3 sollte Steine im Bereich haben: ${steineMenge[3]}`);
});
t("[G-10] Verzahnung start_parity=1: Lage 1 ausgespart", () => {
  const w = buildWall("vz1", 1000, 800, [], null, null, [], [{ g0: 0, g1: 3, start_parity: 1 }]);
  assert(w.interlocks.length === 1, "ein gueltiger Bereich");
  const steineMenge = w.courses.map(c => c.stones.filter(s => s.x0 / GRID < 3).length);
  // Erwartet: ungerade Lagen (1, 3) = 0 Steine im Bereich, gerade Lagen (0, 2) > 0
  assert(steineMenge[0] > 0, `Lage 0 sollte Steine im Bereich haben: ${steineMenge[0]}`);
  assert(steineMenge[1] === 0, `Lage 1 sollte 0 Steine im Bereich haben: ${steineMenge[1]}`);
  assert(steineMenge[2] > 0, `Lage 2 sollte Steine im Bereich haben: ${steineMenge[2]}`);
  assert(steineMenge[3] === 0, `Lage 3 sollte 0 Steine im Bereich haben: ${steineMenge[3]}`);
});
// [G-11] Fassung 06.11.2026 (Miro R03, Felix Bauroth): die Achsen werden aus dem REAL gelegten
// Verband verteilt. Die Segmente einer Achse haengen weiter nicht an der Verzahnung (Rasterbelegung,
// Verzahnungsfeld gilt als belegt) — dieselbe Achse hat mit und ohne Verzahnung dieselben Segmente.
/** Segmente und Stuecke je Achse — die Teile, die nicht an der Verzahnung haengen duerfen. */
const segKern = (w) => Object.fromEntries(w.tension_columns.map(c => [c.k,
  JSON.stringify(c.segments.map(s => ({ z0: s.z0_mm, z1: s.z1_mm, st: s.stuecke })))]));
function pruefeSegmenteUnabhaengig(ohne, mit, was) {
  const o = segKern(ohne), m = segKern(mit);
  for (const k of Object.keys(m)) if (k in o)
    assert(o[k] === m[k], `${was}: Segmente der Achse ${k} haengen an der Verzahnung`);
}
t("[G-11] Achsen aus dem realen Verband: jeder gebaute Stein gehalten, Segmente unabhaengig", () => {
  const ohne = buildWall("ohneVz", 2000, 2000, [], null, null, []);
  const mit = buildWall("mitVz", 2000, 2000, [], null, null, [], [{ g0: 0, g1: 3, start_parity: 0 }]);
  assert(mit.validation.ungehaltene_steine.length === 0,
    "[V-2] am realen Verband verletzt: " + JSON.stringify(mit.validation.ungehaltene_steine));
  pruefeSegmenteUnabhaengig(ohne, mit, "2000x2000 [0,3) p0");
});
// Regression R03 (Felix Bauroth, 06.11.2026): 2125 x 2600, Verzahnung am Wandanfang, Achsen
// vorher unveraendert 1,3,6,9,12,15 -> die i2 bei Raster 13-14 der ungeraden Lagen ohne Achse.
t("[G-11] Regression R03: 2125x2600 mit Verzahnung am Anfang/Ende ohne ungehaltene Steine", () => {
  const ps = { max_span_grid: 3, rod_lengths_mm: [1050, 820], rod_rest_mm: 100 };
  const ohne = buildWall("r03", 2125, 2600, [], null, ps, []);
  assert(JSON.stringify(ohne.tension_columns.map(c => c.k)) === "[1,3,6,9,12,15]", "ohne Verzahnung unveraendert");
  for (const il of [{ g0: 0, g1: 1 }, { g0: 16, g1: 17 }]) for (const p of [0, 1]) {
    const w = buildWall("r03", 2125, 2600, [], null, ps, [], [{ ...il, start_parity: p }]);
    const was = `[${il.g0},${il.g1}) p${p}`;
    assert(w.validation.ungehaltene_steine.length === 0,
      `${was}: ${JSON.stringify(w.validation.ungehaltene_steine)}`);
    assert(w.validation.tension_span_ok, `${was}: [V-4] verletzt`);
    pruefeSegmenteUnabhaengig(ohne, w, was);
  }
  const a = buildWall("r03", 2125, 2600, [], null, ps, [], [{ g0: 0, g1: 1, start_parity: 0 }]);
  const ks = a.tension_columns.map(c => c.k);
  assert(ks.includes(13) || ks.includes(14), "das i2 bei Raster 13-14 muss eine Achse haben: " + ks);
});
t("[G-11] Sweep: Auto-Verteilung haelt mit Verzahnung jeden realen Stein ([V-2])", () => {
  let n = 0;
  for (let N = 4; N <= 30; N++) for (const h of [1000, 2000, 2600]) for (const p of [0, 1])
    for (const [g0, g1] of [[0, 1], [N - 1, N], [0, 2], [N - 3, N], [Math.floor(N / 2), Math.floor(N / 2) + 1]]) {
      if (g0 <= 0 && g1 >= N) continue;
      let w; try { w = buildWall("sw", N * GRID, h, [], null, null, [], [{ g0, g1, start_parity: p }]); }
      catch (e) { continue; }
      if (!w.interlocks.length) continue;
      n++;
      assert(w.validation.ungehaltene_steine.length === 0,
        `N=${N} h=${h} [${g0},${g1}) p${p}: ${JSON.stringify(w.validation.ungehaltene_steine)}`);
      assert(w.validation.tension_span_ok, `N=${N} h=${h} [${g0},${g1}) p${p}: [V-4]`);
    }
  assert(n > 500, "Sweep zu klein: " + n);
});
t("[G-10] BOM-Steinmenge ist mit Verzahnung reduziert", () => {
  const ohne = buildWall("ohneVz", 1000, 800, [], null, null, []);
  const mit = buildWall("mitVz", 1000, 800, [], null, null, [], [{ g0: 0, g1: 3, start_parity: 0 }]);
  // i2 + i3 muss mit Verzahnung kleiner sein
  const ohneSteine = ohne.bom.i2 + ohne.bom.i3;
  const mitSteine = mit.bom.i2 + mit.bom.i3;
  assert(mitSteine < ohneSteine, `Steinmenge sollte reduziert sein: ${mitSteine} >= ${ohneSteine}`);
  // [G-5]/#143 Die Stossfugen sind die REALEN Steinberuehrungen des ausgesparten Verbands —
  // weniger Steine, also weniger Fugen. Die Achsen folgen nach [G-11] dem realen Verband (eigener Test).
  assert(mit.bom.stossfugen < ohne.bom.stossfugen, `Stossfugen nicht reduziert: ${ohne.bom.stossfugen} vs ${mit.bom.stossfugen}`);
  for (const c of mit.courses) {
    const real = c.stones.filter((st, i) => i && c.stones[i - 1].x1 === st.x0).map(st => st.x0 / 125);
    assert(JSON.stringify(c.joints_grid) === JSON.stringify(real),
      `joints_grid passt nicht zu den Steinen in Lage ${c.lage}`);
  }
});
// ---- #143: Fugenversatz nach Verzahnungsaussparung [G-5] ------------------------------------
/** Reale Stossfugen einer Lage: nur dort, wo zwei Steine einander wirklich beruehren. */
function realeFugen(c) {
  return c.stones.filter((st, i) => i && c.stones[i - 1].x1 === st.x0).map(st => st.x0 / GRID);
}
function pruefeVerband(w, was) {
  for (const c of w.courses) {
    assert(JSON.stringify(c.joints_grid) === JSON.stringify(realeFugen(c)),
      `${was}: joints_grid passt nicht zu den Steinen in Lage ${c.lage}`);
  }
  // Die gemeldeten Verletzungen muessen den REALEN Beruehrungen entsprechen.
  const erwartet = [];
  for (let li = 0; li < w.courses.length - 1; li++) {
    const a = new Set(realeFugen(w.courses[li]));
    const bad = realeFugen(w.courses[li + 1]).filter(x => a.has(x));
    if (bad.length) erwartet.push({ zwischen_lagen: [li, li + 1], fugen_grid: bad });
  }
  assert(w.validation.versatz_ok === (erwartet.length === 0),
    `${was}: versatz_ok=${w.validation.versatz_ok} passt nicht zu ${erwartet.length} realen Verletzungen`);
  assert(JSON.stringify(w.validation.versatz_violations) === JSON.stringify(erwartet),
    `${was}: versatz_violations falsch: ${JSON.stringify(w.validation.versatz_violations)} vs ${JSON.stringify(erwartet)}`);
}
t("[G-5]/#143 gemeldeter Fall 3125x2930 mit Ausgleichslage: Lagen 0/1 versetzt", () => {
  const w = buildWall("vz143", 3125, 2930, [], null, null, [], [{ g0: 24, g1: 25, start_parity: 0 }], true);
  pruefeVerband(w, "3125x2930");
  const f0 = new Set(realeFugen(w.courses[0]));
  assert(!realeFugen(w.courses[1]).some(j => f0.has(j)), "Lage 0/1 fluchten weiterhin");
  assert(w.validation.versatz_ok === true && w.validation.versatz_violations.length === 0,
    "versatz_ok muss zum versetzten Verband passen");
});
t("[G-5]/#143 Verband und Pruefung bleiben konsistent (Hoehen, Paritaeten, Lage der Verzahnung)", () => {
  const faelle = [
    ["3125x2930 Rand p0 + Ausgleich", 3125, 2930, [], [{ g0: 24, g1: 25, start_parity: 0 }], true],
    ["3125x2930 Rand p1 + Ausgleich", 3125, 2930, [], [{ g0: 24, g1: 25, start_parity: 1 }], true],
    ["3125x3000 Rand p0 ohne Ausgleich", 3125, 3000, [], [{ g0: 24, g1: 25, start_parity: 0 }], false],
    ["3125x3000 Rand p1 ohne Ausgleich", 3125, 3000, [], [{ g0: 24, g1: 25, start_parity: 1 }], false],
    ["3125x3000 linker Rand p0", 3125, 3000, [], [{ g0: 0, g1: 1, start_parity: 0 }], false],
    ["3125x3000 innen p0", 3125, 3000, [], [{ g0: 12, g1: 13, start_parity: 0 }], false],
    ["3125x3000 ohne Verzahnung", 3125, 3000, [], [], false],
    ["mit Oeffnung + Randverzahnung", 3125, 3000, [new Opening(8, 14, 2, 8, "fenster")],
      [{ g0: 24, g1: 25, start_parity: 0 }], false],
  ];
  for (const [was, l, h, ops, il, ag] of faelle) {
    pruefeVerband(buildWall("vz", l, h, ops, null, null, [], il, ag), was);
  }
});
t("[G-5]/#143 unaufloesbarer Verband wird gemeldet statt still hingenommen", () => {
  // 17 Raster, Verzahnung [7,10) in den geraden Lagen: die beiden 7er-Abschnitte haben je nur
  // die Fugen {2,4}/{3,5} bzw. {12,14}/{13,15}, die volle Nachbarlage nur {2,5,8,11,14} oder
  // {3,6,9,12,15} — jede Kombination kreuzt. Das MUSS sichtbar werden.
  // (Der fruehere Fall 1000x1000 mit Verzahnung [0,1) war loesbar und ist seit dem
  // Kreuzfugen-Bugfix kreuzfugenfrei, s. u.)
  const w = buildWall("vzKonflikt", 2125, 1000, [], null, null, [], [{ g0: 7, g1: 10, start_parity: 0 }]);
  assert(w.validation.versatz_ok === false, "unaufloesbarer Verband muss versatz_ok=false liefern");
  assert(w.validation.versatz_violations.length > 0, "Verletzung muss benannt sein");
  pruefeVerband(w, "unaufloesbar");
  assert(w.validation.buildable === true, "[G-5] ist eine Warnung, kein Baubarkeitsausschluss");
});
t("[G-11]/#143 Segmente und Stangenstuecke je Achse bleiben ohne Aussparungsbezug", () => {
  for (const sp of [0, 1]) for (const [h, ag] of [[2930, true], [3000, false]]) {
    const mit = buildWall("mitVz", 3125, h, [], null, null, [], [{ g0: 24, g1: 25, start_parity: sp }], ag);
    const ohne = buildWall("ohneVz", 3125, h, [], null, null, [], [], ag);
    assert(mit.validation.ungehaltene_steine.length === 0, `h=${h} parity=${sp}: [V-2]`);
    pruefeSegmenteUnabhaengig(ohne, mit, `h=${h} parity=${sp}`);
  }
});
t("[G-12] Ungueltige Verzahnung wird benannt abgewiesen", () => {
  // Bereich ausserhalb der Wand
  const w1 = buildWall("vzErr", 1000, 800, [], null, null, [], [{ g0: 5, g1: 12, start_parity: 0 }]);
  assert(w1.interlocks.length === 0, "ausserhalb_wand: kein gueltiger Bereich");
  assert(w1.validation.interlock_fehler.some(f => f.grund === "ausserhalb_wand"), "ausserhalb_wand gemeldet");
  // Ungueltige Paritaet
  const w2 = buildWall("vzErr", 1000, 800, [], null, null, [], [{ g0: 0, g1: 3, start_parity: 2 }]);
  assert(w2.interlocks.length === 0, "ungueltige_paritaet: kein gueltiger Bereich");
  assert(w2.validation.interlock_fehler.some(f => f.grund === "ungueltige_paritaet"), "ungueltige_paritaet gemeldet");
  // Leeres Intervall
  const w3 = buildWall("vzErr", 1000, 800, [], null, null, [], [{ g0: 5, g1: 3, start_parity: 0 }]);
  assert(w3.interlocks.length === 0, "leeres_intervall: kein gueltiger Bereich");
  assert(w3.validation.interlock_fehler.some(f => f.grund === "leeres_intervall"), "leeres_intervall gemeldet");
});
t("[G-12] Verzahnung und buildable: keine Aenderung", () => {
  // Fehlerhafte Verzahnung aendert buildable nicht
  const w = buildWall("vzBuild", 1000, 800, [], null, null, [], [{ g0: 100, g1: 200, start_parity: 0 }]);
  assert(w.validation.buildable === true, "buildable bleibt true");
  assert(w.validation.interlock_fehler.length > 0, "Fehler gemeldet");
});
t("ohne Verzahnung bleibt das Wandelement unveraendert (interlocks leer)", () => {
  const w = buildWall("noVz", 1000, 800, [], null, null, []);
  assert(w.interlocks.length === 0, "interlocks leer");
  assert(w.validation.interlock_fehler.length === 0, "keine Fehler");
  assert(w.validation.interlock_invalid_segments.length === 0, "keine interlock_invalid_segments");
  // Steinmengen pruefen gegen Referenz (goldene Fixture bleibt unveraendert)
});
t("[G-10] kein Stein ragt in den ausgesparten Bereich hinein", () => {
  // 1000mm = 8 Raster, 800mm = 4 Lagen, Verzahnung [0,3), start_parity=0
  const w = buildWall("vzRagt", 1000, 800, [], null, null, [], [{ g0: 0, g1: 3, start_parity: 0 }]);
  // In Lagen 0 und 2 (gerade) darf KEIN Stein im Bereich [0,3) beginnen, enden oder ihn ueberdecken
  for (const li of [0, 2]) {
    const c = w.courses[li];
    for (const st of c.stones) {
      const a = st.x0 / GRID, b = st.x1 / GRID;
      // Stein darf den Bereich [0,3) nicht beruehren: entweder ganz links davon (b <= 0) oder ganz rechts (a >= 3)
      assert(b <= 0 || a >= 3, `Lage ${li}: Stein [${a},${b}) ragt in Bereich [0,3)`);
    }
  }
  // In Lagen 1 und 3 (ungerade) sind Steine im Bereich erlaubt
  for (const li of [1, 3]) {
    const c = w.courses[li];
    const hatStein = c.stones.some(st => st.x0 / GRID < 3 && st.x1 / GRID > 0);
    assert(hatStein, `Lage ${li}: sollte Steine im Bereich haben`);
  }
});
t("[G-10] interlock_invalid_segments meldet nicht baubare Restbreiten", () => {
  // Verzahnungsbereich [0,4) auf einer 8-Raster-Wand: nach Aussparen bleibt ein Segment mit 4 Rastern
  // Das ist nicht baubar und muss gemeldet werden
  const w = buildWall("vzInv", 1000, 800, [], null, null, [], [{ g0: 0, g1: 4, start_parity: 0 }]);
  // Die Wand selbst ist ohne Verzahnung baubar (8 Raster)
  assert(w.validation.buildable === true, "Wand ohne Verzahnungsproblem baubar");
  // Aber nach Verzahnung gibt es nicht baubare Segmente
  assert(w.validation.interlock_invalid_segments.length > 0, "interlock_invalid_segments gemeldet");
  // Die gemeldeten Segmente haben Breite 4 (nicht baubar)
  const seg = w.validation.interlock_invalid_segments[0];
  assert(seg.breite_grid === 4, `Erwartete Breite 4, bekommen ${seg.breite_grid}`);
});

// ---------------------------------------------------------------------------------------------
// ZWISCHENSPANNPUNKTE [A-14]/[A-15]/[A-17] + Stosssperre [Z-7] (Paritaetsvertrag mit dem Orakel)
console.log("ZWISCHENSPANNPUNKTE [A-14]/[A-15]/[A-17] + [Z-7] (Paritaetsvertrag mit dem Python-Orakel):");

t("[A-15] innere Lagen-Oberkanten: Segmentenden gehoeren NICHT dazu", () => {
  deepEqual(lagenOberkantenInnen(0, 1000), [200, 400, 600, 800]);
  deepEqual(lagenOberkantenInnen(800, 2600), [1000, 1200, 1400, 1600, 1800, 2000, 2200, 2400]);
  deepEqual(lagenOberkantenInnen(0, 200), []);          // genau eine Lage -> keine innere Oberkante
  deepEqual(lagenOberkantenInnen(2000, 2200), []);
});
t("[A-15] Auto-Punkt: naechste innere Oberkante zur halben Segmenthoehe", () => {
  assert(autoZwischenpunkt(0, 1000) === 400 || autoZwischenpunkt(0, 1000) === 600,
    "1000 mm: 400 oder 600");
  // Felix Bauroth 11.12.2026: Gleichstand -> HOEHERE Oberkante (3-m-Wand: Reihe 8 = 1600 mm).
  assert(autoZwischenpunkt(0, 1000) === 600, "Gleichstand -> hoehere Oberkante");
  assert(autoZwischenpunkt(0, 2600) === 1400, "2600 mm: Gleichstand 1200/1400 -> 1400");
  assert(autoZwischenpunkt(0, 3000) === 1600, "3000 mm: Gleichstand 1400/1600 -> 1600 (Reihe 8)");
  assert(autoZwischenpunkt(0, 2800) === 1400, "2800 mm: 1400 ist exakt die Mitte");
  assert(autoZwischenpunkt(0, 1400) === 800, "1400 mm: exakt halbe Hoehe 700 -> 800 (Gleichstand)");
  assert(autoZwischenpunkt(0, 1200) === 600, "1200 mm: 600 ist exakt die Mitte");
  assert(autoZwischenpunkt(800, 2600) === 1800, "verschobenes Segment: Mitte 1700, Gleichstand -> 1800");
  assert(autoZwischenpunkt(0, 200) === null, "eine Lage -> kein Punkt");
  assert(autoZwischenpunkt(2000, 2600) === 2400, "600er Segment: Gleichstand 2200/2400 -> 2400");
});
t("[A-15] Auto ist rein: gleiche Eingabe -> gleiches Ergebnis, kein Zustand", () => {
  for (let i = 0; i < 3; i++) assert(autoZwischenpunkt(0, 2600) === 1400);
});
t("[A-17] manuelle Punkte: normalisiert, sortiert, dedupliziert", () => {
  const r = normZwischenpunkte([1200, 400, 1200], 2600);
  deepEqual(r.punkte, [400, 1200]);
  deepEqual(r.fehler, []);
});
t("[A-17] unzulaessige Werte werden benannt und NICHT gerundet", () => {
  const r = normZwischenpunkte([1250, 333.5, 0, 2600, 2800, 800], 2600);
  deepEqual(r.punkte, [800]);
  assert(r.fehler.length === 5, JSON.stringify(r.fehler));
  const gr = r.fehler.map(f => f.grund);
  assert(gr.filter(g => g === "nicht_auf_lagen_oberkante").length === 1, JSON.stringify(gr));
  assert(gr.filter(g => g === "nicht_ganzzahlig").length === 1, JSON.stringify(gr));
  assert(gr.filter(g => g === "ausserhalb_wand").length === 3, JSON.stringify(gr));
  // Keine 1250 -> 1200 Rundung: der abgewiesene Wert taucht in keiner Form als Punkt auf.
  assert(!r.punkte.includes(1200) && !r.punkte.includes(1250));
});
t("[A-17] kein Override vs. ausdruecklich leere Liste", () => {
  assert(normZwischenpunkte(null, 2600).punkte === null, "kein Override -> null (Auto)");
  assert(normZwischenpunkte(undefined, 2600).punkte === null);
  deepEqual(normZwischenpunkte([], 2600).punkte, []);         // ausdruecklich: keine Punkte
  deepEqual(zwischenpunkteSegment(0, 2600, []), []);          // faellt NICHT auf Auto zurueck
  deepEqual(zwischenpunkteSegment(0, 2600, null), [1400]);
});
t("[A-17] Override gilt verbatim je Segment (mehrere Punkte, nichts ergaenzt/verschoben)", () => {
  deepEqual(zwischenpunkteSegment(0, 2600, [400, 1200, 2400]), [400, 1200, 2400]);
  // Ein Punkt ausserhalb DIESES Segments gilt dort nicht — und wird nicht hineingezogen.
  deepEqual(zwischenpunkteSegment(2000, 2600, [400, 2200]), [2200]);
  deepEqual(zwischenpunkteSegment(2000, 2600, [400]), []);
});
t("[A-15] Auto-Ergebnis steht in KEINEM Feld des Wandelements", () => {
  const w = buildWall("zpAuto", 1000, 2000, []);
  assert(!("zwischenpunkte_mm" in w.prestress), "kein Feld im Vorspannblock");
  assert(!("zwischenpunkt_fehler" in w.validation), "kein Fehlerfeld ohne Fehler");
  assert(JSON.stringify(w).indexOf("zwischenpunkt") === -1, "nichts serialisiert");
  // … abgeleitet wird er trotzdem, frisch bei jeder Ausgabe:
  const zp = wirksameZwischenpunkte(w);
  assert(zp.length === w.tension_columns.length, "je Achse ein Punkt");
  assert(zp.every(x => x.z_mm === 1000), JSON.stringify(zp));
});
t("[A-17] Override reist im Wandelement mit und wird validiert", () => {
  const w = buildWall("zpMan", 1000, 2000, [], null, { zwischenpunkte_mm: [1400, 400, 333] });
  deepEqual(w.prestress.zwischenpunkte_mm, [400, 1400]);
  assert(w.validation.zwischenpunkt_fehler.length === 1, "der ungueltige Wert ist benannt");
  // Geprueft wird der Override je Achse — welche Rasterlage die erste Achse hat, ist dafuer
  // unerheblich (seit #104 ist es 1 statt 0).
  const k0 = w.tension_columns[0].k;
  deepEqual(wirksameZwischenpunkte(w).filter(x => x.k === k0).map(x => x.z_mm), [400, 1400]);
  assert(w.validation.buildable, "kein Baubarkeitsausschluss");
});
t("[A-15] Bruestung/Sturz ohne Vorgabereihe bekommen KEIN Einlegeblech (Felix 11.12.2026)", () => {
  const w = buildWall("zpSeg", 2000, 2600, [new Opening(6, 10, 4, 10, "fenster")]);
  const inFenster = w.tension_columns.find(c => c.k >= 6 && c.k < 10);
  assert(inFenster && inFenster.segments.length === 2, "unter und ueber dem Fenster je ein Segment");
  const zp = wirksameZwischenpunkte(w).filter(x => x.k === inFenster.k).map(x => x.z_mm);
  // Die Vorgabereihe der Wand (1400 mm) liegt in KEINEM der beiden Segmente -> dort KEIN
  // Einlegeblech (Felix 11.12.2026), weder in der Bruestung noch im Sturz.
  deepEqual(zp, []);
  // Volle Achsen neben dem Fenster tragen die Vorgabereihe.
  const voll = wirksameZwischenpunkte(w).filter(x => x.z0_mm === 0 && x.z1_mm === 2600);
  assert(voll.length && voll.every(x => x.z_mm === 1400), JSON.stringify(voll));
});
t("[A-15] T133 aufrunden: erste Oberkante auf/ueber H/2; 2,955 m mit Ausgleichslage -> R8 (Felix 21.12.2026)", () => {
  const reihe = (h, ag, ps) => {
    const w = buildWall("t133", 2000, h, [], null, ps || null, [], null, ag);
    const zp = wirksameZwischenpunkte(w);
    assert(zp.length, "Einlegeblech vorhanden bei " + h);
    return [...new Set(zp.map(x => x.z_mm))];
  };
  deepEqual(reihe(2600, false), [1400]);          // H/2 = 1300 -> R7
  deepEqual(reihe(2955, true), [1600]);           // H/2 = 1477,5 -> R8 (1600)
  deepEqual(reihe(3000, false), [1600]);          // 1500 -> R8
  deepEqual(reihe(3200, false), [1600]);          // 1600 exakt -> R8
  deepEqual(reihe(2800, false), [1400]);          // 1400 exakt -> R7
  deepEqual(reihe(2400, false), [1200]);
});
t("[A-15] T133 feste Reihe je Wand (prestress.einlegeblech_reihe), Fallback auf Automatik", () => {
  const w = buildWall("t133f", 2000, 3000, [], null, { einlegeblech_reihe: 5 });
  deepEqual(w.prestress.einlegeblech_reihe, 5);
  deepEqual([...new Set(wirksameZwischenpunkte(w).map(x => x.z_mm))], [1000]);
  const auto = buildWall("t133a", 2000, 3000);
  assert(!("einlegeblech_reihe" in auto.prestress), "Automatik: kein Feld (abwaertskompatibel)");
  // Reihe gibt es in der Wand nicht -> Automatik; Feld bleibt gespeichert, Status meldet es
  const k = wandLagenKanten(auto);
  const st = einlegeblechVorgabe(k, 40);
  assert(st.reihe_fehlt && !st.fest && st.z_mm === 1600 && st.reihe === 8, JSON.stringify(st));
  const stFest = einlegeblechVorgabe(k, 3);
  assert(stFest.fest && !stFest.reihe_fehlt && stFest.z_mm === 600 && stFest.reihe === 3);
  const w40 = buildWall("t133x", 2000, 3000, [], null, { einlegeblech_reihe: 40 });
  deepEqual([...new Set(wirksameZwischenpunkte(w40).map(x => x.z_mm))], [1600]);
  // manuelle Punkte ([A-17]) gehen vor
  const wm = buildWall("t133m", 2000, 3000, [], null, { einlegeblech_reihe: 5, zwischenpunkte_mm: [800] });
  deepEqual([...new Set(wirksameZwischenpunkte(wm).map(x => x.z_mm))], [800]);
});
t("[A-15] Vorgabereihe aus der hoechsten Stelle der Wand (Felix 11.12.2026)", () => {
  deepEqual(vorgabeZwischenpunkt(lagenKanten(15, 200)), 1600);     // 3000 mm -> Reihe 8
  deepEqual(vorgabeZwischenpunkt(lagenKanten(14, 200)), 1400);     // 2800 mm -> exakt Mitte
  deepEqual(vorgabeZwischenpunkt(lagenKanten(13, 200)), 1400);     // 2600 mm -> Gleichstand oben
  deepEqual(vorgabeZwischenpunkt(lagenKanten(1, 200)), null);      // eine Lage -> keine Reihe
  deepEqual(vorgabeZwischenpunkt(200), null);                      // Altaufruf ohne Kantenliste
  // Vorgabe echt innerhalb -> sie gilt, auch wenn die Segmentmitte woanders laege.
  deepEqual(zwischenpunkteSegment(0, 2600, null, lagenKanten(15, 200), 1600), [1600]);
  // Segmentende genau auf der Reihe: nicht echt innerhalb -> kein Punkt.
  deepEqual(zwischenpunkteSegment(0, 1600, null, lagenKanten(15, 200), 1600), []);
  deepEqual(zwischenpunkteSegment(1600, 3000, null, lagenKanten(15, 200), 1600), []);
  // Manueller Override geht auch dort vor.
  deepEqual(zwischenpunkteSegment(0, 1600, [800], lagenKanten(15, 200), 1600), [800]);
  // Override geht vor.
  deepEqual(zwischenpunkteSegment(0, 2600, [400], lagenKanten(15, 200), 1600), [400]);
});
t("[A-15] Durchbruch mit OK 2600 mm in 3-m-Wand: Blech trotzdem in Reihe 8 (Felix)", () => {
  const w = buildWall("zpDb", 2000, 3000, [new Opening(6, 10, 13, 15, "durchbruch")]);
  const zp = wirksameZwischenpunkte(w);
  assert(zp.length > 0 && zp.every(x => x.z_mm === 1600), JSON.stringify(zp));
  assert(zp.some(x => x.z1_mm === 2600), "Achse unter dem Durchbruch ist dabei");
});
t("[Z-7] Kopplung weicht der Punkthoehe aus (Vorzugsordnung bleibt [Z-2])", () => {
  // 2000 mm aus {1000, 500}: ungesperrt 1000+1000 (Stoss auf 1000 = Punkt). Stossfrei ist
  // 500+1000+500 — die nach [Z-2] bevorzugte unter den stossfreien.
  const ohne = kombiniereLaengen(2000, [1000, 500]);
  deepEqual(ohne.stuecke.map(x => x.len_mm), [1000, 1000]);
  const mit = kombiniereLaengen(2000, [1000, 500], 200, [1000], false);
  deepEqual(mit.stuecke.map(x => x.len_mm), [500, 1000, 500]);
  assert(mit.konflikt === null, "loesbar -> kein Konflikt");
  assert(mit.stuecke.reduce((a, x) => a + x.len_mm, 0) === 2000, "Geometrie unveraendert");
});
t("[Z-7] ohne Sperren bit-genau der bisherige Weg", () => {
  for (const [b, L] of [[1700, [1000, 500]], [3000, [1000]], [400, [1000, 600]], [2600, [1100]]]) {
    deepEqual(kombiniereLaengen(b, L, 200, null, false), kombiniereLaengen(b, L));
    deepEqual(kombiniereLaengen(b, L, 200, [], true), kombiniereLaengen(b, L));
  }
});
t("[Z-7] das Ende der Strecke ist nur mit Reststueck-Kopplung ein Stoss", () => {
  // Sperre genau am oberen Ende: ohne Reststueck-Kopplung ist dort ein Anker -> keine Wirkung.
  deepEqual(kombiniereLaengen(2000, [1000], 200, [2000], false).stuecke.map(x => x.len_mm),
    [1000, 1000]);
  // Mit Kopplung zum Reststueck ist dieselbe Hoehe ein Stoss -> nicht loesbar, benannt.
  const k = kombiniereLaengen(2000, [1000], 200, [2000], true);
  assert(k.konflikt === "stoss_auf_zwischenpunkt", k.konflikt);
  deepEqual(k.stuecke.map(x => x.len_mm), [1000, 1000]);       // Geometrie unveraendert
});
t("[Z-7] unloesbar -> eigener Grund, Geometrie und Mengen unveraendert", () => {
  const w = buildWall("zpKonf", 1000, 2000, [], null, { rod_lengths_mm: [1000] });
  const kk = w.validation.zuschnitt_konflikte;
  assert(kk.length > 0 && kk.every(x => x.grund === "kein_reststueck"),
    "ohne Reststueck bleibt [Z-6] die genannte Ursache: " + JSON.stringify(kk[0]));
  // Mit Reststueck greift die Sperre und wird mit EIGENEM Grund benannt.
  const v = buildWall("zpKonf2", 1000, 2000, [], null,
    { rod_lengths_mm: [1000], rod_rest_mm: 210, rod_overhang_mm: 10 });
  const vk = v.validation.zuschnitt_konflikte;
  assert(vk.length > 0 && vk.every(x => x.grund === "stoss_auf_zwischenpunkt"),
    JSON.stringify(vk[0]));
  assert(v.validation.buildable, "kein Baubarkeitsausschluss");
  const sg = v.tension_columns[0].segments[0];
  assert(sg.stuecke.reduce((a, x) => a + x.len_mm, 0) === sg.bedarf_mm, "Geometrie unveraendert");
});
t("[Z-7] steht UNTER [Z-5]: eine nicht einbaubare Folge gilt nicht als stossfrei", () => {
  // 1200 aus {1000}: ungesperrt 1000 + 200 (genau Mindestmass). Sperre auf 1000 laesst keine
  // andere einbaubare Wahl -> Geometrie bleibt, der Stoss wird benannt.
  const k = kombiniereLaengen(1200, [1000], 200, [1000], false);
  deepEqual(k.stuecke.map(x => x.len_mm), [1000, 200]);
  assert(k.konflikt === "stoss_auf_zwischenpunkt", k.konflikt);
});
t("[Z-7]/[A-16] die Punkte aendern Achsen, Segmente und Ankerzaehlung nicht", () => {
  const a = buildWall("zpA", 2000, 2600, [new Opening(5, 11, 0, 10, "tuer")]);
  const b = buildWall("zpB", 2000, 2600, [new Opening(5, 11, 0, 10, "tuer")], null,
    { zwischenpunkte_mm: [600, 1800] });
  deepEqual(a.tension_columns.map(c => c.k), b.tension_columns.map(c => c.k));
  deepEqual(a.tension_columns.map(c => c.segments.map(s => [s.z0_mm, s.z1_mm])),
    b.tension_columns.map(c => c.segments.map(s => [s.z0_mm, s.z1_mm])));
  for (const f of ["spannplatten", "spannmuttern", "senkkopfschrauben", "kopplungsmuttern_basis"])
    assert(a.bom[f] === b.bom[f], f);
});
t("[Z-7] kein Stoss auf einer wirksamen Punkthoehe (loesbarer Fall, ganze Wand)", () => {
  const w = buildWall("zpFrei", 2000, 2600, [], null,
    { rod_lengths_mm: [1000, 500], rod_rest_mm: 300, rod_overhang_mm: 10 });
  const sperr = new Set(wirksameZwischenpunkte(w).map(x => x.k + "@" + x.z_mm));
  for (const col of w.tension_columns) for (const sg of col.segments) {
    let z = sg.z0_mm;
    for (let i = 0; i < sg.stuecke.length - 1; i++) {
      z += sg.stuecke[i].len_mm;
      assert(!sperr.has(col.k + "@" + z), `Kopplung auf Punkthoehe k=${col.k} z=${z}`);
    }
  }
  assert(w.validation.zuschnitt_konflikte.length === 0, JSON.stringify(w.validation.zuschnitt_konflikte));
});
t("kombiniereSegment: Sperren wirken auch auf die Kopplung zum Reststueck ([Z-6]/[Z-7])", () => {
  // h=1700, Reststueck 210, Ueberstand 10 -> bedarf 1710, unten 1500. Aus {1000,500} waere das
  // 1000+500 (Stoss auf 1000 und die Kopplung 1500 zum Reststueck).
  const a = kombiniereSegment(1700, [1000, 500], true, 210, 10);
  deepEqual(a.stuecke.map(x => x.len_mm + ":" + x.art), ["1000:standard", "500:standard", "210:rest"]);
  const b = kombiniereSegment(1700, [1000, 500], true, 210, 10, [1000]);
  deepEqual(b.stuecke.map(x => x.len_mm + ":" + x.art), ["500:standard", "1000:standard", "210:rest"]);
  assert(b.konflikt === null, b.konflikt);
  const c = kombiniereSegment(1700, [1000, 500], true, 210, 10, [1500]);
  assert(c.konflikt === "stoss_auf_zwischenpunkt", "Kopplung zum Reststueck ist gesperrt: " + c.konflikt);
});

// ---------------------------------------------------------------------------
// Einbaulagen des Spannsystems (#92): Fussoffset am Fuss [A-19], Spannplattendicke am Kopf
// [Z-8]. Gerechnet wird beides im Core; die Werte selbst leitet Modul 1 aus dem Katalog ab
// ([A-19] Fussoffset = halbe Kopplungsmutterhoehe, [Z-8] Kopfzuschlag = Spannplattendicke).
// Die Tests hier halten GENAU die im Handbuch dokumentierte Wirkung beider Regeln fest.
//
// Das Python-Orakel wird als ECHTER Unterprozess gefahren, nicht ueber ein eingefrorenes
// Fixture: die Faelle hier sind neu, es gaebe also gar kein Fixture dafuer. Fehlt `python3`
// oder bricht der Aufruf ab, MUSS der Test hart fehlschlagen — ein stilles Ueberspringen
// waere ein gruener Lauf ohne Paritaetsnachweis. Zumutbar ist das, weil `npm run test:core`
// ohnehin mit `python3 tests/core/test_sembla_core.py` beginnt.
// ---------------------------------------------------------------------------
const PYDIR = dirname(fileURLToPath(import.meta.url));
const PY_ORAKEL = `
import json, sys
sys.path.insert(0, ${JSON.stringify(PYDIR)})
from sembla_core import build_wall
a = json.loads(sys.argv[1])
print(json.dumps(build_wall(a["name"], a["length_mm"], a["height_mm"], [], None, a["prestress"])))
`;
/** Die Wand aus dem ECHTEN Python-Orakel (Unterprozess), nicht aus einem Fixture. */
function orakel(arg) {
  return JSON.parse(execFileSync("python3", ["-c", PY_ORAKEL, JSON.stringify(arg)],
    { encoding: "utf8" }));
}
// Dasselbe Orakel fuer Waende MIT Oeffnungen und Staffelung — die Faelle, an denen die
// Lagenkanten die Segmentgrenzen bestimmen (#136).
const PY_ORAKEL_VOLL = `
import json, sys
sys.path.insert(0, ${JSON.stringify(PYDIR)})
from sembla_core import build_wall, Opening
a = json.loads(sys.argv[1])
ops = [Opening(o["g0"], o["g1"], o["l0"], o["l1"], o.get("art", "tuer")) for o in a.get("openings", [])]
print(json.dumps(build_wall(a["name"], a["length_mm"], a["height_mm"], ops, None,
                            a.get("prestress"), a.get("steps", []))))
`;
/** Wie `orakel`, aber mit Oeffnungen und Staffelung. */
function orakelVoll(arg) {
  return JSON.parse(execFileSync("python3", ["-c", PY_ORAKEL_VOLL, JSON.stringify(arg)],
    { encoding: "utf8" }));
}
// Kopplungsmutter 50 mm hoch -> Fussoffset 25 mm (halbe Hoehe); Spannplatte 12 mm dick.
// Die Bodenblechdicke geht NICHT ein: z = 0 ist die Oberkante Bodenblech (= Steinunterkante).
const PS92 = { rod_lengths_mm: [1000, 500], rod_rest_mm: 210, rod_overhang_mm: 10,
  top_connection: "spannplatte", rod_fuss_offset_mm: 25, rod_kopf_zuschlag_mm: 12 };
const WAND92 = { name: "einbaulagen", length_mm: 6 * GRID, height_mm: 2000 };

t("#92 [A-19] Fussoffset verkuerzt den Bedarf und verschiebt die Stueckzerlegung", () => {
  const w = buildWall(WAND92.name, WAND92.length_mm, WAND92.height_mm, [], null, PS92);
  const sg = w.tension_columns[0].segments[0];
  assert(sg.z0_mm === 0, "z0_mm bleibt Steingeometrie: " + sg.z0_mm);
  assert(w.prestress.rod_fuss_offset_mm === 25, "Fussoffset im Wandelement: " + w.prestress.rod_fuss_offset_mm);
  // 2000 - 25 (Fuss) + 12 (Platte) + 10 (Ueberstand) = 1997
  assert(sg.bedarf_mm === 1997, "Bedarf: " + sg.bedarf_mm);
  assert(sg.ueberstand_mm === 22, "Ueberstand ueber der Steinkante: " + sg.ueberstand_mm);
  // Die Zerlegung verschiebt sich mit — und zwar sichtbar bis in die Reihenfolge: mit Offset
  // liegt die erste Kopplung auf 1025 mm und ist frei, es gilt also die feste Stangenfolge
  // [Z-9] (groesste Standardlaenge + ein variables Stueck). Ohne Offset laege sie auf dem
  // Zwischenspannpunkt 1000 mm: [Z-7] steht ueber [Z-9], es gilt der Rueckfall [Z-2], der die
  // beiden Standardlaengen tauscht — benannt am Segment.
  deepEqual(sg.stuecke.map(x => x.len_mm + ":" + x.art),
    ["1000:standard", "787:sonder", "210:rest"]);
  assert(sg.stangenschema === "fest", "feste Folge: " + sg.stangenschema);
  const ohne = buildWall(WAND92.name, WAND92.length_mm, WAND92.height_mm, [], null,
    { ...PS92, rod_fuss_offset_mm: 0 });
  const sg0 = ohne.tension_columns[0].segments[0];
  assert(sg0.bedarf_mm === 2022, "ohne Fussoffset: " + sg0.bedarf_mm);
  deepEqual(sg0.stuecke.map(x => x.len_mm + ":" + x.art),
    ["500:standard", "1000:standard", "312:sonder", "210:rest"]);
  assert(sg0.stangenschema === "rueckfall" && sg0.stangenschema_grund === "stoss_auf_zwischenpunkt",
    "Rueckfall benannt: " + sg0.stangenschema + "/" + sg0.stangenschema_grund);
  // Ohne Katalogmass entsteht KEIN Prestress-Schluessel — der Altstand bleibt bit-genau.
  assert(!("rod_fuss_offset_mm" in ohne.prestress),
    "kein erfundenes Feld: " + Object.keys(ohne.prestress).join(","));
  // `z0_mm` bleibt in BEIDEN Faellen die Steingeometrie: der Offset ist eine Bedarfsgroesse
  // und erzeugt kein zweites Geometriemodell am Segment.
  assert(!("fuss_offset_mm" in sg) && !("stangen_z0_mm" in sg),
    "kein Zusatzfeld am Segment: " + Object.keys(sg).join(","));
});

t("#92 [Z-8] Oberer Bedarf = Segmenthoehe + Spannplattendicke + Ueberstand (echtes Python-Orakel)", () => {
  // Reiner Kopffall (kein Fussoffset): der Bedarf ist exakt h + Platte + Ueberstand.
  const ps = { ...PS92, rod_fuss_offset_mm: 0 };
  const js = buildWall(WAND92.name, WAND92.length_mm, WAND92.height_mm, [], null, ps);
  const py = orakel({ ...WAND92, prestress: ps });
  const sg = js.tension_columns[0].segments[0];
  assert(sg.bedarf_mm === WAND92.height_mm + 12 + 10, "Bedarf: " + sg.bedarf_mm);
  assert(py.tension_columns[0].segments[0].bedarf_mm === sg.bedarf_mm,
    "Orakel-Bedarf: " + py.tension_columns[0].segments[0].bedarf_mm);
  deepEqual(js, py);                       // bit-genau, ganzes Wandelement
});

t("#92 [A-19]/[Z-8] Fussoffset, oberer Bedarf, Stueckzerlegung und Konflikte sind py/mjs bit-gleich", () => {
  const faelle = [
    PS92,                                                        // Fuss + Kopf
    { ...PS92, rod_fuss_offset_mm: 27.5 },                       // halbe Mutterhoehe -> 0,5 mm
    { ...PS92, top_connection: "blech" },                        // Kopfblech: kein Plattenzuschlag
    { ...PS92, rod_rest_mm: 0 },                                 // [Z-6]-Konflikt bleibt sichtbar
    { ...PS92, rod_lengths_mm: [] },                             // keine Standardlaenge gewaehlt
  ];
  for (const ps of faelle) {
    const js = buildWall(WAND92.name, WAND92.length_mm, WAND92.height_mm, [], null, ps);
    deepEqual(js, orakel({ ...WAND92, prestress: ps }));
  }
});

t("[Z-9] Feste Stangenfolge und Rueckfall sind py/mjs bit-gleich (echtes Python-Orakel)", () => {
  // Standardkatalog-Einbaulagen: 1050/820, Spannstueck 100, Fuss 15, Spannplatte 10.
  const ps = { rod_lengths_mm: [1050, 820], rod_rest_mm: 100, rod_overhang_mm: 10,
    top_connection: "spannplatte", rod_fuss_offset_mm: 15, rod_kopf_zuschlag_mm: 10 };
  const faelle = [
    { h: 3000, ps, erw: "fest" },                               // 1050+1050+variabel+100
    { h: 2200, ps, erw: "rueckfall" },                          // RWA: Rest < 200 mm ([Z-5])
    { h: 1000, ps, erw: "fest" },                               // nur das variable Stueck
    { h: 2000, ps: { ...PS92, rod_fuss_offset_mm: 0 }, erw: "rueckfall" },  // [Z-7]: Stoss auf ZP 1000
  ];
  for (const f of faelle) {
    const arg = { name: "z9", length_mm: 6 * GRID, height_mm: f.h, prestress: f.ps };
    const js = buildWall(arg.name, arg.length_mm, arg.height_mm, [], null, f.ps);
    deepEqual(js, orakel(arg));
    if (f.erw) assert(js.tension_columns.every(c => c.segments.every(sg => sg.stangenschema === f.erw)),
      f.h + ": " + js.tension_columns.map(c => c.segments.map(sg => sg.stangenschema)).join("|"));
  }
  const z7 = buildWall("z9", 6 * GRID, 2000, [], null, { ...PS92, rod_fuss_offset_mm: 0 });
  assert(z7.validation.stangenschema_rueckfall.every(r => r.grund === "stoss_auf_zwischenpunkt"),
    "[Z-7]-Grund: " + JSON.stringify(z7.validation.stangenschema_rueckfall));
  const rwa = buildWall("z9", 6 * GRID, 2200, [], null, ps);
  assert(rwa.validation.stangenschema_rueckfall.length === rwa.tension_columns.length,
    "Rueckfall je Strang benannt: " + JSON.stringify(rwa.validation.stangenschema_rueckfall));
  // Direkt die reine Funktion — der Python-Zwilling wird im Unterprozess gerufen.
  const py = JSON.parse(execFileSync("python3", ["-c", `
import json, sys
sys.path.insert(0, ${JSON.stringify(PYDIR)})
from sembla_core import kombiniere_stangenschema
print(json.dumps([kombiniere_stangenschema(u, [1050, 820], 200, sp) for u, sp in json.loads(sys.argv[1])]))
`, JSON.stringify([[2905, null], [2105, null], [1870, null], [2905, [1050]], [2000, [2000]], [905, null]])],
    { encoding: "utf8" }));
  const js = [[2905, null], [2105, null], [1870, null], [2905, [1050]], [2000, [2000]], [905, null]]
    .map(([u, sp]) => kombiniereStangenschema(u, [1050, 820], 200, sp));
  deepEqual(js, py);
});

// [Z-8]/[Z-9] Fassung 07.12.2026 (Felix Bauroth): Spannmutterhoehe im Bedarf, ungeschnittene
// Standardlaenge innerhalb der Toleranz, Spannstueck auch unter einem Durchbruch. Nachgebaute
// Waende (keine Kundendaten); jede laeuft gegen das ECHTE Python-Orakel.
const PY_ORAKEL_Z9 = `
import json, sys
sys.path.insert(0, ${JSON.stringify(PYDIR)})
from sembla_core import build_wall, Opening, kombiniere_stangenschema, kombiniere_segment
a = json.loads(sys.argv[1])
out = {"waende": [], "schema": [], "segment": []}
for w in a["waende"]:
    ops = [Opening(o[0], o[1], o[2], o[3], o[4]) for o in w.get("ops", [])]
    out["waende"].append(build_wall(w["name"], w["l"], w["h"], ops, None, w["ps"], None, None,
                                    w.get("ausgleich", False)))
for u, sp, tol in a["schema"]:
    out["schema"].append(kombiniere_stangenschema(u, [1050, 820], 200, sp) if tol is None
                         else kombiniere_stangenschema(u, [1050, 820], 200, sp, tol))
for h, sp, mu in a["segment"]:
    out["segment"].append(kombiniere_segment(h, [1050, 820], True, 100, 10, sp, 200, 15, 10, mu))
print(json.dumps(out))
`;
t("[Z-8]/[Z-9] Fassung 07.12.: Mutterhoehe, ungeschnittene Standardlaenge und Durchbruch py/mjs bit-gleich", () => {
  const ps = { rod_lengths_mm: [1050, 820], rod_rest_mm: 100, rod_overhang_mm: 10,
    top_connection: "spannplatte", rod_fuss_offset_mm: 15, rod_kopf_zuschlag_mm: 10,
    spannmutter_h_mm: 10 };
  const waende = [
    { name: "a", l: 2000, h: 3000, ps },                                        // 820 ungeschnitten
    { name: "b", l: 2000, h: 2800, ps },                                        // Zuschnitt 615
    { name: "c", l: 2000, h: 2950, ps, ausgleich: true },                       // Ausgleichslage
    { name: "d", l: 3000, h: 3000, ps, ops: [[8, 14, 13, 15, "durchbruch"]] },  // unter Durchbruch
    { name: "e", l: 2000, h: 2200, ps },                                        // Rueckfall
    { name: "f", l: 3000, h: 3000, ps, ops: [[8, 14, 13, 15, "fenster"]] },     // Fenster unveraendert
    { name: "g", l: 3000, h: 3000, ps, ops: [[8, 14, 1, 15, "durchbruch"]] },   // Segment zu kurz
    { name: "h", l: 3000, h: 3000, ps, ops: [[8, 14, 6, 9, "durchbruch"]] },    // Durchbruch mit Sturz
    { name: "i", l: 2000, h: 3000, ps: { ...ps, top_connection: "blech" } },    // Kopfblech
    { name: "j", l: 3000, h: 3000, ps: { ...ps, rod_rest_mm: 0 }, ops: [[8, 14, 13, 15, "durchbruch"]] },
    { name: "k", l: 2000, h: 3000, ps: { ...ps, zwischenpunkte_mm: [1400] } },
  ];
  const schema = [[2915, null, null], [2910, null, null], [2909, null, null], [2920, null, null],
    [2915, [2920], null], [2915, [2915], null], [2915, null, 0], [2095, null, null], [15, null, null]];
  const segment = [[3000, null, 10], [2800, null, 10], [2200, null, 10], [3000, null, 0], [3000, [1050], 10]];
  const py = JSON.parse(execFileSync("python3", ["-c", PY_ORAKEL_Z9,
    JSON.stringify({ waende, schema, segment })], { encoding: "utf8", maxBuffer: 1 << 28 }));
  const W = {};
  waende.forEach((w, i) => {
    const js = buildWall(w.name, w.l, w.h, (w.ops || []).map(o => new Opening(...o)), null, w.ps,
      [], null, w.ausgleich === true);
    deepEqual(js, py.waende[i], "Wand " + w.name);
    W[w.name] = js;
  });
  deepEqual(schema.map(([u, sp, tol]) => tol == null ? kombiniereStangenschema(u, [1050, 820], 200, sp)
    : kombiniereStangenschema(u, [1050, 820], 200, sp, tol)), py.schema);
  deepEqual(segment.map(([h, sp, mu]) => kombiniereSegment(h, [1050, 820], true, 100, 10, sp, 200, 15, 10, mu)),
    py.segment);
  const kurz = (sg) => sg.stuecke.map(x => x.len_mm + x.art[0]).join("+");
  const alle = (w) => w.tension_columns.flatMap(c => c.segments);
  assert(alle(W.a).every(sg => kurz(sg) === "1050s+1050s+820s+100r" && sg.bedarf_mm === 3020
    && sg.ueberstand_mm === 35 && sg.verschnitt_mm === 0 && sg.stangenschema === "fest"), "(a) " + kurz(alle(W.a)[0]));
  assert(alle(W.b).every(sg => kurz(sg) === "1050s+1050s+615s+100r" && sg.stuecke[2].art === "sonder"
    && sg.stuecke[2].quelle_mm === 820), "(b) " + kurz(alle(W.b)[0]));
  assert(alle(W.c).every(sg => kurz(sg) === "1050s+1050s+765s+100r" && sg.ueberstand_mm === 30), "(c) " + kurz(alle(W.c)[0]));
  const unterD = alle(W.d).filter(sg => sg.z1_mm === 2600);
  assert(unterD.length > 0 && unterD.every(sg => kurz(sg) === "1050s+1050s+415s+100r"
    && sg.stangenschema === "fest" && sg.anker_oben === "spannplatte"), "(d) " + unterD.map(kurz));
  assert(alle(W.e).every(sg => sg.stangenschema === "rueckfall" && sg.stangenschema_grund === "mindestmass"
    && sg.stuecke.at(-1).art === "rest") && W.e.validation.stangenschema_rueckfall.length === W.e.tension_columns.length,
    "(e) " + kurz(alle(W.e)[0]));
  const bru = alle(W.f).filter(sg => sg.z1_mm === 2600);
  assert(bru.length > 0 && bru.every(sg => kurz(sg) === "1050s+1050s+485s" && !("stangenschema" in sg)),
    "Fenster unveraendert: " + bru.map(kurz));
  const zuKurz = alle(W.g).filter(sg => sg.z1_mm === 200);
  assert(zuKurz.length > 0 && zuKurz.every(sg => kurz(sg) === "185s" && sg.stangenschema === "rueckfall"
    && sg.stangenschema_grund === "spannstueck_passt_nicht"), "zu kurz: " + zuKurz.map(kurz));
  const unterSturz = alle(W.h).filter(sg => sg.z1_mm === 1200);
  assert(unterSturz.length > 0 && unterSturz.every(sg => sg.stuecke.at(-1).art === "rest"),
    "Durchbruch mit Sturz: " + unterSturz.map(kurz));
  assert(alle(W.i).every(sg => sg.anker_oben === "kopfblech" && sg.bedarf_mm === 3000 - 15 + 10),
    "Kopfblech ohne Mutterhoehe: " + alle(W.i)[0].bedarf_mm);
  const ohneRest = alle(W.j).filter(sg => sg.z1_mm === 2600);
  assert(ohneRest.length > 0 && ohneRest.every(sg => sg.zuschnitt_konflikt === "kein_reststueck"
    && !("stangenschema" in sg)), "ohne Spannstueck unter Durchbruch: benannt");
});

t("#92 [Z-8] Kopfblech bekommt keinen Plattenzuschlag (kein Ersatzmass, [A-2])", () => {
  const w = buildWall(WAND92.name, WAND92.length_mm, WAND92.height_mm, [], null,
    { ...PS92, top_connection: "blech", rod_fuss_offset_mm: 0 });
  const sg = w.tension_columns[0].segments[0];
  assert(sg.anker_oben === "kopfblech", sg.anker_oben);
  assert(sg.bedarf_mm === WAND92.height_mm + 10, "nur Ueberstand: " + sg.bedarf_mm);
});

t("#92 [A-19] Der Fussoffset zieht die Zwischenpunkt-Sperren mit ([Z-7] unveraendert)", () => {
  // Zwischenpunkt auf 1000 mm; die Kopplung liegt bei Stangenbeginn + 1000 = 1025 und ist
  // damit frei. Ohne Mitziehen des Offsets waere hier faelschlich gesperrt worden.
  const ps = { ...PS92, rod_rest_mm: 0, rod_kopf_zuschlag_mm: 0, zwischenpunkte_mm: [1000] };
  const w = buildWall(WAND92.name, WAND92.length_mm, WAND92.height_mm, [], null, ps);
  const sg = w.tension_columns[0].segments[0];
  deepEqual(sg.stuecke.map(x => x.len_mm), [1000, 500, 475]);
  deepEqual(w, orakel({ ...WAND92, prestress: ps }));
  // Gegenprobe: die Sperre auf der wirklichen Kopplungshoehe greift weiterhin.
  const gesperrt = buildWall(WAND92.name, WAND92.length_mm, WAND92.height_mm, [], null,
    { ...ps, zwischenpunkte_mm: [1000, 1200] });
  assert(gesperrt.tension_columns[0].segments[0].stuecke.length > 0);
});

t("#92 [A-19]/[Z-8] Fussoffset nur am Spannblech unten, Kopfzuschlag nur unter der Spannplatte", () => {
  // Wand mit Fenster: die Spalten unter/ueber der Oeffnung liefern die drei Faelle, die die
  // beiden Regeln unterscheiden — Bruestung (Fuss am Bodenblech, oben KEIN Oberkantenbezug),
  // Sturz (Fuss auf einer Spannplatte, oben Wandoberkante) und die volle Spalte daneben.
  const ps = { ...PS92, zwischenpunkte_mm: [] };
  const w = buildWall("einbaulagen_oeffnung", 8 * GRID, 2000,
    [new Opening(3, 6, 2, 6)], null, ps);
  const inOeffnung = w.tension_columns.filter((c) => 3 <= c.k && c.k < 6);
  assert(inOeffnung.length > 0, "Testvoraussetzung: Spalten an der Oeffnung");
  for (const c of inOeffnung) {
    const bruest = c.segments.find((s) => s.z0_mm === 0);
    const sturz = c.segments.find((s) => s.z1_mm === 2000 && s.z0_mm > 0);
    // [A-19] Die Bruestung sitzt auf dem Bodenblech: der Fussoffset gilt, ihr oberes Ende ist
    // aber ein Zwischenanker — [Z-8] greift dort nicht, es gibt weder Platte noch Ueberstand.
    if (bruest) {
      assert(bruest.anker_unten === "bodenblech", bruest.anker_unten);
      assert(bruest.bedarf_mm === (bruest.z1_mm - bruest.z0_mm) - 25,
        "Bruestung: nur Fussoffset, kein Kopfzuschlag: " + bruest.bedarf_mm);
    }
    // [A-19] Der Sturz sitzt auf einer Spannplatte, NICHT auf dem Bodenblech: kein Fussoffset.
    // [Z-8] Oben erreicht er die Wandoberkante unter einer Spannplatte: Platte + Ueberstand.
    if (sturz) {
      assert(sturz.anker_unten === "spannplatte", sturz.anker_unten);
      assert(sturz.bedarf_mm === (sturz.z1_mm - sturz.z0_mm) + 12 + 10,
        "Sturz: kein Fussoffset, aber Kopfzuschlag: " + sturz.bedarf_mm);
    }
  }
  // Gegenprobe [Z-8]: dieselbe Wand mit Kopfblech — der Sturz deckt dann NUR den Ueberstand,
  // die Bruestung bleibt bit-gleich (sie hat keinen Oberkantenbezug).
  const wb = buildWall("einbaulagen_oeffnung", 8 * GRID, 2000,
    [new Opening(3, 6, 2, 6)], null, { ...ps, top_connection: "blech" });
  for (const c of wb.tension_columns.filter((x) => 3 <= x.k && x.k < 6)) {
    const sturz = c.segments.find((s) => s.z1_mm === 2000 && s.z0_mm > 0);
    if (sturz) assert(sturz.bedarf_mm === (sturz.z1_mm - sturz.z0_mm) + 10,
      "Kopfblech: nur Ueberstand: " + sturz.bedarf_mm);
  }
  // Die Paritaet zum Python-Orakel deckt der eigene Paritaetsfall oben ab; `orakel()` hier
  // faehrt bewusst OHNE Oeffnungen, und ein zweites Orakel-Skript nur fuer diesen Test waere
  // ein Duplikat. Gemessen wird hier die dokumentierte WIRKUNG, nicht noch einmal die Paritaet.
});

t("#92 [A-19]/[Z-8] Ohne Einbaumasse ist das Ergebnis bit-genau der Altstand", () => {
  const alt = { rod_lengths_mm: [1000, 500], rod_rest_mm: 210, rod_overhang_mm: 10,
    top_connection: "spannplatte" };
  const a = buildWall("alt", 6 * GRID, 2000, [], null, alt);
  const b = buildWall("alt", 6 * GRID, 2000, [], null,
    { ...alt, rod_fuss_offset_mm: 0, rod_kopf_zuschlag_mm: null });
  deepEqual(a, b);
  assert(!("rod_fuss_offset_mm" in a.prestress) && !("rod_kopf_zuschlag_mm" in a.prestress),
    "kein Schluessel ohne Angabe: " + Object.keys(a.prestress).join(","));
});

// #92 Die Einbaulagen muessen durch `psOf()` (sembla-engine.js) reisen: fielen sie in der
// Auslegungs-Iteration weg, rechnete der Core mit einem anderen Bedarf als die Anzeige davor.
const ENGINE_BASE = { name: "W", length_mm: 2000, height_mm: 2600, openings: [], sides: null };

t("#92 [A-19]/[Z-8] Fussoffset und Kopfzuschlag reisen durch psOf() (Auto-Modus)", () => {
  const ps = { rod_lengths_mm: [1000, 500], rod_rest_mm: 210, rod_overhang_mm: 10,
    top_connection: "spannplatte", rod_fuss_offset_mm: 25, rod_kopf_zuschlag_mm: 12 };
  const r = autoAuslegung({ ...ENGINE_BASE, height_mm: 2000, prestress: ps,
    load: { qk_area: 0.5, gammaQ: 1.5 } });
  const w = r.wandelement;
  assert(w.prestress.rod_fuss_offset_mm === 25, "Fussoffset im Ergebnis: " + w.prestress.rod_fuss_offset_mm);
  assert(w.prestress.rod_kopf_zuschlag_mm === 12, "Kopfzuschlag: " + w.prestress.rod_kopf_zuschlag_mm);
  const sg = w.tension_columns[0].segments[0];
  assert(sg.bedarf_mm === 2000 - 25 + 12 + 10, "Bedarf nach der Iteration: " + sg.bedarf_mm);
});

t("#92 [A-19]/[Z-8] Nachweis-Modus reicht dieselben Einbaulagen durch", () => {
  const ps = { max_span_grid: 3, force_kN: 60, rod_lengths_mm: [1000, 500], rod_rest_mm: 210,
    rod_overhang_mm: 10, top_connection: "spannplatte", rod_fuss_offset_mm: 25, rod_kopf_zuschlag_mm: 12 };
  const w = nachweisPruefen({ ...ENGINE_BASE, height_mm: 2000, prestress: ps,
    load: { qk_area: 1.0, gammaQ: 1.5 } }).wandelement;
  assert(w.prestress.rod_fuss_offset_mm === 25 && w.prestress.rod_kopf_zuschlag_mm === 12, "Durchreiche");
  assert(w.tension_columns[0].segments[0].bedarf_mm === 1997, "Bedarf im Nachweis-Modus");
});

t("#92 [A-19]/[Z-8] ohne Einbaulagen bleibt die Auslegung bit-genau der Altstand", () => {
  const ps = { rod_lengths_mm: [1000, 500], rod_rest_mm: 210, rod_overhang_mm: 10,
    top_connection: "spannplatte" };
  const a = autoAuslegung({ ...ENGINE_BASE, height_mm: 2000, prestress: ps,
    load: { qk_area: 0.5, gammaQ: 1.5 } });
  const b = autoAuslegung({ ...ENGINE_BASE, height_mm: 2000, load: { qk_area: 0.5, gammaQ: 1.5 },
    prestress: { ...ps, rod_fuss_offset_mm: 0, rod_kopf_zuschlag_mm: null } });
  assert(JSON.stringify(a.wandelement) === JSON.stringify(b.wandelement), "bit-gleich");
  assert(!("rod_fuss_offset_mm" in a.wandelement.prestress), "kein Schluessel ohne Angabe");
});

// ---------------------------------------------------------------------------
// SCHLUESSELWEITE DER KOPPLUNGSMUTTER (#97) — reine DURCHREICHE
// ---------------------------------------------------------------------------
// Modul 1 leitet `kupplung_sw_mm` aus dem gewaehlten Katalogprodukt ab; der Kern reicht es
// unveraendert durch, damit die Ausgaben die Mutter spaeter masstaeblich zeichnen koennen, ohne
// den Katalog zu lesen ([D-1]). GERECHNET wird damit nichts — genau das halten die Tests fest:
// das Wandelement ist mit und ohne das Feld bis auf diesen einen Schluessel bit-gleich.
// Gefahren wird derselbe `orakel()`-Weg wie bei #92: das ECHTE Python-Orakel als Unterprozess,
// damit die Behauptung "beide Kerne bit-gleich" fuer dieses Feld auch belegt ist.
const PS97 = { rod_lengths_mm: [1000, 500], rod_rest_mm: 210, rod_overhang_mm: 10,
  top_connection: "spannplatte", kupplung_sw_mm: 17 };
const WAND97 = { name: "schluesselweite", length_mm: 6 * GRID, height_mm: 2000 };
const bau97 = (ps) => buildWall(WAND97.name, WAND97.length_mm, WAND97.height_mm, [], null, ps);

t("#97 Die Schluesselweite reist durch den Kern und ist py/mjs bit-gleich (echtes Python-Orakel)", () => {
  const js = bau97(PS97);
  assert(js.prestress.kupplung_sw_mm === 17,
    "Schluesselweite im Wandelement: " + js.prestress.kupplung_sw_mm);
  deepEqual(js, orakel({ ...WAND97, prestress: PS97 }));   // bit-genau, ganzes Wandelement
  // Ein zweites Produkt mit anderer Schluesselweite ergibt einen anderen Wert — und aendert
  // sonst NICHTS: die Zerlegung ist bis auf diesen Schluessel dieselbe.
  const js24 = bau97({ ...PS97, kupplung_sw_mm: 24 });
  assert(js24.prestress.kupplung_sw_mm === 24, "zweites Mass: " + js24.prestress.kupplung_sw_mm);
  deepEqual({ ...js24, prestress: { ...js24.prestress, kupplung_sw_mm: 17 } }, js);
});

t("#97 Ohne Schluesselweite ist das Ergebnis bit-genau der Altstand", () => {
  const { kupplung_sw_mm, ...ohne } = PS97;                // eslint-disable-line no-unused-vars
  const a = bau97(ohne);
  // Weder `0` noch `null` erfinden ein Feld — und beide sind bit-genau der Fall ohne Angabe.
  deepEqual(bau97({ ...ohne, kupplung_sw_mm: 0 }), a);
  deepEqual(bau97({ ...ohne, kupplung_sw_mm: null }), a);
  assert(!("kupplung_sw_mm" in a.prestress),
    "kein Schluessel ohne Angabe: " + Object.keys(a.prestress).join(","));
  // Und die Nullwirkung gegen den gesetzten Fall: nur dieser eine Schluessel kommt hinzu.
  const mit = bau97(PS97);
  delete mit.prestress.kupplung_sw_mm;
  deepEqual(mit, a);
});

t("#97 Die Schluesselweite reist durch psOf() (Auslegung und Nachweis)", () => {
  // `psOf()` in `sembla-engine.js` ist eine FELDLISTE und baut `prestress` je Iteration neu —
  // ohne Eintrag dort waere das Feld nach der ersten Iteration weg.
  const last = { qk_area: 0.5, gammaQ: 1.5 };
  const auto = autoAuslegung({ ...ENGINE_BASE, height_mm: 2000, prestress: PS97, load: last });
  assert(auto.wandelement.prestress.kupplung_sw_mm === 17,
    "nach der Auslegung: " + auto.wandelement.prestress.kupplung_sw_mm);
  const nw = nachweisPruefen({ ...ENGINE_BASE, height_mm: 2000, load: { qk_area: 1.0, gammaQ: 1.5 },
    prestress: { ...PS97, max_span_grid: 3, force_kN: 60 } }).wandelement;
  assert(nw.prestress.kupplung_sw_mm === 17, "im Nachweis-Modus: " + nw.prestress.kupplung_sw_mm);
  // Und auch hier: die Auslegung selbst bleibt bit-genau der Altstand.
  const { kupplung_sw_mm, ...ohne } = PS97;                // eslint-disable-line no-unused-vars
  const b = autoAuslegung({ ...ENGINE_BASE, height_mm: 2000, prestress: ohne, load: last });
  delete auto.wandelement.prestress.kupplung_sw_mm;
  deepEqual(auto.wandelement, b.wandelement);
  assert(!("kupplung_sw_mm" in b.wandelement.prestress), "kein Schluessel ohne Angabe");
});

// ---------------------------------------------------------------------------
// EINBAUHOEHE UND SCHLUESSELWEITE DER SPANNMUTTER (#97) — Durchreiche; die HOEHE rechnet mit
// ---------------------------------------------------------------------------
// Modul 1 leitet `spannmutter_h_mm`/`spannmutter_sw_mm` aus dem gewaehlten Katalogprodukt ab;
// der Kern reicht beide unveraendert durch, damit die Ausgaben die Mutter spaeter masstaeblich
// zeichnen koennen, ohne den Katalog zu lesen ([D-1]). Die SCHLUESSELWEITE rechnet nicht mit.
// Die HOEHE ist seit 07.12.2026 (Felix Bauroth, [Z-8]) ein Rechenwert: ueber einer Spannplatte
// geht sie in den Stangenbedarf ein, weil der Ueberstand ab Oberkante Spannmutter zaehlt —
// unter einem Kopfblech nicht. Gefahren wird derselbe `orakel()`-Weg wie bei #92 und der
// Kopplungsmutter: das ECHTE Python-Orakel als Unterprozess, damit "beide Kerne bit-gleich"
// belegt ist.
const PS97SM = { rod_lengths_mm: [1000, 500], rod_rest_mm: 210, rod_overhang_mm: 10,
  top_connection: "spannplatte", spannmutter_h_mm: 10, spannmutter_sw_mm: 17 };
const WAND97SM = { name: "spannmutter", length_mm: 6 * GRID, height_mm: 2000 };
const bau97sm = (ps) => buildWall(WAND97SM.name, WAND97SM.length_mm, WAND97SM.height_mm, [], null, ps);

t("#97 Beide Spannmuttermasse reisen durch den Kern und sind py/mjs bit-gleich (echtes Orakel)", () => {
  const js = bau97sm(PS97SM);
  assert(js.prestress.spannmutter_h_mm === 10, "Einbauhoehe: " + js.prestress.spannmutter_h_mm);
  assert(js.prestress.spannmutter_sw_mm === 17, "Schluesselweite: " + js.prestress.spannmutter_sw_mm);
  deepEqual(js, orakel({ ...WAND97SM, prestress: PS97SM }));   // bit-genau, ganzes Wandelement
  // Eine andere SCHLUESSELWEITE ergibt einen anderen Wert — und aendert sonst NICHTS.
  const jsSw = bau97sm({ ...PS97SM, spannmutter_sw_mm: 13 });
  assert(jsSw.prestress.spannmutter_sw_mm === 13, "zweite Schluesselweite: " + jsSw.prestress.spannmutter_sw_mm);
  deepEqual({ ...jsSw, prestress: { ...jsSw.prestress, spannmutter_sw_mm: 17 } }, js);
  // Eine andere HOEHE verschiebt den Bedarf je Segment um genau die Differenz ([Z-8]).
  const js2 = bau97sm({ ...PS97SM, spannmutter_h_mm: 8, spannmutter_sw_mm: 13 });
  assert(js2.prestress.spannmutter_h_mm === 8 && js2.prestress.spannmutter_sw_mm === 13,
    "zweites Produkt: " + js2.prestress.spannmutter_h_mm + "/" + js2.prestress.spannmutter_sw_mm);
  js.tension_columns.forEach((c, i) => c.segments.forEach((sg, j) => {
    const sg2 = js2.tension_columns[i].segments[j];
    assert(sg.bedarf_mm - sg2.bedarf_mm === 2 && sg.ueberstand_mm - sg2.ueberstand_mm === 2,
      "Bedarf folgt der Mutterhoehe: " + sg.bedarf_mm + " / " + sg2.bedarf_mm);
  }));
  deepEqual(js2, orakel({ ...WAND97SM, prestress: { ...PS97SM, spannmutter_h_mm: 8, spannmutter_sw_mm: 13 } }));
});

t("#97 Ohne Spannmuttermass ist das Ergebnis bit-genau der Altstand", () => {
  const { spannmutter_h_mm, spannmutter_sw_mm, ...ohne } = PS97SM;   // eslint-disable-line no-unused-vars
  const a = bau97sm(ohne);
  // Weder `0` noch `null` erfinden ein Feld — und beide sind bit-genau der Fall ohne Angabe.
  deepEqual(bau97sm({ ...ohne, spannmutter_h_mm: 0, spannmutter_sw_mm: 0 }), a);
  deepEqual(bau97sm({ ...ohne, spannmutter_h_mm: null, spannmutter_sw_mm: null }), a);
  assert(!("spannmutter_h_mm" in a.prestress) && !("spannmutter_sw_mm" in a.prestress),
    "kein Schluessel ohne Angabe: " + Object.keys(a.prestress).join(","));
  // Auch der Kern ohne Angabe ist py/mjs bit-gleich — das Ausbleiben des Schluessels ebenso.
  deepEqual(a, orakel({ ...WAND97SM, prestress: ohne }));
  // Die beiden Masse sind UNABHAENGIG: eine gepflegte Hoehe ohne Schluesselweite ergibt genau
  // ein Feld.
  const nurH = bau97sm({ ...ohne, spannmutter_h_mm: 10 });
  assert(nurH.prestress.spannmutter_h_mm === 10 && !("spannmutter_sw_mm" in nurH.prestress),
    "nur die Hoehe: " + Object.keys(nurH.prestress).join(","));
  deepEqual(nurH, orakel({ ...WAND97SM, prestress: { ...ohne, spannmutter_h_mm: 10 } }));
  // Die SCHLUESSELWEITE allein hat Nullwirkung: nur dieser Schluessel kommt hinzu.
  const nurSw = bau97sm({ ...ohne, spannmutter_sw_mm: 17 });
  delete nurSw.prestress.spannmutter_sw_mm;
  deepEqual(nurSw, a);
  // Die HOEHE rechnet ueber der Spannplatte mit ([Z-8], 07.12.2026): je Segment genau +10 mm
  // Bedarf und Ueberstand gegenueber dem Stand ohne Mass — sonst aendert sich an Geometrie,
  // Achsen und Ankern nichts.
  const mit = bau97sm(PS97SM);
  mit.tension_columns.forEach((c, i) => c.segments.forEach((sg, j) => {
    const alt = a.tension_columns[i].segments[j];
    assert(sg.anker_oben === "spannplatte" && sg.bedarf_mm === alt.bedarf_mm + 10
      && sg.ueberstand_mm === alt.ueberstand_mm + 10,
      "Bedarf +Mutterhoehe: " + sg.bedarf_mm + " / " + alt.bedarf_mm);
  }));
  deepEqual(mit.tension_columns.map(c => c.k), a.tension_columns.map(c => c.k));
  // Unter einem KOPFBLECH rechnet sie nicht mit: dort bleibt der Bedarf bit-genau der bisherige.
  const kb = bau97sm({ ...PS97SM, top_connection: "blech" });
  const kbOhne = bau97sm({ ...ohne, top_connection: "blech" });
  delete kb.prestress.spannmutter_h_mm; delete kb.prestress.spannmutter_sw_mm;
  deepEqual(kb, kbOhne);
});

t("#97 Beide Spannmuttermasse reisen durch psOf() (Auslegung und Nachweis)", () => {
  // `psOf()` in `sembla-engine.js` ist eine FELDLISTE und baut `prestress` je Iteration neu —
  // ohne Eintrag dort waeren die Felder nach der ersten Iteration weg.
  const last = { qk_area: 0.5, gammaQ: 1.5 };
  const auto = autoAuslegung({ ...ENGINE_BASE, height_mm: 2000, prestress: PS97SM, load: last });
  assert(auto.wandelement.prestress.spannmutter_h_mm === 10
    && auto.wandelement.prestress.spannmutter_sw_mm === 17,
    "nach der Auslegung: " + JSON.stringify(auto.wandelement.prestress.spannmutter_h_mm) + "/"
      + JSON.stringify(auto.wandelement.prestress.spannmutter_sw_mm));
  const nw = nachweisPruefen({ ...ENGINE_BASE, height_mm: 2000, load: { qk_area: 1.0, gammaQ: 1.5 },
    prestress: { ...PS97SM, max_span_grid: 3, force_kN: 60 } }).wandelement;
  assert(nw.prestress.spannmutter_h_mm === 10 && nw.prestress.spannmutter_sw_mm === 17,
    "im Nachweis-Modus: " + nw.prestress.spannmutter_h_mm + "/" + nw.prestress.spannmutter_sw_mm);
  // Die Mutterhoehe rechnet auch auf dem Engine-Weg mit ([Z-8]): Bedarf = 2000 + 10 + 10.
  assert(auto.wandelement.tension_columns[0].segments[0].bedarf_mm === 2020,
    "Bedarf nach der Auslegung: " + auto.wandelement.tension_columns[0].segments[0].bedarf_mm);
  assert(nw.tension_columns[0].segments[0].bedarf_mm === 2020,
    "Bedarf im Nachweis-Modus: " + nw.tension_columns[0].segments[0].bedarf_mm);
  // Die SCHLUESSELWEITE bleibt reine Durchreiche: mit und ohne sie dieselbe Auslegung.
  const { spannmutter_sw_mm, ...ohneSw } = PS97SM;                    // eslint-disable-line no-unused-vars
  const b = autoAuslegung({ ...ENGINE_BASE, height_mm: 2000, prestress: ohneSw, load: last });
  delete auto.wandelement.prestress.spannmutter_sw_mm;
  deepEqual(auto.wandelement, b.wandelement);
  const { spannmutter_h_mm, ...ohne } = ohneSw;                       // eslint-disable-line no-unused-vars
  const c = autoAuslegung({ ...ENGINE_BASE, height_mm: 2000, prestress: ohne, load: last });
  assert(!("spannmutter_h_mm" in c.wandelement.prestress)
    && !("spannmutter_sw_mm" in c.wandelement.prestress), "kein Schluessel ohne Angabe");
});

// ---------------------------------------------------------------------------
// BREITE DER SPANNPLATTE (#97) — reine DURCHREICHE
// ---------------------------------------------------------------------------
// Modul 1 leitet `spannplatte_b_mm` aus dem Katalogfeld `breite_mm` der Rolle „Spannplatte" ab;
// der Kern reicht die Breite unveraendert durch, damit die Ausgaben die Platte spaeter
// masstaeblich zeichnen koennen, ohne den Katalog zu lesen ([D-1]). GERECHNET wird damit nichts
// — genau das halten die Tests fest: das Wandelement ist mit und ohne das Feld bis auf diesen
// einen Schluessel bit-gleich. Nicht zu verwechseln mit `rod_kopf_zuschlag_mm`, der DICKE
// derselben Platte: die ist ein echter Rechenwert und geht in den Bedarf ein.
// Gefahren wird derselbe `orakel()`-Weg wie bei #92, der Kopplungsmutter und der Spannmutter:
// das ECHTE Python-Orakel als Unterprozess, damit "beide Kerne bit-gleich" belegt ist.
const PS97SP = { rod_lengths_mm: [1000, 500], rod_rest_mm: 210, rod_overhang_mm: 10,
  top_connection: "spannplatte", spannplatte_b_mm: 120 };
const WAND97SP = { name: "spannplatte", length_mm: 6 * GRID, height_mm: 2000 };
const bau97sp = (ps) => buildWall(WAND97SP.name, WAND97SP.length_mm, WAND97SP.height_mm, [], null, ps);

t("#97 Die Plattenbreite reist durch den Kern und ist py/mjs bit-gleich (echtes Orakel)", () => {
  const js = bau97sp(PS97SP);
  assert(js.prestress.spannplatte_b_mm === 120, "Breite: " + js.prestress.spannplatte_b_mm);
  deepEqual(js, orakel({ ...WAND97SP, prestress: PS97SP }));   // bit-genau, ganzes Wandelement
  // Ein zweites Produkt mit anderer Breite ergibt einen anderen Wert — und aendert sonst NICHTS.
  const js2 = bau97sp({ ...PS97SP, spannplatte_b_mm: 110 });
  assert(js2.prestress.spannplatte_b_mm === 110, "zweites Produkt: " + js2.prestress.spannplatte_b_mm);
  deepEqual({ ...js2, prestress: { ...js2.prestress, spannplatte_b_mm: 120 } }, js);
  deepEqual(js2, orakel({ ...WAND97SP, prestress: { ...PS97SP, spannplatte_b_mm: 110 } }));
});

t("#97 Ohne Plattenbreite ist das Ergebnis bit-genau der Altstand", () => {
  const { spannplatte_b_mm, ...ohne } = PS97SP;               // eslint-disable-line no-unused-vars
  const a = bau97sp(ohne);
  // Weder `0` noch `null` erfinden ein Feld — und beide sind bit-genau der Fall ohne Angabe.
  deepEqual(bau97sp({ ...ohne, spannplatte_b_mm: 0 }), a);
  deepEqual(bau97sp({ ...ohne, spannplatte_b_mm: null }), a);
  assert(!("spannplatte_b_mm" in a.prestress),
    "kein Schluessel ohne Angabe: " + Object.keys(a.prestress).join(","));
  // Auch der Kern ohne Angabe ist py/mjs bit-gleich — das Ausbleiben des Schluessels ebenso.
  deepEqual(a, orakel({ ...WAND97SP, prestress: ohne }));
  // Und die Nullwirkung gegen den gesetzten Fall: nur dieser eine Schluessel kommt hinzu.
  const mit = bau97sp(PS97SP);
  delete mit.prestress.spannplatte_b_mm;
  deepEqual(mit, a);
  // Die Breite ist UNABHAENGIG von der Dicke (`rod_kopf_zuschlag_mm`): ein gesetzter
  // Kopfzuschlag rechnet unveraendert weiter, die Breite kommt nur als Feld hinzu.
  const mitDicke = bau97sp({ ...ohne, rod_kopf_zuschlag_mm: 10 });
  const beide = bau97sp({ ...PS97SP, rod_kopf_zuschlag_mm: 10 });
  assert(beide.prestress.spannplatte_b_mm === 120 && beide.prestress.rod_kopf_zuschlag_mm === 10,
    "beide Masse: " + Object.keys(beide.prestress).join(","));
  delete beide.prestress.spannplatte_b_mm;
  deepEqual(beide, mitDicke);
});

t("#97 Die Plattenbreite reist durch psOf() (Auslegung und Nachweis)", () => {
  // `psOf()` in `sembla-engine.js` ist eine FELDLISTE und baut `prestress` je Iteration neu —
  // ohne Eintrag dort waere das Feld nach der ersten Iteration weg.
  const last = { qk_area: 0.5, gammaQ: 1.5 };
  const auto = autoAuslegung({ ...ENGINE_BASE, height_mm: 2000, prestress: PS97SP, load: last });
  assert(auto.wandelement.prestress.spannplatte_b_mm === 120,
    "nach der Auslegung: " + JSON.stringify(auto.wandelement.prestress.spannplatte_b_mm));
  const nw = nachweisPruefen({ ...ENGINE_BASE, height_mm: 2000, load: { qk_area: 1.0, gammaQ: 1.5 },
    prestress: { ...PS97SP, max_span_grid: 3, force_kN: 60 } }).wandelement;
  assert(nw.prestress.spannplatte_b_mm === 120,
    "im Nachweis-Modus: " + nw.prestress.spannplatte_b_mm);
  // Und auch hier: die Auslegung selbst bleibt bit-genau der Altstand.
  const { spannplatte_b_mm, ...ohne } = PS97SP;               // eslint-disable-line no-unused-vars
  const b = autoAuslegung({ ...ENGINE_BASE, height_mm: 2000, prestress: ohne, load: last });
  delete auto.wandelement.prestress.spannplatte_b_mm;
  deepEqual(auto.wandelement, b.wandelement);
  assert(!("spannplatte_b_mm" in b.wandelement.prestress), "kein Schluessel ohne Angabe");
});

// ---------------------------------------------------------------------------
// MASSE DER MUTTER EINLEGEBLECH UND DER SECHSKANTSCHRAUBE FUSS (#97) — reine DURCHREICHE
// ---------------------------------------------------------------------------
// Modul 1 leitet `zp_mutter_h_mm`/`zp_mutter_sw_mm` aus der Rolle „Mutter Einlegeblech" und
// `senkkopf_sw_mm` aus der Rolle „Sechskantschraube Fuss" ab; der Kern reicht alle drei
// unveraendert durch, damit die Ausgaben beide Teile spaeter masstaeblich zeichnen koennen,
// ohne den Katalog zu lesen ([D-1]). GERECHNET wird damit nichts — genau das halten die Tests
// fest: das Wandelement ist mit und ohne die Felder bis auf diese Schluessel bit-gleich. Eine
// KOPFHOEHE der Schraube gibt es bewusst nicht (keine Norm genannt), es wird also auch kein
// Feld dafuer geprueft. Gefahren wird derselbe `orakel()`-Weg wie bei #92 und den drei
// Vorgaengerteilen: das ECHTE Python-Orakel als Unterprozess.
const PS97ZP = { rod_lengths_mm: [1000, 500], rod_rest_mm: 210, rod_overhang_mm: 10,
  top_connection: "spannplatte", zp_mutter_h_mm: 8, zp_mutter_sw_mm: 17, senkkopf_sw_mm: 17 };
const WAND97ZP = { name: "einlegemutter", length_mm: 6 * GRID, height_mm: 2000 };
const bau97zp = (ps) => buildWall(WAND97ZP.name, WAND97ZP.length_mm, WAND97ZP.height_mm, [], null, ps);

t("#97 Alle drei Masse reisen durch den Kern und sind py/mjs bit-gleich (echtes Orakel)", () => {
  const js = bau97zp(PS97ZP);
  assert(js.prestress.zp_mutter_h_mm === 8, "Einbauhoehe Mutter: " + js.prestress.zp_mutter_h_mm);
  assert(js.prestress.zp_mutter_sw_mm === 17, "SW Mutter: " + js.prestress.zp_mutter_sw_mm);
  assert(js.prestress.senkkopf_sw_mm === 17, "SW Schraube: " + js.prestress.senkkopf_sw_mm);
  deepEqual(js, orakel({ ...WAND97ZP, prestress: PS97ZP }));   // bit-genau, ganzes Wandelement
  // Andere Produkte ergeben andere Werte — und aendern sonst NICHTS.
  const js2 = bau97zp({ ...PS97ZP, zp_mutter_h_mm: 6.5, zp_mutter_sw_mm: 13, senkkopf_sw_mm: 13 });
  assert(js2.prestress.zp_mutter_h_mm === 6.5 && js2.prestress.zp_mutter_sw_mm === 13
    && js2.prestress.senkkopf_sw_mm === 13,
    "zweites Produkt: " + JSON.stringify(js2.prestress.zp_mutter_h_mm) + "/"
      + js2.prestress.zp_mutter_sw_mm + "/" + js2.prestress.senkkopf_sw_mm);
  deepEqual({ ...js2, prestress: { ...js2.prestress, zp_mutter_h_mm: 8, zp_mutter_sw_mm: 17,
    senkkopf_sw_mm: 17 } }, js);
  // Der nicht ganzzahlige Fall belegt zugleich die int/float-Normalisierung des Orakels.
  deepEqual(js2, orakel({ ...WAND97ZP, prestress: { ...PS97ZP, zp_mutter_h_mm: 6.5,
    zp_mutter_sw_mm: 13, senkkopf_sw_mm: 13 } }));
});

t("#97 Ohne diese Masse ist das Ergebnis bit-genau der Altstand", () => {
  const { zp_mutter_h_mm, zp_mutter_sw_mm, senkkopf_sw_mm, ...ohne } = PS97ZP;   // eslint-disable-line no-unused-vars
  const a = bau97zp(ohne);
  // Weder `0` noch `null` erfinden ein Feld — und beide sind bit-genau der Fall ohne Angabe.
  deepEqual(bau97zp({ ...ohne, zp_mutter_h_mm: 0, zp_mutter_sw_mm: 0, senkkopf_sw_mm: 0 }), a);
  deepEqual(bau97zp({ ...ohne, zp_mutter_h_mm: null, zp_mutter_sw_mm: null, senkkopf_sw_mm: null }), a);
  assert(!("zp_mutter_h_mm" in a.prestress) && !("zp_mutter_sw_mm" in a.prestress)
    && !("senkkopf_sw_mm" in a.prestress),
    "kein Schluessel ohne Angabe: " + Object.keys(a.prestress).join(","));
  // Auch der Kern ohne Angabe ist py/mjs bit-gleich — das Ausbleiben der Schluessel ebenso.
  deepEqual(a, orakel({ ...WAND97ZP, prestress: ohne }));
  // Die drei Masse sind UNABHAENGIG: nur die Hoehe der Mutter gepflegt ergibt genau ein Feld.
  const nurH = bau97zp({ ...ohne, zp_mutter_h_mm: 8 });
  assert(nurH.prestress.zp_mutter_h_mm === 8 && !("zp_mutter_sw_mm" in nurH.prestress)
    && !("senkkopf_sw_mm" in nurH.prestress),
    "nur die Hoehe: " + Object.keys(nurH.prestress).join(","));
  deepEqual(nurH, orakel({ ...WAND97ZP, prestress: { ...ohne, zp_mutter_h_mm: 8 } }));
  // Und ebenso allein die Schluesselweite der Schraube — sie haengt an keiner der beiden anderen.
  const nurSk = bau97zp({ ...ohne, senkkopf_sw_mm: 17 });
  assert(nurSk.prestress.senkkopf_sw_mm === 17 && !("zp_mutter_h_mm" in nurSk.prestress)
    && !("zp_mutter_sw_mm" in nurSk.prestress),
    "nur die Schraube: " + Object.keys(nurSk.prestress).join(","));
  deepEqual(nurSk, orakel({ ...WAND97ZP, prestress: { ...ohne, senkkopf_sw_mm: 17 } }));
  // Und die Nullwirkung gegen den gesetzten Fall: nur diese Schluessel kommen hinzu.
  const mit = bau97zp(PS97ZP);
  delete mit.prestress.zp_mutter_h_mm; delete mit.prestress.zp_mutter_sw_mm;
  delete mit.prestress.senkkopf_sw_mm;
  deepEqual(mit, a);
});

t("#97 Alle drei Masse reisen durch psOf() (Auslegung und Nachweis)", () => {
  // `psOf()` in `sembla-engine.js` ist eine FELDLISTE und baut `prestress` je Iteration neu —
  // ohne Eintrag dort waeren die Felder nach der ersten Iteration weg.
  const last = { qk_area: 0.5, gammaQ: 1.5 };
  const auto = autoAuslegung({ ...ENGINE_BASE, height_mm: 2000, prestress: PS97ZP, load: last });
  assert(auto.wandelement.prestress.zp_mutter_h_mm === 8
    && auto.wandelement.prestress.zp_mutter_sw_mm === 17
    && auto.wandelement.prestress.senkkopf_sw_mm === 17,
    "nach der Auslegung: " + JSON.stringify(auto.wandelement.prestress.zp_mutter_h_mm) + "/"
      + JSON.stringify(auto.wandelement.prestress.zp_mutter_sw_mm) + "/"
      + JSON.stringify(auto.wandelement.prestress.senkkopf_sw_mm));
  const nw = nachweisPruefen({ ...ENGINE_BASE, height_mm: 2000, load: { qk_area: 1.0, gammaQ: 1.5 },
    prestress: { ...PS97ZP, max_span_grid: 3, force_kN: 60 } }).wandelement;
  assert(nw.prestress.zp_mutter_h_mm === 8 && nw.prestress.zp_mutter_sw_mm === 17
    && nw.prestress.senkkopf_sw_mm === 17,
    "im Nachweis-Modus: " + nw.prestress.zp_mutter_h_mm + "/" + nw.prestress.zp_mutter_sw_mm
      + "/" + nw.prestress.senkkopf_sw_mm);
  // Und auch hier: die Auslegung selbst bleibt bit-genau der Altstand.
  const { zp_mutter_h_mm, zp_mutter_sw_mm, senkkopf_sw_mm, ...ohne } = PS97ZP;   // eslint-disable-line no-unused-vars
  const b = autoAuslegung({ ...ENGINE_BASE, height_mm: 2000, prestress: ohne, load: last });
  delete auto.wandelement.prestress.zp_mutter_h_mm;
  delete auto.wandelement.prestress.zp_mutter_sw_mm;
  delete auto.wandelement.prestress.senkkopf_sw_mm;
  deepEqual(auto.wandelement, b.wandelement);
  assert(!("zp_mutter_h_mm" in b.wandelement.prestress)
    && !("zp_mutter_sw_mm" in b.wandelement.prestress)
    && !("senkkopf_sw_mm" in b.wandelement.prestress), "kein Schluessel ohne Angabe");
});

// ---------------------------------------------------------------------------
// SCHAFTDURCHMESSER DER SECHSKANTSCHRAUBE FUSS (2026-10-07, [D-4]) — reine DURCHREICHE
// ---------------------------------------------------------------------------
// Modul 1 / `sembla-wandanlage.js` leiten `senkkopf_d_mm` aus dem Gewinde der Rolle
// „Sechskantschraube Fuss" ab (M10 -> 10). Der Kern reicht es nur durch — py/mjs bit-gleich,
// ohne Angabe kein Schluessel, und auch durch `psOf()` der Auslegung.
t("2026-10-07 senkkopf_d_mm reist durch Kern und Auslegung, py/mjs bit-gleich", () => {
  const ps = { ...PS97ZP, senkkopf_d_mm: 10 };
  const js = bau97zp(ps);
  assert(js.prestress.senkkopf_d_mm === 10, "Schaft: " + js.prestress.senkkopf_d_mm);
  deepEqual(js, orakel({ ...WAND97ZP, prestress: ps }));
  deepEqual(bau97zp({ ...PS97ZP, senkkopf_d_mm: 8.5 }),
    orakel({ ...WAND97ZP, prestress: { ...PS97ZP, senkkopf_d_mm: 8.5 } }));
  const a = bau97zp(PS97ZP);
  deepEqual(bau97zp({ ...PS97ZP, senkkopf_d_mm: 0 }), a);
  deepEqual(bau97zp({ ...PS97ZP, senkkopf_d_mm: null }), a);
  assert(!("senkkopf_d_mm" in a.prestress), "kein Schluessel ohne Angabe");
  delete js.prestress.senkkopf_d_mm;
  deepEqual(js, a);
  const auto = autoAuslegung({ ...ENGINE_BASE, height_mm: 2000, prestress: ps,
    load: { qk_area: 0.5, gammaQ: 1.5 } });
  assert(auto.wandelement.prestress.senkkopf_d_mm === 10,
    "nach der Auslegung: " + auto.wandelement.prestress.senkkopf_d_mm);
});

// ---------------------------------------------------------------------------
// BREITE DES EINLEGEBLECHS ([A-14], Katalogfassung v5) — reine DURCHREICHE
// ---------------------------------------------------------------------------
// Modul 1 leitet `einlegeblech_b_mm` aus `breite_mm` der Rolle „Einlegeblech" ab (Mass in
// Wandrichtung); der Kern reicht es unveraendert durch, damit die Ausgaben das Blech
// masstaeblich zeichnen koennen ([D-1]). Gerechnet wird damit nichts.
const PSEB = { rod_lengths_mm: [1000, 500], rod_rest_mm: 210, rod_overhang_mm: 10,
  top_connection: "spannplatte", einlegeblech_b_mm: 30 };
const WANDEB = { name: "einlegeblech", length_mm: 6 * GRID, height_mm: 2000 };
const bauEb = (ps) => buildWall(WANDEB.name, WANDEB.length_mm, WANDEB.height_mm, [], null, ps);

t("Einlegeblech: Breite reist durch den Kern, py/mjs bit-gleich, sonst Altstand", () => {
  const js = bauEb(PSEB);
  assert(js.prestress.einlegeblech_b_mm === 30, "Breite: " + js.prestress.einlegeblech_b_mm);
  deepEqual(js, orakel({ ...WANDEB, prestress: PSEB }));
  const js2 = bauEb({ ...PSEB, einlegeblech_b_mm: 32.5 });
  deepEqual(js2, orakel({ ...WANDEB, prestress: { ...PSEB, einlegeblech_b_mm: 32.5 } }));
  const { einlegeblech_b_mm, ...ohne } = PSEB;                 // eslint-disable-line no-unused-vars
  const a = bauEb(ohne);
  deepEqual(bauEb({ ...ohne, einlegeblech_b_mm: 0 }), a);
  deepEqual(bauEb({ ...ohne, einlegeblech_b_mm: null }), a);
  assert(!("einlegeblech_b_mm" in a.prestress), "kein Schluessel ohne Angabe");
  deepEqual(a, orakel({ ...WANDEB, prestress: ohne }));
  delete js.prestress.einlegeblech_b_mm;
  deepEqual(js, a);
});

t("Einlegeblech: Breite reist durch psOf() (Auslegung und Nachweis)", () => {
  const last = { qk_area: 0.5, gammaQ: 1.5 };
  const auto = autoAuslegung({ ...ENGINE_BASE, height_mm: 2000, prestress: PSEB, load: last });
  assert(auto.wandelement.prestress.einlegeblech_b_mm === 30,
    "nach der Auslegung: " + auto.wandelement.prestress.einlegeblech_b_mm);
  const nw = nachweisPruefen({ ...ENGINE_BASE, height_mm: 2000, load: { qk_area: 1.0, gammaQ: 1.5 },
    prestress: { ...PSEB, max_span_grid: 3, force_kN: 60 } }).wandelement;
  assert(nw.prestress.einlegeblech_b_mm === 30, "im Nachweis-Modus: " + nw.prestress.einlegeblech_b_mm);
  const { einlegeblech_b_mm, ...ohne } = PSEB;                 // eslint-disable-line no-unused-vars
  const b = autoAuslegung({ ...ENGINE_BASE, height_mm: 2000, prestress: ohne, load: last });
  delete auto.wandelement.prestress.einlegeblech_b_mm;
  deepEqual(auto.wandelement, b.wandelement);
});

// ---------------------------------------------------------------------------
// SPANNACHSEN [V-3]/[V-11]/[V-12] (Paritaetsvertrag mit dem Python-Orakel, Fassung 29.10.2026)
// ---------------------------------------------------------------------------
// Die Rand-, Stapel- und Symmetriefaelle werden als REALE Waende ueber buildWall gebaut und ihre
// tension_columns gegen das ECHTE Python-Orakel gestellt — zusaetzlich zu den eingefrorenen
// Fixtures. Das Orakel bekommt Oeffnungen, Staffelung und die Ausgleichslage, weil genau diese
// die Bezugslage (Kopfsteine) verschieben.
console.log("SPANNACHSEN [V-3]/[V-11]/[V-12] (Paritaetsvertrag mit dem Python-Orakel):");
const PY_RAND = `
import json, sys
sys.path.insert(0, ${JSON.stringify(PYDIR)})
from sembla_core import build_wall, Opening
a = json.loads(sys.argv[1])
ops = [Opening(*o) for o in a["openings"]]
print(json.dumps(build_wall(a["name"], a["length_mm"], a["height_mm"], ops, None, a["prestress"],
                            a.get("steps"), a.get("interlocks"), a.get("ausgleich", False))))
`;
const orakelRand = (arg) =>
  JSON.parse(execFileSync("python3", ["-c", PY_RAND, JSON.stringify(arg)], { encoding: "utf8" }));

for (const [titel, arg, sollK] of [
  ["KKI-2-Skizze (erster i3 Feld 1+3)", { name: "kki2", length_mm: 3750, height_mm: 3000,
    openings: [], prestress: { max_span_grid: 3 } }, [0, 2, 4, 7, 10, 13, 16, 19, 22, 25, 28]],
  ["i3 an beiden Raendern (Gleichstand -> links)", { name: "i3i3", length_mm: 6 * GRID, height_mm: 2600,
    openings: [], prestress: { max_span_grid: 3 } }, [0, 2, 4]],
  ["i2 am Anfang der obersten Lage", { name: "i2A", length_mm: 5 * GRID, height_mm: 2600,
    openings: [], prestress: { max_span_grid: 3 } }, [1, 3]],
  ["Tuer bis zur Oberkante", { name: "tuerO", length_mm: 9 * GRID, height_mm: 2600,
    openings: [[3, 7, 0, 13, "tuer"]], prestress: { max_span_grid: 3 } }, [0, 2, 7]],
  ["i2-Stapel (SA 3a, #122)", { name: "i2S", length_mm: 2 * GRID, height_mm: 2600,
    openings: [], prestress: { max_span_grid: 3 } }, [0, 1]],
  ["i3-Stapel (SA 3b)", { name: "i3S", length_mm: 3 * GRID, height_mm: 2600,
    openings: [], prestress: { max_span_grid: 3 } }, [1]],
  ["oberste statt unterste Lage", { name: "ob", length_mm: 2000, height_mm: 2400,
    openings: [], prestress: { max_span_grid: 3 } }, [0, 2, 4, 7, 10, 12, 14]],   // [V-15]
  ["Ausgleichslage ist Bezugslage", { name: "ag", length_mm: 2000, height_mm: 2500,
    openings: [], prestress: { max_span_grid: 3 }, ausgleich: true }, [1, 3, 5, 8, 11, 13, 15]],
  ["Staffelung (lokale Oberkante)", { name: "st", length_mm: 3000, height_mm: 2600,
    openings: [], prestress: { max_span_grid: 3 },
    steps: [{ x0_mm: 1500, x1_mm: 3000, height_mm: 1600 }] }, [0, 2, 4, 7, 10, 12, 14, 17, 20, 22]],   // [V-7] entfallen, [V-15]
  ["Max.-Abstand 2 Raster", { name: "sp2", length_mm: 2000, height_mm: 2600,
    openings: [], prestress: { max_span_grid: 2 } }, [0, 2, 4, 6, 8, 10, 12, 14]],   // [V-15]
  // M5 am realen Pfad: dieselbe Wand mit gespeicherter Startachse 1 — Orakel und Core muessen
  // beide die Startachse ignorieren und dieselben Achsen liefern.
  ["Altstand mit start_axis_grid 1", { name: "sa1", length_mm: 2000, height_mm: 2600,
    openings: [], prestress: { max_span_grid: 3, start_axis_grid: 1 } },
    [1, 3, 5, 8, 11, 13, 15]],
]) {
  t(`${titel}: Core == Python-Orakel`, () => {
    const ops = arg.openings.map((o) => new Opening(...o));
    const js = buildWall(arg.name, arg.length_mm, arg.height_mm, ops, null, arg.prestress,
      arg.steps || [], null, arg.ausgleich || false);
    const py = orakelRand(arg);
    deepEqual(js.tension_columns, py.tension_columns);
    deepEqual(js.tension_columns.map((c) => c.k), sollK);
    // Die Achsregel darf die Steinaufteilung nicht anfassen ([N4]).
    deepEqual(js.courses, py.courses);
    assert(js.validation.ungehaltene_steine.length === 0, "[V-2] bleibt erfuellt");
  });
}

// ---------------------------------------------------------------------------
// AUSGLEICHSPUNKTE [A-20]/[A-21]/[A-22]/[A-23] (Issue #96)
// ---------------------------------------------------------------------------
// Hier stehen genau die Abnahmefaelle, die die goldenen Fixtures NICHT tragen koennen: keine
// der drei Referenzwaende ist 3,25 m lang, und die Abstandsaussage ist eine Eigenschaft ueber
// viele Waende statt ueber drei. Gefahren wird derselbe `orakelRand()`-Weg wie bei den
// Randverbaenden — das ECHTE Python-Orakel als Unterprozess —, damit die Bitgleichheit auch
// dieser Faelle bewiesen ist und nicht nur die der eingefrorenen Fixtures.
console.log("AUSGLEICHSPUNKTE [A-20]…[A-23] (Paritaetsvertrag mit dem Python-Orakel):");

t("[A-20]/[A-21] 3,25-m-Wand: Randplatten 25 mm innen, Stoesse, Abstand <= 350 (Core == Orakel)", () => {
  const arg = { name: "ag325", length_mm: 3250, height_mm: 2600, openings: [],
    prestress: { max_span_grid: 3 } };
  const js = buildWall(arg.name, arg.length_mm, arg.height_mm, [], null, arg.prestress);
  deepEqual(js.ausgleichspunkte, orakelRand(arg).ausgleichspunkte);
  // Fassung 14.12.2026 (Felix): Plattenachse 25 mm vom Blechrand (10 mm Kante + 30/2), je Luecke
  // die kleinste Zahl Auffuellungen mit Abstand <= 350 mm. Vorher: 10 Punkte (3 je Meter) ab 0.
  // Felix 18.12.2026: danach auf volle 5 mm gerundet (vorher 331/638/944/…/2287/2612/2919).
  deepEqual(js.ausgleichspunkte.map((p) => p.x_mm),
    [25, 330, 640, 945, 1250, 1440, 1625, 1810, 2000, 2285, 2610, 2920, 3225]);
  deepEqual(js.ausgleichspunkte.filter((p) => p.art === "wandende").map((p) => p.x_mm),
    [AUSGLEICH_ACHSMASS, arg.length_mm - AUSGLEICH_ACHSMASS]);
  // [A-21] Jede Bodenblech-Stossmitte traegt einen Pflichtpunkt. Diese Wand hat echte Stoesse
  // (1250 + 375 + 375 + 1250) — die Zusicherung laeuft also nicht ins Leere.
  const stoesse = js.base_plate.teile.slice(0, -1).map((tl) => tl.x0_mm + tl.raster_mm);
  assert(stoesse.length === 3, "Testvoraussetzung Blechstoesse: " + JSON.stringify(stoesse));
  for (const x of stoesse)
    assert(js.ausgleichspunkte.some((p) => p.x_mm === x && p.art === "blechstoss"),
      "Pflichtpunkt fehlt an der Stossmitte " + x);
  // Aufsteigend, innerhalb der Wand, Abstand nie ueber 350 mm (nach der 5-mm-Rundung hoechstens
  // 355 mm, Felix 18.12.2026: so gewollt, keine Neuberechnung).
  for (let i = 1; i < js.ausgleichspunkte.length; i++) {
    assert(js.ausgleichspunkte[i].x_mm > js.ausgleichspunkte[i - 1].x_mm,
      "nicht aufsteigend bei " + i);
    assert(js.ausgleichspunkte[i].x_mm % AUSGLEICH_RASTER === 0, "nicht auf 5 mm bei " + i);
    assert(js.ausgleichspunkte[i].x_mm - js.ausgleichspunkte[i - 1].x_mm <= AUSGLEICH_MAX_ABSTAND + AUSGLEICH_RASTER,
      "Abstand > 350 bei " + i);
  }
  // Zweimal rechnen ergibt dieselbe Liste (reine Funktion, kein Zustand).
  deepEqual(js.ausgleichspunkte,
    buildWall(arg.name, arg.length_mm, arg.height_mm, [], null, arg.prestress).ausgleichspunkte);
});

t("[A-23] keine Platte liegt naeher als 25 mm an einer Spannachse (Core == Orakel)", () => {
  let geprueft = 0, geklemmt = 0;
  for (const n of [2, 3, 5, 6, 7, 8, 9, 10, 13, 16, 20, 26, 33, 40]) {
    const arg = { name: "agv" + n, length_mm: n * GRID, height_mm: 2600, openings: [],
      prestress: { max_span_grid: 3 } };
    const js = buildWall(arg.name, arg.length_mm, arg.height_mm, [], null, arg.prestress);
    deepEqual(js.ausgleichspunkte, orakelRand(arg).ausgleichspunkte);
    const achsen = js.tension_columns.map((c) => c.x_mm);
    for (const p of js.ausgleichspunkte) {
      if (p.art !== "auffuellung") continue;
      const d = Math.min(...achsen.map((xa) => Math.abs(xa - p.x_mm)));
      assert(d >= AUSGLEICH_ACHSVERSATZ, `L=${n * GRID}, x=${p.x_mm}: Abstand ${d}`);
      // Felix 08.12.2026: jede Auffuellung liegt auf einem GANZEN Millimeter — auch die geklemmte
      // (Achse 62,5 + 125k ± 25 waere ein halber). Seit 18.12.2026 auf vollen 5 mm, von der
      // Achse weg gerundet (87,5 → 90, 37,5 → 35): die geklemmte liegt also 27,5 mm daneben.
      assert(Number.isInteger(p.x_mm), `L=${n * GRID}: x=${p.x_mm} nicht ganzzahlig`);
      assert(p.x_mm % AUSGLEICH_RASTER === 0, `L=${n * GRID}: x=${p.x_mm} nicht auf 5 mm`);
      if (d === AUSGLEICH_ACHSVERSATZ + 2.5) geklemmt++;
      geprueft++;
    }
  }
  assert(geprueft > 0, "keine Auffuellung geprueft");
  // Gegenprobe, dass die Regel kein totes Recht ist: in dieser Reihe wird wirklich geklemmt.
  // Ohne diese Zusicherung wuerde ein versehentlich abgeschalteter Versatz gruen durchlaufen.
  assert(geklemmt > 0, "der Achsversatz hat in der ganzen Reihe nie gegriffen");
  // [A-21] Pflichtpunkte sind vom Versatz ausgenommen — Stoesse liegen auf dem Raster, die
  // Randplatten 25 mm daneben und damit 37,5 mm neben jeder Achse; keiner wurde verschoben.
  const w = buildWall("agp", 5000, 2600, [], null, { top_connection: "blech" });
  const ax = w.tension_columns.map((c) => c.x_mm);
  for (const p of w.ausgleichspunkte) {
    if (p.art === "blechstoss") assert(p.x_mm % GRID === 0, "Stosspunkt verschoben: " + p.x_mm);
    if (p.art === "wandende") assert(p.x_mm === 25 || p.x_mm === 4975, "Randplatte: " + p.x_mm);
    assert(Math.min(...ax.map((xa) => Math.abs(xa - p.x_mm))) >= AUSGLEICH_ACHSMASS,
      "Platte zu nah an der Spannachse: " + p.x_mm);
  }
});

// ---------------------------------------------------------------------------
// AUSGLEICHSPUNKT-OVERRIDE [A-24] (Issue #96)
// ---------------------------------------------------------------------------
// Gefahren wird derselbe `orakelRand()`-Weg wie oben — das ECHTE Python-Orakel als
// Unterprozess. Die Harness reicht `prestress` als Objekt durch, der Override reist also
// ueber genau den Weg mit, den auch die Engine und Modul 1 benutzen.
console.log("\nAUSGLEICHSPUNKT-OVERRIDE [A-24] (Paritaetsvertrag mit dem Python-Orakel):");

t("[A-24] ohne Override ist die Verteilung unveraendert (mehrere Laengen, Core == Orakel)", () => {
  // Akzeptanztest 1. Zusaetzlich zur Bitgleichheit gegen das Orakel wird hier ausdruecklich
  // geprueft, dass durch die neue Verzweigung KEIN Feld entsteht, das es vorher nicht gab —
  // weder im Vorspannblock noch in der Validierung. Genau das haelt die goldenen Fixtures grün.
  for (const n of [2, 5, 8, 13, 26, 40]) {
    const arg = { name: "agov" + n, length_mm: n * GRID, height_mm: 2600, openings: [],
      prestress: { max_span_grid: 3 } };
    const js = buildWall(arg.name, arg.length_mm, arg.height_mm, [], null, arg.prestress);
    deepEqual(js.ausgleichspunkte, orakelRand(arg).ausgleichspunkte);
    // Ohne Override ist die Verteilung wortwoertlich die reine Funktion aus [A-20]…[A-23].
    const stoesse = js.base_plate.teile.slice(0, -1).map((tl) => tl.x0_mm + tl.raster_mm);
    deepEqual(js.ausgleichspunkte,
      verteileAusgleichspunkte(n * GRID, stoesse, js.tension_columns.map((c) => c.x_mm)));
    assert(!("ausgleich_override_mm" in js.prestress), "Feld ohne Override entstanden");
    assert(!("ausgleich_fehler" in js.validation), "Fehlerfeld ohne Override entstanden");
    assert(!("ausgleich_abstand" in js.validation), "Pruefhinweis ohne Override entstanden");
    assert(js.ausgleichspunkte.every((p) => p.art !== "manuell"), "art manuell ohne Override");
  }
});

t("[A-24] mit Override gilt genau die Liste — keine Auffuellung, kein Pflichtpunkt (Core == Orakel)", () => {
  // Akzeptanztest 2. Die Wand ist 3,25 m lang: die Verteilung ergaebe 13 Punkte mit beiden
  // Randplatten und drei Blechstossmitten. Der Override setzt DREI Punkte, von denen KEINER ein
  // Wandende und keiner eine Stossmitte ist — waere irgendetwas nachgeschoben, faellt es auf.
  const arg = { name: "agovA", length_mm: 3250, height_mm: 2600, openings: [],
    prestress: { max_span_grid: 3, ausgleich_override_mm: [300, 1700, 2900] } };
  const js = buildWall(arg.name, arg.length_mm, arg.height_mm, [], null, arg.prestress);
  deepEqual(js.ausgleichspunkte, orakelRand(arg).ausgleichspunkte);
  deepEqual(js.ausgleichspunkte, [{ x_mm: 300, art: "manuell" }, { x_mm: 1700, art: "manuell" },
    { x_mm: 2900, art: "manuell" }]);
  // Die Verteilung ist vollstaendig gesperrt: nichts aufgefuellt, kein Wandende, kein Blechstoss.
  const auto = buildWall(arg.name, arg.length_mm, arg.height_mm, [], null, { max_span_grid: 3 });
  assert(auto.ausgleichspunkte.length === 13, "Testvoraussetzung Auto-Punktzahl");
  assert(!js.ausgleichspunkte.some((p) => [0, 25, 3225, 3250].includes(p.x_mm)), "Wandende ergaenzt");
  assert(!("ausgleich_fehler" in js.validation), "unerwarteter Fehlereintrag");
  // Fassung 14.12.2026: die Abstaende 1400/1200 mm verletzen die 350 mm — benannt als
  // Pruefhinweis, die Punkte gelten trotzdem (nichts verworfen, nichts verschoben).
  deepEqual(js.validation.ausgleich_abstand, [
    { grund: "abstand_gross", x_mm: 300, bis_mm: 1700, abstand_mm: 1400 },
    { grund: "abstand_gross", x_mm: 1700, bis_mm: 2900, abstand_mm: 1200 }]);
  deepEqual(js.validation.ausgleich_abstand, orakelRand(arg).validation.ausgleich_abstand);
  // Zurueckgegeben wird die VALIDIERTE Liste am Wandelement (Must 1) — hier unveraendert.
  deepEqual(js.prestress.ausgleich_override_mm, [300, 1700, 2900]);
  // Die Stuecklistenmenge folgt der Punktzahl ([A-18]) — hier also drei statt 13.
  assert(js.ausgleichspunkte.length === 3, "Punktzahl mit Override");
});

t("[A-24] Wandenden sind zulaessig, Doppelte werden zusammengefasst (Core == Orakel)", () => {
  const arg = { name: "agovB", length_mm: 2000, height_mm: 2600, openings: [],
    prestress: { max_span_grid: 3, ausgleich_override_mm: [2000, 500, 500, 0] } };
  const js = buildWall(arg.name, arg.length_mm, arg.height_mm, [], null, arg.prestress);
  deepEqual(js.ausgleichspunkte, orakelRand(arg).ausgleichspunkte);
  // Sortiert, dedupliziert — und 0/L sind gueltig, anders als bei [A-17].
  deepEqual(js.ausgleichspunkte.map((p) => p.x_mm), [0, 500, 2000]);
  assert(!("ausgleich_fehler" in js.validation), "Doppelte sind kein Befund");
  deepEqual(js.prestress.ausgleich_override_mm, [0, 500, 2000]);
  // Fassung 14.12.2026: gespeicherte Punkte auf der Blechkante (alte Regel) bleiben gueltig, sind
  // aber ein Pruefhinweis (Achsmass 25 mm) — ebenso der Abstand 1500 mm.
  deepEqual(js.validation.ausgleich_abstand, orakelRand(arg).validation.ausgleich_abstand);
  deepEqual(js.validation.ausgleich_abstand.map((b) => b.grund + "@" + b.x_mm),
    ["rand_nah@0", "abstand_gross@0", "abstand_gross@500", "rand_nah@2000"]);
});

t("[A-24] unzulaessige Werte werden benannt und nie gerundet (Core == Orakel)", () => {
  const arg = { name: "agovC", length_mm: 2000, height_mm: 2600, openings: [],
    prestress: { max_span_grid: 3, ausgleich_override_mm: [400, -1, 2001, 1200] } };
  const js = buildWall(arg.name, arg.length_mm, arg.height_mm, [], null, arg.prestress);
  deepEqual(js.ausgleichspunkte, orakelRand(arg).ausgleichspunkte);
  deepEqual(js.ausgleichspunkte.map((p) => p.x_mm), [400, 1200]);
  deepEqual(js.validation.ausgleich_fehler,
    [{ grund: "ausserhalb_wand", wert: -1 }, { grund: "ausserhalb_wand", wert: 2001 }]);
  // Nichts wurde auf 0 bzw. 2000 gebogen — die abgewiesenen Werte tauchen NIRGENDS auf.
  assert(!js.ausgleichspunkte.some((p) => p.x_mm === 0 || p.x_mm === 2000), "gerundet statt gemeldet");
  // Nicht ganzzahlig ist ebenfalls ein Befund, kein Rundungsfall (nur JS-seitig: das Orakel
  // bekaeme aus JSON dafuer einen Gleitkommawert und meldet ihn gleichlautend).
  const j2 = normAusgleichspunkte([7.5, 800], 2000);
  deepEqual(j2.punkte, [800]);
  deepEqual(j2.fehler, [{ grund: "nicht_ganzzahlig", wert: 7.5 }]);
});

t("[A-24] der Override reist durch psOf() (Auto- und Nachweis-Modus)", () => {
  // Dieselbe Begruendung wie bei #92: `psOf()` ist eine WHITELIST. Fiele der Override in der
  // Iteration weg, rechnete der Core mit seiner Verteilung weiter und die in Modul 1 gesetzten
  // Punkte waeren unwirksam — samt der daraus folgenden Stuecklistenmenge nach [A-18].
  const ov = [200, 900, 1800];
  const a = autoAuslegung({ ...ENGINE_BASE, prestress: { ausgleich_override_mm: ov },
    load: { qk_area: 0.5, gammaQ: 1.5 } }).wandelement;
  deepEqual(a.prestress.ausgleich_override_mm, ov);
  deepEqual(a.ausgleichspunkte.map((p) => p.x_mm), ov);
  const b = nachweisPruefen({ ...ENGINE_BASE, prestress: { max_span_grid: 3, force_kN: 60,
    ausgleich_override_mm: ov }, load: { qk_area: 1.0, gammaQ: 1.5 } }).wandelement;
  deepEqual(b.ausgleichspunkte.map((p) => p.x_mm), ov);
  // Ohne Override bleibt die Auslegung bit-genau der Altstand.
  const c = autoAuslegung({ ...ENGINE_BASE, load: { qk_area: 0.5, gammaQ: 1.5 } }).wandelement;
  assert(!("ausgleich_override_mm" in c.prestress), "kein Schluessel ohne Override");
  assert(c.ausgleichspunkte.every((p) => p.art !== "manuell"), "Verteilung unveraendert");
});

t("[A-24] die ausdruecklich leere Liste faellt nicht auf die Verteilung zurueck (Core == Orakel)", () => {
  const arg = { name: "agovD", length_mm: 3250, height_mm: 2600, openings: [],
    prestress: { max_span_grid: 3, ausgleich_override_mm: [] } };
  const js = buildWall(arg.name, arg.length_mm, arg.height_mm, [], null, arg.prestress);
  deepEqual(js.ausgleichspunkte, orakelRand(arg).ausgleichspunkte);
  deepEqual(js.ausgleichspunkte, []);
  deepEqual(js.prestress.ausgleich_override_mm, []);
  // `null`/fehlend heisst dagegen „kein Override" — die Verteilung greift wieder.
  deepEqual(normAusgleichspunkte(null, 3250), { punkte: null, fehler: [] });
  deepEqual(normAusgleichspunkte(undefined, 3250), { punkte: null, fehler: [] });
});

// ---------------------------------------------------------------------------
// DECKENANSCHLUSSPUNKTE [A-26] und ihr Override [A-27] (Issue #95 Paket 2, Fassung #124)
// ---------------------------------------------------------------------------
// Gefahren wird derselbe `orakelRand()`-Weg wie bei den Ausgleichspunkten — das ECHTE
// Python-Orakel als Unterprozess. Die Verteilung ist ausdruecklich KEINE Statik. Fassung vom
// 2026-10-29 (Miro R01 DA 2/DA 3): an JEDEM Wandende ein Anschluss in Feld 2 oder 3 (Feld =
// 125-mm-Rasterfeld vom jeweiligen Ende, Feld 1 = aeusserstes), nie in Feld 1, dazwischen
// hoechstens 1125 mm; Kandidat ist jede Spannachse ausserhalb von Feld 1.
console.log("\nDECKENANSCHLUSSPUNKTE [A-26] (Paritaetsvertrag mit dem Python-Orakel):");

/** Feld einer Achse vom linken bzw. rechten Wandende (1 = aeusserstes Rasterfeld). */
const feldL = (k) => k + 1, feldR = (k, n) => n - k;

t("[A-26] je Wandende Feld 2–3, nie Feld 1, dazwischen hoechstens 1125 mm (Core == Orakel)", () => {
  assert(DECKENANSCHLUSS_RANDFELD === 3, "Randfeld");
  for (const n of [3, 5, 6, 8, 13, 26, 33, 40]) {
    const arg = { name: "dc" + n, length_mm: n * GRID, height_mm: 2600, openings: [],
      prestress: { max_span_grid: 3 } };
    const js = buildWall(arg.name, arg.length_mm, arg.height_mm, [], null, arg.prestress);
    const py = orakelRand(arg);
    deepEqual(js.deckenanschlusspunkte, py.deckenanschlusspunkte);
    assert(!("deckenanschluss_rand" in py.validation), "Orakel meldet Randbefund");
    const achsen = js.tension_columns.map((c) => c.k);
    const pk = js.deckenanschlusspunkte.map((p) => p.k);
    // Jeder Punkt liegt auf einer WIRKLICH vorhandenen Spannachse — nie zwischen zweien.
    for (const p of js.deckenanschlusspunkte) {
      assert(achsen.includes(p.k), `L=${n * GRID}: k=${p.k} ist keine Spannachse`);
      const col = js.tension_columns.find((c) => c.k === p.k);
      assert(p.x_mm === col.x_mm, "x_mm weicht von der Achse ab");
      assert(p.art === "auto", "art");
    }
    for (let i = 1; i < pk.length; i++) assert(pk[i] > pk[i - 1], "nicht aufsteigend");
    // DA 3: kein Punkt in Feld 1 — an keinem der beiden Enden.
    assert(pk.every((k) => feldL(k) >= 2 && feldR(k, n) >= 2), `L=${n * GRID}: Punkt in Feld 1`);
    // DA 2: an beiden Enden ein Punkt spaetestens in Feld 3.
    assert(feldL(pk[0]) <= 3, `L=${n * GRID}: links erst in Feld ${feldL(pk[0])}`);
    assert(feldR(pk[pk.length - 1], n) <= 3, `L=${n * GRID}: rechts erst in Feld ${feldR(pk[pk.length - 1], n)}`);
    // DA 1: kein Abstand ueber 1125 mm, keine Luecken- und keine Randmeldung.
    for (let i = 1; i < pk.length; i++)
      assert((pk[i] - pk[i - 1]) * GRID <= DECKENANSCHLUSS_MAX_MM,
        `L=${n * GRID}: Abstand ${(pk[i] - pk[i - 1]) * GRID} mm > 1125 mm`);
    assert(!("deckenanschluss_luecken" in js.validation), "unerwartete Lueckenmeldung");
    assert(!("deckenanschluss_rand" in js.validation), "unerwarteter Randbefund");
    // KLEINSTMOEGLICHE Punktzahl: jeder innere Punkt ist noetig.
    for (let i = 1; i < pk.length - 1; i++)
      assert((pk[i + 1] - pk[i - 1]) * GRID > DECKENANSCHLUSS_MAX_MM,
        `L=${n * GRID}: Punkt k=${pk[i]} ist ueberfluessig`);
    deepEqual(js.deckenanschlusspunkte,
      buildWall(arg.name, arg.length_mm, arg.height_mm, [], null, arg.prestress).deckenanschlusspunkte);
  }
});

t("[A-26] Achse in Feld 1 wird uebergangen, die in Feld 3 genommen (beliebige Achslagen)", () => {
  // Doppelte Spannung im ersten i3 in Feld 1 UND 3 (AP 3): der Anschluss sitzt in Feld 3.
  // Reine Funktion mit willkuerlichen Achslagen — die Achsverteilung wird nicht beruehrt.
  // Fassung 2026-12-06: dazwischen moeglichst gleichmaessig (Sollage 7,5 -> Achse 8), nicht mehr
  // die entfernteste Achse (vorher [2, 11, 13] — 11/13 waeren Nachbarachsen, 250 mm).
  deepEqual(verteileDeckenanschluss([0, 2, 5, 8, 11, 13, 15], 16), [2, 8, 13]);
  // Gleiche Punktzahl: die AEUSSERE Achse (Feld 2) schlaegt Feld 3, an beiden Enden.
  deepEqual(verteileDeckenanschluss([1, 2, 6, 9, 10], 11), [1, 9]);
  deepEqual(verteileDeckenanschluss([1, 2, 5, 8, 9], 11), [1, 9]);
  // … aber nie auf Kosten eines zusaetzlichen Punktes: 1→11 (1250 mm) braeuchte einen
  // Zwischenpunkt, 1→10 nicht. Feld 3 rechts genuegt (N = 13: k=10 ist Feld 3).
  deepEqual(verteileDeckenanschluss([1, 3, 5, 8, 10, 11], 13), [1, 10]);
  // Endachsen in Feld 1 sind nie Kandidat — auch nicht, wenn sonst nichts da ist.
  deepEqual(verteileDeckenanschluss([0, 12], 13), []);
  deepEqual(verteileDeckenanschluss([], 13), []);
  // Greedy dazwischen unveraendert: 1→10 (1125 mm), 10→15.
  deepEqual(verteileDeckenanschluss([1, 4, 10, 12, 15], 17), [1, 10, 15]);
  // Am realen Pfad mit manuellen Achsen ([V-9]): Feld 1 links und rechts besetzt.
  const arg = { name: "dcF1", length_mm: 16 * GRID, height_mm: 2600, openings: [],
    prestress: { columns_grid: [0, 2, 5, 8, 11, 13, 15] } };
  const js = buildWall(arg.name, arg.length_mm, arg.height_mm, [], null, arg.prestress);
  const py = orakelRand(arg);
  deepEqual(js.deckenanschlusspunkte, py.deckenanschlusspunkte);
  deepEqual(js.deckenanschlusspunkte.map((p) => p.k), [2, 8, 13]);
  assert(!("deckenanschluss_rand" in js.validation), "unerwarteter Randbefund");
});

t("[A-26] keine Achse in Feld 2–3: naechste zulaessige Achse, sichtbar gemeldet (Core == Orakel)", () => {
  // Links steht die erste Achse ausser Feld 1 erst in Feld 5 (k=4), rechts in Feld 4 (k=15
  // bei N=19). Genommen wird die naechste vorhandene Achse — erfunden wird keine. Dazwischen
  // seit 2026-12-06 gleichmaessig (Sollage 9,5 -> Achse 10; vorher 13, 250 mm neben 15).
  const arg = { name: "dcRand", length_mm: 19 * GRID, height_mm: 2600, openings: [],
    prestress: { columns_grid: [0, 4, 7, 10, 13, 15, 18] } };
  const js = buildWall(arg.name, arg.length_mm, arg.height_mm, [], null, arg.prestress);
  const py = orakelRand(arg);
  deepEqual(js.deckenanschlusspunkte, py.deckenanschlusspunkte);
  deepEqual(js.deckenanschlusspunkte.map((p) => p.k), [4, 10, 15]);
  deepEqual(js.validation.deckenanschluss_rand, [
    { ende: "links", grund: "fehlt_feld_2_3", k: 4, feld: 5 },
    { ende: "rechts", grund: "fehlt_feld_2_3", k: 15, feld: 4 }]);
  deepEqual(py.validation.deckenanschluss_rand, js.validation.deckenanschluss_rand);
});

t("[A-26] kurze Waende: ein Punkt kann beide Enden tragen (Core == Orakel)", () => {
  // N = 3: k=1 ist von beiden Enden Feld 2 — genau ein Punkt.
  deepEqual(verteileDeckenanschluss([1], 3), [1]);
  // N = 4 und 5: Feld 2–3 der beiden Enden ueberlappen; eine Achse im Ueberlapp genuegt.
  deepEqual(verteileDeckenanschluss([1, 2], 4), [1]);
  deepEqual(verteileDeckenanschluss([2], 5), [2]);
  // N = 5 mit Achsen nur in Feld 2 von links bzw. rechts: zwei Punkte.
  deepEqual(verteileDeckenanschluss([1, 3], 5), [1, 3]);
  // Ab drei Feldern gilt DA 3 weiter: nie Feld 1, kein Kurzwand-Hinweis.
  deepEqual(deckenanschlussKurzwand([1], 3), []);
  deepEqual(deckenanschlussKurzwand([], 3), []);
});

t("[A-26] Wand unter 3 Feldern: genau EIN Anschluss je Wand in Feld 1 + Pruefhinweis (Core == Orakel)", () => {
  // Fassung 2026-11-10 (Felix Bauroth 06./10.11.): DA 3 gilt erst ab 3 Feldern.
  assert(DECKENANSCHLUSS_DA3_AB_FELDERN === 3, "Schwelle");
  // N = 2 (250-mm-Wand, i2-Stapel mit zwei Achsen): beide Achsen sind von einem Ende aus Feld 1
  // und gleich weit aussen — Gleichstand, also der Wandanfang (k = 0). Nie zwei Punkte.
  deepEqual(verteileDeckenanschluss([0, 1], 2), [0]);
  deepEqual(verteileDeckenanschluss([1, 0, 1], 2), [0]);
  deepEqual(verteileDeckenanschluss([1], 2), [1]);
  deepEqual(verteileDeckenanschluss([], 2), []);
  // Die aeussere Achse schlaegt den Wandanfang (rein rechnerisch, N = 1 ist kein realer Fall).
  deepEqual(verteileDeckenanschluss([0], 1), [0]);
  // Randbefunde entfallen: DA 3 gilt hier nicht.
  deepEqual(deckenanschlussRand([0], 2), []);
  deepEqual(deckenanschlussRand([], 2), []);

  const arg = { name: "dckurz", length_mm: 2 * GRID, height_mm: 2600, openings: [],
    prestress: { max_span_grid: 3 } };
  const js = buildWall(arg.name, arg.length_mm, arg.height_mm, [], null, arg.prestress);
  const py = orakelRand(arg);
  deepEqual(js.tension_columns.map((c) => c.k), [0, 1]);   // Testvoraussetzung
  deepEqual(js.deckenanschlusspunkte, py.deckenanschlusspunkte);
  deepEqual(js.deckenanschlusspunkte, [{ k: 0, x_mm: 62.5, art: "auto" }]);
  assert(!("deckenanschluss_rand" in js.validation), "Randbefund trotz Kurzwand");
  assert(!("deckenanschluss_luecken" in js.validation), "Luecke trotz Kurzwand");
  deepEqual(js.validation.deckenanschluss_kurzwand, [{
    regel: "A-26", grund: "feld_1", laenge_grid: 2, punkte: [0],
    text: "Kurze Wand (2 Felder, 250 mm): ein Deckenanschluss je Wand in Feld 1 "
      + "(Rasterachse 0) – DA 3 gilt erst ab 3 Feldern; Anschluss prüfen" }]);
  deepEqual(py.validation.deckenanschluss_kurzwand, js.validation.deckenanschluss_kurzwand);
  // Die Stueckliste zaehlt genau eine Baugruppe — sie folgt der Punktliste.
  assert(js.deckenanschlusspunkte.length === 1, "genau ein Anschluss");
});

t("[A-26]/[A-27] Kurzwand im Override-Pfad: benannt, nichts verschoben (Core == Orakel)", () => {
  for (const [dc, grund, punkte] of [[[1], "feld_1", [1]], [[0, 1], "mehrere", [0, 1]]]) {
    const arg = { name: "dckov", length_mm: 2 * GRID, height_mm: 2600, openings: [],
      prestress: { max_span_grid: 3, deckenanschluss_grid: dc } };
    const js = buildWall(arg.name, arg.length_mm, arg.height_mm, [], null, arg.prestress);
    const py = orakelRand(arg);
    deepEqual(js.deckenanschlusspunkte, py.deckenanschlusspunkte);
    deepEqual(js.deckenanschlusspunkte.map((p) => p.k), punkte);
    deepEqual(py.validation.deckenanschluss_kurzwand, js.validation.deckenanschluss_kurzwand);
    deepEqual(js.validation.deckenanschluss_kurzwand.map((b) => [b.grund, b.punkte]), [[grund, punkte]]);
    assert(!("deckenanschluss_rand" in js.validation), "Randbefund trotz Kurzwand");
  }
  // Die ausdruecklich leere Liste („kein Deckenanschluss") bleibt ohne Hinweis.
  const leer = buildWall("dckl", 2 * GRID, 2600, [], null,
    { max_span_grid: 3, deckenanschluss_grid: [] });
  deepEqual(leer.deckenanschlusspunkte, []);
  assert(!("deckenanschluss_kurzwand" in leer.validation), "Hinweis trotz leerer Liste");
  // Ohne jede Achse: kein Punkt erfunden, Grund benannt (reine Funktion, beide Cores gleich).
  deepEqual(deckenanschlussKurzwand([], 2).map((b) => b.grund), ["keine_spannachse"]);
});

t("[A-26] Waende ab 3 Feldern tragen keinen Kurzwand-Schluessel (bit-gleich)", () => {
  for (const n of [3, 4, 5, 8, 26]) {
    const w = buildWall("dcab" + n, n * GRID, 2600, [], null, { max_span_grid: 3 });
    assert(!("deckenanschluss_kurzwand" in w.validation), "Kurzwand-Schluessel bei N=" + n);
    assert(w.deckenanschlusspunkte.every((p) => p.k + 1 !== 1 && n - p.k !== 1), "Feld 1 bei N=" + n);
  }
});

t("[A-26] eine Achsluecke ueber 1125 mm wird benannt, nie eine Achse erfunden", () => {
  // Die Spannachsen selbst liegen weiter als 1125 mm auseinander (10 Raster = 1250 mm): die
  // Vorgabe ist dort UNERFUELLBAR. Gesetzt wird die naechste vorhandene Achse, gemeldet wird
  // die Luecke — reine Funktionen, bit-gleich in beiden Cores gebaut.
  deepEqual(verteileDeckenanschluss([1, 11], 13), [1, 11]);
  deepEqual(deckenanschlussLuecken([1, 11]),
    [{ von_k: 1, bis_k: 11, abstand_mm: 1250 }]);
  deepEqual(deckenanschlussLuecken([0, 9, 12]), []);
  deepEqual(deckenanschlussLuecken([]), []);
  // Gemischte Wand: 1→10 erreichbar (1125 mm), 10→21 nicht (11 Raster) — die naechste Achse
  // wird trotzdem gesetzt und genau diese eine Luecke benannt.
  deepEqual(verteileDeckenanschluss([1, 5, 10, 21, 25], 27), [1, 10, 21, 25]);
  deepEqual(deckenanschlussLuecken([1, 10, 21, 25]),
    [{ von_k: 10, bis_k: 21, abstand_mm: 1375 }]);
});

t("[A-26]/[A-27] Randbefund ist eine reine Pruefung — beide Grundtypen, nichts verschoben", () => {
  deepEqual(deckenanschlussRand([1, 9, 18, 24], 26), []);
  deepEqual(deckenanschlussRand([0, 9, 25], 26), [
    { ende: "links", grund: "feld_1", k: 0, feld: 1 },
    { ende: "links", grund: "fehlt_feld_2_3", k: 9, feld: 10 },
    { ende: "rechts", grund: "feld_1", k: 25, feld: 1 },
    { ende: "rechts", grund: "fehlt_feld_2_3", k: 9, feld: 17 }]);
  // Feld 1 UND Feld 2 belegt: nur der Feld-1-Punkt ist ein Befund.
  deepEqual(deckenanschlussRand([0, 1, 24], 26), [{ ende: "links", grund: "feld_1", k: 0, feld: 1 }]);
  deepEqual(deckenanschlussRand([], 26), [
    { ende: "links", grund: "fehlt_feld_2_3", k: null, feld: null },
    { ende: "rechts", grund: "fehlt_feld_2_3", k: null, feld: null }]);
});

t("[A-26] 2026-12-06: erst Randpunkte, dann gleichmaessig — 5,25-m-Wand ohne Nachbarachsen (Core == Orakel)", () => {
  // Nachbau des Falls aus Todoist „Fehler Deckenanschluss" (Felix Bauroth, 06.12.2026, keine
  // Kundendaten): 5250 x 3000 mm, Spannplatte oben, Achsen wie im Fall. Vorher setzte die
  // Kette erst im 1125-mm-Takt und haengte dann den Randpunkt an: k 2/10/19/28/37/40 — die
  // letzten beiden nur 375 mm auseinander. Jetzt: Randpunkte 2 und 40 zuerst, dazwischen die
  // kleinste Punktzahl mit moeglichst gleichen Abstaenden (Sollagen 9,6/17,2/24,8/32,4).
  const xs = [62.5, 312.5, 562.5, 937.5, 1312.5, 1687.5, 2062.5, 2437.5, 2812.5, 3187.5, 3562.5,
    3812.5, 4062.5, 4312.5, 4687.5, 5062.5];
  const achsenK = xs.map((x) => (x - 62.5) / GRID);
  deepEqual(verteileDeckenanschluss(achsenK, 42), [2, 10, 16, 25, 32, 40]);
  const arg = { name: "dc525", length_mm: 5250, height_mm: 3000, openings: [],
    prestress: { max_span_grid: 3, top_connection: "spannplatte", columns_grid: achsenK },
    interlocks: [{ g0: 30, g1: 31, start_parity: 0 }] };
  const js = buildWall(arg.name, arg.length_mm, arg.height_mm, [], null, arg.prestress, [], arg.interlocks);
  const py = orakelRand(arg);
  deepEqual(js.tension_columns.map((c) => c.x_mm), xs);   // Testvoraussetzung: Achsen wie im Fall
  deepEqual(js.deckenanschlusspunkte, py.deckenanschlusspunkte);
  deepEqual(js.deckenanschlusspunkte.map((p) => p.x_mm), [312.5, 1312.5, 2062.5, 3187.5, 4062.5, 5062.5]);
  assert(js.deckenanschlusspunkte.every((p) => p.art === "auto"), "art");
  const pk = js.deckenanschlusspunkte.map((p) => p.k);
  for (let i = 1; i < pk.length; i++) {
    const d = (pk[i] - pk[i - 1]) * GRID;
    assert(d <= 1125, `Abstand ${d} mm`);
    assert(achsenK.indexOf(pk[i]) - achsenK.indexOf(pk[i - 1]) > 1, "Nachbarachsen");
  }
  for (const k of ["deckenanschluss_abstand", "deckenanschluss_luecken", "deckenanschluss_rand"])
    assert(!(k in js.validation) && !(k in py.validation), k);
  // Manuell gesetzte Punkte bleiben unveraendert ([A-27]) — auch die alte, zu enge Verteilung;
  // der Abstand wird benannt (Modul 1), nichts verschoben.
  const man = { ...arg, prestress: { ...arg.prestress, deckenanschluss_grid: [2, 10, 19, 28, 37, 40] } };
  const jsM = buildWall(man.name, man.length_mm, man.height_mm, [], null, man.prestress, [], man.interlocks);
  const pyM = orakelRand(man);
  deepEqual(jsM.deckenanschlusspunkte.map((p) => [p.k, p.art]),
    [[2, "manuell"], [10, "manuell"], [19, "manuell"], [28, "manuell"], [37, "manuell"], [40, "manuell"]]);
  // [A-26] 09.12.: 37 und 40 sind benachbarte Achsen (4687,5/5062,5 mm) — gemeldet. 28→37
  // (1125 mm) und die uebrigen Paare haben eine Achse dazwischen — kein Befund.
  deepEqual(jsM.validation.deckenanschluss_abstand, [{ von_k: 37, bis_k: 40, abstand_mm: 375 }]);
  deepEqual(pyM.validation.deckenanschluss_abstand, jsM.validation.deckenanschluss_abstand);
  deepEqual(pyM.deckenanschlusspunkte, jsM.deckenanschlusspunkte);
});

t("[A-26] 2026-12-09: Warnung nur auf benachbarten Spannachsen, kein mm-Grenzwert (Core == Orakel)", () => {
  // Reine Funktion: erst ab drei Feldern, je Paar OHNE Spannachse dazwischen ein Eintrag mit
  // dem Abstand — egal wie weit; nichts verschoben. Vorher (06.12.) galten 750 mm.
  deepEqual(deckenanschlussAbstand([1, 6, 12], 14, [1, 3, 6, 9, 12]), []);   // 625 mm, Achse 3 dazwischen
  deepEqual(deckenanschlussAbstand([1, 3], 5, [1, 3]), [{ von_k: 1, bis_k: 3, abstand_mm: 250 }]);
  deepEqual(deckenanschlussAbstand([2, 10], 12, [2, 10]), [{ von_k: 2, bis_k: 10, abstand_mm: 1000 }]);
  deepEqual(deckenanschlussAbstand([2, 10], 12, [2, 6, 10]), []);
  deepEqual(deckenanschlussAbstand([0, 1], 2, [0, 1]), []);   // kurze Wand: eigener Hinweis
  // Die Verteilung meidet Nachbarachsen auch gegen die aeussere Randachse: links 1 oder 2,
  // rechts 11; 1→11 (1250 mm) braucht einen Zwischenpunkt, 1→2 / 4→7 … waeren Nachbarn —
  // 2→11 (1125 mm, Achsen dazwischen) nicht.
  deepEqual(verteileDeckenanschluss([1, 2, 4, 7, 9, 11], 13), [2, 11]);
  // Erstes Kriterium Nachbarschaft, nicht mm: 1→6 (625 mm) mit Achse 3 dazwischen ist frei.
  deepEqual(verteileDeckenanschluss([1, 3, 6, 9, 12], 14), [1, 6, 12]);
  // Nachbarschaft zaehlt ueber ALLE Achsen (z. B. unter einem oben offenen Durchbruch, [A-34]):
  // 2 und 8 sind Kandidaten-Nachbarn, aber Achse 5 liegt dazwischen — kein Befund.
  deepEqual(verteileDeckenanschluss([2, 8], 10, [2, 5, 8]), [2, 8]);
  // Ueber alle Standardwaende 0,375–20 m: genau die Paare auf Nachbarachsen sind benannt (nur
  // 625/750 mm, wo es nicht anders geht), nie ein Abstand ueber 1125 mm.
  const mitBefund = [];
  for (let n = 3; n <= 160; n++) {
    const w = buildWall("dcmin" + n, n * GRID, 2600, [], null, { max_span_grid: 3 });
    const ax = w.tension_columns.map((c) => c.k);
    const pk = w.deckenanschlusspunkte.map((p) => p.k);
    const nachbar = [];
    for (let i = 1; i < pk.length; i++) if (ax.indexOf(pk[i]) - ax.indexOf(pk[i - 1]) === 1) nachbar.push(pk[i - 1]);
    deepEqual((w.validation.deckenanschluss_abstand || []).map((b) => b.von_k), nachbar);
    if (nachbar.length) mitBefund.push(n * GRID);
    for (let i = 1; i < pk.length; i++)
      assert((pk[i] - pk[i - 1]) * GRID <= 1125, `N=${n}: Abstand > 1125 mm`);
  }
  deepEqual(mitBefund, [625, 750]);
  // Punktzahl und Lage der Standardwaende gegenueber 06.12. unveraendert (Stichproben).
  const dcK = (n) => buildWall("dcs" + n, n * GRID, 2600, [], null, { max_span_grid: 3 })
    .deckenanschlusspunkte.map((p) => p.k);
  deepEqual(dcK(14), [1, 6, 12]);
  deepEqual(dcK(16), [1, 8, 13]);
  deepEqual(dcK(22), [1, 8, 14, 19]);
  for (const n of [5, 6, 14, 22, 42, 80]) {
    const arg = { name: "dcm" + n, length_mm: n * GRID, height_mm: 2600, openings: [],
      prestress: { max_span_grid: 3 } };
    const js = buildWall(arg.name, arg.length_mm, arg.height_mm, [], null, arg.prestress);
    const py = orakelRand(arg);
    deepEqual(js.deckenanschlusspunkte, py.deckenanschlusspunkte);
    deepEqual(js.validation.deckenanschluss_abstand || null, py.validation.deckenanschluss_abstand || null);
  }
  // Manuelle Punkte: 625 mm mit Achse dazwischen kein Befund mehr, Nachbarachsen schon.
  const man = (grid) => {
    const arg = { name: "dcmm", length_mm: 14 * GRID, height_mm: 2600, openings: [],
      prestress: { max_span_grid: 3, deckenanschluss_grid: grid } };
    const js = buildWall(arg.name, arg.length_mm, arg.height_mm, [], null, arg.prestress);
    deepEqual(js.validation.deckenanschluss_abstand || null, orakelRand(arg).validation.deckenanschluss_abstand || null);
    return js.validation.deckenanschluss_abstand || null;
  };
  deepEqual(man([1, 6, 12]), null);
  deepEqual(man([1, 3, 12]), [{ von_k: 1, bis_k: 3, abstand_mm: 250 }]);
});

console.log("\nDECKENANSCHLUSS-OVERRIDE [A-27] (Paritaetsvertrag mit dem Python-Orakel):");

t("[A-27] ohne Override entsteht kein Feld — die Verteilung bleibt bit-genau (Core == Orakel)", () => {
  for (const n of [5, 13, 26]) {
    const arg = { name: "dcov" + n, length_mm: n * GRID, height_mm: 2600, openings: [],
      prestress: { max_span_grid: 3 } };
    const js = buildWall(arg.name, arg.length_mm, arg.height_mm, [], null, arg.prestress);
    deepEqual(js.deckenanschlusspunkte, orakelRand(arg).deckenanschlusspunkte);
    assert(!("deckenanschluss_grid" in js.prestress), "Schluessel ohne Override entstanden");
    assert(!("deckenanschluss_fehler" in js.validation), "Fehlerschluessel ohne Override");
    assert(js.deckenanschlusspunkte.every((p) => p.art === "auto"), "art");
  }
});

t("[A-27] mit Override gilt genau die Liste — nichts wird aufgefuellt (Core == Orakel)", () => {
  const arg = { name: "dcovA", length_mm: 3250, height_mm: 2600, openings: [],
    prestress: { max_span_grid: 3, deckenanschluss_grid: [3, 12] } };
  const js = buildWall(arg.name, arg.length_mm, arg.height_mm, [], null, arg.prestress);
  deepEqual(js.deckenanschlusspunkte, orakelRand(arg).deckenanschlusspunkte);
  deepEqual(js.deckenanschlusspunkte.map((p) => p.k), [3, 12]);
  assert(js.deckenanschlusspunkte.every((p) => p.art === "manuell"), "art");
  // Die Verteilung ist vollstaendig gesperrt: die Auto-Wand traegt hier vier Punkte.
  const auto = buildWall(arg.name, arg.length_mm, arg.height_mm, [], null, { max_span_grid: 3 });
  assert(auto.deckenanschlusspunkte.length === 4, "Testvoraussetzung Auto-Punktzahl");
  assert(!("deckenanschluss_fehler" in js.validation), "unerwarteter Fehlereintrag");
  // Zurueckgegeben wird die VALIDIERTE Liste am Wandelement.
  deepEqual(js.prestress.deckenanschluss_grid, [3, 12]);
});

t("[A-27] Doppelte werden zusammengefasst, Nicht-Achsen benannt (Core == Orakel)", () => {
  const arg = { name: "dcovB", length_mm: 3250, height_mm: 2600, openings: [],
    prestress: { max_span_grid: 3, deckenanschluss_grid: [12, 3, 3, 2, 99] } };
  const js = buildWall(arg.name, arg.length_mm, arg.height_mm, [], null, arg.prestress);
  deepEqual(js.deckenanschlusspunkte, orakelRand(arg).deckenanschlusspunkte);
  deepEqual(js.deckenanschlusspunkte.map((p) => p.k), [3, 12]);
  // 2 ist eine Rasterspalte OHNE Spannachse, 99 liegt ausserhalb der Wand — beide werden
  // benannt und NICHT auf die Nachbarachse geschoben.
  deepEqual(js.validation.deckenanschluss_fehler,
    [{ grund: "keine_spannachse", wert: 2 }, { grund: "ausserhalb_wand", wert: 99 }]);
  assert(!js.deckenanschlusspunkte.some((p) => p.k === 2 || p.k === 1 || p.k === 99),
    "abgewiesener Wert doch angewandt");
  deepEqual(js.prestress.deckenanschluss_grid, [3, 12]);
  // Nicht ganzzahlig ist ebenfalls ein Befund, kein Rundungsfall (nur JS-seitig).
  deepEqual(normDeckenanschluss([1.5, 3], [1, 3], 26),
    { punkte: [3], fehler: [{ grund: "nicht_ganzzahlig", wert: 1.5 }] });
});

t("[A-27] die ausdruecklich leere Liste faellt nicht auf die Verteilung zurueck (Core == Orakel)", () => {
  const arg = { name: "dcovC", length_mm: 3250, height_mm: 2600, openings: [],
    prestress: { max_span_grid: 3, deckenanschluss_grid: [] } };
  const js = buildWall(arg.name, arg.length_mm, arg.height_mm, [], null, arg.prestress);
  deepEqual(js.deckenanschlusspunkte, orakelRand(arg).deckenanschlusspunkte);
  deepEqual(js.deckenanschlusspunkte, []);
  deepEqual(js.prestress.deckenanschluss_grid, []);
  // `null`/fehlend heisst dagegen „kein Override" — die Verteilung greift wieder.
  deepEqual(normDeckenanschluss(null, [1, 3], 26), { punkte: null, fehler: [] });
  deepEqual(normDeckenanschluss(undefined, [1, 3], 26), { punkte: null, fehler: [] });
});

t("[A-27] Override in Feld 1 oder ohne Anschluss bis Feld 3 wird benannt, nicht verschoben (Core == Orakel)", () => {
  // Manuelle Achsen ([V-9]) mit Achsen in Feld 1 an beiden Enden; der Override setzt links
  // Feld 1 und laesst rechts bis Feld 3 nichts. Die Liste gilt GENAU so — nichts wird
  // verschoben oder ergaenzt —, die Befunde stehen in validation.deckenanschluss_rand.
  const arg = { name: "dcovR", length_mm: 16 * GRID, height_mm: 2600, openings: [],
    prestress: { columns_grid: [0, 2, 5, 8, 11, 13, 15], deckenanschluss_grid: [0, 8] } };
  const js = buildWall(arg.name, arg.length_mm, arg.height_mm, [], null, arg.prestress);
  const py = orakelRand(arg);
  deepEqual(js.deckenanschlusspunkte, py.deckenanschlusspunkte);
  deepEqual(js.deckenanschlusspunkte.map((p) => p.k), [0, 8]);
  assert(js.deckenanschlusspunkte.every((p) => p.art === "manuell"), "art");
  deepEqual(js.validation.deckenanschluss_rand, [
    { ende: "links", grund: "feld_1", k: 0, feld: 1 },
    { ende: "links", grund: "fehlt_feld_2_3", k: 8, feld: 9 },
    { ende: "rechts", grund: "fehlt_feld_2_3", k: 8, feld: 8 }]);
  deepEqual(py.validation.deckenanschluss_rand, js.validation.deckenanschluss_rand);
  // Die 1125-mm-Meldung bleibt dem Auto-Pfad vorbehalten.
  assert(!("deckenanschluss_luecken" in js.validation), "Luecken im Override-Pfad");
  // Regelkonformer Override: kein Befund.
  const ok = buildWall("dcovOK", 16 * GRID, 2600, [], null,
    { columns_grid: [0, 2, 5, 8, 11, 13, 15], deckenanschluss_grid: [2, 8, 13] });
  assert(!("deckenanschluss_rand" in ok.validation), "Befund trotz Feld 3 an beiden Enden");
  // Die ausdruecklich leere Liste („kein Deckenanschluss") ist kein Randbefund.
  const leer = { name: "dcovL", length_mm: 3250, height_mm: 2600, openings: [],
    prestress: { max_span_grid: 3, deckenanschluss_grid: [] } };
  const jsL = buildWall(leer.name, leer.length_mm, leer.height_mm, [], null, leer.prestress);
  assert(!("deckenanschluss_rand" in jsL.validation), "Randbefund bei leerer Liste");
  assert(!("deckenanschluss_rand" in orakelRand(leer).validation), "Orakel: Randbefund bei leerer Liste");
});

t("[A-27] der Override reist durch psOf() (Auto- und Nachweis-Modus)", () => {
  // `psOf()` ist eine WHITELIST: fiele der Override in der Iteration weg, rechnete der Core
  // mit seiner Verteilung weiter und die in Modul 1 gesetzten Punkte waeren unwirksam.
  const auto = autoAuslegung({ ...ENGINE_BASE, load: { qk_area: 0.5, gammaQ: 1.5 } }).wandelement;
  const ov = [auto.tension_columns[1].k];
  const a = autoAuslegung({ ...ENGINE_BASE, prestress: { deckenanschluss_grid: ov },
    load: { qk_area: 0.5, gammaQ: 1.5 } }).wandelement;
  deepEqual(a.prestress.deckenanschluss_grid, ov);
  deepEqual(a.deckenanschlusspunkte.map((p) => p.k), ov);
  const b = nachweisPruefen({ ...ENGINE_BASE, prestress: { max_span_grid: 3, force_kN: 60,
    deckenanschluss_grid: ov }, load: { qk_area: 1.0, gammaQ: 1.5 } }).wandelement;
  deepEqual(b.deckenanschlusspunkte.map((p) => p.k), ov);
  // Ohne Override bleibt die Auslegung bit-genau der Altstand.
  assert(!("deckenanschluss_grid" in auto.prestress), "kein Schluessel ohne Override");
  assert(auto.deckenanschlusspunkte.every((p) => p.art !== "manuell"), "Verteilung unveraendert");
});

t("[A-26]/[A-27] Modul 3 bleibt unberuehrt: keine Vorspann- oder Mengenwirkung", () => {
  // Die Punkte sind eine Planungs- und Montageangabe, kein Nachweis. Weder Spannachsen noch
  // Stueckliste noch Validierung duerfen sich durch einen Override bewegen ([A-26]).
  const basis = buildWall("dcw", 3250, 2600, [], null, { max_span_grid: 3 });
  const mit = buildWall("dcw", 3250, 2600, [], null,
    { max_span_grid: 3, deckenanschluss_grid: basis.deckenanschlusspunkte.map((p) => p.k) });
  deepEqual(mit.bom, basis.bom);
  deepEqual(mit.tension_columns, basis.tension_columns);
  deepEqual(mit.ausgleichspunkte, basis.ausgleichspunkte);
  deepEqual(mit.validation, basis.validation);
});


// ---------------------------------------------------------------------------
// KANONISCHES LAGENKANTENMODELL (#136)
//
// Jede Steinlage traegt Unterkante, Oberkante und Hoehe in mm als benannte Felder. Die
// Lagenoberkante wird im Core nirgends mehr aus `Lagenindex x course_mm` gerechnet, sondern aus
// diesen Feldern GELESEN. `course_mm` bleibt dabei unveraendert die regulaere Lagenhoehe
// (200 mm) — es wird weder umgedeutet noch entfernt —, und es gibt WEITERHIN keine
// Ausgleichslage und keine freie Wandhoehe.
// ---------------------------------------------------------------------------
console.log("\nLAGENKANTENMODELL [#136]:");

t("#136 jede Lage einer 2600-mm-Wand traegt Unterkante, Oberkante und Hoehe", () => {
  const w = buildWall("kanten2600", 2000, 2600, []);
  assert(w.lagen === 13 && w.courses.length === 13, "13 Lagen: " + w.courses.length);
  assert(w.course_mm === COURSE && COURSE === 200, "course_mm bleibt 200: " + w.course_mm);
  w.courses.forEach((c, n) => {
    assert(c.lage === n, "Lagenindex " + c.lage);
    assert(c.unterkante_mm === n * 200, `Unterkante Lage ${n}: ${c.unterkante_mm}`);
    assert(c.oberkante_mm === (n + 1) * 200, `Oberkante Lage ${n}: ${c.oberkante_mm}`);
    assert(c.hoehe_mm === 200, `Hoehe Lage ${n}: ${c.hoehe_mm}`);
  });
  // Lueckenlos und ueberlappungsfrei bis zur Wandoberkante.
  assert(w.courses[0].unterkante_mm === 0, "unterste Lage beginnt bei 0");
  assert(w.courses[12].oberkante_mm === w.height_mm, "oberste Lage endet an der Wandoberkante");
  for (let i = 1; i < w.courses.length; i++)
    assert(w.courses[i].unterkante_mm === w.courses[i - 1].oberkante_mm, "Luecke vor Lage " + i);
});

t("#136 JS-Core und Python-Orakel liefern identische Kantenwerte (2600 mm)", () => {
  const js = buildWall("kanten2600", 2000, 2600, []);
  const py = orakelVoll({ name: "kanten2600", length_mm: 2000, height_mm: 2600 });
  deepEqual(js.courses.map(c => [c.lage, c.unterkante_mm, c.oberkante_mm, c.hoehe_mm]),
    py.courses.map(c => [c.lage, c.unterkante_mm, c.oberkante_mm, c.hoehe_mm]));
  // … und ebenso fuer eine Wand mit Oeffnung und Staffelung (dort haengen Segmentkanten daran).
  const jsS = buildWall("kantenStaffel", 3000, 2600, [new Opening(5, 11, 0, 10, "tuer")], null,
    null, [{ x0_mm: 1500, x1_mm: 3000, height_mm: 1800 }]);
  const pyS = orakelVoll({ name: "kantenStaffel", length_mm: 3000, height_mm: 2600,
    openings: [{ g0: 5, g1: 11, l0: 0, l1: 10, art: "tuer" }],
    steps: [{ x0_mm: 1500, x1_mm: 3000, height_mm: 1800 }] });
  deepEqual(jsS.courses.map(c => [c.lage, c.unterkante_mm, c.oberkante_mm, c.hoehe_mm]),
    pyS.courses.map(c => [c.lage, c.unterkante_mm, c.oberkante_mm, c.hoehe_mm]));
  deepEqual(jsS.tension_columns.map(c => c.segments.map(s => [s.z0_mm, s.z1_mm])),
    pyS.tension_columns.map(c => c.segments.map(s => [s.z0_mm, s.z1_mm])));
});

t("#136 die Segment- und Kopfkanten stammen aus den Lagenkanten", () => {
  // Jede Segmentkante ist die Unter- bzw. Oberkante einer echten Lage — und zwar genau der
  // Lage, die `lage0`/`lage1` nennen. Damit ist ausgeschlossen, dass irgendwo noch
  // `Lagenindex x 200` gerechnet und nur zufaellig dasselbe getroffen wird.
  const w = buildWall("kantenSeg", 3000, 2600, [new Opening(5, 11, 0, 10, "tuer")], null, null,
    [{ x0_mm: 1500, x1_mm: 3000, height_mm: 1800 }]);
  const unter = w.courses.map(c => c.unterkante_mm), ober = w.courses.map(c => c.oberkante_mm);
  for (const col of w.tension_columns) for (const sg of col.segments) {
    assert(sg.z0_mm === unter[sg.lage0], `z0 ${sg.z0_mm} != Unterkante Lage ${sg.lage0}`);
    assert(sg.z1_mm === ober[sg.lage1 - 1], `z1 ${sg.z1_mm} != Oberkante Lage ${sg.lage1 - 1}`);
    assert(sg.z1_mm - sg.z0_mm
      === w.courses.slice(sg.lage0, sg.lage1).reduce((a, c) => a + c.hoehe_mm, 0),
      "Segmenthoehe ist die Summe der Lagenhoehen");
  }
  // Der Dichtstreifen einer Stossfuge ist so hoch wie SEINE Lage.
  assert(w.bom.dichtstreifen_mm
    === w.courses.reduce((a, c) => a + c.joints_grid.length * c.hoehe_mm, 0),
    "Dichtstreifen aus den Lagenhoehen: " + w.bom.dichtstreifen_mm);
});

t("#136 lagenKanten/wandLagenKanten sind die eine Quelle der Kanten", () => {
  deepEqual(lagenKanten(3), [
    { lage: 0, unterkante_mm: 0, oberkante_mm: 200, hoehe_mm: 200 },
    { lage: 1, unterkante_mm: 200, oberkante_mm: 400, hoehe_mm: 200 },
    { lage: 2, unterkante_mm: 400, oberkante_mm: 600, hoehe_mm: 200 }]);
  deepEqual(lagenKanten(0), []);
  const w = buildWall("kantenQuelle", 1000, 2000, []);
  deepEqual(wandLagenKanten(w), lagenKanten(10));
  // Altstand OHNE die Felder bleibt lesbar: der Rueckfall baut dieselbe Liste aus course_mm.
  const alt = { course_mm: 200, lagen: 10, height_mm: 2000,
    courses: w.courses.map(c => ({ lage: c.lage, stones: c.stones, joints_grid: c.joints_grid })) };
  deepEqual(wandLagenKanten(alt), lagenKanten(10));
  deepEqual(wandLagenKanten({ course_mm: 200, height_mm: 600 }), lagenKanten(3));
});

t("#136 lagenOberkantenInnen liest die Kantenliste (gleiches Ergebnis wie ueber die Lagenhoehe)", () => {
  const K = lagenKanten(13);
  deepEqual(lagenOberkantenInnen(0, 1000, K), lagenOberkantenInnen(0, 1000));
  deepEqual(lagenOberkantenInnen(800, 2600, K), lagenOberkantenInnen(800, 2600));
  deepEqual(lagenOberkantenInnen(0, 200, K), []);
  assert(autoZwischenpunkt(0, 2600, K) === autoZwischenpunkt(0, 2600));
  deepEqual(zwischenpunkteSegment(0, 2600, null, K), zwischenpunkteSegment(0, 2600, null));
  // Der Leser des fertigen Wandelements zieht die Kanten aus den Lagen, nicht aus course_mm.
  const w = buildWall("kantenZp", 2000, 2600, []);
  const ohneFelder = { ...w, courses: w.courses.map(c =>
    ({ lage: c.lage, stones: c.stones, joints_grid: c.joints_grid })) };
  deepEqual(wirksameZwischenpunkte(w), wirksameZwischenpunkte(ohneFelder));
});

t("#136 kein Core-Leser leitet die Lagenoberkante aus Lagenindex x course_mm ab", () => {
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)),
    "../../docs/shared/sembla-core.js"), "utf8");
  // Die frueheren Ableitungsstellen — sie duerfen im Core nicht wieder auftauchen.
  for (const muster of [
    /topLage\[k\]\s*\*\s*COURSE/,          // lokale Oberkante einer Rasterspalte
    /\br\s*\*\s*COURSE\b/,                 // Segmentfuss
    /\(r2\s*\+\s*1\)\s*\*\s*COURSE/,       // Segmentkopf
    /stossfugen\s*\*\s*COURSE/,            // Dichtstreifenhoehe
  ]) assert(!muster.test(src), "Ableitung wieder eingebaut: " + muster);
  // Seit #136 kommt die Kantenliste aus der Hoehenzerlegung — weiterhin GENAU EINE Quelle.
  assert(/const KANTEN = Z\.kanten;/.test(src), "KANTEN fehlt");
  assert(/const Z = validateInputs\(/.test(src), "Hoehenzerlegung fehlt");
  // Gegenprobe: `course_mm` ist als regulaere Lagenhoehe unveraendert vorhanden ([#136] MUSS).
  assert(/course_mm: COURSE/.test(src), "course_mm wurde entfernt");
});

t("#136 ohne aktivierte Ausgleichslage bleibt die Wandhoehe ein Vielfaches der Lagenhoehe", () => {
  // MUSS NOT: nicht durch 200 teilbare Hoehen werden weiter mit derselben Meldung abgewiesen.
  let msg = null;
  try { buildWall("krumm", 1000, 2500, []); }
  catch (e) { assert(e instanceof InvalidDimensionError, "falsche Fehlerklasse"); msg = e.message; }
  assert(msg === `Wandhoehe 2500 ist kein Vielfaches von ${COURSE} mm`, "Meldung: " + msg);
  let msg2 = null;
  try { buildWall("winzig", 1000, 100, []); } catch (e) { msg2 = e.message; }
  assert(msg2 === `Wandhoehe 100 ist kein Vielfaches von ${COURSE} mm`, "Meldung: " + msg2);
  // Und es entsteht keine Lage mit abweichender Hoehe.
  for (const h of [200, 1800, 2600, 4000]) {
    const w = buildWall("h" + h, 1000, h, []);
    assert(w.courses.every(c => c.hoehe_mm === COURSE), "abweichende Lagenhoehe bei " + h);
    assert(w.courses.length === h / COURSE, "Lagenzahl bei " + h);
  }
});

// Vergleichstest vor/nach dem Umbau: die strukturelle Signatur mehrerer Referenzwaende —
// Verband (Steine, Stossfugen), Spannachsen (Segmente, Zuschnittstuecke) und Mengen (BOM,
// Bleche, Punkte, Validierung) — ist an den Stand VOR #136 genagelt. Die Hashes sind aus genau
// diesem Stand genommen; jede strukturelle Abweichung faellt hier auf, auch eine, die die
// goldenen Fixtures nicht abdecken (Staffelung, Zuschnitt aus mehreren Standardlaengen).
// Fortgeschrieben am 29.10.2026 fuer [V-3]/[V-11]/[V-12] (Miro R01): Spannachsen und alles, was
// aus ihnen folgt, haben sich GEWOLLT geaendert; dass der Verband unberuehrt blieb, haelt
// test_sembla_core.py (VERBAND_VOR_V12) mit den unveraenderten Hashes von davor fest.
// Fortgeschrieben am 06.12.2026 fuer [A-26] (erst Randpunkte, dann gleichmaessig, >= 750 mm):
// gewollt geaendert sind nur `deckenanschlusspunkte` und `validation.deckenanschluss_abstand`.
// Fortgeschrieben am 08.12.2026 fuer [A-10] (nur noch 1250/625/375/250 mm): gewollt geaendert sind
// nur die Bodenblechteilung, die Blechmenge und die daraus folgenden Ausgleichspunkte.
// [A-23] 08.12.2026 (Felix): Auffuellungen am Achsversatz auf ganzen Millimetern (207,5 -> 208).
// [A-22] 08.12.2026 (Felix): Plattenabstand mindestens 250 mm (375er Blech nur Stossplatten).
// [A-26] 09.12.2026 (Felix): Warnung nur noch auf benachbarten Spannachsen statt unter 750 mm —
// gewollt geaendert nur `validation.deckenanschluss_abstand` (entfaellt an ref1–3/zuschnitt).
// Neu eingefroren 11.12.2026: [V-7] entfallen, [V-15] keine Nachbarachsen (ref2/ref3/staffel/zuschnitt).
// Fortgeschrieben 14.12.2026 (Felix, Ausgleichsplatten 30 x 100): gewollt geaendert sind NUR die
// `ausgleichspunkte` (Randplatten 25 mm innen, Abstand <= 350 mm, 25 mm zur Spannachse) — gegen
// 8a92ff6 Feld fuer Feld verglichen; Verband, Achsen, BOM und Validierung unveraendert.
// Fortgeschrieben 18.12.2026 (Felix, Positionen auf volle 5 mm): gewollt geaendert sind NUR die
// `ausgleichspunkte` (z. B. 537 → 535, 1037 → 1035, 338 → 340) — gegen 144434d Feld fuer Feld verglichen.
const STRUKTUR_VOR_136 = {
  ref1_glatte_wand: "a78be8a439e7f9d1926e85f17fde7518d0cc48cd63860ea188e26cf57220c6d2",
  ref2_wand_tuer: "a400792d778292e00a82412675b1d4c665343ce40fa27ce23f0b2c800bb11a1b",
  ref3_wand_fenster: "5cef1b3c0ae8c460b3afbea87f68659990a7273071d4afe877a694f25a4d5c12",
  staffel: "c7b4c3f16bbdb19ff4911291fc87ac1d9e0e5551dd8ef193f87390a233e3b3bb",
  zuschnitt: "6f605cf01fb2cc3a80469dfbadcb5ca0f47caa53307595d3b163d7328641e915",
};
const VERGLEICHSWAENDE = {
  ref1_glatte_wand: () => buildReference("ref1_glatte_wand"),
  ref2_wand_tuer: () => buildReference("ref2_wand_tuer"),
  ref3_wand_fenster: () => buildReference("ref3_wand_fenster"),
  staffel: () => buildWall("staffel", 3000, 2600, [], null, { top_connection: "blech" },
    [{ x0_mm: 1500, x1_mm: 3000, height_mm: 1800 }]),
  zuschnitt: () => buildWall("zuschnitt", 2000, 2600, [new Opening(5, 11, 0, 10, "tuer")], null,
    { top_connection: "spannplatte", rod_lengths_mm: [1000, 625, 375], rod_rest_mm: 375,
      rod_overhang_mm: 10 }),
};
/** Strukturelle Signatur einer Wand — bewusst OHNE die neuen Lagenkantenfelder. */
function strukturDigest(w) {
  return {
    courses: w.courses.map(c => ({ lage: c.lage, joints: c.joints_grid,
      stones: c.stones.map(s => [s.type, s.x0, s.x1]) })),
    achsen: w.tension_columns.map(c => ({ k: c.k, x_mm: c.x_mm, durchgehend: c.durchgehend,
      segments: c.segments.map(s => ({ z0: s.z0_mm, z1: s.z1_mm, lage0: s.lage0, lage1: s.lage1,
        bedarf: s.bedarf_mm, ueberstand: s.ueberstand_mm, verschnitt: s.verschnitt_mm,
        stuecke: s.stuecke.map(x => [x.len_mm, x.art, x.quelle_mm]),
        konflikt: s.zuschnitt_konflikt })) })),
    bom: w.bom,
    base_plate: w.base_plate, top_plate: w.top_plate,
    ausgleichspunkte: w.ausgleichspunkte, deckenanschlusspunkte: w.deckenanschlusspunkte,
    validation: w.validation,
  };
}
for (const key of Object.keys(VERGLEICHSWAENDE)) {
  t(`#136 ${key}: Verband, Spannachsen und Mengen strukturidentisch zum Stand vor dem Umbau`, () => {
    const h = createHash("sha256").update(JSON.stringify(strukturDigest(VERGLEICHSWAENDE[key]())))
      .digest("hex");
    assert(h === STRUKTUR_VOR_136[key], `Strukturaenderung an ${key}: ${h}`);
  });
}

// ---------------------------------------------------------------------------
// AUSGLEICHSLAGE — freie Wandhoehe mit genau EINER oberen Ausgleichslage (#136)
// ---------------------------------------------------------------------------
// Die Zielhoehe H wird in n = floor(H/200) regulaere Lagen und die Resthoehe zerlegt. Bei
// Resthoehe > 0 und aktivierter Ausgleichslage entsteht GENAU EINE oberste Lage mit der
// Resthoehe; ohne das Flag bleibt dieselbe Hoehe ein benannter Konflikt. H wird NIE gerundet.
console.log("\nAUSGLEICHSLAGE [#136]:");

const PY_ORAKEL_AUSGLEICH = `
import json, sys
sys.path.insert(0, ${JSON.stringify(PYDIR)})
from sembla_core import build_wall, Opening
a = json.loads(sys.argv[1])
ops = [Opening(o["g0"], o["g1"], o["l0"], o["l1"], o.get("art", "tuer")) for o in a.get("openings", [])]
print(json.dumps(build_wall(a["name"], a["length_mm"], a["height_mm"], ops, None,
                            a.get("prestress"), a.get("steps", []), None,
                            a.get("ausgleichslage_aktiv", False))))
`;
/** Wie `orakelVoll`, aber mit dem Aktivierungs-Flag der Ausgleichslage. */
function orakelAusgleich(arg) {
  return JSON.parse(execFileSync("python3", ["-c", PY_ORAKEL_AUSGLEICH, JSON.stringify(arg)],
    { encoding: "utf8" }));
}
/** Die Lagen mit abweichender Hoehe — es darf hoechstens EINE geben, und nur ganz oben. */
const ausgleichslagen = (w) => w.courses.filter(c => c.ausgleich === true);

t("#136 Resthoehe 0: 2600 mm sind 13 regulaere Lagen, keine Ausgleichslage", () => {
  const w = buildWall("h2600", 1000, 2600, [], null, null, [], null, true);
  assert(w.lagen === 13, "Lagen: " + w.lagen);
  assert(w.courses.length === 13, "courses: " + w.courses.length);
  assert(w.courses.every(c => c.hoehe_mm === COURSE), "abweichende Lagenhoehe");
  assert(ausgleichslagen(w).length === 0, "Ausgleichslage trotz Resthoehe 0");
  assert(w.courses[12].oberkante_mm === 2600, "Oberkante: " + w.courses[12].oberkante_mm);
  // Und das Flag allein aendert an einer glatten Wand GAR NICHTS.
  const ohne = buildWall("h2600", 1000, 2600, [], null, null, [], null);
  deepEqual(strukturDigest(w), strukturDigest(ohne));
});

t("#136 Resthoehe > 0 aktiviert: 2570 mm = 12 x 200 + eine 170-mm-Lage (2400 -> 2570)", () => {
  const w = buildWall("h2570", 1000, 2570, [], null, null, [], null, true);
  assert(w.height_mm === 2570, "Zielhoehe gerundet: " + w.height_mm);
  assert(w.lagen === 13, "Lagen: " + w.lagen);
  const reg = w.courses.slice(0, 12);
  assert(reg.length === 12 && reg.every(c => c.hoehe_mm === COURSE), "12 regulaere Lagen");
  const ag = ausgleichslagen(w);
  assert(ag.length === 1, "genau EINE Ausgleichslage, gezaehlt: " + ag.length);
  assert(ag[0].lage === 12, "Ausgleichslage nicht oben: " + ag[0].lage);
  assert(ag[0].unterkante_mm === 2400 && ag[0].oberkante_mm === 2570 && ag[0].hoehe_mm === 170,
    "Kanten: " + JSON.stringify(ag[0]));
  assert(w.ausgleichslage_aktiv === true, "Flag reist nicht am Wandelement mit");
  // MUSS NOT: keine 200-mm-Lage entfernt, keine zwei niedrigeren Lagen kombiniert.
  assert(w.courses.filter(c => c.hoehe_mm === COURSE).length === 12, "regulaere Lagen veraendert");
});

t("#136 deaktiviert wird 2570 mm benannt abgewiesen — nie gerundet, nie eine stille Lage", () => {
  for (const flag of [undefined, false, null, "true", 1]) {
    let e = null;
    try { buildWall("krumm", 1000, 2570, [], null, null, [], null, flag); } catch (x) { e = x; }
    assert(e instanceof InvalidDimensionError, "keine Abweisung bei Flag " + String(flag));
    assert(e.message === `Wandhoehe 2570 ist kein Vielfaches von ${COURSE} mm`, "Meldung: " + e.message);
    assert(e.grund === AUSGLEICH_KONFLIKT, "Konflikt nicht benannt: " + e.grund);
  }
});

t("#136 Projekte ohne das neue Feld verhalten sich unveraendert", () => {
  // Weder das Wandelement noch eine Lage bekommt ein Feld, das es vorher nicht gab.
  const w = buildWall("alt", 2000, 2600, [new Opening(5, 11, 0, 10, "tuer")]);
  assert(!("ausgleichslage_aktiv" in w), "Feld am Altstand entstanden");
  assert(w.courses.every(c => !("ausgleich" in c)), "Lagenfeld am Altstand entstanden");
});

t("#136 sehr kleine Resthoehe (3 mm) wird nicht blockiert", () => {
  const w = buildWall("h2403", 1000, 2403, [], null, null, [], null, true);
  const ag = ausgleichslagen(w);
  assert(w.lagen === 13, "Lagen: " + w.lagen);
  assert(ag.length === 1 && ag[0].hoehe_mm === 3, "3-mm-Lage fehlt: " + JSON.stringify(ag));
  assert(ag[0].unterkante_mm === 2400 && ag[0].oberkante_mm === 2403, "Kanten: " + JSON.stringify(ag[0]));
});

t("#136 die Ausgleichslage entsteht im BESTEHENDEN Tiling-Pfad (Verband, i2/i3)", () => {
  const w = buildWall("h2570", 2000, 2570, [], null, null, [], null, true);
  const ag = ausgleichslagen(w)[0];
  assert(ag.stones.length > 0, "keine Steine in der Ausgleichslage");
  assert(ag.stones.every(s => s.type === "i2" || s.type === "i3"), "fremder Steintyp");
  assert(ag.stones[0].x0 === 0 && ag.stones[ag.stones.length - 1].x1 === 2000, "Lage nicht voll belegt");
  // Der Verband gilt auch fuer sie: keine durchgehende Stossfuge zur Lage darunter.
  const unten = new Set(w.courses[11].joints_grid);
  assert(!ag.joints_grid.some(j => unten.has(j)), "Stossfuge durchgehend");
  // Und der Dichtstreifen misst ihre REALE Hoehe.
  const erwartet = w.courses.reduce((a, c) => a + c.joints_grid.length * c.hoehe_mm, 0);
  assert(w.bom.dichtstreifen_mm === erwartet, "Dichtstreifen: " + w.bom.dichtstreifen_mm);
});

t("#136 Vorspannung rechnet mit der REALEN Wandhoehe und den realen Lagenkanten", () => {
  const PS = { top_connection: "spannplatte", rod_lengths_mm: [1000, 625, 375],
    rod_rest_mm: 375, rod_overhang_mm: 10 };
  const w = buildWall("h2570", 1000, 2570, [], null, PS, [], null, true);
  for (const col of w.tension_columns) {
    const sg = col.segments[0];
    assert(sg.z0_mm === 0 && sg.z1_mm === 2570, "Segmentkanten: " + sg.z0_mm + ".." + sg.z1_mm);
    assert(sg.bedarf_mm === 2580, "Bedarf (h + Ueberstand): " + sg.bedarf_mm);
  }
  // [A-15] Der Zwischenspannpunkt liegt weiter auf einer REGULAEREN Lagenoberkante.
  const zp = wirksameZwischenpunkte(w);
  assert(zp.length > 0, "kein Zwischenspannpunkt");
  assert(zp.every(p => p.z_mm % COURSE === 0 && p.z_mm < 2570), "Punkt nicht auf Lagenkante: "
    + JSON.stringify(zp.map(p => p.z_mm)));
});

t("#136 Staffelung: genau EINE Ausgleichslage an der globalen Oberkante", () => {
  const steps = [{ x0_mm: 0, x1_mm: 1000, height_mm: 1800 }];
  const w = buildWall("staffel2570", 2000, 2570, [], null, null, steps, null, true);
  assert(ausgleichslagen(w).length === 1, "nicht genau eine Ausgleichslage");
  // Die gestaffelte Haelfte endet auf einer REGULAEREN Lagenkante (200-mm-Raster).
  assert(w.steps[0].height_mm === 1800, "Stufenhoehe verschoben: " + w.steps[0].height_mm);
  const tief = w.tension_columns.filter(c => c.x_mm < 1000);
  assert(tief.length > 0 && tief.every(c => c.segments[c.segments.length - 1].z1_mm === 1800),
    "Stufe nicht im 200-mm-Raster: " + JSON.stringify(tief.map(c => c.segments.map(s => s.z1_mm))));
  const hoch = w.tension_columns.filter(c => c.x_mm > 1000);
  assert(hoch.every(c => c.segments[c.segments.length - 1].z1_mm === 2570), "Oberkante nicht erreicht");
  // Die Ausgleichslage liegt nur ueber dem hohen Abschnitt — sie ist EINE Lage, kein zweiter Rest.
  assert(ausgleichslagen(w)[0].stones.every(s => s.x0 >= 1000), "Steine unter der Stufe");
});

t("#136 Oeffnung: genau EINE Ausgleichslage an der globalen Oberkante", () => {
  const w = buildWall("oeffnung2570", 2000, 2570, [new Opening(5, 11, 0, 10, "tuer")],
    null, null, [], null, true);
  assert(ausgleichslagen(w).length === 1, "nicht genau eine Ausgleichslage");
  assert(ausgleichslagen(w)[0].lage === w.courses.length - 1, "nicht die oberste Lage");
  assert(w.lagen === 13, "Lagen: " + w.lagen);
});

t("#136 Paritaet JS <-> Python: 2600, 2570 und ein Staffelfall", () => {
  const faelle = [
    { name: "p2600", length_mm: 2000, height_mm: 2600, ausgleichslage_aktiv: true },
    { name: "p2570", length_mm: 2000, height_mm: 2570, ausgleichslage_aktiv: true },
    { name: "p2403", length_mm: 1000, height_mm: 2403, ausgleichslage_aktiv: true },
    { name: "pstaffel", length_mm: 2000, height_mm: 2570, ausgleichslage_aktiv: true,
      steps: [{ x0_mm: 0, x1_mm: 1000, height_mm: 1800 }] },
    { name: "poeffnung", length_mm: 2000, height_mm: 2570, ausgleichslage_aktiv: true,
      openings: [{ g0: 5, g1: 11, l0: 0, l1: 10, art: "tuer" }] },
  ];
  for (const f of faelle) {
    const ops = (f.openings || []).map(o => new Opening(o.g0, o.g1, o.l0, o.l1, o.art));
    const js = buildWall(f.name, f.length_mm, f.height_mm, ops, null, null, f.steps || [], null,
      f.ausgleichslage_aktiv);
    deepEqual(js, orakelAusgleich(f));
  }
});

t("#136 das Python-Orakel weist die deaktivierte krumme Hoehe genauso ab", () => {
  const PY = `
import json, sys
sys.path.insert(0, ${JSON.stringify(PYDIR)})
from sembla_core import build_wall, InvalidDimensionError
try:
    build_wall("krumm", 1000, 2570)
    print(json.dumps({"ok": True}))
except InvalidDimensionError as e:
    print(json.dumps({"ok": False, "msg": str(e), "grund": getattr(e, "grund", None)}))
`;
  const r = JSON.parse(execFileSync("python3", ["-c", PY], { encoding: "utf8" }));
  assert(r.ok === false, "Python hat die krumme Hoehe angenommen");
  assert(r.msg === `Wandhoehe 2570 ist kein Vielfaches von ${COURSE} mm`, "Meldung: " + r.msg);
  assert(r.grund === AUSGLEICH_KONFLIKT, "Grund: " + r.grund);
});

t("#136 hoehenZerlegung ist die EINE Zerlegung (JS == Python)", () => {
  const PY = `
import json, sys
sys.path.insert(0, ${JSON.stringify(PYDIR)})
from sembla_core import hoehen_zerlegung
a = json.loads(sys.argv[1])
print(json.dumps([hoehen_zerlegung(h, True) for h in a]))
`;
  const hs = [200, 2600, 2570, 2403, 4000, 201];
  const py = JSON.parse(execFileSync("python3", ["-c", PY, JSON.stringify(hs)], { encoding: "utf8" }));
  deepEqual(hs.map(h => hoehenZerlegung(h, true)), py);
});

// ---------------------------------------------------------------------------
// BODENBLECH-AUSSPARUNGEN — manuell gewaehlte 125-mm-Rasterfelder ([A-28]…[A-30], #138)
// ---------------------------------------------------------------------------
// Ein Aussparungseintrag ist GENAU EIN vollstaendiges Rasterfeld ohne Bodenblech. Der Core
// normalisiert die Eintraege zu disjunkten Intervallen, slict jeden verbleibenden Bereich
// UNABHAENGIG mit [A-10]…[A-12] und benennt, was damit nicht baubar ist. Das Python-Orakel wird
// als ECHTER Unterprozess gefahren (`orakel`), nicht ueber ein eingefrorenes Fixture.
console.log("\nBODENBLECH-AUSSPARUNGEN [A-28]/[A-29]/[A-30] (#138):");

/** Wand mit Aussparungen — `g` sind die Rasterindizes der ausgesparten Felder. */
const wandMitAussparung = (g, laenge = 2000, ps = {}) =>
  buildWall("as", laenge, 2600, [], null, { ...ps, base_plate_aussparungen_grid: g });
const teilKurz = (w) => w.base_plate.teile
  .map(tl => tl.x0_mm + ":" + tl.raster_mm + (tl.art === "sonder" ? "S" : "")).join(" ");

t("[A-28] Aussparungen am Anfang, in der Mitte und am Ende: disjunkte Luecken, kein Teil darin", () => {
  // 7 und 8 sind BENACHBART und werden zu genau EINEM Intervall zusammengefasst.
  const w = wandMitAussparung([15, 7, 0, 8, 7]);        // ungeordnet + doppelt: egal
  assert(JSON.stringify(w.prestress.base_plate_aussparungen_grid) === "[0,7,8,15]",
    JSON.stringify(w.prestress.base_plate_aussparungen_grid));
  const lu = w.base_plate.aussparungen;
  assert(lu.map(l => l.g0 + "-" + l.g1).join(" ") === "0-1 7-9 15-16", JSON.stringify(lu));
  // Disjunkt und aufsteigend.
  for (let i = 0; i + 1 < lu.length; i++) assert(lu[i].x1_mm < lu[i + 1].x0_mm, "nicht disjunkt");
  // Kein Teil ueberdeckt eine Luecke — auch nicht teilweise.
  for (const tl of w.base_plate.teile) for (const l of lu)
    assert(tl.x0_mm >= l.x1_mm || tl.x0_mm + tl.raster_mm <= l.x0_mm,
      "Teil ueberbrueckt Luecke: " + teilKurz(w));
  // Jeder verbleibende Bereich ist FUER SICH gesliced (zwei Bereiche à 750 mm, stossfrei).
  assert(teilKurz(w) === "125:250 375:250 625:250 1125:375 1500:375", teilKurz(w));
  assert(w.validation.blech_konflikte.length === 0, JSON.stringify(w.validation.blech_konflikte));
});

t("[A-29] Summe der Rastermasse + ausgesparte Laenge == Wandlaenge; nur Teile gehen in die Menge", () => {
  for (const g of [[0], [8], [0, 7, 8, 15], [15], [3, 4, 5]]) {
    const w = wandMitAussparung(g);
    const teileMm = w.base_plate.teile.reduce((a, tl) => a + tl.raster_mm, 0);
    const luMm = w.base_plate.aussparungen.reduce((a, l) => a + l.laenge_mm, 0);
    assert(teileMm + luMm === w.length_mm, "Summe " + g + ": " + teileMm + "+" + luMm);
    assert(luMm === g.length * GRID, "ausgesparte Laenge " + g + ": " + luMm);
    // Mengenbasis: Bodenblechlaenge und BOM fuehren AUSSCHLIESSLICH die Teile.
    assert(w.base_plate.laenge_mm === teileMm, "base_plate.laenge_mm: " + w.base_plate.laenge_mm);
    assert(w.bom.stahlblech_mm === teileMm, "stahlblech_mm: " + w.bom.stahlblech_mm);
    assert(w.base_plate.module === w.base_plate.teile.length, "module");
  }
});

t("[A-29] unbaubarer Kurzbereich: benannter Konflikt, nichts wird ueberbrueckt", () => {
  const w = wandMitAussparung([1]);                     // Rest [0, 125) < 250 mm
  const k = w.validation.blech_konflikte;
  assert(JSON.stringify(k) === '[{"grund":"bereich_unbaubar","x_mm":0,"x0_mm":0,"x1_mm":125,'
    + '"laenge_mm":125}]', JSON.stringify(k));
  // Die Aussparung bleibt stehen — der Kurzbereich wird NICHT mit dem Nachbarn verbunden.
  assert(teilKurz(w) === "0:125S 250:1250 1500:250 1750:250", teilKurz(w));
  assert(w.validation.buildable, "kein Baubarkeitsausschluss");
  // [A-10] (08.12.2026) Der 125-mm-Rest bleibt Sonderzuschnitt UND ist ein Pruefhinweis.
  assert(JSON.stringify(w.validation.bodenblech_sonderzuschnitte)
    === '[{"x0_mm":0,"x1_mm":125,"raster_mm":125,"bauteil_mm":123}]',
    JSON.stringify(w.validation.bodenblech_sonderzuschnitte));
  // Dasselbe Ergebnis im Python-Orakel (Geometrie, Teile, Mengen, Konflikte).
  deepEqual(w, orakel({ name: "as", length_mm: 2000, height_mm: 2600,
    prestress: { base_plate_aussparungen_grid: [1] } }));
});

t("[A-30] unzulaessige Felder werden verworfen und benannt, nie verschoben", () => {
  const w = wandMitAussparung([2, 2.5, 99, -1, 2]);
  assert(JSON.stringify(w.prestress.base_plate_aussparungen_grid) === "[2]",
    JSON.stringify(w.prestress.base_plate_aussparungen_grid));
  assert(JSON.stringify(w.validation.aussparung_fehler)
    === '[{"grund":"nicht_ganzzahlig","wert":2.5},{"grund":"ausserhalb_wand","wert":99},'
      + '{"grund":"ausserhalb_wand","wert":-1}]', JSON.stringify(w.validation.aussparung_fehler));
  // Genau EIN Feld ist wirksam — kein verworfener Wert ist auf ein Nachbarfeld gewandert.
  assert(w.base_plate.aussparungen.length === 1 && w.base_plate.aussparungen[0].g0 === 2,
    JSON.stringify(w.base_plate.aussparungen));
});

t("[A-30] eine nachtraeglich gekuerzte Wand verwirft das aussenliegende Feld benannt", () => {
  const lang = wandMitAussparung([3, 14], 2000);
  assert(lang.base_plate.aussparungen.length === 2, "Ausgangslage");
  assert(!("aussparung_fehler" in lang.validation), "kein Fehler in der langen Wand");
  const kurz = wandMitAussparung([3, 14], 1000);        // 1000 mm = 8 Raster -> 14 liegt draussen
  assert(JSON.stringify(kurz.validation.aussparung_fehler)
    === '[{"grund":"ausserhalb_wand","wert":14}]', JSON.stringify(kurz.validation.aussparung_fehler));
  assert(JSON.stringify(kurz.prestress.base_plate_aussparungen_grid) === "[3]", "nur das innere Feld");
  assert(kurz.base_plate.teile.reduce((a, tl) => a + tl.raster_mm, 0) + GRID === 1000, "Summe");
});

t("[A-11] gilt innerhalb jedes Bereichs, an seinen Enden aber nicht", () => {
  // Ein Steinstoss der untersten Lage liegt bei Raster 10 (1250 mm). Die Aussparung endet bei
  // Raster 4 — dort steht kein zweites Blech, also ist das kein Stoss und kein Konflikt.
  const w = wandMitAussparung([3], 5000, { blech_lengths_mm: [1250, 500, 375] });
  const fugen = new Set(w.courses[0].joints_grid);
  for (const tl of w.base_plate.teile) {
    const e = tl.x0_mm + tl.raster_mm;
    const bereichsende = e === 375 || e === 5000;       // freies Blechende
    assert(bereichsende || !fugen.has(e / GRID) || w.validation.blech_konflikte
      .some(k => k.grund === "stoss_auf_steinstoss" && k.x_mm === e), "ungemeldeter Stoss bei " + e);
  }
  assert(w.base_plate.teile.every(tl => tl.bauteil_mm === tl.raster_mm - BLECH_SPIEL), "[A-12]");
});

t("[A-28] direkte Zerlegung: die Bereiche sind das Komplement der Luecken", () => {
  const r = zerlegeBodenblech(2000, BLECH_LAENGEN, [], [{ g0: 4, g1: 6 }]);
  assert(JSON.stringify(r.bereiche.map(b => [b.x0_mm, b.x1_mm]))
    === "[[0,500],[750,2000]]", JSON.stringify(r.bereiche));
  assert(r.bereiche.reduce((a, b) => a + b.laenge_mm, 0)
    + r.luecken.reduce((a, l) => a + l.laenge_mm, 0) === 2000, "ueberdeckungsfrei");
  // Ohne Aussparung bleibt alles bit-genau wie bisher.
  const ohne = zerlegeBodenblech(2000, BLECH_LAENGEN, []);
  assert(JSON.stringify(ohne.bereiche) === '[{"x0_mm":0,"x1_mm":2000,"laenge_mm":2000}]',
    JSON.stringify(ohne.bereiche));
  assert(ohne.luecken.length === 0 && ohne.konflikte.length === 0, "kein Befund");
});

t("#138 Bestandswaende ohne Aussparung bleiben struktur- und mengenidentisch", () => {
  // Goldene Referenzwaende: dieselbe Wand, gebaut ohne das Feld — Feld fuer Feld gleich.
  for (const key of Object.keys(REFERENCE_WALLS)) {
    const golden = JSON.parse(readFileSync(join(FIX, `${key}.json`), "utf8"));
    deepEqual(buildReference(key), golden);
  }
  // Und keine Wand ohne Aussparung bekommt ein Feld, das es vorher nicht gab.
  for (const ps of [null, {}, { top_connection: "blech" }, { blech_lengths_mm: [1250] }]) {
    const w = buildWall("ohne", 5000, 2600, [], null, ps);
    assert(!("base_plate_aussparungen_grid" in w.prestress), "Feld im Vorspannblock entstanden");
    assert(!("aussparungen" in w.base_plate), "Feld am Spannblech unten entstanden");
    assert(!("aussparung_fehler" in w.validation), "Feld in der Validierung entstanden");
    assert(w.base_plate.laenge_mm === 5000, "Laenge Spannblech unten: " + w.base_plate.laenge_mm);
  }
});

t("#138 Paritaet JS <-> Python fuer Geometrie, Teile, Mengen und Konflikte", () => {
  const faelle = [
    { name: "as", length_mm: 2000, height_mm: 2600, prestress: { base_plate_aussparungen_grid: [] } },
    { name: "as", length_mm: 2000, height_mm: 2600, prestress: { base_plate_aussparungen_grid: [0, 7, 8, 15] } },
    { name: "as", length_mm: 2000, height_mm: 2600, prestress: { base_plate_aussparungen_grid: [1] } },
    { name: "as", length_mm: 2000, height_mm: 2600, prestress: { base_plate_aussparungen_grid: [2, 2.5, 99, -1, 2] } },
    { name: "as", length_mm: 5000, height_mm: 2600,
      prestress: { base_plate_aussparungen_grid: [3], blech_lengths_mm: [1250, 500, 375],
        top_connection: "blech" } },
    { name: "as", length_mm: 5000, height_mm: 2600,
      prestress: { base_plate_aussparungen_grid: [10, 11, 12], top_connection: "blech" } },
  ];
  for (const f of faelle) {
    const js = buildWall(f.name, f.length_mm, f.height_mm, [], null, f.prestress);
    deepEqual(js, orakel(f));
  }
});


// ---------------------------------------------------------------------------
// AUSGLEICHSPUNKTE JE BELEGTEM BODENBLECHBEREICH [A-31] (#138, Nutzerabnahme)
//
// Vorher lief die Verteilung ueber die ganze Wandlaenge: ein von einer Aussparung UEBERHOLTER
// frueherer Blechstoss trug weiter ein Ausgleichsblech, und das neue reale Segmentende blieb
// ohne Auflager. Jetzt rechnet jeder belegte Bereich fuer sich.
// ---------------------------------------------------------------------------
console.log("\nAUSGLEICHSPUNKTE JE BEREICH [A-31] (#138):");

/** x-Werte der Ausgleichspunkte einer 5000er-Wand mit den gegebenen Aussparungsfeldern. */
const agWand = (g) => buildWall("ag", 5000, 2600, [], null,
  g == null ? null : { base_plate_aussparungen_grid: g });

t("[A-31] mittige Aussparung: Pflichtpunkte an beiden neuen Segmentenden", () => {
  const w = agWand([19, 20]);                       // 2375 mm … 2625 mm ausgespart
  const p = new Map(w.ausgleichspunkte.map((q) => [q.x_mm, q.art]));
  // Fassung 14.12.2026: die Randplatte liegt 25 mm innerhalb der Aussparungskante.
  assert(p.get(2350) === "bereichsende" && p.get(2650) === "bereichsende",
    "Segmentenden fehlen: " + JSON.stringify(w.ausgleichspunkte));
  // Kein Punkt IN der Luecke — auch keine Auffuellung.
  assert(!w.ausgleichspunkte.some((q) => q.x_mm > 2375 && q.x_mm < 2625), "Punkt in der Aussparung");
  // Und kein verwaister Punkt am ueberholten frueheren Stoss (ohne Aussparung liegt dort einer).
  assert(agWand(null).ausgleichspunkte.some((q) => q.x_mm === 2500 && q.art === "blechstoss"),
    "Testvoraussetzung: frueherer Stoss bei 2500");
  assert(!p.has(2500), "verwaister Punkt am ueberholten Stoss");
  // Jeder gemeldete Stosspunkt ist ein REALER Stoss zweier Bodenbleche.
  const enden = new Set(w.base_plate.teile.map((tl) => tl.x0_mm + tl.raster_mm));
  const starts = new Set(w.base_plate.teile.map((tl) => tl.x0_mm));
  for (const q of w.ausgleichspunkte)
    if (q.art === "blechstoss") assert(enden.has(q.x_mm) && starts.has(q.x_mm), "kein realer Stoss");
});

t("[A-31] randseitige und mehrere Aussparungen: jeder Bereich unabhaengig, nichts in der Luecke", () => {
  for (const g of [[0, 1], [38, 39], [8, 9, 25, 26], [0, 1, 19, 20, 38, 39]]) {
    const w = agWand(g);
    const luecken = w.base_plate.aussparungen || [];
    for (const q of w.ausgleichspunkte)
      assert(!luecken.some((lu) => q.x_mm > lu.x0_mm && q.x_mm < lu.x1_mm),
        "Punkt in der Aussparung bei " + q.x_mm + " (" + JSON.stringify(g) + ")");
    // Anfang und Ende JEDES belegten Bereichs sind gesetzt.
    const gesetzt = new Set(w.ausgleichspunkte.map((q) => q.x_mm));
    const bereiche = [];
    let x = 0;
    for (const lu of luecken) { if (lu.x0_mm > x) bereiche.push([x, lu.x0_mm]); x = lu.x1_mm; }
    if (x < 5000) bereiche.push([x, 5000]);
    for (const [a, b] of bereiche)
      assert(gesetzt.has(a + AUSGLEICH_ACHSMASS) && gesetzt.has(b - AUSGLEICH_ACHSMASS),
        "Bereichsende fehlt: " + a + "/" + b);
    // Deterministisch: dieselbe Eingabe, dieselbe Liste.
    deepEqual(w.ausgleichspunkte, agWand(g).ausgleichspunkte);
  }
});

t("[A-23] geklemmte Auffuellung: ganze Millimeter, von der Achse weg (Felix 08.12.2026)", () => {
  // Frueher lag eine Auffuellung z. B. bei 207,5 mm (Achse 187,5 + 20) und war als manueller
  // Punkt [A-24] „nicht ganzzahlig". Jede Auffuellung liegt jetzt auf einem ganzen Millimeter —
  // auch jede geklemmte — und laesst sich unveraendert uebernehmen.
  let geklemmt = 0;
  for (let n = 8; n <= 64; n++) {
    const w = buildWall("k" + n, n * GRID, 2600, []);
    const xs = w.ausgleichspunkte.map(p => p.x_mm);
    assert(xs.every(Number.isInteger), `L=${n * GRID}: ${JSON.stringify(xs)}`);
    assert(normAusgleichspunkte(xs, w.length_mm).fehler.length === 0, "Uebernahme abgewiesen");
    const ax = w.tension_columns.map(c => c.x_mm);
    for (const p of w.ausgleichspunkte) if (p.art === "auffuellung"
      && Math.min(...ax.map(a => Math.abs(a - p.x_mm))) === AUSGLEICH_ACHSVERSATZ + 2.5) geklemmt++;
  }
  assert(geklemmt > 0, "keine geklemmte Auffuellung in der Reihe");
  // Links der Achse wird abgerundet (weg von der Achse): Achse 187,5, Punkt bei 170 -> 167.
  const l = verteileAusgleichspunkte(1000, [], [187.5], AUSGLEICH_ACHSVERSATZ, null).map(p => p.x_mm);
  for (const x of l) assert(Number.isInteger(x) && Math.abs(x - 187.5) >= AUSGLEICH_ACHSVERSATZ, JSON.stringify(l));
});
t("Ausgleichspunkte auf vollen 5 mm, geklemmte von der Achse weg gerundet (Felix 18.12.2026)", () => {
  // Gerundet wird NACH dem Setzen: zur naechsten 5-mm-Stelle, eine per Achsversatz geschobene
  // Auffuellung von der Spannachse weg. Pflichtpunkte liegen schon auf 5 mm.
  assert(rundeAusgleich(5358) === 5360 && rundeAusgleich(5357) === 5355 && rundeAusgleich(5352) === 5350 && rundeAusgleich(5355) === 5355, "naechste");
  assert(rundeAusgleich(88, 1) === 90 && rundeAusgleich(37, -1) === 35 && rundeAusgleich(912, -1) === 910, "weg");
  // Rechts der Achse 1062,5 geklemmt: 1087,5 → 1090; links: 1037,5 → 1035 (ref2: 1037 → 1035).
  const r = buildReference("ref2_wand_tuer").ausgleichspunkte.map(p => p.x_mm);
  assert(r.includes(1035) && !r.includes(1037), r.join());
  for (let n = 2; n <= 64; n++) {
    const w = buildWall("r5", n * GRID, 2600, []);
    const ax = w.tension_columns.map(c => c.x_mm);
    for (const p of w.ausgleichspunkte) {
      assert(p.x_mm % AUSGLEICH_RASTER === 0, `L=${n * GRID}: ${p.x_mm}`);
      assert(Math.min(...ax.map(a => Math.abs(a - p.x_mm))) >= AUSGLEICH_ACHSVERSATZ, `Achse ${p.x_mm}`);
    }
  }
  // [A-24] Aeltere gespeicherte manuelle Punkte neben dem Raster bleiben stehen, werden aber benannt.
  deepEqual(ausgleichAbstandBefunde([25, 337, 640], [], 1000).filter(b => b.grund === "nicht_5mm"),
    [{ grund: "nicht_5mm", x_mm: 337, abstand_mm: 2 }]);
  const m = buildWall("m5", 1000, 2600, [], null, { ausgleich_override_mm: [25, 337, 640, 975] });
  assert(m.ausgleichspunkte.map(p => p.x_mm).join() === "25,337,640,975", "manuell geaendert");
  assert((m.validation.ausgleich_abstand || []).some(b => b.grund === "nicht_5mm" && b.x_mm === 337), "kein Hinweis");
});
t("[A-31] Hoechstabstand und Achsversatz gelten INNERHALB des Bereichs", () => {
  // Fassung 14.12.2026: in jedem Bereich liegen die Platten hoechstens 350 mm auseinander und
  // mindestens 25 mm von seinen Blechraendern entfernt.
  const w = agWand([8, 9, 25, 26]);
  const luecken = w.base_plate.aussparungen;
  const bereiche = [];
  let x = 0;
  for (const lu of luecken) { if (lu.x0_mm > x) bereiche.push([x, lu.x0_mm]); x = lu.x1_mm; }
  bereiche.push([x, 5000]);
  for (const [a, b] of bereiche) {
    const xs = w.ausgleichspunkte.map((q) => q.x_mm).filter((x) => x >= a && x <= b);
    assert(xs[0] === a + AUSGLEICH_ACHSMASS && xs[xs.length - 1] === b - AUSGLEICH_ACHSMASS,
      `Randplatten im Bereich ${a}..${b}: ${xs}`);
    for (let i = 1; i < xs.length; i++)
      assert(xs[i] - xs[i - 1] <= AUSGLEICH_MAX_ABSTAND, `Abstand im Bereich ${a}..${b}: ${xs}`);
  }
  // Der Achsversatz gilt fuer Auffuellungen unveraendert ([A-23]).
  const achsen = w.tension_columns.map((c) => c.x_mm);
  for (const q of w.ausgleichspunkte)
    if (q.art === "auffuellung")
      assert(Math.min(...achsen.map((xa) => Math.abs(xa - q.x_mm))) >= AUSGLEICH_ACHSVERSATZ - 1e-9,
        "Achsversatz verletzt bei " + q.x_mm);
});

t("[A-31] Rueckkehr ohne Aussparung: Punktliste, Menge und Wandelement bit-genau wie zuvor", () => {
  const ohne = agWand(null);
  const zurueck = buildWall("ag", 5000, 2600, [], null, { base_plate_aussparungen_grid: [] });
  deepEqual(zurueck.ausgleichspunkte, ohne.ausgleichspunkte);
  deepEqual(zurueck.base_plate.teile, ohne.base_plate.teile);
  assert(!zurueck.ausgleichspunkte.some((q) => q.art === "bereichsende"), "Bereichsende ohne Luecke");
  // Die direkte Funktion ohne Bereiche ist derselbe Altstand.
  deepEqual(verteileAusgleichspunkte(5000, [1125, 2250, 3375, 4500],
      ohne.tension_columns.map((c) => c.x_mm)),
    verteileAusgleichspunkte(5000, [1125, 2250, 3375, 4500],
      ohne.tension_columns.map((c) => c.x_mm), AUSGLEICH_ACHSVERSATZ,
      [{ x0_mm: 0, x1_mm: 5000 }]));
});

t("[A-31] der Override nach [A-24] sperrt auch die Bereichsverteilung", () => {
  const w = buildWall("ag", 5000, 2600, [], null,
    { base_plate_aussparungen_grid: [19, 20], ausgleich_override_mm: [0, 2400, 5000] });
  deepEqual(w.ausgleichspunkte, [{ x_mm: 0, art: "manuell" }, { x_mm: 2400, art: "manuell" },
    { x_mm: 5000, art: "manuell" }]);
  // Pruefhinweis: 2400 liegt in der Aussparung, 0/5000 auf der Blechkante — benannt, nicht verworfen.
  assert(w.validation.ausgleich_abstand.some((b) => b.grund === "rand_nah" && b.x_mm === 2400), "Aussparung");
});

t("[A-31] Paritaet JS <-> Python fuer die Ausgleichspunkte mit Aussparungen", () => {
  for (const g of [[19, 20], [0, 1], [38, 39], [8, 9, 25, 26], [0, 1, 19, 20, 38, 39], [3]]) {
    const arg = { name: "ag", length_mm: 5000, height_mm: 2600, openings: [],
      prestress: { base_plate_aussparungen_grid: g } };
    const js = buildWall(arg.name, arg.length_mm, arg.height_mm, [], null, arg.prestress);
    deepEqual(js.ausgleichspunkte, orakelRand(arg).ausgleichspunkte);
  }
});

// ---------------------------------------------------------------------------
// AUSGLEICHSPLATTEN 30 x 100 mm, Hoechstabstand 350 mm (Karl/Imke, entschieden Felix 14.12.2026)
// ---------------------------------------------------------------------------
console.log("\nAUSGLEICHSPLATTEN Fassung 14.12.2026 (Core == Orakel):");

t("[A-20]…[A-23] Konstanten: Platte 30 mm, Kante 10 mm => Achsmass 25 mm, Hoechstabstand 350 mm", () => {
  assert(AUSGLEICH_PLATTE_B === 30 && AUSGLEICH_KANTENABSTAND === 10, "Plattenmass");
  assert(AUSGLEICH_ACHSMASS === AUSGLEICH_KANTENABSTAND + AUSGLEICH_PLATTE_B / 2 && AUSGLEICH_ACHSMASS === 25, "Achsmass");
  assert(AUSGLEICH_ACHSVERSATZ === AUSGLEICH_ACHSMASS, "Achsversatz aus der Plattenbreite");
  assert(AUSGLEICH_MAX_ABSTAND === 350, "Hoechstabstand");
});

/** Wand bauen, gegen das echte Orakel pruefen, x-Liste zurueck. */
const agFall = (L, ps = null) => {
  const arg = { name: "ag14", length_mm: L, height_mm: 2600, openings: [], prestress: ps };
  const js = buildWall(arg.name, L, 2600, [], null, ps);
  deepEqual(js.ausgleichspunkte, orakelRand(arg).ausgleichspunkte);
  return js;
};

t("[A-20]…[A-23] 250er Wand/Blech: nur die beiden Randplatten, keine in der Mitte", () => {
  const w = agFall(250);
  deepEqual(w.ausgleichspunkte, [{ x_mm: 25, art: "wandende" }, { x_mm: 225, art: "wandende" }]);
  // 250er Blech zwischen zwei Stoessen (3,0-m-Wand: 1250 + 1250 + 250 + 250): nur die Stossplatten.
  const d = agFall(3000);
  deepEqual(d.base_plate.teile.map((tl) => tl.raster_mm), [1250, 1250, 250, 250]);
  deepEqual(d.ausgleichspunkte.filter((p) => p.x_mm >= 2500).map((p) => p.x_mm + ":" + p.art),
    ["2500:blechstoss", "2750:blechstoss", "2975:wandende"]);
});

t("[A-20]…[A-23] 1250er Blech: Randplatten 25/1225, drei Auffuellungen, alle Abstaende <= 350", () => {
  const w = agFall(1250);
  deepEqual(w.base_plate.teile.map((tl) => tl.raster_mm), [1250]);
  const xs = w.ausgleichspunkte.map((p) => p.x_mm);
  deepEqual(xs, [25, 325, 625, 910, 1225]);   // 912 → 910 (geklemmt, von der Achse weg, 18.12.)
  // Zwei Auffuellungen reichten nicht (1200 / 3 = 400 > 350): die drei sind die kleinste Zahl.
  for (let i = 1; i < xs.length; i++) assert(xs[i] - xs[i - 1] <= AUSGLEICH_MAX_ABSTAND, String(xs));
  const ax = w.tension_columns.map((c) => c.x_mm);
  for (const x of xs) assert(Math.min(...ax.map((a) => Math.abs(a - x))) >= 25, "Achse " + x);
});

t("[A-20]…[A-23] Wand mit Stoss: Platte mittig ueber dem Stoss, je Luecke eigene Auffuellung", () => {
  const w = agFall(1500);
  deepEqual(w.base_plate.teile.map((tl) => tl.raster_mm), [1250, 250]);
  deepEqual(w.ausgleichspunkte.map((p) => p.x_mm + ":" + p.art),
    ["25:wandende", "340:auffuellung", "640:auffuellung", "965:auffuellung", "1250:blechstoss", "1475:wandende"]);
  // Reine Funktion ohne Spannachsen: gleichmaessig, Stoss bleibt fest; auf 5 mm (18.12.).
  deepEqual(verteileAusgleichspunkte(1500, [1250], []).map((p) => p.x_mm), [25, 330, 640, 945, 1250, 1475]);
});

t("[A-20]…[A-23] Aussparung: Randplatten 25 mm innerhalb der Aussparungskanten, nichts darin", () => {
  const w = agFall(2500, { base_plate_aussparungen_grid: [8, 9] });   // 1000 … 1250 ausgespart
  const xs = w.ausgleichspunkte.map((p) => p.x_mm);
  assert(xs.includes(975) && xs.includes(1275), "Bereichsenden: " + xs);
  assert(!xs.some((x) => x > 975 && x < 1275), "Platte in der Aussparung: " + xs);
  for (let i = 1; i < xs.length; i++)
    if (!(xs[i - 1] === 975 && xs[i] === 1275)) assert(xs[i] - xs[i - 1] <= AUSGLEICH_MAX_ABSTAND, String(xs));
});

t("[A-20]…[A-23] Reihe: Abstand <= 350, >= 25 zur Spannachse und zum Blechrand (Core == Orakel)", () => {
  // Alle Laengen 250 … 8000 mm, mit und ohne Aussparung, gegen das echte Orakel in einem Lauf.
  const faelle = [];
  for (let n = 2; n <= 64; n++) for (const ps of [null, { base_plate_aussparungen_grid: [1] }, { blech_lengths_mm: [375] }])
    if (!(ps && ps.base_plate_aussparungen_grid && n < 4)) faelle.push({ l: n * GRID, ps });
  const py = JSON.parse(execFileSync("python3", ["-c", `
import json, sys
sys.path.insert(0, ${JSON.stringify(PYDIR)})
from sembla_core import build_wall
print(json.dumps([build_wall("r", f["l"], 2600, [], None, f["ps"])["ausgleichspunkte"] for f in json.load(sys.stdin)]))
`], { input: JSON.stringify(faelle), encoding: "utf8", maxBuffer: 1 << 26 }));
  faelle.forEach((f, i) => {
    const w = buildWall("r", f.l, 2600, [], null, f.ps);
    deepEqual(w.ausgleichspunkte, py[i], "Fall " + i);
    const ax = w.tension_columns.map((c) => c.x_mm);
    const bereiche = [];
    let x = 0;
    for (const lu of (w.base_plate.aussparungen || [])) { if (lu.x0_mm > x) bereiche.push([x, lu.x0_mm]); x = lu.x1_mm; }
    if (x < f.l) bereiche.push([x, f.l]);
    for (const [a, b] of bereiche) {
      const xs = w.ausgleichspunkte.map((p) => p.x_mm).filter((v) => v >= a && v <= b);
      assert(xs[0] - a >= AUSGLEICH_ACHSMASS && b - xs[xs.length - 1] >= AUSGLEICH_ACHSMASS, `Rand L=${f.l}: ${xs}`);
      for (let j = 1; j < xs.length; j++) assert(xs[j] - xs[j - 1] <= AUSGLEICH_MAX_ABSTAND, `Abstand L=${f.l}: ${xs}`);
    }
    for (const p of w.ausgleichspunkte) {
      assert(Number.isInteger(p.x_mm), "ganze mm");
      assert(Math.min(...ax.map((a) => Math.abs(a - p.x_mm))) >= AUSGLEICH_ACHSMASS, `Achse L=${f.l}: ${p.x_mm}`);
    }
  });
});

t("[A-24] Pruefhinweis fuer manuelle Punkte: > 350 mm, < 25 mm zu Achse/Rand, in der Aussparung", () => {
  deepEqual(ausgleichAbstandBefunde([25, 375, 600], [62.5, 437.5], 625), []);
  deepEqual(ausgleichAbstandBefunde([10, 400], [62.5, 437.5], 625), [
    { grund: "rand_nah", x_mm: 10, abstand_mm: 10 },
    { grund: "abstand_gross", x_mm: 10, bis_mm: 400, abstand_mm: 390 }]);
  deepEqual(ausgleichAbstandBefunde([450], [437.5], 625), [{ grund: "achse_nah", x_mm: 450, abstand_mm: 12.5 }]);
  // Ueber eine Aussparung hinweg zaehlt der Abstand nicht; ein Punkt darin ist „rand_nah“.
  const B = [{ x0_mm: 0, x1_mm: 500 }, { x0_mm: 1000, x1_mm: 1500 }];
  deepEqual(ausgleichAbstandBefunde([25, 475, 700, 1025, 1475], [], 1500, B).map((b) => b.grund + "@" + b.x_mm),
    ["abstand_gross@25", "rand_nah@700", "abstand_gross@1025"]);
});

// ---- [G-5] Kreuzfugen in der untersten Lage bei Verzahnung (Bugfix, Wand 76) ----------------
// Die Lagen werden ueber ALLE Lagen gemeinsam gelegt (`legeVerband`): die unterste Lage darf der
// Lage darueber den kreuzfugenfreien Ausweg nicht verbauen. Wo die fruehere Gierwahl
// kreuzfugenfrei war, bleibt das Ergebnis bit-gleich; ohne Loesung bleibt es bei der Gierwahl.
/** Unabhaengiger Nachbau: Abschnitte je Lage (ohne Staffelung). */
function abschnitte(N, L, ops, il) {
  const out = [];
  for (let li = 0; li < L; li++) {
    let cuts = [[0, N]];
    const luecken = [...ops.filter(o => o.l0 <= li && li < o.l1),
      ...il.filter(b => li % 2 === b.start_parity)];
    for (const o of luecken) {
      const nc = [];
      for (const [s, e] of cuts) {
        if (o.g1 <= s || o.g0 >= e) { nc.push([s, e]); continue; }
        if (o.g0 > s) nc.push([s, o.g0]);
        if (o.g1 < e) nc.push([o.g1, e]);
      }
      cuts = nc;
    }
    out.push(cuts);
  }
  return out;
}
function kandidatenRef(n) {
  if (n < 2) return [[]];
  const r = n % 3;
  if (r === 2) { const f = Array((n - 2) / 3).fill(3); return [[2, ...f], [...f, 2]]; }
  if (r === 1) { const f = Array((n - 4) / 3).fill(3); return [[2, 2, ...f], [...f, 2, 2]]; }
  const m = n / 3; if (m === 1) return [[3]];
  const f = Array(m - 2).fill(3);
  return [Array(m).fill(3), [2, 2, ...f, 2], [2, ...f, 2, 2]];
}
const fugenRef = (s, c) => { const o = []; let x = s; for (let i = 0; i < c.length - 1; i++) { x += c[i]; o.push(x); } return o; };
/** Die fruehere Gierwahl (nur gegen die Lage darunter) als Referenz. */
function gierRef(cutsL) {
  const lagen = []; let prev = new Set();
  for (const cuts of cutsL) {
    const steine = []; const js = new Set();
    for (const [s, e] of cuts) {
      let best = null;
      for (const c of kandidatenRef(e - s)) {
        const f = fugenRef(s, c);
        const key = [!f.some(j => prev.has(j)) ? 1 : 0, c.filter(b => b === 3).length,
          f.length && prev.size ? Math.min(...f.flatMap(j => [...prev].map(p => Math.abs(j - p)))) : 99];
        if (!best || key[0] > best.key[0] || (key[0] === best.key[0] && (key[1] > best.key[1] ||
          (key[1] === best.key[1] && key[2] > best.key[2])))) best = { key, c };
      }
      let g = s; for (const b of best.c) { steine.push([g, g + b]); g += b; }
      for (const j of fugenRef(s, best.c)) js.add(j);
    }
    lagen.push(steine); prev = js;
  }
  return lagen;
}
/** Gibt es ueberhaupt eine kreuzfugenfreie Belegung? (vollstaendige Aufzaehlung je Lage) */
function loesbarRef(cutsL) {
  let zust = [new Set()];
  for (const cuts of cutsL) {
    const next = new Map();
    for (const prev of zust) {
      let komb = [[]];
      for (const [s, e] of cuts) {
        const nk = [];
        for (const c of kandidatenRef(e - s)) {
          const f = fugenRef(s, c);
          if (f.some(j => prev.has(j))) continue;
          for (const k of komb) nk.push([...k, ...f]);
        }
        komb = nk;
      }
      for (const k of komb) next.set(k.slice().sort((a, b) => a - b).join(","), new Set(k));
    }
    zust = [...next.values()];
    if (!zust.length) return false;
  }
  return true;
}
const steineVon = w => w.courses.map(c => c.stones.map(s => [s.x0 / GRID, s.x1 / GRID]));
const kreuzfrei = lagen => lagen.every((l, i) => {
  if (!i) return true;
  const fu = new Set(); for (let k = 1; k < lagen[i - 1].length; k++) if (lagen[i - 1][k - 1][1] === lagen[i - 1][k][0]) fu.add(lagen[i - 1][k][0]);
  for (let k = 1; k < l.length; k++) if (l[k - 1][1] === l[k][0] && fu.has(l[k][0])) return false;
  return true;
});

t("[G-5] Wand 76: 1375x3000, Verzahnung [0,1) Paritaet 0 — Lage 1 ohne Kreuzfugen", () => {
  const w = buildWall("W", 1375, 3000, [], null, null, [], [{ g0: 0, g1: 1, start_parity: 0 }]);
  pruefeVerband(w, "Wand 76");
  assert(w.validation.versatz_ok === true && w.validation.versatz_violations.length === 0,
    "Kreuzfugen: " + JSON.stringify(w.validation.versatz_violations));
  const typen = c => c.stones.map(s => s.type).join(" ");
  assert(typen(w.courses[0]) === "i3 i3 i2 i2", "Lage 1: " + typen(w.courses[0]));
  for (const c of w.courses) {
    const soll = c.lage % 2 ? "i2 i3 i3 i3" : "i3 i3 i2 i2";
    assert(typen(c) === soll, `Lage ${c.lage + 1}: ${typen(c)} statt ${soll}`);
  }
});
t("[G-5] frueherer Fall 1000x1000 mit Verzahnung [0,1) ist kreuzfugenfrei", () => {
  const w = buildWall("vz", 1000, 1000, [], null, null, [], [{ g0: 0, g1: 1, start_parity: 0 }]);
  pruefeVerband(w, "1000x1000");
  assert(w.validation.versatz_ok === true, JSON.stringify(w.validation.versatz_violations));
});
t("[G-5] Sweep: kreuzfugenfrei wo loesbar, sonst bisherige Gierwahl; frei Gelegtes bit-gleich", () => {
  const faelle = [];
  for (let N = 4; N <= 40; N++) for (const L of [2, 3, 5, 8, 15]) {
    faelle.push([N, L, [], []]);
    for (const b of [1, 2, 3]) for (const p of [0, 1]) {
      if (b >= N) continue;
      for (const g0 of new Set([0, N - b, Math.floor((N - b) / 2)])) faelle.push([N, L, [], [{ g0, g1: g0 + b, start_parity: p }]]);
    }
    if (N >= 6) for (const p of [0, 1]) for (const q of [0, 1])
      faelle.push([N, L, [], [{ g0: 0, g1: 1, start_parity: p }, { g0: N - 1, g1: N, start_parity: q }]]);
    if (L >= 8) for (let g0 = 1; g0 + 5 <= N - 1; g0 += 4) for (const bw of [4, 7]) {
      if (g0 + bw > N - 1) continue;
      faelle.push([N, L, [new Opening(g0, g0 + bw, 0, L - 2, "tuer")], []]);
      faelle.push([N, L, [new Opening(g0, g0 + bw, 3, L - 2, "fenster")], []]);
    }
  }
  let gierKreuz = 0, rest = 0, n = 0;
  for (const [N, L, ops, il] of faelle) {
    const w = buildWall("sw", N * GRID, L * 200, ops, null, null, [], il);
    const was = `${N}x${L} ops=${JSON.stringify(ops)} il=${JSON.stringify(il)}`;
    pruefeVerband(w, was);
    // [G-21] T-Anschluss (Feld mitten in der Wand): Brueckenstein statt Gierwahl — eigener Block.
    if (il.some(x => istTAnschluss(x, N))) { n++; continue; }
    const cutsL = abschnitte(N, L, ops, il);
    const gier = gierRef(cutsL);
    const ist = steineVon(w);
    n++;
    if (kreuzfrei(gier)) {
      assert(JSON.stringify(ist) === JSON.stringify(gier), "nicht bit-gleich zur Gierwahl: " + was);
      continue;
    }
    gierKreuz++;
    if (loesbarRef(cutsL)) assert(w.validation.versatz_ok === true, "loesbar, aber Kreuzfugen: " + was);
    else { rest++; assert(JSON.stringify(ist) === JSON.stringify(gier), "unloesbar, aber nicht Gierwahl: " + was); }
  }
  console.log(`        Sweep: ${n} Waende, Gierwahl mit Kreuzfugen ${gierKreuz}, davon unloesbar ${rest}`);
  assert(gierKreuz > rest, "der Sweep muss reparierte Faelle enthalten");
});
t("[G-5] Schrittgrenze: extremer Fall faellt deterministisch auf die Gierwahl zurueck", () => {
  // 134 Raster, 11 Fenster ueber 13 Lagen, oben eine Aussparung, die jede Kombination sperrt:
  // die Suche bricht an der festen Schrittgrenze ab statt exponentiell zu laufen.
  const ops = []; let x = 11;
  for (let i = 0; i < 11; i++) { ops.push(new Opening(x, x + 2, 1, 14, "fenster")); x += 11; }
  ops.push(new Opening(1, 4, 14, 15, "fenster"));
  const t0 = Date.now();
  const w = buildWall("grenze", 134 * GRID, 3000, ops);
  const ms = Date.now() - t0;
  pruefeVerband(w, "Schrittgrenze");
  assert(w.validation.versatz_ok === false, "Fall muss Kreuzfugen melden");
  assert(JSON.stringify(steineVon(w)) === JSON.stringify(gierRef(abschnitte(134, 15, ops, []))),
    "Rueckfall muss die Gierwahl sein");
  assert(ms < 5000, "Schrittgrenze greift nicht: " + ms + " ms");
});
const PY_ORAKEL_VZ = `
import json, sys
sys.path.insert(0, ${JSON.stringify(PYDIR)})
from sembla_core import build_wall, Opening
out = []
for a in json.loads(sys.stdin.read()):
    ops = [Opening(*o) for o in a["ops"]]
    w = build_wall("vz", a["l"], a["h"], ops, None, None, [], a["il"])
    out.append({"courses": w["courses"], "v": w["validation"]["versatz_violations"],
                "u": w["validation"]["ungehaltene_steine"], "bom": w["bom"],
                "bp": w["base_plate"], "tc": w["tension_columns"]})
print(json.dumps(out))
`;
t("[G-5] Paritaet JS <-> Python fuer den gemeinsam gelegten Verband", () => {
  const faelle = [
    { l: 1375, h: 3000, ops: [], il: [{ g0: 0, g1: 1, start_parity: 0 }] },
    { l: 1000, h: 1000, ops: [], il: [{ g0: 0, g1: 1, start_parity: 0 }] },
    { l: 2125, h: 1000, ops: [], il: [{ g0: 7, g1: 10, start_parity: 0 }] },
    { l: 3125, h: 3000, ops: [], il: [{ g0: 24, g1: 25, start_parity: 1 }] },
    { l: 1500, h: 1600, ops: [[1, 5, 4, 7, "fenster"]], il: [] },
    { l: 1750, h: 1600, ops: [[1, 7, 0, 7, "tuer"]], il: [] },
    { l: 3000, h: 2600, ops: [[5, 12, 3, 10, "fenster"]], il: [{ g0: 23, g1: 24, start_parity: 0 }] },
    // [G-11] Regression R03: Achsen aus dem realen Verband, py/mjs bit-gleich
    { l: 2125, h: 2600, ops: [], il: [{ g0: 0, g1: 1, start_parity: 0 }] },
    { l: 2125, h: 2600, ops: [], il: [{ g0: 16, g1: 17, start_parity: 0 }] },
    { l: 1250, h: 2600, ops: [], il: [{ g0: 9, g1: 10, start_parity: 1 }] },
    { l: 1250, h: 2600, ops: [], il: [{ g0: 0, g1: 1, start_parity: 1 }] },
    { l: 3000, h: 2000, ops: [[8, 14, 0, 7, "tuer"]], il: [{ g0: 0, g1: 2, start_parity: 1 }] },
  ];
  const ops = []; let x = 11;
  for (let i = 0; i < 11; i++) { ops.push([x, x + 2, 1, 14, "fenster"]); x += 11; }
  ops.push([1, 4, 14, 15, "fenster"]);
  faelle.push({ l: 134 * GRID, h: 3000, ops, il: [] });
  for (let N = 5; N <= 23; N += 3) for (const p of [0, 1])
    faelle.push({ l: N * GRID, h: 1600, ops: [], il: [{ g0: 0, g1: 1, start_parity: p }] },
      { l: N * GRID, h: 1600, ops: [], il: [{ g0: N - 2, g1: N, start_parity: p }] });
  const py = JSON.parse(execFileSync("python3", ["-c", PY_ORAKEL_VZ],
    { input: JSON.stringify(faelle), encoding: "utf8" }));
  faelle.forEach((f, i) => {
    const w = buildWall("vz", f.l, f.h, f.ops.map(o => new Opening(...o)), null, null, [], f.il);
    deepEqual({ courses: w.courses, v: w.validation.versatz_violations, u: w.validation.ungehaltene_steine,
      bom: w.bom, bp: w.base_plate, tc: w.tension_columns }, py[i], `fall${i}`);
  });
});

// ---------------------------------------------------------------------------
// BODENBLECH IM VERBAND [A-32] (Miro R03): abgeleitete Kuerzung unter einer Verzahnung am
// Wandende, die unterste Lage belegt (start_parity 1). Paritaet des GANZEN Wandelements mit dem
// Python-Orakel (Unterprozess), dazu die Kernaussagen der Regel.
// ---------------------------------------------------------------------------
console.log("\nBODENBLECH IM VERBAND [A-32] (Paritaetsvertrag mit dem Python-Orakel):");
const PY_ORAKEL_A32 = `
import json, sys
sys.path.insert(0, ${JSON.stringify(PYDIR)})
from sembla_core import build_wall
out = []
for a in json.loads(sys.stdin.read()):
    out.append(build_wall("a32", a["l"], a["h"], [], None, a.get("ps"), [], a["il"]))
print(json.dumps(out))
`;
const A32 = [
  { l: 2500, h: 2400, il: [{ g0: 0, g1: 1, start_parity: 1 }] },
  { l: 2500, h: 2400, il: [{ g0: 19, g1: 20, start_parity: 1 }] },
  { l: 2500, h: 2400, il: [{ g0: 0, g1: 1, start_parity: 0 }] },
  { l: 4000, h: 2400, il: [{ g0: 12, g1: 13, start_parity: 1 }] },
  { l: 4000, h: 2400, il: [{ g0: 12, g1: 13, start_parity: 0 }] },
  { l: 3000, h: 2000, il: [{ g0: 0, g1: 1, start_parity: 1 }, { g0: 23, g1: 24, start_parity: 1 }],
    ps: { base_plate_aussparungen_grid: [1, 10] } },
  { l: 3000, h: 2000, il: [{ g0: 0, g1: 1, start_parity: 1 }], ps: { blech_lengths_mm: [1250] } },
  { l: 2000, h: 2000, il: [{ g0: 0, g1: 3, start_parity: 1 }] },
  { l: 1500, h: 2000, il: [{ g0: 0, g1: 2, start_parity: 1 }] },
  { l: 375, h: 1000, il: [{ g0: 0, g1: 3, start_parity: 1 }] },
  { l: 3000, h: 2000, il: [{ g0: 0, g1: 1, start_parity: 1 }],
    ps: { ausgleich_override_mm: [0, 1500, 3000], top_connection: "blech" } },
];
const pyA32 = JSON.parse(execFileSync("python3", ["-c", PY_ORAKEL_A32],
  { input: JSON.stringify(A32), encoding: "utf8" }));
t("[A-32] Paritaet JS <-> Python: ganzes Wandelement mit Kuerzung, Warnungen und Ausgleichspunkten", () => {
  A32.forEach((f, i) => deepEqual(buildWall("a32", f.l, f.h, [], null, f.ps || null, [], f.il),
    pyA32[i], `a32fall${i}`));
});
t("[A-32] Ecke: Kuerzung nur bei belegter unterster Lage und nie gespeichert", () => {
  const w1 = buildWall("a", 2500, 2400, [], null, null, [], [{ g0: 0, g1: 1, start_parity: 1 }]);
  const w0 = buildWall("a", 2500, 2400, [], null, null, [], [{ g0: 0, g1: 1, start_parity: 0 }]);
  assert(w1.base_plate.teile[0].x0_mm === 125 && w1.base_plate.laenge_mm === 2375, "nicht gekuerzt");
  assert(!("base_plate_aussparungen_grid" in w1.prestress), "Kuerzung gespeichert");
  assert(!("verzahnung_kuerzungen" in w0.base_plate) && w0.base_plate.laenge_mm === 2500,
    "Partnerwand gekuerzt");
  assert(w1.bom.stahlblech_mm === w1.base_plate.laenge_mm + 0, "Menge enthaelt die Kuerzung");
});
t("[A-32] T: ein Bereich mitten in der Wand wird nie gekuerzt", () => {
  for (const p of [0, 1]) {
    const w = buildWall("t", 4000, 2400, [], null, null, [], [{ g0: 12, g1: 13, start_parity: p }]);
    assert(!("verzahnung_kuerzungen" in w.base_plate) && w.base_plate.laenge_mm === 4000,
      "durchlaufende Wand gekuerzt (p=" + p + ")");
    assert(("verzahnung_bodenblech" in w.validation) === (p === 1), "Warnung falsch (p=" + p + ")");
  }
});
t("[A-32] Bestand: ohne Verzahnung bit-gleich (goldene Referenzwaende)", () => {
  for (const key of Object.keys(REFERENCE_WALLS)) {
    const golden = JSON.parse(readFileSync(join(FIX, `${key}.json`), "utf8"));
    deepEqual(buildReference(key), golden);
  }
});
t("[A-32] verzahnungsKuerzungen ist rein und benennt die Kuerzungsgrenze", () => {
  const r = verzahnungsKuerzungen([{ g0: 0, g1: 3, start_parity: 1 }, { g0: 7, g1: 8, start_parity: 1 },
    { g0: 9, g1: 10, start_parity: 0 }], 10, [3, 5]);
  deepEqual(r, { kuerzungen: [{ g0: 0, g1: 3, x0_mm: 0, x1_mm: 375, laenge_mm: 375, ende: "anfang" }],
    felder: [0, 1, 2],
    hinweise: [{ grund: "fuge_an_kuerzung", g0: 0, g1: 3, grid: 3, x_mm: 375 },
      { grund: "durchlaufend_lage1_belegt", g0: 7, g1: 8, start_parity: 1 }] });
});

// ---------------------------------------------------------------------------
// T-ANSCHLUSS [G-21] (Felix Bauroth, 02.12.2026): in den vollen Lagen der durchlaufenden Wand
// ueberbrueckt ein Stein das Verzahnungsfeld F — mittig (i3 ueber F-1..F+1), sonst wechselseitig.
// ---------------------------------------------------------------------------
console.log("\nT-ANSCHLUSS [G-21]:");
/** Wand mit T-Anschluss: d_l Raster links von F, d_r rechts davon (N = d_l + 1 + d_r). */
const tWand = (dl, dr, p = 0, h = 1200, ops = []) =>
  buildWall("t", (dl + 1 + dr) * GRID, h, ops, null, null, [], [{ g0: dl, g1: dl + 1, start_parity: p }]);
/** Stein einer Lage, der Feld k enthaelt (Raster). */
const steinAn = (c, k) => c.stones.find(st => st.x0 / GRID <= k && k < st.x1 / GRID) || null;
const iv = st => [st.x0 / GRID, st.x1 / GRID, st.type];
/** Volle Lagen = Lagen, in denen F belegt ist. */
const vollLagen = (w, g0) => w.courses.filter(c => steinAn(c, g0));
/** Die Lagen-Kanten (Fugen) von P in den Luecken-Lagen liegen bei g0 und g1. */
function pruefeT(w, g0, was) {
  pruefeVerband(w, was);
  for (const c of w.courses) {
    if (c.lage % 2 === w.interlocks[0].start_parity) assert(!steinAn(c, g0), `${was}: F in Luecken-Lage ${c.lage} belegt`);
  }
}
t("[G-21] T mittig (lange Wand): i3 ueber F-1..F+1 in jeder vollen Lage, keine Fuge an F", () => {
  for (const p of [0, 1]) for (const [dl, dr] of [[10, 10], [7, 12], [12, 6]]) {
    const w = tWand(dl, dr, p, 2000), was = `dl=${dl} dr=${dr} p=${p}`;
    pruefeT(w, dl, was);
    const voll = vollLagen(w, dl);
    assert(voll.length === 5, was + ": volle Lagen " + voll.length);
    for (const c of voll) {
      deepEqual(iv(steinAn(c, dl)), [dl - 1, dl + 2, "i3"], `${was} Lage ${c.lage}`);
      assert(!c.joints_grid.includes(dl) && !c.joints_grid.includes(dl + 1), `${was}: Fuge an F in Lage ${c.lage}`);
    }
    assert(w.validation.versatz_ok, was + ": Kreuzfugen " + JSON.stringify(w.validation.versatz_violations));
    deepEqual(w.validation.t_anschluss.map(x => x.variante), ["mittig"], was);
    deepEqual(w.validation.t_anschluss_fehler, [], was);
    assert(w.validation.ungehaltene_steine.length === 0 && w.validation.tension_span_ok, was + ": Achsen");
  }
});
t("[G-21] keine durchgehende senkrechte Fuge neben F ueber alle Lagen (Felix' Skizze a/b)", () => {
  for (let d = 2; d <= 9; d++) for (const p of [0, 1]) for (const seite of ["r", "l"]) {
    if (d === 4) continue;   // Luecken-Lage nicht baubar -> eigener Fehler-Test
    const [dl, dr] = seite === "r" ? [8, d] : [d, 8];
    const w = tWand(dl, dr, p), was = `d=${d} ${seite} p=${p}`;
    pruefeT(w, dl, was);
    for (const kante of [dl, dl + 1]) {
      // Kante von F: in den Luecken-Lagen Fuge neben P; in ALLEN vollen Lagen auch -> stumpfer Stoss
      const durch = vollLagen(w, dl).every(c => c.stones.some(st => st.x0 / GRID === kante || st.x1 / GRID === kante));
      assert(!durch, `${was}: durchgehende Fuge an Raster ${kante}`);
    }
  }
});
t("[G-21] d=3 (beide Seiten): mittig, daneben ein i2 bis zum Wandende", () => {
  for (const p of [0, 1]) {
    const r = tWand(9, 3, p);
    for (const c of vollLagen(r, 9)) {
      deepEqual(iv(steinAn(c, 9)), [8, 11, "i3"], "rechts");
      deepEqual(iv(steinAn(c, 11)), [11, 13, "i2"], "rechts i2");
    }
    const l = tWand(3, 9, p);
    for (const c of vollLagen(l, 3)) {
      deepEqual(iv(steinAn(l.courses[c.lage], 3)), [2, 5, "i3"], "links");
      deepEqual(iv(steinAn(c, 0)), [0, 2, "i2"], "links i2");
    }
    for (const w of [r, l]) { deepEqual(w.validation.t_anschluss.map(x => x.variante), ["mittig"]); assert(w.validation.versatz_ok); }
  }
});
t("[G-21] d=2 und d=5 (beide Seiten): wechselseitig, F am Ende des Brueckensteins", () => {
  for (const d of [2, 5]) for (const p of [0, 1]) for (const seite of ["r", "l"]) {
    const [dl, dr] = seite === "r" ? [9, d] : [d, 9];
    const w = tWand(dl, dr, p, 2000), was = `d=${d} ${seite} p=${p}`;
    pruefeT(w, dl, was);
    const ta = w.validation.t_anschluss[0];
    assert(ta.variante === "wechselseitig", was + ": " + ta.variante);
    deepEqual(w.validation.t_anschluss_fehler, [], was);
    const voll = vollLagen(w, dl);
    let vorher = null;
    voll.forEach((c, j) => {
      const [a, b, typ] = iv(steinAn(c, dl));
      assert(a === dl || b === dl + 1, `${was} Lage ${c.lage}: F nicht am Steinende [${a},${b})`);
      const seiteJ = b === dl + 1 ? "links" : "rechts";
      assert(seiteJ !== vorher, `${was}: Brueckenstein nicht wechselseitig in Lage ${c.lage}`);
      vorher = seiteJ;
      deepEqual([ta.bruecken[j].lage, ta.bruecken[j].g0, ta.bruecken[j].g1, ta.bruecken[j].typ], [c.lage, a, b, typ], was);
      // Mittig wuerde neben dem Stein 1 bzw. 4 Raster lassen ([G-6]).
    });
    assert(w.validation.versatz_ok, was + ": Kreuzfugen");
    assert(w.validation.ungehaltene_steine.length === 0, was + ": [V-2]");
  }
});
t("[G-21] d=2 kurzer Stummel (Felix' Skizze e): i3 links/rechts, rechts ein i2", () => {
  const w = tWand(9, 2, 0);
  const ta = w.validation.t_anschluss[0];
  deepEqual(ta.bruecken.map(b => [b.lage, b.g0, b.g1, b.typ]), [[1, 7, 10, "i3"], [3, 9, 12, "i3"], [5, 7, 10, "i3"]]);
  deepEqual(iv(steinAn(w.courses[1], 10)), [10, 12, "i2"]);
});
t("[G-21] d=1 und d=4: Luecken-Lage neben P nicht baubar -> Fehler, kein Brueckenstein", () => {
  for (const d of [1, 4]) for (const p of [0, 1]) for (const seite of ["r", "l"]) {
    const [dl, dr] = seite === "r" ? [9, d] : [d, 9];
    const w = tWand(dl, dr, p), was = `d=${d} ${seite} p=${p}`;
    const f = w.validation.t_anschluss_fehler;
    assert(f.length === 1 && f[0].grund === "luecke_restbreite", was + ": " + JSON.stringify(f));
    assert(f[0].segmente.every(s => s.breite_grid === d), was);
    deepEqual(w.validation.t_anschluss, [], was);
  }
});
t("[G-21] Fehlerfall: Tuer direkt neben F ueber alle Lagen -> kein Brueckenstein", () => {
  const w = tWand(9, 8, 0, 1200, [new Opening(10, 14, 0, 6, "tuer")]);
  const f = w.validation.t_anschluss_fehler;
  assert(f.length === 1 && f[0].grund === "kein_brueckenstein", JSON.stringify(f));
  assert(f[0].abstand_rechts === 0 && f[0].abstand_links === 9, JSON.stringify(f[0]));
  deepEqual(w.validation.t_anschluss, []);
});
t("[G-21] Ecke, breitere Bereiche und Waende ohne Verzahnung: keine T-Felder", () => {
  for (const il of [[], [{ g0: 0, g1: 1, start_parity: 0 }], [{ g0: 19, g1: 20, start_parity: 1 }],
    [{ g0: 5, g1: 7, start_parity: 0 }], [{ g0: 0, g1: 3, start_parity: 1 }]]) {
    const w = buildWall("e", 20 * GRID, 1200, [], null, null, [], il);
    assert(!("t_anschluss" in w.validation) && !("t_anschluss_fehler" in w.validation), JSON.stringify(il));
  }
  assert(istTAnschluss({ g0: 5, g1: 6 }, 20) && !istTAnschluss({ g0: 0, g1: 1 }, 20)
    && !istTAnschluss({ g0: 19, g1: 20 }, 20) && !istTAnschluss({ g0: 5, g1: 7 }, 20), "istTAnschluss");
});
const PY_ORAKEL_T = `
import json, sys
sys.path.insert(0, ${JSON.stringify(PYDIR)})
from sembla_core import build_wall, Opening
out = []
for a in json.loads(sys.stdin.read()):
    out.append(build_wall("t", a["l"], a["h"], [Opening(*o) for o in a["ops"]], None, None, [], a["il"]))
print(json.dumps(out))
`;
t("[G-21] Paritaet JS <-> Python: ganzes Wandelement mit T-Anschluss (Sweep d, Seiten, Paritaet)", () => {
  const faelle = [];
  for (let N = 3; N <= 18; N++) for (const p of [0, 1]) for (let g0 = 1; g0 < N - 1; g0++)
    faelle.push({ l: N * GRID, h: 1400, ops: [], il: [{ g0, g1: g0 + 1, start_parity: p }] });
  faelle.push({ l: 18 * GRID, h: 1200, ops: [[10, 14, 0, 6, "tuer"]], il: [{ g0: 9, g1: 10, start_parity: 0 }] });
  faelle.push({ l: 30 * GRID, h: 2000, ops: [[14, 17, 2, 8, "fenster"]], il: [{ g0: 12, g1: 13, start_parity: 0 }] });
  faelle.push({ l: 30 * GRID, h: 2000, ops: [], il: [{ g0: 0, g1: 1, start_parity: 1 },
    { g0: 8, g1: 9, start_parity: 0 }, { g0: 12, g1: 13, start_parity: 1 }, { g0: 29, g1: 30, start_parity: 1 }] });
  const py = JSON.parse(execFileSync("python3", ["-c", PY_ORAKEL_T],
    { input: JSON.stringify(faelle), encoding: "utf8", maxBuffer: 1 << 28 }));
  faelle.forEach((f, i) => deepEqual(buildWall("t", f.l, f.h, f.ops.map(o => new Opening(...o)), null, null, [], f.il),
    py[i], `tfall${i}`));
});

t("[A-11] T-Anschluss: kein Blechstoss an den Kanten des Partnersteins (Felix 08.12.2026, Core == Orakel)", () => {
  // Nachgebaut (keine Kundendaten): 5250 x 3000 mm, T-Anschluss in Feld 30, unterste Lage dort
  // ausgespart (start_parity 0) — der Stein der Partnerwand steht auf DIESEM Bodenblech. Bisher
  // 4 x 1250 + 250 mit Stoss bei 3750 mm = Raster 30, genau an der Steinkante.
  const PS = { rod_lengths_mm: [1050, 820], rod_rest_mm: 100, rod_overhang_mm: 10 };
  const IL = [{ g0: 30, g1: 31, start_parity: 0 }];
  const w = buildWall("t", 5250, 3000, [], null, PS, [], IL);
  const stoesse = w.base_plate.teile.slice(1).map(tl => tl.x0_mm / GRID);
  assert(!stoesse.includes(30) && !stoesse.includes(31), "Stoss am T-Feld: " + blechKurz(w));
  assert(!(w.validation.blech_konflikte || []).length, "Konflikt: " + JSON.stringify(w.validation.blech_konflikte));
  // Die Spannachsen haengen nicht am Bodenblech: dieselben wie mit jedem anderen Blechsatz.
  const achsen = (x) => x.tension_columns.map(c => c.k).join(",");
  // [V-14] Verzahnungsachse 30 automatisch, Nachbar 31 entfaellt (statt dessen 32 fuer den i2).
  assert(achsen(w) === "1,4,7,10,13,16,19,22,25,28,30,32,34,37,39,41", achsen(w));
  for (const bl of [[625], [375], [1250, 1125, 1000, 875, 750, 625, 500, 375, 250]])
    assert(achsen(buildWall("t", 5250, 3000, [], null, { ...PS, blech_lengths_mm: bl }, [], IL)) === achsen(w), "Achsen je Blechsatz");
  // Sweep: an keinem T mit ausgesparter unterster Lage liegt ein Stoss auf der Feldkante, ohne
  // dass er als Konflikt benannt ist — und das Orakel rechnet dasselbe.
  const faelle = [];
  for (const N of [20, 30, 42]) for (let g0 = 2; g0 < N - 2; g0 += 3)
    faelle.push({ l: N * GRID, h: 1400, ops: [], il: [{ g0, g1: g0 + 1, start_parity: 0 }] });
  const py = JSON.parse(execFileSync("python3", ["-c", PY_ORAKEL_T],
    { input: JSON.stringify(faelle), encoding: "utf8", maxBuffer: 1 << 28 }));
  faelle.forEach((f, i) => {
    const x = buildWall("t", f.l, f.h, [], null, null, [], f.il);
    deepEqual(x, py[i], "afall" + i);
    const st = x.base_plate.teile.slice(1).map(tl => tl.x0_mm / GRID);
    const kante = [f.il[0].g0, f.il[0].g1].filter(g => st.includes(g));
    const benannt = (x.validation.blech_konflikte || []).map(k => k.grid ?? k.x_mm / GRID);
    assert(kante.every(g => benannt.includes(g)), `L=${f.l} T=${f.il[0].g0}: Stoss ${kante} unbenannt`);
  });
});

t("[V-14] EG-27 nachgebaut: Verzahnungsachse 30 automatisch, keine Doppelachse 30/31 (Felix 08.12.2026)", () => {
  // Anonymisierter Testfall, nachgebaut: 5250 x 3000, T-Anschluss in Feld 30, unterste Lage
  // ausgespart. Bisher wurde die Achse 30 an jeder Verzahnung von Hand ergaenzt — neben der
  // automatischen 31. Jetzt setzt die Automatik 30 selbst, die 31 entfaellt (der i2 31–32 der
  // obersten Lage haengt an der 32). Wandende 37/39/41 (KKI 2) und 250er Blech bleiben.
  const PS = { rod_lengths_mm: [1050, 820], rod_rest_mm: 100, rod_overhang_mm: 10 };
  const w = buildWall("EG-27", 5250, 3000, [], null, PS, [], [{ g0: 30, g1: 31, start_parity: 0 }]);
  const ks = w.tension_columns.map(c => c.k);
  assert(ks.join() === "1,4,7,10,13,16,19,22,25,28,30,32,34,37,39,41", ks.join());
  assert(!w.validation.achsen_nebeneinander && !w.validation.ungehaltene_steine.length, "Befund");
  assert(w.base_plate.teile.map(tl => tl.raster_mm).join() === "1250,1250,250,1250,1250", blechKurz(w));
  // [A-22] Das 250er Blech (2500–2750) traegt nur seine beiden Stossplatten (Fassung 14.12.2026:
  // Randplatten 25 mm innen, Abstand <= 350 mm, 25 mm zur Spannachse).
  const ag = w.ausgleichspunkte.map(p => p.x_mm);
  // Felix 18.12.2026: auf volle 5 mm gerundet (vorher 331/638/963/1562/2188/3062/3688/4287/4612/4912).
  assert(ag.join() === "25,330,640,965,1250,1560,1875,2190,2500,2750,3060,3375,3690,4000,4285,4610,4910,5225", ag.join());
  assert(!ag.some(x => x > 2500 && x < 2750), "Platte im 250er Blech");
  // Manuell gespeicherte Achsen bleiben manuell ([V-9]) — auch mit Verzahnung.
  const cg = [1, 4, 7, 10, 13, 16, 19, 22, 25, 28, 30, 31, 34, 37, 39, 41];
  const m = buildWall("EG-27m", 5250, 3000, [], null, { ...PS, columns_grid: cg }, [], [{ g0: 30, g1: 31, start_parity: 0 }]);
  assert(m.tension_columns.map(c => c.k).join() === cg.join(), "manuell umgebaut");
});
t("[V-14] jede Verzahnung bekommt ihre Achse; Nachbar nur mit Hinweis (Core == Orakel)", () => {
  const faelle = [];
  for (const N of [8, 9, 12, 16, 20, 30]) for (const p of [0, 1]) for (let g0 = 0; g0 < N; g0++)
    faelle.push({ l: N * GRID, h: 2600, ops: [], il: [{ g0, g1: g0 + 1, start_parity: p }] });
  faelle.push({ l: 30 * GRID, h: 2000, ops: [], il: [{ g0: 0, g1: 1, start_parity: 1 },
    { g0: 8, g1: 9, start_parity: 0 }, { g0: 29, g1: 30, start_parity: 1 }] });
  const py = JSON.parse(execFileSync("python3", ["-c", PY_ORAKEL_T],
    { input: JSON.stringify(faelle), encoding: "utf8", maxBuffer: 1 << 28 }));
  let mitHinweis = 0, ohne = 0;
  faelle.forEach((f, i) => {
    const w = buildWall("t", f.l, f.h, [], null, null, [], f.il);
    deepEqual(w, py[i], "vfall" + i);
    if ((w.validation.interlock_fehler || []).length || (w.validation.t_anschluss_fehler || []).length) return;
    const ks = w.tension_columns.map(c => c.k);
    for (const il of f.il) assert(ks.includes(il.g0), `N=${f.l / GRID} g0=${il.g0}: keine Verzahnungsachse (${ks})`);
    assert(!w.validation.ungehaltene_steine.length, "[V-2]");
    for (let j = 1; j < ks.length; j++) assert(ks[j] - ks[j - 1] <= MAX_SPAN_GRID, "[V-4] " + ks);
    // [V-15] (11.12.2026, ersetzt den Nachbarhinweis aus [V-14]): jedes verbleibende Nachbarpaar
    // ist als „Achsen nebeneinander" benannt.
    const nb = new Set((w.validation.achsen_nebeneinander || []).map(x => x.k.join(",")));
    for (let j = 1; j < ks.length; j++)
      if (ks[j] - ks[j - 1] === 1) assert(nb.has(ks[j - 1] + "," + ks[j]), `Nachbarpaar ohne Hinweis (${ks})`);
    if (nb.size) mitHinweis++; else ohne++;
  });
  assert(ohne > 10 * mitHinweis, `ohne ${ohne}, mit Hinweis ${mitHinweis}`);
});
t("[A-20]/[A-22] Plattenabstand hoechstens 350 mm, kleinste Zahl Auffuellungen (Felix 14.12.2026)", () => {
  for (let n = 2; n <= 64; n++) for (const bl of [null, [625], [375], [250]]) {
    const w = buildWall("a", n * GRID, 2600, [], null, bl ? { blech_lengths_mm: bl } : null);
    const p = w.ausgleichspunkte, ax = w.tension_columns.map(c => c.x_mm);
    for (let i = 1; i < p.length; i++) {
      const d = p[i].x_mm - p[i - 1].x_mm;
      // Nach der 5-mm-Rundung (Felix 18.12.2026) ist 355 statt 350 erlaubt — keine Neuberechnung.
      assert(d > 0 && d <= AUSGLEICH_MAX_ABSTAND + AUSGLEICH_RASTER, `L=${n * GRID} ${bl}: ${p[i - 1].x_mm}→${p[i].x_mm}`);
      // Kleinste Zahl: liegen zwei Pflichtpunkte hoechstens 350 mm auseinander, kommt nichts dazu.
      if (p[i].art === "auffuellung" && p[i - 1].art !== "auffuellung") {
        let j = i; while (p[j].art === "auffuellung") j++;
        assert(p[j].x_mm - p[i - 1].x_mm > AUSGLEICH_MAX_ABSTAND,
          `L=${n * GRID} ${bl}: unnoetige Auffuellung ${p[i - 1].x_mm}..${p[j].x_mm}`);
      }
    }
    for (const q of p) {
      assert(q.x_mm >= AUSGLEICH_ACHSMASS && q.x_mm <= n * GRID - AUSGLEICH_ACHSMASS, "Blechrand " + q.x_mm);
      assert(Math.min(...ax.map(a => Math.abs(a - q.x_mm))) >= AUSGLEICH_ACHSMASS, "Spannachse " + q.x_mm);
    }
    // Ein 250er Blech zwischen zwei Stoessen hat keine Platte in der Mitte.
    for (const tl of w.base_plate.teile) if (tl.raster_mm === 250)
      assert(!p.some(q => q.x_mm > tl.x0_mm + 25 && q.x_mm < tl.x0_mm + 225), `Platte im 250er Blech (L=${n * GRID})`);
  }
  const r = buildReference("ref2_wand_tuer").ausgleichspunkte.map(p => p.x_mm);
  assert(r.join() === "25,375,535,750,1035,1360,1660,1975", r.join());   // 5 mm, Felix 18.12.
});

// ---------------------------------------------------------------------------
// [G-22]/[V-13]/[A-34] Deckenanschluss und Durchbrueche (Felix Bauroth 02.12.2026). Nachgebaute
// Testwaende (keine Kundendaten): 24 Felder x 2000 mm (10 Lagen), Durchbrueche oben offen in den
// Lagen 9–10 (l0 = 8, l1 = 10). Jeder Fall laeuft zusaetzlich gegen das ECHTE Python-Orakel.
// ---------------------------------------------------------------------------
const PY_ORAKEL_DB = `
import json, sys
sys.path.insert(0, ${JSON.stringify(PYDIR)})
from sembla_core import build_wall, Opening
a = json.loads(sys.argv[1])
ops = [Opening(o["g0"], o["g1"], o["l0"], o["l1"], o.get("art", "tuer")) for o in a.get("openings", [])]
print(json.dumps(build_wall(a["name"], a["length_mm"], a["height_mm"], ops, None,
                            a.get("prestress"), a.get("steps", []), a.get("interlocks"))))
`;
/** Testwand mit Durchbruechen [g0, g1, l0, l1] (art waehlbar) — JS und Python im Gleichschritt. */
function dbWand(ops, { art = "durchbruch", prestress = null, interlocks = null, name = "db" } = {}) {
  const openings = ops.map(([g0, g1, l0, l1]) => ({ g0, g1, l0, l1, art }));
  const js = buildWall(name, 24 * GRID, 2000, openings.map(o => new Opening(o.g0, o.g1, o.l0, o.l1, o.art)),
    null, prestress, [], interlocks);
  const py = JSON.parse(execFileSync("python3", ["-c", PY_ORAKEL_DB, JSON.stringify({ name,
    length_mm: 24 * GRID, height_mm: 2000, openings, prestress, interlocks })], { encoding: "utf8" }));
  deepEqual(js, py, "py");
  return js;
}
const achsen = (w) => w.tension_columns.map(c => c.k);
/** Achsen samt Segmentgrenzen und Ankern — OHNE Stueckelung. Unter einem Durchbruch wird seit
 *  07.12.2026 mit Spannstueck zerlegt ([Z-6]/[Z-9]); Achslage und Segmente bleiben dabei die
 *  einer gleich grossen Fensteroeffnung. */
const achsBild = (w) => w.tension_columns.map(c => ({ k: c.k, durchgehend: c.durchgehend,
  segments: c.segments.map(sg => [sg.z0_mm, sg.z1_mm, sg.anker_unten, sg.anker_oben]) }));
const dcPunkte = (w) => w.deckenanschlusspunkte.map(p => p.k);
const A_DB = [6, 9, 8, 10];

t("[G-22] Steg 2 Felder zwischen oben offenen Durchbruechen: unbaubar (nicht quittierbar)", () => {
  const w = dbWand([A_DB, [11, 14, 8, 10]]);
  assert(w.validation.buildable === false, "buildable");
  assert(w.validation.invalid_segments.length === 0, "kein [G-6]-Befund");
  deepEqual(w.validation.durchbruch_stege, [{ grund: "zwei_felder", g0: 9, g1: 11, breite_grid: 2,
    links: { g0: 6, g1: 9, l0: 8, l1: 10 }, rechts: { g0: 11, g1: 14, l0: 8, l1: 10 }, unbaubar: true }]);
});
t("[G-22] i2 zwischen Durchbruch und Wandende bleibt erlaubt", () => {
  const w = buildWall("db", 24 * GRID, 2000, [new Opening(2, 5, 8, 10, "durchbruch")]);
  assert(w.validation.buildable && !("durchbruch_stege" in w.validation), "Randsteg");
});
t("[V-13] Steg 3 Felder: genau eine Achse mittig, keine Randachse, Deckenanschluss darauf", () => {
  const w = dbWand([A_DB, [12, 15, 8, 10]]);
  const imSteg = achsen(w).filter(k => k >= 9 && k < 12);
  deepEqual(imSteg, [10]);
  assert(!("durchbruch_stege" in w.validation) && w.validation.buildable, "kein Befund");
  assert(w.validation.ungehaltene_steine.length === 0 && w.validation.tension_span_ok, "[V-2]/[V-4]");
  // [A-26] 2026-12-06: gleichmaessig verteilt (vorher [1, 10, 18, 22]); 10 bleibt im Steg.
  // [V-15]/[V-16] 11.12.2026: Achsen 0,2,4,… (keine Nachbarachsen) — Anschluesse 2/10/16/22.
  deepEqual(dcPunkte(w), [2, 10, 16, 22]);
});
t("[V-13] Steg 3 Felder, [V-4] verlangt weitere Achse => regulaer + Hinweis", () => {
  const w = dbWand([A_DB, [12, 15, 8, 10]], { prestress: { max_span_grid: 1 } });
  deepEqual(achsen(w).filter(k => k >= 9 && k < 12), [9, 10, 11]);
  deepEqual(w.validation.durchbruch_stege.map(b => b.grund + "/" + b.ursache), ["drei_felder_regulaer/weitere_achse"]);
});
t("[V-13] Steg 3 Felder mit Verzahnung (nicht genau ein i3) => regulaer + Hinweis", () => {
  const w = dbWand([A_DB, [12, 15, 8, 10]], { interlocks: [{ g0: 10, g1: 11, start_parity: 0 }] });
  deepEqual(w.validation.durchbruch_stege.map(b => b.grund + "/" + b.ursache), ["drei_felder_regulaer/kein_i3"]);
});
t("[G-22] Steg 4 Felder: Baubarkeitsfehler wie bisher ([G-6]), kein eigener Befund", () => {
  const w = dbWand([A_DB, [13, 16, 8, 10]]);
  assert(!w.validation.buildable && w.validation.invalid_segments.some(s => s.breite_grid === 4), "[G-6]");
  assert(!("durchbruch_stege" in w.validation), "kein [G-22]-Befund");
});
t("[G-22] Steg 5 Felder: Pruefhinweis, Achsen regulaer (seit [V-16] ohne Kantenachsen)", () => {
  const w = dbWand([A_DB, [14, 17, 8, 10]]);
  deepEqual(w.validation.durchbruch_stege.map(b => b.grund), ["fuenf_felder"]);
  assert(w.validation.buildable, "baubar");
  // [V-16] (11.12.2026): am oben offenen Durchbruch keine [V-8]-Kantenachse mehr — anders als am Fenster.
  deepEqual(achsen(w), [0, 2, 4, 7, 10, 12, 15, 18, 20, 22]);
  assert(!("achsen_nebeneinander" in w.validation), "[V-15]");
});
t("[G-22] versetzte Unterkante: regulaer + Pruefhinweis", () => {
  const w = dbWand([A_DB, [12, 15, 9, 10]]);
  deepEqual(w.validation.durchbruch_stege.map(b => b.grund), ["versetzt"]);
  // [V-16] (11.12.2026): regulaer heisst seither ohne Kantenachsen am oben offenen Durchbruch.
  deepEqual(achsen(w), [0, 2, 4, 6, 8, 10, 13, 16, 18, 20, 22]);
});
t("[G-22] Durchbruch mit Sturz (Steine darueber): bisherige Regeln + Hinweis „nicht oben offen“", () => {
  const w = dbWand([[6, 9, 6, 8]]);
  deepEqual(w.validation.durchbruch_nicht_oben_offen, [{ g0: 6, g1: 9, l0: 6, l1: 8 }]);
  const f = dbWand([[6, 9, 6, 8]], { art: "fenster" });
  deepEqual(w.tension_columns, f.tension_columns);
  deepEqual(w.deckenanschlusspunkte, f.deckenanschlusspunkte);
});
t("[A-34] breiter Durchbruch: keine Achse darunter, Anschluss an beiden Kanten, Luecke benannt", () => {
  const w = dbWand([[6, 16, 8, 10]]);
  // [A-34] K4 (11.12.2026): kein Anschluss im Feld direkt an der Kante (5, 16) — die naechste
  // zulaessige Achse traegt ihn, die Luecke wird benannt.
  deepEqual(dcPunkte(w), [2, 4, 17, 22]);
  deepEqual(w.validation.deckenanschluss_luecken, [{ von_k: 4, bis_k: 17, abstand_mm: 1625,
    durchbruch: [{ g0: 6, g1: 16, l0: 8, l1: 10 }] }]);
  // Die Achse unter dem Durchbruch endet mit Spannplatte (Wandabschluss).
  const unter = w.tension_columns.find(c => c.k === 8);
  assert(unter && unter.segments.at(-1).anker_oben === "spannplatte", "Wandabschluss");
});
t("[A-34] 1125 mm ueber den Durchbruch hinweg (Achsen darunter zaehlen nicht)", () => {
  const w = dbWand([[9, 13, 8, 10]]);
  const P = dcPunkte(w);
  assert(P.every(k => k < 9 || k >= 13), "kein Anschluss unter dem Durchbruch: " + P);
  for (let i = 1; i < P.length; i++) assert((P[i] - P[i - 1]) * GRID <= 1125, "Abstand " + P);
});
t("[A-34]/[A-27] manueller Deckenanschluss unter Durchbruch: Punkt bleibt, benannt", () => {
  // Achsen seit [V-15] 0,2,4,6,8,11,… — der Override nimmt vorhandene Achsen.
  const w = dbWand([[6, 16, 8, 10]], { prestress: { deckenanschluss_grid: [2, 8, 22] } });
  deepEqual(dcPunkte(w), [2, 8, 22]);
  deepEqual(w.validation.deckenanschluss_durchbruch.map(b => b.grund + ":" + (b.k ?? b.von_k + "-" + b.bis_k)),
    ["unter_durchbruch:8", "abstand:2-22"]);
});
t("[A-34] K4 manueller Deckenanschluss direkt neben dem Durchbruch: Punkt bleibt, benannt", () => {
  // Manuelle Achsen ([V-9]) mit einer Achse im Kantenfeld 13 des Durchbruchs [9,13).
  const w = dbWand([[9, 13, 8, 10]], { prestress: { columns_grid: [1, 4, 7, 10, 13, 16, 19, 22],
    deckenanschluss_grid: [1, 13, 22] } });
  deepEqual(dcPunkte(w), [1, 13, 22]);
  deepEqual(w.validation.deckenanschluss_durchbruch.map(b => b.grund + ":" + (b.k ?? b.von_k + "-" + b.bis_k)),
    ["neben_durchbruch:13", "abstand:1-22"]);
  assert(!("deckenanschluss_luecken" in w.validation), "Override ohne Auto-Luecke");
});
t("[A-34] Tuer/Fenster oben offen: unveraendert (Achse darunter bleibt Kandidat, keine neuen Schluessel)", () => {
  for (const art of ["tuer", "fenster"]) {
    const w = dbWand([[6, 16, 8, 10]], { art });
    deepEqual(dcPunkte(w), [1, 8, 14, 22]);   // [A-26] 2026-12-06 gleichmaessig (vorher 16)
    for (const k of ["durchbruch_stege", "durchbruch_nicht_oben_offen", "deckenanschluss_durchbruch"])
      assert(!(k in w.validation), art + ": " + k);
  }
});

// ---- Korrekturrunde 2 (Felix Bauroth 11.12.2026): [V-15] keine Nachbarachsen, [V-16] i3 am
// oben offenen Durchbruch, [V-7] entfallen, [A-34] K4 kein Anschluss im Kantenfeld ----
t("[V-15] keine Nachbarachse ohne Hinweis; [V-2]/[V-4]/[V-12] bleiben (Sweep, auch Staffel/Verzahnung)", () => {
  let paare = 0, waende = 0;
  for (let N = 3; N <= 40; N++) for (const H of [400, 1400, 2600]) {
    const varianten = [{}, { steps: [{ x0_mm: Math.floor(N / 2) * GRID, x1_mm: N * GRID, height_mm: H - 400 }] },
      { il: [{ g0: 0, g1: 1, start_parity: 0 }] }];
    for (const v of varianten) {
      if (v.steps && H < 1400) continue;
      const w = buildWall("s", N * GRID, H, [], null, null, v.steps || [], v.il || null);
      waende++;
      const ks = w.tension_columns.map(c => c.k);
      assert(!w.validation.ungehaltene_steine.length && w.validation.tension_span_ok, `[V-2]/[V-4] N=${N}`);
      const nb = new Set((w.validation.achsen_nebeneinander || []).map(x => x.k.join(",")));
      const zelle = new Map(); let i2Stapel = true;
      for (const c of w.courses) for (const st of c.stones) for (let k = st.x0 / GRID; k < st.x1 / GRID; k++) {
        if (st.type !== "i2" || (zelle.has(k) && zelle.get(k) !== st.x0)) i2Stapel = false;
        zelle.set(k, st.x0);
      }
      if (i2Stapel) continue;   // [V-11]: zwei Achsen je i2 bleiben
      for (let j = 1; j < ks.length; j++) if (ks[j] - ks[j - 1] === 1) {
        paare++;
        assert(nb.has(ks[j - 1] + "," + ks[j]), `N=${N} H=${H}: Nachbarpaar ohne Hinweis ${ks}`);
      }
    }
  }
  assert(paare * 20 < waende, `zu viele Nachbarpaare: ${paare} in ${waende} Waenden`);
});
t("[V-15] i2-Stapel bleibt in beiden Kammern, ohne Hinweis", () => {
  const w = buildWall("s", 2 * GRID, 2600);
  deepEqual(achsen(w), [0, 1]);
  assert(!("achsen_nebeneinander" in w.validation), "kein Hinweis");
});
t("[V-7] entfallen: an der Stufe keine Zusatzachsen beidseitig der Kante", () => {
  const w = buildWall("st", 8 * GRID, 1400, [], null, null, [{ x0_mm: 3 * GRID, x1_mm: 8 * GRID, height_mm: 800 }]);
  deepEqual(achsen(w), [1, 4, 6]);
});
t("[V-16] i3 neben dem oben offenen Durchbruch mittig; 750 mm => beide mittig, 1125 mm gehalten", () => {
  const w = dbWand([[9, 15, 8, 10]]);
  const ks = achsen(w);
  assert(!ks.includes(8) && !ks.includes(15), "keine Kantenachse: " + ks);
  // die i3 an der Kante (in einer Lage des Durchbruchs) tragen ihre Mitte bzw. Feld 1+3 symmetrisch
  for (const li of [8, 9]) for (const st of w.courses[li].stones) {
    if (st.type !== "i3") continue;
    const a = st.x0 / GRID;
    if (st.x1 / GRID !== 9 && a !== 15) continue;
    assert(ks.includes(a + 1) && !ks.includes(a) && !ks.includes(a + 2), `i3 [${a},${a + 3}) mittig: ${ks}`);
  }
  const P = dcPunkte(w);
  for (let i = 1; i < P.length; i++) assert((P[i] - P[i - 1]) * GRID <= 1125, "1125 mm: " + P);
  assert(!("deckenanschluss_luecken" in w.validation), "keine Luecke");
});
t("[A-34] K4: im Auto-Pfad nie ein Deckenanschluss im Feld direkt an der Kante", () => {
  for (const g0 of [3, 4, 5, 6, 7]) for (const b of [1, 2, 3, 4, 5, 6]) {
    const w = buildWall("k4", 20 * GRID, 2000, [new Opening(g0, g0 + b, 8, 10, "durchbruch")]);
    for (const p of w.deckenanschlusspunkte) assert(p.k !== g0 - 1 && p.k !== g0 + b, `g0=${g0} b=${b}: ${p.k}`);
  }
});
t("[V-17] i2 an der Kante wird normal gespannt, wenn die 1125 mm halten", () => {
  const w = buildWall("v17n", 12 * GRID, 800, [new Opening(4, 6, 3, 4, "durchbruch")]);
  assert(w.courses[3].stones.some(s => s.type === "i2" && s.x1 / GRID === 4), "i2 links an der Kante");
  deepEqual(achsen(w), [1, 3, 6, 8, 10]);   // Achse im Kantenfeld 3 bleibt (kein Verlegen ohne Not)
  deepEqual(dcPunkte(w), [1, 10]);
  assert(!("deckenanschluss_luecken" in w.validation), "keine Luecke");
});
t("[V-17] 750 mm mit i2 an der Kante: i2 in Feld 2, Deckenanschluss dort, 1125 mm gehalten", () => {
  const w = buildWall("v17", 14 * GRID, 800, [new Opening(4, 10, 3, 4, "durchbruch")]);
  assert(w.courses[3].stones.some(s => s.type === "i2" && s.x0 / GRID === 2 && s.x1 / GRID === 4), "i2 [2,4)");
  const ks = achsen(w);
  assert(ks.includes(2) && !ks.includes(3), "Feld 2 statt Kantenfeld: " + ks);
  deepEqual(dcPunkte(w), [2, 11]);
  assert(!("deckenanschluss_luecken" in w.validation), "keine Luecke");
  assert(!("achsen_nebeneinander" in w.validation), "keine Nachbarachsen");
});
t("[V-17] Sweep: ein oben offener Durchbruch bis 750 mm laesst keine Luecke ueber ihn", () => {
  let n = 0;
  for (const N of [12, 14, 16, 18, 20, 24]) for (const L of [4, 7]) for (const g0 of [3, 4, 5, 6])
    for (const b of [1, 2, 3, 4, 5, 6]) for (const t of [1, 2, 3]) {
      if (g0 + b + 3 > N) continue;
      const w = buildWall("sw", N * GRID, L * 200, [new Opening(g0, g0 + b, L - t, L, "durchbruch")]);
      n++;
      assert(!(w.validation.deckenanschluss_luecken || []).some(l => l.durchbruch), `N=${N} L=${L} g0=${g0} b=${b} t=${t}`);
      assert(!w.validation.ungehaltene_steine.length && w.validation.tension_span_ok, "[V-2]/[V-4]");
    }
  assert(n > 500, "Sweep zu klein: " + n);
});
t("[V-17] nicht loesbar (Feld 2 gaebe Nachbarachsen): Verteilung bleibt, Luecke benannt", () => {
  const w = buildWall("v17x", 24 * GRID, 1400, [new Opening(3, 9, 5, 7, "durchbruch"), new Opening(15, 21, 5, 7, "durchbruch")]);
  assert(!("achsen_nebeneinander" in w.validation), "keine Nachbarachsen erzeugt");
  assert((w.validation.deckenanschluss_luecken || []).some(l => l.durchbruch), "Luecke benannt");
});

console.log(`\n${pass} ok, ${fail} fail`);
process.exit(fail ? 1 : 0);
