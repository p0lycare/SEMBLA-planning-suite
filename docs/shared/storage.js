// @ts-check
/**
 * SEMBLA Storage — localStorage-Schicht der Suite.
 *
 * Das Wandelement (JSON) ist die Single Source of Truth. Es liegt hier im
 * localStorage des Browsers. Die Module lesen/schreiben ausschliesslich das
 * AKTIVE Element (sie fassen fremde Elemente nie an). Datei-Export/-Import
 * bleibt als bewusste Aktion (Sichern, Weitergeben) erhalten.
 *
 * Schluessel:
 *   sembla:elemente  { [id]: Eintrag }          Liste gespeicherter Elemente
 *   sembla:aktiv     "<id>"                       id des aktiven Elements
 *   sembla:version   <Zahl>                       Schema-Version (Migration)
 *   sembla:obj:i2    <string>                     hochgeladene Bauteilgeometrie i2
 *   sembla:obj:i3    <string>                     hochgeladene Bauteilgeometrie i3
 *   sembla:obj:<typ>:achsen  {laenge,tiefe,hoehe,einheit}  Achsen-Zuordnung der OBJ-Datei
 *                                                 (Modul 6; fehlt sie, gilt die Automatik)
 *   sembla:kataloge  { [id]: …SEMBLA-Bauteilkatalog } Bauteilkataloge (eigene Ressource, [L-12])
 *   sembla:aktiv:katalog       "<id>"                    Rueckfall, solange KEIN Projekt aktiv ist
 *   sembla:projekte  [ …SEMBLA-Projektmappe ]      MEHRERE Projektmappen — je Projekt eine ([L-6])
 *   sembla:aktiv:projekt       "<id>"                    aktives Projekt ([L-10])
 *   sembla:aktiv:gebaeude      "<id>"                    aktives Gebaeude im aktiven Projekt
 *   sembla:aktiv:geschoss      "<id>"                    aktives Geschoss im aktiven Projekt
 *
 * Ein Eintrag: { id, name, wandelement, eingaben?, erstellt, geaendert }  (ISO-Zeitstempel)
 *
 * Datenmodell: Das `wandelement` (Ergebnis von buildWall) traegt die physischen
 * Modul-1-Eingaben (Laenge/Hoehe/Oeffnungen/…) UND das Berechnete. `eingaben`
 * traegt die uebrigen, modeluebergreifenden Nutzereingaben (Projekt-Kopfdaten,
 * Wandaufbau, Produktreferenzen, Statik-Kennwerte, Waehrung) — alles, was NICHT
 * aus dem Wandelement ableitbar ist. So
 * liegt das komplette Projekt in EINEM JSON; abgeleitete Werte (Stueckliste,
 * Nachweise) werden nie gespeichert, sondern immer neu gerechnet (kein Drift).
 *
 * AUSNAHME Bauteilkatalog: Der Produktstamm ist eine eigene Ressource (eigener
 * Schluessel, eigenes Dateiformat `SEMBLA-Bauteilkatalog`, siehe sembla-katalog.js)
 * und wird ausschliesslich in Modul 0 gepflegt. Im Projekt liegen davon nur
 * REFERENZEN — Produkt-IDs je Verwendungsrolle plus Herkunftsnotiz, geschrieben
 * vom jeweils fachlich zustaendigen Modul ([P-13]):
 *   eingaben.planung.produkte  — Modul 1 (Wand, Vorspannung, Anschluss, Fugen)
 *   eingaben.aufbau.produkte   — Modul 2 (Latten, Beplankung, Verbinder)
 * Keine Preise, keine Maße, nichts im Wandelement. `eingaben.katalog.auswahl` ist
 * unwirksamer Altbestand des abgeloesten zentralen Auswahlwegs ([P-15]): sie wird
 * hier nur noch GELESEN (fuer die Unwirksamkeits-Meldung in Modul 0), nie neu
 * geschrieben und nie in Verwendungsrollen uebersetzt.
 *
 * AUSNAHME Projektmappe ([L-1]…[L-7]): Projektstruktur (Projekt/Gebaeude/Geschoss)
 * und die LAGE der Waende im 125-mm-Raster sind ebenfalls eine eigene Ressource
 * (eigener Schluessel, eigenes Dateiformat `SEMBLA-Projektmappe`, Logik in
 * sembla-projektmappe.js). Sie liegen bewusst NICHT im Wandelement und nicht in
 * `eingaben`: so kann Modul 1 die Lagedaten gar nicht ueberschreiben, und die
 * Einbahnstrasse aus [P-1] bleibt heil. Verknuepft wird ueber die stabile id des
 * Wandeintrags ([L-4]) — die Wandliste (`sembla:elemente`) bleibt unveraendert
 * der Wandspeicher.
 *
 * NICHT hier: das PLANBILD eines Geschosses ([L-8]). Ein Grundriss sprengt den
 * localStorage und riss dabei den ganzen Projektstand mit; die Bilder liegen
 * deshalb in einer eigenen IndexedDB (docs/shared/sembla-plan.js). In der Mappe
 * steht nur die Beschreibung: Dateiname, Bildmasse, Massstab, Versatz.
 *
 * ES-Modul: wird im Browser per <script type="module"> geladen. Kein Node-Betrieb.
 */

import { bodenblechAuswahlBereinigt, istVorlagenKatalog, katalogObjekt, leereProdukte, parseKatalog, produktrollenVorschlag,
         produkt as katalogProdukt, rolle, rollenIds, rollenVonModul, validiereKatalog,
         VORLAGE_FELD, VORLAGE_KATALOG_PFAD, vorlageKatalogId } from "./sembla-katalog.js";
import { setzeAbdeckblechSchraubenSoll } from "./sembla-bom.js";
import { abdeckblechSoll as mappeAbdeckblechSoll, hinweise as mappeHinweise,
         setzeHinweise as setzeMappenHinweise } from "./sembla-projektmappe.js";
import { alleGeschosse, alleWaende, bemassungenOhneWand,
         entferneGebaeude as entferneGebaeudeAusMappe,
         entferneGeschoss as entferneGeschossAusMappe,
         entferneWand as entferneWandAusMappe,
         findeGebaeude, findeGeschoss, findeWand, kopfdaten as mappeKopfdaten,
         leereMappe, mappeObjekt, migriereMappe, neueId as neueMappenId, normMappe, parseMappe, pruefeReferenzen,
         geschossMengen as mappenGeschossMengen, setzeGeschossMenge as setzeMappenGeschossMenge,
         setzeKatalogRef, setzeKopfdaten as setzeMappenKopfdaten,
         setzePlan, setzePlanAnsicht, setzeWand,
         setzeBlase as setzeMappenBlase, setzeBlasenZurueck as setzeMappenBlasenZurueck,
         nummeriereWaendeNeu as nummeriereMappenWaendeNeu, WANDNAME_FEST,
         nummeriereGeschossNeu as nummeriereMappenGeschossNeu,
         nummeriereGeschossVonHand as nummeriereMappenGeschossVonHand,
         setzeNummernSperre as setzeMappenNummernSperre, merkeExportDatum as merkeMappenExportDatum,
         uebernehmeElemente, validiereMappe } from "./sembla-projektmappe.js";

const K_ELEM = "sembla:elemente";
const K_AKTIV = "sembla:aktiv";
const K_VERSION = "sembla:version";
const K_OBJ = (typ) => `sembla:obj:${typ}`;
const K_OBJ_ACHSEN = (typ) => `sembla:obj:${typ}:achsen`;
const K_KATALOG = "sembla:katalog";          // Altbestand vor v5 (Einzel-Slot) — nur Migration
const K_KATALOGE = "sembla:kataloge";
const K_AKTIV_KAT = "sembla:aktiv:katalog";   // nur wirksam, solange KEIN Projekt aktiv ist
const K_MAPPE = "sembla:projektmappe";       // Altbestand vor v5 (EINE Mappe) — nur Migration
const K_PROJEKTE = "sembla:projekte";
const K_AKTIV_PRJ = "sembla:aktiv:projekt";
const K_AKTIV_GEB = "sembla:aktiv:gebaeude";
const K_AKTIV_GS = "sembla:aktiv:geschoss";
const K_UI_TOOLTIPS = "sembla:ui:tooltips";  // Bedienvorliebe (Tooltips an/aus), keine Planungsdaten
const K_UI_PRUEFKUERZEL = "sembla:ui:pruefkuerzel";  // zuletzt benutztes Prueferkuerzel ([P-25]), Bedienvorliebe
const K_UI_GP_ANSICHT = "sembla:ui:gp-ansicht";      // Ansichtsschalter des Geschossplans (Modul 0.5), Bedienvorliebe
const K_UI_WP_PANEL = "sembla:ui:wp-panel";
const K_UI_WP_PRUEFLEISTE = "sembla:ui:wp-pruefleiste";  // aufgeklappte Liste der Prüfleiste in Modul 1 (T114), Bedienvorliebe        // auf-/zugeklappte Bereiche im Bedienpanel von Modul 1, Bedienvorliebe
const K_UI_PLAN_LOGO = "sembla:ui:plan-logo";   // K3 (Felix 14.12.2026): Logo im Plankopf, nur lokal
const K_UI_LP_DARSTELLUNG = "sembla:ui:lp-darstellung"; // Darstellung des Positionsplans (Modul 9 + Export Modul 0), Bedienvorliebe

/** Aktuelle Schema-Version des INTERNEN localStorage-Stands. Aeltere Staende
 *  werden beim Laden einmalig migriert.
 *  v2: Eintrag kann `eingaben` (projekt/aufbau/kosten) tragen. Alt-Elemente
 *  ohne `eingaben` funktionieren weiter — fehlende Felder werden beim Lesen mit
 *  Standardwerten aufgefuellt (holeEingaben), nichts wird zerstoerend umgeschrieben.
 *  v3: `wandelement.wandtyp` wird einmalig aus dem Alt-Feld `eingaben.statik.mitWind`
 *  abgeleitet (siehe `_migriereWandtyp`).
 *  Bleibt 3 mit dem Bauteilkatalog: der Katalog liegt in einem EIGENEN Schluessel
 *  (`sembla:katalog`; fehlt er, gibt es keinen Katalog) und `eingaben.katalog` wird
 *  beim Lesen aus `standardEingaben()` aufgefuellt — es gibt nichts zu migrieren.
 *  Bleibt 3 auch mit den wandbezogenen Produktreferenzen: `eingaben.planung.produkte`
 *  und `eingaben.aufbau.produkte` werden beim Lesen ebenfalls aus `standardEingaben()`
 *  aufgefuellt (leere Rollen). Der Altbestand `eingaben.katalog.auswahl` wird bewusst
 *  NICHT migriert — eine Kategorie->Rollen-Uebersetzung waere mehrdeutig ([P-15]).
 *  Bleibt 3 auch mit den Darstellungsoptionen der Zeichnung (`eingaben.zeichnung`,
 *  Modul 7): reine Ansichtsoptionen, beim Lesen aus `standardEingaben()` aufgefuellt
 *  ([D-7]) — nichts zu migrieren.
 *  v4: Projektstruktur/Geschosslayout ([L-1]…[L-7]). Neuer Schluessel
 *  `sembla:projektmappe` plus die aktiven Zeiger `sembla:aktiv:gebaeude` und
 *  `sembla:aktiv:geschoss`. Vorhandene Waende wandern EINMALIG und verlustfrei in
 *  ein automatisch angelegtes „Projekt ohne Plan“ — OHNE Lagedaten, denn die gab es
 *  nie und werden nicht erfunden ([L-7]). `sembla:elemente`/`sembla:aktiv` bleiben
 *  unveraendert der Wandspeicher; Wandelement, Eingaben und Katalog werden dabei
 *  NICHT angefasst, die Module 1–7 merken von der Migration nichts.
 *  v5: MEHRERE Projekte ([L-6], Etappe C3.1). Aus `sembla:projektmappe` (genau eine
 *  Mappe) wird die Liste `sembla:projekte` (je Projekt eine Mappe, Form UNVERAENDERT —
 *  `MAPPE_VERSION` bleibt 1), dazu der Zeiger `sembla:aktiv:projekt`. Aus dem
 *  Einzel-Slot `sembla:katalog` wird der Katalogspeicher `sembla:kataloge`; der
 *  vorhandene Katalog wird dem uebernommenen Projekt zugeordnet ([L-12]). Beides
 *  laeuft verlustfrei und ohne Rueckfrage; Wandelemente, Eingaben, Lagen und der
 *  Zeiger auf die aktive Wand bleiben unangetastet ([L-7]).
 *  v6: Layout-Editor ([L-1] neue Fassung, [K-1]…[K-13], Etappe C3.2). Die
 *  gespeicherten Mappen wandern von `MAPPE_VERSION` 1 auf 2: Wandlagen stehen in
 *  MILLIMETERN statt in Rastereinheiten, und ein Geschoss traegt `bemassungen`.
 *  Die Umrechnung macht `migriereMappe` in `sembla-projektmappe.js` (x_mm =
 *  x_grid × 125) — verlustfrei und idempotent ([L-7]). In der Praxis ist nichts
 *  umzurechnen: das Einzeichnen der Lage war nie umgesetzt, im Bestand ist jede
 *  Lage `null`. Wandelemente, Eingaben, Kataloge und alle aktiven Zeiger bleiben
 *  unangetastet.
 *  v7: Wandnamen als eindeutige Wandnummer je Gebaeude (Entscheid 03.11.2026). Jede
 *  gespeicherte Mappe wird EINMAL durch `normMappe` gefuehrt und so festgeschrieben:
 *  Geschosse ohne Kuerzel bekommen eines aus ihrer Bezeichnung, Waende ohne Nummer
 *  werden je Gebaeude durchnummeriert (Geschoss fuer Geschoss, Waende in
 *  Mappenreihenfolge), der Zaehler `wand_nr_max` steht danach fest. Die Namen der
 *  eingetragenen Wandelemente werden auf `Wand_<Kuerzel>-<Nr>` gezogen (Eintrag UND
 *  `wandelement.name`). Kennungen, Lagen, Bemassungen, Eingaben und Zeiger bleiben
 *  unberuehrt; `MAPPE_VERSION` bleibt 2 (die Felder sind optional).
 *  v8: Wandnummer im Namen zweistellig (Felix Bauroth 08.12.2026): `Wand_EG-03` statt
 *  `Wand_EG-3`. Der Name ist abgeleitet (`wandName`); die Migration fuehrt jede Mappe
 *  noch einmal durch `normMappe` (wie v7, idempotent) und zieht die Namen in den
 *  Wandspeicher nach. Nummern, Zaehler und Kennungen bleiben unberuehrt. */
export const SCHEMA_VERSION = 8;

/** Version des OEFFENTLICHEN Projekt-Dateiformats (Export/Import).
 *  Bleibt 2: `wandtyp`, `abdichtung`, `brandklasse`, `anschlussfugen`, `anschlussbauteile` ([D-11]) und `pruefvermerke` ([P-25]) (alle am
 *  Wandelement, alle
 *  OPTIONAL — eine Datei ohne sie wird beim Lesen normalisiert, nicht abgelehnt)
 *  sowie die Eingaben-Zusatzfelder `eingaben.katalog`,
 *  `eingaben.planung`, `eingaben.aufbau.produkte`, `eingaben.zeichnung`
 *  (Darstellungsoptionen, [D-7]), `eingaben.kosten.mengen`
 *  (Mengenuebersteuerung der Stueckliste, [P-20]) und `eingaben.kosten.kommentare`
 *  (Kommentar je Stuecklistenposition, [P-20]) sind OPTIONAL. Der v2-Parser
 *  (`parseImport`) uebernimmt `obj.eingaben` unveraendert und ohne Feld-Whitelist,
 *  `holeEingaben` fuellt fehlende Felder auf und `projektObjekt` exportiert alles
 *  wieder — unbekannte/neue Teile reisen also in beide Richtungen verlustfrei mit.
 *  Kein Bruch, daher kein Versionssprung. Das Katalog-Dateiformat ist davon getrennt
 *  versioniert (KATALOG_VERSION in sembla-katalog.js). */
export const PROJEKT_VERSION = 2;

// --- Wandtyp (Fachmerkmal der Wand) --------------------------------------
// Der Wandtyp klassifiziert die Windsituation; Modul 3 leitet daraus ab, ob Wind
// als leitende Einwirkung angesetzt wird. Er gehoert an das WANDELEMENT (Single
// Source of Truth) und wird beim Anlegen in Modul 0 gewaehlt. Modul 1 fuehrt ihn
// unveraendert mit, Modul 3 liest ihn nur. Er hat keinen Einfluss auf
// Tiling/BOM/Straenge und ist darum bewusst NICHT Teil des Cores/der Engine.

/** @type {ReadonlyArray<'mit_wind'|'ohne_wind'>} */
export const WANDTYPEN = ["mit_wind", "ohne_wind"];

/** Standard = bisheriges Verhalten (Innenwand mit Wind, altes mitWind='ja'). */
export const WANDTYP_DEFAULT = "mit_wind";

/** Normalisiert einen Wandtyp; unbekannt/fehlend -> kompatibler Standard. */
export function normWandtyp(t) {
  return WANDTYPEN.includes(t) ? t : WANDTYP_DEFAULT;
}

/**
 * Wandtyp eines Altbestands ableiten: aus dem ROHEN (nicht mit Standardwerten
 * aufgefuellten) Alt-Feld `eingaben.statik.mitWind`.
 *   true / 'ja'   -> 'mit_wind'
 *   false / 'nein' -> 'ohne_wind'
 *   fehlt          -> 'mit_wind' (kompatibler bisheriger Standard)
 * @param {any} eingabenRoh die gespeicherten Eingaben OHNE standardEingaben()-Auffuellung
 */
export function wandtypAusLegacy(eingabenRoh) {
  const mw = eingabenRoh && eingabenRoh.statik ? eingabenRoh.statik.mitWind : undefined;
  if (mw === undefined || mw === null || mw === "") return WANDTYP_DEFAULT;
  if (mw === false || mw === "nein") return "ohne_wind";
  return WANDTYP_DEFAULT;
}

/**
 * Einen Eintrag/ein Projekt-Objekt normalisieren: fehlt `wandelement.wandtyp`,
 * wird er einmalig aus dem Alt-Feld abgeleitet, sonst nur normalisiert. Das
 * Alt-Feld selbst bleibt unangetastet (Datenerhalt), wird aber nirgends mehr
 * fachlich angewendet.
 * @param {{wandelement?:any, eingaben?:any}} eintrag
 * @returns {boolean} true, wenn das Wandelement veraendert wurde
 */
function _normalisiereWandtyp(eintrag) {
  const w = eintrag && eintrag.wandelement;
  if (!w || typeof w !== "object") return false;
  const vorher = w.wandtyp;
  w.wandtyp = (vorher === undefined || vorher === null)
    ? wandtypAusLegacy(eintrag.eingaben)
    : normWandtyp(vorher);
  return w.wandtyp !== vorher;
}

// --- Abdichtung (Fachmerkmal der Wand, Issue #71) ------------------------
// Es gibt abgedichtete und nicht abgedichtete Waende. Die Entscheidung faellt JE WAND
// (Sampler-Team, 2026-08-13), gehoert damit an das WANDELEMENT (Single Source of Truth)
// und wird in Modul 1 gewaehlt; der Geschosseditor fuehrt sie beim Neuaufbau unveraendert
// mit. Vererbt wird sie NICHT — weder vom Geschoss noch vom Projekt.
//
// Wirkung hat sie an genau EINER Stelle: `semblaBomItems()` (sembla-bom.js) laesst die
// Dichtstreifenpositionen fuer eine nicht abgedichtete Wand weg ([A-6]); seit T10 waehlt sie
// ausserdem, WELCHE Zeile (Variante) erscheint — s. unten.
// Auf Tiling, Vorspannung und die Core-Mengen (`bom.stossfugen`/`bom.dichtstreifen_mm`)
// hat sie keinen Einfluss und ist darum — wie der Wandtyp — bewusst NICHT Teil des Cores.
//
// Anders als beim Wandtyp gibt es KEIN Alt-Feld, aus dem sich etwas ableiten liesse: vorher
// war die Abdichtung nirgends erfasst. Deshalb gibt es hier auch KEINE Migration und keinen
// Sprung der SCHEMA_VERSION — normalisiert wird beim LESEN, ein gespeichertes Wandelement
// wird nie stillschweigend umgeschrieben. Der Standard ist der sichere Fall: ohne
// ausdrueckliche Wahl gilt die Wand als NICHT abgedichtet, nie umgekehrt.

