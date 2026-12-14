// @ts-check
/**
 * SEMBLA Wandenden-Kennzeichnung ([D-11], Felix Bauroth 06.12.2026, Todoist „Nachbarbauteile
 * an den Wandenden kennzeichnen“) — die EINE Ableitung, was an jedem Wandende anschließt:
 * Anschlussfuge (`wandelement.anschlussfugen`), anschließendes Bauteil
 * (`wandelement.anschlussbauteile`: Rohbau, Tür, SEMBLA-Wand, freies Wandende) und — bei einer
 * SEMBLA-Wand — deren Wandnummer aus dem Geschoss.
 *
 * Wie [A-33] (`geteiltAusSpeicher`): die Beziehung zwischen zwei Wänden kennt nur das Geschoss.
 * Die Nummer der anschließenden Wand wird darum NIE gespeichert, sondern bei jeder Ausgabe frisch
 * aus Lage, Löserposition und Verzahnung abgeleitet und als LESENDE Sicht `anschluss_enden` auf
 * das Wandelement gelegt (`mitAnschlussEnden`). Das gespeicherte Wandelement bleibt unberührt.
 *
 * Dargestellt wird nur eine BESCHRIFTUNG neben dem Wandende (keine gezeichnete Nachbarwand), in
 * der Wandansicht von Modul 1 und im Zeichnungsblatt von Modul 7 samt Zeichnungs-PDF. Lageplan und
 * Geschossplan bleiben unverändert. Nur Wandenden — Verzahnungen mitten in der Wand nicht.
 *
 * Regeln je Ende:
 *  - VERZAHNT (eigener Verzahnungsbereich am Ende, `verzahnteEnden`): immer „verzahnt ·
 *    SEMBLA-Wand <Nummer>“ — auch ohne gespeichertes Feld; keine Fuge.
 *  - „frei“: „freies Wandende“ (eine Fuge gibt es dort nicht).
 *  - mit Fuge: „Fuge · Bauteil“; bei „sembla“ mit der Nummer der stumpf anschließenden Wand,
 *    wenn sie im Geschoss ermittelbar ist.
 *  - ohne Fuge (Nachtrag Felix 06.12.2026 22:10; einen Text „ohne Fuge · …“ gibt es nicht):
 *    stumpf anschließende SEMBLA-Wand erkannt → „SEMBLA-Wand <Nummer>“; ausdrücklich
 *    SEMBLA-Wand ohne Erkennung → „SEMBLA-Wand“; Rohbau/Tür ohne erkannte Wand → „freies
 *    Wandende“ (ohne Fuge, ohne Wand, nicht verzahnt = frei).
 *  - weder Bauteil noch Fuge angegeben: KEINE Kennzeichnung (Altbestand bleibt bit-gleich,
 *    auch neben einer stumpf anschließenden Wand).
 *  Ist die Wand (oder die Partnerwand) in keinem Geschoss platziert, steht „SEMBLA-Wand“ ohne
 *  Nummer (`nummer_fehlt`).
 *
 * Rein und DOM-frei; der Speicher wird nur in `anschlussAusSpeicher` hereingereicht.
 * Tests: `tests/module/test-anschluss.mjs`.
 */

import { pruefeGeschoss, ursprungPunkt, wandRechteck, normLage } from "./sembla-constraints.js";
import { normAnschlussfugen, normAnschlussbauteile } from "./storage.js";
import { verzahnteEnden, ANSCHLUSSFUGE } from "./sembla-automass.js";

/** Anzeigename je anschließendem Bauteil. */
export const ANSCHLUSSBAUTEIL_NAME = Object.freeze({
  rohbau: "Rohbau", tuer: "Tür", sembla: "SEMBLA-Wand", frei: "freies Wandende",
});

/** Kurzname der Fuge in der Wandenden-Beschriftung (Architekturplan-Stil). */
export const FUGE_KURZ = Object.freeze({ stoss: "Fuge 7,5 mm", brandschutz: "BS-Fuge 15 mm F30" });

/**
 * Kennfarben der Fugenmarke am Wandende — dieselben wie im Geschoss- und Lageplan
 * (`ANSCHLUSSFUGE`, sembla-automass.js). Strichbreiten legt jede Oberfläche selbst fest.
 */
export const WANDENDE_FUGE = ANSCHLUSSFUGE;

/** Größter lichter Abstand (mm), bis zu dem eine Wand als STUMPF anschließend gilt (≥ 15-mm-Fuge). */
export const STUMPF_TOLERANZ_MM = 20;

