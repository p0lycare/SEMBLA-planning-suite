// @ts-check
/**
 * SEMBLA Wandnummerierung nach Lage im Geschoss (Felix Bauroth/Tibor 13.12.2026, Todoist
 * „Wandnummerierung nach Lage im Geschoss“) — die EINE reine Ableitung, in welcher
 * Reihenfolge die Wände eines Geschosses nummeriert werden, damit nebeneinanderliegende Wände
 * aufeinanderfolgende Nummern bekommen.
 *
 * Regeln (freigegeben 13.12.2026):
 *  - Aus der Lage (Löserposition bzw. `lage.start_mm`, `richtung`, `laenge_grid`) werden
 *    WANDZÜGE gebildet: Wände, deren Enden sich treffen (Ecke oder gerade Fortsetzung), bilden
 *    einen Zug. Trifft ein Wandende eine andere Wand in der Mitte, ist das ein T-Stoß: die
 *    durchgehende Wand gehört zu ihrem Zug, die stoßende Wand beginnt einen Abzweig.
 *  - Start LINKS OBEN im Positionsplan (Welt-mm, y nach unten: kleinstes y, dann kleinstes x).
 *    Ein geschlossener Zug (Raum) wird im UHRZEIGERSINN umlaufen, beginnend an der oberen Wand
 *    der linken oberen Ecke. Ein offener Zug beginnt an seinem Ende, das weiter links oben liegt.
 *  - Am T-Stoß wird erst der Zug zu Ende gezählt, danach folgen die Abzweige in
 *    Abgangsreihenfolge (Lage entlang des Zugs in Zählrichtung); jeder Abzweig beginnt an
 *    seinem stoßenden Ende und wird ebenso erst zu Ende gezählt, dann seine Abzweige.
 *  - Unverbundene Zuggruppen folgen danach, sortiert oben → unten, links → rechts (ihr Punkt
 *    links oben). Unverortete Wände stehen am Ende in ihrer bisherigen Nummernfolge.
 *  - Keine Lücken: die Wände bekommen 1 … n.
 *
 * Kontakt: zwei Wandrechtecke (125 mm breit, `wandRechteck`) mit höchstens
 * `KONTAKT_TOLERANZ_MM` lichtem Abstand. Ob ein Wandende beteiligt ist, entscheidet die Lage des
 * Achsschnittpunkts: höchstens `ENDZONE_MM` (halbe Wandbreite + Toleranz) vom Ende entfernt ⇒
 * Ende, sonst Mitte. Ende–Ende ⇒ Ecke (bzw. gerade Fortsetzung bei gleicher Achse),
 * Ende–Mitte ⇒ T-Stoß, Mitte–Mitte (Kreuzung) und nebeneinander liegende parallele Wände
 * verbinden NICHT. Treffen sich an einer Stelle mehr als zwei Enden, bilden zuerst die
 * gleichachsigen ein Paar (die durchgehende Linie), übrige Enden werden Abzweige.
 *
 * Rein und DOM-frei, deterministisch (Eingabereihenfolge ist nur letzter Gleichstandsbrecher).
 * Gespeichert wird hier nichts — angewandt wird die Reihenfolge in `sembla-projektmappe.js`
 * (`nummeriereGeschossNeu`). Tests: `tests/module/test-wandnummern.mjs`.
 */

import { loese, wandRechteck, normLage, laengeMm, lageFehler, ursprungPunkt, HALB_BREITE_MM } from "./sembla-constraints.js";

/** Größter lichter Abstand (mm), bis zu dem sich zwei Wände berühren (wie `STUMPF_TOLERANZ_MM`). */
export const KONTAKT_TOLERANZ_MM = 20;

/** Abstand des Achsschnittpunkts vom Wandende (mm), bis zu dem der Kontakt am ENDE liegt. */
export const ENDZONE_MM = HALB_BREITE_MM + KONTAKT_TOLERANZ_MM;

/** Hinweistext, wenn die Nummern eines Geschosses nicht der Auto-Nummerierung folgen. */
export const HINWEIS_NICHT_FORTLAUFEND = "Nummern nicht fortlaufend";

