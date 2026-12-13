import { autoAuslegung, nachweisPruefen } from "../../docs/shared/sembla-engine.js";
let pass=0,fail=0; const t=(n,fn)=>{try{fn();pass++;console.log("  ok  "+n);}catch(e){fail++;console.log("FAIL  "+n+"\n        "+e.message);}};
const A=(c,m)=>{if(!c)throw new Error(m||"assert");};
const base={ name:"W", length_mm:2000, height_mm:2600, openings:[], sides:null };

t("niedrige Last -> konvergiert, alle Nachweise ok", ()=>{
  const r=autoAuslegung({...base, load:{qk_area:0.5,gammaQ:1.5}});
  A(r.status==="konvergiert","status "+r.status);
  const v=r.wandelement.verification;
  A(v.nachweise.biegung.ok && v.nachweise.randdruck.ok && v.nachweise.schub.ok, "alle ok");
  A(v.governing && typeof v.governing.util==="number", "maßgebender Nachweis");
});
t("Nachweise: Biegung, Randdruck, Schub vorhanden", ()=>{
  const v=autoAuslegung({...base, load:{qk_area:0.5,gammaQ:1.5}}).wandelement.verification;
  A(v.nachweise.biegung && v.nachweise.randdruck && v.nachweise.schub, "3 Nachweise");
  A(v.nachweise.schub.V_Ed>=0 && v.nachweise.randdruck.sigma_Nmm2>=0, "Werte plausibel");
});
t("N-Optimierung: höhere Last -> höhere Vorspannkraft N", ()=>{
  const lo=autoAuslegung({...base, load:{qk_area:0.5,gammaQ:1.5}}).wandelement.verification.auslegung;
  const hi=autoAuslegung({...base, load:{qk_area:3.0,gammaQ:1.5}}).wandelement.verification.auslegung;
  A(hi.force_kN>lo.force_kN, "N steigt mit Last: "+hi.force_kN+" vs "+lo.force_kN);
});
t("min. Material: kleinste passende Kraft gewählt (Auslastung nahe/<=1)", ()=>{
  const v=autoAuslegung({...base, load:{qk_area:3.0,gammaQ:1.5}}).wandelement.verification;
  A(v.governing.util<=1+1e-9, "util<=1");
  A(v.governing.util>0.5, "nicht massiv überdimensioniert (kleinste Kraft): "+v.governing.util);
});
t("unmögliche Last -> nicht erfüllt", ()=>{
  const r=autoAuslegung({...base, load:{qk_area:20.0,gammaQ:1.5}});
  A(r.status==="nicht erfüllt","status "+r.status);
  A(r.wandelement.verification.governing.util>1,"util>1");
});
t("feste Vorspannkraft -> nur Strangabstand variiert (mehr Stränge bei Last)", ()=>{
  const lo=autoAuslegung({...base, prestress:{force_kN:30}, load:{qk_area:0.5,gammaQ:1.5}});
  const hi=autoAuslegung({...base, prestress:{force_kN:30}, load:{qk_area:3.0,gammaQ:1.5}});
  A(hi.wandelement.tension_columns.length>=lo.wandelement.tension_columns.length, "mehr/gleich Stränge");
});
t("Nachweis-Modus: feste Auslegung wird geprüft", ()=>{
  const bad=nachweisPruefen({...base, prestress:{max_span_grid:3,force_kN:10}, load:{qk_area:1.0,gammaQ:1.5}});
  const good=nachweisPruefen({...base, prestress:{max_span_grid:3,force_kN:60}, load:{qk_area:1.0,gammaQ:1.5}});
  A(bad.nachweis && good.nachweis, "Nachweis-Objekt");
  A(good.nachweis.governing.util < bad.nachweis.governing.util, "mehr Vorspannung -> geringere Auslastung");
});
t("Materialannahmen übersteuerbar (fcd senkt Randdruck-Reserve)", ()=>{
  const r=autoAuslegung({...base, load:{qk_area:0.5,gammaQ:1.5}, material:{fcd_Nmm2:5}});
  A(r.wandelement.verification.material.fcd_Nmm2===5, "fcd übernommen");
});

// ---- [A-10] Bodenblech-Vorratssatz ueberlebt die Auslegungsiteration -------------------
// `psOf` reicht die Prestress-Hardware Feld fuer Feld weiter. Faellt `blech_lengths_mm` dabei
// heraus, greift in JEDER Iteration der Core-Fallback (zulaessiger Satz 1250/625/375/250) — die
// Wand haette nach der Auslegung eine andere Blechaufteilung als davor, mit Laengen, die niemand
// gewaehlt hat. Geprueft wird deshalb am Ergebnis der VOLLEN Auslegung, nicht an psOf selbst.
const rasterMasse=(w)=>w.base_plate.teile.map(t=>t.raster_mm);

