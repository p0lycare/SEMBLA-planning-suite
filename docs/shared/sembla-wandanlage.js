// @ts-check
/**
 * SEMBLA — Neuanlage einer Wand: der EINE Weg von der Produktwahl zum gespeicherten
 * Wandelement (Issues #15/#62).
 *
 * Das Problem, das diese Datei loest: beide Anlageorte (Modul 0 und der Layout-Editor)
 * haben das Wandelement mit `buildWall()` gerechnet und gespeichert, BEVOR die
 * Verwendungsrollen aus dem Katalog vorbelegt waren. Der Core kannte damit keine
 * Standardlaenge, setzte seinen Altstand-Fallback (1100 mm) und schrieb ihn als
 * `rod_mm`, `prestress.rod_lengths_mm` und als reale `segments[].stuecke` fest. Zeichnung
 * (Modul 7) und Baustellenstueckliste (Modul 4) lasen danach korrekt ein bereits falsches
 * JSON; erst eine Aenderung in Modul 1 rechnete es neu.
 *
 * Die Reihenfolge ist deshalb der Kern dieser Datei:
 *   1. Produktrollen aus dem Katalog bestimmen ([P-18]) — noch ohne Speicher,
 *   2. daraus die Vorspann-Vorgaben bilden ([Z-1]/[Z-6]),
 *   3. das Wandelement damit rechnen,
 *   4. Wandelement UND Rollenauswahl in GENAU EINEM `store.speichere()` festschreiben.
 * Es gibt damit keinen Zwischenstand, der je mit dem Altstand-Fallback im Speicher stand
 * oder gemeldet wurde — auch nicht kurzzeitig.
 *
 * Fachlich neu ist nichts: [Z-1] (Standardlaengen nur aus dem Katalog), [Z-2] (Kombination)
 * und [Z-6] (Reststueck am oberen Wandabschluss) gelten unveraendert; die Abbildung
 * Auswahl -> Produktmasse ist dieselbe wie in Modul 1 (`KAT.produktSpezifikation`).
 *
 * Rein/DOM-frei. Der Speicher wird als Abhaengigkeit HEREINGEREICHT (`store`), damit diese
 * Datei nicht an `localStorage` haengt und die Aufruffolge in Tests pruefbar bleibt.
 */

import { buildWall, Opening, ROD_OVERHANG, GRID, CHAMBER_OFFSET, einlegeblechVorgabe, wandLagenKanten } from "./sembla-core.js";
import { pruefeGeschoss, ursprungPunkt, geteilteSpannpunkte } from "./sembla-constraints.js";
import { findeWand } from "./sembla-projektmappe.js";
import { produktSpezifikation, produktrollenVorschlag, produkteZuRolle, rollenVonModul, rolle, produktMassWert,
         produkt, rollenIds } from "./sembla-katalog.js";

/** Verwendungsrollen gehoeren Modul 1 (`planung`) oder Modul 2 (`aufbau`) — sonst nichts. */
const TEIL = { 1: "planung", 2: "aufbau" };

/**
 * Standardauswahl einer NEUEN Wand aus dem Katalog ([P-18]) — als fertiger
 * `eingaben`-Patch, noch ohne jeden Schreibvorgang.
 *
 * Weil die Wand neu ist, sind alle Rollen leer: es kann keine Nutzerentscheidung
 * ueberschrieben werden, und der Patch ist damit dasselbe Ergebnis, das
 * `store.vorbelegeProduktrollen()` an einem frisch angelegten Element liefert — nur eben
 * VOR dem Speichern verfuegbar.
 *
 * @param {any} katalog aktiver Bauteilkatalog oder null/undefined ([L-12])
 * @returns {{patch:any, gesetzt:Record<string,string[]>, offen:string[]}}
 */
export function produktrollenPatch(katalog) {
  const gesetzt = {}, offen = [];
  /** @type {any} */ const patch = {};
  if (!katalog) return { patch, gesetzt, offen };
  const vorschlag = produktrollenVorschlag(katalog);
  const quelle = { name: katalog.name, version: katalog.version };
  for (const r of [...rollenVonModul(1), ...rollenVonModul(2)]) {
    const ids = vorschlag[r.id] || [];
    if (!ids.length) { offen.push(r.id); continue; }
    const teil = TEIL[r.modul];
    if (!patch[teil]) patch[teil] = { produkte: { quelle, rollen: {} } };
    patch[teil].produkte.rollen[r.id] = ids.slice();
    gesetzt[r.id] = ids.slice();
  }
  return { patch, gesetzt, offen };
}

/**
 * Vorspann-Vorgaben aus der wandbezogenen Produktwahl ([Z-1]/[Z-6]).
 *
 * `rod_lengths_mm` wird IMMER gesetzt — auch leer. Genau das ist die Aussage „keine
 * Standardlaenge gewaehlt"; der Core erfindet dann keine (kein 1100-mm-Fallback) und meldet
 * den offenen Zuschnitt sichtbar. Ohne Katalog gilt dasselbe: gemeldet, nicht geraten.
 *
 * @param {any} eingaben `eingaben` der Wand (Quelle von `planung.produkte`, [P-13])
 * @param {any} katalog aktiver Bauteilkatalog oder null/undefined ([L-12])
 * @param {number} [ueberstandMm] Ueberstand des Reststuecks ([Z-6]): ueber einer Spannplatte
 *        ab Oberkante Spannmutter ([Z-8]), unter einem Spannblech oben ab Wandoberkante
 * @returns {{rod_lengths_mm:number[],rod_rest_mm:number,rod_overhang_mm:number,
 *            quelle:"katalog"|"keine_auswahl"|"kein_katalog"}}
 */
export function vorspannVorgaben(eingaben, katalog, ueberstandMm = ROD_OVERHANG) {
  const ue = (ueberstandMm != null && +ueberstandMm >= 0) ? +ueberstandMm : ROD_OVERHANG;
  if (!katalog) return { rod_lengths_mm: [], rod_rest_mm: 0, rod_overhang_mm: ue, quelle: "kein_katalog" };
  const spez = produktSpezifikation(eingaben || {}, katalog);
  const laengen = spez.rod.laengen_mm.slice();
  // [Z-6]: genau EIN Reststueckprodukt ergibt eine Laenge; mehrere sind ein Konflikt und
  // lassen sie bewusst offen (`rest_mm === null`) — es wird keines bevorzugt.
  const rest = (spez.rod.rest_mm != null) ? spez.rod.rest_mm : 0;
  return { rod_lengths_mm: laengen, rod_rest_mm: rest, rod_overhang_mm: ue,
           quelle: laengen.length ? "katalog" : "keine_auswahl" };
}

/**
 * Das Wandelement einer Neuanlage rechnen — ohne jeden Speicherzugriff.
 * Getrennt aufrufbar, damit die Rechnung pruefbar ist, ohne dass irgendetwas geschrieben wird.
 *
 * @param {{name:string,laenge_mm:number,hoehe_mm:number,wandtyp:string}} v
 * @param {any} eingaben Rollenauswahl dieser Wand (Ergebnis von `produktrollenPatch`)
 * @param {any} katalog aktiver Bauteilkatalog oder null
 * @returns {{wandelement:any, vorgaben:ReturnType<typeof vorspannVorgaben>}}
 */
export function wandelementNeu(v, eingaben, katalog) {
  const vorgaben = vorspannVorgaben(eingaben, katalog);
  // Dazu die Ausweisungsmasse (2026-10-07): ohne sie stand die neue Wand ohne
  // Schrauben-, Mutter- und Blechmasse im Speicher, und jede Ausgabe, die den gespeicherten
  // Stand zeigt, zeichnete Symbole, wo Modul 1 masstaeblich zeichnet. Rechenwirkung hat davon
  // seit 07.12.2026 allein die Spannmutterhoehe ([Z-8]: sie geht ueber der Spannplatte in den
  // Stangenbedarf ein). ⚠ Fussoffset und Plattendicke (#92) reisen hier weiterhin NICHT mit —
  // der volle Satz entsteht erst mit der ersten Neurechnung (`wandelementAktualisiert`,
  // Modul 1, Sammel-Editor); bis dahin weicht der gespeicherte Bedarf um deren Differenz ab.
  const we = buildWall(v.name, v.laenge_mm, v.hoehe_mm, [], null,
    { ...ausweisungsMasse(eingaben, katalog, "spannplatte"), ...vorgaben });
  // Der Wandtyp haengt nicht am Core und wird ausschliesslich bei der Anlage gewaehlt.
  we.wandtyp = v.wandtyp;
  return { wandelement: we, vorgaben };
}

/**
 * Neue Wand anlegen — der gemeinsame Pfad beider Anlageorte (Modul 0 und Layout-Editor).
 *
 * Geschrieben wird GENAU EINMAL, und zwar der fertige Stand: Wandelement samt
 * katalogbasiertem Zuschnitt und die Rollenauswahl in einem Zug. Ein Zwischenstand mit dem
 * Altstand-Fallback des Cores entsteht dabei nicht — weder im Speicher noch in einer Meldung.
 *
 * Wer einen Katalog nachladen will (Modul 0 tut das), muss das VOR diesem Aufruf tun; sonst
 * entstuende die Wand ohne Produktbezug.
 *
 * @param {any} store Speicherschicht (`storage.js`)
 * @param {{name:string,laenge_mm:number,hoehe_mm:number,wandtyp?:string}} v
 * @returns {{id:string, wandelement:any, gesetzt:Record<string,string[]>, offen:string[],
 *            vorgaben:ReturnType<typeof vorspannVorgaben>}}
 */
export function legeWandAn(store, v) {
  const katalog = store.holeKatalog();
  const rollen = produktrollenPatch(katalog);
  const { wandelement, vorgaben } = wandelementNeu(
    { name: v.name, laenge_mm: v.laenge_mm, hoehe_mm: v.hoehe_mm,
      wandtyp: store.normWandtyp(v.wandtyp) }, rollen.patch, katalog);
  // Der EINE Schreibvorgang: Wandelement und Rollenauswahl zusammen ([P-13]/[P-18]).
  const id = store.speichere(v.name, wandelement, undefined, rollen.patch);
  return { id, wandelement, gesetzt: rollen.gesetzt, offen: rollen.offen, vorgaben };
}

/**
 * Kurzer, nutzersichtbarer Zustandstext zum Zuschnitt der neu angelegten Wand.
 * Er benennt, was gilt — und erfindet nie eine Laenge ([Z-1]/[Z-6]).
 * @param {ReturnType<typeof vorspannVorgaben>|null} vorgaben
 */
