// @ts-check
/**
 * SEMBLA Constraints — Bemassungen und Loeser des Layout-Editors
 * (Kapitel 16.10, [K-1]…[K-13]).
 *
 * Alle Waende sind achsparallel ([L-2]). Damit zerfaellt die Verortung in ZWEI
 * unabhaengige eindimensionale Aufgaben ([K-1]), und jede Bemassung ist eine
 * lineare Gleichung
 *
 *     wert(bis) − wert(von) = mass_mm
 *
 * Geloest wird direkt mit einer Vereinigungssuche, die den Abstand zur Wurzel
 * mitfuehrt ("union-find with offset") — KEINE Iteration, KEINE Toleranz,
 * KEINE Startwerte ([K-5]). Alle Werte sind Vielfache von 0,5 mm (Masse
 * ganzzahlig, Kantenabstand zur Mittellinie ±62,5 mm) und damit in IEEE-754
 * exakt darstellbar; ein Rundungsdrift kann nicht entstehen.
 *
 * Lage einer Wand ([L-1], Fassung ab C3.2; `orientierung` seit #84):
 *
 *   lage = { start_mm: {x, y}, richtung: "x"|"y",
 *            orientierung: "+x"|"-x"|"+y"|"-y", laenge_grid: n }
 *   lage = null                      // unverortet
 *
 * `start_mm` ist der Ankerpunkt: er liegt auf der MITTELLINIE der Wand, am Ende
 * mit der kleineren Koordinate. Position in Vielfachen von 0,5 mm (s. `_istHalbe`),
 * Laenge im 125-mm-Raster, Breite konstant 125 mm.
 *
 * `orientierung` ist die GERICHTETE Wandorientierung (#84): die Achse aus
 * `richtung` plus das Vorzeichen der Zeichenrichtung. Sie unterscheidet Vorder-
 * und Rueckseite der Wand und liegt GENAU EINMAL hier in der kanonischen Lage —
 * Geschosseditor und Lageplan leiten beide Aussenkanten ueber `wandSeiten()` ab.
 * KONVENTION: in Blickrichtung der Orientierung liegt die VORDERSEITE RECHTS
 * (Welt-/Papierkoordinaten, x nach rechts, y nach unten); ihre Normale ist die
 * um +90° gedrehte Orientierung ((dx,dy) → (−dy,dx)). Fuer Geometrie, Loeser und
 * Bemassung ist die Orientierung wirkungslos — sie erreicht weder `wandRechteck`
 * noch `bezugsOffset`. Altstaende ohne das Feld werden beim Lesen deterministisch
 * und verlustfrei auf die POSITIVE Richtung ihrer Achse normalisiert.
 *
 * Dieses Modul ist REIN und DOM-frei und importiert nichts. Es kennt weder
 * Projektmappe noch Speicher — es rechnet auf Listen von {id, lage},
 * Bemassungen und (seit #83) einer DURCHGEREICHTEN Nachschlagetabelle der
 * Verzahnungsbereiche. Persistenz liegt in `storage.js`, die Struktur in
 * `sembla-projektmappe.js`, die Bedienung in `docs/geschossplan.html`.
 *
 * Eigene Datei nach shared-Regel (b): eigene Tests (tests/module/test-constraints.mjs).
 */

/** Laengsraster in mm ([G-1]). Einheit der WandLAENGE ([L-1]). */
export const GRID_MM = 125;

/** Wandbreite in mm — konstant, nicht bemassbar ([K-2]). */
export const BREITE_MM = 125;

/** Abstand Mittellinie ↔ Laengskante. Vielfaches von 0,5 mm ([K-5]). */
export const HALB_BREITE_MM = BREITE_MM / 2;

/** Zulaessige Achsen ([K-1]). */
export const ACHSEN = /** @type {ReadonlyArray<'x'|'y'>} */ (["x", "y"]);

/**
 * Die vier — und einzigen — gerichteten Wandorientierungen (#84). Die
 * Achskomponente MUSS `lage.richtung` entsprechen; ein Widerspruch wird in
 * `lageFehler` gemeldet, nie still umgedeutet.
 */
export const ORIENTIERUNGEN = /** @type {ReadonlyArray<'+x'|'-x'|'+y'|'-y'>} */ (
  ["+x", "-x", "+y", "-y"]);

/**
 * Die beiden Wandseiten (#84) mit Kennbuchstabe und Kennfarbe — EINE Definition
 * fuer Geschosseditor und Lageplan. Die Farben sind bewusst keine der
 * Zustandsfarben aus [K-8], und die Kennzeichnung ist nie nur Farbe: der
 * Kennbuchstabe steht immer dabei.
 */
export const SEITEN = Object.freeze({
  vorder: Object.freeze({ kuerzel: "V", name: "Vorderseite", farbe: "#c2571a" }),
  rueck: Object.freeze({ kuerzel: "R", name: "Rückseite", farbe: "#5b3fa8" }),
});

/** Die drei — und einzigen — Bezuege je Wand und Achse ([K-2]). */
export const BEZUEGE = /** @type {ReadonlyArray<'min'|'mitte'|'max'>} */ (["min", "mitte", "max"]);

/** Kennung des Grundbezugs: der Geschossursprung ([K-4]). */
export const URSPRUNG = "@ursprung";

/**
 * Lage des Geschossursprungs, wenn keine gespeichert ist (#76). Das ist
 * zugleich die verlustfreie Deutung eines Altstands ohne das Feld: „Feld fehlt"
 * und „Feld ist 0/0" bedeuten exakt dasselbe, weshalb die Uebernahme idempotent
 * ist und ohne Formatbump auskommt.
 */
export const URSPRUNG_STANDARD = Object.freeze({ x: 0, y: 0 });

/**
 * Zustaende einer Wand und ihre Farben ([K-8]).
 * Vorrang: fehler > aktiv > bestimmt > frei.
 */
export const FARBEN = Object.freeze({
  fehler: "#d92b2b",    // rot   — Widerspruch [K-6], Kollision [K-13] oder (Geschossplan)
                        //         offener Durchbruch-Prüfhinweis [G-20]
  aktiv: "#1f9d4d",     // gruen — AKTIVE Wand (genau eine, in Bearbeitung). Mehrfach
                        //         AUSGEWAEHLTE Waende sind reine Bedienung und bekommen
                        //         keine eigene Zustandsfarbe, nur einen Rahmen.
  bestimmt: "#1a1a1a",  // schwarz — in x UND y bestimmt
  frei: "#7fb6e6",      // hellblau — in mindestens einer Achse frei
});

// --- kleine Helfer --------------------------------------------------------

function _zahlOderNull(v) {
  return (v == null || v === "" || !Number.isFinite(+v)) ? null : +v;
}

function _istGanzzahl(v) {
  return Number.isInteger(v);
}

/**
 * Vielfaches von 0,5 mm — das zulaessige Positionsraster ([L-1], Fassung ab C3.2).
 * Ganzzahlig geht nicht: die 125 mm breite Wand legt jede Laengskante genau
 * 62,5 mm neben ihre Mittellinie, ein Mass Kante→Mittellinie landet also
 * zwangslaeufig auf einem halben Millimeter. Kleiner wird es nie.
 */
function _istHalbe(v) {
  return Number.isFinite(v) && Number.isInteger(v * 2);
}

/** Die jeweils andere Achse. @param {'x'|'y'} achse */
export function andereAchse(achse) {
  return achse === "x" ? "y" : "x";
}

// --- Lage -----------------------------------------------------------------

/**
 * Eine Lage normalisieren. Krumme Werte werden NICHT gerundet ([L-1]) — sie
 * bleiben stehen und fallen in `lageFehler` auf.
 * @param {any} lage
 */
export function normLage(lage) {
  if (lage == null || typeof lage !== "object") return null;
  const s = lage.start_mm || {};
  // Altstand ohne gerichtete Orientierung (#84): deterministisch und verlustfrei
  // die POSITIVE Richtung der vorhandenen Achse — Altdaten trugen nie eine Seite,
  // es geht also nichts verloren. Ein gesetzter Wert bleibt unangetastet und wird
  // in `lageFehler` gegen die Achse geprueft, nie still umgedeutet.
  const orientierung = (lage.orientierung == null && ACHSEN.includes(lage.richtung))
    ? "+" + lage.richtung
    : (lage.orientierung == null ? null : String(lage.orientierung));
  return {
    start_mm: { x: _zahlOderNull(s.x), y: _zahlOderNull(s.y) },
    richtung: lage.richtung,
    orientierung,
    laenge_grid: _zahlOderNull(lage.laenge_grid),
  };
}

/**
 * Fehler einer Lage ([L-1]/[L-2]): Position ganzzahlig in mm, Richtung
 * orthogonal, Laenge ganzzahlig im 125-mm-Raster. `null` = unverortet, kein Fehler.
 * @param {any} lage @param {string} [bezeichnung] @returns {string[]}
 */
export function lageFehler(lage, bezeichnung) {
  const wo = bezeichnung ? `Wand „${bezeichnung}“: ` : "";
  if (lage == null) return [];
  const l = normLage(lage);
  if (!l) return [`${wo}Lage ist kein Objekt.`];
  const f = [];
  for (const a of ACHSEN) {
    const v = l.start_mm[a];
    if (!_istHalbe(v)) {
      f.push(`${wo}Position ${a} muss ein Vielfaches von 0,5 mm sein (gefunden: ${v ?? "—"}) — [L-1].`);
    }
  }
  if (!ACHSEN.includes(l.richtung)) {
    f.push(`${wo}Richtung muss „x“ oder „y“ sein (gefunden: ${l.richtung ?? "—"}) — [L-2].`);
  }
  // Gerichtete Orientierung (#84): nur die vier Werte, und die Achskomponente muss
  // zur Richtung passen. Fehlt sie bei ungueltiger Richtung, genuegt der eine
  // Richtungsfehler — normLage konnte dann keinen Standard bilden.
  if (l.orientierung != null || ACHSEN.includes(l.richtung)) {
    if (!ORIENTIERUNGEN.includes(l.orientierung)) {
      f.push(`${wo}Orientierung muss „+x“, „-x“, „+y“ oder „-y“ sein (gefunden: ${l.orientierung ?? "—"}) — #84.`);
    } else if (ACHSEN.includes(l.richtung) && l.orientierung.slice(1) !== l.richtung) {
      f.push(`${wo}Orientierung „${l.orientierung}“ widerspricht der Achse „${l.richtung}“ — gemeldet, nicht umgedeutet (#84).`);
    }
  }
  if (!_istGanzzahl(l.laenge_grid) || Number(l.laenge_grid) < 1) {
    f.push(`${wo}Länge muss ganzzahlig in Rastereinheiten und mindestens 1 sein (gefunden: ${l.laenge_grid ?? "—"}) — [L-1].`);
  }
  return f;
}

// --- Geschossursprung ([K-4], #76) ----------------------------------------

/**
 * Die Lage des Geschossursprungs normalisieren (#76). Fehlt der Punkt oder eine
 * seiner Koordinaten, gilt 0 — genau der Stand vor #76, als der Ursprung fest
 * auf (0,0) sass. Ein VORHANDENER, aber unbrauchbarer Wert wird NICHT auf 0
 * gebogen: er bleibt `null` und faellt in `ursprungFehler` auf ([P-9]).
 * @param {any} u @returns {{x:number|null, y:number|null}}
 */
export function normUrsprung(u) {
  const o = (u && typeof u === "object") ? u : {};
  const koord = (v) => (v == null || v === "") ? 0 : _zahlOderNull(v);
  return { x: koord(o.x), y: koord(o.y) };
}

