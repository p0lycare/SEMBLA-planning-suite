// Regressionstest: Regelstand gespeicherter Wände prüfen und neu berechnen
// (Felix Bauroth 11.12.2026, Todoist „Projekt-Export: Wanddateien enthalten veraltete Rechenstände").
//
// Nachgebauter, anonymisierter Fall (keine Kundendaten): Projekt mit Standardkatalog v6, Wände
// 3250 x 3000. „Alter Regelstand" wird nachgestellt, indem das gespeicherte Wandelement so
// verändert wird, wie es eine frühere Regel geschrieben hätte (andere Stangenstückelung, andere
// Deckenanschlusspunkte, andere Bodenblechfolge).

import { readFileSync } from "node:fs";

const _m = new Map();
globalThis.localStorage = {
  getItem: (k) => (_m.has(String(k)) ? _m.get(String(k)) : null),
  setItem: (k, v) => { _m.set(String(k), String(v)); },
  removeItem: (k) => { _m.delete(String(k)); },
  clear: () => { _m.clear(); },
  key: (i) => [..._m.keys()][i] ?? null,
  get length() { return _m.size; },
};

const store = await import("../../docs/shared/storage.js");
const MAPPE = await import("../../docs/shared/sembla-projektmappe.js");
const WA = await import("../../docs/shared/sembla-wandanlage.js");
const ENG = await import("../../docs/shared/sembla-engine.js");
const RS = await import("../../docs/shared/sembla-regelstand.js");
const EXP = await import("../../docs/shared/sembla-export.js");
const ARCHIV = await import("../../docs/shared/sembla-archiv.js");
const PH = await import("../../docs/shared/sembla-pruefhinweise.js");

let n = 0, schlecht = 0;
function ok(name, bedingung, info) {
  n++;
  if (bedingung) { console.log("  ok  " + name); return; }
  schlecht++; console.log("  FEHL " + name + (info !== undefined ? "  → " + JSON.stringify(info) : ""));
}
const klon = (x) => JSON.parse(JSON.stringify(x));

const vorlage = (v) => readFileSync(new URL(`../../docs/vorlagen/SEMBLA_Standardkatalog-v${v}.json`, import.meta.url), "utf8");
const mappe = store.setzeMappe(MAPPE.leereMappe("Projekt R"));
store.setzeAktivesProjekt(mappe.projekt.id);
const kat = store.ladeVorlagenKatalog(vorlage(6), "./vorlagen/SEMBLA_Standardkatalog-v6.json");
const geschoss = store.holeMappe().gebaeude[0].geschosse[0];

/** Wand anlegen, auf den aktuellen Stand rechnen (wie „Auslegen") und im Geschoss eintragen. */
function wand(name) {
  const r = WA.legeWandAn(store, { name, laenge_mm: 3250, hoehe_mm: 3000, wandtyp: "mit_wind" });
  const we = WA.wandelementAktualisiert(store.holeElement(r.id).wandelement, store.holeEingaben(r.id), kat, ENG).wandelement;
  store.speichere(name, we, r.id);
  store.setzeMappe(MAPPE.setzeWand(store.holeMappe(), geschoss.id, { id: r.id, name }));
  return r.id;
}
const frisch = (id) => WA.wandelementAktualisiert(store.holeElement(id).wandelement, store.holeEingaben(id), kat, ENG).wandelement;
const pruefe = (o) => RS.pruefeRegelstand(store, ENG, o);
const befundVon = (b, id) => b.waende.find((w) => w.wandId === id);

// =====================================================================
console.log("1) Aktueller Stand: keine Abweichung, Neurechnen ist idempotent");
// =====================================================================
const A = wand("Wand_A"), B = wand("Wand_B");
{
  const b = pruefe();
  ok("Prüfung läuft für das aktive Projekt", b.status === "ok" && b.projektName === "Projekt R");
  ok("frisch ausgelegte Wände weichen nicht ab", b.waende.length === 0, b.waende.map((w) => w.aenderungen));
  const we = store.holeElement(A).wandelement;
  ok("frisch(frisch) = frisch (ohne Nachweisausgabe)", !RS.vergleicheRegelstand(we, frisch(A)).abweichend);
}

