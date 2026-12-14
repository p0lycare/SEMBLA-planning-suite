// Logik-Test der Wandenden-Kennzeichnung `docs/shared/sembla-anschluss.js` ([D-11], Felix
// Bauroth 06.12.2026): anschließendes Bauteil je Wandende, Nummer der anschließenden
// SEMBLA-Wand frisch aus dem Geschoss (verzahnt und stumpf), Kopplung mit der Fuge.
// Nachgebaute Wände, keine Kundendaten. Darstellung: Block „Wandenden“ in test-zeichnung.mjs
// und smoke_wp.mjs.
//
// Aufruf:  node tests/module/test-anschluss.mjs

const AN = await import("../../docs/shared/sembla-anschluss.js");
const ST = await import("../../docs/shared/storage.js");

let pass = 0, fail = 0;
const t = (n, c) => { if (c) { pass++; } else { fail++; console.log("FAIL  " + n); } };

// --- Normalisierer ---------------------------------------------------------
t("normAnschlussbauteile: fehlend/unbekannt -> null, gültige Werte bleiben",
  JSON.stringify(ST.normAnschlussbauteile(undefined)) === '{"links":null,"rechts":null}'
  && JSON.stringify(ST.normAnschlussbauteile({ links: "tuer", rechts: "quatsch" })) === '{"links":"tuer","rechts":null}'
  && ST.ANSCHLUSSBAUTEILE.join() === "rohbau,tuer,sembla,frei");

// --- Texte ohne Geschoss ---------------------------------------------------
const we = (x) => ({ length_mm: 2000, height_mm: 2400, ...x });
{
  const e = AN.anschlussEnden(we({}), null);
  t("Altbestand ohne Feld: keine Kennzeichnung", e.links === null && e.rechts === null);
  t("mitAnschlussEnden: ohne Kennzeichnung dasselbe Objekt", (() => { const w = we({}); return AN.mitAnschlussEnden(w, e) === w; })());
}
{
  const e = AN.anschlussEnden(we({ anschlussfugen: { links: "stoss", rechts: "brandschutz" },
    anschlussbauteile: { links: "rohbau", rechts: "tuer" } }), null);
  t("Fuge + Bauteil: „Fuge 7,5 mm · Rohbau“ / „BS-Fuge 15 mm F30 · Tür“",
    e.links.text === "Fuge 7,5 mm · Rohbau" && e.rechts.text === "BS-Fuge 15 mm F30 · Tür"
    && e.links.fuge === "stoss" && e.rechts.fuge === "brandschutz");
}
{
  const e = AN.anschlussEnden(we({ anschlussfugen: { links: "stoss" } }), null);
  t("nur Fuge gesetzt (Altbestand mit Fuge): Fugentext ohne Bauteil, anderes Ende leer",
    e.links.text === "Fuge 7,5 mm" && e.rechts === null);
}
{
  const e = AN.anschlussEnden(we({ anschlussbauteile: { links: "rohbau", rechts: "frei" },
    anschlussfugen: { rechts: "stoss" } }), null);
  t("K5 Rohbau ohne Fuge: „Rohbau“ (folgt der Eingabe); freies Ende: „freies Wandende“, Fuge ignoriert",
    e.links.text === "Rohbau" && e.links.bauteil === "rohbau" && e.links.fuge === null
    && e.rechts.text === "freies Wandende" && e.rechts.fuge === null);
}
{
  const e = AN.anschlussEnden(we({ anschlussbauteile: { links: "sembla" } }), null);
  t("SEMBLA-Wand ohne Geschoss: ohne Nummer, nummer_fehlt",
    e.links.text === "SEMBLA-Wand" && e.links.nummer_fehlt === true);
}
{
  const e = AN.anschlussEnden(we({ interlocks: [{ g0: 0, g1: 1, start_parity: 0 }],
    anschlussbauteile: { links: "rohbau" }, anschlussfugen: { links: "stoss" } }), null);
  t("verzahntes Ende: immer „verzahnt · SEMBLA-Wand“, gespeicherte Angaben wirkungslos",
    e.links.text === "verzahnt · SEMBLA-Wand" && e.links.verzahnt && e.links.fuge === null && e.links.nummer_fehlt);
}

