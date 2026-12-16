// SEMBLA — Prüfhinweise einer Wand und ihre Prüfvermerke ([P-25], Felix Bauroth 06./10.11.2026).
//
// Ein PRÜFHINWEIS ist ein Befund des Rechenkerns, der KEIN Baubarkeitsausschluss ist, aber von
// Hand geprüft werden soll (z. B. Rückfall der festen Stangenfolge [Z-9], Randfeld des
// Deckenanschlusses [A-26]/[A-27], ungehaltene Steine bei manuellen Spannachsen [V-9]). Er
// bleibt stehen, solange die Ursache besteht — daran ändert dieser Baustein nichts. Neu ist der
// PRÜFVERMERK: wer den Hinweis geprüft hat, markiert ihn mit Kürzel und Datum als „geprüft".
//
// Gespeichert wird der Vermerk am Wandelement im OPTIONALEN Feld `pruefvermerke` — einem Array
// aus `{ art, fingerabdruck, kuerzel, datum }`, höchstens ein Eintrag je Hinweisart. Ein
// Altbestand ohne das Feld hat nichts geprüft; es wird nichts migriert und nichts erfunden
// (kein Schema- und kein Formatsprung, `PROJEKT_VERSION` bleibt 2).
//
// Der FINGERABDRUCK bindet den Vermerk an genau den geprüften Stand: Hinweisart, die
// vollständigen Befunddaten des Rechenkerns und die Wandgeometrie (Länge, Höhe, Öffnungen,
// Staffelungen, Verzahnungen, Ausgleichslage). Ändert sich eines davon, passt der Vermerk nicht
// mehr und der Hinweis ist wieder AKTIV. Geraten oder „ungefähr gleich" gibt es nicht ([P-9]).
//
// Rein und DOM-/speicherfrei. Benutzt von Modul 1 (Anzeige und Markieren) und lesbar für jeden
// anderen Leser eines Wandelements (Anzeige im Geschossplan folgt separat): `pruefhinweise(w)`
// liefert die Hinweise samt Status allein aus dem gespeicherten Wandelement. Die Zeichnung
// (Modul 7) und ihr PDF lesen das Feld NICHT — der Vermerk steht auf keinem Blatt.

import { durchbruchPruefung, verstossArt, verstossText, stegBefunde, stegArt, stegText,
  nichtObenOffen, nichtObenOffenArt, nichtObenOffenText } from "./sembla-durchbruch.js";
import { abdeckblechBelegung, abdeckblechNummer, wandNrAusName } from "./sembla-bom.js";
// Weitergereicht, damit Leser (Geschossplan) die Durchbrüche aus DERSELBEN Quelle zählen.
export { durchbrueche, durchbruchPos, DURCHBRUCH_GRENZEN } from "./sembla-durchbruch.js";

/** Höchstlänge des Prüferkürzels. */
export const KUERZEL_MAX = 6;
const KUERZEL_RE = /^[A-Za-zÄÖÜäöüß0-9][A-Za-zÄÖÜäöüß0-9.\-]*$/;
const DATUM_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Die Hinweisarten, deren Daten im Wandelement stehen — Kennung, Regel und Datenquelle.
 * Reihenfolge = Anzeigereihenfolge in Modul 1. Nicht enthalten sind Befunde, die eine Wand
 * NICHT baubar machen (ungültige Abschnitte, Versatzverletzung, ungültige Segmente,
 * nicht baubare Restbreiten, unbaubarer Bodenblechbereich [A-29]): dort gibt es nichts zu
 * quittieren, nur zu beheben.
 */