// Stossfugendichtung je Wand waehlbar (T10, Felix Bauroth 13.12.2026): statt nur „abgedichtet
// ja/nein“ waehlt die Wand die VARIANTE — „keine“ (gespeichert weiter als
// `nicht_abgedichtet`, damit Altbestand bit-gleich bleibt), „Einschiebling 8 mm“
// (`einschiebling_8`) oder „Schallschutzstreifen Vlies“ (`vlies`). Jede Variante hat eine
// eigene Stuecklistenzeile mit eigener Rolle (sembla-bom.js, sembla-katalog.js).
//
// ALTBESTAND: `abgedichtet` (ohne Variante) bleibt ein GUELTIGER, erkannter Wert — er heisst
// „abgedichtet, Variante offen“. Er wird beim Lesen NICHT auf eine Variante abgebildet, weil es
// dafuer keine Grundlage gibt (das Material stand bisher in der Produktwahl der Rolle
// `dicht_stk`, und deren alte Produkte decken sich mit keiner der beiden Varianten), und nie
// still umgeschrieben. Die Stueckliste fuehrt fuer ihn unveraendert die bisherige Position
// (`dicht_stk`, benannt nach dem gewaehlten Produkt); Modul 1 bittet sichtbar um die Wahl der
// Variante. Neu gewaehlt werden kann er nicht mehr (`ABDICHTUNG_WAEHLBAR`).

/** @type {ReadonlyArray<'nicht_abgedichtet'|'einschiebling_8'|'vlies'|'abgedichtet'>} */
export const ABDICHTUNGEN = ["nicht_abgedichtet", "einschiebling_8", "vlies", "abgedichtet"];

/** Neu waehlbare Werte (Modul 1, Sammel-Editor) — ohne den Altwert `abgedichtet`. */
export const ABDICHTUNG_WAEHLBAR = Object.freeze(["nicht_abgedichtet", "einschiebling_8", "vlies"]);

/** Altwert „abgedichtet ohne Variante“ (nur lesen, nie neu setzen). */
export const ABDICHTUNG_ALT = "abgedichtet";

/** Klartext je Wert (Auswahl, Hinweise, Sammel-Editor). */
export const ABDICHTUNG_TEXT = Object.freeze({
  nicht_abgedichtet: "keine",
  einschiebling_8: "Einschiebling 8 mm",
  vlies: "Schallschutzstreifen Vlies",
  abgedichtet: "abgedichtet (Altbestand, Variante offen)",
});

/** Standard fuer neue Waende und jeden Altbestand ohne Feld. */
export const ABDICHTUNG_DEFAULT = "nicht_abgedichtet";

/** Normalisiert die Abdichtung; unbekannt/fehlend -> „nicht abgedichtet“ (= keine). */
export function normAbdichtung(a) {
  return ABDICHTUNGEN.includes(a) ? a : ABDICHTUNG_DEFAULT;
}

/** Traegt die Wand irgendeine Stossfugendichtung (Variante oder Altwert)? */
export function istAbgedichtet(a) {
  return normAbdichtung(a) !== ABDICHTUNG_DEFAULT;
}

// --- Brandschutzklassifikation (Planungskennzeichnung, Issue #79) ---------
// Jede Wand traegt eine eindeutige Klassifikation F0 oder F30. Sie ist eine reine
// PLANUNGSKENNZEICHNUNG: aus ihr wird NICHTS abgeleitet — kein Nachweis, keine
// Freigabe, keine Materialregel. Sie gehoert an das WANDELEMENT (Single Source of
// Truth) und wird — wie die Abdichtung — in Modul 1 gewaehlt; der Geschosseditor
// fuehrt sie beim Neuaufbau unveraendert mit. Vererbt wird sie NICHT, weder vom
// Geschoss noch vom Projekt.
//
// Anders als die Abdichtung hat sie GAR KEINE Wirkung im Betrieb: Tiling, Vorspannung,
// Stueckliste und statischer Nachweis rechnen unveraendert, und sie ist darum — wie
// Wandtyp und Abdichtung — bewusst NICHT Teil des Cores/der Engine.
//
// Wie bei der Abdichtung gibt es KEIN Alt-Feld, aus dem sich etwas ableiten liesse:
// vorher war der Brandschutz nirgends erfasst. Deshalb gibt es KEINE Migration und
// keinen Sprung der SCHEMA_VERSION — normalisiert wird beim LESEN an dieser EINEN
// kanonischen Stelle, ein gespeichertes Wandelement wird nie stillschweigend
// umgeschrieben. Der Standard ist der zurueckhaltende Fall: ohne ausdrueckliche Wahl
// gilt die Wand als F0, nie als F30 und nie als geprueft.

/** @type {ReadonlyArray<'F0'|'F30'>} */
export const BRANDKLASSEN = ["F0", "F30"];

/** Standard fuer neue Waende und jeden Altbestand ohne Feld. */
export const BRANDKLASSE_DEFAULT = "F0";

/** Normalisiert die Brandschutzklassifikation; unbekannt/fehlend -> „F0“. */
export function normBrandklasse(b) {
  return BRANDKLASSEN.includes(b) ? b : BRANDKLASSE_DEFAULT;
}

// --- Anschlussfugen je Wandende (Planungsangabe, Todoist „Definition von Anschlussfugen“) ---
// Je Wandende eine Fuge zum angrenzenden Bauteil: `links` = Wandanfang, `rechts` = Wandende
// (Ansicht von vorn in Modul 1). Typen: „keine“ (Standard), „stoss“ (7,5 mm Stoßfuge),
// „brandschutz“ (15 mm Brandschutzfuge). Keine individuelle Breite.
//
// Reine PLANUNGSANGABE (Felix Bauroth): Wandlänge, Steinaufteilung und Rasterplatzierung im
// Geschossplan bleiben unverändert, die Fuge zählt NICHT als Kollision. Wie Abdichtung und
// Brandklasse liegt sie nur am WANDELEMENT, nicht am Core/an der Engine, nicht in `eingaben`.
// Kein Alt-Feld ⇒ keine Migration, kein SCHEMA_VERSION-Sprung: normalisiert wird beim LESEN,
// fehlendes Feld = beide Enden „keine“. Im Projektformat optional ⇒ PROJEKT_VERSION bleibt 2.

/** @type {ReadonlyArray<'keine'|'stoss'|'brandschutz'>} */
export const ANSCHLUSSFUGEN = ["keine", "stoss", "brandschutz"];

/** Standard je Wandende (auch fuer Altbestand ohne Feld). */
export const ANSCHLUSSFUGE_DEFAULT = "keine";

/** Fugenbreite je Typ in mm (Planungsangabe, nicht in der Wandlaenge). */
export const ANSCHLUSSFUGE_MM = Object.freeze({ keine: 0, stoss: 7.5, brandschutz: 15 });

/** Normalisiert die Anschlussfugen; liefert immer ein NEUES `{links, rechts}` mit gueltigem Typ. */
export function normAnschlussfugen(x) {
  const t = v => (ANSCHLUSSFUGEN.includes(v) ? v : ANSCHLUSSFUGE_DEFAULT);
  const o = x && typeof x === "object" ? x : {};
  return { links: t(o.links), rechts: t(o.rechts) };
}

// --- Anschließendes Bauteil je Wandende ([D-11], Felix Bauroth 06.12.2026) ---
// Woran das Wandende stößt: „rohbau“, „tuer“, „sembla“ (SEMBLA-Wand) oder „frei“ (freies
// Wandende). Wie die Anschlussfuge eine reine PLANUNGSANGABE am Wandelement (nicht am Core,
// nicht in `eingaben`). Fehlt der Wert, ist das Bauteil NICHT ANGEGEBEN (`null`) — Altbestand
// ohne Feld zeigt nichts. Kein Alt-Feld ⇒ keine Migration, kein Versionssprung. Die Nummer
// einer anschließenden SEMBLA-Wand wird NIE gespeichert, sondern bei jeder Ausgabe frisch aus
// dem Geschoss abgeleitet (`sembla-anschluss.js`).

/** @type {ReadonlyArray<'rohbau'|'tuer'|'sembla'|'frei'>} */
export const ANSCHLUSSBAUTEILE = ["rohbau", "tuer", "sembla", "frei"];

/** Normalisiert die anschließenden Bauteile; immer ein NEUES `{links, rechts}`, unbekannt/fehlend -> null. */
export function normAnschlussbauteile(x) {
  const t = v => (ANSCHLUSSBAUTEILE.includes(v) ? v : null);
  const o = x && typeof x === "object" ? x : {};
  return { links: t(o.links), rechts: t(o.rechts) };
}

// --- interne Helfer -------------------------------------------------------

/** @returns {Record<string, any>} die rohe Elemente-Map (nie null). */
function _lesenMap() {
  try {
    const raw = localStorage.getItem(K_ELEM);
    const obj = raw ? JSON.parse(raw) : {};
    return (obj && typeof obj === "object") ? obj : {};
  } catch {
    return {};
  }
}

/** @param {Record<string, any>} map */
function _schreibenMap(map) {
  localStorage.setItem(K_ELEM, JSON.stringify(map));
  _benachrichtige();
}

/** Neue, kollisionsarme id. */
function _neueId() {
  try {
    if (globalThis.crypto && crypto.randomUUID) return "w-" + crypto.randomUUID();
  } catch { /* ignore */ }
  return "w-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
}

function _jetzt() { return new Date().toISOString(); }

/** Sicherstellen, dass ein Wandelement-artiges Objekt vorliegt. */
function _istWandelement(o) {
  return !!o && typeof o === "object" && "length_mm" in o && Array.isArray(o.courses);
}

// --- Migration ------------------------------------------------------------

/** Setzt/aktualisiert die Schema-Version und fuehrt faellige Datenmigrationen aus. */
export function migrieren() {
  let v = 0;
  try { v = Number(localStorage.getItem(K_VERSION)) || 0; } catch { /* ignore */ }
  if (v < SCHEMA_VERSION) {
    // (v === 0): Erstinstallation oder Stand vor Versionierung.
    if (v < 3) _migriereWandtyp();
    if (v < 4) _migriereProjektmappe();
    if (v < 5) _migriereProjekte();
    if (v < 6) _migriereLageMm();
    // v8 (zweistellige Wandnummer im Namen) ist derselbe idempotente Durchlauf.
    if (v < 8) _migriereWandnummern();
    localStorage.setItem(K_VERSION, String(SCHEMA_VERSION));
  }
  return SCHEMA_VERSION;
}

/**
 * v3-Migration: jedes gespeicherte Wandelement ohne `wandtyp` bekommt ihn
 * einmalig aus dem Alt-Feld `eingaben.statik.mitWind` abgeleitet. Laeuft genau
 * einmal (danach steht das Feld am Wandelement) und schreibt nichts anderes um —
 * insbesondere bleibt das Alt-Feld erhalten.
 */
function _migriereWandtyp() {
  const map = _lesenMap();
  let dirty = false;
  for (const e of Object.values(map)) {
    if (_normalisiereWandtyp(e)) dirty = true;
  }
  if (dirty) localStorage.setItem(K_ELEM, JSON.stringify(map));   // still: laeuft vor den Hoerern
}

/**
 * v4-Migration ([L-7]): vorhandene Waende einmalig in eine Projektmappe
 * uebernehmen — OHNE Lagedaten (die gab es nie und werden nicht erfunden).
 *
 * Verlustfrei und beruehrungsarm: Wandelemente, Eingaben, Katalog und der Zeiger
 * auf die aktive Wand bleiben unveraendert. Existiert bereits eine Mappe, wird
 * sie nur ergaenzt (bereits eingetragene Kennungen bleiben unangetastet). Gibt es
 * gar keine Waende, entsteht keine leere Mappe auf Vorrat — Modul 0 legt sie beim
 * ersten Bedarf an (`mappeOderNeu`).
 */
function _migriereProjektmappe() {
  const elemente = Object.values(_lesenMap()).map((e) => ({ id: e.id, name: e.name }));
  const vorhandene = _leseAltMappeRoh();
  if (!elemente.length && !vorhandene) return;
  const m = uebernehmeElemente(elemente, vorhandene || undefined);
  localStorage.setItem(K_MAPPE, JSON.stringify(mappeObjekt(m)));   // still: laeuft vor den Hoerern
}

/** Die EINE Mappe des Altstands (Schluessel `sembla:projektmappe`) — nur fuer die Migration. */
function _leseAltMappeRoh() {
  try {
    const raw = localStorage.getItem(K_MAPPE);
    if (!raw) return null;
    const o = JSON.parse(raw);
    return (o && typeof o === "object" && Array.isArray(o.gebaeude)) ? o : null;
  } catch { return null; }
}

/**
 * v5-Migration ([L-6]/[L-7]/[L-12]): aus EINER Mappe wird eine LISTE von Mappen und
 * aus dem Einzel-Katalogslot ein Katalogspeicher.
 *
 * Verlustfrei und ohne Rueckfrage: die vorhandene Mappe wird unveraendert (Form nach
 * MAPPE_VERSION 1) das ERSTE Projekt und aktiv gesetzt; ein vorhandener Katalog wird
 * in den Speicher uebernommen und genau diesem Projekt zugeordnet — geraten wird
 * nichts, denn es gab bisher nur eines von beidem. Wandelemente, Eingaben, Lagen und
 * der Zeiger auf die aktive Wand bleiben unberuehrt. Gibt es weder Mappe noch Katalog,
 * entsteht kein leerer Stand auf Vorrat.
 */
function _migriereProjekte() {
  const alt = _leseAltMappeRoh();
  const altKatalog = _leseAltKatalogRoh();
  if (!alt && !altKatalog) return;

  let katalogId = null;
  if (altKatalog) {
    katalogId = String(altKatalog.id || neueMappenId("kat"));
    const speicher = _leseKataloge();
    speicher[katalogId] = { ...katalogObjekt(altKatalog), id: katalogId };
    localStorage.setItem(K_KATALOGE, JSON.stringify(speicher));
    localStorage.setItem(K_AKTIV_KAT, katalogId);
    localStorage.removeItem(K_KATALOG);
  }
  if (!alt) return;

  const m = normMappe(alt);
  if (katalogId) m.katalog = katalogId;
  localStorage.setItem(K_PROJEKTE, JSON.stringify([mappeObjekt(m)]));
  localStorage.setItem(K_AKTIV_PRJ, m.projekt.id);
  localStorage.removeItem(K_MAPPE);                 // kein zweiter Stand derselben Daten
}

/**
 * v6-Migration: gespeicherte Mappen von `MAPPE_VERSION` 1 auf 2 heben —
 * Wandlage in Millimetern, Bemassungsliste je Geschoss ([L-1]/[K-10]).
 * Idempotent: eine Mappe, die schon Version 2 traegt, bleibt unberuehrt ([L-7]).
 */
function _migriereLageMm() {
  const roh = _leseProjekteRoh();
  if (!roh.length) return;
  const neu = roh.map((m) => mappeObjekt(normMappe(migriereMappe(m))));
  localStorage.setItem(K_PROJEKTE, JSON.stringify(neu));
}

/**
 * v7-Migration: Geschosskuerzel und Wandnummern einmal vergeben und festschreiben,
 * danach die Namen der Wandelemente abgleichen. Idempotent — eine schon nummerierte
 * Mappe bleibt wertgleich.
 */
function _migriereWandnummern() {
  const roh = _leseProjekteRoh();
  if (!roh.length) return;
  const neu = roh.map((m) => mappeObjekt(normMappe(m)));
  localStorage.setItem(K_PROJEKTE, JSON.stringify(neu));
  for (const m of neu) _gleicheNamenAb(m, true);
}

/**
 * Den erzeugten Wandnamen ([Wand_<Kuerzel>-<Nr>]) aus der Mappe in den Wandspeicher
 * ziehen — in den Eintrag UND in `wandelement.name`, denn Modul 1 schreibt den Namen
 * des Wandelements beim Speichern zurueck und Modul 7 zeichnet ihn. `geaendert` bleibt
 * stehen: ein Namensabgleich ist keine Bearbeitung der Wand.
 * @param {any} mappe @param {boolean} [still] ohne Benachrichtigung (Migration)
 */
function _gleicheNamenAb(mappe, still) {
  const map = _lesenMap();
  let dirty = false;
  for (const { wand } of alleWaende(mappe)) {
    const e = map[wand.id];
    if (!e || !wand.name) continue;
    if (e.name !== wand.name) { e.name = wand.name; dirty = true; }
    if (e.wandelement && typeof e.wandelement === "object" && e.wandelement.name !== wand.name) {
      e.wandelement = { ...e.wandelement, name: wand.name };
      dirty = true;
    }
  }
  if (!dirty) return;
  if (still) localStorage.setItem(K_ELEM, JSON.stringify(map));
  else _schreibenMap(map);
}

/** Der erzeugte Name einer eingetragenen Wand (null = in keinem Projekt eingetragen). */
function _sollName(wandId) {
  if (!wandId) return null;
  try {
    const ort = wandVerortung(wandId);
    return ort && ort.wand.name ? ort.wand.name : null;
  } catch { return null; }
}

/** Der Katalog des Altstands (Schluessel `sembla:katalog`) — nur fuer die Migration. */
function _leseAltKatalogRoh() {
  try {
    const raw = localStorage.getItem(K_KATALOG);
    if (!raw) return null;
    const o = JSON.parse(raw);
    return (o && typeof o === "object" && Array.isArray(o.produkte)) ? o : null;
  } catch { return null; }
}

// --- Lesen ----------------------------------------------------------------

/** @returns {Array<{id:string,name:string,wandelement:any,erstellt:string,geaendert:string}>}
 *  Alle Eintraege, neueste Aenderung zuerst. */
export function listeElemente() {
  const map = _lesenMap();
  return Object.values(map).sort((a, b) => (b.geaendert || "").localeCompare(a.geaendert || ""));
}

/** @param {string} id */
export function holeElement(id) {
  return _lesenMap()[id] || null;
}

/** @returns {string|null} id des aktiven Elements. */
export function aktivId() {
  try { return localStorage.getItem(K_AKTIV) || null; } catch { return null; }
}

/** @returns {object|null} der aktive Eintrag (mit Metadaten). */
export function aktivesElement() {
  const id = aktivId();
  return id ? holeElement(id) : null;
}

/** @returns {object|null} das aktive Wandelement — das lesen die Module. */
export function aktivesWandelement() {
  const e = aktivesElement();
  return e ? e.wandelement : null;
}

// --- Schreiben ------------------------------------------------------------

/**
 * Aktives Element setzen (oder Auswahl aufheben mit null).
 *
 * Nach [L-10] ist die Aktivierung streng hierarchisch: ist die Wand in einem
 * Geschoss eingetragen, muss GENAU DIESES Geschoss aktiv sein. Der Weg dorthin wird
 * benannt statt still mitaktiviert. Eine Wand ohne Eintrag (unverortet) hat keine
 * Eltern und ist jederzeit aktivierbar.
 * @param {string|null} id
 */
export function setzeAktiv(id) {
  if (id == null) { localStorage.removeItem(K_AKTIV); }
  else {
    const ort = wandVerortung(id);
    if (ort) {
      const aktiv = aktivesGeschoss();
      if (!aktiv || aktiv.geschoss.id !== ort.geschoss.id) {
        throw new Error(`Wand „${ort.wand.name || id}“ liegt in Geschoss „${ort.geschoss.name}“ `
          + `des Projekts „${ort.mappe.projekt.name}“ — erst dieses Geschoss aktiv setzen ([L-10]).`);
      }
    }
    localStorage.setItem(K_AKTIV, String(id));
  }
  _benachrichtige();
}

/**
 * Element speichern (neu anlegen oder bestehendes ueberschreiben).
 * `eingaben` bleibt erhalten (Modul 1 schreibt nur das Wandelement zurueck) und
 * kann optional gesetzt/gemergt werden (z. B. beim Projekt-Import).
 * @param {string} name @param {object} wandelement @param {string} [id]
 * @param {object} [eingaben] optionaler Eingaben-Patch (wird gemergt)
 * @returns {string} die id
 */