/**
 * @typedef {{id:string, i:number, r:'x'|'y', L:number,
 *            p:[{x:number,y:number},{x:number,y:number}],
 *            rect:{x_min:number,x_max:number,y_min:number,y_max:number}}} Seg
 * @typedef {{id:string, vor:boolean}} Glied   vor = von start_mm (Ende 0) zu Ende 1 gezählt
 */

/** Sortierschlüssel „links oben“: erst y (oben), dann x (links). */
function _vglPunkt(a, b) { return (a.y - b.y) || (a.x - b.x); }

/**
 * Die verorteten Wände eines Geschosses als Strecken. `positionen` sind die Löserpositionen
 * (`loese(...).positionen`); fehlt eine, gilt `lage.start_mm`.
 * @param {ReadonlyArray<any>} waende @param {Record<string,{x:number,y:number}>} [positionen]
 * @returns {Seg[]}
 */
export function wandStrecken(waende, positionen) {
  /** @type {Seg[]} */
  const out = [];
  (waende || []).forEach((w, i) => {
    if (!w || w.id == null || w.lage == null || lageFehler(w.lage).length) return;
    const id = String(w.id);
    const l = /** @type {any} */ (normLage(w.lage));
    const pos = (positionen && positionen[id]) || l.start_mm;
    const rect = wandRechteck(l, pos);
    const L = laengeMm(l);
    if (!rect || L == null) return;
    const p0 = { x: pos.x, y: pos.y };
    const p1 = l.richtung === "x" ? { x: pos.x + L, y: pos.y } : { x: pos.x, y: pos.y + L };
    out.push({ id, i, r: l.richtung, L, p: [p0, p1], rect });
  });
  return out;
}

/** Lage eines Achspunkts auf einer Wand: Ende 0/1 oder Mitte. @param {number} s @param {number} L */
function _stelle(s, L) {
  const d0 = Math.abs(s), d1 = Math.abs(L - s);
  if (Math.min(d0, d1) <= ENDZONE_MM) return d0 <= d1 ? 0 : 1;
  return (s > 0 && s < L) ? "mitte" : null;
}

/**
 * Alle Kontakte zwischen den Strecken.
 * @param {Seg[]} segs
 * @returns {Array<{a:Seg, ea:0|1|'mitte', sa:number, b:Seg, eb:0|1|'mitte', sb:number, gleichachsig:boolean}>}
 */
export function kontakte(segs) {
  const out = [];
  const T = KONTAKT_TOLERANZ_MM;
  for (let i = 0; i < segs.length; i++) {
    for (let j = i + 1; j < segs.length; j++) {
      const a = segs[i], b = segs[j];
      const gx = Math.max(0, b.rect.x_min - a.rect.x_max, a.rect.x_min - b.rect.x_max);
      const gy = Math.max(0, b.rect.y_min - a.rect.y_max, a.rect.y_min - b.rect.y_max);
      if (gx > T || gy > T) continue;
      if (a.r === b.r) {
        // Parallel: nur GLEICHACHSIG (gerade Fortsetzung) verbindet, nebeneinander nicht.
        const q = a.r === "x" ? "y" : "x";
        if (Math.abs(a.p[0][q] - b.p[0][q]) >= HALB_BREITE_MM) continue;
        const r = a.r;
        if (Math.abs(a.p[1][r] - b.p[0][r]) <= T) out.push({ a, ea: 1, sa: a.L, b, eb: 0, sb: 0, gleichachsig: true });
        else if (Math.abs(b.p[1][r] - a.p[0][r]) <= T) out.push({ a, ea: 0, sa: 0, b, eb: 1, sb: b.L, gleichachsig: true });
        continue;
      }
      const X = a.r === "x" ? a : b, Y = a.r === "x" ? b : a;
      const sX = Y.p[0].x - X.p[0].x;            // Achsschnitt entlang der x-Wand
      const sY = X.p[0].y - Y.p[0].y;            // … entlang der y-Wand
      const eX = _stelle(sX, X.L), eY = _stelle(sY, Y.L);
      if (eX == null || eY == null || (eX === "mitte" && eY === "mitte")) continue;
      const k = { X: { e: eX, s: Math.min(X.L, Math.max(0, sX)) }, Y: { e: eY, s: Math.min(Y.L, Math.max(0, sY)) } };
      const ka = a === X ? k.X : k.Y, kb = a === X ? k.Y : k.X;
      out.push({ a, ea: ka.e, sa: ka.s, b, eb: kb.e, sb: kb.s, gleichachsig: false });
    }
  }
  return out;
}