export const HINWEIS_ARTEN = Object.freeze([
  { art: "z5_zuschnitt", regel: "Z-5",
    daten: v => (v.zuschnitt_konflikte || []).filter(k => k.grund !== "stoss_auf_zwischenpunkt") },
  { art: "z7_stoss_zwischenpunkt", regel: "Z-7",
    daten: v => (v.zuschnitt_konflikte || []).filter(k => k.grund === "stoss_auf_zwischenpunkt") },
  { art: "z9_stangenfolge", regel: "Z-9", daten: v => v.stangenschema_rueckfall || [] },
  { art: "a17_zwischenpunkt", regel: "A-17", daten: v => v.zwischenpunkt_fehler || [] },
  { art: "a24_ausgleichspunkt", regel: "A-24", daten: v => v.ausgleich_fehler || [] },
  // [A-24] Manuelle Ausgleichspunkte gegen Hoechstabstand 350 mm / Achsmass 25 mm (Felix 14.12.2026).
  { art: "a24_ausgleich_abstand", regel: "A-24", daten: v => v.ausgleich_abstand || [] },
  { art: "a27_deckenanschluss_fehler", regel: "A-27", daten: v => v.deckenanschluss_fehler || [] },
  { art: "a26_deckenanschluss_rand", regel: "A-26", daten: v => v.deckenanschluss_rand || [] },
  // [A-26] Kurze Wand unter 3 Feldern (Fassung 2026-11-10): genau ein Anschluss in Feld 1.
  { art: "a26_deckenanschluss_kurzwand", regel: "A-26", daten: v => v.deckenanschluss_kurzwand || [] },
  { art: "a26_deckenanschluss_luecken", regel: "A-26", daten: v => v.deckenanschluss_luecken || [] },
  // [A-26] Zwei Anschlüsse auf benachbarten Spannachsen (Fassung 2026-12-09) — nur in Modul 1, nicht auf dem Blatt.
  { art: "a26_deckenanschluss_abstand", regel: "A-26", daten: v => v.deckenanschluss_abstand || [] },
  // [A-34] Override am oben offenen Durchbruch: Punkt darunter / Abstand über 1125 mm darüber.
  { art: "a34_deckenanschluss_durchbruch", regel: "A-34", daten: v => v.deckenanschluss_durchbruch || [] },
  { art: "a30_aussparung", regel: "A-30", daten: v => v.aussparung_fehler || [] },
  // [A-10] Bodenblech-Sonderzuschnitt (Felix Bauroth 08.12.2026): ein Bereich geht mit den
  // zulaessigen Standardlaengen nicht exakt auf. Bleibt in der Stueckliste, ist rot markiert.
  { art: "a10_bodenblech_sonder", regel: "A-10", daten: v => v.bodenblech_sonderzuschnitte || [] },
  { art: "g17_ausgleichslage", regel: "G-17", daten: v => v.ausgleich_sonderzuschnitte || [] },
  { art: "v9_ungehaltene_steine", regel: "V-2", daten: v => v.ungehaltene_steine || [] },
  // [V-15] Zwei Spannachsen direkt nebeneinander, nicht aufloesbar (Felix Bauroth 11.12.2026;
  // ersetzt den Nachbarhinweis der Verzahnungsachse [V-14]).
  { art: "v15_achsen_nebeneinander", regel: "V-15", daten: v => v.achsen_nebeneinander || [] },
  { art: "g12_verzahnung", regel: "G-12", daten: v => v.interlock_fehler || [] },
  // [G-21] T-Anschluss im Ausweichfall (Brueckenstein wechselseitig): die Fuge des Brueckensteins
  // steht zwei Lagen lang ueber der Fuge neben dem Partnerstein — zulaessig, aber zu pruefen.
  // Der FEHLER (keine Variante geht auf) ist nicht quittierbar und steht deshalb nicht hier.
  { art: "g21_wechselseitig", regel: "G-21",
    daten: v => (v.t_anschluss || []).filter(t => t.variante === "wechselseitig") },
  // [A-32] Bodenblech im Verband: je Grund eine Art. `achse_auf_partnerblech` ist ein reiner
  // Hinweis (ℹ) ohne Prüfauftrag und deshalb nicht dabei.
  ...["durchlaufend_lage1_belegt", "fuge_an_kuerzung", "sonderzuschnitt", "kein_bodenblech"].map(g => (
    { art: "a32_" + g, regel: "A-32",
      daten: v => (v.verzahnung_bodenblech || []).filter(h => h.grund === g) })),
]);
const ART_NACH_KENNUNG = new Map(HINWEIS_ARTEN.map(a => [a.art, a]));

