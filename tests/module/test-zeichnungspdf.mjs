// Logik-Test der gesammelten Zeichnungs-PDFs (docs/shared/sembla-zeichnungspdf.js, #98/#107).
//
// Geprueft wird die DOM-freie Ableitung, aus der der Sammelexport in Modul 0 entsteht:
//
//   * die Blattfolge je Geschoss — Lageplan zuerst, danach je zugeordneter Wand
//     genau ein Wandblatt, die Wandblaetter in alphabetischer NAMENSFOLGE (#107),
//     die Folge der Geschossdateien in der Reihenfolge der Projektmappe;
//   * die SELBSTGENUEGSAMKEIT der Zeichenkette, die TATSAECHLICH gerastert wird
//     (`blattSvg()`, #98/#107): kein `foreignObject`, kein externer Verweis, kein
//     Stylesheet — genau daran ist der Export mit c74837c gescheitert (Blink fuehrt ein
//     SVG-Bild mit `foreignObject` als nicht single-origin, die Leinwand wird verunreinigt
//     und `toBlob()` wirft „Tainted canvases may not be exported"). Geprueft wird das
//     ausdruecklich AM PLANHINTERGRUND-FALL: das Bild reist als Data-URL mit;
//   * dass die kanonischen ZEICHNUNGEN unveraendert eingebettet werden ([D-6]/[N-1]):
//     das `inner` von `lageplanSvg()`/`zeichnungSvg()` steht byteweise im Blatt, und die
//     Seitengeometrie ist das kanonische Papiermass (`BLATT`/`blattInnen`);
//   * dass die SVG-nativ gesetzten Blattbeigaben (Legende, Schriftfeld, Fusstexte)
//     wortlaut- und farbgleich zu den HTML-Bausteinen sind — sie stehen im PDF-Baustein
//     lokal (wie der Brandschutzschluessel seit #79), gesichert wird das hier statt
//     durch eine Verdrahtung;
//   * dass ein verwaister Eintrag ([L-4]) benannt und uebersprungen wird;
//   * kollisionsfreie, verstaendliche Dateinamen;
//   * die ECHTE PDF-Struktur (Rumpf, xref mit richtigen Offsets, Seitenbaum,
//     MediaBox, Bildplatzierung, Lesezeichen in Seitenreihenfolge) — deterministisch,
//     mit einer eingesetzten Rasterhilfe statt eines Browsers.
//
// Checkout-autark: alle Waende kommen synthetisch aus dem Core, keine Fixture-Dateien,
// keine vertrauliche Geometrie, kein Netz. Der Planhintergrund ist eine winzige
// Data-URL — dieselbe Form, die Modul 0 aus der Bilddatenbank baut ([L-8]/[N-9]).
//
// Aufruf:  node tests/module/test-zeichnungspdf.mjs

import { buildWall, Opening, wirksameZwischenpunkte } from "../../docs/shared/sembla-core.js";
// #110: Kennfarbe und Klartext des Einlegeblechs als Vergleichsmassstab beider Legenden.
import * as MONT from "../../docs/shared/sembla-montage.js";
import { standardEingaben } from "../../docs/shared/storage.js";
import * as MAPPE from "../../docs/shared/sembla-projektmappe.js";
import * as LP from "../../docs/shared/sembla-lageplan.js";
import * as Z from "../../docs/shared/sembla-zeichnung.js";
import * as PDF from "../../docs/shared/sembla-zeichnungspdf.js";

const checks = []; const ok = (n, c) => checks.push([n, !!c]);

// --- Pruefaufbau -----------------------------------------------------------
// Ein Projekt, zwei Gebaeude, vier Geschosse. Zwei davon heissen im SELBEN Gebaeude
// gleich („EG") — daran haengt die Kollisionsfreiheit der Dateinamen.

let m = MAPPE.leereMappe("Pruefprojekt", { gebaeude: "Haus A", geschoss: "EG", hoehe_mm: 2600 });
m = MAPPE.setzeKopfdaten(m, { bauherr: "Bauherrschaft Muster", plan_nr: "A-101", index: "b", gez: "TB" });
const gebA = m.gebaeude[0].id;
const gsA_EG = m.gebaeude[0].geschosse[0].id;
const zweitesGs = MAPPE.fuegeGeschossHinzu(m, gebA, "OG", 2400);
m = zweitesGs.mappe;
const gsA_OG = zweitesGs.id;
// Zweites „EG" IM SELBEN Gebaeude — daran haengt die Kollisionsfreiheit der Namen.
const viertesGs = MAPPE.fuegeGeschossHinzu(m, gebA, "EG", 2600);
m = viertesGs.mappe;
const gsA_EG2 = viertesGs.id;
const gebB = MAPPE.fuegeGebaeudeHinzu(m, "Haus B");
m = gebB.mappe;
const drittesGs = MAPPE.fuegeGeschossHinzu(m, gebB.id, "EG", 2600);
m = drittesGs.mappe;
const gsB_EG = drittesGs.id;

// Haus A · EG: zwei verortete Waende + ein verwaister Eintrag ([L-4]).
m = MAPPE.setzeWand(m, gsA_EG, { id: "w-a", name: "Wand A",
  lage: { start_mm: { x: 0, y: 1062.5 }, richtung: "x", laenge_grid: 16 } });
m = MAPPE.setzeWand(m, gsA_EG, { id: "w-b", name: "Wand B",
  lage: { start_mm: { x: 0, y: 4062.5 }, richtung: "x", laenge_grid: 24 } });
m = MAPPE.setzeWand(m, gsA_EG, { id: "w-weg", name: "Wand ohne Element", lage: null });
// Haus A · OG bleibt leer (Geschoss ohne Wand). Haus B · EG traegt eine Wand.
m = MAPPE.setzeWand(m, gsB_EG, { id: "w-c", name: "Wand C",
  lage: { start_mm: { x: 0, y: 62.5 }, richtung: "x", laenge_grid: 8 } });

const ELEMENTE = [
  { id: "w-a", name: "Wand A", wandelement: buildWall("Wand A", 2000, 2600, []) },
  { id: "w-b", name: "Wand B", wandelement: buildWall("Wand B", 3000, 2600,
      [new Opening(6, 12, 0, 10, "tuer")]) },
  { id: "w-c", name: "Wand C", wandelement: buildWall("Wand C", 1000, 2600, []) },
  // „w-weg" fehlt ABSICHTLICH: verwaister Eintrag ([L-4]).
];

// Kalibrierter Planhintergrund des Geschosses „Haus A · EG" ([N-9]) — genau die Form,
// die Modul 0 uebergibt: fertiger Rahmen in Welt-mm plus Bild als Data-URL.
const HG_URL = "data:image/png;base64,"
  + "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==";
const HINTERGRUND = { status: "gesetzt", url: HG_URL, x: -500, y: -500,
  breite: 9000, hoehe: 7000, mm_je_pixel: 5, name: "eg-grundriss.png" };
const HINTERGRUENDE = new Map([[gsA_EG, HINTERGRUND]]);

const EINGABEN = standardEingaben();
EINGABEN.projekt.name = "Pruefprojekt";
EINGABEN.projekt.plan_nr = "A-101";
const leseEingaben = () => EINGABEN;

// --- 1) Blattfolge eines Geschosses ---------------------------------------

const egA = PDF.blaetterFuerGeschoss({ mappe: m, geschossId: gsA_EG, elemente: ELEMENTE,
  leseEingaben, hintergrund: HINTERGRUND });
ok("Lageplan zuerst, danach je Wand genau ein Blatt",
  egA.seiten.length === 3 && egA.seiten[0].art === "lageplan"
  && egA.seiten[1].art === "wand" && egA.seiten[2].art === "wand");
