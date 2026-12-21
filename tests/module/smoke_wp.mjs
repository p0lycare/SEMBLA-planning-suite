// Smoke-Test Modul 1 (docs/wandplanung.html): evaluiert das klassische App-Skript unter
// einem DOM-Mock. Rechenkern/Engine/Katalog werden — wie im Browser via window.SEMBLA —
// aus docs/shared/ importiert und vor __wpInit() bereitgestellt.
//
// Storage ist die ECHTE Schicht (docs/shared/storage.js) auf einem localStorage-Mock: nur so
// lassen sich das Auto-Speichern, die wandbezogene Produktauswahl (Issue #35) und deren
// Fortbestand ueber einen Reload (erneutes __wpInit()) am echten Datenpfad pruefen.
import { readFileSync } from "node:fs";
// #140: kurzer Fingerabdruck der gezeichneten Ansicht — Einfrieren der 200-mm-Referenz.
import { createHash } from "node:crypto";
const hash140=t=>createHash("sha256").update(String(t)).digest("hex").slice(0,16);
import { buildWall, Opening, GRID, COURSE, wirksameZwischenpunkte,
         // #136: der BENANNTE Grund der abgewiesenen Hoehe — Modul 1 zeigt ihn an.
         AUSGLEICH_KONFLIKT, hoehenZerlegung,
         // #140: die kanonischen Lagenkanten — PRUEFMASSSTAB der z-Koordinaten der Ansicht.
         wandLagenKanten } from "../../docs/shared/sembla-core.js";
import { autoAuslegung, nachweisPruefen } from "../../docs/shared/sembla-engine.js";

class MemStorage {
  constructor(){ this.m = new Map(); }
  getItem(k){ return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k,v){ this.m.set(k, String(v)); }
  removeItem(k){ this.m.delete(k); }
}
globalThis.localStorage = new MemStorage();

const html=readFileSync(new URL("../../docs/wandplanung.html", import.meta.url),"utf8");
const script=html.match(/<script>([\s\S]*?)<\/script>/)[1];   // das klassische (attributlose) Skript
class El{constructor(id){this.id=id;this.value=undefined;this.textContent='';this._h='';this.style={setProperty(k,v){this[k]=v;}};this.listeners={};this._tb=null;this.checked=false;this.dataset={};
  // #144/#145: der Accessibility-Baustein arbeitet ueber Attribute (aria-label,
  // aria-describedby, aria-invalid, aria-pressed, role, inert). Das Double fuehrt sie
  // deshalb wirklich mit — sonst liefe die gepruefte Logik an der echten Seite vorbei.
  this.attrs={}; this.parentNode=null; this.isConnected=true; this._kinder=[]; this._qs={};
  this.disabled=false; this.hidden=false;}
  addEventListener(e,f){(this.listeners[e]||(this.listeners[e]=[])).push(f);}
  // Ereignisobjekt darf vom Test gestellt werden (delegierte Hoerer auf gerenderten Elementen).
  dispatch(e,ev){(this.listeners[e]||[]).forEach(f=>f(ev||{target:this}));}
  setAttribute(n,v){ this.attrs[n]=String(v); if(n==='id'){ this.id=String(v); document._e[String(v)]=this; } }
  getAttribute(n){ return Object.prototype.hasOwnProperty.call(this.attrs,n)?this.attrs[n]:null; }
  removeAttribute(n){ delete this.attrs[n]; }
  hasAttribute(n){ return Object.prototype.hasOwnProperty.call(this.attrs,n); }
  insertBefore(k){ k.parentNode=this; this._kinder.push(k); return k; }
  removeChild(k){ const i=this._kinder.indexOf(k); if(i>=0){ this._kinder.splice(i,1); k.parentNode=null; k.isConnected=false; } return k; }
  remove(){ if(this.parentNode) this.parentNode.removeChild(this); this.isConnected=false; }
  focus(){ document.activeElement=this; }
  // Anzeigerechteck: standardmaessig deckungsgleich mit dem viewBox (1000 breit, Hoehe offen ->
  // die Abbildung faellt auf die viewBox-Hoehe zurueck). Der #106-Abschnitt setzt `_rect`
  // ausdruecklich auf ein Rechteck mit Rand, Zoom und abweichendem Seitenverhaeltnis.
  getBoundingClientRect(){ return this._rect || {left:0,width:1000}; } get innerHTML(){return this._h;}
  // Wie im Browser: innerHTML setzt auch den Textinhalt (Tags weg, Entitaeten aufgeloest) —
  // seit [P-25] zeichnet Modul 1 die Warnliste als Zeilen mit Knoepfen statt als Text.
  set innerHTML(v){this._h=v; this.textContent=String(v).replace(/<[^>]*>/g,'').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&amp;/g,'&');}
  // Der Reparaturdialog baut seinen Inhalt per innerHTML und greift danach ueber
  // Selektoren darauf zu. Das Double kann kein HTML parsen — es liefert je Selektor
  // DASSELBE Ersatzelement zurueck, damit Behandler und Fokus auf demselben Knoten
  // landen wie im Browser.
  querySelector(s){ if(s==='tbody'){ if(!this._tb)this._tb=new El('tb'); return this._tb;}
    if(!this._qs[s]){ const e=new El('x'); e.parentNode=this; this._qs[s]=e; } return this._qs[s]; }
  querySelectorAll(){return [];} appendChild(k){ if(k){ k.parentNode=this; this._kinder.push(k); } return k; } }
const dv={len:'2.00',hgt:'2600',sideVorne:'fassade',sideHinten:'innenausbau',qk:'1.00',gammaQ:'1.50',modus:'auto',spacing:'3',force:'60',fcd:'20',cfd:'0.60',rho:'14',blechCm:'100',topConn:'blech',abdichtung:'nicht_abgedichtet',brandklasse:'F0'};
const document={_e:{},activeElement:null,
  getElementById(id){let e=this._e[id];if(!e){e=this._e[id]=new El(id);if(id in dv)e.value=dv[id];}return e;},
  createElement(){return new El('_');},
  querySelector(){return null;},
  // Der Baustein sperrt den Hintergrund ueber `[data-ax-hintergrund]`; im Double stehen
  // die Bereiche als angelegte Elemente bereit.
  querySelectorAll(sel){ if(!/data-ax-hintergrund/.test(String(sel))) return [];
    return Object.values(this._e).filter(e=>e.hasAttribute&&e.hasAttribute('data-ax-hintergrund')); },
  head:{appendChild(){}}};
// Ein echtes Body-Element: der Reparaturdialog haengt sich dort ein, und die
// Beschreibungsknoten des Bausteins landen dort, wo eine Zeile keinen Elternknoten hat.
document.body=new El('body');
globalThis.document=document;
// #145 Die Hintergrundbereiche stehen im Markup als `data-ax-hintergrund`; das Double liest
// kein HTML und bekommt sie deshalb hier — gegen das Markup geprueft wird unten.
document.getElementById('app').setAttribute('data-ax-hintergrund','');
globalThis.window={print:()=>{globalThis.__p=true;},
  _h:{}, addEventListener(e,f){(this._h[e]||(this._h[e]=[])).push(f);},
  dispatch(e,ev){(this._h[e]||[]).forEach(f=>f(ev||{}));}}; globalThis.alert=()=>{};

const store = await import("../../docs/shared/storage.js");
const KAT = await import("../../docs/shared/sembla-katalog.js");
// #144/#145 Der gemeinsame Accessibility-Baustein und der gemeinsame Reparaturdialog —
// beide gebunden wie im Browser, damit die ECHTE Namens- und Dialoglogik geprueft wird.
const AX = await import("../../docs/shared/sembla-ax.js");
const REP = await import("../../docs/shared/sembla-reparatur.js");
// Farbschluessel des Zuschnitts ([D-4]): Modul 1 fuehrt keine eigenen Hex-Werte, sondern
// bezieht ihn — wie Modul 5/7 — aus sembla-montage.js.
const MONT = await import("../../docs/shared/sembla-montage.js");
const AN = await import("../../docs/shared/sembla-anschluss.js");
const OEF = await import("../../docs/shared/sembla-oeffnung.js");
// Stuecklistenpositionen fuer den Realpfad-Nachweis der Bodenblech-Bepreisung ([A-10]/[P-14]).
const BOM = await import("../../docs/shared/sembla-bom.js");
// #130: die eine Rollenliste des Vorspann-Eingangssatzes — wie im Browser aus
// sembla-wandanlage.js gebunden (Modul 1 liest sie fuer die masswirksame Vorbelegung).
const { ROLLE_RECHNUNG, ausgleichSteinHoehen } = await import("../../docs/shared/sembla-wandanlage.js");
// #112: das Blatt von Modul 7 — nur zum QUERVERGLEICH. Modul 1 zieht daraus nichts; geprueft
// wird, dass beide Ansichten derselben Wand dieselbe Zahl weisser Haarlinien zeigen und
// dieselbe Breite benutzen (stangenbreit, das lokale Doppelmass, [P-6]/[D-4]).
const ZEICH = await import("../../docs/shared/sembla-zeichnung.js");
// Aktives Element ist in Modul 0 angelegt worden (inkl. Wandtyp) — Modul 1 legt selbst KEINS an.
// Der Leerfall wird am Ende separat geprüft.
const startWand=Object.assign(buildWall('Wand A',2000,2600,[]),{wandtyp:'ohne_wind'});
const idA=store.speichere('Wand A', startWand); store.setzeAktiv(idA);
globalThis.window.SEMBLA={ buildWall, Opening, GRID, COURSE, autoAuslegung, nachweisPruefen, store, KAT,
  AX, oeffneReparatur: REP.oeffneReparatur,
  ROLLE_RECHNUNG, AUSGLEICH_KONFLIKT, ausgleichSteinHoehen, hoehenZerlegung,
  STUECK_FARBE: MONT.STUECK_FARBE, STUECK_LABEL: MONT.STUECK_LABEL,
  stueckFarbe: MONT.stueckFarbe, stangenStuecke: MONT.stangenStuecke,
  // [D-4] Farbrang der Standardlaengen und Stangenlegende — dieselbe Quelle wie Modul 5/7.
  stangenFarbFolge: MONT.stangenFarbFolge, stangenLegende: MONT.stangenLegende,
  // #91: der EINE Zeichenweg des Bodenblechs — Modul 1 zeigt damit dieselbe reale
  // Teilfolge und dieselben Stossmarken wie Modul 5 und Modul 7 ([A-10]/[D-4]).
  bodenblechSvg: MONT.bodenblechSvg,
  // #97: dieselbe Teilfolge und derselbe Klartext fuer die Zuschnittlegende — sie nennt
  // genau die Marken, die `bodenblechSvg()` zeichnet ([D-4]).
  bodenblechTeile: MONT.bodenblechTeile, bodenblechStoesse: MONT.bodenblechStoesse,
  BLECHSTOSS: MONT.BLECHSTOSS, BLECH_SONDER: MONT.BLECH_SONDER,
  // #138: die kanonischen Bodenblech-Aussparungen und ihr Darstellungsschluessel — dieselbe
  // Quelle, aus der Modul 5 und Modul 7 die Luecken zeichnen ([A-28]/[D-4]).
  bodenblechAussparungen: MONT.bodenblechAussparungen, AUSSPARUNG: MONT.AUSSPARUNG,
  // [A-32]/R03: Blech der Partnerwand unter einer Verzahnung am Wandende.
  bodenblechLeereLuecken: MONT.bodenblechLeereLuecken, bodenblechVerzahnung: MONT.bodenblechVerzahnung,
  PARTNERBLECH: MONT.PARTNERBLECH,
  // [D-11] Kennzeichnung der Wandenden — dieselbe Ableitung wie Modul 7.
  anschlussAusSpeicher: AN.anschlussAusSpeicher, widerspruecheAusSpeicher: AN.widerspruecheAusSpeicher, HINWEIS_NUMMER: AN.HINWEIS_NUMMER,
  WANDENDE_FUGE: AN.WANDENDE_FUGE,
  // [D-3] Kennfarbe und Hoehenketten der Oeffnungen — dieselbe Quelle wie Modul 7.
  OEFFNUNG_FARBE: OEF.OEFFNUNG_FARBE, oeffnungsKetten: OEF.oeffnungsKetten,
  // [A-14]/#93: Symbol, Kennfarbe und Klartext des Einlegeblechs kommen — wie der
  // Zuschnittschluessel — aus sembla-montage.js; die wirksamen Punkte aus dem Rechenkern.
  ZWISCHENPUNKT: MONT.ZWISCHENPUNKT, zwischenpunktSvg: MONT.zwischenpunktSvg,
  // [P-24]/[D-10]/#95: ebenso Symbol, Kennfarbe und Klartext des Deckenanschlusses; die
  // Anschlusspunkte selbst kommen aus dem Rechenkern.
  DECKENANSCHLUSS: MONT.DECKENANSCHLUSS, deckenanschlussSvg: MONT.deckenanschlussSvg,
  // T10 [A-35]/[D-12]: Ableitung, Kennfarbe und Symbol des Winkels Seitenanschluss.
  SEITENANSCHLUSS: MONT.SEITENANSCHLUSS, seitenanschlussSvg: MONT.seitenanschlussSvg,
  seitenanschlussWinkel: MONT.seitenanschlussWinkel,
  // [A-20]…[A-24]/#97: ebenso Marke, Kennfarbe und Klartext des Ausgleichspunkts; die Punkte
  // selbst kommen aus dem Rechenkern, Modul 1 zeichnet sie DAUERHAFT ueber diese eine Funktion.
  AUSGLEICHSPUNKT: MONT.AUSGLEICHSPUNKT, ausgleichspunktSvg: MONT.ausgleichspunktSvg,
  // #110: Symbolgeometrie und Kennfarben der Spannkomponenten (Mutter, Kopplungsmutter,
  // Spannplatte) — dieselbe Quelle, aus der Modul 7 zeichnet; Modul 1 fuehrt dafuer keine
  // eigene Geometrie und keine lokalen Hex-Werte mehr.
  // #106: die Symbolmasse stehen fest in Papier-mm; `SPANN_EINHEIT.ansicht` ist der Faktor
  // auf viewBox-Einheiten. `schraubeSvg` ist die Schraube am Wandfuss ([A-19]/#97).
  // `SPANN_MM` liefert den realen Stangendurchmesser (#121), aus dem Stange und — seit dem
  // AGW-Termin vom 2026-09-28 — die weisse Haarlinie am Stangenstoss ihre Breite beziehen.
  SPANN_FARBE: MONT.SPANN_FARBE, SPANN_EINHEIT: MONT.SPANN_EINHEIT, SPANN_MM: MONT.SPANN_MM,
  mutterSvg: MONT.mutterSvg,
  kopplungsmutterSvg: MONT.kopplungsmutterSvg, spannplatteSvg: MONT.spannplatteSvg,
  schraubeSvg: MONT.schraubeSvg,
  // #140: die kanonischen Lagenkanten und die eine Umrechnung Reihenzahl -> Hoehe —
  // dieselben Funktionen, aus denen Modul 7 seine z-Koordinaten bezieht ([D-4]).
  wandLagenKanten, lagenOberkanteMm: MONT.lagenOberkanteMm,
  wirksameZwischenpunkte,
  // [P-25] Prüfhinweise und Prüfvermerke — der gemeinsame Baustein, wie im Browser.
  PH: await import("../../docs/shared/sembla-pruefhinweise.js"),
  // T114 Prüfleiste — wie im Browser.
  PL: await import("../../docs/shared/sembla-pruefleiste.js") };

eval(script);
globalThis.window.__wpInit();
const WP=globalThis.window.__wp;

const checks=[]; const ok=(n,c)=>checks.push([n,!!c]);

/**
 * Laenge der Wand aendern — seit Issue #56 NICHT mehr ueber Modul 1: das Feld `len`
 * ist dort nur noch Anzeige und hat keinen Ereignishoerer mehr. Im Betrieb rechnet
 * der GESCHOSSEDITOR das Wandelement mit der neuen Rasterlaenge neu und speichert es;
 * Modul 1 laedt diesen Stand. Genau diesen Weg nimmt der Helfer, damit die folgenden
 * Pruefungen keinen Bedienweg benutzen, den es im Produkt nicht mehr gibt.
 */
function setzeLaenge(mm){
  const el=store.holeElement(store.aktivId());
  const we=el?el.wandelement:WP.RESULT.wandelement;
  const neu=Object.assign(buildWall(we.name, mm, we.height_mm, [], we.sides, we.prestress, []),
    {wandtyp:we.wandtyp});
  if(el) store.speichere(el.name, neu, el.id);
  WP.applyWand(neu);
}
// Mit aktivem Element rechnet Modul 1 direkt beim Laden.
ok('aktives Element geladen -> Auslegung läuft, konvergiert', WP.RESULT && WP.RESULT.status==='konvergiert');
// Issue #6 (M2): Modul 1 wählt keinen Wandtyp, führt den des Elements aber unverändert mit —
// auch über den kompletten Neuaufbau durch buildWall() hinweg.
ok('kein Wandtyp-Eingabefeld in Modul 1', !/id="wandtyp"/.test(html));
ok('Wandtyp aus dem Wandelement mitgeführt', WP.RESULT.wandelement.wandtyp==='ohne_wind');
WP.run();
ok('Wandtyp überlebt erneuten Neuaufbau', WP.RESULT.wandelement.wandtyp==='ohne_wind');
ok('Wandbild + Stränge', (document.getElementById('plan').innerHTML.match(/<rect/g)||[]).length>5 && document.getElementById('plan').innerHTML.includes('#1f6feb'));
// Das Slicing muss SICHTBARES Feedback in der Wandansicht sein ([Z-2]/[Z-3]/[Z-6]):
// nicht ein Strich je Strang, sondern ein Strich je realem Stueck plus Kopplungsmarken.
ok('Wandansicht zeichnet die einzelnen Stuecke, nicht einen Strich je Strang', (()=>{
  const svg=document.getElementById('plan').innerHTML;
  const w=WP.RESULT.wandelement;
  const stuecke=w.tension_columns.flatMap(c=>c.segments).flatMap(g=>g.stuecke||[]);
  const kopplungen=w.tension_columns.flatMap(c=>c.segments)
    .reduce((a,g)=>a+Math.max(0,(g.stuecke||[]).length-1),0);
  // Seit #121 ist die Strichstaerke der Stange der reale Durchmesser mal dem Ansichtsmasstab
  // (`SPANN_MM.rod_d_mm * ansichtSc()`, Untergrenze `rod_d_min`) statt der festen 2,4 — gezaehlt
  // wird deshalb gegen diesen einen Wert und nicht gegen eine im Test eingefrorene Zahl.
  const swSoll=Math.max(MONT.SPANN_MM.rod_d_min*MONT.SPANN_EINHEIT.ansicht,
    MONT.SPANN_MM.rod_d_mm*WP.ansichtSc());
  const striche=(svg.match(new RegExp('stroke="#1f6feb" stroke-width="'+swSoll+'"','g'))||[]).length;
  // Seit #110 ist die Kopplungsmarke die KOPPLUNGSMUTTER (Zylinder in Seitenansicht) statt
  // eines Querstrichs. Die Klasse `kop` trennt sie unveraendert vom Legendenmuster. Seit #97
  // traegt AUCH der Fussanschluss eine Kopplungsmutter ([A-19]) — die Aussage bleibt: genau
  // eine Marke je Kopplung, plus genau eine je Fuss.
  const fuesse=w.tension_columns.flatMap(c=>c.segments)
    .filter(g=>(g.anker_unten||(g.z0_mm===0?'bodenblech':'spannplatte'))==='bodenblech').length;
  const marken=(svg.match(/<rect class="kop"/g)||[]).length;
  return stuecke.length>w.tension_columns.length      // es gibt ueberhaupt mehrere Stuecke
    && striche===stuecke.filter(p=>p.art==='standard').length
    && fuesse>0 && marken===kopplungen+fuesse; })());
// Issue #63: Die Legende liegt in einem EIGENEN DOM-Bereich unterhalb der Ansicht — im SVG hat sie
// den Kopfraum belegt und dort Reststueck-Ueberstand, Kopfblech und Bemassung ueberdeckt.
const zleg=()=>document.getElementById('zLegende').innerHTML;
ok('[#63] Legendenbereich liegt ausserhalb des Plan-SVG (eigenes Element im Markup)',
  /id="zLegende"/.test(html) && /<svg id="plan"[\s\S]*?id="zLegende"/.test(html));
ok('[#63] Legende benennt den Zuschnitt im eigenen Bereich',
  /Zuschnitt:/.test(zleg()) && /Gewindestange \d+ mm/.test(zleg()));
ok('[#63] kein Legendentext mehr innerhalb von plan.innerHTML', (()=>{
  const svg=document.getElementById('plan').innerHTML;
  return !/Zuschnitt:/.test(svg) && !/Kopplung/.test(svg)
    && !svg.includes(MONT.STUECK_LABEL.standard) && !/Gewindestange \d+ mm/.test(svg); })());
// [D-4]: EIN Farbschluessel fuer Modul 1/5/7 — Modul 1 fuehrt keine eigenen Hex-Werte
// und keine eigenen Klartexte der Stueckarten mehr.
ok('Zuschnitt-Farben/-Texte kommen aus sembla-montage.js (keine lokalen Werte)',
  /STUECK_FARBE/.test(html) && /STUECK_LABEL/.test(html) && /sembla-montage\.js/.test(html)
  && !/C_SOND|C_REST/.test(html)
  && !new RegExp(MONT.STUECK_FARBE.sonder+'|'+MONT.STUECK_FARBE.rest).test(html));
ok('Legende nutzt genau die geteilten Farben/Texte aus sembla-montage.js', (()=>{
  const L=zleg();
  return L.includes(MONT.STUECK_FARBE.standard) && /Gewindestange \d+ mm/.test(L); })());
// Nur TATSAECHLICH vorhandene Stueckarten — und die Kopplung sichtbar gekennzeichnet.
// Gleichheit in BEIDE Richtungen und fuer ALLE DREI Arten — auch die Standardlaenge wird nur
// genannt, wenn sie wirklich vorkommt (kein Sonderfall „Standard immer“).
/** Vorkommende Standardlaengen einer Wand (absteigend). */
const wandStd=w=>[...new Set(w.tension_columns.flatMap(c=>c.segments).flatMap(g=>g.stuecke||[])
  .filter(p=>p.art==='standard').map(p=>p.len_mm))].sort((a,b)=>b-a);
const legendeStimmt=()=>{
  const L=zleg(), w=WP.RESULT.wandelement;
  const alle=w.tension_columns.flatMap(c=>c.segments).flatMap(g=>g.stuecke||[]);
  const hat=a=>alle.some(p=>p.art===a);
  for(const a of ['sonder','rest']){
    if(L.includes(MONT.STUECK_LABEL[a])!==hat(a)) return false;          // Text genau bei Vorkommen
    if(L.includes(MONT.STUECK_FARBE[a])!==hat(a)) return false;          // Farbe genau bei Vorkommen
  }
  // [D-4] seit 2026-10-07: je vorkommende Standardlaenge GENAU ein Eintrag mit ihrer Laenge —
  // keine zusaetzliche, keine fehlende.
  const std=[...new Set(alle.filter(p=>p.art==='standard').map(p=>p.len_mm))].sort((a,b)=>b-a);
  const genannt=[...L.matchAll(/Gewindestange (\d+(?:,\d+)?) mm/g)].map(m=>+m[1].replace(',','.'))
    .sort((a,b)=>b-a);
  if(JSON.stringify(std)!==JSON.stringify(genannt)) return false;
  return alle.length>0 && /Kopplung/.test(L);
};
ok('[#63] Legende nennt genau die vorhandenen Stueckarten plus Kopplung', legendeStimmt());
// ---- Issue #110/#106/#97: Spannkomponenten in der Wandansicht ([D-4]/[A-19]) --------
// Geprueft wird die GERENDERTE Wandansicht am echten Speicherpfad: die Symbole muessen aus
// der gemeinsamen Quelle kommen (Formgleichheit mit Modul 7), die Kopplungsmutter messbar
// laenger sein als die normale Mutter, alle Symbolmasse FEST und damit von der Wandlaenge
// unabhaengig (#106), die Fussfolge Schraube/Blech/Kopplungsmutter richtig ([A-19]/#97) —
// und Modul 1 darf fuer diese Bauteile keine eigene Geometrie und keine Hex-Werte fuehren.
{
  const svg=()=>document.getElementById('plan').innerHTML;
  const w=()=>WP.RESULT.wandelement;
  const E=MONT.SPANN_EINHEIT.ansicht, MM=MONT.SPANN_MM;
  const hoehen=re=>[...svg().matchAll(re)].map(m=>+m[1]);
  const RE_KOP=/<rect class="kop" x="[-\d.]+" y="[-\d.]+" width="[-\d.]+" height="([-\d.]+)"/g;
  // Ohne Klasse und in Mutterfarbe: die kurzen Spannmuttern UND die beiden Schraubenzylinder.
  const RE_MUT=new RegExp('<rect x="[-\\d.]+" y="([-\\d.]+)" width="([-\\d.]+)" height="([-\\d.]+)"'
    +' fill="'+MONT.SPANN_FARBE.mutter+'"','g');
  const mutRects=()=>[...svg().matchAll(RE_MUT)].map(m=>({y:+m[1],b:+m[2],h:+m[3]}));
  // Seit 2026-10-07 trägt die Schraube ihre EIGENE Kennfarbe (`SPANN_FARBE.schraube`).
  const RE_SCHR=new RegExp('<rect x="[-\\d.]+" y="([-\\d.]+)" width="([-\\d.]+)" height="([-\\d.]+)"'
    +' fill="'+MONT.SPANN_FARBE.schraube+'"','g');
  const schrRects=()=>[...svg().matchAll(RE_SCHR)].map(m=>({y:+m[1],b:+m[2],h:+m[3]}));
  ok('[#110] keine Kreisdarstellung der Spannkomponenten mehr in der Wandansicht', (()=>{
    // Kreise gibt es nur noch als BEDIENGRIFFE (#106) — die tragen `cursor:grab/copy`.
    const s=svg(); const kreise=[...s.matchAll(/<circle[^>]*>/g)].map(m=>m[0]);
    return kreise.every(c=>/cursor:(grab|copy)/.test(c)); })());
  ok('[#106] Mutter und Kopplungsmutter sind reine Rechtecke ohne Stirnkanten (keine Serifen)',
    hoehen(RE_KOP).length>0 && mutRects().length>0
    && svg().includes(MONT.SPANN_FARBE.mutter)
    // Die Serifen aus #110 waren `<line>`-Paare in der Mutterfarbe — es darf keins mehr geben.
    && !new RegExp('<line[^>]*stroke="'+MONT.SPANN_FARBE.mutter+'"').test(svg()));
  // Verhaeltnispruefung gegen die GETEILTE Quelle statt gegen zufaellig mitgezeichnete
  // Muttern: welche Anschlussarten diese Wand gerade hat, entscheidet das Wandelement, nicht
  // die Symbolpruefung. Die Aussage von #110 bleibt: messbar laenger, Faktor 2,5.
  ok('[#110] die gezeichnete Kopplungsmutter ist 2,5x so hoch wie das Muttersymbol',
    (()=>{ const k=hoehen(RE_KOP);
      const hM=+/height="([-\d.]+)"/.exec(MONT.mutterSvg(0,0,E))[1];
      return k.length>0 && hM>0 && k.every(h=>Math.abs(h/hM-2.5)<1e-6); })());
  ok('[#106] die Symbolhoehen sind die FESTEN Papier-mm, kein Vielfaches der Lagenhoehe',
    (()=>{ const kop=hoehen(RE_KOP);
      return kop.length>0 && kop.every(h=>Math.abs(h-MM.kupplung_h*E)<1e-6); })());
  // Jede Marke muss BYTEGLEICH die der geteilten Funktion sein — nachgerechnet mit derselben
  // Abbildung, die die Ansicht benutzt (pad 46, sc aus der Wandlaenge, y von unten).
  ok('[#110] jede Kopplungsmarke ist bytegleich die der geteilten Funktion', (()=>{
    const wd=w(), sc=WP.ansichtSc(), hPx=wd.height_mm*sc;
    const X=v=>46+v*sc, Y=v=>46+(hPx-v*sc);
    const s=svg(); let n=0;
    for(const col of wd.tension_columns) for(const g of col.segments){
      const st=MONT.stangenStuecke(wd,g);
      for(let i=0;i<st.length-1;i++){
        const soll=MONT.kopplungsmutterSvg(X(col.x_mm),Y(st[i].z1_mm),E,{klasse:'kop'});
        if(!s.includes(soll)) return false;
        n++;
      }
    }
    return n>0; })());
  // ---- Fussfolge Schraube / Bodenblech / Kopplungsmutter ([A-19], #97) ----------------
  ok('[#97] am Fuss steht die KOPPLUNGSMUTTER, nicht die normale Mutter', (()=>{
    const wd=w(), sc=WP.ansichtSc(), hPx=wd.height_mm*sc;
    const X=v=>46+v*sc, Y=v=>46+(hPx-v*sc);
    let n=0;
    for(const col of wd.tension_columns) for(const g of col.segments){
      const au=g.anker_unten||(g.z0_mm===0?'bodenblech':'spannplatte');
      if(au!=='bodenblech') continue;
      const soll=MONT.kopplungsmutterSvg(X(col.x_mm),Y(g.z0_mm),E,{klasse:'kop',auf:true});
      if(!svg().includes(soll)) return false;
      n++;
    }
    return n>0; })());
  ok('[#97] sie LIEGT AUF dem Spannblech unten, statt halb darin zu stecken', (()=>{
    const wd=w(), sc=WP.ansichtSc(), hPx=wd.height_mm*sc;
    const y0=46+hPx;   // Y(0) = Oberkante Spannblech unten = Steinunterkante
    // Alle Kopplungsmarken am Fuss muessen vollstaendig OBERHALB von Y(0) liegen (kleineres y).
    const fuss=[...svg().matchAll(/<rect class="kop" x="[-\d.]+" y="([-\d.]+)" width="[-\d.]+" height="([-\d.]+)"/g)]
      .map(m=>({y:+m[1],h:+m[2]})).filter(r=>Math.abs(r.y+r.h-y0)<1e-6);
    return fuss.length>0 && fuss.every(r=>r.y<y0); })());
  ok('[#97] die Schraube ist gezeichnet: zwei Zylinder, Kopf dicker als Schaft', (()=>{
    const r=schrRects();
    const schaft=r.filter(q=>Math.abs(q.b-MM.schaft_d*E)<1e-6);
    const kopf=r.filter(q=>Math.abs(q.b-MM.kopf_d*E)<1e-6);
    return schaft.length>0 && kopf.length===schaft.length && MM.kopf_d>MM.schaft_d; })());
  ok('[#97] der Schraubenkopf ragt UNTER dem Spannblech unten heraus', (()=>{
    const wd=w(), sc=WP.ansichtSc(), hPx=wd.height_mm*sc;
    const y0=46+hPx, bth=Math.max(4,10*sc);
    const kopf=schrRects().filter(q=>Math.abs(q.b-MM.kopf_d*E)<1e-6);
    // Der Kopf beginnt an der Blechunterkante und endet darunter — er ist frei sichtbar.
    return kopf.length>0 && kopf.every(q=>Math.abs(q.y-(y0+bth))<1e-6 && q.h>0); })());
  // ---- Vordergrund: die Kopplungsmuttern stehen NACH den uebrigen Bauteilen (#106) ----
  // NACHGESCHAERFT MIT DER RUECKMELDUNG VOM 2026-09-09 (#112): die Stangenstuecke sind aus
  // dieser Aufzaehlung HERAUSGENOMMEN und stehen jetzt ausdruecklich danach — die Mutter ist
  // ein opakes Bauteil ueber genau dem Stoss und verschluckte Stangenende und Haarlinie. Der
  // Vordergrund gegenueber Platten, Blechen und Einlegeblechen aus #106 bleibt unveraendert;
  // dass die Stange DANACH kommt, sichert der #112-Block weiter unten.
  ok('[#106] alle Kopplungsmuttern liegen vor Platten, Blechen und Einlegeblechen', (()=>{
    const s=svg();
    const ersteKop=s.indexOf('<rect class="kop"');
    // Nach der ersten Kopplungsmarke darf keine Platte, kein Blech und kein Einlegeblech
    // mehr kommen — in SVG entscheidet allein die Reihenfolge.
    const danach=s.slice(ersteKop);
    return ersteKop>0
      && !danach.includes('fill="'+MONT.SPANN_FARBE.platte+'"')
      && !danach.includes('<polyline class="zsp"'); })());
  ok('[#110] das Einlegeblech traegt genau eine Mutter je wirksamem Punkt', (()=>{
    const n=wirksameZwischenpunkte(w()).length;
    const zsp=(svg().match(/<polyline class="zsp"/g)||[]).length;
    const mut=(svg().match(/<rect class="zsp"/g)||[]).length;
    return n>0 && zsp===n && mut===n; })());
  ok('[#110] das C-Profil bleibt nach unten geoeffnet und ungefuellt', (()=>{
    const m=/<polyline class="zsp" points="([^"]+)" fill="none"/.exec(svg());
    if(!m) return false;
    const p=m[1].split(' ').map(t=>t.split(',').map(Number));
    return p.length===4 && p[1][1]===p[2][1] && p[0][1]>p[1][1] && p[3][1]>p[2][1]; })());
  ok('[#110] Modul 1 fuehrt fuer die Spannkomponenten keine eigene Geometrie/Hex-Werte',
    /mutterSvg/.test(html) && /kopplungsmutterSvg/.test(html) && /spannplatteSvg/.test(html)
    && /schraubeSvg/.test(html)
    && !/const STEEL='#5b6673', SPANN=/.test(html)
    && !new RegExp("'"+MONT.SPANN_FARBE.platte+"'|'"+MONT.SPANN_FARBE.mutter+"'").test(html)
    && !/<circle cx="\$\{x\}" cy="\$\{Y\(g\.z0_mm\)\}"/.test(html));
  ok('[#106] Modul 1 leitet kein Symbolmass mehr aus der Lagenhoehe ab',
    !/const lage=COURSE\*sc/.test(html) && /SPANN_EINHEIT\.ansicht/.test(html));
  // 2026-10-07: Kopplungsmutter (Pink) und Fußschraube mit eigenen Einträgen und Farben.
  ok('[#110] die Legende bezieht die Kopplungsfarbe aus der geteilten Quelle',
    zleg().includes(MONT.SPANN_FARBE.kupplung) && zleg().includes(MONT.SPANN_FARBE.schraube)
    && /Kopplungsmutter/.test(zleg()) && /Sechskantschraube \(Spannblech unten\)/.test(zleg()));
}
// ---- Issue #112: Gewindestangen im Vordergrund + weisse Haarlinie am Stoss -----------
// Gemeldet war: andere Bauteile legten sich ueber die Stangenlinie, und die Stueckelung war
// nicht ablesbar, wo zwei Stuecke DERSELBEN Art aneinanderstossen. Beides ist reine
// AUSGABEREIHENFOLGE plus eine zusaetzliche Marke — Stueckgeometrie und Stossposition kommen
// unveraendert aus `stangenStuecke()`.
{
  const svg=()=>document.getElementById('plan').innerHTML;
  const w=()=>WP.RESULT.wandelement;
  const E=MONT.SPANN_EINHEIT.ansicht, MM=MONT.SPANN_MM;
  const grp=()=>/<g class="stg">([\s\S]*?)<\/g>/.exec(svg());
  const RE_HAAR=/<line class="haar" x1="([-\d.]+)" y1="([-\d.]+)" x2="([-\d.]+)" y2="([-\d.]+)" stroke="#fff" stroke-width="([-\d.]+)"\/>/g;
  const haare=t=>[...t.matchAll(RE_HAAR)].map(m=>({x1:+m[1],y1:+m[2],x2:+m[3],y2:+m[4],sw:+m[5]}));
  const stoesse=wd=>wd.tension_columns.flatMap(c=>c.segments)
    .reduce((a,g)=>a+Math.max(0,MONT.stangenStuecke(wd,g).length-1),0);

  ok('[#112] die Stangenlinien stehen in einer eigenen Gruppe', !!grp());
  ok('[#112] die Gruppe steht NACH allen uebrigen Wandbauteilen', (()=>{
    const t=svg(), i=t.indexOf('<g class="stg">');
    return i>0
      && i>t.lastIndexOf('fill="#5b6673"')                 // Boden- und Kopfblech
      // Der Wandumriss ist mit #123 entfallen und kann hier deshalb kein Anker mehr sein;
      // dass er fehlt, prueft der eigene #123-Block unten.
      && i>t.lastIndexOf('<polyline class="dcs"')          // Deckenanschluss-Symbole
      && i>t.lastIndexOf('<polyline class="zsp"')          // Einlegebleche
      && i>t.lastIndexOf('fill="'+MONT.SPANN_FARBE.platte+'"')           // Spannplatten
      && i>t.lastIndexOf('<rect class="kop"'); })());                    // Kopplungsmuttern
  // UMGEDREHT MIT DER RUECKMELDUNG VOM 2026-09-09: bis dahin verlangte diese Stelle
  // ausdruecklich, dass die Kopplungsmuttern NACH der Stangengruppe stehen — die Mutter lag
  // damit obenauf. Sie ist aber ein OPAKES Bauteil ueber genau dem Stoss, den die weisse
  // Haarlinie markiert, und verschluckte damit Stangenende und Haarlinie: also genau die
  // beiden Angaben, wegen derer hingesehen wird. Jetzt gilt die umgekehrte Forderung.
  ok('[#112] die Kopplungsmuttern stehen DAVOR — Stange und Haarlinie liegen obenauf', (()=>{
    const t=svg();
    return t.indexOf('<rect class="kop"')<t.indexOf('<g class="stg">'); })());
  // Die Mutter bleibt trotzdem als Bauteil erkennbar: sie ist deutlich breiter als die
  // Stangenlinie und schaut beidseits hervor — die Stange laeuft durch sie hindurch, sie
  // verschwindet nicht unter ihr.
  ok('[#112] die Kopplungsmutter ist breiter als die Stange, die davor liegt', (()=>{
    const br=[...svg().matchAll(/<rect class="kop" x="[-\d.]+" y="[-\d.]+" width="([-\d.]+)"/g)]
      .map(m=>+m[1]);
    const sw=[...grp()[1].matchAll(/stroke-width="([-\d.]+)"/g)].map(m=>+m[1]);
    return br.length>0 && sw.length>0 && Math.min(...br)>Math.max(...sw); })());
  ok('[#112] ALLE Stangenstriche liegen in der Gruppe, keiner davor oder danach', (()=>{
    const ohne=svg().replace(/<g class="stg">[\s\S]*?<\/g>/,'');
    return !['standard','sonder','rest']
      .some(a=>ohne.includes('stroke="'+MONT.stueckFarbe(a)+'" stroke-width="')); })());
  ok('[#112] je Stangenstoss genau eine weisse Haarlinie, alle in der Gruppe', (()=>{
    const n=stoesse(w());
    return n>0 && haare(svg()).length===n && haare(grp()[1]).length===n; })());
  ok('[#112] sie steht waagerecht auf der Stossposition z1_mm des unteren Stuecks', (()=>{
    const wd=w(), sc=WP.ansichtSc(), hPx=wd.height_mm*sc;
    const X=v=>46+v*sc, Y=v=>46+(hPx-v*sc);
    const soll=[];
    for(const col of wd.tension_columns) for(const g of col.segments){
      const st=MONT.stangenStuecke(wd,g);
      for(let i=0;i<st.length-1;i++) soll.push({x:X(col.x_mm),y:Y(st[i].z1_mm)});
    }
    const ist=haare(svg());
    return soll.length>0 && soll.length===ist.length && soll.every(q=>ist.some(h=>
      Math.abs((h.x1+h.x2)/2-q.x)<1e-9 && h.y1===h.y2 && Math.abs(h.y1-q.y)<1e-9
      && h.x2>h.x1)); })());
  // Seit dem AGW-Termin vom 2026-09-28 genau so breit wie die gezeichnete Stange (buendig).
  ok('[#112] sie ist genau so breit wie die gezeichnete Stange', (()=>{
    const b=Math.max(MM.rod_d_min*E, MM.rod_d_mm*WP.ansichtSc()), ist=haare(svg());
    return ist.length>0 && ist.every(h=>Math.abs((h.x2-h.x1)-b)<1e-9); })());
  ok('[#112] sie ist eine Haarlinie — duenner als jede Stangenlinie',
    haare(svg()).every(h=>h.sw<2.4));
  // Das lokale Doppelmass ([P-6]/[D-4]): Modul 1 und Modul 7 fuehren die Zuweisung getrennt.
  // Genau deshalb wird die Gleichheit hier GEPRUEFT statt verdrahtet — am gezeichneten Ergebnis
  // beider Ansichten. Seit dem AGW-Termin vom 2026-09-28 lautet die gemeinsame Regel: die
  // Haarlinie ist in JEDER Ansicht genau so breit wie deren gezeichnete Stange. Die beiden
  // Ansichten haben verschiedene Masstaebe, verglichen wird deshalb je Ansicht gegen ihre Stange.
  ok('[#112] beide Ansichten leiten dieselbe Breite ab (kein Drift des Doppelmasses)', (()=>{
    const wd=w();
    const bl=ZEICH.zeichnungSvg(wd,{}).svg;
    // Seit #91 traegt das Blatt auch die weisse BLECHSTOSSMARKE. Sie ist SENKRECHT, die
    // Haarlinie am Stangenstoss WAAGERECHT — getrennt wird an der Geometrie (y1===y2),
    // nicht an der Farbe.
    const hb=[...bl.matchAll(/<line x1="([-\d.]+)" y1="([-\d.]+)" x2="([-\d.]+)" y2="([-\d.]+)" stroke="#fff"/g)]
      .filter(m=>+m[2]===+m[4]).map(m=>+m[3]-+m[1]);
    const ha=haare(svg()).map(h=>h.x2-h.x1);
    if(!hb.length||!ha.length) return false;
    // Je Ansicht ein einheitliches Mass, und es ist die Strichstaerke der Stange DIESER Ansicht.
    const eins=a=>new Set(a.map(v=>Math.round(v*1e6))).size===1;
    const stg=/<g class="stg">([\s\S]*?)<\/g>/.exec(bl);
    const sb=stg?[...stg[1].matchAll(/<line [^>]*stroke="(?!#fff)[^"]*" stroke-width="([-\d.]+)"\/>/g)].map(m=>+m[1]):[];
    const sa=Math.max(MM.rod_d_min*E, MM.rod_d_mm*WP.ansichtSc());
    return eins(hb) && eins(ha) && sb.length>0 && eins(sb)
      && Math.abs(hb[0]-sb[0])<1e-3 && Math.abs(ha[0]-sa)<1e-9; })());
  ok('[#112] beide Ansichten derselben Wand zeigen gleich viele Haarlinien', (()=>{
    const wd=w();
    const bl=ZEICH.zeichnungSvg(wd,{}).svg;
    const nb=[...bl.matchAll(/<line x1="[-\d.]+" y1="([-\d.]+)" x2="[-\d.]+" y2="([-\d.]+)" stroke="#fff"/g)]
      .filter(m=>+m[1]===+m[2]).length;   // nur die waagerechten Haarlinien (#91, s. o.)
    return nb>0 && nb===haare(svg()).length && nb===stoesse(wd); })());
  // Die FARBEN der Stuecke sind unveraendert (#112) — die STRICHSTAERKE ist es seit #121
  // ausdruecklich nicht mehr: sie ist der reale Durchmesser mal dem Ansichtsmasstab, fuer jede
  // Stueckart dieselbe (s. den eigenen #121-Block unten).
  ok('[#121] jedes Stueck traegt seine Kennfarbe mit der masstabsgetreuen Staerke', (()=>{
    const wd=w(), t=svg(); let n=0;
    const soll=Math.max(MM.rod_d_min*E, MM.rod_d_mm*WP.ansichtSc());
    for(const col of wd.tension_columns) for(const g of col.segments)
      for(const p of MONT.stangenStuecke(wd,g)){
        if(!t.includes('stroke="'+MONT.stueckFarbe(p.art)+'" stroke-width="'+soll+'"'))
          return false;
        n++;
      }
    return n>0; })());
  // Seit dem AGW-Termin vom 2026-09-28 IST die Haarlinienbreite die Stangenstaerke — ein
  // eigenes Mass oder der fruehere Faktor 1,5 auf die Mutternbreite gibt es nicht mehr ([D-4]).
  ok('[#112] Modul 1 fuehrt fuer die Haarlinienbreite kein eigenes Mass',
    /const HAAR_B=STANGE_SW,/.test(html)
    && !/\*1\.5, HAAR_SW/.test(html)
    && !/SPANN_MM\.d\s*\*\s*1\.5/.test(html));
  // Ein Strang aus EINEM Stueck hat keinen Stoss — dann darf auch keine Haarlinie entstehen.
  ok('[#112] ein einstueckiger Strang bekommt keine Haarlinie', (()=>{
    const wd=WP.RESULT.wandelement;
    const eins=buildWall(wd.name,1000,800,[],wd.sides,{rod_lengths_mm:[3000]},[]);
    // Nur die WAAGERECHTEN Haarlinien zaehlen — die senkrechte weisse Blechstossmarke (#91)
    // ist keine; seit [A-10] (08.12.2026) besteht das 1000-mm-Bodenblech aus 625 + 375.
    return stoesse(eins)===0
      && [...ZEICH.zeichnungSvg(eins,{}).svg.matchAll(/<line x1="[-\d.]+" y1="([-\d.]+)" x2="[-\d.]+" y2="([-\d.]+)" stroke="#fff"/g)]
        .filter(m=>m[1]===m[2]).length===0; })());

  // MUSS-NICHT der Rueckmeldung vom 2026-09-09: ausser der Reihenfolge aendert sich NICHTS.
  // Die Wandansicht rechnet ihren Massstab aus der Fenstergroesse, ein Nachbau der Abbildung
  // waere hier also ein zweiter Zeichenweg. Geprueft wird deshalb transformationsfrei: die
  // ANZAHL gegen die kanonische Quelle (`stangenStuecke()` + die realen Anker) und die
  // KOORDINATEN gegen die gezeichneten Stangen selbst — jede Marke muss auf einer Spannachse
  // und auf einem echten Stangenende sitzen. Eine verschobene, verlorene oder doppelte Marke
  // faellt damit auf, eine reine Umsortierung nicht.
  const RE_STG=/<line x1="([-\d.]+)" y1="([-\d.]+)" x2="([-\d.]+)" y2="([-\d.]+)" stroke="(?!#fff)/g;
  const striche=()=>[...grp()[1].matchAll(RE_STG)]
    .map(m=>({x:+m[1],y0:+m[2],x2:+m[3],y1:+m[4]}));
  const nah=(a,b)=>Math.abs(a-b)<1e-6;

  ok('[#112] Anzahl und Lage der Stangenstriche sind unveraendert', (()=>{
    const wd=w();
    const soll=wd.tension_columns.flatMap(c=>c.segments)
      .reduce((a,g)=>a+MONT.stangenStuecke(wd,g).length,0);
    const ist=striche();
    // Jeder Strich senkrecht (x1===x2) — die Stange laeuft in der Achse, nicht schraeg.
    return soll>0 && ist.length===soll && ist.every(l=>nah(l.x,l.x2)); })());

  ok('[#112] Anzahl und Lage der Haarlinien sind unveraendert', (()=>{
    const wd=w(), ist=haare(svg()), st=striche();
    // Je Stoss genau eine, waagerecht, mittig auf einer Spannachse und auf einem echten
    // Stangenende — also genau dort, wo sie vor der Umstellung sass.
    return ist.length===stoesse(wd) && ist.length>0 && ist.every(h=>
      nah(h.y1,h.y2)
      && st.some(l=>nah(l.x,(h.x1+h.x2)/2))
      && st.some(l=>nah(l.y0,h.y1)||nah(l.y1,h.y1))); })());

  ok('[#112] Anzahl und Lage der Kopplungsmuttern sind unveraendert', (()=>{
    const wd=w(), st=striche();
    // Soll = ein Stoss je innerer Kopplung + eine Fussmutter je Segment auf dem Bodenblech
    // ([A-19]); genau diese beiden Herkuenfte fuellen `vorn`.
    let soll=0;
    for(const col of wd.tension_columns) for(const g of col.segments){
      soll+=Math.max(0,MONT.stangenStuecke(wd,g).length-1);
      if((g.anker_unten||(g.z0_mm===0?'bodenblech':'spannplatte'))==='bodenblech') soll++;
    }
    const ist=[...svg().matchAll(
      /<rect class="kop" x="([-\d.]+)" y="([-\d.]+)" width="([-\d.]+)" height="([-\d.]+)"/g)]
      .map(m=>({x:+m[1]+ +m[3]/2,y:+m[2],h:+m[4]}));
    // Mitte auf einer Spannachse; senkrecht entweder mittig auf dem Stoss oder mit der
    // Unterkante auf dem Anker (Fussmutter sitzt AUF dem Blech, #97) — beides unveraendert.
    return soll>0 && ist.length===soll && ist.every(r=>
      st.some(l=>nah(l.x,r.x))
      && st.some(l=>[l.y0,l.y1].some(y=>nah(r.y+r.h/2,y)||nah(r.y+r.h,y)))); })());
}

// ---- #121/#123: masstabsgetreue Stangenbreite, keine Wandumrisslinie --------------------
// Gemeldet war: die Gewindestange wird nicht in ihrer realen Breite dargestellt und verdeckt
// dadurch die Muttern (#121), und die dicke schwarze aeussere Umrisslinie stoert die
// Lesbarkeit der Bauteillinien (#123). Geprueft wird am REALEN Seiten-SVG gegen die
// kanonische Quelle `SPANN_MM` und den Ansichtsmasstab; nachgerechnet wird nichts.
{
  const svg=()=>document.getElementById('plan').innerHTML;
  const w=()=>WP.RESULT.wandelement;
  const E=MONT.SPANN_EINHEIT.ansicht, MM=MONT.SPANN_MM;
  const soll=()=>Math.max(MM.rod_d_min*E, MM.rod_d_mm*WP.ansichtSc());
  // Stangenlinien = alles in der Gruppe `stg` AUSSER der weissen Haarlinie (#112).
  const stgSw=()=>[...(/<g class="stg">([\s\S]*?)<\/g>/.exec(svg())||['',''])[1]
    .matchAll(/stroke="(#[0-9a-f]{3,6})" stroke-width="([-\d.]+)"/g)]
    .filter(m=>m[1]!=='#fff').map(m=>+m[2]);

  ok('[#121] der Durchmesser kommt als benannte Konstante aus sembla-montage.js',
    MM.rod_d_mm===10 && MM.rod_d_min>0
    && /SPANN_MM\.rod_d_mm\*sc/.test(html) && !/stroke-width="\$\{p\.art==='rest'\?3:2\.4\}"/.test(html));
  ok('[#121] jede Stangenlinie ist Durchmesser mal Ansichtsmasstab (bzw. die Untergrenze)',
    (()=>{ const sw=stgSw(); return sw.length>0 && sw.every(v=>Math.abs(v-soll())<1e-9); })());
  ok('[#121] Reststueck und Standardstueck tragen DIESELBE Strichstaerke', (()=>{
    const arten=new Set(w().tension_columns.flatMap(c=>c.segments)
      .flatMap(g=>MONT.stangenStuecke(w(),g)).map(q=>q.art));
    return arten.size>1 && new Set(stgSw()).size===1; })());
  ok('[#121] unterschieden werden die Arten weiter ueber Farbe und Haarlinie', (()=>{
    const g=/<g class="stg">([\s\S]*?)<\/g>/.exec(svg())[1];
    const arten=[...new Set(w().tension_columns.flatMap(c=>c.segments)
      .flatMap(q=>MONT.stangenStuecke(w(),q)).map(q=>q.art))];
    return arten.every(a=>g.includes(MONT.stueckFarbe(a))) && /class="haar"/.test(g); })());
  ok('[#121] die Stange ist schmaler als die Kopplungsmutter an demselben Stoss', (()=>{
    const br=[...svg().matchAll(/<rect class="kop" x="[-\d.]+" y="[-\d.]+" width="([-\d.]+)"/g)]
      .map(m=>+m[1]);
    return br.length>0 && Math.min(...br)>Math.max(...stgSw()); })());
  // [D-4]: beide Ansichten rechnen dieselbe Regel — Modul 1 mit seiner Einheit und seinem
  // Masstab, das Blatt mit dem Blattmasstab. Verglichen wird das ZURUECKGERECHNETE Bauteilmass
  // in mm, und das muss beidseits der reale Durchmesser sein.
  ok('[#121]/[D-4] Modul 1 und Modul 7 zeichnen denselben Stangendurchmesser', (()=>{
    const wd=w(), z=ZEICH.zeichnungSvg(wd,{}), scB=1/z.masstab;
    const bl=[...(/<g class="stg">([\s\S]*?)<\/g>/.exec(z.svg)||['',''])[1]
      .matchAll(/stroke="(#[0-9a-f]{3,6})" stroke-width="([-\d.]+)"/g)]
      .filter(m=>m[1]!=='#fff').map(m=>+m[2]);
    const m1=stgSw();
    return bl.length>0 && m1.length>0
      && Math.abs(m1[0]/WP.ansichtSc() - MM.rod_d_mm)<1e-9
      && Math.abs(bl[0]/scB - MM.rod_d_mm)<1e-9; })());

  ok('[#123] die Wandansicht fuehrt keine aeussere Umrisslinie mehr', (()=>{
    // Geprueft an der gestuften Kontur selbst und an ihrer Farbe — nicht an `<polyline`:
    // Einlegebleche und Deckenanschluss zeichnen ebenfalls Polylinien (mit eigener Klasse).
    const t=svg();
    // Zusaetzlich im Seitencode: der Konturzug wurde aus `pts` erzeugt — diese Anweisung darf
    // es nicht mehr geben. (Die Konturfarbe selbst steht im Code nur noch im Kommentar, der
    // erklaert, was entfallen ist; darauf wird deshalb nicht geprueft.)
    return !/<polyline points=/.test(t) && !/stroke="#13202e"/.test(t)
      && !/polyline points="\$\{pts/.test(html); })());
  ok('[#123] es tritt keine Ersatzlinie an ihre Stelle', (()=>{
    // Vorher war die Kontur mit 2 die staerkste Linie der Ansicht; kein Zug darf sie ersetzen.
    const zuege=[...svg().matchAll(/<(?:polyline|line)[^>]*stroke-width="([-\d.]+)"/g)]
      .map(m=>+m[1]);
    return zuege.length>0 && Math.max(...zuege)<=soll()+1e-9; })());
  ok('[#123] Steinrechtecke, Oeffnungen und Bleche sind unveraendert vorhanden', (()=>{
    const t=svg();
    return /stroke="#aeb3ba" stroke-width="1"/.test(t)       // Steinraender
      && (t.match(/<rect/g)||[]).length>5
      && t.includes('fill="#5b6673"'); })());
}

// ---- Linkes Bedienpanel scrollt separat (Todoist 6hxPxWVc9GPFQHX5, zu #100) ---------
// Gegen die ECHTE HTML-Quelle: nur das Panel (.controls) ist angeheftet und scrollt selbst,
// und nur im breiten Layout; die Zeichnung (.stage/.planbox) bleibt im Seitenfluss.
{
  const media=(html.match(/@media \(min-width:980px\)\{([\s\S]*?)\n  \}/)||['',''])[1];
  const ctrl=(media.match(/\.controls\{[^}]*\}/)||[''])[0];
  ok('[Panel] .controls ist nur im breiten Layout angeheftet und scrollt selbst',
    /position:sticky/.test(ctrl) && /overflow-y:auto/.test(ctrl)
    && /max-height:calc\(100vh - var\(--sb-navh,46px\)/.test(ctrl)
    && /top:calc\(var\(--sb-navh,46px\)/.test(ctrl) && /overscroll-behavior:contain/.test(ctrl));
  ok('[Panel] ausserhalb der Media Query bleibt .controls ohne eigenes Scrollen', (()=>{
    const basis=(html.match(/\n  \.controls\{[^}]*\}/)||[''])[0];
    return basis && !/sticky|overflow/.test(basis); })());
  ok('[Panel] Zeichnung und Stage werden nicht angeheftet',
    (html.match(/\.(stage|planbox)\{[^}]*\}/g)||[]).length>=2
    && (html.match(/\.(stage|planbox)\{[^}]*\}/g)||[]).every(r=>!/sticky|position:fixed/.test(r)));
  ok('[Panel] die Kopfleistenhoehe wird gemessen und als --sb-navh gesetzt',
    /setProperty\('--sb-navh', nav\.offsetHeight \+ 'px'\)/.test(html) && /new ResizeObserver\(setzeNavh\)/.test(html));
}

// ---- Issue #100: Wandansicht passt ins Fenster und laesst sich zoomen ---------------
// Gefahren wird der ECHTE Bedienpfad: die im Markup sichtbaren Schalter werden geklickt und
// die Fenstergroessenaenderung ueber den echten window-Hoerer ausgeloest. Markup und CSS
// werden gegen die ECHTE HTML-Quelle geprueft — der DOM-Stub legt unbekannte Elemente bei
// Bedarf an und koennte fehlendes Markup nie als fehlend melden.
{
  const box=document.getElementById('planBox'), wert=document.getElementById('zoomWert');
  const zoomVar=()=>box.style['--zoom'];
  const klick=id=>document.getElementById(id).dispatch('click');
  const planHtml=()=>document.getElementById('plan').innerHTML;

  // (a) Hoehenbegrenzter Zeichenbereich mit lokalem Scrollen
  ok('[#100] das Plan-SVG liegt in einem eigenen Zeichenbereich',
    /<div class="planbox" id="planBox">\s*<svg id="plan"/.test(html));
  ok('[#100] der Zeichenbereich ist auf die verfuegbare Fensterhoehe begrenzt', (()=>{
    const css=(html.match(/\.planbox\{[^}]*\}/)||[''])[0];
    return /--planh:calc\(100vh/.test(css) && /max-height:var\(--planh\)/.test(css); })());
  ok('[#100] Uebergroesse scrollt lokal und blaeht die Seite nicht horizontal auf', (()=>{
    const css=(html.match(/\.planbox\{[^}]*\}/)||[''])[0];
    return /overflow:auto/.test(css) && /max-width:100%/.test(css); })());
  // Seit #106 traegt das SVG den FESTEN Ansichtsmasstab: die Breite kommt inline aus dem
  // viewBox (`calc(<vbW>px * var(--zoom))`), die Hoehe folgt dem Verhaeltnis. Ein `width:100%`
  // oder ein `max-height` im CSS wuerde die Zeichnung wieder auf den Rahmen zurueckskalieren
  // und damit den Stein je Wandgroesse verschieden gross machen — beides darf nicht mehr da sein.
  ok('[#106] das SVG traegt den festen Masstab, der Rahmen skaliert nicht zurueck', (()=>{
    const css=(html.match(/\.planbox>svg\{[^}]*\}/)||[''])[0];
    return /height:auto/.test(css)
      && !/max-height/.test(css)
      && !/width:calc\(100%/.test(css)
      && /style\.width=`calc\(\$\{vbW\}px \* var\(--zoom\)\)`/.test(html)
      && /<svg id="plan"[^>]*preserveAspectRatio="xMidYMid meet"/.test(html); })());
  ok('[#100] der frühere unbegrenzte globale svg-Selektor ist entfallen',
    !/^\s*svg\{width:100%;height:auto/m.test(html));

  // (b) Bedienelemente: echte <button> (damit nativ per Tastatur bedienbar), klar beschriftet,
  //     und sie stehen an der Ansicht — NICHT in der linken Eingabespalte (#69).
  const KOPF=html.match(/<div class="stage panel">[\s\S]*?<div class="planbox"/)[0];
  ok('[#100] beschriftete Schalter fuer Vergroessern, Verkleinern und Einpassen',
    /<button type="button" id="zoomIn" class="mini"[^>]*>[^<]*Größer</.test(KOPF)
    && /<button type="button" id="zoomOut" class="mini"[^>]*>[^<]*Kleiner</.test(KOPF)
    && /<button type="button" id="zoomFit" class="mini"[^>]*>Einpassen</.test(KOPF));
  ok('[#100] die Schalter sind per Tastatur bedienbar (native Knoepfe, kein div-Ersatz)',
    !/id="zoom(In|Out|Fit)"/.test(KOPF.replace(/<button[^>]*>/g,'')));
  ok('[#100] der Zoomwert steht sichtbar an den Bedienelementen', /id="zoomWert"/.test(KOPF));
  ok('[#100] die Schalter stehen an der Ansicht, nicht in der linken Eingabespalte',
    !/id="zoom/.test(html.match(/<div class="controls panel">[\s\S]*?<div class="stage panel">/)[0]));

  // (c) Standardstellung = ECHTER Masstab (100 %). Seit #106 ist das nicht mehr dasselbe wie
  //     „eingepasst": eingepasst wird gerechnet und darf nur verkleinern.
  ok('[#100] Standardstellung ist der echte Masstab (100 %), Wert sichtbar',
    WP.zoomPct===WP.ZOOM_FIT && wert.textContent==='100 %'
    && zoomVar()==='1' && box.dataset.zoom==='100');

  // (d) Zoom aendert AUSSCHLIESSLICH die Darstellungsgroesse
  const planVor=planHtml(), wandVor=JSON.stringify(store.aktivesWandelement());
  klick('zoomIn');
  ok('[#100] Vergroessern hebt den Faktor und den sichtbaren Prozentwert',
    WP.zoomPct===125 && wert.textContent==='125 %' && zoomVar()==='1.25' && box.dataset.zoom==='125');
  ok('[#100] die Zeichnung selbst bleibt dabei unveraendert (nur der Rahmen skaliert)',
    planHtml()===planVor && JSON.stringify(store.aktivesWandelement())===wandVor);
  klick('zoomOut'); klick('zoomOut');
  ok('[#100] Verkleinern senkt den Faktor schrittweise',
    WP.zoomPct===75 && wert.textContent==='75 %' && zoomVar()==='0.75');

  // (e) Grenzen: der Faktor laeuft nie ueber Mindest-/Hoechstwert hinaus
  for(let i=0;i<40;i++) klick('zoomIn');
  ok('[#100] der Faktor ist nach oben begrenzt',
    WP.zoomPct===WP.ZOOM_MAX && wert.textContent===WP.ZOOM_MAX+' %'
    && document.getElementById('zoomIn').disabled===true);
  for(let i=0;i<40;i++) klick('zoomOut');
  ok('[#100] der Faktor ist nach unten begrenzt',
    WP.zoomPct===WP.ZOOM_MIN && wert.textContent===WP.ZOOM_MIN+' %'
    && document.getElementById('zoomOut').disabled===true);

  // (f) Zuruecksetzen stellt die eingepasste Standardansicht wieder her
  klick('zoomFit');
  ok('[#100] Zuruecksetzen stellt die eingepasste Ansicht wieder her',
    WP.zoomPct===WP.ZOOM_FIT && wert.textContent==='100 %' && zoomVar()==='1'
    && document.getElementById('zoomIn').disabled===false
    && document.getElementById('zoomOut').disabled===false);

  // (g) Fenstergroessenaenderung: die Einpassung wird neu angewandt, der GEWAEHLTE Faktor bleibt
  klick('zoomIn'); klick('zoomIn');
  box.dataset.zoom='';                      // Beweis, dass das Resize wirklich neu anwendet
  globalThis.window.dispatch('resize');
  ok('[#100] Resize bewahrt den gewaehlten Zoom und wendet die Einpassung neu an',
    WP.zoomPct===150 && wert.textContent==='150 %' && zoomVar()==='1.5'
    && box.dataset.zoom==='150');

  // (h) Bei gewaehltem Zoom bleibt die gesamte Ansicht voll bedienbar
  WP.setzeZoom(200);
  WP.run();
  ok('[#100] Neuberechnung laeuft bei gewaehltem Zoom unveraendert',
    WP.RESULT && WP.RESULT.status==='konvergiert' && WP.zoomPct===200);
  const showDimEl=document.getElementById('showDim'), showRasterEl=document.getElementById('showRaster');
  showRasterEl.checked=true; showRasterEl.dispatch('change');
  ok('[#100] Raster laesst sich bei gewaehltem Zoom einschalten', /Raster 12,5 × 20 cm/.test(planHtml()));
  showRasterEl.checked=false; showRasterEl.dispatch('change');
  ok('[#100] Raster laesst sich wieder ausschalten', !/Raster 12,5 × 20 cm/.test(planHtml()));
  showDimEl.checked=false; showDimEl.dispatch('change');
  const ohneMasse=planHtml();
  showDimEl.checked=true; showDimEl.dispatch('change');
  const masszahl=h=>(h.match(/transform="rotate\(-90/g)||[]).length;   // nur die Bemassungsschicht
  ok('[#100] Masse lassen sich bei gewaehltem Zoom aus- und einschalten',
    masszahl(ohneMasse)===0 && masszahl(planHtml())>0 && /2,00 m</.test(planHtml()));
  klick('viewToggle');
  ok('[#100] Ansichtsumschaltung wirkt bei gewaehltem Zoom', /Rückseite/.test(planHtml()));
  klick('viewToggle');
  ok('[#100] und wieder zurueck auf die Vorderseite', !/Rückseite/.test(planHtml()));

  // (i) Der Zoomzustand wird NIRGENDS gespeichert und beruehrt die Zeichengeometrie nicht.
  const zoomQuelle=html.match(/function applyZoom\(\)\{[\s\S]*?function zoomEinpassen[^\n]*\n/)[0];
  // Die Einpassung MUSS die viewBox-Masse lesen (sonst kann sie nichts einpassen) — sie liest
  // sie aus LASTDRAW, also aus derselben Quelle, die draw() gesetzt hat. Verboten bleibt das
  // SETZEN eines viewBox und jede Form von Speichern.
  ok('[#100] die Zoomlogik SETZT keinen viewBox und speichert nichts',
    !/setAttribute\('viewBox'/.test(zoomQuelle) && !/store\./.test(zoomQuelle)
    && !/localStorage/.test(zoomQuelle) && !/mergeEingaben/.test(zoomQuelle));
  ok('[#100] kein Zoomzustand in den gespeicherten Eingaben oder im localStorage',
    !/zoom/i.test(JSON.stringify(store.aktiveEingaben()))
    && !/zoom/i.test(localStorage.getItem('sembla:elemente')||''));
  WP.setzeZoom(WP.ZOOM_FIT);   // Ausgangszustand fuer die folgenden Abschnitte
}

// ---- Issue #78: kein statischer Einzelnachweis mehr in Modul 1 ----------------------
// Geprueft am ECHTEN HTML: der DOM-Stub legt unbekannte Elemente bei Bedarf an und koennte
// entferntes Markup nie als fehlend melden. Der Nachweis liegt allein in Modul 3.
ok('[#78] Nachweisueberschrift und Nachweistabelle sind aus dem Markup entfernt',
  !/id="nwTable"/.test(html) && !/>Nachweise</.test(html));
ok('[#78] Nachweis-Renderer und Ergebniszeilen sind ersatzlos entfernt',
  !/renderNachweise/.test(html) && !/nwRow/.test(html));
ok('[#78] Status-Badge behauptet keine Nachweispruefung, meldet aber den konstruktiven Zustand',
  !/alle Nachweise erfüllt/.test(html) && !/Nachweis NICHT erfüllt/.test(html)
  && document.getElementById('statusBadge').textContent==='Auslegung erstellt');
ok('[#78] Iterationsprotokoll bleibt als konstruktives Auslegungsfeedback erhalten',
  /id="itTable"/.test(html) && /renderIter/.test(html));
ok('[#78] fester Auslegungsmodus bleibt waehlbar (Strangabstand + Vorspannkraft)',
  /value="nachweis">Feste Auslegung<\/option>/.test(html)
  && /id="spacing"/.test(html) && /id="force"/.test(html));
// Beide Auslegungswege am realen Storage-Pfad: die automatische Auslegung speichert Spannachsen
// und Gewindestangenstuecke, die feste Auslegung die vorgegebenen konstruktiven Parameter —
// gelesen jeweils ueber store.aktivesWandelement(), nicht ueber RESULT.
ok('[#78] Auto-Auslegung: gespeichertes Wandelement traegt Spannachsen + Stangenstuecke', (()=>{
  const w=store.aktivesWandelement();
  const stuecke=w.tension_columns.flatMap(c=>c.segments).flatMap(g=>g.stuecke||[]);
  return w.tension_columns.length>0 && stuecke.length>0; })());
document.getElementById('modus').value='nachweis'; document.getElementById('modus').dispatch('change');
document.getElementById('spacing').value='2'; document.getElementById('spacing').dispatch('input');
document.getElementById('force').value='45'; document.getElementById('force').dispatch('input');
ok('[#78] feste Auslegung: Strangabstand und Vorspannkraft stehen im gespeicherten Wandelement', (()=>{
  const w=store.aktivesWandelement();
  return w.prestress.max_span_grid===2 && w.prestress.force_kN===45 && w.tension_columns.length>0; })());
// Ausgangszustand der folgenden Abschnitte wiederherstellen (Auto-Modus, Standardparameter).
document.getElementById('spacing').value='3'; document.getElementById('force').value='60';
document.getElementById('modus').value='auto'; document.getElementById('modus').dispatch('change');
ok('Steine-Zusammenfassung gefüllt (BOM-Tabelle jetzt in Modul 4)', /\d/.test(document.getElementById('rSteine').textContent));
ok('sides + verification im Ergebnis', WP.RESULT.wandelement.sides.vorne.funktion==='fassade' && WP.RESULT.wandelement.verification.status==='geprüft');
// Öffnung hinzufügen
WP.addOpening('tuer');
ok('Tür im Wandbild', /Tür/.test(document.getElementById('plan').innerHTML));
ok('mit Tür weiterhin geprüft', WP.RESULT.wandelement.verification.status==='geprüft');
// Roundtrip-Export = importierbar (selber Inhalt)
const exported=WP.RESULT.wandelement;
WP.applyWand(exported);
ok('Roundtrip: lädt eigenes Ergebnis', document.getElementById('len').value==='2.000');
// Ansicht spiegeln
const xB=(document.getElementById('plan').innerHTML.match(/<rect x="([\d.]+)"/)||[])[1];
document.getElementById('viewToggle').dispatch('click');
ok('Rückseite gespiegelt', /Rückseite/.test(document.getElementById('plan').innerHTML) && xB!==(document.getElementById('plan').innerHTML.match(/<rect x="([\d.]+)"/)||[])[1]);
document.getElementById('viewToggle').dispatch('click');
// zurück auf Auto-Modus (Roundtrip hatte auf Nachweis gestellt)
document.getElementById('modus').value='auto'; document.getElementById('modus').dispatch('change');
// hohe Last
document.getElementById('qk').value='3.0'; document.getElementById('qk').dispatch('input'); const Nhi=WP.RESULT.wandelement.verification.auslegung.force_kN;
document.getElementById('qk').value='0.5'; document.getElementById('qk').dispatch('input'); const Nlo=WP.RESULT.wandelement.verification.auslegung.force_kN;
ok('höhere Last -> höhere N', Nhi>Nlo);
// Durchbruch: auf einer SAUBEREN Wand ohne die Tür von oben. Sonst bliebe zwischen Tür und
// Durchbruch ein 1-Raster-Streifen, der sich mit i2/i3 gar nicht belegen laesst — der Strang
// dort waere dann wegen des unbelegbaren Streifens segmentiert, nicht wegen der Öffnung.
// Kopfblech-Referenzfall (#92): `top_connection` wird AUSGESPROCHEN, damit die folgenden
// Abschnitte weiter am Kopfblech messen und nicht am neuen Spannplatten-Default haengen.
WP.applyWand(buildWall('Wand A',2000,2600,[],null,{top_connection:'blech'}));
document.getElementById('modus').value='auto'; document.getElementById('modus').dispatch('change');
// (a) schmaler Durchbruch (eine Zelle, Spalte 3, Lagen 5-6)
WP.toggleVoid(5,3); WP.toggleVoid(6,3);
const wd=WP.RESULT.wandelement;
ok('Durchbruch als Öffnung (art durchbruch)', wd.openings.some(o=>o.art==='durchbruch'));
// Eine Achse "bei k" liegt INNERHALB der Rasterzelle k (so pruefen es sowohl die Steinabdeckung
// [V-2] als auch die Segmentbildung). Der schmale Durchbruch belegt genau Zelle 3; [V-8] setzt
// deshalb beidseitig DANEBEN eine Achse (2 und 4) und nicht in die Öffnung hinein.
const kd=new Set(wd.tension_columns.map(c=>c.k));
ok('[V-8] Achsen flankieren den Durchbruch (2 und 4)', kd.has(2) && kd.has(4));
ok('keine Achse in der Öffnungszelle 3', !kd.has(3));
ok('schmaler Durchbruch zerteilt keinen Strang', wd.tension_columns.every(c=>c.durchgehend));
WP.toggleVoid(5,3); WP.toggleVoid(6,3);
ok('Auffüllen entfernt Durchbruch', !WP.RESULT.wandelement.openings.some(o=>o.art==='durchbruch'));

// (b) breiter Durchbruch (Zellen 3-7): hier MUSS [V-2] die Steine ueber/unter der Öffnung halten,
// eine Achse liegt also zwangslaeufig in der Öffnung -> genau dort wird der Strang segmentiert.
for(const c of [3,4,5,6,7]){ WP.toggleVoid(5,c); WP.toggleVoid(6,c); }
const wb=WP.RESULT.wandelement;
const opb=wb.openings.find(o=>o.art==='durchbruch');
ok('breiter Durchbruch als eine Öffnung', !!opb && opb.g0===3 && opb.g1===8);
const cs=wb.tension_columns.filter(c=>!c.durchgehend);
ok('Strang in der Öffnung ist segmentiert', cs.length>=1 && cs.every(c=>c.segments.length>=2));
ok('Segmente meiden die Öffnung', cs.every(c=>c.segments.every(g=>g.lage1<=opb.l0 || g.lage0>=opb.l1)));
ok('nur Stränge in der Öffnung sind segmentiert', cs.every(c=>c.k>=opb.g0 && c.k<opb.g1));
for(const c of [3,4,5,6,7]){ WP.toggleVoid(5,c); WP.toggleVoid(6,c); }
ok('Auffüllen entfernt breiten Durchbruch', !WP.RESULT.wandelement.openings.some(o=>o.art==='durchbruch'));

// Versatz-Warnung: 0,50 m (zwei i2) verletzt den Mindestversatz -> sichtbare Warnung + rotes Badge
WP.voids.clear();
setzeLaenge(500);
document.getElementById('modus').value='nachweis';
WP.run();
const wbad=WP.RESULT.wandelement;
ok('0,50 m: Core meldet versatz_ok=false', wbad.validation.versatz_ok===false);
ok('Versatz-Warnung im UI sichtbar', /Versatz/.test(document.getElementById('warns').textContent));
ok('Badge zeigt Verband regelwidrig', /regelwidrig/.test(document.getElementById('statusBadge').textContent));
ok('Badge ist rot (Klasse no)', /badge no/.test(document.getElementById('statusBadge').className));
setzeLaenge(2000); document.getElementById('modus').value='auto'; WP.run();

// [Z-1] Es gibt KEIN Eingabefeld fuer die Gewindestangenlaenge mehr — der Bauteilkatalog ist
// die alleinige Quelle. Ohne Katalog rechnet der Core mit seinem dokumentierten Altstand-Wert.
// Gegen die echte HTML-Quelle geprueft, nicht gegen den DOM-Stub: der legt unbekannte
// Elemente bei Bedarf an und koennte ein entferntes Feld nie als fehlend melden.
ok('kein Eingabefeld fuer die Stangenlaenge mehr im Modul', !/id="rodCm"/.test(html));
WP.run();
ok('ohne Katalogauswahl: Altstand-Fallback des Cores (1100 mm)', WP.RESULT.wandelement.rod_mm===1100);
ok('ohne Auswahl gibt Modul 1 keine Stangenlaenge vor', (()=>{ const p=WP.vorgaben().prestress;
  return p.rod_mm===undefined && p.rod_lengths_mm===undefined; })());
ok('fehlende Auswahl wird sichtbar gemeldet',
  /Kein Gewindestangenprodukt gewählt/.test(document.getElementById('rodQuelle').innerHTML));

// Staffelung / getreppter Aufbau: rechte Hälfte niedriger -> keine Öffnungs-Überlappung, oben rechts keine Steine
setzeLaenge(2000); document.getElementById('hgt').value='2600'; WP.run();
WP.addStep(); WP.steps[0].x0=1.00; WP.steps[0].x1=2.00; WP.steps[0].h=1.00; WP.run();
const wst=WP.RESULT.wandelement;
ok('Staffelung im Wandelement (steps)', Array.isArray(wst.steps) && wst.steps.length===1 && wst.steps[0].height_mm===1000);
const topc=wst.courses.find(c=>c.lage===12);   // 2400..2600 mm
ok('oberste Lage nur linke Hälfte (max x ≤ 1,0 m)', Math.max(0,...topc.stones.map(s=>s.x1))<=1000);
ok('getreppte Wand baubar (keine Überlappung)', wst.validation.buildable===true);
const untenc=wst.courses.find(c=>c.lage===0);
ok('unterste Lage volle Breite (2,0 m)', Math.max(0,...untenc.stones.map(s=>s.x1))===2000);

// Projekt-Kopfdaten wurden nach Modul 0 (Startseite) verschoben — hier nicht mehr getestet.

// Feature-Requests: Anschluss-Modell + Reihennummern
setzeLaenge(2000); document.getElementById('hgt').value='2600'; document.getElementById('modus').value='auto'; WP.run();
const wfr=WP.RESULT.wandelement;
ok('prestress hat blech_mm + top_connection', wfr.prestress.blech_mm>0 && (wfr.prestress.top_connection==='blech'||wfr.prestress.top_connection==='spannplatte'));
// [A-1] Die Blechdicke ist ein KATALOGMASS. Ohne gewaehltes Bodenblechprodukt gibt es keines —
// das Wandelement traegt dann ausdruecklich `null` statt einer geratenen Zahl ([P-9]).
ok('base_plate im Wandelement, Dicke ohne Katalogauswahl offen',
  !!wfr.base_plate && wfr.base_plate.dicke_mm===null && wfr.bom.stahlblech_dicke_mm===null);
ok('bom Stahlblech + Senkkopf vorhanden', wfr.bom.stahlblech_module>0 && wfr.bom.senkkopfschrauben>0);
const planHtml=document.getElementById('plan').innerHTML;
ok('Spannblech unten gezeichnet', /Spannblech unten/.test(planHtml));
ok('Reihennummern gezeichnet', (()=>{ for(let r=1;r<=wfr.lagen;r++) if(!planHtml.includes('>'+r+'</text>')) return false; return true; })());
document.getElementById('topConn').value='spannplatte'; document.getElementById('topConn').dispatch('change');
ok('Umschaltung Spannplatte wirkt', WP.RESULT.wandelement.prestress.top_connection==='spannplatte' && WP.RESULT.wandelement.top_plate===null);
document.getElementById('topConn').value='blech'; document.getElementById('topConn').dispatch('change');

// --- Issue #92 / [A-2]: Spannplatte ist der Standard des oberen Anschlusses ----------------
// Geprueft werden (a) die SICHTBARE Vorauswahl im Markup, (b) der reale Modul-1-Aufbaupfad
// ohne jede Anschlusswahl bis ins gespeicherte Wandelement und (c) der Bestand: eine Wand mit
// ausdruecklich gespeichertem `blech` laedt mit Kopfblech und behaelt es beim Neuaufbau.
// Die Harness-Vorbelegung `dv.topConn` bleibt bewusst 'blech' (Pinnung der uebrigen
// Kopfblech-Faelle dieser Datei); dieser Abschnitt setzt den Feldwert lokal und stellt ihn
// danach wieder her.
{
  const sel=html.match(/<select id="topConn"[\s\S]*?<\/select>/)[0];
  const vorauswahl=(sel.match(/<option value="([^"]+)" selected>/)||[])[1];
  ok('[#92] sichtbare Vorauswahl „Oberer Anschluss" ist die Spannplatte',
    vorauswahl==='spannplatte' && /<option value="spannplatte" selected>Spannplatte \(Standard\)</.test(sel)
    && !/<option value="blech" selected/.test(sel));
  // (b) Realpfad: Feld auf der Vorauswahl -> echter Modul-1-Lauf -> Wandelement im Speicher.
  document.getElementById('topConn').value=vorauswahl; WP.run();
  ok('[#92] Neuaufbau ohne Anschlusswahl liefert die Spannplatte (kein Kopfblech)',
    WP.RESULT.wandelement.prestress.top_connection==='spannplatte'
    && WP.RESULT.wandelement.top_plate===null
    && store.aktivesWandelement().prestress.top_connection==='spannplatte');
  // (c) Bestandswand mit ausdruecklich gespeichertem Kopfblech.
  const bestand=buildWall('Wand A',2000,2600,[],null,{top_connection:'blech'});
  ok('[#92] Testvoraussetzung: der Bestand traegt wirklich `blech`',
    bestand.prestress.top_connection==='blech' && bestand.top_plate!==null);
  WP.applyWand(bestand);
  ok('[#92] gespeichertes `blech` laedt als Kopfblech ins Feld',
    document.getElementById('topConn').value==='blech');
  ok('[#92] … und bleibt beim Neuaufbau erhalten (keine stille Umschreibung)',
    WP.RESULT.wandelement.prestress.top_connection==='blech'
    && WP.RESULT.wandelement.top_plate!==null
    && store.aktivesWandelement().prestress.top_connection==='blech');
}
document.getElementById('topConn').value='blech'; document.getElementById('topConn').dispatch('change');

// Feature: manueller Spannachsen-Editor (Sonderkonstruktion)
setzeLaenge(2000); document.getElementById('hgt').value='2600'; document.getElementById('modus').value='auto'; WP.run();
WP.setManualCols([0,8,15]);
const mks=WP.RESULT.wandelement.tension_columns.map(c=>c.k);
ok('manuelle Achsen: nur gesetzte k', mks.every(k=>[0,8,15].includes(k)) && mks.includes(0) && mks.includes(15));
ok('columns_grid im Wandelement gesetzt', JSON.stringify(WP.RESULT.wandelement.prestress.columns_grid)==='[0,8,15]');
WP.addAxisAt(4); ok('Achse hinzufügen (k=4)', WP.manualCols.includes(4));
WP.delAxis(8); ok('Achse löschen (k=8)', !WP.manualCols.includes(8));
WP.setAxisEdit(true); ok('Achsen-Editor an + Griffe gezeichnet', WP.axisEdit===true && /cursor:grab/.test(document.getElementById('plan').innerHTML));
WP.setManualCols(null); ok('Zurück zu Auto (columns_grid null)', WP.RESULT.wandelement.prestress.columns_grid===null && WP.manualCols===null);
WP.setAxisEdit(false);

// [V-9] Sichtbarer Hinweis „Spannachsen manuell gesetzt" (Felix Bauroth, 29.10.2026): Badge im
// Ansichtskopf + Hinweiszeile an den Achsen-Knoepfen, Quelle allein `prestress.columns_grid`;
// die [V-2]-Befunde (`ungehaltene_steine`) stehen benannt in den Warnungen.
{
  const badge=()=>document.getElementById('achsBadge'), hin=()=>document.getElementById('achsHinweis');
  const warnT=()=>document.getElementById('warns').textContent;
  ok('[V-9] Auto-Pfad: kein Hinweis, kein Badge, keine [V-9]-Warnung',
    badge().hidden===true && hin().hidden===true && badge().textContent===''
    && !/Spannachsen \[V-9\]/.test(warnT()));
  // Felix' Fall: zu den Auto-Achsen kommt eine Achse dazu, der Rest bleibt wie vom Tool erstellt.
  const autoK=WP.RESULT.wandelement.tension_columns.map(c=>c.k);
  const frei=[...Array(WP.RESULT.wandelement.N_grid).keys()].find(k=>!autoK.includes(k));
  WP.setManualCols([...autoK, frei]);
  const n=autoK.length+1;
  ok('[V-9] manuelle Achsen: Badge sichtbar mit Achszahl',
    badge().hidden===false && badge().textContent==='Spannachsen manuell ('+n+')');
  ok('[V-9] manuelle Achsen: Hinweis nennt Zahl, abgeschaltete Auto-Verteilung und „Zurück zu Auto"',
    hin().hidden===false && hin().textContent.includes(n+' Achse(n)')
    && /automatische Verteilung ist aus/.test(hin().textContent) && /Zurück zu Auto/.test(hin().textContent)
    && !/ohne Spannachse/.test(hin().textContent));
  ok('[V-14] ohne Verzahnung: kein Hinweis auf die Verzahnungsachse',
    !/Verzahnungsachse/.test(hin().textContent));
  // [V-14] (Felix 08.12.2026) Mit Verzahnung bleiben manuelle Achsen manuell — der Hinweis nennt
  // aber, dass die Automatik die Verzahnungsachse jetzt selbst setzt.
  WP.interlocks.push({ g0:8, breite:1, start_parity:0 }); WP.renderInterlocks(); WP.run();
  ok('[V-14] manuelle Achsen mit Verzahnung: Hinweis „Automatik setzt Verzahnungsachse jetzt selbst – Zurück zu Auto prüfen"',
    hin().textContent.includes('Automatik setzt Verzahnungsachse jetzt selbst – Zurück zu Auto prüfen')
    && JSON.stringify(WP.RESULT.wandelement.prestress.columns_grid)===JSON.stringify([...autoK,frei].sort((a,b)=>a-b)));
  WP.setManualCols(null);
  ok('[V-14] Zurück zu Auto: die Automatik setzt die Verzahnungsachse 8 selbst',
    WP.RESULT.wandelement.tension_columns.some(c=>c.k===8) && hin().hidden===true);
  WP.interlocks.length=0; WP.renderInterlocks(); WP.setManualCols([...autoK, frei]);
  ok('[V-9] Hinweis folgt dem gespeicherten Element (columns_grid), nicht dem Editorzustand',
    JSON.stringify(store.aktivesWandelement().prestress.columns_grid)===JSON.stringify([...autoK,frei].sort((a,b)=>a-b)));
  // Zu wenige Achsen: [V-2] verletzt — Befund benannt in Warnung und Hinweis, nichts korrigiert.
  WP.setManualCols([0]);
  const ug=WP.RESULT.wandelement.validation.ungehaltene_steine;
  ok('[V-9]/[V-2] ungehaltene Steine stehen benannt in den Warnungen (Zahl, Lage, Raster)',
    ug.length>0 && warnT().includes('⚠ Spannachsen [V-9]: '+ug.length+' Stein(e)')
    && /Lage \d+ ab Raster \d+ \(i[23]\)/.test(warnT()));
  ok('[V-9]/[V-2] … und der Hinweis verweist darauf, ohne zu korrigieren',
    hin().textContent.includes(ug.length+' Stein(e) ohne Spannachse [V-2]')
    && JSON.stringify(WP.RESULT.wandelement.prestress.columns_grid)==='[0]');
  WP.setManualCols(null);
  ok('[V-9] Zurück zu Auto: Hinweis, Badge und Warnung verschwinden',
    badge().hidden===true && hin().hidden===true && !/Spannachsen \[V-9\]/.test(warnT()));
  ok('[V-9] `hidden` wirkt trotz `.badge{display}` — eigene Regel im CSS',
    /\.badge\[hidden\],\.achshinweis\[hidden\]\{display:none\}/.test(html));
  ok('[V-9] Hinweis steht nicht auf dem Zeichnungsblatt (Modul 7 unberuehrt)',
    !/manuell gesetzt|Spannachsen manuell/.test(readFileSync(new URL('../../docs/shared/sembla-zeichnung.js', import.meta.url),'utf8')));
}

// ---------------------------------------------------------------------------------------------
// Issue #93: Zwischenspannpunkte (Einlegeblech) lagengenau planen — Auto-Anzeige, Hinzufuegen,
// Verschieben, Loeschen, „Zurueck zu Auto" bis zum GESPEICHERTEN Wandelement, plus das
// gemeinsame C-Profil-Symbol aus sembla-montage.js.
setzeLaenge(2000); document.getElementById('hgt').value='2600';
document.getElementById('modus').value='auto'; WP.run();
{
  const svg=()=>document.getElementById('plan').innerHTML;
  // [A-15] Auto: Vorgabereihe der Wand = innere Lagen-Oberkante mit kleinstem Abstand zur halben
  // maximalen Wandhoehe, Gleichstand zur HOEHEREN (Felix 11.12.2026: 2600 -> 1400 statt 1200).
  const zp=WP.zwischenpunkte;
  ok('[#93] Auto: je Spannachse genau ein Punkt',
    zp.length===WP.RESULT.wandelement.tension_columns.length);
  ok('[#93] Auto: lagengenau auf 1400 mm (Gleichstand -> hoehere Oberkante)',
    zp.length>0 && zp.every(x=>x.z_mm===1400));
  ok('[#93] Auto wird NICHT gespeichert (kein Feld im Wandelement)',
    !('zwischenpunkte_mm' in store.aktivesWandelement().prestress)
    && WP.RESULT.wandelement.prestress.zwischenpunkte_mm===undefined);
  // [A-14] Das Symbol ist das GETEILTE aus sembla-montage.js — Zeichenkette und Kennfarbe
  // muessen exakt uebereinstimmen (kein modul-eigenes Symbol, kein lokaler Hex-Wert).
  const einPunkt=zp[0];
  ok('[#93] Wandansicht zeichnet je Punkt das gemeinsame C-Profil-Symbol',
    (svg().match(/<polyline class="zsp"/g)||[]).length===zp.length);
  ok('[#93] C-Profil ist nach UNTEN geoeffnet (Balken oben, zwei Schenkel nach unten)', (()=>{
    const m=svg().match(/<polyline class="zsp" points="([^"]+)"/);
    if(!m) return false;
    const p=m[1].split(' ').map(t=>t.split(',').map(Number));
    // SVG-y waechst nach unten: die beiden Enden liegen UNTER dem Balken, der Balken ist waagerecht.
    return p.length===4 && p[1][1]===p[2][1] && p[0][1]>p[1][1] && p[3][1]>p[2][1]
      && p[0][0]===p[1][0] && p[2][0]===p[3][0];
  })());
  ok('[#93] Kennfarbe und Klartext kommen aus sembla-montage.js',
    svg().includes(MONT.ZWISCHENPUNKT.farbe) && zleg().includes(MONT.ZWISCHENPUNKT.label)
    && !/#0a7d6b/.test(html));
  ok('[#93] Symbolgeometrie ist die geteilte Funktion (identische Zeichenkette)',
    svg().includes(MONT.zwischenpunktSvg(0,0,{klasse:'zsp'}).slice(0,26)));
  // Hinzufuegen: aus dem Auto-Stand wird ein Override, der ans Wandelement geht.
  WP.setZpEdit(true);
  ok('[#93] Werkzeug an + Hoehenlinien gezeichnet', WP.zpEdit===true && /stroke-dasharray="6 4"/.test(svg()));
  WP.addZpAt(400); WP.run();
  ok('[#93] Punkt hinzufuegen (400 mm) landet im gespeicherten Override',
    JSON.stringify(store.aktivesWandelement().prestress.zwischenpunkte_mm)==='[400,1400]');
  ok('[#93] beide Punkte wirksam gezeichnet',
    (svg().match(/<polyline class="zsp"/g)||[]).length===2*WP.RESULT.wandelement.tension_columns.length);
  // Verschieben: 400 -> 800 (weiterhin lagengenau)
  WP.setManualZp([800,1200]);
  ok('[#93] Punkt verschieben (400 -> 800)',
    JSON.stringify(store.aktivesWandelement().prestress.zwischenpunkte_mm)==='[800,1200]');
  // Loeschen ueber die Auswahl (wie im Bedienweg „Punkt loeschen")
  WP.selZp(800); WP.delZp(800); WP.run();
  ok('[#93] Punkt loeschen laesst genau den anderen stehen',
    JSON.stringify(store.aktivesWandelement().prestress.zwischenpunkte_mm)==='[1200]');
  // [A-17] Ausdrueckliche LEERE Auswahl ist „keine Punkte" und faellt NICHT auf Auto zurueck.
  WP.setManualZp([]);
  ok('[#93] leere Auswahl: keine Punkte, kein Rueckfall auf Auto',
    WP.zwischenpunkte.length===0
    && JSON.stringify(store.aktivesWandelement().prestress.zwischenpunkte_mm)==='[]'
    && !/<polyline class="zsp"/.test(svg()));
  // Ungueltige Werte werden benannt und NICHT auf eine andere Lage gerundet.
  WP.setManualZp([1200,1250,9999]);
  ok('[#93] ungueltige Werte benannt statt gerundet',
    JSON.stringify(WP.RESULT.wandelement.prestress.zwischenpunkte_mm)==='[1200]'
    && (WP.RESULT.wandelement.validation.zwischenpunkt_fehler||[]).length===2
    && /Zwischenspannpunkte \[A-17\]/.test(document.getElementById('warns').textContent));
  // Zurueck zu Auto: Override verschwindet vollstaendig aus dem gespeicherten Element.
  WP.zpAuto();
  ok('[#93] Zurueck zu Auto: Override entfernt, nichts Abgeleitetes gespeichert',
    WP.manualZp===null && !('zwischenpunkte_mm' in store.aktivesWandelement().prestress)
    && WP.zwischenpunkte.every(x=>x.z_mm===1400));
  WP.setZpEdit(false);
  ok('[#93] Werkzeug aus: Hoehenlinien verschwinden, Symbole bleiben',
    !/stroke-dasharray="6 4"/.test(svg()) && /<polyline class="zsp"/.test(svg()));
  // Bloßes LADEN darf keinen Punkt schreiben ([P-1]): ein Element ohne Override bleibt ohne.
  // Verglichen wird der Vorspannblock, nicht das ganze Wandelement: applyWand() schaltet bei
  // gespeichertem `force_kN` auf den Nachweis-Modus und ändert dadurch zwei `verification`-
  // Felder — bestehendes Verhalten, das mit den Zwischenspannpunkten nichts zu tun hat.
  const vorher=JSON.stringify(store.aktivesWandelement().prestress);
  WP.applyWand(store.aktivesWandelement());
  ok('[#93] bloßes Laden schreibt keinen Punkt ins Element',
    JSON.stringify(store.aktivesWandelement().prestress)===vorher
    && !('zwischenpunkte_mm' in store.aktivesWandelement().prestress) && WP.manualZp===null);
  // [Z-7] Der Zuschnitt legt keine Kopplung auf eine wirksame Punkthoehe.
  ok('[#93]/[Z-7] keine Kopplung auf einer Zwischenspannpunkt-Hoehe', (()=>{
    const w=WP.RESULT.wandelement;
    const hoehen=new Set(wirksameZwischenpunkte(w).map(x=>x.k+'@'+x.z_mm));
    for(const col of w.tension_columns) for(const sg of col.segments){
      const enden=MONT.stangenEnden(w,sg);
      for(const z of enden.slice(0,-1)) if(hoehen.has(col.k+'@'+z)) return false;
    }
    return true;
  })());
}
document.getElementById('hgt').value='2600'; WP.run();

// ---------------------------------------------------------------------------------------------
// Issue #96 / [A-24]: Ausgleichspunkt-Editor in Modul 1.
// Gefahren wird der ECHTE Pfad OHNE MAUS ueber die WP-API: Editor an, Punkt hinzufuegen,
// verschieben, loeschen, „Zurueck zu Auto" — und nach jedem Schritt wird nicht das Formular,
// sondern das GESPEICHERTE Wandelement geprueft (`store.aktivesWandelement()`). Genau das ist
// der Speicher-Lade-Umlauf: run() -> vorgaben() -> Engine -> Core -> persistAktiv -> Speicher.
// ---------------------------------------------------------------------------------------------
// [A-10] (08.12.2026) 1875 statt 2000 mm: mit dem neuen Blechsatz liegt bei 2000 mm ein
// Auffuellpunkt auf 207,5 mm (Achsversatz [A-23]), den der Override als nicht ganzzahlig abweist.
setzeLaenge(1875); document.getElementById('hgt').value='2600';
document.getElementById('modus').value='auto'; WP.setZpEdit(false); WP.setAxisEdit(false); WP.run();
{
  const svg=()=>document.getElementById('plan').innerHTML;
  const ps=()=>store.aktivesWandelement().prestress;
  const xs=()=>WP.ausgleichspunkte.map(p=>p.x_mm);
  // Ausgangslage: verteilt nach [A-20]…[A-23], nichts davon gespeichert.
  const auto=xs();
  // Fassung 14.12.2026 (Felix): Randplatten 25 mm innen, Abstand <= 350 mm -> 7 Punkte.
  ok('[#96] Auto: die Verteilung liefert Punkte (1,875 m -> 25 … 1850, Abstand <= 350)',
    auto.length===7 && auto[0]===25 && auto[auto.length-1]===1850
    && auto.every((x,i)=>i===0||x-auto[i-1]<=350));
  ok('[#96] Auto wird NICHT gespeichert (kein Feld im Wandelement)',
    !('ausgleich_override_mm' in ps()) && WP.manualAg===null
    && WP.ausgleichspunkte.every(p=>p.art!=='manuell'));
  // Die GRIFFE sind Bedienhilfe und nur im Editiermodus da; die MARKE selbst zeichnet Modul 1
  // seit #97 dauerhaft (eigener Block unten) und ohne Klasse — sie faellt hier nicht hinein.
  ok('[#96] Auto: keine Griffe in der Wandansicht (nur die dauerhafte Marke nach #97)',
    !/class="agp"/.test(svg()) && !/class="agneu"/.test(svg()));
  // Werkzeug an: Griffe erscheinen, aus dem Auto-Stand wird ein bearbeitbarer Override.
  WP.setAgEdit(true);
  ok('[#96] Werkzeug an + Griffe am Wandfuss gezeichnet',
    WP.agEdit===true && /class="agp"/.test(svg()) && /class="agneu"/.test(svg())
    && (svg().match(/class="agp"/g)||[]).length===auto.length);
  ok('[#96] Einschalten allein schreibt noch nichts', !('ausgleich_override_mm' in ps()));
  // Exklusivitaet in BEIDE Richtungen — gegen Durchbruch-, Achsen- und Zwischenspannpunkt-Modus.
  WP.setEdit(true); WP.setAgEdit(true);
  ok('[#96] Ausgleichs-Editor schaltet den Durchbruch-Modus ab', WP.agEdit===true);
  WP.setAxisEdit(true);
  ok('[#96] Achsen-Editor schaltet den Ausgleichs-Editor ab', WP.axisEdit===true && WP.agEdit===false);
  WP.setAgEdit(true);
  ok('[#96] und umgekehrt', WP.agEdit===true && WP.axisEdit===false);
  WP.setZpEdit(true);
  ok('[#96] Zwischenspannpunkt-Editor schaltet den Ausgleichs-Editor ab',
    WP.zpEdit===true && WP.agEdit===false);
  WP.setAgEdit(true);
  ok('[#96] Ausgleichs-Editor schaltet den Zwischenspannpunkt-Editor ab',
    WP.agEdit===true && WP.zpEdit===false && WP.axisEdit===false);
  // Hinzufuegen: aus dem Auto-Stand wird ein Override, der ans Wandelement geht.
  WP.addAgAt(777); WP.run();
  const soll=[...auto,777].sort((a,b)=>a-b);
  ok('[#96] Punkt hinzufuegen (777 mm) landet im gespeicherten Override',
    JSON.stringify(ps().ausgleich_override_mm)===JSON.stringify(soll));
  ok('[#96] der Override ist die alleinige Quelle — genau diese Punkte, nichts aufgefuellt',
    JSON.stringify(xs())===JSON.stringify(soll)
    && WP.ausgleichspunkte.every(p=>p.art==='manuell'));
  // Verschieben: 777 -> 900 (ueber die Auswahl, wie der Zug es tut)
  WP.selAg(777); WP.setManualAg(soll.map(x=>x===777?900:x));
  const soll2=[...auto,900].sort((a,b)=>a-b);
  ok('[#96] Punkt verschieben (777 -> 900)',
    JSON.stringify(ps().ausgleich_override_mm)===JSON.stringify(soll2)
    && JSON.stringify(xs())===JSON.stringify(soll2));
  // Loeschen ueber die Auswahl (wie im Bedienweg „Punkt loeschen")
  WP.selAg(900); WP.delAg(900); WP.run();
  ok('[#96] Punkt loeschen laesst genau die anderen stehen',
    JSON.stringify(ps().ausgleich_override_mm)===JSON.stringify(auto));
  // Ein Wandende darf weg — es wird KEIN Pflichtpunkt nachgeschoben ([A-24] sperrt [A-21]).
  WP.selAg(25); WP.delAg(25); WP.run();
  ok('[#96] geloeschtes Wandende wird nicht nachgeschoben',
    !xs().includes(25) && xs().length===auto.length-1
    && JSON.stringify(xs())===JSON.stringify(ps().ausgleich_override_mm));
  // [A-24] Ausdrueckliche LEERE Auswahl ist „keine Punkte" und faellt NICHT auf Auto zurueck.
  WP.setManualAg([]);
  ok('[#96] leere Auswahl: keine Punkte, kein Rueckfall auf die Verteilung',
    xs().length===0 && JSON.stringify(ps().ausgleich_override_mm)==='[]'
    && !/class="agp"/.test(svg()));
  // Ungueltige Werte werden benannt und NICHT auf eine erreichbare Lage gerundet.
  WP.setManualAg([500,2001,-5]);
  ok('[#96] ungueltige Werte benannt statt gerundet',
    JSON.stringify(xs())==='[500]'
    && (WP.RESULT.wandelement.validation.ausgleich_fehler||[]).length===2
    && /Ausgleichspunkte \[A-24\]/.test(document.getElementById('warns').textContent));
  // Speicher-Lade-Umlauf: das gespeicherte Element zurueck ins Formular -> dieselbe Liste.
  WP.setManualAg([250,1250,1800]);
  const gespeichert=JSON.parse(JSON.stringify(store.aktivesWandelement()));
  ok('[#96] Umlauf: der Override steht so im gespeicherten Element',
    JSON.stringify(gespeichert.prestress.ausgleich_override_mm)==='[250,1250,1800]');
  WP.applyWand(gespeichert); WP.run();
  ok('[#96] Umlauf: Laden liefert dieselbe Override-Liste zurueck',
    JSON.stringify(WP.manualAg)==='[250,1250,1800]'
    && JSON.stringify(xs())==='[250,1250,1800]'
    && JSON.stringify(store.aktivesWandelement().prestress.ausgleich_override_mm)==='[250,1250,1800]');
  // Zurueck zu Auto: Override verschwindet vollstaendig, die Verteilung ist wieder da.
  WP.agAuto();
  ok('[#96] Zurueck zu Auto: Override entfernt, nichts Verteiltes gespeichert',
    WP.manualAg===null && !('ausgleich_override_mm' in ps())
    && JSON.stringify(xs())===JSON.stringify(auto)
    && WP.ausgleichspunkte.every(p=>p.art!=='manuell'));
  WP.setAgEdit(false);
  ok('[#96] Werkzeug aus: die Griffe verschwinden wieder',
    !/class="agp"/.test(svg()) && !/class="agneu"/.test(svg()));
  // Blosses LADEN darf keinen Punkt schreiben ([P-1]): ein Element ohne Override bleibt ohne.
  const vorherAg=JSON.stringify(ps());
  WP.applyWand(store.aktivesWandelement());
  ok('[#96] blosses Laden schreibt keinen Ausgleichspunkt ins Element',
    JSON.stringify(ps())===vorherAg && !('ausgleich_override_mm' in ps()) && WP.manualAg===null);
}

// ---------------------------------------------------------------------------------------------
// Issue #97: die Ausgleichspunkte stehen DAUERHAFT als Marke unter dem Bodenblech.
// Gefahren wird der echte Modul-1-Pfad OHNE geoeffneten Editor. Gezeichnet wird ueber
// `ausgleichspunktSvg()` aus sembla-montage.js — DERSELBE Weg und derselbe
// Darstellungsschluessel wie im Blatt von Modul 7 ([D-4]); Modul 1 fuehrt dafuer keine eigene
// Marke und keinen eigenen Hex-Wert.
// ---------------------------------------------------------------------------------------------
{
  const svg=()=>document.getElementById('plan').innerHTML;
  const AGF=MONT.AUSGLEICHSPUNKT.farbe;
  // Spitzen der Marken (gefuellte Dreiecke in der Kennfarbe), aufsteigend.
  const spitzen=()=>[...svg().matchAll(new RegExp(
    '<polygon points="([-\\d.]+),([-\\d.]+) [-\\d.]+,([-\\d.]+) [-\\d.]+,[-\\d.]+" fill="'
    +AGF+'"/>','g'))].map(m=>({x:+m[1],y:+m[2],u:+m[3]})).sort((a,b)=>a.x-b.x);
  // Unterkante des Bodenblechs in der Ansicht (Blechrechtecke der untersten Reihe).
  const blechUk=()=>{ const r=[...svg().matchAll(
      /<rect x="([-\d.]+)" y="([-\d.]+)" width="([-\d.]+)" height="([-\d.]+)" fill="(#5b6673|#e8702a)"/g)]
      .map(m=>({x:+m[1],y:+m[2],w:+m[3],h:+m[4]}));
    if(!r.length) return null;
    const unten=r.filter(t=>t.y===r[0].y);
    return { uk:unten[0].y+unten[0].h, x0:Math.min(...unten.map(t=>t.x)) }; };

  setzeLaenge(3000); document.getElementById('hgt').value='2600';
  WP.setAgEdit(false); WP.setZpEdit(false); WP.setAxisEdit(false); WP.setEdit(false); WP.run();
  const AGP=WP.ausgleichspunkte.map(p=>p.x_mm);
  const sc97=WP.ansichtSc();
  ok('[#97] ohne geoeffneten Editor steht je Ausgleichspunkt eine Marke in der Wandansicht',
    WP.agEdit===false && AGP.length>2 && spitzen().length===AGP.length
    && !/class="agp"/.test(svg()) && !/class="agneu"/.test(svg()));
  ok('[#97] die Marken sitzen an genau den x-Positionen aus w.ausgleichspunkte',
    (()=>{ const b=blechUk(); if(!b) return false;
      const sp=spitzen();
      return AGP.every((xm,i)=>Math.abs(sp[i].x-(b.x0+xm*sc97))<1e-9); })());
  ok('[#97] jede Marke haengt UNTER der Blechunterkante (Spitze auf der Kante)',
    (()=>{ const b=blechUk(); if(!b) return false;
      return spitzen().every(p=>Math.abs(p.y-b.uk)<1e-9 && p.u>b.uk); })());
  // Rueckansicht: die x-Achse spiegelt, die Marke ist symmetrisch und bleibt in der Wand.
  ok('[#97] auch die Rueckansicht zeigt alle Marken innerhalb der Wand', (()=>{
    document.getElementById('viewToggle').dispatch('click');
    const sp=spitzen(), b=blechUk();
    document.getElementById('viewToggle').dispatch('click');
    if(!b||sp.length!==AGP.length) return false;
    return sp.every(p=>p.x>=b.x0-1e-9 && p.x<=b.x0+3000*sc97+1e-9); })());
  // Editor an: die Marke bleibt: sie ist das BAUTEIL, die Griffe sind Bedienhilfe daneben.
  WP.setAgEdit(true);
  ok('[#97] mit geoeffnetem Editor bleiben die Marken stehen, zusaetzlich zu den Griffen',
    spitzen().length===AGP.length && /class="agp"/.test(svg()));
  // Die Griffe nehmen ihre Kennfarbe aus dem Darstellungsschluessel ([D-4]) — das frueher
  // lokale Violett `#8a5cf6` lag dem Reststueck-Violett `#7a3fd6` zu nahe.
  ok('[#97] die Editorgriffe tragen die Kennfarbe des Schluessels, kein zweiter Hex-Wert',
    new RegExp('class="agp"[^>]*stroke="'+AGF+'"').test(svg())
    && new RegExp('class="agneu"[^>]*stroke="'+AGF+'"').test(svg())
    && !/#8a5cf6/.test(svg()) && !/#8a5cf6/.test(html));
  WP.setAgEdit(false); WP.run();
  ok('[#97] Modul 1 fuehrt keine eigene Marke: gezeichnet wird die geteilte Funktion',
    /ausgleichspunktSvg\(RESULT\.wandelement/.test(html)
    && /ausgleichspunktSvg=S\.ausgleichspunktSvg/.test(html)
    && !new RegExp(AGF,'i').test(html));
  // Legende: der Eintrag steht genau dann da, wenn die Wand Punkte fuehrt.
  ok('[#97] die Zuschnittlegende nennt den Ausgleichspunkt mit Klartext und Form',
    (()=>{ const t=document.getElementById('zLegende').innerHTML;
      return t.includes(MONT.AUSGLEICHSPUNKT.label) && t.includes('class="agp"')
        && t.includes(AGF); })());
  // Ohne Punkte ([A-24] leere Auswahl): keine Marke, kein Legendeneintrag.
  WP.setManualAg([]);
  ok('[#97] ohne Ausgleichspunkte: keine Marke und kein Legendeneintrag',
    WP.ausgleichspunkte.length===0 && spitzen().length===0
    && !svg().includes(AGF)
    && !document.getElementById('zLegende').innerHTML.includes(MONT.AUSGLEICHSPUNKT.label));
  // Gegenprobe: die Darstellung hat KEINE Rechenwirkung. Segmente, Stangenstuecke und alle
  // Stuecklistenmengen ausser der Punktzahl selbst sind wertgleich, ob mit oder ohne Punkte
  // und ob der Editor offen ist oder nicht.
  const kern=w=>JSON.stringify({ cols:w.tension_columns, bom:w.bom,
    mengen:BOM.semblaBom(w).ausgleichspunkte!=null
      ? Object.fromEntries(Object.entries(BOM.semblaBom(w))
          .filter(([k])=>k!=='ausgleichspunkte')) : null });
  const ohneP=kern(store.aktivesWandelement());
  WP.agAuto(); WP.run();
  const mitP=kern(store.aktivesWandelement());
  WP.setAgEdit(true); WP.run();
  const mitEditor=kern(store.aktivesWandelement());
  WP.setAgEdit(false); WP.run();
  ok('[#97] keine Rechenwirkung: Segmente und Mengen sind wertgleich (Gegenprobe)',
    mitP===ohneP && mitEditor===mitP
    && BOM.semblaBom(store.aktivesWandelement()).ausgleichspunkte
       ===store.aktivesWandelement().ausgleichspunkte.length);
}
// ---------------------------------------------------------------------------------------------
// Issue #95 / [A-26]/[A-27]: Deckenanschluss-Editor in Modul 1.
// Gefahren wird derselbe ECHTE Pfad OHNE MAUS wie bei #96: Editor an, Punkt hinzufuegen,
// verschieben, loeschen, „Zurueck zu Auto" — und nach jedem Schritt wird das GESPEICHERTE
// Wandelement geprueft (`store.aktivesWandelement()`), nicht das Formular. Gespeichert werden
// ACHSENRASTER-Indizes, nicht Millimeter.
// ---------------------------------------------------------------------------------------------
setzeLaenge(3250); document.getElementById('hgt').value='2600';
document.getElementById('modus').value='auto';
WP.setZpEdit(false); WP.setAxisEdit(false); WP.setAgEdit(false);
// Manuelle Achsen der 2,00-m-Wand ([V-9]) AUSDRUECKLICH setzen. Bis zum Editiermodus-Fix
// (Todoist 6hvWwjgqGfQVvgW5) hat schon das blosse Einschalten des Achsen-Editors im Abschnitt
// davor die Auto-Achsen eingefroren und hierher getragen — genau der behobene Fehler.
WP.setManualCols([1,3,5,8,11,13,15]);
{
  const svg=()=>document.getElementById('plan').innerHTML;
  const ps=()=>store.aktivesWandelement().prestress;
  const ks=()=>WP.deckenanschlusspunkte.map(p=>p.k);
  const achsen=()=>WP.RESULT.wandelement.tension_columns.map(c=>c.k);
  const auto=ks();
  // Ausgangslage: verteilt nach [A-26] (Fassung 2026-10-29, DA 2/DA 3) — je Wandende in
  // Feld 2 oder 3, nie in Feld 1, dazwischen hoechstens 1125 mm (9 Raster) —, nichts gespeichert.
  // Die Wand traegt hier noch die manuellen Achsen ([V-9]) aus dem Abschnitt davor; sie enden
  // bei k=14 einer 26-Raster-Wand. Rechts steht damit KEINE Achse in Feld 2–3: genommen wird
  // die naechste vorhandene Achse, und der Befund steht benannt in Modul 1 — nichts erfunden.
  const nG=WP.RESULT.wandelement.N_grid, aL=achsen()[achsen().length-1];
  ok('[A-26] Auto: links Feld 2–3, nie Feld 1, kein Abstand ueber 1125 mm',
    auto.length>=2 && auto[0]>=1 && auto[0]<=2 && auto[auto.length-1]===aL
    && auto.every(k=>k>=1 && nG-k>=2)
    && auto.every((k,i)=>i===0 || k-auto[i-1]<=9));
  ok('[A-26] rechts ohne Achse in Feld 2–3: naechste Achse genommen und in Modul 1 benannt',
    nG-aL>3
    && JSON.stringify(WP.RESULT.wandelement.validation.deckenanschluss_rand)
      ===JSON.stringify([{ende:'rechts',grund:'fehlt_feld_2_3',k:aL,feld:nG-aL}])
    // Das Feld folgt der letzten Achse (seit [V-12] vom 29.10.2026 k=15, also Feld 11).
    && new RegExp('Deckenanschluss \\[A-26\\]: rechtes Wandende: kein Anschluss in Feld 2–3 \\(nächster in Feld '+(nG-aL)+'\\)')
      .test(document.getElementById('warns').textContent));
  ok('[A-26] der Hinweis nennt die Randfelder',
    /Feld 2 oder 3 \(nie Feld 1\)/.test(document.getElementById('dcHinweis').textContent));
  ok('[#95] jeder Punkt liegt auf einer wirklichen Spannachse',
    auto.every(k=>achsen().includes(k)));
  ok('[#95] Auto wird NICHT gespeichert (kein Feld im Wandelement)',
    !('deckenanschluss_grid' in ps()) && WP.manualDc===null
    && WP.deckenanschlusspunkte.every(p=>p.art!=='manuell'));
  ok('[#95] Auto: keine Griffe in der Wandansicht (Griffe nur im Editiermodus)',
    !/class="dcp"/.test(svg()) && !/class="dcneu"/.test(svg()));
  // [P-24]/[D-10]/#97: Die DAUERHAFTE Darstellung ist das rote Z — sie haengt NICHT am
  // Editiermodus und steht auch ohne ihn im Bild, je Anschlusspunkt genau einmal.
  ok('[#95] Wandansicht zeichnet je Anschlusspunkt das gemeinsame Z-Symbol',
    (svg().match(/<polyline class="dcs"/g)||[]).length===auto.length);
  ok('[#95] das Z ist offen, oberer Schenkel links, unterer rechts', (()=>{
    const m=svg().match(/<polyline class="dcs" points="([^"]+)"[^>]*fill="none"/);
    if(!m) return false;
    const p=m[1].split(' ').map(t=>t.split(',').map(Number));
    // SVG-y waechst nach unten: der obere Schenkel liegt LINKS und hoeher, der untere RECHTS.
    return p.length===4 && p[0][1]===p[1][1] && p[2][1]===p[3][1] && p[0][1]<p[2][1]
      && p[0][0]<p[1][0] && p[1][0]===p[2][0] && p[2][0]<p[3][0]; })());
  ok('[#95] Kennfarbe und Klartext kommen aus sembla-montage.js',
    svg().includes(MONT.DECKENANSCHLUSS.farbe)
    && zleg().includes(MONT.DECKENANSCHLUSS.label)
    // Kein lokaler Hex-Wert in Modul 1 — auch nicht an den Griffen des Editiermodus ([D-4]).
    && !/#c0392b/.test(html));
  ok('[#95] Symbolgeometrie ist die geteilte Funktion (identische Zeichenkette)',
    svg().includes(MONT.deckenanschlussSvg(0,0,1,{klasse:'dcs'}).slice(0,26)));
  // #112: die Gewindestange liegt VOR dem Symbol.
  ok('[#112] das Symbol steht vor den Straengen — die Gewindestange bleibt im Vordergrund',
    svg().indexOf('<polyline class="dcs"')
      < svg().indexOf(`stroke="${MONT.stueckFarbe('standard')}"`));
  // --- #97: die LAGE des Z am ECHTEN Modul-1-Ansichtspfad ------------------------------------
  // Gemeldet war: der senkrechte Zug lag auf der Gewindestangenachse (und damit unter ihr), der
  // untere Schenkel auf der Wandoberkante (und damit unter der Spannplatte). Geprueft wird an
  // der gezeichneten Ansicht gegen die dort wirklich gezeichneten Bauteile — die Achse kommt aus
  // den STANGENLINIEN, die Bezugskante aus der Spannplatte bzw., wo oben ein Kopfblech sitzt,
  // aus der auf der Wandoberkante sitzenden Spannmutter. Nachgerechnet wird nichts.
  {
    const E97=MONT.SPANN_EINHEIT.ansicht, M=MONT.SPANN_MM, EPS=1e-6;
    const zeichen=()=>{
      const t=svg();
      const zs=[...t.matchAll(/<polyline class="dcs" points="([^"]+)"[^>]*stroke-width="([-\d.]+)"/g)]
        .map(m=>({p:m[1].split(' ').map(q=>q.split(',').map(Number)), sw:+m[2]}));
      const ax=[...(/<g class="stg">([\s\S]*?)<\/g>/.exec(t)||['',''])[1]
        .matchAll(/<line x1="([-\d.]+)" y1="[-\d.]+" x2="([-\d.]+)"/g)]
        .filter(m=>m[1]===m[2]).map(m=>+m[1]);
      const rects=f=>[...t.matchAll(new RegExp('<rect x="([-\\d.]+)" y="([-\\d.]+)" '
        +'width="([-\\d.]+)" height="([-\\d.]+)" fill="'+f+'"/>','g'))]
        .map(m=>({x:+m[1],y:+m[2],b:+m[3],h:+m[4]}));
      return {zs, ax, platten:rects(MONT.SPANN_FARBE.platte),
        muttern:rects(MONT.SPANN_FARBE.mutter).filter(r=>Math.abs(r.h-M.mutter_h*E97)<1e-6)};
    };
    const achseVon=z=>z.p[1][0]+M.dc_versatz*E97;
    // Bezugskante je Achse: die Oberkante der dort gezeichneten Spannplatte — und wo oben ein
    // KOPFBLECH sitzt und es gar keine Platte gibt, die benannte feste Symbollage ueber der
    // Wandoberkante. Kein Sonderfall, kein erfundenes Mass.
    const bezug=(g,ax)=>{
      const p=g.platten.filter(r=>Math.abs((r.x+r.b/2)-ax)<1e-6).sort((a,b)=>a.y-b.y)[0];
      if(p) return p.y;
      const m=g.muttern.filter(r=>Math.abs((r.x+r.b/2)-ax)<1e-6).sort((a,b)=>a.y-b.y)[0];
      return m ? (m.y+m.h)-M.platte_h*E97 : null;
    };
    const g=zeichen();
    ok('[#97] der senkrechte Zug steht LINKS neben der Gewindestangenachse',
      g.zs.length===auto.length && g.zs.every(z=>z.p[1][0]===z.p[2][0]
        && g.ax.some(x=>Math.abs(x-achseVon(z))<1e-6 && z.p[1][0]<x)));
    ok('[#97] der untere Schenkel kreuzt die Achse nach rechts',
      g.zs.every(z=>z.p[2][0]<achseVon(z) && z.p[3][0]>achseVon(z)));
    ok('[#97] der untere Schenkel liegt vollstaendig oberhalb der Plattenoberkante',
      g.zs.every(z=>{ const b=bezug(g,achseVon(z));
        return b!==null && (z.p[2][1]+z.sw/2)<=b+EPS; }));
    ok('[#97] und er bleibt unterhalb der Spannmutteroberkante',
      g.zs.every(z=>{ const b=bezug(g,achseVon(z));
        return b!==null && (z.p[2][1]-z.sw/2)>=b-M.mutter_h*E97-EPS; }));
    ok('[#97] die feste Orientierung bleibt: oben links, unten rechts',
      g.zs.every(z=>z.p[0][0]<z.p[1][0] && z.p[2][0]<z.p[3][0] && z.p[0][1]<z.p[2][1]));
    // Verglichen wird gegen die ANKER — also die Rechtecke OHNE Klasse (Spannplatte und die auf
    // ihr sitzende Spannmutter). Die Kopplungsmuttern (`class="kop"`) stehen nach #112
    // ausdruecklich spaeter und sind hier nicht gemeint.
    ok('[#97] Reihenfolge in der Ansicht: Anker -> Symbol -> Gewindestange', (()=>{
      const t=svg(), i=t.indexOf('<polyline class="dcs"');
      const re=new RegExp('<rect x="[-\\d.]+" y="[-\\d.]+" width="[-\\d.]+" height="[-\\d.]+"'
        +' fill="(?:'+MONT.SPANN_FARBE.platte+'|'+MONT.SPANN_FARBE.mutter+')"/>','g');
      const anker=[...t.matchAll(re)].map(m=>m.index);
      return anker.length>0 && Math.max(...anker)<i && i<t.indexOf('<g class="stg">'); })());
    // [D-4]: dieselbe Regel wie im Blatt — die Ansicht ruft dieselbe Funktion mit ihrer eigenen
    // Einheit auf und legt das Symbol um denselben Versatz neben die Achse.
    ok('[#97] Modul 1 legt das Symbol nach derselben Regel wie Modul 7',
      g.zs.every(z=>Math.abs((achseVon(z)-z.p[1][0])/E97-M.dc_versatz)<1e-9));
  }
  // Werkzeug an: Griffe je Punkt, blasse Marke je freier Achse.
  WP.setDcEdit(true);
  ok('[#95] Werkzeug an + Griffe an der Wandoberkante gezeichnet',
    WP.dcEdit===true && /class="dcp"/.test(svg())
    && (svg().match(/class="dcp"/g)||[]).length===auto.length
    && (svg().match(/class="dcneu"/g)||[]).length===achsen().length-auto.length);
  ok('[#95] Einschalten allein schreibt noch nichts', !('deckenanschluss_grid' in ps()));
  // Exklusivitaet in BEIDE Richtungen — gegen alle drei bestehenden Modi und den Durchbruch.
  WP.setEdit(true); WP.setDcEdit(true);
  ok('[#95] Deckenanschluss-Editor schaltet den Durchbruch-Modus ab', WP.dcEdit===true);
  WP.setAxisEdit(true);
  ok('[#95] Achsen-Editor schaltet den Deckenanschluss-Editor ab',
    WP.axisEdit===true && WP.dcEdit===false);
  WP.setDcEdit(true);
  ok('[#95] und umgekehrt', WP.dcEdit===true && WP.axisEdit===false);
  WP.setZpEdit(true);
  ok('[#95] Zwischenspannpunkt-Editor schaltet ihn ab', WP.zpEdit===true && WP.dcEdit===false);
  WP.setAgEdit(true);
  ok('[#95] Ausgleichs-Editor ebenso', WP.agEdit===true && WP.dcEdit===false);
  WP.setDcEdit(true);
  ok('[#95] Deckenanschluss-Editor schaltet alle drei ab',
    WP.dcEdit===true && WP.zpEdit===false && WP.agEdit===false && WP.axisEdit===false);
  // Hinzufuegen: aus dem Auto-Stand wird ein Override, der ans Wandelement geht.
  const frei=achsen().find(k=>!auto.includes(k));
  WP.addDcAt(frei); WP.run();
  const soll=[...auto,frei].sort((a,b)=>a-b);
  ok('[#95] Punkt hinzufuegen landet im gespeicherten Override',
    JSON.stringify(ps().deckenanschluss_grid)===JSON.stringify(soll));
  ok('[#95] der Override ist die alleinige Quelle — genau diese Achsen, nichts aufgefuellt',
    JSON.stringify(ks())===JSON.stringify(soll)
    && WP.deckenanschlusspunkte.every(p=>p.art==='manuell'));
  // Verschieben ueber die Auswahl (wie der Zug es tut) — Ziel ist wieder eine Spannachse.
  const frei2=achsen().find(k=>!soll.includes(k));
  WP.selDc(frei); WP.setManualDc(soll.map(k=>k===frei?frei2:k));
  const soll2=[...auto,frei2].sort((a,b)=>a-b);
  ok('[#95] Punkt verschieben (Fang auf die naechste Spannachse)',
    JSON.stringify(ps().deckenanschluss_grid)===JSON.stringify(soll2)
    && JSON.stringify(ks())===JSON.stringify(soll2));
  // Loeschen ueber die Auswahl (Bedienweg „Punkt loeschen")
  WP.selDc(frei2); WP.delDc(frei2); WP.run();
  ok('[#95] Punkt loeschen laesst genau die anderen stehen',
    JSON.stringify(ps().deckenanschluss_grid)===JSON.stringify(auto));
  // Eine Randachse darf weg — es wird nichts nachgeschoben ([A-27] sperrt [A-26]).
  WP.selDc(auto[0]); WP.delDc(auto[0]); WP.run();
  ok('[#95] geloeschte Randachse wird nicht nachgeschoben',
    !ks().includes(auto[0]) && ks().length===auto.length-1
    && JSON.stringify(ks())===JSON.stringify(ps().deckenanschluss_grid));
  // [A-27] … aber benannt: links steht jetzt bis Feld 3 kein Anschluss mehr (DA 2).
  ok('[A-27] fehlender Anschluss bis Feld 3 wird in Modul 1 benannt',
    (WP.RESULT.wandelement.validation.deckenanschluss_rand||[])
      .some(b=>b.ende==='links' && b.grund==='fehlt_feld_2_3')
    && /Deckenanschluss \[A-26\]: linkes Wandende: kein Anschluss in Feld 2–3/
      .test(document.getElementById('warns').textContent));
  // [A-27] Ausdrueckliche LEERE Auswahl ist „kein Deckenanschluss" und faellt NICHT auf Auto zurueck.
  WP.setManualDc([]);
  ok('[#95] leere Auswahl: keine Punkte, kein Rueckfall auf die Verteilung',
    ks().length===0 && JSON.stringify(ps().deckenanschluss_grid)==='[]'
    && !/class="dcp"/.test(svg()));
  // Werte ohne Spannachse werden benannt und NICHT auf die Nachbarachse geschoben.
  const keineAchse=[...Array(WP.RESULT.wandelement.N_grid).keys()].find(k=>!achsen().includes(k));
  WP.setManualDc([auto[1],keineAchse,999]);
  ok('[#95] Werte ohne Spannachse benannt statt verschoben',
    JSON.stringify(ks())===JSON.stringify([auto[1]])
    && (WP.RESULT.wandelement.validation.deckenanschluss_fehler||[]).length===2
    && /Deckenanschluss \[A-27\]/.test(document.getElementById('warns').textContent));
  // Speicher-Lade-Umlauf: das gespeicherte Element zurueck ins Formular -> dieselbe Liste.
  WP.setManualDc([auto[0],auto[2]]);
  const gespeichertDc=JSON.parse(JSON.stringify(store.aktivesWandelement()));
  ok('[#95] Umlauf: der Override steht so im gespeicherten Element',
    JSON.stringify(gespeichertDc.prestress.deckenanschluss_grid)===JSON.stringify([auto[0],auto[2]]));
  WP.applyWand(gespeichertDc); WP.run();
  ok('[#95] Umlauf: Laden liefert dieselbe Override-Liste zurueck',
    JSON.stringify(WP.manualDc)===JSON.stringify([auto[0],auto[2]])
    && JSON.stringify(ks())===JSON.stringify([auto[0],auto[2]])
    && JSON.stringify(ps().deckenanschluss_grid)===JSON.stringify([auto[0],auto[2]]));
  // Zurueck zu Auto: Override verschwindet vollstaendig, die Verteilung ist wieder da.
  WP.dcAuto();
  ok('[#95] Zurueck zu Auto: Override entfernt, nichts Verteiltes gespeichert',
    WP.manualDc===null && !('deckenanschluss_grid' in ps())
    && JSON.stringify(ks())===JSON.stringify(auto)
    && WP.deckenanschlusspunkte.every(p=>p.art!=='manuell'));
  WP.setDcEdit(false);
  ok('[#95] Werkzeug aus: die Griffe verschwinden wieder',
    !/class="dcp"/.test(svg()) && !/class="dcneu"/.test(svg()));
  // Blosses LADEN darf keinen Punkt schreiben ([P-1]): ein Element ohne Override bleibt ohne.
  const vorherDc=JSON.stringify(ps());
  WP.applyWand(store.aktivesWandelement());
  ok('[#95] blosses Laden schreibt keinen Deckenanschluss ins Element',
    JSON.stringify(ps())===vorherDc && !('deckenanschluss_grid' in ps()) && WP.manualDc===null);
  // Modul 3 bleibt unberuehrt: der Override bewegt weder Spannachsen noch Stueckliste.
  const vorherBom=JSON.stringify(WP.RESULT.wandelement.bom);
  const vorherAchsen=JSON.stringify(achsen());
  WP.setManualDc([auto[0]]);
  ok('[#95] der Override aendert weder Spannachsen noch Stueckliste (keine Statik)',
    JSON.stringify(WP.RESULT.wandelement.bom)===vorherBom
    && JSON.stringify(achsen())===vorherAchsen);
  WP.dcAuto();
}

// ---------------------------------------------------------------------------------------------
// [A-26] Kurze Wand (Fassung 2026-11-10, Felix Bauroth 06./10.11.): DA 3 gilt erst ab 3 Feldern.
// Die 250-mm-Wand bekommt genau EINEN Anschluss je Wand in Feld 1, und Modul 1 zeigt den
// Pruefhinweis im Wortlaut des Rechenkerns — kein Randbefund „Feld 1 unzulaessig".
// ---------------------------------------------------------------------------------------------
WP.setManualCols(null); WP.zpAuto(); WP.agAuto(); WP.dcAuto(); WP.setDcEdit(false);
setzeLaenge(250); document.getElementById('hgt').value='2600';
document.getElementById('modus').value='auto'; WP.run();
{
  const we=WP.RESULT.wandelement, warns=document.getElementById('warns').textContent;
  ok('[A-26] 250-mm-Wand: genau ein Deckenanschluss, in Feld 1 am Wandanfang',
    we.N_grid===2 && JSON.stringify(WP.deckenanschlusspunkte.map(p=>p.k))==='[0]'
    && WP.deckenanschlusspunkte[0].art==='auto');
  ok('[A-26] 250-mm-Wand: Pruefhinweis mit Regel und Grund im Wandelement',
    (we.validation.deckenanschluss_kurzwand||[]).length===1
    && we.validation.deckenanschluss_kurzwand[0].regel==='A-26'
    && we.validation.deckenanschluss_kurzwand[0].grund==='feld_1'
    && !('deckenanschluss_rand' in we.validation));
  ok('[A-26] 250-mm-Wand: Modul 1 zeigt den Pruefhinweis, keinen Randbefund',
    warns.includes('Deckenanschluss [A-26]: '+we.validation.deckenanschluss_kurzwand[0].text)
    && !/unzulässig|kein Anschluss in Feld 2–3/.test(warns));
  ok('[A-26] 250-mm-Wand: der Editorhinweis nennt die Kurzwand-Regel',
    /genau einer je Wand in Feld 1/.test(document.getElementById('dcHinweis').textContent));
  // [P-25] Auch dieser Hinweis ist quittierbar — eigene Art, Abdruck aus den Befunddaten.
  ok('[P-25] 250-mm-Wand: der Kurzwand-Hinweis hat einen Knopf „geprüft“ (eigene Art)',
    document.getElementById('warns').innerHTML.includes('data-pruef="a26_deckenanschluss_kurzwand" data-fp="'
      +globalThis.window.SEMBLA.PH.abdruckFuerArt(we,'a26_deckenanschluss_kurzwand')+'"'));
  ok('[A-26] 250-mm-Wand: genau eine Baugruppe Deckenanschluss in der Stueckliste',
    WP.deckenanschlusspunkte.length===1 && !('deckenanschluss_grid' in store.aktivesWandelement().prestress));
}
setzeLaenge(375); WP.run();
ok('[A-26] ab 3 Feldern kein Kurzwand-Hinweis, Anschluss nicht in Feld 1',
  !('deckenanschluss_kurzwand' in WP.RESULT.wandelement.validation)
  && JSON.stringify(WP.deckenanschlusspunkte.map(p=>p.k))==='[1]'
  && !/Kurze Wand/.test(document.getElementById('warns').textContent));

// ---------------------------------------------------------------------------------------------
// Issue #138 / [A-28]…[A-30]: Auswahlmodus „Bodenblech aussparen" in Modul 1.
// Gefahren wird derselbe ECHTE Pfad OHNE MAUS wie bei #95/#96: Modus an, Rasterfelder ueber den
// delegierten Klickhoerer der Wandansicht an- und abwaehlen, zuruecksetzen — und nach jedem
// Schritt wird das GESPEICHERTE Wandelement geprueft (`store.aktivesWandelement()`), nicht das
// Formular. Gespeichert werden 125-mm-RASTERINDIZES, gerechnet wird ausschliesslich im Core.
// ---------------------------------------------------------------------------------------------
setzeLaenge(4000); document.getElementById('hgt').value='2600';
document.getElementById('modus').value='auto';
WP.setZpEdit(false); WP.setAxisEdit(false); WP.setAgEdit(false); WP.setDcEdit(false); WP.run();
{
  const planEl=document.getElementById('plan');
  const svg=()=>planEl.innerHTML;
  const we=()=>store.aktivesWandelement();
  const ps=()=>we().prestress;
  const bp=()=>we().base_plate;
  const vv=()=>WP.RESULT.wandelement.validation;
  const warns=()=>document.getElementById('warns').textContent;
  // Der Klick trifft GENAU das gezeichnete Rasterfeld: der delegierte Hoerer liest `data-as`
  // vom Ziel, so wie ihn die Oberflaeche ausloest. Kein Aufruf einer inneren Funktion.
  const klick=(k)=>planEl.dispatch('click',
    { target:{ getAttribute:(n)=>(n==='data-as'?String(k):null) } });
  const felder=()=>ps().base_plate_aussparungen_grid;
  const luecken=()=>bp().aussparungen||[];
  const gewaehlt=()=>(svg().match(/class="asz asx"/g)||[]).length;
  const zellen=()=>(svg().match(/class="asz[^"]*"/g)||[]).length;
  const teile=()=>MONT.bodenblechTeile(we());

  // Ausgangslage: kein Feld, keine Luecke, keine Bedienhilfe im Bild.
  ok('[#138] Ausgangslage: eine Wand ohne Aussparungen traegt kein Feld',
    !('base_plate_aussparungen_grid' in ps()) && WP.manualAs===null
    && luecken().length===0 && !/class="asz/.test(svg()));
  ok('[#138] ohne Aussparungen laeuft das Spannblech unten ueber die volle Wandlaenge',
    bp().laenge_mm===we().length_mm
    && teile().reduce((a,t)=>a+t.raster_mm,0)===we().length_mm);

  // Modus an: je Rasterfeld genau EIN anklickbares Feld, geschrieben ist noch nichts.
  WP.setAsEdit(true);
  const N=WP.RESULT.wandelement.N_grid;
  ok('[#138] Auswahlmodus an: je 125-mm-Rasterfeld genau ein anklickbares Feld',
    WP.asEdit===true && zellen()===N && gewaehlt()===0);
  ok('[#138] Einschalten allein schreibt noch nichts',
    !('base_plate_aussparungen_grid' in ps()) && luecken().length===0);
  // Exklusivitaet in BEIDE Richtungen — gegen alle vier bestehenden Modi und den Durchbruch.
  WP.setEdit(true); WP.setAsEdit(true);
  ok('[#138] der Auswahlmodus schaltet den Durchbruch-Modus ab', WP.asEdit===true);
  WP.setAxisEdit(true);
  ok('[#138] Achsen-Editor schaltet ihn ab', WP.axisEdit===true && WP.asEdit===false);
  WP.setAsEdit(true);
  ok('[#138] und umgekehrt', WP.asEdit===true && WP.axisEdit===false);
  WP.setZpEdit(true);  const nachZp=WP.asEdit;
  WP.setAgEdit(true);  const nachAg=WP.asEdit;
  WP.setDcEdit(true);  const nachDc=WP.asEdit;
  ok('[#138] Zwischenspann-, Ausgleichs- und Deckenanschluss-Editor schalten ihn ebenfalls ab',
    nachZp===false && nachAg===false && nachDc===false);
  WP.setAsEdit(true);
  ok('[#138] der Auswahlmodus schaltet alle vier ab',
    WP.asEdit===true && WP.zpEdit===false && WP.agEdit===false
    && WP.dcEdit===false && WP.axisEdit===false);
  // Jeder der vier Editoren uebernimmt beim Einschalten seinen Auto-Stand als Override — die
  // Gegenproben oben haben also Achsen, Zwischen-, Ausgleichs- und Deckenanschlusspunkte
  // materialisiert. Zurueckgenommen, damit dieser Abschnitt allein die Aussparungen misst und
  // die Gegenprobe „bit-genau die alte Wand" am Ende wirklich nur sie betrifft.
  WP.zpAuto(); WP.agAuto(); WP.dcAuto(); WP.setManualCols(null); WP.run();
  const ohneAussparung=JSON.stringify(we());

  // EINZELNES Feld am Rand.
  klick(0);
  ok('[#138] ein Randfeld anklicken schreibt die kanonische Eingabe',
    JSON.stringify(felder())==='[0]');
  ok('[#138] der Core rechnet daraus genau eine Luecke am Wandanfang',
    luecken().length===1 && luecken()[0].g0===0 && luecken()[0].g1===1
    && luecken()[0].x0_mm===0 && luecken()[0].x1_mm===125 && luecken()[0].laenge_mm===125);
  ok('[#138] das ausgewaehlte Feld ist in der Wandansicht gekennzeichnet', gewaehlt()===1);

  // MEHRERE und BENACHBARTE Felder in der Wandmitte.
  klick(16); klick(17);
  ok('[#138] mehrere und benachbarte Felder landen alle in der Eingabe',
    JSON.stringify(felder())==='[0,16,17]');
  ok('[#138] benachbarte Felder fasst der Core zu GENAU EINER Luecke zusammen ([A-28])',
    luecken().length===2
    && luecken()[1].g0===16 && luecken()[1].g1===18
    && luecken()[1].x0_mm===2000 && luecken()[1].x1_mm===2250 && luecken()[1].laenge_mm===250);
  ok('[#138] alle gewaehlten Felder sind einzeln gekennzeichnet', gewaehlt()===3);

  // [A-29] Kein Teil ueberbrueckt eine Luecke, und die ausgesparte Laenge erzeugt keine Menge.
  const inLuecke=(t)=>luecken().some(l=>t.x0_mm<l.x1_mm && (t.x0_mm+t.raster_mm)>l.x0_mm);
  ok('[#138] kein Teil Spannblech unten reicht in eine Aussparung hinein ([A-29])',
    teile().length>0 && !teile().some(inLuecke));
  const ausgespart=luecken().reduce((a,l)=>a+l.laenge_mm,0);
  ok('[#138] das Spannblech unten ist genau so lang wie die belegten Bereiche',
    bp().laenge_mm===we().length_mm-ausgespart
    && teile().reduce((a,t)=>a+t.raster_mm,0)===bp().laenge_mm);

  // Modul 4: die Stueckliste zaehlt NUR gerechnete Teile — kein Posten je ausgespartem Feld.
  {
    const b=BOM.semblaBom(we());
    ok('[#138] Modul 4 zaehlt genau die real gerechneten Teile Spannblech unten',
      b.blech_boden_teile.reduce((a,t)=>a+t.anzahl,0)===teile().length
      && b.stahlblech_module_boden===teile().length);
    ok('[#138] die Stueckliste fuehrt keine Menge fuer ausgesparte Rasterfelder',
      b.blech_boden_teile.reduce((a,t)=>a+t.anzahl*t.raster_mm,0)===bp().laenge_mm
      && b.stahlblech_mm===bp().laenge_mm+((we().top_plate&&we().top_plate.laenge_mm)||0));
    const pos=BOM.semblaBomItems(we()).filter(p=>p.key==='blech_boden'
      || p.key==='blech_boden_sonder');
    ok('[#138] die Positionsmengen summieren sich auf die Teilezahl, nicht auf die Wandlaenge',
      pos.reduce((a,p)=>a+p.menge,0)===teile().length
      && pos.reduce((a,p)=>a+p.menge*p.mass_mm,0)===bp().laenge_mm);
  }

  // [D-4] Modul 1, Montage und Zeichnung lesen DIESELBEN kanonischen Luecken.
  ok('[#138] der gemeinsame Renderer liest genau die kanonischen Luecken',
    JSON.stringify(MONT.bodenblechAussparungen(we()))===JSON.stringify(luecken()));
  ok('[#138] eine Aussparungskante ist KEIN Blechstoss (dort endet das Blech frei)',
    MONT.bodenblechStoesse(we()).every(x=>!luecken().some(l=>l.x0_mm===x||l.x1_mm===x)));
  // Die Luecke ist massstaeblich gezeichnet und traegt ein EIGENES Symbol — nicht die weisse
  // Stossmarke. Geprueft wird am erzeugten Bild: Kennfarbe, Breite und Symbolform.
  {
    const rects=[...svg().matchAll(/<rect class="bbaus" x="([-\d.]+)" y="([-\d.]+)" width="([-\d.]+)" height="([-\d.]+)" fill="none" stroke="([^"]+)"/g)]
      .map(m=>({x:+m[1],y:+m[2],w:+m[3],h:+m[4],farbe:m[5]}));
    const sc=WP.ansichtSc();
    ok('[#138] je kanonischer Luecke genau eine massstaebliche Marke im Bild',
      rects.length===luecken().length
      && rects.every((r,i)=>Math.abs(r.w-luecken()[i].laenge_mm*sc)<1e-9));
    ok('[#138] die Marke traegt den gemeinsamen Darstellungsschluessel ([D-4])',
      rects.every(r=>r.farbe===MONT.AUSSPARUNG.farbe)
      // Kein lokaler Hex-Wert in Modul 1 — die Farbe kommt nur aus sembla-montage.js.
      && !new RegExp(MONT.AUSSPARUNG.farbe).test(html));
    ok('[#138] Aussparung und Blechstoss sind WEDER farb- NOCH formgleich',
      MONT.AUSSPARUNG.farbe!==MONT.BLECHSTOSS.farbe
      && rects.every(r=>r.farbe!==MONT.BLECHSTOSS.farbe)
      // Der Stoss bleibt die schmale weisse Linie IM Streifen, die Aussparung ein offener
      // Umriss mit Kreuz: zwei Schraeglinien je Luecke, die die weisse Marke nie hat.
      && [...svg().matchAll(new RegExp('<line x1="([-\\d.]+)" y1="([-\\d.]+)" x2="([-\\d.]+)" y2="([-\\d.]+)" stroke="'+MONT.AUSSPARUNG.farbe+'"','g'))]
        .filter(m=>m[1]!==m[3] && m[2]!==m[4]).length===2*luecken().length
      && /stroke="#fff"/.test(svg()));
    ok('[#138] die Legende nennt die Aussparung in Worten, getrennt vom Blechstoss',
      zleg().includes(MONT.AUSSPARUNG.label) && zleg().includes(MONT.BLECHSTOSS.label));
  }

  // ABWAEHLEN: derselbe Klick nimmt das Feld zurueck.
  klick(0);
  ok('[#138] ein zweiter Klick nimmt das Feld wieder zurueck',
    JSON.stringify(felder())==='[16,17]' && luecken().length===1 && gewaehlt()===2);

  // Speichern/Neuladen: das gespeicherte Element zurueck ins Formular -> dieselben Felder.
  const gespeichert=JSON.parse(JSON.stringify(we()));
  ok('[#138] die Wahl steht so im gespeicherten Wandelement',
    JSON.stringify(gespeichert.prestress.base_plate_aussparungen_grid)==='[16,17]');
  WP.applyWand(gespeichert); WP.run();
  ok('[#138] Neuladen liefert dieselbe Wahl und dieselben kanonischen Teile',
    JSON.stringify(WP.manualAs)==='[16,17]'
    && JSON.stringify(felder())==='[16,17]'
    && JSON.stringify(luecken())===JSON.stringify(gespeichert.base_plate.aussparungen)
    && JSON.stringify(bp().teile)===JSON.stringify(gespeichert.base_plate.teile));

  // Projekt-Export/-Import (derselbe Weg, den auch das Projektarchiv je Wand geht).
  {
    const vorherId=store.aktivId();
    const datei=JSON.stringify(store.projektObjekt(vorherId));
    const neuId=store.importiereText(datei,'roundtrip.json');
    const importiert=store.holeElement(neuId).wandelement;
    ok('[#138] Projekt-Export/-Import erhaelt die manuell gewaehlten Rasterfelder',
      JSON.stringify(importiert.prestress.base_plate_aussparungen_grid)==='[16,17]');
    ok('[#138] und fuehrt wieder zu denselben kanonischen Luecken und Teilen',
      JSON.stringify(importiert.base_plate.aussparungen)===JSON.stringify(gespeichert.base_plate.aussparungen)
      && JSON.stringify(importiert.base_plate.teile)===JSON.stringify(gespeichert.base_plate.teile));
    WP.applyWand(importiert); WP.run();
    ok('[#138] die importierte Wand laesst sich unveraendert weiterrechnen',
      JSON.stringify(felder())==='[16,17]'
      && JSON.stringify(luecken())===JSON.stringify(gespeichert.base_plate.aussparungen));
    store.loesche(neuId);
    store.setzeAktiv(vorherId); WP.applyWand(gespeichert); WP.run();
  }

  // [A-29] Ein zu kurzer Restbereich wird BENANNT — und nicht ueberbrueckt.
  WP.setManualAs([1]);
  ok('[#138] ein unbaubarer Restbereich steht benannt im Core-Ergebnis ([A-29])',
    (vv().blech_konflikte||[]).some(k=>k.grund==='bereich_unbaubar'
      && k.x0_mm===0 && k.x1_mm===125 && k.laenge_mm===125));
  ok('[#138] Modul 1 zeigt den benannten Konflikt an',
    /Spannblech unten \[A-29\]/.test(warns()));
  ok('[#138] und stellt KEIN ueberbrueckendes Blech dar',
    !teile().some(t=>t.x0_mm<250 && (t.x0_mm+t.raster_mm)>125)
    && MONT.bodenblechTeile(we()).every(t=>!(t.x0_mm<250 && (t.x0_mm+t.raster_mm)>125)));

  // [A-30] Ein Feld ausserhalb der Wand wird benannt, verworfen und nie verschoben.
  WP.setManualAs([2,999]);
  ok('[#138] ein Feld ausserhalb der Wand wird benannt statt verschoben ([A-30])',
    (vv().aussparung_fehler||[]).length===1
    && vv().aussparung_fehler[0].grund==='ausserhalb_wand'
    && JSON.stringify(felder())==='[2]'
    && luecken().length===1 && luecken()[0].g0===2);
  ok('[#138] Modul 1 zeigt auch diesen Konflikt benannt an',
    /Aussparungen Spannblech unten \[A-30\]/.test(warns()));

  // Alles zuruecksetzen: das Feld verschwindet vollstaendig, die Wand ist wieder die alte.
  // Das Laden des gespeicherten Elements oben hat das Vorgehen auf „Feste Auslegung" gestellt
  // (die Wand traegt eine gerechnete Kraft) — zurueck auf Auto, damit die Gegenprobe darunter
  // wirklich nur die Aussparungen misst und nicht den Auslegungsweg.
  document.getElementById('modus').value='auto';
  WP.asClear();
  ok('[#138] „alle zuruecksetzen" leert die Wahl und entfernt das Feld',
    WP.manualAs===null && !('base_plate_aussparungen_grid' in ps())
    && luecken().length===0 && gewaehlt()===0);
  ok('[#138] eine Wand ohne Aussparungen ist danach bit-genau die alte',
    JSON.stringify(we())===ohneAussparung);
  WP.setAsEdit(false);
  ok('[#138] Modus aus: die Bedienhilfe verschwindet wieder', !/class="asz/.test(svg()));
  // Blosses LADEN darf keine Aussparung schreiben ([P-1]).
  const vorherAs=JSON.stringify(ps());
  WP.applyWand(we());
  ok('[#138] blosses Laden schreibt keine Aussparung ins Element',
    JSON.stringify(ps())===vorherAs && !('base_plate_aussparungen_grid' in ps())
    && WP.manualAs===null);
}

// ---------------------------------------------------------------------------------------------
// Miro R03 / [A-32]: Bodenblech im Verband — Kuerzung unter einer Verzahnung am Wandende.
// Gefahren wird der ECHTE Pfad: Verzahnung ueber die Zeilenliste setzen, run(), und dann das
// GESPEICHERTE Wandelement, die Wandansicht, den Aussparungsmodus und die Warnzeilen pruefen.
// Die Kuerzung ist abgeleitet: sie steht NIE in `base_plate_aussparungen_grid`.
// ---------------------------------------------------------------------------------------------
setzeLaenge(2500); document.getElementById('hgt').value='2400';
document.getElementById('modus').value='auto';
WP.setZpEdit(false); WP.setAxisEdit(false); WP.setAgEdit(false); WP.setDcEdit(false);
WP.asClear(); WP.interlocks.length=0; WP.renderInterlocks(); WP.run();
{
  const planEl=document.getElementById('plan');
  const svg=()=>planEl.innerHTML;
  const we=()=>store.aktivesWandelement();
  const ilw=()=>document.getElementById('interlockWarns').innerHTML;
  const ohne=JSON.stringify(we().base_plate);
  // Ecke: Verzahnung am Wandanfang, unterste Lage belegt (start_parity 1).
  WP.interlocks.push({ g0:0, breite:1, start_parity:1 }); WP.renderInterlocks(); WP.run();
  ok('[A-32] Ecke: das gespeicherte Wandelement traegt die abgeleitete Kuerzung — und nur dort',
    JSON.stringify(we().base_plate.verzahnung_kuerzungen.map(k=>[k.g0,k.g1,k.ende]))==='[[0,1,"anfang"]]'
    && we().base_plate.teile[0].x0_mm===125
    && !('base_plate_aussparungen_grid' in we().prestress) && WP.manualAs===null);
  ok('[A-32] Modul 1 benennt die Kuerzung an der Verzahnung',
    /Spannblech unten unter Verzahnung 1 \(Raster 0–1\) entfällt/.test(ilw()));
  ok('[A-32] die Wandansicht zeigt dort das Blech der Partnerwand statt einer leeren Aussparung',
    /<rect class="bbpartner"/.test(svg()) && !/<rect class="bbaus"/.test(svg())
    && /Spannblech unten der Partnerwand \(Verzahnung\)/.test(document.getElementById('zLegende').innerHTML));
  // Im Aussparungsmodus ist das abgeleitete Feld keine Planerwahl: kein Trefferfeld, und ein
  // Klick darauf schreibt nichts.
  WP.setAsEdit(true);
  ok('[A-32] Aussparungsmodus: das gekuerzte Feld hat kein Trefferfeld',
    !/data-as="0"/.test(svg()) && /data-as="1"/.test(svg()));
  planEl.dispatch('click', { target:{ getAttribute:(n)=>(n==='data-as'?'0':null) } });
  ok('[A-32] ein Klick auf das gekuerzte Feld speichert keine Aussparung',
    WP.manualAs===null && !('base_plate_aussparungen_grid' in we().prestress));
  // Manuelle Aussparungen bleiben zusaetzlich moeglich (Vereinigung).
  planEl.dispatch('click', { target:{ getAttribute:(n)=>(n==='data-as'?'10':null) } });
  ok('[A-32] eine manuelle Aussparung tritt hinzu, die Kuerzung bleibt abgeleitet',
    JSON.stringify(we().prestress.base_plate_aussparungen_grid)==='[10]'
    && we().base_plate.aussparungen.length===2 && we().base_plate.verzahnung_kuerzungen.length===1);
  WP.asClear(); WP.setAsEdit(false);
  // T-Anschluss: durchlaufende Wand mit belegter unterster Lage — nicht gekuerzt, aber gewarnt.
  WP.interlocks.length=0; WP.interlocks.push({ g0:8, breite:1, start_parity:1 });
  WP.renderInterlocks(); WP.run();
  ok('[A-32] T: die durchlaufende Wand behaelt ihr Blech und wird gewarnt (mit Empfehlung)',
    !('verzahnung_kuerzungen' in we().base_plate)
    && /mitten in der Wand und belegt die unterste Lage/.test(ilw())
    && /„unterste Lage ausgespart" wählen/.test(ilw()));
  // [G-21] T-Anschluss (Felix Bauroth 02.12.2026): Brückenstein in den vollen Lagen. Mittig ohne
  // Meldung, wechselseitig mit quittierbarem Prüfhinweis, nicht aufgehend als Fehler.
  for(const [g0,erw] of [[8,'mittig'],[17,'wechselseitig'],[15,'fehler']]){
    WP.interlocks.length=0; WP.interlocks.push({ g0, breite:1, start_parity:0 });
    WP.renderInterlocks(); WP.run();
    const v=we().validation;
    if(erw==='mittig') ok('[G-21] Modul 1: T mittig (Raster 8) — Brückenstein i3, weder Hinweis noch Fehler',
      v.t_anschluss[0].variante==='mittig' && !/T-Anschluss/.test(ilw()));
    if(erw==='wechselseitig') ok('[G-21] Modul 1: T 2 Raster vor dem Wandende — wechselseitig, quittierbarer Prüfhinweis',
      v.t_anschluss[0].variante==='wechselseitig'
      && /T-Anschluss bei Raster 17–18: Brückenstein i3 wechselseitig statt mittig/.test(ilw())
      && /data-pruef/.test(ilw()));
    if(erw==='fehler') ok('[G-21] Modul 1: T 4 Raster vor dem Wandende — Fehler mit Grund, nicht quittierbar',
      v.t_anschluss_fehler.length===1
      && /✖ Fehler: T-Anschluss bei Raster 15–16 nicht baubar: .*Restbreite von 4 Raster/.test(ilw()));
  }
  // Partnerwand der Ecke (start_parity 0): keine Kuerzung, keine Warnung — das Blech laeuft
  // lueckenlos bis zum Wandende (die Zerlegung selbst folgt wie bisher den Fugen der Lage 1).
  WP.interlocks.length=0; WP.interlocks.push({ g0:19, breite:1, start_parity:0 });
  WP.renderInterlocks(); WP.run();
  const tP=we().base_plate.teile;
  ok('[A-32] Partnerwand (unterste Lage ausgespart) behaelt ihr Blech bis zum Wandende',
    !('verzahnung_kuerzungen' in we().base_plate) && !('aussparungen' in we().base_plate)
    && tP[tP.length-1].x0_mm+tP[tP.length-1].raster_mm===2500 && !/Spannblech unten|A-32/.test(ilw()));
  WP.interlocks.length=0; WP.renderInterlocks(); WP.run();
  ok('[A-32] ohne Verzahnung ist das Spannblech unten wieder bit-genau das alte',
    JSON.stringify(we().base_plate)===ohne);
}

// ---------------------------------------------------------------------------------------------
// Issue #138 / [A-31]: Ausgleichsbleche folgen den REALEN Bodenblechsegmenten.
// Gefahren wird derselbe ECHTE Pfad wie oben — Auswahlmodus an, Rasterfelder ueber den
// delegierten Klickhoerer schalten — und danach wird geprueft, was im GESPEICHERTEN Wandelement,
// in der gezeichneten Wandansicht und in der Stueckliste steht. Es gibt genau EINE Punktliste:
// Ansicht und BOM lesen `w.ausgleichspunkte` und rechnen keine Position nach ([P-6]).
// ---------------------------------------------------------------------------------------------
setzeLaenge(5000); document.getElementById('hgt').value='2600';
document.getElementById('modus').value='auto';
WP.setZpEdit(false); WP.setAxisEdit(false); WP.setAgEdit(false); WP.setDcEdit(false);
WP.asClear(); WP.run();
{
  const planEl=document.getElementById('plan');
  const svg=()=>planEl.innerHTML;
  const we=()=>store.aktivesWandelement();
  const klick=(k)=>planEl.dispatch('click',
    { target:{ getAttribute:(n)=>(n==='data-as'?String(k):null) } });
  const punkte=()=>we().ausgleichspunkte;
  const xs=()=>punkte().map(p=>p.x_mm);
  const art=(x)=>(punkte().find(p=>p.x_mm===x)||{}).art;
  const luecken=()=>we().base_plate.aussparungen||[];
  // Belegte Bereiche als Komplement der Luecken — hier NUR zum Pruefen, nicht als zweite
  // Rechnung: verglichen wird gegen die Punktliste des Kerns.
  const bereiche=()=>{ const out=[]; let x=0;
    for(const lu of luecken()){ if(lu.x0_mm>x) out.push([x,lu.x0_mm]); x=lu.x1_mm; }
    if(x<5000) out.push([x,5000]); return out; };
  const AGFARBE=MONT.AUSGLEICHSPUNKT.farbe;
  const marken=()=>(svg().match(new RegExp(
    '<polygon points="[^"]+" fill="'+AGFARBE+'"/>','g'))||[]).length;

  const ohne=JSON.stringify(xs());
  const ohneBom=BOM.semblaBom(we()).ausgleichspunkte;
  ok('[A-31] Ausgangslage: ohne Aussparung ein Stosspunkt bei 2500 mm',
    art(2500)==='blechstoss' && art(25)==='wandende' && art(4975)==='wandende');

  // (1) MITTIGE Aussparung: Felder 19+20 -> 2375 mm … 2625 mm.
  WP.setAsEdit(true); klick(19); klick(20); WP.run();
  // Fassung 14.12.2026: Randplatte 25 mm innerhalb der Aussparungskante.
  ok('[A-31] mittige Aussparung: Pflichtauflager an beiden neuen Segmentenden',
    art(2350)==='bereichsende' && art(2650)==='bereichsende');
  ok('[A-31] kein Ausgleichspunkt IN der Aussparung',
    !xs().some(x=>x>2375 && x<2625));
  ok('[A-31] kein verwaister Punkt am ueberholten frueheren Stoss (2500 mm)',
    !xs().includes(2500));
  ok('[A-31] jeder Stosspunkt ist ein REALER Stoss zweier Spannbleche unten',
    (()=>{ const t=we().base_plate.teile;
      const enden=new Set(t.map(tl=>tl.x0_mm+tl.raster_mm)), start=new Set(t.map(tl=>tl.x0_mm));
      return punkte().filter(p=>p.art==='blechstoss')
        .every(p=>enden.has(p.x_mm)&&start.has(p.x_mm)); })());
  ok('[A-31] Wandansicht und Stueckliste folgen derselben Liste — keine zweite Rechnung',
    marken()===punkte().length && BOM.semblaBom(we()).ausgleichspunkte===punkte().length);

  // (2) MEHRERE Aussparungen, eine davon randseitig.
  WP.setManualAs([0,1,19,20,38,39]); WP.run();
  ok('[A-31] mehrere Aussparungen: jeder belegte Bereich traegt Anfang und Ende',
    (()=>{ const g=new Set(xs());
      return bereiche().every(([a,b])=>g.has(a+25)&&g.has(b-25)); })());
  ok('[A-31] randseitige Aussparung: das ausgesparte Wandende traegt keinen Punkt',
    !xs().includes(25) && xs()[0]===275);
  ok('[A-31] in keiner Aussparung liegt ein Punkt',
    !punkte().some(p=>luecken().some(lu=>p.x_mm>lu.x0_mm && p.x_mm<lu.x1_mm)));
  ok('[A-31] Hoechstabstand 350 mm gilt je Bereich (Felix 14.12.2026)',
    bereiche().every(([a,b])=>{ const v=xs().filter(x=>x>=a&&x<=b);
      return v.length>=2 && v.every((x,i)=>i===0||x-v[i-1]<=350); }));
  ok('[A-31] auch hier speisen Ansicht und Stueckliste dieselbe Liste',
    marken()===punkte().length && BOM.semblaBom(we()).ausgleichspunkte===punkte().length);

  // (3) RUECKKEHR ohne Aussparung: alles wieder wie zuvor.
  WP.asClear(); WP.setAsEdit(false); WP.run();
  ok('[A-31] nach dem Zuruecksetzen ist die Punktliste bit-genau die alte',
    JSON.stringify(xs())===ohne && !punkte().some(p=>p.art==='bereichsende'));
  ok('[A-31] und die Stuecklistenmenge ebenso',
    BOM.semblaBom(we()).ausgleichspunkte===ohneBom && marken()===punkte().length);
}

setzeLaenge(2000); document.getElementById('hgt').value='2600'; WP.run();

// ---------------------------------------------------------------------------------------------
// Issue #106 (Bedienteil): Achsen treffen dort, wo geklickt wird, und werden verschoben statt
// verdoppelt. Gefahren wird der ECHTE Pfad: Musterwand ueber buildWall -> run() -> das erzeugte
// SVG; aus ihm werden die BILDPUNKTE der gezeichneten Achsen entnommen und ueber die
// Zeigerbehandler von `#plan` zurueckgespielt.
//
// Der Zoom wird nicht simuliert, sondern aus den ECHTEN CSS-Regeln abgeleitet. Seit #106
// (Bauteildarstellung) setzt draw() die Anzeigebreite INLINE aus dem viewBox:
//   Breite  = vbW * Zoom                     (`width:calc(<vbW>px * var(--zoom))`)
//   Hoehe   = Breite * vbH/vbW = vbH * Zoom  (`height:auto`, kein `max-height` mehr)
// Das Anzeigefeld hat damit IMMER das viewBox-Verhaeltnis: „xMidYMid meet" hat nichts mehr zu
// letterboxen, der Versatz ist null und der Skalenfaktor ist genau der Zoomfaktor. Die
// Klemme aus #100 (`max-height`), die das Feld breiter machte als den viewBox und den
// Rueckweg um mehrere Rasterfelder verschob, ist damit KONSTRUKTIV weg — was nicht
// hineinpasst, scrollt im Rahmen. Der Rueckweg wird hier trotzdem allgemein gerechnet
// (min() und Versatz bleiben stehen), damit der Test nicht die Vereinfachung voraussetzt,
// die er pruefen soll. Rand (`left`/`top`) ist bewusst nicht 0.
{
  const planEl=document.getElementById('plan');
  const PAD=46, RAND_L=17, RAND_T=29;
  function view(){
    const w=WP.RESULT.wandelement, L=w.length_mm, H=w.height_mm;
    // Masstab aus DERSELBEN Quelle wie draw() — nicht nachgerechnet ([P-6]).
    const sc=WP.ansichtSc(), hPx=H*sc;
    // [D-3] unten ggf. breiterer Rand (untere Ketten unter den Ausgleichspunkten): `padB`.
    const vbW=Math.round(L*sc+2*PAD), vbH=Math.round(hPx+PAD+WP.LASTDRAW.padB);
    const z=WP.zoomPct/100, rw=vbW*z, rh=vbH*z;
    const s=Math.min(rw/vbW, rh/vbH);
    return {L,H,sc,hPx,vbW,vbH,rw,rh,s,offX:(rw-vbW*s)/2,offY:(rh-vbH*s)/2,back:/Rückseite/.test(planEl.innerHTML)};
  }
  function stelleRect(){ const v=view(); planEl._rect={left:RAND_L,top:RAND_T,width:v.rw,height:v.rh}; return v; }
  /** viewBox-Punkt -> Client-Punkt (Umkehrung von „xMidYMid meet"). */
  function ev(sx,sy){ const v=stelleRect();
    return {clientX:RAND_L+v.offX+sx*v.s, clientY:RAND_T+v.offY+sy*v.s, pointerId:3, preventDefault(){}}; }
  const feuer=(typ,sx,sy)=>planEl.dispatch(typ, ev(sx,sy));
  const los=()=>globalThis.window.dispatch('pointerup',{});
  /** Wandmillimeter -> viewBox-Punkt (dieselbe Abbildung wie X()/Y() in draw()). */
  const sxVon=xmm=>{ const v=view(); return PAD+(v.back?(v.L-xmm):xmm)*v.sc; };
  const syVon=zmm=>{ const v=view(); return PAD+v.hPx-zmm*v.sc; };
  /** Bildpunkte der GEZEICHNETEN Spannachsen (Griffkreis) bzw. Punkthoehen (Griff-Linie). */
  const achsPunkte=()=>[...planEl.innerHTML.matchAll(/<circle cx="([\d.-]+)" cy="([\d.-]+)" r="6"[^>]*cursor:grab/g)]
    .map(m=>({sx:+m[1], sy:+m[2]}));
  const zpPunkte=()=>[...planEl.innerHTML.matchAll(/<line x1="([\d.-]+)" y1="([\d.-]+)" x2="([\d.-]+)"[^>]*stroke-dasharray="6 4"[^>]*cursor:grab/g)]
    .map(m=>({sx:(+m[1]+ +m[3])/2, sy:+m[2]}));
  const gleich=(a,b)=>JSON.stringify(a)===JSON.stringify(b);

  WP.applyWand(Object.assign(buildWall('T106',2000,2600,[]),{wandtyp:'ohne_wind'}));
  document.getElementById('modus').value='auto'; WP.run();
  WP.setAxisEdit(true);                       // liest nur die wirksamen (Auto-)Achsen, uebernimmt nichts
  const ZOOMS=[25,100,400];

  // (a) Jeder gezeichnete Achs-Bildpunkt rechnet auf GENAU diese Achse zurueck: das Anfassen
  //     legt keine zweite Achse an — bei jedem Zoomgrad und abweichendem Seitenverhaeltnis.
  for(const z of ZOOMS){
    WP.setzeZoom(z); const v=stelleRect();
    const vorher=[...WP.wirksameCols], punkte=achsPunkte();
    // Neu seit der Bauteildarstellung (#106): das Anzeigefeld hat GENAU das
    // viewBox-Verhaeltnis, der Letterbox-Versatz ist null und der Skalenfaktor ist der
    // Zoomfaktor. Damit ist der alte Trefferfehler konstruktiv ausgeschlossen und nicht
    // bloss wegtariert. Die allgemeine Abbildung wird unten mit einem absichtlich
    // abweichenden Anzeigefeld weiter geprueft.
    ok(`[#106] Zoom ${z} %: Anzeigefeld traegt genau das viewBox-Verhaeltnis (kein Letterbox)`,
      Math.abs(v.rw/v.rh - v.vbW/v.vbH)<1e-9 && Math.abs(v.offX)<1e-9
      && Math.abs(v.offY)<1e-9 && Math.abs(v.s - z/100)<1e-9);
    ok(`[#106] Zoom ${z} %: jede Achse ist mit Griff gezeichnet`, punkte.length===vorher.length && punkte.length>0);
    let sauber=true;
    for(const p of punkte){ feuer('pointerdown',p.sx,p.sy); los();
      if(!gleich(WP.wirksameCols,vorher)) sauber=false; }
    ok(`[#106] Zoom ${z} %: Anfassen einer vorhandenen Achse verdoppelt sie nicht`, sauber);
  }

  // (a2) Sicherheitsnetz: auch mit einem ABWEICHENDEN Anzeigefeld (etwa wenn ein Browser die
  //      Breite klemmt) muss der Rueckweg treffen. Dann greift „xMidYMid meet" mit echtem
  //      Versatz — genau der Pfad, der vor #106 die Achsen verdoppelt hat.
  {
    WP.setzeZoom(100);
    const v=view(); const rw=v.vbW*0.6, rh=v.vbH*1.4;         // schmaler UND hoeher
    const s=Math.min(rw/v.vbW, rh/v.vbH), offX=(rw-v.vbW*s)/2, offY=(rh-v.vbH*s)/2;
    planEl._rect={left:RAND_L,top:RAND_T,width:rw,height:rh};
    const vorher=[...WP.wirksameCols], punkte=achsPunkte();
    let sauber=punkte.length===vorher.length && punkte.length>0;
    for(const p of punkte){
      planEl.dispatch('pointerdown',{clientX:RAND_L+offX+p.sx*s, clientY:RAND_T+offY+p.sy*s,
        pointerId:3, preventDefault(){}});
      los();
      if(!gleich(WP.wirksameCols,vorher)) sauber=false;
    }
    ok('[#106] auch mit abweichendem Anzeigefeld trifft der Rueckweg jede Achse', sauber);
    ok('[#106] der Zusatzfall hat wirklich Letterbox-Versatz (sonst prueft er nichts)',
      offY>1 && Math.abs(rw/rh - v.vbW/v.vbH)>0.2);
  }

  // (b) Ziehen: die ANGEFASSTE Achse wandert, die Achszahl bleibt — bei jedem Zoomgrad.
  for(const z of ZOOMS){
    WP.setzeZoom(z); stelleRect();
    const vor=[...WP.wirksameCols], punkte=achsPunkte();
    const kQuelle=vor[0], p0=punkte[0];
    const kZiel=[...Array(WP.RESULT.wandelement.N_grid).keys()].find(k=>!vor.includes(k));
    feuer('pointerdown',p0.sx,p0.sy);
    feuer('pointermove',sxVon(62.5+GRID*kZiel),p0.sy);
    los();
    const soll=[...vor.filter(k=>k!==kQuelle),kZiel].sort((a,b)=>a-b);
    ok(`[#106] Zoom ${z} %: Ziehen verschiebt die Achse ${kQuelle} -> ${kZiel} ohne zweite Achse`,
      gleich(WP.wirksameCols,soll));
  }

  // (c) Klick auf eine FREIE Rasterspalte legt die Achse genau dort an — nicht daneben.
  for(const z of ZOOMS){
    WP.setzeZoom(z); stelleRect();
    const vor=[...WP.wirksameCols];
    const kNeu=[...Array(WP.RESULT.wandelement.N_grid).keys()].find(k=>!vor.includes(k));
    feuer('pointerdown',sxVon(62.5+GRID*kNeu),syVon(WP.RESULT.wandelement.height_mm/2)); los();
    ok(`[#106] Zoom ${z} %: neue Achse entsteht genau bei k=${kNeu}`,
      gleich(WP.wirksameCols,[...vor,kNeu].sort((a,b)=>a-b)));
  }
  // Auch der ZellRAND traegt noch: 62,5 mm neben der Achse ist die Fangweite (halbe Rasterzelle).
  {
    WP.setzeZoom(100); stelleRect();
    const vor=[...WP.wirksameCols], k=vor[0];
    feuer('pointerdown',sxVon(62.5+GRID*k+62.4),syVon(1000)); los();
    ok('[#106] Fangweite ist die halbe Rastereinheit (62,4 mm daneben fasst noch an)',
      gleich(WP.wirksameCols,vor));
  }

  // (d) Dieselbe Umkehrung in der GESPIEGELTEN Ansicht (Rueckseite).
  {
    document.getElementById('viewToggle').dispatch('click');   // -> Rueckseite
    WP.setzeZoom(100); stelleRect();
    const vor=[...WP.wirksameCols], punkte=achsPunkte(), kQuelle=vor[0];
    const kZiel=[...Array(WP.RESULT.wandelement.N_grid).keys()].find(k=>!vor.includes(k));
    feuer('pointerdown',punkte[0].sx,punkte[0].sy);
    feuer('pointermove',sxVon(62.5+GRID*kZiel),punkte[0].sy);
    los();
    ok('[#106] Rueckseite: gespiegelte Abbildung trifft und verschiebt dieselbe Achse',
      gleich(WP.wirksameCols,[...vor.filter(k=>k!==kQuelle),kZiel].sort((a,b)=>a-b)));
    document.getElementById('viewToggle').dispatch('click');   // zurueck auf die Vorderseite
  }

  // (e) Anzeige: belegte Spalte anfassbar (`cursor:grab`), freie Spalte als Neuanlage
  //     gekennzeichnet (`cursor:copy`) — nur im Editiermodus.
  ok('[#106] Achsen-Editor zeigt Anfassen und Neuanlegen getrennt an',
    /style="cursor:grab"/.test(planEl.innerHTML) && /class="neuzone"[^>]*cursor:copy/.test(planEl.innerHTML)
    && /class="neuachse"[^>]*cursor:copy/.test(planEl.innerHTML));
  WP.setManualCols(null); WP.setAxisEdit(false);
  ok('[#106] ausserhalb des Editiermodus bleibt keine Bedienhilfe stehen',
    !/cursor:grab/.test(planEl.innerHTML) && !/class="neuzone"/.test(planEl.innerHTML));

  // (f) Zwischenspannachsen: identisches Verhalten in der Lagenachse.
  WP.setZpEdit(true);                          // liest nur die wirksamen (Auto-)Hoehen, uebernimmt nichts
  for(const z of ZOOMS){
    WP.setzeZoom(z); stelleRect();
    const vorher=[...WP.wirksameZp], punkte=zpPunkte();
    ok(`[#106] Zoom ${z} %: jede Zwischenspannachse ist mit Griff gezeichnet`,
      punkte.length===vorher.length && punkte.length>0);
    let sauber=true;
    for(const p of punkte){ feuer('pointerdown',p.sx,p.sy); los();
      if(!gleich(WP.wirksameZp,vorher)) sauber=false; }
    ok(`[#106] Zoom ${z} %: Anfassen einer Zwischenspannachse verdoppelt sie nicht`, sauber);
  }
  {
    WP.setzeZoom(400); stelleRect();
    const vor=[...WP.wirksameZp], p0=zpPunkte()[0], zZiel=vor[0]+400;
    feuer('pointerdown',p0.sx,p0.sy);
    feuer('pointermove',p0.sx,syVon(zZiel));
    los();
    ok('[#106] Zwischenspannachse nach oben ziehen wechselt die Lagen-Oberkante',
      WP.wirksameZp.length===vor.length && WP.wirksameZp.includes(zZiel) && !WP.wirksameZp.includes(vor[0]));
    const vor2=[...WP.wirksameZp], zNeu=COURSE*2;
    feuer('pointerdown',sxVon(1000),syVon(zNeu)); los();
    ok('[#106] Klick auf eine freie Lagen-Oberkante legt den Punkt genau dort an',
      gleich(WP.wirksameZp,[...vor2,zNeu].sort((a,b)=>a-b)));
    ok('[#106] Zwischenspann-Editor zeigt Anfassen und Neuanlegen getrennt an',
      /stroke-dasharray="6 4"[^>]*cursor:grab/.test(planEl.innerHTML)
      && /class="zneu"[^>]*cursor:copy/.test(planEl.innerHTML));
  }
  WP.zpAuto(); WP.setZpEdit(false);
  WP.setzeZoom(WP.ZOOM_FIT); planEl._rect=null;
  ok('[#106] kein neues gespeichertes Feld: nur die bestehenden Uebersteuerungen',
    store.aktivesWandelement().prestress.columns_grid===null
    && !('zwischenpunkte_mm' in store.aktivesWandelement().prestress)
    && !/fang|Fangweite/i.test(JSON.stringify(store.aktiveEingaben())));
  ok('[#106] die Rueckrechnung nutzt kein getScreenCTM und liest den viewBox nicht aus dem DOM',
    !/getScreenCTM|createSVGPoint/.test(html)
    && /function bildPunkt\(e\)\{[\s\S]*?getBoundingClientRect/.test(html)
    && !/getAttribute\('viewBox'\)/.test(html));
}
document.getElementById('hgt').value='2600'; WP.run();

// ---------------------------------------------------------------------------------------------
// Editiermodi erst bei ECHTER Aenderung manuell (Felix Bauroth, 29.10.2026, Miro R01 SA 4;
// Todoist 6hvWwjgqGfQVvgW5): Ein-/Ausschalten, Auswaehlen und die Trefferpruefung lesen nur die
// wirksame Liste und schreiben nichts. Erst Setzen, Loeschen (Doppelklick und Knopf) oder Ziehen
// auf eine andere Lage uebernimmt den Auto-Stand als Override. Gilt fuer alle vier Modi:
// Spannachsen [V-9], Zwischenspannpunkte [A-17], Ausgleichspunkte [A-24], Deckenanschluss [A-27].
// Gefahren wird der ECHTE Zeigerpfad ueber die Behandler von `#plan`.
{
  const planEl=document.getElementById('plan');
  const PAD=46;
  const view=()=>{ const w=WP.RESULT.wandelement, sc=WP.ansichtSc(), hPx=w.height_mm*sc;
    const vbW=Math.round(w.length_mm*sc+2*PAD), vbH=Math.round(hPx+PAD+WP.LASTDRAW.padB);   // [D-3] padB
    return {L:w.length_mm,sc,hPx,vbW,vbH}; };
  const ev=(sx,sy)=>{ const v=view(); planEl._rect={left:0,top:0,width:v.vbW,height:v.vbH};
    return {clientX:sx, clientY:sy, pointerId:5, preventDefault(){}}; };
  const feuer=(typ,sx,sy)=>planEl.dispatch(typ, ev(sx,sy));
  const los=()=>globalThis.window.dispatch('pointerup',{});
  const sxVon=xmm=>PAD+xmm*view().sc;
  const syVon=zmm=>{ const v=view(); return PAD+v.hPx-zmm*v.sc; };
  const gleich=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const ps=()=>store.aktivesWandelement().prestress;
  const badge=()=>document.getElementById('achsBadge');
  // [A-10] (08.12.2026) 1875 statt 2000 mm — s. #96: bei 2000 mm laege ein Auto-Punkt auf 207,5 mm.
  const frisch=()=>{ WP.applyWand(Object.assign(buildWall('EM',1875,2600,[]),{wandtyp:'ohne_wind'}));
    document.getElementById('modus').value='auto'; WP.setzeZoom(100); WP.run(); };
  const xAchse=k=>sxVon(62.5+GRID*k);

  const MODI=[
    { name:'Spannachsen [V-9]', an:WP.setAxisEdit, man:()=>WP.manualCols, wirk:()=>WP.wirksameCols,
      feld:'columns_grid', ohneAuswahl:()=>WP.setManualCols(null), del:'axisDel', auto:'axisAuto',
      autoListe:()=>WP.RESULT.wandelement.tension_columns.map(c=>c.k),
      punkt:k=>[xAchse(k), syVon(1300)],
      frei:l=>[...Array(WP.RESULT.wandelement.N_grid).keys()].find(k=>!l.includes(k)),
      ueberschreibe:l=>({prestress:Object.assign(buildWall('x',2000,2600,[]).prestress,{columns_grid:l})}) },
    { name:'Zwischenspannpunkte [A-17]', an:WP.setZpEdit, man:()=>WP.manualZp, wirk:()=>WP.wirksameZp,
      feld:'zwischenpunkte_mm', ohneAuswahl:()=>WP.zpAuto(), del:'zpDel', auto:'zpAuto',
      autoListe:()=>[...new Set(WP.zwischenpunkte.map(p=>p.z_mm))].sort((a,b)=>a-b),
      punkt:z=>[sxVon(1000), syVon(z)],
      frei:l=>[400,600,800,1000,1200,1400,1600,1800,2000,2200].find(z=>!l.includes(z)) },
    { name:'Ausgleichspunkte [A-24]', an:WP.setAgEdit, man:()=>WP.manualAg, wirk:()=>WP.wirksameAg,
      feld:'ausgleich_override_mm', ohneAuswahl:()=>WP.agAuto(), del:'agDel', auto:'agAuto',
      autoListe:()=>[...new Set(WP.ausgleichspunkte.map(p=>p.x_mm))].sort((a,b)=>a-b),
      punkt:x=>[sxVon(x), syVon(0)],
      frei:l=>{ for(let x=0;x<=2000;x+=10) if(l.every(y=>Math.abs(y-x)>130)) return x; } },
    { name:'Deckenanschluss [A-27]', an:WP.setDcEdit, man:()=>WP.manualDc, wirk:()=>WP.wirksameDc,
      feld:'deckenanschluss_grid', ohneAuswahl:()=>WP.dcAuto(), del:'dcDel', auto:'dcAuto',
      autoListe:()=>[...new Set(WP.deckenanschlusspunkte.map(p=>p.k))].sort((a,b)=>a-b),
      punkt:k=>[xAchse(k), syVon(2600)],
      frei:l=>WP.RESULT.wandelement.tension_columns.map(c=>c.k).find(k=>!l.includes(k)) },
  ];
  const nichtGespeichert=m=>{ const v=ps()[m.feld]; return m.feld==='columns_grid' ? !(Array.isArray(v)&&v.length) : !(m.feld in ps()); };

  for(const m of MODI){
    frisch();
    const auto=m.autoListe();
    ok(`[EM] ${m.name}: Ausgangslage automatisch, mit Punkten`, auto.length>0 && m.man()===null && nichtGespeichert(m));
    // (1) Ein- und Ausschalten schreibt nichts.
    m.an(true); WP.run();
    ok(`[EM] ${m.name}: Einschalten laesst die Wand automatisch (kein Override, nichts gespeichert)`,
      m.man()===null && nichtGespeichert(m) && gleich(m.wirk(),auto) && badge().hidden);
    m.an(false); WP.run(); m.an(true);
    ok(`[EM] ${m.name}: Aus- und wieder Einschalten ebenso`, m.man()===null && nichtGespeichert(m));
    // (2) Auswaehlen jedes vorhandenen Punkts (pointerdown im Fang) schreibt nichts.
    for(const p of auto){ feuer('pointerdown',...m.punkt(p)); los(); }
    WP.run();
    ok(`[EM] ${m.name}: Auswaehlen vorhandener Punkte laesst die Wand automatisch`,
      m.man()===null && nichtGespeichert(m) && gleich(m.wirk(),auto) && badge().hidden);
    // (2b) Ziehen ohne Lagewechsel (Zeiger bleibt auf dem Punkt) schreibt ebenfalls nichts.
    feuer('pointerdown',...m.punkt(auto[0])); feuer('pointermove',...m.punkt(auto[0])); los();
    ok(`[EM] ${m.name}: Ziehen ohne Lagewechsel aendert nichts`, m.man()===null && nichtGespeichert(m));
    // (2c) Loeschen-Knopf ohne Auswahl und Doppelklick neben jedem Punkt aendern nichts.
    m.ohneAuswahl();   // Auswahl der Vorschritte verwerfen (die Wand ist ohnehin automatisch)
    document.getElementById(m.del).dispatch('click');
    ok(`[EM] ${m.name}: Loeschen-Knopf ohne Auswahl aendert nichts`, m.man()===null && nichtGespeichert(m));

    // (3) Erste echte Aenderung: Ziehen auf eine andere Lage — der Auto-Stand wird uebernommen
    //     und die Aenderung darauf gesetzt.
    const ziel=m.frei(auto);
    if(m.name.startsWith('Zwischen')){
      feuer('pointerdown',...m.punkt(auto[0])); feuer('pointermove',sxVon(1000),syVon(ziel)); los();
    } else if(m.name.startsWith('Ausgleich')){
      feuer('pointerdown',...m.punkt(auto[0])); feuer('pointermove',sxVon(ziel),syVon(0)); los();
    } else {
      feuer('pointerdown',...m.punkt(auto[0])); feuer('pointermove',...m.punkt(ziel)); los();
    }
    const soll=[...auto.slice(1),ziel].sort((a,b)=>a-b);
    ok(`[EM] ${m.name}: Ziehen uebernimmt den Auto-Stand und verschiebt genau den einen Punkt`,
      gleich(m.man(),soll) && gleich(ps()[m.feld],soll));
    if(m.feld==='columns_grid') ok('[EM] Spannachsen: Badge erst nach der echten Aenderung', !badge().hidden);
    // (4) Wird von Hand der Auto-Stand wiederhergestellt, bleibt die Wand manuell.
    feuer('pointerdown',...m.punkt(ziel)); feuer('pointermove',...m.punkt(auto[0])); los();
    ok(`[EM] ${m.name}: zurueckgezogen auf den Auto-Stand bleibt die Wand manuell`,
      gleich(m.man(),auto) && gleich(ps()[m.feld],auto));
    // (5) „Zurueck zu Auto" wie bisher.
    document.getElementById(m.auto).dispatch('click');
    ok(`[EM] ${m.name}: „Zurueck zu Auto" nimmt den Override zurueck`, m.man()===null && nichtGespeichert(m));

    // (6) Setzen eines neuen Punkts ist eine echte Aenderung.
    m.an(true);
    const neu=m.frei(auto);
    if(m.name.startsWith('Zwischen')) feuer('pointerdown',sxVon(1000),syVon(neu));
    else if(m.name.startsWith('Ausgleich')) feuer('pointerdown',sxVon(neu),syVon(0));
    else feuer('pointerdown',...m.punkt(neu));
    los();
    ok(`[EM] ${m.name}: neuer Punkt uebernimmt den Auto-Stand plus den Punkt`,
      gleich(m.man(),[...auto,neu].sort((a,b)=>a-b)) && gleich(ps()[m.feld],m.man()));
    document.getElementById(m.auto).dispatch('click');

    // (7) Loeschen per Doppelklick und per Knopf (nach Auswahl) ist eine echte Aenderung.
    m.an(true);
    feuer('pointerdown',...m.punkt(auto[0])); los(); planEl.dispatch('dblclick', ev(...m.punkt(auto[0])));
    ok(`[EM] ${m.name}: Doppelklick-Loeschen uebernimmt den Auto-Stand ohne den Punkt`,
      gleich(m.man(),auto.slice(1)) && gleich(ps()[m.feld],auto.slice(1)));
    document.getElementById(m.auto).dispatch('click'); m.an(true);
    const letzter=auto[auto.length-1];
    feuer('pointerdown',...m.punkt(letzter)); los();
    ok(`[EM] ${m.name}: Auswahl vor dem Knopf-Loeschen schreibt noch nichts`, m.man()===null);
    document.getElementById(m.del).dispatch('click');
    ok(`[EM] ${m.name}: Loeschen-Knopf uebernimmt den Auto-Stand ohne den Punkt`,
      gleich(m.man(),auto.slice(0,-1)) && gleich(ps()[m.feld],auto.slice(0,-1)));
    document.getElementById(m.auto).dispatch('click'); m.an(false);

    // (8) Eine geladene Wand mit vorhandenem Override (hier gleich dem Auto-Stand) bleibt
    //     manuell — kein Abgleich „manuell == auto", keine Migration ([P-9]).
    const w=Object.assign(buildWall('EMgeladen',1875,2600,[]),{wandtyp:'ohne_wind'});
    w.prestress[m.feld]=auto.slice();
    WP.applyWand(w); WP.run(); m.an(true);
    for(const p of auto){ feuer('pointerdown',...m.punkt(p)); los(); }
    m.an(false); WP.run();
    ok(`[EM] ${m.name}: geladene Wand mit Override bleibt manuell`,
      gleich(m.man(),auto) && gleich(ps()[m.feld],auto)
      && (m.feld!=='columns_grid' || !badge().hidden));
    document.getElementById(m.auto).dispatch('click');
  }
  WP.setAxisEdit(false); WP.setZpEdit(false); WP.setAgEdit(false); WP.setDcEdit(false);
  WP.setManualCols(null); WP.zpAuto(); WP.agAuto(); WP.dcAuto();
  planEl._rect=null; WP.setzeZoom(WP.ZOOM_FIT);
  ok('[EM] kein ensure…() mehr beim Einschalten, Auswaehlen oder in der Trefferpruefung (Quelle)',
    !/function (achseImFang|zpImFang|agImFang|dcImFang)\(e\)\{[^\n]*ensureManual/.test(html)
    && !/addEventListener\('pointerdown',e=>\{ if\(!(axisEdit|zpEdit|agEdit|dcEdit)\) return; ensureManual/.test(html)
    && !/axGedrueckt\('durchTool',false\); ensureManual/.test(html));
}
document.getElementById('hgt').value='2600'; WP.run();

// Issue #104: Die Startachse ist ERSATZLOS zurueckgebaut. Der Rechenkern leitet die
// Grundachsen allein aus dem Verband ab — seit 29.10.2026 aus dem der OBERSTEN Lage
// ([V-3]/[V-11]/[V-12]);
// [V-5] ist abgeloest. Geprueft wird deshalb dreierlei: dass das Bedienelement in der
// ECHTEN HTML-Quelle nicht mehr existiert, dass Modul 1 ohne dieses Feld unveraendert
// rechnet, und dass ein Altbestand MIT gespeichertem Wert weiterhin ladbar und gueltig
// bleibt (der Wert ist wirkungslos, es haengt nichts daran).
// N=16 (2,00 m) ist bewusst nicht glatt durch den Strangabstand teilbar.
WP.applyWand(Object.assign(buildWall('T13',2000,2600,[]),{wandtyp:'mit_wind'}));
document.getElementById('modus').value='nachweis'; document.getElementById('spacing').value='3';
document.getElementById('force').value='60'; WP.run();
// Gegen die ECHTE HTML-Quelle, nicht gegen den DOM-Stub: der legt Elemente bei Bedarf an
// und koennte ein entferntes Bedienelement nie als fehlend melden.
ok('#104 Auswahlfeld der ersten Vorspannachse ersatzlos entfernt',
   !/id="startAchse"/.test(html) && !/Erste Vorspannung/.test(html)
   && !/Rasterachse \(Standard\)/.test(html) && !/2\. Rasterachse/.test(html));
ok('#104 Modul 1 leitet keinen Startachsenwert mehr ab (kein Schreibweg im Skript)',
   !/start_axis_grid\s*[:=]/.test(html));
const ks0=WP.RESULT.wandelement.tension_columns.map(c=>c.k);
// [V-3]/[V-11]/[V-12] (Fassung 29.10.2026): oberste Lage [i2,i2,i3,i3,i3,i3] -> Grundachsen 1
// (i2 am Anfang) und die i3-Mitten 5/8/11/14. Die Mitte 14 des letzten i3 haelt den i2 [12,14)
// der Laeuferlage nicht -> der letzte i3 wird in Feld 1 und 3 gespannt (13, 15; KKI 2).
// 3 ergaenzt [V-2] im i2-Kopfstein [2,4).
ok('#104/[V-12] Grundachsen aus dem Verband der obersten Lage — ohne das Bedienfeld unveraendert',
   JSON.stringify(ks0)==='[1,3,5,8,11,13,15]');
ok('[V-12] letzter i3 in Feld 1 und 3, nicht 1. Rasterachse', !ks0.includes(0) && !ks0.includes(14) && ks0.includes(15));
const x0=WP.RESULT.wandelement.prestress.max_span_grid;
ok('alle Abstände <= Strangabstand x', x0===3 && ks0.every((k,i)=>i===0||k-ks0[i-1]<=x0));
ok('[V-2] Steinabdeckung dabei lückenlos',
   WP.RESULT.wandelement.validation.ungehaltene_steine.length===0);
// [V-12] jeder i3 der obersten Lage symmetrisch: nur mittig oder Feld 1 UND Feld 3.
const symOben=(w)=>{ const S=new Set(w.tension_columns.map(c=>c.k));
  return w.courses[w.courses.length-1].stones.filter(s=>s.x1-s.x0===375).every(s=>{
    const a=s.x0/125; return S.has(a)===S.has(a+2) && (S.has(a+1)||S.has(a)); }); };
// auch im Auto-Modus (Strangabstand von der Engine optimiert) — die Iteration gibt dem
// Rechenkern keine Startachse mehr vor (`psOf` in sembla-engine.js).
document.getElementById('modus').value='auto'; WP.run();
const wA=WP.RESULT.wandelement, ksA=wA.tension_columns.map(c=>c.k);
ok('#104/[V-12] Auto-Modus: Wandenden spaetestens in Feld 3, oberste i3 symmetrisch, Abstände <= optimiertem x',
   ksA[0]<=2 && ksA[ksA.length-1]>=wA.N_grid-3 && symOben(wA)
   && ksA.every((k,i)=>i===0||k-ksA[i-1]<=wA.prestress.max_span_grid));
document.getElementById('modus').value='nachweis'; WP.run();
// Altbestand: ein gespeichertes Wandelement MIT `start_axis_grid: 1` bleibt ladbar, gueltig
// und liefert dieselben Achsen wie ein Altstand ohne das Feld. Modul 1 wertet es nicht mehr
// aus, migriert nichts und loescht nichts; der Wert ist wirkungslos.
WP.applyWand(Object.assign(buildWall('Gespeichert',2000,2600,[],null,{start_axis_grid:1}),{wandtyp:'mit_wind'}));
ok('#104 Altbestand mit gespeicherter Startachse 1 bleibt ladbar und gueltig',
   !!WP.RESULT && WP.RESULT.wandelement.validation.buildable
   && JSON.stringify(WP.RESULT.wandelement.tension_columns.map(c=>c.k))==='[1,3,5,8,11,13,15]');
const alt=buildWall('Alt',2000,2600,[]); delete alt.prestress.start_axis_grid;   // Altstand ohne Feld
WP.applyWand(Object.assign(alt,{wandtyp:'mit_wind'}));
ok('#104 Altstand ohne Feld liefert bit-genau dieselben Achsen',
   JSON.stringify(WP.RESULT.wandelement.tension_columns.map(c=>c.k))==='[1,3,5,8,11,13,15]');

// Auto-Speichern (kein Button mehr): jede echte Änderung legt/aktualisiert das aktive Element.
// Gefahren wird das ueber die HOEHE — die Laenge ist seit #56 kein Bedienweg mehr (s. u.).
document.getElementById('hgt').value='2600'; document.getElementById('hgt').dispatch('input');
const gesp=store.aktivesWandelement();
ok('Auto-Speichern übergibt Wandelement an Storage', gesp && gesp.length_mm>0 && !!gesp.verification);

// ---- Issue #56: Modul 1 fuehrt die Laenge nicht mehr -------------------------------
// Geprueft wird gegen die ECHTE HTML-Quelle, nicht gegen den DOM-Stub: der legt Elemente
// bei Bedarf an und koennte ein entferntes Attribut nie als fehlend melden.
ok('#56 Laengenfeld ist nur noch Anzeige (readonly im Markup)',
  /<input type="number" id="len"[^>]*\breadonly\b/.test(html));
ok('#56 kein indirekter Schreibweg: `len` haengt an keinem Ereignishoerer mehr',
  /\['hgt','qk','gammaQ'/.test(html) && !/\['len','hgt'/.test(html));
// Seit #69 traegt den Verweis nicht mehr ein dauerhaft sichtbarer Absatz, sondern ein knapper
// Hinweis AM Bedienelement — der Fundort der Laenge bleibt damit benannt (Absicht von #56).
// Seit #144/#145 steht er nicht mehr in einem `title` (das erschien nie bei Tastaturfokus),
// sondern als eigene, verknuepfte Beschreibung in der Namenstabelle der Seite.
ok('#56 die Oberflaeche verweist fuer die Laenge auf den Geschosseditor',
  /'len': \['Länge in Metern',\s*\n\s*'Nur Anzeige\. Geführt wird die Länge im Geschosseditor/.test(html));
// Muss 7: andere fachliche Aenderungen rechnen weiter — mit der GESPEICHERTEN Laenge.
const vorLaenge=store.aktivesWandelement().length_mm;
document.getElementById('qk').value='2.0'; document.getElementById('qk').dispatch('input');
const nachQk=store.aktivesWandelement();
ok('#56 andere Aenderung speichert bei unveraenderter Laenge',
  nachQk.length_mm===vorLaenge && !!nachQk.verification);
WP.addOpening('tuer');
const nachOp=store.aktivesWandelement();
ok('#56 Oeffnung hinzufuegen laesst die gespeicherte Laenge unberuehrt',
  nachOp.length_mm===vorLaenge && nachOp.openings.length===1);
// Ausgangszustand fuer die folgenden Abschnitte wiederherstellen (glatte 2,00-m-Wand).
document.getElementById('qk').value='1.00';
// Ebenfalls ausdruecklich Kopfblech (#92): die nachfolgenden Abschnitte messen
// Kopfblech-Module am aktiven Wandelement.
WP.applyWand(Object.assign(buildWall('Alt',2000,2600,[],null,{top_connection:'blech'}),{wandtyp:'mit_wind'}));

// ---- Issue #69: linke Eingabespalte ohne statische Anleitungstexte ------------------
// Geprueft wird der ECHTE linke Bedienbereich der HTML-Quelle — und zwar OHNE Kommentare:
// die Quellkommentare erklaeren dieselben Sachverhalte mit denselben Stichworten und wuerden
// die Abwesenheitsprueufungen sonst falsch rot faerben.
const LINKS = html.match(/<div class="controls panel">[\s\S]*?<div class="stage panel">/)[0]
  .replace(/<!--[\s\S]*?-->/g,'');
// #72 verschaerft #69: der einleitende Absatz ist ersatzlos entfallen (samt totem CSS).
ok('[#72] kein einleitender intro-Absatz mehr auf der Seite',
  !/class="intro"/.test(html) && !/\.intro\{/.test(html)
  && !/Katalogprodukte dieser Wand/.test(html));
// Fuer die Abwesenheitspruefung zaehlt der SICHTBARE Text: knappe Hover-Tooltips am
// Bedienelement sind ausdruecklich erlaubt und werden deshalb vorher herausgeschnitten.
const SICHTBAR = LINKS.replace(/\stitle="[^"]*"/g,'');
ok('[#69] keine statischen Anleitungsbloecke mehr in der linken Spalte', (()=>{
  const verboten=[
    'Alles Übrige auf dieser',            // Laengenfuehrung
    'Maximalhöhe',                        // Staffelung
    'Achsen an Öffnungs- und Stufenkanten',  // Spannachsenverteilung
    'Fuß immer Spannblech unten (10 mm). Kopf wahlweise',   // Vorspann-Hardware (statischer Absatz)
    'Die Wände werden im Innenraum montiert',         // Reststueck-Erklaerung
    'alleinige Quelle',                   // Produktauswahl
    'Vorbelegt aus dem Katalog',          // Produktauswahl
    'Gespeichert werden nur',             // Produktauswahl
    'Ein Datenmodell',                    // gemeinsames Datenmodell
  ];
  return verboten.every(t=>!SICHTBAR.includes(t));
})());
ok('[#69] die linke Spalte traegt keine Regelreferenzen mehr', !/\[(Z|P|A|V|D)-\d+\]/.test(SICHTBAR));
ok('[#69] Langtext zur Laengenfuehrung ersatzlos entfernt (kein lenHint-Block mehr)',
  !/id="lenHint"/.test(html));
ok('[#69] Kennzeichnung „zu bestätigen“ entfernt, Materialfelder unveraendert',
  !/zu bestätigen/.test(LINKS) && /<h3>Materialannahmen<\/h3>/.test(LINKS)
  && /id="fcd" value="20"/.test(LINKS) && /id="cfd" value="0.60"/.test(LINKS)
  && /id="rho" value="14"/.test(LINKS));
ok('[#69] Materialwerte gehen unveraendert in die Vorgaben', (()=>{
  const m=WP.vorgaben().material;
  return m.fcd_Nmm2===20 && m.cfd===0.60 && m.rho===14; })());
ok('[#69] Gruppenueberschriften und Bedienelemente bleiben in derselben Reihenfolge', (()=>{
  // Reihenfolge seit Felix 06.12.2026 (Panel entschlackt): Seiten vor Staffelung.
  const soll=['1 · Wand','Öffnungen','Seiten (Funktion)','Staffelung (getreppter Aufbau)',
    '2 · Auslegung','Last (horizontal, Fläche)','Modus','Vorspann-Hardware',
    'Materialannahmen','3 · Produkte (Bauteilkatalog)'];
  let pos=-1;
  for(const t of soll){ const i=LINKS.indexOf('>'+t+'<'); if(i<=pos) return false; pos=i; }
  const felder=['len','hgt','addTuer','addFenster','durchTool','durchClear','axisTool','axisDel',
    'axisAuto','addStep','sideVorne','sideHinten','qk','gammaQ','modus','spacing','force',
    'blechCm','topConn','rodUeber','fcd','cfd','rho','prodRollen','run'];
  return felder.every(id=>LINKS.includes('id="'+id+'"')); })());
ok('Panel 06.12.: Gruppen in Bereich 1 in der abgestimmten Reihenfolge', (()=>{
  const w=LINKS.slice(0,LINKS.indexOf('>2 · Auslegung<'));
  const soll=['Öffnungen','Deckenanschluss (obere Spannachse)','Anschlussfugen (Wandenden)',
    'Verzahnung (Mauerwerksanschluss)','Stoßfugen (Abdichtung)','Brandschutz',
    'Ausgleichslage (oberste Lage)','Seiten (Funktion)','Aussparungen Spannblech unten (125-mm-Raster)',
    'Ausgleichspunkte','Zwischenspannpunkte (Einlegeblech)',
    'Staffelung (getreppter Aufbau)'];
  const h3=[...w.matchAll(/<h3>([^<]*)<\/h3>/g)].map(m=>m[1]);
  // Grunddaten (Länge/Höhe) stehen vor der ersten Überschrift.
  return JSON.stringify(h3)===JSON.stringify(soll) && w.indexOf('id="hgt"')<w.indexOf('<h3>'); })());
ok('Panel 06.12.: Auslegung und Produkte sind einklappbare <details> mit der Überschrift als Schalter', (()=>{
  const a=/<details class="psec" data-psec="auslegung">\s*<summary><h2>2 · Auslegung<\/h2><\/summary>([\s\S]*?)<\/details>/.exec(LINKS);
  const p=/<details class="psec" data-psec="produkte">\s*<summary><h2>3 · Produkte \(Bauteilkatalog\)<\/h2><\/summary>([\s\S]*?)<\/details>/.exec(LINKS);
  // Kein `open` im Markup (Start eingeklappt; nur „Wand" ist offen, s. u.); die Felder bleiben im DOM.
  return !!a && !!p && !/<details[^>]*\sopen/.test(LINKS.replace('<details class="psec" data-psec="wand" open>',''))
    && ['qk','gammaQ','modus','spacing','force','rodQuelle','blechCm','topConn','rodUeber',
        'rodRestQuelle','einbauQuelle','fcd','cfd','rho'].every(id=>a[1].includes('id="'+id+'"'))
    && ['prodInfo','prodRollen'].every(id=>p[1].includes('id="'+id+'"'))
    && !a[1].includes('id="run"') && !p[1].includes('id="run"'); })());
ok('Panel 07.12.: Bereich 1 „Wand" ist einklappbar, standardmäßig offen, enthält alle Wandgruppen', (()=>{
  const w=/<details class="psec" data-psec="wand" open>\s*<summary><h2>1 · Wand<\/h2><\/summary>([\s\S]*?)<\/details>/.exec(LINKS);
  return !!w && ['len','hgt','addTuer','addFenster','durchTool','axisTool','addStep','sideVorne','sideHinten']
      .every(id=>w[1].includes('id="'+id+'"'))
    && !w[1].includes('>2 · Auslegung<') && !w[1].includes('id="run"'); })());
ok('Panel 06.12.: Klappzustand kommt aus der Bedienvorliebe und wird beim Umschalten gemerkt',
  /store\.wandPanel\(\)/.test(html) && /addEventListener\('toggle',\s*\(\)\s*=>\s*store\.setzeWandPanel\(/.test(html));
ok('[#69] dynamische Zustandsanzeigen bleiben im linken Bereich erhalten',
  ['rodQuelle','rodRestQuelle','prodInfo','prodRollen','saveHint']
    .every(id=>LINKS.includes('id="'+id+'"')));
// Zweite Kuerzung (PO-Fassung 2026-08-12): die kontextabhaengigen Kurzhilfen fuer den
// Durchbruch-Modus und die Spannachsenbearbeitung sind ERSATZLOS entfernt — sie erscheinen
// weder im Markup noch im Skript und wandern auch nicht in Tooltips oder andere Texte.
ok('[#69] Durchbruch-/Spannachsen-Kurzhilfen ersatzlos entfernt',
  !/durchHint/.test(html) && !/axisHint/.test(html)
  && !/Klick auf eine Zelle/.test(html) && !/Achse ziehen = verschieben/.test(html));
// Die Werkzeuge selbst bleiben ohne Kurzhilfe voll bedienbar (echter Klick-/Zustandspfad).
ok('[#69] Durchbruch-Werkzeug bedienbar: Zellraster erscheint und verschwindet', (()=>{
  const plan=document.getElementById('plan');
  document.getElementById('durchTool').dispatch('click');
  const an=/class="cell"/.test(plan.innerHTML);
  document.getElementById('durchTool').dispatch('click');
  return an && !/class="cell"/.test(plan.innerHTML); })());
ok('[#69] Spannachsen-Werkzeug bedienbar: Achsgriffe erscheinen und verschwinden', (()=>{
  WP.setAxisEdit(true); const an=/cursor:grab/.test(document.getElementById('plan').innerHTML);
  WP.setAxisEdit(false);
  return an && !/cursor:grab/.test(document.getElementById('plan').innerHTML); })());
// Seit #144/#145 haengen die langen Bedienhilfen nicht mehr an einem `title`, sondern als
// eigene Beschreibung am Bedienelement — sichtbar als Tooltip bei Hover UND Tastaturfokus.
ok('[#69] lange Bedienhilfen stehen als eigene Beschreibung am Bedienelement',
  !/\stitle=/.test(LINKS)
  && ['axisTool','addStep','topConn'].every(id=>{
       const el=document.getElementById(id);
       const bid=el.getAttribute('aria-describedby');
       return !!bid && String(document.getElementById(bid).textContent||'').length>30
         && el.getAttribute('data-ax-tip')===bid; }));
WP.setManualCols(null);   // Achsen-Editor hinterlaesst keinen Zustand fuer die naechsten Abschnitte
// Ebenfalls ausdruecklich Kopfblech (#92): die nachfolgenden Abschnitte messen
// Kopfblech-Module am aktiven Wandelement.
WP.applyWand(Object.assign(buildWall('Alt',2000,2600,[],null,{top_connection:'blech'}),{wandtyp:'mit_wind'}));

// ---- Issue #35: Produkte dieser Wand (echte Modul-1-Oberfläche) ----------------------
// Modul 1 wählt DIREKT aus dem vollständigen Katalog; es gibt keinen Freigabepool in Modul 0.
// Nur synthetische Fantasieprodukte.
const KATALOG={ format:'SEMBLA-Bauteilkatalog', version:1, name:'Testkatalog M1', produkte:[
  { id:'stein-i3', kategorie:'stein', bezeichnung:'Stein i3', einheit:'Stk', preis:9.5, breite_mm:375, hoehe_mm:200, dicke_mm:125 },
  { id:'stein-i2', kategorie:'stein', bezeichnung:'Stein i2', einheit:'Stk', preis:7.2, breite_mm:250, hoehe_mm:200, dicke_mm:125 },
  // `hinweis` ist bewusst gesetzt: reine Produkt-Hinweisprosa darf seit #69 nicht mehr
  // dauerhaft in der linken Spalte erscheinen (unten geprueft).
  { id:'rod-1100', kategorie:'gewindestange', bezeichnung:'Stange 1100', einheit:'Stk', preis:3.8, gewinde:'M10', laenge_mm:1100,
    hinweis:'Nur als Beispieltext für Produkt-Hinweisprosa' },
  { id:'rod-1000', kategorie:'gewindestange', bezeichnung:'Stange 1000', einheit:'Stk', preis:3.5, gewinde:'M10', laenge_mm:1000 },
  { id:'rod-1100b', kategorie:'gewindestange', bezeichnung:'Stange 1100 Zweitquelle', einheit:'Stk', preis:4.1, gewinde:'M10', laenge_mm:1100 },
  { id:'blech-boden', kategorie:'blech_platte', bezeichnung:'Spannblech unten 625', einheit:'Stk', preis:18, breite_mm:625, hoehe_mm:125, dicke_mm:15 },
  // [A-10] (08.12.2026) 1000 ist vorerst keine zulaessige Bodenblechlaenge — dieses Produkt ist darum
  // 625 mm (eine gespeicherte 1000er-Auswahl wuerde ganz auf den Satz zurueckgesetzt). Der Pfad unten waehlt 1250 + 250.
  { id:'blech-boden-250', kategorie:'blech_platte', bezeichnung:'Spannblech unten 250', einheit:'Stk', preis:18, breite_mm:250, hoehe_mm:125, dicke_mm:15 },
  // Zweite Standardlaenge fuer den Vorratssatz nach [A-10] (Rastermaß in `breite_mm`).
  { id:'blech-boden-1250', kategorie:'blech_platte', bezeichnung:'Spannblech unten 1250', einheit:'Stk', preis:22.5, breite_mm:1250, hoehe_mm:125, dicke_mm:15 },
  { id:'blech-kopf', kategorie:'blech_platte', bezeichnung:'Kopfblech 1000', einheit:'Stk', preis:19, breite_mm:1000, hoehe_mm:125, dicke_mm:15 },
  { id:'dicht-stk', kategorie:'verbrauch', bezeichnung:'Dichtstreifen 20 cm', einheit:'Stk', preis:0.3 },
  // #92 Einbaulagen: die Kopplungsmutter traegt ihre EINBAUHOEHE, die Spannplatte ihre DICKE.
  // `hoehe_mm` an einem Verbrauchsprodukt ist ein regulaeres optionales Massfeld — die
  // Eingabemaske der Kategorie bleibt unveraendert (eigenes Folgepaket), der Wert kommt hier
  // wie im Betrieb aus einer Katalogdatei.
  { id:'kuppl-50', kategorie:'verbrauch', bezeichnung:'Kopplungsmutter M10', einheit:'Stk', preis:0.65, hoehe_mm:50 },
  { id:'kuppl-30', kategorie:'verbrauch', bezeichnung:'Kopplungsmutter M10 kurz', einheit:'Stk', preis:0.55, hoehe_mm:30 },
  { id:'kuppl-ohne', kategorie:'verbrauch', bezeichnung:'Kopplungsmutter ohne Maßangabe', einheit:'Stk', preis:0.6 },
  // #97 Zwei Kopplungsmuttern mit gepflegter SCHLUESSELWEITE (`sw_mm`). Beide tragen dieselbe
  // Einbauhoehe wie `kuppl-50` — so unterscheiden sie sich AUSSCHLIESSLICH in der
  // Schluesselweite, und die Gegenprobe auf wertgleiche Segmente, Zerlegung und Mengen misst
  // wirklich nur dieses Feld. Die bestehenden Produkte bleiben unangetastet: `kuppl-50` ist
  // damit weiterhin der Fall "gewaehlt, aber Schluesselweite nicht gepflegt".
  { id:'kuppl-sw-17', kategorie:'verbrauch', bezeichnung:'Kopplungsmutter M10 SW17', einheit:'Stk', preis:0.65, hoehe_mm:50, sw_mm:17 },
  { id:'kuppl-sw-24', kategorie:'verbrauch', bezeichnung:'Kopplungsmutter M12 SW24', einheit:'Stk', preis:0.85, hoehe_mm:50, sw_mm:24 },
  { id:'platte-12', kategorie:'blech_platte', bezeichnung:'Spannplatte 12', einheit:'Stk', preis:6.4, breite_mm:125, hoehe_mm:125, dicke_mm:12 },
  // #97 Eine weitere Spannplatte fuer die BREITE (`breite_mm`) mit den 120 mm des
  // Standardkatalogs. Sie traegt dieselbe DICKE wie `platte-12` — so unterscheiden sich die
  // beiden AUSSCHLIESSLICH in der Breite: die Gegenprobe auf wertgleiche Segmente, Zerlegung
  // und Mengen misst wirklich nur dieses Feld (die Dicke ist als `rod_kopf_zuschlag_mm` ein
  // echter Rechenwert und darf sich nicht mitbewegen), und gemeinsam machen sie allein die
  // BREITE mehrdeutig.
  //
  // Ein Produkt OHNE `breite_mm` gibt es hier bewusst NICHT: die Kategorie „Blech / Platte
  // (Stahl)" fuehrt `breite_mm` in `pflicht` (`sembla-katalog.js`), und die Rolle
  // „Spannplatte" ist an genau diese Kategorie gebunden. Eine Platte ohne Breite ist damit
  // kein gueltiges Katalogprodukt — anders als bei der Spannmutter (Kategorie „Verbrauch",
  // dort sind `hoehe_mm`/`sw_mm` optional, weshalb es `spm-ohne` gibt). Der Fall
  // „Maß fehlt" ist fuer diese Rolle also unerreichbar; unten wird genau das geprueft,
  // statt ein ungueltiges Produkt zu erfinden.
  { id:'platte-b120', kategorie:'blech_platte', bezeichnung:'Spannplatte 120×120', einheit:'Stk', preis:6.4, breite_mm:120, hoehe_mm:120, dicke_mm:12 },
  // #97 Spannmuttern mit gepflegten Massen (`hoehe_mm`/`sw_mm`) — vier Faelle, die sich
  // ausschliesslich in diesen beiden Feldern unterscheiden: vollstaendig gepflegt, gleiche
  // Hoehe mit ANDERER Schluesselweite (macht allein die Schluesselweite mehrdeutig), nur die
  // Hoehe gepflegt und gar kein Mass. Ausgewaehlt werden sie nur im #97-Spannmutterblock.
  { id:'spm-h10-sw17', kategorie:'verbrauch', bezeichnung:'Spannmutter M10 SW17', einheit:'Stk', preis:0.9, hoehe_mm:10, sw_mm:17 },
  { id:'spm-h10-sw13', kategorie:'verbrauch', bezeichnung:'Spannmutter M8 SW13', einheit:'Stk', preis:0.8, hoehe_mm:10, sw_mm:13 },
  { id:'spm-h12', kategorie:'verbrauch', bezeichnung:'Spannmutter M10 ohne SW', einheit:'Stk', preis:0.9, hoehe_mm:12 },
  { id:'spm-ohne', kategorie:'verbrauch', bezeichnung:'Spannmutter ohne Maßangabe', einheit:'Stk', preis:0.9 },
  // #97 Mutter Einlegeblech (Rolle `zp_mutter`) und Sechskantschraube Fuss (Rolle `senkkopf`)
  // — je die Faelle vollstaendig gepflegt, widersprechend und ganz ohne Mass. Sie
  // unterscheiden sich AUSSCHLIESSLICH in `hoehe_mm`/`sw_mm`; die Kategorie „Verbrauch" hat
  // fuer beide Felder keine Pflichtliste, ein Produkt ohne Mass ist dort also gueltig.
  // Ausgewaehlt werden sie nur im #97-Einlegemutter-/Schraubenblock.
  { id:'zpm-h8-sw17', kategorie:'verbrauch', bezeichnung:'Mutter Einlegeblech M10 SW17', einheit:'Stk', preis:0.08, hoehe_mm:8, sw_mm:17 },
  { id:'zpm-h8-sw13', kategorie:'verbrauch', bezeichnung:'Mutter Einlegeblech M8 SW13', einheit:'Stk', preis:0.07, hoehe_mm:8, sw_mm:13 },
  { id:'zpm-h6', kategorie:'verbrauch', bezeichnung:'Mutter Einlegeblech flach ohne SW', einheit:'Stk', preis:0.07, hoehe_mm:6 },
  { id:'zpm-ohne', kategorie:'verbrauch', bezeichnung:'Mutter Einlegeblech ohne Maßangabe', einheit:'Stk', preis:0.08 },
  { id:'sk-sw17', kategorie:'verbrauch', bezeichnung:'Sechskantschraube M10×25 SW17', einheit:'Stk', preis:0.45, laenge_mm:25, sw_mm:17 },
  { id:'sk-sw13', kategorie:'verbrauch', bezeichnung:'Sechskantschraube M8×25 SW13', einheit:'Stk', preis:0.4, laenge_mm:25, sw_mm:13 },
  { id:'sk-ohne', kategorie:'verbrauch', bezeichnung:'Sechskantschraube ohne Maßangabe', einheit:'Stk', preis:0.45, laenge_mm:25 },
  // 2026-10-07: mit gepflegtem Gewinde — daraus der Schaftdurchmesser (`senkkopf_d_mm`).
  { id:'sk-m10', kategorie:'verbrauch', bezeichnung:'Sechskantschraube M10×25 SW17 (Gewinde)', einheit:'Stk', preis:0.45, laenge_mm:25, sw_mm:17, gewinde:'M10' },
  // Einlegeblech (Rolle `einlegeblech`, [A-14]): `breite_mm` ist das Mass in Wandrichtung
  // (Katalogfassung v5). Ausgewaehlt nur im Einlegeblech-Block.
  { id:'eb-b30', kategorie:'blech_platte', bezeichnung:'Einlegeblech 110×30', einheit:'Stk', preis:0.35, breite_mm:30, hoehe_mm:110, dicke_mm:2 },
  { id:'eb-b40', kategorie:'blech_platte', bezeichnung:'Einlegeblech 110×40', einheit:'Stk', preis:0.4, breite_mm:40, hoehe_mm:110, dicke_mm:2 },
  { id:'rod-rest-210', kategorie:'gewindestange', bezeichnung:'Reststück 210', einheit:'Stk', preis:1.2, gewinde:'M10', laenge_mm:210 },
  { id:'latte-1500', kategorie:'latte', bezeichnung:'Latte 1500', einheit:'Stk', preis:3.5, breite_mm:40, dicke_mm:60, laenge_mm:1500 },
]};
// Modul-1-Rollen decken die bestehenden Wand-/Vorspann-/Anschluss-/Fugen-Positionen ab.
ok('Modul-1-Rollen: Vorspannung, Anschluss (Blech getrennt) und Fugen abgedeckt', (()=>{
  const ids=KAT.rollenVonModul(1).map(r=>r.id);
  return ['i3','i2','rod_std','rod_rest','kupplung','senkkopf','spannmutter',
          'spannplatte','blech_boden','blech_kopf','dicht_stk','dicht'].every(x=>ids.includes(x))
    && !ids.includes('latte') && !ids.includes('verbinder') && !ids.includes('beplankung')
    // [P-18]: Sonderzuschnitt-Ausgangsprodukt und Fuß-Kopplungsmutter sind entfallen.
    && !ids.includes('rod_sonder') && !ids.includes('kuppl_basis');
})());
ok('Produktabschnitt in Modul 1 vorhanden', /id="prodRollen"/.test(html) && /Produkte \(Bauteilkatalog\)/.test(html));
ok('ohne Katalog: Hinweis statt Auswahl', (()=>{ WP.renderProdukte();
  return /Kein Bauteilkatalog/.test(document.getElementById('prodInfo').innerHTML)
    && document.getElementById('prodRollen').innerHTML===''; })());

store.setzeKatalog(KATALOG);
WP.run();   // maßgebende Stangenlänge kommt aus dem gewählten Produkt (1100 mm)
WP.renderProdukte();
const prodHtml=()=>document.getElementById('prodRollen').innerHTML;
ok('Katalog geladen: Rollen mit Kandidaten gerendert',
  /data-prol="rod_std"/.test(prodHtml()) && /data-prolle="rod_std" data-pid="rod-1100"/.test(prodHtml()));
ok('nur Produkte der passenden Kategorie je Rolle',
  /data-prol="i3"[\s\S]*?data-pid="stein-i3"/.test(prodHtml()) && !/data-prol="i3"[\s\S]*?data-pid="rod-1100"[\s\S]*?data-prol="i2"/.test(prodHtml()));
ok('Ausgangslage: keine Produktauswahl', KAT.anzahlAuswahl(KAT.produktRollen(store.aktiveEingaben()))===0);

// Echter Handler: Häkchen am gerenderten Kandidaten setzen
const prodBox=document.getElementById('prodRollen');
const setzen=(rolle,pid,checked)=>prodBox.dispatch('change',{target:{dataset:{prolle:rolle,pid},checked}});
setzen('rod_std','rod-1100',true);
ok('Auswahl über den echten Handler gespeichert (nur IDs)',
  JSON.stringify(store.holeProdukte(1).rollen.rod_std)==='["rod-1100"]');
ok('Herkunftsnotiz des Katalogs mitgeschrieben', store.holeProdukte(1).quelle.name==='Testkatalog M1');
ok('Status an der Rolle sichtbar: zugeordnet', WP.prodStatus('rod_std').status==='ok');
ok('Auswahl liegt in eingaben.planung.produkte (Ownership Modul 1)',
  JSON.parse(localStorage.getItem('sembla:elemente'))[idA].eingaben.planung.produkte.rollen.rod_std.length===1);
ok('kein Produktdatum im Wandelement (Ownership)', (()=>{
  const s=JSON.stringify(store.aktivesWandelement());
  return !s.includes('rod-1100') && !s.includes('Testkatalog') && !s.includes('preis'); })());

// Mehrere Standardlängen sind der REGELFALL ([Z-2]): sie werden kombiniert, nicht „vorgemerkt“
// und auch nicht als mehrdeutig behandelt. Nur gleiche maßgebende Maße bleiben mehrdeutig.
setzen('rod_std','rod-1000',true);
ok('Mehrfachauswahl je Rolle möglich', store.holeProdukte(1).rollen.rod_std.length===2);
ok('[Z-2] zwei Standardlängen -> Status kombiniert (kein „vorgemerkt“)', (()=>{
  const st=WP.prodStatus('rod_std');
  return st.status==='kombiniert' && st.vorgemerkt.length===0
    && JSON.stringify(st.laengen_mm)==='[1100,1000]'; })());
ok('[Z-2] Kombination ist in Modul 1 sichtbar benannt', /kombiniert/.test(prodHtml()));
// #69: der Zustand steht allein im Pill-Status — der frühere Erklärabsatz dazu ist entfallen.
ok('[#69] kein Erklärabsatz mehr zur Kombination', !/als eigene Position bepreist/.test(prodHtml()));
ok('[Z-1] beide Standardlängen gehen in das Wandelement', (()=>{
  WP.run(); return JSON.stringify(WP.RESULT.wandelement.prestress.rod_lengths_mm)==='[1100,1000]'; })());
ok('[Z-2] Segmente kombinieren echte Standardlängen', (()=>{
  const sg=WP.RESULT.wandelement.tension_columns[0].segments[0];
  return Array.isArray(sg.stuecke) && sg.stuecke.length===sg.gewindestangen
    && sg.stuecke.reduce((a,s)=>a+s.len_mm,0)===sg.z1_mm-sg.z0_mm
    && sg.stuecke.every(s=>s.art==='standard'?s.len_mm===s.quelle_mm:s.quelle_mm>=s.len_mm); })());
// … zwei Produkte mit demselben maßgebenden Maß bleiben mehrdeutig (kein erstes Produkt!)
setzen('rod_std','rod-1100b',true);
ok('gleiches Maß zweifach -> mehrdeutig, kein Preis', (()=>{
  const st=WP.prodStatus('rod_std'); return st.status==='mehrdeutig' && st.produkt===null; })());
ok('Mehrdeutigkeit schon in Modul 1 sichtbar', /Mehrdeutig/.test(prodHtml()));
setzen('rod_std','rod-1100b',false); setzen('rod_std','rod-1000',false);
ok('Häkchen entfernen löst die Auswahl', JSON.stringify(store.holeProdukte(1).rollen.rod_std)==='["rod-1100"]');

// ---- [P-17] Kompakte Multi-Select-Zeile je Verwendungsrolle -----------------
ok('[P-17] Dropdown statt ausgebreiteter Checkboxliste',
  /<details class="pdd" data-pdd="rod_std"/.test(prodHtml()) && /<summary/.test(prodHtml()));
ok('[P-17] keine wiederholenden Kategorieblöcke mehr', !/class="pgrp"/.test(prodHtml()));
ok('[P-17] geschlossen: Zusammenfassung der Auswahl', /1 Produkt: Stange 1100/.test(prodHtml()));
ok('[P-17] Zusammenfassung „keine Auswahl“ bei leerer Rolle',
  /data-prol="spannplatte"[\s\S]*?keine Auswahl/.test(prodHtml()));
ok('[P-17] Rollenbeschriftung ist der Verwendungszweck, nicht der Produktname',
  KAT.rollenLabel('i3')==='i3-Stein' && KAT.rollenLabel('blech_boden')==='Spannblech unten');
ok('[P-17] Option zeigt Produktname PLUS unterscheidende Merkmale', (()=>{
  const o=KAT.rollenOptionen(KATALOG,'rod_std',[]).find(x=>x.id==='rod-1100');
  return o.name==='Stange 1100' && /M10/.test(o.merkmale) && /rod-1100/.test(o.merkmale)
    && o.merkmale!==KAT.rollenLabel('rod_std'); })());
ok('[P-17] keine tautologische Rollen-/Optionsbeschriftung', (()=>{
  for(const r of KAT.rollenVonModul(1)) for(const o of KAT.rollenOptionen(KATALOG,r.id,[])){
    if(!o.merkmale) return false;
    if((o.name+' '+o.merkmale).trim().toLowerCase()===KAT.rollenLabel(r.id).trim().toLowerCase()) return false;
  }
  return true; })());
ok('[P-17] Escape schließt das Dropdown (Tastaturbedienung)', (()=>{
  let zu=false; const box=document.getElementById('prodRollen');
  box.querySelectorAll=()=>[{ set open(v){ zu = (v===false); } }];
  box.dispatch('keydown',{key:'Escape'}); box.querySelectorAll=()=>[];
  return zu; })());

// ---- [Z-1] Stangenlaenge ausschliesslich aus dem Katalog --------------------
// Das frühere Eingabefeld ist ERSATZLOS entfernt: es gibt keinen zweiten Weg mehr, die
// Stangenlaenge zu setzen, und damit auch nichts mehr zu sperren oder zu manipulieren.
ok('[Z-1] Stangenlaenge kommt allein aus dem gewaehlten Produkt', (()=>{
  const v=WP.vorgaben();
  return v.prestress.rod_mm===undefined
    && JSON.stringify(v.prestress.rod_lengths_mm)==='[1100]'
    && WP.RESULT.wandelement.rod_mm===1100; })());
// #69, zweite Kuerzung: die fehlerfreie Auswahl erklaert sich nicht mehr selbst — das frühere
// Herkunfts-/Erklaerfeld bleibt LEER; erst der Konfliktfall meldet sich kurz.
ok('[#69] fehlerfreie Auswahl: kein erklaerender Quelltext mehr (rodQuelle leer)',
  document.getElementById('rodQuelle').innerHTML==='');
ok('[Z-1] ohne Auswahl: Hinweis statt Ersatzwert, keine Vorgabe aus Modul 1', (()=>{
  setzen('rod_std','rod-1100',false);
  return /Kein Gewindestangenprodukt gewählt/.test(document.getElementById('rodQuelle').innerHTML)
    && WP.vorgaben().prestress.rod_lengths_mm===undefined
    && WP.vorgaben().prestress.rod_mm===undefined; })());
setzen('rod_std','rod-1100',true);
WP.run();
// #69: Gesamtsicht der linken Spalte im fehlerfrei gewaehlten Zustand — Quell- und
// Produktinformation ohne erklaerenden Fliesstext; nur der offene Reststueck-Konflikt
// ([Z-6], hier ist kein Reststueckprodukt gewaehlt) bleibt als kurze Meldung sichtbar.
ok('[#69] prodInfo ist mit Katalog und Wand leer', document.getElementById('prodInfo').innerHTML==='');
ok('[#69] Reststueck-Konflikt bleibt als kurze Meldung sichtbar (T10: „Spannstück“)',
  /Kein Spannstück gewählt/.test(document.getElementById('rodRestQuelle').innerHTML));
ok('[#69] Rollen-Hinweisprosa (r.hinweis) erscheint nicht mehr',
  !/Innenraum montiert/.test(prodHtml()) && !/bauteilgleich/.test(prodHtml()));
ok('[#69] Produkt-Hinweisprosa aus Katalogdaten erscheint nicht mehr',
  !/Nur als Beispieltext/.test(prodHtml()));
ok('[#69] keine Regelreferenzen in den dynamischen Texten der linken Spalte',
  !/\[(Z|P|A|V|D)-\d+\]/.test(prodHtml()
    +document.getElementById('rodQuelle').innerHTML
    +document.getElementById('rodRestQuelle').innerHTML
    +document.getElementById('prodInfo').innerHTML));

// [Z-1] Die Maß-Eingrenzung folgt jetzt dem KATALOG, nicht mehr dem Eingabefeld: ein Wechsel
// des gesperrten Feldes kann keine Maßabweichung mehr erzeugen (frueher: mass_abweichend).
WP.run();
ok('[Z-1] ohne zweites Feld gibt es keine Maßabweichung mehr',
  WP.prodStatus('rod_std').status==='ok' && WP.RESULT.wandelement.rod_mm===1100);
// Maßfremd bleibt maßfremd, wo die WAND das Maß vorgibt (Blech-Modullaenge): dort gibt es keine
// Kombination mehrerer Groessen — die Rolle ist bewusst NICHT `kombinierbar`. Seit [A-10]
// (08.12.2026) haengt nur noch das KOPFBLECH an der Modullaenge; ein Bodenblech mit nicht
// zulaessiger Laenge (1000) laesst sich gar nicht mehr halten (die Auswahl wird zurueckgesetzt).
setzen('blech_kopf','blech-kopf',true);
ok('[P-14] Blech bei passender Modullaenge zugeordnet', WP.prodStatus('blech_kopf').status==='ok');
document.getElementById('blechCm').value='80'; WP.run();
ok('[P-14] maßfremdes Blechprodukt bleibt ohne Preis', WP.prodStatus('blech_kopf').status==='mass_abweichend');
document.getElementById('blechCm').value='100'; WP.run();
ok('zurück auf 100 cm -> Blech wieder zugeordnet', WP.prodStatus('blech_kopf').status==='ok');

// ---- [A-10] Bodenblech-Vorratssatz: der ECHTE Pfad von der Auswahl bis zur Bepreisung ------
// Gefahren wird der Weg, den ein Planer nimmt: Produkte ueber den echten Aenderungs-Handler in
// der Speicherschicht waehlen -> Modul 1 rechnet mit derselben Engine neu -> `base_plate.teile`
// -> Stuecklistenpositionen -> `loesePreis`. Nichts davon ist nachgebaut.
{
  const rasterMasse=(w)=>w.base_plate.teile.map(t=>t.raster_mm);
  // Der vorangehende [P-14]-Block hat `blech-boden` gewaehlt; hier beginnt der Pfad bewusst
  // beim LEEREN Zustand, damit der Fallback echt gemessen und nicht vorausgesetzt wird.
  setzen('blech_boden','blech-boden',false);
  // Wandlaenge 4500 mm: aus {1250,250} exakt kombinierbar, aus dem zulaessigen Satz aber
  // ANDERS — nur so zeigt sich, ob die Auswahl wirklich wirkt.
  setzeLaenge(4500); WP.run();
  const fallback=rasterMasse(WP.RESULT.wandelement).join(',');
  ok('[A-10] ohne Auswahl gilt der Core-Fallback (Feld gar nicht gesetzt)',
    WP.vorgaben().prestress.blech_lengths_mm===undefined && fallback.length>0);
  ok('[A-10] ohne Auswahl meldet der Rollenstatus die fehlende Auswahl',
    WP.prodStatus('blech_boden').status==='keine_auswahl');

  setzen('blech_boden','blech-boden-1250',true);
  setzen('blech_boden','blech-boden-250',true);
  ok('[A-10] Auswahl liegt in eingaben.planung.produkte (Ownership Modul 1)',
    JSON.stringify(store.holeProdukte(1).rollen.blech_boden)==='["blech-boden-1250","blech-boden-250"]');
  ok('[A-10] Modul 1 leitet den Vorratssatz aus den gewaehlten Produkten ab',
    JSON.stringify(WP.blechLaengen)==='[1250,250]'
    && JSON.stringify(WP.vorgaben().prestress.blech_lengths_mm)==='[1250,250]');
  ok('[A-10] der Satz steht im gerechneten Wandelement (Core normalisiert absteigend)',
    JSON.stringify(WP.RESULT.wandelement.prestress.blech_lengths_mm)==='[1250,250]');
  const mit=rasterMasse(WP.RESULT.wandelement);
  ok('[A-10] base_plate.teile besteht AUSSCHLIESSLICH aus den gewaehlten Rastermaßen',
    mit.length>0 && mit.every(x=>x===1250||x===250) && mit.reduce((a,b)=>a+b,0)===4500);
  ok('[A-10] die Auswahl aendert die Aufteilung wirklich (nicht zufaellig gleich dem Fallback)',
    mit.join(',')!==fallback);
  ok('[A-10] das gespeicherte Wandelement traegt denselben Stand (kein Zwischenstand)',
    JSON.stringify(store.aktivesWandelement().base_plate.teile.map(t=>t.raster_mm))===JSON.stringify(mit));
  ok('[A-10] kein Produktdatum im Wandelement (Ownership)',
    !JSON.stringify(store.aktivesWandelement()).includes('blech-boden'));

  // Stueckliste: je Rastermaß eine Position mit `mass_mm`, ueber das [P-14] eindeutig aufloest.
  const posAlle=BOM.semblaBomItems(store.aktivesWandelement());
  const pos=posAlle.filter(x=>x.key==='blech_boden');
  ok('[A-10] je verwendetem Rastermaß genau EINE Stuecklistenposition',
    pos.length===new Set(mit).size && pos.every(x=>[1250,250].includes(x.mass_mm))
    && pos.reduce((a,x)=>a+x.menge,0)===mit.length);
  ok('[A-12] die Position nennt das reale Bauteilmaß (Rastermaß - 2 mm)',
    pos.every(x=>x.fertigmass_mm===x.mass_mm-2));
  ok('[A-10] kein Sonderzuschnitt bei exakt kombinierbarer Laenge',
    !posAlle.some(x=>x.key==='blech_boden_sonder'));
  const rollenIds=KAT.produktRollen(store.aktiveEingaben());
  const ktx=KAT.preisKontext(store.aktivesWandelement(), store.aktiveEingaben(), store.holeKatalog());
  ok('[P-14] jede Position Spannblech unten trifft ueber mass_mm genau ihr maßgleiches Produkt',
    pos.every(x=>{
      const r=KAT.loesePreis(x, rollenIds, store.holeKatalog(), ktx);
      return r.status==='ok' && r.produkt && +r.produkt.breite_mm===x.mass_mm
        && r.ep===(x.mass_mm===1250?22.5:18);
    }));

  // [Z-1]-Gegenprobe: die Kopfblech-Modullaenge darf das Bodenblech nicht mehr anfassen.
  const kopfVor=store.aktivesWandelement().top_plate.module;
  document.getElementById('blechCm').value='50'; document.getElementById('blechCm').dispatch('input');
  ok('[A-10] Aenderung der Kopfblech-Modullaenge laesst base_plate.teile unveraendert',
    JSON.stringify(rasterMasse(WP.RESULT.wandelement))===JSON.stringify(mit));
  ok('[A-10] … aendert aber weiterhin die Kopfblech-Module',
    WP.RESULT.wandelement.top_plate.module>kopfVor);
  document.getElementById('blechCm').value='100'; document.getElementById('blechCm').dispatch('input');

  // Auswahl wieder aufloesen: der Fallback muss BITGLEICH zurueckkommen.
  setzen('blech_boden','blech-boden-1250',false);
  setzen('blech_boden','blech-boden-250',false);
  ok('[A-10] Auswahl aufgeloest -> bitgleich derselbe Core-Fallback wie zu Beginn',
    WP.vorgaben().prestress.blech_lengths_mm===undefined
    && rasterMasse(WP.RESULT.wandelement).join(',')===fallback);
  setzeLaenge(2000); WP.run();
}


// Rolle des falschen Moduls darf hier nicht geschrieben werden (Ownership Modul 2)
ok('Modul-2-Rolle landet nicht im Modul-1-Block', (()=>{
  store.setzeProduktrolle('latte',['latte-1500']);
  return !store.holeProdukte(1).rollen.latte && store.holeProdukte(2).rollen.latte.length===1; })());
ok('unbekannte Rolle wird abgelehnt (kein stilles Schreiben)', (()=>{
  try { store.setzeProduktrolle('gibtsnicht',['x']); return false; } catch { return true; } })());

// Fehlende Referenz: Produkt aus dem Katalog entfernen -> sichtbar gemeldet, nie still bereinigt
store.setzeKatalog({ ...KATALOG, produkte: KATALOG.produkte.filter(p=>p.id!=='rod-1100') });
WP.renderProdukte();
ok('gelöschtes Produkt: Referenz bleibt erhalten', JSON.stringify(store.holeProdukte(1).rollen.rod_std)==='["rod-1100"]');
ok('gelöschtes Produkt: Status fehlt + sichtbare Warnung',
  WP.prodStatus('rod_std').status==='fehlt' && /nicht auflösbar/.test(prodHtml()));
store.setzeKatalog(KATALOG);

// ---- #92 Einbaulagen des Spannsystems [A-19]/[Z-8]: der ECHTE Pfad Katalog -> Modul 1 -> Core ----
// Gehalten werden hier genau die beiden im Handbuch dokumentierten Formeln: [A-19] Stangenbeginn
// an Oberkante Bodenblech + halbe Kopplungsmutterhoehe, [Z-8] Ueberstand ab Oberkante Spannplatte.
// Gefahren wird der Planerweg: Anschlussprodukte ueber den echten Aenderungs-Handler waehlen ->
// `vorgaben()` leitet Fussoffset und Kopfzuschlag ab -> dieselbe Engine rechnet neu -> die
// Stangenstuecke des gerechneten Wandelements. Danach der Fehlerpfad: fehlt ein Pflichtmass,
// steht es benannt in der Oberflaeche und der Bedarf bleibt unveraendert.
//
// Bezugspunkt ist die OBERKANTE BODENBLECH (= Steinunterkante, z = 0): der Fussoffset ist die
// HALBE Kopplungsmutterhoehe, die Blechdicke geht nicht ein und wird hier auch nicht verlangt.
{
  const seg0=()=>WP.RESULT.wandelement.tension_columns[0].segments[0];
  const meld=()=>document.getElementById('einbauQuelle').innerHTML;
  const leere=(rolle)=>((store.holeProdukte(1).rollen||{})[rolle]||[]).slice()
    .forEach(id=>setzen(rolle,id,false));
  const ROLLEN92=['rod_std','rod_rest','blech_boden','kupplung','spannplatte','spannmutter'];
  // Der vorangehende Auswahlstand gehoert den frueheren Bloecken: er wird gesichert und am
  // Ende genau so wiederhergestellt, damit dieser Abschnitt keine Nebenwirkung hinterlaesst.
  const vorher=JSON.parse(JSON.stringify(store.holeProdukte(1).rollen||{}));
  for(const r of ROLLEN92) leere(r);
  setzeLaenge(2000); document.getElementById('hgt').value='2000';
  document.getElementById('topConn').value='spannplatte';
  document.getElementById('rodUeber').value='10';
  // Vorratssatz und Reststueck, damit [Z-2]/[Z-6] ueberhaupt eine Zerlegung liefern.
  setzen('rod_std','rod-1000',true); setzen('rod_rest','rod-rest-210',true);
  WP.run();
  const ohne=seg0().bedarf_mm;
  const stueckeOhne=seg0().stuecke.map(x=>x.len_mm+':'+x.art).join(',');
  ok('#92 [A-19]/[Z-8] ohne Anschlussprodukte kein Einbaumass (nichts geraten)',
    WP.fussOffset===null && WP.kopfZuschlag===null
    && WP.vorgaben().prestress.rod_fuss_offset_mm===undefined
    && WP.vorgaben().prestress.rod_kopf_zuschlag_mm===undefined
    && !('rod_fuss_offset_mm' in WP.RESULT.wandelement.prestress)
    && ohne===2000+10);
  ok('#92 [A-19]/[Z-8] jedes fehlende Pflichtmass wird einzeln und konkret benannt',
    /Rolle „Kopplungsmutter“/.test(meld()) && /Rolle „Spannplatte“/.test(meld()));
  // Die Bodenblechdicke geht in DIESE Rechnung nicht ein (z = 0 ist die Blechoberkante), der
  // Stangenbedarf bleibt von ihr unberuehrt. Seit [A-1] sie aus dem Katalog kommt, wird sie
  // aber als AUSWEISUNGSMASS gemeldet, wenn sie fehlt — die beiden Aussagen sind getrennt.
  ok('#92 [A-19] die Dicke Spannblech unten geht nicht in den Stangenbedarf ein',
    ohne===2000+10 && WP.fussOffset===null);
  ok('[A-1] die fehlende Dicke Spannblech unten wird als eigenes Ausweisungsmass benannt',
    /Rolle „Spannblech unten“/.test(meld()) && /Dicke Spannblech unten/.test(meld()));

  // Vollstaendige Auswahl: Kopplungsmutter 50 mm -> Fussoffset 25 mm; Spannplatte 12 mm.
  // Seit #97 gehoert die SPANNMUTTER mit ihren beiden Massen dazu: "vollstaendig" heisst,
  // dass kein Einbaumass mehr offen ist. Ihre HOEHE (10 mm) rechnet seit 07.12.2026 ueber der
  // Spannplatte mit ([Z-8], Felix Bauroth): der Ueberstand zaehlt ab Oberkante Spannmutter.
  setzen('blech_boden','blech-boden',true);
  setzen('kupplung','kuppl-50',true);
  setzen('spannplatte','platte-12',true);
  setzen('spannmutter','spm-h10-sw17',true);
  WP.run();
  ok('#92 [A-19] Modul 1 leitet den Fussoffset aus der halben Kopplungsmutterhoehe ab',
    WP.fussOffset===25 && WP.vorgaben().prestress.rod_fuss_offset_mm===25);
  ok('#92 [Z-8] Modul 1 leitet den Kopfzuschlag aus der Spannplattendicke ab',
    WP.kopfZuschlag===12 && WP.vorgaben().prestress.rod_kopf_zuschlag_mm===12);
  ok('#92 [A-19]/[Z-8] im fehlerfreien Zustand steht keine Meldung', meld()==='');
  // #97: die beiden Spannmuttermasse stehen am Wandelement; die Hoehe geht in den Bedarf ein
  // (die naechsten Pruefungen), die Schluesselweite nicht.
  ok('#97 die Spannmuttermasse stehen dabei am Wandelement',
    WP.RESULT.wandelement.prestress.spannmutter_h_mm===10
    && WP.RESULT.wandelement.prestress.spannmutter_sw_mm===17);
  ok('#92 [A-19]/[Z-8] der Bedarf ist Segmenthoehe - Fussoffset + Plattendicke + Mutterhoehe + Ueberstand',
    seg0().bedarf_mm===2000-25+12+10+10 && seg0().bedarf_mm!==ohne);
  ok('#92 [A-19]/[Z-8] die Stangenstuecke sind gegenueber dem Altstand wirklich verschoben',
    seg0().stuecke.map(x=>x.len_mm+':'+x.art).join(',')!==stueckeOhne
    && /:rest$/.test(seg0().stuecke.map(x=>x.len_mm+':'+x.art).join(',')));
  ok('#92 [A-19] z0_mm bleibt Steingeometrie (kein zweites Geometriemodell am Segment)',
    seg0().z0_mm===0 && !('stangen_z0_mm' in seg0()) && !('fuss_offset_mm' in seg0()));
  ok('#92 [A-19]/[Z-8] der gespeicherte Stand traegt dieselben Einbaulagen (kein Zwischenstand)', (()=>{
    const w=store.aktivesWandelement();
    return w.prestress.rod_fuss_offset_mm===25 && w.prestress.rod_kopf_zuschlag_mm===12
      && w.tension_columns[0].segments[0].bedarf_mm===2007; })());
  ok('#92 [A-19]/[Z-8] kein Produktdatum im Wandelement (Ownership)', (()=>{
    const j=JSON.stringify(store.aktivesWandelement());
    return !j.includes('kuppl-50') && !j.includes('platte-12')
      && !j.includes('Spannplatte 12') && !j.includes('preis'); })());

  // Fehlerpfad 1: gewaehltes Produkt OHNE Mass -> benannt, kein Ersatzmass.
  // Referenz ist der Stand OHNE jedes Kopplungsmutter-Produkt — genau das ist nach [A-19] der
  // "bisherige Rechenstand", gegen den das fehlende Katalogmass bit-gleich bleiben muss.
  setzen('kupplung','kuppl-50',false);
  WP.run();
  const bedarfOhneFuss=seg0().bedarf_mm;
  const stueckeOhneFuss=seg0().stuecke.map(x=>x.len_mm+':'+x.art).join(',');
  setzen('kupplung','kuppl-ohne',true);
  WP.run();
  ok('#92 [A-19] Produkt ohne Kopplungsmutterhoehe: benannt, nicht ersetzt',
    /Kopplungsmutterhöhe fehlt/.test(meld()) && WP.fussOffset===null
    && WP.vorgaben().prestress.rod_fuss_offset_mm===undefined
    && !('rod_fuss_offset_mm' in WP.RESULT.wandelement.prestress)
    && seg0().bedarf_mm===2000+12+10+10);
  ok('#92 [A-19] fehlendes Katalogmass laesst den Stangenbedarf bit-gleich zum bisherigen Stand',
    seg0().bedarf_mm===bedarfOhneFuss
    && seg0().stuecke.map(x=>x.len_mm+':'+x.art).join(',')===stueckeOhneFuss);

  // Fehlerpfad 2: mehrdeutige Auswahl -> benannt, nichts bevorzugt.
  setzen('kupplung','kuppl-ohne',false);
  setzen('kupplung','kuppl-50',true); setzen('kupplung','kuppl-30',true);
  WP.run();
  ok('#92 [A-19] mehrere Mutterhoehen: mehrdeutig gemeldet, keine bevorzugt',
    /Kopplungsmutterhöhe mehrdeutig/.test(meld()) && /50 mm, 30 mm/.test(meld())
    && WP.fussOffset===null && seg0().bedarf_mm===2000+12+10+10);

  // Fehlerpfad 3: fehlende Spannplattendicke — der Kopfzuschlag bleibt offen.
  setzen('kupplung','kuppl-30',false); setzen('spannplatte','platte-12',false);
  WP.run();
  // Die Mutterhoehe (10) bleibt dabei bekannt und zaehlt weiter: es entfaellt genau der
  // Summand, dessen Katalogmass fehlt ([P-9]).
  ok('#92 [Z-8] fehlende Spannplatte: benannt, Kopfzuschlag bleibt offen',
    /Rolle „Spannplatte“/.test(meld()) && WP.kopfZuschlag===null
    && seg0().bedarf_mm===2000-25+10+10);

  // Kopfblech: es gibt keine Spannplatte, also auch keinen Zuschlag und keine Meldung dazu.
  document.getElementById('topConn').value='blech'; WP.run();
  ok('#92 [Z-8] Kopfblech verlangt keine Spannplattendicke und bekommt keinen Zuschlag',
    WP.kopfZuschlag===null && !/Spannplatte/.test(meld())
    && seg0().bedarf_mm===2000-25+10);

  document.getElementById('topConn').value='spannplatte';
  for(const r of ROLLEN92){ leere(r); (vorher[r]||[]).forEach(id=>setzen(r,id,true)); }
  WP.run();
}

// ---- Issue #97: die Kopplungsmutter wird mit ihrer REALEN Einbauhoehe gezeichnet ---------
// Gefahren wird der ECHTE Planerweg: Kopplungsmutter im zugeordneten Katalog waehlen ->
// `vorgaben()` leitet den Fussoffset ab ([A-19]: halbe Mutternhoehe) -> derselbe Core baut das
// Wandelement -> die Wandansicht zeichnet daraus. Die gezeichnete Hoehe ist das DOPPELTE des
// Fussoffsets; gelesen wird sie ausschliesslich aus dem Wandelement und NICHT ein zweites Mal
// aus dem Katalog ([D-4]). Ohne gewaehltes Produkt bleibt es beim festen Symbolmass.
{
  const svgp=()=>document.getElementById('plan').innerHTML;
  const E=MONT.SPANN_EINHEIT.ansicht, MM=MONT.SPANN_MM;
  const RE_KOP=/<rect class="kop" x="([-\d.]+)" y="([-\d.]+)" width="([-\d.]+)" height="([-\d.]+)"/g;
  const kops=()=>[...svgp().matchAll(RE_KOP)].map(m=>({x:+m[1],y:+m[2],b:+m[3],h:+m[4]}));
  const ROLLEN97=['rod_std','rod_rest','blech_boden','kupplung','spannplatte'];
  const leere=(rolle)=>((store.holeProdukte(1).rollen||{})[rolle]||[]).slice()
    .forEach(id=>setzen(rolle,id,false));
  // Auswahlstand und aktive Wand gehoeren den frueheren Bloecken — beides wird gesichert und
  // am Ende wiederhergestellt, damit dieser Abschnitt keine Nebenwirkung hinterlaesst.
  const vorherR=JSON.parse(JSON.stringify(store.holeProdukte(1).rollen||{}));
  const vorherW=WP.RESULT.wandelement;
  for(const r of ROLLEN97) leere(r);
  setzeLaenge(2000); document.getElementById('hgt').value='2000';
  document.getElementById('topConn').value='blech';
  document.getElementById('rodUeber').value='10';
  setzen('rod_std','rod-1000',true); setzen('rod_rest','rod-rest-210',true);
  WP.run();
  const sc=WP.ansichtSc(), kopOhne=kops();

  ok('[#97] ohne gewaehlte Kopplungsmutter bleibt es beim festen Symbolmass',
    WP.fussOffset===null
    && !('rod_fuss_offset_mm' in WP.RESULT.wandelement.prestress)
    && kopOhne.length>0 && kopOhne.every(r=>Math.abs(r.h-MM.kupplung_h*E)<1e-9));

  // 30-mm-Produkt -> Fussoffset 15 -> gezeichnete Hoehe 30 mm mal Zeichenmasstab.
  setzen('kupplung','kuppl-30',true); WP.run();
  const w30=WP.RESULT.wandelement, svg30=svgp(), kop30=kops();
  ok('[#97] das Wandelement fuehrt die halbe Mutternhoehe als Fussoffset (kein neues Feld)',
    WP.fussOffset===15 && w30.prestress.rod_fuss_offset_mm===15
    && !('rod_kupplung_hoehe_mm' in w30.prestress));
  ok('[#97] in der Wandansicht ist die Mutternhoehe 30 mm mal Zeichenmasstab',
    kop30.length>0 && kop30.every(r=>Math.abs(r.h-30*sc)<1e-9)
    && kop30.length===kopOhne.length);
  ok('[#97] der Durchmesser bleibt das feste Symbolmass',
    kop30.every(r=>Math.abs(r.b-MM.d*E)<1e-9)
    && kopOhne.every(r=>Math.abs(r.b-MM.d*E)<1e-9));
  ok('[#97] jede Marke ist bytegleich die der geteilten Funktion (kein eigener Zeichenweg)',
    (()=>{ const hPx=w30.height_mm*sc, X=v=>46+v*sc, Y=v=>46+(hPx-v*sc);
      const o={hoehe_mm:30,sc}; let n=0;
      for(const col of w30.tension_columns) for(const g of col.segments){
        const st=MONT.stangenStuecke(w30,g);
        for(let i=0;i<st.length-1;i++){
          if(!svg30.includes(MONT.kopplungsmutterSvg(X(col.x_mm),Y(st[i].z1_mm),E,
            {klasse:'kop',...o}))) return false;
          n++;
        }
        const au=g.anker_unten||(g.z0_mm===0?'bodenblech':'spannplatte');
        if(au!=='bodenblech') continue;
        if(!svg30.includes(MONT.kopplungsmutterSvg(X(col.x_mm),Y(g.z0_mm),E,
          {klasse:'kop',auf:true,...o}))) return false;
        n++;
      }
      return n>0; })());
  ok('[#97] die Fussmutter LIEGT auf dem Spannblech unten, der Stoss bleibt zentriert', (()=>{
    const hPx=w30.height_mm*sc, y0=46+hPx;
    const fuss=kop30.filter(r=>Math.abs(r.y+r.h-y0)<1e-9);
    const stoss=kop30.filter(r=>Math.abs(r.y+r.h-y0)>=1e-9);
    const zS=[]; for(const col of w30.tension_columns) for(const g of col.segments){
      const st=MONT.stangenStuecke(w30,g);
      for(let i=0;i<st.length-1;i++) zS.push(46+(hPx-st[i].z1_mm*sc)); }
    return fuss.length>0 && fuss.every(r=>r.y<y0)
      && stoss.length===zS.length
      && stoss.every(r=>zS.some(z=>Math.abs(r.y+r.h/2-z)<1e-9)); })());
  // Der Schaftbeginn ist ein ABGELEITETER Wert ([A-19]) und folgt der realen Hoehe mit — sonst
  // ragte die Schraube ueber die Mutter hinaus. Ihre eigenen Symbolmasse bleiben unberuehrt.
  ok('[#97] der Schraubenschaft steckt zur HAELFTE in der realen Kopplungsmutter', (()=>{
    const hPx=w30.height_mm*sc, y0=46+hPx;
    const RE=new RegExp('<rect x="[-\\d.]+" y="([-\\d.]+)" width="([-\\d.]+)" height="[-\\d.]+"'
      +' fill="'+MONT.SPANN_FARBE.schraube+'"','g');
    const alle=[...svg30.matchAll(RE)].map(m=>({y:+m[1],b:+m[2]}));
    const schaft=alle.filter(q=>Math.abs(q.b-MM.schaft_d*E)<1e-9);
    const kopf=alle.filter(q=>Math.abs(q.b-MM.kopf_d*E)<1e-9);
    return schaft.length>0 && kopf.length===schaft.length
      && schaft.every(q=>Math.abs(q.y-(y0-30*sc/2))<1e-9); })());
  // Die uebrigen Bauteile folgen unveraendert dem gerechneten Wandelement: je Stueck ein
  // Strich an seiner Stelle, je Stoss eine Haarlinie, und die Stueckliste bleibt die des Cores.
  ok('[#97] Stangenzuschnitt und Stueckliste bleiben die des Wandelements', (()=>{
    const hPx=w30.height_mm*sc, X=v=>46+v*sc, Y=v=>46+(hPx-v*sc); let n=0;
    // [D-4] Farbe je Standardlaenge: Rang in den Standardlaengen des zugeordneten Katalogs.
    const kat=store.holeKatalog();
    const folge=MONT.stangenFarbFolge(w30, kat?KAT.stangenKatalogLaengen(kat):[]);
    for(const col of w30.tension_columns) for(const g of col.segments)
      for(const st of MONT.stangenStuecke(w30,g)){
        const l='<line x1="'+X(col.x_mm)+'" y1="'+Y(st.z0_mm)+'" x2="'+X(col.x_mm)
          +'" y2="'+Y(st.z1_mm)+'" stroke="'+MONT.stueckFarbe(st.art,st.len_mm,folge)+'"';
        if(!svg30.includes(l)) return false;
        n++;
      }
    return n>0 && JSON.stringify(BOM.semblaBomItems(w30))
      === JSON.stringify(BOM.semblaBomItems(store.aktivesWandelement())); })());

  // 50-mm-Produkt: dieselbe Wand, sichtbar hoehere Mutter.
  setzen('kupplung','kuppl-30',false); setzen('kupplung','kuppl-50',true); WP.run();
  ok('[#97] zwei Katalogprodukte ergeben sichtbar verschieden hohe Muttern', (()=>{
    const k50=kops();
    return WP.fussOffset===25 && k50.length===kop30.length && k50.length>0
      && k50.every(r=>Math.abs(r.h-50*sc)<1e-9) && k50[0].h>kop30[0].h
      && WP.ansichtSc()===sc; })());

  // [D-4] Muss: Modul 1 und Modul 7 messen dieselbe Hoehe. Die Einheiten der beiden Ansichten
  // sind verschieden — verglichen wird deshalb das ZURUECKGERECHNETE Bauteilmass in mm.
  ok('[#97] Modul 1 und Modul 7 zeigen dieselbe masstaebliche Mutternhoehe', (()=>{
    const bl=ZEICH.zeichnungSvg(w30,{});
    const g=/<g class="kop">([\s\S]*?)<\/g>/.exec(bl.svg);
    const h7=g?[...g[1].matchAll(/height="([-\d.]+)"/g)].map(m=>+m[1]):[];
    return kop30.length>0 && h7.length>0
      && Math.abs(kop30[0].h/sc-30)<1e-9 && Math.abs(h7[0]*bl.masstab-30)<1e-2; })());
  // Seit dem Folgepaket zu #97 traegt derselbe Aufruf zusaetzlich die eigene Schluesselweite
  // der Schraube (`sw_mm:skSw`) — gepruft wird deshalb der Optionswert `hoehe_mm:kuH` selbst
  // statt der frueheren Zeichenfolge `hoehe_mm:kuH,sc`. Die Aussage ist unveraendert: die
  // Mutternhoehe kommt aus dem WANDELEMENT und nicht ein zweites Mal aus dem Katalog.
  ok('[#97] Modul 1 liest die Hoehe aus dem Wandelement, nicht ein zweites Mal aus dem Katalog',
    /kuH=2\*\(\(w\.prestress&&w\.prestress\.rod_fuss_offset_mm\)\|\|0\)/
      .test(html.replace(/\s+/g,''))
    && /hoehe_mm:kuH/.test(html.replace(/\s+/g,''))
    && !/hoehe_mm:einbauMass/.test(html.replace(/\s+/g,'')));

  // Ausgangszustand wiederherstellen.
  for(const r of ROLLEN97){ leere(r); (vorherR[r]||[]).forEach(id=>setzen(r,id,true)); }
  document.getElementById('topConn').value='spannplatte';
  WP.applyWand(vorherW);
}

// ---- Issue #97: die SCHLUESSELWEITE der Kopplungsmutter erreicht das Wandelement ---------
// Gefahren wird der ECHTE Planerweg wie bei den #92-Pruefungen: Kopplungsmutter im zugeordneten
// Katalog waehlen -> `vorgaben()` leitet `kupplung_sw_mm` aus `sw_mm` ab -> dieselbe Engine
// rechnet -> das GESPEICHERTE Wandelement traegt das Mass. GEZEICHNET wird in diesem Paket noch
// nichts; die Schluesselweite reist allein, damit die Ausgaben sie spaeter ohne Katalogzugriff
// zeichnen koennen ([D-1]).
//
// Der zweite Teil ist die Nullwirkung: die Schluesselweite geht in KEINE Rechnung ein. Alle
// Faelle hier waehlen deshalb Muttern derselben Einbauhoehe (50 mm) — Fussoffset, Segmente,
// Stueckzerlegung, Spannachsen und Mengen muessen ueber alle Faelle hinweg wertgleich sein.
{
  const meld=()=>document.getElementById('einbauQuelle').innerHTML;
  const ROLLEN=['rod_std','rod_rest','blech_boden','kupplung','spannplatte'];
  const leere=(rolle)=>((store.holeProdukte(1).rollen||{})[rolle]||[]).slice()
    .forEach(id=>setzen(rolle,id,false));
  const vorherR=JSON.parse(JSON.stringify(store.holeProdukte(1).rollen||{}));
  const vorherW=WP.RESULT.wandelement;
  for(const r of ROLLEN) leere(r);
  setzeLaenge(2000); document.getElementById('hgt').value='2000';
  document.getElementById('topConn').value='blech';
  document.getElementById('rodUeber').value='10';
  setzen('rod_std','rod-1000',true); setzen('rod_rest','rod-rest-210',true);
  // Der RECHNERISCHE Fingerabdruck der Wand: Segmentgrenzen, Bedarf, Stueckzerlegung,
  // Spannachsen und die kanonischen Stuecklistenmengen — alles, was sich NICHT aendern darf.
  const fp=()=>{ const w=WP.RESULT.wandelement; return JSON.stringify({
    achsen: w.tension_columns.map(c=>c.x_mm),
    seg: w.tension_columns.map(c=>c.segments.map(g=>[g.z0_mm,g.z1_mm,g.bedarf_mm,
      g.stuecke.map(s=>s.len_mm+':'+s.art).join(',')])),
    bom: BOM.semblaBomItems(w) }); };
  const gespeichert=()=>store.aktivesWandelement().prestress.kupplung_sw_mm;

  WP.run();
  ok('[#97] ohne gewaehlte Kopplungsmutter entsteht keine Schluesselweite (nichts geraten)',
    WP.kupplungSw===null
    && WP.vorgaben().prestress.kupplung_sw_mm===undefined
    && !('kupplung_sw_mm' in WP.RESULT.wandelement.prestress)
    && gespeichert()===undefined);

  // Akzeptanz 1: gepflegtes Katalogmass -> genau dieses Mass im gespeicherten Wandelement.
  setzen('kupplung','kuppl-sw-17',true); WP.run();
  const fp17=fp();
  ok('[#97] Modul 1 leitet die Schluesselweite aus dem gewaehlten Produkt ab',
    WP.kupplungSw===17 && WP.vorgaben().prestress.kupplung_sw_mm===17
    && WP.RESULT.wandelement.prestress.kupplung_sw_mm===17);
  ok('[#97] der GESPEICHERTE Stand traegt dasselbe Mass (kein Zwischenstand)', gespeichert()===17);
  // Die Schluesselweite ist ein reines Ausweisungsmass und KEIN Pflichtmass: sie taucht in
  // `einbauMeldungen()` nicht auf. Gemeldet werden dort weiterhin nur die Masse, die #92/[A-1]
  // dort eingefuehrt haben — dieser Block waehlt bewusst kein Blech, also stehen deren
  // Meldungen da; eine Zeile zur Schluesselweite darf aber in keinem Fall dabei sein.
  // Der Entscheid aus 4ba650a bleibt: die Schluesselweite der KOPPLUNGSMUTTER ist ein reines
  // Ausweisungsmass am ohnehin ueber die Hoehe gemeldeten Bauteil und erzeugt KEINE eigene
  // Pflichtmeldung. Geprueft wird das jetzt satzgenau statt ueber das blosse Wort: die
  // SPANNMUTTER meldet ihre fehlende Schluesselweite seit demselben Issue sehr wohl (eigener
  // Block weiter unten), sie ist dort das Mass, ueber das das Bauteil ueberhaupt gemeldet wird.
  ok('[#97] die Schluesselweite der Kopplungsmutter erzeugt keine eigene Pflichtmeldung',
    WP.einbauMeldungen.every(m=>!(/Schlüsselweite/.test(m)&&/Kopplungsmutter/.test(m)))
    && !/Schlüsselweite der Kopplungsmutter/.test(meld()));
  ok('[#97] kein Produktdatum im Wandelement (Ownership)', (()=>{
    const j=JSON.stringify(store.aktivesWandelement());
    return !j.includes('kuppl-sw-17') && !j.includes('SW17') && !j.includes('preis'); })());

  // Akzeptanz 2: zwei Produkte mit verschiedener Schluesselweite -> verschiedene Werte …
  setzen('kupplung','kuppl-sw-17',false); setzen('kupplung','kuppl-sw-24',true); WP.run();
  ok('[#97] ein zweites Produkt ergibt eine andere Schluesselweite',
    WP.kupplungSw===24 && gespeichert()===24 && gespeichert()!==17);
  // … und Akzeptanz 4: die Rechnung ist dabei wertgleich. Beide Muttern sind 50 mm hoch, der
  // Fussoffset ist also in beiden Faellen 25 mm — was sich unterscheidet, ist NUR dieses Feld.
  ok('[#97] Segmente, Stueckzerlegung, Spannachsen und Mengen bleiben wertgleich',
    fp()===fp17 && WP.fussOffset===25);

  // Akzeptanz 3a: gewaehltes Produkt OHNE gepflegtes Mass -> kein Feld, nichts erfunden.
  setzen('kupplung','kuppl-sw-24',false); setzen('kupplung','kuppl-50',true); WP.run();
  ok('[#97] gewaehlte Mutter ohne gepflegte Schluesselweite: kein Feld, kein Ersatzmass',
    WP.kupplungSw===null
    && WP.vorgaben().prestress.kupplung_sw_mm===undefined
    && !('kupplung_sw_mm' in WP.RESULT.wandelement.prestress)
    && gespeichert()===undefined && fp()===fp17);

  // Mehrdeutig: zwei verschiedene Schluesselweiten gewaehlt -> keine wird bevorzugt.
  setzen('kupplung','kuppl-50',false);
  setzen('kupplung','kuppl-sw-17',true); setzen('kupplung','kuppl-sw-24',true); WP.run();
  ok('[#97] mehrere Schluesselweiten: keine wird bevorzugt, kein Feld entsteht',
    WP.kupplungSw===null && gespeichert()===undefined && fp()===fp17);

  // Akzeptanz 3b: ein am WANDELEMENT gespeicherter Wert uebersteht den Weg, der ihn nicht neu
  // ableitet — das Feld muss durch `psOf()` reisen, statt still zu verschwinden. Modul 1
  // bekommt dafuer KEINEN eigenen Erhaltungsmechanismus.
  //
  // Der Geschosseditor leitet die Schluesselweite seit #97 selbst ab (`ROLLE_RECHNUNG.kupplung`);
  // gebraucht wird die Erhaltung aber weiterhin, und zwar genau dort, wo sich aus der Auswahl
  // KEIN eindeutiges Mass ergibt: dann laesst der Editor das Feld weg, und der gespeicherte Wert
  // muss den Rechenweg unveraendert ueberstehen.
  setzen('kupplung','kuppl-sw-24',false); WP.run();          // wieder eindeutig 17 mm
  ok('[#97] Ausgangsstand fuer die Erhaltungsprobe ist gesetzt', gespeichert()===17);
  ok('[#97] ein gespeicherter Wert uebersteht den nicht neu ableitenden Rechenweg', (()=>{
    const w=store.aktivesWandelement();
    const neu=autoAuslegung({ name:w.name, length_mm:w.length_mm, height_mm:w.height_mm,
      openings:[], sides:w.sides||null, prestress:{ ...w.prestress },
      load:{ qk_area:1.0, gammaQ:1.5 } }).wandelement;
    return neu.prestress.kupplung_sw_mm===17; })());

  // ---- GEZEICHNET wird sie seit dem Folgepaket zu #97 ------------------------------------
  // Geprueft wird an der WANDANSICHT, die der echte Modul-1-Pfad oben erzeugt hat (SW 17 ist
  // gerade gesetzt und gespeichert). Verglichen wird gegen den Baustein aus sembla-montage.js
  // mit DERSELBEN Schluesselweite — Modul 1 darf nichts Eigenes rechnen ([D-4]).
  {
    const E=MONT.SPANN_EINHEIT.ansicht;
    const svg=()=>document.getElementById('plan').innerHTML;
    const kopB=t=>[...t.matchAll(/<rect class="kop" x="[-\d.]+" y="[-\d.]+" width="([-\d.]+)"/g)]
      .map(m=>+m[1]);
    const kopH=t=>[...t.matchAll(
      /<rect class="kop" x="[-\d.]+" y="[-\d.]+" width="[-\d.]+" height="([-\d.]+)"/g)]
      .map(m=>+m[1]);
    const RE_HAAR=/<line class="haar" x1="([-\d.]+)" y1="[-\d.]+" x2="([-\d.]+)"/g;
    const haarB=t=>[...t.matchAll(RE_HAAR)].map(m=>+m[2]-+m[1]);
    // Jede Kopplungsmarke muss BYTEGLEICH die der geteilten Funktion sein — nachgerechnet mit
    // derselben Abbildung, die die Ansicht benutzt (pad 46, sc aus ansichtSc(), y von unten).
    const marken=(sw)=>{
      const wd=WP.RESULT.wandelement, sc=WP.ansichtSc(), hPx=wd.height_mm*sc;
      const X=v=>46+v*sc, Y=v=>46+(hPx-v*sc);
      const kuH=2*((wd.prestress&&wd.prestress.rod_fuss_offset_mm)||0);
      const t=svg(); let n=0;
      for(const col of wd.tension_columns) for(const g of col.segments){
        const st=MONT.stangenStuecke(wd,g);
        for(let i=0;i<st.length-1;i++){
          if(!t.includes(MONT.kopplungsmutterSvg(X(col.x_mm),Y(st[i].z1_mm),E,
            {klasse:'kop',hoehe_mm:kuH,sw_mm:sw,sc}))) return 0;
          n++;
        }
        const au=g.anker_unten||(g.z0_mm===0?'bodenblech':'spannplatte');
        if(au==='bodenblech'){
          if(!t.includes(MONT.kopplungsmutterSvg(X(col.x_mm),Y(g.z0_mm),E,
            {klasse:'kop',auf:true,hoehe_mm:kuH,sw_mm:sw,sc}))) return 0;
          n++;
        }
      }
      return n; };

    const sc17=WP.ansichtSc(), b17=kopB(svg()), h17=kopH(svg());
    ok('[#97] die Wandansicht zeichnet die Mutter mit ihrer realen Schluesselweite',
      b17.length>0 && b17.every(v=>Math.abs(v-17*sc17)<1e-9));
    ok('[#97] jede Kopplungsmarke ist bytegleich die des geteilten Bausteins', marken(17)>0);
    // Seit 2026-09-28 haengt die Haarlinie NICHT mehr an der Mutternbreite: stangenbreit.
    const stangeB=()=>Math.max(MONT.SPANN_MM.rod_d_min*E, MONT.SPANN_MM.rod_d_mm*WP.ansichtSc());
    ok('[#97] die Haarlinie am Stangenstoss ist stangenbreit, unabhaengig von der Mutter', (()=>{
      const hb=haarB(svg());
      return hb.length>0 && hb.every(v=>Math.abs(v-stangeB())<1e-9); })());

    // Zweite Schluesselweite: sichtbar breiter, gleiche Hoehe.
    setzen('kupplung','kuppl-sw-17',false); setzen('kupplung','kuppl-sw-24',true); WP.run();
    const b24=kopB(svg()), h24=kopH(svg());
    ok('[#97] zwei Schluesselweiten ergeben zwei verschieden breite Muttern',
      b24.length===b17.length && b24.every(v=>Math.abs(v-24*WP.ansichtSc())<1e-9)
      && b24[0]>b17[0]);
    ok('[#97] die gezeichnete Hoehe aendert sich dabei nicht',
      h24.length===h17.length && h24.every((v,i)=>Math.abs(v-h17[i])<1e-9));
    ok('[#97] auch mit 24 mm ist jede Marke bytegleich die des Bausteins', marken(24)>0);

    // GEGENPROBE ohne Mass: dieselbe Wand, Mutter ohne gepflegte Schluesselweite — die
    // Zeichenkette faellt zeichenweise auf den Stand vor diesem Paket zurueck.
    const mit=svg();
    setzen('kupplung','kuppl-sw-24',false); setzen('kupplung','kuppl-50',true); WP.run();
    const ohne=svg();
    ok('[#97] ohne Schluesselweite bleibt die Ansicht beim festen Symbolmass', (()=>{
      const b=kopB(ohne);
      return b.length>0 && b.every(v=>Math.abs(v-MONT.SPANN_MM.d*E)<1e-9)
        && ohne!==mit && marken(undefined)>0; })());
    ok('[#97] die Haarlinie bleibt auch ohne Schluesselweite stangenbreit', (()=>{
      const hb=haarB(ohne);
      return hb.length>0 && hb.every(v=>Math.abs(v-stangeB())<1e-9); })());
    // Nur GEZEICHNET: alles ausser den Kopplungsmarken und den Haarlinien ist bytegleich.
    ok('[#97] Steine, Stangen, Bleche und Bemassung bleiben dabei bytegleich', (()=>{
      const strip=t=>t.replace(/<rect class="kop"[^>]*\/>/g,'')
        .replace(/<line class="haar"[^>]*\/>/g,'');
      return strip(mit)===strip(ohne) && strip(mit).length>0; })());
    // Ausgangslage dieses Blocks wiederherstellen (SW 17 eindeutig gewaehlt).
    setzen('kupplung','kuppl-50',false); setzen('kupplung','kuppl-sw-17',true); WP.run();
  }

  // Ausgangszustand wiederherstellen.
  for(const r of ROLLEN){ leere(r); (vorherR[r]||[]).forEach(id=>setzen(r,id,true)); }
  document.getElementById('topConn').value='spannplatte';
  WP.applyWand(vorherW);
}

// ---- Issue #97: die MASSE DER SPANNMUTTER erreichen das Wandelement ---------------------
// Gefahren wird der ECHTE Planerweg wie bei #92 und der Kopplungsmutter: Spannmutter im
// zugeordneten Katalog waehlen -> `vorgaben()` leitet `spannmutter_h_mm`/`spannmutter_sw_mm`
// aus `hoehe_mm`/`sw_mm` ab -> dieselbe Engine rechnet -> das GESPEICHERTE Wandelement traegt
// beide Masse. GEZEICHNET wird in diesem Paket nichts; die Masse reisen allein, damit die
// Ausgaben die Mutter spaeter ohne Katalogzugriff masstaeblich zeichnen koennen ([D-1]).
//
// Der zweite Teil ist die Nullwirkung: keines der beiden Masse geht in eine Rechnung ein.
// Alle Faelle hier fahren dieselbe Wand — Segmente, Zuschnitt, Bedarf, Spannachsen und die
// kanonischen Stuecklistenmengen muessen ueber ALLE Faelle hinweg wertgleich sein.
{
  const meld=()=>document.getElementById('einbauQuelle').innerHTML;
  const ROLLEN=['rod_std','rod_rest','blech_boden','kupplung','spannplatte','spannmutter'];
  const leere=(rolle)=>((store.holeProdukte(1).rollen||{})[rolle]||[]).slice()
    .forEach(id=>setzen(rolle,id,false));
  const vorherR=JSON.parse(JSON.stringify(store.holeProdukte(1).rollen||{}));
  const vorherW=WP.RESULT.wandelement;
  for(const r of ROLLEN) leere(r);
  setzeLaenge(2000); document.getElementById('hgt').value='2000';
  document.getElementById('topConn').value='blech';
  document.getElementById('rodUeber').value='10';
  setzen('rod_std','rod-1000',true); setzen('rod_rest','rod-rest-210',true);
  // Der RECHNERISCHE Fingerabdruck der Wand — alles, was sich NICHT aendern darf.
  const fp=()=>{ const w=WP.RESULT.wandelement; return JSON.stringify({
    achsen: w.tension_columns.map(c=>c.x_mm),
    seg: w.tension_columns.map(c=>c.segments.map(g=>[g.z0_mm,g.z1_mm,g.bedarf_mm,
      g.stuecke.map(x=>x.len_mm+':'+x.art).join(',')])),
    bom: BOM.semblaBomItems(w) }); };
  const psGespeichert=()=>store.aktivesWandelement().prestress;
  const felder=()=>{ const ps=WP.RESULT.wandelement.prestress;
    return [('spannmutter_h_mm' in ps), ('spannmutter_sw_mm' in ps)]; };

  WP.run();
  const fp0=fp();
  ok('[#97] ohne gewaehlte Spannmutter entstehen keine Masse (nichts geraten)',
    WP.spannmutterHoehe===null && WP.spannmutterSw===null
    && WP.vorgaben().prestress.spannmutter_h_mm===undefined
    && WP.vorgaben().prestress.spannmutter_sw_mm===undefined
    && felder().join()==='false,false'
    && psGespeichert().spannmutter_h_mm===undefined
    && psGespeichert().spannmutter_sw_mm===undefined);
  ok('[#97] die fehlende Auswahl steht als Luecke im vorhandenen Stil',
    /Kein Produkt der Rolle „Spannmutter“ gewählt/.test(meld())
    && /Spannmutterhöhe bleibt offen/.test(meld())
    && /Schlüsselweite der Spannmutter bleibt offen/.test(meld()));

  // Akzeptanz 1: beide Masse gepflegt -> genau diese Katalogwerte im GESPEICHERTEN Wandelement.
  setzen('spannmutter','spm-h10-sw17',true); WP.run();
  ok('[#97] Modul 1 leitet beide Masse aus dem gewaehlten Produkt ab',
    WP.spannmutterHoehe===10 && WP.spannmutterSw===17
    && WP.vorgaben().prestress.spannmutter_h_mm===10
    && WP.vorgaben().prestress.spannmutter_sw_mm===17
    && WP.RESULT.wandelement.prestress.spannmutter_h_mm===10
    && WP.RESULT.wandelement.prestress.spannmutter_sw_mm===17);
  ok('[#97] der GESPEICHERTE Stand traegt dieselben Masse (kein Zwischenstand)',
    psGespeichert().spannmutter_h_mm===10 && psGespeichert().spannmutter_sw_mm===17);
  ok('[#97] mit gepflegten Massen bleibt die Spannmutter-Luecke aus',
    !/Spannmutterhöhe/.test(meld()) && !/Schlüsselweite der Spannmutter/.test(meld()));
  ok('[#97] kein Produktdatum im Wandelement (Ownership)', (()=>{
    const j=JSON.stringify(store.aktivesWandelement());
    return !j.includes('spm-h10-sw17') && !j.includes('SW17') && !j.includes('preis'); })());
  // Akzeptanz 3: die Rechnung ist dabei wertgleich zum Stand ganz ohne die Felder.
  ok('[#97] Zuschnitt, Segmente, Bedarf und Mengen bleiben wertgleich', fp()===fp0);

  // Akzeptanz 2a: gewaehltes Produkt ganz OHNE Masse -> kein Feld, nichts erfunden.
  setzen('spannmutter','spm-h10-sw17',false); setzen('spannmutter','spm-ohne',true); WP.run();
  ok('[#97] gewaehlte Mutter ohne gepflegte Masse: kein Feld, kein Ersatzmass',
    WP.spannmutterHoehe===null && WP.spannmutterSw===null
    && felder().join()==='false,false'
    && psGespeichert().spannmutter_h_mm===undefined
    && psGespeichert().spannmutter_sw_mm===undefined && fp()===fp0);
  ok('[#97] die fehlenden Masse werden benannt, nicht ersetzt',
    /Spannmutterhöhe fehlt/.test(meld())
    && /Schlüsselweite der Spannmutter fehlt/.test(meld()));

  // Die beiden Masse sind UNABHAENGIG: nur die Hoehe gepflegt -> genau ein Feld.
  setzen('spannmutter','spm-ohne',false); setzen('spannmutter','spm-h12',true); WP.run();
  ok('[#97] nur die Hoehe gepflegt: genau dieses eine Feld entsteht',
    WP.spannmutterHoehe===12 && WP.spannmutterSw===null
    && felder().join()==='true,false'
    && psGespeichert().spannmutter_h_mm===12
    && psGespeichert().spannmutter_sw_mm===undefined && fp()===fp0);
  ok('[#97] gemeldet wird dann genau die fehlende Schluesselweite',
    !/Spannmutterhöhe/.test(meld()) && /Schlüsselweite der Spannmutter fehlt/.test(meld()));

  // Akzeptanz 2b: widersprechende Masse -> keines wird bevorzugt. Beide Produkte sind 10 mm
  // hoch, mehrdeutig ist also AUSSCHLIESSLICH die Schluesselweite — die Hoehe bleibt stehen.
  setzen('spannmutter','spm-h12',false);
  setzen('spannmutter','spm-h10-sw17',true); setzen('spannmutter','spm-h10-sw13',true); WP.run();
  ok('[#97] mehrere Schluesselweiten: keine wird bevorzugt, die eindeutige Hoehe bleibt',
    WP.spannmutterHoehe===10 && WP.spannmutterSw===null
    && felder().join()==='true,false'
    && psGespeichert().spannmutter_h_mm===10
    && psGespeichert().spannmutter_sw_mm===undefined && fp()===fp0);
  ok('[#97] die mehrdeutige Schluesselweite steht mit beiden Werten in der Luecke',
    /Schlüsselweite der Spannmutter mehrdeutig/.test(meld())
    && /17 mm, 13 mm/.test(meld()));
  // Gegenprobe: auch die HOEHE wird mehrdeutig, sobald sich die Produkte darin unterscheiden.
  setzen('spannmutter','spm-h10-sw13',false); setzen('spannmutter','spm-h12',true); WP.run();
  ok('[#97] mehrere Einbauhoehen: auch die Hoehe bleibt dann offen',
    WP.spannmutterHoehe===null && felder()[0]===false
    && /Spannmutterhöhe mehrdeutig/.test(meld())
    && psGespeichert().spannmutter_h_mm===undefined && fp()===fp0);

  // Akzeptanz 2c: OHNE wirksamen Katalog wird gar nichts abgeleitet — und auch nichts gemeldet
  // (eine Luecke im Katalog laesst sich ohne Katalog nicht behaupten, `grund: 'kein_katalog'`).
  setzen('spannmutter','spm-h12',false); setzen('spannmutter','spm-h10-sw17',true); WP.run();
  ok('[#97] Ausgangsstand fuer die Katalogprobe ist gesetzt', psGespeichert().spannmutter_sw_mm===17);
  store.loescheKatalog(); WP.run();
  ok('[#97] ohne wirksamen Katalog entsteht kein Feld und keine Luecke',
    WP.spannmutterHoehe===null && WP.spannmutterSw===null
    && felder().join()==='false,false'
    && psGespeichert().spannmutter_h_mm===undefined
    && psGespeichert().spannmutter_sw_mm===undefined
    && !/Spannmutter/.test(meld()));
  store.setzeKatalog(KATALOG); WP.run();
  ok('[#97] mit dem Katalog sind beide Masse unveraendert wieder da',
    psGespeichert().spannmutter_h_mm===10 && psGespeichert().spannmutter_sw_mm===17);

  // Ein am WANDELEMENT gespeicherter Wert muss den Rechenweg ueberstehen, der ihn nicht neu
  // ableitet — beide Felder reisen durch `psOf()`, Modul 1 bekommt dafuer KEINEN eigenen
  // Erhaltungsmechanismus. Gebraucht wird das ueberall dort, wo eine Neurechnung ohne
  // Produktauswahl laeuft (z. B. der Geschosseditor).
  ok('[#97] ein gespeicherter Stand uebersteht den nicht neu ableitenden Rechenweg', (()=>{
    const w=store.aktivesWandelement();
    const neu=autoAuslegung({ name:w.name, length_mm:w.length_mm, height_mm:w.height_mm,
      openings:[], sides:w.sides||null, prestress:{ ...w.prestress },
      load:{ qk_area:1.0, gammaQ:1.5 } }).wandelement;
    return neu.prestress.spannmutter_h_mm===10 && neu.prestress.spannmutter_sw_mm===17; })());

  // GEZEICHNET wird seit dem Folgepaket zu #97: die Wandansicht zeigt die Spannmutter mit
  // ihrer realen Einbauhoehe und Schluesselweite. Gefahren wird der ECHTE Ansichtspfad
  // (`WP.run()` -> `#plan`), gemessen wird am erzeugten SVG, und der Massstab ist der feste
  // Ansichtsmassstab `WP.ansichtSc()` (#106). `topConn` steht in diesem Block auf 'blech' —
  // gezeichnet wird also der Kopfblech-Zweig, der `mutterSvg()` unmittelbar aufruft.
  {
    const scA=WP.ansichtSc();
    // Die Spannmutter ist das einzige mutterfarbene Rechteck ausserhalb der Kopplungsgruppe,
    // das AUF der Wandoberkante sitzt. Die Sechskantschraube am Fuss traegt dieselbe Kennfarbe
    // ([A-19]) und wird ueber ihre festen Symbolbreiten ausgeschlossen.
    const muttern=()=>{ const t=document.getElementById('plan').innerHTML
        .replace(/<rect class="kop"[^>]*\/>/g,'');
      return [...t.matchAll(new RegExp('<rect x="([-\\d.]+)" y="([-\\d.]+)" width="([-\\d.]+)"'
        +' height="([-\\d.]+)" fill="'+MONT.SPANN_FARBE.mutter+'"\/>','g'))]
        .map(m=>({x:+m[1],y:+m[2],b:+m[3],h:+m[4]}))
        .filter(r=>Math.abs(r.b-MONT.SPANN_MM.schaft_d*MONT.SPANN_EINHEIT.ansicht)>1e-9
          && Math.abs(r.b-MONT.SPANN_MM.kopf_d*MONT.SPANN_EINHEIT.ansicht)>1e-9); };

    setzen('spannmutter','spm-h10-sw17',true); WP.run();
    const m17=muttern();
    ok('[#97] die Wandansicht zeichnet Hoehe und Schluesselweite masstabsgetreu',
      m17.length>0 && m17.every(r=>Math.abs(r.h-10*scA)<1e-9 && Math.abs(r.b-17*scA)<1e-9));

    // Akzeptanz aus dem Nutzerfluss: ein anderes Produkt zeigt sich sofort in der Ansicht.
    setzen('spannmutter','spm-h10-sw17',false);
    setzen('spannmutter','spm-h10-sw13',true); WP.run();
    const m13=muttern();
    ok('[#97] ein anderes Produkt zeigt eine sichtbar andere Mutter', (()=>
      m13.length===m17.length && m13.every(r=>Math.abs(r.b-13*scA)<1e-9)
      && m13[0].b<m17[0].b && Math.abs(m13[0].h-m17[0].h)<1e-9)());

    // Je Achse ein eigener Rueckfall: `spm-h12` fuehrt eine Hoehe, aber KEINE Schluesselweite.
    setzen('spannmutter','spm-h10-sw13',false);
    setzen('spannmutter','spm-h12',true); WP.run();
    const m12=muttern();
    ok('[#97] eine fehlende Achse faellt allein auf ihr Symbolmass zurueck',
      m12.length===m17.length && m12.every(r=>Math.abs(r.h-12*scA)<1e-9
        && Math.abs(r.b-MONT.SPANN_MM.d*MONT.SPANN_EINHEIT.ansicht)<1e-9));

    // Ohne Auswahl bleibt die Ansicht bit-gleich zum Symbolstand — und die Rechnung ruehrt
    // sich ueber ALLE Faelle nicht.
    setzen('spannmutter','spm-h12',false); WP.run();
    const svgOhne=document.getElementById('plan').innerHTML;
    ok('[#97] ohne Auswahl bleibt die Ansicht beim Symbolmass (bit-gleich)',
      muttern().length===m17.length
      && muttern().every(r=>Math.abs(r.h-MONT.SPANN_MM.mutter_h*MONT.SPANN_EINHEIT.ansicht)<1e-9
        && Math.abs(r.b-MONT.SPANN_MM.d*MONT.SPANN_EINHEIT.ansicht)<1e-9)
      && svgOhne.length>0 && fp()===fp0);

    // [D-4]/#97 Muss: Modul 1 und Modul 7 zeigen fuer DIESELBE Wand dieselbe Groesse —
    // verglichen wird das zurueckgerechnete Bauteilmass in mm.
    setzen('spannmutter','spm-h10-sw17',true); WP.run();
    ok('[#97] Modul 1 und Modul 7 zeigen dieselbe Spannmuttergroesse', (()=>{
      const w=store.aktivesWandelement();
      const r=muttern()[0];
      const m7=MONT.mutterSvg(0,0,MONT.SPANN_EINHEIT.blatt,{ auf:true,
        hoehe_mm:w.prestress.spannmutter_h_mm, sw_mm:w.prestress.spannmutter_sw_mm,
        sc:1/50 });
      const b7=+/width="([-\d.]+)"/.exec(m7)[1], h7=+/height="([-\d.]+)"/.exec(m7)[1];
      return Math.abs(r.h/scA-10)<1e-9 && Math.abs(r.b/scA-17)<1e-9
        && Math.abs(h7*50-10)<1e-9 && Math.abs(b7*50-17)<1e-9; })());
    setzen('spannmutter','spm-h10-sw17',false); WP.run();
    ok('[#97] die Rechnung bleibt ueber alle Faelle unberuehrt', fp()===fp0);
  }

  // Ausgangszustand wiederherstellen.
  for(const r of ROLLEN){ leere(r); (vorherR[r]||[]).forEach(id=>setzen(r,id,true)); }
  document.getElementById('topConn').value='spannplatte';
  WP.applyWand(vorherW);
}

// ---- Issue #97: die BREITE DER SPANNPLATTE erreicht das Wandelement --------------------
// Gefahren wird der ECHTE Planerweg wie bei #92, der Kopplungsmutter und der Spannmutter:
// Spannplatte im zugeordneten Katalog waehlen -> `vorgaben()` leitet `spannplatte_b_mm` aus
// `breite_mm` ab -> dieselbe Engine rechnet -> das GESPEICHERTE Wandelement traegt die Breite.
// GEZEICHNET wird in diesem Paket nichts; die Breite reist allein, damit die Ausgaben die
// Platte spaeter ohne Katalogzugriff masstaeblich zeichnen koennen ([D-1]).
//
// Der zweite Teil ist die Nullwirkung: die Breite geht in KEINE Rechnung ein. Alle Faelle hier
// fahren dieselbe Wand — Segmente, Zuschnitt, Bedarf, Spannachsen und die kanonischen
// Stuecklistenmengen muessen ueber ALLE Faelle hinweg wertgleich sein.
//
// Gefahren wird der Block mit oberem Anschluss KOPFBLECH. Das ist kein Nebenschauplatz,
// sondern die Aussage selbst: die Breite haengt bewusst NICHT am oberen Anschluss (anders als
// die DICKE derselben Platte, die als `rod_kopf_zuschlag_mm` ein Rechenwert am oberen Anker
// ist). Nebeneffekt: `kopfZuschlagMm()` ist dabei durchgehend `null`, der rechnerische
// Fingerabdruck also ueber alle Faelle konstant — auch ueber den ohne jede Plattenauswahl.
{
  const meld=()=>document.getElementById('einbauQuelle').innerHTML;
  const ROLLEN=['rod_std','rod_rest','blech_boden','kupplung','spannplatte','spannmutter'];
  const leere=(rolle)=>((store.holeProdukte(1).rollen||{})[rolle]||[]).slice()
    .forEach(id=>setzen(rolle,id,false));
  const vorherR=JSON.parse(JSON.stringify(store.holeProdukte(1).rollen||{}));
  const vorherW=WP.RESULT.wandelement;
  for(const r of ROLLEN) leere(r);
  setzeLaenge(2000); document.getElementById('hgt').value='2000';
  document.getElementById('topConn').value='blech';
  document.getElementById('rodUeber').value='10';
  setzen('rod_std','rod-1000',true); setzen('rod_rest','rod-rest-210',true);
  // Der RECHNERISCHE Fingerabdruck der Wand — alles, was sich NICHT aendern darf.
  const fp=()=>{ const w=WP.RESULT.wandelement; return JSON.stringify({
    achsen: w.tension_columns.map(c=>c.x_mm),
    seg: w.tension_columns.map(c=>c.segments.map(g=>[g.z0_mm,g.z1_mm,g.bedarf_mm,
      g.stuecke.map(x=>x.len_mm+':'+x.art).join(',')])),
    bom: BOM.semblaBomItems(w) }); };
  const psGespeichert=()=>store.aktivesWandelement().prestress;
  const hatFeld=()=>('spannplatte_b_mm' in WP.RESULT.wandelement.prestress);

  WP.run();
  const fp0=fp();
  ok('[#97] ohne gewaehlte Spannplatte entsteht keine Breite (nichts geraten)',
    WP.spannplatteBreite===null
    && WP.vorgaben().prestress.spannplatte_b_mm===undefined
    && hatFeld()===false
    && psGespeichert().spannplatte_b_mm===undefined);

  // Akzeptanz 1: 120-mm-Platte gewaehlt -> genau dieser Katalogwert im GESPEICHERTEN Wandelement.
  setzen('spannplatte','platte-b120',true); WP.run();
  ok('[#97] Modul 1 leitet die Breite aus dem gewaehlten Produkt ab',
    WP.spannplatteBreite===120
    && WP.vorgaben().prestress.spannplatte_b_mm===120
    && WP.RESULT.wandelement.prestress.spannplatte_b_mm===120);
  ok('[#97] der GESPEICHERTE Stand traegt dieselbe Breite (kein Zwischenstand)',
    psGespeichert().spannplatte_b_mm===120);
  ok('[#97] die Breite gilt AUCH bei oberem Anschluss Kopfblech (kein topConn-Vorbehalt)',
    document.getElementById('topConn').value==='blech'
    && psGespeichert().spannplatte_b_mm===120
    && WP.kopfZuschlag===null
    && psGespeichert().rod_kopf_zuschlag_mm===undefined);
  ok('[#97] kein Produktdatum im Wandelement (Ownership)', (()=>{
    const j=JSON.stringify(store.aktivesWandelement());
    return !j.includes('platte-b120') && !j.includes('Spannplatte 120') && !j.includes('preis'); })());
  // Akzeptanz 4: die Rechnung ist dabei wertgleich zum Stand ganz ohne das Feld.
  ok('[#97] Zuschnitt, Segmente, Bedarf und Mengen bleiben wertgleich', fp()===fp0);

  // Eine zweite Platte ergibt eine andere Breite — und aendert sonst nichts.
  setzen('spannplatte','platte-b120',false); setzen('spannplatte','platte-12',true); WP.run();
  ok('[#97] ein anderes Produkt ergibt seine eigene Breite',
    WP.spannplatteBreite===125 && psGespeichert().spannplatte_b_mm===125 && fp()===fp0);

  // Akzeptanz 2a: der Fall "gewaehlt, aber Breite nicht gepflegt" ist fuer diese Rolle
  // UNERREICHBAR — die Kategorie erzwingt `breite_mm`. Das ist keine Lucke im Test, sondern
  // eine Eigenschaft des Katalogs, und sie wird hier festgehalten: jedes gueltige Produkt der
  // Rolle traegt eine Breite. Faende die Eingabemaske spaeter einen Weg daran vorbei, faellt
  // diese Pruefung — und `einbauMass()` liefert dann sauber `mass_fehlt` ohne Feld.
  ok('[#97] jedes gueltige Spannplattenprodukt traegt eine Breite (Kategoriepflicht)', (()=>{
    const pf=KAT.KATEGORIEN.find(k=>k.id==='blech_platte').pflicht;
    const rolle=KAT.rolle('spannplatte');
    return pf.includes('breite_mm') && rolle.kategorie==='blech_platte'
      && KATALOG.produkte.filter(p=>p.kategorie==='blech_platte')
           .every(p=>Number.isFinite(+p.breite_mm) && +p.breite_mm>0); })());

  // Akzeptanz 2b: widersprechende Breiten -> keine wird bevorzugt, keine gemittelt.
  setzen('spannplatte','platte-b120',true); WP.run();
  ok('[#97] mehrere Breiten: keine wird bevorzugt und keine gemittelt',
    WP.spannplatteBreite===null && hatFeld()===false
    && psGespeichert().spannplatte_b_mm===undefined && fp()===fp0);

  // Die Breite meldet BEWUSST nichts in `einbauMeldungen()` — dieselbe Begruendung wie bei der
  // Schluesselweite der Kopplungsmutter: sie ist ein reines Zeichenmass an einem Bauteil, das
  // ueber `dicke_mm` ohnehin gemeldet wird. Kein neuer Meldetext, in keinem der Faelle.
  ok('[#97] die Breite erzeugt keinen eigenen Meldetext',
    !/Breite/.test(meld()) && !/breite/.test(meld()));

  // Akzeptanz 2c: OHNE wirksamen Katalog wird gar nichts abgeleitet.
  setzen('spannplatte','platte-12',false); WP.run();
  ok('[#97] Ausgangsstand fuer die Katalogprobe ist gesetzt', psGespeichert().spannplatte_b_mm===120);
  store.loescheKatalog(); WP.run();
  ok('[#97] ohne wirksamen Katalog entsteht keine Breite',
    WP.spannplatteBreite===null && hatFeld()===false
    && psGespeichert().spannplatte_b_mm===undefined);
  store.setzeKatalog(KATALOG); WP.run();
  ok('[#97] mit dem Katalog ist die Breite unveraendert wieder da',
    psGespeichert().spannplatte_b_mm===120);

  // Ein am WANDELEMENT gespeicherter Wert muss den Rechenweg ueberstehen, der ihn nicht neu
  // ableitet — die Breite reist durch `psOf()`, Modul 1 bekommt dafuer KEINEN eigenen
  // Erhaltungsmechanismus. Gebraucht wird das ueberall dort, wo eine Neurechnung ohne
  // Produktauswahl laeuft (z. B. der Sammel-Editor des Geschosseditors, N7).
  ok('[#97] ein gespeicherter Stand uebersteht den nicht neu ableitenden Rechenweg', (()=>{
    const w=store.aktivesWandelement();
    const neu=autoAuslegung({ name:w.name, length_mm:w.length_mm, height_mm:w.height_mm,
      openings:[], sides:w.sides||null, prestress:{ ...w.prestress },
      load:{ qk_area:1.0, gammaQ:1.5 } }).wandelement;
    return neu.prestress.spannplatte_b_mm===120; })());

  // Gegenprobe mit oberem Anschluss SPANNPLATTE: die Breite ist dieselbe, und sie steht
  // NEBEN der Dicke — beide Masse derselben Platte, aber getrennte Felder mit getrennter
  // Wirkung (die Dicke rechnet, die Breite nicht). Der Fingerabdruck aendert sich hier
  // erwartungsgemaess EINMALIG, weil der Kopfzuschlag jetzt greift; ab dann bleibt er stehen.
  document.getElementById('topConn').value='spannplatte'; WP.run();
  const fpSp=fp();
  ok('[#97] bei Anschluss Spannplatte stehen Breite und Dicke nebeneinander',
    psGespeichert().spannplatte_b_mm===120 && WP.kopfZuschlag===12
    && psGespeichert().rod_kopf_zuschlag_mm===12 && fpSp!==fp0);
  // Und die Trennung in der Gegenrichtung: eine OFFENE Breite laesst die rechnende Dicke
  // unberuehrt. Beide Platten tragen dieselbe Dicke 12 mm, mehrdeutig ist also ausschliesslich
  // die Breite — der Kopfzuschlag und damit der ganze Fingerabdruck bleiben stehen.
  ok('[#97] eine offene Breite laesst die rechnende Dicke unberuehrt', (()=>{
    setzen('spannplatte','platte-12',true); WP.run();
    return WP.spannplatteBreite===null && psGespeichert().spannplatte_b_mm===undefined
      && WP.kopfZuschlag===12 && psGespeichert().rod_kopf_zuschlag_mm===12 && fp()===fpSp; })());

  // --- Folgepaket zu #97: die Wandansicht ZEICHNET die reale Breite ----------------------
  // Bis hierher reiste die Breite nur mit, das Bild zeigte weiterhin die festen 110 mm.
  // Geprueft wird am ECHTEN Ansichtspfad: dieselbe Wand einmal MIT und einmal OHNE das Feld,
  // gemessen an den wirklich gezeichneten Plattenrechtecken. Modul 1 liest dafuer allein das
  // WANDELEMENT — in der Zeichnung wird der Katalog nicht angefasst ([D-1]/[D-4]).
  {
    const svg=()=>document.getElementById('plan').innerHTML;
    const platten=()=>[...svg().matchAll(new RegExp('<rect x="[-\\d.]+" y="[-\\d.]+" '
      +'width="([-\\d.]+)" height="([-\\d.]+)" fill="'+MONT.SPANN_FARBE.platte+'"/>','g'))]
      .map(m=>({b:+m[1],h:+m[2]}));
    const E97=MONT.SPANN_EINHEIT.ansicht;
    setzen('spannplatte','platte-12',false); WP.run();
    const mit=platten();
    setzen('spannplatte','platte-b120',false); WP.run();
    const ohne=platten();
    // Gleich viele Platten an gleicher Stelle — die Breite entscheidet ueber kein Bauteil.
    // Die HOEHE wird hier bewusst NICHT verglichen: das Abwaehlen des Produkts nimmt der Wand
    // auch die Dicke (`rod_kopf_zuschlag_mm`), und das ist die andere, oben schon gepruefte
    // Achse. Der Breitenvergleich unten haengt nicht an ihr.
    ok('[#97] die Ansicht zeigt in beiden Faellen gleich viele Spannplatten',
      mit.length>0 && mit.length===ohne.length);
    // Die Probe muss OBERHALB der Sichtbarkeitsuntergrenze laufen — sonst verglichen beide
    // Faelle denselben geklemmten Wert und waeren auch ohne Durchreichung gruen.
    ok('[#97] die Probe laeuft im ungeklemmten Bereich (`platte_b_min` greift hier nicht)',
      ohne.every(r=>r.b>MONT.SPANN_MM.platte_b_min*E97));
    ok('[#97] ohne gefuehrte Breite zeichnet die Ansicht das feste Bauteilmass (110 mm)',
      (()=>{ const sc=ohne[0].b/MONT.SPANN_MM.platte_b_mm;
        return ohne.every(r=>Math.abs(r.b-MONT.SPANN_MM.platte_b_mm*sc)<1e-9); })());
    ok('[#97] mit gefuehrter Breite zeichnet die Ansicht die realen 120 mm', (()=>{
      const sc=ohne[0].b/MONT.SPANN_MM.platte_b_mm;
      return mit.every(r=>Math.abs(r.b-120*sc)<1e-9) && mit[0].b>ohne[0].b; })());
  }

  // Ausgangszustand wiederherstellen.
  for(const r of ROLLEN){ leere(r); (vorherR[r]||[]).forEach(id=>setzen(r,id,true)); }
  document.getElementById('topConn').value='spannplatte';
  WP.applyWand(vorherW);
}

// ---- Issue #97: die MASSE VON MUTTER EINLEGEBLECH UND SECHSKANTSCHRAUBE FUSS -----------
// Gefahren wird der ECHTE Planerweg wie bei #92, der Kopplungsmutter, der Spannmutter und der
// Spannplatte: beide Teile im zugeordneten Katalog waehlen -> `vorgaben()` leitet
// `zp_mutter_h_mm`/`zp_mutter_sw_mm` aus `hoehe_mm`/`sw_mm` der Rolle `zp_mutter` und
// `senkkopf_sw_mm` aus `sw_mm` der Rolle `senkkopf` ab -> dieselbe Engine rechnet -> das
// GESPEICHERTE Wandelement traegt genau diese Masse. Seit dem Folgepaket zu #97 wird damit auch
// GEZEICHNET — der zweite Teil dieses Blocks prueft die Wandansicht gegen die Bausteine aus
// sembla-montage.js ([D-1]/[D-4]); die Masse reisen weiterhin ohne Katalogzugriff der Ausgabe.
//
// Eine KOPFHOEHE der Schraube entsteht ausdruecklich NICHT: dafuer ist keine Norm genannt,
// und sie liesse sich nur erfinden — unten wird genau das geprueft.
//
// Der zweite Teil ist die Nullwirkung: keines der drei Masse geht in eine Rechnung ein. Alle
// Faelle hier fahren dieselbe Wand — Segmente, Zuschnitt, Bedarf, Spannachsen und die
// kanonischen Stuecklistenmengen muessen ueber ALLE Faelle hinweg wertgleich sein.
{
  const meld=()=>document.getElementById('einbauQuelle').innerHTML;
  const ROLLEN=['rod_std','rod_rest','blech_boden','kupplung','spannplatte','spannmutter',
                'zp_mutter','senkkopf'];
  const leere=(rolle)=>((store.holeProdukte(1).rollen||{})[rolle]||[]).slice()
    .forEach(id=>setzen(rolle,id,false));
  const vorherR=JSON.parse(JSON.stringify(store.holeProdukte(1).rollen||{}));
  const vorherW=WP.RESULT.wandelement;
  for(const r of ROLLEN) leere(r);
  setzeLaenge(2000); document.getElementById('hgt').value='2000';
  document.getElementById('topConn').value='blech';
  document.getElementById('rodUeber').value='10';
  setzen('rod_std','rod-1000',true); setzen('rod_rest','rod-rest-210',true);
  // Der RECHNERISCHE Fingerabdruck der Wand — alles, was sich NICHT aendern darf.
  const fp=()=>{ const w=WP.RESULT.wandelement; return JSON.stringify({
    achsen: w.tension_columns.map(c=>c.x_mm),
    seg: w.tension_columns.map(c=>c.segments.map(g=>[g.z0_mm,g.z1_mm,g.bedarf_mm,
      g.stuecke.map(x=>x.len_mm+':'+x.art).join(',')])),
    bom: BOM.semblaBomItems(w) }); };
  const psGespeichert=()=>store.aktivesWandelement().prestress;
  const felder=()=>{ const ps=WP.RESULT.wandelement.prestress;
    return [('zp_mutter_h_mm' in ps), ('zp_mutter_sw_mm' in ps), ('senkkopf_sw_mm' in ps)]; };

  WP.run();
  const fp0=fp();
  ok('[#97] ohne Auswahl entstehen keine Masse (nichts geraten)',
    WP.zpMutterHoehe===null && WP.zpMutterSw===null && WP.senkkopfSw===null
    && WP.vorgaben().prestress.zp_mutter_h_mm===undefined
    && WP.vorgaben().prestress.zp_mutter_sw_mm===undefined
    && WP.vorgaben().prestress.senkkopf_sw_mm===undefined
    && felder().join()==='false,false,false'
    && psGespeichert().zp_mutter_h_mm===undefined
    && psGespeichert().zp_mutter_sw_mm===undefined
    && psGespeichert().senkkopf_sw_mm===undefined);

  // Akzeptanz 1: gepflegte Masse -> genau diese Katalogwerte im GESPEICHERTEN Wandelement.
  setzen('zp_mutter','zpm-h8-sw17',true); setzen('senkkopf','sk-sw17',true); WP.run();
  ok('[#97] Modul 1 leitet Hoehe und Schluesselweite der Mutter und die SW der Schraube ab',
    WP.zpMutterHoehe===8 && WP.zpMutterSw===17 && WP.senkkopfSw===17
    && WP.vorgaben().prestress.zp_mutter_h_mm===8
    && WP.vorgaben().prestress.zp_mutter_sw_mm===17
    && WP.vorgaben().prestress.senkkopf_sw_mm===17
    && WP.RESULT.wandelement.prestress.zp_mutter_h_mm===8
    && WP.RESULT.wandelement.prestress.zp_mutter_sw_mm===17
    && WP.RESULT.wandelement.prestress.senkkopf_sw_mm===17);
  ok('[#97] der GESPEICHERTE Stand traegt dieselben Masse (kein Zwischenstand)',
    psGespeichert().zp_mutter_h_mm===8 && psGespeichert().zp_mutter_sw_mm===17
    && psGespeichert().senkkopf_sw_mm===17);
  ok('[#97] kein Produktdatum im Wandelement (Ownership)', (()=>{
    const j=JSON.stringify(store.aktivesWandelement());
    return !j.includes('zpm-h8-sw17') && !j.includes('sk-sw17')
      && !j.includes('Einlegeblech') && !j.includes('preis'); })());
  // N1: eine Kopfhoehe der Schraube gibt es nicht — weder Feld noch Wert.
  ok('[#97] keine Kopfhoehe der Schraube: kein Feld und kein Wert', (()=>{
    const ps=store.aktivesWandelement().prestress;
    return !Object.keys(ps).some(k=>/senkkopf/.test(k) && k!=='senkkopf_sw_mm'); })());
  // Akzeptanz 3: die Rechnung ist dabei wertgleich zum Stand ganz ohne die Felder.
  ok('[#97] die Rechnung bleibt dabei bit-genau dieselbe', fp()===fp0);

  // Akzeptanz 2a: gewaehlte Produkte ganz OHNE Mass -> kein Feld, nichts erfunden.
  setzen('zp_mutter','zpm-h8-sw17',false); setzen('zp_mutter','zpm-ohne',true);
  setzen('senkkopf','sk-sw17',false); setzen('senkkopf','sk-ohne',true); WP.run();
  ok('[#97] gewaehlte Teile ohne gepflegtes Mass: kein Feld, kein Ersatzmass',
    WP.zpMutterHoehe===null && WP.zpMutterSw===null && WP.senkkopfSw===null
    && felder().join()==='false,false,false'
    && psGespeichert().zp_mutter_h_mm===undefined
    && psGespeichert().zp_mutter_sw_mm===undefined
    && psGespeichert().senkkopf_sw_mm===undefined && fp()===fp0);

  // Die drei Masse sind UNABHAENGIG: nur die Hoehe der Mutter gepflegt -> genau ein Feld.
  setzen('zp_mutter','zpm-ohne',false); setzen('zp_mutter','zpm-h6',true); WP.run();
  ok('[#97] nur die Hoehe gepflegt: genau dieses eine Feld entsteht',
    WP.zpMutterHoehe===6 && WP.zpMutterSw===null && WP.senkkopfSw===null
    && felder().join()==='true,false,false'
    && psGespeichert().zp_mutter_h_mm===6
    && psGespeichert().zp_mutter_sw_mm===undefined
    && psGespeichert().senkkopf_sw_mm===undefined && fp()===fp0);
  // Und ebenso allein die Schraube — sie haengt an keinem der beiden Muttermasse.
  setzen('zp_mutter','zpm-h6',false); setzen('senkkopf','sk-ohne',false);
  setzen('senkkopf','sk-sw13',true); WP.run();
  ok('[#97] allein die Schraube gepflegt: genau ihr Feld entsteht',
    WP.zpMutterHoehe===null && WP.zpMutterSw===null && WP.senkkopfSw===13
    && felder().join()==='false,false,true'
    && psGespeichert().senkkopf_sw_mm===13 && fp()===fp0);

  // Akzeptanz 2b: widersprechende Masse -> keines wird bevorzugt, keines gemittelt. Beide
  // Muttern sind 8 mm hoch, mehrdeutig ist also ZUERST allein die Schluesselweite.
  setzen('zp_mutter','zpm-h8-sw17',true); setzen('zp_mutter','zpm-h8-sw13',true);
  setzen('senkkopf','sk-sw17',true); WP.run();
  ok('[#97] mehrere Schluesselweiten: keine wird bevorzugt, die eindeutige Hoehe bleibt',
    WP.zpMutterHoehe===8 && WP.zpMutterSw===null && WP.senkkopfSw===null
    && felder().join()==='true,false,false'
    && psGespeichert().zp_mutter_h_mm===8
    && psGespeichert().zp_mutter_sw_mm===undefined
    && psGespeichert().senkkopf_sw_mm===undefined && fp()===fp0);
  // Gegenprobe: auch die HOEHE wird mehrdeutig, sobald sich die Produkte darin unterscheiden.
  setzen('zp_mutter','zpm-h8-sw13',false); setzen('zp_mutter','zpm-h6',true); WP.run();
  ok('[#97] mehrere Einbauhoehen: auch die Hoehe bleibt dann offen',
    WP.zpMutterHoehe===null && felder()[0]===false
    && psGespeichert().zp_mutter_h_mm===undefined && fp()===fp0);

  // Beide Teile melden BEWUSST nichts in `einbauMeldungen()` — dieselbe Begruendung wie bei
  // der Schluesselweite der Kopplungsmutter und der Breite der Spannplatte: reine
  // Zeichenmasse. Kein neuer Meldetext, in keinem der Faelle.
  ok('[#97] die drei Masse erzeugen keinen eigenen Meldetext',
    !/Einlegeblech/.test(meld()) && !/Sechskantschraube/.test(meld()));

  // Akzeptanz 2c: OHNE wirksamen Katalog wird gar nichts abgeleitet.
  setzen('zp_mutter','zpm-h6',false); setzen('senkkopf','sk-sw13',false); WP.run();
  ok('[#97] Ausgangsstand fuer die Katalogprobe ist gesetzt',
    psGespeichert().zp_mutter_h_mm===8 && psGespeichert().zp_mutter_sw_mm===17
    && psGespeichert().senkkopf_sw_mm===17);
  store.loescheKatalog(); WP.run();
  ok('[#97] ohne wirksamen Katalog entsteht kein Feld',
    WP.zpMutterHoehe===null && WP.zpMutterSw===null && WP.senkkopfSw===null
    && felder().join()==='false,false,false'
    && psGespeichert().zp_mutter_h_mm===undefined
    && psGespeichert().zp_mutter_sw_mm===undefined
    && psGespeichert().senkkopf_sw_mm===undefined);
  store.setzeKatalog(KATALOG); WP.run();
  ok('[#97] mit dem Katalog sind alle drei Masse unveraendert wieder da',
    psGespeichert().zp_mutter_h_mm===8 && psGespeichert().zp_mutter_sw_mm===17
    && psGespeichert().senkkopf_sw_mm===17);

  // Ein am WANDELEMENT gespeicherter Wert muss den Rechenweg ueberstehen, der ihn nicht neu
  // ableitet — alle drei reisen durch `psOf()`, Modul 1 bekommt dafuer KEINEN eigenen
  // Erhaltungsmechanismus. Gebraucht wird das ueberall dort, wo eine Neurechnung ohne
  // Produktauswahl laeuft (z. B. der Sammel-Editor des Geschosseditors).
  ok('[#97] ein gespeicherter Stand uebersteht den nicht neu ableitenden Rechenweg', (()=>{
    const w=store.aktivesWandelement();
    const neu=autoAuslegung({ name:w.name, length_mm:w.length_mm, height_mm:w.height_mm,
      openings:[], sides:w.sides||null, prestress:{ ...w.prestress },
      load:{ qk_area:1.0, gammaQ:1.5 } }).wandelement;
    return neu.prestress.zp_mutter_h_mm===8 && neu.prestress.zp_mutter_sw_mm===17
      && neu.prestress.senkkopf_sw_mm===17; })());

  // M5/N2 als Gegenprobe am ECHTEN gespeicherten Stand: dasselbe Wandelement einmal MIT und
  // einmal OHNE die drei Felder gerechnet ist bis auf genau diese Schluessel bit-gleich.
  ok('[#97] Zuschnitt, Segmente, Bedarf und Mengen sind mit und ohne die Felder wertgleich',
    (()=>{
      const w=store.aktivesWandelement();
      const basis={ name:w.name, length_mm:w.length_mm, height_mm:w.height_mm, openings:[],
        sides:w.sides||null, load:{ qk_area:1.0, gammaQ:1.5 } };
      const { zp_mutter_h_mm, zp_mutter_sw_mm, senkkopf_sw_mm, ...ohnePs }=w.prestress;
      const mit=autoAuslegung({ ...basis, prestress:{ ...w.prestress } }).wandelement;
      const ohne=autoAuslegung({ ...basis, prestress:ohnePs }).wandelement;
      const kern=(x)=>JSON.stringify({ achsen:x.tension_columns.map(c=>c.x_mm),
        seg:x.tension_columns.map(c=>c.segments.map(g=>[g.z0_mm,g.z1_mm,g.bedarf_mm,
          g.ueberstand_mm,g.stuecke.map(y=>y.len_mm+':'+y.art).join(',')])),
        bom:BOM.semblaBomItems(x) });
      delete mit.prestress.zp_mutter_h_mm; delete mit.prestress.zp_mutter_sw_mm;
      delete mit.prestress.senkkopf_sw_mm;
      return kern(mit)===kern(ohne) && JSON.stringify(mit)===JSON.stringify(ohne)
        && zp_mutter_h_mm===8 && zp_mutter_sw_mm===17 && senkkopf_sw_mm===17; })());

  // ---- GEZEICHNET wird seit dem Folgepaket zu #97 ----------------------------------------
  // Geprueft wird an der WANDANSICHT, die der echte Modul-1-Pfad oben erzeugt hat. Verglichen
  // wird BYTEWEISE gegen die Bausteine aus sembla-montage.js mit DENSELBEN Massen — Modul 1
  // darf nichts Eigenes rechnen und keine eigene Geometrie fuehren ([D-4]). Am Ende die
  // Gegenprobe: ohne die Felder ist die Ansicht bit-gleich zum Stand vor diesem Paket.
  setzen('zp_mutter','zpm-h6',false); setzen('senkkopf','sk-sw13',false);
  setzen('zp_mutter','zpm-h8-sw17',true); setzen('senkkopf','sk-sw17',true); WP.run();
  {
    const E=MONT.SPANN_EINHEIT.ansicht;
    const svg=()=>document.getElementById('plan').innerHTML;
    // Mutter des Einlegeblechs: das einzige `<rect class="zsp">` je wirksamem Punkt.
    const RE_ZSP=/<rect class="zsp" x="([-\d.]+)" y="([-\d.]+)" width="([-\d.]+)" height="([-\d.]+)"/g;
    const zspMut=t=>[...t.matchAll(RE_ZSP)].map(m=>({x:+m[1],y:+m[2],b:+m[3],h:+m[4]}));
    // Sechskantschraube: Schaft und Kopf sind die beiden Rechtecke in der Mutterfarbe OHNE
    // Klasse, unmittelbar am Fuss. Gesucht wird die Zeichenkette selbst (s. `schrauben()`).
    const schrauben=(sw)=>{
      const wd=WP.RESULT.wandelement, sc=WP.ansichtSc(), hPx=wd.height_mm*sc;
      const X=v=>46+v*sc, Y=v=>46+(hPx-v*sc);
      const kuH=2*((wd.prestress&&wd.prestress.rod_fuss_offset_mm)||0);
      const bdMm=(wd.base_plate&&wd.base_plate.dicke_mm)||null;
      const bth=Math.max(4,(bdMm||10)*sc);
      const t=svg(); let n=0;
      for(const col of wd.tension_columns) for(const g of col.segments){
        const au=g.anker_unten||(g.z0_mm===0?'bodenblech':'spannplatte');
        if(au!=='bodenblech') continue;
        if(!t.includes(MONT.schraubeSvg(X(col.x_mm),Y(g.z0_mm),E,bth,
          {hoehe_mm:kuH,sw_mm:sw,sc}))) return 0;
        n++;
      }
      return n; };
    // Und dasselbe fuer die Einlegemutter — bytegleich mit dem geteilten Baustein.
    const bleche=(h,sw)=>{
      const wd=WP.RESULT.wandelement, sc=WP.ansichtSc(), hPx=wd.height_mm*sc;
      const X=v=>46+v*sc, Y=v=>46+(hPx-v*sc);
      const t=svg(); let n=0;
      for(const zp of wirksameZwischenpunkte(wd)){
        if(!t.includes(MONT.zwischenpunktSvg(X(zp.x_mm),Y(zp.z_mm),
          {klasse:'zsp',strich:1,farbe:MONT.ZWISCHENPUNKT.farbe,e:E,
           mutter_h_mm:h,mutter_sw_mm:sw,sc}))) return 0;
        n++;
      }
      return n; };

    const sc17=WP.ansichtSc(), m17=zspMut(svg());
    ok('[#97] Voraussetzung: die Ansicht zeigt Einlegebleche und Fussschrauben',
      m17.length>0 && m17.length===wirksameZwischenpunkte(WP.RESULT.wandelement).length
      && schrauben(17)>0);
    // Akzeptanz 1: genau 8 mm hoch und 17 mm breit im Ansichtsmasstab.
    ok('[#97] die Mutter des Einlegeblechs ist 8 mm hoch und 17 mm breit im Ansichtsmasstab',
      m17.every(m=>Math.abs(m.h-8*sc17)<1e-9 && Math.abs(m.b-17*sc17)<1e-9));
    ok('[#97] jedes Einlegeblech ist bytegleich das des geteilten Bausteins', bleche(8,17)>0);
    ok('[#97] die Mutter sitzt weiterhin AUF dem Querbalken (Lage unveraendert)', (()=>{
      const wd=WP.RESULT.wandelement, hPx=wd.height_mm*sc17;
      const Y=v=>46+(hPx-v*sc17), pk=wirksameZwischenpunkte(wd);
      // Unterkante der Mutter == Lagen-Oberkante ihres Punktes; sie waechst nach OBEN.
      return m17.every(m=>pk.some(q=>Math.abs((m.y+m.h)-Y(q.z_mm))<1e-9) && m.h>0); })());
    // Akzeptanz 2 (seit 2026-10-07): der KOPF ist 17 mm breit und 7 mm hoch (DIN 933 M10);
    // der Schaft bleibt ohne gepflegtes Gewinde Symbolmass (das Produkt hier hat keins).
    ok('[#97] der Schraubenkopf ist 17 mm breit und 7 mm hoch, der Schaft ohne Gewinde Symbolmass',
      (()=>{ const sr=MONT.schraubeSvg(0,0,E,4,{sw_mm:17,sc:sc17});
        const b=[...sr.matchAll(/width="([-\d.]+)"/g)].map(m=>+m[1]);
        const h=[...sr.matchAll(/height="([-\d.]+)"/g)].map(m=>+m[1]);
        return svg().includes('width="'+(17*sc17)+'"')
          && Math.abs(b[1]-17*sc17)<1e-9
          && Math.abs(b[0]-MONT.SPANN_MM.schaft_d*E)<1e-9
          && Math.abs(h[1]-7*sc17)<1e-9; })());

    // Zweites Produkt: dieselbe Einbauhoehe, kleinere Schluesselweite — die Achsen wirken
    // getrennt, und die Ansicht zeigt genau das.
    setzen('zp_mutter','zpm-h8-sw17',false); setzen('zp_mutter','zpm-h8-sw13',true);
    setzen('senkkopf','sk-sw17',false); setzen('senkkopf','sk-sw13',true); WP.run();
    const m13=zspMut(svg());
    ok('[#97] ein anderes Produkt ergibt eine sichtbar schmalere Mutter, gleiche Hoehe',
      m13.length===m17.length
      && m13.every(m=>Math.abs(m.h-8*WP.ansichtSc())<1e-9
        && Math.abs(m.b-13*WP.ansichtSc())<1e-9)
      && m13[0].b<m17[0].b && Math.abs(m13[0].h-m17[0].h)<1e-9);
    ok('[#97] auch mit 8/13 mm ist alles bytegleich der geteilten Funktion',
      bleche(8,13)>0 && schrauben(13)>0);
    // N2: keine Untergrenze — das kleine Bauteil bleibt klein.
    ok('[#97] keine Untergrenze: die realen Masse sind kleiner als das Symbolmass',
      m13[0].h<MONT.SPANN_MM.mutter_h*E && m13[0].b<MONT.SPANN_MM.d*E);

    // Akzeptanz 3 / M4: GEGENPROBE ohne die Felder — die Ansicht faellt zeichenweise auf den
    // Stand vor diesem Paket zurueck, und nur die drei Bauteile aendern sich.
    const mit=svg();
    setzen('zp_mutter','zpm-h8-sw13',false); setzen('senkkopf','sk-sw13',false); WP.run();
    const ohne=svg();
    ok('[#97] ohne die Felder bleibt die Ansicht beim festen Symbolmass', (()=>{
      const m=zspMut(ohne);
      return m.length===m17.length
        && m.every(q=>Math.abs(q.h-MONT.SPANN_MM.mutter_h*E)<1e-9
          && Math.abs(q.b-MONT.SPANN_MM.d*E)<1e-9)
        && ohne!==mit && bleche(undefined,undefined)>0 && schrauben(undefined)>0; })());
    ok('[#97] Steine, Stangen, Bleche und Bemassung bleiben dabei bytegleich', (()=>{
      // Weggenommen werden genau die drei betroffenen Bauteile: die Mutter des Einlegeblechs
      // und die zwei Rechtecke der Schraube. Die Schraubenrechtecke tragen keine Klasse und
      // werden deshalb ueber ihre Zeichenkette aus dem geteilten Baustein entfernt.
      const wd=WP.RESULT.wandelement, sc=WP.ansichtSc(), hPx=wd.height_mm*sc;
      const X=v=>46+v*sc, Y=v=>46+(hPx-v*sc);
      const kuH=2*((wd.prestress&&wd.prestress.rod_fuss_offset_mm)||0);
      const bth=Math.max(4,((wd.base_plate&&wd.base_plate.dicke_mm)||10)*sc);
      const strip=(t,sw)=>{
        let out=t.replace(/<rect class="zsp"[^>]*\/>/g,'');
        for(const col of wd.tension_columns) for(const g of col.segments){
          const au=g.anker_unten||(g.z0_mm===0?'bodenblech':'spannplatte');
          if(au!=='bodenblech') continue;
          out=out.split(MONT.schraubeSvg(X(col.x_mm),Y(g.z0_mm),E,bth,
            {hoehe_mm:kuH,sw_mm:sw,sc})).join('');
        }
        return out; };
      const a=strip(mit,13), b=strip(ohne,undefined);
      return a===b && a.length>0 && !a.includes('class="zsp" x'); })());
    ok('[#97] und die Rechnung ist in beiden Faellen unveraendert', fp()===fp0);
  }

  // ---- 2026-10-07: SCHAFTDURCHMESSER aus dem Gewinde ([D-4]) ---------------------------
  // Echter Planerweg: Produkt mit `gewinde: M10` waehlen -> `vorgaben()` leitet
  // `senkkopf_d_mm` = 10 ab -> gespeichert -> die Ansicht zeichnet den Schaft 10 mm breit, den
  // Kopf 17 mm breit und 7 mm hoch. Die Rechnung bleibt unberuehrt.
  setzen('senkkopf','sk-m10',true); WP.run();
  ok('[2026-10-07] Modul 1 leitet den Schaftdurchmesser aus dem Gewinde ab (M10 -> 10 mm)',
    WP.senkkopfD===10 && WP.senkkopfSw===17
    && WP.vorgaben().prestress.senkkopf_d_mm===10
    && WP.RESULT.wandelement.prestress.senkkopf_d_mm===10
    && psGespeichert().senkkopf_d_mm===10 && psGespeichert().senkkopf_sw_mm===17
    && fp()===fp0);
  ok('[2026-10-07] die Ansicht zeichnet die Schraube masstaeblich: Schaft 10, Kopf 17 x 7 mm',
    (()=>{
      const E=MONT.SPANN_EINHEIT.ansicht, t=document.getElementById('plan').innerHTML;
      const wd=WP.RESULT.wandelement, sc=WP.ansichtSc(), hPx=wd.height_mm*sc;
      const X=v=>46+v*sc, Y=v=>46+(hPx-v*sc);
      const kuH=2*((wd.prestress&&wd.prestress.rod_fuss_offset_mm)||0);
      const bth=Math.max(4,((wd.base_plate&&wd.base_plate.dicke_mm)||10)*sc);
      let n=0;
      for(const col of wd.tension_columns) for(const g of col.segments){
        const au=g.anker_unten||(g.z0_mm===0?'bodenblech':'spannplatte');
        if(au!=='bodenblech') continue;
        const sr=MONT.schraubeSvg(X(col.x_mm),Y(g.z0_mm),E,bth,{hoehe_mm:kuH,sw_mm:17,d_mm:10,sc});
        if(!t.includes(sr)) return false;
        const b=[...sr.matchAll(/width="([-\d.]+)"/g)].map(m=>+m[1]);
        const h=[...sr.matchAll(/height="([-\d.]+)"/g)].map(m=>+m[1]);
        if(Math.abs(b[0]-10*sc)>1e-9 || Math.abs(b[1]-17*sc)>1e-9 || Math.abs(h[1]-7*sc)>1e-9)
          return false;
        n++;
      }
      return n>0; })());
  setzen('senkkopf','sk-m10',false); WP.run();
  ok('[2026-10-07] ohne Gewinde entsteht kein Schaftdurchmesser (nichts geraten)',
    WP.senkkopfD===null && psGespeichert().senkkopf_d_mm===undefined && fp()===fp0);

  // Ausgangszustand wiederherstellen.
  for(const r of ROLLEN){ leere(r); (vorherR[r]||[]).forEach(id=>setzen(r,id,true)); }
  document.getElementById('topConn').value='spannplatte';
  WP.applyWand(vorherW);
}

// ---- Einlegeblech masstaeblich ([A-14], Katalogfassung v5) ------------------------------
// Echter Modul-1-Pfad: Produkt der Rolle „Einlegeblech" waehlen -> `vorgaben()` leitet
// `einlegeblech_b_mm` aus `breite_mm` ab -> die Engine reicht es durch -> GESPEICHERT und in
// der Wandansicht als Balkenbreite `breite_mm * sc` gezeichnet (geteilter Baustein, [D-4]).
// Ohne eindeutiges Mass entsteht kein Feld, und die Ansicht bleibt beim Symbolmass.
{
  const svg=()=>document.getElementById('plan').innerHTML;
  const E=MONT.SPANN_EINHEIT.ansicht;
  const vorherEb=((store.holeProdukte(1).rollen||{}).einlegeblech||[]).slice();
  const vorherW=WP.RESULT.wandelement;
  vorherEb.forEach(id=>setzen('einlegeblech',id,false));
  document.getElementById('hgt').value='2000'; setzeLaenge(2000); WP.run();
  const psG=()=>store.aktivesWandelement().prestress;
  const balken=()=>[...svg().matchAll(/<polyline class="zsp" points="([^"]+)"/g)].map(m=>{
    const p=m[1].split(' ').map(q=>q.split(',').map(Number)); return p[2][0]-p[1][0]; });
  const fpEb=()=>{ const w=WP.RESULT.wandelement; return JSON.stringify({
    achsen:w.tension_columns.map(c=>c.x_mm), bom:BOM.semblaBomItems(w),
    seg:w.tension_columns.map(c=>c.segments.map(g=>[g.z0_mm,g.z1_mm,g.bedarf_mm])) }); };
  const fp0=fpEb(), ohne=svg();
  ok('Einlegeblech: ohne Auswahl kein Feld, Balken im Symbolmass',
    WP.einlegeblechBreite===null && WP.vorgaben().prestress.einlegeblech_b_mm===undefined
    && psG().einlegeblech_b_mm===undefined && balken().length>0
    && balken().every(b=>Math.abs(b-MONT.SPANN_MM.blech_b*E)<1e-9));
  setzen('einlegeblech','eb-b30',true); WP.run();
  const sc=WP.ansichtSc();
  ok('Einlegeblech: Modul 1 leitet 30 mm aus breite_mm ab und speichert sie',
    WP.einlegeblechBreite===30 && WP.vorgaben().prestress.einlegeblech_b_mm===30
    && WP.RESULT.wandelement.prestress.einlegeblech_b_mm===30 && psG().einlegeblech_b_mm===30);
  ok('Einlegeblech: die Wandansicht zeichnet den Balken 30 mm breit (× sc, keine Untergrenze)',
    balken().length>0 && balken().every(b=>Math.abs(b-30*sc)<1e-9));
  ok('Einlegeblech: gezeichnet ueber den geteilten Baustein (bytegleich)', (()=>{
    const wd=WP.RESULT.wandelement, hPx=wd.height_mm*sc;
    const X=v=>46+v*sc, Y=v=>46+(hPx-v*sc);
    const mh=(wd.prestress.zp_mutter_h_mm)||0, ms=(wd.prestress.zp_mutter_sw_mm)||0;
    return wirksameZwischenpunkte(wd).every(zp=>svg().includes(MONT.zwischenpunktSvg(
      X(zp.x_mm),Y(zp.z_mm),{klasse:'zsp',strich:1,farbe:MONT.ZWISCHENPUNKT.farbe,e:E,
      breite_mm:30,mutter_h_mm:mh,mutter_sw_mm:ms,sc}))); })());
  ok('Einlegeblech: die Rechnung bleibt unveraendert (reines Ausweisungsmass)', fpEb()===fp0);
  ok('Einlegeblech: ausser den Einlegeblechen bleibt die Ansicht bytegleich',
    svg().replace(/<polyline class="zsp"[^>]*\/>/g,'')===ohne.replace(/<polyline class="zsp"[^>]*\/>/g,''));
  setzen('einlegeblech','eb-b40',true); WP.run();
  ok('Einlegeblech: zwei verschiedene Breiten -> mehrdeutig, kein Feld, Symbolmass',
    WP.einlegeblechBreite===null && psG().einlegeblech_b_mm===undefined
    && balken().every(b=>Math.abs(b-MONT.SPANN_MM.blech_b*E)<1e-9));
  setzen('einlegeblech','eb-b30',false); setzen('einlegeblech','eb-b40',false);
  vorherEb.forEach(id=>setzen('einlegeblech',id,true));
  WP.applyWand(vorherW);
}

// ---- [P-18] Vorbelegung aus der Katalog-Standardauswahl ---------------------
// Produkte ohne `rollen` haben oben nie etwas vorbelegt (das erste „Ausgangslage: keine
// Produktauswahl" belegt das). Traegt der Katalog die Angabe, uebernimmt Modul 1 sie beim
// Rendern fuer die noch LEEREN Rollen — sichtbar gemeldet und weiter frei umwaehlbar.
{
  const KAT_VB={ ...KATALOG, produkte: KATALOG.produkte.map(p =>
    p.id==='stein-i3' ? { ...p, rollen:['i3'] } : (p.id==='dicht-stk' ? { ...p, rollen:['dicht_stk'] } : p)) };
  const idVb=store.speichere('Vorbeleg', buildWall('Vorbeleg',2000,2600,[]));
  store.setzeKatalog(KAT_VB); store.setzeAktiv(idVb);
  store.setzeProduktrolle('rod_std',['rod-1100']);        // bewusste Wahl -> unantastbar
  WP.renderProdukte();
  ok('[P-18] leere Rollen werden aus dem Katalog vorbelegt',
    store.holeProdukte(1,idVb).rollen.i3.join()==='stein-i3'
    && store.holeProdukte(1,idVb).rollen.dicht_stk.join()==='dicht-stk');
  // #69: der frühere Meldetext „… vorbelegt“ ist entfallen — sichtbar ist die Vorbelegung
  // nach [P-18] allein als ganz normale, angehakte und umwaehlbare Auswahl (naechste Pruefung).
  ok('[P-18] kein Vorbelegungs-Meldetext mehr (prodInfo bleibt leer, #69)',
    document.getElementById('prodInfo').innerHTML==='');
  ok('[P-18] Vorbelegung erscheint als normale, angehakte Auswahl',
    /data-prolle="i3" data-pid="stein-i3" checked/.test(prodHtml()));
  ok('[P-18] bestehende Wahl bleibt unangetastet',
    store.holeProdukte(1,idVb).rollen.rod_std.join()==='rod-1100');
  ok('[P-18] bewusst leergeraeumte Rolle bleibt leer (kein Wiedervorbelegen)', (()=>{
    setzen('i3','stein-i3',false); WP.renderProdukte();
    return store.holeProdukte(1,idVb).rollen.i3.length===0; })());
  ok('[P-18] keine Auswahl fuer Rollen ohne Standardprodukt (nichts geraten)',
    store.holeProdukte(1,idVb).rollen.blech_boden===undefined);
  // [P-18]/[Z-1]: Eine maßwirksame Vorbelegung (Standardlaengen/Reststueck) MUSS das
  // Wandelement neu rechnen — sonst stuende im gespeicherten JSON weiter die alte Zerlegung
  // und Modul 5/7 und der Export zeigten sie ebenfalls (Reststueck fehlt im Bild).
  ok('[P-18] maßwirksame Vorbelegung rechnet das Wandelement neu ([Z-1])', (()=>{
    const idM=store.speichere('Vorbeleg-Mass', buildWall('Vorbeleg-Mass',2000,2600,[]));
    const katM={ ...KATALOG, produkte:KATALOG.produkte.map(p =>
      p.id==='rod-1000' ? { ...p, rollen:['rod_std'] } : p)
      .concat([{ id:'rod-rest-100', kategorie:'gewindestange', bezeichnung:'Reststueck 100',
                 einheit:'Stk', preis:0.9, gewinde:'M10', laenge_mm:100, rollen:['rod_rest'] }]) };
    store.setzeKatalog(katM); store.setzeAktiv(idM);
    globalThis.window.__wpInit();                       // frischer Seitenaufruf
    const w=store.aktivesWandelement();
    const stuecke=w.tension_columns.flatMap(c=>c.segments).flatMap(g=>g.stuecke||[]);
    return JSON.stringify(w.prestress.rod_lengths_mm)==='[1000]'
      && w.prestress.rod_rest_mm===100
      && stuecke.some(s=>s.art==='rest');               // Slicing steht im gespeicherten JSON
  })());
  // Dieser echte Stand enthaelt ein Reststueck ([Z-6]) — die Legende muss es jetzt nennen,
  // und die Gleichheit gilt weiterhin fuer alle drei Arten.
  ok('[#63] Legende folgt dem echten Stand (Reststueck genannt)',
    legendeStimmt() && zleg().includes(MONT.STUECK_LABEL.rest));
  // Gegenrichtung am echten Pfad: eine einlagige Wand mit 1000-mm-Standardlaenge und 100-mm-
  // Reststueck kommt ohne EINE Standardlaenge aus (Rest + Sonderzuschnitt). Dann darf auch
  // „Standardlaenge“ nicht in der Legende stehen — genau das war vorher fest eingetragen.
  ok('[#63] Stand ohne Standardstueck nennt keine Standardlaenge', (()=>{
    document.getElementById('hgt').value='200'; WP.run();
    const alle=WP.RESULT.wandelement.tension_columns.flatMap(c=>c.segments).flatMap(g=>g.stuecke||[]);
    const treffer = alle.length>0 && !alle.some(p=>p.art==='standard')
      && legendeStimmt() && !zleg().includes(MONT.STUECK_LABEL.standard)
      && !zleg().includes(MONT.STUECK_FARBE.standard);
    document.getElementById('hgt').value='2600'; WP.run();
    return treffer; })());
  store.setzeKatalog(KATALOG); store.setzeAktiv(idA); WP.renderProdukte();
}

// ---- [A-6]/#71 Abdichtung je Wand: echte Oberflaeche, echter Speicherpfad ----------------
// Gewaehlt wird ueber das reale Auswahlfeld (change-Ereignis wie im Browser); geschrieben wird
// ueber den regulaeren Auto-Speicher-Pfad. Geprueft werden Standard, beide Zustaende, das
// Ueberleben des kompletten Neuaufbaus durch buildWall() und der Fortbestand ueber einen Reload.
{
  const idAb=store.speichere('Abdichtung', buildWall('Abdichtung',2000,2600,[]));
  store.setzeAktiv(idAb);
  globalThis.window.__wpInit();                        // frischer Seitenaufruf
  const feld=document.getElementById('abdichtung');
  ok('[A-6] Wand ohne Feld: Oberflaeche zeigt den Standard „nicht abgedichtet“',
    feld.value==='nicht_abgedichtet');
  // Das blosse LADEN schreibt nichts zurueck: der gespeicherte Altbestand bleibt ohne Feld und
  // gilt beim Lesen als „nicht abgedichtet“. Geschrieben wird erst durch eine echte Bedienung.
  ok('[A-6] Laden normalisiert nur, es schreibt den Standard nicht zurueck',
    !('abdichtung' in store.aktivesWandelement()));
  document.getElementById('hgt').value='2400'; document.getElementById('hgt').dispatch('input');
  ok('[A-6] erste echte Bedienung schreibt den Standard ans Wandelement',
    store.aktivesWandelement().abdichtung==='nicht_abgedichtet');
  document.getElementById('hgt').value='2600'; document.getElementById('hgt').dispatch('input');
  feld.value='einschiebling_8'; feld.dispatch('change');   // echter Bedienweg
  ok('[A-6] Wahl „8 mm“ steht am gespeicherten Wandelement',
    store.aktivesWandelement().abdichtung==='einschiebling_8');
  ok('[A-6] Wahl ueberlebt den Neuaufbau durch buildWall()', (()=>{
    WP.run(); return WP.RESULT.wandelement.abdichtung==='einschiebling_8'
      && store.aktivesWandelement().abdichtung==='einschiebling_8'; })());
  ok('[A-6] Auswahl aendert weder Geometrie noch Vorspannung', (()=>{
    const w=store.aktivesWandelement();
    feld.value='nicht_abgedichtet'; feld.dispatch('change');
    const n=store.aktivesWandelement();
    const bar=x=>JSON.stringify({c:x.courses,t:x.tension_columns,b:x.bom,p:x.prestress});
    return bar(w)===bar(n); })());
  feld.value='einschiebling_8'; feld.dispatch('change');
  globalThis.window.__wpInit();                        // Reload: alles frisch aus dem Storage
  ok('[A-6] Reload: Auswahl bleibt erhalten und steht im Auswahlfeld',
    store.aktivesWandelement().abdichtung==='einschiebling_8'
    && document.getElementById('abdichtung').value==='einschiebling_8');
  // Wandbezogen: eine zweite Wand erbt nichts von der ersten.
  const idAb2=store.speichere('Abdichtung 2', buildWall('Abdichtung 2',2000,2600,[]));
  store.setzeAktiv(idAb2); globalThis.window.__wpInit();
  ok('[A-6] zweite Wand erbt die Auswahl nicht (Merkmal ist wandbezogen)',
    document.getElementById('abdichtung').value==='nicht_abgedichtet'
    && store.holeElement(idAb).wandelement.abdichtung==='einschiebling_8');
  store.setzeAktiv(idA); globalThis.window.__wpInit();
}

// ---- T10 (Felix 13.12.2026): Stossfugendichtung je Wand als Variante, Winkel Seitenanschluss --
{
  const idT=store.speichere('T10', buildWall('T10',2000,2600,[]));
  store.setzeAktiv(idT); globalThis.window.__wpInit();
  const feld=document.getElementById('abdichtung');
  feld.value='vlies'; feld.dispatch('change');
  ok('[A-6]/T10 Variante „Vlies-Einschiebling“ steht am Wandelement und ueberlebt den Neuaufbau',
    (()=>{ WP.run(); return store.aktivesWandelement().abdichtung==='vlies' && WP.RESULT.wandelement.abdichtung==='vlies'; })());
  ok('[A-6]/T10 Hinweis nennt die Zeile der gewaehlten Variante',
    /Stoßfugenabdichtung Vlies-Einschiebling/.test(document.getElementById('abdichtHinweis').textContent));
  feld.value='einschiebling_8'; feld.dispatch('change');
  ok('[A-6]/T10 Variante „8 mm“ steht am Wandelement',
    store.aktivesWandelement().abdichtung==='einschiebling_8');
  // Altwert „abgedichtet“ (ohne Variante): gilt seit 21.12.2026 als 8 mm; das Laden schreibt nichts um.
  { const el=store.holeElement(idT); el.wandelement.abdichtung='abgedichtet';
    store.speichere('T10', el.wandelement, idT); }
  globalThis.window.__wpInit();
  ok('[A-6]/T10 Altwert „abgedichtet“: Auswahlfeld zeigt 8 mm, Hinweis nennt „Stoßfugenabdichtung Einschiebling 8 mm“, nichts umgeschrieben',
    document.getElementById('abdichtung').value==='einschiebling_8'
    && /Stoßfugenabdichtung Einschiebling 8 mm/.test(document.getElementById('abdichtHinweis').textContent)
    && !document.querySelector?.('#abdichtung option[value="abgedichtet"]')
    && store.aktivesWandelement().abdichtung==='abgedichtet');
  feld.value='nicht_abgedichtet'; feld.dispatch('change');
  // Winkel Seitenanschluss: Brandschutzfuge links ⇒ zwei L-Symbole in der Wandansicht + Hinweis
  const fl=document.getElementById('fugeLinks'); fl.value='brandschutz'; fl.dispatch('change');
  const plan=document.getElementById('plan').innerHTML;
  ok('[A-35]/[D-12] Brandschutzfuge links: zwei Winkel Seitenanschluss in der Wandansicht',
    (plan.match(/<polyline class="sa" data-seite="links"/g)||[]).length===2);
  ok('[A-35] Fugenhinweis nennt die Winkel', /Winkel Seitenanschluss: 2 Stück/.test(document.getElementById('fugeHinweis').textContent));
  fl.value='keine'; fl.dispatch('change');
  ok('[A-35] ohne Brandschutzfuge kein Winkel', !/class="sa"/.test(document.getElementById('plan').innerHTML));
  // Jeder __wpInit bindet im Test-DOM die Klick-Handler erneut: gerade Anzahl halten, sonst
  // kippen spaetere Umschalter (Ansicht, Durchbruch-Modus) — wie im [D-11]-Block.
  globalThis.window.__wpInit();
  store.setzeAktiv(idA); globalThis.window.__wpInit();
}

// ---- #79 Brandschutzklassifikation F0/F30: echte Oberflaeche, echter Speicherpfad --------
// Reine PLANUNGSKENNZEICHNUNG — aus ihr wird nichts abgeleitet. Gewaehlt wird ueber das reale
// Auswahlfeld (change wie im Browser), geschrieben ueber den regulaeren Auto-Speicher-Pfad.
// Geprueft werden Standard F0, die Wahl F30, das Ueberleben des kompletten Neuaufbaus durch
// buildWall(), die Unveraendertheit aller uebrigen Wandelementwerte und der Reload.
{
  const idBk=store.speichere('Brandklasse', buildWall('Brandklasse',2000,2600,[]));
  store.setzeAktiv(idBk);
  globalThis.window.__wpInit();                        // frischer Seitenaufruf
  const feld=document.getElementById('brandklasse');
  ok('[#79] Auswahlfeld F0/F30 ist in Modul 1 vorhanden',
    /id="brandklasse"/.test(html) && /value="F0"/.test(html) && /value="F30"/.test(html));
  ok('[#79] Wand ohne Feld: Oberflaeche zeigt den Standard F0', feld.value==='F0');
  // Das blosse LADEN schreibt nichts zurueck: der Altbestand bleibt ohne Feld und gilt beim
  // Lesen als F0 — normalisiert, nicht migriert (kein SCHEMA_VERSION-Sprung).
  ok('[#79] Laden normalisiert nur, es schreibt den Standard nicht zurueck',
    !('brandklasse' in store.aktivesWandelement()));
  ok('[#79] Altbestand ohne Feld wird als F0 gelesen, nie als F30',
    store.normBrandklasse(store.aktivesWandelement().brandklasse)==='F0');
  document.getElementById('hgt').value='2400'; document.getElementById('hgt').dispatch('input');
  ok('[#79] erste echte Bedienung schreibt den Standard ans Wandelement',
    store.aktivesWandelement().brandklasse==='F0');
  document.getElementById('hgt').value='2600'; document.getElementById('hgt').dispatch('input');
  // Alle uebrigen Wandelementwerte VOR der Umstellung merken (Akzeptanztest 2).
  const vorher=store.aktivesWandelement();
  const bar=x=>JSON.stringify({c:x.courses,t:x.tension_columns,b:x.bom,p:x.prestress,
    l:x.length_mm,h:x.height_mm,v:x.verification,val:x.validation});
  const vorherBar=bar(vorher);
  feld.value='F30'; feld.dispatch('change');           // echter Bedienweg
  ok('[#79] Wahl F30 steht am gespeicherten Wandelement',
    store.aktivesWandelement().brandklasse==='F30');
  ok('[#79] Neuberechnung fuehrt die Klassifikation unveraendert mit', (()=>{
    WP.run(); return WP.RESULT.wandelement.brandklasse==='F30'
      && store.aktivesWandelement().brandklasse==='F30'; })());
  ok('[#79] uebrige Wandelementwerte bleiben unveraendert (kein Nachweis, keine Menge)',
    bar(store.aktivesWandelement())===vorherBar);
  // Akzeptanztest 3: eine bestehende F30 wird ohne Auswahlaenderung nie zu F0 — weder beim
  // Laden noch bei einer anderen Bedienung noch bei einer weiteren Neuberechnung.
  globalThis.window.__wpInit();                        // Reload: alles frisch aus dem Storage
  ok('[#79] Reload: Auswahl bleibt erhalten und steht im Auswahlfeld',
    store.aktivesWandelement().brandklasse==='F30'
    && document.getElementById('brandklasse').value==='F30');
  ok('[#79] fremde Bedienung ueberschreibt eine bestehende F30 nicht', (()=>{
    document.getElementById('hgt').value='2400'; document.getElementById('hgt').dispatch('input');
    const a=store.aktivesWandelement().brandklasse==='F30';
    document.getElementById('hgt').value='2600'; document.getElementById('hgt').dispatch('input');
    WP.run();
    return a && store.aktivesWandelement().brandklasse==='F30'; })());
  // Wandbezogen: eine zweite Wand erbt nichts von der ersten (keine Vererbung).
  const idBk2=store.speichere('Brandklasse 2', buildWall('Brandklasse 2',2000,2600,[]));
  store.setzeAktiv(idBk2); globalThis.window.__wpInit();
  ok('[#79] zweite Wand erbt die Klassifikation nicht (Merkmal ist wandbezogen)',
    document.getElementById('brandklasse').value==='F0'
    && store.holeElement(idBk).wandelement.brandklasse==='F30');
  // Aus der Kennzeichnung wird nichts abgeleitet: sie erreicht den Core nie und steht in
  // keinem `eingaben`-Abschnitt ([P-13] bleibt unberuehrt).
  ok('[#79] die Klassifikation steht in keinem eingaben-Abschnitt',
    !JSON.stringify(store.holeEingaben(idBk)).includes('brandklasse')
    && !JSON.stringify(store.holeEingaben(idBk)).includes('F30'));
  store.setzeAktiv(idA); globalThis.window.__wpInit();
}

// ---- Anschlussfugen je Wandende (Planungsangabe, Felix Bauroth) -------------------------
{
  const idF=store.speichere('Fuge', buildWall('Fuge',2000,2600,[]));
  store.setzeAktiv(idF); globalThis.window.__wpInit();
  const fl=document.getElementById('fugeLinks'), fr=document.getElementById('fugeRechts');
  ok('Anschlussfugen: Auswahl links/rechts mit keine/stoss/brandschutz vorhanden',
    /id="fugeLinks"/.test(html) && /id="fugeRechts"/.test(html)
    && /value="stoss">Stoßfuge 7,5 mm/.test(html) && /value="brandschutz">Brandschutzfuge 15 mm/.test(html));
  ok('Anschlussfugen: Wand ohne Feld zeigt „keine“ an beiden Enden', fl.value==='keine' && fr.value==='keine');
  document.getElementById('hgt').value='2400'; document.getElementById('hgt').dispatch('input');
  ok('Anschlussfugen: ohne Fuge wird kein Feld geschrieben',
    !('anschlussfugen' in store.aktivesWandelement()));
  document.getElementById('hgt').value='2600'; document.getElementById('hgt').dispatch('input');
  const bar=x=>JSON.stringify({c:x.courses,t:x.tension_columns,b:x.bom,l:x.length_mm,h:x.height_mm});
  const vorher=bar(store.aktivesWandelement());
  fl.value='stoss'; fl.dispatch('change');
  fr.value='brandschutz'; fr.dispatch('change');
  ok('Anschlussfugen: Wahl steht am gespeicherten Wandelement',
    JSON.stringify(store.aktivesWandelement().anschlussfugen)==='{"links":"stoss","rechts":"brandschutz"}');
  ok('Anschlussfugen: Länge, Lagen, Achsen und Stückliste unverändert',
    bar(store.aktivesWandelement())===vorher);
  ok('Anschlussfugen: nicht in eingaben',
    !JSON.stringify(store.holeEingaben(idF)).includes('anschlussfugen'));
  // F30-Hinweis: linkes Ende ohne Brandschutzfuge.
  const bk=document.getElementById('brandklasse'); bk.value='F30'; bk.dispatch('change');
  ok('Anschlussfugen: Hinweis bei F30 und Ende ohne Brandschutzfuge',
    /F30: linkes Wandende ohne Brandschutzfuge/.test(document.getElementById('fugeHinweis').textContent));
  fl.value='brandschutz'; fl.dispatch('change');
  ok('Anschlussfugen: kein F30-Hinweis, wenn beide Enden Brandschutzfuge haben',
    !/⚠/.test(document.getElementById('fugeHinweis').textContent));
  ok('Anschlussfugen: keine Automatik — die Brandklasse setzt keine Fuge',
    store.aktivesWandelement().anschlussfugen.links==='brandschutz');
  globalThis.window.__wpInit();
  ok('Anschlussfugen: Reload zeigt die gespeicherte Wahl',
    document.getElementById('fugeLinks').value==='brandschutz'
    && document.getElementById('fugeRechts').value==='brandschutz');
  // Verzahntes Ende: Auswahl gesperrt, Hinweis, F30-Hinweis entfällt dort.
  fl.value='keine'; fl.dispatch('change');
  WP.interlocks.push({ g0:0, breite:1, start_parity:1 }); WP.renderInterlocks(); WP.run();
  ok('Anschlussfugen: verzahntes linkes Ende ist gesperrt und benannt',
    document.getElementById('fugeLinks').disabled===true
    && document.getElementById('fugeRechts').disabled===false
    && /Links: verzahnt/.test(document.getElementById('fugeHinweis').textContent)
    && !/⚠/.test(document.getElementById('fugeHinweis').textContent));
  ok('Anschlussfugen: verzahntes Ende zeigt „keine (Verzahnung)“, das andere „keine (Standard)“',
    document.getElementById('fugeLinksKeine').textContent==='keine (Verzahnung)'
    && document.getElementById('fugeRechtsKeine').textContent==='keine (Standard)');
  WP.interlocks.length=0; WP.renderInterlocks(); WP.run();
  ok('Anschlussfugen: ohne Verzahnung wieder „keine (Standard)“',
    document.getElementById('fugeLinksKeine').textContent==='keine (Standard)');
  fl.value='keine'; fl.dispatch('change'); fr.value='keine'; fr.dispatch('change');
  ok('Anschlussfugen: zurück auf „keine“ entfernt das Feld',
    !('anschlussfugen' in store.aktivesWandelement()));
  // Die DOM-Attrappe haengt bei jedem __wpInit() die Klick-Behandler erneut an; eine gerade
  // Zahl von Neuladungen haelt die spaeteren Umschalttests (#144, durchTool) unveraendert.
  globalThis.window.__wpInit();
  store.setzeAktiv(idA); globalThis.window.__wpInit();
}

// ---- [D-11] Anschließendes Bauteil je Wandende (Felix Bauroth 06.12.2026) -----------------
{
  const idB=store.speichere('Bauteil', buildWall('Bauteil',2000,2600,[]));
  store.setzeAktiv(idB); globalThis.window.__wpInit();
  const $$=id=>document.getElementById(id);
  const bl=$$('bauteilLinks'), br=$$('bauteilRechts'), fl=$$('fugeLinks'), fr=$$('fugeRechts');
  const svg=()=>$$('plan').innerHTML;
  ok('[D-11] Auswahl je Ende: nicht angegeben / Rohbau / Tür / SEMBLA-Wand / freies Wandende',
    /id="bauteilLinks"/.test(html) && /id="bauteilRechts"/.test(html)
    && /value="rohbau">Rohbau/.test(html) && /value="tuer">Tür/.test(html)
    && /value="sembla">SEMBLA-Wand/.test(html) && /value="frei">freies Wandende/.test(html));
  ok('[D-11] Altbestand ohne Feld: nicht angegeben, kein Feld, keine Beschriftung',
    bl.value==='' && br.value==='' && !('anschlussbauteile' in store.aktivesWandelement())
    && !/class="wandenden"/.test(svg()));
  const bar=x=>JSON.stringify({c:x.courses,t:x.tension_columns,b:x.bom,l:x.length_mm,h:x.height_mm});
  const vorher=bar(store.aktivesWandelement());
  fl.value='stoss'; fl.dispatch('change');
  bl.value='rohbau'; bl.dispatch('change');
  br.value='tuer'; br.dispatch('change');
  ok('[D-11] Wahl steht am gespeicherten Wandelement, nicht in eingaben',
    JSON.stringify(store.aktivesWandelement().anschlussbauteile)==='{"links":"rohbau","rechts":"tuer"}'
    && !JSON.stringify(store.holeEingaben(idB)).includes('anschlussbauteile'));
  ok('[D-11] Länge, Lagen, Achsen und Stückliste unverändert', bar(store.aktivesWandelement())===vorher);
  ok('[D-11] Beschriftung neben den Wandenden: „Fuge 7,5 mm · Rohbau“ / K5: Tür ohne Fuge = „Tür“',
    /<text class="wandende" data-seite="links"[^>]*>Fuge 7,5 mm · Rohbau<\/text>/.test(svg())
    && /<text class="wandende" data-seite="rechts"[^>]*>Tür<\/text>/.test(svg())
    && /class="fuge" data-fuge="stoss"/.test(svg()));
  ok('[D-11] Hinweis nennt beide Enden', /Links: Fuge 7,5 mm · Rohbau/.test($$('fugeHinweis').textContent)
    && /Rechts: Tür\./.test($$('fugeHinweis').textContent) && !/freies Wandende/.test($$('fugeHinweis').textContent)
    && !/ohne Fuge ·/.test($$('fugeHinweis').textContent+svg()));
  // freies Wandende -> keine Fuge, Fugenauswahl gesperrt
  fr.value='brandschutz'; fr.dispatch('change');
  br.value='frei'; br.dispatch('change');
  ok('[D-11] freies Wandende: Fuge „keine“ und gesperrt, Beschriftung „freies Wandende“',
    fr.value==='keine' && fr.disabled===true
    && store.aktivesWandelement().anschlussfugen.rechts==='keine'
    && /data-seite="rechts"[^>]*>freies Wandende</.test(svg()));
  // SEMBLA-Wand ohne Geschoss: ohne Nummer, Hinweis
  bl.value='sembla'; bl.dispatch('change');
  ok('[D-11] SEMBLA-Wand, Wand in keinem Geschoss: ohne Nummer + Hinweis',
    /data-seite="links"[^>]*>Fuge 7,5 mm · SEMBLA-Wand</.test(svg())
    && /Wand im Geschoss platzieren, dann erscheint die Nummer/.test($$('fugeHinweis').textContent));
  // verzahntes Ende: automatisch SEMBLA-Wand, Auswahl gesperrt, nicht gespeichert
  WP.interlocks.push({ g0:0, breite:1, start_parity:1 }); WP.renderInterlocks(); WP.run();
  ok('[D-11] verzahntes Ende: SEMBLA-Wand, gesperrt, „verzahnt · SEMBLA-Wand“, nicht gespeichert',
    bl.value==='sembla' && bl.disabled===true && br.disabled===false
    && /data-seite="links"[^>]*>verzahnt · SEMBLA-Wand</.test(svg())
    && store.aktivesWandelement().anschlussbauteile.links===null);
  WP.interlocks.length=0; WP.renderInterlocks(); WP.run();
  bl.value=''; bl.dispatch('change'); br.value=''; br.dispatch('change');
  fl.value='keine'; fl.dispatch('change'); fr.value='keine'; fr.dispatch('change');
  ok('[D-11] zurück auf „nicht angegeben“ entfernt das Feld und die Beschriftung',
    !('anschlussbauteile' in store.aktivesWandelement()) && !/class="wandenden"/.test(svg()));
  globalThis.window.__wpInit();
  // Gerade Zahl von Neuladungen (s. Block „Anschlussfugen“): die Klick-Behandler der Attrappe.
  globalThis.window.__wpInit();
  store.setzeAktiv(idA); globalThis.window.__wpInit();
}

// ---- [D-11] Nachtrag Felix 06.12.2026, 23:14: Fugenmarke gestrichelt, Höhenmaß weicht aus ----
{
  const idC=store.speichere('Fugenmaß', buildWall('Fugenmaß',3000,3000,[]));
  store.setzeAktiv(idC); globalThis.window.__wpInit();
  const $$=id=>document.getElementById(id);
  const svg=()=>$$('plan').innerHTML;
  const setze=(id,v)=>{ $$(id).value=v; $$(id).dispatch('change'); };
  // Gesamthöhe „3,00 m“: x der Zahl (rotiert, Schrift 9); die Maßlinie liegt 3,5 rechts davon.
  const hoehe=()=>{ const t=[...svg().matchAll(/<text x="([-\d.]+)" y="[-\d.]+" font-size="9" fill="#46505e" text-anchor="middle" transform="rotate\(-90[^>]*>3,00 m<\/text>/g)];
    return t.length===1 ? +t[0][1] : null; };
  const hinweisX=s=>{ const m=svg().match(new RegExp(`<text class="wandende" data-seite="${s}" x="([-\\d.]+)"`)); return m?+m[1]:null; };
  const h0=hoehe(), vb0=WP.LASTDRAW.vbW, svg0=svg();
  ok('[D-11] ohne Hinweis: linker Rand = Standard, Höhenmaß an der bisherigen Stelle',
    WP.LASTDRAW.padL===46 && h0===46-24-3.5);
  // Nur rechts: links bleibt alles, wie es war (bit-gleich bis auf die Wandenden-Gruppe).
  setze('fugeRechts','brandschutz'); setze('bauteilRechts','rohbau');
  ok('[D-11] nur rechts Hinweis: Ansicht links unverändert (Rand, Höhenmaß, viewBox)',
    WP.LASTDRAW.padL===46 && hoehe()===h0 && WP.LASTDRAW.vbW===vb0
    // T10 [A-35]: das rechte Ende mit Brandschutzfuge zeigt zusaetzlich die Winkel Seitenanschluss.
    && svg().replace(/<g class="wandenden">.*?<\/g>/,'').replace(/<g class="sas">.*?<\/g>/,'')===svg0);
  ok('[D-11] Fugenmarke gestrichelt',
    /<line class="fuge" data-fuge="brandschutz"[^>]*stroke-dasharray="6 4"\/>/.test(svg()));
  // Links Brandschutzfuge + Bauteil (Felix' Screenshot): Höhenmaß nach außen, linker Rand breiter.
  setze('fugeLinks','brandschutz'); setze('bauteilLinks','rohbau');
  const xl=hinweisX('links'), h1=hoehe(), padL=WP.LASTDRAW.padL;
  // Ausdehnung in Bildeinheiten: Hinweis (Schrift 10) bis ~7,5 links der Grundlinie; Höhenzahl
  // (Schrift 9) bis ~7 links der Grundlinie, Maßlinie 3,5 rechts davon mit Teilstrichen ±3.
  ok('[D-11] links Hinweis: Höhenmaß liegt außerhalb des Hinweises, mit Abstand',
    xl!=null && h1!=null && padL===46+28 && h1===padL-24-28-3.5
    && (xl-7.5)-(h1+3.5+3) > 3 && h1-7 > 0);
  ok('[D-11] Hinweis bleibt relativ zur Wand an seiner Stelle (Wandkante − 36)', xl===padL-36);
  ok('[D-11] beide Fugenmarken gestrichelt, Legende nennt sie gestrichelt',
    (svg().match(/<line class="fuge"[^>]*stroke-dasharray="6 4"\/>/g)||[]).length===2
    && /<i class="wef" style="color:#e03131"><\/i>Brandschutzfuge 15 mm \(Anschlussfuge am Wandende\)/.test($$('zLegende').innerHTML)
    && !/Stoßfuge 7,5 mm \(Anschlussfuge/.test($$('zLegende').innerHTML));
  ok('[D-11] viewBox um den breiteren linken Rand breiter',
    WP.LASTDRAW.vbW===Math.round(3000*WP.LASTDRAW.sc+padL+46));
  // Rückansicht: links im Bild liegt das RECHTE Wandende — auch dessen Hinweis verschiebt das Maß.
  setze('fugeLinks','keine'); setze('bauteilLinks','');
  $$('viewToggle').dispatch('click');                  // -> Rückseite
  ok('[D-11] Rückansicht: Hinweis des rechten Endes links im Bild, Höhenmaß weicht aus',
    WP.LASTDRAW.padL===74 && hoehe()===74-24-28-3.5 && hinweisX('rechts')===74-36);
  $$('viewToggle').dispatch('click');                  // zurück auf Vorderseite
  ok('[D-11] Vorderseite, Hinweis nur rechts: wieder Standardrand', WP.LASTDRAW.padL===46 && hoehe()===h0);
  setze('fugeRechts','keine'); setze('bauteilRechts','');
  ok('[D-11] ohne Hinweis wieder bit-gleich', svg()===svg0 && WP.LASTDRAW.vbW===vb0);
  globalThis.window.__wpInit();
  globalThis.window.__wpInit();
  store.setzeAktiv(idA); globalThis.window.__wpInit();
}

// Reload (erneutes __wpInit(): das Modul liest alles frisch aus dem Storage)
globalThis.window.__wpInit();
ok('Reload: Auswahl bleibt erhalten und ist angehakt',
  JSON.stringify(store.holeProdukte(1).rollen.rod_std)==='["rod-1100"]'
  && /data-prolle="rod_std" data-pid="rod-1100" checked/.test(document.getElementById('prodRollen').innerHTML));

// Externer Wechsel des aktiven Elements lädt Geometrie (Kopfdaten jetzt in Modul 0)
const idExt=store.speichere('Ext', Object.assign(buildWall('Ext',2000,2600,[]),{wandtyp:'mit_wind'}));
store.setzeAktiv(idExt);   // echte Benachrichtigung der Storage-Schicht
ok('Externer Wechsel lädt Wandelement', document.getElementById('len').value==='2.000');
ok('Externer Wechsel übernimmt dessen Wandtyp', WP.RESULT.wandelement.wandtyp==='mit_wind');
ok('Produktauswahl ist wandbezogen (neues Element = leere Auswahl)',
  KAT.anzahlAuswahl(KAT.produktRollen(store.aktiveEingaben()))===0
  && store.holeProdukte(1, idA).rollen.rod_std.length===1);

// ---- Issue #82: Verzahnungswerkzeug ([G-10]/[G-11]/[G-12]) --------------------------------
// Nutzerpfad: Ein Nutzer oeffnet Modul 1 fuer eine Wand, legt ueber das Verzahnungswerkzeug
// einen Bereich mit Startlage in der untersten Lage an und sieht danach in der Wandansicht
// die alternierend ausgesparten Steine sowie die entsprechend verringerte Steinmenge.
{
  const idIl=store.speichere('Verzahnung', buildWall('Verzahnung',2000,2600,[]));
  store.setzeAktiv(idIl);
  globalThis.window.__wpInit();
  // Pruefe, dass das UI-Element vorhanden ist
  ok('[#82] Verzahnungs-UI im Markup vorhanden',
    /id="interlockList"/.test(html) && /id="addInterlock"/.test(html));
  ok('[#82] Verzahnungs-Warnbereich im Markup vorhanden', /id="interlockWarns"/.test(html));
  // Ohne Verzahnung: leere Liste
  ok('[#82] ohne Verzahnung: leere Liste', WP.interlocks.length===0);
  ok('[#82] ohne Verzahnung: kein interlocks am Wandelement',
    (WP.RESULT.wandelement.interlocks||[]).length===0);
  // Verzahnung ueber den realen Button hinzufuegen
  WP.addInterlock();
  ok('[#82] Verzahnung hinzugefuegt', WP.interlocks.length===1);
  // Default-Werte: g0=0, breite=1, start_parity=0 (unterste Lage ausgespart) — Startbreite
  // seit 10.11.2026 ein Rasterpunkt (Felix Bauroth), vorher 3.
  ok('[#82] Default-Werte: Position 0, Breite 1, unterste Lage ausgespart',
    WP.interlocks[0].g0===0 && WP.interlocks[0].breite===1 && WP.interlocks[0].start_parity===0);
  ok('[#82] neue Verzahnung: vorgaben() mit g1 = g0 + 1',
    WP.vorgaben().interlocks[0].g1===1);
  // Die folgenden Pruefungen arbeiten mit einem 3 Raster breiten Bereich — ausdruecklich gesetzt.
  WP.interlocks[0].breite=3; WP.renderInterlocks(); WP.run();
  // Pruefe, dass die Verzahnung am Wandelement steht (ueber vorgaben -> buildWall)
  const vil=WP.vorgaben().interlocks;
  ok('[#82] interlocks in vorgaben() enthalten', Array.isArray(vil) && vil.length===1);
  ok('[#82] vorgaben().interlocks hat korrektes Format (g0, g1, start_parity)',
    vil[0].g0===0 && vil[0].g1===3 && vil[0].start_parity===0);
  // Pruefen, dass die Verzahnung im gespeicherten Wandelement steht
  const wil=store.aktivesWandelement();
  ok('[#82] Verzahnung im gespeicherten Wandelement',
    Array.isArray(wil.interlocks) && wil.interlocks.length===1);
  ok('[#82] gespeichertes Wandelement hat korrekte Verzahnungswerte',
    wil.interlocks[0].g0===0 && wil.interlocks[0].g1===3 && wil.interlocks[0].start_parity===0);
  // Pruefe, dass ausgesparte Steine in der Wandansicht fehlen
  // Im Verzahnungsbereich (Raster 0-2) werden in alternierenden Lagen Steine ausgespart
  // Bei start_parity=0: unterste Lage (0) ist ausgespart, Lage 1 ist voll, Lage 2 ausgespart usw.
  const courses0=wil.courses.filter(c=>c.lage%2===0);   // gerade Lagen (0, 2, 4, ...) sind ausgespart
  const courses1=wil.courses.filter(c=>c.lage%2===1);   // ungerade Lagen (1, 3, 5, ...) sind voll
  // In ausgesparten Lagen: keine Steine im Bereich 0-375mm (3 Raster = 375mm)
  const ausgespart0=courses0.every(c=>{
    const imBereich=c.stones.filter(s=>s.x0<375);
    // Die Steine im Bereich 0-375mm duerfen nicht existieren (sie wurden ausgespart)
    // oder sie beginnen erst NACH dem Bereich
    return imBereich.length===0 || imBereich.every(s=>s.x0>=375);
  });
  ok('[#82] in ausgesparten Lagen fehlen Steine im Verzahnungsbereich', ausgespart0);
  // Pruefe, dass in vollen Lagen die Steine im Bereich vorhanden sind
  const voll1=courses1.every(c=>{
    const imBereich=c.stones.filter(s=>s.x0<375);
    return imBereich.length>0;   // mindestens ein Stein beginnt im Bereich
  });
  ok('[#82] in vollen Lagen sind Steine im Verzahnungsbereich vorhanden', voll1);
  // Pruefe, dass die Wandansicht den Verzahnungsbereich kennzeichnet
  const planHtmlIl=document.getElementById('plan').innerHTML;
  ok('[#82] Verzahnungsbereich in der Wandansicht gekennzeichnet',
    /Verzahnung/.test(planHtmlIl) && /verzPattern/.test(planHtmlIl));
  // Pruefe, dass die Steinmenge sich verringert hat (weniger Steine als ohne Verzahnung)
  const ohneIl=buildWall('Ohne',2000,2600,[]);
  const mitIl=wil;
  ok('[#82] Steinmenge mit Verzahnung geringer',
    (mitIl.bom.i3+mitIl.bom.i2)<(ohneIl.bom.i3+ohneIl.bom.i2));
  // [G-11] (Fassung 06.11.2026, Miro R03): die Achsen folgen dem REAL gelegten Verband — jeder
  // gebaute Stein ist gehalten, im Auto-Modus ohne [V-9]-Warnung; die Segmente einer Achse
  // haengen weiter nicht an der Verzahnung.
  ok('[G-11] Verzahnung: Auto-Achsen halten jeden realen Stein',
    mitIl.validation.ungehaltene_steine.length===0 && !/Spannachsen \[V-9\]/.test(document.getElementById('warns').textContent));
  const segIl=w=>Object.fromEntries(w.tension_columns.map(c=>[c.k,JSON.stringify(c.segments.map(s=>[s.z0_mm,s.z1_mm]))]));
  const sm=segIl(mitIl), so=segIl(ohneIl);
  ok('[G-11] Verzahnung: Segmente je Achse unveraendert',
    Object.keys(sm).every(k=>!(k in so)||sm[k]===so[k]));
  // Roundtrip: Wandelement mit Verzahnung laden
  WP.applyWand(wil);
  ok('[#82] Roundtrip: Verzahnung bleibt nach applyWand erhalten',
    WP.interlocks.length===1 && WP.interlocks[0].g0===0 && WP.interlocks[0].breite===3);

  // Todoist 6j63pgP6G3mVCvF5 (Felix, 30.11.2026): „⇄ anderes Ende“ spiegelt eine Verzahnung
  // ans andere Wandende, g0' = N − g0 − Breite. Reine Bedienhilfe: setzt die Position einmalig
  // wie von Hand eingetippt, Breite/Startlage bleiben, das Wand-JSON-Format bleibt gleich.
  {
    const N=WP.RESULT.wandelement.length_mm/GRID;
    const zeile=()=>document.getElementById('interlockList')._kinder.map(k=>k.innerHTML||'').join('');
    WP.renderInterlocks();
    // Felix 30.11.2026 (Nacharbeit): Beschriftung nur „⇄“; Name/Beschreibung bleiben über axB.
    ok('[Spiegeln] jede Verzahnung hat den Button „⇄“ (nur Icon) mit Namen und Beschreibung',
      /<button type="button" class="mini ilsp" data-ilsp="0"[^>]*aria-label="Verzahnung 1 ans andere Wandende spiegeln"[^>]*>⇄<\/button>/.test(zeile())
      && /aria-describedby="ax-b-\d+" data-ax-tip="ax-b-\d+"[^>]*>⇄<\/button>/.test(zeile())
      && !/anderes Ende<\/button>/.test(zeile()));
    // Platzierung: in EINER Zeile Bezeichnung → Button → Eingabefeld; das label zeigt per `for`
    // auf das Eingabefeld, damit ein Klick auf die Bezeichnung nicht den Button auslöst.
    const pos=zeile().match(/<label for="il-g0-0"><span>Position \(Raster\)<\/span><button [^>]*data-ilsp="0"[^>]*>⇄<\/button><span class="ax-sr"[^>]*>[^<]*<\/span><input id="il-g0-0" type="number" data-if="g0" data-ii="0"/);
    ok('[Spiegeln] Reihenfolge im DOM: Bezeichnung → ⇄ → Eingabefeld, label for= Eingabefeld', !!pos);
    ok('[Spiegeln] Breite-Feld unverändert ohne Button/for', /<label><span>Breite \(Raster\)<\/span><input type="number" data-if="breite" data-ii="0"/.test(zeile()));
    WP.interlocks[0].start_parity=1;
    WP.spiegelInterlock(0);
    ok('[Spiegeln] Position 0 → bündig am Wandende (N − Breite)',
      N===16 && WP.interlocks[0].g0===N-3 && WP.vorgaben().interlocks[0].g1===N);
    ok('[Spiegeln] Breite und Startlage bleiben unverändert',
      WP.interlocks[0].breite===3 && WP.interlocks[0].start_parity===1);
    const ws=store.aktivesWandelement().interlocks;
    ok('[Spiegeln] gespeichert wird nur die Position — Format {g0,g1,start_parity}, kein Ende-Anker',
      ws.length===1 && ws[0].g0===N-3 && ws[0].g1===N && ws[0].start_parity===1
      && Object.keys(ws[0]).sort().join()==='g0,g1,start_parity');
    ok('[Spiegeln] das Eingabefeld zeigt die neue Position', new RegExp(`data-if="g0" data-ii="0" value="${N-3}"`).test(zeile()));
    WP.spiegelInterlock(0);
    ok('[Spiegeln] zweimal klicken = Ausgangszustand', WP.interlocks[0].g0===0 && WP.interlocks[0].breite===3);
    WP.interlocks[0].g0=5; WP.interlocks[0].breite=2; WP.spiegelInterlock(0);
    ok('[Spiegeln] Verzahnung in der Mitte springt auf die gespiegelte Stelle', WP.interlocks[0].g0===N-5-2);
    WP.interlocks[0].g0=0; WP.interlocks[0].breite=N+4; WP.spiegelInterlock(0);
    ok('[Spiegeln] Breite > N: Position auf 0 begrenzt', WP.interlocks[0].g0===0);
    WP.addInterlock();
    ok('[Spiegeln] neue Verzahnung weiter an Position 0', WP.interlocks[1].g0===0 && WP.interlocks[1].breite===1);
    WP.interlocks.length=0; WP.interlocks.push({ g0:0, breite:3, start_parity:0 }); WP.renderInterlocks(); WP.run();
  }
  store.setzeAktiv(idA); globalThis.window.__wpInit();
}

// ---- Issue #106: dieselbe Ansicht, dieselbe Bauteilgroesse — bei JEDER Wandlaenge -------
// Der eigentliche Fehler, den #106 behebt: `sc=(1000-2*pad)/L` haengt allein an der WANDLAENGE,
// und bis #106 waren alle Symbolmasse Vielfache von `COURSE*sc`. Dasselbe Bauteil war damit in
// einer kurzen Wand um ein Mehrfaches groesser als in einer langen. Geprueft wird an zwei
// Wandelementen mit gleichem Aufbau und stark verschiedener Laenge; beide tragen oben Blech,
// damit Spannmutter UND Fussschraube vorkommen. Die Pruefung steht am Ende der Datei, weil
// sie das angezeigte Wandelement wechselt; danach wird der Ausgangsstand wiederhergestellt.
{
  const svg=()=>document.getElementById('plan').innerHTML;
  const vorher=WP.RESULT.wandelement;
  const RE_KOP=/<rect class="kop" x="[-\d.]+" y="[-\d.]+" width="([-\d.]+)" height="([-\d.]+)"/g;
  const RE_MUT=new RegExp('<rect x="[-\\d.]+" y="[-\\d.]+" width="([-\\d.]+)" height="([-\\d.]+)"'
    +' fill="'+MONT.SPANN_FARBE.mutter+'"','g');
  const RE_SCHR=new RegExp('<rect x="[-\\d.]+" y="[-\\d.]+" width="([-\\d.]+)" height="([-\\d.]+)"'
    +' fill="'+MONT.SPANN_FARBE.schraube+'"','g');
  const E=MONT.SPANN_EINHEIT.ansicht, MM=MONT.SPANN_MM;
  const masse=mm=>{
    WP.applyWand(Object.assign(buildWall('Mass '+mm, mm, 2600, [], null,
      { top_connection:'blech' }), {wandtyp:'ohne_wind'}));
    const s=svg();
    const paare=re=>[...new Set([...s.matchAll(re)].map(m=>m[1]+'x'+m[2]))].sort();
    const alle=[...s.matchAll(RE_MUT)].map(m=>({b:+m[1],h:+m[2]}));
    // Die Schraube traegt seit 2026-10-07 ihre eigene Kennfarbe.
    const schr=[...s.matchAll(RE_SCHR)].map(m=>({b:+m[1],h:+m[2]}));
    return { kop:paare(RE_KOP),
      mutter:[...new Set(alle.filter(r=>Math.abs(r.b-MM.d*E)<1e-6).map(r=>r.b+'x'+r.h))].sort(),
      kopf:[...new Set(schr.filter(r=>Math.abs(r.b-MM.kopf_d*E)<1e-6).map(r=>r.b+'x'+r.h))].sort(),
      schaft:[...new Set(schr.filter(r=>Math.abs(r.b-MM.schaft_d*E)<1e-6).map(r=>r.b+'x'+r.h))].sort() };
  };
  const kurz=masse(2000), lang=masse(8000);
  ok('[#106] beide Vergleichswaende zeichnen ueberhaupt Kopplung, Mutter, Kopf und Schaft',
    [kurz,lang].every(m=>m.kop.length>0 && m.mutter.length>0 && m.kopf.length>0
      && m.schaft.length>0));
  ok('[#106] Kopplungsmuttern sind in kurzer und langer Wand GLEICH gross',
    JSON.stringify(kurz.kop)===JSON.stringify(lang.kop));
  ok('[#106] Spannmuttern sind in kurzer und langer Wand GLEICH gross',
    JSON.stringify(kurz.mutter)===JSON.stringify(lang.mutter));
  ok('[#106] Schraubenkoepfe sind in kurzer und langer Wand GLEICH gross',
    JSON.stringify(kurz.kopf)===JSON.stringify(lang.kopf));
  // Seit dem festen Ansichtsmasstab gilt das AUCH fuer den Schraubenschaft: er reicht von der
  // Mutternmitte bis an die Unterkante des Bodenblechs, und weil `sc` fest ist, ist die
  // gezeichnete Blechdicke ebenfalls fest. Vorher war der Schaft das eine Mass, das sich
  // zwangslaeufig mit der Wandlaenge aenderte — jetzt gibt es kein solches Mass mehr.
  ok('[#106] auch der Schraubenschaft ist in kurzer und langer Wand GLEICH gross',
    JSON.stringify(kurz.schaft)===JSON.stringify(lang.schaft)
    && kurz.schaft.every(q=>Math.abs(+q.split('x')[0]-MM.schaft_d*E)<1e-6));
  // --- Und der Massstab, an dem der Planer es beurteilt: der STEIN selbst ------------------
  // „Relativ zur Steindarstellung immer gleich gross" ist genau dann erfuellt, wenn der Stein
  // in beiden Waenden dieselbe Zeichengroesse hat — dann ist jedes feste Zeichenmass
  // zwangslaeufig dasselbe Verhaeltnis zum Stein. Geprueft werden Steinhoehe/-breite,
  // Schriftgroessen (auch die Beschriftung IM Stein) und Strichstaerken.
  const bild=mm=>{
    WP.applyWand(Object.assign(buildWall('Bild '+mm, mm, 2600, [], null,
      { top_connection:'blech' }), {wandtyp:'ohne_wind'}));
    const s=svg();
    const steine=[...new Set([...s.matchAll(/<rect x="[-\d.]+" y="[-\d.]+" width="([-\d.]+)" height="([-\d.]+)" fill="#(?:cfd3d8|bcc2c9)"/g)]
      .map(m=>m[1]+'x'+m[2]))].sort();
    const schrift=[...new Set([...s.matchAll(/font-size="([-\d.]+)"/g)].map(m=>m[1]))].sort();
    const striche=[...new Set([...s.matchAll(/stroke-width="([-\d.]+)"/g)].map(m=>m[1]))].sort();
    return { steine, schrift, striche };
  };
  const bKurz=bild(2000), bLang=bild(8000);
  ok('[#106] ein Stein ist in kurzer und langer Wand GLEICH gross gezeichnet',
    bKurz.steine.length>0 && JSON.stringify(bKurz.steine)===JSON.stringify(bLang.steine));
  ok('[#106] eine Lage ist genau ANSICHT_LAGE_PX Einheiten hoch (Masstab in Steinhoehen)',
    bKurz.steine.every(q=>Math.abs(+q.split('x')[1]-WP.ANSICHT_LAGE_PX)<1e-6));
  ok('[#106] alle Schriftgroessen sind in beiden Waenden gleich (auch im Stein)',
    bKurz.schrift.length>1 && JSON.stringify(bKurz.schrift)===JSON.stringify(bLang.schrift));
  ok('[#106] alle Strichstaerken sind in beiden Waenden gleich',
    bKurz.striche.length>1 && JSON.stringify(bKurz.striche)===JSON.stringify(bLang.striche));
  // Und die Gegenprobe, dass die Wand wirklich verschieden gross ist: der viewBox waechst mit.
  ok('[#106] der viewBox waechst mit der Wand, statt die Wand hineinzupressen', (()=>{
    WP.applyWand(Object.assign(buildWall('V1',2000,2600,[],null,null),{wandtyp:'ohne_wind'}));
    const a=WP.LASTDRAW.vbW;
    WP.applyWand(Object.assign(buildWall('V2',8000,2600,[],null,null),{wandtyp:'ohne_wind'}));
    const b=WP.LASTDRAW.vbW;
    return b>a && Math.abs((b-a)-6000*WP.ansichtSc())<1.5; })());
  // Einpassen darf nur VERKLEINERN — eine kurze Wand wird nicht aufgeblasen.
  ok('[#106] Einpassen vergroessert nie ueber den echten Masstab hinaus',
    WP.einpassFaktor()<=WP.ZOOM_FIT);

  // --- Standardstellung zeigt die GANZE Wand (#106) ---------------------------------------
  // Mit festem Masstab ist eine 3-m-Wand hoeher als der Zeichenrahmen. Beim Oeffnen muss sie
  // trotzdem vollstaendig zu sehen sein — waagerecht UND senkrecht, ohne Scrollen. Geprueft
  // wird mit einem realistischen Rahmen (der Standard-Mock ist 1000 breit und hoehenlos, dort
  // waere die Einpassung immer 100 % und die Pruefung wertlos).
  {
    const boxEl=document.getElementById('planBox');
    const KASTEN_W=900, KASTEN_H=520;
    boxEl._rect={left:0,top:0,width:KASTEN_W,height:KASTEN_H};
    // Ausgangslage wie beim Oeffnen: keine eigene Zoomwahl. Frueher im Lauf ist der Zoom von
    // Hand gestellt worden (#100-Abschnitt), und diese Wahl gilt absichtlich weiter —
    // „Einpassen" ist der Weg, die Fuehrung an die Ansicht zurueckzugeben.
    WP.zoomEinpassen();
    WP.applyWand(Object.assign(buildWall('Fit',3000,3000,[],null,null),{wandtyp:'ohne_wind'}));
    const d=WP.LASTDRAW, z=WP.zoomPct/100;
    ok('[#106] eine 3-m-Wand ist ohne Zutun VOLLSTAENDIG zu sehen',
      d.vbH*z<=KASTEN_H+0.5 && d.vbW*z<=KASTEN_W+0.5);
    ok('[#106] dafuer wird wirklich eingepasst (der Rahmen ist kleiner als die Zeichnung)',
      d.vbH>KASTEN_H && WP.zoomPct<100 && WP.zoomPct>=WP.ZOOM_MIN);
    ok('[#106] die Einpassung nutzt den Rahmen aus, statt zu klein zu bleiben',
      Math.abs(Math.min(KASTEN_W/d.vbW, KASTEN_H/d.vbH)*100 - WP.zoomPct)<1.5);
    // Eine EIGENE Zoomwahl darf eine Neuberechnung nicht ueberschreiben.
    document.getElementById('zoomIn').dispatch('click');
    const eigen=WP.zoomPct;
    WP.run();
    ok('[#106] ein selbst gewaehlter Zoom ueberlebt die Neuberechnung',
      WP.zoomPct===eigen && eigen>0);
    WP.applyWand(Object.assign(buildWall('Fit2',4000,3000,[],null,null),{wandtyp:'ohne_wind'}));
    ok('[#106] und auch den Wechsel des Wandelements', WP.zoomPct===eigen);
    // „Einpassen" gibt die Fuehrung zurueck: danach passt sich die Ansicht wieder selbst an.
    WP.zoomEinpassen();
    const nachFit=WP.zoomPct;
    WP.applyWand(Object.assign(buildWall('Fit3',9000,3000,[],null,null),{wandtyp:'ohne_wind'}));
    ok('[#106] Einpassen gibt die Fuehrung zurueck (danach passt sich die Ansicht wieder an)',
      WP.zoomPct!==nachFit && WP.LASTDRAW.vbW*WP.zoomPct/100<=KASTEN_W+0.5);
    boxEl._rect=null; WP.zoomEinpassen();
  }

  // Ausgangsstand zuruecksetzen, damit die folgenden Pruefungen unveraendert laufen.
  WP.applyWand(vorher);
}

// ---- Issue #91: die reale Bodenblechaufteilung steht schon in der Wandansicht --------
// Gemeldet war: die Aufteilung der Bodenbleche ist erst in Modul 5/7 zu sehen, und ihre
// Trennmarke ist schwarz und ragt unter das Blech heraus. Gezeichnet wird deshalb ueber
// `bodenblechSvg()` aus sembla-montage.js — DERSELBE Weg wie in Modul 5 und Modul 7.
// Modul 1 rechnet nichts nach: die Teilfolge kommt aus dem Rechenkern.
{
  const svg=()=>document.getElementById('plan').innerHTML;
  const vorher=WP.RESULT.wandelement;
  // Blechrechtecke am Wandfuss (#5b6673 = FARBE.stahl, #e60000 = BLECH_SONDER.farbe, [A-10]).
  // `t` ist die Ansicht oder eine direkt erzeugte Zeichenkette.
  const rects=t=>{
    const alle=[...t.matchAll(/<rect(?: class="bbsonder")? x="([-\d.]+)" y="([-\d.]+)" width="([-\d.]+)" height="([-\d.]+)" fill="(#5b6673|#e60000)"/g)]
      .map(m=>({x:+m[1],y:+m[2],w:+m[3],h:+m[4],sonder:m[5]==='#e60000'}));
    return alle.length?alle.filter(r=>r.y===alle[0].y):[];   // Kopfblech sitzt hoeher
  };
  // Stossmarken: SENKRECHTE weisse Linien auf der Blechoberkante. Die waagerechte weisse
  // Haarlinie am Stangenstoss (#112) traegt `class="haar"` und faellt hier nicht hinein.
  const marken=t=>{
    const r=rects(t); if(!r.length) return [];
    return [...t.matchAll(/<line x1="([-\d.]+)" y1="([-\d.]+)" x2="([-\d.]+)" y2="([-\d.]+)" stroke="#fff"/g)]
      .filter(m=>+m[1]===+m[3] && +m[2]===r[0].y)
      .map(m=>({x:+m[1],y0:+m[2],y1:+m[4]})).sort((a,b)=>a.x-b.x);
  };
  // Der Vorratssatz kommt in Modul 1 aus der PRODUKTAUSWAHL ([A-10]) — gefahren wird also der
  // echte Bedienpfad: genau ein Bodenblechprodukt (1250) ankreuzen. Eine 3000er Wand ergibt
  // damit 1250 + 1250 + 500, das letzte Teil zwangslaeufig ein Sonderzuschnitt.
  setzen('blech_boden','blech-boden-1250',true);
  WP.applyWand(Object.assign(buildWall('Blech3',3000,2600,[],null,null),{wandtyp:'ohne_wind'}));
  const W91=WP.RESULT.wandelement;
  const T91=MONT.bodenblechTeile(W91), S91=MONT.bodenblechStoesse(W91);
  ok('[A-10] die geplante Wand hat drei Teile Spannblech unten, das letzte ein Sonderzuschnitt',
    T91.length===3 && S91.length===2 && T91[2].art==='sonder'
    && T91.slice(0,2).every(t=>t.art==='standard'));
  const r91=rects(svg());
  ok('[#91] Modul 1 zeichnet je Teil Spannblech unten genau ein Rechteck, in Reihenfolge', (()=>{
    if(r91.length!==T91.length) return false;
    const sc=r91[0].w/T91[0].raster_mm;
    return r91.every((r,i)=>Math.abs(r.x-(r91[0].x+T91[i].x0_mm*sc))<1e-9
      && Math.abs(r.w-T91[i].raster_mm*sc)<1e-9); })());
  ok('[#91] und zwei Stossmarken an genau den Positionen aus bodenblechStoesse()', (()=>{
    const m=marken(svg()); if(m.length!==S91.length) return false;
    const sc=r91[0].w/T91[0].raster_mm;
    return S91.every((xm,i)=>Math.abs(m[i].x-(r91[0].x+xm*sc))<1e-9); })());
  ok('[#91] die Marke ist weiss und reicht hoechstens von Blechober- bis -unterkante', (()=>{
    const m=marken(svg()); const oben=r91[0].y, unten=r91[0].y+r91[0].h;
    return m.length>0 && m.every(l=>l.y0===oben && l.y1>l.y0 && l.y1<=unten+1e-9); })());
  ok('[#91] die alte schwarze Trennmarke kommt in der Wandansicht nicht mehr vor',
    !new RegExp('<line x1="[-\\d.]+" y1="'+r91[0].y+'" [^>]*stroke="#13202e"').test(svg()));
  // Seit dem AGW-Termin vom 2026-09-28 ohne Schraffur, seit 08.12.2026 ([A-10]) ROT statt
  // orange — keine senkrechten Schraffurstriche, weder im Sonder- noch im Standardteil.
  ok('[A-10] der Sonderzuschnitt ist rot gefuellt, ohne Schraffur', (()=>{
    const son=r91.filter(r=>r.sonder), std=r91.filter(r=>!r.sonder);
    if(son.length!==1||!std.length) return false;
    const str=r=>[...svg().matchAll(/<line x1="([-\d.]+)" y1="([-\d.]+)" x2="([-\d.]+)" y2="([-\d.]+)" stroke="#3a4350"/g)]
      .filter(m=>+m[1]===+m[3] && +m[2]===r.y && +m[1]>r.x && +m[1]<r.x+r.w).length;
    return str(son[0])===0 && std.every(r=>str(r)===0); })());
  ok('[#91] Modul 1 zeigt dieselben relativen Teilgrenzen wie das Blatt von Modul 7', (()=>{
    const bl=ZEICH.zeichnungSvg(W91,{}).svg;
    const rb=[...bl.matchAll(/<rect(?: class="bbsonder")? x="([-\d.]+)" y="([-\d.]+)" width="([-\d.]+)" height="[-\d.]+"[^>]*fill="(#5b6673|#e60000)"/g)]
      .map(m=>({x:+m[1],y:+m[2],w:+m[3],sonder:m[4]==='#e60000'}));
    const r7=rb.length?rb.filter(r=>r.y===rb[0].y):[];
    if(r7.length!==r91.length) return false;
    const rel=a=>{ const ges=a.reduce((s,r)=>s+r.w,0); return a.map(r=>(r.x-a[0].x)/ges); };
    const a=rel(r91), b=rel(r7);
    return a.every((v,i)=>Math.abs(v-b[i])<1e-4)
      && r91.every((r,i)=>r.sonder===r7[i].sonder); })());
  // Die Rueckansicht spiegelt die x-Achse. Die Teile muessen dann von rechts nach links liegen
  // und duerfen nicht aus der Wand herauslaufen — sonst zoege `bodenblechSvg()` jedes Teil in
  // die falsche Richtung.
  ok('[#91] auch die Rueckansicht zeigt die Teilfolge vollstaendig und in der Wand', (()=>{
    document.getElementById('viewToggle').dispatch('click');
    const rb=rects(svg()), mb=marken(svg());
    document.getElementById('viewToggle').dispatch('click');   // zurueck auf Vorderseite
    if(rb.length!==T91.length||mb.length!==S91.length) return false;
    const links=Math.min(...rb.map(r=>r.x)), rechts=Math.max(...rb.map(r=>r.x+r.w));
    const sc=rb[0].w/T91[0].raster_mm;
    return Math.abs((rechts-links)-W91.length_mm*sc)<1e-9
      && T91.every((t,i)=>rb.some(r=>Math.abs(r.w-t.raster_mm*sc)<1e-9))
      && mb.every(m=>m.x>links-1e-9 && m.x<rechts+1e-9); })());
  ok('[#91] die Dickenbeschriftung bleibt erhalten', /Spannblech unten .*(mm|Dicke offen)/.test(svg()));
  ok('[#91] Modul 1 fuehrt keine eigene Blechzerlegung mehr',
    /bodenblechSvg\(RESULT\.wandelement/.test(html) && /bodenblechSvg=S\.bodenblechSvg/.test(html)
    && !/\.base_plate\.teile/.test(html));
  // Alt-Wandelement ohne `base_plate.teile`: EIN durchgehender Balken, nichts erfunden.
  // Modul 1 kann so ein Element nicht HALTEN — `run()` baut die Wand bei jeder Eingabe neu und
  // der Rechenkern legt die Teile dabei immer an. Geprueft wird der Alt-Fall deshalb an genau
  // dem Zeichenweg, den die Ansicht benutzt, mit ihrer Abbildung (pad 46, `ansichtSc`, y von
  // unten) — dieselbe Rekonstruktion wie im #112-Block oben.
  ok('[#91] Alt-Wandelement ohne base_plate.teile: ein durchgehender Balken ohne Stossmarke',
    (()=>{
      const WALT=JSON.parse(JSON.stringify(W91)); delete WALT.base_plate.teile;
      const sc=WP.ansichtSc(), hPx=WALT.height_mm*sc;
      const X=v=>46+v*sc, Y=v=>46+(hPx-v*sc);
      const t=MONT.bodenblechSvg(WALT, X, Y, sc, 4, { rand: 0.8 });
      const r=rects(t);
      return r.length===1 && !r[0].sonder && Math.abs(r[0].w-WALT.length_mm*sc)<1e-9
        && marken(t).length===0; })());

  // ---- Issue #97: die Zuschnittlegende erklaert die beiden Bodenblechmarken ----------
  // Gemeldet war: Modul 1 ZEICHNET Stossmarke und Sonderzuschnitt seit #91, BENENNT sie aber nicht;
  // das Blatt von Modul 7 tut es in `legendeHtml()`. Geprueft wird der echte Pfad: dieselbe
  // ueber die Produktauswahl gerechnete Wand W91 und ihre Legende im eigenen DOM-Bereich.
  const TXT_STOSS=`${MONT.BLECHSTOSS.label} (Spannblech unten)`;
  const TXT_SONDER=`${MONT.BLECH_SONDER.label}</span>`;
  ok('[#97] Legende nennt die Stossmarke mit dem Klartext aus sembla-montage.js',
    zleg().includes(TXT_STOSS));
  ok('[#97] Legende nennt den Spannblech unten – Sonderzuschnitt in Worten (ohne „schraffiert")',
    zleg().includes(TXT_SONDER) && !zleg().includes('schraffiert'));
  ok('[#97] Wortlaut satzgleich zum Blatt von Modul 7 (legendeHtml)', (()=>{
    const l7=ZEICH.legendeHtml(W91);
    return l7.includes(TXT_STOSS) && l7.includes(TXT_SONDER); })());
  // Das Legendenfeld traegt die Marke so, wie sie im Bild steht: weisse Linie IN einem
  // stahlfarbenen Blechfeld. Beide Farben kommen aus dem Darstellungsschluessel; die
  // Stahlfarbe steht lokal (STEEL) und ihre Gleichheit mit Modul 7 wird hier GEPRUEFT.
  ok('[#97] Stoss-Chip traegt Blechfarbe und die weisse Marke aus BLECHSTOSS', (()=>{
    const m=/<i class="bpl bst" style="color:([^;]+);--bst-marke:([^"]+)"/.exec(zleg());
    return !!m && m[1]===ZEICH.FARBE.stahl && m[2]===MONT.BLECHSTOSS.farbe; })());
  ok('[#97]/[A-10] Sonderzuschnitt-Chip traegt die rote Kennfarbe aus sembla-montage.js',
    zleg().includes(`<i class="bpl" style="color:${MONT.BLECH_SONDER.farbe}"></i>`));
  // Kein zweiter Hex-Wert fuer das Blech: die Farbe wird genau EINMAL erklaert und im
  // Legendenfeld als Variable eingesetzt (`#5b6673` steht sonst nur in fachfremdem Text-CSS).
  ok('[#97] Modul 1 fuehrt die Blechfarbe genau EINMAL und setzt sie als Variable ein',
    (html.match(/const STEEL='#5b6673'/g)||[]).length===1
    && /color:\$\{STEEL\};--bst-marke:\$\{BLECHSTOSS\.farbe\}/.test(html));
  // Gegenprobe am echten Pfad: einteiliges Blech ohne Sonderzuschnitt -> KEIN Eintrag,
  // die Legende bleibt zeichengleich zum Stand vor der Aenderung.
  WP.applyWand(Object.assign(buildWall('Blech1',1250,2600,[],null,null),{wandtyp:'ohne_wind'}));
  ok('[#97] einteiliges Spannblech unten ohne Sonderzuschnitt: beide Eintraege fehlen', (()=>{
    const w1=WP.RESULT.wandelement;
    return MONT.bodenblechStoesse(w1).length===0
      && !MONT.bodenblechTeile(w1).some(t=>t.art==='sonder')
      && !zleg().includes(TXT_STOSS) && !zleg().includes(TXT_SONDER)
      && !zleg().includes('class="bpl'); })());
  ok('[#97] … und die uebrige Zuschnittlegende steht unveraendert',
    /Zuschnitt:/.test(zleg()) && /Gewindestange \d+ mm/.test(zleg()));

  setzen('blech_boden','blech-boden-1250',false);   // Auswahl wieder zuruecknehmen
  WP.applyWand(vorher);   // Ausgangsstand fuer die folgenden Pruefungen
}

// ---------------------------------------------------------------------------
// #136 Bedienung: freie Ziel-Wandhoehe und Ausgleichslage in Modul 1
// ---------------------------------------------------------------------------
// Geprueft wird am REALEN Pfad (geladener Seitencode unter dem DOM-Mock, echte
// Speicherschicht): die Hoehe wird millimetergenau uebernommen und NIE gerundet, die
// Ausgleichslage ist je Wand aktivierbar, die Zerlegung entsteht ausschliesslich aus dem
// CORE-ERGEBNIS, und der deaktivierte Fall meldet den BENANNTEN Konflikt statt zu runden.
{
  const H=document.getElementById('hgt'), AG=document.getElementById('ausgleich');
  const ZL=document.getElementById('zerlegung'), AGH=document.getElementById('ausgleichHinweis');
  const WARN=document.getElementById('warns'), BADGE=document.getElementById('statusBadge');
  // Eigener Katalog mit Kimmsteinen: 170 mm passt zur Resthoehe von 2570 mm EXAKT,
  // 150 mm passt ausdruecklich nicht (Gegenprobe zum Sonderzuschnitt nach [G-17]).
  const KAT136={ ...KATALOG, name:'Testkatalog M1 #136', produkte:[...KATALOG.produkte,
    { id:'ag-i3-170', kategorie:'stein', bezeichnung:'Kimmstein i3 170', einheit:'Stk',
      preis:8.1, breite_mm:375, hoehe_mm:170, dicke_mm:125 },
    { id:'ag-i2-170', kategorie:'stein', bezeichnung:'Kimmstein i2 170', einheit:'Stk',
      preis:6.3, breite_mm:250, hoehe_mm:170, dicke_mm:125 },
    { id:'ag-i2-150', kategorie:'stein', bezeichnung:'Kimmstein i2 150', einheit:'Stk',
      preis:6.0, breite_mm:250, hoehe_mm:150, dicke_mm:125 }] };
  const w136=Object.assign(buildWall('Wand 136',2000,2600,[]),{wandtyp:'ohne_wind'});
  const id136=store.speichere('Wand 136', w136);
  store.setzeAktiv(id136); store.setzeKatalog(KAT136); WP.applyWand(w136);

  // --- Akzeptanz 1: 2570 mm + aktivierte Ausgleichslage --------------------
  H.value='2570'; AG.value='an'; WP.run();
  ok('[#136] (Muss 1) die freie Zielhoehe wird millimetergenau uebernommen, nicht gerundet',
    WP.RESULT.wandelement.height_mm===2570);
  ok('[#136] (Muss 2) das Aktivierungs-Flag steht am gerechneten Wandelement',
    WP.RESULT.wandelement.ausgleichslage_aktiv===true);
  ok('[#136] (Akzeptanz 1) sichtbare Zerlegung „12 × 200 + 1 × 170 = 2570 mm"',
    WP.zerlegung==='12 × 200 + 1 × 170 = 2570 mm');
  ok('[#136] (Muss 3) … und genau dieser Satz steht im Formular',
    ZL.innerHTML.includes('12 × 200 + 1 × 170 = 2570 mm'));
  // Die Anzeige ist NICHT selbst gerechnet: sie liest die Lagen des Core-Ergebnisses
  // (Kantenfelder nach [G-15]) und deckt sich Lage fuer Lage mit `hoehenZerlegung()`.
  ok('[#136] (must-not 1) die Zerlegung deckt sich Lage fuer Lage mit dem Rechenkern', (()=>{
    const Z=hoehenZerlegung(2570,true), cs=WP.RESULT.wandelement.courses;
    return Z.kanten.length===cs.length && Z.kanten.every((k,i)=>
      cs[i].hoehe_mm===k.hoehe_mm && cs[i].unterkante_mm===k.unterkante_mm
      && cs[i].oberkante_mm===k.oberkante_mm && (cs[i].ausgleich===true)===(k.ausgleich===true)); })());
  ok('[#136] (must-not 1) `zerlegungText` liest die Lagen und rechnet selbst nichts',
    /function zerlegungText\(w\)\{[\s\S]{0,900}?w\.courses/.test(html)
    && !/function zerlegungText\(w\)\{[\s\S]{0,900}?\/\s*COURSE/.test(html));
  ok('[#136] (Muss 1) auch der GESPEICHERTE Stand traegt die freie Hoehe und das Flag', (()=>{
    const el=store.holeElement(id136);
    return el.wandelement.height_mm===2570 && el.wandelement.ausgleichslage_aktiv===true; })());

  // --- Muss 8: Sonderzuschnitte der Ausgleichslage sichtbar ----------------
  // Ohne gewaehltes Kimmstein-Produkt passt keine Kataloghoehe -> jeder Stein der
  // Ausgleichslage ist ein Sonderzuschnitt ([G-17]); der Pruefhinweis steht im Wortlaut
  // des Rechenkerns ([G-18]) in der bestehenden Konflikt-/Hinweisanzeige.
  ok('[#136] (Muss 8) ohne Auswahl meldet der Kern die Sonderzuschnitte',
    (WP.RESULT.wandelement.validation.ausgleich_sonderzuschnitte||[]).length>0);
  ok('[#136] (Muss 8) … und Modul 1 zeigt sie mit dem Wortlaut des Kerns an', (()=>{
    const s=WP.RESULT.wandelement.validation.ausgleich_sonderzuschnitte;
    return WARN.textContent.includes('Ausgleichslage [G-17]') && WARN.textContent.includes(s[0].text); })());

  // --- Muss 2: die Rollen ausgl_i2/ausgl_i3 stehen in Modul 1 zur Wahl -----
  WP.renderProdukte();
  ok('[#136] (Muss 2) beide Kimmstein-Rollen erscheinen in der Produktauswahl', (()=>{
    const s=document.getElementById('prodRollen').innerHTML;
    return s.includes('data-prol="ausgl_i2"') && s.includes('data-prol="ausgl_i3"')
      && s.includes('Kimmstein i2') && s.includes('Kimmstein i3'); })());
  ok('[#136] (Muss 2) die nicht waehlbaren Beschaffungsrollen erscheinen dort NICHT',
    !document.getElementById('prodRollen').innerHTML.includes('ausgl_i2_sonder'));
  // Getrennt waehlbar: je Steintyp eine eigene Verwendungsstelle, nie zusammengelegt.
  store.setzeProduktrolle('ausgl_i3',['ag-i3-170']);
  store.setzeProduktrolle('ausgl_i2',['ag-i2-170']);
  WP.run();
  ok('[#136] (Muss 2) die gewaehlten Kataloghoehen reisen ueber den EINEN Vorgabepfad mit',
    WP.ausgleichHoehen.i2.join()==='170' && WP.ausgleichHoehen.i3.join()==='170');
  ok('[#136] (Muss 8) mit exakt passender Kataloghoehe verschwindet der Sonderzuschnitt',
    !(WP.RESULT.wandelement.validation.ausgleich_sonderzuschnitte||[]).length
    && !WARN.textContent.includes('Ausgleichslage [G-17]'));
  // Gegenprobe: eine nicht passende Hoehe wird NICHT naeherungsweise genommen ([G-16]).
  store.setzeProduktrolle('ausgl_i2',['ag-i2-150']); WP.run();
  ok('[#136] (must-not 2) 150 mm passt nicht zu 170 mm — Sonderzuschnitt statt Naeherung',
    (WP.RESULT.wandelement.validation.ausgleich_sonderzuschnitte||[]).some(s=>s.typ==='i2'));
  store.setzeProduktrolle('ausgl_i2',['ag-i2-170']); WP.run();

  // --- Akzeptanz 2: deaktiviert -> benannter Konflikt, nichts gerundet -----
  const standVorKonflikt=JSON.stringify(store.holeElement(id136).wandelement);
  AG.value='aus'; WP.run();
  ok('[#136] (Akzeptanz 2) deaktiviert + krumme Hoehe: der Konflikt wird BENANNT angezeigt',
    AGH.innerHTML.includes('Höhe nicht im Lagenraster'));
  ok('[#136] (Akzeptanz 2) … die Eingabe wird als ungueltig gemeldet',
    BADGE.textContent==='Eingabe ungültig' && /Vielfaches von 200 mm/.test(WARN.textContent));
  ok('[#136] (must-not 2) … die eingegebene Hoehe bleibt unveraendert stehen',
    H.value==='2570');
  ok('[#136] (Muss 3) … und es wird keine Zerlegung behauptet', ZL.innerHTML==='');
  ok('[#136] (must-not 2) … der gespeicherte Stand bleibt unberuehrt',
    JSON.stringify(store.holeElement(id136).wandelement)===standVorKonflikt);

  // Rasterhoehe ohne Ausgleichslage: unveraendertes Altverhalten, kein Restanteil.
  H.value='2600'; WP.run();
  ok('[#136] Rasterhoehe ohne Ausgleichslage rechnet unveraendert',
    WP.RESULT.wandelement.height_mm===2600 && WP.zerlegung==='13 × 200 = 2600 mm'
    && !WP.RESULT.wandelement.courses.some(c=>c.ausgleich===true));
  ok('[#136] … und das Element traegt das Flag dann NICHT',
    WP.RESULT.wandelement.ausgleichslage_aktiv===undefined);
  // Aktivierte Ausgleichslage bei aufgehender Hoehe erzeugt KEINE Leerlage.
  AG.value='an'; WP.run();
  ok('[#136] aktivierte Ausgleichslage bei aufgehender Hoehe erzeugt keine Lage',
    WP.RESULT.wandelement.courses.length===13
    && !WP.RESULT.wandelement.courses.some(c=>c.ausgleich===true));

  // Das Laden einer Wand stellt Hoehe und Flag unveraendert im Formular ein.
  WP.applyWand(store.holeElement(id136).wandelement);
  ok('[#136] (Muss 1/2) Laden stellt Hoehe in mm und das Flag im Formular ein',
    H.value==='2600' && AG.value==='an');
  const wAlt=Object.assign(buildWall('Alt 136',2000,2400,[]),{wandtyp:'ohne_wind'});
  WP.applyWand(wAlt);
  ok('[#136] Altbestand ohne Feld gilt als NICHT aktiviert (nur explizites true aktiviert)',
    AG.value==='aus' && H.value==='2400');
  store.setzeKatalog(KATALOG);
}

// Issue #139: Der Sammel-Editor des Geschosseditors verschiebt die nummerierten
// Zwischenspannbleche mehrerer Waende gemeinsam und schreibt das Ergebnis als gewoehnlichen
// manuellen Override `prestress.zwischenpunkte_mm` ([A-17]) — es gibt keine Blech-Kennung und
// keine zweite Datenstruktur. Modul 1 muss genau diesen Stand beim LADEN lesen: unmittelbar,
// ohne reparierenden Zwischenklick und ohne ihn dabei zurueckzuschreiben ([P-1]).
{
  const zp139=[400,1000];
  const id139=store.speichere('Sammel 139',
    buildWall('Sammel 139',2000,2600,[],null,{zwischenpunkte_mm:zp139.slice()}));
  store.setzeAktiv(id139);
  const vorher139=JSON.stringify(store.aktivesWandelement().prestress);
  globalThis.window.__wpInit();                 // genau der Ladepfad, kein Bedienschritt
  ok('[#139] Modul 1 liest den gemeinsam gesetzten Override unveraendert als eigene Auswahl',
    JSON.stringify(WP.manualZp)===JSON.stringify(zp139));
  ok('[#139] die wirksamen Punkte stehen unmittelbar auf den gesetzten Lagen — ohne '
    +'reparierenden Zwischenklick',
    (()=>{ const z=[...new Set(WP.zwischenpunkte.map(x=>x.z_mm))].sort((a,b)=>a-b);
      return JSON.stringify(z)===JSON.stringify(zp139); })());
  ok('[#139] blosses Laden schreibt den Override nicht zurueck und veraendert ihn nicht ([P-1])',
    JSON.stringify(store.aktivesWandelement().prestress)===vorher139
    && JSON.stringify(store.aktivesWandelement().prestress.zwischenpunkte_mm)
       ===JSON.stringify(zp139));
  store.setzeAktiv(idA); globalThis.window.__wpInit();
}

// ---------------------------------------------------------------------------
// Issue #140: Modul 1 zeichnet die Steinlagen auf den REALEN Lagenkanten
// ---------------------------------------------------------------------------
// Gemeldet war: bei aktivierter Ausgleichslage (#136) lagen Steinreihen und Fugen in Modul 1
// weiter im 200-mm-Raster (`lage * COURSE`), waehrend die Spannplatten rechnerisch richtig auf
// der REALEN Wandoberkante sassen — optisch schnitten sie damit mitten durch eine Steinreihe.
// Geprueft wird deshalb an den TATSAECHLICHEN SVG-GEOMETRIEATTRIBUTEN (y/height der
// Steinrechtecke, Achsen der Bauteile) und nicht an Beschriftungen oder Datenobjekten — und
// zusaetzlich gegen das Blatt von Modul 7, das denselben kanonischen Kanten folgt ([D-4]).
{
  const H140=document.getElementById('hgt'), AG140=document.getElementById('ausgleich');
  const TC140=document.getElementById('topConn');
  const svg140=()=>document.getElementById('plan').innerHTML;
  // Steinrechtecke der Wandansicht: genau die Rechtecke mit dem Steinrand.
  const steine140=t=>[...t.matchAll(
    /<rect x="([-\d.]+)" y="([-\d.]+)" width="([-\d.]+)" height="([-\d.]+)" fill="(#cfd3d8|#bcc2c9)" stroke="#aeb3ba" stroke-width="1"\/>/g)]
    .map(m=>({x:+m[1],y:+m[2],b:+m[3],h:+m[4]}));
  // Spannplatten: dieselbe Kennfarbe wie im Blatt, in beiden Modulen aus spannplatteSvg().
  const platten140=t=>[...t.matchAll(new RegExp(
    '<rect x="([-\\d.]+)" y="([-\\d.]+)" width="([-\\d.]+)" height="([-\\d.]+)" fill="'
    +MONT.SPANN_FARBE.platte+'"/>','g'))].map(m=>({x:+m[1],y:+m[2],b:+m[3],h:+m[4]}));

  // --- (A) Wand mit oberer 170-mm-Ausgleichslage --------------------------------------------
  // 2570 mm = 12 regulaere Lagen (2400) + EINE Ausgleichslage 170 mm (2400 … 2570).
  const w140=Object.assign(buildWall('Wand 140',3000,2600,[]),{wandtyp:'ohne_wind'});
  const id140=store.speichere('Wand 140', w140);
  store.setzeAktiv(id140); WP.applyWand(w140);
  TC140.value='spannplatte'; H140.value='2570'; AG140.value='an'; WP.run();
  const W140=WP.RESULT.wandelement, K140=wandLagenKanten(W140);
  const LD140=WP.LASTDRAW, SC140=LD140.sc;
  const Y140=z=>LD140.pad+(LD140.hPx-z*SC140);       // Modell-mm -> viewBox-y
  const Z140=y=>(LD140.pad+LD140.hPx-y)/SC140;       // viewBox-y -> Modell-mm
  const R140=steine140(svg140());

  ok('[#140] Vorbedingung: EINE Ausgleichslage 170 mm bei 2400 … 2570',
    W140.height_mm===2570 && W140.lagen===13
    && W140.courses.filter(c=>c.ausgleich===true).length===1
    && K140[12].unterkante_mm===2400 && K140[12].oberkante_mm===2570 && K140[12].hoehe_mm===170);

  // Akzeptanz 1: die obere Lage ist im Modellmassstab EXAKT 170 mm hoch und liegt an 2400…2570.
  const oben140=R140.filter(r=>Math.abs(r.y-Y140(2570))<1e-9);
  ok('[#140] (Akzeptanz 1) die obere Lage ist 170 mm x Massstab hoch und liegt an z = 2400 … 2570',
    oben140.length>0
    && oben140.every(r=>Math.abs(r.h-170*SC140)<1e-9)
    && oben140.every(r=>Math.abs(Z140(r.y)-2570)<1e-9 && Math.abs(Z140(r.y+r.h)-2400)<1e-9)
    && R140.every(r=>r.y>=Y140(2570)-1e-9));
  ok('[#140] keine 200-mm-Ersatzgeometrie in der Wandansicht',
    R140.length>0 && oben140.every(r=>Math.abs(r.h-200*SC140)>1e-9)
    && !R140.some(r=>r.y<Y140(2570)-1e-9));

  // JEDE Steinreihe steht auf ihrer kanonischen Kante — nichts aus `Lagenindex x 200`.
  ok('[#140] alle Steinrechtecke stammen aus den kanonischen Lagenkanten', (()=>{
    const soll=K140.map(k=>({y:Y140(k.oberkante_mm), h:k.hoehe_mm*SC140}));
    return R140.length>0 && R140.every(r=>soll.some(
      q=>Math.abs(q.y-r.y)<1e-9 && Math.abs(q.h-r.h)<1e-9)); })());
  // Die Fugen der Ansicht sind genau die kanonischen Lagenkanten — keine Fuge auf 2600.
  ok('[#140] die Lagenfugen liegen auf den kanonischen Kanten (keine Fuge im 200er-Raster darueber)', (()=>{
    const fugen=[...new Set(R140.flatMap(r=>[Z140(r.y), Z140(r.y+r.h)])
      .map(z=>Math.round(z*1e6)/1e6))].sort((a,b)=>a-b);
    const soll=[...new Set(K140.flatMap(k=>[k.unterkante_mm,k.oberkante_mm]))].sort((a,b)=>a-b);
    return JSON.stringify(fugen)===JSON.stringify(soll); })());
  // Die Reihennummer folgt der REALEN Lagenmitte (Beschriftung ueber korrigierter Geometrie).
  ok('[#140] die Reihennummern sitzen in der Mitte der realen Lage', (()=>{
    const ys=[...svg140().matchAll(
      /<text x="[-\d.]+" y="([-\d.]+)" font-size="9" fill="#8f96a0" text-anchor="end">(\d+)<\/text>/g)]
      .map(m=>({y:+m[1], r:+m[2]}));
    return ys.length===W140.lagen && ys.every(t=>{
      const k=K140[t.r-1];
      return Math.abs(t.y-(Y140((k.unterkante_mm+k.oberkante_mm)/2)+3))<1e-9; }); })());

  // --- Akzeptanz 2: dieselben Modell-z wie im Blatt von Modul 7 ------------------------------
  // Verglichen werden MODELL-Koordinaten, nicht Pixel: beide Ansichten haben eigene Massstaebe.
  // Die Rueckrechnung nutzt nur die jeweilige Abbildung des Moduls — nachgerechnet wird nichts.
  {
    const z7=ZEICH.zeichnungSvg(W140,{}), sc7=1/z7.masstab, hPx7=W140.height_mm*sc7;
    const Z7=y=>(ZEICH.PAD_MM+hPx7-y)/sc7;
    const st7=[...z7.svg.matchAll(
      /<rect x="[-\d.]+" y="([-\d.]+)" width="[-\d.]+" height="([-\d.]+)" fill="(?:#[0-9a-f]+)" stroke="[^"]+" stroke-width="0\.22"\/>/g)]
      .map(m=>({y:+m[1], h:+m[2]}));
    const pl7=[...z7.svg.matchAll(new RegExp(
      '<rect x="[-\\d.]+" y="([-\\d.]+)" width="[-\\d.]+" height="([-\\d.]+)" fill="'
      +MONT.SPANN_FARBE.platte+'"/>','g'))].map(m=>({y:+m[1], h:+m[2]}));
    // `_n()` rundet im Blatt auf 1/1000 Papier-mm — bei M 1:20 sind das 0,02 Modell-mm.
    const menge=(arr,f)=>[...new Set(arr.map(r=>Math.round(f(r)*20)/20))].sort((a,b)=>a-b);
    const fugen1=menge(R140,r=>Z140(r.y)).concat(menge(R140,r=>Z140(r.y+r.h)));
    const fugen7=menge(st7,r=>Z7(r.y)).concat(menge(st7,r=>Z7(r.y+r.h)));
    ok('[#140] (Akzeptanz 2) die Lagenfugen haben in Modul 1 und Modul 7 dieselben Modell-z',
      fugen1.length>0 && JSON.stringify(fugen1)===JSON.stringify(fugen7));
    // Spannplatten: die Unterkante des Plattenrechtecks sitzt auf der Auflagerkante.
    ok('[#140] (Akzeptanz 2) die Spannplatten sitzen in Modul 1 und Modul 7 auf demselben Modell-z',
      (()=>{
        const a=menge(platten140(svg140()),r=>Z140(r.y+r.h));
        const b=menge(pl7,r=>Z7(r.y+r.h));
        return a.length>0 && b.length>0 && JSON.stringify(a)===JSON.stringify(b)
          // … und zwar auf der REALEN Wandoberkante 2570, nicht auf dem 200er-Raster
          && a.every(z=>Math.abs(z-2570)<0.05); })());
    // Die Spannplatte sitzt damit auf der Oberkante der obersten Steinreihe — genau das war
    // der gemeldete Fehler (sie lag optisch mitten in der Reihe).
    ok('[#140] die Spannplatte sitzt auf der Oberkante der obersten gezeichneten Steinreihe',
      platten140(svg140()).every(pl=>oben140.some(r=>Math.abs((pl.y+pl.h)-r.y)<1e-6)));
  }

  // --- Nicht-Ziel: eine reine 200-mm-Wand bleibt pixelgeometrisch UNVERAENDERT ---------------
  // Nachgerechnet wird hier ausdruecklich die ALTE Formel (`Lagenindex x 200`): jedes
  // Steinrechteck, jede Oeffnung, jede Reihennummer und jedes Durchbruch-Trefferfeld muss
  // exakt dort stehen, wo sie vor #140 stand.
  {
    const wR=Object.assign(buildWall('Wand 140r',3000,2600,
      [new Opening(6,12,0,10,'tuer')]),{wandtyp:'ohne_wind'});
    const idR=store.speichere('Wand 140r', wR);
    store.setzeAktiv(idR); WP.applyWand(wR);
    H140.value='2600'; AG140.value='aus'; WP.run();
    const WR=WP.RESULT.wandelement, LDR=WP.LASTDRAW, SCR=LDR.sc;
    const YR=z=>LDR.pad+(LDR.hPx-z*SCR);
    const t=svg140();
    ok('[#140] (Nicht-Ziel) Vorbedingung: reine 200-mm-Wand ohne Ausgleichslage',
      WR.height_mm===2600 && WR.lagen===13
      && !WR.courses.some(c=>c.ausgleich===true));
    ok('[#140] (Nicht-Ziel) jedes Steinrechteck steht exakt auf `Lagenindex x 200` wie zuvor', (()=>{
      const soll=WR.courses.map(c=>({y:YR((c.lage+1)*COURSE), h:COURSE*SCR}));
      const R=steine140(t);
      return R.length>0 && R.every(r=>soll.some(
        q=>Math.abs(q.y-r.y)<1e-12 && Math.abs(q.h-r.h)<1e-12)); })());
    ok('[#140] (Nicht-Ziel) die Oeffnung steht exakt auf der alten Lagenrechnung', (()=>{
      const op=WR.openings[0];
      const m=new RegExp('<rect x="([-\\d.]+)" y="([-\\d.]+)" width="([-\\d.]+)" height="([-\\d.]+)" fill="#fff" stroke="'+OEF.OEFFNUNG_FARBE+'"').exec(t);
      return !!m && Math.abs(+m[2]-YR(op.l1*COURSE))<1e-12
        && Math.abs(+m[4]-(op.l1-op.l0)*COURSE*SCR)<1e-12; })());
    ok('[#140] (Nicht-Ziel) die Reihennummern stehen exakt auf der alten Lagenmitte', (()=>{
      const ys=[...t.matchAll(
        /<text x="[-\d.]+" y="([-\d.]+)" font-size="9" fill="#8f96a0" text-anchor="end">(\d+)<\/text>/g)]
        .map(m=>({y:+m[1], r:+m[2]}));
      return ys.length===WR.lagen
        && ys.every(q=>Math.abs(q.y-(YR((q.r-0.5)*COURSE)+3))<1e-12); })());
    ok('[#140] (Nicht-Ziel) die Durchbruch-Trefferfelder stehen exakt auf der alten Lagenrechnung',
      (()=>{
        WP.setEdit(true); WP.run();
        const z=svg140();
        const zellen=[...z.matchAll(
          /<rect class="cell" data-r="(\d+)" data-c="\d+" x="[-\d.]+" y="([-\d.]+)" width="[-\d.]+" height="([-\d.]+)"/g)]
          .map(m=>({r:+m[1], y:+m[2], h:+m[3]}));
        const LD2=WP.LASTDRAW, Y2=v=>LD2.pad+(LD2.hPx-v*LD2.sc);
        const alles=zellen.length===WR.lagen*WR.N_grid && zellen.every(
          q=>Math.abs(q.y-Y2((q.r+1)*COURSE))<1e-12 && Math.abs(q.h-COURSE*LD2.sc)<1e-12);
        WP.setEdit(false); WP.run();
        return alles; })());
    // Und die ganze Ansicht als Zeichenkette: eingefroren, damit kein spaeterer Eingriff die
    // 200-mm-Wand unbemerkt verschiebt.
    // Neu eingefroren am 2026-10-07: einzige Aenderung sind die weissen Haarlinien am
    // Stangenstoss, die seit dem AGW-Termin vom 2026-09-28 stangenbreit sind.
    // Erneut eingefroren am 2026-10-07 (gegen den Stand davor Zeile fuer Zeile verglichen):
    // nur die Einlegebleche (Schenkel 1,6 -> 0,5, Strich 2 -> 1, Kosmetik aus 9658e68) und die
    // Farben von Fussschraube und Kopplungsmutter (#97, e9e364d); Lage und Masse unveraendert.
    // Erneut eingefroren am 2026-10-29 ([V-3]/[V-11]/[V-12], Miro R01): allein die Lage der
    // Spannachsen hat sich geaendert (oberste Lage als Bezug, Feld 1+3); Lagen und Masse gleich.
    // Erneut eingefroren am 2026-12-06 ([A-26] erst Randpunkte, dann gleichmaessig, >= 750 mm):
    // allein ein Deckenanschluss-Symbol (polyline.dcs) ist von x 751,25 nach 601,25 gewandert.
    // Erneut eingefroren am 2026-12-06 (Felix, Oeffnungen tuerkis): allein die Oeffnungsfarbe
    // #c9461c -> #14b8c6; mit der alten Farbe zurueckgetauscht ergibt sich exakt c779c9281b36864a.
    // Erneut eingefroren am 2026-12-07 (Felix, einheitliches Tuerkis + Hoehenkette [D-3]):
    // Oeffnungsfarbe #14b8c6 -> #0e9aa7; die Tuerhoehe steht nicht mehr in der Wand, sondern als
    // Kette links neben der Gesamthoehe; der linke Rand ist dafuer 16 px breiter und alles andere
    // genau um 16 px verschoben (Element fuer Element gegen den Stand davor verglichen).
    // Erneut eingefroren am 2026-12-07 (Felix, untere Masskette kollidierte mit den
    // Ausgleichspunktmarken, [D-3]): allein Gesamtbreite (+24 -> +52 px) und Abstand Wandkante ->
    // Oeffnung (+10 -> +36 px) unter der Wand verschoben, dazu eine gestrichelte Hilfslinie am
    // Oeffnungsrand; viewBox unten 14 px hoeher (Zeile fuer Zeile gegen den Stand davor verglichen).
    ok('[#140] (Nicht-Ziel) die 200-mm-Referenzansicht bleibt zeichenkettengleich (eingefroren)',
      // Erneut eingefroren am 2026-12-08 ([A-10], nur noch 1250/625/375/250 mm): allein die
      // Bodenblechteilung — mit der alten vollen Reihe als Satz ergibt sich exakt ab629c706b341db9.
      // Erneut eingefroren am 2026-12-11 ([A-15], Felix: Vorgabereihe aus der hoechsten Stelle,
      // Gleichstand nach oben): allein die Einlegeblech-Symbole (class="zsp") sind je eine Lage
      // (60 px) nach oben gewandert; Zeile fuer Zeile gegen 7e54b8260ad11918 verglichen.
      // Erneut am 2026-12-11 (Felix: Segmente ohne Vorgabereihe ohne Einlegeblech): allein die
      // zwei Einlegeblech-Symbole ueber der Oeffnung sind entfallen (gegen 200c9ae45d230eec).
      // Erneut am 2026-12-11 (Felix, [V-15] keine Nachbarachsen): allein die Achslage —
      // 0,2,3,5,7,10,12,14,15,17,19,22 -> 1,3,5,7,10,12,14,16,19,22 (gegen 3338355c6cf31dd1).
      // 2026-12-13 (Runde 4) neu eingefroren: allein die Dickenbeschriftung „Bodenblech – Dicke offen“
      // -> „Spannblech unten – Dicke offen“ (gegen den Stand davor verglichen).
      // 2026-12-14 (Felix, Ausgleichsplatten 30 x 100, Hoechstabstand 350 mm): allein die
      // Ausgleichspunkt-Marken (7 statt 6, Rand 25 mm innen); Element fuer Element gegen ecd50db1273f2e0a verglichen.
      // 2026-12-18 (Felix, Ausgleichspunkte auf volle 5 mm): allein 5 Ausgleichspunkt-Marken um
      // <= 2 mm verschoben; Element fuer Element gegen 67c95f9a756cdeeb verglichen.
      hash140(svg140())==='1021c572a66eb563');
  }
  // Gegenprobe: das Zeichnen hat KEINE Rechenwirkung — das gespeicherte Wandelement und die
  // Stueckliste bleiben unberuehrt.
  ok('[#140] keine Rechenwirkung: Wandelement und Stueckliste bleiben unberuehrt', (()=>{
    const vor=JSON.stringify([store.aktivesWandelement(), BOM.semblaBom(store.aktivesWandelement())]);
    WP.run();
    return JSON.stringify([store.aktivesWandelement(), BOM.semblaBom(store.aktivesWandelement())])===vor; })());
  // Quelltext-Waechter: keine zweite Berechnung variabler Lagenhoehen in Modul 1.
  ok('[#140] Modul 1 rechnet die Lagenhoehe nicht selbst, sondern nutzt die kanonische Quelle',
    /wandLagenKanten=S\.wandLagenKanten; lagenOberkanteMm=S\.lagenOberkanteMm;/.test(html)
    && /const KANTEN=wandLagenKanten\(w\);/.test(html)
    && !/c\.lage\*COURSE/.test(html) && !/\(c\.lage\+1\)\*COURSE/.test(html)
    && !/op\.l1\*COURSE/.test(html) && !/\(r\+0\.5\)\*COURSE/.test(html)
    && !/\(r\+1\)\*COURSE/.test(html));
  store.setzeAktiv(idA); globalThis.window.__wpInit();
}

// ---- #144/#145: Namen, Beschreibungen, Zustaende, ungueltige Felder, Dialog ----------
//
// Geprueft wird die ECHTE Seitenlogik: die Namensvergabe laeuft ueber den gemeinsamen
// Baustein `sembla-ax.js`, der Reparaturdialog ueber dessen Dialogverwaltung. Bedient wird
// ueber die realen Behandler der Seite, nicht ueber nachgebaute Zustaende.
{
  store.setzeAktiv(idA); store.setzeKatalog(KATALOG); globalThis.window.__wpInit();
  /** Name, Beschreibung(en) und Zustand EINES Bedienelements. */
  const ax=(id)=>{
    const el=document.getElementById(id);
    const ids=String(el.getAttribute('aria-describedby')||'').split(/\s+/).filter(Boolean);
    return { name: el.getAttribute('aria-label'), beschreibungIds: ids,
      beschreibungId: ids[0]||null,
      beschreibung: ids.map(i=>String(document.getElementById(i).textContent||'')).join(' ').trim(),
      tip: el.getAttribute('data-ax-tip'), gedrueckt: el.getAttribute('aria-pressed'),
      ungueltig: el.getAttribute('aria-invalid') };
  };

  // (a) Die Namenstabelle deckt die ganze feste Bedienoberflaeche ab.
  const tabelle=(html.match(/const AX_TEXTE = \{[\s\S]*?\n\};/)||[''])[0];
  const axIds=[...tabelle.matchAll(/\n  '([\w-]+)':/g)].map(m=>m[1]);
  ok('#144 die Namenstabelle deckt Wand, Werkzeuge, Auslegung, Material und Ansicht ab',
    axIds.length>=45
    && ['len','hgt','ausgleich','addTuer','addFenster','durchTool','durchClear','axisTool',
        'axisDel','axisAuto','zpTool','zpDel','zpAuto','agTool','agDel','agAuto','asTool',
        'asClear','dcTool','dcDel','dcAuto','addStep','addInterlock','sideVorne','sideHinten',
        'abdichtung','brandklasse','qk','gammaQ','modus','spacing','force','blechCm','topConn',
        'rodUeber','fcd','cfd','rho','run','showDim','showRaster','viewToggle','zoomIn',
        'zoomOut','zoomFit'].every(i=>axIds.includes(i)));
  const HAEKCHEN=['showDim','showRaster'];
  ok('#144 jedes davon traegt am Element wirklich Name und verknuepfte Beschreibung — '
    +'Haekchen bekommen ihren Namen von ihrer sichtbaren Beschriftung',
    axIds.every(i=>{ const a=ax(i);
      const name=HAEKCHEN.includes(i) ? a.name===null : (!!a.name && a.name.length<60);
      return name && a.beschreibung.length>15 && a.tip===a.beschreibungId; }));
  ok('#144 die Erklaerung steht NIE im Namen',
    axIds.every(i=>{ const a=ax(i); return !a.name || a.name.length<=45; }));
  ok('#144 in den Bedienhinweisen stehen keine Regel- oder Issue-Nummern mehr',
    !/\[[A-Z]-\d+\]|#\d\d/.test(tabelle)
    && axIds.every(i=>!/\[[A-Z]-\d+\]|#\d\d/.test(ax(i).beschreibung)));
  ok('#144 kein Bedienelement des Markups haengt noch an einem blossen `title`',
    !/\stitle=/.test(html));
  ok('#145 jedes Wertfeld nennt seine EINHEIT im Namen',
    ax('len').name==='Länge in Metern' && /in Millimetern$/.test(ax('hgt').name)
    && /in Zentimetern$/.test(ax('blechCm').name) && /in Millimetern$/.test(ax('rodUeber').name)
    && /Kilonewton je Quadratmeter$/.test(ax('qk').name)
    && /Kilonewton je Strang$/.test(ax('force').name));

  // (b) Die Laengenanzeige bleibt schreibgeschuetzt und sagt das auch.
  ok('#145 die Laengenanzeige bleibt readonly und ist als „nur Anzeige" erkennbar',
    /<input type="number" id="len"[^>]*\breadonly\b/.test(html)
    && /Nur Anzeige/.test(ax('len').beschreibung)
    && /Geschosseditor/.test(ax('len').beschreibung));

  // (c) Aktivier-Haekchen und Zustandszeilen.
  ok('#145 das Haekchen traegt keinen zweiten Namen, sein Label loest denselben Tooltip aus',
    ax('showDim').name===null
    && document.getElementById('showDim-lab').getAttribute('data-ax-tip')===ax('showDim').tip);
  ok('#145 eine Zustandszeile wird ERGAENZEND verknuepft, die Erklaerung bleibt daneben',
    ax('ausgleich').beschreibungIds.length===2
    && ax('ausgleich').beschreibungIds[1]==='zerlegung'
    && ax('abdichtung').beschreibungIds[1]==='abdichtHinweis'
    && ax('asTool').beschreibungIds[1]==='asHinweis');

  // (d) Zustaende der Umschaltwerkzeuge stehen nicht nur in der Farbe.
  document.getElementById('durchTool').dispatch('click');
  const durchAn=ax('durchTool').gedrueckt;
  document.getElementById('durchTool').dispatch('click');
  ok('#144 der Durchbruch-Modus meldet seinen Zustand in `aria-pressed`',
    durchAn==='true' && ax('durchTool').gedrueckt==='false');
  WP.setAxisEdit(true);
  const achsAn=ax('axisTool').gedrueckt;
  WP.setZpEdit(true);          // schaltet die Achsenbearbeitung ab
  ok('#144 auch das abgeschaltete Nachbarwerkzeug meldet seinen Zustand',
    achsAn==='true' && ax('axisTool').gedrueckt==='false' && ax('zpTool').gedrueckt==='true');
  WP.setZpEdit(false);
  ok('#144 nach dem Abschalten ist kein Werkzeug mehr gedrueckt',
    ax('zpTool').gedrueckt==='false');

  // (e) Ungueltige Werte: die BENANNTE Abweisung der Hoehe macht das Feld ungueltig, und
  //     der Grund ist genau der sichtbare Konflikttext — keine zweite Fehlermeldung.
  const H=document.getElementById('hgt'), AGS=document.getElementById('ausgleich');
  H.value='2570'; AGS.value='aus'; WP.run();
  const invalidStand=ax('hgt');
  ok('#145 die abgewiesene Hoehe macht das Feld ungueltig und nennt den sichtbaren Grund',
    invalidStand.ungueltig==='true'
    && invalidStand.beschreibungIds.includes('ausgleichHinweis')
    && /Höhe nicht im Lagenraster/.test(document.getElementById('ausgleichHinweis').innerHTML));
  ok('#145 die dauerhafte Erklaerung des Feldes bleibt daneben stehen',
    invalidStand.beschreibungIds[0]===invalidStand.tip);
  AGS.value='an'; WP.run();
  ok('#145 wieder gueltig: Kennzeichnung und Fehlerverweis sind weg',
    ax('hgt').ungueltig===null && !ax('hgt').beschreibungIds.includes('ausgleichHinweis'));
  H.value='2600'; AGS.value='aus'; WP.run();

  // (f) Wiederholte Zeilen nennen ihr Objekt — keine technische Kennung als Erklaerung.
  // Die Zeilen werden als eigene Elemente angehaengt (appendChild), ihr Markup steht also
  // im Kind — nicht im innerHTML des Kastens.
  const zeilenHtml=(id)=>document.getElementById(id)._kinder.map(k=>k.innerHTML||'').join('');
  WP.addOpening('tuer');
  const opsHtml=zeilenHtml('ops');
  ok('#144 jede Oeffnungszeile nennt ihr Objekt in Aktion und Feldern',
    /aria-label="Tür 1 entfernen"/.test(opsHtml)
    && /aria-label="Tür 1, Breite in Metern"/.test(opsHtml)
    && /aria-label="Tür 1, Position \(links\) in Metern"/.test(opsHtml)
    && /<span class="ax-sr" id="ax-b-\d+">/.test(opsHtml) && !/title=/.test(opsHtml));
  WP.addStep();
  ok('#144 auch die Staffelung nennt ihre Stufe',
    /aria-label="Stufe 1 entfernen"/.test(zeilenHtml('stepsList'))
    && /aria-label="Stufe 1, Höhe in Metern"/.test(zeilenHtml('stepsList')));
  WP.addInterlock();
  const ilHtml=zeilenHtml('interlockList');
  ok('#144 auch die Verzahnung nennt ihren Bereich — samt Einheit und Startlage',
    /aria-label="Verzahnung 1 entfernen"/.test(ilHtml)
    && /aria-label="Verzahnung 1, Breite \(Raster\) in Rastereinheiten"/.test(ilHtml)
    && /aria-label="Verzahnung 1, Startlage"/.test(ilHtml));
  // Eine abgewiesene Verzahnung wird mit ihrer NUMMER gemeldet, nicht nur mit Rasterwerten.
  WP.interlocks[0].g0=0; WP.interlocks[0].breite=999; WP.renderInterlocks(); WP.run();
  ok('#144 eine abgewiesene Verzahnung nennt ihre Nummer',
    /Verzahnung 1 abgewiesen/.test(document.getElementById('interlockWarns').innerHTML));
  WP.interlocks.length=0; WP.renderInterlocks(); WP.run();

  // (g) Produktauswahl: eigener Name je Verwendungsstelle, Konflikt benannt und verknuepft.
  const prodHtml=()=>document.getElementById('prodRollen').innerHTML;
  ok('#144 jede Verwendungsstelle traegt einen verstaendlichen Namen statt des Rollenschluessels',
    /aria-label="Stein i3 \(375 mm\), Produkte wählen"/.test(prodHtml())
      || /aria-label="[^"]+, Produkte wählen"/.test(prodHtml()));
  ok('#144 die Produktauswahl haengt an keinem `title` mehr', !/title=/.test(prodHtml()));

  store.setzeProduktrolle('i3',['gibts-nicht']);
  WP.renderProdukte();
  ok('#145 eine nicht auflösbare Referenz macht die Auswahl ungueltig und verknuepft die Meldung',
    /aria-invalid="true"/.test(prodHtml())
    && /aria-describedby="ax-b-\d+ wp-w-\d+"/.test(prodHtml())
    && /<div class="pwarn" id="wp-w-\d+">/.test(prodHtml())
    && /aria-label="Ersatz für [^"]+ festlegen"/.test(prodHtml()));

  // (h) Der Reparaturdialog: realer Oeffnen-Handler, Rolle, Name, Fokus, Escape.
  // Das Double vergisst beim „Reload" (__wpInit) keine Hoerer — im Browser ist nach einem
  // Seitenaufruf genau EINER gebunden. Benutzt wird deshalb der zuletzt gebundene, echte
  // Behandler der Seite; sonst oeffneten sich so viele Dialoge wie Init-Laeufe.
  const PR=document.getElementById('prodRollen');
  const oeffnen=PR.listeners.click[PR.listeners.click.length-1];
  const standVor=JSON.stringify(store.holeProdukte(1));
  document.getElementById('run').focus();
  oeffnen({ target:{ dataset:{ prep:'1' } } });
  const ovl=document.body._kinder.filter(k=>k.className==='sbr-ovl').pop();
  ok('#145 der Reparaturdialog ist ein modaler Dialog mit Rolle und Namen',
    !!ovl && ovl.getAttribute('role')==='dialog' && ovl.getAttribute('aria-modal')==='true'
    && ovl.getAttribute('aria-label')==='Bauteile ohne Produkt im Katalog');
  ok('#145 das Oeffnen setzt den Fokus in den Dialog (erste Auswahlzeile)',
    document.activeElement===ovl.querySelector('select'));
  ok('#145 der Hintergrund ist waehrenddessen nicht bedienbar',
    document.getElementById('app').getAttribute('inert')===''
    && document.getElementById('app').getAttribute('aria-hidden')==='true');
  ok('#145 der Hintergrundbereich ist im MARKUP ausgezeichnet, nicht erst im Test',
    /<div id="app" class="wrap" data-ax-hintergrund>/.test(html));

  ovl.dispatch('keydown',{ key:'Escape', preventDefault(){} });
  ok('#145 Escape schliesst den Dialog und speichert nichts',
    JSON.stringify(store.holeProdukte(1))===standVor
    && /Reparatur abgebrochen/.test(document.getElementById('prodInfo').innerHTML));
  ok('#145 das Schliessen gibt den Fokus an den ausloesenden Knopf zurueck',
    document.activeElement===document.getElementById('run'));
  ok('#145 danach ist der Hintergrund wieder bedienbar',
    document.getElementById('app').getAttribute('inert')===null
    && document.getElementById('app').getAttribute('aria-hidden')===null);

  // (i) Must-not: kein gespeichertes Feld, kein zweiter Baustein, kein zweiter Schreibweg.
  ok('#145 (must-not) die Zugaenglichkeit hat kein gespeichertes Feld angelegt',
    store.SCHEMA_VERSION === 8 && store.PROJEKT_VERSION===2
    && !/aria|ax-b-|ax-tip/i.test(localStorage.getItem('sembla:elemente')||''));
  ok('#145 (must-not) Modul 1 baut den Baustein nicht nach — es benutzt ihn',
    /import \* as AX from '\.\/shared\/sembla-ax\.js'/.test(html) && /AX=S\.AX;/.test(html)
    && !/function (benennung|modalDialog|tooltips|ungueltig)\(/.test(html));
  store.setzeProduktrolle('i3',[]);
  store.setzeAktiv(idA); globalThis.window.__wpInit();
}

// [D-4] (2026-10-07) Stangenfarben je Standardlaenge am ECHTEN Pfad: Katalog mit zwei
// Standardlaengen + Reststueck, Vorbelegung nach [P-18], Neurechnung nach [Z-1]. Die Farbe
// folgt dem Rang der Laenge im KATALOG — eine niedrige Wand, die nur 820 mm braucht, zeigt
// sie trotzdem in der Farbe von Rang 2. Keine Laenge steht im Seitencode.
{
  const stange=(id,l,rollen)=>({ id, kategorie:'gewindestange', bezeichnung:'M10 '+l, einheit:'Stk',
    preis:1, gewinde:'M10', laenge_mm:l, rollen });
  const katD4={ ...KATALOG, produkte:KATALOG.produkte.filter(p=>p.kategorie!=='gewindestange')
    .concat([stange('gs-1050',1050,['rod_std']), stange('gs-820',820,['rod_std']),
             stange('gs-rest-100',100,['rod_rest'])]) };
  store.setzeKatalog(katD4);
  const P0=MONT.STANGEN_PALETTE[0], P1=MONT.STANGEN_PALETTE[1];
  const strich=(f)=>new RegExp('<line [^>]*stroke="'+f+'" stroke-width=').test(document.getElementById('plan').innerHTML);
  const idH=store.speichere('D4-Hoch', buildWall('D4-Hoch',3000,2200,[]));
  store.setzeAktiv(idH); globalThis.window.__wpInit();
  const wH=store.aktivesWandelement();
  ok('[D-4] Modul 1: Voraussetzung — die hohe Wand nutzt 1050 und 820 aus dem Katalog',
    JSON.stringify(wH.prestress.rod_lengths_mm)==='[1050,820]'
    && [1050,820].every(l=>wandStd(wH).includes(l)));
  ok('[D-4] Modul 1: 1050 mm blau, 820 mm gruen in der Wandansicht', strich(P0) && strich(P1));
  ok('[D-4] Modul 1: Legende nennt beide Laengen mit ihrer Farbe',
    zleg().includes('<i style="color:'+P0+'"></i>Gewindestange 1050 mm')
    && zleg().includes('<i style="color:'+P1+'"></i>Gewindestange 820 mm') && legendeStimmt());
  // 1200 mm: die feste Folge [Z-9] laesst einen Rest unter 200 mm, der Rueckfall [Z-2] nimmt
  // 820 + Sonderzuschnitt (bei 1000 mm waere es nach [Z-9] ein Zuschnitt aus 1050).
  const idN=store.speichere('D4-Niedrig', buildWall('D4-Niedrig',3000,1200,[]));
  store.setzeAktiv(idN); globalThis.window.__wpInit();
  const wN=store.aktivesWandelement();
  ok('[D-4] Modul 1: niedrige Wand braucht nur 820 mm — und zeigt es GRUEN, nicht blau',
    JSON.stringify(wandStd(wN))==='[820]' && strich(P1) && !strich(P0)
    && zleg().includes('<i style="color:'+P1+'"></i>Gewindestange 820 mm')
    && !/Gewindestange 1050 mm/.test(zleg()) && legendeStimmt());
  // [Z-9] Dieselbe 1200-mm-Wand ist ein Rueckfall der festen Stangenfolge: Modul 1 benennt ihn.
  ok('[Z-9] Modul 1: Rueckfall der festen Stangenfolge steht als Warnung mit Spannachse und Grund',
    /Stangenfolge \[Z-9\]: in \d+ Segment\(en\) \(Spannachse k\d/.test(document.getElementById('warns').textContent)
    && /Zuschnitt unter 20 cm \[Z-5\]/.test(document.getElementById('warns').textContent));
  ok('[D-4] Modul 1: Reststueck mit Laenge in eigener Farbe',
    zleg().includes('<i style="color:'+MONT.STUECK_FARBE.rest+'"></i>'+MONT.STUECK_LABEL.rest+' (100 mm)'));
  // [Z-8]/[Z-9] Fassung 07.12.2026 (Felix Bauroth), ueber den ECHTEN Modul-1-Weg mit dem
  // STANDARDKATALOG v6 (Einbaumasse aus dem Katalog: Kopplungsmutter, Spannplatte, Spannmutter):
  // Wand 3,0 m -> 1050 + 1050 + 820 ungeschnitten + Spannstueck 100; die Achse unter einem
  // Durchbruch endet ebenfalls mit Spannstueck. Nachgebaute Wand, keine Kundendaten.
  {
    store.setzeKatalog(KAT.parseKatalog(readFileSync(
      new URL('../../docs/vorlagen/SEMBLA_Standardkatalog-v6.json', import.meta.url), 'utf8')));
    const idD=store.speichere('Z9-Durchbruch', buildWall('Z9-Durchbruch',3000,3000,
      [new Opening(8,14,13,15,'durchbruch')]));
    store.setzeAktiv(idD); globalThis.window.__wpInit();
    const wD=store.aktivesWandelement();
    const k3=sg=>sg.stuecke.map(x=>x.len_mm+':'+x.art).join('+');
    const segs=wD.tension_columns.flatMap(c=>c.segments);
    const oben=segs.filter(sg=>sg.z1_mm===3000&&sg.z0_mm===0), unter=segs.filter(sg=>sg.z1_mm===2600);
    ok('[Z-9] Modul 1: Wand 3,0 m mit Standardkatalog v6 -> 1050 + 1050 + 820 ungeschnitten + Spannstueck 100',
      oben.length>0 && oben.every(sg=>k3(sg)==='1050:standard+1050:standard+820:standard+100:rest'
        && sg.verschnitt_mm===0 && sg.stangenschema==='fest'));
    ok('[Z-8] Modul 1: ueber der Steinoberkante Spannplatte 10 + Spannmutter 10 + Ueberstand (real 15) = 35 mm',
      wD.prestress.spannmutter_h_mm===10 && wD.prestress.rod_kopf_zuschlag_mm===10
      && wD.prestress.rod_fuss_offset_mm===15
      && oben.every(sg=>sg.bedarf_mm===3020 && sg.ueberstand_mm===35));
    ok('[Z-9] Modul 1: Achse unter dem Durchbruch endet mit Spannstueck (1050 + 1050 + Zuschnitt 415 + 100)',
      unter.length>0 && unter.every(sg=>k3(sg)==='1050:standard+1050:standard+415:sonder+100:rest'
        && sg.stangenschema==='fest' && sg.anker_oben==='spannplatte' && sg.ueberstand_mm===30));
    ok('[Z-9] Modul 1: dafuer steht keine Stangenfolge-Warnung',
      !/Stangenfolge \[Z-9\]/.test(document.getElementById('warns').textContent));
    ok('[Z-9] Modul 1: gezeichnet wird die Stange unter dem Durchbruch bis ueber die Spannmutter (Spannstueck pink)',
      new RegExp('<line [^>]*stroke="'+MONT.STUECK_FARBE.rest+'" stroke-width=').test(document.getElementById('plan').innerHTML)
      && MONT.stangenStuecke(wD, unter[0]).at(-1).z1_mm===2630);
    ok('[Z-8] Modul 1: das Feld heisst „Überstand über Spannmutter“',
      /<span>Überstand über Spannmutter<\/span><input[^>]*id="rodUeber"/.test(html)
      && !/Überstand Reststück/.test(html));
    store.setzeKatalog(katD4);
  }
  ok('[D-4] Modul 1 fuehrt keine Stangenlaenge im Seitencode', !/\b(1050|820)\b/.test(html));
  store.setzeKatalog(KATALOG); store.setzeAktiv(idA); globalThis.window.__wpInit();
}

// ---------------------------------------------------------------------------
// [P-25] Prüfvermerk: Prüfhinweis mit Kürzel und Datum als „geprüft" markieren
// ---------------------------------------------------------------------------
// Am REALEN Pfad (Seitencode unter dem DOM-Mock, echte Speicherschicht): markieren → grau mit
// Kürzel/Datum, bleibt nach Speichern/Laden; Wand ändern → wieder aktiv; Altbestand ohne Feld
// = nichts geprüft; ein unzulässiges Kürzel wird benannt abgewiesen und schreibt nichts.
{
  const PH=await import("../../docs/shared/sembla-pruefhinweise.js");
  const WARN=document.getElementById('warns'), KOPF=document.getElementById('pruefKopf');
  const KZ=document.getElementById('pruefKuerzel'), MSG=document.getElementById('pruefMsg');
  const H=document.getElementById('hgt'), BK=document.getElementById('brandklasse');
  const ART='v9_ungehaltene_steine';
  const wP=Object.assign(buildWall('Wand P25',2000,2600,[]),{wandtyp:'ohne_wind'});
  const idP=store.speichere('Wand P25', wP);
  store.setzeAktiv(idP); globalThis.window.__wpInit();
  const gespeichert=()=>store.holeElement(idP).wandelement;
  const fpAusHtml=art=>{ const m=WARN.innerHTML.match(new RegExp('data-pruef="'+art+'" data-fp="([0-9a-f]+)"')); return m&&m[1]; };
  const klick=ds=>WARN.dispatch('click',{target:{dataset:ds}});
  const geprueft=art=>new RegExp('class="ph ph-geprueft" data-art="'+art+'"').test(WARN.innerHTML);
  const aktiv=art=>new RegExp('data-pruef="'+art+'"').test(WARN.innerHTML);

  ok('[P-25] Altbestand ohne Feld: nichts geprüft, kein [V-9]-Hinweis, kein Feld geschrieben',
    !('pruefvermerke' in gespeichert()) && !aktiv(ART) && !/ph-geprueft/.test(WARN.innerHTML));
  // Manuelle Spannachse (nur eine) ⇒ Steine ohne Achse [V-9]/[V-2] — ein echter Prüfhinweis.
  WP.setManualCols([1]);
  // T114: das Kürzelfeld steht im Quittierfenster der Prüfleiste; der Kopf meldet nur noch
  // unzulässige gespeicherte Vermerke.
  ok('[P-25] Prüfhinweis [V-9] steht aktiv (quittierbar), Kopf ohne unzulässige Vermerke zu',
    aktiv(ART) && /Spannachsen \[V-9\]/.test(WARN.textContent) && KOPF.hidden===true
    && !geprueft(ART) && WP.RESULT.wandelement.validation.ungehaltene_steine.length>0);
  ok('[P-25] Fehler (nicht baubar) haben keinen Knopf — Versatz/Maß/Baubarkeit/[A-29]',
    /fehler\('⚠ Ungültiges Maß/.test(html) && /fehler\('⚠ Versatz-Verletzung/.test(html)
    && /fehler\('⚠ Wand strukturell nicht baubar/.test(html) && /fehler\('⚠ Spannblech unten \[A-29\]/.test(html));
  const fp0=fpAusHtml(ART);
  ok('[P-25] Fingerabdruck im Knopf = Fingerabdruck des Bausteins aus dem Wandelement',
    !!fp0 && fp0===PH.abdruckFuerArt(WP.RESULT.wandelement, ART));

  // Ohne Kürzel: benannt abgewiesen, nichts geschrieben.
  KZ.value='';
  klick({pruef:ART, fp:fp0});
  ok('[P-25] ohne Kürzel: benannt abgewiesen, kein Vermerk gespeichert, Hinweis bleibt aktiv',
    /Kürzel fehlt/.test(MSG.textContent) && !('pruefvermerke' in gespeichert()) && aktiv(ART)
    && KZ.getAttribute('aria-invalid')==='true');
  KZ.value='viel zu lang';
  klick({pruef:ART, fp:fp0});
  ok('[P-25] unzulässiges Kürzel: abgewiesen statt gekürzt',
    /zu lang|unzulässige Zeichen/.test(MSG.textContent) && !('pruefvermerke' in gespeichert()));

  // Markieren.
  KZ.value=' FB ';
  klick({pruef:ART, fp:fp0});
  const heute=PH.heute();
  const vm=gespeichert().pruefvermerke;
  ok('[P-25] markiert: Vermerk mit Art, Abdruck, Kürzel und heutigem Datum am Wandelement gespeichert',
    Array.isArray(vm) && vm.length===1 && vm[0].art===ART && vm[0].fingerabdruck===fp0
    && vm[0].kuerzel==='FB' && vm[0].datum===heute && MSG.textContent==='');
  ok('[P-25] markiert: Hinweis bleibt grau sichtbar mit „geprüft von FB am …“ und Knopf zum Aufheben',
    geprueft(ART) && WARN.innerHTML.includes('geprüft von FB am '+PH.datumText(heute))
    && /Spannachsen \[V-9\]/.test(WARN.textContent) && /data-pruef-auf="v9_ungehaltene_steine"/.test(WARN.innerHTML)
    && !aktiv(ART));
  ok('[P-25] der Vermerk ist ohne Seite lesbar (Geschossplan): pruefhinweise() meldet ihn als geprüft',
    PH.pruefhinweise(gespeichert()).some(h=>h.art===ART && h.vermerk && h.vermerk.kuerzel==='FB'));
  ok('[P-25] das Kürzel ist als Bedienvorliebe gemerkt (nicht in Planungsdaten)',
    store.pruefKuerzel()==='FB');

  // Speichern/Laden: frischer Seitenaufruf.
  KZ.value='';
  globalThis.window.__wpInit();
  ok('[P-25] nach dem Laden: weiterhin grau mit Kürzel/Datum, Kürzelfeld vorbelegt',
    geprueft(ART) && WARN.innerHTML.includes('geprüft von FB am') && KZ.value==='FB');
  // Bloßes Laden schreibt nichts um.
  ok('[P-25] Laden schreibt den Vermerk nicht um', JSON.stringify(gespeichert().pruefvermerke)===JSON.stringify(vm));

  // Unabhängiges Merkmal (Brandschutz) ändert die Wandgeometrie nicht — Vermerk bleibt gültig.
  BK.value='F30'; BK.dispatch('change');
  ok('[P-25] Brandschutz F30 ist keine Wandänderung im Sinne des Vermerks: bleibt geprüft',
    gespeichert().brandklasse==='F30' && geprueft(ART));
  BK.value='F0'; BK.dispatch('change');

  // Wand ändern: Höhe 2600 → 2800 ⇒ Befund/Geometrie anders ⇒ wieder aktiv.
  H.value='2800'; H.dispatch('input');
  ok('[P-25] Wand geändert (Höhe): Hinweis wieder AKTIV mit Knopf, nicht grau',
    WP.RESULT.wandelement.height_mm===2800 && aktiv(ART) && !geprueft(ART)
    && fpAusHtml(ART)!==fp0);
  ok('[P-25] … der alte Vermerk bleibt gespeichert (an den alten Stand gebunden), wirkt aber nicht',
    gespeichert().pruefvermerke.length===1 && gespeichert().pruefvermerke[0].fingerabdruck===fp0);
  // Zurück auf den geprüften Stand: derselbe Abdruck ⇒ wieder geprüft (deterministisch).
  H.value='2600'; H.dispatch('input');
  ok('[P-25] zurück auf den geprüften Stand: derselbe Fingerabdruck ⇒ wieder grau', geprueft(ART));

  // Eine weitere Spannachse ändert den Befund (andere ungehaltene Steine) ⇒ wieder aktiv.
  WP.setManualCols([1,8]);
  ok('[P-25] Hinweis geändert (andere ungehaltene Steine): wieder AKTIV', aktiv(ART) && !geprueft(ART));
  WP.setManualCols([1]);
  ok('[P-25] … und zurück: wieder geprüft', geprueft(ART));

  // Aufheben.
  klick({pruefAuf:ART});
  ok('[P-25] Prüfung aufheben: Hinweis wieder aktiv, Feld am Wandelement entfällt',
    aktiv(ART) && !geprueft(ART) && !('pruefvermerke' in gespeichert()));

  // Ursache weg ⇒ Hinweis verschwindet ganz (es gibt nichts zu prüfen).
  KZ.value='FB'; klick({pruef:ART, fp:fpAusHtml(ART)});
  WP.setManualCols(null);
  ok('[P-25] Ursache weg (Auto-Achsen): der [V-9]-Hinweis ist verschwunden',
    !/v9_ungehaltene_steine/.test(WARN.innerHTML) && !/Spannachsen \[V-9\]/.test(WARN.textContent));
  // Kürzelfeld nur, wenn es etwas zu quittieren gibt.
  ok('[P-25] Kopf (T114: nur unzulässige Vermerke) bleibt ohne solche zu',
    KOPF.hidden===true && document.getElementById('pruefUngueltig').textContent==='');

  // Ein unzulässiger gespeicherter Vermerk zählt nicht als Prüfung und wird benannt, nicht gelöscht.
  const wU=Object.assign(buildWall('Wand P25b',2000,2600,[]),{wandtyp:'ohne_wind',
    prestress:{...buildWall('x',2000,2600,[]).prestress, columns_grid:[1]},
    pruefvermerke:[{art:ART, fingerabdruck:'x', kuerzel:'', datum:'2026-13-40'}]});
  const idU=store.speichere('Wand P25b', wU); store.setzeAktiv(idU); globalThis.window.__wpInit();
  ok('[P-25] unzulässiger gespeicherter Vermerk: Hinweis aktiv, benannt, nicht gelöscht',
    aktiv(ART) && /unzulässig/.test(document.getElementById('pruefUngueltig').textContent)
    && document.getElementById('pruefKopf').hidden===false
    && store.holeElement(idU).wandelement.pruefvermerke.length===1);
  store.setzeAktiv(idA); globalThis.window.__wpInit();
}

// T114 Prüfleiste (Felix 18.12.2026): Zähler in der Statuszeile, Liste (#warns) aufklappbar,
// Warndreiecke in eigener Bildschirmschicht (#plSchicht, nicht im Zeichnungs-SVG), Quittieren im
// Fenster über dieselbe Logik (markiereGeprueft). Geprüfte zählen nicht mit.
{
  const LEISTE=document.getElementById('pruefLeiste'), WARN=document.getElementById('warns');
  const SCH=document.getElementById('plSchicht'), PLAN=document.getElementById('plan');
  const KZ=document.getElementById('pruefKuerzel'), POP=document.getElementById('plPop');
  const ART='v9_ungehaltene_steine';
  const zahl=kat=>{ const m=LEISTE.innerHTML.match(new RegExp('data-f="'+kat+'"[^>]*>(?:<svg[^]*?</svg>)?(?:<b>(\\d+)</b>)?')); return m?(+(m[1]||0)):null; };
  const wT=Object.assign(buildWall('Wand T114',2000,2600,[]),{wandtyp:'ohne_wind'});
  const idT=store.speichere('Wand T114', wT); store.setzeAktiv(idT); globalThis.window.__wpInit();
  ok('T114 Leiste: vier Zähler (mit „Hinweise“) + „alle“ (kein Zähler „Durchbrüche“), ohne Befund keine Zahl (leer, blass)',
    ['warn','hinw','info','man','alle'].every(k=>LEISTE.innerHTML.includes('data-f="'+k+'"'))
    && !LEISTE.innerHTML.includes('data-f="durch"') && !/Durchbrüche/.test(LEISTE.innerHTML)
    && zahl('warn')===0 && zahl('man')===0 && /pl-chip man null/.test(LEISTE.innerHTML));
  WP.setManualCols([1]);
  const nH=zahl('hinw');
  ok('T114 manuelle Spannachse: „manuell angepasst“ 1, [V-9] zählt als Prüfhinweis',
    zahl('man')===1 && nH>=1 && /Spannachsen manuell \(1\)/.test(WARN.textContent)
    && new RegExp('data-pruef="'+ART+'" data-fp=').test(WARN.innerHTML)
    && /data-kat="hinw"/.test(WARN.innerHTML) && /data-kat="man"/.test(WARN.innerHTML));
  ok('T114 Warndreieck für [V-9] in der Bildschirmschicht, nie im Zeichnungs-SVG',
    /class="pl-mk"/.test(SCH.innerHTML) && SCH.innerHTML.includes('color="#ea8a0a"')
    && !/pl-mk|pl-schicht/.test(PLAN.innerHTML));
  ok('T114 Liste zu, bis ein Zähler angeklickt ist',
    !/offen/.test(WARN.className) && WARN.getAttribute('data-filter')==='');
  LEISTE.dispatch('click',{target:{dataset:{f:'hinw'}}});
  ok('T114 Klick auf „Prüfhinweise“ klappt die Liste auf und merkt es (Bedienvorliebe)',
    /pl-liste offen/.test(WARN.className) && WARN.getAttribute('data-filter')==='hinw'
    && store.pruefleisteFilter()==='hinw' && /pl-chip hinw an/.test(LEISTE.innerHTML));
  globalThis.window.__wpInit();
  ok('T114 nach dem Neuladen bleibt die Liste auf', /pl-liste offen/.test(WARN.className));
  KZ.value='FB';
  WARN.dispatch('click',{target:{dataset:{pruef:ART, fp:WP.RESULT&&(WARN.innerHTML.match(new RegExp('data-pruef="'+ART+'" data-fp="([0-9a-f]+)"'))||[])[1]}}});
  ok('T114 quittiert: Prüfhinweis zählt nicht mehr, steht grau in der Liste, Dreieck grau',
    zahl('hinw')===nH-1 && new RegExp('class="ph ph-geprueft" data-art="'+ART+'"').test(WARN.innerHTML)
    && SCH.innerHTML.includes('color="#9ca3af"'));
  LEISTE.dispatch('click',{target:{dataset:{f:'hinw'}}});
  ok('T114 zweiter Klick auf denselben Zähler klappt zu', !/offen/.test(WARN.className) && store.pruefleisteFilter()==='');
  POP.hidden=true;
  WP.setManualCols(null);

  // Abnahme 18.12. (2) Zähler und Liste aus derselben Quelle. Fall aus Felix' Screenshot
  // (nachgebaut): Wand 0,375 m (Höhe hier 2,80 m statt 2,955 m ohne Ausgleichslage) mit Verzahnung am Wandanfang — der ℹ-Eintrag „Spannblech unten
  // unter Verzahnung entfällt“ wurde als Warnung gezählt, stand aber nicht in der Liste.
  const zeilen=kat=>(WARN.innerHTML.match(new RegExp('<div class="ph(?! ph-geprueft)[^"]*"[^>]*data-kat="'+kat+'"','g'))||[]).length;
  const gleich=()=>['warn','hinw','info','man'].every(k=>zahl(k)===zeilen(k));
  const wS=Object.assign(buildWall('Wand T114s',375,2800,[]),{wandtyp:'ohne_wind'});
  const idS=store.speichere('Wand T114s', wS); store.setzeAktiv(idS); globalThis.window.__wpInit();
  WP.interlocks.length=0; WP.interlocks.push({ g0:0, breite:1, start_parity:1 }); WP.renderInterlocks(); WP.run();
  ok('T114 Screenshot-Fall: ℹ der Verzahnung steht links, zählt nicht als Warnung',
    /Spannblech unten unter Verzahnung 1/.test(document.getElementById('interlockWarns').innerHTML)
    && zahl('warn')===zeilen('warn') && !/Spannblech unten unter Verzahnung/.test(WARN.innerHTML));
  // Felix 18.12. (Hinweise): das ℹ steht unter „Hinweise“ — gezählt = gelistet, Zeile kurz, kein
  // Knopf „geprüft“, Info-Icon am Wandfuß unter der Verzahnung; voller Wortlaut im Fenster.
  ok('T114 Hinweise: [A-32] gezählt und kurz gelistet, nicht quittierbar',
    zahl('info')>=1 && zahl('info')===zeilen('info')
    && /data-kat="info"[^>]*>.*Geteiltes Spannblech unten \(Verzahnung 1, Raster 0–1\)/.test(WARN.innerHTML)
    && !/data-kat="info"[^>]*>(?:(?!<\/div>).)*data-pl-quit/.test(WARN.innerHTML)
    && /stroke="#3b5f86"|class="pl-chip info/.test(LEISTE.innerHTML));
  { const iId=(WARN.innerHTML.match(/data-kat="info" data-id="([^"]+)"/)||[])[1];
    ok('T114 Hinweise: Info-Icon in der Schicht (Ort aus der Verzahnung)',
      !!iId && new RegExp('class="pl-mk" data-id="'+iId.replace(/[:.]/g,'\\$&')+'"[^>]*color="#3b5f86"').test(SCH.innerHTML)
      && /<circle cx="12" cy="12" r="9.5"\/>/.test(SCH.innerHTML));
    const t={dataset:{id:iId}, closest:sel=>sel==='[data-id]'?t:null};
    WARN.dispatch('click',{target:t});
    ok('T114 Hinweise: Fenster mit vollem Wortlaut, Titel „Hinweis“, ohne „geprüft“',
      /Hinweis$/.test(document.getElementById('plTitel').textContent)
      && /entfällt — dort liegt das Spannblech unten der Partnerwand/.test(document.getElementById('plText').textContent)
      && document.getElementById('plQuit').hidden===true && document.getElementById('plWarn').hidden===true);
    document.getElementById('plZu').dispatch('click'); }
  // Geteilte Spannpunkte (erfunden, Sicht gestellt): eindeutig zugeordnet → Hinweis; Zuordnung
  // offen (⚠, Fehler nach [N-7]) → Warnung. Beide an ihrer Achse verortet.
  { const S0=globalThis.window.SEMBLA.geteiltAusSpeicher, H0=globalThis.window.SEMBLA.spannpunktHinweis;
    globalThis.window.SEMBLA.spannpunktHinweis=MONT.spannpunktHinweis;
    globalThis.window.SEMBLA.geteiltAusSpeicher=(st,id,w)=>({...w, geteilte_spannpunkte:[
      {k:0, x_mm:62.5, partner_id:'x', partner_name:'Wand_B', partner_k:2, fuehrt:'selbst', doppelt:false, uebernommen:false},
      {k:2, x_mm:312.5, partner_id:'y', partner_name:'Wand_C', partner_k:0, fuehrt:null, doppelt:false, uebernommen:false}]});
    globalThis.window.__wpInit();
    WP.interlocks.length=0; WP.interlocks.push({ g0:0, breite:1, start_parity:1 }); WP.renderInterlocks(); WP.run();
    const zeile=re=>(WARN.innerHTML.match(new RegExp('<div class="ph[^"]*" data-kat="(\\w+)"[^>]*>(?:(?!<\\/div>).)*'+re))||[])[1];
    ok('T114 Hinweise: geteilter Spannpunkt (führt selbst) unter Hinweise, Zuordnung offen unter Warnungen',
      zeile('Geteilter Spannpunkt mit Wand_B')==='info' && zeile('Geteilter Spannpunkt mit Wand_C')==='warn'
      && gleich());
    globalThis.window.SEMBLA.geteiltAusSpeicher=S0; globalThis.window.SEMBLA.spannpunktHinweis=H0; globalThis.window.__wpInit(); }
  WP.setManualDc([...WP.deckenanschlusspunkte.map(p=>p.k)]);
  ok('T114 jeder gezählte Eintrag steht in der Liste (Warnungen, Prüfhinweise, manuell)', gleich() && zahl('man')===1);
  WP.interlocks.length=0; WP.renderInterlocks(); WP.setManualDc(null);

  // (3) „manuell angepasst“ markiert nur die von Auto abweichenden Achsen bzw. Punkte.
  store.setzeAktiv(idT); globalThis.window.__wpInit();
  if(store.pruefleisteFilter()) LEISTE.dispatch('click',{target:{dataset:{f:store.pruefleisteFilter()}}});
  const autoK=WP.wirksameCols.slice();
  const frei=[...Array(16).keys()].find(k=>k>0&&!autoK.includes(k));
  WP.setManualCols([...autoK, frei]);
  LEISTE.dispatch('click',{target:{dataset:{f:'man'}}});
  const kreise=()=>(SCH.innerHTML.match(/<circle [^>]*stroke="#6d28d9"/g)||[]).length;
  const ersterKreisX=()=>{ const m=SCH.innerHTML.match(/<circle cx="([\d.]+)"[^>]*stroke="#6d28d9"/); return m?+m[1]:null; };
  ok('T114 manuell: von den Spannachsen nur die zusätzlich gesetzte markiert (nicht alle)',
    autoK.length>=2 && kreise()===1);
  { const t={dataset:{id:'man:man_achsen'}, closest:sel=>sel==='[data-id]'?t:null};
    WARN.dispatch('click',{target:t});
    ok('T114 manuell: das Fenster nennt, was markiert ist (Abweichung von Auto)',
      /Abweichend von Auto: gesetzt bei/.test(document.getElementById('plText').textContent)
      && (SCH.innerHTML.match(/<circle [^>]*stroke="#2563eb"/g)||[]).length===1);
    document.getElementById('plZu').dispatch('click'); }
  WP.setManualCols(null);
  const autoDc=WP.deckenanschlusspunkte.map(p=>p.k), achsen=WP.wirksameCols;
  const ersatz=achsen.find(k=>!autoDc.includes(k)&&k>0&&k<15);
  WP.setManualDc([...autoDc.slice(1), ersatz].sort((a,b)=>a-b));
  ok('T114 manuell: Deckenanschluss — nur der von Hand gewählte Punkt markiert',
    autoDc.length>=2 && ersatz!=null && kreise()===1);
  WP.setManualDc(autoDc);
  ok('T114 manuell: Override = Auto ⇒ gezählt, aber nichts markiert', zahl('man')===1 && kreise()===0);
  WP.setManualDc(null);
  LEISTE.dispatch('click',{target:{dataset:{f:'man'}}});

  // (4) Knopf „geprüft“ bzw. „Prüfung aufheben“ direkt in der Zeile (jeder Filter, auch „alle“).
  WP.setManualCols([1]);
  LEISTE.dispatch('click',{target:{dataset:{f:'alle'}}});
  const idQ=(WARN.innerHTML.match(/data-pl-quit="([^"]+)"/)||[])[1];
  const zeileQ=()=>(WARN.innerHTML.match(new RegExp('<div class="[^"]*"[^>]*data-id="'+idQ+'">.*?</div>'))||[''])[0];
  const knopf=ds=>{ const t={dataset:ds, closest:sel=>/data-pl-/.test(sel)?t:null}; WARN.dispatch('click',{target:t}); };
  ok('T114 Liste „alle“: Zeile des Prüfhinweises trägt rechts den Knopf „geprüft“',
    !!idQ && /<span class="pl-rechts"><button[^>]*data-pl-quit="[^"]+"[^>]*>geprüft<\/button><\/span>/.test(zeileQ()));
  store.setzePruefKuerzel(''); KZ.value=''; POP.hidden=true;
  knopf({plQuit:idQ});
  ok('T114 Knopf ohne gespeichertes Kürzel: öffnet das Fenster zur Eingabe, nichts quittiert',
    POP.hidden===false && !/ph-geprueft/.test(zeileQ()));
  POP.hidden=true; store.setzePruefKuerzel('FB'); KZ.value='';
  const vorQ=zahl('hinw');
  knopf({plQuit:idQ});
  ok('T114 Knopf mit gespeichertem Kürzel: quittiert direkt (FB), Zähler sinkt, „Prüfung aufheben“ daneben',
    zahl('hinw')===vorQ-1 && /class="ph ph-geprueft"/.test(zeileQ())
    && /✓ geprüft von FB[^<]*<\/span><button[^>]*data-pl-auf="[^"]+"[^>]*>Prüfung aufheben<\/button>/.test(zeileQ()));
  knopf({plAuf:idQ});
  ok('T114 „Prüfung aufheben“ in der Zeile: Hinweis wieder offen', zahl('hinw')===vorQ && /data-pl-quit=/.test(zeileQ()));
  LEISTE.dispatch('click',{target:{dataset:{f:'alle'}}});
  POP.hidden=true; WP.setManualCols(null);
  store.setzeAktiv(idA); globalThis.window.__wpInit();
}

// Bugmeldung 23.11.2026: Durchbrüche in der obersten Lage → Geschossplan → zurück zur Wand lagen
// danach in Lage 1, waren nicht mehr bearbeitbar, und „Durchbrüche leeren“ wirkte nicht. Ursache:
// beim Laden wanderten gespeicherte `durchbruch`-Öffnungen in die Tür-/Fensterliste (ohne Lage)
// statt zurück in die Zellen `voids`. Geprüft wird über die ECHTE Speicherschicht und einen
// frischen Seitenaufruf (`__wpInit`), genau der Weg „Wand verlassen und wieder öffnen“.
{
  const DCL=()=>document.getElementById('durchClear').dispatch('click');
  const gesp=id=>store.holeElement(id).wandelement;
  const db=w=>(w.openings||[]).filter(o=>o.art==='durchbruch').map(o=>[o.g0,o.g1,o.l0,o.l1].join(','));
  const nurTF=w=>JSON.stringify((w.openings||[]).filter(o=>o.art!=='durchbruch'));
  const oeffne=id=>{ WP.voids.clear(); store.setzeAktiv(id); globalThis.window.__wpInit(); };

  // (a) Durchbruch in der obersten Lage, Spalten 3–4.
  const idDB=store.speichere('Wand DB', Object.assign(buildWall('Wand DB',2000,2600,[]),{wandtyp:'ohne_wind'}));
  oeffne(idDB);
  const TOP=WP.RESULT.wandelement.lagen-1;
  WP.toggleVoid(TOP,3); WP.toggleVoid(TOP,4);
  const soll=`3,5,${TOP},${TOP+1}`;
  ok('[DB-Lage] Durchbruch oberste Lage gespeichert', db(gesp(idDB)).join('|')===soll);
  const vorher=JSON.stringify(gesp(idDB));
  oeffne(idDB);                                                  // Wand verlassen und wieder öffnen
  ok('[DB-Lage] bloßes Laden schreibt nichts zurück', JSON.stringify(gesp(idDB))===vorher);
  ok('[DB-Lage] Zellen wiederhergestellt (gleiche Lage und Spalten)',
    WP.voids.size===2 && WP.voids.has(`${TOP},3`) && WP.voids.has(`${TOP},4`));
  ok('[DB-Lage] Tür-/Fensterliste zeigt den Durchbruch nicht',
    /Keine Öffnungen/.test(document.getElementById('ops').innerHTML));
  WP.run();                                                      // nächste Bedienung speichert
  ok('[DB-Lage] nach erneutem Speichern bleibt er in der obersten Lage', db(gesp(idDB)).join('|')===soll);
  WP.toggleVoid(TOP,4);                                          // weiter bearbeitbar
  ok('[DB-Lage] Zelle bleibt bearbeitbar', db(gesp(idDB)).join('|')===`3,4,${TOP},${TOP+1}`);
  DCL();
  ok('[DB-Lage] „Durchbrüche leeren“ entfernt ihn', db(gesp(idDB)).length===0 && WP.voids.size===0);

  // (b) Bereits verrutscht gespeicherte Wand (Durchbruch mit l0=0): erscheint als Zellen unten,
  // nichts wird erfunden, und Leeren entfernt ihn.
  const idV=store.speichere('Wand DBv', Object.assign(
    buildWall('Wand DBv',2000,2600,[new Opening(3,5,0,1,'durchbruch')]),{wandtyp:'ohne_wind'}));
  oeffne(idV);
  ok('[DB-Lage] verrutschter Altstand: Zellen unten, keine Tür',
    WP.voids.size===2 && WP.voids.has('0,3') && WP.voids.has('0,4')
    && /Keine Öffnungen/.test(document.getElementById('ops').innerHTML));
  DCL();
  ok('[DB-Lage] verrutschter Altstand: Leeren entfernt ihn', db(gesp(idV)).length===0);

  // (c) Tür und Fenster reisen bit-gleich mit, der Durchbruch daneben behält seine Lage.
  const ops=[new Opening(1,7,0,10,'tuer'), new Opening(9,13,4,10,'fenster'), new Opening(14,15,12,13,'durchbruch')];
  const idTF=store.speichere('Wand DBtf', Object.assign(buildWall('Wand DBtf',2000,2600,ops),{wandtyp:'ohne_wind'}));
  const tfVorher=nurTF(gesp(idTF));
  // Das Double leert per innerHTML keine angehängten Zeilen; mehrfaches Rendern wiederholt sie.
  const OPS=document.getElementById('ops'); OPS._kinder=[];
  oeffne(idTF);
  const zeilen=OPS._kinder.map(k=>k.innerHTML).join('\n');
  WP.run();
  ok('[DB-Lage] Tür/Fenster-Rundreise unverändert', nurTF(gesp(idTF))===tfVorher);
  ok('[DB-Lage] Durchbruch neben Tür/Fenster behält Lage', db(gesp(idTF)).join('|')==='14,15,12,13');
  ok('[DB-Lage] Liste zeigt nur Tür und Fenster',
    [...new Set(zeilen.match(/<b>[^<]*<\/b>/g)||[])].join()==='<b>Tür 1</b>,<b>Fenster 2</b>');
  DCL();
  ok('[DB-Lage] Leeren lässt Tür/Fenster stehen', db(gesp(idTF)).length===0 && nurTF(gesp(idTF))===tfVorher);

  oeffne(idA);
}

// Todoist 6j6JPP9qxC8m4CH5 (Felix 01.12.2026): bei aktivierter Ausgleichslage liessen sich in der
// obersten Steinreihe (Ausgleichslage, nicht 200 mm hoch) keine Durchbrüche platzieren — die
// Klickzellen reichten bis in die Ausgleichslage, `voidOpenings` filterte aber gegen die Zahl der
// REGULÄREN Lagen und verwarf die Zelle still. Fachlich gilt: die Ausgleichslage wird für
// Durchbrüche wie eine reguläre Lage behandelt (allein oder zusammenhängend mit Lagen darunter);
// Türen und Fenster bleiben unverändert auf die regulären Lagen begrenzt.
{
  const DCL=()=>document.getElementById('durchClear').dispatch('click');
  const gesp=id=>store.holeElement(id).wandelement;
  const db=w=>(w.openings||[]).filter(o=>o.art==='durchbruch').map(o=>[o.g0,o.g1,o.l0,o.l1].join(','));
  const oeffne=id=>{ WP.voids.clear(); store.setzeAktiv(id); globalThis.window.__wpInit(); };
  const H=document.getElementById('hgt'), AG=document.getElementById('ausgleich');
  const agSteine=w=>{ const b=BOM.semblaBom(w);
    return b.ausgleich_i2+b.ausgleich_i3+b.ausgleich_i2_sonder+b.ausgleich_i3_sonder; };

  const idAG=store.speichere('Wand DBag', Object.assign(buildWall('Wand DBag',2000,2600,[]),{wandtyp:'ohne_wind'}));
  oeffne(idAG);
  H.value='2570'; AG.value='an'; WP.run();
  const W0=WP.RESULT.wandelement, AGL=W0.lagen-1, K0=wandLagenKanten(W0);
  ok('[DB-AG] Vorbedingung: 12 reguläre Lagen + Ausgleichslage 170 mm (2400 … 2570)',
    W0.lagen===13 && AGL===12 && W0.courses[AGL].ausgleich===true
    && K0[AGL].unterkante_mm===2400 && K0[AGL].hoehe_mm===170);
  const agVorher=agSteine(W0);

  // Die Klickzelle der Ausgleichslage existiert im Durchbruch-Modus und deckt die reale Lage.
  WP.setEdit(true); WP.run();
  const zelle=document.getElementById('plan').innerHTML
    .match(new RegExp(`<rect class="cell" data-r="${AGL}" data-c="3" [^>]*height="([-\\d.]+)"`));
  ok('[DB-AG] Klickzelle der Ausgleichslage vorhanden, 170 mm × Maßstab hoch',
    !!zelle && Math.abs(+zelle[1]-170*WP.LASTDRAW.sc)<1e-9);
  WP.setEdit(false);

  // (a) Durchbruch NUR in der Ausgleichslage.
  WP.toggleVoid(AGL,3); WP.toggleVoid(AGL,4);
  ok('[DB-AG] Durchbruch allein in der Ausgleichslage wird gerechnet und gespeichert',
    db(WP.RESULT.wandelement).join('|')===`3,5,${AGL},${AGL+1}` && db(gesp(idAG)).join('|')===`3,5,${AGL},${AGL+1}`);
  ok('[DB-AG] … die Wand bleibt gültig (keine Fehlermeldung)',
    WP.RESULT.wandelement.height_mm===2570 && WP.RESULT.wandelement.lagen===13);
  ok('[DB-AG] … in der Ausgleichslage entfallen Kimmsteine (Stückliste)',
    agSteine(WP.RESULT.wandelement)<agVorher
    && !WP.RESULT.wandelement.courses[AGL].stones.some(st=>st.x0<5*GRID && st.x1>3*GRID));
  ok('[DB-AG] … reale Höhe des Durchbruchs = Resthöhe 170 mm (Lagenkanten), nicht 200 mm', (()=>{
    const o=WP.RESULT.wandelement.openings.find(x=>x.art==='durchbruch'), K=wandLagenKanten(WP.RESULT.wandelement);
    return K[o.l1-1].oberkante_mm-K[o.l0].unterkante_mm===170; })());

  // (b) zusammenhängend über Ausgleichslage + die Lage darunter (eine Spalte weiter rechts).
  WP.toggleVoid(AGL-1,6); WP.toggleVoid(AGL,6);
  ok('[DB-AG] Durchbruch über Ausgleichslage + Lage darunter ist EIN Durchbruch',
    db(gesp(idAG)).sort().join('|')===[`3,5,${AGL},${AGL+1}`,`6,7,${AGL-1},${AGL+1}`].sort().join('|'));
  ok('[DB-AG] … reale Höhe 200 + 170 = 370 mm', (()=>{
    const o=WP.RESULT.wandelement.openings.find(x=>x.art==='durchbruch'&&x.g0===6), K=wandLagenKanten(WP.RESULT.wandelement);
    return K[o.l1-1].oberkante_mm-K[o.l0].unterkante_mm===370 && K[o.l0].unterkante_mm===2200; })());

  // (c) Speichern/Laden: Wand verlassen und wieder öffnen.
  const vorher=JSON.stringify(gesp(idAG));
  oeffne(idAG);
  ok('[DB-AG] Laden: Höhe, Flag und Zellen der Ausgleichslage wiederhergestellt',
    H.value==='2570' && AG.value==='an' && WP.voids.size===4
    && [`${AGL},3`,`${AGL},4`,`${AGL-1},6`,`${AGL},6`].every(k=>WP.voids.has(k)));
  ok('[DB-AG] bloßes Laden schreibt nichts zurück', JSON.stringify(gesp(idAG))===vorher);
  WP.run();
  ok('[DB-AG] nach erneutem Speichern bleiben beide Durchbrüche erhalten',
    db(gesp(idAG)).sort().join('|')===[`3,5,${AGL},${AGL+1}`,`6,7,${AGL-1},${AGL+1}`].sort().join('|'));
  DCL();
  ok('[DB-AG] „Durchbrüche leeren“ entfernt auch die in der Ausgleichslage',
    db(gesp(idAG)).length===0 && WP.voids.size===0 && agSteine(gesp(idAG))===agVorher);

  // (d) Türen und Fenster bleiben auf die REGULÄREN Lagen begrenzt (unverändert).
  WP.addOpening('tuer'); const tuerVorh=WP.RESULT.wandelement.openings.filter(o=>o.art==='tuer');
  ok('[DB-AG] Tür reicht unverändert nicht in die Ausgleichslage',
    tuerVorh.length===1 && tuerVorh[0].l1<=AGL);
  WP.applyWand(gesp(idAG)); WP.run();

  // (e) Ausgleichslage deaktiviert (Rasterhöhe): unverändert — oberste reguläre Lage geht,
  // eine Zelle jenseits der Wandhöhe wird weiterhin verworfen.
  WP.voids.clear(); H.value='2600'; AG.value='aus'; WP.run();
  const TOP=WP.RESULT.wandelement.lagen-1;
  WP.toggleVoid(TOP,3); WP.toggleVoid(TOP+1,5);
  ok('[DB-AG] ohne Ausgleichslage: oberste Lage wie bisher, nichts über der Wandhöhe',
    TOP===12 && db(gesp(idAG)).join('|')===`3,4,${TOP},${TOP+1}`);
  DCL();
  oeffne(idA);
}

// ---------------------------------------------------------------------------
// [L-3] Zwei Tabs (Felix 07.12.2026, „Hinweis erklären“): Modul 1 und der Geschossplan sind
// gleichzeitig offen; im Geschossplan wird die Länge geändert (3125 → 3250 mm). Nachgebaut,
// keine Kundendaten. Früher lud Modul 1 nur bei Wechsel der aktiven Wand nach und schrieb bei
// der nächsten Bedienung den alten Stand (3125 mm) zurück.
{
  const idT=store.speichere('Tabwand', Object.assign(buildWall('Tabwand',3125,2600,[]),{wandtyp:'mit_wind'}));
  store.setzeAktiv(idT); globalThis.window.__wpInit();
  const hint=()=>document.getElementById('saveHint').textContent;
  ok('[L-3/Tabs] Ausgang: Modul 1 zeigt 3,125 m', document.getElementById('len').value==='3.125');
  // „Anderer Tab“: schreibt direkt in den localStorage (ohne die Hörer dieses Tabs) …
  const fremdSchreiben=(mm)=>{
    const map=JSON.parse(localStorage.getItem('sembla:elemente'));
    map[idT].wandelement=Object.assign(buildWall('Tabwand',mm,2600,[]),{wandtyp:'mit_wind',name:map[idT].wandelement.name});
    map[idT].geaendert=new Date().toISOString();
    localStorage.setItem('sembla:elemente', JSON.stringify(map));
  };
  // … und der Browser meldet das per storage-Ereignis.
  fremdSchreiben(3250);
  globalThis.window.dispatch('storage',{key:'sembla:elemente'});
  ok('[L-3/Tabs] Änderung im anderen Tab ⇒ Modul 1 lädt sofort neu (3,250 m)',
    document.getElementById('len').value==='3.250' && WP.RESULT.wandelement.length_mm===3250);
  ok('[L-3/Tabs] … und sagt es kurz', /anderen Tab geändert/.test(hint()) && /neu geladen/.test(hint()));
  ok('[L-3/Tabs] bloßes Neuladen schreibt nichts zurück',
    store.holeElement(idT).wandelement.length_mm===3250);
  // Eine Bedienung danach speichert auf dem NEUEN Stand.
  const bk=document.getElementById('brandklasse'); bk.value='F30'; bk.dispatch('change');
  ok('[L-3/Tabs] nächste Bedienung speichert mit der Plan-Länge 3250 mm',
    store.holeElement(idT).wandelement.length_mm===3250 && store.holeElement(idT).wandelement.brandklasse==='F30');
  // Ereignis verpasst (z. B. eingefrorener Tab): die Stand-Prüfung beim Speichern greift.
  fremdSchreiben(3375);
  bk.value='F0'; bk.dispatch('change');
  ok('[L-3/Tabs] ohne Ereignis: veralteter Stand wird NICHT zurückgespeichert',
    store.holeElement(idT).wandelement.length_mm===3375);
  ok('[L-3/Tabs] … stattdessen neu geladen und gemeldet',
    document.getElementById('len').value==='3.375' && /anderen Tab geändert/.test(hint()));
  bk.value='F30'; bk.dispatch('change');
  ok('[L-3/Tabs] danach wird wieder normal gespeichert',
    store.holeElement(idT).wandelement.brandklasse==='F30' && store.holeElement(idT).wandelement.length_mm===3375
  );
  // Eigene Schreibvorgänge (Eingaben in diesem Tab) lösen kein Neuladen aus.
  document.getElementById('saveHint').textContent='MARKE';
  store.mergeEingaben('planung', { notiz_test: 1 });
  globalThis.window.dispatch('storage',{key:'sembla:elemente'});
  ok('[L-3/Tabs] Änderung nur an `eingaben` ⇒ kein Neuladen', hint()==='MARKE');
}

// Issue #6 (M1): ohne aktives Wandelement legt Modul 1 KEINS an, sondern verweist auf Modul 0.
const anzahlVorher=store.listeElemente().length;
store.setzeAktiv(null);
ok('ohne aktives Element: leere Vorschau + Verweis auf Modul 0',
  !WP.RESULT && /Kein aktives Wandelement/.test(document.getElementById('plan').innerHTML)
  && /Start/.test(document.getElementById('saveHint').textContent));
// Issue #63: im echten Leerzustand darf keine irrefuehrende Zuschnittlegende stehenbleiben.
ok('[#63] Leerzustand: Legendenbereich ist leer', zleg()==='');
document.getElementById('hgt').value='3000'; document.getElementById('hgt').dispatch('input');
ok('ohne aktives Element: keine stille Neuanlage', store.listeElemente().length===anzahlVorher && !WP.RESULT);
ok('ohne aktives Element: keine Produktauswahl möglich', (()=>{
  document.getElementById('prodRollen').dispatch('change',{target:{dataset:{prolle:'i3',pid:'stein-i3'},checked:true}});
  return store.holeProdukte(1, idExt).rollen.i3===undefined; })());

// ---------------------------------------------------------------------------
// [G-20] Durchbruch-Grenzwerte (Felix Bauroth 01.12.2026): je Verstoß ein quittierbarer
// Prüfhinweis in der Warnliste (kein Fehler); der Vermerk steht am Wandelement und ist ohne Seite
// lesbar (Geschossplan). Regel nur in sembla-durchbruch.js. Synthetische Wand.
// ---------------------------------------------------------------------------
{
  const PH=await import("../../docs/shared/sembla-pruefhinweise.js");
  // [G-22] (02.12.2026): ein Durchbruch mit Steinen darüber trägt zusätzlich „nicht oben offen“ —
  // dieser Block prüft nur die [G-20]-Hinweise.
  const G20=w=>PH.durchbruchHinweise(w).filter(h=>h.regel==='G-20');
  const WARN=document.getElementById('warns'), KZ=document.getElementById('pruefKuerzel');
  const idD=store.speichere('Wand G20', Object.assign(buildWall('Wand G20',2000,2600,[]),{wandtyp:'ohne_wind'}));
  store.setzeAktiv(idD); globalThis.window.__wpInit();
  const gespeichert=()=>store.holeElement(idD).wandelement;
  ok('[G-20] Wand ohne Durchbruch: kein Durchbruch-Hinweis', !/\[G-20\]/.test(WARN.textContent));
  // Durchbruch in Feld 1 (Raster 1–2), Lage 1: Randabstand 1 Feld < 3.
  WP.toggleVoid(0,1);
  const hs=G20(WP.RESULT.wandelement);
  ok('[G-20] Durchbruch am Wandanfang: genau ein Verstoß (Rand)', hs.length===1 && hs[0].daten.regel==='rand');
  ok('[G-20] Warnliste nennt Durchbruch, Position und Regel mit Maß',
    WARN.textContent.includes('Durchbruch [G-20] Raster 1–2, Lage 1: Abstand zum Wandanfang 1 Feld (125 mm) — mindestens 3 Felder (375 mm).'));
  const art=hs[0].art;
  ok('[G-20] Prüfhinweis mit Knopf „geprüft“ (kein Fehler), Abdruck = Baustein',
    WARN.innerHTML.includes('data-pruef="'+art+'" data-fp="'+hs[0].fingerabdruck+'"'));
  ok('[G-20] Durchbruch im gespeicherten Wandelement: Geschossplan liest denselben offenen Befund',
    G20(gespeichert()).length===1 && !G20(gespeichert())[0].vermerk);
  // Zweiter Durchbruch in einer ANDEREN Lage, waagerecht 1 Feld daneben ⇒ zusätzlich Abstand.
  WP.toggleVoid(4,3);
  const hs2=G20(WP.RESULT.wandelement);
  ok('[G-20] zweiter Durchbruch in anderer Lage, 1 Feld daneben ⇒ Abstand-Verstoß zusätzlich',
    hs2.map(h=>h.daten.regel).sort().join()==='abstand,rand'
    && /Durchbrüche \[G-20\] Raster 1–2, Lage 1 und Raster 3–4, Lage 5: waagerechter lichter Abstand 1 Feld/.test(WARN.textContent));
  // Quittieren: genau dieser eine Hinweis.
  KZ.value='FB';
  WARN.dispatch('click',{target:{dataset:{pruef:art, fp:hs2.find(h=>h.art===art).fingerabdruck}}});
  const hg=G20(gespeichert());
  ok('[G-20] „geprüft“ quittiert genau diesen Hinweis, gespeichert am Wandelement',
    hg.find(h=>h.art===art).vermerk?.kuerzel==='FB' && hg.filter(h=>!h.vermerk).length===1
    && new RegExp('class="ph ph-geprueft" data-art="'+art.replace(/[+]/g,'\\+')+'"').test(WARN.innerHTML));
  WP.toggleVoid(4,3); WP.toggleVoid(0,1);
  ok('[G-20] Durchbrüche entfernt ⇒ keine Durchbruch-Hinweise mehr', !/\[G-20\]/.test(WARN.textContent));
}


// ---------------------------------------------------------------------------
// [G-22]/[A-34] Steg zwischen oben offenen Durchbrüchen (Felix Bauroth 02.12.2026): 2 Felder =
// Fehler ohne Knopf (kein [G-20]-Abstandshinweis daneben), 5 Felder = quittierbarer Hinweis,
// Durchbruch mit Steinen darüber = Hinweis „nicht oben offen“. Synthetische Wand 2500 × 2600 mm
// (20 Felder, 13 Lagen; oberste Lage = Zeile 12).
// ---------------------------------------------------------------------------
{
  const PH=await import("../../docs/shared/sembla-pruefhinweise.js");
  const WARN=document.getElementById('warns');
  const idS=store.speichere('Wand G21', Object.assign(buildWall('Wand G21',2500,2600,[]),{wandtyp:'ohne_wind'}));
  store.setzeAktiv(idS); globalThis.window.__wpInit();
  const zellen=(c0,c1,r)=>{ for(let c=c0;c<c1;c++) WP.toggleVoid(r,c); };
  zellen(3,6,12); zellen(8,11,12);        // A [3,6), B [8,11): Steg 2 Felder
  ok('[G-22] Steg 2 Felder: Wand nicht baubar', WP.RESULT.wandelement.validation.buildable===false);
  ok('[G-22] Steg 2 Felder: Fehler in der Warnliste, ohne Knopf „geprüft“',
    /Steg \[G-22\] zwischen den Durchbrüchen Raster 3–6, Lage 13 und Raster 8–11, Lage 13: 2 Felder \(250 mm\) — nicht baubar/.test(WARN.textContent)
    && !/data-pruef="g22_steg_zwei_felder/.test(WARN.innerHTML));
  ok('[G-22] Steg 2 Felder: kein doppelter [G-20]-Abstandshinweis', !/\[G-20\]/.test(WARN.textContent));
  ok('[G-22] Steg 2 Felder: keine allgemeine Segment-Meldung', !/ungültige Vorspann-Segmente/.test(WARN.textContent));
  zellen(8,11,12); zellen(11,14,12);      // B nach [11,14): Steg 5 Felder
  const hs=PH.durchbruchHinweise(WP.RESULT.wandelement).filter(h=>h.regel==='G-22');
  ok('[G-22] Steg 5 Felder: genau ein quittierbarer Hinweis „I2 am Durchbruch“',
    hs.length===1 && /I2 am Durchbruch, Durchbruch verschieben/.test(WARN.textContent)
    && WARN.innerHTML.includes('data-pruef="'+hs[0].art+'" data-fp="'+hs[0].fingerabdruck+'"')
    && WP.RESULT.wandelement.validation.buildable===true);
  zellen(11,14,12); zellen(3,6,12); zellen(5,8,6);   // nur ein Durchbruch mit Steinen darüber
  ok('[G-22] Durchbruch mit Steinen darüber: Hinweis „nicht oben offen – nicht geregelt“',
    /Durchbruch \[G-22\] Raster 5–8, Lage 7: Durchbruch nicht oben offen – nicht geregelt/.test(WARN.textContent));
  zellen(5,8,6);
  ok('[G-22] Durchbrüche entfernt ⇒ keine [G-22]-Hinweise mehr', !/\[G-22\]/.test(WARN.textContent));
}

// ---------------------------------------------------------------------------
// [D-3] Höhe/Brüstung der Öffnungen als Kette am linken Wandrand (Felix 07.12.2026, wie Modul 7)
// und einheitliches Türkis; Staffelung in Maßgrau.
// ---------------------------------------------------------------------------
{
  const svg=()=>document.getElementById('plan').innerHTML;
  const TK=OEF.OEFFNUNG_FARBE;
  const zeig=(w)=>{ const id=store.speichere(w.name, w); store.setzeAktiv(id); WP.applyWand(w); WP.run(); };
  // Tür (Lage 0–10) überlappt das Fenster (Lage 5–9): zwei Ketten.
  zeig(Object.assign(buildWall('Wand OE',4000,2400,
    [new Opening(2,8,0,10,'tuer'), new Opening(12,18,5,9,'fenster')]),{wandtyp:'ohne_wind'}));
  const LD=WP.LASTDRAW, t=svg();
  const grp=(/<g class="oeffnung-hoehen"[\s\S]*?<\/g><\/g>/.exec(t)||[''])[0];
  ok('[D-3] Modul 1: Tür und Fenster überlappen ⇒ zwei Höhenketten', /data-ketten="2"/.test(grp)
    && (grp.match(/<g class="kette" /g)||[]).length===2);
  ok('[D-3] Modul 1: linker Rand je Kette 16 px breiter', LD.padL===LD.pad+2*16);
  const vert=[...grp.matchAll(/<line x1="([-\d.]+)" y1="([-\d.]+)" x2="\1" y2="([-\d.]+)" stroke="([^"]+)" stroke-width="1"\/>/g)]
    .filter(m=>m[4]===TK).map(m=>+m[1]);
  const xs=[...new Set(vert)].sort((a,b)=>b-a);
  ok('[D-3] Modul 1: Ketten außen neben der Gesamthöhe, gestaffelt (−40, −56 px ab Wandkante)',
    xs.length===2 && xs[0]===LD.padL-24-16 && xs[1]===LD.padL-24-32 && xs[1]-12>0);
  const texte=[...grp.matchAll(/>([\d,]+ cm)<\/text>/g)].map(m=>m[1]).sort();
  ok('[D-3] Modul 1: Kettenmaße Tür 200 cm | Fenster Brüstung 100 cm, Höhe 80 cm',
    JSON.stringify(texte)===JSON.stringify(['100 cm','200 cm','80 cm']));
  ok('[D-3] Modul 1: gestrichelte Hilfslinien vom Öffnungsrand (Wandunterkante ausgenommen)',
    (grp.match(/class="hilfslinie"/g)||[]).length===3);
  const inWand=[...t.matchAll(/<line x1="([-\d.]+)" y1="[-\d.]+" x2="([-\d.]+)" y2="[-\d.]+" stroke="([^"]+)" stroke-width="1"\/>/g)]
    .some(m=>m[3]===TK && +m[1]===+m[2] && +m[1]>LD.padL);
  ok('[D-3] Modul 1: keine Höhenmaße mehr in der Wandfläche', !inWand);
  ok('[D-3] Modul 1: Breite bleibt über der Öffnung (türkis, 75 cm)',
    /fill="#0e9aa7" text-anchor="middle">75 cm<\/text>/.test(t));
  ok('[D-3] Modul 1: Umriss und Beschriftung der Öffnung im Türkis, kein altes Türkis/Orange',
    t.includes(`fill="#fff" stroke="${TK}" stroke-width="1.5"`) && !/#14b8c6|#c9461c/.test(t));
  // Bemaßung aus: keine Kette, Rand wie zuvor.
  const dimEl=document.getElementById('showDim');
  dimEl.checked=false; dimEl.dispatch('change');
  ok('[D-3] Modul 1: Bemaßung aus ⇒ keine Kette, kein Zusatzrand',
    !/oeffnung-hoehen/.test(svg()) && WP.LASTDRAW.padL===WP.LASTDRAW.pad);
  dimEl.checked=true; dimEl.dispatch('change');
  // Ohne Öffnungen, mit Staffelung: kein Zusatzrand, Staffelungsmaße in Maßgrau.
  zeig(Object.assign(buildWall('Wand ST',3000,2600,[],null,null,
    [{x0_mm:1500,x1_mm:3000,height_mm:2000}]),{wandtyp:'ohne_wind'}));
  ok('[D-3] Modul 1: ohne Öffnungen kein Zusatzrand und keine Kette',
    !/oeffnung-hoehen/.test(svg()) && WP.LASTDRAW.padL===WP.LASTDRAW.pad);
  ok('[D-3] Modul 1: Staffelungsmaße in Maßgrau statt Petrol',
    !svg().includes('#0a7f8c') && /fill="#46505e" text-anchor="middle">150 cm<\/text>/.test(svg()));
}

// ---------------------------------------------------------------------------
// [D-3] Untere Maßketten unter den Ausgleichspunktmarken (Felix 07.12.2026: „Untere Maßkette
// kollidiert mit Ausgleichsblechmarkierungen. Maßkette analog zur Seite etwas nach unten“).
// ---------------------------------------------------------------------------
{
  const svg=()=>document.getElementById('plan').innerHTML;
  const zeig=(w)=>{ const id=store.speichere(w.name, w); store.setzeAktiv(id); WP.applyWand(w); WP.run(); };
  zeig(Object.assign(buildWall('Wand AGK',4000,2400,
    [new Opening(4,10,0,10,'tuer'), new Opening(18,24,5,9,'fenster')]),{wandtyp:'ohne_wind'}));
  const LD=WP.LASTDRAW, bot0=LD.pad+LD.hPx;
  const marken=t=>[...t.matchAll(/<polygon points="([^"]+)" fill="[^"]+"\/>/g)]
    .map(m=>m[1].split(/[ ,]/).map(Number)).filter(p=>p.length===6&&Math.abs(p[1]-(bot0+4))<1e-9);
  const waag=t=>[...t.matchAll(/<line x1="[-\d.]+" y1="([-\d.]+)" x2="[-\d.]+" y2="\1" stroke="(?:#46505e|#0e9aa7)" stroke-width="1"\/>/g)]
    .map(m=>+m[1]).filter(y=>y>bot0);
  const kasten=t=>[...t.matchAll(/<rect x="[-\d.]+" y="([-\d.]+)" width="[-\d.]+" height="11" rx="1.5"/g)]
    .map(m=>+m[1]).filter(y=>y>bot0-12);
  const t=svg(), M=marken(t), mU=Math.max(...M.map(p=>p[3]));
  ok('[D-3] untere Ketten: Prüfwand hat Ausgleichspunktmarken unter dem Spannblech unten', M.length>=3);
  ok('[D-3] untere Ketten: fest bei +36 (Wandkante → Öffnung) und +52 px (Gesamtbreite)',
    JSON.stringify([...new Set(waag(t))].sort((a,b)=>a-b))===JSON.stringify([bot0+36,bot0+52]));
  ok('[D-3] untere Ketten: keine Maßlinie und keine Maßzahl in der Zone der Marken',
    waag(t).every(y=>y>mU) && kasten(t).every(y=>y>mU));
  ok('[D-3] untere Ketten: gestrichelte Hilfslinie je Öffnungsrand von der Wandunterkante',
    (t.match(new RegExp(`class="hilfslinie" x1="[-\\d.]+" y1="${bot0}" x2="[-\\d.]+" y2="${bot0+39}"`,'g'))||[]).length===2);
  ok('[D-3] untere Ketten: unterer Rand 14 px breiter, nichts unten abgeschnitten',
    LD.padB===LD.pad+14 && LD.vbH===Math.round(LD.hPx+LD.pad+LD.padB) && bot0+52+3<=LD.vbH);
  // Editor offen: Griffe und ihre Beschriftung (bis Wandunterkante + 24) bleiben über der Kette.
  WP.setAgEdit(true); WP.run();
  const te=svg();
  const edY=[...te.matchAll(/<text x="[-\d.]+" y="([-\d.]+)" font-size="9" fill="[^"]+" text-anchor="middle">[\d,]+<\/text>/g)]
    .map(m=>+m[1]).filter(y=>y>bot0&&y<bot0+30);
  ok('[D-3] untere Ketten: im Ausgleichspunkt-Editor liegt die Beschriftung der Griffe über der ersten Maßzahl',
    edY.length>=3 && Math.max(...edY)+2<Math.min(...kasten(te)));
  WP.setAgEdit(false); WP.run();
  // Ohne Ausgleichspunkte: derselbe Abstand (einheitlich, ruhiger Plan).
  zeig(Object.assign(buildWall('Wand AGK2',2000,2400,[new Opening(4,10,0,10,'tuer')]),{wandtyp:'ohne_wind'}));
  WP.RESULT.wandelement.ausgleichspunkte=[]; document.getElementById('showDim').dispatch('change');   // nur neu zeichnen
  const b2=WP.LASTDRAW.pad+WP.LASTDRAW.hPx;
  ok('[D-3] untere Ketten: ohne Ausgleichspunkte gleicher Abstand',
    JSON.stringify([...new Set(waag(svg()).filter(y=>y>b2))].sort((a,b)=>a-b))===JSON.stringify([b2+36,b2+52]));
  // Bemaßung aus: unterer Rand wie zuvor.
  const dimEl=document.getElementById('showDim');
  dimEl.checked=false; dimEl.dispatch('change');
  ok('[D-3] untere Ketten: Bemaßung aus ⇒ kein Zusatzrand unten', WP.LASTDRAW.padB===WP.LASTDRAW.pad);
  dimEl.checked=true; dimEl.dispatch('change');
}

// ---- Korrekturrunde 6 (Felix 14.12.2026): Eingabe am Wandende widerspricht dem Geschoss ----
// Zwei Wände im Geschoss, P stößt rechts stumpf an Q. P sagt rechts „Rohbau“ → nur Hinweis.
{
  const prj=store.fuegeProjektHinzu('Projekt K6', { gebaeude:'Haus K6', geschoss:'EG', hoehe_mm:2600 });
  const gsK6=prj.gebaeude[0].geschosse[0].id;
  const idP=store.speichere('K6 P', buildWall('K6 P',2000,2600,[]));
  const idQ=store.speichere('K6 Q', buildWall('K6 Q',1000,2600,[]));
  store.verorteWand(idP, gsK6, { lage:{ start_mm:{ x:0, y:62.5 }, richtung:'x', laenge_grid:16 } });
  store.verorteWand(idQ, gsK6, { lage:{ start_mm:{ x:2000, y:62.5 }, richtung:'x', laenge_grid:8 } });
  store.setzeAktiv(idP); globalThis.window.__wpInit();
  const $$=id=>document.getElementById(id);
  ok('K6 ohne Angabe am Wandende: kein Widerspruchs-Hinweis', !/Eingabe „/.test($$('fugeHinweis').textContent));
  const vorher=JSON.stringify(store.aktivesWandelement().bom);
  $$('bauteilRechts').value='rohbau'; $$('bauteilRechts').dispatch('change');
  ok('K6 „Rohbau“, im Geschoss stumpf SEMBLA-Wand: Hinweis in Modul 1',
    /⚠ Rechts: Eingabe „Rohbau“, im Geschoss schließt hier aber SEMBLA-Wand \S+ stumpf an — bitte prüfen\./.test($$('fugeHinweis').textContent));
  ok('K6 nur Hinweis: Eingabe bleibt „Rohbau“, Beschriftung „Rohbau“, Stückliste unverändert',
    store.aktivesWandelement().anschlussbauteile.rechts==='rohbau'
    && /data-seite="rechts"[^>]*>Rohbau</.test($$('plan').innerHTML)
    && JSON.stringify(store.aktivesWandelement().bom)===vorher);
  $$('bauteilRechts').value='sembla'; $$('bauteilRechts').dispatch('change');
  ok('K6 Eingabe SEMBLA-Wand: kein Widerspruch', !/Eingabe „/.test($$('fugeHinweis').textContent));
  $$('bauteilRechts').value=''; $$('bauteilRechts').dispatch('change');
}

let fail=0; for(const [n,c] of checks){ console.log((c?'  ok  ':'FAIL  ')+n); if(!c)fail++; }
console.log(`\n${checks.length-fail}/${checks.length} ok`); process.exit(fail?1:0);
