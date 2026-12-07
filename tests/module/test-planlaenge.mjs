// [L-3] Plan-Länge gilt (Felix Bauroth 07.12.2026, Todoist „Hinweis erklären“).
//
// Nachgebauter Fall, keine Kundendaten: Eine Wand liegt im Geschossplan mit 26 Rastern
// (3250 mm), das gespeicherte Wandelement ist aber noch 3125 mm lang (Modul 1 hatte in einem
// zweiten Tab den alten Stand zurückgeschrieben). Geprüft wird
//  - der klare Wortlaut der Meldung („Plan 3250 mm ≠ gerechnete Wand 3125 mm“),
//  - `WA.wandAufPlanLaenge`: rechnet das Wandelement über den Engine-Pfad auf die Plan-Länge
//    neu, lässt die Lage unverändert und führt die Merkmale mit,
//  - die Stand-Prüfung in `store.speichereAktiv` (veralteter Stand wird nie zurückgespeichert).

class MemStorage {
  constructor(){ this.m = new Map(); }
  getItem(k){ return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v){ this.m.set(k, String(v)); }
  removeItem(k){ this.m.delete(k); }
}
globalThis.localStorage = new MemStorage();

const store = await import("../../docs/shared/storage.js");
const WA = await import("../../docs/shared/sembla-wandanlage.js");
const ENG = await import("../../docs/shared/sembla-engine.js");
const MAPPE = await import("../../docs/shared/sembla-projektmappe.js");
const LP = await import("../../docs/shared/sembla-lageplan.js");
const { Opening } = await import("../../docs/shared/sembla-core.js");

const checks = []; const ok = (n, c) => checks.push([n, !!c]);

// --- Aufbau: Projekt, Geschoss, eine verortete Wand mit Abweichung ---------
const p = store.fuegeProjektHinzu("Testprojekt", { geschoss: "EG", hoehe_mm: 2600 });
const gs = p.gebaeude[0].geschosse[0].id;
store.setzeAktivesGeschoss(gs);
const neuGerechnet = (mm) => ENG.autoAuslegung({ name: "W", length_mm: mm, height_mm: 2600, openings: [],
  load: { ...WA.LAST_VORGABE } }).wandelement;
const id = store.speichere("Wand", Object.assign(neuGerechnet(3250),
  { wandtyp: "ohne_wind", brandklasse: "F30", anschlussfugen: { links: "stoss", rechts: "keine" } }));
store.verorteWand(id, gs, { lage: { start_mm: { x: 0, y: 125 }, richtung: "x", laenge_grid: 26 } });
store.setzeAktiv(id);

// Der „zweite Tab“: Modul 1 schreibt den alten Stand (3125 mm) zurück.
const alt = Object.assign(neuGerechnet(3125),
  { wandtyp: "ohne_wind", brandklasse: "F30", anschlussfugen: { links: "stoss", rechts: "keine" } });
store.speichere("Wand", alt, id);

const lage = () => store.wandVerortung(id).wand.lage;
const ab = () => MAPPE.laengenAbgleich(lage(), store.holeElement(id).wandelement.length_mm);

ok("Ausgang: Plan 3250 mm, Wandelement 3125 mm ⇒ [L-3]-Abweichung",
  ab().abweichung && ab().lage_mm === 3250 && ab().wand_mm === 3125);
ok("Wortlaut: „Plan 3250 mm ≠ gerechnete Wand 3125 mm“",
  MAPPE.laengenAbweichungText(ab()) === "Plan 3250 mm ≠ gerechnete Wand 3125 mm");
ok("Knopfbeschriftung", MAPPE.PLANLAENGE_KNOPF === "Wandelement auf Plan-Länge neu rechnen");

// Lageplan nennt dieselbe Aussage samt Weg zum Knopf.
{
  const d = LP.lageplanDaten({ mappe: store.holeMappe(), geschossId: gs, elemente: store.listeElemente() });
  const m = (d.meldungen || []).find((x) => x.art === "laenge");
  ok("Lageplan: Meldung im neuen Wortlaut samt Weg zum Knopf",
    m && /Plan 3[.\u202f ]?250 mm ≠ gerechnete Wand 3[.\u202f ]?125 mm/.test(m.text)
      && m.text.includes(MAPPE.PLANLAENGE_KNOPF));
}

