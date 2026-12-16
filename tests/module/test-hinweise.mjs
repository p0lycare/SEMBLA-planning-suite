// T93 (Felix Bauroth 16.12.2026): bearbeitbare Hinweise-Kaesten im Planlayout.
//
// Geprueft wird:
//   * Vorlage als Markdown: ohne eigenen Text sehen beide Blaetter (Wandmontageplan, Positionsplan)
//     unveraendert aus — fett „Nicht für Einmaß verwenden!“, enger Absatz, Zeilenumbruch beim Support;
//   * Markdown: jede Zeile ein Absatz, **fett** auch mitten in der Zeile, Leerzeile = Abstand;
//   * eigener Text am PROJEKT (`mappe.projekt.hinweise`) wirkt auf alle Waende und den Positionsplan
//     der Planmappe; null = Vorlage, "" = leerer Kasten (Ueberschrift bleibt);
//   * Vorspannungszeile wandabhaengig, abschaltbar; zu langer Text → abgeschnitten + Warnung;
//   * Projektarchiv (projekt.json) nimmt die Hinweise mit; Speicher-API; Bedienbaustein.
//
// Aufruf:  node tests/module/test-hinweise.mjs

class MemStorage {
  constructor() { this.m = new Map(); }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) { this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
  key(i) { return [...this.m.keys()][i] ?? null; }
  get length() { return this.m.size; }
}
globalThis.localStorage = new MemStorage();

const MAPPE = await import("../../docs/shared/sembla-projektmappe.js");
const PDF = await import("../../docs/shared/sembla-zeichnungspdf.js");
const PL = await import("../../docs/shared/sembla-planlayout.js");
const ARCHIV = await import("../../docs/shared/sembla-archiv.js");
const store = await import("../../docs/shared/storage.js");
const UI = await import("../../docs/shared/sembla-hinweise-ui.js");
const { testprojekt } = await import("./planlayout-testprojekt.mjs");
const { textBreite } = await import("../../docs/shared/sembla-pdfvektor.js");
const { PLANSTIL, pt } = await import("../../docs/shared/sembla-planstil.js");

const checks = []; const ok = (n, c) => checks.push([n, !!c]);
const ent = (s) => s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"');
/** Texte mit Lage und Fett-Kennung. */
const texte = (s) => [...s.matchAll(/<text x="([^"]+)" y="([^"]+)"([^>]*)>([^<]*)<\/text>/g)]
  .map((m) => ({ x: +m[1], y: +m[2], fett: /font-weight="700"/.test(m[3]), t: ent(m[4]) }));

const T = testprojekt();
const seiten = (mappe) => PDF.blaetterFuerGeschoss({ ...T, mappe, planlayout: "neu", datum: "01.01.2026" }).seiten;

// --- 1) Vorlage = bisheriges Blatt ----------------------------------------------------
// Die frueheren festen Listen, als Referenz nachgebaut (Stand vor T93).
const ALT_POS = [
  { t: "Nicht maßstabsgerechter Positionsplan der Wände.", eng: true },
  { t: "Nicht für Einmaß verwenden!", fett: true },
  { t: "Technischer Support:\nsupport@polycare.de" },
];
const vorlage = seiten(T.mappe);
const pp = texte(vorlage[0].inhalt);
const iTitel = pp.findIndex((z) => z.t === "Hinweise");
const ppH = pp.slice(iTitel, iTitel + 5);
ok("Positionsplan (Vorlage): dieselben Zeilen in derselben Reihenfolge",
  JSON.stringify(ppH.map((z) => z.t)) === JSON.stringify(["Hinweise", ALT_POS[0].t, ALT_POS[1].t,
    "Technischer Support:", "support@polycare.de"]));
ok("Positionsplan (Vorlage): nur „Nicht für Einmaß verwenden!“ fett (und die Ueberschrift)",
  JSON.stringify(ppH.map((z) => z.fett)) === JSON.stringify([true, false, true, false, false]));
const zl = ppH[2].y - ppH[1].y;            // enger Absatz: genau eine Zeile weiter
ok("Positionsplan (Vorlage): enger Absatz, Leerzeile = 0,75 Zeilen Abstand, Support zweizeilig",
  zl > 0 && Math.abs((ppH[3].y - ppH[2].y) - 1.75 * zl) < 0.005 && Math.abs((ppH[4].y - ppH[3].y) - zl) < 0.005);

