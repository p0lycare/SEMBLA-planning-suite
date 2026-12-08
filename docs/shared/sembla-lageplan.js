// @ts-check
/**
 * SEMBLA Lageplan — technische Draufsicht eines Geschosses als Planblatt
 * (Modul 9, Kapitel 16.11, [N-1] … [N-9]).
 *
 * Erzeugt aus den KANONISCHEN Daten — Projektmappe (Struktur, Lage, Bemassungen),
 * Wandspeicher (Hoehe, Wandtyp, Brandschutzklassifikation) und dem deterministischen
 * Constraint-Loeser — das
 * masstabsgetreue Lageplanblatt: Draufsicht aller zugeordneten und gueltig
 * verorteten Waende, vorhandene treibende Bemassungen, Legende, Wandkennzeichnung
 * (aussenliegende Nummernblasen mit Fuehrungslinie, #73) und Schriftfeld. Die
 * Vollstaendigkeit wird weiter abgeleitet ([N-7]) und im Schriftfeld-Feld „Stand"
 * ausgewiesen; einen eigenen Meldungsblock traegt das Blatt seit #73 nicht mehr —
 * [N-7] ist Aussagewahrheit, keine Darstellungspflicht.
 *
 * Abgrenzung — was dieses Modul ausdruecklich NICHT ist:
 *   * **keine Bearbeitung.** Der Layout-Editor (`geschossplan.html`) bleibt der
 *     einzige Ort, an dem Lage und Bemassungen entstehen ([N-1]); die
 *     Brandschutzklassifikation gehoert allein Modul 1 (#79). Hier wird nur
 *     gelesen: es gibt keine Schreibfunktion, keinen Speicherzugriff, keinen
 *     zweiten Verortungsweg. Aus `storage.js` kommt AUSSCHLIESSLICH der reine
 *     Normalisierer `normBrandklasse` — die eine kanonische Stelle, an der die
 *     Werte F0/F30 und der Standard F0 definiert sind. Eine zweite Werteliste
 *     hier waere genau die Drift, die das verhindert; ein Speicherzugriff
 *     entsteht dadurch nicht.
 *   * **keine eigene Wandgeometrie.** Rechtecke, Bezuege und Masse kommen aus
 *     `sembla-constraints.js` und `sembla-massbild.js` — demselben Baustein, mit
 *     dem der Editor zeichnet ([N-5]). Eine nachgebaute zweite Zeichenrechnung
 *     waere genau die Drift, die das verhindert.
 *   * **keine eigene Bewertung von Kollision und Verzahnung.** Beides trennt
 *     `pruefeGeschoss` in EINEM Durchgang ([K-13] samt der Verzahnungsausnahme aus
 *     #83/[G-10]); dieses Modul reicht die Verzahnungsbereiche der uebergebenen
 *     Wandelemente nur durch und BENENNT das Ergebnis. Es rechnet keine
 *     Ueberlappung nach und lockert keine Regel.
 *   * **keine zweite Lagehaltung.** Jede Ausgabe entsteht frisch aus
 *     (Mappe, Geschoss, Loeserergebnis) ([N-3]); wo Masse bestimmen, ist das
 *     Loesungsergebnis maszgebend und nicht die gespeicherte Rohposition ([N-4]).
 *   * **keine Bildauswertung.** Der Geschossplan liegt seit #80 als HINTERGRUND unter
 *     der Zeichnung ([N-9]) — aber er bleibt, was [L-9] sagt: keine Datenquelle. Aus
 *     dem Bild wird nichts abgeleitet; uebergeben wird ein fertiger Rahmen in
 *     WELT-MILLIMETERN samt Bilddaten, gerechnet hat ihn `planRahmenMm()` in
 *     `sembla-plan.js` aus dem GESPEICHERTEN Massstab und Versatz. Dieses Modul
 *     kennt weder Bildspeicher noch Pixel und rechnet keinen Massstab nach.
 *   * **kein IFC/BIM, keine Planerkennung, keine Mengen-/Kostenrechnung.**
 *   * **keine eigene Rechnung der automatischen Masse** (02.12.2026): Ketten, Durchbrueche
 *     und Anschlussfugen-Enden kommen aus `sembla-automass.js` — demselben Baustein, aus dem
 *     der Geschossplan rechnet. Hier wird nur in Papier-mm platziert (Option `autoMasse`).
 *
 * Massstab: `waehleMasstab()` waehlt aus der Bauzeichnungsreihe den GROESSTEN
 * Massstab, bei dem das Geschoss ins nutzbare Zeichenfeld passt. Das SVG traegt
 * `width`/`height` in Papier-mm, ist also im Druck masstabsgetreu. Passt das
 * Geschoss selbst bei 1:500 nicht, bleibt es bei 1:500 und das Blatt sagt
 * sichtbar, dass es zu gross ist — es wird weder beschnitten noch gekachelt
 * und nie ein Massstab ausserhalb der Reihe erfunden ([N-8]).
 *
 * Rein und DOM-frei (Rueckgabe sind SVG-/HTML-Zeichenketten). Eigene Datei nach
 * shared-Regel a+b: genutzt von Modul 9 (Vorschau) UND von dessen Export — beide
 * Wege laufen durch `blattHtml()`/`lageplanSvg()`, es gibt also nur EINE
 * Zeichenableitung (Muss 9). Eigene Tests: `tests/module/test-lageplan.mjs`.
 *
 * Einheiten: Wand- und Lagemasse mm, Zeichenkoordinaten Papier-mm.
 */

import {
  ACHSEN, BREITE_MM, FARBEN, GRID_MM, HALB_BREITE_MM, SEITEN,
  normLage, lageFehler, laengeMm, wandRechteck, wandSeiten, pruefeGeschoss, zustand,
  ursprungPunkt,
  // [A-33] Geteilter Spannpunkt an der Verzahnung — dieselbe Zuordnung wie in den Wandausgaben.
  geteilteSpannpunkte,
  // R03: benannter Grund, warum eine geplante Verzahnung die Ueberlagerung nicht trifft.
  passtNichtText,
  // R03 Teil 4: ueberlagerte Bodenbleche als benannter Fehler — derselbe Wortlaut wie im Geschossplan.
  bodenblechFehler, bodenblechFehlerText,
  // Startlage der Verzahnung (L1/L2, 30.11.2026): dieselbe Ableitung wie im Geschossplan.
  startlagenKuerzel, startlageTextLage,
} from "./sembla-constraints.js";
import { massKontext, massGeometrie, massTextLayout, massAnker, massPfad } from "./sembla-massbild.js";
import { findeGeschoss, kopfdaten as mappeKopfdaten, laengenAbgleich, normBlase, PLANLAENGE_KNOPF, wandNrText } from "./sembla-projektmappe.js";
// #79: NUR der reine Normalisierer der Brandschutzklassifikation (F0/F30, Standard
// F0) — kein Speicherzugriff, keine Lese- oder Schreibfunktion. Er liegt kanonisch in
// storage.js, weil Modul 1 (Schreibweg) und der Geschosseditor dieselbe Stelle nutzen.
import { normBrandklasse } from "./storage.js";
// [G-21] Fehler am T-Anschluss: derselbe Wortlaut wie in Modul 1 und im Geschossplan.
import { tAnschlussFehler, tAnschlussFehlerText } from "./sembla-pruefhinweise.js";
// Automatische Masse, Durchbrueche und Anschlussfugen-Enden (Felix Bauroth 02.12.2026): die
// EINE Ableitung, die auch der Geschossplan zeichnet — hier wird davon nichts nachgerechnet.
import {
  autoKetten, kettenZeilen, autoMassText, durchbruecheVon, durchbruchLaengs, durchbruchTitel,
  fugenEnden, ANSCHLUSSFUGE, ANSCHLUSSFUGE_MM, DECKENANSCHLUSS_PLAN, deckenanschlussOrt,
} from "./sembla-automass.js";
// Deckenanschluesse (Felix Bauroth 07.12.2026): GENAU die Punkte, die Modul 1 fuer die Wand
// zeichnet (gespeichertes Wandelement samt [A-33]-Sicht) — dieselbe Funktion wie im Geschossplan.
import { deckenanschlussPunkte } from "./sembla-wandanlage.js";
// Kennfarbe der Oeffnungen — EINE Quelle fuer alle Module (Felix 07.12.2026).
import { OEFFNUNG_FARBE } from "./sembla-oeffnung.js";

// ------------------------------------------------------------ Blatt & Masstab

/**
 * Massstabsreihe des Bauzeichnens fuer Grundrisse/Lageplaene. Bewusst NICHT die
 * Reihe der Wandabwicklung (Modul 7): ein Geschoss ist um Groessenordnungen
 * groesser als eine einzelne Wand, 1:5 … 1:20 waeren dort nie erreichbar.
 */
export const MASSSTAEBE = [50, 100, 200, 250, 500];

/**
 * Blattformate (quer). `papier_mm` = reales Papiermass, `rand_mm` = Druckrand
 * (`@page margin`), `feld_mm` = nutzbares Zeichenfeld nach Abzug von Rand,
 * Seitenspalte (Legende/Tabelle/Meldungen) und Schriftfeld.
 *
 * Die druckbare Innenflaeche steht seit #89 NICHT mehr als eigenes Feld daneben
 * (frueher `druckhoehe_mm`), sondern wird ueber `blattInnen()` aus Papiermass und
 * Rand gerechnet: sonst gaebe es zwei Wahrheiten fuer dieselbe Groesse — und genau
 * daran sind Vorschau und Ausdruck auseinandergelaufen. Die Zahlen sind dieselben
 * geblieben (A3 277 mm, A4 194 mm Innenhoehe), sie werden nur nicht mehr gepflegt.
 */
export const BLATT = {
  a3: { label: "A3 quer", seite: "A3 landscape", papier_mm: { w: 420, h: 297 }, rand_mm: 10, feld_mm: { w: 345, h: 200 } },
  a4: { label: "A4 quer", seite: "A4 landscape", papier_mm: { w: 297, h: 210 }, rand_mm: 8, feld_mm: { w: 195, h: 135 } },
};

/** @type {ReadonlyArray<'a3'|'a4'>} */
export const FORMATE = ["a3", "a4"];

/**
 * Druckbare Innenflaeche des Blattes in Papier-mm (Papiermass abzueglich Rand) —
 * die kanonische Blattgeometrie fuer Bildschirm UND Druck (#89).
 *
 * `LAGEPLAN_CSS` gibt `.lpsheet` genau dieses Mass; damit ist das Blatt in der
 * Vorschau dieselbe Box wie auf dem Papier, und die Pixelmasse im Blattinneren
 * (Seitenspalte, Raender, Schriftgroessen) stehen in beiden Medien zu derselben
 * Bezugsbreite. Der Bildschirm skaliert das fertige Blatt nur noch gleichmaessig.
 *
 * Ausdruecklich UNBERUEHRT bleibt `feld_mm`: das nutzbare Zeichenfeld ist eine
 * eigene, kleinere Groesse (Blatt abzueglich Seitenspalte und Schriftfeld) und
 * darf nicht aus dem Papiermass abgeleitet werden — an ihm haengen
 * `waehleMasstab()`, `benoetigt` und die Aussage nach [N-8].
 * @param {'a3'|'a4'} [format] @returns {{w:number,h:number}}
 */
export function blattInnen(format = "a3") {
  const b = BLATT[FORMATE.includes(/** @type {any} */ (format)) ? format : "a3"];
  return { w: b.papier_mm.w - 2 * b.rand_mm, h: b.papier_mm.h - 2 * b.rand_mm };
}

/** Zeichnungsrand (Papier-mm) fuer Wandnamen und Massbeschriftung. */
export const PAD_MM = 10;

/** Vom Zeichenfeld durch den Rand belegte Papier-mm. */
const RAND_X = 2 * PAD_MM, RAND_Y = 2 * PAD_MM;

/**
 * Blickfeld, wenn im Geschoss keine einzige Wand verortet ist: 10 m im Quadrat um
 * den Geschossursprung. Das ist eine ANSICHT, keine erfundene Geometrie — gezeichnet
 * wird nichts, und der leere Stand wird als solcher gemeldet ([N-7]).
 */
const LEER_FELD_MM = 10000;

/** Papier-mm, um die die Massbeschriftung ueber ihrer Masslinie steht (02.12.2026: mit der
 * kleineren Schrift von 1,6 auf 1,1 mm, Nacharbeit 02.12.2026 auf 0,55 mm mitgezogen). */
const MASSTEXT_MM = 0.55;

/**
 * Schriftgroesse der Masszahl in Papier-mm. Sie steht als Konstante da, weil sie an
 * ZWEI Stellen gebraucht wird: in der gezeichneten Zahl und in der Huellflaeche, mit
 * der die Nummernblase ihr ausweicht (#59). Zwei Literale liefen auseinander.
 * Felix Bauroth 02.12.2026 (Lesbarkeit Lageplan-Export): 2,0 -> 1,4 mm; nach Sichtung des
 * Live-Exports (Nacharbeit 02.12.2026) 1,4 -> 0,7 mm.
 */
const MASSTEXT_FS_MM = 0.7;

/**
 * Ausweichen der Masszahlen untereinander (Felix Bauroth 02.12.2026), Papier-mm: Spalt zwischen
 * zwei Beschriftungen, Hoechstzahl der Schritte laengs der Masslinie je Seite und quer dazu.
 * Erst laengs (die Zahl bleibt auf ihrer Linie), dann quer nach aussen — wie die Nummernblasen
 * (#59). Eine verschobene Zahl bekommt eine duenne Fuehrungslinie zu ihrer Masslinie.
 */
const TEXT_SPALT_MM = 0.15;
/** Luft laengs der Schrift beim Pruefen (Papier-mm je Seite) — die Zeichenbreite ist nur geschaetzt. */
const TEXT_LUFT_MM = 0.2;
const TEXT_LAENGS_SCHRITTE = 3;
const TEXT_QUER_SCHRITTE = 40;

/**
 * Geschaetzte Zeichenbreite als Anteil der Schriftgroesse. DOM-frei gibt es keine
 * Textmetrik; derselbe Faktor liegt schon dem Zeilenumbruch der SVG-Datei zugrunde.
 * Bewusst eher grosszuegig — eine zu breit angenommene Zahl laesst die Blase einen
 * Schritt weiter ausweichen, eine zu schmale liesse sie auf der Zahl liegen.
 */
const ZEICHEN_BREITE = 0.5;

/**
 * Zeichenbreite der Masszahlen und Durchbruch-Texte (Anteil der Schriftgroesse, Nacharbeit
 * 02.12.2026). Ziffern sind in den ueblichen Serifenlosen ~0,6 em breit; mit 0,5 lagen
 * benachbarte Zahlen bei der kleinen Schrift aneinander („125625“). Die Nummernblase behaelt
 * `ZEICHEN_BREITE`.
 */
const ZIFFER_BREITE = 0.62;

/**
 * Mindest-Strichbreiten in Papier-mm (Nacharbeit 02.12.2026, Felix Bauroth): keine Haarlinien —
 * je nach PDF-Betrachter verschwinden sie oder werden aufgedickt. Mass-, Hilfs-, Fuehrungs- und
 * Rasterlinien `LINIE_MM`. Kein `vector-effect` — jede Breite ist eine echte Papierbreite und
 * skaliert mit dem Blatt.
 */
//
// Dritte Runde (Felix Bauroth 03.12.2026): ALLE Linien des Blattes sind gefuellte Flaechen
// (`_linienPfad`), keine Striche mehr. Grund: Felix sah Mass- und Durchbruchlinien in Acrobat
// und PDF-XChange als 1-px-Haarlinien, waehrend gefuellte Flaechen richtig breit waren — der
// Betrachter (bzw. der Druckweg) behandelt Strichbreiten anders als Flaechen. Eine Flaeche hat
// keine Linienbreite, die ein Viewer verstellen koennte. `LINIE_MM` ist die Breite der Mass-,
// Hilfs-, Fuehrungs-, Raster- und Durchbruchlinien.
//
// Vierte Runde (Felix Bauroth 03.12.2026, nach Test von 2c44023): „Viel besser“, die
// Bemassungslinien aber etwa halb so breit — 0,15 -> 0,075 mm. Dieselbe Konstante traegt
// Raster, Ursprungskreuz, Durchbruch-Umriss/-Kreuz, Fuehrungslinie und Ring der Nummernblase;
// alle gehen mit, damit keine dieser Linien neben den Massen dick wirkt. Weiter Flaechen.
const LINIE_MM = 0.075;
/**
 * Wandbezogene Breiten (dritte Runde, 03.12.2026): Kante, Cluster-Mittellinie, Fuge und
 * Umriss folgen der Wanddicke AUF DEM PAPIER (`BREITE_MM / masstab`) — wie im Geschossplan,
 * wo die Kennfarben-Kanten schmal innerhalb der Wand liegen. Je ein Anteil der Wanddicke,
 * begrenzt auf [`WAND_LINIE_MIN_MM`, max]. 1:100 (Wand 1,25 mm): Kante ~0,14, Mittellinie
 * ~0,13, Umriss 0,1; 1:50 (2,5 mm): Kante 0,25, Mittellinie 0,25, Umriss 0,15.
 */
const WAND_LINIE_MIN_MM = 0.1;
const KANTE_ANTEIL = 0.11, KANTE_MAX_MM = 0.25;
const VERZ_ANTEIL = 0.10, VERZ_MAX_MM = 0.25;
const UMRISS_ANTEIL = 0.06, UMRISS_MAX_MM = 0.15;
const MITTEL_ANTEIL = 0.06, MITTEL_MAX_MM = 0.13;
/**
 * Strich des Deckenanschluss-Kreuzes als Vielfaches des Wandumrisses (Felix 07.12.2026) — aus
 * der gemeinsamen Konstante `DECKENANSCHLUSS_PLAN.strich_anteil` (Anteil der Wanddicke, 08.12.),
 * die auch der Geschossplan benutzt: 0,096 / 0,06 = 1,6.
 */
const DECKEN_FAKTOR = DECKENANSCHLUSS_PLAN.strich_anteil / UMRISS_ANTEIL;
/** Anteil der Wanddicke auf dem Papier, begrenzt. @param {number} dicke @param {number} anteil @param {number} max */
const _wandBreite = (dicke, anteil, max) => Math.min(max, Math.max(WAND_LINIE_MIN_MM, anteil * dicke));

/** Halbe Strichbreite der Masslinien (Papier-mm) fuer die Ueberdeckungspruefung. */
const MASS_LINIE_HALB_MM = 0.16;

/**
 * Nummernblase der Wandkennzeichnung (#73), beide Werte in PAPIER-mm: Radius der
 * Blase und Abstand ihres Mittelpunkts von der Wandkante. Papier-mm statt Welt-mm,
 * damit die Blase in jedem Massstab gleich gross und lesbar bleibt; die Summe liegt
 * bewusst unter PAD_MM — die Blase steht damit immer im Zeichnungsrand des Blattes
 * und veraendert weder `ausdehnung()` noch den gewaehlten Massstab.
 */
// Dritte Runde (Felix 03.12.2026): Blase 50 % kleiner — Radius, Schrift und Abstand halbiert.
const MARKER_R_MM = 1.05;
const MARKER_ABSTAND_MM = 2.25;

/** Schriftgroesse der Nummer in der Blase (Papier-mm) — gezeichnet UND geprueft. */
const MARKER_FS_MM = 1.05;

/**
 * Schrittweite des Ausweichens (#59) in Papier-mm: ein Blasendurchmesser plus ein
 * schmaler Spalt. Kleiner waere ein Schleichweg (viele Schritte, bis es reicht),
 * groesser risse die Blase unnoetig weit von ihrer Wand weg.
 */
const MARKER_SCHRITT_MM = 2 * MARKER_R_MM + 0.2;

/**
 * Darstellungsschluessel des Blattes. `fehler` uebernimmt bewusst die Fehlerfarbe
 * des Editors ([K-8]): eine an Widerspruch oder Kollision beteiligte Wand ist auch
 * im ausgedruckten Plan als solche erkennbar.
 */
export const FARBE = {
  wand: "#d7dbe0", wand_rand: "#13202e", mittellinie: "#7c838c",
  fehler: FARBEN.fehler, frei: "#5b6673",
  mass: "#33415c", text: "#1c2430", raster: "#c9d2dc", ursprung: "#33415c",
  // Automatische Masskette und Durchbruch (02.12.2026) — dieselben Farben wie im Geschossplan.
  // Durchbruch: Umriss, Beschriftung und Breitenmass heben sich von den schwarzen Wandmassen und
  // den blauen Fugenmassen ab — seit 07.12.2026 im Tuerkis aller Oeffnungen (vorher Magenta,
  // Felix: einheitlich in allen Modulen und Plaenen).
  auto: "#1a1a1a", durchbruch: OEFFNUNG_FARBE,
};

/**
 * Automatische Masse im Blatt (Felix Bauroth 02.12.2026), alle Werte in PAPIER-mm. Die Ketten
 * stehen in festem Papierabstand von der Wandkante — wie die Nummernblase, damit sie in jedem
 * Massstab lesbar bleiben; Zeile 2 (Gesamtmass) im doppelten Abstand. Die Summe bleibt unter
 * `PAD_MM`: Ausdehnung und Massstab bleiben deshalb unberuehrt (wie bei der Blase, #73).
 */
// Nacharbeit 02.12.2026: mit der halbierten Schrift (0,7 mm) halbiert.
const AUTO_ZEILE_MM = 1.3;
const AUTO_FS_MM = MASSTEXT_FS_MM;
const AUTO_TEXT_MM = 0.25;
const AUTO_TICK_MM = 0.35;
/** Laengsversatz der Zahl eines Fugenabschnitts nach aussen — 7,5 mm passen nicht dazwischen. */
const AUTO_FUGE_RAUS_MM = 1;

