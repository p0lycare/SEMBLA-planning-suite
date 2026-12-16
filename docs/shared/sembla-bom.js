// @ts-check
/**
 * SEMBLA BOM — Stücklisten-Baustein (Single Source of Truth für Mengen/Positionen).
 *
 * Kanonische Mengenermittlung aus dem Wandelement: Steine aus `courses`,
 * Vorspann-/Anschluss-Mengen aus der Core-BOM (`w.bom`, autoritativ),
 * Sonderlängen aus `tension_columns[].segments`. Fällt bei fehlenden Feldern
 * auf `w.bom` / Defaults zurück (Alt-Bundles).
 *
 * Die Positionsliste ist die BAUSTELLENSTÜCKLISTE ([P-18]/[P-19]): sie nennt, WAS in welcher
 * Menge verbaut wird. Bauteilgleiche Einbaustellen stehen als EINE Position (Kopplungsmutter für
 * Stangenstöße und Fuß), und Sonderzuschnitte tragen nur ihr Fertigmaß — aus welcher
 * Lagerlänge sie geschnitten werden, ist Sache des Einkaufs und wird hier nicht geplant.
 *
 * Für GEWINDESTANGENSTÜCKE — und nur für sie ([P-19]) — gibt es zusätzlich die
 * Einbauteil-Identität: `einbauteile()` liefert je real eingebautem Stück einen Datensatz mit
 * deterministischer ID, Art, Fertigmaß und Wandreferenz. Die Mengen der Stückliste werden
 * daraus AGGREGIERT (nicht daneben gerechnet), und jede Stangenposition führt die IDs ihrer
 * Einzelteile mit. Für Steine, Muttern, Bleche und Dichtstreifen wird KEINE Einzel-ID
 * erfunden — der Rechenkern kennt dort keine Einzelteil-Identität ([P-9]).
 *
 * Boden- und Spannblech oben werden hier aus den realen Platten (`base_plate`/`top_plate`)
 * in getrennte Positionen aufgeteilt ([A-1]). Das BODENBLECH kommt seit #91 als reale
 * Teilliste aus dem Rechenkern (`base_plate.teile`, [A-10]/[A-11]/[A-12]) und steht je
 * Standardlänge bzw. je Sonder-Fertigmaß als eigene Position — abgeleitet, nie nachgerechnet.
 * Das Spannblech oben bleibt eine Modulzählung. `bom.stahlblech_module` bleibt als Aggregat
 * erhalten (Anzahl Bodenblechteile + Module Spannblech oben).
 *
 * Kennt der wirksame Bauteilkatalog BAUGRUPPEN ([P-21]), werden sie hier — und nur hier
 * ([P-23]) — in Einzelteile aufgeloest und merkmalsgleich mit den flachen Positionen
 * desselben Stuecklistenschluessels aggregiert. Die Ausgabe bleibt FLACH ([P-19]), und die
 * ausgewiesene Menge bleibt exakt die des Rechenkerns: die Instanzzahl kommt aus der
 * unveraenderten Core-BOM, und was eine Baugruppe beitraegt, wird der flachen Position
 * zuvor abgezogen.
 *
 * Eigene Datei (shared/-Regel b): mehrere mögliche Nutzer (Modul 4 Stückliste)
 * und eigene Tests (`test-shared.mjs` prüft gegen die Core-BOM). Früher lag der
 * Block in `sembla-shared.js` und wurde per `sync-shared.mjs` in die Tools kopiert —
 * das Bau-/Kopiersystem entfällt im MVP, es gibt nur noch diese eine Betriebskopie.
 *
 * ES-Modul: läuft im Browser (Modul 4 per window.SEMBLA) und in den Node-Tests
 * per `import`. Einheiten: mm (Kern), Ausgabe teils in cm/m (Labels).
 */

// Der EINZIGE Import dieser Datei — und ausdruecklich der RECHENKERN, nicht die Katalog- oder
// Speicherschicht: `wirksameZwischenpunkte()` ist die kanonische Ableitung der Zwischenspannpunkte
// ([A-15]/[A-17]) und damit nach [A-25] die alleinige Mengenquelle fuer Einlegeblech und Mutter.
// Anders als beim Ausgleichsblech ([A-18]) gibt es dafuer KEIN gespeichertes Feld am Wandelement,
// das sich hier bloss auszaehlen liesse — die Punkte werden bei jeder Rechnung frisch abgeleitet.
// Eine Zweitrechnung an dieser Stelle waere genau der Drift, den [P-6] ausschliesst; der Kern
// importiert selbst nichts, es entsteht also kein Zyklus.
import { wirksameZwischenpunkte, wandLagenKanten,
  GRID, BLECH_SPIEL } from "./sembla-core.js";
import { rolle } from "./sembla-katalog.js";

/**
 * Korrekturrunde 6 (Felix 14.12.2026): Bezeichnung eines Steins der Ausgleichslage — der
 * KATALOGNAME der Rolle (`ausgl_i3`/`ausgl_i2`: „Kimmstein i3/i2“) mit der Hoehe in mm:
 * „Kimmstein i3 (Höhe 170 mm)“. Eine Quelle fuer Tool, Modul 4 und Plan-Stueckliste (dort auch
 * fuer den Sonderzuschnitt, ohne Pruefhinweis).
 * @param {"i2"|"i3"} typ @param {number} hoeheMm
 */
export function kimmsteinBezeichnung(typ, hoeheMm) {
  const r = rolle("ausgl_" + typ);
  const name = r ? r.label : "Kimmstein " + typ;
  const h = +hoeheMm;
  return Number.isFinite(h) && h > 0 ? name + " (Höhe " + _semNum(Math.round(h)) + " mm)" : name;
}

/**
 * Korrekturrunde 7 (Felix Bauroth 16.12.2026): Bezeichnung eines SONDERZUSCHNITTS der
 * Ausgleichslage — Produkt bleibt der Kimmstein, das wandabhaengige Sondermass steht dabei:
 * „Kimmstein i3 – Zuschnitt auf 155 mm“. Eine Quelle fuer Tool, Modul 4 und Plan-Stueckliste.
 * Der Pruefhinweis [G-18] steht unveraendert am Wandelement (Modul 1, Pruefvermerke).
 * @param {"i2"|"i3"} typ @param {number} hoeheMm Fertigmass
 */
export function kimmsteinZuschnittBezeichnung(typ, hoeheMm) {
  const r = rolle("ausgl_" + typ);
  const name = r ? r.label : "Kimmstein " + typ;
  const h = +hoeheMm;
  return Number.isFinite(h) && h > 0 ? name + " – Zuschnitt auf " + _semNum(Math.round(h)) + " mm" : name;
}

/** Deutsche Tausendertrennung ohne Nachkommastellen (für Labels). */
function _semNum(n) { return (isFinite(n) ? n : 0).toLocaleString("de-DE"); }

// ------------------------------------------------- Einbauteile (Gewindestangen, [P-19])

/**
 * Klartext der TEILEART in Liste, Datei und Zeichnung — EIN Wortlaut ([P-19]/[D-4]).
 *
 * Genau drei Teilearten (Entscheid 2026-09-14): Standardteil, Sonderteil, Normteil.
 * Das RESTSTUECK ist KEINE eigene Teileart — es ist ein Standardteil aus dem
 * Bauteilkatalog (eigene Rolle `rod_rest`, [Z-6]) und traegt deshalb Label und Symbol
 * des Standardteils. Der interne art-Wert "rest" bleibt bestehen: an ihm haengen die
 * Preisrolle (ART_ROLLE) und die eigene Position mit eigenem Fertigmass.
 * NORMTEIL wird nicht hier vergeben, sondern erst am nach [P-14] aufgeloesten Produkt
 * abgeleitet (Norm-Feld gefuellt, `stuecklistePositionen` in sembla-export.js) — die
 * BOM kennt den Katalogeintrag der Position nicht.
 */
export const ART_LABEL = { standard: "Standardteil", sonder: "Sonderteil", rest: "Standardteil", norm: "Normteil" };

/**
 * Zusätzliches, NICHT-farbliches Unterscheidungszeichen der Teileart ([P-19]): die
 * Kennzeichnung muss im Schwarz-Weiß-Druck vollständig lesbar bleiben, Farbe ist deshalb
 * immer nur redundante Zugabe zu Symbol und Klartext. Das Reststück trägt das
 * Standardteil-Symbol (s. ART_LABEL).
 */
export const ART_SYMBOL = { standard: "■", sonder: "◆", rest: "■", norm: "●" };

/** Verwendungsrolle (= Stücklistenschlüssel) je Stückart — keine zweite Zuordnungsachse. */
const ART_ROLLE = { standard: "rod_std", sonder: "rod_sonder", rest: "rod_rest" };

/**
 * Deterministische Einbauteil-ID eines Gewindestangenstücks ([P-19]).
 *
 * Alle drei Bestandteile sind am gezeichneten Blatt ablesbar: die Spannachse `k` steht in der
 * Strangtabelle, Segment und Stück werden von UNTEN gezählt — genau in der Richtung, in der
 * montiert wird. Damit ist die ID ohne Zusatztabelle in der Zeichnung wiederfindbar, und
 * Liste, Datei und Zeichnung benutzen dieselbe Kennung (kein zweites Schema).
 *
 * Die Achse wird BEWUSST NICHT auf zwei Stellen aufgefüllt: die Zeichnung schreibt sie als
 * `k3`, und eine ID `GS-k03…` wäre auf der Baustelle eine zweite Schreibweise derselben
 * Achse. Eine lexikografische Sortierbarkeit braucht die ID nicht — die Reihenfolge kommt
 * aus der Ableitung (Achse, dann Segment, dann Stück von unten).
 * @param {number} k Spannachse (Rasterindex) @param {number} segment 1-basiert von unten
 * @param {number} stueck 1-basiert von unten
 */
export function einbauteilId(k, segment, stueck) {
  return "GS-k" + k + "." + segment + "." + stueck;
}

// ------------------------------------------- Gewindestangen-Baugruppen (T10, Felix 13.12.2026)
//
// Die Gewindestangen kommen als VORMONTIERTE BAUGRUPPEN auf die Baustelle, je POSITION in der
// Spannachse (Segment) ein Typ:
//   „Gewindestange Unten“ — unterstes Stück, l = 1050 + Kopplungsmutter
//   „Gewindestange Mitte“ — Stücke dazwischen, l = 1050 + Kopplungsmutter + Mutter M10 DIN 934
//                           des Zwischenspannpunkts (das Einlegeblech darunter ist LOSE, s. u.)
//   „Gewindestange Oben“  — oberstes Stück unter dem Spannstück, l = 820 + Kopplungsmutter;
//                           kürzer bei Ausgleichslage oder unter Durchbrüchen (Sonderzuschnitt)
//   „Spannstück“          — darüber als letztes Stück (l = 100, Katalogrolle `rod_rest`)
//
// REGEL (Vorschlag T10, an Felix zur Bestätigung): Der TYP folgt allein der Position im Segment
// (unterstes Stück = unten, oberstes Stück unter dem Spannstück = oben, dazwischen = Mitte; ein
// EINZIGES Stück ist „oben“). Die AUSSTATTUNG folgt dem, was dort real verbaut ist — sie wird
// nicht dem Typ zuliebe erfunden oder weggelassen:
//   - Kopplungsmutter: an jedem Stück, über dem in diesem Segment ein weiteres Stück sitzt
//     (Summe = `bom.verbindungsmuttern` des Rechenkerns, Σ(Stücke − 1)). Die Kopplungsmutter am
//     unteren Spannblech (Fuß) gehört keiner Baugruppe an und bleibt eigene Position.
//   - Mutter des Zwischenspannpunkts: an dem Stück, auf dessen Länge der Zwischenspannpunkt des
//     Rechenkerns liegt ([A-15], `wirksameZwischenpunkte`). Ein Punkt genau auf einem Stoß (nur
//     bei Konflikten möglich, [Z-7] sperrt das sonst) bleibt keiner Baugruppe zugeordnet.
//   - Einlegeblech (Felix Bauroth 16.12.2026): NICHT an der Stange vormontiert — es wird auf der
//     Baustelle eingelegt und steht als eigene, lose Position direkt hinter den Gewindestangen.
//     Das Feld `einlegeblech` eines Stücks heißt aus Bestandsgründen weiter so, zählt aber die
//     Zwischenspannpunkte auf diesem Stück = die daran vormontierten MUTTERN.
// Runde 3 (Felix Bauroth 13.12.2026): Schreibweise „Gewindestange Unten / Mitte / Oben“ (alle drei
// groß, einheitlich). Der Name nennt die vormontierten Teile, die WIRKLICH an der Stange sitzen
// („… mit Kopplungsmutter und Mutter (vormontiert)“, seit 16.12.2026 ohne Einlegeblech) —
// Fehlendes wird NIE genannt (kein „ohne Mutter“). Unterschiedliche Ausstattung bildet weiter eigene Positionen; die
// Mengen von Kopplungsmutter, Einlegeblech und Mutter bleiben exakt die des Rechenkerns (keine
// Doppelzählung, nichts erfunden). Sonderfälle der Einlegeblech-Lage (Wände < 2,1 m bzw.
// > 3,4 m) sind für RWA nicht relevant und fachlich offen (später klären).

/** Klartext der Gewindestangen-Typen (T10). */
export const STANGEN_TYP_LABEL = Object.freeze({
  unten: "Gewindestange Unten", mitte: "Gewindestange Mitte", oben: "Gewindestange Oben",
  spannstueck: "Spannstück",
});

/** Kurzform der Typen für Legenden und Verweise („Unten, Mitte“) — Runde 3: alle groß. */
export const STANGEN_TYP_KURZ = Object.freeze({ unten: "Unten", mitte: "Mitte", oben: "Oben" });

/** Wortlaut der vormontierten Teile (Runde 3, eine Stelle für Tool-Stückliste und Plan). */
export const STANGEN_TEIL_TEXT = Object.freeze({
  kopplungsmutter: "Kopplungsmutter", einlegeblech: "Einlegeblech", einlegebleche: "Einlegebleche",
  mutter: "Mutter", muttern: "Muttern", mit: "mit", und: "und", vormontiert: "(vormontiert)",
  sonder: "Sonderzuschnitt",
});

/**
 * Regelaufbau je Typ: Kopplungsmutter ja/nein, Zahl der Zwischenspannpunkte (= vormontierte Muttern;
 * Feldname `einlegeblech` aus Bestandsgründen, T10, Felix 13.12.; Einlegeblech lose seit 16.12.).
 */
export const STANGEN_TYP_REGEL = Object.freeze({
  unten: Object.freeze({ kopplungsmutter: true, einlegeblech: 0 }),
  mitte: Object.freeze({ kopplungsmutter: true, einlegeblech: 1 }),
  oben: Object.freeze({ kopplungsmutter: true, einlegeblech: 0 }),
});