ok("#107 die Wandfolge ist die alphabetische Namensfolge",
  /Wand A/.test(egA.seiten[1].titel) && /Wand B/.test(egA.seiten[2].titel));
// Benannt wird mit dem Wandnamen der Mappe (`Wand_<Kuerzel>-<Nr>`, Entscheid 03.11.2026) —
// der mitgegebene Name „Wand ohne Element" ist in `normMappe` ueberschrieben.
const NAME_WEG = MAPPE.findeWand(m, "w-weg").wand.name;
ok("[L-4] der verwaiste Eintrag wird namentlich benannt und uebersprungen",
  NAME_WEG === "Wand_EG-3"
  && egA.luecken.length === 1 && egA.luecken[0].includes(`„${NAME_WEG}“`)
  && /verwaister Eintrag/.test(egA.luecken[0]) && /L-4/.test(egA.luecken[0]));

const ogA = PDF.blaetterFuerGeschoss({ mappe: m, geschossId: gsA_OG, elemente: ELEMENTE, leseEingaben });
ok("ein Geschoss ohne Wand behaelt seinen Lageplan als einziges Blatt",
  ogA.seiten.length === 1 && ogA.seiten[0].art === "lageplan" && !ogA.luecken.length);
ok("ein unbekanntes Geschoss wird benannt statt geraten",
  (() => { try { PDF.blaetterFuerGeschoss({ mappe: m, geschossId: "gibtsnicht", elemente: ELEMENTE, leseEingaben }); return false; }
    catch (e) { return /Geschoss/.test(String(e.message)); } })());

// --- 1b) Die Wandblaetter stehen in Namensfolge (#107) --------------------
// Geprueft wird der REALE Ableitungspfad `blaetterFuerGeschoss()` an einer ECHTEN
// zweiten Projektmappe — bewusst nicht an `m`, damit die Dateinamen- und
// PDF-Struktur-Pruefungen unten unberuehrt bleiben. Die Mappenreihenfolge ist in
// jedem Geschoss absichtlich unsortiert.

const lageS = (y) => ({ start_mm: { x: 0, y }, richtung: "x", laenge_grid: 8 });
const elS = (id, name) => ({ id, name, wandelement: buildWall(name, 1000, 2600, []) });

// Seit dem Entscheid vom 03.11.2026 ist der Mappenname IMMER `Wand_<Kuerzel>-<Nr>` mit
// der FESTEN Wandnummer je Gebaeude. Damit Mappenfolge und Namensfolge auseinander-
// fallen (sonst waere die Sortierung nicht nachweisbar), werden die Nummern hier
// ausdruecklich gesetzt (`setzeWand(…, {nr})`) — so, wie sie nach Loeschen und
// Verschieben im Bestand auch entstehen. Die mitgegebenen Namen ueberschreibt die Mappe.
let s = MAPPE.leereMappe("Sortierprojekt", { gebaeude: "Haus S", geschoss: "EG", hoehe_mm: 2600 });
const gsS_EG = s.gebaeude[0].geschosse[0].id;
// Mappenreihenfolge C (Wand_EG-6), A (Wand_EG-3), B (Wand_EG-4) — plus ein verwaister
// Eintrag ([L-4]), der auch unter der Sortierung genau seine Meldung bekommt und kein Blatt.
s = MAPPE.setzeWand(s, gsS_EG, { id: "s-c", name: "Wand C", nr: 6, lage: lageS(62.5) });
s = MAPPE.setzeWand(s, gsS_EG, { id: "s-a", name: "Wand A", nr: 3, lage: lageS(1062.5) });
s = MAPPE.setzeWand(s, gsS_EG, { id: "s-b", name: "Wand B", nr: 4, lage: lageS(2062.5) });
s = MAPPE.setzeWand(s, gsS_EG, { id: "s-weg", name: "Wand ohne Element", nr: 7, lage: null });

// Zweites Geschoss: zwei Waende mit IDENTISCHEM mitgegebenem Namen. Gleiche Mappennamen
// gibt es seit dem Entscheid nicht mehr (die Nummer ist je Gebaeude eindeutig) — die
// Mappe vergibt Wand_OG-8 und Wand_OG-9. Sichtbar wird die Folge am Blatt-Titel, der
// aus dem Wandelement kommt; deshalb tragen die beiden dort unterscheidbare Namen.
const zweitS = MAPPE.fuegeGeschossHinzu(s, s.gebaeude[0].id, "OG", 2600);
s = zweitS.mappe;
const gsS_OG = zweitS.id;
s = MAPPE.setzeWand(s, gsS_OG, { id: "s-d1", name: "Wand D", lage: lageS(62.5) });
s = MAPPE.setzeWand(s, gsS_OG, { id: "s-d2", name: "Wand D", lage: lageS(1062.5) });

// Drittes Geschoss: ein Eintrag OHNE mitgegebenen Namen und die Gegenprobe zur
// natuerlichen Sortierung („Wand_UG-10" vor „Wand_UG-2" — genau der Entscheid zu #107).
const drittS = MAPPE.fuegeGeschossHinzu(s, s.gebaeude[0].id, "UG", 2600);
s = drittS.mappe;
const gsS_UG = drittS.id;
s = MAPPE.setzeWand(s, gsS_UG, { id: "s-2", name: "Wand 2", nr: 2, lage: lageS(62.5) });
s = MAPPE.setzeWand(s, gsS_UG, { id: "s-leer", name: "", nr: 1, lage: lageS(1062.5) });
s = MAPPE.setzeWand(s, gsS_UG, { id: "s-10", name: "Wand 10", nr: 10, lage: lageS(2062.5) });
/** Der Mappenname einer Wand des Sortierprojekts. */
const nameS = (id) => MAPPE.findeWand(s, id).wand.name;
ok("#107 Pruefaufbau: die Mappennamen sind die festen Wandnamen — Mappenfolge ≠ Namensfolge",
  MAPPE.findeGeschoss(s, gsS_EG).geschoss.waende.map((w) => w.name).join(",")
    === "Wand_EG-6,Wand_EG-3,Wand_EG-4,Wand_EG-7"
  && ["s-d1", "s-d2"].map(nameS).join(",") === "Wand_OG-8,Wand_OG-9"
  && ["s-2", "s-leer", "s-10"].map(nameS).join(",") === "Wand_UG-2,Wand_UG-1,Wand_UG-10");

const ELEMENTE_S = [
  elS("s-c", "Wand C"), elS("s-a", "Wand A"), elS("s-b", "Wand B"),
  elS("s-d1", "Wand D zuerst"), elS("s-d2", "Wand D danach"),
  elS("s-2", "Wand 2"), elS("s-leer", "Ohne Namen"), elS("s-10", "Wand 10"),
  // „s-weg" fehlt ABSICHTLICH: verwaister Eintrag ([L-4]).
];
/** Die Wandblatt-Titel eines Geschosses in Seitenreihenfolge. */
const wandTitel = (erg) => erg.seiten.filter((x) => x.art === "wand").map((x) => x.titel);

const sortEG = PDF.blaetterFuerGeschoss({ mappe: s, geschossId: gsS_EG,
  elemente: ELEMENTE_S, leseEingaben });
ok("#107 Mappenfolge C, A, B liefert Lageplan, dann Wand A, Wand B, Wand C",
  sortEG.seiten.length === 4 && sortEG.seiten[0].art === "lageplan"
  && wandTitel(sortEG).length === 3
  && /Wand A/.test(wandTitel(sortEG)[0]) && /Wand B/.test(wandTitel(sortEG)[1])
  && /Wand C/.test(wandTitel(sortEG)[2]));
