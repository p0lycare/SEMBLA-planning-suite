// Logik-Test der gesammelten Zeichnungs-PDFs (docs/shared/sembla-zeichnungspdf.js, #98/#107).
//
// Geprueft wird die DOM-freie Ableitung, aus der der Sammelexport in Modul 0 entsteht:
//
//   * die Blattfolge je Geschoss — Lageplan zuerst, danach je zugeordneter Wand
//     genau ein Wandblatt, die Wandblaetter in alphabetischer NAMENSFOLGE (#107),
//     die Folge der Geschossdateien in der Reihenfolge der Projektmappe;
//   * die SELBSTGENUEGSAMKEIT der Zeichenkette, die TATSAECHLICH ins PDF uebersetzt wird
//     (`blattSvg()`, #98/#107): kein `foreignObject`, kein externer Verweis, kein
//     Stylesheet. Geprueft wird das ausdruecklich AM PLANHINTERGRUND-FALL: das Bild reist
//     als Data-URL mit;
//   * das VEKTOR-PDF (Felix Bauroth 07.12.2026, `sembla-pdfvektor.js`): die Teilmenge des
//     SVG, die der Umsetzer kennt (unbekanntes Element/Attribut = benannter Fehler), Text
//     als echter Text in Helvetica mit AFM-Breiten, Striche mit echter Breite (nie Breite
//     0), der Planhintergrund in Originalaufloesung ohne Neukompression (JPEG/PNG
//     durchgereicht, Alpha/Zeilensprung verlustfrei umkodiert, WebP ueber die
//     Dekodierhilfe) und das Herunterrechnen NUR ueber 600 dpi auf dem Blatt;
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
//     MediaBox, gepackte Seiteninhalte, Schriften, Lesezeichen in Seitenreihenfolge) —
//     deterministisch und ohne Browser.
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
  NAME_WEG === "Wand_EG-03"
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
// Mappenreihenfolge C (Wand_EG-06), A (Wand_EG-03), B (Wand_EG-04) — plus ein verwaister
// Eintrag ([L-4]), der auch unter der Sortierung genau seine Meldung bekommt und kein Blatt.
s = MAPPE.setzeWand(s, gsS_EG, { id: "s-c", name: "Wand C", nr: 6, lage: lageS(62.5) });
s = MAPPE.setzeWand(s, gsS_EG, { id: "s-a", name: "Wand A", nr: 3, lage: lageS(1062.5) });
s = MAPPE.setzeWand(s, gsS_EG, { id: "s-b", name: "Wand B", nr: 4, lage: lageS(2062.5) });
s = MAPPE.setzeWand(s, gsS_EG, { id: "s-weg", name: "Wand ohne Element", nr: 7, lage: null });

// Zweites Geschoss: zwei Waende mit IDENTISCHEM mitgegebenem Namen. Gleiche Mappennamen
// gibt es seit dem Entscheid nicht mehr (die Nummer ist je Gebaeude eindeutig) — die
// Mappe vergibt Wand_OG-08 und Wand_OG-09. Sichtbar wird die Folge am Blatt-Titel, der
// aus dem Wandelement kommt; deshalb tragen die beiden dort unterscheidbare Namen.
const zweitS = MAPPE.fuegeGeschossHinzu(s, s.gebaeude[0].id, "OG", 2600);
s = zweitS.mappe;
const gsS_OG = zweitS.id;
s = MAPPE.setzeWand(s, gsS_OG, { id: "s-d1", name: "Wand D", lage: lageS(62.5) });
s = MAPPE.setzeWand(s, gsS_OG, { id: "s-d2", name: "Wand D", lage: lageS(1062.5) });

// Drittes Geschoss: ein Eintrag OHNE mitgegebenen Namen und die Gegenprobe zur
// natuerlichen Sortierung („Wand_UG-10" vor „Wand_UG-02" — genau der Entscheid zu #107).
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
    === "Wand_EG-06,Wand_EG-03,Wand_EG-04,Wand_EG-07"
  && ["s-d1", "s-d2"].map(nameS).join(",") === "Wand_OG-08,Wand_OG-09"
  && ["s-2", "s-leer", "s-10"].map(nameS).join(",") === "Wand_UG-02,Wand_UG-01,Wand_UG-10");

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
  nameS("s-leer") === "Wand_UG-01"
  && wandTitel(sortUG).length === 3 && /Ohne Namen/.test(wandTitel(sortUG)[0])
  && !sortUG.luecken.length);
// Seit 08.12.2026 (Felix) steht die Wandnummer zweistellig im Namen: die schlichte
// Zeichenkettenfolge ist damit zugleich die natuerliche („Wand_UG-02“ vor „Wand_UG-10“).
ok("#107 zweistellige Nummern: als Zeichenkette sortiert steht „Wand_UG-02\" VOR „Wand_UG-10\"",
  /Wand 2/.test(wandTitel(sortUG)[1]) && /Wand 10/.test(wandTitel(sortUG)[2]));

// Die Sortierung ist AUSSCHLIESSLICH die Ausgabefolge: der Lageplan bekommt die
// unsortierte Mappe, seine Nummernblasen tragen die FESTE Wandnummer (Entscheid
// 03.11.2026, die Wandtabelle ist entfallen) — und `gs.waende` selbst wird nicht
// umgestellt. Weder Mappen- noch Sortierfolge aendern eine Nummer.
const lpS = LP.lageplanDaten({ mappe: s, geschossId: gsS_EG, elemente: ELEMENTE_S });
ok("#107 der Lageplan zeigt in Mappenfolge die festen Wandnummern — nichts wird umnummeriert",
  lpS.waende.map((w) => `${w.nr}:${w.name}`).join("|")
  === "6:Wand_EG-06|3:Wand_EG-03|4:Wand_EG-04|7:Wand_EG-07"
  && sortEG.seiten[0].inhalt.includes(LP.lageplanSvg(lpS, LP.normOptionen({ format: "a3", autoMasse: true })).inner));
ok("#107 die gespeicherte Reihenfolge der Projektmappe bleibt unberuehrt",
  MAPPE.findeGeschoss(s, gsS_EG).geschoss.waende.map((w) => w.id).join(",")
  === "s-c,s-a,s-b,s-weg");
const lpM = LP.lageplanDaten({ mappe: m, geschossId: gsA_EG, elemente: ELEMENTE,
  hintergrund: HINTERGRUND });
