// @ts-check
/**
 * SEMBLA Planstil — die EINE Stiltabelle des neuen Planlayouts (T6, Felix Bauroth 12.12.2026,
 * Vorlagen von Viktor: Wandmontageplan und Positionsplan).
 *
 * ZWECK. Farben, Linienstaerken, Schraffuren, Schriftgroessen, Blattraster und Symbole der
 * neuen Blaetter stehen an genau EINER Stelle. Der Blattbaustein `sembla-planlayout.js` liest
 * ausschliesslich von hier; eine Zahl oder Farbe, die dort als Literal steht, ist ein Fehler.
 *
 * WIRKUNG (Entscheid Felix 12.12.2026). Bis auf Weiteres wirkt die Tabelle NUR auf die neuen
 * Blaetter („Planlayout neu“ im Exportdialog von Modul 0). Modul 1, Geschossplan, Modul 7/9 und
 * der bisherige Zeichnungsexport (`sembla-zeichnungspdf.js`) behalten ihre eigenen Werte. Wer
 * die Tabelle spaeter fuer weitere Ausgaben uebernimmt, importiert sie dort — eine Kopie waere
 * Drift.
 *
 * EINHEITEN. Alles in Papier-mm; Linienstaerken stehen in pt (wie in der Vorlage) und werden
 * mit `pt()` umgerechnet. Schrift: vorerst Helvetica (PDF-Standardschrift von
 * `sembla-pdfvektor.js`), IBM Plex folgt spaeter (Felix 12.12.2026).
 *
 * Symbole: nachgezeichnet nach `…_Symbole.svg` der Vorlage (Deckenanschluss, Einlegeblech,
 * Kupplungsmutter, Sechskantschraube, Spannachse leer, Spannstabachse, Spannpunkt mit
 * Deckenanschluss, Ausgleichsplatte). Reine Geometrie, keine Projektdaten.
 *
 * ES-Modul, rein, ohne DOM.
 */

/** Papier-mm je Punkt (1 pt = 1/72 Zoll). */
export const MM_JE_PT = 25.4 / 72;
/** pt → Papier-mm. @param {number} v */
export const pt = (v) => v * MM_JE_PT;