export function vorspannText(vorgaben) {
  if (!vorgaben) return "";
  if (vorgaben.quelle === "kein_katalog")
    return "ohne Bauteilkatalog kein Gewindestangen-Zuschnitt — er bleibt offen ([Z-1])";
  if (!vorgaben.rod_lengths_mm.length)
    return "keine Gewindestangen-Standardlänge gewählt — der Zuschnitt bleibt offen ([Z-1])";
  const l = vorgaben.rod_lengths_mm.map((x) => x + " mm").join(" · ");
  return "Gewindestangen aus dem Katalog: " + l
    + (vorgaben.rod_rest_mm ? ` · Reststück ${vorgaben.rod_rest_mm} mm ([Z-6])`
                            : " · kein Reststück gewählt ([Z-6])");
}

// ---------------------------------------------------------------------------
//  Bestehende Wand auf den aktuellen Stand rechnen (Issue #120)
// ---------------------------------------------------------------------------
/*
 * Das Problem, das dieser Abschnitt loest: die realen Bauteilmasse einer Wand entstehen
 * erst, wenn ihr Wandelement ueber den Engine-Pfad NEU GERECHNET wird — heute nur in
 * Modul 1 („Auslegen"/jede Aenderung) und im Sammel-Editor des Geschosseditors. Eine
 * reine Ausgabe wie Modul 7 las bis dahin ein Wandelement, dessen Zerlegung so alt ist
 * wie der letzte Schreibvorgang; nach einem Sammel-Edit stand dort der neue Stand, nach
 * einem Altstand der Fallback des Cores.
 *
 * `wandelementAktualisiert()` ist der gemeinsame LESENDE Weg dorthin: aus dem
 * gespeicherten Wandelement, der Produktauswahl der Wand ([P-13]) und dem zugeordneten
 * Katalog ([L-12]) entsteht ein frisch gerechnetes Wandelement — OHNE jeden
 * Speicherzugriff und ohne jeden Schreibvorgang. Wer es zeichnet, zeichnet damit den
 * Stand, den Modul 1 mit „Auslegen" liefern wuerde; gespeichert bleibt, was gespeichert
 * war ([P-1]: Modul 1 bleibt einziger Schreibweg der Wandplanung).
 *
 * Die fruehere GRENZE dieses Pakets (#120) — nur die Gewindestangen-Eingaenge wurden neu
 * gebildet, alles Uebrige aus dem gespeicherten Element durchgereicht — ist mit #130
 * GESCHLOSSEN (der dort benannte „Vorschlag C"): `vorspannEingaenge()` liegt jetzt als
 * gemeinsamer Baustein in dieser Datei (s. o.), und die Neurechnung legt den VOLLEN Satz
 * aus der aktuellen Produktauswahl ueber den gespeicherten `prestress`-Block — Vorratssatz
 * der Bodenblechlaengen ([A-10]), Einbaulagen (#92) und die Ausweisungsmasse aus #97.
 * Erst damit wirkt ein Fassungswechsel des Katalogs ([L-12]) auf die Darstellung ALLER
 * lesenden Ausgaben, ohne dass jede Wand einzeln neu ausgelegt werden muss; eine Wand aus
 * der Zeit vor #97 bekommt ihre Masse hier nach. Ein Mass, das sich aus der Auswahl nicht
 * eindeutig ergibt, laesst sein Feld weg — dann gilt der gespeicherte Wert, erfunden wird
 * nichts ([P-9]).
 */

// --- Vorspann-Eingänge aus der Produktauswahl (#111/#117, hierher mit #130) ----------
// Die Verwendungsstellen, deren Auswahl den Vorspann-Eingangssatz einer Wand bildet.
// RECHENWIRKSAM sind: Standardlaengen und Reststueck der Gewindestange ([Z-1]/[Z-6]), der
// Vorratssatz der Bodenblechlaengen ([A-10]) und die beiden Einbaulagen des Spannsystems
// (#92) sowie seit 07.12.2026 die Einbauhoehe der Spannmutter ([Z-8]: Ueberstand ab Oberkante
// Spannmutter). Reine AUSWEISUNGSMASSE ohne Rechenbeitrag sind daneben die Blechdicken ([A-1])
// sowie die Schluesselweite der Kopplungsmutter, die Schluesselweite der Spannmutter,
// Einbauhoehe samt Schluesselweite der Einlegeblech-Mutter, die Breite der Spannplatte und die
// Schluesselweite der Sechskantschraube Fuss (#97) sowie die Breite des Einlegeblechs — sie stehen in derselben Tabelle,
// weil sie dieselbe Bahn nehmen: aus der Produktauswahl der Wand ins Wandelement, damit
// die Ausgaben sie zeichnen koennen, ohne den Katalog zu lesen ([D-1]).
//
// Bis #130 lag diese Tabelle im Geschosseditor (Sammel-Editor, #111/#117) und der
// Read-only-Frischpfad unten kannte sie nicht — der dort dokumentierte „Vorschlag C zu
// #120". Seit #130 liegt sie HIER als der eine gemeinsame Baustein: der Sammel-Editor
// delegiert, und `wandelementAktualisiert()` legt denselben Satz ueber den gespeicherten
// `prestress`-Block. ⚠ Nachziehpunkt [P-6]: die `einbauMass()`-Familie in Modul 1
// (`wandplanung.html`) bildet dieselben Werte noch einmal fuer ihre Statusmeldungen
// (keine_auswahl/mehrdeutig je Rolle); die Zahlen sind satzgleich, die Zusammenfuehrung
// bleibt offen.
//
// Jede Stelle laesst ihr Feld WEG, wenn die Auswahl keinen eindeutigen Wert hergibt —
// dann bleibt der gespeicherte Eingang stehen, erfunden wird nie einer ([P-9]).
/** @type {Record<string, (eing:any, kat:any, topConn?:string)=>Record<string, any>>} */
export const ROLLE_RECHNUNG = {
  rod_std: (eing, kat) => {
    // #117 Eine LEERE Auswahl setzt das Feld NICHT: ein leeres Feld wuerde einen
    // gespeicherten Satz LOESCHEN statt ihn stehen zu lassen ([P-9]) — Modul 1 laesst es
    // aus demselben Grund weg (`vorgaben()`: `rodL.length ? … : {}`), und der Core nutzt
    // dann seinen dokumentierten Altstand-Fallback.
    const l = vorspannVorgaben(eing, kat).rod_lengths_mm;
    return l.length ? { rod_lengths_mm: l.slice() } : {};
  },
  // [Z-6] Das Reststueck folgt Modul 1 SATZWEISE: liegt kein eindeutiges Reststueckprodukt
  // vor, ist `0` die kanonische Aussage „kein Reststueck gewaehlt" (`vorspannVorgaben`) und
  // keine erfundene Laenge — der offene obere Abschluss steht sichtbar in
  // `validation.zuschnitt_konflikte`.
  rod_rest: (eing, kat) => ({ rod_rest_mm: vorspannVorgaben(eing, kat).rod_rest_mm }),
  blech_boden: (eing, kat) => {
    const l = rollenMasse(eing, kat, "blech_boden");
    const d = rollenMass(eing, kat, "blech_boden", "dicke_mm");
    // [A-1] Die Blechdicke ist ein reines AUSWEISUNGSMASS (keine Rechnung, s. [A-19]) und
    // reist mit derselben Rolle mit; fehlt sie, entsteht das Feld nicht und die Ausgaben
    // benennen die Luecke, statt eine Zahl zu erfinden.
    return { ...(l.length ? { blech_lengths_mm: l } : {}), ...(d != null ? { blech_dicke_mm: d } : {}) };
  },
  blech_kopf: (eing, kat, topConn) => {
    if (topConn !== "blech") return {};                 // ohne Spannblech oben gibt es keine Dicke
    const d = rollenMass(eing, kat, "blech_kopf", "dicke_mm");
    return d != null ? { kopfblech_dicke_mm: d } : {};
  },
  kupplung: (eing, kat) => {
    const h = rollenMass(eing, kat, "kupplung", "hoehe_mm");
    // #97 Die Schluesselweite reist mit DERSELBEN Rolle mit — ein reines AUSWEISUNGSMASS,
    // das die Ausgaben brauchen, um die Mutter masstaeblich zu zeichnen ([D-1]).
    const sw = rollenMass(eing, kat, "kupplung", "sw_mm");
    return { ...(h != null ? { rod_fuss_offset_mm: h / 2 } : {}),
             ...(sw != null ? { kupplung_sw_mm: sw } : {}) };
  },
  // #97 Die beiden Masse der Spannplatte tragen VERSCHIEDENE Vorbehalte, deshalb steht der
  // Ausstieg an der DICKE und nicht an der Rolle: die Dicke ist ein Rechenwert am OBEREN
  // Anker (der Core wendet `rod_kopf_zuschlag_mm` nur bei `ankerOben === "spannplatte"` an)
  // und entfaellt bei Spannblech oben; die Breite ist ein reines Bauteilmass und entsteht auch
  // dann — Spannplatten treten nach `ankerUnten`/`ankerOben` auch an Bruestung und Sturz
  // auf, und Modul 1 prueft fuer die Breite ebenfalls keinen oberen Anschluss.
  spannplatte: (eing, kat, topConn) => {
    const d = topConn === "blech"                       // bei Spannblech oben gibt es keine Platte
      ? null : rollenMass(eing, kat, "spannplatte", "dicke_mm");
    const b = rollenMass(eing, kat, "spannplatte", "breite_mm");
    return { ...(d != null ? { rod_kopf_zuschlag_mm: d } : {}),
             ...(b != null ? { spannplatte_b_mm: b } : {}) };
  },
  // #97 Einbauhoehe und Schluesselweite der SPANNMUTTER — beide FUER SICH: ein Produkt mit
  // gepflegter Hoehe, aber ohne Schluesselweite liefert genau ein Feld. Die Schluesselweite
  // ist ein reines Ausweisungsmass; die HOEHE rechnet seit 07.12.2026 mit ([Z-8]): der Core
  // schlaegt sie ueber einer Spannplatte dem Stangenbedarf zu (Gate `ankerOben`, wie bei
  // `rod_kopf_zuschlag_mm`). Bewusst OHNE `topConn`-Bedingung: Modul 1 prueft hier den oberen
  // Anschluss nicht, die Mutter wird auch unter einem Spannblech oben gezeichnet, und das Gate
  // sitzt im Core.
  spannmutter: (eing, kat) => {
    const h = rollenMass(eing, kat, "spannmutter", "hoehe_mm");
    const sw = rollenMass(eing, kat, "spannmutter", "sw_mm");
    return { ...(h != null ? { spannmutter_h_mm: h } : {}),
             ...(sw != null ? { spannmutter_sw_mm: sw } : {}) };
  },
  // #97 Einbauhoehe und Schluesselweite der MUTTER DES EINLEGEBLECHS ([A-16]) — dasselbe
  // Muster und derselbe Baustein; abgeleitet wird nichts aus Gewinde oder Norm.
  zp_mutter: (eing, kat) => {
    const h = rollenMass(eing, kat, "zp_mutter", "hoehe_mm");
    const sw = rollenMass(eing, kat, "zp_mutter", "sw_mm");
    return { ...(h != null ? { zp_mutter_h_mm: h } : {}),
             ...(sw != null ? { zp_mutter_sw_mm: sw } : {}) };
  },
  // BREITE des EINLEGEBLECHS in Wandrichtung ([A-14]) — reines Ausweisungsmass ohne
  // Rechenbeitrag, damit die Ausgaben das Blech masstaeblich zeichnen ([D-1]). Gelesen wird
  // `breite_mm` (Mass in Wandrichtung, dieselbe Konvention wie beim Ausgleichsblech); ohne
  // eindeutiges Mass entsteht das Feld nicht und die Zeichnung bleibt beim Symbolmass.
  einlegeblech: (eing, kat) => {
    const b = rollenMass(eing, kat, "einlegeblech", "breite_mm");
    return b != null ? { einlegeblech_b_mm: b } : {};
  },
  // #97 Schluesselweite der SECHSKANTSCHRAUBE FUSS ([A-19]) und — seit dem 2026-10-07 — ihr
  // SCHAFTDURCHMESSER als Nenndurchmesser des gepflegten Gewindes (Pseudofeld `gewinde_d_mm`,
  // „M10" → 10). Beide reine Ausweisungsmasse fuer die masstaebliche Zeichnung ([D-4]), beide
  // fuer sich. Die KOPFHOEHE reist nicht mit: sie ist das feste Normmass `SPANN_MM.kopf_h_mm`.
  senkkopf: (eing, kat) => {
    const sw = rollenMass(eing, kat, "senkkopf", "sw_mm");
    const d = rollenMass(eing, kat, "senkkopf", "gewinde_d_mm");
    return { ...(sw != null ? { senkkopf_sw_mm: sw } : {}),
             ...(d != null ? { senkkopf_d_mm: d } : {}) };
  },
};

