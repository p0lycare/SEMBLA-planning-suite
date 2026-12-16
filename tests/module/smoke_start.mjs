// Smoke-Test Modul 0 (docs/index.html): prueft die echte Startseiten-Logik gegen einen
// DOM-/localStorage-Mock. Modul 0 hat — anders als die uebrigen Module — nur ein
// <script type="module">; der Test entfernt daher die import-Zeilen und reicht dieselben
// Bindungen (store/buildWall/…) als Funktionsargumente hinein. Der ausgefuehrte Code ist
// unveraendert der der Produktoberflaeche.
//
// Schwerpunkte:
//  - Ownership des Wandtyps (Issue #6) — er wird beim Anlegen HIER gewaehlt und landet
//    am Wandelement.
//  - Bauteilkatalog (Issue #21) — Anlegen/Bearbeiten/Duplizieren/Loeschen einzelner
//    Produkte (v. a. Gewindestangen, Latten, Platten) und separater Katalogimport/-export.
//    Alles ueber die echten Bedienelemente der Startseite. Nur synthetische Fantasiedaten.
//  - Issue #35 — Modul 0 ist ALLEINIGER Pflegeort fuer Produkte und Preise und hat KEINE
//    wand-/projektbezogene Produktauswahl mehr ([P-13]); die frueheren zentralen Freigaben
//    sind unwirksamer Altbestand und werden nur noch sichtbar gemeldet ([P-15]).

import { readFileSync } from "node:fs";

// --- Polyfills ------------------------------------------------------------
class MemStorage {
  constructor(){ this.m = new Map(); }
  getItem(k){ return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k,v){ this.m.set(k, String(v)); }
  removeItem(k){ this.m.delete(k); }
}
globalThis.localStorage = new MemStorage();
// `location` ist Teil des Doubles, damit die echten Navigationspfade des Moduls
// („In Modul 1 planen", „Geschoss öffnen") prueffbar sind statt im catch zu landen.
globalThis.window = { addEventListener(){}, location: { href: '' } };

// Echte scrollIntoView-Aufrufe am gerenderten Datensatz (Import-Feedback, Issue #28).
const scrollAufrufe = [];
class El {
  constructor(id){ this.id=id; this.value=''; this.textContent=''; this._h=''; this.className='';
    this.hidden=false; this.checked=false; this.style={}; this.dataset={}; this.listeners={}; this.files=[];
    // #144/#145: der Accessibility-Baustein setzt und liest echte Attribute und fuehrt
    // den Fokus. Beides gehoert deshalb ins Double, statt die Pruefung zu umgehen.
    this.attrs={}; this.isConnected=true; }
  setAttribute(n,v){ this.attrs[n]=String(v); }
  getAttribute(n){ return Object.prototype.hasOwnProperty.call(this.attrs,n) ? this.attrs[n] : null; }
  removeAttribute(n){ delete this.attrs[n]; }
  focus(){ document.activeElement = this; }
  addEventListener(e,f){ (this.listeners[e]||(this.listeners[e]=[])).push(f); }
  // Rueckgabewert des letzten Hoerers durchreichen (async-Hoerer: Promise abwarten).
  dispatch(e,ev){ let r; (this.listeners[e]||[]).forEach(f=>{ r=f(ev||{target:this}); }); return r; }
  get innerHTML(){ return this._h; } set innerHTML(v){ this._h=v; }
  querySelectorAll(){ return this._sel || []; }   // _sel: vom Test gestellte Treffer (Export-Haekchen)
  /** Sucht im gerenderten Markup — nur was der Produktcode braucht ('tr.neu', 'svg').
   *  Der Treffer ist ein echtes Element-Double: sein scrollIntoView wird protokolliert. */
  querySelector(sel){
    // Geschossplan (C3): das gerenderte SVG samt Position im Fenster. Die Buehne
    // liegt im Test bei 0/0, damit Klickkoordinaten direkt Bildpixel sind.
    if (sel === 'svg') {
      return this._h.includes('<svg') ? { getBoundingClientRect: () => ({ left: 0, top: 0 }) } : null;
    }
    if (sel !== '.knoten.wand.neu') return null;
    const m = /<div class="knoten wand[^"]*\bneu\b[^"]*" data-wand="([^"]+)">/.exec(this._h);
    if (!m) return null;
    return { dataset:{ wand:m[1] },
             scrollIntoView(opts){ scrollAufrufe.push({ id:m[1], opts }); } };
  }
  closest(){ return null; }
  click(){}                                       // echtes <a>: der Katalogexport ruft es
  remove(){}
}
let letzterAnker = null;                          // zuletzt erzeugtes <a> (Download pruefen)
const document = {
  _e:{},
  getElementById(id){ let e=this._e[id]; if(!e) e=this._e[id]=new El(id); return e; },
  createElement(){ letzterAnker = new El('_'); return letzterAnker; },
  querySelector(){ return null; },
  // Der Dialogbaustein sperrt den Hintergrund ueber [data-ax-hintergrund]; im Double
  // gibt es ihn nicht, die Abfrage muss aber beantwortbar sein (#145).
  querySelectorAll(){ return []; },
  activeElement: null,
  _l:{},
  addEventListener(e,f){ (this._l[e]||(this._l[e]=[])).push(f); },
  dispatch(e,ev){ (this._l[e]||[]).forEach(f=>f(ev)); },
  head:{ appendChild(){} }, body:{ appendChild(){}, insertBefore(){}, firstChild:null },
};
globalThis.document = document;
globalThis.prompt = () => null;
let confirmAntwort = false;                       // vom Test gesteuert (Loeschen/Ersetzen)
// Manche Bedienwege stellen ZWEI getrennte Abfragen hintereinander — seit #85 das
// Loeschen einer Struktur: erst die Sicherheitsabfrage, dann die Frage nach den
// zugeordneten Wandelementen. `confirmFolge` beantwortet sie EINZELN und in genau
// dieser Reihenfolge; ist die Folge leer, gilt weiter `confirmAntwort`. Der Test
// sagt damit nie pauschal „Ja zu allem“, und die geleerte Folge belegt zugleich,
// WIE VIELE Abfragen wirklich kamen. `confirmTexte` haelt ihren Wortlaut fest.
let confirmFolge = [];
const confirmTexte = [];
globalThis.confirm = (t) => {
  confirmTexte.push(String(t == null ? '' : t));
  return confirmFolge.length ? confirmFolge.shift() : confirmAntwort;
};

/**
 * Minimaler IndexedDB-Ersatz fuer die Plan-Ablage ([L-8]). Bildet genau das ab, was
 * sembla-plan.js benutzt; damit laeuft im Test der ECHTE Datenbankcode des Moduls.
 */
function fakeIndexedDB(){
  const daten = new Map();
  const spaeter = (wert) => {
    const req = { result: undefined, error: null, onsuccess: null, onerror: null };
    queueMicrotask(() => { req.result = wert(); if (req.onsuccess) req.onsuccess(); });
    return req;
  };
  const st = {
    put: (s) => spaeter(() => { daten.set(String(s.id), s); return s.id; }),
    get: (id) => spaeter(() => daten.get(String(id))),
    delete: (id) => spaeter(() => { daten.delete(String(id)); return undefined; }),
    getAllKeys: () => spaeter(() => [...daten.keys()]),
  };
  const db = { objectStoreNames:{ contains:()=>true }, createObjectStore:()=>st,
               transaction:()=>({ objectStore:()=>st }), close(){} };
  return { open(){ const req={ result:db, onsuccess:null, onerror:null, onupgradeneeded:null };
    queueMicrotask(()=>{ if(req.onupgradeneeded) req.onupgradeneeded(); if(req.onsuccess) req.onsuccess(); });
    return req; } };
}

/**
 * Wie `fakeIndexedDB`, aber der `ab`-te Schreibvorgang scheitert — damit laesst
 * sich der Ruecksprung des Archivimports pruefen ([L-13]): faellt der Planspeicher
 * mitten im Schreiben aus, muss der VORHERIGE Stand vollstaendig zurueckkommen.
 */
function fakeIndexedDBMitFehler(ab){
  const daten = new Map();
  let puts = 0;
  const spaeter = (wert) => {
    const req = { result: undefined, error: null, onsuccess: null, onerror: null };
    queueMicrotask(() => { req.result = wert(); if (req.onsuccess) req.onsuccess(); });
    return req;
  };
  const st = {
    put: (s) => {
      if (++puts < ab) return spaeter(() => { daten.set(String(s.id), s); return s.id; });
      const req = { result: undefined, error: new Error('Speicher voll (Test)'), onsuccess: null, onerror: null };
      queueMicrotask(() => { if (req.onerror) req.onerror(); });
      return req;
    },
    get: (id) => spaeter(() => daten.get(String(id))),
    delete: (id) => spaeter(() => { daten.delete(String(id)); return undefined; }),
    getAllKeys: () => spaeter(() => [...daten.keys()]),
  };
  const db = { objectStoreNames:{ contains:()=>true }, createObjectStore:()=>st,
               transaction:()=>({ objectStore:()=>st }), close(){} };
  return { open(){ const req={ result:db, onsuccess:null, onerror:null, onupgradeneeded:null };
    queueMicrotask(()=>{ if(req.onupgradeneeded) req.onupgradeneeded(); if(req.onsuccess) req.onsuccess(); });
    return req; } };
}

// Datei-Downloads abfangen (Katalog-Export laeuft ueber Blob/URL wie im Browser).
// Der Blob kann seit Etappe C5 auch BINAERES: Planbilder reisen als Bytes durch
// Export und Import ([L-13]), und der Produktcode liest sie ueber `arrayBuffer()`.
let letzterDownload = null;
globalThis.Blob = class {
  constructor(parts, opt){
    this._parts = parts || [];
    this.type = (opt && opt.type) || "";
    this._t = this._parts.map(p => (typeof p === "string" ? p : "")).join("");
  }
  get _bytes(){
    const stuecke = this._parts.map(p => (typeof p === "string" ? new TextEncoder().encode(p) : new Uint8Array(p.buffer || p)));
    const out = new Uint8Array(stuecke.reduce((s, b) => s + b.length, 0));
    let o = 0; for (const b of stuecke) { out.set(b, o); o += b.length; }
    return out;
  }
  async arrayBuffer(){ const b = this._bytes; return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }
};
// Nur die Blob-URL-Helfer ergaenzen — `new URL(...)` bleibt das echte Node-URL.
URL.createObjectURL = (b) => { letzterDownload = b._t; return "blob:x"; };
URL.revokeObjectURL = () => {};

// --- Abhaengigkeiten wie im Browser ---------------------------------------
const store = await import("../../docs/shared/storage.js");
const { buildWall } = await import("../../docs/shared/sembla-core.js");
const WA = await import("../../docs/shared/sembla-wandanlage.js");
const { MODULE, mountNavbar } = await import("../../docs/shared/navbar.js");
const { baueDateien, gesamtstuecklisteDateien, stuecklistePositionen } = await import("../../docs/shared/sembla-export.js");
const GES = await import("../../docs/shared/sembla-gesamtstueckliste.js");
const KAT = await import("../../docs/shared/sembla-katalog.js");
const MAPPE = await import("../../docs/shared/sembla-projektmappe.js");
// Seit #88 rechnet Modul 0 die Initialposition einer zugeordneten Wand — mit der
// KANONISCHEN Lage-Mathematik (Rastermass, halbe Wandbreite, Lagepruefung).
const CON = await import("../../docs/shared/sembla-constraints.js");
const PLAN = await import("../../docs/shared/sembla-plan.js");
const ARCHIV = await import("../../docs/shared/sembla-archiv.js");
// #98: der gesammelte Zeichnungs-PDF-Export. Seit dem Vektor-PDF (07.12.2026) ist der
// Baustein rein (kein Rastern mehr): der Bedienweg laeuft ohne Browser durch den ECHTEN
// Produktcode und schreibt eine echte PDF. Mitgehoert wird nur der Fortschritt (`melde`).
const ZPDF_ECHT = await import("../../docs/shared/sembla-zeichnungspdf.js");
// #98 (Nachtrag zu #120): der zentrale Export rechnet jede Ausgabe-Wand ueber die
// ECHTE Engine auf den Stand ihrer Produktauswahl — im Test wird sie unveraendert gereicht.
const ENG = await import("../../docs/shared/sembla-engine.js");
const { entpacke, zipSync } = await import("../../docs/shared/zip.js");
// #144/#145: der EINE Accessibility-Baustein — Modul 0 benennt damit seine Bedienelemente
// und fuehrt damit seine modalen Dialoge.
const AX = await import("../../docs/shared/sembla-ax.js");
// [L-12.1] die automatische Umstellung auf den zugeordneten Katalog (samt Meldeliste).
const REP = await import("../../docs/shared/sembla-reparatur.js");
// Regelstand gespeicherter Waende (Felix Bauroth 11.12.2026): Hinweis, vor dem Export, nach dem Import.
// Die Pruefung ist hier ABGESCHALTET (`regelEcht`), bis der eigene Block 9r sie einschaltet: die
// uebrigen Bloecke pruefen den synchronen Exportweg mit Waenden, die bewusst nicht ausgelegt sind.
// Die Rueckfrage wird vom Test beantwortet (`regelAntwort`) und protokolliert (`regelFragen`).
const REGEL_ECHT = await import("../../docs/shared/sembla-regelstand.js");
// T87: Prüfhinweise gesammelt (dieselbe Logik wie Modul 1 und Geschossplan).
const PH = await import("../../docs/shared/sembla-pruefhinweise.js");
let regelEcht = false, regelAntwort = 'ohne';
const regelFragen = [];
const REGEL = { ...REGEL_ECHT, pruefeRegelstand: (...a) => (regelEcht ? REGEL_ECHT.pruefeRegelstand(...a)
  : { status: 'ok', projektId: null, projektName: null, waende: [], nichtGeprueft: [] }),
  // der Schalter gehoert zur Signatur — sonst hielte Modul 0 den abgeschalteten Befund fest
  regelstandSignatur: (...a) => (regelEcht ? 'an' : 'aus') + REGEL_ECHT.regelstandSignatur(...a) };
const REP_TEST = { ...REP, frageRegelstand: async (befund, o) => { regelFragen.push({ befund, o }); return regelAntwort; } };

// --- Produktcode aus docs/index.html laden --------------------------------
const html = readFileSync(new URL("../../docs/index.html", import.meta.url), "utf8");
const modScript = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
const src = modScript.replace(/^\s*import .*?;\s*$/gm, "");   // Imports -> Funktionsargumente
const BINDUNGEN = ["mountNavbar","MODULE","store","WA","baueDateien","gesamtstuecklisteDateien",
                   "gesamtUmfang","gesamtDaten","gesamtDateiRumpf","downloadZip",
                   "entpacke","ARCHIV","KAT","MAPPE","CON","PLAN","ZPDF","ENG","AX","REP","REGEL","PH"];
const zipCalls = [];                                          // downloadZip-Aufrufe des Produktcodes
// Der Zeichnungsexport (#98) laeuft als ECHTER Produktcode — Blattfolge, Vektor-Seiteninhalt,
// PDF-Struktur. Mitgehoert wird der Fortschritt je Blatt: die geschriebenen Blaetter werden
// protokolliert, damit der Test nachsehen kann, WAS geschrieben werden sollte, und ein Blatt
// kann zum Scheitern gebracht werden (Fehlerpfad „ganzer Lauf bricht benannt ab").
const zpdfSeiten = [];
let zpdfFehlerAb = null;                                      // Titel, ab dem das Schreiben scheitert
const ZPDF = { ...ZPDF_ECHT, pdfDateien: (plan, p = {}) => ZPDF_ECHT.pdfDateien(plan, { ...p,
  melde: (seite, nr, gesamt) => {
    zpdfSeiten.push(seite);
    if (zpdfFehlerAb && seite.titel === zpdfFehlerAb) throw new Error('Blatt im Test abgeschaltet');
    if (typeof p.melde === 'function') p.melde(seite, nr, gesamt);
  } }) };
new Function(...BINDUNGEN, src)(
  () => {}, MODULE, store, WA, baueDateien, gesamtstuecklisteDateien,
  GES.umfang, GES.gesamtDaten, GES.dateiRumpf,
  (name, files) => zipCalls.push({ name, files }),
  entpacke, ARCHIV, KAT, MAPPE, CON, PLAN, ZPDF, ENG, AX, REP_TEST, REGEL, PH
);

const checks=[]; const ok=(n,c)=>checks.push([n,!!c]);
const $=id=>document.getElementById(id);

// --- Bedienhilfen der neuen Baumliste (Etappe C3.1) -----------------------
// Alle Aktionen laufen ueber die ECHTE Ereignisdelegation von #tr-baum bzw. #tr-warn:
// der Test stellt nur das <button data-act data-id> nach, das der Produktcode rendert.
// Der zuletzt „angeklickte" Knopf — #145 gibt ihm nach dem Schliessen eines Dialogs
// den Fokus zurueck, das laesst sich nur mit dem echten Ausloeser pruefen.
let letzterBaumKnopf = null;
function baum(act, id, host = 'tr-baum'){
  const btn = new El('b'); btn.dataset = { act, id: id == null ? '' : String(id) };
  letzterBaumKnopf = btn;
  // Rueckgabe durchreichen: der Zeichnungsexport (#98) ist asynchron und muss
  // abwartbar sein. Fuer alle uebrigen Aktionen ist der Wert `undefined`.
  return $(host).dispatch('click', { target: { closest: sel => sel === 'button[data-act]' ? btn : null } });
}
const trMsgTxt = () => $('tr-msg').textContent;
const trFehler = () => $('tr-msg').className === 'msg err';
/**
 * Exportdialog oeffnen und ausdruecklich CSV waehlen (#135): der Dialog startet seit #135
 * mit Excel (.xlsx) als Default, die historischen Inhaltspruefungen dieses Smokes lesen
 * aber die CSV-Texte. Der Excel-Default selbst hat seinen eigenen Abschnitt „#135“.
 */
function baumExportCsv(act, id){
  const r = baum(act, id);
  $('exp-format-csv').checked = true;
  $('exp-format-xlsx').checked = false;
  return r;
}
/**
 * Projekt ueber den echten Dialog anlegen (und aktiv setzen). Seit #68 belegt die Anlage
 * den SEMBLA-Standardkatalog vor; die historischen Aufrufer dieses Helfers erwarten aber
 * ein Projekt OHNE Katalog — deshalb wird hier ausdruecklich abgewaehlt. Die Vorbelegung
 * selbst prueft der eigene Abschnitt „#68 Projektanlage“.
 */
async function projektAnlegen(name, kopf = {}, katalog = ''){
  $('tr-projekt-neu').dispatch('click');
  $('pp-name').value = name;
  for (const [feld, wert] of Object.entries(kopf)) $('pp-' + feld).value = wert;
  $('pp-katalog').value = katalog;
  await $('pp-speichern').dispatch('click');
  return store.holeMappe();
}
/**
 * Geschoss ueber den echten Dialog anlegen. Die Bezeichnung wird wie beim Tippen mit
 * einem `input`-Ereignis gesetzt — daran haengt seit dem Entscheid vom 03.11.2026 der
 * Kuerzelvorschlag (Pflichtfeld `#gp-kuerzel`, „OG“ → OG). Optional ein eigenes Kuerzel.
 */
function geschossAnlegen(projektId, name, hoehe, kuerzel){
  baum('gs-neu', projektId);
  $('gp-name').value = name;
  $('gp-name').dispatch('input');
  if (kuerzel != null) { $('gp-kuerzel').value = kuerzel; $('gp-kuerzel').dispatch('input'); }
  $('gp-hoehe').value = hoehe == null ? '' : String(hoehe);
  $('gp-speichern').dispatch('click');
  return store.aktivesGeschossId();
}
/**
 * VORBEDINGUNG herstellen: eine Wand existiert und ist im Geschoss eingetragen.
 *
 * Seit Issue #56 legt Modul 0 keine Wand mehr an — das tut ausschliesslich das
 * Wandwerkzeug des Geschosseditors. Der Helfer geht deshalb GENAU dessen Weg: der
 * gemeinsame Anlagepfad `sembla-wandanlage.js` (ein Schreibvorgang, [P-18]/#15/#62),
 * danach der Geschosseintrag ohne Lage ([L-4]) und das Aktivsetzen ([L-10]).
 * Die Baumliste rendert daraufhin ueber `store.abonniere(trRender)` von selbst neu —
 * geprueft wird also weiterhin die echte Modul-0-Oberflaeche.
 *
 * Dass Modul 0 selbst KEINEN Anlageweg mehr anbietet, prueft Abschnitt 1 gesondert.
 */
function wandAnlegen(geschossId, { name, laenge = 2000, hoehe = 2600, wandtyp = 'mit_wind' }){
  // Wie `naechsterName()` im Geschosseditor (Entscheid 03.11.2026): angelegt wird gleich mit
  // dem Namen, den die Wand beim Eintragen bekommt — `Wand_<Kuerzel>-<naechste Nr>` des
  // Gebaeudes. Der mitgegebene `name` ist nur noch Beschriftung des Aufrufs; er gilt allein
  // dann, wenn das Geschoss unbekannt ist (die Mappe vergaebe ohnehin den erzeugten Namen).
  const m = store.listeProjekte().find(p => MAPPE.findeGeschoss(p, geschossId));
  const t = m ? MAPPE.findeGeschoss(m, geschossId) : null;
  if (t) name = MAPPE.wandName(t.geschoss.kuerzel, MAPPE.naechsteWandNr(m, t.geschoss.id));
  const anlage = WA.legeWandAn(store, { name, laenge_mm: laenge, hoehe_mm: hoehe, wandtyp });
  store.verorteWand(anlage.id, geschossId, { name, lage: null });
  try { store.setzeAktiv(anlage.id); } catch { /* nicht aktivierbar: Zeiger bleibt */ }
  return anlage.id;
}

// Ausgangslage: ein Projekt mit einem Geschoss — Waende leben nach [L-6] immer in
// einem Geschoss, und nach [L-10] ist nur die Wand des AKTIVEN Geschosses aktivierbar.
const prj0 = await projektAnlegen('Testprojekt');
const gs0 = store.aktivesGeschossId();
ok('[L-6] Anlegen erzeugt Projekt samt Gebaeude und Geschoss',
  !!prj0 && prj0.gebaeude.length === 1 && prj0.gebaeude[0].geschosse.length === 1 && !!gs0);

// --- 1) #56: Modul 0 legt KEINE Wand mehr an -------------------------------
// Geprueft gegen die echte HTML-Quelle: es gibt weder Anlageknopf noch Neuanlagedialog,
// und die frueheren Geometriefelder sind ersatzlos entfallen — nicht nur gesperrt.
ok('#56 kein Anlageknopf mehr in der Baumliste (`wand-neu` existiert nicht)',
  !/data-act="wand-neu"/.test(html) && !/\+ Wand hinzufügen/.test(html));
ok('#56 keine Geometrie-/Wandtypfelder mehr im Wand-Popup',
  !/id="f-laenge"/.test(html) && !/id="f-hoehe"/.test(html) && !/id="f-wandtyp"/.test(html));
ok('#56 die Baumliste verweist fuer neue Waende auf den Geschosseditor',
  /Neue Wand zeichnen \(Geschosseditor\)/.test(html));
ok('#56 der Dateiimport bleibt als eigener, ausdruecklicher Weg erhalten',
  // Der Knopf entsteht seit #144 ueber `plusKnopf(...)` — die Aktion steht als Argument
  // im Quelltext statt als fertiges Attribut, gerendert wird unveraendert `data-act`.
  /'wand-import'/.test(html) && /Wand aus Datei importieren/.test(html)
  && /id="f-import"/.test(html) && /id="btn-vorlage-wand"/.test(html));
// Seit dem Entscheid vom 03.11.2026 ist auch das Umbenennen entfallen: der Wandname wird
// aus Geschosskuerzel und Wandnummer erzeugt — das Popup hat GAR KEINEN Schreibknopf mehr.
ok('Wandname: das Wand-Popup hat keinen Schreibknopf mehr (kein Umbenennen)',
  !/id="btn-neu"/.test(html) && /id="f-name" type="text" readonly/.test(html));

// --- 2) Der Wandtyp steht am Wandelement (M1) ------------------------------
// Angelegt wird im Geschosseditor (s. `wandAnlegen`); Modul 0 zeigt und verwaltet nur.
const idOhneWind = wandAnlegen(gs0, { name:'Wand ohne Wind', wandtyp:'ohne_wind' });
const we1=store.aktivesWandelement();
ok('Anlegen setzt aktives Wandelement', !!we1 && we1.length_mm===2000);
ok('gewaehlter Wandtyp am Wandelement gespeichert', we1.wandtyp==='ohne_wind');
ok('[L-4] die neue Wand ist im Geschoss eingetragen — ohne erfundene Lage',
  store.wandVerortung(idOhneWind)?.geschoss.id === gs0
  && store.wandVerortung(idOhneWind).wand.lage === null);
ok('[L-10] die Wand des aktiven Geschosses wird dabei aktiv gesetzt', store.aktivId() === idOhneWind);
ok('Modul 0 zeigt die neue Wand ohne eigenes Zutun in der Baumliste — mit erzeugtem Namen',
  store.holeElement(idOhneWind).name === 'Wand_G1-01'
  && $('tr-baum').innerHTML.includes('Wand_G1-01'));

wandAnlegen(gs0, { name:'Wand mit Wind', wandtyp:'mit_wind' });
ok('zweites Element mit eigenem Wandtyp', store.aktivesWandelement().wandtyp==='mit_wind');
ok('erstes Element behaelt seinen Wandtyp',
  store.holeElement(idOhneWind).wandelement.wandtyp==='ohne_wind');

// Felix 11.12.2026: Meldung „nicht verortet“ nennt Projekt, Geschoss und Wandnamen —
// mit „Geschoss öffnen“ (aktives Projekt) und „In der Liste zeigen“ (klappt nur auf).
{
  const gsName0 = MAPPE.findeGeschoss(store.holeMappe(), gs0).geschoss.name;
  const ref0 = store.mappeReferenzen();
  const w0 = ref0.ohneLage.find(w => w.id === idOhneWind);
  ok('[L-4] ohneLage traegt Projekt und Geschoss je Wand',
    !!w0 && w0.projekt === 'Testprojekt' && w0.projektId === prj0.projekt.id
    && w0.geschossId === gs0 && w0.geschoss === gsName0);
  const warn0 = $('tr-warn').innerHTML;
  ok('„nicht verortet“ nennt Projekt, Geschoss und beide Wandnamen',
    /nicht verortet/.test(warn0) && warn0.includes('Projekt „Testprojekt“')
    && warn0.includes('Geschoss „' + gsName0 + '“')
    && warn0.includes('Wand_G1-01, Wand_G1-02'));
  ok('„nicht verortet“ bietet „Geschoss öffnen“ fuer das Geschoss des aktiven Projekts',
    new RegExp('data-act="gs-oeffnen" data-id="' + gs0 + '"').test(warn0)
    && /data-act="ol-zeigen"/.test(warn0));
  const prjAktivVor = store.aktivesProjektId(), gsAktivVor = store.aktivesGeschossId();
  baum('klapp', gs0);   // Geschoss zuklappen, damit der Sprung etwas zu tun hat
  ok('Vorbedingung: Geschoss zugeklappt', !$('tr-baum').innerHTML.includes('Wand_G1-02'));
  baum('ol-zeigen', prj0.projekt.id + '|' + gs0, 'tr-warn');
  ok('„In der Liste zeigen“ klappt das Geschoss auf und setzt keinen Zeiger um ([L-10])',
    $('tr-baum').innerHTML.includes('Wand_G1-02')
    && store.aktivesProjektId() === prjAktivVor && store.aktivesGeschossId() === gsAktivVor);
}

// unsinnige Auswahl faellt auf den kompatiblen Standard zurueck
wandAnlegen(gs0, { name:'Wand kaputt', wandtyp:'quatsch' });
ok('unbekannter Wert -> Standard mit_wind', store.aktivesWandelement().wandtyp==='mit_wind');

// --- 3) Wandtyp reist im Projekt-Export mit, Format bleibt v2 (M8/N4) ------
const p=store.projektObjekt();
ok('Projekt traegt den Wandtyp', p.wandelement.wandtyp==='mit_wind');
ok('oeffentliches Projektformat bleibt Version 2', p.version===2);
ok('kein mitWind mehr in den Standard-Eingaben', !('mitWind' in p.eingaben.statik));

// --- 4) Zentraler hierarchischer Export (#67): Wandebene ---------------------
// Der Dialog bietet je Ebene NUR die passenden Dateien; die zyklusfremden Ausgaben
// (Nachweis, Montage, Zeichnung, Lattenzuschnitt) sind aus dem Dialog raus. IFC war mit #67
// versehentlich mit entfallen und ist seit dem Nachtrag wieder da (je Wand, alle Ebenen).
ok('#67 keine zyklusfremden Haekchen mehr im Dialog-Markup',
  !/value="nachweis"/.test(html) && !/value="zeichnung"/.test(html)
  && !/value="montage"/.test(html) && !/value="zuschnitt"/.test(html));
ok('#67 der Dialog rendert seine Optionen je Ebene, ohne Ebenen-Auswahlfeld',
  /id="exp-opts"/.test(html) && !/id="exp-ebene"/.test(html));
ok('#67 Wandebene bietet genau Wanddatei, Baustellenstueckliste und IFC',
  JSON.stringify(ARCHIV.exportOptionen('wand')) === JSON.stringify(['wand', 'stueckliste', 'ifc']));
ok('#67 EIN Exportzugang je Eintrag: keine Alt-Knoepfe mehr im Markup',
  !/prj-zip/.test(html) && !/prj-json/.test(html) && !/prj-gesamt/.test(html) && !/gs-gesamt/.test(html)
  // knopf() baut das data-act-Attribut erst zur Laufzeit — im Quelltext stehen die Schluessel.
  && /'prj-export'/.test(html) && /'gs-export'/.test(html)
  && new RegExp('data-act="prj-export"').test($('tr-baum').innerHTML));

// Export ueber den echten Produktpfad: Baumknopf „Exportieren" -> Dialog -> ZIP-Button.
// Die aktiven Zeiger duerfen dabei weder gelesen werden muessen noch sich aendern.
const aktivId = store.aktivId();
const zeigerStand = () => JSON.stringify([store.aktivesProjektId(), store.aktivesGeschossId(), store.aktivId()]);
const zeiger0 = zeigerStand();
baumExportCsv('wand-export', aktivId);
ok('Klick auf „Exportieren" oeffnet den Dialog', $('exp-overlay').hidden === false
  && $('exp-titel').textContent === 'Wand exportieren');
ok('#67 die gerenderten Optionen sind genau die der Wandebene',
  /value="wand"/.test($('exp-opts').innerHTML) && /value="stueckliste"/.test($('exp-opts').innerHTML)
  && !/value="gesamt"/.test($('exp-opts').innerHTML) && !/value="mappe"/.test($('exp-opts').innerHTML)
  && !/value="katalog"/.test($('exp-opts').innerHTML));

// Nur die Baustellenstueckliste ist gewaehlt (wie ein Nutzer, der die Wanddatei abwaehlt).
$('exp-overlay')._sel = [{ value: 'stueckliste' }];
$('exp-go').dispatch('click');
ok('#67/#126 Baustellenstueckliste: ZIP mit drei CSVs (inkl. Einkaufsliste)', zipCalls.length === 1
  && zipCalls[0].files.length === 3
  && /^Baustellenstueckliste_/.test(zipCalls[0].files[0].name)
  && /^Einbauteile_Gewindestangen_/.test(zipCalls[0].files[1].name)
  && /^Einkaufsliste_Wand_/.test(zipCalls[0].files[2].name));
ok('#67 bitgleich die bestehende Wandableitung (kein zweiter Mengenpfad)', (() => {
  const soll = baueDateien(store.projektObjekt(aktivId), ['stueckliste'], null);
  return zipCalls.length && zipCalls[0].files[0].data === soll[0].data
    && zipCalls[0].files[1].data === soll[1].data; })());
// Der Wandname ist seit dem Entscheid vom 03.11.2026 erzeugt (Wand_<Kuerzel>-<Nr>): die
// dritte Wand des Gebaeudes heisst `Wand_G1-03`, der mitgegebene Name „Wand kaputt" zaehlt nicht.
ok('#67 ZIP-Name folgt Ebene und Wand',
  store.holeElement(aktivId).name === 'Wand_G1-03'
  && zipCalls.length && zipCalls[0].name === 'SEMBLA_Export_Wand_' + ARCHIV.sicherStamm('Wand_G1-03') + '.zip');
ok('Dialog schliesst nach dem Export', $('exp-overlay').hidden === true);

// --- 4-IFC) Nachtrag zu #67: IFC4 je Wand ist wieder im Dialog -----------------------------
// Echter Pfad: Baumknopf -> Dialog -> Haekchen „3D-Modell (IFC4 je Wand)“ -> ZIP. Das Haekchen
// ist sichtbar, aber NICHT vorausgewaehlt — bestehende Exporte bleiben so unveraendert.
{
  zipCalls.length = 0;
  baumExportCsv('wand-export', aktivId);
  const opts = $('exp-opts').innerHTML;
  ok('#67-IFC Wanddialog zeigt das IFC-Haekchen mit Namen, nicht vorausgewaehlt',
    /<input type="checkbox" value="ifc" aria-label="3D-Modell \(IFC4 je Wand\)"/.test(opts)
    && /value="wand" checked/.test(opts) && /value="stueckliste" checked/.test(opts));
  $('exp-overlay')._sel = [{ value: 'ifc' }];
  $('exp-go').dispatch('click');
  const f = zipCalls.length ? zipCalls[0].files : [];
  ok('#67-IFC Wandebene: genau eine IFC4-Datei unter ifc/, aus dem bestehenden Wandpfad',
    f.length === 1 && f[0].name === ARCHIV.ifcPfad({ id: aktivId, name: store.holeElement(aktivId).name })
    && /^ISO-10303-21;/.test(f[0].data) && /FILE_SCHEMA\(\('IFC4'\)\)/.test(f[0].data)
    && /IFCWALLSTANDARDCASE/.test(f[0].data)
    && f[0].data.split('IFCBUILDINGELEMENTPROXY').length - 1
      === store.holeElement(aktivId).wandelement.courses.reduce((n, c) => n + c.stones.length, 0));
  ok('#67-IFC der IFC-Export setzt keinen Zeiger um', zeigerStand() === zeiger0);
}

// --- 4a) #81: Mengenfassung der Baustellenstueckliste ist im Dialog waehlbar ---------------
// Der ECHTE Modul-0-Pfad an einer Wand MIT gespeicherter Mengenuebersteuerung: Exportdialog
// oeffnen, die angepasste Fassung waehlen, ZIP-Bytes pruefen. Geprueft wird an den erzeugten
// Dateien, nicht an einem Zwischenstand — und ausdruecklich auch, dass die Voreinstellung
// „berechnet“ die bisherige Datei unveraendert laesst.
{
  const EXP = await import("../../docs/shared/sembla-export.js");
  const wandId = aktivId;
  // Uebersteuerung setzen — ueber den EINEN Schreibweg der Speicherschicht, den Modul 4 nutzt.
  const posI3 = stuecklistePositionen(store.holeElement(wandId).wandelement,
    store.holeEingaben(wandId), null).find(p => p.key === 'i3');
  const kennung = store.mengenKennung(posI3);
  store.setzeMengenUebersteuerung(kennung, 99, wandId);
  const berechnet = posI3.menge;
  ok('#81 Ausgangslage: eine gespeicherte Mengenuebersteuerung an der aktiven Wand',
    store.holeMengen(wandId)[kennung] === 99 && berechnet !== 99);

  ok('#81 der Dialog bietet die Fassungswahl im Markup an',
    /id="exp-stueckliste-optionen"/.test(html)
    && /id="exp-fassung-berechnet"[^>]*checked/.test(html)
    && /id="exp-fassung-angepasst"/.test(html));

  // (a) Voreinstellung: berechnete Fassung — bitgleich dem bestehenden Wandpfad.
  zipCalls.length = 0;
  baumExportCsv('wand-export', wandId);
  ok('#81 die Fassungswahl ist auf der Wandebene sichtbar und startet auf „berechnet“',
    $('exp-stueckliste-optionen').hidden === false
    && $('exp-fassung-berechnet').checked === true && $('exp-fassung-angepasst').checked === false);
  $('exp-overlay')._sel = [{ value: 'stueckliste' }];
  $('exp-go').dispatch('click');
  const csvBer = zipCalls.length ? zipCalls[0].files[0].data : '';
  ok('#81 ohne Zutun enthaelt die Datei die BERECHNETE Menge und benennt die Fassung',
    csvBer === EXP.baueDateien(store.projektObjekt(wandId), ['stueckliste'], null)[0].data
    && /\nMengen;berechnet – abgeleitet aus dem Wandelement/.test(csvBer)
    && csvBer.split('\n').map(z => z.split(';')).find(z => z[0] === posI3.label)[5] === String(berechnet));

  // (b) Angepasste Fassung — ueber genau das Bedienelement des Dialogs.
  zipCalls.length = 0;
  baumExportCsv('wand-export', wandId);
  $('exp-fassung-berechnet').checked = false;
  $('exp-fassung-angepasst').checked = true;
  $('exp-overlay')._sel = [{ value: 'stueckliste' }];
  $('exp-go').dispatch('click');
  const csvAng = zipCalls.length ? zipCalls[0].files[0].data : '';
  ok('#81 gewaehlte angepasste Fassung: die manuelle Menge steht in der Datei',
    csvAng.split('\n').map(z => z.split(';')).find(z => z[0] === posI3.label)[5] === '99');
  ok('#81 die Datei benennt die gewaehlte Fassung in ihrem Kopf',
    /\nMengen;angepasst – mit den manuellen Mengen aus Modul 4 · 1 von \d+ Position\(en\) manuell/.test(csvAng));
  ok('#81 bitgleich der gemeinsamen Ableitung (kein zweiter Mengenpfad)',
    csvAng === EXP.baueDateien(store.projektObjekt(wandId), ['stueckliste'], null,
      { fassung: 'angepasst' })[0].data);
  ok('#81 die Einzelteilliste bleibt in beiden Faellen bitgleich und sagt das',
    zipCalls[0].files[1].data === EXP.baueDateien(store.projektObjekt(wandId), ['stueckliste'],
      null, { fassung: 'angepasst' })[1].data
    && zipCalls[0].files[1].data === EXP.baueDateien(store.projektObjekt(wandId),
      ['stueckliste'], null)[1].data
    && /\nMengen;berechnet – Einzelteile werden stets abgeleitet/.test(zipCalls[0].files[1].data));

  // (c) Die Wahl ist fluechtig: ein neu geoeffneter Dialog startet wieder auf „berechnet“.
  baumExportCsv('wand-export', wandId);
  ok('#81 die Wahl haengt nicht aus dem vorigen Lauf nach',
    $('exp-fassung-berechnet').checked === true && $('exp-fassung-angepasst').checked === false);
  $('exp-cancel').dispatch('click');
  ok('#81 nichts davon wird gespeichert — die Uebersteuerung bleibt unveraendert stehen',
    store.holeMengen(wandId)[kennung] === 99
    && !/exp-fassung/.test(JSON.stringify(store.holeEingaben(wandId))));

  // (d) Seit #81 gilt die Wahl fuer JEDE Stuecklistendatei — auf der Projektebene also
  // fuer die Gesamtstueckliste. Sichtbar ist sie deshalb auch dort, und sie startet
  // ebenso auf „berechnet“.
  baumExportCsv('prj-export', store.aktivesProjektId());
  ok('#81 auf der Projektebene ist die Fassungswahl sichtbar (Gesamtstückliste)',
    $('exp-stueckliste-optionen').hidden === false
    && $('exp-fassung-berechnet').checked === true && $('exp-fassung-angepasst').checked === false);
  $('exp-cancel').dispatch('click');

  // (e) Eine nicht anwendbare Uebersteuerung wird VOR dem Download benannt ([P-9]).
  store.setzeMengenUebersteuerung('rod_std@424242', 5, wandId);
  confirmAntwort = false;
  zipCalls.length = 0;
  baumExportCsv('wand-export', wandId);
  $('exp-fassung-angepasst').checked = true;
  $('exp-overlay')._sel = [{ value: 'stueckliste' }];
  $('exp-go').dispatch('click');
  ok('#81 nicht zuordenbare Uebersteuerung: benannt vor dem Download, ohne Bestaetigung kein ZIP',
    zipCalls.length === 0 && /nichts geschrieben/.test(trMsgTxt()));
  confirmAntwort = true;
  $('exp-fassung-angepasst').checked = true;
  $('exp-overlay')._sel = [{ value: 'stueckliste' }];
  $('exp-go').dispatch('click');
  ok('#81 mit Bestaetigung: Datei entsteht, der Eintrag wird benannt und nicht angewandt',
    zipCalls.length === 1 && /rod_std@424242/.test(trMsgTxt())
    && /Übersteuerung nicht zuordenbar;rod_std@424242;/.test(zipCalls[0].files[0].data)
    && store.holeMengen(wandId)['rod_std@424242'] === 5);
  confirmAntwort = false;

  // Ausgangslage wiederherstellen: die folgenden Abschnitte rechnen mit der unveraenderten Wand.
  store.setzeMengenUebersteuerung('rod_std@424242', null, wandId);
  store.setzeMengenUebersteuerung(kennung, null, wandId);
  ok('#81 Aufraeumen: keine gespeicherte Uebersteuerung mehr an dieser Wand',
    Object.keys(store.holeMengen(wandId)).length === 0);
}