/**
 * Fehler einer Ursprungslage (#76). Zulaessig sind Vielfache von 0,5 mm — dasselbe
 * Positionsraster wie die Wandlage ([L-1]); der Ursprung ist ein Punkt in
 * derselben Welt und bekommt kein eigenes, feineres Raster.
 * @param {any} u @param {string} [bezeichnung] @returns {string[]}
 */
export function ursprungFehler(u, bezeichnung) {
  const wo = bezeichnung ? `Geschoss „${bezeichnung}“: ` : "";
  if (u == null) return [];                                   // fehlt = 0/0 ([K-4])
  if (typeof u !== "object") return [`${wo}Ursprung ist kein Punkt.`];
  const n = normUrsprung(u);
  const f = [];
  for (const a of ACHSEN) {
    if (!_istHalbe(n[a])) {
      f.push(`${wo}Ursprung ${a} muss ein Vielfaches von 0,5 mm sein (gefunden: ${n[a] ?? "—"}) — [K-4]/[L-1].`);
    }
  }
  return f;
}

/**
 * Der WIRKSAME Ursprung: normalisiert, und bei fehlerhafter Angabe der Standard.
 * Der Loeser darf nie mit `null` rechnen — ein kaputtes Feld wird an seiner
 * Fundstelle gemeldet (`ursprungFehler`/`validiereMappe`) und hier nicht ein
 * zweites Mal stillschweigend gedeutet.
 * @param {any} u @returns {{x:number, y:number}}
 */
export function ursprungPunkt(u) {
  const n = normUrsprung(u);
  return {
    x: _istHalbe(n.x) ? /** @type {number} */ (n.x) : URSPRUNG_STANDARD.x,
    y: _istHalbe(n.y) ? /** @type {number} */ (n.y) : URSPRUNG_STANDARD.y,
  };
}

/**
 * Die deterministische Nachfuehrung der Ursprungsmasse beim VERSCHIEBEN des
 * Ursprungs (#76).
 *
 * Ein Ursprungsmass misst `mass = wert(bis) − U[achse]` ([K-4]: der Ursprung ist
 * immer der START). Soll die Wand stehen bleiben, folgt der neue Wert in
 * geschlossener Form:
 *
 *     mass' = mass − (U'[achse] − U[achse])
 *
 * Vorzeichen und Bezugsseite bleiben dabei KONSTRUKTIV erhalten: es gibt keine
 * zweite Leserichtung, und `bis` wird nicht angefasst. Masse zwischen zwei
 * Wandbezuegen sind Differenzen und von U unabhaengig — sie kommen nicht vor.
 *
 * Geprueft wird das Ergebnis mit `bemassungFehler`, also der EINEN vorhandenen
 * Massregel ([K-3] nicht negativ, [K-12] ganzzahlig). Es wird nichts gerundet,
 * gedreht oder geloescht: unbrauchbare Ergebnisse stehen in `ungueltig` und der
 * Aufrufer weist die ganze Uebernahme ab.
 *
 * @param {any[]} bemassungen @param {any} alt @param {any} neu
 * @param {Map<string,any>} [lagen] bekannte Waende (fuer die Massregeln)
 * @returns {{delta:{x:number,y:number},
 *            aenderungen:{id:string, achse:'x'|'y', alt_mm:number, neu_mm:number, bemassung:any}[],
 *            ungueltig:{id:string, achse:'x'|'y', alt_mm:number, neu_mm:number, fehler:string[]}[]}}
 */
export function ursprungNachfuehrung(bemassungen, alt, neu, lagen) {
  const a = ursprungPunkt(alt);
  const b = ursprungPunkt(neu);
  const delta = { x: b.x - a.x, y: b.y - a.y };
  const aenderungen = [];
  const ungueltig = [];
  for (const roh of (Array.isArray(bemassungen) ? bemassungen : [])) {
    const n = normBemassung(roh);
    if (n.von != null) continue;                              // kein Ursprungsmass
    const achse = /** @type {'x'|'y'} */ (n.achse);
    if (!ACHSEN.includes(achse) || !delta[achse]) continue;   // andere Achse: unberuehrt
    if (n.mass_mm == null) continue;                          // schon ohne Mass: faellt anderswo auf
    const neu_mm = n.mass_mm - delta[achse];
    const bem = { ...n, mass_mm: neu_mm };
    const fehler = bemassungFehler(bem, lagen);
    const eintrag = { id: n.id, achse, alt_mm: n.mass_mm, neu_mm };
    if (fehler.length) ungueltig.push({ ...eintrag, fehler });
    else aenderungen.push({ ...eintrag, bemassung: bem });
  }
  return { delta, aenderungen, ungueltig };
}

/** Wandlaenge in mm aus der Lage. `null` = unverortet/ungueltig. @param {any} lage */
export function laengeMm(lage) {
  const l = normLage(lage);
  return (l && _istGanzzahl(l.laenge_grid)) ? Number(l.laenge_grid) * GRID_MM : null;
}

/**
 * Offset eines Bezugs gegenueber dem Ankerpunkt `start_mm` ([K-2]).
 *
 *   laengs (Achse = Richtung):  min 0 · mitte L/2 · max L
 *   quer   (Achse ≠ Richtung):  min −62,5 · mitte 0 · max +62,5
 *
 * @param {any} lage @param {'x'|'y'} achse @param {'min'|'mitte'|'max'} bezug
 * @returns {number|null}
 */
export function bezugsOffset(lage, achse, bezug) {
  const l = normLage(lage);
  if (!l || !ACHSEN.includes(achse) || !BEZUEGE.includes(bezug)) return null;
  if (!ACHSEN.includes(l.richtung)) return null;
  if (achse === l.richtung) {
    const L = laengeMm(l);
    if (L == null) return null;
    return bezug === "min" ? 0 : bezug === "mitte" ? L / 2 : L;
  }
  return bezug === "min" ? -HALB_BREITE_MM : bezug === "mitte" ? 0 : HALB_BREITE_MM;
}

/**
 * Absolute Koordinate eines Bezugs.
 * @param {any} lage @param {'x'|'y'} achse @param {'min'|'mitte'|'max'} bezug
 * @param {{x:number,y:number}} [position] Ankerpunkt (Standard: `lage.start_mm`)
 * @returns {number|null}
 */
export function bezugsWert(lage, achse, bezug, position) {
  const off = bezugsOffset(lage, achse, bezug);
  if (off == null) return null;
  const anker = position ? position[achse] : normLage(lage)?.start_mm[achse];
  return (anker == null || !Number.isFinite(anker)) ? null : anker + off;
}

/**
 * Grundrissrechteck einer Wand in mm (125 mm breit).
 * @param {any} lage @param {{x:number,y:number}} [position]
 * @returns {{x_min:number,x_max:number,y_min:number,y_max:number}|null}
 */
export function wandRechteck(lage, position) {
  const l = normLage(lage);
  if (!l || lageFehler(l).length) return null;
  const p = position || l.start_mm;
  const L = /** @type {number} */ (laengeMm(l));
  return l.richtung === "x"
    ? { x_min: p.x, x_max: p.x + L, y_min: p.y - HALB_BREITE_MM, y_max: p.y + HALB_BREITE_MM }
    : { x_min: p.x - HALB_BREITE_MM, x_max: p.x + HALB_BREITE_MM, y_min: p.y, y_max: p.y + L };
}

// --- Gerichtete Orientierung und Wandseiten (#84) ---------------------------

/** Einheitsvektor je Orientierung — Welt-mm, x nach rechts, y nach unten. */
const _O_VEKTOR = Object.freeze({
  "+x": Object.freeze({ x: 1, y: 0 }), "-x": Object.freeze({ x: -1, y: 0 }),
  "+y": Object.freeze({ x: 0, y: 1 }), "-y": Object.freeze({ x: 0, y: -1 }),
});

/**
 * Orientierung um +90° gedreht ((dx,dy) → (−dy,dx)): der Zyklus
 * +x → +y → −x → −y → +x. GENAU diese Drehung fuehrt der Editor beim
 * 90°-Drehen einer Wand aus — die physische Vorderseite folgt damit der Wand.
 * Zweimal 90° laesst die Geometrie bit-genau stehen, tauscht aber — physikalisch
 * korrekt — die Seiten (= `wendeOrientierung`).
 * @param {any} orientierung @returns {'+x'|'-x'|'+y'|'-y'|null}
 */
export function dreheOrientierung(orientierung) {
  const d = _O_VEKTOR[orientierung];
  if (!d) return null;
  const g = { x: -d.y, y: d.x };
  return /** @type {any} */ (ORIENTIERUNGEN.find((o) => _O_VEKTOR[o].x === g.x && _O_VEKTOR[o].y === g.y) || null);
}

/**
 * Orientierung um 180° gewendet — tauscht AUSSCHLIESSLICH Vorder- und
 * Rueckseite; Achse, Anker und Laenge bleiben unberuehrt (#84).
 * @param {any} orientierung @returns {'+x'|'-x'|'+y'|'-y'|null}
 */
export function wendeOrientierung(orientierung) {
  return dreheOrientierung(dreheOrientierung(orientierung));
}

/**
 * Die beiden LAENGSAUSSENKANTEN einer verorteten Wand mit ihrer V/R-Zuordnung —
 * die EINE gemeinsame Ableitung fuer Geschosseditor und Lageplan (#84).
 *
 * Konvention (s. Kopfkommentar): die Vorderseiten-Normale ist die um +90°
 * gedrehte Orientierung; in Blickrichtung liegt die Vorderseite damit rechts.
 * `aussen` ist der Einheitsvektor von der Wand weg — fuer die Platzierung der
 * Kennbuchstaben. Unverortete oder fehlerhafte Lagen liefern `null`: es wird
 * keine Seite erfunden.
 *
 * @param {any} lage @param {{x:number,y:number}} [position]
 * @returns {{orientierung:string,
 *            vorder:{a:{x:number,y:number}, b:{x:number,y:number}, aussen:{x:number,y:number}},
 *            rueck:{a:{x:number,y:number}, b:{x:number,y:number}, aussen:{x:number,y:number}}}|null}
 */
export function wandSeiten(lage, position) {
  const l = normLage(lage);
  if (!l || lageFehler(l).length) return null;
  const r = wandRechteck(l, position);
  if (!r) return null;
  const d = _O_VEKTOR[l.orientierung];
  const n = { x: -d.y, y: d.x };                 // Vorderseiten-Normale (+90°)
  const kante = (v) => v.x > 0
    ? { a: { x: r.x_max, y: r.y_min }, b: { x: r.x_max, y: r.y_max }, aussen: v }
    : v.x < 0
      ? { a: { x: r.x_min, y: r.y_min }, b: { x: r.x_min, y: r.y_max }, aussen: v }
      : v.y > 0
        ? { a: { x: r.x_min, y: r.y_max }, b: { x: r.x_max, y: r.y_max }, aussen: v }
        : { a: { x: r.x_min, y: r.y_min }, b: { x: r.x_max, y: r.y_min }, aussen: v };
  return {
    orientierung: l.orientierung,
    vorder: kante(n),
    rueck: kante({ x: -n.x, y: -n.y }),
  };
}

// --- Bemassungen ----------------------------------------------------------

/**
 * Einen Bemassungs-Endpunkt normalisieren. `null` = Geschossursprung ([K-4]) —
 * zulaessig ist das nur als START der Bemassung (`von`), damit ein Fixiermass
 * "vom Ursprung 1000 mm zur Wand" das erwartete Vorzeichen hat.
 * @param {any} p @returns {{wand:string,bezug:string}|null}
 */