ok("#107 auch im Pruefgeschoss traegt der Lageplan die festen Wandnummern der Mappe",
  lpM.waende.map((w) => `${w.nr}:${w.name}`).join("|")
  === "1:Wand_EG-01|2:Wand_EG-02|3:Wand_EG-03"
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
// Gepruefte Invariante an der Zeichenkette, die TATSAECHLICH ins PDF uebersetzt wird — nicht
// am Blatt-HTML der Ausgabemodule. Ein `foreignObject` oder ein externer Verweis darf hier
// nicht entstehen (der Vektor-Umsetzer wiese beides ohnehin benannt ab).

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
  const leg = PDF.legendeWand(WH, o).filter((e) => /Gewindestange|Sonderzuschnitt|Spannstück/.test(e.text));
  // T10: je Eintrag die Typen der Baugruppen (Runde 3: „Unten / Mitte / Oben“); das Reststueck heisst „Spannstück“.
  ok("[D-4] PDF-Legende: je Standardlaenge ein Eintrag mit Laenge, gleiche Farben wie im HTML",
    leg.map((e) => e.text).join("|") === "Gewindestange 1050 mm (Unten)|Gewindestange 820 mm (Mitte)|"
      + "Sonderzuschnitt / abgelängt (Oben)|Spannstück (100 mm)"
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
const AG_TEXT = `${MONT.AUSGLEICHSPUNKT.label} — unter dem Spannblech unten`;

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
    ok(`[Masskette] Zeichnungs-PDF (${format}) traegt dieselbe Masskette Spannblech unten wie die Zeichnung`,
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
ok("der Mangelblock steht mit seinem Grund im Blatt",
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

// --- 5) Vektor-PDF: der Umsetzer SVG → Seiteninhalt (rein, ohne Browser) ---
// Felix Bauroth 07.12.2026 („Unscharfer Lageplan“): das PDF traegt das Blatt als Pfade und
// echten Text statt als ein Rasterbild. Geprueft wird der Seiteninhalt selbst — er ist reines
// ASCII und damit lesbar — und danach die fertige, gepackte PDF.

const V = await import("../../docs/shared/sembla-pdfvektor.js");
const { inflateSync, deflateSync } = await import("node:zlib");
const { readFileSync } = await import("node:fs");
const text = (d) => Buffer.from(d).toString("latin1");
const wirft = (f, muster) => { try { f(); return false; } catch (e) { return muster.test(String(e.message)); } };
const wirftAsync = async (f, muster) => { try { await f(); return false; } catch (e) { return muster.test(String(e.message)); } };
const PLATZ = { x_mm: 0, y_mm: 0, breite_mm: 100, hoehe_mm: 100, papier_hoehe_mm: 100 };
const svgUm = (innen, vb = "0 0 100 100") =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}">${innen}</svg>`;
/** Ein Stueck SVG in einen Seiteninhalt uebersetzen (Blatt 100 × 100 mm, ohne Rand). */
const um = (innen, vb) => V.svgInhalt(svgUm(innen, vb), PLATZ);
/** Zahl der Kurvenoperatoren („c“) in einem Seiteninhalt — nicht zu verwechseln mit „cm“. */
const kurven = (inhalt) => (inhalt.match(/ c(?= |\n)/g) || []).length;
/**
 * Eine Blattableitung (`wandBlattInhalt`/`lageplanBlattInhalt`) als Seite mit Papiermass — das
 * Wandblatt bringt Papier und Rand seit [D-2] selbst mit, der Lageplan nimmt sie aus `BLATT`.
 */
const alsSeite = (b, BL) => ({ ...b, papier_mm: b.papier_mm || { ...BL[b.format].papier_mm },
  rand_mm: b.rand_mm != null ? b.rand_mm : BL[b.format].rand_mm });

// 5a) Die Teilmenge: alles, was die Blaetter erzeugen, wird umgesetzt …
const inhalte = alleBlaetter.map((b) => PDF.blattPdfInhalt(b));
ok("[Vektor] jedes Blatt des Pruefprojekts wird in einen Seiteninhalt uebersetzt",
  inhalte.length === 7 && inhalte.every((v) => v.inhalt.length > 500
    && v.statistik.pfade > 5 && v.statistik.texte > 5 && v.nicht_darstellbar.length === 0));
ok("[Vektor] derselbe Seiteninhalt bei wiederholtem Aufruf (rein, je Blatt einmal gerechnet)",
  PDF.blattPdfInhalt(alleBlaetter[0]) === inhalte[0]
  && V.svgInhalt(PDF.blattSvg(alleBlaetter[1]), { x_mm: 10, y_mm: 10, breite_mm: 400, hoehe_mm: 277,
    papier_hoehe_mm: 297 }).inhalt === inhalte[1].inhalt);
ok("[Vektor] auch Wasserzeichen, A4, Raster, Verzahnung und Oeffnungen werden umgesetzt",
  [alsSeite(PDF.wandBlattInhalt(ELEMENTE[1].wandelement, EINGABEN, { wasserzeichen: true, format: "a4" }), Z.BLATT),
    alsSeite(PDF.wandBlattInhalt(ELEMENTE[1].wandelement, EINGABEN, { bemassung: false }), Z.BLATT),
    alsSeite(PDF.wandBlattInhalt(buildWall("V", 3000, 2600, [new Opening(6, 12, 4, 8, "fenster")], null, null, [],
      [{ g0: 0, g1: 2, start_parity: 9 }]), EINGABEN, {}), Z.BLATT),
    alsSeite(PDF.wandBlattInhalt({ ...buildWall("F", 2000, 2600, []), brandklasse: "F30",
      anschlussbauteile: { links: "massiv", rechts: "sembla" },
      anschlussfugen: { links: "stoss", rechts: "brandschutz" } }, EINGABEN, {}), Z.BLATT),
    alsSeite(PDF.lageplanBlattInhalt(lpDaten, { format: "a4", raster: true, wasserzeichen: true,
      autoMasse: true, transparenz: 30 }), LP.BLATT),
  ].every((s2) => { const v = PDF.blattPdfInhalt(s2); return v.statistik.pfade > 5 && v.statistik.texte > 5; }));

// … und die QUELLEN schreiben kein Element und kein Attribut, das der Umsetzer nicht kennt.
// Statische Gegenprobe ueber die SVG-schreibenden Bausteine: wer dort ein neues Element oder
// Attribut einfuehrt (`<tspan>`, `filter=` …), bekommt hier den Hinweis, den Umsetzer in
// `sembla-pdfvektor.js` zu erweitern — statt dass der Export erst beim Nutzer abbricht.
{
  // HTML der Blattbausteine (Legende, Schriftfeld, Druckseite) — kein SVG, wird nie uebersetzt.
  const HTML_ELEMENTE = new Set(["div", "span", "i", "b", "p", "ul", "ol", "li", "br", "table", "tbody",
    "tr", "td", "th", "aside", "section", "style", "meta", "html", "head", "body", "h1", "h2", "h3", "h4"]);
  // JSDoc-Typen in Codezeilen (`Array<any>`) und der in Kommentaren genannte Altbestand.
  const KEIN_ELEMENT = new Set(["any", "object", "string", "number", "boolean"]);
  const HTML_ATTRIBUTE = new Set(["style", "charset", "encoding", "content", "name"]);
  const kennt = new Set([...V.SVG_ELEMENTE]);
  const attr = new Set([...V.SVG_ATTRIBUTE]);
  const fremdE = new Set(), fremdA = new Set();
  for (const datei of ["sembla-zeichnung.js", "sembla-lageplan.js", "sembla-montage.js", "sembla-zeichnungspdf.js"]) {
    const code = readFileSync(new URL("../../docs/shared/" + datei, import.meta.url), "utf8")
      .split("\n").filter((z) => !/^\s*(\/\/|\*|\/\*)/.test(z)).join("\n");
    for (const m2 of code.matchAll(/<([a-z][a-zA-Z0-9]*)(?=[\s/>])/g)) {
      if (!kennt.has(m2[1]) && !HTML_ELEMENTE.has(m2[1]) && !KEIN_ELEMENT.has(m2[1])) fremdE.add(`${datei}: <${m2[1]}>`);
    }
    for (const m2 of code.matchAll(/\s([a-zA-Z][a-zA-Z:-]*)="/g)) {
      const n = m2[1];
      if (!attr.has(n) && !HTML_ATTRIBUTE.has(n) && !n.startsWith("data-") && !n.startsWith("aria-")) fremdA.add(`${datei}: ${n}`);
    }
  }
  if (fremdE.size || fremdA.size) console.log("   unbekannt fuer den SVG→PDF-Umsetzer:", [...fremdE, ...fremdA].join(", "));
  ok("[Vektor] die SVG-schreibenden Bausteine benutzen nur Elemente, die der Umsetzer kennt", fremdE.size === 0);
  ok("[Vektor] die SVG-schreibenden Bausteine benutzen nur Attribute, die der Umsetzer kennt", fremdA.size === 0);
}

// 5b) Unbekanntes ist ein BENANNTER Fehler — nie stilles Weglassen.
ok("[Vektor] ein unbekanntes Element wird benannt abgewiesen",
  wirft(() => um('<use href="#a"/>'), /Element <use> wird nicht umgesetzt/)
  && wirft(() => um('<foreignObject width="1" height="1"><div/></foreignObject>'), /<foreignObject>/)
  && wirft(() => um('<defs><pattern id="p"/></defs>'), /<pattern>/));
ok("[Vektor] ein unbekanntes Attribut wird benannt abgewiesen",
  wirft(() => um('<rect width="1" height="1" filter="url(#f)"/>'), /Attribut „filter“ an <rect>/)
  && wirft(() => um('<text x="1" y="1" dx="2">a</text>'), /Attribut „dx“ an <text>/));
ok("[Vektor] ein nicht umsetzbarer Wert wird benannt abgewiesen",
  wirft(() => um('<rect width="1" height="1" fill="url(#muster)"/>'), /Farbe „fill=/)
  && wirft(() => um('<rect width="1cm" height="1"/>'), /keine Zahl ohne Einheit/)
  && wirft(() => um('<g transform="perspective(3)"/>'), /transform/)
  && wirft(() => um('<g opacity="0.5"><rect width="1" height="1"/></g>'), /Gruppendeckung/)
  && wirft(() => um('<text x="1" y="1">a<tspan>b</tspan></text>'), /<tspan> in <text>/)
  && wirft(() => um('<g clip-path="url(#nix)"/>'), /Klipppfad gibt es nicht/)
  && wirft(() => um('<path d="M0 0 L1 x"/>'), /Pfad an <path>/));
ok("[Vektor] ein externes Bild wird nicht eingebettet, sondern benannt abgewiesen",
  wirft(() => um('<image href="https://example.org/x.png" width="1" height="1"/>'), /keine Data-URL/));
ok("[Vektor] class, id, data-*, aria-*, role und <title> tragen keine Darstellung und stoeren nicht",
  um('<g class="a" id="b" data-x="1" aria-label="y" role="img"><title>T</title>'
    + '<rect width="1" height="1"/></g>').statistik.pfade === 1);

// 5c) Geometrie: Papier-mm, Pfade, Sichtfenster, Klippung, Deckung.
ok("[Vektor] der Seiteninhalt rechnet in Papier-mm von der oberen linken Papierecke",
  um("").inhalt.startsWith("q\n2.834646 0 0 -2.834646 0 283.465 cm\n")
  && inhalte[0].inhalt.startsWith("q\n2.834646 0 0 -2.834646 0 841.89 cm\nq\n10 10 400 277 re W n\n1 0 0 1 10 10 cm\n"));
ok("[Vektor] ein Rechteck wird ein gefuellter PDF-Pfad in seiner Farbe",
  /\n1 0 0 rg\n1 2 3 4 re f\n/.test(um('<rect x="1" y="2" width="3" height="4" fill="#ff0000"/>').inhalt));
{
  const v = um('<line x1="0" y1="0" x2="10" y2="0" stroke="#00f" stroke-width="0.18" stroke-dasharray="1.6 1.1"/>');
  ok("[Vektor] ein Strich traegt Farbe, echte Breite in mm und Strichelung",
    /\n0 0 1 RG\n0\.18 w\n\[1\.6 1\.1\] 0 d\n/.test(v.inhalt) && /\n0 0 m 10 0 l S\n/.test(v.inhalt)
    && v.statistik.striche["0.18"] === 1 && v.statistik.strich_min_mm === 0.18 && v.statistik.striche_duenn === 1);
  const null0 = um('<line x1="0" y1="0" x2="1" y2="1" stroke="#000" stroke-width="0"/>'
    + '<rect width="5" height="5" fill="none" stroke="#000" stroke-width="0"/>');
  ok("[Vektor] Strichbreite 0 wird NICHT gestrichen (PDF-Breite 0 waere die Haarlinie)",
    null0.statistik.pfade === 0 && !/ w\n/.test(null0.inhalt) && !/ S\n/.test(null0.inhalt));
  const innen = um('<svg x="10" y="10" width="50" height="50" viewBox="0 0 100 100">'
    + '<line x1="0" y1="0" x2="100" y2="100" stroke="#000" stroke-width="0.4"/></svg>');
  ok("[Vektor] ein verschachteltes <svg> klippt auf sein Sichtfenster und skaliert ueber die viewBox",
    innen.inhalt.includes("\n10 10 50 50 re W n\n0.5 0 0 0.5 10 10 cm\n")
    && innen.statistik.striche["0.2"] === 1);       // 0,4 Einheiten × 0,5 = 0,2 mm auf dem Papier
  ok("[Vektor] preserveAspectRatio: „meet“ zentriert, „none“ verzerrt",
    um("", "0 0 200 100").inhalt.includes("\n0.5 0 0 0.5 0 25 cm\n")
    && um('<svg width="100" height="50" viewBox="0 0 10 10" preserveAspectRatio="none"/>').inhalt
      .includes("\n10 0 0 5 0 0 cm\n"));
}
ok("[Vektor] kein Blatt schreibt die Strichbreite 0",
  inhalte.every((v) => !/\n0 w\n/.test(v.inhalt) && (v.statistik.strich_min_mm === null || v.statistik.strich_min_mm > 0)));
{
  // Dritte/Vierte Runde (03.12.2026): die Lageplanzeichnung enthaelt KEINEN Strich — nur Flaechen.
  const lp = V.svgInhalt(lpErwartet.svg, { x_mm: 0, y_mm: 0, breite_mm: lpErwartet.breite_mm,
    hoehe_mm: lpErwartet.hoehe_mm, papier_hoehe_mm: lpErwartet.hoehe_mm });
  ok("[Vektor] die Lageplanzeichnung bleibt strichfrei — im PDF nur gefuellte Flaechen",
    Object.keys(lp.statistik.striche).length === 0 && !/ S\n/.test(lp.inhalt) && !/ RG\n/.test(lp.inhalt)
    && lp.statistik.pfade > 10 && lp.statistik.bilder === 1);
}
ok("[Vektor] Pfaddaten: relative Befehle, Schliessen und fill-rule",
  um('<path d="M10 10h5v5h-5z" fill="#000"/>').inhalt.includes("\n10 10 m 15 10 l 15 15 l 10 15 l h f\n")
  && um('<path d="M0 0H9V9H0ZM3 3H6V6H3Z" fill-rule="evenodd"/>').inhalt.includes(" h f*\n")
  && um('<path d="m1 1 2 0 0 2" fill="none" stroke="#000"/>').inhalt.includes("\n1 1 m 3 1 l 3 3 l S\n"));
{
  const ring = um('<path d="M0 5A5 5 0 1 0 10 5A5 5 0 1 0 0 5Z"/>').inhalt;
  ok("[Vektor] Boegen werden Kurven mit den genannten Endpunkten (Ring der Nummernblase)",
    kurven(ring) === 4 && / 5 10 c /.test(ring) && / 10 5 c /.test(ring)
    && / 5 0 c /.test(ring) && / 0 5 c h f\n/.test(ring));
  ok("[Vektor] Kreis und abgerundetes Rechteck bestehen aus je vier Kurven",
    kurven(um('<circle cx="5" cy="5" r="2"/>').inhalt) === 4
    && kurven(um('<rect width="9" height="9" rx="1"/>').inhalt) === 4);
}
ok("[Vektor] transform und clip-path wirken im eigenen Zustand (q … Q)",
  um('<g transform="rotate(-90 5 5)"><rect width="1" height="1"/></g>').inhalt.includes("\nq\n0 -1 1 0 0 10 cm\n")
  && um('<g transform="translate(3 4) scale(2)"><rect width="1" height="1"/></g>').inhalt.includes("\nq\n2 0 0 2 3 4 cm\n")
  && um('<clipPath id="c"><rect x="1" y="1" width="2" height="2"/></clipPath>'
    + '<g clip-path="url(#c)"><rect width="9" height="9"/></g>').inhalt.includes("\nq\n1 1 2 2 re\nW n\n"));
{
  const d = um('<rect width="1" height="1" fill="#000" fill-opacity="0.5"/>'
    + '<rect width="1" height="1" fill="rgba(201,70,28,.14)"/><rect width="1" height="1" fill="#000"/>');
  ok("[Vektor] Deckung wird ein ExtGState (fill-opacity, rgba) und danach zurueckgesetzt",
    d.deckungen.length === 3 && d.deckungen[0].ca === 0.5 && d.deckungen[1].ca === 0.14
    && d.deckungen[2].ca === 1 && d.inhalt.includes("/GS0 gs") && d.inhalt.includes("/GS1 gs")
    && d.inhalt.indexOf("/GS2 gs") > d.inhalt.indexOf("/GS1 gs"));
}

// 5d) Text: echter Text in Helvetica, Breiten aus den AFM-Metriken.
{
  // „Maßstab“ in Helvetica: M 833 a 556 ß 611 s 500 t 278 a 556 b 556 = 3890/1000 em.
  ok("[Vektor] Textbreite aus den Helvetica-Metriken (normal und fett)",
    Math.abs(V.textBreite("Maßstab", 10) - 38.9) < 1e-9
    && Math.abs(V.textBreite("AB", 10, true) - 14.44) < 1e-9
    && Math.abs(V.textBreite("ii", 10) - 4.44) < 1e-9 && V.textBreite("", 10) === 0);
  const t = um('<text x="50" y="10" font-size="10" font-family="sans-serif" text-anchor="end" fill="#1c2430">Maßstab</text>');
  ok("[Vektor] Text ist echter Text: Helvetica, WinAnsi, rechtsbuendig ueber die Textbreite",
    t.inhalt.includes("\nBT\n/F1 10 Tf\n1 0 0 -1 11.1 10 Tm\n(Ma\\337stab) Tj\nET\n")
    && t.schriften.join() === "F1" && t.statistik.texte === 1);
  const f = um('<text x="50" y="10" font-size="10" font-weight="600" text-anchor="middle">AB</text>');
  ok("[Vektor] ab font-weight 600 Helvetica-Bold, mittig ueber die Bold-Breite",
    f.inhalt.includes("/F2 10 Tf\n1 0 0 -1 42.78 10 Tm\n(AB) Tj") && f.schriften.join() === "F2"
    && um('<text x="0" y="1" font-size="2" font-weight="500">a</text>').schriften.join() === "F1");
  ok("[Vektor] Umlaute, ×, ·, –, „“ und € stehen in WinAnsi; Klammern sind maskiert",
    um('<text x="0" y="5" font-size="2">„Ä“ – × · € (a) \\</text>').inhalt
      .includes("(\\204\\304\\223 \\226 \\327 \\267 \\200 \\(a\\) \\\\) Tj"));
  ok("[Vektor] Leerraum wie im Browser, Entitaeten gelesen, zerlegte Umlaute zusammengesetzt",
    um('<text x="0" y="5" font-size="2">  a \n b &lt;c&gt; &amp; a\u0308 </text>').inhalt.includes("(a b <c> & \\344) Tj"));
  const zd = um('<text x="0" y="5" font-size="10">■ 1 → ◆</text>');
  ok("[Vektor] ■ ◆ kommen aus ZapfDingbats, → aus Symbol — nichts geht verloren",
    zd.schriften.join() === "F1,SY,ZD" && zd.inhalt.includes("/ZD 8 Tf") && zd.inhalt.includes("(n) Tj")
    && zd.inhalt.includes("(u) Tj") && zd.inhalt.includes("/SY 10 Tf") && zd.inhalt.includes("(\\256) Tj")
    && zd.nicht_darstellbar.length === 0);
  const warn = um('<text x="0" y="5" font-size="10">12 ⚠</text>');
  ok("[Vektor] ⚠ (streitiges Mass) wird als Marke gezeichnet",
    warn.nicht_darstellbar.length === 0 && warn.statistik.pfade === 1 && / h f\*\n/.test(warn.inhalt)
    && warn.inhalt.includes("(12 ) Tj"));
  const fremd = um('<text x="0" y="5" font-size="10">Łódź 日</text>');
  ok("[Vektor] ein Zeichen ohne Standardschrift steht ohne Akzent bzw. als „?“ UND wird gemeldet",
    fremd.nicht_darstellbar.join("") === "Łź日" && fremd.inhalt.includes("(?\\363dz ?) Tj")
    && um('<text x="0" y="5" font-size="10">Dvořák ěščřž</text>').inhalt.includes("(Dvor\\341k e\\232cr\\236) Tj"));
  const seiteFremd = { art: "wand", titel: "Blatt Ł", inhalt: '<text x="5" y="5" font-size="3">Łódź</text>',
    blatt_mm: { w: 400, h: 277 }, papier_mm: { w: 420, h: 297 }, rand_mm: 10 };
  const hinweise = PDF.pdfHinweise({ geschosse: [{ name: "Haus X · EG", seiten: [seiteFremd] }] });
  ok("[Vektor] pdfHinweise nennt Blatt und Zeichen vor dem Download — sonst nichts",
    hinweise.length === 1 && hinweise[0].includes("„Ł“, „ź“") && hinweise[0].includes("Blatt Ł")
    && hinweise[0].includes("Haus X · EG") && /„\?“/.test(hinweise[0])
    && PDF.pdfHinweise(plan).length === 0);
  const sp = um('<text x="0" y="5" font-size="10" letter-spacing="2" text-anchor="middle">AB</text>'
    + '<text x="0" y="9" font-size="10">A</text>');
  // Breite mit Sperrung: 13,34 + 2 · 2 = 17,34 → Anfang bei −8,67.
  ok("[Vektor] letter-spacing wird Zeichenabstand, zaehlt zur Breite und wird zurueckgesetzt",
    sp.inhalt.includes("\n2 Tc\n1 0 0 -1 -8.67 5 Tm\n") && sp.inhalt.indexOf("\n0 Tc\n") > sp.inhalt.indexOf("\n2 Tc\n"));
  ok("[Vektor] gedrehter Text bekommt seine Drehung als Matrix, <title> im Text bleibt stumm",
    um('<text x="5" y="5" font-size="2" transform="rotate(-90 5 5)">hoch<title>Erklärung</title></text>').inhalt
      .includes("q\n0 -1 1 0 0 10 cm\n0 0 0 rg\nBT\n/F1 2 Tf\n1 0 0 -1 5 5 Tm\n(hoch) Tj\nET\nQ"));
  ok("[Vektor] das Blatt traegt seinen Titel und die Legende als Text, Umlaute inklusive",
    inhalte[0].inhalt.includes("(Positionsplan EG \\267 Haus A \\267 Pruefprojekt \\227 1 : 50) Tj")
    && inhalte[0].inhalt.includes("(Ma\\337stab) Tj") && inhalte[1].inhalt.includes("St\\374ckliste"));
}

// --- 6) Bilder: Originalaufloesung ohne Neukompression ----------------------
// Alle Pruefbilder entstehen hier von Hand (kein Fixture): ein PNG-Schreiber mit allen fuenf
// Zeilenfiltern und Zeilensprung, ein JPEG-/WebP-KOPF (die Bilddaten selbst liest der
// Baustein nie — er reicht sie durch bzw. gibt sie der Dekodierhilfe).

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
const verbinde = (teile) => {
  const out = new Uint8Array(teile.reduce((s2, t) => s2 + t.length, 0));
  let o = 0; for (const t of teile) { out.set(t, o); o += t.length; }
  return out;
};
const KANAELE = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
const ADAM7 = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]];
/** Abtastwerte einer Zeile packen (16 Bit hochwertig zuerst, unter 8 Bit von links). */
function packe(werte, tiefe) {
  if (tiefe === 16) { const b = new Uint8Array(werte.length * 2); werte.forEach((v, i) => { b[i * 2] = v >> 8; b[i * 2 + 1] = v & 255; }); return b; }
  if (tiefe === 8) return Uint8Array.from(werte);
  const b = new Uint8Array(Math.ceil(werte.length * tiefe / 8));
  werte.forEach((v, i) => { const bit = i * tiefe; b[bit >> 3] |= v << (8 - tiefe - (bit & 7)); });
  return b;
}
const paeth = (a, b, c) => { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); return pa <= pb && pa <= pc ? a : pb <= pc ? b : c; };
/** Eine Zeile mit dem PNG-Filter `typ` (0 … 4) filtern. */
function filtere(typ, z, vor, bpp) {
  return z.map((x, i) => {
    const a = i >= bpp ? z[i - bpp] : 0, b = vor[i], c = i >= bpp ? vor[i - bpp] : 0;
    return (x - [0, a, b, (a + b) >> 1, paeth(a, b, c)][typ]) & 255;
  });
}
/** Gegenstueck fuer die Probe: PNG-gefilterte Zeilen (wie PDF-Praediktor 15) entfiltern. */
function entfiltere(daten, zb, bpp) {
  const n = daten.length / (zb + 1);
  const out = new Uint8Array(n * zb);
  let vor = new Uint8Array(zb);
  for (let r = 0; r < n; r++) {
    const typ = daten[r * (zb + 1)], z = out.subarray(r * zb, (r + 1) * zb);
    for (let i = 0; i < zb; i++) {
      const a = i >= bpp ? z[i - bpp] : 0, b = vor[i], c = i >= bpp ? vor[i - bpp] : 0;
      z[i] = (daten[r * (zb + 1) + 1 + i] + [0, a, b, (a + b) >> 1, paeth(a, b, c)][typ]) & 255;
    }
    vor = z;
  }
  return out;
}
/**
 * Ein PNG schreiben. `px(x, y)` liefert die Abtastwerte eines Bildpunkts; die Zeilenfilter
 * wechseln reihum (0 … 4), damit jeder Filter gelesen werden muss.
 */
function pngBau({ breite, hoehe, tiefe = 8, farbtyp, sprung = 0, px, plte = null, trns = null, teile = 1 }) {
  const kan = KANAELE[farbtyp], bpp = Math.max(1, (kan * tiefe) >> 3);
  const roh = [];
  const durchgang = ([x0, y0, dx, dy], nr) => {
    const pb = Math.ceil((breite - x0) / dx), ph = Math.ceil((hoehe - y0) / dy);
    if (pb <= 0 || ph <= 0) return;
    let vor = new Uint8Array(Math.ceil(pb * kan * tiefe / 8));
    for (let r = 0; r < ph; r++) {
      const werte = [];
      for (let c = 0; c < pb; c++) werte.push(...px(x0 + c * dx, y0 + r * dy));
      const z = packe(werte, tiefe), typ = (r + nr) % 5;
      roh.push(typ, ...filtere(typ, z, vor, bpp));
      vor = z;
    }
  };
  if (sprung) ADAM7.forEach(durchgang); else durchgang([0, 0, 1, 1], 0);
  const idat = new Uint8Array(deflateSync(Buffer.from(roh)));
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, breite); dv.setUint32(4, hoehe); ihdr[8] = tiefe; ihdr[9] = farbtyp; ihdr[12] = sprung;
  const stueck = Math.ceil(idat.length / teile);
  const bloecke = [new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), chunk("IHDR", ihdr)];
  if (plte) bloecke.push(chunk("PLTE", Uint8Array.from(plte)));
  if (trns) bloecke.push(chunk("tRNS", Uint8Array.from(trns)));
  for (let i = 0; i < idat.length; i += stueck) bloecke.push(chunk("IDAT", idat.subarray(i, i + stueck)));
  bloecke.push(chunk("IEND", new Uint8Array(0)));
  return { bytes: verbinde(bloecke), idat };
}
/** Die Abtastwerte des ganzen Bildes, zeilenweise gepackt — der Sollwert einer Probe. */
const soll = (breite, hoehe, tiefe, f) => {
  const teile = [];
  for (let y = 0; y < hoehe; y++) { const w = []; for (let x = 0; x < breite; x++) w.push(...f(x, y)); teile.push(packe(w, tiefe)); }
  return verbinde(teile);
};
/** Einen PDF-Bildstrom (Flate + Praediktor 15) in seine Abtastwerte zuruecklesen. */
function bildDaten(o) {
  const d = o.woerterbuch;
  const spalten = +/\/Columns (\d+)/.exec(d)[1], farben = +/\/Colors (\d+)/.exec(d)[1];
  const bits = +/\/DecodeParms << \/Predictor 15 \/Colors \d+ \/BitsPerComponent (\d+)/.exec(d)[1];
  return entfiltere(new Uint8Array(inflateSync(o.strom)), Math.ceil(spalten * farben * bits / 8),
    Math.max(1, (farben * bits) >> 3));
}
const gleich = (a, b) => a.length === b.length && Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;
const datenUrl = (bytes, mime) => `data:${mime};base64,${Buffer.from(bytes).toString("base64")}`;
/** Ein Bild so aufbereiten wie `pdfDateien()`: Kopf lesen, dann der Weg nach `ziel`. */
const bildVon = (bytes, ziel = null, p = {}) => V.bildObjekt({ bytes, kopf: V.bildKopf(bytes), ziel }, p);

