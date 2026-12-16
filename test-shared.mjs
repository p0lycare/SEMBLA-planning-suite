// Drift-Schutz: die gemeinsame semblaBom() muss mit der Core-BOM übereinstimmen.
import { readFileSync } from "node:fs";
import { buildWall, Opening, wirksameZwischenpunkte } from "./docs/shared/sembla-core.js";
import { einbauteile, positionsRolle, semblaBom, semblaBomItems, semblaBomSets,
         DECKENANSCHLUSS_TEILE } from "./docs/shared/sembla-bom.js";
import { parseKatalog } from "./docs/shared/sembla-katalog.js";
import { stuecklistePositionen } from "./docs/shared/sembla-export.js";

// Reihenfolge der Deckenanschlussteile in der flachen Liste ([P-24], Fachvorgabe 2026-09-08).
const DC_KEYS = DECKENANSCHLUSS_TEILE.map(t=>t.key);
let pass=0, fail=0; const t=(n,c)=>{ if(c)pass++; else { fail++; console.log("FAIL  "+n); } };
const cases=[
  ["ref1_glatt", 1000,2000,[]],
  ["ref2_tuer",  2000,2600,[new Opening(5,11,0,10,"tuer")]],
  ["ref3_fenster",2000,2600,[new Opening(6,10,4,10,"fenster")]],
  ["gross",      4500,2600,[new Opening(4,8,0,10,"tuer"),new Opening(12,16,4,9,"fenster")]],
];
// [A-6]/#71: Die Dichtstreifenpositionen entstehen nur fuer eine ABGEDICHTETE Wand. `buildWall`
// kennt das Merkmal nicht (es haengt nicht am Core) — eine so gebaute Wand traegt kein Feld und
// gilt damit als nicht abgedichtet. Fuer die Positionspruefungen wird es hier ausdruecklich
// gesetzt; der Gegenfall steht als eigener Block am Ende.
const abgedichtet = w => Object.assign(w, { abdichtung: "abgedichtet" });
for(const [name,l,h,ops] of cases){
  const w=abgedichtet(buildWall(name,l,h,ops)); const b=semblaBom(w);
  t(name+" · i3",              b.i3===w.bom.i3);
  t(name+" · i2",              b.i2===w.bom.i2);
  t(name+" · Gewindestangen",  b.gewindestangen_gesamt===w.bom.gewindestangen);
  t(name+" · Kopplung Stoß",   b.verbindungsmuttern===w.bom.verbindungsmuttern);
  t(name+" · Senkkopfschrauben",b.senkkopfschrauben===w.bom.senkkopfschrauben);
  t(name+" · Kopplung Basis",  b.kopplungsmuttern_basis===w.bom.kopplungsmuttern_basis);
  t(name+" · Spannplatten",    b.spannplatten===w.bom.spannplatten);
  t(name+" · Spannmuttern",    b.spannmuttern===w.bom.spannmuttern);
  t(name+" · Stahlblech-Module",b.stahlblech_module===w.bom.stahlblech_module);
  t(name+" · Dichtstreifen mm",b.dichtstreifen_mm===w.bom.dichtstreifen_mm);
  // Positionsliste: 10 feste Positionen + je verwendeter Gewindestangen-Standardlänge und je
  // Sonderzuschnitt-Fertigmaß eine eigene Position ([Z-2]/[Z-4]). Kopplungsmuttern sind
  // bauteilgleich, stehen aber je Einbaustelle mit Menge > 0 als eigene Position ([P-18]):
  // Stangenstoß (vorkonfektioniert) und Fuß (Bodenblech).
  // 13 feste Positionen (Bodenblech steht nicht mehr darunter; die Unterlegscheibe aus #92 ist
  // das Ausgleichsblech aus #96 die zehnte, Einlegeblech und Mutter aus [A-25]/#93 die elfte
  // und zwoelfte; die Unterlegscheibe aus #92 ist mit der Fachauskunft 2026-09-08 wieder
  // ENTFALLEN) + je Gewindestangengruppe eine + je Bodenblech-Teilgruppe eine
  // ([A-10]: je Standardlänge bzw. je Sonder-Fertigmaß) + die SIEBEN Verwendungsstellen des
  // Deckenanschlusses ([P-24]/#95), die es nur bei wirklich vorhandenem Anschlusspunkt gibt.
  t(name+" · Positionen = 12 + Deckenanschluss + Stangen- und Gruppen Spannblech unten",
    semblaBomItems(w).length === 11 + (b.verbindungsmuttern > 0 ? 1 : 0)
      + (b.kopplungsmuttern_basis > 0 ? 1 : 0) + (b.deckenanschlusspunkte > 0 ? DC_KEYS.length : 0)
      // T10: je Gewindestangen-Baugruppe (Typ + Ausstattung + Fertigmass) eine Position statt je
      // Standardlaenge/Sonderzuschnitt; das Spannstueck (`rod_rest`) je Laenge wie bisher.
      + b.stangenBaugruppen.length + b.stangenRest.length
      + b.blech_boden_teile.length
      // Runde 3 Baugruppe Abdeckblech: je Laenge Blech + Gipsfaserstreifen, dazu die Bohrschrauben.
      + 2 * b.abdeckbleche.length + 1);
  // [A-25]/#93 Einlegeblech und Mutter: je GENAU EINE Position, Menge = Zahl der wirksamen
  // Zwischenspannpunkte. Verglichen wird gegen `wirksameZwischenpunkte(w).length` — NICHT gegen
  // eine Ersatzrechnung aus Segment-, Lagen- oder Hoehenzahl; eine solche waere die zweite
  // Mengenquelle aus [P-6]. Gezaehlt wird je (Spannachse, Hoehe), also je real eingebautem Blech.
  t(name+" · Einlegeblech und Mutter = Zahl der wirksamen Zwischenspannpunkte ([A-25])", (()=>{
    const n=wirksameZwischenpunkte(w).length, its=semblaBomItems(w);
    const bl=its.filter(it=>it.key==='einlegeblech'), mu=its.filter(it=>it.key==='zp_mutter');
    return bl.length===1 && mu.length===1 && n>0
      && bl[0].menge===n && mu[0].menge===n
      && bl[0].unit==='Stk' && mu[0].unit==='Stk'
      && !bl[0].nachrichtlich && !mu[0].nachrichtlich
      && bl[0].mass_mm===undefined && bl[0].fertigmass_mm===undefined
      && mu[0].mass_mm===undefined && mu[0].fertigmass_mm===undefined; })());
  t(name+" · semblaBom fuehrt die Punktzahl selbst",
    b.zwischenpunkte===wirksameZwischenpunkte(w).length);
  // Runde 3 (Montagereihenfolge): die Mutter des Zwischenspannpunkts steht als vormontiertes Teil
  // direkt unter den Gewindestangen-Baugruppen (hinter der Kopplungsmutter Stangenstoss), danach
  // das Spannstueck. Felix 16.12.2026: das Einlegeblech ist NICHT vormontiert und folgt als loses
  // Teil direkt auf die Gewindestangen-Zeilen; der Deckenanschluss schliesst die Liste ab.
  t(name+" · Mutter unter den Gewindestangen vor dem Spannstueck, Einlegeblech direkt danach", (()=>{
    const its=semblaBomItems(w), ks=its.map(it=>it.key), i=ks.indexOf('zp_mutter');
    const dc=ks.slice(ks.length-(b.deckenanschlusspunkte>0?DC_KEYS.length:0));
    const e=i+1+(b.stangenRest.length?1:0);
    return i>0 && ks[i-1]==='kupplung'
      && (b.stangenRest.length ? ks[i+1]==='rod_rest' : true)
      && ks[e]==='einlegeblech'
      && its.slice(0, i-1).some(it=>/^gs_/.test(it.key))
      && dc.join()===DC_KEYS.slice(0, b.deckenanschlusspunkte>0?DC_KEYS.length:0).join(); })());
  // [P-24]/#95 Deckenanschluss: je Verwendungsstelle EINE Position, Menge = Stueckzahl je Punkt
  // mal Zahl der Anschlusspunkte des Rechenkerns. Verglichen wird gegen
  // `w.deckenanschlusspunkte.length` — nicht gegen eine Ersatzrechnung aus der Wandlaenge.
  t(name+" · Deckenanschlussteile = Fachvorgabe mal Zahl der Anschlusspunkte ([P-24])", (()=>{
    const n=w.deckenanschlusspunkte.length, its=semblaBomItems(w);
    return n>0 && DECKENANSCHLUSS_TEILE.every(tl=>{
      const ps=its.filter(it=>it.key===tl.key);
      return ps.length===1 && ps[0].unit==='Stk' && ps[0].menge===tl.je_punkt*n
        && ps[0].label===tl.label && !ps[0].nachrichtlich
        && ps[0].mass_mm===undefined && ps[0].fertigmass_mm===undefined; }); })());
  t(name+" · semblaBom fuehrt die Zahl der Anschlusspunkte selbst",
    b.deckenanschlusspunkte===w.deckenanschlusspunkte.length);
  // [P-24] Die Ankerzaehlung bleibt unberuehrt: der Deckenanschluss zaehlt Platte und Mutter
  // NICHT erneut — er tritt an die Stelle des Wandabschlusses, statt zu ihm hinzuzukommen.
  t(name+" · Deckenanschluss erhoeht keine Ankermenge ([P-24])", (()=>{
    const its=semblaBomItems(w);
    return its.find(it=>it.key==='spannplatte').menge===w.bom.spannplatten
      && its.find(it=>it.key==='spannmutter').menge===w.bom.spannmuttern
      && b.wandabschluesse===Math.max(0, w.bom.spannplatten-w.deckenanschlusspunkte.length); })());
  // Ein Zwischenspannpunkt ist KEIN Anker ([A-16]): die Ankerzaehlung bleibt unberührt.
  t(name+" · Zwischenspannpunkte erhoehen keine Ankermenge ([A-16])",
    b.spannplatten===w.bom.spannplatten && b.spannmuttern===w.bom.spannmuttern);
  // [A-18]/#96 Ausgleichsblech: GENAU EINE Position, Menge = Laenge der vom Kern gerechneten
  // Punktliste. Verglichen wird gegen `w.ausgleichspunkte.length` — NICHT gegen eine
  // Ersatzrechnung aus der Wandlaenge; eine solche waere die zweite Mengenquelle aus [P-6].
  t(name+" · Ausgleichsblech = Zahl der Ausgleichspunkte ([A-18])", (()=>{
    const a=semblaBomItems(w).filter(it=>it.key==='ausgleichsblech');
    return a.length===1 && a[0].unit==='Stk' && a[0].menge===w.ausgleichspunkte.length
      && a[0].menge>0 && !a[0].nachrichtlich && a[0].mass_mm===undefined
      && a[0].fertigmass_mm===undefined; })());
  t(name+" · semblaBom fuehrt die Punktzahl selbst", b.ausgleichspunkte===w.ausgleichspunkte.length);
  // M6: benannte Stelle — hinter der Bodenblechgruppe; Runde 3 (Montagereihenfolge): danach die
  // Fussschraube und die Kopplungsmutter Fuss (Bodenanschluss), das Kopfblech am oberen Abschluss.
  t(name+" · Ausgleichsblech steht hinter dem Spannblech unten, vor der Fussschraube", (()=>{
    const ks=semblaBomItems(w).map(it=>it.key), i=ks.indexOf('ausgleichsblech');
    return i>0 && ks[i+1]==='senkkopf'
      && (ks[i-1]==='blech_boden' || ks[i-1]==='blech_boden_sonder'); })());
  // KEINE Unterlegscheibe (Fachauskunft 2026-09-08, hebt #92 auf): am normalen Wandabschluss
  // gibt es sie am Spannglied nicht, die Spannmutter sitzt unmittelbar auf der Spannplatte.
  // Ersatzlos entfallen — NICHT mit Menge 0 gefuehrt ([P-14]).
  t(name+" · keine Unterlegscheiben-Position (hebt #92 auf)", (()=>{
    const its=semblaBomItems(w);
    // Die beiden Scheiben des DECKENANSCHLUSSES sind ausdruecklich davon ausgenommen ([P-24]):
    // sie sitzen an einer anderen Einbaustelle und tragen eigene Rollen.
    const ohneDc=its.filter(it=>!it.key.startsWith('dc_'));
    return !its.some(it=>it.key==='unterlegscheibe')
      && !ohneDc.some(it=>/Unterlegscheibe/i.test(it.label||'')); })());
  // Die Spannmutternzahl ist davon UNBERUEHRT: eine je Spannplatte plus die Muttern, die
  // unmittelbar auf dem Kopfblech sitzen.
  t(name+" · Spannmutternzahl unberuehrt", (()=>{
    const s=semblaBomItems(w).filter(it=>it.key==='spannmutter');
    return s.length===1 && s[0].menge===w.bom.spannmuttern
      && s[0].menge>=w.bom.spannplatten; })());
  // [P-18] Kopplungsmutter: dasselbe Produkt (Rolle `kupplung`), aber ZWEI Positionen nach
  // Einbaustelle — Stangenstoß (vorkonfektioniert) und Fuß (Bodenblech). Die Summe beider ist
  // die bisherige Gesamtmenge; eine eigene Rolle für den Fuß gibt es nicht.
  t(name+" · Kopplungsmutter Stangenstoß und Fuß als zwei Positionen, Summe unverändert", (()=>{
    const its=semblaBomItems(w);
    const st=its.filter(it=>it.key==='kupplung'), fu=its.filter(it=>it.key==='kupplung_fuss');
    return st.length===1 && fu.length===1 && !its.find(it=>it.key==='kuppl_basis')
      && st[0].menge===b.verbindungsmuttern && fu[0].menge===b.kopplungsmuttern_basis
      && st[0].menge>0 && fu[0].menge>0
      && st[0].menge+fu[0].menge===w.bom.verbindungsmuttern+w.bom.kopplungsmuttern_basis
      && st[0].label==='Kopplungsmutter Stangenstoß (vormontiert an der Gewindestange)'
      && fu[0].label==='Kopplungsmutter (Spannblech unten)'
      && st[0].rolle==='kupplung' && fu[0].rolle==='kupplung'
      && positionsRolle(fu[0])==='kupplung' && positionsRolle({key:'i3'})==='i3'
      // Runde 3: der Fuss gehoert zum Bodenanschluss (hinter der Fussschraube), der Stangenstoss
      // steht unter den Gewindestangen-Baugruppen.
      && its[its.indexOf(fu[0])-1].key==='senkkopf'
      && its.indexOf(st[0])>its.indexOf(fu[0])
      && /^gs_/.test(its[its.indexOf(st[0])-1].key); })());
  // Die Einbaumenge bleibt unverändert: Summe aller Stangenpositionen = Core-Gesamtzahl.
  t(name+" · Stangenpositionen summieren zur Core-Zahl",
    semblaBomItems(w).filter(it=>positionsRolle(it)==='rod_std'||positionsRolle(it)==='rod_sonder')
      .reduce((a,it)=>a+it.menge,0)===w.bom.gewindestangen);
  // Jede Stangenposition trägt ihr eigenes maßgebendes Maß -> in Modul 4 eindeutig bepreisbar.
  t(name+" · jede Stangenposition hat mass_mm",
    semblaBomItems(w).filter(it=>positionsRolle(it)==='rod_std'||positionsRolle(it)==='rod_sonder').every(it=>+it.mass_mm>0));
  t(name+" · Dichtstreifen-Stück = Stoßfugen", semblaBomItems(w).find(it=>it.key==='dicht_stk').menge===w.bom.stossfugen);
  t(name+" · rodStd+Sonder = gesamt", b.rodStd+b.rodSonder===b.gewindestangen_gesamt);
  // [A-1]: Boden-/Kopfblech getrennt bepreisbar — abgeleitet aus den REALEN Platten des
  // Wandelements. Das BODENBLECH ist seit #91 keine Modulzählung mehr, sondern die reale
  // Teilliste des Rechenkerns ([A-10]…[A-12]): geprüft wird die ABLEITUNG selbst, nicht eine
  // nachgerechnete Zahl — je Standardlänge bzw. Sonder-Fertigmaß genau eine Position, mit
  // Rastermaß als `mass_mm` und Bauteilmaß als `fertigmass_mm`.
  const items=semblaBomItems(w);
  const boAlle=items.filter(it=>it.key==='blech_boden'||it.key==='blech_boden_sonder');
  const ko=items.find(it=>it.key==='blech_kopf');
  t(name+" · Blech getrennt (boden+kopf)", boAlle.length>0 && !!ko && !items.find(it=>it.key==='blech'));
  t(name+" · keine Spannblech-unten-Modulzählung mehr", !items.some(it=>/Spannblech-unten-Modul/.test(it.label)));
  t(name+" · Spannblech unten: Position je Teilgruppe des Kerns", (()=>{
    const gr=new Map();
    for(const tl of w.base_plate.teile){
      const k=(tl.art==='sonder'?'blech_boden_sonder':'blech_boden')+'@'+tl.raster_mm;
      gr.set(k,(gr.get(k)||0)+1); }
    return boAlle.length===gr.size
      && boAlle.every(it=>gr.get(it.key+'@'+it.mass_mm)===it.menge); })());
  t(name+" · Spannblech unten: Rastermaß als mass_mm, Bauteilmaß (−2 mm) als fertigmass_mm",
    boAlle.every(it=>it.mass_mm>0 && it.fertigmass_mm===it.mass_mm-2));
  t(name+" · Spannblech unten: Summe der Rastermaße = Wandlänge",
    w.base_plate.teile.reduce((a,tl)=>a+tl.raster_mm,0)===w.length_mm
      && boAlle.reduce((a,it)=>a+it.menge*it.mass_mm,0)===w.length_mm);
  t(name+" · Spannblech unten: kein Stoß auf einem Steinstoß der untersten Lage ([A-11])", (()=>{
    const fugen=new Set(w.courses[0].joints_grid); let x=0;
    return w.base_plate.teile.every(tl=>{ x+=tl.raster_mm;
      return x>=w.length_mm || !fugen.has(x/125); })
      && w.validation.blech_konflikte.length===0; })());
  t(name+" · Kopfblech = top_plate.module",  ko.menge===(w.top_plate?w.top_plate.module:0));
  t(name+" · Aggregat = Teile Spannblech unten + Kopfblechmodule",
    boAlle.reduce((a,it)=>a+it.menge,0)+ko.menge===w.bom.stahlblech_module);
  t(name+" · Blech-Split auch in semblaBom",
    b.stahlblech_module_boden===boAlle.reduce((a,it)=>a+it.menge,0) && b.stahlblech_module_kopf===ko.menge);
  // [A-6]: Dichtstreifen-Gesamtlänge ist nachrichtlich (nie bepreist) — die Einbauposition nicht.
  t(name+" · Dicht-Gesamtlänge nachrichtlich", items.find(it=>it.key==='dicht').nachrichtlich===true
    && !items.find(it=>it.key==='dicht_stk').nachrichtlich);
}

