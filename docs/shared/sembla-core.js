// @ts-check
/**
 * SEMBLA Core - Vanilla-JS-Portierung der Referenz-Implementierung (sembla_core.py).
 * Erzeugt aus Laenge/Hoehe/Oeffnungen ein Wandelement (Single Source of Truth).
 * Bit-genau identisch zum Python-Core (gepruefte Paritaet gegen die goldenen Fixtures).
 *
 * Einheiten: mm. 'grid' = Rastereinheit (125mm), 'lage' = Lagenindex (200mm).
 * Die LAGE einer Kante kommt seit #136 aus den kanonischen Feldern der Steinlage
 * (`unterkante_mm`/`oberkante_mm`/`hoehe_mm`) und nicht mehr aus Lagenindex x Lagenhoehe.
 */

export const GRID = 125;
export const COURSE = 200;
export const THICK = 125;
export const ROD = 1100;
export const BLECH = 1000;              // Standard-Modullänge des Spannblechs oben (Modulzählung)
// Bodenblech-Zerlegung ([A-10]/[A-11]/[A-12]): das Bodenblech ist KEINE durchgehende Platte,
// sondern eine Folge realer Bleche aus dem Vorratssatz der Standardlängen.
export const BLECH_MIN_MM = 250;        // kleinste Standardlänge Spannblech unten (2 Raster)
export const BLECH_MAX_MM = 1250;       // groesste Standardlänge Spannblech unten (10 Raster)
export const BLECH_SPIEL = 2;           // Bauteilmass = Rastermass - 2 mm ([A-12])
/** Volle Katalogreihe 250…1250 mm im 125-mm-Raster. Steht so im Katalog, ist aber NICHT
 *  insgesamt waehlbar — siehe `BLECH_LAENGEN_ZULAESSIG`. */
export const BLECH_LAENGEN_REIHE = [1250, 1125, 1000, 875, 750, 625, 500, 375, 250];
/** [A-10] Zulaessige Bodenblech-Standardlaengen (Felix Bauroth 08.12.2026): AKTUELL nur dieser
 *  Satz. Die EINE Stelle, an der das festgelegt ist — Fallback, Filter gespeicherter Auswahlen
 *  (`normBlechLaengen`), Auswahl in Modul 1/Sammel-Editor und Katalog lesen von hier. Die
 *  uebrigen Laengen der Reihe (1125/1000/875/750/500) bleiben im Katalog, sind aber vorerst
 *  nicht waehlbar und gehen in keine Zerlegung ein. */
export const BLECH_LAENGEN_ZULAESSIG = Object.freeze([1250, 625, 375, 250]);
/** Deterministischer Fallback des Vorratssatzes ([A-10]) = der zulaessige Satz. */
export const BLECH_LAENGEN = BLECH_LAENGEN_ZULAESSIG.slice();
/** Ist `mm` eine zulaessige Bodenblech-Standardlaenge ([A-10])? @param {any} mm */
export const blechLaengeZulaessig = (mm) => BLECH_LAENGEN_ZULAESSIG.includes(Number(mm));
export const CHAMBER_OFFSET = 62.5;     // Kammerzentrum -> Lattice x = 62.5 + 125k
export const MAX_SPAN_GRID = 3;         // Vorspannung max. alle 3 Raster (375mm)
export const FORBIDDEN_N = new Set([1, 4]);
export const MIN_FERTIGMASS_MM = 200;   // kleinstes einbaubares Fertigmass eines Zuschnitts ([Z-5])
export const ROD_OVERHANG = 10;         // Ueberstand des Reststuecks ueber die Wandoberkante ([Z-6])
// [Z-9] Toleranz „ungeschnitten statt Zuschnitt“: ist eine gewaehlte Standardlaenge hoechstens
// um diesen Betrag LAENGER als das rechnerisch noetige variable Stueck, wird sie ungeschnitten
// verbaut — der Mehrbetrag ist Mehrueberstand ueber der Spannmutter, kein Verschnitt.
// ⚠ ANNAHME KIRA 07.12.2026, von Felix Bauroth zu bestaetigen (Fachvorgabe: bei 3,0 m die
// ungeschnittene 820 statt eines Zuschnitts). Der Wert steht GENAU HIER und im Python-Orakel.
export const STANGE_UNGESCHNITTEN_TOLERANZ_MM = 10;
// Ausgleichspunkte unter dem Bodenblech ([A-20]…[A-23]): der Bodenanschluss wird mit Laser
// nivelliert, unter die Bodenbleche kommen kleine Ausgleichsplatten. Alle Parameter stehen
// GENAU HIER (und im Python-Orakel). Fassung 14.12.2026 (Karl/Imke, entschieden Felix):
// Hoechstabstand statt Dichte, Platte 30 x 100 mm, Achsmass 25 mm zum Blechrand und zur Spannachse.
export const AUSGLEICH_PLATTE_B = 30;         // Plattenbreite LAENGS der Wand (mm), Katalog blech-ausgleich-100 ab v12
export const AUSGLEICH_KANTENABSTAND = 10;    // lichter Abstand Plattenkante – Blechrand bzw. – Bohrungsmitte (mm)
/** Achsmass der Platte: Plattenachse zum Blechrand und zur Spannachse = 10 + B/2 = 25 mm. */
export const AUSGLEICH_ACHSMASS = AUSGLEICH_KANTENABSTAND + AUSGLEICH_PLATTE_B / 2;
export const AUSGLEICH_ACHSVERSATZ = AUSGLEICH_ACHSMASS; // Mindestabstand Plattenachse – Spannachse ([A-23])
export const AUSGLEICH_MAX_ABSTAND = 350;     // hoechster Abstand Plattenachse – Plattenachse ([A-20]/[A-22])
export const AUSGLEICH_RASTER = 5;           // Positionen der Ausgleichspunkte auf volle 5 mm (Felix 18.12.2026)
export const DECKENANSCHLUSS_MAX_MM = 1125;  // groesster Abstand benachbarter Deckenanschluesse ([A-26])
export const DECKENANSCHLUSS_RANDFELD = 3;   // spaetestens in diesem Feld vom Wandende, nie in Feld 1 ([A-26])
export const DECKENANSCHLUSS_DA3_AB_FELDERN = 3;   // DA 3 (nie Feld 1) gilt erst ab dieser Rasterbreite ([A-26])

export class SemblaError extends Error {}
export class InvalidDimensionError extends SemblaError {}
export class InvalidOpeningError extends SemblaError {}
export class InvalidInterlockError extends SemblaError {}

/**
 * @typedef {{g0:number,g1:number,l0:number,l1:number,art:string}} OpeningLike
 */

/** Validiertes Oeffnungs-Objekt. */
export class Opening {
  /** @param {number} g0 @param {number} g1 @param {number} l0 @param {number} l1 @param {string} [art] */
  constructor(g0, g1, l0, l1, art = "tuer") {
    if (g1 <= g0) throw new InvalidOpeningError(`g1<=g0 (${g0},${g1})`);
    if (l1 <= l0) throw new InvalidOpeningError(`l1<=l0 (${l0},${l1})`);
    if (g0 < 0 || l0 < 0) throw new InvalidOpeningError("negative Koordinate");
    if (art !== "tuer" && art !== "fenster" && art !== "durchbruch") throw new InvalidOpeningError("unbekannte art " + art);
    this.g0 = g0; this.g1 = g1; this.l0 = l0; this.l1 = l1; this.art = art;
  }
  asDict() { return { g0: this.g0, g1: this.g1, l0: this.l0, l1: this.l1, art: this.art }; }
}

/** Python-kompatibles Runden (round-half-to-even) — wichtig fuer Paritaet. */
function pyRound(x) {
  const f = Math.floor(x), d = x - f;
  if (d < 0.5) return f;
  if (d > 0.5) return f + 1;
  return (f % 2 === 0) ? f : f + 1;
}

// ---------- Zuschnitt aus ausgewaehlten Standardlaengen ([Z-2]/[Z-5]) ----------
// Die ausgewaehlten Katalogprodukte sind ein VORRATSSATZ an Standardlaengen, die tatsaechlich
// KOMBINIERT werden: groesste geeignete Groesse zuerst, mit kleineren ausgewaehlten Groessen
// auffuellen, das verbleibende Fertigmass als sichtbar gekennzeichneter Sonderzuschnitt aus dem
// kleinsten geeigneten Ausgangsprodukt. Keine Saegefuge, keine Reststueck-Wiederverwendung,
// keine Einkaufs-/Verschnittoptimierung.
//
// [Z-5] (Mindest-Fertigmass) steht als Baubarkeitsregel UEBER der Groessenpraeferenz: eine
// Standardgroesse wird nur gewaehlt, wenn der danach verbleibende Rest 0, mindestens das
// Mindest-Fertigmass oder mit einer weiteren ausgewaehlten Groesse auffuellbar ist. Laesst der
// Vorratssatz keine solche Wahl zu (z. B. nur EINE Standardlaenge), wird die Groessenpraeferenz
// beibehalten und der Konflikt SICHTBAR gemeldet (`konflikt: "mindestmass"`) — es entsteht nie
// still ein nicht einbaubares Kurzstueck und nie eine erfundene Laenge ([P-6]/[P-9]).

/** Rundungsschutz fuer mm-Arithmetik (Katalogmasse sind ganzzahlige mm). */
function _mm(x) { return Math.round(x * 1e6) / 1e6; }

/** Standardlaengen normalisieren: nur > 0, dedupliziert, ABSTEIGEND. @param {number[]} l */
export function normLaengen(l) {
  const arr = (Array.isArray(l) ? l : []).map(Number).filter((x) => Number.isFinite(x) && x > 0);
  return [...new Set(arr)].sort((a, b) => b - a);
}

/**
 * Kleinstes Ausgangsprodukt, aus dem ein Fertigmass geschnitten werden kann
 * (kleinste ausgewaehlte Standardlaenge >= Mass). Keine passende -> null.
 * @param {number} massMm @param {number[]} laengenMm
 */
export function quelleFuerMass(massMm, laengenMm) {
  let out = null;
  for (const l of normLaengen(laengenMm)) if (l >= massMm - 1e-9) out = l;   // absteigend -> letzter Treffer = kleinster
  return out;
}

// ---------- Gesperrte Stosshoehen ([Z-7]) ----------
// Auf der Hoehe eines wirksamen Zwischenspannpunkts sitzt das Einlegeblech in seiner
// Vertiefung ([A-14]); dort darf keine Kopplungsmutter liegen. Gesperrt ist die EXAKTE
// lagengenaue Hoehe — es gibt keine vertikale Sperrzone, weil es dafuer kein bestaetigtes
// Mass gibt und ein geratenes Band den Zuschnitt still verschoebe.

/** Sperrhoehen auf die fuer diese Strecke wirksamen eingrenzen (sortiert, dedupliziert). */
function normSperren(sperrenMm, bedarfMm, letztesEndeStoss) {
  const b = _mm(bedarfMm);
  const arr = (Array.isArray(sperrenMm) ? sperrenMm : []).map(Number)
    .filter((x) => Number.isFinite(x) && x > 1e-9
      && (x < b - 1e-9 || (letztesEndeStoss && Math.abs(x - b) < 1e-9)))
    .map(_mm);
  return [...new Set(arr)].sort((a, b2) => a - b2);
}

/** true, wenn `hMm` eine gesperrte Hoehe ist (uebliche mm-Epsilon-Gleichheit, keine Zone). */
function _gesperrt(hMm, SP) { return SP.some((z) => Math.abs(z - hMm) < 1e-9); }

/** true, wenn die Stueckfolge einen STOSS auf einer gesperrten Hoehe hat. */
function _stossTrifft(stuecke, SP, bedarfMm, letztesEndeStoss) {
  if (!SP.length || !stuecke || !stuecke.length) return false;
  let z = 0;
  for (let i = 0; i < stuecke.length; i++) {
    z = _mm(z + stuecke[i].len_mm);
    const istStoss = (i < stuecke.length - 1) || letztesEndeStoss;
    if (istStoss && _gesperrt(z, SP)) return true;
  }
  return false;
}

/**
 * Stossfreie Kombination in der Vorzugsordnung aus [Z-2] ([Z-5] bleibt zwingend).
 *
 * Gesucht wird mit Tiefensuche in genau der Reihenfolge, in der die ungesperrte Kombination
 * waehlt (groesste zulaessige Groesse zuerst): die zuerst gefundene stossfreie Folge ist damit
 * die nach [Z-2] bevorzugte unter allen stossfreien. Gemerkt wird je Restlaenge — die
 * kumulierte Hoehe ist aus ihr eindeutig bestimmt (`bedarf − rest`), das Ergebnis also
 * unabhaengig vom Suchweg. Nicht nach [Z-5] einbaubare Folgen zaehlen NICHT als stossfrei:
 * sie waeren ein Konflikt hoeheren Rangs und werden dem regulaeren Weg ueberlassen.
 * @returns {Array<{len_mm:number,art:"standard"|"sonder",quelle_mm:number}>|null}
 */
function _kombiniereStossfrei(bedarfMm, laengenMm, SP, minMm, letztesEndeStoss) {
  const L = normLaengen(laengenMm);
  if (!L.length) return null;
  const b = _mm(bedarfMm);
  /** @type {Map<number, any[]|null>} */
  const memo = new Map();
  const rec = (rest) => {
    if (rest <= 1e-9) return [];
    if (memo.has(rest)) return memo.get(rest);
    memo.set(rest, null);                       // Zyklusschutz (kann nicht auftreten, kostet nichts)
    const pos = _mm(b - rest);
    let out = null;
    const passend = L.filter((l) => l <= rest + 1e-9);
    if (!passend.length) {
      // Sonderzuschnitt fuer den Restbetrag — sein oberes Ende ist das Ende der Strecke.
      const q = quelleFuerMass(rest, L);
      if (q != null && rest >= minMm - 1e-9
        && !(letztesEndeStoss && _gesperrt(_mm(pos + rest), SP))) {
        out = [{ len_mm: rest, art: "sonder", quelle_mm: q }];
      }
    } else {
      for (const l of passend) {                // absteigend: groesste zuerst ([Z-2])
        const r2 = _mm(rest - l);
        // [Z-5] unveraendert zwingend: Rest danach 0, >= Mindestmass oder weiter auffuellbar.
        if (!(r2 <= 1e-9 || r2 >= minMm - 1e-9 || L.some((x) => x <= r2 + 1e-9))) continue;
        const ende = _mm(pos + l);
        const istStoss = r2 > 1e-9 || letztesEndeStoss;
        if (istStoss && _gesperrt(ende, SP)) continue;
        const t = rec(r2);
        if (t) { out = [{ len_mm: l, art: "standard", quelle_mm: l }, ...t]; break; }
      }
    }
    memo.set(rest, out);
    return out;
  };
  return rec(_mm(b));
}

/**
 * Bedarf deterministisch aus den ausgewaehlten Standardlaengen kombinieren ([Z-2]).
 *
 * `sperrenMm` sind Hoehen UEBER DEM FUSS der Strecke, auf denen KEIN Stoss liegen darf
 * ([Z-7], Zwischenspannpunkte nach [A-14]/[A-15]). Ohne Sperren laeuft bit-genau der
 * bisherige Weg — die Sperrpruefung ist ein eigener, nachgeschalteter Pfad und veraendert
 * das Ergebnis der ungesperrten Kombination an keiner Stelle.
 *
 * @param {number} bedarfMm benoetigte Gesamtlaenge (Geometrie, wird NIE veraendert)
 * @param {number[]} laengenMm ausgewaehlte Standardlaengen
 * @param {number} [minMm] Mindest-Fertigmass ([Z-5])
 * @param {number[]|null} [sperrenMm] Hoehen ueber dem Fuss, auf denen kein Stoss liegen darf
 * @param {boolean} [letztesEndeStoss] true, wenn auch das obere Ende der Strecke ein Stoss ist
 *        (Kopplung zum Reststueck [Z-6]); false, wenn dort das Bauteilende liegt
 * @returns {{stuecke:Array<{len_mm:number,art:"standard"|"sonder",quelle_mm:number}>,
 *            konflikt:string|null}}
 */
export function kombiniereLaengen(bedarfMm, laengenMm, minMm = MIN_FERTIGMASS_MM,
                                  sperrenMm = null, letztesEndeStoss = false) {
  const SP = normSperren(sperrenMm, bedarfMm, letztesEndeStoss);
  if (SP.length) {
    // [Z-7] Erst wird eine stossfreie Kombination gesucht — in DERSELBEN Vorzugsordnung wie
    // unten ([Z-2] groesste zuerst) und nur unter den nach [Z-5] zulaessigen Wahlen. Gibt es
    // keine, bleibt die Geometrie und die regulaere Kombination unveraendert und der Konflikt
    // wird BENANNT (nie still verletzt, nie ein erfundenes Mass, [P-6]/[P-9]).
    const frei = _kombiniereStossfrei(bedarfMm, laengenMm, SP, minMm, letztesEndeStoss);
    if (frei) return { stuecke: frei, konflikt: null };
    const k = kombiniereLaengen(bedarfMm, laengenMm, minMm);
    // Ein bereits gemeldeter Zuschnittkonflikt ([Z-5]/Vorratssatz) bleibt die genannte Ursache:
    // ein Segment fuehrt genau EINEN Grund, und die hoeher stehende Regel wird nicht verdeckt.
    if (!_stossTrifft(k.stuecke, SP, bedarfMm, letztesEndeStoss)) return k;
    return { stuecke: k.stuecke, konflikt: k.konflikt || "stoss_auf_zwischenpunkt" };
  }
  const L = normLaengen(laengenMm);
  const stuecke = [];
  if (!L.length) return { stuecke, konflikt: "keine_standardlaenge" };
  let rest = _mm(bedarfMm), konflikt = null, guard = 0;
  while (rest > 1e-9 && guard++ < 10000) {
    const passend = L.filter((l) => l <= rest + 1e-9);            // absteigend
    if (!passend.length) break;                                   // Rest < kleinste Standardgroesse
    // [Z-5] vor Groessenpraeferenz: Rest danach 0, >= Mindestmass oder weiter auffuellbar
    let pick = passend.find((l) => {
      const r2 = _mm(rest - l);
      return r2 <= 1e-9 || r2 >= minMm - 1e-9 || L.some((x) => x <= r2 + 1e-9);
    });
    if (pick == null) { pick = passend[0]; konflikt = "mindestmass"; }   // sichtbar, nie still
    stuecke.push({ len_mm: pick, art: "standard", quelle_mm: pick });
    rest = _mm(rest - pick);
  }
  if (rest > 1e-9) {
    const q = quelleFuerMass(rest, L);
    if (q == null) return { stuecke: [], konflikt: "kein_ausgangsprodukt" };
    if (rest < minMm - 1e-9) konflikt = "mindestmass";
    stuecke.push({ len_mm: rest, art: "sonder", quelle_mm: q });
  }
  return { stuecke, konflikt };
}

// ---------- Feste Stangenfolge unter dem Spannstueck ([Z-9]) ----------
// Fachvorgabe (Miro R01 / Felix Bauroth, 28.10.2026): je Strang von unten die GROESSTE gewaehlte
// Standardlaenge (Standardkatalog: 1050 mm) so oft wie noetig — unten, in der Mitte —, darueber
// genau EIN variables Stueck (Standardlaenge, wenn es exakt eine ist, sonst ein Sonderzuschnitt
// passend zur Wandhoehe), ganz oben das Spannstueck ([Z-6], Standardkatalog: 100 mm). Die Zahl
// der grossen Stuecke ist die groesste, bei der noch ein Rest > 0 fuer das variable Stueck
// bleibt; das variable Stueck ist damit nie laenger als die groesste Standardlaenge.
//
// Teilregel „ungeschnitten statt Zuschnitt“ (Felix Bauroth, 07.12.2026): ist eine gewaehlte
// Standardlaenge hoechstens `STANGE_UNGESCHNITTEN_TOLERANZ_MM` laenger als das rechnerisch
// noetige variable Stueck, wird SIE verbaut — ungeschnitten, `art: "standard"`. Der Mehrbetrag
// (`mehr_mm`) ragt als Mehrueberstand ueber die Spannmutter hinaus: eingebautes Material, kein
// Verschnitt. Gewaehlt wird die KLEINSTE solche Laenge (die exakt passende hat Mehrbetrag 0 und
// gewinnt damit immer). Standardkatalog v6, Wand 3,0 m: noetig 815 -> 820 ungeschnitten.
//
// [Z-5] und [Z-7] stehen als Baubarkeitsregeln UEBER [Z-9]: verletzt die feste Folge eine
// davon, gilt unveraendert [Z-2] als Rueckfall, und der Grund wird SICHTBAR benannt — nie wird
// die feste Folge still verbogen und nie ein Mass erfunden ([P-9]).

/**
 * Feste Stangenfolge fuer die Strecke UNTER dem Spannstueck ([Z-9]).
 * @param {number} untenMm zu bestueckende Strecke unter dem Spannstueck
 * @param {number[]} laengenMm ausgewaehlte Standardlaengen
 * @param {number} [minMm] Mindest-Fertigmass ([Z-5])
 * @param {number[]|null} [sperrenMm] Hoehen ueber dem Stangenfuss ohne Stoss ([Z-7])
 * @param {number} [toleranzMm] Toleranz „ungeschnitten statt Zuschnitt“ ([Z-9])
 * @returns {{stuecke:Array<{len_mm:number,art:"standard"|"sonder",quelle_mm:number}>|null,
 *            grund:string|null, mehr_mm?:number}} `stuecke` null = Schema nicht anwendbar;
 *          `grund` benennt warum (null nur, wenn gar keine Standardlaenge gewaehlt ist);
 *          `mehr_mm` = Betrag, um den die Folge laenger ist als `untenMm` (0 ohne Teilregel)
 */
export function kombiniereStangenschema(untenMm, laengenMm, minMm = MIN_FERTIGMASS_MM,
                                        sperrenMm = null,
                                        toleranzMm = STANGE_UNGESCHNITTEN_TOLERANZ_MM) {
  const L = normLaengen(laengenMm);
  if (!L.length) return { stuecke: null, grund: null };
  const G = L[0], u = _mm(untenMm);
  const T = (+toleranzMm > 0) ? _mm(+toleranzMm) : 0;
  let n = 0;
  while (_mm(u - (n + 1) * G) > 1e-9) n++;
  const r = _mm(u - n * G);
  const stuecke = [];
  for (let i = 0; i < n; i++) stuecke.push({ len_mm: G, art: "standard", quelle_mm: G });
  // Ungeschnittene Standardlaenge: die KLEINSTE gewaehlte, die das variable Stueck deckt und
  // hoechstens T laenger ist (L ist absteigend sortiert -> der letzte Treffer ist der kleinste).
  let std = null;
  for (const l of L) if (l >= r - 1e-9 && l - r <= T + 1e-9) std = l;
  let mehr = 0;
  if (std != null) {
    stuecke.push({ len_mm: std, art: "standard", quelle_mm: std });
    mehr = Math.max(0, _mm(std - r));
  } else {
    if (r < minMm - 1e-9) return { stuecke: null, grund: "mindestmass" };
    stuecke.push({ len_mm: r, art: "sonder", quelle_mm: quelleFuerMass(r, L) });
  }
  // Jedes Stueckende ist ein Stoss — auch das oberste: dort sitzt die Kopplung zum Spannstueck.
  // Geprueft wird mit den REALEN Laengen: ein ungeschnitten verbautes Stueck hebt seinen
  // oberen Stoss um den Mehrbetrag an.
  const uReal = _mm(u + mehr);
  const SP = normSperren(sperrenMm, uReal, true);
  if (_stossTrifft(stuecke, SP, uReal, true)) return { stuecke: null, grund: "stoss_auf_zwischenpunkt" };
  return { stuecke, grund: null, mehr_mm: mehr };
}

// ---------- Reststueck am oberen Wandabschluss ([Z-6]) ----------
// Die Waende werden im Innenraum montiert: unter der Decke ist kein Platz mehr, um eine lange
// Gewindestange einzufaedeln. Das OBERSTE Stueck eines Stranges, der an der Wandoberkante endet,
// ist deshalb IMMER ein kurzes, im Katalog eigens als Reststueck gewaehltes Produkt.
//
// Geometrie: das Reststueck ragt ueber die Wandoberkante hinaus. Unter einer SPANNPLATTE liegen
// ueber der Steinoberkante die Plattendicke, die Hoehe der Spannmutter und darueber der
// Ueberstand `ueberstandMm` fuer das Spannwerkzeug (Felix Bauroth, 07.12.2026) — zu bestuecken
// ist also `h + Platte + Mutter + Ueberstand`. Platte und Mutter zaehlen nur mit ihrem
// KATALOGMASS; fehlt eines, entfaellt genau dieser Summand ([P-9]). Unter einem SPANNBLECH OBEN
// bleibt es bei `h + ueberstand` (der Ueberstand deckt dort Blech und Mutter selbst ab).
// Dasselbe gilt seit 07.12.2026 fuer ein Segment, das UNTER EINEM DURCHBRUCH an einer
// Spannplatte endet (`buildWall`). Bruestung/Sturz an Tuer und Fenster bleiben ausgenommen.
//
// Hierarchie unterhalb des Reststuecks unveraendert ([Z-2]): von unten immer die groesste noch
// passende Standardlaenge, dann kleinere, und erst wenn keine mehr passt genau EIN
// Sonderzuschnitt — der damit direkt unter dem Reststueck sitzt.

/**
 * Stueckliste eines Strangsegments ([Z-2] + [Z-6]).
 * @param {number} hMm Segmenthoehe (Geometrie, wird NIE veraendert)
 * @param {number[]} laengenMm ausgewaehlte Standardlaengen
 * @param {boolean} obenAnOk true, wenn das Segment an der Wandoberkante endet
 * @param {number} restMm Laenge des gewaehlten Reststueck-Produkts (0/null = keins gewaehlt)
 * @param {number} ueberstandMm Ueberstand des Reststuecks ueber die Wandoberkante
 * @param {number[]|null} [sperrenMm] Hoehen ueber dem STANGENFUSS ohne Stoss ([Z-7])
 * @param {number} [minMm] Mindest-Fertigmass ([Z-5])
 * @param {number} [fussOffsetMm] Fussoffset (#92): um so viel beginnt die Stange HOEHER als
 *        der Segmentfuss (halbe Kopplungsmutterhoehe)
 * @param {number} [kopfZuschlagMm] Spannplattendicke ueber der Steinoberkante (#92)
 * @param {number} [mutterMm] Hoehe der Spannmutter auf der Spannplatte (Katalogmass); der
 *        Ueberstand misst sich ab IHRER Oberkante. 0/fehlend = kein Summand
 * @returns {{stuecke:Array<{len_mm:number,art:"standard"|"sonder"|"rest",quelle_mm:number}>,
 *            konflikt:string|null, bedarf_mm:number,
 *            schema?:"fest"|"rueckfall", schema_grund?:string}} `schema` nur an Segmenten mit
 *          Oberkantenbezug und gewaehltem Reststueck ([Z-9]). `bedarf_mm` ist die REAL
 *          eingebaute Laenge: mit der Teilregel „ungeschnitten“ ([Z-9]) der rechnerische
 *          Bedarf plus Mehrueberstand — damit bleibt Σ`stuecke` = `bedarf_mm`
 */
export function kombiniereSegment(hMm, laengenMm, obenAnOk, restMm, ueberstandMm,
                                  sperrenMm = null, minMm = MIN_FERTIGMASS_MM,
                                  fussOffsetMm = 0, kopfZuschlagMm = 0, mutterMm = 0) {
  const R = (+restMm > 0) ? _mm(+restMm) : 0;
  const UE = (+ueberstandMm > 0) ? _mm(+ueberstandMm) : 0;
  // #92 Der Fuss ist der REALE Stangenbeginn, nicht die Steinunterkante: die Sechskantschraube
  // kommt von unten durch das Bodenblech und steckt zur Haelfte in der Kopplungsmutter, die
  // erste Gewindestange von oben in dieselbe Mutter. Sie beginnt damit eine HALBE Mutterhoehe
  // ueber Oberkante Bodenblech — und die ist die Steinunterkante, also z = 0; die Blechdicke
  // geht deshalb NICHT ein. Der Offset verkuerzt die zu bestueckende Strecke und gilt
  // unabhaengig vom oberen Abschluss. Ohne Katalogmass ist er 0 und alles bleibt bit-genau.
  const FO = (+fussOffsetMm > 0) ? _mm(+fussOffsetMm) : 0;
  // Ohne Oberkantenbezug oder ohne gewaehltes Reststueck bleibt alles wie bisher ([Z-2]).
  if (!obenAnOk || !R) {
    // Das obere Ende der Strecke ist hier das Segmentende (Anker), also kein Stoss.
    const k = kombiniereLaengen(_mm(hMm - FO), laengenMm, minMm, sperrenMm, false);
    // Fehlendes Reststueck an der Oberkante ist ein SICHTBARER Konflikt, keine stille Ausnahme.
    // Rangfolge: [Z-6] steht UEBER der Stosssperre [Z-7]. Ein Segment fuehrt genau einen Grund,
    // und der fehlende obere Abschluss darf nicht von der niedriger stehenden Sperre verdeckt
    // werden; jeder andere bestehende Grund behaelt seinen Vorrang unveraendert.
    if (obenAnOk && !R) {
      const g = (k.konflikt && k.konflikt !== "stoss_auf_zwischenpunkt") ? k.konflikt : "kein_reststueck";
      return { ...k, konflikt: g, bedarf_mm: _mm(hMm - FO) };
    }
    return { ...k, bedarf_mm: _mm(hMm - FO) };
  }
  // #92 Der Ueberstand beginnt an der OBERKANTE SPANNPLATTE, nicht an der Steinoberkante:
  // zu bestuecken ist zusaetzlich die Plattendicke. Sie haengt am SELBEN Gate wie der
  // Ueberstand — es gibt genau eine Bedarfsdefinition. Ohne Spannplatte (Spannblech oben) ist der
  // Zuschlag 0; ein Maß Spannblech oben wird dafuer NIE ersatzweise herangezogen.
  const KZ = (+kopfZuschlagMm > 0) ? _mm(+kopfZuschlagMm) : 0;
  // Felix Bauroth, 07.12.2026: der Ueberstand misst sich ab OBERKANTE SPANNMUTTER — die Mutter
  // sitzt auf der Platte, und erst darueber braucht das Spannwerkzeug freies Gewinde. Ihre
  // Hoehe ist ein Katalogmass; fehlt es, bleibt der Bedarf bit-genau der bisherige ([P-9]).
  const SM = (+mutterMm > 0) ? _mm(+mutterMm) : 0;
  const bedarf = _mm(hMm - FO + KZ + SM + UE);
  const unten = _mm(bedarf - R);
  if (unten < -1e-9) return { stuecke: [], konflikt: "reststueck_zu_lang", bedarf_mm: bedarf };
  const restStueck = { len_mm: R, art: "rest", quelle_mm: R };
  if (unten <= 1e-9) return { stuecke: [restStueck], konflikt: null, bedarf_mm: bedarf };
  // [Z-9] Zuerst die feste Stangenfolge (groesste Standardlaenge, so oft wie noetig, darueber
  // ein variables Stueck). Nur wenn sie [Z-5]/[Z-7] verletzt, gilt [Z-2] als Rueckfall — mit
  // benanntem Grund (`schema: "rueckfall"`), nie still.
  const s = kombiniereStangenschema(unten, laengenMm, minMm, sperrenMm);
  // Mit der Teilregel „ungeschnitten“ ist die Folge um `mehr_mm` laenger als gerechnet: das ist
  // eingebautes Material (Mehrueberstand), also Teil des Bedarfs und kein Verschnitt.
  if (s.stuecke) return { stuecke: [...s.stuecke, restStueck], konflikt: null,
                          bedarf_mm: _mm(bedarf + (s.mehr_mm || 0)), schema: "fest" };
  const schema = s.grund ? { schema: "rueckfall", schema_grund: s.grund } : {};
  // Unterhalb des Reststuecks ist AUCH das obere Ende ein Stoss: die Kopplung zum Reststueck
  // ([Z-6]). Sie unterliegt der Sperre nach [Z-7] wie jede andere Kopplung.
  const k = kombiniereLaengen(unten, laengenMm, minMm, sperrenMm, true);
  if (!k.stuecke.length) return { stuecke: [], konflikt: k.konflikt || "kein_ausgangsprodukt", bedarf_mm: bedarf, ...schema };
  return { stuecke: [...k.stuecke, restStueck], konflikt: k.konflikt, bedarf_mm: bedarf, ...schema };
}

