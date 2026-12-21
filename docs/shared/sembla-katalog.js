// @ts-check
/**
 * SEMBLA Bauteilkatalog — Produktstamm (Material-/Bauteilkatalog), rein und DOM-frei.
 *
 * Der Katalog ist eine EIGENE Ressource, technisch und fachlich getrennt vom
 * Wand-/Projekt-JSON:
 *   - Katalogdaten (Produkte inkl. Preise/Maße) leben in EINEM Katalog-Slot im
 *     Browser (`sembla:katalog`, siehe storage.js), werden als eigene Datei im
 *     Format `SEMBLA-Bauteilkatalog` aus-/eingelesen und AUSSCHLIESSLICH in
 *     Modul 0 gepflegt ([P-13]).
 *   - Das Projekt haelt NUR Referenzen: Produkt-IDs je VERWENDUNGSROLLE plus eine
 *     Herkunftsnotiz — `eingaben.planung.produkte` (Modul 1: Wand, Vorspannung,
 *     Anschluss, Fugen) und `eingaben.aufbau.produkte` (Modul 2: Latten,
 *     Beplankung, Verbinder). Niemals eine Kopie der Preise oder Maße, und
 *     niemals etwas davon im Wandelement.
 *   - Modul 4 ist reiner Leser: Preise werden je Position frisch aufgeloest
 *     (`loesePreis`, [P-14]) und dort nicht gepflegt.
 *
 * Drei Versionsachsen, streng getrennt (Formattrennung):
 *   KATALOG_VERSION  — oeffentliches Katalog-Dateiformat (hier, v2 seit #94:
 *                      Baugruppen/Sets; v1 wird beim Import verlustfrei migriert)
 *   PROJEKT_VERSION  — oeffentliches Projekt-Dateiformat (storage.js, bleibt 2;
 *                      die Produkt-Bloecke sind dort optionale Zusatzfelder)
 *   SCHEMA_VERSION   — interner localStorage-Stand (storage.js, bleibt 3;
 *                      fehlender Katalog-Slot = kein Katalog, keine Migration)
 *
 * Altprojekt-Fallback: Projekte ohne Produkt-Bloecke laden als LEERE Auswahl
 * (aus standardEingaben()) — warnungsfrei. Die alten Einzelpreise in
 * `eingaben.kosten.preise` bleiben im Projekt erhalten, sind aber NICHT mehr
 * die Preisquelle; ebenso ist die frueher zentral in Modul 0 gepflegte
 * `eingaben.katalog.auswahl` unwirksamer Altbestand ([P-15]).
 *
 * Eigene Datei nach der shared-Regel: eigene Tests (tests/module/test-katalog.mjs)
 * und mehrere Nutzer (storage.js, Modul 0/1/2, sembla-export.js).
 *
 * ES-Modul: laeuft im Browser und in den Node-Tests per `import`. Maße in mm.
 */

// [A-10] Die zulaessigen Bodenblechlaengen stehen an GENAU EINER Stelle im Rechenkern.
import { blechLaengeZulaessig, BLECH_LAENGEN_ZULAESSIG } from "./sembla-core.js";

/** Version des OEFFENTLICHEN Katalog-Dateiformats. */
export const KATALOG_VERSION = 2;

/** Kennung des oeffentlichen Katalogformats. */
export const KATALOG_FORMAT = "SEMBLA-Bauteilkatalog";

// --- Kanonische Vorlagenidentitaet (#102) ----------------------------------
// Der mitgelieferte Standardkatalog ist eine UNVERAENDERLICHE Vorlage. Damit
// „Standardkatalog“ im Browser immer denselben Inhalt bedeutet, braucht die
// daraus geladene Ressource eine Identitaet, die NICHT am Katalognamen haengt:
// der Name ist ein freies Anzeigefeld und wurde bisher zum Wiedererkennen
// benutzt — dadurch galt eine lokal veraenderte Ressource als „Repo-Vorlage“,
// und ein umbenannter Katalog war gar nicht mehr auffindbar.
//
// Die Identitaet leitet sich ALLEIN aus dem VORLAGENPFAD ab. Sie steht damit
// nicht in der Datei (parseKatalog nimmt ohnehin nur format/version/name/
// produkte/sets an) und reist nicht in Exporte (katalogObjekt streicht sie) —
// sie beruehrt das oeffentliche Dateiformat also nicht.

/**
 * Pfad der AKTUELL empfohlenen Standardkatalog-Vorlage (relativ zu `docs/`).
 *
 * Seit der Versionierung tragen die Vorlagen die Fassung IM PFAD — nicht im Namen.
 * Das ist kein Schoenheitsdetail: `vorlageKatalogId()` leitet die kanonische
 * Identitaet allein aus dem Pfad ab, also bekommt jede Fassung von selbst eine
 * eigene, unveraenderliche Kennung und tritt neben die anderen statt sie zu
 * ersetzen. Der Katalogname bleibt ein freies Anzeigefeld ([#102]).
 *
 * Diese Konstante bleibt der EINE Vorgabewert (Autoload beim Anlegen einer Wand,
 * [P-18]); WELCHE Fassungen es gibt, steht im Manifest (VORLAGEN_MANIFEST_PFAD).
 */
export const VORLAGE_KATALOG_PFAD = "./vorlagen/SEMBLA_Standardkatalog-v14.json";

/** Pfad des Vorlagenverzeichnisses (relativ zu `docs/`). */
export const VORLAGEN_MANIFEST_PFAD = "./vorlagen/kataloge.json";

/** Kennung des Manifestformats. */
export const VORLAGEN_MANIFEST_FORMAT = "SEMBLA-Katalogvorlagen";

/**
 * Das Vorlagenverzeichnis lesen — rein, DOM-frei, ohne Netzzugriff (der Aufrufer
 * bringt den Text mit, wie bei `parseKatalog`). Fehler werden benannt statt
 * geschluckt; geraten wird nichts.
 *
 * Zurueck kommen die Fassungen samt kanonischer Kennung, damit die Oberflaeche
 * eine gespeicherte Ressource ohne zweite Ableitungsstelle wiedererkennt.
 * @param {string} text
 * @returns {{aktuell:string, fassungen:Array<{pfad:string,version:string,datum:string,notiz:string,id:string}>}}
 */
export function parseVorlagenManifest(text) {
  let obj;
  try { obj = JSON.parse(String(text)); }
  catch { throw new Error("Vorlagenverzeichnis ist keine gültige JSON-Datei."); }
  if (!obj || typeof obj !== "object") throw new Error("Vorlagenverzeichnis ist leer.");
  if (String(obj.format) !== VORLAGEN_MANIFEST_FORMAT) {
    throw new Error(`Fremdes Format „${String(obj.format)}“ — erwartet wird „${VORLAGEN_MANIFEST_FORMAT}“.`);
  }
  if (!Array.isArray(obj.fassungen) || !obj.fassungen.length) {
    throw new Error("Feld „fassungen“ fehlt oder ist leer.");
  }
  const fassungen = obj.fassungen.map((f, i) => {
    const pfad = String((f && f.pfad) || "").trim();
    if (!pfad) throw new Error(`Fassung ${i + 1} hat keinen Pfad — ohne Pfad gibt es keine Identität.`);
    return {
      pfad,
      version: String((f && f.version) || "").trim() || "ohne Fassungsangabe",
      datum: String((f && f.datum) || "").trim(),
      notiz: String((f && f.notiz) || "").trim(),
      id: vorlageKatalogId(pfad),
    };
  });
  const aktuell = String(obj.aktuell || "").trim() || fassungen[0].pfad;
  if (!fassungen.some((f) => f.pfad === aktuell)) {
    throw new Error(`Die als „aktuell“ benannte Fassung „${aktuell}“ steht nicht in der Liste.`);
  }
  return { aktuell, fassungen };
}

/** Feldname des Vorlagenmarkers an der gespeicherten Browserressource. */
export const VORLAGE_FELD = "vorlage";

/**
 * Kanonische Kennung der aus einer Repo-Vorlage geladenen Browserressource.
 * Deterministisch aus dem Pfad — nie aus Name, Inhalt oder Reihenfolge.
 * @param {string} pfad @returns {string}
 */
export function vorlageKatalogId(pfad) {
  const roh = String(pfad == null ? "" : pfad).trim()
    .replace(/^\.?\/+/, "").replace(/\.json$/i, "");
  const slug = roh.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  if (!slug) throw new Error("Vorlagenpfad fehlt — ohne Pfad gibt es keine kanonische Vorlagenidentität.");
  return "kat-vorlage-" + slug;
}

/**
 * Traegt eine gespeicherte Katalogressource die kanonische Vorlagenidentitaet?
 * Geprueft wird der Marker UND die dazu passende Kennung — beides kommt nur aus
 * dem Ladeweg der Vorlage, nie aus einer Datei und nie aus dem Namen.
 * @param {any} k @returns {boolean}
 */
export function istVorlagenKatalog(k) {
  if (!k || typeof k !== "object") return false;
  const pfad = k[VORLAGE_FELD];
  if (typeof pfad !== "string" || !pfad.trim()) return false;
  try { return String(k.id) === vorlageKatalogId(pfad); } catch { return false; }
}

/**
 * Fassungsstand einer gespeicherten Katalogressource gegenueber dem Vorlagenverzeichnis
 * (#129) — rein und DOM-frei, genutzt von Modul 0 (Warnkasten, Zuordnungsauswahl) und
 * Modul 10 (Repo-Liste). Eine zweite Einordnung je Modul waere der Drift aus [P-6].
 *
 *   "eigener"   — kein Vorlagenkatalog; ueber Fassungen ist nichts zu sagen.
 *   "unbekannt" — Vorlage, aber kein (lesbares) Verzeichnis: es wird nichts geraten.
 *   "aktuell"   — die als aktuell benannte Fassung.
 *   "aelter"    — eine herausgegebene, aber nicht mehr aktuelle Fassung.
 *   "veraltet"  — eine Vorlage, deren Pfad in KEINER herausgegebenen Fassung mehr steht
 *                 (Altbestand aus der Zeit vor der Versionierung, #118): ihr Inhalt
 *                 entspricht keinem herausgegebenen Stand.
 *
 * @param {any} k gespeicherter Katalog
 * @param {{aktuell:string,fassungen:Array<{pfad:string,version:string,datum:string,notiz:string,id:string}>}|null} manifest
 * @returns {{stand:"eigener"|"unbekannt"|"aktuell"|"aelter"|"veraltet",
 *            fassung:{pfad:string,version:string,datum:string,notiz:string,id:string}|null,
 *            aktuelle:{pfad:string,version:string,datum:string,notiz:string,id:string}|null}}
 */
export function fassungsStand(k, manifest) {
  if (!istVorlagenKatalog(k)) return { stand: "eigener", fassung: null, aktuelle: null };
  if (!manifest || !Array.isArray(manifest.fassungen) || !manifest.fassungen.length) {
    return { stand: "unbekannt", fassung: null, aktuelle: null };
  }
  const pfad = String(k[VORLAGE_FELD]);
  const fassung = manifest.fassungen.find((f) => f && f.pfad === pfad) || null;
  const aktuelle = manifest.fassungen.find((f) => f && f.pfad === manifest.aktuell) || null;
  if (!fassung) return { stand: "veraltet", fassung: null, aktuelle };
  return { stand: pfad === String(manifest.aktuell) ? "aktuell" : "aelter", fassung, aktuelle };
}

/** Zulaessige Einheiten = explizite Preisbasis. */
export const EINHEITEN = ["Stk", "m", "m2"];

/** Beschriftung der Preisbasis (UI). */
export const EINHEIT_LABEL = { Stk: "€/Stk", m: "€/m", m2: "€/m²" };

/**
 * Geschlossene Kategorieliste. `einheiten` = zulaessige Preisbasen,
 * `pflicht` = kategorieabhaengige Pflichtfelder (Geometrie/Kennung).
 * @type {ReadonlyArray<{id:string,label:string,einheiten:string[],pflicht:string[]}>}
 */
export const KATEGORIEN = [
  { id: "stein",          label: "Stein",                    einheiten: ["Stk"],            pflicht: [] },
  { id: "gewindestange",  label: "Gewindestange / Vorspannsystem", einheiten: ["Stk", "m"], pflicht: ["gewinde", "laenge_mm"] },
  { id: "latte",          label: "Latte",                    einheiten: ["Stk", "m"],       pflicht: ["breite_mm", "dicke_mm", "laenge_mm"] },
  { id: "beplankung",     label: "Beplankung (Platte)",      einheiten: ["Stk", "m2"],      pflicht: ["breite_mm", "hoehe_mm", "dicke_mm"] },
  { id: "blech_platte",   label: "Blech / Platte (Stahl)",   einheiten: ["Stk", "m2"],      pflicht: ["breite_mm", "hoehe_mm", "dicke_mm"] },
  { id: "verbinder",      label: "Verbinder",                einheiten: ["Stk"],            pflicht: [] },
  { id: "verbrauch",      label: "Sonstiges Verbrauchsmaterial", einheiten: ["Stk", "m", "m2"], pflicht: [] },
];

/** Alle Maßfelder (mm), immer optional erlaubt, je Kategorie teils pflichtig. */
export const MASSFELDER = ["breite_mm", "hoehe_mm", "dicke_mm", "laenge_mm", "sw_mm"];

/**
 * Die GEOMETRISCHE Teilmenge der Maßfelder — die vier Kantenmaße eines Bauteils.
 * Nur sie gehen in `vorschlagId` ein: der Kennungsvorschlag beschreibt die Geometrie
 * („latte-40-60-3000"), nicht jedes Kleinteilmaß. Die Schlüsselweite ist ein
 * Werkzeugmaß am Kleinteil (#97) und haette den Vorschlag nur verlaengert, ohne ihn
 * unterscheidungskraeftiger zu machen. Geprueft wird weiter ueber MASSFELDER — hier
 * steht keine zweite Pruefliste, sondern eine benannte Teilmenge fuer EINEN Zweck.
 */
const _ID_MASSE = ["breite_mm", "hoehe_mm", "dicke_mm", "laenge_mm"];

// --- Kategoriegerechte Produktmaske ([P-16]) -------------------------------
// Welche Felder eine Kategorie fachlich hat, welche Beschriftung sie tragen und in
// welcher Reihenfolge sie erscheinen — an EINER Stelle, DOM-frei und damit testbar.
// Modul 0 rendert daraus seinen Pflegedialog; die PFLICHT-Angabe wird NICHT hier
// wiederholt, sondern aus KATEGORIEN[].pflicht gelesen (eine Quelle, kein Drift).
//
// Die Feldschlüssel bleiben die kanonischen (`breite_mm` …): die Maß-Diskriminatoren
// der Preisauflösung ([P-14], ROLLEN[].mass) zeigen darauf. Kategoriespezifisch sind
// nur Auswahl, Reihenfolge, Beschriftung und Hinweis.
//
// `typ` "text" = freie Kennung, "mm" = Maß in Millimetern (Zahl > 0).