// --- 4a2) #135: Dateiformat der Stuecklisten — Excel ist der Dialog-Default ---------------
// Der ECHTE Modul-0-Pfad: Dialog oeffnen (OHNE den CSV-Helfer), Default pruefen,
// exportieren, Bytes pruefen. Die Wahl ist fluechtig und startet bei jedem Oeffnen neu.
{
  ok('#135 der Dialog bietet die Formatwahl im Markup an',
    /id="exp-format-optionen"/.test(html)
    && /id="exp-format-xlsx"[^>]*checked/.test(html) && /id="exp-format-csv"/.test(html));
  zipCalls.length = 0;
  baum('wand-export', aktivId);
  ok('#135 die Formatwahl ist sichtbar und startet auf Excel (.xlsx)',
    $('exp-format-optionen').hidden === false
    && $('exp-format-xlsx').checked === true && $('exp-format-csv').checked === false);
  $('exp-overlay')._sel = [{ value: 'stueckliste' }];
  $('exp-go').dispatch('click');
  ok('#135 ohne Zutun entstehen echte XLSX-Dateien (PK-Signatur), Einkaufsliste bleibt CSV',
    zipCalls.length === 1
    && /^Baustellenstueckliste_.*\.xlsx$/.test(zipCalls[0].files[0].name)
    && /^Einbauteile_Gewindestangen_.*\.xlsx$/.test(zipCalls[0].files[1].name)
    && zipCalls[0].files[0].data instanceof Uint8Array
    && zipCalls[0].files[0].data[0] === 0x50 && zipCalls[0].files[0].data[1] === 0x4B
    && /^Einkaufsliste_Wand_.*\.csv$/.test(zipCalls[0].files[2].name));
  ok('#135 bitgleich der gemeinsamen Ableitung (kein zweiter Exportpfad)', (() => {
    const soll = baueDateien(store.projektObjekt(aktivId), ['stueckliste'], null, { format: 'xlsx' });
    const b = zipCalls[0].files[0].data;
    return soll[0].name === zipCalls[0].files[0].name && soll[0].data.length === b.length
      && soll[0].data.every((v, i) => v === b[i]);
  })());
  // Die Wahl haengt nicht nach: CSV waehlen, schliessen, neu oeffnen -> wieder Excel.
  baum('wand-export', aktivId);
  $('exp-format-csv').checked = true; $('exp-format-xlsx').checked = false;
  $('exp-cancel').dispatch('click');
  baum('wand-export', aktivId);
  ok('#135 ein neu geoeffneter Dialog startet wieder auf Excel (nichts haengt nach)',
    $('exp-format-xlsx').checked === true && $('exp-format-csv').checked === false);
  $('exp-cancel').dispatch('click');
}

// --- 4b) Wanddatei-Option: bestehendes Format SEMBLA-Projekt v2 --------------
zipCalls.length = 0;
baumExportCsv('wand-export', aktivId);
$('exp-overlay')._sel = [{ value: 'wand' }];
$('exp-go').dispatch('click');
const wDatei = zipCalls.length ? zipCalls[0].files[0] : { name: '', data: '' };
ok('#67 Wanddatei-Haekchen erzeugt genau eine JSON-Datei',
  zipCalls.length === 1 && zipCalls[0].files.length === 1
  && wDatei.name === ARCHIV.wandPfad({ id: aktivId, name: 'Wand_G1-03' }));
ok('#67 die Wanddatei bleibt SEMBLA-Projekt v2 und bitgleich store.projektObjekt', (() => {
  const o = JSON.parse(wDatei.data || '{}');
  return o.format === 'SEMBLA-Projekt' && o.version === 2
    && wDatei.data === JSON.stringify(store.projektObjekt(aktivId), null, 2); })());
ok('#67 Export setzt keinen aktiven Zeiger um', zeigerStand() === zeiger0);

// --- 5) Bauteilkatalog: Modul 0 ORDNET NUR ZU ([L-12], #108) ---------------
// Die Katalogpflege — Produkte, Preise, Baugruppen, Katalogimport/-export — ist mit #108
// nach MODUL 10 (docs/katalog.html) gezogen und wird dort am echten Bedienweg geprueft
// (tests/module/smoke_katalog.mjs). Modul 0 behaelt genau zwei Dinge, und nur die stehen
// hier: die ZUORDNUNG eines Katalogs zum Projekt und die beiden MELDUNGEN, die zum
// Zuordnungsort gehoeren ([L-12]-Status und der unwirksame Altbestand nach [P-15]).
const kat = () => store.holeKatalog();
const kProd = (id) => KAT.produkt(kat(), id);
const kAnzahl = () => (kat() ? kat().produkte.length : 0);
/** Byte-Stand des Katalog-Slots — Grundlage der Unberuehrtheitspruefungen. */
const kSlot = () => localStorage.getItem('sembla:kataloge');
const kFile = (text, name) => ({ name, text: async () => text });

// 5a) Die Pflege ist ERSATZLOS aus Modul 0 verschwunden (#108, must 3)
ok('[#108] kein Katalogpflege-Popup mehr in Modul 0',
  !/id="kat-overlay"/.test(html) && !/<h3>Bauteilkatalog<\/h3>/.test(html)
  && !/id="kat-close"/.test(html));
ok('[#108] kein Produktpflege-Dialog und keine Produkttabelle mehr in Modul 0',
  !/id="kp-overlay"/.test(html) && !/id="kp-felder"/.test(html)
  && !/id="kp-speichern"/.test(html) && !/id="k-produkt-neu"/.test(html)
  && !/id="k-tbody"/.test(html) && !/id="k-filter"/.test(html));
ok('[#108] kein Katalog-Bedienelement mehr: anlegen, importieren, exportieren, loeschen',
  !/id="k-neu"/.test(html) && !/id="k-import"/.test(html) && !/id="k-export"/.test(html)
  && !/id="k-entfernen"/.test(html) && !/id="k-name"/.test(html) && !/id="k-vorlage"/.test(html));
ok('[#108] auch die Baugruppenpflege ([P-21]) ist nicht mehr in Modul 0',
  !/id="ks-neu"/.test(html) && !/id="ks-tbody"/.test(html) && !/id="ks-pos-add"/.test(html));
ok('[#108] der Pflege-Knopf des Projekt-Dialogs ist ein Link nach Modul 10',
  !/id="pp-katalog-pflege"/.test(html)
  && /<a class="btn-s" href="katalog\.html" id="pp-katalog-link"/.test(html)
  && !/katOeffne/.test(src));