/**
 * #136 Kataloghoehen der KIMMSTEINE einer Wand ([G-16]) — je Steintyp die realen
 * Steinhoehen der fuer die Rollen `ausgl_i2`/`ausgl_i3` gewaehlten Produkte.
 *
 * Bewusst KEIN Eintrag in `ROLLE_RECHNUNG`: die Kimmsteine gehoeren nicht in den
 * Vorspannblock (`prestress`), sondern sind — wie das Aktivierungs-Flag der Ausgleichslage —
 * ein Merkmal der Wand selbst. Gereicht wird deshalb ein eigenes Eingangsfeld
 * (`vorg.ausgleich_stein_hoehen_mm`), und zwar NUR MASSE: Produktkennungen, Preise und
 * Bezeichnungen bleiben ausserhalb des Rechenkerns.
 *
 * MEHRERE gewaehlte Hoehen sind kein Konflikt, sondern ein Vorrat (wie die Standardlaengen
 * nach [Z-2]): der Core nimmt die, die zur Resthoehe EXAKT passt. Ohne Katalog oder ohne
 * Auswahl bleiben die Listen leer — dann passt keine Hoehe, und die benoetigten Steine sind
 * Sonderzuschnitte ([G-17]). Erfunden wird keine Hoehe ([P-9]).
 *
 * @param {any} eing `eingaben` der Wand @param {any} kat zugeordneter Katalog oder null
 * @returns {{i2:number[],i3:number[]}}
 */
export function ausgleichSteinHoehen(eing, kat) {
  const hoehen = (rolleId) => {
    if (!kat) return [];
    const p = produkteZuRolle(eing || {}, kat, rolleId).produkte;
    return [...new Set(p.map((x) => +x.hoehe_mm).filter((n) => Number.isFinite(n) && n > 0))]
      .sort((a, b) => a - b);
  };
  return { i2: hoehen("ausgl_i2"), i3: hoehen("ausgl_i3") };
}

/**
 * Die abgeleiteten Vorspann-Eingaenge EINER Wand — vollstaendig aus ihrer Produktauswahl
 * (#117). Gebildet wird der Satz fuer ALLE Stellen aus `ROLLE_RECHNUNG`: genau das tut
 * `vorgaben()` in Modul 1 bei jeder Auslegung. Ein Mass, das sich aus der Auswahl nicht
 * eindeutig ergibt, laesst sein Feld WEG — dann bleibt der Eingang stehen, den das
 * gespeicherte Wandelement mitbringt, und es wird keines erfunden ([P-9]).
 *
 * Ohne wirksamen Bauteilkatalog ([L-12]) wird GAR NICHTS abgeleitet (`null`): eine
 * Ableitung aus einem fehlenden Katalog waere keine Aussage, sondern eine Loeschung.
 *
 * @param {any} eing `eingaben` der Wand
 * @param {any} kat zugeordneter Bauteilkatalog oder null
 * @param {string} [topConn] oberer Anschluss dieser Wand ('blech'|'spannplatte')
 * @returns {Record<string, any>|null}
 */
export function vorspannEingaenge(eing, kat, topConn) {
  if (!kat) return null;
  const pp = {};
  for (const fn of Object.values(ROLLE_RECHNUNG)) Object.assign(pp, fn(eing, kat, topConn));
  return pp;
}

/**
 * Die AUSWEISUNGSMASSE des Vorspann-Eingangssatzes — Felder, die der Core durchreicht, damit
 * die Ausgaben die Bauteile masstaeblich zeichnen ([D-1]/[D-9]). Bewusst NICHT dabei sind die
 * Rechenwerte (Standardlaengen, Reststueck, Bodenblech-Vorratssatz, `rod_fuss_offset_mm`,
 * `rod_kopf_zuschlag_mm`): sie veraendern die Zerlegung und duerfen nur zusammen mit einer
 * Neurechnung gesetzt werden.
 *
 * ⚠ `spannmutter_h_mm` ist seit 07.12.2026 BEIDES ([Z-8]): Zeichenmass der Mutter und
 * Summand im Stangenbedarf. Es bleibt in dieser Liste, damit der Rueckfall „Produkt fehlt“
 * die Mutter weiter masstaeblich zeichnet (dort wird NICHT neu gerechnet — die gespeicherte
 * Zerlegung bleibt stehen). In `wandelementNeu()` geht es dagegen in die Rechnung ein.
 */
export const AUSWEISUNGS_FELDER = Object.freeze([
  "blech_dicke_mm", "kopfblech_dicke_mm", "kupplung_sw_mm",
  "spannmutter_h_mm", "spannmutter_sw_mm", "spannplatte_b_mm",
  "zp_mutter_h_mm", "zp_mutter_sw_mm", "senkkopf_sw_mm", "senkkopf_d_mm",
  "einlegeblech_b_mm",
]);

/**
 * Die Ausweisungsmasse einer Wand aus ihrer Produktauswahl — der Teil von
 * `vorspannEingaenge()`, der OHNE Neurechnung ueber ein Wandelement gelegt werden darf.
 *
 * Gebraucht an zwei Stellen, an denen bis dahin ein Wandelement OHNE diese Masse gezeichnet
 * wurde, waehrend Modul 1 sie fuer dieselbe Wand hatte (Auftrag 2026-10-07, Schraube und
 * Muttern in Modul 7 als Symbol, in Modul 1 masstaeblich):
 *  - `wandelementNeu()`: die im Geschosseditor gezeichnete Wand wurde ohne sie gespeichert;
 *  - `wandelementAktualisiert()` im Rueckfall „Produkt fehlt": gezeigt wird der gespeicherte
 *    Stand — Modul 1 dagegen leitet jedes Mass aus den AUFLOESBAREN Produkten ab.
 * Ein Mass, das sich nicht eindeutig ergibt, fehlt im Ergebnis ([P-9]).
 *
 * @param {any} eing `eingaben` der Wand
 * @param {any} kat zugeordneter Bauteilkatalog oder null
 * @param {string} [topConn] oberer Anschluss ('blech'|'spannplatte')
 * @returns {Record<string, number>}
 */
export function ausweisungsMasse(eing, kat, topConn) {
  const alle = vorspannEingaenge(eing || {}, kat, topConn);
  /** @type {Record<string, number>} */ const out = {};
  if (!alle) return out;
  for (const f of AUSWEISUNGS_FELDER) if (alle[f] != null) out[f] = alle[f];
  return out;
}

/**
 * Ein Massfeld der gewaehlten Produkte einer Rolle: GENAU EIN Wert, sonst `null`.
 * Mehrere verschiedene Masse heissen „bleibt offen" — es wird keines bevorzugt und
 * keines gemittelt ([P-9]).
 */
function rollenMass(eing, kat, rolleId, feld) {
  if (!kat) return null;
  const auf = produkteZuRolle(eing, kat, rolleId);
  const v = [...new Set(auf.produkte.map((p) => produktMassWert(p, feld)).filter((n) => Number.isFinite(n) && n > 0))];
  return v.length === 1 ? v[0] : null;
}

/**
 * Der Vorratssatz der massgebenden Masse einer Rolle (Bodenblech, [A-10]). Massgebend ist
 * dasselbe Feld, nach dem `loesePreis`/`rollenStatus` die Position ihrem Produkt
 * zuordnen: das erste belegte aus `rolle(...).mass.felder` — GELESEN, nicht wiederholt.
 * Sortiert und gefiltert wird im Core (`normBlechLaengen`), hier wird nichts gerundet.
 */
function rollenMasse(eing, kat, rolleId) {
  if (!kat) return [];
  const r = rolle(rolleId), felder = (r && r.mass && r.mass.felder) || [];
  const p = produkteZuRolle(eing, kat, rolleId).produkte;
  const v = p.map((x) => felder.map((f) => +x[f]).find((n) => Number.isFinite(n) && n > 0))
             .filter((n) => Number.isFinite(n) && n > 0);
  return [...new Set(v)];
}

/** Verkehrslast und Teilsicherheitsbeiwert einer Neurechnung.
 *
 * Sie sind KEIN gespeichertes Datum der Wand: Modul 1 haelt sie nur in seinen Feldern
 * `#qk`/`#gammaQ` und stellt sie beim Laden eines Elements auch nicht wieder her — es
 * rechnet nach jedem Seitenaufruf mit genau diesen Vorgaben. Jede Neurechnung benutzt
 * deshalb dieselben Werte; jeder andere waere ein erfundener Ersatz. Wertgleich zu
 * dem frueheren `LAST_VORGABE` in `geschossplan.html` (seit 07.12.2026 nutzt der Editor diesen) — exportiert, damit es genau
 * EINEN Wert gibt und keinen dritten inline gesetzten. */
export const LAST_VORGABE = { qk_area: 1.00, gammaQ: 1.50 };

