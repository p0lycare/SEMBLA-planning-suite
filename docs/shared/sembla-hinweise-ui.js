/**
 * Bedienabschnitt „Hinweise“ (T93, Felix Bauroth 16.12.2026) — die Texte der Hinweise-Kästen
 * im Wandmontageplan und im Positionsplan des neuen Planlayouts (Planmappen-PDF).
 *
 * Gespeichert am PROJEKT (`mappe.projekt.hinweise`, über `store.setzeProjektHinweise`) — gilt für
 * alle Wände und Geschosse. Nicht gesetzt ⇒ Vorlage (`HINWEISE_VORLAGE`), so wirken spätere
 * Vorlagenänderungen auf bestehende Projekte weiter. Formatierung: einfaches Markdown (jede
 * Zeile ein Absatz, `**fett**`, Leerzeile = Absatzabstand). Die Zeile „Nenn-Vorspannung … kN.“
 * hängt wandabhängig automatisch an (ausgegraut angezeigt, per Häkchen abschaltbar).
 *
 * Eingebunden in Modul 7 (zeichnung.html, unter „Plankopf“) und Modul 9 (lageplan.html) —
 * EIN Baustein, zwei Bedienorte, eine Quelle.
 */

import { HINWEISE_VORLAGE, hinweiseAbgeschnitten, vorspannungZeile } from "./sembla-planlayout.js";

const ARTEN = [
  { art: "wand", titel: "Wandmontageplan" },
  { art: "positionsplan", titel: "Positionsplan" },
];

/**
 * Abschnitt in `wurzel` aufbauen.
 * @param {HTMLElement} wurzel
 * @param {{store:any,
 *   ziel:() => ({ok:boolean, projektId?:string|null, projekt?:string, grund?:string}),
 *   wand?:() => any, nachSpeichern?:() => void, praefix?:string}} o
 * @returns {{aktualisiere:() => void}}
 */
export function hinweisePanel(wurzel, o) {
  const px = o.praefix || "hw";
  const id = (s) => `${px}-${s}`;
  wurzel.innerHTML = `<h2>Hinweise</h2>
    <div class="hint" id="${id("status")}">–</div>`
    + ARTEN.map(({ art, titel }) => `
    <label class="feld" for="${id(art)}" style="margin-top:8px">${titel}</label>
    <textarea id="${id(art)}" rows="${art === "wand" ? 7 : 6}" spellcheck="true"
      style="width:100%;box-sizing:border-box;font:inherit;font-size:12.5px;resize:vertical"></textarea>`
      + (art === "wand" ? `
    <div id="${id("vs-zeile")}" aria-hidden="true"
      style="margin-top:-3px;padding:2px 6px;border:1px dashed #c8c8c8;border-top:0;color:#9a9a9a;font-size:12.5px;font-style:italic"></div>
    <label class="f" title="Hängt an jedem Wandmontageplan die Nenn-Vorspannung der jeweiligen Wand als letzten Absatz an.">
      <input type="checkbox" id="${id("vs")}"> Nenn-Vorspannung automatisch anhängen</label>` : "")
      + `
    <div style="display:flex;gap:8px;align-items:center;margin-top:4px">
      <button type="button" id="${id(art + "-zurueck")}" style="flex:0 0 auto;padding:4px 8px"
        title="Stellt die Vorlage für diesen Kasten wieder her.">Zurücksetzen</button>
      <span class="hint" id="${id(art + "-stand")}"></span>
    </div>
    <div class="hint" id="${id(art + "-warn")}" style="color:#b3261e" role="status"></div>`).join("")
    + `
    <div class="hint" style="margin-top:6px">Gilt für das <b>ganze Projekt</b> (alle Wände und Geschosse),
      im Planmappen-PDF (Export in „Start“, neues Planlayout). Jede Zeile ist ein Absatz,
      <b>**Text**</b> wird fett, eine Leerzeile gibt Abstand. Leeres Feld ⇒ leerer Kasten.</div>
    <div class="hint" id="${id("msg")}"></div>`;
  const $ = (s) => /** @type {any} */ (wurzel.querySelector("#" + id(s)));

  /** @type {Record<string, any>} */
  let H = {};
  let Z = { ok: false };

  const wand = () => (o.wand ? o.wand() : null);
  const melde = (t) => { $("msg").textContent = t || ""; };

  /** Warnung „passt nicht“ für den aktuellen Inhalt des Felds (auch beim Tippen). */
  function warnung(art) {
    const probe = { ...H, [art]: $(art).value };
    const ab = hinweiseAbgeschnitten(art, probe, wand());
    $(art + "-warn").textContent = ab
      ? "Der Text passt nicht in den Kasten — auf dem Blatt wird er abgeschnitten." : "";
  }

  function vsZeile() {
    const z = vorspannungZeile(wand());
    const an = H.vorspannung !== false;
    $("vs").checked = an;
    $("vs-zeile").style.display = an ? "" : "none";
    $("vs-zeile").textContent = z
      ? z + " (automatisch, je Wand)"
      : "Nenn-Vorspannung … kN. (automatisch, Wert der jeweiligen Wand)";
  }

  function aktualisiere() {
    Z = o.ziel();
    try { H = Z.ok || Z.projektId ? o.store.projektHinweise(Z.projektId || undefined) : {}; }
    catch { H = {}; }
    $("status").textContent = Z.ok
      ? `Gepflegt am Projekt „${Z.projekt}“ — gilt für alle Wände und Geschosse.`
      : (Z.grund || "Kein Projekt — hier wird nichts gespeichert.");
    for (const { art } of ARTEN) {
      const el = $(art);
      el.value = typeof H[art] === "string" ? H[art] : HINWEISE_VORLAGE[art];
      el.readOnly = !Z.ok;
      if (Z.ok) el.removeAttribute("aria-disabled"); else el.setAttribute("aria-disabled", "true");
      $(art + "-zurueck").disabled = !Z.ok || typeof H[art] !== "string";
      $(art + "-stand").textContent = typeof H[art] === "string" ? "eigener Text" : "Vorlage";
      warnung(art);
    }
    $("vs").disabled = !Z.ok;
    vsZeile();
  }

  function speichere(patch, text) {
    Z = o.ziel();
    if (!Z.ok) { melde(Z.grund || "Nicht gespeichert."); aktualisiere(); return; }
    try { o.store.setzeProjektHinweise(patch, Z.projektId || undefined); }
    catch (e) { melde("Nicht gespeichert: " + ((e && e.message) || e)); aktualisiere(); return; }
    aktualisiere();
    melde(text || `Am Projekt „${Z.projekt}“ gespeichert.`);
    if (o.nachSpeichern) o.nachSpeichern();
  }

  for (const { art } of ARTEN) {
    $(art).addEventListener("input", () => warnung(art));
    $(art).addEventListener("change", () => {
      const v = String($(art).value).replace(/\r\n?/g, "\n");
      // Wortgleich mit der Vorlage ⇒ wieder Vorlage (folgt dann künftigen Vorlagenänderungen).
      speichere({ [art]: v === HINWEISE_VORLAGE[art] ? null : v });
    });
    $(art + "-zurueck").addEventListener("click", () =>
      speichere({ [art]: null }, "Vorlage wiederhergestellt."));
  }
  $("vs").addEventListener("change", () => speichere({ vorspannung: !!$("vs").checked }));

  aktualisiere();
  return { aktualisiere };
}
