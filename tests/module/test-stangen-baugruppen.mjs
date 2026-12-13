// T10 Gewindestangen als vormontierte Baugruppen ([Z-10], Felix Bauroth 13.12.2026) und
// Halterung Seitenverkleidung / Spannstueck (Standardkatalog v8).
//
// Geprueft wird ueber die echten Pfade: Standardkatalog v8 -> Produktauswahl -> Vorspann-
// Eingaenge -> Rechenkern (`buildWall`) -> Stueckliste (`semblaBomItems`/`stuecklistePositionen`).
//
// Aufruf:  node tests/module/test-stangen-baugruppen.mjs

import { readFileSync } from "node:fs";
import { buildWall, wirksameZwischenpunkte } from "../../docs/shared/sembla-core.js";
import { semblaBom, semblaBomItems, einbauteile, stangenTypen, stangenBaugruppe,
  STANGEN_TYP_LABEL, DECKENANSCHLUSS_TEILE } from "../../docs/shared/sembla-bom.js";
import { produktrollenPatch, vorspannEingaenge } from "../../docs/shared/sembla-wandanlage.js";
import { stuecklistePositionen } from "../../docs/shared/sembla-export.js";
import * as KAT from "../../docs/shared/sembla-katalog.js";
import { stangenLegende, wandStangenStuecke, stangenFarbFolge, STUECK_LABEL } from "../../docs/shared/sembla-montage.js";

const checks = [];
const ok = (n, c) => checks.push([n, !!c]);

const V8 = JSON.parse(readFileSync(new URL("../../docs/vorlagen/SEMBLA_Standardkatalog-v8.json", import.meta.url), "utf8"));
const EING = produktrollenPatch(V8).patch;
const PS = vorspannEingaenge(EING, V8, "spannplatte");
const wand = (H) => buildWall("T10-" + H, 2500, H, [], null, PS, [], null, H % 200 !== 0, null);
const keys = (w) => semblaBomItems(w, V8).filter((i) => /^gs_|^rod_rest$/.test(i.key))
  .map((i) => i.key + "@" + i.fertigmass_mm);

// --- 1) Typ nach Position --------------------------------------------------------------------
ok("stangenTypen: unten/Mitte/oben + Spannstueck nach Position",
  stangenTypen(["standard", "standard", "standard", "rest"]).join() === "unten,mitte,oben,spannstueck"
  && stangenTypen(["standard", "sonder", "rest"]).join() === "unten,oben,spannstueck"
  && stangenTypen(["sonder", "rest"]).join() === "oben,spannstueck"
  && stangenTypen(["standard", "standard"]).join() === "unten,oben"
  && stangenTypen(["standard", "standard", "standard", "sonder", "rest"]).join()
    === "unten,mitte,mitte,oben,spannstueck");
ok("Klartexte der Typen (Leitfaden/Einkauf)",
  STANGEN_TYP_LABEL.unten === "Gewindestange unten" && STANGEN_TYP_LABEL.mitte === "Gewindestange Mitte"
  && STANGEN_TYP_LABEL.oben === "Gewindestange oben" && STANGEN_TYP_LABEL.spannstueck === "Spannstück");
ok("Regelaufbau ohne Abweichung -> reiner Typschluessel; Abweichungen benannt",
  stangenBaugruppe({ typ: "mitte", kopplungsmutter: true, einlegeblech: 1 }).key === "gs_mitte"
  && stangenBaugruppe({ typ: "mitte", kopplungsmutter: true, einlegeblech: 0 }).abweichung === "ohne Einlegeblech"
  && stangenBaugruppe({ typ: "unten", kopplungsmutter: true, einlegeblech: 1 }).key === "gs_unten_eb"
  && stangenBaugruppe({ typ: "oben", kopplungsmutter: false, einlegeblech: 0 }).key === "gs_oben_ohne_km");