/** @type {Readonly<Record<string, ReadonlyArray<{feld:string,label:string,typ:"text"|"mm",platzhalter?:string,hinweis?:string}>>>} */
const _MASKEN = {
  stein: [
    { feld: "breite_mm", label: "Steinbreite", typ: "mm",
      hinweis: "maßgebend für die Preiszuordnung der Steinpositionen" },
    { feld: "hoehe_mm", label: "Steinhöhe (Lagenhöhe)", typ: "mm" },
    { feld: "dicke_mm", label: "Steintiefe (Wandstärke)", typ: "mm" },
  ],
  gewindestange: [
    { feld: "gewinde", label: "Gewinde", typ: "text", platzhalter: "M10" },
    { feld: "guete", label: "Güte", typ: "text", platzhalter: "8.8" },
    { feld: "laenge_mm", label: "Stangenlänge", typ: "mm",
      hinweis: "maßgebend für die Preiszuordnung der Vorspannpositionen" },
  ],
  latte: [
    { feld: "breite_mm", label: "Querschnitt Breite", typ: "mm" },
    { feld: "dicke_mm", label: "Querschnitt Dicke", typ: "mm" },
    { feld: "laenge_mm", label: "Standardlänge", typ: "mm",
      hinweis: "maßgebend für die Preiszuordnung der Lattenstangen" },
  ],
  beplankung: [
    { feld: "breite_mm", label: "Plattenbreite", typ: "mm" },
    { feld: "hoehe_mm", label: "Plattenhöhe", typ: "mm" },
    { feld: "dicke_mm", label: "Plattendicke", typ: "mm" },
  ],
  blech_platte: [
    { feld: "breite_mm", label: "Blechbreite (Modullänge)", typ: "mm",
      hinweis: "maßgebend für die Preiszuordnung der Spannbleche unten / oben" },
    { feld: "hoehe_mm", label: "Blechhöhe", typ: "mm" },
    { feld: "dicke_mm", label: "Blechdicke", typ: "mm" },
  ],
  verbinder: [],            // bewusst ohne Maße: Katalog v1 führt kein Typ-/Maßmerkmal ([U-9])
  // Kleinteile UND Meterware in einer Kategorie: gepflegt wird hier ausschliesslich das
  // EINBAUMASS in Wandrichtung — die Hoehe, mit der ein Kleinteil in der Wand steht
  // (Kopplungsmutter, #92). Fuer Meterware gibt es kein solches Mass; das Feld bleibt
  // deshalb OPTIONAL (`verbrauch` hat keine Pflichtliste) und wird nie erfunden.
  verbrauch: [
    // Gewinde des Kleinteils (#113). Es stand bisher NUR in der Maske der Kategorie
    // `gewindestange` und wurde an Schrauben und Muttern beim Speichern entfernt — obwohl
    // genau dort die Bestellangabe haengt (M10 der Kopplungsmutter). Hier ist es OPTIONAL:
    // `verbrauch` hat keine Pflichtliste, Meterware traegt kein Gewinde.
    { feld: "gewinde", label: "Gewinde", typ: "text", platzhalter: "M10",
      hinweis: "Gewinde des Kleinteils — bei Meterware leer lassen" },
    { feld: "hoehe_mm", label: "Einbauhöhe", typ: "mm",
      hinweis: "Höhe, mit der das Kleinteil in der Wand steht — bei Meterware leer lassen" },
    // Bauteillaenge des Kleinteils (Schaftlaenge einer Schraube, 2026-09-08). Sie ist KEIN
    // Diskriminator: die Verbrauchsrollen haben `mass: null`, die Preisaufloesung bleibt also
    // unberuehrt. Gepflegt wird sie, damit die Laenge als DATUM im Katalog steht und nicht nur
    // im Freitext der Bezeichnung — der Einkauf liest sie aus dem Feld.
    { feld: "laenge_mm", label: "Bauteillänge", typ: "mm",
      hinweis: "Länge des Kleinteils (z. B. Schaftlänge einer Schraube) — bei Meterware leer lassen" },
    // Schluesselweite des Kleinteils (#97). Sie ist das WERKZEUGMASS ueber die Schluessel-
    // flaechen einer Mutter oder eines Schraubenkopfes und folgt dem gepflegten Gewinde
    // (M10 -> SW 17); erfunden wird sie nie. Wie die beiden Masse darueber ist sie OPTIONAL
    // (`verbrauch` hat keine Pflichtliste) und KEIN Diskriminator: die Verbrauchsrollen haben
    // `mass: null`, die Preisaufloesung nach [P-14] bleibt unberuehrt. Abgeleitet wird in
    // diesem Paket nichts — gepflegt wird sie, damit die Breite als DATUM im Katalog steht
    // und nicht im Freitext der Bezeichnung.
    { feld: "sw_mm", label: "Schlüsselweite", typ: "mm",
      hinweis: "Schlüsselweite des Kleinteils (SW über die Schlüsselflächen) — bei Meterware leer lassen" },
  ],
};

// --- Beschaffungsangaben je Produkt (#113) ---------------------------------
// Norm, Werkstoff, Oberflaeche, Hersteller und Artikelnummer sind KEINE fachlichen
// Merkmale einer Kategorie, sondern EINKAUFSANGABEN: sie sagen, welches reale Produkt
// zu bestellen ist. Sie gelten deshalb fuer JEDE Kategorie gleich und stehen hier
// EINMAL, statt siebenmal in `_MASKEN` wiederholt zu werden.
//
// Alle fuenf sind FREITEXT und OPTIONAL — ein Produkt ohne Beschaffungsangaben bleibt
// gueltig ([P-16]). Abgeleitet wird aus ihnen NICHTS: sie sind weder Mass (`MASSFELDER`)
// noch Preis-Diskriminator (`ROLLEN[].mass`), die Preisaufloesung nach [P-14] sieht sie
// nie, und in Mengen, Stuecklistenpositionen und Bezeichnungsaufbau gehen sie nicht ein.

/** @type {ReadonlyArray<{feld:string,label:string,typ:"text",platzhalter?:string,hinweis?:string}>} */
export const BESCHAFFUNGSFELDER = [
  { feld: "norm", label: "Norm", typ: "text", platzhalter: "ISO 4033" },
  { feld: "werkstoff", label: "Werkstoff", typ: "text", platzhalter: "DC01 (1.0330)" },
  { feld: "oberflaeche", label: "Oberfläche", typ: "text", platzhalter: "ZE25/25" },
  { feld: "hersteller", label: "Hersteller", typ: "text", platzhalter: "Würth" },
  { feld: "artikelnr", label: "Artikelnummer", typ: "text", platzhalter: "021405532" },
];

/** Feldschluessel der Beschaffungsangaben (Reihenfolge der Maske). */
const _BESCH_KEYS = BESCHAFFUNGSFELDER.map((f) => f.feld);

/**
 * Die sechs Beschaffungsangaben eines Produkts (#113) — die fuenf allgemeinen plus das
 * kategoriespezifische `gewinde`. Nur fuer die Textpruefung in `validiereProdukt`; die
 * MASKE bleibt getrennt, weil `gewinde` nicht in jeder Kategorie pflegbar ist.
 */
const _TEXTFELDER = [..._BESCH_KEYS, "gewinde"];

/**
 * Fachliche Eingabemaske einer Kategorie ([P-16]) — geordnete Feldliste mit
 * Beschriftung, Einheit und Pflichtkennzeichen. Die Pflicht kommt aus
 * KATEGORIEN[].pflicht, damit Maske und `validiereProdukt` dieselbe Quelle nutzen.
 * Unbekannte Kategorie -> leere Maske (nur die Grundfelder sind dann pflegbar).
 *
 * Jeder Eintrag traegt seine `gruppe`: "fach" = kategoriespezifisches Merkmal aus
 * `_MASKEN`, "beschaffung" = die fuer alle Kategorien gleichen Einkaufsangaben (#113).
 * Das ist EINE Quelle mit zwei Bloecken in der Anzeige — keine zweite Feldliste.
 * @param {string} katId
 * @returns {Array<{feld:string,label:string,typ:"text"|"mm",einheit:string|null,
 *                  pflicht:boolean,platzhalter:string|null,hinweis:string|null,
 *                  gruppe:"fach"|"beschaffung"}>}
 */
export function maskeVonKategorie(katId) {
  const k = kategorie(katId);
  if (!k) return [];
  const pflicht = k.pflicht || [];
  const bau = (f, gruppe) => ({
    feld: f.feld,
    label: f.label,
    typ: f.typ,
    einheit: f.typ === "mm" ? "mm" : null,
    // Die Pflicht kommt weiterhin ALLEIN aus KATEGORIEN[].pflicht — dort steht keine
    // Beschaffungsangabe, sie sind damit konstruktiv optional (kein zweites Pflichtwort).
    pflicht: pflicht.includes(f.feld),
    platzhalter: f.platzhalter || null,
    hinweis: f.hinweis || null,
    gruppe,
  });
  return [
    ...(_MASKEN[k.id] || []).map((f) => bau(f, "fach")),
    ...BESCHAFFUNGSFELDER.map((f) => bau(f, "beschaffung")),
  ];
}

/** Feldschlüssel der Maske einer Kategorie (Reihenfolge der Maske). @param {string} katId */
export function maskeFelder(katId) {
  return maskeVonKategorie(katId).map((f) => f.feld);
}

/**
 * Feldschluessel NUR der kategoriespezifischen Merkmale (ohne Beschaffungsangaben).
 * Damit bleibt pruefbar, dass keine fachfremden Masse in eine Kategorie wandern — und
 * die Oberflaeche kann sagen, dass eine Kategorie keine eigenen Merkmale hat.
 * @param {string} katId
 */
export function fachFelder(katId) {
  return maskeVonKategorie(katId).filter((f) => f.gruppe === "fach").map((f) => f.feld);
}

/** @param {string} id @returns {{id:string,label:string,einheiten:string[],pflicht:string[]}|null} */
export function kategorie(id) {
  return KATEGORIEN.find((k) => k.id === id) || null;
}

/** Beschriftung einer Kategorie (unbekannt -> die rohe Kennung). @param {string} id */
export function kategorieLabel(id) {
  const k = kategorie(id);
  return k ? k.label : String(id);
}

// --- Anlegen --------------------------------------------------------------

/** Leerer Katalog (Neuanlage). @param {string} [name] */
export function leererKatalog(name) {
  return { format: KATALOG_FORMAT, version: KATALOG_VERSION,
           name: (name || "Neuer Katalog").toString(), produkte: [], sets: [] };
}

/**
 * Leeres Produkt-Gerüst einer Kategorie (Startwerte des Anlage-Formulars).
 * @param {string} kat Kategorie-Kennung
 */
export function neuesProdukt(kat) {
  const k = kategorie(kat) || KATEGORIEN[0];
  const p = { id: "", kategorie: k.id, bezeichnung: "", einheit: k.einheiten[0], preis: 0 };
  if (k.id === "gewindestange") { p.gewinde = "M10"; p.guete = "8.8"; }
  return p;
}