ok("[L-4] der verwaiste Eintrag behaelt unter der Sortierung genau seine Meldung",
  sortEG.luecken.length === 1 && sortEG.luecken[0].includes(`„${nameS("s-weg")}“`)
  && /verwaister Eintrag/.test(sortEG.luecken[0]) && /L-4/.test(sortEG.luecken[0])
  && !wandTitel(sortEG).some((t) => /ohne Element/.test(t)));

const sortOG = PDF.blaetterFuerGeschoss({ mappe: s, geschossId: gsS_OG,
  elemente: ELEMENTE_S, leseEingaben });
// Gleichnamig koennen zwei eingetragene Waende seit dem 03.11.2026 nicht mehr sein —
// der identisch mitgegebene Name wird zu zwei verschiedenen festen Wandnamen; die
// Folge ist deren Namensfolge (hier zugleich die Mappenfolge).
ok("#107 zwei gleich mitgegebene Namen werden eindeutig — die Folge bleibt die Namensfolge",
  nameS("s-d1") !== nameS("s-d2")
  && wandTitel(sortOG).length === 2 && /Wand D zuerst/.test(wandTitel(sortOG)[0])
  && /Wand D danach/.test(wandTitel(sortOG)[1]));

const sortUG = PDF.blaetterFuerGeschoss({ mappe: s, geschossId: gsS_UG,
  elemente: ELEMENTE_S, leseEingaben });
ok("#107 ein ohne Namen angelegter Eintrag bekommt seinen Wandnamen und faellt nicht heraus",
  nameS("s-leer") === "Wand_UG-1"
  && wandTitel(sortUG).length === 3 && /Ohne Namen/.test(wandTitel(sortUG)[0])
  && !sortUG.luecken.length);
ok("#107 Gegenprobe: als Zeichenkette sortiert steht „Wand_UG-10\" VOR „Wand_UG-2\"",
  /Wand 10/.test(wandTitel(sortUG)[1]) && /Wand 2/.test(wandTitel(sortUG)[2]));

// Die Sortierung ist AUSSCHLIESSLICH die Ausgabefolge: der Lageplan bekommt die
// unsortierte Mappe, seine Nummernblasen tragen die FESTE Wandnummer (Entscheid
// 03.11.2026, die Wandtabelle ist entfallen) — und `gs.waende` selbst wird nicht
// umgestellt. Weder Mappen- noch Sortierfolge aendern eine Nummer.
const lpS = LP.lageplanDaten({ mappe: s, geschossId: gsS_EG, elemente: ELEMENTE_S });
ok("#107 der Lageplan zeigt in Mappenfolge die festen Wandnummern — nichts wird umnummeriert",
  lpS.waende.map((w) => `${w.nr}:${w.name}`).join("|")
  === "6:Wand_EG-6|3:Wand_EG-3|4:Wand_EG-4|7:Wand_EG-7"
  && sortEG.seiten[0].inhalt.includes(LP.lageplanSvg(lpS, LP.normOptionen({ format: "a3", autoMasse: true })).inner));
ok("#107 die gespeicherte Reihenfolge der Projektmappe bleibt unberuehrt",
  MAPPE.findeGeschoss(s, gsS_EG).geschoss.waende.map((w) => w.id).join(",")
  === "s-c,s-a,s-b,s-weg");
const lpM = LP.lageplanDaten({ mappe: m, geschossId: gsA_EG, elemente: ELEMENTE,
  hintergrund: HINTERGRUND });
ok("#107 auch im Pruefgeschoss traegt der Lageplan die festen Wandnummern der Mappe",
  lpM.waende.map((w) => `${w.nr}:${w.name}`).join("|")
  === "1:Wand_EG-1|2:Wand_EG-2|3:Wand_EG-3"
  && lpM.waende.every((w) => w.nr === MAPPE.findeWand(m, w.id).wand.nr));

// --- 2) Es ist die KANONISCHE Zeichnung, nicht eine zweite ----------------
// Der Vergleich ist byteweise: waere hier eine eigene Zeichenlogik entstanden, wichen
// die Zeichenketten ab. Genau das schliesst [D-6]/[N-1] aus. Gesetzt werden hier nur die
// Blattbeigaben (Tabellen, Legende, Schriftfeld) — der Zeichnungsinhalt selbst nie.

const lpDaten = LP.lageplanDaten({ mappe: m, geschossId: gsA_EG, elemente: ELEMENTE,
  hintergrund: HINTERGRUND });
// Der Sammelexport schaltet die automatischen Masse ein (Felix Bauroth 02.12.2026).
const lpErwartet = LP.lageplanSvg(lpDaten, LP.normOptionen({ format: "a3", autoMasse: true }));
const lpSvg = PDF.blattSvg(egA.seiten[0]);
ok("die Lageplanzeichnung steht byteweise im Blatt ([N-1])",
  egA.seiten[0].inhalt.includes(lpErwartet.inner) && lpErwartet.inner.length > 500);
ok("der Blatt-Titel ist der der Ausgabemodule",
  egA.seiten[0].titel === LP.lageplanTitel(lpDaten, lpErwartet.masstab));

const zOpt = Z.normOptionen(Z.optionenAusEingaben(EINGABEN));
const wErwartet = Z.zeichnungSvg(ELEMENTE[0].wandelement, zOpt);
const wSvg = PDF.blattSvg(egA.seiten[1]);
ok("die Wandzeichnung steht byteweise im Blatt ([D-6])",
  egA.seiten[1].inhalt.includes(wErwartet.inner) && wErwartet.inner.length > 500);
ok("[D-7] das Wandblatt folgt der gespeicherten Formatwahl, nicht einer Vorgabe von aussen",
  egA.seiten[1].format === zOpt.format);
ok("das vollstaendige Blatt reist mit — Zeichnung, Stueckliste, Vorspannung, Legende, Schriftfeld",
  /Baustellenst\u00fcckliste \(Mengen\)/.test(wSvg) && /Vorspannung/.test(wSvg)
  && /Darstellung/.test(wSvg) && /Ma\u00dfstab/.test(wSvg) && /Einheit/.test(wSvg)
  && /Spannachsen/.test(wSvg) && /<svg /.test(wSvg));
// Die Wandtabelle „Wände im Geschoss" ist mit dem Entscheid vom 03.11.2026 ersatzlos
// entfallen — die Blase traegt die feste Wandnummer, die Legende erklaert sie mit
// DEMSELBEN Wortlaut wie Modul 9 (`NUMMERNBLASE_TEXT`).
ok("der Lageplan traegt Legende, Planhintergrundangabe und Schriftfeld — keine Wandtabelle",
  !/W\u00e4nde im Geschoss/.test(lpSvg) && /Darstellung/.test(lpSvg)
  && /Planhintergrund/.test(lpSvg) && /Plan Nr\./.test(lpSvg) && /Geschoss/.test(lpSvg));
ok("die Legende des Lageplan-PDF erklaert die Nummernblase mit dem Wortlaut von Modul 9",
  PDF.legendeLageplan().some((e) => e.form === "kuerzel" && e.text === LP.NUMMERNBLASE_TEXT)
  && /feste Wandnummer/.test(lpSvg)
  && !PDF.legendeLageplan().some((e) => /W\u00e4nde im Geschoss/.test(e.text)));

// --- 2b) Selbstgenuegsam: das ist der Kern von #98/#107 -------------------
// Gepruefte Invariante an der Zeichenkette, die TATSAECHLICH gerastert wird — nicht am
// Blatt-HTML der Ausgabemodule. Ein `foreignObject` verunreinigt in Blink jede Leinwand,
// ein externer Verweis ebenso; beides darf hier nicht entstehen.

