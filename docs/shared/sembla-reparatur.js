// @ts-check
/**
 * SEMBLA Reparaturdialog — unaufloesbare Produktreferenzen einer Wand aufloesen.
 *
 * Die Wand haelt nur Produkt-Kennungen je Verwendungsrolle ([P-13]); der Katalog ist
 * eine eigene Ressource. Verschwindet ein Produkt daraus — korrigiertes Mass, geloescht,
 * andere Katalogfassung —, zeigt die Wand weiter auf eine Kennung, die es nicht mehr
 * gibt (#115, in Modul 4 sichtbar als #116). Bewusst wird dabei nichts geraten und
 * nichts still bereinigt; genannt werden musste die Luecke bisher aber, ohne sie
 * beheben zu koennen. Genau das macht dieser Dialog.
 *
 * ENTSCHEIDEND: hier entsteht KEIN zweiter Schreibweg. Geschrieben wird
 * ausschliesslich ueber `store.setzeProduktrolle(rolle, ids, elementId)` — derselbe
 * Weg, den Modul 1/2 beim Ankreuzen nehmen und den der Sammel-Editor des
 * Geschosseditors fuer mehrere Waende benutzt. Und es entsteht keine zweite
 * Auswahllogik: die Kandidaten kommen aus `KAT.rollenOptionen`, also aus derselben
 * Quelle wie das Dropdown der Rollenzeile.
 *
 * Gemeinsame Oberflaeche nach dem Muster von `navbar.js` (eigene Datei, mehrere
 * Nutzer). Die reine Ermittlung steht als `wandBefund()` daneben und ist ohne DOM
 * pruefbar.
 *
 * ZUSTAENDIGKEIT — eine Wand, nicht ein Projekt:
 * Der Dialog arbeitet auf GENAU EINER Wand und ueberlaesst die Neurechnung nach [Z-1]
 * der aufrufenden Seite (`aufFertig`). Das ist keine Bequemlichkeit, sondern die
 * Grenze des Sicheren: massgebende Standardlaengen (Stange, Blech, Latte, Steinbreite)
 * gehen in die Zerlegung des Wandelements ein, und den Auslegungspfad dafuer haben nur
 * Modul 1/2 fuer die AKTIVE Wand bzw. der Layout-Editor fuer fremde Waende
 * (`rechneWandelement`). Eine projektweite Reparatur ohne diesen Pfad wuerde die alte
 * Zerlegung im gespeicherten Wandelement stehen lassen — deshalb gibt es sie hier
 * nicht, sondern nur die Vorpruefung in Modul 0 (`store.referenzPruefung`).
 *
 * NACHTRAG [L-12.1] (Felix Bauroth 06.12.2026): Die AUTOMATISCHE Umstellung auf den
 * zugeordneten Katalog (gleichwertig, sonst Katalogstandard) laeuft projektweit — aber MIT
 * Neurechnung ueber den Frischpfad `wandelementAktualisiert` (`stelleRollenUm` in
 * sembla-wandanlage.js). Hier steht nur die Meldung dazu (`rollenAutoUmstellung`,
 * `zeigeUmstellungen`). Der Dialog oben bleibt fuer die bewusste Wahl eines anderen Ersatzes.
 *
 * Verwendung je Seite:
 *   import { oeffneReparatur, wandBefund } from './shared/sembla-reparatur.js';
 *   oeffneReparatur({ modul: 1, elementId: id, aufFertig: () => run() });
 */

import * as store from "./storage.js";
import * as KAT from "./sembla-katalog.js";
// #145 Der EINE Accessibility-Baustein der Suite: Rolle, Name, Fokus in den Dialog,
// Fokusfalle, gesperrter Hintergrund und Fokusrueckgabe. Hier wird davon nichts nachgebaut —
// und es entsteht kein zweiter Abbruchweg: Escape ruft genau die Abbruchfunktion, die auch
// die Schaltflaeche „Abbrechen" ruft, und die speichert nichts.
import * as AX from "./sembla-ax.js";
// [L-12.1] Die automatische Umstellung selbst (rein, Speicher hereingereicht) und der
// Frischpfad dahinter liegen in sembla-wandanlage.js; hier steht nur die Meldung dazu.
import { stelleRollenUm } from "./sembla-wandanlage.js";