/** Zahl aus Nutzereingabe (leer/„–“ -> null, damit optionale Maße wegfallen). */
function _zahl(v) {
  if (v === "" || v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
}

const _slug = (s) => String(s == null ? "" : s).trim().toLowerCase()
  .replace(/[äÄ]/g, "ae").replace(/[öÖ]/g, "oe").replace(/[üÜ]/g, "ue").replace(/ß/g, "ss")
  .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

/** Vorschlag fuer eine sprechende, stabile Produkt-ID. @param {any} p */
export function vorschlagId(p) {
  const teile = [String(p && p.kategorie || "produkt")];
  if (p && p.gewinde) teile.push(p.gewinde);
  for (const f of _ID_MASSE) {
    const v = p && p[f];
    if (v != null && v !== "" && Number.isFinite(Number(v))) teile.push(String(Number(v)));
  }
  const s = _slug(teile.join("-"));
  return s || "produkt";
}

/** Vorschlag fuer die Bezeichnung (kategorieabhaengig, frei ueberschreibbar). @param {any} p */
export function vorschlagBezeichnung(p) {
  const n = (v) => (v == null || v === "" ? null : Number(v));
  const b = n(p && p.breite_mm), h = n(p && p.hoehe_mm), d = n(p && p.dicke_mm), l = n(p && p.laenge_mm);
  switch (p && p.kategorie) {
    case "gewindestange":
      return "Gewindestange " + (p.gewinde || "") + (l != null ? " " + l + " mm" : "") + (p.guete ? " (" + p.guete + ")" : "");
    case "latte":
      return "Latte " + (b != null && d != null ? b + "×" + d + " mm" : "") + (l != null ? ", " + (l / 1000).toString().replace(".", ",") + " m" : "");
    case "beplankung":
    case "blech_platte":
      return (p.kategorie === "beplankung" ? "Platte " : "Blech ") + (d != null ? d + " mm " : "")
        + (b != null && h != null ? b + "×" + h + " mm" : "");
    default:
      return kategorieLabel(p && p.kategorie);
  }
}

/**
 * Nenndurchmesser eines metrischen Gewindes in mm — „M10" → 10, „M10×1,25" → 10.
 *
 * Gelesen wird ausschliesslich das gepflegte Feld `gewinde`; der Durchmesser IST die Zahl nach
 * dem „M" (ISO-Bezeichnung), es wird nichts nachgeschlagen und nichts geraten. Alles, was nicht
 * so beginnt, ergibt `null` — dann gibt es kein Mass ([P-9]). Genutzt als Ableitung des
 * Schaftdurchmessers der Sechskantschraube am Fuss (`senkkopf_d_mm`, [D-4]).
 * @param {any} gewinde @returns {number|null}
 */
export function gewindeDurchmesserMm(gewinde) {
  const m = /^\s*M\s*(\d+(?:[.,]\d+)?)/i.exec(String(gewinde == null ? "" : gewinde));
  const d = m ? Number(m[1].replace(",", ".")) : NaN;
  return Number.isFinite(d) && d > 0 ? d : null;
}

/**
 * Zahlenwert eines Massfelds eines Produkts. Das Pseudofeld `gewinde_d_mm` ist der
 * Nenndurchmesser aus `gewinde` (`gewindeDurchmesserMm`) — so lesen Modul 1 (`einbauMass`) und
 * der gemeinsame Baustein (`rollenMass`, `sembla-wandanlage.js`) ihn ueber DENSELBEN Weg wie
 * jedes andere Einbaumass, ohne zweite Ableitung. Alle anderen Felder: `+p[feld]`.
 * @param {any} p @param {string} feld @returns {number}
 */
export function produktMassWert(p, feld) {
  if (feld === "gewinde_d_mm") { const d = gewindeDurchmesserMm(p && p.gewinde); return d == null ? NaN : d; }
  return p ? +p[feld] : NaN;
}

/** Maßangabe einer Zeile als Klartext (UI/Tabelle). @param {any} p */
export function massText(p) {
  if (!p) return "";
  const t = [];
  if (p.gewinde) t.push(String(p.gewinde));
  const paar = [];
  if (p.breite_mm != null) paar.push(p.breite_mm + " b");
  if (p.hoehe_mm != null) paar.push(p.hoehe_mm + " h");
  if (p.dicke_mm != null) paar.push(p.dicke_mm + " d");
  if (paar.length) t.push(paar.join(" × ") + " mm");
  if (p.laenge_mm != null) t.push("L " + p.laenge_mm + " mm");
  return t.join(" · ") || "–";
}

// --- Baugruppen / Sets ([P-21], Katalogformat v2) -------------------------
// Ein SET ist eine benannte Liste von Positionen — die DEFINITIONSEBENE des Katalogs
// fuer wiederkehrende Bauteilgruppen (Wandabschluss, Deckenanschluss). Es lebt
// AUSSCHLIESSLICH am Katalog (`katalog.sets`), nie im Wandelement, nie in `eingaben`
// und nie in der Projektmappe.
//
// Eine Position benennt GENAU EINE Sache: entweder ein Katalogprodukt (`produkt`)
// oder eine Verwendungsrolle (`rolle`) — dazu eine ganzzahlige Menge >= 1. Die beiden
// Felder sind DISJUNKT: beide gesetzt oder keines gesetzt ist ein Fehler, kein Vorrang.
// Dasselbe Bauteil darf in beliebig vielen Sets vorkommen (die Unterlegscheibe steht in
// „Wandabschluss" UND in „Deckenanschluss") — das ist ausdruecklich zulaessig.
//
// VERSCHACHTELUNG IST AUSGESCHLOSSEN: ein Set ist nie Position eines anderen Sets. Der
// Fall bekommt eine EIGENE Meldung, damit der Ausschluss sichtbar ist und nicht als
// unspezifisches „unbekannte Positionsform" untergeht.
//
// Dieses Modul DEFINIERT und PRUEFT Sets — es loest sie NICHT auf. Die Stueckliste
// bleibt flach ([P-19]); eine Aufloesung in Mengen gibt es hier bewusst nicht.

/** Leeres Set-Geruest (Startwerte des Anlage-Formulars). @param {string} [name] */
export function neuesSet(name) {
  return { id: "", name: String(name == null ? "" : name), positionen: [] };
}

/** Vorschlag fuer eine sprechende, stabile Set-Kennung. @param {string} name */
export function vorschlagSetId(name) {
  const sl = _slug(name);
  return sl ? "set-" + sl : "set";
}

/**
 * Ein Set auf die kanonische Form bringen — REIN und OHNE stille Korrektur:
 * Zeichenketten werden getrimmt, die Positionsliste wird kopiert, unbekannte
 * Zusatzfelder bleiben erhalten (Vorwaertskompatibilitaet). Ungueltige Werte
 * (Menge 0, fehlende Referenz) bleiben stehen und werden von `validiereSet`
 * benannt — hier wird nichts zurechtgebogen.
 * @param {any} s
 */
export function normSet(s) {
  const roh = (s && typeof s === "object") ? s : {};
  return {
    ...roh,
    id: String(roh.id == null ? "" : roh.id).trim(),
    name: String(roh.name == null ? "" : roh.name).trim(),
    positionen: (Array.isArray(roh.positionen) ? roh.positionen : [])
      .map((pos) => (pos && typeof pos === "object" ? { ...pos } : pos)),
  };
}

/** Eine Set-Liste normalisieren (nie null, Reihenfolge unveraendert). @param {any} liste */
export function normSets(liste) {
  return (Array.isArray(liste) ? liste : []).map(normSet);
}

/** Traegt die Position eine Produkt-Angabe? (leere Zeichenkette zaehlt nicht) */
function _hatFeld(pos, feld) {
  const v = pos ? pos[feld] : undefined;
  return v !== undefined && v !== null && String(v).trim() !== "";
}

/**
 * Ein Set pruefen. Liefert eine Liste konkreter Fehlermeldungen (leer = ok).
 * Es wird NIE stillschweigend korrigiert ([P-9]).
 * @param {any} s Set
 * @param {{produktIds?:string[], setIds?:string[]}} [opts] `setIds` = bereits vergebene
 *   Set-Kennungen (Eindeutigkeit), `produktIds` = Produkte dieses Katalogs
 * @returns {string[]}
 */
export function validiereSet(s, opts = {}) {
  const e = [];
  if (!s || typeof s !== "object" || Array.isArray(s)) return ["Set ist kein Objekt."];

  const id = s.id == null ? "" : String(s.id).trim();
  if (!id) e.push("Kennung fehlt.");
  else if (/\s/.test(id)) e.push(`Kennung „${id}“ darf keine Leerzeichen enthalten.`);
  else if ((opts.setIds || []).includes(id)) e.push(`Kennung „${id}“ ist bereits vergeben.`);

  if (!String(s.name == null ? "" : s.name).trim()) e.push("Name fehlt.");

  if (!Array.isArray(s.positionen)) return e.concat("Feld „positionen“ fehlt oder ist keine Liste.");

  const produktIds = (opts.produktIds || []).map(String);
  s.positionen.forEach((pos, i) => {
    const nr = `Position ${i + 1}: `;
    if (!pos || typeof pos !== "object" || Array.isArray(pos)) { e.push(nr + "keine Position."); return; }

    // Verschachtelung bekommt eine EIGENE Meldung — der Ausschluss ist fachlich, nicht
    // bloss eine unbekannte Form ([P-21]).
    if (_hatFeld(pos, "set") || _hatFeld(pos, "sets")) {
      e.push(nr + "verschachtelte Sets sind unzulässig — ein Set enthält nur Produkte und "
        + "Verwendungsrollen, nie ein weiteres Set.");
      return;
    }

    const hatP = _hatFeld(pos, "produkt"), hatR = _hatFeld(pos, "rolle");
    if (hatP && hatR) {
      e.push(nr + "es ist genau eine Angabe zulässig — entweder ein Produkt oder eine "
        + "Verwendungsrolle, nicht beides.");
    } else if (!hatP && !hatR) {
      e.push(nr + "weder ein Produkt noch eine Verwendungsrolle angegeben.");
    } else if (hatP) {
      const pid = String(pos.produkt).trim();
      if (!produktIds.includes(pid)) e.push(nr + `Produkt „${pid}“ ist in diesem Katalog nicht vorhanden.`);
    } else {
      const rid = String(pos.rolle).trim();
      const r = rolle(rid);
      if (!r) e.push(nr + `Unbekannte Verwendungsrolle „${rid}“.`);
      else if (!_waehlbar(r)) {
        e.push(nr + `Verwendungsrolle „${rid}“ ist nicht wählbar und kann nicht in einem Set stehen.`);
      }
    }

    const menge = pos.menge;
    if (menge === undefined || menge === null || String(menge).trim() === "") {
      e.push(nr + "Menge fehlt (ganze Zahl ≥ 1).");
    } else {
      const n = Number(menge);
      if (!Number.isFinite(n)) e.push(nr + `Menge „${menge}“ ist keine Zahl.`);
      else if (!Number.isInteger(n)) e.push(nr + `Menge ${n} muss eine ganze Zahl sein.`);
      else if (n < 1) e.push(nr + `Menge ${n} muss mindestens 1 sein.`);
    }
  });
  return e;
}

/** Set per Kennung finden. @param {any} k @param {string} id */
export function set(k, id) {
  return normSets(k && k.sets).find((s) => s.id === String(id).trim()) || null;
}

/**
 * Positionen EINES Sets — reine Leseansicht, ausdruecklich OHNE Aufloesung in
 * Stuecklistenmengen ([P-19]/[P-21]). Jede Position nennt ihre Art, die Referenz,
 * die Menge und einen Klartext fuer die Oberflaeche; eine unaufloesbare Referenz
 * wird als solche GEMELDET, nie ersetzt.
 * @param {any} k @param {string} id
 * @returns {Array<{art:"produkt"|"rolle"|"unbekannt",ref:string,menge:any,text:string,fehlt:boolean}>}
 */
export function setPositionen(k, id) {
  const s = set(k, id);
  if (!s) return [];
  return s.positionen.map((pos) => {
    if (_hatFeld(pos, "produkt")) {
      const ref = String(pos.produkt).trim();
      const p = produkt(k, ref);
      return { art: "produkt", ref, menge: pos.menge, fehlt: !p,
               text: p ? (String(p.bezeichnung || "").trim() || ref) : ref };
    }
    if (_hatFeld(pos, "rolle")) {
      const ref = String(pos.rolle).trim();
      const r = rolle(ref);
      return { art: "rolle", ref, menge: pos.menge, fehlt: !r, text: r ? r.label : ref };
    }
    return { art: "unbekannt", ref: "", menge: pos && pos.menge, fehlt: true, text: "—" };
  });
}

// --- Validierung ----------------------------------------------------------

/**
 * Ein Produkt pruefen. Liefert eine Liste konkreter Fehlermeldungen (leer = ok).
 * Es wird NIE stillschweigend korrigiert.
 * @param {any} p Produkt
 * @param {{ids?:string[]}} [opts] `ids` = bereits vergebene IDs (Eindeutigkeit)
 * @returns {string[]}
 */
export function validiereProdukt(p, opts = {}) {
  const e = [];
  if (!p || typeof p !== "object") return ["Produkt ist kein Objekt."];

  const id = p.id == null ? "" : String(p.id).trim();
  if (!id) e.push("ID fehlt.");
  else if (/\s/.test(id)) e.push(`ID „${id}“ darf keine Leerzeichen enthalten.`);
  else if ((opts.ids || []).includes(id)) e.push(`ID „${id}“ ist bereits vergeben.`);

  const k = kategorie(p.kategorie);
  if (!k) e.push(`Unbekannte Kategorie „${p.kategorie}“.`);

  if (!String(p.bezeichnung == null ? "" : p.bezeichnung).trim()) e.push("Bezeichnung fehlt.");

  if (!EINHEITEN.includes(p.einheit)) e.push(`Unbekannte Einheit „${p.einheit}“ (erlaubt: ${EINHEITEN.join(", ")}).`);
  else if (k && !k.einheiten.includes(p.einheit)) {
    e.push(`Einheit „${EINHEIT_LABEL[p.einheit]}“ ist für Kategorie ${k.label} nicht zulässig `
      + `(erlaubt: ${k.einheiten.map((u) => EINHEIT_LABEL[u]).join(", ")}).`);
  }

  const preis = _zahl(p.preis);
  if (preis === null || Number.isNaN(preis)) e.push("Preis fehlt oder ist keine Zahl.");
  else if (preis < 0) e.push("Preis darf nicht negativ sein.");

  for (const f of MASSFELDER) {
    if (p[f] === undefined) continue;
    const v = _zahl(p[f]);
    if (v === null) continue;                       // leer = Feld nicht gesetzt
    if (Number.isNaN(v)) e.push(`${f} ist keine Zahl.`);
    else if (v <= 0) e.push(`${f} muss größer als 0 sein.`);
  }

  // Beschaffungsangaben (#113): optionale FREITEXTE — Norm, Werkstoff, Oberflaeche,
  // Hersteller, Artikelnummer und das Gewinde. Sie sind nie fachfremd (jede Kategorie
  // fuehrt sie) und nie Pflicht; geprueft wird ausschliesslich, dass wirklich ein
  // skalarer Text dasteht. Eine Liste oder ein Objekt waere eine stille Fehlform, die
  // sonst unbemerkt durch Export und Import reiste — sie wird BENANNT abgewiesen und
  // niemals zurechtgebogen. Leer/fehlend bleibt leer.
  for (const f of _TEXTFELDER) {
    if (p[f] === undefined || p[f] === null || p[f] === "") continue;
    const t = typeof p[f];
    if (t !== "string" && t !== "number") {
      e.push(`Feld „${f}“ muss ein Text sein (gefunden: ${Array.isArray(p[f]) ? "Liste" : t}).`);
    }
  }

  // Standardrollen ([P-18]): optionales Feld. Es wird streng geprueft, damit eine
  // Vorbelegung niemals ein fachfremdes Produkt an eine Verwendungsstelle setzt.
  if (p.rollen !== undefined) {
    if (!Array.isArray(p.rollen)) e.push("Feld „rollen“ muss eine Liste von Verwendungsrollen sein.");
    else for (const rid of p.rollen) {
      const r = rolle(String(rid));
      if (!r) e.push(`Unbekannte Verwendungsrolle „${rid}“ in „rollen“.`);
      else if (!_waehlbar(r)) e.push(`Verwendungsrolle „${rid}“ ist nicht wählbar und kann nicht vorbelegt werden.`);
      else if (k && r.kategorie !== k.id) {
        e.push(`Verwendungsrolle „${rid}“ erwartet Kategorie ${kategorieLabel(r.kategorie)}, `
          + `das Produkt ist ${k.label}.`);
      }
    }
  }

  for (const f of (k ? k.pflicht : [])) {
    if (f === "gewinde") {
      if (!String(p.gewinde == null ? "" : p.gewinde).trim()) e.push(`Gewinde ist für ${k.label} erforderlich.`);
      continue;
    }
    const v = _zahl(p[f]);
    if (v === null || Number.isNaN(v) || v <= 0) e.push(`${f} ist für ${k.label} erforderlich.`);
  }
  return e;
}

/**
 * Ganzen Katalog pruefen (Kopf + alle Produkte, inkl. ID-Eindeutigkeit).
 * @param {any} k @returns {string[]} Fehlerliste (leer = ok)
 */
export function validiereKatalog(k) {
  const e = [];
  if (!k || typeof k !== "object") return ["Katalog ist kein Objekt."];
  if (!String(k.name == null ? "" : k.name).trim()) e.push("Katalogname fehlt.");
  if (!Array.isArray(k.produkte)) return e.concat("Feld „produkte“ fehlt oder ist keine Liste.");
  const ids = [];
  k.produkte.forEach((p, i) => {
    for (const msg of validiereProdukt(p, { ids })) e.push(`Produkt ${i + 1}: ${msg}`);
    const id = p && p.id != null ? String(p.id).trim() : "";
    if (id) ids.push(id);
  });
  // Sets sind OPTIONAL ([P-22]): ein Katalog ohne das Feld ist ein Katalog ohne
  // Baugruppen — es wird nichts erfunden und nichts migriert.
  if (k.sets !== undefined) {
    if (!Array.isArray(k.sets)) return e.concat("Feld „sets“ ist keine Liste.");
    const setIds = [];
    k.sets.forEach((s, i) => {
      const name = s && s.name != null ? String(s.name).trim() : "";
      const kopf = `Set ${i + 1}` + (name ? ` („${name}“)` : "") + ": ";
      for (const msg of validiereSet(s, { produktIds: ids, setIds })) e.push(kopf + msg);
      const sid = s && s.id != null ? String(s.id).trim() : "";
      if (sid) setIds.push(sid);
    });
  }
  return e;
}

/**
 * Katalog-Text (Datei) deuten und streng pruefen. Erkennt verwechselte Formate
 * und nennt den richtigen Weg. Unbekannte Zusatzfelder bleiben erhalten
 * (Vorwaertskompatibilitaet).
 * @param {string} text @returns {{format:string,version:number,name:string,produkte:any[],sets:any[]}}
 */
export function parseKatalog(text) {
  let obj;
  try { obj = JSON.parse(text); } catch { throw new Error("Datei ist kein gültiges JSON."); }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) throw new Error("Datei enthält kein Katalog-Objekt.");
  if (obj.format === "SEMBLA-Projekt" || (obj.length_mm != null && Array.isArray(obj.courses)) || obj.wandelement) {
    throw new Error("Das ist eine Projekt-/Wandelement-Datei — bitte oben unter „Wandelement anlegen“ mit „Datei importieren…“ laden.");
  }
  if (obj.format !== KATALOG_FORMAT) {
    throw new Error(`Keine ${KATALOG_FORMAT}-Datei (Feld „format“ fehlt oder weicht ab).`);
  }
  const v = Number(obj.version);
  if (!Number.isFinite(v) || v < 1) throw new Error("Katalog-Version fehlt oder ist ungültig.");
  if (v > KATALOG_VERSION) {
    throw new Error(`Katalogformat Version ${v} wird nicht unterstützt (diese Suite kennt Version ${KATALOG_VERSION}).`);
  }
  if (!Array.isArray(obj.produkte)) throw new Error("Feld „produkte“ fehlt oder ist keine Liste.");
  // MIGRATION v1 -> v2 ([P-22]): ein gueltiger v1-Katalog wird VERLUSTFREI uebernommen —
  // seine Produkte unveraendert, dazu eine LEERE Set-Liste. Es wird kein Set erfunden und
  // kein Produktfeld angefasst. Baugruppen gibt es erst ab v2, ein `sets`-Feld an einer
  // v1-Datei ist deshalb kein v1-Inhalt und wird nicht uebernommen.
  if (v < 2 && obj.sets !== undefined) {
    throw new Error("Diese Datei nennt sich Katalogformat Version 1, führt aber Baugruppen "
      + `(Feld „sets“) — die gibt es erst ab Version ${KATALOG_VERSION}. Die Versionsangabe der `
      + "Datei ist zu korrigieren; hier wird nichts geraten.");
  }
  const sets = v < 2 ? [] : (obj.sets === undefined ? [] : obj.sets);
  if (!Array.isArray(sets)) throw new Error("Feld „sets“ ist keine Liste.");
  const kat = {
    format: KATALOG_FORMAT, version: KATALOG_VERSION,
    name: String(obj.name == null || String(obj.name).trim() === "" ? "Importierter Katalog" : obj.name),
    produkte: obj.produkte.map((p) => ({ ...p })),
    sets: normSets(sets),
  };
  const fehler = validiereKatalog(kat);
  if (fehler.length) throw new Error("Katalog ungültig:\n– " + fehler.join("\n– "));
  return kat;
}

/**
 * Katalog als oeffentliches Datei-Objekt (Export). Interne Zusatzfelder des
 * Browserzustands (z. B. `geaendert`) reisen NICHT mit.
 * @param {any} k @returns {{format:string,version:number,name:string,produkte:any[],sets:any[]}}
 */