const rgbPx = (x, y) => [(x * 40) & 255, (y * 60) & 255, ((x + y) * 30) & 255];
{
  // 6a) PNG ohne Entpacken: die IDAT-Bloecke stehen unveraendert im PDF.
  const rgb = pngBau({ breite: 5, hoehe: 4, farbtyp: 2, px: rgbPx, teile: 2 });
  const o = await bildVon(rgb.bytes);
  ok("[Bild] ein RGB-PNG wird OHNE Entpacken durchgereicht (FlateDecode + PNG-Praediktor)",
    o.weg === "png-durchgereicht" && gleich(o.strom, rgb.idat) && o.breite === 5 && o.hoehe === 4
    && o.woerterbuch.includes("/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode"
      + " /DecodeParms << /Predictor 15 /Colors 3 /BitsPerComponent 8 /Columns 5 >>")
    && o.maske === null && gleich(bildDaten(o), soll(5, 4, 8, rgbPx)));
  const bit = (x, y) => [(x + y) & 1];
  const g1 = await bildVon(pngBau({ breite: 9, hoehe: 3, tiefe: 1, farbtyp: 0, px: bit }).bytes);
  ok("[Bild] ein 1-Bit-Graustufen-PNG (Strichplan) bleibt 1 Bit und wird durchgereicht",
    g1.weg === "png-durchgereicht" && g1.woerterbuch.includes("/DeviceGray /BitsPerComponent 1 ")
    && gleich(bildDaten(g1), soll(9, 3, 1, bit)));
  const pal = pngBau({ breite: 6, hoehe: 3, tiefe: 4, farbtyp: 3, px: (x, y) => [(x + y) % 3],
    plte: [255, 0, 0, 0, 255, 0, 0, 0, 255] });
  const op = await bildVon(pal.bytes);
  ok("[Bild] ein Paletten-PNG wird mit seiner Palette durchgereicht",
    op.weg === "png-durchgereicht" && gleich(op.strom, pal.idat)
    && op.woerterbuch.includes("/ColorSpace [/Indexed /DeviceRGB 2 <ff000000ff000000ff>] /BitsPerComponent 4 "));
  const key = await bildVon(pngBau({ breite: 4, hoehe: 2, farbtyp: 2, px: rgbPx, trns: [0, 255, 0, 0, 0, 0] }).bytes);
  ok("[Bild] ein Farbschluessel (tRNS) wird zur /Mask, das Bild bleibt durchgereicht",
    key.weg === "png-durchgereicht" && key.woerterbuch.endsWith(" /Mask [255 255 0 0 0 0]"));
  const g16 = await bildVon(pngBau({ breite: 3, hoehe: 2, tiefe: 16, farbtyp: 0, px: (x, y) => [x * 20000 + y] }).bytes);
  ok("[Bild] 16 Bit bleibt 16 Bit (die PDF wird dann 1.5)",
    g16.weg === "png-durchgereicht" && g16.pdf15 === true && g16.woerterbuch.includes("/BitsPerComponent 16 "));

  // 6b) Alphakanal, Palettentransparenz, Zeilensprung: verlustfrei umkodiert.
  const rgbaPx = (x, y) => [...rgbPx(x, y), (x * 50 + y * 7) & 255];
  const oa = await bildVon(pngBau({ breite: 6, hoehe: 5, farbtyp: 6, px: rgbaPx, teile: 3 }).bytes);
  ok("[Bild] ein RGBA-PNG wird verlustfrei zu RGB + /SMask (jeder Abtastwert gleich)",
    oa.weg === "png-umkodiert" && !!oa.maske
    && gleich(bildDaten(oa), soll(6, 5, 8, rgbPx))
    && gleich(bildDaten(oa.maske), soll(6, 5, 8, (x, y) => [rgbaPx(x, y)[3]]))
    && oa.maske.woerterbuch.includes("/ColorSpace /DeviceGray /BitsPerComponent 8"));
  const deckend = await bildVon(pngBau({ breite: 6, hoehe: 5, farbtyp: 6, px: (x, y) => [...rgbPx(x, y), 255] }).bytes);
  ok("[Bild] ein durchweg deckender Alphakanal wird nicht mitgeschrieben",
    deckend.weg === "png-umkodiert" && deckend.maske === null && gleich(bildDaten(deckend), soll(6, 5, 8, rgbPx)));
  const ga = (x, y) => [x * 9000 + y * 11, 65535 - x * 3000];
  const oga = await bildVon(pngBau({ breite: 5, hoehe: 3, tiefe: 16, farbtyp: 4, px: ga }).bytes);
  ok("[Bild] Graustufen + Alpha mit 16 Bit bleiben 16 Bit, Farbe und Maske getrennt",
    oga.pdf15 === true && gleich(bildDaten(oga), soll(5, 3, 16, (x, y) => [ga(x, y)[0]]))
    && gleich(bildDaten(oga.maske), soll(5, 3, 16, (x, y) => [ga(x, y)[1]])));
  const oi = await bildVon(pngBau({ breite: 13, hoehe: 11, farbtyp: 2, sprung: 1, px: rgbPx }).bytes);
  ok("[Bild] ein PNG mit Zeilensprung (Adam7) wird verlustfrei umkodiert",
    oi.weg === "png-umkodiert" && oi.maske === null && gleich(bildDaten(oi), soll(13, 11, 8, rgbPx)));
  const PL = [10, 20, 30, 200, 100, 0, 0, 0, 255, 255, 255, 255];
  const idx = (x, y) => [(x * 3 + y) % 4];
  const oip = await bildVon(pngBau({ breite: 10, hoehe: 9, tiefe: 2, farbtyp: 3, sprung: 1, px: idx, plte: PL }).bytes);
  ok("[Bild] Zeilensprung mit 2-Bit-Palette: die Palettenfarben stehen als RGB im PDF",
    gleich(bildDaten(oip), soll(10, 9, 8, (x, y) => PL.slice(idx(x, y)[0] * 3, idx(x, y)[0] * 3 + 3))));
  const oi1 = await bildVon(pngBau({ breite: 9, hoehe: 9, tiefe: 1, farbtyp: 0, sprung: 1, px: bit }).bytes);
  ok("[Bild] Zeilensprung mit 1 Bit Graustufen: schwarz/weiss bleibt schwarz/weiss",
    gleich(bildDaten(oi1), soll(9, 9, 8, (x, y) => [bit(x, y)[0] * 255])));
  const opt = await bildVon(pngBau({ breite: 8, hoehe: 2, tiefe: 8, farbtyp: 3, px: (x) => [x % 4], plte: PL,
    trns: [255, 128, 0] }).bytes);
  ok("[Bild] Palettentransparenz wird zu RGB + /SMask",
    opt.weg === "png-umkodiert" && gleich(bildDaten(opt), soll(8, 2, 8, (x) => PL.slice((x % 4) * 3, (x % 4) * 3 + 3)))
    && gleich(bildDaten(opt.maske), soll(8, 2, 8, (x) => [[255, 128, 0, 255][x % 4]])));
  // Die Pruefsumme des Mini-PNG oben (HG_URL) ist falsch — Browser zeigen es trotzdem.
  const mini = await bildVon(V.datenUrlBytes(HG_URL).bytes);
  ok("[Bild] ein PNG mit falscher Adler-Pruefsumme wird wie im Browser gelesen",
    mini.weg === "png-umkodiert" && mini.breite === 1 && mini.hoehe === 1 && bildDaten(mini).length === 3);
  const kaputt = pngBau({ breite: 40, hoehe: 40, farbtyp: 6, px: (x, y) => [x * 6, y * 6, (x * y) & 255, 128 + x] });
  // Signatur + IHDR (33 Bytes), dann nur die halben Bilddaten.
  const halb = verbinde([kaputt.bytes.subarray(0, 33), chunk("IDAT", kaputt.idat.subarray(0, kaputt.idat.length >> 1)),
    chunk("IEND", new Uint8Array(0))]);
  ok("[Bild] ein abgeschnittenes PNG wird benannt abgewiesen",
    await wirftAsync(() => bildVon(halb), /Bilddaten des PNG sind (unvollständig|beschädigt)/)
    && wirft(() => V.bildKopf(kaputt.bytes.subarray(0, 60)), /PNG ist abgeschnitten/));
  ok("[Bild] ein unbekanntes Bildformat wird benannt abgewiesen",
    wirft(() => V.bildKopf(new Uint8Array(64).fill(7)), /Bildformat wird nicht erkannt/));
}