// ---------- Zwischenspannpunkte ([A-14]/[A-15]/[A-17], #93) ----------
// Ein Zwischenspannpunkt ist ein EINLEGEBLECH in einer Vertiefung der Steinlage, das die
// Gewindestange waehrend der Montage temporaer fixiert und zentriert; angezogen wird es mit
// GENAU EINER Mutter von oben ([A-16]). Fachlich ist das etwas anderes als die Spannplatte am
// Segmentende einer Oeffnung ([A-3]) — die bleibt unveraendert.
//
// Die Punkte sind LAGENGENAU: sie liegen auf einer Steinlagen-Oberkante ECHT INNERHALB des
// Segments. Die Segmentenden selbst sind Anker und keine Zwischenpunkte; ein Segment ohne
// innere Lagen-Oberkante (genau eine Lage) erzeugt deshalb KEINEN Punkt — es wird keiner
// erfunden.
//
// Abgeleitet wird bei JEDER Rechnung frisch. Das Ergebnis der Ableitung wird NICHT gespeichert
// und NICHT als manueller Wert ausgegeben: gespeichert ist ausschliesslich ein ausdruecklich
// gesetzter Override in `prestress.zwischenpunkte_mm` ([A-17]).

// ---------- Kanonisches Lagenkantenmodell (#136) ----------
// Jede Steinlage traegt ihre Geometrie SELBST: Unterkante, Oberkante und Hoehe in mm. Wo frueher
// „Lagenindex x 200 mm" gerechnet wurde, wird jetzt die Kante GELESEN. `course_mm` bleibt dabei
// unveraendert die regulaere Lagenhoehe — es wird weder umgedeutet noch abgeschafft; die
// Kantenliste entsteht aus ihm. Der Gewinn ist, dass es nur noch EINE Stelle gibt, an der eine
// Lagenhoehe entsteht — und genau deshalb kann die Hoehenzerlegung darunter (#136,
// Ausgleichslage) eine einzelne abweichende Lage anhaengen, ohne dass irgendein Leser es merkt.

/**
 * Kanonische Lagenkanten einer Wand (aufsteigend, luecken- und ueberlappungsfrei).
 * @param {number} lagenAnzahl Anzahl der Steinlagen
 * @param {number} [courseMm] regulaere Lagenhoehe
 * @returns {Array<{lage:number,unterkante_mm:number,oberkante_mm:number,hoehe_mm:number}>}
 */
export function lagenKanten(lagenAnzahl, courseMm = COURSE) {
  const out = [];
  let z = 0;
  for (let li = 0; li < lagenAnzahl; li++) {
    out.push({ lage: li, unterkante_mm: z, oberkante_mm: z + courseMm, hoehe_mm: courseMm });
    z += courseMm;
  }
  return out;
}

// ---------- Freie Wandhoehe mit EINER oberen Ausgleichslage (#136) ----------
// Die Zielhoehe H einer Wand ist nicht laenger an das 200-mm-Lagenraster gebunden. Zerlegt wird
// sie GENAU EINMAL und GENAU HIER:
//
//     n    = floor(H / COURSE)      reguläre Lagen zu COURSE
//     rest = H − n × COURSE         Resthoehe, NIE gerundet
//
// Ist `rest > 0` und die Ausgleichslage an dieser Wand aktiviert, entsteht GENAU EINE zusaetzliche
// oberste Lage mit der Hoehe `rest` — an der GLOBALEN oberen Wandkante, nie tiefer und nie
// mehrfach. Es wird KEINE regulaere Lage entfernt und es werden NIE zwei niedrigere Lagen
// kombiniert: einen Optimierer ueber Steinhoehen gibt es ausdruecklich nicht.
//
// Ist die Ausgleichslage NICHT aktiviert (Regelfall, insbesondere jeder Altbestand ohne das
// Feld), bleibt die bisherige Bedingung unveraendert in Kraft: eine nicht durch COURSE teilbare
// Hoehe ist ein BENANNTER Konflikt (`grund` = AUSGLEICH_KONFLIKT) und wird abgewiesen. H wird in
// keinem Pfad gerundet und es wird nie still eine Lage erzeugt ([P-6]/[P-9]).

/** Benannter Grund der abgewiesenen Hoehe (deaktivierte Ausgleichslage). */
export const AUSGLEICH_KONFLIKT = "hoehe_nicht_im_lagenraster";

/**
 * Hoehenzerlegung einer Wand — die EINE Stelle, an der aus einer Zielhoehe Lagen werden.
 * @param {number} heightMm Ziel-Wandhoehe in mm (wird NIE gerundet)
 * @param {boolean} [ausgleichAktiv] Ausgleichslage an dieser Wand aktiviert?
 * @param {number} [courseMm] regulaere Lagenhoehe
 * @returns {{kanten:Array<{lage:number,unterkante_mm:number,oberkante_mm:number,hoehe_mm:number,
 *            ausgleich?:boolean}>, lagen:number, regulaer:number, rest_mm:number,
 *            regulaer_hoehe_mm:number}}
 */
export function hoehenZerlegung(heightMm, ausgleichAktiv = false, courseMm = COURSE) {
  const ganz = Number.isInteger(heightMm);
  const n = ganz ? Math.floor(heightMm / courseMm) : 0;
  const rest = ganz ? heightMm - n * courseMm : 0;
  if (!ganz || (rest > 0 && !ausgleichAktiv)) {
    // Wortlaut unveraendert (Altverhalten), zusaetzlich BENANNT ueber `grund`.
    const e = new InvalidDimensionError(`Wandhoehe ${heightMm} ist kein Vielfaches von ${courseMm} mm`);
    // @ts-ignore — benannter Grund neben der Meldung
    e.grund = AUSGLEICH_KONFLIKT;
    throw e;
  }
  if (heightMm < courseMm)
    throw new InvalidDimensionError(`Wandhoehe ${heightMm} < ${courseMm} mm`);
  const kanten = lagenKanten(n, courseMm);
  // GENAU EINE Ausgleichslage, immer oben. `ausgleich` steht nur an ihr — eine regulaere Lage
  // bekommt kein Feld, das sie vorher nicht hatte.
  if (rest > 0) kanten.push({ lage: n, unterkante_mm: n * courseMm, oberkante_mm: heightMm,
    hoehe_mm: rest, ausgleich: true });
  return { kanten, lagen: kanten.length, regulaer: n, rest_mm: rest,
    regulaer_hoehe_mm: n * courseMm };
}

// ---------- Kimmsteine: Kataloghoehen und Sonderzuschnitt (#136, [G-16]…[G-18]) ----------
// Der Core kennt KEINE Produkte, keine Preise und keine Kennungen — er bekommt allein die MASSE,
// die der zugeordnete Katalog fuer die Ausgleichslage fuehrt (je Steintyp die realen Steinhoehen
// der gewaehlten Produkte), gereicht ueber denselben kanonischen Neuberechnungspfad wie jedes
// andere Katalogmass. Daraus entsteht genau EINE Aussage je Stein der Ausgleichslage: fuehrt der
// Katalog seine Hoehe EXAKT ([G-16]), ist es ein Katalogstein; sonst ist es ein SONDERZUSCHNITT
// ([G-17]) — ohne Toleranz, ohne Rundung, ohne Mindesthoehe und ohne harte Sperre. Die Geometrie
// aendert sich dadurch NICHT: es bleibt bei genau einer Ausgleichslage mit der Resthoehe.

/**
 * Kataloghoehen der Kimmsteine je Steintyp — normalisiert (positiv, eindeutig, sortiert).
 * Fehlt die Angabe (kein Katalog, keine Auswahl), bleibt sie LEER: dann passt keine Hoehe, und
 * jeder Stein der Ausgleichslage ist ein Sonderzuschnitt. Geraten wird nichts ([P-9]).
 * @param {{i2?:number[],i3?:number[]}|null} [v]
 * @returns {{i2:number[],i3:number[]}}
 */
export function normAusgleichHoehen(v) {
  const eine = (a) => [...new Set((Array.isArray(a) ? a : [])
    .map(Number).filter((n) => Number.isFinite(n) && n > 0))].sort((a, b) => a - b);
  const o = (v && typeof v === "object") ? v : {};
  return { i2: eine(o.i2), i3: eine(o.i3) };
}

/**
 * [G-18] Sichtbarer Pruefhinweis zu einem Sonderzuschnitt der Ausgleichslage — mit dem
 * TATSAECHLICHEN Mass. Es gibt bewusst KEINE numerische Warnschwelle: der Hinweis steht an
 * JEDEM Sonderzuschnitt, gleich ob 3 mm oder 170 mm, und behauptet keine Grenze, die niemand
 * genannt hat ([P-9]). Der Wortlaut liegt hier, damit Wandelement und Stueckliste denselben
 * Satz fuehren.
 * @param {string} typ Steintyp ("i2"/"i3") @param {number} hoeheMm reales Fertigmass
 */
export function ausgleichPruefhinweis(typ, hoeheMm) {
  return `Kimmstein ${typ} Sonderzuschnitt ${hoeheMm} mm – geringe Höhe/konstruktive `
    + `Ausführung prüfen`;
}

/**
 * Kanonische Lagenkanten eines FERTIGEN Wandelements.
 *
 * Gelesen werden die Felder der Lagen selbst. Der Rueckfall auf `course_mm` gilt allein
 * gespeicherten Altstaenden, die die Felder noch nicht fuehren — er rechnet nichts anderes,
 * sondern baut dieselbe Kantenliste aus der regulaeren Lagenhoehe.
 * @param {any} w Wandelement
 * @returns {Array<{lage:number,unterkante_mm:number,oberkante_mm:number,hoehe_mm:number}>}
 */
export function wandLagenKanten(w) {
  const cs = (w && Array.isArray(w.courses)) ? w.courses : null;
  if (cs && cs.length && cs.every((c) => c && Number.isFinite(c.oberkante_mm)
    && Number.isFinite(c.unterkante_mm) && Number.isFinite(c.hoehe_mm)))
    return cs.map((c) => ({ lage: c.lage, unterkante_mm: c.unterkante_mm,
      oberkante_mm: c.oberkante_mm, hoehe_mm: c.hoehe_mm }));
  const C = (w && w.course_mm > 0) ? w.course_mm : COURSE;
  const L = (w && Number.isFinite(w.lagen)) ? w.lagen
    : (w && Number.isFinite(w.height_mm) ? Math.floor(w.height_mm / C) : 0);
  return lagenKanten(Math.max(0, L), C);
}

/**
 * Steinlagen-Oberkanten ECHT INNERHALB eines Segments (aufsteigend).
 *
 * `kanten` ist entweder die kanonische Kantenliste (bevorzugt — dann werden die Oberkanten
 * GELESEN) oder, fuer Altaufrufer, eine regulaere Lagenhoehe in mm.
 * @param {number} z0Mm Segmentfuss @param {number} z1Mm Segmentkopf
 * @param {Array<{oberkante_mm:number}>|number} [kanten]
 * @returns {number[]}
 */
export function lagenOberkantenInnen(z0Mm, z1Mm, kanten = COURSE) {
  if (Array.isArray(kanten))
    return kanten.map((c) => c.oberkante_mm)
      .filter((z) => z > z0Mm + 1e-9 && z < z1Mm - 1e-9)
      .sort((a, b) => a - b);
  const out = [];
  const courseMm = kanten;
  if (!(courseMm > 0)) return out;
  const erste = Math.floor(z0Mm / courseMm) + 1;
  for (let r = erste; r * courseMm < z1Mm - 1e-9; r++) {
    const z = r * courseMm;
    if (z > z0Mm + 1e-9) out.push(z);
  }
  return out;
}

/**
 * Automatischer Zwischenspannpunkt eines Segments (Altaufrufe ohne Wandbezug).
 *
 * Genommen wird die erste innere Lagen-Oberkante AUF ODER UEBER der halben Segmenthoehe
 * (aufrunden statt naechstliegend, Felix Bauroth 21.12.2026, T133; vorher: kleinster Abstand,
 * Gleichstand nach oben). Ohne innere Lagen-Oberkante gibt es keinen Punkt -> null.
 * Fuer ein Wandelement gilt die Vorgabereihe der GANZEN Wand ([A-15], `vorgabeZwischenpunkt`).
 * @param {number} z0Mm @param {number} z1Mm
 * @param {Array<{oberkante_mm:number}>|number} [kanten]
 * @returns {number|null}
 */
export function autoZwischenpunkt(z0Mm, z1Mm, kanten = COURSE) {
  const kand = lagenOberkantenInnen(z0Mm, z1Mm, kanten);
  if (!kand.length) return null;
  const mitte = (z0Mm + z1Mm) / 2;
  const ab = kand.find((z) => z >= mitte - 1e-9);
  return ab != null ? ab : kand[kand.length - 1];
}

/**
 * Vorgabereihe der Einlegebleche einer WAND ([A-15], Felix Bauroth 11.12./21.12.2026).
 *
 * Bezugshoehe H ist die HOECHSTE Stelle der Wand (oberste Lagen-Oberkante der Kantenliste, also
 * inkl. Kimmstein/Ausgleichslage; Oeffnungen bleiben unberuecksichtigt). Das Blech sitzt auf der
 * ERSTEN Lagen-Oberkante auf oder ueber H/2 (aufrunden): 2,60 m -> R7, 2,955 m -> R8, 3,00 m -> R8,
 * 3,20 m -> R8. Sie gilt als Vorgabe fuer ALLE Einlegebleche der Wand, auch in niedrigeren Bereichen.
 *
 * `reihe` (T133, je Wand einstellbar, `prestress.einlegeblech_reihe`): feste Reihe n (1-basiert,
 * Oberkante der n-ten Lage). Existiert sie als INNERE Oberkante nicht (n < 1, nicht ganzzahlig,
 * n >= Lagenzahl), gilt die Automatik und `reihe_fehlt` ist true.
 * Ohne Kantenliste (Altaufruf mit Lagenhoehe) gibt es keine Wandhoehe -> null.
 * @param {Array<{unterkante_mm:number,oberkante_mm:number}>|number} kanten
 * @param {number|null} [reihe]
 * @returns {number|null}
 */
export function vorgabeZwischenpunkt(kanten, reihe = null) {
  return einlegeblechVorgabe(kanten, reihe).z_mm;
}

/**
 * Wie `vorgabeZwischenpunkt`, aber mit Angabe, welche Reihe herauskam und ob die feste Reihe
 * greift.
 * @returns {{z_mm:number|null, reihe:number|null, fest:boolean, reihe_fehlt:boolean}}
 */
export function einlegeblechVorgabe(kanten, reihe = null) {
  if (!Array.isArray(kanten) || !kanten.length) return { z_mm: null, reihe: null, fest: false, reihe_fehlt: false };
  const sortiert = kanten.slice().sort((a, b) => a.oberkante_mm - b.oberkante_mm);
  const gesetzt = reihe != null && reihe !== "";
  if (gesetzt) {
    const n = Number(reihe);
    if (Number.isInteger(n) && n >= 1 && n < sortiert.length)
      return { z_mm: sortiert[n - 1].oberkante_mm, reihe: n, fest: true, reihe_fehlt: false };
  }
  const top = sortiert[sortiert.length - 1].oberkante_mm;
  const fuss = Math.min(...kanten.map((c) => Number.isFinite(c.unterkante_mm) ? c.unterkante_mm : 0));
  const z = autoZwischenpunkt(fuss, top, kanten);
  const idx = z == null ? -1 : sortiert.findIndex((c) => Math.abs(c.oberkante_mm - z) < 1e-9);
  return { z_mm: z, reihe: idx >= 0 ? idx + 1 : null, fest: false, reihe_fehlt: gesetzt };
}

/** `prestress.einlegeblech_reihe` normieren: ganze Zahl >= 1, sonst null (= Automatik). */
export function normEinlegeblechReihe(v) {
  if (v == null || v === "" || v === "auto") return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 ? n : null;
}

/**
 * Manuelle Zwischenspannpunkte normalisieren und validieren ([A-17]).
 *
 * Zulaessig sind ganzzahlige Vielfache der Lagenhoehe ECHT INNERHALB der Wand. Ein unzulaessiger
 * Wert wird NICHT auf eine andere Lage gerundet — er wird benannt (`fehler`) und nicht angewandt
 * ([P-9]); gerundet entstuende still ein anderer Punkt als der gesetzte.
 *
 * `punkte === null` heisst „kein Override" (Auto-Ableitung). Eine AUSDRUECKLICH leere Liste ist
 * dagegen die Aussage „diese Wand hat keine Zwischenspannpunkte" und faellt nicht auf Auto zurueck.
 *
 * #136 Hier steht bewusst weiter die Lagenhoehe und nicht die Kantenliste: geprueft wird eine
 * EINGABE gegen das Lagenraster — auch ausserhalb der Wand, wo es keine Lage und damit keine
 * Kante gibt. Die Rangfolge der Gruende (Raster vor Wandgrenze) bleibt dadurch unveraendert.
 * @param {number[]|null|undefined} arr @param {number} heightMm Wandhoehe @param {number} [courseMm]
 * @returns {{punkte:number[]|null,fehler:Array<{grund:string,wert:any}>}}
 */
export function normZwischenpunkte(arr, heightMm, courseMm = COURSE) {
  if (!Array.isArray(arr)) return { punkte: null, fehler: [] };
  const out = [], fehler = [];
  for (const raw of arr) {
    const z = Number(raw);
    if (!Number.isInteger(z)) { fehler.push({ grund: "nicht_ganzzahlig", wert: raw }); continue; }
    if (z % courseMm !== 0) { fehler.push({ grund: "nicht_auf_lagen_oberkante", wert: raw }); continue; }
    if (z <= 0 || z >= heightMm) { fehler.push({ grund: "ausserhalb_wand", wert: raw }); continue; }
    out.push(z);
  }
  return { punkte: [...new Set(out)].sort((a, b) => a - b), fehler };
}

/**
 * Wirksame Zwischenspannpunkte EINES Segments (aufsteigend, absolute Hoehen in mm).
 *
 * Mit Override gelten genau die gesetzten Punkte, die in diesem Segment eine innere
 * Lagen-Oberkante sind — nichts wird verschoben und nichts ergaenzt. Ohne Override gilt die
 * Ableitung nach [A-15]: liegt die Vorgabereihe der Wand (`vorgabeMm`, s.
 * `vorgabeZwischenpunkt`) ECHT INNERHALB des Segments, sitzt das Blech dort.
 * Segmente, die die Vorgabereihe NICHT echt enthalten (Bruestung unter Fenster, Sturz ueber Tuer,
 * Segmentende genau auf der Reihe), bekommen KEIN Einlegeblech (Felix Bauroth 11.12.2026) — es wird
 * keins erfunden. Nur ohne `vorgabeMm` (Altaufruf ohne Wandbezug) gilt die Segmentregel.
 * @param {number} z0Mm @param {number} z1Mm @param {number[]|null} [override]
 * @param {Array<{oberkante_mm:number}>|number} [kanten] @param {number|null} [vorgabeMm]
 * @returns {number[]}
 */
export function zwischenpunkteSegment(z0Mm, z1Mm, override = null, kanten = COURSE, vorgabeMm = null) {
  const innen = lagenOberkantenInnen(z0Mm, z1Mm, kanten);
  if (Array.isArray(override))
    return innen.filter((z) => override.some((o) => Math.abs(Number(o) - z) < 1e-9));
  if (Number.isFinite(vorgabeMm))
    return innen.some((z) => Math.abs(z - vorgabeMm) < 1e-9) ? [vorgabeMm] : [];
  const a = autoZwischenpunkt(z0Mm, z1Mm, kanten);
  return a == null ? [] : [a];
}

/**
 * Wirksame Zwischenspannpunkte eines fertigen Wandelements — die EINE Ableitung fuer jede
 * Ausgabe, die sie zeigt. Frisch gerechnet, nie gespeichert.
 * @param {any} w Wandelement
 * @returns {Array<{k:number,x_mm:number,z_mm:number,z0_mm:number,z1_mm:number}>}
 */
export function wirksameZwischenpunkte(w) {
  if (!w || !Array.isArray(w.tension_columns)) return [];
  // #136 Die Lagenoberkanten kommen aus den kanonischen Lagenkanten der Wand, nicht mehr aus
  // Lagenindex x `course_mm`.
  const KANTEN = wandLagenKanten(w);
  const ov = (w.prestress && Array.isArray(w.prestress.zwischenpunkte_mm))
    ? w.prestress.zwischenpunkte_mm : null;
  const VORGABE = vorgabeZwischenpunkt(KANTEN, w.prestress && w.prestress.einlegeblech_reihe);
  const out = [];
  for (const col of w.tension_columns) for (const sg of (col.segments || []))
    for (const z of zwischenpunkteSegment(sg.z0_mm, sg.z1_mm, ov, KANTEN, VORGABE))
      out.push({ k: col.k, x_mm: col.x_mm, z_mm: z, z0_mm: sg.z0_mm, z1_mm: sg.z1_mm });
  return out;
}

// ---------- Bodenblech aus Standardlaengen ([A-10]/[A-11]/[A-12]) ----------
// Das Bodenblech ist kein wandlanges Einzelteil, sondern eine Folge REALER Bleche. Zerlegt wird
// deterministisch aus dem VORRATSSATZ der Standardlaengen (Vielfache von 125 mm, 375…1250 mm):
// moeglichst wenige und moeglichst grosse Teile (die Ordnung dieser beiden Kriterien steht
// unten) — verwandt mit der Groessenpraeferenz aus [Z-2] beim Gewindestangenzuschnitt.
//
// [A-10] Der Sonderzuschnitt ist die AUSNAHME und keine Abkuerzung: existiert IRGENDEINE exakte
// Kombination aus Standardlaengen, entsteht kein Sonderzuschnitt. Gewaehlt wird deshalb in ZWEI
// getrennten Stufen — erst wird der Raum der EXAKTEN Kombinationen vollstaendig ausgewertet, und
// nur wenn er leer ist, kommt der Sonderpfad. (Eine Tiefensuche, die einen Sonderabschluss als
// Erfolg nimmt, bricht zu frueh ab: sie akzeptiert in einem frueh betretenen grossen Ast einen
// Rest, obwohl ein anderer Ast exakt aufgeht — z. B. 2500 mm aus {1000, 625, 375}, wo
// 4 x 625 exakt deckt.)
//
// Unter den exakten Kombinationen entscheidet zuerst die GERINGSTE Teilezahl, danach
// deterministisch die groessten Teile (groesste Standardlaenge zuerst). Beides zusammen ist
// "moeglichst wenige und moeglichst grosse Teile" aus [A-10]: gerechnet wird als Minimum ueber
// die Restlaenge (je Position gemerkt), und weil die Laengen absteigend durchlaufen werden und
// nur eine STRIKT kleinere Teilezahl gewinnt, ist das Ergebnis die lexikographisch groesste
// unter den kuerzesten Kombinationen.
//
// [A-11] ist ein MUSS und steht UEBER dieser Optimierung: kein Blechstoss darf auf einem
// Steinstoss der untersten Lage liegen. Optimiert wird deshalb zuerst unter den STOSSFREIEN
// exakten Kombinationen. Gibt es exakte, aber keine stossfreie, wird die nach obiger Ordnung
// beste EXAKTE genommen und jeder verletzte Stoss BENANNT gemeldet — nie still verletzt und
// nie zugunsten eines Sonderzuschnitts umgangen.
//
// Nur wenn KEINE exakte Kombination die Laenge deckt, greift der Sonderpfad: Groessenpraeferenz
// von unten, und GENAU EIN Sonderzuschnitt am Ende — fuer den Rest, in den keine Standardlaenge
// mehr passt. Auch dieser Pfad weicht Stoessen zuerst aus und meldet, was uebrig bleibt.
//
// #138 Gerechnet wird das alles je BEREICH: eine Wand kann manuell gewaehlte Rasterfelder ohne
// Bodenblech fuehren ([A-28]), und jeder verbleibende zusammenhaengende Bereich wird UNABHAENGIG
// mit genau diesen Regeln zerlegt ([A-29]). Ohne Aussparungen ist der einzige Bereich die ganze
// Wand — dann ist das Ergebnis bit-genau das bisherige.

/**
 * Vorratssatz auf zulaessige Bodenblech-Standardlaengen eingrenzen ([A-10]). Seit 08.12.2026
 * (Felix Bauroth) heisst das: nur Laengen aus `BLECH_LAENGEN_ZULAESSIG`. Eine gespeicherte
 * Auswahl mit nicht mehr zulaessigen Laengen (z. B. 1125/875 aus aelteren Projekten) verliert
 * diese beim Rechnen still — sie werden nie verbaut.
 * @param {number[]} l
 */
export function normBlechLaengen(l) {
  return normLaengen(l).filter((x) => Number.isInteger(x) && x % GRID === 0
    && x >= BLECH_MIN_MM && x <= BLECH_MAX_MM && BLECH_LAENGEN_ZULAESSIG.includes(x));
}

/**
 * [A-10] Ist eine gespeicherte Bodenblech-Auswahl VERALTET? Ja, sobald sie eine nicht zulaessige
 * Laenge enthaelt (z. B. 1125/875 aus der Zeit vor dem 08.12.2026). Dann gilt fuer die Wand der
 * GANZE zulaessige Satz (Felix Bauroth 08.12.2026) — nicht der Rest nach dem Filter, der sonst
 * z. B. nur 625 uebrig liesse und unnoetige Reststuecke erzeugte. Eine Auswahl nur aus zulaessigen
 * Laengen (auch eine bewusst eingeschraenkte, z. B. nur 625) bleibt unveraendert.
 * @param {number[]} l
 */
export function blechAuswahlVeraltet(l) {
  return normLaengen(l).some((x) => !BLECH_LAENGEN_ZULAESSIG.includes(x));
}

// ---------- Bodenblech-Aussparungen ([A-28]/[A-29]/[A-30], #138) ----------
// Ein Aussparungseintrag bezeichnet GENAU EIN vollstaendiges 125-mm-Rasterfeld ohne Bodenblech;
// er ist eine MANUELLE Planungseingabe und wird nie abgeleitet, nie gewaehlt und nie verschoben.
// Kanonisch gefuehrt wird er als Rasterindex k im Vorspannblock des Wandelements
// (`prestress.base_plate_aussparungen_grid`) — derselbe Ort, an dem schon der Vorratssatz der
// Bodenblechlaengen und die uebrigen Overrides stehen.
//
// [A-28] Aus den Eintraegen entstehen DISJUNKTE Intervalle innerhalb der Wand: dedupliziert,
// aufsteigend, und BENACHBARTE Felder zu genau einem Intervall zusammengefasst. Damit gibt es zu
// jeder Wand genau eine Lesart von „ausgespart" und „belegt" — ueberdeckungsfrei und unabhaengig
// von der Eingabereihenfolge.
// [A-30] Ein unzulaessiger Eintrag (nicht ganzzahlig, ausserhalb der — ggf. nachtraeglich
// gekuerzten — Wand) wird deterministisch VERWORFEN und dabei BENANNT; er wird nie auf ein
// anderes Feld geschoben, weil dabei still eine andere Aussparung entstuende ([P-9]).

/**
 * Manuelle Bodenblech-Aussparungen normalisieren und validieren ([A-28]/[A-30]).
 *
 * `arr === null/undefined` heisst „keine Aussparungen" (kein Feld am Wandelement). Eine
 * ausdrueckliche Liste wird geprueft; jeder abgewiesene Wert steht in `fehler`.
 * @param {number[]|null|undefined} arr Rasterindizes der ausgesparten Felder
 * @param {number} N Wandlaenge in Rastern
 * @returns {{felder:number[]|null, bereiche:Array<{g0:number,g1:number}>,
 *            fehler:Array<{grund:string,wert:any}>}}
 */
export function normBodenblechAussparungen(arr, N) {
  if (!Array.isArray(arr)) return { felder: null, bereiche: [], fehler: [] };
  const out = [], fehler = [];
  for (const raw of arr) {
    const k = (typeof raw === "boolean") ? NaN : Number(raw);
    if (!Number.isInteger(k)) { fehler.push({ grund: "nicht_ganzzahlig", wert: raw }); continue; }
    if (k < 0 || k >= N) { fehler.push({ grund: "ausserhalb_wand", wert: raw }); continue; }
    out.push(k);
  }
  const felder = [...new Set(out)].sort((a, b) => a - b);
  // [A-28] Benachbarte Felder werden deterministisch zu EINEM Intervall zusammengefasst.
  const bereiche = [];
  for (const k of felder) {
    const letzt = bereiche.length ? bereiche[bereiche.length - 1] : null;
    if (letzt && letzt.g1 === k) letzt.g1 = k + 1;
    else bereiche.push({ g0: k, g1: k + 1 });
  }
  return { felder, bereiche, fehler };
}

// ---------- Bodenblech im Verband: Kuerzung unter der Verzahnung ([A-32], Miro R03) ----------
// An einer Ecke oder einem T-Anschluss greifen zwei Waende mit ihren Verzahnungsbereichen
// ineinander ([G-10]). Laegen dort BEIDE Bodenbleche, ueberlagerten sie sich. Darum gilt:
// Liegt ein Verzahnungsbereich am WANDENDE (g0 == 0 oder g1 == N) und belegt die Wand dort die
// UNTERSTE Lage (start_parity 1 = erst die zweite Lage ausgespart), entfaellt unter dem Bereich
// das Bodenblech dieser Wand. Die Partnerwand (start_parity 0, Luecke in der untersten Lage)
// behaelt ihr Blech bis zum Wandende, und der Stein der untersten Lage der gekuerzten Wand
// ueberbrueckt die Blechfuge ([A-11]). Ein Bereich MITTEN in der Wand (T-Anschluss, die
// durchlaufende Wand) wird NIE gekuerzt — die durchlaufende Wand hat Vorrang.
//
// Die Kuerzung ist ABGELEITET: sie wird bei jeder Rechnung frisch aus den Verzahnungsbereichen
// gebildet und NIE in `base_plate_aussparungen_grid` gespeichert. Gerechnet wird sie mit genau
// dem Mechanismus der manuellen Aussparungen ([A-28]/[A-29]/[A-31]): die Felder werden mit den
// manuellen vereinigt, und jeder verbleibende Bereich wird unabhaengig zerlegt. Ganze
// Rasterfelder, kein Sondermass. Was sich so nicht sauber loesen laesst, wird BENANNT
// (Warnung zur manuellen Pruefung) — nie still eine Sonderloesung.

