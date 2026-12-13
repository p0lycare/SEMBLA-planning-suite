// @ts-check
/**
 * SEMBLA — Regelstand gespeicherter Wände prüfen und das Projekt neu berechnen
 * (Felix Bauroth 11.12.2026, Todoist „Projekt-Export: Wanddateien enthalten veraltete Rechenstände").
 *
 * Das Problem: eine Wand speichert keinen Regelstand. Ändert sich eine Regel ([A-10], [A-26],
 * Einlegeblech Lage 7 → 8 …), weicht das GESPEICHERTE Wandelement vom frisch gerechneten ab.
 * Alle Ausgaben rechnen frisch (`aktualisierteLeser`), die Wanddateien des Exports transportieren
 * aber den gespeicherten Stand ([L-13]) — Wanddatei und Stückliste widersprachen sich. Neu
 * speichern ging nur je Wand über „Auslegen" in Modul 1.
 *
 * Diese Datei ist die EINE Prüfung „Wand weicht vom aktuellen Regelstand ab":
 *   - `vergleicheRegelstand(alt, neu)` vergleicht das GANZE Wandelement (Steinverband,
 *     Spannachsen samt Segmenten und Stangenstückelung, Zwischenspannpunkte, Bodenblech,
 *     Spannblech oben, Ausgleichs- und Deckenanschlusspunkte, Mengen, Prüfbefunde, Vorspann-Eingänge)
 *     und benennt kurz, was sich ändert — dazu GETRENNT, was mit den manuellen Eingriffen
 *     geschieht ([V-9], [A-17], [A-24], [A-27], [A-28], [P-20], [P-25]).
 *   - `pruefeRegelstand(store, engine, opts)` läuft diese Prüfung für ein Projekt.
 *   - `regelstandAnwenden(store, befund)` rechnet die betroffenen Wände neu und speichert sie —
 *     derselbe Stand, den „Auslegen" in Modul 1 schreibt (Frischpfad `wandelementAktualisiert`).
 *
 * Nicht verglichen wird `verification` (Nachweisausgabe): sie hängt an der in Modul 1 gerade
 * eingetragenen Last und ist kein Regelstand; sie wird beim Neuberechnen mit geschrieben.
 *
 * MANUELLES: Der Rechenkern speichert nur ausdrückliche Overrides im Vorspannblock; die
 * Automatik (Zwischenspannpunkt nach [A-15], Ausgleichs-/Deckenanschlussverteilung, Achsen)
 * wird bei jeder Rechnung frisch abgeleitet und nie als manueller Wert festgeschrieben. Das
 * Neurechnen übernimmt die Overrides unverändert — außer der Kern weist einen Wert nach
 * aktueller Regel ab; genau das wird hier VOR dem Speichern benannt. Mengenübersteuerungen
 * ([P-20]) und Prüfvermerke ([P-25]) bleiben gespeichert; benannt wird, wo sie nach der
 * Neuberechnung nicht mehr greifen.
 *
 * Rein/DOM-frei, der Speicher wird hereingereicht (wie `stelleRollenUm`).
 */

import { wandelementAktualisiert, STAND_GRUND } from "./sembla-wandanlage.js";
import { wirksameZwischenpunkte, GRID, CHAMBER_OFFSET } from "./sembla-core.js";
import { pruefhinweise, hinweisKurz, vermerkText, wandBefund } from "./sembla-pruefhinweise.js";
import { wirksameMengen, stuecklistePositionen } from "./sembla-export.js";

/** Felder des Wandelements, die NICHT zum Regelstand gehören (s. Kopf). */
const NICHT_VERGLICHEN = new Set(["verification"]);

/** Kanonische Zeichenkette (Schlüssel sortiert, `undefined` fällt weg wie in JSON). */
export function kanonisch(x) {
  if (Array.isArray(x)) return "[" + x.map((v) => (v === undefined ? "null" : kanonisch(v))).join(",") + "]";
  if (x && typeof x === "object") {
    return "{" + Object.keys(x).filter((k) => x[k] !== undefined).sort()
      .map((k) => JSON.stringify(k) + ":" + kanonisch(x[k])).join(",") + "}";
  }
  return JSON.stringify(x === undefined ? null : x);
}