ok('[#108] Modul 0 hat keinen Katalog-SCHREIBWEG mehr (kein setzeKatalog/Import/Export)',
  !/store\.setzeKatalog\(/.test(src) && !/importiereKatalogDatei/.test(src)
  && !/exportiereKatalog/.test(src) && !/loescheKatalog/.test(src));
ok('[L-12] die ZUORDNUNG bleibt: Auswahl im Projekt-Dialog samt Hinweis',
  /<select id="pp-katalog"/.test(html) && /id="pp-katalog-hinweis"/.test(html)
  && /genau einer je Projekt \(\[L-12\]\)/.test(html)
  && /setzeKatalogRef/.test(src));
ok('[L-12] der Hinweis nennt Modul 10 als Pflegeort und Modul 0 als Zuordnungsort',
  /Modul 10 „Katalog“/.test(src) && /hier wird nur zugeordnet/.test(src));
ok('Projekt-ZIP-Dialog hat weiterhin KEIN Katalog-Haekchen (Formate nicht verwechseln)',
  !/type="checkbox" value="katalog"/.test(html));
ok('keine zentrale Produktauswahl-UI in Modul 0 ([P-13])',
  !/data-act="auswahl"/.test(html) && !/<th>Für Projekt<\/th>/.test(html)
  && !/Häkchen „Für Projekt/.test(html));
ok('Modul 0 hat keinen Schreibweg fuer die alte Auswahl mehr ([P-15])',
  typeof store.setzeKatalogAuswahl === 'undefined' && !/setzeKatalogAuswahl/.test(html));

// 5b) Der Katalogstand fuer die Folgeabschnitte — ueber den KANONISCHEN Speicherweg
// (`store.setzeKatalog`, dieselbe Funktion, die Modul 10 aufruft). Fruehere Fassungen
// dieses Tests klickten dafuer das Modul-0-Popup zusammen; das gibt es nicht mehr, und
// der Bedienweg ist in smoke_katalog.mjs geprueft. Die Produkt-IDs sind unveraendert,
// damit Auswahl-, Persistenz- und Exportpruefungen darunter denselben Stand vorfinden.
ok('vor der Zuordnung ist kein Katalog geladen', kat() === null);
store.setzeKatalog({ ...KAT.leererKatalog('Katalog Musterlieferant'), produkte: [
  { id:'gewindestange-m10-1100', kategorie:'gewindestange',
    bezeichnung:'Gewindestange M10 1100 mm', einheit:'Stk', preis:3.8,
    gewinde:'M10', guete:'8.8', laenge_mm:1100 },
  { id:'latte-40-60-3000', kategorie:'latte', bezeichnung:'Latte 40×60 3000 mm',
    einheit:'m', preis:1.35, breite_mm:40, dicke_mm:60, laenge_mm:3000 },
  { id:'latte-40-60-5000', kategorie:'latte', bezeichnung:'Latte 40×60 5000 mm',
    einheit:'m', preis:1.19, breite_mm:40, dicke_mm:60, laenge_mm:5000 },
  { id:'platte-gk-125', kategorie:'beplankung', bezeichnung:'Platte GK 12,5 mm',
    einheit:'m2', preis:6.9, breite_mm:1250, hoehe_mm:2000, dicke_mm:12.5 },
] });
ok('[L-12] der Katalog ist dem aktiven Projekt zugeordnet und wirksam',
  !!kat() && kat().name === 'Katalog Musterlieferant' && kAnzahl() === 4
  && store.holeMappe().katalog === kat().id);
ok('der Katalog liegt in seinem EIGENEN Speicher, nie im Wandelement ([L-12])',
  Object.values(JSON.parse(kSlot())).find(k => k.id === kat().id).produkte.length === 4
  && !JSON.stringify(store.aktivesWandelement()).includes('latte-40-60-3000'));

// 5c) Modul 0 pflegt NICHTS am Produktstamm — die wandbezogene Auswahl gehoert Modul 1/2
// ([P-13]). Hier wird sie nur ueber die Storage-Schicht vorbereitet, wie Modul 1/2 sie
// aufrufen, damit die Persistenz-, Export- und Altbestandspruefungen darunter einen
// realistischen Stand haben.
const aktivKat = store.aktivId();
ok('Ausgangslage: keine Produktauswahl am aktiven Element',
  KAT.anzahlAuswahl(KAT.produktRollen(store.aktiveEingaben())) === 0);
store.setzeProduktrolle('latte', ['latte-40-60-3000', 'latte-40-60-5000']);
store.setzeProduktrolle('rod_std', ['gewindestange-m10-1100']);
store.setzeProduktrolle('beplankung', ['platte-gk-125']);
ok('Auswahl liegt in den Abschnitten der besitzenden Module',
  store.holeProdukte(2, aktivKat).rollen.latte.length === 2
  && store.holeProdukte(1, aktivKat).rollen.rod_std.length === 1
  && store.holeProdukte(2, aktivKat).rollen.beplankung.length === 1);
ok('Auswahl speichert nur IDs, keine Preise/Maße',
  !JSON.stringify(store.aktiveEingaben().planung).includes('1.35')
  && !JSON.stringify(store.aktiveEingaben().aufbau.produkte).includes('breite_mm'));
ok('Wandelement bleibt frei von Katalogdaten (Ownership Modul 1)',
  !JSON.stringify(store.aktivesWandelement()).includes('latte-40-60-3000'));

// 5d) Persistenz „nach Reload": alles steht im localStorage, nichts nur im DOM
ok('Auswahl liegt am Element im Projektstand',
  JSON.parse(localStorage.getItem('sembla:elemente'))[aktivKat].eingaben.aufbau.produkte.rollen.latte.length === 2);
ok('Auswahl ist nach erneutem Laden wieder da (store liest frisch)',
  store.holeProdukte(2, aktivKat).rollen.beplankung[0] === 'platte-gk-125');
ok('Projekt-JSON traegt die Auswahl, Format bleibt v2',
  store.projektObjekt(aktivKat).eingaben.aufbau.produkte.rollen.latte.length === 2
  && store.projektObjekt(aktivKat).eingaben.planung.produkte.rollen.rod_std.length === 1
  && store.projektObjekt(aktivKat).version === 2);

// 5e) Eine Katalogdatei im PROJEKT-Import wird weiterhin hier abgewiesen: der Einstieg
// „Projekt importieren" ist Modul 0, und die Formate duerfen nicht verwechselt werden.
const fremdKatalog = JSON.stringify({
  format: 'SEMBLA-Bauteilkatalog', version: 1, name: 'Katalog Zweitlieferant',
  produkte: [{ id:'rod-m12-1500', kategorie:'gewindestange', bezeichnung:'Gewindestange M12 1500 mm',
               einheit:'Stk', preis:5.4, gewinde:'M12', laenge_mm:1500 }],
});
const slotVorFremd = kSlot();
await $('f-import').dispatch('change', { target: { files:[kFile(fremdKatalog, 'fremd.json')], value:'x' } });
ok('Katalogdatei im Projekt-Import -> klare Meldung, Kataloge unveraendert',
  /Bauteilkatalog/.test($('msg').textContent) && $('msg').className === 'msg err'
  && kSlot() === slotVorFremd);

// 5f) Referenzen bleiben beim Zuordnungswechsel stehen (nie stille Bereinigung); die
// Meldung der unaufloesbaren Referenzen gehoert an die waehlenden Oberflaechen (Modul 1/2)
// und in Modul 4 — Modul 0 ordnet nur zu.
const katMuster = kat().id;
const katZweit = store.setzeKatalog(KAT.parseKatalog(fremdKatalog));
ok('[L-12] die Zuordnung wechselt, der bisherige Katalog bleibt erhalten',
  kat().id === katZweit.id && kat().name === 'Katalog Zweitlieferant' && kAnzahl() === 1
  && store.katalogNachId(katMuster)?.produkte.length === 4);
ok('Auswahl wurde durch den Zuordnungswechsel NICHT bereinigt',
  store.holeProdukte(2, aktivKat).rollen.latte.length === 2);
ok('unaufloesbare Referenz ist nachweisbar (Meldung in Modul 1/2/4)',
  KAT.produkteZuRolle(store.holeEingaben(aktivKat), kat(), 'latte').fehlend.length === 2);

// [L-12] Ohne Zuordnung wird das GEMELDET — im Warnkasten der Projektliste, nicht im Popup.
store.setzeProjektKatalog(null);

ok('[L-12] ohne Zuordnung meldet Modul 0 das am Zuordnungsort, ohne einen Katalog zu raten',
  kat() === null && store.katalogStatus().status === 'nicht_zugeordnet'
  && $('tr-warn').hidden === false
  && /kein Bauteilkatalog zugeordnet/.test($('tr-warn').innerHTML)
  && /katalog\.html/.test($('tr-warn').innerHTML));
ok('ohne Katalog ist keine Rolle aufloesbar (kein stiller Nullpreis)',
  KAT.rollenStatus('latte', store.holeEingaben(aktivKat), null, {}).status === 'kein_katalog');

// 5g) Altbestand der frueheren zentralen Freigabe wird sichtbar als UNWIRKSAM gemeldet
// ([P-15]) — ebenfalls in Modul 0, weil er an der WAND haengt und nicht am Produktstamm.
store.mergeEingaben('katalog', { auswahl: { latte: ['alt-latte-1', 'alt-latte-2'] },
                                 quelle: { name: 'Alt-Katalog', version: 1 } }, aktivKat);

ok('[P-15] Warnkasten nennt den Altbestand unwirksam und verweist auf Modul 1/2',
  $('tr-warn').hidden === false && /Unwirksamer Altbestand/.test($('tr-warn').innerHTML)
  && /2 Produktreferenz\(en\)/.test($('tr-warn').innerHTML)
  && /Modul 1<\/b>/.test($('tr-warn').innerHTML) && /Modul 2<\/b>/.test($('tr-warn').innerHTML));
ok('[P-15] Altbestand wird nicht angewendet und nicht in Rollen uebersetzt',
  !JSON.stringify(KAT.produktRollen(store.holeEingaben(aktivKat))).includes('alt-latte'));
ok('[P-15] Altbestand bleibt zur Nachvollziehbarkeit erhalten',
  store.katalogAuswahl(aktivKat).latte.length === 2);

// Zurueck in einen zugeordneten Stand fuer die Folgeabschnitte.
store.setzeProjektKatalog(katMuster);
ok('Ausgangslage der Folgeabschnitte: der Musterkatalog ist wieder zugeordnet',
  kat().id === katMuster && kAnzahl() === 4);

// 5h) Zentraler Projekt-ZIP-Export bleibt unveraendert katalogfrei, nutzt den Katalog aber
// als Preisquelle der Stueckliste ([P-14]) — dieselbe Auflösung wie Modul 4.
const projektDateien = baueDateien(store.projektObjekt(aktivKat), ['projekt','stueckliste'], kat());
// [P-19] Das Haekchen „Baustellenstueckliste" liefert ZWEI Dateien aus einer Ableitung:
// die aggregierte Liste und die Einzelteilliste der Gewindestangen mit ihren IDs.
ok('Projekt-ZIP enthaelt keine Katalog-Datei',
  projektDateien.length === 3 && !projektDateien.some(f => /Bauteilkatalog/.test(f.name)));
ok('[P-19] Projekt-ZIP: Baustellenstueckliste + Einbauteilliste',
  /^Baustellenstueckliste_/.test(projektDateien[1].name)
  && /^Einbauteile_Gewindestangen_/.test(projektDateien[2].name));
ok('Projekt-Datei traegt nur Produkt-IDs (keine Preise/Bezeichnungen)',
  (() => { const p = JSON.parse(projektDateien[0].data);
           return p.eingaben.aufbau.produkte.rollen.latte.length === 2
             && p.eingaben.planung.produkte.rollen.rod_std.length === 1
             && !JSON.stringify(p.eingaben.aufbau.produkte).includes('Latte 40')
             && !JSON.stringify(p.eingaben.planung.produkte).includes('preis'); })());
ok('Stueckliste-CSV traegt Produktzuordnung und Grund statt Nullpreisen',
  (() => { const csv = projektDateien[1].data;
           return /Produkt \(Katalog\);Preisbasis;Zuordnung/.test(csv)
             // [A-10]: Das Bodenblech steht je Standardlaenge mit Raster- UND Bauteilmass
             // in der Datei (keine Modulzaehlung mehr); das Spannblech oben (bis Runde 4
             // „Kopfblech“) unveraendert als Modulzaehlung.
             && /Spannblech unten \d[\d.]* mm \(Bauteilmaß \d[\d.]* mm/.test(csv)
             && !/Spannblech-unten-Modul/.test(csv) && /Spannblech oben – Modul/.test(csv)
             && !/Kopfblech/.test(csv); })());

// --- 6) Projekt-/Wandimport mit Bestaetigung (Issue #28) -------------------
// Alles ueber den ECHTEN Modul-0-Handler: Dateiauswahl an #f-import, Dialogfelder,
// #imp-go/#imp-cancel. Kern: vor der Bestaetigung wird NICHTS persistiert.
const anzahl = () => store.listeElemente().length;
const stand = () => localStorage.getItem('sembla:elemente');
/** Datei an der echten Oberflaeche auswaehlen (async-Handler abwarten). */
const impWaehle = (text, name) =>
  $('f-import').dispatch('change', { target: { files:[kFile(text, name)], value:'x' } });
const impInfo = () => $('imp-info').innerHTML;
const impFehler = () => $('imp-msg').className === 'msg err';
const msgTxt = () => $('msg').textContent;
/** v2-Projekt aus dem vorhandenen Stand ableiten und gezielt verbiegen. */
function v2Projekt(patch){
  const p = JSON.parse(JSON.stringify(store.projektObjekt(aktivKat)));
  if (patch.projektName !== undefined) p.eingaben.projekt.name = patch.projektName;
  if (patch.name !== undefined) p.name = patch.name;
  if (patch.weName !== undefined) p.wandelement.name = patch.weName;
  if (patch.wandtyp !== undefined) p.wandelement.wandtyp = patch.wandtyp;
  return JSON.stringify(p);
}
/**
 * Seit dem Entscheid vom 03.11.2026 bekommt eine Wand, die in ein Geschoss eingetragen
 * wird, die NAECHSTE Wandnummer ihres Gebaeudes und heisst `Wand_<Kuerzel>-<Nr>` — das
 * Namensfeld des Dialogs zeigt diesen Namen dann nur an. Den erwarteten Namen rechnen wir
 * ueber die kanonischen Funktionen der Projektmappe aus, statt ihn zu raten.
 */
function impZielName(geschossId = store.aktivesGeschoss().geschoss.id){
  const m = store.holeMappe();
  const t = MAPPE.findeGeschoss(m, geschossId);
  return MAPPE.wandName(t.geschoss.kuerzel, MAPPE.naechsteWandNr(m, t.geschoss.id));
}
/**
 * Der freie Namensvorschlag (Projektname, Elementname, Dateiname) gilt nur noch, wenn
 * es KEIN Zielgeschoss gibt — die Wand bliebe dann nicht eingetragen und behielte ihren
 * freien Namen. Das ist der Stand eines Browsers OHNE Projekt (gibt es genau ein Projekt,
 * faellt die Speicherschicht ohne aktiven Zeiger auf dieses zurueck). Der Block stellt
 * diesen Stand her, indem er die Projektliste samt Projektzeigern beiseitelegt, und legt
 * sie danach bytegleich zurueck. Im Block wird nur geoeffnet und abgebrochen.
 */
const PRJ_SCHLUESSEL = ['sembla:projekte', 'sembla:aktiv:projekt', 'sembla:aktiv:gebaeude', 'sembla:aktiv:geschoss'];
async function ohneZielgeschoss(fn){
  const gesichert = PRJ_SCHLUESSEL.map(k => [k, localStorage.getItem(k)]);
  for (const k of PRJ_SCHLUESSEL) localStorage.removeItem(k);
  try { return await fn(); }
  finally {
    for (const [k, v] of gesichert) { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); }
  }
}

// 6a) Bestaetigungsdialog ist an der echten Oberflaeche vorhanden
ok('Import-Dialog mit Overlay vorhanden', /<div class="overlay" id="imp-overlay" hidden>/.test(html));
ok('Feld ist exakt „Name des Wandelements" beschriftet',
  /<label for="imp-name">Name des Wandelements<\/label>/.test(html) && /<input id="imp-name"/.test(html));
ok('Buttons „Importieren & aktiv setzen" und „Abbrechen"',
  /id="imp-go">Importieren &amp; aktiv setzen</.test(html) && /id="imp-cancel">Abbrechen</.test(html));

// 6b) Dateiauswahl parst nur — kein Element, kein aktiver Zeiger, aber sichtbarer Dialog
const anzahlVor = anzahl(), aktivVor = store.aktivId(), standVor = stand();
await impWaehle(v2Projekt({ projektName:'Musterprojekt Nord', weName:'Wand' }), 'export-2026.json');
ok('Dialog ist nach der Dateiauswahl sichtbar', $('imp-overlay').hidden === false);
ok('vor der Bestaetigung wird KEIN Element gespeichert', anzahl() === anzahlVor && stand() === standVor);
ok('vor der Bestaetigung bleibt der aktive Zeiger unveraendert', store.aktivId() === aktivVor);
// Mit Zielgeschoss (hier das aktive gs0) steht im Feld der ERZEUGTE Name — nur Anzeige.
const impZiel = impZielName();
ok('mit Zielgeschoss zeigt das Feld den erzeugten Namen (naechste Wandnummer), nur lesbar',
  /^Wand_G1-\d+$/.test(impZiel) && $('imp-name').value === impZiel && $('imp-name').readOnly === true
  && $('imp-name-hinweis').hidden === false && /nächsten Wandnummer/.test($('imp-name-hinweis').innerHTML)
  && /aria-describedby="imp-name-hinweis"/.test(html));
ok('Dialog nennt die gelesene Datei', $('imp-datei').textContent === 'export-2026.json');
ok('Zusammenfassung zeigt die echten Wandmaße',
  impInfo().includes(store.holeElement(aktivKat).wandelement.length_mm + ' × '
                     + store.holeElement(aktivKat).wandelement.height_mm + ' mm'));
ok('Zusammenfassung zeigt den kanonisch beschrifteten Wandtyp',
  /Wandtyp \(Windsituation\)/.test(impInfo()) && /Innenwand mit Wind \(Cpi\)/.test(impInfo()));
ok('Zusammenfassung nennt die Öffnungszahl aus der Datei',
  /Öffnungen:<\/b> 0/.test(impInfo()));
$('imp-cancel').dispatch('click');
// Ohne Zielgeschoss bleibt der freie Namensvorschlag (Projektname aus der Datei).
await ohneZielgeschoss(async () => {
  await impWaehle(v2Projekt({ projektName:'Musterprojekt Nord', weName:'Wand' }), 'export-2026.json');
  ok('Namensvorschlag ist der Projektname aus der Datei (ohne Zielgeschoss, frei editierbar)',
    $('imp-name').value === 'Musterprojekt Nord' && $('imp-name').readOnly === false
    && $('imp-name-hinweis').hidden === true);
  $('imp-cancel').dispatch('click');
});
ok('der Block ohne Zielgeschoss hat nichts geschrieben und die Zeiger wiederhergestellt',
  anzahl() === anzahlVor && stand() === standVor && store.aktivId() === aktivVor
  && store.aktivesGeschossId() === gs0);
await impWaehle(v2Projekt({ projektName:'Musterprojekt Nord', weName:'Wand' }), 'export-2026.json');

// 6c) Abbrechen wirkt nicht und gibt die Dateiauswahl wieder frei
$('imp-cancel').dispatch('click');
ok('Abbrechen schliesst den Dialog', $('imp-overlay').hidden === true);
ok('Abbrechen legt kein Element an', anzahl() === anzahlVor && stand() === standVor);
ok('Abbrechen laesst den aktiven Zeiger unveraendert', store.aktivId() === aktivVor);
ok('Dateiauswahl ist zurueckgesetzt (dieselbe Datei erneut waehlbar)', $('f-import').value === '');

// 6d) Leerer Name wird sichtbar abgelehnt — weiterhin ohne Persistenz
await impWaehle(v2Projekt({ projektName:'Musterprojekt Nord', weName:'Wand' }), 'export-2026.json');
$('imp-name').value = '   ';
$('imp-go').dispatch('click');
ok('Whitespace-Name wird sichtbar abgelehnt', impFehler() && /Namen/.test($('imp-msg').textContent));
ok('abgelehnter Name speichert nichts', anzahl() === anzahlVor && stand() === standVor);
ok('Dialog bleibt zur Korrektur offen', $('imp-overlay').hidden === false);

// 6e) Bestaetigung: genau einmal speichern, aktiv setzen, Feedback, Hervorhebung, Scroll
// Das Feld ist mit Zielgeschoss nur lesbar. Selbst ein (am readonly vorbei) manipulierter
// Wert setzt sich nicht durch: die eingetragene Wand heisst IMMER `Wand_<Kuerzel>-<Nr>`.
const scrollVor = scrollAufrufe.length;
$('imp-name').value = '  Halle Ost  ';
$('imp-go').dispatch('click');
const neu = store.aktivesElement();
ok('Bestaetigung legt genau ein Element an', anzahl() === anzahlVor + 1);
ok('der erzeugte Name wird verwendet — Eintrag UND Wandelement, der Feldwert zaehlt nicht',
  neu.name === impZiel && neu.wandelement.name === impZiel
  && store.wandVerortung(neu.id)?.wand.name === impZiel);
ok('[L-10] das importierte Element ist aktiv (sein Geschoss ist aktiv)',
  store.aktivId() === neu.id && neu.id !== aktivVor);
ok('Dialog ist geschlossen', $('imp-overlay').hidden === true);
ok('sichtbares Erfolgsfeedback nennt Name, Import und den Ort in der Struktur',
  trMsgTxt().includes('„' + impZiel + '“') && !/Halle Ost/.test(trMsgTxt()) && /importiert/.test(trMsgTxt())
  && /eingetragen in Geschoss/.test(trMsgTxt()) && !trFehler());
// #88: Die importierte Wand ist im Geschoss eingetragen — und liegt seit #88 sofort
// sichtbar AM GESCHOSSURSPRUNG (Richtung x, Laenge aus dem Wandelement). Ohne diese
// Initialposition waere sie im Geschosseditor unsichtbar; erfunden wird dabei nichts,
// die Laenge kommt aus dem importierten Wandelement.
ok('#88 die importierte Wand ist im Geschoss eingetragen — verortet am Geschossursprung',
  store.wandVerortung(neu.id)?.geschoss.id === gs0
  && store.wandVerortung(neu.id).wand.lage.richtung === 'x'
  && store.wandVerortung(neu.id).wand.lage.orientierung === '+x'
  && store.wandVerortung(neu.id).wand.lage.start_mm.x === 0
  && store.wandVerortung(neu.id).wand.lage.start_mm.y === CON.HALB_BREITE_MM
  && store.wandVerortung(neu.id).wand.lage.laenge_grid
     === store.holeElement(neu.id).wandelement.length_mm / CON.GRID_MM
  && /am Geschossursprung/.test(trMsgTxt()));
ok('neue Wand ist in der Baumliste hervorgehoben',
  new RegExp('class="knoten wand[^"]*neu" data-wand="' + neu.id + '"').test($('tr-baum').innerHTML));
ok('scrollIntoView wurde am neu gerenderten Datensatz aufgerufen',
  scrollAufrufe.length === scrollVor + 1 && scrollAufrufe[scrollAufrufe.length-1].id === neu.id);
ok('Import erhaelt die Eingaben der v2-Datei (Produktreferenzen je Rolle)',
  store.holeProdukte(2, neu.id).rollen.latte.length === 2
  && store.holeProdukte(1, neu.id).rollen.rod_std.length === 1
  && store.holeEingaben(neu.id).kosten.waehrung === store.holeEingaben(aktivKat).kosten.waehrung);
ok('Import erhaelt auch den unwirksamen Altbestand unveraendert ([P-15])',
  store.katalogAuswahl(neu.id).latte.length === 2);
ok('Projektname der Datei bleibt in den Eingaben stehen',
  store.holeEingaben(neu.id).projekt.name === 'Musterprojekt Nord');
ok('Wandelement kommt unveraendert aus der Datei',
  store.aktivesWandelement().length_mm === store.holeElement(aktivKat).wandelement.length_mm);

// Nochmals klicken darf nicht ein zweites Mal speichern
$('imp-go').dispatch('click');
ok('erneuter Klick speichert nicht doppelt', anzahl() === anzahlVor + 1);

// Spaetere Aenderungen scrollen nicht erneut (nur der Import holt die Zeile in den Blick)
const scrollNachImport = scrollAufrufe.length;
store.mergeEingaben('kosten', { waehrung: 'CHF' }, neu.id);
ok('Hervorhebung bleibt, aber es wird nicht erneut gescrollt',
  scrollAufrufe.length === scrollNachImport
  && new RegExp('data-wand="' + neu.id + '"').test($('tr-baum').innerHTML));

// 6f) Namensfallback: generischer Elementname -> Dateiname ohne .json. Der freie
// Vorschlag gilt nur ohne Zielgeschoss (s. `ohneZielgeschoss`).
await ohneZielgeschoss(async () => {
  await impWaehle(v2Projekt({ projektName:'', name:'Wand', weName:'Wandelement' }), 'Kellerwand West.json');
  ok('generische Namen werden verworfen -> Dateiname ohne .json',
    $('imp-name').value === 'Kellerwand West');
  $('imp-cancel').dispatch('click');

  // Sinnvoller expliziter Elementname schlaegt den Dateinamen
  await impWaehle(v2Projekt({ projektName:'   ', name:'Wand C', weName:'Wand' }), 'irgendwas.json');
  ok('expliziter Elementname wird vor dem Dateinamen vorgeschlagen', $('imp-name').value === 'Wand C');
  $('imp-cancel').dispatch('click');
});
// Mit Zielgeschoss dagegen steht unabhaengig von der Datei der erzeugte Name im Feld.
await impWaehle(v2Projekt({ projektName:'   ', name:'Wand C', weName:'Wand' }), 'irgendwas.json');
ok('mit Zielgeschoss schlaegt der erzeugte Name jeden Dateivorschlag',
  $('imp-name').value === impZielName() && $('imp-name').readOnly === true);
$('imp-cancel').dispatch('click');

// 6g) Wandtyp „ohne Wind" wird kanonisch beschriftet
await impWaehle(v2Projekt({ projektName:'Wand ohne Wind Nord', wandtyp:'ohne_wind' }), 'ohnewind.json');
ok('Wandtyp ohne_wind kanonisch beschriftet', /Innenwand ohne Wind/.test(impInfo()));
$('imp-cancel').dispatch('click');

// 6h) Rohes Wandelement (aeltestes Format) laeuft weiter durch den Dialog
const rohWe = JSON.parse(JSON.stringify(store.holeElement(aktivKat).wandelement));
rohWe.name = 'Wand';
await ohneZielgeschoss(async () => {
  await impWaehle(JSON.stringify(rohWe), 'Rohwand.json');
  ok('rohes Wandelement oeffnet den Dialog mit Dateinamen-Vorschlag (ohne Zielgeschoss)',
    $('imp-overlay').hidden === false && $('imp-name').value === 'Rohwand');
  $('imp-cancel').dispatch('click');
});
await impWaehle(JSON.stringify(rohWe), 'Rohwand.json');
const rohZiel = impZielName();
ok('rohes Wandelement: mit Zielgeschoss steht der erzeugte Name im Dialog',
  $('imp-overlay').hidden === false && $('imp-name').value === rohZiel);
$('imp-go').dispatch('click');
ok('rohes Wandelement wird nach Bestaetigung gespeichert und aktiv',
  anzahl() === anzahlVor + 2 && store.aktivesElement().name === rohZiel
  && store.aktivesElement().wandelement.name === rohZiel);

// 6i) Alt-Bundle (format ohne version, projekt-Block) bleibt unterstuetzt
const altBundle = JSON.stringify({
  format:'SEMBLA-Projekt', wandelement: rohWe,
  projekt:{ name:'Altprojekt Süd', bauherr:'Alt-Bauherr' },
});
await ohneZielgeschoss(async () => {
  await impWaehle(altBundle, 'alt-bundle.json');
  ok('Alt-Bundle: Projektname aus dem projekt-Block vorgeschlagen (ohne Zielgeschoss)',
    $('imp-name').value === 'Altprojekt Süd');
  $('imp-cancel').dispatch('click');
});
await impWaehle(altBundle, 'alt-bundle.json');
const altZiel = impZielName();
$('imp-go').dispatch('click');
const altNeu = store.aktivesElement();
ok('Alt-Bundle importiert und aktiv — mit der naechsten Wandnummer',
  anzahl() === anzahlVor + 3 && altNeu.name === altZiel && altZiel !== rohZiel);
ok('Alt-Bundle: Kopfdaten bleiben erhalten',
  store.holeEingaben(altNeu.id).projekt.bauherr === 'Alt-Bauherr');
ok('Alt-Bundle: Wandtyp wird beim Import normalisiert',
  store.WANDTYPEN.includes(store.aktivesWandelement().wandtyp));

// 6j) Overlay-Klick und Escape brechen ab, ohne etwas zu schreiben
const anzahlN = anzahl(), aktivN = store.aktivId(), standN = stand();
await impWaehle(v2Projekt({ projektName:'Verworfen A' }), 'verworfen-a.json');
$('imp-overlay').dispatch('click', { target: $('imp-overlay') });
ok('Klick auf das Overlay bricht ab', $('imp-overlay').hidden === true
  && anzahl() === anzahlN && store.aktivId() === aktivN && standN === stand());

await impWaehle(v2Projekt({ projektName:'Verworfen B' }), 'verworfen-b.json');
document.dispatch('keydown', { key:'Escape' });
ok('Escape bricht ab', $('imp-overlay').hidden === true
  && anzahl() === anzahlN && store.aktivId() === aktivN && standN === stand());

// 6k) Unlesbare/falsche Dateien: Fehler an der Startseite, kein Dialog, kein Element
await impWaehle('{ kein json', 'kaputt.json');
ok('kaputte Datei -> Fehlermeldung, kein Dialog',
  $('imp-overlay').hidden === true && $('msg').className === 'msg err'
  && /Import fehlgeschlagen/.test(msgTxt()) && anzahl() === anzahlN);
await impWaehle(JSON.stringify({ foo:1 }), 'fremd.json');
ok('Datei ohne Wandelement -> Fehlermeldung, kein Dialog',
  $('imp-overlay').hidden === true && /Wandelement/.test(msgTxt()) && anzahl() === anzahlN);
ok('nach Fehler ist die Dateiauswahl wieder frei', $('f-import').value === '');

// --- 7) Repo-Vorlagen: Standardkatalog + AWG-Musterwand (Issue #33) --------
// Geuebt wird der ECHTE Modul-0-Handler #btn-vorlage-wand gegen die ECHTEN Dateien unter
// docs/vorlagen/. Kein Fixture, keine vertraulichen Daten: beide Vorlagen liegen als
// gewoehnliche, oeffentliche Repo-Dateien im Checkout. Die KATALOGvorlage wird seit #108
// in Modul 10 geladen — hier laeuft dafuer `ladeStandardkatalog()` ueber denselben
// kanonischen Speicherweg, und der Bedienweg steht in smoke_katalog.mjs.
const vorlagenBasis = new URL("../../docs/vorlagen/", import.meta.url);
const vorlageDatei = (name) => readFileSync(new URL(name, vorlagenBasis), "utf8");
const V_WAND = "SEMBLA_Musterwand.json";
// #97/#118 Die KATALOGvorlage wird ueber ihren kanonischen Pfad geholt, nicht ueber einen
// hier gepflegten Dateinamen: seit der Versionierung heisst die aktuelle Fassung anders als
// die alte unversionierte Datei, und `VORLAGE_KATALOG_PFAD` bestimmt zugleich die
// Vorlagenkennung (#102). Ein zweiter Dateiname hier haette den Inhalt der EINEN Fassung
// unter der Kennung einer ANDEREN geladen — genau der Drift, der [P-18] unpruefbar macht.
const V_KAT = KAT.VORLAGE_KATALOG_PFAD.replace(/^\.\/vorlagen\//, "");

/**
 * Standardkatalog aus der ECHTEN Repo-Vorlage laden und dem aktiven Projekt zuordnen.
 * #108: Der Bedienknopf dafuer liegt seit dem Umzug in Modul 10 — hier laeuft deshalb
 * dieselbe Funktion, die er aufruft (`store.ladeVorlagenKatalog` mit dem kanonischen
 * Vorlagenpfad, also unveraendert der kanonische Schreibweg samt Vorlagenkennung).
 * Reine Testvorbereitung fuer die Abschnitte, die einen Katalog brauchen.
 */
function ladeStandardkatalog(){
  return store.ladeVorlagenKatalog(vorlageDatei(V_KAT), KAT.VORLAGE_KATALOG_PFAD);
}

/** fetch-Ersatz: liefert genau die Repo-Vorlagen (wie der Browser von GitHub Pages). */
const fetchLog = [];
function installFetch(){
  globalThis.fetch = async (pfad) => {
    fetchLog.push(String(pfad));
    const m = /^\.\/vorlagen\/(.+)$/.exec(String(pfad));
    if (!m) return { ok:false, status:404, text: async () => "" };
    try { const t = vorlageDatei(m[1]); return { ok:true, status:200, text: async () => t }; }
    catch { return { ok:false, status:404, text: async () => "" }; }
  };
}
installFetch();

// 7a) Bedienelemente sind an der echten Oberflaeche vorhanden
// #108: „Standardkatalog laden" ist mit der Katalogpflege nach MODUL 10 gezogen und wird
// dort geprueft (tests/module/smoke_katalog.mjs) — Modul 0 hat den Knopf nicht mehr.
ok('#108 Modul 0 hat keinen Knopf „Standardkatalog laden" mehr',
  !/id="k-vorlage"/.test(html));
ok('Button „Musterwand laden…" im Wand-Dialog',
  // Seit #144 traegt er zusaetzlich eine eigene Beschreibung (aria-describedby) — der
  // sichtbare Text bleibt derselbe.
  /<button class="btn-s" id="btn-vorlage-wand"[^>]*>Musterwand laden…<\/button>/.test(html)
  && /aria-describedby="btn-vorlage-wand-b"/.test(html));
ok('Hinweis nennt die Wandvorlage als bewusst zu ladende Repo-Datei',
  /vorlagen\/SEMBLA_Musterwand\.json/.test(html) && /bewusst auf Klick, nie/.test(html));

// 7b) Die Vorlagendateien selbst: valide, versioniert, Ressourcen getrennt
const katRoh = JSON.parse(vorlageDatei(V_KAT));
// Die erwartete Produktzahl wird AUS DER VORLAGE gelesen, nicht hier gepflegt. Sie waechst mit
// jeder fachlich begruendeten Ergaenzung (zuletzt die Bodenblech-Standardlaengen 375…1250 mm
// nach [A-10]); eine hier eingetragene Zahl waere eine zweite Wahrheit, die bei jeder Ergaenzung
// bricht, ohne dass fachlich etwas falsch waere. Geprueft wird damit weiterhin genau das
// Richtige: dass Parser, Laden, Speichern und Roundtrip KEIN Produkt verlieren oder erfinden.
const V_KAT_ANZ = katRoh.produkte.length;
const wandRoh = JSON.parse(vorlageDatei(V_WAND));
// #94: Die Vorlagendatei traegt seit der Set-Aufloesung Katalogformat v2 und die ZWEI Baugruppen
// der oberen Ausfuehrung ([P-23], [P-24]) — „Wandabschluss" und, sich mit ihm ausschliessend,
// „Deckenanschluss". Beide fuehren Rollenpositionen, kein bestimmtes Produkt.
ok('Katalogvorlage traegt Katalogformat v2 und die zwei Baugruppen der oberen Ausfuehrung',
  katRoh.format === 'SEMBLA-Bauteilkatalog' && katRoh.version === 2 && KAT.KATALOG_VERSION === 2
  && KAT.parseKatalog(vorlageDatei(V_KAT)).version === 2
  && JSON.stringify(KAT.parseKatalog(vorlageDatei(V_KAT)).produkte) === JSON.stringify(katRoh.produkte)
  && katRoh.sets.length === 2
  && katRoh.sets.map(s => s.id).join() === 'set-wandabschluss,set-deckenanschluss'
  && JSON.stringify(katRoh.sets[0].positionen) === JSON.stringify(
    [{ rolle: 'spannplatte', menge: 1 },
     { rolle: 'spannmutter', menge: 1 }])
  // [P-24]: dieselbe Spannplatte und Spannmutter (Mehrfachverwendung, [P-21]) plus die am
  // 2026-09-08 verbindlich genannten Winkelbaugruppenteile — nichts davon geraten.
  && JSON.stringify(katRoh.sets[1].positionen.map(p => [p.rolle, p.menge])) === JSON.stringify(
    [['spannplatte', 1], ['spannmutter', 1], ['dc_winkel_wand', 1], ['dc_winkel_decke', 1],
     ['dc_schraube', 2], ['dc_scheibe', 2], ['dc_anker', 2], ['dc_bohrschraube', 2],
     ['dc_scheibe_bohr', 2],
     // T10/v8 (Felix 13.12.2026): zwei Halterungen Seitenverkleidung je Anschlusspunkt.
     ['dc_halterung_seitenverkleidung', 2]]));
// Die v1-Migration bleibt geprueft ([P-22]) — am selben echten Ladeweg, mit einer aus der
// Vorlage ABGELEITETEN v1-Fassung: Produkte unveraendert, leere Baugruppenliste.
ok('eine v1-Fassung derselben Vorlage wird beim Laden verlustfrei auf v2 migriert', (() => {
  const alt = { ...katRoh, version: 1 }; delete alt.sets;
  const mig = KAT.parseKatalog(JSON.stringify(alt));
  return mig.version === 2 && mig.sets.length === 0
    && JSON.stringify(mig.produkte) === JSON.stringify(katRoh.produkte); })());
ok('Katalogvorlage ist gegen den echten Validator fehlerfrei',
  KAT.validiereKatalog(katRoh).length === 0
  && KAT.parseKatalog(vorlageDatei(V_KAT)).produkte.length === V_KAT_ANZ);
ok('Katalogvorlage enthaelt kein Wandelement/Projekt (Ressourcentrennung)',
  !('wandelement' in katRoh) && !('eingaben' in katRoh) && !('courses' in katRoh));
ok('jede Katalogkategorie ist belegt',
  KAT.KATEGORIEN.every(k => katRoh.produkte.some(p => p.kategorie === k.id)));
ok('Katalogname weist die vorlaeufigen Werte aus', /vorläufig — fachlich unbestätigt/.test(katRoh.name));
ok('jedes vorlaeufige Produkt ist einzeln gekennzeichnet',
  // #96: mit dem vorlaeufigen Ausgleichsblech (20 mm laengs x 100 mm quer x 8 mm) waren es
  // zwoelf. [A-25]/#93: das vorlaeufige Einlegeblech (110 x 30 mm, 2 mm) kommt hinzu -> dreizehn.
  // Die Mutter M10 desselben Pakets ist ebenfalls vorlaeufig, faellt hier aber aus der Zaehlung:
  // ihre Bezeichnung setzt die Klammer anders („(Einlegeblech, vorläufig)") und passt damit nicht
  // auf das Muster `(vorläufig)`. Das ist ein benannter Schoenheitsfehler der Vorlage und KEINE
  // fehlende Kennzeichnung — ihr `hinweis` beginnt regulaer mit „vorläufig — fachlich
  // unbestätigt" (geprueft in test-katalog.mjs). Angeglichen wird die Bezeichnung nicht
  // nebenbei: das waere eine Katalogaenderung ausserhalb dieses Pakets.
  // Fachauskunft 2026-09-08: die vorlaeufige Unterlegscheibe des Wandabschlusses ist entfallen
  // (hebt #92 auf) -> zwoelf.
  // #103: die zweite Standardgewindestange ist fachlich bestaetigt (820 mm) und traegt die
  // Kennzeichnung in der Fassung v4 zu Recht nicht mehr -> elf.
  // T10/v7: die „Dichtstreifen Rollenware (vorläufig)“ ist ersetzt -> zehn. Der neue Winkel
  // Seitenanschluss heisst „(Maße vorläufig)“ und faellt wie die Mutter M10 aus dem Muster; sein
  // `hinweis` beginnt regulaer mit „vorläufig — fachlich unbestätigt“ (test-seitenanschluss.mjs).
  // T10/v8: das Spannstueck (bisher „Reststück … (vorläufig)“) ist bestaetigt benannt -> neun.
  // Korrekturrunde 7/v14 (Felix 16.12.2026): Kimmstein i3 und i2 (Preis 0, Rohmass 200 mm
  // vorlaeufig) -> elf.
  katRoh.produkte.filter(p => /\(vorläufig\)/.test(p.bezeichnung)).length === 11
  && katRoh.produkte.filter(p => /\(vorläufig\)/.test(p.bezeichnung))
       .every(p => (p.hinweis || '').startsWith('vorläufig — fachlich unbestätigt')));
ok('Wandvorlage traegt Projektformat v2 (kein Formatbump)',
  wandRoh.format === 'SEMBLA-Projekt' && wandRoh.version === store.PROJEKT_VERSION);
ok('Wandvorlage enthaelt keinen Produktstamm (Ressourcentrennung)',
  !('produkte' in wandRoh) && !JSON.stringify(wandRoh).includes('SEMBLA-Bauteilkatalog'));

// 7c) Kanonische AWG-Geometrie: heutiger Core aus denselben fachlichen Eingaben
const wv = wandRoh.wandelement;
const neuGebaut = buildWall(wandRoh.name, wv.length_mm, wv.height_mm, wv.openings, wv.sides, wv.prestress, wv.steps);
// #91 hat den Kern ADDITIV erweitert: der Vorratssatz der Bodenblech-Standardlaengen
// (prestress.blech_lengths_mm), die reale Teilliste des Bodenblechs (base_plate.teile, dort
// zugleich die neue Bedeutung von `module` = Anzahl Teile) und die Konfliktmeldung
// (validation.blech_konflikte). Die VORLAGE selbst wird dafuer bewusst NICHT angefasst — sie
// ist Altbestand ohne diese Felder. Verglichen wird deshalb ohne genau diese Felder, und
// zusaetzlich wird geprueft, dass es AUSSCHLIESSLICH sie sind, die hinzukommen.
//
// #104 hat eine ZWEITE, umgekehrte Ausnahme hinzugefuegt: `prestress.start_axis_grid`. Die
// Startachse ist durch [V-3]/[V-11] abgeloest und aus der VORLAGE entfernt; der Rechenkern
// bleibt dabei unveraendert und setzt das Feld weiterhin unbedingt mit seinem Default 0. Es
// bewegt keine Achse mehr — der Unterschied ist also erwartet und wird beidseitig
// herausgenommen, statt ihn im Kern oder in der Vorlage zu kaschieren.
//
// #136 hat eine DRITTE Ausnahme derselben Art hinzugefuegt: die kanonischen Lagenkanten
// (`courses[].unterkante_mm`/`oberkante_mm`/`hoehe_mm`). Sie sind rein additiv — die Vorlage
// ist Altbestand ohne sie, der Kern liefert sie jetzt fuer jede Lage. Herausgenommen wird auch
// das beidseitig, statt es in der Vorlage oder im Kern zu kaschieren; dass die Kanten wirklich
// nur hinzukommen und nichts verschieben, steht unmittelbar darunter.
const ohneZusatz = (w) => { const c = JSON.parse(JSON.stringify(w));
  delete c.prestress.blech_lengths_mm; delete c.base_plate.teile; delete c.base_plate.module;
  delete c.validation.blech_konflikte; delete c.bom.stahlblech_module;
  delete c.prestress.start_axis_grid;
  for (const lg of (c.courses || [])) {
    delete lg.unterkante_mm; delete lg.oberkante_mm; delete lg.hoehe_mm;
  }
  return c; };
ok('Wandelement der Vorlage ist exakt die Ausgabe des heutigen Cores (ohne die #91-/#104-/#136-Zusatzfelder)',
  JSON.stringify(ohneZusatz(neuGebaut)) === JSON.stringify(ohneZusatz(wv)));
// #136: die Vorlage kennt die Lagenkanten nicht, der heutige Kern fuehrt sie je Lage.
ok('#136 Lagenkanten kommen nur hinzu (Vorlage ohne, heutiger Kern mit)',
  wv.courses.every(lg => !('oberkante_mm' in lg))
  && neuGebaut.courses.every((lg, n) => lg.unterkante_mm === n * wv.course_mm
    && lg.oberkante_mm === (n + 1) * wv.course_mm && lg.hoehe_mm === wv.course_mm));
ok('#91 und #104 sind die einzigen Abweichungen zur Vorlage (Teile Spannblech unten, Startachse)',
  !('blech_lengths_mm' in wv.prestress) && !('teile' in wv.base_plate)
  && !('blech_konflikte' in wv.validation)
  && Array.isArray(neuGebaut.base_plate.teile)
  && neuGebaut.base_plate.teile.reduce((a, t) => a + t.raster_mm, 0) === wv.length_mm
  && neuGebaut.validation.blech_konflikte.length === 0
  // #104: die Vorlage traegt die Startachse NICHT mehr, der unveraenderte Core liefert sie weiter.
  && !('start_axis_grid' in wv.prestress)
  && neuGebaut.prestress.start_axis_grid === 0);
// Harte Erwartungswerte aus dem freigegebenen AWG-Anhang (Identitaetsnachweis ohne Anhangdatei)
ok('AWG-Maße/Raster unveraendert',
  wv.length_mm === 3000 && wv.height_mm === 2600 && wv.thickness_mm === 125
  && wv.grid_mm === 125 && wv.course_mm === 200 && wv.N_grid === 24 && wv.lagen === 13);
// #103: Die fachlich bestaetigte Standardlaenge ist 1050 mm (vorher 1000 mm). Die Vorlage ist
// darauf nachgezogen — die uebrigen AWG-Vorgaben (Raster, Achsabstand, Vorspannkraft) sind
// davon unberuehrt.
ok('AWG-Vorspannvorgaben unveraendert (Standardlaenge nach #103: 1050 mm)',
  wv.rod_mm === 1050 && wv.prestress.max_span_grid === 3 && wv.prestress.force_kN === 50
  && wv.prestress.rod_mm === 1050 && wv.prestress.rod_lengths_mm.join() === '1050');
ok('AWG-Staffelung (3 Stufen) unveraendert',
  wv.steps.length === 3 && wv.steps[0].height_mm === 2200 && wv.steps[1].height_mm === 1800
  && wv.steps[2].height_mm === 1400 && wv.openings.length === 0);
// Die Spannachsen folgen seit Issue #104 dem Verband statt einer waehlbaren Startachse, seit
// 29.10.2026 dem der OBERSTEN Lage ([V-3]/[V-11]/[V-12], Miro R01 SA 2/KKI 2). Die AWG-EINGABEN
// (Geometrie, Staffelung, Vorspannvorgaben) sind unveraendert — nur die abgeleitete Achsenlage
// folgt dem Regelstand. Die oberste Lage beginnt links mit [i3, i3]; die Mitte des ersten i3
// haelt den i2 [2,4) der Lage darunter nicht, deshalb wird der erste i3 in Feld 1 und Feld 3
// gespannt (k=0 und k=2, KKI 2). Rechts endet die Wand auf der Steinmitte k=22 = N-2.
// Seit 11.12.2026 (Felix Bauroth) ohne Zusatzachsen beidseitig der Stufenkanten ([V-7] entfallen)
// und ohne Nachbarachsen ([V-15]): 10 statt 13 Achsen.
ok('AWG-Spannachsen nach [V-3]/[V-11]/[V-12]/[V-15] (10 Achsen, jeder Stein gehalten)',
  wv.tension_columns.map(c => c.x_mm).join(',')
  === '62.5,312.5,562.5,937.5,1187.5,1562.5,1812.5,2062.5,2437.5,2812.5'
  && wv.tension_columns.map(c => c.k).join(',') === '0,2,4,7,9,12,14,16,19,22');
ok('[V-12] AWG: erster i3 der obersten Lage in Feld 1 und 3, rechtes Ende auf N-2',
  (() => { const ks = wv.tension_columns.map(c => c.k);
           return ks.includes(0) && ks.includes(2) && !ks.includes(1)
             && !ks.includes(wv.N_grid - 1) && ks.includes(wv.N_grid - 2); })());
ok('AWG-Tiling unveraendert (Kernmengen des Anhangs)',
  wv.bom.i2 === 20 && wv.bom.i3 === 70);
// Stangenzahl und Verbindungsmuttern folgen den Achsen und sind von der Standardlaenge
// unabhaengig; der Verschnitt folgt ihr (#103: 1050 mm). 11.12.2026: 10 statt 13 Achsen
// (vorher 33 Stangen, 20 Verbindungsmuttern, 7650 mm Verschnitt).
ok('AWG-Vorspannmengen folgen den 10 Achsen',
  wv.bom.gewindestangen === 26 && wv.bom.verbindungsmuttern === 16 && wv.bom.verschnitt_mm === 5700);
ok('AWG-Wand erfuellt die Muss-Regel [V-2] (kein ungehaltener Stein)',
  wv.validation.ungehaltene_steine.length === 0);
ok('AWG-Wand ist baubar geprueft', wv.validation.buildable === true && wv.validation.tension_span_ok === true);
ok('veraltete abgeleitete Daten NICHT uebernommen (keine gespeicherte verification)',
  !('verification' in wv) && !JSON.stringify(wandRoh).includes('"stahlplatten"'));
ok('heutige abgeleitete Struktur vorhanden (base_plate/top_plate, neue BOM-Felder)',
  ('base_plate' in wv) && ('top_plate' in wv) && ('stahlblech_module' in wv.bom) && ('stossfugen' in wv.bom));
ok('Wandvorlage friert keine Statik-/Nachweiskennwerte ein',
  Object.keys(wandRoh.eingaben).join(',') === 'projekt,planung,aufbau' && !('statik' in wandRoh.eingaben)
  && !/\bmRk1\b|\bNv1\b|f_k|gamma_w/.test(JSON.stringify(wandRoh)));
ok('Wandvorlage traegt nur Produkt-IDs, keine Preise/Maße/Kosten',
  !('kosten' in wandRoh.eingaben)
  && !/"preis"|"breite_mm"|"laenge_mm"/.test(JSON.stringify(wandRoh.eingaben))
  && Object.keys(wandRoh.eingaben.planung).join() === 'produkte'
  && Object.keys(wandRoh.eingaben.aufbau).join() === 'produkte');

// 7d) Der Standardkatalog macht die Suite startklar ([P-18]) — Inhalt der Repo-Vorlage
// #108: GELADEN wird er seit dem Umzug in Modul 10; hier laeuft deshalb der kanonische
// Speicherweg `store.ladeVorlagenKatalog` (dieselbe Funktion, die der Knopf dort aufruft).
// Geprueft wird an dieser Stelle allein, WAS die Vorlage mitbringt — der Bedienweg samt
// Kopierschutz steht in tests/module/smoke_katalog.mjs.
const katVorherId = store.holeKatalog().id;
ok('Ausgangslage: ein anderer Katalog ist zugeordnet',
  store.holeKatalog() && store.holeKatalog().name === 'Katalog Musterlieferant');
store.ladeVorlagenKatalog(vorlageDatei(V_KAT), KAT.VORLAGE_KATALOG_PFAD);
ok('Standardkatalog geladen und dem Projekt zugeordnet',
  kAnzahl() === V_KAT_ANZ && /Standardkatalog/.test(kat().name));
ok('[L-12] der bisherige Katalog bleibt erhalten und ist wieder waehlbar',
  store.katalogNachId(katVorherId)?.name === 'Katalog Musterlieferant'
  && store.listeKataloge().length >= 2);
ok('Standardkatalog liegt im eigenen localStorage-Speicher',
  Object.values(JSON.parse(localStorage.getItem('sembla:kataloge')))
    .find(k => k.id === kat().id).produkte.length === V_KAT_ANZ);
ok('Kennzeichnung „vorläufig" ueberlebt die Persistenz',
  KAT.produkt(kat(), 'latte-40-60-1500').hinweis.startsWith('vorläufig — fachlich unbestätigt'));
ok('geladene Produkte tragen die Produktvorgaben der Suite',
  KAT.produkt(kat(), 'stein-i3-375').preis === 9.5 && KAT.produkt(kat(), 'stein-i2-250').preis === 7.2
  && KAT.produkt(kat(), 'gewindestange-m10-1050').laenge_mm === 1050);
// #103 Die fachlich bestaetigten Standardlaengen sind seit Fassung v4 1050 und 820 mm; die
// Kennung nennt die Laenge (sprechende IDs), und die ueberholten 1000/920 mm stehen in der
// aktuellen Fassung nicht mehr.
ok('#103 die aktuelle Fassung fuehrt genau die Standardlaengen 1050 und 820 mm',
  kat().produkte.filter(p => (p.rollen || []).includes('rod_std'))
    .map(p => p.id + ':' + p.laenge_mm).join()
    === 'gewindestange-m10-1050:1050,gewindestange-m10-820:820'
  && KAT.produkt(kat(), 'gewindestange-m10-1000') === null
  && KAT.produkt(kat(), 'gewindestange-m10-850') === null);
// [P-18] Der Standardkatalog macht die Suite startklar: Standardlaengen 1050/820, EIN Reststueck
// 100 mm, EINE Kopplungsmutter fuer Stoß und Fuß, und jede waehlbare Rolle ist vorbelegt.
// #136 Einzige Ausnahme sind die beiden Kimmstein-Rollen ([G-16]): fuer sie ist noch
// kein Produkt freigegeben (keine Steinhoehe, kein Preis fachlich genannt), und erfunden wird
// keines ([P-9]). Bis eine Fassung sie fuehrt, erscheinen die Steine der Ausgleichslage als
// Sonderzuschnitt mit Fertigmass und Pruefhinweis ([G-17]/[G-18]).
// Korrekturrunde 7 (Felix 16.12.2026): seit v14 fuehrt der Katalog die Kimmsteine i3/i2 als
// regulaere Produkte -> jetzt ist JEDE waehlbare Rolle vorbelegt; Sonderzuschnitte der
// Ausgleichslage werden aus dem gewaehlten Kimmstein geschnitten.
ok('Standardkatalog belegt jede waehlbare Verwendungsstelle vor ([P-18])',
  KAT.rollenOhneVorschlag(kat()).join() === '');
ok('Standardkatalog fuehrt genau eine Kopplungsmutter (Stoß = Fuß)',
  kat().produkte.filter(p => /kopplungsmutter/i.test(p.id)).length === 1
  && KAT.produktrollenVorschlag(kat()).kupplung.length === 1);
ok('Laden schreibt NICHT ins Wandelement und nicht in die Projektauswahl',
  !JSON.stringify(store.aktivesWandelement()).includes('stein-i3-375')
  && KAT.anzahlAuswahl(store.katalogAuswahl()) === 0);

// 7d2) #97 Die vorbelegte Fassung fuehrt die Schluesselweite der M10-Spannstabteile
// Geuebt wird der ECHTE Autoload-Pfad: geladen ist genau die Datei aus VORLAGE_KATALOG_PFAD,
// und an den drei Kleinteilen steht 17 mm — abgeleitet aus dem gepflegten Gewinde M10, wie
// schon an der Kopplungsmutter. Dazu die Gegenprobe, dass die Fassung v1 unveraendert
// daneben ladbar bleibt: eigene Kennung, eigener Inhalt, keine Umstellung des Bestands.
{
  const SW97 = ['verbrauch-spannmutter', 'verbrauch-mutter-m10-einlege',
                'verbrauch-senkkopfschraube-fuss'];
  ok('#97 die vorbelegte Fassung ist die aus VORLAGE_KATALOG_PFAD',
    kat().id === KAT.vorlageKatalogId(KAT.VORLAGE_KATALOG_PFAD)
    && KAT.istVorlagenKatalog(kat()) && /Standardkatalog v14/.test(kat().name));
  // Seit Fassung v5 fuehrt das Einlegeblech sein Mass in Wandrichtung als `breite_mm` (30 mm)
  // und das Mass quer zur Wand als `hoehe_mm` (110 mm) — in v4 waren beide vertauscht.
  ok('v5/v6 die vorbelegte Fassung fuehrt das Einlegeblech mit 30 mm in Wandrichtung',
    (() => { const eb = KAT.produkt(kat(), 'blech-einlegeblech-110');
      return eb.breite_mm === 30 && eb.hoehe_mm === 110 && eb.dicke_mm === 2
        && KAT.produktrollenVorschlag(kat()).einlegeblech.join() === 'blech-einlegeblech-110'; })());
  // v7 (T10, Felix 13.12.2026): die Stossfugendichtung waehlt die Wand als VARIANTE; die
  // Fassung belegt je Variante genau ihr Produkt vor, die alten Dichtstreifen-Produkte sind ersetzt.
  ok('v7 Stossfugendichtung: Einschiebling/Vlies vorbelegt, alte Dichtstreifen ersetzt',
    KAT.produktrollenVorschlag(kat()).dicht_einschiebling.join() === 'verbrauch-stossfugendichtung-einschiebling-8'
    && KAT.produktrollenVorschlag(kat()).dicht_vlies.join() === 'verbrauch-stossfugendichtung-vlies'
    && !KAT.produktrollenVorschlag(kat()).dicht_stk
    && !KAT.produkt(kat(), 'verbrauch-gipsfaserstreifen-200') && !KAT.produkt(kat(), 'verbrauch-dichtstreifen-200'));
  ok('#97 Spannmutter, Mutter Einlegeblech und Sechskantschraube (Spannblech unten) fuehren SW 17 mm',
    SW97.every(id => KAT.produkt(kat(), id).sw_mm === 17));
  ok('#97 die Herleitung aus dem Gewinde M10 steht am Produkt, nicht im Testtext',
    SW97.every(id => {
      const pr = KAT.produkt(kat(), id);
      return String(pr.gewinde) === 'M10'
        && /Schlüsselweite 17 mm folgt aus dem gepflegten Gewinde M10/.test(String(pr.hinweis));
    })
    && KAT.produkt(kat(), 'verbrauch-kopplungsmutter').sw_mm === 17);

  // Gegenprobe: die aeltere Fassung ueber IHREN Pfad — eigene Kennung, unveraenderter Inhalt.
  const P_V1 = './vorlagen/SEMBLA_Standardkatalog-v1.json';
  const rohV1 = vorlageDatei('SEMBLA_Standardkatalog-v1.json');
  const v2Id = kat().id;
  const v1 = store.ladeVorlagenKatalog(rohV1, P_V1);
  ok('#97 die Fassung v1 laedt unveraendert und mit EIGENER Kennung',
    v1.id === KAT.vorlageKatalogId(P_V1) && v1.id !== v2Id
    && KAT.istVorlagenKatalog(v1) && /Standardkatalog v1/.test(v1.name)
    && v1.produkte.length === KAT.parseKatalog(rohV1).produkte.length
    && JSON.stringify(KAT.katalogObjekt(v1).produkte)
       === JSON.stringify(KAT.parseKatalog(rohV1).produkte));
  ok('#97 in v1 ist keine der drei Schluesselweiten gesetzt — nichts wurde umgestellt',
    SW97.every(id => KAT.produkt(v1, id).sw_mm == null)
    && store.katalogNachId(v2Id).produkte.length === V_KAT_ANZ
    && SW97.every(id => KAT.produkt(store.katalogNachId(v2Id), id).sw_mm === 17));

  // Ausgangslage fuer die folgenden Abschnitte wiederherstellen: die AKTUELLE Fassung gilt.
  ladeStandardkatalog();
  ok('#97 danach ist wieder die aktuelle Fassung zugeordnet', kat().id === v2Id);
}

// 7e) Musterwand laden: bestehender Bestaetigungsdialog, kein stilles Schreiben
const wAnzahlVor = anzahl(), wAktivVor = store.aktivId(), wStandVor = stand();
await $('btn-vorlage-wand').dispatch('click');
ok('Vorlage oeffnet den bestehenden Import-Dialog', $('imp-overlay').hidden === false);
ok('Dialog nennt die Vorlage als Quelle',
  $('imp-datei').textContent === 'SEMBLA_Musterwand.json (Repo-Vorlage)');
// Mit Zielgeschoss (das aktive) steht der erzeugte Name im Feld; der Vorlagenname bleibt
// der freie Vorschlag, wenn es kein Zielgeschoss gibt (s. `ohneZielgeschoss`).
const mwZiel = impZielName();
ok('Namensfeld zeigt den erzeugten Namen (Zielgeschoss), nur lesbar',
  $('imp-name').value === mwZiel && $('imp-name').readOnly === true);
$('imp-cancel').dispatch('click');
await ohneZielgeschoss(async () => {
  await $('btn-vorlage-wand').dispatch('click');
  ok('Namensvorschlag kommt aus der Vorlage (ohne Zielgeschoss)',
    $('imp-name').value === 'SEMBLA Musterwand (AWG)' && $('imp-name').readOnly === false);
  $('imp-cancel').dispatch('click');
});
await $('btn-vorlage-wand').dispatch('click');
ok('Zusammenfassung zeigt die AWG-Maße und den Wandtyp',
  /3000 × 2600 mm/.test(impInfo()) && /Innenwand mit Wind \(Cpi\)/.test(impInfo()));
ok('vor der Bestaetigung wird NICHTS gespeichert',
  anzahl() === wAnzahlVor && stand() === wStandVor && store.aktivId() === wAktivVor);
$('imp-cancel').dispatch('click');
ok('Abbrechen legt kein Element an und aendert den aktiven Zeiger nicht',
  $('imp-overlay').hidden === true && anzahl() === wAnzahlVor && stand() === wStandVor
  && store.aktivId() === wAktivVor);

const vorherAktivStand = JSON.stringify(store.holeElement(wAktivVor));
await $('btn-vorlage-wand').dispatch('click');
$('imp-go').dispatch('click');
const mw = store.aktivesElement();
ok('Bestaetigung legt genau EIN neues Element an', anzahl() === wAnzahlVor + 1);
ok('Musterwand ist aktiv und traegt den erzeugten Wandnamen (naechste Nummer)',
  store.aktivId() === mw.id && mw.id !== wAktivVor && mw.name === mwZiel
  && mw.wandelement.name === mwZiel);
ok('gespeichertes Wandelement ist die kanonische AWG-Wand',
  mw.wandelement.length_mm === 3000 && mw.wandelement.height_mm === 2600
  && mw.wandelement.tension_columns.length === 10 && mw.wandelement.lagen === 13);
ok('Wandtyp wird beim Import normalisiert', store.WANDTYPEN.includes(mw.wandelement.wandtyp));
ok('bestehendes Element wurde NICHT ueberschrieben',
  JSON.stringify(store.holeElement(wAktivVor)) === vorherAktivStand);
ok('Erfolgsmeldung nennt Name, Import und den Ort in der Struktur',
  trMsgTxt().includes('„' + mwZiel + '“') && /importiert/.test(trMsgTxt())
  && /eingetragen in Geschoss/.test(trMsgTxt()));
ok('Projekt-Kopfdaten der Vorlage kommen mit',
  store.holeEingaben(mw.id).projekt.name === 'SEMBLA Musterwand (AWG)');
ok('Vorlage friert keine Preise ein — nur Produkt-IDs und Herkunftsnotiz',
  (() => { const e = store.holeEingaben(mw.id);
           const s = JSON.stringify([e.planung.produkte, e.aufbau.produkte]);
           return e.kosten.preise === undefined && !/preis|breite_mm|laenge_mm/.test(s); })());
ok('erneuter Klick auf „Importieren" speichert nicht doppelt',
  (() => { $('imp-go').dispatch('click'); return anzahl() === wAnzahlVor + 1; })());

// 7e2) Vorlage bleibt mit der Umstellung funktionsfaehig: die Rollen der AWG-Vorlage loesen
// gegen den mitgelieferten Standardkatalog auf; ungeklaerte Zuordnung bleibt LEER und wird
// gemeldet statt geraten (Verbinderprodukt: Katalog v1 hat kein Typfeld, [U-9]).
{
  const eMw = store.holeEingaben(mw.id);
  const rollen = KAT.produktRollen(eMw);
  ok('Vorlage bringt Rollen fuer Modul 1 und Modul 2 mit',
    rollen.i3.join() === 'stein-i3-375' && rollen.rod_std.join() === 'gewindestange-m10-1050'
    // [A-10] (Felix 08.12.2026) Die Vorlage waehlt den zulaessigen Bodenblech-Satz — die fruehere
    // Einzelwahl 1000 mm waere beim Lesen ohnehin ganz auf ihn zurueckgesetzt worden.
    && rollen.blech_boden.join() === 'blech-bodenblech-1250,blech-bodenblech-625,blech-bodenblech-375,blech-bodenblech-250'
    && rollen.blech_kopf.join() === 'blech-kopfblech-1000'
    && rollen.latte.join() === 'latte-40-60-1500' && rollen.beplankung.join() === 'beplankung-625-1500');
  ok('Vorlage laesst das Verbinderprodukt bewusst leer (kein Rateschluss)',
    rollen.verbinder === undefined && eMw.aufbau.produkte.rollen.verbinder.length === 0);
  ok('Vorlage laesst die nachrichtliche Dicht-Gesamtlänge leer ([A-6])',
    eMw.planung.produkte.rollen.dicht.length === 0);
  // [A-10] Die Stueckliste liest die Wand wie Modul 4 ueber den Frischpfad: das gespeicherte
  // Wandelement der Vorlage ist Altbestand (Bodenblech als 3 × 1000-mm-Module, s. 7c), die
  // Teilliste aus dem zulaessigen Satz entsteht erst in der Neurechnung.
  const mwFrisch = WA.wandelementAktualisiert(mw.wandelement, eMw, kat(), ENG).wandelement;
  const rsMw = stuecklistePositionen(mwFrisch, eMw, kat());
  const offen = rsMw.filter(r => r.bepreisbar && r.gp == null);
  // #96 Seit dem Ausgleichsblech ([A-18]) hat die Wandstueckliste eine Position mehr, und die
  // Vorlage waehlt dafuer KEIN Produkt: `SEMBLA_Musterwand.json` nennt die Rolle nicht, und
  // Modul 0 vorbelegt nicht — die Standardauswahl nach [P-18] entsteht erst beim Rendern von
  // Modul 1/2 (`vorbelegeProduktrollen` steht dort, nicht hier). Das ist der EHRLICHE Stand:
  // offene Positionen mit BENANNTEM Grund, kein geratenes Produkt, kein Nullpreis ([P-9]).
  // Geprueft wird deshalb nicht „alles loest auf", sondern genau das.
  //
  // [A-25]/#93 Mit Einlegeblech und Mutter am Zwischenspannpunkt sind es DREI solche Positionen —
  // aus demselben Grund und in derselben Aussagerichtung: die Vorlage nennt auch diese zwei
  // Rollen nicht. Sie stehen als offene Zeilen und nicht als Menge 0, weil die Musterwand
  // wirklich Zwischenspannpunkte hat: ihre Menge ist > 0 und damit `bepreisbar` — eine Position
  // ohne Bedarf waere `nicht_erforderlich` und fiele aus `offen` heraus. Die Zahl 13 ist bewusst
  // NICHT festgeschrieben (sie folgt der gerechneten Punktliste des Kerns, [P-6]); geprueft wird
  // die Aussage „Bedarf vorhanden, Produkt nicht gewaehlt".
  //
  // [P-24]/#95 Mit dem Deckenanschluss kommen SIEBEN weitere solche Positionen hinzu — dieselbe
  // Aussagerichtung: die Musterwand hat Anschlusspunkte (der Kern rechnet sie nach [A-26]), die
  // Vorlage nennt die sieben Rollen aber nicht. Auch sie stehen als offene Zeilen mit benanntem
  // Grund und nicht als geratenes Produkt. Reihenfolge ist die der flachen Liste.
  //
  // Runde 3 (Felix 13.12.2026): Montagereihenfolge (Ausgleichsblech beim Bodenanschluss vorn) und
  // die Baugruppe Abdeckblech — die Musterwand nennt ihre Rollen ebenfalls nicht. Ihre Zahl folgt
  // den Blechlaengen der Wand (je Laenge Blech + Gipsfaserstreifen), dazu die Bohrschrauben.
  // Runde 4: die Musterwand hat ein Spannblech oben (`top_connection: "blech"`) — Abdeckblech und
  // Spannblech oben schliessen sich aus, die Baugruppe entfaellt hier also ganz.
  const ABDECK = rsMw.filter(r => /^(abdeckblech|gipsfaser_abdeckblech|bohrschraube_gipsfaser)$/.test(r.key))
    .map(r => r.key);
  // Felix 16.12.2026: das Einlegeblech ist nicht vormontiert und steht hinter den Gewindestangen,
  // also hinter der (vormontierten) Mutter.
  const OFFEN_ERWARTET = ['ausgleichsblech', 'zp_mutter', 'einlegeblech', ...ABDECK,
    'dc_winkel_wand', 'dc_winkel_decke', 'dc_schraube', 'dc_scheibe', 'dc_anker',
    'dc_bohrschraube', 'dc_scheibe_bohr', 'dc_halterung_seitenverkleidung'];
  ok('Vorlage + Standardkatalog: alles loest auf ausser den nicht gewaehlten Bauteilen (#96/#93/#95, T10, Runde 3/4)',
    ABDECK.length === 0 && !rsMw.some(r => /abdeckblech|gipsfaser/.test(r.key)) &&
    offen.length === OFFEN_ERWARTET.length
    && offen.map(r => r.key).join() === OFFEN_ERWARTET.join()
    && offen.every(r => r.status === 'keine_auswahl' && r.ep === null && r.gp === null
                        && r.menge > 0)
    && OFFEN_ERWARTET.every(k => eMw.planung.produkte.rollen[k] === undefined)
    && rsMw.filter(r => !OFFEN_ERWARTET.includes(r.key))
           .every(r => !r.bepreisbar || r.gp != null));
  // Die beiden neuen Positionen tragen denselben Bedarf — je Zwischenspannpunkt eines von beiden
  // ([A-25]) —, und der Bedarf ist der des Rechenkerns, nicht eine hier gehaltene Zahl.
  ok('[A-25] Einlegeblech und Mutter tragen bei der Musterwand denselben Bedarf > 0',
    (() => {
      const bl = rsMw.find(r => r.key === 'einlegeblech');
      const mu = rsMw.find(r => r.key === 'zp_mutter');
      return !!bl && !!mu && bl.menge === mu.menge && bl.menge > 0
        && bl.unit === 'Stk' && mu.unit === 'Stk';
    })());
  // [Z-4]/[P-19] Die Beplankung steht in keiner Stueckliste mehr — dafuer gibt es also weiter
  // keine Position und keine offene Zeile.
  ok('keine Beplankungsposition und keine offene Zeile daraus ([Z-4])',
    !rsMw.some(r => ['verbinder', 'latte', 'beplankung'].includes(r.key))
    && !offen.some(r => ['verbinder', 'latte', 'beplankung'].includes(r.key)));
  // #103 Die Vorlage ist auf die Fassung v4 nachgezogen: gewaehlt ist die 1050-mm-Stange,
  // und die gespeicherte Zerlegung des Wandelements fuehrt dieselbe Laenge — nur dann loest
  // die Position nach [P-14] ueberhaupt auf (Mass gegen Mass, keine Umrechnung).
  ok('Vorlage nutzt die zur Wand passende Stangenlänge (1050 mm)',
    // T10: die 1050-mm-Stange steht als Baugruppe „Gewindestange unten“ (`gs_unten`).
    rsMw.find(r => r.key === 'gs_unten').produktId === 'gewindestange-m10-1050'
    && rsMw.find(r => r.key === 'gs_unten').status === 'ok'
    && mw.wandelement.prestress.rod_lengths_mm.join() === '1050'
    && mw.wandelement.rod_mm === 1050);
  ok('Vorlage: Boden- und Kopfblech getrennt bepreist',
    // [A-10] 3000 mm = 2 × 1250 + 2 × 250 ([A-11]-stoßfrei; je eigene Position mit eigenem Preis), Kopfblech 3 × 1000.
    rsMw.filter(r => r.key === 'blech_boden').map(r => r.produktId + ':' + r.menge + '@' + r.ep).join()
      === 'blech-bodenblech-1250:2@22.5,blech-bodenblech-250:2@4.5'
    && rsMw.find(r => r.key === 'blech_kopf').ep === 18
    && rsMw.filter(r => /^blech_(boden|kopf)$/.test(r.key)).reduce((a, r) => a + r.menge, 0)
       === mwFrisch.bom.stahlblech_module);
  // Mit dem Wegfall der Beplankung ([Z-4]) hatte die Musterwand voruebergehend GAR keinen
  // vorlaeufigen Katalogwert mehr, und der Test hielt genau das fest. Seit die Vorlage die
  // Bodenblech-Standardlaengen fuehrt ([A-10]), gibt es wieder einen — ausdruecklich gewollt:
  // die Bleche sind fachlich unbestaetigte Beispielwerte und MUESSEN als solche gekennzeichnet
  // sein. Geprueft wird deshalb nicht mehr ihre Abwesenheit, sondern die Faehigkeit, um die es
  // immer ging: ein vorlaeufiger Wert bleibt an seiner Position als vorlaeufig ERKENNBAR
  // ([P-12]) — sonst stuende eine unbestaetigte Zahl unmarkiert in der Baustellenliste.
  ok('Vorlage: Produkt-Hinweise werden an der Position weitergefuehrt ([P-12])',
    rsMw.some(r => r.produkt && r.produkt.hinweis && r.hinweis === r.produkt.hinweis));
  const vorlaeufig = rsMw.filter(r => r.produkt && /vorläufig/.test(r.produkt.hinweis || ''));
  ok('jeder vorläufige Katalogwert ist an seiner Position als vorläufig erkennbar ([P-12])',
    vorlaeufig.length > 0 && vorlaeufig.every(r => r.hinweis === r.produkt.hinweis
      && /vorläufig/.test(r.hinweis)));
  ok('[A-10] der vorläufige Wert der Musterwand ist das Spannblech unten — nicht Latte oder Beplankung',
    vorlaeufig.every(r => r.key === 'blech_boden')
    && !rsMw.some(r => ['latte', 'beplankung'].includes(r.key)));
  ok('Vorlage bleibt im oeffentlichen Projektformat v2 (kein Bruch)',
    store.projektObjekt(mw.id).version === 2 && JSON.parse(vorlageDatei(V_WAND)).version === 2);
}

// 7f) Ressourcen-/Formattrennung bleibt auch fuer die Vorlagen bestehen
// Die Gegenrichtung (Wandvorlage im KATALOG-Import) liegt seit #108 in Modul 10 und wird
// dort geprueft; hier bleibt der Weg, der Modul 0 gehoert.
await $('f-import').dispatch('change', { target: { files:[kFile(vorlageDatei(V_KAT), V_KAT)], value:'x' } });
ok('Katalogvorlage im Projekt-Import -> klare Meldung, kein Dialog',
  /Bauteilkatalog/.test(msgTxt()) && $('msg').className === 'msg err' && $('imp-overlay').hidden === true);

// 7g) Nicht erreichbare Vorlage: sichtbarer Fehler, kein Schreiben
const echtesFetch = globalThis.fetch;
globalThis.fetch = async () => ({ ok:false, status:404, text: async () => '' });
const standVorFehler = stand(), katVorFehler = JSON.stringify(store.holeKatalog());
await $('btn-vorlage-wand').dispatch('click');
ok('fehlende Wandvorlage -> Fehlermeldung, kein Dialog, kein Element',
  $('imp-overlay').hidden === true && $('msg').className === 'msg err'
  && /Musterwand nicht geladen/.test(msgTxt()) && /HTTP 404/.test(msgTxt()) && stand() === standVorFehler);
ok('der Katalog bleibt dabei unveraendert (die Wandvorlage ruehrt ihn nie an)',
  JSON.stringify(store.holeKatalog()) === katVorFehler);
globalThis.fetch = echtesFetch;

// --- 8) Projektplaner-Baumliste (Etappe C3.1, Issue #26, [L-6]/[L-10]/[L-11]/[L-12]) ---
// Geuebt wird die ECHTE Modul-0-Oberflaeche: Baumliste Projekt -> Geschoss -> Wand,
// alle Formulare als Popup. Kern der Etappe: mehrere Projekte nebeneinander, Kopfdaten
// am Projekt, ein Bauteilkatalog je Projekt — und eine streng hierarchische Aktivierung,
// bei der Auf-/Zuklappen reine Anzeige bleibt.
{
  const projekte = () => store.listeProjekte();
  const prjSlot = () => localStorage.getItem('sembla:projekte');
  const baumHtml = () => $('tr-baum').innerHTML;
  /** Ist im gerenderten Baum ein bestimmter Knopf gesperrt (mit Begruendung)? */
  const gesperrt = (act, id) => new RegExp(
    '<button[^>]*data-act="' + act + '" data-id="' + id + '" disabled title="[^"]+"').test(baumHtml());
  const sichtbar = (act, id) => new RegExp(
    'data-act="' + act + '" data-id="' + id + '"').test(baumHtml());
  /** Ist der Knoten aufgeklappt? (Der Klapp-Knopf traegt ▾ bzw. ▸.) */
  const offen = (id) => new RegExp('data-act="klapp" data-id="' + id + '">▾').test(baumHtml());
  const aufklappen = (id) => { if (!offen(id)) baum('klapp', id); };

  // 8a) Die Oberflaeche besteht aus Baumliste + Layout-Editor — kein Formularblock mehr
  ok('Abschnitt „Projekte" mit der Hierarchie im Titel',
    /<h2>Projekte /.test(html) && /Projekt → Geschoss → Wand/.test(html));
  ok('die Hauptflaeche traegt nur Baumliste und Layout-Editor',
    /<div id="tr-baum"><\/div>/.test(html)
    && !/<h2>Wandelement anlegen/.test(html) && !/<h2>Projekt-Kopfdaten/.test(html)
    && !/<h2>Gespeicherte Wandelemente/.test(html) && !/<h2>Projektplanung/.test(html));
  // #108: Der Katalog ist NICHT mehr dabei — seine Pflege ist eine eigene Seite (Modul 10).
  ok('alle Formulare liegen in Popups (Projekt/Geschoss/Wand)',
    /<div class="overlay" id="pp-overlay" hidden>/.test(html)
    && /<div class="overlay" id="gp-overlay" hidden>/.test(html)
    && /<div class="overlay" id="wp-overlay" hidden>/.test(html)
    && !/id="kat-overlay"/.test(html));
  ok('die alten Formularfelder der Projektplanung sind verschwunden',
    !/id="pl-geb"/.test(html) && !/id="pl-gs"/.test(html) && !/id="pl-neu"/.test(html)
    && !/id="w-filter"/.test(html) && !/id="tbody"/.test(html));
  ok('die Gebaeude-Ebene taucht in der Oberflaeche nicht mehr auf ([L-6])',
    !/Gebäude anlegen/.test(html) && !/Aktives Gebäude/.test(html));
  ok('Hinweis nennt Klappzustand, Hierarchie und Vorgabecharakter ([L-3]/[L-5]/[L-10])',
    /\[L-10\]/.test(html) && /\[L-5\]/.test(html) && /\[L-3\]/.test(html)
    && /unabhängig auf- und zuklappen/.test(html));
  // #68, abgeloest durch T6 (Felix Bauroth 12.12.2026): der Dialog fuehrt die Projektinfos fuer
  // das Schriftfeld des neuen Planlayouts (Bauvorhaben, Bauherr, Projekt-Nr., Index, Gezeichnet,
  // Freigabe, Datum); Planverfasser und Phase bleiben in Modul 7, die Plan-Nr. vergibt der Export.
  ok('T6 Projekt-Popup fuehrt die Projektinfos des Schriftfelds ([L-11]/[L-12])',
    /<textarea id="pp-bauherr"/.test(html) && /<textarea id="pp-bauvorhaben"/.test(html)
    && /id="pp-projekt-nr"/.test(html) && /id="pp-index"/.test(html) && /id="pp-gez"/.test(html)
    && /id="pp-freigabe"/.test(html) && /id="pp-datum"/.test(html)
    && !/id="pp-planverf"/.test(html) && !/id="pp-phase"/.test(html) && !/id="pp-plannr"/.test(html)
    && /<select id="pp-katalog"/.test(html) && /\[L-11\]/.test(html) && /\[L-12\]/.test(html));
  ok('T6 der Projekt-Dialog nennt Modul 7 als Pflegeort von Planverfasser und Phase',
    /Planverfasser und Phase werden in <b>Modul 7 „Wandmontageplan“<\/b> gepflegt/.test(html)
    && /Plan-Nr\. vergibt der Export/.test(html));
  ok('T6 Exportdialog bietet „Planlayout neu“ an',
    /id="exp-zeichnungen-planlayout"/.test(html) && /Planlayout neu/.test(html)
    && /id="exp-zeichnungen-einpassen"/.test(html) && /auf A3 einpassen/.test(html));

  // 8b) Mehrere Projekte nebeneinander ([L-6]) ------------------------------
  const vorher = projekte().length;
  const pB = await projektAnlegen('Halle Süd', { bauherr:'AWG eG' });
  // #68: Planverfasser und Plan-Nr. sind keine Dialogfelder mehr — sie bleiben Projekt-
  // bestand und werden hier ueber den Storage-Pfad gesetzt (Erhalt wird unten geprueft).
  store.setzeKopfdaten({ planverfasser: 'Polycare', plan_nr: '07' });
  ok('[L-6] zweites Projekt liegt neben dem ersten', projekte().length === vorher + 1);
  ok('[L-6] das neu angelegte Projekt ist aktiv und bringt ein Geschoss mit',
    store.holeMappe().projekt.id === pB.projekt.id
    && pB.gebaeude.length === 1 && pB.gebaeude[0].geschosse.length === 1);
  ok('Projekt-Dialog schliesst und meldet die Anlage',
    $('pp-overlay').hidden === true && /angelegt/.test(trMsgTxt()) && !trFehler());
  ok('[L-6] die Mappen liegen als Liste im eigenen Speicherschluessel',
    Array.isArray(JSON.parse(prjSlot())) && JSON.parse(prjSlot()).length === projekte().length
    && localStorage.getItem('sembla:projektmappe') === null);
  ok('[L-6] jede Mappe behaelt ihre eigene Formatversion v2',
    JSON.parse(prjSlot()).every(m => m.version === MAPPE.MAPPE_VERSION));
  ok('Stand nennt Projekte, Geschosse und Waende',
    /2 Projekt\(e\)/.test($('tr-stand').textContent) && /Mappenformat v2/.test($('tr-stand').textContent));

  // 8c) Kopfdaten leben am Projekt ([L-11]) ---------------------------------
  const gsB = store.aktivesGeschossId();
  ok('[L-11] Kopfdaten stehen am Projekt, nicht am Wandelement',
    store.holeMappe().projekt.kopfdaten.bauherr === 'AWG eG'
    && store.holeMappe().projekt.kopfdaten.plan_nr === '07');
  const idB = wandAnlegen(gsB, { name:'Wand Süd 1' });
  // #56: Der Katalog wird ausdruecklich geladen (frueher tat das der entfallene
  // Anlegen-Handler nebenbei). Seit #102 ist der Standardkatalog EINE unveraenderliche
  // Vorlagenressource mit kanonischer Kennung: beide Projekte zeigen darauf, und getrennt
  // werden sie erst durch den Kopierschutz beim ersten Schreiben (s. [L-12] weiter unten).
  ladeStandardkatalog();
  ok('[L-11] die Wand des Projekts bekommt dessen Kopfdaten', (() => {
    const k = store.wirksameKopfdaten(idB);
    return k.quelle === 'projekt' && k.kopfdaten.bauherr === 'AWG eG' && k.kopfdaten.name === 'Halle Süd';
  })());
  ok('[L-11] Modul 0 schreibt eingaben.projekt nicht mehr — es gibt keinen Weg dorthin',
    JSON.stringify(store.holeEingaben(idB).projekt) === '{}'
    && !/mergeEingaben\('projekt'/.test(src) && !/id="pj-/.test(html));
  ok('[L-11] der Export traegt die wirksamen Kopfdaten',
    store.projektObjekt(idB).eingaben.projekt.bauherr === 'AWG eG'
    && store.projektObjekt(idB).eingaben.projekt.name === 'Halle Süd');
  // Bearbeiten fuellt den Dialog aus dem Projekt und schreibt nur mit „Speichern"
  baum('prj-bearbeiten', pB.projekt.id);
  ok('Projekt bearbeiten: Dialog ist aus dem Projekt vorbelegt',
    $('pp-overlay').hidden === false && $('pp-name').value === 'Halle Süd'
    && $('pp-bauherr').value === 'AWG eG');
  ok('#68 der Bearbeiten-Dialog bietet die Vorlage NICHT an — bestehende Projekte werden nie umgestellt',
    !/__vorlage__/.test($('pp-katalog').innerHTML));
  const prjVorAbbruch = prjSlot();
  $('pp-bauherr').value = 'Verworfen';
  ppAbbruchTest();
  function ppAbbruchTest(){ $('pp-cancel').dispatch('click'); }
  ok('Abbrechen im Projekt-Dialog schreibt nichts',
    prjSlot() === prjVorAbbruch && store.holeMappe().projekt.kopfdaten.bauherr === 'AWG eG');
  baum('prj-bearbeiten', pB.projekt.id);
  $('pp-bauherr').value = 'AWG Musterstadt eG';
  await $('pp-speichern').dispatch('click');
  ok('#68 Speichern aendert die Bauherrenschaft — die uebrigen Kopfdaten bleiben unveraendert erhalten',
    store.holeMappe().projekt.kopfdaten.bauherr === 'AWG Musterstadt eG'
    && store.holeMappe().projekt.kopfdaten.planverfasser === 'Polycare'
    && store.holeMappe().projekt.kopfdaten.plan_nr === '07');
  baum('prj-bearbeiten', pB.projekt.id);
  $('pp-bauherr').value = '';
  await $('pp-speichern').dispatch('click');
  ok('[L-11] ein leeres Feld loescht genau dieses Feld — die uebrigen bleiben',
    store.holeMappe().projekt.kopfdaten.bauherr === undefined
    && store.holeMappe().projekt.kopfdaten.plan_nr === '07');

  // 8d) Aktivierung ist streng hierarchisch ([L-10]) ------------------------
  ok('[L-10] das Geschoss des nicht aktiven Projekts ist gesperrt und nennt den Grund',
    gesperrt('gs-aktiv', gs0)
    && new RegExp('data-act="gs-aktiv" data-id="' + gs0 + '" disabled title="[^"]*Testprojekt')
         .test(baumHtml()));
  ok('[L-10] das Geschoss des aktiven Projekts ist nicht gesperrt',
    !gesperrt('gs-aktiv', gsB) || store.aktivesGeschossId() === gsB);
  baum('gs-aktiv', gs0);
  ok('[L-10] ein gesperrter Weg wird abgewiesen und benannt',
    trFehler() && /Testprojekt/.test(trMsgTxt()) && store.aktivesGeschossId() === gsB);
  ok('[L-10] dabei wurde das fremde Projekt NICHT still mitaktiviert',
    store.holeMappe().projekt.id === pB.projekt.id);

  // Auf-/Zuklappen ist reine Anzeige und aendert keinen Zeiger
  const zeiger = () => [store.aktivesProjektId(), store.aktivesGeschossId(), store.aktivId()].join('|');
  const zeigerVor = zeiger();
  aufklappen(prj0.projekt.id);
  baum('klapp', prj0.projekt.id);
  ok('[L-10] Zuklappen ist reine Anzeige und aendert keinen Zeiger',
    !offen(prj0.projekt.id) && !sichtbar('gs-aktiv', gs0) && zeiger() === zeigerVor);
  baum('klapp', prj0.projekt.id);
  ok('[L-10] ein nicht aktives Projekt laesst sich aufklappen und ansehen',
    offen(prj0.projekt.id) && sichtbar('gs-aktiv', gs0) && zeiger() === zeigerVor);

  // Wand eines fremden Geschosses: gesperrt, und der Direktaufruf wird abgewiesen
  aufklappen(prj0.projekt.id);
  aufklappen(gs0);
  ok('[L-10] Wand in fremdem Geschoss ist gesperrt', gesperrt('wand-aktiv', idOhneWind));
  baum('wand-aktiv', idOhneWind);
  ok('[L-10] Direktaufruf wird abgewiesen und nennt das Geschoss',
    trFehler() && /Geschoss/.test(trMsgTxt()) && store.aktivId() === idB);

  // Projektwechsel hebt die Zeiger darunter auf, statt sie umzubiegen
  baum('prj-aktiv', prj0.projekt.id);
  ok('[L-10] Projektwechsel hebt Geschoss- und Wandzeiger auf',
    store.holeMappe().projekt.id === prj0.projekt.id
    && store.aktivesGeschossId() === null && store.aktivId() === null);
  baum('gs-aktiv', gs0);
  baum('wand-aktiv', idOhneWind);
  ok('[L-10] im aktiven Pfad greifen beide Aktivierungen',
    store.aktivesGeschossId() === gs0 && store.aktivId() === idOhneWind);

  // 8e) Geschoss-Popup: Hoehe ist Vorgabe ([L-5]) ---------------------------
  const gsNeu = geschossAnlegen(prj0.projekt.id, 'OG', 2600);
  ok('Geschoss ueber den Dialog angelegt und aktiv',
    MAPPE.findeGeschoss(store.holeMappe(), gsNeu)?.geschoss.name === 'OG'
    && store.aktivesGeschossId() === gsNeu);
  ok('[L-5] die Geschosshoehe wird als Lagenzahl benannt',
    /2600 mm = 13 Lagen/.test(trMsgTxt()));
  ok('[L-10] das Anlegen hebt den Wandzeiger des alten Geschosses auf', store.aktivId() === null);
  // #50: derselbe Wert heisst in der Oberflaeche durchgaengig Standard-Wandhoehe.
  ok('#50 Modul 0 nennt den Vorgabewert Standard-Wandhoehe, nicht mehr Geschosshoehe',
    !/Geschosshöhe/.test(html) && /Standard-Wandhöhe \(mm\)/.test(html));
  ok('#50 auch die Meldung zum Geschoss spricht von der Standard-Wandhoehe',
    /Standard-Wandhöhe 2600 mm = 13 Lagen/.test(trMsgTxt()));
  // #56: Die Vorgabe steht jetzt im Hoehenfeld des GESCHOSSEDITORS ([L-5] unveraendert);
  // Modul 0 haelt sie nur noch am Geschoss. Die Wand entsteht mit abweichender Hoehe.
  const idOg = wandAnlegen(gsNeu, { name: 'Wand OG 1', hoehe: 2400 });
  ok('[L-5] die Vorgabe bleibt frei aenderbar und wird nie zurueckgeschrieben',
    store.holeElement(idOg).wandelement.height_mm === 2400
    && MAPPE.findeGeschoss(store.holeMappe(), gsNeu).geschoss.hoehe_mm === 2600);
  // krumme Geschosshoehe wird angenommen und benannt, nie gerundet
  const gsKrumm = geschossAnlegen(prj0.projekt.id, 'Zwischengeschoss', 2550);
  ok('[L-5] krumme Geschosshoehe wird angenommen und benannt, nicht gerundet',
    MAPPE.findeGeschoss(store.holeMappe(), gsKrumm).geschoss.hoehe_mm === 2550
    && /kein Vielfaches/.test(trMsgTxt()));
  baum('gs-bearbeiten', gsKrumm);
  $('gp-hoehe').value = 'abc';
  $('gp-speichern').dispatch('click');
  ok('unsinnige Geschosshoehe wird abgewiesen, der Dialog bleibt offen',
    $('gp-overlay').hidden === false && $('gp-msg').className === 'msg err'
    && MAPPE.findeGeschoss(store.holeMappe(), gsKrumm).geschoss.hoehe_mm === 2550);
  $('gp-hoehe').value = '';
  $('gp-name').value = 'ZG';
  $('gp-speichern').dispatch('click');
  ok('Geschoss umbenennen und Hoehe aufheben in einem Zug',
    MAPPE.findeGeschoss(store.holeMappe(), gsKrumm).geschoss.name === 'ZG'
    && MAPPE.findeGeschoss(store.holeMappe(), gsKrumm).geschoss.hoehe_mm === null);

  // 8f) Wand-Popup „Bearbeiten": seit dem Entscheid vom 03.11.2026 reine Anzeige ----
  // Der Wandname wird aus Geschosskuerzel und Wandnummer gebildet (`Wand_OG-<Nr>`) und
  // ist NICHT frei aenderbar; die Geometrie gehoert weiter Modul 1 ([P-1]).
  const ogName = store.wandVerortung(idOg).wand.name;
  ok('Wandname: die Wand im OG heisst nach Kuerzel und Gebaeudenummer, nicht nach dem Anlagenamen',
    /^Wand_OG-\d+$/.test(ogName)
    && ogName === MAPPE.wandName('OG', store.wandVerortung(idOg).wand.nr)
    && store.holeElement(idOg).name === ogName && store.holeElement(idOg).wandelement.name === ogName);
  baum('wand-bearbeiten', idOg);
  ok('#56 Bearbeiten zeigt den Namen nur an und verweist auf Modul 1 und den Geschosseditor',
    /Modul&nbsp;1/.test($('wp-sub').innerHTML) && /Geschosseditor/.test($('wp-sub').innerHTML)
    && /nicht\s+frei änderbar/.test($('wp-sub').innerHTML)
    && $('wp-name-zeile').hidden === false && $('f-name').value === ogName
    && $('wp-titel').textContent === 'Wand: ' + ogName);
  ok('#56 die gespeicherte Geometrie steht dort nur als Anzeige',
    /Länge: 2000 mm/.test($('wp-hinweis').innerHTML) && /Höhe: 2400 mm/.test($('wp-hinweis').innerHTML));
  ok('Bearbeiten blendet die Importwege aus', $('wp-quellen').hidden === true);
  $('wp-cancel').dispatch('click');
  ok('[L-4] Umbenennen einer eingetragenen Wand wird benannt abgewiesen (Speicher und Mappe), nichts aendert sich', (() => {
    const vorherEl = JSON.stringify(store.holeElement(idOg)), vorherM = JSON.stringify(store.holeMappe());
    let f1 = null, f2 = null;
    try { store.umbenennen(idOg, 'Wand OG Nord'); } catch (e) { f1 = e; }
    try { MAPPE.benenneUm(store.holeMappe(), idOg, 'Wand OG Nord'); } catch (e) { f2 = e; }
    return !!f1 && /nicht frei änderbar/.test(f1.message) && f1.message.includes(ogName)
      && !!f2 && /nicht frei änderbar/.test(f2.message)
      && JSON.stringify(store.holeElement(idOg)) === vorherEl
      && JSON.stringify(store.holeMappe()) === vorherM
      && store.holeElement(idOg).wandelement.height_mm === 2400;
  })());
  ok('[L-4] auch ein Schreiben mit fremdem Namen ueber store.speichere erzwingt den erzeugten Namen', (() => {
    const e = store.holeElement(idOg);
    store.speichere('Wand OG Nord', { ...e.wandelement, name: 'Wand OG Nord' }, idOg);
    const nach = store.holeElement(idOg);
    return nach.name === ogName && nach.wandelement.name === ogName
      && store.wandVerortung(idOg).wand.name === ogName;
  })());

  // 8g) Lage: Abweichung wird gemeldet, nie angeglichen ([L-3]) -------------
  store.verorteWand(idOg, gsNeu, { lage: { start_mm:{ x:250, y:625 }, richtung:'x', laenge_grid: 20 } });
  ok('[L-3] die Baumliste meldet die Laengenabweichung sichtbar',
    /Lage 250\/625 mm/.test(baumHtml()) && /2500 mm/.test(baumHtml())
    && /class="abw"/.test(baumHtml()) && /\[L-3\]/.test(baumHtml()));
  ok('[L-3] das Wandelement wurde dabei nicht angeglichen',
    store.holeElement(idOg).wandelement.length_mm === 2000);
  // Felix 07.12.2026: klarer Wortlaut und Knopf „Wandelement auf Plan-Länge neu rechnen“.
  ok('[L-3] Wortlaut „Plan 2500 mm ≠ gerechnete Wand 2000 mm“ samt Knopf',
    /Plan 2500 mm ≠ gerechnete Wand 2000 mm/.test(baumHtml())
    && new RegExp('data-act="wand-planlaenge" data-id="' + idOg + '"').test(baumHtml())
    && /Wandelement auf Plan-Länge neu rechnen/.test(baumHtml()));
  {
    const vorL3 = store.holeElement(idOg);
    const lageL3 = JSON.stringify(store.wandVerortung(idOg).wand.lage);
    baum('wand-planlaenge', idOg);
    ok('[L-3] Knopf rechnet das Wandelement auf die Plan-Länge neu (Lage bleibt)',
      store.holeElement(idOg).wandelement.length_mm === 2500
      && JSON.stringify(store.wandVerortung(idOg).wand.lage) === lageL3
      && !trFehler() && /Plan-Länge 2500 mm neu gerechnet/.test(trMsgTxt()));
    ok('[L-3] danach keine Abweichung mehr in der Baumliste',
      !/gerechnete Wand/.test(baumHtml()) && !/data-act="wand-planlaenge"/.test(baumHtml()));
    store.speichere(vorL3.name, vorL3.wandelement, idOg);   // Ausgangsstand fuer die Folgepruefungen
  }

  // 8h) Nicht zugeordnete Waende werden gemeldet, nie bereinigt ([L-4]) -----
  const idFrei = store.speichere('Streuner', buildWall('Streuner', 1000, 2000, []));
  store.setzeAktivesGeschoss(gsNeu);
  ok('[L-4] eine Wand ohne Projekt steht in der Warnbox mit Zuordnen-Weg',
    $('tr-warn').hidden === false && /keinem Projekt/.test($('tr-warn').innerHTML)
    && /Streuner/.test($('tr-warn').innerHTML)
    && new RegExp('data-act="wand-zuordnen" data-id="' + idFrei + '"').test($('tr-warn').innerHTML));
  // #88: Zugeordnet wird ins aktive Geschoss — mit einer sichtbaren Initialposition am
  // GESPEICHERTEN Geschossursprung ([K-4]). Abgeleitet wird ausschliesslich aus Mappe und
  // Wandelement: Richtung x, Mittellinie eine halbe Wandbreite neben dem Ursprung, Laenge
  // aus dem Wandelement (1000 mm = 8 Raster). Erfunden wird nichts.
  baum('wand-zuordnen', idFrei, 'tr-warn');
  {
    const u88 = MAPPE.ursprung(store.holeMappe(), gsNeu);
    const l88 = store.wandVerortung(idFrei) ? store.wandVerortung(idFrei).wand.lage : null;
    ok('#88 Zuordnen traegt sie ins aktive Geschoss ein — verortet am Geschossursprung',
      store.wandVerortung(idFrei)?.geschoss.id === gsNeu
      && !!l88 && l88.richtung === 'x' && l88.orientierung === '+x'
      && l88.start_mm.x === u88.x && l88.start_mm.y === u88.y + CON.HALB_BREITE_MM
      && l88.laenge_grid === store.holeElement(idFrei).wandelement.length_mm / CON.GRID_MM
      && l88.laenge_grid === 8
      && !store.mappeReferenzen().unverortet.includes(idFrei));
    ok('#88 [L-1] die Initialposition ist eine gueltige Lage und wird benannt',
      CON.lageFehler(l88).length === 0
      && /am Geschossursprung/.test(trMsgTxt()) && /frei verschiebbar/.test(trMsgTxt())
      && !trFehler());
    ok('#88 sie ist unbemasst — es entsteht keine Bemassung und keine Fixierung',
      MAPPE.bemassungen(store.holeMappe(), gsNeu).length === 0);
    ok('#88 (must-not) kein Schema-, Mappen- oder Projektformatsprung, Mappe gueltig',
      store.SCHEMA_VERSION === 8 && MAPPE.MAPPE_VERSION === 2 && store.PROJEKT_VERSION === 2
      && MAPPE.validiereMappe(store.holeMappe()).length === 0);
  }
  // #88: Ohne ableitbare Rasterlaenge wird KEINE Position erfunden — der Grund steht da.
  {
    const krumm = store.speichere('Krumme Laenge 88',
      { ...buildWall('Krumme Laenge 88', 1000, 2000, []), length_mm: 1010 });
    baum('wand-zuordnen', krumm, 'tr-warn');
    ok('#88 (Muss 5) eine Wand ohne Rasterlaenge wird ohne Lage eingetragen und der Grund benannt',
      store.wandVerortung(krumm)?.geschoss.id === gsNeu
      && store.wandVerortung(krumm).wand.lage === null
      && /kein Vielfaches von 125 mm/.test(trMsgTxt())
      && /keine Position erfunden/.test(trMsgTxt()));
    store.loesche(krumm);
  }
  ok('[L-4] verwaister Eintrag wird gemeldet, loescht aber nie ein Wandelement', (() => {
    store.setzeMappe(MAPPE.setzeWand(store.holeMappe(), gsNeu, { id:'w-geist', name:'Geist' }));
    // Auch der verwaiste Eintrag traegt den erzeugten Namen (Wand_OG-<Nr>) — benannt wird er damit.
    const geistName = MAPPE.findeWand(store.holeMappe(), 'w-geist').wand.name;
    return /^Wand_OG-\d+$/.test(geistName) && /Verwaiste Einträge/.test($('tr-warn').innerHTML)
      && $('tr-warn').innerHTML.includes(geistName) && store.holeElement(idFrei) !== null;
  })());
  confirmAntwort = true;
  baum('wand-loeschen', 'w-geist');
  ok('[L-4] ein verwaister Eintrag laesst sich ausdruecklich entfernen',
    store.wandVerortung('w-geist') === null && store.mappeReferenzen().verwaist.length === 0);

  // 8i) Ein Bauteilkatalog je Projekt ([L-12]) ------------------------------
  ok('[L-12] das aktive Projekt kennt seinen Katalog', (() => {
    const st = store.katalogStatus();
    return st.status === 'ok' && st.id === store.holeMappe().katalog
      && st.katalog.id === store.holeKatalog().id;
  })());
  // #102: Beide Projekte zeigen hier auf DIESELBE unveraenderliche Vorlagenressource — genau
  // das ist gewollt, weil „Standardkatalog" immer denselben Repo-Inhalt bedeuten muss. Eigene
  // Kataloge bleiben davon unberuehrt (Gegenprobe), und getrennt wird erst beim Schreiben.
  ok('[L-12] das andere Projekt haengt an der kanonischen Standardvorlage',
    store.projektMappe(pB.projekt.id).katalog === store.vorlagenKatalogId()
    && store.projektMappe(pB.projekt.id).katalog === store.holeMappe().katalog
    && KAT.istVorlagenKatalog(store.katalogNachId(store.vorlagenKatalogId())));
  // Zuordnung ausdruecklich aufheben — danach wird das gemeldet, nicht geraten
  baum('prj-aktiv', pB.projekt.id);
  baum('prj-bearbeiten', pB.projekt.id);
  $('pp-katalog').value = '';
  await $('pp-speichern').dispatch('click');
  ok('[L-12] ohne Zuordnung wird das gemeldet, kein Katalog geraten',
    store.holeKatalog() === null && store.katalogStatus().status === 'nicht_zugeordnet'
    && /kein Bauteilkatalog zugeordnet/.test($('tr-warn').innerHTML));
  baum('prj-bearbeiten', pB.projekt.id);
  // #131: Das Dropdown folgt der HERKUNFT — Repo-Fassungen stehen als Fassungseintraege
  // (Wert = Pfad, beim Speichern frisch geladen), eigene Kataloge mit ihrer Kennung.
  // Vorlagen-SNAPSHOTS erscheinen nicht mehr als eigene Eintraege.
  ok('Projekt-Dialog bietet eigene Kataloge und die Repo-Fassungen zur Wahl',
    /kein Katalog zugeordnet/.test($('pp-katalog').innerHTML)
    && /Standardkataloge \(aus dem Repo\)/.test($('pp-katalog').innerHTML)
    && $('pp-katalog').innerHTML.includes(KAT.VORLAGE_KATALOG_PFAD)
    && store.listeKataloge().filter(k => !KAT.istVorlagenKatalog(k))
         .every(k => $('pp-katalog').innerHTML.includes(k.id))
    && !/Weitere Fassungen/.test($('pp-katalog').innerHTML)
    && !/nur lesen/.test($('pp-katalog').innerHTML));
  $('pp-katalog').value = store.listeKataloge()[0].id;
  await $('pp-speichern').dispatch('click');
  ok('[L-12] die Zuordnung haengt danach am Projekt',
    store.holeMappe().katalog === store.listeKataloge()[0].id
    && store.holeKatalog().id === store.listeKataloge()[0].id);
  ok('[L-12] der wirksame Katalog folgt dem aktiven Projekt', (() => {
    const hier = store.holeKatalog().id;
    baum('prj-aktiv', prj0.projekt.id);
    const dort = store.holeKatalog().id;
    baum('prj-aktiv', pB.projekt.id);
    return hier !== dort;
  })());

  // 8j) Projekt loeschen: Struktur weg — die zugeordneten Wandelemente gehen NUR
  //     auf ausdrueckliche Nachfrage mit ([L-4], #85). Beide Antworten werden hier
  //     einzeln gefahren; die zweite Abfrage wird nie pauschal mitbejaht.
  confirmFolge = [];
  confirmAntwort = false;
  const anzahlPrjVor = projekte().length;
  baum('prj-loeschen', pB.projekt.id);
  ok('Loeschen ohne Bestaetigung passiert nicht', projekte().length === anzahlPrjVor);

  // (i) Sicherheitsabfrage JA, Zusatzfrage NEIN — das bisher zugesicherte Verhalten
  const elementeVor = store.listeElemente().length;
  confirmTexte.length = 0;
  confirmFolge = [true, false];
  baum('prj-loeschen', pB.projekt.id);
  ok('#85 es kommen GENAU ZWEI getrennte Abfragen — Struktur und Wandelemente',
    confirmFolge.length === 0 && confirmTexte.length === 2);
  ok('#85 die Zusatzfrage nennt Anzahl und Namen VOR dem Loeschen',
    // Die Wand heisst seit dem Entscheid vom 03.11.2026 `Wand_<Kuerzel>-01` (erste Wand des
    // Gebaeudes), nicht mehr nach dem beim Anlegen mitgegebenen Namen.
    /1 zugeordnete\(s\) Wandelement\(e\)/.test(confirmTexte[1])
    && /^Wand_[A-Z0-9]{1,2}-01$/.test(store.holeElement(idB).name)
    && confirmTexte[1].includes(store.holeElement(idB).name));
  ok('[L-4] Projekt entfernt, Wandelemente bleiben erhalten',
    projekte().length === anzahlPrjVor - 1 && store.listeElemente().length === elementeVor
    && store.holeElement(idB) !== null);
  ok('[L-4] die Waende gelten danach als nicht eingetragen und werden gemeldet',
    store.wandVerortung(idB) === null && /keinem Projekt/.test($('tr-warn').innerHTML));
  ok('[L-10] die Zeiger des geloeschten Projekts sind aufgehoben',
    store.aktivesProjektId() === null && store.aktivesGeschossId() === null);
  ok('Loeschmeldung nennt den Verbleib der Wandelemente',
    /0 Wandelement\(e\) entfernt, 1 erhalten/.test(trMsgTxt())
    && /nicht eingetragen/.test(trMsgTxt()) && !trFehler());

  // (ii) Beide Abfragen JA — die zugeordnete Wand geht mit, fremde bleiben (#85)
  const pC = await projektAnlegen('Mitloeschprojekt #85');
  const idC = wandAnlegen(store.aktivesGeschossId(), { name: 'Wand C1' });
  const elementeVorC = store.listeElemente().length;
  confirmTexte.length = 0;
  confirmFolge = [true, true];
  baum('prj-loeschen', pC.projekt.id);
  ok('#85 auch hier zwei getrennte Abfragen', confirmFolge.length === 0 && confirmTexte.length === 2);
  ok('#85 Zusatzfrage bejaht: das zugeordnete Wandelement ist mit entfernt',
    store.holeElement(idC) === null && store.listeElemente().length === elementeVorC - 1
    && store.projektMappe(pC.projekt.id) === null);
  ok('#85 kein Wandelement ausserhalb des geloeschten Projekts',
    store.holeElement(idB) !== null && store.holeElement(idOhneWind) !== null);
  ok('#85 die Meldung bilanziert entfernte und erhaltene Wandelemente',
    /1 Wandelement\(e\) entfernt, 0 erhalten/.test(trMsgTxt()) && !trFehler());
  confirmFolge = [];

  // 8k) Mappen-Datei: Sichern und Wiedereinlesen ----------------------------
  store.setzeAktivesProjekt(prj0.projekt.id);
  // Der reine Struktur-Weg ([L-13]: „nur Struktur (JSON)“) ist seit #67 die
  // Mappen-Option des zentralen Exportdialogs — derselbe Inhalt, ein Zugang.
  zipCalls.length = 0;
  baumExportCsv('prj-export', prj0.projekt.id);
  $('exp-overlay')._sel = [{ value: 'mappe' }];
  $('exp-go').dispatch('click');
  const mappeDatei = zipCalls.length ? zipCalls[0].files[0].data : '';
  ok('Projekt-Export erzeugt eine Projektmappen-Datei v2',
    JSON.parse(mappeDatei).format === 'SEMBLA-Projektmappe'
    && JSON.parse(mappeDatei).version === 2
    && zipCalls.length && /^SEMBLA_Projektmappe_/.test(zipCalls[0].files[0].name));
  ok('die Mappen-Datei traegt keine Wandgeometrie ([L-3])',
    !mappeDatei.includes('courses') && !mappeDatei.includes('length_mm'));
  ok('die Mappen-Datei traegt die Kopfdaten des Projekts ([L-11])',
    'kopfdaten' in JSON.parse(mappeDatei).projekt);
  // Seit #86 laeuft auch die Mappendatei ueber den EINEN Importdialog: erst der
  // Pruefbericht, dann die Bestaetigung — geschrieben wird nichts vorher.
  await $('pi-datei').dispatch('change', {
    target: { files: [kFile(mappeDatei, 'mappe.json')], value: 'x' } });
  ok('#86 die Mappendatei zeigt erst den Pruefbericht, bevor etwas geschrieben wird',
    $('arc-overlay').hidden === false && $('pi-overlay').hidden === true
    && /nur Struktur/.test($('arc-bericht').innerHTML));
  $('arc-ueber').checked = true;           // dasselbe Projekt ist vorhanden ([L-13])
  await $('arc-go').dispatch('click');
  ok('Mappen-Import stellt dasselbe Projekt wieder her (Kennung bleibt)',
    store.holeMappe().projekt.id === prj0.projekt.id && projekte().length === anzahlPrjVor - 1);
  await $('pi-datei').dispatch('change', {
    target: { files: [kFile(JSON.stringify(store.projektObjekt(idOg)), 'wand.json')], value: 'x' } });
  ok('eine Wanddatei im Mappen-Import wird benannt abgewiesen',
    $('arc-fehler').hidden === false && /Wanddatei/.test($('arc-fehler').innerHTML)
    && $('arc-go').disabled === true);
  $('arc-cancel').dispatch('click');

  // 8l) Das Projektformat der Wanddateien bleibt unberuehrt
  ok('Projektformat der Wanddateien bleibt v2 (kein Bruch durch die Mappen-Liste)',
    store.projektObjekt(idOg).version === 2);
  ok('[L-3] der Wandspeicher traegt keine Lagedaten',
    !localStorage.getItem('sembla:elemente').includes('start_mm'));
}

// --- 8m) #68 Projektanlage: nur Bauherrenschaft, Standardkatalog vorbelegt --
// Der ECHTE Nutzerpfad am echten Dialog: oeffnen und Vorbelegung sehen, abbrechen ohne
// jede Spur, speichern ohne manuellen Katalogschritt — mit wirksamer `mappe.katalog`-
// Zuordnung, Wiederverwendung der vorhandenen Standardressource und unangetasteten
// Zuordnungen aller bestehenden Projekte.
{
  const prjSlot = () => localStorage.getItem('sembla:projekte');
  const katSlot = () => localStorage.getItem('sembla:kataloge');

  // (a) Oeffnen: Standardkatalog sichtbar vorbelegt, nichts persistiert
  const prjVor = prjSlot(), katVor = katSlot(), aktivVor = store.aktivesProjektId();
  $('tr-projekt-neu').dispatch('click');
  ok('#68 der Anlage-Dialog belegt den SEMBLA-Standardkatalog vor',
    // #131: Vorbelegt ist der FASSUNGSEINTRAG der aktuellen Fassung (Wert = Pfad) —
    // gespeichert wird sie frisch aus dem Repo, nie aus einem Browser-Snapshot.
    $('pp-katalog').value === '__fassung__:' + KAT.VORLAGE_KATALOG_PFAD
    && / — aktuelle Fassung/.test($('pp-katalog').innerHTML));
  ok('#68 das Oeffnen selbst schreibt nichts', prjSlot() === prjVor && katSlot() === katVor);

  // (b) Abbrechen: Projekt- UND Katalogspeicher bleiben byte-unveraendert
  $('pp-cancel').dispatch('click');
  ok('#68 Abbrechen laesst Projekt- und Katalogspeicher unveraendert',
    prjSlot() === prjVor && katSlot() === katVor && store.aktivesProjektId() === aktivVor);

  // (c) Speichern ohne manuellen Katalogschritt: wirksame Zuordnung zum Standardkatalog
  const anzahlVor = store.listeKataloge().length;
  const zuordnungenVor = JSON.stringify(store.listeProjekte().map(p => [p.projekt.id, p.katalog]));
  $('tr-projekt-neu').dispatch('click');
  $('pp-name').value = 'Katalogprojekt';
  $('pp-bauherr').value = 'AWG eG';
  await $('pp-speichern').dispatch('click');
  const st68 = store.katalogStatus();
  ok('#68 neues Projekt ist ohne manuellen Katalogschritt dem Standardkatalog zugeordnet',
    $('pp-overlay').hidden === true && !trFehler()
    && st68.status === 'ok' && /^SEMBLA Standardkatalog/.test(st68.katalog.name)
    && store.holeMappe().katalog === st68.id
    && store.holeMappe().projekt.kopfdaten.bauherr === 'AWG eG');
  ok('#68 dabei wurde KEIN zweiter Standardkatalog angelegt — die vorhandene Ressource gilt',
    store.listeKataloge().length === anzahlVor);
  ok('#68 bestehende Projekte behalten ihre bisherige Zuordnung',
    JSON.stringify(store.listeProjekte()
      .filter(p => p.projekt.id !== store.holeMappe().projekt.id)
      .map(p => [p.projekt.id, p.katalog])) === zuordnungenVor);

  // (d) Eine zweite Anlage verwendet DIESELBE Ressource wieder
  const ersteKatId = store.holeMappe().katalog;
  $('tr-projekt-neu').dispatch('click');
  $('pp-name').value = 'Katalogprojekt 2';
  await $('pp-speichern').dispatch('click');
  ok('#68 eine zweite Anlage verwendet dieselbe Standardressource wieder',
    store.holeMappe().katalog === ersteKatId && store.listeKataloge().length === anzahlVor);

  // (e) Eine bewusst gewaehlte andere vorhandene Katalogressource bleibt wirksam
  const eigener = store.setzeKatalog(KAT.leererKatalog('Eigener Katalog #68'));
  $('tr-projekt-neu').dispatch('click');
  $('pp-name').value = 'Eigenkatalogprojekt';
  $('pp-katalog').value = eigener.id;
  await $('pp-speichern').dispatch('click');
  ok('#68 eine bewusst gewaehlte andere Katalogressource bleibt wirksam',
    store.holeMappe().katalog === eigener.id && store.katalogStatus().status === 'ok'
    && store.katalogStatus().katalog.name === 'Eigener Katalog #68'
    && store.listeKataloge().length === anzahlVor + 1);

  // (f) Auch die ausdrueckliche Wahl „kein Katalog" bleibt wirksam ([L-12]: nie geraten)
  $('tr-projekt-neu').dispatch('click');
  $('pp-name').value = 'Katalogloses Projekt';
  $('pp-katalog').value = '';
  await $('pp-speichern').dispatch('click');
  ok('#68 die ausdrueckliche Wahl „kein Katalog" bleibt wirksam — nichts wird geraten ([L-12])',
    store.holeMappe().katalog === null && store.katalogStatus().status === 'nicht_zugeordnet');

  // (g) Nicht ladbare Vorlage: Projekt entsteht, die fehlende Zuordnung wird benannt
  const katZwischen = katSlot();
  const fetch68 = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false, status: 404, text: async () => '' });
  $('tr-projekt-neu').dispatch('click');
  $('pp-name').value = 'Offlineprojekt';
  await $('pp-speichern').dispatch('click');
  globalThis.fetch = fetch68;
  ok('#68 nicht ladbare Vorlage: Projekt angelegt, fehlende Zuordnung benannt, nie geraten',
    store.holeMappe().projekt.name === 'Offlineprojekt' && store.holeMappe().katalog === null
    && trFehler() && /Standardkatalog wurde nicht geladen/.test(trMsgTxt())
    && katSlot() === katZwischen);

  // Zurueck zur Ausgangslage der Folgeabschnitte: das Testprojekt bleibt der aktive Stand.
  store.setzeAktivesProjekt(prj0.projekt.id);
}

// --- 9) Geschossplan: Modul 0 zeigt nur noch AN (#53, [L-8]/[L-9]) --------
// Seit #53 ist die vollstaendige Planverwaltung — hochladen, ersetzen, entfernen,
// kalibrieren, Massstab, Versatz, Plan verschieben — im Layout-Editor
// (docs/geschossplan.html, Planblatt „Plan…"). Modul 0 haelt davon NICHTS mehr:
// es zeigt im Geschoss-Popup nur an, ob ein Plan hinterlegt ist, und fuehrt mit
// „Geschoss oeffnen" dorthin. Geprueft wird deshalb vor allem, was hier NICHT
// mehr existiert — es gibt genau EINEN Uploadweg, und der liegt woanders.
{
  const mappeSlot = () => localStorage.getItem('sembla:projekte');
  const alleLagen = () => JSON.stringify(MAPPE.alleWaende(store.holeMappe()).map(e => e.wand.lage));

  // 9a) Der Editor ist aus Modul 0 ausgezogen (Etappe C4a) …
  ok('[C4a] Modul 0 hat keine Zeichenflaeche und keine Kalibrier-/Versatzfelder mehr',
    !/id="pn-buehne"/.test(html) && !/id="pn-mmjepx"/.test(html) && !/id="pn-vx"/.test(html)
    && !/id="pn-kalibrieren"/.test(html) && !/<h2>Geschossplan/.test(html));
  ok('[C4a] „Geschoss oeffnen" fuehrt auf die eigene Editor-Seite',
    /geschossplan\.html/.test(html) && /gs-oeffnen/.test(html));

  // 9b) … und mit #53 auch der Upload.
  ok('#53 Modul 0 hat KEINEN Plan-Upload und kein Plan-Entfernen mehr',
    !/id="gp-plan-import"/.test(html) && !/id="gp-plan-entfernen"/.test(html)
    // K3 (Felix 14.12.2026): das Logo im Plankopf (lpd-logo) ist kein Plan-Upload
    && !/type="file"(?! id="lpd-logo")[^>]*image\/png/.test(html));
  ok('#53 der Hinweis nennt den einen Ort, an dem der Plan verwaltet wird',
    /ausschließlich im Layout-Editor/.test(html) && /„Plan…“/.test(html));
  ok('#53 die unveraenderten Randbedingungen stehen weiterhin dort ([L-8]/[L-9]/[L-1])',
    /20 MB/.test(html) && /PDF wird abgewiesen/.test(html)
    && /Lagen bereits verorteter Wände bleiben unberührt \(\[L-1\]\)/.test(html));

  // 9c) Planspeicher einschleusen (im Browser: IndexedDB des Geraets)
  PLAN.setzeIndexedDB(fakeIndexedDB());

  const gsPlan = MAPPE.alleGeschosse(store.holeMappe())[0].geschoss;
  store.setzeAktivesGeschoss(gsPlan.id);

  // 9d) „Geschoss oeffnen" setzt das Geschoss aktiv und wechselt auf die Editor-Seite
  globalThis.window.location.href = '';
  baum('gs-oeffnen', gsPlan.id);
  ok('[C4a] „Geschoss oeffnen" navigiert auf docs/geschossplan.html',
    globalThis.window.location.href === 'geschossplan.html');
  ok('[L-10] und setzt dabei genau dieses Geschoss aktiv', store.aktivesGeschossId() === gsPlan.id);

  // 9e) Ohne Plan sagt die Zeile genau das — und wo er herkommt.
  baum('gs-bearbeiten', gsPlan.id);
  await new Promise(r => setTimeout(r, 0));
  ok('Geschoss-Popup zeigt den Planblock', $('gp-overlay').hidden === false && $('gp-plan-block').hidden === false);
  ok('#53 ohne Plan wird das benannt und auf den Layout-Editor verwiesen',
    /Kein Plan hinterlegt/.test($('gp-plan-info').textContent)
    && /Layout-Editor/.test($('gp-plan-info').textContent));

  // 9f) Ein im Editor hinterlegter Plan wird hier korrekt ANGEZEIGT. Geschrieben
  //     wird dafuer ueber dieselben reinen Wege, die der Editor benutzt.
  const lageVorher = alleLagen();
  await PLAN.speicherePlan(gsPlan.id, { _w: 1600, _h: 1200 }, {
    name: 'eg.png', typ: 'image/png', groesse: 123456, breite_px: 1600, hoehe_px: 1200 });
  store.setzeGeschossPlan(gsPlan.id, { datei: 'eg.png', typ: 'image/png',
    breite_px: 1600, hoehe_px: 1200, mm_je_pixel: null, versatz_x_mm: 0, versatz_y_mm: 0 });
  baum('gs-bearbeiten', gsPlan.id);
  await new Promise(r => setTimeout(r, 0));
  ok('Planzeile nennt Datei, Bildmasse und den fehlenden Massstab',
    /eg\.png/.test($('gp-plan-info').textContent)
    && /1600 × 1200 px/.test($('gp-plan-info').textContent)
    && /kein Maßstab gesetzt/.test($('gp-plan-info').textContent));
  ok('[L-8] das BILD liegt in der Plan-Datenbank, nicht im localStorage',
    !!(await PLAN.holePlan(gsPlan.id)) && !mappeSlot().includes('blob')
    && !mappeSlot().includes('base64'));

  // 9g) Reload-Fest: Beschreibung liegt in der Mappe, Bild in der Plan-Datenbank
  store.setzeGeschossPlanAnsicht(gsPlan.id, { mm_je_pixel: 10, versatz_x_mm: 375, versatz_y_mm: -125 });
  ok('[L-1] Massstab und Versatz haben KEINE Wandlage veraendert', alleLagen() === lageVorher);
  ok('[L-8] Plan uebersteht einen Reload (Beschreibung im Mappen-Slot)',
    (() => { const roh = JSON.parse(mappeSlot());
             const g = roh.flatMap(m => m.gebaeude).flatMap(x => x.geschosse)
               .find(x => x.id === gsPlan.id);
             return g && g.plan && g.plan.datei === 'eg.png' && g.plan.mm_je_pixel === 10; })());
  ok('[L-8] Mappe bleibt gueltig und formatstabil (v2)',
    MAPPE.validiereMappe(store.holeMappe()).length === 0
    && JSON.parse(mappeSlot()).every(m => m.version === 2));
  $('gp-cancel').dispatch('click');

  // 9h) Ein geloeschtes Geschoss hinterlaesst kein unerreichbares Bild ([L-8]) —
  //     das raeumt Modul 0 weiterhin auf, auch ohne eigenen Uploadweg.
  const gsProbe = geschossAnlegen(store.holeMappe().projekt.id, 'Planprobe');
  await PLAN.speicherePlan(gsProbe, { _w: 100, _h: 100 }, {
    name: 'probe.png', typ: 'image/png', groesse: 1000, breite_px: 100, hoehe_px: 100 });
  store.setzeGeschossPlan(gsProbe, { datei: 'probe.png', typ: 'image/png',
    breite_px: 100, hoehe_px: 100, mm_je_pixel: null, versatz_x_mm: 0, versatz_y_mm: 0 });
  ok('Probegeschoss hat ein Planbild', !!(await PLAN.holePlan(gsProbe)));
  // Das Probegeschoss hat KEINE Wand: die Zusatzfrage aus #85 entfaellt dann ganz —
  // gefragt wird nur, was auch etwas zu entscheiden hat. Beantwortet wird ausdruecklich
  // genau eine Abfrage; eine zweite wuerde die Folge nicht leeren.
  confirmTexte.length = 0;
  confirmFolge = [true];
  baum('gs-loeschen', gsProbe);
  await new Promise(r => setTimeout(r, 0));
  ok('#85 ohne zugeordnetes Wandelement wird nur EINMAL gefragt',
    confirmFolge.length === 0 && confirmTexte.length === 1);
  ok('[L-8] mit dem Geschoss verschwindet auch sein Planbild',
    (await PLAN.holePlan(gsProbe)) === null && !mappeSlot().includes(gsProbe));
  ok('Loeschmeldung nennt den mitentfernten Plan',
    /hinterlegte\(r\) Geschossplan\/-pläne wurden mit entfernt/.test(trMsgTxt())
    && /\[L-8\]/.test(trMsgTxt()));
  ok('#85 die Bilanz nennt auch hier beide Zahlen (0 entfernt, 0 erhalten)',
    /0 Wandelement\(e\) entfernt, 0 erhalten/.test(trMsgTxt()) && !trFehler());
}

// --- 11) Vollstaendiges Projektarchiv ([L-13], Etappe C5) ------------------
// Der ECHTE Roundtrip an der echten Oberflaeche: Projekt mit Kopfdaten, zwei
// Geschossen, zwei Waenden samt Eingaben, Lagen, Bemassungen und zwei
// Planbildern exportieren -> localStorage UND Plan-Datenbank loeschen ->
// Archivbytes wieder importieren -> fachlich derselbe Stand, Bildbytes inklusive.
//
// Gearbeitet wird mit den ECHTEN Exportbytes (zipSync ueber die vom Produktcode
// uebergebenen Dateien), nicht mit einem nachgebauten Dateibaum.
{
  const { zipDeflate } = await import("./hilfe-zip-deflate.mjs");
  const enc = (s) => new TextEncoder().encode(s);
  const warte = async (n = 6) => { for (let i = 0; i < n; i++) await new Promise(r => setTimeout(r, 0)); };

  // Synthetische Minimalbilder — nur die Signatur muss echt sein ([L-13]).
  const PNG = new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 11, 22, 33, 44, 55, 66]);
  const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 8, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 77, 88]);
  const bildDatei = (name, type, bytes, w, h) => ({
    name, type, size: bytes.length, _w: w, _h: h,
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  });
  const zipDatei = (name, bytes) => ({
    name, type: 'application/zip',
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  });
  const ordnerDatei = (pfad, data) => ({
    name: pfad.split('/').pop(), webkitRelativePath: pfad,
    arrayBuffer: async () => { const b = (typeof data === 'string') ? enc(data) : data;
      return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); },
  });

  // 11a) Frischer Sandkasten, damit „alles loeschen“ spaeter wirklich alles ist.
  globalThis.localStorage = new MemStorage();
  PLAN.setzeIndexedDB(fakeIndexedDB());
  store.migrieren();

  const prjA = await projektAnlegen('Archivprojekt', { bauherr: 'AWG Musterstadt' });
  // #68: Phase ist kein Feld des Anlagedialogs mehr — als Projektbestand wird sie fuer den
  // Archiv-Roundtrip ueber den Storage-Pfad gesetzt.
  store.setzeKopfdaten({ phase: 'LP5' });
  const gsEg = store.aktivesGeschossId();
  const gsOg = geschossAnlegen(prjA.projekt.id, 'OG', 2400);
  store.setzeAktivesGeschoss(gsEg);
  const wEg = await wandAnlegen(gsEg, { name: 'EG-W01', laenge: 3000, hoehe: 2400 });
  store.setzeAktivesGeschoss(gsOg);
  const wOg = await wandAnlegen(gsOg, { name: 'OG-W01', laenge: 2000, hoehe: 2400, wandtyp: 'ohne_wind' });

  // `wandAnlegen` startet nach dem unmittelbaren Speichern noch die asynchrone
  // Standardkatalog-Vorbelegung. Sie gehoert zum echten Produktweg und muss vor
  // dem bewusst kataloglosen Archivstand abgeschlossen sein; sonst teilt dieser
  // Test Zustand mit noch laufenden Fortsetzungen der beiden Klick-Handler.
  await warte();

  // #138 Bodenblech-Aussparungen ([A-28]) sind Wandbestand im Vorspannblock — sie muessen den
  // Archivumlauf ueberleben. Gesetzt wird ueber den echten Rechenkern, damit im Archivstand die
  // kanonischen Luecken stehen und nicht bloss die Rasterindizes.
  {
    const el = store.holeElement(wEg), we = el.wandelement;
    const neu = buildWall(we.name, we.length_mm, we.height_mm, we.openings || [], we.sides,
      { ...(we.prestress || {}), base_plate_aussparungen_grid: [8, 9] });
    neu.wandtyp = we.wandtyp;
    store.speichere(el.name, neu, wEg);
    ok('[#138] Ausgangsstand traegt die gewaehlten Aussparungen Spannblech unten',
      JSON.stringify(store.holeElement(wEg).wandelement.prestress.base_plate_aussparungen_grid)
        === '[8,9]'
      && store.holeElement(wEg).wandelement.base_plate.aussparungen.length === 1);
  }

  // Lage und Bemassung schreibt sonst der Layout-Editor ([K-10]) — hier ueber
  // dieselben reinen Operationen, damit der Archivtest echte Nutzdaten sieht.
  store.setzeMappe(MAPPE.setzeWand(store.holeMappe(), gsEg, {
    id: wEg, name: 'EG-W01', lage: { start_mm: { x: 0, y: 62.5 }, richtung: 'x', laenge_grid: 24 } }));
  store.setzeMappe(MAPPE.setzeWand(store.holeMappe(), gsOg, {
    id: wOg, name: 'OG-W01', lage: { start_mm: { x: 1562.5, y: 250 }, richtung: 'y', laenge_grid: 16 } }));
  store.setzeMappe(MAPPE.setzeBemassung(store.holeMappe(), gsEg, {
    id: 'bm-1', achse: 'x', von: null, bis: { wand: wEg, bezug: 'min' }, mass_mm: 0 }));
  store.mergeEingaben('kosten', { waehrung: 'CHF' }, wEg);
  store.setzeMappe(MAPPE.setzeKatalogRef(store.holeMappe(), 'kat-nichtdabei'));

  // Planbilder: hochgeladen wird seit #53 ausschliesslich im Layout-Editor
  // (eigener Smoke-Test). Hier zaehlt nur der ABGELEGTE Stand, also werden Bild
  // und Beschreibung ueber dieselben reinen Wege gesetzt, die der Editor benutzt.
  for (const [gs, datei] of [[gsEg, bildDatei('eg.png', 'image/png', PNG, 1600, 1200)],
                             [gsOg, bildDatei('og.webp', 'image/webp', WEBP, 800, 600)]]) {
    await PLAN.speicherePlan(gs, datei, { name: datei.name, typ: datei.type,
      groesse: datei.size, breite_px: datei._w, hoehe_px: datei._h });
    store.setzeGeschossPlan(gs, { datei: datei.name, typ: datei.type,
      breite_px: datei._w, hoehe_px: datei._h,
      mm_je_pixel: null, versatz_x_mm: 0, versatz_y_mm: 0 });
  }
  // Die Wandnamen sind erzeugt (Entscheid 03.11.2026): je Geschoss ab 01 (seit 13.12.2026), das Kuerzel
  // vom Geschoss — die beim Anlegen mitgegebenen „EG-W01“/„OG-W01“ zaehlen nicht.
  const nameEg = MAPPE.findeWand(store.holeMappe(), wEg).wand.name;
  const nameOg = MAPPE.findeWand(store.holeMappe(), wOg).wand.name;
  ok('[L-13] die Archivwaende tragen die erzeugten Namen (Kuerzel + Geschossnummer)',
    nameEg === MAPPE.wandName(MAPPE.findeGeschoss(store.holeMappe(), gsEg).geschoss.kuerzel, 1)
    && nameOg === 'Wand_OG-01' && store.holeElement(wEg).name === nameEg
    && store.holeElement(wOg).wandelement.name === nameOg);
  ok('[L-13] Ausgangsstand steht: 2 Geschosse, 2 Waende, 2 Planbilder',
    MAPPE.alleWaende(store.holeMappe()).length === 2
    && !!(await PLAN.holePlan(gsEg)) && !!(await PLAN.holePlan(gsOg)));

  // Fachlicher Stand VOR dem Export — genau daran wird der Import gemessen.
  const vergleich = () => JSON.stringify({
    mappe: MAPPE.mappeObjekt(store.projektMappe(prjA.projekt.id)),
    // Projekt-v2 exportiert die kanonisch mit Standardwerten aufgefuellten
    // Eingaben. Roh gespeicherte Teilobjekte und ihre aufgefuellte Form sind
    // fachlich identisch; verglichen wird deshalb dieselbe kanonische Lesesicht.
    waende: store.listeElemente().map(e => ({ id: e.id, name: e.name, we: e.wandelement, ein: store.holeEingaben(e.id) }))
      .sort((a, b) => a.id.localeCompare(b.id)),
  });
  const standVorher = vergleich();

  // 11b) Archiv bauen -------------------------------------------------------
  // Den Archiv-EXPORT-Knopf gibt es seit #67 nicht mehr; gebaut wird das Archiv
  // hier ueber DIESELBEN reinen Bausteine (exportPlan/archivDateien), die auch der
  // fruehere Knopf nutzte. Der IMPORT darunter laeuft unveraendert ueber die echte
  // Oberflaeche — genau er ist der [L-13]-Pfad, den dieser Abschnitt absichert.
  const mArchiv = store.projektMappe(prjA.projekt.id);
  const planA = ARCHIV.exportPlan(mArchiv, store.listeElemente().map(e => e.id), await PLAN.listePlaene());
  ok('[L-13] exportPlan meldet am vollstaendigen Stand keine Luecken',
    planA.fehlendeWaende.length === 0 && planA.fehlendeBilder.length === 0);
  const bilderA = new Map();
  for (const p of planA.plaene) {
    const satz = await PLAN.holePlan(p.geschossId);
    bilderA.set(p.geschossId, new Uint8Array(await satz.blob.arrayBuffer()));
  }
  const wurzelA = ARCHIV.archivName(mArchiv);
  const archivDateien = ARCHIV.archivDateien(mArchiv, planA,
    (wid) => store.projektObjekt(wid), (gid) => bilderA.get(gid))
    .map(d => ({ name: wurzelA + '/' + d.name, data: d.data }));
  const namen = archivDateien.map(d => d.name);
  ok('[L-13] Archiv traegt projekt.json, beide Waende und beide Planbilder',
    namen.length === 5
    && namen.some(n => n.endsWith('/projekt.json'))
    && namen.filter(n => n.includes('/waende/')).length === 2
    && namen.filter(n => n.includes('/plaene/')).length === 2);
  ok('[L-13] alles liegt unter EINEM Wurzelordner',
    namen.every(n => n.startsWith('SEMBLA_Projekt_Archivprojekt/')));
  ok('[L-13] Planbilder liegen unter ihrer Geschoss-Kennung',
    namen.includes(`SEMBLA_Projekt_Archivprojekt/plaene/${gsEg}.png`)
    && namen.includes(`SEMBLA_Projekt_Archivprojekt/plaene/${gsOg}.webp`));
  ok('[L-12] KEIN Bauteilkatalog im Archiv, nur seine Referenz',
    !namen.some(n => /katalog/i.test(n))
    && JSON.parse(archivDateien.find(d => d.name.endsWith('projekt.json')).data).katalog === 'kat-nichtdabei');
  ok('[L-13] die Wanddateien bleiben SEMBLA-Projekt v2 (unveraendertes Format)',
    archivDateien.filter(d => d.name.includes('/waende/'))
      .every(d => { const o = JSON.parse(d.data); return o.format === 'SEMBLA-Projekt' && o.version === 2; }));
  ok('[L-13] die Zuordnung steht ausdruecklich in wand.datei', (() => {
    const m = JSON.parse(archivDateien.find(d => d.name.endsWith('projekt.json')).data);
    return MAPPE.alleWaende(m).every(({ wand }) => !!wand.datei && namen.includes('SEMBLA_Projekt_Archivprojekt/' + wand.datei));
  })());
  const archivBytes = zipSync(archivDateien);

  // 11c) Alles loeschen — der eigentliche Zweck des Archivs ----------------
  globalThis.localStorage = new MemStorage();
  PLAN.setzeIndexedDB(fakeIndexedDB());
  store.migrieren();
  const leerStand = JSON.stringify([localStorage.getItem('sembla:projekte'), localStorage.getItem('sembla:elemente')]);
  ok('Browserdaten sind wirklich weg',
    store.listeProjekte().length === 0 && store.listeElemente().length === 0
    && (await PLAN.holePlan(gsEg)) === null);

  // 11d) Import des ZIP: erst Bericht, dann schreiben ----------------------
  await $('pi-datei').dispatch('change', {
    target: { files: [zipDatei('SEMBLA_Projekt_Archivprojekt.zip', archivBytes)], value: 'x' } });
  await warte();
  ok('[L-13] der Prueferbericht erscheint, bevor irgendetwas geschrieben wird',
    $('arc-overlay').hidden === false && store.listeProjekte().length === 0
    && /2 Wanddatei\(en\)/.test($('arc-bericht').innerHTML)
    && /2 Planbild\(er\)/.test($('arc-bericht').innerHTML));
  ok('[L-13] ohne Konflikt wird nicht nach Ueberschreiben gefragt', $('arc-ueber-box').hidden === true);
  $('arc-go').dispatch('click');
  await warte();
  ok('[L-13] Import abgeschlossen und Projekt aktiv',
    $('arc-overlay').hidden === true && store.aktivesProjektId() === prjA.projekt.id);
  ok('[L-13] fachlich identischer Stand (Struktur, Lage, Bemassungen, Kopfdaten, Eingaben)',
    vergleich() === standVorher);
  ok('[#138] die Aussparungen Spannblech unten sind nach dem Import unveraendert da',
    (() => { const w = store.holeElement(wEg).wandelement;
      return JSON.stringify(w.prestress.base_plate_aussparungen_grid) === '[8,9]'
        && w.base_plate.aussparungen.length === 1
        && w.base_plate.aussparungen[0].g0 === 8 && w.base_plate.aussparungen[0].g1 === 10
        && w.base_plate.laenge_mm === w.length_mm - 250; })());
  ok('[L-11] die Kopfdaten stehen wieder am Projekt',
    store.holeMappe().projekt.kopfdaten.bauherr === 'AWG Musterstadt');
  ok('[K-10] die Bemassung ist wieder da', MAPPE.bemassungen(store.holeMappe(), gsEg).length === 1);
  ok('[L-4] keine verwaisten und keine unverorteten Waende nach dem Import', (() => {
    const r = store.mappeReferenzen();
    return r.verwaist.length === 0 && r.unverortet.length === 0;
  })());
  const bildBytes = async (gs) => new Uint8Array(await (await PLAN.holePlan(gs)).blob.arrayBuffer());
  const gleich = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  ok('[L-13] die Planbilder sind bitgenau zurueck',
    gleich(await bildBytes(gsEg), PNG) && gleich(await bildBytes(gsOg), WEBP));
  ok('[L-9] Massstab/Bildmasse der Planbeschreibung bleiben erhalten',
    store.geschossPlan(gsEg).breite_px === 1600 && store.geschossPlan(gsEg).datei === 'eg.png');
  ok('[L-12] der fehlende Bauteilkatalog wird benannt, die Referenz bleibt',
    /kat-nichtdabei/.test(trMsgTxt()) && store.holeMappe().katalog === 'kat-nichtdabei');

  // 11e) Zweiter Import derselben Bytes: Konflikt, Abbruch, Bestaetigung ----
  await $('pi-datei').dispatch('change', {
    target: { files: [zipDatei('nochmal.zip', archivBytes)], value: 'x' } });
  await warte();
  ok('[L-13] vorhandene Kennungen werden als Konflikt gemeldet',
    $('arc-ueber-box').hidden === false && $('arc-ueber').checked === false
    && $('arc-ueber-text').textContent.includes(nameEg));
  const standVorKonflikt = vergleich();
  $('arc-go').dispatch('click');
  await warte();
  ok('[L-13] ohne Bestaetigung wird NICHTS geschrieben',
    /ausdrückliche Bestätigung/.test($('arc-msg').textContent) && vergleich() === standVorKonflikt);
  $('arc-ueber').checked = true;
  $('arc-go').dispatch('click');
  await warte();
  ok('[L-13] mit Bestaetigung geht der Import durch — stabile Kennungen bleiben',
    $('arc-overlay').hidden === true && vergleich() === standVorKonflikt
    && !!store.holeElement(wEg) && !!store.holeElement(wOg));

  // 11f) Ordnerimport (dieselben Dateien, entpackt) ------------------------
  globalThis.localStorage = new MemStorage();
  PLAN.setzeIndexedDB(fakeIndexedDB());
  store.migrieren();
  await $('pi-ordner').dispatch('change', {
    target: { files: archivDateien.map(d => ordnerDatei(d.name, d.data)), value: 'x' } });
  await warte();
  ok('[L-13] der Ordnerimport zeigt denselben Bericht', $('arc-overlay').hidden === false);
  $('arc-go').dispatch('click');
  await warte();
  ok('[L-13] Ordnerimport stellt denselben Stand her wie das ZIP', vergleich() === standVorher);
  ok('[L-13] auch die Planbilder kommen aus dem Ordner mit',
    !!(await PLAN.holePlan(gsEg)) && !!(await PLAN.holePlan(gsOg)));

  // 11g) Deflate-Archiv (so packt jedes uebliche Programm) -----------------
  globalThis.localStorage = new MemStorage();
  PLAN.setzeIndexedDB(fakeIndexedDB());
  store.migrieren();
  const deflateBytes = await zipDeflate(archivDateien);
  ok('das Deflate-Archiv ist wirklich komprimiert', deflateBytes.length < archivBytes.length);
  await $('pi-datei').dispatch('change', {
    target: { files: [zipDatei('komprimiert.zip', deflateBytes)], value: 'x' } });
  await warte();
  $('arc-go').dispatch('click');
  await warte();
  ok('[L-13] ein komprimiertes ZIP wird genauso importiert', vergleich() === standVorher);

  // 11h) Rollback: der Planspeicher faellt beim ZWEITEN Bild aus -----------
  globalThis.localStorage = new MemStorage();
  store.migrieren();
  PLAN.setzeIndexedDB(fakeIndexedDBMitFehler(2));   // das ZWEITE Planbild scheitert
  await $('pi-datei').dispatch('change', {
    target: { files: [zipDatei('rollback.zip', archivBytes)], value: 'x' } });
  await warte();
  $('arc-go').dispatch('click');
  await warte(12);
  ok('[L-13] Schreibfehler ⇒ Fehlermeldung im Dialog, kein halber Stand',
    /vollständig wiederhergestellt|abgebrochen/.test($('arc-msg').textContent));
  ok('[L-13] der vorherige localStorage-Stand ist vollstaendig zurueck',
    JSON.stringify([localStorage.getItem('sembla:projekte'), localStorage.getItem('sembla:elemente')]) === leerStand
    && store.listeProjekte().length === 0 && store.listeElemente().length === 0);
  ok('[L-13] auch das bereits geschriebene Planbild wurde zurueckgenommen',
    (await PLAN.holePlan(gsEg)) === null && (await PLAN.holePlan(gsOg)) === null);
  PLAN.setzeIndexedDB(fakeIndexedDB());

  // 11i) Kaputte Archive: benannt, nicht geraten ---------------------------
  const boese = zipSync([...archivDateien, { name: '../boese.json', data: '{}' }]);
  await $('pi-datei').dispatch('change', {
    target: { files: [zipDatei('boese.zip', boese)], value: 'x' } });
  await warte();
  ok('[L-13] Traversal wird im Dialog benannt und der Import gesperrt',
    $('arc-fehler').hidden === false && /verlässt das Archiv/.test($('arc-fehler').innerHTML)
    && $('arc-go').disabled === true);
  $('arc-cancel').dispatch('click');
  ok('Abbruch schreibt nichts', store.listeProjekte().length === 0 && !!/nichts gespeichert/.test(trMsgTxt()));

  const ohneWandDatei = zipSync(archivDateien.filter(d => !d.name.includes('/waende/')));
  await $('pi-datei').dispatch('change', {
    target: { files: [zipDatei('unvollstaendig.zip', ohneWandDatei)], value: 'x' } });
  await warte();
  ok('[L-13] fehlende Wanddateien sperren den Import',
    $('arc-fehler').hidden === false && /Wanddatei/.test($('arc-fehler').innerHTML)
    && $('arc-go').disabled === true);
  $('arc-cancel').dispatch('click');

  // 11j) Der Struktur-JSON-Weg bleibt daneben bestehen ---------------------
  await $('pi-datei').dispatch('change', {
    target: { files: [zipDatei('leer.zip', zipSync([{ name: 'nur/text.txt', data: 'hallo' }]))], value: 'x' } });
  await warte();
  ok('[L-13] ein ZIP ohne jede Projektdatei wird benannt abgewiesen',
    /Keine Projektdaten erkannt/.test($('arc-fehler').innerHTML) && $('arc-go').disabled === true);
  $('arc-cancel').dispatch('click');

  globalThis.localStorage = new MemStorage();
  store.migrieren();
  const nurStruktur = JSON.parse(archivDateien.find(d => d.name.endsWith('projekt.json')).data);
  await $('pi-datei').dispatch('change', {
    target: { files: [kFile(JSON.stringify(nurStruktur), 'nur-struktur.json')], value: 'x' } });
  await warte();
  $('arc-go').dispatch('click');
  await warte();
  ok('der Struktur-JSON-Weg funktioniert unveraendert weiter',
    store.holeMappe()?.projekt.id === prjA.projekt.id && store.listeElemente().length === 0);
  ok('… und sagt ausdruecklich, dass Waende und Planbilder NICHT dabei waren',
    /nur Struktur/.test(trMsgTxt()));
  ok('die Oberflaeche beschriftet die Wege eindeutig',
    // Der Struktur-Export heisst weiterhin ausdruecklich „nur Struktur (JSON)"
    // ([L-13]) — seit #67 als Option des zentralen Exportdialogs.
    /nur Struktur \(JSON\)/.test(html) && /Exportieren/.test(html)
    && /Entpackten Ordner wählen/.test(html) && /webkitdirectory/.test(html));

  // 11k) #86: EIN Importeinstieg — und die Projekt-ZIP des zentralen Exports
  // Der Nutzerpfad des Issues: exportieren, weitergeben, beim Empfaenger ueber
  // denselben einen Dialog wieder einlesen. Gebaut wird die ZIP hier ueber die
  // ECHTE Exportoberflaeche (Baumknopf + Dialog), gelesen ueber den echten Import.
  ok('#86 genau EIN Importeinstieg fuer Projektdaten, drei benannte Quellen dahinter',
    /id="tr-import"/.test(html) && !/tr-mappe-import/.test(html) && !/tr-ordner-import/.test(html)
    && /id="pi-overlay"/.test(html) && /id="pi-datei"/.test(html) && /id="pi-ordner"/.test(html)
    && /webkitdirectory/.test(html));

  globalThis.localStorage = new MemStorage();
  PLAN.setzeIndexedDB(fakeIndexedDB());
  store.migrieren();
  await $('pi-datei').dispatch('change', {
    target: { files: [zipDatei('wiederher.zip', archivBytes)], value: 'x' } });
  await warte();
  $('arc-go').dispatch('click');
  await warte();

  zipCalls.length = 0;
  baumExportCsv('prj-export', prjA.projekt.id);
  $('exp-overlay')._sel = [{ value: 'mappe' }, { value: 'geschosse' }, { value: 'waende' }];
  $('exp-go').dispatch('click');
  const expDateien = zipCalls.length ? zipCalls[0].files : [];
  ok('#86 die Export-ZIP traegt keine projekt.json und keine Wandzuordnung in der Mappe',
    expDateien.length === 5
    && !expDateien.some(d => /(^|\/)projekt\.json$/.test(d.name))
    && MAPPE.alleWaende(JSON.parse(expDateien.find(d => /^SEMBLA_Projektmappe_/.test(d.name)).data))
      .every(({ wand }) => wand.datei === null));
  const expBytes = zipSync(expDateien);

  globalThis.localStorage = new MemStorage();
  PLAN.setzeIndexedDB(fakeIndexedDB());
  store.migrieren();
  $('tr-import').dispatch('click');
  ok('#86 der Importdialog oeffnet und schreibt dabei nichts',
    $('pi-overlay').hidden === false && store.listeProjekte().length === 0);
  await $('pi-datei').dispatch('change', {
    target: { files: [zipDatei('SEMBLA_Export_Projekt_Archivprojekt.zip', expBytes)], value: 'x' } });
  await warte();
  ok('#86 der gepruefte Inhalt steht VOR der Bestaetigung im Bericht',
    $('arc-overlay').hidden === false && $('pi-overlay').hidden === true
    && store.listeProjekte().length === 0 && store.listeElemente().length === 0
    && /Projekt-ZIP des zentralen Exports/.test($('arc-bericht').innerHTML)
    && /Archivprojekt/.test($('arc-bericht').innerHTML)
    && /Geschosse \(2\)/.test($('arc-bericht').innerHTML)
    && $('arc-bericht').innerHTML.includes(nameEg) && $('arc-bericht').innerHTML.includes(nameOg)
    && /kat-nichtdabei/.test($('arc-bericht').innerHTML)
    && $('arc-go').disabled === false);
  $('arc-go').dispatch('click');
  await warte();
  ok('#86 die Bestaetigung uebernimmt das GANZE Projekt',
    $('arc-overlay').hidden === true && store.aktivesProjektId() === prjA.projekt.id
    && store.listeElemente().length === 2
    && MAPPE.alleWaende(store.holeMappe()).length === 2);
  ok('#86 zugeordnet wurde ueber die Wandkennung, nicht ueber den Namen',
    !!store.holeElement(wEg) && !!store.holeElement(wOg)
    && store.mappeReferenzen().verwaist.length === 0);
  ok('#86 Struktur, Lage, Bemassungen und Eingaben sind fachlich identisch',
    vergleich() === standVorher);
  ok('#86 das fehlende Planbild ist ein Hinweis, kein Fehler ([L-8])',
    (await PLAN.holePlan(gsEg)) === null && /nie enthalten/.test(trMsgTxt())
    && store.geschossPlan(gsEg).datei === 'eg.png');

  // 11l) #86 Teilauswahl: nur ein Geschoss oder nur eine einzelne Wand -----
  // Der Nutzerpfad des Folgepakets: dieselbe Export-ZIP, uebernommen wird aber nur ein
  // AUSSCHNITT. Gelesen und geprueft wird weiterhin die GANZE Datei ([L-13]) — die
  // Auswahl schraenkt allein die Uebernahme ein. Alles laeuft ueber die ECHTE
  // Oberflaeche: Importknopf, Prueferdialog, Auswahlfelder, „Importieren“.
  //
  // `vergleich()` oben misst den GANZEN Projektstand und bleibt fuer die
  // Vollimport-Abschnitte unveraendert; die Teiluebernahme braucht eine eigene
  // Messlatte. `fremdStand` nimmt das ZIELprojekt (und damit auch die aktiven Zeiger,
  // die zur Aktion gehoeren) aus und prueft alle uebrigen Projekte BYTEGLEICH.
  const fremdStand = (ausser) => JSON.stringify(store.listeProjekte()
    .filter(m => m.projekt.id !== ausser)
    .map(m => m.projekt.id + '=' + JSON.stringify(m)).sort());

  ok('#86 die Teilauswahl steht als eigener Block im Prueferdialog',
    /id="arc-teil"/.test(html) && /id="arc-umfang"/.test(html)
    && /id="arc-gs"/.test(html) && /id="arc-wd"/.test(html)
    && /id="arc-ziel-prj"/.test(html) && /id="arc-ziel-prj-name"/.test(html)
    && /id="arc-ziel-gs"/.test(html) && /id="arc-umfang-bericht"/.test(html));

  globalThis.localStorage = new MemStorage();
  PLAN.setzeIndexedDB(fakeIndexedDB());
  store.migrieren();
  const tlZiel = store.fuegeProjektHinzu('Mein Projekt', { geschoss: 'Bestand', hoehe_mm: 2500 });
  const tlZielGs = tlZiel.gebaeude[0].geschosse[0].id;
  const tlFremd = store.fuegeProjektHinzu('Unbeteiligt', { geschoss: 'UG' });
  store.setzeAktivesProjekt(tlZiel.projekt.id);
  const tlFremdVor = fremdStand(tlZiel.projekt.id);

  await $('pi-datei').dispatch('change', {
    target: { files: [zipDatei('teil-geschoss.zip', expBytes)], value: 'x' } });
  await warte();
  ok('#86 der Dialog bietet die Teilauswahl VOR der Bestaetigung an — ohne Zutun ganzes Projekt',
    $('arc-overlay').hidden === false && $('arc-teil').hidden === false
    && $('arc-umfang').value === 'projekt'
    && $('arc-teil-geschoss').hidden === true && $('arc-teil-wand').hidden === true
    && /GANZE Projekt/.test($('arc-umfang-bericht').innerHTML)
    && store.listeElemente().length === 0);
  ok('#86 beide Geschosse der Quelle, beide Zielprojekte und „neu anlegen“ stehen zur Wahl',
    $('arc-gs').innerHTML.includes(gsEg) && $('arc-gs').innerHTML.includes(gsOg)
    && $('arc-ziel-prj').innerHTML.includes(tlZiel.projekt.id)
    && $('arc-ziel-prj').innerHTML.includes(tlFremd.projekt.id)
    && /Neues Projekt anlegen/.test($('arc-ziel-prj').innerHTML)
    && $('arc-ziel-gs').innerHTML.includes(tlZielGs)
    && $('arc-wd').innerHTML.includes(wEg) && $('arc-wd').innerHTML.includes(wOg));

  $('arc-umfang').value = 'geschoss';
  $('arc-umfang').dispatch('change');
  $('arc-gs').value = gsEg;
  $('arc-gs').dispatch('change');
  $('arc-ziel-prj').value = tlZiel.projekt.id;
  $('arc-ziel-prj').dispatch('change');
  ok('#86 mit der Geschosswahl erscheint die Zielwahl, und der Umfang steht im Bericht',
    $('arc-teil-geschoss').hidden === false && $('arc-teil-wand').hidden === true
    && $('arc-ziel-prj-neu').hidden === true
    && /Geschoss/.test($('arc-umfang-bericht').innerHTML)
    && /Mein Projekt/.test($('arc-umfang-bericht').innerHTML)
    && store.listeProjekte().length === 2 && store.listeElemente().length === 0);
  ok('#86 der Konflikttext benennt, was wirklich passiert — das Zielprojekt wird ergaenzt',
    $('arc-ueber-box').hidden === false && $('arc-ueber').checked === false
    && /wird ein Geschoss ergänzt/.test($('arc-ueber-text').textContent)
    && /bestehenden Zielprojekt/.test($('arc-ueber-titel').textContent));

  $('arc-ueber').checked = true;
  $('arc-go').dispatch('click');
  await warte();
  const tlM1 = store.projektMappe(tlZiel.projekt.id);
  const tlNeu1 = MAPPE.alleGeschosse(tlM1).find(t => t.geschoss.id !== tlZielGs);
  ok('#86 genau das gewaehlte Geschoss ist im gewaehlten Projekt angekommen',
    $('arc-overlay').hidden === true && MAPPE.alleGeschosse(tlM1).length === 2
    && !!tlNeu1 && !!MAPPE.findeWand(tlM1, wEg) && !MAPPE.findeWand(tlM1, wOg)
    && store.aktivesProjektId() === tlZiel.projekt.id);
  ok('#86 es traegt eine NEUE Geschoss-Kennung, die Wand-ID bleibt ([L-4]/[L-8])',
    tlNeu1.geschoss.id !== gsEg && store.listeElemente().map(e => e.id).join() === wEg);
  ok('#86 Wandelement, Lage und Bemassung reisen ueber die Wand-ID mit ([K-10])',
    MAPPE.findeWand(tlM1, wEg).wand.lage.laenge_grid === 24
    && store.holeElement(wEg).wandelement.length_mm === 3000
    && MAPPE.bemassungen(tlM1, tlNeu1.geschoss.id).length === 1
    && MAPPE.bemassungen(tlM1, tlNeu1.geschoss.id)[0].id !== 'bm-1');
  ok('#86 das zweite Geschoss bleibt liegen, der uebrige Speicherbestand ist unveraendert',
    store.holeElement(wOg) === null
    && MAPPE.findeGeschoss(tlM1, tlZielGs).geschoss.waende.length === 0
    && fremdStand(tlZiel.projekt.id) === tlFremdVor);
  ok('#86 die Meldung benennt Umfang und Zielprojekt',
    /Geschoss/.test(trMsgTxt()) && /Mein Projekt/.test(trMsgTxt()));

  // --- Dasselbe Geschoss in ein DABEI neu angelegtes Projekt --------------
  globalThis.localStorage = new MemStorage();
  PLAN.setzeIndexedDB(fakeIndexedDB());
  store.migrieren();
  await $('pi-datei').dispatch('change', {
    target: { files: [zipDatei('teil-neu.zip', expBytes)], value: 'x' } });
  await warte();
  $('arc-umfang').value = 'geschoss';
  $('arc-umfang').dispatch('change');
  $('arc-gs').value = gsOg;
  $('arc-gs').dispatch('change');
  ok('#86 ohne bestehendes Projekt steht die Zielwahl auf „neues Projekt anlegen“',
    $('arc-ziel-prj').value === '__neu' && $('arc-ziel-prj-neu').hidden === false
    && $('arc-ziel-prj-name').value === 'Archivprojekt');
  $('arc-ziel-prj-name').value = 'Vom Kollegen';
  $('arc-ziel-prj-name').dispatch('change');
  ok('#86 der Bericht nennt das neu anzulegende Projekt, ohne Konfliktfrage',
    /NEU anzulegende Projekt „Vom Kollegen“/.test($('arc-umfang-bericht').innerHTML)
    && $('arc-ueber-box').hidden === true && $('arc-go').disabled === false);
  $('arc-go').dispatch('click');
  await warte();
  const tlM2 = store.holeMappe();
  ok('#86 das Geschoss landet im neu angelegten Projekt — ohne leeres Geschoss daneben',
    store.listeProjekte().length === 1 && tlM2.projekt.name === 'Vom Kollegen'
    && MAPPE.alleGeschosse(tlM2).length === 1
    && !!MAPPE.findeWand(tlM2, wOg) && store.listeElemente().map(e => e.id).join() === wOg
    && store.aktivesProjektId() === tlM2.projekt.id);

  // --- Eine einzelne Wand — und der Fall ohne jedes Zielgeschoss ----------
  globalThis.localStorage = new MemStorage();
  PLAN.setzeIndexedDB(fakeIndexedDB());
  store.migrieren();
  await $('pi-datei').dispatch('change', {
    target: { files: [zipDatei('teil-wand-leer.zip', expBytes)], value: 'x' } });
  await warte();
  $('arc-umfang').value = 'wand';
  $('arc-umfang').dispatch('change');
  ok('#86 ohne jedes Geschoss im Browser wird der Wandweg BENANNT gesperrt',
    $('arc-teil-wand').hidden === false && $('arc-go').disabled === true
    && /Nicht übernehmbar/.test($('arc-umfang-bericht').innerHTML)
    && /Ohne Zielgeschoss/.test($('arc-umfang-bericht').innerHTML)
    && store.listeProjekte().length === 0);
  $('arc-cancel').dispatch('click');

  const tlZiel3 = store.fuegeProjektHinzu('Zielprojekt', { geschoss: 'Bestand' });
  const tlGs3 = tlZiel3.gebaeude[0].geschosse[0].id;
  await $('pi-datei').dispatch('change', {
    target: { files: [zipDatei('teil-wand.zip', expBytes)], value: 'x' } });
  await warte();
  $('arc-umfang').value = 'wand';
  $('arc-umfang').dispatch('change');
  $('arc-wd').value = wOg;
  $('arc-wd').dispatch('change');
  $('arc-ziel-gs').value = tlGs3;
  $('arc-ziel-gs').dispatch('change');
  ok('#86 der Dialog sagt vorher, dass die Wand ohne Lage kommt und die Masse nicht mitreisen',
    /ohne Lage/.test($('arc-umfang-bericht').innerHTML)
    && /NICHT mit/.test($('arc-umfang-bericht').innerHTML)
    && $('arc-go').disabled === false);
  $('arc-ueber').checked = true;
  $('arc-go').dispatch('click');
  await warte();
  const tlM3 = store.projektMappe(tlZiel3.projekt.id);
  ok('#86 die einzelne Wand ist im gewaehlten Zielgeschoss eingetragen — ohne Lage ([L-1])',
    !!MAPPE.findeWand(tlM3, wOg) && MAPPE.findeWand(tlM3, wOg).geschoss.id === tlGs3
    && MAPPE.findeWand(tlM3, wOg).wand.lage === null
    && store.holeElement(wOg).wandelement.length_mm === 2000);
  ok('#86 weder Quellgeschoss noch fremde Waende noch Masse kommen dabei mit',
    MAPPE.alleGeschosse(tlM3).length === 1 && store.listeProjekte().length === 1
    && store.listeElemente().map(e => e.id).join() === wOg
    && MAPPE.bemassungen(tlM3, tlGs3).length === 0);

  // --- Fehlerhafte Quelle: keine Teilauswahl, der Grund steht oben --------
  await $('pi-datei').dispatch('change', {
    target: { files: [zipDatei('teil-boese.zip', boese)], value: 'x' } });
  await warte();
  ok('#86 bei fehlerhafter Quelle gibt es keine Teilauswahl und keinen Import',
    $('arc-teil').hidden === true && $('arc-go').disabled === true
    && $('arc-fehler').hidden === false && $('arc-ueber-box').hidden === true);
  $('arc-cancel').dispatch('click');

  ok('der Einzelwand-Weg ist unberuehrt vorhanden',
    /id="f-import"/.test(html) && /id="exp-go"/.test(html)
    // Das Verhalten selbst wurde oben ueber die echte Ereignisdelegation
    // geprueft; dynamisch von `knopf(...)` erzeugtes Markup ist kein Quellliteral.
    && checks.some(([n, c]) => n === 'Klick auf „Exportieren" oeffnet den Dialog' && c));
}

