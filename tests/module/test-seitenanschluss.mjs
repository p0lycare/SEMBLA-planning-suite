// Logik-Test T10 (Felix Bauroth 13.12.2026): Winkel Seitenanschluss und Stossfugendichtung je Wand.
//
// Geprueft an nachgebauten, anonymen Waenden (keine Kundendaten):
//   * `seitenanschlussWinkel`: 2 Winkel je Wandende mit Brandschutzfuge (unterste und oberste
//     Lagerfuge), nichts an Stossfuge/keine/verzahntem Ende, Sonderfaelle benannt (2 Reihen ⇒ 1
//     Winkel, 1 Reihe ⇒ keiner, Ausgleichslage oben, Staffelung am Ende), Altbundle ohne courses;
//   * Stueckliste: Winkel und Schrauben (2 je Winkel), Zeile je Variante der Stossfugendichtung,
//     Altwert „abgedichtet“ gilt als 8 mm (Felix 21.12.2026, gleiche Menge);
//   * storage: kanonische Werte, Altwert liest sich als `einschiebling_8`, Namen 8 mm/Vlies-Einschiebling;
//   * Katalog v7: gueltig, ersetzt die alten Dichtungsprodukte, belegt die neuen Rollen vor,
//     alte Fassungen unveraendert im Manifest; `rolleFuerAbdichtung`;
//   * Darstellung: Symbol und Legende in Modul 7 (Blatt, HTML, PDF-Legende) und im neuen
//     Wandmontageplan, Stuecklistenzeilen auf dem Blatt.
//
// Aufruf:  node tests/module/test-seitenanschluss.mjs

import { readFileSync } from "node:fs";
import { buildWall } from "../../docs/shared/sembla-core.js";
import * as BOM from "../../docs/shared/sembla-bom.js";
import * as store from "../../docs/shared/storage.js";
import * as KAT from "../../docs/shared/sembla-katalog.js";
import * as M from "../../docs/shared/sembla-montage.js";
import * as Z from "../../docs/shared/sembla-zeichnung.js";
import * as PL from "../../docs/shared/sembla-planlayout.js";
import * as PDF from "../../docs/shared/sembla-zeichnungspdf.js";

const checks = []; const ok = (n, c) => checks.push([n, !!c]);
const tief = (o) => JSON.parse(JSON.stringify(o));
const wand = (L, H, fugen, opt = {}) => {
  const w = buildWall("T", L, H, opt.openings || [], null, null, opt.steps || [], opt.interlocks || null,
    !!opt.ausgleich);
  if (fugen) w.anschlussfugen = fugen;
  return w;
};
const items = (w, k) => BOM.semblaBomItems(w).filter((i) => i.key === k);