const gleich = (a, b) => kanonisch(a) === kanonisch(b);
const zahl = (v) => (Number.isFinite(+v) ? String(+v).replace(".", ",") : String(v));
const mm = (v) => zahl(v) + " mm";
const liste = (a) => (a && a.length ? a.join(", ") : "keine");
const achsMm = (k) => CHAMBER_OFFSET + GRID * Number(k);

/** Die manuellen Overrides im Vorspannblock — Anzeige und Formatierung der Werte. */
export const MANUELLE_FELDER = Object.freeze([
  { feld: "columns_grid", name: "Spannachsen [V-9]", leerIstAuto: true,
    wert: (k) => mm(achsMm(k)) },
  { feld: "zwischenpunkte_mm", name: "Zwischenspannpunkte [A-17]", leerIstAuto: false, wert: mm },
  { feld: "ausgleich_override_mm", name: "Ausgleichspunkte [A-24]", leerIstAuto: false, wert: mm },
  { feld: "deckenanschluss_grid", name: "Deckenanschluss [A-27]", leerIstAuto: false,
    wert: (k) => mm(achsMm(k)) },
  { feld: "base_plate_aussparungen_grid", name: "ausgesparte Rasterfelder [A-28]", leerIstAuto: true,
    wert: (k) => "Feld " + (Number(k) + 1) },
]);

/** Sortierte, eindeutige Zahlenliste eines Overrides (Vergleich unabhängig von der Reihenfolge). */
function _menge(a) { return [...new Set((a || []).map(Number))].sort((x, y) => x - y); }

/** Lagennummer (1-basiert) einer Lagen-Oberkante, sonst die Höhe in mm. */
function _lageText(we, z) {
  const c = (we.courses || []).find((x) => Math.abs(Number(x.oberkante_mm) - z) < 0.5);
  return c ? "Lage " + (Number(c.lage) + 1) : mm(z);
}

/** Stangenstückelung einer Achse als Text („1050+1050+820+100"). */
function _stueckText(col) {
  return (col.segments || []).map((s) => (s.stuecke || []).map((x) => zahl(x.len_mm)).join("+") || "–").join(" | ");
}

/** Bodenblechfolge als Text („1250+375+375+1250"). */
function _blechText(bp) {
  const t = bp && Array.isArray(bp.teile) ? bp.teile : [];
  return t.length ? t.map((x) => zahl(x.raster_mm)).join("+") : "kein Spannblech unten";
}

/** Gekürzte Liste für den Hinweis. */
function _kurz(a, n = 4) { return a.length > n ? a.slice(0, n).join(", ") + ` … (+${a.length - n})` : a.join(", "); }

/**
 * Was ändert sich am Wandelement selbst? Kurze, nutzerlesbare Angaben.
 * @param {any} alt gespeichertes Wandelement @param {any} neu frisch gerechnetes
 * @returns {string[]}
 */
