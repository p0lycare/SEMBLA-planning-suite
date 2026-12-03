// SEMBLA — Grenzwerte für Durchbrüche ([G-20], Felix Bauroth 01.12.2026, Todoist „Warnungen bei
// Durchbrüchen").
//
// Ein DURCHBRUCH ist eine zusammenhängende Gruppe in Modul 1 gezeichneter Zellen
// (`voidOpenings`), im Wandelement ein `openings`-Eintrag mit `art: 'durchbruch'` — gemessen am
// umschließenden Rechteck: Felder [g0, g1) à 125 mm, Lagen [l0, l1). Türen, Fenster,
// Staffelungen und Verzahnungen spielen für diese Regeln KEINE Rolle. Die Wandenden liegen bei
// 0 und N (Feldanzahl der Wand).
//
// Regeln (der Grenzwert selbst ist zulässig, gewarnt wird erst darüber bzw. darunter):
//   rand    — waagerechter Abstand zum Wandanfang (g0) bzw. Wandende (N − g1) < 3 Felder (375 mm).
//             Zu Wandfuß und Wandkopf gibt es keinen Mindestabstand.
//   abstand — waagerechter lichter Abstand zweier Durchbrüche < 3 Felder, EGAL in welcher Lage sie
//             liegen (auch übereinander oder versetzt); waagerechte Überlappung ist ein Verstoß.
//   breite  — g1 − g0 > 6 Felder (750 mm).
//   hoehe   — l1 − l0 > 2 Lagen (gezählt in Lagen, nicht in mm — die Ausgleichslage zählt als Lage).
//
// Ein Verstoß ist ein PRÜFHINWEIS nach [P-25] (quittierbar „geprüft"), KEIN Baubarkeitsausschluss.
// Diese Datei ist die EINZIGE Stelle der Regel: Modul 1 (Warnliste) und der Geschossplan
// (Kennzeichnung, rote Wand) lesen sie über `sembla-pruefhinweise.js`. Rein und DOM-frei.

/** Grenzwerte in Feldern (125 mm) bzw. Lagen. */
export const DURCHBRUCH_GRENZEN = Object.freeze({
  rand_min_felder: 3, abstand_min_felder: 3, breite_max_felder: 6, hoehe_max_lagen: 2,
});
const FELD_MM = 125;

const istDurchbruch = o => o && o.art === "durchbruch"
  && [o.g0, o.g1, o.l0, o.l1].every(Number.isInteger) && o.g1 > o.g0 && o.l1 > o.l0 && o.g0 >= 0 && o.l0 >= 0;

/** Feldanzahl N der Wand aus dem Wandelement (`N_grid`, sonst Länge / 125). */
export function feldanzahl(w) {
  if (!w) return 0;
  const n = Number(w.N_grid);
  if (Number.isInteger(n) && n > 0) return n;
  const l = Number(w.length_mm);
  return Number.isFinite(l) && l > 0 ? Math.round(l / FELD_MM) : 0;
}

/** Die Durchbrüche eines Wandelements, nach g0/g1/l0 sortiert: `[{g0,g1,l0,l1}]`. */
export function durchbrueche(w) {
  const ops = w && Array.isArray(w.openings) ? w.openings : [];
  return ops.filter(istDurchbruch).map(o => ({ g0: o.g0, g1: o.g1, l0: o.l0, l1: o.l1 }))
    .sort((a, b) => a.g0 - b.g0 || a.g1 - b.g1 || a.l0 - b.l0 || a.l1 - b.l1);
}

/**
 * Die Regelverstöße einer Liste von Durchbrüchen in einer Wand mit N Feldern.
 * @param {{g0:number,g1:number,l0:number,l1:number}[]} liste
 * @param {number} N Feldanzahl der Wand (Wandenden bei 0 und N)
 * @returns {{regel:'rand'|'abstand'|'breite'|'hoehe', durchbrueche:object[], ist:number,
 *            grenze:number, seite?:'anfang'|'ende'}[]}
 */