/**
 * Typ je Stück EINES Segments aus der Stückfolge von unten (T10) — die eine Ableitung für
 * Stückliste und Zeichnungen: Spannstück (`rest`) → „spannstueck“; von den übrigen ist das
 * oberste „oben“, das unterste (bei mindestens zwei) „unten“, alle dazwischen „mitte“.
 * @param {string[]} arten Art je Stück von unten (`standard`/`sonder`/`rest`)
 * @returns {Array<"unten"|"mitte"|"oben"|"spannstueck">}
 */
export function stangenTypen(arten) {
  const idx = [];
  arten.forEach((a, i) => { if (a !== "rest") idx.push(i); });
  const n = idx.length;
  return arten.map((a, i) => {
    if (a === "rest") return "spannstueck";
    const j = idx.indexOf(i);
    return j === n - 1 ? "oben" : (j === 0 ? "unten" : "mitte");
  });
}

/**
 * Typ und Ausstattung der Stücke EINES Segments setzen (in place). `seg` ist von unten nach oben
 * geordnet und trägt `z0_mm`/`z1_mm` (reale Einbaulage); `zp` sind die Höhen der
 * Zwischenspannpunkte dieses Segments.
 * @param {Array<any>} seg @param {number[]} zp
 */
function _typUndAusstattung(seg, zp) {
  const typen = stangenTypen(seg.map((t) => t.art));
  for (let i = 0; i < seg.length; i++) {
    const t = seg[i];
    t.typ = typen[i];
    if (t.art === "rest") { t.kopplungsmutter = false; t.einlegeblech = 0; continue; }
    t.kopplungsmutter = i < seg.length - 1;
    t.einlegeblech = zp.filter((z) => z > t.z0_mm + 1e-6 && z < t.z1_mm - 1e-6).length;
  }
}

/**
 * Schlüssel und Bestandteile einer Baugruppen-Position: Typ plus — nur bei Abweichung vom
 * Regelaufbau — die Abweichung im SCHLÜSSEL. Der Schlüssel ist zugleich Teil der Positionskennung
 * ([P-20]: `key@Fertigmaß`) und muss deshalb Typ UND Ausstattung tragen. Die Kürzel `_eb`/
 * `_ohne_eb`/`_eb<n>` bleiben (stabile Positionskennungen), stehen aber seit 16.12.2026 für die
 * vormontierte MUTTER des Zwischenspannpunkts — das Einlegeblech selbst ist lose. Sichtbar wird die
 * Abweichung nicht mehr als „ohne …“, sondern allein über die genannten vormontierten Teile
 * (`teile`, Runde 3). `abweichung` bleibt als Merker (true/false) für die Sortierung.
 * @param {{typ:string,kopplungsmutter:boolean,einlegeblech:number}} t
 */
export function stangenBaugruppe(t) {
  const r = STANGEN_TYP_REGEL[t.typ];
  let key = "gs_" + t.typ;
  let abw = false;
  if (r && t.einlegeblech !== r.einlegeblech) {
    abw = true;
    if (t.einlegeblech === 0) key += "_ohne_eb";
    else if (t.einlegeblech === 1) key += "_eb";
    else key += "_eb" + t.einlegeblech;
  }
  if (r && t.kopplungsmutter !== r.kopplungsmutter) {
    abw = true;
    key += t.kopplungsmutter ? "_km" : "_ohne_km";
  }
  return { key, abweichung: abw, teile: stangenTeile(t) };
}

/**
 * Die vormontierten Teile einer Stange, Reihenfolge wie im Leitfaden: Kopplungsmutter, Mutter
 * des Zwischenspannpunkts. Genannt wird nur, was wirklich dran ist. Das Einlegeblech ist NICHT
 * vormontiert (Felix Bauroth 16.12.2026) und erscheint hier nie.
 * @param {{kopplungsmutter:boolean,einlegeblech:number}} t
 * @returns {string[]}
 */
export function stangenTeile(t) {
  const T = STANGEN_TEIL_TEXT, teile = [];
  if (t.kopplungsmutter) teile.push(T.kopplungsmutter);
  const n = +t.einlegeblech || 0;
  if (n === 1) teile.push(T.mutter);
  else if (n > 1) teile.push(n + " " + T.muttern);
  return teile;
}

/**
 * Bezeichnung einer Gewindestangen-Baugruppe — EIN Wortlaut für die Stückliste im Tool und im
 * Plan (Runde 3, Felix Bauroth 13.12.2026): Typ, Länge, ggf. „Sonderzuschnitt“, dann die
 * vormontierten Teile, die wirklich dran sind: „Gewindestange Mitte 1.050 mm mit Kopplungsmutter
 * und Mutter (vormontiert)“ (Felix 16.12.2026: das Einlegeblech ist lose), „Gewindestange Oben 820 mm mit Kopplungsmutter
 * (vormontiert)“. Ohne vormontiertes Teil endet der Name nach der Länge — nie „ohne …“.
 * @param {{typ:string,art?:string,len_mm:number,kopplungsmutter:boolean,einlegeblech:number}} e
 */
export function stangenBezeichnung(e) {
  const T = STANGEN_TEIL_TEXT;
  const teile = stangenTeile(e);
  const liste = teile.length > 1
    ? teile.slice(0, -1).join(", ") + " " + T.und + " " + teile[teile.length - 1]
    : (teile[0] || "");
  return STANGEN_TYP_LABEL[e.typ] + " " + _semNum(Math.round(e.len_mm)) + " mm"
    + (e.art === "sonder" ? " " + T.sonder : "")
    + (liste ? " " + T.mit + " " + liste + " " + T.vormontiert : "");
}

/**
 * Stücke eines Segments für Alt-Bundles OHNE `stuecke` — dieselbe Ableitung wie bisher
 * (Stangenzahl − 1 Standardlängen plus, falls vorhanden, `letzte_stange_mm` als Sonderlänge).
 * Es wird nichts erfunden: fehlt `letzte_stange_mm`, entsteht auch kein Stück.
 */
function _altStuecke(sg, col, rodFallback) {
  const st = (sg.gewindestangen != null) ? sg.gewindestangen : (col.gewindestangen || 1);
  const arr = [];
  for (let i = 0; i < Math.max(0, st - 1); i++) arr.push({ len_mm: rodFallback, art: "standard" });
  if (sg.letzte_stange_mm != null) arr.push({ len_mm: Math.round(sg.letzte_stange_mm), art: "sonder" });
  return arr;
}

/**
 * KANONISCHE Einbauteilliste der Gewindestangen ([P-19]): je real eingebautem Stück ein
 * Datensatz. Quelle ist ausschliesslich `tension_columns[].segments[].stuecke` ([Z-2]/[Z-3]/
 * [Z-6]) — es wird nichts nachgerechnet, nichts gespeichert und keine zweite Stückableitung
 * geführt. `semblaBom()` aggregiert seine Stangenmengen aus GENAU dieser Liste, damit
 * Einzelteil und Menge nicht auseinanderlaufen können.
 *
 * Ein VORHANDENES, aber LEERES `stuecke` ist ein gemeldeter Zuschnittkonflikt ([Z-6]:
 * `reststueck_zu_lang`/`kein_ausgangsprodukt`): dieses Segment hat KEIN Einbauteil, und es
 * wird auch keines ersatzweise gebildet ([P-6]/[P-9]).
 *
 * @param {any} w Wandelement
 * @returns {Array<{id:string,kategorie:string,rolle:string,art:"standard"|"sonder"|"rest",
 *   fertigmass_mm:number,wand:string,k:number,segment:number,stueck:number,
 *   z0_mm:number,z1_mm:number}>}
 */
export function einbauteile(w) {
  const out = [];
  const rodFallback = (w && w.rod_mm) || 1100;
  const wand = wandReferenz(w);
  // T10 Baugruppen (Felix Bauroth 13.12.2026): die Zwischenspannpunkte des Rechenkerns, um je
  // Stueck festzustellen, ob die Mutter des Zwischenspannpunkts auf IHM sitzt (s. `_typUndAusstattung`).
  const zpAlle = wirksameZwischenpunkte(w);
  for (const col of ((w && w.tension_columns) || [])) {
    const segs = col.segments || [];
    for (let si = 0; si < segs.length; si++) {
      const sg = segs[si];
      const roh = Array.isArray(sg.stuecke) ? sg.stuecke : _altStuecke(sg, col, rodFallback);
      // #128/[A-19]: die Einbaulage beginnt am realen STANGENBEGINN — am Bodenblech eine
      // halbe Kopplungsmutterhoehe (Fussoffset #92) ueber dem Segmentfuss. Dieselbe Weiche
      // wie in den zeichnenden Lesern (`_fussOffset` in sembla-montage.js); ohne gefuehrtes
      // Katalogmass ist der Offset 0 und alles bleibt bit-genau.
      const au = sg.anker_unten || (sg.z0_mm === 0 ? "bodenblech" : "spannplatte");
      const fo = au === "bodenblech" ? ((w.prestress && w.prestress.rod_fuss_offset_mm) || 0) : 0;
      let z = (+sg.z0_mm || 0) + fo;
      const zpSeg = zpAlle.filter((p) => p.k === col.k && p.x_mm === col.x_mm
        && p.z0_mm === sg.z0_mm && p.z1_mm === sg.z1_mm).map((p) => p.z_mm);
      const seg = [];
      for (let i = 0; i < roh.length; i++) {
        const s = roh[i];
        const len = Math.round(s.len_mm);
        // Unbekannte/fehlende Art gilt als Standardlänge — dieselbe Festlegung wie in
        // `stueckFarbe()` (sembla-montage.js), damit nirgends eine Art erfunden wird.
        const art = (s.art === "rest" || s.art === "sonder") ? s.art : "standard";
        seg.push({
          id: einbauteilId(col.k, si + 1, i + 1),
          kategorie: "gewindestange", rolle: ART_ROLLE[art], art,
          fertigmass_mm: len, wand, k: col.k, segment: si + 1, stueck: i + 1,
          z0_mm: z, z1_mm: z + len,
        });
        z += len;
      }
      _typUndAusstattung(seg, zpSeg);
      out.push(...seg);
    }
  }
  return out;
}

/**
 * Wandreferenz jeder Stücklistenzeile ([P-19]): der Name des WANDELEMENTS selbst. Bewusst
 * nicht die Speicher-/Mappen-Kennung — die lebt ausserhalb des Wandelements und wäre eine
 * zweite Identität ([P-1]). Eine projektweite Wandnummer gibt es (noch) nicht und wird
 * deshalb nicht erfunden.
 * @param {any} w
 */
export function wandReferenz(w) { return (w && w.name) || "Wandelement"; }

/**
 * Kanonische Mengen aus dem Wandelement.
 * @param {any} w Wandelement
 */