/** Jeder Verweis, der NICHT auf eine Data-URL oder ein Dokumentfragment zeigt. */
const fremdVerweise = (svg) => [...svg.matchAll(/(?:href|xlink:href|src)\s*=\s*"([^"]*)"/g)]
  .map((x) => x[1]).filter((u) => !/^(data:|#)/.test(u));
const alleBlaetter = PDF.blaetterProjekt({ mappe: m, elemente: ELEMENTE, leseEingaben,
  hintergruende: HINTERGRUENDE }).geschosse.flatMap((g) => g.seiten);
const alleSvg = alleBlaetter.map((s2) => PDF.blattSvg(s2));

ok("kein einziges Blatt enthaelt ein foreignObject (#98/#107)",
  alleSvg.length === 7 && alleSvg.every((svg) => !/foreignObject/i.test(svg)));
ok("kein Blatt enthaelt einen externen Verweis — nur Data-URLs und Fragmente",
  alleSvg.every((svg) => fremdVerweise(svg).length === 0));
ok("kein Blatt bringt ein Stylesheet oder eine Fremd-Einbettung mit",
  alleSvg.every((svg) => !/<style|@import|<link|<script|<iframe|<img/i.test(svg)));
ok("jedes Blatt ist ein SVG-Wurzelelement in Papier-mm mit eigener viewBox",
  alleSvg.every((svg) => /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="\d/.test(svg)
    && /viewBox="0 0 [\d.]+ [\d.]+"/.test(svg) && svg.trimEnd().endsWith("</svg>")));
ok("mit Pixelmassen traegt dasselbe Blatt die Zieldichte statt der mm-Angabe",
  /width="4961" height="3508"/.test(PDF.blattSvg(egA.seiten[0], { breite_px: 4961, hoehe_px: 3508 }))
  && PDF.blattSvg(egA.seiten[0], { breite_px: 4961, hoehe_px: 3508 })
    .includes(egA.seiten[0].inhalt));
ok("[N-9] der Planhintergrund reist als Data-URL im Blatt mit und wird nicht weggelassen",
  lpSvg.includes(HG_URL) && /<image /.test(lpSvg)
  && fremdVerweise(lpSvg).length === 0);

// --- 2c) Wortlaut und Kennfarben sind die der HTML-Bausteine ---------------
// Die Blattbeigaben sind hier SVG-nativ nachgebildet und stehen deshalb LOKAL. Gleichheit
// wird geprueft, nicht verdrahtet (dasselbe Muster wie der Brandschutzschluessel, #79).

/** HTML auf seinen reinen Text zurueckfuehren. */
const nurText = (html) => String(html).replace(/<[^>]*>/g, " ")
  .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
  .replace(/\s+/g, " ").trim();
/**
 * Verglichen wird OHNE Leerraum: `<b>nicht ausgeführt</b>:` hinterlaesst beim
 * Tag-Entfernen ein Leerzeichen vor dem Doppelpunkt, und das SVG bricht seine Zeilen
 * selbst um. Der WORTLAUT ist der Pruefgegenstand, nicht der Satzspiegel.
 */
const kompakt = (t) => String(t).replace(/\s+/g, "");
/**
 * Der reine Text eines Blatt-SVG. Das SVG bricht seine Zeilen selbst um (SVG kennt
 * keinen Umbruch), ein Satz steht dort also ueber mehrere `<text>` verteilt.
 */
const svgText = (svg) => [...String(svg).matchAll(/<text[^>]*>([^<]*)<\/text>/g)]
  .map((x) => x[1]).join(" ")
  .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"');
/** Zahl der Legendeneintraege eines HTML-Bausteins (ein `<span>` je Eintrag). */
const spanZahl = (html) => (String(html).match(/<span>/g) || []).length;
const eintragText = (e) => (e.kuerzel ? e.kuerzel + " " : "") + e.text;

const lpLegHtml = nurText(LP.legendeHtml());
const lpLeg = PDF.legendeLageplan();
ok("die Lageplan-Legende hat dieselben Eintraege in derselben Reihenfolge",
  lpLeg.length === spanZahl(LP.legendeHtml()) && lpLeg.length === 9
  && kompakt(lpLegHtml).includes(lpLeg.map(eintragText).map(kompakt).join("")));
ok("die Lageplan-Legende benutzt die kanonischen Kennfarben",
  lpLeg.filter((e) => e.form !== "kuerzel")
    .every((e) => LP.legendeHtml().includes(e.marke_farbe))
  && lpLeg.some((e) => e.marke_farbe === LP.BRANDKLASSE.F30.farbe));

const wLegHtml = nurText(Z.legendeHtml(ELEMENTE[1].wandelement));
const wLeg = PDF.legendeWand(ELEMENTE[1].wandelement);
// Gezaehlt wird gegen den HTML-Baustein, NICHT gegen eine im Test festgeschriebene Zahl:
// eine feste Zahl muesste bei jedem neuen Schluesseleintrag mitgedreht werden und sagt
// ueber die Gleichheit der beiden Legenden nichts aus (#110).
ok("die Wandblatt-Legende hat dieselben Eintraege in derselben Reihenfolge",
  wLeg.length === spanZahl(Z.legendeHtml(ELEMENTE[1].wandelement)) && wLeg.length > 6
  && kompakt(wLegHtml).includes(wLeg.map(eintragText).map(kompakt).join("")));
ok("die Wandblatt-Legende benutzt die kanonischen Kennfarben",
  wLeg.every((e) => Z.legendeHtml(ELEMENTE[1].wandelement).includes(e.marke_farbe)));
ok("die bedingten Legendeneintraege haengen an denselben Abfragen ([D-4])",
  PDF.legendeWand({}).length === spanZahl(Z.legendeHtml({}))
  && !PDF.legendeWand({}).some((e) => /Blechsto\u00df/.test(e.text))
  && PDF.legendeWand(ELEMENTE[1].wandelement).some((e) => /Blechsto\u00df/.test(e.text)));
// [D-4] seit 2026-10-07: die Stangeneintraege (je Standardlaenge eine Farbe) kommen in
// beiden Legenden aus `stangenLegendeZ` — mit derselben Katalogliste dieselben Eintraege.
{
  const PSV = { rod_lengths_mm: [1050, 820], rod_rest_mm: 100, rod_overhang_mm: 10 };
  const WH = buildWall("IW-H", 3000, 2200, [], null, PSV);
  const o = { stangen_laengen_mm: [1050, 820] };
  const leg = PDF.legendeWand(WH, o).filter((e) => /Gewindestange|Sonderzuschnitt|Reststück/.test(e.text));
  ok("[D-4] PDF-Legende: je Standardlaenge ein Eintrag mit Laenge, gleiche Farben wie im HTML",
    leg.map((e) => e.text).join("|") === "Gewindestange 1050 mm|Gewindestange 820 mm|"
      + "Sonderzuschnitt / abgelängt|Reststück oben (100 mm)"
    && leg[0].marke_farbe === MONT.STANGEN_PALETTE[0] && leg[1].marke_farbe === MONT.STANGEN_PALETTE[1]
    && leg.every((e) => Z.legendeHtml(WH, o).includes(`background:${e.marke_farbe}"></i>${e.text}`)));
  const mit = PDF.blaetterFuerGeschoss({ mappe: m, geschossId: gsA_EG, elemente: ELEMENTE,
    leseEingaben, stangen_laengen_mm: [1200, 1100] });
  const ohne = PDF.blaetterFuerGeschoss({ mappe: m, geschossId: gsA_EG, elemente: ELEMENTE, leseEingaben });
  ok("[D-4] Zeichnungs-PDF: die Katalogliste bestimmt die Stangenfarbe des Wandblatts",
    mit.seiten[1].inhalt.includes(`stroke="${MONT.STANGEN_PALETTE[1]}"`)
    && !ohne.seiten[1].inhalt.includes(`stroke="${MONT.STANGEN_PALETTE[1]}"`)
    && ohne.seiten[1].inhalt.includes(`stroke="${MONT.STANGEN_PALETTE[0]}"`));
  const prj = PDF.blaetterProjekt({ mappe: m, elemente: ELEMENTE, leseEingaben, stangen_laengen_mm: [1200, 1100] });
  ok("[D-4] blaetterProjekt reicht die Katalogliste an jedes Geschoss durch",
    prj.geschosse.flatMap((g) => g.seiten).filter((x) => x.art === "wand")
      .every((x) => x.inhalt.includes(`stroke="${MONT.STANGEN_PALETTE[1]}"`)));
}
// #110: derselbe Nachweis fuer das Einlegeblech — der Eintrag haengt an den WIRKSAMEN
// Zwischenspannpunkten des Rechenkerns, in beiden Legenden an derselben Abfrage. Eine Wand
// ohne wirksamen Punkt bekommt ihn in KEINER der beiden.
{
  const w1 = ELEMENTE[1].wandelement;
  const hatPdf = (el) => PDF.legendeWand(el).some((e) => e.text === MONT.ZWISCHENPUNKT.label);
  const hatHtml = (el) => Z.legendeHtml(el).includes(MONT.ZWISCHENPUNKT.label);
  ok("[#110] der Einlegeblech-Eintrag haengt an derselben Abfrage wie im HTML",
    wirksameZwischenpunkte(w1).length > 0 && hatPdf(w1) && hatHtml(w1)
    && wirksameZwischenpunkte({}).length === 0 && !hatPdf({}) && !hatHtml({}));
  ok("[#110] er ist wortgleich, farbgleich und steht an derselben Stelle der Reihe",
    (() => {
      // EINE Liste auswerten: jeder Aufruf liefert frische Objekte, `indexOf` ueber zwei
      // Aufrufe waere immer -1.
      const liste = PDF.legendeWand(w1);
      const i = liste.findIndex((x) => x.text === MONT.ZWISCHENPUNKT.label);
      const e = liste[i];
      const texte = nurText(Z.legendeHtml(w1));
      // Position im HTML: unmittelbar vor dem Deckenanschluss ([P-24]/#95), genau wie in der
      // Datenliste — bis dahin stand dort der i3-Eintrag.
      return !!e && e.marke_farbe === MONT.ZWISCHENPUNKT.farbe
        && Z.legendeHtml(w1).includes(MONT.ZWISCHENPUNKT.farbe)
        && liste[i + 1]?.text === MONT.DECKENANSCHLUSS.label
        && kompakt(texte).includes(
          kompakt(MONT.ZWISCHENPUNKT.label + MONT.DECKENANSCHLUSS.label)); })());
}
// [A-20]…[A-24]/#97: der Wortlaut des Ausgleichspunkt-Eintrags — er steht in BEIDEN Legenden
// unmittelbar NACH dem Deckenanschluss und vor „i3".
const AG_TEXT = `${MONT.AUSGLEICHSPUNKT.label} — unter dem Bodenblech`;

// [P-24]/[D-10]/#95: derselbe Nachweis fuer den Deckenanschluss — der Eintrag haengt an der vom
// Rechenkern gerechneten Punktliste, in beiden Legenden an derselben Abfrage. Eine Wand ohne
// Anschlusspunkt bekommt ihn in KEINER der beiden.
{
  const w1 = ELEMENTE[1].wandelement;
  const hatPdf = (el) => PDF.legendeWand(el).some((e) => e.text === MONT.DECKENANSCHLUSS.label);
  const hatHtml = (el) => Z.legendeHtml(el).includes(MONT.DECKENANSCHLUSS.label);
  ok("[#95] der Deckenanschluss-Eintrag haengt an derselben Abfrage wie im HTML",
    (w1.deckenanschlusspunkte || []).length > 0 && hatPdf(w1) && hatHtml(w1)
    && !hatPdf({}) && !hatHtml({}));
  ok("[#95] er ist wortgleich, farbgleich und steht an derselben Stelle der Reihe",
    (() => {
      const liste = PDF.legendeWand(w1);
      const i = liste.findIndex((x) => x.text === MONT.DECKENANSCHLUSS.label);
      const e = liste[i];
      const texte = nurText(Z.legendeHtml(w1));
      return !!e && e.form === "zform" && e.marke_farbe === MONT.DECKENANSCHLUSS.farbe
        && Z.legendeHtml(w1).includes(MONT.DECKENANSCHLUSS.farbe)
        && liste[i + 1]?.text === AG_TEXT
        && kompakt(texte).includes(
          kompakt(MONT.DECKENANSCHLUSS.label + AG_TEXT)); })());
  // Die Mutter ist kein Punkt mehr: der Spiegel fuehrt dieselbe Markenform wie das HTML.
  ok("[#110] die Kopplungs-/Verankerungsmarke ist der stehende Zylinder, kein Kreis",
    PDF.legendeWand(w1).find((e) => /Kopplung/.test(e.text))?.form === "zyl"
    && Z.legendeHtml(w1).includes('class="zyl"')
    && !PDF.legendeWand(w1).some((e) => e.form === "dot" && /Kopplung/.test(e.text)));
  // Beide neuen Markenformen werden im Blatt wirklich gezeichnet (Profil ungefuellt).
  ok("[#110] beide Markenformen erscheinen im gesetzten Blatt", (() => {
    const svg = PDF.wandBlattInhalt(w1, EINGABEN, {}).inhalt;
    return svg.includes(MONT.ZWISCHENPUNKT.farbe)
      && /<polyline points="[^"]+" fill="none" stroke="/.test(svg); })());
}
// Bodenblech-Masskette (Entscheid 2026-10-07): das PDF bettet das Blatt-SVG ein und traegt
// damit DIESELBE Kette — gleiche Zeichenkette, gleicher (unverkleinerter) Massstab.
{
  const wk = buildWall("PDF-Blechkette", 2000, 2600, [], null, { blech_lengths_mm: [1250] });
  for (const format of ["a3", "a4"]) {
    const z = Z.zeichnungSvg(wk, { format });
    const g = /<g class="bbkette">.*?<\/g>/.exec(z.svg);
    const inhalt = PDF.wandBlattInhalt(wk, EINGABEN, { format }).inhalt;
    ok(`[Masskette] Zeichnungs-PDF (${format}) traegt dieselbe Bodenblech-Masskette wie die Zeichnung`,
      !!g && g[0].includes("◆ 748") && g[0].includes(">1250<") && inhalt.includes(g[0])
      && (() => { const m = /<svg x="[-\d.]+" y="[-\d.]+" width="([-\d.]+)" height="([-\d.]+)" viewBox="0 0 ([-\d.]+) ([-\d.]+)"/.exec(inhalt);
        // unverkleinert eingebettet: Feldgroesse == viewBox == Papier-mm des Blatt-SVG ([D-2])
        return !!m && Math.abs(+m[1] - z.breite_mm) < 1e-3 && Math.abs(+m[2] - z.hoehe_mm) < 1e-3
          && +m[1] === +m[3] && +m[2] === +m[4]; })());
  }
}
ok("der Kennzeichnungsschluessel der Einbauteile ist derselbe ([P-19])",
  kompakt(wLegHtml).includes(kompakt(PDF.EINBAUTEIL_FUSS)));

// Ein Wandelement mit Zuschnittkonflikt: der Mangelblock steht wortgleich im Blatt.
const mangelWand = ELEMENTE[0].wandelement;
ok("Zuschnittkonflikte sind der Pruefstein des Mangelblocks",
  Z.konfliktZeilen(mangelWand).length > 0);
ok("der Mangelfusstext ist der der Wandzeichnung ([Z-5]/[Z-6])",
  kompakt(nurText(Z.maengelHtml(mangelWand))).includes(kompakt(PDF.MANGEL_FUSS)));
ok("der Mangelblock steht mit seinem Grund im gerasterten Blatt",
  Z.konfliktZeilen(mangelWand).every((e) => kompakt(svgText(wSvg)).includes(kompakt(e.text)))
  && wSvg.includes(Z.MANGEL_TITEL));
ok("der Verzahnungsfusstext ist der der Wandzeichnung ([G-12])",
  (() => {
    const el = buildWall("V", 3000, 2600, [], null, null, [],
      [{ g0: 0, g1: 2, start_parity: 9 }]);
    const html = nurText(Z.verzahnungMaengelHtml(el));
    return Z.verzahnungZeilen(el).length > 0
      && kompakt(html).includes(kompakt(PDF.VERZAHNUNG_FUSS));
  })());
ok("die Verzahnungserklaerung des Lageplans ist die des Ausgabemoduls (#83)",
  PDF.VERZAHNUNG_INFO.includes(LP.VERZAHNUNG.merkmal));

// Schriftfeld: dieselben Feldnamen und Werte wie in den Blattbausteinen.
const sfLp = nurText(LP.schriftfeldHtml({ ...lpDaten, _passt: lpErwartet.passt }, lpErwartet.masstab,
  LP.normOptionen({ format: "a3" })));
ok("das Lageplan-Schriftfeld traegt genau die kanonischen Kopffelder ([N-6]/[L-11])",
  LP.kopfFelder({ ...lpDaten, _passt: lpErwartet.passt }, lpErwartet.masstab)
    .every((f) => sfLp.includes(f.k) && lpSvg.includes(f.k)
      && (f.v === "" || lpSvg.includes(f.v))));
const sfZ = nurText(Z.schriftfeldHtml(ELEMENTE[0].wandelement, EINGABEN, wErwartet.masstab, zOpt));
ok("das Wandblatt-Schriftfeld traegt dieselben Felder und Werte ([D-8])",
  ["Projekt", "Wand", "Planinhalt", "Plan Nr.", "Ma\u00dfstab", "Einheit"]
    .every((k) => sfZ.includes(k) && wSvg.includes(k))
  && wSvg.includes("A-101") && sfZ.includes("A-101"));
ok("ein leeres optionales Feld erzeugt im Wandblatt keine Zeile (kein \u201e\u2013\u201c)",
  !/>\s*Gez\.\s*</.test(wSvg) && !sfZ.includes("Gez."));

// --- 3) Blattgeometrie: kanonisches Papiermass, keine eigene Rechnung -----

ok("Papiermass, Rand und Blattmass kommen aus BLATT/blattInnen (A3)",
  egA.seiten.every((s) => s.papier_mm.w === Z.BLATT[s.format].papier_mm.w
    && s.papier_mm.h === Z.BLATT[s.format].papier_mm.h
    && s.rand_mm === Z.BLATT[s.format].rand_mm
    && s.blatt_mm.w === Z.blattInnen(s.format).w && s.blatt_mm.h === Z.blattInnen(s.format).h));
ok("A3 ist 420 × 297 mm Papier mit 400 × 277 mm Blatt",
  egA.seiten[0].papier_mm.w === 420 && egA.seiten[0].papier_mm.h === 297
  && egA.seiten[0].blatt_mm.w === 400 && egA.seiten[0].blatt_mm.h === 277);

// [D-2] (Felix Bauroth 07.12.2026): Wandblaetter stehen IMMER in 1:20 — das Blatt waechst mit
// der Wand. Das PDF uebernimmt Papiermass, Rand und Tabellenspalten aus derselben Ableitung
// wie das HTML-Blatt (`blattFuer()`), nichts wird verkleinert oder abgeschnitten.
{
  let gleichesBlatt = true, unverkleinert = true, nichtsAbgeschnitten = true, benannt = true;
  for (const [L, H] of [[1000, 1000], [3000, 2600], [7000, 2600], [15750, 2600], [3000, 4200]]) {
    const we = buildWall("PDF-1zu20", L, H, []);
    const b = PDF.wandBlattInhalt(we, EINGABEN, { format: "a4" });       // altes Format: toleriert
    const h = Z.blattHtml(we, EINGABEN, {}), z = Z.zeichnungSvg(we, {});
    if (b.masstab !== 20 || b.format !== h.blatt.format || b.rand_mm !== h.rand_mm
      || b.papier_mm.w !== h.papier_mm.w || b.papier_mm.h !== h.papier_mm.h
      || b.blatt_mm.w !== h.papier_mm.w - 2 * h.rand_mm || b.blatt_mm.h !== h.papier_mm.h - 2 * h.rand_mm)
      gleichesBlatt = false;
    const m = /<svg x="[-\d.]+" y="[-\d.]+" width="([-\d.]+)" height="([-\d.]+)" viewBox="0 0 ([-\d.]+) ([-\d.]+)"/.exec(b.inhalt);
    if (!m || +m[1] !== +m[3] || +m[2] !== +m[4] || Math.abs(+m[1] - z.breite_mm) > 1e-3) unverkleinert = false;
    // Tabellenkaesten (Breite einer Spalte = 300 px) liegen vollstaendig im Spaltenfeld (Clip).
    const clip = /<clipPath id="zpdf-spalte"><rect x="([-\d.]+)" y="([-\d.]+)" width="([-\d.]+)" height="([-\d.]+)"/.exec(b.inhalt);
    const kaesten = [...b.inhalt.slice(b.inhalt.indexOf('clip-path="url(#zpdf-spalte)"'))
      .matchAll(/<rect x="([-\d.]+)" y="([-\d.]+)" width="79.375" height="([-\d.]+)"/g)];
    if (!clip || kaesten.length < 3 || kaesten.some((k) => +k[1] + 79.375 > +clip[1] + +clip[3] + 1e-3
      || +k[2] + +k[3] > +clip[2] + +clip[4] + 1e-3)) nichtsAbgeschnitten = false;
    if (!b.inhalt.includes(">" + h.blatt.label + "<") || !b.inhalt.includes(">1 : 20<")) benannt = false;
  }
  ok("[D-2] Wand-PDF: 1:20 und dasselbe Blatt (Papier, Rand, Format) wie das HTML-Blatt von Modul 7", gleichesBlatt);
  ok("[D-2] Wand-PDF: die Zeichnung ist auf jedem Blatt unverkleinert eingebettet", unverkleinert);
  ok("[D-2] Wand-PDF: alle Tabellenkaesten liegen im Blatt (bei Bedarf in mehreren Spalten)", nichtsAbgeschnitten);
  ok("[D-2] Wand-PDF: Schriftfeld nennt Massstab 1 : 20 und das Blattformat", benannt);
  const lang = PDF.wandBlattInhalt(buildWall("PDF-lang", 9000, 2600, []), EINGABEN, {});
  ok("[D-2] Wand-PDF: lange Wand bekommt ein verlaengertes A3-Blatt (297 hoch, Breite n × 210)",
    lang.papier_mm.h === 297 && lang.papier_mm.w > 420 && lang.papier_mm.w % 210 === 0
    && lang.blatt.verlaengert === true);
}

// --- 4) Dateinamen: verstaendlich und kollisionsfrei ----------------------

const plan = PDF.blaetterProjekt({ mappe: m, elemente: ELEMENTE, leseEingaben,
  hintergruende: HINTERGRUENDE });
ok("je Geschoss genau eine Datei, in der Reihenfolge der Mappe",
  plan.geschosse.length === 4
  && plan.geschosse.map((g) => g.seiten.length).join(",") === "3,1,1,2");
ok("der eindeutige Geschossname bleibt sprechend",
  plan.geschosse[1].datei === "Haus_A_OG.pdf");
ok("zwei gleichnamige Geschosse bekommen BEIDE ihre Kennung angehaengt",
  plan.geschosse[0].datei === `Haus_A_EG__${PDF.sicherStamm(gsA_EG)}.pdf`
  && plan.geschosse[2].datei === `Haus_A_EG__${PDF.sicherStamm(gsA_EG2)}.pdf`
  && plan.geschosse[0].datei !== plan.geschosse[2].datei);
ok("das gleichnamige Geschoss in einem ANDEREN Gebaeude bleibt sprechend",
  plan.geschosse[3].datei === "Haus_B_EG.pdf");
ok("Umlaute werden uebertragen statt getilgt",
  PDF.sicherStamm("Gebäude Süd/Groß") === "Gebaeude_Sued_Gross");
ok("der ZIP-Name nennt das Projekt", plan.zipName === "SEMBLA_Zeichnungen_Pruefprojekt");
ok("die Luecke des verwaisten Eintrags steht im Projektergebnis",
  plan.luecken.length === 1 && plan.luecken[0].includes(`„${NAME_WEG}“`)
  && /Haus A/.test(plan.luecken[0]));

// --- 5) Echte PDF-Struktur (deterministisch, ohne Browser) ---------------
// Statt zu rastern liefert die eingesetzte Rasterhilfe ein festes Miniatur-JPEG. Damit
// entsteht eine ECHTE PDF: Seitenzahl, Seitengroesse, Reihenfolge und Syntax sind der
// Produktcode, nur die Bildpunkte sind Platzhalter.

const MINI_JPEG = new Uint8Array([0xFF, 0xD8, 0xFF, 0xDB, 0x00, 0x01, 0xFF, 0xD9]);
const rendere = async (seite) => ({ daten: MINI_JPEG, typ: "jpeg", breite_px: 40, hoehe_px: 28 });
const dateien = await PDF.pdfDateien(plan, { rendere });
const text = (d) => Buffer.from(d).toString("latin1");

ok("genau eine PDF je Geschoss, keine weitere Datei",
  dateien.length === 4 && dateien.every((f) => /\.pdf$/.test(f.name))
  && dateien.map((f) => f.name).join(",") === plan.geschosse.map((g) => g.datei).join(","));
ok("jede Datei ist eine PDF mit vollstaendigem Rumpf",
  dateien.every((f) => f.data instanceof Uint8Array && text(f.data).startsWith("%PDF-1.")
    && /\nxref\n/.test(text(f.data)) && /\ntrailer\n/.test(text(f.data))
    && text(f.data).trimEnd().endsWith("%%EOF")));

/** Die xref-Tabelle einer PDF gegen die tatsaechlichen Objektpositionen pruefen. */
function xrefStimmt(bytes) {
  const t = text(bytes);
  const start = +(/startxref\s+(\d+)/.exec(t) || [])[1];
  if (!Number.isFinite(start) || t.slice(start, start + 4) !== "xref") return false;
  const kopf = /^xref\n0 (\d+)\n/.exec(t.slice(start));
  if (!kopf) return false;
  const anzahl = +kopf[1];
  const tabelle = t.slice(start + kopf[0].length);
  for (let i = 1; i < anzahl; i++) {
    const zeile = tabelle.slice(i * 20, (i + 1) * 20);   // Eintrag 0 ist der freie Kopf
    if (!/^\d{10} \d{5} n \n$/.test(zeile)) return false;
    const off = +zeile.slice(0, 10);
    if (!t.startsWith(`${i} 0 obj`, off)) return false;    // Offset zeigt auf sein Objekt
  }
  return /\/Size (\d+)/.exec(t)[1] === String(anzahl);
}
ok("die xref-Tabelle zeigt in jeder Datei auf die echten Objektpositionen",
  dateien.every((f) => xrefStimmt(f.data)));

const egPdf = dateien[0].data, ogPdf = dateien[1].data;   // Haus A · EG bzw. Haus A · OG
ok("der Seitenbaum nennt genau die Blattzahl des Geschosses",
  /\/Type \/Pages \/Kids \[[^\]]+\] \/Count 3 /.test(text(egPdf))
  && /\/Type \/Pages \/Kids \[[^\]]+\] \/Count 1 /.test(text(ogPdf)));