function _aenderungen(alt, neu) {
  const out = [];
  // Steinverband
  const ca = alt.courses || [], cn = neu.courses || [];
  if (ca.length !== cn.length) out.push(`Steinverband: ${ca.length} → ${cn.length} Lagen`);
  else {
    const lagen = [];
    for (let i = 0; i < ca.length; i++) if (!gleich(ca[i], cn[i])) lagen.push(i + 1);
    if (lagen.length) out.push(`Steinverband geändert (Lage ${_kurz(lagen.map(String))})`);
  }
  // Spannachsen
  const ka = (alt.tension_columns || []).map((c) => Number(c.k));
  const kn = (neu.tension_columns || []).map((c) => Number(c.k));
  const dazu = kn.filter((k) => !ka.includes(k)), weg = ka.filter((k) => !kn.includes(k));
  if (dazu.length || weg.length) {
    out.push("Spannachsen: " + [dazu.length ? "neu bei " + _kurz(dazu.map((k) => mm(achsMm(k)))) : "",
      weg.length ? "entfällt bei " + _kurz(weg.map((k) => mm(achsMm(k)))) : ""].filter(Boolean).join("; "));
  }
  // Je gemeinsame Achse: Zwischenspannpunkte, Stangen, übriger Aufbau (Segmente/Anker)
  const zpA = wirksameZwischenpunkte(alt), zpN = wirksameZwischenpunkte(neu);
  const zpText = (zp, we, k) => zp.filter((p) => p.k === k).map((p) => _lageText(we, p.z_mm)).join(", ") || "keiner";
  /** @type {Map<string, number>} */ const zpWechsel = new Map();
  let stangen = 0, aufbau = 0, beispiel = "";
  for (const k of ka.filter((x) => kn.includes(x))) {
    const a = alt.tension_columns.find((c) => Number(c.k) === k);
    const n = neu.tension_columns.find((c) => Number(c.k) === k);
    const za = zpText(zpA, alt, k), zn = zpText(zpN, neu, k);
    if (za !== zn) zpWechsel.set(`${za} → ${zn}`, (zpWechsel.get(`${za} → ${zn}`) || 0) + 1);
    if (gleich(a, n)) continue;
    const sa = _stueckText(a), sn = _stueckText(n);
    if (sa !== sn) { stangen++; if (!beispiel) beispiel = `${sa} → ${sn} bei ${mm(achsMm(k))}`; }
    else aufbau++;
  }
  for (const [t, n] of zpWechsel) out.push(`Zwischenspannpunkt (Einlegeblech): ${t} (${n} Achse${n === 1 ? "" : "n"})`);
  if (stangen) out.push(`Gewindestangen-Stückelung an ${stangen} Achse${stangen === 1 ? "" : "n"} geändert (z. B. ${beispiel})`);
  if (aufbau) out.push(`Achsaufbau (Segmente/Anker) an ${aufbau} Achse${aufbau === 1 ? "" : "n"} geändert`);
  // Bodenblech / Spannblech oben
  if (!gleich(alt.base_plate, neu.base_plate)) {
    const ta = _blechText(alt.base_plate), tn = _blechText(neu.base_plate);
    out.push(ta !== tn ? `Spannblech unten: ${ta} → ${tn}` : "Spannblech unten geändert (Lage/Maße der Bleche)");
  }
  if (!gleich(alt.top_plate, neu.top_plate)) out.push("Spannblech oben geändert");
  // Ausgleichs- und Deckenanschlusspunkte
  const px = (a) => (a || []).map((p) => mm(p.x_mm));
  if (!gleich(alt.ausgleichspunkte, neu.ausgleichspunkte)) {
    const a = px(alt.ausgleichspunkte), n = px(neu.ausgleichspunkte);
    out.push(a.length !== n.length ? `Ausgleichspunkte: ${a.length} → ${n.length}`
      : `Ausgleichspunkte verschoben (${_kurz(a, 3)} → ${_kurz(n, 3)})`);
  }
  if (!gleich(alt.deckenanschlusspunkte, neu.deckenanschlusspunkte)) {
    out.push(`Deckenanschluss: ${liste(px(alt.deckenanschlusspunkte))} → ${liste(px(neu.deckenanschlusspunkte))}`);
  }
  // Mengen
  const ba = alt.bom || {}, bn = neu.bom || {};
  const mengen = [...new Set([...Object.keys(ba), ...Object.keys(bn)])].sort()
    .filter((k) => !gleich(ba[k], bn[k]))
    .map((k) => `${k.replace(/_/g, " ")} ${ba[k] == null ? "–" : zahl(ba[k])} → ${bn[k] == null ? "–" : zahl(bn[k])}`);
  if (mengen.length) out.push("Mengen: " + _kurz(mengen, 5));
  // Prüfbefunde: was neu zu prüfen ist, steht getrennt (`_pruefung`); hier nur, was entfällt.
  if (!gleich(alt.validation, neu.validation)) {
    const an = new Set(pruefhinweise(neu).map((h) => h.art));
    const weg = [...new Set(pruefhinweise(alt).filter((h) => !an.has(h.art)).map(hinweisKurz))];
    const fn = new Set(wandBefund(neu).fehler);
    const wegF = wandBefund(alt).fehler.filter((f) => !fn.has(f));
    if (weg.length) out.push("Prüfhinweis entfällt: " + weg.join(", "));
    if (wegF.length) out.push("Befund „nicht baubar“ entfällt: " + wegF.join(", "));
  }
  // Vorspann-Eingänge (ohne manuelle Felder — die stehen getrennt)
  const pa = alt.prestress || {}, pn = neu.prestress || {};
  const manuell = new Set(MANUELLE_FELDER.map((f) => f.feld));
  const ps = [...new Set([...Object.keys(pa), ...Object.keys(pn)])].sort()
    .filter((k) => !manuell.has(k) && !gleich(pa[k], pn[k]))
    .map((k) => `${k} ${pa[k] == null ? "–" : kanonisch(pa[k])} → ${pn[k] == null ? "–" : kanonisch(pn[k])}`);
  if (ps.length) out.push("Vorspann-Eingänge: " + _kurz(ps, 3));
  // Übrige Felder
  const bekannt = new Set(["courses", "tension_columns", "base_plate", "top_plate", "ausgleichspunkte",
    "deckenanschlusspunkte", "bom", "validation", "prestress"]);
  const rest = Object.keys(neu).sort()
    .filter((k) => !bekannt.has(k) && !NICHT_VERGLICHEN.has(k) && !gleich(alt[k], neu[k]));
  if (rest.length) out.push("weitere Daten: " + rest.join(", "));
  return out;
}