/**
 * Anschlussfuge am Wandende (Papier-mm, 02.12.2026): GEFUELLTES Rechteck quer ueber die Wanddicke
 * direkt vor der Stirnkante — eine Flaeche fester Papierbreite statt einer Linie, damit sie in
 * jedem PDF-Betrachter gleich sichtbar ist (duenne Striche werden je nach Viewer verschluckt).
 * Nacharbeit 02.12.2026 (Felix): schmal (0,35 mm), Stoss- und Brandschutzfuge GLEICH breit —
 * unterschieden nur ueber die Farbe —, Laenge genau die Wanddicke (kein Ueberstand).
 */
// Dritte Runde (Felix 03.12.2026): KEIN Abstand mehr — die Flaeche liegt buendig an der
// Stirnseite (aussen, die Fuge gehoert vor die Wand), so breit wie die Kennfarben-Kante
// (`_wandBreite(…, KANTE_ANTEIL, KANTE_MAX_MM)`), so lang wie die Wanddicke.

/** Textblock eines Durchbruchs (Papier-mm): Schriftgroesse, Zeilenabstand, Abstand zur Wand.
 * Nacharbeit 02.12.2026: 1,2 -> 0,6 mm Schrift, Zeilen- und Wandabstand mitgezogen. */
const DB_FS_MM = 0.6;
const DB_ZEILE_MM = 0.75;
const DB_ABSTAND_MM = 0.5;
/** Spalt zwischen zwei gestaffelten Textbloecken (laengs bzw. quer), Papier-mm. */
const DB_SPALT_MM = 0.2;

/**
 * Brandschutzklassifikation im Blatt (#79) — Darstellung, sonst nichts. Die
 * Klassifikation ist eine reine PLANUNGSKENNZEICHNUNG: aus ihr wird kein Nachweis,
 * keine Freigabe und keine Materialregel abgeleitet, und sie veraendert weder
 * Wandgeometrie noch Massstab, Bemassung oder Vollstaendigkeit.
 *
 * Getragen wird die Unterscheidung im Blatt von `schraffur` — einem Merkmal OHNE
 * jede Farbe, das der Schwarz-Weiss-Ausdruck zeigt: F30 traegt das Schraffurmuster
 * ueber der Wandflaeche (die gelaeufige Bauzeichnungskonvention), F0 bleibt bewusst
 * OHNE Schraffur und damit darstellungsgleich zum Blatt vor #79. Erklaert wird
 * beides IN WORTEN in der Legende (`merkmal`) — dort steht der Schluessel einmal,
 * statt an jeder Wand.
 *
 * Der frueher zusaetzlich an jede Wand gesetzte Kurztext „F0"/„F30" ist mit #89
 * ersatzlos ENTFALLEN: bei mehreren Waenden je Geschoss stand er neben Nummernblase,
 * V/R-Buchstaben und Massziffern und machte das Blatt unlesbar. `kuerzel` bleibt
 * deshalb, wird aber nur noch von der Legende gesetzt. Eine F0-Wand bekommt im Plan
 * gar keinen Brandschutzknoten mehr — genau wie das Schraffurmuster nur entsteht,
 * wenn es gebraucht wird.
 *
 * `farbe` kommt nur additiv dazu und ist bewusst keine der Zustandsfarben ([K-8])
 * und keine der V/R-Farben (#84).
 */
export const BRANDKLASSE = Object.freeze({
  F0: Object.freeze({ kuerzel: "F0", name: "ohne Brandschutzklassifikation",
    merkmal: "ohne Schraffur", farbe: "#5b6673", schraffur: false }),
  F30: Object.freeze({ kuerzel: "F30", name: "Brandschutzklassifikation F30",
    merkmal: "diagonal schraffiert", farbe: "#0b7285", schraffur: true }),
});

/**
 * Linienabstand (Papier-mm, senkrecht zu den Linien gemessen) der F30-Schraffur.
 *
 * Vierte Runde (Felix 03.12.2026): die Schraffur war ein SVG-`<pattern>` und kam im
 * Browserdruck (Vektor-PDF) VERPIXELT an — Chrome rastert Musterfuellungen. Sie ist jetzt echte
 * Vektorgeometrie: jede Schraffurlinie ist ein gefuelltes Polygon, rechnerisch auf die
 * Wandflaeche zugeschnitten (`_schraffurPfad`), kein Muster, kein Clip, keine Transparenz.
 * Lage, Abstand und Winkel wie das alte Muster (`patternTransform="rotate(45)"` im
 * Blattursprung, Linien `x + y = konst.`); die Breite folgt der Wanddicke wie der Umriss.
 */
const SCHRAFFUR_MM = 0.9;

/**
 * Zulaessige Wandverzahnung im Blatt (#83) — Darstellung, sonst nichts.
 *
 * Zwei rechtwinklig aneinanderstossende Waende duerfen sich an wechselseitig
 * passenden Verzahnungsbereichen ueberlagern; das ist die eine Ausnahme von
 * [K-13] ([G-10]). BEWERTET wird sie ausschliesslich kanonisch in
 * `pruefeGeschoss` — dieses Modul rechnet weder Kollisions- noch
 * Verzahnungsgeometrie nach, es ZEIGT nur, was der Kern als zulaessig ausweist.
 *
 * Seit 02.12.2026 (Felix Bauroth, Lesbarkeit Lageplan-Export) traegt die Kennzeichnung
 * KEINEN Kurztext mehr im Plan (er lag quer ueber den Massen; die Wandnamen stehen in der
 * Liste „Verzahnungen" der Seitenspalte). Stattdessen bekommen alle ueber zulaessige
 * Verzahnungen verbundenen Waende (Cluster, transitiv) eine gemeinsame Mittellinie in `farbe`,
 * durchgehend ueber die Verbindungsstelle. Nacharbeit 02.12.2026 (Felix): das Gitterfeld mit
 * gestrichelter Umrandung ist ENTFALLEN (unscharf, zu gross); die Mittellinie ist schmal und
 * scharf — gefuellte Rechtecke fester Papierbreite, kein Muster, keine Transparenz.
 * `farbe` ist weder eine Zustandsfarbe ([K-8]) noch eine der V/R- oder Brandschutzfarben.
 */
export const VERZAHNUNG = Object.freeze({
  name: "zulässige Wandverzahnung",
  merkmal: "durchgehende grüne Mittellinie der verbundenen Wände über die Verbindungsstelle",
  farbe: "#0f6b3c",
});


/** Schriftgroesse und Abstand (Papier-mm) des Startlagen-Kuerzels L1/L2 von Wandkante und Feld. */
// Dritte Runde (Felix 03.12.2026): 1,8 -> 1,0 mm, Abstand mitgezogen.
const STARTLAGE_FS_MM = 1.0;
const STARTLAGE_ABSTAND_MM = 0.35;

// ------------------------------------------------------------------- Helfer

const _esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g,
  (c) => /** @type {any} */ ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

/** Zahl auf 3 Dezimalen kuerzen — haelt die SVG-Zeichenkette stabil/vergleichbar. */
const _n = (v) => (Math.round((Number.isFinite(v) ? v : 0) * 1000) / 1000).toString();

// ---------------------------------------------- Linien als Flaechen (03.12.2026)
//
// Felix Bauroth 03.12.2026 (dritte Runde, Todoist 6j6cMpFR73Fcc55X): im Vektor-PDF aus dem
// Browserdruck (Modul 9 „Blatt drucken“) erschienen alle STRICHE — Mass-, Hilfs- und
// Durchbruchlinien, Blasenkreis, Wandumriss — als 1-px-Haarlinien, alle gefuellten Flaechen
// (Kanten, Fugen, Verzahnung, Schrift) dagegen richtig. Strichbreiten sind im PDF eine
// Darstellungsangabe, die Betrachter verstellen (Acrobat „Linienstärken anzeigen“,
// „Dünne Linien verbessern“; PDF-XChange zeichnet duenne Striche als Haarlinie) — eine Flaeche
// nicht. Deshalb zeichnet das Blatt KEINEN Strich mehr: jede Linie ist ein gefuelltes Polygon
// fester Papierbreite. Geometrie und Lagen bleiben, nur die Darstellungsform wechselt.

/** Ein Segment als Rechteck-Polygon (Papier-mm), Enden um die halbe Breite verlaengert
 * (wie `stroke-linecap="square"`), damit Ecken lueckenlos schliessen.
 * @param {number[]} s [x1,y1,x2,y2] @param {number} b Breite @param {boolean} [stumpf] ohne Verlaengerung */
function _segPolygon(s, b, stumpf) {
  const [x1, y1, x2, y2] = s;
  const l = Math.hypot(x2 - x1, y2 - y1);
  if (!(l > 0)) return "";
  const ux = (x2 - x1) / l, uy = (y2 - y1) / l, h = b / 2, e = stumpf ? 0 : h;
  const nx = -uy * h, ny = ux * h;
  const ax = x1 - ux * e, ay = y1 - uy * e, bx = x2 + ux * e, by = y2 + uy * e;
  return `M${_n(ax + nx)} ${_n(ay + ny)}L${_n(bx + nx)} ${_n(by + ny)}`
    + `L${_n(bx - nx)} ${_n(by - ny)}L${_n(ax - nx)} ${_n(ay - ny)}Z`;
}

/** Segmente aus einem Pfad mit absoluten M/L/H/V-Befehlen (wie `massPfad`, Raster). @param {string} d */
function _segmente(d) {
  const segs = [];
  let x = 0, y = 0;
  const re = /([MLHV])\s*(-?[\d.]+)(?:[\s,]+(-?[\d.]+))?/g;
  let m;
  while ((m = re.exec(d))) {
    const c = m[1], a = Number(m[2]), b = Number(m[3]);
    if (c === "M") { x = a; y = b; continue; }
    const nx = c === "L" ? a : c === "H" ? a : x, ny = c === "L" ? b : c === "V" ? a : y;
    segs.push([x, y, nx, ny]);
    x = nx; y = ny;
  }
  return segs;
}

/** Ein Segment gestrichelt zerlegen (Strich `an`, Luecke `aus`, Papier-mm). */
function _strichel(s, an, aus) {
  const [x1, y1, x2, y2] = s;
  const l = Math.hypot(x2 - x1, y2 - y1);
  const out = [];
  for (let t = 0; t < l; t += an + aus) {
    const t2 = Math.min(l, t + an);
    out.push([x1 + (x2 - x1) * t / l, y1 + (y2 - y1) * t / l, x1 + (x2 - x1) * t2 / l, y1 + (y2 - y1) * t2 / l]);
  }
  return out;
}

/**
 * Linienzug als gefuellter Pfad. `segs` Segmente [x1,y1,x2,y2] in Papier-mm.
 * @param {number[][]} segs @param {number} b @param {string} farbe @param {string} [attr]
 * @param {{stumpf?:boolean}} [opt]
 */
function _linienPfad(segs, b, farbe, attr = "", opt = {}) {
  const d = segs.map((s) => _segPolygon(s, b, opt.stumpf)).join("");
  return d ? `<path${attr} d="${d}" fill="${farbe}" stroke="none"/>` : "";
}

/** Kreisring (Blasenrand) als Flaeche: aussen und innen gegenlaeufig, `evenodd`. */
function _ringPfad(cx, cy, r, b) {
  const kreis = (rr) => `M${_n(cx - rr)} ${_n(cy)}A${_n(rr)} ${_n(rr)} 0 1 0 ${_n(cx + rr)} ${_n(cy)}`
    + `A${_n(rr)} ${_n(rr)} 0 1 0 ${_n(cx - rr)} ${_n(cy)}Z`;
  return kreis(r + b / 2) + kreis(r - b / 2);
}

/**
 * Diagonale Schraffur (Linien `x + y = konst.`, 45 Grad wie zuvor das Muster) eines
 * achsparallelen Rechtecks als EIN gefuellter Pfad: jede Linie ist der Schnitt des Streifens
 * `c - h <= x + y <= c + h` mit dem Rechteck — ein konvexes Polygon, exakt auf die Wand
 * zugeschnitten. Phase wie das alte Muster (Kachel ab Blattursprung, Balken ab Kachelrand).
 * @param {number} x @param {number} y @param {number} w @param {number} h
 * @param {number} abstand Linienabstand senkrecht (Papier-mm) @param {number} b Linienbreite
 */
function _schraffurPfad(x, y, w, h, abstand, b) {
  const r2 = Math.SQRT2;
  const schritt = abstand * r2, halb = b / 2 * r2, phase = b / 2 * r2;
  /** Konvexes Polygon an der Halbebene `vz * (px + py) <= grenze` schneiden. */
  const schneide = (poly, vz, grenze) => {
    const aus = [];
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length];
      const fp = vz * (p[0] + p[1]) - grenze, fq = vz * (q[0] + q[1]) - grenze;
      if (fp <= 0) aus.push(p);
      if ((fp < 0 && fq > 0) || (fp > 0 && fq < 0)) {
        const t = fp / (fp - fq);
        aus.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
      }
    }
    return aus;
  };
  const rechteck = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  const s0 = x + y, s1 = x + w + y + h;
  const d = [];
  for (let k = Math.floor((s0 - halb - phase) / schritt); k * schritt + phase - halb < s1; k++) {
    const c = k * schritt + phase;
    const poly = schneide(schneide(rechteck, 1, c + halb), -1, -(c - halb));
    if (poly.length < 3) continue;
    d.push(poly.map((p, i) => `${i ? "L" : "M"}${_n(p[0])} ${_n(p[1])}`).join("") + "Z");
  }
  return d.join("");
}

/** Rechteckrahmen (Umriss) als Flaeche, mittig auf der Kante, `evenodd`. */
function _rahmenPfad(x, y, w, h, b) {
  const r = (x0, y0, x1, y1) => `M${_n(x0)} ${_n(y0)}H${_n(x1)}V${_n(y1)}H${_n(x0)}Z`;
  const k = b / 2;
  return r(x - k, y - k, x + w + k, y + h + k) + r(x + k, y + k, x + w - k, y + h - k);
}

const _fmt = (n, d = 0) => (Number.isFinite(n) ? n : 0)
  .toLocaleString("de-DE", { minimumFractionDigits: d, maximumFractionDigits: d });

/**
 * Ein Wert des Zeichnungskopfs: leer bleibt LEER (#59) — kein Gedankenstrich, kein
 * „###", kein „undefined". Ein Platzhalter taeuscht einen Inhalt vor, den es nicht
 * gibt; die Wandtabelle hat davon getrennt ihr eigenes „–" fuer fehlende Masse.
 */
const _leer = (v) => (v == null || v === "" ? "" : String(v));

/** Der Planinhalt dieses Blattes — er ist fest, weil Modul 9 genau eine Ausgabe hat. */
const PLANINHALT = "Positionsplan (Draufsicht)";  // vor 08.12.2026 „Lageplan“

// -------------------------------------------------------- Darstellungsoptionen

/**
 * Standard-Darstellungsoptionen. Das sind AUSSCHLIESSLICH Darstellungsoptionen und
 * werden bewusst NICHT gespeichert: Modul 9 legt keine neue Datenstruktur an und
 * schreibt keinen `eingaben`-Abschnitt.
 */
export function standardOptionen() {
  // `masse` = die MANUELLEN (gesetzten, treibenden) Bemassungen; `autoMasse` = die
  // automatischen Massketten samt Fugen-Teilmass und Durchbruch-Textblock (Felix 02.12.2026).
  // `autoMasse` steht hier AUS, damit jeder bisherige Aufrufer bitgleich bleibt; Modul 9
  // setzt sein Haekchen sichtbar vorbelegt, der zentrale PDF-Export schaltet es ein.
  // `decken` = Deckenanschluesse als rotes Kreuz je Punkt (Felix 07.12.2026) — Vorgabe AUS
  // (Felix: im Lageplan-Export standardmaessig aus); Modul 9 hat dafuer ein eigenes Haekchen.
  return { format: "a3", masse: true, autoMasse: false, kennzeichnung: true, raster: false,
    decken: false, wasserzeichen: false, transparenz: TRANSPARENZ_STANDARD };
}

/**
 * Standardtransparenz des Planhintergrunds in Prozent (#80, [N-9]): 30 % —
 * also 70 % Deckkraft. Der Grundriss ist damit klar zu erkennen, Wandkanten und
 * Masszahlen behalten aber ihren Kontrast. Der Wert ist eine Vorgabe, keine
 * Rechenregel; verstellt wird er in Modul 9 und nirgends gespeichert.
 */
export const TRANSPARENZ_STANDARD = 30;

/** Prozentwert 0…100, ganzzahlig — ausserhalb wird geklemmt, Unsinn faellt auf `ersatz`. */
function _prozent(v, ersatz) {
  if (v === undefined || v === null || v === "" || !Number.isFinite(+v)) return ersatz;
  return Math.min(100, Math.max(0, Math.round(+v)));
}

/** Optionen normalisieren (unbekannt/fehlend -> Standard). */
export function normOptionen(o) {
  const s = standardOptionen();
  const z = o || {};
  return {
    format: FORMATE.includes(z.format) ? z.format : s.format,
    masse: z.masse === undefined ? s.masse : !!z.masse,
    autoMasse: z.autoMasse === undefined ? s.autoMasse : !!z.autoMasse,
    kennzeichnung: z.kennzeichnung === undefined ? s.kennzeichnung : !!z.kennzeichnung,
    raster: z.raster === undefined ? s.raster : !!z.raster,
    decken: z.decken === undefined ? s.decken : !!z.decken,
    wasserzeichen: !!z.wasserzeichen,
    // #80/[N-9]: reine Darstellung, ganzzahlige Prozent, NIE gespeichert.
    transparenz: _prozent(z.transparenz, s.transparenz),
  };
}

// -------------------------------------------------------- Planhintergrund [N-9]

/**
 * Zustaende des Planhintergrunds (#80, [N-9]) — genau einer je Blatt:
 *
 *   `keiner`           dem Geschoss ist kein Plan hinterlegt: es gibt nichts zu sagen.
 *   `gesetzt`          kalibrierter Plan mit Bild — der Hintergrund wird gezeichnet.
 *   `nicht_kalibriert` Plan hinterlegt, aber ohne gesetzten Massstab ([L-9]): KEIN
 *                      Hintergrund. Der vorlaeufige Editorfaktor 1 Bildpunkt = 1 mm
 *                      ist eine Bedienhilfe und hat in einer maszstaeblichen
 *                      Unterlage nichts zu suchen — geschaetzt wird nichts.
 *   `bild_fehlt`       Massstab und Versatz stehen, das Bild liegt aber nicht in
 *                      diesem Browser ([L-8]) — benannt, nicht ersetzt.
 *   `unbrauchbar`      als gesetzt uebergeben, aber ohne Bilddaten oder ohne
 *                      brauchbare Rahmengeometrie — ebenfalls benannt, nie geraten.
 */
export const HINTERGRUND_TEXT = {
  keiner: "",
  gesetzt: "Der hinterlegte Geschossplan liegt mit seinem gespeicherten Maßstab und Versatz "
    + "als Hintergrund unter der Zeichnung. Aus dem Bild wird nichts abgeleitet ([L-9]/[N-9]).",
  nicht_kalibriert: "Für den hinterlegten Geschossplan ist kein Maßstab gesetzt — er erscheint "
    + "deshalb nicht als Hintergrund. Kalibriert wird im Geschossplaner ([L-9]).",
  bild_fehlt: "Zum hinterlegten Geschossplan liegt in diesem Browser kein Bild — Maßstab und "
    + "Versatz bleiben erhalten, ein Hintergrund wird nicht gezeichnet ([L-8]).",
  unbrauchbar: "Der übergebene Planhintergrund ist unbrauchbar (Bilddaten oder Bildmaße fehlen) "
    + "— es wird kein Hintergrund gezeichnet und keine Lage geraten ([L-9]).",
};

/**
 * Den uebergebenen Planhintergrund normalisieren. Erwartet wird ein FERTIGER Rahmen
 * in Welt-Millimetern — gerechnet von `planRahmenMm()` in `sembla-plan.js` aus dem
 * gespeicherten `mm_je_pixel` und Versatz ([N-9]). Hier wird nichts umgerechnet und
 * nichts geschaetzt: fehlen Bilddaten oder Masse, ist der Hintergrund `unbrauchbar`.
 *
 * @param {any} h `{status, url, x, y, breite, hoehe, name?, mm_je_pixel?}`
 * @returns {{status:string, url:string|null, x:number, y:number, breite:number,
 *            hoehe:number, name:string|null, mm_je_pixel:number|null, text:string}}
 */
export function normHintergrund(h) {
  const z = h && typeof h === "object" ? h : {};
  const zahl = (v) => (Number.isFinite(+v) ? +v : null);
  const roh = String(z.status || "keiner");
  const bekannt = Object.prototype.hasOwnProperty.call(HINTERGRUND_TEXT, roh);
  let status = bekannt ? roh : "unbrauchbar";
  const url = z.url == null || z.url === "" ? null : String(z.url);
  const x = zahl(z.x), y = zahl(z.y), b = zahl(z.breite), hh = zahl(z.hoehe);
  const brauchbar = !!url && x != null && y != null && b != null && hh != null && b > 0 && hh > 0;
  if (status === "gesetzt" && !brauchbar) status = "unbrauchbar";
  return {
    status,
    url: status === "gesetzt" ? url : null,
    x: x || 0, y: y || 0, breite: b || 0, hoehe: hh || 0,
    name: z.name == null || z.name === "" ? null : String(z.name),
    mm_je_pixel: zahl(z.mm_je_pixel),
    text: HINTERGRUND_TEXT[status] || HINTERGRUND_TEXT.unbrauchbar,
  };
}

/**
 * Groesster Massstab der Reihe, bei dem das Geschoss (mm) ins Zeichenfeld
 * (Papier-mm) passt. Der Zeichnungsrand wird mitgerechnet — nur so passt die
 * fertige Zeichnung wirklich ins Feld und der angeschriebene Massstab stimmt.
 * Passt es in keinen, gilt der groebste der Reihe ([N-8]).
 * @param {number} breite_mm @param {number} hoehe_mm @param {'a3'|'a4'} [format]
 */