/** Der KOPF eines JPEG (die Bilddaten liest der Baustein nie). */
function jpegBau({ breite, hoehe, komponenten = 3, sof = 0xC0, ausrichtung = 0, adobe = false }) {
  const t = [0xFF, 0xD8, 0xFF, 0xE0, 0, 16, 0x4A, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0];
  if (ausrichtung) {
    t.push(0xFF, 0xE1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4D, 0x4D, 0, 42, 0, 0, 0, 8,
      0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, ausrichtung, 0, 0, 0, 0, 0, 0);
  }
  if (adobe) t.push(0xFF, 0xEE, 0, 14, 0x41, 0x64, 0x6F, 0x62, 0x65, 0, 100, 0, 0, 0, 0, 2);
  t.push(0xFF, sof, 0, 8 + 3 * komponenten, 8, hoehe >> 8, hoehe & 255, breite >> 8, breite & 255, komponenten);
  for (let i = 1; i <= komponenten; i++) t.push(i, 0x11, 0);
  t.push(0xFF, 0xDA, 0, 8, 1, 1, 0, 0, 63, 0, 0x55, 0xAA, 0xFF, 0xD9);
  return Uint8Array.from(t);
}
const bildSvg = (bytes, mime, w, h, mehr = "") =>
  `<image href="${datenUrl(bytes, mime)}" x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="none"${mehr}/>`;
{
  // 6c) JPEG: /DCTDecode, Byte fuer Byte das Original.
  const jpg = jpegBau({ breite: 300, hoehe: 200 });
  const o = await bildVon(jpg);
  ok("[Bild] ein JPEG wird unveraendert als /DCTDecode durchgereicht (keine Neukompression)",
    o.weg === "jpeg-durchgereicht" && o.strom === jpg && o.breite === 300 && o.hoehe === 200
    && o.woerterbuch === "/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode");
  ok("[Bild] Graustufen- und (Adobe-)CMYK-JPEG bekommen ihren Farbraum",
    (await bildVon(jpegBau({ breite: 8, hoehe: 8, komponenten: 1 }))).woerterbuch.includes("/DeviceGray")
    && (await bildVon(jpegBau({ breite: 8, hoehe: 8, komponenten: 4, adobe: true }))).woerterbuch
      .endsWith("/ColorSpace /DeviceCMYK /BitsPerComponent 8 /Filter /DCTDecode /Decode [1 0 1 0 1 0 1 0]")
    && (await bildVon(jpegBau({ breite: 8, hoehe: 8, sof: 0xC2 }))).weg === "jpeg-durchgereicht");
  // EXIF-Ausrichtung 6 (Hochformat aus der Kamera): gespeichert 400 × 300, GESEHEN 300 × 400.
  const hoch = jpegBau({ breite: 400, hoehe: 300, ausrichtung: 6 });
  const kopf = V.bildKopf(hoch);
  const v = um(bildSvg(hoch, "image/jpeg", 30, 40));
  ok("[Bild] die EXIF-Ausrichtung eines durchgereichten JPEG traegt die Platzierung",
    kopf.ausrichtung === 6 && kopf.breite === 300 && kopf.hoehe === 400
    && v.bilder[0].durchgereicht === true && v.inhalt.includes("\n0 40 30 0 0 0 cm\n/Im0 Do\n")
    && um(bildSvg(jpg, "image/jpeg", 30, 20)).inhalt.includes("\n30 0 0 -20 0 20 cm\n/Im0 Do\n"));

  // 6d) Die 600-dpi-Regel: NUR darueber wird heruntergerechnet.
  const png = pngBau({ breite: 100, hoehe: 50, farbtyp: 2, px: (x) => (x < 50 ? [255, 0, 0] : [0, 0, 255]) });
  const genau = um(bildSvg(png.bytes, "image/png", 100 / 600 * 25.4, 50 / 600 * 25.4));
  const drueber = um(bildSvg(png.bytes, "image/png", 2.54, 1.27));
  const geschachtelt = um(`<svg x="0" y="0" width="50" height="50" viewBox="0 0 100 100">${bildSvg(png.bytes, "image/png", 8.4667, 4.2333)}</svg>`);
  ok("[Bild] bis 600 dpi auf dem Blatt bleibt das Bild unangetastet (Originalaufloesung)",
    V.BILD_DPI_MAX === 600 && Math.round(genau.bilder[0].dpi) === 600 && genau.bilder[0].ziel === null
    && genau.bilder[0].durchgereicht === true
    && um(bildSvg(png.bytes, "image/png", 50, 25)).bilder[0].ziel === null);
  ok("[Bild] ueber 600 dpi auf dem Blatt wird die Zielgroesse fuer 600 dpi bestimmt",
    Math.round(drueber.bilder[0].dpi) === 1000 && drueber.bilder[0].ziel.breite === 60
    && drueber.bilder[0].ziel.hoehe === 30 && drueber.bilder[0].durchgereicht === false);
  ok("[Bild] massgeblich ist die Groesse AUF DEM PAPIER (verschachtelter Massstab zaehlt mit)",
    Math.round(geschachtelt.bilder[0].dpi) === 600 && geschachtelt.bilder[0].ziel === null);
  const klein = await V.bildObjekt(drueber.bilder[0]);
  const kd = bildDaten(klein);
  ok("[Bild] ein PNG wird rein (ohne Browser) flaechenmittelnd heruntergerechnet und verlustfrei geschrieben",
    klein.weg === "verkleinert-flate" && klein.breite === 60 && klein.hoehe === 30 && klein.maske === null
    && kd.length === 60 * 30 * 3 && kd[0] === 255 && kd[2] === 0 && kd[29 * 3] === 255 && kd[30 * 3] === 0
    && kd[30 * 3 + 2] === 255 && kd[kd.length - 1] === 255);
  const grau = await bildVon(pngBau({ breite: 37, hoehe: 23, farbtyp: 0, px: () => [200] }).bytes, { breite: 10, hoehe: 7 });
  ok("[Bild] eine gleichmaessige Flaeche behaelt beim Herunterrechnen ihren Wert",
    grau.breite === 10 && grau.hoehe === 7 && bildDaten(grau).every((x) => x === 200));

  const gross = jpegBau({ breite: 1000, hoehe: 500, ausrichtung: 6 });        // gesehen 500 × 1000
  const vj = um(bildSvg(gross, "image/jpeg", 12.7, 25.4));                    // 1000 dpi auf dem Blatt
  const rufe = [];
  const hilfe = async (bytes, mime, ziel) => {
    rufe.push({ n: bytes.length, mime, ziel });
    return { breite: ziel.breite, hoehe: ziel.hoehe, jpeg: jpegBau({ breite: ziel.breite, hoehe: ziel.hoehe }) };
  };
  const oj = await V.bildObjekt(vj.bilder[0], { dekodiere: hilfe });
  ok("[Bild] ein JPEG ueber 600 dpi geht an die Dekodierhilfe und bleibt ein JPEG",
    vj.bilder[0].ziel.breite === 300 && vj.bilder[0].ziel.hoehe === 600
    && rufe.length === 1 && rufe[0].mime === "image/jpeg" && rufe[0].ziel.alsJpeg === true
    && rufe[0].ziel.breite === 300 && rufe[0].ziel.hoehe === 600
    && oj.weg === "verkleinert-jpeg" && oj.breite === 300 && oj.hoehe === 600
    && oj.woerterbuch.includes("/DCTDecode"));
  ok("[Bild] dekodierte Bildpunkte sind schon ausgerichtet — die Platzierung dreht dann nicht",
    vj.inhalt.includes("\n12.7 0 0 -25.4 0 25.4 cm\n/Im0 Do\n"));
  ok("[Bild] ohne Dekodierhilfe wird das benannt, nicht verschwiegen",
    await wirftAsync(() => V.bildObjekt(vj.bilder[0], {}), /JPEG, 500 × 1000 Bildpunkte.*heruntergerechnet.*nur im Browser/));
  const verlustfrei = jpegBau({ breite: 4, hoehe: 4, sof: 0xC3 });
  ok("[Bild] ein JPEG-Verfahren, das PDF nicht kennt, wird ueber die Bildpunkte verlustfrei geschrieben",
    um(bildSvg(verlustfrei, "image/jpeg", 10, 10)).bilder[0].durchgereicht === false
    && (await bildVon(verlustfrei, null, { dekodiere: async () => ({ breite: 4, hoehe: 4,
      rgba: new Uint8ClampedArray(64).fill(255) }) })).weg === "dekodiert-flate"
    && await wirftAsync(() => bildVon(verlustfrei), /muss dekodiert werden/));

  // 6e) WebP: das PDF kennt das Verfahren nicht — Dekodierhilfe, dann verlustfrei Flate.
  const webp = new Uint8Array(40);
  webp.set([0x52, 0x49, 0x46, 0x46, 32, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x58, 10, 0, 0, 0,
    0x10, 0, 0, 0, 2, 0, 0, 1, 0, 0]);                                    // VP8X, 3 × 2
  const punkte = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 0,
    9, 8, 7, 255, 6, 5, 4, 255, 3, 2, 1, 128]);
  const ow = await bildVon(webp, null, { dekodiere: async (b, mime) => (mime === "image/webp"
    ? { breite: 3, hoehe: 2, rgba: punkte } : null) });
  ok("[Bild] ein WebP wird erkannt, dekodiert und verlustfrei als Flate (mit Maske) geschrieben",
    V.bildKopf(webp).art === "webp" && V.bildKopf(webp).breite === 3 && V.bildKopf(webp).hoehe === 2
    && ow.weg === "dekodiert-flate" && ow.breite === 3 && ow.hoehe === 2
    && gleich(bildDaten(ow), [255, 0, 0, 0, 255, 0, 0, 0, 255, 9, 8, 7, 6, 5, 4, 3, 2, 1])
    && gleich(bildDaten(ow.maske), [255, 255, 0, 255, 255, 128]));
  ok("[Bild] ein WebP ohne Dekodierhilfe (Node) wird benannt abgewiesen",
    await wirftAsync(() => bildVon(webp), /WEBP, 3 × 2 Bildpunkte.*muss dekodiert werden.*nur im Browser/));

  // 6f) Im Blatt: Deckung, Klippung auf den Planrahmen und Lage wie im SVG.
  const lp1 = inhalte[0];
  ok("[N-9] der Planhintergrund steht als Bild im Seiteninhalt — geklippt, mit Deckung, in seiner Lage",
    lp1.bilder.length === 1 && lp1.statistik.bilder === 1
    && /\nq\n0 0 [\d.]+ [\d.]+ re\nW n\nq\n\/GS\d gs\n[\d.]+ 0 0 -[\d.]+ [-\d.]+ [-\d.]+ cm\n\/Im0 Do\nQ\nQ\n/.test(lp1.inhalt)
    // Seit 08.12.2026: gemeinsame Standardtransparenz 75 % ⇒ Deckung 0,25 (vorher 30 % ⇒ 0,7).
    && lp1.deckungen.some((d) => d.ca === 0.25));
  const z = LP.lageplanSvg(lpDaten, LP.normOptionen({ format: "a3", autoMasse: true }));
  const bildTag = /<image [^>]*? x="([-\d.]+)" y="([-\d.]+)" width="([-\d.]+)" height="([-\d.]+)"/.exec(z.inner);
  ok("[N-9] Lage und Groesse des Bildes sind die des SVG (x, y, Breite, Hoehe in Papier-mm)",
    !!bildTag && lp1.inhalt.includes(`\n${+bildTag[3]} 0 0 -${+bildTag[4]} ${+bildTag[1]} ${+bildTag[2] + +bildTag[4]} cm\n/Im0 Do\n`));
}