// ---------------------------------------------------------------------------- Fingerabdruck

/** Kanonische Serialisierung: Schlüssel sortiert, `undefined` entfällt — wie JSON, nur stabil. */
export function kanonisch(x) {
  if (x === null || typeof x !== "object") return JSON.stringify(x === undefined ? null : x);
  if (Array.isArray(x)) return "[" + x.map(kanonisch).join(",") + "]";
  return "{" + Object.keys(x).filter(k => x[k] !== undefined).sort()
    .map(k => JSON.stringify(k) + ":" + kanonisch(x[k])).join(",") + "}";
}

/** 53-Bit-Hash (cyrb53) als Hex — deterministisch, ohne Fremd-Lib. */
function hash(s) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, "0");
}

/** Die Wandgeometrie, an die ein Vermerk gebunden ist. Planungskennzeichen (Wandtyp,
 *  Brandschutz, Abdichtung, Name) gehören bewusst NICHT dazu. */
export function wandSignatur(w) {
  w = w || {};
  return {
    length_mm: w.length_mm ?? null, height_mm: w.height_mm ?? null,
    openings: w.openings || [], steps: w.steps || [], interlocks: w.interlocks || [],
    ausgleichslage_aktiv: w.ausgleichslage_aktiv === true,
  };
}

/** Fingerabdruck eines Hinweises: Art + vollständige Befunddaten + Wandgeometrie. */
export function fingerabdruck(art, daten, w) {
  return hash(kanonisch({ art, daten: daten ?? null, wand: wandSignatur(w) }));
}

/** Hinweisart eines Hinweises, der NUR als Text vorliegt (Rückfall für Hinweise, die noch
 *  keine eigene Art haben). Die Art hängt dann am Wortlaut, der Abdruck an Wortlaut + Wand. */
export function textArt(text) { return "text:" + hash(String(text)); }

// ---------------------------------------------------------------------------- Vermerke

/** Prüferkürzel prüfen: Fehlermeldung oder `null`. Abgewiesen, nie gekürzt ([P-9]). */
export function kuerzelFehler(k) {
  if (typeof k !== "string" || !k.trim()) return "Kürzel fehlt — bitte das Prüferkürzel eintragen.";
  const t = k.trim();
  if (t.length > KUERZEL_MAX) return `Kürzel „${t}“ ist zu lang (höchstens ${KUERZEL_MAX} Zeichen).`;
  if (!KUERZEL_RE.test(t)) return `Kürzel „${t}“ enthält unzulässige Zeichen (nur Buchstaben, Ziffern, Punkt, Bindestrich).`;
  return null;
}

/** Kalenderdatum JJJJ-MM-TT (lokal) — echtes Datum, nicht nur das Muster. */
export function datumOk(d) {
  if (typeof d !== "string" || !DATUM_RE.test(d)) return false;
  const [j, m, t] = d.split("-").map(Number);
  const x = new Date(j, m - 1, t);
  return x.getFullYear() === j && x.getMonth() === m - 1 && x.getDate() === t;
}

/** Heutiges lokales Datum als JJJJ-MM-TT. */
export function heute(jetzt = new Date()) {
  const p = n => String(n).padStart(2, "0");
  return `${jetzt.getFullYear()}-${p(jetzt.getMonth() + 1)}-${p(jetzt.getDate())}`;
}

/** Anzeige TT.MM.JJJJ. */
export function datumText(d) { return datumOk(d) ? d.split("-").reverse().join(".") : String(d); }

function vermerkOk(v) {
  return !!v && typeof v === "object" && typeof v.art === "string" && v.art
    && typeof v.fingerabdruck === "string" && v.fingerabdruck
    && kuerzelFehler(v.kuerzel) === null && datumOk(v.datum);
}