export function waehleMasstab(breite_mm, hoehe_mm, format = "a3") {
  const f = (BLATT[format] || BLATT.a3).feld_mm;
  const nutzbarW = Math.max(1, f.w - RAND_X), nutzbarH = Math.max(1, f.h - RAND_Y);
  const need = Math.max(Number(breite_mm) / nutzbarW, Number(hoehe_mm) / nutzbarH);
  return MASSSTAEBE.find((s) => s >= need) || MASSSTAEBE[MASSSTAEBE.length - 1];
}

// ------------------------------------------------------------------ Ableitung

/**
 * Die EINE frische Ableitung eines Geschosses ([N-3]). Sie liest ausschliesslich
 * kanonische Daten und rechnet jedes Mal neu; es gibt keinen Zwischenstand und
 * keine zweite Lagehaltung.
 *
 * @param {{mappe:any, geschossId:string,
 *          elemente?:Array<{id:string,name?:string,wandelement?:any}>,
 *          hintergrund?:any}} arg
 *   `elemente` sind die vorhandenen Wandelemente (Form von `listeElemente()`).
 *   Sie liefern AUSSCHLIESSLICH Hoehe, Wandtyp, Brandschutzklassifikation und die
 *   Verzahnungsbereiche (#83) — die Mappe kennt nichts davon und bekommt keine Kopie
 *   ([P-1]). Fehlt ein Element, ist der Eintrag verwaist ([L-4]) und es wird nichts
 *   geraten.
 *   `hintergrund` ist der fertige Planrahmen in Welt-mm (#80, [N-9], s.
 *   `normHintergrund`) — read-only durchgereicht, nie hier berechnet.
 */
export function lageplanDaten({ mappe, geschossId, elemente, hintergrund }) {
  const treffer = geschossId ? findeGeschoss(mappe, geschossId) : null;
  if (!treffer) {
    throw new Error(`Geschoss „${geschossId || "—"}“ gibt es in dieser Projektmappe nicht.`);
  }
  const { gebaeude, geschoss } = treffer;
  const projekt = mappeKopfdaten(mappe);            // { name, …kopfdaten } ([N-6])

  /** @type {Map<string, any>} */
  const nachId = new Map();
  for (const e of (Array.isArray(elemente) ? elemente : [])) {
    if (e && e.id != null) nachId.set(String(e.id), e);
  }

  const waendeRoh = geschoss.waende;
  const bemassungenRoh = geschoss.bemassungen || [];
  // Der GESPEICHERTE Geschossursprung ([K-4], #76) — der Lageplan liest ihn wie
  // jedes andere kanonische Datum und zeichnet ihn dort, wo er steht ([N-3]).
  const ursprung = ursprungPunkt(geschoss.ursprung_mm);
  // Verzahnungsbereiche (#83): Nachschlagetabelle je Wandkennung, gebaut aus
  // DENSELBEN uebergebenen Wandelementen, die schon Hoehe, Wandtyp und
  // Brandschutzklassifikation liefern — es entsteht kein zweiter Datenweg und kein
  // Speicherzugriff. Kanonisch stehen die Bereiche im Wandelement ([G-10]), gewaehlt
  // werden sie allein in Modul 1; hier werden sie ausschliesslich GELESEN und
  // unveraendert an den Kern durchgereicht, der allein bewertet.
  //
  // Ein verwaister Eintrag ([L-4]) steht gar nicht erst darin und kann damit nie eine
  // Ausnahme begruenden — seine Bewertung bleibt genau die ohne Verzahnungsdaten.
  // Dasselbe gilt fuer ein Geschoss ohne Bereiche: die Tabelle ist dann leer, und
  // `pruefeGeschoss` rechnet bit-genau wie vor #83.
  /** @type {Map<string, any>} */
  const verzahnungsTabelle = new Map();
  for (const w of waendeRoh) {
    const el = nachId.get(w.id);
    const il = el && el.wandelement ? el.wandelement.interlocks : null;
    if (Array.isArray(il) && il.length) verzahnungsTabelle.set(String(w.id), il);
  }
  // Der kanonische Loeser — dieselbe Funktion, die der Editor nach jeder Aenderung
  // fährt. Iteration, Toleranz oder Startwerte gibt es hier so wenig wie dort ([K-5]).
  const erg = pruefeGeschoss(waendeRoh, bemassungenRoh, ursprung, verzahnungsTabelle);
  const koll = erg.kollisionen || [];
  const ctx = massKontext(waendeRoh, erg, ursprung);

  /** @type {Array<{art:string,text:string}>} */
  const meldungen = [];
  /** @type {Array<{art:string,text:string}>} */
  const hinweise = [];
  const name = (id) => {
    const w = waendeRoh.find((x) => x.id === String(id));
    return (w && (w.name || w.id)) || String(id);
  };

  const waende = waendeRoh.map((w) => {
    const el = nachId.get(w.id) || null;
    const we = el && el.wandelement ? el.wandelement : null;
    const lage = normLage(w.lage);
    const pos = erg.positionen[w.id];
    const rechteck = w.lage == null ? null : wandRechteck(w.lage, pos);
    const bestimmt = erg.bestimmt[w.id] || { x: false, y: false };
    const eintrag = {
      id: w.id,
      // Die FESTE Wandnummer aus der Projektmappe (je Gebaeude eindeutig, Entscheid
      // 03.11.2026) — dieselbe Zahl, die im Wandnamen `Wand_<Kuerzel>-<Nr>` steht. Sie
      // ersetzt die fruehere laufende Nummer der Zeichnung (Index+1, #59): eine
      // geloeschte Wand laesst ihre Nummer als Luecke zurueck, nichts rueckt nach, und
      // die Blase im Plan passt zu Stueckliste, Wandzeichnung und Dateinamen.
      nr: w.nr,
      name: w.name || w.id,
      verwaist: !el,
      richtung: lage ? lage.richtung : null,
      orientierung: lage ? lage.orientierung : null,
      // Vorder-/Rueckkante (#84): DIESELBE Ableitung wie im Geschosseditor
      // (`wandSeiten` aus sembla-constraints.js) auf der geloesten Position —
      // unverortet oder fehlerhaft bleibt es `null`, keine Seite wird erfunden.
      seiten: w.lage == null ? null : wandSeiten(w.lage, pos),
      laenge_mm: laengeMm(w.lage),
      hoehe_mm: we && Number.isFinite(+we.height_mm) ? +we.height_mm : null,
      wandtyp: we && we.wandtyp ? String(we.wandtyp) : null,
      // Brandschutzklassifikation (#79): dieselbe Bahn wie Hoehe und Wandtyp, aber
      // NORMALISIERT — ein Wandelement ohne das Feld (Neuanlage, Altbestand,
      // importierte Datei) gilt als F0, ein unbekannter Wert ebenfalls. Ohne
      // Wandelement bleibt sie `null`: eine verwaiste Wand bekommt keine erfundene
      // Klassifikation und steht in der Tabelle ohne Angabe ([L-4]/[P-9]).
      brandklasse: we ? normBrandklasse(we.brandklasse) : null,
      // Durchbrueche (nur `art: 'durchbruch'`, Tueren/Fenster nicht) und Anschlussfugen je Ende
      // — beide nur GELESEN aus dem Wandelement (festgelegt in Modul 1), dieselbe Ableitung
      // wie im Geschossplan (`sembla-automass.js`). Unverortet oder verwaist: nichts.
      durchbrueche: rechteck && el ? durchbruecheVon(el, lage) : [],
      fugen: rechteck && we ? fugenEnden(we) : { links: null, rechts: null },
      // Deckenanschluesse (Felix 07.12.2026): nur GELESEN, dieselben Punkte wie in Modul 1 und im
      // Geschossplan; gezeichnet nur mit der Option `decken`. Unverortet oder verwaist: nichts.
      decken: rechteck && we
        ? deckenanschlussPunkte(geschoss, w.id, (x) => nachId.get(String(x)) || null, erg.verzahnungen || [])
          .map((p) => ({ k: Number(p.k), x_mm: Number(p.x_mm), art: p.art || null }))
        : [],
      rechteck,
      bestimmt,
      // [G-21] Ein Fehler am T-Anschluss faerbt die Wand wie eine Kollision ([N-7]).
      zustand: zustand(w.id, erg, { kollisionen: koll,
        pruefOffen: we && tAnschlussFehler(we).length ? [w.id] : null }),
      // Gezogene Lage der Nummernblase (Felix 02.12.2026): Versatz der Blasenmitte von der
      // Wandmitte in Papier-mm, gelesen aus der Mappe; `null` = automatisch (#59/#73/#89).
      blase_mm: normBlase(w.blase_mm),
    };
    if (w.lage == null) {
      meldungen.push({ art: "unverortet", text:
        `Wand „${eintrag.name}“ ist im Geschoss eingetragen, aber nicht verortet — sie fehlt `
        + "deshalb im Plan. Verortet wird sie im Layout-Editor ([L-4])." });
    } else if (!rechteck) {
      // Verortet, aber ungueltig (z. B. eine zur Achse widerspruechliche Orientierung,
      // #84): benannt gemeldet statt still aus dem Blatt zu fallen ([N-7]).
      meldungen.push({ art: "lage_ungueltig", text:
        `Wand „${eintrag.name}“ hat eine ungültige Lage und fehlt deshalb im Plan: `
        + lageFehler(w.lage).join(" ") });
    }
    if (eintrag.verwaist) {
      meldungen.push({ art: "verwaist", text:
        `Wand „${eintrag.name}“ ist ein verwaister Eintrag: zu dieser Kennung gibt es kein `
        + "Wandelement. Höhe und Wandtyp bleiben deshalb offen ([L-4])." });
    }
    if (we) {
      const ab = laengenAbgleich(w.lage, we.length_mm);
      if (ab.abweichung) {
        meldungen.push({ art: "laenge", text:
          `Wand „${eintrag.name}“: Plan ${_fmt(ab.lage_mm)} mm ≠ gerechnete Wand ${_fmt(ab.wand_mm)} mm `
          + `([L-3]). Die Plan-Länge gilt — angleichen mit „${PLANLAENGE_KNOPF}“ im Geschosseditor `
          + "oder in Modul 0." });
      }
    }
    if (w.lage != null && !(bestimmt.x && bestimmt.y)) {
      // [K-8]: „frei" ist der Normalfall vor dem Bemassen und kein Mangel des Blattes.
      hinweise.push({ art: "unbestimmt", text:
        `Wand „${eintrag.name}“ ist ${bestimmt.x ? "nur in x" : bestimmt.y ? "nur in y" : "in keiner Achse"}`
        + " durch Maße bestimmt — die Lage stammt insoweit aus der gezeichneten Position ([K-8])." });
    }
    return eintrag;
  });

  // Automatische Massketten (Felix Bauroth 02.12.2026): GENAU der Aufruf, mit dem der
  // Geschossplan seine Ketten rechnet — Loeserpositionen, gueltige Verzahnungen, Durchbrueche
  // und Anschlussfugen. Reine Darstellung; ob sie gezeichnet werden, entscheidet `autoMasse`.
  /** @type {Map<string, any>} */
  const elementeKarte = new Map();
  for (const w of waendeRoh) if (nachId.has(w.id)) elementeKarte.set(w.id, nachId.get(w.id));
  const durch = new Map(waende.filter((w) => w.durchbrueche.length).map((w) => [w.id, w.durchbrueche]));
  const ketten = autoKetten({ waende: waendeRoh, erg, durch, elemente: elementeKarte });

  // Bemassungen: Reihenfolge und Index sind die der Mappe — die Staffelung der
  // Massdarstellung haengt daran und ist damit dieselbe wie im Editor ([N-5]).
  // Die Masszahlen laufen zusaetzlich durch die kollisionsfreie Anordnung (#59):
  // DIESELBE Funktion wie im Editor, damit beide dieselben Textlagen zeigen —
  // Masslinien, Werte und die gespeicherten Bemassungen bleiben unveraendert.
  const massbilder = massTextLayout(bemassungenRoh.map((bm, i) => massGeometrie(bm, i, ctx)));
  bemassungenRoh.forEach((bm, i) => {
    if (massbilder[i]) return;
    meldungen.push({ art: "mass_ohne_wand", text:
      `Bemaßung „${bm && bm.id ? bm.id : "ohne Kennung"}“ ist nicht darstellbar (ein Bezug fehlt `
      + "oder seine Wand ist nicht verortet) — gemeldet statt still entfernt ([L-4])." });
  });

  for (const w of (erg.widersprueche || [])) {
    meldungen.push({ art: "widerspruch", text:
      `Widerspruch: Bemaßung „${w.bemassung}“ weicht um ${_fmt(Math.abs(w.differenz_mm))} mm vom `
      + `bereits festgelegten Abstand in ${w.achse} ab`
      + (w.konflikt_mit ? ` (im Widerspruch zu „${w.konflikt_mit}“)` : "")
      + ". Die Positionen behalten den letzten widerspruchsfreien Stand ([K-6])." });
  }
  for (const k of koll) {
    // R03 Teil 4: gleiche Startlage mit ueberlagerten Bodenblechen ist ein FEHLER und steht
    // in `fehler` (s. u.) — als offener Punkt gezaehlt waere dieselbe Stelle doppelt benannt.
    if (k.bodenbleche === "ueberlagern") continue;
    meldungen.push({ art: "kollision", text:
      `Kollision: „${name(k.a)}“ und „${name(k.b)}“ überlappen sich um `
      + `${_fmt(k.ueberlappung_mm.x)} × ${_fmt(k.ueberlappung_mm.y)} mm — gemeldet, nichts `
      + "verschoben ([K-13])."
      // [A-32] Gleiche Startlage an einer Verzahnung: was das fuer die Bodenbleche heisst.
      + (k.bodenbleche === "ueberlagern"
        ? " Gleiche Startlage beider Verzahnungsbereiche — Bodenbleche überlagern sich ([A-32])."
        : k.bodenbleche === "fehlen"
          ? " Gleiche Startlage beider Verzahnungsbereiche — unter der Verzahnung liegt kein Bodenblech ([A-32])."
          : "")
      // R03: Verzahnung geplant, aber nicht getroffen — der Grund steht mit auf dem Blatt.
      + (k.verzahnung_passt_nicht ? " Keine Verzahnung: " + passtNichtText(k.verzahnung_passt_nicht, name) : "") });
  }
  // Zulaessige Wandverzahnungen (#83): DIESELBE Rechnung, die den Paaren oben ihre
  // Kollisionsmeldung entzogen hat — `pruefeGeschoss` trennt beide Aussagen in einem
  // Durchgang. Sie werden BENANNT, statt eine Ueberlagerung kommentarlos verschwinden
  // zu lassen, und zwar als HINWEIS: eine zulaessige Verbindung ist kein Mangel und
  // darf die Vollstaendigkeit ([N-7]) nicht kippen. Hier wird nichts nachgerechnet —
  // Ort, Rasterfelder und die Zulaessigkeit selbst kommen fertig aus dem Kern.
  const verzahnungen = (erg.verzahnungen || []).map((v) => {
    const na = name(v.a), nb = name(v.b);
    return {
      a: v.a, b: v.b, name_a: na, name_b: nb,
      ort_mm: v.ort_mm, raster: v.raster,
      /** Kurztext mit BEIDEN Wandnamen (seit 02.12.2026 nicht mehr im Plan gezeichnet). */
      kurztext: `Verzahnung: „${na}“ und „${nb}“`,
      text: `Zulässige Verzahnung: „${na}“ und „${nb}“ greifen an ihren `
        + `Verzahnungsbereichen ineinander (Rasterfeld ${v.raster.a} bzw. ${v.raster.b}, `
        + `Lagen wechselseitig ausgespart) — benannte Verbindung, keine Kollision `
        + "([K-13]/[G-10]).",
    };
  });
  for (const v of verzahnungen) hinweise.push({ art: "verzahnung", text: v.text });
  // Startlage der Verzahnung je Wand und Bereich (L1/L2, Felix Bauroth 30.11.2026): reine
  // Darstellung aus derselben Kernrechnung — auch fuer Bereiche ohne Partnerwand; rot bei
  // gleicher Startlage (Kollision). Gezeichnet wird sie wie eine Bemassung (Option `masse`).
  const startlagen = startlagenKuerzel(waendeRoh, erg.positionen, verzahnungsTabelle, koll)
    .map((k) => ({ ...k, name: name(k.wand), name_gleich: k.gleich_mit ? name(k.gleich_mit) : null }));
  // [A-32]/[N-7] Ueberlagerte Bodenbleche an einer Verzahnung sind ein FEHLER, kein
  // unvollstaendiger Stand (Fachentscheid Felix Bauroth, 09.11.2026, R03 Teil 4): T-Stoss mit
  // belegter unterster Lage der durchlaufenden Wand ODER gleiche Startlage beider Bereiche.
  // Eingesammelt aus derselben Kernrechnung, benannt mit Grund und BEIDEN Wandnamen —
  // derselbe Wortlaut wie in der Statuszeile des Geschossplans (`bodenblechFehlerText`).
  /** @type {Array<{art:string,fall:string,a:string,b:string,raster:any,text:string}>} */
  const fehler = bodenblechFehler(erg).map((f) => ({
    art: "bodenbleche_ueberlagern", fall: f.fall, a: f.a, b: f.b, raster: f.raster,
    text: bodenblechFehlerText(f, name) }));
  // [G-21]/[N-7] T-Anschluss ohne aufgehenden Brueckenstein: ein FEHLER der durchlaufenden Wand,
  // gelesen aus ihrem Wandelement (Rechenkern) — der Stand wird damit „fehlerhaft".
  for (const w of waendeRoh) {
    const el = nachId.get(w.id);
    if (!el || !el.wandelement) continue;
    for (const f of tAnschlussFehler(el.wandelement)) {
      fehler.push({ art: "t_anschluss", fall: f.grund, a: w.id, b: null, raster: { g0: f.g0, g1: f.g1 },
        text: `„${name(w.id)}“: ${tAnschlussFehlerText(f)}` });
    }
  }
  /** [A-32]/[A-33] Befunde an Verzahnungen fuer den eigenen Kasten des Blattes. */
  const verbund = fehler.map((f) => ({ art: f.art, fehler: true, warnung: true, text: f.text }));
  // Gleiche Startlage OHNE Blech (`fehlen`) ist kein Ueberlagerungsfall: Kollision wie bisher,
  // im Kasten weiter als Warnung benannt.
  for (const k of koll) {
    if (k.bodenbleche !== "fehlen") continue;
    verbund.push({ art: "kollision", warnung: true, text:
      `„${name(k.a)}“ ↔ „${name(k.b)}“: gleiche Startlage beider Verzahnungsbereiche — `
      + "kein Bodenblech unter der Verzahnung (Kollision, [K-13]/[A-32])." });
  }
  // [A-33] Geteilter Spannpunkt je Wandpaar: eine Spannachse im Verzahnungsfeld ist EINE Achse
  // durch beide Waende; gefuehrt wird sie von der Wand, die dort das Bodenblech stellt. Gelesen
  // werden dafuer allein die Rasterlagen der Spannachsen aus den uebergebenen Wandelementen —
  // abgeleitet, nichts gespeichert. Ein HINWEIS, kein Mangel.
  const achsenVon = (id) => {
    const el = nachId.get(String(id));
    const we = el && el.wandelement;
    return we && Array.isArray(we.tension_columns) ? we.tension_columns.map((c) => Number(c.k)) : null;
  };
  for (const g of geteilteSpannpunkte(erg.verzahnungen || [], achsenVon)) {
    const na = name(g.a), nb = name(g.b);
    const h = { art: "geteilter_spannpunkt", text:
      `Geteilter Spannpunkt: „${na}“ ↔ „${nb}“ (Rasterfeld ${g.raster.a} bzw. ${g.raster.b}) — `
      + (g.fuehrt
        ? `die Spannachse führt „${name(g.fuehrt)}“ (stellt dort das Bodenblech), `
          + `„${name(g.fuehrt === g.a ? g.b : g.a)}“ zeigt sie nur angedeutet ([A-33]).`
        : "Zuordnung offen, die Bodenbleche überlagern sich — manuell prüfen ([A-33]).") };
    hinweise.push(h);
    verbund.push({ ...h, warnung: !g.fuehrt });
  }
  for (const f of (erg.fehler || [])) {
    meldungen.push({ art: "massfehler", text: `Ungültige Bemaßung: ${f}` });
  }
  for (const r of (erg.redundanzen || [])) {
    hinweise.push({ art: "redundanz", text:
      `Bemaßung „${r.bemassung}“ wiederholt in ${r.achse} widerspruchsfrei einen bereits `
      + "bestimmten Abstand (redundant) — Hinweis, kein Fehler; sie bleibt wirksam ([K-7])." });
  }
  // Planhintergrund (#80, [N-9]): ein fehlender oder unkalibrierter Plan ist ein
  // HINWEIS, kein Mangel — er sagt nichts ueber die Vollstaendigkeit der Planung
  // ([N-7]) und darf `vollstaendig` deshalb nicht kippen. Benannt wird er trotzdem,
  // sichtbar auf dem Blatt (`hintergrundHtml`), damit niemand einen fehlenden
  // Hintergrund fuer eine leere Bestandsfläche haelt.
  const hg = normHintergrund(hintergrund);
  if (hg.status !== "keiner" && hg.status !== "gesetzt") {
    hinweise.push({ art: "planhintergrund", text: hg.text });
  }

  if (!waende.some((w) => w.rechteck)) {
    meldungen.push({ art: "leer", text:
      "In diesem Geschoss ist keine Wand verortet — der Plan bleibt leer. Es wird keine Lage "
      + "erfunden ([L-1])." });
  }

  return {
    projekt: { id: (mappe && mappe.projekt && mappe.projekt.id) || null, name: projekt.name },
    gebaeude: { id: gebaeude.id, name: gebaeude.name },
    geschoss: { id: geschoss.id, name: geschoss.name, hoehe_mm: geschoss.hoehe_mm },
    /** Der gespeicherte Grundbezug ([K-4], #76) — Zeichnung und Ausdehnung nutzen ihn. */
    ursprung,
    kopfdaten: projekt,
    /** Der durchgereichte Planhintergrund (#80, [N-9]) — read-only, nie gerechnet. */
    hintergrund: hg,
    waende,
    bemassungen: bemassungenRoh,
    massbilder,
    /** Automatische Massketten je verorteter Wand (`sembla-automass.js`, wie im Geschossplan). */
    autoKetten: ketten,
    ergebnis: erg,
    kollisionen: koll,
    /** Die vom Kern als zulaessig ausgewiesenen Verzahnungsstellen (#83), benannt. */
    verzahnungen,
    /** Startlagen-Kuerzel L1/L2 je Wand und Verzahnungsbereich (Darstellung, wie Masse). */
    startlagen,
    /** [A-32]/[A-33] Bodenblech- und Spannpunktbefunde an Verzahnungen — eigener Blattkasten. */
    verbund,
    /** [N-7] Benannte Fehler (ueberlagerte Bodenbleche, R03 Teil 4) — Vorrang vor offenen Punkten. */
    fehler,
    meldungen,
    hinweise,
    /** [N-7] `fehlerhaft` > `nicht_vollstaendig` > `vollstaendig` (Schluessel von `STAND_TEXT`). */
    stand: fehler.length ? "fehlerhaft" : meldungen.length ? "nicht_vollstaendig" : "vollstaendig",
    /** [N-7]: nur ein mangel- und fehlerfreier Stand wird als vollstaendig ausgegeben. */
    vollstaendig: meldungen.length === 0 && fehler.length === 0,
  };
}