// Oberer Anschluss „Spannplatte": kein Kopfblech -> Kopfblech-Position bleibt 0 (und wird nicht
// still weggelassen), Bodenblech unverändert, Summe weiter gleich der Core-Gesamtzahl.
{
  const w=buildWall("spannplatte_top",2000,2600,[],null,{top_connection:"spannplatte"});
  const items=semblaBomItems(w);
  const bo=items.find(it=>it.key==='blech_boden'), ko=items.find(it=>it.key==='blech_kopf');
  t("spannplatte_top · top_plate ist null", w.top_plate===null);
  t("spannplatte_top · Kopfblech-Position = 0", ko.menge===0);
  t("spannplatte_top · Spannblech unten > 0", bo.menge>0);
  t("spannplatte_top · Summe = Core-Gesamtzahl",
    items.filter(it=>it.key==='blech_boden'||it.key==='blech_boden_sonder')
      .reduce((a,it)=>a+it.menge,0)+ko.menge===w.bom.stahlblech_module);
}

// Alt-Bundle ohne base_plate/top_plate: der Split wird aus Wandlänge/Modullänge nachgerechnet,
// die Summe bleibt exakt die gespeicherte Core-Gesamtzahl (kein Verlust, keine Doppelzählung).
{
  const w=buildWall("alt_bundle",4000,2600,[]);
  const alt=JSON.parse(JSON.stringify(w)); delete alt.base_plate; delete alt.top_plate;
  const items=semblaBomItems(alt);
  const bo=items.find(it=>it.key==='blech_boden'), ko=items.find(it=>it.key==='blech_kopf');
  t("alt_bundle · Summe = gespeicherte Gesamtzahl", bo.menge+ko.menge===w.bom.stahlblech_module);
  t("alt_bundle · Spannblech unten = ceil(L/Modul)", bo.menge===Math.ceil(alt.length_mm/alt.prestress.blech_mm));
  // [P-19] Auch das Alt-Bundle bekommt Einbauteile: die IDs werden abgeleitet, nicht gespeichert.
  t("alt_bundle · Einbauteile = Stangenzahl der Positionen", (()=>{
    const rod=items.filter(it=>/^(rod_|gs_)/.test(it.key));   // T10: Baugruppen `gs_*`
    return einbauteile(alt).length===rod.reduce((a,it)=>a+it.menge,0); })());
}