/**
 * Abgeleitete Bodenblech-Kuerzungen unter Verzahnungsbereichen am Wandende ([A-32]).
 * Reine Funktion.
 * @param {Array<{g0:number,g1:number,start_parity:number}>} interlocks normalisierte,
 *        gueltige Verzahnungsbereiche (aufsteigend)
 * @param {number} N Wandlaenge in Rastern
 * @param {number[]} [lage1Fugen] reale Stossfugen der untersten Lage (Rasterpositionen)
 * @returns {{kuerzungen:Array<{g0:number,g1:number,x0_mm:number,x1_mm:number,laenge_mm:number,
 *            ende:"anfang"|"ende"|"beide"}>, felder:number[],
 *            hinweise:Array<{grund:string,[k:string]:any}>}}
 */
export function verzahnungsKuerzungen(interlocks, N, lage1Fugen = []) {
  const fugen = new Set((lage1Fugen || []).map(Number));
  const kuerzungen = [], felder = [], hinweise = [];
  for (const il of (Array.isArray(interlocks) ? interlocks : [])) {
    const amAnfang = il.g0 === 0, amEnde = il.g1 === N;
    if (!amAnfang && !amEnde) {
      // [A-32] T-Anschluss: die durchlaufende Wand behaelt ihr Blech immer. Belegt sie dort
      // die unterste Lage, ueberlagern sich die Bleche bzw. bleibt die Fuge unueberbrueckt —
      // nicht sauber loesbar, also benannt (Empfehlung: unterste Lage aussparen).
      if (il.start_parity === 1)
        hinweise.push({ grund: "durchlaufend_lage1_belegt", g0: il.g0, g1: il.g1,
          start_parity: il.start_parity });
      continue;
    }
    if (il.start_parity !== 1) continue;      // Luecke in der untersten Lage: Blech bleibt
    kuerzungen.push({ g0: il.g0, g1: il.g1, x0_mm: il.g0 * GRID, x1_mm: il.g1 * GRID,
      laenge_mm: (il.g1 - il.g0) * GRID,
      ende: amAnfang && amEnde ? "beide" : amAnfang ? "anfang" : "ende" });
    for (let k = il.g0; k < il.g1; k++) felder.push(k);
    // [A-32]/[A-11] Die Kuerzungsgrenze ist die Fuge zum Blech der Partnerwand. Liegt dort in
    // der untersten Lage eine Steinfuge, ueberbrueckt kein Stein die Blechfuge.
    const grenze = amAnfang && amEnde ? null : amAnfang ? il.g1 : il.g0;
    if (grenze !== null && fugen.has(grenze))
      hinweise.push({ grund: "fuge_an_kuerzung", g0: il.g0, g1: il.g1, grid: grenze,
        x_mm: grenze * GRID });
  }
  return { kuerzungen, felder, hinweise };
}

/**
 * [A-29] EINEN zusammenhaengenden Bodenblechbereich [x0, x1) zerlegen — mit genau den Regeln
 * aus [A-10]/[A-11]/[A-12]. Der Bereich wird UNABHAENGIG von jedem anderen gerechnet: seine
 * Enden sind freie Blechenden und keine Stoesse, und kein Teil reicht ueber sie hinaus.
 * @param {number} x0Mm @param {number} x1Mm
 * @param {number[]} L normalisierter Vorratssatz (absteigend)
 * @param {Set<number>} stoss Rasterpositionen der Steinstoesse der untersten Lage
 */
function zerlegeBlechbereich(x0Mm, x1Mm, L, stoss) {
  // Ein Bereichsende ist kein Stoss — dort endet das Bodenblech ohnehin (am Wandende, an einer
  // Aussparung oder an beidem).
  const frei = (x) => x >= x1Mm || !stoss.has(x / GRID);

  // Stufe 1: EXAKTE Kombination — geringste Teilezahl, darunter die groessten Teile.
  // `strict` = die Stossregel [A-11] wird eingehalten.
  const exakt = (strict) => {
    /** @type {Map<number, {anzahl:number,teile:any[]}|null>} */
    const memo = new Map();
    const rec = (x) => {
      if (x === x1Mm) return { anzahl: 0, teile: [] };
      if (memo.has(x)) return memo.get(x);
      let best = null;
      for (const l of L) {                                 // absteigend: groesste zuerst
        if (x + l > x1Mm) continue;
        if (strict && !frei(x + l)) continue;              // [A-11]
        const t = rec(x + l);
        if (!t) continue;
        // Nur eine STRIKT kleinere Teilezahl gewinnt -> bei Gleichstand bleibt die zuerst
        // gefundene, also die mit der groesseren Laenge an dieser Stelle.
        if (best === null || t.anzahl + 1 < best.anzahl) {
          best = { anzahl: t.anzahl + 1,
                   teile: [{ x0_mm: x, raster_mm: l, art: "standard" }, ...t.teile] };
        }
      }
      memo.set(x, best);
      return best;
    };
    const r = rec(x0Mm);
    return r ? r.teile : null;
  };

  // Stufe 2: Sonderpfad — nur wenn keine exakte Kombination existiert. Groessenpraeferenz von
  // unten; GENAU EIN Sonderzuschnitt am Ende fuer den Rest, in den keine Standardlaenge passt.
  const mitSonder = (strict) => {
    /** @type {Map<number, any[]|null>} */
    const memo = new Map();
    const rec = (x) => {
      if (x === x1Mm) return [];
      if (memo.has(x)) return memo.get(x);
      let out = null;
      for (const l of L) {                                 // absteigend: groesste zuerst
        if (x + l > x1Mm) continue;
        if (strict && !frei(x + l)) continue;              // [A-11]
        const t = rec(x + l);
        if (t) { out = [{ x0_mm: x, raster_mm: l, art: "standard" }, ...t]; break; }
      }
      if (!out) {
        const rest = x1Mm - x;
        // [A-10] Sonderzuschnitt nur, wenn arithmetisch KEINE Standardlaenge mehr passt.
        if (rest > 0 && !L.some((l) => l <= rest)) out = [{ x0_mm: x, raster_mm: rest, art: "sonder" }];
      }
      memo.set(x, out);
      return out;
    };
    return rec(x0Mm);
  };

  // Reihenfolge der Wahl: stossfrei exakt -> exakt (Stoss gemeldet) -> stossfrei mit
  // Sonderzuschnitt -> mit Sonderzuschnitt (Stoss gemeldet). Gemeldet wird danach an EINER
  // Stelle aus der gewaehlten Folge, damit kein Pfad still eine Stossverletzung durchlaesst.
  const teile = exakt(true) || exakt(false) || mitSonder(true) || mitSonder(false) || [];
  const konflikte = [];
  for (const tl of teile) {
    const e = tl.x0_mm + tl.raster_mm;
    if (!frei(e)) konflikte.push({ grund: "stoss_auf_steinstoss", x_mm: e, grid: e / GRID });
  }
  return { teile, konflikte };
}

/**
 * Bodenblech einer Wand deterministisch in reale Teile zerlegen
 * ([A-10]/[A-11]/[A-12] je Bereich, [A-28]/[A-29] fuer die Aussparungen).
 *
 * Ohne Aussparungen ist der einzige Bereich die ganze Wand — das Ergebnis ist dann bit-genau
 * das bisherige.
 * @param {number} lengthMm Wandlaenge (Vielfaches von 125 mm)
 * @param {number[]} laengenMm Vorratssatz der Standardlaengen
 * @param {number[]} [stossGrid] Rasterpositionen der Steinstoesse der untersten Lage
 * @param {Array<{g0:number,g1:number}>} [aussparungen] normalisierte, disjunkte Rasterintervalle
 *        ohne Bodenblech ([A-28]) — innerhalb der Wand, aufsteigend, nicht benachbart
 * @returns {{teile:Array<{x0_mm:number,raster_mm:number,bauteil_mm:number,art:"standard"|"sonder"}>,
 *            konflikte:Array<{grund:string,x_mm?:number,grid?:number}>,
 *            bereiche:Array<{x0_mm:number,x1_mm:number,laenge_mm:number}>,
 *            luecken:Array<{g0:number,g1:number,x0_mm:number,x1_mm:number,laenge_mm:number}>}}
 */
export function zerlegeBodenblech(lengthMm, laengenMm, stossGrid = [], aussparungen = []) {
  const L = normBlechLaengen(laengenMm);
  const stoss = new Set((stossGrid || []).map(Number));
  const konflikte = [];
  if (!L.length) konflikte.push({ grund: "keine_standardlaenge" });
  const luecken = (Array.isArray(aussparungen) ? aussparungen : [])
    .map((a) => ({ g0: a.g0, g1: a.g1, x0_mm: a.g0 * GRID, x1_mm: a.g1 * GRID,
      laenge_mm: (a.g1 - a.g0) * GRID }));
  // [A-29] Belegte und ausgesparte Intervalle sind das Komplement voneinander — ueberdeckungsfrei
  // und zusammen exakt die Wandlaenge.
  const bereiche = [];
  let x = 0;
  for (const lu of luecken) {
    if (lu.x0_mm > x) bereiche.push({ x0_mm: x, x1_mm: lu.x0_mm, laenge_mm: lu.x0_mm - x });
    x = lu.x1_mm;
  }
  if (lengthMm > x) bereiche.push({ x0_mm: x, x1_mm: lengthMm, laenge_mm: lengthMm - x });

  const teile = [];
  for (const b of bereiche) {
    // [A-29] Ein Bereich, der kuerzer ist als die kleinste zulaessige Bodenblech-Standardlaenge,
    // ist mit den bestehenden Regeln NICHT baubar. Gemeldet wird das BENANNT — die Aussparung
    // wird dafuer nie still fallengelassen und der Bereich nie mit dem Nachbarn ueberbrueckt.
    // Ohne Aussparungen kann der Fall nicht auftreten (die Wandlaenge ist >= 250 mm).
    if (b.laenge_mm < BLECH_MIN_MM)
      konflikte.push({ grund: "bereich_unbaubar", x_mm: b.x0_mm, x0_mm: b.x0_mm,
        x1_mm: b.x1_mm, laenge_mm: b.laenge_mm });
    const r = zerlegeBlechbereich(b.x0_mm, b.x1_mm, L, stoss);
    for (const tl of r.teile) teile.push(tl);
    for (const k of r.konflikte) konflikte.push(k);
  }
  return {
    teile: teile.map((tl) => ({ x0_mm: tl.x0_mm, raster_mm: tl.raster_mm,
      bauteil_mm: tl.raster_mm - BLECH_SPIEL, art: tl.art })),
    konflikte, bereiche, luecken,
  };
}

// ---------- Ausgleichspunkte unter dem Bodenblech ([A-20]…[A-23]) ----------
// Der Bodenanschluss wird mit Laser nivelliert; unter die Bodenbleche werden kleine
// Ausgleichsplatten gelegt. WO die liegen, ist hier gerechnet — deterministisch aus Wandlaenge,
// Bodenblech-Stoessen und Spannachsen, ohne Zufall und ohne Startwert.
//
// Fassung 14.12.2026 (Karl/Imke, entschieden von Felix Bauroth), ersetzt „3 je Meter“ und den
// Mindestabstand 250 mm (Fassung 08.12.2026):
// [A-21] Pflichtpunkte sind Anfang und Ende jedes belegten Bereichs — die Plattenachse liegt
// AUSGLEICH_ACHSMASS (25 mm = 10 mm Kantenabstand + halbe Plattenbreite 30 mm) vom Blechrand nach
// innen — und jede Bodenblech-Stossmitte (Platte mittig ueber dem Stoss, nicht gedreht). Sie
// werden NIE verschoben. [A-20]/[A-22] Je Luecke zwischen zwei Pflichtpunkten die KLEINSTE Zahl
// gleichmaessig verteilter Auffuellungen, bei der Plattenachse zu Plattenachse hoechstens
// AUSGLEICH_MAX_ABSTAND (350 mm) liegt — geprueft nach dem Achsversatz. Keine zu enge
// Platzierung: ein 250er Blech hat keine Platte in der Mitte. [A-23] Eine Auffuellung haelt
// mindestens AUSGLEICH_ACHSVERSATZ (25 mm) zur naechsten Spannachse (Bohrungsmitte); liegt sie
// naeher, wird sie auf diesen Abstand gesetzt (auf ganze Millimeter von der Achse weg gerundet).
// Pflichtpunkte brauchen keinen Versatz: Blechraender und Stoesse liegen auf dem 125-mm-Raster,
// die Spannachsen auf 62,5 + 125k — der kleinste Abstand ist also 62,5 − 25 = 37,5 mm.
//
// Rundung auf volle 5 mm (Felix Bauroth 18.12.2026, Todoist „Ausgleichsplatten: Positionen auf
// 5 mm runden"): Die Punkte werden nach den Regeln oben gesetzt und DANACH nur gerundet — auf
// die naechsten AUSGLEICH_RASTER (5 mm), z. B. 5358 → 5360. Keine zweite Pruefrunde, keine
// Neuberechnung: wird ein Abstand dadurch 355 statt 350 mm, ist das so gewollt (kein Hinweis).
// Eine per Achsversatz [A-23] neben eine Spannachse gesetzte Auffuellung wird VON DER ACHSE WEG
// gerundet (87,5 → 90, 37,5 → 35). Pflichtpunkte liegen schon auf 5 mm — dort ein No-op.

/**
 * [A-23] Eine Auffuellung mindestens `versatzMm` neben der naechsten Spannachse halten.
 * @param {number} xMm @param {number[]} achsenXMm @param {number} versatzMm
 */
function achsversatz(xMm, achsenXMm, versatzMm) {
  if (!(versatzMm > 0) || !achsenXMm.length) return xMm;
  // Naechste Achse; bei genau gleichem Abstand gewinnt die zuerst gelistete (kleinste x).
  // Ein solcher Gleichstand liegt zwangslaeufig 62,5 mm neben beiden Achsen und damit weit
  // ausserhalb des Versatzes — er kann das Ergebnis also gar nicht erreichen.
  let nah = achsenXMm[0];
  for (const xa of achsenXMm) if (Math.abs(xa - xMm) < Math.abs(nah - xMm)) nah = xa;
  const d = xMm - nah;
  if (Math.abs(d) >= versatzMm) return xMm;
  // Geschoben wird auf die Seite, auf der der Punkt schon liegt. `d === 0` ist arithmetisch
  // unmoeglich (die Achse liegt auf 62,5 + 125k, der Punkt auf einem ganzen Millimeter); die
  // Plusseite ist deshalb nur die ausgesprochene Festlegung und kein erreichter Zweig.
  // Eine Kaskade gibt es nicht: der Achsabstand ist >= 125 mm, ein auf den Versatz gesetzter
  // Punkt ist von jeder Nachbarachse >= 99 mm entfernt.
  // Auf GANZE Millimeter, von der Achse weg (Felix Bauroth 08.12.2026): die Achse liegt auf
  // 62,5 + 125k, Achse ± Versatz also auf einem halben Millimeter (z. B. 212,5 mm) — der waere
  // als manueller Punkt nach [A-24] „nicht ganzzahlig" und liesse sich nicht uebernehmen.
  return d < 0 ? Math.floor(nah - versatzMm) : Math.ceil(nah + versatzMm);
}

/**
 * Ausgleichspunkte EINES belegten Bodenblechbereichs verteilen ([A-20]…[A-23] je Bereich,
 * [A-31]). Reine Funktion; der Bereich ist die Rechenlaenge, nicht die Wandlaenge.
 * @param {number} x0Mm Bereichsanfang (Blechkante) @param {number} x1Mm Bereichsende (Blechkante)
 * @param {number} lengthMm Wandlaenge (nur zur Unterscheidung Wandende/Bereichsende)
 * @param {number[]} stossXMm INNERE Blechstoesse des Bodenblechs in mm (ganze Wand)
 * @param {number[]} achsenXMm Spannachsen in mm @param {number} versatzMm Achsversatz
 * @returns {Array<{x_mm:number,art:string}>}
 */
function bereichsAusgleichspunkte(x0Mm, x1Mm, lengthMm, stossXMm, achsenXMm, versatzMm) {
  // [A-21]/[A-31] Pflichtpunkte: die Randplatten AUSGLEICH_ACHSMASS innerhalb von Anfang und
  // Ende des belegten Bereichs sowie jeder REALE innere Blechstoss DARIN. Eine Randplatte an einem
  // Wandende heisst weiter "wandende" — die an der Kante einer Aussparung "bereichsende" ([A-29]).
  // Ein Bereich ist mindestens 125 mm lang: die beiden Randplatten fallen nie zusammen.
  const r = AUSGLEICH_ACHSMASS;
  const pflicht = new Map();
  pflicht.set(x0Mm + r, x0Mm === 0 ? "wandende" : "bereichsende");
  pflicht.set(x1Mm - r, x1Mm === lengthMm ? "wandende" : "bereichsende");
  for (const x of stossXMm) if (x > x0Mm && x < x1Mm && !pflicht.has(x)) pflicht.set(x, "blechstoss");
  const stellen = [...pflicht.keys()].sort((a, b) => a - b);

  const out = [];
  // Pflichtpunkte liegen auf dem 5-mm-Raster (125k ± 25 bzw. 125k); gerundet wird trotzdem,
  // damit die Ausgabe auch bei ungewoehnlichen Bereichsgrenzen sicher auf 5 mm liegt (No-op).
  for (let i = 0; i < stellen.length; i++) {
    out.push({ x_mm: rundeAusgleich(stellen[i]), art: pflicht.get(stellen[i]) });
    if (i + 1 >= stellen.length) continue;
    for (const x of auffuellung(stellen[i], stellen[i + 1], achsenXMm, versatzMm))
      out.push({ x_mm: x, art: "auffuellung" });
  }
  return out;
}

/** Auf volle AUSGLEICH_RASTER (5 mm) runden (Felix 18.12.2026). `richtung` < 0 rundet ab,
 *  > 0 auf, 0 zur naechsten Stelle. Eingaben sind ganze Millimeter; die naechste Stelle ist
 *  dort immer eindeutig (kein Gleichstand bei 5 mm), JS und Python rechnen also bit-gleich. */
export function rundeAusgleich(xMm, richtung = 0) {
  const r = AUSGLEICH_RASTER;
  if (richtung < 0) return Math.floor(xMm / r) * r;
  if (richtung > 0) return Math.ceil(xMm / r) * r;
  return Math.floor((xMm + r / 2) / r) * r;
}

/** [A-22]/[A-23] Lagen von `n` Auffuellungen in der Luecke [a, b]: gleichmaessig geteilt, dann
 *  mit Achsversatz. Gleiches Muster wie `balancedFill()` — JS und Python runden bit-gleich
 *  (`pyRound` ist Pythons `round`, half-to-even). `roh` sind die Lagen VOR dem Achsversatz
 *  (fuer die Rundungsrichtung, Felix 18.12.2026). */
function auffuellLagen(a, b, n, achsenXMm, versatzMm) {
  const lagen = [], roh = [];
  for (let j = 1; j <= n; j++) {
    const x = pyRound(a + (b - a) * j / (n + 1));
    roh.push(x);
    lagen.push(achsversatz(x, achsenXMm, versatzMm));
  }
  return { lagen, roh };
}

/** [A-20]/[A-22] Auffuellungen der Luecke [a, b] zwischen zwei Pflichtpunkten: die KLEINSTE
 *  Zahl n >= 0, bei der benachbarte Plattenachsen (Pflichtpunkte eingeschlossen) nach dem
 *  Achsversatz hoechstens AUSGLEICH_MAX_ABSTAND auseinanderliegen. Die Suche endet sicher:
 *  Runden (<= 0,5) und Versatz (< versatzMm + 1) verschieben einen Punkt um weniger als
 *  versatzMm + 1,5; ab einer Teilung (b-a)/(n+1) <= 350 − 2·(versatzMm + 1,5) passt jede Lage.
 *  Erst die gefundene Verteilung wird auf 5 mm gerundet (Felix 18.12.2026) — geprueft wird
 *  ungerundet; ein per Achsversatz geschobener Punkt rundet in Schieberichtung, also von der
 *  Spannachse weg. */
function auffuellung(a, b, achsenXMm, versatzMm) {
  for (let n = 0; ; n++) {
    const { lagen, roh } = auffuellLagen(a, b, n, achsenXMm, versatzMm);
    const x = [a, ...lagen, b];
    let ok = true;
    for (let i = 1; i < x.length; i++) if (x[i] - x[i - 1] > AUSGLEICH_MAX_ABSTAND) { ok = false; break; }
    if (ok || n > b - a) return lagen.map((v, j) => rundeAusgleich(v, Math.sign(v - roh[j])));
  }
}

/**
 * Ausgleichspunkte einer Wand deterministisch verteilen ([A-20]/[A-21]/[A-22]/[A-23]/[A-31]).
 * Reine Funktion — gleiche Eingabe, gleiche Ausgabe, kein Zustand.
 *
 * [A-31] Gerechnet wird JE REAL BELEGTEM Bodenblechbereich ([A-29]) und nie ueber die ganze
 * Wandlaenge hinweg: in einer Aussparung liegt kein Ausgleichspunkt, und ein durch die
 * Aussparung ueberholter frueherer Stoss traegt keinen. Ohne Aussparungen ist der einzige
 * Bereich die ganze Wand.
 * @param {number} lengthMm Wandlaenge (Vielfaches von 125 mm)
 * @param {number[]} [stossXMm] INNERE Blechstoesse des Bodenblechs in mm
 * @param {number[]} [achsenXMm] Spannachsen in mm (62,5 + 125k), aufsteigend
 * @param {number} [versatzMm] Abstand einer Auffuellung zur naechsten Spannachse
 * @param {Array<{x0_mm:number,x1_mm:number}>} [bereiche] belegte Bereiche aus
 *        `zerlegeBodenblech()`; fehlend/leer = die ganze Wand ist belegt
 * @returns {Array<{x_mm:number,art:"wandende"|"bereichsende"|"blechstoss"|"auffuellung"}>}
 */
export function verteileAusgleichspunkte(lengthMm, stossXMm = [], achsenXMm = [],
                                         versatzMm = AUSGLEICH_ACHSVERSATZ, bereiche = null) {
  const B = (Array.isArray(bereiche) && bereiche.length)
    ? bereiche : [{ x0_mm: 0, x1_mm: lengthMm }];
  const out = [];
  for (const b of B)
    for (const p of bereichsAusgleichspunkte(b.x0_mm, b.x1_mm, lengthMm,
                                             stossXMm || [], achsenXMm || [], versatzMm))
      out.push(p);
  return out;
}

/**
 * [A-24] Pruefhinweise zu MANUELL gesetzten Ausgleichspunkten (Fassung 14.12.2026): die Punkte
 * gelten wie gesetzt — nichts wird verworfen oder verschoben —, benannt wird nur, was die
 * Verteilregeln verletzt: zwei benachbarte Punkte im selben belegten Bereich weiter als
 * AUSGLEICH_MAX_ABSTAND auseinander (`abstand_gross`), ein Punkt naeher als AUSGLEICH_ACHSMASS
 * an einer Spannachse (`achse_nah`) oder an einem Blechrand bzw. in einer Aussparung
 * (`rand_nah`), sowie ein Punkt, der nicht auf vollen 5 mm liegt (`nicht_5mm`, Felix 18.12.2026:
 * aeltere gespeicherte Werte bleiben stehen). Reine Funktion; ohne Befund die leere Liste.
 * @param {number[]} punkte normalisierte manuelle Punkte (aufsteigend, ganzzahlig)
 * @param {number[]} achsenXMm Spannachsen @param {number} lengthMm Wandlaenge
 * @param {Array<{x0_mm:number,x1_mm:number}>|null} bereiche belegte Bodenblechbereiche
 * @returns {Array<{grund:string,x_mm:number,bis_mm?:number,abstand_mm:number}>}
 */
export function ausgleichAbstandBefunde(punkte, achsenXMm, lengthMm, bereiche = null) {
  const B = (Array.isArray(bereiche) && bereiche.length)
    ? bereiche : [{ x0_mm: 0, x1_mm: lengthMm }];
  const out = [];
  const bereichVon = (x) => B.findIndex((b) => x >= b.x0_mm && x <= b.x1_mm);
  for (let i = 0; i < punkte.length; i++) {
    const x = punkte[i];
    const bi = bereichVon(x);
    if (bi < 0) { out.push({ grund: "rand_nah", x_mm: x, abstand_mm: 0 }); continue; }
    // Felix 18.12.2026: neue Punkte entstehen auf vollen 5 mm; aeltere gespeicherte Werte
    // daneben bleiben stehen und werden nur benannt.
    if (x % AUSGLEICH_RASTER !== 0) out.push({ grund: "nicht_5mm", x_mm: x, abstand_mm: x % AUSGLEICH_RASTER });
    const rand = Math.min(x - B[bi].x0_mm, B[bi].x1_mm - x);
    if (rand < AUSGLEICH_ACHSMASS) out.push({ grund: "rand_nah", x_mm: x, abstand_mm: rand });
    if ((achsenXMm || []).length) {
      const d = Math.min(...achsenXMm.map((xa) => Math.abs(xa - x)));
      if (d < AUSGLEICH_ACHSMASS) out.push({ grund: "achse_nah", x_mm: x, abstand_mm: d });
    }
    if (i + 1 < punkte.length && bereichVon(punkte[i + 1]) === bi
        && punkte[i + 1] - x > AUSGLEICH_MAX_ABSTAND)
      out.push({ grund: "abstand_gross", x_mm: x, bis_mm: punkte[i + 1], abstand_mm: punkte[i + 1] - x });
  }
  return out;
}

/**
 * Manuell gesetzte Ausgleichspunkte normalisieren und validieren ([A-24]).
 *
 * Zulaessig ist jede GANZE Millimeterlage INNERHALB der Wand einschliesslich beider Wandenden —
 * anders als bei [A-17] sind `0` und `lengthMm` also gueltig, denn die Wandenden sind regulaere
 * Ausgleichspunkte ([A-21]). Ein unzulaessiger Wert wird NICHT auf eine erreichbare Lage
 * gerundet: er wird benannt (`fehler`) und nicht angewandt ([P-9]) — gerundet entstuende still
 * ein anderer Punkt als der gesetzte. DOPPELTE Werte sind dagegen kein Befund, sondern werden
 * deterministisch zusammengefasst (wie bei `columns_grid`/`zwischenpunkte_mm`).
 *
 * `punkte === null` heisst „kein Override": es gilt die Verteilung nach [A-20]…[A-23]. Eine
 * AUSDRUECKLICH leere Liste ist dagegen die Aussage „diese Wand hat keine Ausgleichspunkte" und
 * faellt nicht auf die Verteilung zurueck.
 * @param {number[]|null|undefined} arr @param {number} lengthMm Wandlaenge
 * @returns {{punkte:number[]|null,fehler:Array<{grund:string,wert:any}>}}
 */
export function normAusgleichspunkte(arr, lengthMm) {
  if (!Array.isArray(arr)) return { punkte: null, fehler: [] };
  const out = [], fehler = [];
  for (const raw of arr) {
    const x = Number(raw);
    if (!Number.isInteger(x)) { fehler.push({ grund: "nicht_ganzzahlig", wert: raw }); continue; }
    if (x < 0 || x > lengthMm) { fehler.push({ grund: "ausserhalb_wand", wert: raw }); continue; }
    out.push(x);
  }
  return { punkte: [...new Set(out)].sort((a, b) => a - b), fehler };
}

// ---------- Deckenanschlusspunkte ([A-26]/[A-27], #95/#124) ----------
// Der Deckenanschluss ist die ZWEITE moegliche Ausfuehrung der oberen Spannachse ([P-24]): an
// einer Achse steht entweder der Wandabschluss ODER der Deckenanschluss, nie beides. WO er
// sitzt, ist hier gerechnet — deterministisch aus den Spannachsen, ohne Zufall und ohne
// Startwert.
//
// [A-26] (Fassung vom 2026-10-29, Miro R01 DA 2/DA 3) Die Verteilung ist bewusst SIMPEL und
// ausdruecklich KEINE Statik. Gezaehlt wird in 125-mm-Rasterfeldern VOM JEWEILIGEN WANDENDE
// (Feld 1 = aeusserstes Feld; die Achse auf Rasterindex k liegt links in Feld k+1, rechts in
// Feld N-k). An JEDEM Wandende steht ein Deckenanschluss spaetestens in Feld 3
// (DECKENANSCHLUSS_RANDFELD) und NIE in Feld 1; gewaehlt wird je Ende die AEUSSERSTE Spannachse
// in Feld 2 oder 3. Zwischen den beiden Randpunkten liegen zwischen benachbarten Anschluessen
// hoechstens DECKENANSCHLUSS_MAX_MM (1125 mm = 9 Raster). Kandidat ist JEDE Spannachse
// ausserhalb von Feld 1 (Festlegung vom 2026-09-08); es wird keine Achse erfunden und keine
// Zwischenlage gewaehlt. Steht in Feld 2–3 keine Spannachse, wird die NAECHSTE zulaessige Achse
// genommen und das sichtbar gemeldet (`deckenanschlussRand`); liegen die Spannachsen selbst
// weiter als 1125 mm auseinander, ebenso (`deckenanschlussLuecken`) — nie eine Achse erfunden
// ([P-9]). Die Achsverteilung selbst wird hier weder gelesen noch beeinflusst — nur ihr Ergebnis.
//
// NACHBARACHSEN UND GLEICHMASS (Fassung vom 2026-12-06, Felix Bauroth, Todoist „Fehler
// Deckenanschluss"; Kriterium neu gefasst am 2026-12-09): erst die beiden Randpunkte, dann
// dazwischen die kleinste Punktzahl mit moeglichst gleichen Abstaenden (naechste Achse zur
// Sollage). Zwei Anschluesse stehen nie auf zwei direkt BENACHBARTEN Spannachsen (keine weitere
// Spannachse dazwischen); geht es bei kurzen Waenden nicht anders, bleibt der Punkt und
// `deckenanschlussAbstand` benennt es (Pruefhinweis in Modul 1, nicht auf dem Blatt). Einen
// mm-Mindestabstand gibt es nicht mehr (die 750-mm-Fassung vom 06.12. war zu streng, Projekt
// RWA: Warnung an 19 von 75 Waenden). Vorher lief die Kette im 1125-mm-Takt von links und der
// rechte Randpunkt kam danach dazu — z. B. 4687,5/5062,5 mm an einer 5,25-m-Wand.
//
// KURZE WAND (Fassung vom 2026-11-10, Felix Bauroth 06./10.11.): DA 3 („nie in Feld 1") gilt
// erst ab DECKENANSCHLUSS_DA3_AB_FELDERN (3) Rasterfeldern. Eine kuerzere Wand (heute nur die
// 250-mm-Wand, 2 Felder — darin ist JEDES Feld von einem Ende aus Feld 1) bekommt genau EINEN
// Deckenanschluss je Wand (nicht je Wandende) in Feld 1, auf der Achse nach der Rangfolge oben:
// kleinste Anschlusszahl (immer 1), dann die AEUSSERE Achse (kleinster Abstand zum naechsten
// Wandende), bei Gleichstand der Wandanfang (kleinster Rasterindex). Dazu steht IMMER ein
// Pruefhinweis in `validation.deckenanschluss_kurzwand` (`deckenanschlussKurzwand`) — mit Regel,
// Grund und Klartext, damit ihn jede Oberflaeche ohne eigene Uebersetzung lesen kann. Die
// Randbefunde (`deckenanschlussRand`) entfallen fuer solche Waende, weil DA 3 dort nicht gilt.
//
// Gerechnet wird bei JEDER Rechnung frisch. Das Ergebnis der Verteilung wird NICHT gespeichert
// und NICHT als manueller Wert ausgegeben: gespeichert ist ausschliesslich ein ausdruecklich
// gesetzter Override in `prestress.deckenanschluss_grid` ([A-27]).

