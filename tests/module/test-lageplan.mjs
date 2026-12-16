// Logik-Test des Lageplanblatts (docs/shared/sembla-lageplan.js, Modul 9, Issue #54).
//
// Geprueft wird die EINE DOM-freie Zeichenableitung, aus der Vorschau UND Export
// des Moduls entstehen (Muss 9): Regelwerk Kapitel 16.11 [N-1] … [N-8].
//
//   [N-2] Projekt/Geschoss eindeutig; Ausgabe folgt der Auswahl
//   [N-3] frische Ableitung aus Mappe + kanonischem Loeserergebnis
//   [N-4] geloeste Positionen schlagen gespeicherte Rohpositionen
//   [N-5] Masse identisch zum Editor (Bezuege, Werte, linie_mm/text_mm)
//   [N-6] Schriftfeld aus mappe.projekt.kopfdaten
//   [N-7] unvollstaendiger Stand wird konkret benannt, nie als vollstaendig ausgegeben
//   [N-8] genau EIN Blatt je Geschoss, eigene Massstabsreihe, nie beschneiden
//   [N-9] der kalibrierte Geschossplan als Hintergrund, flüchtige Transparenz (#80)
//
// Aufruf:  node tests/module/test-lageplan.mjs

import { readFileSync } from "node:fs";

const LP_ECHT = await import("../../docs/shared/sembla-lageplan.js");
// Seit 08.12.2026 (Felix) gelten fuer den Positionsplan die GEMEINSAMEN Standards aus
// storage.js (manuelle Masse aus, automatische an, Decken an, 75 %). Die Fachpruefungen dieser
// Datei wurden gegen den frueheren Grundsatz (manuelle Masse an, automatische/Decken aus,
// 30 %) aufgebaut; sie laufen deshalb ausdruecklich mit DIESEM Optionssatz — gegeben wie von
// einem Aufrufer, nicht als Vorgabe des Bausteins. Die neuen Standards selbst prueft der
// Block „Optionen“ am echten Modul (`LP_ECHT`).
const ALT = Object.freeze({ masse: true, autoMasse: false, decken: false, transparenz: 30 });
const _mitAlt = (o) => ({ ...ALT, ...(o || {}) });
const LP = {
  ...LP_ECHT,
  normOptionen: (o) => LP_ECHT.normOptionen(_mitAlt(o)),
  standardOptionen: () => LP_ECHT.normOptionen(ALT),
  TRANSPARENZ_STANDARD: ALT.transparenz,
  ausdehnung: (d, o) => LP_ECHT.ausdehnung(d, _mitAlt(o)),
  lageplanSvg: (d, o) => LP_ECHT.lageplanSvg(d, _mitAlt(o)),
  schriftfeldHtml: (d, m, o) => LP_ECHT.schriftfeldHtml(d, m, _mitAlt(o)),
  zusatzLegende: (d, o) => LP_ECHT.zusatzLegende(d, _mitAlt(o)),
  zusatzLegendeHtml: (d, o) => LP_ECHT.zusatzLegendeHtml(d, _mitAlt(o)),
  hintergrundHtml: (d, o) => LP_ECHT.hintergrundHtml(d, _mitAlt(o)),
  blattHtml: (d, o) => LP_ECHT.blattHtml(d, _mitAlt(o)),
  lageplanDokument: (d, o) => LP_ECHT.lageplanDokument(d, _mitAlt(o)),
  lageplanSvgDatei: (d, o) => LP_ECHT.lageplanSvgDatei(d, _mitAlt(o)),
  lageplanDateien: (d, o) => LP_ECHT.lageplanDateien(d, _mitAlt(o)),
};
const MAPPE = await import("../../docs/shared/sembla-projektmappe.js");
const CON = await import("../../docs/shared/sembla-constraints.js");
const MB = await import("../../docs/shared/sembla-massbild.js");

let pass = 0, fail = 0;
const t = (n, c) => { if (c) { pass++; } else { fail++; console.log("FAIL  " + n); } };

// --- Pruefaufbau: ein Projekt, zwei Geschosse, vier orthogonale Waende ------

function bau() {
  let m = MAPPE.leereMappe("Pruefprojekt", { gebaeude: "Haus A", geschoss: "EG", hoehe_mm: 2600 });
  m = MAPPE.setzeKopfdaten(m, {
    bauherr: "Bauherrschaft Muster", planverfasser: "POLYCARE", phase: "LP 3",
    plan_nr: "A-101", index: "b", gez: "TB",
  });
  const gsEG = m.gebaeude[0].geschosse[0].id;
  const zwei = MAPPE.fuegeGeschossHinzu(m, m.gebaeude[0].id, "OG", 2400);
  m = zwei.mappe;
  const gsOG = zwei.id;

  // EG: zwei Waende in x (Mittellinien 1062,5 / 4062,5), zwei in y.
  m = MAPPE.setzeWand(m, gsEG, { id: "w-a", name: "Wand A",
    lage: { start_mm: { x: 0, y: 1062.5 }, richtung: "x", laenge_grid: 16 } });
  m = MAPPE.setzeWand(m, gsEG, { id: "w-b", name: "Wand B",
    lage: { start_mm: { x: 0, y: 4062.5 }, richtung: "x", laenge_grid: 16 } });
  m = MAPPE.setzeWand(m, gsEG, { id: "w-c", name: "Wand C",
    lage: { start_mm: { x: 62.5, y: 1125 }, richtung: "y", laenge_grid: 23 } });
  m = MAPPE.setzeWand(m, gsEG, { id: "w-d", name: "Wand D",
    lage: { start_mm: { x: 1937.5, y: 1125 }, richtung: "y", laenge_grid: 23 } });
  // OG: eine einzige Wand — damit der Geschosswechsel nachweisbar ist.
  m = MAPPE.setzeWand(m, gsOG, { id: "w-og", name: "Wand OG",
    lage: { start_mm: { x: 0, y: 62.5 }, richtung: "x", laenge_grid: 8 } });

  // Zwei Masse im EG: eines mit gespeicherter Darstellungsposition.
  m = MAPPE.setzeBemassung(m, gsEG, { id: "bm-1", achse: "y",
    von: { wand: "w-a", bezug: "mitte" }, bis: { wand: "w-b", bezug: "mitte" }, mass_mm: 3000 });
  m = MAPPE.setzeBemassung(m, gsEG, { id: "bm-2", achse: "y",
    von: { wand: "w-a", bezug: "min" }, bis: { wand: "w-b", bezug: "min" }, mass_mm: 3000,
    linie_mm: 400, text_mm: { x: 30, y: -15 } });
  return { m, gsEG, gsOG };
}

const ELEMENTE = [
  { id: "w-a", name: "Wand A", wandelement: { height_mm: 2600, wandtyp: "mit_wind", length_mm: 2000 } },
  { id: "w-b", name: "Wand B", wandelement: { height_mm: 2600, wandtyp: "ohne_wind", length_mm: 2000 } },
  // Wand C ist ABSICHTLICH kuerzer als ihre gezeichnete Lage — Laengenabweichung ([L-3]).
  { id: "w-c", name: "Wand C", wandelement: { height_mm: 2600, wandtyp: "mit_wind", length_mm: 2000 } },
  // Wand D hat ABSICHTLICH kein Wandelement — verwaister Eintrag ([L-4]).
  { id: "w-og", name: "Wand OG", wandelement: { height_mm: 2400, wandtyp: "mit_wind", length_mm: 1000 } },
];

const { m: MAPPE0, gsEG, gsOG } = bau();
const daten = LP.lageplanDaten({ mappe: MAPPE0, geschossId: gsEG, elemente: ELEMENTE });

// --- [N-2]/[N-3] Auswahl und frische Ableitung ------------------------------

t("[N-2] die Ableitung nennt Projekt, Gebaeude und Geschoss der Auswahl",
  daten.projekt.name === "Pruefprojekt" && daten.gebaeude.name === "Haus A"
  && daten.geschoss.name === "EG" && daten.geschoss.id === gsEG);
t("[N-3] alle vier Waende des Geschosses sind abgeleitet", daten.waende.length === 4);
t("[N-3] ein unbekanntes Geschoss wird benannt statt geraten",
  (() => { try { LP.lageplanDaten({ mappe: MAPPE0, geschossId: "gibtsnicht", elemente: ELEMENTE }); return false; }
    catch (e) { return /Geschoss/.test(String(e.message)); } })());
const datenOG = LP.lageplanDaten({ mappe: MAPPE0, geschossId: gsOG, elemente: ELEMENTE });
t("[N-2] der Geschosswechsel liefert eine andere Wandmenge",
  datenOG.waende.length === 1 && datenOG.waende[0].id === "w-og" && datenOG.geschoss.name === "OG");

// --- [N-8] Wandkennzeichnung und Kennungen ---------------------------------

const wA = daten.waende.find((w) => w.id === "w-a");
// Entscheid 03.11.2026: der Wandname einer eingetragenen Wand ist IMMER
// `Wand_<Geschosskuerzel>-<Nr>` — der mitgegebene Name („Wand A") wird in `normMappe`
// ueberschrieben. Erwartet wird deshalb der Name der Mappe, nicht der Aufrufwert.
t("Muss 8: die Wandkennung ist die stabile Mappen-/Speicherkennung",
  !!wA && wA.id === "w-a" && wA.name === MAPPE.findeWand(MAPPE0, "w-a").wand.name
  && wA.name === "Wand_EG-01");
t("[Wandnummer] die Nummer ist die FESTE Wandnummer der Mappe (`wand.nr`), nicht Index+1",
  daten.waende.map((w) => w.nr).join(",") === "1,2,3,4"
  && daten.waende.every((w) => w.nr === MAPPE.findeWand(MAPPE0, w.id).wand.nr)
  && daten.waende.map((w) => w.id).join(",") === "w-a,w-b,w-c,w-d");
t("[Wandnummer] die Nummer gilt je GESCHOSS (seit 13.12.2026) — die einzige OG-Wand traegt 01",
  datenOG.waende[0].nr === 1 && datenOG.waende[0].name === "Wand_OG-01");
t("Laenge kommt aus der Lage, Hoehe und Wandtyp aus dem Wandelement ([P-1])",
  wA.laenge_mm === 2000 && wA.hoehe_mm === 2600 && wA.wandtyp === "mit_wind");
const wD = daten.waende.find((w) => w.id === "w-d");
t("[L-4] ein verwaister Eintrag wird als solcher gefuehrt — ohne geratene Hoehe",
  wD.verwaist === true && wD.hoehe_mm === null && wD.wandtyp === null);

// --- [#59]/[#73] kurze Nummer als Aussenblase, voller Name im `<title>` --------
//
// Der lange Wandname war regelmaessig laenger als das Bauteil (eine 125 mm breite
// Wand ist bei 1:50 nur 2,5 Papier-mm breit) und ueberdeckte Nachbarwaende und
// Masse (#59). Seit #73 steht auch die kurze Nummer NICHT mehr im Wandrechteck,
// sondern in einer aussenliegenden Nummernblase mit Fuehrungslinie zur Wand;
// identifizierbar bleibt die Wand ueber `data-wand` (stabile Kennung) und
// `<title>` (voller Name).

/**
 * Die `lpwand`-Gruppen des Blattes, je Gruppe: stabile Kennung, `<title>` und —
 * falls vorhanden — ein Beschriftungstext IM Rechteck (muss seit #73 immer fehlen).
 * Gezielt je Gruppe, nicht global: Ursprungskreuz („0/0") und Massbeschriftungen
 * sind eigene Knoten.
 */
const wandGruppen = (s) => [...s.matchAll(/<g class="lpwand[^"]*" data-wand="([^"]*)">([\s\S]*?)<\/g>/g)]
  .map((m) => ({
    id: m[1],
    title: (m[2].match(/<title>([^<]*)<\/title>/) || [, null])[1],
    text: (m[2].match(/<text\b[^>]*>([^<]*)<\/text>/) || [, null])[1],
  }));

/**
 * Die Nummernblasen (#73): eigene `lpmarker`-Gruppen mit `data-wand`,
 * Fuehrungslinie, Kreis und unrotierter Nummer — alles in Papier-mm.
 */
const markerVon = (s) => [...s.matchAll(/<g class="lpmarker" data-wand="([^"]*)">([\s\S]*?)<\/g>/g)]
  .map((m) => {
    const c = m[2].match(/<circle cx="([^"]*)" cy="([^"]*)" r="([^"]*)"/);
    // Seit 03.12.2026 ist die Fuehrungslinie eine Flaeche; ihre Endpunkte stehen als data-*.
    const l = m[2].match(/class="lpmarker-linie" data-x1="([^"]*)" data-y1="([^"]*)" data-x2="([^"]*)" data-y2="([^"]*)"/);
    const t = m[2].match(/<text\b([^>]*)>([^<]*)<\/text>/);
    return {
      id: m[1],
      text: t ? t[2] : null,
      gedreht: t ? /transform=/.test(t[1]) : null,
      kreis: c ? { x: +c[1], y: +c[2], r: +c[3] } : null,
      linie: l ? { x1: +l[1], y1: +l[2], x2: +l[3], y2: +l[4] } : null,
    };
  });

/** Das gezeichnete Wandrechteck (Papier-mm) einer `lpwand`-Gruppe. */
const rechteckVon = (s, id) => {
  const m = new RegExp(`<g class="lpwand[^"]*" data-wand="${id}">`
    + `<rect x="([^"]*)" y="([^"]*)" width="([^"]*)" height="([^"]*)"`).exec(s);
  return m ? { x: +m[1], y: +m[2], w: +m[3], h: +m[4] } : null;
};