export function speichere(name, wandelement, id, eingaben) {
  const map = _lesenMap();
  const jetzt = _jetzt();
  const eid = id && map[id] ? id : (id || _neueId());
  const vorher = map[eid];
  // Eine eingetragene Wand heisst IMMER `Wand_<Kuerzel>-<Nr>` — ein mitgegebener
  // (etwa veralteter) Name schreibt das nicht zurueck, auch nicht im Wandelement.
  const soll = id ? _sollName(eid) : null;
  if (soll && wandelement && typeof wandelement === "object" && wandelement.name !== soll) {
    wandelement = { ...wandelement, name: soll };
  }
  map[eid] = {
    id: eid,
    name: (soll || name || wandelement?.name || "Wandelement").toString(),
    wandelement,
    eingaben: eingaben ? _merge(vorher?.eingaben || {}, eingaben) : (vorher?.eingaben || undefined),
    erstellt: vorher?.erstellt || jetzt,
    geaendert: jetzt,
  };
  if (map[eid].eingaben == null) delete map[eid].eingaben;
  // [A-10] Eine veraltete Bodenblech-Auswahl (gesperrte Laengen) wird beim Speichern durch den
  // zulaessigen Satz ersetzt — dieselbe Bereinigung, die `holeEingaben` beim Lesen zeigt.
  const bb = _bodenblechBereinigt(map[eid].eingaben);
  if (bb) map[eid].eingaben = bb;
  _schreibenMap(map);
  return eid;
}

/**
 * [A-10] (Felix Bauroth 08.12.2026) Eingaben mit bereinigter Bodenblech-Auswahl oder `null`, wenn
 * nichts zu tun ist. Enthaelt `planung.produkte.rollen.blech_boden` ein vorerst gesperrtes
 * Produkt (1125/875 …), gilt die GANZE Auswahl als veraltet und wird durch den zulaessigen Satz
 * des Projektkatalogs ersetzt (`bodenblechAuswahlBereinigt`). Der Rechenkern setzt die Laengen
 * unabhaengig davon ebenso zurueck (`blechAuswahlVeraltet`).
 * @param {any} eingaben @returns {any|null}
 */
function _bodenblechBereinigt(eingaben) {
  const pr = eingaben && eingaben.planung && eingaben.planung.produkte;
  const ids = pr && pr.rollen ? pr.rollen.blech_boden : null;
  if (!Array.isArray(ids) || !ids.length) return null;
  let neu = null;
  try { neu = bodenblechAuswahlBereinigt(holeKatalog(), ids.map(String)); } catch { neu = null; }
  if (!neu) return null;
  return { ...eingaben, planung: { ...eingaben.planung,
    produkte: { ...pr, rollen: { ...pr.rollen, blech_boden: neu } } } };
}

/**
 * Vergleichbarer Stand eines Wandelements (fuer die Pruefung auf veraltete Staende, s.
 * `speichereAktiv`). Gleiches Wandelement ⇔ gleiche Zeichenkette; `null`/fehlend ⇒ "null".
 * @param {any} we @returns {string}
 */
export function wandelementStand(we) {
  return JSON.stringify(we == null ? null : we);
}

/**
 * Das AKTIVE Element aktualisieren (Modul schreibt sein Ergebnis zurueck).
 * Ohne aktives Element wird ein neues angelegt und aktiv gesetzt.
 * @param {object} wandelement
 * @param {{basis?:string}} [opts] `basis`: Stand, auf dem der Aufrufer gearbeitet hat — weicht
 *   der gespeicherte ab, wird nicht geschrieben (Fehler mit `code === "veraltet"`).
 * @returns {string} id
 */
export function speichereAktiv(wandelement, opts) {
  const id = aktivId();
  // Schutz gegen veraltete Staende (Felix 07.12.2026, [L-3]): Wer mitgibt, auf welchem Stand
  // er gearbeitet hat (`basis` = `wandelementStand()` beim Laden bzw. nach dem letzten eigenen
  // Speichern), ueberschreibt nie ein inzwischen anderswo (anderer Tab: Geschossplan, Sammel-
  // Editor …) geaendertes Wandelement. Es wird NICHTS geschrieben; der Aufrufer laedt neu.
  if (id && opts && opts.basis !== undefined) {
    const jetzt = wandelementStand(holeElement(id)?.wandelement);
    if (jetzt !== opts.basis) {
      const e = new Error("Das Wandelement wurde inzwischen an anderer Stelle geändert "
        + "(z. B. im Geschossplan in einem anderen Tab) — der ältere Stand wird nicht zurückgespeichert.");
      /** @type {any} */ (e).code = "veraltet";
      throw e;
    }
  }
  const name = wandelement?.name || aktivesElement()?.name;
  const eid = speichere(name, wandelement, id || undefined);
  if (!id) setzeAktiv(eid);
  return eid;
}

/**
 * Wandelement loeschen. Ist die Wand in der Projektmappe verortet, wird ihr
 * Eintrag mitgeloescht: das Loeschen ist eine ausdrueckliche Nutzeraktion, und
 * ein zurueckbleibender Eintrag waere dauerhaft verwaist ([L-4]). Der umgekehrte
 * Weg gilt NICHT — ein verwaister Eintrag loescht nie ein Wandelement.
 *
 * Mit dem Eintrag gehen auch GENAU die Bemassungen SEINES Geschosses, die die
 * Wand als Bezug fuehren (#74): ein Mass ohne Bezugspunkt waere stiller Muell.
 * Fremde Waende, fremde Masse und andere Geschosse bleiben unberuehrt; die
 * Kennungen der entfernten Masse werden zurueckgegeben, damit der Aufrufer sie
 * BENENNEN kann statt still zu bereinigen ([L-4]/[P-9]).
 * @param {string} id
 * @returns {{bemassungen:string[]}} Kennungen der mit entfernten Bemassungen
 */
export function loesche(id) {
  const map = _lesenMap();
  if (!(id in map)) return { bemassungen: [] };
  delete map[id];
  _schreibenMap(map);
  if (aktivId() === id) setzeAktiv(null);
  let entfernt = [];
  try {
    const ort = wandVerortung(id);
    if (ort) {
      const r = bemassungenOhneWand(ort.mappe, ort.geschoss.id, id);
      entfernt = r.entfernt;
      setzeMappe(entferneWandAusMappe(r.mappe, id));
    }
  } catch { /* Mappe kaputt/fehlend: das Wandelement ist trotzdem geloescht */ }
  return { bemassungen: entfernt };
}

/**
 * Wandelement duplizieren (#74): tiefe, unabhaengige Kopie von Wandelement und
 * saemtlichen wandbezogenen `eingaben` unter NEUER stabiler id. Die Kopie wird
 * hier NICHT verortet und NICHT aktiv gesetzt — sie traegt keinerlei Lage- oder
 * Bemassungsbeziehung der Ausgangswand (die haengen an deren id in der Mappe),
 * und die Ausgangswand bleibt bit-genau unveraendert.
 *
 * Den Namen bekommt die Kopie erst mit dem Eintragen in ein Geschoss: dann die
 * NAECHSTE Wandnummer des Gebaeudes (`Wand_<Kuerzel>-<Nr>`). Ein Zusatz „(Kopie)“
 * entfaellt; bis dahin traegt sie vorlaeufig den Namen der Quelle.
 * @param {string} id Kennung der Ausgangswand
 * @param {string} [name] vorlaeufiger Anzeigename (Vorgabe: der Name der Quelle)
 * @returns {string} die id der Kopie
 */
export function dupliziere(id, name) {
  const quelle = _lesenMap()[id];
  if (!quelle) throw new Error(`Wandelement „${id}“ gibt es nicht.`);
  const klon = (x) => (x == null ? undefined : JSON.parse(JSON.stringify(x)));
  return speichere(name || quelle.name, klon(quelle.wandelement), undefined, klon(quelle.eingaben));
}

/**
 * Wandelement umbenennen — nur noch fuer eine Wand, die in KEINEM Projekt
 * eingetragen ist. Eine eingetragene Wand heisst `Wand_<Kuerzel>-<Nr>`; ihr Name ist
 * nicht frei aenderbar, der Versuch wird benannt abgewiesen und schreibt nichts.
 * @param {string} id @param {string} name
 */
export function umbenennen(id, name) {
  const map = _lesenMap();
  if (!map[id]) return;
  const ort = wandVerortung(id);
  if (ort) throw new Error(WANDNAME_FEST(ort.wand.name));
  map[id].name = (name || map[id].name).toString();
  map[id].geaendert = _jetzt();
  _schreibenMap(map);
}

// --- Datei-Export / -Import ----------------------------------------------

/** Sicherer Dateiname aus einem Elementnamen. */
function _dateiname(name) {
  const s = (name || "wandelement").toString().trim().replace(/[^\wäöüÄÖÜß .-]+/g, "_").replace(/\s+/g, "_");
  return (s || "wandelement") + ".json";
}

/**
 * Aktives (oder per id gewaehltes) Wandelement als JSON herunterladen.
 * Export = reines Wandelement-JSON (kompatibel zu den Modul-Tools).
 * @param {string} [id]
 */