/** Gruende, aus denen NICHT neu gerechnet wird — benannt, nie stillschweigend. */
export const STAND_GRUND = {
  // Bewusst EIN Wortlaut fuer alle drei Lagen aus `katalogStatus` (nicht zugeordnet,
  // zugeordnet aber nicht gespeichert, kein Projekt): behauptet wird nur, was in jeder
  // von ihnen zutrifft — es gibt keinen wirksamen Katalog.
  kein_katalog: "Kein wirksamer Bauteilkatalog — gezeigt wird der gespeicherte Stand. "
    + "Zuordnung im Projektplaner ([L-12]).",
  produkt_fehlt: "Ein gewähltes Produkt steht nicht im zugeordneten Bauteilkatalog — "
    + "gezeigt wird der gespeicherte Stand. Auswahl in Modul 1 reparieren ([L-12]).",
};

/**
 * Gewaehlte Produkt-Kennungen der Wand, die der Katalog nicht kennt ([P-13]).
 * Aufgeloest wird ausschliesslich ueber `produkteZuRolle` — dieselbe eine Stelle, an der
 * eine Kennung zu einem Produkt wird; eine zweite Aufloesungslogik entsteht nicht.
 *
 * T10 (Felix Bauroth 13.12.2026): Mit `wandelement` zaehlen die Rollen der Stossfugendichtung
 * nur, wenn sie zu DIESER Wand gehoeren (Rollenfeld `abdichtung` == `wandelement.abdichtung`, Altwert als 8 mm).
 * Eine alte Auswahl fuer `dicht_stk` an einer Wand ohne Dichtung (Vorbelegung aus v1…v6) haelt
 * nach dem Umstieg auf v7 sonst den Frischpfad an, obwohl die Wand das Produkt gar nicht
 * verbaut. Die Referenz selbst bleibt stehen und wird weiter von `referenzPruefung` benannt.
 *
 * @param {any} eingaben `eingaben` der Wand
 * @param {any} katalog zugeordneter Bauteilkatalog
 * @param {any} [wandelement] Wand, deren Stossfugendichtung die Dichtungsrollen eingrenzt
 * @returns {Array<{rolle:string, ids:string[]}>} leer = alles aufloesbar
 */
export function fehlendeProdukte(eingaben, katalog, wandelement) {
  if (!katalog) return [];
  const out = [];
  // Altwert „abgedichtet“ gilt als 8 mm (Felix 21.12.2026), wie `normAbdichtung` (storage.js;
  // nicht importiert, weil storage.js ueber sembla-katalog.js diese Datei laedt).
  const abd0 = wandelement ? wandelement.abdichtung : undefined;
  const abd = abd0 === "abgedichtet" ? "einschiebling_8" : abd0;
  for (const r of rollenVonModul(1)) {
    if (wandelement && r.abdichtung && r.abdichtung !== abd) continue;
    const auf = produkteZuRolle(eingaben || {}, katalog, r.id);
    if (auf.fehlend.length) out.push({ rolle: r.id, ids: auf.fehlend.slice() });
  }
  return out;
}

/**
 * Ein GESPEICHERTES Wandelement auf den Stand seiner Produktauswahl rechnen (#120).
 *
 * Rein und DOM-/speicherfrei: herein kommen Wandelement, `eingaben` und Katalog, heraus
 * geht ein NEUES Wandelement — das hereingereichte wird nicht angefasst. Gerechnet wird
 * ausschliesslich ueber den vorhandenen Engine-Pfad, es entsteht keine zweite
 * Zerlegungslogik.
 *
 * Uebernommen werden aus dem gespeicherten Element: Name, Laenge, Hoehe, Oeffnungen,
 * Seiten, Staffelungen, Verzahnungsbereiche ([G-10]) und der vollstaendige
 * `prestress`-Block — und damit auch die manuellen Spannachsen ([V-9]), die
 * Zwischenspannpunkte ([A-17]), die Ausgleichspunkte ([A-24]) und der Deckenanschluss
 * ([A-27]). Die drei Merkmale ohne Core-Bezug (`wandtyp`, `abdichtung`, `brandklasse`)
 * werden nach der Rechnung unveraendert MITGEFUEHRT — ohne diese Zeilen setzte jede
 * Neurechnung eine gewaehlte Windsituation, Abdichtung oder F30 still zurueck, weil
 * `buildWall()` das Wandelement neu erzeugt.
 *
 * Der Rechenmodus folgt dem gespeicherten Element: liegt eine Vorspannkraft vor, wird sie
 * NACHGEWIESEN (`nachweisPruefen`) statt neu optimiert — eine Ausgabe darf die Auslegung
 * einer Wand nicht stillschweigend verschieben. Ohne Kraftvorgabe bleibt die Auslegung
 * (`autoAuslegung`), wie sie der Geschosseditor in derselben Lage auch faehrt.
 *
 * @param {any} wandelement gespeichertes Wandelement (Quelle der Geometrie)
 * @param {any} eingaben `eingaben` der Wand (Quelle von `planung.produkte`, [P-13])
 * @param {any} katalog zugeordneter Bauteilkatalog oder null ([L-12])
 * @param {{autoAuslegung:Function, nachweisPruefen:Function}} engine `sembla-engine.js`
 * @returns {{wandelement:any, aktualisiert:boolean, grund:string|null,
 *            fehlend:Array<{rolle:string,ids:string[]}>,
 *            vorgaben:ReturnType<typeof vorspannVorgaben>|null}}
 */
export function wandelementAktualisiert(wandelement, eingaben, katalog, engine) {
  const we = wandelement;
  const unveraendert = (grund, fehlend) =>
    ({ wandelement: we, aktualisiert: false, grund, fehlend: fehlend || [], vorgaben: null });
  if (!we) return unveraendert(null);
  // Ohne Katalog wird nichts abgeleitet: der gespeicherte Stand gilt, und der Grund steht
  // benannt daneben — es wird keine Laenge und kein Mass erfunden ([Z-1]/[P-9]).
  if (!katalog) return unveraendert("kein_katalog");
  const fehlend = fehlendeProdukte(eingaben, katalog, we);
  if (fehlend.length) {
    // Gezeigt wird der GESPEICHERTE Stand (#120) — aber mit den Ausweisungsmassen der
    // aufloesbaren Produkte (2026-10-07). Modul 1 zeichnet dieselbe Wand in genau dieser Lage
    // mit ihnen (`einbauMass()` je Rolle); ohne diese Zeilen zeichneten Modul 5/7 Schraube,
    // Muttern und Einlegeblech als Symbol, wenn das gespeicherte Element sie nicht fuehrte
    // (z. B. im Geschosseditor gezeichnet). Rechenwerte bleiben unberuehrt, die Zerlegung ist
    // weiter die gespeicherte; geschrieben wird nichts.
    const top = we.prestress && we.prestress.top_connection === "blech" ? "blech" : "spannplatte";
    const masse = ausweisungsMasse(eingaben, katalog, top);
    const r = unveraendert("produkt_fehlt", fehlend);
    if (Object.keys(masse).length)
      r.wandelement = { ...we, prestress: { ...(we.prestress || {}), ...masse } };
    return r;
  }

  const ps = { ...(we.prestress || {}) };
  // #130: ZUERST der volle abgeleitete Eingangssatz aus der aktuellen Produktauswahl —
  // fehlende/nicht eindeutige Felder bleiben die gespeicherten ([P-9]). DANACH der
  // Gewindestangen-Block unten: er behaelt die #120-Semantik (ohne Auswahl faellt
  // `rod_lengths_mm` ganz weg -> dokumentierter Altstand-Fallback des Cores), die
  // `ROLLE_RECHNUNG.rod_std` fuer den Sammel-Editor bewusst nicht hat.
  const abgeleitet = vorspannEingaenge(eingaben, katalog,
    ps.top_connection === "blech" ? "blech" : "spannplatte");
  if (abgeleitet) Object.assign(ps, abgeleitet);
  const vorgaben = vorspannVorgaben(eingaben, katalog, ps.rod_overhang_mm);
  // Die Gewindestangen-Eingaenge werden GENAU SO gebildet wie in `vorgaben()` von Modul 1:
  // der Einzelwert `rod_mm` ist seit [Z-1] kein Eingang mehr (kein Feld, kein Default) und
  // wird deshalb nicht mitgeschleppt; der Vorratssatz reist nur mit, wenn es eine Auswahl
  // gibt. OHNE Auswahl faellt das Feld ganz weg — dann gilt der dokumentierte
  // Altstand-Fallback des Cores, derselbe, den Modul 1 in dieser Lage bekommt. Ein
  // ausdruecklich leeres Feld hiesse dagegen „ausgewertet und nichts gewaehlt" und ergaebe
  // hier eine andere Zerlegung als der Auslegungspfad von Modul 1.
  delete ps.rod_mm;
  if (vorgaben.rod_lengths_mm.length) ps.rod_lengths_mm = vorgaben.rod_lengths_mm.slice();
  else delete ps.rod_lengths_mm;
  ps.rod_rest_mm = vorgaben.rod_rest_mm;
  ps.rod_overhang_mm = vorgaben.rod_overhang_mm;

  const vorg = {
    name: we.name,
    length_mm: we.length_mm,
    height_mm: we.height_mm,
    openings: (we.openings || []).map((o) => new Opening(o.g0, o.g1, o.l0, o.l1, o.art)),
    sides: we.sides || null,
    steps: (we.steps || []).map((s) => ({ ...s })),
    interlocks: (we.interlocks || []).map((i) => ({ ...i })),
    prestress: ps,
    // #136 Die Ausgleichslage ist ein Merkmal der WAND und haengt nicht am Vorspannblock: ohne
    // diese Zeile fiele das Flag bei jeder Neurechnung weg, der Core rechnete wieder mit dem
    // 200-mm-Zwang und wiese dieselbe Wand ab, die gespeichert ist ([G-14]).
    ausgleichslage_aktiv: we.ausgleichslage_aktiv === true,
    // #136 Und aus demselben Grund die Kataloghoehen der Kimmsteine ([G-16]): sie kommen
    // aus der aktuellen Produktauswahl dieser Wand — ein Fassungswechsel ([L-12]) wirkt damit
    // sofort, ohne dass die Wand einzeln neu ausgelegt werden muss.
    ausgleich_stein_hoehen_mm: ausgleichSteinHoehen(eingaben, katalog),
    load: { ...LAST_VORGABE },
    // Materialkennwerte reisen im Nachweis des Elements mit; fehlen sie, gelten die
    // Vorgaben der Engine — geraten wird hier keiner.
    material: (we.verification && we.verification.material) || undefined,
  };
  const erg = (we.prestress && we.prestress.force_kN != null)
    ? engine.nachweisPruefen(vorg) : engine.autoAuslegung(vorg);
  const neu = erg.wandelement;
  neu.wandtyp = we.wandtyp;            // haengt nicht am Core ([P-1])
  neu.abdichtung = we.abdichtung;      // [A-6]/#71: Fachmerkmal der Wand
  neu.brandklasse = we.brandklasse;    // #79: reine Planungskennzeichnung
  // Anschlussfugen je Wandende: reine Planungsangabe, nur mitgefuehrt (nur wenn vorhanden).
  if (we.anschlussfugen != null) neu.anschlussfugen = { ...we.anschlussfugen };
  // [D-11] Anschließendes Bauteil je Wandende: ebenso nur mitgefuehrt (nur wenn vorhanden).
  if (we.anschlussbauteile != null) neu.anschlussbauteile = { ...we.anschlussbauteile };
  // [P-25] Prüfvermerke reisen unverändert mit (nur wenn vorhanden) — damit jeder Leser der
  // frischen Sicht (Geschossplan) sie gegen den frischen Befund halten kann.
  // T102: Nenn-Vorspannung (Planungsangabe fuer die RWA) reist unveraendert mit (nur wenn gesetzt).
  if (we.nennvorspannung_kN != null) neu.nennvorspannung_kN = we.nennvorspannung_kN;
  if (we.pruefvermerke != null) neu.pruefvermerke = we.pruefvermerke;
  return { wandelement: neu, aktualisiert: true, grund: null, fehlend: [], vorgaben };
}

