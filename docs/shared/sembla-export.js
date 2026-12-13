// @ts-check
/**
 * SEMBLA Export — zentrale, DOM-freie Datei-Generatoren.
 *
 * Erzeugt die Ausgabe-Dateien der Suite (Stueckliste, Zuschnittliste,
 * Montageanleitung, technische Zeichnung, Nachweis, IFC, Projekt-JSON)
 * ausschliesslich aus dem Datenmodell:
 * Wandelement (Single Source of Truth) + Eingaben (`eingaben`, siehe storage.js).
 * Keine Modul-Zeichenlogik, kein DOM — dieselben Funktionen nutzen der zentrale
 * Export auf der Startseite UND (kuenftig) die Vorschau in den Modulen.
 *
 * Abgeleitete Werte werden hier IMMER neu gerechnet, nie gespeichert (kein Drift).
 *
 * ES-Modul: laeuft im Browser und in Node-Tests per import.
 */

import { ART_LABEL, ART_SYMBOL, DICHT_STK_PRAEFIX, einbauteile, semblaBomItems } from "./sembla-bom.js";
import { BESCHAFFUNGSFELDER, EINHEIT_LABEL, loesePreis, preisKontext, produktRollen, produktSpezifikation,
         stangenKatalogLaengen } from "./sembla-katalog.js";
import { berechneAufbau } from "./sembla-aufbau.js";
import { montageDokument } from "./sembla-montage.js";
import { optionenAusEingaben, zeichnungDokument, zeichnungSvgDatei } from "./sembla-zeichnung.js";
import { wandelementToIfc } from "./sembla-ifc.js";
import { nachweise, nachweisParams } from "./sembla-statik.js";
// Aus der Speicherschicht kommen ausschliesslich REINE Funktionen: `sicherName` (Dateiname),
// `mengenKennung` (Positionskennung), `pruefeMenge` (Wertpruefung der Mengenuebersteuerung)
// und `pruefeKommentar` (Wertpruefung des Positionskommentars) — beide nach [P-20].
// Keine davon liest oder schreibt einen Speicher — sie bringen nur die kanonische
// Fassung dieser Regeln mit, die hier sonst ein zweites Mal entstuende.
import { mengenKennung, pruefeKommentar, pruefeMenge, sicherName } from "./storage.js";
// #136: die kanonischen Lagenkanten des FERTIGEN Wandelements. Eine Hoehe entsteht hier NIE aus
// `Lagenindex x course_mm` — mit oberer Ausgleichslage waere das eine erfundene Hoehe ([D-4]).
// Die uebrigen Ausgabedateien (IFC, Zeichnung, Montage) lesen sie in ihren eigenen Modulen.
import { wandLagenKanten } from "./sembla-core.js";
// Excel-Ausgabe der Stuecklisten (#135): derselbe AoA wie fuer die CSV, nur anders verpackt.
import { aoaToXlsx } from "./xlsx.js";

const _fmt = (n, d = 2) => (isFinite(n) ? n : 0).toLocaleString("de-DE", { minimumFractionDigits: d, maximumFractionDigits: d });

/** Netto-Wandflaeche (m²) eines Wandelements (Bruttoflaeche minus Oeffnungen). */
export function wandflaeche(w) {
  const a = (w.length_mm / 1000) * (w.height_mm / 1000);
  // Oeffnungshoehe aus den Lagenkanten gelesen (fuer eine reine 200-mm-Wand wertgleich zu
  // `(l1 - l0) x course_mm`, mit Ausgleichslage aber real statt erfunden).
  const K = wandLagenKanten(w);
  const OK = (n) => (n > 0 && K.length) ? K[Math.min(n, K.length) - 1].oberkante_mm : 0;
  const op = (w.openings || []).reduce((s, o) => {
    const gw = ((o.g1 - o.g0) * (w.grid_mm || 125)) / 1000, gh = (OK(o.l1) - OK(o.l0)) / 1000;
    return s + gw * gh;
  }, 0);
  return Math.max(0.01, a - op);
}

// ---------- Baustellenstueckliste ----------

/**
 * Stuecklistenschluessel der BEPLANKUNG (Modul 2), die in keiner Stuecklistenausgabe
 * erscheinen duerfen ([Z-4], Scope-Entscheidung zu #22). Bewusst als Sperrliste am
 * Ausgabepfad und nicht als Loeschung im Katalog: die Verwendungsrollen bleiben bestehen,
 * Modul 2 waehlt weiter Produkte, und das Zuruecknehmen ist eine Zeile.
 *
 * `kupplung` steht hier NICHT: die Gewindestangen-Kopplung ist ein Vorspann-Einbauteil und
 * kein Modul-2-Verbinder.
 */
const BEPLANKUNG_KEYS = new Set(["latte", "beplankung", "verbinder"]);

/**
 * Positionen der BAUSTELLENSTÜCKLISTE aus Wandelement + Eingaben ([P-19]) — alles neu
 * gerechnet, nie gespeichert. Die MENGEN sind allein Sache der BOM und werden von der
 * Preisauflösung nie veraendert.
 *
 * AUSDRUECKLICH NICHT enthalten sind Beplankungspositionen ([Z-4], Scope-Entscheidung zu
 * #22): Latten, Platten und die Modul-2-Verbinderrolle `verbinder` erscheinen in KEINER
 * Stücklistenausgabe — weder in der Anzeige noch in CSV/HTML des zentralen Exports —,
 * solange die Beplankung nicht neu aufgesetzt ist. Die Gewindestangen-KOPPLUNG (`kupplung`)
 * ist davon unberührt: sie ist ein Vorspann-Einbauteil und kein Modul-2-Verbinder. Die
 * eigenständige Latten-Zuschnittliste (`zuschnittCsv`) bleibt als Modul-2-Ausgabe erhalten;
 * sie ist keine Stückliste.
 *
 * Preise kommen ausschliesslich aus dem uebergebenen Bauteilkatalog, aufgeloest
 * ueber die in Modul 1/2 gewaehlten Produkte je Verwendungsrolle ([P-13]/[P-14]).
 * `ep`/`gp` sind `null`, wenn die Zuordnung nicht eindeutig ist — es gibt keinen
 * Nullpreis- oder Ersatzproduktpfad. `status`/`statusText` benennen den Grund.
 * @param {object} w @param {object} eingaben @param {object|null} [katalog]
 * @returns {Array<{key,label,unit,menge,wand:string|null,art:string|null,art_label:string|null,
 *   art_symbol:string|null,fertigmass_mm:number|null,ids:string[],
 *   ep:number|null,gp:number|null,status:string,
 *   statusText:string,produkt:any|null,produktId:string|null,preisbasis:string|null,
 *   bepreisbar:boolean,hinweis:string|null,kandidaten:any[],fehlend:string[],vorgemerkt:any[]}>}
 */
/**
 * TEILEART einer Stuecklistenposition ([P-19], Entscheid 2026-09-14) — genau drei Werte:
 * "sonder" (Sonderzuschnitt mit Fertigmass), "norm" (das nach [P-14] aufgeloeste Produkt
 * traegt ein gefuelltes Norm-Feld) und "standard" (alles Uebrige, AUSDRUECKLICH auch das
 * Reststueck [Z-6] — es ist ein Standardteil aus dem Katalog, keine eigene Teileart).
 * Ohne aufgeloestes Produkt entscheidet die Stueckart der BOM (standard/rest -> standard);
 * ohne beides bleibt die Teileart null — es wird keine geraten ([P-9]).
 * @param {any} it BOM-Position @param {any} produkt nach [P-14] aufgeloest oder null
 * @returns {"standard"|"sonder"|"norm"|null}
 */
export function teileart(it, produkt) {
  if (it && it.art === "sonder") return "sonder";
  if (produkt) return String(produkt.norm == null ? "" : produkt.norm).trim() ? "norm" : "standard";
  return it && it.art ? "standard" : null;
}

/**
 * BEZEICHNUNG einer Stuecklistenposition. Fuer fast alle Positionen ist das die Bezeichnung der
 * BOM. Einzige Ausnahme ist die Einbauposition der Stossfugen-Abdichtung ([A-6]): WAS in die
 * Fuge kommt (Dichtstreifen, Gipsfaserstreifen …), ist allein die Produktwahl der Rolle
 * `dicht_stk` in Modul 1 — eine eigene Zeile je Material gibt es nicht. Ist das Produkt nach
 * [P-14] EINDEUTIG aufgeloest, heisst die Zeile „Stoßfugen: <Bezeichnung>“; sonst (kein
 * Katalog, keine, mehrdeutige oder unaufloesbare Wahl) bleibt die neutrale Bezeichnung der BOM
 * stehen — geraten wird nie. Menge, Stelle in der Liste und Positionskennung ([P-20]) bleiben
 * unberuehrt.
 * @param {any} it BOM-Position @param {any} produkt nach [P-14] aufgeloest oder null
 * @returns {string}
 */
export function positionsLabel(it, produkt) {
  if (it && it.key === "dicht_stk" && produkt) {
    const bez = String(produkt.bezeichnung == null ? "" : produkt.bezeichnung).trim();
    if (bez) return DICHT_STK_PRAEFIX + bez;
  }
  return it ? it.label : "";
}

export function stuecklistePositionen(w, eingaben, katalog = null) {
  const rollenIdsMap = produktRollen(eingaben);
  const kontext = preisKontext(w, eingaben, katalog);
  // Genau die kanonischen Positionen des Wandelements — keine Aufbau-/Beplankungszeile mehr.
  // [P-23] Der Katalog wird DURCHGEREICHT: Baugruppen loest allein `semblaBomItems()` auf.
  // Hier wird davon nichts nachgerechnet — Modul 4 und der zentrale Export sehen damit
  // dieselbe aufgeloeste Stueckliste.
  const items = semblaBomItems(w, katalog).filter(it => !BEPLANKUNG_KEYS.has(it.key));
  return items.map(it => {
    const r = loesePreis(it, rollenIdsMap, katalog, kontext);
    const p = r.produkt;
    const art = teileart(it, p);
    return {
      key: it.key, label: positionsLabel(it, p), unit: it.unit, menge: it.menge,
      // T10: Verwendungsrolle der Position (Gewindestangen-Baugruppen `gs_*` -> `rod_std`/
      // `rod_sonder`, Kopplungsmutter Fuss -> `kupplung`); sonst gleich dem Schluessel.
      rolle: it.rolle || it.key,
      // Runde 3: Teil einer Baugruppe (vormontiert an der Gewindestange bzw. zum Abdeckblech) —
      // Modul 4 rueckt die Zeile unter ihre Baugruppe ein. Nur gesetzt, wenn zutreffend.
      ...((it.bestandteil || it.bestandteil_abdeckblech) ? { bestandteil: true } : {}),
      wand: it.wand || null,
      art, art_label: art ? ART_LABEL[art] : null, art_symbol: art ? ART_SYMBOL[art] : null,
      fertigmass_mm: it.fertigmass_mm != null ? it.fertigmass_mm : null,
      ids: it.ids ? it.ids.slice() : [],
      ep: r.ep, gp: (r.ep == null ? null : it.menge * r.ep),
      status: r.status, statusText: r.text, bepreisbar: r.bepreisbar,
      produkt: p, produktId: p ? String(p.id) : null,
      preisbasis: p ? (EINHEIT_LABEL[p.einheit] || p.einheit) : null,
      hinweis: (p && p.hinweis) || r.hinweis || null,
      kandidaten: r.kandidaten, fehlend: r.fehlend, vorgemerkt: r.vorgemerkt,
    };
  });
}

/**
 * Summe + Vollstaendigkeit der Stückliste ([P-14]): unaufgeloeste Positionen gehen
 * NICHT in die Summe ein und werden gezaehlt, damit die Summe nie vollstaendig
 * aussieht, wenn sie es nicht ist.
 * @param {Array<{ep:number|null,gp:number|null,bepreisbar:boolean}>} rs
 */
export function stuecklisteSumme(rs) {
  const zu = rs.filter(r => r.bepreisbar);
  const ok = zu.filter(r => r.gp != null);
  return {
    summe: ok.reduce((a, r) => a + r.gp, 0),
    bepreist: ok.length, bepreisbar: zu.length,
    vollstaendig: ok.length === zu.length,
    offen: zu.length - ok.length,
  };
}

// ---------- Wirksame Menge: berechnet + manuelle Uebersteuerung ([P-20]) ----------
//
// Die BERECHNETE Menge bleibt ausschliesslich abgeleitet (sembla-bom.js) und wird hier nie
// veraendert; sie bleibt an jeder Position als `__berechnet` stehen. Daneben — nicht an ihrer
// Stelle — tritt die manuelle Menge aus `eingaben.kosten.mengen`.
//
// Diese Funktion ist die EINE Fassung dieser Verrechnung: Modul 4 (Anzeige) und der zentrale
// Export (Datei) rufen sie beide auf. Eine zweite Fassung — etwa inline in der Oberflaeche —
// waere genau der Drift, den [P-6] ausschliesst.

/** Kanonische Bezeichnung der beiden Mengenfassungen einer Stuecklistenausgabe ([P-20]). */
export const MENGEN_FASSUNG = {
  berechnet: "berechnet – abgeleitet aus dem Wandelement",
  angepasst: "angepasst – mit den manuellen Mengen aus Modul 4",
};

/**
 * Fassungsvermerk der EINZELTEILLISTE. Sie fuehrt **stets** die abgeleiteten Einzelteile:
 * eine manuelle Menge liesse sich dort nur durch erfundene Einbauteil-IDs abbilden, was
 * [P-19]/[P-9] ausschliessen. Der Zusatz steht ausdruecklich in der Datei, statt das
 * Abweichen von der gewaehlten Fassung stillschweigend zu lassen.
 */