/**
 * Deckenanschlusspunkte deterministisch auf die Spannachsen verteilen ([A-26]).
 * Reine Funktion — gleiche Eingabe, gleiche Ausgabe, kein Zustand.
 *
 * Fassung vom 2026-12-06 (Felix Bauroth, Todoist „Fehler Deckenanschluss"): ZUERST die beiden
 * Randpunkte, DANN die Punkte dazwischen. Achsen in Feld 1 eines Wandendes (k = 0,
 * k = nGrid-1) scheiden aus. An jedem Ende wird eine Achse in Feld 2–3 gesetzt; fehlt dort
 * eine, die naechste zulaessige Achse (gemeldet von `deckenanschlussRand`). Zwischen den beiden
 * Randpunkten entscheidet (`deckenanschlussKette`) der Reihe nach:
 *   1. moeglichst wenige Paare auf benachbarten Spannachsen (keine weitere Spannachse
 *      dazwischen; Fassung 2026-12-09 statt 750 mm — geht es bei kurzen Waenden nicht anders,
 *      meldet es `deckenanschlussAbstand`),
 *   2. moeglichst wenige Punkte (Abstand hoechstens DECKENANSCHLUSS_MAX_MM),
 *   3. moeglichst gleiche Abstaende: jeder innere Punkt auf der Achse, die seiner Sollage bei
 *      gleichmaessiger Teilung am naechsten liegt (kleinste Summe der Abweichungsquadrate).
 * Stehen an einem Ende zwei Randachsen, zaehlen erst 1. und 2., dann die AEUSSERE Achse (links
 * vor rechts). Traegt kein Nachbar die 1125 mm, wird die naechste Achse trotzdem gesetzt; die
 * Ueberschreitung meldet `deckenanschlussLuecken`. Ohne zulaessige Achse (Achsen nur in Feld 1)
 * entsteht KEIN Punkt — gemeldet, nicht erfunden. Eine Wand UNTER drei Feldern bekommt genau
 * einen Punkt in Feld 1 (aeussere Achse, bei Gleichstand der Wandanfang), gemeldet von
 * `deckenanschlussKurzwand`.
 * @param {number[]} [achsenK] Rasterindizes der Kandidat-Spannachsen (aufsteigend)
 * @param {number} [nGrid] Rasterbreite der Wand
 * @param {number[]} [alleAchsenK] ALLE Spannachsen der Wand fuer die Nachbarschaft (auch die
 *   unter einem oben offenen Durchbruch, [A-34]); Standard: `achsenK`
 * @returns {number[]} gewaehlte Rasterindizes, aufsteigend
 */
export function verteileDeckenanschluss(achsenK = [], nGrid = 0, alleAchsenK = achsenK) {
  // Kurze Wand (unter 3 Feldern): DA 3 gilt nicht — genau EIN Anschluss in Feld 1, aeussere
  // Achse zuerst, bei Gleichstand der Wandanfang. Wand ab 3 Feldern: unveraendert (unten).
  if (nGrid < DECKENANSCHLUSS_DA3_AB_FELDERN) {
    const aussen = (k) => Math.min(k, nGrid - 1 - k);
    const K = [...new Set(achsenK)].filter((k) => k >= 0 && k <= nGrid - 1)
      .sort((a, b) => aussen(a) - aussen(b) || a - b);
    return K.length ? [K[0]] : [];
  }
  const Z = [...new Set(achsenK)].sort((a, b) => a - b).filter((k) => k >= 1 && k <= nGrid - 2);
  if (!Z.length) return [];
  const R = DECKENANSCHLUSS_RANDFELD;
  // Randkandidaten je Ende, das AEUSSERSTE zuerst; ohne Achse in Feld 2–3 die naechste
  // zulaessige Achse (der Befund dazu entsteht in `deckenanschlussRand`).
  const links = Z.filter((k) => k + 1 <= R);
  const rechts = Z.filter((k) => nGrid - k <= R).reverse();
  if (!links.length) links.push(Z[0]);
  if (!rechts.length) rechts.push(Z[Z.length - 1]);
  // Rangfolge der Randpaare: wenigste Paare auf Nachbarachsen, dann kleinste Punktzahl, bei
  // Gleichstand die aeusserste Achse (links vor rechts). Hoechstens 2 x 2 Paare.
  const alle = [...new Set(alleAchsenK)].sort((a, b) => a - b);
  let best = null;
  for (const k0 of links) for (const k1 of rechts) {
    if (k0 > k1) continue;
    const kette = deckenanschlussKette(Z.filter((k) => k >= k0 && k <= k1), alle);
    if (!best || kette.kurz < best.kurz
        || (kette.kurz === best.kurz && kette.punkte.length < best.punkte.length)) best = kette;
  }
  return best.punkte;
}

/** Punkte zwischen erster und letzter Achse der Liste A (beide gesetzt) waehlen ([A-26]).
 *  Kante a→b zulaessig, wenn b − a ≤ 1125 mm oder b die NAECHSTE Achse nach a ist (Achsluecke,
 *  Meldung kommt getrennt). Gesucht wird lexikografisch (kurz, Punktzahl, Abweichung):
 *  `kurz` = Paare auf benachbarten Spannachsen (in `alle` keine Achse dazwischen, Fassung
 *  2026-12-09), `Abweichung` = Summe der Quadrate von (k·(n−1) − Sollage·(n−1)) — ganzzahlig,
 *  damit JS und Python bit-gleich entscheiden. Bei Gleichstand gewinnt der zuerst gefundene Weg
 *  (kleinere Vorgaengerachse). */
function deckenanschlussKette(A, alle = A) {
  const L = A.length;
  if (L === 1) return { punkte: [A[0]], kurz: 0 };
  const maxK = DECKENANSCHLUSS_MAX_MM / GRID;   // 1125 mm = exakt 9 Rasterfelder
  const k0 = A[0], S = A[L - 1] - A[0];
  const pos = A.map((k) => alle.indexOf(k));     // Platz jeder Kandidatachse unter allen Achsen
  const nachbar = (i, j) => pos[j] - pos[i] === 1;
  // Achsen echt zwischen den Randpunkten (Kandidaten und z. B. Achsen unter Durchbruechen)
  const F = pos[L - 1] - pos[0] - 1;
  const kante = (i, j) => j === i + 1 || A[j] - A[i] <= maxK;
  let best = null;
  for (let n = 2; n <= L; n++) {
    // Untergrenze der Nachbarpaare bei n Punkten: jedes Nicht-Nachbarpaar umschliesst eine
    // eigene Achse, die n−2 Zwischenpunkte belegen weitere — also hoechstens F−n+2
    // Nicht-Nachbarpaare. Waechst mit n — liegt sie ueber dem Besten, kommt nichts Besseres.
    if (best && (n - 1) - (F - n + 2) > best.kurz) break;
    const soll = (c) => k0 * (n - 1) + c * S;   // Sollage von Punkt c, mal (n−1)
    const dev = (j, c) => { const d = A[j] * (n - 1) - soll(c); return d * d; };
    // f[c][j]: bester Weg mit c+1 Punkten, der auf A[j] endet: [kurz, abw, vorgaenger]
    let f = Array(L).fill(null);
    f[0] = [0, dev(0, 0), -1];
    const wege = [f];
    for (let c = 1; c < n; c++) {
      const g = Array(L).fill(null);
      for (let j = 1; j < L; j++) {
        if (c === n - 1 && j !== L - 1) continue;   // der letzte Punkt ist der rechte Randpunkt
        for (let i = 0; i < j; i++) {
          if (!f[i] || !kante(i, j)) continue;
          const kurz = f[i][0] + (nachbar(i, j) ? 1 : 0);
          const abw = f[i][1] + dev(j, c);
          if (!g[j] || kurz < g[j][0] || (kurz === g[j][0] && abw < g[j][1])) g[j] = [kurz, abw, i];
        }
      }
      f = g;
      wege.push(f);
    }
    const ziel = f[L - 1];
    if (!ziel) continue;
    if (!best || ziel[0] < best.kurz) {
      const punkte = [];
      for (let c = n - 1, j = L - 1; c >= 0; c--) { punkte.push(A[j]); j = wege[c][j][2]; }
      best = { punkte: punkte.reverse(), kurz: ziel[0] };
    }
  }
  return best;
}

/**
 * Randfeld-Befunde einer Deckenanschluss-Punktliste benennen ([A-26]/[A-27], DA 2/DA 3).
 * Reine Funktion fuer BEIDE Pfade (Verteilung und Override): je Wandende wird gemeldet, wenn
 * ein Punkt in Feld 1 liegt (`feld_1`) oder kein Punkt in Feld 2–3 steht (`fehlt_feld_2_3`,
 * dazu der dem Ende naechste Punkt ausserhalb von Feld 1 oder `null`). Die Punktliste wird
 * dadurch NICHT veraendert — nichts wird verschoben.
 * @param {number[]} [punkteK] Rasterindizes der Deckenanschlusspunkte
 * @param {number} [nGrid] Rasterbreite der Wand
 * @returns {Array<{ende:"links"|"rechts",grund:string,k:number|null,feld:number|null}>}
 */
export function deckenanschlussRand(punkteK = [], nGrid = 0) {
  // DA 3 gilt erst ab drei Feldern — die kurze Wand meldet `deckenanschlussKurzwand`.
  if (nGrid < DECKENANSCHLUSS_DA3_AB_FELDERN) return [];
  const P = [...new Set(punkteK)].sort((a, b) => a - b);
  const R = DECKENANSCHLUSS_RANDFELD;
  const befunde = [];
  for (const ende of ["links", "rechts"]) {
    const feld = (k) => (ende === "links" ? k + 1 : nGrid - k);
    for (const k of P) if (feld(k) === 1) befunde.push({ ende, grund: "feld_1", k, feld: 1 });
    if (!P.some((k) => feld(k) >= 2 && feld(k) <= R)) {
      const rest = P.filter((k) => feld(k) >= 2);
      const k = rest.length ? (ende === "links" ? rest[0] : rest[rest.length - 1]) : null;
      befunde.push({ ende, grund: "fehlt_feld_2_3", k, feld: k === null ? null : feld(k) });
    }
  }
  return befunde;
}

/**
 * Pruefhinweis der KURZEN Wand ([A-26], Fassung 2026-11-10): unter
 * DECKENANSCHLUSS_DA3_AB_FELDERN Feldern gilt DA 3 nicht, und es gibt genau EINEN Anschluss je
 * Wand in Feld 1. Reine Funktion fuer BEIDE Pfade (Verteilung und Override). Fuer Waende ab drei
 * Feldern immer leer. Der Eintrag ist bewusst SELBSTBESCHREIBEND (`regel`, `grund`, `text`),
 * damit ihn jede Oberflaeche (Modul 1, Geschossplan) generisch zeigen kann:
 *   `feld_1`           — genau ein Anschluss in Feld 1 (der Regelfall, zu pruefen),
 *   `keine_spannachse` — die Wand traegt keine Spannachse, also keinen Anschluss,
 *   `mehrere`          — ein Override setzt mehr als einen Anschluss (nichts wird entfernt).
 * Die Punktliste wird dadurch NICHT veraendert.
 * @param {number[]} [punkteK] Rasterindizes der Deckenanschlusspunkte
 * @param {number} [nGrid] Rasterbreite der Wand
 * @returns {Array<{regel:string,grund:string,laenge_grid:number,punkte:number[],text:string}>}
 */
export function deckenanschlussKurzwand(punkteK = [], nGrid = 0) {
  if (nGrid >= DECKENANSCHLUSS_DA3_AB_FELDERN) return [];
  const P = [...new Set(punkteK)].sort((a, b) => a - b);
  const wand = `Kurze Wand (${nGrid} Felder, ${nGrid * GRID} mm)`;
  let grund, text;
  if (!P.length) {
    grund = "keine_spannachse";
    text = `${wand}: keine Spannachse für den Deckenanschluss – Anschluss prüfen`;
  } else if (P.length === 1) {
    grund = "feld_1";
    text = `${wand}: ein Deckenanschluss je Wand in Feld 1 (Rasterachse ${P[0]}) – `
      + `DA 3 gilt erst ab 3 Feldern; Anschluss prüfen`;
  } else {
    grund = "mehrere";
    text = `${wand}: ${P.length} Deckenanschlüsse gesetzt (Rasterachsen ${P.join(", ")}) – `
      + `vorgesehen ist genau einer je Wand; Auswahl prüfen`;
  }
  return [{ regel: "A-26", grund, laenge_grid: nGrid, punkte: P, text }];
}

/**
 * Abstandsverletzungen einer Deckenanschluss-Punktliste benennen ([A-26]).
 * Reine Funktion: jedes Paar benachbarter Punkte, dessen Abstand DECKENANSCHLUSS_MAX_MM
 * ueberschreitet, wird als Luecke gemeldet — die Verteilung wird dadurch nicht veraendert.
 * @param {number[]} [punkteK] Rasterindizes der Deckenanschlusspunkte (aufsteigend)
 * @returns {Array<{von_k:number,bis_k:number,abstand_mm:number}>}
 */
export function deckenanschlussLuecken(punkteK = []) {
  const luecken = [];
  for (let i = 1; i < punkteK.length; i++) {
    const abstandMm = (punkteK[i] - punkteK[i - 1]) * GRID;
    if (abstandMm > DECKENANSCHLUSS_MAX_MM)
      luecken.push({ von_k: punkteK[i - 1], bis_k: punkteK[i], abstand_mm: abstandMm });
  }
  return luecken;
}

/**
 * Deckenanschluesse auf benachbarten Spannachsen benennen ([A-26], Fassung 2026-12-09).
 * Reine Funktion fuer BEIDE Pfade: jedes Paar aufeinanderfolgender Punkte, zwischen denen
 * keine weitere Spannachse der Wand liegt, wird gemeldet (mit dem Abstand in mm) — ein
 * mm-Grenzwert gilt nicht mehr (vorher 750 mm, zu streng). Gilt erst ab
 * DECKENANSCHLUSS_DA3_AB_FELDERN Feldern (die kurze Wand hat ihren eigenen Hinweis). Die
 * Punktliste wird dadurch NICHT veraendert. Pruefhinweis in Modul 1, nicht auf dem Blatt.
 * @param {number[]} [punkteK] Rasterindizes der Deckenanschlusspunkte
 * @param {number} [nGrid] Rasterbreite der Wand
 * @param {number[]} [achsenK] Rasterindizes ALLER Spannachsen der Wand
 * @returns {Array<{von_k:number,bis_k:number,abstand_mm:number}>}
 */
export function deckenanschlussAbstand(punkteK = [], nGrid = 0, achsenK = []) {
  if (nGrid < DECKENANSCHLUSS_DA3_AB_FELDERN) return [];
  const P = [...new Set(punkteK)].sort((a, b) => a - b);
  const achsen = [...new Set(achsenK)];
  const out = [];
  for (let i = 1; i < P.length; i++) {
    if (achsen.some((k) => k > P[i - 1] && k < P[i])) continue;
    out.push({ von_k: P[i - 1], bis_k: P[i], abstand_mm: (P[i] - P[i - 1]) * GRID });
  }
  return out;
}

/**
 * Manuell gesetzte Deckenanschlusspunkte normalisieren und validieren ([A-27]).
 *
 * Zulaessig ist ausschliesslich der Rasterindex einer WIRKLICH VORHANDENEN Spannachse dieser
 * Wand — ein Anschlusspunkt liegt immer auf einer Spannachse. Ein unzulaessiger Wert wird NICHT
 * auf die naechste Achse geschoben: er wird benannt (`fehler`) und nicht angewandt ([P-9]) —
 * verschoben entstuende still ein anderer Punkt als der gesetzte. DOPPELTE Werte sind dagegen
 * kein Befund, sondern werden deterministisch zusammengefasst (wie bei `columns_grid`).
 *
 * `punkte === null` heisst „kein Override" (Verteilung nach [A-26]). Eine AUSDRUECKLICH leere
 * Liste ist dagegen die Aussage „diese Wand hat keinen Deckenanschluss" und faellt nicht auf die
 * Verteilung zurueck.
 * @param {number[]|null|undefined} arr
 * @param {number[]} achsenK Rasterindizes der vorhandenen Spannachsen
 * @param {number} nGrid Rasterbreite der Wand
 * @returns {{punkte:number[]|null,fehler:Array<{grund:string,wert:any}>}}
 */
export function normDeckenanschluss(arr, achsenK = [], nGrid = 0) {
  if (!Array.isArray(arr)) return { punkte: null, fehler: [] };
  const achsen = new Set(achsenK);
  const out = [], fehler = [];
  for (const raw of arr) {
    const k = Number(raw);
    if (!Number.isInteger(k)) { fehler.push({ grund: "nicht_ganzzahlig", wert: raw }); continue; }
    if (k < 0 || k >= nGrid) { fehler.push({ grund: "ausserhalb_wand", wert: raw }); continue; }
    if (!achsen.has(k)) { fehler.push({ grund: "keine_spannachse", wert: raw }); continue; }
    out.push(k);
  }
  return { punkte: [...new Set(out)].sort((a, b) => a - b), fehler };
}

/** @returns {Set<number>} absolute Rasterpositionen der inneren Fugen (ohne Segmentenden). */
function segJoints(startGrid, tiling) {
  const js = new Set(); let c = startGrid;
  for (let i = 0; i < tiling.length - 1; i++) { c += tiling[i]; js.add(c); }
  return js;
}

/** i3-maximale Lagen-Varianten fuer Breite n (Raster). i2 immer nur an den Enden. */
function candidates(n) {
  if (n < 2) return [[]];
  const r = n % 3;
  if (r === 2) { const f = Array((n - 2) / 3).fill(3); return [[2, ...f], [...f, 2]]; }
  if (r === 1) { const f = Array((n - 4) / 3).fill(3); return [[2, 2, ...f], [...f, 2, 2]]; }
  const m = n / 3;
  if (m === 1) return [[3]];
  const f = Array(m - 2).fill(3);
  return [Array(m).fill(3), [2, 2, ...f, 2], [2, ...f, 2, 2]];
}

/** Vergleich (notConflict, i3count, dist): >0 wenn a strikt groesser. */
function keyCmp(a, b) {
  if (a[0] !== b[0]) return (a[0] ? 1 : 0) - (b[0] ? 1 : 0);
  if (a[1] !== b[1]) return a[1] - b[1];
  return a[2] - b[2];
}

/** Waehlt unter den i3-maximalen Varianten die, die der Lage darunter ausweicht. */
function pickTiling(startGrid, n, prev) {
  let best = null;
  for (const comp of candidates(n)) {
    const js = segJoints(startGrid, comp);
    const conflict = [...js].some(j => prev.has(j));
    const i3 = comp.filter(b => b === 3).length;
    let dist = 99;
    if (js.size && prev.size) dist = Math.min(...[...js].flatMap(j => [...prev].map(f => Math.abs(j - f))));
    const key = [!conflict, i3, dist];
    if (best === null || keyCmp(key, best.key) > 0) best = { key, comp };
  }
  return best.comp;
}

/** Hoechstzahl der Suchschritte in `legeVerband` (Schutz gegen exponentielle Faelle). */
const LEGE_SCHRITTE = 5000;

/**
 * [G-5] Legt mehrere Lagen so, dass ueber ALLE Lagen keine Kreuzfuge entsteht.
 *
 * `pickTiling` schaut nur nach unten; die unterste Lage hat keinen Bezug und nimmt bei
 * Gleichstand die erste Variante — die Lage darueber kann dann ohne Ausweg kreuzen.
 * Hier wird deshalb deterministisch zurueckverfolgt: je Lage werden nur kreuzfugenfreie
 * Varianten versucht, in GENAU der Vorzugsreihenfolge von `pickTiling` (i3-Zahl, Abstand,
 * dann Kandidatenreihenfolge). Der erste Pfad ist damit die bisherige Gierwahl — wo sie
 * kreuzfugenfrei ist, bleibt das Ergebnis bit-gleich. Gibt es keine kreuzfugenfreie
 * Kombination, bleibt es bei der Gierwahl samt Meldung (`versatz_violations`).
 * @param {Array<Array<[number,number]>>} cutsJeLage je Lage die zusammenhaengenden Abschnitte
 * @returns {Array<Array<number[]>>} je Lage je Abschnitt die Steinfolge
 */
function legeVerband(cutsJeLage) { return legeVerbandErg(cutsJeLage).verband; }

/**
 * [G-21] Fugen an den Stellen, an denen zwei Abschnitte einer Lage AUFEINANDERSTOSSEN. Das gibt es
 * nur beim Brueckenstein eines T-Anschlusses (fester Abschnitt neben dem Rest der Lage); ohne
 * T-Anschluss liegen zwischen zwei Abschnitten immer Oeffnung, Stufe oder Aussparung — die Menge
 * ist dann leer und alles bleibt bit-gleich.
 * @param {Array<[number,number]>} cuts aufsteigend
 * @returns {Set<number>}
 */
function randFugen(cuts) {
  const js = new Set();
  for (let i = 0; i + 1 < cuts.length; i++) if (cuts[i][1] === cuts[i + 1][0]) js.add(cuts[i][1]);
  return js;
}

/** Wie `legeVerband`, meldet zusaetzlich, ob der Verband kreuzfugenfrei gelegt werden konnte. */
function legeVerbandErg(cutsJeLage) {
  const L = cutsJeLage.length;
  const fugen = (cuts, comps) => {
    const js = randFugen(cuts);
    cuts.forEach(([s], i) => { for (const j of segJoints(s, comps[i])) js.add(j); });
    return js;
  };
  /** Kreuzfugenfreie Varianten je Abschnitt, geordnet wie `pickTiling` sie bevorzugt. */
  const varianten = (s, n, prev) => {
    const out = [], gesehen = new Set();
    for (const comp of candidates(n)) {
      const k = comp.join(",");
      if (gesehen.has(k)) continue;
      gesehen.add(k);
      const js = segJoints(s, comp);
      if ([...js].some(j => prev.has(j))) continue;
      const i3 = comp.filter(b => b === 3).length;
      let dist = 99;
      if (js.size && prev.size) dist = Math.min(...[...js].flatMap(j => [...prev].map(f => Math.abs(j - f))));
      out.push({ comp, i3, dist });
    }
    // stabil: bei Gleichstand gilt die Kandidatenreihenfolge (wie das strikte `>` in pickTiling)
    out.sort((a, b) => (b.i3 - a.i3) || (b.dist - a.dist));
    return out.map(v => v.comp);
  };
  const sackgasse = new Set();
  const loesung = new Array(L);
  let schritte = 0;
  const suche = (li, prev) => {
    // Feste Schrittgrenze statt Laufzeitgrenze: deterministisch und in beiden Cores gleich.
    if (++schritte > LEGE_SCHRITTE) return false;
    if (li === L) return true;
    const memo = li + "|" + [...prev].sort((a, b) => a - b).join(",");
    if (sackgasse.has(memo)) return false;
    const cuts = cutsJeLage[li];
    // [G-21] Feste Fugen neben einem Brueckenstein duerfen der Lage darunter nicht fluchten.
    const rand = randFugen(cuts);
    const randFrei = ![...rand].some(j => prev.has(j));
    const je = cuts.map(([s, e]) => varianten(s, e - s, prev));
    if (randFrei && je.every(v => v.length)) {
      // Kombinationen lexikographisch in Vorzugsreihenfolge (erster Abschnitt aussen)
      const idx = new Array(cuts.length).fill(0);
      for (;;) {
        const comps = idx.map((k, i) => je[i][k]);
        if (suche(li + 1, fugen(cuts, comps))) { loesung[li] = comps; return true; }
        if (schritte > LEGE_SCHRITTE) return false;   // abgebrochen ist keine Sackgasse
        let i = cuts.length - 1;
        while (i >= 0 && idx[i] === je[i].length - 1) { idx[i] = 0; i--; }
        if (i < 0) break;
        idx[i]++;
      }
    }
    sackgasse.add(memo);
    return false;
  };
  if (suche(0, new Set())) return { verband: loesung, kreuzfugenfrei: true };
  // Keine kreuzfugenfreie Kombination (oder Schrittgrenze erreicht): bisherige Gierwahl, die
  // Kreuzfugen werden gemeldet.
  const gier = []; let prev = new Set();
  for (const cuts of cutsJeLage) {
    const comps = cuts.map(([s, e]) => pickTiling(s, e - s, prev));
    gier.push(comps);
    prev = fugen(cuts, comps);
  }
  return { verband: gier, kreuzfugenfrei: false };
}

function balancedFill(a, b, maxstep) {
  if (b <= a) return [a];
  const k = Math.ceil((b - a) / maxstep);
  const out = [];
  for (let i = 0; i <= k; i++) out.push(pyRound(a + (b - a) * i / k));
  return out;
}

/**
 * [V-3]/[V-11] Bezugslage der Grundachsen: die KOPFSTEINE der Wand (Fassung 29.10.2026,
 * Miro R01 SA 2 / Felix Bauroth).
 *
 * Kopfstein ist jeder Stein, ueber dessen Rasterzellen KEIN weiterer Stein liegt. Ohne Staffelung
 * und ohne Oeffnung bis zur Oberkante ist das genau die OBERSTE Lage — mit Ausgleichslage
 * ([G-13]) also diese, denn sie ist die oberste gebaute Lage unter dem oberen Anschluss. Mit
 * Staffelung ist es die lokale Oberkante; ein Stein, der an einer Stufe teilweise ueberbaut ist,
 * ist kein Kopfstein. Gelesen wird der REALE Verband ([G-11], nach dem Aussparen der
 * Verzahnungsbereiche); ein Verzahnungsfeld gilt in `occ` als belegt. Kopfsteine ueberlappen sich nie (ein Stein unter einem anderen waere
 * ueberbaut). Ergebnis: Rasterintervalle [a,b), aufsteigend nach a.
 */
function kopfsteine(courses, occ, L) {
  const out = [];
  for (const c of courses) for (const st of c.stones) {
    const a = st.x0 / GRID, b = st.x1 / GRID;
    let frei = true;
    for (let k = a; k < b && frei; k++)
      for (let r = c.lage + 1; r < L; r++) if (occ[r][k]) { frei = false; break; }
    if (frei) out.push([a, b]);
  }
  out.sort((p, q) => p[0] - q[0]);
  return out;
}

/**
 * [V-11] Stapelwand (Felix Bauroth, 29.10.2026): eine Wand NUR aus i2 (bzw. nur aus i3), deren
 * Steine direkt und OHNE Versatz uebereinander stehen. Geprueft am REALEN Verband ([G-11]): jede
 * Rasterzelle wird in allen Lagen von demselben Steinintervall belegt, und alle Steine haben
 * dieselbe Breite. Liefert 2 (i2-Stapel), 3 (i3-Stapel) oder 0 (kein Stapel).
 */
function stapelBreite(steinIv, N) {
  if (!steinIv.length) return 0;
  const w = steinIv[0][1] - steinIv[0][0];
  const zelle = new Array(N).fill(-1);
  for (const [a, b] of steinIv) {
    if (b - a !== w) return 0;
    for (let k = a; k < b; k++) {
      if (zelle[k] >= 0 && zelle[k] !== a) return 0;
      zelle[k] = a;
    }
  }
  return (w === 2 || w === 3) ? w : 0;
}

/**
 * [V-3]/[V-11] Grundachsen der Auto-Verteilung aus den KOPFSTEINEN (s. `kopfsteine`).
 *
 *   [V-3]  i3 `[a,a+3)`  -> `a+1` (Mitte = Feld 2 des Steins), an JEDER Stelle der Lage. Das gilt
 *          auch fuer den i3-Stapel: genau EINE Achse mittig (SA 3b; KKI 5 „nach aktuellem Stand
 *          nicht" zwei).
 *   [V-11] i2-Stapel -> BEIDE Kammern `a` und `a+1` (SA 3a, Issue #122).
 *   [V-11] sonst i2 als ERSTER Stein  -> `a+1`  (2. Rasterachse, nicht das aeussere Randfeld).
 *   [V-11] sonst i2 als LETZTER Stein -> `a`    (2. Rasterachse von rechts, s. o.).
 *   [V-11] i2 im Inneren -> KEINE Grundachse. Ein i2 hat keine Rastermitte (zwei Zellen);
 *          es wird keine erfunden — die Abdeckung uebernimmt danach [V-2].
 *
 * Ist ein einzelner i2 zugleich erster UND letzter Kopfstein, ohne dass die Wand ein i2-Stapel
 * ist, gilt die Anfangsregel: genau EINE Grundachse auf der 2. Rasterachse.
 */
function grundachsen(steine, N, stapel = 0) {
  const klemm = (k) => Math.max(0, Math.min(N - 1, k));
  const out = new Set();
  for (let i = 0; i < steine.length; i++) {
    const [a, b] = steine[i];
    if (b - a === 3) { out.add(klemm(a + 1)); continue; }
    if (b - a !== 2) continue;
    if (stapel === 2) { out.add(klemm(a)); out.add(klemm(a + 1)); continue; }
    if (i === 0) out.add(klemm(a + 1));
    else if (i === steine.length - 1) out.add(klemm(a));
  }
  return out;
}