// --- 1) Ableitung der Winkel --------------------------------------------------
{
  const w = wand(3000, 2600, { links: "brandschutz", rechts: "stoss" });
  const sa = BOM.seitenanschlussWinkel(w);
  ok("Regelfall: 2 Winkel am Ende mit Brandschutzfuge, keiner an der Stossfuge",
    sa.winkel.length === 2 && sa.winkel.every((p) => p.seite === "links") && !sa.hinweise.length);
  ok("Regelfall: unten zwischen Reihe 1/2 (200 mm), oben zwischen den beiden obersten (2400 mm)",
    sa.winkel[0].stelle === "unten" && sa.winkel[0].z_mm === 200 && sa.winkel[0].lage_unten === 0
    && sa.winkel[1].stelle === "oben" && sa.winkel[1].z_mm === 2400 && sa.winkel[1].lage_oben === 12);
  const beide = wand(3000, 2600, { links: "brandschutz", rechts: "brandschutz" });
  ok("beide Enden mit Brandschutzfuge: 4 Winkel",
    BOM.seitenanschlussWinkel(beide).winkel.length === 4);
  ok("ohne Feld / ohne Brandschutzfuge: keine Winkel",
    BOM.seitenanschlussWinkel(wand(3000, 2600, null)).winkel.length === 0
    && BOM.seitenanschlussWinkel(wand(3000, 2600, { links: "stoss", rechts: "keine" })).winkel.length === 0);
  ok("unbekannter Fugenwert schaltet nichts ein (strikt)",
    BOM.seitenanschlussWinkel(wand(3000, 2600, { links: "Brandschutz" })).winkel.length === 0);
}
{
  // Verzahntes Ende: dort gilt keine Fuge (wie Modul 1/Geschossplan)
  const w = wand(3000, 2600, { links: "brandschutz", rechts: "brandschutz" });
  w.interlocks = [{ g0: 0, g1: 3 }];
  const sa = BOM.seitenanschlussWinkel(w);
  ok("verzahntes Ende: dort kein Winkel, am anderen Ende 2",
    sa.winkel.length === 2 && sa.winkel.every((p) => p.seite === "rechts"));
}
{
  const zwei = BOM.seitenanschlussWinkel(wand(1000, 400, { links: "brandschutz" }));
  ok("2 Reihen: nur eine Lagerfuge ⇒ EIN Winkel, benannt",
    zwei.winkel.length === 1 && zwei.winkel[0].stelle === "einzig" && zwei.winkel[0].z_mm === 200
    && zwei.hinweise.length === 1 && /nur eine Lagerfuge/.test(zwei.hinweise[0]));
  const eine = BOM.seitenanschlussWinkel(wand(1000, 200, { rechts: "brandschutz" }));
  ok("1 Reihe: keine Lagerfuge ⇒ kein Winkel, benannt",
    eine.winkel.length === 0 && eine.hinweise.length === 1 && /keine Lagerfuge/.test(eine.hinweise[0]));
  const w = wand(1000, 400, { links: "brandschutz" });
  ok("2 Reihen: Stueckliste 1 Winkel, 2 Schrauben",
    items(w, "sa_winkel")[0].menge === 1 && items(w, "sa_schraube")[0].menge === 2);
}
{
  const w = wand(1000, 2650, { links: "brandschutz" }, { ausgleich: true });
  const sa = BOM.seitenanschlussWinkel(w);
  ok("Ausgleichslage (oben, 50 mm): oberer Winkel in der Fuge unter ihr (2600 mm), benannt",
    sa.winkel.length === 2 && sa.winkel[1].z_mm === 2600 && sa.winkel[1].lage_oben === 13
    && sa.hinweise.some((h) => /Ausgleichslage/.test(h)));
}
{
  // Staffelung am rechten Ende: dort ist die Wand nur 2000 mm hoch
  const w = wand(3000, 2600, { rechts: "brandschutz" }, { steps: [{ x0_mm: 2500, x1_mm: 3000, height_mm: 2000 }] });
  const sa = BOM.seitenanschlussWinkel(w);
  ok("Staffelung am Ende: oberer Winkel folgt der Stufe (1800 mm statt 2400 mm)",
    sa.winkel.length === 2 && sa.winkel[1].z_mm === 1800);
}
{
  const w = wand(3000, 2600, { links: "brandschutz" });
  const alt = tief(w); delete alt.courses;
  ok("Altbundle ohne courses: Lagen aus wandLagenKanten, Ergebnis gleich",
    JSON.stringify(BOM.seitenanschlussWinkel(alt).winkel) === JSON.stringify(BOM.seitenanschlussWinkel(w).winkel));
}