/**
 * Die gültigen Vermerke eines Wandelements, LESEND normalisiert. Fehlt das Feld (Altbestand),
 * ist die Liste leer = nichts geprüft. Ein unzulässiger Eintrag zählt NICHT als Prüfung (der
 * Hinweis bleibt aktiv — die sichere Seite) und wird in `ungueltig` benannt, nie still
 * gelöscht; das gespeicherte Element wird hier nicht umgeschrieben.
 */
export function pruefvermerke(w) {
  const roh = w && w.pruefvermerke;
  if (roh == null) return { vermerke: [], ungueltig: [] };
  if (!Array.isArray(roh)) return { vermerke: [], ungueltig: [roh] };
  const vermerke = [], ungueltig = [];
  for (const v of roh) (vermerkOk(v) ? vermerke : ungueltig).push(v);
  return { vermerke, ungueltig };
}

/**
 * Vermerk setzen (rein): liefert die NEUE Vermerkliste. Je Art höchstens ein Vermerk — ein
 * neuer ersetzt den alten. `aktuelleArten` (optional) räumt dabei Vermerke für Arten ab, deren
 * Hinweis gar nicht mehr besteht (Ursache weg ⇒ erledigt). Wirft bei unzulässigem Kürzel/Datum.
 */
export function setzeVermerk(liste, { art, fingerabdruck: fp, kuerzel, datum }, aktuelleArten = null) {
  const f = kuerzelFehler(kuerzel); if (f) throw new Error(f);
  if (!datumOk(datum)) throw new Error(`Datum „${datum}“ ist kein gültiges Kalenderdatum.`);
  if (typeof art !== "string" || !art || typeof fp !== "string" || !fp)
    throw new Error("Prüfvermerk ohne Hinweisart oder Fingerabdruck.");
  // Unzulässige Einträge bleiben unangetastet (benannt, nie still gelöscht); von den gültigen
  // fällt der alte Vermerk derselben Art und — mit `aktuelleArten` — jeder erledigte weg.
  const behalten = (Array.isArray(liste) ? liste : []).filter(v => !vermerkOk(v)
    || (v.art !== art && (!aktuelleArten || aktuelleArten.includes(v.art))));
  return [...behalten, { art, fingerabdruck: fp, kuerzel: kuerzel.trim(), datum }];
}

/** Vermerk einer Art aufheben (rein). */
export function entferneVermerk(liste, art) {
  return (Array.isArray(liste) ? liste : []).filter(v => !v || v.art !== art);
}

/** Status eines Hinweises: der passende Vermerk (gleiche Art UND gleicher Abdruck) oder null. */
export function vermerkFuer(w, art, fp) {
  return pruefvermerke(w).vermerke.find(v => v.art === art && v.fingerabdruck === fp) || null;
}

/**
 * Alle Prüfhinweise einer Wand aus ihren Befunddaten — samt Status. Für jeden Leser des
 * Wandelements (Modul 1, Geschossplan): `[{ art, regel, daten, fingerabdruck, vermerk }]`,
 * `vermerk` ist null für aktive Hinweise.
 */
export function pruefhinweise(w) {
  const v = (w && w.validation) || {};
  const aus = [];
  for (const a of HINWEIS_ARTEN) {
    const daten = a.daten(v);
    if (!daten.length) continue;
    const fp = fingerabdruck(a.art, daten, w);
    aus.push({ art: a.art, regel: a.regel, daten, fingerabdruck: fp, vermerk: vermerkFuer(w, a.art, fp) });
  }
  return aus.concat(durchbruchHinweise(w), abdeckblechHinweise(w));
}

/**
 * T81 Abdeckbleche (Felix 16.12.2026): je Blech, an dem weniger Schrauben setzbar sind als
 * Soll („nur n von m Schrauben setzbar“, „1 statt n Schrauben: nutzbare Löcher liegen
 * nebeneinander“, Runde 2) oder gar keine („kein nutzbares Loch“), ein
 * quittierbarer Prüfhinweis mit Blechnummer (Wandnummer.Blechnummer). Quelle ist allein
 * `abdeckblechBelegung` (sembla-bom.js) — dieselbe Ableitung wie Stückliste und Plan.
 * @param {any} w Wandelement @param {number|null} [wandNr] aktuelle Wandnummer (sonst aus dem Namen)
 */