/**
 * Wandzüge bilden: Enden paaren (gleichachsig zuerst, dann kürzester Abstand der Endpunkte,
 * dann Eingabereihenfolge) und die Paare zu Ketten bzw. Ringen verbinden.
 * @param {Seg[]} segs
 * @returns {{zuege:Array<{segs:Seg[], ring:boolean, partner:Map<string,any>}>,
 *            zugVon:Map<string,number>, links:Array<{von:number, wand:string, s:number,
 *            zu:number, zuWand:string, zuEnde:0|1|null}>}}
 */
export function wandZuege(segs) {
  const ks = kontakte(segs);
  /** @type {Map<string, {seg:Seg, e:0|1}|null>} Schlüssel `id|ende` */
  const partner = new Map();
  const ecken = ks.filter((k) => k.ea !== "mitte" && k.eb !== "mitte");
  const abst = (k) => Math.abs(k.a.p[/** @type {0|1} */ (k.ea)].x - k.b.p[/** @type {0|1} */ (k.eb)].x)
    + Math.abs(k.a.p[/** @type {0|1} */ (k.ea)].y - k.b.p[/** @type {0|1} */ (k.eb)].y);
  ecken.sort((u, v) => (Number(v.gleichachsig) - Number(u.gleichachsig)) || (abst(u) - abst(v))
    || (u.a.i - v.a.i) || (u.b.i - v.b.i));
  /** @type {typeof ks} */
  const rest = ks.filter((k) => k.ea === "mitte" || k.eb === "mitte");
  for (const k of ecken) {
    const ka = `${k.a.id}|${k.ea}`, kb = `${k.b.id}|${k.eb}`;
    if (partner.has(ka) || partner.has(kb)) { rest.push(k); continue; }
    partner.set(ka, { seg: k.b, e: k.eb });
    partner.set(kb, { seg: k.a, e: k.ea });
  }

  // Ketten: von einem freien Ende (bzw. bei Ringen von irgendwo) entlang der Paare.
  /** @type {Array<{segs:Seg[], ring:boolean, partner:Map<string,any>}>} */
  const zuege = [];
  /** @type {Map<string,number>} */
  const zugVon = new Map();
  const nimm = (start, e0) => {           // Kette ab `start`, eingetreten über Ende e0
    const liste = [];
    let s = start, ein = e0;
    for (;;) {
      liste.push(s); zugVon.set(s.id, zuege.length);
      const aus = /** @type {0|1} */ (1 - ein);
      const p = partner.get(`${s.id}|${aus}`);
      if (!p || zugVon.has(p.seg.id)) return { liste, ring: !!p && p.seg === start };
      s = p.seg; ein = p.e;
    }
  };
  for (const s of segs) {                 // erst offene Ketten (beginnen an einem freien Ende)
    if (zugVon.has(s.id)) continue;
    for (const e of /** @type {const} */ ([0, 1])) {
      if (zugVon.has(s.id) || partner.has(`${s.id}|${e}`)) continue;
      const { liste } = nimm(s, e);
      zuege.push({ segs: liste, ring: false, partner });
    }
  }
  for (const s of segs) {                 // übrig: Ringe
    if (zugVon.has(s.id)) continue;
    const { liste } = nimm(s, 0);
    zuege.push({ segs: liste, ring: true, partner });
  }

  /** @type {Array<{von:number, wand:string, s:number, zu:number, zuWand:string, zuEnde:0|1|null}>} */
  const links = [];
  for (const k of rest) {
    const za = /** @type {number} */ (zugVon.get(k.a.id)), zb = /** @type {number} */ (zugVon.get(k.b.id));
    if (za === zb) continue;
    const endeA = k.ea === "mitte" ? null : /** @type {0|1} */ (k.ea);
    const endeB = k.eb === "mitte" ? null : /** @type {0|1} */ (k.eb);
    // Ein Ende ist nur dann Startpunkt des Abzweigs, wenn es dort FREI ist (Zugende).
    const frei = (seg, e) => (e != null && !partner.has(`${seg.id}|${e}`)) ? e : null;
    links.push({ von: za, wand: k.a.id, s: k.sa, zu: zb, zuWand: k.b.id, zuEnde: frei(k.b, endeB) });
    links.push({ von: zb, wand: k.b.id, s: k.sb, zu: za, zuWand: k.a.id, zuEnde: frei(k.a, endeA) });
  }
  return { zuege, zugVon, links };
}