/** Die Stiltabelle. Eingefroren — Aenderungen gehoeren HIER hinein, nicht an den Aufrufer. */
export const PLANSTIL = Object.freeze({
  // --- Linien (pt) — drei Stufen nach Vorlage: fein / mittel / stark --------------------
  linie: Object.freeze({ fein: 0.25, mittel: 0.5, stark: 1.42, rahmen: 0.5, rahmen_pp: 0.75,
    masshilfe: 0.25, symbol: 1.0, blech: 0.31, verzahnung_mitte: 1.5 }),

  // --- Strichmuster (Papier-mm) ---------------------------------------------------------
  strich: Object.freeze({ verzahnung_rand: "1.2 0.8", verzahnung_mitte: "2.14 2.14" }),

  // --- Schrift (pt) --------------------------------------------------------------------
  schrift: Object.freeze({ grund: 8, klein: 6, plantitel: 10, blatttitel: 12, achse: 6,
    zeile_faktor: 1.2 }),

  // --- Farben --------------------------------------------------------------------------
  farbe: Object.freeze({
    papier: "#ffffff", rahmen: "#999999", text: "#000000", text_tabelle: "#1c2430",
    // Steine (Ansicht)
    stein_i3: "#e3e6ea", stein_i2: "#a3a8ad", stein_rand: "#676767",
    // Gewindestangen: Standardlaengen kommen nach Rang aus `stueckFarbe()` (sembla-montage.js,
    // dieselbe Folge wie Modul 1); Sonderzuschnitt und Reststueck setzt die Vorlage hier.
    stange_sonder: "#ff9d23", stange_rest: "#e64980",
    kupplung: "#000000", einlegeblech: "#000000", schraube: "#5c3d1e", schraube_rand: "#ffffff",
    spannplatte: "#14559c", bodenblech: "#5b6673", bodenblech_rand: "#3a4350",
    blechstoss: "#ffffff", ausgleich: "#000000", deckenanschluss: "#000000", seitenanschluss: "#c00000",
    // Bemassung
    // T103 (Felix 17.12.2026): Masslinien und Masskanten schwarz statt grau (#46505e)
    mass: "#000000", mass_text: "#000000", oeffnung: "#0e9aa7", lagennummer: "#8f96a0",
    achse: "#46505e",
    // Wandenden / Fugen / Verzahnung
    fuge_brandschutz: "#ff0000", fuge_stoss: "#676767", verzahnung: "#8b5cf6",
    verzahnung_mitte: "#a3a8ad",
    // K3 (Felix 14.12.2026): geteilte (passive) Spannachse — Spannplatte und Deckenanschluss grau
    geteilt: "#9aa0a6",
    // K3: Ausgleichslage („besondere Lage“) ganz schraffiert, leicht deckend
    ausgleichslage: "#000000",  // K5 (Felix 14.12.2026): testweise schwarz statt orange
    // Positionsplan
    pp_wand: "#d7dbe0", pp_wand_rand: "#000000", pp_blase: "#000000", pp_blase_f0: "#ffffff",
    pp_verzahnung: "#00ff18", pp_schraffur: "#8c8c8c",
  }),

  // --- Ansicht Wandmontageplan (Papier-mm, Masstab 1:20 fest) -------------------------
  ansicht: Object.freeze({
    masstab: 20,
    // Backup „Auf A3 einpassen“ (Felix 12.12.2026): gerundete Massstaebe, der kleinste passende gilt
    einpass_masstaebe: Object.freeze([20, 25, 30, 40, 50, 75, 100]),
    // Abstaende ausserhalb der Wand (ab Wandkante)
    lagennr_abstand: 4, oeffnung_hkette_abstand: 9, gesamt_hkette_abstand: 15,
    bauteil_text_abstand: 21,          // „ANGRENZENDES BAUTEIL“ (senkrecht)
    bauteil_text_luft: 2.4,            // K2: Abstand Fugenstreifen ↔ Text „Angrenzendes Bauteil“
    oeffnung_bkette_abstand: 7.7,      // Breitenmasse der Oeffnungen ueber der Wand
    decken_kette_abstand: 12,          // Kette der Deckenanschlussachsen ueber der Wand
    fuge_text_abstand: 23,             // Fugen-/Verzahnungsbeschriftung ueber der Wand
    kopf_text_luft: 1.5,               // K3: Mindestabstand zweier Kopfbeschriftungen
    ausgleichslage_deckung: 0.35,      // K3/K5: Deckkraft der (schwarzen) Schraffur der Ausgleichslage
    ausgleichslage_hkette_abstand: 9,  // K3: Kette Ausgleichslage + Rest (links, innen)
    // K2: Kette der Ausgleichsbleche (Unterlegplatten); seit Felix 16.12.2026 Bundmass. T103
    // (Felix 17.12.2026): Zahlen waagrecht mittig UNTER dem Teilstrich; wuerden sich zwei Zahlen
    // zu nahe kommen, rueckt die zweite eine Zeile tiefer. Die Ketten darunter ruecken nach
    // (`ausgleichBundPlatz` in sembla-planlayout.js), der untere Rand reicht weiter aus.
    ausgleich_kette_abstand: 5.0,
    ausgleich_text_luft: 0.8,          // Masslinie ↔ Oberkante der Zahl
    ausgleich_kette_luft: 3.0,         // Grundlinie der untersten Zahl ↔ Oberkante Zahl der Spannblechkette (T103: mehr Luft wie Vorlage)
    bund_text_abstand: 2.0,            // T103: Mindestabstand zweier Zahlen nebeneinander
    blech_kette_abstand: 11,           // Kette Spannblech unten unter der Wand
    gesamt_kette_abstand: 16.8,        // Gesamtlaenge unter der Wand
    achsleiste_abstand: 21,            // Achsleiste (Symbole) unter der Wand
    achsnr_abstand: 26,                // Achsnummern unter der Wand
    achsnummer_ab: 1,                  // erste Achsnummer der Leiste (Vorlage: 1)
    // K2 (Felix 13.12.2026): Achsleiste = Lochraster des unteren Spannblechs (Zeichnungs-mm):
    // erstes Loch 61,5 mm von der Blechkante, dann alle 125 mm (`grid_mm`).
    loch_erstes_mm: 61.5,
    schraffur_abstand: 0.9,            // Linienabstand der Schraffuren
    massstrich: 1.15,                  // Laenge des senkrechten Teilstrichs einer Kette
    masstext_luft: 0.8,                // Abstand Text ↔ Masslinie
    pp_masstab_min: 25,                // Positionsplan: eingepasst, hoechstens 1:25
  }),

  // --- Bauteile der Wandansicht in ZEICHNUNGSMASS (mm am Bauteil, nicht Papier) ----------
  // Korrekturrunde 1 (Felix Bauroth 13.12.2026): Muttern, Kopplungsmuttern, Spannplatten,
  // Einlegebleche, Deckenanschluss, Ausgleichsplatten, Schrauben, Gewindestange, Bodenblech und
  // Winkel Seitenanschluss werden mit dem BLATTMASSSTAB skaliert — bei 1:40 („Auf A3 einpassen“)
  // passen sie genauso zur Wand wie bei 1:20. Die Werte sind die Vorlagengeometrie bei 1:20
  // (Papier-mm × 20); Schrift, Bemassung und Achsleiste bleiben in Blattgroesse.
  bauteil: Object.freeze({
    // Gewindestange (Strichbreite). K2: keine Haarlinie mehr am Stoss der Stuecke.
    stange_b: 10.0,
    // K2: das Spannstueck liegt VOR Spannplatte und Deckenanschluss und steht sichtbar ueber
    // die Spannplatte (Zeichnungs-mm ueber deren Oberkante, mindestens).
    spannstueck_ueber: 40.0,
    // Kupplungsmutter: zwei Balken beidseits der Stange
    kupplung_b: 7.6, kupplung_h: 32.0, kupplung_luft: 9.4,
    // Einlegeblech / Sechskantschraube: Vorlagengeometrie (Einheiten der Vorlage) × Faktor
    einlegeblech_sk: 7.05, schraube_sk: 6.82, schraube_luft: 12.0,
    // Spannplatte
    spannplatte_b: 120.0, spannplatte_h: 10.0,
    // Deckenanschluss: Linie oben + Kasten (Umriss, die Stange bleibt darin sichtbar)
    decken_linie_b: 200.0, decken_kasten_b: 62.0, decken_kasten_h: 84.0,
    // Ausgleichsplatte (Dreieck unter dem Bodenblech)
    ausgleich_b: 64.0, ausgleich_h: 40.0,
    // Bodenblech
    bodenblech_h: 24.0, blechstoss_b: 16.0,
    // Fugenstreifen an einem Wandende (traegt den Winkel Seitenanschluss)
    fuge_breite: 48.0,
    // T10 Winkel Seitenanschluss: L-Schenkel in der Lagerfuge / am Bauteil; der senkrechte
    // Schenkel steht mittig im Fugenstreifen (`fuge_breite` / 2).
    sa_schenkel: 60.0, sa_h: 60.0, sa_versatz: 24.0,
  }),

  // --- Abdeckbleche: Draufsicht und Vorbereitungsliste (T81, Felix 16.12.2026) -----------
  // Runde 2 nach Felix' „Darstellungsvorgabe final“ (16.12.2026): Blech nur Kontur + Kantlinie,
  // Schraube gruen, gesperrtes Loch rotes X, oberste Steinreihe 1:1 aus dem Wandmontageplan
  // darunter. Papier-mm bzw. pt (Schrift); Bauteilmasse (Kantlinie, Ø, Nut) in Zeichnungs-mm.
  abdeckblech: Object.freeze({
    farbe_schraube: "#0d8c38", farbe_gesperrt: "#d91a1f", farbe_loch: "#8c8c91",
    farbe_loch_gross: "#676767", farbe_blech_rand: "#000000",
    farbe_kein_loch: "#ffe6e0", farbe_kein_loch_rand: "#d91a1f", farbe_rot: "#d91a1f",
    farbe_auslassung_text: "#8a8f96", farbe_seite_grau: "#8a8f96", farbe_linie: "#c9ced4",
    masstab_seite: Object.freeze([20]),             // eigene Seite: 1:20 wie der Wandmontageplan
    wand_a3_max_mm: 7500,                            // bis zu dieser Wandlaenge bleibt die Seite A3
    // Bauteil (Zeichnungs-mm): Kantlinie vom Rand, Lochreihe in der Mitte des Randstreifens,
    // grosse Loecher Ø 11 im Raster des Spannblechs (erstes 61,5 mm, `ansicht.loch_erstes_mm`)
    kante_mm: 15, loch_gross_d_mm: 11, nut_abstand_mm: 12, tiefe_mm: 125,
    // Symbole (Papier-mm)
    schraube_r: 0.75, loch_r: 0.3, kreuz: 0.45,
    nr_fs: 8, pos_fs: 6, klein_fs: 5, titel_fs: 10,
    kopf_h: 13.0,                                    // Titel + Untertitel
    kette_h: 5.0,                                    // Masskette der Blechlaengen ueber den Blechen
    nr_h: 4.2,                                       // Nummer + Dreieck ueber dem Blech
    pos_h: 6.0,                                      // Blechunterkante → Oberkante Steinreihe (Positionszahlen)
    nut_tief: 0.35,                                  // gruene Linie reicht so weit (Anteil) in die Steinreihe
    gesamt_h: 5.0, vorderseite_h: 7.0,
    tab_zeile: 6.0, tab_kopf: 5.0,
    // Blech | Laenge | je Seite | Positionen | gesamt | Hinweis (eigene Seite: auf die Feldbreite gestreckt)
    tab_spalten: Object.freeze([18, 22, 30, 44, 28, 70]),
    luft: 5.0, block_rand: 6.0, abschnitt_luft: 12.0,
    // eigene Seite (A3 hat Platz): Luft unter dem Kopf, vor der Liste, vor der Zeichenerklaerung
    seite_luft: Object.freeze([12.0, 17.0, 30.0]),
    legende_zeile: 5.0,
  }),

  // --- Symbole in Blattgroesse (Papier-mm) ---------------------------------------------
  symbol: Object.freeze({
    // Achsleiste
    achse_h: 2.4, achse_t_b: 1.4, achse_leer_r: 0.4,
    // Positionsplan: Nummernblase, Pfeil, Verzahnungsmarke
    blase_r: 2.35, blase_fs: 6.4, pfeil_l: 3.2, pfeil_spitze: 1.0, blase_abstand: 0.6,
    verzahnung_lw: 3.0, verzahnung_schenkel: 2.6,
    // K2: Verzahnungsmarke folgt der Geometrie (T/L): Schenkel je Seite = Wanddicke × Faktor
    verzahnung_arm: 1.0,
  }),

  // --- Blattraster (Papier-mm), ausgemessen aus den Leer-Vorlagen --------------------
  blatt: Object.freeze({
    hoehe: 297,                         // A3-Hoehe; die Breite waechst beim Wandmontageplan
    breite_a3: 420,
    rand_links: 19.7, rand_rechts: 9.6, rand_oben: 10.0, rand_unten: 10.0,
    luecke: 5.0,                        // Abstand Zeichenfeld ↔ Stueckliste
    kopf_h: 7.3,                        // Kopfzeile im Zeichenfeld (Linie bei +7,3)
    stueckliste_b: 88.3, stueckliste_fuss_h: 18.9,
    unten_h: 50.1, unten_luecke: 5.1,    // untere Reihe (Legende, Hinweise, Schriftfeld)
    legende_b: 118.7, hinweise_b: 84.0, schriftfeld_b: 179.0, kasten_luecke: 4.5,
    ecke_r: 1.0, logo_b: 23.8,        // Platz fuer das spaetere Logo im Feld Planverfasser
    // K2: Kasten-Ueberschrift („Zeichenerklärung“, „Hinweise“): Innenabstand links = oben
    kasten_innen: 2.9, kasten_titel_luft: 2.0,
    // Schriftfeld: Zeilenhoehen und Spaltengrenzen (ab linker Kante des Schriftfelds)
    sf_zeilen: Object.freeze([20.0, 10.0, 10.0, 10.1]),
    sf_z1: Object.freeze([0, 38.5, 102.6]),           // Bauvorhaben | Bauherr | Planverfasser
    sf_z2: Object.freeze([0, 61.0]),                   // Plantitel | Wandart
    sf_z34: Object.freeze([0, 38.5, 61.0, 83.3, 99.0]), // Planinhalt | Plan-Nr. | Index | Blatt | Format
    // Stueckliste: Zeilen
    sl_zeile: 5.0, sl_symbol_x: 2.0, sl_text_x: 7.4, sl_menge_rechts: 5.4, sl_gruppe_luft: 2.0,
  }),
});