/** Einmalig eingehaengte Formatvorlage (die Seiten bringen nur ihre eigene mit). */
let _stilDa = false;

const STIL = `
.sbr-ovl{position:fixed;inset:0;background:rgba(20,32,46,.45);display:flex;
  align-items:center;justify-content:center;z-index:60;padding:16px}
.sbr-box{background:var(--sb-panel,#fff);color:var(--sb-ink,#1c2430);
  border:1px solid var(--sb-line,#dfe3e8);border-radius:10px;padding:18px 20px;
  max-width:760px;width:100%;max-height:88vh;overflow:auto;font-size:13.5px;line-height:1.5}
.sbr-box h2{font-size:15px;margin:0 0 8px}
.sbr-lead{color:var(--sb-muted,#6b7682);margin:0 0 14px}
.sbr-pos{border:1px solid var(--sb-line,#dfe3e8);border-radius:8px;padding:10px 12px;margin:0 0 10px}
.sbr-pos b{font-size:13px}
.sbr-alt{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;
  color:var(--sb-warn,#c9461c)}
.sbr-zeile{display:flex;align-items:center;gap:8px;margin-top:8px;flex-wrap:wrap}
.sbr-zeile select{width:auto;min-width:260px;max-width:100%}
.sbr-fuss{display:flex;gap:8px;align-items:center;margin-top:16px;flex-wrap:wrap}
.sbr-fuss .sbr-hin{color:var(--sb-muted,#6b7682);font-size:12px;flex:1 1 200px}
.sbr-box button{padding:6px 12px;border:1px solid var(--sb-line,#dfe3e8);border-radius:7px;
  background:#fff;font-size:13px;cursor:pointer}
.sbr-box button.sbr-prim{background:var(--sb-accent,#1f6feb);border-color:var(--sb-accent,#1f6feb);color:#fff}
.sbr-box button[disabled]{opacity:.5;cursor:not-allowed}
`;

function stilEinhaengen() {
  if (_stilDa) return;
  const s = document.createElement("style");
  s.textContent = STIL;
  document.head.appendChild(s);
  _stilDa = true;
}