// Bewusst OHNE Semikolon formuliert: in der semikolongetrennten Datei zwaenge es den Wert
// sonst in Anfuehrungszeichen und machte den Vermerk schlechter lesbar.
export const EINZELTEIL_FASSUNG = "berechnet – Einzelteile werden stets abgeleitet, "
  + "eine manuelle Menge wird hier nie angewandt (Einbauteil-IDs werden nicht erfunden)";

/** Fassungswahl auf einen der beiden kanonischen Werte normalisieren; Default = berechnet. */
export function normFassung(v) { return String(v) === "angepasst" ? "angepasst" : "berechnet"; }

/**
 * Positionen um die gespeicherten Mengenuebersteuerungen ergaenzen ([P-20]).
 *
 * Jede Position traegt danach `__berechnet` (unveraendert aus der Ableitung), `__ueber`
 * (manuelle Menge oder null) und `__kennung`. Bei wirksamer Uebersteuerung folgt `menge` der
 * manuellen Zahl und `gp` ihr bei **unveraendertem** Einzelpreis — die Preisaufloesung nach
 * [P-14] wird nicht angefasst und waehlt kein anderes Produkt.
 *
 * Nicht zuordenbare (`fremd`) und unzulaessig gespeicherte (`ungueltig`) Eintraege werden
 * GEMELDET, nie entfernt und nie auf eine andere Position gelegt ([P-9]).
 *
 * @param {Array<object>} positionen aus `stuecklistePositionen()`
 * @param {Record<string, any>|null|undefined} mengenRoh `eingaben.kosten.mengen`, ungefiltert
 * @param {{anwenden?:boolean}} [opts] `anwenden:false` = berechnete Fassung: es wird nichts
 *   uebersteuert und keine Kennung vergeben, die gespeicherten Eintraege werden aber gezaehlt
 *   (fuer die Aussage „hier wirkt die Uebersteuerung nicht“).
 * @returns {{positionen:Array<object>, anzahl:number,
 *   ungueltig:Array<{kennung:string,label:string,wert:any,grund:string}>,
 *   fremd:string[], gespeichert:number}}
 */
export function wirksameMengen(positionen, mengenRoh, opts = {}) {
  const anwenden = opts.anwenden !== false;
  const map = (mengenRoh && typeof mengenRoh === "object" && !Array.isArray(mengenRoh)) ? mengenRoh : {};
  const bekannt = new Set(); const ungueltig = []; let anzahl = 0;
  const angepasst = (positionen || []).map(p => {
    const k = anwenden ? mengenKennung(p) : null;
    if (k) bekannt.add(k);
    const q = { ...p, __kennung: k, __berechnet: p.menge, __ueber: null };
    if (k && Object.prototype.hasOwnProperty.call(map, k)) {
      const g = pruefeMenge(map[k]);
      if (g.ok) {
        q.__ueber = g.wert; q.menge = g.wert;
        // Nur die Menge ist eine andere — der Einzelpreis bleibt exakt der aufgeloeste ([P-14]).
        q.gp = (p.ep == null ? null : g.wert * p.ep);
        anzahl++;
      } else {
        ungueltig.push({ kennung: k, label: p.label, wert: map[k], grund: g.fehler });
      }
    }
    return q;
  });
  const fremd = anwenden ? Object.keys(map).filter(k => !bekannt.has(k)) : [];
  return { positionen: angepasst, anzahl, ungueltig, fremd, gespeichert: Object.keys(map).length };
}

// ---------- Kommentar je Stuecklistenposition ([P-20]) ----------
//
// Der Kommentar ist eine reine ZUSATZANGABE: aus ihm wird NICHTS abgeleitet — keine Menge,
// kein Einzelpreis, keine Summe, keine Positionsauswahl. Er haengt an DERSELBEN stabilen
// Positionskennung wie die Mengenuebersteuerung (`mengenKennung`) und liegt wandbezogen in
// `eingaben.kosten.kommentare`; geschrieben wird er ausschliesslich in Modul 4.
//
// NACHZIEHPUNKT ([P-6]): Modul 4 haelt dieselbe Zuordnung derzeit noch inline
// (`kommentarStand` in docs/stueckliste.html). Bei der Mengenuebersteuerung zieht die
// Oberflaeche `wirksameMengen` ueber `window.SEMBLA` — genau so gehoert auch diese Funktion
// dorthin. Das Umstellen von Modul 4 ist bewusst NICHT Teil dieses Pakets (die Bedienung und
// ihr Schreibweg bleiben dort unberuehrt) und bleibt als benannter Nachziehpunkt offen; bis
// dahin ist DIESE Funktion die kanonische Fassung fuer jeden Ausgabeweg.

/**
 * Gespeicherte Positionskommentare gegen die gerechneten Positionen halten ([P-20]).
 *
 * Die Kennung wird hier SELBST gebaut (`mengenKennung`) und nicht aus `__kennung`
 * uebernommen: die vergibt `wirksameMengen` nur in der angepassten Fassung, der Kommentar
 * gilt aber in BEIDEN Mengenfassungen gleich.
 *
 * Nicht zuordenbare (`fremd`) und unzulaessig gespeicherte (`unzulaessig`) Eintraege werden
 * GEMELDET, nie angewandt, nie entfernt und nie auf eine andere Position gelegt ([P-9]).
 *
 * @param {Array<{key:string,fertigmass_mm?:number|null,label?:string}>} positionen
 * @param {Record<string, any>|null|undefined} kommentareRoh `eingaben.kosten.kommentare`, ungefiltert
 * @returns {{text:Record<string,string>, anzahl:number,
 *   unzulaessig:Array<{kennung:string,label:string,wert:any,grund:string}>,
 *   fremd:string[], gespeichert:number}}
 */
export function wirksameKommentare(positionen, kommentareRoh) {
  const map = (kommentareRoh && typeof kommentareRoh === "object" && !Array.isArray(kommentareRoh))
    ? kommentareRoh : {};
  const text = {}; const unzulaessig = []; const bekannt = new Set(); let anzahl = 0;
  for (const p of positionen || []) {
    const k = mengenKennung(p);
    bekannt.add(k);
    if (!Object.prototype.hasOwnProperty.call(map, k)) continue;
    const g = pruefeKommentar(map[k]);
    if (!g.ok) { unzulaessig.push({ kennung: k, label: p.label, wert: map[k], grund: g.fehler }); continue; }
    // Ein leer gespeicherter Text ist kein Kommentar — die Zelle bleibt leer, ohne Platzhalter.
    if (g.wert) { text[k] = g.wert; anzahl++; }
  }
  const fremd = Object.keys(map).filter(k => !bekannt.has(k));
  return { text, anzahl, unzulaessig, fremd, gespeichert: Object.keys(map).length };
}

// ---------- Beschaffungsblock je Stuecklistenposition (#113) ----------
//
// Wer bestellt, braucht mehr als die Produkt-Kennung. Hinter den bisherigen Spalten steht
// deshalb ein BESCHAFFUNGSBLOCK mit den Einkaufsangaben des Katalogprodukts. Quelle ist
// AUSSCHLIESSLICH das je Position nach [P-14] aufgeloeste Produkt (`position.produkt`) —
// nie die Bezeichnung, nie ein Freitext, nie ein Ersatzprodukt. Abgeleitet wird daraus
// NICHTS: Mengen, Fertigmaß, Einzel- und Gesamtpreis, Summen und die Preisaufloesung selbst
// bleiben unberuehrt, und die neuen Textfelder grenzen keine Auswahl ein.
//
// ANGEHAENGT wird der Block aus derselben Begruendung wie die Kommentarspalte ([P-20], #81):
// so bleiben die Spaltenindizes aller bisherigen Spalten UND der Summenzeilen unveraendert
// und die Dateien maschinell vergleichbar. Es gibt ihn IMMER — ein Spaltensatz, der davon
// abhinge, ob jemand Beschaffungsangaben gepflegt hat, waere nicht vergleichbar.
//
// Wanddatei und Gesamtdatei benutzen DIESELBEN zwei Bausteine; eine zweite Spaltenliste
// waere genau der Drift, den [P-6] ausschliesst.

/** Beschriftung eines Beschaffungsfelds aus der EINEN Katalogquelle (kein zweiter Wortlaut). */
function _beschLabel(feld, ersatz) {
  const f = BESCHAFFUNGSFELDER.find((x) => x.feld === feld);
  return (f && f.label) || ersatz;
}

/**
 * Der Beschaffungsblock als geordnete Spaltenfolge (#113).
 *
 * Die Reihenfolge steht hier AUSDRUECKLICH und wird nicht aus `BESCHAFFUNGSFELDER`
 * abgeleitet: Güte und Gewinde sind kategoriespezifische Merkmale und die Abmessung ist aus
 * den Maßfeldern gebildet — beide stehen zwischen den fuenf allgemeinen Angaben. Die
 * BESCHRIFTUNGEN kommen trotzdem von dort, damit es sie nur einmal im Wortlaut gibt.
 */
export const BESCHAFFUNG_SPALTEN = [
  "Produktbezeichnung",
  _beschLabel("norm", "Norm") + " / Typ",
  _beschLabel("werkstoff", "Werkstoff"),
  "Güte",
  _beschLabel("oberflaeche", "Oberfläche"),
  "Gewinde",
  "Abmessung (mm)",
  _beschLabel("hersteller", "Hersteller"),
  _beschLabel("artikelnr", "Artikelnummer"),
];

/** Eine Beschaffungszelle: getrimmter Text, sonst LEER — nie ein Platzhalter. */
function _beschText(v) {
  return v == null ? "" : String(v).trim();
}

/**
 * Abmessung eines Produkts aus seinen REALEN Maßfeldern (#113).
 *
 * Bewusst NICHT `katalog.massText()`: das fuehrt zusaetzlich das Gewinde mit (hier eine
 * eigene Spalte) und liefert fuer ein Produkt ohne Maße ein „–“. Hier bleibt die Zelle
 * LEER — ohne Platzhalter und ohne geratenen Wert.
 *
 * Reihenfolge wie in `MASSFELDER`: Breite × Höhe × Dicke als Querschnitt, danach die Länge.
 * Ein fehlendes Feld entfaellt ersatzlos; fehlen alle, ist die Zelle leer. Die Einheit steht
 * in der Spaltenueberschrift und wird nicht je Zelle wiederholt.
 * @param {any} p
 */
function _abmessung(p) {
  if (!p) return "";
  const z = (v) => (v == null || v === "" || !Number.isFinite(+v) ? null : +v);
  const quer = [z(p.breite_mm), z(p.hoehe_mm), z(p.dicke_mm)].filter((v) => v != null);
  const l = z(p.laenge_mm);
  const t = [];
  if (quer.length) t.push(quer.join(" × "));
  if (l != null) t.push("L " + l);
  return t.join(" · ");
}

/**
 * Die Zellen des Beschaffungsblocks EINER Position (#113) — immer genau
 * `BESCHAFFUNG_SPALTEN.length` Stueck, damit die Zeilenbreite konstant bleibt.
 *
 * Ohne eindeutig aufgeloestes Produkt (`produkt == null`: kein Katalog, keine Auswahl,
 * fehlend, kategorie-/einheiten-/maßfremd, mehrdeutig, nachrichtlich, nicht bepreist,
 * Menge 0) sind ALLE Zellen leer; der Grund steht unveraendert in der Spalte „Zuordnung“
 * ([P-9]/[P-14]). Es wird kein Ersatzprodukt herangezogen.
 * @param {any} produkt das nach [P-14] aufgeloeste Katalogprodukt oder null
 * @returns {Array<string>}
 */
export function beschaffungZellen(produkt) {
  if (!produkt) return new Array(BESCHAFFUNG_SPALTEN.length).fill("");
  return [
    _beschText(produkt.bezeichnung),
    _beschText(produkt.norm),
    _beschText(produkt.werkstoff),
    _beschText(produkt.guete),
    _beschText(produkt.oberflaeche),
    _beschText(produkt.gewinde),
    _abmessung(produkt),
    _beschText(produkt.hersteller),
    _beschText(produkt.artikelnr),
  ];
}

/**
 * Baustellenstückliste als AoA (Array-of-Arrays) — Basis fuer CSV/Excel. Enthaelt je
 * Einbauteil-Position Art, Fertigmaß, Wandreferenz und die Einbauteil-IDs ([P-19]) sowie
 * Produkt und Auflösungsstatus, damit die Datei dieselbe Aussage traegt wie die Anzeige in
 * Modul 4 (kein Preis ohne eindeutige Zuordnung).
 *
 * Die Art wird mit SYMBOL UND KLARTEXT geschrieben ([P-19]) — eine CSV hat keine Farbe, und
 * genau darum darf die Kennzeichnung nie an der Farbe haengen.
 *
 * MENGENFASSUNG ([P-20]): `opts.fassung` waehlt zwischen der **berechneten** (Default) und der
 * **angepassten** Fassung. Die Datei benennt die gewaehlte Fassung in ihrem Kopf — eine
 * Stuecklistendatei, der man ihre Mengenfassung nicht ansieht, waere unbrauchbar. In der
 * angepassten Fassung traegt jede Position ihre wirksame Menge, die **berechnete steht in einer
 * eigenen Spalte daneben** (beide Werte gleichzeitig, [P-20]), und der Gesamtpreis folgt der
 * wirksamen Menge bei unveraendertem Einzelpreis. Nicht zuordenbare und unzulaessig
 * gespeicherte Uebersteuerungen stehen als eigene Kopfzeilen — benannt, nicht angewandt,
 * nicht geloescht. Die berechnete Fassung bleibt ausser der Kopfzeile unveraendert.
 *
 * KOMMENTAR ([P-20], #81): Die LETZTE Spalte fuehrt den in Modul 4 erfassten Kommentar der
 * Position — in BEIDEN Mengenfassungen mit demselben Inhalt, denn er haengt an der Position
 * und nicht an der Menge. Er wird ausschliesslich GELESEN und nichts daraus abgeleitet:
 * Mengen, Einzelpreise, Summen und alle uebrigen Spalten sind wertgleich zum Stand ohne
 * Kommentare. Die Spalte steht ANGEHAENGT — jede andere Stelle verschoebe die GP-Spalte und
 * damit die Summenzeilen. Eine Position ohne Kommentar hat eine LEERE Zelle (kein „–“).
 * Nicht zuordenbare und unzulaessig gespeicherte Kommentare stehen als eigene Kopfzeilen,
 * getrennt von den Mengenzeilen — benannt, nicht angewandt, nicht geloescht ([P-9]).
 * @param {object} w @param {object} eingaben
 * @param {{datum?:string, fassung?:string}} [opts] @param {object|null} [katalog]
 */
