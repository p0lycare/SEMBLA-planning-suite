// @ts-check
/**
 * SEMBLA Auslegungs-Engine — schliesst die Statik-Iterationsschleife (Modul 1).
 *
 * Enthaelt das vereinfachte, vorspann-abhaengige Auslegungs-Nachweismodell
 * (Biegung / Randdruck / Schub-Reibung) UND die Optimierungsschleife. Dieses
 * Modell ist bewusst getrennt vom ausfuehrlichen Schermer-Nachweis (Modul 3,
 * `sembla-statik`): hier wird nur so weit gerechnet, wie die Auto-Auslegung es
 * zum Optimieren braucht. Materialannahmen (f_cd, C_f,d, rho) sind Platzhalter,
 * vom Statiker/Polycare zu bestaetigen.
 *
 *   autoAuslegung(vorg)   optimiert Strangabstand (grob->fein) UND Vorspannkraft N
 *                         (min. Material), bis alle Nachweise erfuellt sind.
 *   nachweisPruefen(vorg) reiner Nachweis-Modus fuer eine feste Auslegung.
 *
 * Module bleiben rein/einbahnig; nur die Engine kennt die Schleife.
 * ES-Modul: laeuft im Browser (GH Pages) und in den Node-Tests per import.
 */
import { buildWall } from "./sembla-core.js";

// ==== Vereinfachtes Auslegungs-Nachweismodell ============================

/**
 * Vorspann-abhaengiger Biegenachweis (klaffende Fuge / Kernmoment) gegen Horizontallast.
 * Vertikal spannende Wand, gelenkig; Vorspannung erzeugt Druck sigma = N_ges/(L·t).
 * Widerstand (keine Zugspannung in der Lagerfuge): M_R = sigma·W, W = L·t²/6.
 * Einwirkung (Flaechenlast q ueber Hoehe H, Einfeldtraeger): M_Ed = q·L·H²/8.
 * p: H_m, L_m, t_m, qk_area (kN/m²), gammaQ, strands, force_kN (je Strang).
 */
export function vorspannBiegung(p) {
  const N_total = p.strands * (p.force_kN || 0);     // kN
  const A = p.L_m * p.t_m;                            // m²
  const sigma = A > 0 ? N_total / A : 0;             // kN/m² (Druckvorspannung)
  const W = p.L_m * p.t_m * p.t_m / 6;               // m³
  const M_R = sigma * W;                             // kNm
  const q = (p.gammaQ ?? 1.5) * p.qk_area;           // kN/m² (Bemessung)
  const M_Ed = q * p.L_m * p.H_m * p.H_m / 8;        // kNm
  return { sigma_kNm2: +sigma.toFixed(1), M_R: +M_R.toFixed(3), M_Ed: +M_Ed.toFixed(3),
           util: M_R > 0 ? +(M_Ed / M_R).toFixed(3) : Infinity, ok: M_Ed <= M_R + 1e-9 };
}

/** Randdruckspannung: sigma_max = N/A + M/W <= f_cd. p zusaetzlich: fcd_Nmm2. */
export function randDruck(p) {
  const N = p.strands * (p.force_kN || 0);           // kN
  const A = p.L_m * p.t_m;                            // m²
  const W = p.L_m * p.t_m * p.t_m / 6;               // m³
  const q = (p.gammaQ ?? 1.5) * p.qk_area;           // kN/m²
  const M = q * p.L_m * p.H_m * p.H_m / 8;           // kNm
  const sigma_kNm2 = (A > 0 ? N / A : 0) + (W > 0 ? M / W : 0);
  const sigma = sigma_kNm2 / 1000;                   // N/mm²
  const fcd = p.fcd_Nmm2 ?? 20.0;
  return { sigma_Nmm2: +sigma.toFixed(2), fcd, util: +(sigma / fcd).toFixed(3), ok: sigma <= fcd + 1e-9 };
}

/** Schub/Reibung in der Lagerfuge: V_Ed = q·L·H/2 <= Cf,d·(N + Eigengewicht). p zusaetzlich: cfd, rho. */
export function schubReibung(p) {
  const N = p.strands * (p.force_kN || 0);
  const G = (p.rho ?? 14.0) * p.t_m * p.L_m * p.H_m; // kN Eigengewicht
  const cfd = p.cfd ?? 0.6;
  const VR = cfd * (N + G);
  const q = (p.gammaQ ?? 1.5) * p.qk_area;
  const VEd = q * p.L_m * p.H_m / 2;
  return { V_Ed: +VEd.toFixed(2), V_R: +VR.toFixed(2), util: VR > 0 ? +(VEd / VR).toFixed(3) : Infinity, ok: VEd <= VR + 1e-9 };
}