// ---------- Rollenauswahl auf den zugeordneten Katalog umstellen ([L-12.1], Felix 06.12.2026) ----------
// Befund aus einem Kundenprojekt (Standardkatalog v6 zugeordnet): die meisten Waende fuehrten in
// `rod_std` noch die Gewindestangen aus v1–v3 (1000/850). Die Kennungen liessen sich in v6 nicht
// aufloesen, `wandelementAktualisiert` zeigte deshalb den GESPEICHERTEN Stand — und der war mit
// dem Altstand-Fallback des Cores gerechnet (1100 mm: 1100+1100+Sonder aus 1100). Modul 1, 4, 5,
// 7 und das PDF zeigten so eine Stueckelung, die es im Katalog gar nicht gibt.
//
// Regel: Verweist eine Rolle auf Produkte, die im zugeordneten Katalog fehlen, wird ihre Auswahl
// umgestellt — auf ein GLEICHWERTIGES Produkt (gleiche Kategorie, gleiche Masse), wenn es das fuer
// JEDE fehlende Kennung eindeutig gibt, sonst auf die STANDARDAUSWAHL des Katalogs ([P-18], wie
// bei der Neuanlage). Danach wird die Wand ueber den einen Frischpfad neu gerechnet und beides in
// EINEM Schreibvorgang gespeichert. Die Umstellung ist sichtbar (Liste Wand / Rolle / alt -> neu).

/** Massfelder, die ueber Gleichwertigkeit entscheiden — gelesen, nie geraten. */
const GLEICHWERT_FELDER = ["gewinde", "laenge_mm", "breite_mm", "hoehe_mm", "dicke_mm"];

/**
 * Ein gleichwertiges Produkt im Katalog fuer ein FEHLENDES Produkt.
 * Gleichwertig = gleiche Kategorie und in jedem Massfeld derselbe Wert (fehlt ein Feld, muss es
 * auf beiden Seiten fehlen). Ein Produkt, das ausdruecklich nur ANDERE Rollen benennt (z. B. das
 * Reststueck fuer `rod_std`), kommt nicht in Frage. Mehrere Treffer -> der eine, der die Rolle
 * ausdruecklich benennt; sonst gibt es keinen (null) — geraten wird nicht.
 * @param {any} alt das fehlende Produkt (aus einem anderen bekannten Katalog) oder null
 * @param {any} katalog zugeordneter Katalog @param {string} rolleId
 */
export function gleichwertigesProdukt(alt, katalog, rolleId) {
  const r = rolle(rolleId);
  if (!alt || !r || !katalog || !Array.isArray(katalog.produkte)) return null;
  if (alt.kategorie !== r.kategorie) return null;
  const wert = (p, f) => (p[f] == null || p[f] === "") ? null : String(p[f]).trim();
  const treffer = katalog.produkte.filter((p) => p && p.kategorie === r.kategorie
    && (!Array.isArray(p.rollen) || p.rollen.map(String).includes(rolleId))
    && GLEICHWERT_FELDER.every((f) => wert(p, f) === wert(alt, f)));
  if (treffer.length === 1) return treffer[0];
  const ausdruecklich = treffer.filter((p) => Array.isArray(p.rollen));
  return ausdruecklich.length === 1 ? ausdruecklich[0] : null;
}

/**
 * Umstellungsplan EINER Wand — rein, schreibt nichts.
 *
 * Je waehlbarer Rolle (Modul 1 und 2) mit mindestens einer im Katalog fehlenden Kennung:
 *   - `gleichwertig`: jede fehlende Kennung hat ein eindeutiges gleichwertiges Produkt
 *     (das Altprodukt muss dafuer in einem der `altKataloge` stehen) — ersetzt wird nur sie,
 *     aufloesbare Kennungen bleiben;
 *   - `standard`: sonst die Standardauswahl des Katalogs fuer diese Rolle ([P-18]);
 *   - `entfernt`: kennt der Katalog fuer die Rolle keinen Standard, bleiben nur die
 *     aufloesbaren Kennungen (benannt, nichts erfunden).
 *
 * @param {any} eingaben `eingaben` der Wand
 * @param {any} katalog zugeordneter Katalog (null -> kein Plan)
 * @param {any[]} [altKataloge] weitere bekannte Kataloge, um das Altprodukt nachzuschlagen
 * @returns {{patch:any, aenderungen:Array<{rolle:string,modul:number,alt:string[],neu:string[],
 *            fehlend:string[],art:"gleichwertig"|"standard"|"entfernt"}>}}
 */
export function rollenUmstellung(eingaben, katalog, altKataloge = []) {
  /** @type {any} */ const patch = {};
  const aenderungen = [];
  if (!katalog) return { patch, aenderungen };
  const e = eingaben || {};
  const vorschlag = produktrollenVorschlag(katalog);
  const quelle = { name: katalog.name, version: katalog.version };
  const altProdukt = (id) => {
    for (const k of altKataloge || []) { const p = k && k !== katalog ? produkt(k, id) : null; if (p) return p; }
    return null;
  };
  for (const r of [...rollenVonModul(1), ...rollenVonModul(2)]) {
    const teil = TEIL[r.modul];
    const ids = rollenIds(e[teil] && e[teil].produkte, r.id);
    const fehlend = ids.filter((id) => !produkt(katalog, id));
    if (!fehlend.length) continue;
    const ersatz = fehlend.map((id) => gleichwertigesProdukt(altProdukt(id), katalog, r.id));
    let neu, art;
    if (ersatz.every(Boolean)) {
      neu = [...new Set(ids.map((id) => {
        const i = fehlend.indexOf(id);
        return i < 0 ? id : String(ersatz[i].id);
      }))];
      art = "gleichwertig";
    } else if ((vorschlag[r.id] || []).length) {
      neu = vorschlag[r.id].slice();
      art = "standard";
    } else {
      neu = ids.filter((id) => !fehlend.includes(id));
      art = "entfernt";
    }
    if (!patch[teil]) patch[teil] = { produkte: { quelle, rollen: {} } };
    patch[teil].produkte.rollen[r.id] = neu;
    aenderungen.push({ rolle: r.id, modul: r.modul, alt: ids, neu, fehlend, art });
  }
  return { patch, aenderungen };
}

/** Tiefes Zusammenfuehren wie `storage._merge` (Patch gewinnt, Listen ersetzen). */
function _mische(base, patch) {
  if (patch === undefined) return base;
  if (patch === null || typeof patch !== "object" || Array.isArray(patch)) return patch;
  const out = (base && typeof base === "object" && !Array.isArray(base)) ? { ...base } : {};
  for (const k of Object.keys(patch)) out[k] = _mische(out[k], patch[k]);
  return out;
}

/**
 * Die Rollenauswahl aller Waende EINES Projekts auf dessen zugeordneten Katalog umstellen und
 * die betroffenen Waende neu rechnen ([L-12.1]). Der Speicher wird hereingereicht wie bei
 * `legeWandAn` — geschrieben wird je Wand GENAU EINMAL (`store.speichere` mit Wandelement und
 * Eingaben-Patch), und nur Waende, die wirklich eine fehlende Kennung fuehren. Wiederholt
 * aufgerufen ist das ein No-op: aufgerufen wird es deshalb beim Laden der Seiten, beim
 * Katalogwechsel und vor jedem Export.
 *
 * Ohne Projekt gilt der wirksame Katalog fuer das AKTIVE Wandelement allein; ohne Katalog wird
 * nichts umgestellt (es gibt keine Kandidaten, [L-12]).
 *
 * @param {any} store Speicherschicht (`storage.js`)
 * @param {{autoAuslegung:Function, nachweisPruefen:Function}} engine `sembla-engine.js`
 * @param {{projektId?:string|null}} [opts] Default: das aktive Projekt
 * @returns {{status:"ok"|"kein_katalog", katalogName:string|null, katalog:any,
 *            liste:Array<{wandId:string,wandName:string,rolle:string,modul:number,alt:string[],
 *                         neu:string[],fehlend:string[],art:string,neu_gerechnet:boolean}>}}
 */
export function stelleRollenUm(store, engine, opts = {}) {
  const mappe = (opts && opts.projektId != null && opts.projektId !== "")
    ? store.projektMappe(String(opts.projektId)) : store.holeMappe();
  const katalog = mappe ? (mappe.katalog ? store.katalogNachId(mappe.katalog) : null) : store.holeKatalog();
  if (!katalog) return { status: "kein_katalog", katalogName: null, katalog: null, liste: [] };
  let waende = [];
  if (mappe) {
    const st = store.strukturWaende("projekt", String(mappe.projekt.id));
    waende = st ? st.vorhanden.map((w) => String(w.id)) : [];
  } else {
    const a = store.aktivId();
    if (a) waende = [String(a)];
  }
  const alt = store.listeKataloge ? store.listeKataloge() : [];
  const liste = [];
  for (const id of waende) {
    const el = store.holeElement(id);
    if (!el) continue;
    const eing = store.holeEingaben(id);
    const plan = rollenUmstellung(eing, katalog, alt);
    if (!plan.aenderungen.length) continue;
    let we = el.wandelement, neuGerechnet = false;
    if (we) {
      try {
        const r = wandelementAktualisiert(we, _mische(eing, plan.patch), katalog, engine);
        if (r.aktualisiert) { we = r.wandelement; neuGerechnet = true; }
      } catch { /* Rechenfehler: die Auswahl wird trotzdem umgestellt, die Ausgaben rechnen frisch */ }
    }
    if (we) store.speichere(el.name, we, id, plan.patch);
    else for (const [teil, p] of Object.entries(plan.patch)) store.mergeEingaben(teil, p, id);
    for (const a of plan.aenderungen) {
      liste.push({ wandId: id, wandName: String(el.name || id), ...a, neu_gerechnet: neuGerechnet });
    }
  }
  return { status: "ok", katalogName: String(katalog.name || katalog.id || ""), katalog, liste };
}