export function katalogObjekt(k) {
  return {
    format: KATALOG_FORMAT, version: KATALOG_VERSION,
    name: String((k && k.name) || "Bauteilkatalog"),
    produkte: ((k && k.produkte) || []).map((p) => ({ ...p })),
    // Die Whitelist ist zugleich der Normalisierer JEDES Schreibvorgangs
    // (storage._speichereKatalog) — fehlte `sets` hier, verschwaende jede gepflegte
    // Baugruppe still beim naechsten Speichern.
    sets: normSets(k && k.sets),
  };
}

/** Produkt per id finden. @param {any} k @param {string} id */
export function produkt(k, id) {
  return ((k && k.produkte) || []).find((p) => String(p.id) === String(id)) || null;
}

// --- Verwendungsrollen der Wand ([P-13]) ----------------------------------
// Eine ROLLE ist eine konkrete Verwendungsstelle am Bauwerk und traegt denselben
// Schluessel wie die zugehoerige Stuecklistenposition (sembla-bom.js) — dadurch gibt es
// keine zweite Zuordnungsachse und keine Kategorie->Position-Uebersetzung.
//
// `modul`  = welches Modul diese Rolle waehlt (1 = Wand/Vorspannung/Anschluss/Fugen,
//            2 = Wandaufbau). Nur dieses Modul schreibt sie.
// `mass`   = Diskriminator fuer die Preisauflösung: eines der genannten Maßfelder muss
//            dem maßgebenden Wandwert (`kontext`) entsprechen. Nur echte, im Katalog und
//            in der Wand vorhandene Daten — keine Namens- oder Aehnlichkeitsheuristik.
//            null = fuer diese Rolle gibt es keinen Diskriminator (dann entscheidet
//            allein die Anzahl der ausgewaehlten Produkte ueber Eindeutigkeit).
// `bepreist` = false: die Rolle erzeugt keine Kostenzeile (nachrichtliche Menge nach
//            [A-6]) oder hat gar keine Mengenposition (Beplankung, offen bis #19/#22).
// `waehlbar` = false: die Rolle wird NICHT zur Auswahl angeboten (Modul 1/2 zeigen sie
//            nicht). Ihr Stuecklistenschluessel bleibt bestehen — die Menge ist Bedarf der
//            Baustelle, das ausfuehrende Produkt aber bewusst nicht Sache der Planung
//            (Sonderzuschnitte, [P-18]). Default = waehlbar.
// `status_frei` = Statuskennung, die eine nicht bepreiste Rolle statt „ohne_position"
//            melden soll (Klartext in STATUS_TEXT).

/**
 * @type {ReadonlyArray<{id:string,label:string,kategorie:string,modul:1|2,gruppe:string,
 *   mass:{felder:string[],kontext:string}|null,bepreist:boolean,waehlbar?:boolean,
 *   status_frei?:string,hinweis?:string}>}
 */