// --- Geschoss: Ecke (verzahnt) und stumpfer Anschluss ----------------------
// A: x-Wand x[0…2000] y[1000…1125]; B: y-Wand x[0…125] y[1000…2000], Ecke verzahnt am
// Anfang beider Wände. C: x-Wand stumpf am rechten Ende von A, x[2000…3000] (Fuge 0).
// D: x-Wand x[3015…4000] — 15 mm Abstand zum rechten Ende von C (BS-Fuge).
const waende = [
  { id: "A", name: "Wand_EG-01", lage: { start_mm: { x: 0, y: 1062.5 }, richtung: "x", laenge_grid: 16 } },
  { id: "B", name: "Wand_EG-02", lage: { start_mm: { x: 62.5, y: 1000 }, richtung: "y", laenge_grid: 8 } },
  { id: "C", name: "Wand_EG-03", lage: { start_mm: { x: 2000, y: 1062.5 }, richtung: "x", laenge_grid: 8 } },
  { id: "D", name: "Wand_EG-04", lage: { start_mm: { x: 3015, y: 1062.5 }, richtung: "x", laenge_grid: 8 } },
];
const gs = { id: "g", waende, bemassungen: [] };
const elemente = {
  A: { id: "A", name: "Wand_EG-01", wandelement: { length_mm: 2000, interlocks: [{ g0: 0, g1: 1, start_parity: 0 }],
    anschlussbauteile: { rechts: "sembla" }, anschlussfugen: { rechts: "stoss" } } },
  B: { id: "B", name: "Wand_EG-02", wandelement: { length_mm: 1000, interlocks: [{ g0: 0, g1: 1, start_parity: 1 }] } },
  C: { id: "C", name: "Wand_EG-03", wandelement: { length_mm: 1000, anschlussbauteile: { links: "sembla", rechts: "sembla" },
    anschlussfugen: { rechts: "brandschutz" } } },
  D: { id: "D", name: "Wand_EG-04", wandelement: { length_mm: 1000 } },
};
const hole = (id) => elemente[id] || null;
const ort = (id) => ({ geschoss: gs, wand: waende.find((w) => w.id === id) });
{
  const nb = AN.nachbarWaende(ort("A"), "A", hole);
  t("Nachbarn A: links verzahnt B, rechts stumpf C",
    nb.verortet && nb.links && nb.links.id === "B" && nb.links.verzahnt
    && nb.rechts && nb.rechts.id === "C" && !nb.rechts.verzahnt);
  const w = AN.mitAnschlussAusOrt(elemente.A.wandelement, ort("A"), "A", hole);
  t("Kennzeichnung A: „verzahnt · SEMBLA-Wand Wand_EG-02“ / „Fuge 7,5 mm · SEMBLA-Wand Wand_EG-03“",
    w.anschluss_enden.links.text === "verzahnt · SEMBLA-Wand Wand_EG-02"
    && w.anschluss_enden.rechts.text === "Fuge 7,5 mm · SEMBLA-Wand Wand_EG-03"
    && w.anschluss_enden.rechts.partner_id === "C");
  t("gespeichertes Wandelement bleibt unberührt", !("anschluss_enden" in elemente.A.wandelement));
}
{
  const w = AN.mitAnschlussAusOrt(elemente.B.wandelement, ort("B"), "B", hole);
  t("Partnerwand B (ohne eigenes Feld): Anfang verzahnt mit A, Ende ohne Kennzeichnung",
    w.anschluss_enden.links.text === "verzahnt · SEMBLA-Wand Wand_EG-01" && w.anschluss_enden.rechts === null);
}
{
  const w = AN.mitAnschlussAusOrt(elemente.C.wandelement, ort("C"), "C", hole);
  t("C: stumpf links A (Abstand 0), rechts D im 15-mm-Abstand",
    w.anschluss_enden.links.text === "SEMBLA-Wand Wand_EG-01"
    && w.anschluss_enden.rechts.text === "BS-Fuge 15 mm F30 · SEMBLA-Wand Wand_EG-04");
}
{
  // D weiter weg (> 20 mm): keine Nummer mehr.
  const gs2 = { ...gs, waende: waende.map((w) => w.id === "D" ? { ...w, lage: { ...w.lage, start_mm: { x: 3030, y: 1062.5 } } } : w) };
  const w = AN.mitAnschlussAusOrt(elemente.C.wandelement, { geschoss: gs2, wand: gs2.waende[2] }, "C", hole);
  t("Abstand > 20 mm: SEMBLA-Wand ohne Nummer", w.anschluss_enden.rechts.text === "BS-Fuge 15 mm F30 · SEMBLA-Wand"
    && w.anschluss_enden.rechts.nummer_fehlt);
}
{
  const w = AN.mitAnschlussAusOrt(elemente.A.wandelement, null, "A", hole);
  t("unverortete Wand: verzahnt ohne Nummer, SEMBLA-Wand ohne Nummer",
    w.anschluss_enden.links.text === "verzahnt · SEMBLA-Wand" && w.anschluss_enden.rechts.text === "Fuge 7,5 mm · SEMBLA-Wand");
}
{
  // Speicherweg: wandVerortung + holeElement
  const store = { wandVerortung: (id) => ort(id), holeElement: hole };
  const w = AN.anschlussAusSpeicher(store, "A", elemente.A.wandelement);
  t("anschlussAusSpeicher liefert dieselbe Kennzeichnung", w.anschluss_enden.links.text === "verzahnt · SEMBLA-Wand Wand_EG-02");
  t("anschlussAusSpeicher ohne Store: nur Angaben ohne Nummer",
    AN.anschlussAusSpeicher(null, "A", elemente.A.wandelement).anschluss_enden.rechts.text === "Fuge 7,5 mm · SEMBLA-Wand");
}
{
  // Durchlaufende Wand mit Verzahnung in der MITTE: keine Wandenden-Kennzeichnung daraus.
  const e = AN.anschlussEnden(we({ interlocks: [{ g0: 7, g1: 8, start_parity: 0 }] }), null);
  t("Verzahnung mitten in der Wand: keine Kennzeichnung", e.links === null && e.rechts === null);
}

