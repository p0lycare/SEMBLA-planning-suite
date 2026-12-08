// @ts-check
/**
 * SEMBLA Navbar — gemeinsame Kopfleiste aller Module.
 *
 * Zeigt die Reiter der Module 0-10 (aktiver hervorgehoben) und das aktive
 * Wandelement mit Wechsel-Moeglichkeit. Der Zustand lebt im localStorage
 * (storage.js) und ueberlebt Seitenwechsel — kein stehender Rahmen/iframe noetig.
 *
 * Verwendung je Seite:
 *   <script type="module">
 *     import { mountNavbar } from './shared/navbar.js';
 *     mountNavbar(0);   // Index des eigenen Moduls
 *   </script>
 */

import * as store from "./storage.js";
// Der EINE Accessibility-Baustein der Suite (#144/#145): kurze Namen, Erklaerungen als
// echte Beschreibung im Accessibility Tree, Tooltip bei Hover UND Tastaturfokus. Die
// Kopfleiste war vorher vollstaendig auf `title` gebaut — das ist weder ein tragfaehiger
// Name noch bei Tastaturbedienung sichtbar.
import * as AX from "./sembla-ax.js";

/**
 * Modul-Register: Nummer, Datei, Kurzname (Reiter), Titel.
 *
 * `versteckt: true` blendet das Modul nur aus der Navigation und der
 * Modulübersicht aus (Zyklus-Fokus, s. Issue #20) — die Seite bleibt per
 * direkter URL erreichbar, Code/Tests/Export bleiben unberührt.
 */
export const MODULE = [
  { nr: 0, datei: "index.html",       kurz: "Start",      titel: "Übersicht & Verwaltung" },
  { nr: 1, datei: "wandplanung.html", kurz: "Wand",       titel: "Wandplanung & Auslegung" },
  { nr: 2, datei: "wandaufbau.html",  kurz: "Aufbau",     titel: "Horizontaler Wandaufbau", versteckt: true },
  { nr: 3, datei: "statik.html",      kurz: "Statik",     titel: "Statischer Nachweis", versteckt: true },
  { nr: 4, datei: "stueckliste.html", kurz: "Stückliste", titel: "Baustellenstückliste (Einbauteile)" },
  { nr: 5, datei: "montage.html",     kurz: "Montage",    titel: "Montageanleitung", versteckt: true },
  { nr: 6, datei: "ifc-3d.html",      kurz: "3D / IFC",   titel: "3D-Vorschau & IFC (experimentell)" },
  // Umbenannt (Felix Bauroth 08.12.2026): Modul 7 „Wandmontageplan“ (kurz „Wandplan“), Modul 9
  // „Positionsplan“ (vorher „Lageplan“). Dateinamen und Speicherschluessel bleiben (Links/Lesezeichen).
  { nr: 7, datei: "zeichnung.html",   kurz: "Wandplan",   titel: "Wandmontageplan" },
  { nr: 8, datei: "blog.html",        kurz: "Blog",       titel: "Umsetzungsplan & Änderungen" },
  { nr: 9, datei: "lageplan.html",    kurz: "Positionsplan", titel: "Positionsplan des Geschosses (Draufsicht)" },
  { nr: 10, datei: "katalog.html",    kurz: "Katalog",    titel: "Bauteilkatalog pflegen (Produkte, Preise, Baugruppen)" },
];