export const ROLLEN = [
  // --- Modul 1 ---
  { id: "i3", label: "i3-Stein", kategorie: "stein", modul: 1, gruppe: "Steine", einheit: "Stk",
    mass: { felder: ["breite_mm"], kontext: "stein_i3_mm" }, bepreist: true },
  { id: "i2", label: "i2-Stein", kategorie: "stein", modul: 1, gruppe: "Steine", einheit: "Stk",
    mass: { felder: ["breite_mm"], kontext: "stein_i2_mm" }, bepreist: true },
  // #136 KIMMSTEINE der oberen Ausgleichslage ([G-16]…[G-18]). Die oberste Lage einer
  // Wand mit freier Hoehe ist NICHT 200 mm hoch, sondern traegt die Resthoehe ([G-13]). Ihre
  // Steine sind deshalb ANDERE Bauteile als die regulaeren 200-mm-Steine und bekommen eigene
  // Verwendungsstellen — je Steintyp eine, weil der Rollenschluessel zugleich der
  // Stuecklistenschluessel ist ([P-13]): i2 und i3 sind zwei Positionen und werden nicht
  // zusammengelegt.
  //
  // Der Mass-Diskriminator ist die REALE Steinhoehe des Produkts gegen die REALE Hoehe der
  // Ausgleichslage (`ausgleich_hoehe_mm`, aus den Lagenkanten des Wandelements gelesen) —
  // EXAKT, ohne Toleranz und ohne Rundung ([G-16]). Ein regulaerer 200-mm-Stein passt damit
  // nie in eine 170-mm-Lage, und es wird auch keiner „naeherungsweise" genommen.
  { id: "ausgl_i3", label: "Kimmstein i3", kategorie: "stein", modul: 1,
    gruppe: "Steine", einheit: "Stk",
    mass: { felder: ["hoehe_mm"], kontext: "ausgleich_hoehe_mm" }, bepreist: true,
    hinweis: "Stein der oberen Ausgleichslage ([G-13]) im i3-Verband. Massgebend ist die REALE "
      + "Steinhoehe des Produkts: sie muss der Resthoehe der Ausgleichslage EXAKT entsprechen "
      + "([G-16]) — es gibt keine Toleranz, keine Rundung und keinen Ersatz durch den regulären "
      + "200-mm-Stein. Passt kein gewähltes Produkt, erscheinen die benötigten Steine als "
      + "Sonderzuschnitt mit Fertigmaß ([G-17]); die Geometrie bleibt dieselbe eine Lage. Seit "
      + "Katalog v14 (Felix Bauroth 16.12.2026) ist der Kimmstein ein reguläres Produkt: der "
      + "Sonderzuschnitt wird aus dem hier gewählten Kimmstein geschnitten („Kimmstein i3 – "
      + "Zuschnitt auf 155 mm“) und mit dessen Preis bepreist." },
  { id: "ausgl_i2", label: "Kimmstein i2", kategorie: "stein", modul: 1,
    gruppe: "Steine", einheit: "Stk",
    mass: { felder: ["hoehe_mm"], kontext: "ausgleich_hoehe_mm" }, bepreist: true,
    hinweis: "Stein der oberen Ausgleichslage ([G-13]) im i2-Verband — im Übrigen wie der "
      + "Kimmstein i3: die reale Steinhöhe muss der Resthöhe EXAKT entsprechen ([G-16]); "
      + "der Sonderzuschnitt wird aus dem hier gewählten Kimmstein geschnitten." },
  // [G-17] Sonderzuschnitte der Ausgleichslage — dasselbe Muster wie `rod_sonder` und
  // `blech_boden_sonder`: nicht waehlbar, nicht bepreist, Status `beschaffung`. Es gibt KEINE
  // Mindesthoehe und KEINE harte Sperre; die Stueckliste nennt Fertigmass und Stueckzahl, und
  // der Pruefhinweis mit dem realen Mass steht am Wandelement ([G-18]).
  //
  // Korrekturrunde 7 (Felix Bauroth 16.12.2026): der Kimmstein ist ein REGULAERES Katalogprodukt
  // (ab v14) und der Sonderzuschnitt wird AUS IHM geschnitten. `zuschnitt_aus` nennt die Rolle,
  // deren gewaehltes Produkt das Ausgangsprodukt ist: die Position bleibt `ausgl_i3_sonder`
  // (Rollen-ID, Positionskennung `key@Fertigmass`, Mengen-Ueberschreibungen unveraendert), das
  // Produkt ist der Kimmstein, das Sondermass ist das Fertigmass der Position. Aufgeloest wird
  // in `loesePreis` (`_loeseZuschnitt`): genau EIN gewaehltes Kimmstein-Produkt, das hoch genug
  // ist -> Produkt und Preis; sonst (kein Katalog, keine Wahl, Altbestand ohne Kimmstein) bleibt
  // es beim unbepreisten Beschaffungsbedarf wie bisher — Bestandsprojekte aendern sich nicht.
  { id: "ausgl_i3_sonder", label: "Kimmstein i3 – Sonderzuschnitt", kategorie: "stein",
    modul: 1, gruppe: "Steine", einheit: "Stk", mass: null, bepreist: false,
    waehlbar: false, status_frei: "beschaffung", zuschnitt_aus: "ausgl_i3",
    hinweis: "Deckt keine gewählte Kataloghöhe die Resthöhe der Ausgleichslage exakt, werden die "
      + "benötigten i3-Steine als Sonderzuschnitt mit ihrem Fertigmaß ausgewiesen ([G-17]). "
      + "Ausgangsprodukt ist der für „Kimmstein i3“ gewählte Kimmstein (Katalog ab v14): die "
      + "Stückliste nennt „Kimmstein i3 – Zuschnitt auf <Fertigmaß> mm“ mit dessen Preis. Ohne "
      + "eindeutig gewählten Kimmstein bleibt es Sache der Beschaffung — kein Preis, keine "
      + "Verschnittrechnung ([P-18]). Jeder "
      + "Sonderzuschnitt trägt einen sichtbaren Prüfhinweis mit dem realen Maß ([G-18]); eine "
      + "Mindesthöhe gibt es ausdrücklich nicht." },
  { id: "ausgl_i2_sonder", label: "Kimmstein i2 – Sonderzuschnitt", kategorie: "stein",
    modul: 1, gruppe: "Steine", einheit: "Stk", mass: null, bepreist: false,
    waehlbar: false, status_frei: "beschaffung", zuschnitt_aus: "ausgl_i2",
    hinweis: "Wie der Sonderzuschnitt i3, für den i2-Verband ([G-17]/[G-18])." },
  { id: "rod_std", label: "Gewindestange", kategorie: "gewindestange", modul: 1, einheit: "Stk",
    gruppe: "Vorspannung", mass: { felder: ["laenge_mm"], kontext: "rod_mm" }, bepreist: true,
    kombinierbar: true },
  { id: "rod_sonder", label: "Gewindestange – Sonderzuschnitt", kategorie: "gewindestange",
    modul: 1, gruppe: "Vorspannung", einheit: "Stk", mass: null, bepreist: false,
    waehlbar: false, status_frei: "beschaffung",
    hinweis: "Sonderlängen stehen als Bedarf der Baustelle in der Stückliste. AUS WELCHER "
      + "Lagerlänge sie geschnitten werden, ist Sache des Einkaufs — dazu wird hier kein Produkt "
      + "gewählt und keine Zuschnitt-/Verschnittplanung gerechnet ([P-18])." },
  // T10 (Felix Bauroth 13.12.2026): Name wie im Leitfaden und im Einkauf — „Spannstück“ (bisher
  // „Gewindestange – Reststück oberer Abschluss“). Rollen-ID `rod_rest` bleibt (gespeicherte Wahl).
  { id: "rod_rest", label: "Spannstück", kategorie: "gewindestange",
    modul: 1, gruppe: "Vorspannung", einheit: "Stk", mass: { felder: ["laenge_mm"], kontext: "rod_rest_mm" },
    bepreist: true, einzeln: true,
    hinweis: "Die Wände werden im Innenraum montiert — unter der Decke ist kein Platz mehr, eine "
      + "lange Gewindestange einzufädeln. Jeder Strang, der an der Wandoberkante endet, schließt "
      + "deshalb mit genau diesem kurzen Spannstück ab ([Z-6]). Es wird EIN Produkt gewählt; ohne "
      + "Auswahl wird der obere Abschluss sichtbar als offen gemeldet, es wird keine Länge geraten." },
  { id: "kupplung", label: "Kopplungsmutter", kategorie: "verbrauch", modul: 1,
    gruppe: "Vorspannung", einheit: "Stk", mass: null, bepreist: true,
    hinweis: "Kopplungsmuttern sind bauteilgleich: Stangenstoß und Spannblech unten verwenden DASSELBE "
      + "Produkt, gewählt wird es hier genau einmal. In der Stückliste stehen die beiden "
      + "Einbaustellen aber als zwei Positionen: die Muttern am Stangenstoß werden "
      + "vorkonfektioniert (an die Gewindestange geklebt), auf der Baustelle wird nur die unterste "
      + "Mutter am Spannblech unten gesetzt ([P-18])." },
  { id: "spannmutter", label: "Spannmutter M10,8 ISO 4033", kategorie: "verbrauch", modul: 1,
    gruppe: "Vorspannung", einheit: "Stk", mass: null, bepreist: true },
  // #93/#109 Zwischenspannpunkt: Zwischen den Ankern eines Vorspannsegments sitzt ein
  // EINLEGEBLECH in einer Vertiefung der Steinlage ([A-14]); es wird mit GENAU EINER Mutter von
  // oben gegen die Lage gezogen ([A-16]). Beides sind zwei verschiedene Bauteile aus zwei
  // verschiedenen Kategorien und deshalb zwei GETRENNTE Rollen — getrennt auch von `spannmutter`
  // (Anker am Segmentende/Kopf), `kupplung` (Stangenstoss und Fuss) und `spannplatte` (der
  // Zwischenanker nach [A-3], der am SEGMENTENDE auf der Steinkante sitzt und in Bedeutung,
  // Zaehlung und Rechnung unveraendert bleibt). Die EINBAUMENGE ist die Zahl der wirksamen
  // Zwischenspannpunkte ([A-25]) und kommt allein aus dem Rechenkern; der Katalog liefert nur
  // Bauteil, Masse und Preis. Ein Mass-Diskriminator gibt es bewusst NICHT: es existiert kein
  // massgebender WANDwert, an dem sich Blech oder Mutter messen liesse (anders als Bodenblech ↔
  // Modullaenge oder Stange ↔ Stangenlaenge) — ein Kontextfeld waere ein erfundener Bezug.
  // Eindeutig wird die Auswahl deshalb allein ueber genau ein gewaehltes Produkt ([P-14]).
  { id: "einlegeblech", label: "Einlegeblech", kategorie: "blech_platte", modul: 1,
    gruppe: "Vorspannung", einheit: "Stk", mass: null, bepreist: true,
    hinweis: "Das Einlegeblech sitzt in einer Vertiefung der Steinlage INNERHALB eines "
      + "Vorspannsegments und fixiert die Gewindestange temporär während der Montage ([A-14]). "
      + "Es ist fachlich verschieden von der Spannplatte am Segmentende ([A-3]) und wird mit ihr "
      + "nicht zusammengelegt. Bauteil und Maße kommen allein aus dem Katalog; vorläufig gilt ein "
      + "Streifen 110 × 30 mm, 2 mm stark. Die Menge in der Stückliste ist die Zahl der wirksamen "
      + "Zwischenspannpunkte der Wand — genau ein Blech je Punkt ([A-25]); ohne Punkte bleibt sie "
      + "0. Es wird GENAU EIN Produkt gewählt: mehrere machen die Position mehrdeutig und damit "
      + "preislos ([P-14]), denn ein Maß-Diskriminator ist bewusst nicht hinterlegt." },
  { id: "zp_mutter", label: "Mutter Einlegeblech M10,8 DIN 934", kategorie: "verbrauch", modul: 1,
    gruppe: "Vorspannung", einheit: "Stk", mass: null, bepreist: true,
    hinweis: "Das Einlegeblech wird mit GENAU EINER Mutter von oben gegen die Lage gezogen; "
      + "unten sitzt keine ([A-16]). Es ist eine normale Sechskantmutter und ausdrücklich NICHT "
      + "die Spannmutter des Ankers — beide bleiben getrennte Verwendungsstellen mit getrennten "
      + "Produkten. Die Menge ist die Zahl der wirksamen Zwischenspannpunkte — genau eine Mutter "
      + "je Punkt ([A-25]); ohne Punkte bleibt sie 0. Es wird GENAU EIN Produkt gewählt (kein "
      + "Maß-Diskriminator, s. Einlegeblech)." },
  { id: "senkkopf", label: "Sechskantschraube M10×25 (Spannblech unten)", kategorie: "verbrauch", modul: 1,
    gruppe: "Anschluss", einheit: "Stk", mass: null, bepreist: true },
  { id: "spannplatte", label: "Spannplatte", kategorie: "blech_platte", modul: 1,
    gruppe: "Anschluss", einheit: "Stk", mass: null, bepreist: true },
  // #95/#94 DECKENANSCHLUSS: Die Wand wird an mehreren Stellen ueber eine Winkelbaugruppe mit
  // der Decke verbunden. An einer oberen Spannachse gibt es GENAU EINE von zwei Ausfuehrungen —
  // entweder den normalen Wandabschluss (Spannplatte + Spannmutter) ODER den Deckenanschluss;
  // beide Sets sind exklusiv ([P-24]). Der Deckenanschluss fuehrt DIESELBE Spannplatte und
  // DIESELBE Spannmutter (Rollen `spannplatte`/`spannmutter`, Mehrfachverwendung nach [P-21])
  // und darueber hinaus die folgenden Teile, deren Liste Tibor am 2026-09-08 VERBINDLICH
  // genannt hat — es ist nichts geraten und nichts ergaenzt:
  //   1x Winkel Wand, 1x Winkel Decke, 2x Sechskantschraube M10, 2x Unterlegscheibe (M10),
  //   2x Hohldeckenanker, 2x Bohrschraube, 2x Unterlegscheibe (Bohrschraube).
  // JEDE dieser Verwendungsstellen ist eine EIGENE Rolle, weil der Rollenschluessel zugleich
  // der Stuecklistenschluessel ist: zwei verschiedene Scheiben an zwei verschiedenen Stellen
  // (M10 am Winkelstoss, 6,4 mm an der Bohrschraube) sind zwei Positionen und werden nicht zu
  // einer zusammengelegt. Ein Mass-Diskriminator gibt es bei keiner dieser Rollen: es existiert
  // kein massgebender WANDwert, an dem sich Winkel, Schraube, Scheibe oder Anker messen liesse —
  // ein Kontextfeld waere ein erfundener Bezug. Eindeutig wird die Auswahl allein ueber genau
  // ein gewaehltes Produkt ([P-14]). Die EINBAUMENGE ist die Zahl der Deckenanschlusspunkte der
  // Wand und kommt allein aus dem Rechenkern ([A-26], #95); der Katalog sagt hier nur, WORAUS
  // die Baugruppe besteht.
  { id: "dc_winkel_wand", label: "Deckenanschluss – Winkel Wand", kategorie: "blech_platte",
    modul: 1, gruppe: "Anschluss", einheit: "Stk", mass: null, bepreist: true,
    hinweis: "Der wandseitige Winkel der Deckenanschluss-Baugruppe (Werkstoff nach Vorgabe: "
      + "DC01/1.0330, ZE25/25). Genau EINER je Anschlusspunkt. Die Maße sind noch nicht "
      + "festgelegt; das Vorlagenprodukt trägt ausdrücklich vorläufige Werte und ist vor der "
      + "Verwendung im Katalog zu korrigieren. Es wird GENAU EIN Produkt gewählt (kein "
      + "Maß-Diskriminator)." },
  { id: "dc_winkel_decke", label: "Deckenanschluss – Winkel Decke", kategorie: "blech_platte",
    modul: 1, gruppe: "Anschluss", einheit: "Stk", mass: null, bepreist: true,
    hinweis: "Der deckenseitige Winkel der Deckenanschluss-Baugruppe (Werkstoff nach Vorgabe: "
      + "DC01/1.0330, ZE25/25). Genau EINER je Anschlusspunkt. Maße vorläufig wie beim Winkel "
      + "Wand. Es wird GENAU EIN Produkt gewählt (kein Maß-Diskriminator)." },
  { id: "dc_schraube", label: "Deckenanschluss – Sechskantschraube M8×50", kategorie: "verbrauch",
    modul: 1, gruppe: "Anschluss", einheit: "Stk", mass: null, bepreist: true,
    hinweis: "Verbindet die beiden Winkel der Deckenanschluss-Baugruppe; Vorgabe M8×50 "
      + "DIN 933, 8.8, galvanisch verzinkt. ZWEI je Anschlusspunkt. Sie ist ausdrücklich NICHT die "
      + "Sechskantschraube am Spannblech unten (Rolle `senkkopf`) — zwei Einbaustellen, zwei Positionen. Es "
      + "wird GENAU EIN Produkt gewählt (kein Maß-Diskriminator)." },
  { id: "dc_scheibe", label: "Deckenanschluss – Unterlegscheibe 8,4", kategorie: "verbrauch",
    modul: 1, gruppe: "Anschluss", einheit: "Stk", mass: null, bepreist: true,
    hinweis: "Unterlegscheibe zur Sechskantschraube M8×50 der Deckenanschluss-Baugruppe; Vorgabe "
      + "8,4 DIN 9021, galvanisch verzinkt. ZWEI je Anschlusspunkt. Sie ist eine ANDERE "
      + "Verwendungsstelle als die Scheibe an der Bohrschraube (Rolle `dc_scheibe_bohr`) und "
      + "wird mit ihr nicht zusammengelegt. Am normalen Wandabschluss gibt es keine Scheibe "
      + "(Fachauskunft 2026-09-08). Es wird GENAU EIN Produkt gewählt." },
  { id: "dc_anker", label: "Deckenanschluss – Hohldeckenanker", kategorie: "verbrauch",
    modul: 1, gruppe: "Anschluss", einheit: "Stk", mass: null, bepreist: true,
    hinweis: "Verankert den deckenseitigen Winkel in der Hohldecke; Vorgabe Fischer "
      + "Hohldeckenanker FHY M8. ZWEI je Anschlusspunkt. Ein Verankerungs- oder Winkelnachweis "
      + "wird daraus ausdrücklich NICHT geführt (#95). Es wird GENAU EIN Produkt gewählt." },
  { id: "dc_bohrschraube", label: "Deckenanschluss – Bohrschraube", kategorie: "verbrauch",
    modul: 1, gruppe: "Anschluss", einheit: "Stk", mass: null, bepreist: true,
    hinweis: "Befestigt den wandseitigen Winkel; Vorgabe SHR-BSPL-SW8-(A3K)-5,5×32 (Würth "
      + "021405532, Stahl verzinkt, lange Bohrspitze). ZWEI je Anschlusspunkt. Es wird GENAU "
      + "EIN Produkt gewählt." },
  { id: "dc_scheibe_bohr", label: "Deckenanschluss – Unterlegscheibe Bohrschraube",
    kategorie: "verbrauch", modul: 1, gruppe: "Anschluss", einheit: "Stk", mass: null,
    bepreist: true,
    hinweis: "Unterlegscheibe zur Bohrschraube; Vorgabe DIN 9021, 6,4 mm "
      + "(SHB-DIN9021-140HV-(A2K)-D6,4, Würth 04166, Stahl verzinkt). ZWEI je Anschlusspunkt. "
      + "Getrennt von der Scheibe M10 am Winkelstoß (Rolle `dc_scheibe`). Es wird GENAU EIN "
      + "Produkt gewählt." },
  // T10 Halterung Seitenverkleidung (Felix Bauroth 13.12.2026): Holzklotz 60 × 127 × 100 mm,
  // ZWEI je Deckenanschluss (links und rechts am Deckenwinkel). Nur Stueckliste, nicht gezeichnet.
  // Die Menge kommt wie bei den uebrigen Deckenanschlussteilen aus der Zahl der Anschlusspunkte.
  { id: "dc_halterung_seitenverkleidung", label: "Deckenanschluss – Halterung Seitenverkleidung",
    kategorie: "verbrauch", modul: 1, gruppe: "Anschluss", einheit: "Stk", mass: null, bepreist: true,
    hinweis: "Holz, 60 × 127 × 100 mm. ZWEI je Deckenanschlusspunkt (links und rechts am "
      + "Deckenwinkel), tragen die Seitenverkleidung. Steht nur in der Stückliste und wird nicht "
      + "gezeichnet. Es wird GENAU EIN Produkt gewählt." },
  // T10 Winkel Seitenanschluss (Felix Bauroth 13.12.2026): an jedem Wandende mit
  // Brandschutzfuge 15 mm (F30) zwei Winkel, je zwei Schrauben ins angrenzende Bauteil. Die
  // Menge leitet allein `seitenanschlussWinkel()` (sembla-bom.js) ab; hier steht nur das Bauteil.
  { id: "sa_winkel", label: "Winkel Seitenanschluss", kategorie: "blech_platte", modul: 1,
    gruppe: "Anschluss", einheit: "Stk", mass: null, bepreist: true,
    hinweis: "An jedem Wandende mit Brandschutzfuge 15 mm (F30) zwei Winkel: je einer in der "
      + "Lagerfuge zwischen den beiden obersten und zwischen den beiden untersten Steinreihen. Ein "
      + "Schenkel liegt in der Lagerfuge, der andere wird mit 2 Schrauben am angrenzenden Bauteil "
      + "befestigt. Maße vorläufig. Es wird GENAU EIN Produkt gewählt." },
  { id: "sa_schraube", label: "Schraube Seitenanschluss", kategorie: "verbrauch", modul: 1,
    gruppe: "Anschluss", einheit: "Stk", mass: null, bepreist: true,
    hinweis: "Betonschraube 6×30 (z. B. MULTI-MONTI-plus P 6×30), ZWEI je Winkel Seitenanschluss. "
      + "Es wird GENAU EIN Produkt gewählt." },
  // KEINE Rolle „unterlegscheibe": am normalen Wandabschluss gibt es am Spannglied keine
  // Scheibe (Fachauskunft 2026-09-08, hebt #92 auf). Die Rolle war mit einem ausdruecklich
  // als „vorlaeufig, fachlich unbestaetigt" gekennzeichneten Produkt vorbelegt und haette in
  // Modul 1 eine Auswahl fuer ein Bauteil angeboten, das dort nicht verbaut wird. Scheiben am
  // DECKENANSCHLUSS kommen mit dessen Baugruppe ([P-21]) und tragen ihre eigenen Rollen
  // (`dc_scheibe`, `dc_scheibe_bohr`) — eine gemeinsame Rolle „unterlegscheibe" fuer beide
  // Ausfuehrungen gibt es bewusst nicht.
  { id: "blech_boden", label: "Spannblech unten", kategorie: "blech_platte", modul: 1,
    gruppe: "Anschluss", einheit: "Stk", mass: { felder: ["breite_mm", "hoehe_mm", "laenge_mm"], kontext: "blech_mm" },
    bepreist: true, kombinierbar: true,
    hinweis: "Das Spannblech unten besteht aus REALEN Blechen: mehrere Standardlängen (250…1250 mm im "
      + "125-mm-Raster) werden kombiniert ([A-10]). Mehrere gewählte Größen sind deshalb der "
      + "Regelfall und keine Mehrdeutigkeit — jede Länge steht als eigene Stücklistenposition "
      + "mit ihrem eigenen maßgebenden Maß." },
  { id: "blech_boden_sonder", label: "Spannblech unten – Sonderzuschnitt", kategorie: "blech_platte",
    modul: 1, gruppe: "Anschluss", einheit: "Stk", mass: null, bepreist: false,
    waehlbar: false, status_frei: "beschaffung",
    hinweis: "Deckt keine Kombination der Standardlängen die Wandlänge, bleibt ein Reststück: es "
      + "steht mit seinem Fertigmaß als Bedarf der Baustelle in der Stückliste. AUS WELCHEM "
      + "Ausgangsblech es geschnitten wird, ist Sache des Einkaufs — dazu wird hier kein Produkt "
      + "gewählt und keine Zuschnitt-/Verschnittplanung gerechnet ([P-18])." },
  // #96 Bodenausgleich: Unter das Bodenblech werden kleine Ausgleichsbleche gelegt (der
  // Bodenanschluss wird mit Laser nivelliert). Das BAUTEIL ist fachlich festgelegt, seine Masse
  // sind 30 mm in Wandrichtung x 100 mm quer x 8 mm dick (Orientierung nach der Feststellung von
  // Tibor vom 2026-09-07; 30 statt 20 mm seit Katalog v12, Felix Bauroth 14.12.2026) und stehen
  // im Katalog. Die Plattenbreite bestimmt das Achsmass der Verteilung (25 mm = 10 + 30/2); der
  // Rechenkern fuehrt sie als Konstante AUSGLEICH_PLATTE_B (ein Test haelt beide gleich). Die EINBAUMENGE
  // ist die Zahl der gerechneten Ausgleichspunkte ([A-20]…[A-23]) und kommt allein aus dem
  // Wandelement; der Katalog liefert nur Bauteil und Preis. Ein Maß-Diskriminator gibt es
  // trotzdem bewusst NICHT: es existiert kein maßgebender WANDwert, an dem sich das Blech messen
  // liesse (anders als Bodenblech ↔ Modullaenge oder Stange ↔ Stangenlaenge) — ein Kontextfeld
  // waere ein erfundener Bezug. Eindeutig wird die Auswahl deshalb allein ueber genau ein
  // gewaehltes Produkt ([P-14]).
  { id: "ausgleichsblech", label: "Ausgleichsplatte", kategorie: "blech_platte", modul: 1,
    gruppe: "Anschluss", einheit: "Stk", mass: null, bepreist: true,
    hinweis: "Ausgleichsplatten liegen UNTER dem Spannblech unten und richten den Bodenanschluss aus "
      + "(Laser-Nivellement). Bauteil und Maße kommen allein aus dem Katalog; es gilt ein "
      + "Platte mit 30 mm in Wandrichtung, 100 mm quer zur Wand und 8 mm Dicke. Die Menge in der "
      + "Stückliste ist die Zahl der gerechneten Ausgleichspunkte der Wand — genau eine Platte je "
      + "Punkt ([A-18]); ohne Punkte (Altbestand) bleibt sie 0." },
  { id: "blech_kopf", label: "Spannblech oben", kategorie: "blech_platte", modul: 1,
    gruppe: "Anschluss", einheit: "Stk", mass: { felder: ["breite_mm", "hoehe_mm", "laenge_mm"], kontext: "blech_mm" },
    bepreist: true },
  // Runde 3 (Felix Bauroth 13.12.2026) Baugruppe ABDECKBLECH: auf der Steinoberkante, unter den
  // Spannplatten. Runde 4: entfällt an einer Wand mit Spannblech oben (schließen sich aus). T81
  // (Felix 16.12.2026): die Abdeckbleche sind die unteren Spannbleche 1:1 (Länge, Anzahl, Lage);
  // je Blech zwei Gipsfaserstreifen gleicher Länge und die nach der Lochlogik gesetzten
  // Bohrschrauben (`abdeckblechBelegung`, sembla-bom.js). Dicke 0,5 mm, ohne Rechenwirkung.
  { id: "abdeckblech", label: "Abdeckblech", kategorie: "blech_platte", modul: 1,
    gruppe: "Anschluss", einheit: "Stk", mass: { felder: ["breite_mm", "hoehe_mm", "laenge_mm"], kontext: "blech_mm" },
    bepreist: true, kombinierbar: true,
    hinweis: "Liegt auf der Steinoberkante, darüber die Spannplatten; entfällt an einer Wand mit "
      + "Spannblech oben. Länge, Anzahl und Lage wie die Spannbleche unten derselben Wand (1:1, auch "
      + "an Verzahnung und Aussparung); jede Länge steht als eigene Stücklistenposition. Dicke "
      + "0,5 mm, ohne Rechenwirkung. Draufsicht mit Schraubenpositionen im Planexport (Option "
      + "„Abdeckbleche“)." },
  { id: "abdeckblech_sonder", label: "Abdeckblech – Sonderzuschnitt", kategorie: "blech_platte",
    modul: 1, gruppe: "Anschluss", einheit: "Stk", mass: null, bepreist: false,
    waehlbar: false, status_frei: "beschaffung",
    hinweis: "Nicht mehr in der Stückliste (T81): ein Sonderzuschnitt wird aus dem nächstgrößeren "
      + "Standardblech geschnitten, dieses steht in der Stückliste." },
  { id: "gipsfaser_abdeckblech", label: "Gipsfaserstreifen Abdeckblech", kategorie: "verbrauch",
    modul: 1, gruppe: "Anschluss", einheit: "Stk", mass: { felder: ["laenge_mm"], kontext: "blech_mm" },
    bepreist: true, kombinierbar: true,
    hinweis: "ZWEI je Abdeckblech, gleiche Länge wie das Blech. Nur Stückliste." },
  { id: "gipsfaser_abdeckblech_sonder", label: "Gipsfaserstreifen Abdeckblech – Sonderzuschnitt",
    kategorie: "verbrauch", modul: 1, gruppe: "Anschluss", einheit: "Stk", mass: null, bepreist: false,
    waehlbar: false, status_frei: "beschaffung",
    hinweis: "Nicht mehr in der Stückliste (T81): es gilt der Streifen des nächstgrößeren Standardblechs." },
  { id: "bohrschraube_gipsfaser", label: "Bohrschraube Gipsfaserstreifen", kategorie: "verbrauch",
    modul: 1, gruppe: "Anschluss", einheit: "Stk", mass: null, bepreist: true,
    hinweis: "Befestigt die Gipsfaserstreifen am Abdeckblech, durch die Löcher im 125-mm-Raster — nur "
      + "über einer Steinnut, nie auf einem Steinstoß. Je Blech und Seite höchstens 375 mm zwischen "
      + "zwei Schrauben (frei: 1250 → 4, 625 → 2, 375 → 1, 250 → 1, Felix 18.12.2026); die Menge "
      + "ist die Zahl der tatsächlich gesetzten Schrauben beider Seiten, ohne Puffer." },
  // [A-6] WAS in die inneren Stossfugen kommt, ist allein die Produktwahl dieser Rolle — je
  // Wand ein Produkt (z. B. Dichtstreifen ODER Gipsfaserstreifen), keine eigene Zeile je
  // Material. Die Stueckliste benennt die Position nach dem gewaehlten Produkt
  // (`positionsLabel`, sembla-export.js); Menge bleibt die Zahl der inneren Stossfugen.
  //
  // T10 (Felix Bauroth 13.12.2026): Seit der Wahl der VARIANTE je Wand (`abdichtung` =
  // `einschiebling_8`/`vlies`) tragen die Varianten eigene Rollen (unten). `dicht_stk`/`dicht`
  // stehen nur noch als ALTBESTAND da (`altbestand: true`): gespeicherte Produktwahlen und
  // Kataloge v1…v14 verweisen auf sie und sollen ohne Fehler lesbar bleiben. Seit dem
  // 21.12.2026 (Felix Bauroth) gilt der Altwert „abgedichtet“ als `einschiebling_8`
  // (`normAbdichtung`); keine Wand hat danach noch den Wert `abgedichtet`, also zeigt weder
  // Modul 1 noch der Sammel-Editor diese Rollen, und die Stueckliste fuehrt sie nicht mehr.
  { id: "dicht_stk", label: "Stoßfugen-Abdichtung – Einbauposition", kategorie: "verbrauch", modul: 1,
    gruppe: "Fugen", einheit: "Stk", mass: null, bepreist: true, altbestand: true, abdichtung: "abgedichtet" },
  { id: "dicht", label: "Stoßfugen-Abdichtung – Gesamtlänge", kategorie: "verbrauch", modul: 1,
    gruppe: "Fugen", einheit: "m", mass: null, bepreist: false, altbestand: true, abdichtung: "abgedichtet",
    hinweis: "Nachrichtliche Menge derselben Ware wie die Einbauposition ([A-6]) — bewusst nicht "
      + "bepreist, damit die Stoßfugen-Abdichtung nicht doppelt in der Summe steht." },
  { id: "dicht_einschiebling", label: "Stoßfugenabdichtung Einschiebling 8 mm", kategorie: "verbrauch",
    modul: 1, gruppe: "Fugen", einheit: "Stk", mass: null, bepreist: true, abdichtung: "einschiebling_8",
    hinweis: "Nur an Wänden mit „Stoßfugenabdichtung Einschiebling 8 mm“ (auch Altwert „abgedichtet“): je innerer Stoßfuge ein Stück." },
  { id: "dicht_vlies", label: "Stoßfugenabdichtung Vlies-Einschiebling", kategorie: "verbrauch",
    modul: 1, gruppe: "Fugen", einheit: "Stk", mass: null, bepreist: true, abdichtung: "vlies",
    hinweis: "Nur an Wänden mit „Stoßfugenabdichtung Vlies-Einschiebling“: je innerer Stoßfuge ein Stück." },
  // --- Modul 2 ---
  { id: "latte", label: "Lattenstange", kategorie: "latte", modul: 2, gruppe: "Latten", einheit: "Stk",
    mass: { felder: ["laenge_mm"], kontext: "stange_mm" }, bepreist: true, kombinierbar: true },
  { id: "verbinder", label: "Verbinderprodukt", kategorie: "verbinder", modul: 2, gruppe: "Verbinder",
    einheit: "Stk", mass: null, bepreist: true,
    hinweis: "Der Verbindertyp folgt unveränderlich aus Modul 1 ([U-9]); hier wird nur das "
      + "ausführende Produkt gewählt. Katalogformat v1 führt kein Typfeld — die Übereinstimmung "
      + "Produkt ↔ Typ ist NICHT maschinell prüfbar und manuell zu prüfen." },
  { id: "beplankung", label: "Beplankungsplatte", kategorie: "beplankung", modul: 2, gruppe: "Beplankung",
    einheit: null, mass: null, bepreist: false,
    hinweis: "Für die Zuschnittplanung vorgemerkt. Eine Plattenmenge wird derzeit nicht ermittelt, "
      + "darum gibt es dazu keine Kostenzeile — es wird keine Menge und keine m²-Umrechnung erfunden." },
];

