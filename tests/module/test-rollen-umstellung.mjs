// Regressionstest [L-12.1]: Rollen mit Produkten, die der zugeordnete Katalog nicht kennt,
// werden auf den Katalog umgestellt und die Wand neu gerechnet (Felix Bauroth 06.12.2026).
//
// Nachgebauter, anonymisierter Fall (keine Kundendaten): Wand 3250 x 3000, Standardkatalog v6
// zugeordnet, Rollenauswahl noch mit den Gewindestangen aus v1–v3 (1000/850). Vorher zeigten
// alle Ausgaben den Altstand-Fallback des Cores (1100+1100+Sonder aus 1100); richtig ist nach
// [Z-9] 1050+1050+820 (ungeschnitten)+Spannstück 100 (Felix Bauroth 07.12.2026; bis dahin
// stand hier ein Sonderzuschnitt 805 aus 820, weil die Spannmutterhöhe im Bedarf fehlte).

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

const KAT = await import("../../docs/shared/sembla-katalog.js");
const store = await import("../../docs/shared/storage.js");
const MAPPE = await import("../../docs/shared/sembla-projektmappe.js");
const WA = await import("../../docs/shared/sembla-wandanlage.js");
const ENG = await import("../../docs/shared/sembla-engine.js");
const REP = await import("../../docs/shared/sembla-reparatur.js");
const { buildWall } = await import("../../docs/shared/sembla-core.js");

let n = 0, schlecht = 0;
function ok(name, bedingung) {
  n++;
  if (bedingung) { console.log("  ok  " + name); return; }
  schlecht++; console.log("  FEHL " + name);
}

const vorlage = (v) => readFileSync(new URL(`../../docs/vorlagen/SEMBLA_Standardkatalog-v${v}.json`, import.meta.url), "utf8");
const PFAD6 = "./vorlagen/SEMBLA_Standardkatalog-v6.json";
const PFAD3 = "./vorlagen/SEMBLA_Standardkatalog-v3.json";

/** Stücke des ersten Segments der ersten Spannachse als „len(art)". */
function stuecke(we) {
  const s = we && we.tension_columns && we.tension_columns[0] && we.tension_columns[0].segments[0];
  return s ? s.stuecke.map((x) => `${x.len_mm}${x.art === "standard" ? "" : "(" + x.art + (x.quelle_mm ? " aus " + x.quelle_mm : "") + ")"}`) : [];
}
function alleLaengen(we) {
  const out = [];
  for (const c of we.tension_columns || []) for (const s of c.segments || [])
    for (const x of s.stuecke || []) out.push(x.len_mm, x.quelle_mm);
  return out.filter((x) => x != null);
}

// --- Aufbau: v3 liegt im Browser (frueher zugeordnet), v6 ist dem Projekt zugeordnet ----------
const kat3 = store.ladeVorlagenKatalog(vorlage(3), PFAD3, { zuordnen: false });
const mappe = store.setzeMappe(MAPPE.leereMappe("Projekt T"));
store.setzeAktivesProjekt(mappe.projekt.id);
const kat6 = store.ladeVorlagenKatalog(vorlage(6), PFAD6);
ok("Aufbau: Katalog v6 ist dem Projekt zugeordnet", store.holeKatalog() && store.holeKatalog().id === kat6.id);

const geschoss = store.holeMappe().gebaeude[0].geschosse[0];
// Altstand: Wandelement mit dem Core-Fallback gerechnet (keine aufloesbare Stange).
const alt = buildWall("Wand_T-01", 3250, 3000, [], null, {});
const wandId = store.speichere("Wand_T-01", alt, undefined, { planung: { produkte: { quelle: { name: kat3.name }, rollen: {
  rod_std: ["gewindestange-m10-1000", "gewindestange-m10-850"],
  rod_rest: ["gewindestange-m10-100-rest"],
  blech_boden: ["blech-bodenblech-1250", "blech-bodenblech-625", "blech-bodenblech-375", "blech-bodenblech-250"],
} } } });
store.setzeMappe(MAPPE.setzeWand(store.holeMappe(), geschoss.id, { id: wandId, name: "Wand_T-01" }));

// =====================================================================
//  1) Nachstellen: so sah es vorher aus
// =====================================================================
{
  const we = store.holeElement(wandId).wandelement;
  ok("Nachgestellt: gespeicherter Stand ist der 1100er-Fallback",
    we.prestress.rod_lengths_mm.join() === "1100" && alleLaengen(we).includes(1100));
  const r = WA.wandelementAktualisiert(we, store.holeEingaben(wandId), kat6, ENG);
  ok("Nachgestellt: Frischpfad rechnet NICHT neu (produkt_fehlt) und zeigt 1100",
    r.aktualisiert === false && r.grund === "produkt_fehlt"
    && r.wandelement.prestress.rod_lengths_mm.join() === "1100");
}