function esc(x) {
  return String(x == null ? "" : x).replace(/[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

/**
 * Unaufloesbare Kennungen EINER Wand je Verwendungsrolle — rein lesend, DOM-frei.
 *
 * Aufgeloest wird ausschliesslich mit `KAT.produkt()`, der einen Stelle, an der eine
 * Kennung zu einem Produkt wird. Eine Rolle erscheint nur, wenn sie tatsaechlich eine
 * unaufloesbare Kennung fuehrt.
 *
 * @param {number} modul 1 oder 2 — der Eigentuemer der betrachteten Rollen ([P-13])
 * @param {string} elementId
 * @param {any} katalog der wirksame Katalog (null = keiner)
 * @returns {Array<{rolle:string,label:string,ids:string[],fehlendeIds:string[]}>}
 */
export function wandBefund(modul, elementId, katalog) {
  if (!katalog) return [];
  const block = store.holeProdukte(modul, elementId);
  const out = [];
  for (const r of KAT.rollenVonModul(modul)) {
    const ids = KAT.rollenIds(block, r.id);
    const fehlendeIds = ids.filter((pid) => !KAT.produkt(katalog, pid));
    if (fehlendeIds.length) out.push({ rolle: r.id, label: KAT.rollenLabel(r.id), ids, fehlendeIds });
  }
  return out;
}

/**
 * Den Reparaturdialog fuer eine Wand oeffnen.
 *
 * Ohne Befund wird KEIN Dialog gezeigt — die Rueckmeldung geht dann ueber `aufMeldung`.
 * Abbrechen aendert nichts; uebernommen wird erst, wenn JEDE Zeile entschieden ist
 * (Ersatzprodukt oder ausdruecklich „ersatzlos entfernen“).
 *
 * @param {{modul:number, elementId?:string, aufFertig?:()=>void,
 *          aufMeldung?:(text:string, ok:boolean)=>void,
 *          ersatzFokus?:()=>any}} opts `ersatzFokus` nennt das Fokusziel fuer den Fall,
 *   dass der ausloesende Knopf nach dem Uebernehmen neu gerendert wurde.
 */
export function oeffneReparatur(opts) {
  const modul = Number(opts && opts.modul);
  const elementId = (opts && opts.elementId) || store.aktivId();
  const melde = (opts && opts.aufMeldung) || (() => {});
  const fertig = (opts && opts.aufFertig) || (() => {});

  if (!elementId) { melde("Kein aktives Wandelement — es gibt nichts zu reparieren.", false); return; }

  const st = store.katalogStatus();
  const kat = st.katalog;
  if (!kat) {
    melde("Kein wirksamer Bauteilkatalog — ohne Katalog gibt es keine Ersatzprodukte "
      + "zur Auswahl. Zugeordnet wird ein Katalog in Modul 0.", false);
    return;
  }

  const befund = wandBefund(modul, elementId, kat);
  if (!befund.length) {
    melde("Alle gewählten Produkte dieser Wand sind im Katalog auffindbar — "
      + "es war nichts zu reparieren.", true);
    return;
  }

  stilEinhaengen();
  AX.stilEinhaengen();

  // Eine Zeile je (Rolle, fehlende Kennung): dieselbe Kennung kann an mehreren
  // Verwendungsstellen haengen, und dort gehoert sie zu unterschiedlichen Kandidaten.
  const zeilen = [];
  for (const b of befund) for (const alt of b.fehlendeIds) zeilen.push({ ...b, alt });

  const ovl = document.createElement("div");
  ovl.className = "sbr-ovl";

  const el = store.holeElement(elementId);
  const wandName = (el && el.name) || elementId;

  let h = '<div class="sbr-box">'
    + "<h2>Bauteile ohne Produkt im Katalog</h2>"
    + '<p class="sbr-lead">Die Wand <b>' + esc(wandName) + "</b> verwendet "
    + zeilen.length + " Produkt-Kennung(en), die „" + esc(kat.name)
    + "“ nicht enthält. Diese Positionen bleiben unbepreist, bis hier festgelegt ist, "
    + "was an ihre Stelle tritt.</p>";

  zeilen.forEach((z, i) => {
    // Angeboten wird genau die Kandidatenliste der Rollenzeile — ohne die bereits
    // gewaehlten und ohne die fehlende selbst.
    const schon = new Set(z.ids);
    const opts2 = KAT.rollenOptionen(kat, z.rolle)
      .filter((o) => !schon.has(o.id));
    h += '<div class="sbr-pos">'
      + "<b>" + esc(z.label) + "</b><br>"
      + 'nicht auffindbar: <span class="sbr-alt">' + esc(z.alt) + "</span>"
      + '<div class="sbr-zeile">'
      + '<label for="sbr-w-' + i + '">künftig:</label>'
      + '<select id="sbr-w-' + i + '" data-sbr="' + i + '">'
      + '<option value="">– bitte wählen –</option>'
      + '<option value="__weg__">ersatzlos entfernen</option>'
      + opts2.map((o) => '<option value="' + esc(o.id) + '">' + esc(o.name)
          + (o.merkmale ? " · " + esc(o.merkmale) : "") + "</option>").join("")
      + "</select></div>";
    if (!opts2.length) {
      h += '<div class="sbr-lead" style="margin:6px 0 0">Kein weiteres Produkt dieser '
        + "Kategorie im Katalog — hier bleibt nur „ersatzlos entfernen“ oder erst ein "
        + "passendes Produkt in Modul 10 anlegen.</div>";
    }
    h += "</div>";
  });

  h += '<div class="sbr-fuss">'
    + '<span class="sbr-hin">Abbrechen ändert nichts. Maßwirksame Verwendungsstellen '
    + "lassen die Wand danach neu rechnen ([Z-1]).</span>"
    + '<button type="button" id="sbr-ab">Abbrechen</button>'
    + '<button type="button" id="sbr-ok" class="sbr-prim" disabled>Übernehmen</button>'
    + "</div></div>";
  ovl.innerHTML = h;
  document.body.appendChild(ovl);

  const wahl = new Array(zeilen.length).fill("");
  const btnOk = /** @type {HTMLButtonElement} */ (ovl.querySelector("#sbr-ok"));

  // #145 Rolle, Name, Fokusfuehrung und Hintergrundsperre kommen aus dem gemeinsamen
  // Baustein. Der Abbruch bleibt die Funktion dieser Seite — Escape und Hintergrundklick
  // laufen also durch denselben Weg wie „Abbrechen" und speichern nie.
  const abbrechen = () => {
    schliesse();
    melde("Reparatur abgebrochen — die Produktauswahl der Wand ist unverändert.", true);
  };
  const dlg = AX.modalDialog({
    overlay: ovl, name: "Bauteile ohne Produkt im Katalog", abbruch: abbrechen,
    erstFokus: () => ovl.querySelector("select"),
    ersatzFokus: (opts && opts.ersatzFokus) || null,
  });
  const schliesse = () => { ovl.remove(); dlg.schliesse(); };

  ovl.addEventListener("change", (ev) => {
    const t = /** @type {any} */ (ev.target);
    if (!t || !t.dataset || t.dataset.sbr == null) return;
    wahl[Number(t.dataset.sbr)] = String(t.value || "");
    btnOk.disabled = wahl.some((w) => !w);
  });

  ovl.querySelector("#sbr-ab").addEventListener("click", abbrechen);

  ovl.querySelector("#sbr-ok").addEventListener("click", () => {
    if (wahl.some((w) => !w)) return;

    // Erst RECHNEN, dann schreiben: je Rolle die neue Kennungsmenge vollstaendig
    // bilden. Sonst schriebe eine Rolle mit zwei fehlenden Kennungen zweimal und die
    // zweite Runde saehe den bereits geaenderten Stand.
    /** @type {Map<string,{modul:number,ids:string[]}>} */
    const neu = new Map();
    zeilen.forEach((z, i) => {
      const stand = neu.get(z.rolle) || { modul, ids: [...z.ids] };
      const ohne = stand.ids.filter((x) => x !== z.alt);
      const ersatz = wahl[i];
      stand.ids = (ersatz === "__weg__" || ohne.includes(ersatz)) ? ohne : [...ohne, ersatz];
      neu.set(z.rolle, stand);
    });

    try {
      for (const [rolleId, stand] of neu) store.setzeProduktrolle(rolleId, stand.ids, elementId);
    } catch (e) {
      melde("Reparatur fehlgeschlagen: " + ((e && e.message) || String(e))
        + " Es wurde nichts geändert.", false);
      schliesse();
      return;
    }

    ovl.remove();
    const ersetzt = wahl.filter((w) => w !== "__weg__").length;
    const entfernt = wahl.length - ersetzt;
    melde("Reparatur übernommen: " + ersetzt + " Kennung(en) ersetzt"
      + (entfernt ? ", " + entfernt + " ersatzlos entfernt" : "") + ".", true);
    // Die Neurechnung nach [Z-1] gehoert der aufrufenden Seite — sie besitzt den
    // Auslegungspfad; hier wird sie nur ausgeloest.
    fertig();
    // #145 Der Fokus geht ERST danach zurueck: die Neurechnung rendert die Rollenzeilen
    // frisch, der ausloesende Knopf ist dann ein anderer Knoten. Steht er nicht mehr im
    // Dokument, greift das von der Seite genannte Ersatzziel.
    dlg.schliesse();
  });

  // Der Fokus geht in den Dialog (erste Auswahlzeile) und beim Schliessen an den
  // ausloesenden Knopf zurueck — oder an den genannten Ersatz, wenn dieser inzwischen
  // neu gerendert wurde.
  dlg.oeffne();
}


// =====================================================================
//  [L-12.1] Automatische Umstellung auf den zugeordneten Katalog — Meldung
// =====================================================================

const ART_TEXT = {
  gleichwertig: "gleichwertiges Produkt",
  standard: "Standardauswahl des Katalogs",
  entfernt: "ohne Ersatz entfernt (Katalog kennt keinen Standard)",
};

/**
 * Die Umstellungsliste als Zeilen fuer Anzeige und Test — rein, DOM-frei.
 * Produkte des Katalogs stehen mit ihrer Bezeichnung, fehlende mit ihrer Kennung.
 * @param {Array<any>} liste Ergebnis von `stelleRollenUm(...).liste`
 * @param {any} katalog zugeordneter Katalog (fuer die Bezeichnungen)
 * @returns {Array<{wand:string,rolle:string,alt:string,neu:string,art:string}>}
 */
export function umstellungZeilen(liste, katalog) {
  const name = (id) => {
    const p = katalog ? KAT.produkt(katalog, id) : null;
    return p ? (String(p.bezeichnung || "").trim() || String(p.id)) : String(id);
  };
  return (liste || []).map((u) => ({
    wand: String(u.wandName || u.wandId),
    rolle: KAT.rollenLabel(u.rolle),
    alt: (u.alt || []).map(name).join(", ") || "–",
    neu: (u.neu || []).map(name).join(", ") || "– (keine Auswahl)",
    art: ART_TEXT[u.art] || String(u.art || ""),
  }));
}

/**
 * Die Liste der Umstellungen als Hinweisdialog zeigen (nur wenn es welche gibt).
 * Der Dialog schreibt nichts — geschrieben ist zu diesem Zeitpunkt schon.
 * @param {Array<any>} liste @param {{katalogName?:string|null, katalog?:any, anlass?:string}} [opts]
 */
export function zeigeUmstellungen(liste, opts = {}) {
  if (!liste || !liste.length || typeof document === "undefined") return;
  stilEinhaengen();
  AX.stilEinhaengen();
  const kat = opts.katalog || store.holeKatalog();
  const zeilen = umstellungZeilen(liste, kat);
  const waende = new Set(liste.map((u) => u.wandId)).size;
  const ovl = document.createElement("div");
  ovl.className = "sbr-ovl";
  ovl.innerHTML = '<div class="sbr-box">'
    + "<h2>Produktauswahl an den Katalog angepasst</h2>"
    + '<p class="sbr-lead">' + waende + " Wand/Wände verwendeten Produkte, die der zugeordnete "
    + "Katalog" + (opts.katalogName ? " „" + esc(opts.katalogName) + "“" : "")
    + " nicht mehr enthält. Die Auswahl wurde umgestellt und die Wände neu gerechnet ([L-12])"
    + (opts.anlass ? " — " + esc(opts.anlass) : "") + ".</p>"
    + '<table style="border-collapse:collapse;width:100%;font-size:12.5px">'
    + "<thead><tr>" + ["Wand", "Verwendungsstelle", "bisher", "jetzt", "Art"]
      .map((t) => '<th style="text-align:left;border-bottom:1px solid #dfe3e8;padding:4px 6px">' + t + "</th>").join("")
    + "</tr></thead><tbody>"
    + zeilen.map((z) => "<tr>" + [z.wand, z.rolle, '<span class="sbr-alt">' + esc(z.alt) + "</span>", z.neu, z.art]
      .map((t, i) => '<td style="vertical-align:top;border-bottom:1px solid #eef0f3;padding:4px 6px">'
        + (i === 2 ? t : esc(t)) + "</td>").join("") + "</tr>").join("")
    + "</tbody></table>"
    + '<div class="sbr-fuss"><span class="sbr-hin">Wer eine andere Auswahl will, wählt sie in '
    + "Modul 1 bzw. 2 um.</span>"
    + '<button type="button" id="sbr-um-ok" class="sbr-prim">Verstanden</button></div></div>';
  document.body.appendChild(ovl);
  const zu = () => { ovl.remove(); dlg.schliesse(); };
  const dlg = AX.modalDialog({ overlay: ovl, name: "Produktauswahl an den Katalog angepasst",
    abbruch: zu, erstFokus: () => ovl.querySelector("#sbr-um-ok") });
  ovl.querySelector("#sbr-um-ok").addEventListener("click", zu);
  dlg.oeffne();
}

/**
 * Umstellen und — falls etwas umgestellt wurde — melden. Der EINE Aufruf fuer alle Seiten
 * (Laden von Modul 0/1/4/5/7, Katalogwechsel, vor jedem Export). Ein Fehler darf keine
 * Seite und keinen Export verhindern: er wird zurueckgegeben, nicht geworfen.
 * @param {{engine:{autoAuslegung:Function,nachweisPruefen:Function}, projektId?:string|null,
 *          anlass?:string, still?:boolean}} opts
 * @returns {{liste:any[], katalogName:string|null, fehler:string|null}}
 */
export function rollenAutoUmstellung(opts) {
  try {
    const r = stelleRollenUm(store, opts.engine, { projektId: opts.projektId });
    if (r.liste.length && !opts.still) zeigeUmstellungen(r.liste, { katalogName: r.katalogName, katalog: r.katalog, anlass: opts.anlass });
    return { liste: r.liste, katalogName: r.katalogName, fehler: null };
  } catch (e) {
    return { liste: [], katalogName: null, fehler: (e && e.message) || String(e) };
  }
}

// ---------- Regelstand: betroffene Wände benennen und neu berechnen (Felix Bauroth 11.12.2026) ----------
// Die Prüfung selbst (rein, Speicher hereingereicht) liegt in sembla-regelstand.js; hier steht nur
// die Rückfrage dazu. Der Dialog SCHREIBT NICHTS — er liefert die Entscheidung des Nutzers, und
// der Aufrufer rechnet mit `regelstandAnwenden` neu.

/** Gibt es nach der Neuberechnung etwas NEU zu prüfen ([P-25])? */
function _neuZuPruefen(p) {
  return !!p && (p.ungueltig.length + p.neuHinweise.length + p.neuFehler.length) > 0;
}

/** [P-25] je Wand: was danach neu zu prüfen ist und welche Vermerke gültig bleiben. */
function _pruefBlock(p) {
  if (!p) return "";
  const z = [];
  for (const t of p.neuFehler) z.push('<li class="sbr-alt">⚠ neu nicht baubar: ' + esc(t) + "</li>");
  for (const t of p.ungueltig) z.push('<li class="sbr-alt">⚠ Prüfvermerk: ' + esc(t) + "</li>");
  for (const t of p.neuHinweise) z.push('<li class="sbr-alt">⚠ neuer Prüfhinweis: ' + esc(t) + "</li>");
  return (z.length ? '<div style="margin:6px 0 0"><b>Danach neu zu prüfen</b><ul style="margin:2px 0 0 18px;padding:0">'
      + z.join("") + "</ul></div>" : "")
    + (p.gueltig.length ? '<div class="sbr-lead" style="margin:4px 0 0">Prüfvermerke bleiben gültig: '
      + esc(p.gueltig.join("; ")) + "</div>" : "");
}

/** Texte je Anlass: Titel, Knopf „neu berechnen", Knopf „ohne" (null = kein solcher Knopf). */
const RS_ANLASS = {
  start: { titel: "Regeländerungen erkannt – Projekt neu berechnen?",
    neu: "Alle betroffenen Wände neu berechnen und speichern", ohne: "Nicht jetzt" },
  import: { titel: "Importierte Wände weichen vom aktuellen Regelstand ab",
    neu: "Alle betroffenen Wände neu berechnen und speichern", ohne: "Gespeicherten Stand behalten" },
  export: { titel: "Vor dem Export: Wände weichen vom aktuellen Regelstand ab",
    neu: "Neu berechnen, speichern und exportieren", ohne: "Ohne Neuberechnung exportieren",
    abbruch: "Export abbrechen" },
};

/**
 * Die betroffenen Wände zeigen und fragen, ob sie neu berechnet und gespeichert werden.
 * @param {any} befund Ergebnis von `pruefeRegelstand`
 * @param {{anlass?:"start"|"import"|"export"}} [opts]
 * @returns {Promise<"neu"|"ohne"|"abbruch">}
 */
export function frageRegelstand(befund, opts = {}) {
  if (typeof document === "undefined" || !befund || !befund.waende || !befund.waende.length) return Promise.resolve("ohne");
  stilEinhaengen();
  AX.stilEinhaengen();
  const t = RS_ANLASS[opts.anlass || "start"] || RS_ANLASS.start;
  const n = befund.waende.length;
  const manuell = befund.waende.some((w) => w.manuell.geaendert.length || _neuZuPruefen(w.pruefung));
  const wand = (w) => '<div class="sbr-pos"><b>' + esc(w.wandName) + "</b>"
    + '<ul style="margin:4px 0 0 18px;padding:0">'
    + w.aenderungen.map((a) => "<li>" + esc(a) + "</li>").join("")
    + w.manuell.geaendert.map((a) => '<li class="sbr-alt">⚠ ' + esc(a) + "</li>").join("")
    + "</ul>"
    + _pruefBlock(w.pruefung)
    + (w.manuell.erhalten.length ? '<div class="sbr-lead" style="margin:4px 0 0">Manuell, bleibt erhalten: '
      + esc(w.manuell.erhalten.join(", ")) + "</div>" : "")
    + "</div>";
  const ovl = document.createElement("div");
  ovl.className = "sbr-ovl";
  ovl.innerHTML = '<div class="sbr-box">'
    + "<h2>" + esc(t.titel) + "</h2>"
    + '<p class="sbr-lead">' + n + (n === 1 ? " Wand" : " Wände") + " im Projekt „" + esc(befund.projektName || "")
    + "“ " + (n === 1 ? "weicht" : "weichen") + " vom aktuellen Regelstand ab: gespeichert ist ein älterer "
    + "Rechenstand als der, den Modul 1 mit „Auslegen“ heute liefern würde. Neu berechnen speichert je Wand "
    + "den aktuellen Stand (wie „Auslegen“ in Modul 1); manuelle Eingaben werden übernommen."
    + (manuell ? " <b>Mit ⚠ markiert: manuelle Eingaben, die sich dabei ändern oder nicht mehr greifen, "
      + "und was danach neu zu prüfen ist (Prüfvermerke [P-25], neue Hinweise und Befunde).</b>" : "")
    + "</p>"
    + befund.waende.map(wand).join("")
    + (befund.nichtGeprueft && befund.nichtGeprueft.length
      ? '<p class="sbr-lead">Nicht prüfbar: ' + esc(befund.nichtGeprueft.map((x) => x.wandName + " (" + x.text + ")").join("; ")) + "</p>" : "")
    + '<div class="sbr-fuss"><span class="sbr-hin">'
    + (opts.anlass === "export" ? "Ohne Neuberechnung benennt der Export die veralteten Wände (Hinweisdatei im ZIP)."
      : "Später jederzeit über den Hinweis in Modul 0.") + "</span>"
    + (t.abbruch ? '<button type="button" data-wahl="abbruch">' + esc(t.abbruch) + "</button>" : "")
    + '<button type="button" data-wahl="ohne">' + esc(t.ohne) + "</button>"
    + '<button type="button" data-wahl="neu" class="sbr-prim">' + esc(t.neu) + "</button>"
    + "</div></div>";
  document.body.appendChild(ovl);
  return new Promise((resolve) => {
    let fertig = false;
    const zu = (wahl) => { if (fertig) return; fertig = true; ovl.remove(); dlg.schliesse(); resolve(wahl); };
    // Escape/Hintergrund = die vorsichtige Wahl: beim Export abbrechen, sonst „nicht jetzt" — nie neu rechnen.
    const vorsicht = t.abbruch ? "abbruch" : "ohne";
    const dlg = AX.modalDialog({ overlay: ovl, name: t.titel, abbruch: () => zu(vorsicht),
      erstFokus: () => ovl.querySelector('[data-wahl="neu"]') });
    ovl.addEventListener("click", (ev) => {
      const b = /** @type {any} */ (ev.target).closest ? /** @type {any} */ (ev.target).closest("button[data-wahl]") : null;
      if (b) zu(b.dataset.wahl);
      else if (ev.target === ovl) zu(vorsicht);
    });
    dlg.oeffne();
  });
}
