// Regressionstest der GESAMTSTÜCKLISTE über die aktiven Projektstufen (Issue #44).
//
// Geprueft wird die reine Ableitung (docs/shared/sembla-gesamtstueckliste.js) und ihre
// Dateiform (gesamtstuecklisteAoa/-Csv in sembla-export.js) — DOM-frei, ohne localStorage.
//
// Die Messlatte ist ueberall dieselbe: JEDE Ebene muss exakt der Summe der einzelnen
// `stuecklistePositionen`-Aufrufe ihrer Waende entsprechen. Wo das nicht gilt, waere ein
// zweites Mengenmodell entstanden — genau das soll der Test unmoeglich machen.
import { readFileSync } from "node:fs";
import { buildWall, Opening } from "../../docs/shared/sembla-core.js";
import { mengenKennung, standardEingaben } from "../../docs/shared/storage.js";
import {
  stuecklistePositionen, gesamtstuecklisteAoa, gesamtstuecklisteCsv, gesamtstuecklisteDateien, baueDateien,
  stuecklisteAoa, BESCHAFFUNG_SPALTEN,
  einkaufslisteAoa, einkaufslisteCsv, EINKAUF_SPALTEN, KLAERUNG_TITEL,
  matrixStuecklisteAoa, matrixStuecklisteCsv, matrixSpaltenTitel,
  MATRIX_KOPFSPALTEN, MATRIX_ZWISCHENSUMME, MATRIX_GESAMTSUMME,
} from "../../docs/shared/sembla-export.js";
import {
  EBENEN, ebeneTitel, umfang, gesamtDaten, standText, herkunftText, dateiRumpf,
  wirksameEbenenMengen,
} from "../../docs/shared/sembla-gesamtstueckliste.js";
import {
  leereMappe, fuegeGebaeudeHinzu, fuegeGeschossHinzu, setzeWand, setzeKatalogRef,
  geschossMengen, setzeGeschossMenge, mappeObjekt, validiereMappe, alleWaende, findeWand,
} from "../../docs/shared/sembla-projektmappe.js";
import { katalogObjekt, parseKatalog } from "../../docs/shared/sembla-katalog.js";
// #136 Der kanonische Neuberechnungspfad einer BESTEHENDEN Wand (#120/#130) — genau der Weg,
// den Modul 4, Modul 7 und der zentrale Export fahren. Er bringt die Kataloghoehen der
// Kimmsteine ([G-16]) in den Rechenkern; ein zweiter Rechenweg entsteht hier nicht.
import { wandelementAktualisiert } from "../../docs/shared/sembla-wandanlage.js";
import * as ENGINE from "../../docs/shared/sembla-engine.js";
import {
  EXPORT_OPTIONEN, exportOptionen, geschossTeilmappe, geschossPfad, gesamtMengenLuecken,
  hierarchieExport, wandPfad, sicherStamm, ifcPfad, ORDNER_IFC,
} from "../../docs/shared/sembla-archiv.js";
import { wandelementToIfc } from "../../docs/shared/sembla-ifc.js";

const checks = [];
const ok = (n, c) => checks.push([n, !!c]);

// --- Synthetischer Katalog (nur Fantasiedaten) — Preisquelle nach [P-14] ------------------
const KATALOG = { format: "SEMBLA-Bauteilkatalog", version: 1, name: "Testkatalog #44", produkte: [
  { id: "stein-i3", kategorie: "stein", bezeichnung: "Stein i3", einheit: "Stk", preis: 9.5, breite_mm: 375, hoehe_mm: 200, dicke_mm: 125 },
  { id: "stein-i2", kategorie: "stein", bezeichnung: "Stein i2", einheit: "Stk", preis: 7.2, breite_mm: 250, hoehe_mm: 200, dicke_mm: 125 },
  { id: "rod-1000", kategorie: "gewindestange", bezeichnung: "Stange 1000", einheit: "Stk", preis: 3.4, gewinde: "M10", laenge_mm: 1000 },
  { id: "rod-500", kategorie: "gewindestange", bezeichnung: "Stange 500", einheit: "Stk", preis: 1.9, gewinde: "M10", laenge_mm: 500 },
  { id: "rod-rest-300", kategorie: "gewindestange", bezeichnung: "Reststück 300", einheit: "Stk", preis: 1.2, gewinde: "M10", laenge_mm: 300 },
  { id: "kuppl", kategorie: "verbrauch", bezeichnung: "Kopplungsmutter", einheit: "Stk", preis: 0.65 },
  { id: "senkkopf", kategorie: "verbrauch", bezeichnung: "Senkkopfschraube", einheit: "Stk", preis: 0.45 },
  { id: "spannmutter", kategorie: "verbrauch", bezeichnung: "Spannmutter", einheit: "Stk", preis: 0.9 },
  { id: "dicht-stk", kategorie: "verbrauch", bezeichnung: "Dichtstreifen 20 cm", einheit: "Stk", preis: 0.3 },
  { id: "blech-boden", kategorie: "blech_platte", bezeichnung: "Spannblech unten 1000", einheit: "Stk", preis: 18, breite_mm: 1000, hoehe_mm: 125, dicke_mm: 15 },
  { id: "blech-kopf", kategorie: "blech_platte", bezeichnung: "Kopfblech 1000", einheit: "Stk", preis: 21, breite_mm: 1000, hoehe_mm: 125, dicke_mm: 15 },
  { id: "spannplatte", kategorie: "blech_platte", bezeichnung: "Spannplatte 120", einheit: "Stk", preis: 2.4, breite_mm: 120, hoehe_mm: 120, dicke_mm: 15 },
]};
const ROLLEN = { i3: ["stein-i3"], i2: ["stein-i2"], rod_std: ["rod-1000", "rod-500"], rod_rest: ["rod-rest-300"],
  kupplung: ["kuppl"], senkkopf: ["senkkopf"], spannmutter: ["spannmutter"], spannplatte: ["spannplatte"],
  blech_boden: ["blech-boden"], blech_kopf: ["blech-kopf"], dicht_stk: ["dicht-stk"] };
function eingabenFuer(waehrung = "EUR") {
  const e = standardEingaben();
  e.planung.produkte = { quelle: { name: KATALOG.name, version: 1 }, rollen: JSON.parse(JSON.stringify(ROLLEN)) };
  e.kosten.waehrung = waehrung;
  return e;
}

// --- Wandspeicher-Mock: drei geplante Waende, eine verwaiste, eine ohne Wandelement -------
// Alle Wände tragen Standardlängen 1000/500 und ein Reststück ([Z-6]) — so entstehen je Wand
// mehrere Stangenpositionen und mindestens zwei verschiedene Sonderzuschnitt-Fertigmaße.
const OPT = { rod_lengths_mm: [1000, 500], rod_rest_mm: 300 };
const ELEMENTE = {
  "w-a": { id: "w-a", name: "Wand A", wandelement: buildWall("Wand A", 3000, 3000, [new Opening(6, 10, 4, 10, "fenster")], null, OPT) },
  "w-b": { id: "w-b", name: "Wand B", wandelement: buildWall("Wand B", 3000, 3000, [new Opening(6, 10, 4, 10, "fenster")], null, OPT) },
  "w-c": { id: "w-c", name: "Wand C", wandelement: buildWall("Wand C", 2000, 2600, [new Opening(5, 11, 0, 10, "tuer")], null, OPT) },
  "w-d": { id: "w-d", name: "Wand D (2. Gebäude)", wandelement: buildWall("Wand D", 2500, 2400, [], null, OPT) },
  "w-leer": { id: "w-leer", name: "Wand ohne Element", wandelement: null },
};
const WAEHRUNG = { "w-a": "EUR", "w-b": "EUR", "w-c": "EUR", "w-d": "EUR", "w-leer": "EUR" };
const leser = () => ({
  holeElement: (id) => ELEMENTE[id] || null,
  holeEingaben: (id) => eingabenFuer(WAEHRUNG[id] || "EUR"),
  katalog: KATALOG,
});

// --- Mappe: 2 Gebäude, 3 Geschosse, 5 Wandeinträge (einer verwaist) -----------------------
let M = leereMappe("Projekt #44", { gebaeude: "Haus Nord", geschoss: "EG" });
const GEB1 = M.gebaeude[0].id, EG = M.gebaeude[0].geschosse[0].id;
let r = fuegeGeschossHinzu(M, GEB1, "OG"); M = r.mappe; const OG = r.id;
r = fuegeGebaeudeHinzu(M, "Haus Süd"); M = r.mappe; const GEB2 = r.id;
r = fuegeGeschossHinzu(M, GEB2, "EG Süd"); M = r.mappe; const EG2 = r.id;
M = setzeWand(M, EG, { id: "w-a", name: "Wand A" });
M = setzeWand(M, EG, { id: "w-b", name: "Wand B" });
M = setzeWand(M, OG, { id: "w-c", name: "Wand C" });
M = setzeWand(M, EG2, { id: "w-d", name: "Wand D (2. Gebäude)" });

// Seit dem Entscheid 03.11.2026 heisst jede eingetragene Wand IMMER
// `Wand_<Geschosskuerzel>-<Nr>` (Nummer je GEBAEUDE, in Mappenreihenfolge) — der beim
// Eintragen mitgegebene Name wird ueberschrieben. `storage.setzeMappe` zieht den
// erzeugten Namen in den Wandspeicher (Eintrag UND `wandelement.name`); der Mock bildet
// genau das nach, damit Wandspeicher und Mappe wie im Betrieb denselben Namen tragen.
/** Der erzeugte Name einer eingetragenen Wand — aus der Mappe, nie geraten. */
const NAME = (id, m = M) => findeWand(m, id).wand.name;
for (const { wand } of alleWaende(M)) {
  if (ELEMENTE[wand.id]) {
    ELEMENTE[wand.id].name = wand.name;
    ELEMENTE[wand.id].wandelement.name = wand.name;
  }
}
ok("Wandnamen: Wand_<Kuerzel>-<Nr>, je Geschoss ab 1 gezaehlt",
  NAME("w-a") === "Wand_EG-01" && NAME("w-b") === "Wand_EG-02" && NAME("w-c") === "Wand_OG-01"
  && NAME("w-d") === "Wand_EG-01" && ELEMENTE["w-a"].name === "Wand_EG-01"
  && ELEMENTE["w-c"].wandelement.name === "Wand_OG-01");

/** Erwartete Summe einer Wandmenge — genau der bestehende kanonische Pfad. */
function erwartet(ids) {
  const summe = new Map();
  for (const id of ids) {
    for (const p of stuecklistePositionen(ELEMENTE[id].wandelement, eingabenFuer(), KATALOG)) {
      const k = [p.key, p.unit, p.art || "", p.fertigmass_mm == null ? "" : p.fertigmass_mm].join("|");
      summe.set(k, (summe.get(k) || 0) + p.menge);
    }
  }
  return summe;
}
/** Ist-Summe aus der Gesamtstückliste, auf denselben Schlüssel reduziert. */
function ist(daten) {
  const summe = new Map();
  for (const p of daten.positionen) {
    const k = [p.key, p.unit, p.art || "", p.fertigmass_mm == null ? "" : p.fertigmass_mm].join("|");
    summe.set(k, (summe.get(k) || 0) + p.menge);
  }
  return summe;
}
const gleich = (a, b) => a.size === b.size && [...a].every(([k, v]) => Math.abs((b.get(k) ?? NaN) - v) < 1e-9);

const daten = (ebene, zeiger) => gesamtDaten(umfang(M, ebene, zeiger), leser());
const Z = { wandId: "w-a", geschossId: EG, gebaeudeId: GEB1 };

// ---- 1. Umfang: genau die Wände der Ebene, keine fremde ---------------------------------
{
  ok("vier Ebenen, keine weitere", JSON.stringify([...EBENEN]) === JSON.stringify(["wand", "geschoss", "gebaeude", "projekt"]));
  const uW = umfang(M, "wand", Z), uG = umfang(M, "geschoss", Z), uB = umfang(M, "gebaeude", Z), uP = umfang(M, "projekt", Z);
  ok("Wandebene: genau die aktive Wand", uW.ok && uW.waende.map(w => w.wandId).join() === "w-a");
  ok("Geschossebene: genau die Wände des aktiven Geschosses", uG.ok && uG.waende.map(w => w.wandId).join() === "w-a,w-b");
  ok("Gebäudeebene: alle Geschosse des aktiven Gebäudes", uB.ok && uB.waende.map(w => w.wandId).join() === "w-a,w-b,w-c");
  ok("Projektebene: alle Wände beider Gebäude", uP.ok && uP.waende.map(w => w.wandId).join() === "w-a,w-b,w-c,w-d");
  ok("ausgeschlossene Ebene fehlt: Geschoss EG kennt Wand C und D nicht",
    !uG.waende.some(w => w.wandId === "w-c" || w.wandId === "w-d"));
  ok("Gebäude Nord kennt die Wand des zweiten Gebäudes nicht", !uB.waende.some(w => w.wandId === "w-d"));
  ok("jede Wand trägt Gebäude- und Geschossreferenz",
    uP.waende.every(w => w.gebaeudeId && w.geschossId && w.gebaeude && w.geschoss));
  ok("Blattbezeichnung ist je Ebene eindeutig",
    ebeneTitel("wand") === "Baustellenstückliste Wand" && ebeneTitel("geschoss") === "Gesamtstückliste Geschoss"
    && ebeneTitel("gebaeude") === "Gesamtstückliste Gebäude" && ebeneTitel("projekt") === "Gesamtstückliste Projekt");
}

// ---- 2. Nicht aktivierbare Ebenen werden benannt, nie ersetzt ---------------------------
{
  const ohneGs = umfang(M, "geschoss", { wandId: "w-a", geschossId: null, gebaeudeId: GEB1 });
  ok("kein aktives Geschoss -> benannt, kein Ersatzumfang",
    !ohneGs.ok && ohneGs.waende.length === 0 && /Kein aktives Geschoss/.test(ohneGs.grund) && /L-10/.test(ohneGs.grund));
  const ohneProjekt = umfang(null, "projekt", Z);
  ok("kein aktives Projekt -> benannt", !ohneProjekt.ok && /Kein aktives Projekt/.test(ohneProjekt.grund));
  const fremd = umfang(M, "geschoss", { geschossId: "gs-fremd" });
  ok("projektfremdes Geschoss -> abgewiesen statt still übernommen",
    !fremd.ok && fremd.waende.length === 0 && /gehört nicht zum Projekt/.test(fremd.grund));
  const ohneWand = umfang(M, "wand", { wandId: null });
  ok("keine aktive Wand -> benannt", !ohneWand.ok && /Keine aktive Wand/.test(ohneWand.grund));
  ok("nicht ableitbare Ebene liefert keine einzige Position und meldet die Lücke", (() => {
    const d = gesamtDaten(ohneGs, leser());
    return d.positionen.length === 0 && d.luecken.length === 1 && d.luecken[0].art === "ebene" && !d.vollstaendig;
  })());
  // Eine unverortete Wand ([L-4]) bleibt auf der Wandebene auswertbar — sie hat keine Eltern.
  const unverortet = umfang(null, "wand", { wandId: "w-solo", wandName: "Solowand" });
  ok("unverortete Wand bleibt auf Wandebene auswertbar",
    unverortet.ok && unverortet.waende[0].wandId === "w-solo" && unverortet.bezug.wand === "Solowand");
}

// ---- 3. Jede Ebene ist exakt die Summe ihrer Wandstücklisten ----------------------------
{
  const faelle = [["wand", ["w-a"]], ["geschoss", ["w-a", "w-b"]], ["gebaeude", ["w-a", "w-b", "w-c"]],
    ["projekt", ["w-a", "w-b", "w-c", "w-d"]]];
  for (const [ebene, ids] of faelle) {
    const d = daten(ebene, Z);
    ok(`Ebene ${ebene}: Mengen = Summe der stuecklistePositionen-Aufrufe`, gleich(ist(d), erwartet(ids)));
    ok(`Ebene ${ebene}: alle ${ids.length} Wände enthalten, keine Lücke`,
      d.quellen.length === ids.length && d.luecken.length === 0 && d.vollstaendig);
    ok(`Ebene ${ebene}: jede Zeile nennt jede beitragende Wand`,
      d.positionen.every(p => p.herkunft.length >= 1 && p.herkunft.every(h => h.wandId && h.wand)
        && p.menge === Math.round(p.herkunft.reduce((a, h) => a + h.menge, 0) * 1e6) / 1e6));
  }
  // Die Wandebene ist der BESTEHENDE Pfad — Feld für Feld, nicht nur in der Summe.
  const dW = daten("wand", Z);
  const roh = stuecklistePositionen(ELEMENTE["w-a"].wandelement, eingabenFuer(), KATALOG);
  ok("Wandebene ändert die bestehende Baustellenstückliste nicht",
    dW.positionen.length === roh.length
    && dW.positionen.every((p, i) => p.key === roh[i].key && p.label === roh[i].label && p.unit === roh[i].unit
      && p.menge === roh[i].menge && p.ep === roh[i].ep && p.status === roh[i].status
      && p.fertigmass_mm === roh[i].fertigmass_mm && p.art === roh[i].art
      && (p.gp == null ? roh[i].gp == null : Math.abs(p.gp - roh[i].gp) < 1e-9)));
  ok("Wandebene: Einzel-IDs bleiben unverändert erhalten",
    dW.positionen.every((p, i) => p.herkunft[0].ids.join(" ") === roh[i].ids.join(" ")));
}