export function abdeckblechHinweise(w, wandNr) {
  let bel = null;
  try { bel = w ? abdeckblechBelegung(w) : null; } catch { bel = null; }
  if (!bel) return [];
  const nr = wandNr != null ? wandNr : wandNrAusName(w.name);
  return bel.bleche.filter(b => b.hinweis).map((b) => {
    const art = "t81_abdeckblech:" + b.nr;
    const daten = { blech: b.nr, x0_mm: b.x0_mm, raster_mm: b.raster_mm, soll: b.soll, schrauben: b.je_seite };
    const text = `⚠ Abdeckblech ${abdeckblechNummer(nr, b.nr)} (${b.raster_mm} mm): `
      + (b.hinweis === "kein_loch"
        ? "kein nutzbares Loch — keine Schraube, nicht verschrauben (Löcher auf Steinstoß bzw. ohne Stein darunter)."
        : b.hinweis === "nebeneinander"
          ? `${b.je_seite} statt ${b.soll} Schrauben: nutzbare Löcher liegen nebeneinander — zwischen zwei Schrauben mindestens 250 mm.`
          : `nur ${b.je_seite} von ${b.soll} Schrauben setzbar — die übrigen Löcher liegen auf einem Steinstoß, ohne Stein darunter oder näher als 250 mm an einer Schraube.`);
    const fp = fingerabdruck(art, daten, w);
    return { art, regel: "T81", daten, text, fingerabdruck: fp, vermerk: vermerkFuer(w, art, fp) };
  });
}

/**
 * [G-20] Grenzwerte der Durchbrüche (sembla-durchbruch.js): JE VERSTOSS ein Prüfhinweis mit
 * eigener Art (`g20_durchbruch_…:<Position>`), damit jeder einzeln quittierbar ist. Die Daten
 * kommen nicht aus `validation`, sondern aus den `openings` des Wandelements — so liest der
 * Geschossplan denselben Befund samt Vermerk wie Modul 1. `text` = Wortlaut der Warnliste.
 */
export function durchbruchHinweise(w) {
  const mach = (regel, art, daten, text) => {
    const fp = fingerabdruck(art, daten, w);
    return { art, regel, daten, text, fingerabdruck: fp, vermerk: vermerkFuer(w, art, fp) };
  };
  return durchbruchPruefung(w).verstoesse.map(daten => mach("G-20", verstossArt(daten), daten, verstossText(daten)))
    // [G-22] Steg-Befunde ohne Baubarkeitsausschluss und „nicht oben offen" — aus dem
    // Rechenkern (`validation`), je Befund eine eigene Art; der unbaubare 2-Felder-Steg steht
    // in `durchbruchFehler` (nicht quittierbar).
    .concat(stegBefunde(w).filter(b => !b.unbaubar).map(b => mach("G-22", stegArt(b), b, stegText(b))))
    .concat(nichtObenOffen(w).map(d => mach("G-22", nichtObenOffenArt(d), d, nichtObenOffenText(d))));
}

/**
 * [G-22] Baubarkeitsfehler am Durchbruch (Steg mit 2 Feldern zwischen zwei oben offenen
 * Durchbrüchen): NICHT quittierbar — beheben, nicht abhaken. `[{ regel, daten, text }]`.
 */
export function durchbruchFehler(w) {
  return stegBefunde(w).filter(b => b.unbaubar).map(b => ({ regel: "G-22", daten: b, text: stegText(b) }));
}