/** @param {string} id @returns {{id:string,label:string,kategorie:string,modul:1|2,gruppe:string,mass:any,bepreist:boolean,hinweis?:string}|null} */
export function rolle(id) {
  return ROLLEN.find((r) => r.id === id) || null;
}

/**
 * Beschriftung der VERWENDUNGSROLLE (Zeilenkopf der Auswahl, [P-17]) — benennt die
 * Verwendungsstelle am Bauwerk, nie ein Produkt. Unbekannte Rolle -> die rohe Kennung.
 * @param {string} id
 */
export function rollenLabel(id) {
  const r = rolle(id);
  return r ? r.label : String(id);
}

// --- Kompakte Rollenauswahl (Bedienschicht, DOM-frei · [P-17]) --------------
// Modul 1 und Modul 2 zeigen je Verwendungsrolle EINE Zeile mit einem Mehrfachauswahl-
// Dropdown. Damit Rollen- und Optionsbeschriftung nie derselbe generische Text sind,
// liefert `optionMerkmale` zu jedem Produkt die UNTERSCHEIDENDEN Merkmale (Maße, Gewinde,
// Preisbasis, Kennung). Die Zeichenketten sind hier zentral und damit testbar.

/**
 * Unterscheidende Merkmale eines Produkts als Klartext (nie leer — im Zweifel die ID).
 * @param {any} p
 */
export function optionMerkmale(p) {
  const t = [];
  const m = massText(p);
  if (m && m !== "–") t.push(m);
  const eh = p && (EINHEIT_LABEL[p.einheit] || p.einheit);
  if (eh) t.push(String(eh));
  const id = p && p.id != null ? String(p.id) : "";
  if (id) t.push(id);
  return t.join(" · ");
}

/**
 * Optionen EINER Rolle: ausschliesslich katalogseitig zur Rolle passende Produkte
 * (fremde Kategorien werden nicht angeboten), in Katalogreihenfolge.
 * @param {any} katalog @param {string} rolleId @param {string[]} [gewaehlt]
 * @returns {Array<{id:string,name:string,merkmale:string,gewaehlt:boolean,hinweis:string|null}>}
 */
export function rollenOptionen(katalog, rolleId, gewaehlt = []) {
  const r = rolle(rolleId);
  if (!r || !katalog || !Array.isArray(katalog.produkte)) return [];
  const gew = new Set((gewaehlt || []).map(String));
  return katalog.produkte
    .filter((p) => p.kategorie === r.kategorie && !produktGesperrt(rolleId, p))
    .map((p) => ({
      id: String(p.id),
      name: String(p.bezeichnung || "").trim() || String(p.id),
      merkmale: optionMerkmale(p),
      gewaehlt: gew.has(String(p.id)),
      hinweis: p.hinweis || null,
    }));
}

/**
 * Zusammenfassung des geschlossenen Steuerelements ([P-17]): keine Auswahl /
 * EIN Produkt (mit Namen) / n Produkte.
 * @param {Array<{name:string,gewaehlt:boolean}>} optionen
 */
export function auswahlZusammenfassung(optionen) {
  const gew = (optionen || []).filter((o) => o.gewaehlt);
  if (!gew.length) return "keine Auswahl";
  if (gew.length === 1) return "1 Produkt: " + gew[0].name;
  return gew.length + " Produkte";
}

/**
 * Mass, unter dem ein Produkt einer Rolle als Laenge gefuehrt wird: das erste belegte Feld aus
 * `rolle.mass.felder` (beim Bodenblech `breite_mm` = Rastermass, [A-10]). Sonst `null`.
 * @param {string} rolleId @param {any} p
 */
function _rollenLaenge(rolleId, p) {
  const r = rolle(rolleId), felder = (r && r.mass && r.mass.felder) || [];
  for (const f of felder) { const v = +(p && p[f]); if (Number.isFinite(v) && v > 0) return v; }
  return null;
}

/**
 * Ist ein Produkt fuer diese Rolle VORERST GESPERRT? Bodenbleche ([A-10], Felix Bauroth
 * 08.12.2026): zulaessig sind nur die Laengen aus `BLECH_LAENGEN_ZULAESSIG` (Rechenkern). Die
 * uebrigen Laengen der Reihe (1125/1000/875/750/500) bleiben im Katalog, werden aber in
 * Modul 1 und im Sammel-Editor nicht angeboten und nicht vorbelegt; eine alte Auswahl wirkt
 * beim Rechnen nicht (der Kern filtert). Andere Rollen sind nie gesperrt.
 * @param {string} rolleId @param {any} p
 */
export function produktGesperrt(rolleId, p) {
  if (rolleId !== "blech_boden") return false;
  const l = _rollenLaenge(rolleId, p);
  return l != null && !blechLaengeZulaessig(l);
}

/**
 * [A-10] Produkt-IDs des zulaessigen Bodenblech-Satzes in diesem Katalog: je zulaessiger Laenge
 * (`BLECH_LAENGEN_ZULAESSIG`) das Produkt aus der Standardauswahl des Katalogs, sonst das erste
 * nicht gesperrte Bodenblech dieser Laenge. Laengen ohne Produkt fehlen einfach.
 * @param {any} katalog @returns {string[]}
 */
export function bodenblechSatzIds(katalog) {
  const r = rolle("blech_boden");
  if (!r || !katalog || !Array.isArray(katalog.produkte)) return [];
  const kand = katalog.produkte.filter((p) => p.kategorie === r.kategorie && !produktGesperrt(r.id, p));
  const vorschlag = new Set(produktrollenVorschlag(katalog).blech_boden || []);
  const out = [];
  for (const l of BLECH_LAENGEN_ZULAESSIG) {
    const mit = kand.filter((p) => _rollenLaenge(r.id, p) === l);
    const p = mit.find((x) => vorschlag.has(String(x.id))) || mit[0];
    if (p) out.push(String(p.id));
  }
  return out;
}

/**
 * [A-10] Gespeicherte Bodenblech-Auswahl bereinigen (Felix Bauroth 08.12.2026): enthaelt sie ein
 * vorerst GESPERRTES Produkt (1125/1000/875/750/500 mm), gilt die GANZE Auswahl als veraltet und
 * wird durch den zulaessigen Satz ersetzt (`bodenblechSatzIds`) — nicht nur gefiltert, sonst
 * bliebe z. B. nur 625 uebrig. Eine Auswahl nur aus zulaessigen Produkten bleibt unveraendert
 * (`null`), ebenso ohne Katalog oder wenn der Katalog keinen Satz hergibt.
 * @param {any} katalog @param {string[]} ids @returns {string[]|null} neue Auswahl oder null
 */
export function bodenblechAuswahlBereinigt(katalog, ids) {
  if (!katalog || !Array.isArray(ids) || !ids.length) return null;
  const veraltet = ids.some((id) => { const p = produkt(katalog, id); return !!p && produktGesperrt("blech_boden", p); });
  if (!veraltet) return null;
  const satz = bodenblechSatzIds(katalog);
  return satz.length ? satz : null;
}

/** Wird diese Rolle zur Auswahl angeboten? (Default ja, [P-18]). @param {any} r */
function _waehlbar(r) { return !!r && r.waehlbar !== false; }

/**
 * Alle WAEHLBAREN Rollen eines Moduls, in Anzeigereihenfolge. Nicht waehlbare Rollen
 * ([P-18]: Sonderzuschnitte) sind hier bewusst nicht enthalten — sie haben kein
 * Auswahl-Steuerelement, ihre Stuecklistenposition bleibt davon unberuehrt.
 * @param {1|2} modul
 */
export function rollenVonModul(modul) {
  return ROLLEN.filter((r) => r.modul === modul && _waehlbar(r));
}

/**
 * Ist die Rolle an einer Wand mit dieser Stossfugendichtung relevant (T10)? Rollen mit Feld
 * `abdichtung` (Varianten `dicht_einschiebling`/`dicht_vlies`, Altbestand `dicht_stk`/`dicht`)
 * gelten nur fuer GENAU diesen Wert; alle anderen Rollen immer. Reine Anzeigeentscheidung —
 * gespeicherte Auswahlen bleiben unberuehrt.
 * @param {{abdichtung?:string}|null} r @param {string} abdichtung kanonischer Wert (`normAbdichtung`)
 */
export function rolleFuerAbdichtung(r, abdichtung) {
  return !!r && (!r.abdichtung || r.abdichtung === abdichtung);
}

/** Gruppennamen eines Moduls in Anzeigereihenfolge (ohne Doppelte). @param {1|2} modul */
export function rollenGruppen(modul) {
  const out = [];
  for (const r of rollenVonModul(modul)) if (!out.includes(r.gruppe)) out.push(r.gruppe);
  return out;
}

/** Leerer Produkt-Block eines Moduls (`eingaben.planung.produkte` / `eingaben.aufbau.produkte`). */
export function leereProdukte() {
  return { quelle: null, rollen: {} };
}

/** Produkt-IDs einer Rolle aus einem Produkt-Block lesen (normalisiert, nie null). */
export function rollenIds(block, rolleId) {
  const l = block && block.rollen ? block.rollen[rolleId] : null;
  if (!Array.isArray(l)) return [];
  return [...new Set(l.filter((x) => x != null && String(x) !== "").map(String))];
}

/**
 * Alle Produkt-Blöcke eines Eingaben-Modells auf eine Rollen->IDs-Karte zusammenziehen.
 * Modul 1 und Modul 2 besitzen disjunkte Rollen, es kann also nichts kollidieren; eine
 * Rolle im falschen Block wird ignoriert (nur der Eigentümer zählt).
 * @param {any} eingaben
 */
export function produktRollen(eingaben) {
  const e = eingaben || {};
  const bloecke = { 1: (e.planung && e.planung.produkte) || null, 2: (e.aufbau && e.aufbau.produkte) || null };
  /** @type {Record<string,string[]>} */
  const out = {};
  for (const r of ROLLEN) {
    const ids = rollenIds(bloecke[r.modul], r.id);
    if (ids.length) out[r.id] = ids;
  }
  return out;
}

/**
 * Ausgewählte, im Katalog auflösbare Produkte einer Rolle — die programmgesteuerte
 * Schnittstelle für die nachgelagerte Zuschnitt-/Beschaffungsplanung. Liefert die
 * vollständigen Produkte (inkl. Maße) OHNE Preisentscheidung.
 * @param {any} eingaben @param {any} katalog @param {string} rolleId
 * @returns {{rolle:string,ids:string[],produkte:any[],fehlend:string[]}}
 */
export function produkteZuRolle(eingaben, katalog, rolleId) {
  const ids = produktRollen(eingaben)[rolleId] || [];
  const produkte = [], fehlend = [];
  for (const id of ids) {
    const p = produkt(katalog, id);
    if (p) produkte.push(p); else fehlend.push(id);
  }
  return { rolle: rolleId, ids, produkte, fehlend };
}

