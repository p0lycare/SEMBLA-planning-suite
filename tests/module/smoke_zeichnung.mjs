// Smoke-Test Modul 7 (docs/zeichnung.html): evaluiert das klassische App-Skript unter einem
// DOM-Mock — also den ECHTEN Produktpfad der Blattvorschau. Der Zeichnungsbaustein
// (sembla-zeichnung.js) und die ECHTE Speicherschicht (storage.js, auf einem
// MemStorage-Polyfill) werden — wie im Browser via window.SEMBLA — bereitgestellt und vor
// __zInit() gebunden.
//
// Seit #68 laeuft dieser Smoke auf dem ECHTEN storage.js statt auf einem Storage-Mock
// (Muster: smoke_start.mjs/smoke_storage.mjs). Grund ist der neue Schreibweg des
// Plankopfs: die Kopfdaten leben in `mappe.projekt.kopfdaten` ([L-11]) und werden ueber
// `wandVerortung`/`wirksameKopfdaten`/`setzeKopfdaten` aufgeloest — ein nachgebauter Mock
// haette genau die Regel getestet, die er selbst erfindet. Die Polyfills stehen deshalb
// VOR den Importen, und die Module werden dynamisch geladen: storage.js migriert beim
// Laden (localStorage) und haengt sich an `window`.
//
// Schwerpunkte:
//   * reiner Konsument des Wandelements: laedt es, schreibt es NIE zurueck ([D-1]),
//   * schreibt an Eingaben nur seinen eigenen Abschnitt `zeichnung` ([D-7]),
//   * Plankopf (#68): Plan-Nr./Index/Gez. sofort im Schriftfeld, Planverfasser/Phase
//     gespeichert aber auf KEINEM Blatt, geschrieben nur ueber `store.setzeKopfdaten`
//     und nur ins Projekt der aktiven Wand ([L-11]),
//   * ohne aktives Wandelement klarer Verweis auf Modul 0, KEIN Demo-Wandelement,
//   * Vorschau und zentraler Export sind deckungsgleich (dieselbe Ableitung, [D-6]),
//   * kein eigener Datei-Download im Modul (Dateien nur ueber Modul 0).
//
// Checkout-autark: Testwaende synthetisch aus dem Core, keine Fixtures.

import { readFileSync } from "node:fs";

// --- Polyfills (VOR den Modul-Importen, s. o.) ----------------------------
class MemStorage {
  constructor() { this.m = new Map(); }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) { this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
}
globalThis.localStorage = new MemStorage();

// Der Mock unterscheidet bewusst zwischen Markup (innerHTML) und Textknoten
// (textContent/appendChild) — nur so ist nachweisbar, dass ein Wandelementname als TEXT
// und nie als Markup in die Seite gelangt.
class El {
  constructor(tag, id) {
    this.tagName = tag; this.id = id; this.value = undefined; this._h = ""; this._t = "";
    // `style` kann wie im Browser auch CSS-Variablen aufnehmen (--zskala, #61);
    // `clientWidth` ist die Layoutbreite — im Mock 0 (kein Layout), im Test setzbar.
    this.style = { setProperty(k, v) { this[k] = v; } };
    this.clientWidth = 0;
    this.checked = false; this.listeners = {}; this.kinder = [];
    // #144/#145: der Accessibility-Baustein arbeitet ueber Attribute (aria-label,
    // aria-describedby, aria-invalid) und haengt seine Beschreibungsknoten neben das
    // Bedienelement. Das Double fuehrt beides wirklich mit — sonst liefe genau die
    // gepruefte Logik daran vorbei.
    this.attrs = {}; this.parentNode = null; this.isConnected = true;
  }
  addEventListener(e, f) { (this.listeners[e] || (this.listeners[e] = [])).push(f); }
  dispatch(e) { (this.listeners[e] || []).forEach(f => f({ target: this })); }
  setAttribute(n, v) { this.attrs[n] = String(v); if (n === "id") { this.id = String(v); _e[String(v)] = this; } }
  getAttribute(n) { return Object.prototype.hasOwnProperty.call(this.attrs, n) ? this.attrs[n] : null; }
  removeAttribute(n) { delete this.attrs[n]; }
  insertBefore(k) { if (k) { k.parentNode = this; this.kinder.push(k); } return k; }
  click() {}
  appendChild(c) { if (c) { c.parentNode = this; this.kinder.push(c); } return c; }
  get innerHTML() { return this._h; }
  set innerHTML(v) { this._h = v; this.kinder = []; }         // Markup ersetzt Kindknoten
  /** Wie im Browser: liest den Text aller Nachfahren, Zuweisung ersetzt sie. */
  get textContent() { return this._t + this.kinder.map(k => k.textContent).join(""); }
  set textContent(v) { this._t = v; this.kinder = []; }
}
const _e = {};
// `title` wie im ausgelieferten <title>: der Druckpfad setzt ihn fuer den PDF-Dateinamen
// kurz um und stellt ihn danach wieder her (Wunsch 23.11.2026).
const TITEL_SEITE = "SEMBLA · Technische Zeichnung";
const document = {
  title: TITEL_SEITE,
  getElementById: id => _e[id] || (_e[id] = new El("div", id)),
  createElement: tag => new El(tag, "_"),
};
// Ein echtes Body-Element: dort landen die Beschreibungsknoten, wenn ein Bedienelement
// im Double keinen Elternknoten hat.
document.body = new El("body", "body");
globalThis.document = document;
// Fensterereignisse (nur `resize` wird genutzt: Bildschirmfaktor nachziehen, #61).
const _fenster = {};
globalThis.window = {
  // Merkt sich den Titel IM Moment des Drucks — genau den schlaegt der Browser als Dateinamen vor.
  print: () => { globalThis.__printed = true; globalThis.__printTitel = document.title; },
  addEventListener: (e, f) => { (_fenster[e] || (_fenster[e] = [])).push(f); },
};
const fireFenster = e => (_fenster[e] || []).forEach(f => f());
let alertMsg = null;
globalThis.alert = m => { alertMsg = m; };

// --- Module (dynamisch, nach den Polyfills) -------------------------------
const { buildWall, Opening } = await import("../../docs/shared/sembla-core.js");
const { blattHtml, normOptionen, standardOptionen, druckCss, ZEICHNUNG_CSS, BLATT, blattInnen,
  PAD_MM, FARBE, VERZAHNUNG, VERZAHNUNG_TITEL, VERZAHNUNG_GRUND, VERZAHNUNG_RESTSEGMENT }
  = await import("../../docs/shared/sembla-zeichnung.js");
const { zeichnungHtml, zeichnungSvgText } = await import("../../docs/shared/sembla-export.js");
const store = await import("../../docs/shared/storage.js");
// #120: die eine LESENDE Neurechnung und der Rechenkern dahinter — im Browser genauso
// ueber window.SEMBLA gebunden.
const WA = await import("../../docs/shared/sembla-wandanlage.js");
const KAT7 = await import("../../docs/shared/sembla-katalog.js");
const ENG7 = await import("../../docs/shared/sembla-engine.js");
// #97: die GETEILTE Symbolquelle — verglichen wird gegen sie, damit das Blatt keine eigene
// Geometrie fuehrt ([D-4]); `wirksameZwischenpunkte` ist die eine Ableitung der Punkte.
const MONT = await import("../../docs/shared/sembla-montage.js");
// #144/#145: der EINE Accessibility-Baustein — im Browser genauso ueber window.SEMBLA gebunden.
const AX = await import("../../docs/shared/sembla-ax.js");
const { wirksameZwischenpunkte } = await import("../../docs/shared/sembla-core.js");

const html = readFileSync(new URL("../../docs/zeichnung.html", import.meta.url), "utf8");
// erstes attributloses <script> ist die App-Logik (das zweite ist type="module")
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];

// Testwaende (baubar, synthetisch): Tuer + Staffelung, 2600 mm -> 13 Steinreihen.
const W = buildWall("IW-01", 3000, 2600, [new Opening(6, 12, 0, 10, "tuer")], null, null,
  [{ x0_mm: 1500, x1_mm: 2250, height_mm: 2000 }]);
const W2 = buildWall("IW-02", 6000, 3000, [new Opening(8, 14, 4, 10, "fenster")]);

// --- Echter Speicherstand: EIN Projekt mit Kopfdaten, ein Geschoss --------
// Die Kopfdaten liegen dort, wo sie hingehoeren ([L-11]) — nicht in `eingaben.projekt`.
const PRJ = store.fuegeProjektHinzu("Rettungswache");
const GESCHOSS = PRJ.gebaeude[0].geschosse[0].id;
store.setzeAktivesGeschoss(GESCHOSS);
store.setzeKopfdaten({ bauherr: "Landkreis", planverfasser: "Polycare",
  phase: "Ausführungsplanung", plan_nr: "A-12", index: "2", gez: "TB" });

/**
 * Eine Wand ueber den ECHTEN Pfad bereitstellen: speichern, im aktiven Geschoss
 * eintragen ([L-4]), aktiv setzen ([L-10]). `setzeAktiv` benachrichtigt die Seite —
 * ein eigenes „fireStore" gibt es damit nicht mehr.
 *
 * Seit dem Entscheid 03.11.2026 heisst eine eingetragene Wand IMMER
 * `Wand_<Kuerzel>-<Nr>` — das Eintragen zieht den erzeugten Namen in den Speicher
 * (Eintrag UND `wandelement.name`). Damit die Byte-Vergleiche „Modul schreibt nichts"
 * weiter streng gegen den ECHTEN Stand nach dem Eintragen laufen, wird das Testobjekt
 * hier auf genau diesen Namen nachgezogen (Schluesselreihenfolge bleibt erhalten, weil
 * `name` schon vorhanden ist). Davor wird geprueft, dass Speicher und Mappe denselben
 * erzeugten Namen tragen und sonst nichts am Wandelement anders ist.
 * @param {object} we @param {object} [eingaben] optionaler Eingaben-Patch
 */
// Seit 08.12.2026 zweistellig (Wand_G1-01; ab 100 dreistellig).
const ERZEUGTER_NAME = /^Wand_[A-Z0-9]{1,2}-(0[1-9]|[1-9]\d+)$/;
let namenStimmig = true;
function stelleAktiv(we, eingaben) {
  const id = store.speichere(we.name, we, undefined, eingaben);
  store.verorteWand(id, GESCHOSS, { name: we.name });
  const gespeichert = store.holeElement(id);
  const soll = store.wandVerortung(id).wand.name;
  namenStimmig = namenStimmig && ERZEUGTER_NAME.test(soll) && gespeichert.name === soll
    && gespeichert.wandelement.name === soll
    && JSON.stringify({ ...we, name: soll }) === JSON.stringify(gespeichert.wandelement);
  we.name = soll;
  store.setzeAktiv(id);
  return id;
}
/** Die wirksamen Eingaben der aktiven Wand — genau das, was das Modul liest. */
const eingIst = (id) => store.eingabenMitKopfdaten(id);
/** Der ROHE gespeicherte Eingabenstand (Standardwerte + Gespeichertes), fuer Diffs. */
const eingStand = (id) => JSON.parse(JSON.stringify(store.holeEingaben(id)));
/** Welche Eingaben-Abschnitte unterscheiden sich zwischen zwei Staenden? */
function geaenderteAbschnitte(a, b) {
  return [...new Set([...Object.keys(a), ...Object.keys(b)])]
    .filter(k => JSON.stringify(a[k]) !== JSON.stringify(b[k])).sort();
}
/** Kopfdaten des Projekts der aktiven Wand — die EINE Quelle ([L-11]). */
const kopfIst = () => store.holeMappe().projekt.kopfdaten;

const idW = stelleAktiv(W, { zeichnung: { format: "a3", masse: true, steintypen: true,
  planinhalt: "Wandabwicklung", wasserzeichen: false } });

globalThis.window.SEMBLA = { store, blattHtml, normOptionen, standardOptionen, druckCss, ZEICHNUNG_CSS, BLATT, blattInnen,
  wandelementAktualisiert: WA.wandelementAktualisiert, STAND_GRUND: WA.STAND_GRUND,
  ENG: { autoAuslegung: ENG7.autoAuslegung, nachweisPruefen: ENG7.nachweisPruefen }, AX,
  stangenKatalogLaengen: KAT7.stangenKatalogLaengen };

// App-Logik evaluieren und wie im Browser initialisieren.
new Function(script)();
globalThis.window.__zInit();

const checks = []; const ok = (n, c) => checks.push([n, !!c]);
const $ = id => _e[id];
const Z = globalThis.window.__z;

// #72: der einleitende Beschreibungsabsatz ist ersatzlos entfallen (samt totem CSS und
// dem toten .intro-Bezug in der Druckregel).
ok("[#72] kein einleitender intro-Absatz mehr auf der Seite",
  !/class="intro"/.test(html) && !/\.intro\b/.test(html));

// --- 1) Startzustand: aktives Wandelement geladen -------------------------
// Verglichen wird der INHALT, nicht die Objektidentitaet: der echte Speicher reicht das
// Wandelement ueber JSON durch (wie im Browser), es ist also nie dasselbe Objekt.
ok("aktives Wandelement geladen", JSON.stringify(Z.wall) === JSON.stringify(W));
ok("Wandinfo nennt den Namen als Text (kein Markup)",
  W.name === "Wand_G1-01" && $("wandinfo").kinder[0]?.textContent === W.name && $("wandinfo").innerHTML === ""
  && $("wandinfo").kinder.length === 1 && $("wandinfo").kinder[0].tagName === "b");