/**
 * Einen Zug in Zählrichtung ordnen.
 * @param {{segs:Seg[], ring:boolean, partner:Map<string,any>}} zug
 * @param {{seg:Seg, ein:0|1}} start Wand und Ende, über das gezählt wird (Eintritt)
 * @returns {Glied[]}
 */
function _ordne(zug, start) {
  /** @type {Glied[]} */
  const out = [];
  const gesehen = new Set();
  let s = start.seg, ein = start.ein;
  while (s && !gesehen.has(s.id)) {
    gesehen.add(s.id);
    out.push({ id: s.id, vor: ein === 0 });
    const p = zug.partner.get(`${s.id}|${1 - ein}`);
    if (!p) break;
    s = p.seg; ein = p.e;
  }
  return out;
}

/** Freie Enden eines offenen Zugs: [{seg, ein}] (höchstens zwei). */
function _freieEnden(zug) {
  const out = [];
  for (const s of zug.segs) {
    for (const e of /** @type {const} */ ([0, 1])) {
      if (!zug.partner.has(`${s.id}|${e}`)) out.push({ seg: s, ein: e });
    }
  }
  return out;
}

/** Standardstart eines Zugs: offen ⇒ Ende links oben; Ring ⇒ Uhrzeigersinn ab der Ecke links oben. */
function _standardStart(zug) {
  if (!zug.ring) {
    const enden = _freieEnden(zug);
    enden.sort((u, v) => _vglPunkt(u.seg.p[u.ein], v.seg.p[v.ein]) || (u.seg.i - v.seg.i) || (u.ein - v.ein));
    return enden[0];
  }
  // Ring: Umlaufsinn über die Shoelace-Fläche (y nach unten ⇒ positiv = Uhrzeigersinn).
  const erste = { seg: zug.segs[0], ein: /** @type {0|1} */ (0) };
  const folge = _ordne(zug, erste);
  const nach = new Map(zug.segs.map((s) => [s.id, s]));
  const pkt = [];
  for (const g of folge) { const s = nach.get(g.id); pkt.push(g.vor ? s.p[0] : s.p[1], g.vor ? s.p[1] : s.p[0]); }
  let A = 0;
  for (let i = 0; i < pkt.length; i++) { const u = pkt[i], v = pkt[(i + 1) % pkt.length]; A += u.x * v.y - v.x * u.y; }
  const vorUhr = A >= 0;                 // gilt `vor` der ersten Folge als Uhrzeigersinn?
  // Im Uhrzeigersinn laufen die OBEREN Kanten nach +x: Start ist die oberste solche Wand
  // (dann die linke). Rückfall (keine x-Wand): Eintrittspunkt links oben.
  const kand = folge.map((g) => {
    const s = nach.get(g.id), vor = vorUhr ? g.vor : !g.vor;
    return { seg: s, ein: /** @type {0|1} */ (vor ? 0 : 1), vor };
  });
  const oben = kand.filter((k) => k.seg.r === "x" && k.vor);
  const pool = oben.length ? oben : kand;
  pool.sort((u, v) => _vglPunkt(u.seg.p[u.ein], v.seg.p[v.ein]) || (u.seg.i - v.seg.i));
  return { seg: pool[0].seg, ein: pool[0].ein };
}