// ---- [A-18]/#96 Ausgleichsblech: Nullfall und Additivität -------------------------------
// Ein gespeichertes Wandelement VOR #96 kennt das Feld `ausgleichspunkte` nicht. Dann ist die
// Menge 0 — es wird nichts nachgerechnet und keine Punktzahl erfunden ([P-9]); die Zeile bleibt
// aber stehen, statt still zu verschwinden (wie das Kopfblech bei Menge 0). Und: die neue
// Position ist rein ADDITIV — jede uebrige Position bleibt bitgenau gleich.
{
  const w=buildWall("ausgleich_alt",3250,2600,[]);
  const alt=JSON.parse(JSON.stringify(w)); delete alt.ausgleichspunkte;
  const iVoll=semblaBomItems(w), iAlt=semblaBomItems(alt);
  const ag=iAlt.find(it=>it.key==='ausgleichsblech');
  // Fassung 14.12.2026 (Felix): Randplatten 25 mm innen, Abstand <= 350 mm -> 13 Punkte (vorher 10).
  t("A-18 · 3,25-m-Wand: 13 Punkte, 13 Bleche",
    w.ausgleichspunkte.length===13
    && iVoll.find(it=>it.key==='ausgleichsblech').menge===13);
  t("A-18 · ohne Feld `ausgleichspunkte`: Menge 0 statt geratener Zahl",
    !!ag && ag.menge===0 && semblaBom(alt).ausgleichspunkte===0);
  t("A-18 · uebrige Positionen bitgenau gleich (rein additiv)", (()=>{
    const strip=its=>JSON.stringify(its.filter(it=>it.key!=='ausgleichsblech'));
    return strip(iAlt)===strip(iVoll) && strip(iVoll).length>0; })());
  t("A-18 · Positionszahl unterscheidet sich nicht (die Zeile bleibt stehen)",
    iAlt.length===iVoll.length);
}
// ---- [A-25]/#93 Einlegeblech und Mutter: Nullfall und Additivität -----------------------
// Die Menge kommt allein aus `wirksameZwischenpunkte()`. Ein Wandelement OHNE Zwischenspannpunkte
// — hier: ein ausdruecklich leerer Override nach [A-17] sowie ein Altbestand ohne
// `tension_columns` — fuehrt beide Positionen mit der Menge 0 statt einer geratenen Zahl ([P-9]);
// die Zeilen bleiben stehen, statt still zu verschwinden. Und: die neuen Positionen sind rein
// ADDITIV — jede uebrige Position bleibt bitgenau gleich.
{
  const ZP=new Set(['einlegeblech','zp_mutter']);
  const w=buildWall("zp_auto",3250,2600,[]);
  // Ausdruecklich leerer Override ([A-17]): „keine Zwischenspannpunkte" — kein Rueckfall auf Auto.
  const leer=buildWall("zp_leer",3250,2600,[],null,{ zwischenpunkte_mm: [] });
  const alt=JSON.parse(JSON.stringify(w)); delete alt.tension_columns;
  const iVoll=semblaBomItems(w), iLeer=semblaBomItems(leer), iAlt=semblaBomItems(alt);
  const nVoll=wirksameZwischenpunkte(w).length;
  t("A-25 · Auto-Stand: beide Positionen tragen die wirksame Punktzahl", nVoll>0
    && iVoll.find(it=>it.key==='einlegeblech').menge===nVoll
    && iVoll.find(it=>it.key==='zp_mutter').menge===nVoll);
  t("A-25 · leerer Override ([A-17]): Menge 0 statt geratener Zahl", (()=>{
    const bl=iLeer.find(it=>it.key==='einlegeblech'), mu=iLeer.find(it=>it.key==='zp_mutter');
    return !!bl && !!mu && bl.menge===0 && mu.menge===0
      && semblaBom(leer).zwischenpunkte===0 && wirksameZwischenpunkte(leer).length===0; })());
  t("A-25 · ohne `tension_columns` (Altbestand): Menge 0 statt geratener Zahl", (()=>{
    const bl=iAlt.find(it=>it.key==='einlegeblech'), mu=iAlt.find(it=>it.key==='zp_mutter');
    return !!bl && !!mu && bl.menge===0 && mu.menge===0
      && semblaBom(alt).zwischenpunkte===0; })());
  // Seit #133 existiert eine Sonderzuschnitt-Zeile nur noch bei realen Stuecken; der
  // Altbestand ohne `tension_columns` hat keine — verglichen wird deshalb OHNE die
  // Stangenzeilen: gemeint war hier immer, dass die ZP-Zeilen stehen bleiben.
  // T10: die Gewindestangen-Baugruppen (`gs_*`) tragen Einlegeblech + Mutter in Namen und
  // Schluessel — ohne Zwischenspannpunkt wechselt „Mitte“ zu „Mitte, ohne Einlegeblech“. Sie
  // zaehlen deshalb wie die Stangenzeilen nicht mit.
  const ohneRod=its=>its.filter(it=>!/^(rod|gs_)/.test(String(it.key))).length;
  t("A-25 · Positionszahl unterscheidet sich nicht (die Zeilen bleiben stehen)",
    ohneRod(iLeer)===ohneRod(iVoll) && ohneRod(iAlt)===ohneRod(iVoll));
  // Der Override aendert die Zwischenpunkte — und NUR sie. Verglichen wird deshalb gegen den
  // Auto-Stand derselben Wand: jede uebrige Position muss bitgenau gleich bleiben.
  t("A-25 · uebrige Positionen bitgenau gleich (rein additiv)", (()=>{
    const strip=its=>JSON.stringify(its.filter(it=>!ZP.has(it.key) && !/^gs_/.test(it.key))
      .map(it=>({...it, wand:null})));
    return strip(iLeer)===strip(iVoll) && strip(iVoll).length>0; })());
  // Der Override beruehrt die Ankerzaehlung nicht ([A-16]) — die Core-BOM bleibt gleich.
  t("A-25 · leerer Override laesst die Core-Ankermengen unverändert",
    leer.bom.spannplatten===w.bom.spannplatten && leer.bom.spannmuttern===w.bom.spannmuttern
    && leer.bom.gewindestangen===w.bom.gewindestangen);
}
// ---- [P-19] Einbauteil-Identität der Gewindestangenstücke -------------------------------
// Die Einbauteilliste ist die EINZIGE Stückableitung; die Stücklistenmengen sind ihre
// Aggregation. Geprueft wird beides gegen die Core-Zahl und gegeneinander.
{
  // Fixture mit Standardteil (zwei Standardlaengen), ZWEI verschiedenen Sonderzuschnittlaengen
  // und Reststueck ([Z-6]) — konfliktfrei, damit kein Segment ohne Zuschnitt bleibt.
  const w=abgedichtet(buildWall("einbauteile",3000,3000,[new Opening(6,10,4,10,"fenster")],null,
    {rod_lengths_mm:[1000,500],rod_rest_mm:300}));
  const teile=einbauteile(w), items=semblaBomItems(w);
  const rod=items.filter(it=>/^(rod_|gs_)/.test(it.key));   // T10: Baugruppen `gs_*`
  t("P-19 · Einbauteile = Core-Gesamtzahl der Gewindestangen", teile.length===w.bom.gewindestangen);
  t("P-19 · keine Zuschnittkonflikte im Fixture", (w.validation.zuschnitt_konflikte||[]).length===0);
  t("P-19 · IDs sind eindeutig", new Set(teile.map(x=>x.id)).size===teile.length);
  t("P-19 · ID-Schema GS-k<Achse>.<Segment>.<Stueck>",
    teile.every(x=>x.id===`GS-k${x.k}.${x.segment}.${x.stueck}`)
    && teile.every(x=>/^GS-k\d+\.\d+\.\d+$/.test(x.id)));
  t("P-19 · jedes Teil hat Kategorie, Art, Fertigmass und Wandreferenz",
    teile.every(x=>x.kategorie==='gewindestange' && ['standard','sonder','rest'].includes(x.art)
      && x.fertigmass_mm>0 && x.wand==='einbauteile'));
  t("P-19 · Standardteil und mindestens zwei Sonderlaengen vorhanden", (()=>{
    const so=new Set(teile.filter(x=>x.art==='sonder').map(x=>x.fertigmass_mm));
    return teile.some(x=>x.art==='standard') && so.size>=2 && teile.some(x=>x.art==='rest'); })());
  t("P-19 · Aggregation: Menge je Position = Anzahl ihrer IDs",
    rod.length>0 && rod.every(it=>it.ids.length===it.menge));
  t("P-19 · Aggregation verliert kein Einzelteil",
    rod.flatMap(it=>it.ids).sort().join()===teile.map(x=>x.id).sort().join());
  t("P-19 · gleichartige Fertigteile in EINER Position (Art + Fertigmass eindeutig)",
    // T10: dieselbe Laenge kann als „unten“ und „Mitte“ stehen — eindeutig ist Schluessel + Art + Mass.
    new Set(rod.map(it=>it.key+':'+it.art+':'+it.fertigmass_mm)).size===rod.length);
  t("P-19 · Art, Symbol und Fertigmass an jeder Stangenposition",
    rod.every(it=>it.art && it.art_symbol && it.art_label && it.fertigmass_mm===it.mass_mm));
  t("P-19 · Sonderzuschnitt traegt Fertiglaenge und IDs",
    rod.filter(it=>it.art==='sonder').every(it=>it.fertigmass_mm>0 && it.ids.length===it.menge));
  t("P-19 · Wandreferenz an JEDER Position (auch ohne Einzelteil-ID)",
    items.every(it=>it.wand==='einbauteile'));
  t("P-19 · keine erfundene Einzel-ID fuer Steine/Muttern/Bleche/Dichtstreifen",
    items.filter(it=>!/^(rod_|gs_)/.test(it.key)).every(it=>!it.ids && !it.art));
  // Ein VORHANDENES, aber leeres `stuecke` ist ein gemeldeter Konflikt ([Z-6]) — dafuer darf
  // kein Ersatz-Einbauteil entstehen.
  const leer=JSON.parse(JSON.stringify(w));
  leer.tension_columns[0].segments[0].stuecke=[];
  t("P-19 · leeres stuecke erzeugt kein Ersatz-Einbauteil",
    einbauteile(leer).length===teile.length-w.tension_columns[0].segments[0].stuecke.length);
  t("P-19 · Ableitung ist deterministisch (zweimal gleich)",
    JSON.stringify(einbauteile(w))===JSON.stringify(einbauteile(w)));
}
// ---- [A-6]/#71 Abdichtung je Wand ------------------------------------------------------
// Die Abdichtung entscheidet AUSSCHLIESSLICH ueber die beiden Dichtstreifenpositionen. Alles
// andere — Mengen des Rechenkerns, uebrige Positionen, deren Reihenfolge und Inhalt — muss
// zwischen abgedichteter und nicht abgedichteter Wand bitgenau gleich bleiben.
{
  const roh=buildWall("abdicht",2000,2600,[new Opening(5,11,0,10,"tuer")]);
  const ohne=JSON.parse(JSON.stringify(roh));                       // kein Feld -> nicht abgedichtet
  const mit=Object.assign(JSON.parse(JSON.stringify(roh)),{abdichtung:"abgedichtet"});
  const nein=Object.assign(JSON.parse(JSON.stringify(roh)),{abdichtung:"nicht_abgedichtet"});
  const iOhne=semblaBomItems(ohne), iMit=semblaBomItems(mit), iNein=semblaBomItems(nein);
  const dichtKeys=its=>its.filter(it=>it.key==='dicht'||it.key==='dicht_stk').map(it=>it.key);
  t("A-6 · ohne Feld: keine Dichtstreifenposition (sicherer Standard)", dichtKeys(iOhne).length===0);
  t("A-6 · ausdruecklich nicht abgedichtet: keine Dichtstreifenposition", dichtKeys(iNein).length===0);
  t("A-6 · abgedichtet: beide Dichtstreifenpositionen", dichtKeys(iMit).join()==='dicht_stk,dicht');
  // Unbekannter Wert bringt NIE Material in die Liste (striktes Opt-in).
  t("A-6 · unbekannter Wert gilt als nicht abgedichtet",
    dichtKeys(semblaBomItems(Object.assign(JSON.parse(JSON.stringify(roh)),{abdichtung:"ja"}))).length===0);
  t("A-6 · Mengen des Rechenkerns bleiben unabhaengig von der Abdichtung",
    semblaBom(ohne).dichtstreifen_mm===semblaBom(mit).dichtstreifen_mm
    && semblaBom(ohne).stossfugen===semblaBom(mit).stossfugen
    && semblaBom(mit).dichtstreifen_mm===roh.bom.dichtstreifen_mm);
  // Runde 3 (Montagereihenfolge): die Stossfugendichtung steht direkt unter den Steinen.
  t("A-6 · Dichtstreifen stehen direkt hinter den Steinen",
    (()=>{ const ks=iMit.map(it=>it.key), i=ks.indexOf('dicht_stk');
      return i>0 && ks[i+1]==='dicht' && /^(i2|i3|ausgl_)/.test(ks[i-1]); })());
  t("A-6 · alle uebrigen Positionen bitgenau gleich", (()=>{
    const strip=its=>JSON.stringify(its.filter(it=>it.key!=='dicht'&&it.key!=='dicht_stk'));
    return strip(iMit)===strip(iOhne) && strip(iNein)===strip(iOhne); })());
  t("A-6 · abgedichtete Positionen unveraendert (Menge, Einheit, nachrichtlich)", (()=>{
    const stk=iMit.find(it=>it.key==='dicht_stk'), ges=iMit.find(it=>it.key==='dicht');
    return stk.unit==='Stk' && stk.menge===roh.bom.stossfugen && !stk.nachrichtlich
      && ges.unit==='m' && ges.menge===+((roh.bom.dichtstreifen_mm/1000).toFixed(2))
      && ges.nachrichtlich===true; })());
  t("A-6 · Positionszahl unterscheidet sich um genau zwei", iMit.length===iOhne.length+2);
  // Ohne Produktwahl kennt die BOM nur NEUTRALE Bezeichnungen — welches Material in die Fuge
  // kommt, entscheidet allein das Produkt der Rolle `dicht_stk` (s. Block darunter).
  t("A-6 · neutrale Bezeichnungen ohne Produktwahl",
    iMit.find(it=>it.key==='dicht_stk').label==='Stoßfugen-Abdichtung 200 mm'
    && iMit.find(it=>it.key==='dicht').label==='Stoßfugen-Abdichtung – Gesamtlänge');
}
// ---- [A-6] Stossfugen-Abdichtung: die Zeile heisst nach dem GEWAEHLTEN Produkt -----------
// Echter Pfad: Repo-Fassung v6 -> parseKatalog -> stuecklistePositionen. Gipsfaserstreifen
// und Dichtstreifen sind zwei Produkte DERSELBEN Rolle — keine eigene Zeile je Material.
{
  const kat=parseKatalog(readFileSync(new URL("./docs/vorlagen/SEMBLA_Standardkatalog-v6.json", import.meta.url),"utf8"));
  const w=abgedichtet(buildWall("abdicht-produkt",2000,2600,[new Opening(5,11,0,10,"tuer")]));
  const eg=ids=>({ planung:{ produkte:{ quelle:null, rollen:{ dicht_stk:ids, dicht:["verbrauch-dichtstreifen-rolle"] } } } });
  const pos=ids=>stuecklistePositionen(w,eg(ids),kat);
  const stk=ps=>ps.find(p=>p.key==="dicht_stk"), ges=ps=>ps.find(p=>p.key==="dicht");
  const pD=pos(["verbrauch-dichtstreifen-200"]), pG=pos(["verbrauch-gipsfaserstreifen-200"]);
  t("A-6 · Dichtstreifen gewaehlt: „Stoßfugen: <Bezeichnung>“",
    stk(pD).label==="Stoßfugen: Dichtstreifen 20 cm (Schallschutz)" && stk(pD).ep===0.3);
  t("A-6 · Gipsfaserstreifen gewaehlt: Zeile heisst nach ihm, Menge = Fugenzahl",
    stk(pG).label==="Stoßfugen: Gipsfaserstreifen 200 × 20 × 10 mm"
    && stk(pG).menge===w.bom.stossfugen && stk(pG).produktId==="verbrauch-gipsfaserstreifen-200");
  t("A-6 · Produktwahl aendert weder Stelle noch Menge noch Gesamtlaenge",
    pG.map(p=>p.key).join()===pD.map(p=>p.key).join()
    && stk(pG).menge===stk(pD).menge && JSON.stringify(ges(pG))===JSON.stringify(ges(pD))
    && ges(pG).label==="Stoßfugen-Abdichtung – Gesamtlänge" && ges(pG).ep===null);
  t("A-6 · ohne Wahl / mehrdeutig / ohne Katalog: neutrale Bezeichnung, nichts geraten",
    stk(pos([])).label==="Stoßfugen-Abdichtung 200 mm"
    && stk(pos(["verbrauch-dichtstreifen-200","verbrauch-gipsfaserstreifen-200"])).label==="Stoßfugen-Abdichtung 200 mm"
    && stk(pos(["verbrauch-dichtstreifen-200","verbrauch-gipsfaserstreifen-200"])).status==="mehrdeutig"
    && stk(stuecklistePositionen(w,eg(["verbrauch-gipsfaserstreifen-200"]),null)).label==="Stoßfugen-Abdichtung 200 mm");
  t("A-6 · alle uebrigen Positionen bleiben von der Produktwahl unberuehrt",
    JSON.stringify(pG.filter(p=>p.key!=="dicht_stk"))===JSON.stringify(pD.filter(p=>p.key!=="dicht_stk")));
}
// ---- [P-23]/#94 Baugruppen-Aufloesung am ECHTEN Pfad ------------------------------------
// Gefahren wird der reale Weg: Repo-Vorlage einlesen -> `parseKatalog` -> `buildWall` ->
// `semblaBomItems(w, katalog)` und `stuecklistePositionen(w, eingaben, katalog)`. Verglichen
// wird Position fuer Position gegen den Aufruf OHNE Katalog: die Aufloesung darf die
// ausgewiesene Menge NICHT bewegen (keine Doppelzaehlung, keine erfundene Menge).
{
  const KAT = parseKatalog(readFileSync(new URL("./docs/vorlagen/SEMBLA_Standardkatalog.json",
    import.meta.url), "utf8"));
  const EING = {};   // Mengen haengen nicht an der Produktwahl; Preise sind hier nicht Gegenstand
  const spur = its => JSON.stringify(its.map(it => [it.key, it.mass_mm ?? null,
    it.fertigmass_mm ?? null, it.menge]));

  t("P-23 · Vorlage traegt Katalogformat v2 und die zwei Baugruppen der oberen Ausfuehrung",
    KAT.version === 2 && KAT.sets.length === 2
    && KAT.sets.map(x => x.id).join() === "set-wandabschluss,set-deckenanschluss"
    && KAT.sets[0].name === "Wandabschluss" && KAT.sets[1].name === "Deckenanschluss");
  t("P-23 · die Baugruppe fuehrt je eine Rollenposition mit Menge 1",
    JSON.stringify(KAT.sets[0].positionen)
      === JSON.stringify([{ rolle: "spannplatte", menge: 1 },
                          { rolle: "spannmutter", menge: 1 }]));
  // [P-24]/#95: Die Bauteilliste des Deckenanschlusses ist eine FACHVORGABE (2026-09-08) und steht
  // hier Position fuer Position — Reihenfolge, Verwendungsstelle und Menge je Anschlusspunkt.
  // Spannplatte und Spannmutter stehen in BEIDEN Baugruppen (Mehrfachverwendung, [P-21]).
  t("P-24 · Baugruppe „Deckenanschluss“ fuehrt genau die verbindlich genannten Teile",
    JSON.stringify(KAT.sets[1].positionen)
      === JSON.stringify([{ rolle: "spannplatte", menge: 1 },
                          { rolle: "spannmutter", menge: 1 },
                          { rolle: "dc_winkel_wand", menge: 1 },
                          { rolle: "dc_winkel_decke", menge: 1 },
                          { rolle: "dc_schraube", menge: 2 },
                          { rolle: "dc_scheibe", menge: 2 },
                          { rolle: "dc_anker", menge: 2 },
                          { rolle: "dc_bohrschraube", menge: 2 },
                          { rolle: "dc_scheibe_bohr", menge: 2 }]));

  const ohneSets = { ...KAT, sets: [] };
  // Auch eine Wand mit KOPFBLECH ist dabei: dort gibt es keine Spannplatte und damit keine
  // Baugruppe, die Spannmutter sitzt aber unmittelbar auf dem Blech und bleibt flacher Rest.
  const faelle = [
    ["glatt",   buildWall("set_glatt", 2000, 2600, [])],
    ["tuer",    buildWall("set_tuer", 2500, 2600, [new Opening(5, 11, 0, 10, "tuer")])],
    ["staffel", buildWall("set_staffel", 4500, 2600,
      [new Opening(4, 8, 0, 10, "tuer"), new Opening(12, 16, 4, 9, "fenster")])],
    ["kopfblech", buildWall("set_blech", 2000, 2600, [], null, { top_connection: "blech" })],
  ];
  for (const [nm, w] of faelle) {
    const flach = semblaBomItems(w), auf = semblaBomItems(w, KAT);
    t("P-23 · " + nm + " · Stueckliste mit Baugruppen ist mengengleich (Position fuer Position)",
      spur(flach) === spur(auf));
    t("P-23 · " + nm + " · keine neue und keine verlorene Position",
      flach.length === auf.length && flach.map(x => x.key).join() === auf.map(x => x.key).join());
    // Der Kern der Regel: die Einzelteile stehen je EINMAL, mit exakt der Kernmenge. Seit der
    // Fachauskunft 2026-09-08 sind es ZWEI (Platte und Mutter) — die Unterlegscheibe aus #92
    // gibt es am Wandabschluss nicht und sie darf auch aus der Baugruppe nicht auftauchen.
    t("P-23 · " + nm + " · Spannplatte und Spannmutter je genau einmal, keine Scheibe", (() => {
      const je = k => auf.filter(it => it.key === k);
      return ["spannplatte", "spannmutter"].every(k => je(k).length === 1)
        && je("spannplatte")[0].menge === w.bom.spannplatten
        && je("spannmutter")[0].menge === w.bom.spannmuttern
        && je("unterlegscheibe").length === 0; })());
    // Instanzzahl ausschliesslich aus dem unveraenderten Rechenkern.
    // [P-24]/#95: Die beiden oberen Ausfuehrungen schliessen einander aus — die Zahl der
    // Wandabschluesse ist die der Spannplatten ABZUEGLICH der Anschlusspunkte, die des
    // Deckenanschlusses die Zahl der Anschlusspunkte. Zusammen ergeben sie genau die
    // Spannplatten des Rechenkerns: keine Achse traegt zwei Baugruppen.
    t("P-24 · " + nm + " · Instanzzahlen: Wandabschluss + Deckenanschluss = bom.spannplatten",
      (() => {
        const st = semblaBomSets(w, KAT), dc = w.deckenanschlusspunkte.length;
        const wa = st.instanzen.find(i => i.set === "set-wandabschluss");
        const dz = st.instanzen.find(i => i.set === "set-deckenanschluss");
        return st.instanzen.length === 2
          && wa.feld === "wandabschluesse" && dz.feld === "deckenanschlusspunkte"
          && dz.anzahl === dc && wa.anzahl === Math.max(0, w.bom.spannplatten - dc)
          // Kopfblech: mehr Anschlusspunkte als Platten — dann bleibt es beim Rest, und die
          // Ueberforderung wird eigens gemeldet (s. die Gegenprobe unten).
          && (w.bom.spannplatten >= dc
            ? wa.anzahl + dz.anzahl === w.bom.spannplatten : wa.anzahl === 0); })());
    // Die Einzelteile der Winkelbaugruppe loesen sich auf die flachen Positionen auf, ohne dass
    // sich eine ausgewiesene Menge bewegt — die Aufloesung ist eine Re-Ausdrueckung, keine
    // zweite Mengenquelle ([P-23]).
    t("P-24 · " + nm + " · Deckenanschluss ist aufgeloest, ohne eine Menge zu bewegen", (() => {
      const st = semblaBomSets(w, KAT), dc = w.deckenanschlusspunkte.length;
      const pos = st.positionen.filter(x => x.set === "set-deckenanschluss");
      // T10: die Halterung Seitenverkleidung kennt die Baugruppe erst ab Fassung v8 — in diesem
      // aelteren Katalog bleibt sie flach stehen (mengengleich, s. `spur`).
      return dc > 0 && pos.length === 9
        && DECKENANSCHLUSS_TEILE.filter(tl => tl.key !== "dc_halterung_seitenverkleidung").every(tl => {
          const p2 = pos.find(x => x.key === tl.key);
          return p2 && p2.je_instanz === tl.je_punkt && p2.stueck === tl.je_punkt * dc; })
        && spur(semblaBomItems(w, KAT)) === spur(semblaBomItems(w)); })());
    // Ein Katalog OHNE Baugruppen ergibt bitgenau den Stand ohne Baugruppen.
    t("P-23 · " + nm + " · Katalog ohne Baugruppen = Stand ohne Baugruppen (bitgenau)",
      JSON.stringify(semblaBomItems(w, ohneSets)) === JSON.stringify(flach));
    t("P-23 · " + nm + " · ohne Katalog bleibt der Rueckgabewert bitgleich",
      JSON.stringify(semblaBomItems(w)) === JSON.stringify(flach));
    // Derselbe Weg durch `stuecklistePositionen` — Modul 4 und der zentrale Export.
    const pMit = stuecklistePositionen(w, EING, KAT), pOhne = stuecklistePositionen(w, EING, ohneSets);
    // `stuecklistePositionen` fuehrt kein `mass_mm` mit (nur `fertigmass_mm`) — verglichen
    // werden deshalb Schluessel, Fertigmass und Menge.
    const spurP = its => JSON.stringify(its.map(it => [it.key, it.fertigmass_mm ?? null, it.menge]));
    t("P-23 · " + nm + " · stuecklistePositionen reicht den Katalog durch und bleibt mengengleich",
      spurP(pMit) === spurP(pOhne)
      && spurP(pMit) === spurP(flach.filter(it => !["latte", "verbinder", "beplankung"].includes(it.key))));
  }

  // Kopfblech-Gegenprobe: keine Baugruppe, die Spannmutter bleibt trotzdem vollstaendig stehen.
  {
    const w = faelle[3][1], st = semblaBomSets(w, KAT);
    const mu = semblaBomItems(w, KAT).find(it => it.key === "spannmutter");
    // [P-24]: Eine Wand mit Kopfblech hat oben KEINE Spannplatte, traegt nach [A-26] aber
    // trotzdem Anschlusspunkte. Der Deckenanschluss fordert dann mehr Platten, als der
    // Rechenkern fuehrt — die ausgewiesene Menge bleibt die gerechnete (0), die Abweichung wird
    // BENANNT, und es wird weder eine Platte erfunden noch eine weggerechnet.
    t("P-23 · Kopfblech: kein Wandabschluss, Spannmutter bleibt flacher Rest",
      w.bom.spannplatten === 0
      && st.instanzen.find(i => i.set === "set-wandabschluss").anzahl === 0
      && st.instanzen.find(i => i.set === "set-deckenanschluss").anzahl
         === w.deckenanschlusspunkte.length
      && mu.menge === w.bom.spannmuttern && mu.menge > 0);
    t("P-24 · Kopfblech: Ueberforderung der Spannplatte wird benannt, nichts erfunden", (() => {
      const pl = semblaBomItems(w, KAT).find(it => it.key === "spannplatte");
      return pl.menge === 0 && st.meldungen.length === 1
        && /spannplatte/.test(st.meldungen[0]) && /gerechnete/.test(st.meldungen[0]); })());
  }

  // Unbekannte Verwendungsrolle: BENANNT gemeldet, und keine Position bekommt eine geratene
  // Menge — die Liste bleibt die ohne Baugruppen.
  {
    const w = faelle[0][1];
    const kaputt = { ...KAT, sets: [{ id: "set-wandabschluss", name: "Wandabschluss",
      positionen: [{ rolle: "gibtsnicht", menge: 1 }, { rolle: "spannplatte", menge: 1 }] }] };
    const st = semblaBomSets(w, kaputt);
    t("P-23 · unbekannte Verwendungsrolle wird benannt gemeldet",
      st.meldungen.length === 1 && /gibtsnicht/.test(st.meldungen[0])
      && /keine Position/.test(st.meldungen[0]));
    t("P-23 · unbekannte Rolle erzeugt keine geratene Menge und keine Position",
      st.positionen.length === 1 && st.positionen[0].key === "spannplatte"
      && spur(semblaBomItems(w, kaputt)) === spur(semblaBomItems(w)));
    // Eine Baugruppe ohne bekannte Instanzquelle bleibt unaufgeloest — und wird gesagt.
    const fremd = { ...KAT, sets: [{ id: "set-irgendwas", name: "Irgendwas",
      positionen: [{ rolle: "spannplatte", menge: 1 }] }] };
    const stF = semblaBomSets(w, fremd);
    t("P-23 · Baugruppe ohne bekannte Instanzquelle: gemeldet, nichts geraten",
      stF.instanzen.length === 0 && stF.positionen.length === 0
      && stF.meldungen.length === 1 && /Irgendwas/.test(stF.meldungen[0])
      && JSON.stringify(semblaBomItems(w, fremd)) === JSON.stringify(semblaBomItems(w)));
    // Fordert eine Baugruppe mehr, als der Rechenkern fuehrt: die gerechnete Menge gilt.
    const zuviel = { ...KAT, sets: [{ id: "set-wandabschluss", name: "Wandabschluss",
      positionen: [{ rolle: "spannplatte", menge: 30 }] }] };
    t("P-23 · Ueberforderung: ausgewiesen bleibt die gerechnete Menge, Abweichung benannt", (() => {
      const st2 = semblaBomSets(w, zuviel);
      const pl = semblaBomItems(w, zuviel).find(it => it.key === "spannplatte");
      return pl.menge === w.bom.spannplatten && st2.meldungen.length === 1
        && /gerechnete/.test(st2.meldungen[0]); })());
  }
}