export function normEndpunkt(p) {
  if (p == null) return null;
  if (typeof p !== "object") return { wand: String(p), bezug: "mitte" };
  return { wand: p.wand == null ? "" : String(p.wand), bezug: p.bezug == null ? "" : String(p.bezug) };
}

/**
 * Eine Bemassung normalisieren. Nichts wird zurechtgebogen — ungueltige
 * Angaben fallen in `bemassungFehler` auf.
 * @param {any} b
 */
export function normBemassung(b) {
  const o = (b && typeof b === "object") ? b : {};
  const t = o.text_mm;
  return {
    id: o.id == null ? "" : String(o.id),
    achse: o.achse,
    von: normEndpunkt(o.von),
    bis: normEndpunkt(o.bis),
    mass_mm: _zahlOderNull(o.mass_mm),
    text_mm: (t && typeof t === "object")
      ? { x: _zahlOderNull(t.x) ?? 0, y: _zahlOderNull(t.y) ?? 0 }
      : null,
    // Querversatz der MASSDARSTELLUNG (Masslinie samt Zahl und mitwachsenden
    // Hilfslinien) in mm, quer zur Messrichtung — reine Darstellung.
    // Der Loeser sieht das Feld NIE: es kommt in keiner Gleichung vor ([K-5]).
    // `text_mm` bleibt daneben unveraendert der Versatz der ZAHL allein.
    linie_mm: _zahlOderNull(o.linie_mm),
  };
}

/**
 * Ist die Bemassung ein Laengenmass ([K-11])? Beide Endpunkte liegen auf
 * DERSELBEN Wand, in deren Laengsachse, auf den beiden Stirnkanten.
 * @param {any} b @param {Map<string,any>} [lagen] Lage je Wand-Id (fuer die Richtungspruefung)
 */
export function istLaengenmass(b, lagen) {
  const n = normBemassung(b);
  if (!n.von || !n.bis) return false;
  if (n.von.wand !== n.bis.wand) return false;
  const bezuege = [n.von.bezug, n.bis.bezug].sort().join("|");
  if (bezuege !== "max|min") return false;
  if (!lagen) return true;
  const l = normLage(lagen.get(n.von.wand));
  return !!l && l.richtung === n.achse;
}

/**
 * Pruefung eines Laengenmasses ([K-11]): ganzzahliges Vielfaches von 125 mm.
 * Ein anderer Wert wird ABGEWIESEN und nennt die beiden naechstliegenden
 * zulaessigen Masse — er wird nicht gerundet ([P-9]).
 * @param {any} mass_mm
 * @returns {{ok:boolean, naechste:[number,number]|null, meldung:string|null}}
 */
export function pruefeLaengenmass(mass_mm) {
  const v = _zahlOderNull(mass_mm);
  if (v == null || !_istGanzzahl(v) || v < GRID_MM) {
    return {
      ok: false, naechste: null,
      meldung: `Länge muss ein ganzzahliges Vielfaches von ${GRID_MM} mm und mindestens ${GRID_MM} mm sein — [K-11].`,
    };
  }
  if (v % GRID_MM === 0) return { ok: true, naechste: null, meldung: null };
  const unten = Math.floor(v / GRID_MM) * GRID_MM;
  const oben = unten + GRID_MM;
  return {
    ok: false,
    naechste: /** @type {[number,number]} */ ([unten, oben]),
    meldung: `${v} mm ist kein Vielfaches von ${GRID_MM} mm. Zulässig wären ${unten} mm oder ${oben} mm — [K-11].`,
  };
}

/**
 * Fehler einer einzelnen Bemassung ([K-1]…[K-3], [K-11], [K-12]).
 * @param {any} b @param {Map<string,any>} [lagen] bekannte Waende (Lage je Id)
 * @returns {string[]}
 */
export function bemassungFehler(b, lagen) {
  const n = normBemassung(b);
  const wo = `Bemaßung „${n.id || "ohne Kennung"}“: `;
  const f = [];
  if (!n.id) f.push(`${wo}ohne Kennung.`);
  if (!ACHSEN.includes(n.achse)) {
    f.push(`${wo}Achse muss „x“ oder „y“ sein (gefunden: ${n.achse ?? "—"}) — [K-1].`);
  }
  if (!n.bis) {
    // Der Ursprung ist der ANFANG einer Bemassung: "vom Ursprung 1000 mm zur Wand".
    // Als Ziel gelesen kehrte sich das Vorzeichen um und ein Fixiermass landete im Negativen.
    f.push(`${wo}Zielbezug fehlt — der Ursprung ist nur als Startbezug zulässig — [K-4].`);
  }
  for (const [rolle, p] of /** @type {const} */ ([["Startbezug", n.von], ["Zielbezug", n.bis]])) {
    if (p == null) continue;                        // Ursprung ([K-4])
    if (!p.wand) f.push(`${wo}${rolle} ohne Wand — [K-2].`);
    if (!BEZUEGE.includes(/** @type {any} */ (p.bezug))) {
      f.push(`${wo}${rolle} muss „min“, „mitte“ oder „max“ sein (gefunden: ${p.bezug || "—"}) — [K-2].`);
    }
    if (p.wand && lagen && !lagen.has(p.wand)) {
      f.push(`${wo}${rolle} verweist auf die unbekannte Wand „${p.wand}“ — [K-10].`);
    }
  }
  if (n.mass_mm == null) {
    f.push(`${wo}ohne Maß — ein rein messendes Maß gibt es nicht — [K-3].`);
  } else if (!_istGanzzahl(n.mass_mm)) {
    f.push(`${wo}Maß muss ganzzahlig in Millimetern sein (gefunden: ${n.mass_mm}) — [K-12].`);
  } else if (n.mass_mm < 0) {
    f.push(`${wo}Maß darf nicht negativ sein (gefunden: ${n.mass_mm} mm) — [K-3].`);
  }
  if (n.von && n.bis && n.von.wand === n.bis.wand && n.von.bezug === n.bis.bezug) {
    f.push(`${wo}Start- und Zielbezug sind derselbe Punkt — [K-3].`);
  }
  // Ein unbrauchbarer Querversatz wird BENANNT abgewiesen, nicht still auf 0
  // gesetzt: sonst waere eine kaputte Datei nachher unauffaellig ([P-9]).
  if (b && typeof b === "object" && b.linie_mm != null && n.linie_mm == null) {
    f.push(`${wo}Querversatz der Maßdarstellung muss eine Zahl in Millimetern sein (gefunden: ${b.linie_mm}).`);
  }
  if (istLaengenmass(n, lagen)) {
    const p = pruefeLaengenmass(n.mass_mm);
    if (!p.ok && n.mass_mm != null) f.push(wo + p.meldung);
  } else if (n.von && n.bis && n.von.wand === n.bis.wand) {
    // Zwei Bezuege derselben Wand, die KEIN Laengenmass sind: quer waere die
    // Wanddicke (nicht bemassbar, [K-2]), laengs eine Mittellinien-Selbstbezug.
    f.push(`${wo}zwischen zwei Bezügen derselben Wand ist nur das Längenmaß zwischen den Stirnkanten zulässig; die Wanddicke ist nicht bemaßbar — [K-2]/[K-11].`);
  }
  return f;
}

/**
 * Fehler einer ganzen Bemassungsliste (inkl. doppelter Kennungen).
 * @param {any[]} liste @param {Map<string,any>} [lagen] @returns {string[]}
 */
export function bemassungenFehler(liste, lagen) {
  const f = [];
  if (!Array.isArray(liste)) return ["Bemaßungen müssen eine Liste sein."];
  const gesehen = new Set();
  for (const b of liste) {
    f.push(...bemassungFehler(b, lagen));
    const id = normBemassung(b).id;
    if (id) {
      if (gesehen.has(id)) f.push(`Bemaßung „${id}“: Kennung doppelt vergeben — [L-4].`);
      gesehen.add(id);
    }
  }
  return f;
}

// --- Vereinigungssuche mit Offset ([K-5]) ---------------------------------

/**
 * `wert(knoten) − wert(elter)` wird im Offset mitgefuehrt. Rein iterativ
 * implementiert (kein Rekursionslimit), Ergebnis reihenfolgeunabhaengig
 * gegenueber Pfadverkuerzung.
 */
function _neueMenge() {
  /** @type {Map<string,{elter:string, offset:number}>} */
  const knoten = new Map();
  const sichern = (k) => { if (!knoten.has(k)) knoten.set(k, { elter: k, offset: 0 }); };

  /** @returns {{wurzel:string, offset:number}} wert(k) = wert(wurzel) + offset */
  function finde(k) {
    sichern(k);
    const pfad = [];
    let cur = k;
    let e = /** @type {{elter:string,offset:number}} */ (knoten.get(cur));
    while (e.elter !== cur) { pfad.push(cur); cur = e.elter; e = /** @type {any} */ (knoten.get(cur)); }
    // Pfadverkuerzung mit aufsummierten Offsets
    let acc = 0;
    for (let i = pfad.length - 1; i >= 0; i--) {
      const n = /** @type {any} */ (knoten.get(pfad[i]));
      acc += n.offset;
      knoten.set(pfad[i], { elter: cur, offset: acc });
    }
    return { wurzel: cur, offset: k === cur ? 0 : /** @type {any} */ (knoten.get(k)).offset };
  }

  /**
   * Verknuepft a und b mit `wert(b) − wert(a) = delta`.
   * @returns {{status:'verbunden'|'redundant'|'widerspruch', differenz:number}}
   */
  function vereinige(a, b, delta) {
    const ra = finde(a), rb = finde(b);
    if (ra.wurzel === rb.wurzel) {
      const ist = rb.offset - ra.offset;
      const diff = delta - ist;
      return diff === 0
        ? { status: "redundant", differenz: 0 }
        : { status: "widerspruch", differenz: diff };
    }
    // wert(wurzel_b) − wert(wurzel_a) = delta − offset_b + offset_a
    knoten.set(rb.wurzel, { elter: ra.wurzel, offset: delta - rb.offset + ra.offset });
    return { status: "verbunden", differenz: 0 };
  }

  return { finde, vereinige, sichern };
}

// --- Loeser ---------------------------------------------------------------

/**
 * @typedef {{id:string, lage:any}} Wandeintrag
 */

/**
 * Verortung eines Geschosses loesen ([K-1]…[K-9]).
 *
 * Vorgehen je Achse: alle gueltigen Bemassungen werden der Reihe nach in die
 * Vereinigungssuche gegeben. Eine Bemassung, die einem bereits festliegenden
 * Abstand WIDERSPRICHT, wird NICHT angewandt, sondern gemeldet — so bleiben die
 * Positionen auf dem letzten widerspruchsfreien Stand ([K-6]). Eine
 * widerspruchsfreie Wiederholung ist redundant und bleibt wirksam ([K-7]).
 *
 * Waende mit Kette zum Ursprung sind BESTIMMT und bekommen die geloeste
 * Koordinate. Waende ohne diese Kette bleiben FREI; ihre Gruppe wird am
 * Mitglied mit der (lexikographisch) kleinsten Kennung verankert und aus dessen
 * gespeicherter Position abgeleitet — das ist reihenfolgeunabhaengig und damit
 * deterministisch ([K-5]).
 *
 * @param {Wandeintrag[]} waende Nur verortete Waende werden geloest; `lage: null` wird uebergangen.
 * @param {any[]} [bemassungen]
 * @param {any} [ursprung] Lage des Geschossursprungs ([K-4], #76). Fehlt sie, gilt 0/0 —
 *   damit rechnen Altstaende und Alt-Aufrufer bitgenau wie zuvor.
 */