ok("Blatt-CSS aus dem gemeinsamen Baustein eingehaengt", $("zcss").textContent === ZEICHNUNG_CSS);
ok("Uebersicht: Masse", $("ovDim").textContent === "3,000 × 2,60 m");
ok("Uebersicht: Raster/Steinreihen", $("ovGrid").textContent === W.N_grid + " Raster · " + W.lagen + " Steinreihen");
ok("Uebersicht: Spannachsen", $("ovCols").textContent === String(W.tension_columns.length));
ok("Uebersicht: Status baubar", $("ovBadge").textContent === "Baubar");
// [#79] Wand ohne das Feld: die Uebersicht weist F0 aus (Standard), nichts wird geraten.
ok("[#79] Uebersicht: Brandschutz einer Wand ohne das Feld ist F0",
  !("brandklasse" in W) && $("ovBrand").textContent === "F0");

// --- 2) Blattvorschau = gemeinsame Ableitung ([D-6]) ---------------------
const soll = blattHtml(W, eingIst(), normOptionen(eingIst().zeichnung));
ok("Vorschau ist genau blattHtml() des gemeinsamen Bausteins", $("blattwrap").innerHTML === soll.html);
ok("Vorschau enthaelt die Zeichnung", /<svg/.test($("blattwrap").innerHTML) && /<rect/.test($("blattwrap").innerHTML));
ok("Vorschau enthaelt das Schriftfeld", /ztitleblock/.test($("blattwrap").innerHTML));
ok("Masstab angezeigt", $("ovScale").textContent === "1 : " + soll.masstab && Z.masstab === soll.masstab);
ok("[D-2] Masstab ist 1:20", soll.masstab === 20 && $("ovScale").textContent === "1 : 20");
ok("Blattgroesse angezeigt (Blatt der Wand)", $("ovSheet").textContent === "A3 · Papier 420 × 297 mm"
  && soll.blatt.label === "A3");
ok("Druck-CSS passt zum Blatt der Wand", $("pagestyle").textContent === druckCss(soll.blatt)
  && /^@page\{size:A3 landscape;margin:10mm\}/.test($("pagestyle").textContent));
ok("[D-2] keine Formatwahl mehr im Modul (kein A4, kein Blattformat-Feld)",
  !/id="fmt"/.test(html) && !/A4 quer/.test(html) && !/\$\('fmt'\)/.test(html));

// --- 2b) #61 Vorschaugeometrie: echte Papiermasse, nur Bildschirmfaktor -----
// Die Vorschau muss dieselbe Blattgeometrie zeigen wie der Druck. Geprueft wird der
// ECHTE UI-Pfad: was render() aus BLATT abgeleitet und an den Vorschaurahmen gelegt hat.
const PX_JE_MM = 96 / 25.4;
const geoA3 = Z.blattgeometrie;
ok("Vorschau nutzt die kanonische A3-Innenflaeche aus BLATT",
  geoA3.format === "a3" && geoA3.breite_mm === blattInnen("a3").w && geoA3.hoehe_mm === blattInnen("a3").h);
ok("ohne bekannte Layoutbreite bleibt der Bildschirmfaktor deterministisch 1", geoA3.skala === 1);
// Enges Fenster: das VOLLSTAENDIGE Blatt wird gleichmaessig verkleinert — die dargestellte
// Flaeche behaelt exakt das Papierverhaeltnis, es wird kein Bereich neu proportioniert.
$("blattwrap").clientWidth = 800;
fireFenster("resize");
const g800 = Z.blattgeometrie;
const sollSkala = 800 / (blattInnen("a3").w * PX_JE_MM);
ok("enges Fenster verkleinert das Blatt gleichmaessig",
  Math.abs(g800.skala - sollSkala) < 1e-12 && g800.skala < 1);
const hoehePx = parseFloat($("blattwrap").style.height);
ok("Vorschaurahmen traegt die skalierte Blatthoehe (kein Layoutloch)",
  Math.abs(hoehePx - blattInnen("a3").h * PX_JE_MM * g800.skala) < 1e-9);
ok("dargestellte Flaeche hat exakt das Blattverhaeltnis",
  Math.abs(hoehePx / 800 - blattInnen("a3").h / blattInnen("a3").w) < 1e-12);
ok("Bildschirmfaktor liegt als CSS-Variable am Vorschaurahmen",
  $("blattwrap").style["--zskala"] === String(g800.skala));
// Breites Fenster: nie ueber die echte Papiergroesse hinaus vergroessern.
$("blattwrap").clientWidth = 5000;
fireFenster("resize");
ok("breites Fenster vergroessert das Blatt nicht ueber Papiergroesse", Z.blattgeometrie.skala === 1);

// --- 2b') #99 Vorschaurahmen ist am Bildschirm mindestens fensterhoch --------
// Geprueft wird die ECHTE ausgelieferte Seite: `.stage` ist der Container mit der
// Ueberschrift „Blattvorschau". Die Mindesthoehe ist reine Bildschirmdarstellung und
// haengt an keinem Inhalt — sie wirkt mit Zeichnung UND im Leerzustand, weil clearWall()
// nur #blattwrap leert. Im Druck MUSS sie zurueckgenommen werden, sonst waere `100vh`
// eine volle Seitenhoehe und erzwaenge eine zweite Seite.
{
  const druckBlock = html.slice(html.indexOf("@media print{"), html.indexOf("</style>"));
  const bildschirm = html.slice(0, html.indexOf("@media print{"));
  const stageRegel = (t) => (t.match(/\.stage\{[^}]*\}/g) || []);
  ok("[#99] `.stage` traegt im Bildschirm-CSS min-height:100vh",
    stageRegel(bildschirm).some(r => /min-height:\s*100vh/.test(r)));
  ok("[#99] die Mindesthoehe steht ausserhalb des Druckblocks (gilt am Bildschirm immer)",
    !/min-height:\s*100vh/.test(druckBlock) && /min-height:\s*100vh/.test(bildschirm));
  ok("[#99] das Druck-CSS hebt die Mindesthoehe von `.stage` wieder auf",
    stageRegel(druckBlock).some(r => /min-height:\s*0\b/.test(r)));
  ok("[#99] die Mindesthoehe haengt an keinem Zustand und an keinem JS-Eingriff",
    !/min-height/.test(script) && !/style\.minHeight/.test(html));
}
$("blattwrap").clientWidth = 800;
fireFenster("resize");
ok("Projekt-Kopfdaten des Projekts im Blatt", /Rettungswache/.test($("blattwrap").innerHTML) && /A-12/.test($("blattwrap").innerHTML));
ok("kein Nachweis-Ergebnis im Blatt", !/bestanden/i.test($("blattwrap").innerHTML));

// --- 2c) #61 Reduzierter Blattinhalt in Vorschau UND zentralem Export ----
// Geprueft wird beides am selben Text: was der Nutzer sieht ($('blattwrap')) und was der
// zentrale Export schreibt (zeichnungHtml()) — dieselbe Ableitung, also derselbe Befund ([D-6]).
/** Pflichtinhalt des reduzierten Blattes — Ausfuehrungsdaten, kein Erklaertext. */
const pflicht = (t) => /<svg/.test(t) && /<rect/.test(t)                       // Wanddarstellung
  && /ztitleblock/.test(t) && /1 : \d+/.test(t)                                // Schriftfeld/Masstab
  && /Baustellenstückliste/.test(t) && /Stein i/.test(t)                       // Stueckliste
  && /Einbauteile Gewindestangen/.test(t) && /GS-k\d+\.\d+\.\d+/.test(t)       // IDs [P-19]
  && /Spannachsen/.test(t) && /Sonderlängen/.test(t)                           // Kennzahlen
  // kompakte Legende: seit 2026-10-07 je gezeichneter Standardlaenge ein Eintrag mit Laenge
  // ([D-4]); diese Wand hat kein Reststueck und bekommt deshalb auch keinen Legendeneintrag.
  && /Gewindestange \d+ mm/.test(t)
  && !/<div class="zlegende">(?:(?!<\/div>).)*Reststück oben/.test(t)
  && /Einbauteil-ID GS-k/.test(t);
/** Genau die entfernten Textbloecke — Regelkunde und Verwaltungsballast. */
const entfernt = (t) => !/nicht automatisch geprüft/.test(t) && !/Zielregel/.test(t)
  && !/Planungshinweis/.test(t) && !/eingehaltene Vorspannregeln/.test(t)
  && !/Zielvorgaben für die Planung/.test(t) && !/planerisch zu prüfen/.test(t)
  && !/separat prüfen/.test(t) && !/nicht Bestandteil dieser Zeichnung/.test(t)
  && !/Bauherrenschaft/.test(t) && !/Planverfasser/.test(t) && !/>Phase</.test(t)
  && !/>Statik</.test(t) && !/<div class="v">–<\/div>/.test(t) && !t.includes("###");
for (const f of ["a3"]) {
  const sicht = $("blattwrap").innerHTML, exp = zeichnungHtml(W, eingIst());
  ok(`Vorschau ${f.toUpperCase()}: Pflichtinhalt vollstaendig`, pflicht(sicht));
  ok(`Vorschau ${f.toUpperCase()}: entfernte Text-/Verwaltungsbloecke fehlen`, entfernt(sicht));
  ok(`Export ${f.toUpperCase()}: Pflichtinhalt vollstaendig`, pflicht(exp));
  ok(`Export ${f.toUpperCase()}: entfernte Text-/Verwaltungsbloecke fehlen`, entfernt(exp));
  ok(`Export ${f.toUpperCase()} enthaelt genau das sichtbare Blatt ([D-6])`, exp.includes(sicht));
}
// Der Druckpfad bleibt unveraendert: kein zweites Rendering, nur window.print() auf die Vorschau.
globalThis.__printed = false;
$("print").dispatch("click");
ok("#61 Druck bleibt window.print() auf genau die reduzierte Vorschau",
  globalThis.__printed === true && pflicht($("blattwrap").innerHTML)
  && entfernt($("blattwrap").innerHTML));

// --- 3) Darstellungsoptionen: nur eigener Abschnitt wird geschrieben ([D-7]) ---
// Statt eines Mock-Protokolls wird der ECHTE gespeicherte Eingabenstand vorher/nachher
// verglichen — das ist die schaerfere Aussage: es zaehlt, was im Speicher steht.
const vorFormat = eingStand(), kopfVorOptionen = JSON.stringify(kopfIst());
$("steintypen").checked = false;
$("steintypen").dispatch("change");
const nachFormat = eingStand();
ok("Optionswechsel schreibt genau den Abschnitt eingaben.zeichnung",
  geaenderteAbschnitte(vorFormat, nachFormat).join(",") === "zeichnung");
ok("gespeichert sind nur Darstellungsoptionen (format bleibt als Altfeld immer a3)",
  Object.keys(nachFormat.zeichnung).sort().join(",") === "format,masse,planinhalt,steintypen,wasserzeichen"
  && nachFormat.zeichnung.format === "a3" && nachFormat.zeichnung.steintypen === false);
ok("ein Optionswechsel ruehrt die Projekt-Kopfdaten nicht an ([L-11])",
  JSON.stringify(kopfIst()) === kopfVorOptionen);
ok("[D-2] der Masstab bleibt 1:20", Z.masstab === 20);
ok("Vorschau nach Optionswechsel neu gezeichnet", $("blattwrap").innerHTML === blattHtml(W, eingIst(), Z.opt).html);
$("steintypen").checked = true; $("steintypen").dispatch("change");