ok("jede Seite traegt die A3-MediaBox in Punkten (420 × 297 mm)",
  (text(egPdf).match(/\/MediaBox \[0 0 1190\.551 841\.89\]/g) || []).length === 3);
ok("jede Seite platziert ihr Blattbild am Papierrand in Blattgroesse",
  (text(egPdf).match(/1133\.858 0 0 785\.197 28\.346 28\.346 cm/g) || []).length === 3);
ok("jede Seite hat genau ein Bild, und es ist als JPEG eingebettet",
  (text(egPdf).match(/\/Subtype \/Image/g) || []).length === 3
  && (text(egPdf).match(/\/Filter \/DCTDecode/g) || []).length === 3
  && !/\/Font/.test(text(egPdf)));

/** Die Lesezeichen-Titel in Dokumentreihenfolge (UTF-16BE-Hexstrings). */
const titel = (bytes) => [...text(bytes).matchAll(/\/Title <FEFF([0-9A-F]+)>/g)]
  .map((mm) => mm[1].match(/..../g).map((h) => String.fromCharCode(parseInt(h, 16))).join(""));
const tEG = titel(egPdf);
ok("die Seitenreihenfolge steht als Lesezeichen im Dokument: Lageplan, dann die Waende",
  tEG.length === 3 && /Lageplan/.test(tEG[0]) && /Wand A/.test(tEG[1]) && /Wand B/.test(tEG[2]));