/** Fingerabdruck für eine bekannte Art aus dem Wandelement (null, wenn kein Befund). */
export function abdruckFuerArt(w, art) {
  if (typeof art === "string" && art.startsWith("t81_abdeckblech:")) {
    const h = abdeckblechHinweise(w).find(x => x.art === art);
    return h ? h.fingerabdruck : null;
  }
  if (typeof art === "string" && (art.startsWith("g20_durchbruch_") || art.startsWith("g22_"))) {
    const h = durchbruchHinweise(w).find(x => x.art === art);
    return h ? h.fingerabdruck : null;
  }
  const a = ART_NACH_KENNUNG.get(art); if (!a) return null;
  const daten = a.daten((w && w.validation) || {});
  return daten.length ? fingerabdruck(art, daten, w) : null;
}

/** Klartext des Vermerks: „geprüft von XY am 11.11.2026". */
export function vermerkText(v) { return `geprüft von ${v.kuerzel} am ${datumText(v.datum)}`; }

// ---------------------------------------------------------------------------- Wandbefund (rot)

/** Kurzname je Hinweisart für die Wandliste (Geschossplan) — die Regel steht dahinter. */
const KURZ = {
  z5_zuschnitt: "Stangenzuschnitt", z7_stoss_zwischenpunkt: "Stangenstoß am Zwischenspannpunkt",
  z9_stangenfolge: "Stangenfolge", a17_zwischenpunkt: "Zwischenspannpunkt",
  a24_ausgleichspunkt: "Ausgleichspunkt", a24_ausgleich_abstand: "Ausgleichspunkt Abstand",
  a27_deckenanschluss_fehler: "Deckenanschluss",
  a26_deckenanschluss_rand: "Deckenanschluss Randfeld", a26_deckenanschluss_kurzwand: "Deckenanschluss kurze Wand",
  a26_deckenanschluss_luecken: "Deckenanschluss Abstand", a26_deckenanschluss_abstand: "Deckenanschluss Abstand",
  a34_deckenanschluss_durchbruch: "Deckenanschluss am Durchbruch", a30_aussparung: "Aussparung Spannblech unten",
  a10_bodenblech_sonder: "Spannblech unten – Sonderzuschnitt", g17_ausgleichslage: "Ausgleichslage",
  v9_ungehaltene_steine: "ungehaltene Steine", g12_verzahnung: "Verzahnung",
  v15_achsen_nebeneinander: "Achsen nebeneinander",
  g21_wechselseitig: "T-Anschluss wechselseitig",
};
/** Kurzname eines Prüfhinweises samt Regel, z. B. „Bodenblech-Sonderzuschnitt [A-10]“. */
export function hinweisKurz(h) {
  const a = String(h && h.art || "");
  const k = KURZ[a] || (a.startsWith("t81_") ? "Abdeckblech Schrauben" : a.startsWith("a32_") ? "Spannblech unten im Verband"
    : a.startsWith("g20_") || a.startsWith("g22_") ? "Durchbruch" : a);
  return `${k} [${h.regel}]`;
}

/**
 * Hat eine Wand einen FEHLER, der sie in Übersichten rot macht (Felix Bauroth 08.12.2026)? Gelesen
 * allein aus dem gespeicherten Wandelement — dieselben Befunde wie die Warnliste in Modul 1:
 *   - nicht baubar (`validation.buildable === false`, Versatzverletzung, Restbreite neben einer
 *     Verzahnung, unbaubarer Bodenblechbereich [A-29], T-Anschluss [G-21], 2-Felder-Steg [G-22]),
 *   - jeder Prüfhinweis aus `pruefhinweise(w)`, der NOCH NICHT als geprüft markiert ist
 *     (inkl. Bodenblech-Sonderzuschnitt [A-10], Durchbrüche [G-20]/[G-22]).
 * Als geprüft markierte Hinweise und reine Infos (z. B. geteilter Spannpunkt [A-33], Hinweise
 * ohne eigene Art) machen die Wand NICHT rot. `gruende` = kurze Texte für die Zeile.
 * @returns {{rot:boolean, gruende:string[], fehler:string[], offen:any[]}}
 */