const CSS = `
:root{ --sb-bg:#f4f5f7; --sb-panel:#fff; --sb-ink:#1c2430; --sb-muted:#6b7682;
       --sb-line:#dfe3e8; --sb-accent:#1f6feb; --sb-ink2:#13202e; --sb-ok:#1f9d55; }
*{box-sizing:border-box}
body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;
     background:var(--sb-bg);color:var(--sb-ink);font-size:15px;line-height:1.5}
.sb-nav{background:var(--sb-ink2);color:#fff;display:flex;align-items:center;gap:6px;
        flex-wrap:wrap;padding:8px 16px;position:sticky;top:0;z-index:50;
        box-shadow:0 1px 6px rgba(0,0,0,.15)}
.sb-brand{font-weight:800;font-size:16px;color:#fff;text-decoration:none;margin-right:10px;white-space:nowrap}
.sb-brand span{color:#7fa9ef;font-weight:600;font-size:12px;margin-left:6px}
.sb-tabs{display:flex;gap:4px;flex-wrap:wrap;flex:1}
.sb-tab{display:inline-flex;align-items:center;gap:6px;color:#c5d2e0;text-decoration:none;
        padding:5px 10px;border-radius:7px;font-size:13px;white-space:nowrap}
.sb-tab:hover{background:rgba(255,255,255,.08);color:#fff}
.sb-tab.active{background:var(--sb-accent);color:#fff;font-weight:600}
.sb-tab:focus-visible,.sb-brand:focus-visible,.sb-active select:focus-visible{outline:2px solid #fff;outline-offset:2px}
.sb-tab .n{opacity:.7;font-variant-numeric:tabular-nums}
.sb-active{display:flex;align-items:center;gap:8px;background:rgba(255,255,255,.08);
           border-radius:8px;padding:4px 8px}
.sb-active label{font-size:11px;color:#9fb0c0;white-space:nowrap}
.sb-active select{background:#0e1a26;color:#fff;border:1px solid #2b3d50;border-radius:6px;
                  padding:4px 6px;font-size:13px;max-width:220px}
.sb-active .empty{font-size:12.5px;color:#e0a54c}
.sb-pfad{display:flex;align-items:center;gap:6px;font-size:12px;color:#9fb0c0;white-space:nowrap;
         padding:4px 8px;background:rgba(255,255,255,.05);border-radius:8px}
.sb-pfad b{color:#dbe6f2;font-weight:600}
.sb-pfad .k{color:#7fa9ef}
.sb-tipp{background:rgba(255,255,255,.08);color:#dbe6f2;border:1px solid #2b3d50;border-radius:7px;
         padding:4px 8px;font-size:12px;cursor:pointer;white-space:nowrap}
.sb-tipp[aria-pressed="false"]{color:#9fb0c0;text-decoration:line-through}
.sb-tipp:focus-visible{outline:2px solid #fff;outline-offset:2px}
`;

let _unsub = null;

/**
 * Kopfleiste in die Seite einhaengen.
 * @param {number|string} activeIndex Modul-Nummer der aktuellen Seite (0-10;
 *   0.5 = Geschossplaner, der Reiter zwischen Start und Wand, Issue #43;
 *   "konfigurator" = Modul 2 Beta (Wandaufbau-Konfigurator), Reiter „2β" hinter Modul 1)
 */