export function exportiere(id) {
  const e = id ? holeElement(id) : aktivesElement();
  if (!e) throw new Error("Kein Element zum Export gewaehlt.");
  const blob = new Blob([JSON.stringify(e.wandelement, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = _dateiname(e.name);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/**
 * JSON-Text zu {name, wandelement, eingaben?} deuten. Akzeptiert:
 *  - Projekt v2 { format:'SEMBLA-Projekt', version:2, wandelement, eingaben }
 *  - Alt-Bundle { format:'SEMBLA-Projekt', wandelement, projekt?, verbinder_layout? }
 *  - reines Wandelement (length_mm + courses)
 *  - Wrapper { name?, wandelement }
 * @param {string} text @returns {{name:string, wandelement:object, eingaben?:object}}
 */
export function parseImport(text) {
  let obj;
  try { obj = JSON.parse(text); } catch { throw new Error("Datei ist kein gueltiges JSON."); }
  // Verwechseltes Format klar benennen statt „kein Wandelement erkannt“.
  if (obj && obj.format === "SEMBLA-Bauteilkatalog") {
    throw new Error("Das ist ein Bauteilkatalog — bitte im Abschnitt „Bauteilkatalog“ mit „Katalog importieren…“ laden.");
  }
  let we = null, name = null, eingaben;
  if (obj && obj.format === "SEMBLA-Projekt" && _istWandelement(obj.wandelement)) {
    we = obj.wandelement; name = obj.name || obj.wandelement.name;
    if (obj.eingaben && typeof obj.eingaben === "object") eingaben = obj.eingaben;   // Projekt v2
    else if (obj.projekt && typeof obj.projekt === "object") eingaben = { projekt: obj.projekt };  // Alt-Bundle
  }
  else if (_istWandelement(obj)) { we = obj; name = obj.name; }
  else if (obj && _istWandelement(obj.wandelement)) { we = obj.wandelement; name = obj.name || obj.wandelement.name; }
  if (!we) throw new Error("Kein Wandelement in der Datei erkannt (length_mm/courses fehlen).");
  // Alt-Dateien liefen nie durch migrieren() -> Wandtyp hier genauso einmalig ableiten.
  _normalisiereWandtyp({ wandelement: we, eingaben });
  return { name: (name || "Importiert").toString(), wandelement: we, eingaben };
}

/**
 * Text importieren: als neues Element ablegen (mit Eingaben) und aktiv setzen.
 * @param {string} text @param {string} [dateiname] @returns {string} id
 */
export function importiereText(text, dateiname) {
  const { name, wandelement, eingaben } = parseImport(text);
  const finalName = wandelement?.name || name || (dateiname ? dateiname.replace(/\.json$/i, "") : "Importiert");
  const id = speichere(finalName, wandelement, undefined, eingaben);
  setzeAktiv(id);
  return id;
}

/**
 * Datei (File) importieren. @param {File} file @returns {Promise<string>} id
 */
export function importiereDatei(file) {
  return file.text().then((text) => importiereText(text, file.name));
}

// --- Bauteilgeometrie (OBJ) ----------------------------------------------

/** @param {'i2'|'i3'} typ */
export function holeObj(typ) {
  try { return localStorage.getItem(K_OBJ(typ)); } catch { return null; }
}
/**
 * Speichert die OBJ-Datei eines Steintyps ZUSAMMEN mit ihrer Achsen-Zuordnung. Die
 * Zuordnung gehoert zur Datei: ohne `achsen` wird eine frueher gespeicherte entfernt (sie
 * galt der alten Datei), und es gilt wieder die Automatik.
 * @param {'i2'|'i3'} typ @param {string} inhalt
 * @param {{laenge:string,tiefe:string,hoehe:string,einheit:string}|null} [achsen]
 */
export function setzeObj(typ, inhalt, achsen) {
  localStorage.setItem(K_OBJ(typ), inhalt);
  if (achsen && typeof achsen === "object") localStorage.setItem(K_OBJ_ACHSEN(typ), JSON.stringify(achsen));
  else localStorage.removeItem(K_OBJ_ACHSEN(typ));
  _benachrichtige();
}
/** @param {'i2'|'i3'} typ */
export function loescheObj(typ) {
  localStorage.removeItem(K_OBJ(typ));
  localStorage.removeItem(K_OBJ_ACHSEN(typ));
  _benachrichtige();
}
/**
 * Achsen-Zuordnung der hochgeladenen OBJ-Datei (Hochachse, Laengsachse, Tiefe, Einheit) —
 * reine Darstellungsangabe der Bauteilgeometrie, keine Planungsdaten. Gelesen wird roh;
 * geprueft und normalisiert wird sie beim Verwenden (`normObjAchsen`, sembla-ifc.js).
 * @param {'i2'|'i3'} typ @returns {object|null} `null` = nichts gespeichert ⇒ Automatik
 */
export function holeObjAchsen(typ) {
  try {
    const roh = localStorage.getItem(K_OBJ_ACHSEN(typ));
    const a = roh ? JSON.parse(roh) : null;
    return a && typeof a === "object" ? a : null;
  } catch { return null; }
}
/**
 * Setzt die Achsen-Zuordnung der bereits gespeicherten OBJ-Datei; `null` entfernt sie
 * (zurueck zur Automatik). @param {'i2'|'i3'} typ @param {object|null} achsen
 */
export function setzeObjAchsen(typ, achsen) {
  if (achsen && typeof achsen === "object") localStorage.setItem(K_OBJ_ACHSEN(typ), JSON.stringify(achsen));
  else localStorage.removeItem(K_OBJ_ACHSEN(typ));
  _benachrichtige();
}

// --- Bauteilkatalog (eigene Ressource, EIN Katalog JE PROJEKT [L-12]) -----
// Der Katalog gehoert NICHT ins Projekt-JSON: er liegt im eigenen Speicher
// `sembla:kataloge` (Kennung -> Katalog), wird als eigene Datei
// (`SEMBLA-Bauteilkatalog`) getrennt vom Projekt/ZIP aus- und eingelesen und von
// Modul 0 gepflegt. Die ZUORDNUNG haengt am Projekt (`mappe.katalog` = Kennung);
// der wirksame Katalog folgt dem AKTIVEN Projekt. Ohne Zuordnung wird das gemeldet
// und KEIN Katalog geraten — insbesondere nicht der eines anderen Projekts.

/** Der ganze Katalogspeicher als { id: Katalog }. */
function _leseKataloge() {
  try {
    const raw = localStorage.getItem(K_KATALOGE);
    if (!raw) return {};
    const o = JSON.parse(raw);
    return (o && typeof o === "object" && !Array.isArray(o)) ? o : {};
  } catch { return {}; }
}

function _schreibeKataloge(map) {
  localStorage.setItem(K_KATALOGE, JSON.stringify(map));
}

/** Alle gespeicherten Kataloge (Reihenfolge = Einfuegereihenfolge). */
export function listeKataloge() {
  return Object.values(_leseKataloge()).filter((k) => k && Array.isArray(k.produkte));
}

/** Einen Katalog per Kennung lesen (null = unbekannt). @param {string} id */
export function katalogNachId(id) {
  const k = _leseKataloge()[String(id)];
  return (k && Array.isArray(k.produkte)) ? k : null;
}

/**
 * Zuordnungsstatus des wirksamen Katalogs ([L-12]) — die Begruendung zu `holeKatalog`.
 * @returns {{status:string, katalog:object|null, id:string|null, vorlage:boolean}}
 */
export function katalogStatus() {
  const m = holeMappe();
  if (!m) {
    // Ohne Projekt gibt es keine Zuordnungsfrage nach [L-12]. Dann gilt der zuletzt
    // AUSDRUECKLICH gesetzte Katalog (`sembla:aktiv:katalog`) — geraten wird auch hier
    // nichts: fehlt der Zeiger oder ist er verwaist, gibt es keinen Katalog. Sobald ein
    // Projekt aktiv ist, zaehlt ausschliesslich dessen Zuordnung.
    let zeiger = null;
    try { zeiger = localStorage.getItem(K_AKTIV_KAT); } catch { /* ignore */ }
    const k = zeiger ? katalogNachId(zeiger) : null;
    return k ? { status: "ok", katalog: k, id: String(zeiger), vorlage: istVorlagenKatalog(k) }
             : { status: "kein_projekt", katalog: null, id: null, vorlage: false };
  }
  if (!m.katalog) return { status: "nicht_zugeordnet", katalog: null, id: null, vorlage: false };
  const k = katalogNachId(m.katalog);
  return k ? { status: "ok", katalog: k, id: String(m.katalog), vorlage: istVorlagenKatalog(k) }
           : { status: "fehlt", katalog: null, id: String(m.katalog), vorlage: false };
}

/** @returns {object|null} der wirksame Katalog des aktiven Projekts ([L-12]). */
export function holeKatalog() {
  return katalogStatus().katalog;
}

/**
 * EIN Katalog-Slot schreiben und — sofern ein Projekt aktiv ist — diesem zuordnen.
 * Der EINZIGE Weg in `sembla:kataloge`; genau EIN Schluessel wird angefasst, alle
 * uebrigen Kataloge bleiben unveraendert.
 *
 * `zuordnen: false` (#108) schreibt AUSSCHLIESSLICH den Katalog-Slot: weder
 * `sembla:aktiv:katalog` noch `mappe.katalog` werden angefasst. Das braucht Modul 10,
 * weil dort JEDER gespeicherte Katalog bearbeitbar ist — auch einer, der dem aktiven
 * Projekt nicht zugeordnet ist. Ohne diese Option waere „bearbeiten" zwangslaeufig
 * „zuordnen", und die Zuordnung nach [L-12] wuerde nebenbei umgebogen. Der Schreibweg
 * bleibt dieser eine; die Option schaltet nur den ZUORDNUNGS-Teil ab.
 * @param {object} katalog @param {string} id @param {string|null} vorlagePfad
 * @param {boolean} [zuordnen] false = nur den Slot schreiben
 * @returns {object} der gespeicherte Katalog
 */
function _speichereKatalog(katalog, id, vorlagePfad, zuordnen = true) {
  const fehler = validiereKatalog(katalog);
  if (fehler.length) throw new Error("Katalog ungueltig:\n– " + fehler.join("\n– "));
  const m = holeMappe();
  // katalogObjekt() streicht alle internen Zusatzfelder — Kennung, Zeitstempel und
  // der Vorlagenmarker werden deshalb AUSDRUECKLICH wieder gesetzt.
  const gespeichert = { ...katalogObjekt(katalog), id: String(id), geaendert: _jetzt() };
  if (vorlagePfad) gespeichert[VORLAGE_FELD] = String(vorlagePfad);
  const speicher = _leseKataloge();
  speicher[gespeichert.id] = gespeichert;
  _schreibeKataloge(speicher);
  if (zuordnen) {
    localStorage.setItem(K_AKTIV_KAT, gespeichert.id); // greift nur ohne aktives Projekt
    if (m && m.katalog !== gespeichert.id) _schreibeMappe(setzeKatalogRef(m, gespeichert.id));
  }
  _benachrichtige();
  return gespeichert;
}

/**
 * Katalog speichern und — sofern ein Projekt aktiv ist — diesem zuordnen ([L-12]).
 * Ungueltige Kataloge werden abgelehnt (Fehler), nie stillschweigend zurechtgebogen.
 * Die Kennung bleibt stabil: ein Katalog MIT Kennung wird an ihr fortgeschrieben,
 * einer ohne bekommt eine neue. So ueberschreibt ein neu angelegter oder
 * importierter Katalog nie den bisherigen — er tritt neben ihn und wird zugeordnet.
 *
 * KOPIERSCHUTZ (#102): Zeigt die Kennung auf die kanonische VORLAGENRESSOURCE
 * (der aus `docs/vorlagen/` geladene Standardkatalog), wird sie NICHT veraendert.
 * Stattdessen entsteht VOR der Aenderung eine eigenstaendige Kopie mit NEUER
 * Kennung und ohne Vorlagenmarker; nur das AKTIVE Projekt zieht auf sie um.
 * Weil jeder Schreibweg der Oberflaeche (Katalogname, Produkt anlegen/bearbeiten/
 * loeschen, Import) durch genau diese Funktion laeuft, gibt es dazu keinen
 * ungeschuetzten Nebenweg. Massgebend ist der GESPEICHERTE Stand der Kennung —
 * nie ein vom Aufrufer mitgebrachter Marker und nie der Katalogname.
 * Der Rueckgabewert nennt eine erzeugte Kopie in `kopie_von`; gespeichert wird
 * dieses Feld nicht (es ist Meldung, kein Datum — keine Historie, [P-1]).
 *
 * `opts.zuordnen === false` (#108) schreibt nur den Katalog-Slot und laesst jede
 * Zuordnung unberuehrt — auch die einer neu entstandenen Vorlagenkopie. Der
 * Kopierschutz selbst bleibt davon unberuehrt: er greift immer.
 * @param {object} katalog @param {{zuordnen?:boolean}} [opts]
 * @returns {object} der gespeicherte Katalog
 */
export function setzeKatalog(katalog, opts = {}) {
  const zuordnen = !(opts && opts.zuordnen === false);
  const id = String((katalog && katalog.id) || "");
  const bestand = id ? _leseKataloge()[id] : null;
  if (id && istVorlagenKatalog(bestand)) {
    const kopie = _speichereKatalog(katalog, String(neueMappenId("kat")), null, zuordnen);
    return { ...kopie, kopie_von: id };
  }
  return _speichereKatalog(katalog, id || String(neueMappenId("kat")), null, zuordnen);
}

/** Kanonische Kennung der Standardkatalog-Vorlage ([#102]). @param {string} [pfad] */
export function vorlagenKatalogId(pfad) {
  return vorlageKatalogId(pfad || VORLAGE_KATALOG_PFAD);
}

/** Die gespeicherte Vorlagenressource (null = nicht in diesem Browser). @param {string} [pfad] */
export function holeVorlagenKatalog(pfad) {
  const k = katalogNachId(vorlagenKatalogId(pfad));
  return istVorlagenKatalog(k) ? k : null;
}

/**
 * Den Text der Repo-Vorlage als UNVERAENDERLICHE Standardkatalog-Ressource ablegen
 * ([#102]). Der EINZIGE Weg, der den kanonischen Vorlagen-Slot schreiben darf — und
 * damit bewusst am Kopierschutz von `setzeKatalog` vorbei. Ersetzt ausschliesslich
 * diesen einen Slot durch den frisch gelesenen Inhalt: eigene Kataloge und frueher
 * angelegte Kopien behalten ihre eigenen Kennungen und bleiben unangetastet.
 * Rekonstruiert wird nichts — der Inhalt kommt allein aus dem uebergebenen Text.
 * @param {string} text @param {string} [pfad] @param {{zuordnen?:boolean}} [opts]
 * @returns {object} der gespeicherte Katalog
 */
export function ladeVorlagenKatalog(text, pfad, opts = {}) {
  const p = String(pfad || VORLAGE_KATALOG_PFAD);
  return _speichereKatalog(parseKatalog(text), vorlageKatalogId(p), p,
                           !(opts && opts.zuordnen === false));
}

/**
 * Dem aktiven Projekt einen vorhandenen Katalog zuordnen oder die Zuordnung
 * aufheben (`null`). Der Katalog selbst bleibt unberuehrt ([L-12]).
 * @param {string|null} id
 */
export function setzeProjektKatalog(id) {
  const m = holeMappe();
  if (!m) throw new Error("Kein aktives Projekt — ein Katalog wird immer einem Projekt zugeordnet ([L-12]).");
  if (id != null && id !== "" && !katalogNachId(id)) throw new Error(`Unbekannter Bauteilkatalog „${id}“.`);
  if (id) localStorage.setItem(K_AKTIV_KAT, String(id));
  const gespeichert = _schreibeMappe(setzeKatalogRef(m, id == null || id === "" ? null : String(id)));
  _benachrichtige();
  return gespeichert;
}

/**
 * Einen Katalog entfernen, sofern ihn kein Projekt mehr verwendet, und eine
 * bestehende Zuordnung des AKTIVEN Projekts auf genau diesen Katalog aufheben.
 * Produktreferenzen in den Projekten bleiben bewusst stehen -> Warnung statt
 * stiller Bereinigung.
 *
 * Ohne Kennung gilt — wie bisher — der wirksame Katalog des aktiven Projekts.
 * Mit Kennung (#108, Modul 10) genau dieser eine: die Zuordnung wird nur dann
 * angefasst, wenn das aktive Projekt eben ihn fuehrt. Das ist die unvermeidbare
 * Folge des Loeschens, keine Zuordnungsaenderung nebenbei.
 * @param {string} [id_]
 */
export function loescheKatalog(id_) {
  const st = katalogStatus();
  const m = holeMappe();
  const id = (id_ != null && id_ !== "") ? String(id_) : st.id;
  if (m && m.katalog && String(m.katalog) === String(id)) {
    _schreibeMappe(setzeKatalogRef(m, null));
  }
  if (id) {
    const nochGenutzt = listeProjekte().some((p) => p.katalog === id);
    if (!nochGenutzt) {
      const speicher = _leseKataloge();
      delete speicher[id];
      _schreibeKataloge(speicher);
    }
    try { if (localStorage.getItem(K_AKTIV_KAT) === id) localStorage.removeItem(K_AKTIV_KAT); }
    catch { /* ignore */ }
  }
  _benachrichtige();
}

/**
 * Katalog-Datei-Text importieren (streng geprueft, getrennt vom Projektimport).
 * @param {string} text @returns {object} der gespeicherte Katalog
 */
export function importiereKatalogText(text, opts = {}) {
  return setzeKatalog(parseKatalog(text), opts);
}

/**
 * Katalog-Datei (File) importieren.
 * @param {File} file @param {{zuordnen?:boolean}} [opts] @returns {Promise<object>}
 */
export function importiereKatalogDatei(file, opts = {}) {
  return file.text().then((text) => importiereKatalogText(text, opts));
}

/**
 * Einen Katalog als eigene JSON-Datei herunterladen (nicht im Projekt-ZIP).
 * Ohne Kennung der wirksame Katalog des aktiven Projekts, mit Kennung (#108,
 * Modul 10) genau der gemeinte — gelesen wird, geschrieben nichts.
 * @param {string} [id]
 */
export function exportiereKatalog(id) {
  const k = (id != null && id !== "") ? katalogNachId(id) : holeKatalog();
  if (!k) {
    throw new Error((id != null && id !== "")
      ? `Unbekannter Bauteilkatalog \u201e${id}\u201c.`
      : "Kein Bauteilkatalog geladen.");
  }
  const obj = katalogObjekt(k);
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "SEMBLA_Bauteilkatalog_" + sicherName(obj.name) + ".json";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
  return obj;
}

/**
 * ALTBESTAND, unwirksam ([P-15]): die frueher in Modul 0 gepflegte Produktauswahl je
 * Kategorie. Nur noch LESEN — fuer die Unwirksamkeits-Meldung in Modul 0. Es gibt
 * bewusst KEINE Schreibfunktion mehr und keine Uebersetzung in Verwendungsrollen.
 * @param {string} [id]
 */
export function katalogAuswahl(id) {
  const k = holeEingaben(id).katalog || {};
  return k.auswahl || {};
}

// --- Projektmappen (Struktur + Lage, eigene Ressource) --------------------
// Projekt -> Gebaeude -> Geschoss -> Wandeintrag ([L-6]). Der Speicher haelt seit
// Schema v5 MEHRERE Mappen — je Projekt eine, in der Form voellig unveraendert
// (MAPPE_VERSION bleibt 1) — in der Liste `sembla:projekte`; genau eine davon ist
// aktiv (`sembla:aktiv:projekt`). Verknuepft wird ueber die stabile id des
// Wandeintrags ([L-4]); die Wandliste bleibt unveraendert der Wandspeicher, das
// Wandelement wird NIE angefasst ([L-3]).
//
// Die drei Zeiger Projekt -> Geschoss -> Wand bilden nach [L-10] einen PFAD: ein
// Geschoss laesst sich nur im AKTIVEN Projekt aktiv setzen, eine Wand nur in ihrem
// AKTIVEN Geschoss. Kein Aktivsetzen zieht die Ebenen darueber still mit; umgekehrt
// hebt ein Wechsel oben die Zeiger darunter AUF, statt sie auf Fremdes zu biegen.
// `sembla:aktiv:gebaeude` bleibt der interne Zeiger auf das eine Gebaeude des
// aktiven Projekts ([L-6]) und taucht in der Oberflaeche nicht mehr auf.

/** Rohe Mappenliste aus dem Speicher (ohne Normalisierung). @returns {any[]} */
function _leseProjekteRoh() {
  try {
    const raw = localStorage.getItem(K_PROJEKTE);
    if (!raw) return [];
    const o = JSON.parse(raw);
    return Array.isArray(o) ? o.filter((m) => m && typeof m === "object" && Array.isArray(m.gebaeude)) : [];
  } catch { return []; }
}

function _schreibeProjekte(liste) {
  localStorage.setItem(K_PROJEKTE, JSON.stringify(liste.map((m) => mappeObjekt(m))));
}

/** Alle Projektmappen in Anzeigereihenfolge (normalisiert). @returns {object[]} */
export function listeProjekte() {
  return _leseProjekteRoh().map(normMappe);
}

/** Eine Projektmappe per Projekt-Kennung (null = unbekannt). @param {string} id */
export function projektMappe(id) {
  return listeProjekte().find((m) => m.projekt.id === String(id)) || null;
}

/** @returns {string|null} Kennung des aktiven Projekts ([L-10]). */
export function aktivesProjektId() {
  try { return localStorage.getItem(K_AKTIV_PRJ) || null; } catch { return null; }
}

/**
 * Die Mappe des AKTIVEN Projekts (null = keines aktiv/angelegt).
 *
 * Fehlt der Zeiger oder ist er verwaist, wird NICHT geraten: es wird nur
 * zurueckgefallen, wenn es genau EIN Projekt gibt — dann ist die Wahl eindeutig.
 * @returns {object|null}
 */
export function holeMappe() {
  const alle = listeProjekte();
  if (!alle.length) return null;
  const id = aktivesProjektId();
  if (id) {
    const m = alle.find((x) => x.projekt.id === id);
    if (m) return m;
  }
  return alle.length === 1 ? alle[0] : null;
}

/** Alias mit sprechendem Namen — dieselbe Mappe wie `holeMappe`. */
export function aktivesProjekt() { return holeMappe(); }

/**
 * Aktives Projekt setzen (null = Auswahl aufheben). Nach [L-10] hebt ein
 * Projektwechsel die Zeiger DARUNTER auf — Geschoss und aktive Wand —, statt sie
 * auf einen fremden Eintrag zu biegen. Gehoerte die aktive Wand schon zum neuen
 * Projekt, bleibt sie erhalten: dann wird nichts gebogen.
 * @param {string|null} id
 */
export function setzeAktivesProjekt(id) {
  const vorher = aktivesProjektId();
  if (id == null || id === "") {
    localStorage.removeItem(K_AKTIV_PRJ);
  } else {
    if (!projektMappe(id)) throw new Error(`Unbekanntes Projekt „${id}“.`);
    localStorage.setItem(K_AKTIV_PRJ, String(id));
  }
  if (String(vorher || "") !== String(id || "")) {
    localStorage.removeItem(K_AKTIV_GEB);
    localStorage.removeItem(K_AKTIV_GS);
    const w = aktivId();
    const bleibt = w && id && (() => {
      const m = projektMappe(id);
      return !!(m && findeWand(m, w));
    })();
    if (!bleibt) localStorage.removeItem(K_AKTIV);
  }
  _benachrichtige();
}

/**
 * Eine Mappe in die Liste schreiben — STILL (ohne Benachrichtigung) und ohne
 * Pruefung der Zeiger. Interner Weg fuer `setzeMappe` und die Katalogzuordnung.
 * @param {object} mappe @returns {object} die gespeicherte Mappe
 */
function _schreibeMappe(mappe) {
  const m = normMappe(mappe);
  const gespeichert = { ...mappeObjekt(m), geaendert: _jetzt() };
  const liste = _leseProjekteRoh();
  const i = liste.findIndex((x) => x && x.projekt && String(x.projekt.id) === m.projekt.id);
  if (i >= 0) liste[i] = gespeichert; else liste.push(gespeichert);
  localStorage.setItem(K_PROJEKTE, JSON.stringify(liste));
  return gespeichert;
}

/**
 * Mappe setzen/ueberschreiben (anhand ihrer Projekt-Kennung). Ungueltige Mappen
 * werden abgelehnt (Fehler), nie stillschweigend zurechtgebogen ([P-9]). Eine noch
 * unbekannte Mappe wird angehaengt; ist noch kein Projekt aktiv, wird sie es.
 *
 * Der Wandnummern-Zaehler eines GESCHOSSES (seit 14.12.2026, vorher je Gebaeude) STEIGT
 * NUR: ein aelterer Stand (etwa ein Rueckgaengig-Schritt im Geschosseditor oder ein
 * ueberschreibender Import) setzt ihn nicht zurueck — sonst kaeme eine schon ausgegebene
 * Nummer erneut in Umlauf. Allein „Neu nummerieren“ (`nummeriereGeschossNeu`,
 * `nummeriereWaendeNeu`) darf ihn ausdruecklich neu setzen (`opts.zaehlerNeu`).
 * Danach werden die erzeugten Wandnamen in den Wandspeicher gezogen.
 * @param {object} mappe @param {{zaehlerNeu?:string|string[]}} [opts] Geschoss-Kennung(en)
 * @returns {object} die gespeicherte Mappe
 */
export function setzeMappe(mappe, opts) {
  const m = normMappe(_zaehlerAusSpeicher(mappe, opts && opts.zaehlerNeu));
  const fehler = validiereMappe(m);
  if (fehler.length) throw new Error("Projektmappe ungueltig:\n– " + fehler.join("\n– "));
  const neu = !projektMappe(m.projekt.id);
  const gespeichert = _schreibeMappe(m);
  if (neu && !aktivesProjektId()) localStorage.setItem(K_AKTIV_PRJ, m.projekt.id);
  _gleicheNamenAb(gespeichert, true);
  _benachrichtige();
  return gespeichert;
}

/**
 * Den gespeicherten Zaehler je GESCHOSS in eine zu schreibende Mappe uebernehmen, wenn er
 * hoeher ist (rein: liefert eine flache Kopie). VOR der Normalisierung, damit eine dabei neu
 * vergebene Nummer schon hinter dem gespeicherten Stand liegt. Ein gespeicherter Altstand
 * ohne Geschosszaehler wird erst normalisiert (Zaehler = hoechste Nummer des Geschosses).
 * @param {any} mappe @param {string|string[]} [ausser] Geschoss-Kennung(en), deren Zaehler neu gesetzt wird
 */
function _zaehlerAusSpeicher(mappe, ausser) {
  if (!mappe || typeof mappe !== "object" || !Array.isArray(mappe.gebaeude)) return mappe;
  const pid = mappe.projekt && mappe.projekt.id != null ? String(mappe.projekt.id) : null;
  const roh = pid ? _leseProjekteRoh().find((x) => String(x?.projekt?.id) === pid) : null;
  if (!roh) return mappe;
  const frei = new Set((Array.isArray(ausser) ? ausser : (ausser == null ? [] : [ausser])).map(String));
  /** @type {Map<string, number>} */
  const gespeichert = new Map();
  for (const g of normMappe(roh).gebaeude) for (const gs of g.geschosse) gespeichert.set(gs.id, gs.wand_nr_max);
  return {
    ...mappe,
    gebaeude: mappe.gebaeude.map((g) => {
      if (!g || typeof g !== "object" || !Array.isArray(g.geschosse)) return g;
      return {
        ...g,
        geschosse: g.geschosse.map((gs) => {
          if (!gs || typeof gs !== "object" || frei.has(String(gs.id))) return gs;
          const alt = gespeichert.get(String(gs.id)) || 0;
          return alt > (+gs.wand_nr_max || 0) ? { ...gs, wand_nr_max: alt } : gs;
        }),
      };
    }),
  };
}

/**
 * „Wandnummern neu berechnen“ fuer ein Gebaeude (Modul 0, nach Bestaetigung): jedes nicht
 * gesperrte Geschoss wird nach Lage neu nummeriert (wie „Neu nummerieren“ in Modul 9) und
 * sein Zaehler gesetzt — neben `nummeriereGeschossNeu` die einzige Stelle, an der ein
 * Zaehler sinken darf. Bereits ausgegebene Plaene passen danach nicht mehr.
 * @param {string} gebaeudeId @returns {object} die gespeicherte Mappe
 */
export function nummeriereWaendeNeu(gebaeudeId) {
  const m = listeProjekte().find((x) => findeGebaeude(x, gebaeudeId));
  if (!m) throw new Error(`Unbekanntes Gebäude „${gebaeudeId}“.`);
  const g = findeGebaeude(m, gebaeudeId);
  const ids = g.geschosse.filter((gs) => !gs.nummern_gesperrt).map((gs) => gs.id);
  return setzeMappe(nummeriereMappenWaendeNeu(m, gebaeudeId), { zaehlerNeu: ids });
}

/**
 * „Neu nummerieren“ eines Geschosses (Modul 9, nach Vorschau und Bestaetigung): Reihenfolge
 * nach Lage, 1 … n, Zaehler = n, Namen ziehen in den Wandspeicher. Gesperrt ⇒ Fehler.
 * @param {string} geschossId @returns {object} die gespeicherte Mappe
 */
export function nummeriereGeschossNeu(geschossId) {
  const m = listeProjekte().find((x) => findeGeschoss(x, geschossId));
  if (!m) throw new Error(`Unbekanntes Geschoss „${geschossId}“.`);
  return setzeMappe(nummeriereMappenGeschossNeu(m, geschossId), { zaehlerNeu: String(geschossId) });
}

/**
 * „Von Hand nummerieren“ eines Geschosses übernehmen (Modul 9, Felix 13./14.12.2026): Nummern
 * Start … Start + n − 1 in der Klickfolge, Zaehler neu, Namen ziehen in den Wandspeicher.
 * Unvollstaendig, doppelt oder gesperrt ⇒ Fehler.
 * @param {string} geschossId @param {ReadonlyArray<string>} folge @param {number} [start]
 * @returns {object} die gespeicherte Mappe
 */
export function nummeriereGeschossVonHand(geschossId, folge, start) {
  const m = listeProjekte().find((x) => findeGeschoss(x, geschossId));
  if (!m) throw new Error(`Unbekanntes Geschoss „${geschossId}“.`);
  return setzeMappe(nummeriereMappenGeschossVonHand(m, geschossId, folge, start), { zaehlerNeu: String(geschossId) });
}

/**
 * Schalter „Nummern sperren“ eines Geschosses (Modul 9).
 * @param {string} geschossId @param {boolean} an @returns {object} die gespeicherte Mappe
 */
export function setzeNummernSperre(geschossId, an) {
  const m = listeProjekte().find((x) => findeGeschoss(x, geschossId));
  if (!m) throw new Error(`Unbekanntes Geschoss „${geschossId}“.`);
  return setzeMappe(setzeMappenNummernSperre(m, geschossId, !!an));
}

/**
 * Export-Schutz: den Exporttag an den ausgegebenen Geschossen eines Projekts merken
 * (Modul 9 Export/Druck, Zeichnungsexport). Unbekannte Kennungen werden uebergangen.
 * @param {string} projektId @param {ReadonlyArray<string>} geschossIds @param {string} datum „JJJJ-MM-TT“
 * @returns {object|null} die gespeicherte Mappe (null = Projekt unbekannt)
 */
export function merkeExportDatum(projektId, geschossIds, datum) {
  const m = projektMappe(projektId);
  if (!m) return null;
  return setzeMappe(merkeMappenExportDatum(m, geschossIds, datum));
}

/**
 * Neues Projekt anlegen (mit einem Gebaeude und einem Geschoss nach [L-6]) und
 * aktiv setzen. Bestehende Projekte bleiben unberuehrt.
 * @param {string} [name] @param {{geschoss?:string, hoehe_mm?:number}} [opt]
 * @returns {object} die gespeicherte Mappe
 */
export function fuegeProjektHinzu(name, opt) {
  const m = setzeMappe(leereMappe(name, opt));
  setzeAktivesProjekt(m.projekt.id);
  return m;
}

/**
 * Ein Projekt samt Struktur entfernen. Ohne die ausdrueckliche Wahl `mitWaenden`
 * bleiben die WANDELEMENTE erhalten und gelten danach als „nicht eingetragen“
 * ([L-4] — keine stille Bereinigung); mit ihr werden genau die diesem Projekt
 * zugeordneten Wandelemente ueber `loesche()` mit entfernt (#85, siehe
 * `_loescheStruktur`). Planbilder haengen an der Geschoss-Kennung und werden von
 * der Oberflaeche getrennt entfernt ([L-8]) — die betroffenen Geschosse stehen
 * dafuer in der Rueckgabe. War das Projekt aktiv, werden die Zeiger darunter nach
 * [L-10] aufgehoben.
 * @param {string} id @param {{mitWaenden?:boolean}} [opts]
 * @returns {object|null} Loeschbericht (`mappe` = die entfernte Mappe) oder null
 */
export function loescheProjekt(id, opts) {
  return _loescheStruktur("projekt", id, opts);
}

/**
 * Ein Geschoss samt seiner Wandeintraege entfernen — wahlweise mit den zugeordneten
 * Wandelementen (#85). Ohne die Wahl verhaelt es sich wie bisher: die Struktur geht,
 * die Wandelemente bleiben und gelten als „nicht eingetragen“ ([L-4]).
 * @param {string} geschossId @param {{mitWaenden?:boolean}} [opts]
 * @returns {object|null} Loeschbericht oder null (unbekanntes Geschoss)
 */
export function loescheGeschoss(geschossId, opts) {
  return _loescheStruktur("geschoss", geschossId, opts);
}

/**
 * Ein Gebaeude samt seiner Geschosse entfernen — wahlweise mit den darunter
 * zugeordneten Wandelementen (#85). Modul 0 zeigt die Gebaeudeebene nach [L-6]
 * nicht; dieser Weg ist deshalb bewusst nur die Speicherfunktion und hat kein
 * Bedienelement.
 * @param {string} gebaeudeId @param {{mitWaenden?:boolean}} [opts]
 * @returns {object|null} Loeschbericht oder null (unbekanntes Gebaeude)
 */
export function loescheGebaeude(gebaeudeId, opts) {
  return _loescheStruktur("gebaeude", gebaeudeId, opts);
}

// --- Struktur loeschen, wahlweise mit den zugeordneten Waenden (#85) -------
// Bisher blieben die Wandelemente beim Loeschen einer Struktur IMMER erhalten
// ([L-4]: gemeldet, nie still bereinigt) und waren nur einzeln loeschbar. DANEBEN —
// nie an ihrer Stelle — steht jetzt die ausdrueckliche Wahl, die zugeordneten
// Wandelemente mitzuloeschen. Es entsteht dabei KEIN neues Datum: gefragt wird in
// Modul 0, entschieden wird je Aufruf, gespeichert wird davon nichts (kein neues
// Feld, kein Sprung von SCHEMA_VERSION/MAPPE_VERSION/PROJEKT_VERSION).
//
// Gemeinsame Regeln aller drei Wege:
//  – Betroffen ist ausschliesslich, was IN der geloeschten Struktur eingetragen ist;
//    fremde Wandelemente werden nie angefasst.
//  – Geloescht wird je Wand ueber den EINEN bestehenden Loeschweg `loesche()`: er
//    entfernt Wandelement und wandbezogene `eingaben` gemeinsam und raeumt
//    Mappeneintrag samt anhaengender Bemassungen mit (#74).
//  – Ein VERWAISTER Eintrag (Mappeneintrag ohne Wandelement) wird uebergangen und
//    benannt, nicht als Fehler behandelt ([L-4]).
//  – Der Vorgang ist unteilbar: scheitert etwas mittendrin, steht der vorherige
//    Stand vollstaendig wieder (`momentaufnahme`/`stelleWiederHer`).
//  – Das PLANBILD liegt in der eigenen IndexedDB ([L-8]) und wird hier NIE angefasst;
//    die betroffenen Geschosse stehen in der Rueckgabe, damit die Oberflaeche sie
//    wie bisher aufraeumen kann.

/**
 * Rein lesende Vorschau: was haengt an dieser Struktur? Sie ist die EINE Quelle
 * fuer die Anzahl VOR der Abfrage und fuer die Planbildliste — gezaehlt wird nie
 * an zwei Stellen verschieden. Schreibt nichts.
 * @param {'projekt'|'gebaeude'|'geschoss'} art @param {string} id
 * @returns {{art:string,id:string,name:string,projekt:string,mappe:object,
 *            geschosse:Array<{id:string,name:string,hatPlan:boolean}>,
 *            waende:Array<{id:string,name:string,geschoss:string}>,
 *            vorhanden:Array<{id:string,name:string,geschoss:string}>,
 *            verwaist:Array<{id:string,name:string,geschoss:string}>}|null}
 */
export function strukturWaende(art, id) {
  const a = String(art || "");
  const kennung = String(id == null ? "" : id);
  for (const m of listeProjekte()) {
    let name = null, geschosse = null;
    if (a === "projekt") {
      if (m.projekt.id !== kennung) continue;
      name = m.projekt.name;
      geschosse = alleGeschosse(m).map((x) => x.geschoss);
    } else if (a === "gebaeude") {
      const g = findeGebaeude(m, kennung);
      if (!g) continue;
      name = g.name; geschosse = g.geschosse;
    } else if (a === "geschoss") {
      const t = findeGeschoss(m, kennung);
      if (!t) continue;
      name = t.geschoss.name; geschosse = [t.geschoss];
    } else {
      throw new Error(`Unbekannte Strukturart „${art}“.`);
    }
    const waende = [], vorhanden = [], verwaist = [];
    for (const gs of geschosse) {
      for (const w of gs.waende) {
        const el = holeElement(w.id);
        // Der Anzeigename kommt aus dem Wandelement, sonst aus dem Eintrag — ein
        // verwaister Eintrag muss BENENNBAR bleiben ([L-4]).
        const eintrag = { id: w.id, name: (el && el.name) || w.name || w.id, geschoss: gs.name };
        waende.push(eintrag);
        (el ? vorhanden : verwaist).push(eintrag);
      }
    }
    return {
      art: a, id: kennung, name, projekt: m.projekt.name, mappe: m,
      geschosse: geschosse.map((gs) => ({ id: gs.id, name: gs.name, hatPlan: !!gs.plan })),
      waende, vorhanden, verwaist,
    };
  }
  return null;
}

/**
 * Der eine Loeschweg hinter `loescheProjekt`/`loescheGeschoss`/`loescheGebaeude`.
 * @param {'projekt'|'gebaeude'|'geschoss'} art @param {string} id
 * @param {{mitWaenden?:boolean}} [opts]
 */
function _loescheStruktur(art, id, opts) {
  const info = strukturWaende(art, id);
  if (!info) return null;
  const mitWaenden = !!(opts && opts.mitWaenden === true);
  const sicherung = momentaufnahme();
  const entfernt = [], bemassungen = [];
  try {
    if (mitWaenden) {
      // NUR die Waende mit Wandelement — `loesche()` kehrt fuer einen verwaisten
      // Eintrag ohnehin wirkungslos zurueck; er geht unten mit der Struktur.
      for (const w of info.vorhanden) {
        const r = loesche(w.id);
        bemassungen.push(...((r && r.bemassungen) || []));
        entfernt.push(w);
      }
    }
    if (art === "projekt") {
      const liste = _leseProjekteRoh().filter((m) => String(m?.projekt?.id) !== info.id);
      localStorage.setItem(K_PROJEKTE, JSON.stringify(liste));
      if (aktivesProjektId() === info.id) {
        localStorage.removeItem(K_AKTIV_PRJ);
        localStorage.removeItem(K_AKTIV_GEB);
        localStorage.removeItem(K_AKTIV_GS);
      }
    } else {
      // FRISCH lesen: jedes `loesche()` oben hat die Mappe selbst fortgeschrieben,
      // `info.mappe` ist danach ein veralteter Stand und wuerde die Wandeintraege
      // wieder herstellen.
      const frisch = listeProjekte().find((m) => (art === "geschoss"
        ? findeGeschoss(m, info.id) : findeGebaeude(m, info.id)));
      if (!frisch) throw new Error(`„${info.name}“ ist nicht mehr vorhanden.`);
      setzeMappe(art === "geschoss"
        ? entferneGeschossAusMappe(frisch, info.id, { mitWaenden: true })
        : entferneGebaeudeAusMappe(frisch, info.id, { mitInhalt: true }));
      // Zeiger nach [L-10] aufheben statt auf Fremdes biegen.
      if (art === "gebaeude" && aktivesGebaeudeId() === info.id) localStorage.removeItem(K_AKTIV_GEB);
      const gsAktiv = aktivesGeschossId();
      if (gsAktiv && info.geschosse.some((g) => g.id === gsAktiv)) localStorage.removeItem(K_AKTIV_GS);
    }
  } catch (e) {
    stelleWiederHer(sicherung);
    throw new Error("Nicht gelöscht — der vorherige Stand wurde vollständig wiederhergestellt. "
      + "Grund: " + (e && e.message ? e.message : e));
  }
  _benachrichtige();
  return {
    ...info, mitWaenden, entfernt, bemassungen,
    erhalten: mitWaenden ? [] : info.vorhanden,
  };
}

/** Aktive Mappe liefern oder ein neues Projekt anlegen (Struktur nach [L-6]). */
export function mappeOderNeu(name) {
  return holeMappe() || fuegeProjektHinzu(name);
}

/** Das aktive Projekt entfernen. Waende, Eingaben und Kataloge bleiben unberuehrt. */
export function loescheMappe() {
  const id = holeMappe()?.projekt?.id;
  if (id) loescheProjekt(id); else _benachrichtige();
}

/**
 * Die AKTIVE Mappe mit einer REINEN Funktion aendern (lesen → anwenden → pruefen →
 * schreiben). Wirft die Funktion, bleibt der Speicher unveraendert.
 * @param {(m:object) => object} fn @returns {object} die gespeicherte Mappe
 */
export function aendereMappe(fn) {
  return setzeMappe(fn(mappeOderNeu()));
}

// --- Nummernblasen im Lageplan (Modul 9, Felix Bauroth 02.12.2026) --------
// Die gezogene Blasenlage ist eine Darstellungsangabe am Wandeintrag der Mappe
// (`wand.blase_mm`, Papier-mm relativ zur Wandmitte, s. `normBlase`). Geschrieben
// wird in das Projekt des BLATTBEZUGS — ein aktiver Zeiger wird dabei nie gesetzt
// ([L-10]); `setzeMappe` setzt ihn nur fuer ein neues Projekt, und das gibt es hier nicht.

/** Die Mappe eines vorhandenen Projekts — sonst benannter Fehler statt Neuanlage. */
function _vorhandeneMappe(projektId) {
  const m = projektMappe(projektId);
  if (!m) throw new Error(`Projekt „${projektId}“ gibt es in diesem Browser nicht.`);
  return m;
}

/**
 * Gezogene Blasenlage einer Wand setzen (`{x, y}`) oder aufheben (`null` = wieder
 * automatisch platziert). @returns {object} die gespeicherte Mappe
 */
export function setzeWandBlase(projektId, wandId, versatz) {
  return setzeMappe(setzeMappenBlase(_vorhandeneMappe(projektId), wandId, versatz));
}

/** Alle gezogenen Blasenlagen eines Geschosses aufheben. @returns {object} die gespeicherte Mappe */
export function blasenZuruecksetzen(projektId, geschossId) {
  return setzeMappe(setzeMappenBlasenZurueck(_vorhandeneMappe(projektId), geschossId));
}

// --- Projekt-Kopfdaten ([L-11]) -------------------------------------------
// Die Kopfdaten leben AM PROJEKT und nirgends sonst. `eingaben.projekt` am
// Wandelement wird nicht mehr geschrieben und nur noch als RUECKFALL gelesen,
// wenn die Wand keinem Projekt zugeordnet ist — zusammengefuehrt wird nie.

/** Kopfdaten des aktiven Projekts setzen (Patch, leerer Wert loescht das Feld). */
export function setzeKopfdaten(patch) {
  const m = holeMappe();
  if (!m) throw new Error("Kein aktives Projekt — Kopfdaten gehören zum Projekt ([L-11]).");
  const gespeichert = setzeMappe(setzeMappenKopfdaten(m, patch));
  return gespeichert;
}

/**
 * Wirksame Kopfdaten einer Wand ([L-11]) samt benannter Quelle. Genau EINE Quelle
 * gilt: das Projekt, in dem die Wand eingetragen ist. Nur wenn sie keinem Projekt
 * zugeordnet ist, gilt der Altbestand `eingaben.projekt` als Rueckfall.
 * @param {string} [id] Wandkennung (Default: aktive Wand)
 * @returns {{kopfdaten:Record<string,any>, quelle:'projekt'|'wandelement', projekt:string|null}}
 */
export function wirksameKopfdaten(id) {
  const wid = id || aktivId();
  const ort = wid ? wandVerortung(wid) : null;
  if (ort && ort.mappe) {
    return { kopfdaten: mappeKopfdaten(ort.mappe), quelle: "projekt", projekt: ort.mappe.projekt.name };
  }
  const alt = (wid ? holeEingaben(wid) : holeEingaben()).projekt || {};
  return { kopfdaten: { ...alt }, quelle: "wandelement", projekt: null };
}

/**
 * Eingaben einer Wand mit den WIRKSAMEN Kopfdaten ([L-11]) — fuer Zeichnung,
 * Schriftfeld und Export. Der Abschnitt `projekt` wird vollstaendig ERSETZT, nie
 * gemischt; der gespeicherte Altbestand bleibt davon unberuehrt.
 * @param {string} [id]
 */
export function eingabenMitKopfdaten(id) {
  const e = holeEingaben(id);
  return { ...e, projekt: wirksameKopfdaten(id).kopfdaten };
}

// --- Hinweistexte der Plaene je Projekt (T93, Felix 16.12.2026) -----------
// Leben am PROJEKT (`mappe.projekt.hinweise`) wie die Kopfdaten ([L-11]). Ohne `projektId`
// gilt das aktive Projekt (Modul 7, wie `setzeKopfdaten`); Modul 9 reicht das Projekt seines
// Blattbezugs herein, ohne es aktiv zu setzen ([N-2]).

/** Hinweise eines Projekts (leeres Objekt = Vorlagen). @param {string} [projektId] */
export function projektHinweise(projektId) {
  const m = projektId ? projektMappe(projektId) : holeMappe();
  return mappeHinweise(m);
}

/**
 * Hinweise am Projekt setzen (Patch: Text = eigener Text, null = Vorlage; `vorspannung`).
 * @param {Record<string, any>} patch @param {string} [projektId] @returns {object} gespeicherte Mappe
 */
export function setzeProjektHinweise(patch, projektId) {
  const m = projektId ? _vorhandeneMappe(projektId) : holeMappe();
  if (!m) throw new Error("Kein aktives Projekt — die Hinweistexte gehören zum Projekt.");
  return setzeMappe(setzeMappenHinweise(m, patch));
}

// --- Abdeckblech-Schrauben je Projekt (T81, Felix 16.12.2026) -----------
// Die Sollzahl der Bohrschrauben je Abdeckblechlaenge und Seite ist ein PROJEKTparameter
// (`mappe.projekt.abdeckblech_schrauben`, Modul 1 › Auslegung). Gerechnet wird sie in
// `sembla-bom.js`, das keine Speicherschicht kennt: dieser Baustein setzt dort beim Laden und
// nach jeder Aenderung die Werte des Projekts, das gerade gilt — das der aktiven Wand, sonst
// das aktive Projekt. Ohne Projekt gelten die Startwerte.

/** Projekt, dessen Parameter gerade gelten (aktive Wand, sonst aktives Projekt) oder null. */
function _parameterMappe() {
  try {
    const wid = aktivId();
    const ort = wid ? wandVerortung(wid) : null;
    return (ort && ort.mappe) || holeMappe();
  } catch { return null; }
}

function _abdeckblechSync() {
  try { setzeAbdeckblechSchraubenSoll(mappeAbdeckblechSoll(_parameterMappe())); }
  catch { setzeAbdeckblechSchraubenSoll(null); }
}

/** Wirksame Schrauben-Sollzahlen (vollstaendig) und ob ein Projekt dahintersteht. */
export function abdeckblechSchrauben() {
  const m = _parameterMappe();
  return { werte: mappeAbdeckblechSoll(m), projekt: m ? m.projekt.name : null };
}

/**
 * Schrauben-Sollzahlen im geltenden Projekt speichern (Teilangabe je Laenge; unzulaessige
 * Werte fallen auf den Startwert). Danach rechnen alle Leser neu (Benachrichtigung).
 * @param {Record<string, number>} werte @returns {object} die gespeicherte Mappe
 */
export function setzeAbdeckblechSchrauben(werte) {
  const m = _parameterMappe();
  if (!m) throw new Error("Kein Projekt — die Schraubenzahl der Abdeckbleche gilt je Projekt.");
  const neu = { ...mappeAbdeckblechSoll(m), ...(werte || {}) };
  return setzeMappe({ ...m, projekt: { ...m.projekt, abdeckblech_schrauben: neu } });
}

// --- aktive Zeiger --------------------------------------------------------

/** @returns {string|null} */
export function aktivesGebaeudeId() {
  try { return localStorage.getItem(K_AKTIV_GEB) || null; } catch { return null; }
}
/** @returns {string|null} */
export function aktivesGeschossId() {
  try { return localStorage.getItem(K_AKTIV_GS) || null; } catch { return null; }
}

/**
 * Aktives Gebaeude setzen (null = Auswahl aufheben). Interner Zeiger: die Oberflaeche
 * zeigt die Gebaeude-Ebene nach [L-6] nicht. Das Gebaeude muss zum AKTIVEN Projekt
 * gehoeren ([L-10]). Gehoert das aktive Geschoss nicht zu diesem Gebaeude, wird sein
 * Zeiger AUFGEHOBEN statt auf ein fremdes Geschoss gebogen.
 * @param {string|null} id
 */
export function setzeAktivesGebaeude(id) {
  if (id == null) {
    localStorage.removeItem(K_AKTIV_GEB);
    localStorage.removeItem(K_AKTIV_GS);
    _benachrichtige();
    return;
  }
  const m = holeMappe();
  const geb = m ? findeGebaeude(m, id) : null;
  if (!geb) throw new Error(`Unbekanntes Gebäude „${id}“ im aktiven Projekt.`);
  localStorage.setItem(K_AKTIV_GEB, String(id));
  const gsId = aktivesGeschossId();
  if (gsId && !geb.geschosse.some((gs) => gs.id === gsId)) localStorage.removeItem(K_AKTIV_GS);
  _benachrichtige();
}

/**
 * Aktives Gebaeude. Fehlt der Zeiger oder ist er verwaist, wird NICHT geraten:
 * es wird nur zurueckgefallen, wenn die Mappe genau EIN Gebaeude hat ([L-6]).
 * @returns {object|null}
 */
export function aktivesGebaeude() {
  const m = holeMappe();
  if (!m) return null;
  const id = aktivesGebaeudeId();
  if (id) {
    const geb = findeGebaeude(m, id);
    if (geb) return geb;
  }
  return m.gebaeude.length === 1 ? m.gebaeude[0] : null;
}

/**
 * Aktives Geschoss setzen (null = Auswahl aufheben). Nach [L-10] geht das NUR im
 * aktiven Projekt: ein Geschoss eines anderen Projekts wird abgewiesen und der Weg
 * dorthin benannt — das Projekt wird nicht still mitaktiviert. Das zugehoerige
 * Gebaeude wird als interner Zeiger mitgesetzt, damit beide nie auseinanderlaufen;
 * eine aktive Wand ausserhalb des neuen Geschosses verliert ihren Zeiger.
 * @param {string|null} id
 */
export function setzeAktivesGeschoss(id) {
  if (id == null) {
    localStorage.removeItem(K_AKTIV_GS);
  } else {
    const m = holeMappe();
    const treffer = m ? findeGeschoss(m, id) : null;
    if (!treffer) {
      const fremd = listeProjekte().find((p) => findeGeschoss(p, id));
      throw new Error(fremd
        ? `Geschoss „${findeGeschoss(fremd, id).geschoss.name}“ gehört zum Projekt „${fremd.projekt.name}“ — `
          + "erst dieses Projekt aktiv setzen ([L-10])."
        : `Unbekanntes Geschoss „${id}“.`);
    }
    const vorher = aktivesGeschossId();
    localStorage.setItem(K_AKTIV_GS, String(id));
    localStorage.setItem(K_AKTIV_GEB, treffer.gebaeude.id);
    if (String(vorher || "") !== String(id)) {
      const w = aktivId();
      if (w && !treffer.geschoss.waende.some((x) => x.id === w)) localStorage.removeItem(K_AKTIV);
    }
  }
  _benachrichtige();
}

/**
 * Aktives Geschoss samt Gebaeude — immer innerhalb des aktiven Projekts. Fehlt der
 * Zeiger oder ist er verwaist, wird NICHT geraten: es wird nur zurueckgefallen, wenn
 * das Projekt genau EIN Geschoss hat.
 * @returns {{gebaeude:object, geschoss:object}|null}
 */
export function aktivesGeschoss() {
  const m = holeMappe();
  if (!m) return null;
  const id = aktivesGeschossId();
  if (id) {
    const treffer = findeGeschoss(m, id);
    if (treffer) return treffer;
  }
  const alle = alleGeschosse(m);
  return alle.length === 1 ? alle[0] : null;
}

// --- Verortung von Waenden ([L-3]/[L-4]) ----------------------------------

/**
 * Eine Wand in einem Geschoss eintragen oder ihre Lage aendern. Die id ist die
 * Kennung des WANDELEMENTS — sie wird hier nie vergeben und das Wandelement nie
 * geschrieben ([L-3]). Eine ungueltige Lage wird abgewiesen, nicht gerundet.
 *
 * @param {string} wandId @param {string} geschossId
 * @param {{name?:string, datei?:string|null, lage?:any}} [daten]
 * @returns {object} die gespeicherte Mappe
 */
export function verorteWand(wandId, geschossId, daten) {
  const e = holeElement(wandId);
  const d = daten || {};
  // Das Zielgeschoss bestimmt das Projekt — nicht der aktive Zeiger. So laesst sich
  // eine Wand auch in einem gerade nicht aktiven Projekt eintragen, ohne dass dafuer
  // still ein Zeiger umgesetzt wuerde ([L-10]).
  const ziel = listeProjekte().find((m) => findeGeschoss(m, geschossId)) || mappeOderNeu();
  // Steht die Wand bereits in einem ANDEREN Projekt, wird der alte Eintrag entfernt —
  // eine Wand gehoert zu genau einem Projekt (sonst gaebe es zwei Lagen fuer dieselbe Wand).
  const vorher = wandVerortung(wandId);
  if (vorher && vorher.mappe.projekt.id !== ziel.projekt.id) {
    setzeMappe(entferneWandAusMappe(vorher.mappe, wandId));
  }
  return setzeMappe(setzeWand(ziel, geschossId, {
    id: String(wandId),
    name: d.name !== undefined ? d.name : (e?.name || String(wandId)),
    datei: d.datei,
    lage: d.lage,
  }));
}

// --- Geschossplan ([L-8]/[L-9]) -------------------------------------------
// Hier steht AUSSCHLIESSLICH die Beschreibung des Plans (Dateiname, Bildmasse,
// Massstab, Versatz). Das BILD liegt nie im localStorage, sondern in der eigenen
// Plan-Datenbank (docs/shared/sembla-plan.js) — sonst risse ein 5-MB-Grundriss
// den gesamten Projektstand mit ([L-8]).

/**
 * Planbeschreibung eines Geschosses setzen oder aufheben (`null` = kein Plan).
 * @param {string} geschossId @param {any} plan @returns {object} die gespeicherte Mappe
 */
export function setzeGeschossPlan(geschossId, plan) {
  return aendereMappe((m) => setzePlan(m, geschossId, plan));
}

/**
 * Massstab/Versatz eines vorhandenen Plans aendern ([L-9]). Wandlagen bleiben
 * dabei unberuehrt — eine Neukalibrierung verschiebt keine Wand ([L-1]).
 * @param {string} geschossId
 * @param {{mm_je_pixel?:number|null, versatz_x_mm?:number, versatz_y_mm?:number}} patch
 * @returns {object} die gespeicherte Mappe
 */
export function setzeGeschossPlanAnsicht(geschossId, patch) {
  return aendereMappe((m) => setzePlanAnsicht(m, geschossId, patch));
}

/** Planbeschreibung eines Geschosses (null = keiner hinterlegt). @param {string} geschossId */
export function geschossPlan(geschossId) {
  const m = holeMappe();
  const treffer = m ? findeGeschoss(m, geschossId) : null;
  return treffer ? treffer.geschoss.plan : null;
}

/**
 * Lage-Eintrag einer Wand — ueber ALLE Projekte hinweg gesucht, denn eine Wand
 * gehoert zu genau einem Projekt und muss auch aus einem anderen heraus benennbar
 * bleiben ([L-4]). `null` = in keinem Projekt eingetragen.
 * @param {string} wandId
 * @returns {{mappe:object, gebaeude:object, geschoss:object, wand:object}|null}
 */
export function wandVerortung(wandId) {
  for (const m of listeProjekte()) {
    const treffer = findeWand(m, wandId);
    if (treffer) return { mappe: m, ...treffer };
  }
  return null;
}

/**
 * Referenzabgleich Projekte ↔ Wandspeicher ([L-4]). Meldet nur, bereinigt nie.
 * Gezaehlt wird ueber ALLE Projekte: eine Wand gilt erst dann als unverortet, wenn
 * sie in keinem einzigen Projekt eingetragen ist.
 * `ohneLage` traegt je Wand zusaetzlich `projekt`/`projektId` und `geschoss`/`geschossId`.
 * @returns {{verwaist:Array<object>, unverortet:string[], ohneLage:Array<object>}}
 */
export function mappeReferenzen() {
  const elemente = listeElemente().map((e) => ({ id: e.id, name: e.name }));
  const alle = listeProjekte();
  if (!alle.length) return { verwaist: [], unverortet: elemente.map((e) => e.id), ohneLage: [] };
  const verwaist = [], ohneLage = [];
  const inMappe = new Set();
  for (const m of alle) {
    for (const { wand } of alleWaende(m)) inMappe.add(wand.id);
    const r = pruefeReferenzen(m, elemente);
    verwaist.push(...r.verwaist);
    // Projekt mitgeben: die Meldung „nicht verortet“ nennt je Wand Projekt und Geschoss
    // (Felix Bauroth 11.12.2026).
    ohneLage.push(...r.ohneLage.map((w) => ({ ...w, projekt: m.projekt.name, projektId: m.projekt.id })));
  }
  const vorhanden = new Set(elemente.map((e) => e.id));
  return {
    verwaist,
    unverortet: [...vorhanden].filter((id) => !inMappe.has(id)),
    ohneLage,
  };
}

// --- Mappen-Datei ---------------------------------------------------------

/** Mappen-Datei-Text importieren (streng geprueft, getrennt vom Wandimport). */
export function importiereMappeText(text) {
  return setzeMappe(parseMappe(text));
}

/** Mappen-Datei (File) importieren. @param {File} file @returns {Promise<object>} */
export function importiereMappeDatei(file) {
  return file.text().then((text) => importiereMappeText(text));
}

// --- Vollstaendiges Projektarchiv ([L-13]) --------------------------------
// Der Inhalt eines Archivs wird in `sembla-archiv.js` gedeutet und geprueft (rein,
// ohne Speicherzugriff). Hier steht nur das SCHREIBEN — und zwar so, dass es
// entweder ganz gelingt oder gar nicht: vorher eine Momentaufnahme, hinterher im
// Fehlerfall der vollstaendige Ruecksprung. Ein halb importiertes Projekt waere
// schlimmer als ein gescheiterter Import.

/** Die Schluessel, die ein Archivimport anfasst — mehr wird nie gesichert oder ersetzt. */
const ARCHIV_SCHLUESSEL = [K_ELEM, K_AKTIV, K_PROJEKTE, K_AKTIV_PRJ, K_AKTIV_GEB, K_AKTIV_GS];

/**
 * Rohstand der vom Archivimport betroffenen Schluessel sichern. Bewusst eine feste
 * LISTE statt eines Durchlaufs ueber den ganzen localStorage: gesichert wird nur,
 * was auch geschrieben wird (Kataloge, OBJ-Geometrie und Fremdschluessel bleiben
 * ausserhalb).
 * @returns {Record<string, string|null>}
 */
export function momentaufnahme() {
  /** @type {Record<string, string|null>} */
  const snap = {};
  for (const k of ARCHIV_SCHLUESSEL) {
    try { snap[k] = localStorage.getItem(k); } catch { snap[k] = null; }
  }
  return snap;
}

/**
 * Eine Momentaufnahme vollstaendig zurueckspielen (Rollback). Fehlte ein Schluessel
 * vorher, wird er auch wieder entfernt — nicht auf einem Zwischenstand belassen.
 * @param {Record<string, string|null>} snap
 */
export function stelleWiederHer(snap) {
  for (const k of ARCHIV_SCHLUESSEL) {
    const v = snap ? snap[k] : null;
    if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v);
  }
  _benachrichtige();
}

/**
 * Was ein Archivimport ueberschreiben wuerde ([L-13]: stabile IDs bleiben stabil,
 * also gibt es keine Ausweich-Kennung — nur ein ausdrueckliches Ja).
 * @param {{mappe:object, waende:Array<{id:string,name:string}>}} gelesen
 * @returns {{projekt:{id:string,name:string}|null, waende:Array<{id:string,name:string}>}}
 */
export function archivKonflikte(gelesen) {
  const vorhanden = gelesen && gelesen.mappe ? projektMappe(gelesen.mappe.projekt.id) : null;
  const waende = (gelesen?.waende || [])
    .filter((w) => !!holeElement(w.id))
    .map((w) => ({ id: w.id, name: holeElement(w.id).name }));
  return { projekt: vorhanden ? { id: vorhanden.projekt.id, name: vorhanden.projekt.name } : null, waende };
}

/**
 * Ein GEPRUEFTES Archiv persistieren ([L-13]). Reihenfolge: Wandelemente →
 * Projektmappe → Planbilder → aktives Projekt. Scheitert irgendetwas davon, wird
 * der komplette vorherige Stand wiederhergestellt (localStorage aus der
 * Momentaufnahme, Planbilder aus ihrer jeweiligen Vorversion) und der Fehler
 * benannt — es bleibt kein Zwischenstand stehen.
 *
 * Der Bauteilkatalog ist NICHT Teil des Archivs ([L-12]); fehlt der referenzierte
 * Katalog in diesem Browser, wird das gemeldet und die Referenz bleibt stehen.
 *
 * @param {{mappe:object, waende:Array<any>, bilder:Array<any>, fehler?:string[]}} gelesen
 * @param {{plan:{speicherePlan:Function, holePlan:Function, loeschePlan:Function},
 *          ueberschreiben?:boolean, blob?:(b:any)=>any}} opt
 * @returns {Promise<{projekt:object, waende:number, bilder:number, katalogFehlt:string|null}>}
 */
export async function schreibeArchiv(gelesen, opt) {
  const o = opt || /** @type {any} */ ({});
  if (!gelesen || !gelesen.mappe) throw new Error("Kein geprüftes Archiv übergeben.");
  if (gelesen.fehler && gelesen.fehler.length) {
    throw new Error("Das Archiv wurde nicht fehlerfrei geprüft — es wird nichts geschrieben ([L-13]).");
  }
  const bilder = gelesen.bilder || [];
  const planApi = o.plan;
  if (bilder.length && (!planApi || !planApi.speicherePlan)) {
    throw new Error("Ohne Planspeicher werden Planbilder nicht importiert — es wird nichts geschrieben ([L-8]).");
  }
  const konflikte = archivKonflikte(gelesen);
  if (!o.ueberschreiben && (konflikte.projekt || konflikte.waende.length)) {
    throw new Error("Der Import würde vorhandene Einträge überschreiben — dafür fehlt die ausdrückliche Bestätigung.");
  }

  const sicherung = momentaufnahme();
  /** @type {Array<[string, any]>} */
  const bildSicherung = [];
  try {
    for (const w of (gelesen.waende || [])) {
      // Eine eigenstaendige Projekt-v2-Wanddatei traegt fuer ihr Schriftfeld die
      // wirksamen Kopfdaten in `eingaben.projekt`. Im vollstaendigen Archiv sind
      // dieselben Kopfdaten bereits am Projekt die verbindliche Quelle ([L-11]);
      // die Exportkopie darf beim Wiederherstellen keine zweite Quelle erzeugen.
      const eingaben = (w.eingaben && typeof w.eingaben === "object") ? { ...w.eingaben } : w.eingaben;
      if (eingaben && typeof eingaben === "object") delete eingaben.projekt;
      speichere(w.name, w.wandelement, w.id, eingaben);
    }
    // `wand.datei` ist ausschliesslich die explizite Zuordnung INNERHALB des
    // Archivs. Nach erfolgreicher Pruefung darf dieser Transportpfad nicht als
    // zweite Identitaet neben der stabilen Wand-id im Browserstand bleiben.
    const mappeStand = mappeObjekt(gelesen.mappe);
    for (const gebaeude of mappeStand.gebaeude) {
      for (const geschoss of gebaeude.geschosse) {
        for (const wand of geschoss.waende) wand.datei = null;
      }
    }
    setzeMappe(mappeStand);
    for (const b of bilder) {
      // Vorversion VOR dem Schreiben merken — nur so ist der Ruecksprung vollstaendig.
      let alt = null;
      try { alt = await planApi.holePlan(b.geschossId); } catch { alt = null; }
      bildSicherung.push([b.geschossId, alt]);
      const inhalt = o.blob ? o.blob(b) : new Blob([b.bytes], { type: b.typ });
      await planApi.speicherePlan(b.geschossId, inhalt, {
        name: (b.plan && b.plan.datei) || "", typ: b.typ, groesse: b.bytes.length,
        breite_px: b.plan && b.plan.breite_px, hoehe_px: b.plan && b.plan.hoehe_px,
      });
    }
    setzeAktivesProjekt(mappeStand.projekt.id);
  } catch (e) {
    for (const [id, alt] of bildSicherung) {
      try {
        if (alt && alt.blob) await planApi.speicherePlan(id, alt.blob, alt);
        else await planApi.loeschePlan(id);
      } catch { /* der localStorage-Stand wird trotzdem zurueckgesetzt */ }
    }
    stelleWiederHer(sicherung);
    throw new Error("Import abgebrochen — der vorherige Stand wurde vollständig wiederhergestellt. "
      + "Grund: " + (e && e.message ? e.message : e));
  }

  const katalogRef = gelesen.mappe.katalog;
  return {
    projekt: holeMappe(),
    waende: (gelesen.waende || []).length,
    bilder: bilder.length,
    katalogFehlt: (katalogRef && !katalogNachId(katalogRef)) ? String(katalogRef) : null,
  };
}

// --- Wandbezogene Produktreferenzen ([P-13]) ------------------------------
// Nur Produkt-IDs je Verwendungsrolle + Herkunftsnotiz des Katalogs. Eigentuemer ist
// das jeweils fachlich zustaendige Modul; jedes schreibt ausschliesslich seinen
// eigenen Eingaben-Abschnitt. Das Wandelement bleibt in jedem Fall unberuehrt.

/** Eingaben-Abschnitt eines Produkt-Blocks: Modul 1 -> 'planung', Modul 2 -> 'aufbau'. */
function _produktTeil(modul) {
  if (+modul === 1) return "planung";
  if (+modul === 2) return "aufbau";
  throw new Error("Produktreferenzen gehoeren zu Modul 1 oder 2.");
}

/** Produkt-Block eines Moduls lesen (`{quelle, rollen}`). @param {1|2} modul @param {string} [id] */
export function holeProdukte(modul, id) {
  const teil = holeEingaben(id)[_produktTeil(modul)] || {};
  return teil.produkte || leereProdukte();
}

/**
 * Unaufloesbare Produktreferenzen eines Projekts finden — REIN LESEND, schreibt nichts.
 *
 * Die EINE Pruefung fuer beide Ausloeser des Reparaturdialogs:
 *   - ohne `katalogId`: gegen den dem Projekt ZUGEORDNETEN Katalog. Das ist der Fall
 *     „im laufenden Betrieb aufgefallen“ — etwa nachdem im eigenen Katalog ein noch
 *     verwendetes Produkt geloescht wurde.
 *   - mit `katalogId`: Vorpruefung gegen eine Fassung, auf die noch NICHT umgeschaltet
 *     wurde. Das ist der Fall „Zuordnung wechseln“ ([L-12]).
 * Zwei Aufrufarten, aber nur EIN Pruefweg — und keine zweite Aufloesungslogik:
 * aufgeloest wird ausschliesslich mit `produkt()` aus sembla-katalog.js.
 *
 * Eine Rolle taucht nur auf, wenn sie tatsaechlich eine unaufloesbare Kennung fuehrt;
 * ein fehlender Katalog ist KEIN Befund je Wand, sondern `status: "kein_katalog"` —
 * dort ist nichts zu ersetzen, weil es keine Kandidaten gibt ([L-12]).
 *
 * @param {string} projektId
 * @param {string} [katalogId] Default: der zugeordnete Katalog des Projekts
 * @returns {{status:"ok"|"kein_katalog"|"kein_projekt", katalogId:string|null,
 *            katalogName:string|null, wandZahl:number, betroffenZahl:number,
 *            kennungen:string[],
 *            betroffen:Array<{elementId:string,wandName:string,geschoss:string,
 *                             modul:number,rolle:string,fehlendeIds:string[]}>}}
 */
export function referenzPruefung(projektId, katalogId) {
  const leer = { wandZahl: 0, betroffenZahl: 0, kennungen: [], betroffen: [] };
  const struktur = strukturWaende("projekt", String(projektId == null ? "" : projektId));
  if (!struktur) return { status: "kein_projekt", katalogId: null, katalogName: null, ...leer };

  const kid = (katalogId != null && katalogId !== "")
    ? String(katalogId)
    : (struktur.mappe && struktur.mappe.katalog ? String(struktur.mappe.katalog) : "");
  const kat = kid ? katalogNachId(kid) : null;
  const wandZahl = struktur.vorhanden.length;
  if (!kat) {
    return { status: "kein_katalog", katalogId: kid || null, katalogName: null, ...leer, wandZahl };
  }

  const betroffen = [];
  const kennungen = new Set();
  const wandNamen = new Set();
  for (const w of struktur.vorhanden) {
    for (const modul of [1, 2]) {
      const block = holeProdukte(modul, w.id);
      for (const r of rollenVonModul(modul)) {
        const fehlende = rollenIds(block, r.id).filter((pid) => !katalogProdukt(kat, pid));
        if (!fehlende.length) continue;
        betroffen.push({ elementId: String(w.id), wandName: String(w.name || w.id),
                         geschoss: String(w.geschoss || ""), modul, rolle: r.id,
                         fehlendeIds: fehlende });
        fehlende.forEach((pid) => kennungen.add(pid));
        wandNamen.add(String(w.id));
      }
    }
  }
  return { status: "ok", katalogId: String(kat.id), katalogName: String(kat.name || kat.id),
           wandZahl, betroffenZahl: wandNamen.size,
           kennungen: [...kennungen].sort(), betroffen };
}

/**
 * Produkte EINER Verwendungsrolle setzen (Mehrfachauswahl: Liste von Produkt-IDs).
 * Schreibt nur den Produkt-Block des besitzenden Moduls; die Rolle muss diesem Modul
 * gehoeren (sonst Fehler statt stillem Schreiben in den falschen Abschnitt).
 * @param {string} rolleId @param {string[]} ids @param {string} [id]
 * @returns {string|null} id des Elements
 */
export function setzeProduktrolle(rolleId, ids, id) {
  const r = rolle(rolleId);
  if (!r) throw new Error(`Unbekannte Verwendungsrolle „${rolleId}“.`);
  const liste = [...new Set((ids || []).filter((x) => x != null && String(x) !== "").map(String))];
  const k = holeKatalog();
  return mergeEingaben(_produktTeil(r.modul), {
    produkte: {
      rollen: { [rolleId]: liste },
      quelle: k ? { name: k.name, version: k.version } : null,
    },
  }, id);
}

/**
 * Standardauswahl aus dem Katalog uebernehmen ([P-18]) — nur fuer LEERE Rollen.
 *
 * Der Katalog benennt je Produkt ausdruecklich, welche Verwendungsstelle es im Regelfall
 * ausfuehrt (`produkt.rollen`). Diese Funktion setzt daraus die Auswahl fuer alle Rollen,
 * die noch KEINE Auswahl haben. Bereits gewaehlte Rollen bleiben unangetastet — eine
 * Vorbelegung darf eine Entscheidung des Nutzers nie ueberschreiben.
 *
 * Geschrieben wird pro Eigentuemer-Abschnitt (Modul 1 -> `planung`, Modul 2 -> `aufbau`),
 * genau wie bei `setzeProduktrolle`; das Wandelement bleibt unberuehrt.
 *
 * @param {object} [katalog] Katalog (Default: der geladene)
 * @param {string} [id] Wandelement (Default: das aktive)
 * @returns {{gesetzt:Record<string,string[]>,offen:string[]}} vorbelegte Rollen + Rollen, fuer
 *   die der Katalog keine Standardauswahl kennt (und die weiterhin leer sind)
 */
export function vorbelegeProduktrollen(katalog, id) {
  const k = katalog || holeKatalog();
  const ziel = id || aktivId();
  const gesetzt = {}, offen = [];
  if (!ziel) return { gesetzt, offen };
  const vorschlag = k ? produktrollenVorschlag(k) : {};
  /** @type {Record<string,{quelle:any,rollen:Record<string,string[]>}>} */
  const patch = {};
  for (const r of [...rollenVonModul(1), ...rollenVonModul(2)]) {
    if (rollenIds(holeProdukte(r.modul, ziel), r.id).length) continue;   // schon gewaehlt
    const ids = vorschlag[r.id] || [];
    if (!ids.length) { offen.push(r.id); continue; }
    const teil = _produktTeil(r.modul);
    if (!patch[teil]) patch[teil] = { quelle: k ? { name: k.name, version: k.version } : null, rollen: {} };
    patch[teil].rollen[r.id] = ids;
    gesetzt[r.id] = ids;
  }
  for (const [teil, produkte] of Object.entries(patch)) mergeEingaben(teil, { produkte }, ziel);
  return { gesetzt, offen };
}

// --- Eingaben (modeluebergreifende Nutzereingaben, Teil des Datenmodells) --

/** Tiefes Zusammenfuehren (Patch gewinnt; Arrays/null/Primitive ersetzen). */
function _merge(base, patch) {
  if (patch === undefined) return base;
  if (patch === null || typeof patch !== "object" || Array.isArray(patch)) return patch;
  const out = (base && typeof base === "object" && !Array.isArray(base)) ? { ...base } : {};
  for (const k of Object.keys(patch)) out[k] = _merge(out[k], patch[k]);
  return out;
}

/**
 * Standard-Eingaben (Startwerte des Datenmodells). Sobald der Nutzer in einem
 * Modul etwas aendert, schreibt dieses Modul seinen Abschnitt via `mergeEingaben`
 * zurueck — so bleibt alles im einen Projekt-JSON und es gibt keinen Drift.
 * Die Werte entsprechen den bisherigen Modul-Vorgaben (Modul 1/2/4).
 */
export function standardEingaben() {
  return {
    // ALTBESTAND — Projekt-Kopfdaten am Wandelement. Sie leben seit [L-11] am PROJEKT
    // (`mappe.projekt.kopfdaten`) und werden hier nicht mehr geschrieben. Der Block bleibt
    // leer, damit Altprojekte unveraendert laden und ihre Angaben als RUECKFALL lesbar
    // bleiben; vorbelegte Standardwerte gaebe es hier nicht mehr — sie waeren eine zweite,
    // scheinbar echte Quelle neben dem Projekt.
    projekt: {},
    // Modul 1 — eigene Eingaben des Planungsmoduls, die NICHT ins Wandelement gehoeren.
    // Derzeit nur die wandbezogenen Produktreferenzen (Steine, Vorspannung, Anschluss,
    // Fugen): Produkt-IDs je Verwendungsrolle + Herkunftsnotiz, sonst nichts ([P-13]).
    planung: { produkte: leereProdukte() },
    // Modul 2 — Horizontaler Wandaufbau (Verbinder-/Lattenplanung)
    aufbau: {
      seite: "vorne",
      panel: { b_cm: 62.5, h_cm: 150, off_x_cm: 0, off_y_cm: 0 },
      achsen: { max_x_cm: 62.5, max_y_cm: 75, ohang_cm: 12.5 },
      verbinder: { typ: "FA-1", Rk: 0.5, gM: 2.0, wk: 0.8, gQ: 1.5 },
      latten: { breite_cm: 4, stange_cm: 150 },
      feld_cm: null,           // null = ganze Wand; sonst {x0,x1,y0,y1} in cm
      // Produktreferenzen dieses Moduls (Latten, Beplankung, Verbinder) — nur IDs.
      produkte: leereProdukte(),
    },
    // ALTBESTAND — frueher zentrale Produktauswahl in Modul 0, heute UNWIRKSAM ([P-15]).
    // Bleibt als leerer Block erhalten, damit Altprojekte unveraendert laden; er wird
    // nicht mehr geschrieben und nicht mehr angewendet.
    katalog: { quelle: null, auswahl: {} },
    // Modul 7 — Technische Zeichnung: AUSSCHLIESSLICH Darstellungsoptionen des
    // Blattes ([D-7]). Keine Geometrie-, Statik- oder Produktwerte — die stehen im
    // Wandelement bzw. in den Abschnitten ihrer Eigentuemer und werden hier NICHT
    // gedoppelt. Kanonische Werte/Normalisierung: sembla-zeichnung.js.
    zeichnung: { format: "a3", masse: true, steintypen: true, planinhalt: "Wandmontageplan", wasserzeichen: false },
    // Modul 4 — Stueckliste & Kosten. Preise liegen NICHT mehr hier: sie werden je
    // Position aus dem Bauteilkatalog aufgeloest ([P-14]). Editierbar bleibt die
    // Waehrung und — seit [P-20] — die MENGENUEBERSTEUERUNG je Stuecklistenposition
    // (`kosten.mengen`, Kennung -> ganze Zahl >= 0). Sie ist eine Zusatzangabe NEBEN der
    // berechneten Menge: die Ableitung aus dem Wandelement bleibt unveraendert, und ein
    // fehlender Abschnitt bedeutet schlicht „keine Uebersteuerung“ (Altprojekte laden
    // damit warnungsfrei). Dazu — an DERSELBEN Positionskennung — der KOMMENTAR je
    // Position (`kosten.kommentare`, Kennung -> kurzer Text): eine reine Zusatzangabe,
    // aus der NICHTS abgeleitet wird (keine Menge, kein Preis, keine Summe). Gespeicherte
    // Alt-Preise (`kosten.preise`) bleiben in Altprojekten erhalten, werden aber nicht
    // mehr gelesen und nicht mehr geschrieben.
    kosten: { waehrung: "EUR", mengen: {}, kommentare: {} },
    // Modul 3 — Statischer Nachweis (Schermer-Kennwerte; Geometrie, Oeffnungszahl
    // UND Wandtyp/Windsituation kommen aus dem Wandelement und werden NICHT hier
    // gespeichert). Flach nach Input-ID, damit der Projektstand des Nachweises
    // reproduzierbar mitreist. Das Alt-Feld `mitWind` wird bewusst NICHT mehr als
    // Standard erzeugt (ersetzt durch `wandelement.wandtyp`).
    statik: {
      // Material / Bibliothek
      f_k: 20, gamma_w: 13.8, gammaM_wand: 2.0, v_Rd: 3.5, mu_k: 0.5, gamma_mu: 1.5,
      // Gewindestange
      stab: "M10", As: 58, fyk_Stab: 640, fub_Stab: 800, gamma_s: 1.25,
      // Lasten — Wind & DIN 4103-1 (Windsituation steckt im Wandtyp des Wandelements)
      wlz: "2", qpFaktor: 2.1, cpe10: 0.8, torDominant: "dominant",
      gammaQ: 1.5, q1_I: 0.5, q1_II: 1.0, a_4103: 0.9,
      // Vorspannung
      e_m: 0.375, F0: 22, deltaF: 0.33, F_inf_min: 11, gammaP_fav: "1.1", gammaP_sup: 1.1,
      // Pruefwerte Biegung §6.2
      Nv1: 26.7, mRk1: 2.4, Nv2: 80, mRk2: 3.7, Nv3: 240, mRk3: 7.6,
      // Spannsystem-Bauteile
      b_Steg: 20, b_KpO: 120, t_KpO: 15, b_FpU: 120, t_FpU: 15, fyk_Platte: 235,
      gammaM0: 1.0, gammaM2: 1.25, k2_SK: 0.9, k2_Senk: 0.63,
      L_Mutter_min: 30, L_Mutter_vorh: 35, l_Platte: 375,
      // Deckenanschluss (Winkel)
      eW_Winkel: 1.5,
      // Transport / Hebezustand
      rho: 13.8, fy: 235, gammaG: 1.35, dyn: 1.30, nAnker: 2,
      blechB_mm: 80, blechT_mm: 35, hebelBlech_m: 0.375,
    },
  };
}

/** Eingaben eines Elements (Standardwerte + gespeicherte Aenderungen). @param {string} [id] */
export function holeEingaben(id) {
  const e = id ? holeElement(id) : aktivesElement();
  const roh = (e && e.eingaben) || {};
  // [A-10] Veraltete Bodenblech-Auswahl schon beim Lesen als zulaessigen Satz zeigen (Modul 1,
  // Sammel-Editor, Neurechnung); gespeichert wird sie so beim naechsten `speichere`.
  return _merge(standardEingaben(), _bodenblechBereinigt(roh) || roh);
}

/** @returns {object} Eingaben des aktiven Elements (mit Standardwerten aufgefuellt). */
export function aktiveEingaben() { return holeEingaben(); }

/**
 * Einen Eingabe-Abschnitt aktualisieren (Modul schreibt NUR seinen Teil zurueck).
 * Das Wandelement bleibt unberuehrt — nur Modul 1 aendert das Wandelement.
 * Ohne aktives/gewaehltes Element passiert nichts (return null).
 * @param {"projekt"|"planung"|"aufbau"|"kosten"|"statik"|"katalog"|"zeichnung"} teil @param {object} patch @param {string} [id]
 * @returns {string|null} id
 */
export function mergeEingaben(teil, patch, id) {
  const map = _lesenMap();
  const eid = (id && map[id]) ? id : aktivId();
  if (!eid || !map[eid]) return null;
  const cur = map[eid].eingaben || {};
  cur[teil] = _merge(cur[teil], patch);
  map[eid].eingaben = cur;
  map[eid].geaendert = _jetzt();
  _schreibenMap(map);
  return eid;
}

// --- Mengenuebersteuerung der Baustellenstueckliste ([P-20]) --------------
// Die berechnete Menge bleibt unangetastet: sie kommt weiterhin ausschliesslich aus
// `sembla-bom.js` und wird bei jeder Ausgabe neu gerechnet ([P-6]). Daneben — nicht
// darin — steht je Position eine ausdrueckliche manuelle Menge. Gespeichert wird sie
// wandbezogen in `eingaben.kosten.mengen`, geschrieben AUSSCHLIESSLICH von Modul 4.
//
// Warum eine eigene Funktion statt `mergeEingaben`: der Patch-Weg fuehrt zusammen und
// kann einen Schluessel deshalb nie ENTFERNEN. Das Ruecksetzen einer einzelnen
// Uebersteuerung ist aber genau das (und nicht das Setzen eines Ersatzwerts), also
// ersetzt diese Funktion die Abbildung als Ganzes.

/**
 * Stabile Kennung einer Stuecklistenposition: Stuecklistenschluessel + Fertigmass.
 *
 * Das Fertigmass gehoert zwingend dazu — bei Gewindestangen tragen mehrere Positionen
 * denselben `key` und unterscheiden sich NUR darin ([Z-2]/[Z-4]). Bezeichnung, Produkt
 * und Preis taugen nicht als Kennung: sie wandern mit Katalog und Formatierung.
 * @param {{key:string, fertigmass_mm?:number|null}} pos
 * @returns {string} z. B. „rod_std@1000“ oder „i3@-“
 */
export function mengenKennung(pos) {
  const key = pos && pos.key != null ? String(pos.key) : "";
  const mass = pos && pos.fertigmass_mm != null ? String(pos.fertigmass_mm) : "-";
  return key + "@" + mass;
}

/**
 * Eine uebergebene Positionskennung pruefen und normalisieren (getrimmt).
 *
 * Bewusst EINE Fassung fuer alle wandbezogenen Zusatzangaben an einer Stueckliste
 * (Menge nach [P-20], Kommentar): zwei Kennungsformen nebeneinander waeren genau der
 * Drift, den [P-6] ausschliesst. Unbekannte Form -> Fehler, nie stillschweigend
 * zurechtgebogen ([P-9]).
 * @param {any} kennung @returns {string}
 */
function _pruefeKennung(kennung) {
  const k = kennung == null ? "" : String(kennung).trim();
  if (!k || !/^[^@]+@(-|\d+(\.\d+)?)$/.test(k)) {
    throw new Error(`Unbekannte Positionskennung „${kennung}“.`);
  }
  return k;
}

/**
 * Pruefung einer eingegebenen Menge ([P-20]): ganze Zahl, nicht negativ. Es wird NICHT
 * gerundet und nichts zurechtgebogen — ein unzulaessiger Wert wird benannt abgewiesen
 * ([P-9]).
 * @param {any} roh
 * @returns {{ok:true, wert:number}|{ok:false, fehler:string}}
 */
export function pruefeMenge(roh) {
  const text = typeof roh === "string" ? roh.trim().replace(",", ".") : roh;
  if (text === "" || text === null || text === undefined) {
    return { ok: false, fehler: "Menge fehlt — bitte eine ganze Zahl ab 0 eingeben." };
  }
  const n = Number(text);
  if (!Number.isFinite(n)) return { ok: false, fehler: `„${roh}“ ist keine Zahl.` };
  if (!Number.isInteger(n)) return { ok: false, fehler: `Menge ${n} ist nicht ganzzahlig — nur ganze Stück sind einbaubar.` };
  if (n < 0) return { ok: false, fehler: `Menge ${n} ist negativ — zulässig sind ganze Zahlen ab 0.` };
  return { ok: true, wert: n };
}

/**
 * Gespeicherte Mengenuebersteuerungen einer Wand — ROH, so wie sie im Projekt stehen.
 *
 * Bewusst ungefiltert: ein unzuordenbarer oder unzulaessiger Eintrag (etwa aus einer
 * importierten Datei) wird von der Oberflaeche BENANNT und nicht hier stillschweigend
 * entfernt ([P-9]/[P-20]).
 * @param {string} [id] @returns {Record<string, any>}
 */
export function holeMengen(id) {
  const m = (holeEingaben(id).kosten || {}).mengen;
  return (m && typeof m === "object" && !Array.isArray(m)) ? { ...m } : {};
}

/**
 * EINE Mengenuebersteuerung setzen oder zuruecksetzen ([P-20]).
 * `wert === null` (oder leerer Text) entfernt genau diesen Eintrag; danach gilt wieder
 * die berechnete Menge. Ein unzulaessiger Wert wirft und laesst den Speicher unveraendert.
 * @param {string} kennung @param {any} wert @param {string} [id]
 * @returns {string|null} id des Elements (null = kein Element gewaehlt)
 */
export function setzeMengenUebersteuerung(kennung, wert, id) {
  const k = _pruefeKennung(kennung);
  const leer = wert === null || wert === undefined || (typeof wert === "string" && wert.trim() === "");
  const geprueft = leer ? null : pruefeMenge(wert);
  if (geprueft && !geprueft.ok) throw new Error(geprueft.fehler);

  const map = _lesenMap();
  const eid = (id && map[id]) ? id : aktivId();
  if (!eid || !map[eid]) return null;
  const cur = map[eid].eingaben || {};
  const kosten = { ...(cur.kosten || {}) };
  const roh = kosten.mengen;
  const mengen = (roh && typeof roh === "object" && !Array.isArray(roh)) ? { ...roh } : {};
  if (leer) delete mengen[k]; else mengen[k] = geprueft.wert;
  kosten.mengen = mengen;                 // ERSETZEN, nicht mergen — sonst bliebe der Schluessel
  cur.kosten = kosten;
  map[eid].eingaben = cur;
  map[eid].geaendert = _jetzt();
  _schreibenMap(map);
  return eid;
}

// --- Kommentar je Stuecklistenposition ([P-20]) ---------------------------
// Eine reine ZUSATZANGABE neben Menge und Preis: aus ihr wird NICHTS abgeleitet —
// keine Menge, kein Einzelpreis, keine Summe, keine Positionsauswahl. Sie haengt an
// DERSELBEN stabilen Positionskennung wie die Mengenuebersteuerung (`mengenKennung`),
// liegt wandbezogen in `eingaben.kosten.kommentare` und wird AUSSCHLIESSLICH von
// Modul 4 geschrieben.
//
// Warum eine eigene Funktion statt `mergeEingaben` — dieselbe Begruendung wie oben:
// der Patch-Weg fuehrt zusammen und koennte einen Schluessel nie ENTFERNEN. Das
// Loeschen eines einzelnen Kommentars ist aber genau das.

/** Groesste zulaessige Laenge eines Kommentars (Zeichen, nach dem Trimmen). */
export const KOMMENTAR_MAX = 200;

/**
 * Pruefung eines eingegebenen Kommentars: einzeilige Zeichenkette, getrimmt,
 * hoechstens `KOMMENTAR_MAX` Zeichen. Es wird NICHT gekuerzt und nichts
 * zurechtgebogen — ein unzulaessiger Wert wird benannt abgewiesen ([P-9]).
 *
 * Ein leerer Text ist hier KEIN Fehler, sondern das Loeschen (siehe `setzeKommentar`);
 * geprueft wird deshalb nur, was tatsaechlich stehen bleiben soll.
 * @param {any} roh
 * @returns {{ok:true, wert:string}|{ok:false, fehler:string}}
 */
export function pruefeKommentar(roh) {
  if (typeof roh !== "string") {
    return { ok: false, fehler: `Kommentar ist kein Text (${roh === null ? "null" : typeof roh}).` };
  }
  if (/[\r\n]/.test(roh)) {
    return { ok: false, fehler: "Kommentar ist mehrzeilig — zulässig ist eine einzelne Zeile." };
  }
  const text = roh.trim();
  if (text.length > KOMMENTAR_MAX) {
    return { ok: false, fehler: `Kommentar ist ${text.length} Zeichen lang — zulässig sind höchstens ${KOMMENTAR_MAX}.` };
  }
  return { ok: true, wert: text };
}

/**
 * Gespeicherte Kommentare einer Wand — ROH, so wie sie im Projekt stehen.
 *
 * Bewusst ungefiltert (wie `holeMengen`): ein nicht zuordenbarer oder unzulaessiger
 * Eintrag wird von der Oberflaeche BENANNT und nicht hier stillschweigend entfernt
 * ([P-9]/[P-20]).
 * @param {string} [id] @returns {Record<string, any>}
 */
export function holeKommentare(id) {
  const m = (holeEingaben(id).kosten || {}).kommentare;
  return (m && typeof m === "object" && !Array.isArray(m)) ? { ...m } : {};
}

/**
 * EINEN Kommentar setzen oder loeschen ([P-20]).
 * `null`/leerer Text entfernt genau diesen Eintrag. Ein unzulaessiger Wert wirft und
 * laesst den Speicher unveraendert; die Mengenuebersteuerung wird dabei NIE angefasst.
 * @param {string} kennung @param {any} text @param {string} [id]
 * @returns {string|null} id des Elements (null = kein Element gewaehlt)
 */
export function setzeKommentar(kennung, text, id) {
  const k = _pruefeKennung(kennung);
  const leer = text === null || text === undefined || (typeof text === "string" && text.trim() === "");
  const geprueft = leer ? null : pruefeKommentar(text);
  if (geprueft && !geprueft.ok) throw new Error(geprueft.fehler);

  const map = _lesenMap();
  const eid = (id && map[id]) ? id : aktivId();
  if (!eid || !map[eid]) return null;
  const cur = map[eid].eingaben || {};
  const kosten = { ...(cur.kosten || {}) };
  const roh = kosten.kommentare;
  const kommentare = (roh && typeof roh === "object" && !Array.isArray(roh)) ? { ...roh } : {};
  if (leer) delete kommentare[k]; else kommentare[k] = geprueft.wert;
  kosten.kommentare = kommentare;         // ERSETZEN, nicht mergen — sonst bliebe der Schluessel
  cur.kosten = kosten;
  map[eid].eingaben = cur;
  map[eid].geaendert = _jetzt();
  _schreibenMap(map);
  return eid;
}

// --- Manuelle Mengen der GESCHOSS-Gesamtstueckliste ([P-20], #81) ---------
// Dieselbe Regel eine Ebene hoeher: die berechnete Menge der aggregierten Position
// bleibt abgeleitet, daneben tritt eine ausdrueckliche manuelle Menge. Sie liegt am
// GESCHOSS der Projektmappe (nicht in `eingaben` — sie gehoert keiner einzelnen
// Wand) und wird ausschliesslich von Modul 4 geschrieben.
//
// Kennung und Wertpruefung sind BEWUSST dieselben wie auf der Wandebene
// (`mengenKennung`, `_pruefeKennung`, `pruefeMenge`): zwei Fassungen derselben
// Regel waeren genau der Drift, den [P-6] ausschliesst.

/** Das Geschoss dieses Schreibvorgangs bestimmen — streng hierarchisch ([L-10]). */
function _geschossZumSchreiben(geschossId) {
  const m = holeMappe();
  if (!m) throw new Error("Kein aktives Projekt — manuelle Mengen der Gesamtstückliste gehören zum Geschoss ([L-10]).");
  const id = geschossId ? String(geschossId) : aktivesGeschossId();
  if (!id) throw new Error("Kein aktives Geschoss — in Modul 0 ein Geschoss aktiv setzen ([L-10]).");
  if (!findeGeschoss(m, id)) {
    throw new Error(`Das Geschoss „${id}“ gehört nicht zum aktiven Projekt „${m.projekt.name}“ — erst dessen Projekt aktiv setzen ([L-10]).`);
  }
  return id;
}

/**
 * Manuelle Mengen EINES Geschosses — ROH, ungefiltert (wie `holeMengen`).
 * Ohne Zeiger/ohne Projekt schlicht leer: gemeldet wird beim Schreiben, gelesen
 * wird nichts erfunden.
 * @param {string} [geschossId] @returns {Record<string, any>}
 */
export function holeGeschossMengen(geschossId) {
  const m = holeMappe();
  if (!m) return {};
  const id = geschossId ? String(geschossId) : aktivesGeschossId();
  if (!id || !findeGeschoss(m, id)) return {};
  return mappenGeschossMengen(m, id);
}

/**
 * EINE manuelle Menge der Geschoss-Gesamtstueckliste setzen oder zuruecksetzen
 * ([P-20]). `wert === null` (oder leerer Text) entfernt genau diesen Eintrag.
 * Ein unzulaessiger Wert wirft und laesst den Speicher unveraendert ([P-9]).
 * @param {string} kennung @param {any} wert @param {string} [geschossId]
 * @returns {string} id des Geschosses
 */
export function setzeGeschossMengeUebersteuerung(kennung, wert, geschossId) {
  const k = _pruefeKennung(kennung);
  const leer = wert === null || wert === undefined || (typeof wert === "string" && wert.trim() === "");
  const geprueft = leer ? null : pruefeMenge(wert);
  if (geprueft && !geprueft.ok) throw new Error(geprueft.fehler);
  const id = _geschossZumSchreiben(geschossId);
  aendereMappe((m) => setzeMappenGeschossMenge(m, id, k, leer ? null : geprueft.wert));
  return id;
}

// --- Projekt-Export / -Import (JSON: Wandelement + Eingaben in einem) ------

/**
 * Vollstaendiges Projekt-Objekt (Single Source of Truth) fuer Datei/ZIP-Export.
 * @param {string} [id] @returns {{format:string,version:number,name:string,wandelement:object,eingaben:object}}
 */
export function projektObjekt(id) {
  const e = id ? holeElement(id) : aktivesElement();
  if (!e) throw new Error("Kein Element fuer den Export gewaehlt.");
  // Kopfdaten kommen nach [L-11] aus dem PROJEKT (Rueckfall: der Altbestand am
  // Wandelement). Die Exportdatei muss ihr Schriftfeld selbst tragen, also reisen sie
  // im v2-Feld `eingaben.projekt` mit — der gespeicherte Stand bleibt unberuehrt.
  return {
    format: "SEMBLA-Projekt", version: PROJEKT_VERSION, name: e.name,
    wandelement: e.wandelement, eingaben: eingabenMitKopfdaten(e.id),
  };
}

/** Sicherer Basisname (ohne Endung) aus einem Elementnamen. */
export function sicherName(name) {
  const s = (name || "Wandelement").toString().trim()
    .replace(/[^\wäöüÄÖÜß .-]+/g, "_").replace(/\s+/g, "_");
  return s || "Wandelement";
}

/**
 * Projekt (Wandelement + Eingaben) als JSON herunterladen. @param {string} [id]
 */
export function exportiereProjekt(id) {
  const p = projektObjekt(id);
  const blob = new Blob([JSON.stringify(p, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "SEMBLA_Projekt_" + sicherName(p.name) + ".json";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

// --- Benachrichtigung (Navbar / UI auffrischen) --------------------------

// ---------------------------------------------------------------------------
// Bedienvorliebe: sichtbare Tooltips an/aus (suite-weit, gepflegt in der Kopfleiste)
// ---------------------------------------------------------------------------
// Reine Bedieneinstellung dieses Browsers — KEINE Planungsdaten: nicht in `eingaben`,
// nicht im Wandelement, nicht in Mappe oder Katalog, nicht im Export. Fehlt der
// Schluessel, sind Tooltips an. Kein Schema-Sprung (es gibt nichts zu migrieren).

/** Sind die sichtbaren Tooltips eingeschaltet? (Standard: ja) */
export function tooltipsAn() {
  try { return localStorage.getItem(K_UI_TOOLTIPS) !== "aus"; } catch { return true; }
}

/** Sichtbare Tooltips ein-/ausschalten. Eingeschaltet = Schluessel entfernt (Standard). */
export function setzeTooltipsAn(an) {
  if (an) localStorage.removeItem(K_UI_TOOLTIPS);
  else localStorage.setItem(K_UI_TOOLTIPS, "aus");
  _benachrichtige();
}

// ---------------------------------------------------------------------------
// Bedienvorliebe: zuletzt benutztes Prueferkuerzel ([P-25], Modul 1)
// ---------------------------------------------------------------------------
// Nur Vorbelegung des Kuerzelfelds in diesem Browser — KEINE Planungsdaten. Der Pruefvermerk
// selbst steht am Wandelement (`pruefvermerke`) und traegt sein Kuerzel dort. Ohne Benachrichtigung:
// die Vorliebe aendert keine Anzeige anderer Module.

/** Zuletzt benutztes Prueferkuerzel (leer, wenn keines gemerkt ist). */
export function pruefKuerzel() {
  try { return localStorage.getItem(K_UI_PRUEFKUERZEL) || ""; } catch { return ""; }
}

/** Prueferkuerzel merken (leer = vergessen). */
export function setzePruefKuerzel(k) {
  const t = String(k == null ? "" : k).trim();
  try {
    if (t) localStorage.setItem(K_UI_PRUEFKUERZEL, t);
    else localStorage.removeItem(K_UI_PRUEFKUERZEL);
  } catch { /* Vorliebe ist entbehrlich */ }
}

// ---------------------------------------------------------------------------
// Bedienvorliebe: aufgeklappte Liste der Prüfleiste (Modul 1, T114, Felix 18.12.2026)
// ---------------------------------------------------------------------------
// Welcher Zähler der Prüfleiste aufgeklappt ist ('warn' | 'hinw' | 'man' | 'alle'),
// leer = zu. Nur dieser Browser, KEINE Planungsdaten (wie Tooltips/Prüfkürzel).
const PRUEFLEISTE_FILTER = ["warn", "hinw", "man", "alle"];   // „durch“ entfallen (18.12.)

/** Aufgeklappter Zähler der Prüfleiste ('' = zugeklappt). */
export function pruefleisteFilter() {
  try {
    const f = localStorage.getItem(K_UI_WP_PRUEFLEISTE) || "";
    return PRUEFLEISTE_FILTER.includes(f) ? f : "";
  } catch { return ""; }
}

/** Zähler aufklappen bzw. mit '' / null zuklappen. Unbekannte Werte klappen zu. */
export function setzePruefleisteFilter(f) {
  try {
    if (PRUEFLEISTE_FILTER.includes(f)) localStorage.setItem(K_UI_WP_PRUEFLEISTE, f);
    else localStorage.removeItem(K_UI_WP_PRUEFLEISTE);
  } catch { /* Vorliebe ist entbehrlich */ }
}

// ---------------------------------------------------------------------------
// Bedienvorliebe: Ansichtsschalter des Geschossplans (Modul 0.5, Felix 02.12.2026)
// ---------------------------------------------------------------------------
// Fang 125 mm, Raster, Bemassungen und Plan merkt sich der BROWSER — projektuebergreifend
// gleich. KEINE Planungsdaten: nicht in Mappe, Geschoss, `eingaben` oder Export. Fehlt der
// Schluessel, ist er kaputt oder der Speicher gesperrt, gelten die Vorgaben (Fang aus, Rest an);
// fehlende oder falsch getypte Einzelwerte fallen einzeln auf ihre Vorgabe zurueck. Ohne
// Benachrichtigung: die Vorliebe aendert keine Anzeige anderer Module.

/** Vorgaben der Ansichtsschalter (ohne gespeicherte Werte). */
// `decken` = Deckenanschlüsse einblenden (Felix 07.12.2026), Vorgabe an.
export const GESCHOSS_ANSICHT_STANDARD = Object.freeze({ fang: false, raster: true, masse: true, plan: true, decken: true });

/** Gemerkte Ansichtsschalter des Geschossplans, stets vollstaendig (Vorgaben aufgefuellt). */
export function geschossAnsicht() {
  const erg = { ...GESCHOSS_ANSICHT_STANDARD };
  let roh = null;
  try { roh = JSON.parse(localStorage.getItem(K_UI_GP_ANSICHT) || "null"); } catch { roh = null; }
  if (roh && typeof roh === "object" && !Array.isArray(roh)) {
    for (const k of Object.keys(erg)) if (typeof roh[k] === "boolean") erg[k] = roh[k];
  }
  return erg;
}

/** Ansichtsschalter merken (Teilangaben werden mit dem gemerkten Stand zusammengefuehrt). */
export function setzeGeschossAnsicht(werte) {
  const erg = geschossAnsicht();
  for (const k of Object.keys(erg)) if (werte && typeof werte[k] === "boolean") erg[k] = werte[k];
  try { localStorage.setItem(K_UI_GP_ANSICHT, JSON.stringify(erg)); }
  catch { /* Vorliebe ist entbehrlich (z. B. gesperrter Speicher) */ }
  return erg;
}

// --- Darstellung des Positionsplans (Modul 9 und Zeichnungsexport Modul 0) -----
//
// Felix Bauroth 08.12.2026: EINE gespeicherte Einstellung fuer beide Bedienorte — das
// Popup „Darstellung“ im Exportdialog von Modul 0 und die Bedienelemente von Modul 9 lesen
// und schreiben denselben Stand; der Zeichnungsexport zeichnet den Positionsplan damit.
// Reine Bedienvorliebe dieses Browsers (wie die Ansicht des Geschossplans), keine
// Planungsdaten: nicht im Projekt, nicht im Archiv, kein Schema-/Formatsprung.

/** Standard, solange nichts gespeichert ist (Felix 08.12.2026). */
export const POSITIONSPLAN_DARSTELLUNG_STANDARD = Object.freeze({
  format: "a3", masse: false, autoMasse: true, decken: true, kennzeichnung: true,
  raster: false, wasserzeichen: false, transparenz: 75,
});

/** Gespeicherten Stand (oder Teilangaben) auf die bekannten Felder glaetten. @param {any} roh */
function _normLpDarstellung(roh, basis = POSITIONSPLAN_DARSTELLUNG_STANDARD) {
  const erg = { ...basis };
  if (!roh || typeof roh !== "object" || Array.isArray(roh)) return erg;
  if (roh.format === "a3" || roh.format === "a4") erg.format = roh.format;
  for (const k of ["masse", "autoMasse", "decken", "kennzeichnung", "raster", "wasserzeichen"]) {
    if (typeof roh[k] === "boolean") erg[k] = roh[k];
  }
  const t = Number(roh.transparenz);
  if (roh.transparenz !== "" && roh.transparenz != null && Number.isFinite(t)) {
    erg.transparenz = Math.min(100, Math.max(0, Math.round(t)));
  }
  return erg;
}

/** Die gemerkte Darstellung des Positionsplans (fehlende Felder = Standard). */
export function positionsplanDarstellung() {
  let roh = null;
  try { roh = JSON.parse(localStorage.getItem(K_UI_LP_DARSTELLUNG) || "null"); } catch { roh = null; }
  return _normLpDarstellung(roh);
}

/** Darstellung merken (Teilangaben werden mit dem gemerkten Stand zusammengefuehrt). */
export function setzePositionsplanDarstellung(werte) {
  const erg = _normLpDarstellung(werte, positionsplanDarstellung());
  try { localStorage.setItem(K_UI_LP_DARSTELLUNG, JSON.stringify(erg)); }
  catch { /* Vorliebe ist entbehrlich (z. B. gesperrter Speicher) */ }
  return erg;
}

// --- Logo im Plankopf (K3, Felix Bauroth 14.12.2026) -----------------------------
// Das Firmenlogo im Feld „Planverfasser“ der Wandmontage- und Positionspläne (neues Planlayout).
// Es darf NICHT ins öffentliche Repo: jeder lädt es in seinem Browser hoch (Modul 0 „Darstellung…“
// im Zeichnungsexport oder Modul 9 „Blatt & Darstellung“) — wie die Steingeometrien. Gespeichert
// als Data-URL nur in diesem Browser; nicht im Projekt, nicht im Archiv.

/** Groesste Logodatei (Bytes) — der Browserspeicher ist knapp. */
export const PLAN_LOGO_MAX_BYTES = 1024 * 1024;

/** PNG oder JPEG an den ersten Bytes erkennen. @param {Uint8Array} b @returns {"png"|"jpeg"|null} */
export function logoArt(b) {
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "png";
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  return null;
}

/** Das gespeicherte Logo als Data-URL — oder `null`. */
export function planLogo() {
  try {
    const v = localStorage.getItem(K_UI_PLAN_LOGO);
    return v && /^data:image\/(png|jpeg);base64,/.test(v) ? v : null;
  } catch { return null; }
}

/**
 * Logo speichern (`null` entfernt es). Nur PNG/JPEG bis `PLAN_LOGO_MAX_BYTES`.
 * @param {Uint8Array|null} bytes @returns {string|null} die gespeicherte Data-URL
 */
export function setzePlanLogo(bytes) {
  if (bytes == null) {
    try { localStorage.removeItem(K_UI_PLAN_LOGO); } catch { /* ignore */ }
    _benachrichtige();
    return null;
  }
  const art = logoArt(bytes);
  if (!art) throw new Error("Das Logo muss eine PNG- oder JPEG-Datei sein.");
  if (bytes.length > PLAN_LOGO_MAX_BYTES)
    throw new Error(`Die Logodatei ist zu groß (höchstens ${Math.round(PLAN_LOGO_MAX_BYTES / 1024)} KB).`);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const url = `data:image/${art};base64,` + btoa(bin);
  localStorage.setItem(K_UI_PLAN_LOGO, url);
  _benachrichtige();
  return url;
}

/** @type {Set<() => void>} */
const _hoerer = new Set();

function _benachrichtige() {
  _abdeckblechSync();
  for (const cb of _hoerer) { try { cb(); } catch { /* ignore */ } }
}

/**
 * Auf Aenderungen reagieren (eigene Schreibvorgaenge + andere Tabs).
 * @param {() => void} cb @returns {() => void} Abmelden
 */
export function abonniere(cb) {
  _hoerer.add(cb);
  return () => _hoerer.delete(cb);
}

// Aenderungen aus anderen Tabs/Fenstern spiegeln.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (!e.key || e.key.startsWith("sembla:")) _benachrichtige();
  });
}

// Beim Laden einmal migrieren.
if (typeof localStorage !== "undefined") {
  try { migrieren(); } catch { /* ignore */ }
  _abdeckblechSync();
}

// ---------------------------------------------------------------------------
// Bedienvorliebe: auf-/zugeklappte Bereiche im linken Panel von Modul 1 (Felix 06.12.2026)
// ---------------------------------------------------------------------------
// „Wand" ist beim ersten Start offen, „Auslegung" und „Produkte" eingeklappt (07.12.); was der Nutzer auf- oder
// zuklappt, merkt sich der BROWSER (projekt- und wandübergreifend). KEINE Planungsdaten:
// nicht in Mappe, Wandelement, `eingaben` oder Export. Kaputter/gesperrter Speicher ⇒ Vorgaben.

/** Vorgaben der Panelbereiche (true = aufgeklappt). */
// Felix 07.12.2026: auch „Wand" (Bereich 1) ist einklappbar, standardmäßig offen.
export const WAND_PANEL_STANDARD = Object.freeze({ wand: true, auslegung: false, produkte: false });

/** Gemerkter Klappzustand der Panelbereiche, stets vollständig (Vorgaben aufgefüllt). */
export function wandPanel() {
  const erg = { ...WAND_PANEL_STANDARD };
  let roh = null;
  try { roh = JSON.parse(localStorage.getItem(K_UI_WP_PANEL) || "null"); } catch { roh = null; }
  if (roh && typeof roh === "object" && !Array.isArray(roh)) {
    for (const k of Object.keys(erg)) if (typeof roh[k] === "boolean") erg[k] = roh[k];
  }
  return erg;
}

/** Klappzustand merken (Teilangaben werden mit dem gemerkten Stand zusammengeführt). */
export function setzeWandPanel(werte) {
  const erg = wandPanel();
  for (const k of Object.keys(erg)) if (werte && typeof werte[k] === "boolean") erg[k] = werte[k];
  try { localStorage.setItem(K_UI_WP_PANEL, JSON.stringify(erg)); }
  catch { /* Vorliebe ist entbehrlich (z. B. gesperrter Speicher) */ }
  return erg;
}