const ws = texte(vorlage[1].inhalt);
const iW = ws.findIndex((z) => z.t === "Hinweise");
const wsH = ws.slice(iW + 1).filter((z) => z.x === ws[iW].x);
ok("Wandmontageplan (Vorlage): vier Saetze + Vorspannungszeile",
  wsH[0].t.startsWith("Wandmontage darf nur") && wsH.some((z) => /^Nenn-Vorspannung \d/.test(z.t)));
ok("Wandmontageplan (Vorlage): hinweiseWand (Altleser) liefert die alten Absaetze",
  PL.hinweiseWand({ prestress: { force_kN: 12 } }).length === 5
  && PL.hinweiseWand({ prestress: { force_kN: 12 } })[4] === "Nenn-Vorspannung 12 kN.");

// gespeicherter Text wortgleich mit der Vorlage ⇒ bitgleiches Blatt
const mVorlageExplizit = MAPPE.setzeHinweise(T.mappe, PL.HINWEISE_VORLAGE);
ok("explizit gespeicherte Vorlage zeichnet bitgleich",
  seiten(mVorlageExplizit).every((s, i) => s.inhalt === vorlage[i].inhalt));

// --- 2) Markdown --------------------------------------------------------------------
const z = PL.hinweiseZeilen("A **fett** und normal\n\n**ganz**\nohne ** Paar");
ok("Markdown: Teil-Fett in einer Zeile",
  JSON.stringify(z[0].teile) === JSON.stringify([{ t: "A ", fett: false }, { t: "fett", fett: true },
    { t: " und normal", fett: false }]));
ok("Markdown: Leerzeile = leer", z[1].leer === true);
ok("Markdown: ganze Zeile fett", z[2].teile.length === 1 && z[2].teile[0].fett);
ok("Markdown: ungepaartes ** bleibt als Text", z[3].teile.length === 1 && z[3].teile[0].t === "ohne ** Paar");

// --- 3) eigener Text am Projekt wirkt auf alle Blaetter ------------------------------
const eigen = MAPPE.setzeHinweise(T.mappe, {
  wand: "Erster Hinweis.\nZweiter **wichtig** Hinweis.",
  positionsplan: "Nur **dieser** Text.",
});
const sEigen = seiten(eigen);
const ppE = texte(sEigen[0].inhalt);
ok("Positionsplan: eigener Text, Vorlage weg",
  !ppE.some((x) => x.t.includes("Einmaß")) && ppE.some((x) => x.t === "Nur")
  && ppE.some((x) => x.t === "dieser" && x.fett) && ppE.some((x) => x.t === "Text."));
const nur = ppE.find((x) => x.t === "Nur"), dies = ppE.find((x) => x.t === "dieser");
ok("Teil-Fett: Folgelauf hinter dem ersten samt Leerzeichen (gleiche Grundlinie, kein Rand-Leerzeichen)",
  dies.y === nur.y && Math.abs(dies.x - nur.x - textBreite("Nur ", pt(PLANSTIL.schrift.grund), false)) < 1e-3
  && !ppE.some((x) => /^\s|\s$/.test(x.t)));
ok("alle Wandmontageplaene tragen den eigenen Text + Vorspannung",
  sEigen.slice(1).every((s) => { const t = texte(s.inhalt).map((x) => x.t);
    return t.includes("Erster Hinweis.") && t.includes("wichtig") && t.some((x) => /^Nenn-Vorspannung/.test(x))
      && !t.some((x) => x.startsWith("Wandmontage darf")); }));
ok("eigener Text laesst sich ins Vektor-PDF uebersetzen",
  sEigen.every((s) => { try { PDF.blattPdfInhalt(s); return true; } catch { return false; } }));

// null = zurueck zur Vorlage, Feld verschwindet
const zurueck = MAPPE.setzeHinweise(eigen, { wand: null, positionsplan: null });
ok("Zuruecksetzen (null): Feld weg, Blaetter wie Vorlage",
  !("hinweise" in zurueck.projekt) && seiten(zurueck).every((s, i) => s.inhalt === vorlage[i].inhalt));

// leerer Text = leerer Kasten, Ueberschrift bleibt; Vorspannung abschaltbar
const leer = MAPPE.setzeHinweise(T.mappe, { wand: "", positionsplan: "", vorspannung: false });
const sLeer = seiten(leer);
const ppL = texte(sLeer[0].inhalt), iL = ppL.findIndex((x) => x.t === "Hinweise");
ok("leerer Positionsplan-Text: Ueberschrift bleibt, keine Hinweiszeile",
  iL >= 0 && !ppL.some((x) => x.t.includes("Einmaß") || x.t.includes("support@")));