// ------------------------------------------------------------------ Symbole

const _n = (v) => (Math.round((Number.isFinite(v) ? v : 0) * 1000) / 1000).toString();

/**
 * Bezugsmassstab der Bauteilsymbole in Stueckliste und Legende: Papier-mm je Zeichnungs-mm bei
 * 1:20 (dort sind die Symbole so gross wie in der Vorlage).
 */
export const M_BEZUG = 1 / PLANSTIL.ansicht.masstab;

/**
 * Strichbreite eines Bauteilsymbols (pt-Wert der Vorlage bei 1:20) im Blattmassstab `m`;
 * nie duenner als die feine Linie, damit es im Druck nicht verschwindet.
 * @param {number} ptWert @param {number} m Papier-mm je Zeichnungs-mm
 */
export function bauteilStrich(ptWert, m = M_BEZUG) {
  return Math.max(pt(PLANSTIL.linie.fein) * 0.5, pt(ptWert) * m / M_BEZUG);
}

/**
 * Symbol-Zeichner: jeder liefert eine SVG-Zeichenkette (Teilmenge von `sembla-pdfvektor.js`)
 * an der Stelle (x, y) in Papier-mm. Massgebend ist allein die Stiltabelle.
 *
 * BAUTEILE (Kupplungsmutter, Einlegeblech, Schraube, Spannplatte, Deckenanschluss, Winkel
 * Seitenanschluss, Ausgleichsplatte) sind in Zeichnungsmass definiert (`PLANSTIL.bauteil`)
 * und nehmen als letzten Parameter `m` = Papier-mm je Zeichnungs-mm (1 / Massstab); ohne
 * Angabe gilt 1:20 (Stueckliste, Legende). Die Achsleisten-Zeichen sind Blattzeichen wie
 * Schrift und skalieren nicht.
 */