// --- 7) Die fertige PDF (deterministisch, ohne Browser) ---------------------
// Der Planhintergrund ist hier ein echtes RGB-PNG; JPEG und PNG in Originalaufloesung brauchen
// keine Dekodierhilfe — deshalb entsteht auch in Node die vollstaendige PDF des Produktcodes.

const HG_PNG = pngBau({ breite: 60, hoehe: 40, farbtyp: 2, px: rgbPx, teile: 2 });
const HG_ECHT = { ...HINTERGRUND, url: datenUrl(HG_PNG.bytes, "image/png") };
const planEcht = PDF.blaetterProjekt({ mappe: m, elemente: ELEMENTE, leseEingaben,
  hintergruende: new Map([[gsA_EG, HG_ECHT]]) });
const gemeldet = [];
const dateien = await PDF.pdfDateien(planEcht, { melde: (seite, nr, gesamt) => gemeldet.push(`${nr}/${gesamt}`) });

ok("genau eine PDF je Geschoss, keine weitere Datei",
  dateien.length === 4 && dateien.every((f) => /\.pdf$/.test(f.name))
  && dateien.map((f) => f.name).join(",") === plan.geschosse.map((g) => g.datei).join(","));
ok("jede Datei ist eine PDF mit vollstaendigem Rumpf",
  dateien.every((f) => f.data instanceof Uint8Array && text(f.data).startsWith("%PDF-1.4\n")
    && /\nxref\n/.test(text(f.data)) && /\ntrailer\n/.test(text(f.data))
    && text(f.data).trimEnd().endsWith("%%EOF")));