// --- 3b) [D-2] Ansicht der Vorschau: einpassen oder fest (rollen) — reine Bildschirmsache ---
{
  const vorAnsicht = JSON.stringify(eingStand()), blattVor = $("blattwrap").innerHTML;
  const innen = blattInnen(blattHtml(W, eingIst(), Z.opt).blatt);
  $("blattwrap").clientWidth = 800;
  $("zoom").value = "1"; $("zoom").dispatch("change");
  const g1 = Z.blattgeometrie;
  ok("[D-2] Ansicht 100 %: fester Faktor 1, unabhaengig von der Fensterbreite (Rahmen rollt)",
    g1.skala === 1 && g1.ansicht === "1" && $("blattwrap").style["--zskala"] === "1"
    && Math.abs(parseFloat($("blattwrap").style.height) - (innen.h * PX_JE_MM + 20)) < 1e-9);
  $("zoom").value = "0.5"; $("zoom").dispatch("change");
  const g5 = Z.blattgeometrie;
  ok("[D-2] Ansicht 50 %: Faktor 0,5; Layoutflaeche auf die skalierte Groesse zurueckgenommen",
    g5.skala === 0.5 && Math.abs(parseFloat($("blattwrap").style["--zmr"]) + 0.5 * innen.w * PX_JE_MM) < 1e-9
    && Math.abs(parseFloat($("blattwrap").style["--zmb"]) + 0.5 * innen.h * PX_JE_MM) < 1e-9);
  $("zoom").value = "fit"; $("zoom").dispatch("change");
  const gf = Z.blattgeometrie;
  ok("[D-2] Ansicht „Ganzes Blatt“: wieder auf die Breite eingepasst",
    gf.ansicht === "fit" && Math.abs(gf.skala - 800 / (innen.w * PX_JE_MM)) < 1e-12
    && Math.abs(parseFloat($("blattwrap").style.height) - innen.h * PX_JE_MM * gf.skala) < 1e-9);
  ok("[D-2] die Ansicht ist keine Darstellungsoption: nichts gespeichert, Blatt unveraendert",
    JSON.stringify(eingStand()) === vorAnsicht && $("blattwrap").innerHTML === blattVor);
  ok("[D-2] der Vorschaurahmen rollt (overflow:auto), im Druck gilt die Papiergroesse",
    /#blattwrap\{[^}]*overflow:auto/.test(html)
    && /#blattwrap \.zsheet\{box-shadow:none;transform:none;margin:0\}/.test(html));
}

$("masse").checked = false; $("masse").dispatch("change");
ok("Bemassung abschaltbar", Z.opt.masse === false && !/ m<\/text>/.test($("blattwrap").innerHTML));
$("masse").checked = true; $("masse").dispatch("change");
$("wm").checked = true; $("wm").dispatch("change");
ok("Wasserzeichen zuschaltbar", Z.opt.wasserzeichen === true && /Vorabzug/.test($("blattwrap").innerHTML));
$("wm").checked = false; $("wm").dispatch("change");
$("planinhalt").value = "Ausführungsplan Wand"; $("planinhalt").dispatch("change");
ok("Planinhalt wirkt im Blatt", /Ausführungsplan Wand/.test($("blattwrap").innerHTML));
ok("kein Schreibzugriff auf einen fremden Abschnitt",
  geaenderteAbschnitte(vorFormat, eingStand()).join(",") === "zeichnung");

// --- 4) Wandelement wird nie geschrieben ---------------------------------
// Am ECHTEN Speicher geprueft: das gespeicherte Wandelement ist nach allen Bedienschritten
// byte-gleich dem gerechneten. Dass die Seite dafuer gar keinen Weg hat, sichert zusaetzlich
// die Quelltextpruefung.
ok("das gespeicherte Wandelement ist unveraendert",
  JSON.stringify(store.holeElement(idW).wandelement) === JSON.stringify(W));
ok("Modulquelltext schreibt kein Wandelement",
  !/setzeWandelement|speichereWandelement|neuesElement|buildWall/.test(html));
ok("der Altbestand eingaben.projekt bleibt leer ([L-11])",
  JSON.stringify(eingStand().projekt) === "{}");

// --- 5) Elementwechsel von aussen (Kopfleiste/Startseite) ----------------
const idW2 = stelleAktiv(W2, { zeichnung: { format: "a4" } });
ok("externer Wechsel laedt das neue Wandelement",
  JSON.stringify(Z.wall) === JSON.stringify(W2) && W2.name !== W.name
  && $("wandinfo").kinder[0]?.textContent === W2.name);
// [D-2] Altbestand `format: "a4"` wird toleriert; die 6-m-Wand bekommt bei 1:20 ein in der
// Breite verlaengertes A3-Blatt — Vorschaugeometrie, Anzeige und @page folgen DIESEM Blatt.
{
  const b2 = blattHtml(W2, eingIst(), Z.opt), g2 = Z.blattgeometrie;
  ok("[D-2] altes a4 in den Eingaben wird toleriert (Option ist a3, nichts bricht)", Z.opt.format === "a3");
  ok("[D-2] lange Wand: 1:20 auf verlaengertem A3 (Breite in 210-mm-Schritten)",
    b2.masstab === 20 && Z.masstab === 20 && b2.blatt.format === "a3" && b2.blatt.verlaengert
    && b2.papier_mm.h === 297 && b2.papier_mm.w > 420 && b2.papier_mm.w % 210 === 0);
  ok("[D-2] Vorschau zeigt dasselbe (breitere) Blatt wie der Export",
    g2.breite_mm === b2.papier_mm.w - 20 && g2.hoehe_mm === 277 && g2.label === b2.blatt.label
    && zeichnungHtml(W2, eingIst()).includes($("blattwrap").innerHTML)
    && $("ovSheet").textContent === b2.blatt.label + " · Papier " + b2.papier_mm.w + " × 297 mm");
  ok("[D-2] @page folgt dem tatsaechlichen Blatt (Druck bleibt echt 1:20)",
    $("pagestyle").textContent === druckCss(b2.blatt)
    && $("pagestyle").textContent.startsWith(`@page{size:${b2.papier_mm.w}mm 297mm;margin:10mm}`)
    && zeichnungHtml(W2, eingIst()).includes(druckCss(b2.blatt)));
}
ok("Vorschau zeigt das neue Element", $("blattwrap").innerHTML === blattHtml(W2, eingIst(), Z.opt).html);

// --- 5b) Regression: schaedlicher Wandelementname wird nie als Markup gesetzt ---
// Der Name kommt vom Nutzer (Modul 0) und reist im Projekt-JSON mit, ist also nicht
// vertrauenswuerdig. Weder die Wandinfo im Modul noch das Blatt/der Export duerfen ihn
// als HTML interpretieren.
// Seit dem Entscheid 03.11.2026 behaelt nur eine NICHT eingetragene Wand ihren freien
// Namen (eine eingetragene heisst `Wand_<Kuerzel>-<Nr>`). Die Escaping-Pruefung laeuft
// deshalb mit einer solchen Wand — sie ist jederzeit aktivierbar ([L-10]) und traegt den
// boesen Namen unveraendert bis ins Blatt.
const BOESE = '<img src=x onerror="alert(1)"><script>alert(2)</' + 'script>';
const WX = buildWall(BOESE, 3000, 2600, []);
const idWX = store.speichere(WX.name, WX, undefined, { zeichnung: { format: "a3" } });  // NICHT eingetragen
store.setzeAktiv(idWX);
ok("boeser Name: die Wand ist nicht eingetragen und behaelt ihren freien Namen",
  store.wandVerortung(idWX) == null && store.holeElement(idWX).name === BOESE
  && Z.wall && Z.wall.name === BOESE);
const info = $("wandinfo");
ok("boeser Name landet als Textknoten, nicht als Markup",
  info.kinder.length === 1 && info.kinder[0].tagName === "b"
  && info.kinder[0].innerHTML === "" && info.kinder[0].textContent === BOESE);
ok("Wandinfo setzt nie Markup (innerHTML bleibt leer, Name nur als Text)",
  info.innerHTML === "" && info.textContent.includes(BOESE));
ok("Blatt escaped den Namen (Kopfzeile, Schriftfeld, SVG-Beschriftung)",
  !/<img src=x|<script>alert/i.test($("blattwrap").innerHTML)
  && /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;/.test($("blattwrap").innerHTML));
ok("Exportdateien escapen den Namen ebenfalls",
  !/<img src=x|<script>alert/i.test(zeichnungHtml(WX, eingIst()))
  && !/<img src=x|<script>alert/i.test(zeichnungSvgText(WX, eingIst())));

// --- 6) Ohne aktives Wandelement: Verweis auf Modul 0, kein Demo ---------
store.setzeAktiv(null);
ok("ohne aktives Element keine Zeichnung", Z.wall === null && $("blattwrap").innerHTML === "");
ok("Hinweis verweist auf die Startseite", /Kein aktives Wandelement/.test($("wandinfo").textContent));
ok("Uebersicht zurueckgesetzt", $("ovDim").textContent === "—" && $("ovScale").textContent === "—");
globalThis.__printed = false; alertMsg = null;
$("print").dispatch("click");
ok("Druck ohne Wandelement wird abgelehnt (Hinweis statt leerem Blatt)",
  globalThis.__printed === false && /Kein aktives Wandelement/.test(alertMsg || ""));

// --- 7) Druck: dasselbe Blatt wie Vorschau und Export -------------------
store.setzeAktiv(idW);
$("print").dispatch("click");
ok("Druck loest window.print() aus", globalThis.__printed === true);
ok("gedruckt wird die Vorschau selbst (kein zweites Rendering)",
  $("blattwrap").innerHTML === blattHtml(W, eingIst(), Z.opt).html
  && !/printdoc/.test(html));
// Deckungsgleichheit zum zentralen Export: das Blatt der Vorschau steckt unveraendert
// im Export-Dokument, und das Export-SVG ist dasselbe Blatt-SVG.
const exportDok = zeichnungHtml(W, eingIst());
ok("Blatt der Vorschau steckt identisch im Export-Dokument", exportDok.includes($("blattwrap").innerHTML));
// #61: Gedruckt wird genau die sichtbare Vorschau — dieselbe Blattgeometrie, dieselbe
// CSS-Basis, dasselbe @page. Vom Papier weicht allein der Bildschirmfaktor ab.
ok("gedruckte Blattgeometrie ist die der Vorschau",
  Z.blattgeometrie.format === blattHtml(W, eingIst(), Z.opt).blatt.format
  && Z.blattgeometrie.breite_mm === blattInnen(blattHtml(W, eingIst(), Z.opt).blatt).w
  && Z.blattgeometrie.hoehe_mm === blattInnen(blattHtml(W, eingIst(), Z.opt).blatt).h);
ok("Export-Dokument nutzt dieselbe CSS-Basis und dasselbe @page wie die Vorschau",
  exportDok.includes(ZEICHNUNG_CSS) && exportDok.includes(druckCss(blattHtml(W, eingIst(), Z.opt).blatt))
  && $("pagestyle").textContent === druckCss(blattHtml(W, eingIst(), Z.opt).blatt));
ok("Export-SVG ist die Zeichnung dieses Blattes",
  zeichnungSvgText(W, eingIst()).includes(blattHtml(W, eingIst(), Z.opt).svg.replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, "")));

// --- 7b) #79 Brandschutzklassifikation im ECHTEN Seitenpfad --------------
// Aktives Wandelement mit F30 (so, wie Modul 1 es gespeichert hat). Geprueft wird das
// von DIESER Seite erzeugte Blatt — Kurztext, Legende, Uebersicht — und dass Druck-HTML
// und SVG-Datei des zentralen Exports dieselbe Zeichenkette tragen ([D-6]).
const W79 = buildWall("IW-79", 3000, 2600, []);
W79.brandklasse = "F30";
const vor79 = eingStand(stelleAktiv(W79));
const sicht79 = $("blattwrap").innerHTML;
const g79 = (sicht79.match(/<g class="brand"[\s\S]*?<\/g>/) || [])[0] || "";
ok("[#79] Uebersicht zeigt die Klassifikation der aktiven Wand", $("ovBrand").textContent === "F30");
ok("[#79] das erzeugte Blatt traegt den Kurztext F30",
  /<g class="brand" data-brandklasse="F30">/.test(sicht79) && sicht79.includes("Brandschutz F30"));
ok("[#79] die Legende des Blattes benennt beide Klassifikationen in Worten",
  sicht79.includes("ohne Brandschutzklassifikation")
  && sicht79.includes("Brandschutzklassifikation F30"));
ok("[#79] Druck-HTML und SVG-Datei des zentralen Exports tragen dieselbe Angabe",
  g79.length > 0 && zeichnungHtml(W79, eingIst()).includes(g79)
  && zeichnungSvgText(W79, eingIst()).includes(g79));
globalThis.__printed = false;
$("print").dispatch("click");
ok("[#79] gedruckt wird genau dieses Blatt (kein zweites Rendering)",
  globalThis.__printed === true && $("blattwrap").innerHTML === sicht79);
ok("[#79] die Seite schreibt die Klassifikation nirgends zurueck",
  W79.brandklasse === "F30"
  && JSON.stringify(eingStand()) === JSON.stringify(vor79)
  && !JSON.stringify(eingStand()).includes("brandklasse"));
// Dieselbe Seite, Wand OHNE das Feld: F0 in Blatt und Uebersicht — nichts geraten,
// und das Wandelement bekommt das Feld dabei nicht untergeschoben.
const W79b = buildWall("IW-79b", 2000, 2600, []);
stelleAktiv(W79b);
ok("[#79] Wand ohne das Feld: Blatt und Uebersicht weisen F0 aus",
  $("ovBrand").textContent === "F0"
  && /<g class="brand" data-brandklasse="F0">/.test($("blattwrap").innerHTML)
  && $("blattwrap").innerHTML.includes("Brandschutz F0")
  && !("brandklasse" in W79b));

// --- 7c) #82 Verzahnungsbereiche im ECHTEN Seitenpfad --------------------
// Gebaut wird ueber den echten Rechenkern (buildWall mit `interlocks`), gezeigt wird das
// von DIESER Seite erzeugte Blatt. Geprueft werden Kennzeichnung an der Rasterlage,
// Legende, Mangelblock und die Deckungsgleichheit mit Druck-HTML und SVG-Datei ([D-6]).
//
// Wandelement-Gruppen werden BALANCIERT ausgeschnitten (nicht per gierigem Muster):
// die Verzahnungsgruppe enthaelt je Bereich eine eigene Untergruppe.
function gruppe(svg, klasse) {
  const start = svg.indexOf(`<g class="${klasse}"`);
  if (start < 0) return "";
  let i = start, tiefe = 0;
  while (i < svg.length) {
    if (svg.startsWith("<g", i)) { tiefe++; i = svg.indexOf(">", i) + 1; continue; }
    if (svg.startsWith("</g>", i)) { tiefe--; i += 4; if (!tiefe) return svg.slice(start, i); continue; }
    i++;
  }
  return "";
}
/** Gezeichnete Steinrechtecke eines Blatt-SVG als {x,y,w,h,typ} (Papier-mm). */
const steinRechtecke = (svg) => [...svg.matchAll(
  /<rect x="([-\d.]+)" y="([-\d.]+)" width="([\d.]+)" height="([\d.]+)" fill="(#[0-9a-f]{6})"/g)]
  .filter(m => m[5] === FARBE.i3 || m[5] === FARBE.i2)
  .map(m => ({ x: +m[1], y: +m[2], w: +m[3], h: +m[4], typ: m[5] === FARBE.i3 ? "i3" : "i2" }));