/**
 * Ausdehnung des Blattinhalts in Weltmillimetern: alle Wandrechtecke und — wenn
 * dargestellt — alle Masse. `null` = nichts Verortetes.
 * @param {any} daten @param {{masse?:boolean}} [o]
 */
export function ausdehnung(daten, o) {
  let x_min = Infinity, x_max = -Infinity, y_min = Infinity, y_max = -Infinity;
  const dazu = (a, b, c, d) => {
    x_min = Math.min(x_min, a); y_min = Math.min(y_min, b);
    x_max = Math.max(x_max, c); y_max = Math.max(y_max, d);
  };
  for (const w of daten.waende) {
    if (w.rechteck) dazu(w.rechteck.x_min, w.rechteck.y_min, w.rechteck.x_max, w.rechteck.y_max);
  }
  if (!o || o.masse !== false) {
    // Die Masse liegen bereits als GEMEINSAME Geometrie vor — genau die, mit der
    // gezeichnet wird. Ein zweiter Rechenweg fuer die Ausdehnung koennte davon
    // abweichen und das Blatt beschneiden.
    for (const g of daten.massbilder) {
      if (!g) continue;
      for (const l of [g.v1, g.v2]) {
        for (const q of [g.q1, g.q2, g.q]) {
          if (g.achse === "x") dazu(l, q, l, q); else dazu(q, l, q, l);
        }
      }
    }
  }
  return Number.isFinite(x_min) ? { x_min, y_min, x_max, y_max } : null;
}

// ------------------------------------------- Ueberdeckungsfreie Blasen (#59)
//
// Die Nummernblase steht seit #73 an fester Papier-mm-Stelle quer zur Wand. In einem
// dicht bebauten, bemassten Geschoss liegt sie damit regelmaessig AUF einer anderen
// Blase oder auf einer Masszahl/Masslinie — die Nummer ist dann unlesbar oder nicht
// mehr eindeutig zuzuordnen. Die folgenden Helfer bilden die dafuer noetigen
// Huellflaechen in PAPIER-mm; ausgewichen wird in `lageplanSvg()`.
//
// Alles hier ist FLUECHTIGE Darstellung: gerechnet bei jeder Ausgabe neu, nirgends
// gespeichert, ohne jede Rueckwirkung auf Masswert, Masslinie, Wandgeometrie,
// Massstab, Blattausdehnung oder die Anordnung aus `massTextLayout`.

/** Achsparallele Huellflaeche aus zwei Ecken. */
const _flaeche = (x1, y1, x2, y2) => ({
  x_min: Math.min(x1, x2), x_max: Math.max(x1, x2),
  y_min: Math.min(y1, y2), y_max: Math.max(y1, y2),
});

/** Ueberdecken sich zwei Flaechen? Beruehrung allein ist KEINE Ueberdeckung. */
const _ueberdeckt = (a, b) => !(a.x_min >= b.x_max || b.x_min >= a.x_max
  || a.y_min >= b.y_max || b.y_min >= a.y_max);

/**
 * Huellflaeche der GEZEICHNETEN Masszahl in Papier-mm. Abgeleitet wird sie aus
 * demselben Ankerpunkt (`massAnker`) und demselben Hub (`MASSTEXT_MM`), mit dem die
 * Zahl auch gesetzt wird — ein zweites Textmodell gibt es nicht. In Achse y ist die
 * Zahl um −90° um den Anker gedreht; laengs und quer tauschen deshalb die Seiten.
 *
 * @param {any} p Massgeometrie in Papier-mm @param {string} text die dargestellte Zahl
 * @param {number} [fs] Schriftgroesse @param {number} [hub] Abstand ueber der Linie
 */
function masstextFlaeche(p, text, fs = MASSTEXT_FS_MM, hub = MASSTEXT_MM) {
  const t = massAnker(p, 0).anker;
  const b = Math.max(1, String(text).length) * fs * ZIFFER_BREITE;
  // Von der Grundlinie aus: Oberlaenge nach oben, ein Rest nach unten.
  const oben = hub + fs, unten = hub - fs * 0.25;
  if (p.achse === "x") return _flaeche(t.x - b / 2, t.y - oben, t.x + b / 2, t.y - unten);
  return _flaeche(t.x - oben, t.y - b / 2, t.x - unten, t.y + b / 2);
}

/**
 * Huellflaechen der GEZEICHNETEN Masslinie und ihrer beiden Hilfslinien in Papier-mm
 * — dieselben drei Strecken, die `massPfad(p, 1, …)` zeichnet. Sie gehoeren zur
 * Massdarstellung und werden deshalb mitgeprueft; eine Blase auf der Masslinie ist so
 * wenig lesbar wie eine auf der Zahl.
 */
function masslinienFlaechen(p) {
  const pt = (laengs, quer) => (p.achse === "x" ? { x: laengs, y: quer } : { x: quer, y: laengs });
  const ueber = p.q + 1;                            // derselbe `tick` wie beim Zeichnen
  const seg = (a, b) => _flaeche(
    Math.min(a.x, b.x) - MASS_LINIE_HALB_MM, Math.min(a.y, b.y) - MASS_LINIE_HALB_MM,
    Math.max(a.x, b.x) + MASS_LINIE_HALB_MM, Math.max(a.y, b.y) + MASS_LINIE_HALB_MM);
  return [
    seg(pt(p.v1, p.q1), pt(p.v1, ueber)),
    seg(pt(p.v2, p.q2), pt(p.v2, ueber)),
    seg(pt(p.v1, p.q), pt(p.v2, p.q)),
  ];
}

/**
 * Huellflaeche einer Nummernblase samt ihrer Zahl (Papier-mm). Der Kreis wird als
 * achsparalleles Huellrechteck genommen — konservativ und deterministisch; eine
 * dreistellige Nummer ragt ueber den Kreis hinaus und verbreitert die Flaeche.
 */
function blaseFlaeche(cx, cy, nr) {
  const halb = Math.max(MARKER_R_MM,
    String(nr).length * MARKER_FS_MM * ZEICHEN_BREITE / 2);
  return _flaeche(cx - halb, cy - MARKER_R_MM, cx + halb, cy + MARKER_R_MM);
}

/**
 * Der TATSAECHLICHE Ueberstand der platzierten Nummernblasen ueber den bisherigen
 * Zeichenbereich `[0,0] … [breite,hoehe]` (Papier-mm, je Seite, nie negativ).
 *
 * Warum es das braucht (#59): Kandidat 0 sitzt `MARKER_ABSTAND_MM + MARKER_R_MM`
 * = 6,6 mm vor der Wandkante und damit sicher im `PAD_MM`-Rand (10 mm). Jede
 * Ausweichstufe zieht aber `MARKER_SCHRITT_MM` = 4,6 mm ab — ab der zweiten Stufe
 * laeuft die Blase zwangslaeufig aus dem Blatt und war bisher abgeschnitten. Der
 * Rand wird deshalb NACH der Platzierung um genau das gemessene Mass erweitert.
 *
 * Gemessen wird an den GEZEICHNETEN Blasen, mit derselben Huellflaeche, mit der sie
 * einander ausweichen — Kreis UND Zahl, ein zweites Flaechenmodell gibt es nicht.
 * Ohne Ausweichen ist jeder Wert 0: das Blatt bleibt dann bitgenau das bisherige.
 *
 * @param {Array<{x_min:number,y_min:number,x_max:number,y_max:number}>} blasen
 * @param {number} breite_mm @param {number} hoehe_mm
 */
function blasenRand(blasen, breite_mm, hoehe_mm) {
  let links = 0, oben = 0, rechts = 0, unten = 0;
  for (const f of blasen) {
    links = Math.max(links, -f.x_min);
    oben = Math.max(oben, -f.y_min);
    rechts = Math.max(rechts, f.x_max - breite_mm);
    unten = Math.max(unten, f.y_max - hoehe_mm);
  }
  return { links, oben, rechts, unten };
}

// ------------------------------------------- Gezogene Blasen (Felix 02.12.2026)
//
// In Modul 9 laesst sich jede Nummernblase mit der Maus ziehen. Gespeichert wird ihr
// Versatz von der Wandmitte in Papier-mm (`wand.blase_mm`, `normBlase` in der Mappe).
// Die drei Helfer sind die EINE Rechnung dafuer — benutzt beim Zeichnen und, waehrend des
// Ziehens, von der Bedienung in Modul 9; ein zweites Modell gibt es nicht.

/**
 * Zulaessiger Bereich der Blasenmitte: die ganze Blase samt Zahl bleibt im Zeichenbereich
 * `[0,0] … [breite,hoehe]` (Papier-mm) — sie darf frei liegen, auch auf Waenden und Massen,
 * nur nicht ueber den Rand des Blattes hinaus.
 * @param {number|string} nr @param {number} breite_mm @param {number} hoehe_mm
 */
export function blasenGrenzen(nr, breite_mm, hoehe_mm) {
  const f = blaseFlaeche(0, 0, nr);
  const hx = f.x_max, hy = f.y_max;
  return { x_min: hx, x_max: Math.max(hx, breite_mm - hx),
    y_min: hy, y_max: Math.max(hy, hoehe_mm - hy) };
}

/** Blasenmitte auf die Grenzen klemmen. @returns {{x:number,y:number}} */
export function blaseKlemmen(cx, cy, g) {
  return { x: Math.min(g.x_max, Math.max(g.x_min, cx)), y: Math.min(g.y_max, Math.max(g.y_min, cy)) };
}

/**
 * Fuehrungslinie einer gezogenen Blase: vom Blasenrand zum naechsten Punkt der eigenen
 * Wand (Papier-mm) — sie zeigt damit immer auf die Wand, egal wo die Blase liegt. Liegt die
 * Blase auf der Wand (der Kreis erreicht sie), gibt es keine Linie (`null`).
 * @param {number} cx @param {number} cy @param {{x:number,y:number,w:number,h:number}} r
 */
export function blaseFuehrung(cx, cy, r) {
  const px = Math.min(r.x + r.w, Math.max(r.x, cx));
  const py = Math.min(r.y + r.h, Math.max(r.y, cy));
  const d = Math.hypot(px - cx, py - cy);
  if (d <= MARKER_R_MM) return null;
  return { x1: cx + (px - cx) / d * MARKER_R_MM, y1: cy + (py - cy) / d * MARKER_R_MM, x2: px, y2: py };
}

/**
 * Inhalt einer Blasengruppe `g.lpmarker` (Fuehrungslinie, Kreis, Nummer) — EINE Zeichenkette
 * fuer Blatt, Druck, Export und die Live-Anzeige beim Ziehen in Modul 9.
 * @param {number} cx @param {number} cy @param {{x1:number,y1:number,x2:number,y2:number}|null} linie
 * @param {number|string} nr @param {string} farbe Randfarbe des Kreises (Zustand der Wand)
 */
export function blaseInhaltSvg(cx, cy, linie, nr, farbe) {
  // Fuehrungslinie als Flaeche (03.12.2026: keine Striche im Blatt); Endpunkte als Daten fuer
  // Pruefung und Nachvollzug. Ohne Linie (Blase auf der Wand) entfaellt sie.
  return (linie ? _linienPfad([[linie.x1, linie.y1, linie.x2, linie.y2]], LINIE_MM, FARBE.mittellinie,
    ` class="lpmarker-linie" data-x1="${_n(linie.x1)}" data-y1="${_n(linie.y1)}"`
    + ` data-x2="${_n(linie.x2)}" data-y2="${_n(linie.y2)}"`, { stumpf: true }) : "")
    + `<circle cx="${_n(cx)}" cy="${_n(cy)}" r="${_n(MARKER_R_MM)}" fill="#ffffff" stroke="none"/>`
    + `<path d="${_ringPfad(cx, cy, MARKER_R_MM, LINIE_MM)}" fill="${farbe}" fill-rule="evenodd" stroke="none"/>`
    + `<text x="${_n(cx)}" y="${_n(cy + MARKER_FS_MM * 0.36)}" font-size="${MARKER_FS_MM}"`
    + ` text-anchor="middle"`
    // Zweistellig wie im Wandnamen (Felix 08.12.2026): „03“. Die Flaeche (`blaseFlaeche`)
    // rechnet weiter mit der Zahl — zwei Ziffern passen in den Kreis, die Lage bleibt gleich.
    + ` fill="${FARBE.text}">${_esc(typeof nr === "number" ? wandNrText(nr) : nr)}</text>`;
}

/** Radius der Nummernblase (Papier-mm) — fuer die Bedienung in Modul 9. */
export const BLASE_R_MM = MARKER_R_MM;

/** Flaeche um (dx, dy) verschoben. */
const _schieb = (f, dx, dy) => ({ x_min: f.x_min + dx, x_max: f.x_max + dx,
  y_min: f.y_min + dy, y_max: f.y_max + dy });

/**
 * Ueberdeckungsfreie Lage einer Beschriftung (Felix Bauroth 02.12.2026): Masszahlen, die sich
 * untereinander oder mit anderen Beschriftungen ueberlagern, weichen aus — zuerst LAENGS der
 * Masslinie (abwechselnd beide Richtungen, bis `TEXT_LAENGS_SCHRITTE` Textbreiten), dann QUER
 * nach `seite` in Zeilenschritten. Deterministisch (feste Reihenfolge), reine Darstellung:
 * Masswerte, Masslinien und gespeicherte Lagen bleiben unveraendert. Findet sich keine freie
 * Lage, bleibt die Zahl an ihrem Platz (nur bei absurd dichten Plaenen denkbar).
 *
 * @param {{x_min:number,y_min:number,x_max:number,y_max:number}} f Flaeche an der Ausgangslage
 * @param {'x'|'y'} achse Richtung der Masslinie @param {number} seite quer: -1 oder +1
 * @param {Array<any>} belegt bereits belegte Flaechen
 * @returns {{dx:number, dy:number, f:any}}
 */
function _ausweichen(f, achse, seite, belegt) {
  // Mit Luft (`TEXT_LUFT_MM` je Seite): zwei Zahlen, die sich nur beruehren, laufen bei der
  // kleinen Schrift sonst zu einer zusammen („125625“, Nacharbeit 02.12.2026).
  const lx = achse === "x";
  const lx0 = lx ? TEXT_LUFT_MM : 0, ly0 = lx ? 0 : TEXT_LUFT_MM;
  const frei = (g) => !belegt.some((h) => _ueberdeckt({ x_min: g.x_min - lx0, x_max: g.x_max + lx0,
    y_min: g.y_min - ly0, y_max: g.y_max + ly0 }, h));
  if (frei(f)) return { dx: 0, dy: 0, f };
  const laenge = (lx ? f.x_max - f.x_min : f.y_max - f.y_min) + TEXT_SPALT_MM;
  const dicke = (lx ? f.y_max - f.y_min : f.x_max - f.x_min) + TEXT_SPALT_MM;
  const kand = [];
  for (let i = 1; i <= TEXT_LAENGS_SCHRITTE; i++) kand.push([i * laenge, 0], [-i * laenge, 0]);
  for (let j = 1; j <= TEXT_QUER_SCHRITTE; j++) {
    kand.push([0, j * dicke * (seite < 0 ? -1 : 1)]);
    for (let i = 1; i <= 2; i++) {
      kand.push([i * laenge, j * dicke * (seite < 0 ? -1 : 1)], [-i * laenge, j * dicke * (seite < 0 ? -1 : 1)]);
    }
  }
  for (const [l, q] of kand) {
    const dx = lx ? l : q, dy = lx ? q : l;
    const g = _schieb(f, dx, dy);
    if (frei(g)) return { dx, dy, f: g };
  }
  return { dx: 0, dy: 0, f };
}

/**
 * Duenne Fuehrungslinie einer ausgewichenen Masszahl zurueck zur Mitte ihrer Masslinie —
 * damit die Zahl ihrem Mass eindeutig zugeordnet bleibt. Ohne Versatz entsteht nichts.
 * @param {any} p Massgeometrie (Papier-mm) @param {any} lage Ergebnis von `_ausweichen`
 * @param {string} farbe
 */
function _fuehrung(p, lage, farbe) {
  if (!lage.dx && !lage.dy) return "";
  const lm = (p.v1 + p.v2) / 2;
  const ax = p.achse === "x" ? lm : p.q, ay = p.achse === "x" ? p.q : lm;
  const f = lage.f;
  const bx = Math.min(Math.max(ax, f.x_min), f.x_max), by = Math.min(Math.max(ay, f.y_min), f.y_max);
  return _linienPfad([[ax, ay, bx, by]], LINIE_MM, farbe, ` class="lpmass-fuehrung"`);
}

// ------------------------------------ Automatische Masse und Durchbrueche (02.12.2026)

/**
 * Die automatischen Massketten und die Durchbruch-Textbloecke in PAPIER-mm — EINMAL gerechnet
 * vor der Wandschleife, weil sie an zwei Stellen gebraucht werden: gezeichnet werden sie nach
 * den manuellen Massen, und die Nummernblasen weichen ihnen aus (#59). Die Werte kommen
 * unveraendert aus `daten.autoKetten` (`sembla-automass.js`, dieselbe Rechnung wie im
 * Geschossplan); hier wird nur in Papier-mm platziert.
 *
 * Durchbruch-Textblock (Felix 02.12.2026): Breite, Hoehe und Unterkante (ab Unterkante
 * SEMBLA-Wand) GEGENUEBER der Kette der Wand — x-Wand darunter bzw. darueber, y-Wand daneben,
 * jeweils mittig am Durchbruch und unrotiert. Ueberlappen sich zwei Bloecke einer Wand, rueckt
 * der spaetere nach aussen. Die Lage im Laengsmass steht in der Kette.
 *
 * @param {any} daten Ergebnis von `lageplanDaten`
 * @param {(v:number)=>number} X @param {(v:number)=>number} Y Welt-mm -> Papier-mm
 */
function _autoPapier(daten, X, Y) {
  const abschnitte = [];
  const seiteVon = new Map();
  const wandVon = new Map(daten.waende.map((w) => [w.id, w]));
  for (const k of (daten.autoKetten || [])) {
    seiteVon.set(k.wand, k.seite);
    const lx = k.achse === "x";
    const L = lx ? X : Y, Q = lx ? Y : X;
    const face = Q(k.face);
    // Breitenmass eines Durchbruchs (Abschnitt genau von Kante zu Kante) — in der Oeffnungsfarbe (Tuerkis, 07.12.2026).
    const w = wandVon.get(k.wand);
    const dbSpannen = w && w.rechteck && w.durchbrueche
      ? w.durchbrueche.map((d) => durchbruchLaengs(w.rechteck, w.richtung === "x", d)) : [];
    const istDb = (v1, v2) => dbSpannen.some(([a, b]) => Math.abs(Math.min(a, b) - v1) < 0.5
      && Math.abs(Math.max(a, b) - v2) < 0.5);
    kettenZeilen(k).forEach((z, zi) => {
      const q = face + k.seite * AUTO_ZEILE_MM * (zi + 1);
      for (const ab of z.abschnitte) {
        const raus = ab.fuge ? (ab.fuge === "links" ? -1 : 1) * AUTO_FUGE_RAUS_MM : 0;
        const p = { achse: k.achse, v1: L(ab.v1), v2: L(ab.v2), q1: face, q2: face, q,
          versatz: lx ? { x: raus, y: 0 } : { x: 0, y: raus } };
        abschnitte.push({ k, p, klasse: ab.fuge ? "lpauto-fuge" : z.klasse === "auto-teilmass"
          ? "lpauto-teil" : "lpauto-gesamt", fuge: ab.fuge, text: autoMassText(ab.mass),
          durchbruch: !ab.fuge && z.klasse === "auto-teilmass" && istDb(ab.v1, ab.v2) });
      }
    });
  }
  const bloecke = [];
  for (const w of daten.waende) {
    if (!w.rechteck || !w.durchbrueche || !w.durchbrueche.length || !seiteVon.has(w.id)) continue;
    const r = w.rechteck, lx = w.richtung === "x";
    const s = -(seiteVon.get(w.id) || -1);            // gegenueber der Kette
    const belegt = [];
    for (const d of w.durchbrueche) {
      const [a, b] = durchbruchLaengs(r, lx, d);
      const zeilen = [`B ${d.b_mm} · H ${d.h_mm}`, `UK ${d.uk_mm}`];
      const breite = Math.max(...zeilen.map((t) => t.length)) * DB_FS_MM * ZIFFER_BREITE;
      const hoehe = DB_ZEILE_MM + DB_FS_MM * 1.25;
      let x, y1, anker, f;
      if (lx) {
        const m = (X(a) + X(b)) / 2;
        let stufe = 0;
        while (belegt.some(([v, bis, st]) => st === stufe && m - breite / 2 < bis && m + breite / 2 > v)) stufe++;
        belegt.push([m - breite / 2, m + breite / 2, stufe]);
        x = m; anker = "middle";
        const versatz = DB_ABSTAND_MM + stufe * (hoehe + DB_SPALT_MM);
        y1 = s > 0 ? Y(r.y_max) + versatz + DB_FS_MM
          : Y(r.y_min) - versatz - DB_FS_MM * 0.25 - DB_ZEILE_MM;
        f = _flaeche(m - breite / 2, y1 - DB_FS_MM, m + breite / 2, y1 + DB_ZEILE_MM + DB_FS_MM * 0.25);
      } else {
        const m = (Y(a) + Y(b)) / 2;
        let stufe = 0;
        while (belegt.some(([v, bis, st]) => st === stufe && m - hoehe / 2 < bis && m + hoehe / 2 > v)) stufe++;
        belegt.push([m - hoehe / 2, m + hoehe / 2, stufe]);
        const versatz = DB_ABSTAND_MM + stufe * (breite + 2 * DB_SPALT_MM);
        anker = s > 0 ? "start" : "end";
        x = s > 0 ? X(r.x_max) + versatz : X(r.x_min) - versatz;
        y1 = m - hoehe / 2 + DB_FS_MM;
        f = _flaeche(s > 0 ? x : x - breite, y1 - DB_FS_MM, s > 0 ? x + breite : x,
          y1 + DB_ZEILE_MM + DB_FS_MM * 0.25);
      }
      bloecke.push({ w, d, x, y1, anker, zeilen, flaeche: f, achse: w.richtung, seite: s });
    }
  }
  return { abschnitte, bloecke };
}

