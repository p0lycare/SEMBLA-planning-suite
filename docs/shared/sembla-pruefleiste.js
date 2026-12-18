// SEMBLA — Prüfleiste in Modul 1 (T114, Felix Bauroth 18.12.2026).
//
// Die Statuszeile über der Wandansicht zählt kompakt: Warnungen · Prüfhinweise · Durchbrüche ·
// manuell angepasst. Ein Klick auf einen Zähler klappt die Liste darunter auf; ein Prüfhinweis
// wird im kleinen Fenster an seiner Stelle in der Zeichnung quittiert. Dieser Baustein ist der
// DOM-freie Teil: Klassifizierung, Zählung, die Einträge „Durchbrüche“ und „manuell angepasst“
// und der ORT eines Befunds in Wand-mm (für das Warndreieck in der Ansicht).
//
// Klassifizierung ([P-25]):
//   Warnung     = `fehler(…)` der Warnliste (Wand nicht baubar, nicht quittierbar) plus jede
//                 offene Meldung der Verzahnung (`#interlockWarns`, bleibt links stehen).
//   Prüfhinweis = `hinweis(art, …)` bzw. Text-Hinweis (quittierbar). Geprüfte zählen NICHT mit.
//   ℹ-Einträge (info) zählen nirgends.
//
// Ort: `{x_mm, z_mm?, lage?, lage_bis?, kante?, oben?, mitte?}` in Wand-mm (x ab Wandanfang,
// Vorderseite). Aufgelöst wird z erst in der Ansicht (Lagenkanten, gestufte Oberkante):
//   z_mm            feste Höhe über Wandfuß
//   lage[,lage_bis] Mitte der Lage(n) [lage, lage_bis)  (ohne lage_bis: nur diese Lage)
//   kante           Lagenkante nach `kante` Lagen
//   oben            Oberkante der Wand an dieser Stelle (Deckenanschluss, Abdeckblech)
//   mitte           halbe Wandhöhe
// Verortet wird nur, was die Daten wirklich hergeben — ohne Ort kein Warndreieck, nur die Zeile.
// Nur Bildschirm: weder Zeichnungsblatt (Modul 7) noch PDF lesen etwas davon.

/** Raster (Feld) und Lage der ersten Spannachse ([V-1]: Kammerzentrum, x = 62,5 + 125·k). */
export const FELD_MM = 125;
export const ACHS_OFFSET_MM = 62.5;
export const achsX = (k) => ACHS_OFFSET_MM + FELD_MM * k;

/** Die vier Zähler der Leiste (Reihenfolge = Anzeige) und ihre Beschriftung. */
export const ZAEHLER = Object.freeze([
  { kat: "warn", label: "Warnungen", eins: "Warnung" },
  { kat: "hinw", label: "Prüfhinweise", eins: "Prüfhinweis" },
  { kat: "durch", label: "Durchbrüche", eins: "Durchbruch" },
  { kat: "man", label: "manuell angepasst", eins: "manuell angepasst" },
]);

/** Kategorie eines Eintrags der Warnliste: 'warn' | 'hinw' | 'info'. */
export function kategorie(e) {
  if (!e || typeof e === "string") return "hinw";
  if (e.info) return "info";
  if (e.fehler) return "warn";
  return "hinw";
}

/**
 * Zähler der Leiste.
 * @param {{warns?:object[], verzahnung?:object[], durchbrueche?:object[], manuell?:object[]}} q
 *   warns/verzahnung: Einträge mit `fehler`/`info`/`geprueft` (geprueft = gültiger Vermerk).
 */
export function zaehle({ warns = [], verzahnung = [], durchbrueche = [], manuell = [] } = {}) {
  let warn = 0, hinw = 0;
  for (const e of warns) {
    const k = kategorie(e);
    if (k === "warn") warn++;
    else if (k === "hinw" && !e.geprueft) hinw++;
  }
  // Verzahnung: jede offene Meldung zählt bei den Warnungen (Felix 18.12.), ℹ und Geprüftes nicht.
  for (const e of verzahnung) if (kategorie(e) !== "info" && !e.geprueft) warn++;
  return { warn, hinw, durch: durchbrueche.length, man: manuell.length };
}