/**
 * Die Reihenfolge der Auto-Nummerierung für eine Wandliste.
 * @param {ReadonlyArray<any>} waende Wandeinträge `{id, lage, nr?}` (Mappenreihenfolge)
 * @param {Record<string,{x:number,y:number}>} [positionen] Löserpositionen
 * @returns {{reihenfolge:string[], zuege:Array<{ids:string[], ring:boolean}>, unverortet:string[]}}
 */
export function autoReihenfolge(waende, positionen) {
  const liste = (waende || []).filter((w) => w && w.id != null);
  const segs = wandStrecken(liste, positionen);
  const { zuege, links } = wandZuege(segs);
  const nachId = new Map(segs.map((s) => [s.id, s]));

  // Zuggruppen (über Abzweige verbunden).
  const gruppe = zuege.map((_, i) => i);
  const wurzel = (i) => { while (gruppe[i] !== i) { gruppe[i] = gruppe[gruppe[i]]; i = gruppe[i]; } return i; };
  for (const l of links) { const a = wurzel(l.von), b = wurzel(l.zu); if (a !== b) gruppe[Math.max(a, b)] = Math.min(a, b); }
  /** Punkt links oben eines Zugs (Achsendpunkte). */
  const lo = (zi) => zuege[zi].segs.flatMap((s) => s.p).sort(_vglPunkt)[0];
  const minI = (zi) => Math.min(...zuege[zi].segs.map((s) => s.i));
  const gruppen = new Map();
  zuege.forEach((_, zi) => { const g = wurzel(zi); if (!gruppen.has(g)) gruppen.set(g, []); gruppen.get(g).push(zi); });
  const gruppenListe = [...gruppen.values()].map((zis) => {
    zis.sort((a, b) => _vglPunkt(lo(a), lo(b)) || (minI(a) - minI(b)));
    return zis;
  }).sort((a, b) => _vglPunkt(lo(a[0]), lo(b[0])) || (minI(a[0]) - minI(b[0])));

  /** @type {string[]} */
  const reihenfolge = [];
  /** @type {Array<{ids:string[], ring:boolean}>} */
  const zugInfo = [];
  const gezaehlt = new Set();
  const zaehle = (zi, start) => {
    gezaehlt.add(zi);
    const zug = zuege[zi];
    const folge = _ordne(zug, start || _standardStart(zug));
    const pos = new Map();
    let lauf = 0;
    for (const g of folge) {
      reihenfolge.push(g.id);
      pos.set(g.id, { ab: lauf, vor: g.vor });
      lauf += /** @type {Seg} */ (nachId.get(g.id)).L;
    }
    zugInfo.push({ ids: folge.map((g) => g.id), ring: zug.ring });
    const kinder = links.filter((l) => l.von === zi && !gezaehlt.has(l.zu)).map((l) => {
      const p = pos.get(l.wand), s = /** @type {Seg} */ (nachId.get(l.wand));
      return { l, at: p.ab + (p.vor ? l.s : s.L - l.s) };
    });
    kinder.sort((u, v) => (u.at - v.at) || _vglPunkt(lo(u.l.zu), lo(v.l.zu)) || (minI(u.l.zu) - minI(v.l.zu)));
    for (const { l } of kinder) {
      if (gezaehlt.has(l.zu)) continue;
      const kz = zuege[l.zu];
      const st = (!kz.ring && l.zuEnde != null) ? { seg: /** @type {Seg} */ (nachId.get(l.zuWand)), ein: l.zuEnde } : null;
      zaehle(l.zu, st);
    }
  };
  for (const zis of gruppenListe) {
    for (const zi of zis) if (!gezaehlt.has(zi)) zaehle(zi, null);
  }

  const verortet = new Set(reihenfolge);
  const unverortet = liste.map((w, i) => ({ id: String(w.id), i, nr: _nr(w.nr) }))
    .filter((x) => !verortet.has(x.id))
    .sort((a, b) => (a.nr == null) - (b.nr == null) || (a.nr != null && b.nr != null ? a.nr - b.nr : 0) || a.i - b.i)
    .map((x) => x.id);
  return { reihenfolge: [...reihenfolge, ...unverortet], zuege: zugInfo, unverortet };
}