t("[A-10] gewaehlter Vorratssatz ueberlebt die Auto-Auslegung", ()=>{
  const r=autoAuslegung({...base, length_mm:4500,
    prestress:{blech_lengths_mm:[1250,250]}, load:{qk_area:0.5,gammaQ:1.5}});
  A(r.status==="konvergiert", "status "+r.status);
  A(JSON.stringify(r.wandelement.prestress.blech_lengths_mm)==="[1250,250]",
    "Vorratssatz im Wandelement: "+JSON.stringify(r.wandelement.prestress.blech_lengths_mm));
  const m=rasterMasse(r.wandelement);
  A(m.length>0 && m.every(x=>x===1250||x===250), "nur gewaehlte Rastermaße: "+m.join(","));
  A(m.reduce((a,b)=>a+b,0)===4500, "Teile decken die Wandlaenge: "+m.join("+"));
});

t("[A-10] Aufteilung ist vor und nach der Auslegung dieselbe", ()=>{
  const vorg={...base, length_mm:4500, prestress:{blech_lengths_mm:[1250,250]},
    load:{qk_area:0.5,gammaQ:1.5}};
  // Vor der Auslegung: derselbe Vorratssatz ohne Iteration (fester Nachweis-Modus).
  const fest=nachweisPruefen({...vorg, prestress:{...vorg.prestress, max_span_grid:3, force_kN:60}});
  const auto=autoAuslegung(vorg);
  A(JSON.stringify(rasterMasse(fest.wandelement))===JSON.stringify(rasterMasse(auto.wandelement)),
    "Aufteilung identisch: "+rasterMasse(fest.wandelement).join(",")+" vs "+rasterMasse(auto.wandelement).join(","));
});

t("[A-10] enger Vorratssatz erzwingt genau seine Laengen (kein Fallback-Blech)", ()=>{
  const r=autoAuslegung({...base, length_mm:3750,
    prestress:{blech_lengths_mm:[1250]}, load:{qk_area:0.5,gammaQ:1.5}});
  A(JSON.stringify(rasterMasse(r.wandelement))==="[1250,1250,1250]",
    "3x1250 statt Fallback-Kombination: "+rasterMasse(r.wandelement).join(","));
});

t("[A-10] ohne Feld gilt unveraendert der Core-Fallback", ()=>{
  const ohne=autoAuslegung({...base, length_mm:4500, load:{qk_area:0.5,gammaQ:1.5}});
  const eng =autoAuslegung({...base, length_mm:4500,
    prestress:{blech_lengths_mm:[250]}, load:{qk_area:0.5,gammaQ:1.5}});
  // Der Fallback nimmt groessere Teile des zulaessigen Satzes; der enge Satz kann das nicht.
  A(JSON.stringify(rasterMasse(ohne.wandelement))!==JSON.stringify(rasterMasse(eng.wandelement)),
    "Fallback unterscheidet sich vom engen Satz");
  A(rasterMasse(ohne.wandelement).some(x=>x>1000), "Fallback nutzt Laengen ueber 1000 mm");
  // [A-10] (08.12.2026) Eine alte Auswahl nur aus nicht mehr zulaessigen Laengen wirkt wie der Fallback.
  const alt =autoAuslegung({...base, length_mm:4500,
    prestress:{blech_lengths_mm:[1125,875]}, load:{qk_area:0.5,gammaQ:1.5}});
  A(JSON.stringify(rasterMasse(alt.wandelement))===JSON.stringify(rasterMasse(ohne.wandelement)),
    "alte Auswahl 1125/875 -> zulaessiger Satz: "+rasterMasse(alt.wandelement).join(","));
});

// Ein KOPFBLECH-Fall: `top_connection` wird ausdruecklich gewaehlt, damit die Erwartung an
// `top_plate` nicht am allgemeinen Default haengt.
t("[A-10] Kopfblech-Modulzaehlung haengt weiter allein an blech_mm", ()=>{
  const a=autoAuslegung({...base, length_mm:4000,
    prestress:{blech_mm:1000, blech_lengths_mm:[1250,1000], top_connection:"blech"}, load:{qk_area:0.5,gammaQ:1.5}});
  const b=autoAuslegung({...base, length_mm:4000,
    prestress:{blech_mm:500,  blech_lengths_mm:[1250,1000], top_connection:"blech"}, load:{qk_area:0.5,gammaQ:1.5}});
  A(JSON.stringify(rasterMasse(a.wandelement))===JSON.stringify(rasterMasse(b.wandelement)),
    "Teile Spannblech unten unveraendert");
  A(b.wandelement.top_plate.module > a.wandelement.top_plate.module,
    "Kopfblech-Module aendern sich: "+a.wandelement.top_plate.module+" -> "+b.wandelement.top_plate.module);
});