/**
 * Die Verzahnungscluster: Gruppen von Wand-Kennungen, die ueber zulaessige Verzahnungen
 * (`daten.verzahnungen`, aus `pruefeGeschoss`) transitiv verbunden sind — in der Reihenfolge
 * ihres ersten Auftretens. Reine Darstellung, nichts wird bewertet.
 * @param {any} daten @returns {string[][]}
 */
export function verzahnungsCluster(daten) {
  /** @type {Map<string,string>} */
  const vater = new Map();
  const wurzel = (id) => {
    let r = id;
    while (vater.get(r) !== r) r = /** @type {string} */ (vater.get(r));
    vater.set(id, r);
    return r;
  };
  const reihe = [];
  for (const v of (daten.verzahnungen || [])) {
    for (const id of [String(v.a), String(v.b)]) {
      if (!vater.has(id)) { vater.set(id, id); reihe.push(id); }
    }
    const ra = wurzel(String(v.a)), rb = wurzel(String(v.b));
    if (ra !== rb) vater.set(rb, ra);
  }
  /** @type {Map<string,string[]>} */
  const gruppen = new Map();
  for (const id of reihe) {
    const r = wurzel(id);
    if (!gruppen.has(r)) gruppen.set(r, []);
    /** @type {string[]} */ (gruppen.get(r)).push(id);
  }
  return [...gruppen.values()];
}

/**
 * Die Verzahnungskennzeichnung des Blattes als SVG-Teile (Papier-mm): je Cluster ein
 * Mittellinienzug aus gefuellten Rechtecken. Ohne Verzahnung entsteht nichts.
 * @param {any} daten @param {(v:number)=>number} X @param {(v:number)=>number} Y
 * @returns {string[]}
 */
function verzahnungSvg(daten, X, Y, breite) {
  const liste = daten.verzahnungen || [];
  if (!liste.length) return [];
  const teile = [];
  const wandVon = new Map(daten.waende.filter((w) => w.rechteck).map((w) => [String(w.id), w]));
  const halb = BREITE_MM / 2;
  const mitte = (v) => ({ x: v.ort_mm.x + halb, y: v.ort_mm.y + halb });
  // Halbe Linienbreite: jedes Teilstueck ragt um sie ueber seine Enden hinaus, damit sich
  // die Stuecke im Verbindungspunkt zu einer scharfen, lueckenlosen Ecke decken.
  const hb = breite / 2;
  for (const ids of verzahnungsCluster(daten)) {
    const rechtecke = [];
    for (const id of ids) {
      const w = wandVon.get(id);
      if (!w) continue;
      const r = w.rechteck, lx = w.richtung === "x";
      const q = lx ? (r.y_min + r.y_max) / 2 : (r.x_min + r.x_max) / 2;
      let l0 = lx ? r.x_min : r.y_min, l1 = lx ? r.x_max : r.y_max;
      for (const v of liste) {
        if (String(v.a) !== id && String(v.b) !== id) continue;
        const c = mitte(v), cl = lx ? c.x : c.y;
        // Verzahntes Ende: der Zug endet im Mittelpunkt der Stelle (dort trifft er die
        // Mittellinie der Partnerwand). Eine durchlaufende Wand bleibt, wie sie ist.
        if (Math.abs(cl - l0) <= BREITE_MM) l0 = cl;
        if (Math.abs(l1 - cl) <= BREITE_MM) l1 = cl;
      }
      // Gefuellte Flaeche fester Papierbreite statt Strich (Nacharbeit 02.12.2026).
      const a = (lx ? X(l0) : Y(l0)) - hb, b = (lx ? X(l1) : Y(l1)) + hb;
      const m = lx ? Y(q) : X(q);
      rechtecke.push(lx
        ? `<rect x="${_n(a)}" y="${_n(m - hb)}" width="${_n(b - a)}" height="${_n(breite)}"`
        : `<rect x="${_n(m - hb)}" y="${_n(a)}" width="${_n(breite)}" height="${_n(b - a)}"`);
    }
    if (!rechtecke.length) continue;
    teile.push(`<g class="lpverzahnung-cluster" data-waende="${_esc(ids.join(" "))}"`
      + ` fill="${VERZAHNUNG.farbe}" stroke="none">`
      + `<title>Verzahnungscluster: ${_esc(ids.map((id) => (wandVon.get(id) || { name: id }).name).join(", "))}`
      + ` — über zulässige Verzahnungen verbunden ([K-13]/[G-10]).</title>`
      + rechtecke.map((r) => `${r}/>`).join("") + `</g>`);
  }
  return teile;
}

// ------------------------------------------------------------------ Zeichnung

/**
 * Die Draufsicht als SVG in Papier-Millimetern (im Druck echt 1:x).
 *
 * @param {any} daten Ergebnis von `lageplanDaten`
 * @param {any} [opts]
 * @returns {{svg:string, inner:string, masstab:number, passt:boolean,
 *            breite_mm:number, hoehe_mm:number, benoetigt:number,
 *            rand:{links:number,oben:number,rechts:number,unten:number},
 *            voll_breite_mm:number, voll_hoehe_mm:number}}
 *   `breite_mm`/`hoehe_mm` sind unveraendert der Zeichenbereich der Zeichnung
 *   selbst; `rand` und `voll_*` sind die AUSGEGEBENE Flaeche einschliesslich des
 *   Blasenueberstands (#59) — `inner` ist in beiden Faellen dieselbe Zeichenkette.
 */