ok("[Vektor] der Fortschritt wird je Blatt gemeldet",
  gemeldet.join(",") === "1/7,2/7,3/7,4/7,5/7,6/7,7/7");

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

/** Die Objekte einer PDF ueber die xref-Tabelle lesen: Woerterbuch und (rohen) Strom. */
function pdfObjekte(bytes) {
  const t = text(bytes);
  const start = +/startxref\s+(\d+)/.exec(t)[1];
  const kopf = /^xref\n0 (\d+)\n/.exec(t.slice(start));
  const objekte = [null];
  for (let i = 1; i < +kopf[1]; i++) {
    const off = +t.slice(start + kopf[0].length + i * 20, start + kopf[0].length + i * 20 + 10);
    const von = t.indexOf("\n", off) + 1, ende = t.indexOf("\n", von);
    const dict = t.slice(von, ende);
    let strom = null;
    if (t.startsWith("stream\n", ende + 1)) {
      const len = +/\/Length (\d+)/.exec(dict)[1];
      strom = bytes.subarray(ende + 8, ende + 8 + len);
      if (!t.startsWith("\nendstream\nendobj\n", ende + 8 + len)) throw new Error("Stromlaenge stimmt nicht: Objekt " + i);
    }
    objekte.push({ nr: i, dict, strom });
  }
  return objekte;
}

const egPdf = dateien[0].data, ogPdf = dateien[1].data;   // Haus A · EG bzw. Haus A · OG
const egObj = pdfObjekte(egPdf);
const egSeiten = egObj.filter((o) => o && /\/Type \/Page /.test(o.dict));
ok("der Seitenbaum nennt genau die Blattzahl des Geschosses",
  /\/Type \/Pages \/Kids \[[^\]]+\] \/Count 3 /.test(text(egPdf))
  && /\/Type \/Pages \/Kids \[[^\]]+\] \/Count 1 /.test(text(ogPdf)) && egSeiten.length === 3);
ok("jede Seite traegt die A3-MediaBox in Punkten (420 × 297 mm)",
  egSeiten.every((o) => o.dict.includes("/MediaBox [0 0 1190.551 841.89]")));
{
  const inhaltVon = (seite) => egObj[+/\/Contents (\d+) 0 R/.exec(seite.dict)[1]];
  ok("[Vektor] jeder Seiteninhalt ist Flate-gepackt und ist entpackt GENAU der gerechnete Inhalt",
    egSeiten.every((o, i) => /^<< \/Filter \/FlateDecode \/Length \d+ >>$/.test(inhaltVon(o).dict)
      && inflateSync(inhaltVon(o).strom).toString("latin1") === PDF.blattPdfInhalt(planEcht.geschosse[0].seiten[i]).inhalt));
  ok("[Vektor] die Seiten sind Vektor: Pfade und Text im Inhalt, KEIN Blattbild",
    egSeiten.every((o) => { const c = inflateSync(inhaltVon(o).strom).toString("latin1");
      return / re f\n/.test(c) && /\) Tj\n/.test(c) && /\/F1 [\d.]+ Tf/.test(c); })
    && !/\/XObject/.test(egSeiten[1].dict) && !/\/XObject/.test(egSeiten[2].dict)
    && (text(egPdf).match(/\/Subtype \/Image/g) || []).length === 1);
  const schrift = egObj.filter((o) => o && /\/Type \/Font /.test(o.dict)).map((o) => o.dict);
  ok("[Vektor] Schrift ist Helvetica/Helvetica-Bold als Standardschrift — WinAnsi, nicht eingebettet",
    schrift.includes("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>")
    && schrift.includes("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>")
    && !/\/FontFile|\/FontDescriptor/.test(text(egPdf))
    && egSeiten.every((o) => /\/Resources << \/Font << \/F1 \d+ 0 R \/F2 \d+ 0 R/.test(o.dict)));
  const zd = egObj.find((o) => o && /\/BaseFont \/ZapfDingbats/.test(o.dict));
  ok("[Vektor] ■ ◆ (ZapfDingbats) bleiben such- und kopierbar (/ToUnicode)",
    !!zd && /\/ToUnicode (\d+) 0 R/.test(zd.dict)
    && text(egObj[+/\/ToUnicode (\d+) 0 R/.exec(zd.dict)[1]].strom).includes("<6E> <25A0>")
    && text(egObj[+/\/ToUnicode (\d+) 0 R/.exec(zd.dict)[1]].strom).includes("<75> <25C6>"));
  const bild = egObj.find((o) => o && /\/Subtype \/Image/.test(o.dict));
  ok("[N-9] der Planhintergrund steht in ORIGINALAUFLOESUNG und unveraendert gepackt in der PDF",
    !!bild && bild.dict.includes("/Width 60 /Height 40 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode"
      + " /DecodeParms << /Predictor 15 /Colors 3 /BitsPerComponent 8 /Columns 60 >>")
    && gleich(bild.strom, HG_PNG.idat)
    && new RegExp(`/XObject << /Im0 ${bild.nr} 0 R >>`).test(egSeiten[0].dict));
  ok("[N-9] die Deckung des Hintergrunds steht als ExtGState an der Lageplanseite (Transparenzgruppe)",
    /\/ExtGState << [^>]*\/GS\d << \/ca 0\.25 \/CA 1 >>/.test(egSeiten[0].dict)
    && egSeiten[0].dict.includes("/Group << /S /Transparency /CS /DeviceRGB >>"));
  const st = dateien[0].seiten;
  ok("[Vektor] jede Datei bringt ihre Blattstatistik mit (Pfade, Texte, Bilder, Striche, Bildweg)",
    st.length === 3 && st[0].art === "lageplan" && st[0].bilder === 1 && st[0].pfade > 10 && st[0].texte > 10
    && st[0].bild_wege[0].weg === "png-durchgereicht" && st[0].bild_wege[0].breite === 60
    && st[0].bild_bytes === HG_PNG.idat.length && st[1].bilder === 0 && st[1].pfade > 50
    && st[1].inhalt_gepackt_bytes < st[1].inhalt_bytes && st[1].strich_min_mm > 0);
}

