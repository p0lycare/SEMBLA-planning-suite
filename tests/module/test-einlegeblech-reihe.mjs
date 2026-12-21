// T133 (Felix Bauroth 21.12.2026): Einlegeblech-Lage je Wand + Pruefleisten-Hinweise ([A-15]).
import { buildWall } from "../../docs/shared/sembla-core.js";
import { einlegeblechHinweise, einlegeblechReiheVon } from "../../docs/shared/sembla-wandanlage.js";
let ok = 0, fail = 0;
const t = (n, f) => { try { f(); ok++; console.log("  ok  " + n); } catch (e) { fail++; console.log("  FAIL " + n + "\n     " + e.message); } };
const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((m || "") + " " + JSON.stringify(a) + " != " + JSON.stringify(b)); };

const w3 = (id, h, ps, ag) => buildWall(id, 2000, h, [], null, ps || null, [], null, ag === true);
const els = { a: w3("a", 3000), b: w3("b", 2600), c: w3("c", 3000, { einlegeblech_reihe: 5 }) };
const store = (ids) => ({
  wandVerortung: () => ({ geschoss: { waende: ids.map((id) => ({ id })) } }),
  holeElement: (id) => ({ name: "W" + id, wandelement: els[id] }),
});

t("Reihe je Wand: Automatik / fest", () => {
  eq(einlegeblechReiheVon(els.a).reihe, 8);
  eq(einlegeblechReiheVon(els.b).reihe, 7);
  const c = einlegeblechReiheVon(els.c);
  eq([c.reihe, c.fest, c.reihe_fehlt], [5, true, false]);
  eq(einlegeblechReiheVon(w3("x", 2955, null, true)).reihe, 8);
});
t("Hinweis: Waende im Geschoss mit unterschiedlichen Reihen", () => {
  const h = einlegeblechHinweise(store(["a", "b", "c"]), "a", els.a);
  eq(h.length, 1);
  if (!/unterschiedliche Reihen/.test(h[0]) || !/Reihe 7: Wb/.test(h[0]) || !/Reihe 8: Wa/.test(h[0])) throw new Error(h[0]);
});
t("kein Hinweis bei gleichen Reihen", () => {
  eq(einlegeblechHinweise(store(["a", "a"]), "a", els.a), []);
});
t("Hinweis: feste Reihe gibt es nicht -> Automatik", () => {
  const w = w3("z", 3000, { einlegeblech_reihe: 40 });
  const h = einlegeblechHinweise(store(["z"]), "z", w);
  if (h.length !== 1 || !/Reihe 40 gibt es in dieser Wand nicht/.test(h[0]) || !/Reihe 8/.test(h[0])) throw new Error(JSON.stringify(h));
});
console.log(`\n${ok}/${ok + fail} ok`);
process.exit(fail ? 1 : 0);