// ---- 4. Zusammenführung: gleiche Art/Fertigmaß verschmilzt, Sondermaße bleiben getrennt --
{
  const d = daten("geschoss", Z);   // Wand A und B sind baugleich -> jede Position hat 2 Herkünfte
  // T10: Gewindestangen stehen als Baugruppen je Typ (`gs_*`); gleich sind Schluessel + Fertigmass.
  const rodStd = d.positionen.filter(p => /^gs_/.test(p.key) && p.art !== "sonder");
  const sonder = d.positionen.filter(p => /^gs_/.test(p.key) && p.art === "sonder");
  ok("gleiche Art und gleiches Fertigmaß werden zu EINER Zeile",
    rodStd.length > 0 && rodStd.every(p => p.herkunft.length === 2)
    && new Set(rodStd.map(p => p.key + "@" + p.fertigmass_mm)).size === rodStd.length);
  ok("Fixture liefert mindestens zwei Sonderzuschnitt-Fertigmaße", (() => {
    const masse = new Set(sonder.map(p => p.fertigmass_mm));
    return masse.size >= 2;
  })());
  ok("Sonderzuschnitte verschiedener Fertigmaße bleiben getrennt",
    sonder.length === new Set(sonder.map(p => p.key + "@" + p.fertigmass_mm)).size);
  ok("Reststück bleibt eigene Position ([Z-6])", d.positionen.some(p => p.key === "rod_rest"));
  ok("Menge einer verschmolzenen Zeile = Summe der Teilmengen",
    rodStd.every(p => p.menge === p.herkunft.reduce((a, h) => a + h.menge, 0)));
  ok("GP folgt der Gesamtmenge, EP bleibt der Einzelpreis",
    rodStd.every(p => p.ep == null ? p.gp == null : Math.abs(p.gp - p.menge * p.ep) < 1e-9));

  // Rückverfolgbarkeit: qualifiziertes Paar (Wand-Id, Einbauteil-Id). Die Einzel-Id des
  // Rechenkerns ist wandlokal — genau deshalb wird sie qualifiziert und nicht neu erfunden.
  const alle = d.positionen.flatMap(p => p.ids);
  ok("jede Einbauteil-ID ist als Wand-ID:ID qualifiziert",
    alle.length > 0 && alle.every(x => /^w-[a-z]+:GS-k\d+\.\d+\.\d+$/.test(x)));
  ok("jedes qualifizierte Paar steht genau einmal", new Set(alle).size === alle.length);
  ok("die rohe Einzel-ID wiederholt sich über die Wände (deshalb die Qualifizierung)", (() => {
    const roh = alle.map(x => x.split(":")[1]);
    return new Set(roh).size < roh.length;
  })());
  ok("Anzahl der IDs = Summe der Einbauteile beider Wände", (() => {
    const je = ["w-a", "w-b"].map(id => stuecklistePositionen(ELEMENTE[id].wandelement, eingabenFuer(), KATALOG)
      .reduce((a, p) => a + p.ids.length, 0));
    return alle.length === je[0] + je[1];
  })());
  ok("keine erfundene ID, wo der Rechenkern keine kennt",
    d.positionen.filter(p => ["i3", "i2", "kupplung", "kupplung_fuss", "blech_boden", "dicht"].includes(p.key))
      .every(p => p.ids.length === 0));
  // [P-18] Kopplungsmutter Stangenstoß / Fuß: auch auf der Gesamtebene je Einbaustelle EINE
  // Zeile, beide über die Rolle `kupplung` bepreist, Summe = Sammelmenge beider Wände.
  ok("[P-18] Gesamtebene: Stoß- und Fußmutter als zwei bepreiste Zeilen, Summe unverändert", (() => {
    const st = d.positionen.filter(p => p.key === "kupplung");
    const fu = d.positionen.filter(p => p.key === "kupplung_fuss");
    const soll = ["w-a", "w-b"].reduce((a, id) => a + ELEMENTE[id].wandelement.bom.verbindungsmuttern
      + ELEMENTE[id].wandelement.bom.kopplungsmuttern_basis, 0);
    return st.length === 1 && fu.length === 1 && st[0].menge > 0 && fu[0].menge > 0
      && st[0].menge + fu[0].menge === soll
      && st[0].produktId === "kuppl" && fu[0].produktId === "kuppl"
      && st[0].ep != null && st[0].ep === fu[0].ep && st[0].gp != null && fu[0].gp != null
      && st[0].label === "Kopplungsmutter Stangenstoß (vormontiert an der Gewindestange)"
      && fu[0].label === "Kopplungsmutter (Spannblech unten)";
  })());
  ok("Herkunftstext nennt Wand und Teilmenge", /Wand_EG-01: \d+ · Wand_EG-02: \d+/.test(herkunftText(rodStd[0])));
}

