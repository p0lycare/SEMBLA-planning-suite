// Logik-Test der Wandnummerierung nach Lage `docs/shared/sembla-wandnummern.js` (Felix Bauroth/
// Tibor 13.12.2026): Wandzüge aus der Lage, Start links oben, Uhrzeigersinn, T-Stoß (erst Zug zu
// Ende, dann Abzweige), unverbundene Züge oben → unten / links → rechts, keine Lücken; dazu die
// Anwendung je Geschoss in der Projektmappe (Zähler je Geschoss, Geschosswechsel).
// Nachgebaute Grundrisse, keine Kundendaten.
//
// Aufruf:  node tests/module/test-wandnummern.mjs

const WN = await import("../../docs/shared/sembla-wandnummern.js");
const M = await import("../../docs/shared/sembla-projektmappe.js");

let pass = 0, fail = 0;
const t = (n, c) => { if (c) { pass++; } else { fail++; console.log("FAIL  " + n); } };

/** Wand mit Kennung, Achse, Anfang (mm) und Länge (mm, Vielfaches von 125). */
const W = (id, r, x, y, L, nr) => ({ id, nr: nr ?? null,
  lage: { start_mm: { x, y }, richtung: r, laenge_grid: L / 125 } });
const folge = (waende) => WN.autoReihenfolge(waende).reihenfolge.join(",");
/** Alle Permutationen (kleine Listen) — die Reihenfolge darf nicht von der Eingabe abhängen. */
const perms = (a) => a.length <= 1 ? [a] : a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map((p) => [x, ...p]));
const stabil = (waende, erwartet) => perms(waende).every((p) => folge(p) === erwartet);

// --- L-Fall ---------------------------------------------------------------
{
  // ┐ : oben von links nach rechts, rechts nach unten (stumpf unter dem Ende, außenbündig).
  const oben = W("oben", "x", 0, 0, 4000), rechts = W("rechts", "y", 3937.5, 62.5, 3000);
  t("L ┐: Start am Ende links oben, dann um die Ecke", folge([rechts, oben]) === "oben,rechts");
  t("L ┐: unabhängig von der Eingabereihenfolge", stabil([rechts, oben], "oben,rechts"));
  // └ : links nach unten, unten nach rechts — Start links oben (freies Ende oben).
  const links = W("links", "y", 0, 0, 3000), unten = W("unten", "x", 62.5, 2937.5, 4000);
  t("L └: Start am oberen freien Ende", stabil([unten, links], "links,unten"));
  // verzahnte Ecke (Rechtecke überlappen) und Achsen, die sich im Punkt treffen
  t("L verzahnt: überlappende Ecke verbindet", stabil([W("b", "y", 3937.5, -62.5, 3000), W("a", "x", 0, 0, 4000)], "a,b"));
  t("L Achspunkt: Achsen treffen sich im Eckpunkt", stabil([W("b", "y", 4000, 0, 3000), W("a", "x", 0, 0, 4000)], "a,b"));
  t("L mit Fuge (15 mm Luft) verbindet noch", stabil([W("b", "y", 3937.5, 77.5, 3000), W("a", "x", 0, 0, 4000)], "a,b"));
  t("L mit 50 mm Luft verbindet NICHT (zwei Züge, oben→unten)",
    WN.autoReihenfolge([W("b", "y", 3937.5, 112.5, 3000), W("a", "x", 0, 0, 4000)]).zuege.length === 2);
}

// --- U-Fall ---------------------------------------------------------------
{
  // ⊓ offen nach unten: freie Enden unten links/rechts — Start unten links, also im Uhrzeigersinn.
  const l = W("l", "y", 0, 0, 3000), o = W("o", "x", 0, 0, 4000), r = W("r", "y", 4000, 0, 3000);
  t("U ⊓: links hoch, oben, rechts runter", stabil([r, o, l], "l,o,r"));
  // ⊔ offen nach oben: Start am Ende links oben.
  const l2 = W("l", "y", 0, 0, 3000), u2 = W("u", "x", 0, 3000, 4000), r2 = W("r", "y", 4000, 0, 3000);
  t("U ⊔: Start oben links, dann unten, dann rechts", stabil([u2, r2, l2], "l,u,r"));
  const z = WN.autoReihenfolge([u2, r2, l2]);
  t("U ⊔: ein offener Zug", z.zuege.length === 1 && z.zuege[0].ring === false);
}