export function loese(waende, bemassungen, ursprung) {
  const U = ursprungPunkt(ursprung);
  /** @type {Map<string,any>} */
  const lagen = new Map();
  const ids = [];
  for (const w of (Array.isArray(waende) ? waende : [])) {
    const id = w && w.id != null ? String(w.id) : "";
    if (!id) continue;
    lagen.set(id, w.lage ?? null);
    if (w.lage != null && lageFehler(w.lage).length === 0) ids.push(id);
  }
  ids.sort();

  const liste = Array.isArray(bemassungen) ? bemassungen.map(normBemassung) : [];
  const fehler = bemassungenFehler(liste, lagen);
  const widersprueche = [];
  const redundanzen = [];

  /** @type {Record<'x'|'y', ReturnType<typeof _neueMenge>>} */
  const mengen = { x: _neueMenge(), y: _neueMenge() };
  for (const a of ACHSEN) {
    mengen[a].sichern(URSPRUNG);
    for (const id of ids) mengen[a].sichern(id);
  }

  /** Merkt sich, welche Bemassung einen Abstand zuerst festgelegt hat (fuer die Konfliktmeldung). */
  /** @type {Record<'x'|'y', Map<string,string>>} */
  const quelle = { x: new Map(), y: new Map() };
  const schluessel = (a, b) => [a, b].sort().join("→");

  for (const b of liste) {
    if (bemassungFehler(b, lagen).length) continue;                  // ungueltig: gemeldet, nicht angewandt
    const achse = /** @type {'x'|'y'} */ (b.achse);
    const bis = /** @type {{wand:string,bezug:any}} */ (b.bis);
    if (istLaengenmass(b, lagen)) continue;                          // treibt die Laenge, nicht die Position ([K-11])

    const knotenVon = b.von ? b.von.wand : URSPRUNG;                 // `von: null` = Geschossursprung ([K-4])
    const offVon = b.von ? bezugsOffset(lagen.get(b.von.wand), achse, /** @type {any} */ (b.von.bezug)) : 0;
    const knotenBis = bis.wand;
    const offBis = bezugsOffset(lagen.get(bis.wand), achse, bis.bezug);
    if (offVon == null || offBis == null) continue;                  // unverortete Wand: kein Constraint
    if ((b.von && !ids.includes(knotenVon)) || !ids.includes(knotenBis)) continue;

    // wert(bis) − wert(von) = mass  ⇒  anker(bis) − anker(von) = mass − offBis + offVon
    const delta = /** @type {number} */ (b.mass_mm) - offBis + offVon;
    const r = mengen[achse].vereinige(knotenVon, knotenBis, delta);
    const k = schluessel(knotenVon, knotenBis);
    if (r.status === "widerspruch") {
      widersprueche.push({
        achse, bemassung: b.id,
        konflikt_mit: quelle[achse].get(k) || null,
        differenz_mm: r.differenz,
        meldung: `Bemaßung „${b.id}“ (${achse}) widerspricht dem bereits festgelegten Abstand um ${r.differenz} mm`
          + (quelle[achse].get(k) ? ` — im Widerspruch zu „${quelle[achse].get(k)}“` : "")
          + " — [K-6].",
      });
    } else if (r.status === "redundant") {
      redundanzen.push({
        achse, bemassung: b.id,
        meldung: `Bemaßung „${b.id}“ (${achse}) wiederholt einen bereits bestimmten Abstand widerspruchsfrei (redundant) — [K-7].`,
      });
    } else if (!quelle[achse].has(k)) {
      quelle[achse].set(k, b.id);
    }
  }

  // Positionen ableiten
  /** @type {Record<string,{x:number,y:number}>} */
  const positionen = {};
  /** @type {Record<string,{x:boolean,y:boolean}>} */
  const bestimmt = {};
  /** @type {Record<'x'|'y', Record<string,string>>} */
  const gruppen = { x: {}, y: {} };

  for (const a of ACHSEN) {
    const wurzelVonUrsprung = mengen[a].finde(URSPRUNG).wurzel;
    /** @type {Map<string,string>} Wurzel → Ankerwand (kleinste Kennung) */
    const anker = new Map();
    for (const id of ids) {                                          // ids ist sortiert ⇒ erste ist die kleinste
      const w = mengen[a].finde(id).wurzel;
      if (w !== wurzelVonUrsprung && !anker.has(w)) anker.set(w, id);
    }
    for (const id of ids) {
      const { wurzel, offset } = mengen[a].finde(id);
      const gespeichert = Number(normLage(lagen.get(id))?.start_mm[a]);
      let wert;
      if (wurzel === wurzelVonUrsprung) {
        // Relativ zum Ursprung, PLUS dessen eigene Lage (#76). Vor #76 sass er fest
        // auf 0 — `U` ist dann 0 und die Rechnung bitgenau die alte.
        wert = U[a] + offset - mengen[a].finde(URSPRUNG).offset;
        (bestimmt[id] = bestimmt[id] || { x: false, y: false })[a] = true;
      } else {
        const ankerId = /** @type {string} */ (anker.get(wurzel));
        const ankerLage = normLage(lagen.get(ankerId));
        const ankerWert = Number(ankerLage?.start_mm[a]);
        wert = ankerWert + (offset - mengen[a].finde(ankerId).offset);
        (bestimmt[id] = bestimmt[id] || { x: false, y: false })[a] = false;
      }
      if (!Number.isFinite(wert)) wert = gespeichert;
      (positionen[id] = positionen[id] || { x: 0, y: 0 })[a] = wert;
      gruppen[a][id] = wurzel === wurzelVonUrsprung ? URSPRUNG : /** @type {string} */ (anker.get(wurzel));
    }
  }

  const offen = ids.filter((id) => !(bestimmt[id]?.x && bestimmt[id]?.y));
  return {
    ids, positionen, bestimmt, gruppen,
    widersprueche, redundanzen, fehler,
    offen,
    /** Wandkennungen, die an einem Widerspruch beteiligt sind ([K-8]). */
    fehlerhafteWaende: _betroffeneWaende(liste, widersprueche),
  };
}

function _betroffeneWaende(liste, widersprueche) {
  const nachId = new Map(liste.map((b) => [b.id, b]));
  const out = new Set();
  for (const w of widersprueche) {
    for (const bid of [w.bemassung, w.konflikt_mit]) {
      const b = bid ? nachId.get(bid) : null;
      if (!b) continue;
      if (b.von?.wand) out.add(b.von.wand);
      if (b.bis?.wand) out.add(b.bis.wand);
    }
  }
  return [...out].sort();
}

// --- Verzahnung: die eine Ausnahme von [K-13] (#83) ------------------------

/**
 * Die Verzahnungsbereiche EINER Wand, defensiv gelesen ([G-10], #83).
 *
 * Kanonisch stehen sie im WANDELEMENT (`wandelement.interlocks`), gewaehlt
 * werden sie allein in Modul 1, und validiert werden sie im Rechenkern
 * (`normInterlocks`, [G-12]). Dieses Modul kennt weder Speicher noch Kern: es
 * bekommt die Liste durchgereicht und LIEST sie nur. Was hier durchfaellt —
 * krumme Grenzen, leeres Intervall, fremde Paritaet —, erzeugt schlicht KEINE
 * Ausnahme; es wird nichts zurechtgebogen und keine zweite Validierungsregel
 * aufgemacht. Ein Bereich ist das halboffene Rasterintervall [g0, g1) in der
 * LOKALEN Laengskoordinate der Wand.
 * @param {any} roh
 * @returns {{g0:number,g1:number,start_parity:number}[]}
 */
export function verzahnungsBereiche(roh) {
  const out = [];
  for (const b of (Array.isArray(roh) ? roh : [])) {
    if (!b || typeof b !== "object") continue;
    const g0 = Number(b.g0), g1 = Number(b.g1), p = Number(b.start_parity);
    if (!_istGanzzahl(g0) || !_istGanzzahl(g1) || g1 <= g0) continue;
    if (p !== 0 && p !== 1) continue;
    out.push({ g0, g1, start_parity: p });
  }
  return out;
}

/**
 * Nachschlagen in der durchgereichten Tabelle. Zugelassen sind eine `Map` und
 * ein einfaches Objekt — die Oberflaeche haelt eine Map, Tests schreiben lieber
 * ein Objekt. Fehlt die Tabelle oder der Eintrag, gibt es keine Bereiche.
 */
function _verzahnungVon(tabelle, id) {
  if (!tabelle) return [];
  if (typeof tabelle.get === "function") return verzahnungsBereiche(tabelle.get(id));
  return Object.prototype.hasOwnProperty.call(tabelle, id)
    ? verzahnungsBereiche(tabelle[id]) : [];
}

/**
 * Der Bereich, der GENAU das Rasterfeld `g` der Wand vollstaendig enthaelt.
 * Teilweise ueberdeckt genuegt ausdruecklich nicht (#83).
 */
function _bereichAn(bereiche, g) {
  return bereiche.find((b) => b.g0 <= g && g + 1 <= b.g1) || null;
}

/**
 * Greifen zwei ueberlappende Waende an ihren WECHSELSEITIG PASSENDEN
 * Verzahnungsbereichen ineinander? Dann — und nur dann — ist die Ueberlagerung
 * keine Kollision ([K-13]-Ausnahme, #83). Geprueft wird ausschliesslich aus
 * kanonischer LAGE und kanonischen VERZAHNUNGSDATEN; Naehe, Wandenden und eine
 * pauschale Eckausnahme kommen nicht vor, und es gibt KEINE Toleranz.
 *
 * Alle vier Bedingungen muessen zutreffen:
 *  1. RECHTWINKLIG — zwei parallele Waende koennen nicht verzahnen.
 *  2. GENAU EIN VOLLES RASTERFELD: die Ueberlappung ist 125 × 125 mm, also die
 *     volle Breite BEIDER Waende. Jede angeschnittene Ueberlagerung bleibt eine
 *     Kollision (Teilueberdeckung).
 *  3. DER ORT je Wand: das ueberlappte Feld liegt in der lokalen Laengskoordinate
 *     der Wand auf einem GANZZAHLIGEN Rasterindex (eine um einen halben Millimeter
 *     danebenliegende Wand faellt exakt durch, es wird nichts gerundet) und wird
 *     von einem Verzahnungsbereich VOLLSTAENDIG enthalten. Fehlt der Bereich auf
 *     einer der beiden Seiten — einseitige Markierung —, bleibt es eine Kollision.
 *  4. WECHSELSEITIGE ERGAENZUNG: die Startparitaeten sind VERSCHIEDEN. Wand A ist
 *     in den Lagen `li % 2 === parityA` ausgespart, Wand B in `li % 2 === parityB`;
 *     nur bei ungleicher Paritaet belegt in JEDER Lage genau eine der beiden das
 *     Feld. Gleiche Paritaet hiesse: beide sparen dieselben Lagen aus und beide
 *     belegen dieselben anderen — das ist echte Durchdringung.
 *
 * Der lokale Nullpunkt der Rasterindizes ist `start_mm`, also das Wandende mit
 * der KLEINEREN Koordinate — dieselbe Verankerung, die `wandRechteck` und
 * `bezugsOffset` benutzen. Die gerichtete Orientierung (#84) bleibt dabei
 * bewusst wirkungslos.
 *
 * @returns {{a:string, b:string, ort_mm:{x:number,y:number},
 *            raster:{a:number,b:number},
 *            bereich_a:{g0:number,g1:number,start_parity:number},
 *            bereich_b:{g0:number,g1:number,start_parity:number},
 *            meldung:string}|null}
 */