// --- 12) Neuanlage speichert den katalogbasierten Zuschnitt (#15/#62) -----
// Der reale Weg: Wand ueber den ECHTEN Anlegen-Handler erzeugen und danach SOFORT das
// gespeicherte JSON lesen — ohne Modul 1 auch nur zu beruehren. Frueher stand hier der
// Altstand-Fallback des Cores (1100 mm) im Element, weil `buildWall` VOR der
// Katalogvorbelegung lief; Zeichnung und Stueckliste lasen damit einen falschen Stand.
{
  const warte = async (n = 8) => { for (let i = 0; i < n; i++) await new Promise(r => setTimeout(r, 0)); };
  const BOM = await import("../../docs/shared/sembla-bom.js");
  const ZEI = await import("../../docs/shared/sembla-zeichnung.js");
  const stuecke = (w) => (w.tension_columns || []).flatMap(c => (c.segments || []).flatMap(sg => sg.stuecke || []));

  // Frischer Stand: eigenes Projekt, eigenes Geschoss, KEIN Katalog.
  const altStand = localStorage.getItem('sembla:kataloge');
  const altAktiv = localStorage.getItem('sembla:aktiv:katalog');
  localStorage.removeItem('sembla:kataloge'); localStorage.removeItem('sembla:aktiv:katalog');
  const prjZ = await projektAnlegen('Zuschnittprojekt');
  const gsZ = store.aktivesGeschossId();
  store.setzeProjektKatalog(null);
  // #56: Das automatische Nachladen haing am entfallenen Anlegen-Handler von Modul 0.
  // Der Katalog wird jetzt ausdruecklich im Katalog-Popup geladen — ueber den echten Knopf.
  ladeStandardkatalog();
  ok('#56 der Standardkatalog wird ausdruecklich geladen und zugeordnet',
    !!store.holeKatalog() && KAT.istVorlagenKatalog(store.holeKatalog())
    && store.holeMappe().katalog === store.vorlagenKatalogId());

  // Jeden Schreibvorgang am Wandspeicher mitschreiben: so faellt ein initial persistierter
  // Fallback-Stand auf, selbst wenn er unmittelbar danach ueberschrieben wuerde (#15/#62).
  const schreibfolge = [];
  const echtesSetItem = localStorage.setItem.bind(localStorage);
  localStorage.setItem = (k, v) => { if (k === 'sembla:elemente') schreibfolge.push(String(v)); return echtesSetItem(k, v); };
  const idZ = wandAnlegen(gsZ, { name: 'Zuschnitt-Wand', laenge: 2000, hoehe: 2600 });
  localStorage.setItem = echtesSetItem;
  const wZ = store.holeElement(idZ).wandelement;   // GESPEICHERTER Stand

  const neueStaende = schreibfolge.filter(v => !!JSON.parse(v)[idZ]);
  ok('#15 die Wand wird GENAU EINMAL in den Wandspeicher geschrieben',
    neueStaende.length === 1);
  // Geprueft wird der EINTRAG DIESER WAND in jedem geschriebenen Stand — fuer Altbestand
  // im uebrigen Speicher gilt der 1100-mm-Fallback weiterhin.
  ok('#62 zu KEINEM Zeitpunkt stand ein 1100-mm-Zwischenstand dieser Wand im Speicher',
    neueStaende.length > 0
    && neueStaende.every(v => !JSON.stringify(JSON.parse(v)[idZ]).includes('1100')));
  ok('#15 schon der erste geschriebene Stand traegt Kataloglaengen und Reststueck',
    JSON.parse(neueStaende[0])[idZ].wandelement.prestress.rod_rest_mm === 100
    && JSON.stringify(JSON.parse(neueStaende[0])[idZ].wandelement.prestress.rod_lengths_mm) === '[1050,820]');
  ok('[P-18] und im selben Stand stehen bereits die vorbelegten Verwendungsstellen',
    (JSON.parse(neueStaende[0])[idZ].eingaben?.planung?.produkte?.rollen?.rod_std || []).length === 2);
  ok('#15 der Anlagepfad benennt den Zuschnitt genau einmal — nie einen Zwischenstand',
    /Reststück 100 mm/.test(WA.vorspannText(WA.vorspannVorgaben(
      store.holeElement(idZ).eingaben, store.holeKatalog()))));

  ok('#15 der geladene Katalog belegt die Verwendungsstellen vor ([P-18])',
    !!store.holeKatalog() && store.holeProdukte(1, idZ).rollen.rod_std.length === 2);
  // #103: Die aktuelle Fassung fuehrt 1050 und 820 mm. Der ERSTE gespeicherte Stand einer
  // frisch angelegten Wand traegt genau diese Laengen — kein 1000-/920-mm-Zwischenstand.
  ok('#15/#103 das unmittelbar gespeicherte JSON traegt die Kataloglaengen (1050/820)',
    JSON.stringify(wZ.prestress.rod_lengths_mm) === '[1050,820]' && wZ.rod_mm === 1050
    && !JSON.stringify(wZ).includes('"1000"') && !stuecke(wZ).some(s =>
         s.art === 'standard' && (s.len_mm === 1000 || s.len_mm === 920)));
  ok('#15 [Z-6] das Reststueck steht in der Vorspannung und oben in den Stuecken',
    wZ.prestress.rod_rest_mm === 100
    && wZ.tension_columns.every(c => c.segments.every(sg =>
         sg.z1_mm !== wZ.height_mm || sg.stuecke[sg.stuecke.length - 1].art === 'rest')));
  ok('#62 keine erfundene 1100-mm-Stange im gespeicherten Stand',
    !JSON.stringify(wZ).includes('1100')
    && stuecke(wZ).every(s => s.len_mm === 1050 || s.len_mm === 820 || s.art !== 'standard'));
  ok('#62 Baustellenstueckliste und Zeichnung leiten OHNE Modul 1 denselben Satz ab',
    BOM.einbauteile(wZ).length === stuecke(wZ).length
    && BOM.semblaBomItems(wZ).filter(p => /^rod_/.test(p.key) && p.menge > 0)
         .every(p => stuecke(wZ).some(s => s.len_mm === p.mass_mm))
    && ZEI.einbauteilZeilen(wZ).length > 0 && ZEI.konfliktZeilen(wZ).length === 0);

  // Katalog OHNE Gewindestange: keine Auswahl -> keine erfundene Laenge, sichtbar offen.
  const leer = { format: 'SEMBLA-Bauteilkatalog', version: KAT.KATALOG_VERSION, name: 'Katalog ohne Stangen',
    produkte: [{ id: 'stein-i3-375', kategorie: 'stein', bezeichnung: 'Stein i3',
                 einheit: 'Stk', preis: 9.5, breite_mm: 375, rollen: ['i3'] }] };
  store.importiereKatalogText(JSON.stringify(leer));
  const idL = wandAnlegen(gsZ, { name: 'Wand ohne Stangen', laenge: 2000, hoehe: 2600 });
  const wL = store.holeElement(idL).wandelement;
  ok('#62 ohne gewaehlte Standardlaenge steht KEIN rod_lengths_mm:[1100] im Neubestand',
    wL.prestress.rod_lengths_mm.length === 0 && wL.rod_mm === null
    && !JSON.stringify(wL).includes('1100'));
  ok('#62 und kein reales 1100-mm-Stueck', stuecke(wL).length === 0 && BOM.einbauteile(wL).length === 0);
  ok('der fehlende Zuschnitt bleibt sichtbar offen ([Z-1])',
    wL.validation.zuschnitt_konflikte.length > 0
    && wL.validation.zuschnitt_konflikte.every(k => k.grund === 'keine_standardlaenge')
    && /keine Gewindestangen-Standardlänge/.test(WA.vorspannText(WA.vorspannVorgaben(
         store.holeElement(idL).eingaben, store.holeKatalog()))));

  if (altStand !== null) localStorage.setItem('sembla:kataloge', altStand);
  if (altAktiv !== null) localStorage.setItem('sembla:aktiv:katalog', altAktiv);
}