function _nr(v) {
  const n = typeof v === "number" || typeof v === "string" ? +v : NaN;
  return v !== "" && Number.isInteger(n) && n >= 1 ? n : null;
}

/** Löserpositionen eines Geschosses (dieselbe Lage, die Positionsplan und Editor zeichnen). */
export function geschossPositionen(geschoss) {
  try {
    return loese(geschoss.waende || [], geschoss.bemassungen || [], ursprungPunkt(geschoss.ursprung_mm)).positionen || {};
  } catch { return {}; }
}

/**
 * Vorschlag der Auto-Nummerierung eines Geschosses: je Wand alte und neue Nummer.
 * @param {any} geschoss normalisiertes Geschoss der Mappe
 * @returns {Array<{id:string, name:string, alt:number|null, neu:number}>} in neuer Reihenfolge
 */
export function autoNummern(geschoss) {
  const waende = (geschoss && geschoss.waende) || [];
  const { reihenfolge } = autoReihenfolge(waende, geschossPositionen(geschoss));
  const nach = new Map(waende.map((w) => [String(w.id), w]));
  return reihenfolge.map((id, k) => {
    const w = nach.get(id);
    return { id, name: String((w && w.name) || id), alt: _nr(w && w.nr), neu: k + 1 };
  });
}

/**
 * Befund für den Hinweis „Nummern nicht fortlaufend“ (Modul 9): Lücken (Nummern nicht 1 … n)
 * und Abweichung von der Reihenfolge der Auto-Nummerierung.
 * @param {any} geschoss
 * Von Hand nummerierte Geschosse (`nummern_manuell`) prüft der Befund nur auf Lücken ab
 * `nummern_start` — die Reihenfolge nach Lage ist dort ausdrücklich nicht gewollt.
 * @returns {{luecken:number[], abweichend:boolean, fortlaufend:boolean, aenderungen:number,
 *            manuell:boolean, start:number}}
 */
export function nummernBefund(geschoss) {
  const vorschlag = autoNummern(geschoss);
  const nummern = vorschlag.map((v) => v.alt).filter((n) => n != null).sort((a, b) => a - b);
  const max = nummern.length ? nummern[nummern.length - 1] : 0;
  const da = new Set(nummern);
  // Von Hand nummeriert (14.12.2026): die eigene Reihenfolge gilt, verglichen wird nur noch auf
  // Lücken — ab der gespeicherten Startnummer (`nummern_start`, Standard 1).
  const manuell = !!(geschoss && geschoss.nummern_manuell === true);
  const start = manuell ? handStartNorm(geschoss.nummern_start) : 1;
  const luecken = [];
  for (let n = start; n <= max; n++) if (!da.has(n)) luecken.push(n);
  if (manuell) {
    return { luecken, abweichend: false, fortlaufend: luecken.length === 0, aenderungen: 0, manuell, start };
  }
  const aenderungen = vorschlag.filter((v) => v.alt !== v.neu).length;
  return { luecken, abweichend: aenderungen > 0, fortlaufend: aenderungen === 0, aenderungen, manuell, start };
}