/**
 * Was geschieht mit den manuellen Eingriffen? `geaendert` = würde sich durch das Neurechnen
 * ändern oder nicht mehr greifen (MUSS vor dem Speichern benannt sein); `erhalten` = bleibt.
 * @param {any} alt @param {any} neu @param {{eingaben?:any, katalog?:any}} opt
 * @returns {{geaendert:string[], erhalten:string[]}}
 */
function _manuell(alt, neu, opt) {
  const geaendert = [], erhalten = [];
  const pa = alt.prestress || {}, pn = neu.prestress || {};
  for (const f of MANUELLE_FELDER) {
    if (!Array.isArray(pa[f.feld]) || (f.leerIstAuto && !pa[f.feld].length)) continue;
    const a = _menge(pa[f.feld]);
    const n = Array.isArray(pn[f.feld]) ? _menge(pn[f.feld]) : null;
    if (n && gleich(a, n)) { erhalten.push(f.name + (a.length ? "" : " (ausdrücklich keine)")); continue; }
    const weg = a.filter((x) => !(n || []).includes(x));
    geaendert.push(`Manuelle ${f.name}: ${liste(a.map(f.wert))} → ${n ? liste(n.map(f.wert)) : "Automatik"}`
      + (weg.length ? ` — nach aktueller Regel abgewiesen: ${weg.map(f.wert).join(", ")}` : ""));
  }
  // [P-20] Mengenübersteuerungen: bleiben gespeichert; benannt wird, wo sie nicht mehr greifen.
  const mengen = opt.eingaben && opt.eingaben.kosten && opt.eingaben.kosten.mengen;
  if (mengen && typeof mengen === "object" && !Array.isArray(mengen) && Object.keys(mengen).length) {
    try {
      const wa = wirksameMengen(stuecklistePositionen(alt, opt.eingaben, opt.katalog || null), mengen);
      const wn = wirksameMengen(stuecklistePositionen(neu, opt.eingaben, opt.katalog || null), mengen);
      let ok = 0;
      for (const k of Object.keys(mengen)) {
        const a = wa.positionen.find((p) => p.__kennung === k);
        const n = wn.positionen.find((p) => p.__kennung === k);
        if (!a) continue;                                 // griff schon vorher nicht (Export benennt es)
        const label = a.label || k;
        if (!n) geaendert.push(`Manuelle Stücklistenmenge „${label}“ (${zahl(mengen[k])}) gehört danach zu keiner `
          + "Position mehr — sie bleibt gespeichert, wird aber nicht angewandt [P-20]");
        else if (a.__berechnet !== n.__berechnet) geaendert.push(`Manuelle Stücklistenmenge „${label}“: berechnet `
          + `${zahl(a.__berechnet)} → ${zahl(n.__berechnet)}, die Übersteuerung ${zahl(mengen[k])} bleibt [P-20]`);
        else ok++;
      }
      if (ok) erhalten.push(`Stücklistenmengen [P-20] (${ok})`);
    } catch { /* ohne Stückliste keine Aussage — geraten wird nichts */ }
  }
  return { geaendert, erhalten };
}