// 3000 mm = 24 Raster; Bereich 5…8 laesst links 5 und rechts 16 Raster stehen — beides
// baubare Restbreiten, der Fall ist also regelkonform ([G-6]).
const W82 = buildWall("IW-82", 3000, 2600, [], null, null, [], [{ g0: 5, g1: 8, start_parity: 0 }]);
const W82ohne = buildWall("IW-82", 3000, 2600, []);
ok("[#82] Testwand traegt genau einen gueltigen Verzahnungsbereich (Voraussetzung)",
  W82.interlocks.length === 1 && W82.interlocks[0].g0 === 5 && W82.interlocks[0].g1 === 8
  && W82.validation.interlock_fehler.length === 0
  && W82.validation.interlock_invalid_segments.length === 0
  && W82ohne.interlocks.length === 0);

const id82 = stelleAktiv(W82);
const sicht82 = $("blattwrap").innerHTML;
const svg82 = (sicht82.match(/<svg[\s\S]*?<\/svg>/) || [""])[0];
const g82 = gruppe(svg82, "verzahnung");
const M82 = Z.masstab;                       // Masstab genau dieses Blattes

ok("[#82] Uebersicht nennt die Verzahnungsbereiche der aktiven Wand",
  $("ovVerzahnung").textContent === "1 Bereich");
ok("[#82] das erzeugte Blatt traegt eine eigene Kennzeichnungsgruppe je Bereich",
  g82.length > 0 && g82.includes('data-verzahnung="5-8"'));
// Rasterlage: die beiden gestrichelten Begrenzungslinien stehen exakt auf g0 und g1.
{
  const x = k => PAD_MM + k * 125 / M82;
  const senkrecht = [...g82.matchAll(
    /<line x1="([-\d.]+)" y1="([-\d.]+)" x2="([-\d.]+)" y2="([-\d.]+)"[^>]*stroke-dasharray/g)]
    .map(m => ({ x: +m[1], y0: +m[2], y1: +m[4] }));
  ok("[#82] die Kennzeichnung sitzt auf der realen Rasterlage des Bereichs",
    senkrecht.length === 2
    && Math.abs(senkrecht[0].x - x(5)) < 5e-4 && Math.abs(senkrecht[1].x - x(8)) < 5e-4);
  // … und laeuft ueber die volle Wandhoehe des Bereichs (Wandfuss bis Oberkante).
  const hPx = W82.height_mm / M82;
  ok("[#82] die Kennzeichnung laeuft ueber die volle Hoehe des Bereichs",
    senkrecht.every(l => Math.abs(l.y0 - (PAD_MM + hPx)) < 5e-4 && Math.abs(l.y1 - PAD_MM) < 5e-4));
}
ok("[#82] die Aussparungen sind schraffiert (zweites, nicht farbliches Merkmal)",
  (g82.match(/<line /g) || []).length > 10);
ok("[#82] die Legende des Blattes erklaert die Kennzeichnung in Worten",
  sicht82.includes(VERZAHNUNG.name) && sicht82.includes(">" + VERZAHNUNG.kuerzel + "</b>"));
// Schwarz-Weiss: ohne jede Farbangabe bleiben Kurztext, Strichelung und Legende lesbar.
{
  const ohneFarbe = s => s.replace(/(?:fill|stroke)="#[0-9a-fA-F]{3,8}"/g, "")
    .replace(/style="color:#[0-9a-fA-F]{3,8}"/g, "");
  ok("[#82] die Kennzeichnung haengt nicht an einer Farbe (Schwarz-Weiss-Ausdruck)",
    ohneFarbe(g82).includes(">" + VERZAHNUNG.kuerzel + "<")
    && /stroke-dasharray/.test(ohneFarbe(g82))
    && ohneFarbe(sicht82).includes(VERZAHNUNG.name));
}
ok("[#82] Druck-HTML und SVG-Datei des zentralen Exports tragen dieselbe Zeichenkette",
  zeichnungHtml(W82, eingIst()).includes(g82) && zeichnungSvgText(W82, eingIst()).includes(g82));
globalThis.__printed = false;
$("print").dispatch("click");
ok("[#82] gedruckt wird genau dieses Blatt (kein zweites Rendering)",
  globalThis.__printed === true && $("blattwrap").innerHTML === sicht82);
// Der gezeichnete Verband ist GENAU der des Wandelements — kein Stein mehr, keiner weniger.
{
  const soll = W82.courses.flatMap(c => c.stones.map(st => ({
    x: PAD_MM + st.x0 / M82, w: (st.x1 - st.x0) / M82, typ: st.type })));
  const ist = steinRechtecke(svg82);
  ok("[#82] gezeichnete Steine entsprechen genau den Steinen des Wandelements",
    ist.length === soll.length && soll.every(s => ist.some(r => r.typ === s.typ
      && Math.abs(r.x - s.x) < 5e-4 && Math.abs(r.w - s.w) < 5e-4)));
}
ok("[#82] die Brandschutzgruppe bleibt die letzte Gruppe des Blatt-SVG",
  svg82.endsWith(gruppe(svg82, "brand") + "</svg>"));
ok("[#82] ohne Befund kein Verzahnungs-Mangelblock", !sicht82.includes(VERZAHNUNG_TITEL));

// Dieselbe Wand OHNE Verzahnungsbereich: keine Kennzeichnung, kein Legendeneintrag —
// und Vorschau, Druck-HTML und SVG-Datei bleiben untereinander deckungsgleich.
stelleAktiv(W82ohne);
{
  const sichtOhne = $("blattwrap").innerHTML;
  const svgOhne = (sichtOhne.match(/<svg[\s\S]*?<\/svg>/) || [""])[0];
  ok("[#82] Wand ohne Verzahnung: weder Kennzeichnung noch Legendeneintrag",
    !/class="verzahnung"/.test(sichtOhne) && !sichtOhne.includes(VERZAHNUNG.name)
    && !sichtOhne.includes(VERZAHNUNG_TITEL));
  ok("[#82] Wand ohne Verzahnung: Vorschau, Druck-HTML und SVG-Datei sind deckungsgleich",
    zeichnungHtml(W82ohne, eingIst()).includes(sichtOhne)
    && zeichnungSvgText(W82ohne, eingIst()).includes(svgOhne.replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, "")));
  ok("[#82] Masstab und Blattformat sind mit und ohne Verzahnung gleich",
    Z.masstab === M82 && $("ovVerzahnung").textContent === "keine");
}

// Regelwidriger Bereich: er wird NICHT gezeichnet (er steht nicht im Verband), sondern
// benannt im eigenen Mangelblock — zusammen mit der dadurch nicht baubaren Restbreite.
const W82f = buildWall("IW-82f", 3000, 2600, [new Opening(10, 16, 0, 10, "tuer")], null, null, [],
  [{ g0: 1, g1: 4, start_parity: 0 }, { g0: 11, g1: 13, start_parity: 1 }]);
ok("[#82] Testwand: ein Bereich abgewiesen, ein Restsegment nicht baubar (Voraussetzung)",
  W82f.interlocks.length === 1
  && W82f.validation.interlock_fehler.some(f => f.grund === "ueberlappt_oeffnung")
  && W82f.validation.interlock_invalid_segments.length > 0);
const id82f = stelleAktiv(W82f);
const vor82f = eingStand(id82f);
{
  const sichtF = $("blattwrap").innerHTML;
  const svgF = (sichtF.match(/<svg[\s\S]*?<\/svg>/) || [""])[0];
  ok("[#82] der regelwidrige Bereich steht benannt im Mangelblock des Blattes",
    sichtF.includes(VERZAHNUNG_TITEL) && sichtF.includes(VERZAHNUNG_GRUND.ueberlappt_oeffnung)
    && sichtF.includes("Raster 11–13"));
  ok("[#82] das nicht baubare Restsegment steht mit Steinreihe und Rasterlage dabei",
    sichtF.includes(VERZAHNUNG_RESTSEGMENT) && /Steinreihe 1, Raster 0, Breite 1 Raster/.test(sichtF));
  ok("[#82] gezeichnet wird nur der gueltige Bereich (nichts wird erfunden)",
    gruppe(svgF, "verzahnung").includes('data-verzahnung="1-4"')
    && !svgF.includes('data-verzahnung="11-13"'));
  ok("[#82] auch hier entsprechen die gezeichneten Steine genau dem Wandelement", (() => {
    const m = Z.masstab;
    const soll = W82f.courses.flatMap(c => c.stones.map(st => ({
      x: PAD_MM + st.x0 / m, w: (st.x1 - st.x0) / m, typ: st.type })));
    const ist = steinRechtecke(svgF);
    return ist.length === soll.length && soll.every(s => ist.some(r => r.typ === s.typ
      && Math.abs(r.x - s.x) < 5e-4 && Math.abs(r.w - s.w) < 5e-4));
  })());
  ok("[#82] derselbe Mangel steht im Druck-HTML des zentralen Exports ([D-6])",
    zeichnungHtml(W82f, eingIst()).includes(VERZAHNUNG_GRUND.ueberlappt_oeffnung)
    && zeichnungHtml(W82f, eingIst()).includes(VERZAHNUNG_RESTSEGMENT));
  // [G-12] ist KEIN Baubarkeitsausschluss: der eigene Kasten sagt, dass der Bereich nicht
  // ausgefuehrt ist — er erklaert das Blatt nicht fuer unvollstaendig. Geprueft ab dem
  // Verzahnungstitel, damit ein etwaiger Zuschnitt-Mangelblock davor nicht mitzaehlt.
  ok("[#82] der Verzahnungsmangel erklaert das Blatt nicht fuer unvollstaendig",
    sichtF.includes("nicht ausgeführt")
    && !/unvollständig/.test(sichtF.slice(sichtF.indexOf(VERZAHNUNG_TITEL))));
}
ok("[#82] die Seite schreibt die Verzahnung nirgends zurueck",
  JSON.stringify(store.holeElement(id82f).wandelement.interlocks) === JSON.stringify(W82f.interlocks)
  && JSON.stringify(eingStand(id82f)) === JSON.stringify(vor82f)
  && !JSON.stringify(eingStand(id82f)).includes("interlock"));
ok("[#82] Modul 7 hat kein Bedienelement fuer Verzahnungsbereiche und zeichnet sie nicht selbst",
  !/<select[^>]*verzahn/i.test(html) && !/<input[^>]*verzahn/i.test(html)
  && !/interlocks\s*=/.test(html) && !/<g class="verzahnung"/.test(html));
store.setzeAktiv(idW);

