// Logik-Test der Durchbruch-Grenzwerte ([G-20], docs/shared/sembla-durchbruch.js, Felix Bauroth
// 01.12.2026) und ihrer Prüfhinweise ([P-25], sembla-pruefhinweise.js).
//
// Geprüft wird:
//   * Grenzwerte genau zulässig, darüber/darunter Verstoß: Randabstand 3 Felder (Wandanfang und
//     Wandende), Abstand zweier Durchbrüche 3 Felder, Breite 6 Felder, Höhe 2 Lagen;
//   * der Abstand gilt unabhängig von der Lage (übereinander, versetzt; Überlappung = Verstoß);
//   * Türen/Fenster zählen nicht; kein Mindestabstand zu Wandfuß/-kopf;
//   * je Verstoß ein eigener, einzeln quittierbarer Prüfhinweis; derselbe Befund samt Vermerk
//     ist aus dem GESPEICHERTEN Wandelement lesbar (Geschossplan) — auch nach JSON-Rundreise;
//   * CON.zustand: offener Hinweis ⇒ „fehler“.
//
// Synthetische Wände, keine Kundendaten. Aufruf:  node tests/module/test-durchbruch.mjs

import { buildWall, Opening } from "../../docs/shared/sembla-core.js";
import * as DB from "../../docs/shared/sembla-durchbruch.js";
import * as PH from "../../docs/shared/sembla-pruefhinweise.js";
import * as CON from "../../docs/shared/sembla-constraints.js";

const checks = []; const ok = (n, c) => checks.push([n, !!c]);
const d = (g0, g1, l0, l1) => ({ g0, g1, l0, l1 });
const V = (liste, N = 20) => DB.durchbruchVerstoesse(liste, N);
// [G-22] (02.12.2026): Durchbrüche mit Steinen darüber tragen zusätzlich den Hinweis „nicht oben
// offen“ — die [G-20]-Prüfungen unten sehen deshalb nur die [G-20]-Hinweise.
const g20 = w => PH.durchbruchHinweise(w).filter(h => h.regel === "G-20");
const regeln = vs => vs.map(v => v.regel + (v.seite ? ":" + v.seite : "")).sort().join(",");

// ---------------------------------------------------------------- Randabstand (N = 20)
ok("Rand: g0 = 3 und N − g1 = 3 ⇒ zulässig", V([d(3, 5, 0, 1)], 8).length === 0);
ok("Rand: g0 = 2 ⇒ Verstoß am Wandanfang", regeln(V([d(2, 5, 0, 1)])) === "rand:anfang");
ok("Rand: g0 = 0 ⇒ Verstoß, ist = 0", V([d(0, 2, 0, 1)])[0].ist === 0);
ok("Rand: N − g1 = 2 ⇒ Verstoß am Wandende", regeln(V([d(14, 18, 0, 1)])) === "rand:ende");
ok("Rand: N − g1 = 3 ⇒ zulässig", V([d(14, 17, 0, 1)]).length === 0);
ok("Rand: kurze Wand, beide Seiten zu nah ⇒ zwei Verstöße", regeln(V([d(2, 4, 0, 1)], 6)) === "rand:anfang,rand:ende");
ok("Rand: kein Mindestabstand zu Wandfuß/-kopf (Lage 0 und oberste Lage)",
  V([d(5, 7, 0, 1), d(10, 12, 12, 14)], 20).length === 0);

// ---------------------------------------------------------------- Breite
ok("Breite: 6 Felder ⇒ zulässig", V([d(3, 9, 0, 1)]).length === 0);
ok("Breite: 7 Felder ⇒ Verstoß", regeln(V([d(3, 10, 0, 1)])) === "breite" && V([d(3, 10, 0, 1)])[0].ist === 7);

// ---------------------------------------------------------------- Höhe (in Lagen)
ok("Höhe: 2 Lagen ⇒ zulässig", V([d(5, 7, 4, 6)]).length === 0);
ok("Höhe: 3 Lagen ⇒ Verstoß", regeln(V([d(5, 7, 4, 7)])) === "hoehe" && V([d(5, 7, 4, 7)])[0].ist === 3);
ok("Höhe: 1 Lage ⇒ zulässig", V([d(5, 7, 4, 5)]).length === 0);

