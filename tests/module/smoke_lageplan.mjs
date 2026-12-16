// Smoke-Test Modul 9 — Lageplan des Geschosses (docs/lageplan.html, Issue #54).
//
// Geprueft wird die ECHTE Seitenlogik unter einem DOM-/localStorage-Double: das
// klassische App-Skript der Seite wird evaluiert, Shared-Code wie im Browser ueber
// window.SEMBLA gebunden und __lpInit() aufgerufen. Bedient wird ausschliesslich
// ueber die Pruefhilfen von window.__lp — sie laufen durch dieselben Behandler wie
// Klick und Auswahl im Browser.
//
// Schwerpunkte (Kapitel 16.11):
//  - [N-1] eigene Seite/Reiter 9, keine Bearbeitung
//  - [N-2] Projekt/Geschoss waehlbar; Vorschau UND Export folgen der Auswahl,
//          ohne die aktiven Zeiger zu verbiegen ([L-10])
//  - [N-3] frische Ableitung, keine zweite Lagehaltung, KEIN Schreibzugriff
//  - [N-7] unvollstaendiger Stand wird benannt
//  - Muss 9: Vorschau und Export laufen durch denselben DOM-freien Pfad
//          (nachgewiesen an den EXPORTIERTEN BYTES)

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
    this.hidden = false; this.checked = false; this.disabled = false;
    // #89: der Bildschirmmassstab der Blattvorschau setzt eine CSS-Variable und liest
    // die verfuegbare Breite — beides muss der Double koennen, sonst laeuft der
    // Vorschaupfad hier anders als im Browser. `clientWidth` ist im Test SETZBAR
    // (im Browser kommt sie aus dem Layout), damit sich eine Fensterbreite vorgeben laesst.
    this.clientWidth = 0;
    this.style = { _v: {}, setProperty(k, v){ this._v[k] = v; } };
    this.dataset = {}; this.listeners = {}; this.geklickt = 0;
  }
  addEventListener(e, f){ (this.listeners[e] || (this.listeners[e] = [])).push(f); }
  dispatch(e, ev){ let r; (this.listeners[e] || []).forEach(f => { r = f(ev || { target: this }); }); return r; }
  click(){ this.geklickt++; this.dispatch('click'); }
  remove(){ this.entfernt = true; }
  appendChild(k){ (this.kinder || (this.kinder = [])).push(k); }
  get innerHTML(){ return this._h; } set innerHTML(v){ this._h = v; }
}
const document = {
  _e: {},
  getElementById(id){ return this._e[id] || (this._e[id] = new El(id)); },
  createElement(tag){ return new El('_' + tag); },
  querySelector(){ return null; },
  addEventListener(){},
  head: { appendChild(){} }, body: { appendChild(){}, insertBefore(){}, firstChild: null },
};
globalThis.document = document;
let gedruckt = 0;
globalThis.window = { addEventListener(){}, location: { href: '' }, print(){ gedruckt++; } };
globalThis.alert = () => {};

/** Der letzte „heruntergeladene" Blob — daran werden die Export-BYTES geprueft. */
let letzterBlob = null;
globalThis.Blob = class {
  constructor(parts){ this.teile = parts || []; letzterBlob = this; }
};
URL.createObjectURL = () => 'blob:lageplan';
URL.revokeObjectURL = () => {};

// --- Abhaengigkeiten wie im Browser ---------------------------------------
const store = await import("../../docs/shared/storage.js");
const MAPPE = await import("../../docs/shared/sembla-projektmappe.js");
const LP = await import("../../docs/shared/sembla-lageplan.js");
const ZIP = await import("../../docs/shared/zip.js");
// #80/[N-9]: derselbe Baustein, aus dem der Geschosseditor sein Planbild liest —
// hier LESEND (`holePlan`) und mit eingeschleuster Bilddatenbank.
const PLAN = await import("../../docs/shared/sembla-plan.js");
const { buildWall } = await import("../../docs/shared/sembla-core.js");
// #84/#89: die kanonischen Seitenfarben und -namen — der Test haelt KEINE zweite
// Liste, sondern prueft gegen dieselbe Quelle, aus der das Blatt zeichnet.
const CON = await import("../../docs/shared/sembla-constraints.js");
const { MODULE } = await import("../../docs/shared/navbar.js");

const html = readFileSync(new URL("../../docs/lageplan.html", import.meta.url), "utf8");
const startseite = readFileSync(new URL("../../docs/index.html", import.meta.url), "utf8");
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];   // das klassische Skript
// Wandnummern von Hand (14.12.2026): reine Logik wie im Browser über window.SEMBLA.WN.
const WN = await import("../../docs/shared/sembla-wandnummern.js");
globalThis.window.SEMBLA = { store, MAPPE, LP, ZIP, PLAN, WN };

/** Minimaler IndexedDB-Ersatz — derselbe wie im Editor- und Modul-0-Test ([L-8]). */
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
PLAN.setzeIndexedDB(fakeIndexedDB());