// --- 2) Stueckliste --------------------------------------------------------------
{
  const w = wand(3000, 2600, { links: "brandschutz", rechts: "brandschutz" });
  ok("Stueckliste: 4 Winkel, 8 Schrauben (2 je Winkel)",
    items(w, "sa_winkel")[0].menge === 4 && items(w, "sa_schraube")[0].menge === 8
    && items(w, "sa_winkel")[0].label === "Winkel Seitenanschluss");
  ok("Stueckliste: ohne Brandschutzfuge gar keine Zeile (keine Menge 0)",
    !items(wand(3000, 2600, { links: "stoss" }), "sa_winkel").length
    && !items(wand(3000, 2600, null), "sa_schraube").length);
  const keys = BOM.semblaBomItems(w).map((i) => i.key);
  // Runde 3 (Montagereihenfolge): Seitenanschluss hinter den Steinen, vor den Gewindestangen.
  ok("Stueckliste: Winkel/Schraube hinter den Steinen, vor den Gewindestangen",
    keys.indexOf("sa_winkel") > keys.indexOf("i3") && keys.indexOf("sa_winkel") < keys.findIndex((k) => /^gs_/.test(k))
    && keys.indexOf("sa_schraube") === keys.indexOf("sa_winkel") + 1);
}
{
  const basis = wand(3000, 2600, null);
  const stoss = BOM.semblaBom(basis).stossfugen;
  const mit = (a) => Object.assign(tief(basis), { abdichtung: a });
  const dk = (w) => BOM.semblaBomItems(w).filter((i) => /^dicht/.test(i.key)).map((i) => i.key + ":" + i.menge);
  ok("keine: keine Dichtungszeile", dk(mit("nicht_abgedichtet")).length === 0 && dk(basis).length === 0);
  ok("8 mm: eigene Zeile „Stoßfugenabdichtung Einschiebling 8 mm“, je innerer Stossfuge ein Stueck",
    dk(mit("einschiebling_8")).join() === `dicht_einschiebling:${stoss}`
    && items(mit("einschiebling_8"), "dicht_einschiebling")[0].label === "Stoßfugenabdichtung Einschiebling 8 mm");
  ok("Vlies-Einschiebling: eigene Zeile „Stoßfugenabdichtung Vlies-Einschiebling“",
    dk(mit("vlies")).join() === `dicht_vlies:${stoss}`
    && items(mit("vlies"), "dicht_vlies")[0].label === "Stoßfugenabdichtung Vlies-Einschiebling");
  ok("Altwert „abgedichtet“ (21.12.2026): wie 8 mm, gleiche Menge, keine Altzeilen dicht_stk/dicht",
    dk(mit("abgedichtet")).join() === `dicht_einschiebling:${stoss}`
    && JSON.stringify(BOM.semblaBomItems(mit("abgedichtet"))) === JSON.stringify(BOM.semblaBomItems(mit("einschiebling_8"))));
  ok("unbekannter Wert: keine Dichtungszeile (strikt)", dk(mit("Vlies")).length === 0);
}

// --- 3) storage ------------------------------------------------------------------
ok("storage: kanonische Werte keine/Einschiebling 8 mm/Vlies-Einschiebling, Altwert nicht mehr darunter",
  store.ABDICHTUNGEN.join() === "nicht_abgedichtet,einschiebling_8,vlies"
  && store.ABDICHTUNG_WAEHLBAR.join() === "nicht_abgedichtet,einschiebling_8,vlies"
  && store.ABDICHTUNG_ALT === "abgedichtet");
ok("storage: Altwert liest sich als einschiebling_8 (Felix 21.12.2026)",
  store.normAbdichtung("abgedichtet") === "einschiebling_8" && store.normAbdichtung("x") === "nicht_abgedichtet"
  && store.normAbdichtung(undefined) === "nicht_abgedichtet");
ok("storage: istAbgedichtet fuer Varianten und Altwert",
  store.istAbgedichtet("vlies") && store.istAbgedichtet("einschiebling_8") && store.istAbgedichtet("abgedichtet")
  && !store.istAbgedichtet("nicht_abgedichtet") && !store.istAbgedichtet(null));
ok("storage: Klartexte je Wert (Auswahl keine / Einschiebling 8 mm / Vlies-Einschiebling)", store.ABDICHTUNG_TEXT.einschiebling_8 === "Einschiebling 8 mm"
  && store.ABDICHTUNG_TEXT.vlies === "Vlies-Einschiebling" && store.ABDICHTUNG_TEXT.nicht_abgedichtet === "keine"
  && store.ABDICHTUNG_NAME.einschiebling_8 === "Stoßfugenabdichtung Einschiebling 8 mm"
  && store.ABDICHTUNG_NAME.vlies === "Stoßfugenabdichtung Vlies-Einschiebling");