const wl = texte(sLeer[1].inhalt);
ok("leerer Wandtext + Vorspannung aus: Kasten leer",
  wl.some((x) => x.t === "Hinweise") && !wl.some((x) => /^Nenn-Vorspannung|^Wandmontage darf/.test(x.t)));
const nurVs = MAPPE.setzeHinweise(T.mappe, { wand: "" });
ok("leerer Wandtext, Vorspannung an: nur die Vorspannungszeile",
  texte(seiten(nurVs)[1].inhalt).some((x) => /^Nenn-Vorspannung/.test(x.t))
  && !texte(seiten(nurVs)[1].inhalt).some((x) => x.t.startsWith("Wandmontage darf")));
const ohneVs = MAPPE.setzeHinweise(T.mappe, { vorspannung: false });
ok("Vorlage ohne Vorspannung: Saetze da, Vorspannungszeile weg",
  texte(seiten(ohneVs)[1].inhalt).some((x) => x.t.startsWith("Wandmontage darf"))
  && !texte(seiten(ohneVs)[1].inhalt).some((x) => /^Nenn-Vorspannung/.test(x.t)));
ok("hinweiseText: Vorspannung haengt mit Leerzeile an",
  PL.hinweiseText("wand", { wand: "X\n\n" }, { prestress: { force_kN: 7.5 } }) === "X\n\nNenn-Vorspannung 7,5 kN.");

// --- 4) zu viel Text: abgeschnitten + Warnung -------------------------------------
const lang = Array.from({ length: 30 }, (_, i) => `Zeile ${i + 1}`).join("\n");
const mLang = MAPPE.setzeHinweise(T.mappe, { wand: lang, positionsplan: lang });
const gLang = PDF.blaetterFuerGeschoss({ ...T, mappe: mLang, planlayout: "neu", datum: "01.01.2026" });
const sLang = gLang.seiten;
ok("zu langer Text: hinweiseAbgeschnitten meldet es",
  PL.hinweiseAbgeschnitten("wand", { wand: lang }) && PL.hinweiseAbgeschnitten("positionsplan", { positionsplan: lang })
  && !PL.hinweiseAbgeschnitten("wand", {}, { prestress: { force_kN: 12 } }) && !PL.hinweiseAbgeschnitten("positionsplan", {}));
ok("zu langer Text: Export meldet es je Blatt (Luecken) und schneidet ab (letzte Zeile fehlt)",
  gLang.luecken.filter((w) => /Hinweistext passt nicht/.test(w)).length === sLang.length
  && !texte(sLang[0].inhalt).some((x) => x.t === "Zeile 30"));
ok("zu langer Text: Kastengroesse bleibt (Blattmasse unveraendert)",
  sLang.every((s, i) => s.papier_mm.w === vorlage[i].papier_mm.w && s.papier_mm.h === vorlage[i].papier_mm.h));

// --- 5) Datenmodell und Archiv ------------------------------------------------------
let fremd = "";
try { MAPPE.setzeHinweise(T.mappe, { titel: "x" }); } catch (e) { fremd = e.message; }
ok("unbekanntes Hinweisfeld wird abgewiesen", /Unbekannte Hinweisfelder/.test(fremd));
ok("Altprojekt ohne Hinweise bleibt bitgleich (kein Feld)", !("hinweise" in MAPPE.normMappe(T.mappe).projekt));
ok("normMappe behaelt die Hinweise (Zeilenenden \\r\\n → \\n)",
  MAPPE.normMappe({ ...eigen, projekt: { ...eigen.projekt, hinweise: { wand: "a\r\nb", vorspannung: false, x: 1 } } })
    .projekt.hinweise.wand === "a\nb");
const plan = ARCHIV.exportPlan(eigen, [], []);
const dateien = ARCHIV.archivDateien(eigen, plan, () => null, () => null);
const pj = JSON.parse(dateien[0].data);
ok("Projektarchiv: projekt.json traegt die Hinweise",
  pj.projekt.hinweise && pj.projekt.hinweise.positionsplan === "Nur **dieser** Text.");
ok("Projektarchiv: Einlesen der Mappe behaelt die Hinweise",
  MAPPE.parseMappe(dateien[0].data).projekt.hinweise.wand === "Erster Hinweis.\nZweiter **wichtig** Hinweis.");