ok("die Lesezeichen tragen die Blatt-Titel der Ausgabemodule",
  tEG[0] === plan.geschosse[0].seiten[0].titel && tEG[1] === plan.geschosse[0].seiten[1].titel);
ok("Umlaute und Anfuehrungszeichen ueberstehen den Titel unbeschadet",
  tEG.every((x) => !/�/.test(x)) && /[„“]|Wand/.test(tEG[1]));
ok("die Lesezeichen sind in Seitenreihenfolge verkettet",
  /\/Outlines/.test(text(egPdf)) && (text(egPdf).match(/\/Next \d+ 0 R/g) || []).length === 2
  && (text(egPdf).match(/\/Prev \d+ 0 R/g) || []).length === 2);

// --- 6) Determinismus ------------------------------------------------------

const nochmal = await PDF.pdfDateien(
  PDF.blaetterProjekt({ mappe: m, elemente: ELEMENTE, leseEingaben,
    hintergruende: HINTERGRUENDE }), { rendere });
ok("dieselben Seiten ergeben byteidentische PDFs (kein Datum, keine /ID, kein Zufall)",
  nochmal.length === dateien.length
  && nochmal.every((f, i) => f.name === dateien[i].name
    && Buffer.compare(Buffer.from(f.data), Buffer.from(dateien[i].data)) === 0));