// --- 4) Katalog v7 ---------------------------------------------------------------
{
  const lies = (f) => readFileSync(new URL(`../../docs/vorlagen/${f}`, import.meta.url), "utf8");
  const v6 = KAT.parseKatalog(lies("SEMBLA_Standardkatalog-v6.json"));
  const v7 = KAT.parseKatalog(lies("SEMBLA_Standardkatalog-v7.json"));
  const man = KAT.parseVorlagenManifest(lies("kataloge.json"));
  ok("v7 ist gueltig (echter Parser/Validator)",
    KAT.validiereKatalog(v7).length === 0 && v7.produkte.every((p) => KAT.validiereProdukt(p).length === 0));
  // Seit T10/v8 (Spannstueck, Halterung Seitenverkleidung) und Runde 3/v9 (Abdeckblech) ist v9
  // aktuell; v8…v1 bleiben im Manifest.
  ok("v14 ist aktuell (Kimmsteine, Felix 16.12.), v13…v1 bleiben im Manifest",
    man.aktuell === "./vorlagen/SEMBLA_Standardkatalog-v14.json" && KAT.VORLAGE_KATALOG_PFAD === man.aktuell
    && man.fassungen.map((f) => f.version).join() === "v14,v13,v12,v11,v10,v9,v8,v7,v6,v5,v4,v3,v2,v1");
  const ids7 = new Set(v7.produkte.map((p) => p.id));
  ok("v7 ersetzt Dichtstreifen 20 cm, Rollenware und Gipsfaserstreifen",
    !ids7.has("verbrauch-dichtstreifen-200") && !ids7.has("verbrauch-dichtstreifen-rolle")
    && !ids7.has("verbrauch-gipsfaserstreifen-200"));
  const vb = KAT.produktrollenVorschlag(v7);
  ok("v7 belegt die neuen Rollen vor (Einschiebling, Vlies, Winkel, Schraube)",
    vb.dicht_einschiebling.join() === "verbrauch-stossfugendichtung-einschiebling-8"
    && vb.dicht_vlies.join() === "verbrauch-stossfugendichtung-vlies"
    && vb.sa_winkel.join() === "sa-winkel" && vb.sa_schraube.join() === "sa-betonschraube-6x30");
  ok("v7 Winkel: Masse ausdruecklich vorlaeufig; Schraube Betonschraube 6×30; Preise als offen benannt",
    /vorläufig/.test(KAT.produkt(v7, "sa-winkel").bezeichnung) && /vorläufig/.test(KAT.produkt(v7, "sa-winkel").hinweis)
    && /Betonschraube 6×30/.test(KAT.produkt(v7, "sa-betonschraube-6x30").bezeichnung)
    && ["sa-winkel", "sa-betonschraube-6x30", "verbrauch-stossfugendichtung-vlies",
      "verbrauch-stossfugendichtung-einschiebling-8"].every((id) => KAT.produkt(v7, id).preis === 0
        && /Preis|KEIN Preis/.test(KAT.produkt(v7, id).hinweis)));
  ok("v7 sonst gleich v6 (gleiche Produkte ausser den ersetzten/neuen, gleiche Baugruppen)",
    JSON.stringify(v7.sets) === JSON.stringify(v6.sets)
    && v6.produkte.filter((p) => !/dichtstreifen|gipsfaser/.test(p.id))
      .every((p) => JSON.stringify(KAT.produkt(v7, p.id)) === JSON.stringify(p)));
  ok("Altbestandsrollen dicht_stk/dicht zaehlen in v7 nicht als fehlende Vorbelegung",
    !KAT.rollenOhneVorschlag(v7).some((r) => r === "dicht_stk" || r === "dicht"));
  const r = (id) => KAT.rolle(id);
  ok("rolleFuerAbdichtung: Variante nur zur Wahl, Altbestand nur am Altwert, sonst immer",
    KAT.rolleFuerAbdichtung(r("dicht_vlies"), "vlies") && !KAT.rolleFuerAbdichtung(r("dicht_vlies"), "einschiebling_8")
    && KAT.rolleFuerAbdichtung(r("dicht_einschiebling"), "einschiebling_8")
    && !KAT.rolleFuerAbdichtung(r("dicht_stk"), "nicht_abgedichtet") && KAT.rolleFuerAbdichtung(r("dicht_stk"), "abgedichtet")
    && KAT.rolleFuerAbdichtung(r("sa_winkel"), "nicht_abgedichtet"));
  // Preisaufloesung ueber die Rolle: die Positionen loesen gegen v7 eindeutig auf
  const res = KAT.loesePreis({ key: "sa_schraube", unit: "Stk", menge: 4 },
    { sa_schraube: ["sa-betonschraube-6x30"] }, v7, {});
  ok("Preisaufloesung: Schraube Seitenanschluss loest gegen v7 auf",
    res && (res.produkt ? res.produkt.id : res.produktId || "") === "sa-betonschraube-6x30");
}