// --- Standardauswahl aus dem Katalog ([P-18]) ------------------------------
// Der Katalog darf sagen, WELCHE Verwendungsstelle ein Produkt im Regelfall ausfuehrt:
// jedes Produkt kann ein optionales Feld `rollen: [rolleId, …]` tragen. Das ist keine
// Heuristik und keine Namensaehnlichkeit, sondern eine ausdrueckliche Angabe des
// Katalogpflegers — und sie ist beim Validieren an Kategorie und Waehlbarkeit gebunden.
//
// Daraus baut `produktrollenVorschlag` die Standardauswahl. Sie wird NUR fuer LEERE Rollen
// verwendet (storage.vorbelegeProduktrollen) und danach wie jede andere Auswahl gespeichert
// und angezeigt — es gibt also keinen unsichtbaren zweiten Auswahlpfad. Wer etwas anderes
// will, waehlt es in Modul 1/2 um; die Vorbelegung ueberschreibt das nie.

/**
 * Standardauswahl eines Katalogs: Rolle -> Produkt-IDs (Katalogreihenfolge, ohne Doppelte).
 * Beruecksichtigt nur waehlbare Rollen und nur kategoriegerechte Produkte.
 * @param {any} katalog @returns {Record<string,string[]>}
 */
export function produktrollenVorschlag(katalog) {
  /** @type {Record<string,string[]>} */
  const out = {};
  for (const p of ((katalog && katalog.produkte) || [])) {
    if (!Array.isArray(p.rollen)) continue;
    for (const rid of p.rollen) {
      const r = rolle(String(rid));
      if (!r || !_waehlbar(r) || r.kategorie !== p.kategorie) continue;
      if (produktGesperrt(r.id, p)) continue;               // [A-10] vorerst nicht waehlbar
      const id = String(p.id);
      if (!out[r.id]) out[r.id] = [];
      if (!out[r.id].includes(id)) out[r.id].push(id);
    }
  }
  return out;
}

/** Rollen, die im Katalog gar keine Standardauswahl haben (Modul 0 meldet sie). @param {any} katalog */
export function rollenOhneVorschlag(katalog) {
  const v = produktrollenVorschlag(katalog);
  // T10: Rollen nur fuer Altbestand (`altbestand: true`, z. B. `dicht_stk`) fehlen in neuen
  // Fassungen absichtlich — sie sind keine Luecke des Katalogs.
  return ROLLEN.filter((r) => _waehlbar(r) && !r.altbestand && !(v[r.id] || []).length).map((r) => r.id);
}

// --- Produktspezifikation der Wand ([Z-1]) ---------------------------------
// Ein ausgewaehltes Katalogprodukt ist die ALLEINIGE Quelle seiner Produktspezifikation.
// Diese Schicht liest sie aus dem Katalog und ist damit die einzige Stelle, aus der Modul 1
// (Gewindestangen-Standardlaengen) und Modul 2 (Latten-Querschnitt/Standardlaengen) ihre
// Masse beziehen. Ohne Auswahl bleibt `quelle: "fallback"` und `laengen_mm` LEER — dann
// (und nur dann) darf der Aufrufer seinen kompatiblen Altwert verwenden ([Z-1]).
// Widersprueche werden GEMELDET, nie still aufgeloest ([P-6]/[P-9]).

/** Ein Maßfeld aller aufloesbaren Produkte einer Rolle (ohne Doppelte, absteigend). */
function _masse(produkte, feld) {
  const v = produkte.map((p) => +p[feld]).filter((x) => Number.isFinite(x) && x > 0);
  return [...new Set(v)].sort((a, b) => b - a);
}

/**
 * Standardlaengen einer Rolle aus der wandbezogenen Auswahl ([Z-1]).
 * @param {any} eingaben @param {any} katalog @param {string} rolleId
 * @returns {{laengen_mm:number[],produkte:any[],fehlend:string[],ids:string[],quelle:"katalog"|"fallback"}}
 */
export function standardLaengen(eingaben, katalog, rolleId) {
  const auf = produkteZuRolle(eingaben, katalog, rolleId);
  const laengen = _masse(auf.produkte, "laenge_mm");
  return { laengen_mm: laengen, produkte: auf.produkte, fehlend: auf.fehlend, ids: auf.ids,
           quelle: laengen.length ? "katalog" : "fallback" };
}

/**
 * Standardlaengen der Gewindestangen DES KATALOGS (absteigend, ohne Doppelte) — die
 * Rangfolge der Stangenfarben ([D-4], `stangenFarbFolge` in `sembla-montage.js`).
 *
 * Bewusst KATALOGWEIT und nicht aus der Auswahl einer Wand: dieselbe Laenge bekommt so in
 * jeder Wand des Projekts dieselbe Farbe, und eine neue Standardlaenge im Katalog waechst
 * ohne Codeaenderung mit. Gezaehlt werden die Produkte der Kategorie der Rolle `rod_std`
 * mit gueltiger `laenge_mm`, AUSSER solchen, die ausdruecklich nur eine andere Rolle
 * benennen (z. B. das Reststueck mit `rollen: ["rod_rest"]`, [P-18]).
 * @param {any} katalog @returns {number[]}
 */
export function stangenKatalogLaengen(katalog) {
  const r = rolle("rod_std");
  if (!r || !katalog || !Array.isArray(katalog.produkte)) return [];
  const p = katalog.produkte.filter((x) => x && x.kategorie === r.kategorie
    && (!Array.isArray(x.rollen) || x.rollen.map(String).includes("rod_std")));
  return _masse(p, "laenge_mm");
}

/**
 * Vollstaendige Produktspezifikation der aktiven Wand ([Z-1]) — die einzige Abbildung
 * Auswahl -> maßgebende Produktmaße. `konflikte` benennt widersprüchliche Angaben
 * (z. B. zwei Lattenprodukte mit unterschiedlicher Breite); es wird nichts geraten.
 * @param {any} eingaben @param {any} katalog
 */
export function produktSpezifikation(eingaben, katalog) {
  const rod = standardLaengen(eingaben, katalog, "rod_std");
  const rodRest = standardLaengen(eingaben, katalog, "rod_rest");
  const latte = standardLaengen(eingaben, katalog, "latte");
  const breiten = _masse(latte.produkte, "breite_mm");
  const dicken = _masse(latte.produkte, "dicke_mm");
  const konflikte = [];
  if (breiten.length > 1) {
    konflikte.push({ rolle: "latte", feld: "breite_mm", werte: breiten,
      text: "Die gewählten Lattenprodukte haben unterschiedliche Querschnittsbreiten ("
        + breiten.map((x) => x + " mm").join(", ") + "). Der Querschnitt bleibt offen, "
        + "bis genau eine Breite gewählt ist — es wird keine Breite geraten." });
  }
  if (dicken.length > 1) {
    konflikte.push({ rolle: "latte", feld: "dicke_mm", werte: dicken,
      text: "Die gewählten Lattenprodukte haben unterschiedliche Querschnittsdicken ("
        + dicken.map((x) => x + " mm").join(", ") + ")." });
  }
  // [Z-6]: Das Reststueck fuehrt GENAU EIN Produkt. Sind mehrere gewaehlt, bleibt `rest_mm`
  // bewusst null (Konflikt) — es wird keines bevorzugt und keine Laenge geraten.
  if (rodRest.laengen_mm.length > 1) {
    konflikte.push({ rolle: "rod_rest", feld: "laenge_mm", werte: rodRest.laengen_mm,
      text: "Für das Reststück am oberen Wandabschluss sind mehrere Produkte gewählt ("
        + rodRest.laengen_mm.map((x) => x + " mm").join(", ") + "). Es wird genau eines "
        + "eingebaut — die Länge bleibt offen, bis die Auswahl eindeutig ist." });
  }
  return {
    // [P-18]: Es gibt kein Ausgangsprodukt fuer Sonderzuschnitte mehr — woraus geschnitten
    // wird, entscheidet der Einkauf, nicht die Planung. Daher auch keine `sonder_*`-Angaben.
    rod: { ...rod,
           rest_mm: rodRest.laengen_mm.length === 1 ? rodRest.laengen_mm[0] : null,
           rest_ids: rodRest.ids },
    latte: { ...latte,
             breite_mm: breiten.length === 1 ? breiten[0] : null,
             dicke_mm: dicken.length === 1 ? dicken[0] : null },
    konflikte,
  };
}

// --- Preisauflösung ([P-14]) ----------------------------------------------

/** Einheit der Stücklistenposition -> zulaessige Katalog-Preisbasis (KEINE Umrechnung). */
const _EINHEIT_ZU_BASIS = { Stk: "Stk", m: "m", "m²": "m2", m2: "m2" };

/**
 * Maßgebende Wandwerte fuer die Maß-Eingrenzung ([P-14]) — ausschliesslich reale
 * Groessen aus Wandelement und Eingaben, keine Annahmen. Sie entscheiden, welches
 * der ausgewaehlten Produkte einer Rolle ueberhaupt zur Position passt.
 * @param {any} w Wandelement @param {any} [eingaben]
 * @returns {Record<string,number>}
 */
/**
 * #136 Reale Hoehe der oberen Ausgleichslage eines Wandelements — GELESEN, nie gerechnet.
 * Ohne Ausgleichslage (Regelfall, jede reine 200-mm-Wand) gibt es kein Mass: NaN.
 * @param {any} w Wandelement
 */
function _ausgleichHoehe(w) {
  const c = ((w && w.courses) || []).find((x) => x && x.ausgleich === true);
  return (c && +c.hoehe_mm > 0) ? +c.hoehe_mm : NaN;
}

export function preisKontext(w, eingaben = {}, katalog = null) {
  const ww = w || {};
  const ps = ww.prestress || {};
  const grid = +ww.grid_mm > 0 ? +ww.grid_mm : 125;
  const latten = (eingaben && eingaben.aufbau && eingaben.aufbau.latten) || {};
  // [Z-1]: Ist ein Produkt gewaehlt, ist der Katalog die Quelle des maßgebenden Maßes —
  // der Altwert aus den Eingaben wird dann NICHT mehr herangezogen. Positionen mit eigenem
  // `mass_mm` (mehrere Standardlaengen gleichzeitig) haengen ohnehin nicht an diesem Kontext.
  const spec = katalog ? produktSpezifikation(eingaben, katalog) : null;
  const rodKat = spec && spec.rod.laengen_mm.length ? spec.rod.laengen_mm[0] : null;
  const stangeKat = spec && spec.latte.laengen_mm.length ? spec.latte.laengen_mm[0] : null;
  return {
    rod_mm: rodKat != null ? rodKat
      : (+ww.rod_mm > 0 ? +ww.rod_mm : (+ps.rod_mm > 0 ? +ps.rod_mm : 1100)),
    // Reststueck ([Z-6]): maßgebend ist das eindeutig gewaehlte Produkt, ersatzweise der im
    // Wandelement mitgereiste Wert. Ohne beides bleibt der Kontext leer (kein erfundenes Maß).
    rod_rest_mm: (spec && spec.rod.rest_mm != null) ? spec.rod.rest_mm
      : (+ps.rod_rest_mm > 0 ? +ps.rod_rest_mm : NaN),
    blech_mm: +ps.blech_mm > 0 ? +ps.blech_mm : 1000,
    stange_mm: stangeKat != null ? stangeKat : (+latten.stange_cm > 0 ? +latten.stange_cm : 150) * 10,
    stein_i3_mm: grid * 3,
    stein_i2_mm: grid * 2,
    // #136 Massgebend fuer die Kimmsteine ([G-16]) ist die REALE Hoehe der Ausgleichslage.
    // Sie wird aus den Lagenkanten des Wandelements GELESEN (die Lage traegt sie selbst, [G-15])
    // und nirgends nachgerechnet. Hat die Wand keine Ausgleichslage, bleibt der Wert NaN — dann
    // greift die Mass-Eingrenzung nicht, statt ein Mass zu erfinden (wie bei `rod_rest_mm`).
    ausgleich_hoehe_mm: _ausgleichHoehe(ww),
  };
}

/** Klartext je Status (UI + Export verwenden dieselben Texte). */
export const STATUS_TEXT = {
  ok: "zugeordnet",
  kein_katalog: "kein Bauteilkatalog geladen",
  keine_auswahl: "kein Produkt gewählt",
  fehlt: "Produkt fehlt im Katalog",
  kategorie_abweichend: "Produkt gehört zu einer anderen Kategorie",
  einheit_unpassend: "Preisbasis passt nicht zur Positionseinheit",
  mass_abweichend: "kein gewähltes Produkt passt zum maßgebenden Maß",
  mehrdeutig: "mehrdeutig – mehrere Produkte bleiben möglich",
  kombiniert: "mehrere Standardgrößen – werden kombiniert",
  nicht_erforderlich: "Menge 0 – kein Produkt erforderlich",
  nachrichtlich: "nachrichtliche Menge – nicht bepreist",
  ohne_position: "keine Mengenposition – nur vorgemerkt",
  beschaffung: "Bedarf der Baustelle – Zuschnitt/Beschaffung, nicht bepreist",
  zuschnitt: "Zuschnitt aus dem gewählten Produkt auf die Höhe der Ausgleichslage",
};

/**
 * Korrekturrunde 7 (Felix Bauroth 16.12.2026): AUSGANGSPRODUKT eines Sonderzuschnitts, dessen
 * Rolle `zuschnitt_aus` traegt (Kimmstein i3/i2). Kandidaten sind die fuer die Ausgangsrolle
 * gewaehlten Produkte gleicher Kategorie und passender Preisbasis, die HOCH GENUG fuer das
 * Fertigmass sind (`hoehe_mm` >= Fertigmass; ein Produkt ohne Hoehe gilt als passend — es
 * wird nichts ausgeschlossen, was der Katalog nicht ausschliesst). Genau EIN Kandidat ->
 * Produkt; keiner oder mehrere -> `null` mit Grund (es wird keiner bevorzugt, [P-14]).
 * @param {{key:string,rolle?:string,unit:string,mass_mm?:number,fertigmass_mm?:number}} item
 * @param {any} r Rolle der Position @param {Record<string,string[]>} rollenIdsMap
 * @param {any} katalog
 * @returns {{produkt:any|null,grund:string,kandidaten:any[]}}
 */
export function zuschnittProdukt(item, r, rollenIdsMap, katalog) {
  const basis = r && r.zuschnitt_aus ? rolle(r.zuschnitt_aus) : null;
  if (!basis) return { produkt: null, grund: "ohne_position", kandidaten: [] };
  if (!katalog || !Array.isArray(katalog.produkte)) return { produkt: null, grund: "kein_katalog", kandidaten: [] };
  const ids = (rollenIdsMap && rollenIdsMap[basis.id]) || [];
  if (!ids.length) return { produkt: null, grund: "keine_auswahl", kandidaten: [] };
  const eb = _EINHEIT_ZU_BASIS[item.unit];
  const fm = +(item.fertigmass_mm != null ? item.fertigmass_mm : item.mass_mm);
  const kand = [];
  for (const id of ids) {
    const p = produkt(katalog, id);
    if (!p) return { produkt: null, grund: "fehlt", kandidaten: [] };
    if (p.kategorie !== basis.kategorie || p.einheit !== eb) continue;
    const h = +p.hoehe_mm;
    if (Number.isFinite(fm) && fm > 0 && Number.isFinite(h) && h > 0 && h + 1e-9 < fm) continue;
    kand.push(p);
  }
  if (kand.length !== 1) return { produkt: null, grund: kand.length ? "mehrdeutig" : "mass_abweichend", kandidaten: kand };
  return { produkt: kand[0], grund: "ok", kandidaten: kand };
}