// --- Nachtrag Felix 06.12.2026 22:10 („ohne Fuge · …“ entfällt), seit K5 (Felix 14.12.2026):
// die Nennung folgt allein der Eingabe — Rohbau/Tür ohne Fuge heißt „Rohbau“/„Tür“ ----------
{
  const e = AN.anschlussEnden(we({ anschlussbauteile: { links: "tuer" } }), null);
  t("(a) K5 Tür ohne Fuge, ohne Geschoss: „Tür“, rechts ohne Angabe leer",
    e.links.text === "Tür" && e.links.bauteil === "tuer" && e.links.fuge === null && e.rechts === null);
}
{
  // (a) im Geschoss: C mit Rohbau links/Tür rechts, D > 20 mm entfernt, links aber A stumpf.
  const gs2 = { ...gs, waende: waende.map((w) => w.id === "D" ? { ...w, lage: { ...w.lage, start_mm: { x: 3030, y: 1062.5 } } } : w) };
  const weC = { length_mm: 1000, anschlussbauteile: { links: "rohbau", rechts: "tuer" } };
  const w = AN.mitAnschlussAusOrt(weC, { geschoss: gs2, wand: gs2.waende[2] }, "C", hole);
  t("(b) K5 Rohbau ohne Fuge, SEMBLA-Wand stumpf erkannt: trotzdem „Rohbau“ (folgt der Eingabe)",
    w.anschluss_enden.links.text === "Rohbau" && w.anschluss_enden.links.bauteil === "rohbau"
    && w.anschluss_enden.links.partner_id === null);
  t("(a) K5 Tür ohne Fuge, nächste Wand > 20 mm: „Tür“",
    w.anschluss_enden.rechts.text === "Tür" && w.anschluss_enden.rechts.bauteil === "tuer");
}
{
  // (d) Altbestand ohne Angaben neben stumpf anschließender Wand: bit-gleich, keine Kennzeichnung.
  const weC = { length_mm: 1000 };
  const w = AN.mitAnschlussAusOrt(weC, ort("C"), "C", hole);
  t("(d) ohne Bauteil und ohne Fuge, Wand stumpf daneben: dasselbe Objekt, keine Beschriftung", w === weC);
}
{
  // Kein Text „ohne Fuge“ mehr, gleich welche Kombination.
  const texte = [];
  for (const b of [undefined, "rohbau", "tuer", "sembla", "frei"])
    for (const f of [undefined, "keine", "stoss", "brandschutz"]) {
      const e = AN.anschlussEnden(we({ anschlussbauteile: { links: b }, anschlussfugen: { links: f } }), null);
      if (e.links) texte.push(e.links.text);
      const g = AN.mitAnschlussAusOrt({ length_mm: 1000, anschlussbauteile: { links: b }, anschlussfugen: { links: f } }, ort("C"), "C", hole);
      if (g.anschluss_enden && g.anschluss_enden.links) texte.push(g.anschluss_enden.links.text);
    }
  t("kein Text „ohne Fuge“ in keiner Kombination", texte.length > 0 && !texte.some((x) => /ohne Fuge/.test(x)));
}