// ---- #136 Freie Wandhoehe: das Aktivierungs-Flag ueberlebt den Neuberechnungspfad ----------
// Der REALE Pfad ist: Wandelement (freie Zielhoehe + Flag) -> Engine -> Core -> Lagenliste mit
// Kanten. `ausgleichOf` ist — wie `psOf` — eine Whitelist: faellt das Flag dort heraus, wiese der
// Core dieselbe Wand ab der ersten Iteration ab. Geprueft wird deshalb am Ergebnis der VOLLEN
// Auslegung und zusaetzlich im Nachweis-Modus.
const frei={ name:"W2570", length_mm:2000, height_mm:2570, openings:[], sides:null,
  ausgleichslage_aktiv:true };
const ausgleichslagen=(w)=>w.courses.filter(c=>c.ausgleich===true);

t("#136 freie Zielhoehe + Flag ueberlebt die Auto-Auslegung", ()=>{
  const r=autoAuslegung({...frei, load:{qk_area:0.5,gammaQ:1.5}});
  A(r.status==="konvergiert","status "+r.status);
  const w=r.wandelement;
  A(w.height_mm===2570,"Zielhoehe gerundet: "+w.height_mm);
  A(w.ausgleichslage_aktiv===true,"Flag verloren");
  A(w.lagen===13,"Lagen: "+w.lagen);
  const ag=ausgleichslagen(w);
  A(ag.length===1,"nicht genau eine Ausgleichslage: "+ag.length);
  A(ag[0].unterkante_mm===2400&&ag[0].oberkante_mm===2570&&ag[0].hoehe_mm===170,
    "Kanten: "+JSON.stringify(ag[0]));
  A(w.courses.filter(c=>c.hoehe_mm===200).length===12,"12 regulaere Lagen");
});

t("#136 freie Zielhoehe + Flag ueberlebt den Nachweis-Modus", ()=>{
  const r=nachweisPruefen({...frei, prestress:{max_span_grid:3,force_kN:60},
    load:{qk_area:1.0,gammaQ:1.5}});
  const w=r.wandelement;
  A(w.height_mm===2570,"Zielhoehe: "+w.height_mm);
  A(ausgleichslagen(w).length===1,"nicht genau eine Ausgleichslage");
  // Die Vorspannung rechnet mit der REALEN Wandhoehe.
  A(w.tension_columns.every(c=>c.segments[c.segments.length-1].z1_mm===2570),
    "Segmentkopf nicht auf der realen Oberkante");
});

t("#136 ohne Flag wird dieselbe Zielhoehe sichtbar abgewiesen (nie gerundet)", ()=>{
  let e=null;
  try{ autoAuslegung({...frei, ausgleichslage_aktiv:undefined, load:{qk_area:0.5,gammaQ:1.5}}); }
  catch(x){ e=x; }
  A(e!==null,"keine Abweisung");
  A(e.message==="Wandhoehe 2570 ist kein Vielfaches von 200 mm","Meldung: "+e.message);
  A(e.grund==="hoehe_nicht_im_lagenraster","Konflikt nicht benannt: "+e.grund);
});

t("#136 eine glatte 2600er Wand bleibt mit und ohne Flag identisch", ()=>{
  const sig=(w)=>JSON.stringify({lagen:w.lagen,
    courses:w.courses.map(c=>[c.unterkante_mm,c.oberkante_mm,c.hoehe_mm,c.stones.length]),
    bom:w.bom});
  const ohne=nachweisPruefen({...base, prestress:{max_span_grid:3,force_kN:60},
    load:{qk_area:1.0,gammaQ:1.5}}).wandelement;
  const mit =nachweisPruefen({...base, ausgleichslage_aktiv:true,
    prestress:{max_span_grid:3,force_kN:60}, load:{qk_area:1.0,gammaQ:1.5}}).wandelement;
  A(sig(ohne)===sig(mit),"Flag aendert die glatte Wand");
  A(ausgleichslagen(mit).length===0,"Ausgleichslage bei Resthoehe 0");
});

const demo=autoAuslegung({...base, load:{qk_area:3.0,gammaQ:1.5}});
console.log("\nOptimierung (qk=3,0): sp="+demo.wandelement.verification.auslegung.max_span_grid+
  " N="+demo.wandelement.verification.auslegung.force_kN+"kN Stränge="+demo.wandelement.verification.auslegung.strands+
  " maßgebend="+demo.wandelement.verification.governing.name+" util="+demo.wandelement.verification.governing.util);
console.log(`${pass} ok, ${fail} fail`); process.exit(fail?1:0);