/** Hinweis, wenn die Nummer einer anschließenden SEMBLA-Wand nicht ableitbar ist. */
export const HINWEIS_NUMMER = "Wand im Geschoss platzieren, dann erscheint die Nummer";

/**
 * Die anschließenden Wände an beiden Enden EINER Wand, aus Sicht dieser Wand — frisch aus dem
 * Geschoss abgeleitet, nie gespeichert.
 *
 * @param {{geschoss:any, wand:any}|null} ort Verortung (`store.wandVerortung(id)` bzw.
 *        `findeWand(mappe, id)`); `null` = in keinem Geschoss eingetragen
 * @param {string} wandId
 * @param {(id:string)=>any} holeElement Elementleser `{id,name,wandelement}`
 * @param {any} [eigenesElement] Wandelement dieser Wand, falls frischer als der Speicher
 * @returns {{verortet:boolean, links:{id:string,name:string,verzahnt:boolean}|null,
 *            rechts:{id:string,name:string,verzahnt:boolean}|null}}
 */
export function nachbarWaende(ort, wandId, holeElement, eigenesElement) {
  const id = String(wandId);
  const out = { verortet: false, links: null, rechts: null };
  if (!ort || !ort.geschoss || !ort.wand || !ort.wand.lage) return out;
  const lies = (x) => { try { return holeElement ? holeElement(x) : null; } catch { return null; } };
  const weVon = (x) => {
    if (x === id && eigenesElement) return eigenesElement;
    const el = lies(x);
    return el && el.wandelement ? el.wandelement : null;
  };
  const gs = ort.geschoss;
  const waende = (gs.waende || []).filter((w) => w && w.id != null);
  /** @type {Map<string, any>} */
  const tabelle = new Map();
  for (const w of waende) {
    const we = weVon(String(w.id));
    if (we && Array.isArray(we.interlocks) && we.interlocks.length) tabelle.set(String(w.id), we.interlocks);
  }
  let erg;
  try { erg = pruefeGeschoss(waende, gs.bemassungen || [], ursprungPunkt(gs.ursprung_mm), tabelle); }
  catch { return out; }
  const pos = (erg && erg.positionen) || {};
  const ich = waende.find((w) => String(w.id) === id);
  const lage = ich ? normLage(ich.lage) : null;
  const r = ich && lage ? wandRechteck(ich.lage, pos[id]) : null;
  if (!r || !lage) return out;
  out.verortet = true;
  const name = (x) => {
    const el = lies(x), w = waende.find((v) => String(v.id) === x), we = weVon(x);
    return (w && w.name) || (el && el.name) || (we && we.name) || x;
  };

  // 1) Verzahnte Enden: die Verzahnungsstelle, deren EIGENER Bereich am Ende liegt.
  const N = Number(lage.laenge_grid);
  for (const v of (erg.verzahnungen || [])) {
    if (v.a !== id && v.b !== id) continue;
    const b = v.a === id ? v.bereich_a : v.bereich_b;
    const pid = v.a === id ? v.b : v.a;
    if (!b) continue;
    if (Number(b.g0) === 0 && !out.links) out.links = { id: pid, name: name(pid), verzahnt: true };
    if (Number(b.g1) === N && !out.rechts) out.rechts = { id: pid, name: name(pid), verzahnt: true };
  }

  // 2) Stumpf anschließende Wand vor der Stirnseite: lichter Abstand 0 … STUMPF_TOLERANZ_MM,
  //    Überdeckung quer zur Wand > 0. Bei mehreren: kleinster Abstand, dann größte
  //    Überdeckung, dann Kennung — deterministisch.
  const x = lage.richtung === "x";
  /** @param {'links'|'rechts'} seite */
  const stumpf = (seite) => {
    let best = null;
    for (const w of waende) {
      const wid = String(w.id);
      if (wid === id || !w.lage) continue;
      const rb = wandRechteck(w.lage, pos[wid]);
      if (!rb) continue;
      const abstand = x
        ? (seite === "links" ? r.x_min - rb.x_max : rb.x_min - r.x_max)
        : (seite === "links" ? r.y_min - rb.y_max : rb.y_min - r.y_max);
      const quer = x
        ? Math.min(r.y_max, rb.y_max) - Math.max(r.y_min, rb.y_min)
        : Math.min(r.x_max, rb.x_max) - Math.max(r.x_min, rb.x_min);
      if (!(abstand >= 0 && abstand <= STUMPF_TOLERANZ_MM && quer > 0)) continue;
      const k = { id: wid, abstand, quer };
      if (!best || k.abstand < best.abstand || (k.abstand === best.abstand
          && (k.quer > best.quer || (k.quer === best.quer && k.id < best.id)))) best = k;
    }
    return best ? { id: best.id, name: name(best.id), verzahnt: false } : null;
  };
  if (!out.links) out.links = stumpf("links");
  if (!out.rechts) out.rechts = stumpf("rechts");
  return out;
}

