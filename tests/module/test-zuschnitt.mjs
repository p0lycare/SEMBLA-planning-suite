// Regressionstests der Zuschnitt-/Kombinationsregeln [Z-1] … [Z-5] (Issue #35).
//
// Geprueft wird die KANONISCHE Kette: kombiniereLaengen (Core) -> Segment-Stueckliste ->
// BOM-Positionen je Standardlaenge -> Preisauflösung je Position -> Montage-Kopplungshoehen,
// dazu die Latten-Seite (Fertigmaß aus Geometrie, Ausgangsprodukt aus dem Katalog).
//
// Leitfall aus dem Live-Feedback zu #35: eine Strecke von 170 cm bei gewaehlten Standardgroessen
// 100 cm und 50 cm ergibt 100 + 50 + 20, wobei die 20 cm ein gekennzeichneter Sonderzuschnitt
// aus dem kleinsten geeigneten Ausgangsprodukt (50 cm) sind.
import { readFileSync } from "node:fs";
import {
  buildWall, Opening, kombiniereLaengen, kombiniereSegment, quelleFuerMass, normLaengen,
  MIN_FERTIGMASS_MM, kombiniereStangenschema, STANGE_UNGESCHNITTEN_TOLERANZ_MM,
} from "../../docs/shared/sembla-core.js";
import { semblaBom, semblaBomItems } from "../../docs/shared/sembla-bom.js";
import { berechneAufbau } from "../../docs/shared/sembla-aufbau.js";
import { montageEreignisse, stangenStuecke, stangenEnden } from "../../docs/shared/sembla-montage.js";
import { stuecklistePositionen, stuecklisteSumme, zuschnittCsv } from "../../docs/shared/sembla-export.js";
import { produktSpezifikation, rollenStatus, preisKontext, parseKatalog } from "../../docs/shared/sembla-katalog.js";

let pass = 0, fail = 0;
const ok = (n, c) => { if (c) pass++; else { fail++; console.log("FAIL  " + n); } };
const kurz = (st) => st.stuecke.map(s => s.len_mm + (s.art === "sonder" ? "S/" + s.quelle_mm : "")).join("+");

// ---------------------------------------------------------------- [Z-2] Kombination
console.log("[Z-2] Kombination der ausgewaehlten Standardgroessen:");
{
  const r = kombiniereLaengen(1700, [1000, 500]);
  ok("Originalfall 170 cm aus 100/50 -> 100+50+20", kurz(r) === "1000+500+200S/500");
  ok("Originalfall: kein Konflikt", r.konflikt === null);
  ok("Originalfall: Summe = Bedarf", r.stuecke.reduce((a, s) => a + s.len_mm, 0) === 1700);
  ok("Originalfall: genau ein Sonderzuschnitt", r.stuecke.filter(s => s.art === "sonder").length === 1);
  ok("Originalfall: Reihenfolge groesste zuerst",
    r.stuecke[0].len_mm === 1000 && r.stuecke[1].len_mm === 500);
}
{
  // Reihenfolge der Eingabe darf das Ergebnis nicht beeinflussen (Determinismus).
  const a = kurz(kombiniereLaengen(1700, [500, 1000])), b = kurz(kombiniereLaengen(1700, [1000, 500, 1000]));
  ok("Determinismus: Eingabereihenfolge/Doppelte ohne Wirkung", a === "1000+500+200S/500" && b === a);
}
{
  const r = kombiniereLaengen(3000, [1000]);
  ok("exakt teilbar -> nur Standardstuecke", kurz(r) === "1000+1000+1000" && r.konflikt === null);
}
{
  // 600 mm aus {1000, 500}: jede Kombination laesst 100 mm uebrig (600 = 500 + 100). Es gibt
  // keine regelkonforme Loesung -> die Groessenpraeferenz bleibt und der Konflikt wird GEMELDET
  // (nie still ein 100-mm-Stueck als waere es einbaubar).
  const r = kombiniereLaengen(600, [1000, 500]);
  ok("unloesbarer Rest wird gemeldet statt still ausgegeben",
    r.konflikt === "mindestmass" && kurz(r) === "500+100S/500");
  ok("Bedarf bleibt vollstaendig gedeckt", r.stuecke.reduce((a, s) => a + s.len_mm, 0) === 600);
}
{
  const r = kombiniereLaengen(400, [1000]);
  ok("Bedarf kleiner als kleinste Groesse -> ein Sonderzuschnitt", kurz(r) === "400S/1000");
  ok("Sonderzuschnitt kennt sein Ausgangsprodukt", r.stuecke[0].quelle_mm === 1000);
}
ok("ohne Standardlaenge: Konflikt statt erfundener Laenge",
  kombiniereLaengen(1700, []).konflikt === "keine_standardlaenge" && kombiniereLaengen(1700, []).stuecke.length === 0);

// ---------------------------------------------------------------- [Z-5] Mindest-Fertigmaß
console.log("[Z-5] Mindest-Fertigmaß 200 mm:");
{
  const r = kombiniereLaengen(1200, [1100]);
  ok("nur EINE Standardlaenge: 100-mm-Reststueck bleibt, wird aber gemeldet",
    kurz(r) === "1100+100S/1100" && r.konflikt === "mindestmass");
  const alt = kombiniereLaengen(1200, [1100, 500]);
  ok("weitere Standardlaenge loest den Konflikt regelbasiert",
    alt.konflikt === null && alt.stuecke.every(s => s.len_mm >= MIN_FERTIGMASS_MM));
  ok("Umplanung bleibt vollstaendig (Summe = Bedarf)",
    alt.stuecke.reduce((a, s) => a + s.len_mm, 0) === 1200);
  ok("Umplanung nutzt weiter echte Standardgroessen zuerst", alt.stuecke[0].art === "standard");
}
ok("quelleFuerMass = kleinstes geeignetes Ausgangsprodukt",
  quelleFuerMass(400, [1000, 500, 300]) === 500 && quelleFuerMass(1500, [1000, 500]) === null);
ok("normLaengen: dedupliziert und absteigend",
  JSON.stringify(normLaengen([500, 1000, 500, 0, -3])) === "[1000,500]");