/**
 * Ein ELEMENTLESER, der jede Wand auf den Stand ihrer Produktauswahl rechnet
 * (Nachtrag zu #120 fuer die AUSGABEN von Modul 0 und Modul 4, gemeldet in #98).
 *
 * Das Problem: `wandelementAktualisiert()` rechnete bislang nur das EINE Blatt von
 * Modul 7 frisch. Jede andere Ausgabe — die Zeichnungs-PDFs des zentralen Exports,
 * Gesamtstueckliste, Einkaufsliste und Baustellenstueckliste — las das gespeicherte
 * Wandelement roh und zeigte damit die Zerlegung des LETZTEN Schreibvorgangs, nicht
 * den Stand, den Modul 1 und Modul 7 zeigen.
 *
 * Dieser Leser ist die eine gemeinsame Antwort: er umhuellt einen bestehenden
 * `holeElement`-Leser und liefert je Wand ein Element, dessen `wandelement` ueber
 * `wandelementAktualisiert()` frisch gerechnet ist — MEMOISIERT je Kennung, damit ein
 * Exportlauf jede Wand genau einmal rechnet. Rein und speicherfrei wie alles hier:
 * geschrieben wird nichts, der gespeicherte Stand bleibt unberuehrt ([P-1]).
 *
 * Wird NICHT neu gerechnet (kein Katalog, fehlendes Produkt, Rechenfehler), gilt der
 * gespeicherte Stand, und der Grund steht BENANNT in `hinweise` — dieselbe Aussage,
 * die Modul 7 in dieser Lage auf der Seite zeigt; die Ausgaben bleiben damit in jedem
 * Fall wertgleich zu Modul 7. Ausdruecklich NICHT fuer Datentransport gedacht:
 * Wanddateien und Projektarchiv ([L-13]) transportieren den GESPEICHERTEN Stand und
 * duerfen diesen Leser nicht benutzen.
 *
 * @param {{holeElement:(id:string)=>any, holeEingaben:(id:string)=>any,
 *          katalog:any, engine:{autoAuslegung:Function, nachweisPruefen:Function}}} p
 * @returns {{holeElement:(id:string)=>any,
 *            hinweise:Array<{id:string, name:string|null, grund:string, text:string}>}}
 */
export function aktualisierteLeser(p) {
  /** @type {Map<string, any>} */
  const cache = new Map();
  // [A-33] Optional die Verortung je Wand (`(id) => {geschoss, wand}|null`): dann traegt jedes
  // gelieferte Element zusaetzlich die geteilten Spannpunkte (lesende Sicht, nichts gespeichert).
  // Die Partnerwaende kommen dabei aus DIESEM Leser (frisch, ohne Sicht) — jede Wand wird weiter
  // genau einmal gerechnet.
  const verortung = typeof p.verortung === "function" ? p.verortung : null;
  /** @type {Map<string, any>} */
  const sichtCache = new Map();
  /** @type {Array<{id:string, name:string|null, grund:string, text:string}>} */
  const hinweise = [];
  const holeElement = (id) => {
    const key = String(id);
    if (cache.has(key)) return cache.get(key);
    let el = null;
    try { el = p.holeElement(key); } catch { el = null; }
    let erg = el;
    if (el && el.wandelement) {
      let eingaben = {};
      try { eingaben = p.holeEingaben(key) || {}; } catch { eingaben = {}; }
      try {
        const r = wandelementAktualisiert(el.wandelement, eingaben, p.katalog, p.engine);
        if (r.aktualisiert) erg = { ...el, wandelement: r.wandelement };
        else if (r.grund) {
          hinweise.push({ id: key, name: el.name || null, grund: r.grund,
            text: STAND_GRUND[r.grund] || r.grund });
        }
      } catch (e) {
        // Eine Rechnung, die scheitert, darf keine Ausgabe verhindern (wie in Modul 7):
        // es gilt der gespeicherte Stand, und der Grund steht benannt — geraten wird nichts.
        hinweise.push({ id: key, name: el.name || null, grund: "fehler",
          text: "Der Stand konnte nicht neu gerechnet werden ("
            + ((e && e.message) || String(e)) + ") — es gilt der gespeicherte Stand." });
      }
    }
    cache.set(key, erg);
    return erg;
  };
  if (!verortung) return { holeElement, hinweise };
  const mitSicht = (id) => {
    const key = String(id);
    if (sichtCache.has(key)) return sichtCache.get(key);
    const el = holeElement(key);
    let erg = el;
    if (el && el.wandelement) {
      let ort = null;
      try { ort = verortung(key); } catch { ort = null; }
      const we = mitGeteiltenSpannpunkten(el.wandelement,
        spannpunktStellen(ort, key, holeElement, el.wandelement));
      if (we !== el.wandelement) erg = { ...el, wandelement: we };
    }
    sichtCache.set(key, erg);
    return erg;
  };
  return { holeElement: mitSicht, hinweise };
}

// ---------- Geteilter Spannpunkt an der Verzahnung ([A-33], Fachentscheid Felix Bauroth 04.11.2026) ----------
// An einer Ecke oder einem T-Anschluss liegt das Verzahnungsfeld in BEIDEN Waenden; eine
// Spannachse dort ist EINE physische Achse durch die Steine beider Waende. Gefuehrt wird sie
// genau einmal — von der Wand, die dort das Bodenblech stellt ([A-32]): „Die Wand, welche das
// Blech fuer den unteren Spannpunkt stellt, listet auch die Elemente der Spannachse auf." Die
// Partnerwand zeigt sie nur angedeutet, ohne Stuecklisteneintrag und ohne Einbauteil-ID.
//
// Die Beziehung zwischen zwei Waenden kennt nur das Geschoss ([K-13.1]). Deshalb entsteht die
// Zuordnung NIE im Rechenkern und wird NIE gespeichert: sie wird bei jeder Ausgabe frisch aus
// Wandlage, Verzahnungsbereichen und Spannachsen abgeleitet (`geteilteSpannpunkte` in
// sembla-constraints.js) und als LESENDE Sicht auf das Wandelement gelegt
// (`mitGeteiltenSpannpunkten`). Das gespeicherte Wandelement bleibt unberuehrt ([P-1]).
// Ohne eindeutige Zuordnung (keine verortete Partnerwand, Bleche ueberlagern sich) wird
// nichts umgehaengt — benannt wird es trotzdem.

/** Spannachsen-Rasterindizes eines Wandelements (`null` = kein Wandelement). */
function _achsenK(we) {
  return we && Array.isArray(we.tension_columns) ? we.tension_columns.map((c) => Number(c.k)) : null;
}

/**
 * [A-33] Die geteilten Spannpunkte EINER Wand, aus Sicht dieser Wand. Rein — der Speicher wird
 * als Leser hereingereicht.
 *
 * @param {{geschoss:any, wand:any}|null} ort Verortung der Wand (`store.wandVerortung(id)`
 *        bzw. `findeWand(mappe, id)`); `null` = in keinem Geschoss eingetragen
 * @param {string} wandId
 * @param {(id:string)=>any} holeElement Elementleser `{id,name,wandelement}` der Partnerwaende
 * @param {any} [eigenesElement] Wandelement dieser Wand, falls frischer als der Speicher
 *        (Modul 1 rechnet gerade) — sonst aus `holeElement`
 * @param {any[]} [verzahnungen] schon geloeste Verzahnungsstellen des Geschosses
 *        (`pruefeGeschoss(…).verzahnungen`), wenn der Aufrufer sie ohnehin hat (Geschoss-/
 *        Lageplan) — dann wird das Geschoss hier NICHT ein zweites Mal geloest. Dieselbe
 *        Funktion mit denselben Eingaben, also dasselbe Ergebnis.
 * @returns {{stellen:Array<{k:number,x_mm:number,partner_id:string,partner_name:string,
 *            partner_k:number,fuehrt:"selbst"|"partner"|null,eigene_achse:boolean,
 *            partner_achse:boolean,doppelt:boolean,partner_spalte:any,partner_dc:boolean}>,
 *            offen:Array<{k:number,x_mm:number}>}}
 *   `offen` = Spannachsen in einem eigenen Verzahnungsbereich ohne erkannte Partnerwand
 *   (neutraler Hinweis „Partnerwand nicht verortet").
 */
export function spannpunktStellen(ort, wandId, holeElement, eigenesElement, verzahnungen) {
  const id = String(wandId);
  const lies = (x) => { try { return holeElement ? holeElement(x) : null; } catch { return null; } };
  const weVon = (x) => {
    if (x === id && eigenesElement) return eigenesElement;
    const el = lies(x);
    return el && el.wandelement ? el.wandelement : null;
  };
  const eigen = weVon(id);
  const stellen = [];
  if (ort && ort.geschoss && ort.wand && ort.wand.lage) {
    const gs = ort.geschoss;
    const waende = gs.waende || [];
    /** @type {Map<string, any>} */
    const tabelle = new Map();
    for (const w of waende) {
      const we = weVon(String(w.id));
      if (we && Array.isArray(we.interlocks) && we.interlocks.length) tabelle.set(String(w.id), we.interlocks);
    }
    if (tabelle.has(id)) {
      const alle = Array.isArray(verzahnungen) ? verzahnungen
        : (pruefeGeschoss(waende, gs.bemassungen || [], ursprungPunkt(gs.ursprung_mm), tabelle).verzahnungen || []);
      const eigeneStellen = alle.filter((v) => v.a === id || v.b === id);
      for (const g of geteilteSpannpunkte(eigeneStellen, (x) => _achsenK(weVon(x)))) {
        const ichA = g.a === id, pid = ichA ? g.b : g.a;
        const k = ichA ? g.raster.a : g.raster.b, pk = ichA ? g.raster.b : g.raster.a;
        const pwe = weVon(pid), pel = lies(pid);
        const pw = waende.find((w) => String(w.id) === pid);
        const spalte = pwe ? (pwe.tension_columns || []).find((c) => Number(c.k) === pk) || null : null;
        stellen.push({
          k, x_mm: CHAMBER_OFFSET + GRID * k,
          partner_id: pid,
          partner_name: (pel && pel.name) || (pw && pw.name) || (pwe && pwe.name) || pid,
          partner_k: pk,
          fuehrt: g.fuehrt == null ? null : (g.fuehrt === id ? "selbst" : "partner"),
          eigene_achse: ichA ? g.achse.a : g.achse.b,
          partner_achse: ichA ? g.achse.b : g.achse.a,
          doppelt: g.doppelt,
          partner_spalte: spalte,
          partner_dc: !!(pwe && (pwe.deckenanschlusspunkte || []).some((d) => Number(d.k) === pk)),
        });
      }
    }
  }
  // Neutral: eine eigene Spannachse in einem eigenen Verzahnungsbereich, fuer die keine
  // Verzahnungsstelle mit verorteter Partnerwand erkannt ist.
  const offen = [];
  if (eigen && Array.isArray(eigen.interlocks) && eigen.interlocks.length) {
    const belegt = new Set(stellen.map((s) => s.k));
    for (const c of (eigen.tension_columns || [])) {
      const k = Number(c.k);
      if (belegt.has(k)) continue;
      if (eigen.interlocks.some((b) => Number(b.g0) <= k && k < Number(b.g1)))
        offen.push({ k, x_mm: c.x_mm });
    }
  }
  return { stellen, offen };
}