// --- 2) Regelfall 3,0 m: unten + Mitte (mit Einlegeblech) + oben 820 + Spannstueck ----------
{
  const w = wand(3000), n = w.tension_columns.length;
  const its = semblaBomItems(w, V8);
  const g = (k) => its.filter((i) => i.key === k);
  ok("3,0 m: je Achse unten 1050, Mitte 1050 (mit Einlegeblech), oben 820, Spannstueck 100",
    keys(w).join() === "gs_unten@1050,gs_mitte@1050,gs_oben@820,rod_rest@100"
    && ["gs_unten", "gs_mitte", "gs_oben", "rod_rest"].every((k) => g(k)[0].menge === n));
  ok("3,0 m: Namen nach Leitfaden",
    g("gs_unten")[0].label === "Gewindestange unten 105 cm"
    && g("gs_mitte")[0].label === "Gewindestange Mitte 105 cm"
    && g("gs_oben")[0].label === "Gewindestange oben 82 cm"
    && /^Spannstück 10 cm/.test(g("rod_rest")[0].label));
  ok("3,0 m: Bestandteile je Baugruppe (Kopplungsmutter; Mitte + Einlegeblech + Mutter)",
    g("gs_unten")[0].baugruppe.teile.join() === "Kopplungsmutter"
    && g("gs_mitte")[0].baugruppe.teile.join() === "Kopplungsmutter,Einlegeblech,Mutter M10 DIN 934"
    && g("gs_oben")[0].baugruppe.teile.join() === "Kopplungsmutter");
  ok("3,0 m: Einlegeblech/Mutter als Bestandteil der Mitte, Menge unveraendert",
    g("einlegeblech")[0].menge === wirksameZwischenpunkte(w).length
    && g("einlegeblech")[0].bestandteil === true
    && /vormontiert an Gewindestange Mitte\)$/.test(g("einlegeblech")[0].label)
    && /vormontiert an Gewindestange Mitte\)$/.test(g("zp_mutter")[0].label));
  ok("3,0 m: Bepreisung ueber die Rolle der Stange (rod_std), eindeutig",
    stuecklistePositionen(w, EING, V8).filter((r) => /^gs_/.test(r.key))
      .every((r) => r.rolle === "rod_std" && r.status === "ok" && r.ep != null));
}

// --- 3) Keine Doppelzaehlung, fuer viele Hoehen ---------------------------------------------
ok("Kopplungsmutter Stoss = Summe der Baugruppen mit Kopplungsmutter = Kern; Fuss bleibt eigene Position",
  [800, 1000, 1600, 2000, 2200, 2600, 2750, 3000, 3400, 3600, 4000, 4400].every((H) => {
    const w = wand(H), b = semblaBom(w), its = semblaBomItems(w, V8);
    const st = its.find((i) => i.key === "kupplung"), fu = its.find((i) => i.key === "kupplung_fuss");
    const inBg = its.filter((i) => /^gs_/.test(i.key) && i.baugruppe.kopplungsmutter)
      .reduce((a, i) => a + i.menge, 0);
    return st.menge === w.bom.verbindungsmuttern && inBg === st.menge && b.km_in_baugruppen === st.menge
      && fu.menge === w.bom.kopplungsmuttern_basis && !/vormontiert/.test(fu.label);
  }));
ok("Einlegebleche: jedes wirksame Blech genau einer Baugruppe zugeordnet",
  [800, 1000, 1600, 2000, 2200, 2600, 3000, 3400, 3600, 4000, 4400].every((H) => {
    const w = wand(H), its = semblaBomItems(w, V8);
    const inBg = its.filter((i) => /^gs_/.test(i.key))
      .reduce((a, i) => a + i.menge * i.baugruppe.einlegeblech, 0);
    return inBg === wirksameZwischenpunkte(w).length
      && its.find((i) => i.key === "einlegeblech").menge === inBg;
  }));
ok("Stangenzahl bleibt die des Kerns (Baugruppen + Spannstueck = Einbauteile)",
  [1000, 2000, 3000, 3600].every((H) => {
    const w = wand(H), its = semblaBomItems(w, V8);
    return its.filter((i) => /^gs_|^rod_rest$/.test(i.key)).reduce((a, i) => a + i.menge, 0)
      === einbauteile(w).length && einbauteile(w).length === w.bom.gewindestangen;
  }));