// ---------------------------------------------------------------- [Z-3] Core-Segmente
console.log("[Z-3] Segment-Stueckliste im Wandelement:");
{
  const w = buildWall("kombi", 1000, 3400, [], null, { rod_lengths_mm: [1000, 500] });
  const sg = w.tension_columns[0].segments[0];
  ok("Wandelement fuehrt den Laengensatz mit", JSON.stringify(w.prestress.rod_lengths_mm) === "[1000,500]");
  ok("rod_mm = groesste gewaehlte Standardlaenge", w.rod_mm === 1000);
  ok("Segment 3,40 m -> 1000+1000+1000+400S", kurz({ stuecke: sg.stuecke }) === "1000+1000+1000+400S/500");
  ok("Stueckzahl = Laenge der Stueckliste", sg.gewindestangen === sg.stuecke.length);
  ok("Kopplungen = Stuecke − 1", sg.verbindungsmuttern === sg.stuecke.length - 1);
  ok("Stuecke ergeben genau die Segmenthoehe",
    sg.stuecke.reduce((a, s) => a + s.len_mm, 0) === sg.z1_mm - sg.z0_mm);
  ok("Verschnitt = Ausgangsprodukte − Bedarf",
    sg.verschnitt_mm === sg.stuecke.reduce((a, s) => a + s.quelle_mm, 0) - (sg.z1_mm - sg.z0_mm));
  // [Z-6]: Diese Wand waehlt kein Reststueck. Die Zerlegung bleibt bit-genau wie zuvor, der
  // offene obere Abschluss wird aber sichtbar gemeldet — statt still eine Laenge zu erfinden.
  ok("ohne Reststueck: Zerlegung unveraendert, oberer Abschluss gemeldet",
    w.validation.zuschnitt_konflikte.length === w.tension_columns.length
    && w.validation.zuschnitt_konflikte.every(k => k.grund === "kein_reststueck"));
  ok("ohne Reststueck: weiterhin baubar (Meldung, kein Ausschluss)", w.validation.buildable === true);
}
{
  // Rueckwaertskompatibilitaet: ein einelementiger Satz muss bit-genau das Altergebnis liefern.
  for (const h of [2000, 2200, 2400, 2600, 3000]) {
    const alt = buildWall("alt", 1000, h, []), neu = buildWall("neu", 1000, h, [], null, { rod_mm: 1100 });
    const sa = alt.tension_columns[0].segments[0], sn = neu.tension_columns[0].segments[0];
    const st = Math.ceil(h / 1100);
    ok(`Fallback h=${h}: Stangen/letzte/Verschnitt wie bisher`,
      sa.gewindestangen === st && sa.letzte_stange_mm === h - (st - 1) * 1100
      && sa.verschnitt_mm === st * 1100 - h && sn.gewindestangen === st);
  }
}
{
  const w = buildWall("konflikt", 1000, 1200, []);
  ok("[Z-5] Konflikt landet sichtbar in validation", w.validation.zuschnitt_konflikte.length > 0
    && w.validation.zuschnitt_konflikte[0].grund === "mindestmass");
  ok("[Z-5] Konflikt ist kein Baubarkeitsausschluss", w.validation.buildable === true);
  ok("[Z-5] Konflikt nennt das betroffene Fertigmaß", w.validation.zuschnitt_konflikte[0].fertigmass_mm === 100);
}