/** Regelkennung aus dem Hinweistext („[A-26]“ → „A-26“), sonst ''. */
export function regelKennung(text) {
  const m = /\[([A-Z]{1,2}-\d+(?:\.\d+)?)\]/.exec(String(text || ""));
  return m ? m[1] : "";
}

const fmtM = (mm) => (Math.round(mm) / 1000).toFixed(2).replace(".", ",");

/** Alle Durchbrüche der Wand (`openings` mit art 'durchbruch') als Einträge der Liste. */
export function durchbruchEintraege(w) {
  const ops = (w && Array.isArray(w.openings)) ? w.openings : [];
  return ops.filter((o) => o && o.art === "durchbruch"
    && [o.g0, o.g1, o.l0, o.l1].every(Number.isInteger) && o.g1 > o.g0 && o.l1 > o.l0)
    .map((o) => ({ g0: o.g0, g1: o.g1, l0: o.l0, l1: o.l1 }))
    .sort((a, b) => a.g0 - b.g0 || a.l0 - b.l0)
    .map((d, i) => ({
      id: "db" + i,
      titel: `Durchbruch ${fmtM((d.g1 - d.g0) * FELD_MM)} m breit, Lage ${d.l0 + 1}`
        + (d.l1 - d.l0 > 1 ? `–${d.l1}` : "") + ` (Raster ${d.g0}–${d.g1})`,
      durchbruch: d,
      orte: [{ x_mm: (d.g0 + d.g1) / 2 * FELD_MM, lage: d.l0, lage_bis: d.l1 }],
    }));
}

/**
 * „manuell angepasst“ (Felix 18.12.): manuelle Spannachsen (`columns_grid`, wie [V-9]),
 * Deckenanschluss-Override [A-27], manuelle Zwischenspannpunkte [A-17], manuelle
 * Ausgleichspunkte [A-24]. Eine leere Override-Liste ist eine echte Aussage („keiner“) und
 * zählt mit. Nicht: Startlage Aussparung. Gelesen wird das GERECHNETE Wandelement.
 */
export function manuellEintraege(w) {
  const ps = (w && w.prestress) || {};
  const aus = [];
  const cg = ps.columns_grid;
  if (Array.isArray(cg) && cg.length) aus.push({
    id: "man_achsen", regel: "V-9",
    titel: `Spannachsen manuell (${cg.length})`,
    text: `Spannachsen von Hand gesetzt bei ${cg.map((k) => fmtM(achsX(k)) + " m").join(", ")} — die `
      + "automatische Verteilung ist aus. „Zurück zu Auto“ setzt zurück.",
    orte: cg.map((k) => ({ x_mm: achsX(k), mitte: true })),
  });
  const dc = ps.deckenanschluss_grid;
  if (Array.isArray(dc)) aus.push({
    id: "man_decke", regel: "A-27",
    titel: dc.length ? `Deckenanschluss manuell (${dc.length})` : "Deckenanschluss manuell: keiner",
    text: dc.length
      ? `Deckenanschluss von Hand auf ${dc.length === 1 ? "der Spannachse" : "den Spannachsen"} bei `
        + dc.map((k) => fmtM(achsX(k)) + " m").join(", ") + " gesetzt (statt automatisch verteilt)."
      : "Deckenanschluss von Hand entfernt: kein Anschluss (statt automatisch verteilt).",
    orte: dc.map((k) => ({ x_mm: achsX(k), oben: true })),
  });
  const zp = ps.zwischenpunkte_mm;
  if (Array.isArray(zp)) aus.push({
    id: "man_zp", regel: "A-17",
    titel: zp.length ? `Zwischenspannpunkte manuell (${zp.length})` : "Zwischenspannpunkte manuell: keine",
    text: zp.length
      ? "Zwischenspannpunkte von Hand gesetzt auf " + zp.map((z) => fmtM(z) + " m").join(", ") + " Höhe."
      : "Zwischenspannpunkte von Hand entfernt: keine (statt automatisch).",
    orte: [],
  });
  const ag = ps.ausgleich_override_mm;
  if (Array.isArray(ag)) aus.push({
    id: "man_ag", regel: "A-24",
    titel: ag.length ? `Ausgleichspunkte manuell (${ag.length})` : "Ausgleichspunkte manuell: keine",
    text: ag.length
      ? "Ausgleichspunkte von Hand gesetzt bei " + ag.map((x) => fmtM(x) + " m").join(", ") + "."
      : "Ausgleichspunkte von Hand entfernt: keine (statt automatisch verteilt).",
    orte: ag.map((x) => ({ x_mm: x, z_mm: 0 })),
  });
  return aus;
}