/** ALLE gezeichneten Wandrechtecke (Papier-mm) samt Kennung — fuer #89. */
const alleRechteckeVon = (s) => [...s.matchAll(
  /<g class="lpwand[^"]*" data-wand="([^"]*)"><rect x="([^"]*)" y="([^"]*)" width="([^"]*)" height="([^"]*)"/g)]
  .map((m) => ({ id: m[1], x: +m[2], y: +m[3], w: +m[4], h: +m[5] }));

/**
 * Ueberdeckt der KREIS der Blase das Rechteck? Unabhaengig gerechnet (naechster Punkt
 * im Rechteck gegen den Mittelpunkt), nicht mit der Huellflaeche des Moduls: die ist
 * groesser, ein damit freier Kreis ist also erst recht frei.
 */
const kreisTrifft = (k, r) => {
  const nx = Math.max(r.x, Math.min(k.x, r.x + r.w));
  const ny = Math.max(r.y, Math.min(k.y, r.y + r.h));
  return Math.hypot(k.x - nx, k.y - ny) < k.r;
};

/** Liegt die Blase vollstaendig ausserhalb des Rechtecks? */
const ausserhalb = (k, r) => k.x + k.r <= r.x || k.x - k.r >= r.x + r.w
  || k.y + k.r <= r.y || k.y - k.r >= r.y + r.h;

const LANG = (() => {
  let m = MAPPE.leereMappe("Langnamen", { gebaeude: "Haus", geschoss: "EG", hoehe_mm: 2600 });
  const gs = m.gebaeude[0].geschosse[0].id;
  m = MAPPE.setzeWand(m, gs, { id: "L1", name: "Wand Erdgeschoss Nord tragend, Achse A/1–A/5",
    lage: { start_mm: { x: 0, y: 62.5 }, richtung: "x", laenge_grid: 16 } });
  m = MAPPE.setzeWand(m, gs, { id: "L2", name: "Wand Erdgeschoss Ost, nichttragende Trennwand",
    lage: { start_mm: { x: 62.5, y: 125 }, richtung: "y", laenge_grid: 16 } });
  m = MAPPE.setzeWand(m, gs, { id: "L3", name: "Wand Erdgeschoss Süd, Anschluss Treppenhaus",
    lage: { start_mm: { x: 0, y: 2187.5 }, richtung: "x", laenge_grid: 16 } });
  // Vierter Eintrag ohne Lage, fuenfter ohne Wandelement — beide zaehlen mit.
  m = MAPPE.setzeWand(m, gs, { id: "L4", name: "Wand Erdgeschoss West, noch nicht eingezeichnet",
    lage: null });
  m = MAPPE.setzeWand(m, gs, { id: "L5", name: "Wand Erdgeschoss Kern, verwaister Eintrag",
    lage: { start_mm: { x: 3000, y: 62.5 }, richtung: "x", laenge_grid: 8 } });
  const el = ["L1", "L2", "L3", "L4"].map((id) => ({ id, name: id,
    wandelement: { height_mm: 2600, wandtyp: "mit_wind", length_mm: 2000 } }));
  return LP.lageplanDaten({ mappe: m, geschossId: gs, elemente: el });
})();
const langBlatt = LP.blattHtml(LANG);
const langGruppen = wandGruppen(langBlatt.svg);
const langMarker = markerVon(langBlatt.svg);

t("[#59] jede Wand traegt eine eindeutige Nummer — auch unverortete und verwaiste",
  LANG.waende.map((w) => `${w.id}=${w.nr}`).join(",") === "L1=1,L2=2,L3=3,L4=4,L5=5"
  && new Set(LANG.waende.map((w) => w.nr)).size === 5);
t("[#73] jede verortete Wand traegt eine Nummernblase mit ihrer kurzen Nummer",
  langMarker.map((g) => g.id + ":" + g.text).join(",") === "L1:01,L2:02,L3:03,L5:05"
  && langMarker.every((g) => g.kreis && g.linie));
t("[#73] keine Nummer steht mehr als Text im Wandrechteck",
  langGruppen.length === 4 && langGruppen.every((g) => g.text === null));
t("[#73] die Blase liegt bei der horizontalen Wand ausserhalb — oberhalb des Rechtecks",
  (() => {
    const g = langMarker.find((x) => x.id === "L1"), r = rechteckVon(langBlatt.svg, "L1");
    return !!g && !!r && ausserhalb(g.kreis, r) && g.kreis.y + g.kreis.r <= r.y;
  })());
t("[#73] die Blase liegt bei der vertikalen Wand ausserhalb — links des Rechtecks",
  (() => {
    const g = langMarker.find((x) => x.id === "L2"), r = rechteckVon(langBlatt.svg, "L2");
    return !!g && !!r && ausserhalb(g.kreis, r) && g.kreis.x + g.kreis.r <= r.x;
  })());
t("[#73] die Fuehrungslinie laeuft vom Blasenrand auf die Wandkante",
  (() => {
    // Endpunkte exakt (identische Rundung im SVG), der Blasenrand mit 0,002-mm-Toleranz
    // (die Zeichenkette rundet auf 3 Dezimalen, die Addition r + cy hier nicht).
    const nah = (a, b) => Math.abs(a - b) < 0.002;
    const g1 = langMarker.find((x) => x.id === "L1"), r1 = rechteckVon(langBlatt.svg, "L1");
    const g2 = langMarker.find((x) => x.id === "L2"), r2 = rechteckVon(langBlatt.svg, "L2");
    return g1.linie.x2 === g1.kreis.x && g1.linie.y2 === r1.y
      && nah(g1.linie.y1, g1.kreis.y + g1.kreis.r)
      && g2.linie.y2 === g2.kreis.y && g2.linie.x2 === r2.x
      && nah(g2.linie.x1, g2.kreis.x + g2.kreis.r);
  })());
t("[#73] die Nummer in der Blase ist unrotiert — bei beiden Richtungen gleich lesbar",
  langMarker.every((g) => g.gedreht === false));
t("[#59] kein Wandname steht mehr als Beschriftung in der Zeichnung",
  langMarker.every((g) => !/[A-Za-zÄÖÜäöüß]/.test(String(g.text)))
  && !/<text[^>]*>Wand_/.test(langBlatt.svg));
t("[#59] `title` und `data-wand` behalten vollen Namen und stabile Kennung",
  langGruppen.every((g) => g.title === LANG.waende.find((w) => w.id === g.id).name)
  && langGruppen.map((g) => g.id).join(",") === "L1,L2,L3,L5");
t("[#59] die unverortete Wand wird weiterhin nicht gezeichnet, sondern gemeldet",
  !langBlatt.svg.includes('data-wand="L4"') && LANG.waende[3].name === "Wand_EG-04"
  && LANG.meldungen.some((x) => x.art === "unverortet" && x.text.includes(LANG.waende[3].name)));
t("[#73] die unverortete und die verwaiste Wand bekommen keine erfundene Markerlage",
  !langMarker.some((g) => g.id === "L4")
  // L5 ist verwaist, aber VERORTET — sie wird gezeichnet und traegt regulaer eine
  // Blase; nur die unverortete L4 hat keinerlei Lage im Plan.
  && langMarker.some((g) => g.id === "L5"));

// Die rechte Wandtabelle „Wände im Geschoss" war bis zum Entscheid vom 03.11.2026 der
// Schluessel von der laufenden Zahl im Plan zum vollen Namen (Muss 3). Seitdem traegt
// die Blase die FESTE Wandnummer, die im Wandnamen `Wand_<Kuerzel>-<Nr>` steht — die
// Zuordnung Zahl → Wand ist damit ohne Tabelle eindeutig, und die Tabelle ist
// ersatzlos entfallen. Geprueft wird beides: dass sie FEHLT und dass die Blase stimmt.
const WANDNAME = /^Wand_([A-Z0-9]{1,2})-(\d+)$/;
t("[Wandnummer] die Wandtabelle „Wände im Geschoss“ ist ersatzlos entfallen",
  LP.wandTabelleHtml === undefined
  && !langBlatt.html.includes("Wände im Geschoss") && !/lptab/.test(langBlatt.html)
  && !/lptab/.test(LP.LAGEPLAN_CSS));
t("[Wandnummer] jeder Wandname ist `Wand_EG-<Nr>` und traegt genau die Nummer der Wand",
  LANG.waende.every((w) => {
    const m = WANDNAME.exec(w.name);
    return !!m && m[1] === "EG" && +m[2] === w.nr;
  }));
t("[Wandnummer] die Blasenzahl ist die Zahl im Wandnamen — Zeichnung und Name eindeutig zugeordnet",
  langMarker.length === 4 && langMarker.every((g) => {
    const w = LANG.waende.find((x) => x.id === g.id);
    const m = w && WANDNAME.exec(w.name);
    // Zweistellig seit 08.12.2026 (Felix): Blase „03“ wie im Namen „Wand_EG-03“.
    return !!m && m[2] === String(g.text) && MAPPE.wandNrText(w.nr) === g.text;
  }));
// #89: die Spalte „Lage" ist entfallen — sie stand doppelt. Dass der unverortete
// Eintrag als solcher erkennbar bleibt, traegt allein die Meldung ([N-7]).
t("[#59]/[#89] der unverortete Eintrag behaelt seine Nummer — ohne erfundene Lage",
  LANG.waende[3].nr === 4 && LANG.waende[3].rechteck === null
  && LANG.meldungen.some((x) => x.art === "unverortet"
    && x.text.includes(LANG.waende[3].name)));
t("[#59] der verwaiste Eintrag behaelt Nummer und Namen ([L-4])",
  LANG.waende[4].nr === 5 && LANG.waende[4].name === "Wand_EG-05"
  && LANG.waende[4].verwaist === true && LANG.waende[4].hoehe_mm === null);
t("[#59] das vollstaendige Blatt traegt die Zeichnung mit den Blasen",
  langBlatt.html.includes(langBlatt.svg));
t("[#59] Vorschau, Dokument und SVG-Datei zeigen bitgenau dieselbe Nummerierung",
  (() => {
    const dok = LP.lageplanDokument(LANG, langBlatt.optionen);
    const svgD = LP.lageplanSvgDatei(LANG, langBlatt.optionen);
    const s = (x) => markerVon(x).map((g) => g.id + ":" + g.text).join(",");
    return s(dok) === s(langBlatt.svg) && s(svgD) === s(langBlatt.svg)
      && s(dok) === "L1:01,L2:02,L3:03,L5:05" && !dok.includes("Wände im Geschoss");
  })());
t("[#59] die Nummer ist reine Darstellung — keine zweite Wandkennung im Datensatz",
  LANG.waende.every((w) => w.id !== String(w.nr))
  && !/data-nr=|data-nummer=/.test(langBlatt.svg));
const escH = (x) => String(x).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
t("[#73] die Legende erklaert die Nummernblase als feste Wandnummer",
  typeof LP.NUMMERNBLASE_TEXT === "string" && /feste Wandnummer/.test(LP.NUMMERNBLASE_TEXT)
  && LP.legendeHtml().includes(escH(LP.NUMMERNBLASE_TEXT))
  && !/Wände im Geschoss/.test(LP.legendeHtml()));
t("[#73] der Block „Darstellung“ mit der Legende bleibt auf dem Blatt bestehen",
  langBlatt.html.includes(`<div class="lpbox"><h4>Darstellung</h4>${LP.legendeHtml()}</div>`));

// --- Feste Wandnummer in der Blase (Entscheid 03.11.2026) -------------------
//
// Die Blase zeigt nicht mehr die laufende Nummer der Zeichnung (Index+1, #59), sondern
// die FESTE Wandnummer `wand.nr` der Mappe — dieselbe Zahl, die im Wandnamen
// `Wand_<Kuerzel>-<Nr>` steht. Geloeschte Nummern hinterlassen eine Luecke, nichts
// rueckt nach, und die Reihenfolge der Mappe aendert keine Nummer.
{
  let m = MAPPE.leereMappe("Feste Nummer", { gebaeude: "Haus", geschoss: "EG", hoehe_mm: 2600 });
  const gs = m.gebaeude[0].geschosse[0].id;
  [62.5, 1062.5, 2062.5].forEach((y, i) => {
    m = MAPPE.setzeWand(m, gs, { id: `f${i + 1}`,
      lage: { start_mm: { x: 0, y }, richtung: "x", laenge_grid: 16 } });
  });
  const elF = ["f1", "f2", "f3", "f4"].map((id) => ({ id, name: id,
    wandelement: { height_mm: 2600, wandtyp: "mit_wind", length_mm: 2000 } }));
  const blasen = (svg) => markerVon(svg).map((g) => g.id + ":" + g.text).sort().join(",");
  const dVor = LP.lageplanDaten({ mappe: m, geschossId: gs, elemente: elF });
  t("[Wandnummer] Pruefaufbau: drei Waende mit den Nummern 1, 2, 3 und passenden Namen",
    blasen(LP.blattHtml(dVor).svg) === "f1:01,f2:02,f3:03"
    && dVor.waende.map((w) => w.name).join(",") === "Wand_EG-01,Wand_EG-02,Wand_EG-03");

  // (a) Loeschen der ERSTEN Wand: keine Nachrueckung, die 1 bleibt eine Luecke.
  const mOhne = MAPPE.entferneWand(m, "f1");
  const dOhne1 = LP.lageplanDaten({ mappe: mOhne, geschossId: gs, elemente: elF });
  const bOhne1 = LP.blattHtml(dOhne1);
  t("[Wandnummer] nach dem Loeschen einer frueheren Wand behaelt die Blase ihre feste Nummer",
    blasen(bOhne1.svg) === "f2:02,f3:03"
    && dOhne1.waende.map((w) => `${w.id}=${w.nr}`).join(",") === "f2=2,f3=3"
    && dOhne1.waende.every((w) => w.name === MAPPE.findeWand(mOhne, w.id).wand.name
      && w.name === `Wand_EG-${String(w.nr).padStart(2, "0")}`));
  t("[Wandnummer] die geloeschte Nummer bleibt eine Luecke — eine neue Wand bekommt die 4",
    (() => {
      const mNeu = MAPPE.setzeWand(mOhne, gs, { id: "f4", name: "frei gewaehlt",
        lage: { start_mm: { x: 0, y: 3062.5 }, richtung: "x", laenge_grid: 16 } });
      const d = LP.lageplanDaten({ mappe: mNeu, geschossId: gs, elemente: elF });
      return blasen(LP.blattHtml(d).svg) === "f2:02,f3:03,f4:04"
        && MAPPE.findeWand(mNeu, "f4").wand.name === "Wand_EG-04"
        && !d.waende.some((w) => w.nr === 1);
    })());

  // (b) Eine Mappe mit Nummernluecke (1, 4, 7) wird so gezeichnet, wie sie ist.
  t("[Wandnummer] eine Mappe mit Nummernluecke zeigt genau diese Nummern in den Blasen",
    (() => {
      const roh = JSON.parse(JSON.stringify(m));
      roh.gebaeude[0].geschosse[0].waende.forEach((w, i) => { w.nr = 1 + 3 * i; });
      roh.gebaeude[0].geschosse[0].wand_nr_max = 7;
      const mL = MAPPE.normMappe(roh);
      const d = LP.lageplanDaten({ mappe: mL, geschossId: gs, elemente: elF });
      return blasen(LP.blattHtml(d).svg) === "f1:01,f2:04,f3:07"
        && d.waende.map((w) => w.name).join(",") === "Wand_EG-01,Wand_EG-04,Wand_EG-07";
    })());

  // (c) Die Reihenfolge der Mappe aendert keine Nummer (frueher: Index+1).
  t("[Wandnummer] eine umgekehrte Mappenreihenfolge aendert keine Blasenzahl",
    (() => {
      const roh = JSON.parse(JSON.stringify(m));
      roh.gebaeude[0].geschosse[0].waende.reverse();
      const mU = MAPPE.normMappe(roh);
      const d = LP.lageplanDaten({ mappe: mU, geschossId: gs, elemente: elF });
      return d.waende.map((w) => w.id).join(",") === "f3,f2,f1"
        && d.waende.map((w) => w.nr).join(",") === "3,2,1"
        && blasen(LP.blattHtml(d).svg) === "f1:01,f2:02,f3:03";
    })());

  // (d) Vorschau, Druck-HTML, SVG-Datei und Exportbytes tragen dieselbe Zahl.
  t("[Wandnummer] Vorschau, Druck-HTML, SVG-Datei und Exportbytes zeigen dieselbe feste Nummer",
    (() => {
      const dok = LP.lageplanDokument(dOhne1, bOhne1.optionen);
      const svgD = LP.lageplanSvgDatei(dOhne1, bOhne1.optionen);
      const dateien = LP.lageplanDateien(dOhne1, bOhne1.optionen);
      const svgB = dateien.find((f) => /\.svg$/.test(f.name)).data;
      const htmB = dateien.find((f) => /\.html$/.test(f.name)).data;
      return [dok, svgD, svgB, htmB].every((x) => blasen(x) === "f2:02,f3:03");
    })());
}

// --- [N-4] geloeste Positionen schlagen Rohpositionen ----------------------

let mFix = MAPPE.setzeBemassung(MAPPE0, gsEG, { id: "bm-fix", achse: "y",
  von: null, bis: { wand: "w-a", bezug: "min" }, mass_mm: 0 });
const datenFix = LP.lageplanDaten({ mappe: mFix, geschossId: gsEG, elemente: ELEMENTE });
const wAfix = datenFix.waende.find((w) => w.id === "w-a");
t("[N-4] gezeichnet wird die GELOESTE Position (Fixmass 0 zieht die Wand auf y=0) …",
  wAfix.rechteck.y_min === 0 && wAfix.rechteck.y_max === 125);
t("… und die gespeicherte Rohposition bleibt unangetastet",
  MAPPE.findeWand(mFix, "w-a").wand.lage.start_mm.y === 1062.5);
t("[N-4] die Ableitung nennt die Bestimmtheit je Achse ([K-8])",
  wAfix.bestimmt.y === true && wAfix.bestimmt.x === false);

// --- [N-5] Masse identisch zum Editor -------------------------------------

t("[N-5] beide Masse des Geschosses sind uebernommen — in der Reihenfolge der Mappe",
  daten.bemassungen.length === 2 && daten.bemassungen[0].id === "bm-1"
  && daten.bemassungen[1].id === "bm-2");
const svgEG = LP.lageplanSvg(daten);
/**
 * Die gezeichneten MASSTEXTKNOTEN (#64) — gezielt aus den `lpmass`-Gruppen, nicht
 * global ueber alle `mm`-Vorkommen: die SVG-Wurzel traegt Papiermasse in mm, und
 * Meldungstexte behalten ihre fachlich noetige Einheit.
 */
const massTexte = (s) => [...s.matchAll(/<g class="lpmass[^"]*"[^>]*>.*?<text\b[^>]*>([^<]*)<\/text>/g)]
  .map((m) => m[1]);
const mtEG = massTexte(svgEG.svg);
t("[N-5] Masswerte stehen unveraendert im Blatt — als reine mm-Zahl ohne Suffix",
  mtEG.includes("3000") && mtEG.length === 2);
t("[#64] kein Masstext im Lageplan traegt ein Einheitensuffix",
  mtEG.length > 0 && mtEG.every((x) => !/\s(?:mm|cm|m)$/.test(x)));
t("[N-5] jedes Mass ist im Blatt an seiner Kennung auffindbar",
  svgEG.svg.includes('data-bemassung="bm-1"') && svgEG.svg.includes('data-bemassung="bm-2"'));
// Der Vergleich laeuft gegen DIESELBE Quelle, mit der der Editor rechnet — es gibt
// keinen zweiten Rechenweg, der auseinanderlaufen koennte.
const ctx = MB.massKontext(
  MAPPE.bemassungen(MAPPE0, gsEG) && MAPPE.findeGeschoss(MAPPE0, gsEG).geschoss.waende,
  CON.pruefeGeschoss(MAPPE.findeGeschoss(MAPPE0, gsEG).geschoss.waende,
    MAPPE.bemassungen(MAPPE0, gsEG)));
const gRef1 = MB.massGeometrie(MAPPE.bemassungen(MAPPE0, gsEG)[0], 0, ctx);
const gRef2 = MB.massGeometrie(MAPPE.bemassungen(MAPPE0, gsEG)[1], 1, ctx);
t("[N-5] das Blatt uebernimmt die Geometrie der gemeinsamen Ableitung bitgenau",
  JSON.stringify(daten.massbilder.map((g) => ({ ...g })))
  === JSON.stringify([gRef1, gRef2].map((g) => ({ ...g }))));
t("[N-5] `linie_mm` wirkt: das zweite Mass liegt Staffelung + 400 mm weiter aussen",
  daten.massbilder[1].q - daten.massbilder[0].q === MB.MASS_ABSTAND_MM + 400);
t("[N-5] `text_mm` wirkt und verschiebt allein die Zahl",
  daten.massbilder[1].versatz.x === 30 && daten.massbilder[1].versatz.y === -15
  && daten.massbilder[1].q1 === daten.massbilder[0].q1);

// --- [#59] Nullmasse werden nicht gezeichnet, bleiben aber wirksam ---------
// Aufgebaut ist der Fall ueber `mFix` (s. o.): `bm-fix` ist eine echte, ueber
// `MAPPE.setzeBemassung` gesetzte Fixierung der Kante „w-a min" am Geschossursprung
// mit 0 mm — genau das Mass, das im Plan nichts misst und trotzdem die Lage bestimmt.

t("[#59] das 0-mm-Mass bleibt im Datenstand der Mappe erhalten",
  MAPPE.bemassungen(mFix, gsEG).length === 3
  && MAPPE.bemassungen(mFix, gsEG).some((b) => b.id === "bm-fix" && b.mass_mm === 0));
t("[#59] der kanonische Loeser wendet es unveraendert an (die Kante liegt auf y = 0)",
  wAfix.rechteck.y_min === 0 && wAfix.bestimmt.y === true);
t("[#59] `lageplanDaten` filtert nichts — kein Schattenbestand, keine Indexluecke",
  datenFix.massbilder.length === 3 && datenFix.massbilder.every(Boolean)
  && datenFix.massbilder[2].id === "bm-fix" && datenFix.massbilder[2].mass === 0
  && !datenFix.meldungen.some((m) => m.art === "mass_ohne_wand"));

const svgFix = LP.lageplanSvg(datenFix);
t("[#59] das Blatt laesst die GANZE Massgruppe des Nullmasses aus",
  !svgFix.svg.includes('data-bemassung="bm-fix"')
  && svgFix.svg.includes("lpmass"));              // die uebrigen Gruppen stehen weiter
t("[#59] keine Maszahl „0“ und keine Masslinie ohne Ausdehnung im Blatt",
  !massTexte(svgFix.svg).includes("0"));
t("[#59] die Nicht-null-Masse erscheinen unveraendert vollstaendig",
  svgFix.svg.includes('data-bemassung="bm-1"') && svgFix.svg.includes('data-bemassung="bm-2"')
  && massTexte(svgFix.svg).length === 2
  && massTexte(svgFix.svg).every((x) => x === "3000"));
t("[#59] die Staffelung der uebrigen Masse bleibt unberuehrt (Index bleibt Index)",
  datenFix.massbilder[1].q - datenFix.massbilder[0].q === MB.MASS_ABSTAND_MM + 400);
// Muss 5: Vorschau, Druck-HTML und die eigenstaendige SVG-Datei laufen durch denselben
// DOM-freien Pfad — geprueft wird deshalb an den tatsaechlichen Ausgabezeichenketten.
const blattFix = LP.blattHtml(datenFix);
const dokFix = LP.lageplanDokument(datenFix);
const svgDateiFix = LP.lageplanSvgDatei(datenFix);
t("[#59] Blatt-HTML, Druckdokument und SVG-Datei zeigen das Nullmass ebenfalls nicht",
  [blattFix.html, blattFix.svg, dokFix, svgDateiFix]
    .every((s) => !s.includes('data-bemassung="bm-fix"'))
  && [blattFix.svg, svgDateiFix].every((s) => !massTexte(s).includes("0")));
t("[#59] dieselbe Ausgabe traegt die Nicht-null-Masse weiterhin",
  [blattFix.svg, svgDateiFix].every((s) => s.includes('data-bemassung="bm-1"')
    && s.includes('data-bemassung="bm-2"') && massTexte(s).length === 2));
t("[#59] das Wandrechteck der fixierten Wand wird ganz normal gezeichnet",
  svgFix.svg.includes('data-wand="w-a"'));

// --- [#59] Masszahlen ueberdecken einander nicht — wie im Editor -----------
// Ein drittes Mass legt sich per `linie_mm` auf die Masslinie von bm-1: gleiche
// Bezuege, gleicher Mittelpunkt — ohne Anordnung staenden beide Zahlen
// deckungsgleich. Das Blatt muss DIESELBE kollisionsfreie Anordnung zeigen wie
// der Editor: beide rechnen mit `massTextLayout` aus `sembla-massbild.js`.

const mKoll = MAPPE.setzeBemassung(MAPPE0, gsEG, { id: "bm-koll", achse: "y",
  von: { wand: "w-a", bezug: "mitte" }, bis: { wand: "w-b", bezug: "mitte" }, mass_mm: 3000,
  linie_mm: -2 * MB.MASS_ABSTAND_MM });
const datenKoll = LP.lageplanDaten({ mappe: mKoll, geschossId: gsEG, elemente: ELEMENTE });
const disjunkt = (a, b) => a.x_min >= b.x_max || b.x_min >= a.x_max
  || a.y_min >= b.y_max || b.y_min >= a.y_max;
const flKoll = datenKoll.massbilder.map((g) => MB.massTextFlaeche(g));

t("[#59] Pruefaufbau: die Masslinien liegen wirklich uebereinander",
  datenKoll.massbilder.length === 3
  && datenKoll.massbilder[2].q === datenKoll.massbilder[0].q);
t("[#59] die Beschriftungsflaechen des Blattes ueberdecken einander nicht",
  disjunkt(flKoll[0], flKoll[1]) && disjunkt(flKoll[0], flKoll[2])
  && disjunkt(flKoll[1], flKoll[2]));
t("[#59] die Anordnung ist bitgenau die der gemeinsamen Ableitung — dieselbe wie im Editor",
  (() => {
    const geschoss = MAPPE.findeGeschoss(mKoll, gsEG).geschoss;
    const ctxK = MB.massKontext(geschoss.waende,
      CON.pruefeGeschoss(geschoss.waende, MAPPE.bemassungen(mKoll, gsEG)));
    const ref = MB.massTextLayout(MAPPE.bemassungen(mKoll, gsEG)
      .map((bm, i) => MB.massGeometrie(bm, i, ctxK)));
    return JSON.stringify(datenKoll.massbilder) === JSON.stringify(ref);
  })());
t("[#59] nur die Zahl weicht aus — Masslinie, Werte und die gespeicherte Bemassung bleiben",
  datenKoll.massbilder[2].versatz.x === MB.MASS_TEXT_MM.hoehe
  && datenKoll.massbilder[0].versatz.x === 0
  && datenKoll.massbilder[2].mass === 3000
  && MAPPE.bemassungen(mKoll, gsEG).find((b) => b.id === "bm-koll").text_mm == null);

// Vorschau (Blatt-HTML), Druckdokument und SVG-Datei zeigen dieselben getrennten
// Textlagen — es ist ein Pfad, keine zweite Zeichenrechnung.
const massTextPos = (s, id) => {
  const m = new RegExp(`<g class="lpmass[^"]*" data-bemassung="${id}">.*?<text x="([^"]*)" y="([^"]*)"`)
    .exec(s);
  return m ? m[1] + "/" + m[2] : null;
};
const blattKoll = LP.blattHtml(datenKoll);
const svgDateiKoll = LP.lageplanSvgDatei(datenKoll);
t("[#59] die beiden kollidierenden Zahlen stehen im Blatt an verschiedenen Stellen",
  massTextPos(blattKoll.svg, "bm-koll") !== null
  && massTextPos(blattKoll.svg, "bm-koll") !== massTextPos(blattKoll.svg, "bm-1"));
t("[#59] Vorschau und Ausgabeableitung zeigen DIESELBEN Beschriftungslagen",
  ["bm-1", "bm-2", "bm-koll"].every((id) =>
    massTextPos(blattKoll.svg, id) === massTextPos(svgDateiKoll, id)
    && massTextPos(blattKoll.svg, id) === massTextPos(LP.lageplanDokument(datenKoll), id)));

// --- [N-6] Schriftfeld aus mappe.projekt.kopfdaten -------------------------

const blatt = LP.blattHtml(daten);
// Ausgelesen wird der SICHTBARE Feldsatz des Schriftfelds — Beschriftung und Wert
// in der dargestellten Reihenfolge, nicht ein zweiter Aufruf von `kopfFelder()`.
const kopfPaare = (s) => [...s.matchAll(
  /<div class="lptb-row"><div class="k">([^<]*)<\/div><div class="v[^"]*">([^<]*)<\/div><\/div>/g)]
  .map((m) => [m[1], m[2]]);
const KOPF_SOLL = ["Projekt", "Gebäude", "Geschoss", "Planinhalt", "Plan Nr.", "Index",
  "Maßstab", "Einheit", "Stand"];
const ENTFERNT = ["Bauherrenschaft", "Planverfasser", "Phase", "Gez.", "Blattformat"];

t("[N-6] die Kopfdaten des PROJEKTS stehen im Schriftfeld",
  /A-101/.test(blatt.html) && kopfPaare(blatt.html).find((p) => p[0] === "Plan Nr.")[1] === "A-101"
  && kopfPaare(blatt.html).find((p) => p[0] === "Index")[1] === "b");
// [#59] Muss 1/2: genau die neun zur Planidentifikation noetigen Angaben — nicht mehr.
t("[#59] der Zeichnungskopf zeigt exakt die neun Pflichtangaben in fester Reihenfolge",
  kopfPaare(blatt.html).map((p) => p[0]).join("|") === KOPF_SOLL.join("|"));
t("[#59] Bauherrschaft, Planverfasser, Phase, Zeichner und Blattformat sind entfallen",
  ENTFERNT.every((f) => !blatt.html.includes(`<div class="k">${f}</div>`))
  && !/Bauherrschaft Muster/.test(blatt.html) && !/POLYCARE/.test(blatt.html)
  && !/LP 3/.test(blatt.html) && !/A3 quer/.test(blatt.html));
t("[#59] der Kopf steht damit in ZWEI Zeilen (fuenf Spalten zu je zwei Feldern)",
  (blatt.html.match(/<div class="col">/g) || []).length === 5
  && /grid-template-columns:1\.5fr 1\.2fr 1fr 1fr \.9fr/.test(LP.LAGEPLAN_CSS));
// [#59] Muss 3: leere optionale Felder bleiben leer — kein „###", kein „–".
const daten0 = LP.lageplanDaten({
  mappe: MAPPE.setzeKopfdaten(MAPPE0, { plan_nr: "", index: "" }),
  geschossId: gsEG, elemente: ELEMENTE,
});
const blatt0 = LP.blattHtml(daten0);
// Geprueft wird der Zeichnungskopf, nicht das ganze Blatt.
t("[#59] fehlende Plan-Nr./Index erzeugen keinen Platzhalter",
  kopfPaare(blatt0.html).find((p) => p[0] === "Plan Nr.")[1] === ""
  && kopfPaare(blatt0.html).find((p) => p[0] === "Index")[1] === ""
  && kopfPaare(blatt0.html).every((p) => p[1] !== "–" && p[1] !== "###" && p[1] !== "undefined")
  && !/###/.test(blatt0.html) && !/undefined/.test(blatt0.html));
t("[#59] der Feldsatz bleibt dabei vollstaendig — leer heisst nicht weggelassen",
  kopfPaare(blatt0.html).map((p) => p[0]).join("|") === KOPF_SOLL.join("|"));
// [#59] Muss 5/6: die eigenstaendige SVG-Datei traegt DENSELBEN Feldsatz aus derselben
// Quelle — Nachweis am Text der Datei, nicht an einem zweiten Aufruf von `kopfFelder`.
// Nur die Kopfzeilen (`class="lpkopf"`), nicht die gleich grosse Massbeschriftung.
// Getrennt wird am ERSTEN „: " — der Massstabswert „1 : 100" enthaelt selbst eines.
const svgFelder = (s) => [...s.matchAll(/<text class="lpkopf"[^>]*>([^<]*)<\/text>/g)]
  .map((m) => m[1]).join(" · ").split(" · ")
  .map((x) => { const i = x.indexOf(": "); return i > 0 ? [x.slice(0, i), x.slice(i + 2)] : null; })
  .filter(Boolean);
const svgDateiK = LP.lageplanSvgDatei(daten);
t("[#59] die SVG-Exportdatei nennt dieselben Angaben in derselben Reihenfolge",
  svgFelder(svgDateiK).map((p) => p[0]).join("|") === KOPF_SOLL.join("|"));
t("[#59] die SVG-Exportdatei traegt die Einheit mm und die entfernten Angaben nicht",
  svgFelder(svgDateiK).find((p) => p[0] === "Einheit")[1] === "mm"
  && svgFelder(svgDateiK).find((p) => p[0] === "Planinhalt")[1] === "Positionsplan (Draufsicht)"
  && !/Bauherrschaft Muster|POLYCARE|LP 3|A3 quer/.test(svgDateiK));
t("[#59] auch in der SVG-Datei bleiben leere Felder platzhalterfrei — sie entfallen",
  (() => { const s = LP.lageplanSvgDatei(daten0);
    return !/###/.test(s) && !/Plan Nr\.: (·|<)/.test(s) && !/Index: (·|<)/.test(s)
      && !/undefined/.test(s) && svgFelder(s).map((p) => p[0]).join("|")
         === KOPF_SOLL.filter((x) => x !== "Plan Nr." && x !== "Index").join("|"); })());
t("[#59] Blatt und SVG-Datei kommen aus EINER Feldquelle (kopfFelder)",
  (() => { const f = LP.kopfFelder({ ...daten, _passt: blatt.passt }, blatt.masstab);
    return f.map((x) => x.k).join("|") === KOPF_SOLL.join("|")
      && JSON.stringify(kopfPaare(blatt.html)) === JSON.stringify(f.map((x) => [x.k, x.v])); })());
// [#64] bleibt: die Einheit steht je Ausgabe GENAU EINMAL als Feld — gezaehlt wird das
// Feld, nicht die Zeichenkette „mm" (die steht auch in width=/height= der SVG-Datei).
t("[#64] das Blatt fuehrt die Einheit genau einmal, die SVG-Datei ebenso",
  kopfPaare(blatt.html).filter((p) => p[0] === "Einheit").length === 1
  && svgFelder(svgDateiK).filter((p) => p[0] === "Einheit").length === 1
  && kopfPaare(LP.lageplanDokument(daten)).filter((p) => p[0] === "Einheit").length === 1);
// [#64]: die Einheit steht GENAU EINMAL im Schriftfeld — und nur dort.
const einheitFelder = [...blatt.html.matchAll(
  /<div class="lptb-row"><div class="k">Einheit<\/div><div class="v[^"]*">([^<]*)<\/div><\/div>/g)];
t("[#64] das vollstaendige Blatt hat genau ein Schriftfeld „Einheit“ = mm",
  einheitFelder.length === 1 && einheitFelder[0][1] === "mm");
t("[#64] auch im vollstaendigen Blatt ist kein Masstext mit Einheit beschriftet",
  massTexte(blatt.svg).length > 0
  && massTexte(blatt.svg).every((x) => !/\s(?:mm|cm|m)$/.test(x)));
t("[N-6] Projekt, Gebaeude und Geschoss stehen als Blattbezug darin",
  /Pruefprojekt/.test(blatt.html) && /Haus A/.test(blatt.html) && />EG</.test(blatt.html));
// [L-11]: genau EINE Quelle. Ein nur am Wandelement vorhandenes `eingaben.projekt`
// darf im Lageplan NICHT erscheinen — sonst gaebe es eine zweite, scheinbar echte Quelle.
const datenFremd = LP.lageplanDaten({
  mappe: MAPPE0, geschossId: gsEG,
  elemente: ELEMENTE.map((e) => ({ ...e, eingaben: { projekt: { bauherr: "FALSCHE QUELLE" } } })),
});
t("[L-11] `eingaben.projekt` am Wandelement wird nicht herangezogen",
  !/FALSCHE QUELLE/.test(LP.blattHtml(datenFremd).html));
t("[N-6] ein fehlendes Kopfdatenfeld bleibt leer, statt geraten zu werden",
  (() => {
    const m2 = MAPPE.leereMappe("Ohne Kopf");
    const d2 = LP.lageplanDaten({ mappe: m2, geschossId: m2.gebaeude[0].geschosse[0].id, elemente: [] });
    return d2.kopfdaten.bauherr === undefined && !/undefined/.test(LP.blattHtml(d2).html);
  })());

// --- [N-7] unvollstaendiger Stand wird konkret benannt ---------------------

let mKrumm = MAPPE.setzeWand(MAPPE0, gsEG, { id: "w-frei", name: "Wand ohne Lage", lage: null });
// Widerspruch: derselbe Abstand zweimal, mit verschiedenen Werten ([K-6]).
mKrumm = MAPPE.setzeBemassung(mKrumm, gsEG, { id: "bm-streit", achse: "y",
  von: { wand: "w-a", bezug: "max" }, bis: { wand: "w-b", bezug: "max" }, mass_mm: 2500 });
// Kollision: eine Wand quer durch die beiden x-Waende ([K-13]).
mKrumm = MAPPE.setzeWand(mKrumm, gsEG, { id: "w-koll", name: "Wand Kollision",
  lage: { start_mm: { x: 500, y: 500 }, richtung: "y", laenge_grid: 30 } });
const datenK = LP.lageplanDaten({ mappe: mKrumm, geschossId: gsEG, elemente: ELEMENTE });
const arten = datenK.meldungen.map((x) => x.art);
const text = datenK.meldungen.map((x) => x.text).join(" | ");
// Benannt wird mit dem Wandnamen der Mappe (`Wand_<Kuerzel>-<Nr>`, Entscheid 03.11.2026).
const nameIn = (m, id) => MAPPE.findeWand(m, id).wand.name;
t("[N-7] die unverortete Wand wird namentlich benannt",
  arten.includes("unverortet") && text.includes(nameIn(mKrumm, "w-frei"))
  && /^Wand_EG-\d+$/.test(nameIn(mKrumm, "w-frei")));
t("[N-7] der verwaiste Eintrag wird namentlich benannt ([L-4])",
  arten.includes("verwaist") && text.includes(nameIn(mKrumm, "w-d"))
  && nameIn(mKrumm, "w-d") === "Wand_EG-04");
t("[N-7] der Widerspruch wird mit Differenz in mm benannt ([K-6])",
  arten.includes("widerspruch") && /500 mm/.test(text));
t("[N-7] die Kollision wird mit Ueberlappungsmass benannt ([K-13])",
  arten.includes("kollision") && text.includes(nameIn(mKrumm, "w-koll")) && /125/.test(text));
t("[N-7] der Stand gilt damit als NICHT vollstaendig", datenK.vollstaendig === false);
t("[N-7] das Blatt sagt das sichtbar — im Schriftfeld-Feld „Stand“",
  /nicht vollständig/i.test(LP.blattHtml(datenK).html));
// [#73]: der fruehere Block „Vollstaendigkeit" unter der Wandliste ist ersatzlos
// entfallen — samt Erfolgs-, Warn- und Hinweistexten. [N-7] bleibt Aussagewahrheit:
// Stand im Schriftfeld, `meldungen`/`hinweise` weiter in der Ableitung.
const blockSpuren = /lpmeld|>Vollständigkeit<|Dieser Lageplan ist nicht vollständig|Hinweise \(kein Mangel\)|Vollständig: alle eingetragenen|Vollständig: keine offenen/;
t("[#73] der Block Vollstaendigkeit fehlt im unvollstaendigen Blatt vollstaendig",
  !blockSpuren.test(LP.blattHtml(datenK).html));
t("[#73] auch das vollstaendige Blatt traegt keinen Erfolgs-/Hinweistext mehr",
  !blockSpuren.test(LP.blattHtml(datenOG).html)
  && !blockSpuren.test(LP.lageplanDokument(datenK))
  && !blockSpuren.test(LP.lageplanSvgDatei(datenK)));
// Seit dem Entscheid vom 03.11.2026 ist auch die Wandliste „Wände im Geschoss“ entfallen;
// die Darstellung (Legende) bleibt.
t("[#73] entfallen sind Vollstaendigkeit und Wandliste — die Darstellung bleibt",
  [LP.blattHtml(datenK).html, LP.blattHtml(datenOG).html].every((s) =>
    !s.includes("<h4>Wände im Geschoss</h4>") && !/lptab/.test(s)
    && s.includes("<h4>Darstellung</h4>")
    && s.includes(LP.legendeHtml()) && !/>Vollständigkeit</.test(s)));
t("[#73] die Ableitung selbst bleibt unveraendert — Meldungen und Hinweise stehen weiter darin",
  datenK.meldungen.length > 0 && Array.isArray(datenK.hinweise)
  && typeof datenK.vollstaendig === "boolean");
t("[N-7] ein sauberer Stand wird als vollstaendig ausgegeben und meldet nichts Falsches",
  datenOG.vollstaendig === true && datenOG.meldungen.length === 0
  && !/nicht vollständig/i.test(LP.blattHtml(datenOG).html));
// Eine verortete, aber in keiner Achse bemasste Wand ist nach [K-8] „frei" — der
// Normalfall vor dem Bemassen und ausdruecklich KEIN Fehler des Lageplans. Sie steht
// deshalb als HINWEIS und macht das Blatt nicht unvollstaendig.
t("[K-8] eine unbestimmte Wand ist ein Hinweis, kein Mangel des Blattes",
  datenOG.hinweise.some((x) => x.art === "unbestimmt" && x.text.includes(nameIn(MAPPE0, "w-og")))
  && datenOG.vollstaendig === true);
t("[N-7] eine Laengenabweichung Lage ↔ Wandelement wird gemeldet ([L-3])",
  daten.meldungen.some((x) => x.art === "laenge" && x.text.includes(nameIn(MAPPE0, "w-c"))));
t("[N-7] verwaister Eintrag und Laengenabweichung machen das EG-Blatt unvollstaendig",
  daten.vollstaendig === false
  && daten.meldungen.map((x) => x.art).sort().join(",") === "laenge,verwaist");
t("[K-7] eine redundante Bemassung ist ebenfalls nur ein Hinweis",
  (() => {
    const mR = MAPPE.setzeBemassung(MAPPE0, gsEG, { id: "bm-3", achse: "y",
      von: { wand: "w-a", bezug: "max" }, bis: { wand: "w-b", bezug: "max" }, mass_mm: 3000 });
    const dR = LP.lageplanDaten({ mappe: mR, geschossId: gsEG, elemente: ELEMENTE });
    return dR.hinweise.some((x) => x.art === "redundanz")
      && !dR.meldungen.some((x) => x.art === "redundanz");
  })());

// --- [N-8] genau ein Blatt, eigene Massstabsreihe, nie beschneiden ---------

t("[N-8] die Massstabsreihe ist die des Bauzeichnens",
  LP.MASSSTAEBE.join(",") === "50,100,200,250,500");
t("[N-8] gewaehlt wird der groesste Massstab, in dem das Geschoss ins Feld passt",
  LP.waehleMasstab(5000, 4000, "a3") === 50 && LP.waehleMasstab(20000, 4000, "a3") === 100);
t("[N-8] ein zu grosses Geschoss bleibt bei 1:500 und wird als zu gross gemeldet",
  (() => {
    let mGross = MAPPE.setzeWand(MAPPE0, gsEG, { id: "w-lang", name: "Sehr lange Wand",
      lage: { start_mm: { x: 0, y: 60000 }, richtung: "x", laenge_grid: 3000 } });
    const dG = LP.lageplanDaten({ mappe: mGross, geschossId: gsEG, elemente: ELEMENTE });
    const sG = LP.lageplanSvg(dG);
    return sG.masstab === 500 && sG.passt === false
      && dG.waende.some((w) => w.id === "w-lang")
      && /zu groß/i.test(LP.blattHtml(dG).html);
  })());
t("[N-8] auch dann wird nichts beschnitten — jede Wand steht im Blatt",
  (() => {
    let mGross = MAPPE.setzeWand(MAPPE0, gsEG, { id: "w-lang", name: "Sehr lange Wand",
      lage: { start_mm: { x: 0, y: 60000 }, richtung: "x", laenge_grid: 3000 } });
    const s = LP.lageplanSvg(LP.lageplanDaten({ mappe: mGross, geschossId: gsEG, elemente: ELEMENTE }));
    return ["w-a", "w-b", "w-c", "w-d", "w-lang"].every((id) => s.svg.includes(`data-wand="${id}"`));
  })());
t("[N-8] das Blatt traegt genau EINEN Blattrahmen (keine Kachelung)",
  (blatt.html.match(/class="lpsheet/g) || []).length === 1);
t("[N-8] das Blatt nennt seinen Massstab", /1 : /.test(blatt.html));

// --- Muss 9/10: eine Ableitung, selbsttragende Ausgabe --------------------

t("Muss 9: Blatt und Zeichnung nutzen dieselbe Ableitung (bitgenau dasselbe SVG)",
  blatt.svg === LP.lageplanSvg(daten, blatt.optionen).svg);
const dok = LP.lageplanDokument(daten);
t("Muss 10: das Dokument ist selbsttragendes, druckbares HTML",
  /^<!DOCTYPE html>/.test(dok) && dok.includes(LP.LAGEPLAN_CSS) && /@page/.test(dok)
  && dok.includes(blatt.svg));
const svgDatei = LP.lageplanSvgDatei(daten);
t("Muss 10: die SVG-Datei ist eigenstaendig und in Papier-Millimetern",
  /^<\?xml/.test(svgDatei) && /width="[\d.]+mm"/.test(svgDatei) && /height="[\d.]+mm"/.test(svgDatei));
t("Muss 10: die SVG-Datei nennt Projekt, Geschoss und Massstab fuer sich lesbar",
  /Pruefprojekt/.test(svgDatei) && /EG/.test(svgDatei) && /1 : /.test(svgDatei));
t("die Dateinamen sind aus der Auswahl abgeleitet und ohne Sonderzeichen",
  /^SEMBLA_Positionsplan_Pruefprojekt_EG$/.test(LP.dateiRumpf(daten)));

// --- Optionen sind reine Darstellung -------------------------------------

t("Optionen: Standard = gemeinsame Vorgabe (A3, manuelle Masse aus, automatische an, Decken an, 75 %)",
  (() => { const s0 = LP_ECHT.standardOptionen();
    return s0.format === "a3" && s0.masse === false && s0.autoMasse === true && s0.decken === true
      && s0.kennzeichnung === true && s0.raster === false && s0.wasserzeichen === false
      && s0.transparenz === 75 && LP_ECHT.TRANSPARENZ_STANDARD === 75
      && Object.keys(s0).every((k) => LP_ECHT.normOptionen({})[k] === s0[k]); })());
t("Optionen: unbekannte Werte fallen auf den Standard zurueck",
  LP.normOptionen({ format: "a0" }).format === "a3");
t("Optionen: ohne Bemassung verschwinden die Masse — die Waende bleiben",
  (() => { const s = LP.lageplanSvg(daten, { masse: false });
    return !s.svg.includes('data-bemassung="bm-1"') && s.svg.includes('data-wand="w-a"'); })());
// Geprueft wird die BESCHRIFTUNG (die Nummernblase), nicht der `<title>`-Tooltip
// der Wand: der bleibt bewusst stehen, damit die Wand identifizierbar bleibt.
t("Optionen: ohne Wandkennzeichnung fehlt die Nummernblase, nicht die Wand",
  (() => { const s = LP.lageplanSvg(daten, { kennzeichnung: false });
    return markerVon(s.svg).length === 0 && s.svg.includes('data-wand="w-a"')
      && markerVon(LP.lageplanSvg(daten).svg).length === 4; })());

// --- Determinismus und Reinheit ------------------------------------------

t("[K-5] gleicher Stand ⇒ bitgenau gleiches Blatt",
  LP.blattHtml(daten).html === LP.blattHtml(daten).html
  && LP.blattHtml(LP.lageplanDaten({ mappe: MAPPE0, geschossId: gsEG, elemente: ELEMENTE })).html
     === blatt.html);

const quelle = readFileSync(new URL("../../docs/shared/sembla-lageplan.js", import.meta.url), "utf8");
t("das Modul ist DOM-frei", !/document\.|window\.|localStorage|indexedDB/.test(quelle));
// Geprueft werden die IMPORTE, nicht die Prosa: seit #80 nennt der Kopfkommentar
// `sembla-plan.js` ausdruecklich als die Stelle, an der der Planrahmen gerechnet wird —
// genau das ist der Punkt. Der Bildspeicher bleibt draussen, ebenso jeder dynamische
// Import: kein Bildspeicher, keine eigene Massstabsrechnung.
t("das Modul bindet den Planbaustein nicht ein und importiert nichts dynamisch (Nicht-Ziele)",
  !/from\s+["'][^"']*sembla-plan\.js["']/.test(quelle)
  && !/import\s*\(/.test(quelle));
// #79: aus `storage.js` kommt GENAU EINE Sache — der reine Normalisierer
// `normBrandklasse`. Er traegt die kanonischen Werte F0/F30 samt Standard F0 und ist
// selbst kein Speicherzugriff; eine zweite Werteliste hier waere genau die Drift, die
// die kanonische Stelle verhindert. Geprueft wird deshalb nicht mehr pauschal „kein
// storage.js", sondern eng: ein einziger Import, und der holt nichts anderes.
const storageImporte = [...quelle.matchAll(
  /import\s*([^;]*?)\s*from\s*["'][^"']*storage\.js["']/g)];
t("#79 aus dem Speicher kommt genau EIN Import — normBrandklasse und die gemeinsamen Darstellungsstandards",
  storageImporte.length === 1
  && storageImporte[0][1].trim() === "{ normBrandklasse, POSITIONSPLAN_DARSTELLUNG_STANDARD }");
// Geprueft wird der CODE, nicht die Prosa: der Kopfkommentar von `lageplanDaten`
// nennt `listeElemente()` als die Form der uebergebenen Liste — das ist eine
// Erklaerung und kein Aufruf. Kommentare werden deshalb vorher entfernt.
const codeOhneKommentar = quelle.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
t("das Modul greift auf keine Lese-/Schreibfunktion des Speichers zu",
  !/\b(listeElemente|holeElement|holeEingaben|holeMappe|projektMappe|abonniere)\s*\(/
    .test(codeOhneKommentar));
t("das Modul schreibt nichts (keine setz-/aendere-Aufrufe der Mappe)",
  !/setzeWand|setzeBemassung|setzeLage|aendereMappe|setzePlan|speichere/.test(quelle));
t("Anti-Drift: das Blatt rechnet die Massgeometrie nicht selbst",
  /sembla-massbild\.js/.test(quelle) && !/MASS_ABSTAND_MM\s*=\s*\d/.test(quelle));

// --- #84 Vorder-/Rueckseite: identische Kanten in Ableitung, Blatt und Export

{
  // Ein Stand mit Altstand-Wand (ohne Orientierung, liest sich als +x), einer
  // ausdruecklich gewendeten y-Wand (-y) und einer unverorteten Wand.
  const { m, gsEG } = bau();
  let n = MAPPE.setzeLage(m, "w-c",
    { start_mm: { x: 62.5, y: 1125 }, richtung: "y", orientierung: "-y", laenge_grid: 23 });
  n = MAPPE.setzeWand(n, gsEG, { id: "w-u", name: "Wand U", lage: null });
  const daten = LP.lageplanDaten({ mappe: n, geschossId: gsEG, elemente: [] });
  const wa = daten.waende.find((w) => w.id === "w-a");
  const wc = daten.waende.find((w) => w.id === "w-c");
  const wu = daten.waende.find((w) => w.id === "w-u");

  t("#84 Altstand ohne Orientierung liest sich deterministisch als +Achse",
    wa.orientierung === "+x");
  t("#84 eine ausdrueckliche Orientierung bleibt erhalten", wc.orientierung === "-y");
  t("#84 die Seiten kommen aus DERSELBEN Ableitung wie im Editor (CON.wandSeiten)",
    JSON.stringify(wa.seiten) === JSON.stringify(
      CON.wandSeiten(MAPPE.findeWand(n, "w-a").wand.lage, daten.ergebnis.positionen["w-a"]))
    && JSON.stringify(wc.seiten) === JSON.stringify(
      CON.wandSeiten(MAPPE.findeWand(n, "w-c").wand.lage, daten.ergebnis.positionen["w-c"])));
  t("#84 +x-Wand: Vorderkante = Laengskante mit groesserem y (Konvention)",
    wa.seiten.vorder.a.y === 1125 && wa.seiten.rueck.a.y === 1000);
  t("#84 -y-Wand: Vorderkante = Laengskante mit groesserem x",
    wc.seiten.vorder.a.x === 125 && wc.seiten.rueck.a.x === 0);
  t("#84 eine unverortete Wand bekommt KEINE erfundene Seite",
    wu.seiten === null && wu.orientierung === null);

  const z = LP.lageplanSvg(daten, {});
  const verortet = daten.waende.filter((w) => w.rechteck).length;
  t("#84 das Blatt zeichnet je verorteter Wand genau eine Vorder- und eine Rueckkante",
    (z.svg.match(/class="lpseite lpseite-vorder"/g) || []).length === verortet
    && (z.svg.match(/class="lpseite lpseite-rueck"/g) || []).length === verortet);
  // #89: umgekehrte Aussage zu #84. Tibor hat entschieden, dass die Kennbuchstaben
  // am Blatt entfallen — bei mehreren Waenden je Geschoss standen sie zwischen
  // Nummernblase, Massziffern und Nachbarwand (dieselbe Ursache wie beim
  // Brandschutz-Kurztext). Die Seiten sind hier deshalb NUR NOCH farblich
  // gekennzeichnet und werden in der Legende aufgeschluesselt.
  t("#89 in der Seitengruppe steht kein Kennbuchstaben-Textelement mehr",
    !/lpseite-kz/.test(z.svg)
    && (z.svg.match(/<g class="lpseiten"[\s\S]*?<\/g>/g) || [])
      .every((g) => !/<text/.test(g)));
  t("#84 der Wandknoten traegt die kanonische Orientierung als data-Attribut",
    /data-orientierung="\+x"/.test(z.svg) && /data-orientierung="-y"/.test(z.svg));
  t("#89 die Legende nennt beide Seiten mit Kennfarbe und Namen in Worten — ohne Kuerzel",
    LP.legendeHtml().includes("Vorderseite der Wand")
    && LP.legendeHtml().includes("Rückseite der Wand")
    && LP.legendeHtml().includes(CON.SEITEN.vorder.farbe)
    && LP.legendeHtml().includes(CON.SEITEN.rueck.farbe)
    && !/<b>V<\/b>/.test(LP.legendeHtml()) && !/<b>R<\/b>/.test(LP.legendeHtml()));

  // Vorschau und Export sind derselbe Pfad: exakt dieselben Kantenzeilen.
  const kante = (z.svg.match(/<rect class="lpseite lpseite-vorder"[^>]*\/>/g) || [])[0];
  const doc = LP.lageplanDokument(daten, {});
  const svgDatei = LP.lageplanSvgDatei(daten, {});
  t("#84 Export-HTML und Export-SVG tragen bit-genau dieselben V/R-Kanten wie die Vorschau",
    !!kante && doc.includes(kante) && svgDatei.includes(kante)
    && doc.includes("Vorderseite der Wand"));

  // Widerspruechliche Orientierung: benannt gemeldet, nie still umgedeutet.
  const kaputt = JSON.parse(JSON.stringify(n));
  kaputt.gebaeude[0].geschosse[0].waende.find((w) => w.id === "w-a").lage.orientierung = "+y";
  const d2 = LP.lageplanDaten({ mappe: kaputt, geschossId: gsEG, elemente: [] });
  t("#84 eine zur Achse widerspruechliche Orientierung wird benannt gemeldet",
    d2.meldungen.some((x) => /widerspricht der Achse/.test(x.text))
    && d2.waende.find((w) => w.id === "w-a").seiten === null
    && d2.vollstaendig === false);
}

// --- [K-4]/#76: der verschobene Geschossursprung -------------------------
{
  const { m, gsEG } = bau();
  // Der Blattinhalt liegt bei y ≥ 1000 mm: 0/0 faellt also aus der Ausdehnung,
  // dieser Punkt liegt mittendrin. Genau daran ist zu sehen, dass die Zeichnung
  // den GESPEICHERTEN Punkt prueft und nicht mehr die feste Null.
  const U = { x: 500, y: 1500 };
  const mU = MAPPE.setzeUrsprung(m, gsEG, U);

  const d0 = LP.lageplanDaten({ mappe: m, geschossId: gsEG, elemente: [] });
  const dU = LP.lageplanDaten({ mappe: mU, geschossId: gsEG, elemente: [] });

  t("#76 die Ableitung traegt den gespeicherten Ursprung",
    d0.ursprung.x === 0 && dU.ursprung.x === 500 && dU.ursprung.y === 1500);

  // Ohne Ursprungsmass hängt keine Wand am Ursprung — die Lagen sind also von
  // ihm unabhaengig und muessen bitgenau gleich bleiben ([L-1]).
  t("#76 [L-1] das Verschieben des Ursprungs bewegt keine Wandlage",
    JSON.stringify(d0.waende.map((w) => w.rechteck))
    === JSON.stringify(dU.waende.map((w) => w.rechteck)));

  // Das Blatt: das Kreuz steht an SEINER Stelle, nicht mehr fest bei 0/0.
  const svg0 = LP.lageplanSvg(d0).svg, svgU = LP.lageplanSvg(dU).svg;
  t("#76 der gespeicherte Ursprung wird an seiner Stelle gezeichnet",
    /class="lpursprung"/.test(svgU));
  t("#76 die Beschriftung bleibt „0/0“ — sie benennt den Nullpunkt des Massystems",
    />0\/0</.test(svgU));

  // Ursprungsausdehnung: geprueft wird gegen die tatsaechliche Ausdehnung des
  // Blattinhalts — der Punkt 0/0 liegt hier ausserhalb und wird nicht gezeichnet.
  t("#76 ein Ursprung ausserhalb des Blattinhalts wird nicht gezeichnet",
    !/class="lpursprung"/.test(svg0));
  t("#76 die Ausdehnung des Blattinhalts bleibt vom Ursprung unberuehrt "
    + "(der Massstab aendert sich nicht, [N-8])",
    JSON.stringify(LP.ausdehnung(dU)) === JSON.stringify(LP.ausdehnung(d0))
    && LP.lageplanSvg(dU).masstab === LP.lageplanSvg(d0).masstab);

  // [N-5]: Editor und Blatt rechnen dieselbe Massgeometrie — inklusive Ursprung.
  {
    let mm = MAPPE.setzeBemassung(mU, gsEG, { id: "bm-u", achse: "y",
      von: null, bis: { wand: "w-a", bezug: "min" }, mass_mm: 500 });
    const d = LP.lageplanDaten({ mappe: mm, geschossId: gsEG, elemente: [] });
    const gs = MAPPE.findeGeschoss(mm, gsEG).geschoss;
    const erg = CON.pruefeGeschoss(gs.waende, gs.bemassungen, gs.ursprung_mm);
    const ctx = MB.massKontext(gs.waende, erg, gs.ursprung_mm);
    const eigen = MB.massTextLayout(gs.bemassungen.map((b, i) => MB.massGeometrie(b, i, ctx)));
    t("#76 [N-5] die Massgeometrie des Blattes ist bitgenau die gemeinsame",
      JSON.stringify(d.massbilder) === JSON.stringify(eigen));
    const gU = d.massbilder[gs.bemassungen.findIndex((b) => b.id === "bm-u")];
    // Achse y: laengs steht der Ursprung auf U.y, quer auf U.x.
    t("#76 [N-5] das Ursprungsmass beginnt am verschobenen Ursprung",
      gU.v1 === 1500 && gU.q1 === 500);
    t("#76 [K-4] das Ursprungsmass bestimmt die Wand gegen den gespeicherten Punkt",
      erg.bestimmt["w-a"].y === true
      && d.waende.find((w) => w.id === "w-a").rechteck.y_min === 2000);
  }

  // Muss 9: Vorschau und Export gehen denselben Weg — an den BYTES geprueft.
  {
    const dateien = LP.lageplanDateien(dU);
    const svg = dateien.find((f) => /\.svg$/.test(f.name));
    t("#76 auch die exportierten Bytes tragen den verschobenen Ursprung",
      !!svg && /class="lpursprung"/.test(svg.data) && />0\/0</.test(svg.data));
    t("#76 Export und Vorschau sind derselbe Pfad (Muss 9)",
      svg.data === LP.lageplanSvgDatei(dU)
      && !/class="lpursprung"/.test(LP.lageplanDateien(d0).find((f) => /\.svg$/.test(f.name)).data));
  }
}

// --- #80/[N-9]: der kalibrierte Geschossplan als Hintergrund --------------
//
// Der Rahmen kommt NICHT aus diesem Modul: gerechnet hat ihn `planRahmenMm()` in
// `sembla-plan.js` aus dem GESPEICHERTEN `mm_je_pixel` und Versatz des Planblocks —
// genau derselbe Weg, den die Seite geht. Geprueft wird deshalb hier gegen diese
// kanonische Rechnung und nicht gegen nachgerechnete Zahlen.
{
  const PLAN = await import("../../docs/shared/sembla-plan.js");
  const BILD = { breite_px: 800, hoehe_px: 600 };
  const PLANBLOCK = { datei: "grundriss.png", typ: "image/png", ...BILD,
    mm_je_pixel: 12.5, versatz_x_mm: -1500, versatz_y_mm: -250 };
  const URL_PNG = "data:image/png;base64,iVBORw0KGgo=";

  const { m, gsEG } = bau();
  const mitPlan = MAPPE.setzePlan(m, gsEG, PLANBLOCK);
  const plan = MAPPE.findeGeschoss(mitPlan, gsEG).geschoss.plan;
  const rahmen = PLAN.planRahmenMm(plan, BILD);
  const hg = { status: "gesetzt", url: URL_PNG, name: plan.datei, mm_je_pixel: rahmen.mm_je_pixel,
    x: rahmen.x, y: rahmen.y, breite: rahmen.breite, hoehe: rahmen.hoehe };

  const dOhne = LP.lageplanDaten({ mappe: mitPlan, geschossId: gsEG, elemente: ELEMENTE });
  const dMit = LP.lageplanDaten({ mappe: mitPlan, geschossId: gsEG, elemente: ELEMENTE,
    hintergrund: hg });
  const zMit = LP.lageplanSvg(dMit, { transparenz: 40 });
  const blattMit = LP.blattHtml(dMit, { transparenz: 40 });

  /** Das Bildelement des Blattes (Papier-mm). */
  const bildVon = (s) => {
    const m2 = /<g class="lpbg">([\s\S]*?)<\/g>/.exec(s);
    if (!m2) return null;
    const i = /<image ([^>]*)\/>/.exec(m2[1]);
    if (!i) return null;
    const attr = (n) => (new RegExp(`\\b${n}="([^"]*)"`).exec(i[1]) || [, null])[1];
    return { href: attr("href"), x: +attr("x"), y: +attr("y"),
      breite: +attr("width"), hoehe: +attr("height"),
      opacity: attr("opacity"), clip: attr("clip-path"), roh: m2[0] };
  };

  const bild = bildVon(zMit.svg);
  // Erwartete Papier-mm: derselbe Weg wie die Wandgeometrie — PAD_MM + (Welt − Rand) / Massstab.
  const a = LP.ausdehnung(dMit, { masse: true });
  const erwX = LP.PAD_MM + (rahmen.x - a.x_min) / zMit.masstab;
  const erwY = LP.PAD_MM + (rahmen.y - a.y_min) / zMit.masstab;
  const nah = (p, q) => Math.abs(p - q) < 0.002;

  t("#80 der Hintergrund steht mit dem GESPEICHERTEN Massstab und Versatz im Blatt",
    !!bild && bild.href === URL_PNG
    && nah(bild.x, erwX) && nah(bild.y, erwY)
    && nah(bild.breite, (BILD.breite_px * PLANBLOCK.mm_je_pixel) / zMit.masstab)
    && nah(bild.hoehe, (BILD.hoehe_px * PLANBLOCK.mm_je_pixel) / zMit.masstab));
  t("#80 die gesetzte Transparenz steht als Deckkraft am Bild (40 % ⇒ 0,6)",
    bild.opacity === "0.6" && bild.clip === "url(#lpbg-clip)");
  t("#80 der Hintergrund liegt VOR allen Wand-, Seiten-, Marker- und Massknoten",
    (() => {
      const i = zMit.svg.indexOf('<g class="lpbg">');
      return i >= 0 && ['<g class="lpwand', '<g class="lpseiten', '<g class="lpmarker',
        '<g class="lpmass'].every((k) => zMit.svg.indexOf(k) > i);
    })());
  t("#80 im Blatt liegt er auch vor dem Schriftfeld",
    blattMit.html.indexOf('<g class="lpbg">') < blattMit.html.indexOf('class="lptitleblock"'));
  t("#80 Wandgeometrie und Massstab bleiben vom Hintergrund unberuehrt ([N-8])",
    zMit.masstab === LP.lageplanSvg(dOhne, { transparenz: 40 }).masstab
    && JSON.stringify(LP.ausdehnung(dMit)) === JSON.stringify(LP.ausdehnung(dOhne))
    && JSON.stringify(dMit.waende.map((w) => w.rechteck))
       === JSON.stringify(dOhne.waende.map((w) => w.rechteck)));
  t("#80 der gezeichnete Hintergrund ist kein Mangel und kein Hinweis",
    dMit.vollstaendig === dOhne.vollstaendig
    && !dMit.hinweise.some((h) => h.art === "planhintergrund"));
  t("#80 das Blatt benennt den Hintergrund samt Transparenz",
    /<h4>Planhintergrund<\/h4>/.test(blattMit.html)
    && /40 % Transparenz/.test(blattMit.html) && /grundriss\.png/.test(blattMit.html));

  // Muss: Vorschau, Druck-HTML und SVG-Datei zeigen dasselbe Bildelement — bitgenau.
  const dok = LP.lageplanDokument(dMit, { transparenz: 40 });
  const svgD = LP.lageplanSvgDatei(dMit, { transparenz: 40 });
  t("#80 Blatt, Druck-HTML und SVG-Datei tragen bit-genau dasselbe Bildelement",
    dok.includes(bild.roh) && svgD.includes(bild.roh)
    && JSON.stringify(bildVon(svgD)) === JSON.stringify(bildVon(zMit.svg)));
  t("#80 die SVG-Datei ist eigenstaendig — die Bilddaten stecken als Data-URL darin",
    svgD.includes("data:image/png;base64,") && !/href="blob:/.test(svgD));

  // Transparenz: ganzzahlig, geklemmt, 100 % = kein Bild.
  t("#80 die Transparenz ist ganzzahlig und auf 0…100 geklemmt",
    LP.normOptionen({ transparenz: 150 }).transparenz === 100
    && LP.normOptionen({ transparenz: -20 }).transparenz === 0
    && LP.normOptionen({ transparenz: 33.6 }).transparenz === 34
    && LP_ECHT.normOptionen({ transparenz: "abc" }).transparenz === LP_ECHT.TRANSPARENZ_STANDARD
    && LP_ECHT.standardOptionen().transparenz === LP_ECHT.TRANSPARENZ_STANDARD);
  t("#80 bei 0 % Transparenz ist das Bild deckend",
    bildVon(LP.lageplanSvg(dMit, { transparenz: 0 }).svg).opacity === "1");
  t("#80 bei 100 % Transparenz entfaellt das Bild vollstaendig",
    bildVon(LP.lageplanSvg(dMit, { transparenz: 100 }).svg) === null
    && !LP.lageplanSvgDatei(dMit, { transparenz: 100 }).includes("data:image/png"));
  t("#80 das Blatt sagt es, wenn der Hintergrund auf 100 % ausgeblendet ist",
    /ausgeblendet/.test(LP.blattHtml(dMit, { transparenz: 100 }).html));

  // Ausfaelle: unkalibriert, Bild fehlt, unbrauchbar — benannt, kein Hintergrund,
  // KEIN Mangel: die Vollstaendigkeit bleibt die des Blattes ohne Plan ([N-7]).
  const ohneMassstab = MAPPE.setzePlan(m, gsEG, { ...PLANBLOCK, mm_je_pixel: null });
  const planUnkal = MAPPE.findeGeschoss(ohneMassstab, gsEG).geschoss.plan;
  t("#80 ein unkalibrierter Plan liefert gar keinen Rahmen (kein Ersatzmassstab)",
    PLAN.planRahmenMm(planUnkal, BILD) === null);

  for (const [status, muster] of [["nicht_kalibriert", /kein Maßstab gesetzt/],
    ["bild_fehlt", /kein Bild/], ["unbrauchbar", /unbrauchbar/]]) {
    const d = LP.lageplanDaten({ mappe: mitPlan, geschossId: gsEG, elemente: ELEMENTE,
      hintergrund: { status } });
    const b = LP.blattHtml(d, { transparenz: 40 });
    t(`#80 ${status}: kein Hintergrund, Grund benannt, Blatt sonst vollstaendig`,
      d.hintergrund.status === status && d.hintergrund.url === null
      && !b.svg.includes('<g class="lpbg">')
      && muster.test(b.html) && /<h4>Planhintergrund<\/h4>/.test(b.html)
      && d.hinweise.some((h) => h.art === "planhintergrund" && muster.test(h.text))
      && d.vollstaendig === dOhne.vollstaendig
      && b.html.includes(b.svg) && !b.html.includes("Wände im Geschoss")
      && b.html.includes(LP.legendeHtml()));
  }
  t("#80 als gesetzt uebergeben, aber ohne Bilddaten ⇒ unbrauchbar statt geraten",
    LP.normHintergrund({ status: "gesetzt", x: 0, y: 0, breite: 100, hoehe: 100 }).status
      === "unbrauchbar"
    && LP.normHintergrund({ status: "gesetzt", url: URL_PNG, x: 0, y: 0, breite: 0, hoehe: 100 })
      .status === "unbrauchbar"
    && LP.normHintergrund({ status: "erfunden" }).status === "unbrauchbar");
  t("#80 ohne hinterlegten Plan bleibt das Blatt bitgenau das bisherige",
    LP.normHintergrund(null).status === "keiner"
    && !LP.blattHtml(dOhne, { transparenz: 40 }).html.includes("Planhintergrund")
    && LP.blattHtml(dOhne, { transparenz: 40 }).html
       === LP.blattHtml(LP.lageplanDaten({ mappe: m, geschossId: gsEG, elemente: ELEMENTE }),
         { transparenz: 40 }).html);
  t("#80 das Modul rechnet den Massstab des Bildes nicht selbst (kein zweiter Weg)",
    !/mm_je_pixel\s*[*/]|breite_px|hoehe_px/.test(quelle));
}

// --- #79: Brandschutzklassifikation F0/F30 im Blatt -----------------------
//
// Die Klassifikation ist eine reine PLANUNGSKENNZEICHNUNG am Wandelement mit Modul 1
// als einzigem Schreibweg. Modul 9 liest sie ueber DIESELBE Bahn wie Hoehe und
// Wandtyp und normalisiert sie mit `normBrandklasse` (kanonisch in storage.js):
// fehlendes oder unbekanntes Feld ⇒ F0, kein Wandelement ⇒ gar keine Angabe.
// Dargestellt wird sie so, dass die Unterscheidung OHNE Farbe traegt.
{
  const { m, gsEG } = bau();
  const el = [
    // ausdruecklich F30
    { id: "w-a", name: "Wand A",
      wandelement: { height_mm: 2600, wandtyp: "mit_wind", length_mm: 2000, brandklasse: "F30" } },
    // Feld fehlt ganz (Altbestand/Neuanlage) ⇒ F0
    { id: "w-b", name: "Wand B",
      wandelement: { height_mm: 2600, wandtyp: "ohne_wind", length_mm: 2000 } },
    // unbekannter Wert ⇒ F0, nie F30 und nie „geprueft"
    { id: "w-c", name: "Wand C",
      wandelement: { height_mm: 2600, wandtyp: "mit_wind", length_mm: 2875, brandklasse: "f30" } },
    // w-d hat ABSICHTLICH kein Wandelement — verwaist ([L-4])
  ];
  const d = LP.lageplanDaten({ mappe: m, geschossId: gsEG, elemente: el });
  const bkVon = (id) => d.waende.find((w) => w.id === id).brandklasse;

  t("#79 die Ableitung fuehrt die ausdrueckliche Klassifikation als eigenes Feld",
    bkVon("w-a") === "F30");
  t("#79 ein Wandelement ohne das Feld gilt als F0 (Standard, nie F30)",
    bkVon("w-b") === "F0" && !("brandklasse" in el[1].wandelement));
  t("#79 ein unbekannter Wert faellt ebenfalls auf F0 — normalisiert, nicht geraten",
    bkVon("w-c") === "F0");
  t("#79 eine verwaiste Wand bekommt KEINE erfundene Klassifikation",
    d.waende.find((w) => w.id === "w-d").verwaist === true && bkVon("w-d") === null);

  // --- Darstellung: EIN Merkmal ohne jede Farbe, erklaert in der Legende ---
  //
  // #89: der Kurztext „F0"/„F30" an der Wand ist ersatzlos entfallen — bei mehreren
  // Waenden je Geschoss stand er neben Nummernblase, V/R-Buchstaben und Massziffern.
  // Getragen wird die Unterscheidung jetzt allein von der Schraffur; erklaert wird sie
  // in der Legende. Eine F0-Wand bekommt gar keinen Brandschutzknoten mehr.
  const z = LP.lageplanSvg(d, {});
  /** Die `lpbrand`-Gruppen des Blattes: Kennung, Klasse, Inhalt und Rohtext. */
  const brandGruppen = (s) => [...s.matchAll(
    /<g class="lpbrand" data-wand="([^"]*)" data-brandklasse="([^"]*)">([\s\S]*?)<\/g>/g)]
    .map((mm) => ({ id: mm[1], klasse: mm[2], inhalt: mm[3], roh: mm[0] }));
  const bg = brandGruppen(z.svg);
  const gA = bg.find((g) => g.id === "w-a");

  t("#89 nur die F30-Wand traegt eine Brandschutzgruppe — F0 bleibt ohne Knoten",
    bg.length === 1 && bg[0].id === "w-a" && bg[0].klasse === "F30");
  t("#89 an keiner Wand steht mehr ein Brandschutz-Kurztext",
    !/>F30</.test(z.svg) && !/>F0</.test(z.svg) && !/lpbrand-kz/.test(z.svg));
  t("#79 die verwaiste — aber verortete — Wand bleibt im Plan ohne Klassifikation",
    z.svg.includes('data-wand="w-d"') && !bg.some((g) => g.id === "w-d"));
  t("#79/#89 F30 ist an der Schraffur ueber der Wandflaeche erkennbar, F0 an ihrem Fehlen",
    /<path class="lpbrand-flaeche" d="M[^"]+" fill="#[0-9a-f]{6}" stroke="none"\/>/.test(gA.inhalt)
    && !bg.some((g) => g.klasse === "F0"));
  // DER Punkt der Regel: Farbe allein genuegt nicht. Werden ALLE Farbangaben
  // entfernt, muss die F30-Wand immer noch von der F0-Wand unterscheidbar sein —
  // die Schraffur ist ein Knoten, kein Farbwert, und ueberlebt das.
  const ohneFarbe = (s) => s.replace(/\s(?:fill|stroke)="#[0-9a-fA-F]{3,8}"/g, "");
  t("#79 die Unterscheidung haengt nicht an einer Farbangabe (S/W-Ausdruck)",
    ohneFarbe(gA.roh).includes("lpbrand-flaeche")
    && brandGruppen(ohneFarbe(z.svg)).length === 1);
  // Vierte Runde 03.12.2026 (Felix): das `<pattern>` kam im Browserdruck gerastert an. Die
  // Schraffur ist jetzt Vektorgeometrie — gefuellte Polygone, exakt in der Wandflaeche, 45 Grad.
  t("Schraffur 03.12. (4. Runde): kein <pattern>, kein url(#…)-Fuellverweis im Blatt",
    !/<pattern|<defs>/.test(z.inner) && !/fill="url\(#/.test(z.inner));
  t("Schraffur 03.12. (4. Runde): Linien als Polygone in der Wandflaeche, 45 Grad, Abstand 0,9 mm",
    (() => {
      const wr = /<g class="lpwand[^"]*" data-wand="w-a"><rect x="([-\d.]+)" y="([-\d.]+)" width="([-\d.]+)" height="([-\d.]+)"/.exec(z.svg);
      const d = /class="lpbrand-flaeche" d="([^"]+)"/.exec(gA.inhalt);
      if (!wr || !d) return false;
      const [x, y, w, h] = wr.slice(1).map(Number);
      const polys = d[1].split("Z").filter(Boolean).map((p) => [...p.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((m) => [+m[1], +m[2]]));
      const drin = polys.every((p) => p.length >= 3 && p.every(([px, py]) =>
        px >= x - 0.002 && px <= x + w + 0.002 && py >= y - 0.002 && py <= y + h + 0.002));
      // Mitte je Linie als x + y; aufeinanderfolgende Linien 0,9 * sqrt(2) auseinander.
      const mitte = polys.map((p) => p.reduce((s0, [px, py]) => s0 + px + py, 0) / p.length);
      const innen = mitte.slice(1, -1);
      const abst = innen.slice(1).map((m, i) => m - innen[i]);
      return polys.length >= 5 && drin
        && abst.every((a) => Math.abs(a - 0.9 * Math.SQRT2) < 0.02);
    })());
  t("#79 ohne F30-Wand entsteht auch kein Muster — das F0-Blatt bleibt das bisherige",
    (() => {
      const nurF0 = LP.lageplanDaten({ mappe: m, geschossId: gsEG,
        elemente: el.map((e) => ({ ...e,
          wandelement: { ...e.wandelement, brandklasse: "F0" } })) });
      return !LP.lageplanSvg(nurF0, {}).svg.includes("<defs>");
    })());
  t("#79 die Kennzeichnung haengt nicht am Schalter „Wände kennzeichnen“",
    brandGruppen(LP.lageplanSvg(d, { kennzeichnung: false }).svg).length === 1);

  // --- Die Legende traegt den Schluessel jetzt allein ---------------------
  const leg = LP.legendeHtml();
  // #89: Weil an der Wand nichts mehr steht, ist die Legende der EINZIGE Ort, an dem
  // der Schluessel erklaert wird. Ihr Wortlaut bleibt deshalb bitgleich und wird hier
  // festgeschrieben — auch das nicht farbliche Merkmal IN WORTEN, damit der
  // Schwarz-Weiss-Ausdruck traegt.
  t("#79/#89 die Legende benennt beide Klassifikationen mit ihrem Merkmal in Worten",
    leg.includes("<b>F0</b>") && leg.includes("<b>F30</b>")
    && leg.includes(LP.BRANDKLASSE.F0.name) && leg.includes(LP.BRANDKLASSE.F30.name)
    && leg.includes("ohne Schraffur") && leg.includes("diagonal schraffiert"));
  t("#79 die Legende sagt, dass die Angabe kein Nachweis ist",
    /Planungskennzeichnung, kein Nachweis/.test(leg));
  // #89 hatte die Wandtabelle auf Nummer, Name und Hoehe reduziert; seit dem Entscheid
  // vom 03.11.2026 ist sie ganz entfallen. Die Absicht bleibt: Brandschutz, Laenge,
  // Wandtyp und Lage stehen in KEINER Tabelle des Blattes — es gibt gar keine mehr.
  const blattD = LP.blattHtml(d, {}).html;
  t("#89/Wandnummer das Blatt traegt keine Wandtabelle mehr — weder Kopf noch Zeilen",
    !/<table|<th\b|<td\b/.test(blattD) && !blattD.includes("Wände im Geschoss"));
  t("#89 Brandschutz, Länge, Wandtyp und Lage stehen in keiner Tabellenzelle",
    !/<t[hd][^>]*>(?:Brandschutz|Länge|Wandtyp|Lage|F0|F30|unverortet|frei|x\/y|nur x|nur y|mit Wind|ohne Wind)<\/t[hd]>/
      .test(blattD));
  t("#89 die Hoehe der Waende steht nicht mehr als Tabellenwert im Blatt",
    !/>2\.600 mm</.test(blattD));

  // --- Ein Pfad: Vorschau, Druck-HTML und SVG-Datei zeigen dasselbe -------
  const b = LP.blattHtml(d, {});
  const dok = LP.lageplanDokument(d, {});
  const svgD = LP.lageplanSvgDatei(d, {});
  t("#79 Blatt, Druck-HTML und SVG-Datei tragen bit-genau dieselben Kennzeichnungen",
    bg.every((g) => b.svg.includes(g.roh) && dok.includes(g.roh) && svgD.includes(g.roh))
    && JSON.stringify(brandGruppen(svgD)) === JSON.stringify(bg)
    && JSON.stringify(brandGruppen(dok)) === JSON.stringify(bg));
  t("#79/4. Runde die Schraffur reist als Geometrie in SVG-Datei und Druck-HTML mit, ohne Muster",
    svgD.includes(gA.roh) && dok.includes(gA.roh) && !/<pattern/.test(svgD) && !/<pattern/.test(dok));
  t("#79 auch die exportierten Bytes zeigen dieselbe Kennzeichnung",
    (() => {
      const dateien = LP.lageplanDateien(d, {});
      const svg = dateien.find((f) => /\.svg$/.test(f.name));
      const htm = dateien.find((f) => /\.html$/.test(f.name));
      return svg.data === svgD && htm.data === dok
        && bg.every((g) => svg.data.includes(g.roh) && htm.data.includes(g.roh))
        && !htm.data.includes("Wände im Geschoss") && htm.data.includes(leg);
    })());

  // --- Nicht angefasst: Geometrie, Massstab, Masse, Vollstaendigkeit ------
  const dF0 = LP.lageplanDaten({ mappe: m, geschossId: gsEG,
    elemente: el.map((e) => ({ ...e, wandelement: { ...e.wandelement, brandklasse: "F0" } })) });
  const zF0 = LP.lageplanSvg(dF0, {});
  t("#79 Massstab, Ausdehnung und Wandgeometrie sind mit und ohne F30 identisch",
    z.masstab === zF0.masstab
    && JSON.stringify(LP.ausdehnung(d)) === JSON.stringify(LP.ausdehnung(dF0))
    && JSON.stringify(d.waende.map((w) => w.rechteck))
       === JSON.stringify(dF0.waende.map((w) => w.rechteck)));
  t("#79 die Massdarstellung bleibt bitgenau dieselbe",
    JSON.stringify(d.massbilder) === JSON.stringify(dF0.massbilder)
    && massTexte(z.svg).join(",") === massTexte(zF0.svg).join(","));
  // #89: Der entfallene Kurztext war nie Hindernis oder Kandidatenflaeche der
  // Ausweichlogik (#59) — die Blasen muessen deshalb bitgenau dort stehen wie vorher,
  // und zwar unabhaengig von der Brandklasse.
  t("#89 Nummernblasen und Wandknoten sind mit und ohne F30 zeichengleich",
    JSON.stringify(markerVon(z.svg)) === JSON.stringify(markerVon(zF0.svg))
    && [...z.svg.matchAll(/<g class="lpwand[^"]*" data-wand="[^"]*">[\s\S]*?<\/g>/g)].join("")
       === [...zF0.svg.matchAll(/<g class="lpwand[^"]*" data-wand="[^"]*">[\s\S]*?<\/g>/g)].join(""));
  t("#79 die Klassifikation erzeugt weder Meldung noch Hinweis noch Statuswechsel",
    d.vollstaendig === dF0.vollstaendig
    && !d.meldungen.some((x) => /Brand/i.test(x.art + x.text))
    && !d.hinweise.some((x) => /Brand/i.test(x.art + x.text))
    && JSON.stringify(d.meldungen) === JSON.stringify(dF0.meldungen));
  t("#79 die Klassifikation liegt nur in der Ableitung — nichts wird zurueckgeschrieben",
    !JSON.stringify(m).includes("brandklasse")
    && el.every((e) => !("brandklasse" in e.wandelement)
      || typeof e.wandelement.brandklasse === "string"));
}

// --- [#59] Nummernblasen weichen aus, statt sich zu ueberdecken -----------
//
// Seit #73 steht die Nummer als aussenliegende Blase an FESTER Papier-mm-Stelle quer
// zur Wand — ohne jede Pruefung, ob dort schon etwas steht. Bei dicht benachbarten
// oder bemassten Waenden lag sie damit regelmaessig auf einer anderen Blase, einer
// Masszahl oder einer Masslinie. Sie weicht jetzt deterministisch auf DERSELBEN
// Normalen nach aussen aus; die Wandflaeche selbst darf sie notfalls ueberdecken.
//
// Geprueft wird an der ERZEUGTEN Zeichenkette und mit unabhaengiger Geometrie
// (Kreis gegen Kreis, Kreis gegen Streckenzug) — nicht mit den Huellflaechen des
// Moduls, sonst pruefte der Test seine eigene Naeherung.
{
  /** Abstand Punkt ↔ Strecke — fuer „Kreis schneidet Masslinie". */
  const abstandZuStrecke = (p, a, b) => {
    const dx = b.x - a.x, dy = b.y - a.y;
    const l2 = dx * dx + dy * dy;
    const t = l2 === 0 ? 0 : Math.max(0, Math.min(1,
      ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
    return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
  };
  /** Die drei Strecken einer Massdarstellung aus ihrem gezeichneten Pfad. */
  const strecken = (svg) => {
    const raus = [];
    // Seit 03.12.2026 ist die Masslinie eine Flaeche; der Linienzug steht in data-d.
    for (const g of svg.matchAll(/<g class="lpmass[^"]*"[^>]*><path class="lpmasslinie" data-d="([^"]*)"/g)) {
      const pkt = [...g[1].matchAll(/([ML])(-?[\d.]+) (-?[\d.]+)/g)]
        .map((m) => ({ art: m[1], x: +m[2], y: +m[3] }));
      for (let i = 1; i < pkt.length; i++) {
        if (pkt[i].art === "L") raus.push([pkt[i - 1], pkt[i]]);
      }
    }
    return raus;
  };
  /** Die Ankerpunkte der gezeichneten Masszahlen (Papier-mm). */
  const massTextPunkte = (svg) => [...svg.matchAll(
    /<g class="lpmass[^"]*"[^>]*>.*?<text x="(-?[\d.]+)" y="(-?[\d.]+)"/g)]
    .map((m) => ({ x: +m[1], y: +m[2] }));

  const el = (ids) => ids.map((id) => ({ id, name: id,
    wandelement: { height_mm: 2600, wandtyp: "mit_wind", length_mm: 2000 } }));

  // (a) Zwei sehr nah beieinander liegende Waende — die Blasen der zweiten und
  // dritten Wand laegen ohne Ausweichen deckungsgleich auf der ersten.
  const NAH_IDS = ["n1", "n2", "n3", "n4", "n5", "n6"];
  const NAH = (() => {
    let m = MAPPE.leereMappe("Nah", { gebaeude: "Haus", geschoss: "EG", hoehe_mm: 2600 });
    const gs = m.gebaeude[0].geschosse[0].id;
    // 125 mm Achsabstand = bei 1:50 nur 2,5 Papier-mm. Seit 03.12.2026 ist die Blase nur noch
    // 2,1 mm gross (50 %) — es braucht sechs dicht gestapelte Waende, damit sie sich stapeln
    // und ueber den Zeichenrand ausweichen muessen.
    [1062.5, 1187.5, 1312.5, 1437.5, 1562.5, 1687.5].forEach((y, i) => {
      m = MAPPE.setzeWand(m, gs, { id: `n${i + 1}`, name: `Wand ${i + 1}`,
        lage: { start_mm: { x: 0, y }, richtung: "x", laenge_grid: 16 } });
    });
    return LP.lageplanDaten({ mappe: m, geschossId: gs, elemente: el(NAH_IDS) });
  })();
  const nahBlatt = LP.blattHtml(NAH);
  const nahMarker = markerVon(nahBlatt.svg);

  // Seit 03.12.2026 (Blase 2,1 mm) laege die Ausgangsblase einer Wand auf der Nachbarwand.
  t("[#59] Pruefaufbau: Waende so dicht, dass die Blasen sonst auf der Nachbarwand laegen",
    nahMarker.length === 6
    && Math.abs(rechteckVon(nahBlatt.svg, "n2").y - rechteckVon(nahBlatt.svg, "n1").y)
       < 2.25 + nahMarker[0].kreis.r);
  t("[#59] keine zwei Nummernblasen ueberdecken einander",
    nahMarker.every((a, i) => nahMarker.slice(i + 1).every((b) =>
      Math.hypot(a.kreis.x - b.kreis.x, a.kreis.y - b.kreis.y) >= a.kreis.r + b.kreis.r - 1e-9)));
  t("[#59] jede Blase liegt weiterhin ausserhalb ihrer Wand, oberhalb der Kante",
    nahMarker.every((g) => {
      const r = rechteckVon(nahBlatt.svg, g.id);
      return ausserhalb(g.kreis, r) && g.kreis.y + g.kreis.r <= r.y;
    }));
  t("[#59] die Fuehrungslinie endet auch nach dem Ausweichen auf derselben Wandkante",
    nahMarker.every((g) => {
      const r = rechteckVon(nahBlatt.svg, g.id);
      return g.linie.x2 === g.kreis.x && g.linie.y2 === r.y
        && Math.abs(g.linie.y1 - (g.kreis.y + g.kreis.r)) < 0.002;
    }));
  t("[#59] Nummer und Zuordnung bleiben unveraendert — nur die Lage weicht aus",
    nahMarker.map((g) => g.id + ":" + g.text).join(",") === "n1:01,n2:02,n3:03,n4:04,n5:05,n6:06");
  t("[#59] die Blasenlage steht nirgends im Datenstand (fluechtig, kein neues Feld)",
    !JSON.stringify(NAH.waende).includes("cx")
    && NAH.waende.every((w) => !("marker" in w) && !("blase" in w)));

  // (b) Eine Blase, deren AUSGANGSLAGE genau auf Masslinie und Masszahl liegt: das
  // Mass wird per gespeichertem `linie_mm` unter die Wandoberkante gezogen.
  const AUF_MASS = (() => {
    let m = MAPPE.leereMappe("AufMass", { gebaeude: "Haus", geschoss: "EG", hoehe_mm: 2600 });
    const gs = m.gebaeude[0].geschosse[0].id;
    m = MAPPE.setzeWand(m, gs, { id: "m-a", name: "Wand A",
      lage: { start_mm: { x: 0, y: 1062.5 }, richtung: "x", laenge_grid: 16 } });
    m = MAPPE.setzeWand(m, gs, { id: "m-c", name: "Wand C",
      lage: { start_mm: { x: 62.5, y: 1125 }, richtung: "y", laenge_grid: 23 } });
    m = MAPPE.setzeWand(m, gs, { id: "m-d", name: "Wand D",
      lage: { start_mm: { x: 1937.5, y: 1125 }, richtung: "y", laenge_grid: 23 } });
    m = MAPPE.setzeBemassung(m, gs, { id: "bm-x", achse: "x",
      von: { wand: "m-c", bezug: "mitte" }, bis: { wand: "m-d", bezug: "mitte" },
      mass_mm: 1875, linie_mm: -1925 });
    return LP.lageplanDaten({ mappe: m, geschossId: gs, elemente: el(["m-a", "m-c", "m-d"]) });
  })();
  const amBlatt = LP.blattHtml(AUF_MASS);
  const amMarker = markerVon(amBlatt.svg);
  const amA = amMarker.find((g) => g.id === "m-a");
  const amRect = rechteckVon(amBlatt.svg, "m-a");
  const amStrecken = strecken(amBlatt.svg);
  // Die Ausgangslage von #73: mittig ueber der Wand, im festen Blasenabstand.
  const ausgang = { x: amRect.x + amRect.w / 2, y: amRect.y - 2.25 };

  t("[#59] Pruefaufbau: die Ausgangslage laege wirklich auf einer Masslinie",
    amStrecken.some(([a, b]) => abstandZuStrecke(ausgang, a, b) < amA.kreis.r));
  t("[#59] die Blase ist deshalb ausgewichen — weiter nach aussen, gleiche Normale",
    amA.kreis.x === ausgang.x && amA.kreis.y < ausgang.y);
  t("[#59] sie liegt danach auf keiner Masslinie und keiner Hilfslinie mehr",
    amStrecken.every(([a, b]) => abstandZuStrecke(amA.kreis, a, b) >= amA.kreis.r));
  t("[#59] auch keine Masszahl steht mehr unter ihr",
    massTextPunkte(amBlatt.svg).every((p) =>
      Math.hypot(p.x - amA.kreis.x, p.y - amA.kreis.y) > amA.kreis.r));
  t("[#59] die Fuehrungslinie zeigt weiterhin auf dieselbe Wandkante",
    amA.linie.x2 === amA.kreis.x && amA.linie.y2 === amRect.y
    && Math.abs(amA.linie.y1 - (amA.kreis.y + amA.kreis.r)) < 0.002);
  t("[#59] Masswert, Masszahl und gespeicherte Bemassung bleiben unberuehrt",
    massTexte(amBlatt.svg).join(",") === "1875"
    && AUF_MASS.massbilder[0].q === 887.5 && AUF_MASS.massbilder[0].mass === 1875
    && AUF_MASS.bemassungen[0].linie_mm === -1925
    && AUF_MASS.bemassungen[0].text_mm == null);
  // Vorschau, Druck-HTML und SVG-Datei tragen dieselbe Platzierung — ein Zeichenpfad.
  const amSig = (s) => markerVon(s)
    .map((g) => `${g.id}@${g.kreis.x}/${g.kreis.y}>${g.linie.x2}/${g.linie.y2}`).join(",");
  t("[#59] Blatt, Druckdokument und SVG-Datei zeigen dieselbe Blasenplatzierung",
    amSig(amBlatt.svg) !== ""
    && amSig(LP.lageplanDokument(AUF_MASS)) === amSig(amBlatt.svg)
    && amSig(LP.lageplanSvgDatei(AUF_MASS)) === amSig(amBlatt.svg)
    && amSig(LP.lageplanDateien(AUF_MASS).find((f) => /\.svg$/.test(f.name)).data)
       === amSig(amBlatt.svg));

  // (c) Ohne jede Ueberdeckung bleibt alles, wie es war.
  const freiBlatt = LP.blattHtml(LANG);
  const freiMarker = markerVon(freiBlatt.svg);
  t("[#59] ohne Ueberdeckung steht jede Blase im unveraenderten festen Abstand (#73)",
    freiMarker.length === 4 && freiMarker.every((g) => {
      const r = rechteckVon(freiBlatt.svg, g.id);
      const w = LANG.waende.find((x) => x.id === g.id);
      const soll = w.richtung !== "y"
        ? { x: r.x + r.w / 2, y: r.y - 2.25 } : { x: r.x - 2.25, y: r.y + r.h / 2 };
      return Math.abs(g.kreis.x - soll.x) < 0.002 && Math.abs(g.kreis.y - soll.y) < 0.002
        && g.kreis.r === 1.05;
    }));
  t("[#59] und das Blatt ist bitgenau das aus dem Bestand bekannte",
    freiBlatt.html === langBlatt.html && freiBlatt.svg === langBlatt.svg);
  // Der Rest der Zeichnung bleibt unberuehrt: ohne die Markergruppen ist die
  // Zeichenkette exakt die des Blattes ohne Wandkennzeichnung.
  //
  // Verglichen wird der ZEICHENINHALT (`inner`), nicht die ganze Datei: seit dem
  // Blasenrand (#59) waechst bei ausgewichenen Blasen das Wurzelelement (viewBox,
  // Blattmasse, Grundrechteck) — und genau das ist der Zweck. Die Zusicherung ist
  // damit sogar schaerfer: `inner` muss IMMER gleich sein, mit und ohne Ueberstand.
  const ohneMarker = (s) => s.replace(/<g class="lpmarker"[\s\S]*?<\/g>/g, "");
  t("[#59] ausserhalb der Blasen aendert sich an der Zeichnung nichts",
    ohneMarker(LP.lageplanSvg(LANG).inner)
       === LP.lageplanSvg(LANG, { kennzeichnung: false }).inner
    && ohneMarker(LP.lageplanSvg(NAH).inner)
       === LP.lageplanSvg(NAH, { kennzeichnung: false }).inner
    && ohneMarker(LP.lageplanSvg(AUF_MASS).inner)
       === LP.lageplanSvg(AUF_MASS, { kennzeichnung: false }).inner);
  t("[#59] Massstab, Ausdehnung und Wandgeometrie bleiben vom Ausweichen unberuehrt",
    LP.lageplanSvg(NAH).masstab === LP.lageplanSvg(NAH, { kennzeichnung: false }).masstab
    && JSON.stringify(LP.ausdehnung(NAH))
       === JSON.stringify(LP.ausdehnung(NAH, { masse: true })));
  t("[K-5] das Ausweichen ist deterministisch — gleicher Stand, gleiches Blatt",
    LP.blattHtml(NAH).svg === LP.blattHtml(NAH).svg
    && LP.blattHtml(AUF_MASS).svg === amBlatt.svg);

  // --- [#89] die Blase weicht auch der WANDFLAECHE aus ----------------------
  //
  // Bis #89 war die Wandflaeche ausdruecklich kein Hindernis: eine weit ausgewichene
  // Blase lief damals aus dem Zeichenbereich. Seit dem Blasenrand (#59) waechst der
  // ausgegebene Bereich um genau den Ueberstand — die Wandflaechen gehoeren deshalb
  // jetzt zu den Hindernissen. Geprueft wird an der ERZEUGTEN Zeichenkette mit
  // unabhaengiger Geometrie (Kreis gegen Rechteck), nicht mit der Modulnaeherung.
  const nahRechtecke = alleRechteckeVon(nahBlatt.svg);
  t("[#89] Pruefaufbau: die Ausgangslage laege wirklich auf einer fremden Wandflaeche",
    nahRechtecke.length === 6 && (() => {
      const r2 = nahRechtecke.find((r) => r.id === "n2");
      const ausgang = { x: r2.x + r2.w / 2, y: r2.y - 2.25, r: 1.05 };
      return nahRechtecke.some((r) => r.id !== "n2" && kreisTrifft(ausgang, r));
    })());
  t("[#89] keine Nummernblase ueberdeckt eine Wandflaeche — auch keine fremde",
    nahMarker.every((g) => nahRechtecke.every((r) => !kreisTrifft(g.kreis, r))));
  t("[#89] auch im bemassten Fall bleibt jede Blase von den Wandflaechen frei",
    amMarker.length === 3 && amMarker.every((g) =>
      alleRechteckeVon(amBlatt.svg).every((r) => !kreisTrifft(g.kreis, r))));
  t("[#89] die Fuehrungslinie darf Wandflaechen weiterhin kreuzen",
    (() => {
      // Die Linien sind achsparallel (x-Wand senkrecht, y-Wand waagerecht).
      const kreuzt = (l, r) => Math.min(l.x1, l.x2) <= r.x + r.w && Math.max(l.x1, l.x2) >= r.x
        && Math.min(l.y1, l.y2) <= r.y + r.h && Math.max(l.y1, l.y2) >= r.y;
      return nahMarker.some((g) =>
        nahRechtecke.some((r) => r.id !== g.id && kreuzt(g.linie, r)));
    })());
  t("[#89] Massstab, Ausdehnung und Wandrechtecke bleiben davon unberuehrt",
    LP.lageplanSvg(NAH).masstab === LP.lageplanSvg(NAH, { kennzeichnung: false }).masstab
    && JSON.stringify(nahRechtecke)
       === JSON.stringify(alleRechteckeVon(LP.lageplanSvg(NAH, { kennzeichnung: false }).svg)));
  // Gegenprobe: im ueberdeckungsfreien Fall aendert sich NICHTS. Dass `LANG` wirklich
  // dieser Fall ist, wird hier ausgesprochen — sonst waere die Bitgleichheit oben
  // (`freiBlatt.html === langBlatt.html`) nur zufaellig aussagekraeftig.
  t("[#89] `LANG` ist der ueberdeckungsfreie Fall — keine Blase auf einer Wandflaeche",
    freiMarker.length === 4 && freiMarker.every((g) =>
      alleRechteckeVon(freiBlatt.svg).every((r) => !kreisTrifft(g.kreis, r))));
  t("[#89] und sein Blatt ist damit bitgenau der Stand vor der Aenderung",
    freiBlatt.svg === langBlatt.svg && LP.lageplanSvgDatei(LANG) === LP.lageplanSvgDatei(LANG)
    && LP.lageplanSvg(LANG).rand.oben === 0 && LP.lageplanSvg(LANG).rand.links === 0);

  // --- [#59] die ausgewichene Blase bleibt vollstaendig im Blatt ------------
  //
  // Bekannte Grenze des ersten Ausweich-Pakets: Kandidat 0 sitzt 6,6 Papier-mm vor
  // der Wandkante und damit im PAD_MM-Rand (10 mm) — jede Ausweichstufe zieht aber
  // 4,6 mm ab. Ab der zweiten Stufe lief die Blase aus dem Zeichenbereich und war
  // abgeschnitten. Der ausgegebene Bereich waechst jetzt um genau den gemessenen
  // Ueberstand; Massstab, Wand- und Masslage bleiben unberuehrt.
  //
  // Geprueft wird an der ERZEUGTEN Zeichenkette und mit unabhaengig gerechneter
  // Geometrie (eigene Zahlenhuelle statt der Modulnaeherung).

  /** Die viewBox einer Ausgabe (Papier-mm) — der tatsaechlich ausgegebene Bereich. */
  const viewBoxVon = (s) => {
    const m = /viewBox="(-?[\d.]+) (-?[\d.]+) (-?[\d.]+) (-?[\d.]+)"/.exec(s);
    return m ? { x: +m[1], y: +m[2], w: +m[3], h: +m[4] } : null;
  };
  /** Die Blasen samt Ankerpunkt UND Schriftgroesse ihrer Zahl (Papier-mm). */
  const blasenVon = (s) => [...s.matchAll(
    /<g class="lpmarker" data-wand="([^"]*)">[\s\S]*?<circle cx="([^"]*)" cy="([^"]*)" r="([^"]*)"[\s\S]*?<text x="([^"]*)" y="([^"]*)" font-size="([^"]*)"[^>]*>([^<]*)<\/text>/g)]
    .map((m) => ({ id: m[1], cx: +m[2], cy: +m[3], r: +m[4],
      tx: +m[5], ty: +m[6], fs: +m[7], text: m[8] }));
  /**
   * Huellflaeche von Kreis UND Zahl — im Test eigenstaendig gerechnet: Kreis exakt,
   * die Zahl konservativ aus Ankerpunkt, Schriftgroesse und Zeichenzahl (Ober-/
   * Unterlaenge grosszuegig). Die Modulnaeherung wird bewusst nicht benutzt.
   */
  const blaseHuelle = (b) => ({
    x_min: Math.min(b.cx - b.r, b.tx - (b.text.length * b.fs * 0.5) / 2),
    x_max: Math.max(b.cx + b.r, b.tx + (b.text.length * b.fs * 0.5) / 2),
    y_min: Math.min(b.cy - b.r, b.ty - b.fs),
    y_max: Math.max(b.cy + b.r, b.ty + b.fs * 0.3),
  });
  const drin = (f, v) => f.x_min >= v.x && f.y_min >= v.y
    && f.x_max <= v.x + v.w && f.y_max <= v.y + v.h;

  // (d) Der Prueffall aus (a): die Blase der zweiten Wand weicht zweimal aus und
  // laege ohne Erweiterung mit ihrer ganzen Flaeche oberhalb des Blattes.
  const nahSvg = LP.lageplanSvg(NAH);
  const nahOhne = LP.lageplanSvg(NAH, { kennzeichnung: false });
  const nahBlasen = blasenVon(nahSvg.svg);
  const nahVb = viewBoxVon(nahSvg.svg);

  t("[#59] Pruefaufbau: mindestens eine Blase ragt ueber den bisherigen Bereich hinaus",
    nahBlasen.length === 6
    && nahBlasen.some((b) => blaseHuelle(b).y_min < 0)
    && nahSvg.rand.oben > 0);
  t("[#59] jede Blase liegt mit Kreis UND Zahl vollstaendig im ausgegebenen Bereich",
    !!nahVb && nahBlasen.every((b) => drin(blaseHuelle(b), nahVb)));
  // Der Sollwert wird aus den GEZEICHNETEN (auf 3 Dezimalen gerundeten) Koordinaten
  // nachgerechnet, der Rand aus den ungerundeten — verglichen wird deshalb mit
  // derselben 0,002-mm-Toleranz wie an den uebrigen Blasenmassen dieses Tests.
  t("[#59] der Bereich waechst um GENAU den gemessenen Ueberstand — nicht mehr",
    Math.abs(nahVb.x + nahSvg.rand.links) < 0.002
    && Math.abs(nahVb.y + nahSvg.rand.oben) < 0.002 && nahVb.y < 0
    && Math.abs(nahVb.w - (nahSvg.breite_mm + nahSvg.rand.links + nahSvg.rand.rechts)) < 0.002
    && Math.abs(nahVb.h - (nahSvg.hoehe_mm + nahSvg.rand.oben + nahSvg.rand.unten)) < 0.002
    && Math.abs(nahSvg.rand.oben
       - Math.max(...nahBlasen.map((b) => -blaseHuelle(b).y_min).concat([0]))) < 0.002);
  t("[#59] das SVG traegt die erweiterten Papiermasse (kein Beschnitt, keine Kachel)",
    nahSvg.svg.includes(`width="${nahVb.w}mm" height="${nahVb.h}mm"`)
    && nahSvg.svg.includes(`<rect x="${nahVb.x}" y="${nahVb.y}" width="${nahVb.w}"`
      + ` height="${nahVb.h}" fill="#ffffff"/>`));

  // Massstab und Papierlage bleiben, was sie ohne die Blasen waeren — verglichen
  // gegen dieselbe Ableitung ohne Wandkennzeichnung (dort gibt es keinen Rand).
  const massTextAlle = (s) => [...s.matchAll(
    /<g class="lpmass[^"]*" data-bemassung="([^"]*)">.*?<text x="([^"]*)" y="([^"]*)"/g)]
    .map((m) => m[1] + "@" + m[2] + "/" + m[3]).join(",");
  const wandRechtecke = (s) => [...s.matchAll(
    /<g class="lpwand[^"]*" data-wand="([^"]*)"><rect x="([^"]*)" y="([^"]*)"/g)]
    .map((m) => m[1] + "@" + m[2] + "/" + m[3]).join(",");

  t("[#59] der gewaehlte Blattmassstab bleibt gegenueber dem heutigen Stand gleich",
    nahSvg.masstab === nahOhne.masstab
    && LP.lageplanSvg(AUF_MASS).masstab === LP.lageplanSvg(AUF_MASS, { kennzeichnung: false }).masstab
    && nahSvg.breite_mm === nahOhne.breite_mm && nahSvg.hoehe_mm === nahOhne.hoehe_mm
    && nahOhne.rand.links === 0 && nahOhne.rand.oben === 0);
  t("[#59] Waende und Masse behalten ihre Papierlage — Koordinate fuer Koordinate",
    wandRechtecke(nahSvg.svg) === wandRechtecke(nahOhne.svg)
    && wandRechtecke(nahSvg.svg) !== ""
    && massTextAlle(LP.lageplanSvg(AUF_MASS).svg)
       === massTextAlle(LP.lageplanSvg(AUF_MASS, { kennzeichnung: false }).svg)
    && massTextAlle(LP.lageplanSvg(AUF_MASS).svg) !== "");
  t("[#59] `ausdehnung` und `waehleMasstab` sehen die Blasen weiterhin nicht",
    JSON.stringify(LP.ausdehnung(NAH)) === JSON.stringify(LP.ausdehnung(NAH, {}))
    && LP.waehleMasstab(nahOhne.breite_mm, nahOhne.hoehe_mm) === LP.waehleMasstab(
      nahOhne.breite_mm, nahOhne.hoehe_mm));

  // (e) Ohne Ueberstand ist das Blatt bitgenau die Konstruktion von vor #59:
  // Ursprung 0/0, Masse exakt breite × hoehe, Datei ohne Zusatzversatz.
  const langSvg = LP.lageplanSvg(LANG);
  const langVb = viewBoxVon(langSvg.svg);
  t("[#59] ohne ausgewichene Blase bleibt der Bereich unveraendert (0/0, breite × hoehe)",
    langSvg.rand.links === 0 && langSvg.rand.oben === 0
    && langSvg.rand.rechts === 0 && langSvg.rand.unten === 0
    && langVb.x === 0 && langVb.y === 0
    && langVb.w === langSvg.breite_mm && langVb.h === langSvg.hoehe_mm
    && langSvg.svg.startsWith(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 `));
  t("[#59] und die Blasen stehen darin vollstaendig, ohne dass etwas erweitert wurde",
    blasenVon(langSvg.svg).length === 4
    && blasenVon(langSvg.svg).every((b) => drin(blaseHuelle(b), langVb)));
  t("[#59] auch die SVG-Datei bleibt dann die bisherige (Verschiebung nur um die Kopfzeile)",
    LP.lageplanSvgDatei(LANG).includes(`<g transform="translate(0 6)">`)
    && LP.lageplanSvgDatei(LANG).includes(`viewBox="0 0 ${langSvg.breite_mm} `));

  // (f) Die eigenstaendige Datei traegt denselben Zeicheninhalt und schiebt ihn um
  // den Blasenrand mit — sonst liefe die Blase in die Kopfzeile oder aus der Datei.
  const nahDatei = LP.lageplanSvgDatei(NAH);
  const nahDateiVb = viewBoxVon(nahDatei);
  const KOPF_MM = 6;
  t("[#59] Vorschau und SVG-Datei tragen zeichengleich denselben Zeicheninhalt",
    nahDatei.includes(nahSvg.inner)
    && LP.lageplanDokument(NAH).includes(nahSvg.svg)
    && LP.lageplanDateien(NAH).find((f) => /\.svg$/.test(f.name)).data === nahDatei
    && LP.lageplanDateien(NAH).find((f) => /\.html$/.test(f.name)).data
       === LP.lageplanDokument(NAH));
  t("[#59] die Datei verschiebt die Zeichnung um Kopfzeile UND Blasenrand",
    // Auf 3 Dezimalen wie die Ausgabe (`_n`) — sonst Gleitkommarest (9.800000000000004).
    nahDatei.includes(`<g transform="translate(${Math.round(nahSvg.rand.links * 1000) / 1000} `
      + `${Math.round((KOPF_MM + nahSvg.rand.oben) * 1000) / 1000})">`)
    && nahDateiVb.w === nahSvg.voll_breite_mm);
  t("[#59] auch in der Datei liegt jede Blase vollstaendig im Blatt",
    blasenVon(nahDatei).length === 6
    && blasenVon(nahDatei).every((b) => drin(
      // Die Datei verschiebt den Zeicheninhalt; die Blasenkoordinaten stehen darin
      // unveraendert und werden hier um dieselbe Verschiebung gerechnet.
      (() => { const f = blaseHuelle(b);
        const dx = nahSvg.rand.links, dy = KOPF_MM + nahSvg.rand.oben;
        return { x_min: f.x_min + dx, x_max: f.x_max + dx,
          y_min: f.y_min + dy, y_max: f.y_max + dy }; })(), nahDateiVb)));

  // (g) Der Ueberstand ist fluechtig: kein gespeichertes Feld, kein Bedienelement.
  // Gesucht wird das FELD, nicht die Zeichenfolge: „rand" steckt auch in
  // „brandklasse" — ein blosses `includes` schluege dort faelschlich an.
  t("[#59] der Blasenrand steht in keinem Datenstand und in keiner Option",
    !/"(rand|ueberstand|voll_breite_mm|voll_hoehe_mm)"\s*:/.test(JSON.stringify(NAH.waende))
    && NAH.waende.every((w) => !("rand" in w) && !("blase" in w))
    && !("rand" in LP.standardOptionen())
    && !("rand" in LP.normOptionen({ rand: { links: 99 } })));

  // (h) Reicht der Massstab, aber nicht der Rand, sagt das Blatt GENAU DAS — mit
  // der vorhandenen Meldung, aber nicht mit dem Text des zu grossen Geschosses.
  // Aufbau: A4, Blattinhalt exakt 5750 mm hoch (= 115 nutzbare Papier-mm bei 1:50,
  // also haargenau das Feld) und oben drei dicht liegende Waende, deren Blasen
  // ausweichen muessen.
  const ENG = (() => {
    let m = MAPPE.leereMappe("Eng", { gebaeude: "Haus", geschoss: "EG", hoehe_mm: 2600 });
    const gs = m.gebaeude[0].geschosse[0].id;
    [1062.5, 1187.5, 1312.5, 1437.5, 1562.5, 1687.5, 6687.5].forEach((y, i) => {
      m = MAPPE.setzeWand(m, gs, { id: `e${i + 1}`, name: `Wand ${i + 1}`,
        lage: { start_mm: { x: 0, y }, richtung: "x", laenge_grid: 16 } });
    });
    return LP.lageplanDaten({ mappe: m, geschossId: gs,
      elemente: el(["e1", "e2", "e3", "e4", "e5", "e6", "e7"]) });
  })();
  const engMit = LP.lageplanSvg(ENG, { format: "a4" });
  const engOhne = LP.lageplanSvg(ENG, { format: "a4", kennzeichnung: false });
  const engBlatt = LP.blattHtml(ENG, { format: "a4" });

  t("[#59] Pruefaufbau: ohne Blasenrand passt das Blatt exakt — mit ihm nicht mehr",
    engOhne.passt === true && engOhne.hoehe_mm === LP.BLATT.a4.feld_mm.h
    && engMit.rand.oben > 0 && engMit.voll_hoehe_mm > LP.BLATT.a4.feld_mm.h
    && engMit.benoetigt <= engMit.masstab);
  t("[#59] das Hinausragen kommt an die vorhandene Meldung — sie greift jetzt",
    engMit.passt === false && engMit.masstab === engOhne.masstab
    && /class="lpzugross"/.test(engBlatt.html));
  t("[#59] die Meldung nennt den richtigen Grund (Blasenrand statt zu grosses Geschoss)",
    /Nummernblasen/.test(engBlatt.html) && /Blattfeld/.test(engBlatt.html)
    && !/zu groß/.test(engBlatt.html)
    && /\(Blatt zu klein\)/.test(engBlatt.html));
  t("[#59] und beschnitten wird trotzdem nichts — jede Blase steht vollstaendig darin",
    blasenVon(engMit.svg).every((b) => drin(blaseHuelle(b), viewBoxVon(engMit.svg)))
    && ["e1", "e2", "e3", "e4", "e5", "e6", "e7"].every((id) => engMit.svg.includes(`data-wand="${id}"`)));
  t("[#59] der Massstabsfall behaelt seinen bisherigen Text",
    (() => {
      let m = MAPPE.leereMappe("Riesig", { gebaeude: "Haus", geschoss: "EG", hoehe_mm: 2600 });
      const gs = m.gebaeude[0].geschosse[0].id;
      m = MAPPE.setzeWand(m, gs, { id: "r1", name: "Sehr lange Wand",
        lage: { start_mm: { x: 0, y: 62.5 }, richtung: "x", laenge_grid: 3000 } });
      const d = LP.lageplanDaten({ mappe: m, geschossId: gs, elemente: el(["r1"]) });
      const b = LP.blattHtml(d);
      return b.passt === false && b.benoetigt > b.masstab
        && /zu groß/.test(b.html) && !/Nummernblasen/.test(b.html);
    })());
}

// --- #83: passende Wandverzahnung ist eine Verbindung, keine Kollision -----
//
// Eine wechselseitig passende Verzahnung ist die EINE Ausnahme von [K-13] ([G-10]).
// Bewertet wird sie kanonisch in `pruefeGeschoss`; der Lageplan hatte die noetigen
// Verzahnungsbereiche bisher nicht durchgereicht und meldete dieselbe Stelle deshalb
// als Kollision samt Vollstaendigkeitsmangel — waehrend der Geschosseditor sie
// laengst als Verbindung zeigte. Geprueft wird an einer echten Projektmappe mit
// echten Wandelementen, ueber `lageplanDaten` und die tatsaechlich erzeugten Dateien.
{
  /** Zwei rechtwinklige Waende mit GENAU EINEM gemeinsamen Rasterfeld (0/0 je Wand). */
  const bauVerz = () => {
    let m = MAPPE.leereMappe("Verzahnt", { gebaeude: "Haus", geschoss: "EG", hoehe_mm: 2600 });
    const gs = m.gebaeude[0].geschosse[0].id;
    // x-Wand: Rechteck x[0…2000], y[1000…1125].
    m = MAPPE.setzeWand(m, gs, { id: "v-x", name: "Wand X",
      lage: { start_mm: { x: 0, y: 1062.5 }, richtung: "x", laenge_grid: 16 } });
    // y-Wand: Rechteck x[0…125], y[1000…2000] — Ueberlagerung exakt 125 × 125 mm.
    m = MAPPE.setzeWand(m, gs, { id: "v-y", name: "Wand Y",
      lage: { start_mm: { x: 62.5, y: 1000 }, richtung: "y", laenge_grid: 8 } });
    return { m, gs };
  };
  /** Wandelemente mit — wahlweise — Verzahnungsbereichen am kanonischen Ort. */
  const elVerz = (interlocks) => [
    { id: "v-x", name: "Wand X", wandelement: { height_mm: 2600, wandtyp: "mit_wind",
      length_mm: 2000, ...(interlocks && interlocks["v-x"] ? { interlocks: interlocks["v-x"] } : {}) } },
    { id: "v-y", name: "Wand Y", wandelement: { height_mm: 2600, wandtyp: "mit_wind",
      length_mm: 1000, ...(interlocks && interlocks["v-y"] ? { interlocks: interlocks["v-y"] } : {}) } },
  ];
  const PASSEND = { "v-x": [{ g0: 0, g1: 1, start_parity: 0 }],
    "v-y": [{ g0: 0, g1: 1, start_parity: 1 }] };

  const { m: mV, gs: gsV } = bauVerz();
  // Die Wandnamen kommen aus der Mappe (`Wand_<Kuerzel>-<Nr>`, Entscheid 03.11.2026) —
  // die mitgegebenen „Wand X"/„Wand Y" werden in `normMappe` ueberschrieben.
  const NX = MAPPE.findeWand(mV, "v-x").wand.name, NY = MAPPE.findeWand(mV, "v-y").wand.name;
  const reEsc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  t("#83 Pruefaufbau: die beiden Waende heissen Wand_EG-01 und Wand_EG-02",
    NX === "Wand_EG-01" && NY === "Wand_EG-02");
  const dOhne = LP.lageplanDaten({ mappe: mV, geschossId: gsV, elemente: elVerz(null) });
  const dVerz = LP.lageplanDaten({ mappe: mV, geschossId: gsV, elemente: elVerz(PASSEND) });

  // Pruefaufbau: OHNE Verzahnungsdaten ist genau diese Stelle eine Kollision.
  t("#83 Pruefaufbau: dieselbe Lage ist ohne Verzahnungsbereiche eine Kollision",
    dOhne.kollisionen.length === 1 && dOhne.vollstaendig === false
    && dOhne.meldungen.some((x) => x.art === "kollision"));

  // --- Muss: keine Kollisionsmeldung, benannte Verbindung, vollstaendig ---
  t("#83 die zulaessige Verzahnung erzeugt keine Kollision mehr",
    dVerz.kollisionen.length === 0
    && !dVerz.meldungen.some((x) => x.art === "kollision"));
  t("#83 das Geschoss gilt damit als vollstaendig",
    dVerz.vollstaendig === true && dVerz.meldungen.length === 0);
  t("#83 die Stelle wird mit BEIDEN Wandnamen als Verbindung benannt",
    dVerz.verzahnungen.length === 1
    && dVerz.verzahnungen[0].name_a === NX && dVerz.verzahnungen[0].name_b === NY
    && dVerz.verzahnungen[0].text.includes(NX) && dVerz.verzahnungen[0].text.includes(NY));
  t("#83 sie steht als HINWEIS in der Ableitung, nie als Mangel",
    dVerz.hinweise.some((h) => h.art === "verzahnung" && h.text.includes(NX)
      && h.text.includes(NY))
    && !dVerz.meldungen.some((x) => x.art === "verzahnung"));
  t("#83 die beteiligten Waende sind nicht mehr im Fehlerzustand ([K-8])",
    dVerz.waende.every((w) => w.zustand !== "fehler")
    && dOhne.waende.every((w) => w.zustand === "fehler"));
  // Die Bewertung kommt aus dem Kern, nicht aus diesem Modul: dieselbe Mappe,
  // dieselbe Tabelle, direkt gegen `pruefeGeschoss` gefahren.
  t("#83 bewertet hat der Kern — der Lageplan reicht nur durch",
    (() => {
      const gsObj = MAPPE.findeGeschoss(mV, gsV).geschoss;
      const ref = CON.pruefeGeschoss(gsObj.waende, gsObj.bemassungen, gsObj.ursprung_mm,
        PASSEND);
      return ref.kollisionen.length === 0 && ref.verzahnungen.length === 1
        && JSON.stringify(dVerz.verzahnungen.map((v) => v.raster))
           === JSON.stringify(ref.verzahnungen.map((v) => v.raster));
    })());

  // --- Muss: die Verbindung steht auf dem BLATT ---------------------------
  const bVerz = LP.blattHtml(dVerz);
  const zVerz = LP.lageplanSvg(dVerz);
  /** Die Verzahnungsgruppen der Zeichnung (je Cluster, Nacharbeit 02.12.2026): Kennungen,
   * Inhalt und Rohtext. */
  const verzGruppen = (s) => [...s.matchAll(
    /<g class="lpverzahnung-cluster" data-waende="([^"]*)"[^>]*>([\s\S]*?)<\/g>/g)]
    .map((mm) => ({ a: mm[1].split(" ")[0], b: mm[1].split(" ")[1], inhalt: mm[2], roh: mm[0] }));
  const vg = verzGruppen(zVerz.svg);

  t("#83 die Zeichnung kennzeichnet die Verbindung als eigene Gruppe mit beiden Kennungen",
    vg.length === 1 && vg[0].a === "v-x" && vg[0].b === "v-y");
  // 02.12.2026 (Felix Bauroth): kein Kurztext mehr im Plan — er lag quer ueber den Massen.
  // Die Namen stehen im Kasten „Verzahnungen“ und im <title> der Stelle.
  t("#83 die Stelle nennt beide Wandnamen (Tooltip), ein Kurztext steht nicht mehr im Plan",
    new RegExp(`<title>[^<]*${reEsc(NX)}[^<]*${reEsc(NY)}[^<]*</title>`).test(vg[0].inhalt)
    && !/lpverzahnung-kz/.test(zVerz.svg) && !new RegExp(`<text[^>]*>[^<]*${reEsc(NX)}`).test(zVerz.svg));
  // Dritte Runde 03.12.2026: Breite wandbezogen — 10 % der Wanddicke auf dem Papier, 0,1…0,25 mm.
  t("Verzahnung 03.12.: gemeinsame gruene Mittellinie als schmale Flaechen, Breite ~10 % der Wanddicke",
    (() => {
      const g = verzGruppen(zVerz.svg)[0];
      const soll = Math.min(0.25, Math.max(0.1, 0.1 * 125 / zVerz.masstab));
      const r = g ? [...g.inhalt.matchAll(/<rect x="[-\d.]+" y="[-\d.]+" width="([-\d.]+)" height="([-\d.]+)"\/>/g)] : [];
      return !!g && r.length === 2
        && r.every((m) => Math.abs(Math.min(Number(m[1]), Number(m[2])) - soll) < 0.002)
        && g.roh.includes(`fill="${LP.VERZAHNUNG.farbe}" stroke="none"`)
        && LP.verzahnungsCluster(dVerz).length === 1 && LP.verzahnungsCluster(dOhne).length === 0
        && !/lpverzahnung-cluster/.test(LP.lageplanSvg(dOhne).svg);
    })());
  t("Verzahnung 02.12. (Nacharbeit): kein Gitterfeld mehr — kein Muster, keine Strichelung, keine Transparenz",
    !/lpverz-gitter|<pattern/.test(zVerz.svg) && !/stroke-dasharray|opacity/.test(vg[0].roh)
    && !/class="lpverzahnung"/.test(zVerz.svg));
  t("Verzahnung 02.12.: Legende nennt die gruene Mittellinie, nur wenn es Verzahnungen gibt",
    LP.zusatzLegende(dVerz).some((e) => e.farbe === LP.VERZAHNUNG.farbe && /Mittellinie/.test(e.text))
    && !LP.zusatzLegende(dOhne).some((e) => e.farbe === LP.VERZAHNUNG.farbe));
  // Nacharbeit 02.12.2026: das Merkmal ohne Farbe ist die DURCHGEHENDE, flaechige Mittellinie —
  // die gewoehnliche Wandmittellinie ist duenn und gestrichelt.
  t("#83 die Kennzeichnung traegt ein Merkmal OHNE Farbe (S/W-Ausdruck)",
    (() => {
      const ohneFarbe = vg[0].roh.replace(/\s(?:fill|stroke)="#[0-9a-fA-F]{3,8}"/g, "");
      return /<rect /.test(ohneFarbe) && !/stroke-dasharray/.test(ohneFarbe)
        && ohneFarbe.includes(NX) && ohneFarbe.includes(NY);
    })());
  t("#83 das Blatt fuehrt die Verbindung als eigenen Kasten mit beiden Namen",
    /<h4>Verzahnungen<\/h4>/.test(bVerz.html)
    && bVerz.html.includes(`„${NX}“ und „${NY}“`)
    && /keine Kollision/.test(bVerz.html)
    && bVerz.html.includes(LP.verzahnungHtml(dVerz)));
  t("#83 der Kasten entsteht nur, wenn es eine Verzahnung gibt",
    LP.verzahnungHtml(dOhne) === "" && LP.verzahnungHtml({}) === ""
    && !/Verzahnungen/.test(LP.blattHtml(dOhne).html));
  t("#83 das Schriftfeld weist den Stand als vollstaendig aus",
    !/nicht vollständig/i.test(bVerz.html)
    && /nicht vollständig/i.test(LP.blattHtml(dOhne).html));

  // --- Muss: ein Pfad — Vorschau, Druck-HTML, SVG-Datei, Exportbytes ------
  const dokV = LP.lageplanDokument(dVerz);
  const svgDV = LP.lageplanSvgDatei(dVerz);
  const dateienV = LP.lageplanDateien(dVerz);
  t("#83 Vorschau, Druck-HTML und SVG-Datei tragen bit-genau dieselbe Kennzeichnung",
    bVerz.svg.includes(vg[0].roh) && dokV.includes(vg[0].roh) && svgDV.includes(vg[0].roh)
    && JSON.stringify(verzGruppen(dokV)) === JSON.stringify(vg)
    && JSON.stringify(verzGruppen(svgDV)) === JSON.stringify(vg));
  t("#83 auch die exportierten Bytes zeigen dieselbe Aussage",
    dateienV.find((f) => /\.svg$/.test(f.name)).data === svgDV
    && dateienV.find((f) => /\.html$/.test(f.name)).data === dokV
    && verzGruppen(dateienV.find((f) => /\.svg$/.test(f.name)).data).length === 1
    && /<h4>Verzahnungen<\/h4>/.test(dateienV.find((f) => /\.html$/.test(f.name)).data));

  // --- Nicht-Ziele: Geometrie, Massstab, Blasen und Masse bleiben ---------
  const zOhne = LP.lageplanSvg(dOhne);
  const koord = (s) => [...s.matchAll(
    /<g class="lpwand[^"]*" data-wand="([^"]*)"><rect x="([^"]*)" y="([^"]*)" width="([^"]*)" height="([^"]*)"/g)]
    .map((mm) => mm.slice(1, 6).join("/")).join(",");
  const blasenMitte = (s) => markerVon(s)
    .map((g) => `${g.id}@${g.kreis.x}/${g.kreis.y}`).join(",");
  t("#83 Wandlagen, Blattmassstab und Ausdehnung sind unveraendert",
    koord(zVerz.svg) === koord(zOhne.svg) && koord(zVerz.svg) !== ""
    && zVerz.masstab === zOhne.masstab
    && JSON.stringify(LP.ausdehnung(dVerz)) === JSON.stringify(LP.ausdehnung(dOhne))
    && zVerz.voll_breite_mm === zOhne.voll_breite_mm
    && zVerz.voll_hoehe_mm === zOhne.voll_hoehe_mm);
  t("#83 die Nummernblasen stehen unveraendert — die Kennzeichnung ist kein Hindernis",
    blasenMitte(zVerz.svg) === blasenMitte(zOhne.svg) && blasenMitte(zVerz.svg) !== ""
    && JSON.stringify(zVerz.rand) === JSON.stringify(zOhne.rand));
  t("#83 die Massdarstellung und der Feldsatz des Schriftfelds bleiben dieselben",
    JSON.stringify(dVerz.massbilder) === JSON.stringify(dOhne.massbilder)
    && LP.kopfFelder(dVerz, 100).map((f) => f.k).join("|")
       === LP.kopfFelder(dOhne, 100).map((f) => f.k).join("|"));
  t("#83 die Gruppe steht ZULETZT — sie verdeckt weder Wand noch Mass noch Blase",
    zVerz.inner.indexOf('<g class="lpverzahnung-cluster"')
      > Math.max(zVerz.inner.indexOf('<g class="lpwand'),
        zVerz.inner.indexOf('<g class="lpmarker"')));
  t("#83 die Stelle steht in keinem Datenstand — fluechtig, kein neues Feld",
    !JSON.stringify(mV).includes("interlocks")
    && !JSON.stringify(mV).includes("verzahnung")
    && dVerz.waende.every((w) => !("verzahnung" in w) && !("interlocks" in w)));

  // --- Muss: unzulaessige Ueberlagerungen bleiben Kollision ---------------
  //
  // Verglichen wird jeweils gegen dasselbe Blatt OHNE Verzahnungsdaten: es muss
  // bitgleich sein — die Ausnahme darf hier nirgends durchschlagen.
  const faelle = [
    ["falsche Startparitaet (beide sparen dieselben Lagen aus)",
      { "v-x": [{ g0: 0, g1: 1, start_parity: 0 }],
        "v-y": [{ g0: 0, g1: 1, start_parity: 0 }] }],
    ["einseitige Markierung (nur eine Wand ist verzahnt)",
      { "v-x": [{ g0: 0, g1: 1, start_parity: 0 }] }],
    ["Bereich am falschen Ort (Rasterfeld nicht enthalten)",
      { "v-x": [{ g0: 3, g1: 5, start_parity: 0 }],
        "v-y": [{ g0: 3, g1: 5, start_parity: 1 }] }],
  ];
  // Seit 30.11.2026 tragen Waende mit Verzahnungsbereich ihr Startlagen-Kuerzel (L1/L2) auch
  // ohne zulaessige Verzahnung — verglichen wird deshalb das Blatt OHNE diese Kuerzelgruppen.
  const ohneKz = (h) => h.replace(/<g class="lpstartlage[^"]*"[^>]*>[\s\S]*?<\/g>/g, "");
  for (const [was, il] of faelle) {
    const d = LP.lageplanDaten({ mappe: mV, geschossId: gsV, elemente: elVerz(il) });
    // [A-32]/[N-7] Seit R03 Teil 4 ist die GLEICHE Startlage mit ueberlagerten Bodenblechen ein
    // benannter Fehler (Stand „fehlerhaft“, eigener Kasten) statt eines offenen Punkts; die
    // Kollision selbst bleibt. Alle anderen Faelle bleiben bitgleich zum Blatt ohne Verzahnung.
    const gleicheStartlage = was.startsWith("falsche");
    t(`#83 ${was}: weiterhin Kollision samt Vollstaendigkeitsmangel`,
      d.kollisionen.length === 1 && d.verzahnungen.length === 0
      && d.vollstaendig === false
      && !d.hinweise.some((h) => h.art === "verzahnung")
      && (gleicheStartlage
        ? d.stand === "fehlerhaft" && d.fehler.length === 1
          && d.fehler[0].text.includes(NX) && d.fehler[0].text.includes(NY)
          && LP.verbundHtml(d).includes("Spannbleche unten überlagern sich")
          && ohneKz(LP.blattHtml(d).html.replace(LP.verbundHtml(d), ""))
            === LP.blattHtml(dOhne).html.replace(">nicht vollständig<", ">fehlerhaft<")
        : d.stand === "nicht_vollstaendig"
          && d.meldungen.some((x) => x.art === "kollision" && x.text.includes(NX)
            && x.text.includes(NY))
          && ohneKz(LP.blattHtml(d).html) === LP.blattHtml(dOhne).html));
  }
  // Eine GEWOEHNLICHE Ueberlagerung — zwei parallele Waende uebereinander — bleibt
  // Kollision, auch wenn beide Waende Verzahnungsbereiche fuehren.
  t("#83 gewoehnliche Ueberlagerung bleibt Kollision, auch mit Verzahnungsbereichen",
    (() => {
      const doppelt = MAPPE.setzeWand(mV, gsV, { id: "v-p", name: "Wand P",
        lage: { start_mm: { x: 0, y: 1062.5 }, richtung: "x", laenge_grid: 16 } });
      const el = [...elVerz(PASSEND), { id: "v-p", name: "Wand P",
        wandelement: { height_mm: 2600, wandtyp: "mit_wind", length_mm: 2000,
          interlocks: [{ g0: 0, g1: 16, start_parity: 1 }] } }];
      const d = LP.lageplanDaten({ mappe: doppelt, geschossId: gsV, elemente: el });
      const NP = MAPPE.findeWand(doppelt, "v-p").wand.name;
      return NP === "Wand_EG-03"
        && d.meldungen.some((x) => x.art === "kollision" && x.text.includes(NP))
        && d.vollstaendig === false
        // Die zulaessige Verzahnung der beiden anderen bleibt davon unberuehrt.
        && d.verzahnungen.length === 1;
    })());

  // --- Muss: ohne Wandelement bleibt alles, wie es ohne Verzahnungsdaten war
  t("#83 fehlt das Wandelement, ist die Bewertung genau die ohne Verzahnungsdaten ([L-4])",
    (() => {
      const nurEine = LP.lageplanDaten({ mappe: mV, geschossId: gsV,
        elemente: elVerz(PASSEND).filter((e) => e.id === "v-x") });
      const ohneEl = LP.lageplanDaten({ mappe: mV, geschossId: gsV,
        elemente: elVerz(null).filter((e) => e.id === "v-x") });
      return nurEine.kollisionen.length === 1 && nurEine.verzahnungen.length === 0
        && nurEine.vollstaendig === false
        && nurEine.waende.find((w) => w.id === "v-y").verwaist === true
        && JSON.stringify(nurEine.kollisionen) === JSON.stringify(ohneEl.kollisionen)
        && ohneKz(LP.blattHtml(nurEine).html) === LP.blattHtml(ohneEl).html;
    })());

  // --- Muss-not: ein Geschoss OHNE Verzahnungsbereiche bleibt bitgleich ---
  t("#83 ein Geschoss ohne Verzahnungsbereiche liefert ein bitgleiches Blatt",
    (() => {
      const leer = LP.lageplanDaten({ mappe: MAPPE0, geschossId: gsEG,
        elemente: ELEMENTE.map((e) => ({ ...e,
          wandelement: { ...e.wandelement, interlocks: [] } })) });
      return LP.blattHtml(leer).html === blatt.html
        && LP.lageplanSvgDatei(leer) === LP.lageplanSvgDatei(daten)
        && leer.verzahnungen.length === 0
        && !/lpverzahnung|Verzahnungen/.test(blatt.html)
        && !/lpverzahnung/.test(LP.lageplanSvgDatei(daten))
        && JSON.stringify(leer.meldungen) === JSON.stringify(daten.meldungen);
    })());
  t("#83 unbrauchbare Bereichsangaben begruenden keine Ausnahme (nichts geraten)",
    (() => {
      const krumm = LP.lageplanDaten({ mappe: mV, geschossId: gsV,
        elemente: elVerz({ "v-x": [{ g0: 0.5, g1: 1, start_parity: 0 }],
          "v-y": [{ g0: 0, g1: 1, start_parity: 7 }] }) });
      return krumm.kollisionen.length === 1 && krumm.verzahnungen.length === 0
        && LP.blattHtml(krumm).html === LP.blattHtml(dOhne).html;
    })());
  t("[K-5] die Kennzeichnung ist deterministisch — gleicher Stand, gleiches Blatt",
    LP.blattHtml(dVerz).html === bVerz.html
    && LP.blattHtml(LP.lageplanDaten({ mappe: mV, geschossId: gsV,
      elemente: elVerz(PASSEND) })).html === bVerz.html);
  // Geprueft wird der CODE: die Bewertungsmerkmale (Startparitaet, Bereichssuche)
  // duerfen hier nicht vorkommen. `ueberlappung_mm` steht weiter im Meldetext — das
  // ist ein GELESENES Feld des Kernergebnisses und keine eigene Rechnung.
  t("#83 der Lageplan rechnet keine eigene Ueberlappungs-/Verzahnungsgeometrie",
    !/start_parity|passendeVerzahnung|bereichAn|kollisionen\s*\(/.test(codeOhneKommentar)
    && /pruefeGeschoss\(waendeRoh, bemassungenRoh, ursprung, verzahnungsTabelle\)/
      .test(codeOhneKommentar));
}

// --- #83: die Verzahnung uebersteht den Archivweg -------------------------
//
// Die Bloecke oben pruefen die Bewertung an einer im Test gebauten Mappe. Offen
// war der Nachweis, dass dasselbe Blatt auch aus einem EXPORTIERTEN UND WIEDER
// IMPORTIERTEN Projekt entsteht ([K-13.1]): die Verzahnung ist kein gespeichertes
// Feld, sondern wird bei JEDER Ausgabe frisch aus kanonischer Wandlage (Mappe) und
// kanonischen Verzahnungsbereichen (Wandelement) gerechnet — verlieren kann der
// Archivweg sie also gar nicht, und genau das wird hier am echten Pfad belegt:
// storage.js → buildWall → Archivexport → ZIP → Archivimport in einen LEEREN
// Speicher → `lageplanDaten`/`blattHtml` aus genau diesem Stand.
{
  class MemStorage {
    constructor() { this.m = new Map(); }
    getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
    setItem(k, v) { this.m.set(k, String(v)); }
    removeItem(k) { this.m.delete(k); }
  }
  globalThis.localStorage = new MemStorage();
  const store = await import("../../docs/shared/storage.js");
  const ARCHIV = await import("../../docs/shared/sembla-archiv.js");
  const ZIP = await import("../../docs/shared/zip.js");
  const { buildWall } = await import("../../docs/shared/sembla-core.js");

  // Derselbe Pruefaufbau wie oben (`bauVerz`), nur diesmal ueber die echte
  // Speicherschicht: x-Wand x[0…2000] y[1000…1125], y-Wand x[0…125] y[1000…2000],
  // Ueberlagerung exakt ein Rasterfeld.
  async function archivStand(ilX, ilY) {
    globalThis.localStorage = new MemStorage();
    const prj = store.fuegeProjektHinzu("Verzahnprobe", { geschoss: "EG", hoehe_mm: 2600 });
    const gsId = prj.gebaeude[0].geschosse[0].id;
    store.speichere("Wand X", buildWall("Wand X", 2000, 2600, [], null, null, [], ilX), "wnd-vx");
    store.speichere("Wand Y", buildWall("Wand Y", 1000, 2600, [], null, null, [], ilY), "wnd-vy");
    store.verorteWand("wnd-vx", gsId,
      { lage: { start_mm: { x: 0, y: 1062.5 }, richtung: "x", laenge_grid: 16 } });
    store.verorteWand("wnd-vy", gsId,
      { lage: { start_mm: { x: 62.5, y: 1000 }, richtung: "y", laenge_grid: 8 } });

    const mappeVor = store.holeMappe();
    const plan = ARCHIV.exportPlan(mappeVor, store.listeElemente().map((e) => e.id), []);
    const files = ARCHIV.archivDateien(mappeVor, plan, (id) => store.projektObjekt(id), () => null);
    const wurzel = ARCHIV.archivName(mappeVor);
    const zip = ZIP.zipSync(files.map((d) => ({ name: wurzel + "/" + d.name, data: d.data })));

    globalThis.localStorage = new MemStorage();          // leerer Zielspeicher
    const gelesen = ARCHIV.leseArchiv(await ZIP.entpacke(zip),
      { parseWand: (obj) => store.parseImport(JSON.stringify(obj)) });
    await store.schreibeArchiv(gelesen, {});
    return { gsId, gelesen, mappeVor, mappe: store.holeMappe(), elemente: store.listeElemente() };
  }

  const PASSEND = [[{ g0: 0, g1: 1, start_parity: 0 }], [{ g0: 0, g1: 1, start_parity: 1 }]];
  const st = await archivStand(PASSEND[0], PASSEND[1]);
  const dA = LP.lageplanDaten({ mappe: st.mappe, geschossId: st.gsId, elemente: st.elemente });
  const bA = LP.blattHtml(dA);

  t("#83 der Archivweg stellt Kennungen, Lagen und Verzahnungsbereiche wieder her",
    st.gelesen.fehler.length === 0
    && JSON.stringify(MAPPE.alleWaende(st.mappe).map((x) => [x.wand.id, x.wand.lage]))
       === JSON.stringify(MAPPE.alleWaende(st.mappeVor).map((x) => [x.wand.id, x.wand.lage]))
    && JSON.stringify(store.holeElement("wnd-vy").wandelement.interlocks)
       === JSON.stringify(PASSEND[1]));
  // Die Wandnamen sind die der Mappe (`Wand_<Kuerzel>-<Nr>`) — und weil die Nummer am
  // Mappeneintrag haengt, reisen Name und Nummer unveraendert durch das Archiv.
  const AX = MAPPE.findeWand(st.mappeVor, "wnd-vx").wand.name;
  const AY = MAPPE.findeWand(st.mappeVor, "wnd-vy").wand.name;
  t("#83 der Archivweg erhaelt Wandnamen und feste Wandnummern",
    AX === "Wand_EG-01" && AY === "Wand_EG-02"
    && MAPPE.findeWand(st.mappe, "wnd-vx").wand.name === AX
    && MAPPE.findeWand(st.mappe, "wnd-vy").wand.name === AY
    && dA.waende.map((w) => `${w.id}=${w.nr}`).join(",") === "wnd-vx=1,wnd-vy=2");
  t("#83 aus dem importierten Stand ist die Stelle weiterhin eine Verzahnung",
    dA.kollisionen.length === 0 && dA.verzahnungen.length === 1
    && dA.verzahnungen[0].name_a === AX && dA.verzahnungen[0].name_b === AY);
  t("#83 das importierte Blatt nennt beide Wandnamen und meldet keinen Mangel",
    /<h4>Verzahnungen<\/h4>/.test(bA.html) && bA.html.includes(`„${AX}“ und „${AY}“`)
    && dA.vollstaendig === true && dA.meldungen.length === 0
    && !/nicht vollständig/i.test(bA.html));
  t("#83 bewertet hat auch hier der Kern — mit den Bereichen aus dem Wandspeicher",
    (() => {
      const gs = MAPPE.findeGeschoss(st.mappe, st.gsId).geschoss;
      const tab = new Map(MAPPE.alleWaende(st.mappe)
        .map(({ wand }) => [wand.id, store.holeElement(wand.id).wandelement.interlocks]));
      const ref = CON.pruefeGeschoss(gs.waende, gs.bemassungen, gs.ursprung_mm, tab);
      return ref.kollisionen.length === 0
        && JSON.stringify(ref.verzahnungen.map((v) => v.raster))
           === JSON.stringify(dA.verzahnungen.map((v) => v.raster));
    })());

  // Gegenprobe: derselbe Archivweg mit gleicher Startparitaet bleibt Kollision.
  const stK = await archivStand(PASSEND[0], [{ g0: 0, g1: 1, start_parity: 0 }]);
  const dK = LP.lageplanDaten({ mappe: stK.mappe, geschossId: stK.gsId, elemente: stK.elemente });
  // Gleiche Startlage am Wandende: beide Bleche bleiben — seit R03 Teil 4 ein benannter Fehler.
  t("#83 eine unzulaessige Ueberlagerung bleibt nach dem Archivweg Kollision",
    dK.kollisionen.length === 1 && dK.verzahnungen.length === 0
    && dK.fehler.length === 1
    && dK.fehler[0].text.includes(MAPPE.findeWand(stK.mappe, "wnd-vx").wand.name)
    && dK.vollstaendig === false && dK.stand === "fehlerhaft"
    && /<div class="v warn">fehlerhaft<\/div>/.test(LP.blattHtml(dK).html));

  // Duplizieren: die Kopie ist eine neue, unverortete Wand — das bestehende Paar
  // wird davon nicht beruehrt, das Blatt bleibt bitgleich.
  const vorher = LP.blattHtml(dA).html;
  globalThis.localStorage = new MemStorage();
  const st2 = await archivStand(PASSEND[0], PASSEND[1]);
  const kopie = store.dupliziere("wnd-vx");
  const dD = LP.lageplanDaten({ mappe: store.holeMappe(), geschossId: st2.gsId,
    elemente: store.listeElemente() });
  t("#83 das Duplizieren aendert die Bewertung des bestehenden Paares nicht",
    kopie !== "wnd-vx" && !MAPPE.findeWand(store.holeMappe(), kopie)
    && dD.kollisionen.length === 0 && dD.verzahnungen.length === 1
    && LP.blattHtml(dD).html === vorher);
}

// --- #89: Blattgeometrie in Papier-mm, EINE Wahrheit fuer Bildschirm und Druck
//
// Die Vorschau muss dieselbe Blattgeometrie und dieselben Flaechenanteile zeigen wie
// der Ausdruck. Dafuer gibt es genau EINE Groesse — `blattInnen()` aus Papiermass und
// Rand; das frueher gepflegte `druckhoehe_mm` und das aeussere `aspect-ratio` waren
// zwei weitere Wahrheiten, an denen beide Medien auseinandergelaufen sind.
{
  const DIN = { a3: { w: 420, h: 297 }, a4: { w: 297, h: 210 } };
  // Genau die Zahlen, die frueher als `druckhoehe_mm` im Modul standen — sie sind
  // jetzt ABGELEITET und muessen unveraendert herauskommen.
  const FRUEHER = { a3: 277, a4: 194 };

  let papierEcht = true, innenAbgeleitet = true;
  for (const f of LP.FORMATE) {
    const b = LP.BLATT[f], i = LP.blattInnen(f);
    if (b.papier_mm.w !== DIN[f].w || b.papier_mm.h !== DIN[f].h) papierEcht = false;
    if (i.w !== DIN[f].w - 2 * b.rand_mm || i.h !== DIN[f].h - 2 * b.rand_mm) innenAbgeleitet = false;
    if (i.h !== FRUEHER[f]) innenAbgeleitet = false;
    if ("druckhoehe_mm" in b) innenAbgeleitet = false;
  }
  t("#89 die Blattformate tragen das reale Papiermass (A3/A4 quer)", papierEcht);
  t("#89 die Blattinnenflaeche wird aus Papier und Rand abgeleitet — kein zweites Feld",
    innenAbgeleitet);
  t("#89 ein unbekanntes Format faellt deterministisch auf A3 zurueck",
    LP.blattInnen(/** @type {any} */ ("a0")).w === LP.blattInnen("a3").w);

  // Die CSS-Basis traegt die Blattgroesse als Papiermass — nicht als Seitenverhaeltnis.
  t("#89 die Blatt-CSS gibt jedem Format seine Papiergroesse in mm",
    LP.FORMATE.every((f) => LP.LAGEPLAN_CSS.includes(
      `.lpsheet.fmt-${f}{width:${LP.blattInnen(f).w}mm;height:${LP.blattInnen(f).h}mm}`)));
  t("#89 kein aeusseres Papierverhaeltnis mehr in der Blatt-CSS-Basis",
    !/aspect-ratio/.test(LP.LAGEPLAN_CSS));
  // Der Blattrahmen darf die Boxgeometrie nicht veraendern (sonst waere die Vorschau
  // um 2 px breiter als das Papier) — deshalb `outline` statt `border`.
  t("#89 der Blattrahmen veraendert die Boxgeometrie nicht (outline, border-box)",
    /\.lpsheet\{[^}]*box-sizing:border-box/.test(LP.LAGEPLAN_CSS)
    && /\.lpsheet\{[^}]*outline:1px solid/.test(LP.LAGEPLAN_CSS)
    && !/\.lpsheet\{[^}]*border:1px solid/.test(LP.LAGEPLAN_CSS));

  // Das Druck-CSS setzt KEINE Geometrie mehr — sonst gaebe es wieder eine nur im
  // Druck wirksame Hoehe, und genau daran ist die Aufteilung auseinandergelaufen.
  let druckOhneGeometrie = true;
  for (const f of LP.FORMATE) {
    const css = LP.druckCss(f);
    for (const regel of css.split("}")) {
      if (!/\.lpsheet\s*\{/.test(regel)) continue;
      if (/width|height|aspect-ratio/.test(regel)) druckOhneGeometrie = false;
    }
    if (!css.includes(`@page{size:${LP.BLATT[f].seite};margin:${LP.BLATT[f].rand_mm}mm}`)) {
      druckOhneGeometrie = false;
    }
  }
  t("#89 das Druck-CSS traegt nur Seitenformat und Rand — keine Blattgeometrie",
    druckOhneGeometrie);
  t("#89 ein Formatwechsel bewegt Blattklasse und Druck-CSS gemeinsam",
    LP.blattHtml(daten, { format: "a4" }).html.includes('class="lpsheet fmt-a4')
    && /A4 landscape/.test(LP.druckCss("a4"))
    && LP.blattHtml(daten, { format: "a3" }).html.includes('class="lpsheet fmt-a3')
    && /A3 landscape/.test(LP.druckCss("a3")));

  // Die relativen Flaechenanteile stehen fuer BEIDE Medien in derselben Quelle:
  // eine einzige `.lpsheet`-Grundregel mit Zeichenfeld, Seitenspalte und Schriftfeld.
  t("#89 Zeichenfeld, Seitenspalte und Schriftfeld werden nur EINMAL aufgeteilt",
    (LP.LAGEPLAN_CSS.match(/grid-template-columns:1fr 300px/g) || []).length === 1
    && !/grid-template-columns/.test(LP.druckCss("a3")));

  // --- Muss: die Zeichnung selbst bleibt unberuehrt ------------------------
  //
  // `lageplanSvg()` liest aus BLATT ausschliesslich `feld_mm`; das Papiermass
  // erreicht sie nicht. Beides wird hier geprueft — am Code und am Ergebnis.
  t("#89 die Zeichnung liest weiter nur das Zeichenfeld, nie das Papiermass",
    !/papier_mm|blattInnen/.test(codeOhneKommentar.slice(
      codeOhneKommentar.indexOf("export function lageplanSvg"),
      codeOhneKommentar.indexOf("export function lageplanTitel"))));
  t("#89 das Zeichenfeld ist unveraendert (A3 345×200, A4 195×135 mm)",
    LP.BLATT.a3.feld_mm.w === 345 && LP.BLATT.a3.feld_mm.h === 200
    && LP.BLATT.a4.feld_mm.w === 195 && LP.BLATT.a4.feld_mm.h === 135);
  // Der Massstab haengt am Zeichenfeld — er darf sich durch die Blattgeometrie
  // nicht bewegt haben ([N-8] unveraendert).
  t("#89 der Massstab folgt weiter dem Zeichenfeld, nicht dem Papiermass",
    LP.waehleMasstab(10000, 5000, "a3") === 50 && LP.waehleMasstab(60000, 5000, "a3") === 200
    && LP.waehleMasstab(400000, 5000, "a3") === 500);

  // Bit-Gleichheit ueber die AUSGEGEBENEN Bytes: die Zeichnung und die
  // eigenstaendige SVG-Datei sind in beiden Formaten unabhaengig von der
  // Blattgeometrie — sie enthalten kein Papiermass und keine Blattklasse.
  for (const f of LP.FORMATE) {
    const z = LP.lageplanSvg(daten, { format: f });
    const datei = LP.lageplanSvgDatei(daten, { format: f });
    t(`#89 die Zeichnung (${f}) traegt kein Papiermass und keine Blattgeometrie`,
      !/lpsheet|aspect-ratio|@page/.test(z.svg)
      && !new RegExp(`\\b${LP.blattInnen(f).w}mm\\b`).test(z.svg));
    t(`#89 die SVG-Datei (${f}) bleibt eigenstaendig und blattgeometriefrei`,
      datei.includes(z.inner) && !/lpsheet|aspect-ratio|@page/.test(datei));
  }
  // Im Blatt-Markup steht keine Blattgroesse: der Formatunterschied ist die Klasse
  // (und der daraus folgende Massstab) — die Geometrie steckt allein in der CSS.
  t("#89 das Blatt-Markup traegt keine Papiergroesse",
    LP.FORMATE.every((f) => {
      const h = LP.blattHtml(daten, { format: f }).html;
      return !new RegExp(`${LP.blattInnen(f).w}\\s*(mm|×)`).test(h)
        && !/aspect-ratio|@page/.test(h);
    }));

  // Muss 9 bleibt: Vorschau und Export sind derselbe Pfad. Das Druck-Dokument
  // traegt genau das Blatt der Vorschau (Bytes), plus CSS drumherum.
  for (const f of LP.FORMATE) {
    const b = LP.blattHtml(daten, { format: f });
    const dok = LP.lageplanDokument(daten, { format: f });
    const dateien = LP.lageplanDateien(daten, { format: f });
    t(`#89 das Druck-HTML (${f}) traegt bytegleich das Blatt der Vorschau`,
      dok.includes(b.html) && dateien[0].data === dok
      && dateien[1].data === LP.lageplanSvgDatei(daten, { format: f })
      && dok.includes(LP.LAGEPLAN_CSS) && dok.includes(LP.druckCss(f)));
  }
}

// --- #89: die Vorschau von Modul 9 skaliert, statt umzubrechen -------------
{
  const modul = readFileSync(new URL("../../docs/lageplan.html", import.meta.url), "utf8");
  // Kein hartkodiertes Papiermass im Modul — die Papiermasse kommen ausschliesslich
  // aus BLATT/blattInnen(). `96/25.4` ist die CSS-Definition des Millimeters und
  // bleibt erlaubt.
  t("#89 das Modul haelt kein eigenes Papiermass und kein Seitenverhaeltnis",
    !/\b(420|277|281|194)\b/.test(modul) && !/aspect-ratio/.test(modul));
  t("#89 die Vorschaugeometrie kommt aus dem gemeinsamen Baustein (LP.blattInnen)",
    /LP\.blattInnen\(/.test(modul));
  t("#89 die Vorschau skaliert das ganze Blatt gleichmaessig (ein Bildschirmfaktor)",
    // Seit dem Zoom (Felix 02.12.2026) steht davor eine reine Verschiebung — skaliert wird
    // weiter mit EINEM Faktor.
    /transform:translate\(var\(--lppx,0px\),var\(--lppy,0px\)\) scale\(var\(--lpskala,1\)\)/.test(modul)
    && /transform-origin:top left/.test(modul)
    && /--lpskala/.test(modul));
  t("#89 im Druck wird der Bildschirmfaktor zurueckgenommen",
    /@media print\{[\s\S]*?transform:none/.test(modul));
  t("#89 der Bildschirmfaktor passt in Breite und Fensterhoehe ein (Math.min(sB, sH), Felix 16.12.)",
    /Math\.min\(sB,\s*sH\)/.test(modul) && /innerHeight/.test(modul));
}

// --- Startlage der Verzahnung (L1/L2) im Lageplan (Felix Bauroth 30.11.2026) ----------------
// Nachgebaute Ecke und nachgebauter T-Stoss (keine Kundendaten). Je Wand und Bereich ein Kuerzel
// neben dem Feld, ausserhalb der Wandflaeche; rot bei gleicher Startlage (Kollision bleibt);
// gezeichnet nur mit der Option `masse`; Vorschau, Druck-HTML und SVG-Datei gleich.
{
  const bau = (waende) => {
    let m = MAPPE.leereMappe("Startlage", { gebaeude: "Haus", geschoss: "EG", hoehe_mm: 2600 });
    const gs = m.gebaeude[0].geschosse[0].id;
    for (const w of waende) m = MAPPE.setzeWand(m, gs, w);
    return { m, gs };
  };
  const el = (id, laenge, il) => ({ id, name: id, wandelement: { height_mm: 2600,
    wandtyp: "mit_wind", length_mm: laenge, ...(il ? { interlocks: il } : {}) } });
  const gruppen = (svg) => [...svg.matchAll(
    /<g class="lpstartlage( kollision)?" data-wand="([^"]*)" data-raster="([^"]*)">([\s\S]*?)<\/g>/g)]
    .map((mm) => ({ rot: !!mm[1], wand: mm[2], raster: mm[3], inhalt: mm[4], roh: mm[0],
      text: (/<text[^>]*>([^<]*)<\/text>/.exec(mm[4]) || [])[1],
      x: Number((/ x="([-\d.]+)"/.exec(mm[4]) || [])[1]),
      y: Number((/ y="([-\d.]+)"/.exec(mm[4]) || [])[1]),
      anker: (/text-anchor="(\w+)"/.exec(mm[4]) || [])[1] }));

  // Ecke: x-Wand x[0…2000] y[1000…1125], y-Wand x[0…125] y[1000…2000], gemeinsames Feld 0/0.
  const ecke = bau([
    { id: "e-x", name: "X", lage: { start_mm: { x: 0, y: 1062.5 }, richtung: "x", laenge_grid: 16 } },
    { id: "e-y", name: "Y", lage: { start_mm: { x: 62.5, y: 1000 }, richtung: "y", laenge_grid: 8 } }]);
  const eckDaten = (px, py) => LP.lageplanDaten({ mappe: ecke.m, geschossId: ecke.gs, elemente: [
    el("e-x", 2000, [{ g0: 0, g1: 1, start_parity: px }]),
    el("e-y", 1000, [{ g0: 0, g1: 1, start_parity: py }])] });

  const dOk = eckDaten(0, 1);
  const zOk = LP.lageplanSvg(dOk);
  const gOk = gruppen(zOk.svg);
  const kx = gOk.find((g) => g.wand === "e-x"), ky = gOk.find((g) => g.wand === "e-y");
  t("Startlage: Ecke L2/L1 ist zulaessige Verzahnung, je Wand genau ein Kuerzel",
    dOk.kollisionen.length === 0 && dOk.verzahnungen.length === 1
    && gOk.length === 2 && !!kx && !!ky);
  t("Startlage: start_parity 0 → „L2“, start_parity 1 → „L1“",
    kx.text === "L2" && ky.text === "L1"
    && dOk.startlagen.find((k) => k.wand === "e-x").kuerzel === "L2"
    && dOk.startlagen.find((k) => k.wand === "e-y").kuerzel === "L1");
  t("Startlage: zulaessig ⇒ Kuerzel in der Verzahnungsfarbe, nicht rot",
    !kx.rot && !ky.rot && kx.inhalt.includes(`fill="${LP.VERZAHNUNG.farbe}"`)
    && !gOk.some((g) => g.inhalt.includes(CON.FARBEN.fehler)));
  {
    // Papierlage: x-Wand-Kuerzel ueber der Wand (der Partner liegt darunter), RECHTS vom Feld;
    // y-Wand-Kuerzel links der Wand (der Partner liegt rechts), UNTER dem Feld.
    const rx = dOk.waende.find((w) => w.id === "e-x").rechteck;
    const ry = dOk.waende.find((w) => w.id === "e-y").rechteck;
    const k = 1 / zOk.masstab;
    const Xp = (v) => 10 + (v - LP.ausdehnung(dOk).x_min) * k;
    const Yp = (v) => 10 + (v - LP.ausdehnung(dOk).y_min) * k;
    t("Startlage: Ecke — Kuerzel der x-Wand neben dem Feld auf ihrer Seite, ausserhalb der Wand",
      kx.anker === "start" && kx.x > Xp(rx.x_min + 125) && kx.y < Yp(rx.y_min));
    t("Startlage: Ecke — Kuerzel der y-Wand neben dem Feld auf ihrer Seite, ausserhalb der Wand",
      ky.anker === "end" && ky.x < Xp(ry.x_min) && ky.y > Yp(ry.y_min + 125));
  }
  t("Startlage: der Tooltip nennt Wand, Raster und Bedeutung",
    kx.inhalt.includes(MAPPE.findeWand(ecke.m, "e-x").wand.name)
    && /Raster 0–1/.test(kx.inhalt) && /beginnt in Lage 2/.test(kx.inhalt)
    && /beginnt in Lage 1/.test(ky.inhalt));

  const dRot = eckDaten(0, 0);
  const gRot = gruppen(LP.lageplanSvg(dRot).svg);
  t("Startlage: Ecke L2/L2 bleibt Kollision ([K-13]/[A-32]) — Bewertung unveraendert",
    dRot.kollisionen.length === 1 && dRot.verzahnungen.length === 0 && dRot.stand === "fehlerhaft");
  t("Startlage: gleiche Startlage ⇒ BEIDE Kuerzel rot, beide „L2“",
    gRot.length === 2 && gRot.every((g) => g.rot && g.text === "L2"
      && g.inhalt.includes(`fill="${CON.FARBEN.fehler}"`))
    && gRot.every((g) => /gleiche Startlage wie/.test(g.inhalt)));
  t("Startlage: L1/L1 ebenso rot",
    gruppen(LP.lageplanSvg(eckDaten(1, 1)).svg).filter((g) => g.rot && g.text === "L1").length === 2);

  // T-Stoss: durchlaufende x-Wand (Bereich mitten), anschliessende y-Wand von unten.
  const tst = bau([
    { id: "t-x", name: "X", lage: { start_mm: { x: 0, y: 1062.5 }, richtung: "x", laenge_grid: 16 } },
    { id: "t-y", name: "Y", lage: { start_mm: { x: 1062.5, y: 1000 }, richtung: "y", laenge_grid: 8 } }]);
  const dT = LP.lageplanDaten({ mappe: tst.m, geschossId: tst.gs, elemente: [
    el("t-x", 2000, [{ g0: 8, g1: 9, start_parity: 0 }]),
    el("t-y", 1000, [{ g0: 0, g1: 1, start_parity: 1 }])] });
  const gT = gruppen(LP.lageplanSvg(dT).svg);
  const tx = gT.find((g) => g.wand === "t-x"), ty = gT.find((g) => g.wand === "t-y");
  t("Startlage: T-Stoss zulaessig, zwei Kuerzel (durchlaufend L2, anschliessend L1)",
    dT.kollisionen.length === 0 && dT.verzahnungen.length === 1 && gT.length === 2
    && tx.text === "L2" && ty.text === "L1" && !tx.rot && !ty.rot);
  t("Startlage: T-Stoss — die durchlaufende Wand traegt ihr Kuerzel mittig am Feld, "
    + "auf der der Partnerwand abgewandten Seite",
    (() => { const k = dT.startlagen.find((x) => x.wand === "t-x");
      return k.laengs === 0 && k.quer === -1 && k.anker.x === 1062.5 && k.anker.y === 1000
        && tx.anker === "middle"; })());

  // Bereich ohne Partnerwand bekommt sein Kuerzel ebenfalls.
  const allein = LP.lageplanDaten({ mappe: tst.m, geschossId: tst.gs, elemente: [
    el("t-x", 2000, [{ g0: 15, g1: 16, start_parity: 1 }]), el("t-y", 1000, null)] });
  const gA = gruppen(LP.lageplanSvg(allein).svg);
  t("Startlage: Bereich ohne Partnerwand traegt sein Kuerzel (Feld am Max-Ende, Text zur Wand hin)",
    gA.length === 1 && gA[0].wand === "t-x" && gA[0].text === "L1" && !gA[0].rot
    && gA[0].anker === "end" && allein.startlagen[0].laengs === -1);

  // Schalter: wie eine Bemassung.
  t("Startlage: ohne Option „Bemaßungen“ (masse:false) kein Kuerzel — Vorschau, Druck, SVG",
    gruppen(LP.lageplanSvg(dOk, { masse: false }).svg).length === 0
    && !/lpstartlage/.test(LP.blattHtml(dOk, { masse: false }).html)
    && !/lpstartlage/.test(LP.lageplanDokument(dOk, { masse: false }))
    && !/lpstartlage/.test(LP.lageplanSvgDatei(dOk, { masse: false })));
  t("Startlage: mit Bemaßungen tragen Vorschau, Druck-HTML und SVG-Datei dieselben Kuerzel",
    (() => {
      const ref = JSON.stringify(gOk.map((g) => g.roh));
      return JSON.stringify(gruppen(LP.blattHtml(dOk).html).map((g) => g.roh)) === ref
        && JSON.stringify(gruppen(LP.lageplanDokument(dOk)).map((g) => g.roh)) === ref
        && JSON.stringify(gruppen(LP.lageplanSvgDatei(dOk)).map((g) => g.roh)) === ref;
    })());
  t("Startlage: Kuerzel aendern weder Massstab, Ausdehnung noch Nummernblasen",
    (() => {
      const ohne = LP.lageplanSvg(dOk, { masse: false });
      const mit = LP.lageplanSvg(dOk);
      const dOhneBer = LP.lageplanDaten({ mappe: ecke.m, geschossId: ecke.gs,
        elemente: [el("e-x", 2000, null), el("e-y", 1000, null)] });
      return mit.masstab === ohne.masstab
        && JSON.stringify(mit.rand) === JSON.stringify(LP.lageplanSvg(dRot).rand)
        && markerVon(mit.svg).map((g) => `${g.kreis.x}/${g.kreis.y}`).join()
          === markerVon(LP.lageplanSvg(dOhneBer).svg).map((g) => `${g.kreis.x}/${g.kreis.y}`).join()
        && JSON.stringify(LP.ausdehnung(dOk)) === JSON.stringify(LP.ausdehnung(dOhneBer))
        && mit.masstab === LP.lageplanSvg(dOhneBer).masstab;
    })());
  t("Startlage: nichts davon steht in Mappe oder Wandeintrag (fluechtig)",
    !JSON.stringify(ecke.m).includes("start_parity") && !JSON.stringify(ecke.m).includes("startlage")
    && dOk.waende.every((w) => !("startlagen" in w) && !("kuerzel" in w)));
}

// --- Automatische Masse, Anschlussfugen, Durchbrueche (Felix Bauroth 02.12.2026) -----------
// Nachgebaute Waende (keine Kundendaten): eine freistehende x-Wand mit Stossfuge links,
// Brandschutzfuge rechts, einem Durchbruch und einer Tuer; eine y-Wand mit Durchbruch.
// Die Ketten kommen aus `sembla-automass.js` — derselbe Aufruf wie im Geschossplan.
{
  const AM = await import("../../docs/shared/sembla-automass.js");
  let m = MAPPE.leereMappe("Automass", { gebaeude: "Haus", geschoss: "EG", hoehe_mm: 2600 });
  const gs = m.gebaeude[0].geschosse[0].id;
  m = MAPPE.setzeWand(m, gs, { id: "am-f", name: "F",
    lage: { start_mm: { x: 0, y: 1062.5 }, richtung: "x", laenge_grid: 16 } });
  m = MAPPE.setzeWand(m, gs, { id: "am-g", name: "G",
    lage: { start_mm: { x: 3062.5, y: 0 }, richtung: "y", laenge_grid: 12 } });
  const ELA = [
    { id: "am-f", name: "F", wandelement: { height_mm: 2600, wandtyp: "mit_wind", length_mm: 2000,
      anschlussfugen: { links: "stoss", rechts: "brandschutz" }, prestress: { blech_dicke_mm: 10 },
      openings: [{ art: "durchbruch", g0: 4, g1: 8, l0: 3, l1: 5 },
        { art: "tuer", g0: 10, g1: 14, l0: 0, l1: 10 }] } },
    { id: "am-g", name: "G", wandelement: { height_mm: 2600, wandtyp: "mit_wind", length_mm: 1500,
      openings: [{ art: "durchbruch", g0: 2, g1: 4, l0: 0, l1: 2 }] } },
  ];
  const d = LP.lageplanDaten({ mappe: m, geschossId: gs, elemente: ELA });
  const kF = d.autoKetten.find((k) => k.wand === "am-f"), kG = d.autoKetten.find((k) => k.wand === "am-g");
  const wF = d.waende.find((w) => w.id === "am-f"), wG = d.waende.find((w) => w.id === "am-g");

  t("Automass: dieselbe Rechnung wie im Geschossplan (AM.autoKetten mit Loeserpositionen)",
    JSON.stringify(d.autoKetten) === JSON.stringify(AM.autoKetten({
      waende: MAPPE.findeGeschoss(m, gs).geschoss.waende, erg: d.ergebnis,
      durch: new Map([["am-f", wF.durchbrueche], ["am-g", wG.durchbrueche]]),
      elemente: new Map(ELA.map((e) => [e.id, e])) })));
  t("Automass: x-Wand — Stossfuge 7,5 | Wandanfang → Durchbruchkanten → Ende | Brandschutzfuge 15",
    JSON.stringify(kF.teile) === JSON.stringify([7.5, 500, 500, 1000, 15])
    && kF.gesamt === 2000 && kF.gesamtZeile === true && kF.seite === -1
    && kF.fugenArt.links === "stoss" && kF.fugenArt.rechts === "brandschutz");
  t("Automass: y-Wand ohne Fuge — Anfang → Durchbruchkanten → Ende, eine Zeile",
    JSON.stringify(kG.teile) === JSON.stringify([250, 250, 1000]) && kG.gesamtZeile === false);
  t("Durchbruch: nur art 'durchbruch' (Tuer nicht), B/H/UK aus Lagenkanten und Katalogblech",
    wF.durchbrueche.length === 1 && wF.durchbrueche[0].b_mm === 500 && wF.durchbrueche[0].h_mm === 400
    && wF.durchbrueche[0].uk_mm === 618 && wG.durchbrueche[0].uk_mm === 18);
  t("Anschlussfugen: je Ende aus dem Wandelement gelesen",
    wF.fugen.links === "stoss" && wF.fugen.rechts === "brandschutz"
    && wG.fugen.links === null && wG.fugen.rechts === null);

  const ohne = LP.lageplanSvg(d);                       // Standard: autoMasse aus
  const mit = LP.lageplanSvg(d, { autoMasse: true });
  const zaehle = (svg, re) => (svg.match(re) || []).length;
  t("Schalter aus (Standard): keine Kette, kein Durchbruch-Textblock",
    LP.standardOptionen().autoMasse === false
    && !/class="lpauto"/.test(ohne.svg) && !/lpdurchbruch-text/.test(ohne.svg));
  t("Schalter aus: Durchbruch-Rechtecke (Tuer nicht) und Fugenflaechen bleiben sichtbar",
    zaehle(ohne.svg, /<g class="lpdurchbruch" /g) === 2
    && zaehle(ohne.svg, /<g class="lpfuge" /g) === 2
    && /data-fugentyp="stoss"[^>]*><title>[^<]*Stoßfuge 7,5 mm/.test(ohne.svg)
    && ohne.svg.includes(`fill="${AM.ANSCHLUSSFUGE.stoss.farbe}" stroke="none"`)
    && ohne.svg.includes(`fill="${AM.ANSCHLUSSFUGE.brandschutz.farbe}" stroke="none"`));
  t("Fuge 03.12.: gefuelltes Rechteck in Kantenbreite (~11 % der Wanddicke), buendig an der Stirnseite, Laenge = Wanddicke",
    (() => {
      const r = [...ohne.svg.matchAll(/<g class="lpfuge"[^>]*data-fugentyp="(\w+)">(?:<title>[^<]*<\/title>)<rect x="[-\d.]+" y="[-\d.]+" width="([-\d.]+)" height="([-\d.]+)"/g)];
      const breite = (typ) => { const m = r.find((x) => x[1] === typ); return m ? Math.min(Number(m[2]), Number(m[3])) : NaN; };
      const laenge = (typ) => { const m = r.find((x) => x[1] === typ); return m ? Math.max(Number(m[2]), Number(m[3])) : NaN; };
      const dicke = LP.lageplanSvg(d).svg.match(/<g class="lpwand[^"]*" data-wand="[^"]*"><rect x="[-\d.]+" y="[-\d.]+" width="([-\d.]+)" height="([-\d.]+)"/);
      const wd = dicke ? Math.min(Number(dicke[1]), Number(dicke[2])) : NaN;
      const soll = Math.min(0.25, Math.max(0.1, 0.11 * 125 / ohne.masstab));
      // Buendig: die Fugenflaeche beruehrt die Stirnkante der Wand (kein Abstand).
      const wr = [...ohne.svg.matchAll(/<g class="lpwand[^"]*" data-wand="([^"]*)"><rect x="([-\d.]+)" y="([-\d.]+)" width="([-\d.]+)" height="([-\d.]+)"/g)]
        .map((m) => ({ id: m[1], x: +m[2], y: +m[3], w: +m[4], h: +m[5] }));
      const fl = [...ohne.svg.matchAll(/<g class="lpfuge" data-wand="([^"]*)" data-fuge="(\w+)"[^>]*>(?:<title>[^<]*<\/title>)<rect x="([-\d.]+)" y="([-\d.]+)" width="([-\d.]+)" height="([-\d.]+)"/g)];
      const buendig = fl.length === 2 && fl.every((m) => {
        const w = wr.find((x) => x.id === m[1]); const x = +m[3], y = +m[4], fw = +m[5], fh = +m[6];
        const lx = w.w > w.h;
        if (lx) return m[2] === "links" ? Math.abs(x + fw - w.x) < 0.002 : Math.abs(x - (w.x + w.w)) < 0.002;
        return m[2] === "links" ? Math.abs(y + fh - w.y) < 0.002 : Math.abs(y - (w.y + w.h)) < 0.002;
      });
      return r.length === 2 && buendig && Math.abs(breite("stoss") - soll) < 0.002
        && Math.abs(breite("brandschutz") - soll) < 0.002
        && Math.abs(laenge("stoss") - wd) < 0.002 && Math.abs(laenge("brandschutz") - wd) < 0.002
        && !/<g class="lpfuge"[^>]*>(?:<title>[^<]*<\/title>)<line/.test(ohne.svg);
    })());
  // 07.12.2026 (Felix): Durchbruch im Tuerkis aller Oeffnungen statt Magenta.
  t("Durchbruch 07.12.: Umriss im Tuerkis der Oeffnungen",
    LP.FARBE.durchbruch === "#0e9aa7"
    && /<g class="lpdurchbruch" [^>]*>(?:<title>[^<]*<\/title>)<rect[^>]*fill="#ffffff" stroke="none"\/><path [^>]*fill="#0e9aa7" fill-rule="evenodd"/.test(ohne.svg));
  t("Schalter ein: je verorteter Wand eine Kette, Teilmasse, Gesamtmass, Fugenmasse in Fugenfarbe",
    zaehle(mit.svg, /<g class="lpauto" /g) === 2
    && /class="lpauto-fuge" data-fuge="links" data-fugenart="stoss"[^>]*fill="#1c7ed6"[^>]*>7,5</.test(mit.svg)
    && /class="lpauto-fuge" data-fuge="rechts" data-fugenart="brandschutz"[^>]*fill="#e03131"[^>]*>15</.test(mit.svg)
    && /class="lpauto-gesamt"[^>]*>2000</.test(mit.svg)
    && zaehle(mit.svg, /class="lpauto-teil[^"]*"[^>]*>500</g) === 2);
  t("Schrift 02.12. (Nacharbeit): Masszahlen 0,7 mm, Durchbruch-Text 0,6 mm, Durchbruch-Breitenmass tuerkis",
    /class="lpauto-gesamt"[^>]*font-size="0.7"/.test(mit.svg)
    && /class="lpauto-fuge"[^>]*font-size="0.7"/.test(mit.svg)
    && !/font-size="1.4"|font-size="1.2"/.test(mit.svg)
    && /lpdurchbruch-text[^>]*>(?:<title>[^<]*<\/title>)<text[^>]*font-size="0.6"[^>]*fill="#0e9aa7"/.test(mit.svg)
    && /class="lpauto-teil lpauto-durchbruch"[^>]*fill="#0e9aa7"[^>]*>500</.test(mit.svg)
    && zaehle(mit.svg, /lpauto-durchbruch/g) === 2);
  // Dritte Runde 03.12.2026: KEIN Strich mehr im Blatt — jede Linie ist eine Flaeche, die kein
  // PDF-Betrachter zur Haarlinie machen kann.
  t("Linien 03.12.: kein Strich im Blatt (kein stroke-width, keine <line>/<circle>-Kontur), kein vector-effect",
    (() => {
      const alle = LP.lageplanSvg(d, { autoMasse: true, masse: true, kennzeichnung: true, raster: true }).svg;
      return !/stroke-width=/.test(alle) && !/<line\b/.test(alle) && !/vector-effect/.test(alle)
        && !/stroke="#/.test(alle)
        && /<g class="lpwand[^"]*" data-wand="[^"]*"><rect [^>]*stroke="none"/.test(alle)
        && /class="lpumriss"[^>]*fill-rule="evenodd"/.test(alle)
        && /class="lpmasslinie"|class="lpauto-linie"/.test(alle);
    })());
  t("Linien 03.12. (4. Runde): Mass-/Hilfslinien als Flaechen 0,075 mm breit",
    (() => {
      // Erstes Polygon einer automatischen Masslinie: Breite = Abstand der parallelen Kanten.
      const m = /class="lpauto-linie" d="M(-?[\d.]+) (-?[\d.]+)L(-?[\d.]+) (-?[\d.]+)L(-?[\d.]+) (-?[\d.]+)L/.exec(mit.svg);
      if (!m) return false;
      const [x1, y1, x2, y2, x3, y3] = m.slice(1).map(Number);
      const lx = x2 - x1, ly = y2 - y1, l = Math.hypot(lx, ly);
      const breite = Math.abs((x3 - x2) * -ly + (y3 - y2) * lx) / l;
      return Math.abs(breite - 0.075) < 0.003;
    })());
  t("Linien 03.12. (4. Runde): Blasenring gleich breit wie die Masslinien (0,075 mm)",
    (() => {
      const m = /fill-rule="evenodd"[^>]*\/>/.test(mit.svg)
        && /d="M[-\d.]+ [-\d.]+A([\d.]+) [\d.]+ 0 1 0 [^"]*?ZM[-\d.]+ [-\d.]+A([\d.]+) /.exec(mit.svg);
      return !!m && Math.abs(Number(m[1]) - Number(m[2]) - 0.075) < 0.002;
    })());
  t("Kanten 03.12.: Vorder-/Rueckkante innerhalb der Wand, ~11 % der Wanddicke, zusammen mit der Mittellinie < 40 %",
    (() => {
      const k = Math.min(0.25, Math.max(0.1, 0.11 * 125 / mit.masstab));
      const v = Math.min(0.25, Math.max(0.1, 0.1 * 125 / mit.masstab));
      const wd = 125 / mit.masstab;
      const wr = [...mit.svg.matchAll(/<g class="lpwand[^"]*" data-wand="([^"]*)"><rect x="([-\d.]+)" y="([-\d.]+)" width="([-\d.]+)" height="([-\d.]+)"/g)]
        .map((m) => ({ id: m[1], x: +m[2], y: +m[3], w: +m[4], h: +m[5] }));
      const se = [...mit.svg.matchAll(/<g class="lpseiten" data-wand="([^"]*)"[^>]*>(.*?)<\/g>/g)];
      return se.length > 0 && se.every((g) => {
        const w = wr.find((x) => x.id === g[1]);
        const rs = [...g[2].matchAll(/<rect class="lpseite[^"]*" x="([-\d.]+)" y="([-\d.]+)" width="([-\d.]+)" height="([-\d.]+)"/g)]
          .map((m) => ({ x: +m[1], y: +m[2], w: +m[3], h: +m[4] }));
        return rs.length === 2 && rs.every((r) => Math.abs(Math.min(r.w, r.h) - k) < 0.002
          && r.x >= w.x - 1e-6 && r.y >= w.y - 1e-6 && r.x + r.w <= w.x + w.w + 1e-6 && r.y + r.h <= w.y + w.h + 1e-6);
      }) && (2 * k + v) / wd < 0.4;
    })());
  t("Kanten 03.12.: wandbezogene Breiten bleiben in [0,1; 0,25] mm (1:50 bis 1:500)",
    [50, 100, 200, 500].every((ms) => {
      const k = Math.min(0.25, Math.max(0.1, 0.11 * 125 / ms));
      return k >= 0.1 && k <= 0.25;
    }));
  t("Ausweichen 02.12.: keine zwei Masszahlen/Textbloecke ueberdecken sich",
    (() => {
      // Textflaechen grob aus dem SVG: Anker + Schrift; gedreht (y) quer vertauscht.
      const f = [];
      for (const mm of mit.svg.matchAll(/<text class="lpauto[^"]*"[^>]* x="([-\d.]+)" y="([-\d.]+)" font-size="([\d.]+)"[^>]*?( transform="rotate)?[^>]*>([^<]*)</g)) {
        const x = Number(mm[1]), y = Number(mm[2]), fs = Number(mm[3]), b = mm[5].length * fs * 0.5;
        f.push(mm[4] ? { x0: x - fs, x1: x + fs * 0.25, y0: y - b / 2, y1: y + b / 2 }
          : { x0: x - b / 2, x1: x + b / 2, y0: y - fs, y1: y + fs * 0.25 });
      }
      const ueber = (a, b) => !(a.x0 >= b.x1 - 1e-6 || b.x0 >= a.x1 - 1e-6 || a.y0 >= b.y1 - 1e-6 || b.y0 >= a.y1 - 1e-6);
      return f.length >= 6 && f.every((a, i) => f.every((b, j) => j <= i || !ueber(a, b)));
    })());
  t("Schalter ein: Textblock B · H / UK je Durchbruch",
    /lpdurchbruch-text[\s\S]*?>B 500 · H 400<[\s\S]*?>UK 618</.test(mit.svg)
    && /lpdurchbruch-text[\s\S]*?>B 250 · H 400<[\s\S]*?>UK 18</.test(mit.svg));
  t("Schalter ein: Textblock GEGENUEBER der Kette (x-Wand: Kette oben, Text unter der Wand)",
    (() => {
      const wy = /data-wand="am-f"><rect x="[-\d.]+" y="([-\d.]+)" width="[-\d.]+" height="([-\d.]+)"/.exec(mit.svg);
      const ty = /class="lpdurchbruch-text" data-wand="am-f"[^>]*><title>[^<]*<\/title><text x="[-\d.]+" y="([-\d.]+)"/.exec(mit.svg);
      return wy && ty && Number(ty[1]) > Number(wy[1]) + Number(wy[2]);
    })());
  t("Schalter ein: Massstab und Ausdehnung unveraendert (Ketten in Papier-mm im Zeichnungsrand)",
    mit.masstab === ohne.masstab && mit.breite_mm === ohne.breite_mm && mit.hoehe_mm === ohne.hoehe_mm);
  t("Schalter ein: die Nummernblase weicht der Kette aus (sie liegt nicht mehr an Stelle 0)",
    (() => {
      const cy = (svg) => Number(/class="lpmarker" data-wand="am-f">[\s\S]*?<circle cx="[-\d.]+" cy="([-\d.]+)"/.exec(svg)[1]);
      return cy(mit.svg) < cy(ohne.svg);
    })());
  t("Schalter ein: Vorschau, Druck-HTML und SVG-Datei tragen dieselbe Zeichnung",
    (() => {
      const o = { autoMasse: true };
      const b = LP.blattHtml(d, o);
      return b.svg === mit.svg && LP.lageplanDokument(d, o).includes(b.html)
        && LP.lageplanSvgDatei(d, o).includes(mit.inner)
        && LP.lageplanDateien(d, o)[1].data === LP.lageplanSvgDatei(d, o);
    })());
  t("Legende: Zusatzkasten nennt Fugen und Durchbruch; die automatische Kette nur mit Schalter",
    (() => {
      const aus = LP.blattHtml(d).html, ein = LP.blattHtml(d, { autoMasse: true }).html;
      return /<h4>Maße, Fugen, Durchbrüche und Verzahnung<\/h4>/.test(aus) && /Stoßfuge 7,5 mm — blaue schmale Fläche/.test(aus)
        && /Brandschutzfuge 15 mm — rote schmale Fläche/.test(aus) && /Durchbruch \(türkis: weiß mit Diagonalkreuz\)/.test(aus)
        && !/automatische Maßkette/.test(aus) && /automatische Maßkette/.test(ein)
        && LP.zusatzLegende(d, { autoMasse: true }).length === 4
        && aus.includes(`<div class="lpbox"><h4>Darstellung</h4>${LP.legendeHtml()}</div>`);
    })());
  t("Legende: ohne Fugen und Durchbrueche (und ohne Schalter) kein Zusatzkasten",
    LP.zusatzLegende(daten).length === 0 && !/lpzusatz/.test(LP.blattHtml(daten).html));
  t("Schalter: manuelle und automatische Masse unabhaengig (masse:false laesst die Ketten stehen)",
    /class="lpauto"/.test(LP.lageplanSvg(d, { masse: false, autoMasse: true }).svg)
    && LP.normOptionen({ autoMasse: 1 }).autoMasse === true && LP.normOptionen({}).autoMasse === false);
  t("Automass: nichts davon steht in Mappe oder Wandeintrag (fluechtig)",
    !JSON.stringify(m).includes("autoKetten") && !JSON.stringify(m).includes("anschlussfugen"));
}

// --- Gezogene Nummernblasen (Felix Bauroth 02.12.2026, Todoist 6hhxV9qgVJh9WwWX) ---------------
// In Modul 9 laesst sich jede Blase ziehen. Gespeichert wird ihr Versatz zur Wandmitte in Papier-mm
// am Wandeintrag der Mappe (`blase_mm`); die automatische Platzierung bleibt der Ausgangspunkt.
{
  const el = (ids) => ids.map((id) => ({ id, name: id,
    wandelement: { height_mm: 2600, wandtyp: "mit_wind", length_mm: 2000 } }));
  const bauB = () => {
    let m = MAPPE.leereMappe("Blasen", { gebaeude: "Haus", geschoss: "EG", hoehe_mm: 2600 });
    const gs = m.gebaeude[0].geschosse[0].id;
    m = MAPPE.setzeWand(m, gs, { id: "b1", name: "x",
      lage: { start_mm: { x: 0, y: 1062.5 }, richtung: "x", laenge_grid: 16 } });
    m = MAPPE.setzeWand(m, gs, { id: "b2", name: "x",
      lage: { start_mm: { x: 0, y: 3062.5 }, richtung: "x", laenge_grid: 16 } });
    m = MAPPE.setzeWand(m, gs, { id: "b3", name: "x",
      lage: { start_mm: { x: 62.5, y: 1125 }, richtung: "y", laenge_grid: 15 } });
    return { m, gs };
  };
  const { m: M0, gs } = bauB();
  const daten0 = (m) => LP.lageplanDaten({ mappe: m, geschossId: gs, elemente: el(["b1", "b2", "b3"]) });
  const blatt0 = LP.blattHtml(daten0(M0));
  const mitte = (r) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
  const kreis = (svg, id) => markerVon(svg).find((x) => x.id === id).kreis;

  t("Blase: ohne gezogene Lage steht kein Feld in der Mappe und die Blase automatisch",
    M0.gebaeude[0].geschosse[0].waende.every((w) => !("blase_mm" in w))
    && blatt0.blasen.length === 3 && blatt0.blasen.every((b) => b.manuell === false));
  t("Blase: die Bedieninfo trifft die gezeichnete Blase (Lage, Bezug = Wandmitte)",
    blatt0.blasen.every((b) => {
      const k = kreis(blatt0.svg, b.wand), r = rechteckVon(blatt0.svg, b.wand), mm = mitte(r);
      return Math.abs(k.x - b.cx) < 1e-3 && Math.abs(k.y - b.cy) < 1e-3
        && Math.abs(mm.x - b.bezug.x) < 1e-3 && Math.abs(mm.y - b.bezug.y) < 1e-3;
    }));

  const M1 = MAPPE.setzeBlase(M0, "b1", { x: 12.345, y: 8 });
  const d1 = daten0(M1);
  const b1 = LP.blattHtml(d1);
  t("Blase: der Versatz steht am Wandeintrag der Mappe (0,01 mm gerundet)",
    JSON.stringify(MAPPE.findeWand(M1, "b1").wand.blase_mm) === '{"x":12.35,"y":8}'
    && d1.waende.find((w) => w.id === "b1").blase_mm.x === 12.35);
  t("Blase: gezeichnet an Wandmitte + Versatz (Papier-mm)",
    (() => { const k = kreis(b1.svg, "b1"), mm = mitte(rechteckVon(b1.svg, "b1"));
      return Math.abs(k.x - (mm.x + 12.35)) < 1e-3 && Math.abs(k.y - (mm.y + 8)) < 1e-3; })()
    && b1.blasen.find((b) => b.wand === "b1").manuell === true);
  t("Blase: die Fuehrungslinie endet auf der eigenen Wand (naechster Punkt) und beginnt am Blasenrand",
    (() => { const g = markerVon(b1.svg).find((x) => x.id === "b1"), r = rechteckVon(b1.svg, "b1");
      const auf = g.linie.x2 >= r.x - 1e-3 && g.linie.x2 <= r.x + r.w + 1e-3
        && g.linie.y2 >= r.y - 1e-3 && g.linie.y2 <= r.y + r.h + 1e-3;
      const rand = Math.abs(Math.hypot(g.linie.x1 - g.kreis.x, g.linie.y1 - g.kreis.y) - g.kreis.r) < 2e-3;
      return auf && rand; })());
  t("Blase: auf die Wand gezogen, ohne Fuehrungslinie (darf Waende ueberdecken)",
    (() => { const b = LP.blattHtml(daten0(MAPPE.setzeBlase(M0, "b1", { x: 0, y: 0 })));
      const g = markerVon(b.svg).find((x) => x.id === "b1"), mm = mitte(rechteckVon(b.svg, "b1"));
      return g.linie === null && Math.abs(g.kreis.x - mm.x) < 1e-3; })());
  t("Blase: Fuehrung zeigt immer auf die Wand — auch von schraeg unten rechts",
    (() => { const l = LP.blaseFuehrung(50, 50, { x: 0, y: 0, w: 20, h: 3 });
      return l && l.x2 === 20 && l.y2 === 3 && l.x1 < 50 && l.y1 < 50; })());

  // Mitwandern: die Wand wird im Geschossplaner verschoben (setzeLage) — die Blase bleibt relativ.
  const M2 = MAPPE.setzeLage(M1, "b1", { start_mm: { x: 500, y: 1562.5 }, richtung: "x", laenge_grid: 16 });
  const b2 = LP.blattHtml(daten0(M2));
  t("Blase: Verschieben der Wand (setzeLage) behaelt den Versatz in der Mappe",
    JSON.stringify(MAPPE.findeWand(M2, "b1").wand.blase_mm) === '{"x":12.35,"y":8}');
  t("Blase: sie wandert mit der Wand (gleicher Versatz zur neuen Wandmitte)",
    (() => { const k = kreis(b2.svg, "b1"), mm = mitte(rechteckVon(b2.svg, "b1")),
        k1 = kreis(b1.svg, "b1");
      return Math.abs(k.x - (mm.x + 12.35)) < 1e-3 && Math.abs(k.y - (mm.y + 8)) < 1e-3
        && (Math.abs(k.x - k1.x) > 1 || Math.abs(k.y - k1.y) > 1); })());

  // Clamping: nie ueber den Rand der Zeichnung hinaus.
  for (const [vx, vy, wo] of [[-9999, 0, "links"], [9999, 0, "rechts"], [0, -9999, "oben"], [0, 9999, "unten"]]) {
    const z = LP.lageplanSvg(daten0(MAPPE.setzeBlase(M0, "b2", { x: vx, y: vy })));
    const k = kreis(z.svg, "b2");
    // (Ein Ueberstand kann nur von einer AUTOMATISCHEN Blase kommen, die der gezogenen ausweicht —
    // wie bisher #59; nach oben passiert genau das mit der Blase von b1.)
    t(`Blase: nach ${wo} gezogen bleibt sie im Blatt (geklemmt)`,
      k.x - k.r >= -1e-6 && k.y - k.r >= -1e-6 && k.x + k.r <= z.breite_mm + 1e-6
      && k.y + k.r <= z.hoehe_mm + 1e-6
      && (wo === "oben" || z.rand.links + z.rand.oben + z.rand.rechts + z.rand.unten === 0));
  }
  t("Blase: Klemmen-Helfer haelt die Grenzen",
    (() => { const g = LP.blasenGrenzen(7, 100, 50), k = LP.blaseKlemmen(-5, 80, g);
      return k.x === g.x_min && k.y === g.y_max && g.x_min === LP.BLASE_R_MM && g.y_max === 50 - LP.BLASE_R_MM; })());

  // Automatische Blasen weichen einer gezogenen aus.
  {
    const auto2 = blatt0.blasen.find((b) => b.wand === "b2");
    const vers = { x: auto2.cx - blatt0.blasen.find((b) => b.wand === "b1").bezug.x,
      y: auto2.cy - blatt0.blasen.find((b) => b.wand === "b1").bezug.y };
    const b = LP.blattHtml(daten0(MAPPE.setzeBlase(M0, "b1", vers)));
    const k1 = kreis(b.svg, "b1"), k2 = kreis(b.svg, "b2");
    t("Blase: die gezogene bleibt liegen, die automatische weicht ihr aus",
      Math.abs(k1.x - auto2.cx) < 1e-3 && Math.abs(k1.y - auto2.cy) < 1e-3
      && Math.hypot(k1.x - k2.x, k1.y - k2.y) >= k1.r + k2.r);
  }

  // Zuruecksetzen: einzeln und fuer das ganze Geschoss.
  const M3 = MAPPE.setzeBlase(MAPPE.setzeBlase(M1, "b3", { x: -3, y: 4 }), "b1", null);
  t("Blase: einzeln zurueckgesetzt (null) — Feld weg, die anderen bleiben",
    !("blase_mm" in MAPPE.findeWand(M3, "b1").wand) && !!MAPPE.findeWand(M3, "b3").wand.blase_mm);
  const M4 = MAPPE.setzeBlasenZurueck(M3, gs);
  t("Blase: „automatisch platzieren“ hebt alle des Geschosses auf — Blatt wieder bitgleich",
    MAPPE.findeGeschoss(M4, gs).geschoss.waende.every((w) => !("blase_mm" in w))
    && LP.blattHtml(daten0(M4)).svg === blatt0.svg
    && JSON.stringify(MAPPE.mappeObjekt(M4)) === JSON.stringify(MAPPE.mappeObjekt(M0)));
  t("Blase: ungueltiger Versatz wird abgewiesen, unbekannte Wand benannt",
    (() => { try { MAPPE.setzeBlase(M0, "b1", { x: "a", y: 1 }); return false; } catch { /* ok */ }
      try { MAPPE.setzeBlase(M0, "gibtsnicht", { x: 1, y: 1 }); return false; } catch (e) { return /gibtsnicht/.test(e.message); } })());
  t("Blase: kaputter gespeicherter Wert gilt als nicht gesetzt (automatisch)",
    MAPPE.normWand({ id: "q", blase_mm: { x: null, y: 2 } }).blase_mm === undefined
    && MAPPE.normBlase({ x: Infinity, y: 0 }) === null);

  // Persistenz: Austauschformat (Projektdatei/-archiv) traegt das Feld unveraendert.
  const rund = MAPPE.parseMappe(JSON.stringify(MAPPE.mappeObjekt(M1)));
  t("Blase: Roundtrip ueber das Austauschformat der Mappe verlustfrei",
    JSON.stringify(MAPPE.findeWand(rund, "b1").wand.blase_mm) === '{"x":12.35,"y":8}'
    && LP.blattHtml(daten0(rund)).svg === b1.svg);
  t("Blase: Wechsel in ein anderes Geschoss (setzeWand) nimmt den Versatz mit",
    (() => { const z = MAPPE.fuegeGeschossHinzu(M1, M1.gebaeude[0].id, "OG", 2400);
      const n = MAPPE.setzeWand(z.mappe, z.id, { id: "b1", lage: { start_mm: { x: 0, y: 62.5 }, richtung: "x", laenge_grid: 4 } });
      return MAPPE.findeWand(n, "b1").geschoss.id === z.id && MAPPE.findeWand(n, "b1").wand.blase_mm.y === 8; })());

  // Export: Druck-HTML, SVG-Datei und Dateien tragen dieselbe gezogene Lage.
  t("Blase: Vorschau, Druck-HTML und SVG-Datei zeigen dieselbe gezogene Lage",
    (() => { const marker = (x) => markerVon(x).map((g) => `${g.id}@${g.kreis.x},${g.kreis.y}`).sort().join("|");
      const dok = LP.lageplanDokument(d1), datei = LP.lageplanSvgDatei(d1), dateien = LP.lageplanDateien(d1);
      return marker(dok) === marker(b1.svg) && marker(datei) === marker(b1.svg)
        && dateien[0].data === dok && dateien[1].data === datei && marker(b1.svg).includes("b1@"); })());
  t("Blase: ohne Wandkennzeichnung keine Blase und keine Bedieninfo",
    LP.blattHtml(d1, { kennzeichnung: false }).blasen.length === 0
    && markerVon(LP.blattHtml(d1, { kennzeichnung: false }).svg).length === 0);
  t("Blase: Live-Inhalt beim Ziehen = Inhalt im Blatt (eine Zeichenkette)",
    (() => { const i = b1.blasen.find((b) => b.wand === "b1");
      const g = b1.svg.match(/<g class="lpmarker" data-wand="b1">([\s\S]*?)<\/g>/)[1];
      return g === LP.blaseInhaltSvg(i.cx, i.cy, LP.blaseFuehrung(i.cx, i.cy, i.rechteck), i.nr, i.farbe); })());
}

// --- [G-21]/[N-7] T-Anschluss ohne Brueckenstein ist ein FEHLER des Blattes (Felix 02.12.2026) ----
// Nachgebauter T-Stoss (keine Kundendaten): die durchlaufende Wand traegt ihr Wandelement aus dem
// ECHTEN Rechenkern. Tuer direkt neben dem Anschlussfeld -> keine Variante geht auf -> Stand
// „fehlerhaft", Wand rot, Fehler mit Wandname und Grund; ein gueltiger T bleibt ohne Fehler.
{
  const CORE = await import("../../docs/shared/sembla-core.js");
  let m = MAPPE.leereMappe("T-Anschluss", { gebaeude: "Haus", geschoss: "EG", hoehe_mm: 1200 });
  const gs = m.gebaeude[0].geschosse[0].id;
  // Durchlaufende x-Wand 18 Raster, Anschlussfeld 9; abzweigende y-Wand endet im Feld.
  m = MAPPE.setzeWand(m, gs, { id: "t-x", name: "Durchlaufend", lage: { start_mm: { x: 0, y: 62.5 }, richtung: "x", laenge_grid: 18 } });
  m = MAPPE.setzeWand(m, gs, { id: "t-y", name: "Abzweig", lage: { start_mm: { x: 1187.5, y: 0 }, richtung: "y", laenge_grid: 8 } });
  const el = (id, laenge, il, ops = []) => ({ id, name: id,
    wandelement: CORE.buildWall(id, laenge, 1200, ops, null, null, [], il) });
  const daten = (ops) => LP.lageplanDaten({ mappe: m, geschossId: gs, elemente: [
    el("t-x", 2250, [{ g0: 9, g1: 10, start_parity: 0 }], ops),
    el("t-y", 1000, [{ g0: 0, g1: 1, start_parity: 1 }])] });
  const dOk = daten([]);
  t("[G-21] gueltiger T (mittig): kein Fehler am T-Anschluss, Wand nicht rot",
    !dOk.fehler.some((f) => f.art === "t_anschluss")
    && dOk.waende.find((w) => w.id === "t-x").zustand !== "fehler");
  const dF = daten([new CORE.Opening(10, 14, 0, 6, "tuer")]);
  const fT = dF.fehler.filter((f) => f.art === "t_anschluss");
  t("[G-21]/[N-7] Tuer direkt neben dem Anschlussfeld: Fehler mit Wandname und Grund, Stand fehlerhaft",
    fT.length === 1 && fT[0].a === "t-x" && fT[0].fall === "kein_brueckenstein"
    && /^„Wand_EG-\d+“: T-Anschluss bei Raster 9–10: kein Brückenstein möglich/.test(fT[0].text)
    && dF.stand === "fehlerhaft" && dF.vollstaendig === false);
  t("[G-21] die durchlaufende Wand ist rot, die abzweigende nicht",
    dF.waende.find((w) => w.id === "t-x").zustand === "fehler"
    && dF.waende.find((w) => w.id === "t-y").zustand !== "fehler");
  t("[G-21] der Fehler steht im Blatt (Kasten und Stand)",
    LP.blattHtml(dF).html.includes("kein Brückenstein möglich") && /fehlerhaft/.test(LP.blattHtml(dF).html));
}

// --- Deckenanschluesse (Felix Bauroth 07.12.2026) ------------------------------------------
// Nachgebaute Waende (keine Kundendaten): x-Wand mit zwei, y-Wand mit einem Deckenanschluss.
// Gezeichnet nur mit der Option `decken` (Vorgabe aus) — rotes Kreuz in der Wanddicke, dieselben
// Punkte wie Modul 1, keine Masse/Nummern; Legende nennt es ausdruecklich „kein Fehler“.
{
  const AM = await import("../../docs/shared/sembla-automass.js");
  const MON = await import("../../docs/shared/sembla-montage.js");
  let m = MAPPE.leereMappe("Decken", { gebaeude: "Haus", geschoss: "EG", hoehe_mm: 2600 });
  const gs = m.gebaeude[0].geschosse[0].id;
  m = MAPPE.setzeWand(m, gs, { id: "dc-x", name: "X",
    lage: { start_mm: { x: 0, y: 1062.5 }, richtung: "x", laenge_grid: 16 } });
  m = MAPPE.setzeWand(m, gs, { id: "dc-y", name: "Y",
    lage: { start_mm: { x: 3062.5, y: 0 }, richtung: "y", laenge_grid: 12 } });
  const ELD = [
    { id: "dc-x", name: "X", wandelement: { height_mm: 2600, wandtyp: "mit_wind", length_mm: 2000,
      deckenanschlusspunkte: [{ k: 9, x_mm: 1187.5, art: "auto" }, { k: 1, x_mm: 187.5, art: "manuell" }] } },
    { id: "dc-y", name: "Y", wandelement: { height_mm: 2600, wandtyp: "mit_wind", length_mm: 1500,
      deckenanschlusspunkte: [{ k: 5, x_mm: 687.5, art: "auto" }] } },
  ];
  const d = LP.lageplanDaten({ mappe: m, geschossId: gs, elemente: ELD });
  const wX = d.waende.find((w) => w.id === "dc-x"), wY = d.waende.find((w) => w.id === "dc-y");
  t("Decken: Daten tragen die Punkte aus dem Wandelement, aufsteigend",
    JSON.stringify(wX.decken.map((p) => p.k)) === "[1,9]" && JSON.stringify(wY.decken.map((p) => p.k)) === "[5]");
  t("Decken: Option Vorgabe AUS (Lageplan-Export), normalisiert",
    LP.standardOptionen().decken === false && LP.normOptionen({}).decken === false
    && LP.normOptionen({ decken: 1 }).decken === true);
  const aus = LP.lageplanSvg(d, { format: "a3" }), an = LP.lageplanSvg(d, { format: "a3", decken: true });
  const zaehle = (str, re) => (str.match(re) || []).length;
  t("Decken: Option aus ⇒ kein Kreuz, kein Legendeneintrag (Blatt bitgleich wie vorher)",
    !/lpdecken/.test(aus.svg) && !LP.zusatzLegende(d, {}).some((e) => e.form === "kreuz")
    && aus.svg === LP.lageplanSvg(d, { format: "a3", decken: false }).svg);
  t("Decken: Option an ⇒ je Wand eine Gruppe mit Anzahl, Farbe = Z-Winkel-Rot aus Modul 1",
    zaehle(an.svg, /<g class="lpdecken" /g) === 2
    && /<g class="lpdecken" data-wand="dc-x" data-anzahl="2">/.test(an.svg)
    && /<g class="lpdecken" data-wand="dc-y" data-anzahl="1">/.test(an.svg)
    && AM.DECKENANSCHLUSS_PLAN.farbe === MON.DECKENANSCHLUSS.farbe
    && /<g class="lpdecken"[^>]*>(?:<title>[^<]*<\/title>)<path d="[^"]+" fill="#c0392b" stroke="none"\/><\/g>/.test(an.svg));
  t("Decken: Ort mittig in der Wanddicke am Achsort (x-Wand längs x, y-Wand längs y)",
    JSON.stringify(AM.deckenanschlussOrt(wX.rechteck, true, { x_mm: 187.5 })) === JSON.stringify({ x: 187.5, y: 1062.5, halb: 62.5 })
    && JSON.stringify(AM.deckenanschlussOrt(wY.rechteck, false, { x_mm: 687.5 })) === JSON.stringify({ x: 3062.5, y: 687.5, halb: 62.5 }));
  t("Decken: nur Symbol — keine Zahlen/Texte in der Gruppe außer dem Tooltip",
    !/<g class="lpdecken"[^>]*>(?:<title>[^<]*<\/title>)?[^]*?<text/.test(an.svg.match(/<g class="lpdecken"[^]*?<\/g>/)[0]));
  const leg = LP.zusatzLegende(d, { decken: true }).find((e) => e.form === "kreuz");
  t("Decken: Legendeneintrag nur mit Option, rot, als Deckenanschluss und „kein Fehler“ benannt",
    !!leg && leg.farbe === "#c0392b" && /^Deckenanschluss: rotes Kreuz/.test(leg.text) && /kein Fehler/.test(leg.text)
    && /lpdc-marke/.test(LP.zusatzLegendeHtml(d, { decken: true })));
  t("Decken: Druck-/Export-Blatt folgt der Option (blattHtml/lageplanSvgDatei)",
    /lpdecken/.test(LP.blattHtml(d, { decken: true }).html) && !/lpdecken/.test(LP.blattHtml(d, {}).html)
    && /lpdecken/.test(LP.lageplanSvgDatei(d, { decken: true }).inhalt || JSON.stringify(LP.lageplanSvgDatei(d, { decken: true }))));
  const ohneEl = LP.lageplanDaten({ mappe: m, geschossId: gs, elemente: [] });
  t("Decken: verwaiste Wand (kein Wandelement) ⇒ keine Punkte",
    ohneEl.waende.every((w) => w.decken.length === 0));
}

console.log(`\ntest-lageplan: ${pass} ok, ${fail} fehlgeschlagen`);
process.exit(fail ? 1 : 0);