// #136 Die Hoehe wird hier nicht mehr selbst geprueft, sondern ZERLEGT (`hoehenZerlegung`) — die
// Pruefung ist Teil der Zerlegung und wirft denselben Fehler wie zuvor. Die REIHENFOLGE der
// Gruende bleibt unveraendert (Laenge vor Hoehe vor Oeffnungen), und die Oeffnungen werden gegen
// die WIRKLICHE Lagenzahl gehalten — mit Ausgleichslage ist das eine Lage mehr.
function validateInputs(lengthMm, heightMm, openings, ausgleichAktiv = false) {
  if (!Number.isInteger(lengthMm) || lengthMm % GRID !== 0)
    throw new InvalidDimensionError(`Wandlaenge ${lengthMm} ist kein Vielfaches von ${GRID} mm`);
  if (lengthMm < 2 * GRID)
    throw new InvalidDimensionError(`Wandlaenge ${lengthMm} < Mindestmass ${2 * GRID} mm`);
  const Z = hoehenZerlegung(heightMm, ausgleichAktiv, COURSE);
  const N = lengthMm / GRID, L = Z.lagen;
  for (const op of openings) {
    if (op.g1 > N) throw new InvalidOpeningError(`Oeffnung ueber Wandlaenge (g1=${op.g1} > N=${N})`);
    if (op.l1 > L) throw new InvalidOpeningError(`Oeffnung ueber Wandhoehe (l1=${op.l1} > L=${L})`);
  }
  for (let i = 0; i < openings.length; i++)
    for (let j = i + 1; j < openings.length; j++) {
      const a = openings[i], b = openings[j];
      if (a.g0 < b.g1 && b.g0 < a.g1 && a.l0 < b.l1 && b.l0 < a.l1)
        throw new InvalidOpeningError(`Oeffnungen ueberlappen: #${i} und #${j}`);
    }
  return Z;
}

/**
 * Baut ein Wandelement.
 * @param {string} name
 * @param {number} lengthMm Vielfaches von 125, >=250
 * @param {number} heightMm Vielfaches von 200, >=200
 * @param {Opening[]} [openings]
 * @returns {object} Wandelement (siehe wandelement.schema.json)
 */
export const SEITEN_FUNKTIONEN = ["fassade", "innenausbau", "sicht", "installation"];
export const DEFAULT_SIDES = { vorne: { funktion: "fassade" }, hinten: { funktion: "innenausbau" } };
function normSides(s) {
  const f = (v, d) => (v && SEITEN_FUNKTIONEN.includes(v.funktion)) ? v.funktion : d;
  return { vorne: { funktion: f(s && s.vorne, "fassade") }, hinten: { funktion: f(s && s.hinten, "innenausbau") } };
}

export const DEFAULT_PRESTRESS = { max_span_grid: MAX_SPAN_GRID, force_kN: null, start_axis_grid: 0 };
function normPrestress(p) {
  const m = (p && Number.isInteger(p.max_span_grid) && p.max_span_grid >= 1) ? p.max_span_grid : MAX_SPAN_GRID;
  const fk = (p && p.force_kN != null) ? p.force_kN : null;
  // Gewindestangen-Standardlaengen ([Z-1]): der VORRATSSATZ der gewaehlten Katalogprodukte ist
  // die verbindliche Quelle.
  //
  // FEHLT das Feld ganz (Altstand/Altaufruf), gilt unveraendert der kompatible Fallback aus dem
  // Einzelwert `rod_mm` bzw. ROD — dann ist der Satz einelementig und die Kombination liefert
  // bit-genau das bisherige Ergebnis.
  //
  // Ist das Feld dagegen AUSDRUECKLICH gesetzt und leer, hat der Aufrufer die Auswahl bereits
  // ausgewertet und sagt: es ist keine Standardlaenge gewaehlt. Dann wird KEINE erfunden — weder
  // als `rod_mm` noch als reales Stueck. Der Zuschnitt bleibt sichtbar offen
  // (`zuschnitt_konflikte`: `keine_standardlaenge`), statt still 1100 mm zu behaupten.
  const rodExplizit = Array.isArray(p && p.rod_lengths_mm);
  let rodL = normLaengen(p && p.rod_lengths_mm);
  let rod;
  if (rodL.length) rod = rodL[0];
  else if (rodExplizit) rod = null;
  else { rod = (p && p.rod_mm != null && +p.rod_mm > 0) ? +p.rod_mm : ROD; rodL = [rod]; }
  const blech = (p && p.blech_mm != null && +p.blech_mm > 0) ? +p.blech_mm : BLECH;
  // Bodenblech-Standardlaengen ([A-10]): der VORRATSSATZ ist Core-Parameter. Fehlt das Feld,
  // gilt der deterministische Fallback mit der vollen Standardreihe 250…1250 mm — es wird
  // also nie eine Laenge geraten und nie aus `blech_mm` abgeleitet (das bleibt allein die
  // Modullaenge des Spannblechs oben). Ist das Feld AUSDRUECKLICH gesetzt und leer, hat der Aufrufer
  // die Auswahl bereits ausgewertet: dann wird keine Standardlaenge erfunden, die Zerlegung
  // meldet `keine_standardlaenge` und weist das Bodenblech als Sonderzuschnitt aus.
  // [A-10] (08.12.2026) Enthaelt eine gespeicherte Auswahl eine NICHT zulaessige Laenge
  // (Altbestand mit 1125/875 …), gilt fuer die Wand der GANZE zulaessige Satz
  // (`blechAuswahlVeraltet`) — nicht der Rest nach dem Filter. Das Wandelement traegt danach den
  // Satz und wird beim naechsten Speichern so gespeichert.
  const blechExplizit = Array.isArray(p && p.blech_lengths_mm);
  let blechL = blechExplizit ? normBlechLaengen(p.blech_lengths_mm) : BLECH_LAENGEN.slice();
  if (blechExplizit && blechAuswahlVeraltet(p.blech_lengths_mm)) blechL = BLECH_LAENGEN.slice();
  // Oberer Anschluss ([A-2], #92): DEFAULT ist die SPANNPLATTE. Fehlt das Feld oder traegt es
  // einen unbekannten Wert, gilt der beschlossene Standard — Spannblech oben bleibt waehlbar, muss
  // dafuer aber AUSGESPROCHEN werden. Ein gespeichertes "blech" wird hier nie umgeschrieben.
  const top = (p && (p.top_connection === "spannplatte" || p.top_connection === "blech")) ? p.top_connection : "spannplatte";
  // manuelle Spannachsen (Rasterindizes) – wenn gesetzt, exakt diese statt Auto-Verteilung
  let cg = Array.isArray(p && p.columns_grid) ? p.columns_grid.map(Number).filter(k => Number.isInteger(k) && k >= 0) : null;
  cg = (cg && cg.length) ? [...new Set(cg)].sort((a, b) => a - b) : null;
  // Startachse der Auto-Verteilung: 0 = 1. Rasterachse (Standard/Bestand), 1 = 2. Rasterachse
  const sa = (p && (p.start_axis_grid === 1 || p.start_axis_grid === "1")) ? 1 : 0;
  // Reststueck am oberen Wandabschluss ([Z-6]). `rod_rest_mm` ist das in Modul 1 als Reststueck
  // gewaehlte Katalogprodukt (genau eins); fehlt es, bleibt die Zerlegung wie bisher und der
  // Konflikt wird je Segment sichtbar gemeldet. `rod_overhang_mm` ist der Ueberstand fuer das
  // Spannwerkzeug: ueber einer Spannplatte ab Oberkante SPANNMUTTER (Plattendicke und
  // Mutterhoehe kommen als Katalogmasse dazu), unter einem Spannblech oben ab Wandoberkante.
  // Blechdicken ([A-1]): BAUTEILMASSE und damit ausschliesslich Katalogsache. Es gibt dafuer
  // KEINE Core-Konstante mehr (die frueheren 15 bzw. 10 mm in `BLECH_THICK` waren ein
  // hartkodiertes Produktmass an der falschen Stelle) und KEINEN Default. Beide Werte gehen in
  // keine Rechnung ein — die Oberkante Bodenblech IST die Steinunterkante ([A-19]) —, sie
  // werden allein AUSGEWIESEN. Fehlt oder widerspricht das Katalogmass, bleibt die Dicke `null`
  // und die Ausgaben benennen die Luecke, statt eine Zahl zu erfinden ([P-9]); Mengen,
  // Geometrie und Nachweis sind davon bit-genau unberuehrt. Dieselbe Bahn wie beim
  // Kopfzuschlag aus der Spannplattendicke ([Z-8]).
  const bd = (p && p.blech_dicke_mm != null && +p.blech_dicke_mm > 0) ? +p.blech_dicke_mm : null;
  const kbd = (p && p.kopfblech_dicke_mm != null && +p.kopfblech_dicke_mm > 0) ? +p.kopfblech_dicke_mm : null;
  const rr = (p && p.rod_rest_mm != null && +p.rod_rest_mm > 0) ? +p.rod_rest_mm : 0;
  const ue = (p && p.rod_overhang_mm != null && +p.rod_overhang_mm >= 0) ? +p.rod_overhang_mm : ROD_OVERHANG;
  const out = { max_span_grid: m, force_kN: fk, rod_mm: rod, rod_lengths_mm: rodL, blech_mm: blech,
           blech_lengths_mm: blechL,
           blech_dicke_mm: bd, kopfblech_dicke_mm: kbd,
           top_connection: top, columns_grid: cg, start_axis_grid: sa,
           rod_rest_mm: rr, rod_overhang_mm: ue };
  // Manuelle Zwischenspannpunkte ([A-17]) sind ein OVERRIDE: der Schluessel entsteht nur, wenn
  // er ausdruecklich gesetzt ist. Fehlt er, gilt die Auto-Ableitung ([A-15]) — und weil sie
  // nirgends gespeichert wird, entsteht im Wandelement AUCH KEIN Feld dafuer. `buildWall`
  // ersetzt die rohe Liste unten durch die validierte (dedupliziert, sortiert).
  if (Array.isArray(p && p.zwischenpunkte_mm)) out.zwischenpunkte_mm = p.zwischenpunkte_mm.slice();
  // Feste Reihe des Einlegeblechs (T133): nur wenn gesetzt; fehlt sie, gilt die Automatik ([A-15]).
  { const er = normEinlegeblechReihe(p && p.einlegeblech_reihe); if (er != null) out.einlegeblech_reihe = er; }
  // Manuell gesetzte Ausgleichspunkte ([A-24]) sind aus genau demselben Grund ein OVERRIDE: der
  // Schluessel entsteht nur, wenn er ausdruecklich gesetzt ist. Fehlt er, gilt die Verteilung
  // nach [A-20]…[A-23] — und weil die nirgends gespeichert wird, entsteht im Wandelement AUCH
  // KEIN Feld dafuer. `buildWall` ersetzt die rohe Liste unten durch die validierte.
  if (Array.isArray(p && p.ausgleich_override_mm)) out.ausgleich_override_mm = p.ausgleich_override_mm.slice();
  // Manuell gesetzte Deckenanschlusspunkte ([A-27]) sind aus genau demselben Grund ein OVERRIDE:
  // der Schluessel entsteht nur, wenn er ausdruecklich gesetzt ist. Fehlt er, gilt die Verteilung
  // nach [A-26] — und weil die nirgends gespeichert wird, entsteht im Wandelement AUCH KEIN Feld
  // dafuer. `buildWall` ersetzt die rohe Liste unten durch die validierte, sobald die Spannachsen
  // feststehen (vorher ist gar nicht entscheidbar, ob ein Index eine Achse ist).
  if (Array.isArray(p && p.deckenanschluss_grid)) out.deckenanschluss_grid = p.deckenanschluss_grid.slice();
  // Manuell gewaehlte Bodenblech-Aussparungen ([A-28], #138) sind eine kanonische
  // PLANUNGSEINGABE und stehen deshalb — wie der Vorratssatz der Bodenblechlaengen — im
  // Vorspannblock des Wandelements. Der Schluessel entsteht NUR, wenn er ausdruecklich gesetzt
  // ist: eine Wand ohne Aussparungen bekommt kein Feld, das es vorher nicht gab, und bleibt
  // strukturell und mengenmaessig bit-genau unveraendert. `buildWall` ersetzt die rohe Liste
  // unten durch die validierte (dedupliziert, sortiert).
  if (Array.isArray(p && p.base_plate_aussparungen_grid))
    out.base_plate_aussparungen_grid = p.base_plate_aussparungen_grid.slice();
  // Einbaulagen des Spannsystems ([Z-6]/#92) — beide ABGELEITETE Rechenwerte, die Modul 1 aus
  // den gewaehlten Katalogprodukten bildet (Praezedenz `rod_rest_mm`): der Fussoffset aus der
  // halben Kopplungsmutterhoehe, der Kopfzuschlag aus der Spannplattendicke.
  // KEIN Produktmass, keine Produkt-ID und kein Preis wandert dadurch ins Wandelement.
  //
  // Beide Felder sind OPTIONAL: fehlt eines oder ist es ungueltig, entsteht der Schluessel
  // gar nicht erst — der Bedarf ist dann bit-genau der bisherige. Ein fehlendes Katalogmass
  // wird NIE durch einen Altwert ersetzt; Modul 1 meldet die
  // Luecke sichtbar, statt sie zu fuellen.
  const fo = (p && p.rod_fuss_offset_mm != null && +p.rod_fuss_offset_mm > 0) ? +p.rod_fuss_offset_mm : 0;
  const kz = (p && p.rod_kopf_zuschlag_mm != null && +p.rod_kopf_zuschlag_mm > 0) ? +p.rod_kopf_zuschlag_mm : 0;
  if (fo > 0) out.rod_fuss_offset_mm = fo;
  if (kz > 0) out.rod_kopf_zuschlag_mm = kz;
  // Schluesselweite der Kopplungsmutter (#97) — das Werkzeugmass ueber die Schluesselflaechen und
  // damit die reale BREITE des Bauteils, von Modul 1 aus dem gewaehlten Katalogprodukt abgeleitet.
  // Sie geht in KEINE Rechnung ein: sie wird hier nur DURCHGEREICHT, damit die Ausgaben die
  // Mutter masstaeblich zeichnen koennen, ohne den Katalog zu lesen ([D-1]) — dieselbe reine
  // Ausweisungsbahn wie `blech_dicke_mm`/`kopfblech_dicke_mm` ([A-1]). Kein Produktmass darueber
  // hinaus, keine Produkt-ID und kein Preis wandert dadurch ins Wandelement.
  //
  // OPTIONAL: fehlt das Mass oder ist es ungueltig, entsteht der Schluessel gar nicht erst und
  // das Ergebnis ist bit-genau das bisherige. Eine Breite wird NIE erfunden ([P-9]).
  const sw = (p && p.kupplung_sw_mm != null && +p.kupplung_sw_mm > 0) ? +p.kupplung_sw_mm : 0;
  if (sw > 0) out.kupplung_sw_mm = sw;
  // Einbauhoehe und Schluesselweite der SPANNMUTTER (#97) — die realen Masse des Bauteils, das
  // oben auf der Spannplatte sitzt, von Modul 1 aus dem gewaehlten Katalogprodukt abgeleitet.
  // Die SCHLUESSELWEITE geht in keine Rechnung ein und wird nur DURCHGEREICHT, damit die
  // Ausgaben die Mutter masstaeblich zeichnen koennen, ohne den Katalog zu lesen ([D-1]).
  // Die HOEHE ist seit 07.12.2026 (Felix Bauroth) zusaetzlich ein RECHENWERT: ueber einer
  // Spannplatte geht sie in den Stangenbedarf ein, weil der Ueberstand ab Oberkante
  // Spannmutter zaehlt (`kombiniereSegment`, `mutterZuschlag` in `buildWall`). Kein Produktmass
  // darueber hinaus, keine Produkt-ID und kein Preis wandert dadurch ins Wandelement.
  //
  // Beide OPTIONAL und voneinander UNABHAENGIG: fehlt eines oder ist es ungueltig, entsteht
  // genau dieser Schluessel gar nicht erst und das Ergebnis ist bit-genau das bisherige. Ein
  // Mass wird NIE erfunden ([P-9]).
  const smH = (p && p.spannmutter_h_mm != null && +p.spannmutter_h_mm > 0) ? +p.spannmutter_h_mm : 0;
  if (smH > 0) out.spannmutter_h_mm = smH;
  const smSw = (p && p.spannmutter_sw_mm != null && +p.spannmutter_sw_mm > 0) ? +p.spannmutter_sw_mm : 0;
  if (smSw > 0) out.spannmutter_sw_mm = smSw;
  // BREITE der Spannplatte (#97) — das reale Bauteilmass der Auflagerflaeche entlang der Wand,
  // von Modul 1 aus dem gewaehlten Katalogprodukt (`breite_mm`) abgeleitet. Sie geht in KEINE
  // Rechnung ein und wird hier nur DURCHGEREICHT, damit die Ausgaben die Platte masstaeblich
  // zeichnen koennen, ohne den Katalog zu lesen ([D-1]) — dieselbe reine Ausweisungsbahn wie
  // `kupplung_sw_mm`, die Spannmuttermasse und die Blechdicken ([A-1]). Kein Produktmass darueber
  // hinaus, keine Produkt-ID und kein Preis wandert dadurch ins Wandelement.
  //
  // NICHT zu verwechseln mit `rod_kopf_zuschlag_mm`: das ist die DICKE derselben Platte und ein
  // echter Rechenwert (er geht unten in den Bedarf ein, s. `kopfZuschlag`). Die Breite tut das
  // ausdruecklich nicht — deshalb haengt sie auch NICHT am oberen Anschluss: Spannplatten treten
  // nach `ankerUnten`/`ankerOben` auch an Bruestung und Sturz auf, also unabhaengig davon, ob
  // oben eine Platte oder ein Spannblech oben sitzt.
  //
  // OPTIONAL: fehlt das Mass oder ist es ungueltig, entsteht der Schluessel gar nicht erst und
  // das Ergebnis ist bit-genau das bisherige. Eine Breite wird NIE erfunden ([P-9]).
  const spB = (p && p.spannplatte_b_mm != null && +p.spannplatte_b_mm > 0) ? +p.spannplatte_b_mm : 0;
  if (spB > 0) out.spannplatte_b_mm = spB;
  // Einbauhoehe und Schluesselweite der MUTTER DES EINLEGEBLECHS ([A-16]) und Schluesselweite
  // der SECHSKANTSCHRAUBE FUSS ([A-19]) (#97) — die realen Masse beider Bauteile, von Modul 1
  // aus den gewaehlten Katalogprodukten abgeleitet. Auch sie gehen in KEINE Rechnung ein und
  // werden hier nur DURCHGEREICHT, damit die Ausgaben beide Teile masstaeblich zeichnen
  // koennen, ohne den Katalog zu lesen ([D-1]) — dieselbe reine Ausweisungsbahn wie die
  // uebrigen Schluesselweiten und die Blechdicken ([A-1]). Kein Produktmass darueber hinaus,
  // keine Produkt-ID und kein Preis wandert dadurch ins Wandelement.
  //
  // Eine KOPFHOEHE der Schraube gibt es hier bewusst NICHT: sie ist ein festes Normmass der
  // Zeichnung (`SPANN_MM.kopf_h_mm`, DIN 933 M10, seit 2026-10-07) und kein Wandelementfeld.
  //
  // Alle drei OPTIONAL und voneinander UNABHAENGIG: fehlt eines oder ist es ungueltig, entsteht
  // genau dieser Schluessel gar nicht erst und das Ergebnis ist bit-genau das bisherige.
  const zpH = (p && p.zp_mutter_h_mm != null && +p.zp_mutter_h_mm > 0) ? +p.zp_mutter_h_mm : 0;
  if (zpH > 0) out.zp_mutter_h_mm = zpH;
  const zpSw = (p && p.zp_mutter_sw_mm != null && +p.zp_mutter_sw_mm > 0) ? +p.zp_mutter_sw_mm : 0;
  if (zpSw > 0) out.zp_mutter_sw_mm = zpSw;
  const skSw = (p && p.senkkopf_sw_mm != null && +p.senkkopf_sw_mm > 0) ? +p.senkkopf_sw_mm : 0;
  if (skSw > 0) out.senkkopf_sw_mm = skSw;
  // Schaftdurchmesser derselben Schraube (2026-10-07, [D-4]) — Nenndurchmesser des Gewindes,
  // dieselbe reine Ausweisungsbahn, OPTIONAL und unabhaengig.
  const skD = (p && p.senkkopf_d_mm != null && +p.senkkopf_d_mm > 0) ? +p.senkkopf_d_mm : 0;
  if (skD > 0) out.senkkopf_d_mm = skD;
  // BREITE des EINLEGEBLECHS in Wandrichtung ([A-14]) — das reale Bauteilmass, von Modul 1 aus
  // dem gewaehlten Katalogprodukt (`breite_mm` der Rolle „Einlegeblech") abgeleitet. Es geht in
  // KEINE Rechnung ein und wird hier nur DURCHGEREICHT, damit die Ausgaben das Blech
  // masstaeblich zeichnen koennen, ohne den Katalog zu lesen ([D-1]) — dieselbe reine
  // Ausweisungsbahn wie die Spannplattenbreite. OPTIONAL: fehlt das Mass oder ist es ungueltig,
  // entsteht der Schluessel gar nicht erst und das Ergebnis ist bit-genau das bisherige ([P-9]).
  const ebB = (p && p.einlegeblech_b_mm != null && +p.einlegeblech_b_mm > 0) ? +p.einlegeblech_b_mm : 0;
  if (ebB > 0) out.einlegeblech_b_mm = ebB;
  return out;
}

// #136 Eingangsnormalisierung, kein Kantenleser: die Stufenhoehe wird — genau wie x0/x1 auf das
// GRID — auf das Lagenraster gebracht. Welche Lage damit gemeint ist und wo deren Oberkante
// liegt, entscheidet danach allein die kanonische Kantenliste in `buildWall`.
//
// #136 `maxHoeheMm` ist die REGULAERE Wandhoehe (n x COURSE), nicht die Zielhoehe: eine
// Staffelung bleibt im 200-mm-Raster und erzeugt NIE eine zweite Ausgleichslage. Ohne
// Ausgleichslage sind beide Masse identisch und die Normalisierung bit-genau die bisherige.
function normSteps(steps, lengthMm, maxHoeheMm) {
  const out = [];
  for (const s of (steps || [])) {
    const x0 = Math.max(0, pyRound((s.x0_mm || 0) / GRID) * GRID);
    const x1 = Math.min(lengthMm, pyRound((s.x1_mm || 0) / GRID) * GRID);
    const h = Math.max(0, Math.min(maxHoeheMm, pyRound((s.height_mm || 0) / COURSE) * COURSE));
    if (x1 > x0) out.push({ x0_mm: x0, x1_mm: x1, height_mm: h });
  }
  return out;
}

// ---------- Verzahnungsbereich ([G-10]/[G-11]/[G-12]) ----------
// Ein Verzahnungsbereich ist ein Laengsabschnitt [g0, g1) der Wand, in dem alternierend in jeder
// zweiten Lage die Steine fehlen — Zweck ist das konstruktive Ineinandergreifen rechtwinklig
// kreuzender Einzelwaende. Die Startparitaet (0 = unterste Lage ausgespart, 1 = erst die zweite
// Lage ausgespart) ist frei waehlbar und bleibt ueber alle Lagen identisch.
// [G-11] (Fassung 06.11.2026) Die Spannachsen werden aus dem REAL gelegten Verband verteilt
// (nach der Aussparung), damit [V-2] fuer genau die Steine gilt, die gebaut werden. Segmente und
// Stangenstuecke einer Achse entstehen aus der Rasterbelegung, in der das Verzahnungsfeld als
// belegt gilt — sie haengen nicht an der Verzahnung.

/**
 * Normalisiert und validiert Verzahnungsbereiche.
 * @param {Array|null} arr rohe interlocks
 * @param {number} N Wandlaenge in Rastern
 * @param {Array<{g0:number,g1:number}>} openings Oeffnungen (zur Ueberlappungspruefung)
 * @returns {{interlocks:Array<{g0:number,g1:number,start_parity:number}>,fehler:Array<{grund:string,bereich:object}>}}
 */
export function normInterlocks(arr, N, openings = []) {
  if (!Array.isArray(arr) || !arr.length) return { interlocks: [], fehler: [] };
  const out = [], fehler = [];
  for (const raw of arr) {
    const g0 = Number(raw.g0), g1 = Number(raw.g1);
    const sp = Number(raw.start_parity);
    const bereich = { g0: raw.g0, g1: raw.g1, start_parity: raw.start_parity };
    // Ganzzahlig, gueltiges Intervall, innerhalb der Wand
    if (!Number.isInteger(g0) || !Number.isInteger(g1)) {
      fehler.push({ grund: "nicht_ganzzahlig", bereich }); continue;
    }
    if (g1 <= g0) {
      fehler.push({ grund: "leeres_intervall", bereich }); continue;
    }
    if (g0 < 0 || g1 > N) {
      fehler.push({ grund: "ausserhalb_wand", bereich }); continue;
    }
    if (sp !== 0 && sp !== 1) {
      fehler.push({ grund: "ungueltige_paritaet", bereich }); continue;
    }
    // Ueberlappung mit Oeffnungen
    let overlap = false;
    for (const op of openings) {
      if (g0 < op.g1 && op.g0 < g1) { overlap = true; break; }
    }
    if (overlap) {
      fehler.push({ grund: "ueberlappt_oeffnung", bereich }); continue;
    }
    out.push({ g0, g1, start_parity: sp });
  }
  // Sortieren nach g0
  out.sort((a, b) => a.g0 - b.g0);
  // Ueberlappung untereinander pruefen
  for (let i = 0; i < out.length - 1; i++) {
    if (out[i].g1 > out[i + 1].g0) {
      fehler.push({ grund: "ueberlappt_verzahnung", bereich: out[i + 1] });
      out.splice(i + 1, 1); i--;
    }
  }
  return { interlocks: out, fehler };
}

// ---------- T-Anschluss: Brueckenstein ueber dem Verzahnungsfeld ([G-21]) ----------
// Liegt ein Verzahnungsbereich der Breite 1 (Feld F) NICHT am Wandende, ist die Wand die
// DURCHLAUFENDE Wand eines T-Anschlusses. In den Luecken-Lagen sitzt in F der Stein P der
// Partnerwand; seine Kanten sind senkrechte Fugen. Laegen die Stossfugen der vollen Lagen ebenfalls
// an einer Kante von F, liefe dort eine Fuge durch ALLE Lagen — ein stumpfer Stoss statt einer
// Verzahnung (Felix Bauroth, 02.12.2026). Darum ueberbrueckt in jeder vollen Lage ein Stein F:
//   * Normalfall MITTIG: i3 ueber F-1, F, F+1 (keine Stossfuge an einer Kante von F);
//   * Ausweichfall WECHSELSEITIG: der Brueckenstein (i3, sonst i2) liegt von voller Lage zu
//     voller Lage abwechselnd links bzw. rechts ueber F, F liegt an seinem Ende — seine Fuge
//     steht dann ueber der Fuge neben P (Pruefhinweis).
// Eine Variante GEHT AUF, wenn neben jedem Brueckenstein keine verbotene Restbreite ([G-6],
// FORBIDDEN_N) bleibt; bevorzugt wird die, mit der der ganze Verband kreuzfugenfrei liegt ([G-5]).
// Daraus folgt bei einem Abstand d (Raster zwischen F und dem nahen Wandende): mittig laesst
// d - 1 Raster Rest, verboten bei d = 2 und d = 5 -> wechselseitig. Bleibt schon in den
// Luecken-Lagen neben P eine verbotene Restbreite (d = 1, d = 4) oder geht keine Variante auf
// (z. B. Oeffnung direkt neben F), ist das ein FEHLER (validation.t_anschluss_fehler).
// Eine Ecke (Bereich am Wandende), breitere Bereiche und die abzweigende Wand sind nicht betroffen.

/** Varianten in Vorzugsreihenfolge: mittig, dann wechselseitig i3, i2, gemischt. */
const T_VARIANTEN = Object.freeze([
  { variante: "mittig", links: 3, rechts: 3 },
  ...[[3, 3], [2, 2], [3, 2], [2, 3]].flatMap(([a, b]) => ["links", "rechts"].map(z =>
    ({ variante: "wechselseitig", links: a, rechts: b, zuerst: z }))),
]);
/** Hoechstzahl gepruefter Kombinationen bzw. Verbandslaeufe (Schutz bei vielen T-Anschluessen). */
const T_KOMBI_MAX = 4096;
const T_VERBAND_MAX = 16;

/** Ist der Bereich der T-Anschluss einer durchlaufenden Wand ([G-21])? */
export function istTAnschluss(il, N) {
  return !!il && il.g0 > 0 && il.g1 < N && il.g1 - il.g0 === 1;
}

/** Brueckenstein [b0, b1) der j-ten vollen Lage einer Variante. */
function tBruecke(il, v, j) {
  if (v.variante === "mittig") return [il.g0 - 1, il.g1 + 1];
  const seite = j % 2 === 0 ? v.zuerst : (v.zuerst === "links" ? "rechts" : "links");
  return seite === "links" ? [il.g1 - v.links, il.g1] : [il.g0, il.g0 + v.rechts];
}

/** Abschnitt einer Lage, der [a, b) ganz enthaelt (oder null). */
function abschnittMit(cuts, a, b) {
  for (const c of cuts) if (c[0] <= a && b <= c[1]) return c;
  return null;
}

/**
 * [G-21] Legt die Brueckensteine aller T-Anschluesse in die vollen Lagen und den Verband darum.
 * @param {Array<{g0:number,g1:number,start_parity:number}>} interlocks gueltige Bereiche
 * @param {Array<Array<[number,number]>>} cutsJeLage Abschnitte je Lage NACH dem Aussparen
 * @param {number} N Wandlaenge in Rastern
 * @returns {null|{cuts:Array<Array<[number,number]>>, verband:any, t_anschluss:any[], fehler:any[]}}
 *   null, wenn die Wand keinen T-Anschluss hat (dann bleibt alles wie bisher).
 */