// --- Geschlossener Zug (Raum): Uhrzeigersinn ab der Ecke links oben ---------
{
  const o = W("o", "x", 0, 0, 5000), r = W("r", "y", 5000, 0, 4000),
    u = W("u", "x", 0, 4000, 5000), l = W("l", "y", 0, 0, 4000);
  t("Raum: oben, rechts, unten, links (Uhrzeigersinn, y nach unten)", stabil([u, l, r, o], "o,r,u,l"));
  t("Raum: als Ring erkannt", WN.autoReihenfolge([u, l, r, o]).zuege[0].ring === true);
  // Raum aus abgesetzten Wänden (stumpf, außenbündig) und mit unterteilter Oberkante.
  const o1 = W("o1", "x", 0, 0, 2500), o2 = W("o2", "x", 2500, 0, 2500),
    r3 = W("r", "y", 4937.5, 62.5, 3875), u3 = W("u", "x", 0, 4000, 5000), l3 = W("l", "y", 62.5, 62.5, 3875);
  t("Raum mit geteilter Oberkante: o1, o2 (gerade Fortsetzung), rechts, unten, links",
    stabil([u3, o2, l3, r3, o1], "o1,o2,r,u,l"));
}

// --- T-Fall ---------------------------------------------------------------
{
  // Zug ┐ (oben + rechts) mit Abzweig aus der Mitte der Oberwand: erst der Zug, dann der Abzweig.
  const o = W("o", "x", 0, 0, 6000), r = W("r", "y", 5937.5, 62.5, 3000), a = W("a", "y", 3000, 62.5, 2000);
  t("T: erst den Zug zu Ende, dann den Abzweig", stabil([a, r, o], "o,r,a"));
  // Zwei Abzweige in Abgangsreihenfolge; der erste hat selbst einen Abzweig (zuerst zu Ende).
  const lang = W("lang", "x", 0, 0, 8000), a1 = W("a1", "y", 2000, 62.5, 2000),
    a2 = W("a2", "y", 6000, 62.5, 2000), a11 = W("a11", "x", 2062.5, 1000, 1000);
  t("T: Abzweige in Abgangsreihenfolge, Unterabzweig direkt nach seinem Abzweig",
    stabil([a2, a11, a1, lang], "lang,a1,a11,a2"));
  // Abgangsreihenfolge folgt der Zählrichtung: Zug ⊓ (links hoch, oben, rechts runter).
  const l = W("l", "y", 0, 0, 3000), ob = W("ob", "x", 0, 0, 6000), re = W("re", "y", 6000, 0, 3000),
    tl = W("tl", "x", 62.5, 1500, 1000), tm = W("tm", "y", 3000, 62.5, 1000), tr = W("tr", "x", 4937.5, 2000, 1000);
  t("T: Abzweige links, oben, rechts in Zählrichtung des Zugs",
    folge([tr, tm, tl, re, ob, l]) === "l,ob,re,tl,tm,tr");
  // T aus drei Wandenden: die gleichachsigen bilden den Zug, das dritte Ende ist Abzweig.
  const A = W("A", "x", 0, 0, 2000), B = W("B", "x", 2000, 0, 2000), C = W("C", "y", 2000, 0, 2000);
  t("T aus drei Enden: gerade Linie zuerst, dann der Abzweig", stabil([C, B, A], "A,B,C"));
  // Kreuzung (Mitte–Mitte) verbindet nicht.
  const k = WN.autoReihenfolge([W("h", "x", 0, 1000, 4000), W("v", "y", 2000, 0, 3000)]);
  t("Kreuzung: zwei getrennte Züge", k.zuege.length === 2 && k.reihenfolge.join() === "v,h");
}

// --- Unverbundene Wände ----------------------------------------------------
{
  const o = W("o", "x", 0, 0, 5000), r = W("r", "y", 5000, 0, 4000),
    u = W("u", "x", 0, 4000, 5000), l = W("l", "y", 0, 0, 4000);
  const innen = W("innen", "x", 1000, 1500, 1000);         // freistehende Innenwand
  const rechtsDraussen = W("draussen", "y", 6000, 500, 1000);
  t("unverbundene Innenwand nach dem Raum; Züge oben→unten, links→rechts",
    stabil([innen, u, rechtsDraussen, l, r, o], "o,r,u,l,draussen,innen"));
  // parallel nebeneinander (Doppelwand) verbindet nicht
  const p = WN.autoReihenfolge([W("p2", "x", 0, 125, 2000), W("p1", "x", 0, 0, 2000)]);
  t("parallel nebeneinander: zwei Züge, oben zuerst", p.zuege.length === 2 && p.reihenfolge.join() === "p1,p2");
  // gleich hoch: links vor rechts
  t("gleiche Höhe: links vor rechts", folge([W("b", "x", 3000, 0, 1000), W("a", "x", 0, 0, 1000)]) === "a,b");
}

