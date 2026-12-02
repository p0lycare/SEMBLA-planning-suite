// Logik-Test der gemeinsamen Ableitung `docs/shared/sembla-automass.js` (02.12.2026):
// automatische Massketten, Durchbrueche und Anschlussfugen-Enden — die EINE Rechnung, die
// Geschossplan (Modul 0,5) und Lageplan (Modul 9) zeichnen. Nachgebaute Waende, keine
// Kundendaten. Die Darstellung pruefen `smoke_geschossplan.mjs` (Bloecke „Automass“,
// „Durchbruch“, „Anschlussfuge“) und `test-lageplan.mjs` (Block „Automatische Masse“).
//
// Aufruf:  node tests/module/test-automass.mjs

const AM = await import("../../docs/shared/sembla-automass.js");
const CON = await import("../../docs/shared/sembla-constraints.js");

let pass = 0, fail = 0;
const t = (n, c) => { if (c) { pass++; } else { fail++; console.log("FAIL  " + n); } };

// --- Durchbrueche ----------------------------------------------------------
const lage16 = CON.normLage({ start_mm: { x: 0, y: 62.5 }, richtung: "x", laenge_grid: 16 });
const el = (we) => ({ wandelement: { height_mm: 2600, length_mm: 2000, ...we } });
const db = AM.durchbruecheVon(el({ openings: [
  { art: "fenster", g0: 1, g1: 3, l0: 4, l1: 8 },
  { art: "durchbruch", g0: 10, g1: 12, l0: 13, l1: 14 },   // ausserhalb der Lagen: Rueckfall
  { art: "durchbruch", g0: 2, g1: 4, l0: 0, l1: 1 },
  { art: "durchbruch", g0: 14, g1: 17, l0: 0, l1: 1 },     // laenger als die Wand: weg
] }), lage16);
t("Durchbruch: nur art 'durchbruch', nur innerhalb der Rasterlaenge, nach g0 sortiert",
  db.length === 2 && db[0].g0 === 2 && db[1].g0 === 10);
t("Durchbruch: UK = 8 + 10 (Rueckfallblech) + Lagenunterkante",
  db[0].uk_mm === 18 && db[0].blech_katalog === false && db[0].b_mm === 250 && db[0].h_mm === 200);
t("Durchbruch: Katalogblech geht statt des Rueckfalls ein",
  AM.durchbruecheVon(el({ prestress: { blech_dicke_mm: 15 },
    openings: [{ art: "durchbruch", g0: 0, g1: 2, l0: 3, l1: 4 }] }), lage16)[0].uk_mm === 8 + 15 + 600);
t("Durchbruch: Text und Tooltip", AM.durchbruchText(db[0]) === "250 × 200 / UK 18"
  && /Raster 2–4/.test(AM.durchbruchTitel(db[0], "W")));
t("Durchbruch: ohne Wandelement oder Lage nichts",
  AM.durchbruecheVon(null, lage16).length === 0 && AM.durchbruecheVon(el({ openings: [] }), null).length === 0);

// --- Fugenenden ------------------------------------------------------------
t("Fugenenden: ohne Feld beide null",
  JSON.stringify(AM.fugenEnden({ length_mm: 2000 })) === '{"links":null,"rechts":null}');
t("Fugenenden: beide Arten werden gelesen",
  JSON.stringify(AM.fugenEnden({ length_mm: 2000, anschlussfugen: { links: "stoss", rechts: "brandschutz" } }))
  === '{"links":"stoss","rechts":"brandschutz"}');
t("Fugenenden: an einem eigenen Verzahnungsende gilt keine Fuge",
  JSON.stringify(AM.fugenEnden({ length_mm: 2000, anschlussfugen: { links: "stoss", rechts: "stoss" },
    interlocks: [{ g0: 15, g1: 16, start_parity: 0 }] })) === '{"links":"stoss","rechts":null}');
t("Verzahnte Enden: Anfang (g0 = 0), Ende (g1 = N), Mitte zaehlt nicht, ohne Element nichts",
  JSON.stringify(AM.verzahnteEnden({ length_mm: 2000, interlocks: [{ g0: 0, g1: 1 }] })) === '{"links":true,"rechts":false}'
  && JSON.stringify(AM.verzahnteEnden({ length_mm: 2000, interlocks: [{ g0: 15, g1: 16 }] })) === '{"links":false,"rechts":true}'
  && JSON.stringify(AM.verzahnteEnden({ length_mm: 2000, interlocks: [{ g0: 7, g1: 8 }] })) === '{"links":false,"rechts":false}'
  && JSON.stringify(AM.verzahnteEnden(null)) === '{"links":false,"rechts":false}');