function _verzahnungsOrt(A, B, ux, uy, tabelle) {
  if (!A.lage || !B.lage) return null;
  if (A.lage.richtung === B.lage.richtung) return null;               // 1.
  if (ux !== BREITE_MM || uy !== BREITE_MM) return null;              // 2.
  const ort = { x: Math.max(A.r.x_min, B.r.x_min), y: Math.max(A.r.y_min, B.r.y_min) };
  const stelle = (W) => {
    const a = /** @type {'x'|'y'} */ (W.lage.richtung);
    const g = (ort[a] - (a === "x" ? W.r.x_min : W.r.y_min)) / GRID_MM;
    if (!_istGanzzahl(g) || g < 0 || g >= Number(W.lage.laenge_grid)) return null;
    const b = _bereichAn(_verzahnungVon(tabelle, W.id), g);           // 3.
    return b ? { g, bereich: b, n: Number(W.lage.laenge_grid) } : null;
  };
  const sa = stelle(A), sb = stelle(B);
  if (!sa || !sb) return null;
  return { ort, sa, sb };
}

/**
 * Warum passt eine Ueberlagerung NICHT als Verzahnung, obwohl BEIDE Waende Verzahnungsbereiche
 * fuehren (R03, Felix Bauroth 06.11.2026)? Reine DIAGNOSE fuer die
 * Kollisionsmeldung — sie entscheidet nichts: die Bewertung bleibt exakt und ohne Toleranz
 * ([K-13.1], [K-5]). Ohne sie stand nur „ueberlappen sich um 125 × 125 mm", und wer in Modul 1
 * die Verzahnung sah, konnte die Ursache nicht finden. Typische Ursachen:
 *  - `ausser_raster`: das Ueberlagerungsfeld liegt in der Laengskoordinate der Wand NICHT auf
 *    einem ganzen Rasterfeld — das Wandende ragt ueber die Aussenkante der Partnerwand hinaus
 *    oder bleibt davor (gezeichnet ohne Rasterfang). `versatz_mm` ist der Abstand zum
 *    naechsten Rasterfeld `feld`.
 *  - `kein_bereich`: das Feld liegt auf Rasterfeld `feld`, dort ist aber kein Bereich geplant;
 *    `anderes_ende` sagt, ob ein Bereich am gegenueberliegenden Wandende liegt (Rasterfelder
 *    zaehlen vom Min-Ende = in Modul 1 links).
 * Nur fuer rechtwinklige Waende mit voller Ueberdeckung (125 × 125 mm); sonst `null`. Ebenso
 * `null`, wenn eine der beiden Waende gar keinen Bereich fuehrt — die Tabelle unterscheidet
 * „ohne Verzahnung" nicht von „Wandelement fehlt" ([L-4]); dann bleibt es die gewoehnliche
 * Kollisionsmeldung, bit-genau wie zuvor.
 * @returns {Array<{wand:string, grund:'ausser_raster'|'kein_bereich', feld:number,
 *   versatz_mm?:number, anderes_ende?:boolean}>|null}
 */
function _verzahnungPasstNicht(A, B, ux, uy, tabelle) {
  if (!A.lage || !B.lage || A.lage.richtung === B.lage.richtung) return null;
  if (ux !== BREITE_MM || uy !== BREITE_MM) return null;
  const bA = _verzahnungVon(tabelle, A.id), bB = _verzahnungVon(tabelle, B.id);
  if (!bA.length || !bB.length) return null;
  const ort = { x: Math.max(A.r.x_min, B.r.x_min), y: Math.max(A.r.y_min, B.r.y_min) };
  const out = [];
  for (const [W, bereiche] of [[A, bA], [B, bB]]) {
    const a = /** @type {'x'|'y'} */ (W.lage.richtung);
    const n = Number(W.lage.laenge_grid);
    const roh = (ort[a] - (a === "x" ? W.r.x_min : W.r.y_min)) / GRID_MM;
    const feld = Math.max(0, Math.min(n - 1, Math.round(roh)));
    if (!_istGanzzahl(roh)) {
      out.push({ wand: W.id, grund: "ausser_raster", feld,
        versatz_mm: Math.abs(Math.round((roh - feld) * GRID_MM * 2) / 2) });
      continue;
    }
    if (_bereichAn(bereiche, roh)) continue;
    const anderesEnde = (roh === 0 && bereiche.some((b) => b.g1 === n))
      || (roh === n - 1 && bereiche.some((b) => b.g0 === 0));
    out.push({ wand: W.id, grund: "kein_bereich", feld: roh, anderes_ende: anderesEnde });
  }
  return out.length ? out : null;
}

/**
 * Klartext je Befund aus `_verzahnungPasstNicht` (an die Kollisionsmeldung angehaengt). Die
 * Oberflaeche gibt ihre Wandnamen mit (`name(id)`), die Meldung im Kern nennt die Kennung.
 * @param {Array<any>} befund @param {(id:string)=>string} [name]
 */
export function passtNichtText(befund, name = (id) => id) {
  return (Array.isArray(befund) ? befund : []).map((b) => {
    if (b.grund === "ausser_raster")
      return `„${name(b.wand)}“: die Überlagerung liegt ${String(b.versatz_mm).replace(".", ",")} mm neben `
        + `Rasterfeld ${b.feld} — Wandende bündig an die Außenkante der Partnerwand setzen (Rasterfang).`;
    return `„${name(b.wand)}“: an Rasterfeld ${b.feld} ist kein Verzahnungsbereich geplant`
      + (b.anderes_ende ? " — er liegt am anderen Wandende (Rasterfelder zählen vom Min-Ende, in Modul 1 links)."
        : ".");
  }).join(" ");
}

/**
 * [A-32] Behaelt eine Wand an der Verzahnungsstelle ihr Bodenblech? Gekuerzt wird nur ein
 * Bereich am WANDENDE, der die unterste Lage belegt (start_parity 1); ein Bereich mitten in
 * der Wand (die durchlaufende Wand eines T-Anschlusses) wird nie gekuerzt. Dieselbe Regel, die
 * der Rechenkern fuer die einzelne Wand anwendet (`verzahnungsKuerzungen`).
 */
function _behaeltBlech(st) {
  const amEnde = st.bereich.g0 === 0 || st.bereich.g1 === st.n;
  return !amEnde || st.bereich.start_parity !== 1;
}

/**
 * [A-32] Bodenblech-Befund einer Verzahnungsstelle, an der beide Waende bekannt sind.
 * `ueberlagern` = beide behalten ihr Blech, `fehlen` = keine der beiden, `ok` = genau eine.
 */
function _blechBefund(o) {
  const a = _behaeltBlech(o.sa), b = _behaeltBlech(o.sb);
  return a && b ? "ueberlagern" : (!a && !b ? "fehlen" : "ok");
}

/**
 * Die Bedingungen 1.–3. (Doku oben) prueft `_verzahnungsOrt`, hier folgt 4. — und seit R03 der
 * Bodenblech-Befund der Stelle ([A-32]).
 */
function _passendeVerzahnung(A, B, ux, uy, tabelle) {
  const o = _verzahnungsOrt(A, B, ux, uy, tabelle);
  if (!o) return null;
  const { ort, sa, sb } = o;
  if (sa.bereich.start_parity === sb.bereich.start_parity) return null;   // 4.
  const v = {
    a: A.id, b: B.id,
    ort_mm: ort,
    raster: { a: sa.g, b: sb.g },
    bereich_a: sa.bereich, bereich_b: sb.bereich,
    meldung: `Wände „${A.id}“ und „${B.id}“ greifen an ihren Verzahnungsbereichen ineinander `
      + `(Rasterfeld ${sa.g} bzw. ${sb.g}, Lagen wechselseitig ausgespart) — zulässige `
      + "Verzahnung, keine Kollision ([K-13]/[G-10]).",
  };
  // [A-33] Welche der beiden Waende stellt hier das Bodenblech? Genau dann eindeutig, wenn genau
  // eine ihr Blech behaelt ([A-32]); sonst `null` (Bleche ueberlagern sich, s. u.).
  const befund = _blechBefund(o);
  v.blech_von = befund === "ok" ? (_behaeltBlech(sa) ? A.id : B.id) : null;
  // [A-32] Bei ungleicher Startlage behaelt immer mindestens eine Wand ihr Blech. Behalten es
  // BEIDE, liegt eine durchlaufende Wand (Bereich mitten in der Wand) mit belegter unterster
  // Lage vor: nicht sauber loesbar — benannt zur manuellen Pruefung. Nur dann entsteht das Feld.
  if (befund === "ueberlagern") {
    const durch = [[A.id, sa], [B.id, sb]]
      .filter(([, st]) => st.bereich.start_parity === 1).map(([id]) => id);
    v.bodenblech_durchlaufend = durch;
    v.bodenblech_hinweis = `Spannbleche unten überlagern sich an der Verzahnung „${A.id}“ ↔ „${B.id}“ `
      + `(Rasterfeld ${sa.g} bzw. ${sb.g}): die durchlaufende Wand ${durch.map((id) => `„${id}“`).join(" und ")} `
      + "belegt dort die unterste Lage und behält ihr Spannblech unten — manuell prüfen. Empfehlung: "
      + "bei der durchlaufenden Wand „unterste Lage ausgespart“ wählen ([A-32]).";
  }
  return v;
}

/**
 * [A-32]/[N-7] Ueberlagerte Bodenbleche an einer Verzahnung sind ein FEHLER der Planung, kein
 * unvollstaendiger Stand (Fachentscheid Felix Bauroth, 09.11.2026, Miro R03). Zwei Faelle, beide
 * aus DERSELBEN Rechnung von `pruefeGeschoss`, hier nur eingesammelt — nichts nachgerechnet:
 *   * `durchlaufend` — zulaessige Verzahnung (T-Stoss), die durchlaufende Wand belegt die
 *     unterste Lage, beide behalten ihr Blech (`bodenblech_hinweis`);
 *   * `gleiche_startlage` — beide Verzahnungsbereiche beginnen in derselben Lage, die Stelle
 *     bleibt Kollision ([K-13]) und beide Bleche liegen uebereinander (`bodenbleche: "ueberlagern"`).
 * Der dritte Kollisionsbefund `bodenbleche: "fehlen"` (gleiche Startlage, KEIN Blech) ist kein
 * Ueberlagerungsfall und bleibt eine gewoehnliche Kollision.
 * @param {{kollisionen?:any[], verzahnungen?:any[]}} erg Ergebnis von `pruefeGeschoss`
 * @returns {Array<{fall:'durchlaufend'|'gleiche_startlage', a:string, b:string,
 *                  raster:{a:number,b:number}, durchlaufend:string[]}>}
 */
export function bodenblechFehler(erg) {
  const out = [];
  for (const v of ((erg && erg.verzahnungen) || [])) {
    if (!v.bodenblech_hinweis) continue;
    out.push({ fall: "durchlaufend", a: v.a, b: v.b, raster: v.raster,
      durchlaufend: (v.bodenblech_durchlaufend || []).slice() });
  }
  for (const k of ((erg && erg.kollisionen) || [])) {
    if (k.bodenbleche !== "ueberlagern") continue;
    out.push({ fall: "gleiche_startlage", a: k.a, b: k.b, raster: k.raster || null, durchlaufend: [] });
  }
  return out;
}

/**
 * Der EINE Wortlaut eines Bodenblech-Fehlers — Lageplan (Modul 9) und Geschossplan benutzen ihn
 * beide, damit dieselbe Stelle an beiden Orten gleich heisst.
 * @param {ReturnType<typeof bodenblechFehler>[number]} f
 * @param {(id:string)=>string} [namen] Wandkennung -> Wandname (`Wand_EG-2`)
 */