export function stuecklisteAoa(w, eingaben, opts = {}, katalog = null) {
  const kosten = eingaben.kosten || {}, projekt = eingaben.projekt || {};
  const cur = kosten.waehrung || "EUR";
  const fassung = normFassung(opts.fassung);
  const angepasst = fassung === "angepasst";
  // Die Ableitung bleibt unangetastet; die manuellen Mengen treten nur daneben. Summe und
  // Vollstaendigkeit werden aus GENAU DIESEN Zeilen gerechnet, damit die Summenzeile nie einen
  // anderen Mengenstand zeigt als die Tabelle darueber.
  const m = wirksameMengen(stuecklistePositionen(w, eingaben, katalog), kosten.mengen,
    { anwenden: angepasst });
  const rs = m.positionen;
  // Der Kommentar tritt NEBEN diese Zeilen: gelesen wird nur, gerechnet wird daran nichts.
  // Er ist von der Fassungswahl unabhaengig — er gehoert der Position, nicht der Menge.
  const kom = wirksameKommentare(rs, kosten.kommentare);
  const s = stuecklisteSumme(rs);
  const datum = opts.datum || _heute();
  const n2 = v => (v == null ? "" : +v.toFixed(2));

  const kopf = [
    ["SEMBLA – Baustellenstückliste (Einbauteile)"],
    ["Projekt", projekt.name || w.name || "SEMBLA-Projekt"],
    ["Wand", w.name || "Wandelement"],
    ["Maße", _fmt(w.length_mm / 1000, 3) + " × " + _fmt(w.height_mm / 1000, 2) + " m"],
    ["Datum", datum],
    ["Katalog", katalog ? (katalog.name || "Bauteilkatalog") : "kein Bauteilkatalog geladen"],
    ["Mengen", MENGEN_FASSUNG[fassung] + (angepasst
      ? " · " + m.anzahl + " von " + rs.length + " Position(en) manuell"
      : (m.gespeichert ? " · " + m.gespeichert + " gespeicherte Übersteuerung(en) NICHT angewandt" : ""))],
    ["Kennzeichnung", ART_KENNZEICHNUNG],
    // Eigene Zeile, bewusst NICHT in den Mengenvermerk gemischt: das sind zwei Aussagen.
    ["Kommentare", kom.anzahl + " von " + rs.length + " Position(en) kommentiert"],
  ];
  // Jede nicht anwendbare Uebersteuerung steht mit Kennung und Ursache als eigene Zeile —
  // eine Datei, die sie verschweigt, saehe vollstaendig aus, ohne es zu sein ([P-9]).
  for (const k of m.fremd) {
    kopf.push(["Übersteuerung nicht zuordenbar", k,
      "gehört zu keiner gerechneten Position – nicht angewandt, nicht gelöscht"]);
  }
  for (const u of m.ungueltig) {
    kopf.push(["Übersteuerung unzulässig", u.kennung,
      u.label + ": " + u.grund + " Es gilt die berechnete Menge."]);
  }
  // Dasselbe fuer die Kommentare — getrennt gehalten, damit nie offenbleibt, ob eine
  // Meldung die Menge oder den Kommentar betrifft.
  for (const k of kom.fremd) {
    kopf.push(["Kommentar nicht zuordenbar", k,
      "gehört zu keiner gerechneten Position – nicht angewandt, nicht gelöscht"]);
  }
  for (const u of kom.unzulaessig) {
    kopf.push(["Kommentar unzulässig gespeichert", u.kennung,
      u.label + ": " + u.grund + " Die Position bleibt ohne Kommentar."]);
  }

  const spalten = ["Einbauteil", "Art", "Fertigmaß (mm)", "Wand", "Einheit", "Menge", "Einbauteil-IDs",
    "EP (" + cur + ")", "GP (" + cur + ")", "Produkt (Katalog)", "Preisbasis", "Zuordnung",
    // ANGEHAENGT (s. o.): so bleiben die Indizes aller uebrigen Spalten und der Summenzeilen
    // unveraendert. Die Spalte gibt es IMMER — ein Spaltensatz, der davon abhaengt, ob jemand
    // kommentiert hat, waere maschinell nicht vergleichbar.
    "Kommentar",
    // Dahinter der Beschaffungsblock (#113) — aus demselben Grund angehaengt und aus
    // demselben Baustein wie in der Gesamtdatei.
    ...BESCHAFFUNG_SPALTEN];
  if (angepasst) spalten.splice(6, 0, "Menge berechnet", "Mengenherkunft");
  const zeilen = rs.map(r => {
    const z = [r.label, _artText(r), r.fertigmass_mm == null ? "" : r.fertigmass_mm,
      r.wand || "", r.unit, r.menge, r.ids.join(" "),
      n2(r.ep), n2(r.gp), r.produktId || "", r.preisbasis || "", r.statusText,
      kom.text[mengenKennung(r)] || "",
      // Der Block haengt am aufgeloesten PRODUKT, nicht an der Menge: er ist damit in beiden
      // Mengenfassungen wortgleich ([P-20]) — die Fassungs-`splice`s liegen alle davor.
      ...beschaffungZellen(r.produkt)];
    if (angepasst) z.splice(6, 0, r.__berechnet, r.__ueber == null ? "berechnet" : "manuell");
    return z;
  });
  const leer = new Array(angepasst ? 9 : 7).fill("");
  return [
    ...kopf, [], spalten, ...zeilen, [],
    ["Summe netto", ...leer, +s.summe.toFixed(2), "", "",
      s.vollstaendig ? "alle Positionen bepreist" : `unvollständig – ${s.bepreist} von ${s.bepreisbar} Positionen bepreist`],
    ["€/m² Wandfläche", ...leer, +(s.summe / wandflaeche(w)).toFixed(2)],
  ];
}

/** Kennzeichnung einer Zeile: Symbol + Klartext, leer bei Positionen ohne Stückart. */
function _artText(r) { return r && r.art ? r.art_symbol + " " + r.art_label : ""; }

/**
 * Erklaerung des Kennzeichnungsschluessels — identisch in Datei und Oberflaeche ([P-19]).
 * Drei Teilearten (Entscheid 2026-09-14); das Reststueck steht hier nicht mehr eigens,
 * es ist ein Standardteil (s. `teileart`).
 */
export const ART_KENNZEICHNUNG = ART_SYMBOL.standard + " " + ART_LABEL.standard + " · "
  + ART_SYMBOL.sonder + " " + ART_LABEL.sonder + " · " + ART_SYMBOL.norm + " " + ART_LABEL.norm
  + " · Einbauteil-ID: GS-k<Spannachse>.<Segment von unten>.<Stück von unten>";

/**
 * EINZELTEILLISTE der Gewindestangen als AoA ([P-19]): eine Zeile je real eingebautem
 * Stück, mit ID, Art, Fertigmaß, Wandreferenz und Einbauort (Spannachse, Segment, Höhenlage).
 * Damit bleibt jede aggregierte Position der Stückliste bis auf das Einzelteil auflösbar.
 *
 * Diese Liste ist von der Fassungswahl nach [P-20] ausdruecklich AUSGENOMMEN und traegt das
 * auch als Vermerk: sie fuehrt reale Einzelteile mit ihrer kanonischen ID, und eine manuelle
 * Menge liesse sich hier nur durch erfundene IDs abbilden ([P-19]/[P-9]).
 * @param {object} w @param {object} [eingaben] @param {{datum?:string}} [opts]
 */
export function einbauteileAoa(w, eingaben = {}, opts = {}) {
  const projekt = eingaben.projekt || {};
  const teile = einbauteile(w);
  return [
    ["SEMBLA – Einbauteile Gewindestangen (Baustellenstückliste)"],
    ["Projekt", projekt.name || w.name || "SEMBLA-Projekt"],
    ["Wand", w.name || "Wandelement"],
    ["Datum", opts.datum || _heute()],
    ["Mengen", EINZELTEIL_FASSUNG],
    ["Kennzeichnung", ART_KENNZEICHNUNG],
    [],
    ["Einbauteil-ID", "Kategorie", "Art", "Fertigmaß (mm)", "Wand", "Spannachse", "Segment",
      "Stück", "z unten (mm)", "z oben (mm)"],
    ...teile.map(t => [t.id, t.kategorie, ART_SYMBOL[t.art] + " " + ART_LABEL[t.art],
      t.fertigmass_mm, t.wand, "k" + t.k, t.segment, t.stueck, Math.round(t.z0_mm), Math.round(t.z1_mm)]),
    [],
    ["Einbauteile gesamt", teile.length],
  ];
}

/** Einzelteilliste der Gewindestangen direkt als CSV-Text. */
export function einbauteileCsv(w, eingaben = {}, opts = {}) {
  return aoaToCsv(einbauteileAoa(w, eingaben, opts));
}