// ---------------------------------------------------------------- BOM + Preise je Groesse
console.log("BOM-Positionen und Preisauflösung je Standardgroesse ([Z-4]/[P-14]):");
const KAT = {
  format: "SEMBLA-Bauteilkatalog", version: 1, name: "Zuschnitt-Testkatalog",
  produkte: [
    { id: "rod-1000", kategorie: "gewindestange", bezeichnung: "Gewindestange M10 1000 mm", einheit: "Stk", preis: 3.5, gewinde: "M10", laenge_mm: 1000 },
    { id: "rod-600", kategorie: "gewindestange", bezeichnung: "Gewindestange M10 600 mm", einheit: "Stk", preis: 2.4, gewinde: "M10", laenge_mm: 600 },
    { id: "rod-500", kategorie: "gewindestange", bezeichnung: "Gewindestange M10 500 mm", einheit: "Stk", preis: 2.0, gewinde: "M10", laenge_mm: 500 },
    { id: "latte-1000", kategorie: "latte", bezeichnung: "Latte 40×60, 1,0 m", einheit: "Stk", preis: 2.4, breite_mm: 40, dicke_mm: 60, laenge_mm: 1000 },
    { id: "latte-500", kategorie: "latte", bezeichnung: "Latte 40×60, 0,5 m", einheit: "Stk", preis: 1.3, breite_mm: 40, dicke_mm: 60, laenge_mm: 500 },
  ],
};
const EING = {
  planung: { produkte: { quelle: null, rollen: { rod_std: ["rod-1000", "rod-600"] } } },
  aufbau: {
    seite: "vorne", panel: { b_cm: 62.5, h_cm: 150, off_x_cm: 0, off_y_cm: 0 },
    achsen: { max_x_cm: 62.5, max_y_cm: 75, ohang_cm: 12.5 },
    verbinder: { typ: "FA-1", Rk: 0.5, gM: 2.0, wk: 0.8, gQ: 1.5 },
    latten: { breite_cm: 4, stange_cm: 150 },
    feld_cm: null,
    produkte: { quelle: null, rollen: { latte: ["latte-1000", "latte-500"] } },
  },
  kosten: { waehrung: "EUR" }, projekt: {},
};
{
  // 2,60 m aus {100 cm, 60 cm} -> 100 + 100 + 60: BEIDE Standardgroessen sind im Einbau und
  // muessen daher beide bepreist werden (genau das war mit einer Aggregatposition unmoeglich).
  const w = buildWall("bom", 1000, 2600, [], null, { rod_lengths_mm: [1000, 600] });
  const b = semblaBom(w), items = semblaBomItems(w);
  // T10: die Stangen stehen als Baugruppen je Typ (`gs_*`); bepreist wird ueber die Rolle der Stange.
  const std = items.filter(i => i.rolle === "rod_std"), so = items.filter(i => i.rolle === "rod_sonder");
  ok("je Standardlaenge (mindestens) eine Position, nur verwendete Laengen",
    new Set(std.map(i => i.mass_mm)).size === b.stangenStd.length && b.stangenStd.length === 2);
  ok("Standardpositionen tragen ihr Maß", std.every(i => +i.mass_mm > 0));
  ok("Einbaumenge unveraendert (Summe = Core)",
    std.concat(so).reduce((a, i) => a + i.menge, 0) === w.bom.gewindestangen);

  const rs = stuecklistePositionen(w, EING, KAT);
  const rstd = rs.filter(r => /^gs_/.test(r.key) && r.art !== "sonder");
  ok("beide Standardlaengen sind eindeutig bepreist",
    new Set(rstd.map(r => r.fertigmass_mm)).size === 2 && rstd.every(r => r.status === "ok" && r.ep != null));
  ok("Preis je Position stammt aus dem passenden Produkt",
    rstd.find(r => /1\.000 mm/.test(r.label)).produktId === "rod-1000"
    && rstd.find(r => /600 mm/.test(r.label)).produktId === "rod-600");
  ok("keine Null-/Ersatzpreise", rs.every(r => r.ep === null || r.ep > 0));
  const s = stuecklisteSumme(rs);
  ok("Summe zaehlt bepreiste Positionen aus", s.bepreist > 0 && s.bepreisbar >= s.bepreist);
}
{
  // 3,40 m aus {100 cm, 60 cm} -> 3×100 + 40 cm Sonderzuschnitt aus der 60er.
  const w = buildWall("sonder", 1000, 3400, [], null, { rod_lengths_mm: [1000, 600] });
  const so = semblaBomItems(w).filter(i => i.rolle === "rod_sonder");
  // [P-18]: Fertigmaß ist das maßgebende Maß der Position, es gibt kein Ausgangsprodukt mehr.
  ok("Sonderposition traegt ihr FERTIGMASS", so.every(i => i.mass_mm === 400));
  ok("Sonder-Bezeichnung nennt nur das Fertigmaß", /400 mm/.test(so[0].label) && !/\(aus /.test(so[0].label));
  const rs = stuecklistePositionen(w, EING, KAT);
  ok("Sonderzuschnitt wird nicht bepreist (Beschaffung, [P-18])",
    rs.filter(r => /^gs_/.test(r.key) && r.art === "sonder").every(r =>
      r.status === "beschaffung" && r.ep === null && r.bepreisbar === false));
}
{
  // Fehlt das Ausgangsprodukt fuer eine Groesse, bleibt genau DIESE Position unbepreist —
  // sichtbar begruendet, ohne Nullpreis und ohne Mengenaenderung ([P-14]).
  const w = buildWall("teilbepreist", 1000, 2600, [], null, { rod_lengths_mm: [1000, 600] });
  const eng = JSON.parse(JSON.stringify(EING));
  eng.planung.produkte.rollen.rod_std = ["rod-1000"];
  const rs = stuecklistePositionen(w, eng, KAT);
  const off = rs.filter(r => /^gs_/.test(r.key) && r.art !== "sonder" && r.gp == null);
  ok("nur die unauflösbare Groesse bleibt ohne Preis", off.length === 1 && /600 mm/.test(off[0].label));
  ok("Grund wird benannt", off[0].status === "mass_abweichend" && off[0].statusText.length > 0);
  ok("Menge bleibt unveraendert", off[0].menge > 0);
  ok("Summe ist als unvollstaendig erkennbar", stuecklisteSumme(rs).vollstaendig === false);
}

// ---------------------------------------------------------------- [Z-1] Rollenstatus
console.log("[Z-1]/[Z-2] Auswahlstatus an der waehlenden Oberflaeche:");
{
  const w = buildWall("status", 1000, 2600, [], null, { rod_lengths_mm: [1000, 600] });
  const ktx = preisKontext(w, EING, KAT);
  ok("zwei verschiedene Standardlaengen -> kombiniert (keine Mehrdeutigkeit)",
    rollenStatus("rod_std", EING, KAT, ktx).status === "kombiniert");
  ok("kombiniert nennt die Groessen",
    JSON.stringify(rollenStatus("rod_std", EING, KAT, ktx).laengen_mm) === "[1000,600]");
  const dop = JSON.parse(JSON.stringify(KAT));
  dop.produkte.push({ id: "rod-1000b", kategorie: "gewindestange", bezeichnung: "Gewindestange M10 1000 mm (Zweitlieferant)", einheit: "Stk", preis: 3.9, gewinde: "M10", laenge_mm: 1000 });
  const e2 = JSON.parse(JSON.stringify(EING));
  e2.planung.produkte.rollen.rod_std = ["rod-1000", "rod-1000b"];
  const st2 = rollenStatus("rod_std", e2, dop, ktx);
  ok("gleiches Maß zweifach bleibt mehrdeutig (kein erstes Produkt)",
    st2.status === "mehrdeutig" && st2.produkt === null);
  ok("preisKontext bevorzugt den Katalog vor dem Altwert", ktx.rod_mm === 1000 && ktx.stange_mm === 1000);
  const spec = produktSpezifikation(EING, KAT);
  ok("Spezifikation liefert den Laengensatz absteigend",
    JSON.stringify(spec.rod.laengen_mm) === "[1000,600]" && JSON.stringify(spec.latte.laengen_mm) === "[1000,500]");
  ok("eindeutiger Lattenquerschnitt wird uebernommen", spec.latte.breite_mm === 40 && spec.latte.dicke_mm === 60);
  ok("ohne Auswahl bleibt die Quelle Fallback",
    produktSpezifikation({}, KAT).rod.quelle === "fallback");
}
{
  // Widersprüchliche Produktspezifikation wird gemeldet, nicht geraten.
  const k = JSON.parse(JSON.stringify(KAT));
  k.produkte.push({ id: "latte-breit", kategorie: "latte", bezeichnung: "Latte 60×60, 1,0 m", einheit: "Stk", preis: 3.1, breite_mm: 60, dicke_mm: 60, laenge_mm: 1000 });
  const e = JSON.parse(JSON.stringify(EING));
  e.aufbau.produkte.rollen.latte = ["latte-1000", "latte-breit"];
  const spec = produktSpezifikation(e, k);
  ok("zwei Querschnittsbreiten -> Konflikt gemeldet",
    spec.konflikte.some(x => x.feld === "breite_mm") && spec.latte.breite_mm === null);
}

// ---------------------------------------------------------------- [Z-4] Latten
console.log("[Z-4] Latten: Fertigmaß aus Geometrie, Ausgangsprodukt aus dem Katalog:");
{
  const w = buildWall("latten", 2000, 2600, [new Opening(5, 11, 0, 10, "tuer")]);
  const spec = produktSpezifikation(EING, KAT).latte;
  const A = berechneAufbau(w, EING.aufbau, spec);
  const stuecke = A.batt.axes.flatMap(a => a.segments);
  ok("Katalog ist die Laengenquelle", A.lattenQuelle === "katalog"
    && JSON.stringify(A.lattenLaengenCm) === "[100,50]");
  ok("Querschnitt kommt aus dem Produkt", A.lattenBreiteCm === 4);
  ok("jedes Stueck kennt sein Ausgangsprodukt", stuecke.length > 0 && stuecke.every(s => s.quelle_cm != null));
  ok("Ausgangsprodukt ist die kleinste geeignete Groesse",
    stuecke.every(s => s.quelle_cm >= s.len_cm - 1e-6 && (s.quelle_cm === 50 ? s.len_cm > 0 : true)));
  ok("Stueck > 50 cm wird aus der 100er geschnitten",
    stuecke.filter(s => s.len_cm > 50).every(s => s.quelle_cm === 100));
  ok("Sonderzuschnitt ist gekennzeichnet",
    stuecke.every(s => s.art === (Math.abs(s.quelle_cm - s.len_cm) < 1e-6 ? "standard" : "sonder")));
  ok("Obergrenze = groesste gewaehlte Standardlaenge", stuecke.every(s => s.len_cm <= 100 + 1e-6));
  const su = A.batt.summary;
  ok("Summary: Standard + Sonder = Stuecke", su.standard_stuecke + su.sonder_stuecke === su.latten_stuecke);
  ok("Summary: je Ausgangsprodukt eine Gruppe (keine Reststueck-Wiederverwendung)",
    su.ausgang.reduce((a, g) => a + g.anzahl, 0) === su.latten_stuecke);
  ok("keine Bestellmengen-/Verschnittoptimierung mehr im Ergebnis",
    su.latten_15m_bedarf === undefined && su.verschnitt_m === undefined && A.batt.cutting === undefined);
  ok("jedes Stueck hat ein geeignetes Ausgangsprodukt", su.ohne_quelle.length === 0);

  // 40-cm-Beispiel aus #19: Fertigmaß 40 cm entsteht als Zuschnitt, nie als ganze Stange.
  const vierzig = kombiniereLaengen(400, [1000, 500]);
  ok("#19-Beispiel: 40 cm = Sonderzuschnitt aus 50 cm", kurz(vierzig) === "400S/500");

  const csv = zuschnittCsv(w, EING, KAT);
  ok("Zuschnitt-CSV nennt Ausgangsprodukt und Art",
    /ausgangsprodukt_cm;art/.test(csv) && /(Standard|Sonderzuschnitt)/.test(csv));

  // Ohne Produktauswahl bleibt der Altwert wirksam (rueckwaertskompatibel).
  const A2 = berechneAufbau(w, EING.aufbau, null);
  ok("ohne Auswahl: Fallback aus latten.stange_cm", A2.lattenQuelle === "fallback"
    && JSON.stringify(A2.lattenLaengenCm) === "[150]");
}

// ---------------------------------------------------------------- [Z-3] Montage
console.log("[Z-3] Montage koppelt aus derselben Stueckableitung:");
{
  const w = buildWall("montage", 1000, 3400, [], null, { rod_lengths_mm: [1000, 500] });
  const ev = montageEreignisse(w);
  const sg = w.tension_columns[0].segments[0];
  const k0 = w.tension_columns[0].k;
  const kopp = ev.filter(e => e.art === "kopplung" && e.straenge.some(s => s.k === k0))
    .map(e => e.z_mm).sort((a, b) => a - b);
  const erwartet = []; let z = sg.z0_mm;
  for (const s of sg.stuecke.slice(0, -1)) { z += s.len_mm; erwartet.push(z); }
  ok("Kopplungshoehen = Kumulativsummen der Stuecke", JSON.stringify(kopp) === JSON.stringify(erwartet));
  ok("keine pauschale Stangenhoehe mehr (ungleiche Abstaende moeglich)",
    erwartet.length > 1 && erwartet[erwartet.length - 1] - erwartet[erwartet.length - 2] === 1000);
  ok("Kopplungszahl = Stuecke − 1", kopp.length === sg.stuecke.length - 1);
}

// ------------------------------------------------------- [Z-6] Reststueck oberer Abschluss
// Die Waende werden im Innenraum montiert: unter der Decke laesst sich keine lange Stange mehr
// einfaedeln. Jeder Strang, der an der WANDOBERKANTE endet, schliesst deshalb mit dem eigens
// gewaehlten Reststueck ab; es ragt um den konfigurierbaren Ueberstand darueber hinaus.
console.log("\n[Z-6] Reststueck am oberen Wandabschluss:");
{
  const PS = { rod_lengths_mm: [1000, 500], rod_rest_mm: 100, rod_overhang_mm: 10 };

  // -- reine Kombinationsregel (Paritaetsvertrag mit dem Python-Orakel)
  const a = kombiniereSegment(1700, [1000, 500], true, 100, 10);
  ok("Bedarf = h + Ueberstand", a.bedarf_mm === 1710);
  ok("oberstes Stueck ist das Reststueck", a.stuecke[a.stuecke.length - 1].art === "rest"
    && a.stuecke[a.stuecke.length - 1].len_mm === 100);
  // [Z-9] feste Folge: groesste Standardlaenge so oft wie noetig (hier einmal), darueber EIN
  // variables Stueck (610 mm aus 1000) — vorher entstand nach [Z-2] ein 110-mm-Kurzstueck.
  ok("darunter feste Folge [Z-9]: groesste Standardlaenge, dann genau ein variables Stueck",
    kurz(a) === "1000+610S/1000+100" && a.konflikt === null && a.schema === "fest");
  ok("Summe der Stuecke = h + Ueberstand",
    a.stuecke.reduce((s, x) => s + x.len_mm, 0) === 1710);
  ok("genau EIN Sonderzuschnitt", a.stuecke.filter(s => s.art === "sonder").length === 1);

  // -- Segmente OHNE Oberkantenbezug bleiben unveraendert ([Z-2])
  const b = kombiniereSegment(1700, [1000, 500], false, 100, 10);
  ok("ohne Oberkantenbezug: kein Reststueck, kein Ueberstand",
    b.bedarf_mm === 1700 && kurz(b) === "1000+500+200S/500"
    && !b.stuecke.some(s => s.art === "rest"));
  ok("ohne Oberkantenbezug bit-genau wie kombiniereLaengen",
    JSON.stringify(b.stuecke) === JSON.stringify(kombiniereLaengen(1700, [1000, 500]).stuecke));

  // -- fehlendes/unpassendes Reststueck wird gemeldet, nie still ersetzt
  const c = kombiniereSegment(1700, [1000, 500], true, 0, 10);
  ok("kein Reststueck gewaehlt -> sichtbarer Konflikt", c.konflikt === "kein_reststueck");
  ok("kein Reststueck gewaehlt -> keine erfundene Laenge, Zerlegung wie bisher",
    !c.stuecke.some(s => s.art === "rest") && c.bedarf_mm === 1700);
  const d = kombiniereSegment(150, [1000], true, 400, 10);
  ok("Reststueck laenger als das Segment -> gemeldet statt gekuerzt",
    d.konflikt === "reststueck_zu_lang" && d.stuecke.length === 0);
  const e = kombiniereSegment(90, [1000], true, 100, 10);
  ok("Segment genau so hoch wie das Reststueck -> nur das Reststueck",
    e.stuecke.length === 1 && e.stuecke[0].art === "rest" && e.konflikt === null);

  // -- Wirkung im echten Wandelement: nur Straenge an der Oberkante
  const w = buildWall("rest", 1000, 2000, [], null, PS);
  for (const col of w.tension_columns) {
    const sg = col.segments[col.segments.length - 1];
    ok(`Strang k=${col.k}: oberstes Stueck ist das Reststueck`,
      sg.stuecke[sg.stuecke.length - 1].art === "rest");
    ok(`Strang k=${col.k}: Stuecke summieren auf h + Ueberstand`,
      sg.stuecke.reduce((s, x) => s + x.len_mm, 0) === sg.z1_mm - sg.z0_mm + 10);
    ok(`Strang k=${col.k}: Ueberstand zaehlt nicht als Verschnitt`, sg.ueberstand_mm === 10);
  }
  ok("kein Zuschnitt-Konflikt bei vollstaendiger Auswahl",
    w.validation.zuschnitt_konflikte.length === 0);
  ok("Reststueck ist KEIN Baubarkeitsausschluss", w.validation.buildable === true);

  // -- Bruestung/Sturz an einer Oeffnung: dort gilt die Regel NICHT
  const wo = buildWall("fenster", 2000, 2600, [new Opening(6, 10, 4, 10, "fenster")], null, PS);
  const unten = wo.tension_columns.flatMap(c => c.segments).filter(s => s.z1_mm < 2600);
  ok("Oeffnungssegmente existieren im Testfall", unten.length > 0);
  ok("Segmente unter der Oeffnung tragen kein Reststueck",
    unten.every(s => !s.stuecke.some(x => x.art === "rest") && s.ueberstand_mm === 0));

  // -- Stueckliste: eigene Position, nicht unter den Standardlaengen versteckt
  const items = semblaBomItems(w);
  const restPos = items.filter(i => i.key === "rod_rest");
  const stdPos = items.filter(i => i.rolle === "rod_std");
  ok("Stueckliste hat eine eigene Reststueck-Position", restPos.length === 1);
  ok("Reststueck-Menge = Zahl der Straenge an der Oberkante",
    restPos[0].menge === w.tension_columns.length);
  ok("Reststueck traegt sein eigenes maßgebendes Maß (Preisauflösung bleibt eindeutig)",
    restPos[0].mass_mm === 100);
  ok("Reststueck steckt NICHT in den Standardlaengen-Positionen",
    stdPos.every(p => p.mass_mm !== 100));
  const bom = semblaBom(w);
  ok("Gesamtzahl Gewindestangen enthaelt die Reststuecke",
    bom.gewindestangen_gesamt === bom.rodStd + bom.rodSonder + bom.rodRest);

  // -- Montage: die Kopplung zum Reststueck ist eine echte Kopplung
  const sg0 = w.tension_columns[0].segments[0];
  const ev = montageEreignisse(w);
  const k0 = w.tension_columns[0].k;
  const kopp = ev.filter(x => x.art === "kopplung" && x.straenge.some(s => s.k === k0));
  ok("Kopplungszahl = Stuecke − 1 (Reststueck eingerechnet)",
    kopp.length === sg0.stuecke.length - 1);
}

// -------------------------------------------- [Z-6] Reststueck-Rolle im Bauteilkatalog
console.log("\n[Z-6] Reststueck als eigene Katalogrolle:");
{
  const KATR = {
    format: "SEMBLA-Bauteilkatalog", version: 1, name: "T",
    produkte: [
      { id: "r1000", kategorie: "gewindestange", bezeichnung: "GS 1000", einheit: "Stk", preis: 3.8, laenge_mm: 1000 },
      { id: "r850", kategorie: "gewindestange", bezeichnung: "GS 850", einheit: "Stk", preis: 3.3, laenge_mm: 850 },
      { id: "r100", kategorie: "gewindestange", bezeichnung: "GS 100 Rest", einheit: "Stk", preis: 0.9, laenge_mm: 100 },
      { id: "r120", kategorie: "gewindestange", bezeichnung: "GS 120 Rest", einheit: "Stk", preis: 1.0, laenge_mm: 120 },
    ],
  };
  const eing = (restIds) => ({ planung: { produkte: { quelle: "katalog",
    rollen: { rod_std: ["r1000", "r850"], rod_rest: restIds } } } });

  const s1 = produktSpezifikation(eing(["r100"]), KATR);
  ok("eindeutig gewaehlt -> rest_mm ist die Produktlaenge", s1.rod.rest_mm === 100);
  ok("Standardlaengen bleiben davon unberuehrt",
    JSON.stringify(s1.rod.laengen_mm) === "[1000,850]");

  const s2 = produktSpezifikation(eing(["r100", "r120"]), KATR);
  ok("mehrere Reststuecke -> rest_mm bleibt offen (keines wird bevorzugt)", s2.rod.rest_mm === null);
  ok("mehrere Reststuecke -> benannter Konflikt",
    s2.konflikte.some(k => k.rolle === "rod_rest"));

  const s3 = produktSpezifikation(eing([]), KATR);
  ok("keine Auswahl -> rest_mm null, kein geratenes Maß", s3.rod.rest_mm === null);

  const st1 = rollenStatus("rod_rest", eing(["r100"]), KATR, {});
  ok("Rollenstatus eindeutig gewaehlt = ok", st1.status === "ok" && st1.produkt.id === "r100");
  const st2 = rollenStatus("rod_rest", eing(["r100", "r120"]), KATR, {});
  ok("Rollenstatus mehrere gewaehlt = mehrdeutig", st2.status === "mehrdeutig" && !st2.produkt);
  const st3 = rollenStatus("rod_rest", eing([]), KATR, {});
  ok("Rollenstatus ohne Auswahl = keine_auswahl", st3.status === "keine_auswahl");

  // Preiskontext fuehrt das Reststueckmaß getrennt von der Standardlaenge.
  const w = buildWall("k", 1000, 2000, [], null, { rod_lengths_mm: [1000, 850], rod_rest_mm: 100 });
  const ktx = preisKontext(w, eing(["r100"]), KATR);
  ok("preisKontext trennt rod_mm und rod_rest_mm", ktx.rod_mm === 1000 && ktx.rod_rest_mm === 100);
}

// ---------------------------------------- [Z-6] Standardkatalog deckt die Rolle ab
console.log("\n[Z-6] Standardkatalog:");
{
  const roh = readFileSync(new URL("../../docs/vorlagen/SEMBLA_Standardkatalog.json", import.meta.url), "utf8");
  const kat = parseKatalog(roh);
  const gs = kat.produkte.filter(p => p.kategorie === "gewindestange");
  ok("Standardkatalog laesst sich unveraendert parsen", kat.produkte.length > 0);
  ok("enthaelt ein Reststueck-Produkt (100 mm)", gs.some(p => +p.laenge_mm === 100));
  ok("enthaelt die Standardlaengen 1000 und 920 mm (#103)",
    gs.some(p => +p.laenge_mm === 1000) && gs.some(p => +p.laenge_mm === 920)
    && !gs.some(p => +p.laenge_mm === 850));
}

// ------------------------------------------ [Z-9] Feste Stangenfolge (Miro R01, 28.10.2026)
// Von unten die groesste gewaehlte Standardlaenge so oft wie noetig, darueber EIN variables
// Stueck, ganz oben das Spannstueck ([Z-6]). [Z-5]/[Z-7] stehen darueber: verletzt die feste
// Folge eine davon, gilt [Z-2] als Rueckfall — sichtbar benannt.
console.log("\n[Z-9] Feste Stangenfolge:");
{
  const L = [1050, 820];
  // Einbaulagen wie im Standardkatalog: Fussoffset 15 (halbe Kopplungsmutter), Spannplatte 10.
  // Dieser Block rechnet OHNE Spannmutterhoehe (Katalogmass fehlt -> bisheriger Bedarf, [P-9]);
  // der Regelfall MIT Mutterhoehe (3,0 m -> 820 ungeschnitten) steht im Block darunter.
  const seg = (h, sperren = null) => kombiniereSegment(h, L, true, 100, 10, sperren, MIN_FERTIGMASS_MM, 15, 10);
  const k3 = (r) => r.stuecke.map(s => s.len_mm + (s.art === "sonder" ? "S/" + s.quelle_mm : s.art === "rest" ? "R" : "")).join("+");

  const w30 = seg(3000);
  ok("3,0 m ohne Mutterhoehe: 1050 + 1050 + variabel (805 aus 820, 15 mm > Toleranz) + Spannstueck 100",
    k3(w30) === "1050+1050+805S/820+100R" && w30.schema === "fest" && w30.konflikt === null);
  const w28 = seg(2800);
  ok("2,8 m: variables Stueck 605 mm aus der 820er Stange (kleinstes geeignetes Ausgangsprodukt)",
    k3(w28) === "1050+1050+605S/820+100R" && w28.schema === "fest");
  const w40 = seg(4000);
  ok("4,0 m: so viele 1050 wie noetig (drei), dann variabel",
    k3(w40) === "1050+1050+1050+755S/820+100R" && w40.schema === "fest");
  const w32 = seg(3200);
  ok("3,2 m: das variable Stueck darf laenger als 820 sein (1005 aus 1050), nie laenger als 1050",
    k3(w32) === "1050+1050+1005S/1050+100R" && w32.schema === "fest");
  const w10 = seg(1000);
  ok("1,0 m: ohne festes Stueck nur das variable (905 aus 1050) — kein Kurzstueck mehr",
    k3(w10) === "905S/1050+100R" && w10.schema === "fest" && w10.konflikt === null);
  // Variables Stueck exakt eine Standardlaenge -> Standardteil, kein Zuschnitt.
  const ex = kombiniereStangenschema(1050 + 820, L);
  ok("variables Stueck exakt 820 -> Standardteil",
    ex.stuecke.map(s => s.len_mm + s.art[0]).join("+") === "1050s+820s" && ex.grund === null);
  ok("jede Stueckfolge summiert auf den Bedarf",
    [w30, w28, w40, w32, w10].every(r => r.stuecke.reduce((a, s) => a + s.len_mm, 0) === r.bedarf_mm));
  ok("hoechstens ein Sonderzuschnitt, und der sitzt direkt unter dem Spannstueck",
    [w30, w28, w40, w32, w10].every(r => r.stuecke.filter(s => s.art === "sonder").length <= 1
      && (r.stuecke.findIndex(s => s.art === "sonder") === -1
        || r.stuecke.findIndex(s => s.art === "sonder") === r.stuecke.length - 2)));

  // -- Rueckfall [Z-5]: RWA-Wand 2,2 m — fuer das variable Stueck bliebe ein Rest unter 200 mm.
  const w22 = seg(2200);
  ok("2,2 m (RWA): feste Folge passt nicht -> Rueckfall [Z-2] mit Grund mindestmass",
    w22.schema === "rueckfall" && w22.schema_grund === "mindestmass");
  ok("2,2 m: Rueckfall-Zerlegung ist die bisherige [Z-2]-Kombination, ohne Zuschnittkonflikt",
    k3(w22) === "1050+820+235S/820+100R" && w22.konflikt === null);
  ok("Rueckfall ist KEIN Zuschnittkonflikt (eigener Kanal)", w22.konflikt === null);

  // -- Rueckfall [Z-7]: Stoss der festen Folge auf einem Zwischenspannpunkt.
  const zp = seg(3000, [1050]);
  ok("Stoss der festen Folge auf Zwischenspannpunkt -> Rueckfall mit Grund stoss_auf_zwischenpunkt",
    zp.schema === "rueckfall" && zp.schema_grund === "stoss_auf_zwischenpunkt");
  ok("Rueckfall [Z-7]: kein Stoss liegt auf der Sperrhoehe",
    (() => { let z = 0; for (const s of zp.stuecke.slice(0, -1)) { z += s.len_mm; if (z === 1050) return false; } return true; })());
  const zpEnde = kombiniereStangenschema(2000, L, MIN_FERTIGMASS_MM, [2000]);
  ok("auch die Kopplung zum Spannstueck ist ein Stoss ([Z-7])", zpEnde.stuecke === null
    && zpEnde.grund === "stoss_auf_zwischenpunkt");

  // -- nicht zustaendig: ohne Oberkantenbezug, ohne Spannstueck, ohne Standardlaenge
  const ohneOk = kombiniereSegment(3000, L, false, 100, 10);
  ok("ohne Oberkantenbezug: kein Schema, bit-genau [Z-2]",
    !("schema" in ohneOk) && JSON.stringify(ohneOk.stuecke) === JSON.stringify(kombiniereLaengen(3000, L).stuecke));
  const ohneRest = kombiniereSegment(2800, L, true, 0, 10);
  ok("ohne Spannstueck: kein Schema, Konflikt kein_reststueck bleibt", !("schema" in ohneRest)
    && ohneRest.konflikt === "kein_reststueck");
  const ohneL = kombiniereSegment(3000, [], true, 100, 10);
  ok("ohne Standardlaenge: kein Schema, Konflikt keine_standardlaenge (nichts erfunden)",
    !("schema" in ohneL) && ohneL.konflikt === "keine_standardlaenge");

  // -- im Wandelement: Segmentfeld, Validierungsliste, Stueckliste, Kopplungsmuttern
  const PSZ = { rod_lengths_mm: L, rod_rest_mm: 100, rod_overhang_mm: 10, rod_fuss_offset_mm: 15,
    rod_kopf_zuschlag_mm: 10, top_connection: "spannplatte" };
  const W30 = buildWall("Z9-30", 3000, 3000, [], null, PSZ);
  ok("Wand 3,0 m: jede Spannachse traegt stangenschema = fest",
    W30.tension_columns.every(c => c.segments.every(s => s.stangenschema === "fest")));
  ok("Wand 3,0 m: keine Rueckfall-Liste in der Validierung",
    !("stangenschema_rueckfall" in W30.validation) && W30.validation.zuschnitt_konflikte.length === 0);
  const items = semblaBomItems(W30), nK = W30.tension_columns.length;
  const menge = (key, mass) => items.filter(i => (/^gs_/.test(i.key) ? i.rolle : i.key) === key && (mass == null || i.mass_mm === mass))
    .reduce((a, i) => a + i.menge, 0);
  ok("Stueckliste 3,0 m: 2 x 1050 je Strang, 1 Sonderzuschnitt, 1 Spannstueck",
    menge("rod_std", 1050) === 2 * nK && menge("rod_sonder") === nK && menge("rod_rest", 100) === nK);
  ok("Stueckliste 3,0 m: Kopplungsmuttern Stoss = 3 je Strang (4 Stuecke − 1), Fuss = 1 je Strang ([P-18])",
    menge("kupplung") === 3 * nK && menge("kupplung_fuss") === nK);
  const W22 = buildWall("Z9-22", 3000, 2200, [], null, PSZ);
  const rf = W22.validation.stangenschema_rueckfall || [];
  ok("Wand 2,2 m: jede Spannachse steht benannt in validation.stangenschema_rueckfall",
    rf.length === W22.tension_columns.length && rf.every(r => r.grund === "mindestmass")
    && rf.every(r => typeof r.k === "number" && r.z0_mm === 0 && r.z1_mm === 2200));
  ok("Wand 2,2 m: Rueckfall ist kein Baubarkeitsausschluss",
    W22.validation.buildable === true && W22.validation.zuschnitt_konflikte.length === 0);
  // Bruestung unter einem Fenster: kein Oberkantenbezug -> kein Schemafeld.
  const WF = buildWall("Z9-F", 2000, 3000, [new Opening(6, 10, 4, 10, "fenster")], null, PSZ);
  const bru = WF.tension_columns.flatMap(c => c.segments).filter(s => s.z1_mm < 3000);
  ok("Bruestung/Sturz ohne Oberkantenbezug tragen kein Schemafeld",
    bru.length > 0 && bru.every(s => !("stangenschema" in s)));
}

// ------------------------------------------ [Z-8]/[Z-9] Fassung 07.12.2026 (Felix Bauroth)
// Ueber der Steinoberkante liegen Spannplatte + Spannmutter + Ueberstand fuer das Spannwerkzeug:
// die Mutterhoehe gehoert in den Bedarf. Eine Standardlaenge, die hoechstens die Toleranz laenger
// ist als das variable Stueck, wird UNGESCHNITTEN verbaut (Mehrueberstand statt Zuschnitt).
// Achsen unter einem Durchbruch bekommen ebenfalls ein Spannstueck. Nachgebaute Waende.
console.log("\n[Z-9] Fassung 07.12.: Mutterhoehe, ungeschnittene Standardlaenge, Durchbruch:");
{
  const L = [1050, 820];
  const seg = (h, sperren = null, mutter = 10) =>
    kombiniereSegment(h, L, true, 100, 10, sperren, MIN_FERTIGMASS_MM, 15, 10, mutter);
  const k3 = (r) => r.stuecke.map(s => s.len_mm + (s.art === "sonder" ? "S/" + s.quelle_mm : s.art === "rest" ? "R" : "")).join("+");
  const PSZ = { rod_lengths_mm: L, rod_rest_mm: 100, rod_overhang_mm: 10, rod_fuss_offset_mm: 15,
    rod_kopf_zuschlag_mm: 10, spannmutter_h_mm: 10, top_connection: "spannplatte" };
  const alle = (w) => w.tension_columns.flatMap(c => c.segments);
  const items = (w) => semblaBomItems(w);
  const menge = (w, key, mass) => items(w).filter(i => (/^gs_/.test(i.key) ? i.rolle : i.key) === key && (mass == null || i.mass_mm === mass))
    .reduce((a, i) => a + i.menge, 0);

  // (a) Standard: Wand 3,0 m -> 1050 + 1050 + 820 + 100, alles Standard bzw. Spannstueck.
  const a = seg(3000);
  ok("(a) 3,0 m: 1050 + 1050 + 820 ungeschnitten + Spannstueck 100 — kein Sonderzuschnitt",
    k3(a) === "1050+1050+820+100R" && a.schema === "fest" && a.konflikt === null
    && a.stuecke.slice(0, 3).every(s => s.art === "standard" && s.quelle_mm === s.len_mm));
  ok("(a) rechnerisch 3015, real eingebaut 3020: Σ Stuecke = bedarf_mm (Mehrueberstand 5 mm)",
    a.bedarf_mm === 3020 && a.stuecke.reduce((x, s) => x + s.len_mm, 0) === 3020);
  const WA = buildWall("Z9-a", 3000, 3000, [], null, PSZ);
  ok("(a) Wandelement: je Segment Ueberstand 35 (Platte 10 + Mutter 10 + 15), Verschnitt 0, Schema fest",
    alle(WA).every(sg => sg.bedarf_mm === 3020 && sg.ueberstand_mm === 35 && sg.verschnitt_mm === 0
      && sg.stangenschema === "fest" && sg.zuschnitt_konflikt === null) && WA.bom.verschnitt_mm === 0);
  const nA = WA.tension_columns.length;
  ok("(a) Stueckliste: je Strang 2 x 1050, 1 x 820, 1 Spannstueck — KEIN Sonderzuschnitt",
    menge(WA, "rod_std", 1050) === 2 * nA && menge(WA, "rod_std", 820) === nA
    && menge(WA, "rod_sonder") === 0 && menge(WA, "rod_rest", 100) === nA);
  ok("(a) Stueckliste: Kopplungsmuttern Stoss = 3 je Strang, Fuss = 1 je Strang",
    menge(WA, "kupplung") === 3 * nA && menge(WA, "kupplung_fuss") === nA);
  // Zeichnung/Montage lesen `stuecke`: Stoesse auf den realen Hoehen, Stange bis zur realen
  // Materialoberkante (15 + 3020 = 3035 = Steinoberkante + 35).
  const sgA = WA.tension_columns[0].segments[0], stA = stangenStuecke(WA, sgA);
  ok("(a) Zeichengeometrie: Stoesse 1065 / 2115 / 2935, Stangenende 3035, Arten standard/standard/standard/rest",
    stA.map(p => p.z1_mm).join() === "1065,2115,2935,3035"
    && stA.map(p => p.art).join() === "standard,standard,standard,rest"
    && stangenEnden(WA, sgA).slice(0, -1).join() === "1065,2115,2935");

  // (b) 2,8 m -> die obere Stange wird gekuerzt: Zuschnitt 615 aus 820.
  const b = seg(2800);
  ok("(b) 2,8 m: 1050 + 1050 + 615 Zuschnitt (aus 820) + Spannstueck 100",
    k3(b) === "1050+1050+615S/820+100R" && b.schema === "fest" && b.bedarf_mm === 2815);
  const WB = buildWall("Z9-b", 3000, 2800, [], null, PSZ);
  ok("(b) Wandelement: Ueberstand 30 (Platte + Mutter + 10), Verschnitt 205 je Strang",
    alle(WB).every(sg => sg.ueberstand_mm === 30 && sg.verschnitt_mm === 205));

  // (c) Wand mit Ausgleichslage (2950 mm): gekuerzte obere Stange + Spannstueck.
  const WC = buildWall("Z9-c", 3000, 2950, [], null, PSZ, [], null, true);
  ok("(c) Ausgleichslage 2,95 m: 1050 + 1050 + 765 Zuschnitt + Spannstueck 100",
    WC.ausgleichslage_aktiv === true && alle(WC).every(sg =>
      k3(sg) === "1050+1050+765S/820+100R" && sg.stangenschema === "fest" && sg.ueberstand_mm === 30));
  // Liegt die Wand nur knapp unter 3,0 m, greift auch hier die ungeschnittene 820.
  const WC2 = buildWall("Z9-c2", 3000, 2995, [], null, PSZ, [], null, true);
  ok("(c) Ausgleichslage 2,995 m: variables Stueck 810 -> 820 ungeschnitten (Mehrueberstand 10)",
    alle(WC2).every(sg => k3(sg) === "1050+1050+820+100R" && sg.ueberstand_mm === 40 && sg.verschnitt_mm === 0));

  // (d) Achse unter einem Durchbruch: ebenfalls Spannstueck + Ueberstand + [Z-9].
  const WD = buildWall("Z9-d", 3000, 3000, [new Opening(8, 14, 13, 15, "durchbruch")], null, PSZ);
  const unterD = alle(WD).filter(sg => sg.z1_mm === 2600);
  ok("(d) Achse unter Durchbruch (Segment 2,6 m): 1050 + 1050 + 415 Zuschnitt + Spannstueck 100",
    unterD.length > 0 && unterD.every(sg => k3(sg) === "1050+1050+415S/820+100R"
      && sg.stangenschema === "fest" && sg.anker_oben === "spannplatte" && sg.ueberstand_mm === 30
      && sg.zuschnitt_konflikt === null));
  ok("(d) die uebrigen Achsen derselben Wand: 1050 + 1050 + 820 + 100",
    alle(WD).filter(sg => sg.z1_mm === 3000).every(sg => k3(sg) === "1050+1050+820+100R"));
  ok("(d) Stueckliste zaehlt das Spannstueck je Achse (auch unter dem Durchbruch) und die Kopplung dazu",
    menge(WD, "rod_rest", 100) === alle(WD).length
    && menge(WD, "kupplung") === alle(WD).reduce((x, sg) => x + sg.stuecke.length - 1, 0));
  const colD = WD.tension_columns.find(c => c.segments.some(sg => sg.z1_mm === 2600));
  ok("(d) Zeichengeometrie: das Spannstueck ragt 30 mm ueber die Steinkante im Durchbruch (2630)",
    stangenStuecke(WD, colD.segments[0]).at(-1).z1_mm === 2630
    && stangenStuecke(WD, colD.segments[0]).at(-1).art === "rest");
  // Durchbruch MIT Sturz: unten Spannstueck am Durchbruch, oben regulaer an der Wandoberkante.
  const WS = buildWall("Z9-s", 3000, 3000, [new Opening(8, 14, 6, 9, "durchbruch")], null, PSZ);
  const unterS = alle(WS).filter(sg => sg.z1_mm === 1200);
  // Feste Folge gaebe 1050 + 65 (< 200, [Z-5]) -> Rueckfall [Z-2] mit Spannstueck, benannt.
  ok("(d) Durchbruch mit Sturz: Segment darunter (1,2 m) 820 + 295 Zuschnitt + Spannstueck, Rueckfall benannt",
    unterS.length > 0 && unterS.every(sg => k3(sg) === "820+295S/820+100R" && sg.bedarf_mm === 1215
      && sg.stangenschema === "rueckfall" && sg.stangenschema_grund === "mindestmass"
      && sg.zuschnitt_konflikt === null));
  // Tuer/Fenster: nicht beauftragt, bit-genau wie bisher (kein Spannstueck, kein Schemafeld).
  const WF = buildWall("Z9-f", 3000, 3000, [new Opening(8, 14, 13, 15, "fenster")], null, PSZ);
  const bru = alle(WF).filter(sg => sg.z1_mm === 2600);
  ok("Fenster gleicher Lage: Bruestung unveraendert 1050 + 1050 + 485, ohne Spannstueck",
    bru.length > 0 && bru.every(sg => k3(sg) === "1050+1050+485S/820" && !("stangenschema" in sg)
      && sg.bedarf_mm === 2585 && sg.ueberstand_mm === 0));
  // Segment unter dem Durchbruch zu kurz fuer Spannstueck + Mindestmass: bisheriges Verhalten,
  // sichtbar benannt — nie ein leeres Segment.
  const WK = buildWall("Z9-k", 3000, 3000, [new Opening(8, 14, 1, 15, "durchbruch")], null, PSZ);
  const kurzS = alle(WK).filter(sg => sg.z1_mm === 200);
  ok("Durchbruch ueber 1 Lage: zu kurz -> bisherige Zerlegung (185 Zuschnitt), Rueckfall benannt",
    kurzS.length > 0 && kurzS.every(sg => k3(sg) === "185S/820" && sg.stuecke.length === 1
      && sg.stangenschema === "rueckfall" && sg.stangenschema_grund === "spannstueck_passt_nicht")
    && WK.validation.stangenschema_rueckfall.length === kurzS.length
    && WK.validation.stangenschema_rueckfall.every(r => r.grund === "spannstueck_passt_nicht"));
  ok("Durchbruch ohne gewaehltes Spannstueck: kein_reststueck benannt, Zerlegung wie bisher",
    alle(buildWall("Z9-o", 3000, 3000, [new Opening(8, 14, 13, 15, "durchbruch")], null,
      { ...PSZ, rod_rest_mm: 0 })).filter(sg => sg.z1_mm === 2600)
      .every(sg => sg.zuschnitt_konflikt === "kein_reststueck" && k3(sg) === "1050+1050+485S/820"));

  // (e) 2,2 m: obere Stange zu kurz ([Z-5]) -> Rueckfall [Z-2] mit Warnung, wie bisher.
  const e = seg(2200);
  ok("(e) 2,2 m: variables Stueck 15 mm < 200 -> Rueckfall [Z-2] mit Grund mindestmass, kein Konflikt",
    e.schema === "rueckfall" && e.schema_grund === "mindestmass" && e.konflikt === null
    && k3(e) === "1050+820+245S/820+100R");
  const WE = buildWall("Z9-e", 3000, 2200, [], null, PSZ);
  ok("(e) Wand 2,2 m: jede Spannachse steht in validation.stangenschema_rueckfall, Wand bleibt baubar",
    WE.validation.stangenschema_rueckfall.length === WE.tension_columns.length
    && WE.validation.stangenschema_rueckfall.every(r => r.grund === "mindestmass")
    && WE.validation.buildable === true && WE.validation.zuschnitt_konflikte.length === 0);

  // Teilregel „ungeschnitten“: Grenzen der Toleranz (Annahme 10 mm, von Felix zu bestaetigen).
  const T = STANGE_UNGESCHNITTEN_TOLERANZ_MM;
  const sch = (u, sp = null, tol) => tol == null ? kombiniereStangenschema(u, L, MIN_FERTIGMASS_MM, sp)
    : kombiniereStangenschema(u, L, MIN_FERTIGMASS_MM, sp, tol);
  ok("Toleranz ist die benannte Konstante (10 mm)", T === 10);
  ok("variables Stueck genau T kuerzer als 820 -> 820 ungeschnitten, Mehrbetrag T",
    sch(2100 + 820 - T).stuecke.at(-1).art === "standard" && sch(2100 + 820 - T).stuecke.at(-1).len_mm === 820
    && sch(2100 + 820 - T).mehr_mm === T);
  ok("variables Stueck T + 1 kuerzer -> Zuschnitt (809 aus 820), kein Mehrbetrag",
    sch(2100 + 820 - T - 1).stuecke.at(-1).art === "sonder" && sch(2100 + 820 - T - 1).stuecke.at(-1).len_mm === 809
    && sch(2100 + 820 - T - 1).mehr_mm === 0);
  ok("exakt passende Standardlaenge bleibt Standardteil ohne Mehrbetrag", sch(2920).mehr_mm === 0
    && sch(2920).stuecke.at(-1).len_mm === 820);
  ok("auch die groesste Standardlaenge wird ungeschnitten genommen (1045 -> 1050)",
    sch(2095).stuecke.map(s => s.len_mm + s.art[0]).join("+") === "1050s+1050s" && sch(2095).mehr_mm === 5);
  ok("Toleranz 0 = Fassung vom 28.10.: nur die exakte Laenge ist Standard",
    sch(2915, null, 0).stuecke.at(-1).art === "sonder");
  ok("[Z-7] prueft die REALEN Stosshoehen: Sperre auf 2920 (reale Kopplung) -> Rueckfall",
    sch(2915, [2920]).stuecke === null && sch(2915, [2920]).grund === "stoss_auf_zwischenpunkt");
  ok("[Z-7] die rechnerische Hoehe 2915 ist kein Stoss mehr (dort liegt die ungeschnittene Stange)",
    sch(2915, [2915]).stuecke !== null);
  ok("ohne Mutterhoehe (Katalogmass fehlt) bleibt der Bedarf bit-genau der bisherige",
    JSON.stringify(seg(3000, null, 0)) === JSON.stringify(kombiniereSegment(3000, L, true, 100, 10, null, MIN_FERTIGMASS_MM, 15, 10))
    && seg(3000, null, 0).bedarf_mm === 3005);
  // Kopfblech: keine Platte, die Mutterhoehe rechnet nicht mit (Ueberstand ab Wandoberkante).
  const WKB = buildWall("Z9-kb", 3000, 3000, [], null, { ...PSZ, top_connection: "blech" });
  ok("Kopfblech: Bedarf unveraendert h − Fussoffset + Ueberstand (2995)",
    alle(WKB).every(sg => sg.anker_oben === "kopfblech" && sg.bedarf_mm === 2995 && sg.ueberstand_mm === 10));
}

// ------------------------------------------ [Z-9] Standardkatalog: Spannstueck vorhanden
{
  const roh = readFileSync(new URL("../../docs/vorlagen/SEMBLA_Standardkatalog-v6.json", import.meta.url), "utf8");
  const kat = parseKatalog(roh);
  const gs = kat.produkte.filter(p => p.kategorie === "gewindestange");
  ok("[Z-9] Standardkatalog v6 fuehrt 1050 und 820 als rod_std und das 100-mm-Spannstueck als rod_rest",
    gs.some(p => +p.laenge_mm === 1050 && (p.rollen || []).includes("rod_std"))
    && gs.some(p => +p.laenge_mm === 820 && (p.rollen || []).includes("rod_std"))
    && gs.some(p => +p.laenge_mm === 100 && (p.rollen || []).includes("rod_rest")));
}

console.log(`\n${pass} ok, ${fail} fail`);
process.exit(fail ? 1 : 0);