// --- Von Hand nummerieren (Felix Bauroth 13./14.12.2026, Todoist 6j9FqcrG6v9ww3w5) ----------
//
// Zweiter Weg neben der Auto-Nummerierung: im Positionsplan (Modul 9) sind alle Blasen leer,
// jeder Klick auf eine Blase vergibt die nächste Nummer, Ziehen über mehrere Blasen vergibt
// fortlaufend in Überfahr-Reihenfolge. Der Zustand ist rein und unveränderlich (jede Funktion
// liefert einen NEUEN Zustand, bei „nichts zu tun“ denselben): die Oberfläche hält ihn nur.
//
//  - Nummer = Start + Stelle in der Klickfolge ⇒ keine Lücken, keine doppelten Nummern.
//  - Ein Klick auf eine schon nummerierte Blase nimmt NICHTS weg (dafür Rückgängig).
//  - Rückgängig geht schrittweise: ein Klick und jede beim Ziehen überfahrene Blase sind je ein
//    Schritt, „Rest automatisch“ ist EIN Schritt.
//  - „Rest automatisch“ hängt die übrigen Wände in der Auto-Reihenfolge an (`autoReihenfolge`).
//  - Übernehmen erst, wenn jede Wand genau eine Nummer hat (`handPruefung(z).ok`).
//  - Startnummer frei (ganze Zahl ab 1, Standard 1); ungültig ⇒ 1. Das Ergebnis ist
//    lückenlos ab Start (Start … Start + n − 1); geprüft wird das in `handPruefung`.

/**
 * @typedef {{ids:string[], start:number, folge:string[], schritte:number[]}} HandZustand
 *   ids = alle Wände des Geschosses, folge = vergebene Wände in Nummernfolge,
 *   schritte = Anzahl Wände je Bedienschritt (für Rückgängig).
 */

/** Startnummer normalisieren: ganze Zahl ab 1, sonst 1. @param {any} v @returns {number} */
export function handStartNorm(v) {
  const n = typeof v === "number" ? v : (typeof v === "string" && v.trim() !== "" ? +v : NaN);
  return Number.isInteger(n) && n >= 1 ? n : 1;
}

/**
 * Neuen Zustand anlegen: alle Blasen leer.
 * @param {ReadonlyArray<string>} ids Kennungen aller Wände des Geschosses
 * @param {any} [start] Startnummer (Standard 1)
 * @returns {HandZustand}
 */
export function handNeu(ids, start) {
  const eindeutig = [...new Set((ids || []).map(String))];
  return { ids: eindeutig, start: handStartNorm(start), folge: [], schritte: [] };
}

/** Startnummer ändern (die schon vergebenen Wände behalten ihre Stelle). @param {HandZustand} z @param {any} start */
export function handStart(z, start) {
  const s = handStartNorm(start);
  return s === z.start ? z : { ...z, start: s };
}

/**
 * Eine Wand nummerieren (Klick auf ihre Blase). Unbekannte oder schon nummerierte Wände
 * ändern nichts — es kommt derselbe Zustand zurück.
 * @param {HandZustand} z @param {string} id @returns {HandZustand}
 */
export function handVergib(z, id) {
  const k = String(id);
  if (!z.ids.includes(k) || z.folge.includes(k)) return z;
  return { ...z, folge: [...z.folge, k], schritte: [...z.schritte, 1] };
}

/**
 * Mehrere Wände in Überfahr-Reihenfolge nummerieren (Ziehen); jede neu nummerierte Wand ist
 * ein eigener Rückgängig-Schritt. @param {HandZustand} z @param {ReadonlyArray<string>} ids
 */
export function handVergibFolge(z, ids) {
  return (ids || []).reduce((acc, id) => handVergib(acc, id), z);
}

/**
 * „Rest automatisch“: alle noch nicht nummerierten Wände in der Auto-Reihenfolge anhängen
 * (EIN Rückgängig-Schritt). Wände, die in `autoFolge` fehlen, folgen in Mappenreihenfolge.
 * @param {HandZustand} z @param {ReadonlyArray<string>} autoFolge Reihenfolge aus `autoReihenfolge`
 */
export function handRest(z, autoFolge) {
  const da = new Set(z.folge);
  const rest = [];
  for (const id of [...(autoFolge || []).map(String), ...z.ids]) {
    if (!da.has(id) && z.ids.includes(id)) { da.add(id); rest.push(id); }
  }
  if (!rest.length) return z;
  return { ...z, folge: [...z.folge, ...rest], schritte: [...z.schritte, rest.length] };
}