/**
 * Kennzeichnung beider Wandenden. `nachbarn` aus `nachbarWaende` (oder `null`, wenn kein
 * Geschoss bekannt ist).
 * @param {any} we Wandelement
 * @param {ReturnType<typeof nachbarWaende>|null} [nachbarn]
 * @returns {{links:any|null, rechts:any|null}} je Ende `null` (keine Kennzeichnung) oder
 *   `{fuge:'stoss'|'brandschutz'|null, bauteil:string|null, verzahnt:boolean,
 *     partner_id:string|null, partner_name:string|null, nummer_fehlt:boolean, text:string}`
 */
export function anschlussEnden(we, nachbarn) {
  const leer = { links: null, rechts: null };
  if (!we) return leer;
  const vz = verzahnteEnden(we);
  const af = normAnschlussfugen(we.anschlussfugen);
  const ab = normAnschlussbauteile(we.anschlussbauteile);
  /** @param {'links'|'rechts'} s */
  const ende = (s) => {
    const nb = nachbarn ? nachbarn[s] : null;
    if (vz[s]) {
      const p = nb && nb.verzahnt ? nb : null;
      return { fuge: null, bauteil: "sembla", verzahnt: true, partner_id: p ? p.id : null,
        partner_name: p ? p.name : null, nummer_fehlt: !p,
        text: "verzahnt · " + ANSCHLUSSBAUTEIL_NAME.sembla + (p ? " " + p.name : "") };
    }
    const bauteil = ab[s];
    if (bauteil === "frei")
      return { fuge: null, bauteil, verzahnt: false, partner_id: null, partner_name: null,
        nummer_fehlt: false, text: ANSCHLUSSBAUTEIL_NAME.frei };
    const fuge = af[s] === "stoss" || af[s] === "brandschutz" ? af[s] : null;
    // Weder Bauteil noch Fuge: keine Kennzeichnung — Altbestand bleibt bit-gleich, auch wenn
    // im Geschoss eine Wand stumpf anschließt (Nachtrag Felix 06.12.: nicht ändern).
    if (!bauteil && !fuge) return null;
    const stumpf = nb && !nb.verzahnt ? nb : null;
    if (fuge) {
      let bt = "", p = null;
      if (bauteil === "sembla") {
        p = stumpf;
        bt = ANSCHLUSSBAUTEIL_NAME.sembla + (p ? " " + p.name : "");
      } else if (bauteil) bt = ANSCHLUSSBAUTEIL_NAME[bauteil];
      const ft = FUGE_KURZ[fuge];
      return { fuge, bauteil, verzahnt: false, partner_id: p ? p.id : null,
        partner_name: p ? p.name : null, nummer_fehlt: bauteil === "sembla" && !p,
        text: bt ? ft + " · " + bt : ft };
    }
    // Ohne Fuge, Bauteil angegeben („ohne Fuge · …“ entfällt, Nachtrag Felix 06.12.2026 22:10).
    // Korrekturrunde 5 (Felix 14.12.2026): die Nennung folgt ALLEIN der Eingabe im Wandmodul —
    // entweder freies Wandende oder ein angrenzendes Bauteil (Tür, Rohbau, SEMBLA-Wand). Rohbau
    // bzw. Tür ohne Fuge heißt also „Rohbau“/„Tür“ (nicht mehr „freies Wandende“), auch wenn
    // im Geschoss eine Wand stumpf davor steht. Nur bei SEMBLA-Wand kommt die Nummer der stumpf
    // erkannten Wand (≤ STUMPF_TOLERANZ_MM) dazu, sonst „SEMBLA-Wand“ ohne Nummer (nummer_fehlt).
    // Reine Anzeige: `anschluss_enden` geht in keine Rechnung ein.
    if (bauteil === "sembla")
      return { fuge: null, bauteil: "sembla", verzahnt: false,
        partner_id: stumpf ? stumpf.id : null, partner_name: stumpf ? stumpf.name : null,
        nummer_fehlt: !stumpf,
        text: ANSCHLUSSBAUTEIL_NAME.sembla + (stumpf ? " " + stumpf.name : "") };
    return { fuge: null, bauteil, verzahnt: false, partner_id: null, partner_name: null,
      nummer_fehlt: false, text: ANSCHLUSSBAUTEIL_NAME[bauteil] };
  };
  return { links: ende("links"), rechts: ende("rechts") };
}