/** Die Lesezeichen-Titel in Dokumentreihenfolge (UTF-16BE-Hexstrings). */
const titel = (bytes) => [...text(bytes).matchAll(/\/Title <FEFF([0-9A-F]+)>/g)]
  .map((mm) => mm[1].match(/..../g).map((h) => String.fromCharCode(parseInt(h, 16))).join(""));
const tEG = titel(egPdf);
ok("die Seitenreihenfolge steht als Lesezeichen im Dokument: Lageplan, dann die Waende",
  tEG.length === 3 && /Positionsplan/.test(tEG[0]) && /Wand A/.test(tEG[1]) && /Wand B/.test(tEG[2]));
ok("die Lesezeichen tragen die Blatt-Titel der Ausgabemodule",
  tEG[0] === plan.geschosse[0].seiten[0].titel && tEG[1] === plan.geschosse[0].seiten[1].titel);
ok("Umlaute und Anfuehrungszeichen ueberstehen den Titel unbeschadet",
  tEG.every((x) => !/�/.test(x)) && /[„“]|Wand/.test(tEG[1]));
ok("die Lesezeichen sind in Seitenreihenfolge verkettet",
  /\/Outlines/.test(text(egPdf)) && (text(egPdf).match(/\/Next \d+ 0 R/g) || []).length === 2
  && (text(egPdf).match(/\/Prev \d+ 0 R/g) || []).length === 2);

// --- 7b) Determinismus -----------------------------------------------------

const nochmal = await PDF.pdfDateien(
  PDF.blaetterProjekt({ mappe: m, elemente: ELEMENTE, leseEingaben,
    hintergruende: new Map([[gsA_EG, HG_ECHT]]) }));
ok("dieselben Seiten ergeben byteidentische PDFs (kein Datum, keine /ID, kein Zufall)",
  nochmal.length === dateien.length
  && nochmal.every((f, i) => f.name === dateien[i].name
    && Buffer.compare(Buffer.from(f.data), Buffer.from(dateien[i].data)) === 0));

// --- 7c) Fehlerpfade: benennen statt behaupten -----------------------------

ok("ohne Seite gibt es keine PDF, sondern eine Meldung",
  wirft(() => PDF.pdfBytes([]), /Seite/));
ok("eine Seite ohne Seiteninhalt wird benannt abgewiesen",
  wirft(() => PDF.pdfBytes([{ titel: "X", papier_mm: { w: 420, h: 297 } }]), /Seite „X“ liegt kein Seiteninhalt/));
ok("ein nicht darstellbares Blatt bricht den Lauf mit Blattnamen ab",
  await wirftAsync(() => PDF.pdfDateien(planEcht, { melde: (s2) => {
    if (s2.art === "wand") throw new Error("Blatt im Test abgeschaltet"); } }),
  /Wand A.*Blatt im Test abgeschaltet.*nichts heruntergeladen/));
{
  // Ein Blatt mit einem Element, das der Umsetzer nicht kennt: der GANZE Lauf bricht benannt ab.
  const kaputt = { geschosse: [{ name: "Haus K · EG", datei: "k.pdf", seiten: [{ art: "wand", titel: "Blatt K",
    inhalt: '<use href="#x"/>', blatt_mm: { w: 400, h: 277 }, papier_mm: { w: 420, h: 297 }, rand_mm: 10 }] }] };
  ok("ein Blatt mit unbekanntem SVG-Element bricht den Lauf benannt ab — kein stilles Weglassen",
    await wirftAsync(() => PDF.pdfDateien(kaputt), /Haus K · EG.*Blatt K.*Element <use>.*nichts heruntergeladen/)
    && PDF.pdfHinweise(kaputt).length === 0);
  // Ein WebP-Hintergrund ohne Dekodierhilfe (Node): benannt, mit Blatt.
  const webp = new Uint8Array(40);
  webp.set([0x52, 0x49, 0x46, 0x46, 32, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x58, 10, 0, 0, 0,
    0x10, 0, 0, 0, 2, 0, 0, 1, 0, 0]);
  const planWebp = PDF.blaetterProjekt({ mappe: m, elemente: ELEMENTE, leseEingaben,
    hintergruende: new Map([[gsA_EG, { ...HINTERGRUND, url: datenUrl(webp, "image/webp") }]]) });
  ok("ein WebP-Planhintergrund ohne Dekodierhilfe bricht benannt ab; mit Hilfe entsteht die PDF",
    await wirftAsync(() => PDF.pdfDateien(planWebp, { dekodiere: null }), /Positionsplan.*WEBP.*nur im Browser.*nichts heruntergeladen/)
    && (await PDF.pdfDateien(planWebp, { dekodiere: async () => ({ breite: 3, hoehe: 2,
      rgba: new Uint8ClampedArray(24).fill(200) }) }))[0].seiten[0].bild_wege[0].weg === "dekodiert-flate");
}

// --- 8) Der PDF-Schreiber fuer sich ----------------------------------------
{
  const leer = V.inhaltBytes("q\nQ\n");
  const a4 = PDF.pdfBytes([{ titel: "A4-Seite", papier_mm: { w: 297, h: 210 }, inhalt: leer }]);
  ok("A4 quer ergibt die A4-MediaBox; ein ungepackter Inhalt steht ohne Filter",
    /\/MediaBox \[0 0 841\.89 595\.276\]/.test(text(a4)) && xrefStimmt(a4)
    && pdfObjekte(a4).some((o) => o && o.dict === "<< /Length 4 >>" && text(o.strom) === "q\nQ\n"));
  const b16 = await bildVon(pngBau({ breite: 2, hoehe: 2, tiefe: 16, farbtyp: 2, px: (x, y) => [x * 60000, y * 60000, 7] }).bytes);
  const p15 = PDF.pdfBytes([{ titel: "16 Bit", papier_mm: { w: 297, h: 210 }, inhalt: leer,
    bilder: [{ name: "Im0", objekt: b16 }] }]);
  ok("mit einem 16-Bit-Bild wird die PDF 1.5, sonst bleibt sie 1.4",
    text(p15).startsWith("%PDF-1.5\n") && text(a4).startsWith("%PDF-1.4\n") && xrefStimmt(p15));
  const rgba = await bildVon(pngBau({ breite: 3, hoehe: 3, farbtyp: 6, px: (x, y) => [1, 2, 3, x * 100] }).bytes);
  const pm = PDF.pdfBytes([{ titel: "Maske", papier_mm: { w: 297, h: 210 }, inhalt: leer,
    bilder: [{ name: "Im0", objekt: rgba }] }]);
  const om = pdfObjekte(pm);
  const bildM = om.find((o) => o && /\/SMask (\d+) 0 R/.test(o.dict));
  ok("ein Alphakanal steht als /SMask am Bild, die Seite bekommt ihre Transparenzgruppe",
    !!bildM && /\/Subtype \/Image \/Width 3 \/Height 3 \/ColorSpace \/DeviceGray/.test(om[+/\/SMask (\d+) 0 R/.exec(bildM.dict)[1]].dict)
    && /\/Group << \/S \/Transparency/.test(text(pm)) && xrefStimmt(pm));
  ok("eine unbekannte Schrift oder ein Bild ohne Daten wird benannt abgewiesen",
    wirft(() => PDF.pdfBytes([{ titel: "X", papier_mm: { w: 1, h: 1 }, inhalt: leer, schriften: ["F9"] }]), /Schrift „F9“/)
    && wirft(() => PDF.pdfBytes([{ titel: "X", papier_mm: { w: 1, h: 1 }, inhalt: leer,
      bilder: [{ name: "Im0", objekt: { breite: 1, hoehe: 1, woerterbuch: "", strom: new Uint8Array(0) } }] }]), /keine Daten/));
}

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
    !!s1 && s1.inhalt.includes(`BS-Fuge 15 mm F30 · SEMBLA-Wand ${n2}`) && n2 === "Wand_EG-02");
  ok("[D-11] Wand ohne Angabe: keine Wandenden-Gruppe im Blatt",
    !!s2 && !/class="wandenden"/.test(s2.inhalt));
  ok("[D-11] gespeichertes Wandelement bleibt unberuehrt", !("anschluss_enden" in we1));
}