export function bodenblechFehlerText(f, namen) {
  const n = typeof namen === "function" ? namen : (id) => String(id);
  const ort = `${n(f.a)} / ${n(f.b)}` + (f.raster ? `, Rasterfeld ${f.raster.a} bzw. ${f.raster.b}` : "");
  return `Spannbleche unten überlagern sich (${ort}) – Startlage prüfen: `
    + (f.fall === "durchlaufend"
      ? `die durchlaufende Wand ${f.durchlaufend.map(n).join(" und ")} belegt die unterste Lage; `
        + "dort „unterste Lage ausgespart“ wählen ([A-32])."
      : "beide Verzahnungsbereiche beginnen in derselben Lage; bei einer der beiden Wände die "
        + "Startlage wechseln ([A-32]/[K-13]).");
}

// --- Startlage der Verzahnung je Wand (Kuerzel L1/L2, Felix Bauroth 30.11.2026) -----------

/**
 * Kuerzel der Startlage eines Verzahnungsbereichs — reine Darstellung, die EINE Zuordnung fuer
 * Geschossplan und Lageplan (Modul 9). `start_parity` 1: die zweite Lage ist ausgespart, die Wand
 * stellt im Feld den Stein der untersten Lage ⇒ „L1“. `start_parity` 0: die unterste Lage ist
 * ausgespart, die Wand beginnt im Feld erst in Lage 2 ⇒ „L2“ (Bedeutung wie im Kern und in
 * Modul 1, [G-10]/[A-32]).
 */
export const STARTLAGE = Object.freeze({
  1: Object.freeze({ kuerzel: "L1",
    text: "Verzahnung beginnt in Lage 1 (zweite Lage ausgespart, die Wand stellt den Stein der untersten Lage)" }),
  0: Object.freeze({ kuerzel: "L2",
    text: "Verzahnung beginnt in Lage 2 (unterste Lage ausgespart)" }),
});

/**
 * Die Startlagen-Kuerzel ALLER verorteten Waende eines Geschosses: je Wand und je darstellbarem
 * Verzahnungsbereich ein Eintrag — auch fuer einen Bereich ohne Partnerwand. Reine Darstellung:
 * gelesen werden Lage, geloeste Positionen, die Verzahnungstabelle und die Kollisionen von
 * `pruefeGeschoss`; gerechnet, bewertet oder gespeichert wird nichts ([K-13.1]).
 *
 * `kollision` ist wahr, wenn der Bereich an einer Kollision mit GLEICHER Startlage beider Bereiche
 * beteiligt ist (dieselbe Stelle, die `pruefeGeschoss` als Kollision ausweist, weil Bedingung 4
 * der Verzahnung fehlt) — dann werden die Kuerzel beider Waende rot; `gleich_mit` nennt die
 * Partnerwand.
 *
 * Lage des Kuerzels (Welt-mm): `anker` ist ein Punkt auf der Laengskante der Wand, ausserhalb
 * der Wandflaeche anzuschreiben. `laengs` sagt, wohin der Text entlang der Wand laeuft: +1/−1
 * zum Wandkoerper hin (Bereich am Min-/Max-Ende, das Kuerzel steht neben dem Feld auf der Seite
 * der eigenen Wand — an einer Ecke damit eindeutig neben dem eigenen Schenkel), 0 = mittig am
 * Feld (Bereich mitten in der Wand, durchlaufende Wand eines T-Stosses). `quer` ist die Seite
 * der Laengskante (−1 = kleinere Koordinate, oben bzw. links): die der Partnerwand ABGEWANDTE
 * Seite; ohne eindeutige Partnerseite oben bzw. links.
 *
 * @param {any[]} waende Waende des Geschosses (`id`, `lage`)
 * @param {Record<string,{x:number,y:number}>|null|undefined} positionen geloeste Positionen
 * @param {Map<string,any>|Record<string,any>|null|undefined} tabelle Verzahnungsbereiche je Wand
 * @param {any[]} [kollisionen] `kollisionen` aus `pruefeGeschoss`
 * @returns {Array<{wand:string, g0:number, g1:number, start_parity:number, kuerzel:string,
 *   text:string, kollision:boolean, gleich_mit:string|null, richtung:'x'|'y',
 *   anker:{x:number,y:number}, laengs:-1|0|1, quer:-1|1}>}
 */
export function startlagenKuerzel(waende, positionen, tabelle, kollisionen) {
  const eintraege = [];
  for (const w of (Array.isArray(waende) ? waende : [])) {
    const id = w && w.id != null ? String(w.id) : "";
    if (!id || w.lage == null) continue;
    const r = wandRechteck(w.lage, positionen ? positionen[id] : undefined);
    if (r) eintraege.push({ id, r, lage: normLage(w.lage) });
  }
  const nachId = new Map(eintraege.map((e) => [e.id, e]));
  const schluessel = (id, b) => `${id}|${b.g0}|${b.g1}`;
  /** Bereich → Partnerwand bei gleicher Startlage (Kollision). */
  const gleich = new Map();
  for (const k of (Array.isArray(kollisionen) ? kollisionen : [])) {
    const A = nachId.get(String(k && k.a)), B = nachId.get(String(k && k.b));
    if (!A || !B) continue;
    const ux = Math.min(A.r.x_max, B.r.x_max) - Math.max(A.r.x_min, B.r.x_min);
    const uy = Math.min(A.r.y_max, B.r.y_max) - Math.max(A.r.y_min, B.r.y_min);
    const o = _verzahnungsOrt(A, B, ux, uy, tabelle);
    if (!o || o.sa.bereich.start_parity !== o.sb.bereich.start_parity) continue;
    gleich.set(schluessel(A.id, o.sa.bereich), B.id);
    gleich.set(schluessel(B.id, o.sb.bereich), A.id);
  }
  const out = [];
  for (const E of eintraege) {
    const n = Number(E.lage.laenge_grid);
    const bereiche = _verzahnungVon(tabelle, E.id).filter((b) => b.g0 >= 0 && b.g1 <= n);
    if (!bereiche.length) continue;
    const ax = E.lage.richtung === "x";
    const a0 = ax ? E.r.x_min : E.r.y_min;
    const q0 = ax ? E.r.y_min : E.r.x_min, q1 = ax ? E.r.y_max : E.r.x_max;
    const qm = (q0 + q1) / 2;
    for (const b of bereiche) {
      const amMin = b.g0 === 0, amMax = b.g1 === n;
      /** @type {-1|0|1} */
      const laengs = amMin && !amMax ? 1 : amMax && !amMin ? -1 : 0;
      const s = a0 + GRID_MM * (laengs === 1 ? b.g1 : laengs === -1 ? b.g0 : (b.g0 + b.g1) / 2);
      // Partnerseite: Waende, deren Flaeche das Feld ueberdeckt — die Seite ihres Koerpers.
      const f0 = a0 + b.g0 * GRID_MM, f1 = a0 + b.g1 * GRID_MM;
      let plus = 0, minus = 0;
      for (const P of eintraege) {
        if (P === E) continue;
        const pa0 = ax ? P.r.x_min : P.r.y_min, pa1 = ax ? P.r.x_max : P.r.y_max;
        const pq0 = ax ? P.r.y_min : P.r.x_min, pq1 = ax ? P.r.y_max : P.r.x_max;
        if (Math.min(pa1, f1) - Math.max(pa0, f0) <= 0 || Math.min(pq1, q1) - Math.max(pq0, q0) <= 0) continue;
        const c = (pq0 + pq1) / 2 - qm;
        if (c > 1e-6) plus++; else if (c < -1e-6) minus++;
      }
      /** @type {-1|1} */
      const quer = plus > 0 && minus === 0 ? -1 : minus > 0 && plus === 0 ? 1 : -1;
      const q = quer < 0 ? q0 : q1;
      const st = STARTLAGE[b.start_parity];
      const partner = gleich.get(schluessel(E.id, b));
      out.push({ wand: E.id, g0: b.g0, g1: b.g1, start_parity: b.start_parity,
        kuerzel: st.kuerzel, text: st.text, kollision: partner != null, gleich_mit: partner ?? null,
        richtung: /** @type {'x'|'y'} */ (E.lage.richtung),
        anker: ax ? { x: s, y: q } : { x: q, y: s }, laengs, quer });
    }
  }
  return out;
}

/**
 * Textlage eines Startlagen-Kuerzels in ZEICHENKOORDINATEN — gemeinsam fuer Geschossplan
 * (Schirm, Welt-mm) und Lageplan (Papier-mm). `ax`/`ay` ist der schon umgerechnete `anker`,
 * `abstand` der Abstand von Wandkante und Feldgrenze, `schrift` die Schriftgroesse, beides in
 * denselben Zeichenkoordinaten. Der Text steht waagerecht und vollstaendig ausserhalb der
 * Wandflaeche.
 * @param {{richtung:'x'|'y', laengs:number, quer:number}} k
 * @returns {{x:number, y:number, anker:'start'|'middle'|'end'}}
 */
export function startlageTextLage(k, ax, ay, abstand, schrift) {
  const ober = schrift * 0.72;                   // Grundlinie → Oberkante der Grossbuchstaben
  if (k.richtung === "x") {
    return {
      x: ax + k.laengs * abstand,
      y: k.quer < 0 ? ay - abstand : ay + abstand + ober,
      anker: k.laengs > 0 ? "start" : k.laengs < 0 ? "end" : "middle",
    };
  }
  return {
    x: ax + k.quer * abstand,
    y: k.laengs > 0 ? ay + abstand + ober : k.laengs < 0 ? ay - abstand : ay + ober / 2,
    anker: k.quer < 0 ? "end" : "start",
  };
}

// --- Kollisionen ([K-13]) -------------------------------------------------

/**
 * Der EINE Paarvergleich: er trennt echte Kollisionen von zulaessigen
 * Verzahnungen, damit beide Aussagen aus derselben Rechnung stammen und nicht
 * auseinanderlaufen koennen.
 */