export function wandBefund(w) {
  if (!w) return { rot: false, gruende: [], fehler: [], offen: [] };
  const v = w.validation || {};
  const fehler = [];
  const dbFeh = durchbruchFehler(w);
  const tFeh = tAnschlussFehler(w);
  const bku = (v.blech_konflikte || []).filter(k => k.grund === "bereich_unbaubar");
  if (Array.isArray(v.invalid_segments) && v.invalid_segments.length) fehler.push("ungültiger Abschnitt");
  else if (v.buildable === false && !dbFeh.length) fehler.push("nicht baubar");
  if (v.versatz_ok === false && (v.versatz_violations || []).length) fehler.push("Versatz-Verletzung");
  if ((v.interlock_invalid_segments || []).length) fehler.push("Restbreite an der Verzahnung");
  if (bku.length) fehler.push("Bereich Spannblech unten nicht baubar [A-29]");
  if (tFeh.length) fehler.push("T-Anschluss [G-21]");
  if (dbFeh.length) fehler.push("Steg zwischen Durchbrüchen [G-22]");
  const offen = pruefhinweise(w).filter(h => !h.vermerk);
  const kurz = [...new Set(offen.map(hinweisKurz))];
  const gruende = fehler.map(t => "nicht baubar: " + t)
    .concat(kurz.length ? ["ungeprüft: " + kurz.join(", ")] : []);
  return { rot: fehler.length > 0 || offen.length > 0, gruende, fehler, offen };
}

// ---------------------------------------------------------------------------- T-Anschluss [G-21]

/** Die Fehler des T-Anschlusses eines Wandelements (leer, wenn keine). Nicht quittierbar. */
export function tAnschlussFehler(w) {
  const v = (w && w.validation) || {};
  return Array.isArray(v.t_anschluss_fehler) ? v.t_anschluss_fehler : [];
}

/** Wortlaut eines T-Anschluss-Fehlers ([G-21]) — derselbe in Modul 1, Geschossplan und Lageplan. */
export function tAnschlussFehlerText(f) {
  const ort = `T-Anschluss bei Raster ${f.g0}–${f.g1}`;
  if (f.grund === "luecke_restbreite") {
    const br = [...new Set((f.segmente || []).map(s => s.breite_grid))].join(" bzw. ");
    return `${ort} nicht baubar: in den ausgesparten Lagen bleibt neben dem Stein der Partnerwand `
      + `eine Restbreite von ${br} Raster ([G-6]) — Anschluss verschieben. [G-21]`;
  }
  return `${ort}: kein Brückenstein möglich — weder mittig (i3 über dem Anschlussfeld) noch `
    + `wechselseitig geht der Verband auf (Platz in Lage ${(f.lage ?? 0) + 1}: links ${f.abstand_links}, `
    + `rechts ${f.abstand_rechts} Raster, z. B. Öffnung direkt daneben); sonst liefe neben dem `
    + `Anschluss eine Stoßfuge durch alle Lagen. [G-21]`;
}

/** Wortlaut des Prüfhinweises im Ausweichfall ([G-21], Brückenstein wechselseitig). */
export function tAnschlussHinweisText(t) {
  const typen = [...new Set((t.bruecken || []).map(b => b.typ))].join("/");
  return `T-Anschluss bei Raster ${t.g0}–${t.g1}: Brückenstein ${typen} wechselseitig statt mittig `
    + `(mittig ginge eine Restbreite von 1 oder 4 Raster nicht auf) — die Fuge des Brückensteins `
    + `liegt je zwei Lagen über der Fuge neben dem Stein der Partnerwand; prüfen. [G-21]`;
}

// ---------------------------------------------------------------------------- Sammelprüfung (Modul 0)
// T87 (Felix Bauroth 16.12.2026): In Modul 0 lassen sich die Prüfhinweise eines Projekts bzw.
// Geschosses gesammelt ansehen und abhaken. Gespeichert wird dabei NICHTS Neues: an jeder Wand
// entsteht derselbe Prüfvermerk wie über den Knopf „geprüft" in Modul 1 (gleiche Art, gleicher
// Fingerabdruck über `abdruckFuerArt`, Kürzel, Datum) — kein Vermerk am Geschoss, kein Schemasprung.