// ---- 5. Lücken: verwaist, ohne Wandelement, nicht ableitbar ------------------------------
{
  let ML = setzeWand(M, EG, { id: "w-verwaist", name: "Verwaiste Wand" });
  ML = setzeWand(ML, EG, { id: "w-leer", name: "Wand ohne Element" });
  const d = gesamtDaten(umfang(ML, "geschoss", Z), leser());
  const arten = d.luecken.map(l => l.art);
  ok("verwaiste Wand-ID wird als Lücke gemeldet ([L-4])", arten.includes("wand_fehlt"));
  ok("Eintrag ohne Wandelement wird als Lücke gemeldet", arten.includes("kein_wandelement"));
  // Auch der verwaiste Eintrag traegt den erzeugten Namen (naechste Nummer im Gebaeude:
  // w-a/w-b/w-c haben 1–3, also 4) — benannt wird er unter genau diesem Namen.
  ok("Lücke nennt Wand und Projektpfad",
    NAME("w-verwaist", ML) === "Wand_EG-03"
    && d.luecken.every(l => l.grund) && d.luecken.some(l => l.wand === "Wand_EG-03"
      && /Projekt #44 › Haus Nord › EG › Wand_EG-03$/.test(l.pfad)));
  ok("Ausgabe ist sichtbar unvollständig", !d.vollstaendig && /UNVOLLSTÄNDIG/.test(standText(d)));
  ok("Stand nennt enthaltene und erwartete Wandzahl", /2 von 4 Wänden/.test(standText(d)));
  ok("keine Nullposition und kein Ersatzpreis für die fehlenden Wände",
    gleich(ist(d), erwartet(["w-a", "w-b"])) && d.positionen.every(p => p.menge > 0 || p.status === "nicht_erforderlich"));
  ok("die vorhandenen Wände bleiben vollständig gerechnet", d.quellen.length === 2);

  // Nicht ableitbar: ein Eintrag, dessen Wandelement die Stückliste sprengen wuerde.
  const kaputt = { holeElement: (id) => id === "w-x" ? { id, name: "Kaputte Wand", wandelement: { length_mm: 1000, height_mm: 1000, get bom() { throw new Error("defekt"); } } } : ELEMENTE[id] || null,
    holeEingaben: () => eingabenFuer(), katalog: KATALOG };
  const MK = setzeWand(M, EG, { id: "w-x", name: "Kaputte Wand" });
  const dk = gesamtDaten(umfang(MK, "geschoss", Z), kaputt);
  ok("nicht ableitbare Wandstückliste -> Lücke statt Absturz",
    dk.luecken.some(l => l.art === "nicht_ableitbar" && /defekt/.test(l.grund)) && !dk.vollstaendig);
  ok("nicht ableitbare Wand liefert keine Position", gleich(ist(dk), erwartet(["w-a", "w-b"])));
}

// ---- 6. Währung: uneinheitliche Stände sind eine Lücke, nie eine Umrechnung --------------
{
  const gemischt = { ...leser(), holeEingaben: (id) => eingabenFuer(id === "w-b" ? "CHF" : "EUR") };
  const d = gesamtDaten(umfang(M, "geschoss", Z), gemischt);
  ok("uneinheitliche Währung wird als Lücke gemeldet",
    d.waehrungKonflikt && d.luecken.some(l => l.art === "waehrung_uneinheitlich" && /EUR/.test(l.grund) && /CHF/.test(l.grund)));
  ok("kein Gesamtbetrag über zwei Währungen", d.betragMoeglich === false && !d.vollstaendig);
  ok("Mengen bleiben davon unberührt", gleich(ist(d), erwartet(["w-a", "w-b"])));
  const rein = daten("geschoss", Z);
  ok("einheitliche Währung -> Betrag möglich", rein.betragMoeglich === true && rein.waehrung === "EUR");
}

// ---- 7. Datei: CSV der Ebene, Preisschalter, Lücken --------------------------------------
{
  const d = daten("geschoss", Z);
  const mitPreis = gesamtstuecklisteAoa(d, { datum: "01.01.2026" });
  const ohnePreis = gesamtstuecklisteAoa(d, { datum: "01.01.2026", preise: false });
  const kopfMit = mitPreis.find(z => z[0] === "Einbauteil");
  const kopfOhne = ohnePreis.find(z => z[0] === "Einbauteil");
  ok("CSV-Kopf nennt Blatt, Ebene und Bezug", mitPreis[0][0] === "SEMBLA – Gesamtstückliste Geschoss"
    && mitPreis.some(z => z[0] === "Ebene" && z[1] === "Geschoss")
    && mitPreis.some(z => z[0] === "Geschoss" && z[1] === "EG"));
  // #81: Die Wandherkunft ist ersatzlos entfallen; seit dem Entscheid 2026-09-14 (#126)
  // fuehrt die Gesamtdatei auch KEINE Einbauteil-IDs mehr — sie machten die Datei unlesbar.
  // Vollstaendig bleiben die IDs in der Einzelteilliste der Wandebene und im Zeichnungsblatt.
  ok("#81/#126 CSV führt weder Herkunftsspalte noch Einbauteil-IDs",
    !kopfMit.includes("Wände (Herkunft)") && !kopfOhne.includes("Wände (Herkunft)")
    && !kopfMit.some((t) => /Herkunft/.test(t))
    && !kopfMit.includes("Einbauteil-IDs (Wand-ID:ID)")
    && !kopfMit.some((t) => /Einbauteil-ID/.test(t)));
  ok("#81 kein Wandname mehr in einer Positionszeile", (() => {
    const zeilen = mitPreis.slice(mitPreis.indexOf(kopfMit) + 1)
      .filter((z) => z.length > 1 && !String(z[0]).startsWith("Summe netto"));
    return zeilen.length > 0 && !zeilen.some((z) => z.some((v) => [NAME("w-a"), NAME("w-b")].some((n) => String(v).includes(n))));
  })());
  ok("#81 EP/GP stehen unmittelbar vor „Produkt (Katalog)“",
    kopfMit.indexOf("GP (EUR)") === kopfMit.indexOf("Produkt (Katalog)") - 1
    && kopfMit.indexOf("EP (EUR)") === kopfMit.indexOf("GP (EUR)") - 1);
  ok("#81 die Spaltenfolge der Gesamtdatei ist genau der neue Satz",
    JSON.stringify(kopfMit) === JSON.stringify(["Einbauteil", "Art", "Fertigmaß (mm)", "Einheit",
      "Menge", "EP (EUR)", "GP (EUR)", "Produkt (Katalog)", "Zuordnung",
      // Entscheid 2026-09-14: die Kommentarspalte gibt es im gleichen Format wie in der
      // Wanddatei, aber stets leer — Kommentare bleiben Wandangaben (#81).
      "Kommentar",
      // #113: der Beschaffungsblock haengt HINTEN an — die Folge davor ist unveraendert.
      ...BESCHAFFUNG_SPALTEN]));
  ok("Preisschalter entfernt genau EP und GP",
    kopfMit.includes("EP (EUR)") && kopfMit.includes("GP (EUR)")
    && !kopfOhne.includes("EP (EUR)") && !kopfOhne.includes("GP (EUR)")
    && kopfMit.length - 2 === kopfOhne.length);
  ok("Preisschalter entfernt den Summenbetrag",
    mitPreis.some(z => String(z[0]).startsWith("Summe netto"))
    && !ohnePreis.some(z => String(z[0]).startsWith("Summe netto")));
  ok("Preisschalter lässt Mengen und IDs unverändert", (() => {
    // Verglichen wird ueber die SPALTENNAMEN, nicht ueber feste Indizes: sonst haengt der Test
    // an der Breite der Fassung (#81 hat sie geaendert).
    const namen = ["Einbauteil", "Einheit", "Menge", "Zuordnung"];
    const spalten = (aoa, kopf) => aoa.slice(aoa.indexOf(kopf) + 1)
      .filter(z => z.length > 1 && !String(z[0]).startsWith("Summe netto"))
      .map(z => namen.map((n) => z[kopf.indexOf(n)]).join("|"));
    return JSON.stringify(spalten(mitPreis, kopfMit)) === JSON.stringify(spalten(ohnePreis, kopfOhne));
  })());
  ok("#81 die Mengen der Datei sind wertgleich der Aggregation (nur die Spalte fiel)", (() => {
    const iM = kopfMit.indexOf("Menge"), iE = kopfMit.indexOf("Einheit");
    const zeilen = mitPreis.slice(mitPreis.indexOf(kopfMit) + 1)
      .filter((z) => z.length > 1 && !String(z[0]).startsWith("Summe netto"));
    return zeilen.length === d.positionen.length
      && d.positionen.every((p, i) => zeilen[i][iM] === p.menge && zeilen[i][iE] === p.unit)
      && gleich(ist(d), erwartet(["w-a", "w-b"]));
  })());
  ok("CSV meldet Vollständigkeit", mitPreis.some(z => z[0] === "Vollständigkeit" && /vollständig – 2 von 2/.test(z[1])));
  const csv = gesamtstuecklisteCsv(d, { datum: "01.01.2026" });
  ok("CSV-Text ist semikolongetrennt; die IDs bleiben in der Aggregation, nicht in der Datei (#126)",
    /;/.test(csv) && d.positionen.flatMap(p => p.ids).length > 0
    && !d.positionen.flatMap(p => p.ids).some(x => csv.includes(x)));
  ok("Dateirumpf nennt Ebene und Bezug", dateiRumpf(d) === "Gesamtstueckliste_Geschoss_EG"
    && dateiRumpf(daten("wand", Z)) === "Baustellenstueckliste_Wand_Wand_EG-01"
    && dateiRumpf(daten("projekt", Z)) === "Gesamtstueckliste_Projekt_Projekt_44");

  // Unvollständige Datei sagt das ausdrücklich und nennt jede Lücke.
  const ML = setzeWand(M, EG, { id: "w-verwaist", name: "Verwaiste Wand" });
  const csvL = gesamtstuecklisteCsv(gesamtDaten(umfang(ML, "geschoss", Z), leser()), { datum: "01.01.2026" });
  ok("unvollständige CSV ist als solche gekennzeichnet", /UNVOLLSTÄNDIG – 2 von 3/.test(csvL));
  ok("unvollständige CSV nennt Lücke mit Pfad und Ursache",
    NAME("w-verwaist", ML) === "Wand_EG-03"
    && /Lücke;Projekt #44 › Haus Nord › EG › Wand_EG-03;.*verwaister Eintrag/.test(csvL));
  ok("unvollständige CSV erfindet keine Nullzeile", !/;0;;;;;;$/m.test(csvL));
}

// ==== Hierarchischer Export (#67): Optionen je Ebene, ZIP-Inhalt = Auswahl, Luecken ========
// Die Mappe bekommt fuer diese Abschnitte eine Katalogzuordnung ([L-12]) — der Export
// gibt den zugeordneten Katalog als EIGENE Datei aus, nie eingebettet.
const MK = setzeKatalogRef(M, "kat-44");
/** SEMBLA-Projekt-v2-Sicht einer Wand — wie store.projektObjekt, hier als reiner Mock. */
const projektObjekt = (id) => ({
  format: "SEMBLA-Projekt", version: 2, name: ELEMENTE[id].name,
  wandelement: ELEMENTE[id].wandelement, eingaben: eingabenFuer(),
});
/** Standard-Parameter des Exports — Klick-Kennungen, nie aktive Zeiger. */
const P = (ueber = {}) => ({
  mappe: MK, ebene: "projekt", gebaeudeId: GEB1, geschossId: EG, wandId: "w-a", wandName: "Wand_EG-01",
  katalog: KATALOG, ...leser(), projektObjekt, preise: true, ...ueber,
});

// ---- 8. Optionen je Ebene: genau die zulaessigen, zyklusfremde gibt es nicht --------------
{
  // Seit #132 traegt die PROJEKTEBENE zusaetzlich die Matrix-Stückliste; die Gebaeudeebene
  // bleibt ohne sie — die Matrix ist eine projektweite Ausgabe.
  // IFC4 je Wand ist seit dem Nachtrag zu #67 wieder auf JEDER Ebene waehlbar.
  ok("#67/#132 Projektebene: Mappe, Gesamtstueckliste, Matrix, Geschosse, Waende, IFC, Katalog",
    JSON.stringify(EXPORT_OPTIONEN.projekt) === JSON.stringify(["mappe", "gesamt", "matrix", "geschosse", "waende", "ifc", "katalog"]));
  ok("#67/#132 Gebaeudeebene: wie Projekt, aber OHNE Matrix",
    JSON.stringify(EXPORT_OPTIONEN.gebaeude) === JSON.stringify(["mappe", "gesamt", "geschosse", "waende", "ifc", "katalog"]));
  ok("#67 Geschossebene: Geschossdaten, Gesamtstueckliste, Waende, IFC — keine Projektmappe",
    JSON.stringify(EXPORT_OPTIONEN.geschoss) === JSON.stringify(["geschoss", "gesamt", "waende", "ifc"]));
  ok("#67 Wandebene: Wanddatei, Baustellenstueckliste und IFC",
    JSON.stringify(EXPORT_OPTIONEN.wand) === JSON.stringify(["wand", "stueckliste", "ifc"]));
  const alleOpt = Object.values(EXPORT_OPTIONEN).flat();
  ok("#67 zyklusfremde Ausgaben sind auf KEINER Ebene waehlbar",
    ["nachweis", "montage", "zeichnung", "zuschnitt"].every((o) => !alleOpt.includes(o)));
  ok("#67 exportOptionen liefert eine Kopie",
    (() => { const a = exportOptionen("wand"); a.push("x"); return EXPORT_OPTIONEN.wand.length === 3; })());
  const wirft = (fn, muster) => { try { fn(); return false; } catch (e) { return muster.test(e.message); } };
  ok("#67 unzulaessige Auswahl wird abgewiesen statt still uebergangen",
    wirft(() => hierarchieExport(["mappe"], P({ ebene: "geschoss" })), /gibt es auf der Ebene/)
    && wirft(() => hierarchieExport(["gesamt"], P({ ebene: "wand" })), /gibt es auf der Ebene/)
    && wirft(() => hierarchieExport(["nachweis"], P()), /gibt es auf der Ebene/));
  ok("#67 leere Auswahl und unbekannte Ebene werden benannt",
    wirft(() => hierarchieExport([], P()), /Keine Datei/)
    && wirft(() => hierarchieExport(["mappe"], P({ ebene: "etage" })), /Unbekannte Exportebene/));
  ok("#67 ohne Mappe ist nur die Wandebene exportierbar",
    wirft(() => hierarchieExport(["mappe"], P({ mappe: null })), /nur die Wandebene/));
}

// ---- 9. ZIP-Inhalt entspricht exakt der Auswahl -------------------------------------------
{
  // Projektebene, alles gewaehlt: 1 Mappe + 3 Geschosse + 4 Waende + 2 CSV + 1 Katalog.
  // Die zweite CSV ist die Einkaufsliste (#113) — sie tritt neben die Gesamtstueckliste.
  const erg = hierarchieExport(["mappe", "gesamt", "geschosse", "waende", "katalog"], P());
  const namen = erg.dateien.map((d) => d.name);
  ok("#67 Projekt-Vollpaket: 11 Dateien, keine Luecke", erg.dateien.length === 11 && erg.luecken.length === 0);
  ok("#67 ZIP-Name nennt Ebene und Projekt", erg.zipName === "SEMBLA_Export_Projekt_" + sicherStamm("Projekt #44"));
  ok("#67 Mappendatei: unveraenderte SEMBLA-Projektmappe v2, heisst NICHT projekt.json", (() => {
    const f = erg.dateien.find((x) => x.name.startsWith("SEMBLA_Projektmappe_"));
    return f && f.data === JSON.stringify(mappeObjekt(MK), null, 2)
      && !namen.some((n) => n.endsWith("projekt.json"));
  })());
  ok("#67 je Geschoss eine Teilmappe unter geschosse/", [EG, OG, EG2].every((gs) =>
    namen.filter((n) => n.startsWith("geschosse/")).some((n) => n.endsWith("__" + gs + ".json"))));
  ok("#67 jede Teilmappe ist GUELTIGES Mappenformat v2 mit genau einem Gebaeude/Geschoss",
    erg.dateien.filter((x) => x.name.startsWith("geschosse/")).every((x) => {
      const t = JSON.parse(x.data);
      return validiereMappe(t).length === 0 && t.format === "SEMBLA-Projektmappe" && t.version === 2
        && t.gebaeude.length === 1 && t.gebaeude[0].geschosse.length === 1
        && t.projekt.id === MK.projekt.id && t.katalog === "kat-44";
    }));
  ok("#67 die Teilmappe traegt genau die Waende ihres Geschosses", (() => {
    const t = JSON.parse(erg.dateien.find((x) => x.name === geschossPfad({ id: EG, name: "EG" })).data);
    return t.gebaeude[0].geschosse[0].waende.map((w) => w.id).join() === "w-a,w-b";
  })());
  ok("#67 je Wand eine SEMBLA-Projekt-v2-Datei unter waende/", ["w-a", "w-b", "w-c", "w-d"].every((id) => {
    const f = erg.dateien.find((x) => x.name === wandPfad({ id, name: ELEMENTE[id].name }));
    return f && f.data === JSON.stringify(projektObjekt(id), null, 2);
  }));
  ok("#67 die Gesamtstueckliste ist bitgleich der bestehende kanonische Pfad", (() => {
    const d = gesamtDaten(umfang(MK, "projekt", Z), leser());
    const soll = gesamtstuecklisteDateien(d, { preise: true, rumpf: dateiRumpf(d) })[0];
    const f = erg.dateien.find((x) => x.name === soll.name);
    return f && f.data === soll.data;
  })());
  ok("#67 der Katalog ist eine eigene Datei im Katalogformat — nirgends eingebettet ([L-12])", (() => {
    const f = erg.dateien.find((x) => x.name.startsWith("SEMBLA_Bauteilkatalog_"));
    return f && f.data === JSON.stringify(katalogObjekt(KATALOG), null, 2)
      && erg.dateien.filter((x) => x.name.startsWith("SEMBLA_Projektmappe_") || x.name.startsWith("geschosse/"))
        .every((x) => !x.data.includes('"produkte"'));
  })());

  // Teilauswahl: genau eine Datei je gewaehlter Einzeloption — mit EINER benannten Ausnahme:
  // `gesamt` liefert seit #113 ZWEI Dateien (Gesamtstueckliste + Einkaufsliste).
  ok("#67 die Auswahl bestimmt den Inhalt exakt",
    hierarchieExport(["mappe"], P()).dateien.length === 1
    && hierarchieExport(["katalog"], P()).dateien.length === 1
    && hierarchieExport(["gesamt"], P()).dateien.length === 2
    && hierarchieExport(["geschosse"], P()).dateien.length === 3
    && hierarchieExport(["waende"], P()).dateien.length === 4);

  // Gebaeudeebene: nur Haus Nord (EG+OG, Waende A/B/C).
  const eb = hierarchieExport(["geschosse", "waende"], P({ ebene: "gebaeude" }));
  ok("#67 Gebaeudeebene: genau die Geschosse und Waende des Gebaeudes",
    eb.dateien.filter((x) => x.name.startsWith("geschosse/")).length === 2
    && eb.dateien.filter((x) => x.name.startsWith("waende/")).length === 3
    && !eb.dateien.some((x) => x.name.includes("w-d"))
    && eb.zipName === "SEMBLA_Export_Gebaeude_" + sicherStamm("Haus Nord"));

  // Geschossebene: Teilmappe + Waende + beide CSVs — und KEINE vollstaendige Projektmappe.
  const eg = hierarchieExport(["geschoss", "gesamt", "waende"], P({ ebene: "geschoss" }));
  ok("#67 Geschossebene: Geschossdaten, Gesamtstueckliste, Einkaufsliste, beide Waende — keine Projektmappe",
    eg.dateien.length === 5
    && eg.dateien.filter((x) => x.name.startsWith("geschosse/")).length === 1
    && eg.dateien.filter((x) => x.name.startsWith("waende/")).length === 2
    && eg.dateien.some((x) => x.name === "Gesamtstueckliste_Geschoss_EG.csv")
    && eg.dateien.some((x) => x.name === "Gesamtstueckliste_Geschoss_EG_Einkaufsliste.csv")
    && !eg.dateien.some((x) => x.name.startsWith("SEMBLA_Projektmappe_"))
    && eg.zipName === "SEMBLA_Export_Geschoss_EG");

  // Wandebene: Wanddatei + Baustellenstueckliste, bitgleich der bestehende Wandpfad.
  const ew = hierarchieExport(["wand", "stueckliste"], P({ ebene: "wand" }));
  const sollW = baueDateien(projektObjekt("w-a"), ["stueckliste"], KATALOG);
  // Seit #126 kommt die EINKAUFSLISTE auch auf der Wandebene dazu — sie ist die
  // massgebliche Bestellunterlage und entsteht auf jeder Ebene.
  ok("#67/#126 Wandebene: Wanddatei + 2 Stuecklisten-CSVs (bitgleich baueDateien) + Einkaufsliste",
    ew.dateien.length === 4
    && ew.dateien[0].name === wandPfad({ id: "w-a", name: "Wand_EG-01" })
    && ew.dateien[1].data === sollW[0].data && ew.dateien[2].data === sollW[1].data
    && ew.dateien[3].name === "Einkaufsliste_Wand_" + sicherStamm("Wand_EG-01") + ".csv"
    && /^SEMBLA – Einkaufsliste \(Beschaffung\)/.test(ew.dateien[3].data)
    && /\nWand;Wand_EG-01\r?\n/.test(ew.dateien[3].data)
    && ew.dateien[1].name === "Baustellenstueckliste_Wand_EG-01.csv"
    && ew.zipName === "SEMBLA_Export_Wand_" + sicherStamm("Wand_EG-01"));
  ok("#67 eine unverortete Wand bleibt ohne Mappe exportierbar", (() => {
    const solo = hierarchieExport(["wand"], P({ ebene: "wand", mappe: null }));
    return solo.dateien.length === 1 && solo.luecken.length === 0;
  })());
  ok("#67 geschossTeilmappe zu unbekanntem Geschoss liefert null statt einer erfundenen Mappe",
    geschossTeilmappe(MK, "gs-fremd") === null);
}

// ---- 10. Luecken: fehlendes Wandelement und fehlender Katalog — benannt, nie ersetzt ------
{
  let ML = setzeWand(MK, EG, { id: "w-verwaist", name: "Verwaiste Wand" });
  const ev = hierarchieExport(["waende"], P({ mappe: ML, ebene: "geschoss" }));
  ok("#67 fehlendes Wandelement: Datei fehlt, Luecke nennt Wand und [L-4]",
    ev.dateien.length === 2
    && !ev.dateien.some((x) => x.name.includes("w-verwaist"))
    && NAME("w-verwaist", ML) === "Wand_EG-03"
    && ev.luecken.length === 1 && /„Wand_EG-03“/.test(ev.luecken[0]) && /L-4/.test(ev.luecken[0]));
  const eg2 = hierarchieExport(["gesamt"], P({ mappe: ML, ebene: "geschoss" }));
  ok("#67 die Gesamtstueckliste meldet ihre Luecken in den Exportluecken mit",
    eg2.luecken.some((l) => /Gesamtstückliste/.test(l) && /Wand_EG-03/.test(l)));
  const ohneRef = hierarchieExport(["katalog"], P({ mappe: M, katalog: null }));
  ok("#67 kein zugeordneter Katalog: keine Datei, benannter Grund ([L-12])",
    ohneRef.dateien.length === 0 && /kein Bauteilkatalog zugeordnet/.test(ohneRef.luecken[0]));
  const refWeg = hierarchieExport(["katalog"], P({ katalog: null }));
  ok("#67 zugeordneter, aber fehlender Katalog: Kennung wird benannt, Referenz bleibt Sache der Mappe",
    refWeg.dateien.length === 0 && /kat-44/.test(refWeg.luecken[0]) && /nicht gespeichert/.test(refWeg.luecken[0]));
  const stWeg = hierarchieExport(["stueckliste"], P({ ebene: "wand", wandId: "w-verwaist", wandName: "Verwaiste Wand", mappe: ML }));
  ok("#67 Baustellenstueckliste ohne Wandelement: Luecke statt erfundener Datei",
    stWeg.dateien.length === 0 && /L-4/.test(stWeg.luecken[0]));
}

// ---- 10a. IFC4 je Wand — wieder im zentralen Export (Nachtrag zu #67) ---------------------
// Mit #67 war das Haekchen „3D-Modell (IFC4)“ versehentlich entfallen. Es kommt auf JEDER
// Ebene zurueck — immer als eine Datei JE WAND unter ifc/, aus dem bestehenden Wandpfad
// (wandelementToIfc), nie als Gesamtmodell. Fehlende Wandelemente werden benannt.
{
  // GUIDs sind zufaellig — verglichen wird deshalb der Inhalt ohne die GUID-Literale.
  const ohneGuid = (t) => String(t).replace(/'[0-9A-Za-z_$]{22}'/g, "'GUID'")
    .replace(/FILE_NAME\([^;]*;/, "FILE_NAME(…);");
  const istIfc4 = (t) => /^ISO-10303-21;/.test(t) && /FILE_SCHEMA\(\('IFC4'\)\)/.test(t)
    && /IFCWALLSTANDARDCASE/.test(t) && /END-ISO-10303-21;\s*$/.test(t);

  ok("#67-IFC ifcPfad: Ordner ifc/, Name__Kennung.ifc wie die Wanddateien",
    ORDNER_IFC === "ifc" && ifcPfad({ id: "w-a", name: "Wand EG/1" }) === "ifc/" + sicherStamm("Wand EG/1") + "__w-a.ifc");

  const ep = hierarchieExport(["ifc"], P());
  ok("#67-IFC Projektebene: je Wand genau eine IFC4-Datei unter ifc/, keine Luecke",
    ep.dateien.length === 4 && ep.luecken.length === 0
    && ["w-a", "w-b", "w-c", "w-d"].every((id) => ep.dateien.some((d) =>
      d.name === ifcPfad({ id, name: ELEMENTE[id].name }))) && ep.dateien.every((d) => istIfc4(d.data)));
  ok("#67-IFC der Inhalt ist der bestehende Wandpfad (wandelementToIfc) — kein zweiter IFC-Pfad",
    ["w-a", "w-d"].every((id) => {
      const f = ep.dateien.find((d) => d.name === ifcPfad({ id, name: ELEMENTE[id].name }));
      return f && ohneGuid(f.data) === ohneGuid(wandelementToIfc(ELEMENTE[id].wandelement));
    }));
  ok("#67-IFC kein Gesamtmodell: keine IFC-Datei ausserhalb von ifc/",
    !ep.dateien.some((d) => /\.ifc$/.test(d.name) && !d.name.startsWith(ORDNER_IFC + "/")));
  const gb = hierarchieExport(["ifc"], P({ ebene: "gebaeude" }));
  ok("#67-IFC Gebaeudeebene: genau die Waende des Gebaeudes",
    gb.dateien.length === 3 && !gb.dateien.some((d) => d.name.includes("w-d")));
  const gs = hierarchieExport(["waende", "ifc"], P({ ebene: "geschoss" }));
  ok("#67-IFC Geschossebene: neben jeder Wanddatei die IFC-Datei derselben Wand",
    gs.dateien.length === 4 && ["w-a", "w-b"].every((id) =>
      gs.dateien.some((d) => d.name === wandPfad({ id, name: ELEMENTE[id].name }))
      && gs.dateien.some((d) => d.name === ifcPfad({ id, name: ELEMENTE[id].name }))));
  const ew = hierarchieExport(["wand", "stueckliste", "ifc"], P({ ebene: "wand" }));
  ok("#67-IFC Wandebene: die IFC-Datei steht hinter der Stueckliste, die uebrigen Dateien bleiben",
    ew.dateien.length === 5 && ew.dateien[4].name === ifcPfad({ id: "w-a", name: "Wand_EG-01" })
    && istIfc4(ew.dateien[4].data) && ew.luecken.length === 0);
  ok("#67-IFC eine unverortete Wand bekommt ihre IFC-Datei auch ohne Mappe", (() => {
    const solo = hierarchieExport(["ifc"], P({ ebene: "wand", mappe: null }));
    return solo.dateien.length === 1 && solo.luecken.length === 0 && istIfc4(solo.dateien[0].data);
  })());
  ok("#67-IFC ohne Haekchen entsteht keine IFC-Datei (bestehende Exporte bleiben gleich)",
    !hierarchieExport(["mappe", "gesamt", "geschosse", "waende", "katalog"], P()).dateien
      .some((d) => /\.ifc$/.test(d.name)));

  // Verwaiste Wand: benannt, nicht still weggelassen — die uebrigen Waende entstehen.
  const ML = setzeWand(MK, EG, { id: "w-verwaist", name: "Verwaiste Wand" });
  const ev = hierarchieExport(["ifc"], P({ mappe: ML, ebene: "geschoss" }));
  ok("#67-IFC fehlendes Wandelement: keine Datei, Luecke nennt Wand, IFC und [L-4]",
    ev.dateien.length === 2 && !ev.dateien.some((d) => d.name.includes("w-verwaist"))
    && ev.luecken.length === 1 && /„Wand_EG-03“/.test(ev.luecken[0])
    && /keine IFC-Datei/.test(ev.luecken[0]) && /L-4/.test(ev.luecken[0]));
  // Ein Wandelement, das wandelementToIfc ablehnt: benannt, der Lauf bricht nicht ab.
  const kaputt = hierarchieExport(["ifc"], P({ ebene: "geschoss",
    holeElement: (id) => id === "w-a" ? { name: "x", wandelement: { name: "x" } } : leser().holeElement(id) }));
  ok("#67-IFC nicht umsetzbares Wandelement: benannt, die uebrigen Waende entstehen",
    kaputt.dateien.length === 1 && kaputt.dateien[0].name === ifcPfad({ id: "w-b", name: ELEMENTE["w-b"].name })
    && kaputt.luecken.length === 1 && /IFC4 nicht erzeugbar/.test(kaputt.luecken[0]));
}

// ==== 11. Mengenfassung der Gesamtstückliste ([P-20], Issue #81) ==========================
// Die manuelle Menge aus Modul 4 ist WANDBEZOGEN. Geprüft wird deshalb an einer Ebene mit
// ZWEI baugleichen Wänden, von denen nur EINE eine Übersteuerung trägt: nur so fällt auf,
// wenn eine Übersteuerung auf die falsche Wand wirkt oder die Aggregation sie doppelt zählt.
{
  const posA = stuecklistePositionen(ELEMENTE["w-a"].wandelement, eingabenFuer(), KATALOG);
  const posI3 = posA.find((p) => p.key === "i3");
  const KENN = mengenKennung(posI3);
  const BER = posI3.menge;                       // berechnete Menge JE WAND
  const UEBER = BER + 7;                         // bewusst != berechnet und != 0
  const FREMD = "rod_std@424242";                // gehört zu keiner gerechneten Position

  /** Nur Wand A trägt Übersteuerungen — Wand B bleibt unangetastet. */
  const mengenA = { [KENN]: UEBER };
  const leserM = (extra = {}) => ({
    ...leser(),
    holeEingaben: (id) => {
      const e = eingabenFuer();
      if (id === "w-a") e.kosten.mengen = { ...mengenA, ...extra };
      return e;
    },
  });
  const umfG = () => umfang(M, "geschoss", Z);
  const zeileI3 = (d) => d.positionen.find((p) => p.key === "i3");

  // (a) BERECHNETE Fassung: bitgleich die bisherigen Mengen, trotz gespeicherter Übersteuerung.
  {
    const dOhne = gesamtDaten(umfG(), leser());                       // ohne Übersteuerung
    const dBer = gesamtDaten(umfG(), leserM());                       // mit, aber berechnet
    ok("#81 berechnete Fassung ist der Default (ohne opts)", dBer.fassung === "berechnet"
      && gesamtDaten(umfG(), leserM(), {}).fassung === "berechnet"
      && gesamtDaten(umfG(), leserM(), { fassung: "quatsch" }).fassung === "berechnet");
    ok("#81 berechnete Fassung: Mengen bitgleich dem bisherigen Pfad",
      gleich(ist(dBer), erwartet(["w-a", "w-b"]))
      && JSON.stringify(dBer.positionen.map((p) => p.menge)) === JSON.stringify(dOhne.positionen.map((p) => p.menge)));
    ok("#81 berechnete Fassung: auch Preise, Status und IDs bleiben unverändert",
      JSON.stringify(dBer.positionen.map((p) => [p.key, p.ep, p.gp, p.status, p.ids.join(" ")]))
      === JSON.stringify(dOhne.positionen.map((p) => [p.key, p.ep, p.gp, p.status, p.ids.join(" ")])));
    ok("#81 berechnete Fassung: keine Zeile ist als manuell gekennzeichnet",
      dBer.positionen.every((p) => p.manuell === false && p.menge_berechnet === p.menge)
      && dBer.mengen.anzahl === 0 && dBer.mengen.fremd.length === 0 && dBer.mengen.ungueltig.length === 0);
    ok("#81 die gespeicherte Übersteuerung wird trotzdem gezählt (sie wirkt hier nur nicht)",
      dBer.mengen.gespeichert === 1);
  }

  // (b) ANGEPASSTE Fassung: wirksame Menge je Wand, berechnete daneben, EP unverändert.
  {
    const dBer = gesamtDaten(umfG(), leserM());
    const dAng = gesamtDaten(umfG(), leserM(), { fassung: "angepasst" });
    const i3Ber = zeileI3(dBer), i3Ang = zeileI3(dAng);
    ok("#81 angepasste Fassung: die Zeile folgt der wirksamen Menge ihrer Wände",
      i3Ang.menge === UEBER + BER && i3Ber.menge === 2 * BER);
    ok("#81 angepasste Fassung: die berechnete Menge steht daneben, nicht an ihrer Stelle",
      i3Ang.menge_berechnet === 2 * BER && i3Ang.manuell === true);
    ok("#81 die Übersteuerung bleibt wandbezogen — nur Wand A ist betroffen", (() => {
      const hA = i3Ang.herkunft.find((h) => h.wandId === "w-a");
      const hB = i3Ang.herkunft.find((h) => h.wandId === "w-b");
      return hA.menge === UEBER && hA.menge_berechnet === BER && hA.manuell === true
        && hB.menge === BER && hB.menge_berechnet === BER && hB.manuell === false;
    })());
    ok("#81 Einzelpreis unverändert nach [P-14], nur der Gesamtpreis folgt",
      i3Ang.ep === i3Ber.ep && i3Ang.produktId === i3Ber.produktId && i3Ang.status === i3Ber.status
      && Math.abs(i3Ang.gp - (UEBER + BER) * i3Ang.ep) < 1e-9);
    ok("#81 jede nicht übersteuerte Zeile bleibt bitgleich der berechneten Fassung",
      dAng.positionen.filter((p) => p.key !== "i3")
        .every((p, i) => p.menge === dBer.positionen.filter((q) => q.key !== "i3")[i].menge && p.manuell === false));
    ok("#81 Zusammenführung und Fertigmaßtrennung bleiben unverändert",
      dAng.positionen.length === dBer.positionen.length
      && JSON.stringify(dAng.positionen.map((p) => [p.key, p.fertigmass_mm, p.produktId]))
        === JSON.stringify(dBer.positionen.map((p) => [p.key, p.fertigmass_mm, p.produktId])));
    ok("#81 die Aggregation schreibt keine Übersteuerung zurück",
      JSON.stringify(mengenA) === JSON.stringify({ [KENN]: UEBER }));
  }

  // (c) Die Datei benennt ihre Fassung im Kopf und führt beide Mengen nebeneinander.
  {
    const dBer = gesamtDaten(umfG(), leserM());
    const dAng = gesamtDaten(umfG(), leserM(), { fassung: "angepasst" });
    const aoaBer = gesamtstuecklisteAoa(dBer, { datum: "01.01.2026" });
    const aoaAng = gesamtstuecklisteAoa(dAng, { datum: "01.01.2026" });
    const zeile = (aoa) => aoa.find((z) => z[0] === "Mengen");
    ok("#81 die berechnete Fassung benennt sich und sagt, dass die Übersteuerung nicht wirkt",
      /^berechnet – abgeleitet aus dem Wandelement/.test(zeile(aoaBer)[1])
      && /1 gespeicherte Übersteuerung\(en\) NICHT angewandt/.test(zeile(aoaBer)[1]));
    ok("#81 die angepasste Fassung benennt sich im Kopf",
      /^angepasst – mit den manuellen Mengen aus Modul 4/.test(zeile(aoaAng)[1])
      && /1 von \d+ Zeile\(n\) betroffen, 1 manuelle Menge\(n\)/.test(zeile(aoaAng)[1]));
    const kopfBer = aoaBer.find((z) => z[0] === "Einbauteil");
    const kopfAng = aoaAng.find((z) => z[0] === "Einbauteil");
    ok("#81 nur die angepasste Fassung hat die Spalte „Menge berechnet“",
      !kopfBer.includes("Menge berechnet") && kopfAng.includes("Menge berechnet")
      && kopfAng.indexOf("Menge berechnet") === kopfAng.indexOf("Menge") + 1
      && kopfAng.includes("Mengenherkunft"));
    ok("#81 „Mengenherkunft“ (manuell/berechnet) bleibt — sie ist nicht die Wandherkunft",
      kopfAng.indexOf("Mengenherkunft") === kopfAng.indexOf("Menge berechnet") + 1
      && !kopfAng.includes("Wände (Herkunft)"));
    ok("#81 auch in der angepassten Fassung stehen EP/GP vor „Produkt (Katalog)“",
      kopfAng.indexOf("GP (EUR)") === kopfAng.indexOf("Produkt (Katalog)") - 1
      && kopfAng.indexOf("EP (EUR)") === kopfAng.indexOf("GP (EUR)") - 1);
    ok("#81 die Zeile trägt wirksame und berechnete Menge nebeneinander", (() => {
      const z = aoaAng.slice(aoaAng.indexOf(kopfAng) + 1).find((r) => r[0] === zeileI3(dAng).label);
      const i = kopfAng.indexOf("Menge");
      return z[i] === UEBER + BER && z[i + 1] === 2 * BER && z[i + 2] === "manuell";
    })());
    ok("#81 der Summenbetrag steht auch in der breiteren Fassung unter seiner Spalte", (() => {
      const s = aoaAng.find((r) => String(r[0]).startsWith("Summe netto"));
      return s.length === kopfAng.length && typeof s[kopfAng.indexOf("GP (EUR)")] === "number";
    })());
    ok("#81 der Preisschalter wirkt in beiden Fassungen gleich", (() => {
      const ohne = gesamtstuecklisteAoa(dAng, { datum: "01.01.2026", preise: false });
      const k = ohne.find((z) => z[0] === "Einbauteil");
      return k.includes("Menge berechnet") && !k.includes("EP (EUR)") && k.length === kopfAng.length - 2;
    })());
  }

  // (d) Nicht anwendbare Übersteuerung: MIT WANDBEZUG benannt, nie angewandt ([P-9]).
  {
    const dAng = gesamtDaten(umfG(), leserM({ [FREMD]: 5 }), { fassung: "angepasst" });
    ok("#81 nicht zuordenbare Übersteuerung wird mit Wandbezug gemeldet",
      dAng.mengen.fremd.length === 1 && dAng.mengen.fremd[0].kennung === FREMD
      && dAng.mengen.fremd[0].wandId === "w-a" && dAng.mengen.fremd[0].wand === "Wand_EG-01"
      && /Haus Nord › EG › Wand_EG-01$/.test(dAng.mengen.fremd[0].pfad));
    ok("#81 sie wird nicht angewandt — die Mengen bleiben wie ohne sie", (() => {
      const rein = gesamtDaten(umfG(), leserM(), { fassung: "angepasst" });
      return JSON.stringify(dAng.positionen.map((p) => p.menge)) === JSON.stringify(rein.positionen.map((p) => p.menge));
    })());
    ok("#81 sie ist KEINE Lücke im Sinne der Vollständigkeit (es fehlt keine Wand)",
      dAng.luecken.length === 0 && dAng.vollstaendig === true && /vollständig/.test(standText(dAng)));
    const csv = gesamtstuecklisteCsv(dAng, { datum: "01.01.2026" });
    ok("#81 der Dateikopf nennt sie mit Wand und Kennung",
      new RegExp("Übersteuerung nicht zuordenbar;Wand_EG-01;" + FREMD + ";").test(csv));
    ok("#81 vor dem Download wird sie als Lücke mit Wandbezug benannt", (() => {
      const l = gesamtMengenLuecken(dAng);
      return l.length === 1 && /Gesamtstückliste, „Wand_EG-01“/.test(l[0]) && /nicht angewandt/.test(l[0]);
    })());
    // Unzulässiger Wert: benannt, nie gerundet, nie gelöscht.
    const dBad = gesamtDaten(umfG(), leserM({ [KENN]: 2.5 }), { fassung: "angepasst" });
    ok("#81 unzulässig gespeicherter Wert: benannt mit Wandbezug, es gilt die berechnete Menge",
      dBad.mengen.ungueltig.length === 1 && dBad.mengen.ungueltig[0].wand === "Wand_EG-01"
      && dBad.mengen.ungueltig[0].kennung === KENN && zeileI3(dBad).menge === 2 * BER);
    ok("#81 der Dateikopf nennt auch den unzulässigen Wert",
      /Übersteuerung unzulässig;Wand_EG-01;/.test(gesamtstuecklisteCsv(dBad, { datum: "01.01.2026" })));
  }

  // (e) Ein Exportlauf, EINE Fassung — für Wand- und Gesamtstückliste (Muss 5).
  {
    const PM = (ueber = {}) => P({ ...leserM(), ebene: "geschoss", ...ueber });
    const egBer = hierarchieExport(["gesamt"], PM());
    const egAng = hierarchieExport(["gesamt"], PM({ fassung: "angepasst" }));
    ok("#81 der Export reicht die Fassung an die Gesamtstückliste durch", (() => {
      const soll = gesamtstuecklisteDateien(
        gesamtDaten(umfang(MK, "geschoss", Z), leserM(), { fassung: "angepasst" }),
        { preise: true, rumpf: "Gesamtstueckliste_Geschoss_EG" })[0];
      return egAng.dateien[0].data === soll.data && egAng.dateien[0].data !== egBer.dateien[0].data;
    })());
    ok("#81 ohne Angabe bleibt die Gesamtstückliste bitgleich dem bisherigen Stand", (() => {
      const soll = gesamtstuecklisteDateien(
        gesamtDaten(umfang(MK, "geschoss", Z), leserM()),
        { preise: true, rumpf: "Gesamtstueckliste_Geschoss_EG" })[0];
      return egBer.dateien[0].data === soll.data;
    })());
    // Beide Stücklistenarten in EINEM Lauf: dieselbe Fassung, geprüft an den Bytes.
    const MW = setzeWand(MK, EG, { id: "w-a", name: "Wand A" });
    const beides = hierarchieExport(["gesamt", "waende"], PM({ mappe: MW, fassung: "angepasst" }));
    ok("#81 ein Exportlauf verwendet für alle Stücklistendateien dieselbe Fassung", (() => {
      const gs = beides.dateien.find((x) => x.name.endsWith(".csv"));
      return /\nMengen;angepasst – mit den manuellen Mengen aus Modul 4/.test(gs.data);
    })());
    const wandAng = hierarchieExport(["stueckliste"], P({ ...leserM(), ebene: "wand", fassung: "angepasst" }));
    ok("#81 dieselbe Wahl trägt auch die Baustellenstückliste der Wand",
      /\nMengen;angepasst – mit den manuellen Mengen aus Modul 4/.test(wandAng.dateien[0].data));
    ok("#81 die Einzelteilliste bleibt in beiden Fassungen abgeleitet und sagt das", (() => {
      const berW = hierarchieExport(["stueckliste"], P({ ...leserM(), ebene: "wand" }));
      return wandAng.dateien[1].data === berW.dateien[1].data
        && /\nMengen;berechnet – Einzelteile werden stets abgeleitet/.test(wandAng.dateien[1].data);
    })());
    ok("#81 nicht anwendbare Übersteuerungen stehen auch im Export vor dem Download", (() => {
      const mitFremd = hierarchieExport(["gesamt"], P({
        ...leserM({ [FREMD]: 5 }), ebene: "geschoss", fassung: "angepasst",
      }));
      return mitFremd.luecken.some((l) => /Gesamtstückliste, „Wand_EG-01“/.test(l) && l.includes(FREMD));
    })());
    ok("#81 in der berechneten Fassung wird nichts als Lücke gemeldet, was nicht wirkt", (() => {
      const berFremd = hierarchieExport(["gesamt"], P({ ...leserM({ [FREMD]: 5 }), ebene: "geschoss" }));
      return !berFremd.luecken.some((l) => l.includes(FREMD));
    })());
  }
}

// ==== 12. Manuelle Menge der GESCHOSSEBENE ([P-20], Issue #81) =============================
// Die Uebersteuerung gilt hier der AGGREGIERTEN Zeile und liegt am Geschoss der Projektmappe.
// Geprueft wird am REALEN Pfad: Mappe ueber die reine Operation -> umfang()/gesamtDaten() ->
// angepasste Geschossdatei ueber hierarchieExport, und zwar am erzeugten Zeileninhalt.
{
  const posA = stuecklistePositionen(ELEMENTE["w-a"].wandelement, eingabenFuer(), KATALOG);
  const posI3 = posA.find((p) => p.key === "i3");
  const KENN = mengenKennung(posI3);                 // „i3@-“
  const BER_JE_WAND = posI3.menge;
  const BER_GESAMT = 2 * BER_JE_WAND;                // Geschoss EG traegt Wand A und B
  const EBENEN_MENGE = BER_GESAMT + 11;              // != berechnet und != 0
  const FREMD = "rod_std@424242";
  const EP = posI3.ep;

  const Zg = { wandId: "w-a", geschossId: EG, gebaeudeId: GEB1 };
  // Die Mappe bekommt die Uebersteuerung ueber die NEUE reine Operation — kein Handgriff
  // am Objekt, damit der Test denselben Weg geht wie Modul 4.
  const MG = setzeGeschossMenge(MK, EG, KENN, EBENEN_MENGE);
  const roh = (m) => geschossMengen(m, EG);
  const d = (mappe, opts) => gesamtDaten(umfang(mappe, "geschoss", Zg), leser(),
    { ...(opts || {}), ebenenMengen: roh(mappe) });
  const zeileI3 = (dat) => dat.positionen.find((p) => p.key === "i3");
  const csvZeile = (dat, praefix) => gesamtstuecklisteCsv(dat, { datum: "01.01.2026" })
    .split("\n").find((z) => z.startsWith(praefix));

  // (a) Angepasste Fassung: wirksame Menge, berechnete daneben, GP folgt, EP unveraendert.
  {
    const dOhne = gesamtDaten(umfang(MK, "geschoss", Zg), leser());
    const dBer = d(MG);
    const dAng = d(MG, { fassung: "angepasst" });
    const i3 = zeileI3(dAng);
    ok("#81 Geschoss: die aggregierte Zeile folgt der manuellen Menge des Geschosses",
      i3.menge === EBENEN_MENGE && zeileI3(dBer).menge === BER_GESAMT);
    ok("#81 Geschoss: die berechnete Menge steht daneben, nicht an ihrer Stelle",
      i3.menge_berechnet === BER_GESAMT && i3.manuell_ebene === true);
    ok("#81 Geschoss: der Gesamtpreis folgt der wirksamen Menge bei unveraendertem Einzelpreis",
      i3.ep === EP && Math.abs(i3.gp - EBENEN_MENGE * EP) < 1e-9);
    ok("#81 Geschoss: jede andere Zeile bleibt bitgleich der berechneten Fassung",
      JSON.stringify(dAng.positionen.filter((p) => p.key !== "i3").map((p) => [p.key, p.menge, p.gp]))
      === JSON.stringify(dBer.positionen.filter((p) => p.key !== "i3").map((p) => [p.key, p.menge, p.gp])));
    ok("#81 Geschoss: die WANDbezogenen Herkuenfte bleiben unangetastet auflösbar",
      i3.herkunft.length === 2 && i3.herkunft.every((h) => h.menge === BER_JE_WAND));
    ok("#81 Geschoss: die Summe folgt der wirksamen Menge (kein zweiter Mengenstand)",
      Math.abs(dAng.summe.summe - (dBer.summe.summe + (EBENEN_MENGE - BER_GESAMT) * EP)) < 1e-9);
    ok("#81 Geschoss: die Aggregation schreibt nichts in die Mappe zurueck",
      roh(MG)[KENN] === EBENEN_MENGE && Object.keys(roh(MG)).length === 1);
    // In der berechneten Fassung wird die Zeile NICHT ANGEFASST — sie traegt deshalb nicht
    // einmal ein `manuell_ebene: false`. Genau das ist der Nachweis der Byte-Gleichheit.
    ok("#81 Geschoss: die berechnete Fassung ist wertgleich dem Stand ohne Uebersteuerung",
      gleich(ist(dBer), ist(dOhne)) && zeileI3(dBer).manuell_ebene === undefined
      && dBer.mengen.ebene.anzahl === 0 && dBer.mengen.ebene.gespeichert === 1
      && JSON.stringify(dBer.positionen) === JSON.stringify(dOhne.positionen));

    // Die Datei ist der eigentliche Nachweis: beide Werte gleichzeitig in einer Zeile.
    const zAng = csvZeile(dAng, "Stein i3");
    const zBer = csvZeile(dBer, "Stein i3");
    ok("#81 Geschoss: die angepasste Datei traegt wirksame UND berechnete Menge",
      zAng.includes(";" + EBENEN_MENGE + ";" + BER_GESAMT + ";manuell (Geschoss);"));
    ok("#81 Geschoss: die Datei nennt die Herkunft der Uebersteuerung als Geschoss",
      /;manuell \(Geschoss\);/.test(zAng) && !/;manuell;/.test(zAng));
    ok("#81 Geschoss: der Dateikopf zaehlt Wand- und Geschossherkunft getrennt",
      /\nMengen Geschoss;1 von \d+ Zeile\(n\) mit manueller Menge des Geschosses \(1 gespeichert\)/
        .test(gesamtstuecklisteCsv(dAng, { datum: "01.01.2026" }))
      && /\nMengen;angepasst – mit den manuellen Mengen aus Modul 4 · 0 von/
        .test(gesamtstuecklisteCsv(dAng, { datum: "01.01.2026" })));
    ok("#81 Geschoss: die berechnete Fassung sagt, dass die Uebersteuerung nicht wirkt",
      /\nMengen Geschoss;1 gespeicherte Übersteuerung\(en\) des Geschosses NICHT angewandt/
        .test(gesamtstuecklisteCsv(dBer, { datum: "01.01.2026" }))
      && zBer.includes(";" + BER_GESAMT + ";"));
  }

  // (b) Ruecksetzen: der Schluessel ist weg, die Ausgabe ist der Ausgangsstand.
  {
    const zurueck = setzeGeschossMenge(MG, EG, KENN, null);
    ok("#81 Geschoss: Ruecksetzen entfernt den Schluessel vollstaendig",
      !Object.prototype.hasOwnProperty.call(roh(zurueck), KENN)
      && JSON.stringify(mappeObjekt(zurueck)) === JSON.stringify(mappeObjekt(MK)));
    const dOhne = gesamtDaten(umfang(MK, "geschoss", Zg), leser());
    ok("#81 Geschoss: danach ist die berechnete Fassung wertgleich dem Stand ohne Uebersteuerung",
      gesamtstuecklisteCsv(d(zurueck), { datum: "01.01.2026" })
      === gesamtstuecklisteCsv(dOhne, { datum: "01.01.2026" }));
    ok("#81 Geschoss: und auch die angepasste Fassung uebersteuert dann nichts",
      d(zurueck, { fassung: "angepasst" }).positionen.every((p) => p.manuell_ebene === false));
  }

  // (c) Nicht zuordenbar, unzulaessig, mehrdeutig — benannt und NICHT angewandt ([P-9]).
  {
    const mitFremd = setzeGeschossMenge(MG, EG, FREMD, 5);
    const dF = d(mitFremd, { fassung: "angepasst" });
    ok("#81 Geschoss: eine nicht zuordenbare Kennung wird namentlich gemeldet",
      dF.mengen.ebene.fremd.length === 1 && dF.mengen.ebene.fremd[0] === FREMD);
    ok("#81 Geschoss: sie wird nicht angewandt und ist keine Vollstaendigkeitsluecke",
      dF.positionen.filter((p) => p.manuell_ebene).length === 1
      && dF.luecken.length === 0 && dF.vollstaendig === true);
    ok("#81 Geschoss: die Datei nennt sie mit Kennung, ohne Wandnamen",
      /\nGeschoss-Übersteuerung nicht zuordenbar;;rod_std@424242;/
        .test(gesamtstuecklisteCsv(dF, { datum: "01.01.2026" })));
    ok("#81 Geschoss: sie bleibt gespeichert (nicht geloescht, nicht umgehaengt)",
      roh(mitFremd)[FREMD] === 5);

    // Ein unzulaessig GESPEICHERTER Wert (etwa aus einer fremden Datei) — die reine
    // Operation nimmt ihn nicht an, die Mappe kann ihn aber tragen.
    const mitMuell = JSON.parse(JSON.stringify(mappeObjekt(MK)));
    for (const g of mitMuell.gebaeude) {
      for (const gs of g.geschosse) if (gs.id === EG) gs.mengen = { [KENN]: "viele" };
    }
    const dU = gesamtDaten(umfang(mitMuell, "geschoss", Zg), leser(),
      { fassung: "angepasst", ebenenMengen: geschossMengen(mitMuell, EG) });
    ok("#81 Geschoss: ein unzulaessiger Wert wird benannt, es gilt die berechnete Menge",
      dU.mengen.ebene.ungueltig.length === 1
      && dU.mengen.ebene.ungueltig[0].kennung === KENN
      && zeileI3(dU).menge === BER_GESAMT && zeileI3(dU).manuell_ebene === false);
    ok("#81 Geschoss: die Datei nennt auch ihn",
      /\nGeschoss-Übersteuerung unzulässig;;i3@-;/
        .test(gesamtstuecklisteCsv(dU, { datum: "01.01.2026" })));
    ok("#81 Geschoss: er wird von der Ableitung nicht bereinigt",
      geschossMengen(mitMuell, EG)[KENN] === "viele"
      && validiereMappe(mitMuell).length === 0);

    // MEHRDEUTIG: dieselbe Positionskennung, zwei gefaltete Zeilen (Wand B ohne
    // Steinauswahl -> anderer Auflösungsstatus und kein EP). Dann wirkt sie auf KEINE.
    {
      const leserZwei = () => ({
        ...leser(),
        holeEingaben: (id) => {
          const e = eingabenFuer();
          if (id === "w-b") e.planung.produkte.rollen.i3 = [];
          return e;
        },
      });
      const dM = gesamtDaten(umfang(MG, "geschoss", Zg), leserZwei(),
        { fassung: "angepasst", ebenenMengen: roh(MG) });
      const i3Zeilen = dM.positionen.filter((p) => p.key === "i3");
      ok("#81 Geschoss: die Faltung erzeugt hier wirklich zwei Zeilen derselben Kennung",
        i3Zeilen.length === 2 && i3Zeilen.every((p) => mengenKennung(p) === KENN));
      ok("#81 Geschoss: eine mehrdeutige Kennung wird gemeldet, nicht angewandt",
        dM.mengen.ebene.mehrdeutig.length === 1
        && dM.mengen.ebene.mehrdeutig[0].kennung === KENN
        && dM.mengen.ebene.mehrdeutig[0].zeilen === 2
        && dM.mengen.ebene.anzahl === 0
        && i3Zeilen.every((p) => p.manuell_ebene === false && p.menge === p.menge_berechnet));
      ok("#81 Geschoss: keine Doppelwirkung und keine stille Wahl",
        i3Zeilen.reduce((a, p) => a + p.menge, 0) === BER_GESAMT
        && i3Zeilen.every((p) => p.__emehrdeutig === true));
      ok("#81 Geschoss: die Datei nennt die Mehrdeutigkeit mit Zeilenzahl",
        /\nGeschoss-Übersteuerung mehrdeutig;;i3@-;.*2 Zeilen tragen diese Positionskennung/
          .test(gesamtstuecklisteCsv(dM, { datum: "01.01.2026" })));
    }
  }

  // (d) must_not 4: Gebaeude- und Projektebene bleiben unberuehrt — nicht angewandt,
  // nicht gezaehlt, nicht erwaehnt, und die Datei ist BYTE-gleich.
  {
    for (const ebene of ["gebaeude", "projekt"]) {
      const ohne = gesamtDaten(umfang(MK, ebene, Zg), leser(), { fassung: "angepasst" });
      const mit = gesamtDaten(umfang(MG, ebene, Zg), leser(),
        { fassung: "angepasst", ebenenMengen: roh(MG) });
      ok(`#81 ${ebene}: die Geschoss-Uebersteuerung wirkt dort nicht und wird nicht gezaehlt`,
        mit.mengen.ebene === null && ohne.mengen.ebene === null
        && mit.positionen.every((p) => !p.manuell_ebene));
      ok(`#81 ${ebene}: die Datei ist byte-gleich dem Stand ohne Uebersteuerung`,
        gesamtstuecklisteCsv(mit, { datum: "01.01.2026" })
        === gesamtstuecklisteCsv(ohne, { datum: "01.01.2026" }));
    }
    const wandEbene = gesamtDaten(umfang(MG, "wand", Zg), leser(),
      { fassung: "angepasst", ebenenMengen: roh(MG) });
    ok("#81 wand: die Geschoss-Uebersteuerung erreicht die Wandebene nicht",
      wandEbene.mengen.ebene === null && wandEbene.positionen.every((p) => !p.manuell_ebene));
  }

  // (e) Der REALE Exportpfad: hierarchieExport liest die Mappe selbst und reicht durch.
  {
    const PG = (ueber = {}) => P({ mappe: MG, ebene: "geschoss", ...ueber });
    const ang = hierarchieExport(["gesamt"], PG({ fassung: "angepasst" }));
    const ber = hierarchieExport(["gesamt"], PG());
    const csvVon = (erg) => erg.dateien.find((x) => x.name.endsWith(".csv")).data;
    ok("#81 Export: die angepasste Geschossdatei traegt die manuelle Menge des Geschosses",
      csvVon(ang).split("\n").find((z) => z.startsWith("Stein i3"))
        .includes(";" + EBENEN_MENGE + ";" + BER_GESAMT + ";manuell (Geschoss);"));
    ok("#81 Export: die berechnete Geschossdatei traegt die abgeleitete Menge",
      csvVon(ber).split("\n").find((z) => z.startsWith("Stein i3")).includes(";" + BER_GESAMT + ";"));
    ok("#81 Export: die Datei ist bitgleich der direkten Ableitung (kein zweiter Pfad)",
      csvVon(ang) === gesamtstuecklisteCsv(
        gesamtDaten(umfang(MG, "geschoss", { ...Zg }), leser(),
          { fassung: "angepasst", ebenenMengen: roh(MG) }),
        { datum: csvVon(ang).split("\n").find((z) => z.startsWith("Datum;")).slice(6) }));
    ok("#81 Export: ohne Mappe/Geschossbezug bleibt die Ableitung bitgleich dem Altstand",
      csvVon(hierarchieExport(["gesamt"], P({ mappe: MK, ebene: "geschoss", fassung: "angepasst" })))
      === csvVon(hierarchieExport(["gesamt"], PG({ mappe: MK, fassung: "angepasst" }))));
    ok("#81 Export: eine nicht anwendbare Geschoss-Uebersteuerung steht VOR dem Download",
      hierarchieExport(["gesamt"],
        P({ mappe: setzeGeschossMenge(MG, EG, FREMD, 5), ebene: "geschoss", fassung: "angepasst" }))
        .luecken.some((l) => /Gesamtstückliste \(Geschoss\)/.test(l) && l.includes(FREMD)));
    ok("#81 Export: in der berechneten Fassung wird nichts als Luecke gemeldet, was nicht wirkt",
      !hierarchieExport(["gesamt"],
        P({ mappe: setzeGeschossMenge(MG, EG, FREMD, 5), ebene: "geschoss" }))
        .luecken.some((l) => l.includes(FREMD)));
    ok("#81 Export: gesamtMengenLuecken nennt Geschoss-Eintraege ohne Wandnamen",
      gesamtMengenLuecken(d(setzeGeschossMenge(MG, EG, FREMD, 5), { fassung: "angepasst" }))
        .every((l) => !/„undefined“|, „“/.test(l)));
  }

  // (f) Die Verrechnung selbst: in der berechneten Fassung wird NICHTS angefasst.
  {
    const zeilen = [{ key: "i3", label: "Stein i3", menge: 5, menge_berechnet: 5, ep: 2, gp: 10, fertigmass_mm: null }];
    const e = wirksameEbenenMengen(zeilen, { "i3@-": 9 }, { anwenden: false });
    ok("#81 wirksameEbenenMengen: berechnete Fassung laesst die Zeilen unberuehrt",
      e.positionen === zeilen && e.anzahl === 0 && e.gespeichert === 1
      && e.fremd.length === 0 && e.ungueltig.length === 0 && e.mehrdeutig.length === 0);
    const a = wirksameEbenenMengen(zeilen, { "i3@-": 9 }, { anwenden: true });
    ok("#81 wirksameEbenenMengen: angepasste Fassung setzt Menge und GP, nie den EP",
      a.positionen[0].menge === 9 && a.positionen[0].menge_berechnet === 5
      && a.positionen[0].gp === 18 && a.positionen[0].ep === 2 && a.anzahl === 1
      && zeilen[0].menge === 5);
    ok("#81 wirksameEbenenMengen: ohne gespeicherte Menge bleibt alles wie berechnet",
      wirksameEbenenMengen(zeilen, null, { anwenden: true }).positionen[0].menge === 5);
  }
}

// ---- 12. Beschaffungsblock in beiden Stuecklistendateien (#113) -------------------------
//
// Realer Pfad: eine gerechnete Musterwand laeuft mit einem Katalog, dessen Produkte TEILS
// vollstaendig und TEILS gar nicht mit Beschaffungsangaben gepflegt sind, durch
// `stuecklisteAoa` UND `gesamtstuecklisteAoa`. Geprueft werden Spaltenkoepfe, die Zellen der
// aufgeloesten und der nicht aufgeloesten Zeilen und die Wertgleichheit ALLER bisherigen
// Spalten gegen den Stand ohne gepflegte Beschaffungsangaben — verglichen ueber
// SPALTENNAMEN, nie ueber Endindizes (sonst haengt der Test an der Breite des Blocks).
{
  /** Kopfzeile der Tabelle (die Zeile, die mit „Einbauteil“ beginnt). */
  const kopfvon = (aoa) => aoa.find((z) => z[0] === "Einbauteil") || [];
  /** Datenzeilen unterhalb des Kopfs (ohne Summen-/Leerzeilen). */
  const datenvon = (aoa) => {
    const k = kopfvon(aoa);
    return aoa.slice(aoa.indexOf(k) + 1)
      .filter((z) => z.length > 1 && !String(z[0]).startsWith("Summe netto") && !String(z[0]).startsWith("€/m²"));
  };
  /** Wert EINER benannten Spalte in der Zeile eines Einbauteils. */
  const zelle = (aoa, label, spalte) => {
    const k = kopfvon(aoa), z = datenvon(aoa).find((r) => r[0] === label);
    return z ? z[k.indexOf(spalte)] : undefined;
  };
  /** Der ganze Beschaffungsblock einer Zeile, in der Reihenfolge der Spalten. */
  const block = (aoa, label) => BESCHAFFUNG_SPALTEN.map((sp) => zelle(aoa, label, sp));

  // Zwei Kataloge, gleiche Produkte und gleiche PREISE: nur die Beschaffungsangaben
  // unterscheiden sie. `KAT_OHNE` ist der bestehende Testkatalog (keinerlei Pflege),
  // `KAT_MIT` pflegt GENAU ZWEI Produkte vollstaendig und laesst alle uebrigen unberuehrt.
  const KAT_OHNE = JSON.parse(JSON.stringify(KATALOG));
  const KAT_MIT = JSON.parse(JSON.stringify(KATALOG));
  const gepflegt = {
    "stein-i3": { norm: "DIN 18152", werkstoff: "Leichtbeton", guete: "LAC 2", oberflaeche: "unbehandelt",
                  hersteller: "Polycare", artikelnr: "PC-I3-375" },
    "rod-1000": { norm: "DIN 976-1", werkstoff: "Stahl (1.0718)", guete: "8.8", oberflaeche: "verzinkt",
                  hersteller: "Würth", artikelnr: "021405532" },
  };
  for (const pr of KAT_MIT.produkte) if (gepflegt[pr.id]) Object.assign(pr, gepflegt[pr.id]);
  // Gegenprobe zur Anlage: ein Produkt OHNE jedes Maßfeld muss eine leere Abmessung geben.
  const ohneMass = KAT_MIT.produkte.find((pr) => pr.id === "kuppl");
  ohneMass.norm = "DIN 6334";
  ohneMass.hersteller = "Würth";

  const W = ELEMENTE["w-a"].wandelement;
  const EING = eingabenFuer();
  const OPTD = { datum: "01.01.2026" };
  const wandOhne = stuecklisteAoa(W, EING, OPTD, KAT_OHNE);
  const wandMit = stuecklisteAoa(W, EING, OPTD, KAT_MIT);
  const kopfW = kopfvon(wandMit);

  // (a) Der Block haengt HINTEN an — davor steht die bisherige Folge unveraendert.
  ok("#113 die Wandstückliste hängt den Beschaffungsblock hinter die bisherigen Spalten",
    JSON.stringify(kopfW.slice(-BESCHAFFUNG_SPALTEN.length)) === JSON.stringify([...BESCHAFFUNG_SPALTEN])
    && kopfW[kopfW.length - BESCHAFFUNG_SPALTEN.length - 1] === "Kommentar"
    && JSON.stringify(kopfW.slice(0, -BESCHAFFUNG_SPALTEN.length))
       === JSON.stringify(kopfvon(wandOhne).slice(0, -BESCHAFFUNG_SPALTEN.length)));
  ok("#113 die Blockspalten stehen in der Reihenfolge des Issues",
    JSON.stringify([...BESCHAFFUNG_SPALTEN]) === JSON.stringify(["Produktbezeichnung", "Norm / Typ",
      "Werkstoff", "Güte", "Oberfläche", "Gewinde", "Abmessung (mm)", "Hersteller", "Artikelnummer"]));

  // (b) Ein vollstaendig gepflegtes Produkt steht WORTGLEICH zum Katalog in der Zeile.
  const labelI3 = datenvon(wandMit).map((z) => z[0]).find((l) => /i3/i.test(String(l)));
  const labelRod = datenvon(wandMit).map((z) => z[0]).find((l) => /^(\S+ )?Gewindestange (unten |Mitte |oben )?1\.000 mm/.test(String(l)));   // T10: Baugruppe mit Typ
  ok("#113 Testvoraussetzung: die Zeilen der gepflegten Produkte sind auffindbar",
    !!labelI3 && !!labelRod);
  ok("#113 ein vollständig gepflegtes Produkt steht wortgleich zum Katalog in der Zeile",
    JSON.stringify(block(wandMit, labelI3)) === JSON.stringify(["Stein i3", "DIN 18152",
      "Leichtbeton", "LAC 2", "unbehandelt", "", "375 × 200 × 125", "Polycare", "PC-I3-375"]));
  ok("#113 auch bei der Gewindestange, samt Gewinde und Länge",
    JSON.stringify(block(wandMit, labelRod)) === JSON.stringify(["Stange 1000", "DIN 976-1",
      "Stahl (1.0718)", "8.8", "verzinkt", "M10", "L 1000", "Würth", "021405532"]));

  // (c) Nicht gepflegtes Feld -> LEERE Zelle, kein Platzhalter, kein geratener Wert.
  // Ohne Pflege bleiben genau die TEXTfelder leer; Bezeichnung und Abmessung kommen aus den
  // ohnehin vorhandenen Produktfeldern und sind keine „gepflegte Beschaffungsangabe“.
  ok("#113 ein nicht gepflegtes Beschaffungsfeld bleibt leer, ohne Platzhalter",
    JSON.stringify(block(wandOhne, labelI3))
      === JSON.stringify(["Stein i3", "", "", "", "", "", "375 × 200 × 125", "", ""]));
  const labelKuppl = datenvon(wandMit).map((z) => z[0]).find((l) => /^Kopplungsmutter/.test(String(l)));   // T10: nicht die Baugruppe „ohne Kopplungsmutter“
  ok("#113 ein Produkt ohne Maßfelder hat eine leere Abmessung",
    !!labelKuppl && zelle(wandMit, labelKuppl, "Abmessung (mm)") === ""
    && zelle(wandMit, labelKuppl, "Norm / Typ") === "DIN 6334");

  // (d) Ohne eindeutig aufgeloestes Produkt: LEERE Zellen, unveraenderter Zuordnungsgrund.
  {
    const ohneAuswahl = JSON.parse(JSON.stringify(EING));
    ohneAuswahl.planung.produkte.rollen.i3 = [];
    const aoa = stuecklisteAoa(W, ohneAuswahl, OPTD, KAT_MIT);
    ok("#113 eine Position ohne eindeutig aufgelöstes Produkt trägt leere Beschaffungszellen",
      block(aoa, labelI3).every((v) => v === "")
      && zelle(aoa, labelI3, "Zuordnung") === zelle(stuecklisteAoa(W, ohneAuswahl, OPTD, KAT_OHNE), labelI3, "Zuordnung")
      && zelle(aoa, labelI3, "Zuordnung") === "kein Produkt gewählt"
      && zelle(aoa, labelI3, "Produkt (Katalog)") === "");
    // Gegenprobe an einer real unaufgeloesten Zeile des ungestoerten Stands (Sonderzuschnitt,
    // nachrichtliche Menge): auch dort bleibt der Block leer und der Grund erhalten.
    const roh = stuecklistePositionen(W, EING, KAT_MIT).filter((x) => x.produkt == null);
    ok("#113 auch die reale unaufgelöste Zeile bleibt leer und behält ihren Grund",
      roh.length > 0 && roh.every((x) => block(wandMit, x.label).every((v) => v === "")
        && zelle(wandMit, x.label, "Zuordnung") === x.statusText));
  }

  // (e) Beide Mengenfassungen nach [P-20] tragen denselben Blockinhalt.
  {
    const ang = stuecklisteAoa(W, EING, { ...OPTD, fassung: "angepasst" }, KAT_MIT);
    ok("#113 der Block steht in beiden Mengenfassungen mit demselben Inhalt",
      JSON.stringify(kopfvon(ang).slice(-BESCHAFFUNG_SPALTEN.length)) === JSON.stringify([...BESCHAFFUNG_SPALTEN])
      && JSON.stringify(block(ang, labelI3)) === JSON.stringify(block(wandMit, labelI3))
      && JSON.stringify(block(ang, labelRod)) === JSON.stringify(block(wandMit, labelRod)));
  }

  // (f) KEINE Ableitung: alle bisherigen Spalten und die Summenzeilen sind wertgleich.
  // AUSGENOMMEN ist seit dem Entscheid 2026-09-14 die Spalte "Art": die Teileart wird aus dem
  // Norm-Feld des aufgeloesten Produkts abgeleitet (Normteil) und haengt damit BEWUSST an der
  // Beschaffungspflege — sie ist keine unabhaengige Altspalte mehr.
  const bisher = (aoa) => {
    const k = kopfvon(aoa);
    const namen = k.slice(0, -BESCHAFFUNG_SPALTEN.length).filter((n) => n !== "Art");
    return JSON.stringify([
      namen,
      datenvon(aoa).map((z) => namen.map((n) => z[k.indexOf(n)])),
      aoa.filter((z) => /^(Summe netto|€\/m²)/.test(String(z[0]))),
    ]);
  };
  ok("#113 Wanddatei: Mengen, Fertigmaß, EP, GP und die Summenzeilen bleiben wertgleich",
    bisher(wandMit) === bisher(wandOhne));

  // (g) Gesamtstückliste: derselbe Block, dieselbe Reihenfolge, dieselben Werte.
  {
    const les = (kat) => ({ holeElement: (id) => ELEMENTE[id] || null,
                            holeEingaben: () => eingabenFuer(), katalog: kat });
    const gOhne = gesamtstuecklisteAoa(gesamtDaten(umfang(M, "geschoss", Z), les(KAT_OHNE)), OPTD);
    const gMit = gesamtstuecklisteAoa(gesamtDaten(umfang(M, "geschoss", Z), les(KAT_MIT)), OPTD);
    const kopfG = kopfvon(gMit);
    ok("#113 die Gesamtstückliste führt dieselben Blockspalten in derselben Reihenfolge",
      JSON.stringify(kopfG.slice(-BESCHAFFUNG_SPALTEN.length))
        === JSON.stringify(kopfW.slice(-BESCHAFFUNG_SPALTEN.length))
      && kopfG[kopfG.length - BESCHAFFUNG_SPALTEN.length - 1] === "Kommentar"
      && kopfG[kopfG.length - BESCHAFFUNG_SPALTEN.length - 2] === "Zuordnung");
    ok("#113 die Gesamtstückliste trägt dieselben Beschaffungswerte wie die Wanddatei",
      JSON.stringify(block(gMit, labelI3)) === JSON.stringify(block(wandMit, labelI3))
      && JSON.stringify(block(gMit, labelRod)) === JSON.stringify(block(wandMit, labelRod)));
    ok("#113 Gesamtdatei: eine unaufgelöste Zeile bleibt leer und behält ihren Grund",
      datenvon(gMit).filter((z) => z[kopfG.indexOf("Produkt (Katalog)")] === "").length > 0
      && datenvon(gMit).every((z) => z[kopfG.indexOf("Produkt (Katalog)")] !== ""
        || BESCHAFFUNG_SPALTEN.every((sp) => z[kopfG.indexOf(sp)] === "")));
    ok("#113 Gesamtdatei: alle bisherigen Spalten und die Summenzeile bleiben wertgleich",
      bisher(gMit) === bisher(gOhne));
    // Der Vollstaendigkeitsvermerk haengt NICHT mehr an der letzten Spalte, sondern unter
    // „Zuordnung“ — sonst waere er mit dem angehaengten Block mitgewandert.
    const sz = gMit.find((z) => String(z[0]).startsWith("Summe netto"));
    ok("#113 der Vollständigkeitsvermerk steht unter „Zuordnung“, nicht in der letzten Spalte",
      /Positionen bepreist/.test(String(sz[kopfG.indexOf("Zuordnung")]))
      && sz[kopfG.length - 1] === undefined || sz[kopfG.length - 1] === "");
    ok("#113 der Summenbetrag steht weiterhin unter seiner GP-Spalte",
      typeof sz[kopfG.indexOf("GP (EUR)")] === "number");
  }
}

// ---- 13. Einkaufsliste je Katalogprodukt als zweite Datei (#113) -------------------------
//
// Realer Pfad: Core → Katalog → `gesamtDaten` → `gesamtstuecklisteDateien`. Geprueft werden
// die Byte-Gleichheit der ersten Datei, die Aggregation je Produkt und Einheit, die
// Einbaustellen-Spalte, der Beschaffungsblock, der Klaerungsblock und die Wortgleichheit des
// Kopfes. Die Einheitentrennung kann ueber `loesePreis` gar nicht real entstehen ([P-14]
// rechnet Einheiten nicht um) und wird darum ausdruecklich als Eigenschaft der Funktion an
// einem synthetischen Datenobjekt geprueft.
{
  const OPTD = { datum: "01.01.2026" };
  // Derselbe Testkatalog, zwei Produkte vollstaendig gepflegt — mehr wird nicht angefasst.
  const KAT = JSON.parse(JSON.stringify(KATALOG));
  for (const pr of KAT.produkte) {
    if (pr.id === "stein-i3") {
      Object.assign(pr, { norm: "DIN 18152", werkstoff: "Leichtbeton", guete: "LAC 2",
        oberflaeche: "unbehandelt", hersteller: "Polycare", artikelnr: "PC-I3-375" });
    }
    if (pr.id === "kuppl") {
      Object.assign(pr, { norm: "DIN 6334", werkstoff: "Stahl", guete: "8",
        oberflaeche: "verzinkt", gewinde: "M10", hersteller: "Würth", artikelnr: "024010" });
    }
  }
  // ZWEI Verwendungsrollen auf DASSELBE Produkt: so tragen zwei verschiedene Einbaustellen
  // dieselbe Artikelnummer — genau der Fall, den die Einkaufsliste zusammenfassen soll.
  const eingabenDoppelt = () => {
    const e = eingabenFuer();
    e.planung.produkte.rollen.senkkopf = ["kuppl"];
    return e;
  };
  const les = { holeElement: (id) => ELEMENTE[id] || null,
                holeEingaben: () => eingabenDoppelt(), katalog: KAT };
  const d = gesamtDaten(umfang(M, "geschoss", Z), les);
  const dateien = gesamtstuecklisteDateien(d, { preise: true, rumpf: dateiRumpf(d), ...OPTD });

  /** Artikelzeilen: zwischen der Spaltenueberschrift und der Leerzeile vor dem Klaerungsblock. */
  const aoa = einkaufslisteAoa(d, OPTD);
  const iKopf = aoa.findIndex((z) => z[0] === "Produkt-ID (Katalog)");
  const iKlaer = aoa.findIndex((z) => z[0] === KLAERUNG_TITEL);
  const artikel = aoa.slice(iKopf + 1, iKlaer - 1);
  const klaerZeilen = aoa.slice(aoa.findIndex((z, i) => i > iKlaer && z[0] === "Einbauteil") + 1);
  const zelle = (id, spalte) => {
    const z = artikel.find((r) => r[0] === id);
    return z ? z[EINKAUF_SPALTEN.indexOf(spalte)] : undefined;
  };

  // (a) Akzeptanztest 1: zwei Dateien, die erste byte-gleich zum bisherigen Stand.
  ok("#113 der Export einer Stufe liefert zwei Dateien",
    dateien.length === 2
    && dateien[0].name === "Gesamtstueckliste_Geschoss_EG.csv"
    && dateien[1].name === "Gesamtstueckliste_Geschoss_EG_Einkaufsliste.csv");
  ok("#113 die erste Datei ist byte-gleich der unveraenderten Gesamtstueckliste",
    dateien[0].data === gesamtstuecklisteCsv(d, { preise: true, ...OPTD }));
  ok("#113 die zweite Datei ist bitgleich der einen Ableitung (kein zweiter Pfad)",
    dateien[1].data === einkaufslisteCsv(d, OPTD));

  // (b) Akzeptanztest 2: gleiches Produkt, gleiche Einheit -> EINE Zeile, beide Einbaustellen.
  const posKuppl = d.positionen.filter((p) => p.produktId === "kuppl");
  // Seit [P-18] (2026-10) stehen Stoss- und Fussmutter ohnehin als zwei Positionen derselben
  // Rolle — zusammen mit der umgehaengten Sechskantschraube sind es drei Einbaustellen.
  ok("#113 Testvoraussetzung: mehrere Einbaustellen tragen dasselbe Katalogprodukt",
    posKuppl.length === 3 && new Set(posKuppl.map((p) => p.unit)).size === 1
    && new Set(posKuppl.map((p) => p.label)).size === 3);
  ok("[P-18] Stoß- und Fußmutter stehen in der Einkaufsliste in der einen Produktzeile",
    ["kupplung", "kupplung_fuss"].every((k) => posKuppl.some((p) => p.key === k && p.menge > 0))
    && artikel.filter((z) => z[0] === "kuppl").length === 1);
  ok("#113 sie stehen als EINE Zeile mit der Summe beider Mengen",
    artikel.filter((z) => z[0] === "kuppl").length === 1
    && zelle("kuppl", "Menge") === posKuppl.reduce((a, p) => a + p.menge, 0)
    && zelle("kuppl", "Einheit") === "Stk");
  ok("#113 die Zeile nennt beide Einbaustellen",
    posKuppl.every((p) => String(zelle("kuppl", "Einbaustellen")).includes(p.label)));
  ok("#113 je Produkt und Einheit genau eine Zeile, in der Reihenfolge des ersten Auftretens",
    artikel.length === new Set(d.positionen.filter((p) => p.produkt)
      .map((p) => p.produktId + "|" + p.unit)).size
    && artikel.map((z) => z[0]).join() === [...new Set(d.positionen
      .filter((p) => p.produkt).map((p) => p.produktId))].join());

  // (c) Akzeptanztest 3: ohne eindeutiges Produkt -> nicht im Artikelteil, aber im Block.
  const ohne = d.positionen.filter((p) => !p.produkt);
  ok("#113 Testvoraussetzung: es gibt Positionen ohne eindeutig aufgeloestes Produkt",
    ohne.length > 0);
  ok("#113 keine unaufgeloeste Position steht im Artikelteil",
    artikel.every((z) => z[0] !== "" && d.positionen.some((p) => p.produktId === z[0] && p.produkt)));
  ok("#113 jede unaufgeloeste Position steht im Klaerungsblock — vollzaehlig, in Reihenfolge, "
    + "mit unveraendertem Grund",
    klaerZeilen.length === ohne.length
    && ohne.every((p, i) => klaerZeilen[i][0] === p.label
      && klaerZeilen[i][3] === p.unit && klaerZeilen[i][4] === p.menge
      && klaerZeilen[i][5] === p.statusText));
  ok("#113 der Block ist im Wortlaut des Issues benannt und nennt seine Faelle",
    /\nKlärung vor der Bestellung nötig/.test(dateien[1].data)
    && /nachrichtliche Mengen \(\[A-6\]\)/.test(dateien[1].data));

  // (d) Akzeptanztest 4: eine gepflegte Zeile steht wortgleich zum Katalogprodukt.
  ok("#113 eine vollstaendig gepflegte Zeile traegt Norm, Werkstoff, Oberflaeche und Abmessung",
    JSON.stringify(BESCHAFFUNG_SPALTEN.map((sp) => zelle("stein-i3", sp)))
      === JSON.stringify(["Stein i3", "DIN 18152", "Leichtbeton", "LAC 2", "unbehandelt", "",
        "375 × 200 × 125", "Polycare", "PC-I3-375"]));
  ok("#113 und eine zweite samt Gewinde, mit leerer Abmessung ohne Massfelder",
    JSON.stringify(BESCHAFFUNG_SPALTEN.map((sp) => zelle("kuppl", sp)))
      === JSON.stringify(["Kopplungsmutter", "DIN 6334", "Stahl", "8", "verzinkt", "M10", "",
        "Würth", "024010"]));
  ok("#113/#126 der Beschaffungsblock steht hinten, hinter den fünf Artikelspalten",
    JSON.stringify(EINKAUF_SPALTEN.slice(0, 5))
      === JSON.stringify(["Produkt-ID (Katalog)", "Einheit", "Menge", "Art", "Einbaustellen"])
    && JSON.stringify(EINKAUF_SPALTEN.slice(5)) === JSON.stringify([...BESCHAFFUNG_SPALTEN]));

  // (e) Kopf: derselbe Blattbezug, dieselbe Mengenfassung — wortgleich, nicht verdrahtet.
  const kopfMap = (a) => {
    const o = {};
    for (const z of a) { if (!z.length) break; if (z.length >= 2) o[z[0]] = z.slice(1).join("|"); }
    return o;
  };
  // Schlanker Kopf seit #126: geteilt bleiben Blattbezug, Datum, Vollstaendigkeit und
  // Mengenfassung; "Grundlage", "Ebene", "Katalog" und "Wände" fuehrt nur noch die Gesamtdatei.
  const GETEILT = ["Projekt", "Gebäude", "Geschoss", "Datum", "Vollständigkeit", "Mengen"];
  {
    const gK = kopfMap(gesamtstuecklisteAoa(d, OPTD)), eK = kopfMap(aoa);
    ok("#113/#126 der Kopf nennt denselben Blattbezug und dieselbe Mengenfassung",
      GETEILT.every((k) => gK[k] !== undefined && eK[k] === gK[k])
      && eK["Grundlage"] === undefined && eK["Ebene"] === undefined
      && eK["Katalog"] === undefined && eK["Wände"] === undefined);
    const dAng = gesamtDaten(umfang(M, "geschoss", Z), les, { fassung: "angepasst" });
    const gA = kopfMap(gesamtstuecklisteAoa(dAng, OPTD)), eA = kopfMap(einkaufslisteAoa(dAng, OPTD));
    ok("#113 auch in der angepassten Fassung ist die Mengenzeile wortgleich",
      eA["Mengen"] === gA["Mengen"] && /^angepasst/.test(eA["Mengen"]));
  }

  // (f) Der Preisschalter blendet in der Gesamtdatei Preise aus; hier gibt es keine.
  ok("#113 der Preisschalter laesst die Einkaufsliste unveraendert (sie fuehrt keine Preise)",
    einkaufslisteCsv(d, { ...OPTD, preise: false }) === einkaufslisteCsv(d, { ...OPTD, preise: true })
    && !/EP \(EUR\)|GP \(EUR\)|Summe netto/.test(dateien[1].data));

  // (g) Einheitentrennung und leerer Klaerungsblock — als Eigenschaft der Funktion.
  {
    const pos = (unit, menge, label) => ({ key: "x", label, unit, menge, art: null,
      art_label: null, art_symbol: null, fertigmass_mm: null, statusText: "zugeordnet",
      produktId: "gleich", produkt: { id: "gleich", bezeichnung: "Gleiches Produkt", einheit: "Stk" } });
    const synth = { titel: "Gesamtstückliste Geschoss", ebene_label: "Geschoss",
      bezug: { projekt: "P" }, quellen: [], waende: [], luecken: [], vollstaendig: true,
      katalog: null, fassung: "berechnet",
      positionen: [pos("Stk", 2, "A"), pos("m", 3, "B"), pos("Stk", 5, "C")] };
    const a = einkaufslisteAoa(synth, OPTD);
    const zs = a.slice(a.findIndex((z) => z[0] === "Produkt-ID (Katalog)") + 1,
      a.findIndex((z) => z[0] === KLAERUNG_TITEL) - 1);
    ok("#113 verschiedene Einheiten desselben Produkts bleiben getrennte Zeilen",
      zs.length === 2 && zs[0][1] === "Stk" && zs[0][2] === 7 && zs[0][4] === "A · C"
      && zs[1][1] === "m" && zs[1][2] === 3 && zs[1][4] === "B"
      && zs.every((z) => z[3] === "■ Standardteil"));
    ok("#113 ohne unaufgeloeste Position sagt der Klaerungsblock ausdruecklich „keine“",
      /keine – jede Position ist einem Katalogprodukt zugeordnet/.test(einkaufslisteCsv(synth, OPTD)));
  }
}


// ---- 14. [P-23]/#94 Baugruppen ueber ALLE Ebenen: eine Aufloesung, keine Drift ------------
//
// Der Nachweis der Baugruppen-Aufloesung stand bisher nur auf der WANDEBENE (test-shared.mjs).
// Hier laeuft er ueber denselben realen Leserpfad auf Geschoss-, Gebaeude- und Projektebene:
// `gesamtDaten` -> `stuecklistePositionen` -> `semblaBomItems(w, katalog)`. Gerechnet wird
// nichts nach — die Erwartung entsteht ausschliesslich aus dem kanonischen Wandpfad.
//
// Katalogquelle ist ausdruecklich die REPO-VORLAGE (v2, mit beiden Baugruppen) und nicht der
// synthetische Testkatalog dieser Datei: der fuehrt keine `sets` und koennte die Regel gar
// nicht ausloesen.
{
  const KAT_STD = parseKatalog(readFileSync(
    new URL("../../docs/vorlagen/SEMBLA_Standardkatalog.json", import.meta.url), "utf8"));
  const OHNE_SETS = { ...KAT_STD, sets: [] };

  const leserMit = (kat) => ({
    holeElement: (id) => ELEMENTE[id] || null,
    holeEingaben: (id) => eingabenFuer(WAEHRUNG[id] || "EUR"),
    katalog: kat,
  });
  /** Mengen einer Positionsliste auf den fachlichen Zeilenschluessel reduziert. */
  const mengenVon = (positionen) => {
    const summe = new Map();
    for (const p of positionen) {
      const k = [p.key, p.unit, p.art || "", p.fertigmass_mm == null ? "" : p.fertigmass_mm].join("|");
      summe.set(k, (summe.get(k) || 0) + p.menge);
    }
    return summe;
  };
  /** Erwartung: die Summe der EINZELNEN kanonischen Wandstuecklisten — nichts anderes. */
  const erwartetMit = (ids, kat) => mengenVon(ids.flatMap((id) =>
    stuecklistePositionen(ELEMENTE[id].wandelement, eingabenFuer(), kat)));

  const FAELLE = [["geschoss", ["w-a", "w-b"]], ["gebaeude", ["w-a", "w-b", "w-c"]],
    ["projekt", ["w-a", "w-b", "w-c", "w-d"]]];

  // (0) Der Nachweis darf nicht leer laufen: die Vorlage muss beide Baugruppen fuehren, und
  //     die Testwaende muessen beide Einbaustellen ueberhaupt haben.
  ok("#94 die Repo-Vorlage fuehrt beide Baugruppen ([P-21]/[P-23])",
    KAT_STD.version === 2 && Array.isArray(KAT_STD.sets)
    && KAT_STD.sets.map((s) => s.id).join() === "set-wandabschluss,set-deckenanschluss");
  // Die Zahl der Wandabschluesse entsteht erst in der Ausgabeschicht ([P-24]: Spannplatten
  // abzueglich der Anschlusspunkte); gepruft wird deshalb der Kernwert, aus dem sie folgt.
  ok("#94 jede Testwand traegt Wandabschluesse UND Deckenanschlusspunkte", (() => {
    const ids = ["w-a", "w-b", "w-c", "w-d"];
    return ids.every((id) => {
      const w = ELEMENTE[id].wandelement;
      return w.deckenanschlusspunkte.length > 0
        && w.bom.spannplatten > w.deckenanschlusspunkte.length;
    });
  })());

  // (1) must 1: jede Gesamtebene ist mengengleich zur Summe der Wandebenen — mit Baugruppen.
  for (const [ebene, ids] of FAELLE) {
    const d = gesamtDaten(umfang(M, ebene, Z), leserMit(KAT_STD));
    ok(`#94 Ebene ${ebene}: aufgeloeste Mengen = Summe der Wandebenen`,
      gleich(mengenVon(d.positionen), erwartetMit(ids, KAT_STD)));
    ok(`#94 Ebene ${ebene}: alle ${ids.length} Waende enthalten, keine Luecke`,
      d.quellen.length === ids.length && d.luecken.length === 0 && d.vollstaendig);
  }

  // (2) Positionsscharf fuer die Bauteile der Baugruppen. Am Wandabschluss sind das nach der
  //     Fachauskunft vom 2026-09-08 genau Spannplatte und Spannmutter — eine Unterlegscheibe
  //     gibt es dort nicht; Scheiben treten allein am Deckenanschluss auf (s. (3)).
  {
    const SET_KEYS = ["spannplatte", "spannmutter"];
    const d = gesamtDaten(umfang(M, "geschoss", Z), leserMit(KAT_STD));
    const jeWand = (id, key) => stuecklistePositionen(ELEMENTE[id].wandelement, eingabenFuer(), KAT_STD)
      .filter((p) => p.key === key).reduce((a, p) => a + p.menge, 0);
    ok("#94 Spannplatte und Spannmutter: Geschossebene = Wand A + Wand B", SET_KEYS.every((key) => {
      const zeile = d.positionen.filter((p) => p.key === key);
      return zeile.length === 1
        && zeile[0].menge === jeWand("w-a", key) + jeWand("w-b", key)
        && zeile[0].herkunft.length === 2;
    }));
    // Gegenprobe zur Aussage selbst: die Menge ist die des Rechenkerns, nicht eine der Baugruppe.
    ok("#94 die aufgeloeste Menge bleibt die des Rechenkerns (keine Doppelzaehlung)",
      d.positionen.find((p) => p.key === "spannplatte").menge
        === ELEMENTE["w-a"].wandelement.bom.spannplatten + ELEMENTE["w-b"].wandelement.bom.spannplatten
      && d.positionen.find((p) => p.key === "spannmutter").menge
        === ELEMENTE["w-a"].wandelement.bom.spannmuttern + ELEMENTE["w-b"].wandelement.bom.spannmuttern);
    ok("#94 keine Baugruppenzeile und keine Vater-Kind-Position ([P-19])",
      !d.positionen.some((p) => /^set-/.test(String(p.key)))
      && d.positionen.every((p) => !("kinder" in p) && !("set" in p)));
  }

  // (3) must 2: derselbe Nachweis fuer den Deckenanschluss — je Punkt zaehlt die Baugruppe
  //     genau einmal ([P-24]). Die Mengen kommen aus der LAENGE der Punktliste des
  //     Rechenkerns, nicht aus einer Ersatzrechnung ueber die Wandlaenge.
  {
    const JE_PUNKT = { dc_winkel_wand: 1, dc_winkel_decke: 1, dc_schraube: 2, dc_scheibe: 2,
      dc_anker: 2, dc_bohrschraube: 2, dc_scheibe_bohr: 2 };
    for (const [ebene, ids] of FAELLE) {
      const d = gesamtDaten(umfang(M, ebene, Z), leserMit(KAT_STD));
      const punkte = ids.reduce((a, id) => a + ELEMENTE[id].wandelement.deckenanschlusspunkte.length, 0);
      ok(`#94 [P-24] Ebene ${ebene}: je Anschlusspunkt genau eine Baugruppe`,
        punkte > 0 && Object.entries(JE_PUNKT).every(([key, je]) => {
          const zeile = d.positionen.filter((p) => p.key === key);
          return zeile.length === 1 && zeile[0].menge === je * punkte
            && zeile[0].herkunft.length === ids.length;
        }));
    }
  }

  // (4) acceptance_test 4: ohne Baugruppen im Katalog und ohne Katalog ueberhaupt ist die
  //     Ebene Position fuer Position identisch — es gibt keinen zweiten Rechenweg.
  for (const [ebene, ids] of FAELLE) {
    const spur = (d) => JSON.stringify(d.positionen.map((p) =>
      [p.key, p.unit, p.art || "", p.fertigmass_mm ?? null, p.menge]));
    const mit = gesamtDaten(umfang(M, ebene, Z), leserMit(KAT_STD));
    const ohne = gesamtDaten(umfang(M, ebene, Z), leserMit(OHNE_SETS));
    const gar = gesamtDaten(umfang(M, ebene, Z), leserMit(null));
    ok(`#94 Ebene ${ebene}: Katalog ohne Baugruppen = Stand mit Baugruppen (Position fuer Position)`,
      spur(mit) === spur(ohne));
    ok(`#94 Ebene ${ebene}: ohne Katalog dieselben Mengen, nur ohne Preiszuordnung`,
      spur(gar) === spur(mit) && gleich(mengenVon(gar.positionen), erwartetMit(ids, null)));
  }

  // (5) must 3 + must 4: die wandbezogene Mengenuebersteuerung ([P-20], #81) auf einer
  //     AUFGELOESTEN Position. Sie wirkt auf der Wandebene, laesst die berechnete Menge
  //     daneben stehen und aendert die Gesamtebenen nicht.
  {
    const wandPos = stuecklistePositionen(ELEMENTE["w-a"].wandelement, eingabenFuer(), KAT_STD);
    const platte = wandPos.find((p) => p.key === "spannplatte");
    const KENN = mengenKennung(platte);
    const UEBER = platte.menge + 5;
    const FREMD = "spannplatte@999999";
    const eingabenUeber = (id) => {
      const e = eingabenFuer(WAEHRUNG[id] || "EUR");
      if (id === "w-a") e.kosten.mengen = { [KENN]: UEBER, [FREMD]: 12 };
      return e;
    };
    const leserUeber = { holeElement: (id) => ELEMENTE[id] || null,
      holeEingaben: eingabenUeber, katalog: KAT_STD };

    ok("#94/[P-20] die Kennung der aufgeloesten Position ist die kanonische Form",
      KENN === "spannplatte@" + (platte.fertigmass_mm == null ? "-" : platte.fertigmass_mm)
      && UEBER !== platte.menge);

    // Wandebene, angepasste Fassung: wirksame Menge folgt der manuellen, die berechnete steht
    // unveraendert daneben, und der Einzelpreis bleibt der aufgeloeste ([P-14]).
    const dW = gesamtDaten(umfang(M, "wand", Z), leserUeber, { fassung: "angepasst" });
    const zW = dW.positionen.find((p) => p.key === "spannplatte");
    ok("#94/[P-20] Uebersteuerung greift auf der aufgeloesten Position der Wandebene",
      zW.menge === UEBER && zW.manuell === true
      && zW.menge_berechnet === platte.menge
      && zW.herkunft[0].menge === UEBER && zW.herkunft[0].menge_berechnet === platte.menge
      && zW.ep === platte.ep
      && (zW.ep == null ? zW.gp == null : Math.abs(zW.gp - UEBER * zW.ep) < 1e-9)
      && dW.mengen.anzahl === 1 && dW.mengen.gespeichert === 2);
    ok("#94/[P-20] die uebrigen Positionen der Wandebene bleiben unberuehrt",
      dW.positionen.filter((p) => p.key !== "spannplatte")
        .every((p) => p.menge === p.menge_berechnet && p.manuell === false));
    ok("#94/[P-20] der nicht zuordenbare Eintrag wird MIT WANDBEZUG benannt, nie angewandt",
      dW.mengen.fremd.length === 1 && dW.mengen.fremd[0].kennung === FREMD
      && dW.mengen.fremd[0].wandId === "w-a" && !!dW.mengen.fremd[0].pfad
      && dW.mengen.ungueltig.length === 0);

    // Gesamtebenen: die wandbezogene Uebersteuerung wirkt dort NICHT — gezaehlt wird sie
    // trotzdem, damit das Blatt sagen kann, dass sie hier nicht greift.
    for (const [ebene, ids] of FAELLE) {
      const d = gesamtDaten(umfang(M, ebene, Z), leserUeber);
      ok(`#94/[P-20] Ebene ${ebene}: Uebersteuerung nicht angewandt, aber gezaehlt`,
        gleich(mengenVon(d.positionen), erwartetMit(ids, KAT_STD))
        && d.fassung === "berechnet" && d.mengen.anzahl === 0 && d.mengen.gespeichert === 2
        && d.positionen.every((p) => p.menge === p.menge_berechnet && p.manuell === false));
      // In der angepassten Fassung wirkt sie und wird je Wand benannt — dieselbe Verrechnung.
      const dA = gesamtDaten(umfang(M, ebene, Z), leserUeber, { fassung: "angepasst" });
      const zA = dA.positionen.find((p) => p.key === "spannplatte");
      ok(`#94/[P-20] Ebene ${ebene}: angepasste Fassung fuehrt beide Mengen nebeneinander`,
        zA.menge === erwartetMit(ids, KAT_STD).get(["spannplatte", zA.unit, zA.art || "",
          zA.fertigmass_mm == null ? "" : zA.fertigmass_mm].join("|")) + (UEBER - platte.menge)
        && zA.menge_berechnet === erwartetMit(ids, KAT_STD).get(["spannplatte", zA.unit,
          zA.art || "", zA.fertigmass_mm == null ? "" : zA.fertigmass_mm].join("|"))
        && dA.mengen.anzahl === 1
        && dA.mengen.fremd.length === 1 && dA.mengen.fremd[0].wandId === "w-a");
    }
  }
}

// ==== Matrix-Stückliste Wand × Artikel (#132) ==============================================
// Die Matrix ist eine ZUSAETZLICHE Ausgabe: eine Zeile je Wand, eine Spalte je gefalteter
// Position, Zwischensumme je Geschoss, Gesamtsumme des Projekts. Grundlage ist dieselbe
// eine `gesamtDaten`-Ableitung — die Spaltensummen MUESSEN deshalb exakt der kanonischen
// Gesamtstückliste entsprechen, und die bestehenden Dateien bleiben byte-gleich.
{
  const nah = (a, b) => Math.abs(a - b) < 1e-9;
  const d = daten("projekt", Z);
  const aoa = matrixStuecklisteAoa(d, { datum: "01.01.2026" });
  const kopfIdx = aoa.findIndex((r) => r[0] === MATRIX_KOPFSPALTEN[0]);
  const spalten = aoa[kopfIdx];
  const koerper = aoa.slice(kopfIdx + 1);
  const nLead = MATRIX_KOPFSPALTEN.length;
  const nArt = d.positionen.length;

  ok("#132 Kopf identifiziert Projekt und Ausgabe",
    aoa[0][0] === "SEMBLA – Matrix-Stückliste Wand × Artikel"
    && aoa.some((r) => r[0] === "Projekt" && r[1] === "Projekt #44")
    && aoa.some((r) => r[0] === "Mengen"));
  ok("#132 Spalten: Wandreferenz + genau eine Spalte je gefalteter Position",
    JSON.stringify(spalten.slice(0, nLead)) === JSON.stringify(MATRIX_KOPFSPALTEN)
    && spalten.length === nLead + nArt);

  // Zeilenstruktur in stabiler Mappenreihenfolge: EG (w-a, w-b) + Zwischensumme,
  // OG (w-c) + Zwischensumme, EG Süd (w-d) + Zwischensumme, dann die Gesamtsumme.
  const wandZeilen = koerper.filter((r) => r[3] !== "");
  const zwischen = koerper.filter((r) => String(r[2]).startsWith(MATRIX_ZWISCHENSUMME));
  const gesamtZeile = koerper[koerper.length - 1];
  ok("#132 je Wand eine Zeile mit Geschoss und Name, in Mappenreihenfolge",
    wandZeilen.map((r) => r[2]).join() === "Wand_EG-01,Wand_EG-02,Wand_OG-01,Wand_EG-01"
    && wandZeilen.map((r) => r[1]).join() === "EG,EG,OG,EG Süd"
    && wandZeilen.map((r) => r[0]).join() === "Haus Nord,Haus Nord,Haus Nord,Haus Süd");
  // „Nr. (Lageplan)“ ist die Nummer, die die Blase im Lageplan zeigt — seit dem Entscheid
  // 03.11.2026 die Wandnummer `wand.nr` (seit 13.12.2026 je GESCHOSS; nicht die laufende Nummer je
  // Geschoss). Erwartet wird sie aus der Mappe, nicht hart gezaehlt.
  ok("#132 die Lageplan-Nummer jeder Wandzeile ist ihre Wandnummer aus der Mappe",
    wandZeilen.map((r) => r[3]).join()
      === ["w-a", "w-b", "w-c", "w-d"].map((id) => findeWand(M, id).wand.nr).join()
    && wandZeilen.map((r) => r[3]).join() === "1,2,1,1");
  ok("#132 nach jedem Geschoss eine klar benannte Zwischensumme, am Ende die Gesamtsumme",
    zwischen.length === 3
    && zwischen.map((r) => r[2]).join("|") === `${MATRIX_ZWISCHENSUMME} „EG“|${MATRIX_ZWISCHENSUMME} „OG“|${MATRIX_ZWISCHENSUMME} „EG Süd“`
    && koerper.indexOf(zwischen[0]) === 2 && koerper.indexOf(zwischen[1]) === 4
    && koerper.indexOf(zwischen[2]) === 6
    && gesamtZeile[2] === MATRIX_GESAMTSUMME + " Projekt");

  // Die Messlatte des Issues: Summe der Wandzeilen = Summe der Geschosszeilen =
  // Gesamtsumme = Menge derselben Position in der kanonischen Gesamtstückliste.
  let summenOk = true;
  for (let j = 0; j < nArt; j++) {
    const c = nLead + j;
    const sWand = wandZeilen.reduce((a, r) => a + +r[c], 0);
    const sGeschoss = zwischen.reduce((a, r) => a + +r[c], 0);
    if (!nah(sWand, sGeschoss) || !nah(sGeschoss, +gesamtZeile[c])
      || !nah(+gesamtZeile[c], d.positionen[j].menge)) summenOk = false;
  }
  ok("#132 jede Spaltensumme: Wandzeilen = Geschosszeilen = Gesamtsumme = kanonische Menge",
    summenOk && nArt > 0);

  // Gleich bezeichnete Teile mit verschiedenem Fertigmass bleiben getrennte Spalten —
  // real (zwei Sonderzuschnitt-Fertigmaße = zwei Spalten) und synthetisch bis in die
  // deterministische Nachschaerfung (gleiches Mass -> Produkt-Kennung -> Spaltennummer).
  const titel = matrixSpaltenTitel(d.positionen);
  ok("#132 zwei Sonderzuschnitt-Fertigmaße sind zwei getrennte, eindeutige Spalten",
    d.positionen.filter((p) => /^gs_/.test(p.key) && p.art === "sonder").length >= 2
    && new Set(titel).size === titel.length);
  const synth = [
    { label: "Teil X", fertigmass_mm: 500, unit: "Stk", produktId: "p-1" },
    { label: "Teil X", fertigmass_mm: 750, unit: "Stk", produktId: "p-1" },
    { label: "Teil X", fertigmass_mm: 750, unit: "Stk", produktId: "p-2" },
    { label: "Teil X", fertigmass_mm: 750, unit: "Stk", produktId: "p-2" },
    { label: "Teil X", fertigmass_mm: 750, unit: "Stk", produktId: null },
  ];
  const st = matrixSpaltenTitel(synth);
  ok("#132 gleicher Name, anderes Fertigmass/Produkt: Spaltentitel bleiben eindeutig",
    new Set(st).size === synth.length && st[0].includes("500 mm") && st[1].includes("750 mm"));

  // Nicht vorkommende Kombinationen sind konsistent 0 — Wand D hat keine Oeffnung und
  // damit andere Sonderzuschnitte als die Fensterwaende.
  const zD = wandZeilen[3];
  ok("#132 nicht vorkommende Kombination einer gerechneten Wand ist die Zahl 0",
    zD.slice(nLead).some((v) => v === 0) && zD.slice(nLead).every((v) => v !== ""));

  // Luecke: die verwaiste Wand steht benannt an ihrer Zeile UND im Kopf — mit LEEREN
  // Zellen, nie als stille Nullmenge; die Zwischensumme traegt nur die gerechneten Waende.
  const ML = setzeWand(M, EG, { id: "w-verwaist", name: "Verwaiste Wand" });
  const dL = gesamtDaten(umfang(ML, "projekt", Z), leser());
  const aoaL = matrixStuecklisteAoa(dL, { datum: "01.01.2026" });
  const kL = aoaL.findIndex((r) => r[0] === MATRIX_KOPFSPALTEN[0]);
  const zeileL = aoaL.slice(kL + 1).find((r) => r[2] === NAME("w-verwaist", ML));
  const zwEGL = aoaL.slice(kL + 1).find((r) => String(r[2]) === `${MATRIX_ZWISCHENSUMME} „EG“`);
  const aoaOhne = matrixStuecklisteAoa(daten("projekt", Z), { datum: "01.01.2026" });
  const zwEG = aoaOhne.slice(aoaOhne.findIndex((r) => r[0] === MATRIX_KOPFSPALTEN[0]) + 1)
    .find((r) => String(r[2]) === `${MATRIX_ZWISCHENSUMME} „EG“`);
  ok("#132 fehlende Wandstückliste: benannte LÜCKE-Zeile mit leeren Zellen, Lücke im Kopf",
    !!zeileL && String(zeileL[4]).startsWith("LÜCKE – ")
    && zeileL.slice(nLead).every((v) => v === "")
    && NAME("w-verwaist", ML) === "Wand_EG-03"
    && aoaL.some((r) => r[0] === "Lücke" && /› Wand_EG-03$/.test(String(r[1])))
    && /UNVOLLSTÄNDIG/.test(matrixStuecklisteCsv(dL, { datum: "01.01.2026" })));
  ok("#132 die Lücke geht NICHT als Null in die Zwischensumme ein",
    !!zwEGL && !!zwEG && JSON.stringify(zwEGL.slice(nLead)) === JSON.stringify(zwEG.slice(nLead)));

  // Hierarchischer Export: die Matrix ist eine EIGENE auswaehlbare Datei der Projektebene;
  // die bestehenden Dateien bleiben byte-gleich, auf anderen Ebenen wird sie abgewiesen.
  const nurGesamt = hierarchieExport(["gesamt"], P());
  const beide = hierarchieExport(["gesamt", "matrix"], P());
  const nurMatrix = hierarchieExport(["matrix"], P());
  ok("#132 Export: eigene Datei mit eindeutigem Namen, zusätzlich zur Gesamtstückliste",
    beide.dateien.length === nurGesamt.dateien.length + 1
    && beide.dateien[beide.dateien.length - 1].name === "Matrix-Stueckliste_Wand_x_Artikel_Projekt__44.csv"
    && nurMatrix.dateien.length === 1
    && /^SEMBLA – Matrix-Stückliste Wand × Artikel/.test(nurMatrix.dateien[0].data));
  ok("#132 Regression: die bestehenden Exportdateien bleiben byte-gleich",
    nurGesamt.dateien.every((f, i) => beide.dateien[i].name === f.name && beide.dateien[i].data === f.data));
  ok("#132 auf Gebäude-, Geschoss- und Wandebene ist die Matrix nicht wählbar",
    ["gebaeude", "geschoss", "wand"].every((e) => {
      try { hierarchieExport(["matrix"], { ...P(), ebene: e }); return false; }
      catch { return true; }
    }));
}

// --- #136 Ausgleichslage in der Stueckliste: Katalogstein, Sonderzuschnitt, Dichtstreifen ---
// Geprueft wird der ECHTE Pfad: Katalogfassung (mit/ohne passendem Kimmstein) ->
// Wandelement mit Produktrolle ([P-13]) -> KANONISCHER Neuberechnungspfad
// (`wandelementAktualisiert` ueber `sembla-engine.js`) -> Core-Geometrie -> Stueckliste.
// Kein Fixture und kein Nachbau: die Mengen kommen aus denselben Funktionen wie in Modul 4.
{
  const AG = { format: "SEMBLA-Bauteilkatalog", version: 1, name: "Testkatalog #136", produkte: [
    ...KATALOG.produkte,
    { id: "ausgl-i3-170", kategorie: "stein", bezeichnung: "Kimmstein i3 170 mm",
      einheit: "Stk", preis: 8.1, breite_mm: 375, hoehe_mm: 170, dicke_mm: 125 },
    { id: "ausgl-i2-170", kategorie: "stein", bezeichnung: "Kimmstein i2 170 mm",
      einheit: "Stk", preis: 6.2, breite_mm: 250, hoehe_mm: 170, dicke_mm: 125 },
  ]};
  // Dieselbe Fassung OHNE die beiden Kimmsteine — der zweite geforderte Fall.
  const OHNE = { ...AG, name: "Testkatalog #136 ohne Kimmstein",
    produkte: AG.produkte.filter((p) => !/^ausgl-/.test(p.id)) };

  const eingabenAG = (mitAusgleich) => {
    const e = eingabenFuer();
    if (mitAusgleich) {
      e.planung.produkte.rollen.ausgl_i3 = ["ausgl-i3-170"];
      e.planung.produkte.rollen.ausgl_i2 = ["ausgl-i2-170"];
    }
    return e;
  };
  // Das gespeicherte Wandelement: freie Hoehe mit aktivierter Ausgleichslage ([G-14]).
  const gespeichert = (hoehe) => {
    const w = buildWall("AG-Wand", 2000, hoehe, [], null,
      { top_connection: "spannplatte", rod_lengths_mm: [1000, 500], rod_rest_mm: 300,
        force_kN: 40 }, [], null, true);
    // [A-6]/#71 Nur eine ABGEDICHTETE Wand fuehrt Dichtstreifen — genau die wird hier geprueft.
    w.abdichtung = "abgedichtet";
    return w;
  };
  // Der kanonische Neuberechnungspfad — derselbe, den Modul 4/7 und der Export fahren.
  const frisch = (hoehe, kat, mitAusgleich) => {
    const e = eingabenAG(mitAusgleich);
    const r = wandelementAktualisiert(gespeichert(hoehe), e, kat, ENGINE);
    return { r, eingaben: e };
  };
  const zeile = (posn, key) => posn.find((p) => p.key === key) || null;

  // (1) MIT exakt passendem Produkt: die Steine der REALEN oberen Lage sind eindeutig
  //     zugeordnet — eigene Position, eigenes Fertigmass, aufgeloester Preis.
  {
    const { r, eingaben } = frisch(2570, AG, true);
    const w = r.wandelement;
    const oben = w.courses[w.courses.length - 1];
    const posn = stuecklistePositionen(w, eingaben, AG);
    const i3 = zeile(posn, "ausgl_i3"), i2 = zeile(posn, "ausgl_i2");
    ok("#136 die Neurechnung fuehrt die Ausgleichslage mit (Flag und Kataloghoehen reisen mit)",
      r.aktualisiert === true && w.ausgleichslage_aktiv === true
      && oben.ausgleich === true && oben.hoehe_mm === 170 && w.height_mm === 2570);
    ok("#136 ein exakt 170 mm hohes Katalogprodukt ist der oberen Lage eindeutig zugeordnet",
      i3 && i2 && i3.produktId === "ausgl-i3-170" && i2.produktId === "ausgl-i2-170"
      && i3.status === "ok" && i2.status === "ok" && i3.ep === 8.1 && i2.ep === 6.2
      && i3.fertigmass_mm === 170 && i2.fertigmass_mm === 170);
    ok("#136 die Mengen der Ausgleichszeilen sind genau die Steine DIESER Lage",
      i3.menge === oben.stones.filter((s) => s.type === "i3").length
      && i2.menge === oben.stones.filter((s) => s.type === "i2").length
      && i3.menge > 0 && i2.menge > 0);
    ok("#136 mit passendem Produkt gibt es KEINEN Sonderzuschnitt und keinen Pruefhinweis",
      !zeile(posn, "ausgl_i3_sonder") && !zeile(posn, "ausgl_i2_sonder")
      && !("ausgleich_sonderzuschnitte" in w.validation)
      && w.courses.every((c) => c.stones.every((st) => st.sonder !== true)));
    // Nichts doppelt: jeder Stein der Wand steht in GENAU EINER Stuecklistenzeile.
    const steineGesamt = w.courses.reduce((a, c) => a + c.stones.length, 0);
    ok("#136 regulaere Steine und Kimmsteine sind ueberschneidungsfrei gezaehlt",
      ["i3", "i2", "ausgl_i3", "ausgl_i2"].reduce((a, k) =>
        a + (zeile(posn, k) ? zeile(posn, k).menge : 0), 0) === steineGesamt
      && zeile(posn, "i3").menge
         === w.courses.filter((c) => !c.ausgleich)
              .reduce((a, c) => a + c.stones.filter((s) => s.type === "i3").length, 0));
    // [A-6] Der Dichtstreifen der oberen Lage misst IHRE reale Hoehe, nicht pauschal 200 mm.
    const erwartet = w.courses.reduce((a, c) => a + c.joints_grid.length * c.hoehe_mm, 0);
    ok("#136 die Dichtstreifenmenge rechnet mit der REALEN Hoehe der oberen Lage",
      w.bom.dichtstreifen_mm === erwartet
      && erwartet !== w.courses.reduce((a, c) => a + c.joints_grid.length * 200, 0)
      && zeile(posn, "dicht").menge === +((erwartet / 1000).toFixed(2)));
  }

  // (2) OHNE passendes Produkt: dieselbe EINE Lage, aber Sonderzuschnitte mit Fertigmass,
  //     sichtbarem Pruefhinweis und ohne Preis.
  {
    const { r, eingaben } = frisch(2570, OHNE, false);
    const w = r.wandelement;
    const oben = w.courses[w.courses.length - 1];
    const posn = stuecklistePositionen(w, eingaben, OHNE);
    const s3 = zeile(posn, "ausgl_i3_sonder"), s2 = zeile(posn, "ausgl_i2_sonder");
    ok("#136 ohne passendes Produkt bleibt die Geometrie EINE 170-mm-Lage",
      w.height_mm === 2570 && w.courses.length === 13
      && w.courses.filter((c) => c.ausgleich === true).length === 1
      && oben.hoehe_mm === 170 && w.courses.slice(0, 12).every((c) => c.hoehe_mm === 200));
    ok("#136 die benoetigten Steine erscheinen als Sonderzuschnitt mit Fertigmass",
      s3 && s2 && s3.fertigmass_mm === 170 && s2.fertigmass_mm === 170
      && s3.menge === oben.stones.filter((s) => s.type === "i3").length
      && s2.menge === oben.stones.filter((s) => s.type === "i2").length
      && !zeile(posn, "ausgl_i3") && !zeile(posn, "ausgl_i2"));
    ok("#136 der Sonderzuschnitt ist unbepreist — Beschaffungsbedarf wie eine Sonderlaenge",
      [s3, s2].every((z) => z.ep === null && z.gp === null && z.bepreisbar === false
        && z.status === "beschaffung" && z.produktId === null
        && z.art === "sonder" && z.art_label === "Sonderteil"));
    // K7 (Felix 16.12.2026): die Position heisst „Kimmstein i3 – Zuschnitt auf 170 mm“; der
    // Pruefhinweis mit dem realen Mass steht (unveraendert) am Wandelement.
    ok("#136/K7 jeder Sonderzuschnitt nennt sein Zuschnittmass, der Pruefhinweis steht am Wandelement",
      s3.label === "Kimmstein i3 – Zuschnitt auf 170 mm" && s2.label === "Kimmstein i2 – Zuschnitt auf 170 mm"
      && [s3, s2].every((z) => !/geringe Höhe/.test(z.label))
      && w.validation.ausgleich_sonderzuschnitte.length === 2
      && w.validation.ausgleich_sonderzuschnitte.every((x) => x.hoehe_mm === 170
        && /Sonderzuschnitt 170 mm/.test(x.text))
      && w.validation.ausgleich_sonderzuschnitte.map((x) => x.typ).join() === "i3,i2");
    const steineGesamt = w.courses.reduce((a, c) => a + c.stones.length, 0);
    ok("#136 auch hier zaehlt kein Stein doppelt",
      ["i3", "i2", "ausgl_i3_sonder", "ausgl_i2_sonder"].reduce((a, k) =>
        a + (zeile(posn, k) ? zeile(posn, k).menge : 0), 0) === steineGesamt);
  }

  // (3) Resthoehe 3 mm: nicht blockiert, keine Mindesthoehe — Sonderzuschnitt mit 3 mm.
  {
    const { r, eingaben } = frisch(2403, OHNE, false);
    const w = r.wandelement;
    const posn = stuecklistePositionen(w, eingaben, OHNE);
    const s3 = zeile(posn, "ausgl_i3_sonder");
    ok("#136 Resthoehe 3 mm wird nicht blockiert — Sonderzuschnitt 3 mm mit Pruefhinweis",
      r.aktualisiert === true && w.validation.buildable === true
      && w.courses[w.courses.length - 1].hoehe_mm === 3
      && s3 && s3.fertigmass_mm === 3 && s3.ep === null
      && s3.label === "Kimmstein i3 – Zuschnitt auf 3 mm"
      && w.validation.ausgleich_sonderzuschnitte.every((x) => x.hoehe_mm === 3
        && /Sonderzuschnitt 3 mm – geringe Höhe/.test(x.text)));
  }

  // (3b) Korrekturrunde 7 (Felix 16.12.2026): Sonderzuschnitt AUS dem gewaehlten Kimmstein.
  //      Produkt bleibt der Kimmstein (170 mm hoch), das Sondermass ist das Fertigmass; die
  //      Gesamtstueckliste fasst je Produkt + Sondermass zusammen.
  {
    const { r, eingaben } = frisch(2555, AG, true);
    const w = r.wandelement;
    const posn = stuecklistePositionen(w, eingaben, AG);
    const s3 = zeile(posn, "ausgl_i3_sonder"), s2 = zeile(posn, "ausgl_i2_sonder");
    ok("K7 Zuschnitt 155 mm aus dem 170-mm-Kimmstein: Produkt, Preis und Sondermass",
      s3 && s2 && s3.produktId === "ausgl-i3-170" && s2.produktId === "ausgl-i2-170"
      && s3.status === "ok" && s3.ep === 8.1 && s2.ep === 6.2 && s3.bepreisbar === true
      && s3.fertigmass_mm === 155 && s3.label === "Kimmstein i3 – Zuschnitt auf 155 mm"
      && s3.art === "sonder" && !zeile(posn, "ausgl_i3") && !zeile(posn, "ausgl_i2"));
    const EL = {
      "k-1": { id: "k-1", name: "K1", wandelement: frisch(2555, AG, true).r.wandelement },
      "k-2": { id: "k-2", name: "K2", wandelement: frisch(2555, AG, true).r.wandelement },
      "k-3": { id: "k-3", name: "K3", wandelement: frisch(2570 - 30, AG, true).r.wandelement },
    };
    let MK = leereMappe("K7", { gebaeude: "Haus", geschoss: "EG" });
    const EGK = MK.gebaeude[0].geschosse[0].id;
    for (const id of Object.keys(EL)) MK = setzeWand(MK, EGK, { id, name: id });
    const dK = gesamtDaten(umfang(MK, "projekt", {}), { holeElement: (id) => EL[id] || null,
      holeEingaben: () => eingabenAG(true), katalog: AG });
    const zK = dK.positionen.filter((p) => p.key === "ausgl_i3_sonder");
    const n = (id) => EL[id].wandelement.courses.at(-1).stones.filter((x) => x.type === "i3").length;
    ok("K7 Gesamtstueckliste: je Produkt + Sondermass eine Zeile (2× 155 mm zusammen, 140 mm getrennt)",
      zK.length === 2 && zK.every((p) => p.produktId === "ausgl-i3-170")
      && zK.find((p) => p.fertigmass_mm === 155).menge === n("k-1") + n("k-2")
      && zK.find((p) => p.fertigmass_mm === 140).menge === n("k-3")
      && zK.find((p) => p.fertigmass_mm === 155).label === "Kimmstein i3 – Zuschnitt auf 155 mm");
  }

  // (4) Gegenprobe: eine reine 200-mm-Wand behaelt ihre Positionen WERTGLEICH.
  {
    const e = eingabenAG(true);
    const rein = buildWall("rein", 2000, 2600, [], null,
      { top_connection: "spannplatte", rod_lengths_mm: [1000, 500], rod_rest_mm: 300,
        force_kN: 40 }, []);
    const vorher = stuecklistePositionen(rein, eingabenFuer(), KATALOG);
    const nachher = stuecklistePositionen(rein, e, AG);
    ok("#136 eine reine 200-mm-Wand bekommt KEINE Ausgleichszeile und bleibt wertgleich",
      !rein.courses.some((c) => c.ausgleich)
      && !nachher.some((p) => /^ausgl_/.test(p.key))
      && vorher.map((p) => p.key + ":" + p.menge + ":" + p.ep).join("|")
         === nachher.map((p) => p.key + ":" + p.menge + ":" + p.ep).join("|"));
  }
}

// --- [A-6] Stossfugen-Abdichtung: Material ueber das Produkt, keine eigene Zeile je Material ---
// Zwei abgedichtete Waende desselben Geschosses, eine mit Dichtstreifen, eine mit
// Gipsfaserstreifen: die Gesamtstueckliste faltet sie NICHT zusammen (verschiedene Produkte),
// und jede Zeile heisst nach IHREM Produkt. Wand- und Gesamtdatei tragen dieselbe Bezeichnung.
{
  const KG = { ...KATALOG, name: "Testkatalog Gipsfaser", produkte: [...KATALOG.produkte,
    { id: "gips-stk", kategorie: "verbrauch", bezeichnung: "Gipsfaserstreifen 200 × 20 × 10 mm",
      einheit: "Stk", preis: 0.5 }] };
  const wand = (id) => ({ ...ELEMENTE[id], wandelement: { ...ELEMENTE[id].wandelement, abdichtung: "abgedichtet" } });
  const EL = { "w-a": wand("w-a"), "w-b": wand("w-b") };
  const egFuer = (id) => { const e = eingabenFuer();
    if (id === "w-b") e.planung.produkte.rollen.dicht_stk = ["gips-stk"]; return e; };
  const les = { holeElement: (id) => EL[id] || null, holeEingaben: egFuer, katalog: KG };
  const d = gesamtDaten(umfang(M, "geschoss", Z), les);
  const dz = d.positionen.filter((p) => p.key === "dicht_stk");
  const fugen = (id) => EL[id].wandelement.bom.stossfugen;
  ok("[A-6] Gesamtstueckliste: je Produkt eine Stoßfugen-Zeile, benannt nach dem Produkt",
    dz.length === 2
    && dz.some((p) => p.label === "Stoßfugen: Dichtstreifen 20 cm" && p.menge === fugen("w-a"))
    && dz.some((p) => p.label === "Stoßfugen: Gipsfaserstreifen 200 × 20 × 10 mm" && p.menge === fugen("w-b")));
  ok("[A-6] Gesamtlaenge bleibt EINE neutrale, nachrichtliche Zeile",
    d.positionen.filter((p) => p.key === "dicht").length === 1
    && d.positionen.find((p) => p.key === "dicht").label === "Stoßfugen-Abdichtung – Gesamtlänge");
  ok("[A-6] Gesamt- und Matrixausgabe tragen die Produktbezeichnung",
    JSON.stringify(gesamtstuecklisteAoa(d)).includes("Stoßfugen: Gipsfaserstreifen 200 × 20 × 10 mm")
    && matrixSpaltenTitel(dz).every((t) => /^Stoßfugen: /.test(t)));
  ok("[A-6] Wanddatei (Baustellenstueckliste) traegt dieselbe Bezeichnung",
    JSON.stringify(stuecklisteAoa(EL["w-b"].wandelement, egFuer("w-b"), {}, KG))
      .includes("Stoßfugen: Gipsfaserstreifen 200 × 20 × 10 mm"));
}

let fail = 0; for (const [n, c] of checks) { console.log((c ? "  ok  " : "FAIL  ") + n); if (!c) fail++; }
console.log(`\n${checks.length - fail}/${checks.length} ok`); process.exit(fail ? 1 : 0);