// [P-18] Kopplungsmutter Stangenstoß / Fuß (Entscheid 2026-10, Fachgespräch 2026-09-28): zwei
// Positionen, EINE Rolle — beide werden über die Auswahl der Rolle `kupplung` bepreist, die
// Summe aus Menge und Gesamtpreis bleibt die der früheren Sammelzeile. Gefahren über den realen
// Weg (Repo-Vorlage -> parseKatalog -> stuecklistePositionen), den Modul 4 und Export nutzen.
{
  const KAT = parseKatalog(readFileSync(new URL("./docs/vorlagen/SEMBLA_Standardkatalog-v5.json",
    import.meta.url), "utf8"));
  const EING = { planung: { produkte: { rollen: { kupplung: ["verbrauch-kopplungsmutter"] } } } };
  const w = buildWall("kuppl", 2000, 2600, []);
  const ps = stuecklistePositionen(w, EING, KAT);
  const st = ps.filter(p => p.key === "kupplung"), fu = ps.filter(p => p.key === "kupplung_fuss");
  t("P-18 · Stoß- und Fußmutter: je eine Zeile mit getrennter Menge",
    st.length === 1 && fu.length === 1
    && st[0].menge === w.bom.verbindungsmuttern && fu[0].menge === w.bom.kopplungsmuttern_basis
    && st[0].menge > 0 && fu[0].menge > 0);
  t("P-18 · beide Zeilen über die Rolle `kupplung` bepreist (dasselbe Produkt)",
    st[0].status === "ok" && fu[0].status === "ok" && st[0].ep === 0.65 && fu[0].ep === 0.65
    && st[0].produktId === "verbrauch-kopplungsmutter" && fu[0].produktId === "verbrauch-kopplungsmutter"
    && st[0].bepreisbar && fu[0].bepreisbar);
  t("P-18 · Summe aus Menge und Preis unverändert gegenüber der Sammelzeile",
    st[0].menge + fu[0].menge === w.bom.verbindungsmuttern + w.bom.kopplungsmuttern_basis
    && Math.abs(st[0].gp + fu[0].gp
      - (w.bom.verbindungsmuttern + w.bom.kopplungsmuttern_basis) * 0.65) < 1e-9);
  t("P-18 · `kupplung_fuss` ist keine eigene Katalogrolle",
    !KAT.produkte.some(p => (p.rollen || []).includes("kupplung_fuss")));
  // Ohne Stangenstoß (Wand nicht höher als eine Stange) gibt es keine vorkonfektionierte
  // Mutter: die Zeile entfällt ganz, statt mit Menge 0 eine Einbaustelle zu behaupten.
  const kurz = buildWall("kurz", 1000, 800, []);
  const pk = stuecklistePositionen(kurz, EING, KAT);
  t("P-18 · Menge 0 am Stangenstoß ⇒ keine Zeile, Fußmutter bleibt",
    kurz.bom.verbindungsmuttern === 0 && !pk.some(p => p.key === "kupplung")
    && pk.filter(p => p.key === "kupplung_fuss").length === 1
    && pk.find(p => p.key === "kupplung_fuss").menge === kurz.bom.kopplungsmuttern_basis
    && pk.find(p => p.key === "kupplung_fuss").status === "ok");
}

console.log(`\n${pass} ok, ${fail} fail`);
process.exit(fail?1:0);