// --- Dateiarten und Dateinamen des Exports (Felix Bauroth 08.12.2026) ------------
// Drei kombinierbare Arten (Sammelmappe je Geschoss, Wandmontageplan je Wand, Positionsplan
// je Geschoss), alle flach im Ordner `JJMMTT-<Projektkuerzel>/`; `_DB` nur bei einem
// Durchbruch (nicht Tuer/Fenster). Darstellung des Positionsplans aus dem gemerkten Stand.
{
  let k = MAPPE.leereMappe("Haus am See", { gebaeude: "Haus", geschoss: "Erdgeschoss", hoehe_mm: 2600 });
  const gs = k.gebaeude[0].geschosse[0].id;
  const og = MAPPE.fuegeGeschossHinzu(k, k.gebaeude[0].id, "OG", 2600);
  k = og.mappe;
  k = MAPPE.setzeGeschossKuerzel(k, gs, "EG");
  for (const [id, y] of [["e-1", 62.5], ["e-2", 1062.5], ["e-3", 2062.5]]) {
    k = MAPPE.setzeWand(k, gs, { id, lage: { start_mm: { x: 0, y }, richtung: "x", laenge_grid: 16 } });
  }
  const el = [
    { id: "e-1", name: "x", wandelement: buildWall("x", 2000, 2600, []) },
    // Tuer: KEIN Durchbruch
    { id: "e-2", name: "x", wandelement: buildWall("x", 2000, 2600, [new Opening(6, 12, 0, 10, "tuer")]) },
    // Durchbruch aus Modul 1
    { id: "e-3", name: "x", wandelement: buildWall("x", 2000, 2600, [new Opening(6, 8, 4, 6, "durchbruch")]) },
  ];
  const plan = PDF.blaetterProjekt({ mappe: k, elemente: el, leseEingaben });
  ok("Export: Wandnamen zweistellig (Wand_EG-01 … Wand_EG-03)",
    MAPPE.alleWaende(k).map((e) => e.wand.name).join(",") === "Wand_EG-01,Wand_EG-02,Wand_EG-03");
  ok("Export: Projektkuerzel faellt ohne Eintrag auf den Projektnamen mit „-“ zurueck",
    plan.projektKuerzel === "Haus-am-See" && MAPPE.projektKuerzel(k) === "Haus-am-See");
  ok("Export: das Datum ist JJMMTT in Ortszeit",
    PDF.exportDatum(new Date(2026, 11, 8, 23, 59)) === "261208"
    && PDF.exportDatum(new Date(2027, 0, 3, 0, 1)) === "270103");

  const alle = PDF.exportDateien(plan, { sammel: true, wand: true, positionsplan: true, datum: "261208" });
  const pfade = alle.dateien.map((d) => d.pfad);
  ok("Export: alle Dateien flach im Ordner JJMMTT-<Projektkuerzel>/",
    alle.ordner === "261208-Haus-am-See" && pfade.every((x) => /^261208-Haus-am-See\/[^/]+\.pdf$/.test(x)));
  ok("Export: Sammelmappe, Positionsplan und Wandmontageplaene mit den vereinbarten Namen",
    pfade.join("|") === [
      "261208-Haus-am-See/261208-Haus-am-See_EG.pdf",
      "261208-Haus-am-See/261208-Positionsplan_EG.pdf",
      "261208-Haus-am-See/261208-Wand_EG-01.pdf",
      "261208-Haus-am-See/261208-Wand_EG-02.pdf",
      "261208-Haus-am-See/261208-Wand_EG-03_DB.pdf",
      "261208-Haus-am-See/261208-Haus-am-See_OG.pdf",
      "261208-Haus-am-See/261208-Positionsplan_OG.pdf",
    ].join("|"));
  ok("Export: _DB nur bei Durchbruch — eine Tuer zaehlt nicht",
    pfade.filter((x) => /_DB\.pdf$/.test(x)).length === 1 && pfade.some((x) => /Wand_EG-02\.pdf$/.test(x)));
  const sammelEG = alle.dateien.find((d) => d.art === "sammel");
  ok("Export: die Sammelmappe traegt Positionsplan + alle Wandmontageplaene (dieselben Blaetter)",
    sammelEG.seiten.length === 4 && sammelEG.seiten[0].art === "lageplan"
    && sammelEG.seiten[0] === alle.dateien.find((d) => d.art === "positionsplan").seiten[0]
    && sammelEG.seiten[3] === alle.dateien.find((d) => /_DB/.test(d.datei)).seiten[0]);
  ok("Export: die Arten sind einzeln waehlbar",
    PDF.exportDateien(plan, { wand: true, datum: "261208" }).dateien.every((d) => d.art === "wand")
    && PDF.exportDateien(plan, { wand: true, datum: "261208" }).dateien.length === 3
    && PDF.exportDateien(plan, { positionsplan: true, datum: "261208" }).dateien.length === 2
    && PDF.exportDateien(plan, { datum: "261208" }).dateien.length === 0);

  // Projektkuerzel gesetzt; unzulaessige Zeichen werden gesaeubert.
  const kK = MAPPE.setzeProjektKuerzel(k, "  HaS/2 ");
  const planK = PDF.blaetterProjekt({ mappe: kK, elemente: el, leseEingaben });
  const dK = PDF.exportDateien(planK, { sammel: true, datum: "261208" });
  ok("Export: gesetztes Projektkuerzel, Dateiname ohne unzulaessige Zeichen",
    MAPPE.normMappe(kK).projekt.kuerzel === "HaS/2"
    && dK.ordner === "261208-HaS_2" && dK.dateien[0].datei === "261208-HaS_2_EG.pdf");
  ok("Projektkuerzel: leer hebt es auf; Mappen ohne Kuerzel bleiben ohne Feld",
    !("kuerzel" in MAPPE.normMappe(MAPPE.setzeProjektKuerzel(kK, "")).projekt)
    && !("kuerzel" in MAPPE.normMappe(k).projekt)
    && MAPPE.normMappe(JSON.parse(JSON.stringify(MAPPE.mappeObjekt(kK)))).projekt.kuerzel === "HaS/2");

  // Darstellung des Positionsplans: der gemerkte Stand geht in das Blatt.
  const ohneMasse = PDF.blaetterProjekt({ mappe: k, elemente: el, leseEingaben,
    darstellung: { format: "a4", masse: false, autoMasse: false, decken: false, kennzeichnung: true,
      raster: false, wasserzeichen: true, transparenz: 75 } });
  const lpA4 = ohneMasse.geschosse[0].seiten[0];
  ok("Export: die gemerkte Darstellung gilt fuer den Positionsplan (Format, Wasserzeichen)",
    lpA4.format === "a4" && plan.geschosse[0].seiten[0].format === "a3"
    && lpA4.inhalt !== plan.geschosse[0].seiten[0].inhalt);

  // Namenskollision (gleiches Geschosskuerzel in zwei Gebaeuden): alle Betroffenen eindeutig.
  const kol = PDF.exportDateien({ projektKuerzel: "P", geschosse: [
    { id: "g1", name: "A · EG", kuerzel: "EG", seiten: [{ art: "lageplan" }] },
    { id: "g2", name: "B · EG", kuerzel: "EG", seiten: [{ art: "lageplan" }] }] },
    { positionsplan: true, datum: "261208" });
  ok("Export: gleiche Namen werden fuer ALLE Betroffenen eindeutig gemacht",
    kol.dateien.map((d) => d.datei).join(",") === "261208-Positionsplan_EG__g1.pdf,261208-Positionsplan_EG__g2.pdf");

  // pdfDateien schreibt die Dateiliste (eine PDF je Eintrag).
  const geschrieben = await PDF.pdfDateien({ dateien: alle.dateien });
  ok("Export: pdfDateien schreibt je Eintrag eine PDF mit der richtigen Seitenzahl",
    geschrieben.length === 7 && geschrieben.map((g) => g.name).join(",") === alle.dateien.map((d) => d.datei).join(",")
    && geschrieben[0].seiten.length === 4 && geschrieben[2].seiten.length === 1
    && /^%PDF-1\./.test(Buffer.from(geschrieben[0].data).toString("latin1")));
}

// --- Natuerliche Folge der Wandmontageplaene (Felix Bauroth 08.12.2026) --------------
// Ab 100 dreistellig: „Wand_EG-99“ steht VOR „Wand_EG-100“ — in der Sammelmappe wie im
// Rest der Suite (`MAPPE.natVergleich`, dieselbe Funktion wie die Wandauswahl der Navbar).
{
  let n = MAPPE.leereMappe("Nat", { gebaeude: "Haus", geschoss: "EG", hoehe_mm: 2600 });
  const gs = n.gebaeude[0].geschosse[0].id;
  n = MAPPE.setzeGeschossKuerzel(n, gs, "EG");
  for (const [id, y] of [["n-100", 62.5], ["n-99", 1062.5], ["n-7", 2062.5]]) {
    n = MAPPE.setzeWand(n, gs, { id, lage: { start_mm: { x: 0, y }, richtung: "x", laenge_grid: 16 } });
  }
  const roh = JSON.parse(JSON.stringify(n));
  const nr = { "n-100": 100, "n-99": 99, "n-7": 7 };
  roh.gebaeude[0].geschosse[0].waende.forEach((w) => { w.nr = nr[w.id]; });
  roh.gebaeude[0].wand_nr_max = 100;
  n = MAPPE.normMappe(roh);
  const el = Object.keys(nr).map((id) => ({ id, name: "x", wandelement: buildWall("x", 2000, 2600, []) }));
  const b = PDF.blaetterFuerGeschoss({ mappe: n, geschossId: gs, elemente: el, leseEingaben });
  ok("natuerliche Folge: Wand_EG-07, Wand_EG-99, Wand_EG-100",
    b.seiten.filter((x) => x.art === "wand").map((x) => x.wand.name).join(",") === "Wand_EG-07,Wand_EG-99,Wand_EG-100");
  ok("natVergleich: Zahl als Zahl, Fuehrungsnull egal",
    MAPPE.natVergleich("Wand_EG-99", "Wand_EG-100") < 0 && MAPPE.natVergleich("Wand_EG-03", "Wand_EG-3") > 0
    && MAPPE.natVergleich("Wand_EG-10", "Wand_EG-02") > 0);
  // Ohne gemerkten Stand: die gemeinsamen Standards (75 %, automatische Masse an, Decken an).
  const s0 = LP.standardOptionen();
  ok("Positionsplan ohne Angabe = gemeinsame Standards (eine Quelle mit Modul 9)",
    JSON.stringify(s0) === JSON.stringify({ ...(await import("../../docs/shared/storage.js")).POSITIONSPLAN_DARSTELLUNG_STANDARD })
    && s0.transparenz === 75 && s0.masse === false && s0.autoMasse === true && s0.decken === true
    && LP.TRANSPARENZ_STANDARD === 75);
}

// --- Bericht ---------------------------------------------------------------
let fail = 0;
for (const [n, c] of checks) { console.log((c ? "  ok  " : "FAIL  ") + n); if (!c) fail++; }
console.log(`\n${checks.length - fail}/${checks.length} ok`);
process.exit(fail ? 1 : 0);