function _paare(waende, positionen, verzahnungen) {
  const eintraege = [];
  for (const w of (Array.isArray(waende) ? waende : [])) {
    const id = w && w.id != null ? String(w.id) : "";
    if (!id || w.lage == null) continue;
    const r = wandRechteck(w.lage, positionen ? positionen[id] : undefined);
    if (r) eintraege.push({ id, r, lage: normLage(w.lage) });
  }
  eintraege.sort((p, q) => (p.id < q.id ? -1 : p.id > q.id ? 1 : 0));

  const out = [];
  const stellen = [];
  for (let i = 0; i < eintraege.length; i++) {
    for (let j = i + 1; j < eintraege.length; j++) {
      const A = eintraege[i], B = eintraege[j];
      const ux = Math.min(A.r.x_max, B.r.x_max) - Math.max(A.r.x_min, B.r.x_min);
      const uy = Math.min(A.r.y_max, B.r.y_max) - Math.max(A.r.y_min, B.r.y_min);
      if (ux > 0 && uy > 0) {
        // Die EINZIGE Ausnahme: eine wechselseitig passende Verzahnung (#83).
        // Ohne durchgereichte Verzahnungsdaten kann sie nie greifen — das
        // Ergebnis ist dann bit-genau das von vor #83.
        const v = _passendeVerzahnung(A, B, ux, uy, verzahnungen);
        if (v) { stellen.push(v); continue; }
        const k = {
          a: A.id, b: B.id,
          ueberlappung_mm: { x: ux, y: uy },
          meldung: `Wände „${A.id}“ und „${B.id}“ überlappen sich um ${ux} × ${uy} mm — [K-13].`,
        };
        // [A-32] Gleiche Startlage an beiderseits markierten Verzahnungsbereichen bleibt eine
        // Kollision; benannt wird zusaetzlich, was das fuer die Bodenbleche heisst. Nur dann
        // entsteht das Feld — jede andere Kollision bleibt bit-genau.
        // R03: Fuehrt eine der Waende Verzahnungsbereiche, aber die Ueberlagerung trifft sie
        // nicht, wird der Grund BENANNT — entschieden wird dadurch nichts.
        const pn = _verzahnungPasstNicht(A, B, ux, uy, verzahnungen);
        if (pn) {
          k.verzahnung_passt_nicht = pn;
          k.meldung += " Keine Verzahnung: " + passtNichtText(pn);
        }
        const o = _verzahnungsOrt(A, B, ux, uy, verzahnungen);
        if (o) {
          const bb = _blechBefund(o);
          if (bb !== "ok") {
            k.bodenbleche = bb;
            // R03 Teil 4: die Stelle mit Rasterfeld je Wand — fuer den benannten Fehler
            // `bodenblechFehler()` (Lageplan und Geschossplan mit demselben Wortlaut).
            k.raster = { a: o.sa.g, b: o.sb.g };
            k.meldung += bb === "ueberlagern"
              ? " Gleiche Startlage beider Verzahnungsbereiche — Spannbleche unten überlagern sich ([A-32])."
              : " Gleiche Startlage beider Verzahnungsbereiche — unter der Verzahnung liegt kein Spannblech unten ([A-32]).";
          }
        }
        out.push(k);
      }
    }
  }
  return { kollisionen: out, verzahnungen: stellen };
}

/**
 * Ueberlappende Waende finden. Bündiges Beruehren (Ueberschneidung 0) ist
 * ZULAESSIG und keine Kollision. Es wird nichts verschoben oder gekuerzt —
 * nur gemeldet ([K-13]).
 *
 * Seit #83 gibt es GENAU EINE weitere Ausnahme: eine Ueberlagerung an
 * wechselseitig passenden Verzahnungsbereichen beider Waende ([G-10], s.
 * `_passendeVerzahnung`). Sie greift ausschliesslich, wenn die optionale
 * Tabelle `verzahnungen` uebergeben wird; ohne sie rechnet die Funktion
 * bit-genau wie zuvor.
 *
 * @param {Wandeintrag[]} waende
 * @param {Record<string,{x:number,y:number}>} [positionen] geloeste Positionen (Standard: gespeicherte Lage)
 * @param {Map<string,any>|Record<string,any>} [verzahnungen] Verzahnungsbereiche je Wandkennung
 * @returns {{a:string,b:string,ueberlappung_mm:{x:number,y:number},meldung:string}[]}
 */
export function kollisionen(waende, positionen, verzahnungen) {
  return _paare(waende, positionen, verzahnungen).kollisionen;
}

/**
 * Die als zulaessig erkannten Verzahnungsstellen (#83) — dieselbe Rechnung, die
 * `kollisionen()` die entsprechenden Paare entzieht. Sie werden ausgegeben,
 * damit die Oberflaeche sie BENENNEN kann, statt eine Kollision kommentarlos
 * verschwinden zu lassen.
 *
 * @param {Wandeintrag[]} waende
 * @param {Record<string,{x:number,y:number}>} [positionen]
 * @param {Map<string,any>|Record<string,any>} [verzahnungen]
 */
export function verzahnungsstellen(waende, positionen, verzahnungen) {
  return _paare(waende, positionen, verzahnungen).verzahnungen;
}

// --- Zustand und Farbe ([K-8]) --------------------------------------------

/**
 * Zustand einer Wand. Vorrang: fehler > aktiv > bestimmt > frei.
 * @param {string} wandId
 * @param {{bestimmt:Record<string,{x:boolean,y:boolean}>, fehlerhafteWaende:string[]}} ergebnis
 * `pruefOffen` (optional): Wände mit noch nicht als geprüft markiertem Durchbruch-Prüfhinweis
 * ([G-20]) — sie stehen ebenfalls auf „fehler". Nur der Geschossplan übergibt das; der Lageplan
 * (Modul 9) nicht, dort bleibt „fehler" ein reiner Lagefehler.
 * @param {{aktiv?:string|null, kollisionen?:{a:string,b:string}[], pruefOffen?:Iterable<string>}} [opt]
 * @returns {'fehler'|'aktiv'|'bestimmt'|'frei'}
 */
export function zustand(wandId, ergebnis, opt) {
  const o = opt || {};
  const koll = (o.kollisionen || []).some((k) => k.a === wandId || k.b === wandId);
  const po = o.pruefOffen;
  const pruef = !!po && (typeof po.has === "function" ? po.has(wandId) : [...po].includes(wandId));
  if (koll || pruef || (ergebnis.fehlerhafteWaende || []).includes(wandId)) return "fehler";
  if (o.aktiv && o.aktiv === wandId) return "aktiv";
  const b = ergebnis.bestimmt ? ergebnis.bestimmt[wandId] : null;
  return (b && b.x && b.y) ? "bestimmt" : "frei";
}

/** Farbe zum Zustand ([K-8]). @param {string} wandId */
export function farbe(wandId, ergebnis, opt) {
  return FARBEN[zustand(wandId, ergebnis, opt)];
}

// --- Verschieben ([K-9]) --------------------------------------------------

/**
 * Eine Wand ziehen. Bewegt wird die GANZE starre Gruppe; eine in der Achse
 * bestimmte Wand laesst sich dort nicht ziehen, und der Grund wird benannt.
 * Ein gesetztes Mass wird dabei NIE geaendert ([K-9]).
 *
 * Liefert eine NEUE Wandliste (die uebergebene bleibt unveraendert).
 *
 * @param {Wandeintrag[]} waende
 * @param {any[]} bemassungen
 * @param {string} wandId
 * @param {{x?:number, y?:number}} versatz ganzzahlig in mm ([K-12])
 * @param {any} [ursprung] Lage des Geschossursprungs ([K-4], #76)
 */
export function verschiebe(waende, bemassungen, wandId, versatz, ursprung) {
  const erg = loese(waende, bemassungen, ursprung);
  const gesperrt = { x: false, y: false };
  const meldungen = [];
  /** @type {Record<'x'|'y', number>} */
  const wirksam = { x: 0, y: 0 };

  for (const a of ACHSEN) {
    const d = Math.trunc(Number(versatz?.[a] ?? 0)) || 0;
    if (!d) continue;
    if (erg.bestimmt[wandId]?.[a]) {
      gesperrt[a] = true;
      meldungen.push(`Wand „${wandId}“ ist in ${a} durch Bemaßungen bestimmt und lässt sich dort nicht ziehen — [K-9].`);
      continue;
    }
    wirksam[a] = d;
  }

  /** @type {Record<'x'|'y', Set<string>>} */
  const gruppe = { x: new Set(), y: new Set() };
  for (const a of ACHSEN) {
    if (!wirksam[a]) continue;
    const g = erg.gruppen[a][wandId];
    for (const id of erg.ids) if (erg.gruppen[a][id] === g) gruppe[a].add(id);
  }

  const neu = (Array.isArray(waende) ? waende : []).map((w) => {
    const id = w && w.id != null ? String(w.id) : "";
    if (!id || w.lage == null || !erg.ids.includes(id)) return w;
    const basis = erg.positionen[id] || normLage(w.lage)?.start_mm;
    const x = Number(basis?.x) + (gruppe.x.has(id) ? wirksam.x : 0);
    const y = Number(basis?.y) + (gruppe.y.has(id) ? wirksam.y : 0);
    const l = normLage(w.lage);
    return { ...w, lage: { ...l, start_mm: { x, y } } };
  });

  const bewegt = [...new Set([...gruppe.x, ...gruppe.y])].sort();
  return { waende: neu, gesperrt, bewegt, meldungen };
}

// --- An Wand ausrichten: ins 125-mm-Raster einer Bezugswand (Felix, 30.11.2026) ---

/**
 * Der kleinste Versatz, der das Rechteck `r` ins 125-mm-Raster des Bezugsrechtecks
 * `bezug` legt — je Achse hoechstens 62,5 mm.
 *
 * Das Raster einer Wand sind ihre Steinraster-Linien: laengs alle 125 mm ab der
 * Stirnkante am Min-Ende, quer ab den Laengskanten (Wandbreite = 125 mm). In BEIDEN
 * Achsen liegen die Linien damit auf `bezug.min + k·125`. Weil jede Wand 125 mm breit
 * und ein Vielfaches von 125 mm lang ist, liegen nach dem Versatz ALLE Kanten von `r`
 * auf diesen Linien — die Wand fuellt ganze Rasterfelder der Bezugswand. Bei genau
 * 62,5 mm Abstand zu beiden Nachbarlinien gilt deterministisch die kleinere Koordinate.
 * Positionen sind Vielfache von 0,5 mm, also ist auch der Versatz eines ([L-1]).
 * @param {{x_min:number,y_min:number}} bezug @param {{x_min:number,y_min:number}} r
 * @returns {{x:number,y:number}}
 */
export function rasterVersatz(bezug, r) {
  const d = (a) => {
    const rest = (((r[a + "_min"] - bezug[a + "_min"]) % GRID_MM) + GRID_MM) % GRID_MM;
    const v = rest <= GRID_MM / 2 ? -rest : GRID_MM - rest;
    return v === 0 ? 0 : v;                                          // keine −0
  };
  return { x: d("x"), y: d("y") };
}

/**
 * Wirksame Positionsmasse einer Achse als Kantenliste des Bemassungsgraphen — dieselben
 * Filter wie in `loese` (gueltig, kein Laengenmass, beide Enden verortet). Widersprueche
 * gehoeren dazu: sie verbinden dieselben Waende, und ein mitgefuehrter Wert laesst ihren
 * Widerspruch genau so gross, wie er war.
 */
function _massKanten(liste, lagen, ids, achse) {
  const out = [];
  for (const b of liste) {
    if (b.achse !== achse || bemassungFehler(b, lagen).length) continue;
    if (istLaengenmass(b, lagen)) continue;                          // Laenge, nicht Lage ([K-11])
    const von = b.von ? b.von.wand : URSPRUNG;
    const bis = /** @type {any} */ (b.bis).wand;
    if ((b.von && !ids.includes(von)) || !ids.includes(bis) || von === bis) continue;
    out.push({ b, von, bis });
  }
  return out;
}