// --- 7) Fehlerpfade: benennen statt behaupten -----------------------------

ok("ohne Seite gibt es keine PDF, sondern eine Meldung",
  (() => { try { PDF.pdfBytes([]); return false; } catch (e) { return /Seite/.test(String(e.message)); } })());
ok("ein nicht darstellbares Blatt bricht den Lauf mit Blattnamen ab",
  await (async () => {
    try {
      await PDF.pdfDateien(plan, { rendere: async (s) => {
        if (s.art === "wand") throw new Error("Rasterhilfe aus");
        return { daten: MINI_JPEG, typ: "jpeg", breite_px: 40, hoehe_px: 28 };
      } });
      return false;
    } catch (e) {
      return /Wand A/.test(String(e.message)) && /nichts heruntergeladen/.test(String(e.message));
    }
  })());
ok("ein Bild, das kein JPEG ist, wird benannt abgewiesen statt eingebettet",
  (() => {
    try {
      PDF.pdfBytes([{ titel: "X", papier_mm: { w: 420, h: 297 }, rand_mm: 10,
        blatt_mm: { w: 400, h: 277 },
        bild: { daten: new Uint8Array([1, 2, 3]), typ: "jpeg", breite_px: 4, hoehe_px: 4 } }]);
      return false;
    } catch (e) { return /kein JPEG/.test(String(e.message)); }
  })());