// =====================================================================
console.log("2) Alter Regelstand: Stangenstückelung, Deckenanschluss, Spannblech unten");
// =====================================================================
{
  const alt = klon(store.holeElement(A).wandelement);
  // Stückelung einer Achse wie unter einer früheren Regel
  alt.tension_columns[0].segments[0].stuecke = [{ len_mm: 1100, art: "standard", quelle_mm: 1100 },
    { len_mm: 1100, art: "standard", quelle_mm: 1100 }, { len_mm: 900, art: "sonder", quelle_mm: 1100 }];
  // Deckenanschluss vor [A-26] (Fassung 09.12.): eine Achse mehr
  alt.deckenanschlusspunkte = [...alt.deckenanschlusspunkte, { k: 5, x_mm: 687.5, art: "auto" }]
    .sort((a, b) => a.k - b.k);
  // Bodenblech vor [A-10] (08.12.): 1125er
  alt.base_plate = { ...alt.base_plate, teile: [{ x0_mm: 0, raster_mm: 1125, bauteil_mm: 1123, art: "standard" },
    { x0_mm: 1125, raster_mm: 1000, bauteil_mm: 998, art: "standard" }, { x0_mm: 2125, raster_mm: 1125, bauteil_mm: 1123, art: "standard" }] };
  alt.bom = { ...alt.bom, gewindestangen: alt.bom.gewindestangen - 1 };
  store.speichere("Wand_A", alt, A);
  const geaendertB = store.holeElement(B).geaendert;

  const b = pruefe();
  const w = befundVon(b, A);
  ok("Wand A wird als abweichend erkannt, Wand B nicht", !!w && !befundVon(b, B));
  const t = (w && w.aenderungen.join(" | ")) || "";
  ok("benennt die Stangenstückelung", /Gewindestangen-Stückelung an 1 Achse geändert \(z\. B\. 1100\+1100\+900 → 1050\+1050\+820\+100/.test(t), t);
  const dc = (w && w.aenderungen.find((x) => x.startsWith("Deckenanschluss"))) || "";
  ok("benennt den Deckenanschluss", /^Deckenanschluss: .*687,5 mm.* → /.test(dc) && !dc.split(" → ")[1].includes("687,5"), dc);
  ok("benennt das Spannblech unten", t.includes("Spannblech unten: 1125+1000+1125 → 1250+375+375+1250"), t);
  ok("benennt die Mengen", /Mengen: gewindestangen 35 → 36/.test(t), t);
  ok("ohne manuelle Eingriffe: nichts Manuelles zu melden", w.manuell.geaendert.length === 0 && w.manuell.erhalten.length === 0);

  // Export ohne Neuberechnung: Hinweistext benennt die Wand
  const txt = RS.regelstandHinweisText(b);
  ok("Hinweistext für den Export benennt die Wand und ihre Änderungen", txt.includes("- " + store.holeElement(A).name) && txt.includes("Spannblech unten: 1125"));

  // Neu berechnen und speichern
  const a = RS.regelstandAnwenden(store, b);
  ok("Neuberechnung speichert genau die betroffene Wand", a.gespeichert.length === 1 && a.gespeichert[0].wandId === A && !a.uebersprungen.length);
  const gesp = store.holeElement(A).wandelement;
  ok("danach: gespeicherter Stand = frisch gerechneter Stand", !RS.vergleicheRegelstand(gesp, frisch(A)).abweichend);
  ok("danach: Prüfung meldet nichts mehr", pruefe().waende.length === 0);
  ok("die Wand B wurde nicht angefasst", store.holeElement(B).geaendert === geaendertB);
}

// =====================================================================
console.log("3) Wanddatei und Stückliste kommen danach aus demselben Stand");
// =====================================================================
{
  const leser = WA.aktualisierteLeser({ holeElement: (id) => store.holeElement(id), holeEingaben: (id) => store.holeEingaben(id),
    katalog: kat, engine: ENG });
  const datei = store.projektObjekt(A).wandelement;
  const fuerStueckliste = leser.holeElement(A).wandelement;
  const pd = EXP.stuecklistePositionen(datei, store.holeEingaben(A), kat);
  const ps = EXP.stuecklistePositionen(fuerStueckliste, store.holeEingaben(A), kat);
  ok("Stücklistenpositionen aus Wanddatei = aus dem Exportleser", RS.kanonisch(pd) === RS.kanonisch(ps));
}

// =====================================================================
console.log("4) Manuelle Eingriffe bleiben erhalten und werden benannt");
// =====================================================================
{
  const we = klon(store.holeElement(B).wandelement);
  // [A-17] Manueller Zwischenspannpunkt auf einer Lagen-Oberkante (gültig) + einer, der nach
  // aktueller Regel abgewiesen wird (nicht auf einer Lagen-Oberkante). So kann ihn kein Kern
  // gespeichert haben — er steht für „frühere Regel ließ ihn zu".
  we.prestress.zwischenpunkte_mm = [1400, 1450];
  // [V-9] manuelle Spannachsen (die aktuellen, also gültig)
  we.prestress.columns_grid = we.tension_columns.map((c) => c.k);
  // [A-27] manueller Deckenanschluss (gültig)
  we.prestress.deckenanschluss_grid = [1, 24];
  // ein Feld, das der Frischpfad nicht kennt — darf nicht verloren gehen
  we.notiz_planer = "bitte nicht löschen";
  store.speichere("Wand_B", we, B);
  // [P-20] Mengenübersteuerung der Gewindestangen-Position
  const pos = EXP.stuecklistePositionen(frisch(B), store.holeEingaben(B), kat);
  const stange = pos.find((p) => store.mengenKennung(p) && /Gewindestange/i.test(String(p.label)));
  const kenn = stange ? store.mengenKennung(stange) : null;
  if (kenn) store.mergeEingaben("kosten", { mengen: { [kenn]: 99 } }, B);

  const b = pruefe();
  const w = befundVon(b, B);
  ok("Wand B weicht ab (der abgewiesene Punkt ist nach aktueller Regel nicht haltbar)", !!w);
  const g = (w && w.manuell.geaendert.join(" | ")) || "";
  const e = (w && w.manuell.erhalten.join(" | ")) || "";
  ok("benennt den abgewiesenen manuellen Zwischenspannpunkt", /Manuelle Zwischenspannpunkte \[A-17\]: 1400 mm, 1450 mm → 1400 mm — nach aktueller Regel abgewiesen: 1450 mm/.test(g), g);
  ok("manuelle Spannachsen [V-9] bleiben erhalten", e.includes("Spannachsen [V-9]"), e);
  ok("manueller Deckenanschluss [A-27] bleibt erhalten", e.includes("Deckenanschluss [A-27]"), e);
  ok("Testaufbau: Gewindestangen-Position hat eine Mengenkennung", !!kenn);

  const a = RS.regelstandAnwenden(store, b);
  ok("Neuberechnung speichert Wand B", a.gespeichert.some((x) => x.wandId === B));
  const gesp = store.holeElement(B).wandelement;
  ok("gespeichert: manueller Zwischenspannpunkt 1400 bleibt", RS.kanonisch(gesp.prestress.zwischenpunkte_mm) === "[1400]");
  ok("gespeichert: manuelle Spannachsen bleiben", RS.kanonisch(gesp.prestress.columns_grid) === RS.kanonisch(we.prestress.columns_grid));
  ok("gespeichert: manueller Deckenanschluss bleibt", RS.kanonisch(gesp.prestress.deckenanschluss_grid) === "[1,24]");
  ok("gespeichert: unbekanntes Feld bleibt erhalten", gesp.notiz_planer === "bitte nicht löschen");
  ok("gespeichert: Mengenübersteuerung bleibt", !kenn || store.holeEingaben(B).kosten.mengen[kenn] === 99);
  ok("danach: Prüfung meldet nichts mehr", pruefe().waende.length === 0, pruefe().waende.map((x) => x.aenderungen));
}

// =====================================================================
console.log("5) Mengenübersteuerung [P-20]: geänderte berechnete Menge wird benannt");
// =====================================================================
console.log("6) Prüfvermerke [P-25]: was ist nach der Neuberechnung neu zu prüfen?");
// =====================================================================
// Fall (Felix Bauroth 11.12.2026): Person A hat angepasst und geprüft, die Regeln ändern sich,
// Person B arbeitet weiter und muss sehen, was neu zu prüfen ist.
{
  const neu = klon(frisch(A));
  const alt = klon(neu);
  const v = (we, o) => { we.validation = { ...we.validation, ...o }; };
  // gleich in beiden: Vermerk bleibt gültig
  const steine = [{ lage: 3, start_grid: 4, breite_grid: 2, typ: "i2" }];
  v(alt, { ungehaltene_steine: steine }); v(neu, { ungehaltene_steine: steine });
  // Befund geändert: Vermerk ungültig
  v(alt, { stangenschema_rueckfall: [{ k: 1, laenge_mm: 2000 }] }); v(neu, { stangenschema_rueckfall: [{ k: 1, laenge_mm: 2200 }] });
  // Befund entfällt: Vermerk gegenstandslos
  v(alt, { bodenblech_sonderzuschnitte: [{ x0_mm: 0, x1_mm: 3250, rest_mm: 125 }] });
  // neuer Prüfhinweis, neuer nicht-baubarer Befund
  v(neu, { deckenanschluss_rand: [{ k: 0, feld: 1 }] });
  v(neu, { versatz_ok: false, versatz_violations: [{ lage: 2, x_mm: 500 }] });
  let liste = [];
  for (const h of PH.pruefhinweise(alt)) liste = PH.setzeVermerk(liste, { art: h.art, fingerabdruck: h.fingerabdruck, kuerzel: "A", datum: "2026-12-10" });
  alt.pruefvermerke = liste; neu.pruefvermerke = liste;     // reisen beim Neurechnen mit
  const p = RS.vergleicheRegelstand(alt, neu, {}).pruefung;
  const u = p.ungueltig.join(" | ");
  ok("Vermerk mit passendem Fingerabdruck bleibt gültig", p.gueltig.length === 1 && /ungeprüfte|ungehaltene Steine/.test(p.gueltig[0]) && /geprüft von A am 10\.12\.2026/.test(p.gueltig[0]), p.gueltig);
  ok("geänderter Befund: Vermerk ungültig, wieder zu prüfen", /Stangenfolge \[Z-9\] — geprüft von A am 10\.12\.2026: Befund geändert, Vermerk ungültig/.test(u), u);
  ok("entfallener Befund: Vermerk gegenstandslos", /Spannblech unten – Sonderzuschnitt \[A-10\].*Hinweis entfällt, Vermerk gegenstandslos/.test(u), u);
  ok("neuer Prüfhinweis wird benannt", p.neuHinweise.length === 1 && /Deckenanschluss Randfeld \[A-26\]/.test(p.neuHinweise[0]), p.neuHinweise);
  ok("neuer nicht-baubarer Befund wird benannt", p.neuFehler.length === 1 && p.neuFehler[0] === "Versatz-Verletzung", p.neuFehler);
  const b = { projektName: "P", waende: [{ wandName: "W", aenderungen: ["x"], manuell: { geaendert: [], erhalten: [] }, pruefung: p }] };
  const t = RS.regelstandHinweisText(b);
  ok("Export-Hinweistext nennt, was neu zu prüfen ist", /Prüfvermerk: Stangenfolge/.test(t) && /neu zu prüfen: Deckenanschluss Randfeld/.test(t) && /neu nicht baubar: Versatz-Verletzung/.test(t));
}

// =====================================================================
console.log("7) Inzwischen geänderte Wand wird nicht überschrieben; Umfang; ohne Katalog");
// =====================================================================
{
  const alt = klon(store.holeElement(A).wandelement);
  alt.bom = { ...alt.bom, gewindestangen: 1 };
  store.speichere("Wand_A", alt, A);
  const b = pruefe();
  ok("Wand A wieder abweichend", !!befundVon(b, A));
  ok("Umfang: nur Wand B geprüft → nichts", pruefe({ wandIds: [B] }).waende.length === 0);
  // anderswo geändert (anderer Tab)
  const anders = klon(alt); anders.bom.gewindestangen = 2;
  store.speichere("Wand_A", anders, A);
  const a = RS.regelstandAnwenden(store, b);
  ok("geänderte Wand wird übersprungen und benannt", a.gespeichert.length === 0 && a.uebersprungen.length === 1
    && /inzwischen/.test(a.uebersprungen[0].grund));
  ok("…und nicht überschrieben", store.holeElement(A).wandelement.bom.gewindestangen === 2);
  RS.regelstandAnwenden(store, pruefe());
  ok("erneut geprüft und neu berechnet: nichts mehr offen", pruefe().waende.length === 0);
  ok("Signatur ändert sich mit dem Wandelement", (() => {
    const s1 = RS.regelstandSignatur(store, null);
    const we = klon(store.holeElement(A).wandelement); we.bom.gewindestangen++;
    store.speichere("Wand_A", we, A);
    const s2 = RS.regelstandSignatur(store, null);
    RS.regelstandAnwenden(store, pruefe());
    return s1 !== s2;
  })());
}

// =====================================================================
console.log("8) [A-33] Wanddatei kennzeichnet geteilte Spannachsen (Export)");
// =====================================================================
{
  const st = ARCHIV.geteilteSpannachsenDatei;
  ok("Baustein vorhanden", typeof st === "function");
  if (typeof st === "function") {
    const we = { geteilte_spannpunkte: [
      { k: 0, x_mm: 62.5, partner_id: "p", partner_name: "Wand_P", partner_k: 9, fuehrt: "partner", doppelt: false },
      { k: 25, x_mm: 3187.5, partner_id: "q", partner_name: "Wand_Q", partner_k: 0, fuehrt: "selbst", doppelt: false },
      { k: 12, x_mm: 1562.5, partner_id: null, partner_name: null, fuehrt: null, unverortet: true }] };
    const d = st(we, "Wand_X");
    ok("drei Einträge mit Zuordnung", d.length === 3);
    ok("Partner führt: gezählt bei der Partnerwand", d[0].gezaehlt_bei === "Wand_P" && d[0].in_dieser_wand_gezaehlt === false);
    ok("selbst führt: gezählt bei dieser Wand", d[1].gezaehlt_bei === "Wand_X" && d[1].in_dieser_wand_gezaehlt === true);
    ok("ohne Zuordnung: offen benannt", d[2].gezaehlt_bei === null && /nicht/.test(d[2].hinweis));
    ok("ohne geteilte Achsen: kein Feld", st({}, "W") === null);
  }
}

console.log(`\n${n - schlecht}/${n} ok`);
if (schlecht) process.exit(1);