// Gleiche Orte nur einmal (z. B. mehrere Segmente derselben Achse), höchstens `max` Stück.
function eindeutig(orte, max = 12) {
  const seen = new Set(), aus = [];
  for (const o of orte) {
    if (!o || !Number.isFinite(o.x_mm)) continue;
    const key = JSON.stringify(o);
    if (seen.has(key)) continue;
    seen.add(key); aus.push(o);
    if (aus.length >= max) break;
  }
  return aus;
}

const dbOrt = (d) => (d && [d.g0, d.g1].every(Number.isFinite))
  ? { x_mm: (d.g0 + d.g1) / 2 * FELD_MM, ...(Number.isFinite(d.l0) && Number.isFinite(d.l1)
      ? { lage: d.l0, lage_bis: d.l1 } : { mitte: true }) }
  : null;
const mitteK = (a, b) => (achsX(a) + achsX(b)) / 2;

/**
 * Orte eines Befunds. `schluessel` ist die Art des Prüfhinweises (bzw. bei `fehler(…)` ein
 * fester Schlüssel: 'versatz', 'a29_bereich', 'g22_steg', 'verzahnung_rest'), `daten` die
 * Befunddaten, wo die Art sie mitbringt (Durchbrüche [G-20]/[G-22], Abdeckblech T81,
 * Verzahnung). Ohne verwertbaren Ort: [].
 */