// --- 6) Speicher-API und Bedienbaustein ---------------------------------------------
const m0 = store.setzeMappe(MAPPE.leereMappe("Hinweisprobe", { geschoss: "EG", hoehe_mm: 2400 }));
const pid = m0.projekt.id;
store.setzeProjektHinweise({ positionsplan: "Neu" }, pid);
ok("Speicher: Hinweise am Projekt gespeichert", store.projektHinweise(pid).positionsplan === "Neu");

class El {
  constructor() { this.value = ""; this.textContent = ""; this.readOnly = false; this.checked = false;
    this.disabled = false; this.style = {}; this.attr = {}; this.l = {}; }
  addEventListener(e, f) { (this.l[e] || (this.l[e] = [])).push(f); }
  fire(e) { (this.l[e] || []).forEach((f) => f({ target: this })); }
  setAttribute(k, v) { this.attr[k] = v; } removeAttribute(k) { delete this.attr[k]; }
}
const els = {};
const wurzel = { innerHTML: "", querySelector: (s) => els[s] || (els[s] = new El()) };
let gespeichert = 0;
const panel = UI.hinweisePanel(/** @type {any} */ (wurzel), { store, praefix: "t",
  ziel: () => ({ ok: true, projektId: pid, projekt: "Hinweisprobe" }),
  wand: () => ({ prestress: { force_kN: 9 } }), nachSpeichern: () => gespeichert++ });
ok("Panel: Ueberschrift „Hinweise“, zwei Felder, Zuruecksetzen, Vorspannungs-Haken",
  /<h2>Hinweise<\/h2>/.test(wurzel.innerHTML) && /id="t-wand"/.test(wurzel.innerHTML)
  && /id="t-positionsplan"/.test(wurzel.innerHTML) && (wurzel.innerHTML.match(/Zurücksetzen/g) || []).length === 2
  && /id="t-vs"/.test(wurzel.innerHTML));
ok("Panel: Felder vorbelegt (eigener Text bzw. Vorlage)",
  els["#t-positionsplan"].value === "Neu" && els["#t-wand"].value === PL.HINWEISE_VORLAGE.wand);
ok("Panel: Vorspannung als ausgegraute Platzhalterzeile mit Wert der Wand, Haken an",
  /^Nenn-Vorspannung 9 kN\./.test(els["#t-vs-zeile"].textContent) && els["#t-vs"].checked);
els["#t-wand"].value = "Mein **Text**"; els["#t-wand"].fire("change");
ok("Panel: Aenderung wird am Projekt gespeichert",
  store.projektHinweise(pid).wand === "Mein **Text**" && gespeichert === 1);
els["#t-wand"].value = lang; els["#t-wand"].fire("input");
ok("Panel: Warnung beim Tippen, wenn der Text nicht passt", /passt nicht/.test(els["#t-wand-warn"].textContent));
els["#t-wand-zurueck"].fire("click");
ok("Panel: Zuruecksetzen stellt die Vorlage her",
  !("wand" in store.projektHinweise(pid)) && els["#t-wand"].value === PL.HINWEISE_VORLAGE.wand
  && els["#t-wand-warn"].textContent === "");
els["#t-vs"].checked = false; els["#t-vs"].fire("change");
ok("Panel: Haken aus ⇒ vorspannung=false am Projekt, Platzhalter weg",
  store.projektHinweise(pid).vorspannung === false && els["#t-vs-zeile"].style.display === "none");
els["#t-positionsplan"].value = PL.HINWEISE_VORLAGE.positionsplan; els["#t-positionsplan"].fire("change");
ok("Panel: wortgleich mit Vorlage ⇒ wieder Vorlage (kein eingefrorener Text)",
  !("positionsplan" in store.projektHinweise(pid)));
const panel2 = UI.hinweisePanel(/** @type {any} */ ({ innerHTML: "", querySelector: wurzel.querySelector }),
  { store, ziel: () => ({ ok: false, grund: "Kein Projekt." }), praefix: "t" });
ok("Panel ohne Schreibweg: Felder schreibgeschuetzt, Grund sichtbar",
  els["#t-wand"].readOnly && els["#t-status"].textContent === "Kein Projekt.");
void panel; void panel2;

// --- Ergebnis ---------------------------------------------------------------------
let fail = 0;
for (const [n, c] of checks) { console.log(`${c ? "  ok " : "FAIL"}  ${n}`); if (!c) fail++; }
console.log(`\n${checks.length - fail}/${checks.length} ok`);
process.exit(fail ? 1 : 0);