function tAnschlussVerband(interlocks, cutsJeLage, N) {
  const T = interlocks.filter(il => istTAnschluss(il, N));
  if (!T.length) return null;
  const L = cutsJeLage.length;
  const fehler = [], aktiv = [];
  for (const il of T) {
    const voll = [], luecke = [];
    for (let li = 0; li < L; li++) {
      if (li % 2 === il.start_parity) {
        // Luecken-Lage: neben P darf keine verbotene Restbreite bleiben ([G-6]).
        for (const [s, e] of cutsJeLage[li]) {
          if ((e === il.g0 || s === il.g1) && FORBIDDEN_N.has(e - s))
            luecke.push({ lage: li, start_grid: s, breite_grid: e - s });
        }
      } else if (abschnittMit(cutsJeLage[li], il.g0, il.g1)) voll.push(li);
    }
    const kopf = { g0: il.g0, g1: il.g1, start_parity: il.start_parity };
    if (luecke.length) { fehler.push({ ...kopf, grund: "luecke_restbreite", segmente: luecke }); continue; }
    if (!voll.length) continue;
    // Lokal: passt der Brueckenstein in jeder vollen Lage, ohne eine verbotene Restbreite?
    const passend = T_VARIANTEN.filter(v => voll.every((li, j) => {
      const [b0, b1] = tBruecke(il, v, j);
      const c = abschnittMit(cutsJeLage[li], il.g0, il.g1);
      return c[0] <= b0 && b1 <= c[1] && !FORBIDDEN_N.has(b0 - c[0]) && !FORBIDDEN_N.has(c[1] - b1);
    }));
    if (!passend.length) {
      const c = abschnittMit(cutsJeLage[voll[0]], il.g0, il.g1);
      fehler.push({ ...kopf, grund: "kein_brueckenstein", lage: voll[0],
        abstand_links: il.g0 - c[0], abstand_rechts: c[1] - il.g1 });
      continue;
    }
    aktiv.push({ il, voll, passend });
  }
  /** Abschnitte mit allen Brueckensteinen einer Kombination, oder null, wenn sie nicht aufgeht. */
  const baue = (wahl) => {
    const cuts = cutsJeLage.map(c => c.map(x => [x[0], x[1]]));
    const fest = cutsJeLage.map(() => new Set());
    for (let i = 0; i < aktiv.length; i++) {
      const a = aktiv[i], v = a.passend[wahl[i]];
      for (let j = 0; j < a.voll.length; j++) {
        const li = a.voll[j];
        const [b0, b1] = tBruecke(a.il, v, j);
        const c = cuts[li].find(x => !fest[li].has(x[0]) && x[0] <= b0 && b1 <= x[1]);
        if (!c) return null;
        const neu = [];
        for (const x of cuts[li]) {
          if (x !== c) { neu.push(x); continue; }
          if (b0 > x[0]) neu.push([x[0], b0]);
          neu.push([b0, b1]);
          if (x[1] > b1) neu.push([b1, x[1]]);
        }
        cuts[li] = neu;
        fest[li].add(b0);
      }
    }
    for (let li = 0; li < L; li++) {
      if (!fest[li].size) continue;
      for (let k = 0; k < cuts[li].length; k++) {
        const [s, e] = cuts[li][k];
        if (fest[li].has(s)) continue;
        const nachbar = (k > 0 && cuts[li][k - 1][1] === s) || (k + 1 < cuts[li].length && cuts[li][k + 1][0] === e);
        if (nachbar && FORBIDDEN_N.has(e - s)) return null;
      }
    }
    return cuts;
  };
  let wahlOk = null, cutsOk = null, erg = null, erste = null;
  if (aktiv.length) {
    const wahl = new Array(aktiv.length).fill(0);
    let kombis = 0, laeufe = 0;
    for (;;) {
      if (++kombis > T_KOMBI_MAX) break;
      const cuts = baue(wahl);
      if (cuts) {
        const r = legeVerbandErg(cuts);
        if (!erste) erste = { wahl: wahl.slice(), cuts, r };
        if (r.kreuzfugenfrei) { wahlOk = wahl.slice(); cutsOk = cuts; erg = r; break; }
        if (++laeufe >= T_VERBAND_MAX) break;
      }
      let i = aktiv.length - 1;
      while (i >= 0 && wahl[i] === aktiv[i].passend.length - 1) { wahl[i] = 0; i--; }
      if (i < 0) break;
      wahl[i]++;
    }
    if (!wahlOk && erste) { wahlOk = erste.wahl; cutsOk = erste.cuts; erg = erste.r; }
  }
  const tAnschluss = [];
  if (wahlOk) {
    aktiv.forEach((a, i) => {
      const v = a.passend[wahlOk[i]];
      tAnschluss.push({ g0: a.il.g0, g1: a.il.g1, start_parity: a.il.start_parity,
        variante: v.variante,
        bruecken: a.voll.map((li, j) => { const [b0, b1] = tBruecke(a.il, v, j);
          return { lage: li, g0: b0, g1: b1, typ: b1 - b0 === 2 ? "i2" : "i3" }; }) });
    });
  } else {
    for (const a of aktiv) {
      const c = abschnittMit(cutsJeLage[a.voll[0]], a.il.g0, a.il.g1);
      fehler.push({ g0: a.il.g0, g1: a.il.g1, start_parity: a.il.start_parity, grund: "kein_brueckenstein",
        lage: a.voll[0], abstand_links: a.il.g0 - c[0], abstand_rechts: c[1] - a.il.g1 });
    }
  }
  fehler.sort((p, q) => p.g0 - q.g0);
  const cuts = cutsOk || cutsJeLage;
  return { cuts, verband: erg ? erg.verband : legeVerband(cuts), t_anschluss: tAnschluss, fehler };
}

/**
 * [V-15] Achsmenge mit den wenigsten Nachbarpaaren (zwei Achsen 125 mm nebeneinander) und
 * darunter der kleinsten Aenderung gegen die Ausgangsverteilung `G` (Set von Rasterindizes).
 * Dynamische Programmierung ueber die Rasterzellen; Zustand = Belegung der letzten drei Zellen
 * und Abstand zur letzten Achse. Nebenbedingungen: jeder Stein [a,b) aus `steinIv` gehalten
 * ([V-2]), Abstand benachbarter Achsen hoechstens `maxSpan` ([V-4]), jedes i3 aus `symI3`
 * symmetrisch ([V-12]/[V-16]; `nurMittig` = nur Feld 2), `fest(k)` = Achse muss bleiben.
 * Kosten: Achse aus G streichen 1 (Mitte eines i3 aus `symMitte`: 10), Achse setzen 1.
 * (Die pauschale Zusatzstrafe 5 fuer Achsen im Kantenfeld eines oben offenen Durchbruchs,
 * [A-34]/K4 vom 11.12.2026, ist seit 12.12.2026 ersetzt durch [V-17]: verlegt wird nur noch, wenn
 * sonst die 1125 mm zwischen den Deckenanschluessen ueber den Durchbruch reissen.)
 * Gleichstand: es gewinnt die zuerst gefundene Belegung (Zustaende aufsteigend, erst „frei",
 * dann „Achse") — JS und Python-Orakel bit-gleich. Ohne Loesung bleibt G (nie der Fall, weil G
 * selbst alle Bedingungen erfuellt).
 */
function achsenOhneNachbarn(G, N, maxSpan, steinIv, symI3, nurMittig, fest, symMitte) {
  const NONE = maxSpan + 1, FAR = maxSpan + 2, E = maxSpan + 3;   // Abstand 0..maxSpan, NONE, FAR
  const endeBei = Array.from({ length: N }, () => []);
  for (const [a, b] of steinIv) if (b - 1 >= 0 && b - 1 < N) endeBei[b - 1].push(a);
  const symBei = Array.from({ length: N }, () => []);
  for (const a of symI3) if (a + 2 < N) symBei[a + 2].push(a);
  const INF = [Infinity, Infinity];
  let dp = new Array(8 * E).fill(null);   // [paare, kosten]
  dp[0 * E + NONE] = [0, 0];
  const zurueck = [];
  for (let k = 0; k < N; k++) {
    const nd = new Array(8 * E).fill(null), bp = new Array(8 * E).fill(-1);
    for (let z = 0; z < 8 * E; z++) {
      const v = dp[z]; if (!v) continue;
      const b = Math.floor(z / E), e = z % E;
      for (const x of [0, 1]) {
        if (fest(k) && !x) continue;
        let ne, paar = 0;
        if (x) {
          if (e === FAR || (e !== NONE && e + 1 > maxSpan)) continue;
          if (e === 0) paar = 1;
          ne = 0;
        } else ne = (e === NONE) ? NONE : (e === FAR || e + 1 > maxSpan) ? FAR : e + 1;
        const nb = ((b << 1) | x) & 7;
        let ok = true;
        for (const a of endeBei[k]) if (ne === NONE || ne === FAR || ne > k - a) { ok = false; break; }
        if (!ok) continue;
        for (const a of symBei[k]) {
          const xa = (nb >> 2) & 1, xm = (nb >> 1) & 1, xc = nb & 1;
          if (xa !== xc || (!xa && !xm) || (nurMittig.has(a) && xa)) { ok = false; break; }
        }
        if (!ok) continue;
        const inG = G.has(k);
        const kosten = v[1] + (x === (inG ? 1 : 0) ? 0 : (x ? 1 : (symMitte.has(k) ? 10 : 1)));
        const w = [v[0] + paar, kosten], nz = nb * E + ne;
        const alt = nd[nz] || INF;
        if (w[0] < alt[0] || (w[0] === alt[0] && w[1] < alt[1])) { nd[nz] = w; bp[nz] = z * 2 + x; }
      }
    }
    zurueck.push(bp);
    dp = nd;
  }
  let best = -1;
  for (let z = 0; z < 8 * E; z++) {
    const v = dp[z]; if (!v) continue;
    if (best < 0 || v[0] < dp[best][0] || (v[0] === dp[best][0] && v[1] < dp[best][1])) best = z;
  }
  if (best < 0) return G;
  const out = new Set();
  for (let k = N - 1, z = best; k >= 0; k--) {
    const t = zurueck[k][z];
    if (t & 1) out.add(k);
    z = t >> 1;
  }
  return out;
}

/**
 * @param {boolean} [ausgleichslageAktiv] #136 Aktivierungs-Flag der oberen Ausgleichslage.
 *        OPTIONAL und abwaertskompatibel: fehlt es (oder ist es nicht ausdruecklich `true`),
 *        gilt unveraendert das bisherige Verhalten — nur Vielfache von COURSE sind zulaessig.
 * @param {{i2?:number[],i3?:number[]}|null} [ausgleichHoehenMm] #136 Steinhoehen, die der
 *        zugeordnete Katalog fuer die Ausgleichslage fuehrt ([G-16]) — NUR MASSE, keine
 *        Produkte. OPTIONAL: ohne Angabe passt keine Hoehe und die Kimmsteine sind
 *        Sonderzuschnitte ([G-17]). Auf Geometrie, Verband und Mengen hat das KEINEN Einfluss.
 */