/**
 * Hinweisarten, die sich je Geschoss „für das ganze Geschoss freigeben" lassen. Vorerst nur die
 * Ausgleichslage: Kimmstein-Sonderzuschnitt [G-17]/[G-18] und Abstand der Ausgleichspunkte [A-24].
 * Erweitern = eine Kennung hier ergänzen.
 */
export const GESCHOSS_FREIGABE_ARTEN = Object.freeze(["g17_ausgleichslage", "a24_ausgleich_abstand"]);

/** Darf diese Art je Geschoss gesammelt freigegeben werden? */
export function geschossFreigabe(art) { return GESCHOSS_FREIGABE_ARTEN.includes(art); }

/** Anzeigetext eines Hinweises aus `pruefhinweise(w)`: eigener Wortlaut, sonst Kurzname samt
 *  den Texten aus den Befunddaten (z. B. der [G-18]-Wortlaut des Rechenkerns). */
export function hinweisText(h) {
  if (h && typeof h.text === "string" && h.text) return h.text;
  const t = [...new Set((h && Array.isArray(h.daten) ? h.daten : [])
    .map(d => d && typeof d.text === "string" ? d.text : "").filter(Boolean))];
  return hinweisKurz(h) + (t.length ? ": " + t.join(" · ") : "");
}

/** Vermerkliste in ein Wandelement schreiben (rein); leer ⇒ Feld entfällt wie in Modul 1. */
function mitVermerken(w, liste) {
  const neu = { ...w };
  if (Array.isArray(liste) && liste.length) neu.pruefvermerke = liste; else delete neu.pruefvermerke;
  return neu;
}

/**
 * Einen Hinweis einer Wand als geprüft markieren (rein) — derselbe Vermerk wie in Modul 1.
 * Liefert das NEUE Wandelement oder `null`, wenn die Wand keinen Hinweis dieser Art hat oder er
 * schon mit passendem Vermerk geprüft ist. Wirft bei unzulässigem Kürzel/Datum.
 */
export function quittiere(w, art, kuerzel, datum) {
  const fp = abdruckFuerArt(w, art);
  if (!fp || vermerkFuer(w, art, fp)) return null;
  return mitVermerken(w, setzeVermerk(w && w.pruefvermerke, { art, fingerabdruck: fp, kuerzel, datum }));
}

/** Vermerk einer Art aufheben (rein): neues Wandelement oder `null`, wenn keiner gesetzt war. */
export function hebeAuf(w, art) {
  const alt = Array.isArray(w && w.pruefvermerke) ? w.pruefvermerke : [];
  if (!alt.some(v => v && v.art === art)) return null;
  return mitVermerken(w, entferneVermerk(alt, art));
}

/**
 * Übersicht für den Sammeldialog: je Wand die Hinweise samt Status und die nicht quittierbaren
 * Baubarkeitsfehler (nur zur Anzeige). Gelesen allein aus den gespeicherten Wandelementen.
 * @param {{w:any}[]} eintraege beliebige Einträge mit Wandelement `w`, werden durchgereicht
 * @returns {{zeilen:any[], offen:number, geprueft:number}}
 */
export function sammelUebersicht(eintraege) {
  let offen = 0, geprueft = 0;
  const zeilen = (eintraege || []).map(e => {
    const hinweise = e && e.w ? pruefhinweise(e.w).map(h => ({ ...h, text: hinweisText(h) })) : [];
    for (const h of hinweise) if (h.vermerk) geprueft++; else offen++;
    return { ...e, hinweise, fehler: e && e.w ? wandBefund(e.w).fehler : [] };
  });
  return { zeilen, offen, geprueft };
}

/** Zahl der offenen (nicht geprüften) Hinweise über mehrere Wandelemente. */
export function offeneHinweise(waende) {
  let n = 0;
  for (const w of waende || []) if (w) n += pruefhinweise(w).filter(h => !h.vermerk).length;
  return n;
}