export function durchbruchVerstoesse(liste, N) {
  const G = DURCHBRUCH_GRENZEN, aus = [];
  const db = (liste || []).filter(d => d && [d.g0, d.g1, d.l0, d.l1].every(Number.isInteger));
  for (const d of db) {
    const k = { g0: d.g0, g1: d.g1, l0: d.l0, l1: d.l1 };
    if (d.g0 < G.rand_min_felder)
      aus.push({ regel: "rand", seite: "anfang", durchbrueche: [k], ist: d.g0, grenze: G.rand_min_felder });
    if (Number.isInteger(N) && N - d.g1 < G.rand_min_felder)
      aus.push({ regel: "rand", seite: "ende", durchbrueche: [k], ist: N - d.g1, grenze: G.rand_min_felder });
    if (d.g1 - d.g0 > G.breite_max_felder)
      aus.push({ regel: "breite", durchbrueche: [k], ist: d.g1 - d.g0, grenze: G.breite_max_felder });
    if (d.l1 - d.l0 > G.hoehe_max_lagen)
      aus.push({ regel: "hoehe", durchbrueche: [k], ist: d.l1 - d.l0, grenze: G.hoehe_max_lagen });
  }
  // Abstand: jedes Paar, unabhängig von der Lage. Lichter Abstand = Lücke zwischen den
  // Feldbereichen; negativ, wenn sie sich waagerecht überlappen.
  for (let i = 0; i < db.length; i++) for (let j = i + 1; j < db.length; j++) {
    const a = db[i], b = db[j];
    const licht = Math.max(a.g0, b.g0) - Math.min(a.g1, b.g1);
    if (licht < G.abstand_min_felder)
      aus.push({ regel: "abstand", durchbrueche: [a, b].map(d => ({ g0: d.g0, g1: d.g1, l0: d.l0, l1: d.l1 })),
        ist: licht, grenze: G.abstand_min_felder });
  }
  return aus;
}

/** Alle Durchbrüche und ihre Verstöße aus einem Wandelement. [G-22]: Ist ein Steg mit 2 Feldern
 *  zwischen zwei oben offenen Durchbrüchen ein Baubarkeitsfehler, entfällt für genau dieses Paar
 *  der Abstandshinweis (b) — keine Doppelmeldung. */
export function durchbruchPruefung(w) {
  const liste = durchbrueche(w);
  const unbaubar = stegBefunde(w).filter(b => b.unbaubar).map(b => paarKey(b.links, b.rechts));
  const verstoesse = durchbruchVerstoesse(liste, feldanzahl(w)).filter(v => !(v.regel === "abstand"
    && unbaubar.includes(paarKey(v.durchbrueche[0], v.durchbrueche[1]))));
  return { durchbrueche: liste, verstoesse };
}

/** Stabile Hinweisart eines Verstoßes (je Verstoß eine eigene Art, einzeln quittierbar). */
export function verstossArt(v) {
  const pos = v.durchbrueche.map(d => `${d.g0}-${d.g1}-${d.l0}-${d.l1}`).join("+");
  return `g20_durchbruch_${v.regel}${v.seite ? "_" + v.seite : ""}:${pos}`;
}

const felder = n => `${n} ${Math.abs(n) === 1 ? "Feld" : "Felder"} (${n * FELD_MM} mm)`;
const lagen = n => `${n} ${n === 1 ? "Lage" : "Lagen"}`;
/** Position eines Durchbruchs: Raster g0–g1 (Kanten), Lagen 1-basiert wie in Modul 1. */
export function durchbruchPos(d) {
  const lg = d.l1 - d.l0 === 1 ? `Lage ${d.l0 + 1}` : `Lage ${d.l0 + 1}–${d.l1}`;
  return `Raster ${d.g0}–${d.g1}, ${lg}`;
}

/** Wortlaut eines Verstoßes für die Warnliste. */
export function verstossText(v) {
  const G = DURCHBRUCH_GRENZEN;
  const d = v.durchbrueche[0];
  switch (v.regel) {
    case "rand":
      return `⚠ Durchbruch [G-20] ${durchbruchPos(d)}: Abstand zum Wand${v.seite === "ende" ? "ende" : "anfang"} `
        + `${felder(v.ist)} — mindestens ${felder(G.rand_min_felder)}.`;
    case "breite":
      return `⚠ Durchbruch [G-20] ${durchbruchPos(d)}: Breite ${felder(v.ist)} — höchstens ${felder(G.breite_max_felder)}.`;
    case "hoehe":
      return `⚠ Durchbruch [G-20] ${durchbruchPos(d)}: Höhe ${lagen(v.ist)} — höchstens ${lagen(G.hoehe_max_lagen)}.`;
    case "abstand": {
      const b = v.durchbrueche[1];
      const was = v.ist < 0 ? `überlappen sich waagerecht um ${felder(-v.ist)}`
        : v.ist === 0 ? "stoßen waagerecht aneinander (lichter Abstand 0 mm)"
        : `waagerechter lichter Abstand ${felder(v.ist)}`;
      return `⚠ Durchbrüche [G-20] ${durchbruchPos(d)} und ${durchbruchPos(b)}: ${was} — mindestens `
        + `${felder(G.abstand_min_felder)}, auch bei Durchbrüchen in verschiedenen Lagen.`;
    }
    default: return `⚠ Durchbruch [G-20]: Regelverstoß ${v.regel}.`;
  }
}

