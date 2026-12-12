// Nachgebautes, ANONYMES Testprojekt fuer das neue Planlayout (T6, Felix 12.12.2026).
//
// Ein Geschoss „EG“ mit fuenf Waenden; Wand 1 bildet die Musterwand der Vorlage nach
// (5250 × 3000 mm, Durchbruch oben links, Verzahnung mit einer kreuzenden Wand, F30,
// Brandschutzfuge links, Stossfuge rechts). Alle Namen und Kopfdaten sind erfunden —
// keine Kundendaten, keine Fixture-Dateien.
import { buildWall, Opening } from "../../docs/shared/sembla-core.js";
import * as MAPPE from "../../docs/shared/sembla-projektmappe.js";
import { standardEingaben } from "../../docs/shared/storage.js";

const PS = { rod_lengths_mm: [1050, 820], rod_rest_mm: 100, force_kN: 20 };

/** @returns {{mappe:any, geschossId:string, elemente:any[], leseEingaben:(id:string)=>any}} */
export function testprojekt() {
  let m = MAPPE.leereMappe("Musterprojekt Planlayout", { gebaeude: "Haus 1", geschoss: "EG", hoehe_mm: 3000 });
  m = MAPPE.setzeKopfdaten(m, { bauherr: "Muster Bauherr GmbH\nMusterweg 1\n12345 Musterstadt",
    index: "A", gez: "XY" });
  const gs = m.gebaeude[0].geschosse[0].id;
  const wand = (id, x, y, richtung, laenge_grid) => {
    m = MAPPE.setzeWand(m, gs, { id, lage: { start_mm: { x, y }, richtung, laenge_grid } });
  };
  wand("w1", 0, 2062.5, "x", 42);
  wand("w2", 3812.5, 2000, "y", 16);
  wand("w3", 0, 4062.5, "x", 24);
  wand("w4", 6562.5, 0, "y", 24);
  wand("w5", 4500, 4062.5, "x", 16);

  const el = (id, L, ops = [], il = null, extra = {}) => {
    const we = buildWall(id, L, 3000, ops, null, PS, [], il);
    return { id, name: id, wandelement: Object.assign(we, extra) };
  };
  const elemente = [
    el("w1", 5250, [new Opening(3, 6, 13, 15, "durchbruch")], [{ g0: 30, g1: 31, start_parity: 0 }],
      { brandklasse: "F30", abdichtung: "abgedichtet", anschlussfugen: { links: "brandschutz", rechts: "stoss" },
        anschlussbauteile: { links: "rohbau", rechts: "rohbau" } }),
    el("w2", 2000, [], [{ g0: 0, g1: 1, start_parity: 1 }], { brandklasse: "F30" }),
    el("w3", 3000, [new Opening(8, 15, 0, 11, "tuer")]),
    el("w4", 3000, [], null, { brandklasse: "F30" }),
    el("w5", 2000),
  ];
  const E = standardEingaben();
  return { mappe: m, geschossId: gs, elemente, leseEingaben: () => E };
}