// --- 4) Abweichungen vom Regelaufbau werden benannt (Vorschlag an Felix) ---------------------
ok("2,0 m: kein Mitte-Stab — Einlegeblech sitzt auf der unteren Stange (benannt)",
  keys(wand(2000)).join() === "gs_unten_eb@1050,gs_oben@865,rod_rest@100"
  && semblaBomItems(wand(2000), V8).find((i) => i.key === "gs_unten_eb").label
    === "Gewindestange unten 105 cm, mit Einlegeblech");
ok("3,6 m: zweite Mitte-Stange ohne Einlegeblech (benannt)",
  keys(wand(3600)).join() === "gs_unten@1050,gs_mitte@1050,gs_mitte_ohne_eb@1050,gs_oben@365,rod_rest@100"
  && semblaBomItems(wand(3600), V8).find((i) => i.key === "gs_mitte_ohne_eb").label
    === "Gewindestange Mitte 105 cm, ohne Einlegeblech");
ok("1,0 m: eine einzige Stange ist „oben“ und traegt das Einlegeblech",
  keys(wand(1000)).join() === "gs_oben_eb@915,rod_rest@100");

// --- 5) Legende nennt die Typen, Spannstueck statt Reststueck --------------------------------
{
  const w = wand(3000);
  const leg = stangenLegende(wandStangenStuecke(w), stangenFarbFolge(w, [1050, 820])).map((e) => e.label);
  ok("Legende: je Laenge die Typen, „Spannstück“",
    leg.join("|") === "Gewindestange 1050 mm (unten, Mitte)|Gewindestange 820 mm (oben)|Spannstück (100 mm)"
    && STUECK_LABEL.rest === "Spannstück");
}

// --- 6) Halterung Seitenverkleidung (nur Stueckliste) und Katalog v8 ------------------------
{
  const w = wand(3000), dc = w.deckenanschlusspunkte.length;
  const h = semblaBomItems(w, V8).find((i) => i.key === "dc_halterung_seitenverkleidung");
  ok("Halterung Seitenverkleidung: 2 je Deckenanschlusspunkt",
    dc > 0 && h && h.menge === 2 * dc && h.label === "Deckenanschluss – Halterung Seitenverkleidung"
    && DECKENANSCHLUSS_TEILE.some((t) => t.key === "dc_halterung_seitenverkleidung" && t.je_punkt === 2));
  const r = stuecklistePositionen(w, EING, V8).find((x) => x.key === "dc_halterung_seitenverkleidung");
  ok("Halterung: v8 belegt vor, Preis 0 als benannter Platzhalter",
    r.produktId === "dc-halterung-seitenverkleidung" && r.ep === 0
    && /Platzhalter/.test(KAT.produkt(V8, "dc-halterung-seitenverkleidung").hinweis));
  ok("v8 Baugruppe Deckenanschluss fuehrt die Halterung (2)",
    V8.sets.find((s) => s.id === "set-deckenanschluss").positionen
      .some((p) => p.rolle === "dc_halterung_seitenverkleidung" && p.menge === 2));
  const sp = KAT.produkt(V8, "gewindestange-m10-100-rest");
  ok("v8: Spannstueck benannt, Kennzeichnung „(vorläufig)“ entfallen, Rolle heisst Spannstück",
    sp.bezeichnung === "Spannstück M10 100 mm (8.8)" && !/vorläufig/.test(sp.bezeichnung)
    && KAT.rolle("rod_rest").label === "Spannstück");
  ok("keine weiteren Umbenennungen: Kopfblech und Gewindestangen-Rolle unveraendert",
    KAT.rolle("blech_kopf").label === "Kopfblech" && KAT.rolle("rod_std").label === "Gewindestange"
    && semblaBomItems(w, V8).some((i) => i.key === "blech_kopf" && /^Kopfblech/.test(i.label)));
}

let fail = 0; for (const [n, c] of checks) { console.log((c ? "  ok  " : "FAIL  ") + n); if (!c) fail++; }
console.log(`\n${checks.length - fail}/${checks.length} ok`); process.exit(fail ? 1 : 0);