// ---------------------------------------------------------------------------------------------
// [G-22] Steg zwischen oben offenen Durchbrüchen und „nicht oben offen" (Felix Bauroth 02.12.2026).
// Anders als [G-20] hängen diese Befunde am gerechneten VERBAND (oben offen = keine Steinreihe
// darüber, genau ein i3 je Steglage, Achsen im Steg) und kommen deshalb aus dem Rechenkern:
// `validation.durchbruch_stege` und `validation.durchbruch_nicht_oben_offen`. Hier stehen nur
// Hinweisart und Wortlaut — an derselben Stelle wie [G-20].

const posKey = d => `${d.g0}-${d.g1}-${d.l0}-${d.l1}`;
const paarKey = (a, b) => posKey(a) + "+" + posKey(b);

/** Steg-Befunde des Rechenkerns ([G-22]); `unbaubar` = Baubarkeitsfehler (2 Felder). */
export function stegBefunde(w) {
  const v = w && w.validation;
  return v && Array.isArray(v.durchbruch_stege) ? v.durchbruch_stege : [];
}

/** Durchbrüche mit Steinen darüber ([G-22]: nicht geregelt). */
export function nichtObenOffen(w) {
  const v = w && w.validation;
  return v && Array.isArray(v.durchbruch_nicht_oben_offen) ? v.durchbruch_nicht_oben_offen : [];
}

/** Stabile Hinweisart eines Steg-Befunds (je Steg eine eigene Art, einzeln quittierbar). */
export function stegArt(b) { return `g22_steg_${b.grund}:${paarKey(b.links, b.rechts)}`; }
/** Stabile Hinweisart „nicht oben offen". */
export function nichtObenOffenArt(d) { return `g22_nicht_oben_offen:${posKey(d)}`; }

/** Wortlaut eines Steg-Befunds. */
export function stegText(b) {
  const zw = `Steg [G-22] zwischen den Durchbrüchen ${durchbruchPos(b.links)} und ${durchbruchPos(b.rechts)}`;
  switch (b.grund) {
    case "zwei_felder":
      return `⚠ ${zw}: ${felder(b.breite_grid)} — nicht baubar (ein i2 zwischen zwei oben offenen `
        + `Durchbrüchen). Durchbrüche verschieben.`;
    case "drei_felder_regulaer":
      return `⚠ ${zw}: ${felder(b.breite_grid)} — Steg 3 Felder regulär gelöst (`
        + (b.ursache === "kein_i3" ? "im Steg liegt nicht genau ein i3 je Lage"
          : "[V-2]/[V-4] verlangen trotz Mittelachse eine weitere Achse im Steg")
        + `), statt einer Mittelachse [V-13]. Spannachsen prüfen.`;
    case "fuenf_felder":
      return `⚠ ${zw}: ${felder(b.breite_grid)} — I2 am Durchbruch, Durchbruch verschieben.`;
    case "versetzt":
      return `⚠ ${zw}: Unterkanten versetzt (Lage ${b.links.l0 + 1} / Lage ${b.rechts.l0 + 1}), `
        + `${felder(b.breite_grid)} — regulär gelöst, nicht geregelt. Prüfen.`;
    default: return `⚠ ${zw}: Befund ${b.grund}.`;
  }
}

/** Wortlaut „nicht oben offen". */
export function nichtObenOffenText(d) {
  return `⚠ Durchbruch [G-22] ${durchbruchPos(d)}: Durchbruch nicht oben offen – nicht geregelt `
    + `(Steinreihe darüber; Spannachsen und Deckenanschluss nach den bisherigen Regeln). Prüfen.`;
}