// --- 5) Darstellung ----------------------------------------------------------------
{
  const w = wand(3000, 2600, { links: "brandschutz", rechts: "brandschutz" });
  const z = Z.zeichnungSvg(w, {});
  const poly = (z.inner.match(/<polyline class="sa"[^>]*>/g) || []);
  ok("Modul 7: je Winkel ein L-Symbol in der Gruppe „sas“", /<g class="sas">/.test(z.inner) && poly.length === 4
    && poly.filter((p) => /data-seite="links"/.test(p)).length === 2);
  ok("Modul 7: Legende nennt den Winkel nur, wenn einer gezeichnet ist",
    /Winkel Seitenanschluss/.test(Z.legendeHtml(w)) && !/Winkel Seitenanschluss/.test(Z.legendeHtml(wand(3000, 2600, null))));
  ok("Modul 7: ohne Brandschutzfuge keine Gruppe (Blatt unveraendert)",
    !/class="sas"/.test(Z.zeichnungSvg(wand(3000, 2600, { links: "stoss" }), {}).inner));
  ok("Modul 7: Stuecklistenzeilen des Blattes fuehren Winkel und Schrauben",
    Z.bomZeilen(w).some((r) => r.label === "Winkel Seitenanschluss" && r.menge === "4×")
    && Z.bomZeilen(w).some((r) => /^Schraube Seitenanschluss/.test(r.label) && r.menge === "8×"));
  // Symbolgeometrie: senkrechter Schenkel aussen vor der Stirnseite, waagrechter in die Wand
  const s = M.seitenanschlussSvg(100, 50, -1, 1);
  const pts = /points="([^"]+)"/.exec(s)[1].split(" ").map((p) => p.split(",").map(Number));
  ok("Symbol: L mit senkrechtem Schenkel ausserhalb (x < Stirnseite) und waagrechtem in der Fuge nach innen",
    pts.length === 3 && pts[0][0] === pts[1][0] && pts[1][0] < 100 && pts[0][1] < 50 && pts[1][1] === 50
    && pts[2][1] === 50 && pts[2][0] > 100);
  ok("Kennfarbe des Winkels ist registriert (Abstandspruefung der Stangenfarben)",
    M.belegteKennfarben().includes(M.SEITENANSCHLUSS.farbe));

  const seite = PL.wandmontageplanSeite(w, { name: "Wand_EG-1", kopf: {} });
  // K2 (Felix 13.12.2026): im Wandmontageplan nicht gezeichnet, nur in der Stueckliste (eine Zeile)
  ok("Wandmontageplan neu: Winkel nicht gezeichnet, nur als Stuecklistenzeile",
    !/pl-seitenanschluss/.test(seite.inhalt)
    && (seite.inhalt.match(/>Winkel Seitenanschluss</g) || []).length === 1);
  const ohne = PL.wandmontageplanSeite(wand(3000, 2600, null), { name: "Wand_EG-2", kopf: {} });
  ok("Wandmontageplan neu: ohne Brandschutzfuge weder Symbol noch Legendeneintrag",
    !/pl-seitenanschluss/.test(ohne.inhalt) && !/>Winkel Seitenanschluss</.test(ohne.inhalt));
  const v = PDF.blattPdfInhalt(seite);
  ok("Wandmontageplan neu: Blatt mit Winkeln ist als Vektor-PDF darstellbar",
    v && v.inhalt && !v.nicht_darstellbar.length);
}

// --- Ausgabe ----------------------------------------------------------------------
let bad = 0;
for (const [n, c] of checks) { if (!c) bad++; console.log(`${c ? "  ok " : "FAIL "} ${n}`); }
console.log(`\n${checks.length - bad}/${checks.length} ok`);
if (bad) process.exit(1);