/** Alle vorspann-abhaengigen Wandnachweise; liefert den massgebenden. */
export function nachweiseWand(p) {
  const biegung = vorspannBiegung(p), randdruck = randDruck(p), schub = schubReibung(p);
  let gov = { name: "biegung", util: biegung.util };
  if (randdruck.util > gov.util) gov = { name: "randdruck", util: randdruck.util };
  if (schub.util > gov.util) gov = { name: "schub", util: schub.util };
  return { checks: { biegung, randdruck, schub }, governing: gov, ok: biegung.ok && randdruck.ok && schub.ok };
}

// ==== Optimierungsschleife ================================================

const DEF_MAT = { fcd_Nmm2: 20.0, cfd: 0.6, rho: 14.0 };   // Platzhalter — vom Statiker/Polycare zu bestaetigen

function geomOf(w) { return { H_m: w.height_mm / 1000, L_m: w.length_mm / 1000, t_m: w.thickness_mm / 1000 }; }
function pruefe(w, vorg, N) {
  const m = { ...DEF_MAT, ...(vorg.material || {}) };
  return nachweiseWand({ ...geomOf(w), qk_area: vorg.load.qk_area, gammaQ: vorg.load.gammaQ,
    strands: w.tension_columns.filter(c => c.durchgehend).length, force_kN: N, ...m });
}
function stepsOf(vorg) { return vorg.steps || []; }
function interlocksOf(vorg) { return vorg.interlocks || []; }
// #136 Aktivierungs-Flag der oberen Ausgleichslage. Es liegt am WANDELEMENT (nicht im
// Vorspannblock) und muss — wie jedes andere Wandmerkmal — durch JEDE Iteration mitreisen:
// fiele es hier weg, rechnete der Core ab der ersten Iteration wieder mit dem 200-mm-Zwang und
// wiese dieselbe Wand ab, die Modul 1 eben noch gebaut hat. Nur ein ausdrueckliches `true`
// aktiviert; fehlt das Feld, bleibt alles bit-genau wie zuvor.
function ausgleichOf(vorg) { return vorg.ausgleichslage_aktiv === true; }
// #136 Kataloghoehen der Kimmsteine ([G-16]). Sie liegen — wie das Aktivierungs-Flag —
// NICHT im Vorspannblock, sondern sind eine Eigenschaft der Wand aus ihrer Produktauswahl
// ([P-13]), und sie muessen aus demselben Grund durch JEDE Iteration mitreisen: fielen sie hier
// weg, haelte der Core ab der ersten Iteration jeden Kimmstein fuer einen Sonderzuschnitt,
// obwohl der Katalog die Hoehe fuehrt. FEHLT das Feld, bleibt es `null`: dann passt keine Hoehe,
// und es wird keine erfunden ([P-9]).
function ausgleichHoehenOf(vorg) { return vorg.ausgleich_stein_hoehen_mm || null; }
// Prestress-Durchreiche: Hardware-Felder bleiben erhalten. `rod_lengths_mm` (der Satz der in
// Modul 1 gewaehlten Standardlaengen, [Z-1]) MUSS mitreisen — sonst fiele der Core bei jeder
// Auslegungs-Iteration auf den Einzelwert/Default zurueck und die Kombination waere unwirksam.
// Aus demselben Grund reisen `rod_rest_mm`/`rod_overhang_mm` ([Z-6]) mit: sonst verlöre jede
// Iteration das Reststueck am oberen Abschluss und die Stueckzahl waere eine andere.
// Und aus genau demselben Grund `blech_lengths_mm` ([A-10]): der Vorratssatz der in Modul 1
// gewaehlten Bodenblech-Standardlaengen bestimmt die Zerlegung in reale Teile. Faellt er in der
// Iteration weg, griffe der Core-Fallback der vollen Standardreihe — die Aufteilung nach der
// Auslegung waere dann eine andere als davor, mit Blechen, die niemand gewaehlt hat.
// Und zuletzt aus demselben Grund `zwischenpunkte_mm` ([A-17]): der in Modul 1 gesetzte
// Override der Zwischenspannpunkte bestimmt, welche Hoehen fuer eine Kopplung gesperrt sind
// ([Z-7]) — faellt er in der Iteration weg, rechnete der Core mit seiner Auto-Ableitung
// ([A-15]) weiter, und die gewaehlten Punkte waeren unwirksam. FEHLT das Feld, bleibt es
// `undefined` und damit kein Array: der Core setzt dann kein Feld, und der Auto-Weg bleibt
// bit-genau wie zuvor.
// Und aus demselben Grund `rod_fuss_offset_mm`/`rod_kopf_zuschlag_mm` (#92): die aus den
// gewaehlten Katalogprodukten abgeleiteten Einbaulagen bestimmen, wo die erste Stange beginnt
// und wieviel oben ueber der Steinkante zu bestuecken ist. Fielen sie in der Iteration weg,
// rechnete die Auslegung mit einem anderen Bedarf als die Anzeige davor.
// Und aus demselben Grund `ausgleich_override_mm` ([A-24]/#96): der in Modul 1 gesetzte Override
// der Ausgleichspunkte SPERRT die Verteilung nach [A-20]…[A-23]. Fiele er in der Iteration weg,
// rechnete der Core mit seiner Verteilung weiter, und die gesetzten Punkte waeren unwirksam —
// samt der daraus folgenden Stuecklistenmenge. FEHLT das Feld, bleibt es `undefined` und damit
// kein Array: der Core setzt dann kein Feld, und der Auto-Weg bleibt bit-genau wie zuvor.
// Und aus demselben Grund `deckenanschluss_grid` ([A-27]/#95): der in Modul 1 gesetzte Override
// der Deckenanschlusspunkte SPERRT die Verteilung nach [A-26]. Fiele er in der Iteration weg,
// rechnete der Core mit seiner Verteilung weiter, und die gesetzten Punkte waeren unwirksam.
// FEHLT das Feld, bleibt es `undefined` und damit kein Array: der Core setzt dann kein Feld,
// und der Auto-Weg bleibt bit-genau wie zuvor.
// Und aus demselben Grund `blech_dicke_mm`/`kopfblech_dicke_mm` ([A-1]): die aus den gewaehlten
// Katalogprodukten gelesenen Blechdicken. Sie gehen zwar in keine Rechnung ein, stehen aber im
// Ergebnis-Wandelement — fielen sie in der Iteration weg, traege das Element nach der Auslegung
// keine Dicke mehr und die Stueckliste wiese sie als offen aus, obwohl der Katalog sie fuehrt.
// Und aus demselben Grund `kupplung_sw_mm` (#97): die Schluesselweite des gewaehlten
// Kopplungsmutter-Produkts. Sie geht — wie die Blechdicken — in KEINE Rechnung ein und wird
// allein AUSGEWIESEN, damit die Ausgaben die Mutter spaeter masstaeblich zeichnen koennen, ohne
// den Katalog zu lesen ([D-1]). Genau deshalb ist diese Feldliste die Stolperstelle: sie baut
// `prestress` je Iteration NEU. Fiele das Feld hier weg, traege das Element nach der Auslegung
// keine Schluesselweite mehr, obwohl Modul 1 sie aus dem Katalog abgeleitet hat — und der
// Sammel-Editor des Geschosseditors, der ein gespeichertes `prestress` nur kopiert und ueber
// diesen Pfad neu rechnet, LOESCHTE sie bei jeder Sammelaenderung.
// Und aus demselben Grund `spannmutter_h_mm`/`spannmutter_sw_mm` (#97): Einbauhoehe und
// Schluesselweite des gewaehlten Spannmutter-Produkts. Die Schluesselweite geht — wie die der
// Kopplungsmutter und die Blechdicken — in KEINE Rechnung ein und wird allein AUSGEWIESEN,
// damit die Ausgaben die Mutter spaeter masstaeblich zeichnen koennen, ohne den Katalog zu
// lesen ([D-1]). Die HOEHE ist seit 07.12.2026 zusaetzlich ein Rechenwert ([Z-8]): der Core
// schlaegt sie ueber einer Spannplatte dem Stangenbedarf zu (Ueberstand ab Oberkante
// Spannmutter). Fielen sie hier weg, traege das Element nach der Auslegung keine Masse mehr,
// obwohl Modul 1 sie aus dem Katalog abgeleitet hat — und der Bedarf waere um die Mutterhoehe
// zu kurz.
// Und aus demselben Grund `spannplatte_b_mm` (#97): die BREITE der gewaehlten Spannplatte. Sie
// geht — wie die Schluesselweiten und die Blechdicken — in KEINE Rechnung ein und wird allein
// AUSGEWIESEN, damit die Ausgaben die Platte spaeter masstaeblich zeichnen koennen, ohne den
// Katalog zu lesen ([D-1]). Nicht zu verwechseln mit `rod_kopf_zuschlag_mm` (der DICKE derselben
// Platte), die oben als echter Rechenwert steht. Fiele die Breite hier weg, traege das Element
// nach der Auslegung keine mehr, obwohl Modul 1 sie aus dem Katalog abgeleitet hat — und der
// Sammel-Editor des Geschosseditors, der ein gespeichertes `prestress` nur kopiert und ueber
// diesen Pfad neu rechnet, LOESCHTE sie bei jeder Sammelaenderung.
// Und aus demselben Grund `zp_mutter_h_mm`/`zp_mutter_sw_mm` und `senkkopf_sw_mm` (#97):
// Einbauhoehe und Schluesselweite der MUTTER DES EINLEGEBLECHS und die Schluesselweite der
// SECHSKANTSCHRAUBE FUSS. Sie gehen — wie die uebrigen Schluesselweiten und die Blechdicken —
// in KEINE Rechnung ein und werden allein AUSGEWIESEN, damit die Ausgaben beide Teile spaeter
// masstaeblich zeichnen koennen, ohne den Katalog zu lesen ([D-1]). Fielen sie hier weg,
// traege das Element nach der Auslegung keine Masse mehr, obwohl Modul 1 sie aus dem Katalog
// abgeleitet hat. Seit 2026-10-07 ebenso `senkkopf_d_mm` (Schaft = Gewinde-Nenndurchmesser);
// die KOPFHOEHE ist kein Feld, sondern das feste Normmass `SPANN_MM.kopf_h_mm`.
// Und aus demselben Grund `einlegeblech_b_mm`: die BREITE des gewaehlten Einlegeblechs in
// Wandrichtung ([A-14]). Reines Ausweisungsmass ohne Rechenbeitrag — fiele es hier weg, traege
// das Element nach der Auslegung keine Breite mehr, und die Ausgaben zeichneten wieder das
// feste Symbolmass statt des Bauteils.
// Und aus demselben Grund `base_plate_aussparungen_grid` ([A-28]/#138): die in Modul 1 manuell
// gewaehlten Rasterfelder OHNE Bodenblech bestimmen, in welche Bereiche der Core das Bodenblech
// zerlegt ([A-29]) und welche Laenge und Teilezahl die Stueckliste fuehrt. Fiele das Feld in der
// Iteration weg, rechnete der Core mit durchgehendem Blech weiter, und die gewaehlten
// Aussparungen waeren unwirksam — samt der daraus folgenden Mengen. FEHLT das Feld, bleibt es
// `undefined` und damit kein Array: der Core setzt dann kein Feld, und der Weg ohne Aussparungen
// bleibt bit-genau wie zuvor.
// NICHT mitgereicht wird `start_axis_grid` (#104): [V-5] ist durch [V-3]/[V-11] abgeloest, der
// Core liest das Feld nicht mehr, und die Iteration gibt ihm folglich auch keines mehr vor.
function psOf(vorg, extra) { const p = vorg.prestress || {};
  return { ...extra, rod_mm: p.rod_mm, rod_lengths_mm: p.rod_lengths_mm, blech_mm: p.blech_mm,
           blech_lengths_mm: p.blech_lengths_mm,
           top_connection: p.top_connection, columns_grid: p.columns_grid,
           rod_rest_mm: p.rod_rest_mm, rod_overhang_mm: p.rod_overhang_mm,
           rod_fuss_offset_mm: p.rod_fuss_offset_mm,
           rod_kopf_zuschlag_mm: p.rod_kopf_zuschlag_mm,
           blech_dicke_mm: p.blech_dicke_mm, kopfblech_dicke_mm: p.kopfblech_dicke_mm,
           kupplung_sw_mm: p.kupplung_sw_mm,
           spannmutter_h_mm: p.spannmutter_h_mm, spannmutter_sw_mm: p.spannmutter_sw_mm,
           spannplatte_b_mm: p.spannplatte_b_mm,
           zp_mutter_h_mm: p.zp_mutter_h_mm, zp_mutter_sw_mm: p.zp_mutter_sw_mm,
           senkkopf_sw_mm: p.senkkopf_sw_mm, senkkopf_d_mm: p.senkkopf_d_mm,
           einlegeblech_b_mm: p.einlegeblech_b_mm,
           zwischenpunkte_mm: p.zwischenpunkte_mm,
           einlegeblech_reihe: p.einlegeblech_reihe,
           ausgleich_override_mm: p.ausgleich_override_mm,
           deckenanschluss_grid: p.deckenanschluss_grid,
           base_plate_aussparungen_grid: p.base_plate_aussparungen_grid }; }