/**
 * Waende ins 125-mm-Raster einer Bezugswand legen („An Wand ausrichten“, Felix
 * Bauroth 30.11.2026): bestehende Waende, die nachtraeglich eine Verzahnung brauchen,
 * sollen ohne Hilfsbemassung (und ohne „0“-Masse) ins Raster einer anderen Wand
 * rutschen. Laenge, Richtung und Orientierung bleiben; nur die Lage aendert sich, und
 * zwar je Achse um den kleinsten Versatz (`rasterVersatz`, hoechstens 62,5 mm).
 *
 * Wer mitwandert — je Achse auf dem Bemassungsgraphen (Knoten: Waende und Ursprung):
 *  - FEST stehen der Ursprung, die Bezugswand und bereits ausgerichtete Waende dieses
 *    Aufrufs, samt allem, was OHNE die Wand mit ihnen per Mass verbunden ist.
 *  - Es wandert die Wand und alles, was nur ueber sie bemasst ist (beim Ziehen wanderte
 *    es ebenso mit). Bei einer freien Wand ohne Kette zu Ursprung oder Bezugswand ist das
 *    genau die starre Gruppe von `verschiebe()`; es wird dann kein Mass angefasst.
 *  - Haengt die Wand per Mass an etwas Festem, wird GENAU dieses Mass (es haengt
 *    unmittelbar an der Wand) um den Versatz nachgefuehrt, statt einen Widerspruch zu
 *    erzeugen. Es entsteht nie eine neue Bemassung. Kaeme ein Wert negativ ([K-3]) oder
 *    krumm ([K-12]) heraus, bleibt die Achse unangetastet und der Grund wird benannt —
 *    nichts wird gerundet, gedreht oder geloescht.
 *
 * Mehrere Waende werden der Reihe nach ausgerichtet; jede danach steht fest, damit die
 * naechste sie nicht wieder aus dem Raster schiebt. Liefert NEUE Listen.
 *
 * @param {Wandeintrag[]} waende @param {any[]} bemassungen
 * @param {string[]} wandIds auszurichtende Waende @param {string} bezugId Bezugswand
 * @param {any} [ursprung] Lage des Geschossursprungs ([K-4], #76)
 * @returns {{waende:Wandeintrag[], bemassungen:any[], bewegt:string[],
 *   nachgefuehrt:{id:string, achse:'x'|'y', alt_mm:number, neu_mm:number}[],
 *   ergebnisse:{wand:string, status:'ok'|'gesperrt'|'schon'|'bezug'|'unverortet', versatz:{x:number,y:number},
 *     gesperrt:{achse:'x'|'y', versatz_mm:number, masse:{id:string, neu_mm:number, fehler:string[]}[]}[]}[],
 *   fehler:string|null}}
 */
export function richteAmRasterAus(waende, bemassungen, wandIds, bezugId, ursprung) {
  let ws = Array.isArray(waende) ? waende.slice() : [];
  let bs = Array.isArray(bemassungen) ? bemassungen.slice() : [];
  const leer = { waende: ws, bemassungen: bs, bewegt: [], nachgefuehrt: [], ergebnisse: [] };
  const bezug = String(bezugId ?? "");
  const lageVon = (id) => { const w = ws.find((x) => x && String(x.id) === id); return w ? w.lage : null; };
  if (!bezug || !lageVon(bezug) || lageFehler(lageVon(bezug)).length) {
    return { ...leer, fehler: "Die Bezugswand ist nicht (gültig) verortet — ihr Raster ist unbekannt." };
  }
  const fest = new Set([URSPRUNG, bezug]);
  const bewegt = new Set();
  /** @type {Map<string,{id:string, achse:'x'|'y', alt_mm:number, neu_mm:number}>} */
  const nachgefuehrt = new Map();
  const ergebnisse = [];

  for (const id of [...new Set((wandIds || []).map(String))]) {
    const versatz = { x: 0, y: 0 };
    if (id === bezug) { ergebnisse.push({ wand: id, status: "bezug", versatz, gesperrt: [] }); continue; }
    const erg = loese(ws, bs, ursprung);
    if (!erg.ids.includes(id)) { ergebnisse.push({ wand: id, status: "unverortet", versatz, gesperrt: [] }); continue; }
    const rA = /** @type {any} */ (wandRechteck(lageVon(bezug), erg.positionen[bezug]));
    const rB = /** @type {any} */ (wandRechteck(lageVon(id), erg.positionen[id]));
    const soll = rasterVersatz(rA, rB);
    if (!soll.x && !soll.y) {
      fest.add(id);
      ergebnisse.push({ wand: id, status: "schon", versatz, gesperrt: [] });
      continue;
    }
    const lagen = new Map(ws.map((w) => [String(w.id), w.lage ?? null]));
    const liste = bs.map(normBemassung);
    /** @type {Map<string, number>} Kennung → neuer Wert (dieser Wand) */
    const neueWerte = new Map();
    /** @type {Record<'x'|'y', Set<string>>} */
    const mit = { x: new Set(), y: new Set() };
    const gesperrt = [];

    for (const a of ACHSEN) {
      const d = soll[a];
      if (!d) continue;
      const kanten = _massKanten(liste, lagen, erg.ids, a);
      /** @type {Map<string,string[]>} */
      const nb = new Map();
      const kante = (p, q) => { if (!nb.has(p)) nb.set(p, []); /** @type {string[]} */ (nb.get(p)).push(q); };
      for (const k of kanten) { kante(k.von, k.bis); kante(k.bis, k.von); }
      // FEST: alles, was ohne die Wand an Ursprung, Bezugswand oder schon Ausgerichtetem haengt.
      const steht = new Set();
      const stapel = [...fest].filter((n) => n !== id);
      for (const n of stapel) steht.add(n);
      while (stapel.length) {
        const n = /** @type {string} */ (stapel.pop());
        for (const m of nb.get(n) || []) if (m !== id && !steht.has(m)) { steht.add(m); stapel.push(m); }
      }
      // MIT: die Wand und alles, was von ihr aus erreichbar ist, ohne fest zu stehen.
      const wandert = new Set([id]);
      const st2 = [id];
      while (st2.length) {
        const n = /** @type {string} */ (st2.pop());
        for (const m of nb.get(n) || []) if (!steht.has(m) && !wandert.has(m)) { wandert.add(m); st2.push(m); }
      }
      // Nachzufuehren: genau die Masse zwischen Wand und Festem (sie haengen an der Wand).
      const masse = [];
      for (const k of kanten) {
        const vonFest = steht.has(k.von), bisFest = steht.has(k.bis);
        if (vonFest === bisFest) continue;
        const neu = /** @type {number} */ (k.b.mass_mm) + (bisFest ? -d : d);
        masse.push({ id: k.b.id, neu_mm: neu, fehler: bemassungFehler({ ...k.b, mass_mm: neu }, lagen) });
      }
      const schlecht = masse.filter((m) => m.fehler.length);
      if (schlecht.length) { gesperrt.push({ achse: a, versatz_mm: d, masse: schlecht }); continue; }
      for (const m of masse) neueWerte.set(m.id, m.neu_mm);
      for (const n of wandert) if (n !== URSPRUNG) mit[a].add(n);
      versatz[a] = d;
    }

    if (versatz.x || versatz.y) {
      ws = ws.map((w) => {
        const wid = w && w.id != null ? String(w.id) : "";
        if (!mit.x.has(wid) && !mit.y.has(wid)) return w;
        const l = /** @type {any} */ (normLage(w.lage));
        const basis = erg.positionen[wid] || l.start_mm;
        bewegt.add(wid);
        return { ...w, lage: { ...l, start_mm: {
          x: basis.x + (mit.x.has(wid) ? versatz.x : 0),
          y: basis.y + (mit.y.has(wid) ? versatz.y : 0) } } };
      });
      bs = bs.map((b) => {
        const n = normBemassung(b);
        if (!neueWerte.has(n.id)) return b;
        const neu = /** @type {number} */ (neueWerte.get(n.id));
        const vorher = nachgefuehrt.get(n.id);
        nachgefuehrt.set(n.id, { id: n.id, achse: /** @type {any} */ (n.achse),
          alt_mm: vorher ? vorher.alt_mm : /** @type {number} */ (n.mass_mm), neu_mm: neu });
        return { ...b, mass_mm: neu };
      });
    }
    // Ausgerichtet (auch nur in einer Achse) steht die Wand fuer die naechsten fest.
    fest.add(id);
    ergebnisse.push({ wand: id, status: versatz.x || versatz.y ? "ok" : "gesperrt", versatz, gesperrt });
  }
  return {
    waende: ws, bemassungen: bs, bewegt: [...bewegt].sort(),
    nachgefuehrt: [...nachgefuehrt.values()].filter((m) => m.alt_mm !== m.neu_mm),
    ergebnisse, fehler: null,
  };
}

// --- Bequemer Gesamtdurchlauf ---------------------------------------------

/**
 * Loesen und Kollisionspruefung in einem Aufruf — das, was die Oberflaeche
 * nach jeder Aenderung braucht.
 *
 * `verzahnungen` ist die optionale Nachschlagetabelle der Verzahnungsbereiche
 * je Wandkennung (#83). Sie wird nur DURCHGEREICHT: dieses Modul liest keinen
 * Speicher und kein Wandelement. Fehlt sie, ist das Ergebnis bit-genau das von
 * vor #83, und `verzahnungen` ist leer.
 *
 * @param {Wandeintrag[]} waende @param {any[]} [bemassungen]
 * @param {any} [ursprung] Lage des Geschossursprungs ([K-4], #76)
 * @param {Map<string,any>|Record<string,any>} [verzahnungen] Verzahnungsbereiche je Wandkennung
 */
export function pruefeGeschoss(waende, bemassungen, ursprung, verzahnungen) {
  const erg = loese(waende, bemassungen, ursprung);
  const p = _paare(waende, erg.positionen, verzahnungen);
  return { ...erg, kollisionen: p.kollisionen, verzahnungen: p.verzahnungen };
}

// --- Geteilter Spannpunkt an der Verzahnung ([A-33]) ------------------------

/**
 * [A-33] Geteilte Spannpunkte eines Geschosses (Fachentscheid Felix Bauroth, 04.11.2026).
 *
 * An einer zulaessigen Verzahnungsstelle liegt das 125 × 125 mm grosse Feld in BEIDEN Waenden
 * (Rasterfeld `raster.a` bzw. `raster.b`); die Feldmitte ist in beiden Waenden derselbe Punkt.
 * Steht in einer der beiden Waende dort eine Spannachse, ist sie EINE physische Achse durch die
 * Steine beider Waende — ein geteilter Spannpunkt. Gefuehrt (Stueckliste, Einbauteile, Montage)
 * wird sie GENAU EINMAL, und zwar von der Wand, die dort das Bodenblech stellt (`blech_von`,
 * [A-32]). Die andere zeigt sie nur angedeutet.
 *
 * Abgeleitet bei jedem Aufruf aus Wandlage, Verzahnungsbereichen und den Spannachsen der
 * Wandelemente — gespeichert wird nichts ([K-13.1]). Ist die blechstellende Wand nicht eindeutig
 * (Bodenbleche ueberlagern sich), bleibt `fuehrt` `null`: dann wird nichts umgehaengt, und die
 * Stelle ist benannt zur manuellen Pruefung.
 *
 * @param {Array<{a:string,b:string,raster:{a:number,b:number},ort_mm:{x:number,y:number},
 *          blech_von?:string|null}>} verzahnungen `pruefeGeschoss(...).verzahnungen`
 * @param {(id:string)=>number[]|null} achsenVon Rasterindizes der Spannachsen je Wand
 *        (`tension_columns[].k`); `null` = Wandelement unbekannt
 * @returns {Array<{a:string,b:string,raster:{a:number,b:number},ort_mm:{x:number,y:number},
 *            achse:{a:boolean,b:boolean},fuehrt:string|null,doppelt:boolean}>}
 */
export function geteilteSpannpunkte(verzahnungen, achsenVon) {
  const out = [];
  for (const v of (Array.isArray(verzahnungen) ? verzahnungen : [])) {
    const hat = (id, g) => {
      const ks = achsenVon(id);
      return Array.isArray(ks) && ks.some((k) => Number(k) === g);
    };
    const achse = { a: hat(v.a, v.raster.a), b: hat(v.b, v.raster.b) };
    if (!achse.a && !achse.b) continue;          // keine Achse im Feld: nichts geteilt
    out.push({ a: v.a, b: v.b, raster: { ...v.raster }, ort_mm: { ...v.ort_mm }, achse,
      fuehrt: v.blech_von != null ? v.blech_von : null, doppelt: achse.a && achse.b });
  }
  return out;
}