/**
 * Was ist nach der Neuberechnung NEU ZU PRÜFEN? ([P-25], Felix Bauroth 11.12.2026: Person A hat
 * angepasst und geprüft, die Regeln ändern sich, Person B arbeitet weiter.)
 *  - `ungueltig`: Prüfvermerke, deren Fingerabdruck nicht mehr passt — der Hinweis ist danach
 *    wieder aktiv (bzw. entfällt ganz, dann ist der Vermerk gegenstandslos);
 *  - `gueltig`: Prüfvermerke, deren Fingerabdruck weiter passt — sie bleiben gültig;
 *  - `neuHinweise`: Prüfhinweise einer Art, die der gespeicherte Stand nicht hatte;
 *  - `neuFehler`: nicht-baubare Befunde, die der gespeicherte Stand nicht hatte.
 * Die Vermerke reisen beim Neurechnen unverändert mit; entschieden wird allein über den
 * Fingerabdruck (`pruefhinweise`), wie in Modul 1.
 * @param {any} alt @param {any} neu
 * @returns {{ungueltig:string[], gueltig:string[], neuHinweise:string[], neuFehler:string[]}}
 */
function _pruefung(alt, neu) {
  const ungueltig = [], gueltig = [];
  const vermerke = Array.isArray(alt.pruefvermerke) ? alt.pruefvermerke : [];
  const ha = pruefhinweise(alt);
  const hn = pruefhinweise(vermerke.length ? { ...neu, pruefvermerke: vermerke } : neu);
  const text = (h) => hinweisKurz(h) + (h.text ? ` (${h.text})` : "");
  for (const h of ha.filter((x) => x.vermerk)) {
    const m = hn.find((x) => x.art === h.art);
    const t = `${text(h)} — ${vermerkText(h.vermerk)}`;
    if (!m) ungueltig.push(t + ": Hinweis entfällt, Vermerk gegenstandslos");
    else if (!m.vermerk) ungueltig.push(t + ": Befund geändert, Vermerk ungültig — wieder zu prüfen");
    else gueltig.push(t);
  }
  const artAlt = new Set(ha.map((h) => h.art));
  const neuHinweise = hn.filter((h) => !artAlt.has(h.art)).map(text);
  const fa = new Set(wandBefund(alt).fehler);
  const neuFehler = wandBefund(neu).fehler.filter((f) => !fa.has(f));
  return { ungueltig, gueltig, neuHinweise, neuFehler };
}

/**
 * Vergleichsgegenstand: ohne Nachweisausgabe und ohne Felder, die NUR das gespeicherte Element
 * kennt — die übernimmt `regelstandAnwenden` unverändert, sie sind also keine Abweichung.
 * @param {any} we @param {any} neu
 */
function _vergleichbar(we, neu) {
  const o = { ...we };
  for (const k of NICHT_VERGLICHEN) delete o[k];
  for (const k of Object.keys(o)) if (neu[k] === undefined) delete o[k];
  return o;
}

/** Unterscheiden sich die manuellen Overrides (der Kern hat einen Wert abgewiesen)? */
function _overrideGeaendert(alt, neu) {
  const pa = (alt && alt.prestress) || {}, pn = (neu && neu.prestress) || {};
  return MANUELLE_FELDER.some((f) => !gleich(pa[f.feld], pn[f.feld]));
}

/**
 * Die EINE Prüfung: weicht das gespeicherte Wandelement vom frisch gerechneten ab?
 * @param {any} alt gespeichertes Wandelement
 * @param {any} neu frisch gerechnetes (`wandelementAktualisiert`)
 * @param {{eingaben?:any, katalog?:any}} [opt] für die Mengenübersteuerungen [P-20]
 * @returns {{abweichend:boolean, aenderungen:string[], manuell:{geaendert:string[], erhalten:string[]},
 *   pruefung:ReturnType<typeof _pruefung>}}
 */
export function vergleicheRegelstand(alt, neu, opt = {}) {
  const leer = { abweichend: false, aenderungen: [], manuell: { geaendert: [], erhalten: [] },
    pruefung: { ungueltig: [], gueltig: [], neuHinweise: [], neuFehler: [] } };
  if (!alt || !neu) return leer;
  if (gleich(_vergleichbar(alt, neu), _vergleichbar(neu, neu))) return leer;
  const aenderungen = _aenderungen(alt, neu);
  if (!aenderungen.length) aenderungen.push("Wandelement geändert");
  return { abweichend: true, aenderungen, manuell: _manuell(alt, neu, opt), pruefung: _pruefung(alt, neu) };
}