function buildN(vorg, sp) {
  return buildWall(vorg.name, vorg.length_mm, vorg.height_mm, vorg.openings || [], vorg.sides, psOf(vorg, { max_span_grid: sp }), stepsOf(vorg), interlocksOf(vorg), ausgleichOf(vorg), ausgleichHoehenOf(vorg));
}

/** Optimierung: min. Material (zuerst Strangabstand grob, dann kleinste passende Kraft N). */
export function autoAuslegung(vorg) {
  const kand = vorg.kandidaten || [3, 2, 1];
  const fixedN = vorg.prestress && vorg.prestress.force_kN;
  const Nr = vorg.Nrange || { min: 10, max: 150, step: 5 };
  const Ns = fixedN != null ? [fixedN] : range(Nr.min, Nr.max, Nr.step);
  const log = []; let last = null;
  for (const sp of kand) {
    const w = buildN(vorg, sp); const strands = w.tension_columns.filter(c => c.durchgehend).length;
    let hit = null;
    for (const N of Ns) { const c = pruefe(w, vorg, N); last = { sp, strands, N, c }; if (c.ok) { hit = { N, c }; break; } }
    log.push({ max_span_grid: sp, strands, N: hit ? hit.N : null, util: hit ? hit.c.governing.util : (last ? last.c.governing.util : null), governing: hit ? hit.c.governing.name : null, ok: !!hit });
    if (hit) {
      const wf = buildWall(vorg.name, vorg.length_mm, vorg.height_mm, vorg.openings || [], vorg.sides, psOf(vorg, { max_span_grid: sp, force_kN: hit.N }), stepsOf(vorg), interlocksOf(vorg), ausgleichOf(vorg), ausgleichHoehenOf(vorg));
      wf.verification = { status: "geprüft", auslegung: { max_span_grid: sp, force_kN: hit.N, strands }, nachweise: hit.c.checks, governing: hit.c.governing, material: { ...DEF_MAT, ...(vorg.material || {}) }, iterationen: log.length };
      return { wandelement: wf, status: "konvergiert", iterationen: log };
    }
  }
  const wf = buildWall(vorg.name, vorg.length_mm, vorg.height_mm, vorg.openings || [], vorg.sides, psOf(vorg, { max_span_grid: kand[kand.length - 1], force_kN: last.N }), stepsOf(vorg), interlocksOf(vorg), ausgleichOf(vorg), ausgleichHoehenOf(vorg));
  wf.verification = { status: "nicht erfüllt", auslegung: { max_span_grid: last.sp, force_kN: last.N, strands: last.strands }, nachweise: last.c.checks, governing: last.c.governing, material: { ...DEF_MAT, ...(vorg.material || {}) }, iterationen: log.length };
  return { wandelement: wf, status: "nicht erfüllt", iterationen: log };
}

/** Nachweis-Modus: feste Auslegung (max_span_grid + force_kN) nur pruefen. */
export function nachweisPruefen(vorg) {
  const sp = (vorg.prestress && vorg.prestress.max_span_grid) || 3;
  const N = (vorg.prestress && vorg.prestress.force_kN) || 0;
  const w = buildWall(vorg.name, vorg.length_mm, vorg.height_mm, vorg.openings || [], vorg.sides, psOf(vorg, { max_span_grid: sp, force_kN: N }), stepsOf(vorg), interlocksOf(vorg), ausgleichOf(vorg), ausgleichHoehenOf(vorg));
  const c = pruefe(w, vorg, N);
  w.verification = { status: c.ok ? "geprüft" : "nicht erfüllt", auslegung: { max_span_grid: sp, force_kN: N, strands: w.tension_columns.filter(c => c.durchgehend).length }, nachweise: c.checks, governing: c.governing, material: { ...DEF_MAT, ...(vorg.material || {}) }, modus: "nachweis" };
  return { wandelement: w, status: c.ok ? "erfüllt" : "nicht erfüllt", nachweis: c };
}

function range(a, b, s) { const r = []; for (let v = a; v <= b + 1e-9; v += s) r.push(+v.toFixed(3)); return r; }