// --- Unverortete Wände und Lücken -----------------------------------------
{
  const ws = [W("x", "x", 0, 0, 1000, 7), { id: "frei2", nr: 9, lage: null }, { id: "frei1", nr: 3, lage: null },
    W("y", "x", 0, 2000, 1000, 1)];
  const r = WN.autoReihenfolge(ws);
  t("unverortete Wände am Ende, nach alter Nummer", r.reihenfolge.join() === "x,y,frei1,frei2"
    && r.unverortet.join() === "frei1,frei2");
  const gs = { waende: ws, bemassungen: [], ursprung_mm: { x: 0, y: 0 } };
  const n = WN.autoNummern(gs);
  t("autoNummern: 1…n ohne Lücke, alt mitgeführt",
    n.map((v) => `${v.id}:${v.alt}>${v.neu}`).join() === "x:7>1,y:1>2,frei1:3>3,frei2:9>4");
  const b = WN.nummernBefund(gs);
  t("Befund: Lücken benannt, abweichend", b.luecken.join() === "2,4,5,6,8" && b.abweichend && !b.fortlaufend);
  const ok = { waende: [W("x", "x", 0, 0, 1000, 1), W("y", "x", 0, 2000, 1000, 2)], bemassungen: [] };
  const b2 = WN.nummernBefund(ok);
  t("Befund: fortlaufend, keine Lücken", b2.fortlaufend && !b2.luecken.length && b2.aenderungen === 0);
  const b3 = WN.nummernBefund({ waende: [W("x", "x", 0, 0, 1000, 2), W("y", "x", 0, 2000, 1000, 1)], bemassungen: [] });
  t("Befund: ohne Lücke, aber Reihenfolge abweichend", !b3.luecken.length && b3.abweichend);
}

// --- Löserposition statt gespeicherter Lage --------------------------------
{
  // Wand b steht gespeichert weit weg, die Bemaßung setzt sie an das Ende von a.
  const ws = [W("b", "y", 9000, 9000, 2000), W("a", "x", 0, 0, 4000)];
  const r = WN.autoReihenfolge(ws, { a: { x: 0, y: 0 }, b: { x: 4000, y: 0 } });
  t("Positionen des Lösers gelten (ein Zug a,b)", r.zuege.length === 1 && r.reihenfolge.join() === "a,b");
}

// --- Projektmappe: Nummern je Geschoss, Geschosswechsel ---------------------
{
  let m = M.leereMappe("Test", { geschoss: "Erdgeschoss", kuerzel: "EG" });
  const geb = m.gebaeude[0].id, eg = m.gebaeude[0].geschosse[0].id;
  const r = M.fuegeGeschossHinzu(m, geb, "Obergeschoss", 3000, "OG"); m = r.mappe; const og = r.id;
  const wand = (id, gsId, lage) => { m = M.setzeWand(m, gsId, { id, lage }); };
  wand("e-u", eg, W("", "x", 0, 4000, 5000).lage);
  wand("e-o", eg, W("", "x", 0, 0, 5000).lage);
  wand("o-2", og, W("", "x", 0, 3000, 2000).lage);
  wand("o-1", og, W("", "x", 0, 0, 2000).lage);
  const nr = (id) => M.findeWand(m, id).wand.nr, nm = (id) => M.findeWand(m, id).wand.name;
  t("jedes Geschoss beginnt bei 01 (Zähler je Geschoss)",
    nr("e-u") === 1 && nr("e-o") === 2 && nr("o-2") === 1 && nr("o-1") === 2
    && nm("o-2") === "Wand_OG-01" && nm("e-u") === "Wand_EG-01");
  t("naechsteWandNr je Geschoss", M.naechsteWandNr(m, eg) === 3 && M.naechsteWandNr(m, og) === 3);
  t("gleiche Nummer in zwei Geschossen ist gültig", M.validiereMappe(m).length === 0);
  const neu = M.nummeriereGeschossNeu(m, og);
  t("Neu nummerieren nur im gewählten Geschoss, Name zieht mit",
    M.findeWand(neu, "o-1").wand.nr === 1 && M.findeWand(neu, "o-1").wand.name === "Wand_OG-01"
    && M.findeWand(neu, "o-2").wand.nr === 2 && M.findeWand(neu, "e-u").wand.nr === 1
    && M.findeGeschoss(neu, og).geschoss.wand_nr_max === 2);
  // Geschosswechsel: die Wand bekommt im neuen Geschoss die nächste Nummer, nichts rückt nach.
  const v = M.setzeWand(neu, eg, { id: "o-1" });
  t("Geschosswechsel: nächste Nummer im Zielgeschoss, im Quellgeschoss rückt nichts nach",
    M.findeWand(v, "o-1").wand.nr === 3 && M.findeWand(v, "o-1").wand.name === "Wand_EG-03"
    && M.findeWand(v, "o-2").wand.nr === 2 && M.findeGeschoss(v, og).geschoss.wand_nr_max === 2);
}

console.log(`test-wandnummern: ${pass} ok, ${fail} fehlgeschlagen`);
if (fail) process.exit(1);