// --- 9b) Zentraler hierarchischer Export (#67): Projekt-/Geschossebene ------
// Gefahren wird der ECHTE Produktpfad: Baumknopf "Exportieren" -> Optionen je
// Ebene -> "ZIP herunterladen". Synthetisches Projekt mit ZWEI Gebaeuden, zwei
// Geschossen und drei Waenden; geprueft werden die zulaessigen Optionen, der
// exakte ZIP-Inhalt, unveraenderte aktive Zeiger und die benannten Luecken
// (fehlendes Wandelement, fehlender zugeordneter Katalog).
{
  const gsG = (await projektAnlegen('Exportprojekt #44')) && store.aktivesGeschossId();
  // Katalog ausdruecklich laden — er wird dem AKTIVEN Projekt zugeordnet ([L-12])
  // und belegt die Verwendungsstellen der Waende vor ([P-18]).
  ladeStandardkatalog();
  const idG1 = wandAnlegen(gsG, { name: 'Export Wand 1', laenge: 3000, hoehe: 3000 });
  const idG2 = wandAnlegen(gsG, { name: 'Export Wand 2', laenge: 2000, hoehe: 2600 });
  const prjId = store.aktivesProjektId();
  // Zweites Gebaeude mit eigenem Geschoss und eigener Wand — ueber die reinen
  // Mappen-Operationen, wie es Modul 0 selbst tut.
  const rG = MAPPE.fuegeGebaeudeHinzu(store.holeMappe(), 'Haus 2'); store.setzeMappe(rG.mappe);
  const rGs = MAPPE.fuegeGeschossHinzu(store.holeMappe(), rG.id, 'EG Haus 2'); store.setzeMappe(rGs.mappe);
  const gs2 = rGs.id;
  const idG3 = wandAnlegen(gs2, { name: 'Export Wand 3', laenge: 2500, hoehe: 2600 });
  const gsName = MAPPE.findeGeschoss(store.holeMappe(), gsG).geschoss.name;
  const katalogG = store.holeKatalog();
  const csvZeilen = (t) => t.split('\n').map(z => z.split(';'));
  const zeigerJetzt = () => JSON.stringify([store.aktivesProjektId(), store.aktivesGeschossId(), store.aktivId()]);
  /** Reine Erwartung: Summe der kanonischen Wandstuecklisten. */
  // #130: die Ausgaben rechnen jede Wand ueber den FRISCHEN Leser (voller Vorspann-
  // Eingangssatz aus Auswahl + Katalog) — die Erwartung hier setzt denselben Stand an,
  // sonst vergliche der Test zwei verschiedene Staende.
  const holeFrisch = WA.aktualisierteLeser({
    holeElement: (id) => store.holeElement(id), holeEingaben: (id) => store.holeEingaben(id),
    katalog: katalogG, engine: ENG }).holeElement;
  const erwarteteMengen = (ids) => { const m = new Map();
    for (const id of ids) for (const p of stuecklistePositionen(holeFrisch(id).wandelement,
        store.holeEingaben(id), katalogG)) {
      const k = [p.key, p.unit, p.art || '', p.fertigmass_mm ?? ''].join('|');
      m.set(k, (m.get(k) || 0) + p.menge); }
    return m; };
  const mengenSumme = (csv, ids) => {
    const zeilen = csvZeilen(csv); const kopf = zeilen.findIndex(z => z[0] === 'Einbauteil');
    const summe = zeilen.slice(kopf + 1).filter(z => z[0] && !z[0].startsWith('Summe netto') && z.length > 6)
      .reduce((a, z) => a + +z[4], 0);
    const soll = [...erwarteteMengen(ids).values()].reduce((a, v) => a + v, 0);
    return Math.abs(summe - soll) < 1e-9; };

  // Seit #132 hat die Projektebene zusaetzlich die Matrix-Stückliste; das Gebaeude nicht —
  // die Matrix ist eine projektweite Ausgabe.
  ok('#67/#132 Projektebene bietet Mappe, Gesamtstueckliste, Matrix, Geschosse, Waende, IFC, Katalog',
    JSON.stringify(ARCHIV.exportOptionen('projekt')) === JSON.stringify(['mappe', 'gesamt', 'matrix', 'geschosse', 'waende', 'ifc', 'katalog']));
  ok('#67/#132 Gebaeudeebene bietet dieselben Dateien OHNE Matrix',
    JSON.stringify(ARCHIV.exportOptionen('gebaeude')) === JSON.stringify(['mappe', 'gesamt', 'geschosse', 'waende', 'ifc', 'katalog']));
  ok('#67 Geschossebene bietet Geschossdaten, Gesamtstueckliste, Waende, IFC — keine Projektmappe',
    JSON.stringify(ARCHIV.exportOptionen('geschoss')) === JSON.stringify(['geschoss', 'gesamt', 'waende', 'ifc']));
  ok('#67 der Preisschalter steht ausserhalb der Dateiauswahl',
    /id="exp-gesamt-optionen"/.test(html) && /id="exp-preise"/.test(html));

  // (a) Geschossebene mit Preisen — ueber den echten Geschoss-Knopf
  const zeiger9 = zeigerJetzt();
  zipCalls.length = 0;
  baumExportCsv('gs-export', gsG);
  ok('#67 der Geschoss-Dialog oeffnet mit den Geschoss-Optionen und nennt den Bezug',
    $('exp-overlay').hidden === false && $('exp-titel').textContent === 'Geschoss exportieren'
    && /value="geschoss"/.test($('exp-opts').innerHTML) && /value="gesamt"/.test($('exp-opts').innerHTML)
    && /value="waende"/.test($('exp-opts').innerHTML) && !/value="mappe"/.test($('exp-opts').innerHTML)
    && !/value="katalog"/.test($('exp-opts').innerHTML)
    && new RegExp(gsName + ' · Projekt „Exportprojekt #44“').test($('exp-name').textContent));
  $('exp-preise').checked = true;
  $('exp-overlay')._sel = [{ value: 'gesamt' }];
  $('exp-go').dispatch('click');
  const gFiles = zipCalls.length ? zipCalls[0].files : [];
  // Seit #113 sind es ZWEI CSVs: die Gesamtstueckliste je Einbaustelle und daneben die
  // Einkaufsliste je Katalogprodukt. Die erste bleibt an ihrer Stelle und unveraendert.
  ok('#67 Gesamt-Haekchen erzeugt genau zwei CSVs', gFiles.length === 2
    && gFiles.every(f => /\.csv$/.test(f.name)));
  ok('#67 Dateiname nennt Ebene und Bezug',
    gFiles[0].name === 'Gesamtstueckliste_Geschoss_' + store.sicherName(gsName) + '.csv');
  ok('#113 die zweite Datei ist die Einkaufsliste je Katalogprodukt',
    gFiles[1].name === 'Gesamtstueckliste_Geschoss_' + store.sicherName(gsName) + '_Einkaufsliste.csv'
    && /^SEMBLA – Einkaufsliste \(Beschaffung\)/.test(gFiles[1].data)
    && /\nProdukt-ID \(Katalog\);Einheit;Menge;Art;Einbaustellen;/.test(gFiles[1].data)
    && /\nKlärung vor der Bestellung nötig/.test(gFiles[1].data));
  ok('#67 ZIP-Name folgt Ebene und Geschoss',
    zipCalls.length && zipCalls[0].name === 'SEMBLA_Export_Geschoss_' + ARCHIV.sicherStamm(gsName) + '.zip');
  const gCsv = gFiles.length ? gFiles[0].data : '';
  ok('#67 CSV nennt Blatt, Ebene und Geschoss',
    /^SEMBLA – Gesamtstückliste Geschoss/.test(gCsv)
    && new RegExp('Ebene;Geschoss').test(gCsv) && gCsv.includes('Geschoss;' + gsName));
  // #81: Die Wandherkunft ist ersatzlos entfallen — der KOPF nennt weiter beide Waende als
  // Zahl und den Vollstaendigkeitsstand, die Positionszeilen nennen keinen Wandnamen mehr.
  ok('#81 CSV nennt Wandzahl und Vollstaendigkeit, aber keinen Wandnamen in einer Zeile', (() => {
    const zeilen = csvZeilen(gCsv);
    const kopf = zeilen.findIndex(z => z[0] === 'Einbauteil');
    const positionen = zeilen.slice(kopf + 1)
      .filter(z => z[0] && !z[0].startsWith('Summe netto') && z.length > 5);
    return /Wände;2 von 2/.test(gCsv) && /Vollständigkeit;vollständig/.test(gCsv)
      && !zeilen[kopf].some(t => /Herkunft/.test(t))
      && positionen.length > 0
      && !positionen.some(z => z.some(v => /Export Wand [12]/.test(v)));
  })());
  ok('#67 CSV-Mengen sind bitgleich die Summe der Wandstuecklisten', (() => {
    const zeilen = csvZeilen(gCsv);
    const kopf = zeilen.findIndex(z => z[0] === 'Einbauteil');
    const ist = new Map();
    for (const z of zeilen.slice(kopf + 1)) {
      if (!z[0] || z[0].startsWith('Summe netto') || z.length < 7) continue;
      // Spalten: Einbauteil;Art;Fertigmaß;Einheit;Menge;IDs;... (ohne Herkunft seit #81)
      // Teilearten seit 2026-09-14: standard/sonder/norm — das Reststueck traegt ■ (Standardteil).
      const art = z[1] ? ({ '■': 'standard', '◆': 'sonder', '●': 'norm' })[z[1][0]] || '' : '';
      const k = [null, z[3], art, z[2] === '' ? '' : +z[2]].join('|');
      ist.set(k, (ist.get(k) || 0) + +z[4]);
    }
    const soll = new Map();
    for (const [k, v] of erwarteteMengen([idG1, idG2])) {
      const t = k.split('|'); const k2 = [null, t[1], t[2], t[3] === '' ? '' : +t[3]].join('|');
      soll.set(k2, (soll.get(k2) || 0) + v);
    }
    return ist.size === soll.size && [...soll].every(([k, v]) => Math.abs((ist.get(k) ?? NaN) - v) < 1e-9);
  })());
  // #126: Die Gesamtdatei fuehrt KEINE Einbauteil-IDs mehr — sie machten die Datei unlesbar.
  ok('#126 CSV fuehrt keine Einbauteil-IDs mehr',
    !new RegExp(idG1 + ':GS-k').test(gCsv) && !new RegExp(idG2 + ':GS-k').test(gCsv)
    && !/Einbauteil-IDs/.test(gCsv));
  ok('#67 der Geschoss-Export setzt keinen Zeiger um', zeigerJetzt() === zeiger9);

  // Nachtrag zu #67: IFC4 je Wand auf der GESCHOSSEBENE — echter Dialogpfad, beide Waende.
  zipCalls.length = 0;
  baumExportCsv('gs-export', gsG);
  ok('#67-IFC Geschossdialog bietet das IFC-Haekchen, nicht vorausgewaehlt',
    /<input type="checkbox" value="ifc" aria-label/.test($('exp-opts').innerHTML));
  $('exp-overlay')._sel = [{ value: 'waende' }, { value: 'ifc' }];
  $('exp-go').dispatch('click');
  const iFiles = zipCalls.length ? zipCalls[0].files : [];
  ok('#67-IFC Geschossebene: je Wand eine IFC4-Datei unter ifc/, neben der Wanddatei',
    [idG1, idG2].every((id) => {
      const nm = store.holeElement(id).name;
      const ifc = iFiles.find((x) => x.name === ARCHIV.ifcPfad({ id, name: nm }));
      return ifc && /FILE_SCHEMA\(\('IFC4'\)\)/.test(ifc.data)
        && iFiles.some((x) => x.name === ARCHIV.wandPfad({ id, name: nm }));
    }) && iFiles.length === 4 && !iFiles.some((x) => /\.ifc$/.test(x.name) && !x.name.startsWith('ifc/')));
  ok('#67-IFC auch der IFC-Export auf Geschossebene setzt keinen Zeiger um', zeigerJetzt() === zeiger9);

  // (a2) #81: Mengenfassung der GESAMTSTÜCKLISTE — der echte Nutzerpfad auf Geschossebene.
  // Genau ein Geschoss, zwei Waende, eine davon mit gespeicherter Uebersteuerung: der
  // Dialog wird geoeffnet, die angepasste Fassung gewaehlt und an den ZIP-BYTES geprueft.
  {
    const posI3 = stuecklistePositionen(holeFrisch(idG1).wandelement,
      store.holeEingaben(idG1), katalogG).find(p => p.key === 'i3');
    const kennung = store.mengenKennung(posI3);
    const berechnetG = [idG1, idG2].reduce((a, id) => a + stuecklistePositionen(
      holeFrisch(id).wandelement, store.holeEingaben(id), katalogG)
      .find(p => p.key === 'i3').menge, 0);
    store.setzeMengenUebersteuerung(kennung, 7, idG1);
    const wirksamG = berechnetG - posI3.menge + 7;
    /** Kanonische Ableitung der Ebene — dieselbe, die auch Modul 4 benutzt. */
    const sollDatei = (fassung) => {
      const d = GES.gesamtDaten(GES.umfang(store.holeMappe(), 'geschoss', { geschossId: gsG }),
        { holeElement: holeFrisch, holeEingaben: (id) => store.holeEingaben(id),
          katalog: katalogG }, { fassung });
      return gesamtstuecklisteDateien(d, { preise: true, rumpf: GES.dateiRumpf(d) })[0].data;
    };
    const zeileI3 = (csv) => csvZeilen(csv).find(z => z[0] === posI3.label);

    // Voreinstellung: berechnet — die Datei bleibt der bisherige Stand.
    zipCalls.length = 0;
    baumExportCsv('gs-export', gsG);
    ok('#81 auf der Geschossebene ist die Fassungswahl sichtbar und startet auf „berechnet“',
      $('exp-stueckliste-optionen').hidden === false
      && $('exp-fassung-berechnet').checked === true && $('exp-fassung-angepasst').checked === false);
    $('exp-overlay')._sel = [{ value: 'gesamt' }];
    $('exp-go').dispatch('click');
    const gBer = zipCalls.length ? zipCalls[0].files[0].data : '';
    ok('#81 ohne Zutun traegt die Gesamtstueckliste die BERECHNETEN Mengen',
      gBer === sollDatei('berechnet') && +zeileI3(gBer)[4] === berechnetG
      && /\nMengen;berechnet – abgeleitet aus dem Wandelement/.test(gBer)
      && /1 gespeicherte Übersteuerung\(en\) NICHT angewandt/.test(gBer));

    // Angepasst — ueber genau das Bedienelement des Dialogs.
    zipCalls.length = 0;
    baumExportCsv('gs-export', gsG);
    $('exp-fassung-berechnet').checked = false;
    $('exp-fassung-angepasst').checked = true;
    $('exp-overlay')._sel = [{ value: 'gesamt' }];
    $('exp-go').dispatch('click');
    const gAng = zipCalls.length ? zipCalls[0].files[0].data : '';
    ok('#81 gewaehlte angepasste Fassung: die Gesamtstueckliste traegt die wirksamen Mengen',
      +zeileI3(gAng)[4] === wirksamG && wirksamG !== berechnetG);
    ok('#81 die berechnete Menge steht in einer eigenen Spalte daneben',
      csvZeilen(gAng).find(z => z[0] === 'Einbauteil')[5] === 'Menge berechnet'
      && +zeileI3(gAng)[5] === berechnetG && zeileI3(gAng)[6] === 'manuell');
    ok('#81 die Datei benennt die gewaehlte Fassung in ihrem Kopf',
      /\nMengen;angepasst – mit den manuellen Mengen aus Modul 4 · 1 von \d+ Zeile\(n\) betroffen/.test(gAng));
    ok('#81 bitgleich der gemeinsamen Ableitung (kein zweiter Mengenpfad)',
      gAng === sollDatei('angepasst') && gAng !== gBer);
    ok('#81 der Einzelpreis bleibt unveraendert, nur der Gesamtpreis folgt', (() => {
      const kopf = csvZeilen(gAng).find(z => z[0] === 'Einbauteil');
      const ep = kopf.indexOf('EP (EUR)'), gp = kopf.indexOf('GP (EUR)');
      const zB = zeileI3(gBer), zA = zeileI3(gAng);
      const epB = csvZeilen(gBer).find(z => z[0] === 'Einbauteil').indexOf('EP (EUR)');
      return zA[ep] === zB[epB] && Math.abs(+zA[gp] - wirksamG * +zA[ep]) < 1e-6;
    })());
    ok('#81 ein neu geoeffneter Dialog startet wieder auf „berechnet“ (nichts haengt nach)',
      (() => { baumExportCsv('gs-export', gsG); const b = $('exp-fassung-berechnet').checked === true
        && $('exp-fassung-angepasst').checked === false; $('exp-cancel').dispatch('click'); return b; })());
    ok('#81 der Export hat die gespeicherte Uebersteuerung nicht angetastet',
      store.holeMengen(idG1)[kennung] === 7);

    // Aufraeumen: die folgenden Abschnitte rechnen mit den berechneten Mengen.
    store.setzeMengenUebersteuerung(kennung, null, idG1);
    ok('#81 Aufraeumen: keine gespeicherte Uebersteuerung mehr im Geschoss',
      Object.keys(store.holeMengen(idG1)).length === 0);
  }

  // (b) Preisschalter im Export
  zipCalls.length = 0;
  baumExportCsv('gs-export', gsG);
  $('exp-preise').checked = false;
  $('exp-overlay')._sel = [{ value: 'gesamt' }];
  $('exp-go').dispatch('click');
  const oCsv = zipCalls.length ? zipCalls[0].files[0].data : '';
  ok('#67 Export ohne Preise: keine EP/GP-Spalte, kein Summenbetrag',
    !/EP \(EUR\)/.test(oCsv) && !/GP \(EUR\)/.test(oCsv) && !/Summe netto/.test(oCsv));
  ok('#67 Export ohne Preise: Mengen und IDs unveraendert', (() => {
    // Verglichen wird ueber die SPALTENNAMEN: seit #81 ist die Tabelle eine Spalte schmaler,
    // und mit/ohne Preise liegen die hinteren Spalten ohnehin verschoben.
    const namen = ['Einbauteil', 'Einheit', 'Menge', 'Einbauteil-IDs (Wand-ID:ID)', 'Zuordnung'];
    const nurMengen = t => { const zeilen = csvZeilen(t);
      const kopf = zeilen[zeilen.findIndex(z => z[0] === 'Einbauteil')];
      return zeilen.filter(z => z.length > 5 && z[0] && !z[0].startsWith('Summe netto')
        && z[0] !== 'Einbauteil')
        .map(z => namen.map(n => z[kopf.indexOf(n)]).join('|')).join('\n'); };
    return nurMengen(oCsv) === nurMengen(gCsv) && nurMengen(gCsv).length > 0; })());
  $('exp-preise').checked = true;

  // (c) Ein NICHT aktives Geschoss ist genauso exportierbar — ohne Zeigerwechsel ([L-10])
  zipCalls.length = 0;
  baumExportCsv('gs-export', gs2);
  $('exp-overlay')._sel = [{ value: 'gesamt' }];
  $('exp-go').dispatch('click');
  ok('#67 auch ein nicht aktives Geschoss exportiert — der Zeiger bleibt',
    zipCalls.length === 1
    && zipCalls[0].files[0].name === 'Gesamtstueckliste_Geschoss_EG_Haus_2.csv'
    && mengenSumme(zipCalls[0].files[0].data, [idG3])
    && store.aktivesGeschossId() === gsG);

  // (d) Projektebene: Gesamtstueckliste ueber den Projekt-Knopf
  zipCalls.length = 0;
  baumExportCsv('prj-export', prjId);
  ok('#67 der Projekt-Dialog oeffnet mit den Projekt-Optionen',
    $('exp-titel').textContent === 'Projekt exportieren'
    && /value="mappe"/.test($('exp-opts').innerHTML) && /value="katalog"/.test($('exp-opts').innerHTML)
    && /^Exportprojekt #44$/.test($('exp-name').textContent));
  $('exp-overlay')._sel = [{ value: 'gesamt' }];
  $('exp-go').dispatch('click');
  ok('#67 Projektebene: Dateiname, Ebenenbezug, Mengen = Summe ALLER drei Waende',
    zipCalls.length === 1
    && zipCalls[0].files[0].name === 'Gesamtstueckliste_Projekt_Exportprojekt_44.csv'
    && /Ebene;Projekt/.test(zipCalls[0].files[0].data)
    && mengenSumme(zipCalls[0].files[0].data, [idG1, idG2, idG3]));

  // (d2) Matrix-Stückliste (#132): eigene auswaehlbare Datei der Projektebene, im ZIP enthalten
  zipCalls.length = 0;
  baumExportCsv('prj-export', prjId);
  ok('#132 der Projekt-Dialog bietet die Matrix-Stückliste als eigene Option an',
    /value="matrix"/.test($('exp-opts').innerHTML)
    && /Matrix-Stückliste Wand × Artikel/.test($('exp-opts').innerHTML));
  $('exp-overlay')._sel = [{ value: 'gesamt' }, { value: 'matrix' }];
  $('exp-go').dispatch('click');
  ok('#132 die Matrix-Datei liegt zusaetzlich im ZIP, die bestehenden Dateien unveraendert',
    zipCalls.length === 1 && zipCalls[0].files.length === 3
    && zipCalls[0].files[0].name === 'Gesamtstueckliste_Projekt_Exportprojekt_44.csv'
    && zipCalls[0].files[1].name === 'Gesamtstueckliste_Projekt_Exportprojekt_44_Einkaufsliste.csv'
    && /^Matrix-Stueckliste_Wand_x_Artikel_/.test(zipCalls[0].files[2].name)
    && /^SEMBLA – Matrix-Stückliste Wand × Artikel/.test(zipCalls[0].files[2].data)
    && /Zwischensumme Geschoss/.test(zipCalls[0].files[2].data)
    && /Gesamtsumme Projekt/.test(zipCalls[0].files[2].data));

  // (e) Vollpaket Projektebene: der ZIP-Inhalt ist EXAKT die Auswahl
  zipCalls.length = 0;
  baumExportCsv('prj-export', prjId);
  $('exp-overlay')._sel = [{ value: 'mappe' }, { value: 'gesamt' }, { value: 'geschosse' },
    { value: 'waende' }, { value: 'katalog' }];
  $('exp-go').dispatch('click');
  const alle = zipCalls.length ? zipCalls[0].files : [];
  const an = alle.map(f => f.name);
  ok('#67 Vollpaket: 1 Mappe + 2 Geschosse + 3 Waende + Gesamtstueckliste und Einkaufsliste + 1 Katalog',
    alle.length === 9
    && an.filter(n => n.startsWith('SEMBLA_Projektmappe_')).length === 1
    && an.filter(n => n.startsWith('geschosse/')).length === 2
    && an.filter(n => n.startsWith('waende/')).length === 3
    && an.filter(n => n.startsWith('Gesamtstueckliste_')).length === 2
    // Genau eine davon ist die Einkaufsliste (#113) — die Gesamtstueckliste bleibt einmalig.
    && an.filter(n => n.endsWith('_Einkaufsliste.csv')).length === 1
    && an.includes('Gesamtstueckliste_Projekt_Exportprojekt_44.csv')
    && an.includes('Gesamtstueckliste_Projekt_Exportprojekt_44_Einkaufsliste.csv')
    && an.filter(n => n.startsWith('SEMBLA_Bauteilkatalog_')).length === 1);
  ok('#67 die Mappendatei ist die unveraenderte Projektmappe v2 — und heisst NICHT projekt.json',
    (() => {
      const f = alle.find(x => x.name.startsWith('SEMBLA_Projektmappe_'));
      if (!f) return false;
      const o = JSON.parse(f.data);
      return o.format === 'SEMBLA-Projektmappe' && o.version === 2
        && f.data === JSON.stringify(MAPPE.mappeObjekt(store.projektMappe(prjId)), null, 2)
        && !an.some(n => n.endsWith('projekt.json'));
    })());
  ok('#67 jede Geschossdatei ist eine Teilmappe v2 mit GENAU einem Gebaeude und Geschoss',
    alle.filter(x => x.name.startsWith('geschosse/')).every(x => {
      const o = JSON.parse(x.data);
      return o.format === 'SEMBLA-Projektmappe' && o.version === 2
        && o.gebaeude.length === 1 && o.gebaeude[0].geschosse.length === 1;
    }));
  ok('#67 jede Wanddatei bleibt SEMBLA-Projekt v2 und bitgleich store.projektObjekt',
    [idG1, idG2, idG3].every(id => {
      const el = store.holeElement(id);
      const f = alle.find(x => x.name === ARCHIV.wandPfad({ id, name: el.name }));
      return f && JSON.parse(f.data).format === 'SEMBLA-Projekt'
        && f.data === JSON.stringify(store.projektObjekt(id), null, 2);
    }));
  ok('#67 der Katalog ist eine EIGENE Datei und in keiner anderen eingebettet ([L-12])',
    (() => {
      const k = alle.find(x => x.name.startsWith('SEMBLA_Bauteilkatalog_'));
      // Mappe und Geschossdaten tragen NUR die Katalog-Referenz; die Produktwahl
      // in den Wanddateien ([P-13], nur IDs) ist ausdruecklich kein Katalog.
      return k && JSON.parse(k.data).format === 'SEMBLA-Bauteilkatalog'
        && JSON.parse(k.data).name === katalogG.name
        && alle.filter(x => x.name.startsWith('SEMBLA_Projektmappe_') || x.name.startsWith('geschosse/'))
          .every(x => !x.data.includes('"produkte"'));
    })());
  ok('#67 vollstaendiger Export meldet Erfolg ohne Luecken', !trFehler() && /9 Datei/.test(trMsgTxt()));

  // (f) Export eines NICHT aktiven Projekts — der Umfang folgt dem Klick, kein Zeiger wandert
  const prjZweit = await projektAnlegen('Zweitprojekt #67');
  const zweitId = prjZweit.projekt.id;
  store.setzeAktivesProjekt(prjId);
  store.setzeAktivesGeschoss(gsG);
  zipCalls.length = 0;
  baumExportCsv('prj-export', zweitId);
  ok('#67 Dialog oeffnet fuer das angeklickte, nicht aktive Projekt',
    $('exp-overlay').hidden === false && $('exp-name').textContent === 'Zweitprojekt #67');
  $('exp-overlay')._sel = [{ value: 'mappe' }];
  $('exp-go').dispatch('click');
  ok('#67 nicht aktives Projekt exportiert seine EIGENE Mappe — aktive Zeiger unveraendert',
    zipCalls.length === 1
    && zipCalls[0].files[0].name === 'SEMBLA_Projektmappe_' + ARCHIV.sicherStamm('Zweitprojekt #67') + '.json'
    && JSON.parse(zipCalls[0].files[0].data).projekt.id === zweitId
    && store.aktivesProjektId() === prjId && store.aktivesGeschossId() === gsG);

  // (g) Fehlendes Wandelement: benannt VOR dem Download, nie ersetzt ([L-4])
  store.setzeMappe(MAPPE.setzeWand(store.holeMappe(), gsG, { id: 'w-weg', name: 'Verschwundene Wand' }));
  confirmAntwort = false;
  zipCalls.length = 0;
  baumExportCsv('gs-export', gsG);
  $('exp-overlay')._sel = [{ value: 'waende' }];
  $('exp-go').dispatch('click');
  ok('#67 Luecke wird vor dem Download benannt — ohne Bestaetigung kein ZIP',
    zipCalls.length === 0 && /nichts geschrieben/.test(trMsgTxt()));
  confirmAntwort = true;
  $('exp-overlay')._sel = [{ value: 'waende' }];
  $('exp-go').dispatch('click');
  // Benannt wird der Eintrag mit seinem ERZEUGTEN Namen (Entscheid 03.11.2026) — auch ein
  // verwaister Eintrag bekommt `Wand_<Kuerzel>-<Nr>`, „Verschwundene Wand“ zaehlt nicht.
  const wegName = MAPPE.findeWand(store.holeMappe(), 'w-weg').wand.name;
  ok('#67 fehlendes Wandelement: ZIP ohne die Wand, Meldung nennt sie ([L-4])',
    /^Wand_[A-Z0-9]{1,2}-\d+$/.test(wegName)
    && zipCalls.length === 1 && zipCalls[0].files.length === 2
    && zipCalls[0].files.every(f => !f.name.includes(ARCHIV.sicherStamm(wegName)) && !f.name.includes('w-weg'))
    && trMsgTxt().includes(wegName) && /L-4/.test(trMsgTxt()) && trFehler());
  confirmAntwort = false;
  store.setzeMappe(MAPPE.entferneWand(store.holeMappe(), 'w-weg'));

  // (h) Fehlender bzw. nicht zugeordneter Bauteilkatalog: benannt, nie ersetzt ([L-12])
  const katRefVor = store.holeMappe().katalog;
  store.setzeMappe(MAPPE.setzeKatalogRef(store.holeMappe(), 'kat-weg'));
  confirmAntwort = true;
  zipCalls.length = 0;
  baumExportCsv('prj-export', prjId);
  $('exp-overlay')._sel = [{ value: 'katalog' }];
  $('exp-go').dispatch('click');
  ok('#67 fehlender zugeordneter Katalog: keine Datei, benannte Meldung, Referenz bleibt',
    zipCalls.length === 0 && /kat-weg/.test(trMsgTxt()) && /nicht gespeichert/.test(trMsgTxt())
    && trFehler() && store.holeMappe().katalog === 'kat-weg');
  store.setzeMappe(MAPPE.setzeKatalogRef(store.holeMappe(), null));
  baumExportCsv('prj-export', prjId);
  $('exp-overlay')._sel = [{ value: 'katalog' }];
  $('exp-go').dispatch('click');
  ok('#67 kein zugeordneter Katalog wird benannt ([L-12])',
    zipCalls.length === 0 && /kein Bauteilkatalog zugeordnet/.test(trMsgTxt()));
  store.setzeMappe(MAPPE.setzeKatalogRef(store.holeMappe(), katRefVor));
  confirmAntwort = false;
}

// --- 9r) Regelstand vor dem Export (Felix Bauroth 11.12.2026) ---------------
// Echter Modul-0-Pfad an einem Projekt MIT Katalog, dessen Waende ohne „Auslegen“ gespeichert sind
// (= weichen vom aktuellen Regelstand ab). Die Rueckfrage beantwortet der Test.
{
  regelEcht = true;
  const m = store.listeProjekte().find((x) => x.projekt.name === 'Exportprojekt #44');
  const pid = m.projekt.id;
  const pruefe = () => REGEL_ECHT.pruefeRegelstand(store, ENG, { projektId: pid });
  const vorher = pruefe();
  ok('[Regelstand] Ausgangslage: Waende des Projekts weichen vom Regelstand ab',
    vorher.status === 'ok' && vorher.waende.length > 0);
  baum('prj-aktiv', pid);
  ok('[Regelstand] Modul 0 zeigt fuer das aktive Projekt den Hinweis mit Knopf',
    $('tr-warn').hidden === false && /Regeländerungen erkannt – Projekt neu berechnen\?/.test($('tr-warn').innerHTML)
    && /data-act="regelstand"/.test($('tr-warn').innerHTML));
  regelAntwort = 'ohne'; regelFragen.length = 0;
  baum('regelstand', '', 'tr-warn');
  await new Promise((r) => setTimeout(r, 0));
  ok('[Regelstand] der Knopf fragt (Anlass Start); „Nicht jetzt“ schreibt nichts',
    regelFragen.length === 1 && regelFragen[0].o.anlass === 'start' && pruefe().waende.length === vorher.waende.length);
  const klickExport = async (antwort) => {
    regelAntwort = antwort; regelFragen.length = 0; zipCalls.length = 0;
    baumExportCsv('prj-export', pid);
    $('exp-overlay')._sel = [{ value: 'waende' }];
    $('exp-go').dispatch('click');
    await new Promise((r) => setTimeout(r, 0));
    return zipCalls.length ? zipCalls[0].files : null;
  };
  confirmAntwort = true;
  // (a) „Ohne Neuberechnung exportieren“: Export benennt die veralteten Waende.
  const ohne = await klickExport('ohne');
  const hinweis = ohne && ohne.find((f) => f.name === 'Regelstand_Hinweis.txt');
  ok('[Regelstand] vor dem Export wird gefragt — Anlass Export, alle betroffenen Waende',
    regelFragen.length === 1 && regelFragen[0].o.anlass === 'export'
    && regelFragen[0].befund.waende.length === vorher.waende.length);
  ok('[Regelstand] ohne Neuberechnung: Hinweisdatei im ZIP benennt jede veraltete Wand',
    !!hinweis && vorher.waende.every((w) => hinweis.data.includes('- ' + w.wandName)));
  ok('[Regelstand] … und die Bestaetigung vor dem Download benennt sie',
    vorher.waende.every((w) => confirmTexte[confirmTexte.length - 1].includes(`„${w.wandName}“ weicht vom aktuellen Regelstand ab`)));
  ok('[Regelstand] ohne Neuberechnung bleibt der gespeicherte Stand', pruefe().waende.length === vorher.waende.length);
  // (b) Abbrechen: nichts geschrieben, nichts exportiert.
  const ab = await klickExport('abbruch');
  ok('[Regelstand] Export abbrechen: kein ZIP, benannt', ab === null && /abgebrochen/.test(trMsgTxt()));
  // (c) Neu berechnen: gespeichert, danach dieselben Staende in Wanddatei und Stueckliste.
  const neu = await klickExport('neu');
  ok('[Regelstand] neu berechnet und gespeichert: danach weicht keine Wand mehr ab',
    !!neu && pruefe().waende.length === 0);
  ok('[Regelstand] ZIP ohne Hinweisdatei; die Wanddateien tragen den neu gespeicherten Stand',
    !!neu && !neu.some((f) => f.name === 'Regelstand_Hinweis.txt')
    && vorher.waende.every((w) => {
      const f = neu.find((x) => x.name.endsWith('__' + w.wandId + '.json'));
      return f && JSON.stringify(JSON.parse(f.data).wandelement) === JSON.stringify(store.holeElement(w.wandId).wandelement);
    }));
  ok('[Regelstand] beim naechsten Export wird nicht mehr gefragt',
    (await klickExport('ohne')) !== null && regelFragen.length === 0);
  regelEcht = false; regelAntwort = 'ohne'; confirmAntwort = false;
}

// --- 10) KEIN Autoload beim Initialisieren (Issue #33) --------------------
// Steht bewusst am ENDE: der Block erzeugt eine ZWEITE Instanz des Modul-0-Codes.
// Die haengt sich ebenfalls an store.abonniere und wuerde die Baumliste der ersten
// Instanz ueberschreiben — nach allen Oberflaechenpruefungen ist das folgenlos.
// Frischer Sandkasten (eigenes localStorage, eigenes DOM-Double, eigener fetch-Zaehler):
// der echte Modul-0-Code wird erneut initialisiert und darf dabei nichts laden/schreiben.
const altStorage = globalThis.localStorage, altDocument = globalThis.document;
const frischeAufrufe = [];
globalThis.localStorage = new MemStorage();
globalThis.document = {
  _e:{}, getElementById(id){ return this._e[id] || (this._e[id] = new El(id)); },
  createElement(){ return new El('_'); }, querySelector(){ return null; },
  querySelectorAll(){ return []; }, activeElement: null,
  addEventListener(){}, head:{ appendChild(){} },
  body:{ appendChild(){}, insertBefore(){}, firstChild:null },
};
globalThis.fetch = async (pfad) => { frischeAufrufe.push(String(pfad)); return { ok:true, status:200, text: async () => '{}' }; };
new Function(...BINDUNGEN, src)(
  () => {}, MODULE, store, WA, baueDateien, gesamtstuecklisteDateien,
  GES.umfang, GES.gesamtDaten, GES.dateiRumpf,
  () => {}, entpacke, ARCHIV, KAT, MAPPE, CON, PLAN, ZPDF, ENG, AX, REP, REGEL);
const frischKatalog = globalThis.localStorage.getItem('sembla:kataloge');
const frischElemente = globalThis.localStorage.getItem('sembla:elemente');
globalThis.localStorage = altStorage; globalThis.document = altDocument; installFetch();
// #129: Beim Initialisieren wird hoechstens das VORLAGENVERZEICHNIS gelesen — die eine
// read-only Metadatei, aus der der Warnkasten einen veralteten Standardkatalog benennen
// kann, OHNE dass der Nutzer erst den Projekt-Dialog oeffnen muss. Ein Katalog wird dabei
// weiterhin NIE geladen und NICHTS geschrieben (die zwei ok-Zeilen darunter); jede
// Vorlage selbst haengt unveraendert an einer Bedienung (Quelltext-Zaehlung unten).
ok('Initialisierung liest hoechstens das Vorlagenverzeichnis (kein Katalog-Autoload, #129)',
  frischeAufrufe.every(p => p === KAT.VORLAGEN_MANIFEST_PFAD) && frischeAufrufe.length <= 1);
ok('Initialisierung legt keinen Katalog an', frischKatalog === null);
ok('Initialisierung legt kein Wandelement an', frischElemente === null);
// #56: Der Anlegen-Handler ist entfallen und mit ihm sein Nachladen des Standardkatalogs —
// geblieben sind Musterwand, der Standardkatalog-Knopf und seit #68 die eingeloeste
// Vorbelegung beim Speichern der Projektanlage; alle drei liegen in Klick-Handlern.
// Beim Initialisieren wird weiterhin nichts geholt (geprueft oben: kein fetch-Aufruf).
ok('Vorlagen werden ausschliesslich in Klick-Handlern geladen',
  // #108: Der Katalogvorlagen-Knopf ist mit der Pflege nach Modul 10 gezogen; in Modul 0
  // bleiben die Wandvorlage und die Standardkatalog-Vorbelegung der Projektanlage (#68).
  // #118 Dazu kommen die herausgegebenen Fassungen: die gewaehlte Fassung wird beim
  // SPEICHERN des Projekt-Dialogs geholt (Bedienung). Das VERZEICHNIS liest seit #129
  // `manifestLaden` — beim Seitenstart (fuer den Warnkasten) und beim Oeffnen des
  // Dialogs; es ist read-only Metadaten, kein Katalog. Dass die Initialisierung
  // hoechstens dieses eine Verzeichnis holt, prueft der fetch-Zaehler oben.
  (src.match(/vorlageText\(/g) || []).length === 5           // 1 Definition + 4 Aufrufe
  && (src.match(/fetch\(/g) || []).length === 1);


// --- Issue #43: Reiter 0,5 (Geschossplaner) in der gemeinsamen Kopfleiste ---
// Gemountet wird die ECHTE Navbar. Der Reiter ist reine Navigation und BEWUSST kein
// Eintrag im MODULE-Register — sonst zeigte die Modulübersicht eine Pseudo-Modulkarte.
{
  const nav = new El('sb-nav');
  const altQuery = document.querySelector;
  document.querySelector = (sel) => (sel === '.sb-nav' ? nav : null);
  mountNavbar(0);
  document.querySelector = altQuery;
  const t = nav.innerHTML;
  const p0  = t.indexOf('<span class="n">0</span> Start');
  const p05 = t.indexOf('<span class="n">0,5</span> Geschossplan');
  const p1  = t.indexOf('<span class="n">1</span> Wand');
  ok('#43 die Kopfleiste zeigt die Reiter in der sichtbaren Reihenfolge 0, 0,5, 1',
    p0 >= 0 && p05 > p0 && p1 > p05);
  ok('#43 der Reiter 0,5 verlinkt direkt auf geschossplan.html',
    /<a class="sb-tab" href="geschossplan\.html"[^>]*><span class="n">0,5<\/span> Geschossplan<\/a>/.test(t));
  ok('#43 auf Modul 0 ist der Reiter 0,5 NICHT hervorgehoben — aktiv ist Start',
    !/sb-tab active" href="geschossplan\.html"/.test(t)
    && /class="sb-tab active" href="index\.html"/.test(t));
  ok('#43 kein Pseudo-Modul: das MODULE-Register kennt nur ganze Nummern und keine geschossplan.html',
    MODULE.every(m => Number.isInteger(m.nr) && m.datei !== 'geschossplan.html'));
  ok('#43 die Modulübersicht von Modul 0 zeigt KEINE 0,5-Karte',
    !$('modul-grid').innerHTML.includes('0,5')
    && !$('modul-grid').innerHTML.includes('geschossplan.html'));
}

// --- Issue #101: das Wand-Dropdown der Kopfleiste sortiert natuerlich und stabil ---
// Gemountet wird die ECHTE gemeinsame Navbar gegen einen FRISCHEN echten Storage: nur so
// steht fest, welche Waende das Dropdown ueberhaupt kennt. Angelegt wird ueber
// `store.speichere` mit echten, durch kurze Pausen VERSCHIEDENEN Aenderungszeiten — die
// Speicherreihenfolge ([listeElemente] = neueste zuerst) laeuft dadurch der erwarteten
// Sichtreihenfolge bewusst entgegen. Gelesen wird die Reihenfolge der gerenderten
// <option>-Elemente aus dem Kopfleisten-Dropdown.
{
  const alt101Storage = globalThis.localStorage;
  globalThis.localStorage = new MemStorage();
  // Schemastand des leeren Speichers EINMAL setzen: `mountNavbar` ruft `store.migrieren()`,
  // und das wuerde einen frischen Speicher spaeter mitten im Aufbau uebernehmen ([L-7]).
  store.migrieren();
  const nav101 = new El('sb-nav');
  const alt101Query = document.querySelector;
  document.querySelector = (sel) => (sel === '.sb-nav' ? nav101 : null);
  const warte = () => new Promise(r => setTimeout(r, 3));   // echte, verschiedene Zeitstempel

  const m101 = store.fuegeProjektHinzu('Reihenfolge #101', { geschoss: 'EG', hoehe_mm: 2500 });
  const gsEg101 = m101.gebaeude[0].geschosse[0].id;
  const gsOg101 = (() => {
    const r = MAPPE.fuegeGeschossHinzu(store.holeMappe(), m101.gebaeude[0].id, 'OG');
    store.setzeMappe(r.mappe);
    return r.id;
  })();
  store.setzeAktivesGeschoss(gsEg101);

  /**
   * Wand anlegen und (optional) einem Geschoss zuordnen — echter Pfad, feste id. Seit dem
   * Entscheid vom 03.11.2026 heisst eine eingetragene Wand `Wand_<Kuerzel>-<Nr>`; damit die
   * natuerliche Sortierung an einer ZWEISTELLIGEN Nummer pruefbar bleibt, wird die Nummer
   * hier ausdruecklich gesetzt (`nr` ist ein Mappenfeld, gueltige Nummern bleiben stehen).
   * Eine nicht eingetragene Wand behaelt ihren freien Namen `frei`.
   */
  const wand101 = async (id, gs, nr, frei) => {
    store.speichere(frei || 'vorlaeufig', { name: frei || 'vorlaeufig' }, id);
    if (gs) store.setzeMappe(MAPPE.setzeWand(store.holeMappe(), gs, { id, nr }));
    await warte();
    return id;
  };
  // Anlagereihenfolge 1 -> 2 -> 10: im Storage steht danach 10, 2, 1 (neueste zuerst).
  await wand101('w101-1',  gsEg101, 1);
  await wand101('w101-2',  gsEg101, 2);
  await wand101('w101-10', gsEg101, 10);
  const EG3 = 'Wand_EG-01,Wand_EG-02,Wand_EG-10';

  /** Die sichtbare Reihenfolge des Dropdowns: [{id, name, aktiv}]. */
  const optionen101 = () => [...String($('sb-active').innerHTML)
    .matchAll(/<option value="([^"]+)"([^>]*)>([^<]*)<\/option>/g)]
    .map(m => ({ id: m[1], name: m[3], aktiv: /\bselected\b/.test(m[2]) }));
  const namen101 = () => optionen101().map(o => o.name).join(',');
  const ids101 = () => optionen101().map(o => o.id).join(',');
  const speicher101 = () => store.listeElemente().map(e => e.name).join(',');

  mountNavbar(0);
  ok('#101 die erzeugten Namen tragen Kuerzel und Wandnummer (Ausgangslage)',
    store.holeElement('w101-10').name === 'Wand_EG-10'
    && store.holeElement('w101-10').wandelement.name === 'Wand_EG-10'
    && MAPPE.findeWand(store.holeMappe(), 'w101-10').wand.nr === 10);
  ok('#101 das Dropdown sortiert natuerlich: Wand_EG-01, Wand_EG-02, Wand_EG-10',
    namen101() === EG3);
  ok('#101 Gegenprobe: der Storage liefert dabei die umgekehrte Reihenfolge (neueste zuerst)',
    speicher101() === 'Wand_EG-10,Wand_EG-02,Wand_EG-01');

  // (b) Auswahl aendert die Reihenfolge nicht — geprueft auf dem automatischen Neuaufbau
  // ueber store.abonniere UND auf einem frischen Mount.
  let stabilAuswahl = true, markiert = true;
  for (const id of ['w101-10', 'w101-1', 'w101-2', 'w101-10']) {
    store.setzeAktiv(id);                                   // loest den echten Neuaufbau aus
    if (namen101() !== EG3) stabilAuswahl = false;
    if (optionen101().filter(o => o.aktiv).map(o => o.id).join(',') !== id) markiert = false;
    mountNavbar(0);
    if (namen101() !== EG3) stabilAuswahl = false;
  }
  ok('#101 ein Wechsel der aktiven Wand veraendert die sichtbare Reihenfolge nicht',
    stabilAuswahl);
  ok('#101 markiert ist dabei immer genau die aktive Wand', markiert);

  // (c) Bearbeitung mit neuem Zeitstempel: der Storage ordnet um, das Dropdown nicht.
  // Mitgegeben wird bewusst ein veralteter freier Name — er setzt sich nicht durch.
  await warte();
  store.speichere('Wand 2', { name: 'Wand 2', bearbeitet: true }, 'w101-2');
  mountNavbar(0);
  ok('#101 die Bearbeitung wandert im Storage nach vorn — Gegenprobe',
    speicher101() === 'Wand_EG-02,Wand_EG-10,Wand_EG-01');
  ok('#101 trotz geaenderter Speicherreihenfolge bleibt die Sichtreihenfolge gleich',
    namen101() === EG3);

  // (d) Die Filterung nach [L-10] bleibt unveraendert: fremdes Geschoss NEIN,
  // unverortet JA — und die unverortete Wand wird mitsortiert, nicht angehaengt.
  await wand101('w101-3', gsOg101, 3);                      // fremdes Geschoss
  await wand101('w101-0', null, null, 'Wand 0');            // unverortet, freier Name
  mountNavbar(0);
  ok('#101 Filterung erhalten: unverortete Wand dabei, Wand des fremden Geschosses nicht',
    namen101() === 'Wand 0,' + EG3
    && !ids101().includes('w101-3')
    && store.holeElement('w101-3').name === 'Wand_OG-03'
    && store.listeElemente().some(e => e.id === 'w101-3'));

  // (e) Gleiche sichtbare Namen: der Stich ist die unveraenderliche id, nicht die Zeit.
  // Eingetragene Waende eines Gebaeudes heissen nie gleich — gleich heissen kann aber eine
  // NICHT eingetragene Wand mit freiem Namen und eine eingetragene.
  await wand101('w101-b', gsEg101, 7);
  await wand101('w101-a', null, null, 'Wand_EG-07');
  mountNavbar(0);
  const gleich1 = optionen101().filter(o => o.name === 'Wand_EG-07').map(o => o.id).join(',');
  await warte();
  store.speichere('Wand_EG-07', { name: 'Wand_EG-07' }, 'w101-b');  // Zeitstempel der spaeteren id
  mountNavbar(0);
  const gleich2 = optionen101().filter(o => o.name === 'Wand_EG-07').map(o => o.id).join(',');
  ok('#101 gleiche Namen sind ueber die stabile id eindeutig geordnet',
    gleich1 === 'w101-a,w101-b' && gleich2 === gleich1
    && namen101() === 'Wand 0,Wand_EG-01,Wand_EG-02,Wand_EG-07,Wand_EG-07,Wand_EG-10');

  // (f) Nicht-Ziel: der Storage bleibt unberuehrt — Zusage „neueste zuerst" gilt weiter,
  // und kein Name/keine id/kein Zeitstempel wurde umgeschrieben.
  const roh101 = store.listeElemente();
  ok('#101 store.listeElemente() ordnet weiterhin nach geaendert (absteigend)',
    roh101.every((e, i) => i === 0 || roh101[i - 1].geaendert >= e.geaendert)
    && roh101[0].id === 'w101-b');
  ok('#101 Namen und ids sind unveraendert geblieben',
    roh101.filter(e => e.id.startsWith('w101-')).length === 7
    && store.holeElement('w101-10').name === 'Wand_EG-10'
    && store.holeElement('w101-0').name === 'Wand 0'
    && store.holeElement('w101-a').name === 'Wand_EG-07');

  document.querySelector = alt101Query;
  globalThis.localStorage = alt101Storage;
}

// --- Tooltips abschaltbar (Todoist 6hwcWq432p5x9Jj5): Schalter in der Kopfleiste ---
// Gemountet wird die ECHTE Navbar gegen einen frischen echten Storage. Der Schalter
// schreibt ueber storage.js, wirkt suite-weit ueber AX.tooltipsAnzeigen und fehlt auf
// Modul 8 (streng statisch, schreibt nichts).
{
  const altTipStorage = globalThis.localStorage;
  globalThis.localStorage = new MemStorage();
  store.migrieren();
  const navT = new El('sb-nav');
  const altTipQuery = document.querySelector;
  document.querySelector = (sel) => (sel === '.sb-nav' ? navT : null);
  delete document._e['sb-tipp'];

  mountNavbar(0);
  const knopfT = $('sb-tipp');
  ok('Tooltips: die Kopfleiste fuehrt einen Schalter „Tooltips"',
    /<button type="button" class="sb-tipp" id="sb-tipp"[^>]*aria-label="Tooltips"[^>]*>Tooltips<\/button>/.test(navT.innerHTML));
  ok('Tooltips: ohne gespeicherte Wahl sind sie an (aria-pressed=true)',
    store.tooltipsAn() === true && AX.tooltipsAnzeigen() === true
    && knopfT.getAttribute('aria-pressed') === 'true');
  knopfT.dispatch('click');
  ok('Tooltips: ein Klick schaltet aus, gespeichert und sofort wirksam',
    globalThis.localStorage.getItem('sembla:ui:tooltips') === 'aus'
    && AX.tooltipsAnzeigen() === false && knopfT.getAttribute('aria-pressed') === 'false');
  delete document._e['sb-tipp'];            // im Browser legt innerHTML den Knopf neu an
  mountNavbar(1);
  ok('Tooltips: die Wahl gilt beim naechsten Seitenaufruf weiter (suite-weit)',
    AX.tooltipsAnzeigen() === false && $('sb-tipp').getAttribute('aria-pressed') === 'false');
  $('sb-tipp').dispatch('click');
  ok('Tooltips: erneuter Klick schaltet wieder an und entfernt den Schluessel',
    globalThis.localStorage.getItem('sembla:ui:tooltips') === null && AX.tooltipsAnzeigen() === true);

  store.setzeTooltipsAn(false);
  const stand = () => JSON.stringify([...globalThis.localStorage.m]);
  const schreibVorher = stand();
  delete document._e['sb-tipp'];
  mountNavbar(8);
  ok('Tooltips: auf Modul 8 gibt es KEINEN Schalter (die Seite schreibt nichts)',
    !/sb-tipp/.test(navT.innerHTML));
  ok('Tooltips: Modul 8 liest die gespeicherte Wahl nur und schreibt sie nicht',
    AX.tooltipsAnzeigen() === false && stand() === schreibVorher
    && globalThis.localStorage.getItem('sembla:ui:tooltips') === 'aus');

  store.setzeTooltipsAn(true);
  AX.tooltipsAnzeigen(true);
  document.querySelector = altTipQuery;
  globalThis.localStorage = altTipStorage;
}

// --- 13) #98/#107: gesammelte Zeichnungs-PDFs je Geschoss -----------------
// Geprueft wird der ECHTE Bedienweg der Startseite: der ZENTRALE Exportdialog des
// Projekts (#107 — die frueher eigene Schaltflaeche „Zeichnungen als PDF" gibt es nicht
// mehr), GENAU EIN ZIP-Download, je Geschoss genau eine gueltige PDF, Lageplan als erste
// Seite — und der sichtbare Fehlerpfad, wenn ein Wandblatt fehlt.
{
  const warte = async (n = 8) => { for (let i = 0; i < n; i++) await new Promise(r => setTimeout(r, 0)); };
  const zpdfPrj = await projektAnlegen('Zeichnungsprojekt');
  const zpdfPrjId = zpdfPrj.projekt.id;
  const zpdfEG = store.aktivesGeschossId();
  const zpdfOG = geschossAnlegen(zpdfPrjId, 'OG ohne Wand', 2400);
  // Zurueck ins EG: dort entstehen die Waende ([L-10]).
  store.setzeAktivesGeschoss(zpdfEG);
  const wA = wandAnlegen(zpdfEG, { name: 'Wand PDF A', laenge: 2000, hoehe: 2600 });
  const wB = wandAnlegen(zpdfEG, { name: 'Wand PDF B', laenge: 3000, hoehe: 2600 });
  // Ein verwaister Eintrag ([L-4]): ein Geschosseintrag ohne Wandelement — so, wie er
  // nach dem Import einer Mappe ohne die zugehoerige Wanddatei entsteht.
  store.setzeMappe(MAPPE.setzeWand(store.projektMappe(zpdfPrjId), zpdfEG,
    { id: 'w98-verwaist', name: 'Wand PDF verwaist', lage: null }));
  // Seit dem Entscheid vom 03.11.2026 tragen alle drei Eintraege den ERZEUGTEN Namen
  // `Wand_<Kuerzel>-<Nr>` (Gebaeudenummer in Eintragsreihenfolge) — auch der verwaiste.
  const nm98 = (id) => MAPPE.findeWand(store.projektMappe(zpdfPrjId), id).wand.name;
  const nA = nm98(wA), nB = nm98(wB), nV = nm98('w98-verwaist');
  ok('#98 Ausgangslage: die Wandnamen sind erzeugt und in Eintragsreihenfolge nummeriert',
    nA === 'Wand_G1-01' && nB === 'Wand_G1-02' && nV === 'Wand_G1-03'
    && store.holeElement(wA).name === nA && store.holeElement(wB).wandelement.name === nB);

  ok('#107 die Baumliste hat KEINE eigene Schaltflaeche fuer den Zeichnungsexport mehr',
    !/data-act="prj-zeichnungen"/.test($('tr-baum').innerHTML)
    && !/Zeichnungen als PDF/.test($('tr-baum').innerHTML)
    && new RegExp('data-act="prj-export"').test($('tr-baum').innerHTML));

  /** Ein Lauf ueber den zentralen Exportdialog — nur die Zeichnungen, keine Archivdatei.
   *  Seit 08.12.2026 (Felix) drei kombinierbare Dateiarten; Standard hier: die Sammelmappe. */
  const zpdfLauf = async (wahl = { sammel: true }) => {
    baumExportCsv('prj-export', zpdfPrjId);
    $('exp-overlay')._sel = [];                 // keine Datei der Archivauswahl gewaehlt
    $('exp-zeichnungen-sammel').checked = !!wahl.sammel;
    $('exp-zeichnungen-wand').checked = !!wahl.wand;
    $('exp-zeichnungen-positionsplan').checked = !!wahl.positionsplan;
    const vor = zipCalls.length;
    $('exp-go').dispatch('click');
    await warte();
    // Der PDF-Bau braucht je nach Last mehr Takte als `warte()`: auf den Download warten
    // (hoechstens ~3 s; Laeufe ohne Download, z. B. #98 Abbruch, kosten nur diese Wartezeit).
    for (let i = 0; i < 300 && zipCalls.length === vor; i++) await new Promise(r => setTimeout(r, 10));
  };
  const heute = ZPDF_ECHT.exportDatum(new Date());
  const ordner = `${heute}-Zeichnungsprojekt`;

  baumExportCsv('prj-export', zpdfPrjId);
  ok('#107 der zentrale Exportdialog bietet die Zeichnungen an — und startet AUS',
    $('exp-zeichnungen-optionen').hidden === false
    && !$('exp-zeichnungen-sammel').checked && !$('exp-zeichnungen-wand').checked
    && !$('exp-zeichnungen-positionsplan').checked);
  baumExportCsv('gs-export', zpdfEG);
  ok('#107 auf Geschoss- und Wandebene gibt es die Zeichnungswahl nicht',
    $('exp-zeichnungen-optionen').hidden === true);

  // (a) Fehlerpfad: der verwaiste Eintrag wird VOR dem Download benannt; „Nein" laedt nichts.
  const vorAbbruch = zipCalls.length;
  confirmTexte.length = 0;
  confirmFolge = [false];
  await zpdfLauf();
  ok('#98 der verwaiste Eintrag wird vor dem Download namentlich benannt ([L-4])',
    confirmTexte.length === 1 && confirmTexte[0].includes(nV)
    && /NICHT vollständig/.test(confirmTexte[0]));
  ok('#98 „Nein" laedt nichts herunter und sagt das',
    zipCalls.length === vorAbbruch && trFehler() && /abgebrochen/i.test(trMsgTxt()));

  // (b) Regulaerer Lauf: genau EIN ZIP mit genau einer PDF je Geschoss.
  const zeigerVor = [store.aktivesProjektId(), store.aktivesGeschossId(), store.aktivId()].join('|');
  const mappeVor = JSON.stringify(store.projektMappe(zpdfPrjId));
  const elementeVor = JSON.stringify(store.listeElemente());
  zpdfSeiten.length = 0;
  confirmFolge = [true];
  await zpdfLauf();
  const lauf = zipCalls.slice(vorAbbruch);
  ok('#98 genau EIN ZIP-Download — keine Folge einzelner PDF-Downloads', lauf.length === 1);
  const dateien = lauf.length ? lauf[0].files : [];
  // Seit 08.12.2026 (Felix) heisst das ZIP wie der Ordner darin: JJMMTT-<Projektkuerzel>.zip.
  ok('Der ZIP-Name ist der Ordnername JJMMTT-<Projektkürzel>.zip',
    lauf.length === 1 && lauf[0].name === `${ordner}.zip`);
  ok('#98 genau eine Sammelmappe je Geschoss, keine weitere Datei',
    dateien.length === 2 && dateien.every(f => /\.pdf$/.test(f.name)));
  // 08.12.2026 (Felix): flach im Ordner JJMMTT-<Projektkuerzel>/, Name JJMMTT-<Projektkuerzel>_<Geschosskuerzel>.
  ok('Dateinamen der Sammelmappen: JJMMTT-<Projektkürzel>_<Geschosskürzel>.pdf im Ordner JJMMTT-<Projektkürzel>/',
    dateien.map(f => f.name).join(',')
      === `${ordner}/${ordner}_G1.pdf,${ordner}/${ordner}_OG.pdf`);

  const alsText = (f) => Buffer.from(f.data).toString('latin1');
  ok('#98 jede Datei ist eine PDF mit vollstaendigem Rumpf',
    dateien.length === 2 && dateien.every(f => f.data instanceof Uint8Array
      && alsText(f).startsWith('%PDF-1.') && alsText(f).trimEnd().endsWith('%%EOF')
      && /\nxref\n/.test(alsText(f)) && /\/Root 1 0 R/.test(alsText(f))));

  const eg = dateien.find(f => /_G1\.pdf$/.test(f.name));
  const og = dateien.find(f => /_OG\.pdf$/.test(f.name));
  ok('#98 das EG traegt Lageplan + zwei Wandblaetter, das leere OG nur den Lageplan',
    !!eg && /\/Type \/Pages \/Kids \[[^\]]+\] \/Count 3 /.test(alsText(eg))
    && !!og && /\/Type \/Pages \/Kids \[[^\]]+\] \/Count 1 /.test(alsText(og)));
  ok('#98 ein Geschoss ohne Wand bekommt trotzdem seine PDF', !!og);
  // Vektor-PDF (Felix Bauroth 07.12.2026): kein Blattbild mehr — Schrift Helvetica als
  // Standardschrift, gepackte Seiteninhalte; der Fortschritt steht in der Statuszeile.
  ok('Vektor-PDF: die Seiten tragen Text in Helvetica und gepackte Inhalte, kein Blattbild',
    !!eg && /\/BaseFont \/Helvetica \/Encoding \/WinAnsiEncoding/.test(alsText(eg))
    && (alsText(eg).match(/<< \/Filter \/FlateDecode \/Length \d+ >>\nstream\n/g) || []).length === 3
    && !/\/Subtype \/Image/.test(alsText(eg)) && !/\/DCTDecode/.test(alsText(eg)));

  // Die Seitenreihenfolge steht im Dokument selbst: je Seite ein Lesezeichen mit
  // dem Blatt-Titel, in derselben Kette wie die Seiten.
  const titel = (f) => [...alsText(f).matchAll(/\/Title <FEFF([0-9A-F]+)>/g)].map(m =>
    m[1].match(/..../g).map(h => String.fromCharCode(parseInt(h, 16))).join(''));
  const tEG = titel(eg);
  ok('#98 Seite 1 ist der Lageplan, danach folgt je Wand genau ein Blatt',
    tEG.length === 3 && /Positionsplan/.test(tEG[0])
    && tEG[1].includes(nA) && tEG[2].includes(nB));
  ok('#98 die Wandfolge ist die stabile Reihenfolge der Projektmappe',
    tEG.slice(1).join(' < ').indexOf(nA) >= 0
    && tEG.slice(1).join(' < ').indexOf(nA) < tEG.slice(1).join(' < ').indexOf(nB));
  ok('#98 der Lageplan des leeren Geschosses steht als einziges Blatt darin',
    titel(og).length === 1 && /Positionsplan/.test(titel(og)[0]));

  // Geschrieben wurde das VOLLSTAENDIGE Blatt — Zeichnung, Tabellen, Legende und
  // Schriftfeld —, und zwar aus einer REINEN SVG-Zeichenkette: kein `foreignObject` und kein
  // externer Verweis (#98/#107).
  const svgVon = (seite) => ZPDF.blattSvg(seite);
  const wandSeite = zpdfSeiten.find(x => x.art === 'wand');
  ok('#98 gerendert wird das vollstaendige Wandblatt (Schriftfeld und Stueckliste dabei)',
    !!wandSeite && /Baustellenstückliste/.test(svgVon(wandSeite))
    && /Maßstab/.test(svgVon(wandSeite)) && /<svg/.test(svgVon(wandSeite)));
  ok('#98 das Blattmass ist das kanonische Papiermass (A3: 400 × 277 mm im Rand 10)',
    !!wandSeite && wandSeite.blatt_mm.w === 400 && wandSeite.blatt_mm.h === 277
    && wandSeite.rand_mm === 10 && wandSeite.papier_mm.w === 420);
  const lpSeite = zpdfSeiten.find(x => x.art === 'lageplan');
  // Die Wandtabelle „Wände im Geschoss" ist mit dem Entscheid vom 03.11.2026 ersatzlos
  // entfallen; die Legende erklaert die Nummernblase als feste Wandnummer.
  ok('#98 gerendert wird das vollstaendige Lageplanblatt (Legende dabei, KEINE Wandtabelle mehr)',
    !!lpSeite && /Darstellung/.test(svgVon(lpSeite))
    && !/Wände im Geschoss/.test(svgVon(lpSeite))
    && /Nummernblase: feste Wandnummer/.test(svgVon(lpSeite))
    && /Wand_&lt;Geschosskürzel&gt;-&lt;Nummer&gt;/.test(svgVon(lpSeite)));
  ok('#98/#107 jedes geschriebene Blatt ist selbstgenuegsam — kein foreignObject, kein externer Verweis',
    zpdfSeiten.length === 4 && zpdfSeiten.every(seite => {
      const svg = svgVon(seite);
      const fremd = [...svg.matchAll(/(?:href|xlink:href|src)\s*=\s*"([^"]*)"/g)]
        .map(x => x[1]).filter(u => !/^(data:|#)/.test(u));
      return !/foreignObject/i.test(svg) && !/<style|<link|<img|@import/i.test(svg)
        && fremd.length === 0;
    }));

  // (c) Der Lauf ist rein lesend — bis auf den Export-Schutz der Wandnummern (13.12.2026):
  // die ausgegebenen Geschosse merken sich den Exporttag (`export_datum`).
  const ohneExportTag = (m) => JSON.stringify(m).replace(/"export_datum":"[0-9-]+",/g, '')
    .replace(/"geaendert":"[^"]*"/g, '"geaendert":"-"');
  ok('Wandnr: der Zeichnungsexport merkt den Exporttag an jedem ausgegebenen Geschoss',
    MAPPE.alleGeschosse(store.projektMappe(zpdfPrjId)).every(t => t.geschoss.export_datum === MAPPE.heuteIso()));
  ok('#98 kein Zeiger wurde umgesetzt ([L-10])',
    [store.aktivesProjektId(), store.aktivesGeschossId(), store.aktivId()].join('|') === zeigerVor);
  ok('#98 Projektmappe und Wandelemente sind unveraendert ([P-1])',
    ohneExportTag(store.projektMappe(zpdfPrjId)) === ohneExportTag(JSON.parse(mappeVor))
    && JSON.stringify(store.listeElemente()) === elementeVor);

  // (d) Scheitert ein Blatt, wird der ganze Lauf benannt abgebrochen — es gibt kein
  // ZIP, das vollstaendig aussieht und es nicht ist.
  const vorFehler = zipCalls.length;
  zpdfFehlerAb = tEG[2];
  confirmFolge = [true];
  await zpdfLauf();
  zpdfFehlerAb = null;
  ok('#98 ein nicht darstellbares Blatt bricht den Lauf sichtbar ab, ohne Download',
    zipCalls.length === vorFehler && trFehler()
    && /fehlgeschlagen/.test(trMsgTxt()) && trMsgTxt().includes(nB));


  // (e) Einzel-PDFs und Positionsplan (Felix Bauroth 08.12.2026): kombinierbar, alle flach im
  // Ordner JJMMTT-<Projektkuerzel>/; die Wandmontageplaene heissen JJMMTT-Wand_<GK>-<NN>.pdf.
  const vorEinzel = zipCalls.length;
  confirmFolge = [true];
  await zpdfLauf({ wand: true, positionsplan: true });
  const einzel = zipCalls.slice(vorEinzel);
  const eNamen = einzel.length ? einzel[0].files.map(f => f.name) : [];
  ok('Einzel-PDFs: ein Download mit Positionsplan je Geschoss und einer PDF je Wand',
    einzel.length === 1 && eNamen.join(',') === [
      `${ordner}/${heute}-Positionsplan_G1.pdf`,
      `${ordner}/${heute}-${nA}.pdf`, `${ordner}/${heute}-${nB}.pdf`,
      `${ordner}/${heute}-Positionsplan_OG.pdf`].join(','));
  ok('Einzel-PDFs: Wandnamen zweistellig im Dateinamen',
    eNamen.some(n => n.endsWith(`${heute}-Wand_G1-01.pdf`)));

  // (f) Projektkuerzel aus dem Projektdialog bestimmt Ordner und Sammelmappe.
  baum('prj-bearbeiten', zpdfPrjId);
  $('pp-kuerzel').value = 'ZP 1';
  await $('pp-speichern').dispatch('click');
  ok('Projektkürzel: im Projekt gespeichert', store.projektMappe(zpdfPrjId).projekt.kuerzel === 'ZP 1');
  baum('prj-bearbeiten', zpdfPrjId);
  ok('Projektkürzel: der Dialog zeigt es wieder an', $('pp-kuerzel').value === 'ZP 1');
  $('pp-cancel').dispatch('click');
  const vorKz = zipCalls.length;
  confirmFolge = [true];
  await zpdfLauf({ sammel: true });
  const kz = zipCalls.slice(vorKz);
  ok('Projektkürzel: Ordner und Sammelmappe tragen das (gesäuberte) Kürzel',
    kz.length === 1 && kz[0].name === `${heute}-ZP_1.zip` && kz[0].files.map(f => f.name).join(',')
      === `${heute}-ZP_1/${heute}-ZP_1_G1.pdf,${heute}-ZP_1/${heute}-ZP_1_OG.pdf`);

  // (g) Popup „Darstellung“: liest und schreibt DENSELBEN gemerkten Stand wie Modul 9.
  localStorage.removeItem('sembla:ui:lp-darstellung');
  baumExportCsv('prj-export', zpdfPrjId);
  $('exp-darstellung').dispatch('click');
  ok('Darstellung: das Popup öffnet mit den Vorgaben (manuelle Maße aus, automatische an, Decken an, 75 %)',
    $('lpd-overlay').hidden === false && $('lpd-masse').checked === false && $('lpd-automasse').checked === true
    && $('lpd-decken').checked === true && $('lpd-kennz').checked === true && $('lpd-raster').checked === false
    && $('lpd-wm').checked === false && $('lpd-trans').value === '75' && $('lpd-fmt').value === 'a3');
  $('lpd-wm').checked = true; $('lpd-wm').dispatch('change');
  $('lpd-trans').value = '40'; $('lpd-trans').dispatch('input');
  ok('Darstellung: Änderungen landen sofort im gemeinsamen Speicher',
    store.positionsplanDarstellung().wasserzeichen === true && store.positionsplanDarstellung().transparenz === 40);
  $('lpd-schliessen').dispatch('click');
  ok('Darstellung: Schließen lässt den Exportdialog offen', $('lpd-overlay').hidden === true
    && $('exp-overlay').hidden === false);
  $('exp-cancel').dispatch('click');
  localStorage.removeItem('sembla:ui:lp-darstellung');

  confirmFolge = [];
}

// ==========================================================================
//  Zugaengliche Bedienelemente und modale Dialoge (#144/#145)
// ==========================================================================
// Geprueft wird an der ECHTEN Oberflaeche: das gerenderte Markup der Baumliste und des
// Exportdialogs sowie die realen Oeffnen-/Schliessen-Handler samt Fokusfuehrung.
{
  // --- (1) Namen und Beschreibungen der dynamischen Zeilen -----------------
  const prjAX = store.fuegeProjektHinzu('AX-Prüfprojekt', { geschoss: 'EG', hoehe_mm: 2600 });
  const gsAX = MAPPE.alleGeschosse(prjAX)[0].geschoss.id;
  store.setzeAktivesProjekt(prjAX.projekt.id);
  store.setzeAktivesGeschoss(gsAX);
  const idAX = store.speichere('AX-Wand', buildWall('AX-Wand', 2000, 2600, []));
  store.verorteWand(idAX, gsAX, { name: 'AX-Wand' });
  baum('klapp', prjAX.projekt.id);
  baum('klapp', gsAX);
  const bh = () => $('tr-baum').innerHTML;
  const offenNow = (id) => new RegExp('data-act="klapp" data-id="' + id + '">▾').test(bh());
  if (!offenNow(prjAX.projekt.id)) baum('klapp', prjAX.projekt.id);
  if (!offenNow(gsAX)) baum('klapp', gsAX);

  /** Der zugaengliche NAME eines Knopfes der Baumliste. */
  const nameVon = (act, id) => {
    const m = new RegExp('<button[^>]*aria-label="([^"]*)"[^>]*data-act="' + act
      + '" data-id="' + id + '"').exec(bh());
    return m ? m[1] : null;
  };
  /** Der BESCHREIBUNGSTEXT, auf den ein Knopf per aria-describedby zeigt. */
  const beschreibungVon = (act, id) => {
    const m = new RegExp('<button[^>]*aria-describedby="(ax-b-\\d+)"[^>]*data-act="' + act
      + '" data-id="' + id + '"').exec(bh());
    if (!m) return null;
    const t = new RegExp('<span class="ax-sr" id="' + m[1] + '">([^<]*)</span>').exec(bh());
    return t ? t[1] : null;
  };

  ok('#144 die wiederholte Aktion „Löschen" traegt den Objektbezug im Namen',
    nameVon('prj-loeschen', prjAX.projekt.id) === 'Projekt AX-Prüfprojekt löschen');
  ok('#144 auch Geschoss- und Wandaktionen sind eindeutig benannt',
    nameVon('gs-loeschen', gsAX) === 'Geschoss EG löschen'
    // Der Wandname ist erzeugt (Entscheid 03.11.2026): erste Wand des Gebaeudes im EG.
    && store.holeElement(idAX).name === 'Wand_EG-01'
    && nameVon('wand-loeschen', idAX) === 'Wand Wand_EG-01 in Geschoss EG löschen');
  ok('#144 gleiche Wandnamen bleiben unterscheidbar — der Name nennt das Geschoss, nicht die Kennung',
    !/aria-label="[^"]*w-[0-9a-z]/i.test(bh()));
  ok('#144 die Erklaerung steht als eigene Beschreibung da, nicht im Namen',
    /Entfernt das Wandelement endgültig/.test(beschreibungVon('wand-loeschen', idAX) || '')
    && !/Entfernt das Wandelement/.test(nameVon('wand-loeschen', idAX) || ''));
  ok('#144 die Beschreibung haengt an einem REALEN Textelement (aria-describedby)',
    /<button[^>]*aria-describedby="ax-b-\d+"[^>]*data-act="wand-loeschen"/.test(bh())
    && /<span class="ax-sr" id="ax-b-\d+">/.test(bh()));
  ok('#144 kein Knopf der Baumliste traegt seinen Namen nur als title',
    !/<button(?![^>]*aria-label)[^>]*title="/.test(bh()));
  ok('#144 der Zustand „aufgeklappt" ist semantisch vorhanden, nicht nur als Dreieck',
    new RegExp('aria-expanded="true"[^>]*data-act="klapp" data-id="' + gsAX + '"').test(bh()));
  baum('klapp', gsAX);
  ok('#144 Zuklappen setzt aria-expanded zurueck — und aendert keinen Zeiger ([L-10])',
    new RegExp('aria-expanded="false"[^>]*data-act="klapp" data-id="' + gsAX + '"').test(bh())
    && store.aktivesGeschossId() === gsAX);
  baum('klapp', gsAX);

  ok('#144 ein gesperrter Knopf nennt seinen Grund zusaetzlich als Beschreibung',
    (() => {
      const zweit = store.fuegeProjektHinzu('AX-Zweitprojekt', { geschoss: 'OG' });
      const gs2 = MAPPE.alleGeschosse(zweit)[0].geschoss.id;
      // Das Geschoss eines NICHT aktiven Projekts ist nach [L-10] gesperrt.
      store.setzeAktivesProjekt(prjAX.projekt.id);
      if (!offenNow(zweit.projekt.id)) baum('klapp', zweit.projekt.id);
      const gesperrtGrund = beschreibungVon('gs-aktiv', gs2);
      return /aktiv setzen/.test(gesperrtGrund || '');
    })());

  // --- (2) Exportdialog: kurzer Name, Erklaerabsatz als Beschreibung -------
  baum('prj-export', prjAX.projekt.id);
  const optHtml = $('exp-opts').innerHTML;
  ok('#144 Export-Haekchen tragen den kurzen Dateinamen als Namen',
    /aria-label="Projektmappe — nur Struktur \(JSON\)"/.test(optHtml));
  ok('#144 der Erklaerabsatz steht NICHT im Namen, sondern als Beschreibung daneben',
    !/aria-label="[^"]*Struktur, Lage, Bemaßungen/.test(optHtml)
    && /aria-describedby="exp-d-mappe"/.test(optHtml)
    && /id="exp-d-mappe"/.test(optHtml));
  ok('#144 in den Bedienhinweisen der Export-Haekchen stehen keine Regel-/Issue-Nummern',
    !/\[[A-Z]-\d+\]/.test(optHtml) && !/\(#\d+\)/.test(optHtml));

  // --- (3) Modale Dialoge: Rolle, Name, Fokus, Hintergrund ----------------
  const dlgs = [['pp-modal', 'pp-titel'], ['gp-modal', 'gp-titel'], ['wp-modal', 'wp-titel'],
                ['imp-modal', null], ['pi-modal', null], ['arc-modal', 'arc-titel'],
                ['exp-modal', 'exp-titel']];
  ok('#145 jeder Dialog traegt Rolle und Modalitaet',
    dlgs.every(([id]) => $(id).getAttribute('role') === 'dialog'
      && $(id).getAttribute('aria-modal') === 'true'));
  ok('#145 jeder Dialog traegt einen Namen (Ueberschrift oder eigener Name)',
    dlgs.every(([id, titel]) => titel
      ? $(id).getAttribute('aria-labelledby') === titel
      : !!$(id).getAttribute('aria-label')));
  ok('#145 der Exportdialog hat beim Oeffnen den Fokus im Dialog',
    document.activeElement === $('exp-go'));
  const expAusloeser = letzterBaumKnopf;
  $('exp-cancel').dispatch('click');
  ok('#145 Schliessen gibt den Fokus an den Ausloeser zurueck',
    $('exp-overlay').hidden === true && document.activeElement === expAusloeser);

  // Escape ist Abbruch — der zentrale Behandler der Seite bedient alle Dialoge.
  const anzahlVorEsc = store.listeElemente().length;
  baum('prj-bearbeiten', prjAX.projekt.id);
  ok('#145 „Bearbeiten" oeffnet den Projektdialog mit Fokus im Dialog',
    $('pp-overlay').hidden === false && document.activeElement === $('pp-name'));
  $('pp-name').value = 'NICHT SPEICHERN';
  document.dispatch('keydown', { key: 'Escape' });
  ok('#145 Escape schliesst den Dialog, ohne still zu speichern',
    $('pp-overlay').hidden === true
    && store.projektMappe(prjAX.projekt.id).projekt.name === 'AX-Prüfprojekt'
    && store.listeElemente().length === anzahlVorEsc);
  ok('#145 nach Escape ist der Fokus wieder ausserhalb des Dialogs',
    document.activeElement !== $('pp-name'));

  // Die Dateiauswahlen sind mit der Tastatur erreichbar: kein `hidden`-Input mehr,
  // sondern optisch versteckt und trotzdem fokussierbar.
  ok('#145 die Dateiauswahlen sind tastaturerreichbar (kein hidden-Input hinter einem label)',
    /<input id="f-import" class="ax-datei"/.test(html)
    && /<input id="pi-datei" class="ax-datei"/.test(html)
    && /<input id="pi-ordner" class="ax-datei"/.test(html)
    && !/id="f-import"[^>]*\shidden/.test(html));

  // Der Hintergrund traegt die Markierung, die der Baustein zum Sperren braucht.
  ok('#145 die Seite markiert ihre Hintergrundbereiche fuer modale Dialoge',
    /<header class="hero" data-ax-hintergrund>/.test(html)
    && /<div class="wrap" data-ax-hintergrund>/.test(html));

  // Meldezeilen werden angesagt statt nur gezeigt.
  ok('#145 Meldezeilen der Dialoge sind als Statusbereich ausgezeichnet',
    ['tr-msg','pp-msg','gp-msg','msg','imp-msg','pi-msg','arc-msg']
      .every(id => new RegExp('id="' + id + '" role="status" aria-live="polite"').test(html)));
}

// ==========================================================================
//  Wandnamen als eindeutige Wandnummer je Gebaeude (Entscheid 03.11.2026)
// ==========================================================================
// Geprueft am ECHTEN Modul-0-Pfad: Pflichtfeld „Kuerzel" im Geschossdialog (Vorschlag,
// benannte Abweisung), Kuerzelaenderung benennt die Waende um (Nummern bleiben), und
// „Wandnummern neu berechnen…" im Projektdialog — erst nach ausdruecklicher Bestaetigung.
{
  confirmFolge = []; confirmAntwort = false;
  const kPrj = await projektAnlegen('Kürzelprojekt');
  const kPid = kPrj.projekt.id;
  const kGeb = kPrj.gebaeude[0].id;
  const gsG1 = store.aktivesGeschossId();
  const kM = () => store.projektMappe(kPid);
  const kGs = (id) => MAPPE.findeGeschoss(kM(), id).geschoss;
  ok('Kuerzel: das Standardgeschoss der Projektanlage bekommt sein Kuerzel aus der Bezeichnung',
    kGs(gsG1).kuerzel === 'G1');

  // (a) Anlegen: Vorschlag aus der Bezeichnung, solange man das Feld nicht selbst anfasst.
  const gsAnzahl = () => MAPPE.alleGeschosse(kM()).length;
  const gsVor = gsAnzahl();
  baum('gs-neu', kPid);
  $('gp-name').value = 'Erdgeschoss'; $('gp-name').dispatch('input');
  ok('Kuerzel: beim Anlegen wird es aus der Bezeichnung vorgeschlagen (Erdgeschoss -> EG)',
    $('gp-overlay').hidden === false && $('gp-kuerzel').value === 'EG'
    && /id="gp-kuerzel"/.test(html) && /Kürzel \(Pflicht\)/.test(html));
  // Leer ist Pflichtverstoss — benannt abgewiesen, Dialog bleibt offen, nichts gespeichert.
  $('gp-kuerzel').value = ''; $('gp-kuerzel').dispatch('input');
  $('gp-speichern').dispatch('click');
  ok('Kuerzel: leer wird benannt abgewiesen, der Dialog bleibt offen, nichts gespeichert',
    $('gp-overlay').hidden === false && $('gp-msg').className === 'msg err'
    && /Geschosskürzel fehlt/.test($('gp-msg').textContent) && gsAnzahl() === gsVor);
  $('gp-kuerzel').value = 'E-G'; $('gp-kuerzel').dispatch('input');
  $('gp-speichern').dispatch('click');
  const msgUngueltig = $('gp-msg').textContent;
  $('gp-kuerzel').value = 'g1'; $('gp-kuerzel').dispatch('input');
  $('gp-speichern').dispatch('click');
  const msgDoppelt = $('gp-msg').textContent;
  ok('Kuerzel: unzulaessig und im Gebaeude doppelt werden je benannt abgewiesen, nie zurechtgebogen',
    /„E-G“ ist unzulässig/.test(msgUngueltig) && /„G1“ ist in diesem Gebäude schon vergeben/.test(msgDoppelt)
    && $('gp-overlay').hidden === false && gsAnzahl() === gsVor);
  // Ein selbst gesetztes Kuerzel bleibt stehen, auch wenn sich die Bezeichnung danach aendert.
  $('gp-kuerzel').value = 'eg'; $('gp-kuerzel').dispatch('input');
  $('gp-name').value = 'Halle'; $('gp-name').dispatch('input');
  const nachHand = $('gp-kuerzel').value;
  $('gp-speichern').dispatch('click');
  const gsE = MAPPE.alleGeschosse(kM()).map(x => x.geschoss).find(g => g.name === 'Halle');
  ok('Kuerzel: ein selbst gesetztes Kuerzel ueberschreibt der Vorschlag nicht; gespeichert normalisiert',
    nachHand === 'eg' && $('gp-overlay').hidden === true && gsAnzahl() === gsVor + 1
    && !!gsE && gsE.kuerzel === 'EG' && /Kürzel EG/.test(trMsgTxt()));

  // (b) Waende bekommen Wand_<Kuerzel>-<Nr> mit der Nummer des GESCHOSSES (seit 13.12.2026).
  const k1 = wandAnlegen(gsE.id, { name: 'egal 1' });
  const k2 = wandAnlegen(gsE.id, { name: 'egal 2' });
  store.setzeAktivesGeschoss(gsG1);
  const k3 = wandAnlegen(gsG1, { name: 'egal 3' });
  const kName = (id) => store.holeElement(id).name;
  ok('Wandnummer: je Geschoss fortlaufend ab 01, das Kuerzel vom Geschoss',
    kName(k1) === 'Wand_EG-01' && kName(k2) === 'Wand_EG-02' && kName(k3) === 'Wand_G1-01'
    && kGs(gsE.id).wand_nr_max === 2 && kGs(gsG1).wand_nr_max === 1);

  // (c) Kuerzelaenderung am echten Dialog: die Waende heissen um, ihre Nummern bleiben.
  baum('gs-bearbeiten', gsE.id);
  ok('Kuerzel: der Bearbeiten-Dialog zeigt das gespeicherte Kuerzel', $('gp-kuerzel').value === 'EG');
  $('gp-kuerzel').value = 'G1'; $('gp-kuerzel').dispatch('input');
  $('gp-speichern').dispatch('click');
  ok('Kuerzel: auch beim Bearbeiten wird ein doppeltes Kuerzel benannt abgewiesen, nichts benannt um',
    $('gp-overlay').hidden === false && /schon vergeben/.test($('gp-msg').textContent)
    && kGs(gsE.id).kuerzel === 'EG' && kName(k1) === 'Wand_EG-01');
  $('gp-kuerzel').value = 'E1'; $('gp-kuerzel').dispatch('input');
  $('gp-speichern').dispatch('click');
  ok('Kuerzel: die Aenderung benennt alle Waende des Geschosses um — Nummern bleiben',
    $('gp-overlay').hidden === true && kGs(gsE.id).kuerzel === 'E1'
    && kName(k1) === 'Wand_E1-01' && kName(k2) === 'Wand_E1-02'
    && store.holeElement(k2).wandelement.name === 'Wand_E1-02'
    && MAPPE.findeWand(kM(), k1).wand.nr === 1 && MAPPE.findeWand(kM(), k2).wand.nr === 2
    && kName(k3) === 'Wand_G1-01' && /heißen jetzt Wand_E1-/.test(trMsgTxt()));

  // (d) Eine geloeschte Nummer bleibt eine Luecke — nichts rueckt nach.
  confirmFolge = [];
  store.loesche(k1);
  ok('Wandnummer: nach dem Loeschen rueckt nichts nach, die naechste Nummer im Geschoss ist 3',
    kName(k2) === 'Wand_E1-02' && kName(k3) === 'Wand_G1-01'
    && MAPPE.naechsteWandNr(kM(), gsE.id) === 3);

  // (e) „Wandnummern neu berechnen…" im Projektdialog — nur nach Bestaetigung.
  baum('prj-bearbeiten', kPid);
  ok('Wandnummern: der Projektdialog zeigt die Zaehler je Geschoss und die Aktion je Gebaeude',
    $('pp-nummern').hidden === false
    && $('pp-nummern-liste').innerHTML.includes(`data-pp-nummern="${kGeb}"`)
    && /E1: höchste vergebene Nummer 2/.test($('pp-nummern-liste').innerHTML)
    && /G1: höchste vergebene Nummer 1/.test($('pp-nummern-liste').innerHTML));
  const klickNummern = () => $('pp-nummern-liste').dispatch('click', { target: { closest:
    (sel) => sel === 'button[data-pp-nummern]' ? { dataset: { ppNummern: kGeb } } : null } });
  const kStand = () => JSON.stringify([kM(), store.listeElemente()]);
  const vorNein = kStand();
  confirmTexte.length = 0;
  confirmFolge = [false];
  klickNummern();
  ok('Wandnummern: „Nein" in der Rueckfrage aendert nichts und sagt das',
    confirmFolge.length === 0 && confirmTexte.length === 1 && /ACHTUNG/.test(confirmTexte[0])
    && /Geschoss E1: Wand_E1-02 → 01/.test(confirmTexte[0])
    && kStand() === vorNein && /Abgebrochen/.test($('pp-msg').textContent));
  confirmFolge = [true];
  klickNummern();
  ok('Wandnummern: „Ja" nummeriert je Geschoss lueckenlos ab 01 neu, Zaehler gesetzt, Namen folgen',
    confirmFolge.length === 0
    && MAPPE.findeWand(kM(), k3).wand.nr === 1 && MAPPE.findeWand(kM(), k2).wand.nr === 1
    && kName(k3) === 'Wand_G1-01' && kName(k2) === 'Wand_E1-01'
    && store.holeElement(k2).wandelement.name === 'Wand_E1-01'
    && kGs(gsE.id).wand_nr_max === 1 && MAPPE.naechsteWandNr(kM(), gsE.id) === 2
    && /E1: höchste vergebene Nummer 1/.test($('pp-nummern-liste').innerHTML)
    && /neu berechnet/.test($('pp-msg').textContent));
  $('pp-cancel').dispatch('click');
  confirmFolge = []; confirmAntwort = false;
}

// ==========================================================================
//  Reihenfolge der Waende in Modul 0 (Todoist 6j7fgc6v6hqVW7fX, Felix 06.12.2026)
// ==========================================================================
// Der Baum zeigt die Waende eines Geschosses numerisch nach Wandnummer (2 vor 10);
// die gespeicherte Reihenfolge geschoss.waende bleibt unveraendert.
{
  confirmFolge = []; confirmAntwort = false;
  const sPrj = await projektAnlegen('Sortierprojekt');
  const sPid = sPrj.projekt.id;
  const sGs = store.aktivesGeschossId();
  // Zehn Waende (Nummern 1…10), gespeichert in UMGEKEHRTER Reihenfolge (wie nach
  // Verschieben/Import moeglich) — alphabetisch stuende EG-10 vor EG-2.
  const ids = Array.from({ length: 10 }, (_, k) => wandAnlegen(sGs, { name: 'w' + k }));
  const m0 = store.projektMappe(sPid);
  // findeGeschoss liefert eine normalisierte Kopie — darum direkt in der Mappe drehen.
  const gsRoh = m0.gebaeude[0].geschosse.find(g => g.id === sGs);
  gsRoh.waende = gsRoh.waende.slice().reverse();
  store.setzeMappe(m0);
  const nrVon = (id) => MAPPE.findeWand(store.projektMappe(sPid), id).wand.nr;
  const gespeichert = () => MAPPE.findeGeschoss(store.projektMappe(sPid), sGs).geschoss.waende.map(w => w.id);
  const vorher = gespeichert().join(',');
  // Neu zeichnen ueber die echte Bedienung (Zu- und wieder Aufklappen = reine Anzeige).
  baum('klapp', sGs);
  if (!new RegExp('data-act="klapp" data-id="' + sGs + '">▾').test($('tr-baum').innerHTML)) baum('klapp', sGs);
  const h = $('tr-baum').innerHTML;
  const pos = (id) => h.indexOf('data-wand="' + id + '"');
  const angezeigt = ids.slice().sort((x, y) => pos(x) - pos(y)).map(nrVon);
  ok('[Reihenfolge] Modul 0 zeigt die Waende nach Wandnummer aufsteigend (2 vor 10)',
    ids.every(id => pos(id) > -1) && angezeigt.join(',') === '1,2,3,4,5,6,7,8,9,10');
  ok('[Reihenfolge] die gespeicherte Reihenfolge geschoss.waende bleibt unveraendert',
    vorher === ids.slice().reverse().join(',') && gespeichert().join(',') === vorher);
}

// ==========================================================================
//  T87 Prüfhinweise gesammelt abhaken (Todoist 6j9rg6XVmJxXcRq5, Felix 16.12.2026)
// ==========================================================================
// Knopf „Prüfhinweise (n offen)“ an Projekt und Geschoss, Popup aus den GESPEICHERTEN
// Wandelementen, Abhaken schreibt je Wand den normalen Prüfvermerk wie Modul 1.
{
  confirmFolge = []; confirmAntwort = false;
  const pPrj = await projektAnlegen('Pruefprojekt');
  const pPid = pPrj.projekt.id;
  const gA = store.aktivesGeschossId();
  const gB = geschossAnlegen(pPid, 'Obergeschoss', 2600, 'OG');
  const wA1 = wandAnlegen(gA, { name: 'a1' }), wA2 = wandAnlegen(gA, { name: 'a2' }), wB1 = wandAnlegen(gB, { name: 'b1' });
  // Befunde synthetisch in den gespeicherten Wandelementen (Fantasiewerte): [V-9] + Kimmstein [G-18].
  const befund = (id, mitV9) => {
    const el = store.holeElement(id);
    store.speichere(el.name, { ...el.wandelement, pruefvermerke: undefined, validation: {
      ...(el.wandelement.validation || {}), zuschnitt_konflikte: [], deckenanschluss_rand: [],
      ungehaltene_steine: mitV9 ? [{ lage: 1, g0: 3 }] : [],
      ausgleich_sonderzuschnitte: [{ text: 'Kimmstein i3 Sonderzuschnitt 155 mm – Test', anzahl: 1 }] } }, id);
  };
  befund(wA1, true); befund(wA2, false); befund(wB1, false);
  const offenAlle = () => PH.offeneHinweise([wA1, wA2, wB1].map(id => store.holeElement(id).wandelement));
  const n0 = offenAlle();
  { baum('klapp', pPid); if (!$('tr-baum').innerHTML.includes('data-act="prj-pruef"')) baum('klapp', pPid); }
  const h0 = $('tr-baum').innerHTML;
  ok('[T87] Knopf „Prüfhinweise (n offen)“ an Projekt und Geschoss',
    new RegExp('data-act="prj-pruef" data-id="' + pPid + '"[^>]*>Prüfhinweise \\(' + n0 + ' offen\\)').test(h0)
    && /data-act="gs-pruef"/.test(h0) && n0 === 4);
  // Geschoss-Knopf: nur dieses Geschoss
  baum('gs-pruef', gA);
  const liste = () => $('ph-liste').innerHTML;
  ok('[T87] Popup offen, gefiltert auf das Geschoss',
    $('ph-overlay').hidden === false && /Geschoss Erdgeschoss|Geschoss /.test(liste())
    && !liste().includes(wB1 + '|') && liste().includes(wA1 + '|v9_ungehaltene_steine'));
  ok('[T87] Kürzel vorbelegt aus store.pruefKuerzel', $('ph-kuerzel').value === (store.pruefKuerzel() || ''));
  // Ohne Kürzel: abgewiesen, nichts gespeichert
  $('ph-kuerzel').value = '';
  $('ph-liste').dispatch('change', { target: { dataset: { phWahl: wA1 + '|v9_ungehaltene_steine' }, checked: true } });
  $('ph-markieren').dispatch('click');
  ok('[T87] ohne Kürzel nichts gespeichert', /Kürzel fehlt/.test($('ph-msg').textContent)
    && !store.holeElement(wA1).wandelement.pruefvermerke);
  // Einzeln markieren
  $('ph-kuerzel').value = 'FB';
  const vor = store.holeElement(wA1).wandelement;
  $('ph-markieren').dispatch('click');
  const nach = store.holeElement(wA1).wandelement;
  const erwartet = PH.setzeVermerk(undefined, { art: 'v9_ungehaltene_steine',
    fingerabdruck: PH.abdruckFuerArt(vor, 'v9_ungehaltene_steine'), kuerzel: 'FB', datum: PH.heute() });
  ok('[T87] ausgewählter Hinweis: derselbe Vermerk wie Modul 1 an der Wand',
    JSON.stringify(nach.pruefvermerke) === JSON.stringify(erwartet) && store.pruefKuerzel() === 'FB');
  ok('[T87] Zähler im Knopf aktualisiert', $('tr-baum').innerHTML.includes('Prüfhinweise (' + (n0 - 1) + ' offen)')
    && /geprüft von FB am/.test(liste()));
  // Geschossfreigabe Kimmstein: trifft beide Wände des Geschosses, nur diese Art, nicht OG
  $('ph-liste').dispatch('click', { target: { dataset: { phAct: 'frei', gs: gA, art: 'g17_ausgleichslage' } } });
  const arten = id => (store.holeElement(id).wandelement.pruefvermerke || []).map(v => v.art).sort().join();
  ok('[T87] Geschossfreigabe trifft nur die Freigabe-Art im gewählten Geschoss',
    arten(wA1) === 'g17_ausgleichslage,v9_ungehaltene_steine' && arten(wA2) === 'g17_ausgleichslage' && arten(wB1) === ''
    && offenAlle() === 1);
  // Freigabe einer Art außerhalb der Liste wird ignoriert
  befund(wA2, true);
  $('ph-liste').dispatch('click', { target: { dataset: { phAct: 'frei', gs: gA, art: 'v9_ungehaltene_steine' } } });
  ok('[T87] Art außerhalb der Liste: keine Geschossfreigabe', arten(wA2) === '');
  // Zurücknehmen fürs ganze Geschoss und einzeln
  $('ph-liste').dispatch('click', { target: { dataset: { phAct: 'zurueck', gs: gA, art: 'g17_ausgleichslage' } } });
  ok('[T87] Freigabe im Geschoss zurückgenommen', arten(wA1) === 'v9_ungehaltene_steine');
  $('ph-liste').dispatch('click', { target: { dataset: { phAct: 'auf', wand: wA1, art: 'v9_ungehaltene_steine' } } });
  ok('[T87] einzeln aufgehoben, Feld entfällt', !('pruefvermerke' in store.holeElement(wA1).wandelement));
  // Auswahl → Prüfung aufheben
  $('ph-liste').dispatch('change', { target: { dataset: { phWahl: wA2 + '|g17_ausgleichslage' }, checked: true } });
  $('ph-markieren').dispatch('click');
  $('ph-liste').dispatch('change', { target: { dataset: { phWahl: wA2 + '|g17_ausgleichslage' }, checked: true } });
  $('ph-aufheben').dispatch('click');
  ok('[T87] Ausgewählte: markieren und wieder aufheben', arten(wA2) === '');
  // Wandänderung macht wieder offen
  $('ph-liste').dispatch('change', { target: { dataset: { phWahl: wA2 + '|g17_ausgleichslage' }, checked: true } });
  $('ph-markieren').dispatch('click');
  const el2 = store.holeElement(wA2);
  store.speichere(el2.name, { ...el2.wandelement, length_mm: el2.wandelement.length_mm + 125 }, wA2);
  ok('[T87] Wandänderung ⇒ Hinweis wieder offen (im Popup)', PH.pruefhinweise(store.holeElement(wA2).wandelement).every(h => !h.vermerk)
    && !liste().includes('geprüft von'));
  $('ph-schliessen').dispatch('click');
  ok('[T87] Popup geschlossen', $('ph-overlay').hidden === true);
  // Projekt-Knopf: alle Geschosse
  baum('prj-pruef', pPid);
  ok('[T87] Projekt-Popup zeigt alle Geschosse', liste().includes(wB1 + '|g17_ausgleichslage') && liste().includes(wA1 + '|'));
  $('ph-schliessen').dispatch('click');
}

let fail=0; for(const [n,c] of checks){ console.log((c?'  ok  ':'FAIL  ')+n); if(!c)fail++; }
console.log(`\n${checks.length-fail}/${checks.length} ok`); process.exit(fail?1:0);