export function mountNavbar(activeIndex = 0) {
  store.migrieren();
  AX.stilEinhaengen();
  AX.tooltips();

  if (!document.getElementById("sb-nav-css")) {
    const st = document.createElement("style");
    st.id = "sb-nav-css";
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  let nav = document.querySelector(".sb-nav");
  if (!nav) {
    nav = document.createElement("nav");
    nav.className = "sb-nav";
    document.body.insertBefore(nav, document.body.firstChild);
  }

  // Versteckte Module erscheinen nicht als Reiter — ausser man steht gerade darauf.
  //
  // NAME und BESCHREIBUNG sind getrennt (#144): der Reiter heisst kurz „Modul 4 Stückliste",
  // erklaert wird er in einer eigenen Beschreibung. Das frueher alleinige `title` ist
  // ersatzlos weg — es taugt weder als Name noch erscheint es bei Tastaturfokus. Der
  // aktive Reiter ist zusaetzlich `aria-current="page"`, damit der Zustand nicht nur
  // farblich existiert.
  const beschreibungen = [];
  const tabs = MODULE.filter((m) => !m.versteckt || m.nr === activeIndex).map((m) => {
    const aktiv = m.nr === activeIndex;
    const b = AX.benennung(`Modul ${m.nr} ${m.kurz}`, `${m.titel} — öffnet Modul ${m.nr}.`);
    beschreibungen.push(b.html);
    return `<a class="sb-tab${aktiv ? " active" : ""}" href="${m.datei}" ${b.attrs}`
      + (aktiv ? ` aria-current="page"` : "")
      + `><span class="n">${m.nr}</span> ${m.kurz}</a>`;
  });
  // Reiter 0,5 — direkter Absprung in den Geschossplaner (Issue #43). BEWUSST kein
  // Eintrag im MODULE-Register: der Editor ist kein Modul (er gehoert fachlich zu
  // Modul 0), und die Modulübersicht in Modul 0 rendert das Register — dort darf
  // keine Pseudo-Modulkarte entstehen. Der Link ist reine Navigation und setzt
  // keinen Zeiger; der Editor liest den aktiven Geschosszeiger unveraendert selbst.
  const gpAktiv = activeIndex === 0.5;
  const gpB = AX.benennung("Geschossplan", "Layout-Editor des aktiven Geschosses — "
    + "Wände zeichnen, verorten und bemaßen.");
  beschreibungen.push(gpB.html);
  tabs.splice(1, 0,
    `<a class="sb-tab${gpAktiv ? " active" : ""}" href="geschossplan.html" ${gpB.attrs}`
    + (gpAktiv ? ` aria-current="page"` : "")
    + `><span class="n">0,5</span> Geschossplan</a>`);

  // Reiter „2β" — Modul 2 Beta, der wiederbelebte Wandaufbau-Konfigurator aus dem Builder Beta
  // (`wandaufbau-konfigurator.html`). BEWUSST kein MODULE-Eintrag und keine neue Modulnummer: das
  // ausgeblendete Modul 2 (`wandaufbau.html`) bleibt unveraendert, die Beta ist ein eigenstaendiges
  // Werkzeug neben ihm (kein Katalog, eigener Download, schreibt nichts). Platz: wo Modul 2 stuende.
  const kfAktiv = activeIndex === "konfigurator";
  const kfB = AX.benennung("Modul 2 Beta Aufbau",
    "Wandaufbau-Konfigurator (Beta): Verbinder je Traglast, Latten und Zuschnitte für eine Wand — "
    + "eigenständig, ohne Bauteilkatalog, schreibt nichts in die Suite.");
  beschreibungen.push(kfB.html);
  const nachWand = tabs.findIndex((t) => t.includes('href="wandplanung.html"'));
  tabs.splice(nachWand >= 0 ? nachWand + 1 : tabs.length, 0,
    `<a class="sb-tab${kfAktiv ? " active" : ""}" href="wandaufbau-konfigurator.html" ${kfB.attrs}`
    + (kfAktiv ? ` aria-current="page"` : "")
    + `><span class="n">2β</span> Aufbau Beta</a>`);

  // Landmarke benennen. Defensiv, weil die Smoke-Tests die Kopfleiste unter einem
  // minimalen DOM-Double mounten — fehlt `setAttribute`, bleibt alles Uebrige gueltig.
  if (typeof nav.setAttribute === "function") nav.setAttribute("aria-label", "Module und aktiver Planungspfad");
  // Schalter „Tooltips" (suite-weit, gespeichert ueber storage.js). Aus heisst: kein
  // sichtbarer Kasten — die Beschreibungen per aria-describedby bleiben.
  // Modul 8 ist streng statisch und SCHREIBT nichts: dort gibt es den Schalter nicht;
  // die gespeicherte Wahl wird nur gelesen (wie die uebrigen Zeiger der Kopfleiste).
  const mitSchalter = activeIndex !== 8;
  AX.tooltipsAnzeigen(store.tooltipsAn());
  const tippB = AX.benennung("Tooltips", "Blendet die Erklärkästen beim Überfahren und "
    + "Fokussieren ein oder aus — für alle Seiten der Suite. Die Erklärungen für "
    + "Hilfsmittel bleiben erhalten.");
  const markeB = AX.benennung("SEMBLA Planungs-Suite, zur Übersicht",
    "Öffnet Modul 0 — Projekte, Geschosse und Wände.");
  nav.innerHTML =
    `<a class="sb-brand" href="index.html" ${markeB.attrs}>SEMBLA<span>Planungs-Suite</span></a>`
    + markeB.html
    + `<div class="sb-tabs">${tabs.join("")}</div>`
    + beschreibungen.join("")
    + `<div class="sb-pfad" id="sb-pfad" role="group" aria-label="Aktiver Pfad"></div>`
    + `<div class="sb-active" id="sb-active"></div>`
    + (mitSchalter ? `<button type="button" class="sb-tipp" id="sb-tipp" ${tippB.attrs}>Tooltips</button>`
      + tippB.html : "");

  const tipp = mitSchalter ? document.getElementById("sb-tipp") : null;
  if (tipp && typeof tipp.addEventListener === "function") {
    tipp.addEventListener("click", () => store.setzeTooltipsAn(!AX.tooltipsAnzeigen()));
  }
  _renderTipp();

  const abmelden = _renderAktiv();
  // Doppel-Mount vermeiden
  if (_unsub) _unsub();
  _unsub = store.abonniere(() => {
    // Auch Aenderungen aus anderen Tabs: die Wahl gilt suite-weit.
    AX.tooltipsAnzeigen(store.tooltipsAn());
    _renderTipp();
    _renderAktiv();
  });

  return abmelden;
}

/**
 * Bereich "aktives Element" neu zeichnen (Auswahl/Wechsel) plus den aktiven Pfad
 * Projekt · Geschoss · Wand ([L-10]).
 *
 * Die Auswahl bietet nur an, was sich nach [L-10] auch aktivieren LAESST: die Waende
 * des aktiven Geschosses und die (noch) keinem Geschoss zugeordneten. Waende fremder
 * Geschosse fehlen bewusst — sie werden in Modul 0 aktiviert, wo sich ihr Geschoss
 * ausdruecklich aktiv setzen laesst. Es wird nie ein Eltern-Zeiger still mitgesetzt.
 *
 * SORTIERT wird ausschliesslich diese ANSICHT (Issue #101): `store.listeElemente()`
 * liefert nach seiner Zusage die zuletzt GEAENDERTE Wand zuerst — im Dropdown waere
 * das ein bewegliches Ziel, weil jede Bearbeitung ihre Wand nach vorn zieht. Hier
 * gilt darum die natuerliche Namensreihenfolge („Wand 2" vor „Wand 10"), zweitrangig
 * die unveraenderliche `id`. Der Storage bleibt unberuehrt: die Liste ist eine frische
 * Kopie, und weder Reihenfolgezusage noch `geaendert` werden angetastet.
 */
function _renderAktiv() {
  _renderPfad();
  const host = document.getElementById("sb-active");
  if (!host) return () => {};
  const aktiv = store.aktivId();
  const gs = store.aktivesGeschoss();
  const waehlbar = store.listeElemente().filter((e) => {
    const ort = store.wandVerortung(e.id);
    return !ort || (gs && ort.geschoss.id === gs.geschoss.id);
  }).sort((a, b) => _natVergleich(a.name, b.name) || _idVergleich(a.id, b.id));

  if (!waehlbar.length) {
    host.innerHTML = store.listeElemente().length
      ? `<span class="empty">keine Wand im aktiven Geschoss · in „Start" wählen</span>`
      : `<span class="empty">kein Wandelement · in „Start" anlegen</span>`;
    return () => {};
  }

  const opts = waehlbar.map((e) =>
    `<option value="${e.id}"${e.id === aktiv ? " selected" : ""}>${_esc(e.name)}</option>`
  ).join("");

  // Kurzer Name am Bedienelement, Erklaerung als eigene Beschreibung (#144). Der
  // sichtbare Kurztext „Aktiv:" bleibt als optische Beschriftung stehen.
  const selB = AX.benennung("Aktive Wand",
    "Wählt das Wandelement, auf dem die Module 1 bis 9 arbeiten. "
    + "Angeboten wird, was im aktiven Geschoss liegt oder noch keinem Geschoss zugeordnet ist.");
  host.innerHTML = `<label for="sb-sel" aria-hidden="true">Aktiv:</label>`
    + `<select id="sb-sel" ${selB.attrs}>${opts}</select>` + selB.html;

  const sel = /** @type {HTMLSelectElement} */ (document.getElementById("sb-sel"));
  sel.addEventListener("change", () => {
    try { store.setzeAktiv(sel.value); }
    catch (e) {
      // Der Grund gehoert in die sichtbare Beschreibung, nicht in ein `title` ([P-9]).
      AX.beschreibe(sel, "Nicht gewechselt: " + (e && e.message ? e.message : String(e)));
      _renderAktiv();
    }
  });
  return () => {};
}

/** Zustand des Tooltip-Schalters anzeigen (aria-pressed traegt ihn, nicht nur die Farbe). */
function _renderTipp() {
  const t = document.getElementById("sb-tipp");
  if (t && typeof t.setAttribute === "function") t.setAttribute("aria-pressed", String(AX.tooltipsAnzeigen()));
}

/** Aktiver Pfad Projekt · Geschoss · Wand — reine Anzeige der drei Zeiger ([L-10]). */
function _renderPfad() {
  const host = document.getElementById("sb-pfad");
  if (!host) return;
  const m = store.holeMappe();
  const gs = store.aktivesGeschoss();
  const w = store.aktivesElement();
  // „–" allein ist fuer Hilfsmittel stumm — der nicht gesetzte Zeiger wird deshalb
  // ausgesprochen, statt ihn nur als Strich zu zeigen (#144).
  const teil = (label, wert) => `<span><span class="k">${label}</span> `
    + (wert ? `<b>${_esc(wert)}</b>` : `–<span class="ax-sr">nicht gesetzt</span>`) + "</span>";
  host.innerHTML = teil("Projekt", m ? m.projekt.name : null)
    + teil("Geschoss", gs ? gs.geschoss.name : null)
    + teil("Wand", w ? w.name : null);
}

/**
 * Natuerlicher Namensvergleich fuer die Wandauswahl (Issue #101): Ziffernfolgen zaehlen
 * als ZAHL, alles andere zeichenweise. Damit steht „Wand 2" vor „Wand 10".
 *
 * BEWUSST von Hand statt `Intl.Collator(…, {numeric:true})`: dessen Ordnung der
 * Nicht-Ziffern haengt an der ICU-Fassung der Laufzeit — hier soll die Reihenfolge in
 * jedem Browser und im Test dieselbe sein. Verglichen wird deshalb nur mit `<`/`>` auf
 * Zeichenwerten (erst kleingeschrieben, dann als Stich in Originalschreibung), nie
 * gebietsabhaengig. Der Vergleich ist rein und beruehrt keine gespeicherten Daten.
 * @param {string} a @param {string} b
 */
function _natVergleich(a, b) {
  const bloecke = (s) => String(s == null ? "" : s).match(/\d+|\D+/g) || [];
  const A = bloecke(a), B = bloecke(b);
  const n = Math.max(A.length, B.length);
  for (let i = 0; i < n; i++) {
    const x = A[i], y = B[i];
    if (x === undefined) return -1;          // kuerzerer Name zuerst
    if (y === undefined) return 1;
    const zx = /^\d/.test(x), zy = /^\d/.test(y);
    if (zx !== zy) return zx ? -1 : 1;       // Zahl vor Text an derselben Stelle
    if (zx) {
      // Ziffernfolge beliebiger Laenge ohne Number() (keine Genauigkeitsgrenze):
      // Fuehrungsnullen weg, dann laengere Zahl = groessere Zahl.
      const nx = x.replace(/^0+(?=\d)/, ""), ny = y.replace(/^0+(?=\d)/, "");
      if (nx.length !== ny.length) return nx.length - ny.length;
      if (nx !== ny) return nx < ny ? -1 : 1;
      if (x.length !== y.length) return x.length - y.length;   // „01" vor „001"
      continue;
    }
    const xl = x.toLowerCase(), yl = y.toLowerCase();
    if (xl !== yl) return xl < yl ? -1 : 1;
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

/** Stich bei gleichem Namen: die stabile, nie umgeschriebene `id` ([P-1]). */
function _idVergleich(a, b) {
  const x = String(a), y = String(b);
  return x < y ? -1 : (x > y ? 1 : 0);
}

function _esc(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}