/**
 * Korrekturrunde 6 (Felix 14.12.2026): HINWEIS, wenn die Eingabe am Wandende dem Geschoss
 * widerspricht — angegeben ist Rohbau, Tür oder freies Wandende (mit oder ohne Fuge), im
 * Geschoss schließt dort aber eine SEMBLA-Wand stumpf an (≤ STUMPF_TOLERANZ_MM). Nur Hinweis in
 * Modul 1: die Beschriftung folgt weiter allein der Eingabe ([D-11]), nichts wird geändert,
 * keine Rechenwirkung. Verzahnte Enden sind immer SEMBLA-Wand und widersprechen nie; ohne
 * Angabe (Altbestand) gibt es keinen Hinweis.
 * @param {any} we Wandelement
 * @param {ReturnType<typeof nachbarWaende>|null} [nachbarn]
 * @returns {{links:string|null, rechts:string|null}} je Ende der Hinweistext oder `null`
 */
export function geschossWidersprueche(we, nachbarn) {
  const out = { links: null, rechts: null };
  if (!we || !nachbarn) return out;
  const vz = verzahnteEnden(we);
  const ab = normAnschlussbauteile(we.anschlussbauteile);
  for (const s of /** @type {const} */ (["links", "rechts"])) {
    const nb = nachbarn[s], bt = ab[s];
    if (vz[s] || !nb || nb.verzahnt || !bt || bt === "sembla") continue;
    out[s] = WIDERSPRUCH_TEXT.replace("{eingabe}", ANSCHLUSSBAUTEIL_NAME[bt])
      .replace("{wand}", ANSCHLUSSBAUTEIL_NAME.sembla + " " + nb.name);
  }
  return out;
}

/** Wortlaut des Widerspruchs-Hinweises (Modul 1). */
export const WIDERSPRUCH_TEXT = "Eingabe „{eingabe}“, im Geschoss schließt hier aber {wand} "
  + "stumpf an — bitte prüfen";

/**
 * Lesende Sicht: das Wandelement mit `anschluss_enden`. Ohne Kennzeichnung an beiden Enden
 * kommt DASSELBE Objekt zurück — Wände ohne Angabe bleiben bit-gleich. Nie gespeichert.
 * @param {any} we @param {{links:any, rechts:any}} enden
 */
export function mitAnschlussEnden(we, enden) {
  if (!we || !enden || (!enden.links && !enden.rechts)) return we;
  return { ...we, anschluss_enden: { links: enden.links, rechts: enden.rechts } };
}

/**
 * Die Kennzeichnung einer Wand aus einer Projektmappe/einem Geschoss (rein): `ort` wie
 * `findeWand(mappe, id)`, `holeElement` liest Partner.
 * @param {any} we @param {{geschoss:any, wand:any}|null} ort @param {string} wandId
 * @param {(id:string)=>any} holeElement
 */
export function mitAnschlussAusOrt(we, ort, wandId, holeElement) {
  if (!we) return we;
  let nb = null;
  try { nb = nachbarWaende(ort, wandId, holeElement, we); } catch { nb = null; }
  return mitAnschlussEnden(we, anschlussEnden(we, nb));
}

/**
 * Widerspruchs-Hinweise ([geschossWidersprueche]) aus dem Speicher — derselbe Weg wie
 * `anschlussAusSpeicher`. Ohne Verortung keine Hinweise.
 * @param {any} store @param {string|null} wandId @param {any} we
 */
export function widerspruecheAusSpeicher(store, wandId, we) {
  if (!we) return { links: null, rechts: null };
  let nb = null;
  try {
    const ort = store && wandId && store.wandVerortung ? store.wandVerortung(wandId) : null;
    nb = nachbarWaende(ort, String(wandId || ""), (x) => (store ? store.holeElement(x) : null), we);
  } catch { nb = null; }
  return geschossWidersprueche(we, nb);
}

/**
 * Der gemeinsame Weg für Modul 1/7: Kennzeichnung aus dem Speicher (`wandVerortung`,
 * `holeElement`).
 * @param {any} store @param {string|null} wandId @param {any} we
 */
export function anschlussAusSpeicher(store, wandId, we) {
  if (!we) return we;
  let ort = null;
  try { ort = store && wandId && store.wandVerortung ? store.wandVerortung(wandId) : null; } catch { ort = null; }
  return mitAnschlussAusOrt(we, ort, String(wandId || ""), (x) => (store ? store.holeElement(x) : null));
}