export const SYMBOL = Object.freeze({
  /** Kupplungsmutter am Stangenstoss bzw. am Fuss: zwei Balken, mittig auf y. */
  kupplung(x, y, m = M_BEZUG) {
    const S = PLANSTIL.bauteil, F = PLANSTIL.farbe.kupplung;
    const h = S.kupplung_h * m, b = S.kupplung_b * m, l = S.kupplung_luft * m;
    return `<rect x="${_n(x - l - b)}" y="${_n(y - h / 2)}" width="${_n(b)}" height="${_n(h)}" fill="${F}"/>`
      + `<rect x="${_n(x + l)}" y="${_n(y - h / 2)}" width="${_n(b)}" height="${_n(h)}" fill="${F}"/>`;
  },
  /** Einlegeblech (Zwischenspannpunkt): Fluegel und Mutter; y = Lagerfuge. */
  einlegeblech(x, y, m = M_BEZUG) {
    const k = PLANSTIL.bauteil.einlegeblech_sk * m, F = PLANSTIL.farbe.einlegeblech;
    // Vorlage: Breite 13,39, Fluegeloberkante 2,91 (= Lagerfuge), Mitte bei 6,72.
    const P = (pts) => pts.map(([u, v]) => `${_n(x + (u - 6.72) * k)},${_n(y + (v - 2.91) * k)}`).join(" ");
    const R = (u, v, w, h) => `<rect x="${_n(x + (u - 6.72) * k)}" y="${_n(y + (v - 2.91) * k)}" `
      + `width="${_n(w * k)}" height="${_n(h * k)}" fill="${F}"/>`;
    return `<polygon points="${P([[6, 2.91], [0, 2.91], [0, 6.19], [6, 3.53]])}" fill="${F}"/>`
      + `<polygon points="${P([[13.39, 6.19], [13.39, 2.91], [7.44, 2.91], [7.44, 3.51]])}" fill="${F}"/>`
      + R(4.59, 0, 1.19, 2.74) + R(7.61, 0, 1.19, 2.74);
  },
  /** Sechskantschraube am Fuss: Kopf unten (yKopf = Unterkante Kopf), Schaft nach oben. */
  schraube(x, yKopf, m = M_BEZUG) {
    const k = PLANSTIL.bauteil.schraube_sk * m;
    const P = [[0.12, 7.38], [0.12, 5.65], [1.33, 5.65], [1.33, 0.12], [3, 0.12], [3, 5.65],
      [4.2, 5.65], [4.2, 7.38]].map(([u, v]) => `${_n(x + (u - 2.165) * k)},${_n(yKopf + (v - 7.38) * k)}`).join(" ");
    return `<polygon points="${P}" fill="${PLANSTIL.farbe.schraube}" stroke="${PLANSTIL.farbe.schraube_rand}" `
      + `stroke-width="${_n(pt(PLANSTIL.linie.fein) * 0.5 * m / M_BEZUG)}"/>`;
  },
  /** Spannplatte am oberen Stangenende (y = Oberkante Wand / Segment). */
  spannplatte(x, y, m = M_BEZUG, farbe = PLANSTIL.farbe.spannplatte) {
    const S = PLANSTIL.bauteil, b = S.spannplatte_b * m, h = S.spannplatte_h * m;
    return `<rect x="${_n(x - b / 2)}" y="${_n(y - h)}" width="${_n(b)}" `
      + `height="${_n(h)}" fill="${farbe}"/>`;
  },
  /** Spannplatte unter einem Segment, das auf einer Spannplatte steht (y = Segmentfuss). */
  spannplatteUnten(x, y, m = M_BEZUG) {
    return SYMBOL.spannplatte(x, y + PLANSTIL.bauteil.spannplatte_h * m, m);
  },
  /**
   * Deckenanschluss: Kasten auf der Spannplatte, Linie oben (y = Oberkante Spannplatte). Der
   * Kasten ist nur Umriss — das Spannstueck darin bleibt sichtbar wie an jeder Achse (Vorlage
   * Gefuellt_01; Korrekturrunde 1, Felix 13.12.2026).
   */
  deckenanschluss(x, y, m = M_BEZUG, F = PLANSTIL.farbe.deckenanschluss) {
    const S = PLANSTIL.bauteil, L = PLANSTIL.linie;
    const kb = S.decken_kasten_b * m, kh = S.decken_kasten_h * m, lb = S.decken_linie_b * m;
    const yo = y - kh;
    return `<rect x="${_n(x - kb / 2)}" y="${_n(yo)}" width="${_n(kb)}" `
      + `height="${_n(kh)}" fill="none" stroke="${F}" stroke-width="${_n(bauteilStrich(L.mittel, m))}"/>`
      + `<line x1="${_n(x - lb / 2)}" y1="${_n(yo)}" x2="${_n(x + lb / 2)}" `
      + `y2="${_n(yo)}" stroke="${F}" stroke-width="${_n(bauteilStrich(L.symbol, m))}"/>`;
  },
  /**
   * Winkel Seitenanschluss (T10, Felix Bauroth 13.12.2026): einfaches L. Waagrechter Schenkel
   * in der Lagerfuge (y) in die Wand, senkrechter im Fugenstreifen nach oben.
   * @param {number} x Stirnseite der Wand @param {number} y Lagerfuge @param {1|-1} aussen Richtung zum Bauteil
   * @param {number} [m] Papier-mm je Zeichnungs-mm
   */
  seitenanschluss(x, y, aussen, m = M_BEZUG) {
    const S = PLANSTIL.bauteil, xv = x + aussen * S.sa_versatz * m;
    return `<polyline points="${_n(xv)},${_n(y - S.sa_h * m)} ${_n(xv)},${_n(y)} ${_n(x - aussen * S.sa_schenkel * m)},${_n(y)}" `
      + `fill="none" stroke="${PLANSTIL.farbe.seitenanschluss}" stroke-width="${_n(bauteilStrich(PLANSTIL.linie.symbol * 1.8, m))}" `
      + `stroke-linejoin="miter"/>`;
  },
  /** Ausgleichsplatte: Dreieck (Umriss), Spitze oben an y. */
  ausgleich(x, y, m = M_BEZUG) {
    const S = PLANSTIL.bauteil, b = S.ausgleich_b * m, h = S.ausgleich_h * m;
    return `<polygon points="${_n(x)},${_n(y)} ${_n(x + b / 2)},${_n(y + h)} `
      + `${_n(x - b / 2)},${_n(y + h)}" fill="#ffffff" stroke="${PLANSTIL.farbe.ausgleich}" `
      + `stroke-width="${_n(bauteilStrich(PLANSTIL.linie.fein, m))}"/>`;
  },
  /** Achsleiste: Achse mit Spannelement („I“), y = Oberkante des Zeichens. */
  achseSpann(x, y) {
    const S = PLANSTIL.symbol;
    return `<line x1="${_n(x)}" y1="${_n(y)}" x2="${_n(x)}" y2="${_n(y + S.achse_h)}" `
      + `stroke="${PLANSTIL.farbe.achse}" stroke-width="${_n(pt(PLANSTIL.linie.symbol))}"/>`;
  },
  /** Achsleiste: Achse mit Spannelement und Deckenanschluss („T“). */
  achseDecke(x, y) {
    const S = PLANSTIL.symbol;
    return SYMBOL.achseSpann(x, y)
      + `<line x1="${_n(x - S.achse_t_b / 2)}" y1="${_n(y)}" x2="${_n(x + S.achse_t_b / 2)}" y2="${_n(y)}" `
      + `stroke="${PLANSTIL.farbe.achse}" stroke-width="${_n(pt(PLANSTIL.linie.symbol))}"/>`;
  },
  /** Achsleiste: Achse ohne Spannelement („○“ = leeres Loch im Bodenblech). */
  achseLeer(x, y) {
    const S = PLANSTIL.symbol;
    return `<circle cx="${_n(x)}" cy="${_n(y + S.achse_h / 2)}" r="${_n(S.achse_leer_r)}" fill="none" `
      + `stroke="${PLANSTIL.farbe.achse}" stroke-width="${_n(pt(PLANSTIL.linie.fein))}"/>`;
  },
});