// --- 7d) #68 Plankopf: die Kopfdaten des Projekts in Modul 7 pflegen -----
// Der ECHTE Nutzerpfad an den echten Bedienelementen, gegen den ECHTEN Speicher:
// eintragen -> im Projekt gespeichert ([L-11]) -> unmittelbar im Schriftfeld. Die
// Trennung nach Option A (2026-08-17) wird dabei mitgeprueft: Planverfasser und Phase
// werden gespeichert, erscheinen aber auf KEINEM Blatt (#61/[D-8]).
{
  // (a) Beim Oeffnen stehen die gespeicherten Kopfdaten des Projekts in den Feldern.
  ok("[#68] die Felder zeigen die gespeicherten Kopfdaten des Projekts der aktiven Wand",
    $("kd-planverfasser").value === "Polycare" && $("kd-phase").value === "Ausführungsplanung"
    && $("kd-plannr").value === "A-12" && $("kd-index").value === "2" && $("kd-gez").value === "TB");
  ok("[#68] die Statuszeile benennt das Projekt, an dem gepflegt wird — und mit Schreibweg "
    + "sind die Felder ganz normal pflegbar",
    /Rettungswache/.test($("kd-status").textContent)
    && $("kd-plannr").readOnly === false && !$("kd-plannr").getAttribute("aria-disabled")
    && !$("kd-plannr").getAttribute("aria-invalid"));
  ok("[#68] Projektname und Bauherrenschaft sind hier NICHT bearbeitbar",
    !/<input[^>]*id="kd-(name|bauherr|projekt)"/.test(html));

  // (b) Plan-Nr. eintragen: im Projekt gespeichert und SOFORT im Schriftfeld.
  const eingVorKd = eingStand(), weVorKd = JSON.stringify(store.holeElement(idW).wandelement);
  $("kd-plannr").value = "A-99"; $("kd-plannr").dispatch("change");
  ok("[#68] die Plan-Nr. wird im Projekt der aktiven Wand gespeichert ([L-11])",
    kopfIst().plan_nr === "A-99");
  ok("[#68] sie steht ohne Neuladen im Schriftfeld der Vorschau",
    $("blattwrap").innerHTML.includes('<div class="k">Plan Nr.</div><div class="v">A-99</div>')
    && !$("blattwrap").innerHTML.includes("A-12"));
  ok("[#68] das Blatt bleibt genau blattHtml() — Vorschau und Export decken sich ([D-6])",
    $("blattwrap").innerHTML === blattHtml(W, eingIst(), Z.opt).html
    && zeichnungHtml(W, eingIst()).includes($("blattwrap").innerHTML));
  ok("[#68] geschrieben wird NUR am Projekt: weder Eingaben noch Wandelement aendern sich",
    JSON.stringify(eingStand()) === JSON.stringify(eingVorKd)
    && JSON.stringify(eingStand().projekt) === "{}"
    && JSON.stringify(store.holeElement(idW).wandelement) === weVorKd);

  // (c) Index und Gez. verhalten sich gleich.
  $("kd-index").value = "3"; $("kd-index").dispatch("change");
  $("kd-gez").value = "MM"; $("kd-gez").dispatch("change");
  ok("[#68] Index und Gez. stehen ebenfalls unmittelbar im Schriftfeld",
    kopfIst().index === "3" && kopfIst().gez === "MM"
    && $("blattwrap").innerHTML.includes('<div class="k">Index</div><div class="v">3</div>')
    && $("blattwrap").innerHTML.includes('<div class="k">Gez.</div><div class="v">MM</div>'));

  // (d) Option A: Planverfasser und Phase werden gespeichert, stehen aber auf KEINEM Blatt.
  $("kd-planverfasser").value = "Polycare Planung"; $("kd-planverfasser").dispatch("change");
  $("kd-phase").value = "Genehmigungsplanung"; $("kd-phase").dispatch("change");
  const blattKd = $("blattwrap").innerHTML;
  ok("[#68] Planverfasser und Phase werden am Projekt gespeichert",
    kopfIst().planverfasser === "Polycare Planung" && kopfIst().phase === "Genehmigungsplanung");
  ok("[#68] sie erscheinen auf KEINEM Blatt — Vorschau, Druck-HTML und SVG-Datei (Option A)",
    !blattKd.includes("Polycare Planung") && !blattKd.includes("Genehmigungsplanung")
    && !zeichnungHtml(W, eingIst()).includes("Polycare Planung")
    && !zeichnungHtml(W, eingIst()).includes("Genehmigungsplanung")
    && !zeichnungSvgText(W, eingIst()).includes("Polycare Planung")
    && !zeichnungSvgText(W, eingIst()).includes("Genehmigungsplanung")
    // und die Regressionszusicherung gegen die beiden Schriftfeldzeilen haelt weiter
    && entfernt(blattKd));
  ok("[#68] die Oberflaeche sagt ausdruecklich, dass beide auf keinem Blatt erscheinen",
    /erscheinen aber auf <b>keinem<\/b> Blatt/.test(html));

  // (e) Ein leer gelassenes Feld entfernt die Angabe — und erzeugt keine Schriftfeldzeile.
  $("kd-index").value = ""; $("kd-index").dispatch("change");
  ok("[#68] ein leeres Feld entfernt die Angabe und laesst die Schriftfeldzeile entfallen",
    kopfIst().index === undefined
    && !$("blattwrap").innerHTML.includes('<div class="k">Index</div>')
    && !$("blattwrap").innerHTML.includes('<div class="v">–</div>')
    && entfernt($("blattwrap").innerHTML));

  // (f) Wand ohne Projektzuordnung: benannt gemeldet, NICHTS gespeichert.
  const WF = buildWall("IW-frei", 2000, 2600, []);
  const idFrei = store.speichere(WF.name, WF);          // ausdruecklich NICHT verortet ([L-4])
  store.setzeAktiv(idFrei);
  const kopfVorFrei = JSON.stringify(kopfIst());
  const prjVorFrei = localStorage.getItem("sembla:projekte");
  // #144/#145: „deaktivierte und schreibgeschuetzte Felder bleiben korrekt erkennbar" — der
  // gesperrte Zustand bleibt also erhalten, wird aber ANSAGBAR. Statt `disabled` (nicht
  // fokussierbar, Name und Grund werden nie vorgelesen) tragen die Felder `readonly` +
  // `aria-disabled`: die Tastatur springt sie an, Name, Zustand und Grund werden genannt,
  // und eintippen laesst sich nichts, was danach verworfen wuerde.
  ok("[#68] ohne Projektzuordnung sind die Felder erreichbar, aber schreibgeschuetzt und als "
    + "deaktiviert ausgezeichnet — mit dem Grund als Beschreibung am Feld",
    ["kd-plannr", "kd-planverfasser", "kd-phase", "kd-index", "kd-gez"].every(i => {
      const el = $(i);
      return !el.disabled && el.readOnly === true
        && el.getAttribute("aria-disabled") === "true"
        && String(el.getAttribute("aria-describedby") || "").split(/\s+/).includes("kd-status"); })
    && /keinem Projekt zugeordnet/.test($("kd-status").textContent));
  $("kd-plannr").value = "X-1"; $("kd-plannr").dispatch("change");
  ok("[#68] eine Eingabe an einer projektlosen Wand speichert nichts und wird gemeldet",
    JSON.stringify(kopfIst()) === kopfVorFrei
    && localStorage.getItem("sembla:projekte") === prjVorFrei
    && /keinem Projekt zugeordnet/.test($("kd-msg").textContent));
  ok("[#68] das Feld faellt auf den angezeigten Stand zurueck (nichts Erfundenes bleibt stehen)",
    $("kd-plannr").value === "");
  ok("[#68] der Altbestand eingaben.projekt bleibt dabei read-only und leer",
    JSON.stringify(store.holeEingaben(idFrei).projekt) === "{}");

  // (g) Die Schranke ist Gurt UND Hosentraeger: [L-10] macht den Fremdprojekt-Fall schon
  // unerreichbar — ein Projektwechsel hebt den Wandzeiger auf, und die Wand des anderen
  // Projekts laesst sich nicht aktiv setzen.
  const PRJ2 = store.fuegeProjektHinzu("Zweitprojekt");
  ok("[#68]/[L-10] ein Projektwechsel hebt den Wandzeiger auf",
    store.aktivId() === null && Z.wall === null);
  let verweigert = false;
  try { store.setzeAktiv(idW); } catch { verweigert = true; }
  ok("[#68]/[L-10] eine Wand des anderen Projekts laesst sich gar nicht aktiv setzen", verweigert);
  store.loescheProjekt(PRJ2.projekt.id);
  store.setzeAktivesProjekt(PRJ.projekt.id);
  store.setzeAktivesGeschoss(GESCHOSS);
  store.setzeAktiv(idW);

  // (h) Ein Schreibweg, kein zweiter: Kopfdaten laufen ausschliesslich ueber setzeKopfdaten.
  ok("[#68] Kopfdaten werden ausschliesslich ueber store.setzeKopfdaten geschrieben",
    // genau EIN Aufruf, und er uebergibt genau den Patch der fuenf Bedienelemente
    (html.match(/store\.setzeKopfdaten\(kopfdatenAusUi\(\)\)/g) || []).length === 1
    && !/mergeEingaben\(['"]projekt['"]/.test(html)
    && !/store\.setzeMappe|store\.aendereMappe|store\.verorteWand/.test(html));
}

// --- 7e) #109 Aenderung DERSELBEN aktiven Wand wirkt ohne Neuladen -------
// Der ECHTE Speicherpfad, wie ihn Modul 1 geht: `speichereAktiv` schreibt das neu
// gerechnete Wandelement unter DERSELBEN Kennung und benachrichtigt. Vorher war das
// Blatt danach der alte Stand, weil der Abonnent nur auf eine gewechselte Kennung
// reagierte. Mitgeprueft wird, dass der Neuaufbau rein lesend ist und die gesetzten
// Darstellungsoptionen nicht auf Standardwerte zurueckfallen.
{
  const W109 = buildWall("IW-109", 3000, 2600, []);
  const id109 = stelleAktiv(W109);
  // Darstellungsoptionen ueber die ECHTEN Bedienelemente setzen (nicht Standard: Steintypen aus + Wasserzeichen).
  $("steintypen").checked = false; $("steintypen").dispatch("change");
  $("wm").checked = true; $("wm").dispatch("change");
  const optVor = JSON.stringify(Z.opt);
  ok("[#109] Voraussetzung: abweichende Darstellungsoptionen gesetzt",
    Z.opt.steintypen === false && Z.opt.wasserzeichen === true);

  // Dieselbe Wand, neu gerechnet: nur die Hoehe ist anders (2600 -> 3400 mm = 17 Steinreihen).
  // Modul 1 baut sie unter dem Namen, den die Wand traegt — seit dem Eintragen der
  // erzeugte `Wand_<Kuerzel>-<Nr>` (Entscheid 03.11.2026).
  ok("[#109] Voraussetzung: die eingetragene Wand traegt den erzeugten Namen",
    ERZEUGTER_NAME.test(W109.name) && store.holeElement(id109).name === W109.name);
  const W109neu = buildWall(W109.name, 3000, 3400, []);
  ok("[#109] Voraussetzung: die neue Fassung unterscheidet sich wirklich",
    W109neu.height_mm === 3400 && W109neu.lagen !== W109.lagen);
  const kopfVor = JSON.stringify(kopfIst()), eingVor = JSON.stringify(eingStand(id109));
  store.speichereAktiv(W109neu);                 // Modul-1-Pfad: schreibt + benachrichtigt

  ok("[#109] die aktive Kennung ist dabei unveraendert geblieben (Voraussetzung)",
    store.aktivId() === id109);
  ok("[#109] Modul 7 hat das neu gerechnete Wandelement uebernommen",
    JSON.stringify(Z.wall) === JSON.stringify(W109neu));
  ok("[#109] die Uebersicht zeigt die neuen Wandmasse",
    $("ovDim").textContent === "3,000 × 3,40 m"
    && $("ovGrid").textContent === W109neu.N_grid + " Raster · " + W109neu.lagen + " Steinreihen");
  ok("[#109] die Vorschau ist genau das Blatt der NEUEN Wand ([D-6])",
    $("blattwrap").innerHTML === blattHtml(W109neu, eingIst(), Z.opt).html
    && $("blattwrap").innerHTML !== blattHtml(W109, eingIst(), Z.opt).html);
  ok("[#109] Masstab und Druck-CSS sind gemeinsam nachgefuehrt",
    Z.masstab === blattHtml(W109neu, eingIst(), Z.opt).masstab
    && $("ovScale").textContent === "1 : " + Z.masstab
    && $("pagestyle").textContent === druckCss(blattHtml(W109neu, eingIst(), Z.opt).blatt));
  ok("[#109] die gesetzten Darstellungsoptionen stehen unveraendert (kein Rueckfall auf Standard)",
    JSON.stringify(Z.opt) === optVor && $("steintypen").checked === false && $("wm").checked === true
    && JSON.stringify(Z.opt) !== JSON.stringify(standardOptionen()));
  ok("[#109] der Wandname wird frisch gelesen", $("wandinfo").kinder[0]?.textContent === W109.name);
  ok("[#109] der Neuaufbau schreibt nichts zurueck",
    JSON.stringify(store.holeElement(id109).wandelement) === JSON.stringify(W109neu)
    && JSON.stringify(eingStand(id109)) === eingVor
    && JSON.stringify(kopfIst()) === kopfVor);

  // Der Kennungswechsel verhaelt sich unveraendert: anderes Wandelement, anderer Name,
  // und die Optionen DIESES Elements werden uebernommen.
  const id2 = stelleAktiv(W2, { zeichnung: { format: "a3" } });
  ok("[#109] ein Kennungswechsel laedt weiterhin das andere Wandelement samt Namen",
    store.aktivId() === id2 && JSON.stringify(Z.wall) === JSON.stringify(W2)
    && $("wandinfo").kinder[0]?.textContent === W2.name && W2.name !== W109.name
    && $("blattwrap").innerHTML === blattHtml(W2, eingIst(), Z.opt).html);
  ok("[#109] und uebernimmt die Optionen des neuen Elements", Z.opt.format === "a3");

  // Leerer Speicher: benannter Leerzustand, KEIN altes Blatt (kein `|| WALL`-Rueckfall).
  store.setzeAktiv(null);
  ok("[#109] ohne aktives Wandelement bleibt der benannte Leerzustand, kein altes Blatt",
    Z.wall === null && $("blattwrap").innerHTML === "" && $("ovDim").textContent === "—"
    && /Kein aktives Wandelement/.test($("wandinfo").textContent));
  ok("[#109] Modul 7 faellt nicht auf den zuletzt geladenen Wandstand zurueck",
    !$("blattwrap").innerHTML.includes(W2.name) && !$("blattwrap").innerHTML.includes(W109.name));
  ok("[#109] der Behandler hat keinen eigenen Rueckfall auf den alten Wandstand",
    !/aktivesWandelement\(\)\s*\|\|\s*WALL/.test(html));

  store.setzeAktivesGeschoss(GESCHOSS);
  store.setzeAktiv(idW);
}

// --- 7c) #97: Mutter des Einlegeblechs und Sechskantschraube Fuss masstaeblich ----------
// Gefahren wird der ECHTE Modul-7-Seitenpfad: eine Wand mit gepflegten Massen aktiv setzen,
// die Seite rendert, und geprueft wird die VORSCHAU-Zeichenkette. Das Blatt liest die drei
// Felder nur (`prestress.zp_mutter_h_mm`/`zp_mutter_sw_mm`/`senkkopf_sw_mm`) und reicht sie an
// sembla-montage.js durch — kein Katalogzugriff ([D-1]), keine eigene Geometrie ([D-4]).
{
  const E1 = MONT.SPANN_EINHEIT.ansicht;      // Einheit der Wandansicht (Modul 1)
  // Exakt die Rundung des Blattes (`_n` in sembla-zeichnung.js). Sie wird den geteilten
  // Bausteinen als `n` mitgegeben: sonst stehen im Test rohe Gleitkommawerte (17 * 0,05 ist
  // 0,8500000000000001) gegen die gerundeten Zahlen des Blattes.
  const rund = v => (Math.round((isFinite(v) ? v : 0) * 1000) / 1000).toString();
  // Dieselbe Wand zweimal: einmal MIT den drei Massen, einmal ohne. Gleicher Name, gleiche
  // Geometrie — nur die Bauteilmasse unterscheiden sich, damit die Bit-Gleichheitsprobe unten
  // ausser den drei Bauteilen nichts anderes findet (das Schriftfeld traegt den Namen).
  const geo = () => [3000, 2600];
  const WZO = buildWall("IW-97", ...geo(), [], null, { top_connection: "blech" });
  const WZM = buildWall("IW-97", ...geo(), [], null,
    { top_connection: "blech", zp_mutter_h_mm: 8, zp_mutter_sw_mm: 17, senkkopf_sw_mm: 17,
      senkkopf_d_mm: 10 });
  const opt = { zeichnung: { format: "a3", masse: true, steintypen: true,
    planinhalt: "Wandabwicklung", wasserzeichen: false } };

  const idM = stelleAktiv(WZM, opt);
  const blattMit = $("blattwrap").innerHTML, mst = Z.masstab, sc7 = 1 / mst;
  // Die Einlegebleche stehen im Blatt als eigene Gruppe; die Mutter ist das Rechteck darin.
  const zspGruppe = t => (/<g class="zsp">([\s\S]*?)<\/g>/.exec(t) || [, ""])[1];
  const rects = t => [...t.matchAll(
    /<rect x="([-\d.]+)" y="([-\d.]+)" width="([-\d.]+)" height="([-\d.]+)"/g)]
    .map(m => ({ x: +m[1], y: +m[2], b: +m[3], h: +m[4] }));
  const zspMut = t => rects(zspGruppe(t));

  ok("[#97] Voraussetzung: das Blatt zeigt Einlegebleche der Zwischenspannpunkte",
    wirksameZwischenpunkte(WZM).length > 0
    && zspMut(blattMit).length === wirksameZwischenpunkte(WZM).length);
  // Akzeptanz 1: 8 mm hoch und 17 mm breit IM BLATTMASSTAB (Papier-mm, auf 3 Dezimalen).
  ok("[#97] die Mutter des Einlegeblechs ist 8 mm hoch und 17 mm breit im Blattmasstab",
    zspMut(blattMit).every(m => Math.abs(m.h * mst - 8) < 1e-2
      && Math.abs(m.b * mst - 17) < 1e-2));
  ok("[#97] gezeichnet wird sie durch den geteilten Baustein (bytegleiche Zeichenkette)",
    (() => { const soll = MONT.zwischenpunktSvg(0, 0,
      { n: rund, e: MONT.SPANN_EINHEIT.blatt, mutter_h_mm: 8, mutter_sw_mm: 17, sc: sc7 });
      // Nur der RECHTECK-Teil: das `stroke-width` des Polylinienzugs traegt ebenfalls
      // „width=" und waere sonst der erste Treffer.
      const rct = soll.slice(soll.indexOf("<rect"));
      const w = /width="([-\d.]+)"/.exec(rct)[1], h = /height="([-\d.]+)"/.exec(rct)[1];
      return blattMit.includes('width="' + w + '" height="' + h + '"'); })());
  // Akzeptanz 2 (seit 2026-10-07): Kopf 17 mm breit (SW) und 7 mm hoch (DIN 933 M10), Schaft
  // 10 mm (Gewinde M10) — alles im Blattmasstab, in der eigenen Kennfarbe der Schraube.
  const schrB = t => [...t.matchAll(new RegExp('<rect x="[-\\d.]+" y="[-\\d.]+" '
    + 'width="([-\\d.]+)" height="([-\\d.]+)" fill="' + MONT.SPANN_FARBE.schraube + '"', "g"))]
    .map(m => ({ b: +m[1], h: +m[2] }));
  ok("[2026-10-07] Schraube im Blatt: Schaft 10 mm, Kopf 17 mm breit (Blattmasstab)",
    (() => { const r = schrB(blattMit);
      return r.length > 0 && r.length % 2 === 0
        && r.filter(q => Math.abs(q.b - +rund(10 * sc7)) < 1e-9).length === r.length / 2
        && r.filter(q => Math.abs(q.b - +rund(17 * sc7)) < 1e-9).length === r.length / 2; })());
  ok("[2026-10-07] die KOPFHOEHE der Schraube ist das Normmass DIN 933 M10 (7 mm)",
    (() => { const sr = MONT.schraubeSvg(0, 0, MONT.SPANN_EINHEIT.blatt, 0,
      { n: rund, sw_mm: 17, d_mm: 10, sc: sc7 });
      const h = [...sr.matchAll(/height="([-\d.]+)"/g)].map(m => +m[1]);
      return Math.abs(h[1] - +rund(7 * sc7)) < 1e-9
        && schrB(blattMit).filter(q => Math.abs(q.b - +rund(17 * sc7)) < 1e-9)
          .every(q => Math.abs(q.h - h[1]) < 1e-9); })());

  // M3: Modul 1 und Modul 7 messen fuer DIESELBE Wand dasselbe Bauteilmass in mm. Verglichen
  // wird — wie bei Plattendicke, Plattenbreite und Kopplungsmutter — das ZURUECKGERECHNETE
  // Mass; die beiden Ausgaben zeichnen in verschiedenen Einheiten und koennen keine
  // bytegleiche Zeichenkette haben (Modul 1: feste Ansichtseinheit, Modul 7: Blattmasstab).
  ok("[#97] Modul 1 und Modul 7 zeigen dasselbe Bauteilmass in mm (Mutter Einlegeblech)",
    (() => {
      const scM1 = (1000 - 2 * 46) / WZM.length_mm;
      const a = MONT.zwischenpunktSvg(0, 0,
        { e: E1, mutter_h_mm: 8, mutter_sw_mm: 17, sc: scM1 });
      const aR = rects(a.slice(a.indexOf("<rect")))[0], b7 = zspMut(blattMit)[0];
      return Math.abs(aR.h / scM1 - 8) < 1e-9 && Math.abs(aR.b / scM1 - 17) < 1e-9
        && Math.abs(b7.h * mst - 8) < 1e-2 && Math.abs(b7.b * mst - 17) < 1e-2; })());
  ok("[#97] und dasselbe fuer die Sechskantschraube Fuss",
    (() => {
      const scM1 = (1000 - 2 * 46) / WZM.length_mm;
      const a = MONT.schraubeSvg(0, 0, E1, 0, { sw_mm: 17, d_mm: 10, sc: scM1 });
      const b1 = [...a.matchAll(/width="([-\d.]+)"/g)].map(m => +m[1]);
      const h1 = [...a.matchAll(/height="([-\d.]+)"/g)].map(m => +m[1]);
      const r7 = schrB(blattMit);
      return Math.abs(b1[0] / scM1 - 10) < 1e-9 && Math.abs(b1[1] / scM1 - 17) < 1e-9
        && Math.abs(h1[1] / scM1 - 7) < 1e-9
        && r7.some(q => Math.abs(q.b * mst - 10) < 1e-2)
        && r7.some(q => Math.abs(q.b * mst - 17) < 1e-2 && Math.abs(q.h * mst - 7) < 1e-2); })());

  // Akzeptanz 3 / M4: dieselbe Wand OHNE die drei Felder — das Blatt faellt zeichenweise auf
  // das Symbolmass zurueck, und ausser den drei Bauteilen ist alles bytegleich.
  // „Dieselbe Wand" heisst seit dem Entscheid 03.11.2026 auch: dieselbe Kennung — jede
  // eingetragene Wand traegt ihren eigenen erzeugten Namen `Wand_<Kuerzel>-<Nr>`, der im
  // Schriftfeld steht. Die Fassung ohne Felder wird deshalb unter DERSELBEN Kennung
  // gespeichert (die Seite folgt dem Abonnement); der Name bleibt dabei der erzeugte.
  store.speichere(WZO.name, WZO, idM, opt);
  const idO = idM;
  ok("[#97] Voraussetzung: die Fassung ohne Felder steht unter demselben erzeugten Namen",
    ERZEUGTER_NAME.test(WZM.name) && store.holeElement(idO).wandelement.name === WZM.name
    && Z.wall.name === WZM.name && Z.wall.prestress.zp_mutter_h_mm === undefined);
  const blattOhne = $("blattwrap").innerHTML;
  ok("[#97] ohne die Felder bleibt das Blatt beim festen Symbolmass",
    (() => { const m = zspMut(blattOhne);
      return m.length === zspMut(blattMit).length && blattOhne !== blattMit
        && m.every(q => Math.abs(q.h - MONT.SPANN_MM.mutter_h * MONT.SPANN_EINHEIT.blatt) < 1e-2
          && Math.abs(q.b - MONT.SPANN_MM.d * MONT.SPANN_EINHEIT.blatt) < 1e-2); })());
  ok("[#97] Masstab, Steine, Bleche, Bemassung und Schriftfeld bleiben bytegleich",
    (() => {
      // Weggenommen werden genau die betroffenen Bauteile: die Einlegeblech-Gruppe und die
      // beiden Rechtecke der Schraube je Fussanschluss. Die Schraubenrechtecke tragen keine
      // Klasse; erkannt werden sie an ihrer BREITE, und die kommt aus dem geteilten Baustein —
      // je Zweig eine andere, deshalb wird getrennt gestrippt. Die Anzahl wird mitgeprueft,
      // damit nicht versehentlich ein fremdes Rechteck derselben Breite verschwindet.
      const SYM = MONT.SPANN_EINHEIT.blatt;
      const breiten = (o) => [...MONT.schraubeSvg(0, 0, SYM, 0, { n: rund, ...o })
        .matchAll(/width="([-\d.]+)"/g)].map(m => m[1]);
      const fuesse = WZM.tension_columns.reduce((a, c) => a + c.segments
        .filter(g => (g.anker_unten || (g.z0_mm === 0 ? "bodenblech" : "spannplatte"))
          === "bodenblech").length, 0);
      const strip = (t, o) => {
        let out = t.replace(/<g class="zsp">[\s\S]*?<\/g>/g, ""), weg = 0;
        for (const b of breiten(o)) {
          const re = new RegExp('<rect x="[-\\d.]+" y="[-\\d.]+" width="'
            + b.replace(/\./g, "\\.") + '" height="[-\\d.]+" fill="'
            + MONT.SPANN_FARBE.schraube + '"\\/>', "g");
          weg += (out.match(re) || []).length;
          out = out.replace(re, "");
        }
        return { out, weg }; };
      const a = strip(blattMit, { sw_mm: 17, d_mm: 10, sc: sc7 }), b = strip(blattOhne, {});
      return fuesse > 0 && a.weg === 2 * fuesse && b.weg === 2 * fuesse
        && a.out === b.out && a.out.length > 0 && Z.masstab === mst; })());
  ok("[#97] das Blatt greift dafuer NICHT auf den Katalog zu ([D-1])",
    !/sembla-katalog/.test(readFileSync(
      new URL("../../docs/shared/sembla-zeichnung.js", import.meta.url), "utf8")));

  store.setzeAktiv(idW);
  void idM; void idO;
}

// --- 7d) Einlegeblech masstaeblich ([A-14], Katalogfassung v5) --------------------------
// Die Balkenbreite des Einlegeblechs ist das reale Blechmass in Wandrichtung
// (`prestress.einlegeblech_b_mm`, abgeleitet aus `breite_mm` der Rolle „Einlegeblech") mal
// Blattmasstab — ohne Untergrenze. Ohne das Feld bleibt es beim Symbolmass. Modul 1 und
// Modul 7 zeigen dasselbe Bauteilmass in mm ([D-4]).
{
  const E1 = MONT.SPANN_EINHEIT.ansicht;
  const WEO = buildWall("IW-EB", 3000, 2600, [], null, { top_connection: "blech" });
  const WEM = buildWall("IW-EB", 3000, 2600, [], null,
    { top_connection: "blech", einlegeblech_b_mm: 30 });
  const opt = { zeichnung: { format: "a3", masse: true, steintypen: true,
    planinhalt: "Wandabwicklung", wasserzeichen: false } };
  const zspGruppe = t => (/<g class="zsp">([\s\S]*?)<\/g>/.exec(t) || [, ""])[1];
  const balken = t => [...zspGruppe(t).matchAll(/points="([^"]+)"/g)].map(m => {
    const p = m[1].split(" ").map(q => q.split(",").map(Number));
    return p[2][0] - p[1][0]; });

  const idM = stelleAktiv(WEM, opt);
  const blattMit = $("blattwrap").innerHTML, mst = Z.masstab;
  ok("Einlegeblech: Voraussetzung — das Blatt zeigt die Einlegebleche",
    wirksameZwischenpunkte(WEM).length > 0
    && balken(blattMit).length === wirksameZwischenpunkte(WEM).length);
  ok("Einlegeblech: im Blatt ist der Balken 30 mm breit im Blattmasstab (kein Symbolmass)",
    balken(blattMit).every(b => Math.abs(b * mst - 30) < 1e-2));
  ok("Einlegeblech: Modul 1 zeigt dasselbe Bauteilmass in mm ([D-4])",
    (() => {
      const scM1 = (1000 - 2 * 46) / WEM.length_mm;
      const a = MONT.zwischenpunktSvg(0, 0, { e: E1, breite_mm: 30, sc: scM1 });
      const p = a.match(/points="([^"]+)"/)[1].split(" ").map(q => q.split(",").map(Number));
      return Math.abs((p[2][0] - p[1][0]) / scM1 - 30) < 1e-9
        && Math.abs(balken(blattMit)[0] * mst - 30) < 1e-2; })());
  // Dieselbe Wand ohne das Feld — unter DERSELBEN Kennung, damit der erzeugte Wandname
  // im Schriftfeld gleich bleibt (Entscheid 03.11.2026, s. o. bei #97).
  store.speichere(WEO.name, WEO, idM, opt);
  const idO = idM;
  ok("Einlegeblech: Voraussetzung — die Fassung ohne Feld steht unter demselben erzeugten Namen",
    ERZEUGTER_NAME.test(WEM.name) && store.holeElement(idO).wandelement.name === WEM.name
    && Z.wall.name === WEM.name && Z.wall.prestress.einlegeblech_b_mm === undefined);
  const blattOhne = $("blattwrap").innerHTML;
  ok("Einlegeblech: ohne Katalogmass bleibt der Balken beim Symbolmass `SPANN_MM.blech_b`",
    balken(blattOhne).length === balken(blattMit).length
    && balken(blattOhne).every(b =>
      Math.abs(b - MONT.SPANN_MM.blech_b * MONT.SPANN_EINHEIT.blatt) < 1e-2));
  ok("Einlegeblech: ausser der Einlegeblech-Gruppe bleibt das Blatt bytegleich",
    blattMit.replace(/<g class="zsp">[\s\S]*?<\/g>/g, "")
      === blattOhne.replace(/<g class="zsp">[\s\S]*?<\/g>/g, "") && blattMit !== blattOhne);
  store.setzeAktiv(idW);
  void idM; void idO;
}