/** Mengen einer Spannachse, die der Rechenkern in `bom` aufsummiert (Vorzeichen f). */
function _bomAchse(bom, col, f) {
  const n = (v) => (Number.isFinite(+v) ? +v : 0);
  const senk = n(col.senkkopfschrauben);
  const verschnitt = (col.segments || []).reduce((a, sg) => a + n(sg.verschnitt_mm), 0);
  if (bom.gewindestangen != null) bom.gewindestangen += f * n(col.gewindestangen);
  if (bom.verbindungsmuttern != null) bom.verbindungsmuttern += f * n(col.verbindungsmuttern);
  if (bom.senkkopfschrauben != null) bom.senkkopfschrauben += f * senk;
  if (bom.kopplungsmuttern_basis != null) bom.kopplungsmuttern_basis += f * senk;
  if (bom.spannplatten != null) bom.spannplatten += f * n(col.spannplatten);
  if (bom.spannmuttern != null) bom.spannmuttern += f * n(col.spannmuttern);
  if (bom.verschnitt_mm != null) bom.verschnitt_mm += f * verschnitt;
}

/** Angedeutete Achse: senkrechte Strecke von der Sohle bis zur Oberkante ihrer Segmente. */
function _andeutung(col, k, we, st, quelle) {
  const segs = col.segments || [];
  const z1 = segs.reduce((a, sg) => Math.max(a, +sg.z1_mm || 0), 0);
  const h = Number.isFinite(+we.height_mm) ? +we.height_mm : z1;
  return { k, x_mm: CHAMBER_OFFSET + GRID * k, z0_mm: 0, z1_mm: Math.min(z1, h),
    partner_id: st.partner_id, partner_name: st.partner_name, quelle };
}

/**
 * [A-33] Lesende Sicht auf ein Wandelement mit den geteilten Spannpunkten: die Achse an einer
 * Verzahnungsstelle steht GENAU EINMAL in den Spannachsen — bei der blechstellenden Wand.
 *  - fuehrt die PARTNERWAND: eine eigene Achse an der Stelle faellt aus `tension_columns`
 *    (damit aus Einbauteilen, Stueckliste, Montage) und aus den Mengen in `bom`; ihr
 *    Deckenanschluss ebenso. Sie bleibt als `angedeutete_achsen`-Eintrag sichtbar. Hat nur die
 *    Partnerwand eine Achse, wird DEREN Achse hier angedeutet.
 *  - fuehrt DIESE Wand und hat sie selbst keine Achse an der Stelle, aber die Partnerwand: die
 *    Achse der Partnerwand wird uebernommen (`uebernommen_von`), samt ihrer Mengen und ihres
 *    Deckenanschlusses.
 *  - ohne eindeutige Zuordnung (`fuehrt: null`) aendert sich nichts.
 * Dazu `geteilte_spannpunkte` (je Stelle Partner und Zuordnung) fuer die Hinweise. Ohne Stellen
 * kommt das Wandelement UNVERAENDERT (dasselbe Objekt) zurueck — Waende ohne Verzahnung bleiben
 * bit-gleich. Nie gespeichert.
 *
 * @param {any} we Wandelement
 * @param {{stellen:any[], offen?:any[]}|any[]} geteilt Ergebnis von `spannpunktStellen`
 */
export function mitGeteiltenSpannpunkten(we, geteilt) {
  const stellen = Array.isArray(geteilt) ? geteilt : ((geteilt && geteilt.stellen) || []);
  const offen = Array.isArray(geteilt) ? [] : ((geteilt && geteilt.offen) || []);
  if (!we || (!stellen.length && !offen.length)) return we;
  let cols = (we.tension_columns || []).slice();
  const bom = { ...(we.bom || {}) };
  let dc = Array.isArray(we.deckenanschlusspunkte) ? we.deckenanschlusspunkte.slice() : null;
  const angedeutet = [], info = [];
  for (const st of stellen) {
    const i = cols.findIndex((c) => Number(c.k) === st.k);
    let uebernommen = false, angedeutetAus = null;
    if (st.fuehrt === "partner") {
      // K3 (Felix 14.12.2026): ein Deckenanschluss am geteilten Spannpunkt wird an der
      // angedeuteten Achse grau mitgezeichnet (`decke`) — eigener oder der der Partnerwand.
      const eigenDc = !!(dc && dc.some((d) => Number(d.k) === st.k));
      if (i >= 0) {
        const col = cols[i];
        cols = cols.filter((_, j) => j !== i);
        _bomAchse(bom, col, -1);
        if (dc) dc = dc.filter((d) => Number(d.k) !== st.k);
        angedeutet.push({ ..._andeutung(col, st.k, we, st, "eigen"), decke: eigenDc || !!st.partner_dc });
        angedeutetAus = "eigen";
      } else if (st.partner_spalte) {
        angedeutet.push({ ..._andeutung(st.partner_spalte, st.k, we, st, "partner"), decke: !!st.partner_dc });
        angedeutetAus = "partner";
      }
    } else if (st.fuehrt === "selbst" && i < 0 && st.partner_spalte) {
      const col = { ...JSON.parse(JSON.stringify(st.partner_spalte)),
        k: st.k, x_mm: CHAMBER_OFFSET + GRID * st.k, uebernommen_von: st.partner_name };
      cols = [...cols, col].sort((a, b) => a.k - b.k);
      _bomAchse(bom, col, +1);
      if (dc && st.partner_dc && !dc.some((d) => Number(d.k) === st.k))
        dc = [...dc, { k: st.k, x_mm: col.x_mm, art: "uebernommen" }].sort((a, b) => a.k - b.k);
      uebernommen = true;
    }
    info.push({ k: st.k, x_mm: st.x_mm, partner_id: st.partner_id, partner_name: st.partner_name,
      partner_k: st.partner_k, fuehrt: st.fuehrt, doppelt: st.doppelt, uebernommen,
      angedeutet: angedeutetAus });
  }
  for (const o of offen) info.push({ k: o.k, x_mm: o.x_mm, partner_id: null, partner_name: null,
    partner_k: null, fuehrt: null, doppelt: false, uebernommen: false, angedeutet: null,
    unverortet: true });
  info.sort((a, b) => a.k - b.k);
  const out = { ...we, tension_columns: cols, bom, geteilte_spannpunkte: info };
  if (dc) out.deckenanschlusspunkte = dc;
  if (angedeutet.length) out.angedeutete_achsen = angedeutet;
  return out;
}

/**
 * Deckenanschlusspunkte EINER Wand fuer Geschossplan und Lageplan (Felix Bauroth 07.12.2026,
 * Todoist „Deckenanschlüsse im Geschossplan darstellen“) — GENAU die Punkte, die Modul 1 fuer
 * die Wand zeichnet: `deckenanschlusspunkte` des gespeicherten Wandelements (Auto-Verteilung
 * bzw. manuell gesetzt, [A-26]/[A-27]) mit der [A-33]-Sicht der geteilten Spannpunkte
 * (`mitGeteiltenSpannpunkten`, wie `geteiltAusSpeicher` in Modul 1). Nichts wird nachgerechnet.
 * Rein/DOM-frei; Geschoss und Elementleser werden hereingereicht.
 *
 * @param {any} geschoss Geschoss mit `waende`/`bemassungen`/`ursprung_mm` (Mappe bzw. Editorstand)
 * @param {string} wandId
 * @param {(id:string)=>any} holeElement Elementleser `{id,name,wandelement}`
 * @param {any[]} [verzahnungen] schon geloeste Verzahnungsstellen (s. `spannpunktStellen`)
 * @returns {Array<{k:number,x_mm:number,art:string}>} aufsteigend; ohne Wandelement leer
 */
export function deckenanschlussPunkte(geschoss, wandId, holeElement, verzahnungen) {
  const id = String(wandId);
  let el = null;
  try { el = holeElement ? holeElement(id) : null; } catch { el = null; }
  const we = el && el.wandelement;
  if (!we || !Array.isArray(we.deckenanschlusspunkte)) return [];
  const wand = geschoss && Array.isArray(geschoss.waende)
    ? geschoss.waende.find((w) => String(w.id) === id) || null : null;
  const ort = wand ? { geschoss, wand } : null;
  let sicht = we;
  try { sicht = mitGeteiltenSpannpunkten(we, spannpunktStellen(ort, id, holeElement, we, verzahnungen)); }
  catch { sicht = we; }
  return (sicht.deckenanschlusspunkte || [])
    .filter((p) => p && Number.isFinite(Number(p.x_mm)))
    .slice().sort((a, b) => Number(a.x_mm) - Number(b.x_mm));
}

/**
 * [A-33] Die geteilten Spannpunkte einer Wand aus dem Speicher anwenden — der gemeinsame Weg
 * fuer Modul 1/4/5/7. Der Speicher wird hereingereicht (`wandVerortung`, `holeElement`).
 * @param {any} store @param {string|null} wandId @param {any} we (frisches) Wandelement
 */
export function geteiltAusSpeicher(store, wandId, we) {
  if (!we || !wandId || !store) return we;
  let ort = null;
  try { ort = store.wandVerortung ? store.wandVerortung(wandId) : null; } catch { ort = null; }
  const g = spannpunktStellen(ort, wandId, (x) => store.holeElement(x), we);
  return mitGeteiltenSpannpunkten(we, g);
}

// ---------------------------------------------------------------------------
// Wandelement auf eine Rasterlänge NEU rechnen — der EINE Weg für Geschosseditor und
// Modul 0 (#56, [L-3]; Felix Bauroth 07.12.2026 „Hinweis erklären“)
// ---------------------------------------------------------------------------
// Bis 07.12.2026 stand dieser Rechenweg nur im Geschosseditor (`rechneWandelement`,
// `laengeHindernisse`). Seit die [L-3]-Meldung einen Knopf „Wandelement auf Plan-Länge
// neu rechnen“ hat — auch in Modul 0 —, liegt er hier: derselbe Engine-Pfad, dieselben
// Hindernisse, dieselben mitgeführten Merkmale. Rein/DOM-frei; `store` und `engine`
// werden hereingereicht.