// --- 8) PNG wird direkt eingebettet (Predictor 15 = PNG-Zeilenfilter) -----
// Ein 2 × 2 grosses RGB-PNG, von Hand gebaut: die IDAT-Daten wandern unveraendert in
// den Bildstrom. Waere hier entpackt und neu gepackt worden, staende ein anderer
// Bytestrom in der Datei.

function crc32(buf) {
  let c, tab = [];
  for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); tab[n] = c >>> 0; }
  let x = 0xFFFFFFFF;
  for (const b of buf) x = tab[(x ^ b) & 0xFF] ^ (x >>> 8);
  return (x ^ 0xFFFFFFFF) >>> 0;
}
function chunk(typ, daten) {
  const kopf = new Uint8Array(8);
  new DataView(kopf.buffer).setUint32(0, daten.length);
  kopf.set([...typ].map((c) => c.charCodeAt(0)), 4);
  const pruef = new Uint8Array(4);
  const roh = new Uint8Array(4 + daten.length);
  roh.set(kopf.subarray(4, 8)); roh.set(daten, 4);
  new DataView(pruef.buffer).setUint32(0, crc32(roh));
  const out = new Uint8Array(kopf.length + daten.length + 4);
  out.set(kopf); out.set(daten, kopf.length); out.set(pruef, kopf.length + daten.length);
  return out;
}
const { deflateSync } = await import("node:zlib");
const zeilen = new Uint8Array([0, 255, 0, 0, 0, 255, 0, 0, 0, 0, 255, 0, 0, 0, 255]);
const idat = new Uint8Array(deflateSync(Buffer.from(zeilen)));
const ihdr = new Uint8Array(13);
const dvI = new DataView(ihdr.buffer);
dvI.setUint32(0, 2); dvI.setUint32(4, 2); ihdr[8] = 8; ihdr[9] = 2;
const teile = [new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]),
  chunk("IHDR", ihdr), chunk("IDAT", idat), chunk("IEND", new Uint8Array(0))];
const pngBytes = new Uint8Array(teile.reduce((s, t) => s + t.length, 0));
{ let o = 0; for (const t of teile) { pngBytes.set(t, o); o += t.length; } }

const pngPdf = PDF.pdfBytes([{ titel: "PNG-Seite", papier_mm: { w: 297, h: 210 }, rand_mm: 8,
  blatt_mm: { w: 281, h: 194 },
  bild: { daten: pngBytes, typ: "png", breite_px: 2, hoehe_px: 2 } }]);
ok("ein RGB-PNG wird ohne Entpacken als FlateDecode mit PNG-Praediktor eingebettet",
  /\/Filter \/FlateDecode \/DecodeParms << \/Predictor 15 \/Colors 3 \/BitsPerComponent 8 \/Columns 2 >>/
    .test(text(pngPdf))
  && Buffer.from(pngPdf).includes(Buffer.from(idat)));
ok("A4 quer ergibt die A4-MediaBox", /\/MediaBox \[0 0 841\.89 595\.276\]/.test(text(pngPdf)));
ok("ein PNG mit Alphakanal wird benannt abgewiesen statt halb gedeutet",
  (() => {
    const alpha = new Uint8Array(pngBytes);
    // IHDR-Daten beginnen bei Byte 16 (8 Signatur + 4 Laenge + 4 Typ); der Farbtyp
    // steht dort an Position 9, direkt hinter Breite, Hoehe und Farbtiefe.
    alpha[16 + 9] = 6;
    try {
      PDF.pdfBytes([{ titel: "X", papier_mm: { w: 297, h: 210 }, rand_mm: 8, blatt_mm: { w: 281, h: 194 },
        bild: { daten: alpha, typ: "png", breite_px: 2, hoehe_px: 2 } }]);
      return false;
    } catch (e) { return /nicht direkt einbettbar/.test(String(e.message)); }
  })());

// --- [D-11] Wandenden-Kennzeichnung im Wandblatt der gesammelten PDF ------------------
// Zwei stumpf anschliessende Waende (15 mm Abstand); die Nummer der Nachbarwand kommt frisch
// aus dem Geschoss dieses Blattes, eine Wand ohne Angabe bleibt zeichengleich.
{
  let k = MAPPE.leereMappe("Pruefprojekt D11", { gebaeude: "Haus", geschoss: "EG", hoehe_mm: 2600 });
  const gs = k.gebaeude[0].geschosse[0].id;
  k = MAPPE.setzeWand(k, gs, { id: "w-1", name: "x",
    lage: { start_mm: { x: 0, y: 62.5 }, richtung: "x", laenge_grid: 8 } });
  k = MAPPE.setzeWand(k, gs, { id: "w-2", name: "y",
    lage: { start_mm: { x: 1015, y: 62.5 }, richtung: "x", laenge_grid: 8 } });
  const n2 = MAPPE.findeWand(k, "w-2").wand.name;
  const we1 = { ...buildWall("x", 1000, 2600, []), anschlussbauteile: { rechts: "sembla" },
    anschlussfugen: { rechts: "brandschutz" } };
  const we2 = buildWall("y", 1000, 2600, []);
  const el = [{ id: "w-1", name: "x", wandelement: we1 }, { id: "w-2", name: "y", wandelement: we2 }];
  const b = PDF.blaetterFuerGeschoss({ mappe: k, geschossId: gs, elemente: el, leseEingaben });
  const s1 = b.seiten.find((x) => x.art === "wand" && / · x · /.test(x.titel));
  const s2 = b.seiten.find((x) => x.art === "wand" && / · y · /.test(x.titel));
  ok("[D-11] Wandblatt: „BS-Fuge 15 mm F30 · SEMBLA-Wand <Nummer der Nachbarwand>“",
    !!s1 && s1.inhalt.includes(`BS-Fuge 15 mm F30 · SEMBLA-Wand ${n2}`) && n2 === "Wand_EG-2");
  ok("[D-11] Wand ohne Angabe: keine Wandenden-Gruppe im Blatt",
    !!s2 && !/class="wandenden"/.test(s2.inhalt));
  ok("[D-11] gespeichertes Wandelement bleibt unberuehrt", !("anschluss_enden" in we1));
}

// --- Bericht ---------------------------------------------------------------
let fail = 0;
for (const [n, c] of checks) { console.log((c ? "  ok  " : "FAIL  ") + n); if (!c) fail++; }
console.log(`\n${checks.length - fail}/${checks.length} ok`);
process.exit(fail ? 1 : 0);
