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
  STANGEN_TYP_LABEL, STANGEN_TYP_KURZ, stangenBezeichnung, DECKENANSCHLUSS_TEILE,
  abdeckblechTeile, abdeckblechBelegung, ABDECKBLECH_DICKE_MM } from "../../docs/shared/sembla-bom.js";
import { stuecklistenZeilen } from "../../docs/shared/sembla-planlayout.js";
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
ok("Runde 3: Schreibweise „Gewindestange Unten / Mitte / Oben“ (alle groß)",
  STANGEN_TYP_LABEL.unten === "Gewindestange Unten" && STANGEN_TYP_LABEL.mitte === "Gewindestange Mitte"
  && STANGEN_TYP_LABEL.oben === "Gewindestange Oben" && STANGEN_TYP_LABEL.spannstueck === "Spannstück"
  && STANGEN_TYP_KURZ.unten === "Unten" && STANGEN_TYP_KURZ.oben === "Oben");
ok("Regelaufbau ohne Abweichung -> reiner Typschluessel; Abweichung nur im Schluessel",
  stangenBaugruppe({ typ: "mitte", kopplungsmutter: true, einlegeblech: 1 }).key === "gs_mitte"
  && stangenBaugruppe({ typ: "mitte", kopplungsmutter: true, einlegeblech: 0 }).key === "gs_mitte_ohne_eb"
  && stangenBaugruppe({ typ: "mitte", kopplungsmutter: true, einlegeblech: 0 }).abweichung === true
  && stangenBaugruppe({ typ: "unten", kopplungsmutter: true, einlegeblech: 1 }).key === "gs_unten_eb"
  && stangenBaugruppe({ typ: "oben", kopplungsmutter: false, einlegeblech: 0 }).key === "gs_oben_ohne_km");
// Felix Bauroth 16.12.2026: das Einlegeblech ist NICHT vormontiert, nur die Mutter.
ok("Runde 3: Name nennt nur, was vormontiert ist — nie „ohne …“, nie das Einlegeblech",
  stangenBezeichnung({ typ: "mitte", len_mm: 1050, kopplungsmutter: true, einlegeblech: 1 })
    === "Gewindestange Mitte 1.050 mm mit Kopplungsmutter und Mutter (vormontiert)"
  && stangenBezeichnung({ typ: "oben", art: "sonder", len_mm: 900, kopplungsmutter: false, einlegeblech: 1 })
    === "Gewindestange Oben 900 mm Sonderzuschnitt mit Mutter (vormontiert)"
  && stangenBezeichnung({ typ: "mitte", len_mm: 1050, kopplungsmutter: true, einlegeblech: 2 })
    === "Gewindestange Mitte 1.050 mm mit Kopplungsmutter und 2 Muttern (vormontiert)"
  && stangenBezeichnung({ typ: "mitte", len_mm: 1050, kopplungsmutter: true, einlegeblech: 0 })
    === "Gewindestange Mitte 1.050 mm mit Kopplungsmutter (vormontiert)"
  && stangenBezeichnung({ typ: "oben", art: "sonder", len_mm: 365, kopplungsmutter: false, einlegeblech: 0 })
    === "Gewindestange Oben 365 mm Sonderzuschnitt"
  && !/ohne/.test(stangenBezeichnung({ typ: "oben", len_mm: 820, kopplungsmutter: false, einlegeblech: 0 })));