export function lageplanSvg(daten, opts) {
  const o = normOptionen(opts);
  const feld = (BLATT[o.format] || BLATT.a3).feld_mm;
  const a = ausdehnung(daten, o) || {
    x_min: -LEER_FELD_MM / 2, y_min: -LEER_FELD_MM / 2,
    x_max: LEER_FELD_MM / 2, y_max: LEER_FELD_MM / 2,
  };
  const bW = Math.max(GRID_MM, a.x_max - a.x_min), bH = Math.max(GRID_MM, a.y_max - a.y_min);
  const masstab = waehleMasstab(bW, bH, /** @type {any} */ (o.format));
  const benoetigt = Math.max(bW / Math.max(1, feld.w - RAND_X), bH / Math.max(1, feld.h - RAND_Y));

  /** Welt-mm -> Papier-mm. */
  const X = (v) => PAD_MM + (v - a.x_min) / masstab;
  const Y = (v) => PAD_MM + (v - a.y_min) / masstab;
  const S = (v) => v / masstab;
  // Wandbezogene Breiten (03.12.2026): aus der Wanddicke auf dem Papier, s. `_wandBreite`.
  const DICKE = S(BREITE_MM);
  const KANTE_B = _wandBreite(DICKE, KANTE_ANTEIL, KANTE_MAX_MM);
  const VERZ_B = _wandBreite(DICKE, VERZ_ANTEIL, VERZ_MAX_MM);
  const UMRISS_B = _wandBreite(DICKE, UMRISS_ANTEIL, UMRISS_MAX_MM);
  // Deckenanschluss-Kreuz (Felix 07.12.2026): etwas kraeftiger als der Wandumriss.
  const DECKEN_B = DECKEN_FAKTOR * UMRISS_B;
  const MITTEL_B = _wandBreite(DICKE, MITTEL_ANTEIL, MITTEL_MAX_MM);
  const breite_mm = bW / masstab + RAND_X, hoehe_mm = bH / masstab + RAND_Y;

  const teile = [];

  // Das Schraffurmuster (#79, `<defs><pattern>`) ist seit der vierten Runde (03.12.2026)
  // entfallen: die F30-Schraffur ist Vektorgeometrie je Wand (`_schraffurPfad`).

  // ---- Planhintergrund (#80, [N-9]) -------------------------------------
  //
  // ZUERST, damit alles Gezeichnete darueber liegt: SVG malt in Dokumentreihenfolge,
  // Wand-, Seiten-, Marker- und Massknoten folgen unten. Platziert wird ueber
  // GENAU dieselben Abbildungen wie die Wandgeometrie (`X`/`Y`/`S`); der Rahmen
  // selbst ist bereits in Welt-mm und kommt aus `planRahmenMm()` — hier wird kein
  // Massstab nachgerechnet und `ausdehnung()`/`waehleMasstab()` bleiben unberuehrt,
  // das Bild verschiebt also weder Blattmassstab noch Wandlage.
  //
  // Die Deckkraft ist ein ATTRIBUT, kein Stil: die eigenstaendige SVG-Datei traegt
  // kein Stylesheet, und Vorschau, Druck-HTML und Exportdatei entstehen aus genau
  // dieser einen Zeichenkette. Bei 100 % Transparenz entfaellt das Bild ganz —
  // ein unsichtbares Bild waere sonst reine Dateilast.
  const hg = daten.hintergrund;
  if (hg && hg.status === "gesetzt" && hg.url && o.transparenz < 100) {
    const deck = (100 - o.transparenz) / 100;
    // Geklippt auf das Blattfeld: der Plan ist meist groesser als der Wandbestand,
    // und `lageplanSvgDatei()` schiebt diese Zeichnung unter eine Kopfzeile — ohne
    // Klippung ueberdeckte ein Ueberstand Titel und Fusszeile.
    teile.push(`<g class="lpbg">`
      + `<clipPath id="lpbg-clip"><rect x="0" y="0" width="${_n(breite_mm)}"`
      + ` height="${_n(hoehe_mm)}"/></clipPath>`
      + `<image clip-path="url(#lpbg-clip)" href="${_esc(hg.url)}"`
      + ` x="${_n(X(hg.x))}" y="${_n(Y(hg.y))}"`
      + ` width="${_n(S(hg.breite))}" height="${_n(S(hg.hoehe))}"`
      + ` preserveAspectRatio="none" opacity="${_n(deck)}"/></g>`);
  }

  if (o.raster) {
    // Reine Orientierungshilfe im 125-mm-Raster ([G-1]) — nur, wenn sie ueberhaupt
    // lesbar ist; sonst waere es eine graue Flaeche, die Masse verdeckt.
    const w = S(GRID_MM);
    if (w >= 1.2) {
      const d = [];
      for (let g = Math.ceil(a.x_min / GRID_MM); g * GRID_MM <= a.x_max; g++) {
        d.push(`M${_n(X(g * GRID_MM))} ${_n(Y(a.y_min))}V${_n(Y(a.y_max))}`);
      }
      for (let g = Math.ceil(a.y_min / GRID_MM); g * GRID_MM <= a.y_max; g++) {
        d.push(`M${_n(X(a.x_min))} ${_n(Y(g * GRID_MM))}H${_n(X(a.x_max))}`);
      }
      teile.push(_linienPfad(_segmente(d.join("")), LINIE_MM, FARBE.raster, ` class="lpraster"`, { stumpf: true }));
    }
  }

  // Der Geschossursprung ist der einzige Grundbezug ([K-4]) und gehoert damit ins
  // Blatt — seit #76 an seiner GESPEICHERTEN Stelle statt fest bei 0/0. Die
  // Beschriftung bleibt „0/0“: sie benennt den Nullpunkt des MASSSYSTEMS, und
  // genau das ist er auch nach dem Verschieben.
  const u = ursprungPunkt(daten.ursprung);
  if (a.x_min <= u.x && a.x_max >= u.x && a.y_min <= u.y && a.y_max >= u.y) {
    const k = 2.2;
    teile.push(`<g class="lpursprung">`
      + _linienPfad([[X(u.x) - k, Y(u.y), X(u.x) + k, Y(u.y)], [X(u.x), Y(u.y) - k, X(u.x), Y(u.y) + k]],
        LINIE_MM, FARBE.ursprung, "", { stumpf: true })
      + `<text x="${_n(X(u.x) + k + 0.6)}" y="${_n(Y(u.y) - 0.8)}"`
      + ` font-size="1.8" fill="${FARBE.ursprung}">0/0</text></g>`);
  }

  // ---- Massdarstellung in Papier-mm: EINMAL gerechnet (#59) --------------
  //
  // Vorgezogen wird nur die RECHNUNG, nicht die Ausgabe: die Massgruppen entstehen
  // unveraendert nach den Waenden (SVG malt in Dokumentreihenfolge). Gebraucht wird
  // sie hier, weil die Nummernblase den Massen ausweichen muss und diese sonst zum
  // Zeitpunkt ihrer Platzierung noch gar nicht gerechnet waeren. Beide Seiten nutzen
  // damit dieselben Zahlen — ein zweiter Rechenweg koennte auseinanderlaufen.
  const streitig = new Set((daten.ergebnis.widersprueche || [])
    .flatMap((w) => [w.bemassung, w.konflikt_mit]).filter(Boolean));
  const doppelt = new Set((daten.ergebnis.redundanzen || []).map((r) => r.bemassung));
  /**
   * Parallel zu `daten.massbilder`: `null`, wo NICHTS gezeichnet wird (Bemassung
   * ausgeblendet, nicht darstellbar oder Nullmass, s. u.). Nur Gezeichnetes ist ein
   * Hindernis — einem unsichtbaren Mass auszuweichen waere nicht nachvollziehbar.
   */
  const massPapier = daten.massbilder.map((g) => {
    if (!g || !o.masse || g.mass === 0) return null;
    return {
      p: {
        achse: g.achse,
        v1: g.achse === "x" ? X(g.v1) : Y(g.v1), v2: g.achse === "x" ? X(g.v2) : Y(g.v2),
        q1: g.achse === "x" ? Y(g.q1) : X(g.q1), q2: g.achse === "x" ? Y(g.q2) : X(g.q2),
        q: g.achse === "x" ? Y(g.q) : X(g.q),
        versatz: { x: S(g.versatz.x), y: S(g.versatz.y) },
      },
      text: String(g.mass) + (streitig.has(g.id) ? " ⚠" : ""),
    };
  });

  /**
   * Die verorteten Wandrechtecke in PAPIER-mm: EINMAL gerechnet (#89) und vor der
   * Wandschleife, weil sie an zwei Stellen gebraucht werden — gezeichnet wird daraus
   * der Wandknoten, und ausgewichen wird ihnen (s. `hindernisse`). Ein zweiter
   * Rechenweg fuer dasselbe Rechteck koennte auseinanderlaufen und die Blase auf eine
   * Flaeche setzen, die anderswo liegt, als sie geprueft wurde.
   *
   * Vorgezogen wird nur die RECHNUNG, nicht die Ausgabe: die Wandknoten entstehen
   * unveraendert in der Schleife darunter, in Mappenreihenfolge. Unverortete und
   * damit ungezeichnete Eintraege ([N-7]) sind hier wie dort ausgelassen — was nicht
   * im Blatt steht, ist auch kein Hindernis.
   */
  const gezeichnet = [];
  for (const w of daten.waende) {
    if (!w.rechteck) continue;                       // unverortet: gemeldet, nicht gezeichnet
    const r = w.rechteck;
    gezeichnet.push({ w,
      x: X(r.x_min), y: Y(r.y_min), bw: S(r.x_max - r.x_min), bh: S(r.y_max - r.y_min) });
  }

  /**
   * Die Flaechen, denen eine Nummernblase ausweicht: Masszahlen, Masslinien samt
   * Hilfslinien, die WANDFLAECHEN (#89) — und, waehrend der Wandschleife wachsend,
   * die bereits platzierten Blasen.
   *
   * Die Wandflaechen standen bis #89 ausdruecklich NICHT darin („notfalls
   * ueberdeckbar"), weil eine ausgewichene Blase damals aus dem Zeichenbereich lief
   * und abgeschnitten wurde — es haette also Faelle ohne brauchbare Loesung gegeben.
   * Dieser Grund ist entfallen: der ausgegebene Bereich waechst seither um genau den
   * gemessenen Blasenueberstand (`blasenRand`), die Blase darf deshalb so weit nach
   * aussen, wie sie muss. Auf einer Wandflaeche ist die Nummer so wenig lesbar wie
   * auf einer Masszahl — beides ist jetzt gleich behandelt.
   *
   * Aufgenommen wird die achsparallele Wandflaeche selbst. Die FUEHRUNGSLINIE darf
   * Waende weiterhin kreuzen: sie ist ein duenner Strich und traegt keine Schrift;
   * verlangte man auch fuer sie Freiheit, gaebe es bei eingeschlossenen Waenden
   * wieder Faelle ohne Loesung. Hindernis ist allein die Blasenflaeche samt Zahl.
   *
   * Die gespeicherten Darstellungsversaetze `linie_mm`/`text_mm` und die Anordnung
   * aus `massTextLayout` stecken bereits in `daten.massbilder` — sie wirken damit
   * ZUERST und gehen unveraendert in die Pruefung ein.
   */
  const hindernisse = [];
  // Automatische Masse und Durchbruch-Textbloecke (02.12.2026): nur, wenn sie gezeichnet
  // werden — dann sind sie Hindernis wie die manuellen Masse. Ohne `autoMasse` entsteht nichts.
  const auto = o.autoMasse ? _autoPapier(daten, X, Y) : { abschnitte: [], bloecke: [] };

  // ---- Ueberdeckungsfreie Beschriftungen (Felix Bauroth 02.12.2026) -------
  //
  // Alle Masszahlen (manuell, automatisch) und die Durchbruch-Textbloecke werden in fester
  // Reihenfolge gesetzt; eine Beschriftung, die eine schon gesetzte (oder ein Startlagen-
  // Kuerzel) ueberdeckt, weicht aus (`_ausweichen`). Nur die Schriftlage aendert sich — Werte,
  // Masslinien, gespeicherte Lagen und die Anordnung aus `massTextLayout` bleiben, wie sie sind.
  const belegt = [];
  if (o.masse) {
    for (const k of (daten.startlagen || [])) {
      const t = startlageTextLage(k, X(k.anker.x), Y(k.anker.y), STARTLAGE_ABSTAND_MM, STARTLAGE_FS_MM);
      const b = String(k.kuerzel).length * STARTLAGE_FS_MM * 0.6;
      const x0 = t.anker === "middle" ? t.x - b / 2 : t.anker === "end" ? t.x - b : t.x;
      belegt.push(_flaeche(x0, t.y - STARTLAGE_FS_MM, x0 + b, t.y + STARTLAGE_FS_MM * 0.25));
    }
  }
  /** Lage je manueller Masszahl, parallel zu `massPapier`. */
  const massLage = massPapier.map((mp) => {
    if (!mp) return null;
    const lage = _ausweichen(masstextFlaeche(mp.p, mp.text), mp.p.achse, -1, belegt);
    belegt.push(lage.f);
    return lage;
  });
  // Teilmasse vor Gesamtmassen: die inneren Zahlen bleiben eher an ihrem Platz.
  const autoReihe = [...auto.abschnitte].sort((a, b) =>
    (a.klasse === "lpauto-gesamt" ? 1 : 0) - (b.klasse === "lpauto-gesamt" ? 1 : 0));
  for (const ab of autoReihe) {
    ab.lage = _ausweichen(masstextFlaeche(ab.p, ab.text, AUTO_FS_MM, AUTO_TEXT_MM),
      ab.p.achse, ab.k.seite, belegt);
    belegt.push(ab.lage.f);
  }
  for (const bl of auto.bloecke) {
    bl.lage = _ausweichen(bl.flaeche, bl.achse, bl.seite, belegt);
    belegt.push(bl.lage.f);
  }
  for (const [i, mp] of massPapier.entries()) {
    if (!mp) continue;
    hindernisse.push(massLage[i].f, ...masslinienFlaechen(mp.p));
  }
  for (const ab of auto.abschnitte) hindernisse.push(ab.lage.f, ...masslinienFlaechen(ab.p));
  for (const bl of auto.bloecke) hindernisse.push(bl.lage.f);
  // Alle Wandflaechen VOR der Schleife: sonst waere eine erst spaeter gezeichnete
  // Wand fuer eine frueh platzierte Blase kein Hindernis, und die Ueberdeckungs-
  // freiheit haenge an der Mappenreihenfolge.
  for (const g of gezeichnet) {
    hindernisse.push(_flaeche(g.x, g.y, g.x + g.bw, g.y + g.bh));
  }

  /**
   * Die TATSAECHLICH platzierten Blasenflaechen — dieselben Objekte, die auch
   * Hindernis werden. Aus ihnen entsteht nach der Schleife der Ueberstand ueber den
   * Zeichenbereich (#59); gerechnet wird nichts nach, gespeichert wird nichts.
   */
  const blasen = [];

  /**
   * Lage jeder Nummernblase, gerechnet VOR der Wandschleife (Felix Bauroth 02.12.2026).
   * Zuerst die im Lageplan GEZOGENEN Blasen (`w.blase_mm`, Papier-mm relativ zur Wandmitte,
   * auf den Zeichenbereich geklemmt) — sie stehen, wo der Nutzer sie hingelegt hat, auch auf
   * Waenden oder Massen. Danach die automatischen in Mappenreihenfolge, wie bisher (#59/#73/
   * #89); sie weichen auch den gezogenen aus. Ohne gezogene Blase ist das bitgenau der
   * bisherige Ablauf. Die Fuehrungslinie zeigt immer auf die eigene Wand.
   * @type {Map<string, any>}
   */
  const blasenLage = new Map();
  /** Fuer die Bedienung in Modul 9 (Ziehen): je Blase Lage, Bezug und Grenzen. */
  const blasenInfo = [];
  if (o.kennzeichnung) {
    const reihe = [...gezeichnet.filter((g) => g.w.blase_mm), ...gezeichnet.filter((g) => !g.w.blase_mm)];
    for (const { w, x, y, bw, bh } of reihe) {
      const bezug = { x: x + bw / 2, y: y + bh / 2 };
      const rechteck = { x, y, w: bw, h: bh };
      const grenzen = blasenGrenzen(w.nr, breite_mm, hoehe_mm);
      let cx, cy, linie;
      if (w.blase_mm) {
        const k = blaseKlemmen(bezug.x + w.blase_mm.x, bezug.y + w.blase_mm.y, grenzen);
        cx = k.x; cy = k.y;
        linie = blaseFuehrung(cx, cy, rechteck);
      } else {
        const quer = w.richtung !== "y";
        const mitte = (k) => ({
          x: quer ? x + bw / 2 : x - MARKER_ABSTAND_MM - k * MARKER_SCHRITT_MM,
          y: quer ? y - MARKER_ABSTAND_MM - k * MARKER_SCHRITT_MM : y + bh / 2,
        });
        let stufe = 0;
        for (;;) {
          const m = mitte(stufe);
          const f = blaseFlaeche(m.x, m.y, w.nr);
          if (!hindernisse.some((h) => _ueberdeckt(f, h))) break;
          stufe++;
        }
        const m = mitte(stufe);
        cx = m.x; cy = m.y;
        // Ankerpunkt Wandkante, Beginn am Blasenrand (#73) — unveraendert.
        linie = quer ? { x1: cx, y1: cy + MARKER_R_MM, x2: cx, y2: y }
          : { x1: cx + MARKER_R_MM, y1: cy, x2: x, y2: cy };
      }
      // Die eigene Flaeche wird Hindernis fuer die folgenden Blasen; dieselbe Flaeche geht in
      // `blasen` und traegt damit den Ueberstand (#59). Eine gezogene Blase ist geklemmt und
      // traegt deshalb nie zum Ueberstand bei.
      const eigen = blaseFlaeche(cx, cy, w.nr);
      hindernisse.push(eigen);
      blasen.push(eigen);
      blasenLage.set(w.id, { cx, cy, linie });
      blasenInfo.push({ wand: w.id, nr: w.nr, cx, cy, manuell: !!w.blase_mm, bezug, rechteck, grenzen,
        farbe: w.zustand === "fehler" ? FARBE.fehler : FARBE.wand_rand });
    }
  }

  for (const { w, x, y, bw, bh } of gezeichnet) {
    const farbe = w.zustand === "fehler" ? FARBE.fehler : FARBE.wand_rand;
    const st = [`<g class="lpwand z-${w.zustand}" data-wand="${_esc(w.id)}">`,
      `<rect x="${_n(x)}" y="${_n(y)}" width="${_n(bw)}" height="${_n(bh)}"`
      + ` fill="${w.zustand === "fehler" ? FARBE.fehler : FARBE.wand}"`
      + ` fill-opacity="${w.zustand === "fehler" ? ".22" : "1"}" stroke="none">`
      + `<title>${_esc(w.name)}</title></rect>`,
      // Umriss als Flaeche (03.12.2026), schmal und wandbezogen (`UMRISS_B`).
      `<path class="lpumriss" d="${_rahmenPfad(x, y, bw, bh, UMRISS_B)}" fill="${farbe}"`
      + ` fill-rule="evenodd" stroke="none"/>`];
    // Mittellinie gestrichelt: sie ist Bezug ([K-2]), keine Bauteilkante.
    const mx1 = w.richtung === "x" ? x : x + bw / 2, mx2 = w.richtung === "x" ? x + bw : mx1;
    const my1 = w.richtung === "x" ? y + bh / 2 : y, my2 = w.richtung === "x" ? my1 : y + bh;
    st.push(_linienPfad(_strichel([mx1, my1, mx2, my2], 1.2, 0.8), MITTEL_B, FARBE.mittellinie,
      ` class="lpmittellinie"`, { stumpf: true }));
    st.push("</g>");
    teile.push(st.join(""));
    // Brandschutzklassifikation (#79/#89): eigene Gruppe NACH dem Wandknoten und VOR
    // Seitenkanten und Nummernblase — die Schraffur liegt damit auf der Wandflaeche,
    // aber unter V/R-Kante und Blase. Eigene Gruppe (wie #84/#73), damit der
    // Wandknoten selbst unveraendert bleibt. Getragen wird die Unterscheidung ohne
    // Farbe von der Schraffur allein; erklaert wird sie in der Legende (#89), der
    // frueher zusaetzlich gesetzte Kurztext an der Wand ist entfallen.
    //
    // Deshalb entsteht die Gruppe NUR fuer F30: fuer F0 gaebe es nichts zu zeichnen,
    // und eine leere Gruppe waere ein toter Knoten in jeder Ausgabedatei. Ein reines
    // F0-Blatt ist damit bitgenau das Blatt vor #79 — dieselbe Begruendung wie beim
    // Schraffurmuster, das ebenfalls nur entsteht, wenn es gebraucht wird.
    //
    // Sie ist reine Kennzeichnung und haengt deshalb NICHT am Schalter
    // „Wände kennzeichnen" — der gehoert der Nummernblase als Lesehilfe.
    const bk = w.brandklasse ? BRANDKLASSE[w.brandklasse] : null;
    if (bk && bk.schraffur) {
      teile.push(`<g class="lpbrand" data-wand="${_esc(w.id)}"`
        + ` data-brandklasse="${_esc(w.brandklasse)}">`
        + `<path class="lpbrand-flaeche" d="${_schraffurPfad(x, y, bw, bh, SCHRAFFUR_MM, UMRISS_B)}"`
        + ` fill="${bk.farbe}" stroke="none"/></g>`);
    }
    if (w.seiten) {
      // Vorder-/Rueckkante (#84): dieselbe Ableitung wie im Editor (`wandSeiten`),
      // hier nur in Papier-mm umgerechnet. Eigene Gruppe NACH dem Wandknoten (wie
      // die Nummernblase, #73); `data-orientierung` traegt den kanonischen Wert.
      //
      // Der frueher zusaetzlich aussen an jede Kante gesetzte Kennbuchstabe „V"/„R"
      // ist mit #89 ersatzlos ENTFALLEN — aus demselben Grund wie der
      // Brandschutz-Kurztext (s. `BRANDKLASSE`): bei mehreren Waenden je Geschoss
      // stand er zwischen Nummernblase, Massziffern und Nachbarwand und machte das
      // Blatt unlesbar. Der Schluessel steht jetzt EINMAL in der Legende statt an
      // jeder Wand; nachgeschlagen wird die Kante ueber ihre Kennfarbe.
      //
      // Damit traegt das Lageplanblatt die Seiten NUR NOCH farblich. Das weicht
      // bewusst vom Kopfkommentar zu `SEITEN` in `sembla-constraints.js` ab („die
      // Kennzeichnung ist nie nur Farbe") — dort bleibt alles unveraendert, und
      // fuer den Geschosseditor (#84) gilt die Aussage weiter: er setzt seine
      // Kennbuchstaben `seite-kz` unveraendert. Fuer dieses Blatt hat Tibor die
      // rein farbliche Kennzeichnung in #89 ausdruecklich entschieden.
      const sg = [`<g class="lpseiten" data-wand="${_esc(w.id)}"`
        + ` data-orientierung="${_esc(w.seiten.orientierung)}">`];
      for (const [art, s] of [["vorder", w.seiten.vorder], ["rueck", w.seiten.rueck]]) {
        const sf = SEITEN[art];
        // Gefuellte schmale Flaeche statt Strich (02.12.2026). Dritte Runde (03.12.2026, wie im
        // Geschossplan): INNERHALB der Wand, an der Kante anliegend, Breite wandbezogen
        // (`KANTE_B`, ~11 % der Wanddicke) — vorher 0,4 mm mittig auf der Kante, zusammen mit
        // der Mittellinie fast die ganze Wanddicke bei 1:100.
        const ax = X(s.a.x), ay = Y(s.a.y), bx = X(s.b.x), by = Y(s.b.y);
        const laengs = ay === by;
        const innen = laengs ? -Math.sign(s.aussen.y) : -Math.sign(s.aussen.x);
        const fx = laengs ? Math.min(ax, bx) : (innen > 0 ? ax : ax - KANTE_B);
        const fy = laengs ? (innen > 0 ? ay : ay - KANTE_B) : Math.min(ay, by);
        const fw = laengs ? Math.abs(bx - ax) : KANTE_B;
        const fh = laengs ? KANTE_B : Math.abs(by - ay);
        sg.push(`<rect class="lpseite lpseite-${art}" x="${_n(fx)}" y="${_n(fy)}"`
          + ` width="${_n(fw)}" height="${_n(fh)}" fill="${sf.farbe}" stroke="none"/>`);
      }
      sg.push("</g>");
      teile.push(sg.join(""));
    }
    // Durchbrueche (Felix 02.12.2026): weisses Rechteck mit Diagonalkreuz ueber die volle
    // Wanddicke — immer sichtbar wie im Geschossplan, auch schwarz-weiss eindeutig. Eigene
    // Gruppe; ohne Durchbruch entsteht nichts. Tueren und Fenster werden nicht gezeichnet.
    for (const d of (w.durchbrueche || [])) {
      const lx = w.richtung === "x";
      const [a, b] = durchbruchLaengs(w.rechteck, lx, d);
      const x1 = lx ? X(a) : x, x2 = lx ? X(b) : x + bw;
      const y1 = lx ? y : Y(a), y2 = lx ? y + bh : Y(b);
      teile.push(`<g class="lpdurchbruch" data-wand="${_esc(w.id)}"`
        + ` data-durchbruch="${d.g0}-${d.g1}-${d.l0}-${d.l1}"><title>${_esc(durchbruchTitel(d, w.name))}</title>`
        + `<rect x="${_n(x1)}" y="${_n(y1)}" width="${_n(x2 - x1)}" height="${_n(y2 - y1)}"`
        + ` fill="#ffffff" stroke="none"/>`
        + `<path d="${_rahmenPfad(x1, y1, x2 - x1, y2 - y1, LINIE_MM)}" fill="${FARBE.durchbruch}"`
        + ` fill-rule="evenodd" stroke="none"/>`
        + _linienPfad([[x1, y1, x2, y2], [x2, y1, x1, y2]], LINIE_MM, FARBE.durchbruch, "", { stumpf: true })
        + `</g>`);
    }
    // Anschlussfugen je Wandende (Felix 02.12.2026): farbige FLAECHE fester Papierbreite quer
    // ueber die Wanddicke direkt vor der Stirnkante — Stossfuge blau, Brandschutzfuge rot, beide
    // gleich schmal (Nacharbeit 02.12.2026), so lang wie die Wanddicke. Gefuelltes Rechteck statt Strich, damit sie in
    // jedem PDF-Betrachter gleich sichtbar ist. Wie im Geschossplan immer sichtbar; das
    // Fugenmass selbst steht als Teilmass in der automatischen Kette. An einem eigenen
    // Verzahnungsende: keine Fuge.
    for (const ende of /** @type {const} */ (["links", "rechts"])) {
      const typ = w.fugen ? w.fugen[ende] : null;
      if (!typ) continue;
      const min = ende === "links";
      const lx = w.richtung === "x";
      const fb = KANTE_B;
      // Buendig an der Stirnseite, aussen (dritte Runde 03.12.2026: kein Abstand mehr).
      const vor = (kante, s) => (s < 0 ? kante - fb : kante);
      const fx = lx ? vor(min ? x : x + bw, min ? -1 : 1) : x;
      const fy = lx ? y : vor(min ? y : y + bh, min ? -1 : 1);
      const fw = lx ? fb : bw, fh = lx ? bh : fb;
      teile.push(`<g class="lpfuge" data-wand="${_esc(w.id)}" data-fuge="${ende}" data-fugentyp="${typ}">`
        + `<title>${_esc(w.name)}: ${ANSCHLUSSFUGE[typ].name} am ${min ? "Wandanfang" : "Wandende"} `
        + `— Planungsangabe aus Modul 1, Wandlänge unverändert.</title>`
        + `<rect x="${_n(fx)}" y="${_n(fy)}" width="${_n(fw)}" height="${_n(fh)}"`
        + ` fill="${ANSCHLUSSFUGE[typ].farbe}" stroke="none"/></g>`);
    }
    // Deckenanschluesse (Felix Bauroth 07.12.2026), nur mit der Option `decken`: ein ROTES
    // Diagonalkreuz je Punkt, mittig in der Wanddicke und so gross wie sie, Strich etwas
    // kraeftiger als der Wandumriss — als gefuellte Flaeche wie alle Linien des Blattes (gleich in
    // jedem PDF-Betrachter). Ohne Masse und Nummern; liegt in der Wand, die Masse stehen aussen.
    if (o.decken && w.decken && w.decken.length) {
      const segs = [];
      for (const p of w.decken) {
        const ort = deckenanschlussOrt(w.rechteck, w.richtung === "x", p);
        const cx = X(ort.x), cy = Y(ort.y), h = S(ort.halb);
        segs.push([cx - h, cy - h, cx + h, cy + h], [cx + h, cy - h, cx - h, cy + h]);
      }
      teile.push(`<g class="lpdecken" data-wand="${_esc(w.id)}" data-anzahl="${w.decken.length}">`
        + `<title>${_esc(w.name)}: ${w.decken.length === 1 ? "1 Deckenanschluss"
          : `${w.decken.length} Deckenanschlüsse`} (aus Modul 1)</title>`
        + _linienPfad(segs, DECKEN_B, DECKENANSCHLUSS_PLAN.farbe, "", { stumpf: true }) + `</g>`);
    }
    if (o.kennzeichnung) {
      // Aussenliegende Nummernblase mit Fuehrungslinie (#73). Die kurze laufende
      // Nummer (#59) steht NICHT mehr im Wandrechteck — eine 125 mm breite Wand ist
      // bei 1:50 nur 2,5 Papier-mm breit, die Zahl lag also praktisch auf
      // Mittellinie und Nachbarmassen. Die Blase sitzt in festem Papier-mm-Abstand
      // QUER zur Wandrichtung (x-Wand: oberhalb, y-Wand: links) — deterministisch
      // und unrotiert, damit sie bei beiden Richtungen gleich lesbar ist; die
      // Fuehrungslinie laeuft vom Blasenrand auf die Wandkante. Die Blase zeigt die
      // FESTE Wandnummer (die Zahl aus `Wand_<Kuerzel>-<Nr>`); der volle Name steht im
      // `<title>` der Wand, die Blase traegt `data-wand` fuer die eindeutige Zuordnung.
      // Ueberdeckungsfreie Platzierung (#59, seit #89 auch gegen die Wandflaechen).
      // Kandidat 0 ist BITGENAU die Lage von #73; jeder weitere schiebt die Blase auf
      // DERSELBEN Normalen um einen festen Schritt weiter nach aussen (x-Wand nach
      // oben, y-Wand nach links). Ankerpunkt und Richtung der Fuehrungslinie bleiben
      // dabei unveraendert — sie wird nur laenger und zeigt weiter auf dieselbe
      // Wandkante.
      //
      // Die EIGENE Wandflaeche verwirft Kandidat 0 nie: er sitzt
      // `MARKER_ABSTAND_MM + MARKER_R_MM` = 6,6 mm vor der Kante, seine Huelle endet
      // also 2,4 mm davor. Ein Sonderfall „eigene Wand ueberspringen" waere ein
      // zweiter Weg fuer nichts; `_ueberdeckt` bleibt strikt (Beruehrung allein ist
      // keine Ueberdeckung).
      //
      // Terminiert ohne Kappe (wie `massTextLayout`): `hindernisse` ist endlich und
      // beschraenkt, und jeder Schritt bewegt die Flaeche monoton nach aussen —
      // jenseits des am weitesten aussen liegenden Hindernisses ist sie
      // zwangslaeufig frei. Eine feste Obergrenze liesse bei genuegend Nachbarn
      // wieder eine Ueberdeckung zu; dass die Blase dabei aus dem bisherigen
      // Zeichenbereich laeuft, faengt `blasenRand` auf.
      // Gerechnet ist die Lage schon VOR der Wandschleife (`blasenLage`, s. dort): gezogene
      // Blasen zuerst, dann die automatischen in Mappenreihenfolge. Hier wird nur gezeichnet.
      const bl = blasenLage.get(w.id);
      teile.push(`<g class="lpmarker" data-wand="${_esc(w.id)}">`
        + blaseInhaltSvg(bl.cx, bl.cy, bl.linie, w.nr, farbe) + `</g>`);
    }
  }

  // ---- Zulaessige Wandverzahnungen (#83; Darstellung seit 02.12.2026) ------
  //
  // NACH der Wandschleife und VOR den Massen: die Kennzeichnung geht weder in `hindernisse`
  // noch in `blasen` ein (sie traegt keine Schrift), `ausdehnung()` und `waehleMasstab()` sehen
  // sie ebenso wenig. Bewertet wurde die Stelle im Kern (`pruefeGeschoss`); hier wird nur
  // gezeichnet.
  //
  // Felix Bauroth 02.12.2026: kein Kurztext mehr im Plan (er lag quer ueber den Massen; die
  // Namen stehen in der Liste „Verzahnungen" der Seitenspalte). Stattdessen je Cluster (alle
  // ueber zulaessige Verzahnungen verbundenen Waende, transitiv) EINE gemeinsame, schmale
  // Mittellinie in `VERZAHNUNG.farbe` — durchgehend ueber die Verbindungsstelle: ein
  // verzahntes Wandende endet im Mittelpunkt der Stelle, wo es die Mittellinie der Partnerwand
  // trifft. Das Gitterfeld an der Stelle ist seit der Nacharbeit 02.12.2026 entfallen.
  teile.push(...verzahnungSvg(daten, X, Y, VERZ_B));

  if (o.masse) {
    daten.massbilder.forEach((g, i) => {
      if (!g) return;
      // Nullmasse werden NICHT gezeichnet (#59): eine Bemassung mit 0 mm — typisch die
      // Fixierung einer Kante am Geschossursprung ([K-4]) — haette zwei deckungsgleiche
      // Hilfslinien, eine Masslinie ohne Ausdehnung und die Zahl „0" mitten im Plan; sie
      // verdeckt Nachbarmasse und behauptet eine Strecke, die es nicht gibt. Ausgelassen
      // wird die GANZE Gruppe samt `data-bemassung`, damit im Blatt nichts Unsichtbares
      // liegen bleibt. Das ist ausschliesslich Darstellung: das Datum bleibt in
      // `geschoss.bemassungen`, der Loeser wendet es unveraendert an, und `massbilder`
      // behaelt Laenge und Index — die Staffelung der uebrigen Masse bleibt damit
      // bitgenau die des Editors ([N-5]). Verglichen wird strikt gegen exakt 0, damit
      // `null` (kein Mass) seine bestehende Behandlung behaelt.
      if (g.mass === 0) return;
      // Umgerechnet wurde die GEMEINSAME Geometrie schon oben (#59) — Werte, Bezuege,
      // Staffelung, `linie_mm` und `text_mm` stehen damit exakt wie im Editor ([N-5]),
      // und die Nummernblase hat GENAU diese Zahlen gemieden. Ein zweites Umrechnen
      // hier waere ein zweiter Rechenweg fuer dieselbe Darstellung.
      const p = massPapier[i].p;
      const streit = streitig.has(g.id);
      const farbe = streit ? FARBE.fehler : FARBE.mass;
      const lage = massLage[i];
      const t0 = massAnker(p, 0).anker;
      const t = { x: t0.x + lage.dx, y: t0.y + lage.dy };
      const dreh = g.achse === "y" ? ` transform="rotate(-90 ${_n(t.x)} ${_n(t.y)})"` : "";
      teile.push(`<g class="lpmass${streit ? " streit" : ""}${doppelt.has(g.id) ? " redundant" : ""}"`
        + ` data-bemassung="${_esc(g.id)}">`
        + _linienPfad(doppelt.has(g.id) && !streit
          ? _segmente(massPfad(p, 1, _n)).flatMap((sg) => _strichel(sg, 1.4, 0.8))
          : _segmente(massPfad(p, 1, _n)), LINIE_MM, farbe,
          ` class="lpmasslinie" data-d="${massPfad(p, 1, _n)}"`, { stumpf: true })
        + _fuehrung(p, lage, farbe)
        + `<text x="${_n(t.x)}" y="${_n(t.y - MASSTEXT_MM)}" font-size="${MASSTEXT_FS_MM}"`
        + ` text-anchor="middle"`
        // Reine Millimeterzahl ohne Suffix (#64) — genau wie im Editor ([N-5]);
        // die Einheit steht einmal im Schriftfeld.
        + ` fill="${farbe}"${dreh}>${_esc(String(g.mass))}${streit ? " ⚠" : ""}</text></g>`);
    });
  }

  // ---- Automatische Masse (Felix Bauroth 02.12.2026) ----------------------
  //
  // Nach den manuellen Massen, nur mit `autoMasse`: je Wand die Kette aus `sembla-automass.js`
  // (dieselben Werte wie im Geschossplan) — Teilmasse innen, Gesamtmass aussen, Anschlussfugen
  // als eigenes Teilmass mit Zahl in Fugenfarbe —, danach die Textbloecke der Durchbrueche.
  // Gezeichnet wird, was oben schon als Hindernis gedient hat; gerechnet wird nichts neu.
  if (auto.abschnitte.length) {
    const gruppen = new Map();
    for (const ab of auto.abschnitte) {
      if (!gruppen.has(ab.k.wand)) gruppen.set(ab.k.wand, []);
      gruppen.get(ab.k.wand).push(ab);
    }
    const name = (id) => { const w = daten.waende.find((x) => x.id === id); return w ? w.name : id; };
    for (const [id, liste] of gruppen) {
      const k = liste[0].k;
      const st = [`<g class="lpauto" data-auto-wand="${_esc(id)}" data-auto-art="${k.cluster === null ? "frei" : "cluster"}"`
        + ` data-auto-seite="${k.seite}"><title>Automatische Bemaßung „${_esc(name(id))}“ — `
        + (k.cluster === null ? "freistehend: Wandlänge mit Kanten der Durchbrüche"
          : "Verzahnungscluster: Teilmaße bis zu den Oberflächen der verzahnten Wände und den "
            + "Durchbruchkanten, außen das Gesamtmaß")
        + " (mm, Wandkanten). Reine Anzeige, keine Bemaßung.</title>"];
      for (const ab of liste) {
        const t0 = massAnker(ab.p, 0).anker;
        const t = { x: t0.x + ab.lage.dx, y: t0.y + ab.lage.dy };
        const dreh = ab.p.achse === "y" ? ` transform="rotate(-90 ${_n(t.x)} ${_n(t.y)})"` : "";
        const farbe = ab.fuge ? ANSCHLUSSFUGE[k.fugenArt[ab.fuge]].farbe
          : ab.durchbruch ? FARBE.durchbruch : FARBE.auto;
        st.push(_linienPfad(_segmente(massPfad(ab.p, k.seite * AUTO_TICK_MM, _n)), LINIE_MM,
          ab.durchbruch ? FARBE.durchbruch : FARBE.auto, ` class="lpauto-linie"`, { stumpf: true })
          + _fuehrung(ab.p, ab.lage, farbe)
          + `<text class="${ab.klasse}${ab.durchbruch ? " lpauto-durchbruch" : ""}"`
          + `${ab.fuge ? ` data-fuge="${ab.fuge}" data-fugenart="${k.fugenArt[ab.fuge]}"` : ""}`
          + ` x="${_n(t.x)}" y="${_n(t.y - AUTO_TEXT_MM)}" font-size="${AUTO_FS_MM}" text-anchor="middle"`
          + ` fill="${farbe}"${dreh}>${_esc(ab.text)}</text>`);
      }
      st.push("</g>");
      teile.push(st.join(""));
    }
  }
  for (const bl of auto.bloecke) {
    teile.push(`<g class="lpdurchbruch-text" data-wand="${_esc(bl.w.id)}"`
      + ` data-durchbruch="${bl.d.g0}-${bl.d.g1}-${bl.d.l0}-${bl.d.l1}">`
      + `<title>${_esc(durchbruchTitel(bl.d, bl.w.name))}</title>`
      + bl.zeilen.map((z, i) => `<text x="${_n(bl.x + bl.lage.dx)}" y="${_n(bl.y1 + bl.lage.dy + i * DB_ZEILE_MM)}"`
        + ` font-size="${DB_FS_MM}" text-anchor="${bl.anker}" fill="${FARBE.durchbruch}">${_esc(z)}</text>`).join("")
      + `</g>`);
  }

  // ---- Startlage der Verzahnung (L1/L2, Felix Bauroth 30.11.2026) --------
  //
  // Je Wand und Verzahnungsbereich ein Kuerzel neben dem Feld auf der Seite der eigenen Wand,
  // ausserhalb der Wandflaeche (Lage aus `startlagenKuerzel`/`startlageTextLage`, dieselbe wie
  // im Geschossplan). Behandelt wie eine Bemassung: nur mit Option `masse`. Wie die
  // Verzahnungskennzeichnung NACH der Wandschleife — kein Hindernis fuer die Nummernblasen,
  // ohne Einfluss auf Ausdehnung und Massstab. Ohne Verzahnungsbereich entsteht nichts.
  if (o.masse) {
    for (const k of (daten.startlagen || [])) {
      const t = startlageTextLage(k, X(k.anker.x), Y(k.anker.y), STARTLAGE_ABSTAND_MM, STARTLAGE_FS_MM);
      const farbe = k.kollision ? FARBE.fehler : VERZAHNUNG.farbe;
      teile.push(`<g class="lpstartlage${k.kollision ? " kollision" : ""}" data-wand="${_esc(k.wand)}"`
        + ` data-raster="${k.g0}-${k.g1}"><title>${_esc(k.name)}, Raster ${k.g0}–${k.g1}: `
        + `${_esc(k.text)}${k.kollision ? ` — gleiche Startlage wie „${_esc(k.name_gleich)}“: `
          + "Kollision ([K-13]/[A-32])" : ""}</title>`
        + `<text x="${_n(t.x)}" y="${_n(t.y)}" font-size="${STARTLAGE_FS_MM}" font-weight="700"`
        + ` text-anchor="${t.anker}" fill="${farbe}">${k.kuerzel}</text></g>`);
    }
  }

  const inner = teile.join("");

  // ---- Ausgegebener Zeichenbereich (#59) ---------------------------------
  //
  // Erst JETZT steht fest, wie weit die Nummernblasen ausgewichen sind. Der Bereich
  // waechst um genau ihren gemessenen Ueberstand — und zwar AUSSCHLIESSLICH am
  // Wurzelelement: die viewBox bekommt einen negativen Ursprung, jede Zeichen-
  // koordinate in `inner` bleibt damit unangetastet. Wandlagen, Bemassungen,
  // Marker, Planhintergrund (samt seiner Klippung auf `breite_mm`/`hoehe_mm`) und
  // Schriftfeld behalten so ihre Lage, und ohne Ueberstand ist die Zeichenkette
  // bitgenau die bisherige.
  //
  // Was ausdruecklich NICHT geschieht: `ausdehnung()` und `waehleMasstab()` sehen
  // die Blasen nach wie vor nicht — der gewaehlte Massstab bleibt unveraendert. Ein
  // Rueckgriff waere zirkulaer (Massstab bestimmt die Blasenlage, die Blasenlage
  // bestimmte den Massstab).
  const rand = blasenRand(blasen, breite_mm, hoehe_mm);
  const voll_breite_mm = breite_mm + rand.links + rand.rechts;
  const voll_hoehe_mm = hoehe_mm + rand.oben + rand.unten;
  const vbX = rand.links ? -rand.links : 0, vbY = rand.oben ? -rand.oben : 0;

  // [N-8]: Passt es selbst im groebsten Massstab nicht, bleibt der Massstab in der
  // Reihe und das Blatt sagt es. Beschnitten oder gekachelt wird NICHTS — die
  // Zeichnung bleibt vollstaendig, auch wenn sie dann ueber das Feld hinausragt.
  // Geprueft wird die TATSAECHLICH ausgegebene Flaeche: ein zu breiter Blasenrand
  // laesst das Blatt die Zeichnung ebenso herunterskalieren wie ein zu grobes
  // Geschoss, und dann waere ein unkommentiertes „1 : x" im Schriftfeld unwahr.
  // Bewusst als Konjunktion: ohne Ueberstand ist das bitgenau der bisherige
  // Ausdruck, ohne jede Fliesskomma-Umformung.
  const passt = benoetigt <= masstab
    && (rand.links + rand.oben + rand.rechts + rand.unten === 0
      || (voll_breite_mm <= feld.w && voll_hoehe_mm <= feld.h));

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${_n(vbX)} ${_n(vbY)}`
    + ` ${_n(voll_breite_mm)} ${_n(voll_hoehe_mm)}"`
    + ` width="${_n(voll_breite_mm)}mm" height="${_n(voll_hoehe_mm)}mm" class="lpdraw">`
    + `<rect x="${_n(vbX)}" y="${_n(vbY)}" width="${_n(voll_breite_mm)}"`
    + ` height="${_n(voll_hoehe_mm)}" fill="#ffffff"/>`
    + inner + `</svg>`;
  return { svg, inner, masstab, passt, breite_mm, hoehe_mm, benoetigt,
    rand, voll_breite_mm, voll_hoehe_mm, blasen: blasenInfo };
}

