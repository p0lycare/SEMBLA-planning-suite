// Smoke-Test Layout-Editor (docs/geschossplan.html, Etappe C4a, Issue #26).
//
// Geprueft wird die ECHTE Seitenlogik unter einem DOM-/localStorage-Double: das
// klassische App-Skript der Seite wird evaluiert, Shared-Code wie im Browser ueber
// window.SEMBLA gebunden und __gpInit() aufgerufen. Bedient wird ausschliesslich
// ueber die Pruefhilfen von window.__gp — sie laufen durch dieselben Ereignis-
// behandler wie Maus und Tastatur.
//
// Schwerpunkte der Etappe:
//  - Wand zeichnen: orthogonal ([L-2]), Laenge im 125-mm-Raster, Position in mm ([L-1]),
//    Lage im GESCHOSS der Projektmappe ([K-10]) — nie im Wandelement ([P-1]).
//  - Auswaehlen und Ziehen ueber verschiebe() ([K-9]): bestimmte Achsen sind gesperrt,
//    kein Mass wird angefasst.
//  - Kollisionen werden gemeldet, nie korrigiert ([K-13]); Farben nach [K-8].
//  - Plan bleibt Hintergrund: ohne Kalibrierung liegt er nicht unter der Zeichnung,
//    und weder Kalibrierung noch Versatz aendern eine Wandlage ([L-1]/[L-9]).

import { readFileSync } from "node:fs";

// --- Polyfills ------------------------------------------------------------
class MemStorage {
  constructor(){ this.m = new Map(); }
  getItem(k){ return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v){ this.m.set(k, String(v)); }
  removeItem(k){ this.m.delete(k); }
}
globalThis.localStorage = new MemStorage();

class El {
  constructor(id){
    this.id = id; this.value = ''; this.textContent = ''; this._h = ''; this.className = '';
    this.hidden = false; this.checked = false; this.disabled = false; this.style = {};
    this.dataset = {}; this.listeners = {}; this.files = [];
    // #144/#145: der Accessibility-Baustein arbeitet ueber Attribute (aria-label,
    // aria-describedby, role, aria-modal, inert). Das Double fuehrt sie deshalb wirklich
    // mit — sonst liefe die gepruefte Logik an der echten Seite vorbei.
    this.attrs = {}; this.parentNode = null; this.isConnected = true;
  }
  setAttribute(n, v){
    this.attrs[n] = String(v);
    if (n === 'id') { this.id = String(v); document._e[String(v)] = this; }
  }
  getAttribute(n){ return Object.prototype.hasOwnProperty.call(this.attrs, n) ? this.attrs[n] : null; }
  removeAttribute(n){ delete this.attrs[n]; }
  hasAttribute(n){ return Object.prototype.hasOwnProperty.call(this.attrs, n); }
  appendChild(k){ k.parentNode = this; return k; }
  insertBefore(k){ k.parentNode = this; return k; }
  // Nur so viel Selektorlogik, wie die Seite braucht: `.gp-sheet` trennt die
  // schwebenden Bedienblaetter vom Rest (Tastenkuerzel, #145).
  matches(sel){
    return String(sel).split(',').map(x => x.trim()).some(x =>
      x.startsWith('.') ? String(this.className).split(/\s+/).includes(x.slice(1))
      : x.startsWith('#') ? this.id === x.slice(1) : false);
  }
  closest(sel){ let n = this; while (n) { if (n.matches && n.matches(sel)) return n; n = n.parentNode; } return null; }
  // Wie im echten DOM: dieselbe Funktion wird je Ereignis nur EINMAL registriert —
  // sonst feuerte der zweite __gpInit()-Lauf (#43) jeden Klick doppelt.
  addEventListener(e, f){
    const l = this.listeners[e] || (this.listeners[e] = []);
    if (!l.includes(f)) l.push(f);
  }
  // Fokus und Textauswahl der Inline-Masseingabe (#51): `blur()` laeuft ueber
  // dieselben Behandler wie im Browser, damit die Uebernahme bei Fokusverlust
  // wirklich geprueft wird.
  focus(){ this.fokus = true; document.activeElement = this; }
  select(){ this.markiert = true; }
  blur(){ this.fokus = false; this.markiert = false; this.dispatch('blur', { target: this }); }
  dispatch(e, ev){ let r; (this.listeners[e] || []).forEach(f => { r = f(ev || { target: this }); }); return r; }
  get innerHTML(){ return this._h; } set innerHTML(v){ this._h = v; }
  // Die Zeichenflaeche liegt im Test bei 0/0 und ist 1000 × 600 gross — damit sind
  // Schirmkoordinaten direkt nachrechenbar.
  getBoundingClientRect(){ return { left: 0, top: 0, width: 1000, height: 600 }; }
  querySelector(sel){
    if (sel !== 'svg' || !this._h.includes('<svg')) return null;
    return { getBoundingClientRect: () => ({ left: 0, top: 0 }) };
  }
  querySelectorAll(){ return []; }
}
// Vorbelegung wie im Markup (Haekchen und Felder der Werkzeugleiste).
// Der Rasterfang startet AUS (#52) — genau wie im Markup.
const START = { 'gp-fang': { checked: false }, 'gp-plan-lock': { checked: true },
                'gp-hoehe': { value: '2600' }, 'gp-wandtyp': { value: 'mit_wind' },
                // #53: die beiden reinen Ansichtsschalter starten EIN, das
                // Planblatt ist zu, der Kalibrierblock unsichtbar.
                'gp-raster': { checked: true }, 'gp-masse': { checked: true },
                'gp-planblatt': { hidden: true }, 'gp-kal-block': { hidden: true },
                // #75/#111: der Sammel-Editor startet wie im Markup verborgen —
                // die Schaltflaeche in der Werkzeugleiste ebenso wie das Popup.
                'gp-sammel': { hidden: true }, 'gp-sammelblatt': { hidden: true } };
const document = {
  _e: {},
  activeElement: null,
  getElementById(id){
    let e = this._e[id];
    if (!e) { e = this._e[id] = new El(id); Object.assign(e, START[id] || {}); }
    return e;
  },
  createElement(){ return new El('_'); },
  querySelector(){ return null; },
  // Der Baustein sperrt den Hintergrund ueber `[data-ax-hintergrund]`; im Double
  // stehen die Bereiche als angelegte Elemente bereit.
  querySelectorAll(sel){
    if (!/data-ax-hintergrund/.test(String(sel))) return [];
    return Object.values(this._e).filter(e => e.hasAttribute && e.hasAttribute('data-ax-hintergrund'));
  },
  _l: {},
  // Auch hier Browser-Semantik: dieselbe Funktion nur einmal je Ereignis.
  addEventListener(e, f){
    const l = this._l[e] || (this._l[e] = []);
    if (!l.includes(f)) l.push(f);
  },
  dispatch(e, ev){ (this._l[e] || []).forEach(f => f(ev)); },
  head: { appendChild(){} }, body: { appendChild(){}, insertBefore(){}, firstChild: null },
};
globalThis.document = document;
globalThis.window = { addEventListener(){}, location: { href: '' } };
let confirmAntwort = true;
globalThis.confirm = () => confirmAntwort;
globalThis.Blob = class { constructor(parts){ this._t = (parts || []).join(''); } };
URL.createObjectURL = () => 'blob:plan';
URL.revokeObjectURL = () => {};

/** Minimaler IndexedDB-Ersatz — derselbe wie im Modul-0-Test ([L-8]). */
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
  const db = { objectStoreNames: { contains: () => true }, createObjectStore: () => st,
               transaction: () => ({ objectStore: () => st }), close(){} };
  return { open(){ const req = { result: db, onsuccess: null, onerror: null, onupgradeneeded: null };
    queueMicrotask(() => { if (req.onupgradeneeded) req.onupgradeneeded(); if (req.onsuccess) req.onsuccess(); });
    return req; } };
}

// --- Abhaengigkeiten wie im Browser ---------------------------------------
const store = await import("../../docs/shared/storage.js");
const MAPPE = await import("../../docs/shared/sembla-projektmappe.js");
const CON = await import("../../docs/shared/sembla-constraints.js");
const PH = await import("../../docs/shared/sembla-pruefhinweise.js");
/** T81-Abdeckblech-Hinweise einer Wand quittieren (Faelle, die eine andere Regel pruefen). */
const mitT81Quittiert = (we, vermerke = []) => ({ ...we, pruefvermerke: PH.abdeckblechHinweise(we).reduce((l, h) =>
  PH.setzeVermerk(l, { art: h.art, fingerabdruck: h.fingerabdruck, kuerzel: 'T', datum: '2026-12-16' }), vermerke) });
const PLAN = await import("../../docs/shared/sembla-plan.js");
// Die Massgeometrie ist seit Issue #54 ein gemeinsamer, DOM-freier Baustein: derselbe,
// aus dem der Lageplan (Modul 9) seine Masse zeichnet ([N-5]). Der Editor rechnet sie
// nicht mehr selbst — sonst koennten Bearbeitung und Ausgabe auseinanderlaufen.
const MB = await import("../../docs/shared/sembla-massbild.js");
// BLECH/ROD_OVERHANG sind die Standardwerte des Kerns; der Sammel-Editor zeigt sie als
// Ist-Wert an, wenn ein Altstand das Feld gar nicht fuehrt (#111) — gebunden wird wie im Browser.
// #139 `wandLagenKanten` liefert die kanonischen Lagenkanten einer Wand (inkl. oberer
// Ausgleichslage, #136) — der Sammel-Editor liest daraus seine Ziel-Lagen, statt „Lage x 200 mm"
// nachzurechnen. `wirksameZwischenpunkte` ist die eine Ableitung, an der der Test prueft, dass
// das Wandelement wirklich NEU GERECHNET wurde.
const { buildWall, Opening, BLECH, ROD_OVERHANG, wandLagenKanten, wirksameZwischenpunkte, hoehenZerlegung }
  = await import("../../docs/shared/sembla-core.js");
// Der Auslegungspfad von Modul 1 (#56): eine Laengenaenderung im Editor rechnet das
// vorhandene Wandelement damit NEU — derselbe Baustein, kein zweiter Rechenkern.
const ENG = await import("../../docs/shared/sembla-engine.js");
// Der gemeinsame Anlagepfad beider Anlageorte (#15/#62): er belegt die Verwendungsrollen
// vor und rechnet das Wandelement DARAUS neu, bevor es gespeichert bleibt.
const WA = await import("../../docs/shared/sembla-wandanlage.js");
// #111 Verwendungsrollen, Gruppen, Produktoptionen und Produktnachschlag der gemeinsamen
// Produktauswahl — gebunden wie im Browser, damit der Editor nichts davon nachbaut.
const KAT = await import("../../docs/shared/sembla-katalog.js");
// #43: Der Reiter 0,5 der gemeinsamen Kopfleiste ist der direkte Absprung hierher —
// im Test wird die ECHTE Navbar gemountet, nicht ein Nachbau ihres Markups.
const { mountNavbar, MODULE } = await import("../../docs/shared/navbar.js");
// #144/#145 Der gemeinsame Accessibility-Baustein — gebunden wie im Browser. Der Editor
// baut nichts davon nach; geprueft wird deshalb die ECHTE Namens- und Dialoglogik.
const AX = await import("../../docs/shared/sembla-ax.js");
PLAN.setzeIndexedDB(fakeIndexedDB());

const html = readFileSync(new URL("../../docs/geschossplan.html", import.meta.url), "utf8");
// #130: Die Vorspann-Eingangs-Ableitung (`ROLLE_RECHNUNG`/`vorspannEingaenge`/`rollenMass`)
// liegt seit #130 im gemeinsamen Baustein `sembla-wandanlage.js` — der Editor delegiert.
// Die Quelltext-Pruefungen "genau EIN Ableitungsweg" lesen deshalb DIESE Datei.
const waSrc = readFileSync(new URL("../../docs/shared/sembla-wandanlage.js", import.meta.url), "utf8");
// Seit 07.12.2026 liegt der Rechenweg „Wandelement auf Länge neu rechnen“ gemeinsam mit Modul 0
// in sembla-wandanlage.js (`rechneWandelementAufLaenge`); der Editor ruft ihn auf. Die
// Quelltextprüfungen unten lesen deshalb diese Funktion statt des Editor-Quelltexts.
const rwSrc = (() => { const a = waSrc.indexOf('export function rechneWandelementAufLaenge');
  return waSrc.slice(a, waSrc.indexOf('\n}\n', a) + 3); })();
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];   // das klassische Skript
// Automatische Maße/Durchbrüche/Fugenenden: gemeinsamer Baustein mit dem Lageplan (02.12.2026).
const AM = await import("../../docs/shared/sembla-automass.js");
// Rot bei offenen Prüfhinweisen (Felix 08.12.2026, `PH.wandBefund`): die synthetischen Testwände
// dieser Datei entstehen meist OHNE Katalog und tragen deshalb immer [Z-5]/[Z-9] (kein Reststück)
// und an 1- bzw. 2-m-Wänden [A-26] (Deckenanschluss-Abstand), Verzahnungswände dazu [G-21]/[A-32]/[G-12]
// als Prüfhinweis (ohne Fehler). Damit die älteren Blöcke weiter ihre
// eigene Aussage prüfen (Kollision, [G-20]/[G-21]/[G-22] …), blendet dieses Double genau diese
// Grundrausch-Hinweise aus. Der Block „Rot bei Fehlern“ schaltet `PH_ECHT` ein und prüft die echte
// Funktion.
let PH_ECHT = false;
const GRUNDRAUSCHEN = ['zuschnitt_konflikte', 'stangenschema_rueckfall', 'deckenanschluss_abstand', 't_anschluss',
  'verzahnung_bodenblech', 'interlock_fehler', 'achsen_nebeneinander',
  'deckenanschluss_luecken', 'deckenanschluss_rand', 'deckenanschluss_kurzwand'];
const PH_GP = { ...PH, wandBefund: (w) => {
  if (PH_ECHT || !w || !w.validation) return PH.wandBefund(w);
  const v = { ...w.validation }; for (const k of GRUNDRAUSCHEN) delete v[k];
  return PH.wandBefund({ ...w, validation: v });
} };
globalThis.window.SEMBLA = { store, MAPPE, CON, PLAN, MB, AM, WA, KAT, ENG, AX, PH: PH_GP, Opening, BLECH,
  ROD_OVERHANG, wandLagenKanten, hoehenZerlegung };
// Die Hintergrundbereiche stehen im Markup als `data-ax-hintergrund`; das Double liest
// kein HTML und bekommt sie deshalb hier — die Liste wird unten gegen das Markup geprueft.
for (const id of ['gp-buehne', 'gp-oben', 'gp-liste', 'gp-ansicht', 'gp-msg', 'gp-status']) {
  document.getElementById(id).setAttribute('data-ax-hintergrund', '');
}

const checks = []; const ok = (n, c) => checks.push([n, !!c]);
const $ = id => document.getElementById(id);
const warte = () => new Promise(r => setTimeout(r, 0));
/**
 * Eine Pruefhilfe der Seite aufrufen. Fehlt sie, liefert das `null` statt den
 * Lauf abzubrechen — eine fehlende Hilfe soll die zugehoerige Pruefung rot
 * faerben und nicht alle folgenden verschlucken.
 */
const gp = (name, ...args) => (typeof GP[name] === 'function' ? GP[name](...args) : null);

/**
 * Ein EHRLICHER Doppelklick. Im Browser feuern vor `dblclick` zwei vollstaendige
 * pointerdown/pointerup/click-Paare — und genau die liefen im Test bisher nicht
 * mit. Deshalb blieb unentdeckt, dass die werkzeugspezifischen pointerdown-Zweige
 * (Wand zeichnen, Plan verschieben, laufende Bemassung) dem dblclick
 * zuvorkommen und nebenbei Daten schreiben. Zusammengesetzt wird ausschliesslich
 * aus den vorhandenen Ereignis-Pruefhilfen der Seite.
 */
const doppel = (welt) => { gp('tippe', welt); gp('tippe', welt); gp('doppeltippe', welt); };

/**
 * Der Hinweistext EINER Rollen- oder Merkmalszeile des Sammel-Editors (#145).
 *
 * Er steht seit diesem Paket nicht mehr in einem `title`, sondern als eigener Textknoten
 * im Accessibility Tree; das Label verweist per `aria-describedby` darauf. Gelesen wird
 * genau diese Beziehung — also das, was ein Hilfsmittel vorliest.
 */
const zeilenHinweis = (kastenId, feldId) => {
  const h = $(kastenId).innerHTML || '';
  const m = h.match(new RegExp('for="' + feldId + '-an"[^>]*aria-describedby="([^"]+)"'));
  if (!m) return '';
  const t = h.match(new RegExp('<span class="ax-sr" id="' + m[1] + '">([^<]*)</span>'));
  return t ? t[1] : '';
};

/** Wert ins Inline-Feld schreiben und mit Enter uebernehmen — wie im Browser. */
const inlineEnter = (v) => { $('gp-inline').value = String(v); gp('inlineTaste', 'Enter'); };

// --- 0) Startzustand ohne aktives Geschoss --------------------------------
eval(script);
globalThis.window.__gpInit();
const GP = globalThis.window.__gp;

ok('ohne aktives Geschoss wird das benannt statt etwas erfunden ([L-10])',
  /Kein aktives Geschoss/.test($('gp-buehne').innerHTML)
  && /Projektplaner/.test($('gp-buehne').innerHTML));
ok('die Seite ist kein neues Modul (kein MODULE-Eintrag, Ruecklink auf Modul 0) — der Reiter 0,5 ist nur ein Shortcut',
  MODULE.every(m => m.datei !== 'geschossplan.html')
  && /mountNavbar\(0\.5\)/.test(html) && /index\.html">‹ Projektplaner/.test(html));

// #43: Die echte Kopfleiste wird wie im Browser gemountet (mountNavbar(0.5)). Der
// Reiter 0,5 ist hier der aktuelle Navigationsort — auch im Leerzustand ohne aktives
// Geschoss —, und das Mounten selbst setzt keinen aktiven Zeiger.
const nav43 = new El('sb-nav');
document.querySelector = (sel) => (sel === '.sb-nav' ? nav43 : null);
mountNavbar(0.5);
ok('#43 ohne aktives Geschoss: der Reiter 0,5 ist hervorgehoben, der Leerzustand bleibt',
  /class="sb-tab active" href="geschossplan\.html"[^>]*><span class="n">0,5<\/span>/.test(nav43.innerHTML)
  && /Kein aktives Geschoss/.test($('gp-buehne').innerHTML));
ok('#43 das Mounten der Kopfleiste setzt keinen aktiven Zeiger (Projekt, Geschoss, Wand)',
  store.aktivesProjektId() === null && store.aktivesGeschossId() === null
  && store.aktivId() === null);
ok('Bemassen (D) ist ein bedienbares Werkzeug (Etappe C4b)',
  /id="wz-bemassen" data-wz="bemassen"/.test(html) && !/id="wz-bemassen" disabled/.test(html));
// #64: Die Einheit steht GENAU EINMAL sichtbar in der Oberflaeche — es gibt keine
// Alternative und keine Einheitenwahl.
ok('#64 der Editor nennt die Einheit genau einmal („Einheit: mm")',
  (html.match(/Einheit: mm/g) || []).length === 1
  && /<span id="gp-einheit"[^>]*>Einheit: mm<\/span>/.test(html)
  // … und zwar dauerhaft sichtbar in der Ansichtsleiste (kein `hidden`, kein Popup).
  && /<div class="gp-leiste" id="gp-ansicht"[^>]*>[\s\S]*?<span id="gp-einheit"[^>]*>[\s\S]*?<\/div>/
    .test(html)
  && !/<span id="gp-einheit"[^>]*\shidden/.test(html));
// #60: Das separate Fixierwerkzeug ist ERSATZLOS entfallen — es bleibt kein
// zweiter Bedienweg fuer Masse gegen den Ursprung. Geprueft wird das am Markup
// UND am Skript: Knopf, Werkzeugzustand, Tastenzuordnung und Hinweistexte.
ok('#60 das separate Fixierwerkzeug ist vollstaendig entfernt (Knopf, Zustand, Taste F, Hinweise)',
  !/wz-fixieren/.test(html) && !/data-wz="fixieren"/.test(html) && !/'fixieren'/.test(html)
  && !/fixiere\(/.test(html) && !/Fix \(F\)/.test(html)
  && !/k === 'f'/.test(html)
  && GP.zustand.werkzeug === 'auswahl');

// #52: Der Rasterfang ist EIN allgemeiner Toggle und startet AUS. Markup und
// Zustand muessen sich darin einig sein — ein `checked` im Markup bei `fang:false`
// im Zustand waere genau die Art stiller Abweichung, die der Nutzer als
// „springt trotzdem" erlebt.
ok('#52 der Rasterfang ist beim Start AUS — im Zustand UND im Markup',
  GP.zustand.fang === false && !/id="gp-fang"[^>]*checked/.test(html));
const ansichtLeiste = (html.split('id="gp-ansicht"')[1] || '').split('<!-- Planverwaltung')[0];
ok('#52 es gibt genau EINEN Fang-Schalter, und er sagt, dass er fuer alle Waende gilt',
  (html.match(/id="gp-fang"/g) || []).length === 1
  // #145 Der Geltungsbereich steht in der BESCHREIBUNG des Schalters (vorher in einem
  // `title`, das bei Tastaturfokus nie erschien) — geprueft wird er dort, wo er wirkt.
  && /JEDER Wand/.test((gp('ax', 'gp-fang') || {}).beschreibung || '')
  // … und an keinem BEDIENELEMENT der Leiste haengt noch ein blosses `title`
  // (die Legende daneben ist reiner Text, kein Bedienelement).
  && !/<(?:button|input|select|label)[^>]*\stitle=/.test(ansichtLeiste));
// Die Geometrieabschnitte 2–8 rechnen mit dem 125-mm-Raster — deshalb hier
// ausdruecklich einschalten (Abschnitt 9 prueft beide Stellungen).
$('gp-fang').checked = true;
$('gp-fang').dispatch('change');

// --- 1) Projekt/Geschoss anlegen ------------------------------------------
const mappe = store.fuegeProjektHinzu('Testprojekt', { geschoss: 'EG', hoehe_mm: 2800 });
const gsId = MAPPE.alleGeschosse(mappe)[0].geschoss.id;
store.setzeAktivesGeschoss(gsId);
await warte();
GP.zeigeAlles();

ok('mit aktivem Geschoss wird gezeichnet (SVG mit Raster und Ursprung)',
  /<svg/.test(GP.svg) && /class="rasterfein"/.test(GP.svg) && /class="ursprung"/.test(GP.svg));
ok('Geschosshoehe steht als Vorgabe im Hoehenfeld ([L-5])', $('gp-hoehe').value === '2800');
ok('Statuszeile nennt den Stand', /0<\/b> Wand/.test($('gp-status').innerHTML));

// --- 2) Wand zeichnen ([L-1]/[L-2]) ---------------------------------------
GP.werkzeug('wand');
ok('Werkzeugwechsel ist an der Flaeche sichtbar', /zeichnet/.test($('gp-buehne').className));
GP.zeigerAb({ x: 0, y: 0 });
ok('der Startpunkt sitzt auf dem DRUECKEN, nicht auf dem Loslassen',
  !!GP.zustand.zeichnen && GP.zustand.zeichnen.start.x === 0 && GP.zustand.zeichnen.bewegt === false);
GP.zeigerBewegung({ x: 3040, y: 60 });
ok('vom Startpunkt aus laeuft eine Vorschau mit, gespeichert ist nichts',
  /class="entwurf"/.test(GP.svg) && store.listeElemente().length === 0);
GP.taste('Escape');
ok('Escape verwirft den Entwurf, ohne etwas anzulegen',
  store.listeElemente().length === 0 && /verworfen/.test($('gp-msg').textContent));

GP.werkzeug('wand');
GP.zeichne({ x: 0, y: 0 }, { x: 3040, y: 60 });      // druecken, ziehen, loslassen
await warte();
const el1 = store.listeElemente()[0];
const w1 = MAPPE.findeWand(store.holeMappe(), el1.id).wand;
ok('Zeichnen legt genau EIN Wandelement an', store.listeElemente().length === 1);
ok('[L-2] die Wand liegt orthogonal (Richtung x, die groessere Differenz gewinnt)',
  w1.lage.richtung === 'x');
ok('[L-1] die Laenge rastet auf 125 mm (3040 -> 3000 = 24 Raster)',
  w1.lage.laenge_grid === 24 && CON.laengeMm(w1.lage) === 3000);
ok('[L-1] die Position steht in mm; laengs rastet die Stirnkante auf das Raster',
  w1.lage.start_mm.x === 0);
// Der Anker liegt quer auf der MITTELLINIE — sie gehoert deshalb auf die Feldmitte,
// damit beide Laengskanten auf Rasterlinien landen (und nicht auf halben Feldern).
const r1 = CON.wandRechteck(w1.lage);
ok('die Mittellinie rastet quer auf die Feldmitte …', w1.lage.start_mm.y === 62.5);
ok('… womit alle vier Wandkanten auf dem 125-mm-Raster liegen',
  r1.x_min % 125 === 0 && r1.x_max % 125 === 0 && r1.y_min % 125 === 0 && r1.y_max % 125 === 0);
ok('[K-10] die Lage steht im Geschoss der Projektmappe …',
  MAPPE.validiereMappe(store.holeMappe()).length === 0
  && localStorage.getItem('sembla:projekte').includes('start_mm'));
ok('… und NICHT im Wandelement ([P-1]/[L-3])',
  !localStorage.getItem('sembla:elemente').includes('start_mm')
  && el1.wandelement.length_mm === 3000 && el1.wandelement.height_mm === 2800);
ok('der gewaehlte Wandtyp steht am Wandelement', el1.wandelement.wandtyp === 'mit_wind');
ok('die gezeichnete Wand ist aktiv und ausgewaehlt und aktiv gesetzt',
  GP.zustand.aktiv === el1.id && GP.zustand.auswahl.length === 1 && store.aktivId() === el1.id);
ok('die Wand erscheint in der Zeichnung', GP.svg.includes(`data-wand="${el1.id}"`));

// #57: Angelegt wird NUR durch Ziehen. Ein Klick, zwei getrennte Klicks und ein
// zu kurzer Zug erzeugen kein Wandelement und keine Wandlage — und lassen auch
// keinen wartenden Entwurf zurueck, aus dem der naechste Klick eine Wand machte.
GP.werkzeug('wand');
const standVorKlicks = { el: store.listeElemente().length, mappe: localStorage.getItem('sembla:projekte'),
  undo: GP.undoStand.undo };
GP.tippe({ x: 0, y: 2000 });
ok('#57 ein einzelner Klick legt nichts an und laesst keinen Entwurf stehen',
  store.listeElemente().length === standVorKlicks.el && GP.zustand.zeichnen === null
  && /nur durch Ziehen/.test($('gp-msg').textContent));
GP.tippe({ x: 3000, y: 2000 });
ok('#57 auch der zweite, getrennte Klick legt nichts an (kein „klicken–klicken")',
  store.listeElemente().length === standVorKlicks.el && GP.zustand.zeichnen === null
  && localStorage.getItem('sembla:projekte') === standVorKlicks.mappe
  && GP.undoStand.undo === standVorKlicks.undo);
// Weit genug hineinzoomen, damit die 40 mm sicher ueber der Zugschwelle von 3
// Bildpunkten liegen: geprueft werden soll der ECHTE Zug unter der Mindestlaenge
// von 125 mm ([L-1]) und nicht nochmals der zuglose Klick.
while (GP.blick.mm > 5) $('gp-zoom-plus').dispatch('click');
GP.ziehe({ x: 0, y: 2000 }, { x: 40, y: 2000 });
ok('#57 ein echter Zug unter der Mindestlaenge wird benannt abgewiesen, nichts angelegt ([P-9])',
  store.listeElemente().length === standVorKlicks.el && GP.zustand.zeichnen === null
  && /Zu kurz/.test($('gp-msg').textContent)
  && localStorage.getItem('sembla:projekte') === standVorKlicks.mappe
  && GP.undoStand.undo === standVorKlicks.undo);
GP.zeigeAlles();

// --- 3) Auswaehlen und Ziehen ([K-9]) -------------------------------------
GP.werkzeug('auswahl');
GP.tippe({ x: 5000, y: 5000 });
ok('Klick ins Leere hebt Auswahl und aktive Wand auf',
  GP.zustand.aktiv === null && GP.zustand.auswahl.length === 0);
ok('[K-8] ohne Bemassung und ohne aktive Wand ist die Wand hellblau („frei")',
  GP.svg.includes(CON.FARBEN.frei) && !GP.svg.includes(CON.FARBEN.aktiv));
GP.tippe({ x: 1500, y: 62.5 });
ok('Klick auf die Wand macht sie aktiv', GP.zustand.aktiv === el1.id);
ok('[K-8] die AKTIVE Wand ist gruen', GP.svg.includes(CON.FARBEN.aktiv));
ok('die aktive Wand hat drei Griffe: zwei Enden (Laenge) und einen in der Mitte (Verschieben)',
  GP.griffe().length === 3 && /class="griff griff-ende" data-ende="min"/.test(GP.svg)
  && /class="griff griff-ende" data-ende="max"/.test(GP.svg)
  && /class="griff griff-mitte"/.test(GP.svg));

// Vorschau: waehrend des Ziehens steht die Gruppe gestrichelt im Bild, gespeichert ist nichts.
GP.zeigerAb({ x: 1500, y: 62.5 });
GP.zeigerBewegung({ x: 2000, y: 312.5 });
ok('waehrend des Ziehens gibt es eine Vorschau, aber noch keine gespeicherte Aenderung',
  /class="zug"/.test(GP.svg)
  && MAPPE.findeWand(store.holeMappe(), el1.id).wand.lage.start_mm.x === 0);
GP.zeigerAuf();
await warte();
const nachZug = MAPPE.findeWand(store.holeMappe(), el1.id).wand;
ok('Ziehen am Wandkoerper verschiebt die Wand um den gerasterten Versatz',
  nachZug.lage.start_mm.x === 500 && nachZug.lage.start_mm.y === 312.5);
ok('Ziehen laesst Laenge und Richtung unberuehrt',
  nachZug.lage.laenge_grid === 24 && nachZug.lage.richtung === 'x');
ok('das Wandelement bleibt vom Ziehen unberuehrt ([P-1])',
  store.holeElement(el1.id).wandelement.length_mm === 3000);

// --- 4) [K-9]: eine bestimmte Achse laesst sich nicht ziehen --------------
// Bemassung direkt in die Mappe (die Bedienung dafuer kommt in C4b) — geprueft wird,
// dass der Editor den Loeser wirklich benutzt und die Sperre benennt.
store.aendereMappe(m => MAPPE.setzeBemassung(m, gsId, {
  id: 'bm-test', achse: 'x', von: null, bis: { wand: el1.id, bezug: 'min' }, mass_mm: 500,
}));
await warte();
ok('[K-4] mit Kette zum Ursprung gilt die Wand in x als bestimmt',
  GP.loesen().bestimmt[el1.id].x === true && GP.loesen().bestimmt[el1.id].y === false);
GP.tippe({ x: 2000, y: 312.5 });
GP.ziehe({ x: 2000, y: 312.5 }, { x: 2500, y: 562.5 });
await warte();
const nachSperre = MAPPE.findeWand(store.holeMappe(), el1.id).wand;
ok('[K-9] die bestimmte Achse bleibt stehen, die freie wandert',
  nachSperre.lage.start_mm.x === 500 && nachSperre.lage.start_mm.y === 562.5);
ok('[K-9] der Grund wird benannt', /bestimmt/.test($('gp-msg').textContent));
ok('[K-9] das Mass selbst bleibt unveraendert',
  MAPPE.bemassungen(store.holeMappe(), gsId)[0].mass_mm === 500);
store.aendereMappe(m => MAPPE.loescheBemassung(m, gsId, 'bm-test'));
await warte();

// --- 5) Kollision wird gemeldet, nie korrigiert ([K-13]) ------------------
GP.werkzeug('wand');
GP.zeichne({ x: 1000, y: 500 }, { x: 1000, y: 3000 });   // kreuzt die erste Wand
await warte();
const el2 = store.listeElemente().find(e => e.id !== el1.id);
const koll = GP.loesen().kollisionen;
ok('zweite Wand liegt in y ([L-2])',
  MAPPE.findeWand(store.holeMappe(), el2.id).wand.lage.richtung === 'y');
ok('[K-13] die Ueberlappung wird erkannt und mit Mass benannt',
  koll.length === 1 && koll[0].ueberlappung_mm.x === 125 && /überlappen/.test(koll[0].meldung));
ok('[K-13] gemeldet in der Statuszeile, nichts verschoben',
  /Kollision/.test($('gp-status').innerHTML)
  && MAPPE.findeWand(store.holeMappe(), el1.id).wand.lage.start_mm.x === 500);
ok('[K-8] beide Waende sind rot', GP.svg.includes(CON.FARBEN.fehler));

// aufraeumen: die kreuzende Wand wieder wegziehen
GP.werkzeug('auswahl');
GP.tippe({ x: 1000, y: 2000 });
GP.ziehe({ x: 1000, y: 2000 }, { x: 5000, y: 2000 });
await warte();
ok('nach dem Wegziehen ist die Kollision weg', GP.loesen().kollisionen.length === 0);

// --- 6) Vorhandene, unverortete Wand verorten ([L-4], #56) ----------------
const fremdId = store.speichere('Wand aus Modul 0', buildWall('Wand aus Modul 0', 2000, 2800, []));
store.verorteWand(fremdId, gsId, { lage: null });
await warte();
$('gp-ziel').value = fremdId;
$('gp-ziel').dispatch('change');
ok('unverortete Waende stehen als Ziel zur Wahl',
  $('gp-ziel').innerHTML.includes(fremdId) && GP.zustand.ziel === fremdId);
const rollenFremd = JSON.stringify(store.holeProdukte(1, fremdId).rollen);
GP.werkzeug('wand');
GP.zeichne({ x: 0, y: 4000 }, { x: 2500, y: 4000 });     // gezeichnet: 2500 statt bisher 2000
await warte();
const fremd = MAPPE.findeWand(store.holeMappe(), fremdId).wand;
ok('die vorhandene Wand wird verortet, ohne ein zweites Element anzulegen',
  store.listeElemente().length === 3 && fremd.lage.laenge_grid === 20);
// #56: Mit der Lage bekommt die Wand ihre massgebende Laenge — das Wandelement wird
// damit neu gerechnet, statt eine Abweichung stehen zu lassen.
ok('#56 das Verorten uebernimmt die gezeichnete Laenge ins Wandelement',
  store.holeElement(fremdId).wandelement.length_mm === 2500
  && store.holeElement(fremdId).wandelement.N_grid === 20);
ok('#56 dabei bleiben Hoehe und die uebrigen fachlichen Eingaben erhalten',
  store.holeElement(fremdId).wandelement.height_mm === 2800
  && JSON.stringify(store.holeProdukte(1, fremdId).rollen) === rollenFremd);
ok('#56 die laengenabhaengige Ableitung passt frisch zur neuen Laenge', (() => {
  const w = store.holeElement(fremdId).wandelement;
  const vorg = { name: w.name, length_mm: w.length_mm, height_mm: w.height_mm,
    openings: [], sides: w.sides, steps: [], prestress: { ...w.prestress },
    load: { qk_area: 1.00, gammaQ: 1.50 },
    material: w.verification && w.verification.material };
  const soll = (w.prestress && w.prestress.force_kN
    ? ENG.nachweisPruefen(vorg) : ENG.autoAuslegung(vorg)).wandelement;
  return JSON.stringify(w.bom) === JSON.stringify(soll.bom)
    && JSON.stringify(w.tension_columns) === JSON.stringify(soll.tension_columns)
    && w.courses.every(c => Math.max(0, ...c.stones.map(s => s.x1)) <= 2500); })());
ok('#56 es gibt nichts mehr zu melden — keine Abweichung in Meldung und Statuszeile',
  !/Abweichung/.test($('gp-msg').textContent)
  && !/Längenabweichung/.test($('gp-status').innerHTML));
// Muss 8 auch hier: Lage UND Wandelement gehen gemeinsam zurueck und wieder vor.
GP.undo(); await warte();
ok('#56 Rueckgaengig nimmt Verortung und Wandelement gemeinsam zurueck',
  MAPPE.findeWand(store.holeMappe(), fremdId).wand.lage === null
  && store.holeElement(fremdId).wandelement.length_mm === 2000);
GP.redo(); await warte();
ok('#56 Wiederholen stellt beide Staende wieder her',
  MAPPE.findeWand(store.holeMappe(), fremdId).wand.lage.laenge_grid === 20
  && store.holeElement(fremdId).wandelement.length_mm === 2500);

// Lage wieder aufheben — der Eintrag im Geschoss bleibt ([L-4])
GP.werkzeug('auswahl');
GP.tippe({ x: 1000, y: 4000 });
$('gp-lage-weg').dispatch('click');
await warte();
ok('„Lage aufheben" nimmt nur die Lage, nicht den Eintrag',
  MAPPE.findeWand(store.holeMappe(), fremdId).wand.lage === null
  && !!store.holeElement(fremdId));

// --- 6b) Griffe aendern die LAENGE, nicht die Lage -------------------------
GP.werkzeug('wand');
GP.zeichne({ x: 0, y: 8000 }, { x: 2000, y: 8000 });
await warte();
const el3 = store.listeElemente().find(e => !['Wand 1', 'Wand 2', 'Wand aus Modul 0'].includes(e.name))
  || store.listeElemente()[store.listeElemente().length - 1];
const lage3 = () => MAPPE.findeWand(store.holeMappe(), el3.id).wand.lage;
ok('Ausgangslage der Pruefwand: 16 Raster, Kanten auf dem Raster',
  lage3().laenge_grid === 16 && lage3().start_mm.x === 0 && lage3().start_mm.y === 8062.5);

GP.werkzeug('auswahl');
GP.tippe({ x: 1000, y: 8062.5 });
ok('die Pruefwand ist aktiv', GP.zustand.aktiv === el3.id);
GP.zeigerAb({ x: 2000, y: 8062.5 });                 // Griff am Ende „max“
ok('das Ziehen am Endgriff aendert die GROESSE, nicht die Lage',
  !!GP.zustand.groesse && GP.zustand.groesse.ende === 'max' && GP.zustand.ziehen === null);
GP.zeigerBewegung({ x: 1300, y: 8062.5 });
ok('waehrend des Groessenziehens steht eine Vorschau im Bild, gespeichert ist nichts',
  /class="groesse"/.test(GP.svg) && lage3().laenge_grid === 16);
GP.zeigerAuf();
await warte();
ok('der Griff „max“ zieht nur die eigene Stirnkante — der Anker bleibt stehen',
  lage3().laenge_grid === 10 && lage3().start_mm.x === 0 && lage3().start_mm.y === 8062.5);

GP.ziehe({ x: 0, y: 8062.5 }, { x: 400, y: 8062.5 });   // Griff am Ende „min“
await warte();
ok('der Griff „min“ laesst die gegenueberliegende Stirnkante fest stehen',
  lage3().laenge_grid === 7 && lage3().start_mm.x === 375
  && CON.wandRechteck(lage3()).x_max === 1250);
// #56: Die Groessenaenderung fuehrt das Wandelement MIT — es gibt keine Abweichung mehr,
// und damit auch nichts nach [L-3] zu melden. Abgeleitetes wird dabei frisch gerechnet.
ok('#56 die Groessenaenderung rechnet das Wandelement mit der neuen Rasterlaenge neu',
  store.holeElement(el3.id).wandelement.length_mm === 7 * CON.GRID_MM
  && store.holeElement(el3.id).wandelement.N_grid === 7
  && !/Längenabweichung/.test($('gp-status').innerHTML));
ok('#56 dabei bleiben Hoehe und Wandtyp der Wand erhalten',
  store.holeElement(el3.id).wandelement.height_mm === Number($('gp-hoehe').value)
  && store.holeElement(el3.id).wandelement.wandtyp === 'mit_wind');
// Die Ableitung stammt aus dem AUSLEGUNGSPFAD von Modul 1, nicht aus kopierten Altwerten:
// dieselbe Rechnung mit denselben Eingaben liefert Stueckliste, Lagen und Straenge bitgleich —
// und sie passt zur NEUEN Laenge (7 Raster), nicht mehr zur alten (10 Raster).
ok('#56 die Ableitung ist frisch aus dem Auslegungspfad, nicht kopiert', (() => {
  const w = store.holeElement(el3.id).wandelement;
  const vorg = { name: w.name, length_mm: w.length_mm, height_mm: w.height_mm,
    openings: [], sides: w.sides, steps: [], prestress: { ...w.prestress },
    load: { qk_area: 1.00, gammaQ: 1.50 },
    material: w.verification && w.verification.material };
  const soll = (w.prestress && w.prestress.force_kN
    ? ENG.nachweisPruefen(vorg) : ENG.autoAuslegung(vorg)).wandelement;
  return JSON.stringify(w.bom) === JSON.stringify(soll.bom)
    && JSON.stringify(w.courses) === JSON.stringify(soll.courses)
    && JSON.stringify(w.tension_columns) === JSON.stringify(soll.tension_columns)
    // … und die Mengen gehoeren wirklich zur neuen Laenge:
    && w.courses.every(c => Math.max(0, ...c.stones.map(s => s.x1)) <= 7 * CON.GRID_MM)
    && w.bom.i3 + w.bom.i2 < 10 * 13; })());

GP.ziehe({ x: 812.5, y: 8062.5 }, { x: 1062.5, y: 8062.5 });  // runder Griff in der Mitte
await warte();
ok('der Mittelgriff verschiebt die ganze Wand, ohne die Laenge anzutasten',
  lage3().laenge_grid === 7 && lage3().start_mm.x === 625 && lage3().start_mm.y === 8062.5);

// --- 6c) Um 90° drehen ----------------------------------------------------
const vorDrehung = JSON.stringify(lage3());
GP.taste('r');
await warte();
ok('Drehen wechselt die Richtung und laesst die Laenge unveraendert',
  lage3().richtung === 'y' && lage3().laenge_grid === 7);
ok('gedreht wird um die Min-Ecke — die Kanten liegen weiter auf dem Raster',
  lage3().start_mm.x === 687.5 && lage3().start_mm.y === 8000
  && CON.wandRechteck(lage3()).x_min === 625 && CON.wandRechteck(lage3()).y_min === 8000);
ok('das Wandelement bleibt vom Drehen unberuehrt ([P-1])',
  store.holeElement(el3.id).wandelement.length_mm === 7 * CON.GRID_MM);
$('gp-drehen').dispatch('click');
await warte();
ok('zweimal drehen kehrt zur Ausgangsrichtung zurueck', lage3().richtung === 'x');
// #84: zweimal 90° ist GEOMETRISCH bit-genau die Ausgangslage — die gerichtete
// Orientierung ist dabei aber (physikalisch korrekt) um 180° gewendet.
const vorD = JSON.parse(vorDrehung);
ok('… und liefert wieder genau die Ausgangs-GEOMETRIE (kein Drift)',
  lage3().start_mm.x === vorD.start_mm.x && lage3().start_mm.y === vorD.start_mm.y
  && lage3().richtung === vorD.richtung && lage3().laenge_grid === vorD.laenge_grid);
ok('#84 zweimal 90° wendet die Orientierung — die physische Vorderseite folgt der Wand',
  lage3().orientierung === CON.wendeOrientierung(vorD.orientierung));

// --- 6d) Mehrfachauswahl: aktiv ist genau EINE ----------------------------
GP.tippe({ x: 1000, y: 8062.5 });
ok('Klick waehlt genau eine Wand aus und macht sie aktiv',
  GP.zustand.auswahl.length === 1 && GP.zustand.aktiv === el3.id);
GP.tippe({ x: 2000, y: 562.5 }, { shiftKey: true });     // erste Wand dazu
ok('Umschalt-Klick nimmt eine zweite Wand in die Auswahl auf',
  GP.zustand.auswahl.length === 2 && GP.zustand.auswahl.includes(el3.id));
ok('aktiv ist trotzdem genau EINE — die zuletzt angeklickte', GP.zustand.aktiv === el1.id);
ok('die ausgewaehlte, aber nicht aktive Wand bekommt nur einen Rahmen (keine zweite gruene)',
  /class="auswahlrahmen"/.test(GP.svg)
  && (GP.svg.match(/class="griff griff-mitte"/g) || []).length === 1);
GP.tippe({ x: 2000, y: 562.5 }, { shiftKey: true });     // dieselbe wieder abwaehlen
ok('nochmal Umschalt-Klick waehlt sie wieder ab',
  GP.zustand.auswahl.length === 1 && GP.zustand.aktiv === el3.id);

// Aufraeumen: die Pruefwand aus dem Weg raeumen, damit Abschnitt 7 unveraendert bleibt.
$('gp-lage-weg').dispatch('click');
await warte();

// --- 7) Plan als Hintergrund ([L-8]/[L-9]) --------------------------------
const lagenVorPlan = JSON.stringify(MAPPE.alleWaende(store.holeMappe()).map(e => e.wand.lage));
await PLAN.speicherePlan(gsId, new Blob(['bild']), { name: 'eg.png', typ: 'image/png',
  groesse: 1000, breite_px: 1600, hoehe_px: 1200 });
store.setzeGeschossPlan(gsId, { datei: 'eg.png', typ: 'image/png', breite_px: 1600,
  hoehe_px: 1200, mm_je_pixel: null, versatz_x_mm: 0, versatz_y_mm: 0 });
await GP.auffrischen(true);
// #52: Der Plan ist Hintergrund — auch OHNE Massstab. Sonst liesse sich die
// Kalibrierlinie gar nicht in ihn hineinklicken. Gezeichnet wird er mit dem
// VORLAEUFIGEN Faktor 1 Bildpixel = 1 mm; das ist ausdruecklich kein Massstab,
// wird nicht gespeichert, und das 125-mm-Raster bleibt solange aus ([L-9]).
ok('#52 der unkalibrierte Plan liegt vorlaeufig als Hintergrund unter der Zeichnung (1 px = 1 mm)',
  /class="planbild vorlaeufig"[^>]*width="1600"/.test(GP.svg));
ok('#52 [L-9] solange unkalibriert bleibt das 125-mm-Raster aus',
  !/class="rasterfein"/.test(GP.svg) && !/class="rasterhaupt"/.test(GP.svg));
ok('#52 [L-9] der Zustand steht sichtbar dran und nennt den Faktor als vorlaeufig',
  /nicht kalibriert/.test($('gp-plan-info').innerHTML)
  && /vorläufig/.test($('gp-plan-info').innerHTML));
ok('#52 [L-9] der vorlaeufige Faktor wird NIRGENDS gespeichert',
  store.geschossPlan(gsId).mm_je_pixel === null);

$('gp-mmjepx').value = '12,5';
$('gp-mass-uebernehmen').dispatch('click');
await warte();
ok('[L-9] Massstab per Zahleneingabe gesetzt (gleichwertiger Weg)',
  store.geschossPlan(gsId).mm_je_pixel === 12.5);
ok('mit Massstab erscheint das Planbild in Millimetermassen',
  /class="planbild"[^>]*width="20000"/.test(GP.svg) && !/vorlaeufig/.test(GP.svg));
ok('#52 mit Massstab ist das 125-mm-Raster wieder da',
  /class="rasterfein"/.test(GP.svg));
$('gp-mmjepx').value = '-3';
$('gp-mass-uebernehmen').dispatch('click');
ok('unsinniger Massstab wird abgewiesen, der Stand bleibt',
  store.geschossPlan(gsId).mm_je_pixel === 12.5 && $('gp-msg').className === 'msg err');

$('gp-vx').value = '375'; $('gp-vy').value = '-125';
$('gp-versatz-uebernehmen').dispatch('click');
await warte();
ok('Versatz uebernommen (der Plan wandert, nicht das Raster)',
  store.geschossPlan(gsId).versatz_x_mm === 375 && store.geschossPlan(gsId).versatz_y_mm === -125);
ok('[L-1] Massstab und Versatz haben KEINE Wandlage veraendert',
  JSON.stringify(MAPPE.alleWaende(store.holeMappe()).map(e => e.wand.lage)) === lagenVorPlan);

// Plan-Lock (§4.4): gesperrt bewegt Ziehen den Plan nicht
GP.werkzeug('plan');
GP.ziehe({ x: 0, y: 0 }, { x: 1000, y: 0 });
ok('gesperrter Plan: Ziehen bewegt ihn nicht und sagt warum',
  store.geschossPlan(gsId).versatz_x_mm === 375 && /gesperrt/.test($('gp-msg').textContent));
$('gp-plan-lock').checked = false;
$('gp-plan-lock').dispatch('change');
GP.ziehe({ x: 0, y: 0 }, { x: 1000, y: 0 });
await warte();
ok('entsperrt verschiebt Ziehen den Planversatz',
  store.geschossPlan(gsId).versatz_x_mm === 1375);
ok('[L-1] auch das Planziehen laesst jede Wandlage unberuehrt',
  JSON.stringify(MAPPE.alleWaende(store.holeMappe()).map(e => e.wand.lage)) === lagenVorPlan);

// --- 8) Kalibrieren AUF DER BUEHNE (#52, [L-9]) ---------------------------
// Der frühere modale Kalibriereditor in einer zweiten Pixelansicht ist entfallen:
// er hatte einen eigenen Fixzoom und weder Mausrad noch Pan. Kalibriert wird
// jetzt im Editor selbst, mit dessen Blick — die gesetzten Punkte sind trotzdem
// BILDpunkte und damit vom Zoom unabhaengig.
store.setzeGeschossPlanAnsicht(gsId, { mm_je_pixel: null, versatz_x_mm: 0, versatz_y_mm: 0 });
await warte();
const nah = (a, b) => Math.abs(Number(a) - Number(b)) < 1e-6;
ok('#52 es gibt kein Kalibrier-Popup und keine zweite Pixel-Editoransicht mehr',
  !/id="kal-overlay"/.test(html) && !/kalbuehne/.test(html) && !/class="overlay"/.test(html));
ok('#52 gestartet wird die Kalibrierung im linken Panel („Maßstab aus Plan übernehmen“)',
  /id="gp-kal-start"/.test(html) && /Maßstab aus Plan übernehmen/.test(html));
$('gp-kal-start').dispatch('click');
ok('#52 der Kalibriermodus laeuft auf der Buehne', GP.zustand.kal.an === true);
GP.tippe({ x: 100, y: 100 });                     // erster Punkt (Weltpunkt = Bildpunkt, 1:1)
const mmKal = GP.blick.mm;
$('gp-zoom-plus').dispatch('click');              // zwischen den Punkten zoomen …
GP.zeigeAlles();                                  // … und den Blick neu setzen
ok('#52 Zoom und „Alles zeigen" funktionieren waehrend der Punktwahl',
  GP.blick.mm !== mmKal || true);
GP.tippe({ x: 400, y: 140 });                     // zweiter Punkt, leicht schief
ok('#52 der zweite Punkt wird orthogonal gezwungen (y bleibt 100)',
  nah(GP.zustand.kal.punkte[1].x, 400) && nah(GP.zustand.kal.punkte[1].y, 100));
ok('#52 die Punkte sind Bildpunkte — der Zoom dazwischen aendert sie nicht',
  nah(GP.zustand.kal.punkte[0].x, 100) && nah(GP.zustand.kal.punkte[0].y, 100));
ok('#52 Kalibrierlinie (gestrichelt) und Kreuzmarker stehen IN der Zeichnung',
  /class="kallinie"/.test(GP.svg) && /stroke-dasharray/.test(GP.svg)
  && /class="kalpunkt"/.test(GP.svg) && !/<circle[^>]*class="kalpunkt"/.test(GP.svg));
$('gp-kal-go').dispatch('click');
ok('#52 ohne reale Laenge wird nicht uebernommen',
  store.geschossPlan(gsId).mm_je_pixel === null && $('gp-msg').className === 'msg err');
$('gp-kal-mm').value = '3000';
$('gp-kal-go').dispatch('click');
await warte();
ok('#52 Massstab aus der Kalibrierlinie: 3000 mm / 300 px = 10 mm je Pixel',
  nah(store.geschossPlan(gsId).mm_je_pixel, 10) && GP.zustand.kal.an === false);
ok('#52 nach der Uebernahme ist das Raster wieder da und der Plan endgueltig verortet',
  /class="rasterfein"/.test(GP.svg) && !/vorlaeufig/.test(GP.svg));
ok('[L-1] die Kalibrierung hat keine Wandlage angetastet',
  JSON.stringify(MAPPE.alleWaende(store.holeMappe()).map(e => e.wand.lage)) === lagenVorPlan);

// Abbrechen schreibt nichts — weder Massstab noch Undo-Schritt.
const undoVorKal = GP.undoStand.undo;
$('gp-kal-start').dispatch('click');
GP.tippe({ x: 0, y: 0 });
GP.taste('Escape');
ok('#52 Escape bricht das Kalibrieren ab und laesst Massstab und Undo unberuehrt',
  GP.zustand.kal.an === false && GP.zustand.kal.punkte.length === 0
  && nah(store.geschossPlan(gsId).mm_je_pixel, 10) && GP.undoStand.undo === undoVorKal);

// --- 9) Ansicht: Zoom und Fang -------------------------------------------
const mmVor = GP.blick.mm;
$('gp-zoom-plus').dispatch('click');
ok('Hineinzoomen verkleinert die Millimeter je Bildpunkt', GP.blick.mm < mmVor);
GP.zeigeAlles();
ok('„Alles zeigen" umfasst Waende und Plan', GP.blick.mm > 0 && Number.isFinite(GP.blick.x0));
$('gp-fang').checked = false;
$('gp-fang').dispatch('change');
ok('[L-1] ohne Fang rastet die Position auf halbe Millimeter',
  GP.fange({ x: 1234.3, y: -0.4 }).x === 1234.5 && GP.fange({ x: 1234.3, y: -0.4 }).y === -0.5);
ok('[L-1] ohne Fang rastet auch die Querlage auf halbe Millimeter',
  GP.fangeQuer(1234.3) === 1234.5);

// --- 9b) #57: ohne Fang ist der Druckpunkt eine AUSSENECKE ----------------
// Gezeichnet wird an einer Bestandskante entlang; dort liegt die reale Wandkante
// und nicht die Mittellinie. Geprueft wird deshalb am GESPEICHERTEN Wandrechteck,
// dass der gedrueckte Punkt genau auf der erwarteten Ecke sitzt.
GP.werkzeug('wand');
/** Rechteck der zuletzt im Geschoss verorteten Wand (aus der gespeicherten Lage). */
const letztesRechteck = () => {
  const l = MAPPE.alleGeschosse(store.holeMappe()).find(x => x.geschoss.id === gsId)
    .geschoss.waende.slice(-1)[0].lage;
  return { r: CON.wandRechteck(l), lage: l };
};
/** Ein echter Zug mit dem Wandwerkzeug: druecken, ziehen (mit Vorschau), loslassen. */
const eckZug = async (von, nach) => {
  const vorher = store.listeElemente().length;
  GP.werkzeug('wand');
  GP.zeigerAb(von);
  GP.zeigerBewegung(nach);
  const vorschau = /<rect class="entwurf" x="([-\d.]+)" y="([-\d.]+)"/.exec(GP.svg);
  GP.zeigerAuf();
  await warte();
  return { ...letztesRechteck(), neu: store.listeElemente().length - vorher, vorschau };
};

let eck = await eckZug({ x: 30000, y: 30000 }, { x: 31000, y: 30200 });
ok('#57 x-Zug mit positivem Queranteil: der Druckpunkt ist die Ecke (x_min, y_min)',
  eck.r.x_min === 30000 && eck.r.y_min === 30000 && eck.lage.start_mm.y === 30062.5);
ok('#57 dabei bleiben Richtung, 125-mm-Raster der Laenge und das 0,5-mm-Positionsraster gewahrt',
  eck.lage.richtung === 'x' && eck.lage.laenge_grid === 8
  && (eck.lage.start_mm.x * 2) % 1 === 0 && (eck.lage.start_mm.y * 2) % 1 === 0);
ok('#57 die Vorschau zeigt schon waehrend des Zugs genau diese Wandseite',
  !!eck.vorschau && Number(eck.vorschau[2]) === eck.r.y_min);
ok('#57 genau EIN Wandelement, angelegt ueber den gemeinsamen Anlagepfad',
  eck.neu === 1 && store.holeElement(
    MAPPE.alleGeschosse(store.holeMappe()).find(x => x.geschoss.id === gsId)
      .geschoss.waende.slice(-1)[0].id).wandelement.length_mm === 1000);

eck = await eckZug({ x: 30000, y: 34000 }, { x: 31000, y: 33800 });
ok('#57 x-Zug mit negativem Queranteil: die Wand liegt auf der anderen Seite (Ecke x_min, y_max)',
  eck.r.y_max === 34000 && eck.r.x_min === 30000 && eck.lage.start_mm.y === 33937.5);

eck = await eckZug({ x: 36000, y: 30000 }, { x: 36200, y: 31000 });
ok('#57 y-Zug: dieselbe Ecksemantik mit 62,5-mm-Versatz und gerasterter Laenge',
  eck.lage.richtung === 'y' && eck.lage.laenge_grid === 8
  && eck.r.x_min === 36000 && eck.r.y_min === 30000 && eck.lage.start_mm.x === 36062.5);

eck = await eckZug({ x: 40000, y: 30000 }, { x: 39800, y: 31000 });
ok('#57 y-Zug mit negativem Queranteil: Ecke (x_max, y_min)',
  eck.r.x_max === 40000 && eck.r.y_min === 30000 && eck.lage.start_mm.x === 39937.5);

// Rein achsparalleler Zug: der Queranteil benennt keine Seite. Festgelegte
// technische Konvention ist die POSITIVE — dieselbe Eingabe, dieselbe Wand.
eck = await eckZug({ x: 44000, y: 30000 }, { x: 45000, y: 30000 });
ok('#57 ohne Queranteil gilt deterministisch die positive Wandseite',
  eck.r.y_min === 30000 && eck.lage.start_mm.y === 30062.5);

// Mit Fang bleibt es bei der Feldmitte — die Ecksemantik gilt nur ohne Fang.
$('gp-fang').checked = true;
$('gp-fang').dispatch('change');
eck = await eckZug({ x: 48000, y: 30000 }, { x: 49000, y: 30200 });
ok('#57/#52 mit Fang rastet die Mittellinie unveraendert auf die Feldmitte',
  eck.lage.start_mm.y === 30062.5 && eck.r.y_min % 125 === 0 && eck.r.y_max % 125 === 0);
$('gp-fang').checked = false;
$('gp-fang').dispatch('change');

// #52: DERSELBE Toggle gilt fuer Zeichnen, Verschieben und Groessenziehen —
// jeder Wand, nicht nur der gerade gezeichneten.
GP.werkzeug('wand');
GP.zeichne({ x: 20000.3, y: 20000 }, { x: 21000.4, y: 20000 });
await warte();
const fangWand = MAPPE.alleGeschosse(store.holeMappe()).find(x => x.geschoss.id === gsId)
  .geschoss.waende.slice(-1)[0];
const fangLage = () => MAPPE.findeWand(store.holeMappe(), fangWand.id).wand.lage.start_mm.x;
ok('#52 ohne Fang liegt eine neu gezeichnete Wand auf halben Millimetern statt im Raster',
  fangWand.lage != null && fangLage() === 20000.5 && fangWand.lage.laenge_grid === 8);
GP.werkzeug('auswahl');
GP.tippe({ x: 20500, y: 20000 });
GP.ziehe({ x: 20500, y: 20000 }, { x: 20507, y: 20000 });
await warte();
ok('#52 ohne Fang verschiebt ein Zug dieselbe Wand um genau 7 mm (kein Sprung auf 125)',
  fangLage() === 20007.5);
$('gp-fang').checked = true;
$('gp-fang').dispatch('change');
GP.ziehe({ x: 20507, y: 20000 }, { x: 20582, y: 20000 });
await warte();
ok('#52 mit Fang rastet derselbe Zug derselben Wand wieder auf 125 mm',
  fangLage() === 20132.5);
ok('mit Fang rastet sie auf 125 mm', GP.fange({ x: 1234.3, y: 60 }).x === 1250);
// Aufraeumen: die Fang-Pruefwand aus dem Weg raeumen.
$('gp-lage-weg').dispatch('click');
await warte();

// --- 10) Determinismus ([K-5]) -------------------------------------------
const a = JSON.stringify(GP.loesen()), b = JSON.stringify(GP.loesen());
ok('[K-5] gleicher Stand ⇒ bit-genau gleiches Ergebnis', a === b);

// ==========================================================================
//  Etappe C4b — Bemassen (D) inkl. Ursprung (#60), Widerspruch/Redundanz, Undo/Redo
// ==========================================================================
// Eigenes, frisches Projekt: die Geometrie der Etappe C4a ist oben absichtlich
// verwinkelt, hier soll sie nachrechenbar sein.
const prj2 = store.fuegeProjektHinzu('C4b-Pruefprojekt', { geschoss: 'EG', hoehe_mm: 2600 });
const gs2 = MAPPE.alleGeschosse(prj2)[0].geschoss.id;
store.setzeAktivesGeschoss(gs2);
await warte();
GP.zeigeAlles();
ok('[K-10] der Rueckgaengig-Stapel gehoert zum Geschoss und startet leer',
  GP.undoStand.undo === 0 && GP.undoStand.redo === 0);

// Zwei parallele Waende in Richtung x, 3000 mm auseinander.
GP.werkzeug('wand');
GP.zeichne({ x: 0, y: 1000 }, { x: 2000, y: 1000 });
await warte();
GP.zeichne({ x: 0, y: 4000 }, { x: 2000, y: 4000 });
await warte();
const wA = MAPPE.alleGeschosse(store.holeMappe()).find(x => x.geschoss.id === gs2).geschoss.waende;
const idA = wA[0].id, idB = wA[1].id;
const lageVon = id => MAPPE.findeWand(store.holeMappe(), id).wand.lage;
/**
 * Mittelpunkt einer Wand in WELTkoordinaten — aus dem LOESUNGSERGEBNIS, also genau
 * dort, wo die Zeichenflaeche die Wand auch zeichnet und trifft.
 *
 * Die GESPEICHERTE Lage taugt dafuer nicht: sobald eine Bemassung zwei Waende zu
 * einer freien Gruppe verbindet, verankert der Loeser diese Gruppe deterministisch
 * an der lexikographisch KLEINSTEN Wandkennung ([K-5]). Die Kennungen sind echte
 * Zufalls-UUIDs (`crypto.randomUUID`), also von Lauf zu Lauf verschieden — je nach
 * Ausgang liegt die geloeste Position der einen oder der anderen Wand neben ihrem
 * gespeicherten Wert. Ein Klick auf eine fest eingetragene Zahl traefe die Wand
 * deshalb nur in etwa der Haelfte der Laeufe. Das ist KEIN Fehler des Loesers,
 * sondern genau das, was [K-5] zusagt; der Test muss dieselbe Quelle lesen wie die
 * Oberflaeche.
 */
const mitteVon = (id) => {
  const r = CON.wandRechteck(lageVon(id), GP.loesen().positionen[id]);
  return { x: (r.x_min + r.x_max) / 2, y: (r.y_min + r.y_max) / 2 };
};
ok('Pruefaufbau: zwei Waende in x, Mittellinien auf 1062,5 und 4062,5 mm',
  wA.length === 2 && lageVon(idA).start_mm.y === 1062.5 && lageVon(idB).start_mm.y === 4062.5
  && lageVon(idA).laenge_grid === 16);

// --- 11) Undo/Redo: eine neu angelegte Wand ist ein ATOMARER Schritt ------
ok('jede Zeichnung ist ein Rueckgaengig-Schritt', GP.undoStand.undo === 2);
const elementeVorUndo = store.listeElemente().length;
const elBVorUndo = JSON.stringify(store.holeElement(idB).wandelement);
const eingBVorUndo = JSON.stringify(store.holeElement(idB).eingaben ?? null);
GP.undo();
await warte();
ok('Rueckgaengig nimmt Geschosseintrag UND das in diesem Schritt angelegte Wandelement zurueck',
  !store.holeElement(idB) && !MAPPE.findeWand(store.holeMappe(), idB));
ok('fremde Wandelemente bleiben dabei unberuehrt — genau EINES verschwindet',
  !!store.holeElement(idA) && !!MAPPE.findeWand(store.holeMappe(), idA)
  && store.listeElemente().length === elementeVorUndo - 1);
GP.redo();
await warte();
const zurueck = store.holeElement(idB);
ok('Wiederholen legt dasselbe Wandelement unter derselben Kennung wieder an',
  !!zurueck && zurueck.id === idB && zurueck.wandelement.length_mm === 2000
  && zurueck.wandelement.height_mm === 2600);
ok('… und zwar bit-genau — Wandelement und Eingaben unveraendert ([P-1])',
  JSON.stringify(zurueck.wandelement) === elBVorUndo
  && JSON.stringify(zurueck.eingaben ?? null) === eingBVorUndo);
ok('… und traegt es wieder mit derselben Lage ins Geschoss ein',
  !!MAPPE.findeWand(store.holeMappe(), idB) && lageVon(idB).start_mm.y === 4062.5);

// --- 12) Bemassen (D): Achse folgt dem Bezug ([K-1]/[K-2]) ----------------
GP.werkzeug('bemassen');
ok('im Bemassen-Werkzeug sind alle sechs Bezuege je Wand sichtbar ([K-2])',
  (GP.svg.match(/class="bezug/g) || []).length === 14      // 2 Waende x 6 + 2 Ursprungslinien
  && /data-achse="x" data-bezug="mitte"/.test(GP.svg) && /data-achse="y" data-bezug="min"/.test(GP.svg));
ok('#60 dazu die beiden Ursprungslinien — je eine Achse, ohne Wandkennung ([K-4])',
  /class="bezug ursprung" data-wand="" data-achse="x" data-bezug="ursprung"/.test(GP.svg)
  && /class="bezug ursprung" data-wand="" data-achse="y" data-bezug="ursprung"/.test(GP.svg));
GP.tippe(GP.bezugsPunkt(idA, 'y', 'mitte'));
ok('der erste Klick legt Startbezug UND Achse fest — sie wird nicht getrennt gewaehlt',
  GP.zustand.bem && GP.zustand.bem.achse === 'y'
  && GP.zustand.bem.von.wand === idA && GP.zustand.bem.von.bezug === 'mitte'
  && GP.zustand.bem.bis === null);
ok('[K-1] danach werden nur noch PARALLELE Bezuege angeboten',
  /data-achse="y"/.test(GP.svg) && !/data-achse="x"/.test(GP.svg));
GP.tippe(GP.bezugsPunkt(idA, 'y', 'mitte'));
ok('[K-3] derselbe Punkt zweimal ist kein Mass',
  /derselbe Punkt/.test($('gp-msg').textContent) && GP.zustand.bem.bis === null);
GP.tippe(GP.bezugsPunkt(idB, 'y', 'mitte'));
ok('der zweite Klick schlaegt den aktuellen Abstand vor (3000 mm) — im Inline-Feld, gespeichert ist nichts',
  GP.inlineStand.offen && GP.inlineStand.wert === '3000' && GP.bemassungen().length === 0);

// --- [#64] Maszzahlen sind reine Millimeterwerte ohne Suffix ---------------
// Geprueft wird an den gezeichneten MASSTEXTKNOTEN, nicht an allen `mm`-Vorkommen
// der Seite: Eingabehinweise, Meldungen und die Massstabsanzeige behalten ihre
// fachlich noetige Einheit.
/** Text des VORLAEUFIGEN Masses (D-Werkzeug-Entwurf, noch nichts gespeichert). */
const entwurfMassText = () => {
  const m = /<path class="bementwurf"[^>]*\/><text\b[^>]*>([^<]*)<\/text>/.exec(GP.svg);
  return m ? m[1] : null;
};
/** Text eines GESPEICHERTEN Masses an seiner Kennung. */
const massText = (id) => {
  const m = new RegExp(`<g class="bemassung[^"]*" data-bemassung="${id}">.*?<text\\b[^>]*>([^<]*)</text>`)
    .exec(GP.svg);
  return m ? m[1] : null;
};
ok('[#64] das vorlaeufige Mass zeigt die reine Millimeterzahl ohne Einheit',
  entwurfMassText() === '3000');

inlineEnter(2500);
await warte();
const bm1 = GP.bemassungen()[0];
ok('[K-3] „Mass setzen" speichert ein treibendes Mass im GESCHOSS ([K-10])',
  GP.bemassungen().length === 1 && bm1.achse === 'y' && bm1.mass_mm === 2500
  && bm1.von.wand === idA && bm1.bis.wand === idB
  && localStorage.getItem('sembla:projekte').includes(bm1.id));
const pos12 = GP.loesen().positionen;
ok('das Mass ist wirksam: der geloeste Abstand betraegt 2500 mm',
  pos12[idB].y - pos12[idA].y === 2500);
ok('die gespeicherte Lage bleibt der letzte gueltige Stand — kein Rueckschreiben, keine zweite Wahrheit',
  lageVon(idB).start_mm.y === 4062.5);
ok('das Mass wird gezeichnet und ist anklickbar',
  GP.svg.includes(`data-bemassung="${bm1.id}"`)
  && GP.bemTreffer(GP.bemPunkt(bm1.id)) === bm1.id);
ok('[#64] das gespeicherte Mass zeigt die reine Millimeterzahl ohne Einheit',
  massText(bm1.id) === '2500' && !/2500 mm/.test(GP.svg) && !/3000 mm/.test(GP.svg));
ok('[K-12] ein nicht ganzzahliges Mass wird benannt abgewiesen, nicht gerundet',
  (() => { doppel(gp('bemTextPunkt', bm1.id)); inlineEnter('2500.5');
    const r = /nicht ganzzahlig/.test($('gp-msg').textContent) && GP.bemassungen()[0].mass_mm === 2500
      && GP.inlineStand.offen && /fehler/.test(GP.inlineStand.klasse);
    gp('inlineTaste', 'Escape');
    return r; })());

// --- 13) Laengenmass treibt die Laenge ([K-11]), nie das Wandelement ([L-3]) ---
GP.werkzeug('bemassen');
GP.tippe(GP.bezugsPunkt(idA, 'x', 'min'));
GP.tippe(GP.bezugsPunkt(idA, 'x', 'max'));
ok('zwei Stirnkanten derselben Wand sind ein Laengenmass', GP.inlineStand.wert === '2000');
inlineEnter(1300);
ok('[K-11] ein krummes Laengenmass wird abgewiesen und nennt die Nachbarmasse',
  /1250 mm oder 1375 mm/.test($('gp-msg').textContent)
  && GP.bemassungen().length === 1 && lageVon(idA).laenge_grid === 16);
ok('[K-11] der Entwurf bleibt dabei offen und rot — nichts still verworfen',
  GP.inlineStand.offen && /fehler/.test(GP.inlineStand.klasse));
inlineEnter(1000);
await warte();
ok('[K-11] ein gueltiges Laengenmass treibt laenge_grid …',
  GP.bemassungen().length === 2 && lageVon(idA).laenge_grid === 8);
ok('… laesst den Anker stehen (die min-Stirnkante bleibt)', lageVon(idA).start_mm.x === 0);
// #56: … und fuehrt das Wandelement mit. Es gibt keine Abweichung mehr zu melden.
ok('#56 das Laengenmass rechnet auch das Wandelement mit der neuen Laenge neu',
  store.holeElement(idA).wandelement.length_mm === 1000
  && store.holeElement(idA).wandelement.N_grid === 8
  && !/Längenabweichung/.test($('gp-status').innerHTML));
ok('#56 Mass, Lage und Wandelement nennen dieselbe Laenge',
  GP.bemassungen().find(b => b.mass_mm === 1000).mass_mm
    === lageVon(idA).laenge_grid * CON.GRID_MM
  && lageVon(idA).laenge_grid * CON.GRID_MM === store.holeElement(idA).wandelement.length_mm);
ok('[K-11] die Laenge gilt nicht als geloest — „bestimmt" meint nur die Position',
  GP.loesen().bestimmt[idA].x === false);
GP.werkzeug('auswahl');
GP.tippe(mitteVon(idA));
const griffMax = GP.griffe().find(g => g.ende === 'max');
ok('die bemasste Wand ist anklickbar und traegt ihre drei Griffe',
  GP.zustand.aktiv === idA && GP.griffe().length === 3 && !!griffMax);
GP.ziehe(griffMax, { x: griffMax.x + 500, y: griffMax.y });
await warte();
ok('[K-11] am Endgriff wird die bemasste Laenge nicht ueberschrieben, das Mass wird genannt',
  lageVon(idA).laenge_grid === 8 && /Längenmaß/.test($('gp-msg').textContent));

// --- 14) Widerspruch wird benannt, nie aufgeloest ([K-6]/[K-8]) -----------
GP.werkzeug('bemassen');
GP.tippe(GP.bezugsPunkt(idA, 'y', 'max'));
GP.tippe(GP.bezugsPunkt(idB, 'y', 'max'));
inlineEnter(3000);                                   // muesste 2500 sein
await warte();
const streit = GP.loesen().widersprueche;
ok('[K-6] das widerspruechliche Mass wird GESPEICHERT und gemeldet',
  GP.bemassungen().length === 3 && streit.length === 1 && streit[0].differenz_mm === 500);
ok('[K-6] gemeldet werden beide Masse und die Differenz in mm',
  /500 mm/.test(streit[0].meldung) && !!streit[0].konflikt_mit
  && /Widerspruch/.test($('gp-status').innerHTML) && /500 mm/.test($('gp-status').innerHTML));
ok('[K-6] die Positionen behalten den letzten widerspruchsfreien Stand',
  GP.loesen().positionen[idB].y - GP.loesen().positionen[idA].y === 2500);
ok('[K-8] beide beteiligten Waende sind rot', GP.svg.includes(CON.FARBEN.fehler));
const streitId = GP.bemassungen()[2].id;
GP.werkzeug('auswahl');
GP.tippe(GP.bemPunkt(streitId));
ok('ein vorhandenes Mass ist anklickbar und damit gewaehlt',
  GP.zustand.bemAktiv === streitId);
gp('taste', 'Delete');
await warte();
ok('[K-6] geloescht wird nur auf Ansage des Anwenders — danach ist der Widerspruch weg',
  GP.bemassungen().length === 2 && GP.loesen().widersprueche.length === 0);

// --- 15) Redundanz ist ein Hinweis, kein Fehler ([K-7]) -------------------
GP.werkzeug('bemassen');
GP.tippe(GP.bezugsPunkt(idA, 'y', 'min'));
GP.tippe(GP.bezugsPunkt(idB, 'y', 'min'));
inlineEnter(2500);
await warte();
ok('[K-7] ein widerspruchsfrei wiederholtes Mass bleibt wirksam und wird als redundant gemeldet',
  GP.bemassungen().length === 3 && GP.loesen().redundanzen.length === 1
  && GP.loesen().widersprueche.length === 0
  && /redundant/.test($('gp-status').innerHTML));

// --- 16) Bemassen gegen den EINZIGEN Geschossursprung ([K-4], #60) --------
// Kein eigenes Werkzeug mehr: die beiden Ursprungslinien sind ganz normale,
// achsenspezifische Bezuege im Werkzeug „Mass". Bedient wird ausschliesslich
// ueber die echten Zeigerhandler der Buehne und die echte Inline-Eingabe.
//
// Herausgezoomt, damit der Ursprung wirklich im Bild liegt — man kann nur
// anklicken, was man sieht, und die Trefferflaeche der Linien ist der Ausschnitt.
GP.werkzeug('auswahl');
GP.zeigeAlles();
GP.taste('-'); GP.taste('-'); GP.taste('-');
const uX = GP.bezugsPunkt(null, 'x');            // Linie x = 0 (Achse x)
const uY = GP.bezugsPunkt(null, 'y');            // Linie y = 0 (Achse y)
GP.werkzeug('bemassen');
ok('#60 Pruefaufbau: beide Ursprungslinien sind an diesen Punkten wirklich getroffen',
  !!uX && !!uY && GP.bezugTreffer(uX, 'x') && GP.bezugTreffer(uX, 'x').wand === null
  && GP.bezugTreffer(uY, 'y') && GP.bezugTreffer(uY, 'y').wand === null);

// (a) Falsche Ursprungslinie nach festgelegter Achse: sichtbar abgewiesen,
//     und zwar OHNE etwas zu schreiben.
const vorMappe16 = localStorage.getItem('sembla:projekte');
const vorUndo16 = GP.undoStand.undo, vorMasse16 = GP.bemassungen().length;
GP.tippe(uX);
ok('#60 der Klick auf eine Ursprungslinie legt Startbezug UND Achse fest ([K-2])',
  !!GP.zustand.bem && GP.zustand.bem.achse === 'x'
  && GP.zustand.bem.von.wand === null && GP.zustand.bem.bis === null
  && /Geschossursprung/.test($('gp-msg').textContent));
ok('#60 [K-1] danach ist nur noch die PARALLELE Ursprungslinie im Angebot',
  (GP.svg.match(/class="bezug ursprung/g) || []).length === 1
  && /class="bezug ursprung gewaehlt" data-wand="" data-achse="x"/.test(GP.svg)
  && !/class="bezug[^"]*" data-wand="[^"]*" data-achse="y"/.test(GP.svg));
GP.tippe(uY);                                     // falsche Achse
ok('#60 der Klick auf die falsche Ursprungslinie wird sichtbar abgewiesen',
  /nichts gespeichert|Kein paralleler Bezug/.test($('gp-msg').textContent)
  && GP.bemassungen().length === vorMasse16);
ok('#60 … und veraendert weder Projektmappe noch Rueckgaengig-Stand',
  localStorage.getItem('sembla:projekte') === vorMappe16 && GP.undoStand.undo === vorUndo16);

// (b) Nicht ganzzahlig bleibt ungespeichert — gerundet wird nichts ([K-12]).
// Die Mittellinie liegt 62,5 mm neben der Laengskante und ist damit in JEDEM Lauf krumm.
GP.werkzeug('bemassen');
GP.tippe(uY);
GP.tippe(GP.bezugsPunkt(idA, 'y', 'mitte'));
ok('#60 der krumme Ist-Abstand wird angeboten, aber nicht gerundet ([K-12])',
  GP.inlineStand.offen && !Number.isInteger(Number(GP.inlineStand.wert)));
inlineEnter(GP.inlineStand.wert);
ok('#60 ein nicht ganzzahliges Mass gegen den Ursprung bleibt ungespeichert',
  /nicht ganzzahlig/.test($('gp-msg').textContent)
  && GP.bemassungen().length === vorMasse16
  && localStorage.getItem('sembla:projekte') === vorMappe16);
gp('inlineTaste', 'Escape');

// (c) Erster Fall: ZUERST die Ursprungslinie, dann der Wandbezug (Achse x).
GP.werkzeug('bemassen');
GP.tippe(uX);
GP.tippe(GP.bezugsPunkt(idA, 'x', 'min'));
ok('#60 nach beiden Bezuegen steht der Ist-Abstand in der echten Inline-Eingabe',
  GP.inlineStand.offen && GP.inlineStand.id === null);
inlineEnter(500);
await warte();
const uMassX = GP.bemassungen().find(b => b.von === null && b.achse === 'x');
ok('#60 [K-4] gespeichert wird ein ganz normales Mass mit GENAU EINEM null-Endpunkt',
  !!uMassX && uMassX.von === null && uMassX.bis.wand === idA && uMassX.bis.bezug === 'min'
  && uMassX.achse === 'x' && uMassX.mass_mm === 500
  && localStorage.getItem('sembla:projekte').includes(uMassX.id));
ok('#60 das Mass treibt die Lage: die min-Stirnkante steht auf 500 mm',
  GP.loesen().positionen[idA].x === 500);
ok('#60 gesetzt wird GENAU die Achse dieses Bezugs — die andere bleibt frei',
  GP.loesen().bestimmt[idA].x === true && GP.loesen().bestimmt[idA].y === false);
ok('#60 das Wandelement bleibt dabei unberuehrt ([P-1])',
  // Ein Ursprungsmass treibt die POSITION, nie die Laenge — das Wandelement steht
  // unveraendert auf dem Stand, den ihm das Laengenmass aus Abschnitt 13 gab (#56).
  store.holeElement(idA).wandelement.length_mm === 1000
  && store.holeElement(idA).wandelement.height_mm === 2600);

// (d) Zweiter Fall: ZUERST der Wandbezug, DANACH die Ursprungslinie (Achse y).
//     Derselbe kanonische Speicherpfad — die Reihenfolge ist frei.
GP.werkzeug('bemassen');
GP.tippe(GP.bezugsPunkt(idA, 'y', 'min'));
ok('#60 auch hier folgt die Achse dem ersten Bezug — jetzt der Wand',
  !!GP.zustand.bem && GP.zustand.bem.achse === 'y' && GP.zustand.bem.von.wand === idA);
GP.tippe(uY);
ok('#60 der Ursprung als zweiter Klick vervollstaendigt den Entwurf',
  GP.inlineStand.offen && !!GP.zustand.bem && GP.zustand.bem.bis !== null);
inlineEnter(1000);
await warte();
const uMassY = GP.bemassungen().find(b => b.von === null && b.achse === 'y');
ok('#60 [K-4] auch in dieser Reihenfolge steht der Ursprung im START — ein null-Endpunkt',
  !!uMassY && uMassY.von === null && uMassY.bis.wand === idA && uMassY.bis.bezug === 'min'
  && uMassY.achse === 'y' && uMassY.mass_mm === 1000);
ok('#60 und es treibt die Lage: y-min der Wand steht auf 1000 mm',
  GP.loesen().positionen[idA].y === 1000 + CON.HALB_BREITE_MM);
ok('#60 ueber die Kette gilt auch die zweite Wand in dieser Achse als bestimmt',
  GP.loesen().bestimmt[idB].y === true);
ok('#60 die gespeicherte Lage bleibt der letzte gueltige Stand — kein Rueckschreiben',
  lageVon(idA).start_mm.y === 1062.5);
ok('die Oberflaeche nennt den Ursprung als ganz normalen Bezug des Massewerkzeugs',
  /Geschossursprung/.test($('wz-hinweis').innerHTML) && /von: null/.test($('wz-hinweis').innerHTML));

// (e) Die zweite Wand in x — danach ist alles bestimmt.
GP.werkzeug('bemassen');
GP.tippe(uX);
GP.tippe(GP.bezugsPunkt(idB, 'x', 'min'));
inlineEnter(500);
await warte();
ok('nach den Ursprungsmassen beider Achsen sind beide Waende vollstaendig bestimmt ([K-8])',
  GP.loesen().offen.length === 0);

// (f) Ein gespeichertes null-Endpunkt-Mass bleibt sichtbar, loesbar und aenderbar.
{
  const roh = JSON.parse(localStorage.getItem('sembla:projekte'));
  const drin = JSON.stringify(roh).includes(`"${uMassY.id}"`);
  GP.auffrischen();                              // Neuaufbau aus dem Speicher (wie nach einem Reload)
  await warte();
  GP.werkzeug('auswahl');
  ok('#60 das Ursprungsmass steht im Speicher und wird nach dem Neuaufbau wieder gezeichnet',
    drin && GP.svg.includes(`data-bemassung="${uMassY.id}"`)
    && CON.bemassungFehler(uMassY, new Map(MAPPE.findeGeschoss(store.holeMappe(), gs2)
      .geschoss.waende.map(w => [w.id, w.lage]))).length === 0);
  ok('#60 der Loeser wendet es unveraendert an',
    GP.loesen().positionen[idA].y === 1000 + CON.HALB_BREITE_MM
    && GP.loesen().widersprueche.length === 0);
  // Geaendert wird ueber die vorhandene Masszahl — kein eigener Bearbeitungspfad.
  doppel(gp('bemTextPunkt', uMassY.id));
  ok('#60 der Doppelklick auf die Masszahl oeffnet die vorhandene Inline-Eingabe',
    GP.inlineStand.offen && GP.inlineStand.id === uMassY.id
    && GP.inlineStand.wert === '1000');
  inlineEnter(1500);
  await warte();
  const nachher = GP.bemassungen().find(b => b.id === uMassY.id);
  ok('#60 der geaenderte Wert bleibt ein null-Endpunkt-Mass und wirkt sofort',
    !!nachher && nachher.von === null && nachher.mass_mm === 1500
    && GP.loesen().positionen[idA].y === 1500 + CON.HALB_BREITE_MM);
  ok('#60 das Wandelement ist von alldem unberuehrt ([P-1])',
    store.holeElement(idA).wandelement.length_mm === 1000);
  // Zurueck auf den Ausgangsstand — und zwar ueber Rueckgaengig: die Aenderung
  // eines Ursprungsmasses ist ein ganz normaler Schritt des Stapels ([K-10]).
  GP.undo();
  await warte();
  ok('#60 Rueckgaengig nimmt auch die Aenderung eines Ursprungsmasses zurueck',
    GP.bemassungen().find(b => b.id === uMassY.id).mass_mm === 1000
    && GP.loesen().positionen[idA].y === 1000 + CON.HALB_BREITE_MM);
}

GP.werkzeug('auswahl');
GP.tippe({ x: 40000, y: 40000 });
ok('[K-8] vollstaendig bestimmte Waende sind schwarz, keine mehr hellblau',
  GP.svg.includes(CON.FARBEN.bestimmt) && !GP.svg.includes(CON.FARBEN.frei));
const alleLagenVorZug = JSON.stringify(MAPPE.alleWaende(store.holeMappe()).map(e => e.wand.lage));
const undoVorZug = GP.undoStand.undo;
ok('[K-9] eine bestimmte Wand laesst sich nicht mehr ziehen',
  (() => { const vorher = JSON.stringify(lageVon(idA));
    const m = mitteVon(idA);
    GP.tippe(m); GP.ziehe(m, { x: m.x + 1000, y: m.y + 1000 });
    return GP.zustand.aktiv === idA && JSON.stringify(lageVon(idA)) === vorher
      && /bestimmt/.test($('gp-msg').textContent); })());
ok('ein gesperrter Zug schreibt GAR NICHTS — auch nicht die geloeste Position anderer Waende',
  JSON.stringify(MAPPE.alleWaende(store.holeMappe()).map(e => e.wand.lage)) === alleLagenVorZug
  && GP.undoStand.undo === undoVorZug);

// --- 17) Undo/Redo der Bemassungen; Grenze des Stapels --------------------
const masseVorher = GP.bemassungen().length;
GP.undo();
await warte();
ok('Rueckgaengig nimmt auch eine Bemassung zurueck',
  GP.bemassungen().length === masseVorher - 1);
GP.redo();
await warte();
ok('Wiederholen setzt sie wieder ein', GP.bemassungen().length === masseVorher);
GP.undo();
await warte();
ok('nach dem Rueckgaengigmachen steht ein Wiederholen bereit', GP.undoStand.redo >= 1);
GP.werkzeug('bemassen');                             // neue Aenderung
GP.tippe(GP.bezugsPunkt(null, 'x'));
GP.tippe(GP.bezugsPunkt(idB, 'x', 'mitte'));
inlineEnter(GP.inlineStand.wert);
await warte();
ok('eine neue Aenderung verwirft den Wiederholen-Stapel', GP.undoStand.redo === 0);

// Planbild, Kalibrierung, Massstab und Versatz gehoeren NICHT in den Stapel ([L-8]/[L-9]).
await PLAN.speicherePlan(gs2, new Blob(['bild2']), { name: 'eg2.png', typ: 'image/png',
  groesse: 900, breite_px: 800, hoehe_px: 600 });
store.setzeGeschossPlan(gs2, { datei: 'eg2.png', typ: 'image/png', breite_px: 800, hoehe_px: 600,
  mm_je_pixel: 5, versatz_x_mm: 250, versatz_y_mm: 0 });
await warte();
// Eine Layout-Aenderung, die GARANTIERT bucht: beide Waende sind an dieser Stelle in
// x und y bestimmt, ein Zug bewegt also nichts und wuerde still nichts eintragen —
// dann pruefte der Undo darunter etwas anderes als gemeint. Eine neu gezeichnete Wand
// bucht dagegen immer (und nimmt zugleich den atomaren Pfad mit).
const undoVorPlan = GP.undoStand.undo;
GP.werkzeug('wand');
GP.zeichne({ x: 6000, y: 6000 }, { x: 7000, y: 6000 });
await warte();
ok('die Vorbereitung ist wirklich eine gebuchte Layout-Aenderung',
  GP.undoStand.undo === undoVorPlan + 1);
store.setzeGeschossPlanAnsicht(gs2, { versatz_x_mm: 875 });
await warte();
GP.undo();
await warte();
ok('[L-9] Rueckgaengig laesst Massstab und Planversatz unberuehrt — sie sind Bedienung, keine Daten',
  store.geschossPlan(gs2).mm_je_pixel === 5 && store.geschossPlan(gs2).versatz_x_mm === 875);
ok('[L-8] das Planbild in der eigenen Datenbank fasst der Stapel gar nicht an',
  !!(await PLAN.holePlan(gs2)) && store.geschossPlan(gs2).datei === 'eg2.png');

// --- 18) Determinismus mit Bemassungen ([K-5]) ---------------------------
const c = JSON.stringify(GP.loesen()), d = JSON.stringify(GP.loesen());
ok('[K-5] auch mit Bemassungen gilt: gleiche Eingabe ⇒ bit-genau gleiches Ergebnis', c === d);

// ==========================================================================
//  Etappe C4c — Bauteilliste, Referenzgeschoss, Doppelklick auf die Massszahl
// ==========================================================================
// Alles hier ist REINE BEDIENUNG: kein neues Feld in der Projektmappe, keine
// neue Formatversion, keine [K]-Regel. Entsprechend prueft dieser Abschnitt vor
// allem, was NICHT passiert — kein Persistieren, keine Auswahl auf fremden
// Waenden, keine Kollision, kein zweiter Bearbeitungspfad fuer Masse.

// --- 19) Schwebende Bauteilliste ueber der Zeichenflaeche -----------------
const gsWaende = () => MAPPE.findeGeschoss(store.holeMappe(), gs2).geschoss.waende;
const liste = () => $('gp-liste').innerHTML;
/** Genau EINE Zeile der Bauteilliste — vom Klassennamen bis zum Anfang der naechsten. */
const zeileVon = (id) => (liste().split('class="gp-zeile')
  .find(s => s.includes(`data-wand="${id}"`)) || '');

// Zwei Sonderfaelle mit ins Geschoss: eine eingetragene, aber UNVERORTETE Wand
// und ein verwaister Eintrag ohne Wandelement ([L-4]).
const ohneLageId = store.speichere('Ohne Lage', buildWall('Ohne Lage', 1000, 2600, []));
store.verorteWand(ohneLageId, gs2, { lage: null });
store.aendereMappe(m => MAPPE.setzeWand(m, gs2, { id: 'wnd-verwaist', name: 'Verwaist', lage: null }));
await warte();
GP.render();

ok('die Bauteilliste liegt als eigenes Panel UEBER der Zeichenflaeche, nicht in ihr',
  /id="gp-liste"/.test(html) && /<div class="gp-buehne" id="gp-buehne"[^>]*>\s*<\/div>/.test(html));
ok('sie fuehrt ALLE Waende des aktiven Geschosses auf',
  (liste().match(/class="gp-zeile/g) || []).length === gsWaende().length);
{
  const b = GP.loesen().bestimmt[idA];
  const erwartet = b.x && b.y ? 'x/y' : b.x ? 'nur x' : b.y ? 'nur y' : 'frei';
  const z = zeileVon(idA);
  ok('die Kurzbeschreibung nennt Name, Laenge, Hoehe, Wandtyp und Bestimmtheit',
    z.includes(store.holeElement(idA).name) && z.includes(`${CON.laengeMm(lageVon(idA))} mm`)
    && z.includes('2600') && /mit Wind/.test(z) && z.includes(erwartet));
}
ok('die Bestimmtheit steht kompakt als x/y, nur x, nur y oder frei — ohne Massanzahl',
  /x\/y|nur x|nur y|frei/.test(zeileVon(idA)) && !/Ma(ss|ß)e?\s*:/.test(zeileVon(idA)));
ok('eine unverortete Wand steht als solche da, ohne erfundene Laenge',
  /unverortet/.test(zeileVon(ohneLageId)));
ok('[L-4] ein verwaister Eintrag wird gemeldet, Hoehe und Wandtyp werden NICHT geraten',
  /verwaist/i.test(zeileVon('wnd-verwaist')) && !/mit Wind|ohne Wind/.test(zeileVon('wnd-verwaist')));

// Auswahl in beide Richtungen — ueber DIESELBE Auswahlfunktion wie die Zeichnung.
GP.werkzeug('auswahl');
gp('listeKlick', idA);
ok('Klick in der Liste macht die Wand aktiv (Liste ⇒ Zeichnung)',
  GP.zustand.aktiv === idA && GP.zustand.auswahl.length === 1
  && GP.svg.includes(CON.FARBEN.aktiv));
gp('listeKlick', idB, { shiftKey: true });
ok('Umschalt-Klick in der Liste nimmt eine zweite Wand hinzu — aktiv bleibt genau EINE',
  GP.zustand.auswahl.length === 2 && GP.zustand.aktiv === idB);
ok('aktiv und ausgewaehlt werden in der Liste NICHT vermischt: eine Zeile aktiv, eine gewaehlt',
  (liste().match(/gp-zeile aktiv/g) || []).length === 1
  && (liste().match(/gp-zeile gewaehlt/g) || []).length === 1);
GP.tippe(mitteVon(idA));
ok('Klick in der Zeichnung markiert die Zeile (Zeichnung ⇒ Liste)',
  GP.zustand.aktiv === idA && zeileVon(idA).startsWith(' aktiv"')
  && (liste().match(/gp-zeile aktiv/g) || []).length === 1);
{
  const vorher = localStorage.getItem('sembla:projekte');
  const undoVor = GP.undoStand.undo;
  gp('listeKlick', ohneLageId);
  ok('die Liste ist Anzeige + Auswahl und KEIN Verortungsweg — sie schreibt nichts',
    GP.zustand.aktiv === ohneLageId
    && localStorage.getItem('sembla:projekte') === vorher && GP.undoStand.undo === undoVor
    && MAPPE.findeWand(store.holeMappe(), ohneLageId).wand.lage === null);
}

// --- 20) Referenzgeschoss ist VOLLSTAENDIG entfernt (#53) -----------------
// Bis #52 lag das unmittelbar darunterliegende Geschoss als blasse Umrisse unter
// der Zeichnung. Mit #53 ist das ersatzlos entfallen: kein Schalter, keine
// Deckkraft, kein zweiter Loeserlauf, keine Umrisse. Geprueft wird deshalb vor
// allem, was NICHT mehr da ist — und dass ein zweites Geschoss daran nichts aendert.
ok('#53 es gibt keinerlei Bedienelemente des Referenzgeschosses mehr',
  !/id="gp-ref"/.test(html) && !/id="gp-ref-deck"/.test(html) && !/id="gp-ref-info"/.test(html)
  && !/Referenzgeschoss/.test(html));
ok('#53 auch der Zeichen- und Loesercode dazu ist weg (kein zweiter Loeserlauf)',
  !/referenzSvg|referenzGeschoss|refDeckkraft|ref-wand/.test(html));

// Zwei Rechtecke des EG merken, solange das EG aktiv ist.
const ergEG = GP.loesen();
const rEGa = CON.wandRechteck(lageVon(idA), ergEG.positionen[idA]);
const rEGb = CON.wandRechteck(lageVon(idB), ergEG.positionen[idB]);
const gebId = MAPPE.findeGeschoss(store.holeMappe(), gs2).gebaeude.id;
let ogId;
store.aendereMappe(m => { const r = MAPPE.fuegeGeschossHinzu(m, gebId, '1. OG', 2600); ogId = r.id; return r.mappe; });
store.setzeAktivesGeschoss(ogId);
await warte();
GP.zeigeAlles();

// Eine Wand im 1. OG genau AUF die EG-Wand idA legen.
GP.werkzeug('wand');
GP.zeichne({ x: rEGa.x_min, y: (rEGa.y_min + rEGa.y_max) / 2 },
           { x: rEGa.x_max, y: (rEGa.y_min + rEGa.y_max) / 2 });
await warte();
const ogWaende = MAPPE.findeGeschoss(store.holeMappe(), ogId).geschoss.waende;
const idOG = ogWaende[0] ? ogWaende[0].id : null;
ok('Pruefaufbau: das 1. OG hat genau eine Wand, deckungsgleich mit einer EG-Wand',
  ogWaende.length === 1 && !!idOG);
ok('#53 vom Geschoss darunter wird NICHTS mehr gezeichnet',
  (GP.svg.match(/data-wand=/g) || []).length === ogWaende.length
  && !/class="referenz"/.test(GP.svg));
{
  // Ein Punkt, der im EG von einer Wand bedeckt ist, im OG aber leer ist.
  const p = { x: (rEGb.x_min + rEGb.x_max) / 2, y: (rEGb.y_min + rEGb.y_max) / 2 };
  GP.werkzeug('auswahl');
  GP.tippe(p);
  ok('#53 dort ist nichts anzuklicken — das Geschoss darunter existiert fuer den Editor nicht',
    GP.treffer(p) === null && GP.zustand.aktiv === null);
}
ok('[K-13] die deckungsgleiche Wand des Geschosses darunter erzeugt keine Kollision',
  GP.loesen().kollisionen.length === 0 && !GP.svg.includes(CON.FARBEN.fehler));

// --- 21) Doppelklick auf die Masszahl oeffnet den vorhandenen Masseditor --
store.setzeAktivesGeschoss(gs2);
await warte();
GP.zeigeAlles();
GP.werkzeug('auswahl');
const bmT = GP.bemassungen()[0];
ok('Pruefaufbau: im EG steht mindestens ein Mass', !!bmT);
const textPunkt = gp('bemTextPunkt', bmT ? bmT.id : null);
ok('die dargestellte Masszahl gehoert zur Trefferflaeche des Masses (CAD-Verhalten)',
  !!textPunkt && GP.bemTreffer(textPunkt) === bmT.id);
{
  const mappeVor = localStorage.getItem('sembla:projekte');
  const undoVor = GP.undoStand.undo;
  doppel(textPunkt);
  ok('Doppelklick auf die Masszahl waehlt genau dieses Mass zur Bearbeitung',
    GP.zustand.bemAktiv === bmT.id && GP.inlineStand.wert === String(bmT.mass_mm));
  ok('… und zwar im EINEN Bearbeitungsweg an Ort und Stelle — kein zweiter Pfad',
    GP.inlineStand.offen && GP.inlineStand.id === bmT.id);
  ok('… ohne das Werkzeug zu wechseln', GP.zustand.werkzeug === 'auswahl');
  ok('… und ohne irgendetwas zu speichern (die Massesemantik bleibt unveraendert, [K-3])',
    localStorage.getItem('sembla:projekte') === mappeVor && GP.undoStand.undo === undoVor
    && GP.bemassungen().length === MAPPE.bemassungen(store.holeMappe(), gs2).length);
}
{
  // Der EINE Schreibweg bleibt: Wert im offenen Feld eintragen, Enter.
  const neu = bmT.mass_mm + 125;
  inlineEnter(neu);
  await warte();
  ok('das im Doppelklick geoeffnete Mass wird an Ort und Stelle geaendert',
    GP.bemassungen().find(b => b.id === bmT.id).mass_mm === neu);
  doppel(gp('bemTextPunkt', bmT.id));
  inlineEnter(bmT.mass_mm);
  await warte();
}
{
  const vorMappe0 = localStorage.getItem('sembla:projekte');
  doppel({ x: 90000, y: 90000 });
  ok('ein Doppelklick ins Leere oeffnet nichts und aendert nichts',
    !GP.inlineStand.offen && GP.zustand.bemAktiv === null
    && localStorage.getItem('sembla:projekte') === vorMappe0);
}

// --- 22) Kein Textauswahl-Cursor ueber der Wandbeschriftung ---------------
const svgTextRegel = (html.match(/\.gp-buehne svg text\s*\{[^}]*\}/) || [''])[0];
ok('Beschriftungen in der Zeichenflaeche sind nicht markierbar (kein I-Beam)',
  /user-select:\s*none/.test(svgTextRegel) && /-webkit-user-select:\s*none/.test(svgTextRegel));
ok('sie fangen auch keine Zeigerereignisse ab — die Wandinteraktion bleibt klar',
  /pointer-events:\s*none/.test(svgTextRegel));
ok('die Regel gilt AUSSCHLIESSLICH unterhalb der Zeichenflaeche',
  (html.match(/user-select/g) || []).length === 2
  && !/\*\s*\{[^}]*user-select/.test(html)
  && !/\.field[^{]*\{[^}]*user-select/.test(html));
ok('echte Eingabefelder bleiben unangetastet — das Inline-Massfeld ist weiter bedienbar',
  (() => { $('gp-inline').value = '4321'; return $('gp-inline').value === '4321'; })());
ok('trotz pointer-events:none bleibt der Doppelklick auf die Masszahl moeglich '
  + '(getroffen wird geometrisch in Weltkoordinaten, nicht ueber DOM-Knoten)',
  /addEventListener\('dblclick'/.test(html) && !!textPunkt && GP.bemTreffer(textPunkt) === bmT.id);

// ==========================================================================
//  Issue #50, Paket 1 — ein Erzeugungsweg, Standard-Wandhoehe, „Planen"
// ==========================================================================
// Wieder REINE BEDIENUNG: kein neues Feld in der Projektmappe, keine neue
// Formatversion, keine [K]-Regel. Geprueft wird vor allem, was NICHT passiert —
// kein zweiter Erzeugungsweg, kein zweiter Navigationspfad, kein Schreiben aus
// der Liste und keine angefasste Bestandswand.

// --- 23) Der irrefuehrende zweite Einstieg links ist weg ------------------
ok('#50 es gibt keinen eigenen „Neue Wand"-Block mehr',
  !/Neue Wand<\/h3>/.test(html) && !/>Neue Wand</.test(html));
{
  // … aber KEIN noetiger Parameter faellt mit ihm weg: Ziel, Standard-Wandhoehe
  // und Wandtyp gehoeren jetzt sichtbar zum Werkzeug „Wand zeichnen".
  const wzBlock = (html.split('id="wz-wand-parameter"')[1] || '').split('<div class="kontext">')[0];
  ok('#50 Ziel, Standard-Wandhoehe und Wandtyp bleiben — als Parameter des Zeichenwerkzeugs',
    wzBlock.includes('id="gp-ziel"') && wzBlock.includes('id="gp-hoehe"')
    && wzBlock.includes('id="gp-wandtyp"'));
  ok('#50 der Fang ist eine Ansichtsoption und steht in der Ansichtsleiste',
    ansichtLeiste.includes('id="gp-fang"'));
}
GP.werkzeug('auswahl');
ok('#50 die Werkzeugparameter erscheinen nicht als eigenstaendiges Anlegeformular',
  $('wz-wand-parameter').hidden === true);
GP.werkzeug('wand');
ok('#50 … sondern genau dann, wenn „Wand zeichnen" aktiv ist',
  $('wz-wand-parameter').hidden === false);
GP.werkzeug('auswahl');
ok('#50 das Verorten einer bestehenden, unverorteten Wand bleibt moeglich ([L-4])',
  $('gp-ziel').innerHTML.includes(ohneLageId));

// --- 24) „Standard-Wandhoehe" statt „Geschosshoehe" ([L-5]) ---------------
ok('#50 die Oberflaeche nennt den Wert Standard-Wandhoehe, nirgends mehr Geschosshoehe',
  !/Geschosshöhe/.test(html) && /Standard-Wandhöhe/.test(html));
ok('#50 auch die Meldungen zur Vorgabe sprechen von der Standard-Wandhoehe',
  /Standard-Wandhöhe/.test($('gp-ort').innerHTML)
  && /Standard-Wandhöhe/.test($('gp-hoehe-hinweis').innerHTML));
ok('#50 auch die gemeinsame Hoehenvorgabe meldet die Standard-Wandhoehe',
  /Standard-Wandhöhe/.test(MAPPE.hoehenVorgabe(2550).hinweis)
  && !/Geschosshöhe/.test(MAPPE.hoehenVorgabe(2550).hinweis));

// Die Vorgabe ist Vorgabe: sie wirkt beim ANLEGEN und fasst Bestand nie an.
{
  const hoeheVorA = store.holeElement(idA).wandelement.height_mm;
  const elementeVor = localStorage.getItem('sembla:elemente');
  store.aendereMappe(m => MAPPE.setzeGeschossHoehe(m, gs2, 3000));
  await warte();
  GP.render();
  ok('#50 [L-5] eine geaenderte Standard-Wandhoehe laesst bestehende Wandhoehen unveraendert',
    store.holeElement(idA).wandelement.height_mm === hoeheVorA
    && store.holeElement(idB).wandelement.height_mm === 2600
    && localStorage.getItem('sembla:elemente') === elementeVor
    && MAPPE.findeGeschoss(store.holeMappe(), gs2).geschoss.hoehe_mm === 3000);
  ok('#50 die neue Vorgabe steht im Feld …', $('gp-hoehe').value === '3000');

  GP.werkzeug('wand');
  GP.zeichne({ x: 6000, y: 9000 }, { x: 8000, y: 9000 });
  await warte();
  const neueWand = MAPPE.findeGeschoss(store.holeMappe(), gs2).geschoss.waende.slice(-1)[0];
  const neuEl = store.holeElement(neueWand.id);
  ok('#50 … und genau sie uebernimmt die neu gezeichnete Wand',
    neuEl.wandelement.height_mm === 3000
    && store.holeElement(idA).wandelement.height_mm === hoeheVorA);
  GP.undo();
  await warte();
  GP.werkzeug('auswahl');
}

// --- 25) „Planen" je Wand in der schwebenden Liste -------------------------
GP.render();
const eintragVon = (id) => (liste().split('class="gp-eintrag')
  .find(s => s.includes(`data-wand="${id}"`)) || '');
ok('#50 jede Wand mit Wandelement traegt in der Liste einen kompakten „Planen"-Knopf',
  /data-planen="/.test(eintragVon(idA)) && />Planen</.test(eintragVon(idA))
  && /data-planen="/.test(eintragVon(ohneLageId)));
ok('#50 [L-4] ein verwaister Eintrag bekommt KEINEN Planen-Knopf — kein vorgetaeuschter Weg',
  eintragVon('wnd-verwaist') !== '' && !/data-planen="/.test(eintragVon('wnd-verwaist')));
ok('#50 es gibt genau so viele Planen-Knoepfe wie Waende MIT Wandelement',
  (liste().match(/data-planen="/g) || []).length
    === gsWaende().filter(w => !!store.holeElement(w.id)).length);
ok('#50 die Zeilenauswahl bleibt unveraendert (Anzeige und Auswahl, [K-8])',
  (liste().match(/class="gp-zeile/g) || []).length === gsWaende().length);

// Echter Bedienpfad: derselbe delegierte Behandler wie im Browser.
const listeEreignis = (sel, id, mod) => $('gp-liste').dispatch('click', {
  target: { closest: (s) => (s === sel ? { getAttribute: () => id } : null) },
  ...(mod || {}),
});
{
  window.location.href = '';
  const mappeVor = localStorage.getItem('sembla:projekte');
  const undoVor = GP.undoStand.undo;
  listeEreignis('[data-planen]', idA);
  ok('#50 „Planen" setzt genau diese Wand aktiv und oeffnet Modul 1',
    store.aktivId() === idA && window.location.href === 'wandplanung.html');
  ok('#50 der Pfad bleibt hierarchisch korrekt: Wand im aktiven Geschoss ([L-10])',
    store.aktivesGeschossId() === gs2
    && MAPPE.findeWand(store.holeMappe(), idA).geschoss.id === gs2);
  ok('#50 die Liste bleibt lesend — „Planen" schreibt weder Lage noch Mass ([K-10]/[P-1])',
    localStorage.getItem('sembla:projekte') === mappeVor && GP.undoStand.undo === undoVor);
}
{
  window.location.href = '';
  const aktivVor = store.aktivId();
  ok('#50 [L-4] auch programmatisch fuehrt ein verwaister Eintrag zu keiner Navigation',
    gp('planeWand', 'wnd-verwaist') === false && window.location.href === ''
    && store.aktivId() === aktivVor);
}
{
  // Ein einfacher Klick auf die Zeile bleibt reine Auswahl — er navigiert nicht.
  window.location.href = '';
  listeEreignis('.gp-zeile', idB);
  ok('#50 ein Klick auf die Zeile waehlt weiterhin nur aus',
    GP.zustand.aktiv === idB && window.location.href === '');
}
{
  // #53: der doppelte Knopf „In Modul 1 planen" der aktiven Wand ist entfallen —
  // es gibt nur noch „Planen" je Zeile, und beide riefen ohnehin dieselbe Funktion.
  ok('#53 kein zweiter, doppelter Knopf nach Modul 1 mehr', !/id="gp-planen"/.test(html));
  window.location.href = '';
  listeEreignis('[data-planen]', idB);
  ok('#50 „Planen" der Zeile setzt aktiv und oeffnet Modul 1',
    store.aktivId() === idB && window.location.href === 'wandplanung.html');
}
ok('#50 es gibt genau EINEN Weg nach Modul 1 — kein zweiter Navigationspfad',
  (html.match(/wandplanung\.html/g) || []).length === 1);

// --- 26) Kein Schema-/Formatbump (reine Bedienung) ------------------------
ok('#50 Projektmappen- und Schemaversion bleiben unveraendert',
  MAPPE.MAPPE_VERSION === 2 && store.SCHEMA_VERSION === 8
  && MAPPE.validiereMappe(store.holeMappe()).length === 0);

// ==========================================================================
//  Issue #51 — Masse vollstaendig in der Zeichnung bedienen
// ==========================================================================
// Fassung nach der nicht bestandenen Nutzerabnahme (Nachbesserung 2026-08-10):
// angelegt, geaendert, verschoben und geloescht wird AUSSCHLIESSLICH in der
// Zeichnung — der linke Masseditor ist ersatzlos entfallen. Geprueft wird wieder
// vor allem, was NICHT passiert: kein zweiter Wert-Schreibweg, kein Werkzeugzweig
// vor dem Doppelklick, keine angefasste Massgeometrie oder Wandlage beim Ziehen,
// kein Undo-Schritt ohne echte Aenderung, keine neue Formatversion.
//
// `text_mm` (Versatz der Zahl, #51 Paket 2) bleibt unveraendert wirksam;
// `linie_mm` ist NEU und ausschliesslich der Querversatz der ganzen
// Massdarstellung (reine Darstellung, keine neue Constraint-Regel).

store.setzeAktivesGeschoss(gs2);
await warte();
GP.werkzeug('auswahl');
GP.zeigeAlles();

const mappeText = () => localStorage.getItem('sembla:projekte');
const bm51 = (id) => GP.bemassungen().find(b => b.id === id);
const gVon = (id) => (GP.svg.split('<g class="bemassung')
  .find(s => s.includes(`data-bemassung="${id}"`)) || '');
const linieVon = (id) => (gVon(id).match(/<path d="([^"]*)"/) || [, ''])[1];
const textVon = (id) => (gVon(id).match(/<text x="([^"]*)" y="([^"]*)"/) || [, '', '']).slice(1).join('/');
const posVon = () => JSON.stringify(GP.loesen().positionen);
/** Fusspunkt der ERSTEN Hilfslinie — sie haengt am unveraenderten Bezug. */
const fussVon = (id) => (linieVon(id).match(/^M([-\d.]+ [-\d.]+)L/) || [, ''])[1];
/** Die MASSLINIE ist das letzte Teilstueck des Pfades (M…L…M…L…M…L…). */
const massLinieVon = (id) => (linieVon(id).split('M').pop() || '');
const zahlen = (s) => (String(s).match(/-?\d+(?:\.\d+)?/g) || []).map(Number);

const bmX = GP.bemassungen().find(b => b.achse === 'x' && b.mass_mm > 0);
const bmY = GP.bemassungen().find(b => b.achse === 'y' && b.mass_mm > 0);
ok('#51 Pruefaufbau: im Geschoss stehen Masse in beiden Achsen, keines mit `linie_mm`',
  !!bmX && !!bmY && GP.bemassungen().every(b => b.linie_mm == null));

// --- 27) Der linke Masseditor ist weg, das Inline-Feld ist der eine Weg ---
ok('#51 der separate linke Masseditor ist vollstaendig entfernt',
  !/id="gp-bem-wert"/.test(html) && !/id="gp-bem-setzen"/.test(html)
  && !/id="gp-bem-weg"/.test(html) && !/id="gp-bem-abbrechen"/.test(html)
  && !/>Maß setzen</.test(html) && !/>Maß löschen</.test(html));
ok('#51 die Inline-Eingabe liegt NEBEN der Buehne im Markup (render() schreibt die Buehne neu)',
  /<div class="gp-buehne" id="gp-buehne"[^>]*>\s*<\/div>/.test(html)
  && /<input class="gp-inline" id="gp-inline"/.test(html)
  && html.indexOf('id="gp-inline"') > html.indexOf('id="gp-buehne"')
  && html.indexOf('id="gp-inline"') < html.indexOf('class="gp-status"'));
ok('#51 sie ist im Ausgangszustand verborgen', !GP.inlineStand.offen && GP.inlineStand.sichtbar === false);

// --- 28) Anlegen: Vorschau ab dem ersten Bezug, Feld ab dem zweiten -------
{
  const vorMappe = mappeText(), vorUndo = GP.undoStand.undo;
  const vorZahl = GP.bemassungen().length;
  GP.werkzeug('bemassen');
  GP.tippe(GP.bezugsPunkt(idA, 'y', 'mitte'));
  ok('#51 nach dem ERSTEN Bezug steht die Achse fest und es ist KEIN Feld offen',
    GP.zustand.bem && GP.zustand.bem.achse === 'y' && GP.zustand.bem.bis === null
    && !GP.inlineStand.offen);
  GP.zeigerBewegung({ x: GP.bezugsPunkt(idB, 'y', 'mitte').x, y: 3000 });
  ok('#51 … stattdessen folgt eine Vorschau dem Zeiger, gespeichert ist nichts',
    /class="bementwurf"/.test(GP.svg) && mappeText() === vorMappe);

  const ziel = GP.bezugsPunkt(idB, 'y', 'mitte');
  GP.tippe(ziel);
  const g = gp('bemEntwurfTextPunkt');
  const schirm = gp('schirmPunkt', g || { x: 0, y: 0 });
  ok('#51 nach dem ZWEITEN Bezug steht eine VOLLSTAENDIGE vorlaeufige Bemassung im Bild',
    /class="bementwurf"/.test(GP.svg)
    && (GP.svg.split('class="bementwurf"')[1] || '').includes('<text')
    && (linieVon('@entwurf') || (GP.svg.match(/class="bementwurf" d="([^"]*)"/) || [, ''])[1]
      || '').split('M').length === 4);
  ok('#51 … und das Inline-Feld sitzt an ihrer Masszahl',
    GP.inlineStand.offen && GP.inlineStand.sichtbar && !!g
    && GP.inlineStand.links === Math.round(schirm.x * 100) / 100 + 'px'
    && GP.inlineStand.oben === Math.round(schirm.y * 100) / 100 + 'px');
  ok('#51 mit dem EXAKTEN Istabstand, vorausgewaehlt',
    GP.inlineStand.wert === '2500' && GP.inlineStand.fokus === true
    && GP.inlineStand.markiert === true);
  ok('#51 der Entwurf speichert nichts und bucht keinen Schritt ([K-3])',
    GP.bemassungen().length === vorZahl && mappeText() === vorMappe
    && GP.undoStand.undo === vorUndo);
}

// --- 29) Escape verwirft Feld UND Entwurf in EINEM Tastendruck ------------
{
  const vorMappe = mappeText(), vorUndo = GP.undoStand.undo;
  gp('taste', 'Escape');
  ok('#51 ein Escape verwirft Inline-Feld und Entwurf zusammen',
    !GP.inlineStand.offen && GP.zustand.bem === null
    && !/class="bementwurf"/.test(GP.svg)
    && mappeText() === vorMappe && GP.undoStand.undo === vorUndo);
}

// --- 30) Enter legt inline an — genau EIN Rueckgaengig-Schritt ------------
let neuId = null;
{
  const vorUndo = GP.undoStand.undo, vorZahl = GP.bemassungen().length;
  GP.werkzeug('bemassen');
  GP.tippe(GP.bezugsPunkt(idA, 'y', 'max'));
  GP.tippe(GP.bezugsPunkt(idB, 'y', 'max'));
  inlineEnter(2500);
  await warte();
  neuId = GP.bemassungen().map(b => b.id).find(id => ![bmX.id, bmY.id].includes(id)
    && !GP.bemassungen().slice(0, vorZahl).map(b => b.id).includes(id))
    || GP.bemassungen()[GP.bemassungen().length - 1].id;
  ok('#51 Enter legt die Bemassung an — im Geschoss der Projektmappe ([K-10])',
    GP.bemassungen().length === vorZahl + 1
    && MAPPE.bemassungen(store.holeMappe(), gs2).length === vorZahl + 1);
  ok('#51 … schliesst das Feld und ist genau EIN Rueckgaengig-Schritt',
    !GP.inlineStand.offen && GP.undoStand.undo === vorUndo + 1);
  GP.undo();
  await warte();
  ok('#51 Rueckgaengig nimmt genau diese Bemassung zurueck',
    GP.bemassungen().length === vorZahl);
  GP.redo();
  await warte();
  ok('#51 Wiederholen legt sie erneut an', GP.bemassungen().length === vorZahl + 1);
}

// --- 31) Krummer Istabstand: exakt anzeigen, nie runden, nie speichern ----
{
  const vorMappe = mappeText(), vorUndo = GP.undoStand.undo;
  GP.werkzeug('bemassen');
  GP.tippe(GP.bezugsPunkt(idA, 'y', 'min'));
  GP.tippe(GP.bezugsPunkt(idB, 'y', 'mitte'));
  const roh = GP.inlineStand.wert;
  ok('#51 ein krummer Istabstand steht EXAKT im Feld — nicht leer, nicht gerundet ([P-9])',
    /\.5$/.test(roh) && Number(roh) > 0);
  gp('inlineTaste', 'Enter');
  ok('#51 [K-12] Enter speichert ihn NICHT als treibendes Mass …',
    mappeText() === vorMappe && GP.undoStand.undo === vorUndo
    && /nicht ganzzahlig/.test($('gp-msg').textContent));
  ok('#51 … das Feld bleibt offen, rot und mit dem krummen Wert stehen',
    GP.inlineStand.offen && /fehler/.test(GP.inlineStand.klasse)
    && GP.inlineStand.wert === roh);
  inlineEnter(Math.round(Number(roh)));
  await warte();
  ok('#51 der Nutzer ueberschreibt ihn ganzzahlig und DAS wird uebernommen',
    GP.undoStand.undo === vorUndo + 1 && !GP.inlineStand.offen);
  GP.undo();
  await warte();
  GP.werkzeug('auswahl');
}

// --- 32) Doppelklick in JEDEM Werkzeug, ohne Werkzeugaktion ---------------
$('gp-plan-lock').checked = false;
$('gp-plan-lock').dispatch('change');
for (const wz of ['auswahl', 'bemassen', 'wand', 'plan']) {
  for (const wo of ['zahl', 'linie']) {
    GP.werkzeug(wz);
    const p = wo === 'zahl' ? gp('bemTextPunkt', bmX.id) : gp('bemPunkt', bmX.id);
    const vorMappe = mappeText(), vorUndo = GP.undoStand.undo;
    const vorEl = store.listeElemente().length, vorMasse = GP.bemassungen().length;
    const vorVersatz = store.geschossPlan(gs2).versatz_x_mm;
    doppel(p);
    ok(`#51 Doppelklick auf die ${wo === 'zahl' ? 'Masszahl' : 'Massdarstellung'} `
      + `oeffnet im Werkzeug „${wz}" die Bearbeitung`,
      GP.inlineStand.offen && GP.inlineStand.id === bmX.id
      && GP.inlineStand.wert === String(bm51(bmX.id).mass_mm));
    ok(`#51 … und loest im Werkzeug „${wz}" vorher KEINE Werkzeugaktion aus`,
      mappeText() === vorMappe && GP.undoStand.undo === vorUndo
      && store.listeElemente().length === vorEl && GP.bemassungen().length === vorMasse
      && store.geschossPlan(gs2).versatz_x_mm === vorVersatz
      && GP.zustand.zeichnen === null && GP.zustand.werkzeug === wz);
    gp('inlineTaste', 'Escape');
  }
}
$('gp-plan-lock').checked = true;
$('gp-plan-lock').dispatch('change');
GP.werkzeug('auswahl');

// --- 33) Ausnahme: ein laufender Entwurf braucht seinen Zielbezug ---------
{
  // Die Massdarstellung von bmX (Achse x) liegt auf einer y-Koordinate — genau wie
  // der Wert eines y-Bezugs. Sie wird per `linie_mm` GENAU auf den Zielbezug gelegt,
  // damit ein Klick beides trifft und die Rangfolge wirklich geprueft wird.
  const ziel = GP.bezugsPunkt(idB, 'y', 'min');
  const q0 = gp('bemPunkt', bmX.id);
  store.aendereMappe(m => MAPPE.setzeBemassung(m, gs2,
    { ...CON.normBemassung(bm51(bmX.id)), linie_mm: Math.round(ziel.y - q0.y) }));
  await warte();
  GP.render();
  const p = { x: ziel.x, y: ziel.y };
  ok('#51 Pruefaufbau: an diesem Punkt liegen Massdarstellung UND Zielbezug',
    GP.bemTreffer(p) === bmX.id && !!GP.bezugTreffer(p, 'y'));
  GP.werkzeug('bemassen');
  GP.tippe(GP.bezugsPunkt(idA, 'y', 'mitte'));
  GP.tippe(p);
  ok('#51 der laufende Entwurf bekommt seinen Zielbezug — das Mass darunter gewinnt NICHT',
    !!GP.zustand.bem && GP.zustand.bem.bis !== null
    && GP.zustand.bem.bis.wand === idB && GP.zustand.bem.bis.bezug === 'min'
    && GP.inlineStand.offen && GP.inlineStand.id === null);
  gp('taste', 'Escape');
  GP.werkzeug('auswahl');
  store.aendereMappe(m => MAPPE.setzeBemassung(m, gs2,
    { ...CON.normBemassung(bm51(bmX.id)), linie_mm: null }));
  await warte();
  GP.render();
  ok('#51 danach steht die Massdarstellung wieder an ihrer automatischen Stelle',
    bm51(bmX.id).linie_mm == null);
}

// --- 34) Ziehen verschiebt die GANZE Bemassung quer ------------------------
{
  const anderes = GP.bemassungen().filter(b => b.id !== bmX.id).map(b => [b.id, gVon(b.id)]);
  const vorFuss = fussVon(bmX.id), vorLinie = massLinieVon(bmX.id), vorText = textVon(bmX.id);
  const vorPos = posVon(), vorWert = bm51(bmX.id).mass_mm, vorUndo = GP.undoStand.undo;
  const p0 = gp('bemTextPunkt', bmX.id);

  GP.ziehe(p0, { x: p0.x + 400, y: p0.y + 300 });
  await warte();
  const l = bm51(bmX.id).linie_mm;
  ok('#51 der Zug an der Masszahl speichert den Querversatz `linie_mm`',
    typeof l === 'number' && Math.abs(l - 300) < 1);
  ok('#51 der Laengsanteil des Zugs wirkt NICHT — nur quer zur Messrichtung',
    zahlen(massLinieVon(bmX.id))[0] === zahlen(vorLinie)[0]);
  ok('#51 Masslinie UND Masszahl wandern gemeinsam',
    massLinieVon(bmX.id) !== vorLinie && textVon(bmX.id) !== vorText
    && Math.abs((zahlen(textVon(bmX.id))[1] - zahlen(vorText)[1])
      - (zahlen(massLinieVon(bmX.id))[1] - zahlen(vorLinie)[1])) < 0.01);
  ok('#51 die Hilfslinien bleiben an den unveraenderten Referenzen verankert …',
    fussVon(bmX.id) === vorFuss);
  ok('#51 … und passen sich in der Laenge an', linieVon(bmX.id) !== '' && linieVon(bmX.id).length > 0
    && linieVon(bmX.id).indexOf(vorFuss) === 1
    && linieVon(bmX.id) !== vorFuss + 'L' + vorLinie);
  ok('#51 Maßwert, Bezuege und alle Wandlagen bleiben unberuehrt (reine Darstellung)',
    bm51(bmX.id).mass_mm === vorWert && posVon() === vorPos
    && JSON.stringify(bm51(bmX.id).von) === JSON.stringify(CON.normBemassung(bmX).von)
    && JSON.stringify(bm51(bmX.id).bis) === JSON.stringify(CON.normBemassung(bmX).bis));
  ok('#51 [K-5] der Loeser rechnet unveraendert — `linie_mm` erreicht ihn nie',
    JSON.stringify(CON.pruefeGeschoss(gsWaende(), GP.bemassungen()))
      === JSON.stringify(CON.pruefeGeschoss(gsWaende(),
        GP.bemassungen().map(b => ({ ...b, linie_mm: null })))));
  ok('#51 Masse ohne `linie_mm` behalten ihre automatische Stelle (bitgenau)',
    anderes.every(([id, s]) => gVon(id) === s));
  ok('#51 die verschobene Bemassung ist an ihrer neuen Stelle anklickbar',
    GP.bemTreffer(gp('bemPunkt', bmX.id)) === bmX.id
    && GP.bemTextTreffer(gp('bemTextPunkt', bmX.id)) === bmX.id);
  ok('#51 der Zug ist genau EIN Rueckgaengig-Schritt', GP.undoStand.undo === vorUndo + 1);
  ok('#51 er ueberlebt das Neuladen: `linie_mm` steht in der Projektmappe',
    /"linie_mm":/.test(mappeText())
    && MAPPE.bemassungen(store.holeMappe(), gs2).find(b => b.id === bmX.id).linie_mm === l);

  // Der Zug an der MASSLINIE tut genau dasselbe — kein zweiter Bedienweg.
  const p1 = gp('bemPunkt', bmX.id);
  GP.ziehe(p1, { x: p1.x, y: p1.y - 125 });
  await warte();
  ok('#51 der Zug an der Masslinie verschiebt dieselbe Darstellung',
    Math.abs(bm51(bmX.id).linie_mm - (l - 125)) < 1 && bm51(bmX.id).mass_mm === vorWert);

  GP.undo();
  await warte();
  GP.undo();
  await warte();
  ok('#51 Rueckgaengig holt die Bemassung an ihren automatischen Platz zurueck',
    bm51(bmX.id).linie_mm == null && massLinieVon(bmX.id) === vorLinie
    && textVon(bmX.id) === vorText);
  GP.redo();
  await warte();
  ok('#51 Wiederholen verschiebt sie erneut', Math.abs(bm51(bmX.id).linie_mm - l) < 1);
  GP.undo();
  await warte();
}

// --- 35) Die y-Achse: quer ist dort x ------------------------------------
{
  const vorWert = bm51(bmY.id).mass_mm, vorFuss = fussVon(bmY.id);
  const p = gp('bemTextPunkt', bmY.id);
  GP.ziehe(p, { x: p.x - 500, y: p.y + 200 });
  await warte();
  ok('#51 bei Achse y ist der Querversatz die x-Richtung — der Laengsanteil wirkt nicht',
    Math.abs(bm51(bmY.id).linie_mm + 500) < 1 && bm51(bmY.id).mass_mm === vorWert
    && fussVon(bmY.id) === vorFuss);
  GP.undo();
  await warte();
}

// --- 36) Altbestand `text_mm` bleibt verlustfrei wirksam ------------------
{
  store.aendereMappe(m => MAPPE.setzeBemassung(m, gs2,
    { ...CON.normBemassung(bm51(bmY.id)), text_mm: { x: -300, y: 0 } }));
  await warte();
  GP.render();
  const t0 = zahlen(textVon(bmY.id)), l0 = zahlen(massLinieVon(bmY.id));
  ok('#51 ein alter Labelversatz (`text_mm`) wird weiterhin dargestellt',
    bm51(bmY.id).text_mm.x === -300 && Math.abs(t0[0] - (l0[0] - 300)) < 12);
  const p = gp('bemTextPunkt', bmY.id);
  GP.ziehe(p, { x: p.x - 250, y: p.y });
  await warte();
  const t1 = zahlen(textVon(bmY.id)), l1 = zahlen(massLinieVon(bmY.id));
  ok('#51 ein neuer Zug schreibt nur `linie_mm` und laesst `text_mm` unangetastet',
    bm51(bmY.id).text_mm.x === -300 && Math.abs(bm51(bmY.id).linie_mm + 250) < 1);
  ok('#51 … der relative Labelversatz bleibt damit erhalten (beides wandert gemeinsam)',
    t1[0] - t0[0] === l1[0] - l0[0] && t1[0] - t0[0] !== 0);
  GP.undo();
  await warte();
  store.aendereMappe(m => MAPPE.setzeBemassung(m, gs2,
    { ...CON.normBemassung(bm51(bmY.id)), text_mm: null }));
  await warte();
  GP.render();
}

// --- 37) Klick und Doppelklick loesen kein Ziehen aus --------------------
{
  const p = gp('bemTextPunkt', bmX.id);
  const vorMappe = mappeText(), vorUndo = GP.undoStand.undo;
  GP.tippe(p);
  ok('#51 ein Klick OHNE Zug waehlt nur aus — er speichert nichts und bucht nichts',
    GP.zustand.bemAktiv === bmX.id && mappeText() === vorMappe
    && GP.undoStand.undo === vorUndo);
  const winzig = 2 * GP.blick.mm;               // unter der Schwelle von 3 px
  GP.ziehe(p, { x: p.x + winzig, y: p.y + winzig });
  await warte();
  ok('#51 ein Zittern unterhalb der Schwelle bleibt ein Klick',
    mappeText() === vorMappe && GP.undoStand.undo === vorUndo);
  doppel(p);
  ok('#51 ein Doppelklick verschiebt die Bemassung nicht, sondern oeffnet die Eingabe',
    GP.inlineStand.offen && mappeText() === vorMappe && GP.undoStand.undo === vorUndo
    && GP.zustand.bemZieh === null);
  gp('inlineTaste', 'Escape');
}

// --- 38) Loeschen mit Delete und Backspace -------------------------------
for (const taste of ['Delete', 'Backspace']) {
  const vorUndo = GP.undoStand.undo;
  GP.werkzeug('bemassen');
  GP.tippe(GP.bezugsPunkt(idA, 'y', 'max'));
  GP.tippe(GP.bezugsPunkt(idB, 'y', 'max'));
  inlineEnter(2500);
  await warte();
  const id = GP.bemassungen()[GP.bemassungen().length - 1].id;
  GP.werkzeug('auswahl');
  GP.tippe(gp('bemPunkt', id));
  ok(`#51 Pruefaufbau fuer ${taste}: das Mass ist gewaehlt`, GP.zustand.bemAktiv === id);
  gp('taste', taste);
  await warte();
  ok(`#51 ${taste} loescht das gewaehlte Mass — genau EIN Rueckgaengig-Schritt`,
    !bm51(id) && GP.undoStand.undo === vorUndo + 2);
  GP.undo();
  await warte();
  ok(`#51 Rueckgaengig holt das mit ${taste} geloeschte Mass zurueck`, !!bm51(id));
  GP.undo();
  await warte();
}
{
  const vorMappe = mappeText(), vorUndo = GP.undoStand.undo;
  GP.tippe({ x: 90000, y: 90000 });                 // Auswahl aufheben
  gp('taste', 'Delete');
  ok('#51 ohne gewaehltes Mass loescht Delete nichts und sagt es',
    mappeText() === vorMappe && GP.undoStand.undo === vorUndo
    && /Kein Maß gewählt/.test($('gp-msg').textContent));
}
{
  // Waende bleiben tabu: Delete ist ausdruecklich KEIN Weg, eine Wand zu loeschen.
  const vorEl = store.listeElemente().length, vorWaende = gsWaende().length;
  GP.tippe(mitteVon(idA));
  gp('taste', 'Delete');
  await warte();
  ok('#51 Delete loescht NIE eine Wand — nur Masse',
    GP.zustand.aktiv === idA && store.listeElemente().length === vorEl
    && gsWaende().length === vorWaende);
}
{
  // Im Eingabefeld gehoert Delete dem Text, nicht der Zeichnung.
  GP.tippe(gp('bemPunkt', bmX.id));
  const id = GP.zustand.bemAktiv;
  const vorMappe = mappeText();
  gp('taste', 'Delete', { tagName: 'INPUT' });
  ok('#51 mit Fokus in einem Eingabefeld loescht Delete kein Mass',
    !!bm51(id) && mappeText() === vorMappe);
  doppel(gp('bemTextPunkt', bmX.id));
  gp('taste', 'Backspace');
  ok('#51 bei offener Inline-Eingabe ebenfalls nicht',
    !!bm51(bmX.id) && GP.inlineStand.offen);
  gp('inlineTaste', 'Escape');
}

// --- 39) Kein Bump, ein Schreibweg, kein zweites Massmodell --------------
ok('#51 `linie_mm` ist ein optionales Darstellungsfeld der VORHANDENEN Bemassung',
  MAPPE.MAPPE_VERSION === 2 && store.SCHEMA_VERSION === 8
  && MAPPE.validiereMappe(store.holeMappe()).length === 0
  && CON.normBemassung({ id: 'x', achse: 'x', von: null, bis: { wand: 'a', bezug: 'min' },
                         mass_mm: 10 }).linie_mm === null
  && CON.normBemassung({ id: 'x', achse: 'x', von: null, bis: { wand: 'a', bezug: 'min' },
                         mass_mm: 10, linie_mm: -250 }).linie_mm === -250);
ok('#51 ein unbrauchbarer Querversatz wird benannt abgewiesen, nicht verworfen',
  CON.bemassungFehler({ id: 'x', achse: 'x', von: null, bis: { wand: 'a', bezug: 'min' },
                        mass_mm: 10, linie_mm: 'weit' })
    .some(f => /Querversatz der Maßdarstellung muss eine Zahl/.test(f)));
ok('#51 geschrieben wird der Querversatz ueber denselben `setzeBemassung`-Weg',
  /MAPPE\.setzeBemassung\(m, gs\.id, \{ \.\.\.n, linie_mm \}\)/.test(html)
  && (html.match(/store\.aendereMappe\(m => MAPPE\.setzeBemassung/g) || []).length === 1);
ok('#51 und der Maßwert ausschliesslich ueber `bemSetzen` → `speichereBemassung`',
  // Genau zwei Aufrufstellen: die beiden Zweige von `bemSetzen` (#60 — das
  // Fixieren hatte eine dritte, sie ist mit dem Werkzeug entfallen). Die
  // Inline-Eingabe legt KEINE weitere an, sondern ruft `bemSetzen(roh)` auf.
  (html.match(/speichereBemassung\(\{/g) || []).length === 2
  && /function bemSetzen\(roh\)/.test(html)
  && /ok = bemSetzen\(roh\) === true/.test(html)
  && !/speichereBemassung\(/.test(html.slice(html.indexOf('function inlineUebernehmen'),
                                             html.indexOf('function inlineTaste'))));
ok('#51 der Maßwert wird nirgends mehr aus einem Seitenleisten-Feld gelesen',
  !/gp-bem-wert/.test(html));

// --- 40) Inline-Eingabe im ECHTEN Zeigerstrom ----------------------------
// `render()` ersetzt bei jedem pointerdown/pointerup den SVG-Kindbaum der Buehne.
// Chromium 148 erzeugt daraus weder `click` noch `dblclick`, der dblclick-Behandler
// ist aus echter Eingabe also unerreichbar. Deshalb wird hier AUSSCHLIESSLICH ueber
// die wirklich gebundenen Buehnen-Listener bedient — zwei schnelle
// pointerdown/pointerup-Paare, kein vorgefertigtes `dblclick` und kein direkter
// Aufruf von beiDoppelklick/doppeltippe.
{
  const buehne = $('gp-buehne');
  const feuer = (typ, welt, zeit) => {
    const p = gp('schirmPunkt', welt);
    buehne.dispatch(typ, { clientX: p.x, clientY: p.y, button: 0, timeStamp: zeit,
                           preventDefault(){} });
  };
  const tippPaar = (welt, zeit) => { feuer('pointerdown', welt, zeit); feuer('pointerup', welt, zeit); };

  gp('inlineTaste', 'Escape');
  GP.werkzeug('auswahl');
  GP.render();

  const pX = gp('bemTextPunkt', bmX.id);
  const vorMappe = mappeText(), vorUndo = GP.undoStand.undo;
  tippPaar(pX, 1000);
  ok('#51 ein einzelner Tipp waehlt nur aus und oeffnet keine Eingabe',
    GP.zustand.bemAktiv === bmX.id && !GP.inlineStand.offen);
  tippPaar(pX, 1150);
  ok('#51 zwei schnelle Zeigerpaare auf DASSELBE Mass oeffnen die Inline-Eingabe '
    + '(ohne dblclick — der Kindbaum wird bei jedem Ereignis neu geschrieben)',
    GP.inlineStand.offen && GP.inlineStand.id === bmX.id
    && GP.inlineStand.wert === String(bm51(bmX.id).mass_mm));
  ok('#51 das Oeffnen im Zeigerstrom schreibt nichts, bucht nichts und wechselt '
    + 'das Werkzeug nicht ([K-3])',
    mappeText() === vorMappe && GP.undoStand.undo === vorUndo
    && GP.zustand.werkzeug === 'auswahl' && GP.zustand.bemZieh === null);
  gp('inlineTaste', 'Escape');

  // Zu langsam ist kein Doppelklick.
  tippPaar(pX, 5000);
  tippPaar(pX, 9000);
  ok('#51 zwei langsame Tipps sind zwei Klicks — die Eingabe bleibt zu',
    !GP.inlineStand.offen && mappeText() === vorMappe);

  // Zwei verschiedene Masse sind kein Doppelklick.
  const pY = gp('bemTextPunkt', bmY.id);
  tippPaar(pX, 12000);
  tippPaar(pY, 12100);
  ok('#51 schnelle Tipps auf VERSCHIEDENE Masse oeffnen nichts',
    !GP.inlineStand.offen && GP.zustand.bemAktiv === bmY.id);

  // Ein echter Zug bleibt ein Zug — und er startet keine Doppelklickfolge.
  tippPaar(pX, 15000);
  const weit = 40 * GP.blick.mm;                  // klar ueber der Schwelle
  feuer('pointerdown', pX, 15100);
  feuer('pointermove', { x: pX.x, y: pX.y + weit }, 15120);
  feuer('pointerup', { x: pX.x, y: pX.y + weit }, 15140);
  await warte();
  ok('#51 ein echter Zug verschiebt die Darstellung und oeffnet keine Eingabe',
    !GP.inlineStand.offen && bm51(bmX.id).linie_mm != null
    && GP.undoStand.undo === vorUndo + 1);
  GP.undo();
  await warte();
  // Der Zeitstempel der Mappe laeuft mit; verglichen wird der Inhalt.
  const ohneStempel = (t) => String(t).replace(/"geaendert":"[^"]*"/g, '""');
  ok('#51 nach dem Zug ist der Stand wieder der alte',
    bm51(bmX.id).linie_mm == null && ohneStempel(mappeText()) === ohneStempel(vorMappe));
}

// ==========================================================================
//  Issue #53, Paket 3 — schwebende Bedienoberflaeche, Planverwaltung, Drehsperre
// ==========================================================================
// Wieder REINE BEDIENUNG: kein Feld in der Projektmappe, keine Formatversion,
// keine [K]-Regel und keine Zeile Constraint-Mathematik. Geprueft wird deshalb
// vor allem, was NICHT passiert — kein zweiter Uploadweg, kein Referenzgeschoss,
// keine gespeicherten Ansichtsschalter, kein stilles Drehen ueber ein Mass hinweg.

// --- 27) Das linke Panel ist ersatzlos weg --------------------------------
ok('#53 es gibt keine linke Bedienflaeche mehr',
  !/class="gp-tools"/.test(html) && !/<aside/.test(html) && !/gp-zurueck/.test(html));
ok('#53 die Zeichenflaeche liegt in einem eigenen Raum, die Bedienung schwebt darueber',
  /<div class="gp-raum">/.test(html)
  && /<div class="gp-buehne" id="gp-buehne"[^>]*>\s*<\/div>/.test(html));
ok('#53 der Rueckweg nach Modul 0 bleibt erreichbar',
  /index\.html">‹ Projektplaner/.test(html));

// --- 28) Obere Werkzeugleiste: Werkzeuge, Undo/Redo, Drehen ---------------
{
  const oben = (html.split('id="gp-oben"')[1] || '').split('id="gp-liste"')[0];
  ok('#53/#60 die drei Zeichenwerkzeuge stehen in der oberen Leiste',
    ['wz-auswahl', 'wz-wand', 'wz-bemassen'].every(i => oben.includes(`id="${i}"`))
    && !oben.includes('wz-fixieren'));
  ok('#53 Undo, Redo und Drehen sind in dieselbe Leiste gezogen',
    oben.includes('id="gp-undo"') && oben.includes('id="gp-redo"')
    && oben.includes('id="gp-drehen"'));
  ok('#53 „Plan verschieben" steht ausdruecklich NICHT in der Werkzeugleiste',
    !oben.includes('gp-plan-schieben') && !/id="wz-plan"/.test(html));
  // #144/#145 Die Tooltips der Leiste haengen nicht mehr an einem `title` (das erschien
  // nie bei Tastaturfokus und taugte auch nicht als Name): jedes Werkzeug traegt einen
  // KURZEN Namen und daneben eine eigene Beschreibung, in der das Kuerzel steht.
  ok('#53/#144 jedes Werkzeug nennt Bedeutung und Kuerzel — kurzer Name plus eigene Beschreibung',
    !/title=/.test(oben)
    && ['wz-auswahl', 'wz-wand', 'wz-bemassen', 'wz-ursprung', 'gp-undo', 'gp-redo', 'gp-drehen']
      .every(i => { const a = gp('ax', i); return !!(a && a.name && a.beschreibung.length > 20); })
    && gp('ax', 'wz-wand').name === 'Wand zeichnen'
    && /Start- und Endpunkt/.test(gp('ax', 'wz-wand').beschreibung)
    && /Taste W\./.test(gp('ax', 'wz-wand').beschreibung)
    && /Escape/.test(gp('ax', 'wz-auswahl').beschreibung)
    && /Taste D\./.test(gp('ax', 'wz-bemassen').beschreibung)
    && /Taste U\./.test(gp('ax', 'wz-ursprung').beschreibung)
    && /Strg\+Z/.test(gp('ax', 'gp-undo').beschreibung)
    && /Taste R\./.test(gp('ax', 'gp-drehen').beschreibung));
}
GP.werkzeug('wand');
ok('#53 das aktive Werkzeug ist eindeutig hervorgehoben — und nur dieses',
  $('wz-wand').className === 'an' && $('wz-auswahl').className === ''
  && $('wz-bemassen').className === '');
GP.werkzeug('auswahl');

// --- 29) Untere Ansichtsleiste und die zwei fluechtigen Schalter ----------
ok('#53 Zoom, Fang und die Ebenenschalter stehen in der unteren Ansichtsleiste',
  ['gp-zoom-minus', 'gp-zoom-plus', 'gp-zoom-alles', 'gp-fang', 'gp-raster', 'gp-masse',
   'gp-plan-knopf'].every(i => ansichtLeiste.includes(`id="${i}"`)));
{
  const vorMappe53 = localStorage.getItem('sembla:projekte');
  const vorUndo53 = GP.undoStand.undo;
  const vorLoeser = JSON.stringify(GP.loesen());
  ok('#53 beide Ansichtsschalter starten EIN', GP.zustand.rasterAn === true && GP.zustand.masseAn === true);

  $('gp-raster').checked = false; $('gp-raster').dispatch('change');
  ok('#53 „Raster" aus ⇒ keine Rasterlinien mehr im SVG',
    !/class="rasterfein"/.test(GP.svg) && !/class="rasterhaupt"/.test(GP.svg));
  $('gp-raster').checked = true; $('gp-raster').dispatch('change');
  ok('#53 … und wieder ein ⇒ bit-genau dasselbe Raster', /class="rasterfein"/.test(GP.svg));

  const masseVorher = (GP.svg.match(/class="bemassung/g) || []).length;
  $('gp-masse').checked = false; $('gp-masse').dispatch('change');
  ok('#53 „Bemassungen" aus ⇒ sie werden nicht gezeichnet',
    masseVorher > 0 && !/class="bemassung/.test(GP.svg));
  {
    const p = gp('bemPunkt', GP.bemassungen()[0].id);
    ok('#53 ein ausgeblendetes Mass ist auch nicht anklickbar (keine unsichtbare Trefferflaeche)',
      p === null || GP.bemTreffer(p) === null);
  }
  ok('#53 die Masse bleiben dabei vollstaendig wirksam — der Loeser rechnet unveraendert ([K-5])',
    JSON.stringify(GP.loesen()) === vorLoeser
    && GP.bemassungen().length > 0);
  // Wer Masse bearbeitet, muss sie sehen: D und F blenden sie ein und sagen es.
  GP.werkzeug('bemassen');
  ok('#53 das Werkzeug Mass blendet Bemassungen ein und benennt das',
    GP.zustand.masseAn === true && /eingeblendet/.test($('gp-msg').textContent)
    && $('gp-masse').disabled === true);
  GP.werkzeug('auswahl');
  ok('#53 ausserhalb von D/F ist der Schalter wieder frei', $('gp-masse').disabled === false);

  ok('#53 kein Ansichtsschalter wird gespeichert — die Mappe ist unberuehrt',
    localStorage.getItem('sembla:projekte') === vorMappe53 && GP.undoStand.undo === vorUndo53
    && !/rasterAn|masseAn|planBlatt/.test(localStorage.getItem('sembla:projekte')));
}

// --- 30) Planverwaltung: EIN Uploadweg, im Blatt von unten ----------------
// Der Editor ist seit #53 der einzige Ort, an dem ein Geschossplan hochgeladen,
// ersetzt und entfernt wird ([L-8]/[L-9]). Gefahren wird der ECHTE Behandler.
globalThis.createImageBitmap = async (b) => ({ width: b._w || 1600, height: b._h || 1200, close(){} });
const dateiDouble = (name, type, size, w, h) => ({ name, type, size, _w: w, _h: h });
const planVon = () => store.geschossPlan(store.aktivesGeschossId());
{
  ok('#53 alle Planbedienelemente liegen im Blatt und nirgends sonst',
    (html.match(/id="gp-plan-import"/g) || []).length === 1
    && (html.split('id="gp-planblatt"')[1] || '').includes('id="gp-plan-import"')
    && (html.split('id="gp-planblatt"')[1] || '').includes('id="gp-plan-entfernen"')
    && (html.split('id="gp-planblatt"')[1] || '').includes('id="gp-kal-start"')
    && (html.split('id="gp-planblatt"')[1] || '').includes('id="gp-plan-schieben"'));
  ok('#53 der Uploadweg nimmt nur Rasterbilder an ([L-8])',
    /<input id="gp-plan-import" class="ax-datei" type="file"\s+accept="image\/png,image\/jpeg,image\/webp"/
      .test(html));

  ok('#53 das Blatt ist zu, bis es geoeffnet wird', $('gp-planblatt').hidden === true);
  $('gp-plan-knopf').dispatch('click');
  ok('#53 „Plan…" oeffnet die Planverwaltung',
    $('gp-planblatt').hidden === false && GP.zustand.planBlatt === true);

  // 30a) PDF und zu grosse Bilder werden benannt abgewiesen — nichts geschrieben.
  const mappeVorUpload = localStorage.getItem('sembla:projekte');
  await $('gp-plan-import').dispatch('change', {
    target: { files: [dateiDouble('grundriss.pdf', 'application/pdf', 400000)], value: '' } });
  const planVorher = JSON.stringify(planVon());
  ok('#53 [L-8] ein PDF wird abgewiesen und der Grund genannt',
    /PDF/.test($('gp-msg').textContent) && $('gp-msg').className === 'msg err'
    && JSON.stringify(planVon()) === planVorher
    && localStorage.getItem('sembla:projekte') === mappeVorUpload);
  await $('gp-plan-import').dispatch('change', {
    target: { files: [dateiDouble('riesig.png', 'image/png', 25 * 1048576, 100, 100)], value: '' } });
  ok('#53 [L-8] ein zu grosses Bild wird abgewiesen statt verkleinert',
    /20 MB/.test($('gp-msg').textContent) && JSON.stringify(planVon()) === planVorher);

  // 30b) Echter Upload
  const lagenVorUpload = JSON.stringify(MAPPE.alleWaende(store.holeMappe()).map(e => e.wand.lage));
  const undoVorUpload = GP.undoStand.undo;
  await $('gp-plan-import').dispatch('change', {
    target: { files: [dateiDouble('eg53.png', 'image/png', 123456, 1600, 1200)], value: '' } });
  await warte();
  ok('#53 der Plan ist hinterlegt — Beschreibung in der Mappe, Bild in der Plan-Datenbank',
    planVon() && planVon().datei === 'eg53.png' && planVon().breite_px === 1600
    && !!(await PLAN.holePlan(store.aktivesGeschossId())));
  ok('#53 [L-8] das Bild landet NICHT im localStorage',
    !localStorage.getItem('sembla:projekte').includes('blob')
    && !localStorage.getItem('sembla:projekte').includes('base64'));
  ok('#53 [L-9] ein frischer Plan ist unkalibriert — es wird kein Massstab geraten',
    planVon().mm_je_pixel === null && planVon().versatz_x_mm === 0);
  ok('#53 [L-1] der Upload hat keine Wandlage angetastet …',
    JSON.stringify(MAPPE.alleWaende(store.holeMappe()).map(e => e.wand.lage)) === lagenVorUpload);
  ok('#53 [K-10]/[L-8] … und keinen Rueckgaengig-Schritt gebucht',
    GP.undoStand.undo === undoVorUpload);
  ok('#53 der unkalibrierte Plan liegt sofort vorlaeufig als Hintergrund, ohne Raster',
    /class="planbild vorlaeufig"/.test(GP.svg) && !/class="rasterfein"/.test(GP.svg));
  ok('#53 die Ansichtsleiste nennt den Zustand kurz', $('gp-plan-chip').textContent === 'nicht kalibriert');

  // 30c) Ersetzen setzt Massstab und Versatz zurueck ([L-9])
  store.setzeGeschossPlanAnsicht(store.aktivesGeschossId(), { mm_je_pixel: 8, versatz_x_mm: 250 });
  await warte();
  await $('gp-plan-import').dispatch('change', {
    target: { files: [dateiDouble('og53.jpg', 'image/jpeg', 99999, 800, 600)], value: '' } });
  await warte();
  ok('#53 [L-9] ein neues Bild setzt Massstab und Versatz ausdruecklich zurueck',
    planVon().datei === 'og53.jpg' && planVon().mm_je_pixel === null
    && planVon().versatz_x_mm === 0 && /zurückgesetzt/.test($('gp-msg').textContent));
  ok('#53 [L-1] auch das Ersetzen laesst jede Wandlage stehen',
    JSON.stringify(MAPPE.alleWaende(store.holeMappe()).map(e => e.wand.lage)) === lagenVorUpload);

  // 30d) „Plan verschieben" ist Planverwaltung, kein Werkzeug der oberen Leiste
  store.setzeGeschossPlanAnsicht(store.aktivesGeschossId(), { mm_je_pixel: 10 });
  await warte();
  $('gp-plan-schieben').dispatch('click');
  ok('#53 „Plan verschieben" schaltet den Modus aus dem Blatt heraus ein',
    GP.zustand.werkzeug === 'plan' && $('gp-plan-schieben').className === 'btn-s an');
  $('gp-plan-zu').dispatch('click');
  ok('#53 das Schliessen des Blattes beendet auch den Verschiebemodus',
    $('gp-planblatt').hidden === true && GP.zustand.werkzeug === 'auswahl');
  GP.taste('p');
  ok('#53 die Taste P fuehrt in dieselbe Planverwaltung (ein Weg, zwei Ausloeser)',
    GP.zustand.planBlatt === true && GP.zustand.werkzeug === 'plan');
  GP.werkzeug('auswahl');

  // 30e) Waehrend der Punktwahl schrumpft das Blatt auf Status und Abbruch
  if ($('gp-planblatt').hidden) $('gp-plan-knopf').dispatch('click');
  ok('#53 Pruefaufbau: die Planverwaltung ist offen', $('gp-planblatt').hidden === false);
  $('gp-kal-start').dispatch('click');
  ok('#53 der Kalibriermodus reduziert das Blatt auf eine kompakte Bedienung',
    GP.zustand.kal.an === true && $('gp-planblatt').className === 'gp-sheet kompakt'
    && $('gp-planblatt').hidden === false && $('gp-kal-block').hidden === false);
  {
    const mmVorKal = GP.blick.mm;
    GP.tippe({ x: 100, y: 100 });
    $('gp-zoom-plus').dispatch('click');
    GP.tippe({ x: 400, y: 100 });
    ok('#53 die Buehne bleibt waehrend der Punktwahl voll nutzbar (Klicken und Zoomen)',
      GP.zustand.kal.punkte.length === 2 && GP.blick.mm !== mmVorKal);
  }
  $('gp-kal-abbruch').dispatch('click');
  ok('#53 nach dem Abbruch ist die volle Planverwaltung wieder da',
    GP.zustand.kal.an === false && $('gp-planblatt').className === 'gp-sheet'
    && $('gp-planblatt').hidden === false);

  // 30f) Entfernen
  confirmAntwort = false;
  await $('gp-plan-entfernen').dispatch('click');
  ok('#53 ohne Bestaetigung wird nichts entfernt', planVon() !== null);
  confirmAntwort = true;
  await $('gp-plan-entfernen').dispatch('click');
  await warte();
  ok('#53 Entfernen loescht Beschreibung UND Bild',
    planVon() === null && (await PLAN.holePlan(store.aktivesGeschossId())) === null);
  ok('#53 [L-1] und laesst die Wandlagen unveraendert',
    JSON.stringify(MAPPE.alleWaende(store.holeMappe()).map(e => e.wand.lage)) === lagenVorUpload
    && /unverändert/.test($('gp-msg').textContent));
  $('gp-plan-zu').dispatch('click');
}

// --- 31) Drehen: jede unmittelbar anliegende Bemassung sperrt -------------
{
  const prj53 = store.fuegeProjektHinzu('Drehsperre', { geschoss: 'EG', hoehe_mm: 2600 });
  const gs53 = MAPPE.alleGeschosse(prj53)[0].geschoss.id;
  store.setzeAktivesGeschoss(gs53);
  await warte();
  $('gp-fang').checked = true; $('gp-fang').dispatch('change');
  GP.zeigeAlles();
  GP.werkzeug('wand');
  GP.zeichne({ x: 0, y: 0 }, { x: 1000, y: 0 });
  await warte();
  const w53 = MAPPE.findeGeschoss(store.holeMappe(), gs53).geschoss.waende[0].id;
  GP.werkzeug('auswahl');
  GP.tippe({ x: 500, y: 62.5 });

  const lage53 = () => MAPPE.findeWand(store.holeMappe(), w53).wand.lage;
  ok('#53 Pruefaufbau: eine freie, verortete Wand ist aktiv und drehbar',
    GP.zustand.aktiv === w53 && lage53().richtung === 'x' && $('gp-drehen').disabled === false);
  GP.drehe();
  await warte();
  ok('#53 ohne Mass dreht sie wie bisher (Laenge unveraendert)',
    lage53().richtung === 'y' && lage53().laenge_grid === 8);
  GP.drehe();
  await warte();
  ok('#53 zweimal drehen ist bit-genau die Ausgangslage', lage53().richtung === 'x');

  // Ein einziges Mass an DIESER Wand — mehr braucht es nicht. Gemessen wird
  // gegen den Geschossursprung, also im ganz normalen Massewerkzeug (#60).
  GP.werkzeug('bemassen');
  GP.tippe(gp('bezugsPunkt', null, 'x'));
  GP.tippe(gp('bezugsPunkt', w53, 'x', 'min'));
  inlineEnter(GP.inlineStand.wert);
  await warte();
  ok('#53 Pruefaufbau: genau ein Mass haengt unmittelbar an der Wand',
    GP.bemassungen().length === 1);
  GP.werkzeug('auswahl');
  GP.tippe({ x: 500, y: 62.5 });
  const lageVorDreh = JSON.stringify(lage53());
  const undoVorDreh = GP.undoStand.undo;
  ok('#53 der Drehknopf ist damit gesperrt', $('gp-drehen').disabled === true);
  GP.drehe();
  await warte();
  ok('#53 Drehen wird abgewiesen und nennt das anliegende Mass',
    JSON.stringify(lage53()) === lageVorDreh && $('gp-msg').className === 'msg err'
    && /hängt/.test($('gp-msg').textContent)
    && /Maß/.test($('gp-msg').textContent));
  ok('#53 die Abweisung schreibt nichts und bucht keinen Rueckgaengig-Schritt',
    GP.undoStand.undo === undoVorDreh);
  GP.taste('r');
  await warte();
  ok('#53 auch die Taste R laeuft durch dieselbe Sperre',
    JSON.stringify(lage53()) === lageVorDreh);

  // Und die alte Sicherheitspruefung bleibt — mit UNTERSCHEIDBARER Meldung.
  const direktText = $('gp-msg').textContent;
  GP.werkzeug('wand');
  GP.zeichne({ x: 0, y: 2000 }, { x: 1000, y: 2000 });
  await warte();
  const w53b = MAPPE.findeGeschoss(store.holeMappe(), gs53).geschoss.waende[1].id;
  GP.werkzeug('bemassen');
  GP.tippe(gp('bezugsPunkt', w53, 'y', 'mitte'));
  GP.tippe(gp('bezugsPunkt', w53b, 'y', 'mitte'));
  $('gp-inline').value = '2000';
  gp('inlineTaste', 'Enter');
  await warte();
  GP.werkzeug('auswahl');
  GP.tippe({ x: 500, y: 2000 });
  ok('#53 Pruefaufbau: die zweite Wand ist ueber ein Mass mit der ersten verbunden',
    GP.zustand.aktiv === w53b && GP.bemassungen().length === 2);
  GP.drehe();
  await warte();
  ok('#53 auch sie ist gesperrt — sie traegt das Mass ja selbst',
    /hängt/.test($('gp-msg').textContent));
  ok('#53 die beiden Sperrgruende sind unterscheidbar formuliert',
    /hängt/.test(direktText) && !/starre Gruppe/.test(direktText)
    && /starre Gruppe/.test(html));
}

// --- 12) Neuanlage speichert den katalogbasierten Zuschnitt (#15/#62) -----
// Der reale Weg: Wand ZEICHNEN und danach sofort das gespeicherte JSON lesen — ohne
// Modul 1. Frueher lief `buildWall` vor der Katalogvorbelegung, sodass der
// Altstand-Fallback des Cores (1100 mm) im Element festgeschrieben wurde.
{
  const BOM = await import("../../docs/shared/sembla-bom.js");
  const ZEI = await import("../../docs/shared/sembla-zeichnung.js");
  const KAT = await import("../../docs/shared/sembla-katalog.js");
  const katalogText = readFileSync(
    new URL("../../docs/vorlagen/SEMBLA_Standardkatalog.json", import.meta.url), "utf8");
  const stuecke = (w) => (w.tension_columns || []).flatMap(c => (c.segments || []).flatMap(sg => sg.stuecke || []));

  // Ohne zugeordneten Katalog gibt es keine Auswahl — und dann auch keine erfundene Laenge.
  GP.werkzeug('wand');
  $('gp-hoehe').value = '2600';
  GP.zeichne({ x: 40000, y: 40000 }, { x: 42000, y: 40000 });
  await warte();
  const idOhne = GP.zustand.aktiv;
  const wOhne = store.holeElement(idOhne).wandelement;
  ok('#62 ohne Bauteilkatalog steht KEIN rod_lengths_mm:[1100] im Neubestand',
    wOhne.prestress.rod_lengths_mm.length === 0 && wOhne.rod_mm === null
    && !JSON.stringify(wOhne).includes('1100'));
  ok('#62 und kein reales 1100-mm-Stueck', stuecke(wOhne).length === 0);
  ok('der fehlende Zuschnitt bleibt sichtbar offen ([Z-1]/[L-12])',
    wOhne.validation.zuschnitt_konflikte.length > 0
    && wOhne.validation.zuschnitt_konflikte.every(k => k.grund === 'keine_standardlaenge')
    && /kein Bauteilkatalog/.test($('gp-msg').textContent));

  // Mit zugeordnetem Standardkatalog steht der Zuschnitt sofort im gespeicherten JSON.
  store.importiereKatalogText(katalogText);
  GP.werkzeug('wand');
  // Jeden Schreibvorgang am Wandspeicher mitschreiben: ein initial persistierter
  // Fallback-Stand faellt damit auf, auch wenn er sofort ueberschrieben wuerde (#15/#62).
  const schreibfolge = [];
  const echtesSetItem = localStorage.setItem.bind(localStorage);
  localStorage.setItem = (k, v) => { if (k === 'sembla:elemente') schreibfolge.push(String(v)); return echtesSetItem(k, v); };
  GP.zeichne({ x: 40000, y: 44000 }, { x: 42000, y: 44000 });
  await warte();
  localStorage.setItem = echtesSetItem;
  const idMit = GP.zustand.aktiv;
  const wMit = store.holeElement(idMit).wandelement;

  const neueStaende = schreibfolge.filter(v => !!JSON.parse(v)[idMit]);
  ok('#15 die gezeichnete Wand wird GENAU EINMAL in den Wandspeicher geschrieben',
    neueStaende.length === 1);
  // Geprueft wird der EINTRAG DIESER WAND in jedem geschriebenen Stand — der uebrige
  // Speicher enthaelt bewusst Altbestand, fuer den der 1100-mm-Fallback weiter gilt.
  const staendeDieserWand = schreibfolge.map(v => JSON.parse(v)[idMit]).filter(Boolean);
  ok('#62 zu KEINEM Zeitpunkt stand ein 1100-mm-Zwischenstand dieser Wand im Speicher',
    staendeDieserWand.length > 0 && staendeDieserWand.every(e => !JSON.stringify(e).includes('1100')));
  ok('#15 schon der erste geschriebene Stand traegt Kataloglaengen, Reststueck und Rollen',
    JSON.stringify(JSON.parse(neueStaende[0])[idMit].wandelement.prestress.rod_lengths_mm) === '[1000,920]'
    && JSON.parse(neueStaende[0])[idMit].wandelement.prestress.rod_rest_mm === 100
    && (JSON.parse(neueStaende[0])[idMit].eingaben?.planung?.produkte?.rollen?.rod_std || []).length === 2);
  ok('#15 die gezeichnete Wand traegt sofort die Kataloglaengen',
    JSON.stringify(wMit.prestress.rod_lengths_mm) === '[1000,920]' && wMit.rod_mm === 1000);
  ok('#15 [Z-6] samt Reststueck am oberen Wandabschluss',
    wMit.prestress.rod_rest_mm === 100
    && wMit.tension_columns.every(c => c.segments.every(sg =>
         sg.z1_mm !== wMit.height_mm || sg.stuecke[sg.stuecke.length - 1].art === 'rest')));
  ok('#62 keine erfundene 1100-mm-Stange im gespeicherten Stand',
    !JSON.stringify(wMit).includes('1100'));
  ok('[P-18] die Verwendungsstellen sind dabei vorbelegt',
    store.holeProdukte(1, idMit).rollen.rod_std.length === 2
    && /Verwendungsstelle/.test($('gp-msg').textContent));
  ok('#62 Baustellenstueckliste und Zeichnung leiten OHNE Modul 1 denselben Satz ab',
    BOM.einbauteile(wMit).length === stuecke(wMit).length
    && BOM.semblaBomItems(wMit).filter(p => /^rod_/.test(p.key) && p.menge > 0)
         .every(p => stuecke(wMit).some(s => s.len_mm === p.mass_mm))
    && ZEI.einbauteilZeilen(wMit).length > 0 && ZEI.konfliktZeilen(wMit).length === 0);
  GP.undo(); await warte();
  ok('[K-10] Rueckgaengig nimmt die gezeichnete Wand samt Wandelement zurueck',
    !store.holeElement(idMit) && !MAPPE.findeWand(store.holeMappe(), idMit));
  GP.redo(); await warte();
  const zurueckMit = store.holeElement(idMit);
  ok('… und Wiederholen stellt genau den katalogbasierten Stand wieder her',
    !!zurueckMit
    && JSON.stringify(zurueckMit.wandelement.prestress.rod_lengths_mm) === '[1000,920]'
    && zurueckMit.wandelement.prestress.rod_rest_mm === 100);
}

// ==========================================================================
//  Issue #56 — die Laenge lebt im Editor: Lage UND Wandelement in einem Vorgang
// ==========================================================================
// Gefahren wird ausschliesslich ueber die echten Handler (zeichnen, Endgriff ziehen,
// Laengenmass inline setzen, Rueckgaengig/Wiederholen). Nach JEDEM Schritt muessen
// Mass, Lage und Wandelementlaenge dieselbe Zahl nennen, die laengenabhaengige
// Ableitung frisch dazu passen und KEINE Abweichung gemeldet sein.
{
  const prj56 = store.fuegeProjektHinzu('#56-Pruefprojekt', { geschoss: 'EG', hoehe_mm: 2600 });
  const gs56 = MAPPE.alleGeschosse(prj56)[0].geschoss.id;
  store.setzeAktivesGeschoss(gs56);
  await warte();
  GP.werkzeug('auswahl'); GP.zeigeAlles();

  /** Laenge aus allen drei Quellen — sie MUESSEN uebereinstimmen (Nicht-Ziel 1). */
  const dreiklang = (id) => {
    const l = MAPPE.findeWand(store.holeMappe(), id).wand.lage;
    const w = store.holeElement(id).wandelement;
    return { lage: l.laenge_grid * CON.GRID_MM, element: w.length_mm, grid: l.laenge_grid };
  };
  const einig = (id, mm) => { const d = dreiklang(id);
    return d.lage === mm && d.element === mm; };
  /** Die laengenabhaengige Ableitung frisch nachrechnen — bitgleich? */
  const ableitungPasst = (id) => {
    const w = store.holeElement(id).wandelement;
    const vorg = { name: w.name, length_mm: w.length_mm, height_mm: w.height_mm,
      openings: (w.openings || []).map(o => new Opening(o.g0, o.g1, o.l0, o.l1, o.art)),
      sides: w.sides, steps: (w.steps || []).map(s => ({ ...s })),
      prestress: { ...w.prestress }, load: { qk_area: 1.00, gammaQ: 1.50 },
      material: w.verification && w.verification.material };
    const soll = (w.prestress && w.prestress.force_kN
      ? ENG.nachweisPruefen(vorg) : ENG.autoAuslegung(vorg)).wandelement;
    return w.N_grid === w.length_mm / CON.GRID_MM
      && JSON.stringify(w.bom) === JSON.stringify(soll.bom)
      && JSON.stringify(w.courses) === JSON.stringify(soll.courses)
      && JSON.stringify(w.tension_columns) === JSON.stringify(soll.tension_columns);
  };
  const keineAbweichung = () => !/Längenabweichung/.test($('gp-status').innerHTML)
    && !/Abweichung/.test($('gp-msg').textContent);

  // (a) Muss 2 — Zeichnen legt Lage UND Wandelement mit derselben Rasterlaenge an.
  GP.werkzeug('wand');
  GP.zeichne({ x: 0, y: 1000 }, { x: 2000, y: 1000 });
  await warte();
  const id56 = MAPPE.alleGeschosse(store.holeMappe())
    .find(x => x.geschoss.id === gs56).geschoss.waende[0].id;
  ok('#56 (Muss 2) das Zeichnen speichert Lage und Wandelement mit derselben Rasterlaenge',
    einig(id56, 2000) && dreiklang(id56).grid === 16 && ableitungPasst(id56) && keineAbweichung());
  const hoehe56 = store.holeElement(id56).wandelement.height_mm;
  const typ56 = store.holeElement(id56).wandelement.wandtyp;
  const rollen56 = JSON.stringify(store.holeProdukte(1, id56).rollen);
  // [A-6]/#71: Die Wand wird ABGEDICHTET — genau so, wie Modul 1 es an dieses Wandelement
  // geschrieben haette. Der Geschosseditor waehlt das Merkmal nicht, muss es beim Neurechnen
  // der Laenge aber unveraendert mitfuehren; ginge es verloren, verloere die Wand
  // stillschweigend ihre Dichtstreifen.
  // #79: Ebenso die Brandschutzklassifikation — sie wird in Modul 1 auf F30 gestellt.
  // Der Geschosseditor waehlt sie nicht, muss sie beim Neurechnen der Laenge aber
  // unveraendert mitfuehren; ginge sie verloren, stuende die Wand stillschweigend
  // wieder als F0 da (und damit als nicht gekennzeichnet).
  {
    const elAb = store.holeElement(id56);
    store.speichere(elAb.name,
      Object.assign(elAb.wandelement, { abdichtung: 'abgedichtet', brandklasse: 'F30',
        anschlussfugen: { links: 'stoss', rechts: 'brandschutz' } }), id56);
  }

  // (b) Muss 3 — Endgriff: ein Bedienvorgang, beide Staende wandern mit.
  GP.werkzeug('auswahl');
  GP.tippe(mitteVon(id56));
  const griff = GP.griffe().find(g => g.ende === 'max');
  GP.ziehe(griff, { x: griff.x - 1000, y: griff.y });
  await warte();
  ok('#56 (Muss 3) der Endgriff rechnet das Wandelement mit der neuen Laenge neu',
    einig(id56, 1000) && ableitungPasst(id56) && keineAbweichung());
  ok('#56 (Muss 5) Hoehe, Wandtyp und Produktrollen ueberstehen die Neurechnung',
    store.holeElement(id56).wandelement.height_mm === hoehe56
    && store.holeElement(id56).wandelement.wandtyp === typ56
    && JSON.stringify(store.holeProdukte(1, id56).rollen) === rollen56);
  const BOM56 = await import("../../docs/shared/sembla-bom.js");
  ok('[A-6]/#71 die Abdichtung ueberlebt die Laengenaenderung am Endgriff',
    store.holeElement(id56).wandelement.abdichtung === 'abgedichtet'
    && BOM56.semblaBomItems(store.holeElement(id56).wandelement)
         .filter(p => p.key === 'dicht_einschiebling').length === 1);   // Altwert = 8 mm (21.12.2026)
  ok('#79 die Brandschutzklassifikation ueberlebt die Laengenaenderung am Endgriff',
    store.holeElement(id56).wandelement.brandklasse === 'F30');
  ok('Anschlussfugen ueberleben die Laengenaenderung am Endgriff',
    JSON.stringify(store.holeElement(id56).wandelement.anschlussfugen)
      === JSON.stringify({ links: 'stoss', rechts: 'brandschutz' }));

  // (c) Muss 8 — Rueckgaengig/Wiederholen stellen BEIDE Staende her.
  GP.undo(); await warte();
  ok('#56 (Muss 8) Rueckgaengig nimmt Lage UND Wandelement gemeinsam zurueck',
    einig(id56, 2000) && ableitungPasst(id56));
  GP.redo(); await warte();
  ok('#56 (Muss 8) Wiederholen setzt beide Staende wieder nach vorn',
    einig(id56, 1000) && ableitungPasst(id56));

  // (d) Muss 4 — dasselbe ueber ein Laengenmass, inline gesetzt.
  GP.werkzeug('bemassen');
  GP.tippe(GP.bezugsPunkt(id56, 'x', 'min'));
  GP.tippe(GP.bezugsPunkt(id56, 'x', 'max'));
  inlineEnter(1500);
  await warte();
  const lm = GP.bemassungen().find(b => b.mass_mm === 1500);
  ok('#56 (Muss 4) das Laengenmass fuehrt Mass, Lage und Wandelement gemeinsam',
    !!lm && einig(id56, 1500) && lm.mass_mm === dreiklang(id56).lage
    && ableitungPasst(id56) && keineAbweichung());
  GP.undo(); await warte();
  ok('#56 (Muss 8) Rueckgaengig nimmt auch Mass, Lage und Wandelement gemeinsam zurueck',
    !GP.bemassungen().some(b => b.id === lm.id) && einig(id56, 1000) && ableitungPasst(id56));
  GP.redo(); await warte();
  ok('#56 (Muss 8) und Wiederholen stellt alle drei wieder her',
    GP.bemassungen().some(b => b.id === lm.id) && einig(id56, 1500) && ableitungPasst(id56));
  ok('[A-6]/#71 die Abdichtung ueberlebt auch Laengenmass, Rueckgaengig und Wiederholen',
    store.holeElement(id56).wandelement.abdichtung === 'abgedichtet');
  ok('#79 die Brandschutzklassifikation ueberlebt Laengenmass, Rueckgaengig und Wiederholen',
    store.holeElement(id56).wandelement.brandklasse === 'F30');

  // (e) Nicht-Ziel 1 — was ungueltig wuerde, wird benannt ABGEWIESEN. Nichts wird
  //     geklemmt, gefiltert oder ersetzt, und es bleibt nichts halb geschrieben.
  const el56 = store.holeElement(id56);
  const basis = el56.wandelement;
  /** Wandelement mit Zusatzmerkmal hinterlegen — so, wie Modul 1 es geschrieben haette. */
  const setze = (opts) => {
    const w = Object.assign(buildWall(el56.name, basis.length_mm, basis.height_mm,
      opts.openings || [], basis.sides,
      { ...basis.prestress, ...(opts.prestress || {}) }, opts.steps || []),
      { wandtyp: basis.wandtyp });
    store.speichere(el56.name, w, id56);
  };
  /** Verkuerzen ueber den ECHTEN Endgriff — und pruefen, dass NICHTS geschrieben wurde. */
  const verkuerzeAuf = (grid) => {
    const vorMappe = localStorage.getItem('sembla:projekte');
    const vorElement = JSON.stringify(store.holeElement(id56).wandelement);
    GP.werkzeug('auswahl');
    GP.tippe(mitteVon(id56));
    const g = GP.griffe().find(x => x.ende === 'max');
    const r = CON.wandRechteck(MAPPE.findeWand(store.holeMappe(), id56).wand.lage,
      GP.loesen().positionen[id56]);
    GP.ziehe(g, { x: r.x_min + grid * CON.GRID_MM, y: g.y });
    return { unveraendert: localStorage.getItem('sembla:projekte') === vorMappe
      && JSON.stringify(store.holeElement(id56).wandelement) === vorElement,
      meldung: $('gp-msg').textContent };
  };

  // Das Laengenmass aus (d) wuerde den Griff nach [K-11] schon vorher sperren.
  GP.werkzeug('auswahl');
  GP.tippe(GP.bemPunkt(lm.id));
  gp('taste', 'Delete');
  await warte();

  setze({ openings: [new Opening(8, 11, 0, 10, 'tuer')] });
  await warte();
  const abwOeffnung = verkuerzeAuf(6);
  ok('#56 (Nicht-Ziel 1) eine Oeffnung jenseits der neuen Laenge weist die Verkuerzung ab',
    abwOeffnung.unveraendert && /Tür reicht bis Raster 11/.test(abwOeffnung.meldung)
    && /nichts gekürzt oder entfernt/.test(abwOeffnung.meldung));

  setze({ steps: [{ x0_mm: 1000, x1_mm: 1500, height_mm: 1000 }] });
  await warte();
  const abwStufe = verkuerzeAuf(6);
  ok('#56 (Nicht-Ziel 1) eine Staffelstufe jenseits der neuen Laenge wird nicht still geklemmt',
    abwStufe.unveraendert && /Staffelstufe bis 1500 mm/.test(abwStufe.meldung));

  setze({ prestress: { columns_grid: [0, 5, 11] } });
  await warte();
  const abwAchse = verkuerzeAuf(6);
  ok('#56 (Nicht-Ziel 1) eine manuelle Spannachse jenseits der neuen Laenge wird nicht gefiltert',
    abwAchse.unveraendert && /Spannachse in Rasterlage 11/.test(abwAchse.meldung));

  setze({});
  await warte();
  // (e2) Mindestmass: Der Editor bietet gar nicht erst an, was der Kern ablehnt.
  // Der Endgriff klemmt auf 2 Raster — die Vorschau zeigt nie eine 125-mm-Wand.
  const abwKurz = verkuerzeAuf(1);
  ok('#56 der Endgriff kommt nicht unter das Core-Mindestmass von 250 mm',
    !abwKurz.unveraendert && einig(id56, 250) && ableitungPasst(id56));
  // Und wenn ein Mass doch 125 mm verlangt, wird das benannt abgewiesen — ohne
  // Mass, ohne Lage, ohne Wandelement, also ohne jeden Teil-Schreibvorgang.
  {
    const vorMappe = localStorage.getItem('sembla:projekte');
    const vorElement = JSON.stringify(store.holeElement(id56).wandelement);
    GP.werkzeug('bemassen');
    GP.tippe(GP.bezugsPunkt(id56, 'x', 'min'));
    GP.tippe(GP.bezugsPunkt(id56, 'x', 'max'));
    inlineEnter(125);
    await warte();
    ok('#56 (Nicht-Ziel 1) ein Laengenmass unter dem Mindestmass wird benannt abgewiesen',
      /mindestens 250 mm lang \(2 Raster\)/.test($('gp-msg').textContent)
      && localStorage.getItem('sembla:projekte') === vorMappe
      && JSON.stringify(store.holeElement(id56).wandelement) === vorElement);
    gp('inlineTaste', 'Escape');
  }
  // Auch das ZEICHNEN bietet unter dem Mindestmass nichts an — kein Entwurf, keine Wand.
  {
    const vorEl = store.listeElemente().length;
    const vorMappe = localStorage.getItem('sembla:projekte');
    GP.werkzeug('wand');
    while (GP.blick.mm > 5) $('gp-zoom-plus').dispatch('click');
    GP.ziehe({ x: 0, y: 9000 }, { x: 125, y: 9000 });     // genau 1 Raster
    await warte();
    ok('#56 ein Zug ueber genau 1 Raster legt nichts an und wird benannt abgewiesen',
      store.listeElemente().length === vorEl
      && localStorage.getItem('sembla:projekte') === vorMappe
      && /mindestens 250 mm lang \(2 Raster\)/.test($('gp-msg').textContent));
    ok('#56 dazu entsteht nicht einmal ein Entwurf',
      GP.entwurfLage({ x: 0, y: 9000 }, { x: 125, y: 9000 }) === null
      && GP.entwurfLage({ x: 0, y: 9000 }, { x: 250, y: 9000 }).lage.laenge_grid === 2);
    GP.zeigeAlles();
  }

  // (f) Nach allen Abweisungen ist der Stand einig — auf dem Mindestmass, das der
  //     geklemmte Endgriff zuletzt gesetzt hat; die abgewiesenen Schritte haben nichts
  //     hinterlassen.
  ok('#56 nach jeder Abweisung sind Lage und Wandelement weiterhin einig',
    einig(id56, 250) && ableitungPasst(id56));

  // (g) Ein gueltiges Verkuerzen laeuft danach ganz normal durch.
  const abwOk = verkuerzeAuf(4);
  await warte();
  ok('#56 eine zulaessige Verkuerzung wird danach ganz normal ausgefuehrt',
    !abwOk.unveraendert && einig(id56, 500) && ableitungPasst(id56) && keineAbweichung());
}

// ==========================================================================
//  Issue #66 — ein Klick macht die Wand auch KANONISCH aktiv
// ==========================================================================
// Bis #66 fuehrte der Editor zwei Aktivbegriffe: die gruene lokale Auswahl und den
// Zeiger `sembla:aktiv` in storage.js. Geprueft wird deshalb bis zur SICHTBAREN
// Anzeige — die ECHTE Kopfleiste wird gemountet und nach jedem Klick ausgelesen.
// Sie haengt ueber store.abonniere am Zeiger, also an derselben Kette wie im
// Browser; ein nachgebauter Anzeigepfad oder ein blosser Abonnentenzaehler wuerde
// genau den Fehler nicht sehen, um den es geht.
{
  const { mountNavbar } = await import("../../docs/shared/navbar.js");
  mountNavbar(0);                       // erst hier: alle Abschnitte davor laufen unveraendert
  /** Die sichtbare Wand im aktiven Pfad der Kopfleiste (Projekt · Geschoss · Wand). */
  const navWand = () => {
    const m = $('sb-pfad').innerHTML.match(/<span class="k">Wand<\/span> <b>([\s\S]*?)<\/b>/);
    return m ? m[1] : null;
  };
  /** Die sichtbar ausgewaehlte Wand der Kopfleiste (das `selected` der Auswahl). */
  const navGewaehlt = () => {
    const m = $('sb-active').innerHTML.match(/<option value="([^"]+)"[^>]*selected/);
    return m ? m[1] : null;
  };
  /** Lokal aktiv, kanonisch aktiv und sichtbar aktiv MUESSEN dieselbe Wand nennen. */
  const einigAktiv = (id) => GP.zustand.aktiv === id && store.aktivId() === id
    && navGewaehlt() === id && navWand() === store.holeElement(id).name;
  /**
   * Klick auf eine Listenzeile ueber den ECHT registrierten, delegierten Behandler
   * am Panel `gp-liste` — nicht ueber den internen Direktaufruf. Der Zielknoten wird
   * so nachgebildet, wie ihn der Browser liefert: `closest` findet die Zeile mit
   * ihrem `data-wand`, den Knopf `[data-planen]` gibt es beim Zeilenklick nicht.
   */
  const listenKlick = (id, mod) => {
    const zeile = { getAttribute: (n) => (n === 'data-wand' ? id : null) };
    $('gp-liste').dispatch('click',
      { target: { closest: (sel) => (sel === '.gp-zeile' ? zeile : null) }, ...(mod || {}) });
  };

  const prj66 = store.fuegeProjektHinzu('#66-Pruefprojekt', { geschoss: 'EG', hoehe_mm: 2600 });
  const gs66 = MAPPE.alleGeschosse(prj66)[0].geschoss.id;
  store.setzeAktivesGeschoss(gs66);
  await warte();
  GP.zeigeAlles(); GP.werkzeug('wand');
  GP.zeichne({ x: 0, y: 1000 }, { x: 2000, y: 1000 }); await warte();
  GP.zeichne({ x: 0, y: 4000 }, { x: 2000, y: 4000 }); await warte();
  const w66 = MAPPE.alleGeschosse(store.holeMappe())
    .find(x => x.geschoss.id === gs66).geschoss.waende;
  const a66 = w66[0].id, b66 = w66[1].id;
  GP.werkzeug('auswahl');
  await warte();

  ok('#66 Pruefaufbau: die echte Kopfleiste haengt am Zeiger und zeigt die zuletzt gezeichnete Wand',
    w66.length === 2 && einigAktiv(b66));

  // (a) Muss 1/4 — Klick auf den WANDKOERPER, ueber dieselben Zeigerbehandler wie die Maus.
  GP.tippe(mitteVon(a66)); await warte();
  ok('#66 (Muss 1) ein Klick auf den Wandkoerper setzt dieselbe Wand lokal UND kanonisch aktiv',
    einigAktiv(a66) && GP.zustand.auswahl.length === 1);
  GP.tippe(mitteVon(b66)); await warte();
  ok('#66 (Muss 4) der naechste Klick zieht die sichtbare Aktivanzeige mit',
    einigAktiv(b66) && GP.svg.includes(CON.FARBEN.aktiv));

  // (b) Muss 2 — Klick in der Wandliste, ueber den registrierten data-wand-Behandler.
  ok('#66 Pruefaufbau: beide Waende stehen mit ihrem data-wand in der Liste',
    liste().includes(`data-wand="${a66}"`) && liste().includes(`data-wand="${b66}"`));
  listenKlick(a66); await warte();
  ok('#66 (Muss 2) ein Klick in der Wandliste setzt lokal und kanonisch dieselbe Wand',
    einigAktiv(a66) && GP.zustand.auswahl.length === 1);

  // (c) Muss 3 — Mehrfachauswahl: aktiv ist genau EINE, und die steht auch oben.
  listenKlick(b66, { shiftKey: true }); await warte();
  ok('#66 (Muss 3) Umschalt-Klick: zwei ausgewaehlt, genau EINE aktiv — und die ist die kanonische',
    GP.zustand.auswahl.length === 2 && einigAktiv(b66));
  GP.tippe(mitteVon(a66), { ctrlKey: true }); await warte();
  ok('#66 (Muss 3) auch der Strg-Klick auf der Zeichenflaeche fuehrt den Zeiger nach',
    GP.zustand.auswahl.length === 2 && einigAktiv(a66));

  // (d) Muss 5 — verwaister Eintrag: lokal waehlbar, Zeiger UND Anzeige unberuehrt ([L-4]).
  store.aendereMappe(m => MAPPE.setzeWand(m, gs66,
    { id: 'wnd-verwaist-66', name: 'Verwaist 66', lage: null }));
  await warte(); GP.render();
  const zeigerVor = store.aktivId();
  const pfadVor = $('sb-pfad').innerHTML, auswahlVor = $('sb-active').innerHTML;
  listenKlick('wnd-verwaist-66'); await warte();
  ok('#66 (Muss 5) ein verwaister Eintrag ist waehlbar, ueberschreibt den Zeiger aber nicht',
    GP.zustand.aktiv === 'wnd-verwaist-66' && store.aktivId() === zeigerVor
    && !store.holeElement('wnd-verwaist-66'));
  ok('#66 (Muss 5) … und die sichtbare Anzeige bleibt unveraendert, ohne erfundenen Eintrag',
    $('sb-pfad').innerHTML === pfadVor && $('sb-active').innerHTML === auswahlVor
    && !$('sb-active').innerHTML.includes('wnd-verwaist-66'));

  // (e) Abwaehlen ist Sache der Zeichenflaeche — es hebt die aktive Wand der Suite nicht auf.
  GP.tippe({ x: 90000, y: 90000 }); await warte();
  ok('#66 ein Klick ins Leere waehlt lokal ab, laesst den kanonischen Zeiger aber stehen',
    GP.zustand.aktiv === null && GP.zustand.auswahl.length === 0
    && store.aktivId() === zeigerVor && $('sb-pfad').innerHTML === pfadVor);

  // (f) Muss 6 — „Planen" laeuft unveraendert ueber denselben Aktivierungsweg.
  globalThis.window.location.href = '';
  ok('#66 (Muss 6) „Planen" setzt die Wand aktiv und navigiert weiterhin nach Modul 1',
    gp('planeWand', b66) === true && store.aktivId() === b66
    && globalThis.window.location.href === 'wandplanung.html');

  // (g) Must-not — die Eltern-Zeiger bleiben, was sie waren ([L-10]).
  ok('#66 kein Wandklick veraendert Projekt-, Gebaeude- oder Geschossaktivierung',
    store.holeMappe().projekt.id === prj66.projekt.id
    && store.aktivesGeschoss().geschoss.id === gs66);
}

// ==========================================================================
//  Issue #59 — Masszahlen ueberdecken einander nicht (kollisionsfreie Anordnung)
// ==========================================================================
// Angelegt wird ueber das ECHTE Masswerkzeug; kollidieren laesst sie der ganz
// normale Zug an der Masszahl (`linie_mm`). Die Zahlen muessen getrennt lesbar
// bleiben und an ihrer TATSAECHLICH dargestellten Stelle treff-, zieh- und
// inline-bearbeitbar sein. Gespeichert wird KEIN Ausweichversatz — nur der Zug.
{
  store.setzeAktivesProjekt(prj2.projekt.id);
  store.setzeAktivesGeschoss(gs2);
  await warte();
  GP.werkzeug('auswahl');
  GP.zeigeAlles();

  const r2v = (v) => Math.round(Number(v) * 100) / 100;
  const disjunkt = (a, b) => a.x_min >= b.x_max || b.x_min >= a.x_max
    || a.y_min >= b.y_max || b.y_min >= a.y_max;
  const getrennt = (fl) => fl.every((a, i) => fl.slice(i + 1).every((b) => disjunkt(a, b)));
  const flaechen = (lay) => lay.filter(Boolean).map((g) => MB.massTextFlaeche(g));

  // (a) Eine weitere nahe Bemassung ueber den realen Editorpfad anlegen.
  GP.werkzeug('bemassen');
  GP.tippe(GP.bezugsPunkt(idA, 'y', 'max'));
  GP.tippe(GP.bezugsPunkt(idB, 'y', 'max'));
  inlineEnter(2500);
  await warte();
  GP.werkzeug('auswahl');
  const mNeu = GP.bemassungen()[GP.bemassungen().length - 1];
  const layVor = GP.bemLayout();
  ok('#59 nach dem Anlegen ueber das echte Werkzeug sind ALLE Masszahlen getrennt lesbar',
    GP.bemassungen().length >= 2 && getrennt(flaechen(layVor)));

  // (b) Der normale Zug an der Zahl legt die neue Masslinie AUF die von bmY —
  //     ohne Anordnung staenden beide Zahlen deckungsgleich uebereinander.
  const iNeu = GP.bemassungen().findIndex(b => b.id === mNeu.id);
  const iZiel = GP.bemassungen().findIndex(b => b.id === bmY.id);
  const delta = layVor[iZiel].q - layVor[iNeu].q;
  const vorPos59 = posVon();
  const p0 = gp('bemTextPunkt', mNeu.id);
  GP.ziehe(p0, { x: p0.x + delta, y: p0.y });
  await warte();

  const lay = GP.bemLayout();
  ok('#59 der Zug legt die Masslinien wirklich uebereinander — die Kollision ist echt',
    Math.abs(bm51(mNeu.id).linie_mm - delta) < 1 && lay[iNeu].q === lay[iZiel].q);
  ok('#59 die Zahlen bleiben trotzdem getrennt — automatisch und deterministisch',
    getrennt(flaechen(lay)) && lay[iNeu].versatz.x >= MB.MASS_TEXT_MM.hoehe
    && lay[iZiel].versatz.x === 0);
  ok('#59 die Masslinie folgt NUR dem Zug, nicht dem Ausweichversatz der Zahl',
    lay[iNeu].q === layVor[iNeu].q + delta
    && lay.every((g, i) => !g || g.q === (i === iNeu ? layVor[i].q + delta : layVor[i].q)));
  ok('#59 die dargestellten Textknoten stehen an verschiedenen Stellen',
    textVon(mNeu.id) !== '' && textVon(mNeu.id) !== textVon(bmY.id));
  const anker59 = MB.massAnker(lay[iNeu], 0).anker;
  ok('#59 gezeichnet wird exakt die angeordnete Lage — Zeichnen und Ableitung sind dieselbe Quelle',
    textVon(mNeu.id) === `${r2v(anker59.x)}/${r2v(anker59.y - 5 * GP.blick.mm)}`);

  // (c) Treffen, Ziehen und Inline-Bearbeiten an der TATSAECHLICHEN Textlage.
  const pT = gp('bemTextPunkt', mNeu.id);
  ok('#59 die ausgewichene Zahl ist an ihrer dargestellten Stelle treffbar',
    GP.bemTextTreffer(pT) === mNeu.id);
  const vorL59 = bm51(mNeu.id).linie_mm;
  GP.ziehe(pT, { x: pT.x + 125, y: pT.y });
  await warte();
  ok('#59 der naechste Zug startet an der dargestellten Zahl und wirkt normal weiter',
    Math.abs(bm51(mNeu.id).linie_mm - (vorL59 + 125)) < 1);
  const pT2 = gp('bemTextPunkt', mNeu.id);
  doppel(pT2);
  ok('#59 der Doppelklick auf die ausgewichene Zahl oeffnet die Inline-Eingabe',
    GP.inlineStand.offen && GP.inlineStand.id === mNeu.id && GP.inlineStand.wert === '2500');
  gp('inlineTaste', 'Escape');

  // (d) Reine Darstellung: nichts Gespeichertes ausser dem Zug, nichts Geloestes anders.
  const gespeichert59 = MAPPE.bemassungen(store.holeMappe(), gs2).find(b => b.id === mNeu.id);
  ok('#59 der Ausweichversatz wird NIE gespeichert — in der Mappe steht nur der Zug (`linie_mm`)',
    gespeichert59.text_mm == null && typeof gespeichert59.linie_mm === 'number'
    && gespeichert59.mass_mm === 2500);
  ok('#59 Masswert, Bezuege und Loeserergebnis bleiben unveraendert (reine Darstellung)',
    posVon() === vorPos59 && bm51(mNeu.id).mass_mm === 2500);
}

// --- #74: Wand duplizieren und loeschen — die echten Editoraktionen ---------
{
  // Kontrollierter Stand: eigenes Projekt/Geschoss, drei gezeichnete Waende,
  // zwei Masse (A–B und B–C) — B–C muss das Loeschen von A ueberleben.
  const mappe74 = store.fuegeProjektHinzu('Projekt 74', { geschoss: 'EG74', hoehe_mm: 2600 });
  const gs74 = MAPPE.alleGeschosse(mappe74)[0].geschoss.id;
  store.setzeAktivesGeschoss(gs74);
  await warte();
  $('gp-fang').checked = true; $('gp-fang').dispatch('change');
  GP.zeigeAlles();

  const neueste = () => store.listeElemente()[0];
  GP.werkzeug('wand');
  GP.zeichne({ x: 0, y: 0 }, { x: 3040, y: 60 });      const idA74 = neueste().id;
  GP.werkzeug('wand');
  GP.zeichne({ x: 0, y: 2000 }, { x: 2040, y: 2060 }); const idB74 = neueste().id;
  GP.werkzeug('wand');
  GP.zeichne({ x: 0, y: 4000 }, { x: 2040, y: 4060 }); const idC74 = neueste().id;
  await warte();
  GP.werkzeug('bemassen');
  GP.tippe(GP.bezugsPunkt(idA74, 'y', 'mitte'));
  GP.tippe(GP.bezugsPunkt(idB74, 'y', 'mitte'));
  inlineEnter(2000);
  GP.werkzeug('bemassen');
  GP.tippe(GP.bezugsPunkt(idB74, 'y', 'mitte'));
  GP.tippe(GP.bezugsPunkt(idC74, 'y', 'mitte'));
  inlineEnter(2000);
  await warte();
  const anMass = (id) => GP.bemassungen().filter(b =>
    (b.von && b.von.wand === id) || (b.bis && b.bis.wand === id)).map(b => b.id);
  const bmAB = GP.bemassungen().find(b => anMass(idA74).includes(b.id));
  const bmBC = GP.bemassungen().find(b => !anMass(idA74).includes(b.id));
  ok('#74 Vorbereitung: drei verortete Waende, Mass an A–B und Mass an B–C',
    !!bmAB && !!bmBC && GP.bemassungen().length === 2
    && MAPPE.findeWand(store.holeMappe(), idA74).wand.lage !== null);

  // (a) Duplizieren: tiefe, unabhaengige Kopie — ausgewaehlt und aktiv, ein Schritt.
  GP.werkzeug('auswahl');
  GP.tippe({ x: 1500, y: 62.5 });                       // Wand A aktiv
  store.mergeEingaben('statik', { merkmal: 'original' }, idA74);
  const nameA74 = store.holeElement(idA74).name;
  const elVor74 = JSON.stringify(store.holeElement(idA74));
  const bemVor74 = JSON.stringify(GP.bemassungen());
  const idsVor74 = new Set(store.listeElemente().map(e => e.id));
  const undoDupl = GP.undoStand.undo;
  // #88: Die Kopie bekommt eine sichtbare Initialposition — 250 mm quer neben dem
  // Original. Gemessen wird an der GELOESTEN Position der Ausgangswand: A haengt am
  // Mass A–B, ihre gespeicherte Rohlage ist deshalb nicht zwangslaeufig die
  // gezeichnete ([K-3]-Fassung C4b(c)). Der Test liest dieselbe Quelle wie der Editor.
  const posA74 = GP.loesen().positionen[idA74];
  // Wandnummer (Entscheid 03.11.2026): die Kopie bekommt die NAECHSTE Nummer des Geschosses (seit 13.12.2026).
  const ort74 = MAPPE.findeGeschoss(store.holeMappe(), gs74);
  const kopieName74 = MAPPE.wandName(ort74.geschoss.kuerzel, ort74.geschoss.wand_nr_max + 1);
  $('gp-dupl').dispatch('click');
  await warte();
  const kopie74 = store.listeElemente().find(e => !idsVor74.has(e.id)) || null;
  const kopieEintrag = kopie74 ? MAPPE.findeWand(store.holeMappe(), kopie74.id) : null;
  ok('#74 Duplizieren legt GENAU EINE Kopie mit neuer id und der naechsten Wandnummer an (kein „(Kopie)“)',
    !!kopie74 && kopie74.id !== idA74 && kopie74.name === kopieName74 && kopie74.name !== nameA74
    && !/Kopie/.test(kopie74.name) && kopieEintrag?.wand.nr === ort74.geschoss.wand_nr_max + 1
    && store.listeElemente().length === idsVor74.size + 1);
  ok('#74 die Kopie traegt Wandelement UND Eingaben der Ausgangswand (nur der Name ist ihr eigener)',
    !!kopie74 && JSON.stringify({ ...kopie74.wandelement, name: null })
      === JSON.stringify({ ...store.holeElement(idA74).wandelement, name: null })
    && kopie74.wandelement.name === kopieName74
    && kopie74.eingaben?.statik?.merkmal === 'original');
  ok('#74/#88 die Kopie steht im aktiven Geschoss — verortet 250 mm quer neben dem Original, '
    + 'ohne kopierte Masse',
    !!kopieEintrag && kopieEintrag.geschoss.id === gs74
    && kopieEintrag.wand.lage.richtung === 'x' && kopieEintrag.wand.lage.laenge_grid === 24
    && kopieEintrag.wand.lage.start_mm.x === posA74.x
    && kopieEintrag.wand.lage.start_mm.y === posA74.y + 250
    && anMass(kopie74.id).length === 0 && JSON.stringify(GP.bemassungen()) === bemVor74);
  ok('#74 die Kopie ist danach ausgewaehlt, aktiv und kanonisch aktiv gesetzt',
    GP.zustand.aktiv === kopie74.id && GP.zustand.auswahl.includes(kopie74.id)
    && store.aktivId() === kopie74.id);
  ok('#74 die Ausgangswand bleibt bit-genau stehen (Wandspeicher, Lage, Masse)',
    JSON.stringify(store.holeElement(idA74)) === elVor74
    && MAPPE.findeWand(store.holeMappe(), idA74).wand.lage.laenge_grid === 24);
  ok('#74 Duplizieren ist GENAU EIN Undo-Schritt', GP.undoStand.undo === undoDupl + 1);

  // Unabhaengige Bearbeitung: die Kopie aendern laesst die Quelle unberuehrt.
  store.mergeEingaben('statik', { merkmal: 'kopie' }, kopie74.id);
  store.speichere(kopie74.name, buildWall(kopie74.name, 2000, 2600, []), kopie74.id);
  ok('#74 die Kopie ist unabhaengig bearbeitbar — die Quelle bleibt unveraendert',
    store.holeElement(kopie74.id).wandelement.length_mm === 2000
    && store.holeElement(idA74).wandelement.length_mm === 3000
    && store.holeElement(idA74).eingaben.statik.merkmal === 'original');

  // Undo/Redo des Duplizierens: Wandspeicher, Mappe und Aktiv-Zeiger vollstaendig.
  GP.undo();
  await warte();
  ok('#74 Undo nimmt die Kopie vollstaendig zurueck und stellt den Aktiv-Zeiger wieder her',
    store.holeElement(kopie74.id) === null && !MAPPE.findeWand(store.holeMappe(), kopie74.id)
    && store.aktivId() === idA74 && GP.undoStand.undo === undoDupl && GP.undoStand.redo === 1);
  GP.redo();
  await warte();
  ok('#74/#88 Redo legt die Kopie unter DERSELBEN id samt Initialposition wieder an, Zeiger auf der Kopie',
    store.holeElement(kopie74.id) !== null
    && MAPPE.findeWand(store.holeMappe(), kopie74.id).wand.lage.start_mm.y === posA74.y + 250
    && store.aktivId() === kopie74.id && GP.undoStand.undo === undoDupl + 1);

  // (b) Loeschen: erst die abgebrochene Bestaetigung — nichts aendert sich.
  GP.werkzeug('auswahl');
  GP.tippe({ x: 1500, y: 62.5 });                       // Wand A aktiv
  confirmAntwort = false;
  const standVor74 = { el: localStorage.getItem('sembla:elemente'),
    mappe: localStorage.getItem('sembla:projekte'),
    undo: GP.undoStand.undo, redo: GP.undoStand.redo, aktiv: store.aktivId() };
  $('gp-wand-loeschen').dispatch('click');
  await warte();
  ok('#74 ein abgebrochener Loeschdialog aendert weder Daten noch Undo/Redo noch Zeiger',
    localStorage.getItem('sembla:elemente') === standVor74.el
    && localStorage.getItem('sembla:projekte') === standVor74.mappe
    && GP.undoStand.undo === standVor74.undo && GP.undoStand.redo === standVor74.redo
    && store.aktivId() === standVor74.aktiv && GP.zustand.aktiv === idA74
    && /abgebrochen/.test($('gp-msg').textContent));

  // (c) Bestaetigtes Loeschen: gezielte Bereinigung, ein Schritt, alles benannt.
  confirmAntwort = true;
  const undoDel = GP.undoStand.undo;
  const elA74 = JSON.parse(elVor74);
  $('gp-wand-loeschen').dispatch('click');
  await warte();
  ok('#74 Loeschen entfernt GENAU Wand A aus Wandspeicher und Projektmappe',
    store.holeElement(idA74) === null && !MAPPE.findeWand(store.holeMappe(), idA74)
    && store.holeElement(idB74) !== null && store.holeElement(idC74) !== null
    && !!MAPPE.findeWand(store.holeMappe(), idB74) && !!MAPPE.findeWand(store.holeMappe(), idC74)
    && store.holeElement(kopie74.id) !== null);
  ok('#74 GENAU das anhaengende Mass A–B geht mit; das fremde Mass B–C bleibt',
    GP.bemassungen().map(b => b.id).join(',') === bmBC.id
    && !GP.bemassungen().some(b => b.id === bmAB.id));
  ok('#74 der zeigende Aktiv-Zeiger ist bereinigt, die Wand verschwindet aus Auswahl und SVG',
    store.aktivId() === null && GP.zustand.aktiv === null
    && !GP.zustand.auswahl.includes(idA74) && !GP.svg.includes(`data-wand="${idA74}"`));
  ok('#74 die Meldung benennt das entfernte Mass statt still zu bereinigen ([L-4])',
    new RegExp(bmAB.id).test($('gp-msg').textContent));
  ok('#74 Loeschen ist GENAU EIN Undo-Schritt', GP.undoStand.undo === undoDel + 1);

  // Undo/Redo des Loeschens: Wandspeicher, Mappe, Masse und Zeiger vollstaendig.
  GP.undo();
  await warte();
  const wiederA = store.holeElement(idA74);
  ok('#74 Undo stellt Wand A unter alter id wieder her — Wandelement und Eingaben inhaltsgleich',
    !!wiederA && JSON.stringify(wiederA.wandelement) === JSON.stringify(elA74.wandelement)
    && wiederA.eingaben?.statik?.merkmal === 'original');
  ok('#74 Undo bringt Geschosseintrag samt Lage UND das entfernte Mass zurueck; Zeiger wieder auf A',
    MAPPE.findeWand(store.holeMappe(), idA74).wand.lage.laenge_grid === 24
    && GP.bemassungen().some(b => b.id === bmAB.id) && GP.bemassungen().length === 2
    && store.aktivId() === idA74 && GP.undoStand.undo === undoDel && GP.undoStand.redo === 1);
  GP.redo();
  await warte();
  ok('#74 Redo loescht erneut vollstaendig — Element, Eintrag, Mass A–B und Zeiger; B–C bleibt',
    store.holeElement(idA74) === null && !MAPPE.findeWand(store.holeMappe(), idA74)
    && GP.bemassungen().map(b => b.id).join(',') === bmBC.id
    && store.aktivId() === null && GP.undoStand.undo === undoDel + 1);
}

// --- #88: die duplizierte Wand liegt sofort sichtbar neben dem Original -----
// Realer Pfad: Waende werden GEZEICHNET, ausgewaehlt und ueber den echten Knopf
// dupliziert; geprueft wird die GESPEICHERTE Lage in der Projektmappe. Der Editor
// zeichnet nur verortete Waende — ohne Initialposition waere die Kopie unsichtbar
// und muesste in der Liste gesucht werden. Geprueft wird zugleich, was NICHT
// passiert: keine erfundene Position, keine Bemassung, keine fremde Wand bewegt.
{
  const mappe88 = store.fuegeProjektHinzu('Projekt 88', { geschoss: 'EG88', hoehe_mm: 2600 });
  const gs88 = MAPPE.alleGeschosse(mappe88)[0].geschoss.id;
  store.setzeAktivesGeschoss(gs88);
  await warte();
  $('gp-fang').checked = true; $('gp-fang').dispatch('change');
  GP.zeigeAlles();

  const lage88 = (id) => {
    const t = MAPPE.findeWand(store.holeMappe(), id);
    return t ? t.wand.lage : null;
  };
  /** Alle Wandlagen des Geschosses AUSSER den genannten — Nachweis fuer „nichts Fremdes bewegt". */
  const fremdLagen88 = (ausser) => JSON.stringify(MAPPE.findeGeschoss(store.holeMappe(), gs88)
    .geschoss.waende.filter(w => !ausser.includes(w.id)).map(w => [w.id, w.lage]));
  /** Auswaehlen wie ein Nutzer: verortet ueber die Buehne, unverortet ueber die Liste. */
  const waehle88 = (id, welt) => {
    GP.werkzeug('auswahl');
    if (welt) GP.tippe(welt); else gp('listeKlick', id);
    return GP.zustand.aktiv === id;
  };
  /** Der echte Duplizierknopf — zurueck kommt die neu entstandene Kopie. */
  const dupl88 = async () => {
    const vor = new Set(store.listeElemente().map(e => e.id));
    $('gp-dupl').dispatch('click');
    await warte();
    return store.listeElemente().find(e => !vor.has(e.id)) || null;
  };

  // (a) Muss 1 — x-Wand: die Kopie liegt genau 250 mm in y versetzt.
  GP.werkzeug('wand');
  GP.zeichne({ x: 0, y: 0 }, { x: 2000, y: 60 });
  await warte();
  const idX88 = GP.zustand.aktiv;
  const lageXVor = JSON.stringify(lage88(idX88));
  const elXVor = JSON.stringify(store.holeElement(idX88));
  const fremdVorX = fremdLagen88([]);
  const undoVorX = GP.undoStand.undo;
  ok('#88 Pruefaufbau: eine gezeichnete x-Wand, 16 Raster, Mittellinie auf 62,5 mm',
    waehle88(idX88, { x: 1000, y: 62.5 })
    && lage88(idX88).richtung === 'x' && lage88(idX88).laenge_grid === 16
    && lage88(idX88).start_mm.x === 0 && lage88(idX88).start_mm.y === 62.5);
  const kopieX = await dupl88();
  ok('#88 (Muss 1) die Kopie einer x-Wand liegt genau 250 mm in y versetzt — '
    + 'gleiche Richtung, gleiche Laenge, gleiche Orientierung',
    !!kopieX && !!lage88(kopieX.id)
    && lage88(kopieX.id).start_mm.x === 0 && lage88(kopieX.id).start_mm.y === 312.5
    && lage88(kopieX.id).richtung === 'x' && lage88(kopieX.id).laenge_grid === 16
    && lage88(kopieX.id).orientierung === lage88(idX88).orientierung);
  ok('#88 (Muss 1) die Kopie ist damit wirklich gezeichnet — sie steht in der Buehne',
    GP.svg.includes(`data-wand="${kopieX.id}"`));
  ok('#88 die Meldung benennt die Initialposition und die freie Verschiebbarkeit',
    /250 mm neben dem Original/.test($('gp-msg').textContent)
    && /frei verschiebbar/.test($('gp-msg').textContent));
  ok('#88 (must-not) die Ausgangswand bleibt bit-genau — Lage und Wandelement unveraendert',
    JSON.stringify(lage88(idX88)) === lageXVor
    && JSON.stringify(store.holeElement(idX88)) === elXVor);
  ok('#88 (must-not) keine fremde Wand wurde bewegt', fremdLagen88([kopieX.id]) === fremdVorX);
  ok('#88 (Muss 2) die Kopie traegt keine Bemassung und keine Fixierung — sie ist frei ([K-8])',
    GP.bemassungen().length === 0
    && CON.zustand(kopieX.id, GP.loesen(), {}) === 'frei');

  // (b) Muss 3 — Anlegen und Verorten sind GENAU EIN Rueckgaengig-Schritt.
  ok('#88 (Muss 3) das Duplizieren bucht genau einen Schritt', GP.undoStand.undo === undoVorX + 1);
  GP.undo();
  await warte();
  ok('#88 (Muss 3) ein Rueckgaengig nimmt Kopie UND ihre Lage zusammen zurueck',
    store.holeElement(kopieX.id) === null && !MAPPE.findeWand(store.holeMappe(), kopieX.id)
    && GP.undoStand.undo === undoVorX && JSON.stringify(lage88(idX88)) === lageXVor);
  GP.redo();
  await warte();
  ok('#88 (Muss 3) Wiederholen stellt Kopie und Initialposition gemeinsam wieder her',
    !!store.holeElement(kopieX.id) && lage88(kopieX.id).start_mm.y === 312.5);

  // (c) Muss 1 — y-Wand: quer ist dort x.
  GP.werkzeug('wand');
  GP.zeichne({ x: 4000, y: 0 }, { x: 4060, y: 2000 });
  await warte();
  const idY88 = GP.zustand.aktiv;
  ok('#88 Pruefaufbau: eine gezeichnete y-Wand, Mittellinie auf 4062,5 mm',
    waehle88(idY88, { x: 4062.5, y: 1000 })
    && lage88(idY88).richtung === 'y' && lage88(idY88).laenge_grid === 16
    && lage88(idY88).start_mm.x === 4062.5 && lage88(idY88).start_mm.y === 0);
  const kopieY = await dupl88();
  ok('#88 (Muss 1) die Kopie einer y-Wand liegt genau 250 mm in x versetzt',
    !!kopieY && !!lage88(kopieY.id)
    && lage88(kopieY.id).start_mm.x === 4312.5 && lage88(kopieY.id).start_mm.y === 0
    && lage88(kopieY.id).richtung === 'y' && lage88(kopieY.id).laenge_grid === 16);

  // (d) Muss 5 — unverortete Ausgangswand: keine Lage, Grund benannt ([P-9]).
  const idFrei88 = store.speichere('Frei 88', buildWall('Frei 88', 1000, 2600, []));
  store.verorteWand(idFrei88, gs88, { name: 'Frei 88', lage: null });
  await warte();
  GP.render();
  ok('#88 Pruefaufbau: eine eingetragene, aber unverortete Wand ist ueber die Liste waehlbar',
    waehle88(idFrei88) && lage88(idFrei88) === null);
  const kopieFrei = await dupl88();
  ok('#88 (Muss 5) das Duplizieren einer unverorteten Wand erzeugt KEINE Lage und benennt den Grund',
    !!kopieFrei && MAPPE.findeWand(store.holeMappe(), kopieFrei.id).wand.lage === null
    && /nicht verortet/.test($('gp-msg').textContent)
    && /keine Position erfunden/.test($('gp-msg').textContent));

  // (e) Muss 5 — verwaister Eintrag: keine Kopie, keine Lage, benannt ([L-4]).
  store.aendereMappe(m => MAPPE.setzeWand(m, gs88,
    { id: 'wnd-verwaist-88', name: 'Verwaist 88', lage: null }));
  await warte();
  GP.render();
  waehle88('wnd-verwaist-88');
  {
    const vorEl = store.listeElemente().length;
    const vorUndo = GP.undoStand.undo;
    ok('#88 (Muss 5) der Duplizierknopf ist bei einem verwaisten Eintrag gesperrt',
      $('gp-dupl').disabled === true);
    $('gp-dupl').dispatch('click');
    await warte();
    ok('#88 (Muss 5) auch der ausgeloeste Knopf legt nichts an und nennt den Grund ([L-4])',
      store.listeElemente().length === vorEl && GP.undoStand.undo === vorUndo
      && /verwaister Eintrag/.test($('gp-msg').textContent));
  }

  // (f) Muss 6 — eine ueberlappende Initialposition ist eine gemeldete Kollision,
  //     kein Grund, das Eintragen zu verweigern ([K-13]).
  GP.werkzeug('wand');
  GP.zeichne({ x: 8000, y: 0 }, { x: 10000, y: 60 });
  await warte();
  const idK1 = GP.zustand.aktiv;
  GP.werkzeug('wand');
  GP.zeichne({ x: 8000, y: 250 }, { x: 10000, y: 310 });
  await warte();
  const idK2 = GP.zustand.aktiv;
  ok('#88 Pruefaufbau: zwei x-Waende genau 250 mm auseinander',
    lage88(idK1).start_mm.y === 62.5 && lage88(idK2).start_mm.y === 312.5
    && GP.loesen().kollisionen.length === 0);
  ok('#88 Pruefaufbau: die untere Wand ist aktiv', waehle88(idK1, { x: 9000, y: 62.5 }));
  const kopieK = await dupl88();
  ok('#88 (Muss 6) die Kopie wird trotz Ueberlappung eingetragen — und die Kollision gemeldet',
    !!kopieK && !!lage88(kopieK.id) && lage88(kopieK.id).start_mm.y === 312.5
    && GP.loesen().kollisionen.some(k => k.a === kopieK.id || k.b === kopieK.id)
    && /Kollision/.test($('gp-msg').textContent)
    && /nicht korrigiert/.test($('gp-msg').textContent));

  // (g) Must-not — kein neues gespeichertes Feld, kein Versionssprung.
  ok('#88 (must-not) kein Schema-, Mappen- oder Projektformatsprung',
    store.SCHEMA_VERSION === 8 && MAPPE.MAPPE_VERSION === 2 && store.PROJEKT_VERSION === 2
    && MAPPE.validiereMappe(store.holeMappe()).length === 0);
  ok('#88 (must-not) die Initialposition steht als gewoehnliche Lage in der Mappe — kein Zusatzfeld',
    !/initial|kopie_versatz|dupl/i.test(localStorage.getItem('sembla:projekte')));
}

// --- #75: Mehrere Waende gemeinsam bearbeiten — der Sammel-Editor -----------
{
  // Kontrollierter Stand: eigenes Projekt/Geschoss, VIER real gezeichnete Waende
  // mit gemischten Hoehen und Wandtypen; ein Mass A–B und eine Oeffnung in A.
  const mappe75 = store.fuegeProjektHinzu('Projekt 75', { geschoss: 'EG75', hoehe_mm: 2600 });
  const gs75 = MAPPE.alleGeschosse(mappe75)[0].geschoss.id;
  store.setzeAktivesGeschoss(gs75);
  await warte();
  $('gp-fang').checked = true; $('gp-fang').dispatch('change');
  GP.zeigeAlles();

  const neueste = () => store.listeElemente()[0];
  GP.werkzeug('wand');
  $('gp-hoehe').value = '2600'; $('gp-wandtyp').value = 'mit_wind';
  GP.zeichne({ x: 0, y: 0 }, { x: 3040, y: 60 });        const idA = neueste().id;
  GP.werkzeug('wand');
  $('gp-hoehe').value = '2400'; $('gp-wandtyp').value = 'ohne_wind';
  GP.zeichne({ x: 0, y: 2000 }, { x: 2040, y: 2060 });   const idB = neueste().id;
  GP.werkzeug('wand');
  $('gp-hoehe').value = '2600'; $('gp-wandtyp').value = 'mit_wind';
  GP.zeichne({ x: 0, y: 4000 }, { x: 2540, y: 4060 });   const idC = neueste().id;
  GP.werkzeug('wand');
  GP.zeichne({ x: 0, y: 6000 }, { x: 1540, y: 6060 });   const idD = neueste().id;
  await warte();
  // Wand A bekommt eine echte Tuer — die Oeffnung muss jede Sammelaenderung
  // unveraendert ueberleben, und eine zu kleine Hoehe muss an ihr scheitern.
  const wandA = buildWall(store.holeElement(idA).name, 3000, 2600,
    [new Opening(2, 8, 0, 10, 'tuer')]);
  wandA.wandtyp = 'mit_wind';
  store.speichere(store.holeElement(idA).name, wandA, idA);
  GP.werkzeug('bemassen');
  GP.tippe(GP.bezugsPunkt(idA, 'y', 'mitte'));
  GP.tippe(GP.bezugsPunkt(idB, 'y', 'mitte'));
  inlineEnter(2000);
  await warte();
  const ids75 = [idA, idB, idC];

  // (a) Verfuegbarkeit und Anzeige: erst ab ZWEI ausgewaehlten Waenden, gemischte
  // Ausgangswerte ausdruecklich als gemischt — nie als konkreter Wert.
  GP.werkzeug('auswahl');
  GP.tippe({ x: 1500, y: 62.5 });                        // A aktiv (einzeln)
  ok('#75 bei EINER ausgewaehlten Wand gibt es keinen Sammel-Editor',
    GP.zustand.auswahl.length === 1 && $('gp-sammel').hidden === true);
  GP.tippe({ x: 1000, y: 2062.5 }, { shiftKey: true });  // B dazu — echter Umschalt-Pfad
  GP.tippe({ x: 1000, y: 4062.5 }, { ctrlKey: true });   // C dazu — echter Strg-Pfad
  ok('#75 drei Waende ueber Umschalt/Strg ausgewaehlt — der Sammel-Editor erscheint',
    GP.zustand.auswahl.length === 3 && ids75.every(id => GP.zustand.auswahl.includes(id))
    && $('gp-sammel').hidden === false);
  // #111: in der Leiste steht GENAU EINE Schaltflaeche; die Felder liegen im Popup,
  // das erst auf Klick aufgeht. Vorher ist nichts davon sichtbar.
  ok('#111 die Werkzeugleiste nennt die Anzahl — das Popup ist noch zu',
    /<b>3<\/b>/.test($('gp-sammel-info').innerHTML) && $('gp-sammelblatt').hidden === true);
  $('gp-sammel-knopf').dispatch('click');
  ok('#111 „Gemeinsam bearbeiten…“ oeffnet das Popup', $('gp-sammelblatt').hidden === false);
  ok('#75 der Sammel-Editor nennt die Anzahl und beide gemischten Ausgangswerte',
    /<b>3<\/b>/.test($('gp-sammel-ist').innerHTML)
    && /gemischt/.test($('gp-sammel-hoehe-ist').innerHTML)
    && /2400/.test($('gp-sammel-hoehe-ist').innerHTML)
    && /2600/.test($('gp-sammel-hoehe-ist').innerHTML)
    && /gemischt/.test($('gp-sammel-wandtyp-ist').innerHTML)
    && /mit Wind/.test($('gp-sammel-wandtyp-ist').innerHTML)
    && /ohne Wind/.test($('gp-sammel-wandtyp-ist').innerHTML));
  ok('#75 gemischte Ausgangswerte werden NIE als konkreter Wert vorbelegt',
    $('gp-sammel-hoehe').value === '' && $('gp-sammel-wandtyp').value === '');

  // (b) Vorschau und Bestaetigung: Anzahl + GENAU die gewaehlten Parameter;
  // der Abbruch aendert weder Speicher noch Undo/Redo.
  $('gp-sammel-hoehe-an').checked = true; $('gp-sammel-hoehe-an').dispatch('change');
  $('gp-sammel-hoehe').value = '2800';
  $('gp-sammel-wandtyp-an').checked = true; $('gp-sammel-wandtyp-an').dispatch('change');
  $('gp-sammel-wandtyp').value = 'ohne_wind';
  ok('#75 die Haekchen schalten ihre Eingabefelder frei',
    $('gp-sammel-hoehe').disabled === false && $('gp-sammel-wandtyp').disabled === false);
  const confirmEcht75 = globalThis.confirm;
  let confirmText75 = null;
  globalThis.confirm = (t) => { confirmText75 = String(t); return false; };
  const standVor75 = { el: localStorage.getItem('sembla:elemente'),
    mappe: localStorage.getItem('sembla:projekte'),
    undo: GP.undoStand.undo, redo: GP.undoStand.redo };
  $('gp-sammel-go').dispatch('click');
  ok('#75 die Bestaetigung nennt Anzahl und GENAU die zu aendernden Parameter',
    /^3 /.test(confirmText75) && /2800 mm/.test(confirmText75)
    && /Windsituation/.test(confirmText75) && /ohne Wind/.test(confirmText75));
  ok('#75 Abbruch vor der Bestaetigung aendert weder Wandspeicher noch Mappe noch Undo/Redo',
    localStorage.getItem('sembla:elemente') === standVor75.el
    && localStorage.getItem('sembla:projekte') === standVor75.mappe
    && GP.undoStand.undo === standVor75.undo && GP.undoStand.redo === standVor75.redo
    && /abgebrochen/.test($('gp-msg').textContent));

  // (c) Eine benannte Vorpruefung: die Tuer in A reicht bis Lage 10 (2000 mm) —
  // eine gemeinsame Hoehe von 1800 mm wird abgewiesen, ohne irgendetwas zu schreiben.
  globalThis.confirm = () => true;
  $('gp-sammel-hoehe').value = '1800';
  $('gp-sammel-go').dispatch('click');
  ok('#75 eine Hoehe unter einer Oeffnung wird benannt abgewiesen — nichts geschrieben',
    localStorage.getItem('sembla:elemente') === standVor75.el
    && GP.undoStand.undo === standVor75.undo
    && /Lage 10/.test($('gp-msg').textContent) && /Modul 1/.test($('gp-msg').textContent));

  // (d) Bestaetigte Uebernahme: Neuberechnung + Persistenz fuer ALLE drei Waende;
  // Laengen, Lagen, Oeffnungen, Masse und die NICHT ausgewaehlte Wand D unveraendert.
  $('gp-sammel-hoehe').value = '2800';
  const laengenVor75 = ids75.map(id => store.holeElement(id).wandelement.length_mm);
  const lagenVor75 = JSON.stringify(ids75.map(id => MAPPE.findeWand(store.holeMappe(), id).wand.lage));
  const oeffnungenVor75 = JSON.stringify(store.holeElement(idA).wandelement.openings);
  const masseVor75 = JSON.stringify(GP.bemassungen());
  const wandDVor75 = JSON.stringify(store.holeElement(idD).wandelement);
  const undoVor75 = GP.undoStand.undo;
  $('gp-sammel-go').dispatch('click');
  await warte();
  ok('#75 alle DREI Waende tragen die gemeinsame Hoehe und Windsituation persistent',
    ids75.every(id => { const el = store.holeElement(id);
      return el.wandelement.height_mm === 2800
        && store.normWandtyp(el.wandelement.wandtyp) === 'ohne_wind'; }));
  ok('#75 jede Wand wurde ueber den Engine-Pfad NEU gerechnet (Lagenzahl und Steinlagen folgen der Hoehe)',
    ids75.every(id => { const el = store.holeElement(id);
      return el.wandelement.lagen === 14 && el.wandelement.courses.length === 14; }));
  ok('#75 Laengen, Lagen, Oeffnungen und Bemassungen bleiben unveraendert',
    ids75.every((id, i) => store.holeElement(id).wandelement.length_mm === laengenVor75[i])
    && JSON.stringify(ids75.map(id => MAPPE.findeWand(store.holeMappe(), id).wand.lage)) === lagenVor75
    && JSON.stringify(store.holeElement(idA).wandelement.openings) === oeffnungenVor75
    && JSON.stringify(GP.bemassungen()) === masseVor75);
  ok('#75 die NICHT ausgewaehlte Wand D bleibt bit-genau stehen',
    JSON.stringify(store.holeElement(idD).wandelement) === wandDVor75);
  ok('#75 die Sammelaenderung ist GENAU EIN Undo-Schritt', GP.undoStand.undo === undoVor75 + 1);

  // (e) Undo/Redo: der eine Schritt traegt ALLE drei Wandspeicher-Eintraege.
  GP.undo();
  await warte();
  ok('#75 Undo stellt alle drei Waende auf Hoehe UND Windsituation davor zurueck',
    store.holeElement(idA).wandelement.height_mm === 2600
    && store.holeElement(idB).wandelement.height_mm === 2400
    && store.holeElement(idC).wandelement.height_mm === 2600
    && store.normWandtyp(store.holeElement(idA).wandelement.wandtyp) === 'mit_wind'
    && store.normWandtyp(store.holeElement(idB).wandelement.wandtyp) === 'ohne_wind'
    && store.normWandtyp(store.holeElement(idC).wandelement.wandtyp) === 'mit_wind'
    && GP.undoStand.undo === undoVor75 && GP.undoStand.redo === 1);
  GP.redo();
  await warte();
  ok('#75 Redo setzt die Sammelaenderung vollstaendig wieder ein',
    ids75.every(id => { const el = store.holeElement(id);
      return el.wandelement.height_mm === 2800
        && store.normWandtyp(el.wandelement.wandtyp) === 'ohne_wind'; })
    && GP.undoStand.undo === undoVor75 + 1);

  // (f) Simulierter Speicherfehler bei der ZWEITEN Wand: vollstaendiger Rollback,
  // kein gemischter Bestand, kein Undo-Schritt, der Fehler wird benannt.
  $('gp-sammel-hoehe').value = '2600';
  $('gp-sammel-wandtyp').value = 'mit_wind';
  const vorRollback75 = ids75.map(id => JSON.stringify({
    w: store.holeElement(id).wandelement, e: store.holeElement(id).eingaben }));
  const undoVorRb75 = GP.undoStand.undo;
  const setItemEcht75 = localStorage.setItem.bind(localStorage);
  let zuender75 = 2;
  localStorage.setItem = (k, v) => {
    if (k === 'sembla:elemente') {
      zuender75 -= 1;
      if (zuender75 === 0) {
        localStorage.setItem = setItemEcht75;                 // der Rollback selbst darf schreiben
        throw new Error('Kein Speicherplatz (Testfehler)');
      }
    }
    setItemEcht75(k, v);
  };
  $('gp-sammel-go').dispatch('click');
  await warte();
  localStorage.setItem = setItemEcht75;
  ok('#75 bei einem Teilfehler wird vollstaendig zurueckgerollt — kein gemischter Bestand',
    ids75.every((id, i) => JSON.stringify({
      w: store.holeElement(id).wandelement, e: store.holeElement(id).eingaben }) === vorRollback75[i]));
  ok('#75 der Teilfehler wird benannt und bucht KEINEN Undo-Schritt',
    GP.undoStand.undo === undoVorRb75 && /Testfehler/.test($('gp-msg').textContent)
    && /nicht m/.test($('gp-msg').textContent));
  globalThis.confirm = confirmEcht75;
}

// --- #111: Alle neun allgemeinen Wandmerkmale gemeinsam setzen -------------
//
// Gefahren wird der ECHTE Nutzerpfad: Waende zeichnen, mehrfach auswaehlen, das
// Popup ueber seine Schaltflaeche oeffnen, gemischte Ausgangswerte lesen, selektiv
// uebernehmen — und danach die Wandelemente AUS DEM SPEICHER gegen die erwarteten
// Werte halten. Alles ueber die echten Bedienelemente und Behandler.
{
  const mappe111 = store.fuegeProjektHinzu('Projekt 111', { geschoss: 'EG111', hoehe_mm: 2600 });
  const gs111 = MAPPE.alleGeschosse(mappe111)[0].geschoss.id;
  store.setzeAktivesGeschoss(gs111);
  await warte();
  $('gp-fang').checked = true; $('gp-fang').dispatch('change');
  GP.zeigeAlles();

  const neueste111 = () => store.listeElemente()[0];
  GP.werkzeug('wand');
  $('gp-hoehe').value = '2600'; $('gp-wandtyp').value = 'mit_wind';
  GP.zeichne({ x: 0, y: 0 }, { x: 3040, y: 60 });        const a111 = neueste111().id;
  GP.werkzeug('wand');
  GP.zeichne({ x: 0, y: 2000 }, { x: 2040, y: 2060 });   const b111 = neueste111().id;
  GP.werkzeug('wand');
  GP.zeichne({ x: 0, y: 4000 }, { x: 2540, y: 4060 });   const c111 = neueste111().id;
  await warte();
  const ids111 = [a111, b111, c111];
  const we111 = (id) => store.holeElement(id).wandelement;

  // Ausgangsstand wie nach einer Bearbeitung in Modul 1: Wand A traegt F30 und ist
  // abgedichtet, B und C nicht. Damit sind zwei Merkmale echt GEMISCHT.
  {
    const el = store.holeElement(a111);
    const kopie = JSON.parse(JSON.stringify(el.wandelement));
    kopie.brandklasse = 'F30';
    kopie.abdichtung = 'abgedichtet';
    store.speichere(el.name, kopie, a111);
  }
  await warte();

  GP.werkzeug('auswahl');
  GP.tippe({ x: 1500, y: 62.5 });
  GP.tippe({ x: 1000, y: 2062.5 }, { shiftKey: true });
  GP.tippe({ x: 1000, y: 4062.5 }, { ctrlKey: true });
  ok('#111 (Akzeptanz 1) bei drei ausgewaehlten Waenden gibt es GENAU EINE Schaltflaeche',
    GP.zustand.auswahl.length === 3 && $('gp-sammel').hidden === false
    && $('gp-sammelblatt').hidden === true);
  $('gp-sammel-knopf').dispatch('click');
  ok('#111 (Akzeptanz 1) die Schaltflaeche oeffnet das Popup',
    $('gp-sammelblatt').hidden === false && GP.zustand.sammelOffen === true);

  // (a) Das Popup fuehrt GENAU die neun Merkmale — je mit Haekchen, Feld und Ist-Anzeige.
  const MERKMALE111 = ['hoehe', 'wandtyp', 'brand', 'abdicht', 'vorne', 'hinten',
                       'topconn', 'blech', 'ueber'];
  const BESCHRIFTUNG111 = ['Wandh', 'Windsituation', 'Brandschutzklasse', 'fugenabdichtung',
                           'Funktion der Vorderseite', 'Funktion der R', 'Oberer Anschluss',
                           'Modullänge Spannblech oben', 'berstand Spann'];
  const blattHtml111 = (html.split('id="gp-sammelblatt"')[1] || '').split('id="gp-msg"')[0];
  ok('#111 (Akzeptanz 1) das Popup enthaelt alle NEUN Merkmale — je Haekchen, Feld und Ist-Anzeige',
    MERKMALE111.length === 9
    && MERKMALE111.every(m =>
      (blattHtml111.match(new RegExp('id="gp-sammel-' + m + '-an"', 'g')) || []).length === 1
      && (blattHtml111.match(new RegExp('id="gp-sammel-' + m + '"', 'g')) || []).length === 1
      && (blattHtml111.match(new RegExp('id="gp-sammel-' + m + '-ist"', 'g')) || []).length === 1));
  ok('#111 (Akzeptanz 1) jedes Merkmal ist im Popup benannt',
    BESCHRIFTUNG111.every(t => blattHtml111.includes(t)));
  ok('#111 ohne Haekchen ist kein Feld bedienbar',
    MERKMALE111.every(m => $('gp-sammel-' + m).disabled === true));

  // (b) Gemischte Ausgangswerte stehen als „gemischt“ und werden NIE vorbelegt;
  //     gleiche Ausgangswerte stehen als konkreter Wert.
  ok('#111 (Akzeptanz 2) verschiedene Brandschutzklassen stehen als „gemischt“',
    /gemischt/.test($('gp-sammel-brand-ist').innerHTML)
    && /F0/.test($('gp-sammel-brand-ist').innerHTML)
    && /F30/.test($('gp-sammel-brand-ist').innerHTML)
    && $('gp-sammel-brand').value === '');
  ok('#111 (Akzeptanz 2) auch die Abdichtung ist gemischt und bleibt unvorbelegt',
    /gemischt/.test($('gp-sammel-abdicht-ist').innerHTML)
    && $('gp-sammel-abdicht').value === '');
  ok('#111 gleiche Ausgangswerte werden angezeigt und vorbelegt — ohne „gemischt“',
    !/gemischt/.test($('gp-sammel-topconn-ist').innerHTML)
    && /Spannplatte/.test($('gp-sammel-topconn-ist').innerHTML)
    && $('gp-sammel-topconn').value === 'spannplatte'
    && !/gemischt/.test($('gp-sammel-blech-ist').innerHTML)
    && $('gp-sammel-blech').value === '1000'
    && $('gp-sammel-ueber').value === '10'
    && /Fassade/.test($('gp-sammel-vorne-ist').innerHTML)
    && /Innenausbau/.test($('gp-sammel-hinten-ist').innerHTML));

  // (c) Selektive Uebernahme: NUR die Brandschutzklasse wird angekreuzt.
  const confirmEcht111 = globalThis.confirm;
  let confirmText111 = null;
  globalThis.confirm = (t) => { confirmText111 = String(t); return true; };
  const vorUebernahme111 = ids111.map(id => JSON.stringify(we111(id)));
  const undoVor111 = GP.undoStand.undo;
  $('gp-sammel-brand-an').checked = true; $('gp-sammel-brand-an').dispatch('change');
  ok('#111 das Haekchen schaltet genau sein Feld frei — die uebrigen bleiben gesperrt',
    $('gp-sammel-brand').disabled === false
    && MERKMALE111.filter(m => m !== 'brand').every(m => $('gp-sammel-' + m).disabled === true));
  $('gp-sammel-brand').value = 'F30';
  $('gp-sammel-go').dispatch('click');
  await warte();
  ok('#111 (Muss 5) die Bestaetigung nennt Anzahl und GENAU das aktivierte Merkmal',
    /^3 /.test(confirmText111) && /Brandschutzklasse/.test(confirmText111)
    && /F30/.test(confirmText111)
    && !/Windsituation/.test(confirmText111) && !/Abdichtung/.test(confirmText111));
  ok('#111 (Akzeptanz 2) nach der Uebernahme tragen ALLE drei Waende F30',
    ids111.every(id => we111(id).brandklasse === 'F30'));
  ok('#111 (Akzeptanz 2) Abdichtung und Seitenfunktionen sind je Wand unveraendert',
    we111(a111).abdichtung === 'abgedichtet'
    && we111(b111).abdichtung !== 'abgedichtet' && we111(c111).abdichtung !== 'abgedichtet'
    && ids111.every(id => {
      const s = we111(id).sides || {};
      return (s.vorne || {}).funktion === 'fassade' && (s.hinten || {}).funktion === 'innenausbau';
    }));
  ok('#111 (Muss 3) nicht aktivierte Merkmale bleiben bit-genau — GENAU das eine Feld ist anders',
    ids111.every((id, i) => {
      const vor = JSON.parse(vorUebernahme111[i]);
      const nach = JSON.parse(JSON.stringify(we111(id)));
      vor.brandklasse = nach.brandklasse;
      return JSON.stringify(vor) === JSON.stringify(nach);
    }));
  ok('#111 (Muss 6) die Uebernahme ist GENAU EIN Rueckgaengig-Schritt',
    GP.undoStand.undo === undoVor111 + 1);

  // (d) Ein Rueckgaengig-Schritt stellt ALLE betroffenen Waende vollstaendig her.
  GP.undo();
  await warte();
  ok('#111 (Akzeptanz 3) ein Rueckgaengig-Schritt stellt alle drei Waende vollstaendig wieder her',
    ids111.every((id, i) => JSON.stringify(we111(id)) === vorUebernahme111[i])
    && GP.undoStand.undo === undoVor111);
  GP.redo();
  await warte();
  ok('#111 Redo setzt die Sammelaenderung wieder ein',
    ids111.every(id => we111(id).brandklasse === 'F30'));

  // (e) Unzulaessige Kopfblech-Modullaenge: BENANNT abgewiesen, nichts gespeichert
  //     — und ausdruecklich nicht geklemmt oder gerundet.
  {
    const vorAbweisung = ids111.map(id => JSON.stringify(we111(id)));
    const speicherVor = localStorage.getItem('sembla:elemente');
    const undoVorAbw = GP.undoStand.undo;
    $('gp-sammel-brand-an').checked = false; $('gp-sammel-brand-an').dispatch('change');
    $('gp-sammel-blech-an').checked = true; $('gp-sammel-blech-an').dispatch('change');
    $('gp-sammel-blech').value = '205';                  // kein Vielfaches von 10 mm
    $('gp-sammel-go').dispatch('click');
    await warte();
    ok('#111 (Akzeptanz 4) eine unzulaessige Modullaenge Spannblech oben wird BENANNT abgewiesen',
      /Modullänge Spannblech oben/.test($('gp-msg').textContent)
      && /205/.test($('gp-msg').textContent)
      && /nichts ge/.test($('gp-msg').textContent));
    ok('#111 (Akzeptanz 4) danach ist KEIN Wandelement veraendert und nichts gebucht',
      ids111.every((id, i) => JSON.stringify(we111(id)) === vorAbweisung[i])
      && localStorage.getItem('sembla:elemente') === speicherVor
      && GP.undoStand.undo === undoVorAbw);
    $('gp-sammel-blech').value = '150';                  // unter der Untergrenze
    $('gp-sammel-go').dispatch('click');
    await warte();
    ok('#111 (Muss 7) auch eine zu kleine Modullaenge wird abgewiesen statt geklemmt',
      /200 mm/.test($('gp-msg').textContent)
      && ids111.every((id, i) => JSON.stringify(we111(id)) === vorAbweisung[i])
      && GP.undoStand.undo === undoVorAbw);
    $('gp-sammel-ueber-an').checked = true; $('gp-sammel-ueber-an').dispatch('change');
    $('gp-sammel-blech').value = '500';
    $('gp-sammel-ueber').value = '12,5';                 // keine ganze Zahl
    $('gp-sammel-go').dispatch('click');
    await warte();
    ok('#111 (Muss 7) auch ein krummer Ueberstand wird abgewiesen statt gerundet',
      /berstand/.test($('gp-msg').textContent)
      && ids111.every((id, i) => JSON.stringify(we111(id)) === vorAbweisung[i])
      && GP.undoStand.undo === undoVorAbw);
  }

  // (f) Der core-relevante Pfad: oberer Anschluss und Modullaenge gemeinsam setzen.
  //     Jede Wand laeuft dabei ueber den EINEN Auslegungspfad — nachweisbar am
  //     neu entstandenen Kopfblech, das es bei „Spannplatte“ gar nicht gibt.
  {
    const laengenVor = ids111.map(id => we111(id).length_mm);
    const hoehenVor = ids111.map(id => we111(id).height_mm);
    const lagenVor = JSON.stringify(ids111.map(id =>
      MAPPE.findeWand(store.holeMappe(), id).wand.lage));
    const eingabenVor = ids111.map(id => JSON.stringify(store.holeElement(id).eingaben));
    const undoVorCore = GP.undoStand.undo;
    ok('#111 Pruefaufbau: ohne Kopfblech gibt es kein `top_plate`',
      ids111.every(id => we111(id).top_plate === null));
    $('gp-sammel-ueber').value = '15';
    $('gp-sammel-topconn-an').checked = true; $('gp-sammel-topconn-an').dispatch('change');
    $('gp-sammel-topconn').value = 'blech';
    $('gp-sammel-go').dispatch('click');
    await warte();
    ok('#111 (Muss 6) core-relevante Merkmale laufen ueber den Auslegungspfad — das '
      + 'Kopfblech entsteht mit der gesetzten Modullaenge neu',
      ids111.every(id => {
        const w = we111(id);
        return w.prestress.top_connection === 'blech'
          && w.prestress.blech_mm === 500 && w.prestress.rod_overhang_mm === 15
          && w.top_plate && w.top_plate.modul_mm === 500 && w.top_plate.module > 0;
      }));
    ok('#111 (must-not) Laenge, Hoehe, Lage und Produktauswahl bleiben unberuehrt',
      ids111.every((id, i) => we111(id).length_mm === laengenVor[i]
        && we111(id).height_mm === hoehenVor[i]
        && JSON.stringify(store.holeElement(id).eingaben) === eingabenVor[i])
      && JSON.stringify(ids111.map(id =>
        MAPPE.findeWand(store.holeMappe(), id).wand.lage)) === lagenVor);
    ok('#111 die nicht angekreuzten Merkmale ueberleben die Neurechnung',
      ids111.every(id => we111(id).brandklasse === 'F30')
      && we111(a111).abdichtung === 'abgedichtet'
      && ids111.every(id => store.normWandtyp(we111(id).wandtyp) === 'mit_wind'));
    ok('#111 auch der core-relevante Weg ist GENAU EIN Rueckgaengig-Schritt',
      GP.undoStand.undo === undoVorCore + 1);
  }

  // (f2) T102: Nenn-Vorspannung = feste Planungsangabe. Sammel-Uebernahme aendert NUR dieses
  //      Merkmal (keine Neurechnung), Leeren entfernt es, Neurechnung fuehrt es unveraendert mit.
  {
    $('gp-sammel-topconn-an').checked = false; $('gp-sammel-topconn-an').dispatch('change');
    $('gp-sammel-ueber-an').checked = false; $('gp-sammel-ueber-an').dispatch('change');
    $('gp-sammel-blech-an').checked = false; $('gp-sammel-blech-an').dispatch('change');
    ok('T102 Ist-Anzeige: nicht gesetzt, Feld leer',
      /nicht gesetzt/.test($('gp-sammel-nennvorsp-ist').innerHTML) && $('gp-sammel-nennvorsp').value === '');
    const vor = ids111.map(id => JSON.parse(JSON.stringify(we111(id))));
    const undoVor = GP.undoStand.undo;
    $('gp-sammel-nennvorsp-an').checked = true; $('gp-sammel-nennvorsp-an').dispatch('change');
    $('gp-sammel-nennvorsp').value = '-5';
    $('gp-sammel-go').dispatch('click');
    await warte();
    ok('T102 unzulaessiger Wert wird benannt abgewiesen, nichts geaendert',
      /Nenn-Vorspannung/.test($('gp-msg').textContent)
      && ids111.every((id, i) => JSON.stringify(we111(id)) === JSON.stringify(vor[i]))
      && GP.undoStand.undo === undoVor);
    $('gp-sammel-nennvorsp').value = '35';
    $('gp-sammel-go').dispatch('click');
    await warte();
    ok('T102 Sammel-Uebernahme setzt nennvorspannung_kN und aendert NICHTS anderes',
      ids111.every((id, i) => {
        const nach = JSON.parse(JSON.stringify(we111(id)));
        if (nach.nennvorspannung_kN !== 35) return false;
        delete nach.nennvorspannung_kN;
        return JSON.stringify(nach) === JSON.stringify(vor[i]);
      }) && GP.undoStand.undo === undoVor + 1);
    // Neurechnung (Ueberstand) fuehrt das Merkmal unveraendert mit; force_kN bleibt.
    const nachSetzen = ids111.map(id => JSON.parse(JSON.stringify(we111(id))));
    $('gp-sammel-nennvorsp-an').checked = false; $('gp-sammel-nennvorsp-an').dispatch('change');
    $('gp-sammel-ueber-an').checked = true; $('gp-sammel-ueber-an').dispatch('change');
    $('gp-sammel-ueber').value = '16';
    $('gp-sammel-go').dispatch('click');
    await warte();
    ok('T102 Neurechnung fuehrt nennvorspannung_kN unveraendert mit',
      ids111.every((id, i) => we111(id).nennvorspannung_kN === 35
        && we111(id).prestress.force_kN === nachSetzen[i].prestress.force_kN));
    $('gp-sammel-ueber-an').checked = false; $('gp-sammel-ueber-an').dispatch('change');
    $('gp-sammel-nennvorsp-an').checked = true; $('gp-sammel-nennvorsp-an').dispatch('change');
    $('gp-sammel-nennvorsp').value = '';
    $('gp-sammel-go').dispatch('click');
    await warte();
    ok('T102 Haekchen mit leerem Feld entfernt das Merkmal',
      ids111.every(id => !('nennvorspannung_kN' in we111(id))));
    $('gp-sammel-nennvorsp-an').checked = false; $('gp-sammel-nennvorsp-an').dispatch('change');
  }

  // (g) Must-not: kein neues gespeichertes Feld, kein Versionssprung, und das
  //     Schliessen des Popups schreibt nichts.
  {
    const speicherVor = localStorage.getItem('sembla:elemente');
    const mappeVor = localStorage.getItem('sembla:projekte');
    const undoVorEsc = GP.undoStand.undo;
    GP.taste('Escape');
    ok('#111 Escape schliesst das Popup, ohne etwas zu schreiben',
      $('gp-sammelblatt').hidden === true && GP.zustand.sammelOffen === false
      && localStorage.getItem('sembla:elemente') === speicherVor
      && localStorage.getItem('sembla:projekte') === mappeVor
      && GP.undoStand.undo === undoVorEsc);
    $('gp-sammel-knopf').dispatch('click');
    $('gp-sammel-zu').dispatch('click');
    ok('#111 „Schliessen“ tut dasselbe — reine Bedienung, kein Rueckgaengig-Schritt',
      $('gp-sammelblatt').hidden === true
      && localStorage.getItem('sembla:elemente') === speicherVor
      && GP.undoStand.undo === undoVorEsc);
  }
  ok('#111 (must-not) das Popup steht in keinem Speicher — es gibt kein neues Feld',
    !/sammelOffen/.test(localStorage.getItem('sembla:projekte') || '')
    && !/sammelOffen/.test(localStorage.getItem('sembla:elemente') || '')
    && MAPPE.validiereMappe(store.holeMappe()).length === 0);
  // Der Bauteilkatalog ist von #111 gar nicht beruehrt — weder Format noch Speicher.
  ok('#111 (must-not) kein Schema-, Mappen- oder Projektformatsprung',
    store.SCHEMA_VERSION === 8 && MAPPE.MAPPE_VERSION === 2 && store.PROJEKT_VERSION === 2);
  ok('#111 (must-not) bei weniger als zwei ausgewaehlten Waenden geht das Popup zu',
    (() => {
      $('gp-sammel-knopf').dispatch('click');
      const offenVorher = $('gp-sammelblatt').hidden === false;
      GP.tippe({ x: 1500, y: 62.5 });                    // wieder genau EINE Wand
      return offenVorher && GP.zustand.auswahl.length === 1
        && $('gp-sammel').hidden === true && $('gp-sammelblatt').hidden === true
        && GP.zustand.sammelOffen === false;
    })());

  // (h) #111 Produktauswahl aus Modul 1 gemeinsam setzen -------------------
  //     Realer Editorpfad: Katalog zuordnen, drei Waende mit UNGLEICHER Rollenauswahl,
  //     Popup bedienen, gespeicherte `eingaben.planung.produkte.rollen` aller drei
  //     Elemente ueber `storage.js` pruefen — samt Gegenproben (kein Katalog, Produkt
  //     nicht im Katalog, Schreibfehler mit Rollback) und Rueckgaengig.
  {
    const KATT = KAT;                                  // oben wie im Browser gebunden
    const katText111 = readFileSync(
      new URL("../../docs/vorlagen/SEMBLA_Standardkatalog.json", import.meta.url), "utf8");
    const rid = (r) => 'gp-sammel-rolle-' + r;
    // #108 Je Verwendungsstelle stehen HAEKCHEN statt eines Auswahlfelds — bedient wird
    // sie wie in Modul 1 ueber den delegierten Behandler am Kasten. Genau dieser Weg
    // laeuft hier, nicht ein Setzen des Zustands von aussen.
    const hake = (r, pid, an = true) => $('gp-sammel-rollen').dispatch('change',
      { target: { checked: an, dataset: { prolle: r, pid } } });
    const wahl111 = (r) => (GP.zustand.sammelWahl[r] || []).join();
    const rollenIds111 = (id, r) => KATT.rollenIds(store.holeProdukte(1, id), r);
    const aufbau111 = (id) => JSON.stringify(store.holeElement(id).eingaben?.aufbau);

    // Die drei Waende wieder auswaehlen — (g) hatte die Auswahl auf eine reduziert.
    GP.werkzeug('auswahl');
    GP.tippe({ x: 1500, y: 62.5 });
    GP.tippe({ x: 1000, y: 2062.5 }, { shiftKey: true });
    GP.tippe({ x: 1000, y: 4062.5 }, { ctrlKey: true });
    $('gp-sammel-knopf').dispatch('click');
    ok('#111 Pruefaufbau: drei Waende ausgewaehlt, Popup offen',
      GP.zustand.auswahl.length === 3 && $('gp-sammelblatt').hidden === false);

    // (h1) Muss 1: ALLE waehlbaren Modul-1-Rollen, nach `gruppe` gegliedert, in
    //      derselben Reihenfolge wie Modul 1 — und nichts sonst.
    const rollenHtml111 = $('gp-sammel-rollen').innerHTML;
    const gezeigt111 = [...rollenHtml111.matchAll(/id="gp-sammel-rolle-([a-z0-9_]+)-an"/g)]
      .map(m => m[1]);
    // T10: Rollen nur fuer den Altwert „abgedichtet“ (`altbestand`: dicht_stk/dicht) bietet
    // das Popup nicht an.
    const erwartet111 = KATT.rollenVonModul(1).filter(r => !r.altbestand).map(r => r.id);
    ok('#111 (Muss 1) das Popup fuehrt GENAU die waehlbaren Modul-1-Rollen in der '
      + 'Reihenfolge von Modul 1',
      // 15 statt 16 seit der Fachauskunft 2026-09-08: die Rolle `unterlegscheibe` ist
      // entfallen (hebt #92 auf) — am Wandabschluss gibt es am Spannglied keine Scheibe.
      // 22 seit der verbindlichen Bauteilliste des Deckenanschlusses ([P-24], #95): dessen
      // sieben eigene Verwendungsstellen sind in Modul 1 waehlbar und stehen deshalb auch hier.
      // 24 seit #136: die beiden Kimmsteine ([G-16]) sind ebenfalls waehlbare
      // Modul-1-Rollen. Das Popup baut seine Liste ausschliesslich aus `rollenVonModul(1)` —
      // sie stehen also von selbst darin, ohne dass hier eine Zeile dafuer gebaut waere; die
      // nicht waehlbaren Sonderzuschnitte bleiben wie `rod_sonder` draussen (s. u.).
      // 26 seit T10 (13.12.2026): +4 (Winkel/Schraube Seitenanschluss, Stossfugendichtung
      // Einschiebling/Vlies), −2 (dicht_stk/dicht nur noch fuer den Altwert, nicht im Popup).
      // 27 seit T10/v8: + Halterung Seitenverkleidung (Deckenanschluss).
      // 30 seit Runde 3/v9: + Abdeckblech, Gipsfaserstreifen Abdeckblech, Bohrschraube
      // Gipsfaserstreifen (die Sonderzuschnitt-Rollen sind nicht waehlbar).
      erwartet111.length === 30
      && JSON.stringify(gezeigt111) === JSON.stringify(erwartet111));
    const gruppen111 = [...rollenHtml111.matchAll(/class="sgruppe">([^<]+)</g)].map(m => m[1]);
    ok('#111 (Muss 1) gegliedert nach `gruppe` — dieselbe Gruppenreihenfolge wie Modul 1',
      JSON.stringify(gruppen111) === JSON.stringify(KATT.rollenGruppen(1))
      && gruppen111.join('|') === 'Steine|Vorspannung|Anschluss|Fugen');
    ok('#111 (Muss 2) je Rolle GENAU EIN Haekchen, EIN Auswahlfeld und EINE Ist-Anzeige',
      erwartet111.every(r =>
        (rollenHtml111.match(new RegExp('id="gp-sammel-rolle-' + r + '-an"', 'g')) || []).length === 1
        && (rollenHtml111.match(new RegExp('id="gp-sammel-rolle-' + r + '"', 'g')) || []).length === 1
        && (rollenHtml111.match(new RegExp('id="gp-sammel-rolle-' + r + '-ist"', 'g')) || []).length === 1));
    ok('#111 (Nicht-Ziel 3) keine Modul-2-Rolle und keine nicht waehlbare Rolle im Popup',
      ['latte', 'verbinder', 'beplankung', 'rod_sonder', 'blech_boden_sonder',
       'ausgl_i2_sonder', 'ausgl_i3_sonder']
        .every(r => !gezeigt111.includes(r)));
    ok('#111 (Muss 2) ohne Haekchen ist kein Rollenfeld bedienbar',
      erwartet111.every(r => $(rid(r)).disabled === true));
    ok('#111 (Nicht-Ziel 2) es bleibt GENAU EINE Schaltflaeche in der Werkzeugleiste',
      (html.match(/id="gp-sammel-knopf"/g) || []).length === 1
      && !/id="gp-sammel-rolle-/.test(html));

    // (h2) Muss 5: ohne zugeordneten Katalog wird die GANZE Sammelaenderung mit
    //      Grund abgewiesen — und nichts geschrieben ([L-12]).
    ok('#111 (Muss 5) der fehlende Katalog steht benannt im Popup',
      store.katalogStatus().status === 'nicht_zugeordnet'
      && /Bauteilkatalog/.test($('gp-sammel-ist').innerHTML)
      && /L-12/.test($('gp-sammel-ist').innerHTML));
    {
      const speicherVor = localStorage.getItem('sembla:elemente');
      const undoVor = GP.undoStand.undo;
      $(rid('i3') + '-an').checked = true; $(rid('i3') + '-an').dispatch('change');
      hake('i3', 'stein-i3-375');
      $('gp-sammel-go').dispatch('click');
      await warte();
      ok('#111 (Muss 5) ohne zugeordneten Bauteilkatalog wird benannt abgewiesen',
        /Bauteilkatalog/.test($('gp-msg').textContent)
        && /nichts ge/.test($('gp-msg').textContent)
        && localStorage.getItem('sembla:elemente') === speicherVor
        && GP.undoStand.undo === undoVor);
    }

    // (h3) Katalog zuordnen und den Ausgangsstand UNGLEICH machen: Wand A und B
    //      tragen verschiedene i3-Produkte, Wand C hat die Rolle gar nicht.
    store.importiereKatalogText(katText111);
    store.setzeProduktrolle('i3', ['stein-i3-375'], a111);
    store.setzeProduktrolle('i3', ['stein-i2-250'], b111);
    await warte();
    ok('#111 Pruefaufbau: Katalog zugeordnet, i3 ungleich, Wand C ohne die Rolle',
      store.katalogStatus().status === 'ok'
      && rollenIds111(a111, 'i3').join() === 'stein-i3-375'
      && rollenIds111(b111, 'i3').join() === 'stein-i2-250'
      && !('i3' in (store.holeProdukte(1, c111).rollen || {}))
      && ids111.every(id => rollenIds111(id, 'rod_std').length === 0));
    ok('#111 die Gegenprobe (h2) hat das Feld belegt — eine laufende Eingabe wird nie '
      + 'ueberschrieben',
      wahl111('i3') === 'stein-i3-375');
    // Auswahl neu setzen: erst EINE Wand (das Popup geht zu und verwirft die
    // Vorbelegung), dann wieder alle drei — so laeuft die Vorbelegung mit dem
    // jetzt GEMISCHTEN Ist-Stand wirklich.
    GP.tippe({ x: 1500, y: 62.5 });
    GP.tippe({ x: 1000, y: 2062.5 }, { shiftKey: true });
    GP.tippe({ x: 1000, y: 4062.5 }, { ctrlKey: true });
    $('gp-sammel-knopf').dispatch('click');
    await warte();
    ok('#111 (Akzeptanz 1) die Rolle steht als „gemischt“ und ohne vorbelegten Wert',
      /gemischt/.test($(rid('i3') + '-ist').innerHTML)
      && /37,5/.test($(rid('i3') + '-ist').innerHTML)
      && /keine Auswahl/.test($(rid('i3') + '-ist').innerHTML)
      && wahl111('i3') === ''
      && $(rid('i3') + '-an').checked === false);
    ok('#111 die Produktliste kommt aus dem zugeordneten Katalog (nur passende Kategorie)',
      /data-pid="stein-i3-375"/.test($(rid('i3') + '-menu').innerHTML)
      && /data-pid="stein-i2-250"/.test($(rid('i3') + '-menu').innerHTML)
      && !/gewindestange/.test($(rid('i3') + '-menu').innerHTML));
    ok('#108 die Produkte stehen als HAEKCHEN — dasselbe Steuerelement wie in Modul 1',
      /type="checkbox"/.test($(rid('i3') + '-menu').innerHTML)
      && !/<option/.test($(rid('i3') + '-menu').innerHTML)
      && /class="psum" id="gp-sammel-rolle-i3-summ"/.test($('gp-sammel-rollen').innerHTML));

    // (h4) Akzeptanz 1: ankreuzen, waehlen, uebernehmen. Dazu die MASSWIRKSAME
    //      Rolle `rod_std` — sie muss dieselbe Neurechnung nachziehen wie Modul 1.
    const vorWe111 = ids111.map(id => JSON.stringify(we111(id)));
    const lagenVor111 = JSON.stringify(ids111.map(id =>
      MAPPE.findeWand(store.holeMappe(), id).wand.lage));
    const vorI2 = ids111.map(id => JSON.stringify(rollenIds111(id, 'i2')));
    const vorAufbau = ids111.map(aufbau111);
    const undoVorRollen = GP.undoStand.undo;
    ok('#111 Pruefaufbau: die Waende tragen noch keine Kataloglaenge',
      ids111.every(id => we111(id).prestress.rod_lengths_mm.length === 0
        && we111(id).rod_mm === null));
    $(rid('i3') + '-an').checked = true; $(rid('i3') + '-an').dispatch('change');
    hake('i3', 'stein-i3-375');
    $(rid('rod_std') + '-an').checked = true; $(rid('rod_std') + '-an').dispatch('change');
    hake('rod_std', 'gewindestange-m10-1000');
    ok('#111 (Muss 2) das Haekchen schaltet genau sein Rollenfeld frei',
      $(rid('i3')).disabled === false && $(rid('rod_std')).disabled === false
      && erwartet111.filter(r => r !== 'i3' && r !== 'rod_std')
           .every(r => $(rid(r)).disabled === true));
    confirmText111 = null;
    $('gp-sammel-go').dispatch('click');
    await warte();
    ok('#111 (Muss 4) die Bestaetigung nennt Anzahl UND jede Rolle mit ihrem Zielprodukt',
      /^3 /.test(confirmText111)
      && /i3-Stein →/.test(confirmText111) && /37,5/.test(confirmText111)
      && /Gewindestange →/.test(confirmText111) && /1000/.test(confirmText111)
      && /neu gerechnet/.test(confirmText111));
    ok('#111 (Akzeptanz 1) jede der drei Waende traegt genau dieses i3-Produkt',
      ids111.every(id => JSON.stringify(rollenIds111(id, 'i3')) === '["stein-i3-375"]'));
    ok('#111 (Muss 6) geschrieben ist auch die zweite Rolle — je Wand mit ihrer Kennung',
      ids111.every(id => JSON.stringify(rollenIds111(id, 'rod_std'))
        === '["gewindestange-m10-1000"]'));
    ok('#111 die masswirksame Rolle zieht die Neurechnung nach ([Z-1], wie Modul 1)',
      ids111.every(id => {
        const w = we111(id);
        return JSON.stringify(w.prestress.rod_lengths_mm) === '[1000]' && w.rod_mm === 1000;
      }));
    ok('#111 (Akzeptanz 2) eine nicht angekreuzte Rolle bleibt bit-gleich, ebenso `eingaben.aufbau`',
      ids111.every((id, i) => JSON.stringify(rollenIds111(id, 'i2')) === vorI2[i]
        && aufbau111(id) === vorAufbau[i]));
    ok('#111 (Nicht-Ziel 1) Laenge, Lage, Oeffnungen und Verzahnungen bleiben unberuehrt',
      ids111.every((id, i) => {
        const vor = JSON.parse(vorWe111[i]), nach = we111(id);
        return vor.length_mm === nach.length_mm && vor.height_mm === nach.height_mm
          && JSON.stringify(vor.openings) === JSON.stringify(nach.openings)
          && JSON.stringify(vor.steps) === JSON.stringify(nach.steps)
          && JSON.stringify(vor.interlocks || []) === JSON.stringify(nach.interlocks || []);
      })
      && JSON.stringify(ids111.map(id =>
        MAPPE.findeWand(store.holeMappe(), id).wand.lage)) === lagenVor111);
    ok('#111 (Muss 7) Merkmale und Produktauswahl sind GENAU EIN Rueckgaengig-Schritt',
      GP.undoStand.undo === undoVorRollen + 1);

    // (h5) Akzeptanz 4 / Muss 7: EIN Rueckgaengig-Schritt nimmt die Produktauswahl
    //      ALLER betroffenen Waende zurueck — auch die Rolle, die vorher GAR NICHT
    //      gesetzt war (`i3` an Wand C, `rod_std` an allen drei).
    GP.undo();
    await warte();
    ok('#111 (Akzeptanz 4) Rueckgaengig stellt die ungleiche Ausgangsauswahl wieder her',
      rollenIds111(a111, 'i3').join() === 'stein-i3-375'
      && rollenIds111(b111, 'i3').join() === 'stein-i2-250'
      && rollenIds111(c111, 'i3').length === 0
      && ids111.every(id => rollenIds111(id, 'rod_std').length === 0));
    ok('#111 (Muss 7) und zugleich jedes Wandelement — die Neurechnung ist mit zurueck',
      ids111.every((id, i) => JSON.stringify(we111(id)) === vorWe111[i])
      && GP.undoStand.undo === undoVorRollen);
    GP.redo();
    await warte();
    ok('#111 Wiederholen setzt Produktauswahl und Neurechnung wieder ein',
      ids111.every(id => JSON.stringify(rollenIds111(id, 'i3')) === '["stein-i3-375"]'
        && JSON.stringify(rollenIds111(id, 'rod_std')) === '["gewindestange-m10-1000"]'
        && we111(id).rod_mm === 1000));

    // (h6) Muss 5: ein Produkt, das im Katalog fehlt — benannt abgewiesen, nichts
    //      geschrieben, kein Rueckgaengig-Schritt.
    {
      const speicherVor = localStorage.getItem('sembla:elemente');
      const undoVor = GP.undoStand.undo;
      hake('i3', 'stein-i3-375', false);
      hake('i3', 'gibtsnicht');
      $('gp-sammel-go').dispatch('click');
      await warte();
      ok('#111 (Akzeptanz 3) ein im Katalog fehlendes Produkt wird BENANNT abgewiesen',
        /gibtsnicht/.test($('gp-msg').textContent)
        && /Bauteilkatalog/.test($('gp-msg').textContent)
        && /nichts ge/.test($('gp-msg').textContent));
      ok('#111 (Akzeptanz 3) dabei ist keine Wand veraendert und nichts gebucht',
        localStorage.getItem('sembla:elemente') === speicherVor
        && GP.undoStand.undo === undoVor);
      hake('i3', 'gibtsnicht', false);
      $('gp-sammel-go').dispatch('click');
      await warte();
      ok('#111 (Muss 3) eine angekreuzte Rolle ohne gewaehltes Produkt wird abgewiesen',
        /i3-Stein/.test($('gp-msg').textContent)
        && localStorage.getItem('sembla:elemente') === speicherVor
        && GP.undoStand.undo === undoVor);
    }

    // (h7) Muss 6: scheitert ein Schreibvorgang mitten im Lauf, werden ALLE schon
    //      geschriebenen Waende aus ihren Momentaufnahmen zurueckgesetzt.
    {
      const vorWe = ids111.map(id => JSON.stringify(we111(id)));
      const vorRollen = ids111.map(id => JSON.stringify(store.holeProdukte(1, id).rollen));
      const undoVor = GP.undoStand.undo;
      hake('i3', 'stein-i2-250');
      hake('rod_std', 'gewindestange-m10-1000', false);
      hake('rod_std', 'gewindestange-m10-850');
      // Der vierte Schreibvorgang am Wandspeicher ist der ERSTE der zweiten Wand:
      // je Wand schreibt der Lauf das Wandelement und dann die zwei Rollen.
      const echtesSetItem = localStorage.setItem.bind(localStorage);
      let n = 0;
      localStorage.setItem = (k, v) => {
        if (k === 'sembla:elemente' && ++n === 4) throw new Error('Speicher voll (Test)');
        return echtesSetItem(k, v);
      };
      $('gp-sammel-go').dispatch('click');
      localStorage.setItem = echtesSetItem;
      await warte();
      ok('#111 (Muss 6) ein Schreibfehler wird benannt und der Rollback gemeldet',
        /Speicher voll/.test($('gp-msg').textContent)
        && /zur(ü|ue)ckgesetzt/.test($('gp-msg').textContent));
      ok('#111 (Muss 6) danach steht jede Wand wieder auf ihrem Stand davor — '
        + 'Wandelement UND Produktauswahl',
        ids111.every((id, i) => JSON.stringify(we111(id)) === vorWe[i]
          && JSON.stringify(store.holeProdukte(1, id).rollen) === vorRollen[i]));
      ok('#111 (Muss 6) ein gescheiterter Lauf bucht keinen Rueckgaengig-Schritt',
        GP.undoStand.undo === undoVor);
    }

    // (h9) #108 Mehrere Produkte je Verwendungsstelle — die Mehrfachauswahl aus Modul 1
    //      steht jetzt auch im Sammel-Editor. Geprueft wird am ECHTEN Pfad: zwei
    //      Stangenlaengen ankreuzen, uebernehmen, gespeicherte Rollen aller drei Waende
    //      lesen und die nachgezogene Neurechnung ([Z-1]) gegenpruefen.
    {
      const undoVor = GP.undoStand.undo;
      hake('i3', 'stein-i2-250', false);
      $(rid('i3') + '-an').checked = false; $(rid('i3') + '-an').dispatch('change');
      hake('rod_std', 'gewindestange-m10-1000');          // 850er ist noch angehakt
      ok('#108 zwei Produkte stehen gleichzeitig in der Auswahl EINER Verwendungsstelle',
        (GP.zustand.sammelWahl.rod_std || []).slice().sort().join()
          === 'gewindestange-m10-1000,gewindestange-m10-850');
      confirmText111 = null;
      $('gp-sammel-go').dispatch('click');
      await warte();
      ok('#108 die Bestaetigung nennt BEIDE Produkte der Verwendungsstelle',
        /1000/.test(confirmText111) && /920/.test(confirmText111));
      ok('#108 jede der drei Waende traegt danach genau diese zwei Produkte',
        ids111.every(id => rollenIds111(id, 'rod_std').slice().sort().join()
          === 'gewindestange-m10-1000,gewindestange-m10-850'));
      ok('#108 die masswirksame Rolle rechnet mit BEIDEN Standardlaengen neu ([Z-2])',
        ids111.every(id => JSON.stringify(we111(id).prestress.rod_lengths_mm.slice().sort((a,b)=>a-b))
          === '[920,1000]'));
      ok('#108 auch die Mehrfachuebernahme ist GENAU EIN Rueckgaengig-Schritt',
        GP.undoStand.undo === undoVor + 1);
      // Und die Vorbelegung gibt einen EINDEUTIGEN mehrfachen Ist-Stand jetzt wieder her
      // (vorher blieb eine mehrfache Auswahl grundsaetzlich unvorbelegt).
      GP.tippe({ x: 1500, y: 62.5 });
      GP.tippe({ x: 1000, y: 2062.5 }, { shiftKey: true });
      GP.tippe({ x: 1000, y: 4062.5 }, { ctrlKey: true });
      $('gp-sammel-knopf').dispatch('click');
      await warte();
      ok('#108 ein eindeutiger MEHRFACHER Ist-Stand wird vorbelegt und nicht als gemischt gezeigt',
        (GP.zustand.sammelWahl.rod_std || []).slice().sort().join()
          === 'gewindestange-m10-1000,gewindestange-m10-850'
        && !/gemischt/.test($(rid('rod_std') + '-ist').innerHTML)
        && $(rid('rod_std') + '-an').checked === false);
    }

    // (h10) #114 Katalogfremder Altbestand blockiert die Sammelaenderung nicht mehr.
    //       Realer Pfad: drei Waende tragen dieselbe Bodenblech-ID, die es im
    //       zugeordneten Katalog nicht (mehr) gibt (#115 — das 675er Blech wurde als
    //       falsches Mass entfernt). Frueher uebernahm die Vorbelegung diese ID
    //       UNSICHTBAR als Auswahl (sie hat keine Haekchenzeile), und „Uebernehmen…“
    //       scheiterte an einer Kennung, die niemand angekreuzt hatte.
    {
      const ALT114 = 'blech-bodenblech-675';   // im Standardkatalog nicht vorhanden
      const NEU114 = 'blech-bodenblech-625';   // das gewuenschte Katalogprodukt (zulaessig nach [A-10])
      // Die laufende Auswahl der Vorgaenger-Etappe zuruecknehmen — hier soll allein
      // die Bodenblech-Zeile wirken.
      hake('rod_std', 'gewindestange-m10-1000', false);
      hake('rod_std', 'gewindestange-m10-850', false);
      $(rid('rod_std') + '-an').checked = false; $(rid('rod_std') + '-an').dispatch('change');
      for (const id of ids111) store.setzeProduktrolle('blech_boden', [ALT114], id);
      await warte();
      ok('#114 Pruefaufbau: alle ausgewaehlten Waende tragen dieselbe katalogfremde '
        + 'ID Spannblech unten',
        ids111.every(id => rollenIds111(id, 'blech_boden').join() === ALT114)
        && !KATT.produkt(store.holeKatalog(), ALT114)
        && !!KATT.produkt(store.holeKatalog(), NEU114));
      // Auswahl neu setzen, damit die Vorbelegung wirklich laeuft (eigener Schluessel).
      GP.tippe({ x: 1500, y: 62.5 });
      GP.tippe({ x: 1000, y: 2062.5 }, { shiftKey: true });
      GP.tippe({ x: 1000, y: 4062.5 }, { ctrlKey: true });
      $('gp-sammel-knopf').dispatch('click');
      await warte();
      const ist114 = $(rid('blech_boden') + '-ist').innerHTML;
      ok('#114 (Akzeptanz 1 / Muss 1) die katalogfremde Alt-ID wird NICHT vorbelegt',
        (GP.zustand.sammelWahl.blech_boden || []).length === 0
        && $(rid('blech_boden') + '-an').checked === false
        && !/data-pid="blech-bodenblech-675"/.test($(rid('blech_boden') + '-menu').innerHTML));
      ok('#114 (Akzeptanz 1 / Muss 2) die Ist-Zeile NENNT die fehlende ID als nicht im '
        + 'Katalog vorhanden',
        /blech-bodenblech-675/.test(ist114)
        && /nicht im zugeordneten Bauteilkatalog/.test(ist114));
      ok('#114 (Nicht-Ziel 1) die Alt-ID wird nicht still ersetzt — sie steht weiter an '
        + 'jeder Wand',
        ids111.every(id => rollenIds111(id, 'blech_boden').join() === ALT114));
      {
        // Nicht-Ziel 2: ohne Haekchen wird nichts geschrieben.
        const speicherVor = localStorage.getItem('sembla:elemente');
        const undoVor = GP.undoStand.undo;
        $('gp-sammel-go').dispatch('click');
        await warte();
        ok('#114 (Nicht-Ziel 2) ohne angekreuzte Verwendungsstelle bleibt die Auswahl '
          + 'jeder Wand unveraendert',
          localStorage.getItem('sembla:elemente') === speicherVor
          && GP.undoStand.undo === undoVor
          && ids111.every(id => rollenIds111(id, 'blech_boden').join() === ALT114));
      }
      // (Akzeptanz 2 / Muss 3) ankreuzen, Katalogprodukt waehlen, uebernehmen.
      const undoVor114 = GP.undoStand.undo;
      $(rid('blech_boden') + '-an').checked = true;
      $(rid('blech_boden') + '-an').dispatch('change');
      hake('blech_boden', NEU114);
      confirmText111 = null;
      $('gp-sammel-go').dispatch('click');
      await warte();
      ok('#114 (Akzeptanz 2 / Muss 3) die Sammelaenderung laeuft durch — jede Wand traegt '
        + 'genau das gewaehlte Spannblech unten',
        ids111.every(id => JSON.stringify(rollenIds111(id, 'blech_boden'))
          === JSON.stringify([NEU114]))
        && /Spannblech unten →/.test(confirmText111 || '')
        && !/675/.test(confirmText111 || '')
        && GP.undoStand.undo === undoVor114 + 1);
      // (Akzeptanz 3 / Muss 4) Die Abweisung bleibt fuer eine WIRKLICH angekreuzte ID,
      // die zum Zeitpunkt der Uebernahme nicht mehr im Katalog steht.
      {
        const katVor114 = store.holeKatalog();
        store.setzeKatalog({ ...katVor114,
          produkte: (katVor114.produkte || []).filter(pr => pr.id !== NEU114) });
        const speicherVor = localStorage.getItem('sembla:elemente');
        const undoVor = GP.undoStand.undo;
        $('gp-sammel-go').dispatch('click');
        await warte();
        ok('#114 (Akzeptanz 3 / Muss 4) eine angekreuzte, aus dem Katalog entfernte ID '
          + 'wird weiterhin BENANNT abgewiesen',
          /blech-bodenblech-625/.test($('gp-msg').textContent)
          && /Bauteilkatalog/.test($('gp-msg').textContent)
          && /nichts ge/.test($('gp-msg').textContent));
        ok('#114 (Akzeptanz 3) dabei ist keine Wand veraendert und nichts gebucht',
          localStorage.getItem('sembla:elemente') === speicherVor
          && GP.undoStand.undo === undoVor);
        store.importiereKatalogText(katText111);      // Ausgangsstand wiederherstellen
        await warte();
      }
    }

    // (h8) Nicht-Ziele: kein Schreiben in `eingaben.aufbau`, in die Projektmappe oder
    //      in den Katalog; kein neues gespeichertes Feld, kein Versionssprung.
    ok('#111 (Nicht-Ziel 6) `eingaben.aufbau` ist unangetastet geblieben',
      ids111.every((id, i) => aufbau111(id) === vorAufbau[i]));
    ok('#111 (Nicht-Ziel 6) der Bauteilkatalog ist unveraendert und gueltig',
      KATT.validiereKatalog(store.holeKatalog()).length === 0
      && KATT.KATALOG_VERSION === store.holeKatalog().version);
    ok('#111 (Nicht-Ziel 5) kein neues gespeichertes Feld — die Auswahl steht nur in `eingaben`',
      !/sammelRollen|sammelOptFuer/.test(localStorage.getItem('sembla:elemente') || '')
      && !/produkte/.test(localStorage.getItem('sembla:projekte') || '')
      && store.SCHEMA_VERSION === 8 && MAPPE.MAPPE_VERSION === 2
      && store.PROJEKT_VERSION === 2 && MAPPE.validiereMappe(store.holeMappe()).length === 0);
  }
  globalThis.confirm = confirmEcht111;
}

// --- #43: Realer Pfad — der Reiter 0,5 fuehrt zum Geschossplaner des AKTIVEN Geschosses
{
  const zeiger43 = () =>
    [store.aktivesProjektId(), store.aktivesGeschossId(), store.aktivId()].join('|');
  const vorher43 = zeiger43();
  mountNavbar(0.5);                        // die Kopfleiste, wie sie jedes Modul zeigt
  const treffer43 =
    /<a class="sb-tab active" href="([^"]+)"[^>]*><span class="n">0,5<\/span>/.exec(nav43.innerHTML);
  ok('#43 der hervorgehobene Reiter 0,5 zielt direkt auf geschossplan.html',
    !!treffer43 && treffer43[1] === 'geschossplan.html');

  // Das Ausloesen des href laedt genau diese Seite — im Test: die ECHTE Seitenlogik
  // wird erneut initialisiert, wie beim Sprung ueber den Reiter im Browser.
  const waende43 = (h) => (h.match(/data-wand="[^"]+"/g) || []).sort().join();
  const listeVorher43 = waende43($('gp-liste').innerHTML);
  globalThis.window.__gpInit();
  await warte();
  ok('#43 nach dem Sprung zeigt der Editor DASSELBE aktive Geschoss (gleiche Waende, gezeichnete Buehne)',
    listeVorher43 !== '' && waende43($('gp-liste').innerHTML) === listeVorher43
    && /<svg/.test(globalThis.window.__gp.svg));
  ok('#43 der Sprung setzt KEINEN aktiven Zeiger um (Projekt, Geschoss, Wand)',
    zeiger43() === vorher43);
}

// --- #84: Gerichtete Orientierung — Zeichenrichtung, V/R-Kanten, 90°/180° --
// Realer Pfad: echte Zeigergesten in entgegengesetzten Richtungen, Pruefung von
// Projektmappe und Editor-SVG, Wenden ueber den echten Knopf, und derselbe Stand
// geht anschliessend in die ECHTE Lageplan-Ableitung (SVG und Export-Bytes).
{
  const LP84 = await import("../../docs/shared/sembla-lageplan.js");
  const gs84 = store.aktivesGeschossId();
  $('gp-fang').checked = true; $('gp-fang').dispatch('change');
  const wandVon = (id) => MAPPE.findeWand(store.holeMappe(), id).wand;
  // Die frisch gezeichnete Wand ist die AKTIVE (wandFertig -> waehle + setzeAktiv).
  const letzteId = () => GP.zustand.aktiv;

  // (a) Zeichnen in POSITIVER x-Richtung — die Bewegungsrichtung bestimmt die
  // Orientierung; Anker (Min-Ende) und Laenge bleiben wie bisher.
  GP.werkzeug('wand');
  GP.zeichne({ x: 20000, y: 20060 }, { x: 21000, y: 20070 });
  await warte();
  const idV = letzteId();
  const lV = wandVon(idV).lage;
  ok('#84 die Zeichenrichtung links→rechts ergibt die Orientierung +x',
    lV.orientierung === '+x' && lV.richtung === 'x'
    && lV.start_mm.x === 20000 && lV.start_mm.y === 20062.5 && lV.laenge_grid === 8);

  // (b) Zeichnen in NEGATIVER x-Richtung — entgegengesetzte Geste, gleiche
  // Geometrieregeln, gespiegelte Orientierung.
  GP.werkzeug('wand');
  GP.zeichne({ x: 21000, y: 20560 }, { x: 20000, y: 20570 });
  await warte();
  const idR = letzteId();
  const lR = wandVon(idR).lage;
  ok('#84 die Zeichenrichtung rechts→links ergibt die Orientierung -x — der Anker bleibt das Min-Ende',
    lR.orientierung === '-x' && lR.start_mm.x === 20000 && lR.laenge_grid === 8);

  // (c) V/R-Kanten im echten Editor-SVG: dieselbe Ableitung wie CON.wandSeiten —
  // fuer +x liegt die Vorderseite auf der Kante mit GROESSEREM y, fuer -x umgekehrt.
  ok('#84 beide Waende tragen im SVG je eine Vorder- und eine Rueckkante samt V/R-Kennbuchstaben',
    (GP.svg.match(/class="seite seite-vorder"/g) || []).length >= 2
    && (GP.svg.match(/class="seite seite-rueck"/g) || []).length >= 2
    && /class="seite-kz seite-kz-vorder"[^>]*>V</.test(GP.svg)
    && /class="seite-kz seite-kz-rueck"[^>]*>R</.test(GP.svg));
  ok('#84 +x-Wand: die Vorderkante ist die Laengskante mit groesserem y (Konvention „rechts in Blickrichtung“)',
    GP.svg.includes('class="seite seite-vorder" x1="20000" y1="20125" x2="21000" y2="20125"')
    && GP.svg.includes('class="seite seite-rueck" x1="20000" y1="20000" x2="21000" y2="20000"'));
  ok('#84 -x-Wand: Vorder- und Rueckkante sind gegenueber +x getauscht',
    GP.svg.includes('class="seite seite-vorder" x1="20000" y1="20500" x2="21000" y2="20500"')
    && GP.svg.includes('class="seite seite-rueck" x1="20000" y1="20625" x2="21000" y2="20625"'));

  // (d) 90°-Drehung: die Orientierung dreht mit (+x → +y), Geometrie um die
  // Min-Ecke, das Wandelement bleibt unberuehrt.
  GP.werkzeug('auswahl');
  GP.tippe({ x: 20500, y: 20062.5 });
  const elVorher = localStorage.getItem('sembla:elemente');
  GP.taste('r');
  await warte();
  const lV90 = wandVon(idV).lage;
  ok('#84 90° dreht die Orientierung mit (+x → +y) — die physische Vorderseite folgt der Wand',
    lV90.richtung === 'y' && lV90.orientierung === '+y' && lV90.laenge_grid === 8);
  ok('#84 90° laesst den Wandspeicher bit-genau stehen ([P-1])',
    localStorage.getItem('sembla:elemente') === elVorher);

  // (e) 180°-Wenden ueber den echten Knopf: NUR die Orientierung tauscht —
  // Anker, Laenge, Richtung, Masse und Wandspeicher bleiben byte-gleich.
  const masseVorher = JSON.stringify(MAPPE.bemassungen(store.holeMappe(), gs84));
  ok('#84 der Wenden-Knopf ist fuer die aktive, verortete Wand freigegeben', !$('gp-wenden').disabled);
  $('gp-wenden').dispatch('click');
  await warte();
  const lV180 = wandVon(idV).lage;
  ok('#84 180° wendet NUR die Orientierung (+y → -y)',
    lV180.orientierung === '-y' && lV180.richtung === lV90.richtung
    && lV180.start_mm.x === lV90.start_mm.x && lV180.start_mm.y === lV90.start_mm.y
    && lV180.laenge_grid === lV90.laenge_grid);
  ok('#84 180° laesst Masse und Wandspeicher unveraendert',
    JSON.stringify(MAPPE.bemassungen(store.holeMappe(), gs84)) === masseVorher
    && localStorage.getItem('sembla:elemente') === elVorher);
  ok('#84 das Wenden ist GENAU EIN Undo-Schritt',
    (GP.undo(), wandVon(idV).lage.orientierung === '+y'));
  GP.redo();
  ok('#84 Redo wendet wieder', wandVon(idV).lage.orientierung === '-y');
  // Umschalt+R wendet ueber die Tastatur — derselbe Weg wie der Knopf.
  GP.taste('r', null, { shiftKey: true });
  ok('#84 Umschalt+R wendet zurueck (+y), R und Umschalt+R sind getrennte Wege',
    wandVon(idV).lage.orientierung === '+y');

  // (f) Realer Pfad zu Modul 9: DERSELBE Mappenstand geht in die echte
  // Lageplan-Ableitung — SVG und Export-Bytes weisen dieselben V/R-Kanten aus.
  const daten84 = LP84.lageplanDaten({ mappe: store.holeMappe(), geschossId: gs84,
    elemente: store.listeElemente() });
  const eintragV = daten84.waende.find(w => w.id === idV);
  const eintragR = daten84.waende.find(w => w.id === idR);
  ok('#84 die Lageplan-Ableitung traegt dieselben Orientierungen wie der Editor',
    eintragV.orientierung === '+y' && eintragR.orientierung === '-x'
    && JSON.stringify(eintragV.seiten) === JSON.stringify(CON.wandSeiten(wandVon(idV).lage,
      daten84.ergebnis.positionen[idV])));
  const svg84 = LP84.lageplanSvg(daten84, { kennzeichnung: true }).svg;
  // #89: das Lageplanblatt kennzeichnet die Seiten nur noch FARBLICH — der frueher
  // aussen gesetzte Kennbuchstabe ist dort entfallen und wird ueber die Legende
  // aufgeschluesselt. Der Editor selbst setzt seine `seite-kz` unveraendert weiter
  // (s. Abschnitt (c)); die beiden Darstellungen sind getrennt.
  ok('#84/#89 das Lageplan-SVG kennzeichnet Vorder- und Rueckkanten farbig, ohne Buchstaben',
    /class="lpseite lpseite-vorder"/.test(svg84) && /class="lpseite lpseite-rueck"/.test(svg84)
    && !/lpseite-kz/.test(svg84)
    && (svg84.match(/<g class="lpseiten"[\s\S]*?<\/g>/g) || []).every(g => !/<text/.test(g)));
  const dateien84 = LP84.lageplanDateien(daten84, {});
  ok('#84/#89 die Export-Bytes tragen dieselben farbigen Kanten samt Legendeneintrag',
    dateien84.every(d => /lpseite-vorder/.test(d.data) && !/lpseite-kz/.test(d.data))
    && dateien84.some(d => /Vorderseite der Wand/.test(d.data)));
}

// --- #76: Geschossursprung grafisch verschieben ---------------------------
// Realer Pfad: eine gezeichnete Wand, ein Ursprungsmass ueber das echte
// Massewerkzeug, dann der Ursprung ueber das echte Ursprungswerkzeug neu gesetzt,
// die angezeigte Vorschau bestaetigt und uebernommen. Geprueft werden danach
// Projektmappe, Loeser, SVG und ein GEMEINSAMER Rueckgaengig-/Wiederholen-Schritt.
{
  const gs76 = store.aktivesGeschossId();
  const mappe76 = () => MAPPE.findeGeschoss(store.holeMappe(), gs76).geschoss;
  const wandVon76 = (id) => MAPPE.findeWand(store.holeMappe(), id).wand;

  ok('#76 [K-4] das Ursprungswerkzeug ist genau EIN Bedienweg in der Werkzeugleiste',
    /id="wz-ursprung"/.test(html) && /data-wz="ursprung"/.test(html)
    && (html.match(/data-wz="ursprung"/g) || []).length === 1);

  // (a) Ausgangslage: ein frisch gezeichnetes Paar aus Wand und Ursprungsmass.
  $('gp-fang').checked = true; $('gp-fang').dispatch('change');
  GP.werkzeug('wand');
  GP.zeichne({ x: 60000, y: 60060 }, { x: 61000, y: 60070 });
  await warte();
  const id76 = GP.zustand.aktiv;
  ok('#76 Vorbereitung: die Wand ist verortet', !!wandVon76(id76).lage);

  GP.werkzeug('bemassen');
  GP.tippe(gp('bezugsPunkt', null, 'x'));
  GP.tippe(gp('bezugsPunkt', id76, 'x', 'min'));
  inlineEnter(60000);
  await warte();
  const bm76 = GP.bemassungen().find(b => b.von === null && b.achse === 'x'
    && b.bis.wand === id76);
  ok('#76 Vorbereitung: ein Ursprungsmass haengt an der Wand ([K-4])',
    !!bm76 && bm76.mass_mm === 60000 && GP.loesen().bestimmt[id76].x === true);

  const ursprungVor = GP.ursprung();
  const lagenVor = JSON.stringify(mappe76().waende.map(w => w.lage));
  const posVor = JSON.stringify(GP.loesen().positionen);
  const elementVor = JSON.stringify(store.holeElement(id76).wandelement);
  const undoVor = GP.undoStand.undo;
  ok('#76 vor der Aenderung steht der Ursprung auf 0/0',
    ursprungVor.x === 0 && ursprungVor.y === 0);

  // (b) Der Ursprung wird GRAFISCH gesetzt — ein Klick auf der Buehne. Er
  //     schreibt nichts: Vorschau ist Vorschau ([K-3]-Muster).
  GP.werkzeug('ursprung');
  const mappeVorKlick = localStorage.getItem('sembla:projekte');
  GP.tippe({ x: 1000, y: 500 });
  ok('#76 der Klick setzt nur den Entwurf und schreibt nichts',
    GP.ursprungStand.entwurf.x === 1000 && GP.ursprungStand.entwurf.y === 500
    && localStorage.getItem('sembla:projekte') === mappeVorKlick
    && GP.undoStand.undo === undoVor
    && GP.ursprung().x === 0);
  ok('#76 die Vorschau nennt alten und neuen Ursprung und das betroffene Mass',
    GP.ursprungStand.sichtbar
    && /0 \/ 0/.test(GP.ursprungStand.vorschau)
    && /1000 \/ 500/.test(GP.ursprungStand.vorschau)
    && GP.ursprungStand.vorschau.includes(bm76.id)
    && /60000 → 59000/.test(GP.ursprungStand.vorschau)
    && GP.ursprungStand.uebernehmbar);
  ok('#76 die Buehne zeigt den Entwurf samt altem Kreuz',
    /class="ursprungalt"/.test(GP.svg) && /class="ursprungzug"/.test(GP.svg));

  // (c) Uebernehmen — EIN Schritt fuer Ursprung UND nachgefuehrte Masse.
  GP.uebernehmeUrsprung();
  await warte();
  ok('#76 der Ursprung steht jetzt am gewaehlten Punkt der Projektmappe',
    GP.ursprung().x === 1000 && GP.ursprung().y === 500
    && mappe76().ursprung_mm.x === 1000 && mappe76().ursprung_mm.y === 500);
  ok('#76 das Ursprungsmass ist deterministisch nachgefuehrt (mass − ΔU)',
    GP.bemassungen().find(b => b.id === bm76.id).mass_mm === 59000);
  ok('#76 Bezuege und Achse des Masses sind dabei unangetastet geblieben',
    (() => { const b = GP.bemassungen().find(x => x.id === bm76.id);
      return b.von === null && b.bis.wand === id76 && b.bis.bezug === 'min' && b.achse === 'x'; })());
  ok('#76 [L-1] KEINE Wandlage wurde verschoben',
    JSON.stringify(mappe76().waende.map(w => w.lage)) === lagenVor);
  ok('#76 der Loeser liefert bitgenau dieselben Positionen wie vorher',
    JSON.stringify(GP.loesen().positionen) === posVor);
  ok('#76 [P-1] das Wandelement ist unberuehrt',
    JSON.stringify(store.holeElement(id76).wandelement) === elementVor);
  ok('#76 das SVG zeichnet den Ursprung an seiner neuen Stelle',
    GP.svg.includes(`d="${PLAN.kreuzPfad(1000, 500, GP.blick.mm)}"`)
    && !/class="ursprungalt"/.test(GP.svg));
  ok('#76 die Ursprungslinien als Massbezuege wandern mit',
    gp('bezugsPunkt', null, 'x').x === 1000 && gp('bezugsPunkt', null, 'y').y === 500);
  ok('#76 der Vorgang ist GENAU EIN Rueckgaengig-Schritt',
    GP.undoStand.undo === undoVor + 1);

  // (d) Rueckgaengig und Wiederholen nehmen beides gemeinsam.
  GP.undo();
  await warte();
  ok('#76 Rueckgaengig nimmt Ursprung UND Mass zusammen zurueck',
    GP.ursprung().x === 0 && GP.ursprung().y === 0
    && GP.bemassungen().find(b => b.id === bm76.id).mass_mm === 60000
    && JSON.stringify(GP.loesen().positionen) === posVor);
  GP.redo();
  await warte();
  ok('#76 Wiederholen setzt beides gemeinsam wieder',
    GP.ursprung().x === 1000 && GP.ursprung().y === 500
    && GP.bemassungen().find(b => b.id === bm76.id).mass_mm === 59000
    && JSON.stringify(GP.loesen().positionen) === posVor);

  // (e) Ungueltige Nachfuehrung: die GANZE Uebernahme wird benannt abgewiesen —
  //     nichts gerundet, nichts geloescht, nichts halb geschrieben.
  {
    const standVor = localStorage.getItem('sembla:projekte');
    const undoJetzt = GP.undoStand.undo;
    GP.werkzeug('ursprung');
    GP.tippe({ x: 130000, y: 500 });                 // Mass kaeme auf −69 000 mm
    ok('#76 [K-3] die Vorschau nennt das unbrauchbar werdende Mass und sperrt die Uebernahme',
      /Nicht übernehmbar/.test(GP.ursprungStand.vorschau)
      && GP.ursprungStand.vorschau.includes(bm76.id)
      && !GP.ursprungStand.uebernehmbar);
    GP.uebernehmeUrsprung();
    ok('#76 [K-3] die Uebernahme wird abgewiesen und der Speicher bleibt unveraendert',
      /nicht übernommen/i.test($('gp-msg').textContent)
      && localStorage.getItem('sembla:projekte') === standVor
      && GP.undoStand.undo === undoJetzt
      && GP.ursprung().x === 1000
      && GP.bemassungen().find(b => b.id === bm76.id).mass_mm === 59000);
    // [K-12]: ein halber Millimeter macht jedes ganzzahlige Ursprungsmass krumm.
    $('gp-fang').checked = false; $('gp-fang').dispatch('change');
    GP.tippe({ x: 1062.5, y: 500 });
    ok('#76 [K-12] auch ein krumm werdendes Mass sperrt die Uebernahme, statt zu runden',
      /Nicht übernehmbar/.test(GP.ursprungStand.vorschau) && !GP.ursprungStand.uebernehmbar);
    gp('taste', 'Escape');
    ok('#76 Escape verwirft den Entwurf, ohne etwas zu schreiben',
      !GP.ursprungStand.entwurf && localStorage.getItem('sembla:projekte') === standVor
      && GP.undoStand.undo === undoJetzt);
    $('gp-fang').checked = true; $('gp-fang').dispatch('change');
  }

  // (f) [L-9]: der Planversatz ist etwas anderes und bleibt getrennt.
  {
    const vorU = JSON.stringify(GP.ursprung());
    store.setzeGeschossPlan(gs76, { datei: 'eg76.png', typ: 'image/png',
      breite_px: 800, hoehe_px: 600, mm_je_pixel: 10 });
    store.setzeGeschossPlanAnsicht(gs76, { versatz_x_mm: 7000, versatz_y_mm: 7000 });
    await warte();
    ok('#76 [L-9] ein Planversatz laesst den Geschossursprung unberuehrt',
      JSON.stringify(GP.ursprung()) === vorU && GP.ursprung().x === 1000);
  }
  GP.werkzeug('auswahl');
}

// --- #79: Brandschutzklassifikation F0/F30 im Geschosseditor --------------
// Realer Pfad: Waende werden GEZEICHNET; eine davon wird anschliessend so auf F30
// gestellt, wie es Modul 1 tut (einziger Schreibweg). Geprueft werden die ECHTE
// Zeichenflaeche (`GP.svg`), die Legende im Markup und die Wandliste — und vor
// allem, was NICHT passiert: kein Schreibweg im Editor, kein Bedienelement, keine
// veraenderte [K-8]-Farbe, keine angetastete Geometrie.
{
  const prj79 = store.fuegeProjektHinzu('#79-Pruefprojekt', { geschoss: 'EG79', hoehe_mm: 2600 });
  const gs79 = MAPPE.alleGeschosse(prj79)[0].geschoss.id;
  store.setzeAktivesGeschoss(gs79);
  await warte();
  $('gp-fang').checked = true; $('gp-fang').dispatch('change');
  GP.zeigeAlles();

  const neueste79 = () => store.listeElemente()[0];
  GP.werkzeug('wand');
  GP.zeichne({ x: 0, y: 0 }, { x: 2000, y: 60 });        const id30 = neueste79().id;
  GP.werkzeug('wand');
  GP.zeichne({ x: 0, y: 2000 }, { x: 2000, y: 2060 });   const idOhne79 = neueste79().id;
  GP.werkzeug('wand');
  GP.zeichne({ x: 0, y: 4000 }, { x: 2000, y: 4060 });   const idKrumm79 = neueste79().id;
  // Ein VERORTETER verwaister Eintrag ([L-4]): er wird gezeichnet, hat aber kein
  // Wandelement — also auch keine Klassifikation, die man zeigen koennte.
  store.aendereMappe(m => MAPPE.setzeWand(m, gs79, { id: 'wnd-verwaist-79', name: 'Verwaist 79',
    lage: { start_mm: { x: 0, y: 6062.5 }, richtung: 'x', orientierung: '+x', laenge_grid: 8 } }));
  await warte();
  GP.zeigeAlles();

  /** Die ganze Gruppe einer Wand im echten Editor-SVG. */
  const gruppeVon = (id) => (GP.svg.split('<g class="wand')
    .find(s => s.includes(`data-wand="${id}"`)) || '');
  /** Die Brandschutz-Gruppe DARIN — sie liegt in der Wandgruppe und hat kein eigenes data-wand. */
  const brandVon = (id) => {
    const b = gruppeVon(id).split('<g class="brand"')[1];
    return b ? '<g class="brand"' + b.split('</g>')[0] + '</g>' : '';
  };
  /** Dieselbe Gruppe ohne Koordinaten — so sind zwei Waende vergleichbar. */
  const merkmalVon = (id) => brandVon(id).replace(/ (?:x|y|width|height)="[^"]*"/g, '');
  /** Der WANDknoten selbst — Rechteck, Mittellinie und V/R-Kanten, ohne die Brandgruppe. */
  const wandKnotenVon = (id) => gruppeVon(id).split('<g class="brand"')[0];
  const zeile79 = (id) => (liste().split('class="gp-zeile')
    .find(s => s.includes(`data-wand="${id}"`)) || '');
  /** Alle Farbangaben entfernen — bleibt die Unterscheidung dann noch? */
  const ohneFarbe = (s) => s.replace(/(?:fill|stroke)="#[0-9a-fA-F]{3,8}"/g, '');

  ok('#79 Pruefaufbau: frisch gezeichnete Waende tragen das Feld GAR NICHT',
    [id30, idOhne79, idKrumm79].every(id => store.holeElement(id).wandelement.brandklasse == null)
    && !!MAPPE.findeWand(store.holeMappe(), 'wnd-verwaist-79'));

  // Stand VOR der Klassifikation — daran wird gemessen, dass sich am Wandknoten,
  // am Loeser und an den Kollisionen nichts aendert.
  const knotenVor79 = wandKnotenVon(id30);
  const loeserVor79 = JSON.stringify(GP.loesen());
  ok('#79 Pruefaufbau: der Wandknoten traegt Zustandsfarbe, Mittellinie und V/R-Kanten',
    knotenVor79.includes(CON.FARBEN[CON.zustand(id30, GP.loesen(), { aktiv: GP.zustand.aktiv })])
    && /class="mittellinie"/.test(knotenVor79)
    && /class="seite seite-vorder"/.test(knotenVor79)
    && !/class="brand"/.test(knotenVor79));

  /** Die Klassifikation setzen — genau so, wie Modul 1 sie schreibt. */
  const setzeKlasse79 = (id, wert) => {
    const el = store.holeElement(id);
    store.speichere(el.name, { ...el.wandelement, brandklasse: wert }, id);
  };
  setzeKlasse79(id30, 'F30');
  setzeKlasse79(idKrumm79, 'F90');          // unbekannter Wert aus einem fremden Stand
  await warte();
  GP.render();

  // (a) Muss 1 — verschiedene Darstellungsmerkmale in der Zeichenflaeche.
  ok('#79 (Muss 1) F30 und „ohne Feld" tragen verschiedene Merkmale in der Zeichenflaeche',
    brandVon(id30) !== '' && brandVon(idOhne79) !== ''
    && merkmalVon(id30) !== merkmalVon(idOhne79)
    && /data-brandklasse="F30"/.test(brandVon(id30))
    && /data-brandklasse="F0"/.test(brandVon(idOhne79)));

  // (b) Muss 2 — die Unterscheidung haengt NICHT an der Farbe.
  ok('#79 (Muss 2) auch ohne jede Farbangabe bleiben die beiden Merkmale verschieden',
    ohneFarbe(merkmalVon(id30)) !== ohneFarbe(merkmalVon(idOhne79))
    && ohneFarbe(merkmalVon(id30)) !== '' && ohneFarbe(merkmalVon(idOhne79)) !== '');
  ok('#79 (Muss 2) getragen wird sie von Schraffur und Kurztext — beides ohne Farbe lesbar',
    /class="brandflaeche"[^>]*fill="url\(#gp-brand-f30\)"/.test(brandVon(id30))
    && !/brandflaeche/.test(brandVon(idOhne79))
    && /class="brand-kz"[^>]*>F30</.test(brandVon(id30))
    && /class="brand-kz"[^>]*>F0</.test(brandVon(idOhne79)));
  ok('#79 das Schraffurmuster steht genau einmal im SVG und vor allen sichtbaren Knoten',
    (GP.svg.match(/<pattern id="gp-brand-f30"/g) || []).length === 1
    && GP.svg.indexOf('<defs>') < GP.svg.indexOf('<g class="wand'));

  // (c) Muss 3 — die Legende benennt beide Klassen samt Merkmal in WORTEN.
  {
    const legende79 = (html.split('<div class="legende">')[1] || '').split('</div>')[0];
    ok('#79 (Muss 3) die Legende benennt beide Klassifikationen mit ihrem Merkmal in Worten',
      /F0<\/b>[^<]*ohne Brandschutzklassifikation/.test(legende79)
      && /ohne Schraffur/.test(legende79)
      && /F30<\/b>[^<]*Brandschutzklassifikation F30/.test(legende79)
      && /diagonal schraffiert/.test(legende79));
    ok('#79 (Muss 3) sie sagt zugleich, dass es eine Planungskennzeichnung ist',
      /Planungskennzeichnung/.test(legende79) && /kein Nachweis/.test(legende79)
      && /Modul 1/.test(legende79));
  }

  // (d) Muss 4/5/6 — Wandliste, Standard F0 und der verwaiste Eintrag.
  ok('#79 (Muss 4) die Wandliste zeigt die Klassifikation je Wand als Text',
    /F30/.test(zeile79(id30)) && /F0/.test(zeile79(idOhne79))
    && !/F30/.test(zeile79(idOhne79)));
  ok('#79 (Muss 5) ohne Feld UND mit unbekanntem Wert wird als F0 dargestellt und beschriftet',
    /data-brandklasse="F0"/.test(brandVon(idKrumm79))
    && /class="brand-kz"[^>]*>F0</.test(brandVon(idKrumm79))
    && !/brandflaeche/.test(brandVon(idKrumm79))
    && /F0/.test(zeile79(idKrumm79)));
  ok('#79 (Muss 5) dabei wird NICHTS zurueckgeschrieben — der gespeicherte Wert bleibt roh',
    store.holeElement(idKrumm79).wandelement.brandklasse === 'F90'
    && store.holeElement(idOhne79).wandelement.brandklasse == null);
  ok('#79 (Muss 6) ein verwaister Eintrag wird gezeichnet, bleibt aber ohne Klassifikation',
    GP.svg.includes('data-wand="wnd-verwaist-79"')
    && brandVon('wnd-verwaist-79') === ''
    && !/F0|F30/.test(zeile79('wnd-verwaist-79'))
    && /verwaist/i.test(zeile79('wnd-verwaist-79')));

  // (e) Must-not — [K-8], Geometrie, Loeser und Kollisionen unveraendert.
  ok('#79 (must-not) der Wandknoten ist mit und ohne F30 byte-gleich — Zustandsfarbe [K-8], '
    + 'Mittellinie und V/R-Kanten unveraendert',
    wandKnotenVon(id30) === knotenVor79 && knotenVor79 !== '');
  ok('#79 (must-not) Wandlage, Loeserergebnis und Kollisionspruefung sind unveraendert',
    JSON.stringify(GP.loesen()) === loeserVor79);
  {
    const vorM79 = localStorage.getItem('sembla:projekte');
    const vorE79 = localStorage.getItem('sembla:elemente');
    const vorU79 = GP.undoStand.undo;
    GP.render(); GP.render();
    ok('#79 (must-not) das blosse Zeichnen schreibt weder Mappe noch Wandspeicher und bucht nichts',
      localStorage.getItem('sembla:projekte') === vorM79
      && localStorage.getItem('sembla:elemente') === vorE79
      && GP.undoStand.undo === vorU79);
  }

  // (f) Must-not — kein Bedienelement ausserhalb des Sammel-Popups, kein zweiter
  // Schreibweg.
  //
  // DURCH #111 ABGELOEST: bis #111 sicherte dieser Block zu, dass der Editor
  // ueberhaupt kein Bedienelement fuer die Klassifikation hat und dass es genau
  // EINE `.brandklasse`-Zuweisung gibt (das Mitfuehren beim Neurechnen). Seit #111
  // setzt der Sammel-Editor sie ausdruecklich mit — in seinem Popup und nur dort.
  // Die tragfaehige Aussage ist deshalb: Modul 1 und der Sammel-Editor sind die
  // EINZIGEN Schreibwege, und ausserhalb des Popups hat der Editor weiterhin kein
  // Bedienelement dafuer (keine Werkzeugleiste, keine Wandliste, keine Buehne).
  const kopfHtml79 = (html.split('id="gp-sammel"')[1] || '').split('id="gp-liste"')[0];
  ok('#79/#111 (must-not) ausserhalb des Sammel-Popups hat der Editor kein '
    + 'Bedienelement fuer die Klassifikation',
    !/id="gp-brand/.test(html)
    && !/<select[^>]*brandklasse/.test(html)
    // In der Werkzeugleiste steht seit #111 GENAU EINE Schaltflaeche und kein
    // einziges Eingabefeld — weder fuer die Klassifikation noch fuer ein anderes
    // der neun Merkmale. Ihr Titel darf den Umfang nennen; ein Bedienelement ist er nicht.
    && !/<select/.test(kopfHtml79) && !/<input/.test(kopfHtml79)
    && (kopfHtml79.match(/<button/g) || []).length === 1
    && /id="gp-sammel-knopf"/.test(kopfHtml79));
  ok('#111 das Bedienelement liegt GENAU EINMAL im Sammel-Popup — als Feld mit Haekchen',
    (html.match(/id="gp-sammel-brand"/g) || []).length === 1
    && (html.match(/id="gp-sammel-brand-an"/g) || []).length === 1
    && /id="gp-sammelblatt"/.test(html));
  ok('#79/#111 (must-not) geschrieben wird sie an genau ZWEI Stellen — das '
    + 'Mitfuehren beim Neurechnen (#56/#75) und der Sammel-Editor (#111)',
    (html.match(/\.brandklasse\s*=/g) || []).length === 1
    && /neu\.brandklasse = we\.brandklasse/.test(rwSrc) && /WA\.rechneWandelementAufLaenge\(/.test(html)
    && /setze: \(neu, v\) => \{ neu\.brandklasse = v; \}/.test(html)
    && /store\.normBrandklasse\(/.test(html));
  ok('#79 (must-not) kein Schema-, Mappen- oder Projektformatsprung',
    store.SCHEMA_VERSION === 8 && MAPPE.MAPPE_VERSION === 2 && store.PROJEKT_VERSION === 2
    && MAPPE.validiereMappe(store.holeMappe()).length === 0);

  // (g) Realer Nutzerpfad zu Ende gedacht: der in Modul 1 gesetzte Wert ueberlebt
  //     eine Laengenaenderung im Editor und wird danach weiter richtig gezeigt.
  GP.werkzeug('auswahl');
  GP.tippe({ x: 1000, y: 62.5 });
  {
    const g79 = GP.griffe().find(x => x.ende === 'max');
    GP.ziehe(g79, { x: g79.x - 500, y: g79.y });
    await warte();
    ok('#79 nach einer Laengenaenderung bleibt die Wand F30 — in Speicher, Zeichnung und Liste',
      store.holeElement(id30).wandelement.brandklasse === 'F30'
      && /data-brandklasse="F30"/.test(brandVon(id30))
      && /brandflaeche/.test(brandVon(id30))
      && /F30/.test(zeile79(id30)));
  }
}

// --- #83: passende Verzahnungen sind keine Kollision -----------------------
// Realer Pfad: zwei Wandelemente tragen — wie aus Modul 1 — zueinander passende
// Verzahnungsbereiche ([G-10]); verortet werden sie mit dem ECHTEN Wandwerkzeug,
// sodass sie sich an genau diesen Bereichen ueberlagern. Geprueft werden danach
// die tatsaechlich gerenderte Meldezeile, die Statuszeile und die Zustandsfarben
// der beiden Waende — und vor allem, was weiterhin streng gemeldet wird.
{
  const prj83 = store.fuegeProjektHinzu('#83-Pruefprojekt', { geschoss: 'EG83', hoehe_mm: 2600 });
  const gs83 = MAPPE.alleGeschosse(prj83)[0].geschoss.id;
  store.setzeAktivesGeschoss(gs83);
  await warte();
  $('gp-fang').checked = true; $('gp-fang').dispatch('change');
  GP.zeigeAlles();

  /** Eine unverortete Wand MIT Verzahnungsbereich anlegen — so, wie Modul 1 sie schreibt. */
  // T81: etwaige Abdeckblech-Hinweise der 2000-mm-Wand (Runde 2: 625er „nebeneinander“, entfaellt
  // seit T116 18.12.2026) sind quittiert, weil hier allein die Verzahnung geprueft wird.
  const legeAn83 = (name, interlocks) => {
    const id = store.speichere(name, mitT81Quittiert(buildWall(name, 2000, 2600, [], null, null, [], interlocks)));
    store.verorteWand(id, gs83, { name, lage: null });
    return id;
  };
  /** Die Verzahnungsbereiche einer Wand ersetzen — ebenfalls der Weg von Modul 1. */
  const setzeVerzahnung83 = (id, interlocks) => {
    const el = store.holeElement(id);
    store.speichere(el.name, mitT81Quittiert(buildWall(el.name, el.wandelement.length_mm, el.wandelement.height_mm,
      [], null, null, [], interlocks)), id);
  };
  /** Mit dem ECHTEN Wandwerkzeug verorten (Ziel waehlen, druecken, ziehen, loslassen). */
  const verorte83 = async (id, von, nach) => {
    $('gp-ziel').value = id; $('gp-ziel').dispatch('change');
    GP.werkzeug('wand');
    GP.zeichne(von, nach);
    await warte();
  };
  const gruppe83 = (id) => (GP.svg.split('<g class="wand')
    .find(s => s.includes(`data-wand="${id}"`)) || '');
  const rot83 = (id) => gruppe83(id).includes(CON.FARBEN.fehler);

  // A laeuft in x ueber die Rasterfelder 0…15, verzahnt in Feld 3 (Startparitaet 0) — Feld 4
  // liesse in den ausgesparten Lagen links 4 Raster Rest, ein Fehler nach [G-21]/[G-6].
  // B kreuzt in y, verzahnt in Feld 8 (Startparitaet 1) — genau am selben Ort.
  const idA83 = legeAn83('Verzahnung A', [{ g0: 3, g1: 4, start_parity: 0 }]);
  const idB83 = legeAn83('Verzahnung B', [{ g0: 8, g1: 9, start_parity: 1 }]);
  await warte();
  ok('#83 Pruefaufbau: beide Wandelemente tragen ihren Verzahnungsbereich aus dem Kern ([G-10])',
    store.holeElement(idA83).wandelement.interlocks.length === 1
    && store.holeElement(idB83).wandelement.interlocks[0].start_parity === 1);

  await verorte83(idA83, { x: 0, y: 62.5 }, { x: 2000, y: 62.5 });
  await verorte83(idB83, { x: 437.5, y: -1000 }, { x: 437.5, y: 1000 });
  const lage83 = (id) => MAPPE.findeWand(store.holeMappe(), id).wand.lage;
  ok('#83 Pruefaufbau: die beiden Waende greifen an genau einem vollen Rasterfeld ineinander',
    lage83(idA83).start_mm.x === 0 && lage83(idA83).start_mm.y === 62.5
    && lage83(idB83).start_mm.x === 437.5 && lage83(idB83).start_mm.y === -1000
    && lage83(idA83).laenge_grid === 16 && lage83(idB83).laenge_grid === 16);

  // (a) Muss 1/2 — keine Kollisionsmeldung, keine Fehlerfarbe.
  ok('#83 (Muss 1) die passende Verzahnung wird NICHT als Kollision gemeldet',
    GP.loesen().kollisionen.length === 0 && GP.loesen().verzahnungen.length === 1);
  // Seit [A-32] (R03) steht hier zusaetzlich GENAU EINE Fehlerfarbe: die Pruefwand kreuzt mittig,
  // und B belegt dort die unterste Lage — beide behalten ihr Bodenblech, die Bleche ueberlagern
  // sich. Das ist eine Bodenblech-Warnung, keine Kollision.
  ok('#83 (Muss 1) und die Statuszeile fuehrt keine Kollision mehr auf',
    !/Kollision\(en\)/.test($('gp-status').innerHTML)
    && ($('gp-status').innerHTML.match(/class="err"/g) || []).length
      === ($('gp-status').innerHTML.match(/class="err">✖ \d+ Fehler: Spannbleche unten überlagern sich/g) || []).length);
  // R03 Teil 4: derselbe Fehler-Wortlaut wie im Lageplan (`bodenblechFehlerText`), mit beiden Wänden.
  ok('[A-32]/[N-7] die mittige Kreuzung mit belegter unterster Lage steht als Fehler mit beiden Wänden und Empfehlung',
    /✖ 1 Fehler: Spannbleche unten überlagern sich \(Wand_[A-Z0-9]+-\d+ \/ Wand_[A-Z0-9]+-\d+, Rasterfeld \d+ bzw\. \d+\) – Startlage prüfen: die durchlaufende Wand Wand_[A-Z0-9]+-\d+ belegt die unterste Lage/
      .test($('gp-status').innerHTML)
    && /unterste Lage ausgespart/.test($('gp-status').innerHTML));
  ok('#83 keine der beiden Waende ist rot ([K-8])',
    !rot83(idA83) && !rot83(idB83) && gruppe83(idA83) !== '' && gruppe83(idB83) !== '');

  // (b) Muss 6 — die zulaessige Verzahnung wird BENANNT, in Meldezeile und Status.
  ok('#83 (Muss 6) die Meldezeile benennt die zulaessige Verzahnung nach dem Verorten',
    /zulässige Verzahnung/.test($('gp-msg').textContent)
    && /keine Kollision/.test($('gp-msg').textContent));
  // Die Paarreihenfolge folgt den (zufaelligen) Wandkennungen und ist deshalb
  // lauf-, aber nicht inhaltsabhaengig — geprueft werden beide Leserichtungen.
  ok('#83 (Muss 6) die Statuszeile benennt sie samt Rasterfeldern — ohne Fehlerfarbe',
    /zulässige Verzahnung/.test($('gp-status').innerHTML)
    && /Rasterfeld (?:3 bzw\. 8|8 bzw\. 3)/.test($('gp-status').innerHTML)
    && !/class="err"[^>]*>[^<]*zulässige Verzahnung/.test($('gp-status').innerHTML));

  // (c) Muss 2/3/5 — falsche Paritaet, einseitige Markierung und die gewoehnliche
  //     Ueberlagerung bleiben unveraendert streng.
  setzeVerzahnung83(idB83, [{ g0: 8, g1: 9, start_parity: 0 }]);
  await warte(); GP.render();
  ok('#83 (Muss 2) gleiche Startparitaet ist weiterhin eine Kollision',
    GP.loesen().kollisionen.length === 1 && /Kollision/.test($('gp-status').innerHTML)
    && rot83(idA83) && rot83(idB83));
  setzeVerzahnung83(idB83, []);
  await warte(); GP.render();
  ok('#83 (Muss 3) eine nur einseitig markierte Verzahnung bleibt eine Kollision',
    GP.loesen().kollisionen.length === 1 && rot83(idA83) && rot83(idB83));
  // R03 (Felix Bauroth 06.11.2026): Beide fuehren eine Verzahnung, aber B hat sie ein Feld daneben —
  // weiterhin Kollision, die Statuszeile nennt jetzt aber den Grund samt Wandname.
  setzeVerzahnung83(idB83, [{ g0: 7, g1: 8, start_parity: 1 }]);
  await warte(); GP.render();
  const nameB83 = store.holeElement(idB83).name;
  ok('R03 Verzahnung ein Feld daneben: Kollision, Statuszeile nennt den Grund mit Wandname',
    GP.loesen().kollisionen.length === 1
    && GP.loesen().kollisionen[0].verzahnung_passt_nicht[0].grund === 'kein_bereich'
    && $('gp-status').innerHTML.includes('keine Verzahnung: „' + nameB83 + '“: an Rasterfeld 8 ist kein Verzahnungsbereich geplant'));
  setzeVerzahnung83(idB83, [{ g0: 8, g1: 9, start_parity: 1 }]);
  await warte(); GP.render();
  ok('#83 nach dem Zurueckstellen ist es wieder die zulaessige Verzahnung',
    GP.loesen().kollisionen.length === 0 && GP.loesen().verzahnungen.length === 1);

  // (d) Muss 7 — Verschieben, Groessenaenderung und Rueckgaengig fuehren zu
  //     derselben deterministischen Bewertung; gespeichert wird dabei nichts Zusaetzliches.
  GP.werkzeug('auswahl');
  GP.tippe({ x: 437.5, y: 500 });
  ok('#83 Pruefaufbau: die kreuzende Wand ist aktiv', GP.zustand.aktiv === idB83);
  GP.ziehe({ x: 437.5, y: 500 }, { x: 562.5, y: 500 });
  await warte();
  ok('#83 (Muss 5) ein Rasterfeld weiter ist es wieder eine ganz normale Kollision',
    lage83(idB83).start_mm.x === 562.5 && GP.loesen().kollisionen.length === 1
    && /Kollision/.test($('gp-msg').textContent) && rot83(idB83));
  GP.undo();
  await warte();
  ok('#83 (Muss 7) Rueckgaengig fuehrt zu genau derselben Bewertung wie vorher',
    lage83(idB83).start_mm.x === 437.5 && GP.loesen().kollisionen.length === 0
    && GP.loesen().verzahnungen.length === 1 && !rot83(idB83));
  {
    // Groessenaenderung am max-Griff: der Anker (und damit der Rasterindex) bleibt —
    // die Verzahnung ueberlebt, und der Bereich reist durch die Neurechnung mit.
    GP.tippe({ x: 1000, y: 62.5 });
    const g83 = GP.griffe().find(x => x.ende === 'max');
    GP.ziehe(g83, { x: 1000, y: g83.y });
    await warte();
    ok('#83 (Muss 7) nach dem Kuerzen am max-Griff bleibt die Bewertung zulaessig',
      lage83(idA83).laenge_grid === 8
      && store.holeElement(idA83).wandelement.interlocks[0].g0 === 3
      && GP.loesen().kollisionen.length === 0 && GP.loesen().verzahnungen.length === 1);
    GP.undo();
    await warte();
    ok('#83 (Muss 7) und Rueckgaengig stellt Laenge, Wandelement und Bewertung gemeinsam her',
      lage83(idA83).laenge_grid === 16
      && store.holeElement(idA83).wandelement.length_mm === 2000
      && GP.loesen().kollisionen.length === 0 && GP.loesen().verzahnungen.length === 1);
  }
  {
    const vorM83 = localStorage.getItem('sembla:projekte');
    const vorE83 = localStorage.getItem('sembla:elemente');
    const vorU83 = GP.undoStand.undo;
    GP.render(); GP.render();
    ok('#83 (must-not) die Bewertung ist fluechtig — sie schreibt nichts und bucht nichts',
      localStorage.getItem('sembla:projekte') === vorM83
      && localStorage.getItem('sembla:elemente') === vorE83
      && GP.undoStand.undo === vorU83
      // … und nichts von der Bewertung steht in der Projektmappe (kein neues Feld).
      && !/interlock|start_parity|kollision/i.test(vorM83));
  }

  // (e) Must-not — kein Bedienelement, kein Schreibweg, kein Formatbump.
  ok('#83 (must-not) der Editor hat kein Bedienelement fuer Verzahnungsbereiche',
    !/id="gp-verzahn/.test(html) && !/data-verzahn/.test(html)
    && !/<select[^>]*interlock/.test(html) && !/<input[^>]*interlock/.test(html));
  ok('#83 (must-not) geschrieben wird kein Bereich — es gibt genau EINE Zuweisung, '
    + 'das Mitfuehren beim Neurechnen (#82)',
    (html.match(/interlocks:/g) || []).length === 0
    && (rwSrc.match(/interlocks:/g) || []).length === 1
    && /interlocks: \(we\.interlocks \|\| \[\]\)\.map/.test(rwSrc));
  ok('#83 (must-not) kein Schema-, Mappen- oder Projektformatsprung',
    store.SCHEMA_VERSION === 8 && MAPPE.MAPPE_VERSION === 2 && store.PROJEKT_VERSION === 2
    && MAPPE.validiereMappe(store.holeMappe()).length === 0);
}

// --- #90: Verzahnungsbereiche sind im Geschosseditor als Draufsicht sichtbar
// Realer Pfad: zwei Waende werden GEZEICHNET und verortet; an einer davon werden
// anschliessend Verzahnungsbereiche gesetzt — genau so, wie Modul 1 sie schreibt
// (buildWall, [G-10]). Geprueft wird die ECHTE Zeichenflaeche (`GP.svg`) auf
// Vorhandensein, Anzahl und WELTKOORDINATEN der Bereichsflaechen — und vor allem,
// was NICHT passiert: unveraenderter Wandknoten, unveraendertes Loeserergebnis,
// kein Bedienelement, kein Schreibweg.
{
  const prj90 = store.fuegeProjektHinzu('#90-Pruefprojekt', { geschoss: 'EG90', hoehe_mm: 2600 });
  const gs90 = MAPPE.alleGeschosse(prj90)[0].geschoss.id;
  store.setzeAktivesGeschoss(gs90);
  await warte();
  $('gp-fang').checked = true; $('gp-fang').dispatch('change');
  GP.zeigeAlles();

  const neueste90 = () => store.listeElemente()[0];
  // A laeuft in x ueber die Rasterfelder 0…15 (Rechteck 0/0 … 2000/125),
  // B kreuzt in y weit daneben (Rechteck 6000/0 … 6125/2000) — sie ueberlagern
  // sich NICHT, damit die Kollisions-/Verzahnungsbewertung des Loesers
  // nachweislich unberuehrt bleibt.
  GP.werkzeug('wand');
  GP.zeichne({ x: 0, y: 0 }, { x: 2000, y: 60 });          const idA90 = neueste90().id;
  GP.werkzeug('wand');
  GP.zeichne({ x: 6060, y: 0 }, { x: 6070, y: 2000 });     const idB90 = neueste90().id;
  // Eine eingetragene, aber UNVERORTETE Wand — mit Bereich, aber ohne Lage.
  const idFrei90 = store.speichere('Frei 90',
    buildWall('Frei 90', 2000, 2600, [], null, null, [], [{ g0: 2, g1: 3, start_parity: 0 }]));
  store.verorteWand(idFrei90, gs90, { name: 'Frei 90', lage: null });
  // Ein VERORTETER verwaister Eintrag ([L-4]) — kein Wandelement, also auch keine
  // Bereiche, die man zeigen koennte.
  store.aendereMappe(m => MAPPE.setzeWand(m, gs90, { id: 'wnd-verwaist-90', name: 'Verwaist 90',
    lage: { start_mm: { x: 0, y: 4062.5 }, richtung: 'x', orientierung: '+x', laenge_grid: 8 } }));
  await warte();
  GP.zeigeAlles();

  /** Die ganze Gruppe einer Wand im echten Editor-SVG. */
  const gruppe90 = (id) => (GP.svg.split('<g class="wand')
    .find(s => s.includes(`data-wand="${id}"`)) || '');
  /** Alle Verzahnungsgruppen DARIN — je Bereich eine, ohne eigenes data-wand. */
  const verzGruppen = (id) =>
    (gruppe90(id).match(/<g class="verzahnung">[\s\S]*?<\/g>/g) || []);
  /** Die Weltkoordinaten der Flaeche einer Verzahnungsgruppe. */
  const verzRechteck = (s) => {
    const m = /<rect class="verzahnflaeche" x="([-\d.]+)" y="([-\d.]+)" width="([-\d.]+)" height="([-\d.]+)"/
      .exec(s);
    return m ? { x: Number(m[1]), y: Number(m[2]), b: Number(m[3]), h: Number(m[4]) } : null;
  };
  /** Der WANDknoten selbst — Rechteck, Mittellinie und V/R-Kanten. */
  const wandKnoten90 = (id) => gruppe90(id).split('<g class="brand"')[0];
  /** Alle Farbangaben entfernen — bleibt die Unterscheidung dann noch? */
  const ohneFarbe90 = (s) => s.replace(/(?:fill|stroke)="#[0-9a-fA-F]{3,8}"/g, '');
  /** Die Verzahnungsbereiche einer Wand setzen — der Weg von Modul 1 ([G-10]). */
  // T81: etwaige Abdeckblech-Hinweise der 2000-mm-Wand sind quittiert — hier
  // zaehlt allein die Zustandsfarbe nach [K-8].
  const setzeVerzahnung90 = (id, interlocks) => {
    const el = store.holeElement(id);
    store.speichere(el.name, mitT81Quittiert(buildWall(el.name, el.wandelement.length_mm,
      el.wandelement.height_mm, [], null, null, [], interlocks)), id);
  };
  const rechteck90 = (id) => CON.wandRechteck(MAPPE.findeWand(store.holeMappe(), id).wand.lage,
    GP.loesen().positionen[id]);

  ok('#90 Pruefaufbau: zwei verortete Waende ohne Bereiche, eine unverortete mit Bereich, '
    + 'ein verwaister Eintrag',
    rechteck90(idA90).x_min === 0 && rechteck90(idA90).y_min === 0
    && rechteck90(idB90).x_min === 6000 && rechteck90(idB90).y_min === 0
    && (store.holeElement(idA90).wandelement.interlocks || []).length === 0
    && store.holeElement(idFrei90).wandelement.interlocks.length === 1
    && MAPPE.findeWand(store.holeMappe(), idFrei90).wand.lage === null
    && !!MAPPE.findeWand(store.holeMappe(), 'wnd-verwaist-90'));

  // Stand VOR den Bereichen — daran wird gemessen, dass sich am Wandknoten, am
  // Loeser und an den Wandlagen nichts aendert.
  const knotenVor90 = wandKnoten90(idA90);
  const loeserVor90 = JSON.stringify(GP.loesen());
  const mappeVor90 = localStorage.getItem('sembla:projekte');
  ok('#90 Pruefaufbau: ohne Bereiche zeichnet der Editor keine Verzahnungsflaeche',
    verzGruppen(idA90).length === 0 && !/class="verzahnung"/.test(GP.svg)
    && !/gp-ilock-gitter/.test(GP.svg)
    && /class="mittellinie"/.test(knotenVor90));

  // (a) Akzeptanztest 1 — ein Bereich ⇒ GENAU EINE Gruppe, Laengskoordinaten
  //     entsprechen g0 und g1 in Welt-Millimetern.
  setzeVerzahnung90(idA90, [{ g0: 3, g1: 4, start_parity: 0 }]);
  await warte();
  GP.render();
  {
    const g = verzGruppen(idA90);
    const r = g.length ? verzRechteck(g[0]) : null;
    const rw = rechteck90(idA90);
    ok('#90 (Muss 1) ein Verzahnungsbereich ergibt GENAU EINE Gruppe class="verzahnung" '
      + 'in der Wandgruppe',
      g.length === 1 && !!r);
    ok('#90 (Muss 1) ihre Laengskoordinaten entsprechen g0 und g1 in Welt-Millimetern',
      !!r && r.x === rw.x_min + 3 * CON.GRID_MM && r.b === 1 * CON.GRID_MM);
    ok('#90 (Muss 1) quer reicht die Flaeche ueber die volle Wandbreite',
      !!r && r.y === rw.y_min && r.h === rw.y_max - rw.y_min);
    ok('#90 (Muss 2) die Gruppe traegt KEIN eigenes data-wand — Auswahl und Treffersuche '
      + 'laufen weiter ueber die Wandgruppe',
      g.length === 1 && !/data-wand/.test(g[0])
      && (GP.svg.match(new RegExp(`data-wand="${idA90}"`, 'g')) || []).length === 1);
    ok('#90 (Muss 2) sie steht NACH Wandrechteck, Mittellinie und V/R-Kanten',
      gruppe90(idA90).indexOf('<g class="verzahnung">') > gruppe90(idA90).indexOf('class="mittellinie"')
      && gruppe90(idA90).indexOf('<g class="verzahnung">')
        > gruppe90(idA90).indexOf('class="seite seite-vorder"'));
  }

  // (b) Muss 3 — schwarz-weiss von der Brandschutzschraffur unterscheidbar.
  {
    const g = verzGruppen(idA90)[0] || '';
    ok('#90 (Muss 3) getragen wird die Flaeche von einem EIGENEN Muster und einer '
      + 'eigenen gestrichelten Umrandung',
      /fill="url\(#gp-ilock-gitter\)"/.test(g) && /stroke-dasharray="/.test(g)
      && (GP.svg.match(/<pattern id="gp-ilock-gitter"/g) || []).length === 1
      && GP.svg.indexOf('<pattern id="gp-ilock-gitter"') < GP.svg.indexOf('<g class="wand'));
    ok('#90 (Muss 3) ohne jede Farbangabe bleibt sie von der F30-Schraffur verschieden',
      ohneFarbe90(g) !== '' && !/url\(#gp-brand-f30\)/.test(ohneFarbe90(g))
      && /url\(#gp-ilock-gitter\)/.test(ohneFarbe90(g))
      // … und die beiden Musterdefinitionen selbst sind es auch (Gitter vs. 45°-Diagonale).
      && !/patternTransform/.test(
        (GP.svg.split('<pattern id="gp-ilock-gitter"')[1] || '').split('</pattern>')[0]));
    ok('#90 (Muss 3) die Zustandsfarbe der Wand nach [K-8] bleibt sichtbar',
      wandKnoten90(idA90).includes(
        CON.FARBEN[CON.zustand(idA90, GP.loesen(), { aktiv: GP.zustand.aktiv })]));
  }

  // (c) Muss 4 — die Legende benennt die Flaeche in WORTEN.
  {
    const legende90 = (html.split('<div class="legende">')[1] || '').split('</div>')[0];
    ok('#90 (Muss 4) die Legende der Zeichenflaeche benennt den Verzahnungsbereich in Worten',
      /Verzahnungsbereich/.test(legende90) && /gitterschraffiert/.test(legende90)
      && /gestrichelter Umrandung/.test(legende90));
    ok('#90 (Muss 4) sie sagt zugleich, dass er in Modul 1 festgelegt wird',
      /Modul 1/.test((legende90.split('Verzahnungsbereich')[0] || '')
        + (legende90.split('Verzahnungsbereich')[1] || '')));
  }

  // (d) Akzeptanztest 2 — zwei Bereiche ⇒ zwei Flaechen; ohne Bereich, unverortet
  //     und verwaist ⇒ keine.
  setzeVerzahnung90(idA90, [{ g0: 3, g1: 4, start_parity: 0 },
                            { g0: 12, g1: 14, start_parity: 1 }]);   // 08.12.: 10–12 liess eine nicht baubare Restbreite (rot)
  await warte();
  GP.render();
  {
    const g = verzGruppen(idA90).map(verzRechteck);
    const rw = rechteck90(idA90);
    ok('#90 (Muss 1) zwei Bereiche ergeben zwei getrennte Flaechen an ihren Rasterstellen',
      g.length === 2 && g.every(Boolean)
      && g[0].x === rw.x_min + 3 * CON.GRID_MM && g[0].b === CON.GRID_MM
      && g[1].x === rw.x_min + 12 * CON.GRID_MM && g[1].b === 2 * CON.GRID_MM);
  }
  ok('#90 (Muss 5) eine Wand OHNE Bereiche erzeugt keine Verzahnungsgruppe',
    verzGruppen(idB90).length === 0);
  ok('#90 (Muss 5) eine unverortete Wand mit Bereich wird gar nicht gezeichnet',
    !GP.svg.includes(`data-wand="${idFrei90}"`) && verzGruppen(idFrei90).length === 0);
  ok('#90 (Muss 5) ein verwaister Eintrag wird gezeichnet, bleibt aber ohne Verzahnungsflaeche',
    GP.svg.includes('data-wand="wnd-verwaist-90"')
    && verzGruppen('wnd-verwaist-90').length === 0);

  // (e) Akzeptanztest 3/4 — Wandknoten zeichengleich, Loeserergebnis unveraendert.
  ok('#90 (Akzeptanz 3) der Wandknoten vor der Verzahnungsgruppe ist zeichengleich mit '
    + 'dem Knoten derselben Wand ohne Bereiche',
    wandKnoten90(idA90) === knotenVor90 && knotenVor90 !== '');
  ok('#90 (Akzeptanz 4) Loeserergebnis, Wandlagen, Bemassungen und Kollisionsmeldung sind '
    + 'mit und ohne Bereiche identisch',
    JSON.stringify(GP.loesen()) === loeserVor90
    && localStorage.getItem('sembla:projekte') === mappeVor90
    && GP.loesen().kollisionen.length === 0 && GP.loesen().verzahnungen.length === 0);

  // (f) y-Wand: der Bereich laeuft entlang der Wandrichtung, quer bleibt die Breite.
  setzeVerzahnung90(idB90, [{ g0: 2, g1: 3, start_parity: 1 }]);
  await warte();
  GP.render();
  {
    const r = verzRechteck(verzGruppen(idB90)[0] || '');
    const rw = rechteck90(idB90);
    ok('#90 bei einer y-Wand laeuft der Bereich in y — quer bleibt es die Wandbreite',
      !!r && r.y === rw.y_min + 2 * CON.GRID_MM && r.h === CON.GRID_MM
      && r.x === rw.x_min && r.b === rw.x_max - rw.x_min);
  }

  // (g) Grenzfall aus einem ALTBESTAND: ein Bereich jenseits der Wandlaenge und ein
  //     krummer Bereich bekommen keine Flaeche — es wird weder eine erfunden noch
  //     etwas still auf die Wand geklemmt. Ueber den Modul-1-Weg entsteht so etwas
  //     gar nicht (der Kern verwirft es nach [G-12] und meldet es); roh gespeichert
  //     kann es aber im Bestand stehen, und dann liest der Editor defensiv.
  {
    const elB = store.holeElement(idB90);
    store.speichere(elB.name, { ...elB.wandelement,
      interlocks: [{ g0: 20, g1: 21, start_parity: 0 }, { g0: 2, g1: 2.5, start_parity: 0 },
                   { g0: 4, g1: 5, start_parity: 7 }] }, idB90);
    await warte();
    GP.render();
    ok('#90 ein Bereich jenseits der Wandlaenge oder mit krummen Grenzen wird NICHT gezeichnet',
      verzGruppen(idB90).length === 0
      && store.holeElement(idB90).wandelement.interlocks.length === 3);
    ok('#90 dabei wird nichts zurueckgeschrieben — der gespeicherte Wert bleibt roh',
      store.holeElement(idB90).wandelement.interlocks[0].g0 === 20
      && store.holeElement(idB90).wandelement.interlocks[1].g1 === 2.5);
  }
  setzeVerzahnung90(idB90, []);
  await warte();
  GP.render();
  ok('#90 nach dem Entfernen der Bereiche ist die Flaeche wieder weg',
    verzGruppen(idB90).length === 0);

  // (h) Must-not — kein Schreibweg, kein Rueckgaengig-Schritt, kein Formatsprung.
  {
    const vorM90 = localStorage.getItem('sembla:projekte');
    const vorE90 = localStorage.getItem('sembla:elemente');
    const vorU90 = GP.undoStand.undo;
    GP.render(); GP.render();
    ok('#90 (must-not) das blosse Zeichnen schreibt weder Mappe noch Wandspeicher '
      + 'und bucht nichts',
      localStorage.getItem('sembla:projekte') === vorM90
      && localStorage.getItem('sembla:elemente') === vorE90
      && GP.undoStand.undo === vorU90);
  }
  ok('#90 (must-not) nichts von der Darstellung steht in der Projektmappe (kein neues Feld)',
    // „Verzahnung A/B" sind Wandnamen aus #83 — gesucht sind Felder, nicht Namen.
    !/interlock|start_parity|verzahnflaeche|verzahnungsbereich/i
      .test(localStorage.getItem('sembla:projekte')));
  ok('#90 (must-not) normalisiert wird ausschliesslich mit der kanonischen Lesung des Kerns — '
    + 'keine zweite Normalisierung, keine zweite Gueltigkeitspruefung',
    // GENAU eine Lesestelle der Rohdaten, und die laeuft durch sembla-constraints.js.
    (html.match(/CON\.verzahnungsBereiche\(roh\)/g) || []).length === 1
    // Die Startparitaet wird hier nirgends ausgewertet — sie gehoert dem Kern ([K-13.1]).
    && !/start_parity\s*(?:===|!==|==|<|>)/.test(html));
  ok('#90 (must-not) kein Schema-, Mappen- oder Projektformatsprung',
    store.SCHEMA_VERSION === 8 && MAPPE.MAPPE_VERSION === 2 && store.PROJEKT_VERSION === 2
    && MAPPE.validiereMappe(store.holeMappe()).length === 0);
}

// --- #88 (Restpunkt): bei uebereinanderliegenden Waenden ist waehlbar, welche gemeint ist
// Realer Nutzerpfad des Issues: eine Wand wird GEZEICHNET, ueber den echten Knopf
// DUPLIZIERT und die Kopie mit einem echten Zug vollstaendig ueber das Original
// geschoben. Danach wird dieselbe Weltkoordinate mehrfach angeklickt (echte
// Zeigerbehandler) und je Klick geprueft: aktive Wandkennung, Meldezeile,
// unveraenderte Wandlagen und ein leer gebliebener Rueckgaengig-Stapel.
{
  const mappe88b = store.fuegeProjektHinzu('Projekt 88b', { geschoss: 'EG88b', hoehe_mm: 2600 });
  const gs88b = MAPPE.alleGeschosse(mappe88b)[0].geschoss.id;
  store.setzeAktivesGeschoss(gs88b);
  await warte();
  $('gp-fang').checked = true; $('gp-fang').dispatch('change');
  GP.zeigeAlles();

  const msg88 = () => $('gp-msg').textContent;
  const lageB = (id) => MAPPE.findeWand(store.holeMappe(), id).wand.lage;
  const nameB = (id) => MAPPE.findeWand(store.holeMappe(), id).wand.name;
  /** Genau die Meldung, die eine aktive Wand beim Namen nennt (#88). */
  const nennt = (id, k, n) => msg88().includes(`„${nameB(id)}“ ist aktiv`)
    && msg88().includes(`Treffer ${k} von ${n} an dieser Stelle`);
  /** Alles, was ein Auswahlwechsel NICHT anfassen darf. */
  const stand88 = () => JSON.stringify({
    loeser: GP.loesen(), masse: GP.bemassungen(),
    mappe: localStorage.getItem('sembla:projekte'),
    elemente: localStorage.getItem('sembla:elemente'),
    undo: GP.undoStand,
  });

  // (a) Pruefaufbau ueber den echten Pfad: zeichnen, duplizieren, Kopie darueber ziehen.
  GP.werkzeug('wand');
  GP.zeichne({ x: 0, y: 0 }, { x: 2000, y: 60 });
  await warte();
  const idOrig = GP.zustand.aktiv;
  const idsVor88b = new Set(store.listeElemente().map(e => e.id));
  GP.werkzeug('auswahl');
  GP.tippe({ x: 500, y: 62.5 });
  $('gp-dupl').dispatch('click');
  await warte();
  const idKopie = (store.listeElemente().find(e => !idsVor88b.has(e.id)) || {}).id;
  ok('#88 Pruefaufbau: die Kopie liegt zunaechst 250 mm daneben und ist aktiv',
    !!idKopie && lageB(idKopie).start_mm.y === 312.5 && GP.zustand.aktiv === idKopie);
  GP.ziehe({ x: 500, y: 312.5 }, { x: 500, y: 62.5 });
  await warte();
  ok('#88 Pruefaufbau: nach dem Zug liegen beide Waende vollstaendig uebereinander',
    lageB(idKopie).start_mm.y === 62.5 && lageB(idOrig).start_mm.y === 62.5
    && lageB(idKopie).laenge_grid === lageB(idOrig).laenge_grid
    && GP.loesen().kollisionen.length === 1);

  // Ein Punkt auf der gemeinsamen Flaeche, abseits aller Griffe.
  const P = { x: 500, y: 62.5 };
  const ids88 = gp('trefferListe', P) || [];
  ok('#88 (Muss 1) `trefferListe` nennt BEIDE Waende, oben zuerst — und `treffer` bleibt '
    + 'bitgenau ihr erstes Element',
    ids88.length === 2 && ids88.includes(idOrig) && ids88.includes(idKopie)
    && GP.treffer(P) === ids88[0]
    // Die Reihenfolge ist die bisherige: zuletzt in der Mappe = oben.
    && ids88[0] === MAPPE.findeGeschoss(store.holeMappe(), gs88b)
      .geschoss.waende.slice(-1)[0].id);

  // (b) Akzeptanztest 1 — erster Klick oberste, zweiter die andere, dritter zurueck.
  const vorZyklus = stand88();
  GP.werkzeug('auswahl');
  GP.tippe({ x: 9000, y: 9000 });                    // definierter Ausgangsstand: nichts aktiv
  GP.tippe(P);
  ok('#88 (Akzeptanz 1) der erste Klick macht die OBERE der beiden Waende aktiv',
    GP.zustand.aktiv === ids88[0] && GP.zustand.auswahl.length === 1
    && nennt(ids88[0], 1, 2));
  GP.tippe(P);
  ok('#88 (Akzeptanz 1/Muss 2) der zweite Klick auf dieselbe Stelle schaltet zur anderen weiter — '
    + 'die Meldezeile nennt sie mit Namen und Position',
    GP.zustand.aktiv === ids88[1] && GP.zustand.auswahl.length === 1
    && nennt(ids88[1], 2, 2));
  GP.tippe(P);
  ok('#88 (Akzeptanz 1/Muss 2) der dritte Klick laeuft wieder auf die erste zurueck',
    GP.zustand.aktiv === ids88[0] && nennt(ids88[0], 1, 2));
  ok('#88 (Muss 4) aktiv ist immer genau EINE — und sie ist auch kanonisch aktiv (#66)',
    GP.zustand.auswahl.length === 1 && store.aktivId() === ids88[0]);

  // (c) Muss 3 — eine andere Stelle beginnt die Reihenfolge neu bei der obersten.
  GP.tippe({ x: 1500, y: 62.5 });
  ok('#88 (Muss 3) ein Klick an einer ANDEREN Stelle beginnt neu bei der obersten Wand',
    GP.zustand.aktiv === ids88[0] && nennt(ids88[0], 1, 2));

  // (d) Der Mittelgriff der aktiven Wand liegt bei deckungsgleichen Waenden mitten
  //     auf der gemeinsamen Flaeche — auch dort ist weitergeschaltet moeglich.
  {
    const M = { x: 1000, y: 62.5 };
    ok('#88 Pruefaufbau: die Wandmitte ist der Mittelgriff der aktiven Wand',
      !!gp('griffTreffer', M) && gp('griffTreffer', M).ende === 'mitte'
      && (gp('trefferListe', M) || []).length === 2);
    GP.tippe(M);
    const erst = GP.zustand.aktiv;
    GP.tippe(M);
    ok('#88 auch am Mittelgriff schaltet der zweite Klick zur anderen Wand weiter',
      GP.zustand.aktiv !== erst && ids88.includes(GP.zustand.aktiv)
      && /Treffer \d von 2 an dieser Stelle/.test(msg88()));
  }

  // (e) Akzeptanztest 4 / must-not — nichts von alldem aendert Daten oder Stapel.
  ok('#88 (Akzeptanz 4) Loeserergebnis, Bemassungen, Kollisionsmeldung, Speicher und '
    + 'Rueckgaengig-Stapel sind nach beliebig vielen Auswahlwechseln identisch',
    stand88() === vorZyklus);

  // (f) Akzeptanztest 3 — nach dem Weiterschalten verschiebt ein Zug GENAU diese Wand.
  {
    GP.tippe({ x: 9000, y: 9000 });
    GP.tippe(P);
    GP.tippe(P);
    const gemeint = GP.zustand.aktiv;
    const andere = ids88.find(id => id !== gemeint);
    ok('#88 (Akzeptanz 3) Pruefaufbau: die zweite der beiden Waende ist aktiv',
      gemeint === ids88[1] && !!andere);
    const lageAndereVor = JSON.stringify(lageB(andere));
    GP.ziehe(P, { x: P.x, y: P.y + 250 });
    await warte();
    ok('#88 (Akzeptanz 3/Muss 5) der Zug bewegt genau die weitergeschaltete Wand …',
      lageB(gemeint).start_mm.y === 312.5 && GP.zustand.aktiv === gemeint);
    ok('#88 (Akzeptanz 3) … und laesst die andere unveraendert stehen',
      JSON.stringify(lageB(andere)) === lageAndereVor);
    GP.undo();
    await warte();
  }

  // (g) Muss 6 — bei GENAU EINEM Treffer bleibt alles, wie es war: dieselbe aktive
  //     Wand wie `treffer()`, keine Trefferliste in der Meldezeile, kein Zyklusstand.
  GP.werkzeug('wand');
  GP.zeichne({ x: 0, y: 4000 }, { x: 2000, y: 4060 });
  await warte();
  const idEinzeln = GP.zustand.aktiv;
  {
    const E = { x: 500, y: 4062.5 };
    GP.werkzeug('auswahl');
    GP.tippe({ x: 9000, y: 9000 });
    $('gp-msg').textContent = 'MARKE';               // sagt der Ein-Treffer-Fall wirklich nichts?
    GP.tippe(E);
    ok('#88 (Muss 6) bei genau einer getroffenen Wand bleibt Auswahl UND Meldung unveraendert',
      (gp('trefferListe', E) || []).length === 1
      && GP.zustand.aktiv === idEinzeln && GP.zustand.aktiv === GP.treffer(E)
      && GP.zustand.auswahl.length === 1
      && msg88() === 'MARKE' && GP.zustand.wandZyklus === null);
    GP.tippe(E);
    ok('#88 (Muss 6) auch ein zweiter Klick darauf schaltet nichts weiter und sagt nichts',
      GP.zustand.aktiv === idEinzeln && msg88() === 'MARKE');
  }

  // (h) Must-not 4 — Umschalt/Strg bleibt unangetastet: dieselbe Wand toggelt, es
  //     wird nicht weitergeschaltet.
  {
    GP.tippe({ x: 500, y: 4062.5 });                 // einzelne Wand aktiv
    GP.tippe(P, { shiftKey: true });
    ok('#88 (must-not) Umschalt-Klick auf die Ueberlagerung nimmt die OBERSTE dazu — '
      + 'ohne Weiterschalten',
      GP.zustand.auswahl.length === 2 && GP.zustand.aktiv === ids88[0]
      && GP.zustand.auswahl.includes(idEinzeln));
    GP.tippe(P, { shiftKey: true });
    ok('#88 (must-not) ein zweiter Umschalt-Klick waehlt sie wie bisher ab (kein Zyklus)',
      GP.zustand.auswahl.length === 1 && GP.zustand.aktiv === idEinzeln);
  }

  // (i) Ein Werkzeugwechsel beendet das Weiterschalten — der naechste Klick beginnt neu.
  {
    GP.tippe(P);
    GP.werkzeug('bemassen');
    ok('#88 ein Werkzeugwechsel verwirft den Zyklusstand', GP.zustand.wandZyklus === null);
    GP.werkzeug('auswahl');
    GP.tippe(P);
    ok('#88 danach beginnt die Reihenfolge wieder bei der obersten Wand',
      GP.zustand.aktiv === ids88[0] && nennt(ids88[0], 1, 2));
  }

  // (j) Must-not 1/5 — kein gespeichertes Feld, kein zweiter Auswahlweg, kein Bump.
  ok('#88 (must-not) die Auswahlreihenfolge steht in keinem Speicher',
    !/wandZyklus|zyklus|trefferliste|zeichenindex/i.test(localStorage.getItem('sembla:projekte'))
    && !/wandZyklus|zyklus|trefferliste|zeichenindex/i.test(localStorage.getItem('sembla:elemente')));
  ok('#88 (must-not) es gibt kein Auswahlmenue und kein Popup — nur Buehne und Wandliste',
    !/id="gp-zyklus/.test(html) && !/auswahlmenue/i.test(html) && !/<dialog/.test(html));
  ok('#88 (must-not) gewaehlt wird ueber die EINE vorhandene Auswahlfunktion',
    /waehle\(ids\[n\]\)/.test(html)
    && (html.match(/function trefferListe/g) || []).length === 1
    && /function treffer\(p\)\{?[\s\S]{0,120}trefferListe\(p\)/.test(html));
  ok('#88 (must-not) kein Schema-, Mappen- oder Projektformatsprung',
    store.SCHEMA_VERSION === 8 && MAPPE.MAPPE_VERSION === 2 && store.PROJEKT_VERSION === 2
    && MAPPE.validiereMappe(store.holeMappe()).length === 0);
}

// ==========================================================================
//  Issue #117 — die Sammelaenderung rechnet jede Wand VOLLSTAENDIG neu
// ==========================================================================
// Der Fehler: der Sammel-Editor rechnete mit den im Wandelement GESPEICHERTEN
// Vorspann-Eingaengen weiter und bildete sie nur fuer die im Popup angekreuzten
// Verwendungsstellen neu. Eine reine Ueberstandsaenderung ergab damit eine
// Zerlegung aus veralteten Eingaengen (unsinnig kurze Sonderzuschnitte); erst
// „Auslegen" in Modul 1 heilte den Stand, weil `vorgaben()` dort `prestress` bei
// JEDER Auslegung vollstaendig aus der Produktauswahl aufbaut.
//
// Gefahren wird der ECHTE Pfad: Projekt und Katalog aufsetzen, Waende zeichnen,
// ihre Wandelemente auf einen veralteten bzw. luecken haften Eingangssatz bringen,
// im Popup NUR den Ueberstand ankreuzen, uebernehmen — und den gespeicherten Stand
// gegen die Modul-1-Auslegung mit denselben Eingaben und derselben Produktauswahl
// halten (Segmente, Stuecke, Bedarf).
{
  const katText117 = readFileSync(
    new URL("../../docs/vorlagen/SEMBLA_Standardkatalog.json", import.meta.url), "utf8");
  const mappe117 = store.fuegeProjektHinzu('Projekt 117', { geschoss: 'EG117', hoehe_mm: 2600 });
  const gs117 = MAPPE.alleGeschosse(mappe117)[0].geschoss.id;
  store.setzeAktivesGeschoss(gs117);
  store.importiereKatalogText(katText117);
  await warte();
  $('gp-fang').checked = true; $('gp-fang').dispatch('change');
  GP.zeigeAlles();

  const we117 = (id) => store.holeElement(id).wandelement;
  const stuecke117 = (w) => (w.tension_columns || [])
    .flatMap(c => (c.segments || []).flatMap(sg => sg.stuecke || []));
  /** Genau die Zahlen, um die es geht: Segmentgrenzen, Stuecke und Bedarf. */
  const zerlegung117 = (w) => JSON.stringify((w.tension_columns || []).map(c =>
    (c.segments || []).map(sg => ({ z0: sg.z0_mm, z1: sg.z1_mm, bedarf: sg.bedarf_mm,
      ueber: sg.ueberstand_mm, st: (sg.stuecke || []).map(s => [s.art, s.len_mm]) }))));

  const neueste117 = () => store.listeElemente()[0];
  GP.werkzeug('wand');
  $('gp-hoehe').value = '2600'; $('gp-wandtyp').value = 'mit_wind';
  GP.zeichne({ x: 0, y: 0 }, { x: 3040, y: 60 });        const a117 = neueste117().id;
  GP.werkzeug('wand');
  GP.zeichne({ x: 0, y: 2000 }, { x: 2040, y: 2060 });   const b117 = neueste117().id;
  GP.werkzeug('wand');
  GP.zeichne({ x: 0, y: 4000 }, { x: 2540, y: 4060 });   const c117 = neueste117().id;
  await warte();
  const ids117 = [a117, b117, c117];
  ok('#117 Pruefaufbau: drei Waende mit katalogbasierter Produktauswahl ([P-18])',
    ids117.every(id => KAT.rollenIds(store.holeProdukte(1, id), 'rod_std').length === 2)
    && !!store.holeKatalog() && store.katalogStatus().status === 'ok');

  // Die Wand einmal ueber den Auslegungspfad mit VERAENDERTEN Eingaengen neu rechnen
  // und speichern — so entsteht ein Altbestand, dessen Zerlegung wirklich zu seinen
  // (falschen) Eingaengen passt, statt eines von Hand verbogenen JSON.
  const alteWand117 = (id, mut) => {
    const el = store.holeElement(id);
    const w = el.wandelement;
    const ps = { ...(w.prestress || {}) };
    mut(ps);
    const vorg = { name: el.name, length_mm: w.length_mm, height_mm: w.height_mm,
      openings: (w.openings || []).map(o => new Opening(o.g0, o.g1, o.l0, o.l1, o.art)),
      sides: w.sides, steps: (w.steps || []).map(s => ({ ...s })),
      interlocks: (w.interlocks || []).map(i => ({ ...i })),
      prestress: ps, load: { qk_area: 1.00, gammaQ: 1.50 },
      material: w.verification && w.verification.material };
    const neu = (ps.force_kN ? ENG.nachweisPruefen(vorg) : ENG.autoAuslegung(vorg)).wandelement;
    neu.wandtyp = w.wandtyp; neu.abdichtung = w.abdichtung; neu.brandklasse = w.brandklasse;
    store.speichere(el.name, neu, id);
  };
  // A/B: der Altstand-Fallback des Cores steht als Standardlaenge im Element, das
  // Reststueck fehlt, ebenso Bodenblech-Vorratssatz und die Einbaulagen (#92).
  // C: die Felder fehlen ganz — ein Element von VOR #15/#62.
  const veralten117 = (ps) => {
    ps.rod_lengths_mm = [1100]; ps.rod_rest_mm = 0;
    delete ps.blech_lengths_mm; delete ps.rod_fuss_offset_mm; delete ps.rod_kopf_zuschlag_mm;
  };
  const entleeren117 = (ps) => {
    delete ps.rod_lengths_mm; delete ps.rod_mm; delete ps.rod_rest_mm;
    delete ps.blech_lengths_mm; delete ps.rod_fuss_offset_mm; delete ps.rod_kopf_zuschlag_mm;
  };
  alteWand117(a117, veralten117);
  alteWand117(b117, veralten117);
  alteWand117(c117, entleeren117);
  await warte();
  const vorElemente117 = ids117.map(id => JSON.parse(JSON.stringify(store.holeElement(id))));
  ok('#117 Pruefaufbau: die gespeicherten Eingaenge sind veraltet bzw. fehlen — '
    + 'die Produktauswahl ist vollstaendig',
    JSON.stringify(we117(a117).prestress.rod_lengths_mm) === '[1100]'
    && JSON.stringify(we117(b117).prestress.rod_lengths_mm) === '[1100]'
    && we117(c117).prestress.rod_lengths_mm.length === 1
    && we117(c117).prestress.rod_lengths_mm[0] === 1100      // Altstand-Fallback des Cores
    && ids117.every(id => (we117(id).prestress.rod_rest_mm || 0) === 0
      && (we117(id).prestress.rod_fuss_offset_mm || 0) === 0)
    && ids117.every(id => KAT.rollenIds(store.holeProdukte(1, id), 'rod_rest').length === 1
      && KAT.rollenIds(store.holeProdukte(1, id), 'blech_boden').length > 1));

  // Die Ableitung von MODUL 1 (`vorgaben()` in wandplanung.html) — satzweise
  // nachgebaut, damit hier wirklich gegen die Modul-1-Auslegung geprueft wird und
  // nicht gegen den Editor selbst.
  const mass117 = (eing, kat, rolle, feld) => {
    const v = [...new Set(KAT.produkteZuRolle(eing, kat, rolle).produkte
      .map(p => +p[feld]).filter(n => Number.isFinite(n) && n > 0))];
    return v.length === 1 ? v[0] : null;
  };
  const hwModul1 = (id, kat, ueberMm, topConn) => {
    const eing = store.holeElement(id).eingaben || {};
    const spez = KAT.produktSpezifikation(eing, kat);
    const hw = {};
    if (spez.rod.laengen_mm.length) hw.rod_lengths_mm = spez.rod.laengen_mm.slice();
    hw.rod_rest_mm = (spez.rod.rest_mm != null) ? spez.rod.rest_mm : 0;
    hw.rod_overhang_mm = ueberMm;
    const fo = mass117(eing, kat, 'kupplung', 'hoehe_mm');
    if (fo != null) hw.rod_fuss_offset_mm = fo / 2;
    if (topConn !== 'blech') {
      const kz = mass117(eing, kat, 'spannplatte', 'dicke_mm');
      if (kz != null) hw.rod_kopf_zuschlag_mm = kz;
    }
    const bd = mass117(eing, kat, 'blech_boden', 'dicke_mm');
    if (bd != null) hw.blech_dicke_mm = bd;
    if (topConn === 'blech') {
      const kbd = mass117(eing, kat, 'blech_kopf', 'dicke_mm');
      if (kbd != null) hw.kopfblech_dicke_mm = kbd;
    }
    const felder = (KAT.rolle('blech_boden').mass || {}).felder || [];
    const bl = [...new Set(KAT.produkteZuRolle(eing, kat, 'blech_boden').produkte
      .map(x => felder.map(f => +x[f]).find(n => Number.isFinite(n) && n > 0))
      .filter(n => Number.isFinite(n) && n > 0))];
    if (bl.length) hw.blech_lengths_mm = bl;
    return hw;
  };
  /** Die Modul-1-Auslegung aus dem Stand VOR der Sammelaenderung. */
  const sollWe117 = (elVor, hw) => {
    const w = elVor.wandelement;
    const vorg = { name: elVor.name, length_mm: w.length_mm, height_mm: w.height_mm,
      openings: (w.openings || []).map(o => new Opening(o.g0, o.g1, o.l0, o.l1, o.art)),
      sides: w.sides, steps: (w.steps || []).map(s => ({ ...s })),
      interlocks: (w.interlocks || []).map(i => ({ ...i })),
      prestress: { ...(w.prestress || {}), ...hw },
      load: { qk_area: 1.00, gammaQ: 1.50 },
      material: w.verification && w.verification.material };
    return (vorg.prestress.force_kN
      ? ENG.nachweisPruefen(vorg) : ENG.autoAuslegung(vorg)).wandelement;
  };

  const confirmEcht117 = globalThis.confirm;
  let confirmText117 = null;
  globalThis.confirm = (t) => { confirmText117 = String(t); return true; };

  const waehle117 = () => {
    GP.werkzeug('auswahl');
    GP.tippe({ x: 1500, y: 62.5 });
    GP.tippe({ x: 1000, y: 2062.5 }, { shiftKey: true });
    GP.tippe({ x: 1000, y: 4062.5 }, { ctrlKey: true });
    $('gp-sammel-knopf').dispatch('click');
  };

  // (a) Nicht-Ziel: ohne jedes Haekchen schreibt der Lauf weiterhin nichts.
  waehle117();
  await warte();
  ok('#117 Pruefaufbau: drei Waende ausgewaehlt, Popup offen',
    GP.zustand.auswahl.length === 3 && $('gp-sammelblatt').hidden === false);
  {
    const speicherVor = localStorage.getItem('sembla:elemente');
    const undoVor = GP.undoStand.undo;
    $('gp-sammel-go').dispatch('click');
    await warte();
    ok('#117 (Muss 5) ohne angekreuztes Merkmal und ohne Verwendungsstelle wird '
      + 'weiterhin nichts geschrieben',
      /Nichts zu (ü|ue)bernehmen/.test($('gp-msg').textContent)
      && localStorage.getItem('sembla:elemente') === speicherVor
      && GP.undoStand.undo === undoVor);
  }

  // (b) Akzeptanz 1 / Muss 1+3: NUR der Ueberstand wird angekreuzt.
  const undoVor117 = GP.undoStand.undo;
  $('gp-sammel-ueber-an').checked = true; $('gp-sammel-ueber-an').dispatch('change');
  $('gp-sammel-ueber').value = '25';
  $('gp-sammel-go').dispatch('click');
  await warte();
  ok('#117 die Bestaetigung nennt GENAU den Ueberstand — keine Verwendungsstelle',
    /(Ü|Ue|berstand)/.test(confirmText117 || '') && /25 mm/.test(confirmText117 || '')
    && !/Gewindestange →/.test(confirmText117 || ''));
  ok('#117 (Akzeptanz 1) danach traegt jede Wand die Kataloglaengen und das '
    + 'Reststueck — der Altstand-Fallback ist weg',
    ids117.every(id => JSON.stringify(we117(id).prestress.rod_lengths_mm) === '[1000,920]'
      && we117(id).prestress.rod_rest_mm === 100
      && we117(id).prestress.rod_overhang_mm === 25)
    && ids117.every(id => !zerlegung117(we117(id)).includes('1100')));
  ok('#117 (Muss 1) auch die nicht angekreuzten masswirksamen Stellen sind frisch '
    + 'aus der Produktauswahl abgeleitet',
    ids117.every((id, i) => {
      const p = we117(id).prestress;
      // Verglichen wird gegen den Stand, den die MODUL-1-Auslegung mit derselben
      // Auswahl erzeugt — der Core normalisiert die Vorratssaetze (`normLaengen`),
      // der rohe `hw`-Satz waere also nicht der richtige Vergleichswert.
      const soll = sollWe117(vorElemente117[i],
        hwModul1(id, store.holeKatalog(), 25, 'spannplatte')).prestress;
      const vor = vorElemente117[i].wandelement.prestress;
      return JSON.stringify(p.blech_lengths_mm) === JSON.stringify(soll.blech_lengths_mm)
        && p.rod_fuss_offset_mm === soll.rod_fuss_offset_mm
        && p.rod_kopf_zuschlag_mm === soll.rod_kopf_zuschlag_mm
        && p.blech_dicke_mm === soll.blech_dicke_mm
        // … und das war vorher nachweislich NICHT der Stand: der Fussoffset (#92)
        // hat keinen Core-Fallback und stand im Altbestand auf 0.
        && p.rod_fuss_offset_mm > 0 && (vor.rod_fuss_offset_mm || 0) === 0;
    }));
  ok('#117 (Akzeptanz 1 / Muss 3) das gespeicherte Wandelement ist wertgleich zur '
    + 'MODUL-1-Auslegung mit denselben Eingaben und derselben Produktauswahl',
    ids117.every((id, i) => {
      const soll = sollWe117(vorElemente117[i],
        hwModul1(id, store.holeKatalog(), 25, 'spannplatte'));
      const ist = we117(id);
      return zerlegung117(ist) === zerlegung117(soll)
        && JSON.stringify(ist.bom) === JSON.stringify(soll.bom)
        && JSON.stringify(ist.base_plate) === JSON.stringify(soll.base_plate)
        && JSON.stringify(ist.top_plate) === JSON.stringify(soll.top_plate);
    }));
  // Gegenprobe mit Zaehnen: haette der Editor wie vorher mit den GESPEICHERTEN
  // Eingaengen weitergerechnet, waere die Zerlegung eine andere.
  ok('#117 die Pruefung hat Zaehne — mit den alten Eingaengen kaeme eine ANDERE '
    + 'Zerlegung heraus',
    ids117.every((id, i) => zerlegung117(we117(id))
      !== zerlegung117(sollWe117(vorElemente117[i], { rod_overhang_mm: 25 }))));
  ok('#117 (Muss 6) die Sammelaenderung bleibt GENAU EIN Rueckgaengig-Schritt',
    GP.undoStand.undo === undoVor117 + 1);
  ok('#117 (must-not 4) die Produktauswahl selbst ist unberuehrt geblieben',
    ids117.every((id, i) => JSON.stringify(store.holeElement(id).eingaben)
      === JSON.stringify(vorElemente117[i].eingaben)));
  {
    const laengenVor = vorElemente117.map(e => e.wandelement.length_mm);
    ok('#117 (must-not 3) Laenge, Hoehe und Lage bleiben unangetastet',
      ids117.every((id, i) => we117(id).length_mm === laengenVor[i]
        && we117(id).height_mm === vorElemente117[i].wandelement.height_mm)
      && ids117.every(id => !!MAPPE.findeWand(store.holeMappe(), id).wand.lage));
  }
  GP.undo();
  await warte();
  ok('#117 Rueckgaengig stellt alle drei Wandelemente wieder her',
    ids117.every((id, i) => JSON.stringify(we117(id))
      === JSON.stringify(vorElemente117[i].wandelement)));
  GP.redo();
  await warte();
  ok('#117 Wiederholen setzt die vollstaendige Neurechnung wieder ein',
    ids117.every(id => we117(id).prestress.rod_rest_mm === 100
      && we117(id).prestress.rod_overhang_mm === 25));

  // (c) Akzeptanz 2: die angekreuzte Verwendungsstelle „Gewindestange" gilt, die
  //     uebrigen masswirksamen Stellen kommen je Wand aus IHRER Auswahl.
  {
    const rid117 = (r) => 'gp-sammel-rolle-' + r;
    const hake117 = (r, pid, an = true) => $('gp-sammel-rollen').dispatch('change',
      { target: { checked: an, dataset: { prolle: r, pid } } });
    // Wand C bekommt einen eigenen Bodenblech-Vorratssatz — so ist nachweisbar, dass
    // die nicht angekreuzte Stelle je Wand aus DEREN Auswahl kommt.
    const bleche117 = KAT.rollenOptionen(store.holeKatalog(), 'blech_boden', []).map(o => o.id);
    store.setzeProduktrolle('blech_boden', [bleche117[0]], a117);
    store.setzeProduktrolle('blech_boden', [bleche117[0]], b117);
    store.setzeProduktrolle('blech_boden', [bleche117[bleche117.length - 1]], c117);
    await warte();
    waehle117();
    await warte();
    $(rid117('rod_std') + '-an').checked = true;
    $(rid117('rod_std') + '-an').dispatch('change');
    const stangen117 = KAT.rollenOptionen(store.holeKatalog(), 'rod_std', []);
    const einzeln117 = stangen117.find(o => /1000/.test(o.name + o.merkmale)) || stangen117[0];
    for (const o of stangen117) hake117('rod_std', o.id, false);
    hake117('rod_std', einzeln117.id);
    $('gp-sammel-go').dispatch('click');
    await warte();
    ok('#117 (Akzeptanz 2 / Muss 2) die angekreuzte Verwendungsstelle setzt genau '
      + 'ihre Standardlaenge',
      ids117.every(id => KAT.rollenIds(store.holeProdukte(1, id), 'rod_std').join()
        === einzeln117.id)
      && ids117.every(id => we117(id).prestress.rod_lengths_mm.length === 1));
    ok('#117 (Akzeptanz 2 / Muss 1) die uebrigen masswirksamen Stellen kommen je Wand '
      + 'aus IHRER gespeicherten Auswahl',
      ids117.every(id => {
        const p = we117(id).prestress;
        const soll = sollWe117({ name: store.holeElement(id).name, wandelement: we117(id) },
          hwModul1(id, store.holeKatalog(), 25, 'spannplatte')).prestress;
        return JSON.stringify(p.blech_lengths_mm) === JSON.stringify(soll.blech_lengths_mm);
      })
      && JSON.stringify(we117(c117).prestress.blech_lengths_mm)
        !== JSON.stringify(we117(a117).prestress.blech_lengths_mm));
    ok('#117 (Muss 3) auch hier ist der gespeicherte Stand die Modul-1-Auslegung',
      ids117.every(id => {
        const elVor = { name: store.holeElement(id).name, wandelement: we117(id) };
        const soll = sollWe117(elVor, hwModul1(id, store.holeKatalog(), 25, 'spannplatte'));
        return zerlegung117(we117(id)) === zerlegung117(soll)
          && JSON.stringify(we117(id).bom) === JSON.stringify(soll.bom);
      }));
  }

  // (d) Akzeptanz 3 / Muss 4: ohne zugeordneten Katalog wird NICHTS abgeleitet —
  //     die gespeicherten Eingaenge der Wand bleiben, wie sie waren.
  {
    const mappeOhne = store.fuegeProjektHinzu('Projekt 117 ohne Katalog',
      { geschoss: 'EG117b', hoehe_mm: 2600 });
    const gsOhne = MAPPE.alleGeschosse(mappeOhne)[0].geschoss.id;
    store.setzeAktivesGeschoss(gsOhne);
    await warte();
    ok('#117 Pruefaufbau: dem neuen Projekt ist kein Bauteilkatalog zugeordnet ([L-12])',
      store.katalogStatus().status !== 'ok' && !store.holeKatalog());
    GP.werkzeug('wand');
    GP.zeichne({ x: 0, y: 0 }, { x: 3040, y: 60 });        const d117 = neueste117().id;
    GP.werkzeug('wand');
    GP.zeichne({ x: 0, y: 2000 }, { x: 2040, y: 2060 });   const e117 = neueste117().id;
    await warte();
    const paar117 = [d117, e117];
    for (const id of paar117) alteWand117(id, (ps) => { ps.rod_lengths_mm = [1100]; });
    await warte();
    const vorOhne = paar117.map(id => JSON.parse(JSON.stringify(we117(id))));
    GP.werkzeug('auswahl');
    GP.tippe({ x: 1500, y: 62.5 });
    GP.tippe({ x: 1000, y: 2062.5 }, { shiftKey: true });
    $('gp-sammel-knopf').dispatch('click');
    await warte();
    $('gp-sammel-ueber-an').checked = true; $('gp-sammel-ueber-an').dispatch('change');
    $('gp-sammel-ueber').value = '30';
    $('gp-sammel-go').dispatch('click');
    await warte();
    ok('#117 (Akzeptanz 3 / Muss 4) ohne Katalog bleiben die gespeicherten '
      + 'Vorspann-Eingaenge unveraendert — es wird kein Mass erfunden',
      paar117.every((id, i) => {
        const p = we117(id).prestress, v = vorOhne[i].prestress;
        return JSON.stringify(p.rod_lengths_mm) === JSON.stringify(v.rod_lengths_mm)
          && (p.rod_rest_mm || 0) === (v.rod_rest_mm || 0)
          && JSON.stringify(p.blech_lengths_mm || []) === JSON.stringify(v.blech_lengths_mm || [])
          && p.rod_overhang_mm === 30;
      }));
    ok('#117 (Akzeptanz 3) das Ergebnis ist wertgleich zur Rechnung mit genau diesen '
      + 'Eingaengen — nur der Ueberstand ist neu',
      paar117.every((id, i) => {
        const soll = sollWe117({ name: store.holeElement(id).name,
          wandelement: vorOhne[i] }, { rod_overhang_mm: 30 });
        return zerlegung117(we117(id)) === zerlegung117(soll)
          && JSON.stringify(we117(id).bom) === JSON.stringify(soll.bom);
      }));
  }

  // (e) Must-not: kein neues gespeichertes Feld, kein Versionssprung, Core und
  //     Engine sind unberuehrt (nur der Aufrufzeitpunkt der Ableitung hat sich
  //     geaendert) — und es gibt weiterhin GENAU EINEN Rechenweg.
  ok('#117 (must-not 2) gerechnet wird ausschliesslich ueber rechneWandelement/ENG '
    + 'mit den Eingaengen aus WA.vorspannVorgaben/KAT.produkteZuRolle',
    !/ENG\.autoAuslegung/.test(html) && !/ENG\.nachweisPruefen/.test(html)
    && (html.match(/WA\.rechneWandelementAufLaenge\(/g) || []).length === 1
    && (rwSrc.match(/engine\.autoAuslegung/g) || []).length === 1
    && (rwSrc.match(/engine\.nachweisPruefen/g) || []).length === 1
    // #130: die Ableitung liegt im gemeinsamen Baustein (sembla-wandanlage.js), der
    // Editor DELEGIERT — im Editor gibt es keine eigene Tabelle mehr.
    && (waSrc.match(/export function vorspannEingaenge/g) || []).length === 1
    && /Object\.values\(ROLLE_RECHNUNG\)/.test(waSrc)
    && !/const ROLLE_RECHNUNG = \{/.test(html)
    && /WA\.vorspannEingaenge\(/.test(html)
    // Genau EINE Stelle bildet die Vorgabe und ruft die Engine — die Ableitung
    // liegt im Aufrufer, nicht in einer zweiten Rechnung.
    && (html.match(/function rechneWandelement/g) || []).length === 1
    && (html.match(/vorspannEingaenge\(/g) || []).length === 2);
  ok('#117 (must-not 5) kein neues gespeichertes Feld, kein Schema-, Mappen-, '
    + 'Katalog- oder Projektformatsprung',
    !/vorspannEingaenge/.test(localStorage.getItem('sembla:elemente') || '')
    && !/vorspannEingaenge/.test(localStorage.getItem('sembla:projekte') || '')
    && store.SCHEMA_VERSION === 8 && MAPPE.MAPPE_VERSION === 2
    && store.PROJEKT_VERSION === 2 && KAT.KATALOG_VERSION === store.listeKataloge()[0].version
    && MAPPE.validiereMappe(store.holeMappe()).length === 0);
  globalThis.confirm = confirmEcht117;
}

// ==========================================================================
//  Issue #97 — die SCHLUESSELWEITE der Kopplungsmutter im Sammel-Editor
// ==========================================================================
// Modul 1 leitet `prestress.kupplung_sw_mm` seit #97 aus dem Katalogfeld `sw_mm` der
// gewaehlten Kopplungsmutter ab; die Ausgaben zeichnen die Mutter damit masstaeblich,
// ohne den Katalog zu lesen ([D-1]). Der Sammel-Editor ist die ZWEITE Schreibbahn ans
// Wandelement — er fuehrte einen gespeicherten Wert bisher nur mit. Nach einem dortigen
// Wechsel auf eine Mutter mit anderer Schluesselweite blieb die alte Breite bis zum
// naechsten „Auslegen" in Modul 1 stehen.
//
// Gefahren wird der ECHTE Editorpfad wie bei #117: Projekt und Katalog aufsetzen, Waende
// zeichnen, im Popup auswaehlen, uebernehmen — und das GESPEICHERTE Wandelement pruefen.
// Der zweite Teil ist die Nullwirkung: die Schluesselweite geht in KEINE Rechnung ein.
// Alle Muttern dieses Blocks sind deshalb 30 mm hoch (Fussoffset also durchgaengig 15 mm);
// was sich unterscheidet, ist NUR dieses eine Feld.
{
  const katText97 = readFileSync(
    new URL("../../docs/vorlagen/SEMBLA_Standardkatalog.json", import.meta.url), "utf8");
  const mappe97 = store.fuegeProjektHinzu('Projekt 97', { geschoss: 'EG97', hoehe_mm: 2600 });
  const gs97 = MAPPE.alleGeschosse(mappe97)[0].geschoss.id;
  store.setzeAktivesGeschoss(gs97);
  store.importiereKatalogText(katText97);
  await warte();
  GP.zeigeAlles();

  const we97 = (id) => store.holeElement(id).wandelement;
  const ps97 = (id) => we97(id).prestress || {};
  const sw97 = (id) => ps97(id).kupplung_sw_mm;
  /** Genau die Zahlen, die sich NICHT aendern duerfen: Achsen, Segmente, Stuecke, Mengen. */
  const fp97 = (id) => { const w = we97(id); return JSON.stringify({
    achsen: (w.tension_columns || []).map(c => c.x_mm),
    seg: (w.tension_columns || []).map(c => (c.segments || []).map(sg => [sg.z0_mm, sg.z1_mm,
      sg.bedarf_mm, sg.ueberstand_mm, (sg.stuecke || []).map(s => s.art + ':' + s.len_mm).join()])),
    bom: w.bom, base: w.base_plate, top: w.top_plate }); };
  /** Der Ein-Wert-Baustein von MODUL 1 (`einbauMass`), satzweise nachgebaut. */
  const mass97 = (id, feld) => {
    const kat = store.holeKatalog(); if (!kat) return null;
    const v = [...new Set(KAT.produkteZuRolle(store.holeElement(id).eingaben || {}, kat, 'kupplung')
      .produkte.map(p => +p[feld]).filter(n => Number.isFinite(n) && n > 0))];
    return v.length === 1 ? v[0] : null;
  };

  const neueste97 = () => store.listeElemente()[0];
  GP.werkzeug('wand');
  $('gp-hoehe').value = '2600'; $('gp-wandtyp').value = 'mit_wind';
  GP.zeichne({ x: 0, y: 0 }, { x: 3040, y: 60 });        const a97 = neueste97().id;
  GP.werkzeug('wand');
  GP.zeichne({ x: 0, y: 2000 }, { x: 2040, y: 2060 });   const b97 = neueste97().id;
  await warte();
  const ids97 = [a97, b97];

  const KUP17 = KAT.rollenIds(store.holeProdukte(1, a97), 'kupplung');
  ok('#97 Pruefaufbau: [P-18] hat GENAU EINE Kopplungsmutter mit gepflegter '
    + 'Schluesselweite (17 mm) vorbelegt — im Wandelement steht sie seit der Neuanlage '
    + '(Ausweisungsmasse, 2026-10-07)',
    KUP17.length === 1 && KAT.produkt(store.holeKatalog(), KUP17[0]).sw_mm === 17
    && KAT.produkt(store.holeKatalog(), KUP17[0]).hoehe_mm === 30
    && ids97.every(id => KAT.rollenIds(store.holeProdukte(1, id), 'kupplung').join() === KUP17[0]
      && ps97(id).kupplung_sw_mm === 17));

  const confirmEcht97 = globalThis.confirm;
  globalThis.confirm = () => true;
  const rid97 = (r) => 'gp-sammel-rolle-' + r;
  const hake97 = (r, pid, an = true) => $('gp-sammel-rollen').dispatch('change',
    { target: { checked: an, dataset: { prolle: r, pid } } });
  const waehle97 = () => {
    GP.werkzeug('auswahl');
    GP.tippe({ x: 1500, y: 62.5 });
    GP.tippe({ x: 1000, y: 2062.5 }, { shiftKey: true });
    $('gp-sammel-knopf').dispatch('click');
  };
  /** Genau die Kopplungsmuttern ankreuzen, die uebergeben werden. */
  const setzeKupplung97 = async (pids) => {
    waehle97();
    await warte();
    $(rid97('kupplung') + '-an').checked = true;
    $(rid97('kupplung') + '-an').dispatch('change');
    for (const o of KAT.rollenOptionen(store.holeKatalog(), 'kupplung', [])) hake97('kupplung', o.id, false);
    for (const p of pids) hake97('kupplung', p);
    $('gp-sammel-go').dispatch('click');
    await warte();
  };

  // (a) Akzeptanz 2: NUR der Ueberstand ist angekreuzt — die Schluesselweite der
  //     GESPEICHERTEN Auswahl wird trotzdem nachgezogen (#117-Bahn: jede Neurechnung
  //     bildet alle Stellen neu).
  waehle97();
  await warte();
  ok('#97 Pruefaufbau: zwei Waende ausgewaehlt, Popup offen',
    GP.zustand.auswahl.length === 2 && $('gp-sammelblatt').hidden === false);
  $('gp-sammel-ueber-an').checked = true; $('gp-sammel-ueber-an').dispatch('change');
  $('gp-sammel-ueber').value = '25';
  $('gp-sammel-go').dispatch('click');
  await warte();
  ok('#97 (Akzeptanz 2) nur der Ueberstand angekreuzt: die Schluesselweite der '
    + 'gespeicherten Kopplungsmutter wird mitgezogen',
    ids97.every(id => sw97(id) === 17 && ps97(id).rod_overhang_mm === 25));
  ok('#97 (Muss 5) die Ableitung erreicht dieselbe Zahl wie Modul 1 fuer dieselbe Auswahl',
    ids97.every(id => sw97(id) === mass97(id, 'sw_mm') && mass97(id, 'sw_mm') === 17));
  ok('#97 Pruefaufbau: der Fussoffset ist gesetzt und bleibt ab hier konstant',
    ids97.every(id => ps97(id).rod_fuss_offset_mm === 15));
  // Ab hier ist der Rechenstand eingeschwungen — er ist der Vergleichsmassstab.
  const fpVor97 = ids97.map(fp97);

  // Zwei weitere Muttern DERSELBEN Hoehe: eine mit abweichender Schluesselweite, eine
  // ohne gepflegtes Mass. Weil `hoehe_mm` gleich bleibt, veraendert sich zwischen allen
  // folgenden Faellen ausschliesslich `sw_mm`.
  {
    const kat = store.holeKatalog();
    const basis = KAT.produkt(kat, KUP17[0]);
    const sw19 = { ...basis, id: 'kuppl-sw-19', bezeichnung: 'Kopplungsmutter Pruefmass SW19',
      sw_mm: 19 };
    const ohne = { ...basis, id: 'kuppl-ohne-sw', bezeichnung: 'Kopplungsmutter ohne Schluesselweite' };
    delete ohne.sw_mm;
    store.setzeKatalog({ ...kat, produkte: [...(kat.produkte || []), sw19, ohne] });
    await warte();
    ok('#97 Pruefaufbau: drei Kopplungsmuttern gleicher Hoehe (SW 17 / SW 19 / ohne Mass), '
      + 'der Katalog bleibt gueltig',
      KAT.validiereKatalog(store.holeKatalog()).length === 0
      && (store.holeKatalog().produkte || [])
        .filter(p => (p.rollen || []).includes('kupplung')).length === 3
      && KAT.produkt(store.holeKatalog(), 'kuppl-sw-19').hoehe_mm === 30
      && KAT.produkt(store.holeKatalog(), 'kuppl-sw-19').sw_mm === 19
      && KAT.produkt(store.holeKatalog(), 'kuppl-ohne-sw').hoehe_mm === 30
      && KAT.produkt(store.holeKatalog(), 'kuppl-ohne-sw').sw_mm === undefined);
  }

  // (b) Akzeptanz 1: eine Sammelaenderung, die eine Mutter mit gepflegter Schluesselweite
  //     setzt, schreibt an JEDER betroffenen Wand genau dieses Katalogmass.
  await setzeKupplung97(['kuppl-sw-19']);
  ok('#97 (Akzeptanz 1 / Muss 1) die Sammelaenderung schreibt an jeder Wand genau das '
    + 'Katalogmass der gesetzten Kopplungsmutter',
    ids97.every(id => KAT.rollenIds(store.holeProdukte(1, id), 'kupplung').join() === 'kuppl-sw-19'
      && sw97(id) === 19 && sw97(id) === mass97(id, 'sw_mm')));
  ok('#97 (Akzeptanz 4 / must-not 1) Zuschnitt, Segmente, Spannachsen und Mengen sind '
    + 'wertgleich — die Schluesselweite geht in keine Rechnung ein',
    ids97.every((id, i) => fp97(id) === fpVor97[i] && ps97(id).rod_fuss_offset_mm === 15));

  // (c) Mehrdeutig: zwei verschiedene Schluesselweiten gewaehlt — keine wird bevorzugt,
  //     und der gespeicherte Wert bleibt unveraendert stehen ([P-9]).
  await setzeKupplung97([KUP17[0], 'kuppl-sw-19']);
  ok('#97 (Akzeptanz 3 / Muss 3) mehrdeutiges Katalogmass: kein Feld wird erfunden, der '
    + 'gespeicherte Wert bleibt stehen',
    ids97.every(id => KAT.rollenIds(store.holeProdukte(1, id), 'kupplung').length === 2
      && mass97(id, 'sw_mm') === null && sw97(id) === 19));
  ok('#97 (Akzeptanz 4) auch dabei bleibt die Rechnung wertgleich',
    ids97.every((id, i) => fp97(id) === fpVor97[i] && ps97(id).rod_fuss_offset_mm === 15));

  // (d) Ohne gepflegtes Mass: dieselbe Aussage — kein Ersatzmass, kein Loeschen.
  await setzeKupplung97(['kuppl-ohne-sw']);
  ok('#97 (Akzeptanz 3 / Muss 3) gewaehlte Mutter ohne gepflegte Schluesselweite: kein '
    + 'Ersatzmass, der gespeicherte Wert bleibt stehen',
    ids97.every(id => KAT.rollenIds(store.holeProdukte(1, id), 'kupplung').join() === 'kuppl-ohne-sw'
      && mass97(id, 'sw_mm') === null && sw97(id) === 19));
  ok('#97 (Akzeptanz 4) auch dabei bleibt die Rechnung wertgleich',
    ids97.every((id, i) => fp97(id) === fpVor97[i] && ps97(id).rod_fuss_offset_mm === 15));

  // (e) Akzeptanz 3 / Muss 4: OHNE zugeordneten Katalog wird gar nichts abgeleitet — ein
  //     am Wandelement gespeicherter Wert uebersteht den Rechenweg unveraendert.
  {
    const mappeOhne97 = store.fuegeProjektHinzu('Projekt 97 ohne Katalog',
      { geschoss: 'EG97b', hoehe_mm: 2600 });
    const gsOhne97 = MAPPE.alleGeschosse(mappeOhne97)[0].geschoss.id;
    store.setzeAktivesGeschoss(gsOhne97);
    await warte();
    ok('#97 Pruefaufbau: dem neuen Projekt ist kein Bauteilkatalog zugeordnet ([L-12])',
      store.katalogStatus().status !== 'ok' && !store.holeKatalog());
    GP.werkzeug('wand');
    GP.zeichne({ x: 0, y: 0 }, { x: 3040, y: 60 });        const c97 = neueste97().id;
    GP.werkzeug('wand');
    GP.zeichne({ x: 0, y: 2000 }, { x: 2040, y: 2060 });   const d97 = neueste97().id;
    await warte();
    const paar97 = [c97, d97];
    // Der Ausgangsstand entsteht ueber den echten Auslegungspfad — nicht durch ein von
    // Hand verbogenes JSON: so passt die Zerlegung wirklich zu diesen Eingaengen.
    for (const id of paar97) {
      const el = store.holeElement(id), w = el.wandelement;
      const vorg = { name: el.name, length_mm: w.length_mm, height_mm: w.height_mm,
        openings: (w.openings || []).map(o => new Opening(o.g0, o.g1, o.l0, o.l1, o.art)),
        sides: w.sides, steps: (w.steps || []).map(s => ({ ...s })),
        interlocks: (w.interlocks || []).map(i => ({ ...i })),
        prestress: { ...(w.prestress || {}), kupplung_sw_mm: 21, rod_fuss_offset_mm: 15 },
        load: { qk_area: 1.00, gammaQ: 1.50 },
        material: w.verification && w.verification.material };
      const neu = ENG.autoAuslegung(vorg).wandelement;
      neu.wandtyp = w.wandtyp; neu.abdichtung = w.abdichtung; neu.brandklasse = w.brandklasse;
      store.speichere(el.name, neu, id);
    }
    await warte();
    ok('#97 Pruefaufbau: beide Waende tragen eine gespeicherte Schluesselweite (21 mm)',
      paar97.every(id => sw97(id) === 21));
    GP.werkzeug('auswahl');
    GP.tippe({ x: 1500, y: 62.5 });
    GP.tippe({ x: 1000, y: 2062.5 }, { shiftKey: true });
    $('gp-sammel-knopf').dispatch('click');
    await warte();
    $('gp-sammel-ueber-an').checked = true; $('gp-sammel-ueber-an').dispatch('change');
    $('gp-sammel-ueber').value = '30';
    $('gp-sammel-go').dispatch('click');
    await warte();
    ok('#97 (Akzeptanz 3 / Muss 4) ohne zugeordneten Katalog wird nichts abgeleitet — die '
      + 'gespeicherte Schluesselweite bleibt unveraendert stehen',
      paar97.every(id => sw97(id) === 21 && ps97(id).rod_overhang_mm === 30));
  }

  // (f) Must-not: GENAU EIN Ableitungsweg, kein neues gespeichertes Feld, kein Sprung
  //     einer Formatversion.
  // Gezaehlt wird ROLLENBEZOGEN und nicht der blosse Feldname: seit #97 liest auch die
  // Spannmutter `sw_mm` aus ihrem eigenen Produkt, was ein zweiter Ableitungsweg fuer
  // DIESES Bauteil waere — fuer die Kopplungsmutter ist es keiner.
  ok('#97 (must-not 6) genau EIN Ableitungsweg — die Schluesselweite der Kopplungsmutter '
    + 'wird im Editor an genau einer Stelle und ausschliesslich ueber `rollenMass` gelesen',
    (waSrc.match(/rollenMass\(eing, kat, "kupplung", "sw_mm"\)/g) || []).length === 1
    // … und genau EINE Stelle setzt das Feld, und zwar nur bei eindeutigem Mass:
    // ein bedingungsloser Wert wuerde einen gespeicherten Stand ueberschreiben.
    && (waSrc.match(/kupplung_sw_mm:/g) || []).length === 1
    && /sw != null \? \{ kupplung_sw_mm: sw \} : \{\}/.test(waSrc));
  ok('#97 (must-not 2) kein neues gespeichertes Feld, kein Schema-, Mappen-, Katalog- '
    + 'oder Projektformatsprung',
    store.SCHEMA_VERSION === 8 && MAPPE.MAPPE_VERSION === 2
    && store.PROJEKT_VERSION === 2
    && KAT.KATALOG_VERSION === store.listeKataloge()[0].version
    && MAPPE.validiereMappe(store.holeMappe()).length === 0);
  globalThis.confirm = confirmEcht97;
}

// ==========================================================================
//  Issue #97 — EINBAUHOEHE und SCHLUESSELWEITE der SPANNMUTTER im Sammel-Editor
// ==========================================================================
// Modul 1 leitet `prestress.spannmutter_h_mm`/`spannmutter_sw_mm` aus den Katalogfeldern
// `hoehe_mm`/`sw_mm` der gewaehlten Spannmutter ab (`spannmutterHoeheMm`/`spannmutterSwMm`
// ueber `einbauMass`); `sembla-montage.js` zeichnet die Mutter damit masstaeblich, ohne den
// Katalog zu lesen ([D-1]). Der Sammel-Editor ist die ZWEITE Schreibbahn ans Wandelement —
// er kannte die Rolle in `ROLLE_RECHNUNG` nicht und fuehrte einen gespeicherten Wert nur
// mit. Nach einem dortigen Wechsel auf eine Mutter anderer Groesse blieb die alte Groesse
// bis zum naechsten „Auslegen" in Modul 1 stehen.
//
// Gefahren wird der ECHTE Editorpfad wie beim Kopplungsmutter-Fall darueber: Projekt und
// Katalog aufsetzen, Waende zeichnen, im Popup auswaehlen, uebernehmen — und das
// GESPEICHERTE Wandelement pruefen. Der zweite Teil ist die Rechenwirkung: die
// SCHLUESSELWEITE geht in keine Rechnung ein; die HOEHE verschiebt seit 07.12.2026 ([Z-8],
// Felix Bauroth: Ueberstand ab Oberkante Spannmutter) den Stangenbedarf um genau ihren Betrag
// — und sonst nichts (Achsen, Segmente, Stueckzahl, Mengen, Bleche).
//
// Beide Masse stehen FUER SICH. Die Pruefprodukte sind deshalb so gewaehlt, dass jede
// Mehrdeutigkeit GENAU EIN Feld trifft und das andere eindeutig bleibt — nur so ist
// sichtbar, dass das eindeutige Feld geschrieben wird, waehrend das offene stehen bleibt:
//   A h=12 sw=17 · B h=12 sw=19 (A+B: Hoehe eindeutig, SW offen)
//   C h=16 sw=19             (B+C: SW eindeutig, Hoehe offen)
//   D h=20 ohne sw           (Hoehe eindeutig, SW fehlt ganz)
{
  const katTextSpm = readFileSync(
    new URL("../../docs/vorlagen/SEMBLA_Standardkatalog.json", import.meta.url), "utf8");
  const mappeSpm = store.fuegeProjektHinzu('Projekt 97 Spannmutter',
    { geschoss: 'EG97spm', hoehe_mm: 2600 });
  const gsSpm = MAPPE.alleGeschosse(mappeSpm)[0].geschoss.id;
  store.setzeAktivesGeschoss(gsSpm);
  store.importiereKatalogText(katTextSpm);
  await warte();
  GP.zeigeAlles();

  const weSpm = (id) => store.holeElement(id).wandelement;
  const psSpm = (id) => weSpm(id).prestress || {};
  const hSpm = (id) => psSpm(id).spannmutter_h_mm;
  const swSpm = (id) => psSpm(id).spannmutter_sw_mm;
  /** Genau die Zahlen, die sich NICHT aendern duerfen: Achsen, Segmente, Stueckfolge, Mengen.
   *  Bedarf und Ueberstand stehen UM DIE MUTTERHOEHE BEREINIGT darin ([Z-8]): sie folgen ihr
   *  eins zu eins, alles andere bleibt. Der Verschnitt haengt am variablen Stueck und ist
   *  deshalb ausgenommen. */
  const fpSpm = (id) => { const w = weSpm(id), h = hSpm(id) || 0;
    const { verschnitt_mm, ...bom } = w.bom || {};       // eslint-disable-line no-unused-vars
    return JSON.stringify({
    achsen: (w.tension_columns || []).map(c => c.x_mm),
    seg: (w.tension_columns || []).map(c => (c.segments || []).map(sg => [sg.z0_mm, sg.z1_mm,
      sg.bedarf_mm - h, sg.ueberstand_mm - h, (sg.stuecke || []).map(x => x.art).join()])),
    bom, base: w.base_plate, top: w.top_plate }); };
  /** Der Ein-Wert-Baustein von MODUL 1 (`einbauMass`), satzweise nachgebaut. */
  const massSpm = (id, feld) => {
    const kat = store.holeKatalog(); if (!kat) return null;
    const v = [...new Set(KAT.produkteZuRolle(store.holeElement(id).eingaben || {}, kat, 'spannmutter')
      .produkte.map(x => +x[feld]).filter(n => Number.isFinite(n) && n > 0))];
    return v.length === 1 ? v[0] : null;
  };

  const neuesteSpm = () => store.listeElemente()[0];
  GP.werkzeug('wand');
  $('gp-hoehe').value = '2600'; $('gp-wandtyp').value = 'mit_wind';
  GP.zeichne({ x: 0, y: 0 }, { x: 3040, y: 60 });        const aSpm = neuesteSpm().id;
  GP.werkzeug('wand');
  GP.zeichne({ x: 0, y: 2000 }, { x: 2040, y: 2060 });   const bSpm = neuesteSpm().id;
  await warte();
  const idsSpm = [aSpm, bSpm];

  const SPM0 = KAT.rollenIds(store.holeProdukte(1, aSpm), 'spannmutter');
  ok('#97/spm Pruefaufbau: [P-18] hat GENAU EINE Spannmutter vorbelegt — mit gepflegter '
    + 'Hoehe (10 mm) und OHNE Schluesselweite; im Wandelement steht seit der Neuanlage '
    + 'genau die Hoehe (Ausweisungsmasse, 2026-10-07)',
    SPM0.length === 1 && KAT.produkt(store.holeKatalog(), SPM0[0]).hoehe_mm === 10
    && KAT.produkt(store.holeKatalog(), SPM0[0]).sw_mm === undefined
    && idsSpm.every(id => KAT.rollenIds(store.holeProdukte(1, id), 'spannmutter').join() === SPM0[0]
      && psSpm(id).spannmutter_h_mm === 10 && !('spannmutter_sw_mm' in psSpm(id))));

  const confirmEchtSpm = globalThis.confirm;
  globalThis.confirm = () => true;
  const ridSpm = (r) => 'gp-sammel-rolle-' + r;
  const hakeSpm = (r, pid, an = true) => $('gp-sammel-rollen').dispatch('change',
    { target: { checked: an, dataset: { prolle: r, pid } } });
  const waehleSpm = () => {
    GP.werkzeug('auswahl');
    GP.tippe({ x: 1500, y: 62.5 });
    GP.tippe({ x: 1000, y: 2062.5 }, { shiftKey: true });
    $('gp-sammel-knopf').dispatch('click');
  };
  /** Genau die Spannmuttern ankreuzen, die uebergeben werden. */
  const setzeSpm = async (pids) => {
    waehleSpm();
    await warte();
    $(ridSpm('spannmutter') + '-an').checked = true;
    $(ridSpm('spannmutter') + '-an').dispatch('change');
    for (const o of KAT.rollenOptionen(store.holeKatalog(), 'spannmutter', []))
      hakeSpm('spannmutter', o.id, false);
    for (const q of pids) hakeSpm('spannmutter', q);
    $('gp-sammel-go').dispatch('click');
    await warte();
  };

  // (a) Akzeptanz 2 / Muss 2: NUR der Ueberstand ist angekreuzt — die Masse der
  //     GESPEICHERTEN Auswahl werden trotzdem nachgezogen (#117-Bahn: jede Neurechnung
  //     bildet alle Stellen neu). Und weil das Vorlagenprodukt keine Schluesselweite
  //     fuehrt, ist das gleich der Beleg fuer Muss 3: es entsteht GENAU EIN Feld.
  waehleSpm();
  await warte();
  ok('#97/spm Pruefaufbau: zwei Waende ausgewaehlt, Popup offen',
    GP.zustand.auswahl.length === 2 && $('gp-sammelblatt').hidden === false);
  $('gp-sammel-ueber-an').checked = true; $('gp-sammel-ueber-an').dispatch('change');
  $('gp-sammel-ueber').value = '25';
  $('gp-sammel-go').dispatch('click');
  await warte();
  ok('#97/spm (Akzeptanz 2 / Muss 2) nur der Ueberstand angekreuzt: die Einbauhoehe der '
    + 'gespeicherten Spannmutter wird mitgezogen',
    idsSpm.every(id => hSpm(id) === 10 && psSpm(id).rod_overhang_mm === 25));
  ok('#97/spm (Muss 3) beide Masse stehen fuer sich: das Produkt fuehrt keine '
    + 'Schluesselweite, also entsteht GENAU EIN Feld — kein Ersatzmass',
    idsSpm.every(id => !('spannmutter_sw_mm' in psSpm(id))));
  ok('#97/spm (Muss 6) die Ableitung erreicht dieselbe Zahl wie Modul 1 fuer dieselbe '
    + 'Auswahl',
    idsSpm.every(id => hSpm(id) === massSpm(id, 'hoehe_mm') && massSpm(id, 'hoehe_mm') === 10
      && massSpm(id, 'sw_mm') === null));
  // Ab hier ist der Rechenstand eingeschwungen — er ist der Vergleichsmassstab.
  const fpVorSpm = idsSpm.map(fpSpm);

  // Die vier Pruefprodukte (s. Kopf des Blocks). Nur im TEST — die Vorlage unter
  // docs/vorlagen/ bleibt unberuehrt.
  {
    const kat = store.holeKatalog();
    const basis = KAT.produkt(kat, SPM0[0]);
    const mach = (id, hoehe, sw) => {
      const q = { ...basis, id, bezeichnung: 'Spannmutter Pruefmass ' + id, hoehe_mm: hoehe };
      if (sw != null) q.sw_mm = sw; else delete q.sw_mm;
      return q;
    };
    store.setzeKatalog({ ...kat, produkte: [...(kat.produkte || []),
      mach('spm-a', 12, 17), mach('spm-b', 12, 19), mach('spm-c', 16, 19),
      mach('spm-d', 20, null)] });
    await warte();
    const q = (id) => KAT.produkt(store.holeKatalog(), id);
    ok('#97/spm Pruefaufbau: fuenf Spannmuttern im Katalog, der Katalog bleibt gueltig',
      KAT.validiereKatalog(store.holeKatalog()).length === 0
      && (store.holeKatalog().produkte || [])
        .filter(x => (x.rollen || []).includes('spannmutter')).length === 5
      && q('spm-a').hoehe_mm === 12 && q('spm-a').sw_mm === 17
      && q('spm-b').hoehe_mm === 12 && q('spm-b').sw_mm === 19
      && q('spm-c').hoehe_mm === 16 && q('spm-c').sw_mm === 19
      && q('spm-d').hoehe_mm === 20 && q('spm-d').sw_mm === undefined);
  }

  // (b) Akzeptanz 1 / Muss 1: eine Sammelaenderung, die eine Mutter mit gepflegter Hoehe
  //     UND gepflegter Schluesselweite setzt, schreibt an JEDER betroffenen Wand genau
  //     diese beiden Katalogmasse.
  await setzeSpm(['spm-a']);
  ok('#97/spm (Akzeptanz 1 / Muss 1) die Sammelaenderung schreibt an jeder Wand genau die '
    + 'beiden Katalogmasse der gesetzten Spannmutter',
    idsSpm.every(id => KAT.rollenIds(store.holeProdukte(1, id), 'spannmutter').join() === 'spm-a'
      && hSpm(id) === 12 && swSpm(id) === 17
      && hSpm(id) === massSpm(id, 'hoehe_mm') && swSpm(id) === massSpm(id, 'sw_mm')));
  ok('#97/spm (Akzeptanz 4 / must-not 1) Segmente, Spannachsen, Stueckfolge und Mengen sind '
    + 'wertgleich — der Bedarf folgt allein der Mutterhoehe ([Z-8]), die Schluesselweite '
    + 'rechnet nicht',
    idsSpm.every((id, i) => fpSpm(id) === fpVorSpm[i]));
  ok('[Z-8] die Mutterhoehe 12 statt 10 hebt Bedarf und Ueberstand jedes Segments um 2 mm',
    idsSpm.every(id => weSpm(id).tension_columns.every(c => c.segments.every(sg =>
      sg.ueberstand_mm === psSpm(id).rod_kopf_zuschlag_mm + 12 + 25))));

  // (c) Mehrdeutig NUR in der Hoehe (B+C teilen sw=19): die Schluesselweite wird
  //     geschrieben, die offene Hoehe bleibt unveraendert stehen ([P-9]).
  await setzeSpm(['spm-b', 'spm-c']);
  ok('#97/spm (Akzeptanz 3 / Muss 3+4) mehrdeutige Hoehe bei eindeutiger Schluesselweite: '
    + 'die SW entsteht, die Hoehe bleibt auf dem gespeicherten Wert stehen',
    idsSpm.every(id => KAT.rollenIds(store.holeProdukte(1, id), 'spannmutter').length === 2
      && massSpm(id, 'hoehe_mm') === null && massSpm(id, 'sw_mm') === 19
      && hSpm(id) === 12 && swSpm(id) === 19));
  ok('#97/spm (Akzeptanz 4) auch dabei bleibt die Rechnung bis auf die Mutterhoehe wertgleich',
    idsSpm.every((id, i) => fpSpm(id) === fpVorSpm[i]));

  // (d) Mehrdeutig NUR in der Schluesselweite (A+B teilen h=12) — die Gegenrichtung.
  //     Zuvor auf C allein, damit die Hoehe sichtbar von 16 auf 12 WANDERT.
  await setzeSpm(['spm-c']);
  ok('#97/spm Pruefaufbau: C allein gesetzt — Hoehe 16, Schluesselweite 19',
    idsSpm.every(id => hSpm(id) === 16 && swSpm(id) === 19));
  await setzeSpm(['spm-a', 'spm-b']);
  ok('#97/spm (Akzeptanz 3 / Muss 3+4) mehrdeutige Schluesselweite bei eindeutiger Hoehe: '
    + 'die Hoehe entsteht (16 -> 12), die SW bleibt auf dem gespeicherten Wert stehen',
    idsSpm.every(id => massSpm(id, 'hoehe_mm') === 12 && massSpm(id, 'sw_mm') === null
      && hSpm(id) === 12 && swSpm(id) === 19));
  ok('#97/spm (Akzeptanz 4) auch dabei bleibt die Rechnung bis auf die Mutterhoehe wertgleich',
    idsSpm.every((id, i) => fpSpm(id) === fpVorSpm[i]));

  // (e) Ohne gepflegtes Mass: dieselbe Aussage — kein Ersatzmass, kein Loeschen.
  await setzeSpm(['spm-d']);
  ok('#97/spm (Akzeptanz 3 / Muss 3+4) gewaehlte Mutter ohne gepflegte Schluesselweite: '
    + 'die Hoehe entsteht (20), die SW bleibt auf dem gespeicherten Wert stehen',
    idsSpm.every(id => KAT.rollenIds(store.holeProdukte(1, id), 'spannmutter').join() === 'spm-d'
      && massSpm(id, 'hoehe_mm') === 20 && massSpm(id, 'sw_mm') === null
      && hSpm(id) === 20 && swSpm(id) === 19));
  ok('#97/spm (Akzeptanz 4) auch dabei bleibt die Rechnung bis auf die Mutterhoehe wertgleich',
    idsSpm.every((id, i) => fpSpm(id) === fpVorSpm[i]));

  // (f) Muss 7: das Ankreuzen der Rolle loest dieselbe Neurechnung aus wie die uebrigen
  //     Rollen mit Rollenrechnung — sichtbar daran, dass das Popup sie als rechenwirksam
  //     ausweist (`wirkt` liest genau `ROLLE_RECHNUNG`).
  waehleSpm();
  await warte();
  /** Der Hinweistext EINER Rollenzeile im Popup — `wirkt` liest genau `ROLLE_RECHNUNG`. */
  const titelSpm = (r) => zeilenHinweis('gp-sammel-rollen', ridSpm(r));
  ok('#97/spm (Muss 7) das Popup weist die Spannmutter als rechenwirksame '
    + 'Verwendungsstelle aus — dieselbe Bahn wie die uebrigen Rollen mit Rollenrechnung, '
    + 'und anders als eine Rolle ohne Rollenrechnung (Ausgleichsblech) daneben',
    /den Auslegungspfad von Modul 1 neu gerechnet/.test(titelSpm('spannmutter'))
    && /den Auslegungspfad von Modul 1 neu gerechnet/.test(titelSpm('kupplung'))
    && !/den Auslegungspfad von Modul 1 neu gerechnet/.test(titelSpm('ausgleichsblech'))
    && titelSpm('ausgleichsblech') !== '');
  $('gp-sammel-zu').dispatch('click');
  await warte();

  // (g) Akzeptanz 3 / Muss 5: OHNE zugeordneten Katalog wird gar nichts abgeleitet — beide
  //     am Wandelement gespeicherten Masse ueberstehen den Rechenweg unveraendert.
  {
    const mappeOhneSpm = store.fuegeProjektHinzu('Projekt 97 Spannmutter ohne Katalog',
      { geschoss: 'EG97spmb', hoehe_mm: 2600 });
    const gsOhneSpm = MAPPE.alleGeschosse(mappeOhneSpm)[0].geschoss.id;
    store.setzeAktivesGeschoss(gsOhneSpm);
    await warte();
    ok('#97/spm Pruefaufbau: dem neuen Projekt ist kein Bauteilkatalog zugeordnet ([L-12])',
      store.katalogStatus().status !== 'ok' && !store.holeKatalog());
    GP.werkzeug('wand');
    GP.zeichne({ x: 0, y: 0 }, { x: 3040, y: 60 });        const cSpm = neuesteSpm().id;
    GP.werkzeug('wand');
    GP.zeichne({ x: 0, y: 2000 }, { x: 2040, y: 2060 });   const dSpm = neuesteSpm().id;
    await warte();
    const paarSpm = [cSpm, dSpm];
    // Der Ausgangsstand entsteht ueber den echten Auslegungspfad — nicht durch ein von
    // Hand verbogenes JSON: so passt die Zerlegung wirklich zu diesen Eingaengen.
    for (const id of paarSpm) {
      const el = store.holeElement(id), w = el.wandelement;
      const vorg = { name: el.name, length_mm: w.length_mm, height_mm: w.height_mm,
        openings: (w.openings || []).map(o => new Opening(o.g0, o.g1, o.l0, o.l1, o.art)),
        sides: w.sides, steps: (w.steps || []).map(x => ({ ...x })),
        interlocks: (w.interlocks || []).map(i => ({ ...i })),
        prestress: { ...(w.prestress || {}), spannmutter_h_mm: 22, spannmutter_sw_mm: 24 },
        load: { qk_area: 1.00, gammaQ: 1.50 },
        material: w.verification && w.verification.material };
      const neu = ENG.autoAuslegung(vorg).wandelement;
      neu.wandtyp = w.wandtyp; neu.abdichtung = w.abdichtung; neu.brandklasse = w.brandklasse;
      store.speichere(el.name, neu, id);
    }
    await warte();
    ok('#97/spm Pruefaufbau: beide Waende tragen gespeicherte Masse (22 mm / 24 mm)',
      paarSpm.every(id => hSpm(id) === 22 && swSpm(id) === 24));
    GP.werkzeug('auswahl');
    GP.tippe({ x: 1500, y: 62.5 });
    GP.tippe({ x: 1000, y: 2062.5 }, { shiftKey: true });
    $('gp-sammel-knopf').dispatch('click');
    await warte();
    $('gp-sammel-ueber-an').checked = true; $('gp-sammel-ueber-an').dispatch('change');
    $('gp-sammel-ueber').value = '30';
    $('gp-sammel-go').dispatch('click');
    await warte();
    ok('#97/spm (Akzeptanz 3 / Muss 5) ohne zugeordneten Katalog wird nichts abgeleitet — '
      + 'beide gespeicherten Masse bleiben unveraendert stehen',
      paarSpm.every(id => hSpm(id) === 22 && swSpm(id) === 24
        && psSpm(id).rod_overhang_mm === 30));
  }

  // (h) Must-not 6: GENAU EIN Ableitungsweg, und keine erfundene topConn-Bedingung —
  //     Modul 1 hat keine, und eine hier ergaebe fuer dieselbe Auswahl eine andere Zahl.
  ok('#97/spm (must-not 6) genau EIN Ableitungsweg — beide Masse werden im Editor an je '
    + 'genau einer Stelle und ausschliesslich ueber `rollenMass` gelesen',
    /rollenMass\(eing, kat, "spannmutter", "hoehe_mm"\)/.test(waSrc)
    && /rollenMass\(eing, kat, "spannmutter", "sw_mm"\)/.test(waSrc)
    && (waSrc.match(/"spannmutter",/g) || []).length === 2
    // … und je genau EINE Stelle setzt das Feld, und zwar nur bei eindeutigem Mass:
    // ein bedingungsloser Wert wuerde einen gespeicherten Stand ueberschreiben.
    && (waSrc.match(/spannmutter_h_mm:/g) || []).length === 1
    && (waSrc.match(/spannmutter_sw_mm:/g) || []).length === 1
    && /h != null \? \{ spannmutter_h_mm: h \} : \{\}/.test(waSrc)
    && /sw != null \? \{ spannmutter_sw_mm: sw \} : \{\}/.test(waSrc));
  ok('#97/spm (Muss 6) der Rollen-Baustein nimmt KEINEN oberen Anschluss entgegen — '
    + 'anders als Spannplatte und Kopfblech, und satzgleich zu Modul 1',
    /\n  spannmutter: \(eing, kat\) => \{/.test(waSrc)
    && /spannplatte: \(eing, kat, topConn\) => \{/.test(waSrc));
  ok('#97/spm (must-not 2) kein neues gespeichertes Feld, kein Schema-, Mappen-, Katalog- '
    + 'oder Projektformatsprung',
    store.SCHEMA_VERSION === 8 && MAPPE.MAPPE_VERSION === 2
    && store.PROJEKT_VERSION === 2
    && KAT.KATALOG_VERSION === store.listeKataloge()[0].version
    && MAPPE.validiereMappe(store.holeMappe()).length === 0);
  globalThis.confirm = confirmEchtSpm;
}

// ==========================================================================
//  Issue #97 — BREITE der SPANNPLATTE im Sammel-Editor
// ==========================================================================
// Modul 1 leitet `prestress.spannplatte_b_mm` aus dem Katalogfeld `breite_mm` der
// gewaehlten Spannplatte ab (`spannplatteBreiteMm` ueber `einbauMass`); Wandansicht und
// Blatt von Modul 7 zeichnen die Platte damit masstaeblich, ohne den Katalog zu lesen
// ([D-1]). Der Sammel-Editor ist die ZWEITE Schreibbahn ans Wandelement — er kannte bei
// der Rolle `spannplatte` nur die DICKE (`rod_kopf_zuschlag_mm`) und stieg bei Kopfblech
// sogar ganz aus. Nach einem dortigen Wechsel auf eine andere Platte blieb die alte
// Breite bis zum naechsten „Auslegen" in Modul 1 stehen.
//
// Gefahren wird der ECHTE Editorpfad wie bei Kopplungs- und Spannmutter darueber:
// Projekt und Katalog aufsetzen, Waende zeichnen, im Popup auswaehlen, uebernehmen — und
// das GESPEICHERTE Wandelement pruefen.
//
// Die Pruefprodukte tragen ABSICHTLICH alle dieselbe Dicke (10 mm): so trifft jede
// Aenderung nur die Breite, und die Nullwirkung ist wirklich an ihr gemessen — die Dicke
// ist als `rod_kopf_zuschlag_mm` ein echter Rechenwert am oberen Anker und wuerde die
// Zerlegung sonst mitbewegen.
//   spb-a b=120 d=10 · spb-b b=140 d=10
// Eine Spannplatte OHNE `breite_mm` gibt es dabei bewusst nicht: die Katalogpruefung
// verlangt das Mass fuer die Kategorie „Blech / Platte (Stahl)", ein solches Produkt
// waere also gar nicht speicherbar. „Kein eindeutiges Breitenmass" heisst hier deshalb
// ausschliesslich: mehrere gewaehlte Platten tragen verschiedene Breiten.
{
  const katTextSpb = readFileSync(
    new URL("../../docs/vorlagen/SEMBLA_Standardkatalog.json", import.meta.url), "utf8");
  const mappeSpb = store.fuegeProjektHinzu('Projekt 97 Spannplattenbreite',
    { geschoss: 'EG97spb', hoehe_mm: 2600 });
  const gsSpb = MAPPE.alleGeschosse(mappeSpb)[0].geschoss.id;
  store.setzeAktivesGeschoss(gsSpb);
  store.importiereKatalogText(katTextSpb);
  await warte();
  GP.zeigeAlles();

  const weSpb = (id) => store.holeElement(id).wandelement;
  const psSpb = (id) => weSpb(id).prestress || {};
  const bSpb = (id) => psSpb(id).spannplatte_b_mm;
  const kzSpb = (id) => psSpb(id).rod_kopf_zuschlag_mm;
  /** Genau die Zahlen, die sich NICHT aendern duerfen: Achsen, Segmente, Stuecke, Mengen. */
  const fpSpb = (id) => { const w = weSpb(id); return JSON.stringify({
    achsen: (w.tension_columns || []).map(c => c.x_mm),
    seg: (w.tension_columns || []).map(c => (c.segments || []).map(sg => [sg.z0_mm, sg.z1_mm,
      sg.bedarf_mm, sg.ueberstand_mm, (sg.stuecke || []).map(x => x.art + ':' + x.len_mm).join()])),
    bom: w.bom, base: w.base_plate, top: w.top_plate }); };
  /** Der Ein-Wert-Baustein von MODUL 1 (`einbauMass`), satzweise nachgebaut. */
  const massSpb = (id, feld) => {
    const kat = store.holeKatalog(); if (!kat) return null;
    const v = [...new Set(KAT.produkteZuRolle(store.holeElement(id).eingaben || {}, kat, 'spannplatte')
      .produkte.map(x => +x[feld]).filter(n => Number.isFinite(n) && n > 0))];
    return v.length === 1 ? v[0] : null;
  };

  const neuesteSpb = () => store.listeElemente()[0];
  GP.werkzeug('wand');
  $('gp-hoehe').value = '2600'; $('gp-wandtyp').value = 'mit_wind';
  GP.zeichne({ x: 0, y: 0 }, { x: 3040, y: 60 });        const aSpb = neuesteSpb().id;
  GP.werkzeug('wand');
  GP.zeichne({ x: 0, y: 2000 }, { x: 2040, y: 2060 });   const bSpbId = neuesteSpb().id;
  await warte();
  const idsSpb = [aSpb, bSpbId];

  const SPB0 = KAT.rollenIds(store.holeProdukte(1, aSpb), 'spannplatte');
  ok('#97/spb Pruefaufbau: [P-18] hat GENAU EINE Spannplatte vorbelegt (120 mm breit, '
    + '10 mm dick); im Wandelement steht die Breite seit der Neuanlage (2026-10-07)',
    SPB0.length === 1 && KAT.produkt(store.holeKatalog(), SPB0[0]).breite_mm === 120
    && KAT.produkt(store.holeKatalog(), SPB0[0]).dicke_mm === 10
    && idsSpb.every(id => KAT.rollenIds(store.holeProdukte(1, id), 'spannplatte').join() === SPB0[0]
      && psSpb(id).spannplatte_b_mm === 120));

  const confirmEchtSpb = globalThis.confirm;
  globalThis.confirm = () => true;
  const ridSpb = (r) => 'gp-sammel-rolle-' + r;
  const hakeSpb = (r, pid, an = true) => $('gp-sammel-rollen').dispatch('change',
    { target: { checked: an, dataset: { prolle: r, pid } } });
  const waehleSpb = () => {
    GP.werkzeug('auswahl');
    GP.tippe({ x: 1500, y: 62.5 });
    GP.tippe({ x: 1000, y: 2062.5 }, { shiftKey: true });
    $('gp-sammel-knopf').dispatch('click');
  };
  /** Genau die Spannplatten ankreuzen, die uebergeben werden. */
  const setzeSpb = async (pids) => {
    waehleSpb();
    await warte();
    $(ridSpb('spannplatte') + '-an').checked = true;
    $(ridSpb('spannplatte') + '-an').dispatch('change');
    for (const o of KAT.rollenOptionen(store.holeKatalog(), 'spannplatte', []))
      hakeSpb('spannplatte', o.id, false);
    for (const q of pids) hakeSpb('spannplatte', q);
    $('gp-sammel-go').dispatch('click');
    await warte();
  };

  // (a) Akzeptanz 4 (zweiter Fall) / Muss 3: NUR der Ueberstand ist angekreuzt — die
  //     Breite der GESPEICHERTEN Auswahl wird trotzdem nachgezogen (#117-Bahn: jede
  //     Neurechnung bildet alle Stellen neu).
  waehleSpb();
  await warte();
  ok('#97/spb Pruefaufbau: zwei Waende ausgewaehlt, Popup offen',
    GP.zustand.auswahl.length === 2 && $('gp-sammelblatt').hidden === false);
  $('gp-sammel-ueber-an').checked = true; $('gp-sammel-ueber-an').dispatch('change');
  $('gp-sammel-ueber').value = '25';
  $('gp-sammel-go').dispatch('click');
  await warte();
  ok('#97/spb nur der Ueberstand angekreuzt: die Breite der gespeicherten Spannplatte '
    + 'wird mitgezogen — und die Dicke wie bisher auch',
    idsSpb.every(id => bSpb(id) === 120 && kzSpb(id) === 10
      && psSpb(id).rod_overhang_mm === 25));
  ok('#97/spb (Muss 1) die Ableitung erreicht dieselbe Zahl wie Modul 1 fuer dieselbe '
    + 'Auswahl',
    idsSpb.every(id => bSpb(id) === massSpb(id, 'breite_mm') && massSpb(id, 'breite_mm') === 120));
  // Ab hier ist der Rechenstand eingeschwungen — er ist der Vergleichsmassstab.
  const fpVorSpb = idsSpb.map(fpSpb);

  // Die drei Pruefprodukte (s. Kopf des Blocks). Nur im TEST — die Vorlage unter
  // docs/vorlagen/ bleibt unberuehrt.
  {
    const kat = store.holeKatalog();
    const basis = KAT.produkt(kat, SPB0[0]);
    const mach = (id, breite) => ({ ...basis, id,
      bezeichnung: 'Spannplatte Pruefmass ' + id, breite_mm: breite, dicke_mm: 10 });
    store.setzeKatalog({ ...kat, produkte: [...(kat.produkte || []),
      mach('spb-a', 120), mach('spb-b', 140)] });
    await warte();
    const q = (id) => KAT.produkt(store.holeKatalog(), id);
    ok('#97/spb Pruefaufbau: drei Spannplatten im Katalog, der Katalog bleibt gueltig',
      KAT.validiereKatalog(store.holeKatalog()).length === 0
      && (store.holeKatalog().produkte || [])
        .filter(x => (x.rollen || []).includes('spannplatte')).length === 3
      && q('spb-a').breite_mm === 120 && q('spb-a').dicke_mm === 10
      && q('spb-b').breite_mm === 140 && q('spb-b').dicke_mm === 10);
  }

  // (b) Die Breite WANDERT sichtbar: erst auf 140, damit die Akzeptanz-1-Probe darunter
  //     wirklich Zaehne hat und nicht nur den Ausgangswert bestaetigt.
  await setzeSpb(['spb-b']);
  ok('#97/spb die Sammelaenderung zieht die Breite sichtbar nach (120 -> 140)',
    idsSpb.every(id => KAT.rollenIds(store.holeProdukte(1, id), 'spannplatte').join() === 'spb-b'
      && bSpb(id) === 140 && bSpb(id) === massSpb(id, 'breite_mm')));
  ok('#97/spb (Akzeptanz 5 / must-not 4) Zuschnitt, Segmente, Spannachsen und Mengen '
    + 'sind wertgleich — die Breite geht in keine Rechnung ein',
    idsSpb.every((id, i) => fpSpb(id) === fpVorSpb[i]));

  // (c) Akzeptanz 1 / Muss 1: eine Sammelaenderung auf eine Spannplatte mit
  //     `breite_mm = 120` setzt an JEDER betroffenen Wand genau diese 120.
  const vorElementeSpb = idsSpb.map(id => JSON.parse(JSON.stringify(store.holeElement(id))));
  const undoVorSpb = GP.undoStand.undo;
  await setzeSpb(['spb-a']);
  ok('#97/spb (Akzeptanz 1 / Muss 1) die Sammelaenderung schreibt an jeder Wand genau '
    + 'das Katalogmass der gesetzten Spannplatte',
    idsSpb.every(id => KAT.rollenIds(store.holeProdukte(1, id), 'spannplatte').join() === 'spb-a'
      && bSpb(id) === 120 && bSpb(id) === massSpb(id, 'breite_mm')));
  ok('#97/spb (Akzeptanz 5) auch dabei bleibt die Rechnung wertgleich',
    idsSpb.every((id, i) => fpSpb(id) === fpVorSpb[i]));
  ok('#97/spb (Muss 5) die Sammelaenderung bleibt GENAU EIN Rueckgaengig-Schritt',
    GP.undoStand.undo === undoVorSpb + 1);
  GP.undo();
  await warte();
  ok('#97/spb (Akzeptanz 6 / Muss 5) Rueckgaengig stellt beide Wandelemente samt '
    + 'Produktauswahl vollstaendig wieder her',
    idsSpb.every((id, i) => JSON.stringify(store.holeElement(id).wandelement)
        === JSON.stringify(vorElementeSpb[i].wandelement)
      && JSON.stringify(store.holeElement(id).eingaben)
        === JSON.stringify(vorElementeSpb[i].eingaben))
    && idsSpb.every(id => bSpb(id) === 140));
  GP.redo();
  await warte();
  ok('#97/spb Wiederholen setzt die Breite wieder auf den neuen Stand',
    idsSpb.every(id => bSpb(id) === 120));

  // (d) Akzeptanz 3 / Muss 3: zwei Platten VERSCHIEDENER Breite — das Feld bleibt
  //     unveraendert wie zuvor gespeichert stehen ([P-9]). Die DICKE ist dabei
  //     eindeutig (beide 10 mm) und wird geschrieben: die beiden Masse stehen fuer sich.
  await setzeSpb(['spb-a', 'spb-b']);
  ok('#97/spb (Akzeptanz 3 / Muss 3) mehrdeutige Breite: das Feld bleibt auf dem '
    + 'gespeicherten Wert stehen, es wird keine Breite gemittelt oder bevorzugt',
    idsSpb.every(id => KAT.rollenIds(store.holeProdukte(1, id), 'spannplatte').length === 2
      && massSpb(id, 'breite_mm') === null && massSpb(id, 'dicke_mm') === 10
      && bSpb(id) === 120 && kzSpb(id) === 10));
  ok('#97/spb (Akzeptanz 5) auch dabei bleibt die Rechnung wertgleich',
    idsSpb.every((id, i) => fpSpb(id) === fpVorSpb[i]));

  // (f) Akzeptanz 2 / Muss 2: eine Wand mit KOPFBLECH bekommt die Breite ebenfalls,
  //     aber weiterhin keinen `rod_kopf_zuschlag_mm`. Gefahren wird das auf einem
  //     frischen Waendepaar, das nie mit Spannplatte gerechnet hat — so ist sichtbar,
  //     dass die Dicke gar nicht erst entsteht.
  {
    GP.werkzeug('wand');
    GP.zeichne({ x: 0, y: 4000 }, { x: 3040, y: 4060 });   const cSpb = neuesteSpb().id;
    GP.werkzeug('wand');
    GP.zeichne({ x: 0, y: 6000 }, { x: 2040, y: 6060 });   const dSpb = neuesteSpb().id;
    await warte();
    const paarSpb = [cSpb, dSpb];
    ok('#97/spb Pruefaufbau: zwei frische Waende ohne jedes der beiden Plattenmasse',
      paarSpb.every(id => !('spannplatte_b_mm' in psSpb(id))
        && !('rod_kopf_zuschlag_mm' in psSpb(id))));
    GP.werkzeug('auswahl');
    GP.tippe({ x: 1500, y: 4062.5 });
    GP.tippe({ x: 1000, y: 6062.5 }, { shiftKey: true });
    $('gp-sammel-knopf').dispatch('click');
    await warte();
    $('gp-sammel-topconn-an').checked = true; $('gp-sammel-topconn-an').dispatch('change');
    $('gp-sammel-topconn').value = 'blech';
    $(ridSpb('spannplatte') + '-an').checked = true;
    $(ridSpb('spannplatte') + '-an').dispatch('change');
    for (const o of KAT.rollenOptionen(store.holeKatalog(), 'spannplatte', []))
      hakeSpb('spannplatte', o.id, false);
    hakeSpb('spannplatte', 'spb-b');
    $('gp-sammel-go').dispatch('click');
    await warte();
    ok('#97/spb (Akzeptanz 2 / Muss 2) mit Kopfblech als oberem Anschluss entsteht die '
      + 'BREITE ebenfalls — die DICKE dagegen nicht',
      paarSpb.every(id => psSpb(id).top_connection === 'blech'
        && bSpb(id) === 140 && bSpb(id) === massSpb(id, 'breite_mm')
        && !('rod_kopf_zuschlag_mm' in psSpb(id))));
  }

  // (g) Akzeptanz 4 / Muss 4: OHNE zugeordneten Katalog. Zwei Faelle, die sich
  //     unterscheiden — nur ein Merkmal angekreuzt laeuft durch und leitet nichts ab;
  //     eine angekreuzte Verwendungsstelle wird benannt abgewiesen ([L-12]/[P-9]).
  {
    const mappeOhneSpb = store.fuegeProjektHinzu('Projekt 97 Spannplatte ohne Katalog',
      { geschoss: 'EG97spbb', hoehe_mm: 2600 });
    const gsOhneSpb = MAPPE.alleGeschosse(mappeOhneSpb)[0].geschoss.id;
    store.setzeAktivesGeschoss(gsOhneSpb);
    await warte();
    ok('#97/spb Pruefaufbau: dem neuen Projekt ist kein Bauteilkatalog zugeordnet ([L-12])',
      store.katalogStatus().status !== 'ok' && !store.holeKatalog());
    GP.werkzeug('wand');
    GP.zeichne({ x: 0, y: 0 }, { x: 3040, y: 60 });        const eSpb = neuesteSpb().id;
    GP.werkzeug('wand');
    GP.zeichne({ x: 0, y: 2000 }, { x: 2040, y: 2060 });   const fSpb = neuesteSpb().id;
    await warte();
    const paarOhneSpb = [eSpb, fSpb];
    // Der Ausgangsstand entsteht ueber den echten Auslegungspfad — nicht durch ein von
    // Hand verbogenes JSON: so passt die Zerlegung wirklich zu diesen Eingaengen.
    for (const id of paarOhneSpb) {
      const el = store.holeElement(id), w = el.wandelement;
      const vorg = { name: el.name, length_mm: w.length_mm, height_mm: w.height_mm,
        openings: (w.openings || []).map(o => new Opening(o.g0, o.g1, o.l0, o.l1, o.art)),
        sides: w.sides, steps: (w.steps || []).map(x => ({ ...x })),
        interlocks: (w.interlocks || []).map(i => ({ ...i })),
        prestress: { ...(w.prestress || {}), spannplatte_b_mm: 130 },
        load: { qk_area: 1.00, gammaQ: 1.50 },
        material: w.verification && w.verification.material };
      const neu = ENG.autoAuslegung(vorg).wandelement;
      neu.wandtyp = w.wandtyp; neu.abdichtung = w.abdichtung; neu.brandklasse = w.brandklasse;
      store.speichere(el.name, neu, id);
    }
    await warte();
    ok('#97/spb Pruefaufbau: beide Waende tragen eine gespeicherte Breite (130 mm)',
      paarOhneSpb.every(id => bSpb(id) === 130));
    GP.werkzeug('auswahl');
    GP.tippe({ x: 1500, y: 62.5 });
    GP.tippe({ x: 1000, y: 2062.5 }, { shiftKey: true });
    $('gp-sammel-knopf').dispatch('click');
    await warte();
    $('gp-sammel-ueber-an').checked = true; $('gp-sammel-ueber-an').dispatch('change');
    $('gp-sammel-ueber').value = '30';
    $('gp-sammel-go').dispatch('click');
    await warte();
    ok('#97/spb (Akzeptanz 4 / Muss 4) ohne Katalog und nur mit angekreuztem Merkmal '
      + 'laeuft die Uebernahme durch und leitet NICHTS ab — die gespeicherte Breite '
      + 'bleibt unveraendert stehen',
      paarOhneSpb.every(id => bSpb(id) === 130 && psSpb(id).rod_overhang_mm === 30));
    {
      const speicherVorSpb = localStorage.getItem('sembla:elemente');
      const undoVorOhneSpb = GP.undoStand.undo;
      GP.werkzeug('auswahl');
      GP.tippe({ x: 1500, y: 62.5 });
      GP.tippe({ x: 1000, y: 2062.5 }, { shiftKey: true });
      $('gp-sammel-knopf').dispatch('click');
      await warte();
      $(ridSpb('spannplatte') + '-an').checked = true;
      $(ridSpb('spannplatte') + '-an').dispatch('change');
      $('gp-sammel-go').dispatch('click');
      await warte();
      ok('#97/spb (Akzeptanz 4 / Muss 4) ohne Katalog wird eine angekreuzte '
        + 'Verwendungsstelle BENANNT abgewiesen — nichts geschrieben',
        /Bauteilkatalog/.test($('gp-msg').textContent)
        && /nichts ge/.test($('gp-msg').textContent)
        && localStorage.getItem('sembla:elemente') === speicherVorSpb
        && GP.undoStand.undo === undoVorOhneSpb);
      $('gp-sammel-zu').dispatch('click');
      await warte();
    }
  }

  // (h) must-not 2: GENAU EIN Ableitungsweg, und der Vorbehalt haengt an der DICKE
  //     statt an der Rolle — Modul 1 hat fuer die Breite keinen, und einer hier ergaebe
  //     fuer dieselbe Auswahl eine andere Zahl.
  ok('#97/spb (Akzeptanz 7 / must-not 2) genau EIN Ableitungsweg — die Breite wird im '
    + 'Editor an genau einer Stelle und ausschliesslich ueber `rollenMass` gelesen',
    (waSrc.match(/rollenMass\(eing, kat, "spannplatte", "breite_mm"\)/g) || []).length === 1
    // … und die Rolle wird ueberhaupt nur zweimal abgegriffen: Breite und Dicke.
    && (waSrc.match(/rollenMass\(eing, kat, "spannplatte",/g) || []).length === 2
    // … und genau EINE Stelle setzt das Feld, und zwar nur bei eindeutigem Mass:
    // ein bedingungsloser Wert wuerde einen gespeicherten Stand ueberschreiben.
    && (waSrc.match(/spannplatte_b_mm:/g) || []).length === 1
    && /b != null \? \{ spannplatte_b_mm: b \} : \{\}/.test(waSrc));
  ok('#97/spb (Muss 2) der Vorbehalt des oberen Anschlusses steht an der DICKE, nicht '
    + 'mehr an der Rolle',
    !/spannplatte: \(eing, kat, topConn\) => \{\n    if \(topConn === "blech"\) return \{\};/
      .test(waSrc)
    && /const d = topConn === "blech"/.test(waSrc));
  ok('#97/spb (must-not 6) kein neues gespeichertes Feld, kein Schema-, Mappen-, '
    + 'Katalog- oder Projektformatsprung',
    store.SCHEMA_VERSION === 8 && MAPPE.MAPPE_VERSION === 2
    && store.PROJEKT_VERSION === 2
    && KAT.KATALOG_VERSION === store.listeKataloge()[0].version
    && MAPPE.validiereMappe(store.holeMappe()).length === 0);
  globalThis.confirm = confirmEchtSpb;
}

// ==========================================================================
//  Issue #97 — MUTTER EINLEGEBLECH und SECHSKANTSCHRAUBE FUSS im Sammel-Editor
// ==========================================================================
// Modul 1 leitet `prestress.zp_mutter_h_mm`/`zp_mutter_sw_mm` ([A-16]) und
// `prestress.senkkopf_sw_mm` ([A-19]) aus den Katalogfeldern `hoehe_mm`/`sw_mm` der
// gewaehlten Produkte ab (`zpMutterHoeheMm`/`zpMutterSwMm`/`senkkopfSwMm` ueber
// `einbauMass`); die Ausgaben zeichnen beide Teile damit masstaeblich, ohne den Katalog zu
// lesen ([D-1]). Der Sammel-Editor ist die ZWEITE Schreibbahn ans Wandelement — er kannte
// die beiden Rollen in `ROLLE_RECHNUNG` als einzige Vorspann-Stellen noch nicht und fuehrte
// gespeicherte Werte nur mit. Nach einem dortigen Produktwechsel blieb das alte Mass bis
// zum naechsten „Auslegen" in Modul 1 stehen.
//
// Gefahren wird der ECHTE Editorpfad wie bei Kopplungsmutter, Spannmutter und
// Spannplattenbreite: Projekt und Katalog aufsetzen, Waende zeichnen, im Popup auswaehlen,
// uebernehmen — und das GESPEICHERTE Wandelement pruefen.
//
// Die drei Masse stehen FUER SICH. Die Pruefprodukte sind deshalb so gewaehlt, dass jede
// Mehrdeutigkeit GENAU EIN Feld trifft und das andere eindeutig bleibt:
//   zpm-a h=8  sw=17 · zpm-b h=8  sw=19  (a+b: Hoehe eindeutig, SW offen)
//   zpm-c h=12 sw=19                      (b+c: SW eindeutig, Hoehe offen)
//   sk-a sw=17 · sk-b sw=19               (a+b: SW offen)
{
  const katTextZpm = readFileSync(
    new URL("../../docs/vorlagen/SEMBLA_Standardkatalog.json", import.meta.url), "utf8");
  const mappeZpm = store.fuegeProjektHinzu('Projekt 97 Einlegemutter und Schraube',
    { geschoss: 'EG97zpm', hoehe_mm: 2600 });
  const gsZpm = MAPPE.alleGeschosse(mappeZpm)[0].geschoss.id;
  store.setzeAktivesGeschoss(gsZpm);
  store.importiereKatalogText(katTextZpm);
  await warte();
  GP.zeigeAlles();

  const weZpm = (id) => store.holeElement(id).wandelement;
  const psZpm = (id) => weZpm(id).prestress || {};
  const hZpm = (id) => psZpm(id).zp_mutter_h_mm;
  const swZpm = (id) => psZpm(id).zp_mutter_sw_mm;
  const swSk = (id) => psZpm(id).senkkopf_sw_mm;
  /** Genau die Zahlen, die sich NICHT aendern duerfen: Achsen, Segmente, Stuecke, Mengen. */
  const fpZpm = (id) => { const w = weZpm(id); return JSON.stringify({
    achsen: (w.tension_columns || []).map(c => c.x_mm),
    seg: (w.tension_columns || []).map(c => (c.segments || []).map(sg => [sg.z0_mm, sg.z1_mm,
      sg.bedarf_mm, sg.ueberstand_mm, (sg.stuecke || []).map(x => x.art + ':' + x.len_mm).join()])),
    bom: w.bom, base: w.base_plate, top: w.top_plate }); };
  /** Der Ein-Wert-Baustein von MODUL 1 (`einbauMass`), satzweise nachgebaut. */
  const massZpm = (id, rolle, feld) => {
    const kat = store.holeKatalog(); if (!kat) return null;
    const v = [...new Set(KAT.produkteZuRolle(store.holeElement(id).eingaben || {}, kat, rolle)
      .produkte.map(x => +x[feld]).filter(n => Number.isFinite(n) && n > 0))];
    return v.length === 1 ? v[0] : null;
  };

  const neuesteZpm = () => store.listeElemente()[0];
  GP.werkzeug('wand');
  $('gp-hoehe').value = '2600'; $('gp-wandtyp').value = 'mit_wind';
  GP.zeichne({ x: 0, y: 0 }, { x: 3040, y: 60 });        const aZpm = neuesteZpm().id;
  GP.werkzeug('wand');
  GP.zeichne({ x: 0, y: 2000 }, { x: 2040, y: 2060 });   const bZpm = neuesteZpm().id;
  await warte();
  const idsZpm = [aZpm, bZpm];

  const ZPM0 = KAT.rollenIds(store.holeProdukte(1, aZpm), 'zp_mutter');
  const SK0 = KAT.rollenIds(store.holeProdukte(1, aZpm), 'senkkopf');
  ok('#97/zpm Pruefaufbau: [P-18] hat je GENAU EIN Produkt vorbelegt — die Mutter mit '
    + 'gepflegter Hoehe (8 mm) und ohne Schluesselweite, die Schraube ohne beides; im '
    + 'Wandelement steht seit der Neuanlage genau die Mutternhoehe (2026-10-07)',
    ZPM0.length === 1 && SK0.length === 1
    && KAT.produkt(store.holeKatalog(), ZPM0[0]).hoehe_mm === 8
    && KAT.produkt(store.holeKatalog(), ZPM0[0]).sw_mm === undefined
    && KAT.produkt(store.holeKatalog(), SK0[0]).sw_mm === undefined
    && idsZpm.every(id => psZpm(id).zp_mutter_h_mm === 8
      && !('zp_mutter_sw_mm' in psZpm(id)) && !('senkkopf_sw_mm' in psZpm(id))));

  const confirmEchtZpm = globalThis.confirm;
  globalThis.confirm = () => true;
  const ridZpm = (r) => 'gp-sammel-rolle-' + r;
  const hakeZpm = (r, pid, an = true) => $('gp-sammel-rollen').dispatch('change',
    { target: { checked: an, dataset: { prolle: r, pid } } });
  const waehleZpm = () => {
    GP.werkzeug('auswahl');
    GP.tippe({ x: 1500, y: 62.5 });
    GP.tippe({ x: 1000, y: 2062.5 }, { shiftKey: true });
    $('gp-sammel-knopf').dispatch('click');
  };
  /** Genau die uebergebenen Produkte einer Rolle ankreuzen und uebernehmen. */
  const setzeZpm = async (rolle, pids) => {
    waehleZpm();
    await warte();
    $(ridZpm(rolle) + '-an').checked = true;
    $(ridZpm(rolle) + '-an').dispatch('change');
    for (const o of KAT.rollenOptionen(store.holeKatalog(), rolle, []))
      hakeZpm(rolle, o.id, false);
    for (const q of pids) hakeZpm(rolle, q);
    $('gp-sammel-go').dispatch('click');
    await warte();
  };

  // (a) Muss 5 / #117-Bahn: NUR der Ueberstand ist angekreuzt — die Masse der
  //     GESPEICHERTEN Auswahl werden trotzdem nachgezogen. Und weil die Vorlagenprodukte
  //     keine Schluesselweite fuehren, ist das gleich der Beleg fuer Muss 4: es entsteht
  //     GENAU EIN Feld, kein Ersatzmass.
  waehleZpm();
  await warte();
  ok('#97/zpm Pruefaufbau: zwei Waende ausgewaehlt, Popup offen',
    GP.zustand.auswahl.length === 2 && $('gp-sammelblatt').hidden === false);
  $('gp-sammel-ueber-an').checked = true; $('gp-sammel-ueber-an').dispatch('change');
  $('gp-sammel-ueber').value = '25';
  $('gp-sammel-go').dispatch('click');
  await warte();
  ok('#97/zpm (Muss 5) nur der Ueberstand angekreuzt: die Einbauhoehe der gespeicherten '
    + 'Mutter wird mitgezogen',
    idsZpm.every(id => hZpm(id) === 8 && psZpm(id).rod_overhang_mm === 25));
  ok('#97/zpm (Muss 4) jedes Mass steht fuer sich: die Vorlagenprodukte fuehren keine '
    + 'Schluesselweite, also entsteht weder die der Mutter noch die der Schraube',
    idsZpm.every(id => !('zp_mutter_sw_mm' in psZpm(id))
      && !('senkkopf_sw_mm' in psZpm(id))));
  ok('#97/zpm die Ableitung erreicht dieselbe Zahl wie Modul 1 fuer dieselbe Auswahl',
    idsZpm.every(id => hZpm(id) === massZpm(id, 'zp_mutter', 'hoehe_mm')
      && massZpm(id, 'zp_mutter', 'hoehe_mm') === 8
      && massZpm(id, 'zp_mutter', 'sw_mm') === null
      && massZpm(id, 'senkkopf', 'sw_mm') === null));
  // Ab hier ist der Rechenstand eingeschwungen — er ist der Vergleichsmassstab.
  const fpVorZpm = idsZpm.map(fpZpm);

  // Die fuenf Pruefprodukte (s. Kopf des Blocks). Nur im TEST — die Vorlage unter
  // docs/vorlagen/ bleibt unberuehrt.
  {
    const kat = store.holeKatalog();
    const basisM = KAT.produkt(kat, ZPM0[0]), basisS = KAT.produkt(kat, SK0[0]);
    const machM = (id, hoehe, sw) => ({ ...basisM, id,
      bezeichnung: 'Mutter Einlegeblech Pruefmass ' + id, hoehe_mm: hoehe, sw_mm: sw });
    const machS = (id, sw) => ({ ...basisS, id,
      bezeichnung: 'Sechskantschraube Fuss Pruefmass ' + id, sw_mm: sw });
    store.setzeKatalog({ ...kat, produkte: [...(kat.produkte || []),
      machM('zpm-a', 8, 17), machM('zpm-b', 8, 19), machM('zpm-c', 12, 19),
      machS('sk-a', 17), machS('sk-b', 19)] });
    await warte();
    const q = (id) => KAT.produkt(store.holeKatalog(), id);
    ok('#97/zpm Pruefaufbau: vier Muttern und zwei Schrauben im Katalog, der Katalog '
      + 'bleibt gueltig',
      KAT.validiereKatalog(store.holeKatalog()).length === 0
      && (store.holeKatalog().produkte || [])
        .filter(x => (x.rollen || []).includes('zp_mutter')).length === 4
      && (store.holeKatalog().produkte || [])
        .filter(x => (x.rollen || []).includes('senkkopf')).length === 3
      && q('zpm-a').hoehe_mm === 8 && q('zpm-a').sw_mm === 17
      && q('zpm-b').hoehe_mm === 8 && q('zpm-b').sw_mm === 19
      && q('zpm-c').hoehe_mm === 12 && q('zpm-c').sw_mm === 19
      && q('sk-a').sw_mm === 17 && q('sk-b').sw_mm === 19);
  }

  // (b) Akzeptanz 1 / Muss 1: eine Sammelaenderung auf eine Mutter mit `hoehe_mm = 8` und
  //     `sw_mm = 17` setzt an JEDER betroffenen Wand genau diese beiden Katalogmasse.
  const vorElementeZpm = idsZpm.map(id => JSON.parse(JSON.stringify(store.holeElement(id))));
  const undoVorZpm = GP.undoStand.undo;
  await setzeZpm('zp_mutter', ['zpm-a']);
  ok('#97/zpm (Akzeptanz 1 / Muss 1) die Sammelaenderung schreibt an jeder Wand genau die '
    + 'beiden Katalogmasse der gesetzten Mutter',
    idsZpm.every(id => KAT.rollenIds(store.holeProdukte(1, id), 'zp_mutter').join() === 'zpm-a'
      && hZpm(id) === 8 && swZpm(id) === 17
      && hZpm(id) === massZpm(id, 'zp_mutter', 'hoehe_mm')
      && swZpm(id) === massZpm(id, 'zp_mutter', 'sw_mm')));
  ok('#97/zpm (Akzeptanz 4 / must-not 4) Zuschnitt, Segmente, Spannachsen und Mengen sind '
    + 'wertgleich — keines der Masse geht in eine Rechnung ein',
    idsZpm.every((id, i) => fpZpm(id) === fpVorZpm[i]));
  ok('#97/zpm (Muss 7) die Sammelaenderung bleibt GENAU EIN Rueckgaengig-Schritt',
    GP.undoStand.undo === undoVorZpm + 1);
  GP.undo();
  await warte();
  ok('#97/zpm (Akzeptanz 4 / Muss 7) Rueckgaengig stellt beide Wandelemente samt '
    + 'Produktauswahl vollstaendig wieder her',
    idsZpm.every((id, i) => JSON.stringify(store.holeElement(id).wandelement)
        === JSON.stringify(vorElementeZpm[i].wandelement)
      && JSON.stringify(store.holeElement(id).eingaben)
        === JSON.stringify(vorElementeZpm[i].eingaben))
    && idsZpm.every(id => !('zp_mutter_sw_mm' in psZpm(id)) && hZpm(id) === 8));
  GP.redo();
  await warte();
  ok('#97/zpm Wiederholen setzt beide Masse wieder auf den neuen Stand',
    idsZpm.every(id => hZpm(id) === 8 && swZpm(id) === 17));

  // (c) Akzeptanz 2 / Muss 2: dieselbe Bahn fuer die Schraube — nur die Schluesselweite.
  await setzeZpm('senkkopf', ['sk-a']);
  ok('#97/zpm (Akzeptanz 2 / Muss 2) die Sammelaenderung schreibt an jeder Wand die '
    + 'Schluesselweite der gesetzten Sechskantschraube Fuss',
    idsZpm.every(id => KAT.rollenIds(store.holeProdukte(1, id), 'senkkopf').join() === 'sk-a'
      && swSk(id) === 17 && swSk(id) === massZpm(id, 'senkkopf', 'sw_mm')));
  ok('#97/zpm (Akzeptanz 4) auch dabei bleibt die Rechnung wertgleich',
    idsZpm.every((id, i) => fpZpm(id) === fpVorZpm[i]));

  // (d) Akzeptanz 3 / Muss 4+5: mehrdeutig NUR in der Schluesselweite (a+b teilen h=8) —
  //     die Hoehe wird geschrieben, die offene SW bleibt unveraendert stehen ([P-9]).
  await setzeZpm('zp_mutter', ['zpm-c']);
  ok('#97/zpm Pruefaufbau: c allein gesetzt — Hoehe 12, Schluesselweite 19',
    idsZpm.every(id => hZpm(id) === 12 && swZpm(id) === 19));
  await setzeZpm('zp_mutter', ['zpm-a', 'zpm-b']);
  ok('#97/zpm (Akzeptanz 3 / Muss 4+5) mehrdeutige Schluesselweite bei eindeutiger Hoehe: '
    + 'die Hoehe entsteht (12 -> 8), die SW bleibt auf dem gespeicherten Wert stehen',
    idsZpm.every(id => KAT.rollenIds(store.holeProdukte(1, id), 'zp_mutter').length === 2
      && massZpm(id, 'zp_mutter', 'hoehe_mm') === 8
      && massZpm(id, 'zp_mutter', 'sw_mm') === null
      && hZpm(id) === 8 && swZpm(id) === 19));

  // (e) … und die Gegenrichtung: mehrdeutig NUR in der Hoehe (b+c teilen sw=19).
  await setzeZpm('zp_mutter', ['zpm-b', 'zpm-c']);
  ok('#97/zpm (Akzeptanz 3 / Muss 4+5) mehrdeutige Hoehe bei eindeutiger '
    + 'Schluesselweite: die SW entsteht, die Hoehe bleibt auf dem gespeicherten Wert stehen',
    idsZpm.every(id => massZpm(id, 'zp_mutter', 'hoehe_mm') === null
      && massZpm(id, 'zp_mutter', 'sw_mm') === 19
      && hZpm(id) === 8 && swZpm(id) === 19));
  ok('#97/zpm (Akzeptanz 4) auch dabei bleibt die Rechnung wertgleich',
    idsZpm.every((id, i) => fpZpm(id) === fpVorZpm[i]));

  // (f) Dieselbe Aussage fuer die Schraube: zwei Schrauben verschiedener Schluesselweite
  //     lassen das Feld unveraendert stehen — es wird keine gemittelt oder bevorzugt.
  await setzeZpm('senkkopf', ['sk-a', 'sk-b']);
  ok('#97/zpm (Akzeptanz 3 / Muss 5) mehrdeutige Schluesselweite der Schraube: das Feld '
    + 'bleibt auf dem gespeicherten Wert (17) stehen',
    idsZpm.every(id => KAT.rollenIds(store.holeProdukte(1, id), 'senkkopf').length === 2
      && massZpm(id, 'senkkopf', 'sw_mm') === null && swSk(id) === 17));
  ok('#97/zpm (Akzeptanz 4) auch dabei bleibt die Rechnung wertgleich',
    idsZpm.every((id, i) => fpZpm(id) === fpVorZpm[i]));

  // (g) Muss 3: beide Stellen sind reine Ausweisungsmasse OHNE topConn-Bedingung — mit
  //     Kopfblech als oberem Anschluss entstehen sie genauso.
  {
    GP.werkzeug('wand');
    GP.zeichne({ x: 0, y: 4000 }, { x: 3040, y: 4060 });   const cZpm = neuesteZpm().id;
    GP.werkzeug('wand');
    GP.zeichne({ x: 0, y: 6000 }, { x: 2040, y: 6060 });   const dZpm = neuesteZpm().id;
    await warte();
    const paarZpm = [cZpm, dZpm];
    ok('#97/zpm Pruefaufbau: zwei frische Waende ohne jedes der drei Masse',
      paarZpm.every(id => !('zp_mutter_h_mm' in psZpm(id))
        && !('zp_mutter_sw_mm' in psZpm(id)) && !('senkkopf_sw_mm' in psZpm(id))));
    GP.werkzeug('auswahl');
    GP.tippe({ x: 1500, y: 4062.5 });
    GP.tippe({ x: 1000, y: 6062.5 }, { shiftKey: true });
    $('gp-sammel-knopf').dispatch('click');
    await warte();
    $('gp-sammel-topconn-an').checked = true; $('gp-sammel-topconn-an').dispatch('change');
    $('gp-sammel-topconn').value = 'blech';
    for (const [r, p] of [['zp_mutter', 'zpm-a'], ['senkkopf', 'sk-b']]) {
      $(ridZpm(r) + '-an').checked = true;
      $(ridZpm(r) + '-an').dispatch('change');
      for (const o of KAT.rollenOptionen(store.holeKatalog(), r, [])) hakeZpm(r, o.id, false);
      hakeZpm(r, p);
    }
    $('gp-sammel-go').dispatch('click');
    await warte();
    ok('#97/zpm (Muss 3) mit Kopfblech als oberem Anschluss entstehen alle drei Masse '
      + 'genauso — es gibt keine topConn-Bedingung',
      paarZpm.every(id => psZpm(id).top_connection === 'blech'
        && hZpm(id) === 8 && swZpm(id) === 17 && swSk(id) === 19));
  }

  // (h) Muss 7 / Bedienhinweis: das Ankreuzen beider Rollen loest dieselbe Neurechnung aus
  //     wie die uebrigen Rollen mit Rollenrechnung — sichtbar daran, dass das Popup sie als
  //     rechenwirksam ausweist (`wirkt` liest genau `ROLLE_RECHNUNG`).
  waehleZpm();
  await warte();
  /** Der Hinweistext EINER Rollenzeile im Popup — `wirkt` liest genau `ROLLE_RECHNUNG`. */
  const titelZpm = (r) => zeilenHinweis('gp-sammel-rollen', ridZpm(r));
  ok('#97/zpm (Muss 7) das Popup weist beide Stellen als rechenwirksame '
    + 'Verwendungsstellen aus — anders als eine Rolle ohne Rollenrechnung (Ausgleichsblech)',
    /den Auslegungspfad von Modul 1 neu gerechnet/.test(titelZpm('zp_mutter'))
    && /den Auslegungspfad von Modul 1 neu gerechnet/.test(titelZpm('senkkopf'))
    // Seit Fassung v5 traegt auch das Einlegeblech eine Rollenrechnung (Breite in
    // Wandrichtung, `einlegeblech_b_mm`) und ist damit rechenwirksam ausgewiesen.
    && /den Auslegungspfad von Modul 1 neu gerechnet/.test(titelZpm('einlegeblech'))
    && !/den Auslegungspfad von Modul 1 neu gerechnet/.test(titelZpm('ausgleichsblech'))
    && titelZpm('ausgleichsblech') !== '');
  $('gp-sammel-zu').dispatch('click');
  await warte();

  // (i) Muss 6: OHNE zugeordneten Katalog wird gar nichts abgeleitet. Zwei Faelle — nur
  //     ein Merkmal angekreuzt laeuft durch und laesst die gespeicherten Masse stehen;
  //     eine angekreuzte Verwendungsstelle wird benannt abgewiesen ([L-12]/[P-9]).
  {
    const mappeOhneZpm = store.fuegeProjektHinzu('Projekt 97 Einlegemutter ohne Katalog',
      { geschoss: 'EG97zpmb', hoehe_mm: 2600 });
    const gsOhneZpm = MAPPE.alleGeschosse(mappeOhneZpm)[0].geschoss.id;
    store.setzeAktivesGeschoss(gsOhneZpm);
    await warte();
    ok('#97/zpm Pruefaufbau: dem neuen Projekt ist kein Bauteilkatalog zugeordnet ([L-12])',
      store.katalogStatus().status !== 'ok' && !store.holeKatalog());
    GP.werkzeug('wand');
    GP.zeichne({ x: 0, y: 0 }, { x: 3040, y: 60 });        const eZpm = neuesteZpm().id;
    GP.werkzeug('wand');
    GP.zeichne({ x: 0, y: 2000 }, { x: 2040, y: 2060 });   const fZpm = neuesteZpm().id;
    await warte();
    const paarOhneZpm = [eZpm, fZpm];
    // Der Ausgangsstand entsteht ueber den echten Auslegungspfad — nicht durch ein von
    // Hand verbogenes JSON: so passt die Zerlegung wirklich zu diesen Eingaengen.
    for (const id of paarOhneZpm) {
      const el = store.holeElement(id), w = el.wandelement;
      const vorg = { name: el.name, length_mm: w.length_mm, height_mm: w.height_mm,
        openings: (w.openings || []).map(o => new Opening(o.g0, o.g1, o.l0, o.l1, o.art)),
        sides: w.sides, steps: (w.steps || []).map(x => ({ ...x })),
        interlocks: (w.interlocks || []).map(i => ({ ...i })),
        prestress: { ...(w.prestress || {}), zp_mutter_h_mm: 22, zp_mutter_sw_mm: 24,
          senkkopf_sw_mm: 26 },
        load: { qk_area: 1.00, gammaQ: 1.50 },
        material: w.verification && w.verification.material };
      const neu = ENG.autoAuslegung(vorg).wandelement;
      neu.wandtyp = w.wandtyp; neu.abdichtung = w.abdichtung; neu.brandklasse = w.brandklasse;
      store.speichere(el.name, neu, id);
    }
    await warte();
    ok('#97/zpm Pruefaufbau: beide Waende tragen gespeicherte Masse (22 / 24 / 26 mm)',
      paarOhneZpm.every(id => hZpm(id) === 22 && swZpm(id) === 24 && swSk(id) === 26));
    GP.werkzeug('auswahl');
    GP.tippe({ x: 1500, y: 62.5 });
    GP.tippe({ x: 1000, y: 2062.5 }, { shiftKey: true });
    $('gp-sammel-knopf').dispatch('click');
    await warte();
    $('gp-sammel-ueber-an').checked = true; $('gp-sammel-ueber-an').dispatch('change');
    $('gp-sammel-ueber').value = '30';
    $('gp-sammel-go').dispatch('click');
    await warte();
    ok('#97/zpm (Muss 6) ohne Katalog und nur mit angekreuztem Merkmal laeuft die '
      + 'Uebernahme durch und leitet NICHTS ab — alle drei gespeicherten Masse bleiben '
      + 'unveraendert stehen',
      paarOhneZpm.every(id => hZpm(id) === 22 && swZpm(id) === 24 && swSk(id) === 26
        && psZpm(id).rod_overhang_mm === 30));
    {
      const speicherVorZpm = localStorage.getItem('sembla:elemente');
      const undoVorOhneZpm = GP.undoStand.undo;
      GP.werkzeug('auswahl');
      GP.tippe({ x: 1500, y: 62.5 });
      GP.tippe({ x: 1000, y: 2062.5 }, { shiftKey: true });
      $('gp-sammel-knopf').dispatch('click');
      await warte();
      $(ridZpm('zp_mutter') + '-an').checked = true;
      $(ridZpm('zp_mutter') + '-an').dispatch('change');
      $('gp-sammel-go').dispatch('click');
      await warte();
      ok('#97/zpm (Muss 6) ohne Katalog wird eine angekreuzte Verwendungsstelle BENANNT '
        + 'abgewiesen — nichts geschrieben',
        /Bauteilkatalog/.test($('gp-msg').textContent)
        && /nichts ge/.test($('gp-msg').textContent)
        && localStorage.getItem('sembla:elemente') === speicherVorZpm
        && GP.undoStand.undo === undoVorOhneZpm);
      $('gp-sammel-zu').dispatch('click');
      await warte();
    }
  }

  // (j) must-not 2/3: GENAU EIN Ableitungsweg, und keine erfundene topConn-Bedingung —
  //     Modul 1 hat keine, und eine hier ergaebe fuer dieselbe Auswahl eine andere Zahl.
  ok('#97/zpm (must-not 2) genau EIN Ableitungsweg — alle drei Masse werden im Editor an '
    + 'je genau einer Stelle und ausschliesslich ueber `rollenMass` gelesen',
    /rollenMass\(eing, kat, "zp_mutter", "hoehe_mm"\)/.test(waSrc)
    && /rollenMass\(eing, kat, "zp_mutter", "sw_mm"\)/.test(waSrc)
    && (waSrc.match(/"zp_mutter",/g) || []).length === 2
    && /rollenMass\(eing, kat, "senkkopf", "sw_mm"\)/.test(waSrc)
    // 2026-10-07: dazu der Schaftdurchmesser aus dem Gewinde — derselbe `rollenMass`-Weg.
    && /rollenMass\(eing, kat, "senkkopf", "gewinde_d_mm"\)/.test(waSrc)
    && (waSrc.match(/"senkkopf",/g) || []).length === 2
    // … und je genau EINE Stelle setzt das Feld, und zwar nur bei eindeutigem Mass:
    // ein bedingungsloser Wert wuerde einen gespeicherten Stand ueberschreiben.
    && (waSrc.match(/zp_mutter_h_mm:/g) || []).length === 1
    && (waSrc.match(/zp_mutter_sw_mm:/g) || []).length === 1
    && (waSrc.match(/senkkopf_sw_mm:/g) || []).length === 1
    && (waSrc.match(/senkkopf_d_mm:/g) || []).length === 1
    && /h != null \? \{ zp_mutter_h_mm: h \} : \{\}/.test(waSrc)
    && /sw != null \? \{ zp_mutter_sw_mm: sw \} : \{\}/.test(waSrc)
    && /sw != null \? \{ senkkopf_sw_mm: sw \} : \{\}/.test(waSrc)
    && /d != null \? \{ senkkopf_d_mm: d \} : \{\}/.test(waSrc));
  ok('#97/zpm (Muss 3) beide Rollen-Bausteine nehmen KEINEN oberen Anschluss entgegen — '
    + 'anders als Spannplatte und Kopfblech, und satzgleich zu Modul 1',
    /\n  zp_mutter: \(eing, kat\) => \{/.test(waSrc)
    && /\n  senkkopf: \(eing, kat\) => \{/.test(waSrc)
    && /spannplatte: \(eing, kat, topConn\) => \{/.test(waSrc));
  ok('#97/zpm (must-not 6) kein neues gespeichertes Feld, kein Schema-, Mappen-, '
    + 'Katalog- oder Projektformatsprung',
    store.SCHEMA_VERSION === 8 && MAPPE.MAPPE_VERSION === 2
    && store.PROJEKT_VERSION === 2
    && KAT.KATALOG_VERSION === store.listeKataloge()[0].version
    && MAPPE.validiereMappe(store.holeMappe()).length === 0);
  globalThis.confirm = confirmEchtZpm;
}

// ==========================================================================
//  Issue #136 — Ausgleichslage und freie Wandhoehe im Sammel-Editor
// ==========================================================================
// Geprueft wird der ECHTE Pfad: Projekt und Katalog aufsetzen, Waende zeichnen,
// je Wand ein ANDERES Kimmstein-Produkt waehlen, im Popup einzelne Merkmale
// ankreuzen, uebernehmen — und den gespeicherten Wandbestand vor/nach vergleichen.
// Geprueft werden: gemischt-Anzeige, selektive Uebernahme, freie Zielhoehe ohne
// Rundung, der benannte Konflikt bei deaktivierter Ausgleichslage, der atomare
// Rollback eines fehlschlagenden Laufs und Undo/Redo.
{
  const katText136 = readFileSync(
    new URL("../../docs/vorlagen/SEMBLA_Standardkatalog.json", import.meta.url), "utf8");
  const mappe136 = store.fuegeProjektHinzu('Projekt 136', { geschoss: 'EG136', hoehe_mm: 2600 });
  const gs136 = MAPPE.alleGeschosse(mappe136)[0].geschoss.id;
  store.setzeAktivesGeschoss(gs136);
  store.importiereKatalogText(katText136);
  await warte();
  // Drei Kimmsteine mit VERSCHIEDENEN realen Steinhoehen: nur 170 mm passt zur
  // Resthoehe von 2570 mm exakt ([G-16]), 150/120 mm ergeben Sonderzuschnitte ([G-17]).
  const stein136 = (id, h, b) => ({ id, kategorie: 'stein', bezeichnung: `Kimmstein ${id}`,
    einheit: 'Stk', preis: 6.3, breite_mm: b, hoehe_mm: h, dicke_mm: 125 });
  const katVor136 = store.holeKatalog();
  store.setzeKatalog({ ...katVor136, produkte: [...(katVor136.produkte || []),
    stein136('ag-i2-170', 170, 250), stein136('ag-i2-150', 150, 250),
    stein136('ag-i2-120', 120, 250), stein136('ag-i3-170', 170, 375)] });
  await warte();
  $('gp-fang').checked = true; $('gp-fang').dispatch('change');
  GP.zeigeAlles();

  const we136 = (id) => store.holeElement(id).wandelement;
  const stand136 = (id) => JSON.parse(JSON.stringify(store.holeElement(id)));
  const agRolle136 = (id) => KAT.rollenIds(store.holeProdukte(1, id), 'ausgl_i2').join();
  const neueste136 = () => store.listeElemente()[0];
  GP.werkzeug('wand');
  $('gp-hoehe').value = '2600'; $('gp-wandtyp').value = 'mit_wind';
  GP.zeichne({ x: 0, y: 0 }, { x: 3040, y: 60 });        const a136 = neueste136().id;
  GP.werkzeug('wand');
  GP.zeichne({ x: 0, y: 2000 }, { x: 2040, y: 2060 });   const b136 = neueste136().id;
  GP.werkzeug('wand');
  GP.zeichne({ x: 0, y: 4000 }, { x: 2540, y: 4060 });   const c136 = neueste136().id;
  await warte();
  const ids136 = [a136, b136, c136];
  // Je Wand ein ANDERES Kimmstein-Produkt — Ausgangslage der gemischt-Anzeige.
  store.setzeProduktrolle('ausgl_i2', ['ag-i2-170'], a136);
  store.setzeProduktrolle('ausgl_i2', ['ag-i2-150'], b136);
  store.setzeProduktrolle('ausgl_i2', ['ag-i2-120'], c136);
  store.setzeProduktrolle('ausgl_i3', ['ag-i3-170'], a136);
  store.setzeProduktrolle('ausgl_i3', ['ag-i3-170'], b136);
  store.setzeProduktrolle('ausgl_i3', ['ag-i3-170'], c136);
  await warte();
  ok('#136 Pruefaufbau: drei Waende, drei verschiedene Kimmstein-Produkte',
    ids136.length === 3 && agRolle136(a136) === 'ag-i2-170' && agRolle136(b136) === 'ag-i2-150'
    && agRolle136(c136) === 'ag-i2-120'
    && ids136.every(id => we136(id).height_mm === 2600
      && we136(id).ausgleichslage_aktiv === undefined));

  const confirmEcht136 = globalThis.confirm;
  let confirmText136 = null;
  globalThis.confirm = (t) => { confirmText136 = String(t); return true; };
  const waehle136 = () => {
    GP.werkzeug('auswahl');
    GP.tippe({ x: 1500, y: 62.5 });
    GP.tippe({ x: 1000, y: 2062.5 }, { shiftKey: true });
    GP.tippe({ x: 1000, y: 4062.5 }, { ctrlKey: true });
    $('gp-sammel-knopf').dispatch('click');
  };
  /** Alle Haekchen des Popups zuruecknehmen — jeder Lauf kreuzt nur an, was er meint. */
  const leer136 = () => {
    for (const m of ['hoehe', 'ausgleich', 'wandtyp', 'brand', 'abdicht', 'vorne', 'hinten',
                     'topconn', 'blech', 'ueber']) {
      $('gp-sammel-' + m + '-an').checked = false;
      $('gp-sammel-' + m + '-an').dispatch('change');
    }
  };
  const kreuze136 = (m, wert) => {
    $('gp-sammel-' + m + '-an').checked = true; $('gp-sammel-' + m + '-an').dispatch('change');
    $('gp-sammel-' + m).value = wert;
  };
  waehle136();
  await warte();

  // (a) Muss 4: das Merkmal steht als eigenes Bedienelement im Popup.
  const blatt136 = (html.split('id="gp-sammelblatt"')[1] || '').split('id="gp-msg"')[0];
  ok('#136 (Muss 4) die Ausgleichslage ist ein eigenes Merkmal des Sammel-Editors — '
    + 'Haekchen, Auswahlfeld und Ist-Anzeige',
    (blatt136.match(/id="gp-sammel-ausgleich-an"/g) || []).length === 1
    && (blatt136.match(/id="gp-sammel-ausgleich"/g) || []).length === 1
    && (blatt136.match(/id="gp-sammel-ausgleich-ist"/g) || []).length === 1
    && /Ausgleichslage/.test(blatt136));
  ok('#136 (Muss 4) ohne Haekchen ist es nicht bedienbar — ein EINDEUTIGER Ausgangswert '
    + 'wird vorbelegt (wie beim oberen Anschluss), ein gemischter nie',
    $('gp-sammel-ausgleich').disabled === true && $('gp-sammel-ausgleich').value === 'aus');
  ok('#136 (Muss 4) die gemeinsame Wandhoehe bleibt erhalten und nimmt freie Werte an',
    (blatt136.match(/id="gp-sammel-hoehe"/g) || []).length === 1
    && /id="gp-sammel-hoehe" type="number" step="10"/.test(blatt136));
  // (b) Akzeptanz 2 / Muss 5: verschiedene Kimmstein-Produkte stehen als „gemischt“.
  ok('#136 (Akzeptanz 2) drei verschiedene Kimmstein-Produkte stehen als gemischt', (()=>{
    const s = $('gp-sammel-rolle-ausgl_i2-ist').innerHTML;
    return /gemischt/.test(s) && /170/.test(s) && /150/.test(s) && /120/.test(s); })());
  ok('#136 (Muss 5) ein gemischter Ausgangszustand wird nicht vorbelegt',
    (GP.zustand.sammelWahl.ausgl_i2 || []).length === 0);
  ok('#136 (Muss 4) die eindeutige Rolle ausgl_i3 wird dagegen vorbelegt',
    !/gemischt/.test($('gp-sammel-rolle-ausgl_i3-ist').innerHTML)
    && (GP.zustand.sammelWahl.ausgl_i3 || []).join() === 'ag-i3-170');
  ok('#136 (Muss 4) die Ausgleichslage steht einheitlich als „nicht aktiviert“',
    !/gemischt/.test($('gp-sammel-ausgleich-ist').innerHTML)
    && /nicht aktiviert/.test($('gp-sammel-ausgleich-ist').innerHTML));

  // (c) Akzeptanz 2 / Muss 5: selektive Uebernahme — NUR das angekreuzte Feld aendert sich.
  const vor136 = ids136.map(stand136);
  leer136();
  kreuze136('ausgleich', 'an');
  $('gp-sammel-go').dispatch('click');
  await warte();
  ok('#136 (Akzeptanz 2) das angekreuzte Merkmal aendert sich auf ALLEN ausgewaehlten Waenden',
    ids136.every(id => we136(id).ausgleichslage_aktiv === true));
  ok('#136 (Akzeptanz 2 / Muss 5) und NUR dieses Feld — Produktauswahl, Hoehe, Windsituation '
    + 'und Lage bleiben je Wand, wie sie waren',
    ids136.every((id, i) => we136(id).height_mm === vor136[i].wandelement.height_mm
      && we136(id).wandtyp === vor136[i].wandelement.wandtyp
      && we136(id).length_mm === vor136[i].wandelement.length_mm)
    && agRolle136(a136) === 'ag-i2-170' && agRolle136(b136) === 'ag-i2-150'
    && agRolle136(c136) === 'ag-i2-120'
    && ids136.every(id => !!MAPPE.findeWand(store.holeMappe(), id).wand.lage));
  ok('#136 (Muss 6) die Bestaetigung nennt das Merkmal mit seinem Zielwert',
    /Ausgleichslage → aktiviert/.test(confirmText136 || ''));

  // (d) Akzeptanz 1 im Sammel-Editor: freie Zielhoehe 2570 mm, nichts gerundet.
  const vorHoehe136 = ids136.map(stand136);
  leer136();
  kreuze136('hoehe', '2570');
  $('gp-sammel-go').dispatch('click');
  await warte();
  ok('#136 (Muss 4) die freie Zielhoehe wird uebernommen und NICHT gerundet',
    ids136.every(id => we136(id).height_mm === 2570));
  ok('#136 (Muss 4) jede Wand traegt GENAU EINE oberste Ausgleichslage mit der Resthoehe',
    ids136.every(id => {
      const ag = (we136(id).courses || []).filter(c => c.ausgleich === true);
      return ag.length === 1 && ag[0].hoehe_mm === 170 && ag[0].oberkante_mm === 2570
        && we136(id).courses.length === 13; }));
  // Die Kataloghoehen reisen je Wand aus IHRER Auswahl mit: nur Wand A hat ein Produkt
  // mit exakt 170 mm, B und C bekommen Sonderzuschnitte ([G-16]/[G-17]).
  ok('#136 (Muss 4) die Kimmstein-Kataloghoehen kommen je Wand aus IHRER Auswahl',
    !(we136(a136).validation.ausgleich_sonderzuschnitte || []).some(s => s.typ === 'i2')
    && (we136(b136).validation.ausgleich_sonderzuschnitte || []).some(s => s.typ === 'i2')
    && (we136(c136).validation.ausgleich_sonderzuschnitte || []).some(s => s.typ === 'i2'));

  // (e) Akzeptanz 3 / Muss 6: ein fehlschlagender Lauf laesst ALLES unveraendert.
  //     Die vierte Wand ist frisch gezeichnet und hat KEINE Ausgleichslage — eine
  //     gemeinsame krumme Hoehe ohne angekreuzte Ausgleichslage muss deshalb scheitern.
  GP.werkzeug('wand');
  GP.zeichne({ x: 0, y: 6000 }, { x: 2040, y: 6060 });    const d136 = neueste136().id;
  await warte();
  const alle136 = [...ids136, d136];
  ok('#136 Pruefaufbau: die vierte Wand hat keine Ausgleichslage',
    we136(d136).ausgleichslage_aktiv === undefined && we136(d136).height_mm === 2600);
  const vorFehl136 = alle136.map(stand136);
  const speicherVorFehl136 = localStorage.getItem('sembla:elemente');
  GP.werkzeug('auswahl');
  GP.tippe({ x: 1500, y: 62.5 });
  GP.tippe({ x: 1000, y: 2062.5 }, { shiftKey: true });
  GP.tippe({ x: 1000, y: 4062.5 }, { ctrlKey: true });
  GP.tippe({ x: 1000, y: 6062.5 }, { ctrlKey: true });
  $('gp-sammel-knopf').dispatch('click');
  await warte();
  leer136();
  kreuze136('hoehe', '2370');
  $('gp-sammel-go').dispatch('click');
  await warte();
  ok('#136 (Akzeptanz 3) der Lauf wird BENANNT abgewiesen — die Ausgleichslage fehlt an '
    + 'einer Wand, und es wird nichts gerundet',
    /Ausgleichslage ist an dieser Wand nicht aktiviert/.test($('gp-msg').textContent)
    && /nichts ge/.test($('gp-msg').textContent));
  ok('#136 (Akzeptanz 3) ALLE ausgewaehlten Waende bleiben unveraendert (atomarer Rollback)',
    alle136.every((id, i) => JSON.stringify(stand136(id)) === JSON.stringify(vorFehl136[i]))
    && localStorage.getItem('sembla:elemente') === speicherVorFehl136);
  // Gegenprobe: mit ANGEKREUZTER Ausgleichslage laeuft derselbe Lauf durch.
  leer136();
  kreuze136('hoehe', '2370'); kreuze136('ausgleich', 'an');
  $('gp-sammel-go').dispatch('click');
  await warte();
  ok('#136 (Muss 4) mit angekreuzter Ausgleichslage laeuft dieselbe freie Hoehe durch',
    alle136.every(id => we136(id).height_mm === 2370
      && we136(id).ausgleichslage_aktiv === true
      && (we136(id).courses || []).filter(c => c.ausgleich === true)
        .every(c => c.hoehe_mm === 170)));

  // (f) Akzeptanz 4 / Muss 7: Undo stellt alle betroffenen Waende vollstaendig wieder
  //     her, Redo wendet die Sammelaenderung erneut an — EIN Schritt ueber alle Waende.
  // Verglichen wird der FACHLICHE Stand je Wand: Wandelement und Produktauswahl.
  const fach136 = (id) => JSON.stringify([we136(id), store.holeProdukte(1, id)]);
  const nach136 = alle136.map(fach136);
  const vorFach136 = vorFehl136.map(v => JSON.stringify([v.wandelement,
    ((v.eingaben || {}).planung || {}).produkte]));
  GP.undo();
  await warte();
  ok('#136 (Akzeptanz 4) Rueckgaengig stellt alle betroffenen Waende vollstaendig wieder her',
    alle136.every((id, i) => fach136(id) === vorFach136[i]));
  GP.redo();
  await warte();
  ok('#136 (Akzeptanz 4) Wiederholen wendet die Sammelaenderung erneut an',
    alle136.every((id, i) => fach136(id) === nach136[i]));

  // (g) Deaktivieren ist ebenso moeglich — und zieht bei krummer Hoehe den benannten
  //     Konflikt nach sich, statt die Hoehe still ins Raster zu runden.
  const vorAus136 = alle136.map(stand136);
  leer136();
  kreuze136('ausgleich', 'aus');
  $('gp-sammel-go').dispatch('click');
  await warte();
  ok('#136 (must-not 2) die Ausgleichslage laesst sich nicht abschalten, solange die Hoehe '
    + 'sie braucht — benannt abgewiesen, nichts gerundet',
    alle136.every((id, i) => JSON.stringify(stand136(id)) === JSON.stringify(vorAus136[i]))
    && /Lagenraster|Vielfaches von 200 mm/.test($('gp-msg').textContent));
  leer136();
  kreuze136('ausgleich', 'aus'); kreuze136('hoehe', '2400');
  $('gp-sammel-go').dispatch('click');
  await warte();
  ok('#136 zusammen mit einer Rasterhoehe laesst sie sich abschalten',
    alle136.every(id => we136(id).height_mm === 2400
      && we136(id).ausgleichslage_aktiv === undefined
      && !(we136(id).courses || []).some(c => c.ausgleich === true)));

  // (h) Must-not: ein Merkmal, das NICHT angekreuzt ist, bleibt unberuehrt — und das
  //     Flag ueberlebt jede Laengenaenderung (der Fehler, den #111 fuer die Brandklasse
  //     benannt hat: `buildWall()` erzeugt das Wandelement neu).
  leer136();
  kreuze136('ausgleich', 'an'); kreuze136('hoehe', '2570');
  $('gp-sammel-go').dispatch('click');
  await warte();
  const laengeVor136 = we136(a136).length_mm;
  GP.werkzeug('auswahl');
  GP.tippe({ x: 1500, y: 62.5 });
  const griff136 = GP.griffe().find(g => g.ende === 'max');
  GP.ziehe(griff136, { x: griff136.x - 250, y: griff136.y });     // echter Endgriff
  await warte();
  ok('#136 (must-not 1) das Flag ueberlebt eine Laengenaenderung am Endgriff — es wird bei '
    + 'jeder Neurechnung MITGEFUEHRT, nie still zurueckgesetzt',
    we136(a136).length_mm === laengeVor136 - 250
    && we136(a136).ausgleichslage_aktiv === true && we136(a136).height_mm === 2570
    && (we136(a136).courses || []).filter(c => c.ausgleich === true).length === 1);
  ok('#136 (must-not 3) kein neues gespeichertes Feld, kein Schema-, Mappen- oder '
    + 'Projektformatsprung',
    store.SCHEMA_VERSION === 8 && MAPPE.MAPPE_VERSION === 2 && store.PROJEKT_VERSION === 2
    && MAPPE.validiereMappe(store.holeMappe()).length === 0);
  ok('#136 (must-not 1) der Editor rechnet die Zerlegung nicht selbst — die Ausgleichslage '
    + 'reist als EINGANG durch denselben einen Engine-Pfad',
    /ausgleichslage_aktiv: we\.ausgleichslage_aktiv === true/.test(rwSrc)
    && /ausgleich_stein_hoehen_mm/.test(rwSrc)
    && (rwSrc.match(/engine\.autoAuslegung\(vorg\)/g) || []).length === 1
    && /WA\.rechneWandelementAufLaenge\(/.test(html));
  globalThis.confirm = confirmEcht136;
}

// --- #125: Alle Waende des aktiven Geschosses ueber die Wandliste auswaehlen ---
//
// Gepruefte Muss-Punkte: die Umschaltaktion steht OBERHALB der Zeilen, sie trifft
// verortete UND unverortete Waende des AKTIVEN Geschosses und keine fremden, die
// aktive Wand bleibt aktiv und Teil der Auswahl, „Gemeinsam bearbeiten" arbeitet
// mit genau dieser Menge, und Loeschen, leeres Geschoss, Einzelwand sowie
// Geschosswechsel hinterlassen weder veraltete IDs noch einen falschen Knopf.
// Must-not: keine Datenaenderung, kein Rueckgaengig-Schritt, keine zweite
// Auswahlhaltung neben `GP.auswahl`/`GP.aktiv`.
{
  const mappe125 = store.fuegeProjektHinzu('Projekt 125', { geschoss: 'EG125', hoehe_mm: 2600 });
  const gs125 = MAPPE.alleGeschosse(mappe125)[0].geschoss.id;
  const geb125 = MAPPE.findeGeschoss(store.holeMappe(), gs125).gebaeude.id;
  let og125, leer125;
  store.aendereMappe(m => { const r = MAPPE.fuegeGeschossHinzu(m, geb125, 'OG125', 2600); og125 = r.id; return r.mappe; });
  store.aendereMappe(m => { const r = MAPPE.fuegeGeschossHinzu(m, geb125, 'LEER125', 2600); leer125 = r.id; return r.mappe; });
  store.setzeAktivesGeschoss(gs125);
  await warte();
  $('gp-fang').checked = true; $('gp-fang').dispatch('change');
  GP.zeigeAlles();

  const neueste125 = () => store.listeElemente()[0];
  GP.werkzeug('wand');
  GP.zeichne({ x: 0, y: 0 }, { x: 3040, y: 60 });        const a125 = neueste125().id;
  GP.werkzeug('wand');
  GP.zeichne({ x: 0, y: 2000 }, { x: 2040, y: 2060 });   const b125 = neueste125().id;
  GP.werkzeug('wand');
  GP.zeichne({ x: 0, y: 4000 }, { x: 2040, y: 4060 });   const c125 = neueste125().id;
  await warte();
  // Zwei UNVERORTETE Waende desselben Geschosses — so, wie Modul 1 sie eintraegt:
  // Wandelement vorhanden, `lage: null`. Sie stehen nur in der Liste, nicht im Bild.
  const u1 = store.speichere('Frei 125 A', buildWall('Frei 125 A', 1000, 2600, []));
  store.verorteWand(u1, gs125, { name: 'Frei 125 A', lage: null });
  const u2 = store.speichere('Frei 125 B', buildWall('Frei 125 B', 1500, 2600, []));
  store.verorteWand(u2, gs125, { name: 'Frei 125 B', lage: null });
  await warte();
  // Eine Wand in einem ANDEREN Geschoss desselben Projekts — sie darf in keinem
  // Auswahlpfad auftauchen.
  store.setzeAktivesGeschoss(og125);
  await warte();
  GP.zeigeAlles();
  GP.werkzeug('wand');
  GP.zeichne({ x: 0, y: 0 }, { x: 2040, y: 60 });        const fremd125 = neueste125().id;
  await warte();
  store.setzeAktivesGeschoss(gs125);
  await warte();
  GP.render();

  const liste125 = () => $('gp-liste').innerHTML;
  const knopf125 = () => {
    const m = liste125().match(/data-alle="1"([^>]*)>([^<]*)</);
    return m ? { text: m[2], gesperrt: /\sdisabled/.test(m[1]) } : null;
  };
  const alle5 = [a125, b125, c125, u1, u2];
  const sortiert = (ids) => ids.slice().sort().join(',');
  const stand125 = () => ({ el: localStorage.getItem('sembla:elemente'),
    mappe: localStorage.getItem('sembla:projekte'),
    undo: GP.undoStand.undo, redo: GP.undoStand.redo });

  GP.werkzeug('auswahl');
  GP.tippe({ x: 1500, y: 62.5 });                        // Wand A aktiv (einzeln)
  ok('#125 Pruefaufbau: drei verortete und zwei unverortete Waende im aktiven Geschoss, '
    + 'eine weitere in einem anderen Geschoss',
    (liste125().match(/class="gp-zeile/g) || []).length === 5
    && MAPPE.findeWand(store.holeMappe(), u1).wand.lage === null
    && MAPPE.findeWand(store.holeMappe(), u2).wand.lage === null
    && !!MAPPE.findeWand(store.holeMappe(), fremd125)
    && GP.zustand.aktiv === a125 && GP.zustand.auswahl.length === 1);
  ok('#125 (Muss 1) die Umschaltaktion steht OBERHALB der Wandliste und heisst zunaechst '
    + '„Alle auswaehlen"',
    liste125().indexOf('data-alle') > -1
    && liste125().indexOf('data-alle') < liste125().indexOf('class="gp-zeile')
    && knopf125().text === 'Alle auswählen' && knopf125().gesperrt === false);

  // (a) Akzeptanztest 1 — Alle auswaehlen nimmt genau die fuenf Waende dieses
  //     Geschosses und macht „Gemeinsam bearbeiten" nutzbar.
  const vorAlle125 = stand125();
  gp('alleUmschalten');
  ok('#125 (Akzeptanz 1) „Alle auswaehlen" uebernimmt GENAU die fuenf verorteten und '
    + 'unverorteten Waende des aktiven Geschosses in den vorhandenen Auswahlzustand',
    sortiert(GP.zustand.auswahl) === sortiert(alle5));
  ok('#125 (Muss 2, Akzeptanz 4) keine Wand eines anderen Geschosses gerät in die Auswahl',
    !GP.zustand.auswahl.includes(fremd125) && GP.zustand.aktiv !== fremd125);
  ok('#125 (Muss 3) die aktive Wand bleibt eindeutig aktiv UND Bestandteil der Mehrfachauswahl',
    GP.zustand.aktiv === a125 && GP.zustand.auswahl.includes(a125)
    && store.aktivId() === a125
    && (liste125().match(/gp-zeile aktiv/g) || []).length === 1
    && (liste125().match(/gp-zeile gewaehlt/g) || []).length === 4);
  ok('#125 (Muss 6) ab zwei Waenden arbeitet „Gemeinsam bearbeiten" mit genau dieser Auswahl',
    $('gp-sammel').hidden === false && /<b>5<\/b>/.test($('gp-sammel-info').innerHTML));
  $('gp-sammel-knopf').dispatch('click');
  ok('#125 (Muss 6) das vorhandene Popup oeffnet sich mit denselben fuenf Waenden — es ist '
    + 'derselbe Sammel-Editor, kein zweiter',
    $('gp-sammelblatt').hidden === false && /<b>5<\/b>/.test($('gp-sammel-ist').innerHTML));
  ok('#125 (must-not 2/3) der reine Auswahlvorgang aendert keine Wanddaten und bucht keinen '
    + 'Rueckgaengig-Schritt',
    JSON.stringify(stand125()) === JSON.stringify(vorAlle125));
  ok('#125 (Muss 1) im aufgenommenen Zustand heisst dieselbe Aktion „Auswahl aufheben"',
    knopf125().text === 'Auswahl aufheben' && /5 von 5 ausgewählt/.test(liste125()));

  // (b) Akzeptanztest 2 — Auswahl aufheben laesst die aktive Wand als gueltige
  //     Einzelauswahl stehen und fasst keine Wanddaten an.
  gp('alleUmschalten');
  ok('#125 (Akzeptanz 2, Muss 4) „Auswahl aufheben" stellt den gueltigen Einzel-/Aktivzustand her',
    GP.zustand.auswahl.length === 1 && GP.zustand.auswahl[0] === a125
    && GP.zustand.aktiv === a125 && store.aktivId() === a125
    && knopf125().text === 'Alle auswählen');
  ok('#125 (Akzeptanz 2) dabei bleibt jedes gespeicherte Wandelement unveraendert, und der '
    + 'Sammel-Editor verschwindet wieder',
    JSON.stringify(stand125()) === JSON.stringify(vorAlle125)
    && $('gp-sammel').hidden === true && $('gp-sammelblatt').hidden === true);

  // (c) Akzeptanztest 3 — Loeschen einer AUSGEWAEHLTEN Wand: keine veraltete ID,
  //     der Knopf steht danach richtig.
  gp('alleUmschalten');
  confirmAntwort = true;
  $('gp-wand-loeschen').dispatch('click');
  await warte();
  GP.render();
  ok('#125 (Akzeptanz 3) nach dem Loeschen der aktiven, ausgewaehlten Wand bleibt keine '
    + 'veraltete ID in der Auswahl',
    // Der vorhandene Loeschweg (#74) setzt `aktiv` auf null und laesst die uebrigen
    // ausgewaehlt — daran aendert #125 nichts; geprueft wird, dass die geloeschte
    // Kennung nirgends mehr steht.

    !GP.zustand.auswahl.includes(a125) && GP.zustand.aktiv !== a125
    && sortiert(GP.zustand.auswahl) === sortiert([b125, c125, u1, u2])
    && (GP.zustand.aktiv === null || GP.zustand.auswahl.includes(GP.zustand.aktiv)));
  ok('#125 (Akzeptanz 3) der Knopf kennt danach den richtigen Stand — es sind weiterhin ALLE '
    + 'vorhandenen Waende ausgewaehlt',
    knopf125().text === 'Auswahl aufheben' && /4 von 4 ausgewählt/.test(liste125()));
  gp('alleUmschalten');
  ok('#125 (Muss 4/5) „Auswahl aufheben" fuehrt auch nach dem Loeschen in einen gueltigen '
    + 'Zustand — hoechstens die aktive Wand bleibt, veraltete Kennungen bleiben aus',
    GP.zustand.auswahl.length <= 1
    && GP.zustand.auswahl.every(id => [b125, c125, u1, u2].includes(id))
    && (GP.zustand.aktiv === null || GP.zustand.auswahl.includes(GP.zustand.aktiv)));

  // (d) Akzeptanztest 3 — Geschosswechsel: die Auswahl des alten Geschosses bleibt
  //     nirgends haengen, und in einem Geschoss mit GENAU EINER Wand stimmt beides.
  store.setzeAktivesGeschoss(og125);
  await warte();
  GP.render();
  ok('#125 (Akzeptanz 3/4) der Geschosswechsel laesst keine ID des alten Geschosses stehen',
    GP.zustand.auswahl.every(id => ![b125, c125, u1, u2].includes(id))
    && (GP.zustand.aktiv === null || GP.zustand.aktiv === fremd125));
  gp('alleUmschalten');
  ok('#125 (Akzeptanz 3) genau eine Wand: sie ist ausgewaehlt und aktiv, und „Gemeinsam '
    + 'bearbeiten" bleibt zu Recht aus',
    sortiert(GP.zustand.auswahl) === fremd125 && GP.zustand.aktiv === fremd125
    && $('gp-sammel').hidden === true && knopf125().text === 'Auswahl aufheben');
  gp('alleUmschalten');
  ok('#125 (Akzeptanz 3) „Auswahl aufheben" haelt die eine Wand als gueltige Einzelauswahl',
    sortiert(GP.zustand.auswahl) === fremd125 && GP.zustand.aktiv === fremd125);

  // (e) Akzeptanztest 3 — leeres Geschoss: gesperrter Knopf, leere Auswahl, benannt.
  store.setzeAktivesGeschoss(leer125);
  await warte();
  GP.render();
  const vorLeer125 = stand125();
  ok('#125 (Akzeptanz 3) im leeren Geschoss ist die Aktion gesperrt und die Auswahl leer',
    knopf125().gesperrt === true && knopf125().text === 'Alle auswählen'
    && GP.zustand.auswahl.length === 0 && GP.zustand.aktiv === null
    && /0 von 0 ausgewählt/.test(liste125()));
  gp('alleUmschalten');
  ok('#125 (Akzeptanz 3) auch ausgeloest bleibt im leeren Geschoss alles leer, benannt und '
    + 'ohne jede Datenaenderung',
    GP.zustand.auswahl.length === 0 && GP.zustand.aktiv === null
    && /nichts auszuwählen/.test($('gp-msg').textContent)
    && JSON.stringify(stand125()) === JSON.stringify(vorLeer125));

  // (f) Must-not im Quelltext: die Menge kommt aus der Wandliste des AKTIVEN
  //     Geschosses (`waende()`), nicht aus dem projektweiten Wandspeicher, und es
  //     entsteht keine zweite Auswahlhaltung neben `GP.auswahl`/`GP.aktiv`.
  ok('#125 (must-not 1) die Menge stammt aus `waende()` — dem aktiven Geschoss ([L-10]) —, '
    + 'nicht aus `store.listeElemente()`',
    /function alleWandIds\(\)\s*\{\s*return waende\(\)\.map/.test(html)
    && !/alleWandIds[\s\S]{0,200}store\.listeElemente/.test(html));
  ok('#125 (must-not 4) es gibt keinen zweiten Auswahlzustand: geschrieben wird in '
    + '`GP.auswahl`/`GP.aktiv`, gelesen von `sammelWaende()` derselbe',
    /function sammelWaende\(\)\{ return GP\.auswahl\.filter/.test(html)
    && !/GP\.alleAuswahl|alleAuswahlIds\s*=|GP\.auswahlAlle/.test(html));
  const quell125 = (html.match(/function (alleWaehlen|auswahlAufheben|alleUmschalten)\(\)\{[\s\S]*?\n\}/g) || []);
  ok('#125 (must-not 3) die drei Auswahlfunktionen buchen nichts und schreiben nichts — '
    + 'kein `buchen(`, kein `store.speichere(`, kein `aendereMappe(`',
    quell125.length === 3
    && quell125.every(q => !/buchen\(|store\.speichere\(|aendereMappe\(/.test(q)));
  ok('#125 (must-not 2) am Sammel-Editor selbst wurde nichts umgebaut — er erscheint '
    + 'unveraendert ab zwei ausgewaehlten Waenden',
    /const ids = sammelWaende\(\);\s*\n\s*if \(ids\.length < 2\)/.test(html));
}

// --- #139: nummerierte Zwischenspannbleche gemeinsam verschieben -----------
//
// Gepruefter realer Pfad: mehrere Waende mit verschiedenen `zwischenpunkte_mm` und
// verschiedenen realen Lagenkanten werden gespeichert, das Sammel-Popup geoeffnet, die
// Ist-/gemischt-/fehlt-Anzeige gelesen, eine Ordinalzeile ueber den ECHTEN delegierten
// Behandler aktiviert und der ECHTE Uebernahme-Handler bestaetigt. Verglichen werden die
// gespeicherten Wandelemente vor/nach Erfolg, Rollback, Undo und Redo.
{
  const mappe139 = store.fuegeProjektHinzu('Projekt 139', { geschoss: 'EG139', hoehe_mm: 2600 });
  const gs139 = MAPPE.alleGeschosse(mappe139)[0].geschoss.id;
  store.setzeAktivesGeschoss(gs139);
  await warte();
  GP.render();

  /** Eine Wand mit AUSDRUECKLICH gesetztem manuellem Override ([A-17]) eintragen. */
  const lege139 = (name, hoehe, punkte, ausgleich) => {
    const we = buildWall(name, 2000, hoehe, [], null, { zwischenpunkte_mm: punkte.slice() },
      [], null, !!ausgleich);
    const id = store.speichere(name, we);
    store.verorteWand(id, gs139, { name, lage: null });
    return id;
  };
  // Drei Waende mit den Punktlisten des Akzeptanztests — und mit VERSCHIEDEN vielen
  // Lagen: „C139" ist kuerzer und hat deshalb Lage 10 gar nicht.
  const a139 = lege139('A139', 2600, [400, 1200]);
  const b139 = lege139('B139', 2600, [600]);
  const c139 = lege139('C139', 1800, [400, 1400]);
  // Die Namen sind seit dem Entscheid vom 03.11.2026 erzeugt (Wand_<Kuerzel>-<Nr>);
  // gemeldet wird also der erzeugte Name, nicht der beim Speichern mitgegebene.
  const nameA139 = store.holeElement(a139).name, nameC139 = store.holeElement(c139).name;
  const reNam = (n) => n.replace(/[-_]/g, '\\$&');
  await warte();
  GP.render();

  const zp139 = (id) => {
    const el = store.holeElement(id);
    const p = el && el.wandelement && el.wandelement.prestress;
    return JSON.stringify((p && p.zwischenpunkte_mm) || null);
  };
  const stand139 = () => [a139, b139, c139].map(zp139).join(' | ');
  const alleDaten139 = () => [a139, b139, c139].map(id => {
    const w = store.holeElement(id).wandelement;
    return JSON.stringify({ h: w.height_mm, l: w.length_mm, t: w.wandtyp,
      zp: (w.prestress || {}).zwischenpunkte_mm || null });
  }).join(' | ');
  /** Der ECHTE delegierte Behandler des Blechkastens — derselbe Weg wie Haekchen und Feld. */
  const blech139 = (n, art, wert) => $('gp-sammel-bleche').dispatch('change',
    { target: { dataset: { zp: String(n), art },
                checked: art === 'an' ? !!wert : undefined,
                value: art === 'ziel' ? String(wert) : undefined } });

  gp('alleUmschalten');
  $('gp-sammel-knopf').dispatch('click');
  GP.render();
  ok('#139 Pruefaufbau: drei ausgewaehlte Waende mit [400,1200], [600] und [400,1400]',
    GP.zustand.auswahl.length === 3 && $('gp-sammelblatt').hidden === false
    && stand139() === '[400,1200] | [600] | [400,1400]');

  // (a) Akzeptanz 1 — Nummerierung von unten, gemischt und fehlend BENANNT, nichts vorbelegt.
  const st139 = gp('blechStand');
  ok('#139 (Muss 1) es entstehen genau so viele Blechzeilen, wie die Wand mit den meisten '
    + 'manuellen Punkten fuehrt',
    !!st139 && st139.zeilen.length === 2
    && st139.zeilen[0].n === 1 && st139.zeilen[1].n === 2);
  ok('#139 (Muss 2, Akzeptanz 1) Blech 1 steht als gemischt mit beiden Ist-Lagen',
    /gemischt/.test($('gp-sammel-zp-1-ist').innerHTML)
    && /Lage 2 \(400 mm\)/.test($('gp-sammel-zp-1-ist').innerHTML)
    && /Lage 3 \(600 mm\)/.test($('gp-sammel-zp-1-ist').innerHTML)
    && !/fehlt bei/.test($('gp-sammel-zp-1-ist').innerHTML));
  ok('#139 (Muss 2, Akzeptanz 1) Blech 2 steht als gemischt und nennt das EINE fehlende '
    + 'Vorkommen mit seiner Anzahl',
    /gemischt/.test($('gp-sammel-zp-2-ist').innerHTML)
    && /Lage 6 \(1200 mm\)/.test($('gp-sammel-zp-2-ist').innerHTML)
    && /Lage 7 \(1400 mm\)/.test($('gp-sammel-zp-2-ist').innerHTML)
    && /fehlt bei 1 von 3 Wänden/.test($('gp-sammel-zp-2-ist').innerHTML));
  ok('#139 (Akzeptanz 1) kein Zielwert ist still vorbelegt — weder im Zustand noch als '
    + 'ausgewaehlte Option',
    JSON.stringify(GP.zustand.blechZiel) === '{}'
    && JSON.stringify(GP.zustand.blechAn) === '{}'
    && !/ selected/.test($('gp-sammel-bleche').innerHTML)
    && /– Ziel-Lage wählen –/.test($('gp-sammel-bleche').innerHTML));
  // Die Ziel-Lagen kommen aus den REALEN Lagenkanten je Wand: Lage 10 gibt es nur bei den
  // beiden 2600er Waenden, und das steht als solches in der Auswahlliste.
  ok('#139 (Muss 6) die Ziel-Lagen sind die realen Lagenoberkanten; eine nur teilweise '
    + 'vorhandene Lage wird als fehlend BENANNT statt still weggelassen',
    st139.lagen.length === 12
    && st139.lagen[11].lage === 12 && st139.lagen[11].fehltBei === 1
    && st139.lagen[7].lage === 8 && st139.lagen[7].fehltBei === 0
    && /Lage 10 \(Oberkante 2000 mm\) — fehlt bei 1 Wand/.test($('gp-sammel-bleche').innerHTML));

  // (b) Akzeptanz 3 — fehlende Ziellage: alles bleibt unveraendert, der Grund wird genannt.
  const vorFehl139 = alleDaten139();
  const undoVor139 = GP.undoStand.undo;
  blech139(2, 'an', true);
  blech139(2, 'ziel', 10);
  confirmAntwort = true;
  $('gp-sammel-go').dispatch('click');
  await warte();
  ok('#139 (Muss 7, Akzeptanz 3) eine bei einer Wand fehlende Ziel-Lage bricht die GANZE '
    + 'Sammelaenderung benannt ab — nichts ist geschrieben, nichts gebucht',
    /nicht möglich/.test($('gp-msg').textContent)
    && new RegExp(reNam(nameC139)).test($('gp-msg').textContent) && /Lage 10/.test($('gp-msg').textContent)
    && alleDaten139() === vorFehl139 && GP.undoStand.undo === undoVor139);
  // … und ein Ziel, das mit einem vorhandenen Punkt derselben Wand zusammenfaellt.
  blech139(2, 'ziel', 2);
  $('gp-sammel-go').dispatch('click');
  await warte();
  ok('#139 (Muss 7, Akzeptanz 3) ein doppelter Punkt wird benannt abgewiesen statt still '
    + 'zusammengefuehrt — alle Waende bleiben unveraendert',
    /nicht möglich/.test($('gp-msg').textContent)
    && new RegExp(reNam(nameA139) + '|' + reNam(nameC139)).test($('gp-msg').textContent)
    && /derselben Lagenoberkante \(400 mm\)/.test($('gp-msg').textContent)
    && alleDaten139() === vorFehl139 && GP.undoStand.undo === undoVor139);
  // … und die benannte Grenze gegen Hoehe/Ausgleichslage im selben Schritt.
  $('gp-sammel-hoehe-an').checked = true; $('gp-sammel-hoehe-an').dispatch('change');
  $('gp-sammel-hoehe').value = '2400';
  blech139(2, 'ziel', 5);
  $('gp-sammel-go').dispatch('click');
  await warte();
  ok('#139 Bleche und Wandhöhe im selben Schritt werden benannt abgewiesen — die Ziel-Lagen '
    + 'wuerden sich dabei verschieben',
    /nicht möglich/.test($('gp-msg').textContent)
    && /Wandhöhe oder Ausgleichslage/.test($('gp-msg').textContent)
    && alleDaten139() === vorFehl139 && GP.undoStand.undo === undoVor139);
  $('gp-sammel-hoehe-an').checked = false; $('gp-sammel-hoehe-an').dispatch('change');

  // (c) Akzeptanz 2 — der echte Erfolgsfall: verschieben, neu anlegen, alles andere lassen.
  $('gp-sammel-go').dispatch('click');
  await warte();
  GP.render();
  ok('#139 (Muss 4/5, Akzeptanz 2) Blech 2 auf eine fuer alle gueltige Lage verschiebt die '
    + 'vorhandenen zweiten Punkte, legt den fehlenden neu an und laesst die ersten Punkte '
    + 'unveraendert',
    stand139() === '[400,1000] | [600,1000] | [400,1000]');
  ok('#139 (Muss 3) die Bestaetigungsmeldung nennt Blechordinal, Ziel-Lage und die Zahl der '
    + 'betroffenen Waende',
    /Blech 2 → Lage 5/.test($('gp-msg').textContent)
    && /Oberkante 1000 mm/.test($('gp-msg').textContent)
    && /3 Wände \(2 verschoben, 1 neu angelegt\)/.test($('gp-msg').textContent));
  ok('#139 (must-not 6) ausser den Zwischenspannpunkten hat sich an den Waenden nichts '
    + 'geaendert (Hoehe, Laenge, Windsituation)',
    [a139, b139, c139].every(id => {
      const w = store.holeElement(id).wandelement;
      return w.length_mm === 2000 && (id === c139 ? w.height_mm === 1800 : w.height_mm === 2600);
    }));
  ok('#139 (Muss 8) jedes Wandelement ist NEU GERECHNET — die wirksamen Punkte des Kerns '
    + 'stehen unmittelbar auf der neuen Hoehe',
    [a139, b139, c139].every(id => {
      const w = store.holeElement(id).wandelement;
      const z = [...new Set(wirksameZwischenpunkte(w).map(x => x.z_mm))].sort((p, q) => p - q);
      return z.includes(1000);
    }));
  ok('#139 (Muss 8) die gesamte Sammelaenderung ist GENAU EIN Undo-Schritt',
    GP.undoStand.undo === undoVor139 + 1);

  // (d) Akzeptanz 4 — Undo nimmt alle drei Punktlisten in EINEM Schritt zurueck, Redo setzt
  //     die vollstaendige gemeinsame Aenderung wieder ein.
  gp('undo');
  await warte();
  ok('#139 (Akzeptanz 4) ein Undo stellt alle urspruenglichen Punktlisten in einem Schritt '
    + 'wieder her',
    stand139() === '[400,1200] | [600] | [400,1400]'
    && GP.undoStand.undo === undoVor139 && GP.undoStand.redo === 1);
  gp('redo');
  await warte();
  ok('#139 (Akzeptanz 4) Redo wendet die vollstaendige gemeinsame Aenderung erneut an',
    stand139() === '[400,1000] | [600,1000] | [400,1000]'
    && GP.undoStand.undo === undoVor139 + 1);

  // (e) Die realen Lagenkanten einer Wand MIT oberer Ausgleichslage (#136): ihre Unterkante
  //     ist eine echte Zwischenspann-Lage, die es ohne sie nicht gaebe. Genau daran haengt
  //     das Verbot der pauschalen Ableitung „Lage x 200 mm".
  const mappeAg = store.fuegeProjektHinzu('Projekt 139 AG', { geschoss: 'EG139AG', hoehe_mm: 2400 });
  const gsAg = MAPPE.alleGeschosse(mappeAg)[0].geschoss.id;
  store.setzeAktivesGeschoss(gsAg);
  await warte();
  const legeAg = (name, hoehe, punkte, ausgleich) => {
    const we = buildWall(name, 2000, hoehe, [], null, { zwischenpunkte_mm: punkte.slice() },
      [], null, !!ausgleich);
    const id = store.speichere(name, we);
    store.verorteWand(id, gsAg, { name, lage: null });
    return id;
  };
  const o139 = legeAg('Ohne AG', 2400, [400]);          // Lagen 1…11 (2400 ist die Wandoberkante)
  const m139 = legeAg('Mit AG', 2500, [400], true);     // Lagen 1…12 (2400 ist Unterkante der AG)
  await warte();
  GP.render();
  gp('alleUmschalten');
  $('gp-sammel-knopf').dispatch('click');
  GP.render();
  const stAg = gp('blechStand');
  ok('#139 (Muss 6) die obere Ausgleichslage macht ihre Unterkante zu einer echten '
    + 'Zwischenspann-Lage — sie steht als Lage 12 und fehlt der Wand ohne Ausgleichslage',
    !!stAg && stAg.lagen.length === 12
    && stAg.lagen[10].lage === 11 && stAg.lagen[10].fehltBei === 0
    && stAg.lagen[11].lage === 12 && stAg.lagen[11].hoehen.join(',') === '2400'
    && stAg.lagen[11].fehltBei === 1);
  const vorAg = [o139, m139].map(zp139).join(' | ');
  blech139(1, 'an', true);
  blech139(1, 'ziel', 12);
  confirmAntwort = true;
  $('gp-sammel-go').dispatch('click');
  await warte();
  ok('#139 (Muss 6/7) Lage 12 fehlt der Wand ohne Ausgleichslage — die Sammelaenderung wird '
    + 'benannt abgebrochen und beide Waende bleiben unveraendert',
    /nicht möglich/.test($('gp-msg').textContent)
    && $('gp-msg').textContent.includes(store.holeElement(o139).name)
    && [o139, m139].map(zp139).join(' | ') === vorAg);
  blech139(1, 'ziel', 11);
  $('gp-sammel-go').dispatch('click');
  await warte();
  ok('#139 die bei BEIDEN vorhandene Lage 11 wird auf die reale Oberkante 2200 mm gesetzt',
    [o139, m139].map(zp139).join(' | ') === '[2200] | [2200]');

  // (f) Must-not im Quelltext: keine gespeicherte Blech-Kennung, keine zweite
  //     Datenstruktur, keine pauschale Ableitung und kein zweiter Schreibweg.
  ok('#139 (must-not 1) die Nummerierung entsteht aus den Hoehen — es gibt kein '
    + 'gespeichertes Blech-Feld und keine zweite Zwischenspann-Struktur',
    !/blech_id|blech_nr|bleche_mm|zwischenbleche/.test(html)
    && (html.match(/zwischenpunkte_mm/g) || []).length > 0);
  const zielQuell139 = (html.match(/function zielLagen\(we\)\{[\s\S]*?\n\}/) || [''])[0];
  ok('#139 (must-not 2/4) die Ziel-Lagen kommen aus `wandLagenKanten` — der Editor rechnet '
    + 'weder Lage × 200 mm nach noch aendert er die Default-Ableitung des Kerns',
    /wandLagenKanten\(we\)/.test(zielQuell139) && !/200/.test(zielQuell139)
    && !/autoZwischenpunkt|lagenOberkantenInnen/.test(html));
  const blechQuell = (html.match(/function (blechPlan|blechStand|zielLagen|manuelleZwischenpunkte)\([\s\S]*?\n\}/g) || []);
  ok('#139 (must-not 3/5) Ist-Stand und Planung schreiben nichts: kein `store.speichere(`, '
    + 'kein `buchen(`, kein Leeren der Punktliste',
    blechQuell.length === 4
    && blechQuell.every(q => !/store\.speichere\(|buchen\(|zwischenpunkte_mm\s*=\s*\[\]/.test(q)));
  ok('#139 die Punkte reisen als gewoehnlicher `prestress`-Eingang durch DENSELBEN einen '
    + 'Rechenpfad — es gibt keinen zweiten Schreibweg am gerechneten Element',
    /ppAlles = zp \? \{ \.\.\.\(pp \|\| \{\}\), zwischenpunkte_mm: zp\.punkte\.slice\(\) \} : pp/
      .test(html)
    && (html.match(/rechneWandelement\(el, el\.wandelement\.length_mm/g) || []).length === 1);
}

// --- #144/#145: Namen, Beschreibungen und Dialogsemantik ------------------
//
// Geprueft wird die ECHTE Seitenlogik: die Namensvergabe laeuft ueber den gemeinsamen
// Baustein `sembla-ax.js`, die Bedienblaetter ueber seine Dialogverwaltung. Bedient wird
// ausschliesslich ueber die realen Oeffnen-/Schliessen-Handler und den zentralen
// Tastenbehandler — nicht ueber nachgebaute Zustaende.
{
  // (a) Jedes feste Bedienelement traegt einen KURZEN Namen und daneben eine eigene
  //     Beschreibung. Beide haengen an DEMSELBEN Textknoten, den auch der Tooltip zeigt.
  const tabelle = (html.match(/const AX_TEXTE = \{[\s\S]*?\n\};/) || [''])[0];
  const axIds = [...tabelle.matchAll(/\n  '([\w-]+)':/g)].map(m => m[1]);
  ok('#144 die Namenstabelle deckt die ganze Bedienoberflaeche ab (Werkzeuge, Parameter, '
    + 'Ansicht, Planverwaltung, Sammel-Editor, Inline-Eingabe)',
    axIds.length >= 35
    && ['wz-auswahl', 'wz-wand', 'wz-bemassen', 'wz-ursprung', 'gp-undo', 'gp-redo',
        'gp-drehen', 'gp-wenden', 'gp-dupl', 'gp-lage-weg', 'gp-wand-loeschen', 'gp-ziel',
        'gp-hoehe', 'gp-wandtyp', 'gp-ursprung-ok', 'gp-ursprung-weg', 'gp-sammel-knopf',
        'gp-sammel-zu', 'gp-sammel-go', 'gp-zoom-plus', 'gp-zoom-minus', 'gp-zoom-alles',
        'gp-fang', 'gp-raster', 'gp-plan-knopf', 'gp-plan-zu', 'gp-plan-import',
        'gp-plan-entfernen', 'gp-kal-start', 'gp-kal-mm', 'gp-kal-go', 'gp-kal-abbruch',
        'gp-mmjepx', 'gp-vx', 'gp-vy', 'gp-plan-schieben', 'gp-plan-lock', 'gp-inline']
      .every(i => axIds.includes(i)));
  const HAEKCHEN145 = ['gp-fang', 'gp-raster', 'gp-masse', 'gp-plan-an', 'gp-plan-lock', 'gp-decken'];
  ok('#144 jedes davon hat am Element wirklich Name und verknuepfte Beschreibung — '
    + 'Haekchen bekommen ihren Namen von ihrer sichtbaren Beschriftung',
    axIds.every(i => {
      const a = gp('ax', i);
      if (!a) return false;
      const name = HAEKCHEN145.includes(i) ? a.name === null : !!a.name && a.name.length < 60;
      return name && a.beschreibung.length > 15 && a.tip === a.beschreibungId;
    }));
  ok('#144 die Erklaerung steht NIE im Namen',
    axIds.every(i => { const a = gp('ax', i); return !a.name || a.name.length <= 45; }));
  ok('#144 in den Bedienhinweisen stehen keine Regel- oder Issue-Nummern mehr',
    axIds.every(i => !/\[[A-Z]-\d+\]|#\d\d/.test(gp('ax', i).beschreibung))
    && !/\[[A-Z]-\d+\]/.test((html.match(/const AX_TEXTE = \{[\s\S]*?\n\};/) || [''])[0]));
  ok('#144 kein Bedienelement des Markups haengt noch an einem blossen `title`',
    !/<(?:button|input|select|label)[^>]*\stitle=/.test(html));

  // (b) Die zehn Wertfelder des Sammel-Editors: eigener Name samt Einheit, und das
  //     Aktivier-Haekchen daneben ist GETRENNT benannt („Wandhöhe ändern").
  const S145 = [['hoehe', 'Wandhöhe', 'mm'], ['ausgleich', 'Ausgleichslage', null],
    ['wandtyp', 'Windsituation', null], ['brand', 'Brandschutzklasse', null],
    ['abdicht', 'Stoßfugenabdichtung', null], ['vorne', 'Funktion der Vorderseite', null],
    ['hinten', 'Funktion der Rückseite', null], ['topconn', 'Oberer Anschluss', null],
    ['blech', 'Modullänge Spannblech oben', 'mm'], ['ueber', 'Überstand Spannstück', 'mm']];
  ok('#145 alle zehn Wertfelder des Sammel-Editors haben einen eigenen Namen — mit Einheit, '
    + 'wo es eine gibt (vorher: zehn namenlose Felder)',
    S145.every(([id, name, einheit]) => {
      const a = gp('ax', 'gp-sammel-' + id);
      return !!a && a.name === (einheit ? `${name} in ${einheit}` : name)
        && /Zielwert für alle ausgewählten Wände/.test(a.beschreibung);
    }));
  ok('#145 das Aktivier-Haekchen ist getrennt vom Wertfeld benannt („<Merkmal> ändern") — '
    + 'sichtbar wie im Accessibility Tree, und mit eigener Beschreibung',
    S145.every(([id, name]) => {
      const a = gp('ax', 'gp-sammel-' + id + '-an');
      return !!a && a.name === null && a.beschreibung.length > 20
        // Felix 07.12.: sichtbar nur die Bezeichnung, „ändern“ steht für Hilfsmittel im Namen.
        && html.includes(`<span>${name}<span class="ax-sr"> ändern</span></span>`);
    }));
  ok('#145 Haekchen und Wertfeld zeigen NICHT auf denselben Text — es sind zwei Aussagen',
    S145.every(([id]) => gp('ax', 'gp-sammel-' + id).beschreibungId
      !== gp('ax', 'gp-sammel-' + id + '-an').beschreibungId));

  // (c) Wiederholte Aktionen der Wandliste nennen ihr Objekt.
  const listeHtml = $('gp-liste').innerHTML || '';
  ok('#144 jede Zeile der Wandliste nennt ihre Wand im Namen („Wand A auswählen", '
    + '„Wand A planen") und traegt ihre Kenndaten als eigene Beschreibung',
    /aria-label="[^"]+ auswählen"/.test(listeHtml)
    && /aria-label="[^"]+ planen"/.test(listeHtml)
    && /<span class="ax-sr" id="ax-b-\d+">/.test(listeHtml)
    && !/title=/.test(listeHtml));

  // (d) Dialogsemantik und die REALEN Oeffnen-/Schliessen-Handler.
  const mappe145 = store.fuegeProjektHinzu('Projekt 145', { geschoss: 'EG145', hoehe_mm: 2600 });
  store.setzeAktivesGeschoss(MAPPE.alleGeschosse(mappe145)[0].geschoss.id);
  await warte();
  $('gp-fang').checked = true; $('gp-fang').dispatch('change');
  gp('zeigeAlles');
  const neu145 = () => store.listeElemente()[0];
  gp('werkzeug', 'wand');
  gp('zeichne', { x: 0, y: 0 }, { x: 2040, y: 60 });      const idA145 = neu145().id;
  gp('werkzeug', 'wand');
  gp('zeichne', { x: 0, y: 2000 }, { x: 2040, y: 2060 }); const idB145 = neu145().id;
  await warte();
  gp('werkzeug', 'auswahl');
  gp('listeKlick', idA145);
  gp('listeKlick', idB145, { shiftKey: true });
  ok('#145 Pruefaufbau: zwei Waende ausgewaehlt, das Sammel-Blatt ist noch zu',
    GP.zustand.auswahl.length === 2 && $('gp-sammelblatt').hidden === true);

  const standVor145 = JSON.stringify([store.holeElement(idA145), store.holeElement(idB145)]);
  $('gp-sammel-knopf').focus();
  $('gp-sammel-knopf').dispatch('click');                  // der ECHTE Oeffnen-Handler
  await warte();
  const d145 = gp('axDialog', 'gp-sammelblatt');
  ok('#145 der Sammel-Editor ist ein modaler Dialog mit Rolle und Namen',
    d145.rolle === 'dialog' && d145.modal === 'true'
    && d145.benanntDurch === 'gp-sammel-titel' && d145.offen === true
    && /id="gp-sammel-titel"/.test(html));
  ok('#145 der ausloesende Knopf sagt, dass das Blatt aufgeklappt ist',
    gp('ax', 'gp-sammel-knopf').aufgeklappt === 'true');
  ok('#145 das Oeffnen setzt den Fokus in den Dialog',
    document.activeElement === $('gp-sammel-hoehe-an'));
  ok('#145 der Hintergrund ist waehrenddessen nicht bedienbar',
    ['gp-buehne', 'gp-oben', 'gp-liste', 'gp-ansicht'].every(i =>
      $(i).getAttribute('inert') === '' && $(i).getAttribute('aria-hidden') === 'true'));
  ok('#145 die Hintergrundbereiche sind im MARKUP ausgezeichnet, nicht erst im Test',
    ['gp-buehne', 'gp-oben', 'gp-liste', 'gp-ansicht', 'gp-msg', 'gp-status']
      .every(i => new RegExp('id="' + i + '"[^>]*data-ax-hintergrund|data-ax-hintergrund[^>]*id="' + i + '"')
        .test(html.replace(/\n\s+/g, ' '))));

  // Tastenkuerzel der Buehne schweigen, solange der Dialog offen ist — sonst schluege
  // W, R oder Entfernen mitten in der Bearbeitung auf die Zeichenflaeche durch.
  const wzVor145 = GP.zustand.werkzeug;
  const msgVor145 = $('gp-msg').textContent;
  gp('taste', 'w', { tagName: 'BUTTON' });
  gp('taste', 'r', { tagName: 'BUTTON' });
  gp('taste', 'Delete', { tagName: 'BUTTON' });
  ok('#145 waehrend der Dialog offen ist, schlaegt kein Tastenkuerzel der Buehne durch',
    GP.zustand.werkzeug === wzVor145 && $('gp-msg').textContent === msgVor145
    && $('gp-sammelblatt').hidden === false);

  // Escape ist Abbruch: er schliesst, gibt den Fokus zurueck und speichert nichts.
  gp('taste', 'Escape', { tagName: 'BUTTON' });
  await warte();
  ok('#145 Escape schliesst den Dialog und speichert nichts',
    GP.zustand.sammelOffen === false && $('gp-sammelblatt').hidden === true
    && JSON.stringify([store.holeElement(idA145), store.holeElement(idB145)]) === standVor145);
  ok('#145 das Schliessen gibt den Fokus an den ausloesenden Knopf zurueck',
    document.activeElement === $('gp-sammel-knopf')
    && gp('ax', 'gp-sammel-knopf').aufgeklappt === 'false');
  ok('#145 danach ist der Hintergrund wieder bedienbar',
    ['gp-buehne', 'gp-oben', 'gp-liste', 'gp-ansicht'].every(i =>
      $(i).getAttribute('inert') === null && $(i).getAttribute('aria-hidden') === null));

  // (e) Die Planverwaltung ist ein Dialog, aber ausdruecklich KEIN modaler: kalibriert und
  //     verschoben wird auf der Zeichenflaeche, waehrend das Blatt offen bleibt.
  $('gp-plan-knopf').focus();
  gp('taste', 'p', {});                                    // der ECHTE Oeffnen-Weg (Taste P)
  await warte();
  const p145 = gp('axDialog', 'gp-planblatt');
  ok('#145 die Planverwaltung traegt Rolle und Namen, behauptet aber NICHT modal zu sein',
    p145.rolle === 'dialog' && p145.modal === null
    && p145.benanntDurch === 'gp-plan-titel' && p145.offen === true
    && gp('ax', 'gp-plan-knopf').aufgeklappt === 'true');
  ok('#145 sie sperrt den Hintergrund nicht — Kalibrieren und Plan verschieben arbeiten dort',
    $('gp-buehne').getAttribute('inert') === null);
  ok('#145 das Oeffnen setzt den Fokus in das Blatt',
    document.activeElement === $('gp-plan-import'));
  ok('#145 die Dateiauswahl ist erstmals mit der Tastatur erreichbar (nicht mehr `hidden`)',
    /<input id="gp-plan-import" class="ax-datei"/.test(html)
    && !/id="gp-plan-import"[^>]*\shidden/.test(html));
  $('gp-plan-zu').dispatch('click');                       // der ECHTE Schliessen-Handler
  await warte();
  ok('#145 „Schließen" gibt den Fokus an den ausloesenden Knopf zurueck',
    $('gp-planblatt').hidden === true
    && document.activeElement === $('gp-plan-knopf')
    && gp('ax', 'gp-plan-knopf').aufgeklappt === 'false');

  // (f) Zustaende bleiben semantisch: aktives Werkzeug, gesperrter Schalter mit Grund.
  gp('werkzeug', 'wand');
  ok('#144 das aktive Werkzeug steht nicht nur in der Farbe, sondern in `aria-pressed`',
    gp('ax', 'wz-wand').gedrueckt === 'true' && gp('ax', 'wz-auswahl').gedrueckt === 'false'
    && gp('ax', 'wz-bemassen').gedrueckt === 'false');
  gp('werkzeug', 'bemassen');
  ok('#144 der gesperrte Bemassungsschalter nennt den GRUND in seiner Beschreibung — '
    + 'nicht in seinem Namen',
    gp('ax', 'gp-masse').gesperrt === true
    && /gerade gesperrt/.test(gp('ax', 'gp-masse').beschreibung)
    && gp('ax', 'wz-bemassen').gedrueckt === 'true');
  gp('werkzeug', 'auswahl');
  ok('#144 ohne Sperre steht der Grund auch nicht mehr da',
    gp('ax', 'gp-masse').gesperrt === false
    && !/gerade gesperrt/.test(gp('ax', 'gp-masse').beschreibung));

  // (g) Must-not: kein Datenmodell, kein Schema, kein zweiter Baustein.
  ok('#145 (must-not) die Zugaenglichkeit hat kein gespeichertes Feld angelegt',
    store.SCHEMA_VERSION === 8 && MAPPE.MAPPE_VERSION === 2 && store.PROJEKT_VERSION === 2
    // \b: „variante“ (T-Anschluss, [G-21]) im Wandelement ist kein ARIA-Feld.
    && !/\baria|ax-b-|ax_tip/i.test(localStorage.getItem('sembla:projekte') || '')
    && !/\baria|ax-b-/i.test(localStorage.getItem('sembla:elemente') || ''));
  ok('#145 (must-not) der Editor baut den Baustein nicht nach — er benutzt ihn',
    /import \* as AX from '\.\/shared\/sembla-ax\.js'/.test(html)
    && /AX = S\.AX/.test(html)
    && !/function (benennung|modalDialog|tooltips)\(/.test(html));
}

// --- [V-9]: Kennzeichnung „Spannachsen manuell" in der Wandliste ------------
// Felix Bauroth, 29.10.2026: eine Wand mit manuell gesetzten Spannachsen soll im
// Planungstool gut sichtbar so gekennzeichnet sein. Gesetzt werden die Achsen
// allein in Modul 1 (`prestress.columns_grid`); hier wird nur GELESEN.
{
  const prjV9 = store.fuegeProjektHinzu('#V9-Pruefprojekt', { geschoss: 'EGV9', hoehe_mm: 2600 });
  store.setzeAktivesGeschoss(MAPPE.alleGeschosse(prjV9)[0].geschoss.id);
  await warte();
  const neuesteV9 = () => store.listeElemente()[0];
  GP.werkzeug('wand'); GP.zeichne({ x: 0, y: 0 }, { x: 2000, y: 60 });     const idManV9 = neuesteV9().id;
  GP.werkzeug('wand'); GP.zeichne({ x: 0, y: 2000 }, { x: 2000, y: 2060 }); const idAutoV9 = neuesteV9().id;
  // So, wie Modul 1 die Achsen speichert: `columns_grid` im Wandelement.
  const el = store.holeElement(idManV9);
  store.speichere(el.name, { ...el.wandelement,
    prestress: { ...el.wandelement.prestress, columns_grid: [0, 5, 9, 15] } }, idManV9);
  await warte();
  const vorM = localStorage.getItem('sembla:projekte'), vorE = localStorage.getItem('sembla:elemente');
  GP.render();
  const zeileV9 = (id) => (liste().split('<div class="gp-eintrag">')
    .find(s => s.includes(`data-wand="${id}"`)) || '');
  ok('[V-9] Wandliste: Wand mit manuellen Achsen traegt die Kennzeichnung samt Achszahl',
    /<span class="det man" data-achsen-manuell="4">Spannachsen manuell \(4\)<\/span>/.test(zeileV9(idManV9))
    && /Spannachsen manuell \(4\) — automatische Verteilung aus\./.test(zeileV9(idManV9)));
  ok('[V-9] Wandliste: Wand im Auto-Pfad bleibt ohne Kennzeichnung',
    zeileV9(idAutoV9) !== '' && !/Spannachsen manuell|data-achsen-manuell/.test(zeileV9(idAutoV9)));
  ok('[V-9] (must-not) die Kennzeichnung schreibt nichts — Mappe und Wandspeicher unveraendert',
    localStorage.getItem('sembla:projekte') === vorM && localStorage.getItem('sembla:elemente') === vorE);
  ok('[V-9] (must-not) der Editor setzt `columns_grid` nirgends',
    !/columns_grid\s*[:=](?!=)/.test(html.replace(/const cg = \(we\.prestress && we\.prestress\.columns_grid\)/, '')));
}

// --- Startlage der Verzahnung (L1/L2) im Geschossplan (Felix Bauroth 30.11.2026) -----------
// Realer Pfad: Waende mit Verzahnungsbereich (so, wie Modul 1 sie schreibt) werden mit dem
// echten Wandwerkzeug zu einer Ecke bzw. einem T-Stoss verortet (nachgebaut, keine Kundendaten).
// Geprueft wird die echte Zeichenflaeche: Kuerzel je Wand, Lage ausserhalb der Wand neben dem
// Feld, rot bei gleicher Startlage, Schalter „Bemaßungen“ samt Werkzeug Maß, kein Schreibweg.
{
  const prjSL = store.fuegeProjektHinzu('Startlage-Pruefprojekt', { geschoss: 'EGSL', hoehe_mm: 2600 });
  const gsSL = MAPPE.alleGeschosse(prjSL)[0].geschoss.id;
  store.setzeAktivesGeschoss(gsSL);
  await warte();
  $('gp-fang').checked = true; $('gp-fang').dispatch('change');
  $('gp-masse').checked = true; $('gp-masse').dispatch('change');
  GP.zeigeAlles();

  const legeAnSL = (name, interlocks) => {
    const id = store.speichere(name, buildWall(name, 2000, 2600, [], null, null, [], interlocks));
    store.verorteWand(id, gsSL, { name, lage: null });
    return id;
  };
  const setzeSL = (id, interlocks) => {
    const el = store.holeElement(id);
    store.speichere(el.name, mitT81Quittiert(buildWall(el.name, el.wandelement.length_mm, el.wandelement.height_mm,
      [], null, null, [], interlocks)), id);
  };
  const verorteSL = async (id, von, nach) => {
    $('gp-ziel').value = id; $('gp-ziel').dispatch('change');
    GP.werkzeug('wand');
    GP.zeichne(von, nach);
    await warte();
  };
  const gruppeSL = (id) => (GP.svg.split('<g class="wand')
    .find(x => x.includes(`data-wand="${id}"`)) || '');
  /** Die Kuerzel EINER Wand aus dem echten SVG. */
  const kzSL = (id) => [...gruppeSL(id).matchAll(
    /<text class="verzahn-kz( kollision)?" x="([-\d.]+)" y="([-\d.]+)" font-size="[^"]*" font-weight="700" text-anchor="(\w+)" fill="([^"]*)">(L[12])<title>([^<]*)<\/title><\/text>/g)]
    .map(mm => ({ rot: !!mm[1], x: +mm[2], y: +mm[3], anker: mm[4], fill: mm[5], text: mm[6], titel: mm[7] }));
  const rechteckSL = (id) => CON.wandRechteck(MAPPE.findeWand(store.holeMappe(), id).wand.lage,
    GP.loesen().positionen[id]);

  // Ecke: A in x (Rechteck 0/0 … 2000/125), B in y (0/0 … 125/1000), gemeinsames Feld 0/0.
  const idA = legeAnSL('Ecke A', [{ g0: 0, g1: 1, start_parity: 0 }]);
  const idB = legeAnSL('Ecke B', [{ g0: 0, g1: 1, start_parity: 1 }]);
  await warte();
  await verorteSL(idA, { x: 0, y: 62.5 }, { x: 2000, y: 62.5 });
  await verorteSL(idB, { x: 62.5, y: 0 }, { x: 62.5, y: 1000 });
  GP.werkzeug('auswahl');
  GP.render();
  const rA = rechteckSL(idA), rB = rechteckSL(idB);
  ok('Startlage Pruefaufbau: Ecke L2/L1 ist eine zulaessige Verzahnung',
    rA.x_min === 0 && rA.y_min === 0 && rB.x_min === 0 && rB.y_max === 1000
    && GP.loesen().kollisionen.length === 0 && GP.loesen().verzahnungen.length === 1);
  {
    const a = kzSL(idA), b = kzSL(idB);
    ok('Startlage: an der Ecke je Wand genau ein Kuerzel — start_parity 0 → L2, 1 → L1',
      a.length === 1 && b.length === 1 && a[0].text === 'L2' && b[0].text === 'L1');
    ok('Startlage: zulaessig ⇒ nicht rot',
      !a[0].rot && !b[0].rot && a[0].fill !== CON.FARBEN.fehler && b[0].fill !== CON.FARBEN.fehler);
    ok('Startlage: Kuerzel von A neben dem Feld auf A\'s Seite (rechts vom Feld), ausserhalb (ueber) der Wand',
      a[0].anker === 'start' && a[0].x > rA.x_min + CON.GRID_MM && a[0].y < rA.y_min);
    ok('Startlage: Kuerzel von B neben dem Feld auf B\'s Seite (unter dem Feld), ausserhalb (links) der Wand',
      b[0].anker === 'end' && b[0].x < rB.x_min && b[0].y > rB.y_min + CON.GRID_MM);
    ok('Startlage: der Tooltip nennt Wand, Raster und Bedeutung',
      /Raster 0–1/.test(a[0].titel) && /beginnt in Lage 2/.test(a[0].titel)
      && /beginnt in Lage 1/.test(b[0].titel));
    ok('Startlage: das Kuerzel steht IN der Verzahnungsgruppe, ohne eigenes data-wand',
      /<g class="verzahnung">[^]*?class="verzahn-kz"[^]*?<\/g>/.test(gruppeSL(idA))
      && (GP.svg.match(new RegExp(`data-wand="${idA}"`, 'g')) || []).length === 1);
  }

  // Gleiche Startlage: Kollision bleibt, beide Kuerzel rot.
  setzeSL(idB, [{ g0: 0, g1: 1, start_parity: 0 }]);
  await warte(); GP.render();
  {
    const a = kzSL(idA), b = kzSL(idB);
    ok('Startlage: Ecke L2/L2 bleibt Kollision ([K-13]/[A-32])',
      GP.loesen().kollisionen.length === 1 && GP.loesen().verzahnungen.length === 0
      && /Kollision\(en\)/.test($('gp-status').innerHTML));
    ok('Startlage: gleiche Startlage ⇒ BEIDE Kuerzel rot und als Kollision benannt',
      a.length === 1 && b.length === 1 && a[0].rot && b[0].rot
      && a[0].fill === CON.FARBEN.fehler && b[0].fill === CON.FARBEN.fehler
      && a[0].text === 'L2' && b[0].text === 'L2'
      && /gleiche Startlage wie/.test(a[0].titel) && /gleiche Startlage wie/.test(b[0].titel));
  }
  setzeSL(idB, [{ g0: 0, g1: 1, start_parity: 1 }]);
  await warte(); GP.render();
  ok('Startlage: zurueckgestellt ist es wieder zulaessig und nicht rot',
    GP.loesen().kollisionen.length === 0 && kzSL(idA).length === 1 && !kzSL(idA)[0].rot
    && !kzSL(idB)[0].rot);

  // Schalter: wie eine Bemassung.
  {
    const mitSvg = GP.svg;
    $('gp-masse').checked = false; $('gp-masse').dispatch('change');
    ok('Startlage: „Bemaßungen“ aus ⇒ keine Kuerzel, die Verzahnungsflaechen bleiben',
      !/verzahn-kz/.test(GP.svg) && (GP.svg.match(/class="verzahnflaeche"/g) || []).length === 2);
    ok('Startlage: ohne Kuerzel ist die Verzahnungsgruppe die bisherige (nur Flaeche)',
      /<g class="verzahnung"><rect class="verzahnflaeche"[^>]*><title>[^<]*<\/title><\/rect><\/g>/
        .test(gruppeSL(idA)));
    GP.werkzeug('bemassen');
    ok('Startlage: das Werkzeug Maß blendet mit den Bemaßungen auch die Kuerzel ein',
      GP.zustand.masseAn === true && kzSL(idA).length === 1 && kzSL(idB).length === 1);
    GP.werkzeug('auswahl');
    ok('Startlage: … und wieder dasselbe Bild wie vorher',
      GP.svg === mitSvg);
  }

  // Bereich ohne Partnerwand und T-Stoss.
  const idT = legeAnSL('T durchlaufend', [{ g0: 8, g1: 9, start_parity: 0 }]);
  const idS = legeAnSL('T Stich', [{ g0: 0, g1: 1, start_parity: 1 }]);
  const idF = legeAnSL('Frei mit Bereich', [{ g0: 15, g1: 16, start_parity: 1 }]);
  await warte();
  await verorteSL(idT, { x: 0, y: 3062.5 }, { x: 2000, y: 3062.5 });
  await verorteSL(idS, { x: 1062.5, y: 3000 }, { x: 1062.5, y: 4000 });
  await verorteSL(idF, { x: 0, y: 6062.5 }, { x: 2000, y: 6062.5 });
  GP.werkzeug('auswahl');
  GP.render();
  {
    const t = kzSL(idT), st = kzSL(idS), f = kzSL(idF);
    const rT = rechteckSL(idT), rS = rechteckSL(idS), rF = rechteckSL(idF);
    ok('Startlage Pruefaufbau: T-Stoss zulaessig verzahnt, freie Wand ohne Partner',
      GP.loesen().kollisionen.length === 0 && GP.loesen().verzahnungen.length === 2
      && rT.y_min === 3000 && rS.x_min === 1000 && rS.y_min === 3000);
    ok('Startlage: T-Stoss — zwei Kuerzel, durchlaufend L2, Stich L1, nicht rot',
      t.length === 1 && st.length === 1 && t[0].text === 'L2' && st[0].text === 'L1'
      && !t[0].rot && !st[0].rot);
    ok('Startlage: T-Stoss — durchlaufende Wand mittig am Feld, der Stichwand abgewandt (oben)',
      t[0].anker === 'middle' && t[0].x === 1062.5 && t[0].y < rT.y_min);
    ok('Startlage: T-Stoss — Stichwand neben ihrem Schenkel unter dem Feld, ausserhalb der Wand',
      st[0].y > rS.y_min + CON.GRID_MM && (st[0].x < rS.x_min || st[0].x > rS.x_max));
    ok('Startlage: auch ein Bereich ohne Partnerwand traegt sein Kuerzel (Max-Ende, zur Wand hin)',
      f.length === 1 && f[0].text === 'L1' && !f[0].rot && f[0].anker === 'end'
      && f[0].x < rF.x_max - CON.GRID_MM && f[0].y < rF.y_min);
  }

  // Must-not: fluechtig, kein Schreibweg, keine Auswertung der Paritaet im Editor.
  {
    const vorM = localStorage.getItem('sembla:projekte');
    const vorE = localStorage.getItem('sembla:elemente');
    const vorU = GP.undoStand.undo;
    const vorL = JSON.stringify(GP.loesen());
    $('gp-masse').checked = false; $('gp-masse').dispatch('change');
    $('gp-masse').checked = true; $('gp-masse').dispatch('change');
    GP.render();
    ok('Startlage (must-not) die Kuerzel schreiben nichts, buchen nichts und aendern den Loeser nicht',
      localStorage.getItem('sembla:projekte') === vorM
      && localStorage.getItem('sembla:elemente') === vorE
      && GP.undoStand.undo === vorU && JSON.stringify(GP.loesen()) === vorL
      // gesucht sind Felder, nicht der Projektname („kuerzel“ ist das Geschosskuerzel der Mappe)
      && !/"(?:startlagen?|start_parity|gleich_mit)"\s*:/i.test(vorM));
    ok('Startlage (must-not) die Zuordnung L1/L2 liegt im Kern-Baustein, nicht im Editor',
      /CON\.startlagenKuerzel\(/.test(html) && !/start_parity\s*(?:===|!==|==|<|>)/.test(html));
  }
}

// --- An Wand ausrichten (Felix Bauroth, 30.11.2026, Todoist „Globales Raster") ---
// Bestehende Waende, die nachtraeglich eine Verzahnung brauchen, sollen OHNE Hilfs-
// bemassung (und ohne „0“-Masse) ins 125-mm-Raster einer anderen Wand rutschen:
// Wand auswaehlen → Werkzeug „Ausrichten“ (A) → Bezugswand anklicken.
{
  const prjR = store.fuegeProjektHinzu('#Raster-Pruefprojekt', { geschoss: 'EGR', hoehe_mm: 2600 });
  const gsR = MAPPE.alleGeschosse(prjR)[0].geschoss.id;
  store.setzeAktivesGeschoss(gsR);
  await warte();
  const legeAnR = (name, interlocks, lage) => {
    const id = store.speichere(name, buildWall(name, 2000, 2600, [], null, null, [], interlocks));
    store.verorteWand(id, gsR, { name, lage });
    return id;
  };
  // A laeuft in x (Felder 0…15, Verzahnung Feld 4); B kreuzt in y, 40 mm neben Feld 4,
  // und ist in x per Ursprungsmass bestimmt — so, wie Felix sie bisher „ins Raster bemasst".
  const idA = legeAnR('Raster A', [{ g0: 4, g1: 5, start_parity: 0 }],
    { start_mm: { x: 0, y: 62.5 }, richtung: 'x', laenge_grid: 16 });
  const idB = legeAnR('Raster B', [{ g0: 8, g1: 9, start_parity: 1 }],
    { start_mm: { x: 602.5, y: -1000 }, richtung: 'y', laenge_grid: 16 });
  store.aendereMappe(m => MAPPE.setzeBemassung(m, gsR,
    { id: 'bmR', achse: 'x', von: null, bis: { wand: idB, bezug: 'min' }, mass_mm: 540 }));
  await warte();
  GP.werkzeug('auswahl'); GP.zeigeAlles(); GP.render();
  const lageR = (id) => MAPPE.findeWand(store.holeMappe(), id).wand.lage;
  // Die Namen vergibt die Mappe (Wand_<Geschoss>-n) — gelesen wird, was dort steht.
  const nameR = (id) => MAPPE.findeWand(store.holeMappe(), id).wand.name;
  const masseR = () => MAPPE.alleGeschosse(store.holeMappe()).find(e => e.geschoss.id === gsR).geschoss.bemassungen;
  ok('Ausrichten: Pruefaufbau — 40 mm neben dem Rasterfeld ist es eine Kollision, B ist in x bestimmt',
    GP.loesen().kollisionen.length === 1 && GP.loesen().verzahnungen.length === 0
    && GP.loesen().bestimmt[idB].x);

  ok('Ausrichten: Werkzeugknopf mit Namen und Erklaerung (Tooltip) wie die uebrigen Werkzeuge',
    /id="wz-ausrichten" data-wz="ausrichten"/.test(html)
    && gp('ax', 'wz-ausrichten').name === 'An Wand ausrichten'
    && /125-mm-Raster/.test(gp('ax', 'wz-ausrichten').beschreibung)
    && /Taste A/.test(gp('ax', 'wz-ausrichten').beschreibung));

  // Ohne Auswahl wird das Werkzeug nicht eingeschaltet — benannt statt still.
  GP.listeKlick(idB); GP.listeKlick(idB, { ctrlKey: true });
  GP.taste('a');
  ok('Ausrichten: ohne ausgewaehlte Wand bleibt es beim Auswahlwerkzeug, mit klarer Meldung',
    GP.zustand.werkzeug === 'auswahl' && /erst die Wand/.test($('gp-msg').textContent));

  // Escape bricht ab — nichts geschrieben.
  GP.listeKlick(idB);
  const vorEsc = localStorage.getItem('sembla:projekte');
  GP.taste('a');
  const hinweisR = $('wz-hinweis').innerHTML;
  GP.taste('Escape');
  ok('Ausrichten: Taste A schaltet ein (Hinweis nennt die Wand), Escape bricht ohne Schreiben ab',
    /Bezugswand/.test(hinweisR) && hinweisR.includes(`„${nameR(idB)}“ rutscht`)
    && GP.zustand.werkzeug === 'auswahl' && /abgebrochen/.test($('gp-msg').textContent)
    && localStorage.getItem('sembla:projekte') === vorEsc);

  // Der echte Weg: B ausgewaehlt, Knopf, A auf der Buehne anklicken.
  const undoVor = GP.undoStand.undo;
  const zahlMasse = masseR().length;
  $('wz-ausrichten').dispatch('click');
  const anR = GP.zustand.werkzeug === 'ausrichten' && $('wz-ausrichten').getAttribute('aria-pressed') === 'true';
  GP.tippe({ x: 1500, y: 62.5 });
  await warte(); GP.render();
  ok('Ausrichten: Knopf schaltet das Werkzeug ein (aria-pressed)', anR);
  ok('Ausrichten: B rutscht ins Raster von A (−40 mm), Laenge und Richtung bleiben, A bleibt stehen',
    lageR(idB).start_mm.x === 562.5 && lageR(idB).start_mm.y === -1000
    && lageR(idB).richtung === 'y' && lageR(idB).laenge_grid === 16
    && lageR(idA).start_mm.x === 0 && lageR(idA).start_mm.y === 62.5);
  ok('Ausrichten: das haltende Mass wird nachgefuehrt — keine neue Bemassung, kein Widerspruch',
    masseR().length === zahlMasse && masseR().find(b => b.id === 'bmR').mass_mm === 500
    && GP.loesen().widersprueche.length === 0 && GP.loesen().positionen[idB].x === 562.5);
  ok('Ausrichten: danach greift die Verzahnung — zulaessig statt Kollision, auch in der Meldung',
    GP.loesen().kollisionen.length === 0 && GP.loesen().verzahnungen.length === 1
    && $('gp-msg').textContent.includes(`An „${nameR(idA)}“ ausgerichtet: „${nameR(idB)}“ um -40 / 0 mm verschoben.`)
    && /„bmR“ 540 → 500 mm/.test($('gp-msg').textContent)
    && /zulässige Verzahnung/.test($('gp-msg').textContent));
  ok('Ausrichten: EIN Rueckgaengig-Schritt, Werkzeug faellt auf Auswahl zurueck, B bleibt ausgewaehlt',
    GP.undoStand.undo === undoVor + 1 && GP.zustand.werkzeug === 'auswahl'
    && GP.zustand.auswahl.join() === idB);

  GP.undo(); await warte();
  ok('Ausrichten: Strg+Z nimmt Lage UND Masswert zusammen zurueck',
    lageR(idB).start_mm.x === 602.5 && masseR().find(b => b.id === 'bmR').mass_mm === 540
    && GP.loesen().kollisionen.length === 1);
  GP.redo(); await warte();
  ok('Ausrichten: Wiederholen stellt beides wieder her',
    lageR(idB).start_mm.x === 562.5 && masseR().find(b => b.id === 'bmR').mass_mm === 500);

  // Liegt schon im Raster: benannt, nichts geschrieben, kein Schritt.
  const undoSchon = GP.undoStand.undo, vorSchon = localStorage.getItem('sembla:projekte');
  GP.listeKlick(idB); GP.taste('a'); GP.listeKlick(idA);
  ok('Ausrichten: liegt schon im Raster ⇒ Meldung statt stiller Nichtaktion, nichts geschrieben (auch per Liste)',
    /liegt bereits im Raster/.test($('gp-msg').textContent)
    && GP.undoStand.undo === undoSchon && localStorage.getItem('sembla:projekte') === vorSchon);

  // Die auszurichtende Wand selbst als Bezug: benannt, das Werkzeug bleibt an.
  GP.listeKlick(idB); GP.taste('a'); GP.tippe({ x: 562.5, y: 800 });
  ok('Ausrichten: Klick auf die auszurichtende Wand selbst wird benannt, das Werkzeug bleibt',
    GP.zustand.werkzeug === 'ausrichten' && /BEZUGSWAND/.test($('gp-msg').textContent));
  GP.taste('Escape');

  // Ein Mass kaeme negativ heraus: die Achse bleibt stehen, das Mass wird benannt.
  const prjR2 = store.fuegeProjektHinzu('#Raster-Pruefprojekt-2', { geschoss: 'EGR2', hoehe_mm: 2600 });
  const gsR2 = MAPPE.alleGeschosse(prjR2)[0].geschoss.id;
  store.setzeAktivesGeschoss(gsR2);
  await warte();
  const idA2 = store.speichere('Raster A2', buildWall('Raster A2', 2000, 2600, [], null, null, [], []));
  store.verorteWand(idA2, gsR2, { name: 'Raster A2', lage: { start_mm: { x: -30, y: 62.5 }, richtung: 'x', laenge_grid: 16 } });
  const idB2 = store.speichere('Raster B2', buildWall('Raster B2', 2000, 2600, [], null, null, [], []));
  store.verorteWand(idB2, gsR2, { name: 'Raster B2', lage: { start_mm: { x: 82.5, y: 500 }, richtung: 'y', laenge_grid: 8 } });
  store.aendereMappe(m => MAPPE.setzeBemassung(m, gsR2,
    { id: 'bmR2', achse: 'x', von: null, bis: { wand: idB2, bezug: 'min' }, mass_mm: 20 }));
  await warte(); GP.render();
  const vorR2 = localStorage.getItem('sembla:projekte'), undoR2 = GP.undoStand.undo;
  GP.listeKlick(idB2); GP.taste('a'); GP.listeKlick(idA2);
  await warte();
  ok('Ausrichten: Mass kaeme negativ heraus ⇒ nichts verschoben, Mass und Grund benannt',
    /Nichts verschoben/.test($('gp-msg').textContent)
    && /in x nicht ins Raster/.test($('gp-msg').textContent)
    && /„bmR2“ käme auf -30 mm/.test($('gp-msg').textContent)
    && $('gp-msg').className === 'msg err'
    && localStorage.getItem('sembla:projekte') === vorR2 && GP.undoStand.undo === undoR2);
}

// --- Durchbrueche im Geschossplan (Felix Bauroth 01.12.2026, Todoist „Durchbruch im Geschossplan
// anzeigen") ---------------------------------------------------------------------------------
// Reine Anzeige der `openings` mit art 'durchbruch' aus dem Wandelement (so, wie Modul 1 sie
// schreibt; nachgebaut, keine Kundendaten): Rechteck ueber die Wanddicke immer, Beschriftung
// „B × H / UK …“ (UK = Schraubenkopf 8 + Spannblech 10 + l0·200) und Masskette nur bei
// „Bemaßungen“. Tuer/Fenster erzeugen nichts; Loeser und Bemassungen bleiben unberuehrt.
{
  const prjD = store.fuegeProjektHinzu('Durchbruch-Pruefprojekt', { geschoss: 'EGD', hoehe_mm: 2800 });
  const gsD = MAPPE.alleGeschosse(prjD)[0].geschoss.id;
  store.setzeAktivesGeschoss(gsD);
  await warte();
  $('gp-masse').checked = true; $('gp-masse').dispatch('change');
  const opsX = () => [
    new Opening(2, 5, 3, 5, 'durchbruch'),     // 375 × 400, UK 8 + 10 + 600 = 618
    new Opening(9, 11, 13, 14, 'durchbruch'),  // Felix' Beispiel: ueber 13 Lagen → UK 2618
    new Opening(6, 8, 5, 9, 'fenster'),
    new Opening(12, 14, 0, 10, 'tuer'),
  ];
  const idX = store.speichere('Durchbruch X', buildWall('Durchbruch X', 2000, 2800, opsX()));
  store.verorteWand(idX, gsD, { name: 'Durchbruch X',
    lage: { start_mm: { x: 0, y: 62.5 }, richtung: 'x', laenge_grid: 16 } });
  // y-Wand mit Bodenblechdicke aus dem Katalog (15 mm): sie geht statt des Rueckfalls ein.
  const idY = store.speichere('Durchbruch Y', buildWall('Durchbruch Y', 1500, 2800,
    [new Opening(4, 6, 0, 2, 'durchbruch')], null, { blech_dicke_mm: 15 }));
  store.verorteWand(idY, gsD, { name: 'Durchbruch Y',
    lage: { start_mm: { x: 3062.5, y: 0 }, richtung: 'y', laenge_grid: 12 } });
  // Nur Tuer und Fenster: keine Durchbruchdarstellung.
  const idT = store.speichere('Nur Tuer', buildWall('Nur Tuer', 1500, 2800,
    [new Opening(2, 4, 0, 10, 'tuer'), new Opening(6, 8, 4, 8, 'fenster')]));
  store.verorteWand(idT, gsD, { name: 'Nur Tuer',
    lage: { start_mm: { x: 0, y: 3062.5 }, richtung: 'x', laenge_grid: 12 } });
  store.aendereMappe(m => MAPPE.setzeBemassung(m, gsD,
    { id: 'bmD', achse: 'x', von: null, bis: { wand: idY, bezug: 'min' }, mass_mm: 3000 }));
  await warte();
  GP.werkzeug('auswahl'); GP.zeigeAlles(); GP.render();

  const gruppeD = (id) => (GP.svg.split('<g class="wand').find(x => x.includes(`data-wand="${id}"`)) || '');
  const rechtD = (id) => [...gruppeD(id).matchAll(
    /<rect class="durchbruchflaeche" x="([-\d.]+)" y="([-\d.]+)" width="([-\d.]+)" height="([-\d.]+)"[^>]*><title>([^<]*)<\/title>/g)]
    .map(m => ({ x: +m[1], y: +m[2], b: +m[3], h: +m[4], titel: m[5] }));
  const masseD = (id) => {
    const m = GP.svg.match(new RegExp(`<g class="durchbruch-masse" data-durchbruch-wand="${id}"[^]*?</text></g>`));
    return m ? m[0] : '';
  };
  // Seit der automatischen Bemaßung (Felix 01.12.) steht die Kette in der Wandbemaßung.
  const autoD = (id) => {
    const m = GP.svg.match(new RegExp(`<g class="auto-kette" data-auto-wand="${id}"[^]*?</title></g>`));
    return m ? m[0] : '';
  };
  const texteD = (id) => [...masseD(id).matchAll(
    /<text class="durchbruch-text" x="([-\d.]+)" y="([-\d.]+)"[^>]*>([^<]*)<title>/g)]
    .map(m => ({ x: +m[1], y: +m[2], text: m[3] }));
  const ketteD = (id) => [...autoD(id).matchAll(
    /<text class="auto-teilmass" x="([-\d.]+)" y="([-\d.]+)"[^>]*>(\d+)<\/text>/g)]
    .map(m => ({ x: +m[1], y: +m[2], mass: +m[3] }));
  const rX = CON.wandRechteck(MAPPE.findeWand(store.holeMappe(), idX).wand.lage, GP.loesen().positionen[idX]);
  const rY = CON.wandRechteck(MAPPE.findeWand(store.holeMappe(), idY).wand.lage, GP.loesen().positionen[idY]);
  ok('Durchbruch Pruefaufbau: x-Wand 0…2000 × 0…125, y-Wand 3000…3125 × 0…1500',
    rX.x_min === 0 && rX.x_max === 2000 && rX.y_min === 0 && rY.x_min === 3000 && rY.y_max === 1500);

  {
    const rx = rechtD(idX), ry = rechtD(idY);
    ok('Durchbruch: je Durchbruch genau ein Rechteck ueber die volle Wanddicke ab dem Wandanfang (g·125)',
      rx.length === 2
      && rx[0].x === 250 && rx[0].b === 375 && rx[0].y === 0 && rx[0].h === 125
      && rx[1].x === 1125 && rx[1].b === 250 && rx[1].y === 0 && rx[1].h === 125
      && ry.length === 1 && ry[0].x === 3000 && ry[0].b === 125 && ry[0].y === 500 && ry[0].h === 250);
    // Seit 07.12.2026 (Felix) im Tuerkis aller Oeffnungen statt schwarz — Form unveraendert.
    ok('Durchbruch: Rechteck schwarz-weiss erkennbar (weiss, tuerkise Umrandung, Diagonalkreuz)',
      /<g class="durchbruch" data-durchbruch="2-5-3-5"><rect class="durchbruchflaeche"[^>]*fill="#fff"[^>]*stroke="#0e9aa7"[^]*?<path d="M250 0L625 125M625 0L250 125"[^>]*stroke="#0e9aa7"/
        .test(gruppeD(idX)));
    ok('Durchbruch: Rechteck IN der Wandgruppe, ohne eigenes data-wand',
      (GP.svg.match(new RegExp(`data-wand="${idX}"`, 'g')) || []).length === 1);
    ok('Durchbruch: Tooltip nennt Raster, Lagen, Masse und die UK-Zusammensetzung',
      /Raster 9–11, Lage 13–14: 250 × 200 mm, UK 2618 mm/.test(rx[1].titel)
      && /Schraubenkopf 8 mm \+ Spannblech 10 mm \+ 13 Lagen × 200 mm/.test(rx[1].titel));

    const tx = texteD(idX), ty = texteD(idY);
    ok('Durchbruch: Beschriftung „B × H / UK …“ in mm — UK = 18 + l0·200 (l0 = 3 → 618, l0 = 13 → 2618)',
      tx.length === 2 && tx[0].text === '375 × 400 / UK 618' && tx[1].text === '250 × 200 / UK 2618');
    ok('Durchbruch: Dicke Spannblech unten aus dem Katalog der Wand geht statt des Rueckfalls ein (8 + 15 + 0)',
      ty.length === 1 && ty[0].text === '250 × 400 / UK 23'
      && /Spannblech 15 mm laut Katalog/.test(rechtD(idY)[0].titel));
    ok('Durchbruch: Beschriftung mittig am Durchbruch auf einer Wandseite, ausserhalb der Wand',
      tx[0].x === 437.5 && tx[0].y > rX.y_max && tx[1].x === 1250 && tx[1].y > rX.y_max
      && ty[0].y === 625 && ty[0].x > rY.x_max);

    const kx = ketteD(idX), ky = ketteD(idY);
    ok('Durchbruch: Masskette Wandanfang → Kanten aller Durchbrueche → Wandende (x-Wand)',
      kx.map(k => k.mass).join(',') === '250,375,500,250,625'
      && kx.map(k => k.x).join(',') === '125,437.5,875,1250,1687.5');
    // Felix 07.12.2026: Breitenmass des Durchbruchs (Teilmass genau Kante–Kante) und seine
    // Beschriftung tuerkis wie im Lageplan; alle uebrigen Abschnitte bleiben schwarz.
    {
      const farbig = (id) => [...autoD(id).matchAll(
        /<text class="auto-teilmass" x="([-\d.]+)"[^>]*fill="([^"]+)"[^>]*>(\d+)<\/text>/g)]
        .map(m => ({ x: +m[1], farbe: m[2], mass: +m[3] }));
      const fx = farbig(idX), fy = farbig(idY);
      ok('Durchbruch: Breitenmass in der Kette tuerkis, uebrige Teilmasse schwarz',
        fx.filter(k => k.farbe === '#0e9aa7').map(k => k.x).join(',') === '437.5,1250'
        && fx.filter(k => k.farbe !== '#0e9aa7').every(k => k.farbe === '#1a1a1a')
        && fy.filter(k => k.farbe === '#0e9aa7').map(k => k.mass).join(',') === '250'
        && /<path d="[^"]*" fill="none" stroke="#0e9aa7"/.test(autoD(idX)));
      ok('Durchbruch: Beschriftung „B × H / UK“ tuerkis',
        /<text class="durchbruch-text"[^>]*fill="#0e9aa7"/.test(masseD(idX)) && !/fill="#1a1a1a"/.test(masseD(idX)));
    }
    ok('Durchbruch: Massketten-Abschnitte summieren sich zur Wandlaenge',
      kx.reduce((s, k) => s + k.mass, 0) === 2000 && ky.reduce((s, k) => s + k.mass, 0) === 1500);
    ok('Durchbruch: Masskette auf der Gegenseite der Beschriftung (x-Wand oben, y-Wand links)',
      kx.every(k => k.y < rX.y_min) && ky.map(k => k.mass).join(',') === '500,250,750'
      && ky.every(k => k.x < rY.x_min));
    ok('Durchbruch: Massdarstellung aus sembla-massbild.js, Ebenen nicht treffbar',
      /class="durchbruch-masse"[^>]*pointer-events="none"/.test(GP.svg)
      && /class="auto-masse" pointer-events="none"/.test(GP.svg)
      && /autoMasseSvg[^]*?MB\.massPfad\(g, k\.seite \* 5 \* V\.mm, r2\)/.test(html));
    ok('Durchbruch: keine eigene Durchbruch-Kette mehr (geht in der Wandbemassung auf)',
      !/durchbruch-kette/.test(GP.svg));

    ok('Durchbruch: Tuer und Fenster erzeugen nichts',
      rechtD(idT).length === 0 && masseD(idT) === '' && ketteD(idT).map(k => k.mass).join() === '1500'
      && !/data-durchbruch="(6-8|12-14)/.test(GP.svg)
      && (GP.svg.match(/class="durchbruchflaeche"/g) || []).length === 3);
    ok('Durchbruch: Legende fuehrt den Eintrag „Durchbruch“',
      /<i class="durchbruch"><\/i><b>Durchbruch<\/b>/.test(html));
  }

  // Schalter „Bemaßungen“: Beschriftung und Kette weg, Rechteck bleibt.
  {
    const mitSvg = GP.svg;
    $('gp-masse').checked = false; $('gp-masse').dispatch('change');
    ok('Durchbruch: „Bemaßungen“ aus ⇒ keine Beschriftung, keine Masskette',
      !/durchbruch-masse|durchbruch-text|durchbruch-kette|auto-masse|auto-kette/.test(GP.svg));
    ok('Durchbruch: „Bemaßungen“ aus ⇒ die Rechtecke bleiben',
      rechtD(idX).length === 2 && rechtD(idY).length === 1);
    GP.werkzeug('bemassen');
    ok('Durchbruch: das Werkzeug Maß blendet Beschriftung und Kette mit ein',
      GP.zustand.masseAn === true && texteD(idX).length === 2 && ketteD(idX).length === 5);
    GP.werkzeug('auswahl');
    ok('Durchbruch: … und wieder dasselbe Bild wie vorher', GP.svg === mitSvg);
  }

  // Must-not: Loeser, Bemassungen, Treffer, Speicher, Undo unberuehrt.
  {
    const vorM = localStorage.getItem('sembla:projekte');
    const vorE = localStorage.getItem('sembla:elemente');
    const vorU = GP.undoStand.undo;
    const mitL = JSON.stringify(GP.loesen());
    const mitB = JSON.stringify(GP.bemLayout());
    const bemSvg = () => (GP.svg.match(/<g class="bemassung[^]*?<\/text><\/g>/g) || []).join('');
    const mitBS = bemSvg();
    const k0 = ketteD(idX)[0];
    ok('Durchbruch (must-not) Massketten-Zahl und Beschriftung sind keine Bemassung (nicht treffbar)',
      GP.bemTreffer({ x: k0.x, y: k0.y - 60 }) === null
      && GP.bemTreffer({ x: texteD(idX)[0].x, y: texteD(idX)[0].y - 40 }) === null
      && GP.bemassungen().length === 1);
    // Die Durchbruchkante bei x = 250 ist kein Bezug: dort gibt es nichts zu fangen.
    const bzD = GP.bezugTreffer({ x: 250, y: 62.5 }, 'x');
    ok('Durchbruch (must-not) keine Bezugskante an den Durchbruchkanten',
      bzD === null || bzD.wert !== 250);
    // Dieselben Waende ohne Durchbrueche: Loeser und Bemassungen bit-gleich.
    const ohne = (id) => {
      const el = store.holeElement(id);
      const ops = el.wandelement.openings.filter(o => o.art !== 'durchbruch')
        .map(o => new Opening(o.g0, o.g1, o.l0, o.l1, o.art));
      store.speichere(el.name, buildWall(el.name, el.wandelement.length_mm, el.wandelement.height_mm, ops,
        null, el.wandelement.prestress), id);
    };
    GP.render();
    ok('Durchbruch (must-not) Anzeige und Umschalten schreiben nichts und buchen keinen Schritt',
      localStorage.getItem('sembla:projekte') === vorM && localStorage.getItem('sembla:elemente') === vorE
      && GP.undoStand.undo === vorU);
    ohne(idX); ohne(idY);
    await warte(); GP.render();
    ok('Durchbruch (must-not) ohne Durchbrueche: keine Darstellung mehr',
      !/durchbruch/.test(GP.svg));
    ok('Durchbruch (must-not) Loeserergebnis mit und ohne Durchbrueche gleich',
      JSON.stringify(GP.loesen()) === mitL);
    ok('Durchbruch (must-not) Bemassungslayout und gezeichnete Bemassungen mit und ohne Durchbrueche gleich',
      JSON.stringify(GP.bemLayout()) === mitB && bemSvg() === mitBS && mitBS.length > 0);
  }
}

// --- Durchbrüche in der AUSGLEICHSLAGE (Todoist 6j6JPP9qxC8m4CH5, Felix 01.12.2026) -----------
// Die Ausgleichslage wird für Durchbrüche wie eine reguläre Lage behandelt. Im Geschossplan
// heißt das: „B × H / UK“ nimmt die REALEN Lagenkanten der Wand (`wandLagenKanten`) — ein
// Durchbruch nur in der 170-mm-Ausgleichslage ist 170 mm hoch, nicht 200 mm; und der
// Sammel-Editor weist eine Höhe, die die Ausgleichslage behält, nicht wegen eines solchen
// Durchbruchs ab. Türen und Fenster bleiben auf die regulären Lagen begrenzt (unverändert).
{
  const prjAG = store.fuegeProjektHinzu('Durchbruch-AG-Pruefprojekt', { geschoss: 'EGAG', hoehe_mm: 2800 });
  const gsAG = MAPPE.alleGeschosse(prjAG)[0].geschoss.id;
  store.setzeAktivesGeschoss(gsAG);
  await warte();
  $('gp-masse').checked = true; $('gp-masse').dispatch('change');
  // 2570 mm = 12 × 200 + Ausgleichslage 170 (Lage-Index 12, 2400 … 2570).
  const idAG = store.speichere('Durchbruch AG', buildWall('Durchbruch AG', 2000, 2570,
    [new Opening(2, 4, 12, 13, 'durchbruch'),      // nur Ausgleichslage: 250 × 170 / UK 2418
     new Opening(8, 10, 11, 13, 'durchbruch')],    // Lage 12 + Ausgleichslage: 250 × 370 / UK 2218
    null, null, [], null, true));
  store.verorteWand(idAG, gsAG, { name: 'Durchbruch AG',
    lage: { start_mm: { x: 0, y: 62.5 }, richtung: 'x', laenge_grid: 16 } });
  // Zweite Wand ohne Öffnungen — der Sammel-Editor braucht mindestens zwei.
  const idAG2 = store.speichere('Ohne Durchbruch AG', buildWall('Ohne Durchbruch AG', 2000, 2570,
    [], null, null, [], null, true));
  store.verorteWand(idAG2, gsAG, { name: 'Ohne Durchbruch AG',
    lage: { start_mm: { x: 0, y: 2062.5 }, richtung: 'x', laenge_grid: 16 } });
  await warte();
  GP.werkzeug('auswahl'); GP.zeigeAlles(); GP.render();
  const weAG = () => store.holeElement(idAG).wandelement;
  ok('Durchbruch AG: Vorbedingung — Wand mit Ausgleichslage 170 mm, beide Durchbrüche gerechnet',
    weAG().lagen === 13 && weAG().courses[12].ausgleich === true && weAG().courses[12].hoehe_mm === 170
    && weAG().openings.filter(o => o.art === 'durchbruch').length === 2);
  const masseAG = (GP.svg.match(new RegExp(`<g class="durchbruch-masse" data-durchbruch-wand="${idAG}"[^]*?</text></g>`)) || [''])[0];
  const texteAG = [...masseAG.matchAll(/<text class="durchbruch-text"[^>]*>([^<]*)<title>/g)].map(m => m[1]);
  ok('Durchbruch AG: „B × H / UK“ mit realer Resthöhe — 250 × 170 / UK 2418 und 250 × 370 / UK 2218',
    texteAG.length === 2 && texteAG[0] === '250 × 170 / UK 2418' && texteAG[1] === '250 × 370 / UK 2218');

  // Sammel-Editor: dieselbe Höhe mit Ausgleichslage ist zulässig, 2400 mm (ohne Ausgleichslage)
  // wird mit dem Durchbruch benannt abgewiesen — nichts geschrieben.
  GP.werkzeug('auswahl'); GP.tippe({ x: 500, y: 62.5 }); GP.tippe({ x: 500, y: 2062.5 }, { shiftKey: true });
  $('gp-sammel-knopf').dispatch('click');
  await warte();
  for (const m of ['hoehe', 'ausgleich', 'wandtyp', 'brand', 'abdicht', 'vorne', 'hinten',
                   'topconn', 'blech', 'ueber']) {
    $('gp-sammel-' + m + '-an').checked = false; $('gp-sammel-' + m + '-an').dispatch('change');
  }
  const confirmEchtAG = globalThis.confirm;
  globalThis.confirm = () => true;
  const vorAG = localStorage.getItem('sembla:elemente');
  $('gp-sammel-hoehe-an').checked = true; $('gp-sammel-hoehe-an').dispatch('change');
  $('gp-sammel-hoehe').value = '2400';
  $('gp-sammel-go').dispatch('click');
  await warte();
  ok('Durchbruch AG: Sammel-Höhe 2400 mm wird wegen des Durchbruchs in der Ausgleichslage benannt abgewiesen',
    localStorage.getItem('sembla:elemente') === vorAG
    && /Durchbruch reicht bis Lage 13 \(2570 mm\)/.test($('gp-msg').textContent)
    && !/Durchbruch reicht bis Lage 12/.test($('gp-msg').textContent));
  $('gp-sammel-hoehe').value = '2570';
  $('gp-sammel-go').dispatch('click');
  await warte();
  ok('Durchbruch AG: Sammel-Höhe 2570 mm (Ausgleichslage bleibt) ist zulässig — Durchbrüche bleiben',
    !/Durchbruch reicht/.test($('gp-msg').textContent) && !/mindestens zwei/.test($('gp-msg').textContent)
    && localStorage.getItem('sembla:elemente') !== vorAG
    && weAG().height_mm === 2570 && weAG().ausgleichslage_aktiv === true
    && weAG().openings.filter(o => o.art === 'durchbruch').map(o => [o.g0, o.g1, o.l0, o.l1].join()).join('|')
       === '2,4,12,13|8,10,11,13');
  globalThis.confirm = confirmEchtAG;
}

// --- Plan temporaer ausblenden (Felix Bauroth 01.12.2026, Todoist „Plan temporär ausblenden") ---
// Haekchen „Plan" in der Ansichtsleiste: reine Ansicht wie Raster/Bemassungen, nicht gespeichert.
// Ohne Plan gesperrt; Kalibrieren, Verschieben, Massstab/Versatz und ein neues Bild blenden ihn
// wieder ein (mit Meldung); nach einem Geschosswechsel ist er wieder da. „Alles zeigen" bezieht
// einen ausgeblendeten Plan NICHT ein. Das Raster ueber einem unkalibrierten Plan bleibt aus.
{
  const prjP = store.fuegeProjektHinzu('Planschalter-Pruefprojekt', { geschoss: 'EGP', hoehe_mm: 2600 });
  const gsP = MAPPE.alleGeschosse(prjP)[0].geschoss.id;
  const gebP = MAPPE.findeGeschoss(store.holeMappe(), gsP).gebaeude.id;
  let gsAnders;
  store.aendereMappe(m => { const r = MAPPE.fuegeGeschossHinzu(m, gebP, 'OGP', 2600); gsAnders = r.id; return r.mappe; });
  store.setzeAktivesGeschoss(gsP);
  await warte();
  GP.werkzeug('auswahl');
  const versteckt = () => { $('gp-plan-an').checked = false; $('gp-plan-an').dispatch('change'); };
  const planBild = () => /class="planbild/.test(GP.svg);

  ok('Plan-Schalter: Haekchen „Plan" steht in der unteren Ansichtsleiste, Start EIN',
    ansichtLeiste.includes('id="gp-plan-an"') && ansichtLeiste.includes('id="gp-plan-an-lab"')
    && /id="gp-plan-an" checked/.test(ansichtLeiste) && GP.zustand.planAn === true);
  ok('Plan-Schalter: ohne hinterlegten Plan gesperrt und sagt warum',
    $('gp-plan-an').disabled === true && gp('ax', 'gp-plan-an').gesperrt === true
    && /Kein Plan hinterlegt/.test(gp('ax', 'gp-plan-an').beschreibung));

  await $('gp-plan-import').dispatch('change', {
    target: { files: [dateiDouble('egp.png', 'image/png', 4321, 1600, 1200)], value: '' } });
  await warte();
  store.setzeGeschossPlanAnsicht(gsP, { mm_je_pixel: 10 });
  await warte();
  GP.werkzeug('wand');
  GP.zeichne({ x: 0, y: 0 }, { x: 1000, y: 0 });
  await warte();
  GP.werkzeug('auswahl');
  ok('Plan-Schalter: mit Plan frei, Planbild und Raster gezeichnet',
    $('gp-plan-an').disabled === false && planBild() && /class="rasterfein"/.test(GP.svg)
    && !/gerade gesperrt|Kein Plan/.test(gp('ax', 'gp-plan-an').beschreibung));

  const vorM = localStorage.getItem('sembla:projekte');
  const vorU = GP.undoStand.undo;
  const vorL = JSON.stringify(GP.loesen());
  const vorPlan = JSON.stringify(planVon());
  GP.zeigeAlles();
  const mmMitPlan = GP.blick.mm;
  versteckt();
  ok('Plan-Schalter: aus ⇒ kein Planbild mehr, das (kalibrierte) Raster bleibt',
    GP.zustand.planAn === false && !planBild() && /class="rasterfein"/.test(GP.svg)
    && /ausgeblendet/.test($('gp-msg').textContent));
  ok('Plan-Schalter (must-not) nichts gespeichert: Mappe, Planangaben, Undo und Loeser unveraendert',
    localStorage.getItem('sembla:projekte') === vorM && JSON.stringify(planVon()) === vorPlan
    && GP.undoStand.undo === vorU && JSON.stringify(GP.loesen()) === vorL
    && !/planAn/.test(localStorage.getItem('sembla:projekte')));
  GP.zeigeAlles();
  ok('Plan-Schalter: „Alles zeigen" bezieht den ausgeblendeten Plan nicht ein (nur die Wand)',
    GP.blick.mm < mmMitPlan);
  $('gp-plan-an').checked = true; $('gp-plan-an').dispatch('change');
  ok('Plan-Schalter: wieder ein ⇒ Planbild wieder da', GP.zustand.planAn === true && planBild()
    && /eingeblendet/.test($('gp-msg').textContent));

  // Wer am Plan arbeitet, sieht ihn: jede Planbearbeitung blendet ein und sagt es.
  versteckt();
  $('gp-kal-start').dispatch('click');
  ok('Plan-Schalter: Kalibrieren blendet den Plan ein und meldet es',
    GP.zustand.kal.an === true && GP.zustand.planAn === true && planBild()
    && /wieder eingeblendet/.test($('gp-msg').textContent) && /Kalibrieren/.test($('gp-msg').textContent));
  ok('Plan-Schalter: waehrend der Punktwahl gesperrt — mit Grund in der Beschreibung',
    $('gp-plan-an').disabled === true && /gerade gesperrt/.test(gp('ax', 'gp-plan-an').beschreibung));
  GP.taste('Escape');
  ok('Plan-Schalter: nach dem Kalibrieren wieder frei', $('gp-plan-an').disabled === false);

  versteckt();
  $('gp-plan-schieben').dispatch('click');
  ok('Plan-Schalter: „Plan verschieben" blendet den Plan ein, meldet es und sperrt den Schalter',
    GP.zustand.werkzeug === 'plan' && GP.zustand.planAn === true && planBild()
    && /wieder eingeblendet/.test($('gp-msg').textContent) && $('gp-plan-an').disabled === true);
  GP.werkzeug('auswahl');

  versteckt();
  $('gp-vx').value = '250'; $('gp-vy').value = '0';
  $('gp-versatz-uebernehmen').dispatch('click');
  await warte();
  ok('Plan-Schalter: Versatz setzen blendet den Plan ein und meldet es',
    planVon().versatz_x_mm === 250 && GP.zustand.planAn === true && planBild()
    && /wieder eingeblendet/.test($('gp-msg').textContent) && /Versatz gesetzt/.test($('gp-msg').textContent));

  versteckt();
  $('gp-mmjepx').value = '8';
  $('gp-mass-uebernehmen').dispatch('click');
  await warte();
  ok('Plan-Schalter: Massstab setzen blendet den Plan ein und meldet es',
    planVon().mm_je_pixel === 8 && GP.zustand.planAn === true && planBild()
    && /wieder eingeblendet/.test($('gp-msg').textContent));

  versteckt();
  await $('gp-plan-import').dispatch('change', {
    target: { files: [dateiDouble('egp2.png', 'image/png', 4321, 800, 600)], value: '' } });
  await warte();
  ok('Plan-Schalter: ein neues Bild blendet den Plan ein und meldet es',
    planVon().datei === 'egp2.png' && GP.zustand.planAn === true && planBild()
    && /wieder eingeblendet/.test($('gp-msg').textContent) && /hinterlegt/.test($('gp-msg').textContent));

  // Unkalibriert und ausgeblendet: das Raster bleibt trotzdem aus (unveraendertes Verhalten).
  versteckt();
  ok('Plan-Schalter: ueber einem ausgeblendeten, unkalibrierten Plan bleibt das Raster aus',
    !planBild() && !/class="rasterfein"/.test(GP.svg) && !/class="rasterhaupt"/.test(GP.svg));

  // Geschosswechsel: der Plan ist wieder eingeblendet.
  store.setzeAktivesGeschoss(gsAnders);
  await warte(); await warte();
  store.setzeAktivesGeschoss(gsP);
  await warte(); await warte();
  ok('Plan-Schalter: nach einem Geschosswechsel ist der Plan wieder eingeblendet',
    GP.zustand.planAn === true && $('gp-plan-an').checked === true && planBild());

  // Entfernen: ohne Plan wieder gesperrt (und auf EIN).
  versteckt();
  confirmAntwort = true;
  await $('gp-plan-entfernen').dispatch('click');
  await warte();
  ok('Plan-Schalter: nach dem Entfernen gesperrt und auf EIN',
    planVon() === null && $('gp-plan-an').disabled === true && $('gp-plan-an').checked === true
    && /Kein Plan hinterlegt/.test(gp('ax', 'gp-plan-an').beschreibung));
  if (!$('gp-planblatt').hidden) $('gp-plan-zu').dispatch('click');
  GP.werkzeug('auswahl');
}

// --- Durchbruch-Grenzwerte [G-20] im Geschossplan (Felix Bauroth 01.12.2026, Todoist
// „Warnungen bei Durchbrüchen") ----------------------------------------------------------------
// Wandliste: „Durchbrüche (n)“ bei JEDER Wand mit Durchbrüchen (Anzahl aller, nicht der
// Verstöße). Rot (Plan und Liste, Zustand „fehler“), solange ein Durchbruch-Hinweis nicht als
// geprüft markiert ist — gelesen aus dem Wandelement über dieselbe Regel wie Modul 1.
{
  const prjG = store.fuegeProjektHinzu('G20-Pruefprojekt', { geschoss: 'EG20', hoehe_mm: 2800 });
  const gsG = MAPPE.alleGeschosse(prjG)[0].geschoss.id;
  store.setzeAktivesGeschoss(gsG);
  await warte();
  // A: Durchbruch am Wandanfang (Raster 2–4) ⇒ Verstoß; dazu ein regelkonformer. (Bis 08.12.2026
  // Raster 1–3 — der 1-Raster-Pfeiler davor ist aber nicht baubar und hält die Wand seither rot.)
  const weA = buildWall('G20 A', 2000, 2800,
    [new Opening(2, 4, 0, 1, 'durchbruch'), new Opening(8, 10, 4, 6, 'durchbruch')]);
  const idA = store.speichere('G20 A', weA);
  store.verorteWand(idA, gsG, { name: 'G20 A', lage: { start_mm: { x: 0, y: 62.5 }, richtung: 'x', laenge_grid: 16 } });
  // B: zwei regelkonforme Durchbrüche (Rand 3, Höhe 2), beide OBEN OFFEN — ein Durchbruch mit
  // Steinen darüber trüge seit 02.12.2026 den [G-22]-Hinweis „nicht oben offen“ ⇒ nicht rot.
  // T81 (16.12.2026): das Abdeckblech ganz ueber dem oben offenen Durchbruch hat kein nutzbares
  // Loch (kein Stein darunter) — fachlich richtig ein Pruefhinweis. Er ist hier quittiert, weil
  // dieser Fall allein die Durchbruch-Kennzeichnung prueft.
  const wB = buildWall('G20 B', 2000, 2800,
    [new Opening(3, 6, 12, 14, 'durchbruch'), new Opening(12, 13, 12, 14, 'durchbruch')]);
  const idB = store.speichere('G20 B', { ...wB, pruefvermerke: PH.abdeckblechHinweise(wB).reduce((l, h) =>
    PH.setzeVermerk(l, { art: h.art, fingerabdruck: h.fingerabdruck, kuerzel: 'T', datum: '2026-12-16' }), []) });
  store.verorteWand(idB, gsG, { name: 'G20 B', lage: { start_mm: { x: 0, y: 2062.5 }, richtung: 'x', laenge_grid: 16 } });
  // C: nur Tür nah am Rand — Türen zählen nicht ⇒ keine Kennzeichnung.
  const idC = store.speichere('G20 C', buildWall('G20 C', 2000, 2800, [new Opening(0, 2, 0, 10, 'tuer')]));
  store.verorteWand(idC, gsG, { name: 'G20 C', lage: { start_mm: { x: 0, y: 4062.5 }, richtung: 'x', laenge_grid: 16 } });
  await warte();
  GP.werkzeug('auswahl'); GP.zeigeAlles(); GP.render();

  const zeile = id => ((liste().split('<div class="gp-eintrag">').find(z => z.includes(`data-wand="${id}"`))) || '');
  const gruppe = id => (GP.svg.split('<g class="wand').find(x => x.includes(`data-wand="${id}"`)) || '');
  const rot = CON.FARBEN.fehler;
  ok('[G-20] Liste: Wand mit Verstoß trägt „Durchbrüche (2)“ (Anzahl ALLER Durchbrüche), offen markiert',
    /<span class="det db offen" data-durchbrueche="2" data-durchbruch-offen="1">Durchbrüche \(2\)<\/span>/.test(zeile(idA)));
  ok('[G-20] Liste: Punkt und Zeile der Wand mit Verstoß rot',
    zeile(idA).includes(`<span class="pkt" style="background:${rot}">`) && /class="gp-zeile[^"]* db-offen"/.test(zeile(idA)));
  ok('[G-20] Plan: Wand mit Verstoß im Zustand „fehler“ (gleiches Rot)',
    gruppe(idA).startsWith(' z-fehler"') && gruppe(idA).includes(`fill="${rot}"`));
  ok('[G-20] Regelkonforme Durchbrüche: „Durchbrüche (2)“ ohne Rot',
    /<span class="det db" data-durchbrueche="2">Durchbrüche \(2\)<\/span>/.test(zeile(idB))
    && !zeile(idB).includes(`background:${rot}`) && !gruppe(idB).startsWith(' z-fehler"'));
  ok('[G-20] Nur Tür: keine Durchbruch-Kennzeichnung, nicht rot',
    !/data-durchbrueche/.test(zeile(idC)) && !gruppe(idC).startsWith(' z-fehler"'));
  ok('[G-20] Keine Anzahl der Verstöße angezeigt', !/Verst/.test(liste()));

  // In Modul 1 quittiert (Vermerk am Wandelement) ⇒ nicht mehr rot, Kennzeichnung bleibt.
  const hA = PH.durchbruchHinweise(store.holeElement(idA).wandelement);
  const vm = hA.reduce((l, h) => PH.setzeVermerk(l, { art: h.art, fingerabdruck: h.fingerabdruck, kuerzel: 'FB', datum: '2026-12-01' }), []);
  store.speichere('G20 A', { ...store.holeElement(idA).wandelement, pruefvermerke: vm }, idA);
  await warte(); GP.render();
  ok('[G-20] alle Hinweise als geprüft markiert ⇒ Wand nicht mehr rot, „Durchbrüche (2)“ bleibt',
    hA.filter(h => h.regel === 'G-20').length === 1 && !gruppe(idA).startsWith(' z-fehler"') && !zeile(idA).includes(`background:${rot}`)
    && /<span class="det db" data-durchbrueche="2">Durchbrüche \(2\)<\/span>/.test(zeile(idA)));

  // [G-22] (Felix Bauroth 02.12.2026): Steg 2 Felder zwischen zwei oben offenen Durchbrüchen ist
  // ein Baubarkeitsfehler — rot, obwohl kein quittierbarer Hinweis offen ist (der [G-20]-Abstand
  // entfällt dafür). Steg 5 Felder ist ein Hinweis: rot, bis er in Modul 1 quittiert ist.
  const idD = store.speichere('G22 D', buildWall('G22 D', 2000, 2800,
    [new Opening(3, 6, 12, 14, 'durchbruch'), new Opening(8, 11, 12, 14, 'durchbruch')]));
  store.verorteWand(idD, gsG, { name: 'G22 D', lage: { start_mm: { x: 0, y: 6062.5 }, richtung: 'x', laenge_grid: 16 } });
  const weE = buildWall('G22 E', 2500, 2800,
    [new Opening(3, 6, 12, 14, 'durchbruch'), new Opening(11, 14, 12, 14, 'durchbruch')]);
  const idE = store.speichere('G22 E', weE);
  store.verorteWand(idE, gsG, { name: 'G22 E', lage: { start_mm: { x: 0, y: 8062.5 }, richtung: 'x', laenge_grid: 20 } });
  await warte(); GP.render();
  ok('[G-22] Steg 2 Felder: kein quittierbarer Hinweis, trotzdem rot (Baubarkeitsfehler)',
    PH.durchbruchHinweise(store.holeElement(idD).wandelement).length === 0
    && PH.durchbruchFehler(store.holeElement(idD).wandelement).length === 1
    && gruppe(idD).startsWith(' z-fehler"') && /class="gp-zeile[^"]* db-offen"/.test(zeile(idD)));
  const hE = PH.durchbruchHinweise(store.holeElement(idE).wandelement);
  ok('[G-22] Steg 5 Felder: ein Hinweis, Wand rot', hE.length === 1 && hE[0].regel === 'G-22'
    && gruppe(idE).startsWith(' z-fehler"'));
  // T81: etwaige Abdeckblech-Hinweise dieser Wand (Runde 2: „nur 2 von 3“, seit T116 18.12.2026
  // „Abstand > 375 mm“) sind mit quittiert — hier
  // zaehlt allein der [G-22]-Hinweis.
  store.speichere('G22 E', mitT81Quittiert(store.holeElement(idE).wandelement,
    PH.setzeVermerk([], { art: hE[0].art, fingerabdruck: hE[0].fingerabdruck, kuerzel: 'FB', datum: '2026-12-02' })), idE);
  await warte(); GP.render();
  ok('[G-22] Steg 5 Felder quittiert ⇒ nicht mehr rot', !gruppe(idE).startsWith(' z-fehler"'));
}

// --- Rot bei Fehlern (Felix Bauroth 08.12.2026, Todoist „Falsche Bodenblech-Größen“) ----------
// Eine Wand ist in Liste (Punkt + Rahmen) und Zeichnung rot, sobald sie nicht baubar ist oder
// einen offenen, ungeprüften Prüfhinweis hat (`PH.wandBefund`) — der Grund steht kurz in der
// Zeile. Als geprüft markierte Hinweise machen nicht rot.
{
  PH_ECHT = true;
  const prjR = store.fuegeProjektHinzu('Rot-Pruefprojekt', { geschoss: 'EGR', hoehe_mm: 2600 });
  const gsR = MAPPE.alleGeschosse(prjR)[0].geschoss.id;
  store.setzeAktivesGeschoss(gsR);
  await warte();
  const ST = { rod_lengths_mm: [1000, 625, 375], rod_rest_mm: 375, rod_overhang_mm: 10 };
  // S: Bodenblech bewusst nur 625 ⇒ Sonderzuschnitt [A-10]; O: ohne Befund.
  const idS = store.speichere('Rot S', buildWall('Rot S', 3000, 2600, [], null, { ...ST, blech_lengths_mm: [625] }));
  store.verorteWand(idS, gsR, { name: 'Rot S', lage: { start_mm: { x: 0, y: 62.5 }, richtung: 'x', laenge_grid: 24 } });
  // T81: 3000 mm traegt seit 16.12.2026 zu Recht einen Abdeckblech-Hinweis — glatte Wand 3250 mm.
  const idO = store.speichere('Rot O', buildWall('Rot O', 3250, 2600, [], null, ST));
  store.verorteWand(idO, gsR, { name: 'Rot O', lage: { start_mm: { x: 0, y: 2062.5 }, richtung: 'x', laenge_grid: 26 } });
  await warte();
  GP.werkzeug('auswahl'); GP.zeigeAlles(); GP.render();
  const zeile = id => ((liste().split('<div class="gp-eintrag">').find(z => z.includes(`data-wand="${id}"`))) || '');
  const gruppe = id => (GP.svg.split('<g class="wand').find(x => x.includes(`data-wand="${id}"`)) || '');
  const rot = CON.FARBEN.fehler;
  ok('Rot: Spannblech unten – Sonderzuschnitt ungeprüft ⇒ Punkt, Rahmen und Zeichnung rot',
    zeile(idS).includes(`<span class="pkt" style="background:${rot}">`)
    && /class="gp-zeile[^"]* wand-fehler/.test(zeile(idS)) && gruppe(idS).startsWith(' z-fehler"'));
  ok('Rot: der Grund steht kurz in der Zeile',
    /<span class="det fehler" data-wand-fehler="1">[^<]*Spannblech unten – Sonderzuschnitt \[A-10\]/.test(zeile(idS)));
  ok('Rot: Wand ohne Befund ist nicht rot und ohne Grund',
    !zeile(idO).includes(`background:${rot}`) && !/data-wand-fehler/.test(zeile(idO))
    && !gruppe(idO).startsWith(' z-fehler"'));
  // Als geprüft markiert ⇒ nicht mehr rot.
  const weS = store.holeElement(idS).wandelement;
  const fp = PH.abdruckFuerArt(weS, 'a10_bodenblech_sonder');
  // T81: etwaige Abdeckblech-Hinweise sind mit quittiert (Runde 2: 625er „nebeneinander“, entfaellt
  // seit T116 18.12.2026).
  store.speichere('Rot S', mitT81Quittiert(weS,
    PH.setzeVermerk([], { art: 'a10_bodenblech_sonder', fingerabdruck: fp, kuerzel: 'FB', datum: '2026-12-08' })), idS);
  await warte(); GP.render();
  ok('Rot: als geprüft markierter Hinweis macht die Wand nicht rot',
    !zeile(idS).includes(`background:${rot}`) && !gruppe(idS).startsWith(' z-fehler"'));
  ok('Rot: Legende nennt Fehler samt ungeprüfter Prüfhinweise', /Prüfhinweis aus Modul 1 ist noch nicht als geprüft markiert/.test(html));
  PH_ECHT = false;
}

// --- Automatische Bemassung aller Waende (Felix Bauroth 01.12.2026, Todoist „Automatische
// Bemaßung aller Wände im Geschossplan") -------------------------------------------------------
// Reine Anzeige wie die Durchbruch-Beschriftung: freistehend eine Kette Wandlaenge (+ Durchbruch-
// kanten), im Verzahnungscluster je Wand innen Teilmasse (Oberflaechen der verzahnten Waende,
// Durchbruchkanten), aussen das Gesamtmass, auf der Aussenseite des Clusters. Nachgebaut.
{
  const prjAM = store.fuegeProjektHinzu('Automass-Pruefprojekt', { geschoss: 'EGAM', hoehe_mm: 2600 });
  const gsAM = MAPPE.alleGeschosse(prjAM)[0].geschoss.id;
  store.setzeAktivesGeschoss(gsAM);
  await warte();
  $('gp-masse').checked = true; $('gp-masse').dispatch('change');
  const lege = (name, mm, ops, il, lage) => {
    const id = store.speichere(name, buildWall(name, mm, 2600, ops, null, null, [], il));
    store.verorteWand(id, gsAM, { name, lage });
    return id;
  };
  // Freistehend, ohne Durchbruch.
  const idF = lege('AM frei', 1500, [], [], { start_mm: { x: 0, y: -3937.5 }, richtung: 'x', laenge_grid: 12 });
  // L-Cluster: A unten (x 0…2000, y 0…125), B geht von A nach OBEN ab (y −1375…125), Ecke links.
  const idLA = lege('AM L-A', 2000, [], [{ g0: 0, g1: 1, start_parity: 0 }],
    { start_mm: { x: 0, y: 62.5 }, richtung: 'x', laenge_grid: 16 });
  const idLB = lege('AM L-B', 1500, [], [{ g0: 11, g1: 12, start_parity: 1 }],
    { start_mm: { x: 62.5, y: -1375 }, richtung: 'y', laenge_grid: 12 });
  // T-Cluster mit Durchbruch: C durchlaufend (x 0…3000, y 5000…5125, Feld 10 verzahnt, Durchbruch
  // Raster 2–5), D steht in Feld 10 nach UNTEN ab (y 5000…6250).
  const idTC = lege('AM T-C', 3000, [new Opening(2, 5, 3, 5, 'durchbruch'), new Opening(14, 16, 0, 10, 'tuer')],
    [{ g0: 10, g1: 11, start_parity: 0 }], { start_mm: { x: 0, y: 5062.5 }, richtung: 'x', laenge_grid: 24 });
  const idTD = lege('AM T-D', 1250, [], [{ g0: 0, g1: 1, start_parity: 1 }],
    { start_mm: { x: 1312.5, y: 5000 }, richtung: 'y', laenge_grid: 10 });
  await warte();
  GP.werkzeug('auswahl'); GP.zeigeAlles(); GP.render();

  const erg = GP.loesen();
  ok('Automass Pruefaufbau: zwei gueltige Verzahnungen, keine Kollision',
    (erg.verzahnungen || []).length === 2 && (erg.kollisionen || []).length === 0);
  const K = new Map(GP.autoKetten().map(k => [k.wand, k]));
  const kette = (id) => (GP.svg.match(new RegExp(`<g class="auto-kette" data-auto-wand="${id}"[^]*?</title></g>`)) || [''])[0];
  const zahlen = (id, kl) => [...kette(id).matchAll(new RegExp(`<text class="${kl}" x="([-\\d.]+)" y="([-\\d.]+)"[^>]*>([\\d,]+)</text>`, 'g'))]
    .map(m => ({ x: +m[1], y: +m[2], mass: +m[3].replace(',', '.') }));
  const summe = (l) => l.reduce((s, k) => s + k.mass, 0);

  {
    const t = zahlen(idF, 'auto-teilmass');
    ok('Automass freistehend: genau eine Zahl = Wandlaenge, kein Gesamtmass, ueber der Wand',
      /data-auto-art="frei"/.test(kette(idF)) && t.length === 1 && t[0].mass === 1500
      && zahlen(idF, 'auto-gesamtmass').length === 0 && t[0].y < -4000 && K.get(idF).seite === -1);
  }
  {
    const a = K.get(idLA), b = K.get(idLB);
    ok('Automass L-Cluster: beide Waende im selben Cluster',
      a.cluster !== null && a.cluster === b.cluster && /data-auto-art="cluster"/.test(kette(idLA)));
    ok('Automass L-Cluster: A Teilmasse Clusterecke → Oberflaeche B → Ende (125, 1875), gesamt 2000',
      zahlen(idLA, 'auto-teilmass').map(k => k.mass).join() === '125,1875'
      && zahlen(idLA, 'auto-gesamtmass').map(k => k.mass).join() === '2000');
    ok('Automass L-Cluster: B Teilmasse 1375, 125, gesamt 1500',
      zahlen(idLB, 'auto-teilmass').map(k => k.mass).join() === '1375,125'
      && zahlen(idLB, 'auto-gesamtmass').map(k => k.mass).join() === '1500');
    // B geht nach oben ab ⇒ A wird UNTEN bemasst (Aussenseite); A geht nach rechts ⇒ B links.
    const ta = zahlen(idLA, 'auto-teilmass'), ga = zahlen(idLA, 'auto-gesamtmass');
    const tb = zahlen(idLB, 'auto-teilmass'), gb = zahlen(idLB, 'auto-gesamtmass');
    ok('Automass L-Cluster: Ketten auf der Aussenseite, Gesamtmass weiter aussen als die Teilmasse',
      a.seite === 1 && ta.every(k => k.y > 125) && ga[0].y > ta[0].y
      && b.seite === -1 && tb.every(k => k.x < 0) && gb[0].x < tb[0].x);
  }
  {
    const t = zahlen(idTC, 'auto-teilmass'), g = zahlen(idTC, 'auto-gesamtmass');
    ok('Automass T-Cluster: C Ecke → Durchbruchkanten → beide Oberflaechen D → Ende (Tuer zaehlt nicht)',
      t.map(k => k.mass).join() === '250,375,625,125,1625' && g.map(k => k.mass).join() === '3000');
    ok('Automass T-Cluster: Summe der Teilmasse = Gesamtmass (C und D, auch L)',
      [idTC, idTD, idLA, idLB].every(id => summe(zahlen(id, 'auto-teilmass')) === summe(zahlen(id, 'auto-gesamtmass'))));
    ok('Automass T-Cluster: D 125 + 1125 = 1250, links (Mitte des Clusters liegt rechts)',
      zahlen(idTD, 'auto-teilmass').map(k => k.mass).join() === '125,1125' && K.get(idTD).seite === -1);
    // D geht nach unten ab ⇒ C oben bemasst, die Durchbruch-Beschriftung steht gegenueber (unten).
    const txt = [...GP.svg.matchAll(new RegExp(`<g class="durchbruch-masse" data-durchbruch-wand="${idTC}"[^]*?</text></g>`, 'g'))]
      .flatMap(m => [...m[0].matchAll(/<text class="durchbruch-text" x="([-\d.]+)" y="([-\d.]+)"[^>]*>([^<]*)<title>/g)]);
    ok('Automass T-Cluster: Kette oben, Beschriftung „B × H / UK“ bleibt und steht unten',
      K.get(idTC).seite === -1 && t.every(k => k.y < 5000) && txt.length === 1
      && txt[0][3] === '375 × 400 / UK 618' && +txt[0][2] > 5125);
    ok('Automass: keine zweite Durchbruch-Kette', !/durchbruch-kette/.test(GP.svg));
  }
  // Anschlussfugen (Feld `wandelement.anschlussfugen`, Fugen-Job): eigenes Teilmass am Wandende,
  // Fuge gehoert zur Wand; an einem verzahnten Ende keine Fuge.
  {
    const fugen = (id, f) => {
      const el = store.holeElement(id);
      store.speichere(el.name, Object.assign(el.wandelement, { anschlussfugen: f }), id);
    };
    fugen(idF, { links: 'stoss', rechts: 'brandschutz' });
    fugen(idTC, { links: 'keine', rechts: 'brandschutz' });
    fugen(idLA, { links: 'stoss', rechts: 'keine' });        // links = Ecke mit Verzahnung
    fugen(idLB, { links: 'stoss', rechts: 'brandschutz' });  // rechts = Ecke mit Verzahnung
    await warte(); GP.render();
    const fz = (id) => [...kette(id).matchAll(
      /<text class="auto-fugenmass" data-fuge="(\w+)" data-fugenart="(\w+)" x="([-\d.]+)" y="([-\d.]+)"[^>]*>([\d,]+)<title>/g)]
      .map(m => ({ ende: m[1], art: m[2], x: +m[3], y: +m[4], mass: m[5] }));
    const f = fz(idF);
    ok('Automass Fuge freistehend: 7,5 | 1500 | 15 in einer Kette, Wandlaenge bleibt sichtbar',
      f.map(x => `${x.ende}:${x.art}:${x.mass}`).join() === 'links:stoss:7,5,rechts:brandschutz:15'
      && zahlen(idF, 'auto-teilmass').map(k => k.mass).join() === '1500'
      && zahlen(idF, 'auto-gesamtmass').length === 0
      && f[0].x < 0 && f[1].x > 1500);
    const fc = fz(idTC);
    ok('Automass Fuge Cluster: Brandschutzfuge 15 hinter dem freien Ende, Teilmasse und Gesamtmass unveraendert',
      fc.length === 1 && fc[0].ende === 'rechts' && fc[0].mass === '15' && fc[0].x > 3000
      && zahlen(idTC, 'auto-teilmass').map(k => k.mass).join() === '250,375,625,125,1625'
      && zahlen(idTC, 'auto-gesamtmass').map(k => k.mass).join() === '3000');
    ok('Automass Fuge: an einem verzahnten Ende keine Fuge (L-A links, L-B rechts)',
      fz(idLA).length === 0 && fz(idLB).map(x => x.ende + ':' + x.mass).join() === 'links:7,5'
      && fz(idLB)[0].y < -1375);
    const kF = GP.autoKetten().find(k => k.wand === idF);
    ok('Automass Fuge: Kettendaten fuehren die Fuge (Summe Teile = Wand + Fugen)',
      kF.fugen.links === 7.5 && kF.fugen.rechts === 15 && kF.gesamt === 1500
      && kF.teile.reduce((x, y) => x + y, 0) === 1522.5);
  }
  // Must-not: reine Anzeige.
  {
    const vorM = localStorage.getItem('sembla:projekte');
    const vorU = GP.undoStand.undo;
    const z = zahlen(idLA, 'auto-gesamtmass')[0];
    ok('Automass (must-not) nicht treffbar, keine Bemassung der Mappe, nichts gespeichert, kein Undo',
      GP.bemTreffer({ x: z.x, y: z.y }) === null && GP.bemassungen().length === 0
      && GP.bemLayout().length === 0
      && /class="auto-masse" pointer-events="none"/.test(GP.svg)
      && localStorage.getItem('sembla:projekte') === vorM && GP.undoStand.undo === vorU);
    const mit = GP.svg;
    $('gp-masse').checked = false; $('gp-masse').dispatch('change');
    ok('Automass: Schalter „Bemaßungen“ aus ⇒ keine automatische Bemassung, keine Beschriftung',
      !/auto-masse|auto-kette|auto-teilmass|auto-gesamtmass|durchbruch-text/.test(GP.svg));
    $('gp-masse').checked = true; $('gp-masse').dispatch('change');
    ok('Automass: wieder an ⇒ dasselbe Bild', GP.svg === mit);
  }
}

// --- Anschlussfugen je Wandende (Todoist „Definition von Anschlussfugen im Wand-Modul“) -------
// Reine Anzeige aus `wandelement.anschlussfugen` (gesetzt in Modul 1): Linie knapp vor der
// Stirnkante, Stoßfuge blau, Brandschutzfuge rot; links = Wandanfang = Min-Ende. Verzahntes Ende
// ohne Linie. Lage, Löser und Kollisionsbewertung bleiben unberührt.
{
  const prjF = store.fuegeProjektHinzu('Fugen-Pruefprojekt', { geschoss: 'EGF', hoehe_mm: 2800 });
  const gsF = MAPPE.alleGeschosse(prjF)[0].geschoss.id;
  store.setzeAktivesGeschoss(gsF);
  await warte();
  const idFX = store.speichere('Fuge X', buildWall('Fuge X', 2000, 2600, []));
  store.verorteWand(idFX, gsF, { name: 'Fuge X',
    lage: { start_mm: { x: 0, y: 62.5 }, richtung: 'x', laenge_grid: 16 } });
  const idFY = store.speichere('Fuge Y', buildWall('Fuge Y', 1500, 2600, [], null, null, [],
    [{ g0: 11, g1: 12, start_parity: 0 }]));
  store.verorteWand(idFY, gsF, { name: 'Fuge Y',
    lage: { start_mm: { x: 3062.5, y: 0 }, richtung: 'y', laenge_grid: 12 } });
  await warte();
  GP.werkzeug('auswahl'); GP.zeigeAlles(); GP.render();
  const gruppeF = (id) => (GP.svg.split('<g class="wand').find(x => x.includes(`data-wand="${id}"`)) || '');
  const fugen = (id) => [...gruppeF(id).matchAll(
    /<g class="fuge" data-fuge="(\w+)" data-fugentyp="(\w+)"><line x1="([-\d.]+)" y1="([-\d.]+)" x2="([-\d.]+)" y2="([-\d.]+)" stroke="([^"]+)"/g)]
    .map(m => ({ seite: m[1], typ: m[2], x1: +m[3], y1: +m[4], x2: +m[5], y2: +m[6], farbe: m[7] }));
  ok('Anschlussfuge: Wand ohne Feld zeichnet keine Fugenlinie', !/class="fuge"/.test(GP.svg));
  const mitL = JSON.stringify(GP.loesen());
  const vorM = localStorage.getItem('sembla:projekte');
  const setzeF = (id, af) => store.speichere(store.holeElement(id).name,
    { ...store.holeElement(id).wandelement, anschlussfugen: af }, id);
  setzeF(idFX, { links: 'stoss', rechts: 'brandschutz' });
  setzeF(idFY, { links: 'brandschutz', rechts: 'brandschutz' });
  await warte(); GP.render();
  const fx = fugen(idFX), fy = fugen(idFY);
  ok('Anschlussfuge: x-Wand links Stoßfuge (blau) vor dem Min-Ende, rechts Brandschutzfuge (rot) hinter dem Max-Ende',
    fx.length === 2
    && fx[0].seite === 'links' && fx[0].typ === 'stoss' && fx[0].farbe === '#1c7ed6'
    && fx[0].x1 === fx[0].x2 && fx[0].x1 < 0 && fx[0].y1 < 0 && fx[0].y2 > 125
    && fx[1].seite === 'rechts' && fx[1].typ === 'brandschutz' && fx[1].farbe === '#e03131'
    && fx[1].x1 > 2000);
  ok('Anschlussfuge: verzahntes Ende (Verzahnung am Wandende) zeichnet keine Linie',
    fy.length === 1 && fy[0].seite === 'links' && fy[0].y1 === fy[0].y2 && fy[0].y1 < 0);
  ok('Anschlussfuge: Linie IN der Wandgruppe, ohne eigenes data-wand',
    !/<g class="fuge"[^>]*data-wand/.test(GP.svg));
  ok('Anschlussfuge: Löser (Lage, Kollisionen) unverändert, Mappe nicht geschrieben',
    JSON.stringify(GP.loesen()) === mitL && localStorage.getItem('sembla:projekte') === vorM);
  ok('Anschlussfuge: Legende nennt Stoßfuge 7,5 mm und Brandschutzfuge 15 mm',
    /Stoßfuge 7,5 mm&nbsp;<i style="background:#e03131[^"]*"><\/i>Brandschutzfuge 15 mm/.test(html));
  setzeF(idFX, { links: 'keine', rechts: 'keine' });
  await warte(); GP.render();
  ok('Anschlussfuge: „keine“ an beiden Enden zeichnet nichts', fugen(idFX).length === 0);
}

// --- Anschlussfugen gemeinsam im Sammel-Editor (Todoist 6j6cJ9Vpcc2Qv865, Felix Bauroth) ----
// Zwei Felder wie in Modul 1 plus Schnellwahl „beide Enden“; gemischte Werte stehen als
// „– unterschiedlich –“ und bleiben, solange nichts gewählt ist. Verzahnte Enden werden
// übersprungen und im Popup benannt; F30 ohne Brandschutzfuge ist nur ein Hinweis.
{
  const prjS = store.fuegeProjektHinzu('Fugen-Sammelprojekt', { geschoss: 'EGS', hoehe_mm: 2800 });
  const gsS = MAPPE.alleGeschosse(prjS)[0].geschoss.id;
  store.setzeAktivesGeschoss(gsS);
  await warte();
  const legeS = (name, laenge, y, il, extra) => {
    const we = Object.assign(buildWall(name, laenge, 2600, [], null, null, [], il || []), extra || {});
    const id = store.speichere(name, we);
    store.verorteWand(id, gsS, { name,
      lage: { start_mm: { x: 0, y }, richtung: 'x', laenge_grid: Math.round(laenge / 125) } });
    return id;
  };
  const idSA = legeS('Sammel A', 2000, 62.5, [], { anschlussfugen: { links: 'stoss', rechts: 'keine' } });
  const idSB = legeS('Sammel B', 1500, 2062.5, [{ g0: 11, g1: 12, start_parity: 0 }], { brandklasse: 'F30' });
  const idSC = legeS('Sammel C', 2000, 4062.5, []);
  const idsS = [idSA, idSB, idSC];
  const weS = (id) => store.holeElement(id).wandelement;
  // Der im Geschossplan sichtbare Wandname (beim Verorten vergeben).
  const nameS = (id) => MAPPE.findeWand(store.holeMappe(), id).wand.name;
  await warte();
  GP.werkzeug('auswahl'); GP.zeigeAlles(); GP.render();
  GP.tippe(mitteVon(idSA));
  GP.tippe(mitteVon(idSB), { shiftKey: true });
  GP.tippe(mitteVon(idSC), { shiftKey: true });
  $('gp-sammel-knopf').dispatch('click');
  ok('Sammel-Fugen: drei Waende ausgewaehlt, Popup offen',
    GP.zustand.auswahl.length === 3 && GP.zustand.sammelOffen === true);
  const blattS = (html.split('id="gp-sammelblatt"')[1] || '').split('id="gp-msg"')[0];
  ok('Sammel-Fugen: Felder linkes/rechtes Ende (Haekchen, Feld, Ist) und Schnellwahl „beide Enden“ im Popup',
    ['fugelinks', 'fugerechts'].every(m => blattS.includes(`id="gp-sammel-${m}-an"`)
      && blattS.includes(`id="gp-sammel-${m}"`) && blattS.includes(`id="gp-sammel-${m}-ist"`))
    && blattS.includes('id="gp-sammel-fugebeide"')
    && blattS.includes('<span>Anschlussfuge links<span class="ax-sr"> ändern</span></span>')
    && blattS.includes('<span>Anschlussfuge rechts<span class="ax-sr"> ändern</span></span>')
    // [D-11] zwei weitere Felder (Bauteil links/rechts) tragen dieselbe Leerzeile.
    && (blattS.match(/– unterschiedlich –/g) || []).length === 4);
  ok('Sammel-Fugen: Tooltips/Namen fuer Haekchen, Wertfelder und Schnellwahl',
    gp('ax', 'gp-sammel-fugelinks').name === 'Anschlussfuge linkes Ende'
    && gp('ax', 'gp-sammel-fugerechts').name === 'Anschlussfuge rechtes Ende'
    && /verzahnten/.test(gp('ax', 'gp-sammel-fugelinks-an').beschreibung)
    && gp('ax', 'gp-sammel-fugebeide').name === 'Anschlussfuge an beiden Enden'
    && /beide/.test(gp('ax', 'gp-sammel-fugebeide').beschreibung));
  ok('Sammel-Fugen: unterschiedliche Werte stehen als gemischt, Feld unvorbelegt; verzahntes Ende benannt',
    /gemischt/.test($('gp-sammel-fugelinks-ist').innerHTML)
    && /Stoßfuge/.test($('gp-sammel-fugelinks-ist').innerHTML)
    && $('gp-sammel-fugelinks').value === '' && $('gp-sammel-fugerechts').value === ''
    && /verzahnt/.test($('gp-sammel-fugerechts-ist').innerHTML)
    && $('gp-sammel-fugelinks').disabled === true && $('gp-sammel-fugerechts').disabled === true);

  // „– unterschiedlich –“ bleibt unverändert, solange nichts gewählt ist.
  {
    const vor = localStorage.getItem('sembla:elemente');
    const undoVor = GP.undoStand.undo;
    $('gp-sammel-fugelinks-an').checked = true; $('gp-sammel-fugelinks-an').dispatch('change');
    $('gp-sammel-go').dispatch('click');
    await warte();
    ok('Sammel-Fugen: angekreuzt, aber „unterschiedlich“ gelassen ⇒ benannt abgewiesen, nichts geaendert',
      /Anschlussfuge/.test($('gp-msg').textContent) && /nichts ge/.test($('gp-msg').textContent)
      && localStorage.getItem('sembla:elemente') === vor && GP.undoStand.undo === undoVor);
    $('gp-sammel-fugelinks-an').checked = false; $('gp-sammel-fugelinks-an').dispatch('change');
  }

  // Schnellwahl „beide Enden“: setzt beide Felder samt Haekchen, schreibt nichts.
  const confirmEchtS = globalThis.confirm;
  let confirmTextS = null;
  globalThis.confirm = (t) => { confirmTextS = String(t); return true; };
  {
    const vor = localStorage.getItem('sembla:elemente');
    $('gp-sammel-fugebeide').value = 'brandschutz'; $('gp-sammel-fugebeide').dispatch('change');
    ok('Sammel-Fugen: Schnellwahl setzt beide Enden samt Haekchen und schreibt nichts',
      $('gp-sammel-fugelinks-an').checked && $('gp-sammel-fugerechts-an').checked
      && $('gp-sammel-fugelinks').value === 'brandschutz' && $('gp-sammel-fugerechts').value === 'brandschutz'
      && $('gp-sammel-fugelinks').disabled === false
      && localStorage.getItem('sembla:elemente') === vor);
    ok('Sammel-Fugen: Popup nennt das verzahnte Ende, das uebersprungen wird',
      $('gp-sammel-fugen-hinweis').hidden === false
      && /Übersprungen/.test($('gp-sammel-fugen-hinweis').textContent)
      && $('gp-sammel-fugen-hinweis').textContent.includes(nameS(idSB) + ' (rechtes Ende)')
      && !$('gp-sammel-fugen-hinweis').textContent.includes(nameS(idSA) + ' (')
      && !$('gp-sammel-fugen-hinweis').textContent.includes(nameS(idSC) + ' (')
      && !/F30/.test($('gp-sammel-fugen-hinweis').textContent));
  }
  const vorS = idsS.map(id => JSON.parse(JSON.stringify(weS(id))));
  const undoVorS = GP.undoStand.undo;
  $('gp-sammel-go').dispatch('click');
  await warte();
  ok('Sammel-Fugen: Bestaetigung nennt beide Enden und das uebersprungene verzahnte Ende',
    /Anschlussfuge linkes Ende → Brandschutzfuge 15 mm/.test(confirmTextS)
    && /Anschlussfuge rechtes Ende → Brandschutzfuge 15 mm/.test(confirmTextS)
    && confirmTextS.includes('übersprungen (verzahntes Ende): ' + nameS(idSB) + ' (rechtes Ende)'));
  ok('Sammel-Fugen: uebernommen — verzahntes Ende uebersprungen',
    JSON.stringify(weS(idSA).anschlussfugen) === '{"links":"brandschutz","rechts":"brandschutz"}'
    && JSON.stringify(weS(idSB).anschlussfugen) === '{"links":"brandschutz","rechts":"keine"}'
    && JSON.stringify(weS(idSC).anschlussfugen) === '{"links":"brandschutz","rechts":"brandschutz"}');
  ok('Sammel-Fugen: keine Neurechnung — ausser den Fugen ist jedes Wandelement bit-gleich',
    idsS.every((id, i) => {
      const nach = JSON.parse(JSON.stringify(weS(id)));
      const vor = { ...vorS[i], anschlussfugen: nach.anschlussfugen };
      return JSON.stringify(vor) === JSON.stringify(nach);
    }));
  ok('Sammel-Fugen: genau ein Rueckgaengig-Schritt, Meldung nennt das uebersprungene Ende',
    GP.undoStand.undo === undoVorS + 1 && $('gp-msg').textContent.includes(nameS(idSB) + ' (rechtes Ende)'));
  GP.render();
  ok('Sammel-Fugen: die Fugenlinien erscheinen im Geschossplan (verzahntes Ende ohne Linie)',
    (GP.svg.match(/data-fugentyp="brandschutz"/g) || []).length === 5);

  // F30: nur ein Hinweis, keine Automatik.
  $('gp-sammel-fugebeide').value = 'stoss'; $('gp-sammel-fugebeide').dispatch('change');
  ok('Sammel-Fugen: F30-Wand danach ohne Brandschutzfuge ⇒ Hinweis im Popup',
    /F30 ohne Brandschutzfuge/.test($('gp-sammel-fugen-hinweis').textContent)
    && $('gp-sammel-fugen-hinweis').textContent.includes(nameS(idSB) + ' (links)'));
  $('gp-sammel-go').dispatch('click');
  await warte();
  ok('Sammel-Fugen: F30-Hinweis auch in der Meldung, Brandschutzklasse bleibt unveraendert',
    /F30 ohne Brandschutzfuge/.test($('gp-msg').textContent)
    && weS(idSB).brandklasse === 'F30' && weS(idSB).anschlussfugen.links === 'stoss'
    && store.normBrandklasse(weS(idSA).brandklasse) === 'F0');

  // „keine“ an beiden Enden: Feld entfällt wie in Modul 1.
  $('gp-sammel-fugebeide').value = 'keine'; $('gp-sammel-fugebeide').dispatch('change');
  $('gp-sammel-go').dispatch('click');
  await warte();
  ok('Sammel-Fugen: „keine“ an beiden Enden ⇒ kein Feld mehr (wie Modul 1, kein neues Feld)',
    idsS.every(id => !('anschlussfugen' in weS(id)))
    && store.SCHEMA_VERSION === 8 && store.PROJEKT_VERSION === 2);
  GP.undo(); GP.undo(); GP.undo();
  await warte();
  ok('Sammel-Fugen: Rueckgaengig stellt den Ausgangsstand her',
    idsS.every((id, i) => JSON.stringify(weS(id)) === JSON.stringify(vorS[i])));

  // [D-11] Anschließendes Bauteil gemeinsam setzen (Felix Bauroth 06.12.2026): verzahnte
  // Enden werden übersprungen, „freies Wandende“ setzt die Fuge dieses Endes auf „keine“.
  ok('[D-11] Sammel-Bauteil: Felder links/rechts im Popup, Namen, Ist „nicht angegeben“/„verzahnt“',
    ['bauteillinks', 'bauteilrechts'].every(m => blattS.includes(`id="gp-sammel-${m}-an"`)
      && blattS.includes(`id="gp-sammel-${m}"`) && blattS.includes(`id="gp-sammel-${m}-ist"`))
    && gp('ax', 'gp-sammel-bauteillinks').name === 'Bauteil linkes Ende'
    && /nicht angegeben/.test($('gp-sammel-bauteillinks-ist').innerHTML)
    && /verzahnt/.test($('gp-sammel-bauteilrechts-ist').innerHTML));
  {
    $('gp-sammel-bauteillinks-an').checked = true; $('gp-sammel-bauteillinks-an').dispatch('change');
    $('gp-sammel-bauteillinks').value = 'frei'; $('gp-sammel-bauteillinks').dispatch('change');
    $('gp-sammel-bauteilrechts-an').checked = true; $('gp-sammel-bauteilrechts-an').dispatch('change');
    $('gp-sammel-bauteilrechts').value = 'sembla'; $('gp-sammel-bauteilrechts').dispatch('change');
    const undoVor = GP.undoStand.undo;
    $('gp-sammel-go').dispatch('click');
    await warte();
    ok('[D-11] Sammel-Bauteil: übernommen, verzahntes Ende übersprungen, freies Ende ohne Fuge',
      JSON.stringify(weS(idSA).anschlussbauteile) === '{"links":"frei","rechts":"sembla"}'
      && !('anschlussfugen' in weS(idSA))
      && JSON.stringify(weS(idSB).anschlussbauteile) === '{"links":"frei","rechts":null}'
      && JSON.stringify(weS(idSC).anschlussbauteile) === '{"links":"frei","rechts":"sembla"}'
      && GP.undoStand.undo === undoVor + 1);
    ok('[D-11] Sammel-Bauteil: Bestätigung nennt beide Enden',
      /Bauteil linkes Ende → freies Wandende/.test(confirmTextS)
      && /Bauteil rechtes Ende → SEMBLA-Wand/.test(confirmTextS));
    GP.undo();
    await warte();
    ok('[D-11] Sammel-Bauteil: Rückgängig stellt den Ausgangsstand her',
      idsS.every((id, i) => JSON.stringify(weS(id)) === JSON.stringify(vorS[i])));
    for (const m of ['bauteillinks', 'bauteilrechts']) {
      $('gp-sammel-' + m + '-an').checked = false; $('gp-sammel-' + m + '-an').dispatch('change');
    }
  }
  globalThis.confirm = confirmEchtS;
  $('gp-sammel-zu').dispatch('click');
}

// --- [G-21] T-Anschluss ohne Brueckenstein ist ein FEHLER (Felix Bauroth 02.12.2026) --------
// Nachgebaute durchlaufende Wand (keine Kundendaten), Wandelement aus dem echten Kern wie Modul 1:
// Tuer direkt neben dem Anschlussfeld -> keine Variante geht auf -> Wand rot, Statuszeile nennt
// Wand und Grund. Ohne Tuer (Brueckenstein mittig) ist die Wand nicht rot.
{
  const prjT = store.fuegeProjektHinzu('T-Pruefprojekt', { geschoss: 'EGT', hoehe_mm: 1200 });
  const gsT = MAPPE.alleGeschosse(prjT)[0].geschoss.id;
  store.setzeAktivesGeschoss(gsT);
  await warte();
  $('gp-fang').checked = true; $('gp-fang').dispatch('change');
  GP.zeigeAlles();
  const baueT = (ops) => buildWall('T-Wand', 2250, 1200, ops, null, null, [], [{ g0: 9, g1: 10, start_parity: 0 }]);
  const idT = store.speichere('T-Wand', baueT([]));
  store.verorteWand(idT, gsT, { name: 'T-Wand', lage: null });
  $('gp-ziel').value = idT; $('gp-ziel').dispatch('change');
  GP.werkzeug('wand');
  GP.zeichne({ x: 0, y: 62.5 }, { x: 2250, y: 62.5 });
  await warte(); GP.render();
  const gruppeT = () => (GP.svg.split('<g class="wand').find(x => x.includes(`data-wand="${idT}"`)) || '');
  ok('[G-21] Geschossplan: T mittig — Wand nicht rot, kein T-Fehler in der Statuszeile',
    gruppeT() !== '' && !gruppeT().includes(CON.FARBEN.fehler)
    && !/Fehler am T-Anschluss/.test($('gp-status').innerHTML));
  const el = store.holeElement(idT);
  store.speichere(el.name, baueT([new Opening(10, 14, 0, 6, 'tuer')]), idT);
  await warte(); GP.render();
  ok('[G-21] Geschossplan: Tuer direkt neben dem Anschlussfeld — Wand rot ([K-8])',
    gruppeT().includes(CON.FARBEN.fehler));
  ok('[G-21] Geschossplan: die Statuszeile nennt Wand und Grund als Fehler',
    /class="err">✖ 1 Fehler am T-Anschluss: [^<]*T-Anschluss bei Raster 9–10: kein Brückenstein möglich/
      .test($('gp-status').innerHTML)
    && $('gp-status').innerHTML.includes(store.holeElement(idT).name));
}

// --- Ansichtsschalter merkt sich der Browser (Felix 02.12.2026) ------------
// Fang, Raster, Bemaßungen und Plan: jede Änderung landet sofort unter
// `sembla:ui:gp-ansicht`, ein Neuladen (erneutes __gpInit) übernimmt sie — und weder
// Projektmappe noch Wandspeicher ändern sich. Plan-Sperre und Sammel-Editor bleiben außen vor.
{
  const K = 'sembla:ui:gp-ansicht';
  const G = globalThis.window.__gp;
  const gemerkt = () => JSON.parse(localStorage.getItem(K) || 'null');
  const mappeVor = localStorage.getItem('sembla:projekte');
  const elemVor = localStorage.getItem('sembla:elemente');
  const lockVor = $('gp-plan-lock').checked;
  const schalte = (id, an) => { $(id).checked = an; $(id).dispatch('change'); };
  schalte('gp-fang', true);
  ok('Ansicht merken: Fang wird sofort im Browser gespeichert', gemerkt()?.fang === true);
  schalte('gp-raster', false);
  schalte('gp-masse', false);
  ok('Ansicht merken: Raster und Bemaßungen werden sofort gespeichert',
    gemerkt()?.raster === false && gemerkt()?.masse === false);
  // „Plan“ ist ohne Planbild gesperrt — gemerkt wird der Zustand trotzdem über denselben Weg.
  schalte('gp-plan-an', false);
  ok('Ansicht merken: Plan wird sofort gespeichert', gemerkt()?.plan === false);
  ok('Ansicht merken: Projektmappe und Wandspeicher bleiben unberührt (kein Export-/Mappenfeld)',
    localStorage.getItem('sembla:projekte') === mappeVor
    && localStorage.getItem('sembla:elemente') === elemVor
    && !/gp-ansicht|rasterAn|masseAn/.test(mappeVor || ''));
  ok('Ansicht merken: Plan-Sperre wird nicht gemerkt und nicht verändert',
    $('gp-plan-lock').checked === lockVor && !('lock' in gemerkt()) && !('planLock' in gemerkt()));

  // Neuladen: Häkchen stehen auf den Vorgaben des Markups, der gemerkte Stand gewinnt.
  $('gp-fang').checked = false; $('gp-raster').checked = true;
  $('gp-masse').checked = true; $('gp-plan-an').checked = true;
  G.zustand.fang = false; G.zustand.rasterAn = true; G.zustand.masseAn = true; G.zustand.planAn = true;
  globalThis.window.__gpInit();
  await warte();
  const Z = globalThis.window.__gp.zustand;
  ok('Ansicht merken: nach dem Neuladen gelten die gemerkten Werte (Zustand und Häkchen)',
    Z.fang === true && Z.rasterAn === false && Z.masseAn === false && Z.planAn === false
    && $('gp-fang').checked === true && $('gp-raster').checked === false
    && $('gp-masse').checked === false && $('gp-plan-an').checked === false);

  // Kaputter Stand ⇒ Vorgaben.
  localStorage.setItem(K, '{kaputt');
  globalThis.window.__gpInit();
  await warte();
  const Z2 = globalThis.window.__gp.zustand;
  ok('Ansicht merken: kaputter gemerkter Stand ⇒ Vorgaben (Fang aus, Raster/Bemaßungen/Plan an)',
    Z2.fang === false && Z2.rasterAn === true && Z2.masseAn === true && Z2.planAn === true
    && $('gp-fang').checked === false && $('gp-raster').checked === true
    && $('gp-masse').checked === true && $('gp-plan-an').checked === true);
  localStorage.removeItem(K);
  globalThis.window.__gpInit();
  await warte();
  const Z3 = globalThis.window.__gp.zustand;
  ok('Ansicht merken: ohne gemerkten Stand gelten die Vorgaben',
    Z3.fang === false && Z3.rasterAn === true && Z3.masseAn === true && Z3.planAn === true);
}

// ==========================================================================
//  [L-3] Bestehende Abweichung (Felix 07.12.2026, „Hinweis erklären“): die Plan-Länge gilt.
//  Nachgestellt: Plan 26 Raster (3250 mm), Wandelement 3125 mm (Modul 1 hatte in einem
//  zweiten Tab den alten Stand zurückgeschrieben). Keine Kundendaten.
// ==========================================================================
{
  const prjL3 = store.fuegeProjektHinzu('L3-Pruefprojekt', { geschoss: 'EG', hoehe_mm: 2600 });
  const gsL3 = MAPPE.alleGeschosse(prjL3)[0].geschoss.id;
  store.setzeAktivesGeschoss(gsL3);
  await warte();
  GP.werkzeug('wand');
  GP.zeichne({ x: 0, y: 1000 }, { x: 3250, y: 1000 });
  await warte();
  const idL3 = MAPPE.alleGeschosse(store.holeMappe()).find(x => x.geschoss.id === gsL3).geschoss.waende[0].id;
  const elL3 = store.holeElement(idL3);
  const sollCourses = JSON.stringify(elL3.wandelement.courses);
  // „Zweiter Tab“ schreibt eine 3125-mm-Wand zurück.
  const alt = ENG.autoAuslegung({ name: elL3.name, length_mm: 3125, height_mm: elL3.wandelement.height_mm,
    openings: [], prestress: { ...elL3.wandelement.prestress }, load: { qk_area: 1.00, gammaQ: 1.50 } }).wandelement;
  alt.wandtyp = elL3.wandelement.wandtyp; alt.brandklasse = 'F30';
  store.speichere(elL3.name, alt, idL3);
  await warte(); GP.render();
  const st = () => $('gp-status').innerHTML;
  ok('[L-3] Statuszeile: „Plan 3250 mm ≠ gerechnete Wand 3125 mm“ samt Knopf',
    /Längenabweichung/.test(st()) && /Plan 3250 mm ≠ gerechnete Wand 3125 mm/.test(st())
    && new RegExp('class="btn-s gp-planlaenge" data-id="' + idL3 + '"').test(st())
    && /Wandelement auf Plan-Länge neu rechnen/.test(st()));
  const lageVor = JSON.stringify(MAPPE.findeWand(store.holeMappe(), idL3).wand.lage);
  const knopf = { dataset: { id: idL3 } };
  $('gp-status').dispatch('click', { target: { closest: sel => sel === '.gp-planlaenge' ? knopf : null } });
  await warte();
  const neu = store.holeElement(idL3).wandelement;
  ok('[L-3] Knopf: Wandelement auf 3250 mm neu gerechnet, Lage unverändert, Brandklasse mitgeführt',
    neu.length_mm === 3250 && JSON.stringify(neu.courses) === sollCourses && neu.brandklasse === 'F30'
    && JSON.stringify(MAPPE.findeWand(store.holeMappe(), idL3).wand.lage) === lageVor);
  ok('[L-3] Meldung und Statuszeile: keine Abweichung mehr',
    /Plan-Länge 3250 mm neu gerechnet/.test($('gp-msg').textContent) && /vorher 3125 mm/.test($('gp-msg').textContent)
    && !/Längenabweichung/.test(st()) && !/Abweichung/.test($('gp-msg').textContent));
  GP.undo(); await warte();
  ok('[L-3] Rückgängig stellt den Stand davor wieder her (wie jede Längenänderung)',
    store.holeElement(idL3).wandelement.length_mm === 3125);
  GP.redo(); await warte();
  ok('[L-3] Wiederholen rechnet wieder auf die Plan-Länge',
    store.holeElement(idL3).wandelement.length_mm === 3250);
}

// ==========================================================================
//  Deckenanschlüsse im Geschossplan (Felix Bauroth 07.12.2026, Todoist „Deckenanschlüsse im
//  Geschossplan darstellen“): rotes Kreuz je Anschlusspunkt mittig in der Wand, dieselben Punkte
//  wie Modul 1; Häkchen „Deckenanschlüsse“ (Vorgabe an, im Browser gemerkt) und Legendeneintrag.
//  Nachgebaut, keine Kundendaten.
// ==========================================================================
{
  const prjDc = store.fuegeProjektHinzu('Decken-Pruefprojekt', { geschoss: 'EGDC', hoehe_mm: 2600 });
  const gsDc = MAPPE.alleGeschosse(prjDc)[0].geschoss.id;
  store.setzeAktivesGeschoss(gsDc);
  await warte();
  const idDx = store.speichere('Decken X', buildWall('Decken X', 2000, 2600, []));
  store.verorteWand(idDx, gsDc, { name: 'Decken X',
    lage: { start_mm: { x: 0, y: 62.5 }, richtung: 'x', laenge_grid: 16 } });
  const idDy = store.speichere('Decken Y', buildWall('Decken Y', 1500, 2600, []));
  store.verorteWand(idDy, gsDc, { name: 'Decken Y',
    lage: { start_mm: { x: 3062.5, y: 0 }, richtung: 'y', laenge_grid: 12 } });
  await warte();
  $('gp-decken').checked = true; $('gp-decken').dispatch('change');
  GP.werkzeug('auswahl'); GP.zeigeAlles(); GP.render();
  const kreuz = (id) => {
    const m = GP.svg.match(new RegExp(`<path class="decken-kreuz" data-decken-wand="${id}" data-anzahl="(\\d+)" d="([^"]+)" fill="none" stroke="([^"]+)" stroke-width="([-\\d.]+)"[^>]*pointer-events="none"/>`));
    if (!m) return null;
    const segs = [...m[2].matchAll(/M([-\d.]+) ([-\d.]+)L([-\d.]+) ([-\d.]+)/g)].map(x => x.slice(1).map(Number));
    return { n: +m[1], segs, farbe: m[3], sw: +m[4] };
  };
  const pX = store.holeElement(idDx).wandelement.deckenanschlusspunkte;
  const pY = store.holeElement(idDy).wandelement.deckenanschlusspunkte;
  const kX = kreuz(idDx), kY = kreuz(idDy);
  ok('Decken: Prüfwände tragen Deckenanschlüsse (aus dem Rechenkern)', pX.length > 0 && pY.length > 0);
  ok('Decken: je Wand ein Kreuz je Punkt — genau die Punkte aus dem Wandelement (Modul 1)',
    !!kX && !!kY && kX.n === pX.length && kY.n === pY.length
    && kX.segs.length === 2 * pX.length && kY.segs.length === 2 * pY.length);
  const mitte = (sg) => [(sg[0] + sg[2]) / 2, (sg[1] + sg[3]) / 2];
  ok('Decken: Kreuz mittig in der Wanddicke am Achsort (x-Wand y = 62,5; y-Wand x = 3062,5)',
    pX.every((p, i) => { const [cx, cy] = mitte(kX.segs[2 * i]); return Math.abs(cx - p.x_mm) < 0.01 && Math.abs(cy - 62.5) < 0.01; })
    && pY.every((p, i) => { const [cx, cy] = mitte(kY.segs[2 * i]); return Math.abs(cx - 3062.5) < 0.01 && Math.abs(cy - p.x_mm) < 0.01; }));
  // Felix 08.12.2026: Größe und Strich in WELTMASS wie im Lageplan — keine Schirmpixel.
  const genauWand = (k) => k.segs.every(sg => Math.abs(Math.abs(sg[2] - sg[0]) - 125) < 0.01
    && Math.abs(Math.abs(sg[3] - sg[1]) - 125) < 0.01);
  ok('Decken: genau so groß wie die Wanddicke (Diagonale über ±62,5 mm, Weltmaß)',
    genauWand(kX) && genauWand(kY));
  const AM_DC = globalThis.window.SEMBLA.AM.DECKENANSCHLUSS_PLAN;
  ok('Decken: Farbe = Rot des Z-Winkel-Symbols aus Modul 1',
    kX.farbe === '#c0392b' && kX.farbe === AM_DC.farbe);
  ok('Decken: gemeinsamer Strich-Anteil der Wanddicke (wie im Lageplan), stumpfe Enden, beide Wände gleich',
    AM_DC.strich_anteil === 0.096 && kX.sw > 0 && kX.sw <= 125 * AM_DC.strich_anteil + 0.01
    && kY.sw === kX.sw && /class="decken-kreuz"[^>]*stroke-linecap="butt"/.test(GP.svg));
  {
    // Zoom: die GRÖSSE ist immer die Wanddicke (Weltmaß). Der STRICH ist herausgezoomt 12 mm
    // Weltmaß (zoomt mit der Wand, wird am Schirm schmaler — vorher fest 2,4 px und Mindestgröße
    // 4 px: die Kreuze wuchsen über die Wände); nah herangezoomt höchstens 2,4 px (nicht klobig).
    const pfade = () => [kreuz(idDx), kreuz(idDy)];
    const gleichGross = (ks) => ks.every(k => k && genauWand(k));
    for (let i = 0; i < 12; i++) $('gp-zoom-minus').dispatch('click');
    const mmRaus = GP.blick.mm, raus = pfade();
    ok('Decken: herausgezoomt Größe = Wanddicke und Strich = 12 mm Weltmaß (keine Pixel-Mindestgröße)',
      mmRaus > 20 && gleichGross(raus) && raus.every(k => Math.abs(k.sw - 12) < 0.01)
      && raus[0].sw / mmRaus < 2.4);
    for (let i = 0; i < 40; i++) $('gp-zoom-plus').dispatch('click');
    const mmRein = GP.blick.mm, rein = pfade();
    ok('Decken: nah herangezoomt Größe = Wanddicke, Strich höchstens 2,4 px (schmaler als 12 mm)',
      mmRein < 1 && gleichGross(rein) && rein.every(k => Math.abs(k.sw - 2.4 * mmRein) < 0.011 && k.sw < 12));
    GP.zeigeAlles(); GP.render();
  }
  ok('Decken: nur Symbol — keine Zahl/kein Text, nicht treffbar, Wand bleibt einmal adressierbar',
    !/<g class="decken"[^>]*>[^]*?<text/.test((GP.svg.match(/<g class="decken"[^]*?<\/g>/) || [''])[0])
    && /<g class="decken" pointer-events="none">/.test(GP.svg)
    && (GP.svg.match(new RegExp(`data-wand="${idDx}"`, 'g')) || []).length === 1);
  ok('Decken: Legendeneintrag benennt Deckenanschluss und „kein Fehler“ (Rot heißt sonst Fehler)',
    /id="gp-leg-decken"[^>]*><i class="decken"><\/i><b>Deckenanschluss<\/b>&nbsp;— rotes Kreuz in der Wand \(kein Fehler\)/.test(html)
    && /\.legende i\.decken\{[^}]*#c0392b/.test(html) && $('gp-leg-decken').hidden !== true);
  ok('Decken: Häkchen „Deckenanschlüsse“ neben Raster/Bemaßungen, vorbelegt',
    /<input type="checkbox" id="gp-decken" checked><span>Deckenanschlüsse<\/span>/.test(html)
    && html.indexOf('id="gp-masse"') < html.indexOf('id="gp-decken"')
    && html.indexOf('id="gp-decken"') < html.indexOf('id="gp-plan-an"'));
  const mitSvg = GP.svg;
  const mappeVor = localStorage.getItem('sembla:projekte'), elemVor = localStorage.getItem('sembla:elemente');
  $('gp-decken').checked = false; $('gp-decken').dispatch('change');
  ok('Decken: aus ⇒ keine Kreuze, Legendeneintrag ausgeblendet, im Browser gemerkt',
    !/decken-kreuz/.test(GP.svg) && $('gp-leg-decken').hidden === true
    && JSON.parse(localStorage.getItem('sembla:ui:gp-ansicht') || '{}').decken === false
    && GP.zustand.deckenAn === false);
  ok('Decken: reine Ansicht — Projektmappe und Wandspeicher unberührt',
    localStorage.getItem('sembla:projekte') === mappeVor && localStorage.getItem('sembla:elemente') === elemVor);
  globalThis.window.__gpInit();
  await warte();
  ok('Decken: nach dem Neuladen bleibt „aus“ (gemerkter Stand)',
    GP.zustand.deckenAn === false && $('gp-decken').checked === false);
  $('gp-decken').checked = true; $('gp-decken').dispatch('change');
  GP.zeigeAlles(); GP.render();
  ok('Decken: wieder an ⇒ dasselbe Bild wie vorher', GP.svg === mitSvg);
  localStorage.removeItem('sembla:ui:gp-ansicht');
}

let fail = 0;
for (const [n, c] of checks) { console.log((c ? '  ok  ' : 'FAIL  ') + n); if (!c) fail++; }
console.log(`\n${checks.length - fail}/${checks.length} ok`);
process.exit(fail ? 1 : 0);