// ---------------------------------------------------------------- Abstand zweier Durchbrüche
ok("Abstand: 3 Felder lichter Abstand, gleiche Lage ⇒ zulässig", V([d(3, 5, 0, 1), d(8, 10, 0, 1)]).length === 0);
ok("Abstand: 2 Felder, gleiche Lage ⇒ Verstoß", regeln(V([d(3, 5, 0, 1), d(7, 9, 0, 1)])) === "abstand");
ok("Abstand: 2 Felder, VERSCHIEDENE Lagen (versetzt) ⇒ Verstoß",
  regeln(V([d(3, 5, 0, 1), d(7, 9, 6, 8)])) === "abstand" && V([d(3, 5, 0, 1), d(7, 9, 6, 8)])[0].ist === 2);
ok("Abstand: 3 Felder, verschiedene Lagen ⇒ zulässig", V([d(3, 5, 0, 1), d(8, 10, 6, 8)]).length === 0);
ok("Abstand: direkt übereinander (waagerecht deckungsgleich) ⇒ Verstoß, Überlappung negativ",
  (() => { const v = V([d(5, 7, 0, 1), d(5, 7, 3, 4)]); return regeln(v) === "abstand" && v[0].ist === -2; })());
ok("Abstand: teilweise waagerechte Überlappung, andere Lage ⇒ Verstoß",
  regeln(V([d(5, 8, 0, 1), d(7, 9, 4, 5)])) === "abstand");
ok("Abstand: aneinanderstoßend (0 Felder) ⇒ Verstoß", V([d(3, 5, 0, 1), d(5, 7, 2, 3)])[0].ist === 0);
ok("Abstand: Reihenfolge der Eingabe egal",
  regeln(V([d(7, 9, 6, 8), d(3, 5, 0, 1)])) === "abstand");
ok("Abstand: drei Durchbrüche ⇒ jedes zu nahe Paar einzeln, Grenzpaar (3 Felder) nicht",
  V([d(3, 4, 0, 1), d(5, 6, 0, 1), d(7, 8, 4, 5)]).filter(v => v.regel === "abstand")
    .map(v => v.durchbrueche.map(x => x.g0).join("/")).join(",") === "3/5,5/7");