// -------------------------------------------------------------- Blattbausteine

/** Titel des Blattes — Projekt, Gebaeude, Geschoss, Massstab. */
export function lageplanTitel(daten, masstab) {
  return `Positionsplan ${daten.geschoss.name} · ${daten.gebaeude.name} · ${daten.projekt.name}`
    + ` — 1 : ${masstab}`;
}

/**
 * Der EINE Feldsatz des Zeichnungskopfs (#59) — neun Angaben in fester Reihenfolge,
 * mehr braucht es nicht, um einen Lageplan eindeutig zu identifizieren. Bauherrschaft,
 * Planverfasser, Phase, Zeichner und Blattformat stehen deshalb NICHT mehr auf dem
 * Blatt; sie bleiben in `mappe.projekt.kopfdaten` erhalten und erscheinen weiter im
 * Schriftfeld der Wandzeichnung (Modul 7). Der kuerzere Kopf gibt seine Hoehe an
 * Draufsicht und Wandliste zurueck (`.lpsheet` hat `grid-template-rows:1fr auto`).
 *
 * Diese Liste ist die gemeinsame Quelle von `schriftfeldHtml()` (Blatt) UND
 * `lageplanSvgDatei()` (eigenstaendige Datei): beide stellen GENAU sie dar, nur
 * verschieden. Es gibt keinen zweiten Feldsatz und keine zweite Datenquelle —
 * gelesen wird ausschliesslich `daten` aus `lageplanDaten()` (und damit
 * `mappe.projekt.kopfdaten`, [N-6]/[L-11]) und der uebergebene Massstab.
 *
 * @param {any} daten Ergebnis von `lageplanDaten` (`_passt` optional, s. `blattHtml`)
 * @param {number} masstab
 * @returns {Array<{k:string, v:string, warn?:boolean}>} leerer `v` = Feld bleibt leer
 */
export function kopfFelder(daten, masstab) {
  const k = daten.kopfdaten || {};
  return [
    { k: "Projekt", v: _leer(daten.projekt.name) },
    { k: "Gebäude", v: _leer(daten.gebaeude.name) },
    { k: "Geschoss", v: _leer(daten.geschoss.name) },
    { k: "Planinhalt", v: PLANINHALT },
    // Plan-Nr. und Index sind die einzigen OPTIONALEN Felder: fehlen sie, bleibt die
    // Zelle leer ([N-7] im Kleinen — nichts erfinden, auch keine Kennung).
    { k: "Plan Nr.", v: _leer(k.plan_nr) },
    { k: "Index", v: _leer(k.index) },
    { k: "Maßstab", v: `1 : ${masstab}${daten._passt === false ? " (Blatt zu klein)" : ""}` },
    // Die EINE Einheitenangabe der Ausgabe (#64): die Maßzahlen in der Zeichnung
    // sind reine Millimeterwerte und tragen deshalb kein Suffix.
    { k: "Einheit", v: "mm" },
    { k: "Stand", v: standText(daten), warn: !daten.vollstaendig },
  ];
}

/**
 * [N-7] Die drei Staende des Blattes und ihr EINER Wortlaut (Badge in Modul 9, Schriftfeld,
 * Fusszeile der SVG-Datei). `fehlerhaft` hat Vorrang vor `nicht vollstaendig` (R03 Teil 4).
 */
export const STAND_TEXT = Object.freeze({
  vollstaendig: "vollständig",
  nicht_vollstaendig: "nicht vollständig",
  fehlerhaft: "fehlerhaft",
});

/**
 * Stand eines Blattes als Text. Ein Datenstand ohne `stand` (aelterer Aufrufer) faellt auf
 * `vollstaendig` zurueck — so bleibt jede bisherige Ausgabe bitgleich.
 * @param {any} daten
 */
export function standText(daten) {
  const st = daten && daten.stand ? daten.stand
    : (daten && daten.vollstaendig ? "vollstaendig" : "nicht_vollstaendig");
  return STAND_TEXT[st] || STAND_TEXT.nicht_vollstaendig;
}

/**
 * Schriftfeld des Blattes — die HTML-Darstellung von `kopfFelder()`. Die Felder
 * stehen zu zweit in einer Spalte und damit in ZWEI statt drei Zeilen; genau daraus
 * entsteht die zurueckgewonnene Blattflaeche.
 *
 * `opts` bleibt Teil der Signatur (Aufruf aus `blattHtml`), wird aber nicht mehr
 * gebraucht: das Blattformat steht nicht mehr im Kopf.
 */
export function schriftfeldHtml(daten, masstab, opts) {          // eslint-disable-line no-unused-vars
  const felder = kopfFelder(daten, masstab);
  const row = (f) => `<div class="lptb-row"><div class="k">${_esc(f.k)}</div>`
    + `<div class="v${f.warn ? " warn" : ""}">${_esc(f.v)}</div></div>`;
  let spalten = "";
  for (let i = 0; i < felder.length; i += 2) {
    spalten += `<div class="col">${felder.slice(i, i + 2).map(row).join("")}</div>`;
  }
  return `<div class="lptitleblock">${spalten}</div>`;
}

/**
 * Legendentext der Nummernblase — EIN Wortlaut fuer Vorschau/Druck/Export und das
 * Zeichnungs-PDF (`sembla-zeichnungspdf.js`).
 */
export const NUMMERNBLASE_TEXT = "Nummernblase: feste Wandnummer — Wandname Wand_<Geschosskürzel>-<Nummer>";

/** Legende des Darstellungsschluessels. */
export function legendeHtml() {
  const i = (c, cls) => `<i class="${cls || ""}" style="background:${c}"></i>`;
  return `<div class="lplegende">`
    + `<span>${i(FARBE.wand, "plate")}Wand (125 mm breit)</span>`
    + `<span>${i(FARBE.mittellinie)}Mittellinie (Bezug, [K-2])</span>`
    // #84/#89: Vorder-/Rueckkante. Das Blatt traegt seit #89 KEINE Kennbuchstaben
    // mehr an der Wand; hier stuende ein Kuerzel deshalb fuer nichts und ist mit
    // entfallen. Nachgeschlagen wird ueber die Kennfarbe, benannt wird die Seite
    // in Worten.
    + `<span>${i(SEITEN.vorder.farbe)}Kante in Kennfarbe: `
    + `${SEITEN.vorder.name} der Wand</span>`
    + `<span>${i(SEITEN.rueck.farbe)}Kante in Kennfarbe: `
    + `${SEITEN.rueck.name} der Wand</span>`
    // #79: Brandschutzklassifikation — beide Klassen benannt, und das
    // unterscheidende Merkmal steht IN WORTEN dabei, damit der Schluessel auch im
    // Schwarz-Weiss-Ausdruck traegt. Der Zusatz sagt, was die Angabe nicht ist.
    + `<span>${i(BRANDKLASSE.F0.farbe)}<b>${BRANDKLASSE.F0.kuerzel}</b> `
    + `${BRANDKLASSE.F0.name} — Wandfläche ${BRANDKLASSE.F0.merkmal}</span>`
    + `<span>${i(BRANDKLASSE.F30.farbe, "plate")}<b>${BRANDKLASSE.F30.kuerzel}</b> `
    + `${BRANDKLASSE.F30.name} — Wandfläche ${BRANDKLASSE.F30.merkmal} `
    + `(Planungskennzeichnung, kein Nachweis)</span>`
    + `<span>${i(FARBE.mass)}treibende Bemaßung ([K-3])</span>`
    // Die Nummernblase traegt seit dem Entscheid vom 03.11.2026 die FESTE Wandnummer —
    // die Zahl aus dem Wandnamen; die fruehere Wandtabelle als Schluessel ist entfallen.
    + `<span><b>1</b> ${_esc(NUMMERNBLASE_TEXT)}</span>`
    + `<span>${i(FARBE.fehler, "plate")}Widerspruch / Kollision ([K-6]/[K-13])</span>`
    + `</div>`;
}

/** Titel des Zusatzkastens der Legende (02.12.2026) — Blatt und Zeichnungs-PDF. */
export const ZUSATZ_LEGENDE_TITEL = "Maße, Fugen, Durchbrüche und Verzahnung";

/**
 * Die BEDINGTEN Legendeneintraege (Felix Bauroth 02.12.2026) als Datenliste — EINE Quelle fuer
 * das Blatt (`zusatzLegendeHtml`) und das Zeichnungs-PDF (`sembla-zeichnungspdf.js`). Ein
 * Eintrag steht nur da, wenn das Blatt ihn auch zeigt: Anschlussfugen je vorkommender Art,
 * Durchbruch, wenn eine Wand einen traegt, und die automatische Masskette nur mit `autoMasse`.
 * Gibt es nichts davon, ist die Liste leer und das Blatt bleibt bitgenau das bisherige.
 * @param {any} daten @param {any} [opts]
 * Seit 07.12.2026 auch der Deckenanschluss (`kreuz`), nur mit der Option `decken`.
 * @returns {Array<{form:'bar'|'durchbruch'|'kreuz', farbe:string, text:string}>}
 */
export function zusatzLegende(daten, opts) {
  const o = normOptionen(opts);
  const ws = (daten && daten.waende ? daten.waende : []).filter((w) => w.rechteck);
  const fugen = new Set(ws.flatMap((w) => (w.fugen ? [w.fugen.links, w.fugen.rechts] : [])).filter(Boolean));
  const db = ws.some((w) => w.durchbrueche && w.durchbrueche.length);
  const aus = [];
  if (o.autoMasse && (daten.autoKetten || []).length) {
    aus.push({ form: "bar", farbe: FARBE.auto, text: "automatische Maßkette (Wandkanten, "
      + "Durchbruchkanten, Anschlussfugen) — reine Anzeige, keine Bemaßung" });
  }
  for (const typ of /** @type {const} */ (["stoss", "brandschutz"])) {
    if (!fugen.has(typ)) continue;
    aus.push({ form: "bar", farbe: ANSCHLUSSFUGE[typ].farbe, text: `Anschlussfuge: `
      + `${ANSCHLUSSFUGE[typ].name} — ${typ === "stoss" ? "blaue" : "rote"} schmale Fläche am Wandende`
      + (o.autoMasse ? `, Maß ${autoMassText(ANSCHLUSSFUGE_MM[typ])} in der Kette` : "") });
  }
  if (db) {
    aus.push({ form: "durchbruch", farbe: FARBE.durchbruch, text: "Durchbruch (türkis: weiß mit "
      + "Diagonalkreuz)" + (o.autoMasse ? " — Breitenmaß, B · H und UK in mm türkis, UK ab "
      + "Unterkante SEMBLA-Wand" : "") });
  }
  // Deckenanschluss (Felix 07.12.2026): nur mit der Option und nur, wenn eine Wand einen traegt.
  // Rot heisst im Blatt auch „Widerspruch/Kollision“ — der Eintrag nennt deshalb Form und „kein Fehler“.
  if (o.decken && ws.some((w) => w.decken && w.decken.length)) {
    aus.push({ form: "kreuz", farbe: DECKENANSCHLUSS_PLAN.farbe, text: `${DECKENANSCHLUSS_PLAN.name}: `
      + "rotes Kreuz in der Wand je Anschlusspunkt (Lage aus Modul 1) — kein Fehler" });
  }
  // 02.12.2026: zulaessige Verzahnung — gemeinsame gruene Mittellinie je Cluster (ohne Symbol).
  if ((daten.verzahnungen || []).length) {
    aus.push({ form: "bar", farbe: VERZAHNUNG.farbe, text: `${VERZAHNUNG.name}: `
      + `${VERZAHNUNG.merkmal} (Wandnamen unter „Verzahnungen")` });
  }
  return aus;
}

/**
 * Der Zusatzkasten der Legende als HTML — nur vorhanden, wenn `zusatzLegende` etwas liefert.
 * @param {any} daten @param {any} [opts]
 */
export function zusatzLegendeHtml(daten, opts) {
  const liste = zusatzLegende(daten, opts);
  if (!liste.length) return "";
  const marke = (e) => (e.form === "durchbruch"
    ? `<i class="plate lpdb-marke" style="background:#fff;outline:1px solid ${e.farbe}"></i>`
    : e.form === "kreuz"
      ? `<i class="plate lpdc-marke" style="background:transparent;background-image:`
        + `linear-gradient(45deg,transparent 40%,${e.farbe} 40% 60%,transparent 60%),`
        + `linear-gradient(-45deg,transparent 40%,${e.farbe} 40% 60%,transparent 60%)"></i>`
      : `<i style="background:${e.farbe}"></i>`);
  return `<div class="lpbox lpzusatz"><h4>${_esc(ZUSATZ_LEGENDE_TITEL)}</h4><div class="lplegende">`
    + liste.map((e) => `<span>${marke(e)}${_esc(e.text)}</span>`).join("")
    + `</div></div>`;
}

/**
 * Der Planhintergrund als Blattangabe (#80, [N-9]). Ist dem Geschoss gar kein Plan
 * hinterlegt, entsteht KEIN Kasten — dann gibt es nichts zu berichten, und das Blatt
 * bleibt bitgenau das bisherige. In allen anderen Faellen steht hier, ob der
 * Hintergrund gezeichnet ist, und wenn nicht, WARUM nicht.
 *
 * Das ist eine Angabe, kein Mangel: die Vollstaendigkeit ([N-7]) bleibt unberuehrt.
 * @param {any} daten @param {any} [opts] normalisierte Optionen (fuer die Transparenz)
 */