// =====================================================================
//  2) Reiner Plan: Standardauswahl, wenn es kein gleichwertiges Produkt gibt
// =====================================================================
{
  const plan = WA.rollenUmstellung(store.holeEingaben(wandId), kat6, store.listeKataloge());
  ok("Plan: genau eine Rolle betroffen (rod_std), Teilauswahl Spannblech unten bleibt",
    plan.aenderungen.length === 1 && plan.aenderungen[0].rolle === "rod_std");
  ok("Plan: 1000/850 haben in v6 keine gleiche Länge -> Standardauswahl 1050/820",
    plan.aenderungen[0].art === "standard"
    && plan.aenderungen[0].neu.join() === "gewindestange-m10-1050,gewindestange-m10-820");
}

// =====================================================================
//  3) Gleichwertige Zuordnung wird bevorzugt
// =====================================================================
{
  const katAlt = { name: "alt", produkte: [{ id: "stange-alt-1050", kategorie: "gewindestange",
    bezeichnung: "Stange alt", einheit: "Stk", preis: 1, gewinde: "M10", laenge_mm: 1050 }] };
  const e = { planung: { produkte: { rollen: { rod_std: ["stange-alt-1050"] } } } };
  const plan = WA.rollenUmstellung(e, kat6, [katAlt]);
  ok("Gleichwertig: gleiche Kategorie, Gewinde und Länge -> gewindestange-m10-1050",
    plan.aenderungen[0].art === "gleichwertig" && plan.aenderungen[0].neu.join() === "gewindestange-m10-1050");
  const plan2 = WA.rollenUmstellung(e, kat6, []);
  ok("Gleichwertig: Altprodukt unbekannt -> Standardauswahl",
    plan2.aenderungen[0].art === "standard");
  const e3 = { planung: { produkte: { rollen: { rod_std: ["gewindestange-m10-1050", "weg"] } } } };
  const plan3 = WA.rollenUmstellung(e3, kat6, []);
  ok("Teilweise fehlend ohne Gleichwertiges -> ganze Rolle auf Standard",
    plan3.aenderungen[0].neu.join() === "gewindestange-m10-1050,gewindestange-m10-820");
  ok("Kein Katalog -> kein Plan", WA.rollenUmstellung(e, null, []).aenderungen.length === 0);
  ok("Reststück (rollen: rod_rest) ist nie gleichwertig für rod_std",
    WA.gleichwertigesProdukt({ kategorie: "gewindestange", gewinde: "M10", laenge_mm: 100 }, kat6, "rod_std") === null);
}