/** AoA → CSV (Semikolon-getrennt, deutsch). */
export function aoaToCsv(aoa) {
  return aoa.map(r => r.map(c => {
    const s = String(c == null ? "" : c);
    return /[";\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }).join(";")).join("\n");
}

/**
 * Baustellenstückliste direkt als CSV-Text.
 * @param {object} w @param {object} eingaben
 * @param {{datum?:string, fassung?:string}} [opts] `fassung` s. `stuecklisteAoa` ([P-20])
 * @param {object|null} [katalog]
 */
export function stuecklisteCsv(w, eingaben, opts, katalog = null) {
  return aoaToCsv(stuecklisteAoa(w, eingaben, opts, katalog));
}

// ---------- Dateiformat der Stuecklisten (#135) ----------
//
// Jede tabellarische Stuecklistenausgabe entsteht wahlweise als CSV oder als echtes
// XLSX — aus DEMSELBEN AoA, an derselben Stelle, an der bisher nur `aoaToCsv` stand.
// Das Format ist reine VERPACKUNG: Inhalt, Mengenfassung, Preisoption, Kommentare,
// Warnungen, Summen und Reihenfolge sind in beiden Dateien wertgleich; es gibt keinen
// zweiten Mengen- oder Preisberechnungspfad. Die Wahl ist — wie die Mengenfassung
// ([P-20]) — eine Ausgabeentscheidung je Exportlauf und wird nirgends gespeichert.
// Im DIALOG (Modul 0) ist Excel bei jedem Oeffnen vorausgewaehlt (#135); der
// API-Standardwert bleibt bewusst `csv`, damit jeder bestehende Aufrufer ohne Angabe
// byte-gleich weiterlaeuft.

/** Formatwahl normalisieren: `'xlsx'` oder `'csv'` (Default, auch ohne Angabe). */
export function normDateiformat(v) { return String(v) === "xlsx" ? "xlsx" : "csv"; }

/** Baustellenstückliste als XLSX — Optionen wie `stuecklisteCsv` ([P-20]/#135). */
export function stuecklisteXlsx(w, eingaben, opts, katalog = null) {
  return aoaToXlsx(stuecklisteAoa(w, eingaben, opts, katalog), { blatt: "Baustellenstückliste" });
}

/** Einzelteilliste der Gewindestangen als XLSX (#135). */
export function einbauteileXlsx(w, eingaben = {}, opts = {}) {
  return aoaToXlsx(einbauteileAoa(w, eingaben, opts), { blatt: "Einbauteile Gewindestangen" });
}

// ---------- Gesamtstueckliste ueber die aktiven Projektstufen (#44) ----------

/**
 * Datei-Ableitung der GESAMTSTÜCKLISTE einer Projektstufe.
 *
 * Uebergeben wird das fertige Datenobjekt aus `sembla-gesamtstueckliste.gesamtDaten()` — diese
 * Datei rechnet daran NICHTS nach und importiert das Modul bewusst nicht (die Ableitung liest
 * `stuecklistePositionen` von hier; die umgekehrte Abhaengigkeit waere ein Zirkel). Damit gibt es
 * genau einen Mengenpfad: Oberflaeche und Datei sehen dasselbe Objekt.
 *
 * Der PREISSCHALTER blendet ausschliesslich Einzelpreis, Gesamtpreis und Summenbetrag aus.
 * Mengen, Einbauteil-IDs und der Vollstaendigkeitsstand bleiben unveraendert — eine Liste ohne
 * Preise ist dieselbe Liste.
 *
 * KEINE WANDHERKUNFT (#81). Die frueher mitgefuehrte Spalte „Wände (Herkunft)“ ist ersatzlos
 * entfallen: welche Wand welchen Anteil an einer aggregierten Position hat, wird auf diesem Blatt
 * nicht gebraucht — dieselbe Begruendung, mit der #62 die Einbauteil-IDs aus dem Modul-4-Blatt
 * genommen hat. Die Aufloesbarkeit selbst bleibt vollstaendig: `daten.positionen[].herkunft` und
 * die qualifizierten IDs (Wand-ID:ID) stehen unveraendert in der Ableitung, sie werden hier nur
 * nicht mehr ausgegeben.
 *
 * MENGENFASSUNG ([P-20], #81): Welche der beiden Fassungen die Datei traegt, steht bewusst
 * NICHT in `opts`, sondern in der uebergebenen Ableitung (`daten.fassung`) — sonst koennte der
 * Kopfvermerk von den Zahlen abweichen, die darunter stehen. In der angepassten Fassung traegt
 * jede Zeile die wirksame Menge und die berechnete in einer eigenen Spalte daneben; nicht
 * anwendbare Uebersteuerungen stehen MIT WANDBEZUG als eigene Kopfzeilen — benannt, nicht
 * angewandt, nicht geloescht ([P-9]). Die berechnete Fassung bleibt ausser der Kopfzeile
 * unveraendert.
 *
 * @param {object} daten Ergebnis von `gesamtDaten()`
 * @param {{preise?:boolean, datum?:string}} [opts]
 */
export function gesamtstuecklisteAoa(daten, opts = {}) {
  const preise = opts.preise !== false;
  const cur = daten.waehrung || "EUR";
  const b = daten.bezug || {};
  const n2 = v => (v == null ? "" : +v.toFixed(2));
  const mengen = daten.mengen
    || { fassung: "berechnet", anzahl: 0, gespeichert: 0, fremd: [], ungueltig: [] };
  // Manuelle Mengen der GESCHOSSEBENE ([P-20], #81). Sie sind eine EIGENE Herkunft und werden
  // getrennt gezaehlt und benannt — ein Satz, der beides vermischte, waere unwahr. Auf
  // Gebaeude- und Projektebene ist `mengen.ebene` null; dort bleibt das Blatt byte-gleich.
  const eb = (mengen.ebene && mengen.ebene.gespeichert) ? mengen.ebene : null;
  const fassung = normFassung(daten.fassung || mengen.fassung);
  const angepasst = fassung === "angepasst";
  const kopf = [
    ["SEMBLA – " + daten.titel],
    ["Ebene", daten.ebene_label],
    ["Projekt", b.projekt || ""],
  ];
  if (b.gebaeude) kopf.push(["Gebäude", b.gebaeude]);
  if (b.geschoss) kopf.push(["Geschoss", b.geschoss]);
  if (b.wand) kopf.push(["Wand", b.wand]);
  kopf.push(["Datum", opts.datum || _heute()]);
  kopf.push(["Katalog", daten.katalog ? (daten.katalog.name || "Bauteilkatalog") : "kein Bauteilkatalog geladen"]);
  kopf.push(["Wände", daten.quellen.length + " von " + daten.waende.length]);
  kopf.push(["Vollständigkeit", _standTextDatei(daten)]);
  // Die Mengenfassung gehoert in den Kopf: eine Stuecklistendatei, der man ihre Fassung
  // nicht ansieht, ist unbrauchbar ([P-20]). Gezaehlt werden BEIDE Groessen ehrlich — die
  // betroffenen Zeilen der Aggregation und die manuellen Mengen der einzelnen Waende.
  const zeilenManuell = daten.positionen.filter(r => r.manuell).length;
  kopf.push(["Mengen", MENGEN_FASSUNG[fassung] + (angepasst
    ? " · " + zeilenManuell + " von " + daten.positionen.length + " Zeile(n) betroffen, "
      + mengen.anzahl + " manuelle Menge(n) aus den Wänden"
    : (mengen.gespeichert
      ? " · " + mengen.gespeichert + " gespeicherte Übersteuerung(en) NICHT angewandt" : ""))]);
  // Zweite Zeile, bewusst NICHT in die erste gemischt: Wand- und Geschossherkunft sind zwei
  // Aussagen, und die Zahl der einen darf nicht als die der anderen lesbar sein.
  if (eb) {
    const zeilenEbene = daten.positionen.filter(r => r.manuell_ebene).length;
    kopf.push(["Mengen Geschoss", eb.fassung === "angepasst"
      ? zeilenEbene + " von " + daten.positionen.length + " Zeile(n) mit manueller Menge "
        + "des Geschosses (" + eb.gespeichert + " gespeichert)"
      : eb.gespeichert + " gespeicherte Übersteuerung(en) des Geschosses NICHT angewandt"]);
  }
  kopf.push(["Kennzeichnung", ART_KENNZEICHNUNG]);
  // Jede Luecke steht als eigene Zeile mit Projektpfad und Ursache — eine unvollstaendige
  // Datei sagt, WELCHE Wand fehlt und warum, statt still weniger zu zeigen.
  for (const l of daten.luecken) kopf.push(["Lücke", l.pfad || "", l.grund]);
  // Nicht anwendbare Uebersteuerungen stehen MIT WANDBEZUG: ueber mehrere Waende hinweg
  // waere die Kennung allein nicht auflösbar. Sie sind bewusst KEINE „Lücke“ — es fehlt
  // keine Wand —, werden aber genauso benannt und nie angewandt.
  for (const f of mengen.fremd) {
    kopf.push(["Übersteuerung nicht zuordenbar", f.wand || "", f.kennung,
      "gehört zu keiner gerechneten Position dieser Wand – nicht angewandt, nicht gelöscht"]);
  }
  for (const u of mengen.ungueltig) {
    kopf.push(["Übersteuerung unzulässig", u.wand || "", u.kennung,
      u.label + ": " + u.grund + " Es gilt die berechnete Menge."]);
  }
  // Dasselbe fuer die GESCHOSSEBENE — ohne Wandbezug, weil sie keiner Wand gehoert. Getrennt
  // benannt, damit nie offenbleibt, welche Ebene eine Meldung betrifft ([P-9]).
  if (eb) {
    for (const f of eb.fremd) {
      kopf.push(["Geschoss-Übersteuerung nicht zuordenbar", "", f,
        "gehört zu keiner gerechneten Position dieser Ebene – nicht angewandt, nicht gelöscht"]);
    }
    for (const u of eb.ungueltig) {
      kopf.push(["Geschoss-Übersteuerung unzulässig", "", u.kennung,
        u.label + ": " + u.grund + " Es gilt die berechnete Menge."]);
    }
    for (const d of eb.mehrdeutig) {
      kopf.push(["Geschoss-Übersteuerung mehrdeutig", "", d.kennung,
        d.label + ": " + d.zeilen + " Zeilen tragen diese Positionskennung – "
        + "nicht angewandt, nicht gelöscht; es gilt die berechnete Menge."]);
    }
  }

  // Entscheid 2026-09-14: KEINE Einbauteil-IDs mehr in den Gesamtdateien — hunderte
  // „Wand-ID:GS-k…"-Eintraege je Zelle machten die Datei unlesbar (dieselbe Begruendung wie
  // die entfallene Wandherkunft, #81). Vollstaendig bleiben die IDs in der Einzelteilliste
  // der Wandebene und im Zeichnungsblatt ([P-19]); die interne Aggregation fuehrt sie weiter.
  const spalten = ["Einbauteil", "Art", "Fertigmaß (mm)", "Einheit", "Menge",
    "Produkt (Katalog)", "Zuordnung",
    // Die Kommentarspalte gibt es im GLEICHEN Format wie in der Wanddatei, aber stets LEER
    // (Entscheid zu #81 und vom 2026-09-14): Kommentare sind Wandangaben, eine Zeile steht
    // hier fuer mehrere Waende, und zusammengefuehrt wird nichts. Die Spalte steht trotzdem
    // IMMER — ein ebenenabhaengiger Spaltensatz waere maschinell nicht vergleichbar.
    "Kommentar",
    // Derselbe Beschaffungsblock wie in der Wanddatei (#113): dieselben Ueberschriften in
    // derselben Reihenfolge, weil beide aus DEMSELBEN Baustein kommen.
    ...BESCHAFFUNG_SPALTEN];
  // Beide Werte gleichzeitig ([P-20]): die wirksame Menge in „Menge“, die berechnete
  // daneben — Wortlaut wie in der Wanddatei, damit beide Blaetter gleich zu lesen sind.
  // Eingefuegt wird unmittelbar hinter „Menge“ (Index 4), unabhaengig davon, welche
  // Spalten danach folgen; „Mengenherkunft“ unterscheidet manuell/berechnet und hat mit
  // der entfallenen Wandherkunft (#81) nichts zu tun.
  if (angepasst) spalten.splice(5, 0, "Menge berechnet", "Mengenherkunft");
  // EP/GP stehen unmittelbar VOR „Produkt (Katalog)“ — der Index folgt der Breite der
  // Fassung (ohne Einbauteil-IDs eine Spalte frueher als bis 2026-09-14).
  if (preise) spalten.splice(angepasst ? 7 : 5, 0, "EP (" + cur + ")", "GP (" + cur + ")");

  const zeilen = daten.positionen.map(r => {
    const z = [r.label, r.art ? r.art_symbol + " " + r.art_label : "",
      r.fertigmass_mm == null ? "" : r.fertigmass_mm, r.unit, r.menge,
      r.produktId || "", r.statusText,
      // Kommentarzelle — stets leer (s. Spaltenkommentar oben).
      "",
      // Das aufgeloeste Produkt reist seit #113 durch das Falten mit; alle Positionen einer
      // gefalteten Zeile teilen es zwingend (`_faltSchluessel` enthaelt `produktId`).
      ...beschaffungZellen(r.produkt)];
    // Die Herkunft nennt die EBENE, auf der uebersteuert wurde — sonst saehe eine
    // Geschossuebersteuerung wie eine der Waende aus ([P-20]).
    if (angepasst) {
      z.splice(5, 0, r.menge_berechnet,
        r.manuell_ebene ? "manuell (Geschoss)" : (r.manuell ? "manuell" : "berechnet"));
    }
    if (preise) z.splice(angepasst ? 7 : 5, 0, n2(r.ep), n2(r.gp));
    return z;
  });

  const aoa = [...kopf, [], spalten, ...zeilen];
  if (preise) {
    // Ohne Gesamtbetrag (kein bepreiste Position oder uneinheitliche Waehrung) steht dort
    // ausdruecklich KEINE 0,00 — sondern der Grund.
    const s = daten.summe;
    const betrag = daten.betragMoeglich ? +s.summe.toFixed(2)
      : (daten.waehrungKonflikt ? "kein Gesamtbetrag – uneinheitliche Währung" : "kein Gesamtbetrag – keine Position bepreist");
    // Der Betrag steht unter SEINER Spalte, egal wie breit die Fassung die Tabelle macht.
    const summenzeile = new Array(spalten.length).fill("");
    summenzeile[0] = "Summe netto (" + cur + ")";
    summenzeile[spalten.indexOf("GP (" + cur + ")")] = betrag;
    // Der Vollstaendigkeitsvermerk steht unter „Zuordnung“ und wird NAMENTLICH adressiert:
    // an der letzten Spalte haengend wanderte er mit jedem angehaengten Block mit (#113).
    summenzeile[spalten.indexOf("Zuordnung")] = s.vollstaendig ? "alle Positionen bepreist"
      : `unvollständig – ${s.bepreist} von ${s.bepreisbar} Positionen bepreist`;
    aoa.push([]);
    aoa.push(summenzeile);
  }
  return aoa;
}

/** Vollstaendigkeitssatz der Datei — dieselbe Aussage wie in der Oberflaeche. */
function _standTextDatei(daten) {
  return daten.vollstaendig
    ? `vollständig – ${daten.quellen.length} von ${daten.waende.length} Wänden enthalten`
    : `UNVOLLSTÄNDIG – ${daten.quellen.length} von ${daten.waende.length} Wänden enthalten, ${daten.luecken.length} Lücke(n)`;
}

/** Gesamtstückliste einer Projektstufe direkt als CSV-Text. */
export function gesamtstuecklisteCsv(daten, opts = {}) {
  return aoaToCsv(gesamtstuecklisteAoa(daten, opts));
}

/** Gesamtstückliste als XLSX — Optionen wie `gesamtstuecklisteCsv` (#135). */
export function gesamtstuecklisteXlsx(daten, opts = {}) {
  return aoaToXlsx(gesamtstuecklisteAoa(daten, opts), { blatt: "Gesamtstückliste" });
}

// ---------- Einkaufsliste je Katalogprodukt (#113) ----------
//
// Wer bestellt, denkt nicht in Einbaustellen, sondern in ARTIKELN: dasselbe Katalogprodukt
// steht in der Gesamtstückliste ueber mehrere Waende und mehrere Einbaustellen verteilt in
// mehreren Zeilen und muesste von Hand zusammengezaehlt werden. Die Einkaufsliste faltet
// genau diese Zeilen ein zweites Mal — je KATALOGPRODUKT statt je Einbaustelle — und stellt
// den Beschaffungsblock daneben.
//
// GERECHNET WIRD HIER NICHTS. Quelle sind ausschliesslich die bereits gefalteten Zeilen aus
// `gesamtDaten()` (`daten.positionen`): das nach [P-14] aufgeloeste `produkt`, die Einheit,
// die wirksame Menge, die Bezeichnung der Einbaustelle und der Zuordnungsgrund. Es gibt keine
// zweite Preis-, Mengen- oder Produktaufloesung — und die bestehende Gesamtdatei wird nicht
// angefasst.
//
// KEIN PREISTEIL. Die Liste fuehrt keine EP/GP-Spalten und keinen Gesamtbetrag; `opts.preise`
// wirkt auf sie deshalb NICHT (der Schalter blendet in der Gesamtdatei Preise aus, hier gibt
// es keine). Eine Einkaufsliste ist eine Bestellunterlage, keine Kostenaufstellung.
//
// ZWEITER KOPFBAUER, mit Absicht. Der Blattbezug entsteht hier ein zweites Mal aus DENSELBEN
// `daten`-Feldern, statt ihn mit `gesamtstuecklisteAoa` zu teilen: jene Datei muss byte-gleich
// bleiben, und ein gemeinsamer Baustein haette sie angefasst. Dass beide Koepfe wortgleich
// sind, ist deshalb im Regressionstest festgehalten und nicht im Code verdrahtet.

/**
 * Ueberschrift des Artikelteils — Produkt, Einheit, Menge, Teileart, Herkunft, dann der
 * Beschaffungsblock. Die TEILEART (#126) steht auch hier: eine Artikelzeile hat immer ein
 * aufgeloestes Produkt, sie ist also stets Standardteil oder Normteil; Sonderteile haben
 * kein Katalogprodukt und stehen vollstaendig im Klaerungsblock.
 */
export const EINKAUF_SPALTEN = [
  "Produkt-ID (Katalog)",
  "Einheit",
  "Menge",
  "Art",
  "Einbaustellen",
  // Derselbe eine Baustein wie in beiden Stuecklistendateien (#113) — eine zweite
  // Spaltenliste waere genau der Drift, den [P-6] ausschliesst.
  ...BESCHAFFUNG_SPALTEN,
];

/** Titel des Blocks der nicht bestellbaren Positionen — Wortlaut aus dem Issue (#113). */
export const KLAERUNG_TITEL = "Klärung vor der Bestellung nötig";

/** Ueberschrift des Klaerungsblocks: die Position bleibt vollstaendig erkennbar. */
export const KLAERUNG_SPALTEN = ["Einbauteil", "Art", "Fertigmaß (mm)", "Einheit", "Menge", "Zuordnung"];

/**
 * Summierte Menge einer Artikelzeile — dieselbe Glaettung wie beim Falten der Gesamtstückliste.
 *
 * Bewusste WIEDERHOLUNG von `_summeMenge` aus `sembla-gesamtstueckliste.js`: jene Datei
 * importiert von hier (`stuecklistePositionen`/`wirksameMengen`/`normFassung`), der umgekehrte
 * Import waere ein Zirkel. Die Regel ist eine Zeile und steht darum lieber zweimal, als dass
 * die Modulgrenze faellt.
 */
function _einkaufMenge(werte) {
  const s = werte.reduce((a, v) => a + v, 0);
  return Number.isInteger(s) ? s : Math.round(s * 1e6) / 1e6;
}

/**
 * EINKAUFSLISTE (Beschaffung) einer Projektstufe als AoA — je Zeile genau ein Katalogprodukt.
 *
 * Gefaltet wird ueber Produkt-Kennung UND Einheit: [P-14] rechnet Einheiten nicht um
 * (`Stk↔Stk`, `m↔m`), also bleiben verschiedene Einheiten desselben Produkts zwingend zwei
 * Zeilen. Die Reihenfolge ist das ERSTE AUFTRETEN in `daten.positionen` — dieselbe
 * Bestimmtheit, mit der `gesamtDaten()` faltet; es entsteht keine zweite Sortierachse und
 * keine Abhaengigkeit von der Umgebung (kein `localeCompare`).
 *
 * Positionen OHNE eindeutig aufgeloestes Produkt verschwinden nie: sie stehen einzeln — nicht
 * aggregiert, damit jeder Grund bei seiner Position bleibt — im benannten Block
 * „Klärung vor der Bestellung nötig“ mit ihrem unveraenderten `statusText` ([P-9]).
 *
 * @param {object} daten Ergebnis von `gesamtDaten()`
 * @param {{datum?:string}} [opts] `preise` wirkt hier ausdruecklich NICHT (s. o.)
 */
export function einkaufslisteAoa(daten, opts = {}) {
  const b = daten.bezug || {};
  const positionen = daten.positionen || [];
  const mengen = daten.mengen
    || { fassung: "berechnet", anzahl: 0, gespeichert: 0, fremd: [], ungueltig: [] };
  const eb = (mengen.ebene && mengen.ebene.gespeichert) ? mengen.ebene : null;
  const fassung = normFassung(daten.fassung || mengen.fassung);
  const angepasst = fassung === "angepasst";

  // SCHLANKER Kopf (Entscheid 2026-09-14): die Einkaufsliste ist die massgebliche
  // Bestellunterlage und traegt nur den Blattbezug, das Datum, die Mengenfassung und die
  // Vollstaendigkeit. Entfallen sind „Grundlage", „Ebene", „Katalog" und „Wände" — der Bezug
  // steht in den Ortszeilen, und eine unvollstaendige Datei sagt es in der Vollstaendigkeit
  // samt Luecken weiterhin ausdruecklich ([P-9]).
  const kopf = [
    ["SEMBLA – Einkaufsliste (Beschaffung)"],
    ["Projekt", b.projekt || ""],
  ];
  if (b.gebaeude) kopf.push(["Gebäude", b.gebaeude]);
  if (b.geschoss) kopf.push(["Geschoss", b.geschoss]);
  if (b.wand) kopf.push(["Wand", b.wand]);
  kopf.push(["Datum", opts.datum || _heute()]);
  kopf.push(["Vollständigkeit", _standTextDatei(daten)]);
  // WORTGLEICH zur Gesamtstückliste ([P-20]): eine Bestellunterlage, der man ihre
  // Mengenfassung nicht ansieht, waere unbrauchbar — und zwei Dateien desselben Laufs, die
  // sie verschieden benennen, waeren schlimmer als gar keine Angabe.
  const zeilenManuell = positionen.filter(r => r.manuell).length;
  kopf.push(["Mengen", MENGEN_FASSUNG[fassung] + (angepasst
    ? " · " + zeilenManuell + " von " + positionen.length + " Zeile(n) betroffen, "
      + mengen.anzahl + " manuelle Menge(n) aus den Wänden"
    : (mengen.gespeichert
      ? " · " + mengen.gespeichert + " gespeicherte Übersteuerung(en) NICHT angewandt" : ""))]);
  if (eb) {
    const zeilenEbene = positionen.filter(r => r.manuell_ebene).length;
    kopf.push(["Mengen Geschoss", eb.fassung === "angepasst"
      ? zeilenEbene + " von " + positionen.length + " Zeile(n) mit manueller Menge "
        + "des Geschosses (" + eb.gespeichert + " gespeichert)"
      : eb.gespeichert + " gespeicherte Übersteuerung(en) des Geschosses NICHT angewandt"]);
  }
  // Eine unvollstaendige Bestellunterlage sagt, WELCHE Wand fehlt und warum — sonst bestellt
  // jemand eine Menge, der eine Wand fehlt.
  for (const l of daten.luecken) kopf.push(["Lücke", l.pfad || "", l.grund]);

  /** @type {Map<string, {produktId:string|null, unit:string, produkt:any, mengen:number[], stellen:string[]}>} */
  const artikel = new Map();
  const klaerung = [];
  for (const p of positionen) {
    // Ohne eindeutig aufgeloestes Produkt gibt es nichts zu bestellen — und nichts zu raten:
    // die Position wandert unveraendert in den Klaerungsblock ([P-9]/[P-14]).
    if (!p.produkt) { klaerung.push(p); continue; }
    const k = (p.produktId == null ? "" : String(p.produktId)) + " " + String(p.unit);
    let a = artikel.get(k);
    if (!a) {
      a = { produktId: p.produktId, unit: p.unit, produkt: p.produkt, mengen: [], stellen: [] };
      artikel.set(k, a);
    }
    a.mengen.push(p.menge);
    // Dieselbe Einbaustelle kann ueber verschiedene Fertigmaße mehrfach auftreten; genannt
    // wird sie einmal, in der Reihenfolge ihres ersten Auftretens.
    if (!a.stellen.includes(p.label)) a.stellen.push(p.label);
  }

  const zeilen = [...artikel.values()].map((a) => {
    // Teileart aus dem aufgeloesten Produkt (#126): Norm-Feld gefuellt -> Normteil, sonst
    // Standardteil. Eine Artikelzeile ohne Produkt gibt es nicht (s. Klaerungsblock).
    const art = teileart(null, a.produkt);
    return [
      a.produktId || "", a.unit, _einkaufMenge(a.mengen),
      art ? ART_SYMBOL[art] + " " + ART_LABEL[art] : "",
      a.stellen.join(" · "),
      ...beschaffungZellen(a.produkt),
    ];
  });

  const klaerBlock = [[], [KLAERUNG_TITEL], ["",
    "Diese Positionen sind nicht bestellbar, weil ihnen kein eindeutiges Katalogprodukt "
    + "zugeordnet ist ([P-14]). Darunter fallen auch nachrichtliche Mengen ([A-6]) und "
    + "Positionen mit Menge 0. Sie werden nie weggelassen und nie geraten — der Grund steht "
    + "unverändert in der Spalte „Zuordnung“."]];
  if (!klaerung.length) {
    klaerBlock.push(["", "keine – jede Position ist einem Katalogprodukt zugeordnet"]);
  } else {
    klaerBlock.push(KLAERUNG_SPALTEN.slice());
    for (const p of klaerung) {
      klaerBlock.push([p.label, _artText(p), p.fertigmass_mm == null ? "" : p.fertigmass_mm,
        p.unit, p.menge, p.statusText]);
    }
  }

  return [...kopf, [], EINKAUF_SPALTEN.slice(), ...zeilen, ...klaerBlock];
}

/** Einkaufsliste einer Projektstufe direkt als CSV-Text. */
export function einkaufslisteCsv(daten, opts = {}) {
  return aoaToCsv(einkaufslisteAoa(daten, opts));
}

/**
 * Datei-Buendel der gewaehlten Projektstufe fuer den zentralen ZIP-Export.
 *
 * ZWEI Dateien (#113): die Gesamtstückliste je Einbaustelle und daneben die Einkaufsliste je
 * Katalogprodukt. Beide entstehen aus DEMSELBEN `daten`-Objekt — es wird nichts nachgerechnet.
 * @param {object} daten @param {{preise?:boolean, datum?:string, rumpf?:string, format?:string}} [opts]
 *   `format` waehlt das Dateiformat der Gesamtstückliste (#135): `'csv'` (Default) oder
 *   `'xlsx'` — gleicher Inhalt, gleiche Ableitung, nur die Verpackung wechselt.
 * @returns {Array<{name:string,data:string|Uint8Array}>}
 */
export function gesamtstuecklisteDateien(daten, opts = {}) {
  const rumpf = sicherName(opts.rumpf || daten.titel);
  const xlsx = normDateiformat(opts.format) === "xlsx";
  return [
    // Index 0: bei CSV BYTE-GLEICH der bisherige Stand — die Einkaufsliste tritt daneben,
    // nie an seine Stelle. Bei XLSX (#135) derselbe AoA, nur als Excel-Paket.
    xlsx
      ? { name: rumpf + ".xlsx", data: gesamtstuecklisteXlsx(daten, opts) }
      : { name: rumpf + ".csv", data: gesamtstuecklisteCsv(daten, opts) },
    // Dieselben Daten, je Katalogprodukt statt je Einbaustelle (#113). Derselbe Rumpf haelt
    // die beiden Dateien im ZIP beieinander und schliesst eine Namenskollision aus.
    // Die Einkaufsliste bleibt bewusst CSV: #135 nennt genau die Stuecklistenausgaben
    // (Baustellen-, Gesamt-, Matrix-Stückliste) — die Bestellunterlage gehoert nicht dazu.
    { name: rumpf + "_Einkaufsliste.csv", data: einkaufslisteCsv(daten, opts) },
  ];
}

// ---------- Matrix-Stückliste Wand × Artikel (#132) ----------
//
// Die Projekt- und Baustellenleitung will einer GESAMTMENGE ansehen, aus welchen Waenden
// und Geschossen sie stammt. Die Matrix pivotiert dafuer die bereits gefalteten Zeilen aus
// `gesamtDaten()`: eine ZEILE je Wand, eine SPALTE je gefalteter Position (Artikel bzw.
// Bauteillaenge/Fertigmass), nach jedem Geschoss eine Zwischensumme, am Ende die
// Gesamtsumme der Ebene.
//
// GERECHNET WIRD HIER NICHTS. Quelle sind ausschliesslich `daten.positionen` (die kanonisch
// gefalteten Zeilen samt Baugruppenaufloesung, #44/#94) und deren `herkunft` je Wand — genau
// die Aufloesbarkeit, die die Aggregation ohnehin mitfuehrt. Es entsteht keine zweite Mengen-,
// Produkt- oder Preisaufloesung, und die bestehende Gesamt- und Einkaufsdatei bleiben
// unveraendert daneben stehen (#132: zusaetzliche, eigenstaendige Ausgabe).
//
// SPALTE = GEFALTETE ZEILE. Jede Spalte entspricht exakt einer Zeile der Gesamtstückliste
// (`_faltSchluessel`: Stuecklistenschluessel, Einheit, Stueckart, Fertigmass, Produkt, Status,
// EP). Gleich bezeichnete Teile mit verschiedenem Fertigmass bleiben damit zwingend getrennt,
// und die Gesamtsummenzeile IST `p.menge` — die Spaltensumme entspricht der kanonischen
// Gesamtstückliste per Konstruktion, nicht per Nachrechnung.
//
// LUECKEN WERDEN NIE ZUR NULL. Eine Wand ohne ableitbare Stueckliste steht als eigene Zeile
// mit benanntem Grund und LEEREN Artikelzellen; die 0 ist den gerechneten Waenden vorbehalten
// (nicht vorkommende Kombination). Zusaetzlich steht jede Luecke wie in den anderen Dateien
// im Kopf ([P-9]).

/** Feste fuehrende Spalten der Matrix — die Wandreferenz (#132). Die Nummer ist seit [L-14]
 * die FESTE Wandnummer aus der Projektmappe (je Gebaeude eindeutig) — dieselbe Zahl, die die
 * Lageplan-Blase und der Wandname `Wand_<Kuerzel>-<Nr>` tragen. Nur ein Ref ohne Nummer
 * (Altaufrufer) faellt auf die laufende Zaehlung je Geschoss zurueck. */
export const MATRIX_KOPFSPALTEN = ["Gebäude", "Geschoss", "Wand", "Nr. (Lageplan)", "Stand"];

/** Wortlaut der Summenzeilen — klar benannt, wie das Issue es verlangt (#132). */
export const MATRIX_ZWISCHENSUMME = "Zwischensumme Geschoss";
export const MATRIX_GESAMTSUMME = "Gesamtsumme";

/**
 * Eindeutige Spaltentitel der Artikel — Bezeichnung, Fertigmass und Einheit. Reicht das nicht
 * (zwei gefaltete Zeilen mit gleicher Bezeichnung, gleichem Fertigmass und gleicher Einheit,
 * etwa verschiedene Produkte/Status), wird DETERMINISTISCH nachgeschaerft statt still
 * zusammengeworfen: erst um die Produkt-Kennung, zuletzt um die laufende Spaltennummer.
 * @param {Array<object>} positionen gefaltete Zeilen aus `gesamtDaten()`
 * @returns {string[]}
 */
export function matrixSpaltenTitel(positionen) {
  const stufe1 = positionen.map((p) => p.label
    + (p.fertigmass_mm == null ? "" : " " + p.fertigmass_mm + " mm")
    + " (" + p.unit + ")");
  const zaehle = (arr) => arr.reduce((m, t) => m.set(t, (m.get(t) || 0) + 1), new Map());
  let n = zaehle(stufe1);
  const stufe2 = stufe1.map((t, i) => (n.get(t) > 1 && positionen[i].produktId)
    ? t + " · " + positionen[i].produktId : t);
  n = zaehle(stufe2);
  return stufe2.map((t, i) => (n.get(t) > 1 ? t + " · Spalte " + (i + 1) : t));
}

/** Dieselbe Glaettung wie beim Falten (s. `_einkaufMenge` — gleicher bewusster Doppelgaenger). */
function _matrixMenge(werte) {
  const s = werte.reduce((a, v) => a + v, 0);
  return Number.isInteger(s) ? s : Math.round(s * 1e6) / 1e6;
}

/**
 * MATRIX-STÜCKLISTE Wand × Artikel einer Projektstufe als AoA (#132).
 *
 * Zeilenstruktur: je Wand des Umfangs eine Zeile in der kanonischen Mappenreihenfolge,
 * nach jedem Geschoss die benannte Zwischensumme, am Ende die benannte Gesamtsumme der
 * Ebene. Zellen: die Menge der Wand an dieser Spalte; 0 fuer eine gerechnete Wand ohne
 * diesen Artikel; LEER fuer eine Wand mit Luecke (nie eine stille Nullmenge).
 *
 * @param {object} daten Ergebnis von `gesamtDaten()`
 * @param {{datum?:string}} [opts] `preise` wirkt hier NICHT — die Matrix ist eine Mengen-,
 *   keine Kostenaufstellung (dieselbe Abgrenzung wie die Einkaufsliste, #113/#132)
 */
export function matrixStuecklisteAoa(daten, opts = {}) {
  const b = daten.bezug || {};
  const positionen = daten.positionen || [];
  const fassung = normFassung(daten.fassung || (daten.mengen && daten.mengen.fassung));

  // Schlanker Kopf nach dem Muster der Einkaufsliste: Blattbezug, Datum, Mengenfassung,
  // Vollstaendigkeit — Projekt und Ausgabe sind damit eindeutig identifiziert (#132).
  const kopf = [
    ["SEMBLA – Matrix-Stückliste Wand × Artikel"],
    ["Projekt", b.projekt || ""],
  ];
  if (b.gebaeude) kopf.push(["Gebäude", b.gebaeude]);
  if (b.geschoss) kopf.push(["Geschoss", b.geschoss]);
  if (b.wand) kopf.push(["Wand", b.wand]);
  kopf.push(["Datum", opts.datum || _heute()]);
  kopf.push(["Mengen", MENGEN_FASSUNG[fassung]]);
  kopf.push(["Vollständigkeit", _standTextDatei(daten)]);
  // Jede Luecke mit Projektpfad und Ursache — sie steht ZUSAETZLICH an ihrer Wandzeile.
  for (const l of daten.luecken) kopf.push(["Lücke", l.pfad || "", l.grund]);

  // Zellen je Wand und Spalte aus der Herkunft der gefalteten Zeilen — die Aufloesbarkeit,
  // die die Aggregation ohnehin traegt. Mehrere Positionen derselben Wand in derselben
  // gefalteten Zeile (gleicher Faltschluessel) summieren sich wie beim Falten selbst.
  /** @type {Map<string, number[]>} wandId -> Mengenliste je Spaltenindex */
  const zellen = new Map();
  positionen.forEach((p, j) => {
    for (const h of p.herkunft || []) {
      let z = zellen.get(h.wandId);
      if (!z) { z = new Array(positionen.length).fill(0); zellen.set(h.wandId, z); }
      z[j] = _matrixMenge([z[j], h.menge]);
    }
  });

  // Welche Wand gerechnet ist, sagen die QUELLEN; den Grund einer Luecke die Lueckenliste.
  const gerechnet = new Set((daten.quellen || []).map((q) => q.wandId));
  const luecke = new Map();
  for (const l of daten.luecken) if (l.wandId) luecke.set(l.wandId, l.grund);

  const spalten = [...MATRIX_KOPFSPALTEN, ...matrixSpaltenTitel(positionen)];
  const zeilen = [];
  /** @type {Map<string, {gebaeude:string, geschoss:string, mengen:number[][]}>} */
  const geschossSummen = new Map();
  let vorigesGeschoss = null;
  const nummer = new Map();   // laufende Nummer je Geschoss (kanonische Mappenreihenfolge)

  const zwischensumme = (gid) => {
    const g = geschossSummen.get(gid);
    if (!g) return;
    zeilen.push([g.gebaeude, g.geschoss, MATRIX_ZWISCHENSUMME + " „" + g.geschoss + "“", "", "",
      ...positionen.map((_, j) => _matrixMenge(g.mengen.map((z) => z[j])))]);
  };

  for (const ref of daten.waende || []) {
    const gid = ref.geschossId == null ? "" : String(ref.geschossId);
    if (vorigesGeschoss !== null && gid !== vorigesGeschoss) zwischensumme(vorigesGeschoss);
    vorigesGeschoss = gid;
    const nr = (nummer.get(gid) || 0) + 1;
    nummer.set(gid, nr);
    const ok = gerechnet.has(ref.wandId);
    const zelle = zellen.get(ref.wandId) || new Array(positionen.length).fill(0);
    zeilen.push([
      ref.gebaeude || "", ref.geschoss || "", ref.name, ref.nr ?? nr,
      ok ? "" : "LÜCKE – " + (luecke.get(ref.wandId) || "Wandstückliste nicht ableitbar."),
      // Leere Zellen einer Luecken-Wand: sie geht NIE als stille Null in die Summen ein.
      ...(ok ? zelle : new Array(positionen.length).fill("")),
    ]);
    // Die Zwischensumme gibt es fuer JEDES Geschoss — auch eines, dessen Waende alle
    // Luecken sind (dann 0: genau so viel traegt es zur Gesamtsumme bei; die Luecken
    // selbst stehen benannt an Zeile und Kopf, nichts geht still als Null ein).
    let g = geschossSummen.get(gid);
    if (!g) { g = { gebaeude: ref.gebaeude || "", geschoss: ref.geschoss || "", mengen: [] }; geschossSummen.set(gid, g); }
    if (ok) g.mengen.push(zelle);
  }
  if (vorigesGeschoss !== null) zwischensumme(vorigesGeschoss);

  // Gesamtsumme der Ebene = `p.menge` der gefalteten Zeile — exakt die kanonische
  // Gesamtstückliste, per Konstruktion und nicht per Nachrechnung (#132).
  zeilen.push(["", "", MATRIX_GESAMTSUMME + " " + (daten.ebene_label || ""), "", "",
    ...positionen.map((p) => p.menge)]);

  return [...kopf, [], spalten, ...zeilen];
}

/** Matrix-Stückliste einer Projektstufe direkt als CSV-Text. */
export function matrixStuecklisteCsv(daten, opts = {}) {
  return aoaToCsv(matrixStuecklisteAoa(daten, opts));
}

/** Matrix-Stückliste als XLSX — Optionen wie `matrixStuecklisteCsv` (#132/#135). */
export function matrixStuecklisteXlsx(daten, opts = {}) {
  return aoaToXlsx(matrixStuecklisteAoa(daten, opts), { blatt: "Matrix-Stückliste" });
}

// ---------- Zuschnittliste (Latten) ----------

/**
 * Latten-Zuschnittliste als CSV aus dem Aufbau-Layout. Je Einbaustueck stehen Fertigmaß,
 * Ausgangsprodukt und die Art (`standard`/`sonder`) in der Zeile ([Z-2]/[Z-4]) — ein
 * Sonderzuschnitt ist damit auch in der Datei sichtbar gekennzeichnet.
 * @param {object} w @param {object} eingaben @param {object|null} [katalog]
 */
export function zuschnittCsv(w, eingaben, katalog = null) {
  const spec = katalog ? produktSpezifikation(eingaben, katalog) : null;
  const A = berechneAufbau(w, eingaben.aufbau || {}, spec ? spec.latte : null);
  const rows = [["achse_x_cm", "segment", "y0_cm", "y1_cm", "fertigmass_cm", "ausgangsprodukt_cm", "art"]];
  A.batt.axes.forEach(a => a.segments.forEach((sg, i) => rows.push(
    [a.x_cm, i + 1, sg.y0_cm, sg.y1_cm, sg.len_cm, sg.quelle_cm == null ? "" : sg.quelle_cm,
     sg.art === "sonder" ? "Sonderzuschnitt" : (sg.art === "standard" ? "Standard" : "kein Ausgangsprodukt")])));
  return rows.map(r => r.join(";")).join("\n") + "\n";
}

// ---------- IFC ----------

/** IFC4-Text des Wandelements. */
export function ifcText(w, opts) { return wandelementToIfc(w, opts); }

// ---------- Montageanleitung (selbsttragendes HTML) ----------
// Ereignis-/baugruppenbasiert: die gesamte Ableitung UND die Zeichenbausteine liegen in
// sembla-montage.js (DOM-frei) — dieselben Funktionen nutzt die Vorschau in Modul 5.
// Hier steht bewusst KEINE eigene Zeichenlogik mehr (kein Drift, kein Duplikat).

/**
 * Vollstaendige, selbsttragende Montageanleitung als HTML-Dokument (A4, druckbar).
 * @param {object} w Wandelement (Single Source of Truth)
 * @param {object} [eingaben] Eingaben-Modell (genutzt: `projekt` fuer den Projektbezug)
 * @param {object|null} [katalog] zugeordneter Katalog — nur fuer die Rangfolge der
 *   Stangenfarben ([D-4], `stangenKatalogLaengen`); ohne ihn gilt die Auswahl der Wand
 */
export function montageHtml(w, eingaben = {}, katalog = null) {
  return montageDokument(w, eingaben, _stangenOpts(katalog));
}

/** Katalog-Standardlaengen als Laufzeitangabe fuer Montage/Zeichnung ([D-4]); leer -> keine. */
function _stangenOpts(katalog) {
  const l = katalog ? stangenKatalogLaengen(katalog) : [];
  return l.length ? { stangen_laengen_mm: l } : {};
}

// ---------- Technische Zeichnung (SVG + druckbares HTML) ----------
// Reine Delegation an sembla-zeichnung.js: dieselbe Zeichen-/Blattableitung nutzt die
// Vorschau in Modul 7 ([D-6]). Hier steht KEINE eigene Zeichenlogik, und es gibt kein
// jsPDF/Fremd-Lib — das druckbare HTML liefert per „Als PDF speichern" das A3-/A4-Blatt.
// Die Darstellungsoptionen kommen aus `eingaben.zeichnung` (Modul 7, [D-7]).

/**
 * Wandabwicklung als eigenstaendige, masstabsgetreue SVG-Datei (mm-Masse, 1:x).
 * @param {object} w Wandelement (Single Source of Truth) @param {object} [eingaben]
 * @param {object|null} [katalog] nur fuer die Rangfolge der Stangenfarben ([D-4])
 */
export function zeichnungSvgText(w, eingaben = {}, katalog = null) {
  return zeichnungSvgDatei(w, eingaben, { ...optionenAusEingaben(eingaben), ..._stangenOpts(katalog) });
}

/**
 * Komplettes Zeichnungsblatt (Zeichnung, Tabellen, Legende, Planungshinweise,
 * Schriftfeld) als selbsttragendes, druckbares HTML-Dokument.
 * @param {object} w Wandelement @param {object} [eingaben]
 * @param {object|null} [katalog] nur fuer die Rangfolge der Stangenfarben ([D-4])
 */
export function zeichnungHtml(w, eingaben = {}, katalog = null) {
  return zeichnungDokument(w, eingaben, { ...optionenAusEingaben(eingaben), ..._stangenOpts(katalog) });
}

// ---------- Statischer Nachweis (selbsttragendes HTML) ----------
// Quelle ist AUSSCHLIESSLICH der volle Schermer-Nachweis (sembla-statik.js): Geometrie,
// Oeffnungszahl und Wandtyp aus dem Wandelement, Kennwerte aus `eingaben.statik` — beides
// ueber nachweisParams(), also dieselbe Abbildung wie in Modul 3. Das vereinfachte
// Auslegungsmodell aus sembla-engine.js wird hier bewusst NICHT verwendet.

const _pct = u => _fmt((isFinite(u) ? u : 0) * 100, 1) + " %";
const _esc = s => String(s == null ? "" : s).replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));

/** Kennwert-Gruppen fuer die Dokumentation der verwendeten Eingangswerte: [key, Label, Einheit]. */
const KENNWERT_GRUPPEN = [
  ["Material / Bibliothek", [
    ["f_k", "Wanddruckfestigkeit f<sub>k</sub>", "N/mm²"], ["gamma_w", "Wichte γ<sub>w</sub>", "kN/m³"],
    ["gammaM_wand", "γ<sub>M</sub> Wand", "–"], ["v_Rd", "v<sub>Rd</sub> Plattenschub", "kN/m"],
    ["mu_k", "Reibbeiwert μ<sub>k</sub>", "–"], ["gamma_mu", "γ<sub>M,μ</sub>", "–"]]],
  ["Gewindestange", [
    ["stab", "Auswahl", "–"], ["As", "A<sub>s</sub>", "mm²"], ["fyk_Stab", "f<sub>yk</sub>", "N/mm²"],
    ["fub_Stab", "f<sub>ub</sub>", "N/mm²"], ["gamma_s", "γ<sub>s</sub>", "–"]]],
  ["Lasten — Wind &amp; DIN 4103-1", [
    ["wlz", "Windzone", "–"], ["qpFaktor", "q<sub>p</sub>-Faktor", "–"], ["cpe10", "c<sub>pe,10</sub>", "–"],
    ["torDominant", "Torsituation", "–"], ["gammaQ", "γ<sub>Q</sub>", "–"],
    ["q1_I", "q₁ Kat. I", "kN/m"], ["q1_II", "q₁ Kat. II", "kN/m"], ["a_4103", "Angriffshöhe a", "m"]]],
  ["Vorspannung", [
    ["e_m", "Regelraster e", "m"], ["F0", "Anfangskraft F₀", "kN/Stab"], ["deltaF", "Verlust ΔF/F₀", "–"],
    ["F_inf_min", "Untergrenze F<sub>inf</sub>", "kN/Stab"], ["gammaP_fav", "γ<sub>P,fav</sub>", "–"],
    ["gammaP_sup", "γ<sub>P,sup</sub>", "–"]]],
  ["Prüfwerte Biegung §6.2", [
    ["Nv1", "P1 · N<sub>v</sub>", "kN/m"], ["mRk1", "P1 · m<sub>Rk</sub>", "kNm/m"],
    ["Nv2", "P2 · N<sub>v</sub>", "kN/m"], ["mRk2", "P2 · m<sub>Rk</sub>", "kNm/m"],
    ["Nv3", "P3 · N<sub>v</sub>", "kN/m"], ["mRk3", "P3 · m<sub>Rk</sub>", "kNm/m"]]],
  ["Spannsystem-Bauteile", [
    ["b_Steg", "Steg-Breite b<sub>Steg</sub>", "mm"], ["b_KpO", "Kopfplatte b", "mm"], ["t_KpO", "Kopfplatte t", "mm"],
    ["b_FpU", "Fußplatte b", "mm"], ["t_FpU", "Fußplatte t", "mm"], ["fyk_Platte", "f<sub>yk</sub> Platte", "N/mm²"],
    ["gammaM0", "γ<sub>M0</sub>", "–"], ["gammaM2", "γ<sub>M2</sub>", "–"], ["k2_SK", "k₂ Sechskant", "–"],
    ["k2_Senk", "k₂ Senk", "–"], ["L_Mutter_min", "Mutter L<sub>min</sub>", "mm"],
    ["L_Mutter_vorh", "Mutter L<sub>vorh</sub>", "mm"], ["l_Platte", "Auflagerlänge l<sub>P</sub>", "mm"]]],
  ["Deckenanschluss (Winkel)", [["eW_Winkel", "Winkelabstand e<sub>W</sub>", "m"]]],
  ["Transport / Hebezustand (Zusatz, nicht Gutachten)", [
    ["rho", "Wichte ρ", "kN/m³"], ["fy", "Streckgrenze f<sub>y</sub>", "N/mm²"], ["gammaG", "γ<sub>G</sub>", "–"],
    ["dyn", "dyn. Beiwert", "–"], ["nAnker", "Anschlagpunkte", "Stk"], ["blechB_mm", "Blech b", "mm"],
    ["blechT_mm", "Blech t", "mm"], ["hebelBlech_m", "Hebelarm Blech", "m"]]],
];

/** Kennwert lesbar darstellen (Auswahlen als Klartext). */
function _kennwert(key, val) {
  if (val == null || val === "") return "—";
  if (key === "torDominant") return val === "dominant" || val === true ? "dominante Öffnung (0,9·c<sub>pe</sub>)" : "geschlossen (±0,2)";
  if (key === "wlz") return "WLZ " + _esc(val);
  if (key === "stab") return _esc(val) + " · 8.8";
  const n = +val;
  return isFinite(n) ? _fmt(n, Number.isInteger(n) ? 0 : 3) : _esc(val);
}

/** Ergebnis-Block: Titel + Zeilen + Auslastung. */
function _nwBlock(titel, ok, rows, eta, hinweis) {
  const w = Math.min(100, Math.round((isFinite(eta) ? eta : 0) * 100));
  const bar = eta == null ? "" :
    `<div class="bar"><div style="width:${w}%;background:${eta <= 1 + 1e-9 ? "#1e7d44" : "#c9461c"}"></div></div>`
    + `<div class="eta">η = ${_pct(eta)}${eta <= 1 + 1e-9 ? "" : " · Nachweis NICHT erfüllt"}</div>`;
  return `<div class="nw"><div class="nwtop"><b>${titel}</b><span class="badge ${ok ? "ok" : "no"}">${ok ? "OK" : "NICHT OK"}</span></div>`
    + `<table class="kv">${rows.map(r => `<tr><td>${r[0]}</td><td>${r[1]}</td></tr>`).join("")}</table>`
    + bar + (hinweis ? `<div class="hint">${hinweis}</div>` : "") + "</div>";
}

/**
 * Statischer Nachweis als selbsttragendes, druckbares HTML-Dokument (PDF-fähig).
 * Voller Schermer-Nachweis aus sembla-statik.js — KEIN Rückgriff auf das vereinfachte
 * Engine-Modell. Prüfpflichtige Planungshilfe, ersetzt keine geprüfte Einzelstatik.
 * @param {object} w Wandelement (Single Source of Truth: Geometrie/Öffnungen/Wandtyp)
 * @param {object} eingaben Eingaben-Modell (genutzt: `statik`, `projekt`)
 * @param {{datum?:string}} [opts]
 */
export function nachweisHtml(w, eingaben, opts = {}) {
  const eing = eingaben || {};
  const s = eing.statik || {}, projekt = eing.projekt || {};
  const p = nachweisParams(w, s);
  const r = nachweise(p);
  const wd = r.wand, sp = r.spann, tr = r.transport, oe = r.oeffnungen, V = wd.vor;
  const datum = opts.datum || _heute();
  const titel = "SEMBLA Statischer Nachweis — " + (w.name || "Wandelement");
  const wandtyp = p.mitWind ? "Innenwand mit Wind (C<sub>pi</sub>)" : "Innenwand ohne Wind";

  let b = `<h1>${_esc(titel)}</h1>`;
  b += `<div class="warn"><b>Prüfpflichtige Planungshilfe.</b> Dieses Dokument ist eine
    <b>Planungshilfe</b> und <b>prüfpflichtig</b>: Es ersetzt <b>keine geprüfte Einzelstatik</b> und
    keinen Prüfbericht. Alle Werte sind vor der Ausführung durch eine / einen Tragwerksplaner*in
    zu prüfen und freizugeben. Verankerung, Anschlagmittel und Deckenwinkel sind gesondert nachzuweisen.</div>`;
  b += `<p class="src">Grundlage: Gutachten Prof. Schermer (Az. 2025_7001 Rev 01) · Z-3.15-2157 ·
    DIN EN 1996-1-1 · DIN 4103-1 · DIN EN 1991-1-4. Erzeugt vom zentralen Export der SEMBLA
    Planungs-Suite am ${_esc(datum)} aus dem vollen Nachweismodell (Modul 3).</p>`;

  b += `<div class="summe ${r.ok ? "ok" : "no"}"><b>${r.ok ? "Nachweis erfüllt" : "Nachweis NICHT erfüllt"}</b>
    · η<sub>max,gesamt</sub> = ${_pct(r.eta_max_gesamt)} · Wand ${_pct(wd.eta_max)} · Spannsystem ${_pct(sp.eta_max)}</div>`;

  // --- Projekt / Geometrie (aus dem Wandelement) ---
  b += "<h2>Projekt</h2><table class=\"kv\">"
    + `<tr><td>Projekt</td><td>${_esc(projekt.name || w.name || "SEMBLA-Projekt")}</td></tr>`
    + `<tr><td>Bauherrenschaft</td><td>${_esc(projekt.bauherr || "—")}</td></tr>`
    + `<tr><td>Planverfasser</td><td>${_esc(projekt.planverfasser || "—")}</td></tr>`
    + `<tr><td>Phase · Plan-Nr. · Index</td><td>${_esc(projekt.phase || "—")} · ${_esc(projekt.plan_nr || "—")} · ${_esc(projekt.index || "—")}</td></tr>`
    + "</table>";

  b += "<h2>Geometrie (aus dem Wandelement)</h2><table class=\"kv\">"
    + `<tr><td>Wandelement</td><td>${_esc(w.name || "Wandelement")}</td></tr>`
    + `<tr><td>Wandhöhe h</td><td>${_fmt(p.h_m)} m</td></tr>`
    + `<tr><td>Wandlänge l</td><td>${_fmt(p.L_m, 3)} m</td></tr>`
    + `<tr><td>Wanddicke t</td><td>${_fmt(p.t_m, 3)} m</td></tr>`
    + `<tr><td>Anzahl Öffnungen</td><td>${p.n_oeff}</td></tr>`
    + `<tr><td>Wandtyp (Windsituation)</td><td>${wandtyp}</td></tr>`
    + "</table>"
    + `<div class="hint">Geometrie, Öffnungszahl und Wandtyp stammen unveränderlich aus dem
       Wandelement (Single Source of Truth) und werden hier nur gelesen.</div>`;

  // --- Verwendete Kennwerte (aus eingaben.statik) ---
  b += "<h2>Verwendete Kennwerte (Eingaben Modul 3)</h2>";
  for (const [gruppe, keys] of KENNWERT_GRUPPEN) {
    b += `<h3>${gruppe}</h3><table class="kv">`
      + keys.map(([k, label, unit]) => `<tr><td>${label}</td><td>${_kennwert(k, s[k])}${unit && unit !== "–" ? " " + unit : ""}</td></tr>`).join("")
      + "</table>";
  }

  // --- Zwischenwerte ---
  b += "<h2>Lasten &amp; Vorspannung</h2><table class=\"kv\">"
    + `<tr><td>q<sub>b</sub> · q<sub>p</sub></td><td>${_fmt(wd.lasten.qb)} · ${_fmt(wd.lasten.qp)} kN/m²</td></tr>`
    + `<tr><td>C<sub>pi</sub> · w<sub>i</sub></td><td>${_fmt(wd.lasten.Cpi)} · ${_fmt(wd.lasten.w_i)} kN/m²</td></tr>`
    + `<tr><td>w<sub>Ed</sub> (Wind, ${p.mitWind ? "leitend" : "nicht angesetzt"})</td><td>${_fmt(wd.lasten.w_Ed)} kN/m²</td></tr>`
    + `<tr><td>F<sub>∞</sub> = F₀·(1−ΔF)</td><td>${_fmt(V.F_infty)} kN/Stab ${V.F_inf_ok ? "≥ F<sub>inf,min</sub> ✓" : "&lt; F<sub>inf,min</sub> ⚠"}</td></tr>`
    + `<tr><td>N<sub>v,fav</sub> · N<sub>v,sup</sub></td><td>${_fmt(V.Nv_fav, 1)} · ${_fmt(V.Nv_sup, 1)} kN/m</td></tr>`
    + `<tr><td>m<sub>Ed</sub> · v<sub>Ed</sub> (maßgebend)</td><td>${_fmt(wd.schnitt.mEd)} kNm/m · ${_fmt(wd.schnitt.vEd)} kN/m</td></tr>`
    + "</table>";

  // --- Ergebnisse Wand ---
  b += "<h2>Kompaktnachweis Wand</h2>";
  const bWarn = wd.biegung.interpol === "above"
    ? `N<sub>v,fav</sub> = ${_fmt(wd.biegung.Nv, 1)} kN/m über Prüfbereich (≤ ${_fmt(wd.biegung.NvMax, 0)}); m<sub>Rk</sub> auf obersten Prüfwert gekappt.`
    : wd.biegung.interpol === "below"
      ? `N<sub>v,fav</sub> = ${_fmt(wd.biegung.Nv, 1)} kN/m unter Prüfbereich (≥ ${_fmt(wd.biegung.NvMin, 0)}); Extrapolation — Wert prüfen.`
      : "";
  b += _nwBlock("1 · Biegung Wandmitte", wd.biegung.ok, [
    ["m<sub>Ed</sub>", _fmt(wd.biegung.m_Ed) + " kNm/m"],
    ["m<sub>Rk</sub> (interpol. §6.2 bei N<sub>v,fav</sub> = " + _fmt(wd.biegung.Nv, 1) + ")", _fmt(wd.biegung.m_Rk) + " kNm/m"],
    ["m<sub>Rd</sub> = m<sub>Rk</sub>/γ<sub>M</sub>", _fmt(wd.biegung.m_Rd) + " kNm/m"],
  ], wd.biegung.eta, bWarn);
  b += _nwBlock("2 · Schub (Platte)", wd.schub.ok, [
    ["v<sub>Ed</sub>", _fmt(wd.schub.v_Ed) + " kN/m"],
    ["v<sub>Rd</sub> (Gutachten §6.3)", _fmt(wd.schub.v_Rd) + " kN/m"],
  ], wd.schub.eta);
  b += _nwBlock("3 · Druckrand-Spannung", wd.druck.ok, [
    ["σ<sub>Ed</sub>", _fmt(wd.druck.sig_Ed) + " N/mm²"],
    ["σ<sub>Rd</sub> = f<sub>k</sub>/γ<sub>M</sub>", _fmt(wd.druck.sig_Rd) + " N/mm²"],
  ], wd.druck.eta);
  b += _nwBlock("4 · Bodenanschluss — Reibung", wd.boden.ok, [
    ["μ<sub>d</sub> = μ<sub>k</sub>/γ<sub>M,μ</sub>", _fmt(wd.boden.mu_d, 3)],
    ["N<sub>Ed</sub> = N<sub>v,sup</sub> + γ<sub>w</sub>·t·h", _fmt(wd.boden.N_Ed) + " kN/m"],
    ["V<sub>Rd</sub> = μ<sub>d</sub>·N<sub>Ed</sub>", _fmt(wd.boden.V_Rd) + " kN/m"],
    ["V<sub>Ed</sub>", _fmt(wd.boden.V_Ed) + " kN/m"],
  ], wd.boden.eta);
  b += `<div class="nw"><div class="nwtop"><b>5 · Deckenanschluss — Winkel</b><span class="badge ok">Übergabe Stahlbau</span></div>`
    + `<table class="kv"><tr><td>Winkelabstand e<sub>W</sub></td><td>${_fmt(wd.winkel.eW)} m</td></tr>`
    + `<tr><td>V<sub>Winkel</sub> = v<sub>Ed</sub>·e<sub>W</sub></td><td>${_fmt(wd.winkel.V_Winkel)} kN/Winkel</td></tr>`
    + `<tr><td>Anzahl Winkel je Wand</td><td>${wd.winkel.n_Winkel} Stk</td></tr></table>`
    + `<div class="hint">Anschlusskraft wird an den Stahlbau übergeben; Nachweis Winkel + Verankerung separat.</div></div>`;

  // --- Ergebnisse Spannsystem ---
  b += "<h2>Kompaktnachweis Spannsystem</h2>";
  b += `<p class="src">L<sub>span</sub> = ${_fmt(sp.L_span, 0)} mm · F<sub>t,Ed</sub> = F₀·γ<sub>P,sup</sub> = ${_fmt(sp.stange.Ft_Ed)} kN/Stab</p>`;
  b += _nwBlock("1 · Gewindestange (Zug, EC3-Schraube)", sp.stange.eta <= 1, [
    ["F<sub>t,Ed</sub>", _fmt(sp.stange.Ft_Ed) + " kN"],
    ["F<sub>t,Rd</sub> = k₂,SK·f<sub>ub</sub>·A<sub>s</sub>/γ<sub>M2</sub>", _fmt(sp.stange.Ft_Rd) + " kN"],
  ], sp.stange.eta);
  b += _nwBlock("1b · Gewindestange (Fließen, maßgebend)", sp.stangeYield.eta <= 1, [
    ["F<sub>t,Ed</sub>", _fmt(sp.stangeYield.Ft_Ed) + " kN"],
    ["F<sub>t,Rd</sub> = A<sub>s</sub>·f<sub>yk</sub>/γ<sub>s</sub>", _fmt(sp.stangeYield.Ft_Rd) + " kN"],
  ], sp.stangeYield.eta);
  b += _nwBlock("2 · Spannschraube oben (Sechskant)", sp.spannSK.eta <= 1, [
    ["F<sub>t,Ed</sub>", _fmt(sp.spannSK.Ft_Ed) + " kN"],
    ["F<sub>t,Rd</sub> (k₂ = " + _fmt(p.k2_SK, 2) + ")", _fmt(sp.spannSK.Ft_Rd) + " kN"],
  ], sp.spannSK.eta);
  b += _nwBlock("3 · Schraube unten (Sechskant, maßgebend)", sp.untenSK.eta <= 1, [
    ["Sechskant η (k₂ = " + _fmt(p.k2_SK, 2) + ")", _pct(sp.untenSK.eta)],
    ["Senkschraube η (k₂ = " + _fmt(p.k2_Senk, 2) + ")", _pct(sp.untenSenk.eta)],
  ], sp.untenSK.eta, "Senkschraube nur zulässig, wenn deren η ≤ 100 %.");
  b += _nwBlock("4 · Kopfplatte oben (Biegung)", sp.kopfplatte.eta <= 1, [
    ["σ<sub>Ed</sub>", _fmt(sp.kopfplatte.sig_Ed) + " N/mm²"],
    ["σ<sub>Rd</sub> = f<sub>yk</sub>/γ<sub>M0</sub>", _fmt(sp.kopfplatte.sig_Rd) + " N/mm²"],
  ], sp.kopfplatte.eta);
  b += _nwBlock("5 · Fußplatte unten (Biegung)", sp.fussplatte.eta <= 1, [
    ["σ<sub>Ed</sub>", _fmt(sp.fussplatte.sig_Ed) + " N/mm²"],
    ["σ<sub>Rd</sub> = f<sub>yk</sub>/γ<sub>M0</sub>", _fmt(sp.fussplatte.sig_Rd) + " N/mm²"],
  ], sp.fussplatte.eta);
  b += _nwBlock("6 · Teilflächenpressung Stein unter Platte", sp.steinPressung.eta <= 1, [
    ["F = F₀·γ<sub>P,sup</sub>", _fmt(sp.steinPressung.F) + " kN"],
    ["A = 2·b<sub>Steg</sub>·l<sub>P</sub>", _fmt(sp.steinPressung.A, 0) + " mm²"],
    ["σ<sub>Ed</sub> = F/A", _fmt(sp.steinPressung.sig_Ed) + " N/mm²"],
    ["σ<sub>Rd</sub> = f<sub>k</sub>/γ<sub>M</sub> (β = 1,0)", _fmt(sp.steinPressung.sig_Rd) + " N/mm²"],
  ], sp.steinPressung.eta);
  b += `<div class="nw"><div class="nwtop"><b>7 · Kopplungsmutter</b><span class="badge ${sp.mutter.ok ? "ok" : "no"}">${sp.mutter.ok ? "erfüllt" : "NICHT erfüllt"}</span></div>`
    + `<table class="kv"><tr><td>L<sub>vorh</sub> ≥ L<sub>min</sub></td><td>${_fmt(sp.mutter.L_vorh, 0)} ≥ ${_fmt(sp.mutter.L_min, 0)} mm</td></tr></table></div>`;

  // --- Stäbe / Transport ---
  b += "<h2>Vorspannstäbe (Regelbereich)</h2><table class=\"kv\">"
    + `<tr><td>Regelstäbe n = l/e</td><td>${oe.n_regel} Stk</td></tr>`
    + `<tr><td>Zusatzstäbe an Öffnungen</td><td>${oe.n_zusatz} Stk</td></tr>`
    + `<tr><td>Gesamt</td><td>${oe.n_gesamt} Stk · ${oe.ankerplatten} Ankerplatten · ${oe.muttern} Muttern</td></tr>`
    + "</table>";
  b += "<h2>Transport / Hebezustand <span class=\"zusatz\">(Planungshilfe, nicht Gutachten)</span></h2>";
  b += _nwBlock("Hebezustand", tr.ok, [
    ["n<sub>Ed</sub> = ρ·t·h", _fmt(tr.nEd) + " kN/m"],
    ["G<sub>Ek</sub> = n<sub>Ed</sub>·L/n", _fmt(tr.GEk) + " kN"],
    ["G<sub>Ed</sub> = γ<sub>G</sub>·dyn·G<sub>Ek</sub>", _fmt(tr.GEd) + " kN"],
    ["erf. Anschlagmittel", "≥ " + _fmt(tr.GEd_kg, 0) + " kg"],
    ["σ<sub>Ed</sub> Blech = M<sub>Ed</sub>/W", _fmt(tr.sigma, 0) + " N/mm²"],
  ], tr.util);

  b += `<div class="warn"><b>Hinweis.</b> Rechenkern portiert aus der geprüften Arbeitsmappe
    „SEMBLA_Wand_Statik_v01". Materialkennwerte sind vom Statiker zu bestätigen. Dieses Protokoll ist
    eine <b>prüfpflichtige Planungshilfe</b> und kein Standsicherheitsnachweis im Sinne der Bauordnung.</div>`;

  return `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>${_esc(titel)}</title><style>
    body{font-family:system-ui,Arial,sans-serif;color:#1c2430;max-width:900px;margin:0 auto;padding:16px;font-size:13px;line-height:1.45}
    h1{font-size:18px;margin:0 0 10px} h2{font-size:14px;margin:20px 0 8px;color:#333;border-bottom:1px solid #e5e7eb;padding-bottom:3px}
    h3{font-size:12px;margin:12px 0 4px;color:#6b7682;text-transform:uppercase;letter-spacing:.5px}
    table.kv{width:100%;border-collapse:collapse;font-size:12.5px;margin:0 0 6px}
    table.kv td{padding:3px 2px;border-bottom:1px solid #eef0f3;vertical-align:top}
    table.kv td:last-child{text-align:right;font-variant-numeric:tabular-nums;font-weight:600;white-space:nowrap}
    .warn{border:1px solid #c9461c;background:#fdf1ec;color:#7d2a10;border-radius:8px;padding:10px 12px;margin:10px 0;font-size:12.5px}
    .src{font-size:11.5px;color:#6b7682;margin:6px 0}
    .summe{border-radius:8px;padding:9px 12px;margin:12px 0;font-size:13.5px}
    .summe.ok{background:#e3f5ea;color:#1e7d44} .summe.no{background:#fbe6dd;color:#c9461c}
    .nw{border:1px solid #e5e7eb;border-radius:8px;padding:9px 11px;margin:8px 0;page-break-inside:avoid}
    .nwtop{display:flex;justify-content:space-between;align-items:center;margin-bottom:5px}
    .badge{border-radius:20px;padding:2px 9px;font-size:11px;font-weight:700}
    .badge.ok{background:#e3f5ea;color:#1e7d44} .badge.no{background:#fbe6dd;color:#c9461c}
    .bar{height:7px;border-radius:5px;background:#eceef1;overflow:hidden;margin-top:6px}.bar>div{height:100%}
    .eta{font-size:11.5px;color:#6b7682;margin-top:3px}
    .hint{font-size:11px;color:#6b7682;margin-top:5px;line-height:1.5}
    .zusatz{text-transform:none;font-weight:400;color:#6b7682;font-size:12px}
    @media print{ body{padding:0} }
  </style></head><body>${b}</body></html>`;
}

// ---------- Datei-Bündel für den ZIP-Export ----------

/** Aktuelles Datum (de-DE) — hier ausgelagert, damit Tests es ueberschreiben koennen. */
function _heute() { try { return new Date().toLocaleDateString("de-DE"); } catch { return ""; } }

/**
 * Alle waehlbaren Ausgabe-Dateien fuer ein Projekt bauen.
 * @param {{name:string,wandelement:object,eingaben:object}} projekt (aus store.projektObjekt)
 * @param {string[]} auswahl Schluessel: 'projekt','stueckliste','montage','zeichnung','nachweis','ifc','zuschnitt'
 * @param {object|null} [katalog] geladener Bauteilkatalog — Preisquelle der Stückliste
 *   ([P-14]). Ohne Katalog entsteht die Datei weiterhin, aber ohne Preise und mit
 *   benanntem Grund je Position (nie mit Nullpreisen).
 * @param {{fassung?:string, format?:string}} [opts] Mengenfassung der Stückliste ([P-20]):
 *   `'berechnet'` (Default, auch ohne Angabe) oder `'angepasst'`; `format` das Dateiformat
 *   der Stuecklisten (#135): `'csv'` (Default) oder `'xlsx'`. Beides sind
 *   Ausgabeentscheidungen je Exportlauf und werden nirgends gespeichert.
 * @returns {Array<{name:string,data:string|Uint8Array}>}
 */
export function baueDateien(projekt, auswahl, katalog = null, opts = {}) {
  const w = projekt.wandelement, eingaben = projekt.eingaben;
  const base = sicherName(projekt.name || w.name);
  const set = new Set(auswahl);
  const files = [];
  if (set.has("projekt")) files.push({ name: "Projekt_" + base + ".json", data: JSON.stringify(projekt, null, 2) });
  if (set.has("stueckliste")) {
    // Zwei Dateien aus EINER Ableitung ([P-19]): die aggregierte Baustellenstückliste und die
    // Einzelteilliste mit den IDs. Beide lesen dieselbe Einbauteilliste — es gibt keinen
    // zweiten Mengen- oder Identitätspfad. Die Fassungswahl nach [P-20] wirkt allein auf die
    // aggregierte Liste; die Einzelteilliste bleibt abgeleitet und sagt das (EINZELTEIL_FASSUNG).
    // Das Dateiformat (#135) gilt fuer BEIDE — die Einzelteilliste gehoert laut Issue zur
    // Baustellenstückliste; der AoA-Inhalt ist in CSV und XLSX wertgleich.
    const fassung = normFassung(opts.fassung);
    if (normDateiformat(opts.format) === "xlsx") {
      files.push({ name: "Baustellenstueckliste_" + base + ".xlsx",
        data: stuecklisteXlsx(w, eingaben, { fassung }, katalog) });
      files.push({ name: "Einbauteile_Gewindestangen_" + base + ".xlsx", data: einbauteileXlsx(w, eingaben) });
    } else {
      files.push({ name: "Baustellenstueckliste_" + base + ".csv",
        data: stuecklisteCsv(w, eingaben, { fassung }, katalog) });
      files.push({ name: "Einbauteile_Gewindestangen_" + base + ".csv", data: einbauteileCsv(w, eingaben) });
    }
  }
  if (set.has("zuschnitt")) files.push({ name: "Zuschnittliste_Latten_" + base + ".csv", data: zuschnittCsv(w, eingaben, katalog) });
  if (set.has("montage")) files.push({ name: "Montageanleitung_" + base + ".html", data: montageHtml(w, eingaben, katalog) });
  if (set.has("zeichnung")) {
    // Zwei Dateien aus EINER Ableitung: masstabsgetreues SVG + druckbares Blatt ([D-6]).
    files.push({ name: "Zeichnung_" + base + ".svg", data: zeichnungSvgText(w, eingaben, katalog) });
    files.push({ name: "Zeichnung_" + base + ".html", data: zeichnungHtml(w, eingaben, katalog) });
  }
  if (set.has("nachweis")) files.push({ name: "Statischer_Nachweis_" + base + ".html", data: nachweisHtml(w, eingaben) });
  if (set.has("ifc")) files.push({ name: base + ".ifc", data: ifcText(w) });
  return files;
}