// --- Korrekturrunde 6 (Felix 14.12.2026): Hinweis, wenn die Eingabe dem Geschoss widerspricht ---
{
  const store = { wandVerortung: (id) => ort(id), holeElement: hole };
  // C: links stößt A stumpf an (Abstand 0), rechts D im 15-mm-Abstand.
  const w1 = { length_mm: 1000, anschlussbauteile: { links: "rohbau", rechts: "frei" } };
  const h1 = AN.widerspruecheAusSpeicher(store, "C", w1);
  t("K6 Rohbau bzw. freies Wandende, dort stumpf SEMBLA-Wand: Hinweis je Ende",
    h1.links === "Eingabe „Rohbau“, im Geschoss schließt hier aber SEMBLA-Wand Wand_EG-01 stumpf an — bitte prüfen"
    && /„freies Wandende“.*SEMBLA-Wand Wand_EG-04/.test(h1.rechts || ""));
  const w2 = { length_mm: 1000, anschlussbauteile: { links: "tuer" }, anschlussfugen: { links: "stoss" } };
  t("K6 Tür mit Fuge, SEMBLA-Wand stumpf: Hinweis", /„Tür“/.test(AN.widerspruecheAusSpeicher(store, "C", w2).links || ""));
  t("K6 Eingabe SEMBLA-Wand bzw. ohne Angabe: kein Hinweis",
    AN.widerspruecheAusSpeicher(store, "C", elemente.C.wandelement).links === null
    && AN.widerspruecheAusSpeicher(store, "C", { length_mm: 1000 }).links === null);
  t("K6 verzahntes Ende (A links, B): nie ein Widerspruch",
    AN.widerspruecheAusSpeicher(store, "A", { ...elemente.A.wandelement, anschlussbauteile: { links: "rohbau" } }).links === null);
  t("K6 unverortet bzw. ohne Speicher: kein Hinweis",
    AN.widerspruecheAusSpeicher(null, "C", w1).links === null
    && AN.geschossWidersprueche(w1, null).rechts === null);
  // Gegenprobe: D weiter weg (> 20 mm) — rechts kein Widerspruch mehr; Beschriftung unverändert.
  const gs2 = { ...gs, waende: waende.map((w) => w.id === "D" ? { ...w, lage: { ...w.lage, start_mm: { x: 3030, y: 1062.5 } } } : w) };
  const nb2 = AN.nachbarWaende({ geschoss: gs2, wand: gs2.waende[2] }, "C", hole, w1);
  t("K6 Abstand > 20 mm: kein Hinweis; Beschriftung folgt weiter der Eingabe",
    AN.geschossWidersprueche(w1, nb2).rechts === null
    && AN.anschlussEnden(w1, nb2).links.text === "Rohbau" && !("anschluss_enden" in w1));
}

console.log(`test-anschluss: ${pass} ok, ${fail} fehlgeschlagen`);
if (fail) process.exit(1);