/** Katalog und Wände eines Projekts (Default: das aktive). */
function _projekt(store, opts) {
  const mappe = (opts && opts.projektId != null && opts.projektId !== "")
    ? store.projektMappe(String(opts.projektId)) : store.holeMappe();
  if (!mappe) return null;
  const katalog = mappe.katalog ? store.katalogNachId(mappe.katalog) : null;
  const st = store.strukturWaende("projekt", String(mappe.projekt.id));
  let ids = st ? st.vorhanden.map((w) => String(w.id)) : [];
  if (opts && Array.isArray(opts.wandIds)) {
    const nur = new Set(opts.wandIds.map(String));
    ids = ids.filter((id) => nur.has(id));
  }
  return { mappe, katalog, ids };
}

/**
 * Regelstand aller Wände eines Projekts prüfen — rein lesend, geschrieben wird nichts.
 * @param {any} store Speicherschicht (`storage.js`)
 * @param {{autoAuslegung:Function, nachweisPruefen:Function}} engine
 * @param {{projektId?:string|null, wandIds?:string[]}} [opts] `wandIds`: nur diese Wände
 *        des Projekts (z. B. Umfang eines Geschossexports)
 * @returns {{status:"ok"|"kein_projekt"|"kein_katalog", projektId:string|null, projektName:string|null,
 *   waende:Array<{wandId:string, wandName:string, aenderungen:string[],
 *     manuell:{geaendert:string[], erhalten:string[]}, pruefung:any, stand:string, neu:any}>,
 *   nichtGeprueft:Array<{wandId:string, wandName:string, grund:string, text:string}>}}
 */
export function pruefeRegelstand(store, engine, opts = {}) {
  const p = _projekt(store, opts);
  if (!p) return { status: "kein_projekt", projektId: null, projektName: null, waende: [], nichtGeprueft: [] };
  const kopf = { projektId: String(p.mappe.projekt.id), projektName: String(p.mappe.projekt.name || "") };
  // Ohne Katalog gibt es keinen frischeren Stand ([L-12]) — nichts zu prüfen, nichts geraten.
  if (!p.katalog) return { status: "kein_katalog", ...kopf, waende: [], nichtGeprueft: [] };
  const waende = [], nichtGeprueft = [];
  for (const id of p.ids) {
    const el = store.holeElement(id);
    if (!el || !el.wandelement) continue;
    const name = String(el.name || id);
    const eingaben = store.holeEingaben(id) || {};
    let r;
    try { r = wandelementAktualisiert(el.wandelement, eingaben, p.katalog, engine); }
    catch (e) {
      nichtGeprueft.push({ wandId: id, wandName: name, grund: "fehler",
        text: "nicht neu rechenbar (" + ((e && e.message) || String(e)) + ")" });
      continue;
    }
    if (!r.aktualisiert) {
      if (r.grund && r.grund !== "kein_katalog")
        nichtGeprueft.push({ wandId: id, wandName: name, grund: r.grund, text: STAND_GRUND[r.grund] || r.grund });
      continue;
    }
    const v = vergleicheRegelstand(el.wandelement, r.wandelement, { eingaben, katalog: p.katalog });
    if (!v.abweichend) continue;
    // Hat der Kern einen manuellen Wert abgewiesen, ist erst die ZWEITE Rechnung stabil (ohne
    // den abgewiesenen Wert entfällt auch sein Prüfhinweis). Gespeichert wird der stabile Stand —
    // sonst meldete die Prüfung dieselbe Wand gleich wieder. Benannt ist die Abweisung oben.
    let neu = r.wandelement;
    if (_overrideGeaendert(el.wandelement, neu)) {
      try { const r2 = wandelementAktualisiert(neu, eingaben, p.katalog, engine); if (r2.aktualisiert) neu = r2.wandelement; }
      catch { /* dann gilt die erste Rechnung */ }
    }
    waende.push({ wandId: id, wandName: name, aenderungen: v.aenderungen, manuell: v.manuell, pruefung: v.pruefung,
      stand: store.wandelementStand(el.wandelement), neu });
  }
  return { status: "ok", ...kopf, waende, nichtGeprueft };
}