// --- 2) Regelfall 3,0 m: unten + Mitte (mit Einlegeblech) + oben 820 + Spannstueck ----------
{
  const w = wand(3000), n = w.tension_columns.length;
  const its = semblaBomItems(w, V8);
  const g = (k) => its.filter((i) => i.key === k);
  ok("3,0 m: je Achse unten 1050, Mitte 1050 (mit Einlegeblech), oben 820, Spannstueck 100",
    keys(w).join() === "gs_unten@1050,gs_mitte@1050,gs_oben@820,rod_rest@100"
    && ["gs_unten", "gs_mitte", "gs_oben", "rod_rest"].every((k) => g(k)[0].menge === n));
  ok("3,0 m: Namen nach Leitfaden mit den vormontierten Teilen",
    g("gs_unten")[0].label === "Gewindestange Unten 1.050 mm mit Kopplungsmutter (vormontiert)"
    && g("gs_mitte")[0].label === "Gewindestange Mitte 1.050 mm mit Kopplungsmutter und Mutter (vormontiert)"
    && g("gs_oben")[0].label === "Gewindestange Oben 820 mm mit Kopplungsmutter (vormontiert)"
    && /^Spannstück 100 mm/.test(g("rod_rest")[0].label));
  ok("3,0 m: Bestandteile je Baugruppe (Kopplungsmutter; Mitte + Mutter, kein Einlegeblech)",
    g("gs_unten")[0].baugruppe.teile.join() === "Kopplungsmutter"
    && g("gs_mitte")[0].baugruppe.teile.join() === "Kopplungsmutter,Mutter"
    && g("gs_oben")[0].baugruppe.teile.join() === "Kopplungsmutter");
  ok("3,0 m: Mutter Bestandteil der Mitte; Einlegeblech eigene lose Position, Mengen unveraendert",
    g("einlegeblech")[0].menge === wirksameZwischenpunkte(w).length
    && g("zp_mutter")[0].menge === wirksameZwischenpunkte(w).length
    && !g("einlegeblech")[0].bestandteil && !("lose" in g("einlegeblech")[0])
    && g("einlegeblech")[0].label === "Einlegeblech (Zwischenspannpunkt)"
    && g("zp_mutter")[0].bestandteil === true
    && /vormontiert an Gewindestange Mitte\)$/.test(g("zp_mutter")[0].label));
  // Felix 16.12.2026: „Einlegebleche gehören zu den Gewindestangen“ — direkt hinter den
  // Gewindestangen-Zeilen (Baugruppen, vormontierte Teile, Spannstueck).
  const ks = its.map((i) => i.key);
  ok("3,0 m: Einlegeblech steht direkt hinter dem Spannstueck, Mutter bei den Stangen davor",
    ks.indexOf("einlegeblech") === ks.indexOf("rod_rest") + 1
    && ks.indexOf("zp_mutter") < ks.indexOf("rod_rest")
    && ks.indexOf("gs_oben") < ks.indexOf("zp_mutter"));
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
ok("Muttern der Zwischenspannpunkte: jede genau einer Baugruppe zugeordnet (Einlegeblech-Menge gleich)",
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
ok("2,0 m: kein Mitte-Stab — die Mutter des Zwischenspannpunkts sitzt auf der unteren Stange (genannt)",
  keys(wand(2000)).join() === "gs_unten_eb@1050,gs_oben@865,rod_rest@100"
  && semblaBomItems(wand(2000), V8).find((i) => i.key === "gs_unten_eb").label
    === "Gewindestange Unten 1.050 mm mit Kopplungsmutter und Mutter (vormontiert)");
ok("3,6 m: zweite Mitte-Stange ohne Einlegeblech — eigene Position, kein „ohne“ im Namen",
  keys(wand(3600)).join() === "gs_unten@1050,gs_mitte@1050,gs_mitte_ohne_eb@1050,gs_oben@365,rod_rest@100"
  && semblaBomItems(wand(3600), V8).find((i) => i.key === "gs_mitte_ohne_eb").label
    === "Gewindestange Mitte 1.050 mm mit Kopplungsmutter (vormontiert)"
  && !semblaBomItems(wand(3600), V8).some((i) => /ohne (Einlegeblech|Kopplungsmutter)/.test(i.label)));
ok("1,0 m: eine einzige Stange ist „oben“ und traegt die Mutter des Zwischenspannpunkts",
  keys(wand(1000)).join() === "gs_oben_eb@915,rod_rest@100");

// --- 5) Legende nennt die Typen, Spannstueck statt Reststueck --------------------------------
{
  const w = wand(3000);
  const leg = stangenLegende(wandStangenStuecke(w), stangenFarbFolge(w, [1050, 820])).map((e) => e.label);
  ok("Legende: je Laenge die Typen, „Spannstück“",
    leg.join("|") === "Gewindestange 1050 mm (Unten, Mitte)|Gewindestange 820 mm (Oben)|Spannstück (100 mm)"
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
  // Runde 4 (Felix 13.12.2026): das Kopfblech heisst „Spannblech oben“ (Kennung blech_kopf bleibt).
  ok("Runde 4: Kopfblech heisst Spannblech oben, Gewindestangen-Rolle unveraendert",
    KAT.rolle("blech_kopf").label === "Spannblech oben" && KAT.rolle("rod_std").label === "Gewindestange"
    && semblaBomItems(w, V8).some((i) => i.key === "blech_kopf" && /^Spannblech oben/.test(i.label))
    && !semblaBomItems(w, V8).some((i) => /Kopfblech/.test(i.label)));
}

// --- 7) Runde 3: Baugruppe Abdeckblech (nur Stueckliste), Katalog v9 --------------------------
{
  const V9 = JSON.parse(readFileSync(new URL("../../docs/vorlagen/SEMBLA_Standardkatalog-v9.json", import.meta.url), "utf8"));
  const E9 = produktrollenPatch(V9).patch;
  const PS9 = vorspannEingaenge(E9, V9, "spannplatte");
  const w = buildWall("R3-AB", 5250, 3000, [], null, PS9, [], null, false, null);
  const its = semblaBomItems(w, V9), ks = its.map((i) => i.key);
  const ab = its.filter((i) => i.key === "abdeckblech"), gf = its.filter((i) => i.key === "gipsfaser_abdeckblech");
  const bs = its.find((i) => i.key === "bohrschraube_gipsfaser");
  ok("Abdeckblech: Laengen und Verteilung wie das Spannblech unten (ohne Verzahnung identisch)",
    JSON.stringify(abdeckblechTeile(w)) === JSON.stringify(w.base_plate.teile.map((t) =>
      ({ x0_mm: t.x0_mm, raster_mm: t.raster_mm, bauteil_mm: t.bauteil_mm, art: t.art })))
    && ab.reduce((a, i) => a + i.menge, 0) === w.base_plate.teile.length);
  ok("Gipsfaserstreifen: 2 je Abdeckblech, gleiche Laenge",
    gf.length === ab.length && gf.every((g, i) => g.menge === 2 * ab[i].menge
      && g.fertigmass_mm === ab[i].fertigmass_mm && g.mass_mm === ab[i].mass_mm));
  // T81 (Felix 16.12.2026): Bohrschrauben = tatsaechlich gesetzte Schrauben beider Seiten
  // (Lochlogik `abdeckblechBelegung`), ersetzt „je angefangene 37,5 cm“ (Runde 4).
  ok("Bohrschrauben T81: Menge = gesetzte Schrauben beider Seiten aus abdeckblechBelegung",
    bs.menge === abdeckblechBelegung(w).schrauben_gesamt && bs.menge > 0
    && bs.label === "Bohrschraube Gipsfaserstreifen");
  ok("Montagereihenfolge: Bodenanschluss, Steine, Gewindestangen, Abdeckblech, oberer Abschluss, Deckenanschluss",
    ks.indexOf("blech_boden") < ks.indexOf("i3") && ks.indexOf("i3") < ks.indexOf("gs_unten")
    && ks.indexOf("gs_oben") < ks.indexOf("kupplung") && ks.indexOf("zp_mutter") < ks.indexOf("rod_rest")
    && ks.indexOf("rod_rest") < ks.indexOf("abdeckblech")
    && ks.indexOf("bohrschraube_gipsfaser") < ks.indexOf("spannplatte")
    && ks.indexOf("spannplatte") < ks.indexOf("dc_winkel_wand"));
  const sl = stuecklistePositionen(w, E9, V9);
  ok("v9 belegt die Abdeckblech-Rollen vor und loest eindeutig auf (Preis Platzhalter 0)",
    sl.filter((r) => /^(abdeckblech|gipsfaser_abdeckblech|bohrschraube_gipsfaser)$/.test(r.key))
      .every((r) => r.status === "ok" && r.ep === 0));
  ok("Runde 4: Dicke des Abdeckblechs 0,5 mm, kein „Dicke offen“ mehr in der Stueckliste",
    ABDECKBLECH_DICKE_MM === 0.5 && ab.every((i) => !/Dicke offen/.test(i.label)));
  ok("Modul 4: vormontierte Teile und Abdeckblech-Teile als Bestandteil markiert",
    sl.filter((r) => r.bestandteil).map((r) => r.key).join()
      === "kupplung,zp_mutter," + gf.map(() => "gipsfaser_abdeckblech").join() + ",bohrschraube_gipsfaser");
  // Plan: je Stange eine Zeile mit den vormontierten Teilen; vormontierte Teile nicht doppelt.
  const pl = stuecklistenZeilen(w).map((r) => r.label);
  const ebZ = pl.filter((l) => /^Einlegeblech/.test(l.replace(/^\S\s+/, "")));
  const iSp = pl.findIndex((l) => /^Spannstück 100 mm$/.test(l.replace(/^\S\s+/, "")));
  ok("Plan-Stueckliste: je Stange eine Zeile, vormontierte Teile nicht noch einmal",
    pl.some((l) => /Gewindestange Mitte 1\.050 mm mit Kopplungsmutter und Mutter \(vormontiert\)$/.test(l))
    && !pl.some((l) => /^Kopplungsmutter Stangenstoß|^Mutter Einlegeblech|Einlegeblech und Mutter/.test(l))
    && pl.includes("Kopplungsmutter (Spannblech unten)")  // Runde 4: „Spannblech unten“ statt „Fuß“
    && pl.some((l) => /^Spannstück 100 mm$/.test(l.replace(/^\S\s+/, "")))
    && pl.some((l) => /^Abdeckblech 1\.250 mm/.test(l)));
  // Felix 16.12.2026: Einlegeblech NICHT vormontiert — eigene Zeile mit voller Menge, in der
  // Gruppe der Gewindestangen direkt hinter dem Spannstueck; die Mutter steht nicht doppelt.
  const zl = stuecklistenZeilen(w), zEb = zl.find((r) => r.item && r.item.key === "einlegeblech");
  ok("Plan-Stueckliste: Einlegeblech eigene Zeile mit voller Menge direkt nach den Gewindestangen",
    ebZ.length === 1 && ebZ[0] === "Einlegeblech (Zwischenspannpunkt)"
    && pl.indexOf(ebZ[0]) === iSp + 1
    && zEb && zEb.item.menge === wirksameZwischenpunkte(w).length
    && !zl.some((r) => r.item && r.item.key === "zp_mutter"));
}

// --- 7b) Runde 4: Ausschluss Spannblech oben, Aussparungen, Plan-Zeilen, Katalog v10 -----------
{
  const V10 = JSON.parse(readFileSync(new URL("../../docs/vorlagen/SEMBLA_Standardkatalog-v10.json", import.meta.url), "utf8"));
  const E10 = produktrollenPatch(V10).patch;
  // Spannblech oben (top_connection "blech") — die Baugruppe Abdeckblech entfaellt ganz.
  const PSb = { ...vorspannEingaenge(E10, V10, "blech"), top_connection: "blech" };
  const wb = buildWall("R4-SO", 5250, 3000, [], null, PSb, [], null, false, null);
  const ib = semblaBomItems(wb, V10);
  ok("Runde 4: an einer Wand mit Spannblech oben entfaellt die Baugruppe Abdeckblech",
    !!wb.top_plate && abdeckblechTeile(wb) === null
    && !ib.some((i) => /^(abdeckblech|gipsfaser_abdeckblech|bohrschraube_gipsfaser)/.test(i.key))
    && ib.some((i) => i.key === "blech_kopf" && i.menge > 0 && /^Spannblech oben/.test(i.label)));
  // Von Hand ausgesparte Felder: das Abdeckblech laeuft trotzdem ueber die ganze Wandlaenge.
  const PSs = vorspannEingaenge(E10, V10, "spannplatte");
  const ws = buildWall("R4-AS", 5250, 3000, [], null,
    { ...PSs, base_plate_aussparungen_grid: [10, 11, 12, 13] }, [], null, false, null);
  const wv = buildWall("R4-OA", 5250, 3000, [], null, PSs, [], null, false, null);
  const summe = (t) => t.reduce((a, x) => a + x.raster_mm, 0);
  ok("Runde 4: Aussparung im Spannblech unten verkuerzt das Spannblech unten (Vorbedingung)",
    summe(ws.base_plate.teile) < 5250);
  // T81 (Felix 16.12.2026, ersetzt Runde 4): Abdeckbleche = Spannbleche unten 1:1, auch an
  // ausgesparten Feldern.
  ok("T81: Abdeckbleche = Spannbleche unten 1:1, auch ueber ausgesparten Feldern",
    summe(abdeckblechTeile(ws)) === summe(ws.base_plate.teile)
    && JSON.stringify(abdeckblechTeile(ws)) === JSON.stringify(ws.base_plate.teile.map((t) =>
      ({ x0_mm: t.x0_mm, raster_mm: t.raster_mm, bauteil_mm: t.bauteil_mm, art: t.art }))));
  // Plan: seit 16.12.2026 (Felix) Gipsfaserstreifen wieder eigene Zeilen mit Laenge und Anzahl,
  // unter allen Abdeckblechen; keine Dicht-Gesamtlaenge.
  const wd = { ...wv, abdichtung: "abgedichtet" };
  const pl = stuecklistenZeilen(wd);
  const abZ = pl.filter((r) => r.item && r.item.key === "abdeckblech");
  const gfZ = pl.filter((r) => r.item && r.item.key === "gipsfaser_abdeckblech");
  ok("16.12. Plan: Abdeckblech und Gipsfaserstreifen je eigene Zeile, Streifen unter allen Blechen",
    abZ.length > 0 && gfZ.length === abZ.length
    && abZ.every((r) => /^Abdeckblech [\d.]+ mm$/.test(r.label) && parseInt(r.menge, 10) === r.item.menge)
    && gfZ.every((r) => /^Gipsfaserstreifen [\d.]+ mm$/.test(r.label) && parseInt(r.menge, 10) === r.item.menge)
    && pl.indexOf(gfZ[0]) > pl.indexOf(abZ[abZ.length - 1])
    && pl.some((r) => r.label === "Abdeckblech 1.250 mm") && pl.some((r) => r.label === "Gipsfaserstreifen 1.250 mm"));
  // 21.12.2026: Altwert „abgedichtet“ = 8 mm; eine Gesamtlaengen-Zeile gibt es nirgends mehr.
  ok("Plan: keine Gesamtlänge, Altwert steht als „Stoßfugenabdichtung Einschiebling 8 mm“",
    !pl.some((r) => /Gesamtlänge/.test(r.label))
    && pl.some((r) => r.label === "Stoßfugenabdichtung Einschiebling 8 mm")
    && !semblaBomItems(wd, V10).some((i) => i.key === "dicht"));
  ok("Runde 4: Katalog v10 — Spannblech oben benannt, Abdeckblech 0,5 mm ohne Platzhalter",
    KAT.produkt(V10, "blech-kopfblech-1000").bezeichnung === "Spannblech oben 1000×125 mm, 10 mm"
    && V10.produkte.filter((p) => (p.rollen || []).includes("abdeckblech"))
      .every((p) => p.dicke_mm === 0.5 && !/Dicke offen|PLATZHALTER, keine/.test(p.bezeichnung + p.hinweis))
    && !JSON.stringify(V10).includes("Kopfblech"));
}

// --- 8) Spannstueck immer 100 mm -------------------------------------------------------------
{
  const V9 = JSON.parse(readFileSync(new URL("../../docs/vorlagen/SEMBLA_Standardkatalog-v9.json", import.meta.url), "utf8"));
  const rest = V9.produkte.filter((p) => (p.rollen || []).includes("rod_rest"));
  ok("Spannstueck: genau ein Produkt, 100 mm (keine 110-Variante)",
    rest.length === 1 && rest[0].laenge_mm === 100
    && !V9.produkte.some((p) => /110/.test(p.id) && /rest|spannst/i.test(p.id + p.bezeichnung)));
}

let fail = 0; for (const [n, c] of checks) { console.log((c ? "  ok  " : "FAIL  ") + n); if (!c) fail++; }
console.log(`\n${checks.length - fail}/${checks.length} ok`); process.exit(fail ? 1 : 0);