export function buildWall(name, lengthMm, heightMm, openings = [], sides = null, prestress = null, steps = [], interlocks = null, ausgleichslageAktiv = false, ausgleichHoehenMm = null) {
  const PS = normPrestress(prestress);
  const maxSpan = PS.max_span_grid;
  const ROD_ = PS.rod_mm;
  const TOP = PS.top_connection;   // 'blech' (Spannblech oben) | 'spannplatte'
  // #136 Nur ein AUSDRUECKLICHES `true` aktiviert die Ausgleichslage. Alles andere (fehlend,
  // null, "false") ist der Altstand und wird nie als Aktivierung gedeutet.
  const AUSGLEICH = ausgleichslageAktiv === true;
  const Z = validateInputs(lengthMm, heightMm, openings, AUSGLEICH);
  const N = lengthMm / GRID, L = Z.lagen;
  // #136 Die KANONISCHE Lagengeometrie: je Lage Unterkante, Oberkante und Hoehe in mm. Ab hier
  // wird keine Lagenkante mehr aus `Lagenindex x COURSE` gerechnet, sondern aus KANTEN gelesen.
  // #136 Die oberste Lage kann eine Ausgleichslage mit der Resthoehe sein — jeder Leser unten
  // rechnet damit unveraendert weiter, weil er die Kante LIEST.
  const KANTEN = Z.kanten;
  // [A-15] Vorgabereihe der Einlegebleche aus der hoechsten Stelle der Wand (Felix 11.12.2026);
  // dieselbe Ableitung wie `wirksameZwischenpunkte` (KANTEN == courses des Wandelements).
  const ZP_VORGABE = vorgabeZwischenpunkt(KANTEN, PS.einlegeblech_reihe);
  /** Oberkante der obersten vorhandenen Lage einer Rasterspalte (0 Lagen -> 0 mm). */
  const oberkanteBisLage = (n) => (n > 0 ? KANTEN[n - 1].oberkante_mm : 0);
  // [G-10]/[G-12] Verzahnungsbereiche normalisieren und validieren
  const IL = normInterlocks(interlocks, N, openings);
  // [A-17] Manuelle Zwischenspannpunkte validieren. Ohne Override bleibt `punkte` null und die
  // Auto-Ableitung nach [A-15] greift je Segment — gespeichert wird davon nichts.
  const ZP = normZwischenpunkte(PS.zwischenpunkte_mm, heightMm, COURSE);
  if (ZP.punkte) PS.zwischenpunkte_mm = ZP.punkte;

  // Staffelung / getreppter Aufbau: je Spalte eine lokale Oberkante (Anzahl Lagen)
  const STEPS = normSteps(steps, lengthMm, Z.regulaer_hoehe_mm);
  const topLage = new Array(N);
  for (let k = 0; k < N; k++) {
    const xc = (k + 0.5) * GRID; let st = null;
    for (const s of STEPS) { if (xc >= s.x0_mm && xc < s.x1_mm) { st = s; break; } }
    // #136 Hier entsteht nur die ANZAHL der Lagen dieser Spalte (Eingangsmass -> Lagenraster,
    // wie x0/x1 -> GRID). Die zugehoerige Oberkante wird danach aus KANTEN gelesen.
    // #136 OHNE Staffelung reicht die Spalte an die GLOBALE Oberkante — einschliesslich der
    // Ausgleichslage. MIT Staffelung bleibt sie im 200-mm-Raster und endet spaetestens auf der
    // obersten REGULAEREN Lage: eine Stufe erzeugt nie eine zweite Ausgleichslage.
    topLage[k] = st ? Math.max(0, Math.min(Z.regulaer, pyRound(st.height_mm / COURSE))) : L;
  }
  const runsAt = (li) => { const runs = []; let s = null;
    for (let k = 0; k < N; k++) { const present = topLage[k] > li; if (present) { if (s === null) s = k; } else if (s !== null) { runs.push([s, k]); s = null; } }
    if (s !== null) runs.push([s, N]); return runs; };

  // ---- Erster Durchgang: VOLLSTAENDIGER Steinverband (Basis fuer occ = Rasterbelegung) ----
  // Dieser erste Durchgang laeuft IMMER — auch bei Verzahnungsbereichen. Ohne Verzahnung ist er
  // zugleich der reale Verband, aus dem die Spannachsen verteilt werden ([G-11]).
  const courses = [];
  const rigidLagen = []; const invalidSegments = [];
  const cutsVoll = [];
  for (let li = 0; li < L; li++) {
    let cuts = runsAt(li);
    for (const op of openings) {
      if (op.l0 <= li && li < op.l1) {
        const nc = [];
        for (const [s, e] of cuts) {
          if (op.g1 <= s || op.g0 >= e) { nc.push([s, e]); continue; }
          if (op.g0 > s) nc.push([s, op.g0]);
          if (op.g1 < e) nc.push([op.g1, e]);
        }
        cuts = nc;
      }
    }
    let rig = false;
    for (const [s, e] of cuts) {
      const w = e - s;
      if (FORBIDDEN_N.has(w)) {
        rig = true;
        const seg = { lage: li, start_grid: s, breite_grid: w };
        if (!invalidSegments.some(x => x.lage === li && x.start_grid === s && x.breite_grid === w))
          invalidSegments.push(seg);
      }
    }
    if (rig) rigidLagen.push(li);
    cutsVoll.push(cuts);
  }
  // [G-5] Tiling ueber ALLE Lagen gemeinsam (`legeVerband`): eine Lage darf der Lage darueber
  // nicht den kreuzfugenfreien Ausweg verbauen. Wo die bisherige Gierwahl kreuzfugenfrei ist,
  // ist das Ergebnis bit-gleich.
  const verbandVoll = legeVerband(cutsVoll);
  for (let li = 0; li < L; li++) {
    const stones = []; const joints = new Set();
    cutsVoll[li].forEach(([s], i) => {
      const comp = verbandVoll[li][i];
      for (const j of segJoints(s, comp)) joints.add(j);
      let g = s;
      for (const b of comp) {
        stones.push({ type: b === 2 ? "i2" : "i3", x0: g * GRID, x1: (g + b) * GRID });
        g += b;
      }
    });
    // #136 Jede Lage traegt ihre Geometrie selbst — Unterkante, Oberkante und Hoehe in mm.
    courses.push({ lage: li, unterkante_mm: KANTEN[li].unterkante_mm,
      oberkante_mm: KANTEN[li].oberkante_mm, hoehe_mm: KANTEN[li].hoehe_mm,
      // #136 Nur die Ausgleichslage traegt das Merkmal — eine regulaere Lage bekommt kein Feld,
      // das sie vorher nicht hatte (die goldenen 200-mm-Fixtures bleiben unveraendert).
      ...(KANTEN[li].ausgleich ? { ausgleich: true } : {}),
      stones, joints_grid: [...joints].sort((a, b) => a - b) });
  }

  // [G-11] `occ` ist die RASTERBELEGUNG der Wandflaeche (Lage x Rasterzelle, ohne Oeffnungen und
  // ueber Stufen) — gebildet VOR dem Aussparen. Ein Verzahnungsfeld gilt darin als BELEGT: in den
  // ausgesparten Lagen liegt dort der Stein der Partnerwand, und eine Spannachse im Feld laeuft
  // durch beide Waende ([A-33]). Aus `occ` entstehen Segmente und Stangenstuecke; sie haengen
  // damit nicht an der Verzahnung.
  const occ = []; for (let r = 0; r < L; r++) occ.push(new Array(N).fill(false));
  for (const c of courses) for (const st of c.stones) {
    for (let cc = st.x0 / GRID; cc < st.x1 / GRID; cc++) occ[c.lage][cc] = true;
  }

  // ---- Zweiter Durchgang: Aussparung fuer Verzahnungsbereiche ([G-10]) ----
  // Bei gültigen Verzahnungsbereichen wird das Tiling DETERMINISTISCH NEU GERECHNET: die
  // Bereiche werden wie Luecken aus den runs/cuts herausgeschnitten, bevor `pickTiling` laeuft.
  // So endet kein Stein im Bereich und der verbleibende Verband wird deterministisch neu gelegt.
  // `occ` (Rasterbelegung) bleibt unberuehrt; die Achsverteilung liest danach den REALEN Verband ([G-11]).
  const interlockInvalidSegments = [];
  // [G-21] T-Anschluesse: gewaehlte Variante je Bereich bzw. Fehler (nur mit T-Anschluss gesetzt).
  let tAnschluss = null, tAnschlussFehler = null;
  if (IL.interlocks.length) {
    // [G-5] Der REALE Verband wird LAGENUEBERGREIFEND neu gelegt — auch die nicht ausgesparten
    // Lagen. Sonst blieben sie aus dem Vollverband stehen und ihre Fugen fluchteten mit der
    // darunter neu gelegten, verkuerzten Lage (#143).
    // [G-11] Die Achsverteilung unten liest diesen REALEN Verband; `occ` steht oben bereits fest.
    const cutsJeLage = [];
    for (let li = 0; li < L; li++) {
      // cuts aus dem vollstaendigen Verband holen (gleicher Weg wie oben)
      let cuts = runsAt(li);
      for (const op of openings) {
        if (op.l0 <= li && li < op.l1) {
          const nc = [];
          for (const [s, e] of cuts) {
            if (op.g1 <= s || op.g0 >= e) { nc.push([s, e]); continue; }
            if (op.g0 > s) nc.push([s, op.g0]);
            if (op.g1 < e) nc.push([op.g1, e]);
          }
          cuts = nc;
        }
      }
      // Verzahnungsbereiche DIESER Lage (passende Paritaet) wie Luecken herausschneiden
      const relevantIls = IL.interlocks.filter(il => li % 2 === il.start_parity);
      for (const il of relevantIls) {
        const nc = [];
        for (const [s, e] of cuts) {
          if (il.g1 <= s || il.g0 >= e) { nc.push([s, e]); continue; }
          if (il.g0 > s) nc.push([s, il.g0]);
          if (il.g1 < e) nc.push([il.g1, e]);
        }
        cuts = nc;
      }
      // Nicht baubare Restbreiten durch Verzahnung melden (getrennt von den strukturellen);
      // ohne Aussparung in dieser Lage ist die Restbreite strukturell und steht schon oben.
      for (const [s, e] of cuts) {
        const w = e - s;
        if (relevantIls.length && FORBIDDEN_N.has(w)) {
          const seg = { lage: li, start_grid: s, breite_grid: w };
          if (!interlockInvalidSegments.some(x => x.lage === li && x.start_grid === s && x.breite_grid === w))
            interlockInvalidSegments.push(seg);
        }
      }
      cutsJeLage.push(cuts);
    }
    // [G-21] T-Anschluss: Brueckensteine in den vollen Lagen (nur mit T-Anschluss; sonst null).
    const TA = tAnschlussVerband(IL.interlocks, cutsJeLage, N);
    if (TA) {
      tAnschluss = TA.t_anschluss; tAnschlussFehler = TA.fehler;
      for (let li = 0; li < L; li++) cutsJeLage[li] = TA.cuts[li];
    }
    // [G-5] Neues Tiling ueber ALLE Lagen gemeinsam — auch die unterste Lage muss der Lage
    // darueber einen kreuzfugenfreien Ausweg lassen (`legeVerband`).
    const verband = TA ? TA.verband : legeVerband(cutsJeLage);
    for (let li = 0; li < L; li++) {
      // [G-21] Fugen neben einem Brueckenstein sind reale Steinberuehrungen (ohne T leer).
      const stones = []; const joints = randFugen(cutsJeLage[li]);
      cutsJeLage[li].forEach(([s], i) => {
        const comp = verband[li][i];
        for (const j of segJoints(s, comp)) joints.add(j);
        let g = s;
        for (const b of comp) {
          stones.push({ type: b === 2 ? "i2" : "i3", x0: g * GRID, x1: (g + b) * GRID });
          g += b;
        }
      });
      courses[li].stones = stones;
      // [G-5] Die Fugen der Lage sind die REALEN Steinberuehrungen des ausgesparten Verbands —
      // Aussen- und Lueckenkanten zaehlen nicht (`segJoints` liefert nur Fugen INNERHALB eines
      // zusammenhaengenden Abschnitts).
      courses[li].joints_grid = [...joints].sort((a, b) => a - b);
    }
  }

  // [G-11] Fassung 06.11.2026 (Miro R03, Felix Bauroth): Die Spannachsen werden aus dem REAL
  // GELEGTEN Verband verteilt — NACH der Verzahnungsaussparung. Seit [G-5]/#143 legt der Kern mit
  // Verzahnung einen anderen Verband als ohne; aus dem Vollverband gerechnet blieben Steine des
  // realen Verbands ohne Achse ([V-2] MUSS verletzt). Ohne Verzahnung ist der reale Verband der
  // Vollverband — bit-gleich zum Stand davor.
  const steinIv = [];
  for (const c of courses) for (const st of c.stones) steinIv.push([st.x0 / GRID, st.x1 / GRID]);
  // [V-3]/[V-11]/[V-12] Die KOPFSTEINE (oberste Lage bzw. lokale Oberkante) tragen die
  // Grundachsen. Aufsteigend sortiert: erster/letzter Kopfstein ([V-11]). Ueber einem Stein, der
  // unter einem Verzahnungsfeld liegt, ist die Zelle belegt (`occ`) — er ist kein Kopfstein.
  const kopf = kopfsteine(courses, occ, L);
  // [V-11] i2-Stapel (beide Kammern) bzw. i3-Stapel (eine Achse mittig).
  const stapel = stapelBreite(steinIv, N);

  // [G-22] Oben offene Durchbrueche (Felix Bauroth 02.12.2026). Ein Durchbruch (`art:
  // 'durchbruch'`, Tuer/Fenster nie) ist OBEN OFFEN, wenn ueber ihm keine Steinreihe mehr liegt:
  // in seinen Rasterspalten ist ab Lage l1 keine Zelle belegt (`occ`; die Ausgleichslage zaehlt
  // als Lage). Nur fuer diese gelten [G-22]/[V-13]/[A-34]; ein Durchbruch MIT Steinen darueber
  // bleibt bei den bisherigen Regeln und wird als „nicht geregelt" benannt. Ohne Durchbruch
  // sind beide Listen leer und alles unten bit-gleich.
  const dbDict = (op) => ({ g0: op.g0, g1: op.g1, l0: op.l0, l1: op.l1 });
  const obenOffen = (op) => {
    for (let k = op.g0; k < op.g1; k++) for (let r = op.l1; r < L; r++) if (occ[r][k]) return false;
    return true;
  };
  const dbOffen = [], dbZu = [];
  for (const op of openings) if (op.art === "durchbruch") (obenOffen(op) ? dbOffen : dbZu).push(op);
  const dbSort = (a, b) => a.g0 - b.g0 || a.g1 - b.g1 || a.l0 - b.l0 || a.l1 - b.l1;
  dbOffen.sort(dbSort); dbZu.sort(dbSort);
  // [G-22] Steg zwischen zwei BENACHBARTEN oben offenen Durchbruechen (lichte Breite w Felder).
  // Gleiche Unterkante (beide oben offen => dieselben Lagen): w = 2 unbaubar, w = 3 Kandidat fuer
  // die Mittelachse [V-13], w = 4 bleibt [G-6] (FORBIDDEN_N), w = 5 Pruefhinweis (i2 am
  // Durchbruch). Versetzte Unterkante: regulaer + Pruefhinweis. Der Steg muss in jeder seiner
  // Lagen GENAU der Abschnitt [A.g1, B.g0) sein — sonst (z. B. Staffelung im Steg, weitere
  // Oeffnung) ist es kein Steg im Sinn der Regel und bleibt ohne Befund.
  const stegBefunde = [], v13Stege = [];
  for (let i = 0; i + 1 < dbOffen.length; i++) {
    const A = dbOffen[i], B = dbOffen[i + 1];
    const s = A.g1, e = B.g0, w = e - s;
    if (w !== 2 && w !== 3 && w !== 5) continue;
    const pos = { g0: s, g1: e, breite_grid: w, links: dbDict(A), rechts: dbDict(B) };
    if (A.l0 !== B.l0) { stegBefunde.push({ grund: "versetzt", ...pos }); continue; }
    let sauber = true;
    for (let li = A.l0; li < L && sauber; li++) sauber = cutsVoll[li].some(([a, b]) => a === s && b === e);
    if (!sauber) continue;
    if (w === 2) { stegBefunde.push({ grund: "zwei_felder", ...pos, unbaubar: true }); continue; }
    if (w === 5) { stegBefunde.push({ grund: "fuenf_felder", ...pos }); continue; }
    // w = 3: genau ein i3 je Steglage (realer Verband, [G-11]) — sonst regulaer + Hinweis.
    let einI3 = true;
    for (let li = A.l0; li < L && einI3; li++) {
      const st = courses[li].stones.filter((x) => x.x0 < e * GRID && x.x1 > s * GRID);
      einI3 = st.length === 1 && st[0].type === "i3" && st[0].x0 === s * GRID && st[0].x1 === e * GRID;
    }
    if (einI3) v13Stege.push({ s, A, B, pos });
    else stegBefunde.push({ grund: "drei_felder_regulaer", ursache: "kein_i3", ...pos });
  }

  // [G-5] Fugenversatz benachbarter Lagen — geprueft auf dem REALEN Verband, also NACH der
  // Verzahnungsaussparung. Ohne Verzahnungsbereiche ist das bitgleich zur Pruefung am Vollverband.
  let versatzOk = true; const viol = [];
  for (let li = 0; li < L - 1; li++) {
    const a = new Set(courses[li].joints_grid);
    const bad = courses[li + 1].joints_grid.filter(x => a.has(x));
    if (bad.length) { versatzOk = false; viol.push({ zwischen_lagen: [li, li + 1], fugen_grid: bad.slice().sort((p, q) => p - q) }); }
  }

  // ---- Kimmsteine: Katalogstein oder Sonderzuschnitt ([G-16]/[G-17]/[G-18]) ----
  // Erst HIER, nach BEIDEN Tiling-Durchgaengen: der Verzahnungsdurchgang oben ersetzt die
  // Steinliste einer Lage vollstaendig — eine frueher gesetzte Kennzeichnung waere verloren.
  // Gekennzeichnet wird NUR die Ausgleichslage und dort NUR der Sonderfall; eine regulaere Lage
  // und jede reine 200-mm-Wand bekommen kein Feld, das sie vorher nicht hatten.
  const AGH = normAusgleichHoehen(ausgleichHoehenMm);
  const ausgleichSonder = [];
  for (const c of courses) {
    if (c.ausgleich !== true) continue;
    const anz = { i2: 0, i3: 0 };
    for (const st of c.stones) {
      const hoehen = AGH[st.type] || [];
      // EXAKT, ohne Toleranz: die Kataloghoehe muss die Lagenhoehe treffen ([G-16]).
      if (hoehen.some((h) => Math.abs(h - c.hoehe_mm) < 1e-9)) continue;
      st.sonder = true;
      anz[st.type] += 1;
    }
    for (const typ of ["i3", "i2"]) {
      if (!anz[typ]) continue;
      ausgleichSonder.push({ lage: c.lage, typ, hoehe_mm: c.hoehe_mm, anzahl: anz[typ],
        text: ausgleichPruefhinweis(typ, c.hoehe_mm) });
    }
  }

  // ---- Spannachsen ----------------------------------------------------------------
  // Hierarchie (Fassung 29.10.2026): [V-1] Kammerraster > [V-9] manuelle Achsen > [V-3]/[V-11]
  // Grundachsen aus den KOPFSTEINEN (oberste Lage) > [V-2] Steinabdeckung (MUSS, additiv) >
  // [V-7]/[V-8] Zusatzachsen an Stufen-/Oeffnungskanten > [V-4] Maximalabstand als OBERGRENZE >
  // [V-12] Symmetrie der i3-Kopfsteine (MUSS, schliesst ab).
  //
  // [V-3] ist eine GRUNDACHSE: die Mitte jedes i3-Kopfsteins wird gesetzt, auch wenn der Stein
  // ohnehin schon gehalten waere. Bezugslage ist seit 29.10.2026 (Miro R01, SA 2) die OBERSTE
  // statt der untersten Lage. [V-11] ergaenzt die Randlage aus demselben Verband und spannt den
  // i2-Stapel in beiden Kammern. [V-5] (Startachse) ist ABGELOEST.
  //
  // [V-4] ist bewusst nicht die Verteilungsregel: die Steinabdeckung [V-2] impliziert den Abstand
  // NICHT (nachweisbar entstehen sonst Luecken bis 5 Raster = 625 mm, obwohl jeder Stein gehalten
  // ist), und umgekehrt beweist ein eingehaltenes Maximalraster die Abdeckung nicht. Beide Regeln
  // sind unabhaengig und beide gelten.
  //
  // [V-12] (SA 2/KKI 2) haelt jeden i3-Kopfstein SYMMETRISCH: entweder nur mittig (Feld 2) oder in
  // Feld 1 UND Feld 3. Die Mitte wird dabei nur entfernt, wenn sie keine Zusatzachse [V-7]/[V-8]
  // ist und [V-4] mindestens 2 Raster erlaubt. Das verletzt weder [V-2] (jeder Stein, der die Mitte
  // enthaelt, enthaelt auch Feld 1 oder Feld 3 — kein Stein ist schmaler als 2 Raster) noch [V-4]
  // (der Abstand Feld 1 -> Feld 3 ist 2, die Abstaende nach aussen werden nur kleiner).
  // [G-11] Steinabdeckung am REALEN Verband (steinIv, nach dem Aussparen).
  // Deterministische Reihenfolge fuer den Stabbing-Greedy: nach rechtem, dann linkem Rand.
  steinIv.sort((p, q) => (p[1] - q[1]) || (p[0] - q[0]));
  /** Wird das Rasterintervall [a,b) von mindestens einer Achse aus `S` durchgangen? */
  const gehalten = (S, a, b) => { for (let k = a; k < b; k++) if (S.has(k)) return true; return false; };

  let colArr;
  /** @type {Array<{k:number[],x_mm:number[],grund:string}>} [V-15] Nachbarachsen (Pruefhinweis) */
  const achsenNeben = [];
  if (PS.columns_grid) {
    // [V-9] Sonderkonstruktion: exakt die manuell gesetzten Achsen verwenden. Sie werden NICHT
    // ergaenzt (auch nicht um [V-2]/[V-4]/[V-12]) — der Anwender uebernimmt die Verteilung ganz.
    // Verletzungen der Muss-Regel [V-2] werden unten sichtbar gemeldet.
    colArr = PS.columns_grid.filter(k => k >= 0 && k < N).sort((a, b) => a - b);
    // [V-15] Auch bei manuellen Achsen wird ein Nachbarpaar benannt (nicht veraendert) —
    // ausser im i2-Stapel ([V-11]).
    if (stapel !== 2) for (let i = 1; i < colArr.length; i++) {
      const p = colArr[i - 1], q = colArr[i];
      if (q - p === 1) achsenNeben.push({ k: [p, q], x_mm: [CHAMBER_OFFSET + p * GRID, CHAMBER_OFFSET + q * GRID], grund: "manuell" });
    }
  } else {
    // [V-3]/[V-11] Grundachsen: allein aus den Kopfsteinen (realer Verband, [G-11]).
    // Mitte jedes i3; bei einem i2 am Wandanfang die 2. Rasterachse, bei einem i2 am Wandende
    // die 2. Rasterachse von rechts; im i2-Stapel beide Kammern.
    //
    // [V-5] ist abgeloest: `PS.start_axis_grid` wird hier NICHT gelesen. Das Feld bleibt im
    // Datenmodell erhalten (normPrestress fuehrt es unveraendert weiter), damit gespeicherte
    // Projekte lesbar bleiben — es ist unwirksamer Altbestand.
    let fin;
    // [V-14] Verzahnungsachsen: die Kammer jedes einfeldrigen Verzahnungsbereichs.
    const verzAchsen = new Set(IL.interlocks.filter((il) => il.g1 - il.g0 === 1).map((il) => il.g0));
    // [V-12]/[V-16] Symmetrisch zu spannende i3: die i3-KOPFSTEINE ([V-12]; dazu zaehlt nach K1
    // auch der Stein ganz unter einem oben offenen Durchbruch, s. `kopfsteine`) und die i3, die
    // in einer Lage eines oben offenen Durchbruchs direkt an dessen Kante stossen ([V-16], K2).
    // Ohne oben offenen Durchbruch ist das genau die Menge der i3-Kopfsteine (wie bisher).
    const symMap = new Map();
    for (const [a, b] of kopf) if (b - a === 3) symMap.set(a, null);
    /** [V-16] i3 neben einem oben offenen Durchbruch: Anfang -> {op, seite}. */
    const nebenDb = new Map();
    for (const op of dbOffen) for (let li = op.l0; li < L; li++) for (const st of courses[li].stones) {
      if (st.type !== "i3") continue;
      const a = st.x0 / GRID, b = st.x1 / GRID;
      if (b === op.g0 && !nebenDb.has(a)) nebenDb.set(a, { op, seite: "links" });
      else if (a === op.g1 && !nebenDb.has(a)) nebenDb.set(a, { op, seite: "rechts" });
    }
    for (const a of nebenDb.keys()) symMap.set(a, null);
    const symI3 = [...symMap.keys()].sort((x, y) => x - y);
    // Zelle -> Anfang des (ersten) symmetrisch zu spannenden i3, der sie enthaelt (-1: keiner).
    const symZelle = new Array(N).fill(-1);
    for (const a of symI3) for (let k = a; k < a + 3 && k < N; k++) if (symZelle[k] < 0) symZelle[k] = a;
    const symMitte = new Set(symI3.map((a) => a + 1));
    /** [V-2]/[V-4]/[V-12]/[V-16] fuer eine Achsmenge — Pruefung vor dem Entfernen/Versetzen. */
    const achsenGueltig = (S) => {
      for (const [a, b] of steinIv) if (!gehalten(S, a, b)) return false;
      const ks = [...S].sort((x, y) => x - y);
      for (let i = 1; i < ks.length; i++) if (ks[i] - ks[i - 1] > maxSpan) return false;
      for (const a of symI3) {
        const l = S.has(a), m = S.has(a + 1), r = S.has(a + 2);
        if (l !== r || (!l && !m)) return false;
      }
      return true;
    };
    /** [V-16] Darf das i3 `a` neben einem oben offenen Durchbruch in Feld 1+3 gespannt werden?
     *  Nur, wenn die 1125 mm zwischen den Deckenanschluessen ueber den Durchbruch hinweg
     *  eingehalten bleiben: Feld 3 liegt 2,5 Raster, die Mitte 1,5 Raster von der Kante; die
     *  Gegenseite zaehlt mit 2,5, wenn ihr i3 schon in Feld 1+3 steht, sonst mit 1,5
     *  (Durchbruch bis 500 mm: beidseitig, bis 625 mm: einseitig, 750 mm: nur mittig). */
    const DA_MAX = DECKENANSCHLUSS_MAX_MM / GRID;
    const feld13Erlaubt = (a, S) => {
      const nb = nebenDb.get(a);
      if (!nb) return true;
      const { op, seite } = nb;
      if ((seite === "links" && a === 0) || (seite === "rechts" && a + 2 === N - 1)) return false;
      const g = seite === "links" ? op.g1 : op.g0 - 3;   // Anfang eines i3 auf der Gegenseite
      const gegen = nebenDb.get(g);
      const dGegen = (gegen && gegen.op === op && S.has(g) && S.has(g + 2)) ? 5 : 3;   // in halben Rastern
      return 2 * (op.g1 - op.g0) + 5 + dGegen <= 2 * DA_MAX;
    };
    /** Rang fuer Feld 1+3, wenn [V-2] es verlangt (kleiner = zuerst): 0 ein i3 ganz unter einem
     *  oben offenen Durchbruch (seine Achsen enden dort ohnehin mit Wandabschluss, K1), 1 ein
     *  uebriges i3 der obersten Lage, 2 ein i3 neben dem Durchbruch, fuer das [V-16] Feld 1+3
     *  erlaubt, 3 eines, fuer das es das nicht erlaubt. Ohne Durchbruch immer 1 (wie bisher). */
    const feld13Rang = (a, S) => {
      if (nebenDb.has(a)) return feld13Erlaubt(a, S) ? 2 : 3;
      return dbOffen.some((op) => op.g0 <= a && a + 3 <= op.g1) ? 0 : 1;
    };
    /** [V-17] Feld-2-Spannung der i2 an oben offenen Durchbruechen, wo sonst die 1125 mm
     *  zwischen den Deckenanschluessen ueber den Durchbruch reissen (s. Aufruf unten).
     *  `neu(S, ziele)` verteilt die Achsen mit den Pflichtachsen `ziele` neu ([V-15]). */
    const i2FeldZwei = (S0, neu) => {
      const kanteDb = new Set();
      for (const op of dbOffen) { if (op.g0 >= 1) kanteDb.add(op.g0 - 1); if (op.g1 < N) kanteDb.add(op.g1); }
      const unterDbK = (k) => dbOffen.some((op) => op.g0 <= k && k < op.g1);
      // DA-Kandidat wie in [A-26]/[A-34]: nicht Feld 1 der Wand, nicht unter und nicht im
      // Kantenfeld eines oben offenen Durchbruchs.
      const daOk = (k) => k >= 1 && k <= N - 2 && !unterDbK(k) && !kanteDb.has(k);
      const luecke = (S, op) => {
        const E = [...S].filter(daOk).sort((x, y) => x - y);
        const p = E.filter((k) => k < op.g0).pop(), q = E.find((k) => k >= op.g1);
        return p !== undefined && q !== undefined && q - p > DA_MAX;
      };
      const luecken = (S) => dbOffen.filter((op) => luecke(S, op)).length;
      const paare = (S) => { const ks = [...S].sort((x, y) => x - y); let n = 0;
        for (let i = 1; i < ks.length; i++) if (ks[i] - ks[i - 1] === 1) n++; return n; };
      const i2An = (op, x0) => courses.some((c, li) => li >= op.l0
        && c.stones.some((st) => st.type === "i2" && st.x0 / GRID === x0));
      let S = S0;
      for (const op of [...dbOffen].sort((x, y) => x.g0 - y.g0)) {
        if (!luecke(S, op)) continue;
        const L2 = op.g0 - 2, R2 = op.g1 + 1;
        const links = L2 >= 1 && i2An(op, L2) && !S.has(L2) && daOk(L2);
        const rechts = R2 <= N - 2 && i2An(op, op.g1) && !S.has(R2) && daOk(R2);
        const optionen = [];
        if (links) optionen.push([L2]);
        if (rechts) optionen.push([R2]);
        if (links && rechts) optionen.push([L2, R2]);
        const p0 = paare(S), l0 = luecken(S);
        let best = null, bestD = Infinity;
        for (const o of optionen) {
          const ziele = new Set(o), R = neu(S, ziele);
          if (!o.every((k) => R.has(k)) || paare(R) > p0 || luecke(R, op) || luecken(R) >= l0) continue;
          let d = 0;
          for (const k of R) if (!S.has(k)) d++;
          for (const k of S) if (!R.has(k)) d++;
          if (d < bestD) { best = R; bestD = d; }
        }
        if (best) S = best;
      }
      return S;
    };
    const autoAchsen = () => {
      const colSet = grundachsen(kopf, N, stapel);
      // [V-16] (K2) Ein i3 neben einem oben offenen Durchbruch wird mittig gespannt.
      for (const a of nebenDb.keys()) colSet.add(a + 1);
      // Geschuetzte Achsen: [V-12] entfernt nie eine von ihnen.
      const schutz = new Set();
      // [V-8] Oeffnungen: beidseitig eine Achse (die Steine daneben tragen den Sturz ab) — NICHT
      // am oben offenen Durchbruch ([V-16], K2: dort ersetzt die symmetrische Spannung des i3
      // daneben die Kantenachse; das schliesst die stegseitigen Kanten aus [V-13] ein).
      // [V-7] (Zusatzachse beidseitig jeder Stufenkante) ist seit 11.12.2026 ENTFALLEN (K3):
      // Steine an der Stufe werden wie andere Kopfsteine gespannt.
      for (const op of openings) {
        if (dbOffen.includes(op)) continue;
        if (op.g0 - 1 >= 0) schutz.add(op.g0 - 1);
        if (op.g1 <= N - 1) schutz.add(op.g1);
      }
      // [V-14] Verzahnungsachse (Felix Bauroth 08.12.2026): jede Verzahnung (L- und T-Stoss) mit
      // einem Feld bekommt automatisch eine Spannachse in der Kammer des Verzahnungsfelds —
      // geschuetzt; die uebrigen Achsen werden darum herum geplant.
      for (const v of verzAchsen) schutz.add(v);
      for (const k of schutz) colSet.add(k);
      // [V-2] MUSS: jeder Stein jeder Lage wird von mindestens einer Achse durchgangen.
      // Stabbing-Greedy ueber alle Steine. Gesetzt wird die RECHTESTE Zelle des Steins, die in
      // KEINEM symmetrisch zu spannenden i3 liegt (sie laesst diese i3 mittig, [V-12]/[V-16]) und
      // nicht direkt neben einer schon gesetzten Achse ([V-15], keine Nachbarachsen); gibt es so
      // eine nicht, die rechteste Zelle ausserhalb dieser i3. Liegen alle Zellen in solchen i3,
      // wird das i3, das dem WANDENDE am naechsten liegt (Gleichstand: das linke), in Feld 1 UND
      // Feld 3 gespannt — KKI 2; ein i3 neben einem Durchbruch nur, wenn [V-16] Feld 1+3 erlaubt
      // (sonst das naechste). Rein additiv; die Mitte raeumt erst [V-12] ab.
      for (const [a, b] of steinIv) {
        if (gehalten(colSet, a, b)) continue;
        let frei = -1, freiNeben = -1;
        for (let k = b - 1; k >= a; k--) if (symZelle[k] < 0) {
          if (!colSet.has(k - 1) && !colSet.has(k + 1)) { frei = k; break; }
          if (freiNeben < 0) freiNeben = k;
        }
        if (frei < 0) frei = freiNeben;
        if (frei >= 0) { colSet.add(frei); continue; }
        let ziel = -1, zielR = Infinity, zielD = Infinity;
        for (let k = a; k < b; k++) {
          for (const s0 of symI3) {
            if (k < s0 || k >= s0 + 3) continue;
            const r = feld13Rang(s0, colSet), d = Math.min(s0, N - (s0 + 3));
            if (r < zielR || (r === zielR && (d < zielD || (d === zielD && s0 < ziel)))) {
              zielR = r; zielD = d; ziel = s0;
            }
          }
        }
        colSet.add(ziel); colSet.add(ziel + 2);
      }
      // [V-4] Obergrenze: verbleibende Luecken > max_span_grid balanciert auffuellen (rein additiv,
      // die Abdeckung aus [V-2] bleibt dabei zwingend erhalten).
      const roh = [...colSet].filter(k => k >= 0 && k < N).sort((a, b) => a - b);
      const fin = new Set(roh);
      for (let i = 0; i + 1 < roh.length; i++) {
        if (roh[i + 1] - roh[i] > maxSpan) for (const c of balancedFill(roh[i], roh[i + 1], maxSpan)) fin.add(c);
      }
      // [V-12]/[V-16] MUSS: jedes dieser i3 symmetrisch — nur mittig, oder Feld 1 UND Feld 3.
      // Traegt es eine Achse in Feld 1 oder Feld 3, wird die Gegenseite ergaenzt und die Mitte
      // entfernt, sofern sie nicht geschuetzt ist und [V-4] mindestens 2 Raster erlaubt (sonst
      // bleiben alle drei Felder belegt — dann benennt es [V-15]). [V-16]: ein i3 neben einem
      // oben offenen Durchbruch, fuer das Feld 1+3 die 1125 mm nicht einhaelt, wird stattdessen
      // mittig gespannt, sofern [V-2]/[V-4] das zulassen (sonst Feld 1+3, [V-2]/[V-4] haben Vorrang).
      for (const a of symI3) {
        if (!fin.has(a) && !fin.has(a + 2)) continue;
        if (nebenDb.has(a) && !feld13Erlaubt(a, new Set([...fin, a, a + 2]))) {
          const mittig = new Set(fin);
          if (!schutz.has(a)) mittig.delete(a);
          if (!schutz.has(a + 2)) mittig.delete(a + 2);
          mittig.add(a + 1);
          const ok = !mittig.has(a) && !mittig.has(a + 2);
          if (ok && achsenGueltigOhneSym(mittig)) { fin.clear(); for (const k of mittig) fin.add(k); continue; }
        }
        fin.add(a); fin.add(a + 2);
        if (fin.has(a + 1) && !schutz.has(a + 1) && maxSpan >= 2) fin.delete(a + 1);
      }
      return { fin, schutz };
    };
    /** [V-2]/[V-4] allein (fuer die Wahl „mittig" nach [V-16], vor dem Symmetrie-Abschluss). */
    function achsenGueltigOhneSym(S) {
      for (const [a, b] of steinIv) if (!gehalten(S, a, b)) return false;
      const ks = [...S].sort((x, y) => x - y);
      for (let i = 1; i < ks.length; i++) if (ks[i] - ks[i - 1] > maxSpan) return false;
      return true;
    }
    const AA = autoAchsen();
    fin = AA.fin;
    // [V-15] Keine zwei Spannachsen direkt nebeneinander (125 mm, Lastkonzentration; Felix
    // Bauroth 11.12.2026, K3 — gilt fuer ALLE Waende). Aufgeloest wird als kleinste Aenderung
    // der Verteilung oben: gesucht ist unter allen Achsmengen, die [V-2] (jeder Stein gehalten),
    // [V-4] (Hoechstabstand) und [V-12]/[V-16] (jedes i3 symmetrisch) erfuellen und die festen
    // Achsen behalten (Verzahnungsachse [V-14], Kantenachse [V-8]), zuerst die mit den WENIGSTEN
    // Nachbarpaaren, darunter die mit den kleinsten Kosten gegen die Verteilung oben: eine
    // Achse streichen 1, eine Mittelachse eines symmetrisch gespannten i3 streichen 10, eine
    // Achse setzen 1 (Versetzen um ein Feld also 2). So bleibt die wichtigere Achse (Verzahnung
    // > Mitte eines i3 > uebrige), die andere wird gestrichen, sonst versetzt. Ein i3 neben
    // einem Durchbruch, das oben mittig steht, bleibt mittig ([V-16]). Ohne Nachbarpaar ist das
    // Ergebnis genau die Verteilung oben. Was bleibt, wird als Pruefhinweis „Achsen
    // nebeneinander" benannt (quittierbar, [P-25]) — dazu zaehlt ein i3 der obersten Lage, das in
    // allen drei Feldern gespannt bleibt. Ausgenommen: der i2-Stapel ([V-11], zwei Achsen je i2)
    // und eine Auslegung mit [V-4] unter 2 Rastern.
    if (stapel !== 2 && maxSpan >= 2) {
      const fest = (k) => verzAchsen.has(k) || AA.schutz.has(k);
      const nurMittig = new Set();
      // [V-16] Ein i3 neben dem Durchbruch, das oben mittig steht, darf hier nur dann in Feld 1+3
      // wechseln, wenn die 1125 mm das zulassen: bis 4 Felder Durchbruch beidseitig, bei 5 Feldern
      // nur eine Seite (steht keine schon in Feld 1+3, bleibt die rechte mittig), ab 6 Feldern nie.
      for (const [a, nb] of [...nebenDb.entries()].sort((x, y) => x[0] - y[0])) {
        if (fin.has(a) || fin.has(a + 2)) continue;
        const w = nb.op.g1 - nb.op.g0;
        // Feld 3 auf Feld 1 der Wand (Durchbruch 3 Felder vom Wandende): dort saesse kein
        // Deckenanschluss mehr (Feld 1 an der Kante, Feld 1 am Wandende) — bleibt mittig.
        if ((nb.seite === "links" && a === 0) || (nb.seite === "rechts" && a + 2 === N - 1)) { nurMittig.add(a); continue; }
        if (w <= 4) continue;
        if (w >= 6) { nurMittig.add(a); continue; }
        const g = nb.seite === "links" ? nb.op.g1 : nb.op.g0 - 3, gegen = nebenDb.get(g);
        const gegen13 = gegen && gegen.op === nb.op && (fin.has(g) || fin.has(g + 2));
        if (gegen13 || nb.seite === "rechts") nurMittig.add(a);
      }
      fin = achsenOhneNachbarn(fin, N, maxSpan, steinIv, symI3, nurMittig, fest, symMitte);
      // [V-17] i2 an einem oben offenen Durchbruch (Felix Bauroth 12.12.2026, ersetzt den
      // Pruefhinweis als Regelfall): Das i2, das in einer Lage des Durchbruchs direkt an dessen
      // Kante stoesst, wird normal gespannt — auch im Feld an der Kante, das nach [A-34] (K4)
      // keinen Deckenanschluss traegt. NUR wenn sonst die 1125 mm zwischen den Deckenanschluessen
      // ueber den Durchbruch hinweg reissen, wird es in Feld 2 (weg von der Kante) gespannt, damit
      // dort der Deckenanschluss sitzen kann. Versucht wird links, rechts, dann beide Seiten (die
      // kleinste Aenderung gewinnt, Gleichstand in dieser Reihenfolge); die Verteilung loest dabei
      // [V-15] mit derselben Rechnung wie oben neu, [V-2]/[V-4]/[V-12]/[V-16]/[V-14]/[V-8] bleiben
      // Nebenbedingungen. Angenommen wird nur ein Ergebnis ohne zusaetzliche Nachbarachsen, das
      // die Luecke schliesst und keine neue oeffnet. Sonst bleibt die Verteilung, und die Luecke
      // benennt [A-34] wie bisher als Pruefhinweis. Kein Steintausch i2 -> i3.
      fin = i2FeldZwei(fin, (S, ziele) => achsenOhneNachbarn(S, N, maxSpan, steinIv, symI3, nurMittig,
        (k) => fest(k) || ziele.has(k), symMitte));
      const ks = [...fin].sort((x, y) => x - y);
      for (let i = 1; i < ks.length; i++) {
        const p = ks[i - 1], q = ks[i];
        if (q - p !== 1) continue;
        const drei = symI3.find((a) => fin.has(a) && fin.has(a + 1) && fin.has(a + 2) && p >= a && q <= a + 2);
        const grund = drei !== undefined ? "i3_drei_felder"
          : (verzAchsen.has(p) || verzAchsen.has(q)) ? "verzahnung" : "nicht_aufloesbar";
        achsenNeben.push({ k: [p, q], x_mm: [CHAMBER_OFFSET + p * GRID, CHAMBER_OFFSET + q * GRID], grund });
      }
    }
    // [V-13] Steg mit 3 Feldern: genau eine Achse mittig (Feld 2), keine im Randfeld, keine
    // Zweitachse. Seit [V-16] (K2) bekommen die Kanten oben offener Durchbrueche ohnehin keine
    // [V-8]-Zusatzachse und das i3 im Steg wird mittig gespannt. [V-2]/[V-4] haben Vorrang:
    // verlangen sie trotz Mittelachse eine weitere Achse im Steg, wird der Steg regulaer
    // geloest und benannt.
    for (const x of v13Stege) if (fin.has(x.s) || fin.has(x.s + 2) || !fin.has(x.s + 1))
      stegBefunde.push({ grund: "drei_felder_regulaer", ursache: "weitere_achse", ...x.pos });
    colArr = [...fin].filter(k => k >= 0 && k < N).sort((a, b) => a - b);
  }
  // [V-2] Nachweis der Steinabdeckung. Im Auto-Pfad ist die Liste konstruktionsbedingt leer und
  // dient als Selbstkontrolle; bei manuellen Achsen ([V-9]) ist sie der geforderte Abgleich gegen
  // die Muss-Regel. Sichtbar gemeldet, aber KEIN Baubarkeitsausschluss: die Sonderkonstruktion
  // ist eine bewusste Anwenderentscheidung und wird nie still korrigiert.
  const achsSet = new Set(colArr);
  const ungehalteneSteine = [];
  for (const c of courses) for (const st of c.stones) {
    const a = st.x0 / GRID, b = st.x1 / GRID;
    if (!gehalten(achsSet, a, b))
      ungehalteneSteine.push({ lage: c.lage, start_grid: a, breite_grid: b - a, typ: st.type });
  }
  const columns = [];
  let anchSenkkopf = 0, anchSpannmutter = 0, anchSpannplatten = 0;
  for (const k of colArr) {
    const localTop = oberkanteBisLage(topLage[k]);
    const segs = []; let r = 0;
    while (r < L) {
      if (!occ[r][k]) { r++; continue; }
      let r2 = r; while (r2 + 1 < L && occ[r2 + 1][k]) r2++;
      // #136 Segmentfuss und -kopf sind die kanonischen Kanten der beteiligten Lagen.
      const z0 = KANTEN[r].unterkante_mm, z1 = KANTEN[r2].oberkante_mm, h = z1 - z0;
      // Anschluss-Ausbildung je Segmentende:
      //   Fuß der Wand (z0==0)      -> Bodenblech: Senkkopfschraube + Kopplungsmutter
      //   Wandoberkante (z1==Top)   -> Spannblech oben (Spannmutter) ODER Spannplatte (Platte + Spannmutter)
      //   Zwischenende (an Öffnung) -> Spannplatte auf der Steinkante (Platte + Spannmutter)
      const bottomBase = z0 === 0;
      const topReach = z1 === localTop;
      // [Z-2]/[Z-3]/[Z-6] Die Stuecke eines Segments sind ECHTE Standardlaengen aus dem
      // Vorratssatz plus hoechstens ein Sonderzuschnitt; an der Wandoberkante sitzt darueber
      // zwingend das Reststueck. Diese Stueckliste ist die KANONISCHE Ableitung — Stueckzahl,
      // Kopplungen (Montage) und Mengen (BOM) lesen ausschliesslich sie, es gibt keine zweite
      // Rechnung aus einer pauschalen Stangenlaenge. Nur SEGMENTE MIT OBERKANTENBEZUG erhalten
      // Reststueck und Ueberstand — Bruestung/Sturz an Tuer und Fenster bleiben unveraendert.
      // Felix Bauroth, 07.12.2026: ein Segment, das UNTER EINEM DURCHBRUCH an einer Spannplatte
      // endet, wird dort gespannt wie an der Wandoberkante — es bekommt ebenfalls Spannstueck,
      // Ueberstand und die feste Stangenfolge ([Z-6]/[Z-9]).
      // [A-14]/[A-15]/[Z-7] Wirksame Zwischenspannpunkte dieses Segments; ihre Hoehen sind fuer
      // Kopplungen gesperrt. Uebergeben werden sie RELATIV zum Segmentfuss, weil die Kombination
      // die Strecke rechnet und ihre absolute Lage nicht kennt.
      const ankerUnten = bottomBase ? "bodenblech" : "spannplatte";
      const ankerOben = topReach ? (TOP === "blech" ? "kopfblech" : "spannplatte") : "spannplatte";
      // #92 Einbaulagen: der Fussoffset gilt NUR am Bodenblech (ein Segment ueber einer
      // Oeffnung sitzt auf einer Spannplatte und beginnt unveraendert am Segmentfuss), der
      // Kopfzuschlag NUR unter einer wirklich gewaehlten Spannplatte — bei Spannblech oben gibt es
      // keine Platte, und ein Maß Spannblech oben wird dafuer nicht ersatzweise genommen.
      const fussOffset = bottomBase ? (PS.rod_fuss_offset_mm || 0) : 0;
      const kopfZuschlag = (ankerOben === "spannplatte") ? (PS.rod_kopf_zuschlag_mm || 0) : 0;
      // Die Spannmutterhoehe haengt am SELBEN Gate wie die Plattendicke: gerechnet wird sie nur
      // ueber einer Spannplatte. Unter einem Spannblech oben bleibt der Bedarf bit-genau der bisherige.
      const mutterZuschlag = (ankerOben === "spannplatte") ? (PS.spannmutter_h_mm || 0) : 0;
      // Endet das Segment unter einem DURCHBRUCH? Die Zelle direkt ueber dem Segment ist dann
      // frei, weil genau diese Oeffnung sie ausspart (Tuer/Fenster zaehlen nicht).
      const unterDurchbruch = !topReach && openings.some((op) => op.art === "durchbruch"
        && op.g0 <= k && k < op.g1 && op.l0 <= r2 + 1 && r2 + 1 < op.l1);
      const zpSeg = zwischenpunkteSegment(z0, z1, ZP.punkte, KANTEN, ZP_VORGABE);
      // Die Sperren sind relativ zur bestueckten Strecke — also zum STANGENFUSS, nicht zum
      // Segmentfuss. Ohne den Offset wanderte jede [Z-7]-Sperre um genau diesen Betrag.
      const sperrenSeg = zpSeg.map((z) => z - z0 - fussOffset);
      let kombi = kombiniereSegment(h, PS.rod_lengths_mm, topReach || unterDurchbruch,
        PS.rod_rest_mm, PS.rod_overhang_mm, sperrenSeg, MIN_FERTIGMASS_MM,
        fussOffset, kopfZuschlag, mutterZuschlag);
      // Unter einem Durchbruch kann das Segment fuer Spannstueck + Mindestmass zu kurz sein.
      // Dann gilt das BISHERIGE Verhalten (Zerlegung ohne Spannstueck, [Z-2]) — sichtbar benannt
      // als Rueckfall mit eigenem Grund, nie ein leeres Segment und nie ein erfundenes Mass.
      // „Zu kurz“ heisst genau: das Spannstueck ist laenger als die Strecke
      // (`reststueck_zu_lang`) oder darunter bleibt kein einbaubares Stueck (`mindestmass`,
      // [Z-5]). Jeder andere Konflikt (z. B. [Z-7], fehlende Auswahl) bleibt, was er ist.
      if (unterDurchbruch && PS.rod_rest_mm > 0
          && (kombi.konflikt === "reststueck_zu_lang" || kombi.konflikt === "mindestmass")) {
        const alt = kombiniereSegment(h, PS.rod_lengths_mm, false, PS.rod_rest_mm,
          PS.rod_overhang_mm, sperrenSeg, MIN_FERTIGMASS_MM, fussOffset, kopfZuschlag, mutterZuschlag);
        kombi = { ...alt, schema: "rueckfall", schema_grund: "spannstueck_passt_nicht" };
      }
      const stuecke = kombi.stuecke, stueck = stuecke.length;
      const quelleSumme = stuecke.reduce((a, s) => a + s.quelle_mm, 0);
      let segSenkkopf = 0, segSpannmutter = 0, segSpannplatten = 0;
      if (bottomBase) segSenkkopf++; else { segSpannmutter++; segSpannplatten++; }
      if (ankerOben === "kopfblech") segSpannmutter++; else { segSpannmutter++; segSpannplatten++; }
      anchSenkkopf += segSenkkopf; anchSpannmutter += segSpannmutter; anchSpannplatten += segSpannplatten;
      segs.push({ z0_mm: z0, z1_mm: z1, lage0: r, lage1: r2 + 1, gewindestangen: stueck,
        stuecke, zuschnitt_konflikt: kombi.konflikt,
        // `bedarf_mm` = tatsaechlich eingebaute Stanglaenge (mit Spannstueck h + Platte + Mutter
        // + Ueberstand, sonst h). Der Verschnitt misst sich daran, damit der Ueberstand NICHT
        // als Verschnitt erscheint — er ist eingebautes Material; das gilt auch fuer den
        // Mehrueberstand einer ungeschnitten verbauten Standardlaenge ([Z-9]).
        // `ueberstand_mm` misst das REALE Material UEBER der Steinoberkante (Spannplattendicke
        // + Spannmutterhoehe + Ueberstand samt Mehrueberstand) — der Fussoffset kuerzt unten und
        // gehoert nicht hinein.
        bedarf_mm: kombi.bedarf_mm, ueberstand_mm: kombi.bedarf_mm - h + fussOffset,
        letzte_stange_mm: stueck ? stuecke[stueck - 1].len_mm : h,
        // Ein Zuschnittkonflikt kann `stuecke` LEER lassen ([Z-6]: `reststueck_zu_lang`,
        // `kein_ausgangsprodukt`). Dann gibt es keine Stange, also auch keine Kopplung und
        // keinen Verschnitt: die Zaehlung darf nicht ins Negative laufen (−1 Kopplungsmutter
        // je Segment lief bisher in jede Summe und damit in die Stueckliste).
        verschnitt_mm: stueck ? quelleSumme - kombi.bedarf_mm : 0,
        verbindungsmuttern: Math.max(0, stueck - 1), anker_unten: ankerUnten, anker_oben: ankerOben,
        senkkopfschrauben: segSenkkopf, spannplatten: segSpannplatten, spannmuttern: segSpannmutter,
        // [Z-9] Feste Stangenfolge angewandt oder Rueckfall auf [Z-2] (mit Grund). Das Feld gibt
        // es NUR an Segmenten, fuer die die Regel zustaendig ist (Oberkante oder Durchbruch,
        // jeweils mit gewaehltem Reststueck).
        ...(kombi.schema ? { stangenschema: kombi.schema } : {}),
        ...(kombi.schema_grund ? { stangenschema_grund: kombi.schema_grund } : {}) });
      // `z0_mm` bleibt STEINGEOMETRIE (daran haengen Lagen, Belegung und die Zwischenpunkte).
      // Der reale Stangenbeginn liegt um `fussOffset` hoeher, bekommt hier aber BEWUSST KEIN
      // eigenes Feld: die zeichnenden Leser leiten ihn seit #128 selbst aus `anker_unten` +
      // `prestress.rod_fuss_offset_mm` ab (`_fussOffset` in sembla-montage.js) — dieselbe
      // Weiche wie oben, und ein Datum ohne eigenen Leser waere ein zweites, ungeprueftes
      // Geometriemodell neben `bedarf_mm`/`stuecke`. Die frueher hier benannte Luecke aus #97
      // (Stuecke gezeichnet ab `z0_mm` statt ab dem Stangenbeginn) ist damit GESCHLOSSEN.
      r = r2 + 1;
    }
    if (!segs.length) continue;
    const durch = segs.length === 1 && segs[0].z0_mm === 0 && segs[0].z1_mm === localTop;
    columns.push({ k, x_mm: CHAMBER_OFFSET + GRID * k, durchgehend: durch, segments: segs,
      gewindestangen: segs.reduce((a, sg) => a + sg.gewindestangen, 0),
      verbindungsmuttern: segs.reduce((a, sg) => a + sg.verbindungsmuttern, 0),
      senkkopfschrauben: segs.reduce((a, sg) => a + sg.senkkopfschrauben, 0),
      spannplatten: segs.reduce((a, sg) => a + sg.spannplatten, 0),
      spannmuttern: segs.reduce((a, sg) => a + sg.spannmuttern, 0) });
  }
  let spanOk = true;
  for (let r = 0; r < L; r++) {
    let c = 0;
    while (c < N) {
      if (!occ[r][c]) { c++; continue; }
      let c2 = c; while (c2 + 1 < N && occ[r][c2 + 1]) c2++;   // gefüllter Bereich [c..c2]
      const present = columns.filter(col => col.k >= c && col.k <= c2 && col.segments.some(sg => sg.lage0 <= r && r < sg.lage1)).map(col => col.k);
      for (let i = 0; i < present.length - 1; i++) if (present[i + 1] - present[i] > maxSpan) spanOk = false;
      c = c2 + 1;
    }
  }
  // Stoßfugen (vertikale Fugen zwischen Steinen) -> Dichtstreifen (je 200 mm hoch = 1 Steinreihe)
  const stossfugen = courses.reduce((a, c) => a + c.joints_grid.length, 0);

  // Stahlbleche: das Bodenblech liegt über die volle Wandlänge, besteht dort aber aus REALEN
  // Teilen ([A-10]/[A-11]/[A-12]) statt aus einer Modulzählung; Spannblech oben unverändert nur bei
  // top_connection=='blech' und weiterhin in Modulen der Blechlänge (Slicing folgt getrennt).
  const occCols = topLage.filter(t => t > 0).length;
  const topEdgeLen = occCols * GRID;
  // [A-28]/[A-30] Die manuell gewaehlten Aussparungsfelder werden GENAU HIER normalisiert und
  // validiert; abgewiesene Eintraege werden benannt und nicht angewandt.
  const AS = normBodenblechAussparungen(PS.base_plate_aussparungen_grid, N);
  if (AS.felder) PS.base_plate_aussparungen_grid = AS.felder;
  // [A-32] Abgeleitete Kuerzung unter Verzahnungsbereichen am Wandende — frisch gerechnet, NIE
  // gespeichert (das Feld oben bleibt allein die manuelle Wahl). Vereinigt mit den manuellen
  // Feldern und dann ueber denselben Weg normalisiert ([A-28]): ohne Kuerzung ist `aussparBereiche`
  // genau `AS.bereiche`, das Ergebnis also bit-gleich.
  const lage1Fugen = courses.length ? courses[0].joints_grid : [];
  const VK = verzahnungsKuerzungen(IL.interlocks, N, lage1Fugen);
  const aussparBereiche = VK.felder.length
    ? normBodenblechAussparungen([...(AS.felder || []), ...VK.felder], N).bereiche
    : AS.bereiche;
  // [A-11] Steinstoesse der untersten Lage sind auch die KANTEN eines Verzahnungsfelds, in dem
  // diese Wand die unterste Lage ausspart (start_parity 0): dort steht der Stein der Partnerwand
  // auf DIESEM Bodenblech, an g0/g1 stossen also zwei Steine. `joints_grid` fuehrt nur Fugen
  // zwischen eigenen Steinen — ohne diese Kanten lag z. B. ein Blechstoss genau an einem
  // T-Anschluss (Felix Bauroth 08.12.2026, Wand 5250 mm, Stoss bei 3750 mm = Raster 30).
  const blechStoesse = [...new Set([...lage1Fugen,
    ...IL.interlocks.filter((il) => il.start_parity === 0)
      .flatMap((il) => [il.g0, il.g1]).filter((g) => g > 0 && g < N)])].sort((a, b) => a - b);
  const bodenZerlegung = zerlegeBodenblech(lengthMm, PS.blech_lengths_mm,
    blechStoesse, aussparBereiche);
  const bodenTeile = bodenZerlegung.teile;
  const bodenModule = bodenTeile.length;      // Anzahl REALER Teile Spannblech unten
  const kopfModule = (TOP === "blech") ? Math.ceil(topEdgeLen / PS.blech_mm) : 0;
  // [A-29] Die ausgesparte Laenge erzeugt kein Teil und keine Menge: das Bodenblech ist genau so
  // lang wie die Summe seiner belegten Bereiche. Ohne Aussparungen ist das die volle Wandlaenge.
  const ausgespartMm = bodenZerlegung.luecken.reduce((a, lu) => a + lu.laenge_mm, 0);
  const bodenLaenge = lengthMm - ausgespartMm;
  const basePlate = { rolle: "bodenblech", laenge_mm: bodenLaenge, breite_mm: THICK, dicke_mm: PS.blech_dicke_mm, modul_mm: PS.blech_mm, module: bodenModule, teile: bodenTeile,
    // [A-28] Die kanonischen Luecken — nur wenn es welche gibt.
    ...(bodenZerlegung.luecken.length ? { aussparungen: bodenZerlegung.luecken } : {}),
    // [A-32] Die abgeleiteten Kuerzungen unter der Verzahnung — nur wenn es welche gibt. Sie
    // sind in `aussparungen` bereits enthalten; hier stehen sie, damit jede Ausgabe sie als
    // „Blech der Partnerwand" statt als leere Aussparung zeigen kann.
    ...(VK.kuerzungen.length ? { verzahnung_kuerzungen: VK.kuerzungen } : {}) };
  // [A-32] Benannte Faelle zur manuellen Pruefung (keine stille Sonderloesung):
  //  - durchlaufend_lage1_belegt / fuge_an_kuerzung aus `verzahnungsKuerzungen()`;
  //  - sonderzuschnitt: ein an eine Kuerzung grenzender Bereich laesst sich nicht allein aus
  //    den gewaehlten Standardlaengen ([A-10]) zerlegen — die Zerlegung bleibt die bestehende,
  //    der Sonderzuschnitt wird aber nicht still hingenommen;
  //  - achse_auf_partnerblech: eine Spannachse steht im gekuerzten Feld, ihre Fussschraube also
  //    auf dem Bodenblech der Partnerwand.
  const vzHinweise = VK.hinweise.slice();
  if (VK.kuerzungen.length) {
    const kFeld = new Set(VK.felder);
    const anKuerzung = (x) => bodenZerlegung.luecken.some((lu) =>
      (lu.x0_mm === x || lu.x1_mm === x) && VK.kuerzungen.some((k) => k.g0 < lu.g1 && lu.g0 < k.g1));
    for (const b of bodenZerlegung.bereiche) {
      if (!anKuerzung(b.x0_mm) && !anKuerzung(b.x1_mm)) continue;
      for (const tl of bodenTeile)
        if (tl.art === "sonder" && tl.x0_mm >= b.x0_mm && tl.x0_mm < b.x1_mm)
          vzHinweise.push({ grund: "sonderzuschnitt", x0_mm: b.x0_mm, x1_mm: b.x1_mm,
            laenge_mm: b.laenge_mm, fertigmass_mm: tl.bauteil_mm });
    }
    if (!bodenZerlegung.bereiche.length) vzHinweise.push({ grund: "kein_bodenblech" });
    for (const col of columns)
      if (kFeld.has(col.k)) vzHinweise.push({ grund: "achse_auf_partnerblech", k: col.k, x_mm: col.x_mm });
  }
  // [A-10] Sonderzuschnitte des Bodenblechs als Pruefhinweis (s. `validation`).
  const bbSonder = bodenTeile.filter((tl) => tl.art === "sonder").map((tl) => ({
    x0_mm: tl.x0_mm, x1_mm: tl.x0_mm + tl.raster_mm, raster_mm: tl.raster_mm,
    bauteil_mm: tl.bauteil_mm }));
  const topPlate = (TOP === "blech")
    ? { rolle: "kopfblech", laenge_mm: topEdgeLen, breite_mm: THICK, dicke_mm: PS.kopfblech_dicke_mm, modul_mm: PS.blech_mm, module: kopfModule }
    : null;

  // [A-20]…[A-23] Ausgleichspunkte unter dem Bodenblech. Gelesen werden ausschliesslich
  // FERTIGE Werte — Wandlaenge, die inneren Stoesse der Bodenblechteile und die Spannachsen;
  // geschrieben wird in keine davon zurueck. Der Kern rechnet allein die LAGE der Punkte und
  // leitet daraus selbst nichts ab. Die Stuecklistenmenge — genau ein Ausgleichsblech je Punkt
  // ([A-18]) — entsteht in der gemeinsamen Ausgabeschicht `sembla-bom.js` aus der LAENGE dieser
  // Liste; ein statischer Nachweis der Auflagerpunkte ist weiterhin ausdruecklich keiner.
  // [A-24] Ein ausdruecklich gesetzter Override SPERRT die Verteilung vollstaendig: es gelten
  // genau die gesetzten Punkte — nicht aufgefuellt ([A-22]) und ohne nachgeschobenen Pflichtpunkt
  // ([A-21]). Ohne Override laeuft unveraendert die Verteilung nach [A-20]…[A-23].
  const AG = normAusgleichspunkte(PS.ausgleich_override_mm, lengthMm);
  if (AG.punkte) PS.ausgleich_override_mm = AG.punkte;
  // [A-21]/[A-29] Ein Blechstoss ist nur, wo zwei Bodenbleche WIRKLICH aneinanderstossen. Die
  // Kante einer Aussparung ist keiner — dort endet das Blech frei — und traegt darum keinen
  // Stosspunkt; als BEREICHSENDE ist sie nach [A-31] trotzdem ein Pflichtauflager.
  const bodenStoesse = [];
  for (let i = 0; i + 1 < bodenTeile.length; i++) {
    const e = bodenTeile[i].x0_mm + bodenTeile[i].raster_mm;
    if (e === bodenTeile[i + 1].x0_mm) bodenStoesse.push(e);
  }
  // [A-31] Verteilt wird JE REAL BELEGTEM Bereich — dieselben Bereiche, aus denen die
  // Bodenbleche zerlegt wurden ([A-29]), damit kein Punkt in einer Aussparung landet und keiner
  // an einem ueberholten frueheren Stoss stehen bleibt. Ohne Aussparungen ist die Liste
  // bit-genau die bisherige.
  const ausgleichspunkte = AG.punkte
    ? AG.punkte.map((x) => ({ x_mm: x, art: "manuell" }))
    : verteileAusgleichspunkte(lengthMm, bodenStoesse, columns.map((c) => c.x_mm),
                               AUSGLEICH_ACHSVERSATZ, bodenZerlegung.bereiche);
  // [A-24] (Fassung 14.12.2026) Manuelle Punkte gelten wie gesetzt; was gegen den Hoechstabstand
  // 350 mm oder das Achsmass 25 mm (Blechrand, Spannachse) verstoesst, wird nur benannt.
  const agAbstand = AG.punkte
    ? ausgleichAbstandBefunde(AG.punkte, columns.map((c) => c.x_mm), lengthMm, bodenZerlegung.bereiche)
    : [];

  // [A-26]/[A-27] Deckenanschlusspunkte auf den Spannachsen. Gelesen werden ausschliesslich
  // FERTIGE Werte — Wandlaenge und die eben gebildeten Spannachsen; geschrieben wird in keine
  // davon zurueck. Der Kern rechnet allein die LAGE der Punkte; die Stuecklistenmenge (eine
  // Baugruppe „Deckenanschluss" je Punkt, [P-24]) entsteht spaeter in der gemeinsamen
  // Ausgabeschicht aus der LAENGE dieser Liste. Ein Verankerungsnachweis ist das ausdruecklich
  // nicht — die statische Kraftuebergabe in Modul 3 bleibt unberuehrt.
  // [A-27] Ein ausdruecklich gesetzter Override SPERRT die Verteilung vollstaendig: es gelten
  // genau die gesetzten Achsen, es wird nichts aufgefuellt. Ohne Override laeuft [A-26].
  const achsenK = columns.map((c) => c.k);
  const DC = normDeckenanschluss(PS.deckenanschluss_grid, achsenK, N);
  if (DC.punkte) PS.deckenanschluss_grid = DC.punkte;
  // [A-34] Am OBEN OFFENEN Durchbruch ([G-22]) endet eine Spannachse in seinen Rasterspalten
  // unter ihm mit einem Wandabschluss (Spannplatte, [P-24]) — sie ist im Auto-Pfad KEIN
  // Kandidat fuer den Deckenanschluss. Die 1125 mm zwischen benachbarten Anschluessen gelten
  // damit auch ueber den Durchbruch hinweg; ist er zu breit, tragen die Achsen an beiden Kanten
  // den Anschluss (die Kette nimmt die naechste Achse) und die Luecke wird benannt — es wird
  // keine Achse erfunden. Ohne oben offenen Durchbruch ist alles bit-gleich.
  const unterDb = (k) => dbOffen.find((op) => op.g0 <= k && k < op.g1) || null;
  const dbZwischen = (von, bis) => dbOffen.filter((op) => op.g0 > von && op.g1 - 1 < bis).map(dbDict);
  // [A-34] (K4, Felix Bauroth 11.12.2026) Kein Deckenanschluss direkt neben einem oben offenen
  // Durchbruch (Lichtraumprofil bis oben frei), fuer jede Durchbruchbreite: die Achse im ersten
  // Feld an der Kante (62,5 mm) ist kein Kandidat; die Mitte eines i3 daneben (187,5 mm) schon.
  // Fehlt eine zulaessige Achse, nimmt die Kette die naechste und die Luecke wird benannt.
  // Ersetzt die Kantenachsen bei zu breitem Durchbruch (Fassung 02.12.2026).
  const nebenDbK = (k) => dbOffen.find((op) => k === op.g0 - 1 || k === op.g1) || null;
  const achsenDc = dbOffen.length ? achsenK.filter((k) => !unterDb(k) && !nebenDbK(k)) : achsenK;
  const dcK = DC.punkte ? DC.punkte : verteileDeckenanschluss(achsenDc, N, achsenK);
  const deckenanschlusspunkte = dcK.map((k) => ({
    k, x_mm: CHAMBER_OFFSET + GRID * k, art: DC.punkte ? "manuell" : "auto" }));
  // [A-26] Nur der Auto-Pfad wird gegen die 1125-mm-Vorgabe gehalten: ein Override sperrt die
  // Verteilung vollstaendig ([A-27]) und ist die ausdrueckliche Entscheidung des Planers.
  // [A-34] Eine Luecke ueber einen oben offenen Durchbruch traegt ihn mit (`durchbruch`).
  const dcLuecken = DC.punkte ? [] : deckenanschlussLuecken(dcK).map((l) => {
    const ds = dbZwischen(l.von_k, l.bis_k);
    return ds.length ? { ...l, durchbruch: ds } : l;
  });
  // [A-34] Override ([A-27]): nichts wird entfernt oder verschoben — benannt werden ein
  // gesetzter Punkt unter einem oben offenen Durchbruch und ein Abstand ueber 1125 mm ueber
  // einen solchen hinweg (Punkte unter Durchbruechen zaehlen dabei nicht).
  const dcDb = [];
  if (DC.punkte && dbOffen.length) {
    for (const k of DC.punkte) {
      const op = unterDb(k), opN = nebenDbK(k);
      if (op) dcDb.push({ grund: "unter_durchbruch", k, durchbruch: dbDict(op) });
      else if (opN) dcDb.push({ grund: "neben_durchbruch", k, durchbruch: dbDict(opN) });
    }
    for (const l of deckenanschlussLuecken(DC.punkte.filter((k) => !unterDb(k) && !nebenDbK(k)))) {
      const ds = dbZwischen(l.von_k, l.bis_k);
      if (ds.length) dcDb.push({ grund: "abstand", ...l, durchbruch: ds });
    }
  }
  // [A-26]/[A-27] Randfelder (DA 2/DA 3) gelten fuer BEIDE Pfade: ein gesetzter Punkt in Feld 1
  // oder ein fehlender Anschluss bis Feld 3 wird benannt, nie verschoben. Eine ausdruecklich
  // LEERE Override-Liste ist die Aussage „kein Deckenanschluss an dieser Wand" und erzeugt
  // keinen Randbefund.
  const dcRand = (DC.punkte && !DC.punkte.length) ? [] : deckenanschlussRand(dcK, N);
  // [A-26] Kurze Wand (unter 3 Feldern): Pruefhinweis in beiden Pfaden; die ausdruecklich leere
  // Override-Liste ist auch hier die Aussage „kein Deckenanschluss" und bleibt ohne Hinweis.
  const dcKurz = (DC.punkte && !DC.punkte.length) ? [] : deckenanschlussKurzwand(dcK, N);
  // [A-26] Anschluesse auf benachbarten Spannachsen (Fassung 2026-12-09, statt 750 mm): in
  // beiden Pfaden benannt, nichts verschoben — im Auto-Pfad nur, wo es nicht anders geht.
  const dcAbstand = deckenanschlussAbstand(dcK, N, achsenK);

  const bom = { i2: 0, i3: 0 };
  for (const c of courses) for (const s of c.stones) bom[s.type] += 1;
  bom.gewindestangen = columns.reduce((a, c) => a + c.gewindestangen, 0);
  bom.verbindungsmuttern = columns.reduce((a, c) => a + c.verbindungsmuttern, 0);
  bom.senkkopfschrauben = anchSenkkopf;
  bom.kopplungsmuttern_basis = anchSenkkopf;   // eine Kopplungsmutter je Fußanker
  bom.spannplatten = anchSpannplatten;
  bom.spannmuttern = anchSpannmutter;
  bom.stahlblech_module = bodenModule + kopfModule;
  // [A-29] Nur die belegte Bodenblechlaenge geht in die Menge ein — ausgesparte Laenge nie.
  bom.stahlblech_mm = bodenLaenge + (TOP === "blech" ? topEdgeLen : 0);
  bom.stahlblech_dicke_mm = PS.blech_dicke_mm;
  bom.stossfugen = stossfugen;
  // #136 Die Hoehe eines Dichtstreifens ist die Hoehe SEINER Lage — gelesen, nicht gerechnet.
  bom.dichtstreifen_mm = courses.reduce((a, c) => a + c.joints_grid.length * c.hoehe_mm, 0);
  bom.verschnitt_mm = columns.reduce((a, c) => a + c.segments.reduce((b, sg) => b + sg.verschnitt_mm, 0), 0);

  // [Z-5]/[Z-6] Zuschnitt-Konflikte sichtbar machen (nie still): je betroffenes Segment ein
  // Eintrag. Sie sind KEIN Baubarkeitsausschluss (die Mengen bleiben unveraendert), sondern eine
  // ausdrueckliche Meldung, dass der Vorratssatz kein einbaubares Fertigmass zulaesst
  // (`mindestmass`/`kein_ausgangsprodukt`/`keine_standardlaenge`) bzw. dass fuer den oberen
  // Wandabschluss kein Reststueck gewaehlt ist (`kein_reststueck`) oder das gewaehlte laenger
  // ist als das ganze Segment (`reststueck_zu_lang`). Ohne Katalogauswahl ist das der
  // Regelfall — gemeldet statt still ein Mass zu erfinden.
  const zuschnittKonflikte = [];
  for (const col of columns) for (const sg of col.segments) {
    if (sg.zuschnitt_konflikt) {
      zuschnittKonflikte.push({ k: col.k, z0_mm: sg.z0_mm, z1_mm: sg.z1_mm,
        grund: sg.zuschnitt_konflikt, fertigmass_mm: sg.letzte_stange_mm });
    }
  }

  // [Z-9] Segmente, an denen die feste Stangenfolge nicht passt und [Z-2] als Rueckfall gilt —
  // sichtbar benannt (zum haendischen Nachpruefen), KEIN Baubarkeitsausschluss.
  const schemaRueckfall = [];
  for (const col of columns) for (const sg of col.segments) {
    if (sg.stangenschema === "rueckfall") {
      schemaRueckfall.push({ k: col.k, z0_mm: sg.z0_mm, z1_mm: sg.z1_mm, grund: sg.stangenschema_grund });
    }
  }

  // [G-22] Ein 2-Felder-Steg zwischen zwei oben offenen Durchbruechen macht die Wand unbaubar.
  stegBefunde.sort((a, b) => a.g0 - b.g0);
  const buildable = invalidSegments.length === 0 && !stegBefunde.some((b) => b.unbaubar);  // strukturell; Versatz separat
  return {
    name, length_mm: lengthMm, height_mm: heightMm,
    grid_mm: GRID, course_mm: COURSE, thickness_mm: THICK, rod_mm: ROD_,
    N_grid: N, lagen: L,
    // #136 Das Aktivierungs-Flag der Ausgleichslage reist am Wandelement mit — aber NUR, wenn es
    // ausdruecklich gesetzt ist. Eine Wand ohne Ausgleichslage bekommt kein Feld, das es vorher
    // nicht gab (dieselbe Bahn wie die Overrides im Vorspannblock).
    ...(AUSGLEICH ? { ausgleichslage_aktiv: true } : {}),
    openings: openings.map(op => op.asDict()),
    steps: STEPS,
    // [G-10] Verzahnungsbereiche (optional, nur die validen)
    interlocks: IL.interlocks,
    sides: normSides(sides),
    prestress: PS,
    base_plate: basePlate, top_plate: topPlate,
    // [A-20]…[A-23] Frisch gerechnet bei JEDER Rechnung, nie eine gespeicherte Quelle.
    ausgleichspunkte,
    // [A-26] Ebenfalls frisch gerechnet bei JEDER Rechnung, nie eine gespeicherte Quelle.
    deckenanschlusspunkte,
    tension_columns: columns, bom,
    validation: {
      buildable, versatz_ok: versatzOk, versatz_violations: viol,
      tension_span_ok: spanOk, rigid_lagen: rigidLagen, invalid_segments: invalidSegments,
      zuschnitt_konflikte: zuschnittKonflikte,
      // [A-11] Blechstoesse, die auf einem Steinstoss der untersten Lage liegen, ein leerer
      // Vorratssatz sowie ein durch eine Aussparung entstandener, nach [A-29] unbaubarer
      // Kurzbereich — sichtbare Meldung, KEIN Baubarkeitsausschluss.
      blech_konflikte: bodenZerlegung.konflikte,
      // [A-30] Abgewiesene manuelle Aussparungsfelder — benannt, verworfen, nie verschoben.
      // Der Schluessel entsteht NUR im Fehlerfall.
      ...(AS.fehler.length ? { aussparung_fehler: AS.fehler } : {}),
      // [A-32] Bodenblech im Verband: Faelle zur manuellen Pruefung — benannt, KEIN
      // Baubarkeitsausschluss. Der Schluessel entsteht NUR im Befundfall.
      ...(vzHinweise.length ? { verzahnung_bodenblech: vzHinweise } : {}),
      // [A-10] (Felix Bauroth 08.12.2026) Jeder Bodenblech-Sonderzuschnitt — der Bereich geht
      // mit dem zulaessigen Satz nicht exakt auf — ist ein Pruefhinweis (Modul 1) und wird in
      // den Plaenen rot markiert. Er bleibt in der Stueckliste; KEIN Baubarkeitsausschluss.
      // Der Schluessel entsteht NUR im Befundfall.
      ...(bbSonder.length ? { bodenblech_sonderzuschnitte: bbSonder } : {}),
      // [V-2] Steine ohne Spannachse. Auto-Pfad: immer leer. Manuelle Achsen: echter Befund.
      ungehaltene_steine: ungehalteneSteine,
      // [V-15] Zwei Spannachsen direkt nebeneinander, nicht aufloesbar (Pruefhinweis „Achsen
      // nebeneinander", quittierbar). Der Schluessel entsteht NUR im Befundfall.
      ...(achsenNeben.length ? { achsen_nebeneinander: achsenNeben } : {}),
      // [G-12] Ungueltige/fehlerhafte Verzahnungsbereiche (sichtbare Warnung, kein Baubarkeitsausschluss)
      interlock_fehler: IL.fehler,
      // [A-17] Abgewiesene manuelle Zwischenspannpunkte — benannt, nicht angewandt, nie gerundet.
      // Der Schluessel entsteht NUR im Fehlerfall: eine Wand ohne Override soll kein Feld
      // bekommen, das es vorher nicht gab (das gilt fuer die Auto-Ableitung ebenso).
      ...(ZP.fehler.length ? { zwischenpunkt_fehler: ZP.fehler } : {}),
      // [Z-9] Rueckfall der festen Stangenfolge — der Schluessel entsteht NUR im Befundfall.
      ...(schemaRueckfall.length ? { stangenschema_rueckfall: schemaRueckfall } : {}),
      // [A-24] Abgewiesene manuelle Ausgleichspunkte — benannt, nicht angewandt, nie gerundet.
      // Der Schluessel entsteht auch hier NUR im Fehlerfall.
      ...(AG.fehler.length ? { ausgleich_fehler: AG.fehler } : {}),
      // [A-24] Pruefhinweis zu manuellen Ausgleichspunkten (Abstand > 350 mm, Achsmass < 25 mm) —
      // die Punkte gelten trotzdem. Der Schluessel entsteht NUR im Befundfall.
      ...(agAbstand.length ? { ausgleich_abstand: agAbstand } : {}),
      // [A-27] Abgewiesene manuelle Deckenanschlusspunkte — benannt, nicht angewandt, nie auf
      // eine Nachbarachse geschoben. Der Schluessel entsteht auch hier NUR im Fehlerfall.
      ...(DC.fehler.length ? { deckenanschluss_fehler: DC.fehler } : {}),
      // [A-26] Unerfuellbare 1125-mm-Vorgabe im Auto-Pfad — die Spannachsen selbst liegen dort
      // weiter auseinander. Benannt statt kaschiert; der Schluessel entsteht NUR im Fehlerfall.
      ...(dcLuecken.length ? { deckenanschluss_luecken: dcLuecken } : {}),
      // [A-26]/[A-27] Randfeld-Befunde (Feld 1 belegt / kein Anschluss in Feld 2–3) — in beiden
      // Pfaden, benannt statt verschoben. Der Schluessel entsteht NUR im Befundfall.
      ...(dcRand.length ? { deckenanschluss_rand: dcRand } : {}),
      // [A-26] Pruefhinweis der kurzen Wand (unter 3 Feldern, ein Anschluss in Feld 1) —
      // selbstbeschreibend (regel/grund/text); der Schluessel entsteht NUR im Befundfall, Waende
      // ab drei Feldern bleiben bit-gleich.
      ...(dcKurz.length ? { deckenanschluss_kurzwand: dcKurz } : {}),
      // [A-26] Zwei Anschluesse auf benachbarten Spannachsen (Fassung 2026-12-09) — Pruefhinweis in
      // Modul 1, nicht auf dem Blatt. Der Schluessel entsteht NUR im Befundfall.
      ...(dcAbstand.length ? { deckenanschluss_abstand: dcAbstand } : {}),
      // [A-34] Override-Befunde am oben offenen Durchbruch (Punkt darunter, Abstand darueber) —
      // benannt, nichts verschoben. Der Schluessel entsteht NUR im Befundfall.
      ...(dcDb.length ? { deckenanschluss_durchbruch: dcDb } : {}),
      // [G-22] Stege zwischen oben offenen Durchbruechen (2 Felder unbaubar, 3 Felder regulaer
      // geloest, 5 Felder, versetzte Unterkante) und Durchbrueche mit Steinen darueber („nicht
      // geregelt"). Die Schluessel entstehen NUR im Befundfall — ohne Durchbruch bit-gleich.
      ...(stegBefunde.length ? { durchbruch_stege: stegBefunde } : {}),
      ...(dbZu.length ? { durchbruch_nicht_oben_offen: dbZu.map(dbDict) } : {}),
      // [G-10] Nicht baubare Restbreiten durch Verzahnungsaussparung (z.B. 1 oder 4 Raster)
      interlock_invalid_segments: interlockInvalidSegments,
      // [G-21] T-Anschluss der durchlaufenden Wand: gewaehlte Variante je Bereich (mittig bzw.
      // wechselseitig, je volle Lage der Brueckenstein) und die Fehler, wenn keine Variante
      // aufgeht. Beide Felder NUR mit T-Anschluss — jede andere Wand bleibt bit-gleich.
      ...(tAnschluss ? { t_anschluss: tAnschluss, t_anschluss_fehler: tAnschlussFehler } : {}),
      // [G-18] Sonderzuschnitte der Ausgleichslage — je Steintyp ein Eintrag mit dem REALEN
      // Mass, der Stueckzahl und dem Pruefhinweis im Wortlaut. Das ist eine sichtbare
      // Meldung und KEIN Baubarkeitsausschluss: die Wand bleibt baubar, die Mengen bleiben
      // unveraendert, und eine Mindesthoehe gibt es nicht ([G-17]). Der Schluessel entsteht
      // NUR im Sonderfall — eine Wand ohne Ausgleichslage bekommt kein Feld, das es vorher
      // nicht gab.
      ...(ausgleichSonder.length ? { ausgleich_sonderzuschnitte: ausgleichSonder } : {}),
    },
    courses,
  };
}

export const isBuildable = (w) => !!w.validation.buildable;

export const REFERENCE_WALLS = {
  ref1_glatte_wand: ["ref1_glatte_wand", 1000, 2000, []],
  ref2_wand_tuer: ["ref2_wand_tuer", 2000, 2600, [new Opening(5, 11, 0, 10, "tuer")]],
  ref3_wand_fenster: ["ref3_wand_fenster", 2000, 2600, [new Opening(6, 10, 4, 10, "fenster")]],
};
// Die Referenzwaende sind ausdrueckliche SPANNBLECH OBEN-Faelle: ihre goldenen Fixtures tragen
// `top_connection: "blech"`. Der Wert wird hier AUSGESPROCHEN statt dem Default ueberlassen —
// sonst verschoebe ein spaeterer Wechsel des allgemeinen Defaults die Goldwerte still.
// Der Default in `normPrestress` bleibt davon unberuehrt.
export function buildReference(key) {
  const [name, l, h, ops] = REFERENCE_WALLS[key];
  return buildWall(name, l, h, ops, null, { top_connection: "blech" });
}
