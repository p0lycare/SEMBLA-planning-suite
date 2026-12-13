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
    masshilfe: 0.25, symbol: 1.0, blech: 0.31, stoss_haar: 0.37, verzahnung_mitte: 1.5 }),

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
    stange_sonder: "#ff9d23", stange_rest: "#e64980", stange_stoss: "#ffffff",
    kupplung: "#000000", einlegeblech: "#000000", schraube: "#5c3d1e", schraube_rand: "#ffffff",
    spannplatte: "#14559c", bodenblech: "#5b6673", bodenblech_rand: "#3a4350",
    blechstoss: "#ffffff", ausgleich: "#000000", deckenanschluss: "#000000", seitenanschluss: "#000000",
    // Bemassung
    mass: "#46505e", mass_text: "#000000", oeffnung: "#0e9aa7", lagennummer: "#8f96a0",
    achse: "#46505e",
    // Wandenden / Fugen / Verzahnung
    fuge_brandschutz: "#ff0000", fuge_stoss: "#676767", verzahnung: "#8b5cf6",
    verzahnung_mitte: "#a3a8ad",
    // Positionsplan
    pp_wand: "#d7dbe0", pp_wand_rand: "#000000", pp_blase: "#000000", pp_blase_f0: "#ffffff",
    pp_verzahnung: "#00ff18", pp_schraffur: "#000000",
  }),

  // --- Ansicht Wandmontageplan (Papier-mm, Masstab 1:20 fest) -------------------------
  ansicht: Object.freeze({
    masstab: 20,
    // Backup „Auf A3 einpassen“ (Felix 12.12.2026): gerundete Massstaebe, der kleinste passende gilt
    einpass_masstaebe: Object.freeze([20, 25, 30, 40, 50, 75, 100]),
    // Abstaende ausserhalb der Wand (ab Wandkante)
    lagennr_abstand: 4, oeffnung_hkette_abstand: 9, gesamt_hkette_abstand: 15,
    bauteil_text_abstand: 21,          // „ANGRENZENDES BAUTEIL“ (senkrecht)
    oeffnung_bkette_abstand: 7.7,      // Breitenmasse der Oeffnungen ueber der Wand
    decken_kette_abstand: 12,          // Kette der Deckenanschlussachsen ueber der Wand
    fuge_text_abstand: 23,             // Fugen-/Verzahnungsbeschriftung ueber der Wand
    blech_kette_abstand: 11,           // Bodenblechkette unter der Wand
    gesamt_kette_abstand: 16.8,        // Gesamtlaenge unter der Wand
    achsleiste_abstand: 21,            // Achsleiste (Symbole) unter der Wand
    achsnr_abstand: 26,                // Achsnummern unter der Wand
    achsnummer_ab: 1,                  // erste Achsnummer der Leiste (Vorlage: 1)
    fuge_breite: 2.4,                  // Schraffurstreifen an einem Wandende mit Fuge
    schraffur_abstand: 0.9,            // Linienabstand der Schraffuren
    massstrich: 1.15,                  // Laenge des senkrechten Teilstrichs einer Kette
    masstext_luft: 0.8,                // Abstand Text ↔ Masslinie
    pp_masstab_min: 25,                // Positionsplan: eingepasst, hoechstens 1:25
  }),

  // --- Symbole (Papier-mm, Geometrie nach Vorlage) ------------------------------------
  symbol: Object.freeze({
    // Kupplungsmutter: zwei Balken beidseits der Stange
    kupplung_b: 0.38, kupplung_h: 1.6, kupplung_luft: 0.47,
    // Einlegeblech: Vorlagengeometrie (Einheiten der Vorlage) × Massstab
    einlegeblech_sk: 0.3525,
    // Sechskantschraube Fuss: Vorlagengeometrie × Massstab
    schraube_sk: 0.341,
    // Spannplatte oben
    spannplatte_b: 6.0, spannplatte_h: 0.5,
    // Deckenanschluss: Linie oben + Kasten
    decken_linie_b: 10.0, decken_kasten_b: 3.1, decken_kasten_h: 4.2,
    // Ausgleichsplatte (Dreieck unter dem Bodenblech)
    ausgleich_b: 3.2, ausgleich_h: 2.0,
    // Achsleiste
    achse_h: 2.4, achse_t_b: 1.4, achse_leer_r: 0.4,
    // Bodenblech
    bodenblech_h: 1.2, blechstoss_b: 0.8,
    // Positionsplan: Nummernblase, Pfeil, Verzahnungsmarke
    blase_r: 2.35, blase_fs: 6.4, pfeil_l: 3.2, pfeil_spitze: 1.0, blase_abstand: 0.6,
    verzahnung_lw: 3.0, verzahnung_schenkel: 2.6,
    // T10 Winkel Seitenanschluss: L-Schenkel in der Lagerfuge / am Bauteil; der senkrechte
    // Schenkel steht mittig im Fugenstreifen (`ansicht.fuge_breite` / 2).
    sa_schenkel: 3.0, sa_h: 3.0, sa_versatz: 1.2,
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
 * Symbol-Zeichner: jeder liefert eine SVG-Zeichenkette (Teilmenge von `sembla-pdfvektor.js`)
 * an der Stelle (x, y) in Papier-mm. Massgebend ist allein die Stiltabelle.
 */
export const SYMBOL = Object.freeze({
  /** Kupplungsmutter am Stangenstoss bzw. am Fuss: zwei Balken, mittig auf y. */
  kupplung(x, y) {
    const S = PLANSTIL.symbol, F = PLANSTIL.farbe.kupplung;
    const h = S.kupplung_h, b = S.kupplung_b, l = S.kupplung_luft;
    return `<rect x="${_n(x - l - b)}" y="${_n(y - h / 2)}" width="${_n(b)}" height="${_n(h)}" fill="${F}"/>`
      + `<rect x="${_n(x + l)}" y="${_n(y - h / 2)}" width="${_n(b)}" height="${_n(h)}" fill="${F}"/>`;
  },
  /** Einlegeblech (Zwischenspannpunkt): Fluegel und Mutter; y = Lagerfuge. */
  einlegeblech(x, y) {
    const k = PLANSTIL.symbol.einlegeblech_sk, F = PLANSTIL.farbe.einlegeblech;
    // Vorlage: Breite 13,39, Fluegeloberkante 2,91 (= Lagerfuge), Mitte bei 6,72.
    const P = (pts) => pts.map(([u, v]) => `${_n(x + (u - 6.72) * k)},${_n(y + (v - 2.91) * k)}`).join(" ");
    const R = (u, v, w, h) => `<rect x="${_n(x + (u - 6.72) * k)}" y="${_n(y + (v - 2.91) * k)}" `
      + `width="${_n(w * k)}" height="${_n(h * k)}" fill="${F}"/>`;
    return `<polygon points="${P([[6, 2.91], [0, 2.91], [0, 6.19], [6, 3.53]])}" fill="${F}"/>`
      + `<polygon points="${P([[13.39, 6.19], [13.39, 2.91], [7.44, 2.91], [7.44, 3.51]])}" fill="${F}"/>`
      + R(4.59, 0, 1.19, 2.74) + R(7.61, 0, 1.19, 2.74);
  },
  /** Sechskantschraube am Fuss: Kopf unten (yKopf = Unterkante Kopf), Schaft nach oben. */
  schraube(x, yKopf) {
    const k = PLANSTIL.symbol.schraube_sk;
    const P = [[0.12, 7.38], [0.12, 5.65], [1.33, 5.65], [1.33, 0.12], [3, 0.12], [3, 5.65],
      [4.2, 5.65], [4.2, 7.38]].map(([u, v]) => `${_n(x + (u - 2.165) * k)},${_n(yKopf + (v - 7.38) * k)}`).join(" ");
    return `<polygon points="${P}" fill="${PLANSTIL.farbe.schraube}" stroke="${PLANSTIL.farbe.schraube_rand}" `
      + `stroke-width="${_n(pt(PLANSTIL.linie.fein) * 0.5)}"/>`;
  },
  /** Spannplatte am oberen Stangenende (y = Oberkante Wand / Segment). */
  spannplatte(x, y) {
    const S = PLANSTIL.symbol;
    return `<rect x="${_n(x - S.spannplatte_b / 2)}" y="${_n(y - S.spannplatte_h)}" width="${_n(S.spannplatte_b)}" `
      + `height="${_n(S.spannplatte_h)}" fill="${PLANSTIL.farbe.spannplatte}"/>`;
  },
  /** Deckenanschluss: Kasten auf der Spannplatte, Linie oben (y = Oberkante Spannplatte). */
  deckenanschluss(x, y) {
    const S = PLANSTIL.symbol, F = PLANSTIL.farbe.deckenanschluss, L = PLANSTIL.linie;
    const yo = y - S.decken_kasten_h;
    return `<rect x="${_n(x - S.decken_kasten_b / 2)}" y="${_n(yo)}" width="${_n(S.decken_kasten_b)}" `
      + `height="${_n(S.decken_kasten_h)}" fill="#ffffff" stroke="${F}" stroke-width="${_n(pt(L.mittel))}"/>`
      + `<line x1="${_n(x - S.decken_linie_b / 2)}" y1="${_n(yo)}" x2="${_n(x + S.decken_linie_b / 2)}" `
      + `y2="${_n(yo)}" stroke="${F}" stroke-width="${_n(pt(L.symbol))}"/>`;
  },
  /**
   * Winkel Seitenanschluss (T10, Felix Bauroth 13.12.2026): einfaches L. Waagrechter Schenkel
   * in der Lagerfuge (y) in die Wand, senkrechter im Fugenstreifen nach oben.
   * @param {number} x Stirnseite der Wand @param {number} y Lagerfuge @param {1|-1} aussen Richtung zum Bauteil
   */
  seitenanschluss(x, y, aussen) {
    const S = PLANSTIL.symbol, xv = x + aussen * S.sa_versatz;
    return `<polyline points="${_n(xv)},${_n(y - S.sa_h)} ${_n(xv)},${_n(y)} ${_n(x - aussen * S.sa_schenkel)},${_n(y)}" `
      + `fill="none" stroke="${PLANSTIL.farbe.seitenanschluss}" stroke-width="${_n(pt(PLANSTIL.linie.symbol))}" `
      + `stroke-linejoin="miter"/>`;
  },
  /** Ausgleichsplatte: Dreieck (Umriss), Spitze oben an y. */
  ausgleich(x, y) {
    const S = PLANSTIL.symbol;
    return `<polygon points="${_n(x)},${_n(y)} ${_n(x + S.ausgleich_b / 2)},${_n(y + S.ausgleich_h)} `
      + `${_n(x - S.ausgleich_b / 2)},${_n(y + S.ausgleich_h)}" fill="#ffffff" stroke="${PLANSTIL.farbe.ausgleich}" `
      + `stroke-width="${_n(pt(PLANSTIL.linie.fein))}"/>`;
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
  /** Achsleiste: Achse ohne Spannelement („○“). */
  achseLeer(x, y) {
    const S = PLANSTIL.symbol;
    return `<circle cx="${_n(x)}" cy="${_n(y + S.achse_h / 2)}" r="${_n(S.achse_leer_r)}" fill="none" `
      + `stroke="${PLANSTIL.farbe.achse}" stroke-width="${_n(pt(PLANSTIL.linie.fein))}"/>`;
  },
});