t("Fugenenden: unbekannter Wert faellt auf „keine“",
  AM.fugenEnden({ length_mm: 2000, anschlussfugen: { links: "quatsch" } }).links === null);

// --- Ketten ----------------------------------------------------------------
// Ecke: x-Wand x[0…2000] y[1000…1125], y-Wand x[0…125] y[1000…2000], gueltige Verzahnung.
const waende = [
  { id: "x", lage: { start_mm: { x: 0, y: 1062.5 }, richtung: "x", laenge_grid: 16 } },
  { id: "y", lage: { start_mm: { x: 62.5, y: 1000 }, richtung: "y", laenge_grid: 8 } },
  { id: "f", lage: { start_mm: { x: 5000, y: 62.5 }, richtung: "x", laenge_grid: 8 } },
];
const ergEcke = { positionen: {}, verzahnungen: [{ a: "x", b: "y" }] };
const elemente = new Map([
  ["f", { wandelement: { length_mm: 1000, anschlussfugen: { links: "brandschutz", rechts: "keine" } } }],
  ["x", { wandelement: { length_mm: 2000, anschlussfugen: { links: "stoss", rechts: "stoss" } } }],
]);
const ketten = AM.autoKetten({ waende, erg: ergEcke, elemente });
const kx = ketten.find((k) => k.wand === "x"), ky = ketten.find((k) => k.wand === "y");
const kf = ketten.find((k) => k.wand === "f");
t("Ketten: je verorteter Wand eine", ketten.length === 3);
t("Ketten: Cluster — Teilmasse bis zu BEIDEN Oberflaechen der verzahnten Wand, Gesamtzeile",
  kx.cluster !== null && JSON.stringify(kx.teile) === JSON.stringify([125, 1875, 7.5])
  && kx.gesamtZeile === true && kx.gesamt === 2000);
t("Ketten: Cluster — Aussenseite (x-Wand oben, y-Wand links), verzahntes Ende ohne Fuge",
  kx.seite === -1 && ky.seite === -1 && kx.fugen.links === 0 && kx.fugen.rechts === 7.5);
t("Ketten: freistehend mit Fuge, ohne weitere Teilmasse — nur eine Zeile",
  kf.cluster === null && JSON.stringify(kf.teile) === JSON.stringify([15, 1000])
  && kf.gesamtZeile === false && kf.fugenArt.links === "brandschutz");
t("Ketten: Position aus `position()` schlaegt die gespeicherte Lage",
  AM.autoKetten({ waende: [waende[2]], erg: {}, position: () => ({ x: 100, y: 0 }) })[0].a0 === 100);
t("Ketten: ungueltige Lage faellt heraus",
  AM.autoKetten({ waende: [{ id: "u", lage: null }], erg: {} }).length === 0);

// --- Zeilen ----------------------------------------------------------------
const zx = AM.kettenZeilen(kx);
t("Zeilen: Cluster — innen Teilmasse, aussen Gesamtmass",
  zx.length === 2 && zx[0].klasse === "auto-teilmass" && zx[1].klasse === "auto-gesamtmass"
  && zx[1].abschnitte.length === 1 && zx[1].abschnitte[0].mass === 2000);
t("Zeilen: der Abschnitt hinter dem Wandende ist der Fugenabschnitt",
  zx[0].abschnitte.map((a) => a.fuge).join() === ",,rechts");
t("Zeilen: freistehend ohne Gesamtzeile — nur die Teilmass-Zeile, Fuge links",
  AM.kettenZeilen(kf).length === 1 && AM.kettenZeilen(kf)[0].abschnitte[0].fuge === "links");
t("Masstext: ganze mm ohne, sonst eine Stelle mit Komma",
  AM.autoMassText(2000) === "2000" && AM.autoMassText(7.5) === "7,5" && AM.autoMassText(12.04) === "12");

console.log(`\ntest-automass: ${pass} ok, ${fail} fehlgeschlagen`);
process.exit(fail ? 1 : 0);