// ---------------------------------------------------------------- aus dem Wandelement
{
  // 2500 mm = 20 Felder, 2600 mm = 13 Lagen. Tür und Fenster liegen absichtlich nah — sie zählen nicht.
  const w = buildWall("DB", 2500, 2600, [
    new Opening(0, 2, 0, 10, "tuer"), new Opening(17, 20, 5, 7, "fenster"),
    new Opening(4, 6, 3, 5, "durchbruch"), new Opening(10, 12, 8, 9, "durchbruch")]);
  const p = DB.durchbruchPruefung(w);
  ok("Wandelement: N aus N_grid", DB.feldanzahl(w) === 20);
  ok("Wandelement: nur art 'durchbruch' wird gezählt", p.durchbrueche.length === 2);
  ok("Wandelement: Türen/Fenster spielen keine Rolle ⇒ kein Verstoß", p.verstoesse.length === 0);
  ok("Prüfhinweise: ohne Verstoß kein Durchbruch-Hinweis", g20(w).length === 0);
}
{
  const w = buildWall("DB2", 2500, 2600, [
    new Opening(1, 3, 0, 1, "durchbruch"),        // Rand anfang (1 Feld)
    new Opening(5, 12, 4, 7, "durchbruch")]);     // Breite 7, Höhe 3, Abstand 2 zum ersten
  const hs = g20(w);
  ok("Hinweise: je Verstoß einer (Rand, Breite, Höhe, Abstand)", hs.length === 4
    && regeln(hs.map(h => h.daten)) === "abstand,breite,hoehe,rand:anfang");
  ok("Hinweise: Arten eindeutig", new Set(hs.map(h => h.art)).size === 4);
  ok("Hinweise: Regel G-20, alle offen", hs.every(h => h.regel === "G-20" && h.vermerk === null));
  ok("Hinweise: in pruefhinweise(w) enthalten", PH.pruefhinweise(w).filter(h => h.regel === "G-20").length === 4);
  ok("Hinweise: abdruckFuerArt = Fingerabdruck des Hinweises",
    hs.every(h => PH.abdruckFuerArt(w, h.art) === h.fingerabdruck));
  const t = hs.map(h => h.text).join("\n");
  ok("Wortlaut: Position + Rand mit Maß", /Durchbruch \[G-20\] Raster 1–3, Lage 1: Abstand zum Wandanfang 1 Feld \(125 mm\) — mindestens 3 Felder \(375 mm\)/.test(t));
  ok("Wortlaut: Breite mit Maß", /Raster 5–12, Lage 5–7: Breite 7 Felder \(875 mm\) — höchstens 6 Felder \(750 mm\)/.test(t));
  ok("Wortlaut: Höhe in Lagen", /Höhe 3 Lagen — höchstens 2 Lagen/.test(t));
  ok("Wortlaut: Abstand nennt beide Durchbrüche", /Durchbrüche \[G-20\] Raster 1–3, Lage 1 und Raster 5–12, Lage 5–7: waagerechter lichter Abstand 2 Felder \(250 mm\)/.test(t));

  // Quittieren: ein Vermerk erledigt genau EINEN Hinweis; gespeichert (JSON) gleich lesbar.
  const h0 = hs[0];
  const mit = { ...w, pruefvermerke: PH.setzeVermerk([], { art: h0.art, fingerabdruck: h0.fingerabdruck, kuerzel: "FB", datum: "2026-12-01" }) };
  const geladen = JSON.parse(JSON.stringify(mit));
  const hg = g20(geladen);
  ok("Vermerk: nach JSON-Rundreise genau dieser Hinweis geprüft, die übrigen offen",
    hg.find(h => h.art === h0.art).vermerk?.kuerzel === "FB" && hg.filter(h => !h.vermerk).length === 3);
  const alle = hs.reduce((l, h) => PH.setzeVermerk(l, { art: h.art, fingerabdruck: h.fingerabdruck, kuerzel: "FB", datum: "2026-12-01" }), []);
  ok("Vermerk: alle quittiert ⇒ kein offener Hinweis",
    g20({ ...w, pruefvermerke: alle }).every(h => h.vermerk));
  const w2 = buildWall("DB2", 2500, 2800, w.openings.map(o => new Opening(o.g0, o.g1, o.l0, o.l1, o.art)));
  ok("Vermerk: Wand geändert (Höhe) ⇒ Hinweise wieder offen",
    g20({ ...w2, pruefvermerke: alle }).every(h => !h.vermerk));
}