// --- 8) Modul-Oberflaeche: keine dezentrale Dateifunktion ---------------
ok("kein Datei-Download / kein Datei-Upload im Modul",
  !/downloadZip|createObjectURL|type="file"|FileReader/.test(html));
ok("kein jsPDF/CDN im Modul", !/jspdf|html2canvas|cdnjs|unpkg/i.test(html));
// #61: kein zweiter Renderer und keine eigenen Papiermasse in der Oberflaeche
ok("Modul hat keine unabhaengigen Papiermasse und kein eigenes Seitenverhaeltnis",
  !/\b(420|297|277|281|210|194)\b/.test(html) && !/aspect-ratio/.test(html));
ok("Blatt kommt ausschliesslich aus blattHtml(); Geometrie aus blattInnen()",
  (html.match(/blattHtml\(WALL/g) || []).length === 1 && /blattInnen\(/.test(html));
ok("Modul verweist fuer Dateien auf den zentralen Export", /zentralen Export/.test(html));

// --- 9) Der gezeichnete Stand ist der AKTUELLE (#120) --------------------
// Bis hierher lief die Seite OHNE zugeordneten Bauteilkatalog — der gespeicherte Stand
// galt also unveraendert, und genau das haben die Abschnitte 1–8 geprueft.
{
  ok("[#120] ohne Katalog zeichnet Modul 7 den GESPEICHERTEN Stand",
    JSON.stringify(Z.wall) === JSON.stringify(W));
  ok("[#120] und nennt den Grund sichtbar auf der Seite ([L-12])",
    /Bauteilkatalog/.test($("standmsg").textContent)
    && $("standmsg").textContent === WA.STAND_GRUND.kein_katalog);

  // Jetzt einen echten Katalog zuordnen und eine Wand mit VERALTETER Zerlegung aktiv
  // setzen: der Altstand-Fallback (1100 mm) steht im Speicher, die Produktauswahl fuehrt
  // die Kataloglaengen.
  const katalogText = readFileSync(
    new URL("../../docs/vorlagen/SEMBLA_Standardkatalog.json", import.meta.url), "utf8");
  store.setzeKatalog(KAT7.parseKatalog(katalogText));
  const kat = store.holeKatalog();
  const rollen = WA.produktrollenPatch(kat);
  const altstand = buildWall("IW-alt", 3000, 2600, [], null, null);   // ohne rod_lengths_mm
  const idAlt = stelleAktiv(altstand, rollen.patch);
  const rohVorher = localStorage.getItem("sembla:elemente");

  ok("[#120] Pruefaufbau: im Speicher steht der 1100-mm-Altstand",
    store.holeElement(idAlt).wandelement.rod_mm === 1100);
  ok("[#120] gezeichnet wird der neu gerechnete Stand mit den Kataloglaengen ([Z-1])",
    Z.wall.rod_mm === 1000
    && JSON.stringify(Z.wall.prestress.rod_lengths_mm) === "[1000,920]");
  ok("[#120] das Blatt traegt genau diesen Stand ([D-6])",
    $("blattwrap").innerHTML === blattHtml(Z.wall, eingIst(idAlt), Z.opt).html
    && $("blattwrap").innerHTML !== blattHtml(store.holeElement(idAlt).wandelement,
                                              eingIst(idAlt), Z.opt).html);
  ok("[#120] die Meldezeile ist dann leer — es gibt nichts zu benennen",
    $("standmsg").textContent === "");
  ok("[#120] geschrieben wird dabei NICHTS ([P-1]/[D-1])",
    localStorage.getItem("sembla:elemente") === rohVorher
    && JSON.stringify(store.holeElement(idAlt).wandelement) === JSON.stringify(altstand));

  // Derselbe Ladepfad, zweiter Fall: eine Speicheraenderung ueber das Abonnement.
  const neuAlt = buildWall("IW-alt", 3000, 2400, [], null, null);
  store.speichere("IW-alt", neuAlt, idAlt);
  ok("[#120] auch die Speicheraenderung laeuft durch dieselbe Neurechnung",
    Z.wall.height_mm === 2400 && Z.wall.rod_mm === 1000
    && JSON.stringify(Z.wall.prestress.rod_lengths_mm) === "[1000,920]"
    && store.holeElement(idAlt).wandelement.rod_mm === 1100);

  // Ein nicht auffindbares Produkt: gespeicherter Stand, benannter Grund, nichts geraten.
  store.setzeProduktrolle("rod_std", ["gibt-es-nicht"], idAlt);
  store.setzeAktiv(idAlt);
  ok("[#120] ein fehlendes Produkt haelt die Neurechnung an und wird benannt",
    Z.wall.rod_mm === 1100
    && $("standmsg").textContent === WA.STAND_GRUND.produkt_fehlt);

  // Kein Bedienelement und kein Schreibweg fuer das Auslegen in diesem Modul: die
  // Neurechnung haengt an keinem Knopf und an keinem Ereignis, sondern allein am Ladepfad.
  ok("[#120] Modul 7 hat kein Bedienelement zum Auslegen",
    !/<button[^>]*>[^<]*[Aa]usleg/.test(html) && !/id="[^"]*ausleg/i.test(html)
    && !/addEventListener\([^)]*aktuellerStand/.test(script));
  ok("[#120] die Neurechnung laeuft ausschliesslich im EINEN Ladepfad",
    (script.match(/aktuellerStand\(/g) || []).length === 2      // Definition + Aufruf
    && /applyWand\(aktuellerStand\(we\)\)/.test(script));
  ok("[#120] gerechnet wird nur ueber den gemeinsamen Baustein, nicht im Modul",
    !/buildWall\(|autoAuslegung\(|nachweisPruefen\(|semblaBom\(/.test(script)
    && /erg = wandelementAktualisiert\(we, EING, kat, ENG\);/.test(script));
  ok("[#120] und das Modul schreibt dabei keinen Wandstand zurueck ([D-1])",
    !/store\.speichere|speichereAktiv/.test(script));

  store.setzeAktiv(idW);
}

// ---- #144/#145: Namen, Beschreibungen, Zustaende und benannter Fehlzustand (Modul 7) ------
//
// Gefahren wird der REALE Nutzerpfad dieser Seite: der echte Speicherstand (Projekt ->
// Geschoss -> Wand mit Kopfdaten am Projekt), die echten Bedienelemente und das
// TATSAECHLICH erzeugte DOM. Benannt wird ausschliesslich ueber den gemeinsamen Baustein
// `sembla-ax.js`; die Kopfdaten laufen unveraendert ueber `store.setzeKopfdaten` ([L-11]).
{
  store.setzeAktiv(idW);
  globalThis.window.__zInit();

  /** Name, Beschreibung(en) und Zustand EINES festen Bedienelements. */
  const ax = (id) => {
    const el = document.getElementById(id);
    const ids = String(el.getAttribute("aria-describedby") || "").split(/\s+/).filter(Boolean);
    return { el, name: el.getAttribute("aria-label"), beschreibungIds: ids,
      beschreibungId: ids[0] || null,
      beschreibung: ids.map(i => String(document.getElementById(i).textContent || "")).join(" ").trim(),
      tip: el.getAttribute("data-ax-tip"), invalid: el.getAttribute("aria-invalid") };
  };

  // (a) Akzeptanztest 1: jedes feste Bedienelement hat Name UND eigene Beschreibung.
  const tabelle = (html.match(/const AX_TEXTE = \{[\s\S]*?\n\};/) || [""])[0];
  const axIds = [...tabelle.matchAll(/\n  '([\w-]+)':/g)].map(m => m[1]);
  const PFLICHT = ["zoom", "planinhalt", "masse", "steintypen", "wm",
    "kd-planverfasser", "kd-phase", "kd-plannr", "kd-index", "kd-gez", "print"];
  const HAEKCHEN = ["masse", "steintypen", "wm"];
  ok("[#144] die Namenstabelle deckt alle festen Bedienelemente von Modul 7 ab",
    PFLICHT.every(i => axIds.includes(i)) && axIds.length === PFLICHT.length);
  ok("[#144] jedes feste Bedienelement traegt Name und eigene Beschreibung — das Haekchen "
    + "seinen Namen aus der sichtbaren Beschriftung",
    axIds.length > 0 && axIds.every(i => { const a = ax(i);
      const name = HAEKCHEN.includes(i) ? a.name === null : (!!a.name && a.name.length <= 45);
      return name && a.beschreibung.length > 15 && a.tip === a.beschreibungId; }));
  ok("[#145] die Haekchen tragen keinen zweiten Namen, ihr Label loest denselben Tooltip aus",
    HAEKCHEN.every(i => ax(i).name === null && !!ax(i).tip
      && document.getElementById("lbl-" + i).getAttribute("data-ax-tip") === ax(i).tip));
  ok("[#144] kein Bedienelement haengt noch an einem blossen `title`", !/\stitle=/.test(html));

  // (b) Muss 4: Regel- und Issue-Nummern stehen in keinem Bedienhinweis mehr — weder in der
  //     Namenstabelle noch in den sichtbaren Texten des Bedienfeldes.
  // Nur die SICHTBAREN Texte des Bedienfeldes — Quellkommentare duerfen ihre Regelbezuege
  // behalten, sie stehen niemandem im Weg.
  const bedienfeld = html.slice(html.indexOf('<div class="panel controls">'),
    html.indexOf('<div class="panel stage">')).replace(/<!--[\s\S]*?-->/g, "");
  ok("[#144] in den Bedienhinweisen stehen keine Regel- oder Issue-Nummern mehr",
    !/\[[A-Z]-\d+\]|#\d\d/.test(tabelle) && !/\[[A-Z]-\d+\]/.test(bedienfeld)
    && axIds.every(i => !/\[[A-Z]-\d+\]|#\d\d/.test(ax(i).beschreibung))
    && !/\[[A-Z]-\d+\]/.test($("kd-status").textContent));

  // (c) Akzeptanztest 2: Planverfasser und Phase sagen ausdruecklich, dass sie gespeichert
  //     werden, aber auf KEINEM Blatt erscheinen ([D-8], Option A); die drei anderen nennen
  //     das Schriftfeld.
  ok("[#145] die Beschreibung von Planverfasser und Phase nennt Speicherung UND dass die "
    + "Angabe auf keinem Blatt erscheint",
    ["kd-planverfasser", "kd-phase"].every(i => {
      const b = ax(i).beschreibung;
      return /gespeichert/i.test(b) && /keinem Blatt/i.test(b); }));
  ok("[#145] die Beschreibung von Plan-Nr., Index und Gez. nennt das Schriftfeld",
    ["kd-plannr", "kd-index", "kd-gez"].every(i => /Schriftfeld/i.test(ax(i).beschreibung))
    && !["kd-plannr", "kd-index", "kd-gez"].some(i => /keinem Blatt/i.test(ax(i).beschreibung)));

  // (d) Muss 4: Ansichtswahl und Darstellungsoptionen melden ihren Zustand semantisch — die
  //     Ansichtswahl zusaetzlich ueber die sichtbare Blattgroessenzeile der Uebersicht
  //     (eine Blattwahl gibt es seit [D-2] 07.12.2026 nicht mehr: das Blatt folgt der Wand).
  ok("[#145] die Ansichtswahl traegt einen eigenen Namen und meldet ihren Zustand ueber die "
    + "sichtbare Blattgroesse",
    /^Ansicht/.test(ax("zoom").name || "")
    && ax("zoom").beschreibungIds.length === 2 && ax("zoom").beschreibungIds[1] === "ovSheet"
    && /^(A\d|Sonderformat)/.test($("ovSheet").textContent));
  ok("[#145] die Darstellungsoptionen sind echte Haekchen und melden ihren Zustand selbst",
    HAEKCHEN.every(i => new RegExp('<input type="checkbox" id="' + i + '"').test(html)));
  ok("[#145] die fuenf Plankopffelder melden den Pflegezustand ueber die sichtbare Statuszeile",
    ["kd-planverfasser", "kd-phase", "kd-plannr", "kd-index", "kd-gez"]
      .every(i => ax(i).beschreibungIds.length === 2 && ax(i).beschreibungIds[1] === "kd-status"));

  // (e) Akzeptanztest 3 / Muss 3: ein benannt abgewiesener Speicherversuch macht GENAU das
  //     bediente Feld ungueltig, verweist auf den sichtbaren Grund und schreibt nichts.
  //
  //     Gefahren wird das Tor, das die Oberflaeche real offen laesst: der Wurf aus
  //     `store.setzeKopfdaten`. Der Schreibweg kann scheitern, NACHDEM die Seite gezeichnet
  //     wurde — etwa wenn sich das aktive Projekt zwischen Rendern und Speichern aendert.
  //     (Der Fall „gar kein Schreibweg" fuehrt seit #144/#145 zu einem schreibgeschuetzten
  //     Feld, loest also gar keine Aenderung mehr aus — er ist oben im #68-Block geprueft.)
  {
    const echterStore7 = globalThis.window.SEMBLA.store;
    const kopfVorAx = JSON.stringify(kopfIst());
    const prjVorAx = localStorage.getItem("sembla:projekte");
    const elVorAx = localStorage.getItem("sembla:elemente");
    globalThis.window.SEMBLA.store = { ...echterStore7,
      setzeKopfdaten() { throw new Error("Kein aktives Projekt — Kopfdaten gehören zum Projekt."); } };
    globalThis.window.__zInit();
    ok("[#145] Pruefaufbau: die Wand ist pflegbar, das Feld also nicht schreibgeschuetzt",
      $("kd-plannr").readOnly === false && !$("kd-plannr").getAttribute("aria-disabled"));
    $("kd-plannr").value = "Z-9"; $("kd-plannr").dispatch("change");
    ok("[#145] der abgewiesene Speicherversuch macht genau dieses Feld ungueltig und verweist "
      + "auf den sichtbaren Grund",
      ax("kd-plannr").invalid === "true"
      && ax("kd-plannr").beschreibungIds.includes("kd-msg")
      && $("kd-msg").textContent.length > 15
      && ["kd-planverfasser", "kd-phase", "kd-index", "kd-gez"]
        .every(i => ax(i).invalid === null));
    ok("[#145] und es wird dabei nichts gespeichert ([L-10]/[P-9])",
      JSON.stringify(kopfIst()) === kopfVorAx
      && localStorage.getItem("sembla:projekte") === prjVorAx
      && localStorage.getItem("sembla:elemente") === elVorAx
      && $("kd-plannr").value !== "Z-9");
    globalThis.window.SEMBLA.store = echterStore7;
    globalThis.window.__zInit();
  }

  // Ein wieder gueltiger Pflegezustand nimmt Kennzeichnung und Fehlerverweis zurueck — die
  // dauerhafte Zustandsbeschreibung bleibt dabei stehen.
  ok("[#145] ein wieder pflegbares Feld nimmt Kennzeichnung und Fehlerverweis zurueck",
    ax("kd-plannr").invalid === null
    && !ax("kd-plannr").beschreibungIds.includes("kd-msg")
    && ax("kd-plannr").beschreibungIds[1] === "kd-status");
  $("kd-gez").value = "TB"; $("kd-gez").dispatch("change");
  ok("[#145] ein angenommener Speicherversuch kennzeichnet nichts und schreibt ueber den "
    + "EINEN Weg",
    kopfIst().gez === "TB" && ax("kd-gez").invalid === null);

  // (f) must-not: der Baustein wird benutzt, nicht nachgebaut — und legt kein Feld an.
  ok("[#145] (must-not) Modul 7 baut den Baustein nicht nach — es benutzt ihn",
    /import \* as AX from '\.\/shared\/sembla-ax\.js'/.test(html) && /AX=S\.AX;/.test(html)
    && !/function (benennung|modalDialog|tooltips|ungueltig)\(/.test(html));
  ok("[#145] (must-not) die Zugaenglichkeit hat kein gespeichertes Feld angelegt",
    store.SCHEMA_VERSION === 8 && store.PROJEKT_VERSION === 2
    && !/aria|ax-b-|ax-tip/i.test(localStorage.getItem("sembla:elemente") || "")
    && !/aria|ax-b-|ax-tip/i.test(localStorage.getItem("sembla:projekte") || ""));

  // (g) Akzeptanztest 4: die erzeugte Zeichnung ist zeichenkettengleich zum Stand OHNE
  //     Benennung — das Blatt kommt unveraendert aus dem gemeinsamen Baustein ([D-6]).
  const mitAx = $("blattwrap").innerHTML;
  globalThis.window.SEMBLA.AX = undefined;
  globalThis.window.__zInit();
  const ohneAx = $("blattwrap").innerHTML;
  globalThis.window.SEMBLA.AX = AX;
  globalThis.window.__zInit();
  ok("[#144] die erzeugte Zeichnung ist zeichenkettengleich zum Stand ohne Benennung",
    // Die Katalog-Standardlaengen ([D-4]) reisen als Laufzeitangabe mit — genau wie im Modul.
    mitAx === ohneAx && mitAx === blattHtml(Z.wall, eingIst(), store.holeKatalog()
      ? { ...Z.opt, stangen_laengen_mm: KAT7.stangenKatalogLaengen(store.holeKatalog()) } : Z.opt).html
    // Das Blatt traegt keine Spur des Bausteins — die eigenen `aria-label` der Zeichnung
    // (aus sembla-zeichnung.js) bleiben davon unberuehrt.
    && !/ax-b-|data-ax-tip|aria-describedby|aria-invalid/.test(mitAx));
}


// [Z-9] Feste Stangenfolge: die Uebersicht benennt Straenge, an denen sie nicht passt (RWA-Fall
// 2,2 m), und meldet die feste Folge, wo sie gilt. Nur Anzeige — gerechnet im Rechenkern.
// Uebergeben wird das gerechnete Wandelement direkt (`applyWand`), weil der Lesepfad der Seite
// mit dem Testkatalog ohne Spannstueck neu rechnen wuerde.
{
  const PSZ9 = { rod_lengths_mm: [1050, 820], rod_rest_mm: 100, rod_overhang_mm: 10 };
  Z.applyWand(buildWall("IW-Z9-22", 3000, 2200, [], null, PSZ9));
  const t22 = $("ovStangen").textContent;
  ok("[Z-9] Modul 7: 2,2-m-Wand benennt den Rueckfall je Spannachse mit Grund",
    /feste Folge passt nicht in Spannachse k\d/.test(t22) && /Zuschnitt unter 200 mm/.test(t22)
    && /von Hand prüfen/.test(t22));
  Z.applyWand(buildWall("IW-Z9-30", 3000, 3000, [], null, PSZ9));
  ok("[Z-9] Modul 7: 3,0-m-Wand zeigt die feste Folge",
    /^feste Folge \(/.test($("ovStangen").textContent));
  Z.applyWand(buildWall("IW-Z9-0", 3000, 3000, []));
  ok("[Z-9] Modul 7: ohne Spannstueck keine Aussage zur festen Folge", $("ovStangen").textContent === "–");
}

// --- Druck: Wandname als PDF-Dateiname (Wunsch 23.11.2026) -----------------------
// Browser schlagen `document.title` als Dateinamen vor. Waehrend des Drucks steht dort
// „<Projekt> – <Wand>“, danach wieder der Seitentitel; das Blatt bleibt unveraendert.
{
  const T = Z.druckTitel;
  ok("[PDF-Name] Wand EG-38 mit Projekt: Titel nennt Projekt und Wand",
    T("Wand_EG-38", "Rettungswache", TITEL_SEITE) === "Rettungswache – Wand_EG-38");
  ok("[PDF-Name] ohne Projekt nur der Wandname", T("Wand_EG-38", null, TITEL_SEITE) === "Wand_EG-38"
    && T("Wand_EG-38", "  ", TITEL_SEITE) === "Wand_EG-38");
  ok("[PDF-Name] unzulaessige Zeichen / \\ : * ? \" < > | und Steuerzeichen werden ersetzt",
    T('EG/38\\a:b*c?d"e<f>g|h\u0007i\nj', 'Haus A/B', TITEL_SEITE)
      === "Haus A_B – EG_38_a_b_c_d_e_f_g_h_i_j");
  ok("[PDF-Name] Raender getrimmt (Leerraum, Punkte), Leerraum gefaltet",
    T("  Wand   EG-38 . ", " Projekt  X ", TITEL_SEITE) === "Projekt X – Wand EG-38");
  ok("[PDF-Name] ohne brauchbaren Wandnamen gilt der alte Titel",
    T("", "P", TITEL_SEITE) === TITEL_SEITE && T(null, "P", TITEL_SEITE) === TITEL_SEITE
    && T(" / : ", "P", TITEL_SEITE) === TITEL_SEITE);

  // Echter Pfad: Projektwand (Projekt „Rettungswache“), Klick auf „Blatt drucken“.
  store.setzeAktiv(idW);
  const blattVor = $("blattwrap").innerHTML;
  const eingVor = JSON.stringify(store.holeEingaben(idW));
  document.title = TITEL_SEITE; globalThis.__printed = false; globalThis.__printTitel = null;
  $("print").dispatch("click");
  ok("[PDF-Name] beim Druck steht „Projekt – Wandname“ im Titel",
    globalThis.__printed === true && globalThis.__printTitel === "Rettungswache – " + W.name
    && /G1-01$/.test(globalThis.__printTitel));
  ok("[PDF-Name] Titel bleibt bis afterprint gesetzt", document.title === "Rettungswache – " + W.name);
  fireFenster("afterprint");
  ok("[PDF-Name] nach afterprint ist der Seitentitel wiederhergestellt", document.title === TITEL_SEITE);
  ok("[PDF-Name] Blatt und Eingaben bleiben unveraendert",
    $("blattwrap").innerHTML === blattVor && JSON.stringify(store.holeEingaben(idW)) === eingVor);

  // Sicherheitsnetz: kommt `afterprint` nicht, stellt ein Zeitgeber den Titel zurueck.
  const echtesST = globalThis.setTimeout;
  let geplant = null, geplantMs = null;
  globalThis.setTimeout = (f, ms) => { geplant = f; geplantMs = ms; return 1; };
  try {
    $("print").dispatch("click");
    ok("[PDF-Name] ohne afterprint: Rueckfall-Zeitgeber ist geplant",
      typeof geplant === "function" && geplantMs === Z.DRUCKTITEL_RUECKFALL_MS
      && document.title === "Rettungswache – " + W.name);
    // Zweiter Druck vor der Ruecknahme: der ECHTE Titel bleibt gemerkt, nicht der Drucktitel.
    $("print").dispatch("click");
    geplant();
    ok("[PDF-Name] Zeitgeber stellt den urspruenglichen Titel wieder her (auch nach Doppeldruck)",
      document.title === TITEL_SEITE);
    fireFenster("afterprint");
    ok("[PDF-Name] spaetes afterprint aendert nichts mehr", document.title === TITEL_SEITE);
  } finally { globalThis.setTimeout = echtesST; }

  // Wand ohne Projektzuordnung: nur der Wandname (kein Projekt erfunden).
  // Bezeichnung ist der Name des Wandelements — derselbe, den die Seite als aktive Wand nennt.
  const idFrei = store.speichere("EG-38", buildWall("EG-38", 1500, 1000, []));
  store.setzeAktiv(idFrei);
  globalThis.__printTitel = null;
  $("print").dispatch("click");
  ok("[PDF-Name] Wand „EG-38“ ohne Projekt: Titel enthaelt EG-38 und kein Projekt",
    globalThis.__printTitel === "EG-38" && $("wandinfo").textContent.endsWith("EG-38"));
  fireFenster("afterprint");
  ok("[PDF-Name] auch hier danach der Seitentitel", document.title === TITEL_SEITE);
  store.setzeAktiv(idW);
}

// Entscheid 03.11.2026: jede ueber den echten Pfad eingetragene Testwand traegt im Speicher
// (Eintrag UND Wandelement) genau den erzeugten Namen der Mappe — und sonst unveraendert
// das gerechnete Wandelement (Grundlage der Byte-Vergleiche oben).
ok("Wandnamen: eingetragene Testwaende heissen Wand_<Kuerzel>-<Nr>, sonst bytegleich", namenStimmig);

let fail = 0;
for (const [n, c] of checks) { console.log((c ? "  ok  " : "FAIL  ") + n); if (!c) fail++; }
console.log(`\n${checks.length - fail}/${checks.length} ok`);
process.exit(fail ? 1 : 0);