export function orte(schluessel, w, daten) {
  const v = (w && w.validation) || {};
  const s = String(schluessel || "");
  const L = (w && w.length_mm) || 0;
  switch (s) {
    case "z5_zuschnitt":
      return eindeutig((v.zuschnitt_konflikte || []).filter((k) => k.grund !== "stoss_auf_zwischenpunkt")
        .map((k) => ({ x_mm: achsX(k.k), z_mm: (k.z0_mm + k.z1_mm) / 2 })));
    case "z7_stoss_zwischenpunkt":
      return eindeutig((v.zuschnitt_konflikte || []).filter((k) => k.grund === "stoss_auf_zwischenpunkt")
        .map((k) => ({ x_mm: achsX(k.k), z_mm: (k.z0_mm + k.z1_mm) / 2 })));
    case "z9_stangenfolge":
      return eindeutig((v.stangenschema_rueckfall || []).map((x) => ({ x_mm: achsX(x.k), z_mm: (x.z0_mm + x.z1_mm) / 2 })));
    case "v9_ungehaltene_steine":
      return eindeutig((v.ungehaltene_steine || []).map((x) => ({ x_mm: (x.start_grid + x.breite_grid / 2) * FELD_MM, lage: x.lage })));
    case "v15_achsen_nebeneinander":
      return eindeutig((v.achsen_nebeneinander || []).map((x) => ({ x_mm: Array.isArray(x.x_mm)
        ? (x.x_mm[0] + x.x_mm[1]) / 2 : mitteK(x.k[0], x.k[1]), mitte: true })));
    case "a24_ausgleich_abstand":
      return eindeutig((v.ausgleich_abstand || []).map((b) => ({
        x_mm: b.grund === "abstand_gross" && Number.isFinite(b.bis_mm) ? (b.x_mm + b.bis_mm) / 2 : b.x_mm, z_mm: 0 })));
    case "a26_deckenanschluss_rand":
      // Fehlt ein Anschluss in Feld 2–3, steht das Zeichen genau in diesem Bereich (Grenze Feld 2/3).
      return eindeutig((v.deckenanschluss_rand || []).map((b) => b.k != null
        ? { x_mm: achsX(b.k), oben: true }
        : { x_mm: b.ende === "links" ? 2 * FELD_MM : L - 2 * FELD_MM, oben: true }));
    case "a26_deckenanschluss_abstand":
      return eindeutig((v.deckenanschluss_abstand || []).map((b) => ({ x_mm: mitteK(b.von_k, b.bis_k), oben: true })));
    case "a26_deckenanschluss_luecken":
      return eindeutig((v.deckenanschluss_luecken || []).map((b) => ({ x_mm: mitteK(b.von_k, b.bis_k), oben: true })));
    case "a34_deckenanschluss_durchbruch":
      return eindeutig((v.deckenanschluss_durchbruch || []).map((b) => Number.isFinite(b.k)
        ? { x_mm: achsX(b.k), oben: true } : { x_mm: mitteK(b.von_k, b.bis_k), oben: true }));
    case "a10_bodenblech_sonder":
      return eindeutig((v.bodenblech_sonderzuschnitte || []).map((b) => ({ x_mm: (b.x0_mm + b.x1_mm) / 2, z_mm: 0 })));
    case "a29_bereich":
      return eindeutig((v.blech_konflikte || []).filter((k) => k.grund === "bereich_unbaubar")
        .map((k) => ({ x_mm: k.x0_mm + (k.laenge_mm || 0) / 2, z_mm: 0 })));
    case "versatz":
      return eindeutig((v.versatz_violations || []).flatMap((x) => (x.fugen_grid || [])
        .map((g) => ({ x_mm: g * FELD_MM, kante: x.zwischen_lagen[1] }))));
    case "verzahnung_rest":
      return daten ? eindeutig([{ x_mm: (daten.start_grid + daten.breite_grid / 2) * FELD_MM, lage: daten.lage }]) : [];
    default: break;
  }
  // Durchbrüche: [G-20] (`durchbrueche`), [G-22] Steg (`links`/`rechts`), nicht oben offen (selbst).
  if (s.startsWith("g20_") || s.startsWith("g22_")) {
    const d = daten || {};
    if (Array.isArray(d.durchbrueche)) return eindeutig(d.durchbrueche.map(dbOrt));
    if (d.links && d.rechts) {
      const x = (Math.min(d.links.g1, d.rechts.g1) + Math.max(d.links.g0, d.rechts.g0)) / 2;
      return eindeutig([{ x_mm: x * FELD_MM, mitte: true }]);
    }
    return eindeutig([dbOrt(d)]);
  }
  if (s.startsWith("t81_abdeckblech:") && daten && Number.isFinite(daten.x0_mm))
    return eindeutig([{ x_mm: daten.x0_mm + (daten.raster_mm || 0) / 2, oben: true }]);
  // Verzahnung [G-12] und T-Anschluss [G-21]: Rasterbereich g0–g1 (halbe Höhe).
  if ((s === "g12_verzahnung" || s === "g21_wechselseitig" || s === "g21_fehler") && daten
    && Number.isFinite(daten.g0) && Number.isFinite(daten.g1))
    return eindeutig([{ x_mm: (daten.g0 + daten.g1) / 2 * FELD_MM, mitte: true }]);
  if (s.startsWith("a32_") && daten) {
    const x = Number.isFinite(daten.x_mm) ? daten.x_mm
      : (Number.isFinite(daten.x0_mm) && Number.isFinite(daten.x1_mm) ? (daten.x0_mm + daten.x1_mm) / 2 : null);
    return x == null ? [] : eindeutig([{ x_mm: x, z_mm: 0 }]);
  }
  return [];
}

/**
 * Höhe eines Orts in Wand-mm. `kante(n)` = Oberkante nach n Lagen, `lage(li)` = {unterkante_mm,
 * oberkante_mm}, `oben(x)` = lokale Oberkante, `H` = Wandhöhe. Liefert null, wenn nichts passt.
 */
export function ortHoehe(o, { kante, lage, oben, H }) {
  if (!o) return null;
  if (Number.isFinite(o.z_mm)) return o.z_mm;
  if (Number.isFinite(o.lage)) {
    const a = lage(o.lage), b = lage(Number.isFinite(o.lage_bis) ? o.lage_bis - 1 : o.lage);
    if (a && b) return (a.unterkante_mm + b.oberkante_mm) / 2;
  }
  if (Number.isFinite(o.kante)) return kante(o.kante);
  if (o.oben) return oben(o.x_mm);
  if (o.mitte) return H / 2;
  return null;
}