export function semblaBom(w) {
  const bom = w.bom || {};
  // #136 Die obere AUSGLEICHSLAGE traegt nicht die regulaeren 200-mm-Steine, sondern Steine mit
  // der REALEN Resthoehe ([G-13]/[G-15]) — fachlich andere Bauteile. Gezaehlt wird deshalb
  // GETRENNT, und zwar aus DERSELBEN einen Quelle (den Lagen des Wandelements): reguläre Steine,
  // katalogisierte Kimmsteine ([G-16]) und Sonderzuschnitte ([G-17]). Kein Stein zaehlt in
  // zwei Toepfe — jeder wird genau einmal betrachtet. Welcher Kimmstein ein
  // Sonderzuschnitt ist, entscheidet ALLEIN der Rechenkern (`stones[].sonder`); hier wird das
  // GELESEN und nicht nachgerechnet ([P-6]) — diese Datei kennt den Katalog nicht.
  let i2 = 0, i3 = 0, haveStones = false;
  const ag = { i2: 0, i3: 0, i2_sonder: 0, i3_sonder: 0 };
  let agHoehe = null;
  for (const c of (w.courses || [])) {
    const istAusgleich = c && c.ausgleich === true;
    for (const st of c.stones) {
      haveStones = true;
      if (st.type !== "i2" && st.type !== "i3") continue;
      if (istAusgleich) {
        agHoehe = +c.hoehe_mm;
        ag[st.type + (st.sonder === true ? "_sonder" : "")] += 1;
      } else if (st.type === "i2") i2++;
      else i3++;
    }
  }
  if (!haveStones) { i2 = bom.i2 || 0; i3 = bom.i3 || 0; }

  // --- Gewindestangen: KANONISCH aus den Einbauteilen ([Z-2]/[Z-3]/[P-19]) ---------------
  // `einbauteile()` liest allein `segments[].stuecke` (Core) und ist damit die EINZIGE
  // Stückableitung; hier wird sie nur noch nach REALER Länge gruppiert, damit die Stückliste je
  // Standardlänge genau eine Position hat und [P-14] eindeutig greift. Die IDs der Einzelteile
  // reisen mit der Gruppe mit ([P-19]): aggregiert wird die Menge, nicht die Identität.
  // Alt-Bundles ohne `stuecke` behandelt `einbauteile()` mit der früheren Ableitung
  // (Stangen − 1 Standard, letztes Stück als Sonderlänge) — dieselbe Gesamtzahl wie bisher.
  const rodFallback = (w.rod_mm || 1100);
  const teile = einbauteile(w);
  let haveSeg = false, haveStuecke = false;
  for (const col of (w.tension_columns || [])) for (const sg of (col.segments || [])) {
    haveSeg = true;
    if (Array.isArray(sg.stuecke) && sg.stuecke.length) haveStuecke = true;
  }
  const stdMap = new Map(), sonderMap = new Map(), restMap = new Map();
  for (const t of teile) {
    // [Z-6] Das Reststueck ist ein EIGENES Katalogprodukt (eigene Rolle `rod_rest`) und damit
    // eine eigene Position — es darf nicht unter den Standardlaengen verschwinden, sonst waere
    // die Preisauflösung wieder mehrdeutig. [P-18] Sonderzuschnitte werden allein nach
    // FERTIGMASS gruppiert; das Ausgangsmaß ist Beschaffungssache und spannt keine Position auf.
    const m = t.art === "rest" ? restMap : (t.art === "sonder" ? sonderMap : stdMap);
    const key = String(t.fertigmass_mm);
    const e = m.get(key) || { len_mm: t.fertigmass_mm, anzahl: 0, ids: [] };
    e.anzahl++; e.ids.push(t.id);
    m.set(key, e);
  }
  // T10 Baugruppen: dieselben Einbauteile, gruppiert nach Typ + Ausstattung + Art + Fertigmass.
  // Reihenfolge: unten, Mitte, oben (je Typ die Regelausfuehrung zuerst), darin laengste zuerst.
  const bgMap = new Map();
  const TYP_RANG = { unten: 0, mitte: 1, oben: 2 };
  let kmInBaugruppen = 0, ebInBaugruppen = 0;
  for (const t of teile) {
    if (t.art === "rest" || !t.typ) continue;
    const bg = stangenBaugruppe(t);
    kmInBaugruppen += t.kopplungsmutter ? 1 : 0;
    ebInBaugruppen += t.einlegeblech || 0;
    const k = bg.key + "|" + t.art + "|" + t.fertigmass_mm;
    const e = bgMap.get(k) || { key: bg.key, typ: t.typ, art: t.art, len_mm: t.fertigmass_mm,
      kopplungsmutter: t.kopplungsmutter, einlegeblech: t.einlegeblech,
      abweichung: bg.abweichung, teile: bg.teile, anzahl: 0, ids: [] };
    e.anzahl++; e.ids.push(t.id);
    bgMap.set(k, e);
  }
  const stangenBaugruppen = [...bgMap.values()].sort((a, b) =>
    (TYP_RANG[a.typ] - TYP_RANG[b.typ]) || (a.abweichung ? 1 : 0) - (b.abweichung ? 1 : 0)
    || (a.art === b.art ? 0 : (a.art === "standard" ? -1 : 1)) || b.len_mm - a.len_mm
    || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const stangenStd = [...stdMap.values()].sort((a, b) => b.len_mm - a.len_mm);
  const stangenSonder = [...sonderMap.values()].sort((a, b) => a.len_mm - b.len_mm);
  const stangenRest = [...restMap.values()].sort((a, b) => b.len_mm - a.len_mm);
  const sonderList = stangenSonder.map(x => ({ len_mm: x.len_mm, anzahl: x.anzahl }));
  let rodStd = stangenStd.reduce((a, x) => a + x.anzahl, 0);
  let rodSonder = stangenSonder.reduce((a, x) => a + x.anzahl, 0);
  const rodRest = stangenRest.reduce((a, x) => a + x.anzahl, 0);
  let gesamt = rodStd + rodSonder + rodRest;
  if (!haveSeg) { gesamt = bom.gewindestangen || 0; rodStd = gesamt; rodSonder = 0; }

  // Anschluss & Bleche aus Core-BOM (autoritativ); Fallbacks für Alt-Bundles ohne diese Felder
  const num = (v, d) => (v != null ? v : d);
  const verbSplice   = num(bom.verbindungsmuttern, rodStd);
  const senkkopf     = num(bom.senkkopfschrauben, 0);
  const kopplBasis   = num(bom.kopplungsmuttern_basis, senkkopf);
  const spannplatten = num(bom.spannplatten, bom.stahlplatten || 0);
  const spannmuttern = num(bom.spannmuttern, 0);
  const blechModule  = num(bom.stahlblech_module, 0);
  const blechMm      = num(bom.stahlblech_mm, 0);
  // [A-1] KEIN Default: die Blechdicke ist ein Katalogmass. Fehlt sie, bleibt sie null und
  // die Positionen weisen sie als offen aus — eine geratene Zahl waere eine erfundene Angabe.
  const blechDicke   = num(bom.stahlblech_dicke_mm, null);
  const stossfugen   = num(bom.stossfugen, 0);
  const dichtMm      = num(bom.dichtstreifen_mm, stossfugen * 200);

  // [A-18]/[A-20]…[A-23] Ausgleichsbleche unter dem Bodenblech: je Ausgleichspunkt genau EIN
  // Blech. Quelle ist ausschliesslich die vom Rechenkern gerechnete Punktliste
  // (`wandelement.ausgleichspunkte`) — die Menge ist deren LAENGE und wird hier nie
  // nachgerechnet. Eine Ersatzrechnung aus der Wandlaenge (3 je Meter) waere eine zweite
  // Mengenquelle neben dem Kern und damit genau der Drift, den [P-6] ausschliesst; sie steht
  // deshalb ausdruecklich nicht hier. Fehlt das Feld (Altbestand, gespeichertes Wandelement vor
  // #96), ist die Menge 0 — es wird keine Punktzahl erfunden ([P-9]).
  const ausgleichspunkte = Array.isArray(w.ausgleichspunkte) ? w.ausgleichspunkte.length : 0;

  // [A-25] Zwischenspannpunkte: je wirksamem Punkt genau EIN Einlegeblech ([A-14]) und genau
  // EINE Mutter von oben ([A-16]). Quelle ist ausschliesslich `wirksameZwischenpunkte()` des
  // Rechenkerns — sie zaehlt je (Spannachse, Hoehe) einen Punkt, also genau je real
  // eingebautem Blech. Hier wird davon NICHTS nachgerechnet: keine Segment-, Lagen- oder
  // Hoehenarithmetik, kein Ersatz aus Wandhoehe oder Segmentzahl ([P-6]). Ein Wandelement ohne
  // Zwischenspannpunkte — Altbestand ohne `tension_columns`, ein ausdruecklich leerer Override
  // nach [A-17] oder durchweg einlagige Segmente — liefert die Menge 0 statt einer geratenen
  // Zahl ([P-9]); den Leerfall entscheidet der Kern selbst, nicht diese Datei.
  const zwischenpunkte = wirksameZwischenpunkte(w).length;

  // [P-24]/[A-26] Deckenanschluss: je Anschlusspunkt genau EINE Baugruppe „Deckenanschluss".
  // Quelle ist ausschliesslich die vom Rechenkern gerechnete Punktliste
  // (`wandelement.deckenanschlusspunkte`) — die Menge ist deren LAENGE und wird hier nie
  // nachgerechnet. Eine Ersatzrechnung aus den Achsabstaenden (1125-mm-Regel, [A-26]) waere
  // eine zweite Mengenquelle neben dem Kern und damit genau der Drift, den [P-6] ausschliesst;
  // sie steht deshalb ausdruecklich nicht hier. Fehlt das Feld (Altbestand, gespeichertes
  // Wandelement vor #95), ist die Menge 0 — es wird keine Punktzahl erfunden ([P-9]).
  const deckenanschlusspunkte = Array.isArray(w.deckenanschlusspunkte)
    ? w.deckenanschlusspunkte.length : 0;
  // [P-24] Die beiden oberen Ausfuehrungen SCHLIESSEN EINANDER AUS: an einer Achse steht
  // entweder der Wandabschluss ODER der Deckenanschluss. Der Rechenkern zaehlt an beiden
  // dieselbe Spannplatte (`spannplatten`) — die Zahl der WANDABSCHLUESSE ist deshalb die der
  // Spannplatten ABZUEGLICH der Anschlusspunkte. Ohne diesen Abzug traege eine Achse mit
  // Deckenanschluss beide Baugruppen und waere doppelt gezaehlt.
  //
  // Nach unten begrenzt auf 0, und die Spannplattenmenge selbst bleibt UNANGETASTET: fuehrt
  // eine Wand mehr Anschlusspunkte als Spannplatten — eine Wand mit SPANNBLECH OBEN etwa hat oben
  // gar keine Platte, traegt nach [A-26] aber trotzdem Anschlusspunkte —, wird hier keine
  // Platte erfunden und keine weggerechnet. Die Baugruppe fordert dann mehr, als der
  // Rechenkern fuehrt, und genau das meldet die Aufloesung benannt ([P-9]).
  const wandabschluesse = Math.max(0, spannplatten - deckenanschlusspunkte);

  // Boden- und Spannblech oben sind PHYSISCH GETRENNTE Bauteile ([A-1]) und werden hier — in der
  // gemeinsamen Ausgabeschicht — aus den REAL vorhandenen Platten des Wandelements getrennt.
  // Der Rechenkern bleibt unveraendert; er fuehrt `base_plate`/`top_plate` (je mit `module`)
  // bereits einzeln und aggregiert sie nur in `bom.stahlblech_module`. Fehlen die Platten
  // (Alt-Bundle), wird das Bodenblech aus Wandlaenge/Modullaenge nachgerechnet und der Rest
  // dem Spannblech oben zugeordnet — die SUMME bleibt in jedem Fall die Core-Gesamtzahl, es kann
  // also weder eine Doppelzaehlung noch eine Fehlmenge entstehen.
  const blechModulMm = (w.prestress && +w.prestress.blech_mm > 0) ? +w.prestress.blech_mm : 1000;
  const bpModule = (w.base_plate && Number.isFinite(+w.base_plate.module)) ? +w.base_plate.module : null;
  const blechBoden = bpModule != null
    ? bpModule
    : Math.min(blechModule, Math.ceil((w.length_mm || 0) / blechModulMm));
  // [A-10]/[A-12] Bodenblech-TEILE: der Rechenkern fuehrt die realen Bleche je Wand
  // (`base_plate.teile` mit Rastermass und Bauteilmass). Hier wird NUR abgeleitet: gleiche
  // Teile werden zu je einer Position gefaltet — je Standardlaenge eine, je Sonder-Fertigmass
  // eine. Fehlt die Teilliste (Alt-Bundle, gespeichertes Wandelement vor #91), bleibt es bei
  // der bisherigen EINEN Position aus der Modulzahl; es wird nichts nachgerechnet und nichts
  // erfunden.
  //
  // [A-28]/[A-29]/#138 Manuell ausgesparte 125-mm-Rasterfelder erzeugen hier ausdruecklich
  // KEINE Position und KEINE Menge: gezaehlt werden allein die REAL gerechneten Teile aus
  // `base_plate.teile` und — fuer die laufende Laenge — `bom.stahlblech_mm`, das der Core schon
  // ohne die ausgesparten Bereiche fuehrt. Die Luecken (`base_plate.aussparungen`) werden hier
  // bewusst NICHT gelesen: eine Menge daraus abzuleiten hiesse, die Zerlegung ein zweites Mal
  // zu rechnen ([P-6]). Der Rueckfall aus Wandlaenge/Modullaenge greift nur fuer Alt-Bundles
  // ohne `base_plate` — die fuehren auch keine Aussparungen, es kann dort also keine
  // ausgesparte Laenge mitgezaehlt werden.
  const bpTeile = (w.base_plate && Array.isArray(w.base_plate.teile)) ? w.base_plate.teile : null;
  let blechBodenTeile = null;
  if (bpTeile) {
    const grp = new Map();
    for (const t of bpTeile) {
      const art = t.art === "sonder" ? "sonder" : "standard";
      const raster = +t.raster_mm, bauteil = +t.bauteil_mm;
      const k = art + "@" + raster;
      if (!grp.has(k)) grp.set(k, { art, raster_mm: raster, bauteil_mm: bauteil, anzahl: 0 });
      grp.get(k).anzahl += 1;
    }
    // Deterministische Reihenfolge: Standardlaengen absteigend, danach die Sonderzuschnitte.
    blechBodenTeile = [...grp.values()].sort((a, b2) =>
      (a.art === b2.art ? b2.raster_mm - a.raster_mm : (a.art === "standard" ? -1 : 1)));
  }
  // Baugruppe Abdeckblech (T81, Felix 16.12.2026): EINE Ableitung `abdeckblechBelegung` —
  // je Standardlaenge eine Position (ein Sonderzuschnitt zaehlt als das naechstgroessere
  // Standardblech, aus dem er zugeschnitten wird), die Bohrschrauben = tatsaechlich gesetzte
  // Schrauben beider Seiten, ohne Puffer.
  const abBel = abdeckblechBelegung(w);
  let abdeckbleche = null;
  if (abBel) {
    const grp = new Map();
    for (const t of abBel.bleche) {
      if (!grp.has(t.std_mm)) grp.set(t.std_mm, { art: "standard", raster_mm: t.std_mm,
        bauteil_mm: t.std_mm - BLECH_SPIEL, anzahl: 0 });
      grp.get(t.std_mm).anzahl += 1;
    }
    abdeckbleche = [...grp.values()].sort((a, b2) => b2.raster_mm - a.raster_mm);
  }
  const abdeckSchrauben = abBel ? abBel.schrauben_gesamt : 0;
  const blechKopf = ("top_plate" in (w || {}))
    ? ((w.top_plate && Number.isFinite(+w.top_plate.module)) ? +w.top_plate.module : 0)
    : Math.max(0, blechModule - blechBoden);

  return { i2, i3,
           // #136 Ausgleichslage: Menge je Steintyp, getrennt nach Katalogstein und
           // Sonderzuschnitt, dazu ihre REALE Hoehe (das Fertigmass beider Positionen).
           ausgleich_i2: ag.i2, ausgleich_i3: ag.i3,
           ausgleich_i2_sonder: ag.i2_sonder, ausgleich_i3_sonder: ag.i3_sonder,
           ausgleich_hoehe_mm: agHoehe,
           rod_mm: rodFallback, rodStd, rodSonder, rodRest, sonderList,
           stangenStd, stangenSonder, stangenRest, stueckAbleitung: haveStuecke,
           stangenBaugruppen, km_in_baugruppen: kmInBaugruppen, eb_in_baugruppen: ebInBaugruppen,
           einbauteile: teile, wand: wandReferenz(w),
           gewindestangen_gesamt: gesamt, verbindungsmuttern: verbSplice,
           senkkopfschrauben: senkkopf, kopplungsmuttern_basis: kopplBasis,
           spannplatten, spannmuttern,
           stahlblech_module: blechModule, stahlblech_module_boden: blechBoden,
           stahlblech_module_kopf: blechKopf, blech_boden_teile: blechBodenTeile,
           abdeckbleche, abdeckblech_schrauben: abdeckSchrauben,
           stahlblech_mm: blechMm, stahlblech_dicke_mm: blechDicke,
           ausgleichspunkte, zwischenpunkte,
           deckenanschlusspunkte, wandabschluesse,
           stossfugen, dichtstreifen_mm: dichtMm };
}

/**
 * Ist die Wand abgedichtet ([A-6], Issue #71)? Die Entscheidung faellt JE WAND und steht als
 * `wandelement.abdichtung` am Wandelement (kanonische Werte und `normAbdichtung()` in
 * `storage.js`).
 *
 * Hier steht bewusst eine STRIKTE Inline-Pruefung statt eines Imports: `sembla-bom.js` haengt
 * nicht an der localStorage- oder Katalogschicht und soll es nicht tun — der Mengenbaustein
 * liegt HINTER dem Rechenkern und darf nur diesen kennen (s. den einen Import oben).
 * Strikt heisst: NUR der kanonische Wert schaltet die Dichtstreifen ein. Alles
 * andere — fehlendes Feld, Altbestand, Tippfehler — gilt als NICHT abgedichtet. Damit kann
 * ein unbekannter Wert nie stillschweigend Material in die Stueckliste bringen.
 * @param {any} w Wandelement
 */
function _abgedichtet(w) { return !!w && w.abdichtung === "abgedichtet"; }

/**
 * Stossfugendichtung je Wand ([A-6], T10 Felix Bauroth 13.12.2026): die gewaehlte VARIANTE
 * bestimmt die Zeile. Je Variante eine eigene Position mit eigener Verwendungsrolle — damit
 * fuehrt die Gesamtstueckliste die Varianten getrennt, und der Preis haengt am Produkt der
 * Rolle ([P-13]). Wieder STRIKT: nur die kanonischen Werte aus `storage.js`
 * (`ABDICHTUNGEN`) schalten eine Zeile ein. Der Altwert `abgedichtet` (ohne Variante) laeuft
 * unveraendert ueber `dicht_stk`/`dicht` (s. `_abgedichtet`).
 */
export const DICHT_VARIANTEN = Object.freeze({
  einschiebling_8: Object.freeze({ key: "dicht_einschiebling", label: "Stoßfugendichtung – Einschiebling 8 mm" }),
  vlies: Object.freeze({ key: "dicht_vlies", label: "Stoßfugendichtung – Schallschutzstreifen Vlies" }),
});

/** Variante der Stossfugendichtung dieser Wand oder null (keine / Altwert / unbekannt). */
function _dichtVariante(w) {
  const a = w && w.abdichtung;
  return Object.prototype.hasOwnProperty.call(DICHT_VARIANTEN, a) ? DICHT_VARIANTEN[a] : null;
}

// ------------------------------------------- Baugruppe Abdeckblech (Runde 3, Felix 13.12.2026)
//
// Das ABDECKBLECH liegt auf der Steinoberkante, darüber kommen die Spannplatten. Zur Baugruppe
// gehören je Abdeckblech zwei Gipsfaserstreifen gleicher Länge und die Bohrschrauben, mit denen
// die Streifen am Blech sitzen.
//
// AUSSCHLUSS (Runde 4, Felix 13.12.2026): Abdeckblech und SPANNBLECH OBEN schließen sich aus.
// Das Spannblech oben ist eine Eigenschaft der WAND (`prestress.top_connection = "blech"`, Kern:
// `top_plate`) — an einer solchen Wand entfällt die ganze Baugruppe (Abdeckblech,
// Gipsfaserstreifen, Bohrschrauben). Maßgebend ist `top_plate` des Kerns; fehlt es (Altbundle),
// der Eingang.
//
// STÜCKELUNG (T81, Felix 16.12.2026, ersetzt Runde 4): Die Abdeckbleche sind die UNTEREN
// SPANNBLECHE derselben Wand 1:1 — Länge, Anzahl, Reihenfolge und Lage (`base_plate.teile`),
// auch an Verzahnungen (`verzahnung_kuerzungen`) und an ausgesparten Feldern ([A-29]). Es wird
// nichts neu zerlegt.
//
// LÖCHER UND SCHRAUBEN (T81): jedes Blech hat in beiden Randstreifen kleine Löcher im Abstand
// 125 mm ab Blechanfang, keins an den Blechenden (1250 → 9, 625 → 4, 375 → 2, 250 → 1 je
// Seite). Ein Loch ist NUTZBAR nur über einer Nut der dort obersten Steinreihe (Stein mit
// x0 < x < x1, strikt). Gesperrt ist ein Loch auf einem Steinstoß/Steinrand (x = x0 oder x1) und
// wo dort kein Stein liegt (Öffnung, Durchbruch, ausgesparte Lage der Verzahnung). Je Blech und
// Seite gilt eine SOLLZAHL je Blechlänge (Projektparameter, Start 1250 = 3, 625 = 2, 375 = 1,
// 250 = 1); gewählt werden: 1 → erstes nutzbares Loch, 2 → erstes + letztes, 3 → dazu das
// nutzbare Loch am nächsten zur Mitte zwischen beiden, > 3 → erstes + letztes und der Rest so,
// dass der größte Abstand minimal wird (Gleichstand jeweils links). Runde 2 (Felix 16.12.2026):
// innerhalb eines Blechs MINDESTENS 250 mm zwischen zwei Schrauben, nie zwei benachbarte Löcher;
// liegen die nutzbaren Löcher nebeneinander, nur das linke + Prüfhinweis „nebeneinander“.
// Weniger setzbar als Soll ⇒ Prüfhinweis; keins nutzbar ⇒ keine Schraube + Prüfhinweis. Nie auf
// einen Steinstoß ausweichen. Vorder- und Rückseite gleich, kein Maximalabstand.
// Ein Sonderzuschnitt (sollte es nicht geben) bekommt die Löcher im selben Raster, die Sollzahl
// und in der Stückliste das Blech der nächstgrößeren Standardlänge (daraus wird zugeschnitten).
//
// EINE Ableitung (`abdeckblechBelegung`) für Stückliste (Wand, Gesamt, Plan), Prüfhinweise und
// die Darstellung im Planexport.
//
// DICKE: 0,5 mm (Felix 13.12.2026, Katalog), vernachlässigbar — sie geht in KEINE Rechnung ein,
// auch nicht in den Stangenbedarf am Wandkopf ([Z-8]).

/** Dicke des Abdeckblechs in mm (Felix 13.12.2026) — vernachlässigbar, ohne Rechenwirkung. */
export const ABDECKBLECH_DICKE_MM = 0.5;

/** Gipsfaserstreifen je Abdeckblech (je Seite einer, gleiche Länge). */
export const ABDECKBLECH_GIPSFASER_JE_BLECH = 2;

/** Lochabstand in den Randstreifen des Abdeckblechs (mm, ab Blechanfang), T81. */
export const ABDECKBLECH_LOCH_RASTER_MM = 125;

/** Standardlängen des Abdeckblechs (mm), aufsteigend — dieselben wie beim Spannblech unten. */
export const ABDECKBLECH_STANDARD_MM = Object.freeze([250, 375, 625, 1250]);

/** Startwerte der Schrauben-Sollzahl je Blech und Seite (Felix 16.12.2026). */
export const ABDECKBLECH_SCHRAUBEN_SOLL_START = Object.freeze({ 1250: 3, 625: 2, 375: 1, 250: 1 });

/** Zahl der Löcher je Seite eines Blechs der Länge `rasterMm` (keins an den Enden). */
export function abdeckblechLochzahl(rasterMm) {
  const n = Math.round((+rasterMm || 0) / ABDECKBLECH_LOCH_RASTER_MM) - 1;
  return Math.max(0, n);
}

/** Nächstgrößere (oder gleiche) Standardlänge eines Blechs; über 1250 mm: 1250. */
export function abdeckblechStandardLaenge(rasterMm) {
  const L = +rasterMm || 0;
  return ABDECKBLECH_STANDARD_MM.find((s) => L <= s + 0.5)
    ?? ABDECKBLECH_STANDARD_MM[ABDECKBLECH_STANDARD_MM.length - 1];
}

/**
 * Sollzahlen normalisieren (Projektparameter). Je Standardlänge eine ganze Zahl von 1 bis zur
 * Lochzahl dieser Länge; fehlt ein Wert oder ist er unzulässig, gilt der Startwert. Ein
 * Altprojekt ohne Angabe bekommt damit genau die Startwerte.
 * @param {any} x @returns {{1250:number, 625:number, 375:number, 250:number}}
 */
export function normAbdeckblechSchraubenSoll(x) {
  const o = (x && typeof x === "object") ? x : {};
  /** @type {any} */
  const aus = {};
  for (const L of ABDECKBLECH_STANDARD_MM) {
    const v = Number(o[L]);
    const max = Math.max(1, abdeckblechLochzahl(L));
    aus[L] = Number.isInteger(v) && v >= 1 && v <= max ? v : ABDECKBLECH_SCHRAUBEN_SOLL_START[L];
  }
  return aus;
}

/** Sind die Sollzahlen genau die Startwerte? (Dann muss im Projekt nichts stehen.) */
export function istAbdeckblechSollStart(x) {
  const n = normAbdeckblechSchraubenSoll(x);
  return ABDECKBLECH_STANDARD_MM.every((L) => n[L] === ABDECKBLECH_SCHRAUBEN_SOLL_START[L]);
}

// Wirksame Sollzahlen des GERADE GELADENEN Projekts. Diese Datei kennt keine Speicherschicht;
// `storage.js` setzt den Wert aus dem aktiven Projekt (beim Laden und bei jeder Änderung). Ohne
// Projekt gelten die Startwerte. Jede Funktion nimmt die Sollzahlen auch ausdrücklich an.
let _abdeckSoll = normAbdeckblechSchraubenSoll(null);

/** Sollzahlen des aktiven Projekts setzen (von `storage.js`). @param {any} x */
export function setzeAbdeckblechSchraubenSoll(x) { _abdeckSoll = normAbdeckblechSchraubenSoll(x); }

/**
 * `fn` mit den Sollzahlen eines bestimmten Projekts rechnen (synchron) und danach den vorigen
 * Stand wiederherstellen — fuer Ausgaben eines anderen als des aktiven Projekts (Export).
 * @template T @param {any} soll @param {() => T} fn @returns {T}
 */
export function mitAbdeckblechSoll(soll, fn) {
  const alt = _abdeckSoll;
  _abdeckSoll = normAbdeckblechSchraubenSoll(soll);
  try { return fn(); } finally { _abdeckSoll = alt; }
}

/** Die wirksamen Sollzahlen (Kopie). */
export function abdeckblechSchraubenSoll() { return { ..._abdeckSoll }; }

/** Sollzahl je Seite für ein Blech der Länge `rasterMm` (Sonderzuschnitt: nächstgrößere Länge). */
export function abdeckblechSollZahl(rasterMm, soll = _abdeckSoll) {
  const s = normAbdeckblechSchraubenSoll(soll);
  return s[abdeckblechStandardLaenge(rasterMm)];
}

/**
 * Hat die Wand ein Spannblech oben (bis Runde 3 „Spannblech oben“)? Dann entfällt die Baugruppe
 * Abdeckblech (Runde 4). Maßgebend ist das Kernergebnis `top_plate`; nur ein Altbundle ohne
 * dieses Feld fällt auf den Eingang `prestress.top_connection` zurück.
 * @param {any} w Wandelement
 */
export function hatSpannblechOben(w) {
  if (!w) return false;
  if ("top_plate" in w) return !!w.top_plate;
  return !!(w.prestress && w.prestress.top_connection === "blech");
}

/**
 * Reale Abdeckbleche einer Wand (T81): die unteren Spannbleche 1:1,
 * `[{x0_mm, raster_mm, bauteil_mm, art}]`; `null` bei Spannblech oben oder für ein Altbundle
 * ohne Bodenblech-Teilliste (dann gibt es nichts abzuleiten).
 * @param {any} w Wandelement
 */
export function abdeckblechTeile(w) {
  if (hatSpannblechOben(w)) return null;
  const bp = w && w.base_plate;
  if (!bp || !Array.isArray(bp.teile)) return null;
  return bp.teile.map((t) => ({ x0_mm: +t.x0_mm, raster_mm: +t.raster_mm, bauteil_mm: +t.bauteil_mm,
    art: t.art === "sonder" ? "sonder" : "standard" }));
}

/**
 * Lagenzahl der Spalte um `xc` (Staffelung): ohne Stufe alle Lagen, mit Stufe die regulären
 * Lagen bis zur Stufenhöhe — dieselbe Regel wie `buildWall` (`topLage`).
 */
function _lagenBei(w, xc) {
  const cs = Array.isArray(w.courses) ? w.courses : [];
  const st = (Array.isArray(w.steps) ? w.steps : []).find((s) => xc >= +s.x0_mm && xc < +s.x1_mm);
  if (!st) return cs.length;
  return cs.filter((c) => !c.ausgleich && (+c.oberkante_mm || 0) <= (+st.height_mm || 0) + 0.5).length;
}

/**
 * Zustand eines Lochs an der Wandstelle `x` (mm): „nut“ (nutzbar, über einer Nut der dort
 * obersten Steinreihe), „stoss“ (auf Steinstoß/Steinrand) oder „kein_stein“ (dort liegt kein
 * Stein der obersten Reihe). Bei abgetreppter Oberkante zählt die höhere der beiden Spalten am
 * Loch — deren Stein endet dort, das Loch liegt dann auf seinem Rand (gesperrt).
 * @param {any} w Wandelement @param {number} x
 * @returns {"nut"|"stoss"|"kein_stein"}
 */
export function abdeckblechLochStatus(w, x) {
  const cs = Array.isArray(w && w.courses) ? w.courses : [];
  if (!cs.length) return "kein_stein";
  const G = (w.grid_mm > 0 ? +w.grid_mm : GRID);
  const n = Math.max(_lagenBei(w, x - G / 2), _lagenBei(w, x + G / 2));
  if (n <= 0) return "kein_stein";
  const lage = cs[Math.min(n, cs.length) - 1];
  for (const s of (lage.stones || [])) {
    if (+s.x0 < x - 0.5 && x + 0.5 < +s.x1) return "nut";
    if (Math.abs(x - s.x0) <= 0.5 || Math.abs(x - s.x1) <= 0.5) return "stoss";
  }
  return "kein_stein";
}

/**
 * Oberste Steinreihe unter den Abdeckblechen (T81 Runde 2, Darstellung): je Rasterspalte die
 * Steine der dort obersten Lage (Staffelung wie `abdeckblechLochStatus`), von links nach rechts,
 * jeder Stein einmal. `kimm` = Stein der Ausgleichslage (Kimmstein). `nuten` = Wandstellen (mm)
 * der Nuten des Steins: das Raster `grid_mm` strikt innerhalb des Steins — dieselbe Bedingung, unter
 * der ein Loch nutzbar ist (Nutenraster 125 mm wie `sembla-aufbau.js`). Lücken (Verzahnung,
 * Öffnung, Durchbruch bis oben) bleiben leer.
 * @param {any} w Wandelement
 * @returns {Array<{x0:number, x1:number, type:string, kimm:boolean, hoehe_mm:number, lage:number, nuten:number[]}>}
 */
export function abdeckblechSteinreihe(w) {
  const cs = Array.isArray(w && w.courses) ? w.courses : [];
  if (!cs.length) return [];
  const G = (w.grid_mm > 0 ? +w.grid_mm : GRID);
  const L = +w.length_mm || 0;
  const aus = [];
  const gesehen = new Set();
  for (let k = 0; (k + 0.5) * G < L; k++) {
    const xc = (k + 0.5) * G;
    const n = _lagenBei(w, xc);
    if (n <= 0) continue;
    const li = Math.min(n, cs.length) - 1;
    const c = cs[li];
    const st = (c.stones || []).find((s) => +s.x0 < xc && xc < +s.x1);
    if (!st) continue;
    const key = li + ":" + st.x0;
    if (gesehen.has(key)) continue;
    gesehen.add(key);
    const x0 = +st.x0, x1 = +st.x1;
    const nuten = [];
    for (let x = Math.ceil((x0 + 0.5) / G) * G; x < x1 - 0.5; x += G) nuten.push(x);
    const h = +c.hoehe_mm || ((+c.oberkante_mm || 0) - (+c.unterkante_mm || 0)) || +w.course_mm || 200;
    aus.push({ x0, x1, type: st.type === "i2" ? "i2" : "i3", kimm: !!c.ausgleich, hoehe_mm: h, lage: li, nuten });
  }
  return aus.sort((a, b) => a.x0 - b.x0);
}

/** Mindestabstand zweier Schrauben innerhalb eines Blechs (mm), T81 Runde 2 (Felix 16.12.2026). */
export const ABDECKBLECH_SCHRAUBEN_MINDESTABSTAND_MM = 250;

/**
 * Schraubenlöcher wählen (T81, Runde 2 Felix 16.12.2026): aus den nutzbaren Lochpositionen
 * (aufsteigend) bis zu `n` Stück, je zwei Schrauben mindestens 250 mm auseinander (nie zwei
 * benachbarte Löcher).
 * 1 → erstes nutzbares Loch. ≥ 2 → erstes (a) und letztes (b); liegen beide näher als 250 mm
 * (nebeneinander), nur a + Hinweis „nebeneinander“. 3 → dazu das nutzbare Loch mit ≥ 250 mm zu a
 * und b am nächsten zur Mitte (Gleichstand links); gibt es keins, nur a und b + „zu_wenig“.
 * > 3 → erstes + letztes, der Rest so, dass der größte Abstand minimal wird (Gleichstand: die
 * links liegende Wahl), nur Folgen mit allen Abständen ≥ 250; geht es mit der Sollzahl nicht,
 * mit weniger + „zu_wenig“. Nur ein nutzbares Loch bei Soll ≥ 2 ⇒ dieses + „zu_wenig“.
 * @param {number[]} nutz @param {number} n
 * @returns {{schrauben:number[], hinweis:null|"kein_loch"|"zu_wenig"|"nebeneinander"}}
 */
export function abdeckblechSchraubenRegel(nutz, n) {
  const MIN = ABDECKBLECH_SCHRAUBEN_MINDESTABSTAND_MM - 1e-9;
  if (!nutz.length || n <= 0) return { schrauben: [], hinweis: "kein_loch" };
  const a = nutz[0], b = nutz[nutz.length - 1];
  if (n === 1) return { schrauben: [a], hinweis: null };
  if (nutz.length === 1) return { schrauben: [a], hinweis: "zu_wenig" };
  if (b - a < MIN) return { schrauben: [a], hinweis: "nebeneinander" };
  if (n === 2) return { schrauben: [a, b], hinweis: null };
  const innen = nutz.slice(1, -1).filter((x) => x - a >= MIN && b - x >= MIN);
  for (let k = n - 2; k >= 1; k--) {
    /** @type {number[]|null} */
    let bestSeq = null; let bestKey = Infinity; let bestPos = Infinity;
    const wahl = [];
    const lauf = (start) => {
      if (wahl.length === k) {
        const seq = [a, ...wahl, b];
        let g = 0;
        for (let i = 1; i < seq.length; i++) {
          const d = seq[i] - seq[i - 1];
          if (d < MIN) return;
          g = Math.max(g, d);
        }
        if (k === 1) {
          // eine Mittelschraube: am naechsten zur Mitte, Gleichstand links
          const d = Math.abs(wahl[0] - (a + b) / 2);
          if (d < bestKey - 1e-9 || (Math.abs(d - bestKey) <= 1e-9 && wahl[0] < bestPos)) {
            bestKey = d; bestPos = wahl[0]; bestSeq = seq;
          }
        } else if (g < bestKey - 1e-9) { bestKey = g; bestSeq = seq; }
        return;
      }
      for (let i = start; i <= innen.length - (k - wahl.length); i++) {
        wahl.push(innen[i]); lauf(i + 1); wahl.pop();
      }
    };
    lauf(0);
    if (bestSeq) return { schrauben: bestSeq, hinweis: k === n - 2 ? null : "zu_wenig" };
  }
  return { schrauben: [a, b], hinweis: "zu_wenig" };
}

/** Nur die gewählten Löcher aus `abdeckblechSchraubenRegel`. @param {number[]} nutz @param {number} n */
export function abdeckblechSchraubenWahl(nutz, n) {
  return abdeckblechSchraubenRegel(nutz, n).schrauben;
}

/** Text eines Blechhinweises (Prüfhinweis und Vorbereitungsliste, ohne Großschreibung). */
export function abdeckblechHinweisText(hinweis, jeSeite, soll) {
  if (hinweis === "kein_loch") return "kein nutzbares Loch";
  if (hinweis === "nebeneinander") return `${jeSeite} statt ${soll} Schrauben: nutzbare Löcher liegen nebeneinander`;
  if (hinweis === "zu_wenig") return `nur ${jeSeite} von ${soll} Schrauben setzbar`;
  return null;
}

/**
 * Nummer eines Abdeckblechs: Wandnummer.Blechnummer (z. B. „22.1“), von links nach rechts auf
 * die Vorderseite gesehen. Die Wandnummer kommt immer aus der aktuellen Nummerierung; ohne
 * Wandnummer steht nur die Blechnummer.
 * @param {number|string|null|undefined} wandNr @param {number} i 1-basiert
 */
export function abdeckblechNummer(wandNr, i) {
  if (wandNr == null || wandNr === "") return String(i);
  const t = Number.isInteger(+wandNr) && +wandNr >= 0 && +wandNr < 10 ? "0" + (+wandNr) : String(wandNr);
  return `${t}.${i}`;
}

/** Wandnummer aus einem erzeugten Wandnamen („Wand_EG-41“ → 41), sonst null. */
export function wandNrAusName(name) {
  const m = /-(\d+)$/.exec(String(name || ""));
  return m ? Number(m[1]) : null;
}

/**
 * DIE Ableitung der Abdeckbleche einer Wand (T81) — Stückelung, Löcher, Schrauben, Hinweise.
 * `null`, wenn die Wand keine Abdeckbleche hat (Spannblech oben, Altbundle).
 * @param {any} w Wandelement
 * @param {any} [soll] Sollzahlen je Standardlänge (Standard: die des aktiven Projekts)
 * @returns {null|{bleche:Array<{nr:number, x0_mm:number, x1_mm:number, raster_mm:number,
 *   bauteil_mm:number, art:"standard"|"sonder", std_mm:number, soll:number,
 *   loecher:Array<{pos_mm:number, status:"nut"|"stoss"|"kein_stein", schraube:boolean}>,
 *   schrauben_mm:number[], je_seite:number, gesamt:number,
 *   hinweis:null|"kein_loch"|"zu_wenig"|"nebeneinander", hinweis_text:string|null}>,
 *   luecken:Array<{x0_mm:number, x1_mm:number, laenge_mm:number}>,
 *   schrauben_gesamt:number, soll:Record<string,number>}}
 */
export function abdeckblechBelegung(w, soll = _abdeckSoll) {
  const teile = abdeckblechTeile(w);
  if (!teile) return null;
  const S = normAbdeckblechSchraubenSoll(soll);
  const sortiert = teile.slice().sort((p, q) => p.x0_mm - q.x0_mm);
  const bleche = sortiert.map((t, i) => {
    const std = abdeckblechStandardLaenge(t.raster_mm);
    const sollN = S[std];
    const loecher = [];
    for (let k = 1; k <= abdeckblechLochzahl(t.raster_mm); k++) {
      const pos = k * ABDECKBLECH_LOCH_RASTER_MM;
      loecher.push({ pos_mm: pos, status: abdeckblechLochStatus(w, t.x0_mm + pos), schraube: false });
    }
    const nutz = loecher.filter((l) => l.status === "nut").map((l) => l.pos_mm);
    const { schrauben, hinweis } = abdeckblechSchraubenRegel(nutz, sollN);
    for (const l of loecher) l.schraube = schrauben.includes(l.pos_mm);
    return {
      nr: i + 1, x0_mm: t.x0_mm, x1_mm: t.x0_mm + t.raster_mm, raster_mm: t.raster_mm,
      bauteil_mm: t.bauteil_mm, art: t.art, std_mm: std, soll: sollN, loecher,
      schrauben_mm: schrauben, je_seite: schrauben.length, gesamt: 2 * schrauben.length, hinweis,
      hinweis_text: abdeckblechHinweisText(hinweis, schrauben.length, sollN),
    };
  });
  // Auslassungen: Strecken der Wand ohne Blech (Aussparung [A-29], Kürzung an der Verzahnung).
  const luecken = [];
  let x = 0;
  const L = +w.length_mm || 0;
  for (const b of bleche) {
    if (b.x0_mm > x + 0.5) luecken.push({ x0_mm: x, x1_mm: b.x0_mm, laenge_mm: b.x0_mm - x });
    x = Math.max(x, b.x1_mm);
  }
  if (L > x + 0.5) luecken.push({ x0_mm: x, x1_mm: L, laenge_mm: L - x });
  return { bleche, luecken, schrauben_gesamt: bleche.reduce((a, b) => a + b.gesamt, 0), soll: S };
}

// ------------------------------------------- Winkel Seitenanschluss (T10, Felix 13.12.2026)

/** Je Winkel befestigt am angrenzenden Bauteil: Zahl der Schrauben (Skizze Felix 13.12.2026). */
export const SEITENANSCHLUSS_SCHRAUBEN_JE_WINKEL = 2;

/** Klartexte der beiden Positionen — dieselben wie die Rollen im Katalog ([P-13]). */
export const SEITENANSCHLUSS_TEILE = Object.freeze({
  winkel: Object.freeze({ key: "sa_winkel", label: "Winkel Seitenanschluss" }),
  schraube: Object.freeze({ key: "sa_schraube", label: "Schraube Seitenanschluss (Betonschraube 6×30)" }),
});

/**
 * Winkel Seitenanschluss einer Wand — die EINE Ableitung fuer Stueckliste und Zeichnung
 * (Modul 1, Modul 7, Wandmontageplan neu). Rein, nichts gespeichert.
 *
 * REGEL (Felix Bauroth 13.12.2026): An jedem Wandende mit Anschlussfuge „brandschutz“
 * (15 mm, F30) sitzen ZWEI Winkel — einer in der Lagerfuge zwischen den beiden OBERSTEN
 * Steinreihen, einer in der zwischen den beiden UNTERSTEN. Ein Schenkel liegt in der
 * Lagerfuge, der andere wird mit 2 Schrauben am angrenzenden Bauteil befestigt.
 *
 * - Die Fuge wird STRIKT gelesen (nur der kanonische Wert `brandschutz`, wie `_abgedichtet`);
 *   an einem VERZAHNTEN Ende gilt keine Fuge (dieselbe Regel wie `verzahnteEnden` in
 *   `sembla-automass.js`, hier inline, weil diese Datei nur den Rechenkern importiert).
 * - „Steinreihe am Wandende“ = Lage, in der ein Stein an der Stirnseite sitzt (`courses[].stones`,
 *   x0 = 0 bzw. x1 = Wandlaenge). Damit folgen die Winkel einer Staffelung (oberste Reihe AM
 *   ENDE) und einer Oeffnung, die bis ans Wandende reicht. Eine Lagerfuge zaehlt nur zwischen
 *   ZWEI UNMITTELBAR UEBEREINANDER liegenden Reihen, die beide am Ende einen Stein haben.
 * - Die Ausgleichslage (#136, immer OBEN) ist eine Steinreihe wie jede andere (wie bei den
 *   Durchbruechen, Felix 01.12.2026): der obere Winkel sitzt dann in der Fuge UNTER der
 *   Ausgleichslage. Benannt wird das im Hinweis.
 * - Sonderfaelle werden BENANNT, nie geraten: nur EINE Lagerfuge am Ende (2 Reihen) ⇒ EIN
 *   Winkel dort; keine Lagerfuge (1 Reihe) ⇒ kein Winkel.
 * - Ohne `courses` (Altbundle) gelten alle Lagen aus `wandLagenKanten` als am Ende vorhanden.
 *
 * @param {any} w Wandelement
 * @returns {{winkel:Array<{seite:'links'|'rechts', stelle:'unten'|'oben'|'einzig', z_mm:number,
 *   lage_unten:number, lage_oben:number}>, hinweise:string[]}}
 */
export function seitenanschlussWinkel(w) {
  const out = { winkel: [], hinweise: [] };
  if (!w || !w.anschlussfugen || typeof w.anschlussfugen !== "object") return out;
  const L = Number(w.length_mm) || 0;
  const G = w.grid_mm > 0 ? w.grid_mm : 125;
  const N = Math.round(L / G);
  const il = Array.isArray(w.interlocks) ? w.interlocks : [];
  const verzahnt = { links: il.some((i) => i && i.g0 === 0), rechts: il.some((i) => i && i.g1 === N) };
  const kanten = wandLagenKanten(w);
  const kante = new Map(kanten.map((k) => [k.lage, k]));
  const ausgleich = new Set((Array.isArray(w.courses) ? w.courses : [])
    .filter((c) => c && c.ausgleich === true).map((c) => c.lage));
  for (const k of kanten) if (k && k.ausgleich === true) ausgleich.add(k.lage);
  const EPS = 0.5;
  for (const seite of /** @type {const} */ (["links", "rechts"])) {
    if (w.anschlussfugen[seite] !== "brandschutz" || verzahnt[seite]) continue;
    const ende = seite === "links" ? "Wandanfang" : "Wandende";
    /** @type {number[]} */
    let reihen;
    if (Array.isArray(w.courses) && w.courses.length) {
      reihen = w.courses.filter((c) => c && Array.isArray(c.stones) && c.stones.some((st) => st
        && (seite === "links" ? Math.abs(st.x0) <= EPS : Math.abs(st.x1 - L) <= EPS)))
        .map((c) => c.lage);
    } else reihen = kanten.map((k) => k.lage);
    reihen = [...new Set(reihen)].filter((l) => kante.has(l)).sort((a, b) => a - b);
    const da = new Set(reihen);
    const fugen = reihen.filter((l) => da.has(l + 1));        // Lagerfuge ueber Reihe l
    if (!fugen.length) {
      out.hinweise.push(`Winkel Seitenanschluss (${ende}): am Wandende liegt keine Lagerfuge `
        + `zwischen zwei Steinreihen — kein Winkel gesetzt, Befestigung klären.`);
      continue;
    }
    const mk = (l, stelle) => ({ seite, stelle, z_mm: kante.get(l).oberkante_mm, lage_unten: l, lage_oben: l + 1 });
    const lo = fugen[0], hi = fugen[fugen.length - 1];
    if (lo === hi) {
      out.winkel.push(mk(lo, "einzig"));
      out.hinweise.push(`Winkel Seitenanschluss (${ende}): am Wandende gibt es nur eine `
        + `Lagerfuge — dort EIN Winkel statt zwei.`);
    } else {
      out.winkel.push(mk(lo, "unten"), mk(hi, "oben"));
    }
    if (ausgleich.has(hi + 1))
      out.hinweise.push(`Winkel Seitenanschluss (${ende}): die oberste Steinreihe ist die `
        + `Ausgleichslage — der obere Winkel sitzt in der Lagerfuge unter der Ausgleichslage.`);
  }
  return out;
}

/**
 * Neutrale Bezeichnung der Einbauposition je Stossfuge ([A-6]) — gilt, solange kein Produkt
 * der Rolle `dicht_stk` eindeutig aufgeloest ist (kein Katalog, keine oder mehrdeutige Wahl).
 */
export const DICHT_STK_LABEL = "Stoßfugen-Abdichtung 200 mm";

/** Praefix der Einbauposition mit aufgeloestem Produkt: „Stoßfugen: <Bezeichnung>“ ([A-6]). */
export const DICHT_STK_PRAEFIX = "Stoßfugen: ";

/**
 * Einzelteile EINES Deckenanschlusspunkts ([P-24], Fachvorgabe vom 2026-09-08) — Reihenfolge,
 * Klartext und Stueckzahl je Punkt.
 *
 * Die Liste ist eine FACHVORGABE und wird nie abgeleitet: kein Teil wird aus Erfahrung,
 * Bauteilaehnlichkeit oder Vollstaendigkeitsgefuehl ergaenzt ([P-9]). Die Reihenfolge ist die der
 * Vorgabe (Winkel, Verbindung der Winkel, Verankerung in der Decke, Befestigung an der Wand).
 *
 * `key` ist zugleich die Verwendungsrolle des Bauteilkatalogs ([P-13]); die Klartexte sind die
 * der Rollen, damit Stueckliste und Katalog nicht zwei Namen fuer dasselbe Bauteil fuehren.
 *
 * Spannplatte und Spannmutter stehen hier NICHT — s. die Begruendung an der Einbaustelle unten.
 */
export const DECKENANSCHLUSS_TEILE = [
  { key: "dc_winkel_wand",  je_punkt: 1, label: "Deckenanschluss – Winkel Wand" },
  { key: "dc_winkel_decke", je_punkt: 1, label: "Deckenanschluss – Winkel Decke" },
  { key: "dc_schraube",     je_punkt: 2, label: "Deckenanschluss – Sechskantschraube M8×50" },
  { key: "dc_scheibe",      je_punkt: 2, label: "Deckenanschluss – Unterlegscheibe 8,4" },
  { key: "dc_anker",        je_punkt: 2, label: "Deckenanschluss – Hohldeckenanker" },
  { key: "dc_bohrschraube", je_punkt: 2, label: "Deckenanschluss – Bohrschraube" },
  { key: "dc_scheibe_bohr", je_punkt: 2, label: "Deckenanschluss – Unterlegscheibe Bohrschraube" },
  // T10 (Felix Bauroth 13.12.2026): zwei Holzhalterungen je Deckenanschluss, nur Stueckliste.
  { key: "dc_halterung_seitenverkleidung", je_punkt: 2,
    label: "Deckenanschluss – Halterung Seitenverkleidung" },
];

/**
 * FLACHE Positions-Liste der Stückliste — die Bauteile, wie der Rechenkern sie führt.
 * unit 'Stk' = Stückzahl, 'm' = Länge in Metern (dezimal).
 *
 * `nachrichtlich: true` kennzeichnet eine Position, die eine bereits als Einbauposition
 * gezählte Ware nur noch anders ausdrückt (Dichtstreifen-Gesamtlänge, [A-6]). Sie ist
 * eine Mengenangabe zur Information und wird NIE bepreist — sonst stünde dieselbe Ware
 * zweimal in einer Summe.
 *
 * Die beiden Dichtstreifenpositionen entstehen nur für eine ABGEDICHTETE Wand ([A-6],
 * Issue #71) — und zwar GENAU HIER, weil dies die einzige Erzeugungsstelle ist. Modul 4,
 * Modul 5, Modul 7, die Gesamtstückliste und der zentrale Export lesen alle diese Liste
 * und brauchen deshalb keine eigene Filterung (die waere ein zweiter, driftfaehiger Ort).
 * `semblaBom()` bleibt unberührt: `stossfugen` und `dichtstreifen_mm` sind Mengen des
 * Rechenkerns und bleiben unabhaengig von der Abdichtung lesbar.
 *
 * Diese Funktion ist der FLACHE Stand: sie kennt keine Baugruppe. Die Aufloesung der
 * Baugruppen nach [P-23] sitzt in `semblaBomItems()` darueber — genau eine Stelle.
 * @param {any} w Wandelement @param {any} b Mengen aus `semblaBom(w)`
 */
function _flachePositionen(w, b) {
  // Dickenzusatz der Bodenblech-Bezeichnung: das Katalogmass, sonst ausdruecklich „Dicke offen".
  const bdTxt = (b.stahlblech_dicke_mm != null)
    ? _semNum(b.stahlblech_dicke_mm) + " mm" : "Dicke offen";
  const _kbd = w && w.top_plate ? w.top_plate.dicke_mm : null;
  const kbdTxt = (_kbd != null) ? _semNum(_kbd) + " mm" : "Dicke offen";
  // Korrekturrunde 5 (Felix 14.12.2026): alle Laengen der Stueckliste einheitlich in mm.
  const mm = (v) => _semNum(Math.round(v));
  // Gewindestangenstücke tragen zusätzlich die Einbauteil-Kennzeichnung ([P-19]): `art`
  // (mit Klartext und Symbol), `fertigmass_mm` und die IDs der aggregierten Einzelteile.
  // `ids.length === menge` ist damit erzwungen, weil beides aus derselben Liste kommt.
  const stange = (art, x, label) => ({
    key: ART_ROLLE[art], label, unit: "Stk", menge: x.anzahl, mass_mm: x.len_mm,
    art, art_label: ART_LABEL[art], art_symbol: ART_SYMBOL[art],
    fertigmass_mm: x.len_mm, ids: (x.ids || []).slice(),
  });
  // Je verwendete Standardlänge EINE Position ([Z-4]/[P-14]): `mass_mm` ist das maßgebende
  // Maß dieser Position, damit die Preisauflösung genau ein Katalogprodukt findet, obwohl
  // mehrere Standardlängen gleichzeitig eingebaut sind. Menge = Anzahl realer Stücke.
  //
  // T10 (Felix Bauroth 13.12.2026): die Stangen stehen als VORMONTIERTE BAUGRUPPEN je Typ
  // (unten/Mitte/oben, s. `_typUndAusstattung`) — je Typ, Ausstattung und Fertigmass eine Position.
  // `rolle` bleibt die Katalogrolle der STANGE (`rod_std`/`rod_sonder`): bepreist wird die Stange,
  // Kopplungsmutter und Mutter behalten ihre eigenen (als Bestandteil benannten)
  // Positionen mit den Mengen des Rechenkerns — nichts wird doppelt gezaehlt. Ohne jedes Stueck
  // (Altbestand ohne Zerlegung) bleibt die fruehere Menge-0-Zeile stehen.
  // Runde 3 (Felix Bauroth 13.12.2026): der Name nennt die vormontierten Teile, die dran sind
  // (`stangenBezeichnung`) — derselbe Wortlaut im Plan.
  const baugruppe = (e) => {
    const t = stangenBezeichnung(e);
    return { ...stange(e.art, e, t), key: e.key, rolle: ART_ROLLE[e.art], typ: e.typ,
      baugruppe: { kopplungsmutter: e.kopplungsmutter, einlegeblech: e.einlegeblech,
        teile: e.teile.slice() } };
  };
  const rodStdItems = b.stangenBaugruppen.length
    ? b.stangenBaugruppen.map(baugruppe)
    : (b.stangenStd.length ? b.stangenStd : [{ len_mm: b.rod_mm, anzahl: 0, ids: [] }])
      .map(x => stange("standard", x, "Gewindestange " + mm(x.len_mm) + " mm"));
  // Sonderzuschnitte ([P-18]): Die Stückliste ist die BAUSTELLENLISTE — sie nennt das
  // Fertigmaß und die Stückzahl, die verbaut werden. Aus welcher Lagerlänge geschnitten wird,
  // ist Sache des Einkaufs: es gibt kein Ausgangsprodukt, keine Herkunftsangabe im Label und
  // keinen Preis (die Rolle ist nicht bepreist). `mass_mm` ist deshalb das FERTIGMASS.
  // OHNE realen Sonderzuschnitt existiert die Position gar nicht (#133) — dieselbe Regel wie
  // beim Reststück: eine Menge-0-Zeile wäre die Behauptung eines Zuschnitts, den niemand
  // braucht. Der frühere Platzhalter aus #22 trug obendrein das irreführende Maß `rod_mm`
  // (seit [Z-2] die GRÖSSTE Standardlänge) und stand damit als „Sonderzuschnitt 1000 mm"
  // neben dem echten Standardteil 1000 mm.
  // T10: Sonderzuschnitte stehen seit den Baugruppen in deren Positionen (Typ + „Sonderzuschnitt“).
  const rodSonderItems = b.stangenBaugruppen.length ? [] : b.stangenSonder
    .map(x => stange("sonder", x, "Gewindestange Sonderzuschnitt " + mm(x.len_mm) + " mm"));
  // [Z-6] Reststueck am oberen Wandabschluss: eigene Rolle, eigene Position, eigenes Maß.
  // Ohne gewaehltes Reststueck existiert die Position gar nicht (Menge 0 waere eine
  // Behauptung ueber ein Produkt, das niemand gewaehlt hat).
  const rodRestItems = b.stangenRest.map(x =>
    stange("rest", x, STANGEN_TYP_LABEL.spannstueck + " " + mm(x.len_mm) + " mm (oberer Abschluss)"));
  // Steintypen wie Standardlaengen ([Z-4], #134): je VERWENDETEM Typ eine Position. Eine
  // Wand im reinen i2-Verband fuehrt keine i3-Zeile mit Menge 0 (und umgekehrt) — ein nicht
  // verwendeter Typ spannt keine Zeile auf. BEWUSST anders bleiben die festen Einbaustellen
  // mit Nullfall-Aussage: Einlegeblech/Mutter ([A-25]), Ausgleichsblech (#96) und Spannblech oben
  // beim oberen Anschluss „Spannplatte" stehen weiter mit Menge 0 (nicht_erforderlich).
  // #136 Die Steine der oberen AUSGLEICHSLAGE stehen als EIGENE Positionen ([G-16]/[G-17]) —
  // getrennt nach Steintyp und getrennt nach Katalogstein und Sonderzuschnitt. Sie treten NEBEN
  // die regulaeren 200-mm-Zeilen und ersetzen sie nicht; gezaehlt wird jeder Stein genau einmal
  // (s. `semblaBom`). Eine reine 200-mm-Wand hat keine Ausgleichslage und behaelt damit ihre
  // Positionen unveraendert.
  //
  // `mass_mm` und `fertigmass_mm` sind BEIDE die reale Lagenhoehe: sie ist zugleich der
  // Preis-Diskriminator gegen das Katalogprodukt ([P-14], Feld `hoehe_mm`) und das Fertigmass
  // des Sonderzuschnitts — und sie macht die Positionskennung nach [P-20] eindeutig.
  //
  // [G-18] Bis Korrekturrunde 6 trug der Sonderzuschnitt den Pruefhinweis in seiner
  // Bezeichnung. Seit Korrekturrunde 7 (Felix Bauroth 16.12.2026) heisst er „Kimmstein i3 –
  // Zuschnitt auf 155 mm“ (Produkt + Sondermass, `kimmsteinZuschnittBezeichnung`); der
  // Pruefhinweis im Wortlaut des Rechenkerns (`ausgleichPruefhinweis`) steht unveraendert am
  // Wandelement (`validation.ausgleich_sonderzuschnitte`, Modul 1, Pruefvermerk [P-25]).
  const agH = b.ausgleich_hoehe_mm;
  const agPos = (typ, sonder) => ({
    key: "ausgl_" + typ + (sonder ? "_sonder" : ""),
    // Korrekturrunde 7: „Kimmstein i3 – Zuschnitt auf 155 mm“ (Produkt + Sondermass).
    label: sonder ? kimmsteinZuschnittBezeichnung(typ, agH) : kimmsteinBezeichnung(typ, agH),
    unit: "Stk", menge: b["ausgleich_" + typ + (sonder ? "_sonder" : "")] || 0,
    mass_mm: agH, fertigmass_mm: agH,
    // [P-19] Der Sonderzuschnitt ist ein SONDERTEIL — dieselbe Teileart wie beim
    // Gewindestangen-Sonderzuschnitt, mit demselben Klartext und demselben Symbol. Der
    // Katalogstein bleibt ohne eigene Angabe: seine Teileart entsteht wie bei den regulaeren
    // Steinen aus dem nach [P-14] aufgeloesten Produkt.
    ...(sonder ? { art: "sonder", art_label: ART_LABEL.sonder, art_symbol: ART_SYMBOL.sonder } : {}),
  });
  // OHNE Ausgleichslage entstehen die vier Zeilen GAR NICHT — nicht einmal als Menge-0-Zeile
  // (#133/#134): eine solche Zeile behauptete eine Lage, die diese Wand nicht hat.
  const agItems = agH > 0
    ? [agPos("i3", false), agPos("i2", false), agPos("i3", true), agPos("i2", true)] : [];
  const steinItems = [
    { key: "i3",          label: "Stein i3 (375 mm)",                 unit: "Stk", menge: b.i3 },
    { key: "i2",          label: "Stein i2 (250 mm)",                  unit: "Stk", menge: b.i2 },
    ...agItems,
  ].filter((s) => s.menge > 0);
  // Jede Zeile nennt die Wand, an der sie verbaut wird ([P-19]) — auch die Mengenpositionen
  // ohne Einzelteil-Identität (Steine, Muttern, Bleche, Dichtstreifen).
  // Runde 3 (Felix Bauroth 13.12.2026): Reihenfolge = MONTAGEREIHENFOLGE, jede Baugruppe mit ihren
  // Teilen direkt darunter: Bodenanschluss → Steine mit Stossfugendichtung → Seitenanschluss →
  // Gewindestangen (Unten, Mitte, Oben, vormontierte Teile, Spannstueck) → Abdeckblech →
  // oberer Abschluss (Spannplatte, Spannmutter bzw. Spannblech oben) → Deckenanschluss.
  return _mitWand(b.wand, [
    // 1) Bodenanschluss (unteres Spannblech)
    // [A-10]/[A-12] Bodenblech: je verwendeter Standardlänge und je Sonder-Fertigmaß eine
    // eigene Position — keine Modulzählung mehr. `mass_mm` ist das RASTERMASS (der
    // Preis-Diskriminator gegen das Katalogprodukt nach [P-14]), `fertigmass_mm` das reale
    // BAUTEILMASS (Rastermaß − 2 mm). Das Bauteilmaß ist damit ausgewiesen UND macht die
    // Positionskennung nach [P-20] je Länge eindeutig. Der Sonderzuschnitt trägt seine eigene
    // Rolle (`blech_boden_sonder`, nicht wählbar, nicht bepreist — wie `rod_sonder`).
    ...(b.blech_boden_teile
      ? b.blech_boden_teile.map(t => t.art === "sonder"
        ? { key: "blech_boden_sonder",
            label: "Spannblech unten Sonderzuschnitt " + _semNum(t.bauteil_mm) + " mm (Raster "
              + _semNum(t.raster_mm) + " mm, " + bdTxt + ")",
            unit: "Stk", menge: t.anzahl, mass_mm: t.raster_mm, fertigmass_mm: t.bauteil_mm }
        : { key: "blech_boden",
            label: "Spannblech unten " + _semNum(t.raster_mm) + " mm (Bauteilmaß "
              + _semNum(t.bauteil_mm) + " mm, " + bdTxt + ")",
            unit: "Stk", menge: t.anzahl, mass_mm: t.raster_mm, fertigmass_mm: t.bauteil_mm })
      : [{ key: "blech_boden", label: "Spannblech-unten-Modul (" + bdTxt + ")", unit: "Stk",
           menge: b.stahlblech_module_boden }]),
    // [A-18] Ausgleichsblech: EINE Position, Menge = Zahl der Ausgleichspunkte ([A-20]…[A-23]).
    // Die Stelle ist bewusst gewaehlt und nicht beliebig: das Blech liegt UNTER dem Bodenblech,
    // es steht deshalb unmittelbar hinter dessen Gruppe und VOR dem Spannblech oben. Eine Einfuegung
    // dahinter verschoebe die Dichtstreifen aus ihrer geprueften Lage am Listenende ([A-6]);
    // so bleibt jede bestehende Position in ihrer relativen Ordnung.
    // Kein `mass_mm`/`fertigmass_mm`: die Rolle hat keinen Maß-Diskriminator, weil es keinen
    // maßgebenden WANDwert gibt, an dem sich das Blech messen liesse (anders als Bodenblech
    // ↔ Modullaenge oder Stange ↔ Stangenlaenge) — ein Maß hier waere ein erfundener Bezug.
    // Auch NICHT `nachrichtlich`: das ist eine echte Einbauposition und keine zweite
    // Ausdrucksform einer schon gezaehlten Ware ([A-6]) — sie wird regulaer bepreist ([P-14]).
    { key: "ausgleichsblech", label: "Ausgleichsplatte", unit: "Stk",
      menge: b.ausgleichspunkte },
    { key: "senkkopf",    label: "Sechskantschraube M10×25 (Spannblech unten)",     unit: "Stk", menge: b.senkkopfschrauben },
    // Runde 3: die Kopplungsmutter am Fuß ist ein LOSES Teil des Bodenanschlusses (keiner
    // Gewindestangen-Baugruppe zugehoerig) und steht deshalb in dessen Gruppe.
    ...(b.kopplungsmuttern_basis > 0 ? [
      { key: "kupplung_fuss", rolle: "kupplung", label: "Kopplungsmutter (Spannblech unten)",
        unit: "Stk", menge: b.kopplungsmuttern_basis },
    ] : []),
    // 2) Steine und Stossfugendichtung
    ...steinItems,
    // Nur bei abgedichteter Wand — an unveraenderter Stelle in der Liste ([A-6]/#71).
    // Die Bezeichnungen sind NEUTRAL: WAS in die Stossfuge kommt (Dichtstreifen,
    // Gipsfaserstreifen …), entscheidet das in Modul 1 gewaehlte Produkt der Rolle
    // `dicht_stk`. Diese Liste kennt keine Produktwahl; `stuecklistePositionen()`
    // (sembla-export.js) benennt die Einbauposition nach dem eindeutig aufgeloesten Produkt
    // (`positionsLabel`). Ohne Katalog/Wahl bleibt es bei dieser neutralen Bezeichnung.
    ...(_abgedichtet(w) ? [
    { key: "dicht_stk",   label: DICHT_STK_LABEL,                     unit: "Stk", menge: b.stossfugen },
    { key: "dicht",       label: "Stoßfugen-Abdichtung – Gesamtlänge", unit: "m",   menge: +((b.dichtstreifen_mm / 1000).toFixed(2)),
      nachrichtlich: true },
    ] : []),
    // T10: gewaehlte Variante — EINE Zeile je Stossfuge (wie `dicht_stk`), eigene Rolle je
    // Variante. Eine nachrichtliche Gesamtlaenge gibt es dafuer (noch) nicht: die Einheit der
    // neuen Produkte (Stueck je Fuge oder Rollenware) ist nicht festgelegt.
    ...(() => { const v = _dichtVariante(w);
      return v ? [{ key: v.key, label: v.label, unit: "Stk", menge: b.stossfugen }] : []; })(),
    // 3) Seitenanschluss
    // T10 (Felix Bauroth 13.12.2026) Winkel Seitenanschluss an Wandenden mit Brandschutzfuge:
    // Menge = Zahl der abgeleiteten Winkel (`seitenanschlussWinkel`, Regelfall 2 je Ende), je
    // Winkel 2 Schrauben. Ohne Winkel keine Zeile (wie beim Deckenanschluss). Die Stelle hinter
    // dem Deckenanschluss laesst jede bestehende Position in ihrer relativen Ordnung.
    ...(() => {
      const n = seitenanschlussWinkel(w).winkel.length;
      return n > 0 ? [
        { key: SEITENANSCHLUSS_TEILE.winkel.key, label: SEITENANSCHLUSS_TEILE.winkel.label, unit: "Stk", menge: n },
        { key: SEITENANSCHLUSS_TEILE.schraube.key, label: SEITENANSCHLUSS_TEILE.schraube.label, unit: "Stk",
          menge: n * SEITENANSCHLUSS_SCHRAUBEN_JE_WINKEL },
      ] : [];
    })(),
    // 4) Gewindestangen-Baugruppen, darunter die vormontierten Teile, zuletzt das Spannstueck
    ...rodStdItems,
    ...rodSonderItems,
    // Kopplungsmuttern sind bauteilgleich ([P-18]): Stangenstoß und Fußanschluss verwenden
    // DASSELBE Produkt (eine Katalogrolle `kupplung`), stehen aber nach EINBAUSTELLE als zwei
    // Positionen: die Muttern am Stangenstoß werden vorkonfektioniert (an die Gewindestange
    // geklebt), auf der Baustelle wird nur die unterste Mutter am Bodenblech gesetzt
    // (Entscheid 2026-10). `rolle` benennt die Verwendungsrolle der Fußzeile ausdrücklich —
    // ihr Schlüssel `kupplung_fuss` ist KEINE eigene Rolle; Produkt- und Preisauflösung
    // ([P-14]) sowie die Baugruppenauflösung lesen `rolle` vor `key`. Menge 0 ⇒ keine Zeile
    // (ohne Stangenstoß gibt es keine vorkonfektionierte Mutter, ohne Fuß keine Fußmutter).
    ...[
      // T10: Bestandteil der Gewindestangen-Baugruppen — Menge unveraendert die des Kerns.
      // Runde 3: `lose` = Teile, die an keiner Stange vormontiert sind (der Plan fuehrt nur sie).
      { key: "kupplung",      rolle: "kupplung", label: "Kopplungsmutter Stangenstoß (vormontiert an der Gewindestange)",
        unit: "Stk", menge: b.verbindungsmuttern, bestandteil: true,
        lose: Math.max(0, b.verbindungsmuttern - (b.km_in_baugruppen || 0)) },
    ].filter((k) => k.menge > 0),
    // [A-25] Einlegeblech und Mutter am Zwischenspannpunkt: je wirksamem Punkt genau EIN Blech
    // und genau EINE Mutter ([A-14]/[A-16]) — zwei GETRENNTE Positionen, weil es zwei
    // verschiedene Bauteile aus zwei verschiedenen Kategorien sind (Blech/Platte bzw.
    // Verbrauchsmaterial) und [P-14] je Position genau ein Katalogprodukt auflöst.
    // Kein `mass_mm`/`fertigmass_mm`: die Rollen haben keinen Maß-Diskriminator, weil es keinen
    // maßgebenden WANDwert gibt, an dem sich Blech oder Mutter messen liessen — ein Maß hier waere
    // ein erfundener Bezug. Auch NICHT `nachrichtlich`: das sind echte Einbaupositionen ([A-6]),
    // sie werden regulaer bepreist ([P-14]). Ein Zwischenspannpunkt ist KEIN Anker:
    // `spannplatten`/`spannmuttern` aus [A-2]/[A-3] bleiben davon unberührt.
    // Die MUTTER ist Bestandteil der Gewindestangen-Baugruppe, auf der der Punkt liegt (Regel
    // „Gewindestange Mitte“, T10). Menge unveraendert die des Kerns; liegt ein Punkt keiner Stange
    // zu (Konfliktsegment ohne Stuecke, Punkt auf einem Stoss), wird der lose Teil benannt.
    // Das EINLEGEBLECH ist NICHT vormontiert (Felix Bauroth 16.12.2026) — es steht weiter unten
    // als eigene Position (`einlegeblechItem`) direkt hinter den Gewindestangen.
    ...(() => {
      const lose = Math.max(0, b.zwischenpunkte - (b.eb_in_baugruppen || 0));
      const typen = ["unten", "mitte", "oben"].filter((t) => b.stangenBaugruppen
        .some((g) => g.typ === t && g.einlegeblech > 0)).map((t) => STANGEN_TYP_KURZ[t]);
      const zus = typen.length
        ? ", vormontiert an Gewindestange " + typen.join("/") + (lose ? ", " + lose + " lose" : "")
        : "";
      return [
        { key: "zp_mutter", label: "Mutter Einlegeblech M10,8 DIN 934 (von oben" + zus + ")", unit: "Stk",
          menge: b.zwischenpunkte, bestandteil: true, lose },
      ];
    })(),
    ...rodRestItems,
    // [A-25] Einlegeblech (Felix Bauroth 16.12.2026): LOSES Teil, eigene Position mit der vollen
    // Menge (= Zahl der wirksamen Zwischenspannpunkte). „Einlegebleche gehören zu den
    // Gewindestangen“: die Position steht direkt hinter den Gewindestangen-Zeilen (Baugruppen,
    // vormontierte Teile, Spannstück) und VOR dem Abdeckblech. Alle uebrigen Positionen behalten
    // ihre relative Ordnung ([A-18]: Bodenblech → Ausgleichsblech; [A-6]: Dichtstreifen).
    { key: "einlegeblech", label: "Einlegeblech (Zwischenspannpunkt)", unit: "Stk",
      menge: b.zwischenpunkte },
    // 5) Baugruppe Abdeckblech
    // Runde 3 (Felix Bauroth 13.12.2026) Baugruppe ABDECKBLECH auf der Steinoberkante (unter den
    // Spannplatten): je Laenge eine Position wie beim Bodenblech, darunter die Gipsfaserstreifen
    // (2 je Blech, gleiche Laenge) und die Bohrschrauben (T81: die gesetzten Schrauben nach der
    // Lochlogik, `abdeckblechBelegung`). Gezeichnet nur im Planexport (Option „Abdeckbleche“).
    // Dicke 0,5 mm ohne Rechenwirkung; entfaellt bei Spannblech oben (Runde 4, `hatSpannblechOben`).
    ...(b.abdeckbleche ? [
      ...b.abdeckbleche.map((t) => ({ key: "abdeckblech",
            label: "Abdeckblech " + _semNum(t.raster_mm) + " mm (Bauteilmaß "
              + _semNum(t.bauteil_mm) + " mm)",
            unit: "Stk", menge: t.anzahl, mass_mm: t.raster_mm, fertigmass_mm: t.bauteil_mm,
            baugruppe_abdeckblech: true })),
      ...b.abdeckbleche.map((t) => ({
        key: "gipsfaser_abdeckblech",
        label: "Gipsfaserstreifen Abdeckblech " + _semNum(t.raster_mm) + " mm (Bauteilmaß "
            + _semNum(t.bauteil_mm) + " mm)",
        unit: "Stk", menge: ABDECKBLECH_GIPSFASER_JE_BLECH * t.anzahl,
        mass_mm: t.raster_mm, fertigmass_mm: t.bauteil_mm, bestandteil_abdeckblech: true })),
      // T81: tatsaechlich gesetzte Schrauben beider Seiten (`abdeckblechBelegung`), ohne Puffer.
      { key: "bohrschraube_gipsfaser", label: "Bohrschraube Gipsfaserstreifen",
        unit: "Stk", menge: b.abdeckblech_schrauben || 0,
        bestandteil_abdeckblech: true },
    ].filter((x) => x.menge > 0) : []),
    // 6) Oberer Abschluss
    { key: "spannplatte", label: "Spannplatte",                       unit: "Stk", menge: b.spannplatten },
    { key: "spannmutter", label: "Spannmutter M10,8 ISO 4033",        unit: "Stk", menge: b.spannmuttern },
    // KEINE Unterlegscheibe am Wandabschluss (Fachauskunft 2026-09-08, hebt #92 auf): am
    // normalen oberen Wandabschluss gibt es sie am Spannglied nicht — die Spannmutter sitzt
    // unmittelbar auf der Spannplatte. Scheiben treten allein am DECKENANSCHLUSS auf (dort
    // zwei) und kommen mit dessen Baugruppe, nicht als eigene Position am Wandabschluss.
    // #92 hatte sie als „vorläufig, fachlich unbestätigt" eingeführt und je Spannplatte
    // gezählt; das war eine bepreiste Position für ein Bauteil, das an dieser Einbaustelle
    // nicht verbaut wird. Die Position ist deshalb ersatzlos entfallen und NICHT auf Menge 0
    // gesetzt: eine Zeile mit 0 behauptet weiter eine Einbaustelle ([P-14]).
    // [A-1] Das Spannblech oben traegt SEINE EIGENE Dicke aus `top_plate` — bis hierher stand hier
    // die BODENblechdicke (`bom.stahlblech_dicke_mm`), also das Mass eines anderen Bauteils.
    { key: "blech_kopf",  label: "Spannblech oben – Modul (" + kbdTxt + ")",   unit: "Stk", menge: b.stahlblech_module_kopf },
    // 7) Deckenanschluss
    // [P-24]/#95 Deckenanschluss: je Anschlusspunkt genau EINE Baugruppe — hier stehen ihre
    // Einzelteile FLACH ([P-19]), jede Verwendungsstelle als eigene Position, weil der
    // Rollenschluessel zugleich der Stuecklistenschluessel ist ([P-13]): die beiden Scheiben
    // sitzen an zwei verschiedenen Stellen und bleiben zwei Positionen, und die Sechskantschraube
    // des Winkelstosses ist nicht die am Fuss (`senkkopf`). Zusammengelegt wird nichts.
    //
    // Die Stueckzahl je Punkt ist die FACHVORGABE vom 2026-09-08 ([P-24]) und wird nirgends
    // abgeleitet: je ein Winkel Wand und Winkel Decke, je zwei Schrauben, Scheiben, Anker,
    // Bohrschrauben und Scheiben zur Bohrschraube. Sie steht hier aus demselben Grund wie „ein
    // Einlegeblech je Zwischenspannpunkt" ([A-25]): die ZAHL DER EINBAUSTELLEN kommt aus dem
    // Rechenkern, die Zusammensetzung einer Einbaustelle ist eine Fachvorgabe. Die Baugruppe des
    // Katalogs nennt dieselben Mengen; weicht sie ab, bleibt die ausgewiesene Menge die hier
    // gerechnete und die Abweichung wird von der Aufloesung BENANNT ([P-9]).
    //
    // SPANNPLATTE UND SPANNMUTTER stehen ausdruecklich NICHT hier: der Deckenanschluss fuehrt
    // dieselbe Platte und dieselbe Mutter wie der Wandabschluss, und der Rechenkern zaehlt sie
    // an dieser Achse bereits ([A-3]). Sie hier erneut zu zaehlen waere genau die
    // Doppelzaehlung, die [P-24] ausschliesst.
    //
    // OHNE Anschlusspunkt gibt es die Positionen GAR NICHT — keine Zeile mit Menge 0: eine
    // solche Zeile behauptet weiter eine Einbaustelle und waere nach [P-14] eine bepreisbare
    // Position ohne Bauteil (derselbe Grund, aus dem die Unterlegscheibe am Wandabschluss
    // ersatzlos entfallen ist). Dasselbe gilt fuer ein Altbundle ohne die Punktliste ([P-9]).
    //
    // Die Stelle ist bewusst gewaehlt: unmittelbar hinter der Zwischenpunktgruppe und VOR der
    // Bodenblechgruppe. Damit bleiben die geprueften Nachbarschaften Spannplatte -> Einlegeblech
    // -> Mutter Einlegeblech, Bodenblech -> Ausgleichsblech -> Spannblech oben ([A-18]) und die Lage
    // der Dichtstreifen am Listenende ([A-6]) unberuehrt; jede bestehende Position behaelt ihre
    // relative Ordnung.
    //
    // Kein `mass_mm`/`fertigmass_mm`: keine dieser Rollen hat einen Maß-Diskriminator, weil es
    // keinen maßgebenden WANDwert gibt, an dem sich Winkel, Schraube, Scheibe oder Anker messen
    // liessen — ein Maß hier waere ein erfundener Bezug. Auch NICHT `nachrichtlich`: das sind
    // echte Einbaupositionen und werden regulaer bepreist ([P-14]).
    ...(b.deckenanschlusspunkte > 0 ? DECKENANSCHLUSS_TEILE.map(t => ({
      key: t.key, label: t.label, unit: "Stk", menge: t.je_punkt * b.deckenanschlusspunkte
    })) : []),
  ]);
}

// ------------------------------------------------- Baugruppen-Aufloesung ([P-23], #94)
//
// Ein Set ist die DEFINITIONSEBENE des Katalogs ([P-21]); die Stueckliste bleibt FLACH ([P-19]).
// Aufgeloest wird an GENAU DIESER STELLE — kein weiterer Leser (Modul 4, `stuecklistePositionen`,
// Gesamtstueckliste, zentraler Export, Zeichnungsblatt) rechnet Baugruppen nach.
//
// Die Aufloesung ist eine RE-AUSDRUECKUNG des gerechneten Standes und KEINE zweite Mengenquelle:
// je Instanz traegt eine Set-Position ihre Menge bei, und genau diese Menge wird der flachen
// Position zuvor ABGEZOGEN. Die ausgewiesene Menge je Position bleibt damit exakt die des
// Rechenkerns — es gibt keine Doppelzaehlung und keine erfundene Menge ([P-9]).

/**
 * Instanzquelle je Baugruppe: welches Feld der Core-BOM die Zahl der real eingebauten
 * Baugruppen DIESER Wand nennt.
 *
 * Die Bindung liegt HIER und nicht im Katalog: die Instanzzahl ist eine Aussage des
 * RECHENKERNS ueber die Wand und keine Katalogangabe — sie im Katalog zu fuehren hiesse,
 * eine gerechnete Zahl konfigurierbar zu machen ([P-6]). Der Katalog definiert allein,
 * WORAUS eine Baugruppe besteht ([P-21]).
 *
 * `set-wandabschluss` -> `wandabschluesse`: der Rechenkern zaehlt je Anker mit Spannplatte eine
 * Platte (Segmentfuss ueber einer Oeffnung und Segmentkopf, sofern nicht Spannblech oben). Genau dort
 * sitzt der obere Abschluss — ABZUEGLICH der Achsen, die ihn als DECKENANSCHLUSS ausfuehren
 * ([P-24]: genau eine von zwei Ausfuehrungen, nie beide). Der Abzug liegt in `semblaBom()` und
 * nicht hier, weil er eine Aussage ueber die WAND ist und keine ueber die Baugruppe. Die
 * Muttern, die unmittelbar auf dem SPANNBLECH OBEN sitzen, stehen in `spannmuttern` und gehoeren
 * KEINER Baugruppe an — sie bleiben flacher Rest (s. u.).
 *
 * `set-deckenanschluss` -> `deckenanschlusspunkte`: die LAENGE der vom Rechenkern gerechneten
 * Punktliste ([A-26]/[A-27]) — je Anschlusspunkt genau eine Baugruppe. Bis zu diesem Paket gab
 * es dafuer keine Einbaustelle im Kern; die Baugruppe blieb deshalb ausdruecklich unaufgeloest
 * und wurde benannt gemeldet.
 *
 * Beide Quellen zusammen ergeben exakt `spannplatten` — keine Achse traegt zwei Baugruppen, und
 * die ausgewiesene Zahl der Spannplatten bewegt sich durch die Aufloesung nicht.
 *
 * Eine Baugruppe ohne Eintrag hier hat keine bekannte Instanzquelle: sie wird BENANNT GEMELDET
 * und bleibt unaufgeloest — eine Anzahl wird nicht geraten ([P-9]).
 */
export const SET_INSTANZQUELLE = {
  "set-wandabschluss": "wandabschluesse",
  "set-deckenanschluss": "deckenanschlusspunkte",
};

/** Ganze Zahl ab 1 (Set-Positionsmenge nach [P-21])? */
function _ganzAb1(v) { const n = Number(v); return Number.isInteger(n) && n >= 1; }

/** Traegt die Set-Position eine nicht leere Angabe in diesem Feld? */
function _ref(pos, feld) {
  const v = pos ? pos[feld] : undefined;
  if (v === undefined || v === null) return null;
  const t = String(v).trim();
  return t === "" ? null : t;
}

/**
 * Baugruppen des wirksamen Katalogs in Einzelteilmengen aufloesen — REIN, ohne Speicherzugriff
 * und ohne Katalogimport: der wirksame Katalog wird DURCHGEREICHT, nicht geladen (der
 * Mengenbaustein darf nicht an die Katalog- oder Speicherschicht haengen; der Rechenkern ist
 * keine von beiden).
 *
 * Weil der Rollenschluessel ZUGLEICH der Stuecklistenschluessel ist ([P-13]), braucht die
 * Zuordnung Rolle -> Position keine zweite Achse und keine Rollentabelle — einzige Ausnahme ist
 * eine Position mit ausdruecklichem `rolle`-Feld (Kopplungsmutter Fuß, [P-18]), gelesen ueber
 * `positionsRolle()`. Eine Verwendungsstelle ohne Position in dieser Wand und eine mehrfach
 * belegte (mehrere Standardlaengen je Fertigmass, [Z-2], oder mehrere Einbaustellen derselben
 * Rolle, [P-18]) sind deshalb nicht eindeutig zuordenbar und werden GEMELDET, nicht geraten.
 *
 * @param {Array<any>} items flache Positionen dieser Wand
 * @param {any} b Mengen aus `semblaBom(w)`
 * @param {any} katalog wirksamer Bauteilkatalog (oder null)
 * @returns {{instanzen:Array<{set:string,name:string,feld:string,anzahl:number}>,
 *   positionen:Array<{set:string,key:string,je_instanz:number,stueck:number}>,
 *   mengen:Map<string,number>, meldungen:string[]}|null} null = keine Baugruppen im Spiel
 */
function _setAufloesung(items, b, katalog) {
  const sets = (katalog && Array.isArray(katalog.sets)) ? katalog.sets : [];
  if (!sets.length) return null;
  const produkte = (katalog && Array.isArray(katalog.produkte)) ? katalog.produkte : [];

  const jeKey = new Map();
  for (const it of items) jeKey.set(positionsRolle(it), (jeKey.get(positionsRolle(it)) || 0) + 1);
  const basisJeKey = new Map();
  for (const it of items) if (jeKey.get(positionsRolle(it)) === 1) basisJeKey.set(positionsRolle(it), it.menge);

  const meldungen = [], instanzen = [], positionen = [], beitrag = new Map();

  for (const s of sets) {
    const id = String((s && s.id) || "").trim();
    const name = String((s && s.name) || "").trim() || id || "ohne Namen";
    const feld = Object.prototype.hasOwnProperty.call(SET_INSTANZQUELLE, id)
      ? SET_INSTANZQUELLE[id] : null;
    if (!feld) {
      meldungen.push("Baugruppe „" + name + "“ hat keine bekannte Instanzquelle im "
        + "Rechenkern — sie wird nicht aufgelöst, und eine Anzahl wird nicht geraten.");
      continue;
    }
    const anzahl = Number(b[feld]) || 0;
    instanzen.push({ set: id, name, feld, anzahl });
    if (anzahl <= 0) continue;   // diese Einbaustelle gibt es an dieser Wand nicht
    const liste = (s && Array.isArray(s.positionen)) ? s.positionen : [];
    for (let i = 0; i < liste.length; i++) {
      const pos = liste[i];
      const nr = "Baugruppe „" + name + "“, Position " + (i + 1) + ": ";
      const refP = _ref(pos, "produkt"), refR = _ref(pos, "rolle");
      let key = null;
      if (refP && refR) {
        meldungen.push(nr + "es ist genau eine Angabe zulässig — entweder ein Produkt "
          + "oder eine Verwendungsrolle, nicht beides.");
        continue;
      } else if (refR) {
        key = refR;
      } else if (refP) {
        const p = produkte.find(x => x && String(x.id) === refP);
        if (!p) {
          meldungen.push(nr + "Produkt „" + refP + "“ ist im wirksamen Katalog nicht "
            + "vorhanden.");
          continue;
        }
        const rl = (Array.isArray(p.rollen) ? p.rollen : []).map(String);
        if (rl.length !== 1) {
          meldungen.push(nr + "Produkt „" + refP + "“ nennt "
            + (rl.length === 0 ? "keine" : "mehrere") + " Verwendungsrollen — die "
            + "Einbaustelle ist damit nicht eindeutig.");
          continue;
        }
        key = rl[0];
      } else {
        meldungen.push(nr + "weder ein Produkt noch eine Verwendungsrolle angegeben.");
        continue;
      }
      if (!_ganzAb1(pos && pos.menge)) {
        meldungen.push(nr + "Menge „" + String(pos && pos.menge) + "“ ist keine ganze "
          + "Zahl ab 1.");
        continue;
      }
      if (!jeKey.has(key)) {
        meldungen.push(nr + "Verwendungsstelle „" + key + "“ führt in der "
          + "Stückliste dieser Wand keine Position — die Baugruppe bleibt dort "
          + "unaufgelöst.");
        continue;
      }
      if (jeKey.get(key) > 1) {
        meldungen.push(nr + "Verwendungsstelle „" + key + "“ trägt mehrere "
          + "Positionen (je Fertigmaß oder Einbaustelle eine) — die Zuordnung ist nicht eindeutig und "
          + "wird nicht geraten.");
        continue;
      }
      const stueck = anzahl * Number(pos.menge);
      beitrag.set(key, (beitrag.get(key) || 0) + stueck);
      positionen.push({ set: id, key, je_instanz: Number(pos.menge), stueck });
    }
  }

  const mengen = new Map();
  for (const [key, stueck] of beitrag) {
    const basis = basisJeKey.has(key) ? basisJeKey.get(key) : 0;
    // Abgezogen wird nur, was der Rechenkern an dieser Einbaustelle wirklich fuehrt; der
    // verbleibende REST gehoert keiner Baugruppe (die Spannmutter unmittelbar auf dem
    // Spannblech oben) und bleibt flach stehen. Fordert eine Baugruppe MEHR, bleibt die
    // ausgewiesene Menge die gerechnete und die Abweichung wird benannt ([P-9]).
    const gedeckt = Math.min(stueck, basis);
    if (stueck > basis) {
      meldungen.push("Baugruppen fordern " + stueck + "× „" + key + "“, der "
        + "Rechenkern führt an dieser Wand " + basis + " — die ausgewiesene Menge "
        + "bleibt die gerechnete; es wird nichts erfunden.");
    }
    const rest = basis - gedeckt;          // nicht von einer Baugruppe erfasst
    mengen.set(key, rest + gedeckt);       // flacher Rest + aufgeloeste Einzelteile
  }
  return { instanzen, positionen, mengen, meldungen };
}

/**
 * KANONISCHE Positionsliste der Stueckliste ([P-19]) — die flachen Bauteile dieser Wand,
 * mit den Baugruppen des wirksamen Katalogs in Einzelteile aufgeloest ([P-23]).
 *
 * OHNE Katalog (oder ohne Baugruppen darin) ist der Rueckgabewert bit-gleich der flachen
 * Liste: es gibt keinen zweiten Rechenweg und keinen Unterschied zum Stand vor den Baugruppen.
 * Die Ausgabe bleibt FLACH — keine Vater-Kind-Beziehung, keine Baugruppenzeile, keine neue
 * Position und kein geaendertes `key`/`mass_mm`/`fertigmass_mm` (die Positionskennung nach
 * [P-20] haengt daran).
 *
 * @param {any} w Wandelement @param {any} [katalog] wirksamer Bauteilkatalog
 */
export function semblaBomItems(w, katalog = null) {
  const b = semblaBom(w);
  const items = _flachePositionen(w, b);
  const auf = _setAufloesung(items, b, katalog);
  if (!auf || !auf.mengen.size) return items;
  return items.map(it => (auf.mengen.has(positionsRolle(it))
    ? { ...it, menge: auf.mengen.get(positionsRolle(it)) } : it));
}

/**
 * Nachweis der Baugruppen-Aufloesung ([P-23]) — welche Baugruppen mit welcher Instanzzahl
 * gegriffen haben und was NICHT aufloesbar war. Reine Leseansicht fuer die Oberflaeche und die
 * Tests; `semblaBomItems()` bleibt eine reine Positionsliste und benutzt dieselbe Ableitung
 * (es gibt nur eine).
 *
 * Eine unaufloesbare Baugruppenposition steht hier BENANNT und wird nirgends stillschweigend
 * uebergangen; sie erzeugt weder eine Position noch eine Menge.
 *
 * @param {any} w Wandelement @param {any} [katalog] wirksamer Bauteilkatalog
 * @returns {{instanzen:Array<{set:string,name:string,feld:string,anzahl:number}>,
 *   positionen:Array<{set:string,key:string,je_instanz:number,stueck:number}>,
 *   meldungen:string[]}}
 */
export function semblaBomSets(w, katalog = null) {
  const b = semblaBom(w);
  const auf = _setAufloesung(_flachePositionen(w, b), b, katalog);
  return auf
    ? { instanzen: auf.instanzen, positionen: auf.positionen, meldungen: auf.meldungen }
    : { instanzen: [], positionen: [], meldungen: [] };
}

/**
 * Verwendungsrolle des Bauteilkatalogs einer Stuecklistenposition ([P-13]): im Regelfall ihr
 * `key`. Nur wo dasselbe Produkt an zwei Einbaustellen als zwei Positionen steht (Kopplungsmutter
 * Stangenstoß / Fuß, [P-18]), nennt die Position ihre Rolle ausdruecklich in `rolle` — dieselbe
 * Regel wie `loesePreis()` in `sembla-katalog.js`.
 * @param {{key:string, rolle?:string}} it
 */
export function positionsRolle(it) { return (it && it.rolle) || (it && it.key); }

/** Wandreferenz an jede Position schreiben ([P-19]) — ohne die Positionsreihenfolge zu ändern. */
function _mitWand(wand, items) { return items.map(it => ({ wand, ...it })); }

/**
 * Einheitliche Mengen-Formatierung für Zeilen (Stück vs. Meter).
 * @param {{unit:string, menge:number}} it
 */
export function semblaBomMenge(it) {
  if (it && it.unit === "m") return _semNum(+(it.menge).toFixed(2)) + " m";
  return _semNum(it ? it.menge : 0) + "×";
}