/**
 * Preis EINER Stücklistenposition deterministisch auflösen ([P-14]).
 *
 * Reihenfolge: nicht bepreiste Rolle -> Menge 0 -> Katalog -> Auswahl -> Kategorie/
 * Existenz -> Einheit -> Maß -> Eindeutigkeit. Es wird NIE ein erster Kandidat, ein
 * Mittelwert, ein Ersatzprodukt oder ein Nullpreis gewaehlt; bleibt etwas offen, gibt es
 * keinen Preis, sondern einen benannten Status.
 *
 * @param {{key:string,rolle?:string,unit:string,menge:number,nachrichtlich?:boolean}} item
 *   Stücklistenposition; `rolle` nur, wenn sie vom `key` abweicht ([P-18])
 * @param {Record<string,string[]>} rollenIdsMap Rolle -> gewaehlte Produkt-IDs
 * @param {any} katalog geladener Katalog oder null
 * @param {Record<string,number>} kontext maßgebende Wandwerte (rod_mm, blech_mm, stange_mm, …)
 * @returns {{status:string,text:string,ep:number|null,produkt:any|null,kandidaten:any[],
 *            fehlend:string[],vorgemerkt:any[],hinweis:string|null,bepreisbar:boolean}}
 */
export function loesePreis(item, rollenIdsMap, katalog, kontext = {}) {
  // Verwendungsrolle = Positionsschluessel ([P-13]); eine Position, die dasselbe Produkt an
  // einer zweiten Einbaustelle fuehrt (Kopplungsmutter Fuß, [P-18]), nennt sie in `rolle`.
  const rk = item.rolle || item.key;
  const r = rolle(rk);
  const res = { status: "ok", text: "", ep: null, produkt: null, kandidaten: [], fehlend: [],
                vorgemerkt: [], hinweis: (r && r.hinweis) || null, bepreisbar: true };
  const fertig = (status) => { res.status = status; res.text = STATUS_TEXT[status] || status; return res; };

  // 0) Korrekturrunde 7 (Felix Bauroth 16.12.2026): Sonderzuschnitt AUS einem gewaehlten
  //    Produkt (Kimmstein, `zuschnitt_aus`). Eindeutig aufloesbar -> Produkt und Preis des
  //    Ausgangsprodukts; sonst weiter unten der bisherige unbepreiste Beschaffungsbedarf.
  if (r && r.zuschnitt_aus && !item.nachrichtlich && +item.menge > 0) {
    const z = zuschnittProdukt(item, r, rollenIdsMap, katalog);
    if (z.produkt) {
      res.produkt = z.produkt; res.ep = +z.produkt.preis; res.kandidaten = [z.produkt];
      return fertig("ok");
    }
  }

  // 1) Rollen ohne Kostenzeile (nachrichtliche Menge / keine Mengenposition)
  if (item.nachrichtlich || (r && !r.bepreist)) {
    res.bepreisbar = false;
    return fertig(item.nachrichtlich ? "nachrichtlich" : ((r && r.status_frei) || "ohne_position"));
  }
  if (!r) { res.bepreisbar = false; return fertig("ohne_position"); }

  // 2) Menge 0 braucht kein Produkt (z. B. Spannblech oben bei oberem Anschluss „Spannplatte")
  if (!(+item.menge > 0)) { res.bepreisbar = false; return fertig("nicht_erforderlich"); }

  const ids = (rollenIdsMap && rollenIdsMap[rk]) || [];
  if (!katalog || !Array.isArray(katalog.produkte)) return fertig("kein_katalog");
  if (!ids.length) return fertig("keine_auswahl");

  // 3) Referenzen aufloesen — unauflösbare oder kategoriefremde Referenzen werden gemeldet
  //    und nie still uebergangen: die Position bleibt dann unbepreist (kein Teil-Preis aus
  //    dem Rest der Auswahl, denn die Datengrundlage ist unvollstaendig).
  const kand = [], fremd = [];
  for (const id of ids) {
    const p = produkt(katalog, id);
    if (!p) { res.fehlend.push(id); continue; }
    if (p.kategorie !== r.kategorie) { fremd.push(p); continue; }
    kand.push(p);
  }
  res.kandidaten = kand.concat(fremd);
  if (res.fehlend.length) return fertig("fehlt");
  if (fremd.length) return fertig("kategorie_abweichend");

  // 4) Preisbasis muss zur Positionseinheit passen — ohne jede Umrechnung
  const basis = _EINHEIT_ZU_BASIS[item.unit];
  const passend = kand.filter((p) => p.einheit === basis);
  if (!passend.length) return fertig("einheit_unpassend");

  // 5) Maß-Diskriminator, nur wenn die Rolle einen hat UND der Wandwert bekannt ist.
  //    `item.mass_mm` hat Vorrang vor dem Wandkontext: bei kombinierten Standardgrößen
  //    ([Z-2]) traegt JEDE Position ihr eigenes maßgebendes Maß, sodass sie wieder auf
  //    genau ein Produkt trifft. Ohne eigenes Maß gilt weiterhin der Wandkontext.
  let eng = passend;
  const kv = (item.mass_mm != null && +item.mass_mm > 0) ? +item.mass_mm
    : (r.mass ? +kontext[r.mass.kontext] : NaN);
  if (r.mass && Number.isFinite(kv) && kv > 0) {
    eng = passend.filter((p) => r.mass.felder.some((f) => Number.isFinite(+p[f]) && Math.abs(+p[f] - kv) < 1e-6));
    if (!eng.length) return fertig("mass_abweichend");
    res.vorgemerkt = passend.filter((p) => !eng.includes(p));
  }

  // 6) Eindeutigkeit — mehrere Kandidaten bleiben mehrdeutig, es wird keiner bevorzugt
  if (eng.length > 1) { res.kandidaten = eng; return fertig("mehrdeutig"); }
  res.produkt = eng[0];
  res.ep = +eng[0].preis;
  res.kandidaten = eng;
  return fertig("ok");
}

/**
 * Auswahlstatus EINER Rolle fuer die waehlende Oberflaeche (Modul 1/2) — damit
 * Mehrdeutigkeit dort sichtbar wird und nicht erst in Modul 4 ([P-14]).
 * Geprueft wird mit einer gedachten Menge 1; die echten Mengen bleiben unberuehrt.
 * @param {string} rolleId @param {any} eingaben @param {any} katalog
 * @param {Record<string,number>} [kontext]
 */
export function rollenStatus(rolleId, eingaben, katalog, kontext = {}) {
  const r = rolle(rolleId);
  const ids = produktRollen(eingaben)[rolleId] || [];
  if (!r) return { rolle: rolleId, ids, status: "ohne_position", text: STATUS_TEXT.ohne_position, produkt: null, kandidaten: [], fehlend: [], vorgemerkt: [], hinweis: null };
  // Rollen ohne Kostenzeile: nur Aufloesbarkeit melden, nie einen Preisstatus erfinden.
  if (!r.bepreist) {
    // Nicht waehlbare Rollen ([P-18]) haben gar keine Auswahl — dort ist „keine Auswahl" kein
    // Mangel, sondern der Regelfall; gemeldet wird ihr eigener Status_frei-Klartext.
    if (!_waehlbar(r)) {
      const s = r.status_frei || "ohne_position";
      return { rolle: rolleId, ids: [], status: s, text: STATUS_TEXT[s] || s, produkt: null,
               kandidaten: [], fehlend: [], vorgemerkt: [], hinweis: r.hinweis || null };
    }
    const auf = produkteZuRolle(eingaben, katalog, rolleId);
    const status = !ids.length ? "keine_auswahl"
      : (!katalog ? "kein_katalog" : (auf.fehlend.length ? "fehlt" : (rolleId === "dicht" ? "nachrichtlich" : "ohne_position")));
    return { rolle: rolleId, ids, status, text: STATUS_TEXT[status], produkt: null,
             kandidaten: auf.produkte, fehlend: auf.fehlend, vorgemerkt: [], hinweis: r.hinweis || null };
  }
  const res = loesePreis({ key: rolleId, unit: r.einheit || "Stk", menge: 1 }, { [rolleId]: ids }, katalog, kontext);
  // Korrekturrunde 7: Ausgangsrolle eines Sonderzuschnitts (Kimmstein). Passt die Hoehe des
  // gewaehlten Kimmsteins nicht exakt zur Ausgleichslage, ist das KEIN Konflikt, sondern der
  // Regelfall: der Stein wird aus ihm zugeschnitten. Gemeldet wird dann „zuschnitt“ mit Produkt.
  if (res.status === "mass_abweichend") {
    const sonder = ROLLEN.find((x) => x.zuschnitt_aus === rolleId);
    const z = sonder ? zuschnittProdukt({ key: sonder.id, unit: r.einheit || "Stk",
      fertigmass_mm: +kontext[r.mass.kontext] }, sonder, { [rolleId]: ids }, katalog) : null;
    if (z && z.produkt) {
      return { rolle: rolleId, ids, status: "zuschnitt", text: STATUS_TEXT.zuschnitt,
               produkt: z.produkt, kandidaten: z.kandidaten, fehlend: [], vorgemerkt: [],
               hinweis: r.hinweis || null };
    }
  }
  // [Z-2]: Mehrere ausgewaehlte Standardgroessen sind bei Rollen mit Maß-Diskriminator der
  // REGELFALL — sie werden kombiniert und je Groesse getrennt bepreist (Position traegt ihr
  // eigenes `mass_mm`). Das ist KEINE Mehrdeutigkeit und auch kein „nur vorgemerkt". Echt
  // mehrdeutig bleibt nur, wenn zwei Produkte DASSELBE maßgebende Maß tragen; harte
  // Zuordnungsfehler behalten in jedem Fall Vorrang.
  // Nur `kombinierbar`-Rollen (Gewindestange, Latte) verbrauchen mehrere Standardgroessen
  // gleichzeitig. Bei Stein/Blech gibt es genau EIN maßgebendes Wandmaß — dort bleibt ein
  // abweichendes Produkt weiterhin „vorgemerkt" bzw. maßfremd.
  const HART = ["kein_katalog", "keine_auswahl", "fehlt", "kategorie_abweichend", "einheit_unpassend"];
  let status = res.status, produkt = res.produkt, kandidaten = res.kandidaten;
  let vorgemerkt = res.vorgemerkt, laengen = [];
  // `einzeln`-Rollen (Reststueck, [Z-6]) fuehren GENAU EIN Produkt: mehrere Auswahlen sind
  // echt mehrdeutig, weil nicht entscheidbar ist, welches den oberen Abschluss ausfuehrt.
  // Das steht VOR der Maß-Eingrenzung — sonst wuerde der Wandkontext (der seinerseits aus der
  // Auswahl stammt) die Mehrdeutigkeit stillschweigend aufloesen.
  if (r.einzeln && !HART.includes(status)) {
    const auf = produkteZuRolle(eingaben, katalog, rolleId);
    if (auf.produkte.length > 1) {
      return { rolle: rolleId, ids, status: "mehrdeutig", text: STATUS_TEXT.mehrdeutig,
               produkt: null, kandidaten: auf.produkte, fehlend: auf.fehlend, vorgemerkt: [],
               hinweis: r.hinweis || null,
               laengen_mm: _masse(auf.produkte, "laenge_mm") };
    }
    if (auf.produkte.length === 1) {
      // Eindeutig gewaehlt: das Maß dieses Produkts IST der maßgebende Wert der Rolle —
      // eine Maß-Eingrenzung gegen den Kontext waere hier zirkulaer.
      return { rolle: rolleId, ids, status: "ok", text: STATUS_TEXT.ok, produkt: auf.produkte[0],
               kandidaten: auf.produkte, fehlend: auf.fehlend, vorgemerkt: [],
               hinweis: r.hinweis || null, laengen_mm: _masse(auf.produkte, "laenge_mm") };
    }
  }
  if (r.mass && r.kombinierbar && !HART.includes(status)) {
    const auf = produkteZuRolle(eingaben, katalog, rolleId);
    // Je maßgebendem Maß eine Gruppe: zwei Produkte mit DEMSELBEN Maß bleiben echt
    // mehrdeutig (dann ist nicht entscheidbar, welches diese Groesse ausfuehrt); mehrere
    // VERSCHIEDENE Maße sind der Regelfall der Kombination ([Z-2]).
    const grp = new Map();
    for (const p of auf.produkte) {
      const v = r.mass.felder.map((f) => +p[f]).find((x) => Number.isFinite(x) && x > 0);
      const key = v != null ? String(v) : "?";
      if (!grp.has(key)) grp.set(key, []);
      grp.get(key).push(p);
    }
    laengen = [...grp.keys()].filter((k) => k !== "?").map(Number).sort((a, b) => b - a);
    const doppelt = [...grp.values()].filter((l) => l.length > 1);
    if (doppelt.length) {
      status = "mehrdeutig"; produkt = null; kandidaten = doppelt.flat(); vorgemerkt = [];
    } else if (grp.size > 1) { status = "kombiniert"; vorgemerkt = []; }
  }
  return { rolle: rolleId, ids, status, text: STATUS_TEXT[status] || res.text, produkt,
           kandidaten, fehlend: res.fehlend, vorgemerkt,
           hinweis: res.hinweis, laengen_mm: laengen };
}

// --- Projektauswahl (Altbestand, unwirksam — [P-15]) ----------------------
// `eingaben.katalog.auswahl` stammt aus dem abgeloesten zentralen Auswahlweg in Modul 0.
// Die Funktionen darunter bleiben als reine LESE-/MELDEPFADE erhalten: der Altbestand
// wird nie neu geschrieben, nie als Filter angewendet und nie in Verwendungsrollen
// uebersetzt (eine Kategorie->Rolle-Uebersetzung waere mehrdeutig).

/** Auswahl-Objekt auf Kategorie->ID-Listen normalisieren (rein, ohne Aufloesung). */
export function normAuswahl(auswahl) {
  const out = {};
  for (const [kat, ids] of Object.entries(auswahl || {})) {
    if (!Array.isArray(ids)) continue;
    const l = [...new Set(ids.filter((x) => x != null && String(x) !== "").map(String))];
    if (l.length) out[kat] = l;
  }
  return out;
}

/** Anzahl referenzierter Produkte einer Auswahl. */
export function anzahlAuswahl(auswahl) {
  return Object.values(normAuswahl(auswahl)).reduce((a, l) => a + l.length, 0);
}

/**
 * Projektauswahl gegen den geladenen Katalog pruefen. Unaufloesbare Referenzen
 * werden GEMELDET, nicht bereinigt und nicht ersetzt — es gibt hier bewusst
 * keinen Ersatzprodukt-/Nullpreis-Pfad.
 * @param {any} katalog geladener Katalog oder null
 * @param {any} auswahl `eingaben.katalog.auswahl`
 * @returns {{warnungen:Array<{typ:string,kategorie?:string,id?:string,text:string}>,anzahl:number,ok:boolean}}
 */
export function pruefeAuswahl(katalog, auswahl) {
  const a = normAuswahl(auswahl);
  const anzahl = anzahlAuswahl(a);
  /** @type {Array<{typ:string,kategorie?:string,id?:string,text:string}>} */
  const warnungen = [];
  if (!katalog || !Array.isArray(katalog.produkte)) {
    if (anzahl > 0) {
      warnungen.push({
        typ: "kein_katalog",
        text: `Dieses Projekt referenziert ${anzahl} Produkt(e), es ist aber kein Bauteilkatalog geladen. `
          + "Katalog importieren — die Referenzen werden nicht ersetzt und nicht entfernt.",
      });
    }
    return { warnungen, anzahl, ok: warnungen.length === 0 };
  }
  for (const [kat, ids] of Object.entries(a)) {
    if (!kategorie(kat)) {
      warnungen.push({ typ: "unbekannte_kategorie", kategorie: kat,
        text: `Unbekannte Kategorie „${kat}“ in der Projektauswahl (${ids.length} Referenz(en)).` });
      continue;
    }
    for (const id of ids) {
      const p = produkt(katalog, id);
      if (!p) {
        warnungen.push({ typ: "fehlt", kategorie: kat, id,
          text: `Produkt „${id}“ (${kategorieLabel(kat)}) fehlt im geladenen Katalog — gelöscht oder anderer Katalog.` });
      } else if (p.kategorie !== kat) {
        warnungen.push({ typ: "kategorie_abweichend", kategorie: kat, id,
          text: `Produkt „${id}“ ist im Katalog als ${kategorieLabel(p.kategorie)} geführt, `
            + `im Projekt aber unter ${kategorieLabel(kat)} ausgewählt.` });
      }
    }
  }
  return { warnungen, anzahl, ok: warnungen.length === 0 };
}