/**
 * Die betroffenen Wände neu berechnen und speichern — je Wand GENAU EIN Schreibvorgang über
 * `store.speichere` (wie „Auslegen" in Modul 1 bzw. `stelleRollenUm`). Eine Wand, die seit der
 * Prüfung anderswo geändert wurde, wird NICHT überschrieben, sondern benannt übergangen ([L-3]).
 * Felder des gespeicherten Wandelements, die der Frischpfad nicht kennt, werden übernommen —
 * es geht nichts still verloren.
 * @param {any} store @param {ReturnType<typeof pruefeRegelstand>} befund
 * @returns {{gespeichert:Array<{wandId:string, wandName:string}>,
 *            uebersprungen:Array<{wandId:string, wandName:string, grund:string}>}}
 */
export function regelstandAnwenden(store, befund) {
  const gespeichert = [], uebersprungen = [];
  for (const w of (befund && befund.waende) || []) {
    const el = store.holeElement(w.wandId);
    if (!el || !el.wandelement) {
      uebersprungen.push({ wandId: w.wandId, wandName: w.wandName, grund: "Wandelement fehlt" });
      continue;
    }
    if (store.wandelementStand(el.wandelement) !== w.stand) {
      uebersprungen.push({ wandId: w.wandId, wandName: w.wandName,
        grund: "inzwischen an anderer Stelle geändert — bitte erneut prüfen" });
      continue;
    }
    const neu = { ...w.neu };
    for (const k of Object.keys(el.wandelement)) if (neu[k] === undefined) neu[k] = el.wandelement[k];
    store.speichere(el.name, neu, w.wandId);
    gespeichert.push({ wandId: w.wandId, wandName: w.wandName });
  }
  return { gespeichert, uebersprungen };
}

/**
 * Signatur des Prüfgegenstands (Katalog, Wandelemente, Eingaben) — damit eine Seite die Prüfung
 * nur wiederholt, wenn sich etwas geändert hat.
 * @param {any} store @param {string|null} [projektId]
 */
export function regelstandSignatur(store, projektId) {
  const p = _projekt(store, { projektId });
  if (!p) return "kein_projekt";
  const k = p.katalog;
  const teile = [String(p.mappe.projekt.id), k ? kanonisch([k.id, k.name, k.version, k.geaendert]) : "–"];
  // EIN Lesevorgang des Elementspeichers (statt `holeElement` je Wand) — die Signatur läuft bei
  // jedem Neuzeichnen von Modul 0.
  const nachId = new Map((store.listeElemente() || []).map((e) => [String(e.id), e]));
  for (const id of p.ids) {
    const el = nachId.get(id);
    teile.push(id, el ? JSON.stringify(el.wandelement == null ? null : el.wandelement) : "–",
      JSON.stringify((el && el.eingaben) || null));
  }
  return teile.join("\u0001");
}

/** Kurzfassung einer betroffenen Wand für Listen („Name: Änderung; Änderung"). */
export function regelstandKurz(w, n = 2) {
  const a = (w && w.aenderungen) || [];
  return a.slice(0, n).join("; ") + (a.length > n ? ` (+${a.length - n} weitere)` : "");
}

/**
 * Hinweistext für einen Export ohne Neuberechnung: die veralteten Wände benannt.
 * @param {ReturnType<typeof pruefeRegelstand>} befund @returns {string}
 */
export function regelstandHinweisText(befund) {
  const z = [
    "SEMBLA — Hinweis zum Regelstand",
    "",
    `Projekt: ${befund.projektName || befund.projektId || "–"}`,
    "",
    "Folgende Wände weichen vom aktuellen Regelstand ab und wurden vor diesem Export NICHT neu",
    "berechnet. Ihre Wanddatei (waende/…json) trägt den GESPEICHERTEN Stand; Stücklisten und",
    "Zeichnungen sind mit dem aktuellen Regelstand gerechnet.",
    "",
  ];
  for (const w of befund.waende) {
    z.push(`- ${w.wandName}`);
    for (const a of w.aenderungen) z.push(`    · ${a}`);
    for (const m of w.manuell.geaendert) z.push(`    ! ${m}`);
    const pr = w.pruefung || {};
    for (const m of pr.ungueltig || []) z.push(`    ! Prüfvermerk: ${m}`);
    for (const m of pr.neuHinweise || []) z.push(`    ! neu zu prüfen: ${m}`);
    for (const m of pr.neuFehler || []) z.push(`    ! neu nicht baubar: ${m}`);
  }
  z.push("", "Neu berechnen: Modul 0 › Hinweis „Regeländerungen erkannt“ oder vor dem Export bestätigen.");
  return z.join("\n") + "\n";
}