// --- Neu rechnen auf die Plan-Länge ----------------------------------------
const lageVorher = JSON.stringify(lage());
const r = WA.wandAufPlanLaenge(store, ENG, id);
const we = store.holeElement(id).wandelement;
ok("Neu rechnen: ok, Meldung nennt neue und alte Länge",
  r.ok && /3250 mm/.test(r.meldung) && /vorher 3125 mm/.test(r.meldung));
ok("Wandelement hat jetzt die Plan-Länge (3250 mm, 26 Raster)", we.length_mm === 3250 && we.N_grid === 26);
ok("keine [L-3]-Abweichung mehr", !ab().abweichung);
ok("Lage im Geschoss unverändert", JSON.stringify(lage()) === lageVorher);
ok("Ableitung frisch gerechnet: wie eine von Grund auf gerechnete 3250-mm-Wand",
  JSON.stringify(we.courses) === JSON.stringify(neuGerechnet(3250).courses)
  && JSON.stringify(we.bom) === JSON.stringify(neuGerechnet(3250).bom));
ok("Merkmale mitgeführt (Wandtyp, Brandklasse, Anschlussfugen)",
  we.wandtyp === "ohne_wind" && we.brandklasse === "F30" && we.anschlussfugen.links === "stoss");
ok("zweiter Klick: nichts zu tun, nichts geschrieben", (() => {
  const vor = JSON.stringify(store.holeElement(id));
  const r2 = WA.wandAufPlanLaenge(store, ENG, id);
  return r2.ok && /bereits/.test(r2.meldung) && JSON.stringify(store.holeElement(id)) === vor;
})());

// Hindernis: eine Öffnung jenseits der Plan-Länge wird benannt, nichts geschrieben.
{
  const mitTuer = ENG.autoAuslegung({ name: "W", length_mm: 3500, height_mm: 2600,
    openings: [new Opening(25, 28, 0, 10, "tuer")], load: { ...WA.LAST_VORGABE } }).wandelement;
  store.speichere("Wand", mitTuer, id);
  const vor = JSON.stringify(store.holeElement(id));
  const r3 = WA.wandAufPlanLaenge(store, ENG, id);
  ok("Hindernis (Tür jenseits der Plan-Länge): abgewiesen, benannt, nichts geschrieben",
    !r3.ok && /Tür reicht bis Raster 28/.test(r3.meldung) && JSON.stringify(store.holeElement(id)) === vor);
  store.speichere("Wand", Object.assign(neuGerechnet(3250), { wandtyp: "ohne_wind" }), id);
}
ok("unverortete Wand: benannt, nichts gerechnet", (() => {
  const frei = store.speichere("Frei", neuGerechnet(1000));
  const r4 = WA.wandAufPlanLaenge(store, ENG, frei);
  return !r4.ok && /nicht im Plan verortet/.test(r4.meldung);
})());

// --- Stand-Prüfung beim Speichern (Modul 1, zwei Tabs) ----------------------
{
  const basis = store.wandelementStand(store.aktivesWandelement());
  ok("wandelementStand: gleiches Element ⇒ gleiche Zeichenkette",
    basis === store.wandelementStand(store.holeElement(id).wandelement));
  // Anderer Tab ändert die Länge …
  store.speichere("Wand", Object.assign(neuGerechnet(3375), { wandtyp: "ohne_wind" }), id);
  let fehler = null;
  try { store.speichereAktiv(Object.assign(neuGerechnet(3250), { wandtyp: "ohne_wind" }), { basis }); }
  catch (e) { fehler = e; }
  ok("veralteter Stand ⇒ Fehler `veraltet`, NICHTS geschrieben",
    fehler && fehler.code === "veraltet" && store.holeElement(id).wandelement.length_mm === 3375);
  const basisNeu = store.wandelementStand(store.aktivesWandelement());
  store.speichereAktiv(Object.assign(neuGerechnet(3375), { wandtyp: "ohne_wind", brandklasse: "F30" }),
    { basis: basisNeu });
  ok("aktueller Stand ⇒ wird gespeichert", store.holeElement(id).wandelement.brandklasse === "F30");
  store.speichereAktiv(Object.assign(neuGerechnet(3500), { wandtyp: "ohne_wind" }));
  ok("ohne `basis` unverändert wie bisher (keine Prüfung)", store.holeElement(id).wandelement.length_mm === 3500);
}

let fail = 0; for (const [n, c] of checks){ console.log((c ? "  ok  " : "FAIL  ") + n); if (!c) fail++; }
console.log(`\n${checks.length - fail}/${checks.length} ok`); process.exit(fail ? 1 : 0);