// Verkehrslast/Teilsicherheitsbeiwert: `LAST_VORGABE` (oben, gemeinsam mit `wandelementAktualisiert`).

/** Mindestlänge einer Wand in Rastern (Mindestmaß des Rechenkerns). */
export const MIN_LAENGE_GRID = 2;

/**
 * Gründe, die eine Wand an der neuen Rasterlänge hindern — jeder einzeln benannt.
 * Geprüft wird VOR jedem Schreiben genau das, was der Rechenkern sonst still zurechtbiegen
 * (überstehende Staffelstufe, manuelle Achse jenseits der Wand) oder werfen würde
 * (überstehende Öffnung, Mindestmaß).
 * @param {any} we gespeichertes Wandelement @param {number} laengeGrid neue Rasterlänge
 * @returns {string[]} leer = zulässig
 */
export function laengeHindernisse(we, laengeGrid) {
  const N = laengeGrid, mm = N * GRID, gruende = [];
  if (!(Number.isInteger(N) && N >= MIN_LAENGE_GRID)) {
    gruende.push(`Eine Wand ist mindestens ${MIN_LAENGE_GRID * GRID} mm lang (${MIN_LAENGE_GRID} Raster) — `
      + `${mm} mm unterschreitet das Mindestmaß des Rechenkerns.`);
    return gruende;
  }
  /** @type {Record<string,string>} */
  const arten = { tuer: "Tür", fenster: "Fenster", durchbruch: "Durchbruch" };
  for (const op of ((we && we.openings) || [])) {
    if (op.g1 > N) gruende.push(`${arten[op.art] || "Öffnung"} reicht bis Raster ${op.g1} `
      + `(${op.g1 * GRID} mm) und läge jenseits der neuen Länge.`);
  }
  for (const s of ((we && we.steps) || [])) {
    if (s.x1_mm > mm) gruende.push(`Staffelstufe bis ${s.x1_mm} mm läge jenseits der neuen Länge.`);
  }
  const cg = (we && we.prestress && we.prestress.columns_grid) || null;
  for (const k of (Array.isArray(cg) ? cg : [])) {
    if (k >= N) gruende.push(`Die manuell gesetzte Spannachse in Rasterlage ${k} `
      + "läge jenseits der neuen Länge.");
  }
  if (gruende.length) gruende.push("Erst in Modul 1 anpassen — hier wird nichts gekürzt oder entfernt.");
  return gruende;
}

/**
 * Ein gespeichertes Wandelement auf Rasterlänge (und ggf. Höhe) NEU rechnen — über den
 * Auslegungspfad von Modul 1 (`sembla-engine.js`). Abgeleitetes (Stückliste, Stränge,
 * Lagen, Nachweis) entsteht frisch; Wandtyp, Abdichtung, Brandklasse, Anschlussfugen,
 * Anschlussbauteile und Prüfvermerke werden MITGEFÜHRT (sonst setzte `buildWall()` sie
 * still zurück).
 *
 * @param {any} el Speichereintrag (`store.holeElement`)
 * @param {number} laengeGrid
 * @param {{engine:any, store:any, hoeheMm?:number, vorgabePatch?:(vorg:any)=>void,
 *   prestressPatch?:Record<string,any>|null, ausgleichHoehen?:any}} o
 *   `vorgabePatch` setzt core-relevante Sammelmerkmale (#111) an der Vorgabe,
 *   `prestressPatch` die aus der Produktauswahl abgeleiteten Vorspann-Eingänge.
 * @returns {any} neues Wandelement
 */
export function rechneWandelementAufLaenge(el, laengeGrid, o) {
  const { engine, store } = o;
  const we = el.wandelement;
  const vorg = {
    name: el.name || we.name,
    length_mm: laengeGrid * GRID,
    height_mm: o.hoeheMm != null ? o.hoeheMm : we.height_mm,
    openings: (we.openings || []).map((/** @type {any} */ op) => new Opening(op.g0, op.g1, op.l0, op.l1, op.art)),
    sides: we.sides || null,
    steps: (we.steps || []).map((/** @type {any} */ s) => ({ ...s })),
    interlocks: (we.interlocks || []).map((/** @type {any} */ i) => ({ ...i })),
    prestress: { ...(we.prestress || {}) },
    ausgleichslage_aktiv: we.ausgleichslage_aktiv === true,
    ausgleich_stein_hoehen_mm: o.ausgleichHoehen !== undefined ? o.ausgleichHoehen
      : ausgleichSteinHoehen(el.eingaben || {}, store.katalogStatus().katalog),
    load: { ...LAST_VORGABE },
    material: (we.verification && we.verification.material) || undefined,
  };
  if (o.vorgabePatch) o.vorgabePatch(vorg);
  if (o.prestressPatch) Object.assign(vorg.prestress, o.prestressPatch);
  const erg = (we.prestress && we.prestress.force_kN)
    ? engine.nachweisPruefen(vorg) : engine.autoAuslegung(vorg);
  const neu = erg.wandelement;
  neu.wandtyp = we.wandtyp;
  neu.abdichtung = we.abdichtung;
  neu.brandklasse = we.brandklasse;
  if (we.anschlussfugen != null) neu.anschlussfugen = store.normAnschlussfugen(we.anschlussfugen);
  if (we.anschlussbauteile != null) neu.anschlussbauteile = store.normAnschlussbauteile(we.anschlussbauteile);
  if (we.nennvorspannung_kN != null) neu.nennvorspannung_kN = we.nennvorspannung_kN;  // T102
  if (we.pruefvermerke != null) neu.pruefvermerke = we.pruefvermerke;
  return neu;
}

/**
 * Bestehende [L-3]-Abweichung beheben: Die PLAN-Länge (Lage im Geschoss) gilt, das
 * Wandelement wird auf sie neu gerechnet — derselbe Weg wie eine Längenänderung im
 * Geschosseditor, nur ohne die Lage anzufassen. Gerechnet wird zuerst und vollständig;
 * scheitert das, ist nichts geschrieben.
 *
 * @param {any} store Speicherschicht @param {any} engine `sembla-engine.js`
 * @param {string} wandId
 * @returns {{ok:boolean, meldung:string, lage_mm?:number, wand_mm?:number}}
 */
export function wandAufPlanLaenge(store, engine, wandId) {
  const ort = store.wandVerortung(wandId);
  const el = store.holeElement(wandId);
  const name = (el && el.name) || (ort && ort.wand && ort.wand.name) || wandId;
  if (!el || !el.wandelement) {
    return { ok: false, meldung: `Nicht neu gerechnet: zu „${name}“ gibt es kein Wandelement ([L-4]).` };
  }
  const lage = ort && ort.wand ? ort.wand.lage : null;
  const N = lage ? lage.laenge_grid : null;
  if (!Number.isInteger(N)) {
    return { ok: false, meldung: `Nicht neu gerechnet: „${name}“ ist nicht im Plan verortet.` };
  }
  const wand_mm = el.wandelement.length_mm, lage_mm = N * GRID;
  if (wand_mm === lage_mm) {
    return { ok: true, meldung: `„${name}“ hat bereits die Plan-Länge ${lage_mm} mm.`, lage_mm, wand_mm };
  }
  const hindernisse = laengeHindernisse(el.wandelement, N);
  if (hindernisse.length) {
    return { ok: false, meldung: `Nicht neu gerechnet: ` + hindernisse.join(" "), lage_mm, wand_mm };
  }
  let neu;
  try { neu = rechneWandelementAufLaenge(el, N, { engine, store }); }
  catch (e) {
    return { ok: false, meldung: `Nicht neu gerechnet: ${(e && /** @type {any} */ (e).message) || e} `
      + "Es wurde nichts geändert.", lage_mm, wand_mm };
  }
  store.speichere(el.name, neu, wandId);
  return { ok: true, lage_mm, wand_mm,
    meldung: `„${name}“ auf die Plan-Länge ${lage_mm} mm neu gerechnet (vorher ${wand_mm} mm).` };
}

// ---------------------------------------------------------------------------
// T133: Hinweise zur Lage des Einlegeblechs ([A-15], Felix Bauroth 21.12.2026)
// ---------------------------------------------------------------------------

/**
 * Reihe des Einlegeblechs einer Wand (Automatik oder feste Reihe) samt Status.
 * @param {any} we Wandelement
 * @returns {{reihe:number|null,z_mm:number|null,fest:boolean,reihe_fehlt:boolean,gewuenscht:number|null}}
 */
export function einlegeblechReiheVon(we) {
  const ps = (we && we.prestress) || {};
  const st = einlegeblechVorgabe(wandLagenKanten(we), ps.einlegeblech_reihe);
  return { ...st, gewuenscht: ps.einlegeblech_reihe != null ? Number(ps.einlegeblech_reihe) : null };
}

/**
 * Prüflisten-Hinweise (Text, ℹ) zur Einlegeblech-Reihe EINER Wand:
 *  1. eine feste Reihe, die es in der Wand nicht gibt -> Automatik gilt;
 *  2. Wände desselben Geschosses mit unterschiedlichen Reihen.
 * Frisch gerechnet, nie gespeichert. `store` liefert `wandVerortung` und `holeElement`.
 * @param {any} store @param {string|null} wandId @param {any} we
 * @returns {string[]}
 */
export function einlegeblechHinweise(store, wandId, we) {
  const aus = [];
  if (!we || !Array.isArray(we.tension_columns)) return aus;
  const eigen = einlegeblechReiheVon(we);
  if (eigen.reihe_fehlt)
    aus.push(`Einlegeblech: Reihe ${eigen.gewuenscht} gibt es in dieser Wand nicht — es gilt die Automatik`
      + (eigen.reihe ? ` (Reihe ${eigen.reihe}).` : "."));
  if (!wandId || !store) return aus;
  let ort = null;
  try { ort = store.wandVerortung ? store.wandVerortung(wandId) : null; } catch { ort = null; }
  const waende = (ort && ort.geschoss && ort.geschoss.waende) || [];
  /** @type {Map<number,string[]>} */
  const je = new Map();
  for (const w of waende) {
    let el = null;
    try { el = store.holeElement(String(w.id)); } catch { el = null; }
    const e = String(w.id) === String(wandId) ? we : (el && el.wandelement);
    if (!e || !Array.isArray(e.tension_columns)) continue;
    const r = einlegeblechReiheVon(e).reihe;
    if (r == null) continue;
    const name = (el && el.name) || e.name || String(w.id);
    if (!je.has(r)) je.set(r, []);
    je.get(r).push(name);
  }
  if (je.size > 1)
    aus.push("Einlegeblech: Wände in diesem Geschoss haben unterschiedliche Reihen — "
      + [...je.entries()].sort((a, b) => a[0] - b[0]).map(([r, n]) => `Reihe ${r}: ${n.join(", ")}`).join("; ") + ".");
  return aus;
}