export function hintergrundHtml(daten, opts) {
  const hg = daten && daten.hintergrund ? daten.hintergrund : normHintergrund(null);
  if (hg.status === "keiner") return "";
  const o = normOptionen(opts);
  const gezeigt = hg.status === "gesetzt" && o.transparenz < 100;
  const zusatz = hg.status !== "gesetzt" ? ""
    : gezeigt
      ? ` Dargestellt mit ${_fmt(o.transparenz)} % Transparenz${hg.name ? ` (${_esc(hg.name)})` : ""}.`
      : " Die Transparenz steht auf 100 % — der Hintergrund ist deshalb ausgeblendet.";
  return `<div class="lpbox"><h4>Planhintergrund</h4>`
    + `<p class="lpbg-info">${_esc(hg.text)}${zusatz}</p></div>`;
}

/**
 * Die zulaessigen Wandverzahnungen als Blattangabe (#83). Gibt es keine, entsteht
 * KEIN Kasten — dann waere es eine Aussage ueber etwas, das es nicht gibt, und das
 * Blatt bleibt bitgenau das bisherige.
 *
 * Genannt wird jede Stelle mit BEIDEN Wandnamen: eine Ueberlagerung, die keine
 * Kollisionsmeldung mehr erzeugt, darf nicht kommentarlos verschwinden. Das ist eine
 * Angabe, kein Mangel — die Vollstaendigkeit ([N-7]) bleibt unberuehrt.
 */
/**
 * [A-32]/[A-33] Kasten „Verzahnung – Bodenblech und Spannpunkt": ueberlagerte Bodenbleche und
 * geteilte Spannpunkte je Wandpaar. Nur vorhanden, wenn es einen Befund gibt — sonst bleibt das
 * Blatt bitgenau das bisherige. Vorschau, Druck und Export tragen ihn ueber `blattHtml`.
 * @param {any} daten
 */
export function verbundHtml(daten) {
  const liste = (daten && daten.verbund) || [];
  if (!liste.length) return "";
  return `<div class="lpbox lpverbund"><h4>Verzahnung – Bodenblech und Spannpunkt</h4>`
    + `<ul class="lpverz-liste">`
    + liste.map((e) => e.fehler
      // R03 Teil 4: ein Fehler steht als solcher da — Wort statt nur Farbe (Schwarz-Weiss-Druck).
      ? `<li class="fehler">✖ <b>Fehler:</b> ${_esc(e.text)}</li>`
      : `<li${e.warnung ? ' class="warn"' : ""}>${e.warnung ? "⚠ " : ""}${_esc(e.text)}</li>`).join("")
    + `</ul></div>`;
}

export function verzahnungHtml(daten) {
  const liste = (daten && daten.verzahnungen) || [];
  if (!liste.length) return "";
  const zeilen = liste.map((v) => `<li>„${_esc(v.name_a)}“ und „${_esc(v.name_b)}“ `
    + `— Rasterfeld ${_esc(v.raster.a)} bzw. ${_esc(v.raster.b)}</li>`).join("");
  return `<div class="lpbox"><h4>Verzahnungen</h4>`
    + `<p class="lpverz-info">Diese Wände greifen an ihren Verzahnungsbereichen `
    + `ineinander — zulässige Verbindung, keine Kollision ([K-13]/[G-10]). Im Plan ist `
    + `die Stelle als ${_esc(VERZAHNUNG.merkmal)} gekennzeichnet.</p>`
    + `<ul class="lpverz-liste">${zeilen}</ul></div>`;
}

/**
 * Das komplette Lageplanblatt als HTML-Baustein. Vorschau (Modul 9) und Export
 * nutzen GENAU diese Funktion — es gibt keine zweite Blatt-/Zeichenlogik (Muss 9).
 *
 * @param {any} daten @param {any} [opts]
 * @returns {{html:string, svg:string, masstab:number, passt:boolean, benoetigt:number,
 *            format:string, optionen:any}}
 */
export function blattHtml(daten, opts) {
  const o = normOptionen(opts);
  const z = lageplanSvg(daten, o);
  const mit = { ...daten, _passt: z.passt };
  const html = `<div class="lpsheet fmt-${o.format}${o.wasserzeichen ? " wm" : ""}">`
    + (o.wasserzeichen ? `<div class="lpwm"><span>Vorabzug</span></div>` : "")
    + `<div class="lpdrawbox"><div class="lpcap">${_esc(lageplanTitel(daten, z.masstab))}</div>`
    // Zwei GETRENNTE Gruende, warum die Zeichnung nicht ins Feld passt — sie haben
    // verschiedene Auswege und deshalb verschiedene Texte. Der Massstabsfall steht
    // unveraendert; der zweite kommt mit #59 dazu: der Massstab reicht, aber die
    // ausgewichenen Nummernblasen brauchen mehr Rand, als das Feld hergibt. Ein
    // gemeinsamer Text behauptete ein zu grosses Geschoss, das es nicht gibt.
    + (z.passt ? "" : z.benoetigt > z.masstab
      ? `<div class="lpzugross">Das Geschoss ist für dieses Blatt <b>zu groß</b>: `
      + `selbst 1 : ${MASSSTAEBE[MASSSTAEBE.length - 1]} genügt nicht `
      + `(benötigt wären 1 : ${Math.ceil(z.benoetigt)}). Die Zeichnung bleibt vollständig und wird `
      + `weder beschnitten noch gekachelt — der Ausdruck ist dann aber <b>nicht maßstabsgetreu</b>. `
      + `Größeres Blattformat wählen oder das Geschoss fachlich teilen ([N-8]).</div>`
      : `<div class="lpzugross">Der Maßstab 1 : ${z.masstab} passt, aber die ausgewichenen `
      + `<b>Nummernblasen</b> brauchen mehr Zeichnungsrand, als dieses Blattfeld hergibt `
      + `(${_fmt(z.voll_breite_mm, 1)} × ${_fmt(z.voll_hoehe_mm, 1)} mm bei einem Feld von `
      + `${_fmt((BLATT[o.format] || BLATT.a3).feld_mm.w)} × `
      + `${_fmt((BLATT[o.format] || BLATT.a3).feld_mm.h)} mm). Jede Blase bleibt vollständig `
      + `sichtbar und wird nicht beschnitten — der Ausdruck ist dann aber <b>nicht `
      + `maßstabsgetreu</b>. Größeres Blattformat wählen ([N-8]).</div>`)
    + `<div class="lpsvg">${z.svg}</div></div>`
    + `<aside class="lpside">`
    // Die fruehere Wandtabelle „Wände im Geschoss" (Nr. | Wand | Höhe) ist mit dem
    // Entscheid vom 03.11.2026 ersatzlos entfallen: die Blase traegt die feste
    // Wandnummer, die im Wandnamen steht — ein Schluessel ist nicht mehr noetig.
    + `<div class="lpbox"><h4>Darstellung</h4>${legendeHtml()}</div>`
    // 02.12.2026: Anschlussfugen, Durchbrueche und automatische Masse — nur, wenn das Blatt
    // sie zeigt; sonst bleibt es bitgenau das bisherige.
    + zusatzLegendeHtml(daten, o)
    // #80/[N-9]: nur vorhanden, wenn dem Geschoss ein Plan hinterlegt ist — sonst
    // waere es ein Kasten ueber eine Sache, die es nicht gibt.
    + hintergrundHtml(daten, o)
    // #83: ebenso — nur vorhanden, wenn der Kern wirklich eine zulaessige Verzahnung
    // ausweist. Ohne sie bleibt das Blatt bitgenau das bisherige.
    + verzahnungHtml(daten)
    // [A-32]/[A-33] ebenso nur mit Befund: Bodenblech-Ueberlagerung und geteilte Spannpunkte.
    + verbundHtml(daten)
    // Der fruehere Block „Vollstaendigkeit" ist mit #73 ersatzlos entfallen: das
    // Blatt ist Ausfuehrungsunterlage, keine Pruefliste. [N-7] bleibt gewahrt —
    // das Schriftfeld weist den Stand aus, und `daten.meldungen`/`hinweise` stehen
    // Aufrufern (Modul-9-Seitenleiste) unveraendert zur Verfuegung.
    + `</aside>`
    + schriftfeldHtml(mit, z.masstab, o)
    + `</div>`;
  // `benoetigt` reist mit, damit ein Aufrufer die beiden Gruende eines `passt: false`
  // unterscheiden kann, ohne die Zeichnung ein zweites Mal abzuleiten (#59).
  return { html, svg: z.svg, masstab: z.masstab, passt: z.passt, benoetigt: z.benoetigt,
    format: o.format, optionen: o, blasen: z.blasen };
}

/**
 * CSS des Blattes — von Vorschau (Modul 9) und Export-Dokument gemeinsam genutzt.
 *
 * Die Blattgroesse steht seit #89 FEST in Papier-mm (aus `blattInnen()`) statt als
 * Seitenverhaeltnis: eine nur bildschirmbreite Box haette dieselben Pixelmasse im
 * Blattinneren (Seitenspalte 300px, Raender, Schriftgroessen) zu einer ganz anderen
 * Bezugsbreite gestellt als der Druck — die Vorschau haette also umbrochen statt
 * skaliert. Der Rahmen ist bewusst `outline`, weil er die Boxgeometrie nicht
 * veraendern darf; im Druck faellt er weg.
 */
export const LAGEPLAN_CSS = `
  .lpsheet{position:relative;box-sizing:border-box;background:#fff;color:#1c2430;
           font-family:system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;
           outline:1px solid #b9c0c8;padding:14px;display:grid;
           grid-template-columns:1fr 300px;grid-template-rows:1fr auto;gap:10px;overflow:hidden}
${FORMATE.map((f) => `  .lpsheet.fmt-${f}{width:${blattInnen(f).w}mm;height:${blattInnen(f).h}mm}`).join("\n")}
  .lpwm{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;
        pointer-events:none;z-index:20;overflow:hidden}
  .lpwm span{transform:rotate(-32deg);font-size:150px;font-weight:800;letter-spacing:8px;
             text-transform:uppercase;color:rgba(201,70,28,.14);white-space:nowrap;
             -webkit-print-color-adjust:exact;print-color-adjust:exact}
  .lpdrawbox{grid-column:1;grid-row:1;border:1px solid #dfe3e8;border-radius:3px;
             display:flex;flex-direction:column;min-height:0;overflow:hidden}
  .lpcap{font-size:12px;font-weight:600;padding:5px 8px;border-bottom:1px solid #dfe3e8;
         color:#33414f;flex:0 0 auto}
  .lpzugross{font-size:10.5px;line-height:1.45;padding:5px 8px;background:#fbe6dd;color:#7d2a10;
             border-bottom:1px solid #f0cdbe;flex:0 0 auto}
  .lpsvg{flex:1;display:flex;align-items:center;justify-content:center;padding:6px;min-height:0}
  .lpsvg svg{max-width:100%;max-height:100%;width:auto;height:auto;display:block}
  .lpside{grid-column:2;grid-row:1;display:flex;flex-direction:column;gap:8px;min-height:0;
          overflow:hidden}
  .lpbox{border:1px solid #dfe3e8;border-radius:3px;padding:7px 9px;min-height:0;overflow:hidden}
  .lpbox h4{margin:0 0 5px;font-size:10px;text-transform:uppercase;letter-spacing:.4px;color:#6b7682}
  /* #80: Angabe zum Planhintergrund — nur vorhanden, wenn ein Plan hinterlegt ist. */
  .lpbg-info{margin:0;font-size:10px;line-height:1.45;color:#4a5663}
  /* #83: zulaessige Wandverzahnungen — nur vorhanden, wenn es welche gibt. */
  .lpverz-info{margin:0;font-size:10px;line-height:1.45;color:#4a5663}
  .lpverz-liste{margin:4px 0 0;padding-left:16px;font-size:10.5px}
  .lpverbund .lpverz-liste li.warn{color:#c9461c}
  .lpverbund .lpverz-liste li.fehler{color:#b3261e}
  .lplegende{display:flex;flex-wrap:wrap;gap:3px 10px;font-size:10px}
  .lplegende span{display:flex;align-items:center;gap:4px}
  .lplegende i{width:14px;height:4px;border-radius:2px;display:inline-block}
  .lplegende i.plate{height:9px;width:11px}
  /* Fuenf Spalten zu je zwei Feldern (#59): der Kopf ist damit ZWEI statt drei Zeilen
     hoch, und die gewonnene Hoehe faellt ueber grid-template-rows:1fr auto an
     Draufsicht und Wandliste. Der Wert bricht bei Bedarf um — abgeschnitten wird
     nichts, ein halber Projektname waere schlimmer als eine dritte Zeile. */
  .lptitleblock{grid-column:1 / span 2;grid-row:2;display:grid;
                grid-template-columns:1.5fr 1.2fr 1fr 1fr .9fr;border:1.5px solid #13202e;
                border-radius:3px;overflow:hidden;font-size:11px}
  .lptitleblock .col{border-right:1px solid #cfd5db;min-width:0}
  .lptitleblock .col:last-child{border-right:none}
  .lptb-row{display:grid;grid-template-columns:70px 1fr;border-bottom:1px solid #e3e7ec}
  .lptb-row:last-child{border-bottom:none}
  .lptb-row .k{background:#f4f6f8;color:#6b7682;font-size:9.5px;text-transform:uppercase;
               letter-spacing:.3px;padding:4px 6px;border-right:1px solid #e3e7ec;
               display:flex;align-items:center}
  .lptb-row .v{padding:4px 6px;font-weight:600;display:flex;align-items:center;
               min-width:0;overflow-wrap:anywhere}
  .lptb-row .v.warn{color:#7d2a10}
`;

/**
 * Druck-CSS je Blattformat (eine Seite, quer) — `@page` aus denselben `BLATT`-Daten.
 *
 * Die Blattgeometrie steht seit #89 ausschliesslich in `LAGEPLAN_CSS`; hier wird sie
 * NICHT noch einmal gesetzt. Eine nur im Druck wirksame Hoehenkorrektur hatte
 * Vorschau und Ausgabe verschieden proportioniert — uebrig bleiben Seitenformat,
 * Rand und die reine Druckkosmetik.
 */
export function druckCss(format = "a3") {
  const b = BLATT[FORMATE.includes(/** @type {any} */ (format)) ? format : "a3"];
  return `@page{size:${b.seite};margin:${b.rand_mm}mm}`
    + `@media print{html,body{background:#fff;margin:0;padding:0}`
    + `.lpsheet{outline:none;box-shadow:none}`
    + `.lpwm span{color:rgba(201,70,28,.22)}}`;
}

/**
 * Vollstaendiges, selbsttragendes Lageplanblatt als HTML-Dokument (druckbar,
 * „Als PDF speichern" liefert das A3-/A4-Blatt). Kein Fremd-Baustein noetig.
 */
export function lageplanDokument(daten, opts) {
  const b = blattHtml(daten, opts);
  const titel = "SEMBLA Positionsplan — " + daten.projekt.name + " · " + daten.geschoss.name;
  return `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8">`
    + `<title>${_esc(titel)}</title>`
    + `<style>body{margin:0;padding:8mm;background:#eceef1}${LAGEPLAN_CSS}${druckCss(b.format)}</style>`
    + `</head><body>${b.html}</body></html>`;
}

/**
 * Die Draufsicht als eigenstaendige SVG-Datei (masstabsgetreu, mm-Masse im
 * Wurzelelement). Enthaelt eine Kopf- und eine Fusszeile, damit die Datei fuer sich
 * lesbar ist — Projekt, Gebaeude, Geschoss, Massstab und der Vollstaendigkeitsstand.
 */
export function lageplanSvgDatei(daten, opts) {
  const o = normOptionen(opts);
  const z = lageplanSvg(daten, o);
  const kopf = 6;                                     // Papier-mm fuer die Kopfzeile
  const titel = lageplanTitel(daten, z.masstab);
  // GENAU derselbe Feldsatz wie im Schriftfeld des Blattes (#59) — dieselbe Funktion,
  // dieselbe Reihenfolge, dieselbe Quelle. Die Datei stellt ihn nur als Textzeile statt
  // als Tabelle dar; ein zweiter Kopf oder ein zweiter Renderer entsteht dabei nicht.
  // `_passt` wird wie in `blattHtml()` aufgesetzt, damit „(Blatt zu klein)" hier ebenso
  // am Massstab steht. Leere Felder fallen weg — kein Platzhalter.
  const felder = kopfFelder({ ...daten, _passt: z.passt }, z.masstab);
  const stuecke = felder.filter((f) => f.v !== "").map((f) => `${f.k}: ${f.v}`);
  // Nur die Anzahl — die Einzelmeldungen stehen seit #73 nicht mehr auf dem Blatt,
  // ein Verweis „s. Blatt" waere also falsch. Nachgesehen wird in Modul 9 selbst.
  // R03 Teil 4: Fehler stehen benannt in der Datei (Grund und beide Wandnummern) — sie sind
  // kein offener Punkt, sondern zu beheben; die offenen Punkte bleiben nur gezaehlt.
  const fehlerTexte = (daten.fehler || []).map((f) => `Fehler: ${f.text}`);
  if ((daten.meldungen || []).length) stuecke.push(`${daten.meldungen.length} Punkt(e) offen`);

  // Die Fusszeile wird deterministisch nach GESCHAETZTER Breite umgebrochen
  // (Zeichenbreite ~ 0,5 · Schriftgroesse), damit sie auch bei einem schmalen Geschoss
  // im Blatt bleibt: abgeschnitten wird nichts, die Datei waechst stattdessen um die
  // noetigen Zeilen. Der Massstab der Zeichnung bleibt davon unberuehrt.
  // Gerechnet wird mit der AUSGEGEBENEN Breite (#59) — sie schliesst den Rand der
  // ausgewichenen Nummernblasen ein und ist ohne Ueberstand bitgenau `breite_mm`.
  const FS = 2, RAND = 3, ZEILE = FS + 0.6;
  const proZeile = Math.max(24, Math.floor((z.voll_breite_mm - 2 * RAND) / (FS * 0.5)));
  /** @type {string[]} */
  const zeilen = [];
  for (const s of stuecke) {
    const i = zeilen.length - 1;
    if (i >= 0 && (zeilen[i] + " · " + s).length <= proZeile) zeilen[i] += " · " + s;
    else zeilen.push(s);
  }
  // Ein Fehlertext ist laenger als jede Kopfangabe: er beginnt eine eigene Zeile und wird an
  // Wortgrenzen umgebrochen, damit er nicht aus dem Blatt laeuft. Ohne Fehler entfaellt das.
  for (const ft of fehlerTexte) {
    let z0 = "";
    for (const wort of ft.split(" ")) {
      if (z0 && (z0 + " " + wort).length > proZeile) { zeilen.push(z0); z0 = wort; }
      else z0 = z0 ? z0 + " " + wort : wort;
    }
    if (z0) zeilen.push(z0);
  }
  // Die Datei zeichnet in einem bei 0/0 beginnenden Blatt und schiebt die Zeichnung
  // per `translate` unter die Kopfzeile. Der Blasenrand (#59) waechst deshalb hier
  // in die Blattmasse UND in die Verschiebung — sonst liefe eine nach links oder
  // oben ausgewichene Blase aus der Datei heraus oder in die Kopfzeile hinein. Ohne
  // Ueberstand sind beide Summanden 0 und die Datei ist bitgenau die bisherige.
  const vbW = z.voll_breite_mm;
  const vbH = z.voll_hoehe_mm + kopf + 4 + Math.max(0, zeilen.length - 1) * ZEILE;
  // `class="lpkopf"` macht die Kopfangaben unterscheidbar von der Massbeschriftung der
  // Zeichnung (gleiche Schriftgroesse) — fuer Leser der Datei wie fuer den Test.
  const fuss = zeilen.map((s, i) =>
    `<text class="lpkopf" x="${RAND}" y="${_n(vbH - 1.4 - (zeilen.length - 1 - i) * ZEILE)}"`
    + ` font-size="${FS}" font-family="sans-serif" fill="${FARBE.mass}">${_esc(s)}</text>\n`)
    .join("");

  return `<?xml version="1.0" encoding="UTF-8"?>\n`
    + `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${_n(vbW)} ${_n(vbH)}" `
    + `width="${_n(vbW)}mm" height="${_n(vbH)}mm">\n`
    + `<title>${_esc(titel)}</title>\n`
    + `<rect x="0" y="0" width="${_n(vbW)}" height="${_n(vbH)}" fill="#ffffff"/>\n`
    + `<text x="${RAND}" y="4" font-size="2.8" font-family="sans-serif" fill="${FARBE.wand_rand}">`
    + `${_esc(titel)}</text>\n`
    + fuss
    + `<g transform="translate(${_n(z.rand.links)} ${_n(kopf + z.rand.oben)})">${z.inner}</g>\n`
    + `</svg>\n`;
}

/**
 * Dateinamen-Rumpf der Ausgabe — aus Projekt und Geschoss der AUSWAHL abgeleitet,
 * damit die Datei zum sichtbaren Blattbezug passt ([N-2]).
 */
export function dateiRumpf(daten) {
  const sicher = (s) => String(s == null ? "" : s)
    .replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^_+|_+$/g, "") || "unbenannt";
  return `SEMBLA_Positionsplan_${sicher(daten.projekt.name)}_${sicher(daten.geschoss.name)}`;
}

/**
 * Die beiden Ausgabedateien des Moduls. Vorschau und Export laufen durch denselben
 * Pfad — der Export ist nur die Verpackung dessen, was im Blatt steht (Muss 9).
 * @returns {Array<{name:string, data:string}>}
 */
export function lageplanDateien(daten, opts) {
  const rumpf = dateiRumpf(daten);
  return [
    { name: rumpf + ".html", data: lageplanDokument(daten, opts) },
    { name: rumpf + ".svg", data: lageplanSvgDatei(daten, opts) },
  ];
}

/** Nur weitergereicht, damit Aufrufer nicht zwei Bausteine fuer dieselben Achsen brauchen. */
export { ACHSEN, GRID_MM, HALB_BREITE_MM };