// =====================================================================
//  4) Umstellen + Neurechnen im Speicher (der Weg aller Seiten)
// =====================================================================
{
  const r = REP.rollenAutoUmstellung({ engine: ENG, anlass: "Test", still: true });
  ok("Umstellung: kein Fehler, eine Zeile (Wand, Rolle, alt -> neu)",
    !r.fehler && r.liste.length === 1 && r.liste[0].wandName === store.holeElement(wandId).name && r.liste[0].neu_gerechnet);
  const z = REP.umstellungZeilen(r.liste, kat6)[0];
  ok("Meldezeile nennt alt (Kennungen) und neu (Bezeichnungen)",
    z.alt.includes("gewindestange-m10-1000") && z.alt.includes("gewindestange-m10-850")
    && /1050/.test(z.neu) && /820/.test(z.neu) && z.rolle === KAT.rollenLabel("rod_std"));
  ok("Gespeicherte Auswahl ist umgestellt",
    KAT.rollenIds(store.holeProdukte(1, wandId), "rod_std").join() === "gewindestange-m10-1050,gewindestange-m10-820");
  ok("Teilauswahl Spannblech unten unverändert",
    KAT.rollenIds(store.holeProdukte(1, wandId), "blech_boden").length === 4);
  const we = store.holeElement(wandId).wandelement;
  ok("Wandelement neu gerechnet: rod_lengths 1050/820, kein 1100 mehr",
    we.prestress.rod_lengths_mm.join() === "1050,820" && !alleLaengen(we).includes(1100));
  const st = stuecke(we);
  console.log("      Stücke: " + st.join(" + "));
  ok("[Z-9] Stückelung 1050 + 1050 + 820 ungeschnitten + Spannstück 100 (kein Sonderzuschnitt)",
    st.length === 4 && st[0] === "1050" && st[1] === "1050" && st[2] === "820" && /^100\(rest/.test(st[3]));
  const fr = WA.wandelementAktualisiert(we, store.holeEingaben(wandId), kat6, ENG);
  ok("Frischpfad rechnet jetzt neu und liefert dieselbe Stückelung",
    fr.aktualisiert && stuecke(fr.wandelement).join() === st.join());
  const nochmal = REP.rollenAutoUmstellung({ engine: ENG, still: true });
  ok("Wiederholt aufgerufen: No-op", nochmal.liste.length === 0);
}

// =====================================================================
//  4b) Gespeicherter Altstand der Stückelung wird beim Lesen neu gerechnet
//      ([Z-8]/[Z-9] Fassung 07.12.2026, Felix Bauroth; vgl. [L-12.1])
// =====================================================================
// Nachgebaute Wand 3000 x 3000 mit der vollen Standardauswahl aus v6 ([P-18]). Gespeichert
// wird sie mit der Stückelung, die der Rechenkern bis 07.12. lieferte (oben Zuschnitt 805 aus
// 820, Bedarf 3005). Jede lesende Ausgabe (Modul 4/5/7, zentraler Export) geht über
// `wandelementAktualisiert` und muss die neue Stückelung zeigen — ohne dass etwas
// geschrieben wird.
{
  const MON = await import("../../docs/shared/sembla-montage.js");
  const neu = WA.legeWandAn(store, { name: "Wand_T-02", laenge_mm: 3000, hoehe_mm: 3000, wandtyp: "mit_wind" });
  const el = store.holeElement(neu.id);
  const altSt = [{ len_mm: 1050, art: "standard", quelle_mm: 1050 }, { len_mm: 1050, art: "standard", quelle_mm: 1050 },
    { len_mm: 805, art: "sonder", quelle_mm: 820 }, { len_mm: 100, art: "rest", quelle_mm: 100 }];
  const altWe = { ...el.wandelement, tension_columns: el.wandelement.tension_columns.map((c) => ({ ...c,
    segments: c.segments.map((sg) => ({ ...sg, stuecke: altSt.map((x) => ({ ...x })), bedarf_mm: 3005,
      ueberstand_mm: 20, verschnitt_mm: 15, letzte_stange_mm: 100 })) })) };
  store.speichere(el.name, altWe, neu.id);
  const gesp = store.holeElement(neu.id).wandelement;
  ok("Altstand gespeichert: oben Zuschnitt 805 aus 820",
    stuecke(gesp).join(" + ") === "1050 + 1050 + 805(sonder aus 820) + 100(rest aus 100)");
  const vorher = JSON.stringify(store.holeElement(neu.id));
  const fr = WA.wandelementAktualisiert(gesp, store.holeEingaben(neu.id), kat6, ENG);
  const segs = fr.wandelement.tension_columns.flatMap((c) => c.segments);
  ok("Lesepfad rechnet neu: je Spannachse 1050 + 1050 + 820 + 100, kein Sonderzuschnitt",
    fr.aktualisiert && segs.length > 0 && segs.every((sg) =>
      sg.stuecke.map((x) => x.len_mm + ":" + x.art).join() === "1050:standard,1050:standard,820:standard,100:rest"));
  ok("Lesepfad: Einbaumaße aus v6 (Fuß 15, Platte 10, Mutter 10) -> Bedarf 3020, Überstand 35, Verschnitt 0",
    fr.wandelement.prestress.rod_fuss_offset_mm === 15 && fr.wandelement.prestress.rod_kopf_zuschlag_mm === 10
    && fr.wandelement.prestress.spannmutter_h_mm === 10
    && segs.every((sg) => sg.bedarf_mm === 3020 && sg.ueberstand_mm === 35 && sg.verschnitt_mm === 0
      && sg.stangenschema === "fest"));
  ok("Lesepfad schreibt nichts", JSON.stringify(store.holeElement(neu.id)) === vorher);
  // Darstellungsschlüssel [D-4]: dieselbe Quelle wie Modul 1/5/7 — Farben und Legende.
  const folge = MON.stangenFarbFolge(fr.wandelement, KAT.stangenKatalogLaengen(kat6));
  const gez = MON.wandStangenStuecke(fr.wandelement);
  const farben = [...new Set(gez.map((p) => MON.stueckFarbe(p.art, p.len_mm, folge)))];
  ok("Zeichnung: 1050 und 820 je eigene Standardfarbe, Spannstück pink, KEIN Orange (Sonderzuschnitt)",
    farben.length === 3 && farben.includes(MON.STUECK_FARBE.rest) && !farben.includes(MON.STUECK_FARBE.sonder)
    && MON.stueckFarbe("standard", 1050, folge) !== MON.stueckFarbe("standard", 820, folge));
  const leg = MON.stangenLegende(gez, folge);
  ok("Legende: Gewindestange 1050 mm, Gewindestange 820 mm, Reststück (100 mm) — kein Sonderzuschnitt",
    leg.map((e) => e.art + ":" + e.len_mm).join() === "standard:1050,standard:820,rest:100");
  const sg0 = fr.wandelement.tension_columns[0].segments[0];
  ok("Stoßlagen aus den realen Stücken: 1065 / 2115 / 2935, Stangenende 3035 (35 mm über der Steinkante)",
    MON.stangenStuecke(fr.wandelement, sg0).map((p) => p.z1_mm).join() === "1065,2115,2935,3035");
}

// =====================================================================
//  5) Ohne Katalog: nichts umgestellt, nichts geschrieben
// =====================================================================
{
  store.setzeProjektKatalog(null);
  const vorher = JSON.stringify(store.holeElement(wandId));
  const r = WA.stelleRollenUm(store, ENG);
  ok("Ohne zugeordneten Katalog: kein_katalog, nichts geschrieben",
    r.status === "kein_katalog" && r.liste.length === 0 && JSON.stringify(store.holeElement(wandId)) === vorher);
}

console.log(`\n${n - schlecht}/${n} ok`);
if (schlecht) process.exit(1);