const checks = []; const ok = (n, c) => checks.push([n, !!c]);
// Export-Schutz der Wandnummern (13.12.2026): Drucken und Exportieren merken den Exporttag am
// Geschoss (`export_datum`) — der einzige gewollte Schreibvorgang dabei. Für die Prüfungen
// „schreibt sonst nichts“ wird er (samt Zeitstempel `geaendert` der Mappe) herausgerechnet.
const ohneExportDatum = (eintraege) => eintraege.map(([k, v]) =>
  [k, typeof v === 'string' && k === 'sembla:projekte'
    ? v.replace(/"export_datum":"[0-9-]+",/g, '').replace(/"geaendert":"[^"]*"/g, '"geaendert":"-"') : v]);
const speicherStand = () => JSON.stringify(ohneExportDatum([...localStorage.m.entries()]).sort());
const $ = id => document.getElementById(id);
const warte = () => new Promise(r => setTimeout(r, 0));

// --- 0) Navigation und Modulübersicht ([N-1]) -----------------------------
const m9 = MODULE.find(m => m.nr === 9);
ok('[N-1] Modul 9 steht mit eigener Seite in der Navigation',
  !!m9 && m9.datei === 'lageplan.html' && !m9.versteckt);
ok('[N-1] die Nummerierung 0–8 ist damit ausdruecklich auf 0–9 erweitert',
  MODULE.filter(m => !m.versteckt).map(m => m.nr).includes(9));
ok('[N-1] die Seite haengt sich als Modul 9 in die Kopfleiste',
  /mountNavbar\(9\)/.test(html));
ok('[N-1] die Modulübersicht in Modul 0 beschreibt Modul 9',
  /9:'/.test(startseite.replace(/\s/g, '')) || /9:\s*'/.test(startseite));
ok('[N-1] die Seite bietet keine Bearbeitung an (kein Werkzeug, kein Zeichnen)',
  !/data-wz=|Wand zeichnen|Bemaßen|setzeBemassung|verorteWand/.test(html));

// --- 0b) #72: kein einleitender Beschreibungstext -------------------------
// \b faengt auch `.intro b{…}` und den frueheren toten `.intro`-Selektor der
// Druckregel — nicht nur `.intro{`.
ok('[#72] kein einleitender intro-Absatz mehr auf der Seite',
  !/class="intro"/.test(html) && !/\.intro\b/.test(html));
ok('[#72] die Druckregel blendet Navigation und Controls weiterhin aus',
  /\.sb-nav,\.controls\{display:none!important\}/.test(html));

// --- 1) Startzustand ohne Projekt ----------------------------------------
eval(script);
globalThis.window.__lpInit();
const lp = globalThis.window.__lp;

// Darstellung (Felix Bauroth 08.12.2026): beim Laden aus dem gemerkten Stand — ohne
// gemerkten Stand die neuen Vorgaben.
ok('Darstellung: beim Laden gelten die Vorgaben (manuelle Maße aus, automatische an, Decken an, 75 %)',
  $('lp-masse').checked === false && $('lp-automasse').checked === true && $('lp-decken').checked === true
  && $('lp-kennz').checked === true && $('lp-raster').checked === false && $('lp-wm').checked === false
  && $('lp-trans').value === '75' && $('lp-fmt').value === 'a3');
ok('ohne Projekt wird das benannt statt ein Blatt erfunden',
  /Kein Projekt/.test($('lp-hinweis').innerHTML + $('lp-msg').textContent)
  && $('lp-blatt').innerHTML === '');

// --- 2) Pruefaufbau: zwei Projekte, zwei Geschosse ------------------------
const prjA = store.fuegeProjektHinzu('Projekt A', { gebaeude: 'Haus A', geschoss: 'EG', hoehe_mm: 2600 });
const gsEG = MAPPE.alleGeschosse(prjA)[0].geschoss.id;
store.aendereMappe(m => MAPPE.setzeKopfdaten(m, {
  bauherr: 'Bauherrschaft Muster', planverfasser: 'POLYCARE', phase: 'LP 3',
  plan_nr: 'A-101', index: 'b', gez: 'TB',
}));
const zwei = MAPPE.fuegeGeschossHinzu(store.holeMappe(), store.holeMappe().gebaeude[0].id, 'OG', 2400);
store.setzeMappe(zwei.mappe);
const gsOG = zwei.id;

// Drei Waende im EG (zwei laengs, eine quer) + eine im OG. Angelegt wird ueber die
// regulaeren Wege — Modul 9 selbst legt nie etwas an. Die Namen sind ABSICHTLICH lang:
// genau daran war die Zeichnung unlesbar (#59). Seit dem Entscheid vom 03.11.2026
// ueberschreibt die Mappe sie mit `Wand_<Kuerzel>-<Nr>`; im Plan steht nur die Nummer.
const NAME_A = 'Wand A — Erdgeschoss Nord tragend, Achse A/1 bis A/5';
const NAME_B = 'Wand B — Erdgeschoss Süd, Anschluss Treppenhaus, nichttragend';
const NAME_C = 'Wand C — Erdgeschoss West, Querwand mit Installationsschacht';
const idA = store.speichere(NAME_A, buildWall(NAME_A, 2000, 2600, []));
const idB = store.speichere(NAME_B, buildWall(NAME_B, 2000, 2600, []));
const idC = store.speichere(NAME_C, buildWall(NAME_C, 2875, 2600, []));
const idOG = store.speichere('Wand OG', buildWall('Wand OG', 1000, 2400, []));
store.verorteWand(idA, gsEG, { lage: { start_mm: { x: 0, y: 1062.5 }, richtung: 'x', laenge_grid: 16 } });
store.verorteWand(idB, gsEG, { lage: { start_mm: { x: 0, y: 4062.5 }, richtung: 'x', laenge_grid: 16 } });
store.verorteWand(idC, gsEG, { lage: { start_mm: { x: 62.5, y: 1125 }, richtung: 'y', laenge_grid: 23 } });
store.verorteWand(idOG, gsOG, { lage: { start_mm: { x: 0, y: 62.5 }, richtung: 'x', laenge_grid: 8 } });
store.aendereMappe(m => MAPPE.setzeBemassung(m, gsEG, {
  id: 'bm-1', achse: 'y', von: { wand: idA, bezug: 'mitte' }, bis: { wand: idB, bezug: 'mitte' },
  mass_mm: 3000, linie_mm: 400,
}));

const prjB = store.fuegeProjektHinzu('Projekt B', { gebaeude: 'Haus B', geschoss: '1. OG' });
const gsB = MAPPE.alleGeschosse(prjB)[0].geschoss.id;
// Der aktive Pfad zeigt bewusst auf Projekt B — Modul 9 darf ihn nicht anfassen.
store.setzeAktivesProjekt(prjB.projekt.id);
store.setzeAktivesGeschoss(gsB);
await warte();

// --- 3) Auswahl steuert die Ausgabe ([N-2]) ------------------------------
ok('[N-2] die Vorbelegung folgt dem aktiven Pfad',
  lp.daten && lp.daten.projekt.name === 'Projekt B');
const zeigerVor = ['sembla:aktiv:projekt', 'sembla:aktiv:geschoss', 'sembla:aktiv', 'sembla:aktiv:gebaeude']
  .map(k => k + '=' + localStorage.getItem(k)).join('|');

lp.waehleProjekt(prjA.projekt.id);
await warte();
ok('[N-2] das Projekt ist waehlbar und die Geschosse folgen der Wahl',
  lp.daten.projekt.name === 'Projekt A'
  && $('lp-geschoss').innerHTML.includes(gsEG) && $('lp-geschoss').innerHTML.includes(gsOG));
lp.waehleGeschoss(gsEG);
await warte();
ok('[N-2] das EG-Blatt zeigt alle drei verorteten Waende',
  lp.daten.geschoss.name === 'EG' && lp.daten.waende.length === 3
  && [idA, idB, idC].every(id => lp.blatt.svg.includes(`data-wand="${id}"`)));
ok('[N-2] der Blattbezug steht sichtbar in der Oberflaeche',
  /Projekt A/.test($('lp-bezug').innerHTML) && /EG/.test($('lp-bezug').innerHTML));
ok('[N-2] die Auswahl in Modul 9 verbiegt KEINEN aktiven Zeiger ([L-10])',
  ['sembla:aktiv:projekt', 'sembla:aktiv:geschoss', 'sembla:aktiv', 'sembla:aktiv:gebaeude']
    .map(k => k + '=' + localStorage.getItem(k)).join('|') === zeigerVor
  && store.aktivesProjektId() === prjB.projekt.id);
ok('[N-2] die Oberflaeche sagt, dass der Blattbezug und nicht der aktive Pfad gilt',
  /Blattbezug/.test(html) && /aktiven Pfad|aktiver Pfad|aktivem Pfad/.test(html));

const blattEG = lp.blatt.html;
lp.waehleGeschoss(gsOG);
await warte();
ok('[N-2] der Geschosswechsel wechselt die Ausgabe nachweisbar',
  lp.daten.waende.length === 1 && lp.blatt.svg.includes(`data-wand="${idOG}"`)
  && !lp.blatt.svg.includes(`data-wand="${idA}"`) && lp.blatt.html !== blattEG);

// --- 4) [N-3] kein Schreibzugriff ----------------------------------------
const standVor = JSON.stringify([...localStorage.m.entries()].sort());
lp.waehleGeschoss(gsEG);
lp.optionGeaendert();
$('lp-fmt').value = 'a4'; $('lp-fmt').dispatch('change');
$('lp-masse').checked = false; $('lp-masse').dispatch('change');
$('lp-masse').checked = true; $('lp-masse').dispatch('change');
// Die Haken stehen im Markup auf `checked`; der DOM-Double liest kein Markup, deshalb
// wird die Wandkennzeichnung hier ueber denselben Behandler eingeschaltet wie im Browser.
$('lp-kennz').checked = true; $('lp-kennz').dispatch('change');
// Deckenanschluesse sind seit 08.12.2026 vorbelegt; die folgenden Abschnitte pruefen den Stand ohne.
$('lp-decken').checked = false; $('lp-decken').dispatch('change');
// Ebenso die automatischen Masse (vorbelegt AN; der DOM-Double las frueher kein Markup und
// startete deshalb ohne sie) — die Marker-Vergleiche unten beruhen auf dem Stand ohne.
$('lp-automasse').checked = false; $('lp-automasse').dispatch('change');
$('lp-print').dispatch('click');
await warte();
// Seit 08.12.2026 (Felix) merkt Modul 9 seine Darstellung als Bedienvorliebe
// (`sembla:ui:lp-darstellung`, gemeinsam mit dem Exportdialog in Modul 0) — sonst nichts.
const ohneLpd = (eintraege) => JSON.stringify(ohneExportDatum(eintraege.filter(([k]) => k !== 'sembla:ui:lp-darstellung')).sort());
ok('[N-3] Anzeigen, Optionen und Drucken schreiben keine Planungsdaten — nur die gemerkte Darstellung',
  ohneLpd([...localStorage.m.entries()]) === ohneLpd(JSON.parse(standVor))
  && store.positionsplanDarstellung().format === 'a4' && store.positionsplanDarstellung().masse === true);
ok('Drucken laeuft ueber den Browserdruck (PDF via „Als PDF speichern")', gedruckt === 1);
ok('[Wandnr] Drucken merkt den Exporttag am Geschoss (Export-Schutz)',
  /^\d{4}-\d{2}-\d{2}$/.test(MAPPE.findeGeschoss(store.projektMappe(lp.daten.projekt.id), lp.daten.geschoss.id).geschoss.export_datum || ''));
ok('[N-3] Darstellungsoptionen landen nicht in den Planungsdaten (keine Eingaben, keine Mappe)',
  !/mergeEingaben/.test(html));
$('lp-fmt').value = 'a3'; $('lp-fmt').dispatch('change');

// --- 5) Muss 9: Vorschau und Export sind derselbe Pfad ------------------
const daten = lp.daten;
$('lp-export').dispatch('click');
await warte();
ok('Muss 11: der Export-Knopf liegt in Modul 9 und liefert eine Datei', !!letzterBlob);
const eintraege = await ZIP.entpacke(letzterBlob.teile[0]);
const dec = new TextDecoder();
const alsText = Object.fromEntries(eintraege.map(e => [e.name, dec.decode(e.data)]));
const rumpf = LP.dateiRumpf(daten);
ok('Muss 10: exportiert werden druckbares HTML und maßstabsgetreues SVG',
  Object.keys(alsText).sort().join(',') === [rumpf + '.html', rumpf + '.svg'].sort().join(','));
ok('Muss 9: die exportierten BYTES sind bitgenau der DOM-freie Blattpfad — kein zweites Rendering',
  alsText[rumpf + '.html'] === LP.lageplanDokument(daten, lp.optionen)
  && alsText[rumpf + '.svg'] === LP.lageplanSvgDatei(daten, lp.optionen));
ok('Muss 9: die Vorschau zeigt genau dasselbe Blatt-SVG wie der Export',
  $('lp-blatt').innerHTML.includes(lp.blatt.svg)
  && alsText[rumpf + '.html'].includes(lp.blatt.svg));
// --- 5b) Zwei Mass-Schalter (Felix Bauroth 02.12.2026) am ECHTEN Pfad -----
// „Manuelle Maße“ (gesetzte Bemassungen) und „Automatische Maße“ (Ketten wie im Geschossplan)
// sind getrennt schaltbar; Vorschau und exportierte Bytes folgen demselben Optionssatz.
ok('Mass-Schalter: Markup fuehrt beide Haken, „Automatische Maße“ vorbelegt (manuelle seit 08.12.2026 nicht)',
  /id="lp-masse"> Manuelle Maße darstellen/.test(html)
  && /id="lp-automasse" checked> Automatische Maße darstellen/.test(html));
{
  $('lp-automasse').checked = true; $('lp-automasse').dispatch('change');
  await warte();
  const mitAuto = lp.blatt.svg;
  ok('Mass-Schalter: „Automatische Maße“ ein ⇒ Ketten im Blatt, manuelle Maße bleiben',
    lp.optionen.autoMasse === true && lp.optionen.masse === true
    && mitAuto.includes('class="lpauto"') && mitAuto.includes('class="lpmass'));
  $('lp-export').dispatch('click');
  await warte();
  const ein = Object.fromEntries((await ZIP.entpacke(letzterBlob.teile[0]))
    .map(e => [e.name, new TextDecoder().decode(e.data)]));
  const r = LP.dateiRumpf(lp.daten);
  ok('Mass-Schalter: exportierte Bytes = DOM-freier Pfad mit denselben Optionen (inkl. Ketten)',
    ein[r + '.html'] === LP.lageplanDokument(lp.daten, lp.optionen)
    && ein[r + '.svg'] === LP.lageplanSvgDatei(lp.daten, lp.optionen)
    && ein[r + '.svg'].includes('class="lpauto"') && ein[r + '.html'].includes(mitAuto));
  $('lp-masse').checked = false; $('lp-masse').dispatch('change');
  await warte();
  ok('Mass-Schalter: „Manuelle Maße“ aus ⇒ nur noch automatische Ketten',
    !lp.blatt.svg.includes('class="lpmass') && lp.blatt.svg.includes('class="lpauto"'));
  $('lp-automasse').checked = false; $('lp-automasse').dispatch('change');
  $('lp-masse').checked = true; $('lp-masse').dispatch('change');
  await warte();
  ok('Mass-Schalter: „Automatische Maße“ aus ⇒ keine Kette, Blatt wieder wie vorher',
    !lp.blatt.svg.includes('class="lpauto"') && lp.blatt.svg === LP.blattHtml(lp.daten, lp.optionen).svg
    && lp.blatt.svg !== mitAuto);
}

// --- 5c) Deckenanschlüsse (Felix Bauroth 07.12.2026) am ECHTEN Pfad -------
// Eigenes Häkchen, Vorgabe AUS; Vorschau, Druck und Export folgen demselben Optionssatz.
// Seit 08.12.2026 (Felix) ist die Vorgabe AN; hier zuerst ausgeschaltet, dann wie bisher geprueft.
ok('Decken-Schalter: Markup führt das Häkchen „Deckenanschlüsse darstellen“, vorbelegt',
  /<input type="checkbox" id="lp-decken" checked> Deckenanschlüsse darstellen/.test(html)
  && store.POSITIONSPLAN_DARSTELLUNG_STANDARD.decken === true);
$('lp-decken').checked = false; $('lp-decken').dispatch('change');
await warte();
ok('Decken-Schalter: aus ⇒ keine Kreuze',
  $('lp-decken').checked === false && lp.optionen.decken === false
  && !lp.blatt.svg.includes('class="lpdecken"'));
{
  const anzahl = lp.daten.waende.reduce((a, w) => a + (w.decken ? w.decken.length : 0), 0);
  ok('Decken-Schalter: die Prüfwände tragen Deckenanschlüsse (aus ihren Wandelementen)', anzahl > 0);
  $('lp-decken').checked = true; $('lp-decken').dispatch('change');
  await warte();
  const mitDecken = lp.blatt.svg;
  ok('Decken-Schalter: ein ⇒ rote Kreuze im Blatt, Legende nennt „kein Fehler“',
    lp.optionen.decken === true && mitDecken.includes('class="lpdecken"')
    && LP.blattHtml(lp.daten, lp.optionen).html.includes('kein Fehler'));
  $('lp-export').dispatch('click');
  await warte();
  const ein = Object.fromEntries((await ZIP.entpacke(letzterBlob.teile[0]))
    .map(e => [e.name, new TextDecoder().decode(e.data)]));
  const r = LP.dateiRumpf(lp.daten);
  ok('Decken-Schalter: exportierte Bytes = DOM-freier Pfad mit denselben Optionen (inkl. Kreuze)',
    ein[r + '.html'] === LP.lageplanDokument(lp.daten, lp.optionen)
    && ein[r + '.svg'] === LP.lageplanSvgDatei(lp.daten, lp.optionen)
    && ein[r + '.svg'].includes('class="lpdecken"'));
  $('lp-decken').checked = false; $('lp-decken').dispatch('change');
  await warte();
  ok('Decken-Schalter: aus ⇒ keine Kreuze mehr', !lp.blatt.svg.includes('class="lpdecken"'));
}

// --- 5a) [#59] minimaler Zeichnungskopf am ECHTEN Pfad --------------------
//
// Geprueft wird an vier Stellen: sichtbare Vorschau (`lp-blatt`), `lp.blatt.html`
// und den ENTPACKTEN Bytes beider Exportdateien. Der Feldsatz muss ueberall gleich
// sein — er kommt aus EINER Quelle (`kopfFelder`), nicht aus vier Bausteinen.
const kopfPaare = s => [...s.matchAll(
  /<div class="lptb-row"><div class="k">([^<]*)<\/div><div class="v[^"]*">([^<]*)<\/div><\/div>/g)]
  .map(m => [m[1], m[2]]);
// Getrennt wird am ERSTEN „: " — der Massstabswert „1 : 100" enthaelt selbst eines.
const svgFelder = s => [...s.matchAll(/<text class="lpkopf"[^>]*>([^<]*)<\/text>/g)]
  .map(m => m[1]).join(' · ').split(' · ')
  .map(x => { const i = x.indexOf(': '); return i > 0 ? [x.slice(0, i), x.slice(i + 2)] : null; })
  .filter(Boolean);
const KOPF_SOLL = ['Projekt', 'Gebäude', 'Geschoss', 'Planinhalt', 'Plan Nr.', 'Index',
  'Maßstab', 'Einheit', 'Stand'];
const ENTFERNT = ['Bauherrenschaft', 'Planverfasser', 'Phase', 'Gez.', 'Blattformat'];

ok('[N-6] das Schriftfeld der Ausgabe traegt die Projekt-Kopfdaten',
  kopfPaare(alsText[rumpf + '.html']).find(p => p[0] === 'Plan Nr.')[1] === 'A-101'
  && kopfPaare(alsText[rumpf + '.html']).find(p => p[0] === 'Index')[1] === 'b');
ok('[#59] Vorschau, Blatt und exportiertes HTML zeigen exakt die neun Pflichtangaben',
  [$('lp-blatt').innerHTML, lp.blatt.html, alsText[rumpf + '.html']]
    .every(s => kopfPaare(s).map(p => p[0]).join('|') === KOPF_SOLL.join('|')));
ok('[#59] die exportierte SVG-Datei traegt denselben Feldsatz in derselben Reihenfolge',
  svgFelder(alsText[rumpf + '.svg']).map(p => p[0]).join('|') === KOPF_SOLL.join('|'));
ok('[#59] alle drei Ausgaben nennen denselben Projekt-, Gebaeude-, Geschoss- und Massstabsstand',
  ['Projekt', 'Gebäude', 'Geschoss', 'Maßstab'].every(f => {
    const a = kopfPaare(lp.blatt.html).find(p => p[0] === f)[1];
    const b = kopfPaare(alsText[rumpf + '.html']).find(p => p[0] === f)[1];
    const c = svgFelder(alsText[rumpf + '.svg']).find(p => p[0] === f)[1];
    return a === b && b === c && a !== '';
  }) && kopfPaare(lp.blatt.html).find(p => p[0] === 'Maßstab')[1] === '1 : ' + lp.blatt.masstab);
ok('[#59] die entfernten Angaben stehen in KEINER der Ausgaben mehr',
  [$('lp-blatt').innerHTML, lp.blatt.html, alsText[rumpf + '.html'], alsText[rumpf + '.svg']]
    .every(s => ENTFERNT.every(f => !s.includes('>' + f + '<'))
      && !/Bauherrschaft Muster|POLYCARE|LP 3|A3 quer/.test(s)));
ok('[#59] die Einheit mm steht je Ausgabe genau einmal, die Masszahlen tragen keine',
  kopfPaare(lp.blatt.html).filter(p => p[0] === 'Einheit' && p[1] === 'mm').length === 1
  && kopfPaare(alsText[rumpf + '.html']).filter(p => p[0] === 'Einheit').length === 1
  && svgFelder(alsText[rumpf + '.svg']).filter(p => p[0] === 'Einheit' && p[1] === 'mm').length === 1
  && [...lp.blatt.svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)]
    .every(m => !/\s(?:mm|cm|m)$/.test(m[1])));
// Muss 3: leere optionale Angaben — geleert wird ueber den regulaeren Mappenweg des
// Projekts A (der aktive Zeiger steht auf B), danach wieder hergestellt.
store.setzeMappe(MAPPE.setzeKopfdaten(store.projektMappe(prjA.projekt.id),
  { plan_nr: '', index: '' }));
await warte();
lp.render();
const leerHtml = lp.blatt.html, leerSvg = LP.lageplanSvgDatei(lp.daten, lp.optionen);
ok('[#59] leere Plan-Nr./Index erzeugen im Blatt keinen Platzhalter',
  kopfPaare(leerHtml).find(p => p[0] === 'Plan Nr.')[1] === ''
  && kopfPaare(leerHtml).find(p => p[0] === 'Index')[1] === ''
  && kopfPaare(leerHtml).map(p => p[0]).join('|') === KOPF_SOLL.join('|')
  // Geprueft wird der Kopf, nicht das ganze Blatt.
  && kopfPaare(leerHtml).every(p => p[1] !== '–' && p[1] !== '###' && p[1] !== 'undefined')
  && !/###/.test(leerHtml) && !/undefined/.test(leerHtml));
ok('[#59] auch die SVG-Exportdatei bleibt platzhalterfrei — das leere Feld entfaellt',
  !/###|undefined/.test(leerSvg)
  && svgFelder(leerSvg).map(p => p[0]).join('|')
     === KOPF_SOLL.filter(f => f !== 'Plan Nr.' && f !== 'Index').join('|'));
store.setzeMappe(MAPPE.setzeKopfdaten(store.projektMappe(prjA.projekt.id),
  { plan_nr: 'A-101', index: 'b' }));
await warte();
lp.render();
ok('[#59] nach dem Wiederherstellen tragen die Felder wieder ihren Wert',
  kopfPaare(lp.blatt.html).find(p => p[0] === 'Plan Nr.')[1] === 'A-101'
  && kopfPaare(lp.blatt.html).find(p => p[0] === 'Index')[1] === 'b');
// --- 5b) [#59]/[#73] Nummernblase im Plan (feste Wandnummer, ohne Wandliste)
//
// Geprueft am ECHTEN Pfad: Storage → Mappe → lageplanDaten → blattHtml → Vorschau
// und entpackte Exportbytes. Die Nummer darf an keiner der vier Stellen abweichen.
// Seit #73 steht sie NICHT mehr im Wandrechteck, sondern in einer aussenliegenden
// Nummernblase mit Fuehrungslinie zur Wand.
const wandGruppen = (s) => [...s.matchAll(/<g class="lpwand[^"]*" data-wand="([^"]*)">([\s\S]*?)<\/g>/g)]
  .map((m) => ({
    id: m[1],
    title: (m[2].match(/<title>([^<]*)<\/title>/) || [, null])[1],
    text: (m[2].match(/<text\b[^>]*>([^<]*)<\/text>/) || [, null])[1],
  }));
const markerVon = (s) => [...s.matchAll(/<g class="lpmarker" data-wand="([^"]*)">([\s\S]*?)<\/g>/g)]
  .map((m) => {
    const c = m[2].match(/<circle cx="([^"]*)" cy="([^"]*)" r="([^"]*)"/);
    // Seit 03.12.2026 ist die Fuehrungslinie eine Flaeche; ihre Endpunkte stehen als data-*.
    const l = m[2].match(/class="lpmarker-linie" data-x1="([^"]*)" data-y1="([^"]*)" data-x2="([^"]*)" data-y2="([^"]*)"/);
    const t = m[2].match(/<text\b([^>]*)>([^<]*)<\/text>/);
    return {
      id: m[1],
      text: t ? t[2] : null,
      gedreht: t ? /transform=/.test(t[1]) : null,
      kreis: c ? { x: +c[1], y: +c[2], r: +c[3] } : null,
      linie: l ? { x1: +l[1], y1: +l[2], x2: +l[3], y2: +l[4] } : null,
    };
  });
const rechteckVon = (s, id) => {
  const m = new RegExp(`<g class="lpwand[^"]*" data-wand="${id}">`
    + `<rect x="([^"]*)" y="([^"]*)" width="([^"]*)" height="([^"]*)"`).exec(s);
  return m ? { x: +m[1], y: +m[2], w: +m[3], h: +m[4] } : null;
};
const ausserhalb = (k, r) => k.x + k.r <= r.x || k.x - k.r >= r.x + r.w
  || k.y + k.r <= r.y || k.y - k.r >= r.y + r.h;
const gruppen = wandGruppen(lp.blatt.svg);
const marker = markerVon(lp.blatt.svg);
const nrVon = id => String(daten.waende.find(w => w.id === id).nr);

// Entscheid 03.11.2026: die Blase traegt die FESTE Wandnummer `wand.nr` der Mappe
// (je Gebaeude), die auch im Wandnamen `Wand_<Kuerzel>-<Nr>` steht.
const mappeA = () => store.projektMappe(prjA.projekt.id);
const nameIn = id => MAPPE.findeWand(mappeA(), id).wand.name;
ok('[Wandnummer] die Nummer ist die feste Wandnummer der Mappe',
  daten.waende.map(w => w.nr).join(',') === '1,2,3'
  && daten.waende.every(w => w.nr === MAPPE.findeWand(mappeA(), w.id).wand.nr)
  && daten.waende.map(w => w.id).join(',') === [idA, idB, idC].join(','));
ok('[Wandnummer] der Wandname ist `Wand_EG-<Nr>` — die Blasenzahl steht darin',
  [idA, idB, idC].every(id => nameIn(id) === 'Wand_EG-' + MAPPE.wandNrText(+nrVon(id)))
  && daten.waende.every(w => w.name === nameIn(w.id)));
ok('[#73] jede verortete Wand traegt eine Nummernblase mit ihrer kurzen Nummer',
  marker.length === 3
  && marker.every(g => g.text === MAPPE.wandNrText(+nrVon(g.id)) && /^\d{2,}$/.test(g.text) && g.kreis && g.linie));
ok('[#73] im Wandrechteck steht keine Nummer mehr',
  gruppen.length === 3 && gruppen.every(g => g.text === null));
ok('[#73] die Blase der horizontalen Wand liegt ausserhalb, oberhalb des Rechtecks',
  (() => {
    const g = marker.find(x => x.id === idA), r = rechteckVon(lp.blatt.svg, idA);
    return !!g && !!r && ausserhalb(g.kreis, r) && g.kreis.y + g.kreis.r <= r.y
      && g.linie.x2 === g.kreis.x && g.linie.y2 === r.y;
  })());
ok('[#73] die Blase der vertikalen Wand liegt ausserhalb, links des Rechtecks — unrotiert',
  (() => {
    const g = marker.find(x => x.id === idC), r = rechteckVon(lp.blatt.svg, idC);
    return !!g && !!r && ausserhalb(g.kreis, r) && g.kreis.x + g.kreis.r <= r.x
      && g.linie.y2 === g.kreis.y && g.linie.x2 === r.x && g.gedreht === false;
  })());
ok('[#59] kein Wandname steht mehr als Beschriftung im Plan',
  !/<text[^>]*>Wand[ _]/.test(lp.blatt.svg)
  && marker.every(g => !/[A-Za-zÄÖÜäöüß]/.test(String(g.text))));
ok('[#59] `title` und `data-wand` behalten vollen Namen und stabile Speicherkennung',
  gruppen.every(g => g.title === store.holeElement(g.id).name)
  && gruppen.map(g => g.id).sort().join(',') === [idA, idB, idC].sort().join(','));
// Muss 3 (Fassung 03.11.2026): die rechte Wandtabelle „Wände im Geschoss" — bis dahin
// der Schluessel von der Zahl zum vollen Namen — ist ersatzlos entfallen. Die Blase
// traegt die feste Wandnummer, die im Wandnamen steht; die Zuordnung Zahl → Wand
// braucht keine Liste mehr.
ok('[Wandnummer] die rechte Wandliste ist in Vorschau und Blatt entfallen',
  [$('lp-blatt').innerHTML, lp.blatt.html].every(s => !s.includes('Wände im Geschoss')
    && !/lptab|<table|<th\b|<td\b/.test(s)));
ok('[Wandnummer] Zeichnung und Wandname sind ueber die Blasenzahl eindeutig zugeordnet',
  marker.length === 3 && marker.every(g => nameIn(g.id) === 'Wand_EG-' + g.text));
// Muss 4/6: dieselbe Marker- und Nummernabbildung in Vorschau, Blatt-HTML und beiden
// Exportdateien — nachgewiesen an den ENTPACKTEN BYTES, nicht an einem zweiten Aufruf.
const sig = s => markerVon(s)
  .map(g => `${g.id}:${g.text}@${g.kreis.x}/${g.kreis.y}>${g.linie.x2}/${g.linie.y2}`).join(',');
ok('[#73] Vorschau, exportiertes HTML und exportiertes SVG zeigen dieselben Marker',
  sig(lp.blatt.svg) !== '' && sig(lp.blatt.svg) === sig($('lp-blatt').innerHTML)
  && sig(alsText[rumpf + '.html']) === sig(lp.blatt.svg)
  && sig(alsText[rumpf + '.svg']) === sig(lp.blatt.svg));
ok('[Wandnummer] auch die exportierten Dateien tragen keine Wandliste mehr',
  [alsText[rumpf + '.html'], alsText[rumpf + '.svg']]
    .every(s => !s.includes('Wände im Geschoss') && !/lptab|<table/.test(s)));
// Die Nummer ist die GESPEICHERTE Wandnummer der Mappe — der Lageplan legt fuer die
// Blase nichts Eigenes ab (keine Blasenlage, keine zweite Nummer).
ok('[Wandnummer] die Blase liest die gespeicherte Nummer — eigene Ablage gibt es nicht',
  marker.every(g => MAPPE.wandNrText(MAPPE.findeWand(mappeA(), g.id).wand.nr) === g.text)
  && !/"(?:blase|marker|lp_nr)"/.test(JSON.stringify([...localStorage.m.entries()])));
// [#73]: der Block „Vollstaendigkeit" unter der Wandliste ist ersatzlos entfallen —
// samt Erfolgs-, Warn- und Hinweistexten, in Vorschau UND beiden Exportdateien.
const blockSpuren = /lpmeld|>Vollständigkeit<|Dieser Lageplan ist nicht vollständig|Hinweise \(kein Mangel\)|Vollständig: alle eingetragenen|Vollständig: keine offenen/;
ok('[#73] der Block Vollstaendigkeit fehlt in Vorschau, Blatt und Exportbytes',
  [$('lp-blatt').innerHTML, lp.blatt.html, alsText[rumpf + '.html'], alsText[rumpf + '.svg']]
    .every(s => !blockSpuren.test(s)));
ok('[#73] Darstellung/Legende bleibt in Vorschau und exportiertem HTML bestehen — die Wandliste nicht',
  [$('lp-blatt').innerHTML, lp.blatt.html, alsText[rumpf + '.html']]
    .every(s => !s.includes('<h4>Wände im Geschoss</h4>') && s.includes('<h4>Darstellung</h4>')
      && s.includes(LP.legendeHtml())));

ok('Muss 11: es gibt keinen Modul-0-Weg fuer den Lageplan',
  !/[Ll]ageplan/.test(startseite.replace(/9:'[^']*'/g, '').replace(/9:\s*'[^']*'/g, ''))
  || !/sembla-lageplan/.test(startseite));

// --- 6) [N-7] unvollstaendiger Stand -------------------------------------
// Eine unverortete Wand, ein verwaister Eintrag und eine Kollision — alle drei
// entstehen ueber die regulaeren Wege, nicht in Modul 9.
const idFrei = store.speichere('Wand ohne Lage', buildWall('Wand ohne Lage', 1000, 2600, []));
store.verorteWand(idFrei, gsEG, { lage: null });
// Der verwaiste Eintrag gehoert in die Mappe von Projekt A — geschrieben wird sie
// ausdruecklich anhand ihrer Kennung, nicht ueber den aktiven Zeiger (der zeigt auf B).
store.setzeMappe(MAPPE.setzeWand(store.projektMappe(prjA.projekt.id), gsEG, {
  id: 'verwaist-1', name: 'Wand Verwaist',
  lage: { start_mm: { x: 6000, y: 62.5 }, richtung: 'x', laenge_grid: 8 },
}));
const idKoll = store.speichere('Wand Kollision', buildWall('Wand Kollision', 3750, 2600, []));
store.verorteWand(idKoll, gsEG, { lage: { start_mm: { x: 500, y: 500 }, richtung: 'y', laenge_grid: 30 } });
await warte();
lp.render();
const arten = lp.daten.meldungen.map(m => m.art);
const texte = lp.daten.meldungen.map(m => m.text).join(' | ');
// Benannt wird mit dem Wandnamen der Mappe (`Wand_<Kuerzel>-<Nr>`).
ok('[N-7] die unverortete Wand wird namentlich benannt',
  arten.includes('unverortet') && texte.includes(nameIn(idFrei))
  && /^Wand_EG-\d+$/.test(nameIn(idFrei)));
ok('[N-7] der verwaiste Eintrag wird namentlich benannt ([L-4])',
  arten.includes('verwaist') && texte.includes(nameIn('verwaist-1'))
  && /^Wand_EG-\d+$/.test(nameIn('verwaist-1')));
ok('[N-7] die Kollision wird mit Ueberlappungsmass benannt ([K-13])',
  arten.includes('kollision') && texte.includes(nameIn(idKoll)) && /125/.test(texte));
ok('[N-7] der Stand wird sichtbar als NICHT vollstaendig ausgegeben',
  lp.daten.vollstaendig === false && /nicht vollständig/i.test(lp.blatt.html)
  && /nicht vollständig/i.test($('lp-stand').textContent + $('lp-stand').innerHTML));
ok('[N-7] auch der Export traegt den unvollstaendigen Stand',
  /nicht vollständig/i.test(LP.lageplanDokument(lp.daten, lp.optionen))
  && /nicht vollständig/i.test(LP.lageplanSvgDatei(lp.daten, lp.optionen)));
ok('[#73] auch der unvollstaendige Stand listet die Punkte nicht mehr auf dem Blatt',
  !blockSpuren.test(lp.blatt.html)
  && !blockSpuren.test(LP.lageplanDokument(lp.daten, lp.optionen))
  && !blockSpuren.test(LP.lageplanSvgDatei(lp.daten, lp.optionen)));
// [#59] Muss 5: unverortete und verwaiste Eintraege zaehlen mit und bleiben in der
// Liste — es wird weder eine Lage noch eine Ersatzkennung erfunden.
// Die Wandnummer gilt seit 13.12.2026 je GESCHOSS: die OG-Wand traegt dort die 1, die drei
// spaeter im EG eingetragenen Eintraege also 4, 5, 6 — ohne Luecke.
ok('[#59] unverortete und verwaiste Eintraege tragen ebenfalls eine (feste) Nummer',
  lp.daten.waende.map(w => w.nr).join(',') === '1,2,3,4,5,6'
  && MAPPE.findeWand(mappeA(), idOG).wand.nr === 1
  && lp.daten.waende.map(w => w.id).join(',') === [idA, idB, idC, idFrei, 'verwaist-1', idKoll].join(','));
ok('[#59] alle sechs Eintraege tragen den Namen `Wand_EG-<Nr>` ihrer festen Nummer',
  lp.daten.waende.every(w => w.name === 'Wand_EG-' + MAPPE.wandNrText(w.nr) && w.name === nameIn(w.id))
  // #89: die Spalte „Lage" ist entfallen — dass der unverortete Eintrag als solcher
  // erkennbar bleibt, traegt allein die Meldung ([N-7], nicht gekuerzt).
  && lp.daten.meldungen.some(m => m.art === 'unverortet'
    && m.text.includes(nameIn(idFrei))));
ok('[#59]/[#73] die unverortete Wand bleibt ungezeichnet und bekommt keinen Marker',
  !lp.blatt.svg.includes(`data-wand="${idFrei}"`)
  && markerVon(lp.blatt.svg).map(g => g.text).join(',') === '01,02,03,05,06'
  && !markerVon(lp.blatt.svg).some(g => g.id === idFrei));
ok('Muss 8: die Wandkennungen der Ausgabe sind die des Wandspeichers',
  lp.daten.waende.filter(w => !w.verwaist).every(w => !!store.holeElement(w.id)));

// --- 7) Determinismus ----------------------------------------------------
const einmal = lp.blatt.html;
lp.render();
ok('[K-5] gleicher Stand ⇒ bitgenau gleiches Blatt', lp.blatt.html === einmal);

// --- 8) [#59] Nullmasse werden nicht gezeichnet, bleiben aber wirksam -----
//
// Gesetzt wird ueber den ECHTEN Pfad: Storage → Projektmappe → `setzeBemassung`.
// `bm-nul` fixiert die Kante „Wand A min" mit 0 mm am Geschossursprung ([K-4]) —
// ein Mass, das nichts misst und trotzdem die Lage bestimmt. Geschrieben wird in die
// Mappe von Projekt A anhand ihrer Kennung; der aktive Zeiger zeigt weiter auf B.
store.setzeMappe(MAPPE.setzeBemassung(store.projektMappe(prjA.projekt.id), gsEG, {
  id: 'bm-nul', achse: 'y', von: null, bis: { wand: idA, bezug: 'min' }, mass_mm: 0,
}));
await warte();
lp.render();

const massTexte = s => [...s.matchAll(/<g class="lpmass[^"]*"[^>]*>[\s\S]*?<text\b[^>]*>([^<]*)<\/text>/g)]
  .map(m => m[1]);

ok('[#59] die 0-mm-Bemassung liegt unveraendert im gespeicherten Stand',
  MAPPE.bemassungen(store.projektMappe(prjA.projekt.id), gsEG)
    .some(b => b.id === 'bm-nul' && b.mass_mm === 0));
ok('[#59] der kanonische Loeser wendet sie an — die Kante liegt auf y = 0',
  lp.daten.waende.find(w => w.id === idA).rechteck.y_min === 0
  && lp.daten.waende.find(w => w.id === idA).bestimmt.y === true);
ok('[#59] die Ableitung filtert nichts weg — das Mass ist als Geometrie vorhanden',
  lp.daten.massbilder.length === lp.daten.bemassungen.length
  && lp.daten.massbilder.some(g => g && g.id === 'bm-nul' && g.mass === 0));
ok('[#59] die sichtbare Vorschau zeichnet das Nullmass nicht',
  !lp.blatt.svg.includes('data-bemassung="bm-nul"')
  && !$('lp-blatt').innerHTML.includes('data-bemassung="bm-nul"')
  && !massTexte(lp.blatt.svg).includes('0'));
ok('[#59] das Nicht-null-Mass bleibt in der Vorschau vollstaendig stehen',
  lp.blatt.svg.includes('data-bemassung="bm-1"')
  && massTexte(lp.blatt.svg).join(',') === '3000');

// Muss 5: geprueft an den ENTPACKTEN Exportbytes, nicht an einem zweiten Aufruf.
letzterBlob = null;
$('lp-export').dispatch('click');
await warte();
const nulEintraege = await ZIP.entpacke(letzterBlob.teile[0]);
const nulText = Object.fromEntries(nulEintraege.map(e => [e.name, dec.decode(e.data)]));
const nulRumpf = LP.dateiRumpf(lp.daten);
ok('[#59] auch die exportierten Bytes tragen weder Kennung noch Maszahl des Nullmasses',
  [nulText[nulRumpf + '.html'], nulText[nulRumpf + '.svg']]
    .every(s => !s.includes('data-bemassung="bm-nul"') && !massTexte(s).includes('0')));
ok('[#59] Vorschau und Export stimmen ueberein und zeigen das 3000er-Mass weiter',
  [nulText[nulRumpf + '.html'], nulText[nulRumpf + '.svg']]
    .every(s => s.includes('data-bemassung="bm-1"') && massTexte(s).join(',') === '3000')
  && nulText[nulRumpf + '.html'].includes(lp.blatt.svg));
ok('[#59] die fixierte Wand selbst wird ganz normal gezeichnet',
  lp.blatt.svg.includes(`data-wand="${idA}"`));

// --- 9) #80/[N-9] der kalibrierte Geschossplan als Hintergrund -------------
//
// Gegangen wird der ECHTE Pfad: das Bild liegt in der eingeschleusten Bilddatenbank
// von `sembla-plan.js` (dieselbe, die der Geschossplaner benutzt), Maßstab und Versatz
// stehen im Planblock der Projektmappe. Modul 9 liest beides — und darf nichts davon
// schreiben. Das Testbild ist ABSICHTLICH winzig (1×1 PNG): geprueft wird die
// Darstellung und die Byte-Gleichheit, nicht die Bildgroesse.
{
  const PNG_B64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==";
  const bytes = Buffer.from(PNG_B64, "base64");
  // Blob-Ersatz mit genau der einen Faehigkeit, die die Seite braucht.
  const bild = { arrayBuffer: async () => bytes.buffer.slice(
    bytes.byteOffset, bytes.byteOffset + bytes.byteLength) };
  const BILD_PX = { breite_px: 800, hoehe_px: 600 };
  const PLANBLOCK = { datei: "grundriss-eg.png", typ: "image/png", ...BILD_PX,
    mm_je_pixel: 12.5, versatz_x_mm: -1500, versatz_y_mm: -250 };

  // Zuerst ohne Kalibrierung: Plan hinterlegt, Maßstab offen ([L-9]).
  store.setzeMappe(MAPPE.setzePlan(store.projektMappe(prjA.projekt.id), gsEG,
    { ...PLANBLOCK, mm_je_pixel: null }));
  await PLAN.speicherePlan(gsEG, bild, { name: PLANBLOCK.datei, typ: "image/png", ...BILD_PX });
  await warte();
  lp.waehleGeschoss(gsEG);
  await lp.laden();
  ok('[N-9] ein unkalibrierter Plan liefert keinen Hintergrund — der Grund steht auf dem Blatt',
    lp.daten.hintergrund.status === 'nicht_kalibriert'
    && !lp.blatt.svg.includes('<g class="lpbg">')
    && /<h4>Planhintergrund<\/h4>/.test(lp.blatt.html)
    && /kein Maßstab gesetzt/.test(lp.blatt.html)
    && /kein Maßstab gesetzt/.test($('lp-planstatus').innerHTML));
  const vollstaendigVorher = lp.daten.vollstaendig;

  // Jetzt kalibriert — Maßstab und Versatz kommen aus dem gespeicherten Planblock.
  store.setzeMappe(MAPPE.setzePlan(store.projektMappe(prjA.projekt.id), gsEG, PLANBLOCK));
  await warte();
  const standVorHg = JSON.stringify([...localStorage.m.entries()].sort());
  await lp.laden();
  const bildVon = (s) => {
    const g = /<g class="lpbg">([\s\S]*?)<\/g>/.exec(s);
    const i = g ? /<image ([^>]*)\/>/.exec(g[1]) : null;
    if (!i) return null;
    const attr = n => (new RegExp(`\\b${n}="([^"]*)"`).exec(i[1]) || [, null])[1];
    return { href: attr('href'), x: +attr('x'), y: +attr('y'), breite: +attr('width'),
      hoehe: +attr('height'), opacity: attr('opacity'), roh: g[0] };
  };
  const hgBild = bildVon(lp.blatt.svg);
  const rahmen = PLAN.planRahmenMm(PLANBLOCK, BILD_PX);
  const a = LP.ausdehnung(lp.daten, lp.optionen);
  const nah = (p, q) => Math.abs(p - q) < 0.002;
  ok('[N-9] der Hintergrund erscheint mit gespeichertem Maßstab und Versatz',
    lp.daten.hintergrund.status === 'gesetzt' && !!hgBild
    && hgBild.href === 'data:image/png;base64,' + PNG_B64
    && nah(hgBild.x, LP.PAD_MM + (rahmen.x - a.x_min) / lp.blatt.masstab)
    && nah(hgBild.y, LP.PAD_MM + (rahmen.y - a.y_min) / lp.blatt.masstab)
    && nah(hgBild.breite, rahmen.breite / lp.blatt.masstab)
    && nah(hgBild.hoehe, rahmen.hoehe / lp.blatt.masstab));
  // Seit 08.12.2026 (Felix) kommt die Vorgabe der Oberflaeche aus der gemerkten Darstellung: 75 %.
  ok('[N-9] die Standardtransparenz der Oberflaeche ist die der gemerkten Darstellung (75 %)',
    lp.optionen.transparenz === store.POSITIONSPLAN_DARSTELLUNG_STANDARD.transparenz
    && lp.optionen.transparenz === 75 && hgBild.opacity === '0.25');
  ok('[N-9] alles Gezeichnete liegt ueber dem Hintergrund',
    ['<g class="lpwand', '<g class="lpseiten', '<g class="lpmarker', '<g class="lpmass']
      .every(k => lp.blatt.svg.indexOf(k) > lp.blatt.svg.indexOf('<g class="lpbg">'))
    && lp.blatt.html.indexOf('<g class="lpbg">') < lp.blatt.html.indexOf('class="lptitleblock"'));
  ok('[N-9] der Hintergrund kippt die Vollstaendigkeit nicht ([N-7])',
    lp.daten.vollstaendig === vollstaendigVorher
    && !lp.daten.meldungen.some(m => m.art === 'planhintergrund'));
  ok('[N-9] Modul 9 schreibt beim Laden des Planbilds NICHTS in den Speicher',
    JSON.stringify([...localStorage.m.entries()].sort()) === standVorHg);

  // Transparenz verstellen — ueber denselben Behandler wie im Browser.
  const masstabVor = lp.blatt.masstab, waendeVor = lp.blatt.svg.match(/<g class="lpwand[\s\S]*/)[0];
  $('lp-trans').value = '70'; $('lp-trans').dispatch('change');
  await warte();
  const hg70 = bildVon(lp.blatt.svg);
  ok('[N-9] die verstellte Transparenz wirkt und wird nur als Darstellung gemerkt',
    lp.optionen.transparenz === 70 && hg70.opacity === '0.3'
    && $('lp-transv').textContent === '70 %'
    && store.positionsplanDarstellung().transparenz === 70
    && ohneLpd([...localStorage.m.entries()]) === ohneLpd(JSON.parse(standVorHg)));
  ok('[N-9] Maßstab und Wandgeometrie aendern sich durch die Transparenz nicht',
    lp.blatt.masstab === masstabVor
    && lp.blatt.svg.match(/<g class="lpwand[\s\S]*/)[0] === waendeVor);

  // Muss: die exportierten BYTES zeigen denselben Hintergrund wie die Vorschau.
  letzterBlob = null;
  $('lp-export').dispatch('click');
  await warte();
  const hgEintraege = await ZIP.entpacke(letzterBlob.teile[0]);
  const hgText = Object.fromEntries(hgEintraege.map(e => [e.name, dec.decode(e.data)]));
  const hgRumpf = LP.dateiRumpf(lp.daten);
  ok('[N-9] Vorschau, exportiertes HTML und exportiertes SVG zeigen bit-genau dasselbe Bild',
    hgText[hgRumpf + '.html'].includes(hg70.roh) && hgText[hgRumpf + '.svg'].includes(hg70.roh)
    && $('lp-blatt').innerHTML.includes(hg70.roh)
    && JSON.stringify(bildVon(hgText[hgRumpf + '.svg'])) === JSON.stringify(hg70));
  ok('[N-9] die exportierte SVG-Datei ist eigenstaendig (Data-URL, kein blob:-Verweis)',
    hgText[hgRumpf + '.svg'].includes('data:image/png;base64,' + PNG_B64)
    && !/href="blob:/.test(hgText[hgRumpf + '.svg']));

  // 100 % Transparenz: kein Bild — auch nicht in den Exportbytes.
  $('lp-trans').value = '100'; $('lp-trans').dispatch('change');
  await warte();
  letzterBlob = null;
  $('lp-export').dispatch('click');
  await warte();
  const ausText = Object.fromEntries((await ZIP.entpacke(letzterBlob.teile[0]))
    .map(e => [e.name, dec.decode(e.data)]));
  ok('[N-9] bei 100 % Transparenz enthaelt keine Ausgabe Bilddaten',
    bildVon(lp.blatt.svg) === null
    && Object.values(ausText).every(s => !s.includes('data:image/png'))
    && /ausgeblendet/.test(lp.blatt.html));

  // Fehlendes Bild: Maßstab und Versatz bleiben, das Blatt bleibt vollstaendig.
  await PLAN.loeschePlan(gsEG);
  $('lp-trans').value = '30'; $('lp-trans').dispatch('change');
  await lp.laden();
  ok('[N-9] ohne Bild in diesem Browser wird das benannt, das Blatt bleibt vollstaendig',
    lp.daten.hintergrund.status === 'bild_fehlt'
    && !lp.blatt.svg.includes('<g class="lpbg">')
    && /kein Bild/.test(lp.blatt.html)
    && lp.daten.vollstaendig === vollstaendigVorher
    && MAPPE.findeGeschoss(store.projektMappe(prjA.projekt.id), gsEG).geschoss.plan.mm_je_pixel
       === 12.5);
  ok('[N-9] die Seite hat keinen Uploadweg und keinen zweiten Speicherort',
    // (K3, Felix 14.12.2026: das Logo im Plankopf ist der einzige erlaubte Dateiweg — kein Plan)
    !/speicherePlan|loeschePlan|setzePlan(?!Logo)|type="file"(?! id="lp-logo")/.test(html)
    && /holePlan/.test(html) && /planRahmenMm/.test(html)
    // der vorlaeufige Editorfaktor wird ausdruecklich NICHT benutzt
    && !/planAnsichtRahmen|planVorschauRahmen/.test(html));
}

// --- 10) #79 Brandschutzklassifikation F0/F30 im Blatt -------------------
//
// Der ECHTE Nutzerpfad: die Klassifikation steht am Wandelement und wird
// ausschliesslich in Modul 1 gewaehlt — hier wird deshalb genau das gespeichert, was
// Modul 1 schreibt, und ueber die regulaeren Wege (`speichere`/`verorteWand`) in das
// Geschoss gebracht. Modul 9 liest sie nur. Geprueft wird an der sichtbaren Vorschau
// UND an den entpackten Exportbytes.
{
  const F30 = Object.assign(buildWall('Wand F30 — Treppenhauswand', 1000, 2600, []),
    { brandklasse: 'F30' });
  const F0 = Object.assign(buildWall('Wand F0 — Innenwand', 1000, 2600, []),
    { brandklasse: 'F0' });
  const idF30 = store.speichere('Wand F30 — Treppenhauswand', F30);
  const idF0 = store.speichere('Wand F0 — Innenwand', F0);
  store.verorteWand(idF30, gsEG,
    { lage: { start_mm: { x: 0, y: 6062.5 }, richtung: 'x', laenge_grid: 8 } });
  store.verorteWand(idF0, gsEG,
    { lage: { start_mm: { x: 0, y: 7062.5 }, richtung: 'x', laenge_grid: 8 } });
  await warte();
  lp.waehleGeschoss(gsEG);
  await lp.laden();

  const brandGruppen = (s) => [...s.matchAll(
    /<g class="lpbrand" data-wand="([^"]*)" data-brandklasse="([^"]*)">([\s\S]*?)<\/g>/g)]
    .map(m => ({ id: m[1], klasse: m[2], roh: m[0] }));
  const bg = brandGruppen(lp.blatt.svg);
  const gF30 = bg.find(g => g.id === idF30), gF0 = bg.find(g => g.id === idF0);
  const bkVon = id => lp.daten.waende.find(w => w.id === id).brandklasse;

  ok('[#79] die Ableitung liest die in Modul 1 gesetzte Klassifikation',
    bkVon(idF30) === 'F30' && bkVon(idF0) === 'F0');
  ok('[#79] eine Wand ohne das Feld gilt am echten Pfad als F0',
    !('brandklasse' in store.holeElement(idA).wandelement) && bkVon(idA) === 'F0');
  ok('[#79] der verwaiste Eintrag bleibt ohne Klassifikation ([L-4])',
    bkVon('verwaist-1') === null && !bg.some(g => g.id === 'verwaist-1'));
  // #89: nur F30 traegt ueberhaupt noch einen Brandschutzknoten — F0 ist die
  // Abwesenheit der Schraffur, und der frueher an jeder Wand gesetzte Kurztext ist
  // ersatzlos entfallen. Erklaert wird der Schluessel allein in der Legende.
  ok('[#89] die Vorschau zeichnet nur die F30-Wand, F0 bleibt ohne Knoten',
    !!gF30 && !gF0 && /lpbrand-flaeche/.test(gF30.roh));
  ok('[#89] an keiner Wand der Vorschau steht ein Brandschutz-Kurztext',
    !/>F30</.test(lp.blatt.svg) && !/>F0</.test(lp.blatt.svg)
    && !/lpbrand-kz/.test(lp.blatt.svg));
  // Farbe allein genuegt nicht: die Schraffur ist ein Knoten, kein Farbwert, und
  // ueberlebt deshalb den reinen Schwarz-Weiss-Ausdruck.
  const ohneFarbe = s => s.replace(/\s(?:fill|stroke)="#[0-9a-fA-F]{3,8}"/g, '');
  ok('[#79] die Unterscheidung ueberlebt den Schwarz-Weiss-Ausdruck',
    ohneFarbe(gF30.roh).includes('lpbrand-flaeche')
    && brandGruppen(ohneFarbe(lp.blatt.svg)).length === 1);
  ok('[#79]/[#89] die Legende benennt beide Klassifikationen mit Merkmal im Klartext',
    lp.blatt.html.includes('<b>F30</b>') && lp.blatt.html.includes('<b>F0</b>')
    && lp.blatt.html.includes('ohne Schraffur')
    && lp.blatt.html.includes('diagonal schraffiert')
    && /Planungskennzeichnung, kein Nachweis/.test(lp.blatt.html));
  // #89 hatte die Wandtabelle auf Nummer, Name und Hoehe reduziert; seit dem Entscheid
  // vom 03.11.2026 ist sie ganz entfallen — es gibt also auch keine Brandschutzspalte.
  ok('[#89]/[Wandnummer] das Blatt hat keine Wandtabelle mehr — auch keine Brandschutzspalte',
    LP.wandTabelleHtml === undefined
    && !/<table|<th\b|<td\b|lptab/.test(lp.blatt.html)
    && !lp.blatt.html.includes('Wände im Geschoss'));

  // Muss: die exportierten BYTES zeigen dieselbe Kennzeichnung wie die Vorschau.
  const standVorBk = speicherStand();
  letzterBlob = null;
  $('lp-export').dispatch('click');
  await warte();
  const bkText = Object.fromEntries((await ZIP.entpacke(letzterBlob.teile[0]))
    .map(e => [e.name, dec.decode(e.data)]));
  const bkRumpf = LP.dateiRumpf(lp.daten);
  ok('[#79] Druck-HTML und SVG-Datei tragen bit-genau dieselben Kennzeichnungen',
    [bkText[bkRumpf + '.html'], bkText[bkRumpf + '.svg']].every(s =>
      JSON.stringify(brandGruppen(s)) === JSON.stringify(bg)
      && !s.includes('<pattern'))
    && $('lp-blatt').innerHTML.includes(gF30.roh)
    && !bkText[bkRumpf + '.html'].includes('Wände im Geschoss'));
  ok('[#89] das exportierte HTML fuehrt die Klassifikation nur noch in der Legende',
    bkText[bkRumpf + '.html'].includes(LP.legendeHtml())
    && !/<th>Brandschutz<\/th>/.test(bkText[bkRumpf + '.html'])
    && !/<td>F30<\/td>/.test(bkText[bkRumpf + '.html'])
    && !/<td>F0<\/td>/.test(bkText[bkRumpf + '.html'])
    // und in der SVG-Datei steht an den Waenden ebenfalls kein Kurztext mehr
    && !/>F30</.test(bkText[bkRumpf + '.svg'])
    && !/>F0</.test(bkText[bkRumpf + '.svg']));
  ok('[#79] Anzeigen und Exportieren schreiben nichts — die Klassifikation bleibt Modul 1',
    speicherStand() === standVorBk
    && store.holeElement(idF30).wandelement.brandklasse === 'F30'
    && store.holeElement(idF0).wandelement.brandklasse === 'F0');
  ok('[#79] die Seite bietet kein Bedienelement fuer die Klassifikation',
    !/(?:id|name)="[^"]*brand[^"]*"/i.test(html)
    && !/brandklasse\s*[:=]/.test(html.replace(/data-brandklasse/g, ''))
    && /Modul 1/.test(html));
  // Massstab und Wandgeometrie bleiben unberuehrt: geprueft an derselben Bezugswand
  // wie vor der Klassifikation (die neuen Waende erweitern das Blatt zwangslaeufig).
  ok('[#79] die Klassifikation aendert weder Meldungen noch Vollstaendigkeit',
    !lp.daten.meldungen.some(m => /Brand/i.test(m.art + m.text))
    && !lp.daten.hinweise.some(m => /Brand/i.test(m.art + m.text)));
}

// --- 10b) [#89] Vorder-/Rueckseite nur farbig, Schluessel in der Legende --
//
// Der ECHTE Nutzerpfad: dasselbe Geschoss mit verorteten Waenden, gezeigt und
// exportiert ueber die Seite selbst. Die Seitenableitung bleibt `wandSeiten`; am
// Blatt tragen die Kanten seit #89 KEINEN Kennbuchstaben mehr, sondern nur noch
// ihre Kennfarbe — aufgeschluesselt wird sie einmal in der Legende. Geprueft wird
// an der sichtbaren Vorschau UND an den entpackten Exportbytes.
{
  lp.waehleGeschoss(gsEG);
  await lp.laden();
  const seitenGruppen = (s) => [...s.matchAll(
    /<g class="lpseiten" data-wand="([^"]*)" data-orientierung="([^"]*)">([\s\S]*?)<\/g>/g)]
    .map(m => ({ id: m[1], orientierung: m[2], inhalt: m[3], roh: m[0] }));
  const sg = seitenGruppen(lp.blatt.svg);
  // Nacharbeit 02.12.2026: die Kante ist eine gefuellte schmale Flaeche statt eines Strichs.
  const kante = (art) => new RegExp(`^<rect class="lpseite lpseite-${art}"`
    + `[^>]*fill="${CON.SEITEN[art].farbe}" stroke="none"/>$`);
  ok('[#84] jede verortete Wand traegt weiterhin beide farbigen Kantenlinien',
    sg.length === lp.daten.waende.filter(w => w.rechteck).length && sg.length > 0
    && sg.every(g => {
      const linien = g.inhalt.match(/<rect[^>]*\/>/g) || [];
      return linien.length === 2 && kante('vorder').test(linien[0])
        && kante('rueck').test(linien[1]);
    }));
  ok('[#89] in der Seitengruppe steht kein Kennbuchstaben-Textelement mehr',
    sg.every(g => !/<text/.test(g.inhalt))
    && !/lpseite-kz/.test(lp.blatt.svg) && !/lpseite-kz/.test(lp.blatt.html));
  ok('[#89] die Legende schluesselt beide Seiten mit Kennfarbe und Namen in Worten auf',
    [CON.SEITEN.vorder, CON.SEITEN.rueck].every(s =>
      new RegExp(`background:${s.farbe}[^>]*></i>[^<]*${s.name}`).test(LP.legendeHtml()))
    && lp.blatt.html.includes(LP.legendeHtml())
    // das Kuerzel ist mit dem Buchstaben am Blatt entfallen — es verwiese ins Leere
    && !/<b>V<\/b>/.test(lp.blatt.html) && !/<b>R<\/b>/.test(lp.blatt.html));

  const standVorSeiten = speicherStand();
  letzterBlob = null;
  $('lp-export').dispatch('click');
  await warte();
  const seText = Object.fromEntries((await ZIP.entpacke(letzterBlob.teile[0]))
    .map(e => [e.name, dec.decode(e.data)]));
  const seRumpf = LP.dateiRumpf(lp.daten);
  ok('[#89] Druck-HTML und SVG-Datei tragen bit-genau dieselben Seitengruppen',
    [seText[seRumpf + '.html'], seText[seRumpf + '.svg']].every(s =>
      JSON.stringify(seitenGruppen(s)) === JSON.stringify(sg) && !/lpseite-kz/.test(s))
    && $('lp-blatt').innerHTML.includes(sg[0].roh));
  ok('[#89] beide Legendeneintraege stehen in HTML UND SVG-Datei-Begleitung',
    seText[seRumpf + '.html'].includes(LP.legendeHtml())
    && [CON.SEITEN.vorder.farbe, CON.SEITEN.rueck.farbe]
      .every(f => seText[seRumpf + '.svg'].includes(f)));
  ok('[#89] Anzeigen und Exportieren schreiben nichts',
    speicherStand() === standVorSeiten);
}

// --- 11) [#59] Nummernblasen ueberdeckungsfrei am ECHTEN Pfad -------------
//
// Der Nutzerpfad: mehrere dicht benachbarte, bemasste Waende in einem Geschoss.
// Angelegt wird ueber die regulaeren Wege (`speichere`/`verorteWand`/`setzeBemassung`),
// gezeigt und exportiert ueber die Seite selbst. Geprueft wird an der sichtbaren
// Vorschau UND an den ENTPACKTEN Exportbytes: keine Blase darf eine andere, keine
// Masszahl und keine Masslinie ueberdecken, und HTML wie SVG muessen dieselbe
// Platzierung tragen. Die Geometrie rechnet der Test SELBST (Kreis gegen Kreis,
// Kreis gegen Streckenzug) — nicht mit den Huellflaechen des Moduls.
{
  const gsNah = MAPPE.fuegeGeschossHinzu(store.projektMappe(prjA.projekt.id),
    store.projektMappe(prjA.projekt.id).gebaeude[0].id, 'Dichtes Geschoss', 2600);
  store.setzeMappe(gsNah.mappe);
  const gsN = gsNah.id;
  // Drei parallele Waende im 125-mm-Achsabstand: bei 1:50 nur 2,5 Papier-mm — die
  // Blasen laegen ohne Ausweichen auf der Nachbarwand (seit 03.12.2026: 2,1 mm Durchmesser).
  const ids = [1062.5, 1187.5, 1312.5].map((y, i) => {
    const nm = `Wand dicht ${i + 1}`;
    const id = store.speichere(nm, buildWall(nm, 2000, 2600, []));
    store.verorteWand(id, gsN,
      { lage: { start_mm: { x: 0, y }, richtung: 'x', laenge_grid: 16 } });
    return id;
  });
  // Eine quer laufende Wand und ein Mass, dessen Masslinie per gespeichertem
  // `linie_mm` genau unter die Ausgangslage der ersten Blase gezogen wird.
  const idQ1 = store.speichere('Wand quer links', buildWall('Wand quer links', 2875, 2600, []));
  const idQ2 = store.speichere('Wand quer rechts', buildWall('Wand quer rechts', 2875, 2600, []));
  store.verorteWand(idQ1, gsN,
    { lage: { start_mm: { x: 62.5, y: 1375 }, richtung: 'y', laenge_grid: 23 } });
  store.verorteWand(idQ2, gsN,
    { lage: { start_mm: { x: 1937.5, y: 1375 }, richtung: 'y', laenge_grid: 23 } });
  store.setzeMappe(MAPPE.setzeBemassung(store.projektMappe(prjA.projekt.id), gsN, {
    id: 'bm-quer', achse: 'x', von: { wand: idQ1, bezug: 'mitte' },
    bis: { wand: idQ2, bezug: 'mitte' }, mass_mm: 1875, linie_mm: -2175,
  }));
  await warte();
  lp.waehleGeschoss(gsN);
  await lp.laden();

  const abstandZuStrecke = (p, a, b) => {
    const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
    const t = l2 === 0 ? 0 : Math.max(0, Math.min(1,
      ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
    return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
  };
  const strecken = s => {
    const raus = [];
    for (const g of s.matchAll(/<g class="lpmass[^"]*"[^>]*><path class="lpmasslinie" data-d="([^"]*)"/g)) {
      const pkt = [...g[1].matchAll(/([ML])(-?[\d.]+) (-?[\d.]+)/g)]
        .map(m => ({ art: m[1], x: +m[2], y: +m[3] }));
      for (let i = 1; i < pkt.length; i++) if (pkt[i].art === 'L') raus.push([pkt[i - 1], pkt[i]]);
    }
    return raus;
  };
  const textPunkte = s => [...s.matchAll(
    /<g class="lpmass[^"]*"[^>]*>.*?<text x="(-?[\d.]+)" y="(-?[\d.]+)"/g)]
    .map(m => ({ x: +m[1], y: +m[2] }));
  /** Ueberdeckungsfrei gegen Blasen, Masszahlen und Masslinien? */
  const frei = s => {
    const mk = markerVon(s), st = strecken(s), tp = textPunkte(s);
    return mk.length > 0
      && mk.every((a, i) => mk.slice(i + 1).every(b =>
        Math.hypot(a.kreis.x - b.kreis.x, a.kreis.y - b.kreis.y) >= a.kreis.r + b.kreis.r - 1e-9))
      && mk.every(g => st.every(([a, b]) => abstandZuStrecke(g.kreis, a, b) >= g.kreis.r))
      && mk.every(g => tp.every(p =>
        Math.hypot(p.x - g.kreis.x, p.y - g.kreis.y) > g.kreis.r));
  };

  const nahMarker = markerVon(lp.blatt.svg);
  ok('[#59] Pruefaufbau: fuenf Waende, davon drei im dichtesten Abstand, plus Bemassung',
    lp.daten.waende.length === 5 && nahMarker.length === 5
    && ids.every(id => nahMarker.some(g => g.id === id))
    && lp.blatt.svg.includes('data-bemassung="bm-quer"'));
  ok('[#59] in der Vorschau ueberdeckt keine Blase eine andere, keine Zahl, keine Masslinie',
    frei(lp.blatt.svg) && frei($('lp-blatt').innerHTML));
  ok('[#59] mindestens eine Blase ist dafuer ausgewichen — auf derselben Normalen',
    nahMarker.some(g => {
      const r = rechteckVon(lp.blatt.svg, g.id);
      const quer = lp.daten.waende.find(w => w.id === g.id).richtung !== 'y';
      return quer ? g.kreis.y < r.y - 2.25 - 0.002 : g.kreis.x < r.x - 2.25 - 0.002;
    }));
  ok('[#59] jede Fuehrungslinie endet weiterhin auf der Kante ihrer eigenen Wand',
    nahMarker.every(g => {
      const r = rechteckVon(lp.blatt.svg, g.id);
      const quer = lp.daten.waende.find(w => w.id === g.id).richtung !== 'y';
      return quer
        ? g.linie.x2 === g.kreis.x && g.linie.y2 === r.y
        : g.linie.y2 === g.kreis.y && g.linie.x2 === r.x;
    }));

  // Muss 9: an den ENTPACKTEN Exportbytes — HTML und SVG tragen dieselbe Platzierung.
  const standVorBlase = speicherStand();
  letzterBlob = null;
  $('lp-export').dispatch('click');
  await warte();
  const nahText = Object.fromEntries((await ZIP.entpacke(letzterBlob.teile[0]))
    .map(e => [e.name, dec.decode(e.data)]));
  const nahRumpf = LP.dateiRumpf(lp.daten);
  const sigBlase = s => markerVon(s)
    .map(g => `${g.id}@${g.kreis.x}/${g.kreis.y}>${g.linie.x2}/${g.linie.y2}`).join(',');
  ok('[#59] auch die exportierten Bytes sind ueberdeckungsfrei',
    frei(nahText[nahRumpf + '.html']) && frei(nahText[nahRumpf + '.svg']));
  ok('[#59] Vorschau, exportiertes HTML und exportiertes SVG zeigen dieselbe Platzierung',
    sigBlase(lp.blatt.svg) === sigBlase($('lp-blatt').innerHTML)
    && sigBlase(nahText[nahRumpf + '.html']) === sigBlase(lp.blatt.svg)
    && sigBlase(nahText[nahRumpf + '.svg']) === sigBlase(lp.blatt.svg));
  ok('[#59] die Ausweichlage ist fluechtig — Anzeigen und Exportieren schreiben nichts',
    speicherStand() === standVorBlase
    && !/"cx"|"blase"|"marker"/.test(JSON.stringify([...localStorage.m.entries()])));
  ok('[#59] Masswert und gespeicherter Darstellungsversatz bleiben unveraendert',
    MAPPE.bemassungen(store.projektMappe(prjA.projekt.id), gsN)
      .find(b => b.id === 'bm-quer').linie_mm === -2175
    && massTexte(lp.blatt.svg).join(',') === '1875');
  // Die Blasen tragen die FESTE Wandnummer — seit 13.12.2026 je GESCHOSS: im neu angelegten
  // Geschoss beginnt die Zaehlung bei 01. Die Wandliste ist entfallen.
  ok('[#59]/[Wandnummer] die Blasen tragen unberuehrt die festen Wandnummern',
    (() => {
      const mp = store.projektMappe(prjA.projekt.id);
      const kz = MAPPE.findeGeschoss(mp, gsN).geschoss.kuerzel;
      const nrs = lp.daten.waende.map(w => w.nr);
      return nrs.length === 5
        && lp.daten.waende.every(w => w.nr === MAPPE.findeWand(mp, w.id).wand.nr
          && w.name === `Wand_${kz}-${MAPPE.wandNrText(w.nr)}`)
        && nrs.every((n, i) => i === 0 || n > nrs[i - 1]) && nrs[0] === 1
        && nahMarker.map(g => g.id + ':' + g.text).join(',')
           === lp.daten.waende.map(w => w.id + ':' + MAPPE.wandNrText(w.nr)).join(',')
        && !/lptab|Wände im Geschoss/.test(lp.blatt.html);
    })());
  ok('[K-5] gleicher Stand ⇒ bitgenau dieselbe Platzierung',
    (() => { const vorher = lp.blatt.svg; lp.render(); return lp.blatt.svg === vorher; })());

  // --- [#89] die Blase weicht auch der WANDFLAECHE aus, am ECHTEN Pfad -----
  //
  // Bis #89 durfte sie eine Wandflaeche notfalls ueberdecken — genau daran war die
  // Nummer im dicht bebauten Geschoss nicht mehr lesbar. Geprueft wird an der
  // sichtbaren Vorschau UND an den entpackten Exportbytes, mit unabhaengig
  // gerechneter Geometrie (Kreis gegen Rechteck) statt mit der Modulnaeherung.
  const alleRechteckeVon = s => [...s.matchAll(
    /<g class="lpwand[^"]*" data-wand="([^"]*)"><rect x="([^"]*)" y="([^"]*)" width="([^"]*)" height="([^"]*)"/g)]
    .map(m => ({ id: m[1], x: +m[2], y: +m[3], w: +m[4], h: +m[5] }));
  const kreisTrifft = (k, r) => {
    const nx = Math.max(r.x, Math.min(k.x, r.x + r.w));
    const ny = Math.max(r.y, Math.min(k.y, r.y + r.h));
    return Math.hypot(k.x - nx, k.y - ny) < k.r;
  };
  /** Keine Blase auf einer Wandflaeche — eigener noch fremder. */
  const wandfrei = s => {
    const mk = markerVon(s), re = alleRechteckeVon(s);
    return mk.length > 0 && re.length > 0
      && mk.every(g => re.every(r => !kreisTrifft(g.kreis, r)));
  };

  const nahRechtecke = alleRechteckeVon(lp.blatt.svg);
  ok('[#89] Pruefaufbau: die Ausgangslage laege wirklich auf einer fremden Wandflaeche',
    nahRechtecke.length === 5 && nahRechtecke.some(r0 => {
      const ausgang = { x: r0.x + r0.w / 2, y: r0.y - 2.25, r: 1.05 };
      return nahRechtecke.some(r => r.id !== r0.id && kreisTrifft(ausgang, r));
    }));
  ok('[#89] in der Vorschau ueberdeckt keine Blase eine Wandflaeche',
    wandfrei(lp.blatt.svg) && wandfrei($('lp-blatt').innerHTML));
  ok('[#89] auch die exportierten Bytes sind wandflaechenfrei — HTML wie SVG',
    wandfrei(nahText[nahRumpf + '.html']) && wandfrei(nahText[nahRumpf + '.svg']));
  ok('[#89] die Fuehrungslinie darf Waende weiterhin kreuzen',
    (() => {
      const kreuzt = (l, r) => Math.min(l.x1, l.x2) <= r.x + r.w && Math.max(l.x1, l.x2) >= r.x
        && Math.min(l.y1, l.y2) <= r.y + r.h && Math.max(l.y1, l.y2) >= r.y;
      return markerVon(lp.blatt.svg).some(g =>
        nahRechtecke.some(r => r.id !== g.id && kreuzt(g.linie, r)));
    })());

  // Gegenprobe am echten Pfad: ein eigenes, weitraeumiges Geschoss ohne jede
  // Ueberdeckung — zwei Waende im Abstand mehrerer Meter, keine Bemassung. Dort steht
  // jede Blase weiterhin an der festen Stelle von #73, und der Zeichenbereich waechst
  // um nichts; das Blatt ist damit der Stand vor der Aenderung.
  const gsWeitH = MAPPE.fuegeGeschossHinzu(store.projektMappe(prjA.projekt.id),
    store.projektMappe(prjA.projekt.id).gebaeude[0].id, 'Weites Geschoss', 2600);
  store.setzeMappe(gsWeitH.mappe);
  const gsW = gsWeitH.id;
  [0, 6000].forEach((y, i) => {
    const nm = `Wand weit ${i + 1}`;
    const id = store.speichere(nm, buildWall(nm, 2000, 2600, []));
    store.verorteWand(id, gsW,
      { lage: { start_mm: { x: 0, y: y + 62.5 }, richtung: 'x', laenge_grid: 16 } });
  });
  await warte();
  lp.waehleGeschoss(gsW);
  await lp.laden();
  const freiMk = markerVon(lp.blatt.svg);
  ok('[#89] Gegenprobe: im ueberdeckungsfreien Geschoss liegt keine Blase auf einer Wand',
    wandfrei(lp.blatt.svg));
  ok('[#89] dort steht jede Blase unveraendert im festen Abstand von #73',
    freiMk.length > 0 && freiMk.every(g => {
      const r = rechteckVon(lp.blatt.svg, g.id);
      const quer = lp.daten.waende.find(w => w.id === g.id).richtung !== 'y';
      const soll = quer ? { x: r.x + r.w / 2, y: r.y - 2.25 } : { x: r.x - 2.25, y: r.y + r.h / 2 };
      return Math.abs(g.kreis.x - soll.x) < 0.002 && Math.abs(g.kreis.y - soll.y) < 0.002;
    }));
  ok('[#89] und der Zeichenbereich waechst dort um nichts (kein Blasenueberstand)',
    (() => {
      const z = LP.lageplanSvg(lp.daten, lp.optionen);
      return z.rand.links === 0 && z.rand.oben === 0
        && z.rand.rechts === 0 && z.rand.unten === 0;
    })());
}

// --- #89: die Blattvorschau im echten Papierverhaeltnis --------------------
//
// Geprueft wird der ECHTE Bedienpfad: Blattbezug waehlen, Format umstellen, Fenster
// schmaler/breiter machen — und zwar an der Geometrie, die die Seite tatsaechlich
// setzt (`lp.blattgeometrie`), nicht an einer im Test nachgerechneten.
{
  lp.waehleGeschoss(gsEG);
  await lp.laden();
  const PX_JE_MM = 96 / 25.4;
  const wrap = $('lp-blatt');
  const standVor89 = JSON.stringify([...localStorage.m.entries()].sort());

  // --- A3 bei 800 px Fensterbreite ---------------------------------------
  $('lp-fmt').value = 'a3'; $('lp-fmt').dispatch('change');
  wrap.clientWidth = 800;
  const gA3 = lp.setzeVorschauMassstab();
  const innenA3 = LP.blattInnen('a3');
  ok('[#89] die Vorschau uebernimmt die Blattmasse aus BLATT (A3: 400 × 277 mm)',
    gA3.format === 'a3' && gA3.breite_mm === innenA3.w && gA3.hoehe_mm === innenA3.h
    && innenA3.w === 400 && innenA3.h === 277);
  ok('[#89] verkleinert wird ueber EINEN gleichmaessigen Bildschirmfaktor',
    Math.abs(gA3.skala - 800 / (innenA3.w * PX_JE_MM)) < 1e-12
    && wrap.style._v['--lpskala'] === String(gA3.skala));
  const hoeheA3 = parseFloat(String(wrap.style.height));
  ok('[#89] der Rahmen traegt die skalierte Blatthoehe (transform hat keine Layouthoehe)',
    Math.abs(hoeheA3 - innenA3.h * PX_JE_MM * gA3.skala) < 1e-9);
  ok('[#89] damit steht die Vorschau im Verhaeltnis der realen Querformatseite',
    Math.abs(hoeheA3 / 800 - innenA3.h / innenA3.w) < 1e-12);

  // --- Formatwechsel bewegt Geometrie UND Druck-CSS gemeinsam -------------
  $('lp-fmt').value = 'a4'; $('lp-fmt').dispatch('change');
  const gA4 = lp.blattgeometrie;
  const innenA4 = LP.blattInnen('a4');
  ok('[#89] der Formatwechsel stellt die Vorschaugeometrie mit um (A4: 281 × 194 mm)',
    gA4.format === 'a4' && gA4.breite_mm === innenA4.w && gA4.hoehe_mm === innenA4.h
    && gA4.breite_mm !== innenA3.w);
  ok('[#89] A4 hat ein anderes Papierverhaeltnis als A3 — und die Vorschau zeigt es',
    Math.abs(parseFloat(String(wrap.style.height)) / 800 - innenA4.h / innenA4.w) < 1e-12
    && Math.abs(innenA4.h / innenA4.w - innenA3.h / innenA3.w) > 1e-6);
  ok('[#89] Blattklasse, Druck-CSS und Vorschaugeometrie wechseln gemeinsam',
    lp.blatt.format === 'a4' && lp.blatt.html.includes('class="lpsheet fmt-a4')
    && $('pagestyle').textContent === LP.druckCss('a4')
    && /A4 landscape/.test($('pagestyle').textContent));

  // --- Vorschau und Druck teilen sich EINE Blattgeometrie ------------------
  ok('[#89] die Blattgeometrie steht nur in der gemeinsamen CSS, nicht im Druck-CSS',
    LP.LAGEPLAN_CSS.includes(`.lpsheet.fmt-a4{width:${innenA4.w}mm;height:${innenA4.h}mm}`)
    && !/width|height|aspect-ratio/.test(
      LP.druckCss('a4').split('.lpsheet{')[1].split('}')[0]));
  ok('[#89] die Vorschau zeigt bytegleich das Blatt, das der Export ausliefert',
    wrap.innerHTML === lp.blatt.html
    && LP.lageplanDokument(lp.daten, lp.optionen).includes(lp.blatt.html));

  // --- Der Faktor ist reine Anzeige --------------------------------------
  wrap.clientWidth = 5000;
  ok('[#89] ein breites Fenster vergroessert das Blatt (Faktor > 1, Felix 16.12.)',
    lp.setzeVorschauMassstab().skala > 1);
  wrap.clientWidth = 0;
  ok('[#89] ohne bekannte Breite bleibt der Faktor deterministisch 1 — nichts geraten',
    lp.setzeVorschauMassstab().skala === 1);
  wrap.clientWidth = 800;
  $('lp-fmt').value = 'a3'; $('lp-fmt').dispatch('change');
  ok('[#89] der Bildschirmfaktor schreibt nichts in den Speicher',
    JSON.stringify([...localStorage.m.entries()].sort()) === standVor89);
  ok('[#89] und er erreicht weder Blatt noch Zeichnung noch Exportdatei',
    !lp.blatt.html.includes('lpskala') && !lp.blatt.svg.includes('lpskala')
    && !LP.lageplanSvgDatei(lp.daten, lp.optionen).includes('lpskala'));

  // --- [N-8]: die Meldung bleibt in Vorschau und Blatt dieselbe -----------
  const gsGross = MAPPE.fuegeGeschossHinzu(store.projektMappe(prjA.projekt.id),
    store.projektMappe(prjA.projekt.id).gebaeude[0].id, 'Zu grosses Geschoss', 2600);
  store.setzeMappe(gsGross.mappe);
  // Gross wird die LAGE gemacht, nicht das Wandelement: die Blattausdehnung haengt an
  // der gezeichneten Lage ([N-4]), und ein 375-m-Wandelement waere nur Rechenzeit.
  // Die daraus folgende Laengenabweichung ([L-3]) ist hier ohne Belang.
  const idGross = store.speichere('Sehr lange Wand', buildWall('Sehr lange Wand', 2000, 2600, []));
  store.verorteWand(idGross, gsGross.id,
    { lage: { start_mm: { x: 0, y: 62.5 }, richtung: 'x', laenge_grid: 3000 } });
  await warte();
  lp.waehleGeschoss(gsGross.id);
  await lp.laden();
  ok('[N-8]/#89 ein zu grosses Geschoss wird in Vorschau UND Blatt gleich gemeldet',
    lp.blatt.passt === false && /zu groß/i.test(lp.blatt.html)
    && wrap.innerHTML === lp.blatt.html
    && /zu groß|nicht maßstabsgetreu/i.test($('lp-msg').textContent)
    && LP.lageplanDokument(lp.daten, lp.optionen).includes(lp.blatt.html));
  ok('[N-8]/#89 auch dann bleibt die Vorschaugeometrie die des gewaehlten Formats',
    lp.blattgeometrie.breite_mm === LP.blattInnen(lp.optionen.format).w
    && lp.blattgeometrie.hoehe_mm === LP.blattInnen(lp.optionen.format).h);
}

// --- Nummernblasen ziehen + Zoom/Pan (Felix Bauroth 02.12.2026, Todoist 6hhxV9qgVJh9WwWX) -----
// Am ECHTEN Zeigerstrom der Seite: Schwelle 3 px, Speichern erst beim Loslassen, Doppelklick im
// Zeigerstrom, Knopf „Blasen automatisch platzieren“. Zoom/Pan sind reine Ansicht.
{
  lp.waehleProjekt(prjA.projekt.id);
  lp.waehleGeschoss(gsEG);
  await lp.laden();
  $('lp-kennz').checked = true; $('lp-kennz').dispatch('change');
  const wrapB = $('lp-blatt');
  const speicher = () => JSON.stringify([...localStorage.m.entries()].sort());
  const blaseVon = (id) => lp.blatt.blasen.find(b => b.wand === id);
  const auto0 = blaseVon(idA);
  const svgAuto = lp.blatt.svg;
  ok('Blase: das Blatt liefert je Blase Lage, Bezug und Grenzen fuer die Bedienung',
    !!auto0 && auto0.manuell === false
    && lp.blatt.blasen.length === lp.daten.waende.filter(w => w.rechteck).length);

  // Bildschirmmatrix des SVG: 2 px je Papier-mm, Ursprung bei (100, 50).
  const M = { a: 2, b: 0, c: 0, d: 2, e: 100, f: 50 };
  const svgFake = { getScreenCTM: () => M };
  let gruppeInhalt = null;
  const gruppe = { getAttribute: (k) => (k === 'data-wand' ? idA : null), ownerSVGElement: svgFake,
    set innerHTML(v) { gruppeInhalt = v; }, get innerHTML() { return gruppeInhalt; } };
  const ziel = { closest: (sel) => (sel === 'g.lpmarker' ? gruppe : null) };
  const frei = { closest: () => null };
  const px = (mmx, mmy) => ({ clientX: M.e + mmx * M.a, clientY: M.f + mmy * M.d });
  let zeit = 1000;
  const ev = (target, mmx, mmy, extra) => ({ target, button: 0, pointerId: 1, timeStamp: zeit,
    ...px(mmx, mmy), preventDefault() {}, ...(extra || {}) });

  const vor = speicher();
  lp.zeiger.runter(ev(ziel, auto0.cx, auto0.cy));
  lp.zeiger.zieht(ev(ziel, auto0.cx + 0.5, auto0.cy));        // 1 px: unter der Schwelle
  ok('Blase: unter der Ziehschwelle (3 px) bewegt sich nichts', gruppeInhalt === null);
  lp.zeiger.zieht(ev(ziel, auto0.cx + 10, auto0.cy + 5));
  ok('Blase: beim Ziehen folgt die Blase dem Zeiger (Live-Inhalt aus dem gemeinsamen Baustein)',
    typeof gruppeInhalt === 'string' && gruppeInhalt === LP.blaseInhaltSvg(auto0.cx + 10, auto0.cy + 5,
      LP.blaseFuehrung(auto0.cx + 10, auto0.cy + 5, auto0.rechteck), auto0.nr, auto0.farbe));
  ok('Blase: waehrend des Ziehens wird NICHTS gespeichert', speicher() === vor);
  lp.zeiger.hoch(ev(ziel, auto0.cx + 10, auto0.cy + 5));
  await warte();
  const gespeichert = MAPPE.findeWand(store.projektMappe(prjA.projekt.id), idA).wand.blase_mm;
  ok('Blase: beim Loslassen gespeichert — als Versatz zur Wandmitte (Papier-mm)',
    !!gespeichert && Math.abs(gespeichert.x - (auto0.cx + 10 - auto0.bezug.x)) < 0.006
    && Math.abs(gespeichert.y - (auto0.cy + 5 - auto0.bezug.y)) < 0.006);
  ok('Blase: das Blatt zeigt sofort die gezogene Lage (manuell)',
    blaseVon(idA).manuell === true && Math.abs(blaseVon(idA).cx - (auto0.cx + 10)) < 0.006
    && $('lp-blatt').innerHTML.includes(lp.blatt.svg));
  ok('Blase: Speichern setzt keinen aktiven Zeiger ([L-10])', store.aktivesProjektId() === prjB.projekt.id);

  // „Neuladen“: frische Ableitung aus dem Speicher und Export tragen dieselbe Lage.
  const frisch = LP.lageplanDaten({ mappe: store.projektMappe(prjA.projekt.id), geschossId: gsEG,
    elemente: store.listeElemente() });
  ok('Blase: nach Neuladen (frische Ableitung aus dem Speicher) dieselbe Lage',
    LP.blattHtml(frisch, lp.optionen).svg === lp.blatt.svg);
  letzterBlob = null;
  lp.exportiere();
  await warte();
  const exp = Object.fromEntries((await ZIP.entpacke(letzterBlob.teile[0]))
    .map(e => [e.name, new TextDecoder().decode(e.data)]));
  const rumpfB = LP.dateiRumpf(lp.daten);
  const kreisA = lp.blatt.svg.match(new RegExp(`<g class="lpmarker" data-wand="${idA}">[\\s\\S]*?(<circle[^>]*>)`))[1];
  ok('Blase: der Export (HTML und SVG) traegt die gespeicherte Lage',
    exp[rumpfB + '.html'].includes(kreisA) && exp[rumpfB + '.svg'].includes(kreisA)
    && !svgAuto.includes(kreisA));

  // Projektarchiv: Export → Import in einen leeren Speicher behaelt die Lage.
  const objekt = MAPPE.mappeObjekt(store.projektMappe(prjA.projekt.id));
  ok('Blase: das Projektdatei-/Archivobjekt der Mappe traegt blase_mm',
    JSON.stringify(MAPPE.findeWand(MAPPE.parseMappe(JSON.stringify(objekt)), idA).wand.blase_mm)
      === JSON.stringify(gespeichert));

  // Mitwandern: die Wand wird verschoben (Weg des Geschossplaners: setzeLage).
  // (Das aktive Projekt ist B — geschrieben wird gezielt in A.)
  store.setzeMappe(MAPPE.setzeLage(store.projektMappe(prjA.projekt.id), idA,
    { start_mm: { x: 0, y: 562.5 }, richtung: 'x', laenge_grid: 16 }));
  await warte();
  const nachher = blaseVon(idA);
  ok('Blase: nach Verschieben der Wand wandert sie mit (gleicher Versatz zur Wandmitte)',
    Math.abs(nachher.cx - nachher.bezug.x - gespeichert.x) < 1e-6
    && Math.abs(nachher.cy - nachher.bezug.y - gespeichert.y) < 1e-6);

  // Clamping am Zeigerstrom: weit ueber den Rand gezogen.
  const b0 = blaseVon(idA);
  zeit += 2000;
  lp.zeiger.runter(ev(ziel, b0.cx, b0.cy));
  lp.zeiger.zieht(ev(ziel, b0.cx - 5000, b0.cy - 5000));
  lp.zeiger.hoch(ev(ziel, b0.cx - 5000, b0.cy - 5000));
  await warte();
  ok('Blase: ueber den Blattrand gezogen wird sie geklemmt (bleibt im Blatt)',
    Math.abs(blaseVon(idA).cx - b0.grenzen.x_min) < 0.006 && Math.abs(blaseVon(idA).cy - b0.grenzen.y_min) < 0.006);

  // Doppelklick im Zeigerstrom: zwei zuglose Tipps auf dieselbe Blase.
  const b1 = blaseVon(idA);
  zeit += 2000;
  lp.zeiger.runter(ev(ziel, b1.cx, b1.cy)); lp.zeiger.hoch(ev(ziel, b1.cx, b1.cy));
  ok('Blase: ein einzelner Tipp aendert nichts', !!MAPPE.findeWand(store.projektMappe(prjA.projekt.id), idA).wand.blase_mm);
  zeit += 300;
  lp.zeiger.runter(ev(ziel, b1.cx, b1.cy)); lp.zeiger.hoch(ev(ziel, b1.cx, b1.cy));
  await warte();
  ok('Blase: Doppelklick setzt sie zurueck auf die automatische Platzierung',
    !('blase_mm' in MAPPE.findeWand(store.projektMappe(prjA.projekt.id), idA).wand)
    && blaseVon(idA).manuell === false);

  // Knopf „Blasen automatisch platzieren“ fuer alle Blasen des Geschosses.
  store.setzeWandBlase(prjA.projekt.id, idA, { x: 3, y: -20 });
  store.setzeWandBlase(prjA.projekt.id, idB, { x: -4, y: -20 });
  await warte();
  globalThis.window.confirm = () => false;
  $('lp-blasen-auto').dispatch('click');
  ok('Blase: Rueckfrage abgelehnt — nichts zurueckgesetzt',
    lp.daten.waende.filter(w => w.blase_mm).length === 2);
  globalThis.window.confirm = () => true;
  $('lp-blasen-auto').dispatch('click');
  await warte();
  ok('Blase: „Blasen automatisch platzieren“ setzt alle Blasen des Geschosses zurueck',
    lp.daten.waende.every(w => !w.blase_mm) && lp.blatt.blasen.every(b => !b.manuell));
  ok('Blase: Knopf ist benannt und erklaert (zugaenglich)',
    /id="lp-blasen-auto"[^>]*aria-label="Blasen automatisch platzieren"/.test(html)
    && /id="lp-zoom-plus"[^>]*aria-label="Hineinzoomen"/.test(html)
    && /id="lp-zoom-minus"[^>]*aria-label="Herauszoomen"/.test(html)
    && /id="lp-zoom-fit"[^>]*aria-label="Einpassen"/.test(html));
  delete globalThis.window.confirm;

  // Zoom/Pan: reine Ansicht, nichts gespeichert, ohne Wirkung auf Blatt und Export.
  wrapB.clientWidth = 800;
  lp.setzeVorschauMassstab();
  const fit = lp.blattgeometrie.skala;
  const blattVor = lp.blatt.html, standZ = speicher();
  $('lp-zoom-plus').dispatch('click');
  ok('Zoom: + vergroessert (Faktor 1,3) ueber dem Einpass-Massstab',
    Math.abs(lp.ansicht.zoom - 1.3) < 1e-12
    && Math.abs(+wrapB.style._v['--lpskala'] - fit * 1.3) < 1e-12 && $('lp-zoom-wert').textContent === '130 %');
  const a0 = lp.ansicht;
  lp.zoomeUm(2, 10, 20);
  // Blattpunkt unter dem Zeiger: (10 − px) / zoom muss vorher und nachher gleich sein.
  ok('Zoom: am Zeiger — der Punkt unter dem Zeiger bleibt stehen',
    Math.abs((10 - a0.px) / a0.zoom - (10 - lp.ansicht.px) / lp.ansicht.zoom) < 1e-9
    && Math.abs((20 - a0.py) / a0.zoom - (20 - lp.ansicht.py) / lp.ansicht.zoom) < 1e-9
    && Math.abs(lp.ansicht.zoom - 2.6) < 1e-12);
  const a1 = lp.ansicht;
  lp.zeiger.runter(ev(frei, 0, 0));
  lp.zeiger.zieht({ ...ev(frei, 0, 0), clientX: M.e + 40, clientY: M.f + 30 });
  lp.zeiger.hoch({ ...ev(frei, 0, 0), clientX: M.e + 40, clientY: M.f + 30 });
  ok('Pan: Ziehen auf freier Flaeche verschiebt die Ansicht',
    lp.ansicht.px === a1.px + 40 && lp.ansicht.py === a1.py + 30
    && wrapB.style._v['--lppx'] === (a1.px + 40) + 'px');
  ok('Zoom/Pan: nichts gespeichert, Blatt und Export unveraendert',
    speicher() === standZ && lp.blatt.html === blattVor && !lp.blatt.html.includes('lppx'));
  $('lp-zoom-minus').dispatch('click');
  $('lp-zoom-fit').dispatch('click');
  ok('Zoom: Einpassen setzt Zoom und Verschiebung zurueck',
    lp.ansicht.zoom === 1 && lp.ansicht.px === 0 && wrapB.style._v['--lpskala'] === String(fit));
  for (let i = 0; i < 5; i++) $('lp-zoom-minus').dispatch('click');
  ok('Zoom: nie kleiner als eingepasst', lp.ansicht.zoom === 1);
  ok('Zoom: im Druck gilt die Papiergroesse (transform:none) und die Leiste ist ausgeblendet',
    /@media print\{[\s\S]*?#lp-blatt \.lpsheet\{box-shadow:none;transform:none\}/.test(html)
    && /@media print\{[\s\S]*?\.lpbar/.test(html));
}

// --- Darstellung gemeinsam mit Modul 0 (Felix Bauroth 08.12.2026) --------------
// Aendert der Exportdialog (oder ein anderer Tab) den gemerkten Stand, zieht Modul 9 beim
// naechsten Speicherereignis nach — es gibt EINE Einstellung fuer beide Bedienorte.
{
  store.setzePositionsplanDarstellung({ wasserzeichen: true, raster: true, transparenz: 55 });
  store.setzeMappe(store.projektMappe(prjA.projekt.id));     // irgendein Speicherereignis
  await warte();
  ok('Darstellung: Modul 9 übernimmt den in Modul 0 gemerkten Stand',
    $('lp-wm').checked === true && $('lp-raster').checked === true && $('lp-trans').value === '55'
    && lp.optionen.wasserzeichen === true && lp.optionen.transparenz === 55);
  $('lp-wm').checked = false; $('lp-wm').dispatch('change');
  ok('Darstellung: eine Änderung in Modul 9 landet im gemeinsamen Stand',
    store.positionsplanDarstellung().wasserzeichen === false);
}

// --- Wandnummern nach Lage: „Neu nummerieren“, Vorschau, Export-Schutz, Sperre ---------
// (Felix/Tibor 13.12.2026). Ein Raum aus vier Waenden, in der Reihenfolge unten, links, rechts,
// oben eingetragen (Nummern 01–04), dazu eine freistehende Innenwand (05). Nach Lage gilt:
// oben, rechts, unten, links (Uhrzeigersinn ab links oben), dann die Innenwand.
{
  const r = MAPPE.fuegeGeschossHinzu(store.projektMappe(prjA.projekt.id),
    store.projektMappe(prjA.projekt.id).gebaeude[0].id, 'Nummerngeschoss', 2600, 'NG');
  store.setzeMappe(r.mappe);
  const gsNr = r.id;
  const wand = (nm, lage) => {
    const id = store.speichere(nm, buildWall(nm, lage.laenge_grid * 125, 2600, []));
    store.verorteWand(id, gsNr, { lage });
    return id;
  };
  const L = (x, y, ri, n) => ({ start_mm: { x, y }, richtung: ri, laenge_grid: n });
  const u = wand('unten', L(0, 4000, 'x', 40)), l = wand('links', L(0, 0, 'y', 32)),
    re = wand('rechts', L(5000, 0, 'y', 32)), o = wand('oben', L(0, 0, 'x', 40)),
    innen = wand('innen', L(1000, 2000, 'x', 16));
  await warte();
  lp.waehleGeschoss(gsNr);
  const nrVon = (id) => MAPPE.findeWand(store.projektMappe(prjA.projekt.id), id).wand.nr;
  const vorNr = [u, l, re, o, innen].map(nrVon).join();
  ok('[Wandnr] Modul 9: Hinweis „Nummern nicht fortlaufend“, wenn die Reihenfolge nicht der Lage folgt',
    vorNr === '1,2,3,4,5' && $('lp-nr-hinweis').hidden === false
    && /Nummern nicht fortlaufend/.test($('lp-nr-hinweis').innerHTML)
    && /nächste Nummer 06/.test($('lp-nr-stand').textContent) && $('lp-nr-neu').disabled === false);
  const standV = speicherStand();
  const v = lp.nummernVorschau();
  ok('[Wandnr] „Neu nummerieren…“ zeigt die Vorschau alt → neu und schreibt nichts',
    v && v.aenderungen === 4 && $('lp-nr-vorschau').hidden === false
    && $('lp-nr-vorschau').innerHTML.includes('Wand_NG-04</td><td>→</td><td><b>Wand_NG-01')
    && !/exportiert/.test($('lp-nr-vorschau').innerHTML) && speicherStand() === standV);
  $('lp-nr-abbruch').dispatch('click');
  ok('[Wandnr] Abbrechen schliesst die Vorschau, die Nummern bleiben',
    $('lp-nr-vorschau').hidden === true && !lp.nrVorschau && [u, l, re, o, innen].map(nrVon).join() === vorNr);
  lp.exportiere();
  const datum = MAPPE.findeGeschoss(store.projektMappe(prjA.projekt.id), gsNr).geschoss.export_datum;
  ok('[Wandnr] Exportieren merkt den Exporttag am Geschoss', /^\d{4}-\d{2}-\d{2}$/.test(datum || '')
    && new RegExp('zuletzt exportiert am ' + MAPPE.datumText(datum)).test($('lp-nr-stand').textContent));
  lp.nummernVorschau();
  ok('[Wandnr] nach dem Export warnt die Vorschau mit dem Exportdatum',
    $('lp-nr-vorschau').innerHTML.includes('exportiert. Ausgegebene Pläne')
    && $('lp-nr-vorschau').innerHTML.includes(MAPPE.datumText(datum)));
  ok('[Wandnr] Übernehmen nummeriert nach Lage: oben, rechts, unten, links, dann die Innenwand',
    lp.nummernUebernehmen() === true
    && [o, re, u, l, innen].map(nrVon).join() === '1,2,3,4,5'
    && store.holeElement(o).name === 'Wand_NG-01' && store.holeElement(o).wandelement.name === 'Wand_NG-01'
    && store.holeElement(l).name === 'Wand_NG-04'
    && lp.daten.waende.find(w => w.id === o).nr === 1
    && $('lp-nr-hinweis').hidden === true && /Neu nummeriert/.test($('lp-msg').textContent));
  $('lp-nr-sperre').checked = true; $('lp-nr-sperre').dispatch('change');
  ok('[Wandnr] „Nummern sperren“ schaltet „Neu nummerieren“ ab',
    MAPPE.findeGeschoss(store.projektMappe(prjA.projekt.id), gsNr).geschoss.nummern_gesperrt === true
    && $('lp-nr-neu').disabled === true && lp.nummernVorschau() === null && $('lp-nr-vorschau').hidden === true);
  $('lp-nr-sperre').checked = false; $('lp-nr-sperre').dispatch('change');
  ok('[Wandnr] Sperre aufheben: der Knopf geht wieder, die Nummern folgen schon der Lage',
    $('lp-nr-neu').disabled === false && lp.nummernVorschau().aenderungen === 0);
  lp.nrVorschauZu();
  // Eine neue Wand bekommt die naechste Nummer am Ende — nummeriert wird nur auf Knopfdruck.
  const neu = wand('neu', L(6000, 0, 'y', 8));
  await warte();
  ok('[Wandnr] neue Wand: naechste Nummer am Ende, keine automatische Umnummerierung',
    nrVon(neu) === 6 && nrVon(o) === 1);
}

// --- Wandnummern von Hand (Felix Bauroth 13./14.12.2026, Todoist 6j9FqcrG6v9ww3w5) ----------
// Am ECHTEN Zeigerstrom der Seite: Blasen leer, Klick vergibt n, Ziehen fortlaufend, erneuter
// Klick nimmt nichts weg, Rückgängig, Startnummer, Rest automatisch, Liste alt → neu,
// Übernehmen erst vollständig, Exportwarnung, Sperre schaltet ab. Nachgebauter Raum, keine Kundendaten.
{
  const r = MAPPE.fuegeGeschossHinzu(store.projektMappe(prjA.projekt.id),
    store.projektMappe(prjA.projekt.id).gebaeude[0].id, 'Handgeschoss', 2600, 'HG');
  store.setzeMappe(r.mappe);
  const gsH = r.id;
  const wand = (nm, lage) => {
    const id = store.speichere(nm, buildWall(nm, (lage ? lage.laenge_grid : 8) * 125, 2600, []));
    store.verorteWand(id, gsH, { lage });
    return id;
  };
  const L = (x, y, ri, n) => ({ start_mm: { x, y }, richtung: ri, laenge_grid: n });
  const o = wand('h-oben', L(0, 0, 'x', 40)), re = wand('h-rechts', L(5000, 0, 'y', 32)),
    u = wand('h-unten', L(0, 4000, 'x', 40)), li = wand('h-links', L(0, 0, 'y', 32)),
    frei = wand('h-frei', null);
  store.merkeExportDatum(prjA.projekt.id, [gsH], '2026-12-01');
  await warte();
  lp.waehleProjekt(prjA.projekt.id);
  lp.waehleGeschoss(gsH);
  $('lp-kennz').checked = true; $('lp-kennz').dispatch('change');
  const nrVon = (id) => MAPPE.findeWand(store.projektMappe(prjA.projekt.id), id).wand.nr;
  const vorNr = [o, re, u, li, frei].map(nrVon).join();
  const stand0 = speicherStand();

  $('lp-nr-hand').dispatch('click');
  const blatt = () => $('lp-blatt').innerHTML;
  const anzahl = (re_) => (blatt().match(re_) || []).length;
  ok('[Hand] „Von Hand…“: Modus an, Bedienfeld sichtbar, alle Blasen leer',
    !!lp.nrHand && $('lp-nr-hand-panel').hidden === false && lp.blatt.blasen.length === 4
    && anzahl(/<g class="lpmarker nrm-leer"/g) === 4 && anzahl(/nrm-neu/g) === 0
    && /<g class="lpmarker nrm-leer"[^]*?<text[^>]*><\/text>/.test(blatt()));
  ok('[Hand] Exportwarnung mit Exportdatum vor dem Übernehmen',
    $('lp-nr-hand-warn').innerHTML.includes('01.12.2026') && /exportiert/.test($('lp-nr-hand-warn').innerHTML));
  ok('[Hand] unverortete Wand ohne Blase wird benannt, Übernehmen gesperrt',
    /ohne Blase im Plan/.test($('lp-nr-hand-hinweis').innerHTML) && /h-frei|HG-05/.test($('lp-nr-hand-hinweis').innerHTML)
    && $('lp-nr-hand-ok').disabled === true && $('lp-nr-rueck').disabled === true);

  // Bildschirmmatrix: 20 px je Papier-mm (gezoomt), Ursprung (100, 50).
  const CTM = { a: 20, b: 0, c: 0, d: 20, e: 100, f: 50 };
  const svgFake = { getScreenCTM: () => CTM };
  const ziel = { closest: (sel) => (sel === 'svg.lpdraw' ? svgFake : null) };
  const bl = (id) => lp.blatt.blasen.find(b => b.wand === id);
  const ev = (mmx, mmy) => ({ target: ziel, button: 0, pointerId: 7, timeStamp: 5000,
    clientX: CTM.e + mmx * CTM.a, clientY: CTM.f + mmy * CTM.d, preventDefault() {} });
  const tippe = (id) => { const b = bl(id); lp.zeiger.runter(ev(b.cx, b.cy)); lp.zeiger.hoch(ev(b.cx, b.cy)); };

  tippe(u);
  ok('[Hand] Klick auf eine Blase vergibt 01 — sie zeigt die Nummer, gespeichert wird nichts',
    lp.nrHand.z.folge.join() === u && anzahl(/nrm-neu/g) === 1
    && /<g class="lpmarker nrm-neu"[^]*?>01<\/text>/.test(blatt()) && speicherStand() === stand0);
  tippe(u);
  ok('[Hand] erneuter Klick auf eine nummerierte Blase nimmt nichts weg', lp.nrHand.z.folge.join() === u);
  // Daneben (auf freier Fläche, weit weg von jeder Blase): Ansicht verschieben, keine Nummer.
  lp.zeiger.runter(ev(-500, -500)); lp.zeiger.hoch(ev(-500, -500));
  ok('[Hand] Klick neben die Blasen vergibt keine Nummer', lp.nrHand.z.folge.length === 1);
  // Ziehen: von der linken Blase über die obere zur rechten (Treffer an den gezeichneten Lagen,
  // auch bei ausgewichenen/gezogenen Blasen). Erwartet: genau die Überfahr-Reihenfolge.
  const a = bl(li), b = bl(o), c = bl(re);
  const radius = Math.max(LP.BLASE_R_MM * 1.25, 14 / 20);
  const erwartet = [...new Set([...WN.blasenAufStrecke(lp.blatt.blasen, { x: a.cx, y: a.cy }, { x: b.cx, y: b.cy }, radius),
    ...WN.blasenAufStrecke(lp.blatt.blasen, { x: b.cx, y: b.cy }, { x: c.cx, y: c.cy }, radius)])].filter(id => id !== u);
  lp.zeiger.runter(ev(a.cx, a.cy));
  lp.zeiger.zieht(ev(b.cx, b.cy));
  lp.zeiger.zieht(ev(c.cx, c.cy));
  lp.zeiger.hoch(ev(c.cx, c.cy));
  ok('[Hand] Ziehen über mehrere Blasen vergibt fortlaufend in Überfahr-Reihenfolge',
    lp.nrHand.z.folge.join() === [u, ...erwartet].join() && erwartet[0] === li && erwartet.includes(o)
    && erwartet[erwartet.length - 1] === re && speicherStand() === stand0);
  ok('[Hand] Liste alt → neu zeigt vergebene und offene Wände',
    $('lp-nr-hand-liste').innerHTML.includes('Wand_HG-03</td><td>→</td><td><b>Wand_HG-01')
    && /class="offen"[^]*?—/.test($('lp-nr-hand-liste').innerHTML));
  $('lp-nr-rueck').dispatch('click');
  ok('[Hand] Rückgängig nimmt den letzten Schritt zurück', lp.nrHand.z.folge.length === 3
    && !lp.nrHand.z.folge.includes(re) && anzahl(/nrm-neu/g) === 3);
  ok('[Hand] Übernehmen unvollständig: abgewiesen, nichts geschrieben',
    lp.handUebernehmen() === false && /ohne Nummer/.test($('lp-msg').textContent) && speicherStand() === stand0);
  ok('[Hand] Druck/Export im Handmodus gesperrt (Vorschau zeigt leere Blasen)',
    lp.exportiere() === false && /Übernehmen“ oder „Abbrechen/.test($('lp-msg').textContent));

  $('lp-nr-start').value = 'x'; $('lp-nr-start').dispatch('change');
  ok('[Hand] ungültige Startnummer ⇒ Standard 1 mit Meldung', lp.nrHand.z.start === 1
    && $('lp-nr-start').value === '1' && /ganze Zahl ab 1/.test($('lp-msg').textContent));
  $('lp-nr-start').value = '3'; $('lp-nr-start').dispatch('change');
  ok('[Hand] Startnummer 3: Blasen zeigen 03…, Hinweis lückenlos ab Start',
    lp.nrHand.z.start === 3 && /nrm-neu"[^]*?>03<\/text>/.test(blatt())
    && /lückenlos von 03 bis 07; 01–02 kommen/.test($('lp-nr-hand-hinweis').innerHTML));

  $('lp-nr-rest').dispatch('click');
  const auto = MAPPE.autoFolgeGeschoss(store.projektMappe(prjA.projekt.id), gsH);
  const folgeH = lp.nrHand.z.folge.slice();
  ok('[Hand] „Rest automatisch“ hängt die übrigen in Auto-Reihenfolge an, Übernehmen frei',
    folgeH.length === 5 && folgeH.slice(3).join() === auto.filter(id => !folgeH.slice(0, 3).includes(id)).join()
    && folgeH[4] === frei && $('lp-nr-hand-ok').disabled === false && $('lp-nr-rest').disabled === true);
  $('lp-nr-hand-ok').dispatch('click');
  const meldung = $('lp-msg').textContent;
  await warte();
  ok('[Hand] Übernehmen: Nummern 03…07 in Klickfolge, Wandname zieht mit, Modus aus',
    folgeH.map(nrVon).join() === '3,4,5,6,7' && store.holeElement(u).name === 'Wand_HG-03'
    && store.holeElement(u).wandelement.name === 'Wand_HG-03' && !lp.nrHand
    && $('lp-nr-hand-panel').hidden === true && anzahl(/nrm-/g) === 0 && /Von Hand nummeriert: \d+ Wand/.test(meldung));
  const gsStand = MAPPE.findeGeschoss(store.projektMappe(prjA.projekt.id), gsH).geschoss;
  ok('[Hand] danach kein Hinweis „nicht fortlaufend“, Stand „von Hand nummeriert ab 03“, Zähler 07',
    $('lp-nr-hinweis').hidden === true && /von Hand nummeriert ab 03/.test($('lp-nr-stand').textContent)
    && /nächste Nummer 08/.test($('lp-nr-stand').textContent) && gsStand.wand_nr_max === 7 && gsStand.nummern_start === 3);

  // Abbrechen schreibt nichts; Auto und Hand schließen sich gegenseitig.
  const stand1 = speicherStand();
  $('lp-nr-hand').dispatch('click'); tippe(o);
  $('lp-nr-hand-abbruch').dispatch('click');
  ok('[Hand] Abbrechen: nichts geschrieben, Blasen zeigen wieder die gespeicherten Nummern',
    !lp.nrHand && speicherStand() === stand1 && anzahl(/nrm-/g) === 0 && /Abgebrochen/.test($('lp-msg').textContent));
  $('lp-nr-hand').dispatch('click');
  lp.nummernVorschau();
  ok('[Hand] „Automatisch nach Lage…“ beendet den Handmodus (ein Weg zur Zeit)', !lp.nrHand && !!lp.nrVorschau);
  $('lp-nr-hand').dispatch('click');
  ok('[Hand] „Von Hand…“ schließt die Auto-Vorschau', !!lp.nrHand && !lp.nrVorschau && $('lp-nr-vorschau').hidden === true);
  $('lp-nr-sperre').checked = true; $('lp-nr-sperre').dispatch('change');
  await warte();
  ok('[Hand] „Nummern sperren“ schaltet auch den Handmodus ab',
    !lp.nrHand && $('lp-nr-hand-panel').hidden === true && $('lp-nr-hand').disabled === true
    && lp.handStarten() === null);
  $('lp-nr-sperre').checked = false; $('lp-nr-sperre').dispatch('change');
  await warte();
  ok('[Hand] ohne Sperre geht „Von Hand…“ wieder; die alten Nummern waren ' + vorNr,
    $('lp-nr-hand').disabled === false && vorNr === '1,2,3,4,5');
}

// --- Bericht -------------------------------------------------------------
let fail = 0;
for (const [n, c] of checks) { if (!c) fail++; console.log((c ? '  ok  ' : '  FAIL ') + n); }
console.log(`\n${checks.length - fail}/${checks.length} ok`);
process.exit(fail ? 1 : 0);