// ---------------------------------------------------------------- [G-22]/[A-34] (02.12.2026)
// Nachgebaute Wände 2500 mm (20 Felder) × 2000 mm (10 Lagen); oben offen = Lagen 9–10.
{
  const W = (ops, ps = null) => buildWall("G21", 2500, 2000, ops.map(o => new Opening(...o)), null, ps);
  const w2 = W([[3, 6, 8, 10, "durchbruch"], [8, 11, 8, 10, "durchbruch"]]);
  ok("[G-22] Steg 2: Baubarkeitsfehler, nicht als Hinweis", PH.durchbruchFehler(w2).length === 1
    && PH.durchbruchHinweise(w2).length === 0 && w2.validation.buildable === false);
  ok("[G-22] Steg 2: [G-20]-Abstand entfällt (keine Doppelmeldung)",
    DB.durchbruchPruefung(w2).verstoesse.every(v => v.regel !== "abstand"));
  const w2zu = W([[3, 6, 6, 8, "durchbruch"], [8, 11, 6, 8, "durchbruch"]]);
  ok("[G-22] Steg 2 mit Steinen darüber: [G-20]-Abstand bleibt, kein Fehler, „nicht oben offen“ je Durchbruch",
    DB.durchbruchPruefung(w2zu).verstoesse.some(v => v.regel === "abstand") && PH.durchbruchFehler(w2zu).length === 0
    && PH.durchbruchHinweise(w2zu).filter(h => h.art.startsWith("g22_nicht_oben_offen:")).length === 2);
  const w5 = W([[3, 6, 8, 10, "durchbruch"], [11, 14, 8, 10, "durchbruch"]]);
  const h5 = PH.durchbruchHinweise(w5);
  ok("[G-22] Steg 5: ein Hinweis mit eigener Art, Regel G-22, offen",
    h5.length === 1 && h5[0].art === "g22_steg_fuenf_felder:3-6-8-10+11-14-8-10" && h5[0].regel === "G-22" && !h5[0].vermerk);
  ok("[G-22] Steg 5: Wortlaut", /I2 am Durchbruch, Durchbruch verschieben/.test(h5[0].text));
  ok("[G-22] abdruckFuerArt = Fingerabdruck (g22_)", PH.abdruckFuerArt(w5, h5[0].art) === h5[0].fingerabdruck);
  const vm = PH.setzeVermerk([], { art: h5[0].art, fingerabdruck: h5[0].fingerabdruck, kuerzel: "FB", datum: "2026-12-02" });
  ok("[G-22] Steg 5 quittierbar (auch nach JSON-Rundreise)",
    PH.durchbruchHinweise(JSON.parse(JSON.stringify({ ...w5, pruefvermerke: vm })))[0].vermerk?.kuerzel === "FB");
  const wv = W([[3, 6, 8, 10, "durchbruch"], [9, 12, 9, 10, "durchbruch"]]);
  ok("[G-22] versetzte Unterkante: Hinweis „regulär gelöst“",
    PH.durchbruchHinweise(wv).some(h => h.art.startsWith("g22_steg_versetzt:") && /Unterkanten versetzt \(Lage 9 \/ Lage 10\)/.test(h.text)));
  // Achsen seit [V-15] (11.12.2026) 0,2,4,7,10,13,15,17,19 — der Override nimmt vorhandene Achsen.
  const wm = W([[6, 14, 8, 10, "durchbruch"]], { deckenanschluss_grid: [2, 10, 17] });
  const am = PH.pruefhinweise(wm).find(h => h.art === "a34_deckenanschluss_durchbruch");
  ok("[A-34] manueller Deckenanschluss unter Durchbruch: Prüfhinweis A-34 (Punkt bleibt)",
    am && am.regel === "A-34" && am.daten.some(b => b.grund === "unter_durchbruch" && b.k === 10)
    && wm.deckenanschlusspunkte.map(p => p.k).join() === "2,10,17");
  const wt = W([[3, 6, 8, 10, "fenster"], [8, 11, 8, 10, "tuer"]]);
  ok("[G-22] Tür/Fenster: keine [G-22]-Befunde", PH.durchbruchHinweise(wt).length === 0 && PH.durchbruchFehler(wt).length === 0);
}

// ---------------------------------------------------------------- Zustand im Geschossplan
{
  const erg = { bestimmt: { a: { x: true, y: true } }, fehlerhafteWaende: [] };
  ok("CON.zustand: ohne pruefOffen unverändert (bestimmt)", CON.zustand("a", erg, {}) === "bestimmt");
  ok("CON.zustand: pruefOffen ⇒ fehler", CON.zustand("a", erg, { pruefOffen: ["a"] }) === "fehler");
  ok("CON.zustand: pruefOffen als Set ⇒ fehler", CON.zustand("a", erg, { pruefOffen: new Set(["a"]) }) === "fehler");
  ok("CON.zustand: fehler hat Vorrang vor aktiv", CON.zustand("a", erg, { aktiv: "a", pruefOffen: ["a"] }) === "fehler");
  ok("CON.zustand: andere Wand offen ⇒ diese nicht rot", CON.zustand("a", erg, { pruefOffen: ["b"] }) === "bestimmt");
}

let fail = 0;
for (const [n, c] of checks) { console.log((c ? "  ok  " : "FAIL  ") + n); if (!c) fail++; }
console.log(`\n${checks.length - fail}/${checks.length} ok`);
process.exit(fail ? 1 : 0);