/** Letzten Schritt zurücknehmen (nichts vergeben ⇒ derselbe Zustand). @param {HandZustand} z */
export function handRueckgaengig(z) {
  if (!z.schritte.length) return z;
  const n = z.schritte[z.schritte.length - 1];
  return { ...z, folge: z.folge.slice(0, z.folge.length - n), schritte: z.schritte.slice(0, -1) };
}

/** Vergebene Nummer einer Wand oder null. @param {HandZustand} z @param {string} id */
export function handNummer(z, id) {
  const i = z.folge.indexOf(String(id));
  return i < 0 ? null : z.start + i;
}

/** Die Nummer, die der nächste Klick vergibt. @param {HandZustand} z */
export function handNaechste(z) {
  return z.start + z.folge.length;
}

/**
 * Prüfung vor dem Übernehmen: jede Wand genau einmal, Nummern lückenlos ab Start.
 * @param {HandZustand} z
 * @returns {{ok:boolean, vollstaendig:boolean, fehlend:string[], fehler:string[],
 *            start:number, ende:number, startUeber1:boolean}}
 */
export function handPruefung(z) {
  const fehler = [];
  if (!(Number.isInteger(z.start) && z.start >= 1)) fehler.push("Die Startnummer muss eine ganze Zahl ab 1 sein.");
  const gesehen = new Set();
  const doppelt = [];
  for (const id of z.folge) { if (gesehen.has(id)) doppelt.push(id); gesehen.add(id); }
  if (doppelt.length) fehler.push(`Doppelt nummeriert: ${doppelt.join(", ")}.`);
  const fremd = z.folge.filter((id) => !z.ids.includes(id));
  if (fremd.length) fehler.push(`Nicht in diesem Geschoss: ${fremd.join(", ")}.`);
  // Lückenlos ab Start ist strukturell: Nummer = Start + Stelle, also genau Start … Start + n − 1,
  // sobald jede Wand genau einmal in der Folge steht (vollständig, nicht doppelt, nicht fremd).
  const fehlend = z.ids.filter((id) => !gesehen.has(id));
  const vollstaendig = fehlend.length === 0 && z.folge.length === z.ids.length;
  return { ok: vollstaendig && fehler.length === 0, vollstaendig, fehlend, fehler,
    start: z.start, ende: z.start + z.ids.length - 1, startUeber1: z.start > 1 };
}

/**
 * Nummer der Blase, die ein Punkt trifft (Papier-mm): die nächstliegende Blasenmitte innerhalb
 * `radius`. Rein; die Lagen kommen aus dem gezeichneten Blatt (`lageplanSvg().blasen`) — so
 * bleiben auch ausgewichene und gezogene Blasen genau dort klickbar, wo sie stehen.
 * @param {ReadonlyArray<{wand:string, cx:number, cy:number}>} blasen
 * @param {{x:number,y:number}} p @param {number} radius
 * @returns {string|null} Wandkennung
 */
export function blaseAmPunkt(blasen, p, radius) {
  let best = null, bestD = Infinity;
  for (const b of blasen || []) {
    const d = Math.hypot(b.cx - p.x, b.cy - p.y);
    if (d <= radius && d < bestD) { best = b.wand; bestD = d; }
  }
  return best;
}

/**
 * Blasen entlang einer Zeigerstrecke (Ziehen) in Überfahr-Reihenfolge: die Strecke a → b wird
 * in Schritten von höchstens `schritt` abgetastet, damit ein schneller Zug keine Blase
 * überspringt. Jede Blase höchstens einmal.
 * @param {ReadonlyArray<{wand:string, cx:number, cy:number}>} blasen
 * @param {{x:number,y:number}} a @param {{x:number,y:number}} b
 * @param {number} radius @param {number} [schritt]
 * @returns {string[]}
 */
export function blasenAufStrecke(blasen, a, b, radius, schritt) {
  const s = schritt && schritt > 0 ? schritt : radius / 2;
  const L = Math.hypot(b.x - a.x, b.y - a.y);
  const n = Math.max(1, Math.ceil(L / s));
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const id = blaseAmPunkt(blasen, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, radius);
    if (id != null && !out.includes(id)) out.push(id);
  }
  return out;
}
