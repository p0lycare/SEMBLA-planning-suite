#!/usr/bin/env python3
"""
SEMBLA Core - Referenz-Implementierung des Wandaufbaus (Phase 1, headless).

Dies ist die getestete, UI-freie Logik-Bibliothek der SEMBLA-Planungs-Suite und
zugleich die ausfuehrbare Spezifikation (Test-Orakel) fuer die spaetere Web-App.

Oeffentliche API:
    build_wall(name, length_mm, height_mm, openings=None) -> dict (Wandelement)
    Opening(g0, g1, l0, l1, art)                          -> validiertes Oeffnungs-Objekt
    is_buildable(wandelement) -> bool
    save(wandelement, path)

Einheiten: mm. 'grid' = Rastereinheit (125 mm), 'lage' = Lagenindex (200 mm).
Oeffnungen werden in Raster-/Lageneinheiten angegeben (der Editor rastet mm darauf).
"""
from __future__ import annotations
import json, math
from dataclasses import dataclass, asdict
from typing import Iterable

__all__ = [
    "GRID", "COURSE", "THICK", "ROD", "BLECH", "CHAMBER_OFFSET", "MAX_SPAN_GRID", "FORBIDDEN_N",
    "Opening", "SemblaError", "InvalidDimensionError", "InvalidOpeningError",
    "build_wall", "is_buildable", "save",
    "MIN_FERTIGMASS_MM", "ROD_OVERHANG", "norm_laengen", "quelle_fuer_mass",
    "STANGE_UNGESCHNITTEN_TOLERANZ_MM", "kombiniere_stangenschema",
    "kombiniere_laengen", "kombiniere_segment",
    "lagen_kanten", "wand_lagen_kanten", "hoehen_zerlegung", "AUSGLEICH_KONFLIKT",
    "norm_ausgleich_hoehen", "ausgleich_pruefhinweis",
    "lagen_oberkanten_innen", "auto_zwischenpunkt", "norm_zwischenpunkte",
    "zwischenpunkte_segment", "wirksame_zwischenpunkte", "vorgabe_zwischenpunkt", "einlegeblech_vorgabe", "norm_einlegeblech_reihe",
    "AUSGLEICH_PLATTE_B", "AUSGLEICH_KANTENABSTAND", "AUSGLEICH_ACHSMASS",
    "AUSGLEICH_ACHSVERSATZ", "AUSGLEICH_MAX_ABSTAND", "verteile_ausgleichspunkte",
    "norm_ausgleichspunkte", "ausgleich_abstand_befunde",
    "DECKENANSCHLUSS_MAX_MM", "verteile_deckenanschluss", "norm_deckenanschluss",
    "deckenanschluss_luecken", "deckenanschluss_rand", "DECKENANSCHLUSS_RANDFELD",
    "deckenanschluss_abstand",
    "deckenanschluss_kurzwand", "DECKENANSCHLUSS_DA3_AB_FELDERN",
]

# ---- Konstanten (bestaetigte Parameter) ----
GRID          = 125    # mm Laengsraster
COURSE        = 200    # mm Lagenhoehe
THICK         = 125    # mm Wandstaerke
ROD           = 1100   # mm Gewindestange (wird abgelaengt)
BLECH         = 1000   # mm Standard-Modullaenge des Kopfblechs (Modulzaehlung)
# Bodenblech-Zerlegung ([A-10]/[A-11]/[A-12]): das Bodenblech ist KEINE durchgehende Platte,
# sondern eine Folge realer Bleche aus dem Vorratssatz der Standardlaengen.
BLECH_MIN_MM  = 250    # mm kleinste Bodenblech-Standardlaenge (2 Raster)
BLECH_MAX_MM  = 1250   # mm groesste Bodenblech-Standardlaenge (10 Raster)
BLECH_SPIEL   = 2      # mm Bauteilmass = Rastermass - 2 mm ([A-12])
BLECH_LAENGEN_REIHE = [1250, 1125, 1000, 875, 750, 625, 500, 375, 250]  # volle Katalogreihe
# [A-10] Zulaessige Bodenblech-Standardlaengen (Felix Bauroth 08.12.2026) — Fallback und Filter.
BLECH_LAENGEN_ZULAESSIG = (1250, 625, 375, 250)
BLECH_LAENGEN = list(BLECH_LAENGEN_ZULAESSIG)  # deterministischer Fallback ([A-10])
CHAMBER_OFFSET = 62.5  # mm Kammerzentrum ab Steinanfang -> Lattice x=62.5+125k
MAX_SPAN_GRID = 3      # Vorspannung max. alle 3 Raster (375 mm)
FORBIDDEN_N   = frozenset({1, 4})  # nicht baubare / nicht versetzbare Segmentbreiten
MIN_FERTIGMASS_MM = 200  # kleinstes einbaubares Fertigmass eines Zuschnitts ([Z-5])
ROD_OVERHANG  = 10     # mm Ueberstand des Reststuecks ueber die Wandoberkante ([Z-6])
# [Z-9] Toleranz „ungeschnitten statt Zuschnitt“: ist eine gewaehlte Standardlaenge hoechstens
# um diesen Betrag LAENGER als das rechnerisch noetige variable Stueck, wird sie ungeschnitten
# verbaut — der Mehrbetrag ist Mehrueberstand ueber der Spannmutter, kein Verschnitt.
# ANNAHME KIRA 07.12.2026, von Felix Bauroth zu bestaetigen. Wertgleich zum JS-Core.
STANGE_UNGESCHNITTEN_TOLERANZ_MM = 10
# Ausgleichspunkte unter dem Bodenblech ([A-20]…[A-23]): der Bodenanschluss wird mit Laser
# nivelliert, unter die Bodenbleche kommen kleine Ausgleichsplatten. Wertgleich zum JS-Core.
# Fassung 14.12.2026 (Karl/Imke, entschieden Felix): Hoechstabstand statt Dichte, Platte
# 30 x 100 mm, Achsmass 25 mm zum Blechrand und zur Spannachse.
AUSGLEICH_PLATTE_B = 30        # mm Plattenbreite LAENGS der Wand (Katalog blech-ausgleich-100 ab v12)
AUSGLEICH_KANTENABSTAND = 10   # mm lichter Abstand Plattenkante – Blechrand bzw. – Bohrungsmitte
AUSGLEICH_ACHSMASS = AUSGLEICH_KANTENABSTAND + AUSGLEICH_PLATTE_B // 2   # 25 mm
AUSGLEICH_ACHSVERSATZ = AUSGLEICH_ACHSMASS  # mm Mindestabstand Plattenachse – Spannachse ([A-23])
AUSGLEICH_MAX_ABSTAND = 350    # mm hoechster Abstand Plattenachse – Plattenachse ([A-20]/[A-22])
AUSGLEICH_RASTER = 5           # mm, Positionen der Ausgleichspunkte auf volle 5 mm (Felix 18.12.2026)
DECKENANSCHLUSS_MAX_MM = 1125  # groesster Abstand benachbarter Deckenanschluesse ([A-26])
DECKENANSCHLUSS_RANDFELD = 3   # spaetestens in diesem Feld vom Wandende, nie in Feld 1 ([A-26])
DECKENANSCHLUSS_DA3_AB_FELDERN = 3   # DA 3 (nie Feld 1) gilt erst ab dieser Rasterbreite ([A-26])


# ---- Zuschnitt aus ausgewaehlten Standardlaengen ([Z-2]/[Z-5]) ----
# Bit-genaues Gegenstueck zu kombiniereLaengen()/quelleFuerMass() in docs/shared/sembla-core.js.
# Die ausgewaehlten Katalogprodukte sind ein Vorratssatz an Standardlaengen, die tatsaechlich
# kombiniert werden: groesste geeignete zuerst, mit kleineren auffuellen, Restmass als sichtbar
# gekennzeichneter Sonderzuschnitt aus dem kleinsten geeigneten Ausgangsprodukt. [Z-5]
# (Mindest-Fertigmass) steht ueber der Groessenpraeferenz; laesst der Vorratssatz keine
# einbaubare Wahl zu, bleibt die Praeferenz und der Konflikt wird SICHTBAR gemeldet.

def _mm(x):
    # JS kennt nur EINEN Zahlentyp: ganzzahlige Ergebnisse bleiben dort ganzzahlig. Damit die
    # Stueckliste bit-genau paritaetisch bleibt (und im Fixture-JSON nicht "200.0" statt "200"
    # steht), wird hier ebenso auf int reduziert, sobald der Wert ganzzahlig ist.
    v = round(float(x) * 1e6) / 1e6
    return int(v) if float(v).is_integer() else v


def norm_laengen(l):
    """Standardlaengen normalisieren: nur > 0, dedupliziert, ABSTEIGEND."""
    arr = [float(x) for x in (l or []) if isinstance(x, (int, float)) and float(x) > 0]
    arr = [int(x) if float(x) == int(x) else x for x in arr]
    return sorted(set(arr), reverse=True)


def quelle_fuer_mass(mass_mm, laengen_mm):
    """Kleinste ausgewaehlte Standardlaenge >= Mass (Ausgangsprodukt) oder None."""
    out = None
    for l in norm_laengen(laengen_mm):
        if l >= mass_mm - 1e-9:
            out = l
    return out


# ---- Gesperrte Stosshoehen ([Z-7]) ----
# Bit-genaues Gegenstueck zu normSperren/_gesperrt/_stossTrifft/_kombiniereStossfrei in
# docs/shared/sembla-core.js. Auf der Hoehe eines wirksamen Zwischenspannpunkts sitzt das
# Einlegeblech ([A-14]); dort darf keine Kopplungsmutter liegen. Gesperrt ist die EXAKTE
# lagengenaue Hoehe — es gibt keine vertikale Sperrzone.
def norm_sperren(sperren_mm, bedarf_mm, letztes_ende_stoss):
    """Sperrhoehen auf die fuer diese Strecke wirksamen eingrenzen (sortiert, dedupliziert)."""
    b = _mm(bedarf_mm)
    out = []
    for raw in (sperren_mm or []):
        x = _mm(float(raw))
        if x <= 1e-9:
            continue
        if x < b - 1e-9 or (letztes_ende_stoss and abs(x - b) < 1e-9):
            out.append(x)
    return sorted(set(out))


def _gesperrt(h_mm, SP):
    """True, wenn `h_mm` eine gesperrte Hoehe ist (mm-Epsilon-Gleichheit, keine Zone)."""
    return any(abs(z - h_mm) < 1e-9 for z in SP)


def _stoss_trifft(stuecke, SP, bedarf_mm, letztes_ende_stoss):
    """True, wenn die Stueckfolge einen STOSS auf einer gesperrten Hoehe hat."""
    if not SP or not stuecke:
        return False
    z = 0
    for i, st in enumerate(stuecke):
        z = _mm(z + st["len_mm"])
        ist_stoss = (i < len(stuecke) - 1) or letztes_ende_stoss
        if ist_stoss and _gesperrt(z, SP):
            return True
    return False


def _kombiniere_stossfrei(bedarf_mm, laengen_mm, SP, min_mm, letztes_ende_stoss):
    """Stossfreie Kombination in der Vorzugsordnung aus [Z-2] ([Z-5] bleibt zwingend)."""
    L = norm_laengen(laengen_mm)
    if not L:
        return None
    b = _mm(bedarf_mm)
    memo = {}

    def rec(rest):
        if rest <= 1e-9:
            return []
        if rest in memo:
            return memo[rest]
        memo[rest] = None                       # Zyklusschutz
        pos = _mm(b - rest)
        out = None
        passend = [l for l in L if l <= rest + 1e-9]
        if not passend:
            q = quelle_fuer_mass(rest, L)
            if (q is not None and rest >= min_mm - 1e-9
                    and not (letztes_ende_stoss and _gesperrt(_mm(pos + rest), SP))):
                out = [{"len_mm": rest, "art": "sonder", "quelle_mm": q}]
        else:
            for l in passend:                   # absteigend: groesste zuerst ([Z-2])
                r2 = _mm(rest - l)
                # [Z-5] unveraendert zwingend
                if not (r2 <= 1e-9 or r2 >= min_mm - 1e-9 or any(x <= r2 + 1e-9 for x in L)):
                    continue
                ende = _mm(pos + l)
                ist_stoss = r2 > 1e-9 or letztes_ende_stoss
                if ist_stoss and _gesperrt(ende, SP):
                    continue
                t = rec(r2)
                if t is not None:
                    out = [{"len_mm": l, "art": "standard", "quelle_mm": l}] + t
                    break
        memo[rest] = out
        return out

    return rec(_mm(b))


def kombiniere_laengen(bedarf_mm, laengen_mm, min_mm=MIN_FERTIGMASS_MM,
                       sperren_mm=None, letztes_ende_stoss=False):
    """Bedarf deterministisch aus den ausgewaehlten Standardlaengen kombinieren ([Z-2])."""
    SP = norm_sperren(sperren_mm, bedarf_mm, letztes_ende_stoss)
    if SP:
        # [Z-7] Erst stossfrei suchen (gleiche Vorzugsordnung); gibt es keine solche Folge,
        # bleibt die regulaere Kombination unveraendert und der Konflikt wird benannt.
        frei = _kombiniere_stossfrei(bedarf_mm, laengen_mm, SP, min_mm, letztes_ende_stoss)
        if frei is not None:
            return {"stuecke": frei, "konflikt": None}
        k = kombiniere_laengen(bedarf_mm, laengen_mm, min_mm)
        if not _stoss_trifft(k["stuecke"], SP, bedarf_mm, letztes_ende_stoss):
            return k
        return {"stuecke": k["stuecke"], "konflikt": k["konflikt"] or "stoss_auf_zwischenpunkt"}
    L = norm_laengen(laengen_mm)
    stuecke = []
    if not L:
        return {"stuecke": stuecke, "konflikt": "keine_standardlaenge"}
    rest = _mm(bedarf_mm)
    konflikt = None
    guard = 0
    while rest > 1e-9 and guard < 10000:
        guard += 1
        passend = [l for l in L if l <= rest + 1e-9]          # absteigend
        if not passend:
            break                                             # Rest < kleinste Standardgroesse
        pick = None
        for l in passend:                                     # [Z-5] vor Groessenpraeferenz
            r2 = _mm(rest - l)
            if r2 <= 1e-9 or r2 >= min_mm - 1e-9 or any(x <= r2 + 1e-9 for x in L):
                pick = l
                break
        if pick is None:                                      # sichtbar, nie still
            pick = passend[0]
            konflikt = "mindestmass"
        stuecke.append({"len_mm": pick, "art": "standard", "quelle_mm": pick})
        rest = _mm(rest - pick)
    if rest > 1e-9:
        q = quelle_fuer_mass(rest, L)
        if q is None:
            return {"stuecke": [], "konflikt": "kein_ausgangsprodukt"}
        if rest < min_mm - 1e-9:
            konflikt = "mindestmass"
        stuecke.append({"len_mm": rest, "art": "sonder", "quelle_mm": q})
    return {"stuecke": stuecke, "konflikt": konflikt}


# ---- Feste Stangenfolge unter dem Spannstueck ([Z-9]) ----
# Bit-genaues Gegenstueck zu kombiniereStangenschema() in docs/shared/sembla-core.js.
# Fachvorgabe (Miro R01 / Felix Bauroth, 28.10.2026): von unten die groesste gewaehlte
# Standardlaenge so oft wie noetig, darueber genau EIN variables Stueck (Standardlaenge, wenn
# exakt, sonst Sonderzuschnitt), ganz oben das Spannstueck ([Z-6]). [Z-5]/[Z-7] stehen darueber:
# verletzt die feste Folge eine davon, gilt [Z-2] als Rueckfall mit benanntem Grund.
#
# Teilregel „ungeschnitten statt Zuschnitt“ (Felix Bauroth, 07.12.2026): ist eine gewaehlte
# Standardlaenge hoechstens STANGE_UNGESCHNITTEN_TOLERANZ_MM laenger als das rechnerisch noetige
# variable Stueck, wird SIE verbaut — ungeschnitten, art "standard". Der Mehrbetrag (`mehr_mm`)
# ist Mehrueberstand ueber der Spannmutter: eingebautes Material, kein Verschnitt. Gewaehlt wird
# die KLEINSTE solche Laenge (die exakt passende hat Mehrbetrag 0 und gewinnt damit immer).
def kombiniere_stangenschema(unten_mm, laengen_mm, min_mm=MIN_FERTIGMASS_MM, sperren_mm=None,
                             toleranz_mm=STANGE_UNGESCHNITTEN_TOLERANZ_MM):
    """Feste Stangenfolge fuer die Strecke unter dem Spannstueck ([Z-9])."""
    L = norm_laengen(laengen_mm)
    if not L:
        return {"stuecke": None, "grund": None}
    G = L[0]
    u = _mm(unten_mm)
    T = _mm(float(toleranz_mm)) if toleranz_mm and float(toleranz_mm) > 0 else 0
    n = 0
    while _mm(u - (n + 1) * G) > 1e-9:
        n += 1
    r = _mm(u - n * G)
    stuecke = [{"len_mm": G, "art": "standard", "quelle_mm": G} for _ in range(n)]
    # Ungeschnittene Standardlaenge: die KLEINSTE gewaehlte, die das variable Stueck deckt und
    # hoechstens T laenger ist (L ist absteigend sortiert -> der letzte Treffer ist der kleinste).
    std = None
    for l in L:
        if l >= r - 1e-9 and l - r <= T + 1e-9:
            std = l
    mehr = 0
    if std is not None:
        stuecke.append({"len_mm": std, "art": "standard", "quelle_mm": std})
        mehr = max(0, _mm(std - r))
    else:
        if r < min_mm - 1e-9:
            return {"stuecke": None, "grund": "mindestmass"}
        stuecke.append({"len_mm": r, "art": "sonder", "quelle_mm": quelle_fuer_mass(r, L)})
    # Jedes Stueckende ist ein Stoss — auch das oberste (Kopplung zum Spannstueck). Geprueft
    # wird mit den REALEN Laengen: ein ungeschnittenes Stueck hebt seinen oberen Stoss an.
    u_real = _mm(u + mehr)
    SP = norm_sperren(sperren_mm, u_real, True)
    if _stoss_trifft(stuecke, SP, u_real, True):
        return {"stuecke": None, "grund": "stoss_auf_zwischenpunkt"}
    return {"stuecke": stuecke, "grund": None, "mehr_mm": mehr}


# ---- Reststueck am oberen Wandabschluss ([Z-6]) ----
# Bit-genaues Gegenstueck zu kombiniereSegment() in docs/shared/sembla-core.js.
# Waende werden im Innenraum montiert: unter der Decke ist kein Platz, eine lange Gewindestange
# einzufaedeln. Das oberste Stueck eines Stranges, der an der Wandoberkante endet, ist deshalb
# immer ein kurzes, im Katalog eigens als Reststueck gewaehltes Produkt. Unter einer SPANNPLATTE
# liegen ueber der Steinoberkante die Plattendicke, die Hoehe der Spannmutter und darueber der
# Ueberstand `ueberstand_mm` fuer das Spannwerkzeug (Felix Bauroth, 07.12.2026): zu bestuecken ist
# h + Platte + Mutter + Ueberstand. Platte und Mutter zaehlen nur mit ihrem KATALOGMASS. Unter
# einem KOPFBLECH bleibt es bei h + ueberstand. Dasselbe gilt seit 07.12.2026 fuer ein Segment,
# das UNTER EINEM DURCHBRUCH an einer Spannplatte endet (build_wall). Bruestung/Sturz an Tuer
# und Fenster bleiben unveraendert.
def kombiniere_segment(h_mm, laengen_mm, oben_an_ok, rest_mm, ueberstand_mm,
                       sperren_mm=None, min_mm=MIN_FERTIGMASS_MM,
                       fuss_offset_mm=0, kopf_zuschlag_mm=0, mutter_mm=0):
    """Stueckliste eines Strangsegments ([Z-2] + [Z-6] + [Z-7] + #92)."""
    R = _mm(float(rest_mm)) if rest_mm and float(rest_mm) > 0 else 0
    UE = _mm(float(ueberstand_mm)) if ueberstand_mm and float(ueberstand_mm) > 0 else 0
    # #92 Der Fuss ist der REALE Stangenbeginn, nicht die Steinunterkante: die Sechskantschraube
    # kommt von unten durch das Bodenblech und steckt zur Haelfte in der Kopplungsmutter, die
    # erste Gewindestange von oben in dieselbe Mutter. Sie beginnt damit eine HALBE Mutterhoehe
    # ueber Oberkante Bodenblech — und die ist die Steinunterkante, also z = 0; die Blechdicke
    # geht deshalb NICHT ein. Der Offset verkuerzt die zu bestueckende Strecke und gilt
    # unabhaengig vom oberen Abschluss; ohne Katalogmass ist er 0.
    FO = _mm(float(fuss_offset_mm)) if fuss_offset_mm and float(fuss_offset_mm) > 0 else 0
    if not oben_an_ok or not R:
        # Oberes Ende der Strecke ist das Segmentende (Anker), also kein Stoss.
        k = kombiniere_laengen(_mm(h_mm - FO), laengen_mm, min_mm, sperren_mm, False)
        out = {"stuecke": k["stuecke"], "konflikt": k["konflikt"], "bedarf_mm": _mm(h_mm - FO)}
        # Fehlendes Reststueck an der Oberkante ist ein sichtbarer Konflikt, keine stille Ausnahme.
        # Rangfolge: [Z-6] steht ueber der Stosssperre [Z-7]; jeder andere Grund behaelt Vorrang.
        if oben_an_ok and not R:
            g = k["konflikt"] if (k["konflikt"] and k["konflikt"] != "stoss_auf_zwischenpunkt") \
                else "kein_reststueck"
            out["konflikt"] = g
        return out
    # #92 Der Ueberstand beginnt an der OBERKANTE SPANNPLATTE, nicht an der Steinoberkante:
    # zu bestuecken ist zusaetzlich die Plattendicke. Sie haengt am SELBEN Gate wie der
    # Ueberstand — es gibt genau eine Bedarfsdefinition. Ohne Spannplatte (Kopfblech) ist der
    # Zuschlag 0; ein Kopfblechmass wird dafuer nie ersatzweise herangezogen.
    KZ = _mm(float(kopf_zuschlag_mm)) if kopf_zuschlag_mm and float(kopf_zuschlag_mm) > 0 else 0
    # Felix Bauroth, 07.12.2026: der Ueberstand misst sich ab OBERKANTE SPANNMUTTER. Ihre Hoehe
    # ist ein Katalogmass; fehlt es, bleibt der Bedarf bit-genau der bisherige ([P-9]).
    SM = _mm(float(mutter_mm)) if mutter_mm and float(mutter_mm) > 0 else 0
    bedarf = _mm(h_mm - FO + KZ + SM + UE)
    unten = _mm(bedarf - R)
    if unten < -1e-9:
        return {"stuecke": [], "konflikt": "reststueck_zu_lang", "bedarf_mm": bedarf}
    rest_stueck = {"len_mm": R, "art": "rest", "quelle_mm": R}
    if unten <= 1e-9:
        return {"stuecke": [rest_stueck], "konflikt": None, "bedarf_mm": bedarf}
    # [Z-9] Zuerst die feste Stangenfolge; nur wenn sie [Z-5]/[Z-7] verletzt, gilt [Z-2] als
    # Rueckfall — mit benanntem Grund, nie still.
    s = kombiniere_stangenschema(unten, laengen_mm, min_mm, sperren_mm)
    if s["stuecke"] is not None:
        # Mit der Teilregel „ungeschnitten“ ist die Folge um `mehr_mm` laenger als gerechnet:
        # eingebautes Material (Mehrueberstand), also Teil des Bedarfs und kein Verschnitt.
        return {"stuecke": s["stuecke"] + [rest_stueck], "konflikt": None,
                "bedarf_mm": _mm(bedarf + (s.get("mehr_mm") or 0)), "schema": "fest"}
    schema = {"schema": "rueckfall", "schema_grund": s["grund"]} if s["grund"] else {}
    # Unterhalb des Reststuecks ist auch das obere Ende ein Stoss (Kopplung zum Reststueck).
    k = kombiniere_laengen(unten, laengen_mm, min_mm, sperren_mm, True)
    if not k["stuecke"]:
        return {"stuecke": [], "konflikt": k["konflikt"] or "kein_ausgangsprodukt",
                "bedarf_mm": bedarf, **schema}
    return {"stuecke": k["stuecke"] + [rest_stueck], "konflikt": k["konflikt"],
            "bedarf_mm": bedarf, **schema}


# ---- Zwischenspannpunkte ([A-14]/[A-15]/[A-17], #93) ----
# Bit-genaues Gegenstueck zu lagenOberkantenInnen/autoZwischenpunkt/normZwischenpunkte/
# zwischenpunkteSegment/wirksameZwischenpunkte in docs/shared/sembla-core.js.
#
# Ein Zwischenspannpunkt ist ein Einlegeblech in einer Vertiefung der Steinlage, das die
# Gewindestange waehrend der Montage temporaer fixiert und zentriert (genau eine Mutter von
# oben, [A-16]). Fachlich verschieden von der Spannplatte am Segmentende einer Oeffnung
# ([A-3]), die unveraendert bleibt. Die Punkte liegen lagengenau ECHT INNERHALB des Segments;
# ein Segment mit nur einer Lage erzeugt keinen Punkt. Abgeleitet wird bei jeder Rechnung
# frisch und NIE gespeichert — gespeichert ist nur ein ausdruecklicher Override.
# ---- Kanonisches Lagenkantenmodell (#136) ----
# Bit-genaues Gegenstueck zu lagenKanten/wandLagenKanten in docs/shared/sembla-core.js.
# Jede Steinlage traegt ihre Geometrie selbst: Unterkante, Oberkante und Hoehe in mm. Wo frueher
# „Lagenindex x 200 mm" gerechnet wurde, wird die Kante jetzt GELESEN. `course_mm` bleibt dabei
# unveraendert die regulaere Lagenhoehe — die Kantenliste entsteht aus ihm. Genau deshalb kann
# die Hoehenzerlegung darunter (#136) eine einzelne abweichende Lage anhaengen, ohne dass
# irgendein Leser es merkt.
def lagen_kanten(lagen_anzahl, course_mm=COURSE):
    """Kanonische Lagenkanten einer Wand (aufsteigend, luecken- und ueberlappungsfrei)."""
    out, z = [], 0
    for li in range(int(lagen_anzahl)):
        out.append({"lage": li, "unterkante_mm": z, "oberkante_mm": z + course_mm,
                    "hoehe_mm": course_mm})
        z += course_mm
    return out


# ---- Freie Wandhoehe mit EINER oberen Ausgleichslage (#136) ----
# Bit-genaues Gegenstueck zu hoehenZerlegung in docs/shared/sembla-core.js.
#
#     n    = floor(H / COURSE)      regulaere Lagen zu COURSE
#     rest = H − n × COURSE         Resthoehe, NIE gerundet
#
# Ist `rest > 0` und die Ausgleichslage aktiviert, entsteht GENAU EINE zusaetzliche oberste Lage
# mit der Hoehe `rest` — an der GLOBALEN oberen Wandkante, nie tiefer und nie mehrfach. Keine
# regulaere Lage wird entfernt, nie werden zwei niedrigere Lagen kombiniert. Ist sie NICHT
# aktiviert (Regelfall und jeder Altbestand ohne das Feld), ist eine nicht durch COURSE teilbare
# Hoehe ein BENANNTER Konflikt und wird abgewiesen — H wird in keinem Pfad gerundet.
AUSGLEICH_KONFLIKT = "hoehe_nicht_im_lagenraster"


def hoehen_zerlegung(height_mm, ausgleich_aktiv=False, course_mm=COURSE):
    """Hoehenzerlegung einer Wand — die EINE Stelle, an der aus einer Zielhoehe Lagen werden."""
    ganz = isinstance(height_mm, int) and not isinstance(height_mm, bool)
    n = int(math.floor(height_mm / course_mm)) if ganz else 0
    rest = height_mm - n * course_mm if ganz else 0
    if not ganz or (rest > 0 and not ausgleich_aktiv):
        # Wortlaut unveraendert (Altverhalten), zusaetzlich BENANNT ueber `grund`.
        e = InvalidDimensionError(
            f"Wandhoehe {height_mm} ist kein Vielfaches von {course_mm} mm")
        e.grund = AUSGLEICH_KONFLIKT
        raise e
    if height_mm < course_mm:
        raise InvalidDimensionError(f"Wandhoehe {height_mm} < {course_mm} mm")
    kanten = lagen_kanten(n, course_mm)
    # GENAU EINE Ausgleichslage, immer oben. `ausgleich` steht nur an ihr — eine regulaere Lage
    # bekommt kein Feld, das sie vorher nicht hatte.
    if rest > 0:
        kanten.append({"lage": n, "unterkante_mm": n * course_mm, "oberkante_mm": height_mm,
                       "hoehe_mm": rest, "ausgleich": True})
    return {"kanten": kanten, "lagen": len(kanten), "regulaer": n, "rest_mm": rest,
            "regulaer_hoehe_mm": n * course_mm}


# ---- Kimmsteine: Kataloghoehen und Sonderzuschnitt (#136, [G-16]…[G-18]) ----
# Der Rechenkern kennt KEINE Produkte, keine Preise und keine Kennungen — er bekommt allein die
# MASSE, die der zugeordnete Katalog fuer die Ausgleichslage fuehrt (je Steintyp die realen
# Steinhoehen der gewaehlten Produkte). Daraus entsteht genau EINE Aussage je Stein der
# Ausgleichslage: fuehrt der Katalog seine Hoehe EXAKT ([G-16]), ist es ein Katalogstein; sonst
# ist es ein SONDERZUSCHNITT ([G-17]) — ohne Toleranz, ohne Rundung, ohne Mindesthoehe und ohne
# harte Sperre. Die Geometrie aendert sich dadurch NICHT.


def norm_ausgleich_hoehen(v):
    """Kataloghoehen der Kimmsteine je Steintyp (positiv, eindeutig, sortiert)."""
    def eine(a):
        out = []
        for x in (a or []):
            try:
                n = float(x)
            except (TypeError, ValueError):
                continue
            if n > 0 and n not in out:
                out.append(n)
        return sorted(out)
    o = v if isinstance(v, dict) else {}
    return {"i2": eine(o.get("i2")), "i3": eine(o.get("i3"))}


def ausgleich_pruefhinweis(typ, hoehe_mm):
    """[G-18] Sichtbarer Pruefhinweis mit dem TATSAECHLICHEN Mass — ohne Warnschwelle."""
    h = int(hoehe_mm) if float(hoehe_mm).is_integer() else hoehe_mm
    return (f"Kimmstein {typ} Sonderzuschnitt {h} mm – geringe Höhe/konstruktive "
            f"Ausführung prüfen")


def wand_lagen_kanten(w):
    """Kanonische Lagenkanten eines FERTIGEN Wandelements.

    Gelesen werden die Felder der Lagen selbst. Der Rueckfall auf `course_mm` gilt allein
    gespeicherten Altstaenden ohne die Felder und baut dieselbe Kantenliste.
    """
    cs = (w or {}).get("courses")
    def _zahl(v):
        return isinstance(v, (int, float)) and not isinstance(v, bool)
    _felder = ("unterkante_mm", "oberkante_mm", "hoehe_mm")
    if isinstance(cs, list) and cs and all(
            isinstance(c, dict) and all(_zahl(c.get(f)) for f in _felder) for c in cs):
        return [{"lage": c["lage"], "unterkante_mm": c["unterkante_mm"],
                 "oberkante_mm": c["oberkante_mm"], "hoehe_mm": c["hoehe_mm"]} for c in cs]
    C = (w or {}).get("course_mm") or COURSE
    L = (w or {}).get("lagen")
    if not isinstance(L, int) or isinstance(L, bool):
        h = (w or {}).get("height_mm")
        L = int(math.floor(h / C)) if isinstance(h, (int, float)) and not isinstance(h, bool) else 0
    return lagen_kanten(max(0, L), C)


def lagen_oberkanten_innen(z0_mm, z1_mm, kanten=COURSE):
    """Steinlagen-Oberkanten echt innerhalb eines Segments (aufsteigend).

    `kanten` ist entweder die kanonische Kantenliste (bevorzugt — dann werden die Oberkanten
    GELESEN) oder, fuer Altaufrufer, eine regulaere Lagenhoehe in mm.
    """
    if isinstance(kanten, (list, tuple)):
        return sorted(_mm(c["oberkante_mm"]) for c in kanten
                      if c["oberkante_mm"] > z0_mm + 1e-9 and c["oberkante_mm"] < z1_mm - 1e-9)
    out = []
    course_mm = kanten
    if not course_mm > 0:
        return out
    r = math.floor(z0_mm / course_mm) + 1
    while r * course_mm < z1_mm - 1e-9:
        z = r * course_mm
        if z > z0_mm + 1e-9:
            out.append(_mm(z))
        r += 1
    return out


def auto_zwischenpunkt(z0_mm, z1_mm, kanten=COURSE):
    """Automatischer Zwischenspannpunkt eines Segments (Altaufrufe ohne Wandbezug).

    Erste innere Lagen-Oberkante auf oder ueber der halben Segmenthoehe (aufrunden, Felix
    21.12.2026, T133). Ohne innere Lagen-Oberkante -> None. Fuer ein Wandelement gilt die
    Vorgabereihe der ganzen Wand (`vorgabe_zwischenpunkt`).
    """
    kand = lagen_oberkanten_innen(z0_mm, z1_mm, kanten)
    if not kand:
        return None
    mitte = (z0_mm + z1_mm) / 2
    for z in kand:
        if z >= mitte - 1e-9:
            return z
    return kand[-1]


def einlegeblech_vorgabe(kanten, reihe=None):
    """Vorgabereihe der Einlegebleche einer WAND ([A-15], Felix 11.12./21.12.2026, T133).

    H = hoechste Lagen-Oberkante (inkl. Ausgleichslage); Blech auf der ersten Lagen-Oberkante auf
    oder ueber H/2. `reihe` = feste Reihe n (1-basiert, innere Oberkante); sonst Automatik, dann
    `reihe_fehlt` True. Rueckgabe: dict z_mm, reihe, fest, reihe_fehlt.
    """
    if not isinstance(kanten, (list, tuple)) or not kanten:
        return {"z_mm": None, "reihe": None, "fest": False, "reihe_fehlt": False}
    srt = sorted(kanten, key=lambda c: c["oberkante_mm"])
    gesetzt = reihe is not None and reihe != ""
    if gesetzt:
        try:
            n = float(reihe)
        except (TypeError, ValueError):
            n = None
        if n is not None and n == int(n) and 1 <= int(n) < len(srt):
            return {"z_mm": srt[int(n) - 1]["oberkante_mm"], "reihe": int(n), "fest": True,
                    "reihe_fehlt": False}
    top = srt[-1]["oberkante_mm"]
    fuss = min(c.get("unterkante_mm", 0) for c in kanten)
    z = auto_zwischenpunkt(fuss, top, kanten)
    idx = next((i for i, c in enumerate(srt) if z is not None and abs(c["oberkante_mm"] - z) < 1e-9), -1)
    return {"z_mm": z, "reihe": idx + 1 if idx >= 0 else None, "fest": False, "reihe_fehlt": gesetzt}


def vorgabe_zwischenpunkt(kanten, reihe=None):
    """Vorgabereihe (Hoehe in mm) der Einlegebleche einer WAND; s. `einlegeblech_vorgabe`."""
    return einlegeblech_vorgabe(kanten, reihe)["z_mm"]


def norm_einlegeblech_reihe(v):
    """`prestress.einlegeblech_reihe`: ganze Zahl >= 1, sonst None (Automatik)."""
    if v is None or v == "" or v == "auto" or isinstance(v, bool):
        return None
    try:
        n = float(v)
    except (TypeError, ValueError):
        return None
    return int(n) if n == int(n) and n >= 1 else None


def norm_zwischenpunkte(arr, height_mm, course_mm=COURSE):
    """Manuelle Zwischenspannpunkte normalisieren und validieren ([A-17]).

    Zulaessig sind ganzzahlige Vielfache der Lagenhoehe echt innerhalb der Wand. Ein
    unzulaessiger Wert wird NICHT auf eine andere Lage gerundet, sondern benannt und nicht
    angewandt. `None` heisst „kein Override"; eine ausdruecklich leere Liste heisst „keine
    Zwischenspannpunkte" und faellt nicht auf Auto zurueck.

    #136 Hier steht bewusst weiter die Lagenhoehe und nicht die Kantenliste: geprueft wird eine
    EINGABE gegen das Lagenraster — auch ausserhalb der Wand, wo es keine Lage und damit keine
    Kante gibt. Die Rangfolge der Gruende (Raster vor Wandgrenze) bleibt unveraendert.
    """
    if not isinstance(arr, (list, tuple)):
        return None, []
    out, fehler = [], []
    for raw in arr:
        if isinstance(raw, bool) or not isinstance(raw, int):
            fehler.append({"grund": "nicht_ganzzahlig", "wert": raw}); continue
        if raw % course_mm != 0:
            fehler.append({"grund": "nicht_auf_lagen_oberkante", "wert": raw}); continue
        if raw <= 0 or raw >= height_mm:
            fehler.append({"grund": "ausserhalb_wand", "wert": raw}); continue
        out.append(raw)
    return sorted(set(out)), fehler


def zwischenpunkte_segment(z0_mm, z1_mm, override=None, kanten=COURSE, vorgabe_mm=None):
    """Wirksame Zwischenspannpunkte EINES Segments (aufsteigend, absolute Hoehen in mm).

    Ohne Override: Vorgabereihe der Wand, wenn sie echt innerhalb liegt, sonst KEIN Punkt
    (Felix Bauroth 11.12.2026). Nur ohne `vorgabe_mm` (Altaufruf) gilt die Segmentregel.
    """
    innen = lagen_oberkanten_innen(z0_mm, z1_mm, kanten)
    if isinstance(override, (list, tuple)):
        return [z for z in innen if any(abs(float(o) - z) < 1e-9 for o in override)]
    if vorgabe_mm is not None:
        return [_mm(vorgabe_mm)] if any(abs(z - vorgabe_mm) < 1e-9 for z in innen) else []
    a = auto_zwischenpunkt(z0_mm, z1_mm, kanten)
    return [] if a is None else [a]


def wirksame_zwischenpunkte(w):
    """Wirksame Zwischenspannpunkte eines fertigen Wandelements (frisch, nie gespeichert)."""
    if not w or not isinstance(w.get("tension_columns"), list):
        return []
    # #136 Die Lagenoberkanten kommen aus den kanonischen Lagenkanten der Wand, nicht mehr aus
    # Lagenindex x `course_mm`.
    _kanten = wand_lagen_kanten(w)
    ov = (w.get("prestress") or {}).get("zwischenpunkte_mm")
    if not isinstance(ov, (list, tuple)):
        ov = None
    _vorgabe = vorgabe_zwischenpunkt(_kanten, (w.get("prestress") or {}).get("einlegeblech_reihe"))
    out = []
    for col in w["tension_columns"]:
        for sg in col.get("segments", []):
            for z in zwischenpunkte_segment(sg["z0_mm"], sg["z1_mm"], ov, _kanten, _vorgabe):
                out.append({"k": col["k"], "x_mm": col["x_mm"], "z_mm": z,
                            "z0_mm": sg["z0_mm"], "z1_mm": sg["z1_mm"]})
    return out


# ---- Fehlertypen ----
class SemblaError(Exception):
    """Basis fuer alle SEMBLA-Eingabefehler."""

class InvalidDimensionError(SemblaError):
    """Wandlaenge/-hoehe verletzt das Raster."""

class InvalidOpeningError(SemblaError):
    """Oeffnung ungueltig (Grenzen, Ueberlappung, Maße)."""

class InvalidInterlockError(SemblaError):
    """Verzahnungsbereich ungueltig (Grenzen, Ueberlappung, Paritaet)."""


# ---- Oeffnung ----
@dataclass(frozen=True)
class Opening:
    g0: int          # linke Kante (Raster)
    g1: int          # rechte Kante (Raster, halboffen)
    l0: int          # untere Lage (inkl.)
    l1: int          # obere Lage (exkl.)
    art: str = "tuer"

    def __post_init__(self):
        if self.g1 <= self.g0:
            raise InvalidOpeningError(f"g1<=g0 ({self.g0},{self.g1})")
        if self.l1 <= self.l0:
            raise InvalidOpeningError(f"l1<=l0 ({self.l0},{self.l1})")
        if self.g0 < 0 or self.l0 < 0:
            raise InvalidOpeningError("negative Koordinate")
        if self.art not in ("tuer", "fenster", "durchbruch"):
            raise InvalidOpeningError(f"unbekannte art '{self.art}'")

    def as_dict(self) -> dict:
        return asdict(self)


# ---- Ausgleichspunkte unter dem Bodenblech ([A-20]…[A-23]) ----
# Bit-genaues Gegenstueck zu verteileAusgleichspunkte()/achsversatz() in
# docs/shared/sembla-core.js.
#
# Der Bodenanschluss wird mit Laser nivelliert; unter die Bodenbleche werden kleine
# Ausgleichsplatten gelegt. WO die liegen, ist hier gerechnet — deterministisch aus Wandlaenge,
# Bodenblech-Stoessen und Spannachsen, ohne Zufall und ohne Startwert.
#
# Fassung 14.12.2026 (Karl/Imke, entschieden von Felix Bauroth), ersetzt „3 je Meter“ und den
# Mindestabstand 250 mm: [A-21] Pflichtpunkte sind die Randplatten 25 mm (AUSGLEICH_ACHSMASS)
# innerhalb von Anfang und Ende jedes belegten Bereichs und jede Bodenblech-Stossmitte; sie werden
# NIE verschoben. [A-20]/[A-22] Je Luecke die KLEINSTE Zahl gleichmaessig verteilter
# Auffuellungen mit Plattenabstand <= 350 mm (nach dem Achsversatz). [A-23] Eine Auffuellung
# haelt mindestens 25 mm zur naechsten Spannachse (ganze Millimeter, von der Achse weg).
#
# Rundung auf volle 5 mm (Felix Bauroth 18.12.2026): Die Punkte werden nach den Regeln oben
# gesetzt und DANACH nur gerundet — auf die naechsten AUSGLEICH_RASTER (5 mm), z. B. 5358 → 5360.
# Keine zweite Pruefrunde, keine Neuberechnung (355 statt 350 mm ist so gewollt). Eine per
# Achsversatz [A-23] geschobene Auffuellung rundet von der Achse weg (87,5 → 90, 37,5 → 35).
# Pflichtpunkte liegen schon auf 5 mm — dort ein No-op.

def _achsversatz(x_mm, achsen_x_mm, versatz_mm):
    """[A-23] Eine Auffuellung mindestens `versatz_mm` neben der naechsten Spannachse halten."""
    if not versatz_mm > 0 or not achsen_x_mm:
        return x_mm
    # Naechste Achse; bei genau gleichem Abstand gewinnt die zuerst gelistete (kleinste x).
    nah = achsen_x_mm[0]
    for xa in achsen_x_mm:
        if abs(xa - x_mm) < abs(nah - x_mm):
            nah = xa
    d = x_mm - nah
    if abs(d) >= versatz_mm:
        return x_mm
    # Geschoben wird auf die Seite, auf der der Punkt schon liegt; auf GANZE Millimeter, von der
    # Achse weg (Felix Bauroth 08.12.2026) — bit-gleich zum JS-Core.
    return math.floor(nah - versatz_mm) if d < 0 else math.ceil(nah + versatz_mm)


def _bereichs_ausgleichspunkte(x0_mm, x1_mm, length_mm, stoss_x_mm, achsen_x_mm, versatz_mm):
    """Ausgleichspunkte EINES belegten Bodenblechbereichs ([A-20]…[A-23] je Bereich, [A-31]).
    Bit-genaues Gegenstueck zu bereichsAusgleichspunkte() in docs/shared/sembla-core.js."""
    r = AUSGLEICH_ACHSMASS
    pflicht = {x0_mm + r: "wandende" if x0_mm == 0 else "bereichsende",
               x1_mm - r: "wandende" if x1_mm == length_mm else "bereichsende"}
    for x in stoss_x_mm:
        if x0_mm < x < x1_mm and x not in pflicht:
            pflicht[x] = "blechstoss"
    stellen = sorted(pflicht)
    out = []
    for i, x0 in enumerate(stellen):
        out.append({"x_mm": runde_ausgleich(x0), "art": pflicht[x0]})
        if i + 1 >= len(stellen):
            continue
        for x in _auffuellung(x0, stellen[i + 1], achsen_x_mm, versatz_mm):
            out.append({"x_mm": x, "art": "auffuellung"})
    return out


def runde_ausgleich(x_mm, richtung=0):
    """Auf volle AUSGLEICH_RASTER (5 mm) runden (Felix 18.12.2026); richtung < 0 ab, > 0 auf,
    0 zur naechsten Stelle. Bit-gleich zu rundeAusgleich() in docs/shared/sembla-core.js."""
    r = AUSGLEICH_RASTER
    if richtung < 0:
        return math.floor(x_mm / r) * r
    if richtung > 0:
        return math.ceil(x_mm / r) * r
    return math.floor((x_mm + r / 2) / r) * r


def _auffuell_lagen(a, b, n, achsen_x_mm, versatz_mm):
    """[A-22]/[A-23] n Auffuellungen gleichmaessig in [a, b], dann mit Achsversatz.
    Liefert (lagen, roh) — roh = vor dem Achsversatz (Rundungsrichtung, Felix 18.12.2026)."""
    roh = [round(a + (b - a) * j / (n + 1)) for j in range(1, n + 1)]
    return [_achsversatz(x, achsen_x_mm, versatz_mm) for x in roh], roh


def _auffuellung(a, b, achsen_x_mm, versatz_mm):
    """[A-20]/[A-22] Kleinste Zahl Auffuellungen in [a, b] mit Plattenabstand <= 350 mm."""
    n = 0
    while True:
        lagen, roh = _auffuell_lagen(a, b, n, achsen_x_mm, versatz_mm)
        x = [a] + lagen + [b]
        if all(x[i] - x[i - 1] <= AUSGLEICH_MAX_ABSTAND for i in range(1, len(x))) or n > b - a:
            # Erst die gefundene Verteilung auf 5 mm runden (Felix 18.12.2026); ein per
            # Achsversatz geschobener Punkt rundet in Schieberichtung, von der Achse weg.
            return [runde_ausgleich(v, (v > r) - (v < r)) for v, r in zip(lagen, roh)]
        n += 1


def verteile_ausgleichspunkte(length_mm, stoss_x_mm=(), achsen_x_mm=(),
                              versatz_mm=AUSGLEICH_ACHSVERSATZ, bereiche=None):
    """Ausgleichspunkte deterministisch verteilen ([A-20]/[A-21]/[A-22]/[A-23]/[A-31]).

    [A-31] Gerechnet wird JE REAL BELEGTEM Bodenblechbereich ([A-29]) und nie ueber die ganze
    Wandlaenge hinweg: in einer Aussparung liegt kein Ausgleichspunkt, und ein ueberholter
    frueherer Stoss traegt keinen. Ohne Aussparungen ist der einzige Bereich die ganze Wand —
    das Ergebnis ist dann bit-genau das bisherige.
    """
    B = list(bereiche) if bereiche else [{"x0_mm": 0, "x1_mm": length_mm}]
    out = []
    for b in B:
        out.extend(_bereichs_ausgleichspunkte(b["x0_mm"], b["x1_mm"], length_mm,
                                              list(stoss_x_mm or ()), achsen_x_mm, versatz_mm))
    return out


def ausgleich_abstand_befunde(punkte, achsen_x_mm, length_mm, bereiche=None):
    """[A-24] Pruefhinweise zu MANUELLEN Ausgleichspunkten (Fassung 14.12.2026).

    Bit-genaues Gegenstueck zu ausgleichAbstandBefunde() in docs/shared/sembla-core.js: die
    Punkte gelten wie gesetzt, benannt wird `abstand_gross` (> 350 mm im selben Bereich),
    `achse_nah` (< 25 mm zur Spannachse) und `rand_nah` (< 25 mm zum Blechrand oder in einer
    Aussparung) sowie `nicht_5mm` (Punkt nicht auf vollen 5 mm, Felix 18.12.2026).
    """
    B = list(bereiche) if bereiche else [{"x0_mm": 0, "x1_mm": length_mm}]

    def bereich_von(x):
        for i, b in enumerate(B):
            if b["x0_mm"] <= x <= b["x1_mm"]:
                return i
        return -1

    out = []
    for i, x in enumerate(punkte):
        bi = bereich_von(x)
        if bi < 0:
            out.append({"grund": "rand_nah", "x_mm": x, "abstand_mm": 0})
            continue
        if x % AUSGLEICH_RASTER != 0:
            out.append({"grund": "nicht_5mm", "x_mm": x, "abstand_mm": x % AUSGLEICH_RASTER})
        rand = min(x - B[bi]["x0_mm"], B[bi]["x1_mm"] - x)
        if rand < AUSGLEICH_ACHSMASS:
            out.append({"grund": "rand_nah", "x_mm": x, "abstand_mm": rand})
        if achsen_x_mm:
            d = min(abs(xa - x) for xa in achsen_x_mm)
            if d < AUSGLEICH_ACHSMASS:
                out.append({"grund": "achse_nah", "x_mm": x, "abstand_mm": d})
        if (i + 1 < len(punkte) and bereich_von(punkte[i + 1]) == bi
                and punkte[i + 1] - x > AUSGLEICH_MAX_ABSTAND):
            out.append({"grund": "abstand_gross", "x_mm": x, "bis_mm": punkte[i + 1],
                        "abstand_mm": punkte[i + 1] - x})
    return out


def norm_ausgleichspunkte(arr, length_mm):
    """Manuell gesetzte Ausgleichspunkte normalisieren und validieren ([A-24]).

    Bit-genaues Gegenstueck zu normAusgleichspunkte() in docs/shared/sembla-core.js.

    Zulaessig ist jede GANZE Millimeterlage innerhalb der Wand einschliesslich beider
    Wandenden — anders als bei [A-17] sind 0 und length_mm also gueltig, denn die Wandenden
    sind regulaere Ausgleichspunkte ([A-21]). Ein unzulaessiger Wert wird NICHT gerundet,
    sondern benannt und nicht angewandt ([P-9]); DOPPELTE Werte sind kein Befund, sondern
    werden deterministisch zusammengefasst. `None` heisst „kein Override"; eine ausdruecklich
    leere Liste heisst „keine Ausgleichspunkte" und faellt nicht auf die Verteilung zurueck.
    """
    if not isinstance(arr, (list, tuple)):
        return None, []
    out, fehler = [], []
    for raw in arr:
        if isinstance(raw, bool) or not isinstance(raw, int):
            fehler.append({"grund": "nicht_ganzzahlig", "wert": raw}); continue
        if raw < 0 or raw > length_mm:
            fehler.append({"grund": "ausserhalb_wand", "wert": raw}); continue
        out.append(raw)
    return sorted(set(out)), fehler


# ---- Deckenanschlusspunkte ([A-26]/[A-27]) ----
# Bit-genaues Gegenstueck zu verteileDeckenanschluss()/deckenanschlussLuecken()/
# normDeckenanschluss() in docs/shared/sembla-core.js.
#
# Der Deckenanschluss ist die ZWEITE moegliche Ausfuehrung der oberen Spannachse ([P-24]): an
# einer Achse steht entweder der Wandabschluss ODER der Deckenanschluss, nie beides. [A-26]
# (Fassung vom 2026-10-29, Miro R01 DA 2/DA 3): gezaehlt in Rasterfeldern vom jeweiligen
# Wandende (Feld 1 = aeusserstes). An jedem Ende ein Deckenanschluss spaetestens in Feld 3 und
# nie in Feld 1 (aeusserste Achse in Feld 2–3), dazwischen hoechstens DECKENANSCHLUSS_MAX_MM
# zwischen zwei benachbarten Punkten; Kandidat ist JEDE Spannachse ausserhalb von Feld 1,
# erfunden wird keine. KURZE WAND (Fassung 2026-11-10): unter DECKENANSCHLUSS_DA3_AB_FELDERN
# Feldern gilt DA 3 nicht — genau EIN Anschluss je Wand in Feld 1 (aeussere Achse, bei
# Gleichstand der Wandanfang), dazu der Pruefhinweis aus deckenanschluss_kurzwand().
# Fassung 2026-12-06: erst die Randpunkte, dann gleichmaessig dazwischen (kleinste Punktzahl,
# naechste Achse zur Sollage). Fassung 2026-12-09: nie zwei Anschluesse auf direkt benachbarten
# Spannachsen (statt 750 mm); solche Paare benennt deckenanschluss_abstand().


def verteile_deckenanschluss(achsen_k=(), n_grid=0, alle_achsen_k=None):
    """Deckenanschlusspunkte deterministisch auf die Spannachsen verteilen ([A-26]).

    Fassung 2026-12-06 (Felix Bauroth): ZUERST die beiden Randpunkte, DANN die Punkte
    dazwischen. Achsen in Feld 1 eines Wandendes scheiden aus. An jedem Ende eine Achse in
    Feld 2–3; fehlt dort eine, die naechste zulaessige Achse (gemeldet von
    deckenanschluss_rand()). Dazwischen (_deckenanschluss_kette) lexikografisch: wenigste
    Paare auf benachbarten Spannachsen (Fassung 2026-12-09; Nachbarschaft ueber
    alle_achsen_k, Standard achsen_k), dann wenigste Punkte (Abstand hoechstens
    DECKENANSCHLUSS_MAX_MM), dann moeglichst gleiche Abstaende (naechste Achse zur Sollage).
    Bei zwei Randachsen an einem Ende zaehlen erst diese beiden Kriterien, dann die aeussere
    (links vor rechts). Traegt kein Nachbar die Reichweite, wird die naechste Achse trotzdem
    gesetzt; die Ueberschreitung meldet deckenanschluss_luecken(). Ohne zulaessige Achse
    entsteht kein Punkt. Unter drei Feldern genau ein Punkt in Feld 1 (aeussere Achse, bei
    Gleichstand der Wandanfang).
    """
    if n_grid < DECKENANSCHLUSS_DA3_AB_FELDERN:
        K = sorted({k for k in (achsen_k or ()) if 0 <= k <= n_grid - 1},
                   key=lambda k: (min(k, n_grid - 1 - k), k))
        return [K[0]] if K else []
    Z = [k for k in sorted(set(achsen_k or ())) if 1 <= k <= n_grid - 2]
    if not Z:
        return []
    R = DECKENANSCHLUSS_RANDFELD
    links = [k for k in Z if k + 1 <= R] or [Z[0]]
    rechts = [k for k in reversed(Z) if n_grid - k <= R] or [Z[-1]]
    # Rangfolge der Randpaare: wenigste Paare auf Nachbarachsen, dann kleinste Punktzahl, bei
    # Gleichstand die aeusserste Achse (links vor rechts). Hoechstens 2 x 2 Paare.
    alle = sorted(set(achsen_k if alle_achsen_k is None else alle_achsen_k))
    best = None
    for k0 in links:
        for k1 in rechts:
            if k0 > k1:
                continue
            punkte, kurz = _deckenanschluss_kette([k for k in Z if k0 <= k <= k1], alle)
            if best is None or (kurz, len(punkte)) < (best[1], len(best[0])):
                best = (punkte, kurz)
    return best[0]


def _deckenanschluss_kette(A, alle=None):
    """Punkte zwischen erster und letzter Achse von A (beide gesetzt) — Gegenstueck zu
    deckenanschlussKette(): Kante a→b zulaessig bei b − a ≤ 1125 mm oder wenn b die naechste
    Achse ist; Minimum von (kurz, Punktzahl, Abweichung), ganzzahlig, erster Weg bei
    Gleichstand. `kurz` = Paare auf benachbarten Spannachsen (in `alle` keine Achse
    dazwischen, Fassung 2026-12-09). Rueckgabe (punkte, kurz)."""
    L = len(A)
    if L == 1:
        return [A[0]], 0
    alle = list(A) if alle is None else list(alle)
    max_k = DECKENANSCHLUSS_MAX_MM // GRID   # 1125 mm = exakt 9 Rasterfelder
    k0, S = A[0], A[-1] - A[0]
    pos = [alle.index(k) for k in A]
    F = pos[-1] - pos[0] - 1   # Achsen echt zwischen den Randpunkten
    best = None
    for n in range(2, L + 1):
        # Untergrenze der Nachbarpaare: hoechstens F−n+2 Nicht-Nachbarpaare (je eine eigene
        # Achse dazwischen, die Zwischenpunkte belegen weitere).
        if best is not None and (n - 1) - (F - n + 2) > best[1]:
            break

        def dev(j, c, n=n):
            d = A[j] * (n - 1) - (k0 * (n - 1) + c * S)
            return d * d

        f = [None] * L
        f[0] = (0, dev(0, 0), -1)
        wege = [f]
        for c in range(1, n):
            g = [None] * L
            for j in range(1, L):
                if c == n - 1 and j != L - 1:
                    continue   # der letzte Punkt ist der rechte Randpunkt
                for i in range(j):
                    if f[i] is None or not (j == i + 1 or A[j] - A[i] <= max_k):
                        continue
                    kurz = f[i][0] + (1 if pos[j] - pos[i] == 1 else 0)
                    abw = f[i][1] + dev(j, c)
                    if g[j] is None or kurz < g[j][0] or (kurz == g[j][0] and abw < g[j][1]):
                        g[j] = (kurz, abw, i)
            f = g
            wege.append(f)
        ziel = f[L - 1]
        if ziel is None:
            continue
        if best is None or ziel[0] < best[1]:
            punkte, j = [], L - 1
            for c in range(n - 1, -1, -1):
                punkte.append(A[j])
                j = wege[c][j][2]
            best = (punkte[::-1], ziel[0])
    return best


def deckenanschluss_rand(punkte_k=(), n_grid=0):
    """Randfeld-Befunde einer Deckenanschluss-Punktliste benennen ([A-26]/[A-27], DA 2/DA 3).

    Je Wandende: Punkt in Feld 1 (`feld_1`) oder kein Punkt in Feld 2–3 (`fehlt_feld_2_3`, mit
    dem dem Ende naechsten Punkt ausserhalb von Feld 1 oder None). Nichts wird verschoben.
    """
    if n_grid < DECKENANSCHLUSS_DA3_AB_FELDERN:
        return []   # DA 3 gilt erst ab drei Feldern — siehe deckenanschluss_kurzwand()
    P = sorted(set(punkte_k or ()))
    R = DECKENANSCHLUSS_RANDFELD
    befunde = []
    for ende in ("links", "rechts"):
        def feld(k, ende=ende):
            return k + 1 if ende == "links" else n_grid - k
        for k in P:
            if feld(k) == 1:
                befunde.append({"ende": ende, "grund": "feld_1", "k": k, "feld": 1})
        if not any(2 <= feld(k) <= R for k in P):
            rest = [k for k in P if feld(k) >= 2]
            k = (rest[0] if ende == "links" else rest[-1]) if rest else None
            befunde.append({"ende": ende, "grund": "fehlt_feld_2_3", "k": k,
                            "feld": None if k is None else feld(k)})
    return befunde


def deckenanschluss_kurzwand(punkte_k=(), n_grid=0):
    """Pruefhinweis der KURZEN Wand ([A-26], Fassung 2026-11-10) — Gegenstueck zu
    deckenanschlussKurzwand(): unter drei Feldern genau ein Anschluss je Wand in Feld 1.
    Selbstbeschreibend (regel/grund/text); ab drei Feldern immer leer, nichts wird verschoben.
    """
    if n_grid >= DECKENANSCHLUSS_DA3_AB_FELDERN:
        return []
    P = sorted(set(punkte_k or ()))
    wand = f"Kurze Wand ({n_grid} Felder, {n_grid * GRID} mm)"
    if not P:
        grund = "keine_spannachse"
        text = f"{wand}: keine Spannachse für den Deckenanschluss – Anschluss prüfen"
    elif len(P) == 1:
        grund = "feld_1"
        text = (f"{wand}: ein Deckenanschluss je Wand in Feld 1 (Rasterachse {P[0]}) – "
                f"DA 3 gilt erst ab 3 Feldern; Anschluss prüfen")
    else:
        grund = "mehrere"
        text = (f"{wand}: {len(P)} Deckenanschlüsse gesetzt (Rasterachsen "
                f"{', '.join(str(k) for k in P)}) – vorgesehen ist genau einer je Wand; "
                f"Auswahl prüfen")
    return [{"regel": "A-26", "grund": grund, "laenge_grid": n_grid, "punkte": P, "text": text}]


def deckenanschluss_luecken(punkte_k=()):
    """Abstandsverletzungen einer Deckenanschluss-Punktliste benennen ([A-26])."""
    P = list(punkte_k or ())
    luecken = []
    for i in range(1, len(P)):
        abstand_mm = (P[i] - P[i - 1]) * GRID
        if abstand_mm > DECKENANSCHLUSS_MAX_MM:
            luecken.append({"von_k": P[i - 1], "bis_k": P[i], "abstand_mm": abstand_mm})
    return luecken


def deckenanschluss_abstand(punkte_k=(), n_grid=0, achsen_k=()):
    """Anschluesse auf benachbarten Spannachsen benennen ([A-26], Fassung 2026-12-09, statt
    750 mm) — Gegenstueck zu deckenanschlussAbstand(): je Paar aufeinanderfolgender Punkte
    ohne weitere Spannachse dazwischen ein Eintrag mit dem Abstand; erst ab drei Feldern,
    nichts wird verschoben."""
    if n_grid < DECKENANSCHLUSS_DA3_AB_FELDERN:
        return []
    P = sorted(set(punkte_k or ()))
    achsen = set(achsen_k or ())
    out = []
    for i in range(1, len(P)):
        if any(P[i - 1] < k < P[i] for k in achsen):
            continue
        out.append({"von_k": P[i - 1], "bis_k": P[i], "abstand_mm": (P[i] - P[i - 1]) * GRID})
    return out


def norm_deckenanschluss(arr, achsen_k=(), n_grid=0):
    """Manuell gesetzte Deckenanschlusspunkte normalisieren und validieren ([A-27]).

    Zulaessig ist ausschliesslich der Rasterindex einer WIRKLICH VORHANDENEN Spannachse dieser
    Wand — ein Anschlusspunkt liegt immer auf einer Spannachse. Ein unzulaessiger Wert wird
    NICHT auf die naechste Achse geschoben, sondern benannt und nicht angewandt ([P-9]);
    DOPPELTE Werte sind kein Befund, sondern werden deterministisch zusammengefasst. `None`
    heisst „kein Override"; eine ausdruecklich leere Liste heisst „kein Deckenanschluss" und
    faellt nicht auf die Verteilung zurueck.
    """
    if not isinstance(arr, (list, tuple)):
        return None, []
    achsen = set(achsen_k or ())
    out, fehler = [], []
    for raw in arr:
        if isinstance(raw, bool) or not isinstance(raw, int):
            fehler.append({"grund": "nicht_ganzzahlig", "wert": raw}); continue
        if raw < 0 or raw >= n_grid:
            fehler.append({"grund": "ausserhalb_wand", "wert": raw}); continue
        if raw not in achsen:
            fehler.append({"grund": "keine_spannachse", "wert": raw}); continue
        out.append(raw)
    return sorted(set(out)), fehler


# ---- Tiling-Hilfen ----
# ---- Bodenblech aus Standardlaengen ([A-10]/[A-11]/[A-12]) ----
# Bit-genaues Gegenstueck zu zerlegeBodenblech() in docs/shared/sembla-core.js.
# Das Bodenblech ist kein wandlanges Einzelteil, sondern eine Folge REALER Bleche aus dem
# Vorratssatz (Vielfache von 125 mm, 375…1250 mm): moeglichst wenige und moeglichst grosse
# Teile (die Ordnung dieser beiden Kriterien steht unten) — verwandt mit [Z-2].
# [A-10] Der Sonderzuschnitt ist die AUSNAHME: existiert IRGENDEINE exakte Kombination aus
# Standardlaengen, entsteht keiner. Gewaehlt wird in ZWEI Stufen — erst der Raum der EXAKTEN
# Kombinationen (geringste Teilezahl, darunter die groessten Teile), und nur wenn er leer ist,
# der Sonderpfad. Eine Tiefensuche, die einen Sonderabschluss als Erfolg nimmt, bricht zu frueh
# ab (z. B. 2500 mm aus {1000, 625, 375}, wo 4 x 625 exakt deckt).
# [A-11] ist ein MUSS ueber dieser Optimierung: kein Blechstoss auf einem Steinstoss der
# untersten Lage. Optimiert wird zuerst unter den STOSSFREIEN exakten Kombinationen; gibt es
# exakte, aber keine stossfreie, wird die beste exakte genommen und jeder verletzte Stoss
# BENANNT gemeldet — nie zugunsten eines Sonderzuschnitts umgangen.

def norm_blech_laengen(l):
    """Vorratssatz auf zulaessige Bodenblech-Standardlaengen eingrenzen."""
    return [x for x in norm_laengen(l)
            if isinstance(x, int) and x % GRID == 0 and BLECH_MIN_MM <= x <= BLECH_MAX_MM
            and x in BLECH_LAENGEN_ZULAESSIG]


def blech_auswahl_veraltet(l):
    """[A-10] Enthaelt die Auswahl eine nicht zulaessige Laenge? Dann gilt der ganze Satz."""
    return any(x not in BLECH_LAENGEN_ZULAESSIG for x in norm_laengen(l))


# ---- Bodenblech-Aussparungen ([A-28]/[A-29]/[A-30], #138) ----
# Ein Aussparungseintrag bezeichnet GENAU EIN vollstaendiges 125-mm-Rasterfeld ohne Bodenblech;
# er ist eine MANUELLE Planungseingabe und wird nie abgeleitet, nie gewaehlt und nie verschoben.
# Kanonisch gefuehrt wird er als Rasterindex im Vorspannblock des Wandelements
# (prestress.base_plate_aussparungen_grid).
# [A-28] Aus den Eintraegen entstehen DISJUNKTE Intervalle innerhalb der Wand: dedupliziert,
# aufsteigend, benachbarte Felder zusammengefasst — ueberdeckungsfrei und eingabereihenfolgeunabhaengig.
# [A-30] Ein unzulaessiger Eintrag wird deterministisch VERWORFEN und dabei BENANNT; er wird nie
# auf ein anderes Feld geschoben.
# Bit-genaues Gegenstueck zu normBodenblechAussparungen()/zerlegeBodenblech() im JS-Core.

def norm_bodenblech_aussparungen(arr, n_grid):
    """Manuelle Bodenblech-Aussparungen normalisieren und validieren ([A-28]/[A-30]).

    Gibt (felder, bereiche, fehler) zurueck; `felder is None` heisst „keine Aussparungen".
    """
    if not isinstance(arr, (list, tuple)):
        return None, [], []
    out, fehler = [], []
    for raw in arr:
        if isinstance(raw, bool) or not isinstance(raw, int):
            fehler.append({"grund": "nicht_ganzzahlig", "wert": raw}); continue
        if raw < 0 or raw >= n_grid:
            fehler.append({"grund": "ausserhalb_wand", "wert": raw}); continue
        out.append(raw)
    felder = sorted(set(out))
    # [A-28] Benachbarte Felder werden deterministisch zu EINEM Intervall zusammengefasst.
    bereiche = []
    for k in felder:
        if bereiche and bereiche[-1]["g1"] == k:
            bereiche[-1]["g1"] = k + 1
        else:
            bereiche.append({"g0": k, "g1": k + 1})
    return felder, bereiche, fehler


# ---- Bodenblech im Verband: Kuerzung unter der Verzahnung ([A-32], Miro R03) ----
# Liegt ein Verzahnungsbereich am WANDENDE (g0 == 0 oder g1 == N) und belegt die Wand dort die
# UNTERSTE Lage (start_parity 1), entfaellt unter dem Bereich das Bodenblech dieser Wand; die
# Partnerwand (start_parity 0) behaelt ihr Blech bis zum Wandende. Ein Bereich MITTEN in der
# Wand (T-Anschluss, durchlaufende Wand) wird NIE gekuerzt. Die Kuerzung ist ABGELEITET — frisch
# gerechnet, nie gespeichert — und laeuft ueber denselben Mechanismus wie [A-28]/[A-29]/[A-31].
# Bit-genaues Gegenstueck zu verzahnungsKuerzungen() im JS-Core.

def verzahnungs_kuerzungen(interlocks, N, lage1_fugen=()):
    """Abgeleitete Bodenblech-Kuerzungen unter Verzahnungsbereichen am Wandende ([A-32]).

    Gibt {"kuerzungen", "felder", "hinweise"} zurueck."""
    fugen = {int(g) for g in (lage1_fugen or ())}
    kuerzungen, felder, hinweise = [], [], []
    for il in (interlocks or ()):
        am_anfang, am_ende = il["g0"] == 0, il["g1"] == N
        if not am_anfang and not am_ende:
            # [A-32] T-Anschluss: die durchlaufende Wand behaelt ihr Blech immer.
            if il["start_parity"] == 1:
                hinweise.append({"grund": "durchlaufend_lage1_belegt", "g0": il["g0"],
                                 "g1": il["g1"], "start_parity": il["start_parity"]})
            continue
        if il["start_parity"] != 1:          # Luecke in der untersten Lage: Blech bleibt
            continue
        kuerzungen.append({"g0": il["g0"], "g1": il["g1"], "x0_mm": il["g0"] * GRID,
                           "x1_mm": il["g1"] * GRID, "laenge_mm": (il["g1"] - il["g0"]) * GRID,
                           "ende": ("beide" if am_anfang and am_ende
                                    else "anfang" if am_anfang else "ende")})
        felder.extend(range(il["g0"], il["g1"]))
        # [A-32]/[A-11] Steinfuge der untersten Lage genau an der Kuerzungsgrenze.
        grenze = None if (am_anfang and am_ende) else (il["g1"] if am_anfang else il["g0"])
        if grenze is not None and grenze in fugen:
            hinweise.append({"grund": "fuge_an_kuerzung", "g0": il["g0"], "g1": il["g1"],
                             "grid": grenze, "x_mm": grenze * GRID})
    return {"kuerzungen": kuerzungen, "felder": felder, "hinweise": hinweise}


def _zerlege_blechbereich(x0_mm, x1_mm, L, stoss):
    """[A-29] EINEN zusammenhaengenden Bodenblechbereich [x0, x1) zerlegen — mit genau den
    Regeln aus [A-10]/[A-11]/[A-12]. Seine Enden sind freie Blechenden und keine Stoesse."""

    def frei(x):                       # ein Bereichsende ist kein Stoss
        return x >= x1_mm or (x // GRID) not in stoss

    def exakt(strict):
        """Stufe 1: exakte Kombination — geringste Teilezahl, darunter die groessten Teile."""
        memo = {}

        def rec(x):
            if x == x1_mm:
                return (0, [])
            if x in memo:
                return memo[x]
            best = None
            for l in L:                # absteigend: groesste zuerst
                if x + l > x1_mm or (strict and not frei(x + l)):
                    continue
                t = rec(x + l)
                if t is None:
                    continue
                # Nur eine STRIKT kleinere Teilezahl gewinnt -> bei Gleichstand bleibt die
                # zuerst gefundene, also die mit der groesseren Laenge an dieser Stelle.
                if best is None or t[0] + 1 < best[0]:
                    best = (t[0] + 1,
                            [{"x0_mm": x, "raster_mm": l, "art": "standard"}] + t[1])
            memo[x] = best
            return best

        r = rec(x0_mm)
        return r[1] if r is not None else None

    def mit_sonder(strict):
        """Stufe 2: Groessenpraeferenz, GENAU EIN Sonderzuschnitt am Ende."""
        memo = {}

        def rec(x):
            if x == x1_mm:
                return []
            if x in memo:
                return memo[x]
            out = None
            for l in L:                # absteigend: groesste zuerst
                if x + l > x1_mm or (strict and not frei(x + l)):
                    continue
                t = rec(x + l)
                if t is not None:
                    out = [{"x0_mm": x, "raster_mm": l, "art": "standard"}] + t
                    break
            if out is None:
                rest = x1_mm - x
                # [A-10] Sonderzuschnitt nur, wenn keine Standardlaenge mehr passt
                if rest > 0 and not any(l <= rest for l in L):
                    out = [{"x0_mm": x, "raster_mm": rest, "art": "sonder"}]
            memo[x] = out
            return out

        return rec(x0_mm)

    # Reihenfolge der Wahl: stossfrei exakt -> exakt (Stoss gemeldet) -> stossfrei mit
    # Sonderzuschnitt -> mit Sonderzuschnitt (Stoss gemeldet). Gemeldet wird danach an EINER
    # Stelle aus der gewaehlten Folge, damit kein Pfad still eine Stossverletzung durchlaesst.
    teile = None
    for kandidat in (lambda: exakt(True), lambda: exakt(False),
                     lambda: mit_sonder(True), lambda: mit_sonder(False)):
        teile = kandidat()
        if teile:
            break
    teile = teile or []
    konflikte = []
    for tl in teile:
        e = tl["x0_mm"] + tl["raster_mm"]
        if not frei(e):
            konflikte.append({"grund": "stoss_auf_steinstoss", "x_mm": e, "grid": e // GRID})
    return teile, konflikte


def zerlege_bodenblech(length_mm, laengen_mm, stoss_grid=(), aussparungen=()):
    """Bodenblech deterministisch in reale Teile zerlegen ([A-10]/[A-11]/[A-12] je Bereich,
    [A-28]/[A-29] fuer die Aussparungen). Ohne Aussparungen ist der einzige Bereich die ganze
    Wand — das Ergebnis ist dann bit-genau das bisherige."""
    L = norm_blech_laengen(laengen_mm)
    stoss = {int(g) for g in (stoss_grid or ())}
    konflikte = []
    if not L:
        konflikte.append({"grund": "keine_standardlaenge"})
    luecken = [{"g0": a["g0"], "g1": a["g1"], "x0_mm": a["g0"] * GRID, "x1_mm": a["g1"] * GRID,
                "laenge_mm": (a["g1"] - a["g0"]) * GRID} for a in (aussparungen or ())]
    # [A-29] Belegte und ausgesparte Intervalle sind das Komplement voneinander —
    # ueberdeckungsfrei und zusammen exakt die Wandlaenge.
    bereiche, x = [], 0
    for lu in luecken:
        if lu["x0_mm"] > x:
            bereiche.append({"x0_mm": x, "x1_mm": lu["x0_mm"], "laenge_mm": lu["x0_mm"] - x})
        x = lu["x1_mm"]
    if length_mm > x:
        bereiche.append({"x0_mm": x, "x1_mm": length_mm, "laenge_mm": length_mm - x})

    teile = []
    for b in bereiche:
        # [A-29] Ein Bereich, der kuerzer ist als die kleinste zulaessige Standardlaenge, ist
        # mit den bestehenden Regeln NICHT baubar. Gemeldet wird das BENANNT — die Aussparung
        # wird nie still fallengelassen und der Bereich nie mit dem Nachbarn ueberbrueckt.
        if b["laenge_mm"] < BLECH_MIN_MM:
            konflikte.append({"grund": "bereich_unbaubar", "x_mm": b["x0_mm"],
                              "x0_mm": b["x0_mm"], "x1_mm": b["x1_mm"],
                              "laenge_mm": b["laenge_mm"]})
        bt, bk = _zerlege_blechbereich(b["x0_mm"], b["x1_mm"], L, stoss)
        teile.extend(bt)
        konflikte.extend(bk)
    return {"teile": [{"x0_mm": t["x0_mm"], "raster_mm": t["raster_mm"],
                       "bauteil_mm": t["raster_mm"] - BLECH_SPIEL, "art": t["art"]}
                      for t in teile],
            "konflikte": konflikte, "bereiche": bereiche, "luecken": luecken}


def _seg_joints(start_grid: int, tiling: list[int]) -> set[int]:
    """Absolute Rasterpositionen der INNEREN Fugen (ohne Segmentenden)."""
    js, c = set(), start_grid
    for b in tiling[:-1]:
        c += b
        js.add(c)
    return js

def _candidates(n: int) -> list[list[int]]:
    """i3-maximale Lagen-Varianten fuer Breite n (Raster). i2 immer nur an den Enden."""
    if n < 2:
        return [[]]
    r = n % 3
    if r == 2:
        f = [3] * ((n - 2) // 3)
        return [[2] + f, f + [2]]                   # ein i2: links oder rechts
    if r == 1:
        f = [3] * ((n - 4) // 3)
        return [[2, 2] + f, f + [2, 2]]             # zwei i2: links oder rechts
    m = n // 3
    if m == 1:
        return [[3]]
    f = [3] * (m - 2)
    return [[3] * m, [2, 2] + f + [2], [2] + f + [2, 2]]   # reines i3, oder 3 i2 fuer Versatz

def _pick_tiling(start_grid: int, n: int, prev: set[int]) -> list[int]:
    """Waehlt unter den i3-maximalen Varianten die, die den Fugen der Lage darunter
    ausweicht. Prioritaet: (1) kein Konflikt, (2) max i3, (3) groesster Versatz."""
    best = None
    for comp in _candidates(n):
        js = _seg_joints(start_grid, comp)
        conflict = bool(js & prev)
        i3 = sum(1 for b in comp if b == 3)
        dist = min((abs(j - f) for j in js for f in prev), default=99) if (js and prev) else 99
        key = (not conflict, i3, dist)
        if best is None or key > best[0]:
            best = (key, comp)
    return best[1]

# Hoechstzahl der Suchschritte in `_lege_verband` (Schutz gegen exponentielle Faelle).
LEGE_SCHRITTE = 5000

def _lege_verband(cuts_je_lage: list) -> list:
    """[G-5] Wie `_lege_verband_erg`, liefert nur den Verband."""
    return _lege_verband_erg(cuts_je_lage)[0]


def _rand_fugen(cuts) -> set:
    """[G-21] Fugen, an denen zwei Abschnitte einer Lage aufeinanderstossen (nur neben dem
    Brueckenstein eines T-Anschlusses; sonst leer und damit bit-gleich). Gegenstueck zu `randFugen`."""
    js = set()
    for i in range(len(cuts) - 1):
        if cuts[i][1] == cuts[i + 1][0]:
            js.add(cuts[i][1])
    return js


def _lege_verband_erg(cuts_je_lage: list):
    """[G-5] Legt mehrere Lagen so, dass ueber ALLE Lagen keine Kreuzfuge entsteht.
    Liefert (verband, kreuzfugenfrei).

    Bit-genaues Gegenstueck zu `legeVerband` in sembla-core.js: deterministische
    Rueckverfolgung ueber die Lagen, je Lage nur kreuzfugenfreie Varianten in der
    Vorzugsreihenfolge von `_pick_tiling` (i3-Zahl, Abstand, Kandidatenreihenfolge). Der erste
    Pfad ist die bisherige Gierwahl; ohne kreuzfugenfreie Kombination (oder bei erreichter
    Schrittgrenze) bleibt es bei der Gierwahl samt Meldung."""
    L = len(cuts_je_lage)

    def fugen(cuts, comps):
        js = _rand_fugen(cuts)
        for i, (s, _e) in enumerate(cuts):
            js |= _seg_joints(s, comps[i])
        return js

    def varianten(s, n, prev):
        out, gesehen = [], set()
        for comp in _candidates(n):
            k = tuple(comp)
            if k in gesehen:
                continue
            gesehen.add(k)
            js = _seg_joints(s, comp)
            if js & prev:
                continue
            i3 = sum(1 for b in comp if b == 3)
            dist = min((abs(j - f) for j in js for f in prev), default=99) if (js and prev) else 99
            out.append((comp, i3, dist))
        # stabil: bei Gleichstand gilt die Kandidatenreihenfolge (wie das strikte `>` in _pick_tiling)
        out.sort(key=lambda v: (-v[1], -v[2]))
        return [v[0] for v in out]

    sackgasse = set()
    loesung = [None] * L
    schritte = 0

    def suche(li, prev):
        nonlocal schritte
        # Feste Schrittgrenze statt Laufzeitgrenze: deterministisch und in beiden Cores gleich.
        schritte += 1
        if schritte > LEGE_SCHRITTE:
            return False
        if li == L:
            return True
        memo = (li, tuple(sorted(prev)))
        if memo in sackgasse:
            return False
        cuts = cuts_je_lage[li]
        # [G-21] Feste Fugen neben einem Brueckenstein duerfen der Lage darunter nicht fluchten.
        rand_frei = not (_rand_fugen(cuts) & prev)
        je = [varianten(s, e - s, prev) for (s, e) in cuts]
        if rand_frei and all(je):
            # Kombinationen lexikographisch in Vorzugsreihenfolge (erster Abschnitt aussen)
            idx = [0] * len(cuts)
            while True:
                comps = [je[i][k] for i, k in enumerate(idx)]
                if suche(li + 1, fugen(cuts, comps)):
                    loesung[li] = comps
                    return True
                if schritte > LEGE_SCHRITTE:
                    return False   # abgebrochen ist keine Sackgasse
                i = len(cuts) - 1
                while i >= 0 and idx[i] == len(je[i]) - 1:
                    idx[i] = 0
                    i -= 1
                if i < 0:
                    break
                idx[i] += 1
        sackgasse.add(memo)
        return False

    if suche(0, set()):
        return loesung, True
    # Keine kreuzfugenfreie Kombination (oder Schrittgrenze erreicht): bisherige Gierwahl.
    gier, prev = [], set()
    for cuts in cuts_je_lage:
        comps = [_pick_tiling(s, e - s, prev) for (s, e) in cuts]
        gier.append(comps)
        prev = fugen(cuts, comps)
    return gier, False

def _balanced_fill(a: int, b: int, maxstep: int) -> list[int]:
    if b <= a:
        return [a]
    k = math.ceil((b - a) / maxstep)
    return [round(a + (b - a) * i / k) for i in range(k + 1)]


# ---- Eingabe-Validierung ----
def _kopfsteine(courses, occ, L: int) -> list[tuple[int, int]]:
    """[V-3]/[V-11] Bezugslage der Grundachsen: die KOPFSTEINE der Wand (Fassung 29.10.2026,
    Miro R01 SA 2 / Felix Bauroth).

    Kopfstein ist jeder Stein, ueber dessen Rasterzellen KEIN weiterer Stein liegt. Ohne Staffelung
    und ohne Oeffnung bis zur Oberkante ist das genau die OBERSTE Lage — mit Ausgleichslage
    ([G-13]) also diese. Mit Staffelung ist es die lokale Oberkante; ein an einer Stufe teilweise
    ueberbauter Stein ist kein Kopfstein. Gelesen wird der REALE Verband ([G-11]); ein
    Verzahnungsfeld gilt in `occ` als belegt.
    Ergebnis: Rasterintervalle [a,b), aufsteigend nach a.
    """
    out = []
    for c in courses:
        for st in c["stones"]:
            a, b = st["x0"] // GRID, st["x1"] // GRID
            if not any(occ[r][k] for k in range(a, b) for r in range(c["lage"] + 1, L)):
                out.append((a, b))
    out.sort(key=lambda p: p[0])
    return out


def _stapel_breite(stein_iv, N: int) -> int:
    """[V-11] Stapelwand (Felix Bauroth, 29.10.2026): nur i2 (bzw. nur i3), direkt und OHNE
    Versatz uebereinander. Jede Rasterzelle wird in allen Lagen von demselben Steinintervall
    belegt, alle Steine haben dieselbe Breite. Liefert 2 (i2-Stapel), 3 (i3-Stapel) oder 0."""
    if not stein_iv:
        return 0
    w = stein_iv[0][1] - stein_iv[0][0]
    zelle = [-1] * N
    for a, b in stein_iv:
        if b - a != w:
            return 0
        for k in range(a, b):
            if zelle[k] >= 0 and zelle[k] != a:
                return 0
            zelle[k] = a
    return w if w in (2, 3) else 0


def _grundachsen(steine, N: int, stapel: int = 0) -> set[int]:
    """[V-3]/[V-11] Grundachsen der Auto-Verteilung aus den KOPFSTEINEN (s. `_kopfsteine`).

      [V-3]  i3 `[a,a+3)`  -> `a+1` (Mitte = Feld 2), an JEDER Stelle; auch im i3-Stapel genau
             EINE Achse mittig (SA 3b, KKI 5).
      [V-11] i2-Stapel -> BEIDE Kammern `a` und `a+1` (SA 3a, Issue #122).
      [V-11] sonst i2 als ERSTER Stein  -> `a+1`  (2. Rasterachse, nicht das aeussere Randfeld).
      [V-11] sonst i2 als LETZTER Stein -> `a`    (2. Rasterachse von rechts, s. o.).
      [V-11] i2 im Inneren -> KEINE Grundachse; die Abdeckung uebernimmt danach [V-2].

    Ist ein einzelner i2 zugleich erster UND letzter Kopfstein, ohne dass die Wand ein i2-Stapel
    ist, gilt die Anfangsregel: genau EINE Grundachse auf der 2. Rasterachse.
    """
    def klemm(k: int) -> int:
        return max(0, min(N - 1, k))
    out: set[int] = set()
    for i, (a, b) in enumerate(steine):
        if b - a == 3:
            out.add(klemm(a + 1))
            continue
        if b - a != 2:
            continue
        if stapel == 2:
            out.add(klemm(a)); out.add(klemm(a + 1))
            continue
        if i == 0:
            out.add(klemm(a + 1))
        elif i == len(steine) - 1:
            out.add(klemm(a))
    return out


# #136 Die Hoehe wird hier nicht mehr selbst geprueft, sondern ZERLEGT (`hoehen_zerlegung`) — die
# Pruefung ist Teil der Zerlegung und wirft denselben Fehler wie zuvor. Die REIHENFOLGE der
# Gruende bleibt unveraendert (Laenge vor Hoehe vor Oeffnungen), und die Oeffnungen werden gegen
# die WIRKLICHE Lagenzahl gehalten — mit Ausgleichslage ist das eine Lage mehr.
def _validate_inputs(length_mm: int, height_mm: int, openings: list[Opening],
                     ausgleich_aktiv: bool = False):
    if not isinstance(length_mm, int) or length_mm % GRID != 0:
        raise InvalidDimensionError(f"Wandlaenge {length_mm} ist kein Vielfaches von {GRID} mm")
    if length_mm < 2 * GRID:
        raise InvalidDimensionError(f"Wandlaenge {length_mm} < Mindestmaß {2*GRID} mm")
    Z = hoehen_zerlegung(height_mm, ausgleich_aktiv, COURSE)
    N, L = length_mm // GRID, Z["lagen"]
    for op in openings:
        if op.g1 > N:
            raise InvalidOpeningError(f"Oeffnung ragt ueber Wandlaenge hinaus (g1={op.g1} > N={N})")
        if op.l1 > L:
            raise InvalidOpeningError(f"Oeffnung ragt ueber Wandhoehe hinaus (l1={op.l1} > L={L})")
    # Ueberlappung (geometrisch in grid x lage)
    for i in range(len(openings)):
        for j in range(i + 1, len(openings)):
            a, b = openings[i], openings[j]
            if a.g0 < b.g1 and b.g0 < a.g1 and a.l0 < b.l1 and b.l0 < a.l1:
                raise InvalidOpeningError(f"Oeffnungen ueberlappen: #{i} und #{j}")
    return Z


# ---- Aufbau ----
SEITEN_FUNKTIONEN = ("fassade", "innenausbau", "sicht", "installation")

def _norm_sides(s):
    def f(v, d):
        return v["funktion"] if (isinstance(v, dict) and v.get("funktion") in SEITEN_FUNKTIONEN) else d
    s = s or {}
    return {"vorne": {"funktion": f(s.get("vorne"), "fassade")},
            "hinten": {"funktion": f(s.get("hinten"), "innenausbau")}}

def _norm_prestress(p):
    p = p or {}
    m = p.get("max_span_grid")
    m = m if isinstance(m, int) and m >= 1 else MAX_SPAN_GRID
    fk = p.get("force_kN")
    # Gewindestangen-Standardlaengen ([Z-1]): Vorratssatz der gewaehlten Katalogprodukte.
    # FEHLT das Feld, gilt der kompatible Fallback aus `rod_mm`/ROD (einelementiger Satz ->
    # bit-genau das bisherige Ergebnis). Ist es AUSDRUECKLICH gesetzt und leer, hat der
    # Aufrufer die Auswahl ausgewertet: es ist keine Standardlaenge gewaehlt, also wird auch
    # keine erfunden (`rod_mm` bleibt None, der Zuschnitt bleibt sichtbar offen).
    _rod_roh = p.get("rod_lengths_mm")
    rod_explizit = isinstance(_rod_roh, (list, tuple))
    rod_l = norm_laengen(_rod_roh)
    if rod_l:
        rod = rod_l[0]
    elif rod_explizit:
        rod = None
    else:
        rod = p.get("rod_mm")
        if rod is None or float(rod) <= 0:
            rod = ROD
        else:
            rod = int(rod) if float(rod) == int(float(rod)) else float(rod)
        rod_l = [rod]
    bl = p.get("blech_mm")
    if bl is None or float(bl) <= 0:
        bl = BLECH
    else:
        bl = int(bl) if float(bl) == int(float(bl)) else float(bl)
    # Bodenblech-Standardlaengen ([A-10]): der VORRATSSATZ ist Core-Parameter. Fehlt das Feld,
    # gilt der deterministische Fallback mit dem zulaessigen Satz 1250/625/375/250 mm — nie aus
    # `blech_mm` abgeleitet (das bleibt allein die Modullaenge des Kopfblechs). Ausdruecklich
    # gesetzt und leer heisst: keine Standardlaenge gewaehlt — dann wird keine erfunden.
    # Enthaelt eine gespeicherte Auswahl eine nicht zulaessige Laenge (1125/875 …), gilt der ganze Satz.
    _bll = p.get("blech_lengths_mm")
    blech_l = norm_blech_laengen(_bll) if isinstance(_bll, (list, tuple)) else list(BLECH_LAENGEN)
    if isinstance(_bll, (list, tuple)) and blech_auswahl_veraltet(_bll):
        blech_l = list(BLECH_LAENGEN)
    # Oberer Anschluss ([A-2], #92): DEFAULT ist die SPANNPLATTE — bit-genau wie der JS-Core.
    # Kopfblech bleibt waehlbar, muss dafuer aber ausgesprochen werden.
    top = p.get("top_connection")
    top = top if top in ("spannplatte", "blech") else "spannplatte"
    cg = p.get("columns_grid")
    if isinstance(cg, (list, tuple)):
        cg = sorted({int(k) for k in cg if isinstance(k, (int, float)) and int(k) >= 0})
        cg = cg or None
    else:
        cg = None
    # Startachse der Auto-Verteilung: 0 = 1. Rasterachse (Standard/Bestand), 1 = 2. Rasterachse
    _sa = p.get("start_axis_grid")
    sa = 1 if (_sa == 1 and not isinstance(_sa, bool)) or _sa == "1" else 0
    # Reststueck am oberen Wandabschluss ([Z-6]): `rod_rest_mm` ist das in Modul 1 gewaehlte
    # Reststueck-Produkt (genau eins), `rod_overhang_mm` der konfigurierbare Ueberstand.
    _rr = p.get("rod_rest_mm")
    rr = 0
    if _rr is not None and float(_rr) > 0:
        rr = int(_rr) if float(_rr) == int(float(_rr)) else float(_rr)
    _ue = p.get("rod_overhang_mm")
    ue = ROD_OVERHANG
    if _ue is not None and float(_ue) >= 0:
        ue = int(_ue) if float(_ue) == int(float(_ue)) else float(_ue)
    # Blechdicken ([A-1]): BAUTEILMASSE und damit ausschliesslich Katalogsache. Es gibt dafuer
    # KEINE Core-Konstante mehr und KEINEN Default. Beide gehen in keine Rechnung ein (die
    # Oberkante Bodenblech IST die Steinunterkante, [A-19]) und werden allein AUSGEWIESEN;
    # fehlt oder widerspricht das Katalogmass, bleibt die Dicke None und die Ausgaben benennen
    # die Luecke, statt eine Zahl zu erfinden ([P-9]).
    _bd = p.get("blech_dicke_mm")
    bd = (int(_bd) if float(_bd) == int(float(_bd)) else float(_bd)) \
        if _bd is not None and float(_bd) > 0 else None
    _kbd = p.get("kopfblech_dicke_mm")
    kbd = (int(_kbd) if float(_kbd) == int(float(_kbd)) else float(_kbd)) \
        if _kbd is not None and float(_kbd) > 0 else None
    out = {"max_span_grid": m, "force_kN": fk if fk is not None else None,
           "rod_mm": rod, "rod_lengths_mm": rod_l, "blech_mm": bl,
           "blech_lengths_mm": blech_l, "top_connection": top,
           "columns_grid": cg, "start_axis_grid": sa,
           "blech_dicke_mm": bd, "kopfblech_dicke_mm": kbd,
           "rod_rest_mm": rr, "rod_overhang_mm": ue}
    # Einbaulagen des Spannsystems ([Z-6]/#92) — beide ABGELEITETE Rechenwerte aus Modul 1
    # (Praezedenz `rod_rest_mm`): Fussoffset = halbe Kopplungsmutterhoehe, Kopfzuschlag =
    # Spannplattendicke. Kein Produktmass, keine ID, kein Preis reist mit.
    # Beide OPTIONAL: fehlend/ungueltig -> der Schluessel entsteht gar nicht, das Ergebnis ist
    # bit-genau das bisherige. Ein fehlendes Katalogmass wird NIE durch einen Altwert ersetzt.
    _fo = p.get("rod_fuss_offset_mm")
    if _fo is not None and float(_fo) > 0:
        out["rod_fuss_offset_mm"] = int(_fo) if float(_fo) == int(float(_fo)) else float(_fo)
    _kz = p.get("rod_kopf_zuschlag_mm")
    if _kz is not None and float(_kz) > 0:
        out["rod_kopf_zuschlag_mm"] = int(_kz) if float(_kz) == int(float(_kz)) else float(_kz)
    # Schluesselweite der Kopplungsmutter (#97) — das Werkzeugmass ueber die Schluesselflaechen
    # und damit die reale BREITE des Bauteils, von Modul 1 aus dem gewaehlten Katalogprodukt
    # abgeleitet. Sie geht in KEINE Rechnung ein und wird nur DURCHGEREICHT, damit die Ausgaben
    # die Mutter masstaeblich zeichnen koennen, ohne den Katalog zu lesen ([D-1]) — dieselbe
    # reine Ausweisungsbahn wie die Blechdicken ([A-1]).
    # OPTIONAL: fehlend/ungueltig -> der Schluessel entsteht gar nicht, das Ergebnis ist
    # bit-genau das bisherige. Eine Breite wird NIE erfunden ([P-9]).
    _sw = p.get("kupplung_sw_mm")
    if _sw is not None and float(_sw) > 0:
        out["kupplung_sw_mm"] = int(_sw) if float(_sw) == int(float(_sw)) else float(_sw)
    # Einbauhoehe und Schluesselweite der SPANNMUTTER (#97) — die realen Masse des Bauteils, das
    # oben auf der Spannplatte sitzt, von Modul 1 aus dem gewaehlten Katalogprodukt abgeleitet.
    # Die SCHLUESSELWEITE geht in keine Rechnung ein und wird nur DURCHGEREICHT ([D-1]). Die
    # HOEHE ist seit 07.12.2026 (Felix Bauroth) zusaetzlich ein RECHENWERT: ueber einer
    # Spannplatte geht sie in den Stangenbedarf ein (Ueberstand ab Oberkante Spannmutter).
    # Beide OPTIONAL und voneinander UNABHAENGIG: fehlend/ungueltig -> der Schluessel entsteht
    # gar nicht, das Ergebnis ist bit-genau das bisherige. Ein Mass wird NIE erfunden ([P-9]).
    _smh = p.get("spannmutter_h_mm")
    if _smh is not None and float(_smh) > 0:
        out["spannmutter_h_mm"] = int(_smh) if float(_smh) == int(float(_smh)) else float(_smh)
    _smsw = p.get("spannmutter_sw_mm")
    if _smsw is not None and float(_smsw) > 0:
        out["spannmutter_sw_mm"] = int(_smsw) if float(_smsw) == int(float(_smsw)) else float(_smsw)
    # BREITE der Spannplatte (#97) — das reale Bauteilmass der Auflagerflaeche entlang der Wand,
    # von Modul 1 aus dem gewaehlten Katalogprodukt (`breite_mm`) abgeleitet. Sie geht in KEINE
    # Rechnung ein und wird nur DURCHGEREICHT, damit die Ausgaben die Platte masstaeblich
    # zeichnen koennen, ohne den Katalog zu lesen ([D-1]). Nicht zu verwechseln mit
    # `rod_kopf_zuschlag_mm` (der DICKE derselben Platte), die oben ein echter Rechenwert ist;
    # deshalb haengt die Breite auch NICHT am oberen Anschluss.
    # OPTIONAL: fehlend/ungueltig -> der Schluessel entsteht gar nicht, das Ergebnis ist
    # bit-genau das bisherige. Eine Breite wird NIE erfunden ([P-9]).
    _spb = p.get("spannplatte_b_mm")
    if _spb is not None and float(_spb) > 0:
        out["spannplatte_b_mm"] = int(_spb) if float(_spb) == int(float(_spb)) else float(_spb)
    # Einbauhoehe und Schluesselweite der MUTTER DES EINLEGEBLECHS ([A-16]) und Schluesselweite
    # der SECHSKANTSCHRAUBE FUSS ([A-19]) (#97) — die realen Masse beider Bauteile, von Modul 1
    # aus den gewaehlten Katalogprodukten abgeleitet. Auch sie gehen in KEINE Rechnung ein und
    # werden nur DURCHGEREICHT, damit die Ausgaben beide Teile masstaeblich zeichnen koennen,
    # ohne den Katalog zu lesen ([D-1]).
    # Eine KOPFHOEHE der Schraube gibt es hier bewusst NICHT: sie ist ein festes Normmass der
    # Zeichnung (SPANN_MM.kopf_h_mm, DIN 933 M10, seit 2026-10-07), kein Wandelementfeld.
    # Alle drei OPTIONAL und voneinander UNABHAENGIG: fehlend/ungueltig -> der Schluessel
    # entsteht gar nicht, das Ergebnis ist bit-genau das bisherige ([P-9]).
    _zph = p.get("zp_mutter_h_mm")
    if _zph is not None and float(_zph) > 0:
        out["zp_mutter_h_mm"] = int(_zph) if float(_zph) == int(float(_zph)) else float(_zph)
    _zpsw = p.get("zp_mutter_sw_mm")
    if _zpsw is not None and float(_zpsw) > 0:
        out["zp_mutter_sw_mm"] = int(_zpsw) if float(_zpsw) == int(float(_zpsw)) else float(_zpsw)
    _sksw = p.get("senkkopf_sw_mm")
    if _sksw is not None and float(_sksw) > 0:
        out["senkkopf_sw_mm"] = int(_sksw) if float(_sksw) == int(float(_sksw)) else float(_sksw)
    # Schaftdurchmesser derselben Schraube (2026-10-07, [D-4]) — Nenndurchmesser des Gewindes,
    # nur DURCHGEREICHT, OPTIONAL und unabhaengig.
    _skd = p.get("senkkopf_d_mm")
    if _skd is not None and float(_skd) > 0:
        out["senkkopf_d_mm"] = int(_skd) if float(_skd) == int(float(_skd)) else float(_skd)
    # BREITE des EINLEGEBLECHS in Wandrichtung ([A-14]) — reales Bauteilmass aus dem Katalog
    # (`breite_mm` der Rolle „Einlegeblech"), nur DURCHGEREICHT, damit die Ausgaben das Blech
    # masstaeblich zeichnen koennen ([D-1]). OPTIONAL: fehlend/ungueltig -> der Schluessel
    # entsteht gar nicht, das Ergebnis ist bit-genau das bisherige ([P-9]).
    _ebb = p.get("einlegeblech_b_mm")
    if _ebb is not None and float(_ebb) > 0:
        out["einlegeblech_b_mm"] = int(_ebb) if float(_ebb) == int(float(_ebb)) else float(_ebb)
    # Manuelle Zwischenspannpunkte ([A-17]) sind ein OVERRIDE: der Schluessel entsteht nur, wenn
    # er ausdruecklich gesetzt ist. Fehlt er, gilt die Auto-Ableitung ([A-15]) — und weil sie
    # nirgends gespeichert wird, entsteht im Wandelement auch kein Feld dafuer. `build_wall`
    # ersetzt die rohe Liste durch die validierte (dedupliziert, sortiert).
    _zp = p.get("zwischenpunkte_mm")
    if isinstance(_zp, (list, tuple)):
        out["zwischenpunkte_mm"] = list(_zp)
    # Feste Reihe des Einlegeblechs (T133): nur wenn gesetzt, sonst Automatik ([A-15]).
    _er = norm_einlegeblech_reihe(p.get("einlegeblech_reihe"))
    if _er is not None:
        out["einlegeblech_reihe"] = _er
    # Manuell gesetzte Ausgleichspunkte ([A-24]) sind aus genau demselben Grund ein Override:
    # der Schluessel entsteht nur, wenn er ausdruecklich gesetzt ist. Fehlt er, gilt die
    # Verteilung nach [A-20]…[A-23], und im Wandelement entsteht auch kein Feld dafuer.
    _ag = p.get("ausgleich_override_mm")
    if isinstance(_ag, (list, tuple)):
        out["ausgleich_override_mm"] = list(_ag)
    # Manuell gesetzte Deckenanschlusspunkte ([A-27]) sind aus genau demselben Grund ein
    # Override: der Schluessel entsteht nur, wenn er ausdruecklich gesetzt ist. build_wall
    # ersetzt die rohe Liste durch die validierte, sobald die Spannachsen feststehen.
    _dc = p.get("deckenanschluss_grid")
    if isinstance(_dc, (list, tuple)):
        out["deckenanschluss_grid"] = list(_dc)
    # Manuell gewaehlte Bodenblech-Aussparungen ([A-28], #138) sind eine kanonische
    # PLANUNGSEINGABE und stehen — wie der Vorratssatz der Bodenblechlaengen — im Vorspannblock.
    # Der Schluessel entsteht NUR, wenn er ausdruecklich gesetzt ist: eine Wand ohne
    # Aussparungen bleibt bit-genau unveraendert. build_wall ersetzt die rohe Liste durch die
    # validierte (dedupliziert, sortiert).
    _bpa = p.get("base_plate_aussparungen_grid")
    if isinstance(_bpa, (list, tuple)):
        out["base_plate_aussparungen_grid"] = list(_bpa)
    return out

# #136 Eingangsnormalisierung, kein Kantenleser: die Stufenhoehe wird — genau wie x0/x1 auf das
# GRID — auf das Lagenraster gebracht. Welche Lage damit gemeint ist und wo deren Oberkante
# liegt, entscheidet danach allein die kanonische Kantenliste in `build_wall`.
#
# #136 `max_hoehe_mm` ist die REGULAERE Wandhoehe (n x COURSE), nicht die Zielhoehe: eine
# Staffelung bleibt im 200-mm-Raster und erzeugt NIE eine zweite Ausgleichslage. Ohne
# Ausgleichslage sind beide Masse identisch und die Normalisierung bit-genau die bisherige.
def _norm_steps(steps, length_mm, max_hoehe_mm):
    out = []
    for s in (steps or []):
        x0 = max(0, round(int(s.get("x0_mm", 0)) / GRID) * GRID)
        x1 = min(length_mm, round(int(s.get("x1_mm", 0)) / GRID) * GRID)
        h = max(0, min(max_hoehe_mm, round(int(s.get("height_mm", 0)) / COURSE) * COURSE))
        if x1 > x0:
            out.append({"x0_mm": x0, "x1_mm": x1, "height_mm": h})
    return out


# ---- Verzahnungsbereich ([G-10]/[G-11]/[G-12]) ----
# Ein Verzahnungsbereich ist ein Laengsabschnitt [g0, g1) der Wand, in dem alternierend in jeder
# zweiten Lage die Steine fehlen. Die Startparitaet (0 = unterste Lage ausgespart, 1 = erst die
# zweite Lage ausgespart) ist frei waehlbar.
# [G-11] (Fassung 06.11.2026) Die Spannachsen werden aus dem REAL gelegten Verband verteilt
# (nach der Aussparung), damit [V-2] fuer genau die Steine gilt, die gebaut werden. Segmente und
# Stangenstuecke einer Achse entstehen aus der Rasterbelegung, in der das Verzahnungsfeld als
# belegt gilt — sie haengen nicht an der Verzahnung.

def norm_interlocks(arr, N, openings=None):
    """Normalisiert und validiert Verzahnungsbereiche.
    arr: rohe interlocks
    N: Wandlaenge in Rastern
    openings: Liste von Opening-Objekten (zur Ueberlappungspruefung)
    Gibt (interlocks, fehler) zurueck."""
    if not arr or not isinstance(arr, (list, tuple)):
        return [], []
    openings = openings or []
    out = []
    fehler = []
    for raw in arr:
        g0 = raw.get("g0")
        g1 = raw.get("g1")
        sp = raw.get("start_parity")
        bereich = {"g0": g0, "g1": g1, "start_parity": sp}
        # Ganzzahlig, gueltiges Intervall, innerhalb der Wand
        try:
            g0 = int(g0)
            g1 = int(g1)
        except (TypeError, ValueError):
            fehler.append({"grund": "nicht_ganzzahlig", "bereich": bereich})
            continue
        if g1 <= g0:
            fehler.append({"grund": "leeres_intervall", "bereich": bereich})
            continue
        if g0 < 0 or g1 > N:
            fehler.append({"grund": "ausserhalb_wand", "bereich": bereich})
            continue
        try:
            sp = int(sp)
        except (TypeError, ValueError):
            sp = -1
        if sp not in (0, 1):
            fehler.append({"grund": "ungueltige_paritaet", "bereich": bereich})
            continue
        # Ueberlappung mit Oeffnungen
        overlap = False
        for op in openings:
            if g0 < op.g1 and op.g0 < g1:
                overlap = True
                break
        if overlap:
            fehler.append({"grund": "ueberlappt_oeffnung", "bereich": bereich})
            continue
        out.append({"g0": g0, "g1": g1, "start_parity": sp})
    # Sortieren nach g0
    out.sort(key=lambda x: x["g0"])
    # Ueberlappung untereinander pruefen
    i = 0
    while i < len(out) - 1:
        if out[i]["g1"] > out[i + 1]["g0"]:
            fehler.append({"grund": "ueberlappt_verzahnung", "bereich": out[i + 1]})
            out.pop(i + 1)
        else:
            i += 1
    return out, fehler


# ---- T-Anschluss: Brueckenstein ueber dem Verzahnungsfeld ([G-21]) ----
# Bit-genaues Gegenstueck zu `tAnschlussVerband` in sembla-core.js (Begruendung dort): in den
# vollen Lagen der durchlaufenden Wand ueberbrueckt ein Stein das Verzahnungsfeld F — mittig
# (i3 ueber F-1..F+1), sonst wechselseitig (i3, i2, gemischt); geht nichts auf: Fehler.

_T_VARIANTEN = [{"variante": "mittig", "links": 3, "rechts": 3}] + [
    {"variante": "wechselseitig", "links": a, "rechts": b, "zuerst": z}
    for (a, b) in ((3, 3), (2, 2), (3, 2), (2, 3)) for z in ("links", "rechts")]
T_KOMBI_MAX = 4096
T_VERBAND_MAX = 16


def ist_t_anschluss(il, N) -> bool:
    """Ist der Bereich der T-Anschluss einer durchlaufenden Wand ([G-21])?"""
    return bool(il) and il["g0"] > 0 and il["g1"] < N and il["g1"] - il["g0"] == 1


def _t_bruecke(il, v, j):
    if v["variante"] == "mittig":
        return (il["g0"] - 1, il["g1"] + 1)
    seite = v["zuerst"] if j % 2 == 0 else ("rechts" if v["zuerst"] == "links" else "links")
    return (il["g1"] - v["links"], il["g1"]) if seite == "links" else (il["g0"], il["g0"] + v["rechts"])


def _abschnitt_mit(cuts, a, b):
    for c in cuts:
        if c[0] <= a and b <= c[1]:
            return c
    return None


def _t_anschluss_verband(interlocks, cuts_je_lage, N):
    T = [il for il in interlocks if ist_t_anschluss(il, N)]
    if not T:
        return None
    L = len(cuts_je_lage)
    fehler, aktiv = [], []
    for il in T:
        voll, luecke = [], []
        for li in range(L):
            if li % 2 == il["start_parity"]:
                for (s, e) in cuts_je_lage[li]:
                    if (e == il["g0"] or s == il["g1"]) and (e - s) in FORBIDDEN_N:
                        luecke.append({"lage": li, "start_grid": s, "breite_grid": e - s})
            elif _abschnitt_mit(cuts_je_lage[li], il["g0"], il["g1"]):
                voll.append(li)
        kopf = {"g0": il["g0"], "g1": il["g1"], "start_parity": il["start_parity"]}
        if luecke:
            fehler.append({**kopf, "grund": "luecke_restbreite", "segmente": luecke})
            continue
        if not voll:
            continue
        passend = []
        for v in _T_VARIANTEN:
            ok = True
            for j, li in enumerate(voll):
                b0, b1 = _t_bruecke(il, v, j)
                c = _abschnitt_mit(cuts_je_lage[li], il["g0"], il["g1"])
                if not (c[0] <= b0 and b1 <= c[1] and (b0 - c[0]) not in FORBIDDEN_N
                        and (c[1] - b1) not in FORBIDDEN_N):
                    ok = False
                    break
            if ok:
                passend.append(v)
        if not passend:
            c = _abschnitt_mit(cuts_je_lage[voll[0]], il["g0"], il["g1"])
            fehler.append({**kopf, "grund": "kein_brueckenstein", "lage": voll[0],
                           "abstand_links": il["g0"] - c[0], "abstand_rechts": c[1] - il["g1"]})
            continue
        aktiv.append({"il": il, "voll": voll, "passend": passend})

    def baue(wahl):
        cuts = [[(x[0], x[1]) for x in c] for c in cuts_je_lage]
        fest = [set() for _ in range(L)]
        for i, a in enumerate(aktiv):
            v = a["passend"][wahl[i]]
            for j, li in enumerate(a["voll"]):
                b0, b1 = _t_bruecke(a["il"], v, j)
                k = next((k for k, x in enumerate(cuts[li])
                          if x[0] not in fest[li] and x[0] <= b0 and b1 <= x[1]), None)
                if k is None:
                    return None
                x = cuts[li][k]
                teil = []
                if b0 > x[0]:
                    teil.append((x[0], b0))
                teil.append((b0, b1))
                if x[1] > b1:
                    teil.append((b1, x[1]))
                cuts[li] = cuts[li][:k] + teil + cuts[li][k + 1:]
                fest[li].add(b0)
        for li in range(L):
            if not fest[li]:
                continue
            for k, (s, e) in enumerate(cuts[li]):
                if s in fest[li]:
                    continue
                nachbar = (k > 0 and cuts[li][k - 1][1] == s) or (k + 1 < len(cuts[li]) and cuts[li][k + 1][0] == e)
                if nachbar and (e - s) in FORBIDDEN_N:
                    return None
        return cuts

    wahl_ok = cuts_ok = erg = erste = None
    if aktiv:
        wahl = [0] * len(aktiv)
        kombis = laeufe = 0
        while True:
            kombis += 1
            if kombis > T_KOMBI_MAX:
                break
            cuts = baue(wahl)
            if cuts is not None:
                r = _lege_verband_erg(cuts)
                if erste is None:
                    erste = (list(wahl), cuts, r)
                if r[1]:
                    wahl_ok, cuts_ok, erg = list(wahl), cuts, r
                    break
                laeufe += 1
                if laeufe >= T_VERBAND_MAX:
                    break
            i = len(aktiv) - 1
            while i >= 0 and wahl[i] == len(aktiv[i]["passend"]) - 1:
                wahl[i] = 0
                i -= 1
            if i < 0:
                break
            wahl[i] += 1
        if wahl_ok is None and erste is not None:
            wahl_ok, cuts_ok, erg = erste
    t_anschluss = []
    if wahl_ok is not None:
        for i, a in enumerate(aktiv):
            v = a["passend"][wahl_ok[i]]
            br = []
            for j, li in enumerate(a["voll"]):
                b0, b1 = _t_bruecke(a["il"], v, j)
                br.append({"lage": li, "g0": b0, "g1": b1, "typ": "i2" if b1 - b0 == 2 else "i3"})
            t_anschluss.append({"g0": a["il"]["g0"], "g1": a["il"]["g1"],
                                "start_parity": a["il"]["start_parity"],
                                "variante": v["variante"], "bruecken": br})
    else:
        for a in aktiv:
            c = _abschnitt_mit(cuts_je_lage[a["voll"][0]], a["il"]["g0"], a["il"]["g1"])
            fehler.append({"g0": a["il"]["g0"], "g1": a["il"]["g1"], "start_parity": a["il"]["start_parity"],
                           "grund": "kein_brueckenstein", "lage": a["voll"][0],
                           "abstand_links": a["il"]["g0"] - c[0], "abstand_rechts": c[1] - a["il"]["g1"]})
    fehler.sort(key=lambda f: f["g0"])
    cuts = cuts_ok if cuts_ok is not None else cuts_je_lage
    return {"cuts": cuts, "verband": erg[0] if erg is not None else _lege_verband(cuts),
            "t_anschluss": t_anschluss, "fehler": fehler}



def _achsen_ohne_nachbarn(G, N, maxspan, stein_iv, sym_i3, nur_mittig, fest, sym_mitte):
    """[V-15] Achsmenge mit den wenigsten Nachbarpaaren und kleinster Aenderung gegen G
    (Gegenstueck zu `achsenOhneNachbarn` der Betriebskopie, bit-gleich)."""
    NONE, FAR, E = maxspan + 1, maxspan + 2, maxspan + 3
    ende_bei = [[] for _ in range(N)]
    for a, b in stein_iv:
        if 0 <= b - 1 < N:
            ende_bei[b - 1].append(a)
    sym_bei = [[] for _ in range(N)]
    for a in sym_i3:
        if a + 2 < N:
            sym_bei[a + 2].append(a)
    dp = [None] * (8 * E)
    dp[0 * E + NONE] = (0, 0)
    zurueck = []
    for k in range(N):
        nd, bp = [None] * (8 * E), [-1] * (8 * E)
        for z in range(8 * E):
            v = dp[z]
            if v is None:
                continue
            b, e = z // E, z % E
            for x in (0, 1):
                if fest(k) and not x:
                    continue
                paar = 0
                if x:
                    if e == FAR or (e != NONE and e + 1 > maxspan):
                        continue
                    if e == 0:
                        paar = 1
                    ne = 0
                else:
                    ne = NONE if e == NONE else (FAR if (e == FAR or e + 1 > maxspan) else e + 1)
                nb = ((b << 1) | x) & 7
                ok = all(not (ne == NONE or ne == FAR or ne > k - a) for a in ende_bei[k])
                if ok:
                    for a in sym_bei[k]:
                        xa, xm, xc = (nb >> 2) & 1, (nb >> 1) & 1, nb & 1
                        if xa != xc or (not xa and not xm) or (a in nur_mittig and xa):
                            ok = False
                            break
                if not ok:
                    continue
                in_g = k in G
                kosten = v[1] + (0 if x == (1 if in_g else 0) else (1 if x else (10 if k in sym_mitte else 1)))
                w = (v[0] + paar, kosten)
                nz = nb * E + ne
                alt = nd[nz]
                if alt is None or w[0] < alt[0] or (w[0] == alt[0] and w[1] < alt[1]):
                    nd[nz] = w
                    bp[nz] = z * 2 + x
        zurueck.append(bp)
        dp = nd
    best = -1
    for z in range(8 * E):
        v = dp[z]
        if v is None:
            continue
        if best < 0 or v[0] < dp[best][0] or (v[0] == dp[best][0] and v[1] < dp[best][1]):
            best = z
    if best < 0:
        return G
    out, z = set(), best
    for k in range(N - 1, -1, -1):
        t = zurueck[k][z]
        if t & 1:
            out.add(k)
        z = t >> 1
    return out

def build_wall(name: str, length_mm: int, height_mm: int,
               openings: Iterable[Opening] | None = None, sides=None, prestress=None, steps=None,
               interlocks=None, ausgleichslage_aktiv: bool = False,
               ausgleich_hoehen_mm=None) -> dict:
    _PS = _norm_prestress(prestress)
    _maxspan = _PS["max_span_grid"]
    _rod = _PS["rod_mm"]
    _top = _PS["top_connection"]   # 'blech' (Kopfblech) | 'spannplatte'
    """Baut ein Wandelement aus Laenge/Hoehe (mm) und Oeffnungen.

    Wirft InvalidDimensionError / InvalidOpeningError bei strukturell ungueltigen
    Eingaben. Planerische Verstoesse (z.B. starres Maß N=4, Versatz) werden NICHT
    als Exception geworfen, sondern im Feld 'validation' gemeldet (buildable=False).
    """
    openings = list(openings or [])
    # #136 Nur ein AUSDRUECKLICHES True aktiviert die Ausgleichslage. Alles andere (fehlend,
    # None, "false") ist der Altstand und wird nie als Aktivierung gedeutet.
    _AUSGLEICH = ausgleichslage_aktiv is True
    _Z = _validate_inputs(length_mm, height_mm, openings, _AUSGLEICH)
    N, L = length_mm // GRID, _Z["lagen"]
    # #136 Die KANONISCHE Lagengeometrie: je Lage Unterkante, Oberkante und Hoehe in mm. Ab hier
    # wird keine Lagenkante mehr aus `Lagenindex x COURSE` gerechnet, sondern aus _KANTEN gelesen.
    # #136 Die oberste Lage kann eine Ausgleichslage mit der Resthoehe sein — jeder Leser unten
    # rechnet damit unveraendert weiter, weil er die Kante LIEST.
    _KANTEN = _Z["kanten"]
    # [A-15] Vorgabereihe der Einlegebleche aus der hoechsten Stelle der Wand (Felix 11.12.2026).
    _ZP_VORGABE = vorgabe_zwischenpunkt(_KANTEN, _PS.get("einlegeblech_reihe"))

    def _oberkante_bis_lage(n):
        """Oberkante der obersten vorhandenen Lage einer Rasterspalte (0 Lagen -> 0 mm)."""
        return _KANTEN[n - 1]["oberkante_mm"] if n > 0 else 0
    # [G-10]/[G-12] Verzahnungsbereiche normalisieren und validieren
    _IL_interlocks, _IL_fehler = norm_interlocks(interlocks, N, openings)
    # [A-17] Manuelle Zwischenspannpunkte validieren. Ohne Override bleibt `_ZP` None und die
    # Auto-Ableitung nach [A-15] greift je Segment — gespeichert wird davon nichts.
    _ZP, _ZP_fehler = norm_zwischenpunkte(_PS.get("zwischenpunkte_mm"), height_mm, COURSE)
    if _ZP is not None:
        _PS["zwischenpunkte_mm"] = _ZP

    # Staffelung / getreppter Aufbau: je Spalte lokale Oberkante (Anzahl Lagen)
    _STEPS = _norm_steps(steps, length_mm, _Z["regulaer_hoehe_mm"])
    _top_lage = []
    for k in range(N):
        xc = (k + 0.5) * GRID
        st = None
        for s in _STEPS:
            if s["x0_mm"] <= xc < s["x1_mm"]:
                st = s; break
        # #136 Hier entsteht nur die ANZAHL der Lagen dieser Spalte (Eingangsmass -> Lagenraster,
        # wie x0/x1 -> GRID). Die zugehoerige Oberkante wird danach aus _KANTEN gelesen.
        # #136 OHNE Staffelung reicht die Spalte an die GLOBALE Oberkante — einschliesslich der
        # Ausgleichslage. MIT Staffelung bleibt sie im 200-mm-Raster und endet spaetestens auf
        # der obersten REGULAEREN Lage: eine Stufe erzeugt nie eine zweite Ausgleichslage.
        _top_lage.append(max(0, min(_Z["regulaer"], round(st["height_mm"] / COURSE)))
                         if st is not None else L)

    def _runs_at(li):
        runs = []; start = None
        for k in range(N):
            present = _top_lage[k] > li
            if present:
                if start is None: start = k
            elif start is not None:
                runs.append((start, k)); start = None
        if start is not None: runs.append((start, N))
        return runs

    # ---- Erster Durchgang: VOLLSTAENDIGER Steinverband (Basis fuer occ = Rasterbelegung) ----
    # Dieser erste Durchgang laeuft IMMER — auch bei Verzahnungsbereichen. Ohne Verzahnung ist er
    # zugleich der reale Verband, aus dem die Spannachsen verteilt werden ([G-11]).
    courses, rigid_lagen, invalid_segments = [], [], []
    cuts_voll = []
    for li in range(L):
        cuts = _runs_at(li)
        for op in openings:
            if op.l0 <= li < op.l1:
                nc = []
                for (s, e) in cuts:
                    if op.g1 <= s or op.g0 >= e:
                        nc.append((s, e)); continue
                    if op.g0 > s: nc.append((s, op.g0))
                    if op.g1 < e: nc.append((op.g1, e))
                cuts = nc
        rig = False
        for (s, e) in cuts:
            w = e - s
            if w in FORBIDDEN_N:
                rig = True
                seg = {"lage": li, "start_grid": s, "breite_grid": w}
                if seg not in invalid_segments:
                    invalid_segments.append(seg)
        if rig:
            rigid_lagen.append(li)
        cuts_voll.append(cuts)
    # [G-5] Tiling ueber ALLE Lagen gemeinsam (`_lege_verband`): eine Lage darf der Lage darueber
    # nicht den kreuzfugenfreien Ausweg verbauen. Wo die bisherige Gierwahl kreuzfugenfrei ist,
    # ist das Ergebnis bit-gleich.
    verband_voll = _lege_verband(cuts_voll)
    for li in range(L):
        stones, joints = [], set()
        for i, (s, _e) in enumerate(cuts_voll[li]):
            comp = verband_voll[li][i]
            joints |= _seg_joints(s, comp)
            g = s
            for b in comp:
                stones.append({"type": "i2" if b == 2 else "i3", "x0": g * GRID, "x1": (g + b) * GRID})
                g += b
        # #136 Jede Lage traegt ihre Geometrie selbst — Unterkante, Oberkante und Hoehe in mm.
        _c = {"lage": li, "unterkante_mm": _KANTEN[li]["unterkante_mm"],
              "oberkante_mm": _KANTEN[li]["oberkante_mm"],
              "hoehe_mm": _KANTEN[li]["hoehe_mm"]}
        # #136 Nur die Ausgleichslage traegt das Merkmal — eine regulaere Lage bekommt kein Feld,
        # das sie vorher nicht hatte (die goldenen 200-mm-Fixtures bleiben unveraendert).
        if _KANTEN[li].get("ausgleich"):
            _c["ausgleich"] = True
        _c["stones"] = stones
        _c["joints_grid"] = sorted(joints)
        courses.append(_c)

    # [G-11] `occ` ist die RASTERBELEGUNG der Wandflaeche — gebildet VOR dem Aussparen. Ein
    # Verzahnungsfeld gilt darin als BELEGT (dort liegt in den ausgesparten Lagen der Stein der
    # Partnerwand; eine Achse im Feld laeuft durch beide Waende, [A-33]). Aus `occ` entstehen
    # Segmente und Stangenstuecke; sie haengen damit nicht an der Verzahnung.
    occ = [[False] * N for _ in range(L)]
    for c in courses:
        for st in c["stones"]:
            for cc in range(st["x0"] // GRID, st["x1"] // GRID):
                occ[c["lage"]][cc] = True

    # ---- Zweiter Durchgang: Aussparung fuer Verzahnungsbereiche ([G-10]) ----
    # Bei gueltigen Verzahnungsbereichen wird das Tiling DETERMINISTISCH NEU GERECHNET: die
    # Bereiche werden wie Luecken aus den runs/cuts herausgeschnitten, bevor `_pick_tiling` laeuft.
    # So endet kein Stein im Bereich und der verbleibende Verband wird deterministisch neu gelegt.
    # `occ` (Rasterbelegung) bleibt unberuehrt; die Achsverteilung liest danach den REALEN Verband ([G-11]).
    interlock_invalid_segments = []
    # [G-21] T-Anschluesse: gewaehlte Variante je Bereich bzw. Fehler (nur mit T-Anschluss gesetzt).
    t_anschluss = t_anschluss_fehler = None
    if _IL_interlocks:
        # [G-5] Der REALE Verband wird LAGENUEBERGREIFEND neu gelegt — auch die nicht ausgesparten
        # Lagen. Sonst blieben sie aus dem Vollverband stehen und ihre Fugen fluchteten mit der
        # darunter neu gelegten, verkuerzten Lage (#143).
        # [G-11] Die Achsverteilung unten liest diesen REALEN Verband; `occ` steht oben bereits fest.
        cuts_je_lage = []
        for li in range(L):
            # cuts aus dem vollstaendigen Verband holen (gleicher Weg wie oben)
            cuts = _runs_at(li)
            for op in openings:
                if op.l0 <= li < op.l1:
                    nc = []
                    for (s, e) in cuts:
                        if op.g1 <= s or op.g0 >= e:
                            nc.append((s, e)); continue
                        if op.g0 > s: nc.append((s, op.g0))
                        if op.g1 < e: nc.append((op.g1, e))
                    cuts = nc
            # Verzahnungsbereiche DIESER Lage (passende Paritaet) wie Luecken herausschneiden
            relevant_ils = [il for il in _IL_interlocks if li % 2 == il["start_parity"]]
            for il in relevant_ils:
                nc = []
                for (s, e) in cuts:
                    if il["g1"] <= s or il["g0"] >= e:
                        nc.append((s, e)); continue
                    if il["g0"] > s: nc.append((s, il["g0"]))
                    if il["g1"] < e: nc.append((il["g1"], e))
                cuts = nc
            # Nicht baubare Restbreiten durch Verzahnung melden (getrennt von den
            # strukturellen); ohne Aussparung in dieser Lage steht die Restbreite schon oben.
            for (s, e) in cuts:
                w = e - s
                if relevant_ils and w in FORBIDDEN_N:
                    seg = {"lage": li, "start_grid": s, "breite_grid": w}
                    if seg not in interlock_invalid_segments:
                        interlock_invalid_segments.append(seg)
            cuts_je_lage.append(cuts)
        # [G-21] T-Anschluss: Brueckensteine in den vollen Lagen (nur mit T-Anschluss).
        _TA = _t_anschluss_verband(_IL_interlocks, cuts_je_lage, N)
        if _TA is not None:
            t_anschluss, t_anschluss_fehler = _TA["t_anschluss"], _TA["fehler"]
            cuts_je_lage = _TA["cuts"]
        # [G-5] Neues Tiling ueber ALLE Lagen gemeinsam — auch die unterste Lage muss der Lage
        # darueber einen kreuzfugenfreien Ausweg lassen (`_lege_verband`).
        verband = _TA["verband"] if _TA is not None else _lege_verband(cuts_je_lage)
        for li in range(L):
            # [G-21] Fugen neben einem Brueckenstein sind reale Steinberuehrungen (ohne T leer).
            stones, joints = [], _rand_fugen(cuts_je_lage[li])
            for i, (s, _e) in enumerate(cuts_je_lage[li]):
                comp = verband[li][i]
                joints |= _seg_joints(s, comp)
                g = s
                for b in comp:
                    stones.append({"type": "i2" if b == 2 else "i3", "x0": g * GRID, "x1": (g + b) * GRID})
                    g += b
            courses[li]["stones"] = stones
            # [G-5] Die Fugen der Lage sind die REALEN Steinberuehrungen des ausgesparten
            # Verbands — Aussen- und Lueckenkanten zaehlen nicht.
            courses[li]["joints_grid"] = sorted(joints)

    # [G-11] Fassung 06.11.2026 (Miro R03): die Spannachsen werden aus dem REAL GELEGTEN Verband
    # verteilt — NACH der Verzahnungsaussparung (s. Betriebskopie). Ohne Verzahnung bit-gleich.
    stein_iv = [(st["x0"] // GRID, st["x1"] // GRID) for c in courses for st in c["stones"]]
    # [V-3]/[V-11]/[V-12] Die KOPFSTEINE tragen die Grundachsen; ueber einem Stein unter einem
    # Verzahnungsfeld ist die Zelle belegt (`occ`) — er ist kein Kopfstein.
    kopf = _kopfsteine(courses, occ, L)
    # [V-11] i2-Stapel (beide Kammern) bzw. i3-Stapel (eine Achse mittig).
    stapel = _stapel_breite(stein_iv, N)

    # [G-22] Oben offene Durchbrueche (Felix Bauroth 02.12.2026) — Gegenstueck zur Betriebskopie:
    # oben offen = in den Rasterspalten des Durchbruchs ist ab Lage l1 keine Zelle belegt (`occ`).
    # Nur dafuer gelten [G-22]/[V-13]/[A-34]; ohne Durchbruch ist alles unten bit-gleich.
    def _db_dict(op):
        return {"g0": op.g0, "g1": op.g1, "l0": op.l0, "l1": op.l1}

    def _oben_offen(op):
        return not any(occ[r][k] for k in range(op.g0, op.g1) for r in range(op.l1, L))

    _db_key = lambda op: (op.g0, op.g1, op.l0, op.l1)
    _db_offen = sorted([op for op in openings if op.art == "durchbruch" and _oben_offen(op)], key=_db_key)
    _db_zu = sorted([op for op in openings if op.art == "durchbruch" and not _oben_offen(op)], key=_db_key)
    # [G-22] Steg zwischen zwei BENACHBARTEN oben offenen Durchbruechen (s. Betriebskopie).
    steg_befunde, v13_stege = [], []
    for i in range(len(_db_offen) - 1):
        A, B = _db_offen[i], _db_offen[i + 1]
        s0, e0 = A.g1, B.g0
        w = e0 - s0
        if w not in (2, 3, 5):
            continue
        pos = {"g0": s0, "g1": e0, "breite_grid": w, "links": _db_dict(A), "rechts": _db_dict(B)}
        if A.l0 != B.l0:
            steg_befunde.append({"grund": "versetzt", **pos}); continue
        if not all(any(a == s0 and b == e0 for (a, b) in cuts_voll[li]) for li in range(A.l0, L)):
            continue
        if w == 2:
            steg_befunde.append({"grund": "zwei_felder", **pos, "unbaubar": True}); continue
        if w == 5:
            steg_befunde.append({"grund": "fuenf_felder", **pos}); continue
        ein_i3 = True
        for li in range(A.l0, L):
            st = [x for x in courses[li]["stones"] if x["x0"] < e0 * GRID and x["x1"] > s0 * GRID]
            if not (len(st) == 1 and st[0]["type"] == "i3" and st[0]["x0"] == s0 * GRID
                    and st[0]["x1"] == e0 * GRID):
                ein_i3 = False; break
        if ein_i3:
            v13_stege.append({"s": s0, "A": A, "B": B, "pos": pos})
        else:
            steg_befunde.append({"grund": "drei_felder_regulaer", "ursache": "kein_i3", **pos})

    # [G-5] Fugenversatz benachbarter Lagen — geprueft auf dem REALEN Verband, also NACH der
    # Verzahnungsaussparung. Ohne Verzahnungsbereiche bitgleich zur Pruefung am Vollverband.
    versatz_ok, viol = True, []
    for li in range(L - 1):
        bad = set(courses[li]["joints_grid"]) & set(courses[li + 1]["joints_grid"])
        if bad:
            versatz_ok = False
            viol.append({"zwischen_lagen": [li, li + 1], "fugen_grid": sorted(bad)})

    # ---- Kimmsteine: Katalogstein oder Sonderzuschnitt ([G-16]/[G-17]/[G-18]) ----
    # Erst HIER, nach BEIDEN Tiling-Durchgaengen: der Verzahnungsdurchgang oben ersetzt die
    # Steinliste einer Lage vollstaendig. Gekennzeichnet wird NUR die Ausgleichslage und dort
    # NUR der Sonderfall — jede reine 200-mm-Wand bleibt unveraendert.
    _AGH = norm_ausgleich_hoehen(ausgleich_hoehen_mm)
    ausgleich_sonder = []
    for c in courses:
        if c.get("ausgleich") is not True:
            continue
        anz = {"i2": 0, "i3": 0}
        for st in c["stones"]:
            hoehen = _AGH.get(st["type"], [])
            # EXAKT, ohne Toleranz: die Kataloghoehe muss die Lagenhoehe treffen ([G-16]).
            if any(abs(h - c["hoehe_mm"]) < 1e-9 for h in hoehen):
                continue
            st["sonder"] = True
            anz[st["type"]] += 1
        for typ in ("i3", "i2"):
            if not anz[typ]:
                continue
            ausgleich_sonder.append({"lage": c["lage"], "typ": typ,
                                     "hoehe_mm": c["hoehe_mm"], "anzahl": anz[typ],
                                     "text": ausgleich_pruefhinweis(typ, c["hoehe_mm"])})

    # ---- Spannachsen ---------------------------------------------------------------
    # Hierarchie (Fassung 29.10.2026): [V-1] Kammerraster > [V-9] manuelle Achsen > [V-3]/[V-11]
    # Grundachsen aus den KOPFSTEINEN (oberste Lage) > [V-2] Steinabdeckung (MUSS, additiv) >
    # [V-7]/[V-8] Zusatzachsen an Stufen-/Oeffnungskanten > [V-4] Maximalabstand als OBERGRENZE >
    # [V-12] Symmetrie der i3-Kopfsteine (MUSS, schliesst ab).
    #
    # [V-3] ist eine GRUNDACHSE: die Mitte jedes i3-Kopfsteins wird gesetzt, auch wenn der Stein
    # ohnehin schon gehalten waere. Bezugslage ist seit 29.10.2026 (Miro R01, SA 2) die OBERSTE
    # statt der untersten Lage. [V-11] ergaenzt die Randlage und spannt den i2-Stapel in beiden
    # Kammern. [V-5] (Startachse) ist ABGELOEST.
    #
    # [V-4] ist bewusst nicht die Verteilungsregel: die Steinabdeckung [V-2] impliziert den Abstand
    # NICHT (sonst entstehen Luecken bis 5 Raster = 625 mm, obwohl jeder Stein gehalten ist), und
    # umgekehrt beweist ein eingehaltenes Maximalraster die Abdeckung nicht.
    #
    # [V-12] (SA 2/KKI 2) haelt jeden i3-Kopfstein SYMMETRISCH: nur mittig (Feld 2) oder Feld 1
    # UND Feld 3. Die Mitte wird nur entfernt, wenn sie keine Zusatzachse [V-7]/[V-8] ist und [V-4]
    # mindestens 2 Raster erlaubt — ohne Verletzung von [V-2] oder [V-4] (s. Betriebskopie).
    # [G-11] Steinabdeckung am REALEN Verband (stein_iv, nach dem Aussparen).
    # Deterministische Reihenfolge fuer den Stabbing-Greedy: nach rechtem, dann linkem Rand.
    stein_iv.sort(key=lambda p: (p[1], p[0]))

    def _gehalten(S, a, b):
        """Wird das Rasterintervall [a,b) von mindestens einer Achse aus S durchgangen?"""
        return any(k in S for k in range(a, b))

    achsen_neben = []   # [V-15]
    if _PS["columns_grid"]:
        # [V-9] Sonderkonstruktion: exakt die manuell gesetzten Achsen verwenden. Sie werden NICHT
        # ergaenzt (auch nicht um [V-2]/[V-4]/[V-12]) — der Anwender uebernimmt die Verteilung ganz.
        # Verletzungen der Muss-Regel [V-2] werden unten sichtbar gemeldet.
        col_ks = sorted(k for k in _PS["columns_grid"] if 0 <= k < N)
        # [V-15] Nachbarpaare manueller Achsen benennen (nicht veraendern), ausser im i2-Stapel.
        if stapel != 2:
            for i in range(1, len(col_ks)):
                p, q = col_ks[i - 1], col_ks[i]
                if q - p == 1:
                    achsen_neben.append({"k": [p, q], "x_mm": [CHAMBER_OFFSET + p * GRID, CHAMBER_OFFSET + q * GRID],
                                         "grund": "manuell"})
    else:
        # [V-3]/[V-11] Grundachsen: allein aus den Kopfsteinen (realer Verband, [G-11]).
        # [V-5] ist abgeloest: `_PS["start_axis_grid"]` wird hier NICHT gelesen (Altbestand).
        # [V-14] Verzahnungsachsen: die Kammer jedes einfeldrigen Verzahnungsbereichs.
        verz_achsen = {il["g0"] for il in _IL_interlocks if il["g1"] - il["g0"] == 1}
        # [V-12]/[V-16] Symmetrisch zu spannende i3: i3-Kopfsteine (K1: auch ganz unter einem oben
        # offenen Durchbruch) und i3 direkt an der Kante eines oben offenen Durchbruchs (K2).
        sym_map = {}
        for a, b in kopf:
            if b - a == 3:
                sym_map[a] = None
        neben_db = {}
        for op in _db_offen:
            for li in range(op.l0, L):
                for st in courses[li]["stones"]:
                    if st["type"] != "i3":
                        continue
                    a, b = st["x0"] // GRID, st["x1"] // GRID
                    if b == op.g0 and a not in neben_db:
                        neben_db[a] = (op, "links")
                    elif a == op.g1 and a not in neben_db:
                        neben_db[a] = (op, "rechts")
        for a in neben_db:
            sym_map[a] = None
        sym_i3 = sorted(sym_map)
        sym_zelle = [-1] * N
        for a in sym_i3:
            for k in range(a, min(a + 3, N)):
                if sym_zelle[k] < 0:
                    sym_zelle[k] = a
        sym_mitte = {a + 1 for a in sym_i3}

        def _gueltig_ohne_sym(S):
            for a, b in stein_iv:
                if not _gehalten(S, a, b):
                    return False
            ks = sorted(S)
            return not any(ks[i] - ks[i - 1] > _maxspan for i in range(1, len(ks)))

        _DA_MAX = DECKENANSCHLUSS_MAX_MM // GRID

        def _feld13_erlaubt(a, S):
            nb = neben_db.get(a)
            if nb is None:
                return True
            op, seite = nb
            if (seite == "links" and a == 0) or (seite == "rechts" and a + 2 == N - 1):
                return False
            g = op.g1 if seite == "links" else op.g0 - 3
            gegen = neben_db.get(g)
            d_gegen = 5 if (gegen is not None and gegen[0] is op and g in S and (g + 2) in S) else 3
            return 2 * (op.g1 - op.g0) + 5 + d_gegen <= 2 * _DA_MAX

        def _feld13_rang(a, S):
            if a in neben_db:
                return 2 if _feld13_erlaubt(a, S) else 3
            return 0 if any(op.g0 <= a and a + 3 <= op.g1 for op in _db_offen) else 1

        def _i2_feld_zwei(S0, neu):
            # [V-17] i2 am oben offenen Durchbruch: Feld 2 nur, wenn sonst die 1125 mm zwischen den
            # Deckenanschluessen ueber den Durchbruch reissen (Gegenstueck zu `i2FeldZwei`).
            kante_db = set()
            for op in _db_offen:
                if op.g0 >= 1: kante_db.add(op.g0 - 1)
                if op.g1 < N: kante_db.add(op.g1)

            def da_ok(k):
                return (1 <= k <= N - 2 and not any(op.g0 <= k < op.g1 for op in _db_offen)
                        and k not in kante_db)

            def luecke(S, op):
                E = sorted(k for k in S if da_ok(k))
                ps = [k for k in E if k < op.g0]
                qs = [k for k in E if k >= op.g1]
                return bool(ps) and bool(qs) and qs[0] - ps[-1] > _DA_MAX

            def luecken(S):
                return sum(1 for op in _db_offen if luecke(S, op))

            def paare(S):
                ks = sorted(S)
                return sum(1 for i in range(1, len(ks)) if ks[i] - ks[i - 1] == 1)

            def i2_an(op, x0):
                return any(st["type"] == "i2" and st["x0"] // GRID == x0
                           for li in range(op.l0, L) for st in courses[li]["stones"])

            S = S0
            for op in sorted(_db_offen, key=lambda o: o.g0):
                if not luecke(S, op):
                    continue
                L2, R2 = op.g0 - 2, op.g1 + 1
                links = L2 >= 1 and i2_an(op, L2) and L2 not in S and da_ok(L2)
                rechts = R2 <= N - 2 and i2_an(op, op.g1) and R2 not in S and da_ok(R2)
                optionen = []
                if links: optionen.append([L2])
                if rechts: optionen.append([R2])
                if links and rechts: optionen.append([L2, R2])
                p0, l0 = paare(S), luecken(S)
                best, best_d = None, None
                for o in optionen:
                    ziele = set(o)
                    R = neu(S, ziele)
                    if (not all(k in R for k in o) or paare(R) > p0 or luecke(R, op)
                            or luecken(R) >= l0):
                        continue
                    d = len(R - S) + len(S - R)
                    if best_d is None or d < best_d:
                        best, best_d = R, d
                if best is not None:
                    S = best
            return S

        def _auto_achsen():
            colset = _grundachsen(kopf, N, stapel)
            for a in neben_db:          # [V-16] i3 neben dem Durchbruch mittig
                colset.add(a + 1)
            schutz: set[int] = set()
            # [V-8] Oeffnungskanten — nicht am oben offenen Durchbruch ([V-16]). [V-7] entfallen.
            for op in openings:
                if any(op is x for x in _db_offen):
                    continue
                if op.g0 - 1 >= 0: schutz.add(op.g0 - 1)
                if op.g1 <= N - 1: schutz.add(op.g1)
            schutz |= verz_achsen       # [V-14]
            colset |= schutz
            # [V-2] Stabbing (s. Betriebskopie): rechteste Zelle ausserhalb symmetrischer i3,
            # bevorzugt nicht neben einer gesetzten Achse ([V-15]); sonst Feld 1+3 nach Rang.
            for a, b in stein_iv:
                if _gehalten(colset, a, b):
                    continue
                frei, frei_neben = -1, -1
                for k in range(b - 1, a - 1, -1):
                    if sym_zelle[k] < 0:
                        if (k - 1) not in colset and (k + 1) not in colset:
                            frei = k
                            break
                        if frei_neben < 0:
                            frei_neben = k
                if frei < 0:
                    frei = frei_neben
                if frei >= 0:
                    colset.add(frei)
                    continue
                ziel, ziel_r, ziel_d = -1, None, None
                for k in range(a, b):
                    for s0 in sym_i3:
                        if k < s0 or k >= s0 + 3:
                            continue
                        r, d = _feld13_rang(s0, colset), min(s0, N - (s0 + 3))
                        if ziel_r is None or r < ziel_r or (r == ziel_r and (d < ziel_d or (d == ziel_d and s0 < ziel))):
                            ziel_r, ziel_d, ziel = r, d, s0
                colset.add(ziel); colset.add(ziel + 2)
            # [V-4] Obergrenze (rein additiv).
            roh = sorted(k for k in colset if 0 <= k < N)
            fin = set(roh)
            for i in range(len(roh) - 1):
                if roh[i + 1] - roh[i] > _maxspan:
                    for c in _balanced_fill(roh[i], roh[i + 1], _maxspan):
                        fin.add(c)
            # [V-12]/[V-16] Symmetrie; i3 neben dem Durchbruch ohne erlaubtes Feld 1+3 mittig.
            for a in sym_i3:
                if a not in fin and (a + 2) not in fin:
                    continue
                if a in neben_db and not _feld13_erlaubt(a, fin | {a, a + 2}):
                    mittig = set(fin)
                    if a not in schutz: mittig.discard(a)
                    if (a + 2) not in schutz: mittig.discard(a + 2)
                    mittig.add(a + 1)
                    if a not in mittig and (a + 2) not in mittig and _gueltig_ohne_sym(mittig):
                        fin = mittig
                        continue
                fin.add(a); fin.add(a + 2)
                if (a + 1) in fin and (a + 1) not in schutz and _maxspan >= 2:
                    fin.discard(a + 1)
            return fin, schutz

        fin, _schutz = _auto_achsen()
        # [V-15] Keine Nachbarachsen (K3, alle Waende; s. Betriebskopie).
        if stapel != 2 and _maxspan >= 2:
            fest = lambda k: k in verz_achsen or k in _schutz
            nur_mittig = set()
            for a, (op, seite) in sorted(neben_db.items(), key=lambda t: t[0]):
                if a in fin or (a + 2) in fin:
                    continue
                w = op.g1 - op.g0
                if (seite == "links" and a == 0) or (seite == "rechts" and a + 2 == N - 1):
                    nur_mittig.add(a)
                    continue
                if w <= 4:
                    continue
                if w >= 6:
                    nur_mittig.add(a)
                    continue
                g = op.g1 if seite == "links" else op.g0 - 3
                gegen = neben_db.get(g)
                gegen13 = gegen is not None and gegen[0] is op and (g in fin or (g + 2) in fin)
                if gegen13 or seite == "rechts":
                    nur_mittig.add(a)
            fin = _achsen_ohne_nachbarn(fin, N, _maxspan, stein_iv, sym_i3, nur_mittig, fest, sym_mitte)
            # [V-17] i2 am oben offenen Durchbruch in Feld 2, nur wenn sonst die 1125 mm reissen.
            fin = _i2_feld_zwei(fin, lambda S, ziele: _achsen_ohne_nachbarn(
                S, N, _maxspan, stein_iv, sym_i3, nur_mittig,
                lambda k: fest(k) or k in ziele, sym_mitte))
            ks = sorted(fin)
            for i in range(1, len(ks)):
                p, q = ks[i - 1], ks[i]
                if q - p != 1:
                    continue
                drei = next((a for a in sym_i3 if a in fin and (a + 1) in fin and (a + 2) in fin
                             and p >= a and q <= a + 2), None)
                grund = ("i3_drei_felder" if drei is not None
                         else "verzahnung" if (p in verz_achsen or q in verz_achsen) else "nicht_aufloesbar")
                achsen_neben.append({"k": [p, q], "x_mm": [CHAMBER_OFFSET + p * GRID, CHAMBER_OFFSET + q * GRID],
                                     "grund": grund})
        # [V-13] 3-Felder-Steg: Mittelachse; sonst regulaer + Befund.
        for x in v13_stege:
            if x["s"] in fin or (x["s"] + 2) in fin or (x["s"] + 1) not in fin:
                steg_befunde.append({"grund": "drei_felder_regulaer", "ursache": "weitere_achse", **x["pos"]})
        col_ks = sorted(k for k in fin if 0 <= k < N)
    # [V-2] Nachweis der Steinabdeckung. Im Auto-Pfad ist die Liste konstruktionsbedingt leer und
    # dient als Selbstkontrolle; bei manuellen Achsen ([V-9]) ist sie der geforderte Abgleich gegen
    # die Muss-Regel. Sichtbar gemeldet, aber KEIN Baubarkeitsausschluss: die Sonderkonstruktion
    # ist eine bewusste Anwenderentscheidung und wird nie still korrigiert.
    _achs_set = set(col_ks)
    ungehaltene_steine = [
        {"lage": c["lage"], "start_grid": st["x0"] // GRID,
         "breite_grid": (st["x1"] - st["x0"]) // GRID, "typ": st["type"]}
        for c in courses for st in c["stones"]
        if not _gehalten(_achs_set, st["x0"] // GRID, st["x1"] // GRID)
    ]
    columns = []
    anch_senkkopf = 0; anch_spannmutter = 0; anch_spannplatten = 0
    for k in col_ks:
        local_top = _oberkante_bis_lage(_top_lage[k])
        segs = []
        r = 0
        while r < L:
            if not occ[r][k]:
                r += 1; continue
            r2 = r
            while r2 + 1 < L and occ[r2 + 1][k]:
                r2 += 1
            # #136 Segmentfuss und -kopf sind die kanonischen Kanten der beteiligten Lagen.
            z0, z1 = _KANTEN[r]["unterkante_mm"], _KANTEN[r2]["oberkante_mm"]
            h = z1 - z0
            # Anschluss-Ausbildung je Segmentende (Fuss=Bodenblech, oben=Kopfblech/Spannplatte, sonst Spannplatte)
            bottom_base = z0 == 0
            top_reach = z1 == local_top
            # [Z-2]/[Z-3]/[Z-6] kanonische Stueckliste des Segments (echte Standardlaengen +
            # hoechstens ein Sonderzuschnitt, an der Oberkante darueber das Reststueck) —
            # keine zweite Rechnung aus einer Pauschallaenge.
            # [A-14]/[A-15]/[Z-7] Wirksame Zwischenspannpunkte dieses Segments; ihre Hoehen
            # sind fuer Kopplungen gesperrt. Uebergeben RELATIV zum Segmentfuss, weil die
            # Kombination die Strecke rechnet und ihre absolute Lage nicht kennt.
            anker_unten = "bodenblech" if bottom_base else "spannplatte"
            anker_oben = ("kopfblech" if _top == "blech" else "spannplatte") if top_reach else "spannplatte"
            # #92 Einbaulagen: Fussoffset nur am Bodenblech (ein Segment ueber einer
            # Oeffnung sitzt auf einer Spannplatte), Kopfzuschlag nur unter einer wirklich
            # gewaehlten Spannplatte — bei Kopfblech gibt es keine Platte, und ein Kopfblechmass
            # wird dafuer nicht ersatzweise genommen.
            _fuss_offset = _PS.get("rod_fuss_offset_mm", 0) if bottom_base else 0
            _kopf_zuschlag = _PS.get("rod_kopf_zuschlag_mm", 0) if anker_oben == "spannplatte" else 0
            # Die Spannmutterhoehe haengt am SELBEN Gate wie die Plattendicke (nur ueber einer
            # Spannplatte); unter einem Kopfblech bleibt der Bedarf bit-genau der bisherige.
            _mutter_zuschlag = _PS.get("spannmutter_h_mm", 0) if anker_oben == "spannplatte" else 0
            # Endet das Segment unter einem DURCHBRUCH? Die Zelle direkt ueber dem Segment ist
            # dann frei, weil genau diese Oeffnung sie ausspart (Tuer/Fenster zaehlen nicht).
            _unter_db = (not top_reach) and any(
                op.art == "durchbruch" and op.g0 <= k < op.g1 and op.l0 <= r2 + 1 < op.l1
                for op in openings)
            _zp_seg = zwischenpunkte_segment(z0, z1, _ZP, _KANTEN, _ZP_VORGABE)
            # Die Sperren sind relativ zur bestueckten Strecke — also zum STANGENFUSS, nicht zum
            # Segmentfuss. Ohne den Offset wanderte jede [Z-7]-Sperre um genau diesen Betrag.
            _sperren_seg = [z - z0 - _fuss_offset for z in _zp_seg]
            _kombi = kombiniere_segment(h, _PS["rod_lengths_mm"], top_reach or _unter_db,
                                        _PS["rod_rest_mm"], _PS["rod_overhang_mm"],
                                        _sperren_seg,
                                        MIN_FERTIGMASS_MM, _fuss_offset, _kopf_zuschlag,
                                        _mutter_zuschlag)
            # Unter einem Durchbruch kann das Segment fuer Spannstueck + Mindestmass zu kurz
            # sein (`reststueck_zu_lang`/`mindestmass`). Dann gilt das BISHERIGE Verhalten
            # (Zerlegung ohne Spannstueck, [Z-2]) — sichtbar benannt als Rueckfall mit eigenem
            # Grund, nie ein leeres Segment. Jeder andere Konflikt bleibt, was er ist.
            if (_unter_db and _PS["rod_rest_mm"] > 0
                    and _kombi["konflikt"] in ("reststueck_zu_lang", "mindestmass")):
                _alt = kombiniere_segment(h, _PS["rod_lengths_mm"], False,
                                          _PS["rod_rest_mm"], _PS["rod_overhang_mm"],
                                          _sperren_seg,
                                          MIN_FERTIGMASS_MM, _fuss_offset, _kopf_zuschlag,
                                          _mutter_zuschlag)
                _kombi = {**_alt, "schema": "rueckfall",
                          "schema_grund": "spannstueck_passt_nicht"}
            _stuecke = _kombi["stuecke"]
            stueck = len(_stuecke)
            _quelle_summe = sum(s["quelle_mm"] for s in _stuecke)
            seg_senkkopf = 0; seg_spannmutter = 0; seg_spannplatten = 0
            if bottom_base:
                seg_senkkopf += 1
            else:
                seg_spannmutter += 1; seg_spannplatten += 1
            if anker_oben == "kopfblech":
                seg_spannmutter += 1
            else:
                seg_spannmutter += 1; seg_spannplatten += 1
            anch_senkkopf += seg_senkkopf; anch_spannmutter += seg_spannmutter; anch_spannplatten += seg_spannplatten
            segs.append({"z0_mm": z0, "z1_mm": z1, "lage0": r, "lage1": r2 + 1, "gewindestangen": stueck,
                         "stuecke": _stuecke, "zuschnitt_konflikt": _kombi["konflikt"],
                         # `bedarf_mm` = tatsaechlich eingebaute Stanglaenge (mit Spannstueck
                         # h + Platte + Mutter + Ueberstand, sonst h). Der Verschnitt misst sich
                         # daran, damit der Ueberstand nicht als Verschnitt erscheint — auch
                         # nicht der Mehrueberstand einer ungeschnittenen Standardlaenge ([Z-9]).
                         # `ueberstand_mm` misst das REALE Material UEBER der Steinoberkante
                         # (Spannplattendicke + Spannmutterhoehe + Ueberstand samt
                         # Mehrueberstand) — der Fussoffset kuerzt unten und gehoert nicht hinein.
                         "bedarf_mm": _kombi["bedarf_mm"],
                         "ueberstand_mm": _kombi["bedarf_mm"] - h + _fuss_offset,
                         "letzte_stange_mm": (_stuecke[stueck - 1]["len_mm"] if stueck else h),
                         # Ein Zuschnittkonflikt kann `stuecke` LEER lassen ([Z-6]:
                         # `reststueck_zu_lang`, `kein_ausgangsprodukt`). Dann gibt es keine
                         # Stange, also auch keine Kopplung und keinen Verschnitt — die
                         # Zaehlung darf nicht ins Negative laufen.
                         "verschnitt_mm": (_quelle_summe - _kombi["bedarf_mm"] if stueck else 0),
                         "verbindungsmuttern": max(0, stueck - 1), "anker_unten": anker_unten, "anker_oben": anker_oben,
                         "senkkopfschrauben": seg_senkkopf, "spannplatten": seg_spannplatten, "spannmuttern": seg_spannmutter,
                         # [Z-9] Feste Stangenfolge oder Rueckfall auf [Z-2] — nur an Segmenten,
                         # fuer die die Regel zustaendig ist (Oberkante oder Durchbruch, jeweils
                         # mit gewaehltem Reststueck).
                         **({"stangenschema": _kombi["schema"]} if _kombi.get("schema") else {}),
                         **({"stangenschema_grund": _kombi["schema_grund"]}
                            if _kombi.get("schema_grund") else {})})
            # `z0_mm` bleibt STEINGEOMETRIE (daran haengen Lagen, Belegung und die
            # Zwischenpunkte). Der reale Stangenbeginn liegt um `_fuss_offset` hoeher, bekommt
            # hier aber BEWUSST KEIN eigenes Feld: kein Leser im Umfang dieses Pakets wertet
            # eines aus, und ein Datum ohne Leser waere ein zweites, ungeprueftes
            # Geometriemodell neben `bedarf_mm`/`stuecke`.
            #
            # BEKANNTE LUECKE (#97, bewusst offen): die ZEICHNENDEN Leser stapeln ihre Stuecke
            # weiterhin ab `z0_mm` (`stangenStuecke` in sembla-montage.js). Die gezeichnete
            # Stange beginnt daher weiter an der Steinunterkante, waehrend der gerechnete Bedarf
            # schon verkuerzt ist. Das ist Darstellung und wird in #97 nachgezogen — hier wird
            # dafuer nichts ersatzweise angepasst.
            r = r2 + 1
        if not segs:
            continue
        durch = len(segs) == 1 and segs[0]["z0_mm"] == 0 and segs[0]["z1_mm"] == local_top
        columns.append({"k": k, "x_mm": CHAMBER_OFFSET + GRID * k, "durchgehend": durch, "segments": segs,
                        "gewindestangen": sum(g["gewindestangen"] for g in segs),
                        "verbindungsmuttern": sum(g["verbindungsmuttern"] for g in segs),
                        "senkkopfschrauben": sum(g["senkkopfschrauben"] for g in segs),
                        "spannplatten": sum(g["spannplatten"] for g in segs),
                        "spannmuttern": sum(g["spannmuttern"] for g in segs)})

    span_ok = True
    for r in range(L):
        c = 0
        while c < N:
            if not occ[r][c]:
                c += 1; continue
            c2 = c
            while c2 + 1 < N and occ[r][c2 + 1]:
                c2 += 1
            present = [col["k"] for col in columns if c <= col["k"] <= c2 and any(g["lage0"] <= r < g["lage1"] for g in col["segments"])]
            for x, y in zip(present, present[1:]):
                if y - x > _maxspan:
                    span_ok = False
            c = c2 + 1

    # Stossfugen (vertikale Fugen zwischen Steinen) -> Dichtstreifen (je 200 mm hoch = 1 Steinreihe)
    stossfugen = sum(len(c["joints_grid"]) for c in courses)

    # Stahlbleche: das Bodenblech liegt ueber die volle Wandlaenge, besteht dort aber aus REALEN
    # Teilen ([A-10]/[A-11]/[A-12]) statt aus einer Modulzaehlung; Kopfblech unveraendert.
    occ_cols = sum(1 for t in _top_lage if t > 0)
    top_edge_len = occ_cols * GRID
    # [A-28]/[A-30] Die manuell gewaehlten Aussparungsfelder werden GENAU HIER normalisiert und
    # validiert; abgewiesene Eintraege werden benannt und nicht angewandt.
    _AS, _AS_bereiche, _AS_fehler = norm_bodenblech_aussparungen(
        _PS.get("base_plate_aussparungen_grid"), N)
    if _AS is not None:
        _PS["base_plate_aussparungen_grid"] = _AS
    # [A-32] Abgeleitete Kuerzung unter Verzahnungsbereichen am Wandende — frisch gerechnet,
    # NIE gespeichert. Vereinigt mit den manuellen Feldern und ueber denselben Weg normalisiert.
    _lage1_fugen = courses[0]["joints_grid"] if courses else []
    _VK = verzahnungs_kuerzungen(_IL_interlocks, N, _lage1_fugen)
    _auspar_bereiche = (norm_bodenblech_aussparungen(list(_AS or []) + _VK["felder"], N)[1]
                        if _VK["felder"] else _AS_bereiche)
    # [A-11] Auch die Kanten eines Verzahnungsfelds mit ausgesparter unterster Lage
    # (start_parity 0) sind Steinstoesse: dort steht der Partnerstein auf diesem Blech.
    _blech_stoesse = sorted(set(_lage1_fugen) | {g for il in _IL_interlocks
                                                 if il["start_parity"] == 0
                                                 for g in (il["g0"], il["g1"]) if 0 < g < N})
    boden_zerlegung = zerlege_bodenblech(length_mm, _PS["blech_lengths_mm"],
                                         _blech_stoesse, _auspar_bereiche)
    boden_teile = boden_zerlegung["teile"]
    boden_module = len(boden_teile)          # Anzahl REALER Bodenblechteile
    kopf_module = math.ceil(top_edge_len / _PS["blech_mm"]) if _top == "blech" else 0
    # [A-29] Die ausgesparte Laenge erzeugt kein Teil und keine Menge: das Bodenblech ist genau
    # so lang wie die Summe seiner belegten Bereiche.
    _ausgespart_mm = sum(lu["laenge_mm"] for lu in boden_zerlegung["luecken"])
    boden_laenge = length_mm - _ausgespart_mm
    base_plate = {"rolle": "bodenblech", "laenge_mm": boden_laenge, "breite_mm": THICK,
                  "dicke_mm": _PS["blech_dicke_mm"], "modul_mm": _PS["blech_mm"],
                  "module": boden_module, "teile": boden_teile,
                  # [A-28] Die kanonischen Luecken — nur wenn es welche gibt.
                  **({"aussparungen": boden_zerlegung["luecken"]}
                     if boden_zerlegung["luecken"] else {}),
                  # [A-32] Die abgeleiteten Kuerzungen — nur wenn es welche gibt.
                  **({"verzahnung_kuerzungen": _VK["kuerzungen"]}
                     if _VK["kuerzungen"] else {})}
    # [A-32] Benannte Faelle zur manuellen Pruefung (Reihenfolge wie im JS-Core).
    _vz_hinweise = list(_VK["hinweise"])
    if _VK["kuerzungen"]:
        _k_feld = set(_VK["felder"])

        def _an_kuerzung(x):
            return any((lu["x0_mm"] == x or lu["x1_mm"] == x)
                       and any(k["g0"] < lu["g1"] and lu["g0"] < k["g1"] for k in _VK["kuerzungen"])
                       for lu in boden_zerlegung["luecken"])
        for b in boden_zerlegung["bereiche"]:
            if not _an_kuerzung(b["x0_mm"]) and not _an_kuerzung(b["x1_mm"]):
                continue
            for tl in boden_teile:
                if tl["art"] == "sonder" and b["x0_mm"] <= tl["x0_mm"] < b["x1_mm"]:
                    _vz_hinweise.append({"grund": "sonderzuschnitt", "x0_mm": b["x0_mm"],
                                         "x1_mm": b["x1_mm"], "laenge_mm": b["laenge_mm"],
                                         "fertigmass_mm": tl["bauteil_mm"]})
        if not boden_zerlegung["bereiche"]:
            _vz_hinweise.append({"grund": "kein_bodenblech"})
        for col in columns:
            if col["k"] in _k_feld:
                _vz_hinweise.append({"grund": "achse_auf_partnerblech", "k": col["k"],
                                     "x_mm": col["x_mm"]})
    # [A-10] Sonderzuschnitte des Bodenblechs als Pruefhinweis — bit-genau wie der JS-Core.
    _bb_sonder = [{"x0_mm": tl["x0_mm"], "x1_mm": tl["x0_mm"] + tl["raster_mm"],
                   "raster_mm": tl["raster_mm"], "bauteil_mm": tl["bauteil_mm"]}
                  for tl in boden_teile if tl["art"] == "sonder"]
    top_plate = ({"rolle": "kopfblech", "laenge_mm": top_edge_len, "breite_mm": THICK,
                  "dicke_mm": _PS["kopfblech_dicke_mm"], "modul_mm": _PS["blech_mm"],
                  "module": kopf_module}
                 if _top == "blech" else None)

    # [A-20]…[A-23] Ausgleichspunkte unter dem Bodenblech. Gelesen werden ausschliesslich
    # FERTIGE Werte — Wandlaenge, die inneren Stoesse der Bodenblechteile und die Spannachsen;
    # geschrieben wird in keine davon zurueck. Aus den Punkten wird hier NICHTS abgeleitet:
    # keine Menge, keine Stuecklistenposition, kein statischer Nachweis der Auflagerpunkte
    # (ausdruecklich Folgearbeit, siehe [A-18]).
    # [A-24] Ein ausdruecklich gesetzter Override SPERRT die Verteilung vollstaendig: es gelten
    # genau die gesetzten Punkte — nicht aufgefuellt ([A-22]) und ohne nachgeschobenen
    # Pflichtpunkt ([A-21]). Ohne Override laeuft unveraendert [A-20]…[A-23].
    _AG, _AG_fehler = norm_ausgleichspunkte(_PS.get("ausgleich_override_mm"), length_mm)
    if _AG is not None:
        _PS["ausgleich_override_mm"] = _AG
    # [A-21]/[A-29] Ein Blechstoss ist nur, wo zwei Bodenbleche WIRKLICH aneinanderstossen. Die
    # Kante einer Aussparung ist keiner — dort endet das Blech frei — und traegt darum keinen
    # Stosspunkt; als BEREICHSENDE ist sie nach [A-31] trotzdem ein Pflichtauflager.
    boden_stoesse = [a["x0_mm"] + a["raster_mm"]
                     for a, b in zip(boden_teile, boden_teile[1:])
                     if a["x0_mm"] + a["raster_mm"] == b["x0_mm"]]
    # [A-31] Verteilt wird JE REAL BELEGTEM Bereich — dieselben Bereiche, aus denen die
    # Bodenbleche zerlegt wurden ([A-29]). Ohne Aussparungen bit-genau der Altstand.
    ausgleichspunkte = ([{"x_mm": x, "art": "manuell"} for x in _AG] if _AG is not None
                        else verteile_ausgleichspunkte(length_mm, boden_stoesse,
                                                       [c["x_mm"] for c in columns],
                                                       AUSGLEICH_ACHSVERSATZ,
                                                       boden_zerlegung["bereiche"]))
    # [A-24] (Fassung 14.12.2026) Manuelle Punkte gelten wie gesetzt; Verstoesse gegen 350 mm
    # Hoechstabstand bzw. 25 mm Achsmass werden nur benannt.
    _ag_abstand = (ausgleich_abstand_befunde(_AG, [c["x_mm"] for c in columns], length_mm,
                                             boden_zerlegung["bereiche"])
                   if _AG is not None else [])

    # [A-26]/[A-27] Deckenanschlusspunkte auf den Spannachsen. Gelesen werden ausschliesslich
    # FERTIGE Werte — Wandlaenge und die eben gebildeten Spannachsen. Der Kern rechnet allein die
    # LAGE der Punkte; die Stuecklistenmenge ([P-24]) entsteht spaeter in der Ausgabeschicht.
    # [A-27] Ein ausdruecklich gesetzter Override SPERRT die Verteilung vollstaendig.
    _achsen_k = [c["k"] for c in columns]
    _DC, _DC_fehler = norm_deckenanschluss(_PS.get("deckenanschluss_grid"), _achsen_k, N)
    if _DC is not None:
        _PS["deckenanschluss_grid"] = _DC
    # [A-34] Achsen unter einem OBEN OFFENEN Durchbruch sind im Auto-Pfad kein Kandidat
    # (Wandabschluss, [P-24]); die 1125 mm gelten ueber den Durchbruch hinweg (s. Betriebskopie).
    def _unter_db(k):
        return next((op for op in _db_offen if op.g0 <= k < op.g1), None)

    def _db_zwischen(von, bis):
        return [_db_dict(op) for op in _db_offen if op.g0 > von and op.g1 - 1 < bis]

    # [A-34] (K4) Kein Deckenanschluss im Feld direkt an der Kante eines oben offenen Durchbruchs.
    def _neben_db_k(k):
        return next((op for op in _db_offen if k == op.g0 - 1 or k == op.g1), None)

    _achsen_dc = ([k for k in _achsen_k if _unter_db(k) is None and _neben_db_k(k) is None]
                  if _db_offen else _achsen_k)
    _dc_k = _DC if _DC is not None else verteile_deckenanschluss(_achsen_dc, N, _achsen_k)
    deckenanschlusspunkte = [{"k": k, "x_mm": CHAMBER_OFFSET + GRID * k,
                              "art": "manuell" if _DC is not None else "auto"} for k in _dc_k]
    # [A-26] Nur der Auto-Pfad wird gegen die 1125-mm-Vorgabe gehalten: ein Override sperrt
    # die Verteilung vollstaendig ([A-27]) und ist die ausdrueckliche Entscheidung des Planers.
    _dc_luecken = [] if _DC is not None else [
        ({**l, "durchbruch": _db_zwischen(l["von_k"], l["bis_k"])}
         if _db_zwischen(l["von_k"], l["bis_k"]) else l)
        for l in deckenanschluss_luecken(_dc_k)]
    # [A-34] Override ([A-27]): Punkt unter einem oben offenen Durchbruch und Abstand ueber
    # 1125 mm ueber einen solchen hinweg werden benannt — nichts verschoben.
    _dc_db = []
    if _DC is not None and _db_offen:
        for k in _DC:
            op, op_n = _unter_db(k), _neben_db_k(k)
            if op is not None:
                _dc_db.append({"grund": "unter_durchbruch", "k": k, "durchbruch": _db_dict(op)})
            elif op_n is not None:
                _dc_db.append({"grund": "neben_durchbruch", "k": k, "durchbruch": _db_dict(op_n)})
        for l in deckenanschluss_luecken([k for k in _DC if _unter_db(k) is None and _neben_db_k(k) is None]):
            ds = _db_zwischen(l["von_k"], l["bis_k"])
            if ds:
                _dc_db.append({"grund": "abstand", **l, "durchbruch": ds})
    # [A-26]/[A-27] Randfelder (DA 2/DA 3) fuer BEIDE Pfade; eine ausdruecklich leere
    # Override-Liste („kein Deckenanschluss") erzeugt keinen Randbefund.
    _dc_rand = [] if (_DC is not None and not _DC) else deckenanschluss_rand(_dc_k, N)
    # [A-26] Kurze Wand (unter 3 Feldern): Pruefhinweis in beiden Pfaden, leere Liste ohne.
    _dc_kurz = [] if (_DC is not None and not _DC) else deckenanschluss_kurzwand(_dc_k, N)
    # [A-26] Anschluesse auf benachbarten Spannachsen (Fassung 2026-12-09, statt 750 mm),
    # beide Pfade, nichts verschoben.
    _dc_abstand = deckenanschluss_abstand(_dc_k, N, _achsen_k)

    bom = {"i2": 0, "i3": 0}
    for c in courses:
        for s in c["stones"]:
            bom[s["type"]] += 1
    bom.update(gewindestangen=sum(c["gewindestangen"] for c in columns),
               verbindungsmuttern=sum(c["verbindungsmuttern"] for c in columns),
               senkkopfschrauben=anch_senkkopf, kopplungsmuttern_basis=anch_senkkopf,
               spannplatten=anch_spannplatten, spannmuttern=anch_spannmutter,
               stahlblech_module=boden_module + kopf_module,
               # [A-29] Nur die belegte Bodenblechlaenge geht in die Menge ein.
               stahlblech_mm=boden_laenge + (top_edge_len if _top == "blech" else 0),
               stahlblech_dicke_mm=_PS["blech_dicke_mm"],
               stossfugen=stossfugen,
               # #136 Die Hoehe eines Dichtstreifens ist die Hoehe SEINER Lage — gelesen,
               # nicht gerechnet.
               dichtstreifen_mm=sum(len(c["joints_grid"]) * c["hoehe_mm"] for c in courses),
               verschnitt_mm=sum(g["verschnitt_mm"] for c in columns for g in c["segments"]))

    # [Z-5]/[Z-6] Zuschnitt-Konflikte sichtbar machen (nie still); kein Baubarkeitsausschluss.
    # Neben den Zuschnittgruenden auch `kein_reststueck` (oberer Abschluss ohne gewaehltes
    # Reststueck) und `reststueck_zu_lang`.
    zuschnitt_konflikte = [
        {"k": c["k"], "z0_mm": g["z0_mm"], "z1_mm": g["z1_mm"],
         "grund": g["zuschnitt_konflikt"], "fertigmass_mm": g["letzte_stange_mm"]}
        for c in columns for g in c["segments"] if g["zuschnitt_konflikt"]
    ]

    # [Z-9] Rueckfall der festen Stangenfolge — sichtbar, kein Baubarkeitsausschluss.
    stangenschema_rueckfall = [
        {"k": c["k"], "z0_mm": g["z0_mm"], "z1_mm": g["z1_mm"], "grund": g["stangenschema_grund"]}
        for c in columns for g in c["segments"] if g.get("stangenschema") == "rueckfall"
    ]

    # [G-22] Ein 2-Felder-Steg zwischen zwei oben offenen Durchbruechen macht die Wand unbaubar.
    steg_befunde.sort(key=lambda b: b["g0"])
    buildable = not invalid_segments and not any(b.get("unbaubar") for b in steg_befunde)  # strukturell; Versatz separat in 'validation'
    # #136 Das Aktivierungs-Flag der Ausgleichslage reist am Wandelement mit — aber NUR, wenn es
    # ausdruecklich gesetzt ist. Eine Wand ohne Ausgleichslage bekommt kein Feld, das es vorher
    # nicht gab (dieselbe Bahn wie die Overrides im Vorspannblock).
    _ausgleich_feld = {"ausgleichslage_aktiv": True} if _AUSGLEICH else {}
    return {
        "name": name, "length_mm": length_mm, "height_mm": height_mm,
        "grid_mm": GRID, "course_mm": COURSE, "thickness_mm": THICK, "rod_mm": _rod,
        "N_grid": N, "lagen": L,
        **_ausgleich_feld,
        "openings": [op.as_dict() for op in openings],
        "steps": _STEPS,
        # [G-10] Verzahnungsbereiche (optional, nur die validen)
        "interlocks": _IL_interlocks,
        "sides": _norm_sides(sides),
        "prestress": _PS,
        "base_plate": base_plate, "top_plate": top_plate,
        # [A-20]…[A-23] Frisch gerechnet bei JEDER Rechnung, nie eine gespeicherte Quelle.
        "ausgleichspunkte": ausgleichspunkte,
        # [A-26] Ebenfalls frisch gerechnet bei JEDER Rechnung, nie eine gespeicherte Quelle.
        "deckenanschlusspunkte": deckenanschlusspunkte,
        "tension_columns": columns, "bom": bom,
        "validation": {"buildable": buildable, "versatz_ok": versatz_ok,
                       "versatz_violations": viol, "tension_span_ok": span_ok,
                       "rigid_lagen": rigid_lagen, "invalid_segments": invalid_segments,
                       "zuschnitt_konflikte": zuschnitt_konflikte,
                       # [A-11] Blechstoesse auf einem Steinstoss der untersten Lage, ein leerer
                       # Vorratssatz sowie ein nach [A-29] unbaubarer Kurzbereich — sichtbar,
                       # KEIN Baubarkeitsausschluss.
                       "blech_konflikte": boden_zerlegung["konflikte"],
                       # [A-30] Abgewiesene manuelle Aussparungsfelder — benannt, verworfen,
                       # nie verschoben. Der Schluessel entsteht NUR im Fehlerfall.
                       **({"aussparung_fehler": _AS_fehler} if _AS_fehler else {}),
                       # [A-32] Bodenblech im Verband: Faelle zur manuellen Pruefung —
                       # benannt, KEIN Baubarkeitsausschluss; Schluessel nur im Befundfall.
                       **({"verzahnung_bodenblech": _vz_hinweise} if _vz_hinweise else {}),
                       # [A-10] (08.12.2026) Jeder Bodenblech-Sonderzuschnitt ist ein
                       # Pruefhinweis; Schluessel nur im Befundfall.
                       **({"bodenblech_sonderzuschnitte": _bb_sonder} if _bb_sonder else {}),
                       # [V-2] Steine ohne Spannachse. Auto-Pfad: immer leer. Manuell: echter Befund.
                       "ungehaltene_steine": ungehaltene_steine,
                       **({"achsen_nebeneinander": achsen_neben} if achsen_neben else {}),
                       # [G-12] Ungueltige/fehlerhafte Verzahnungsbereiche (sichtbare Warnung, kein Baubarkeitsausschluss)
                       "interlock_fehler": _IL_fehler,
                       # [A-17] Abgewiesene manuelle Zwischenspannpunkte — benannt, nicht
                       # angewandt, nie gerundet. Der Schluessel entsteht NUR im Fehlerfall.
                       **({"zwischenpunkt_fehler": _ZP_fehler} if _ZP_fehler else {}),
                       # [Z-9] Rueckfall der festen Stangenfolge — Schluessel nur im Befundfall.
                       **({"stangenschema_rueckfall": stangenschema_rueckfall}
                          if stangenschema_rueckfall else {}),
                       # [A-24] Abgewiesene manuelle Ausgleichspunkte — benannt, nie gerundet;
                       # der Schluessel entsteht auch hier nur im Fehlerfall.
                       **({"ausgleich_fehler": _AG_fehler} if _AG_fehler else {}),
                       **({"ausgleich_abstand": _ag_abstand} if _ag_abstand else {}),
                       # [A-27] Abgewiesene manuelle Deckenanschlusspunkte — benannt, nie auf
                       # eine Nachbarachse geschoben; der Schluessel entsteht nur im Fehlerfall.
                       **({"deckenanschluss_fehler": _DC_fehler} if _DC_fehler else {}),
                       # [A-26] Unerfuellbare 1125-mm-Vorgabe im Auto-Pfad — die Spannachsen
                       # selbst liegen dort weiter auseinander. Nur im Fehlerfall.
                       **({"deckenanschluss_luecken": _dc_luecken} if _dc_luecken else {}),
                       # [A-26]/[A-27] Randfeld-Befunde — beide Pfade, nur im Befundfall.
                       **({"deckenanschluss_rand": _dc_rand} if _dc_rand else {}),
                       # [A-26] Pruefhinweis der kurzen Wand — nur im Befundfall.
                       **({"deckenanschluss_kurzwand": _dc_kurz} if _dc_kurz else {}),
                       **({"deckenanschluss_abstand": _dc_abstand} if _dc_abstand else {}),
                       # [A-34]/[G-22] Durchbruch-Befunde — nur im Befundfall.
                       **({"deckenanschluss_durchbruch": _dc_db} if _dc_db else {}),
                       **({"durchbruch_stege": steg_befunde} if steg_befunde else {}),
                       **({"durchbruch_nicht_oben_offen": [_db_dict(op) for op in _db_zu]}
                          if _db_zu else {}),
                       # [G-10] Nicht baubare Restbreiten durch Verzahnungsaussparung (z.B. 1 oder 4 Raster)
                       "interlock_invalid_segments": interlock_invalid_segments,
                       # [G-21] T-Anschluss: Variante je Bereich und Fehler — NUR mit T-Anschluss.
                       **({"t_anschluss": t_anschluss, "t_anschluss_fehler": t_anschluss_fehler}
                          if t_anschluss is not None else {}),
                       # [G-18] Sonderzuschnitte der Ausgleichslage — sichtbare Meldung mit dem
                       # REALEN Mass, KEIN Baubarkeitsausschluss. Nur im Sonderfall.
                       **({"ausgleich_sonderzuschnitte": ausgleich_sonder}
                          if ausgleich_sonder else {})},
        "courses": courses,
    }


def is_buildable(w: dict) -> bool:
    return bool(w["validation"]["buildable"])

def save(w: dict, path: str):
    with open(path, "w") as f:
        json.dump(w, f, indent=2, ensure_ascii=False)
        f.write("\n")  # abschließender Zeilenumbruch


# Referenzfaelle (Test-Vertrag)
REFERENCE_WALLS = {
    "ref1_glatte_wand": ("ref1_glatte_wand", 1000, 2000, []),
    "ref2_wand_tuer":   ("ref2_wand_tuer", 2000, 2600, [Opening(5, 11, 0, 10, "tuer")]),
    "ref3_wand_fenster":("ref3_wand_fenster", 2000, 2600, [Opening(6, 10, 4, 10, "fenster")]),
}

# Die Referenzwaende sind ausdrueckliche KOPFBLECH-Faelle: ihre goldenen Fixtures tragen
# `top_connection: "blech"`. Der Wert wird hier AUSGESPROCHEN statt dem Default ueberlassen —
# sonst verschoebe ein spaeterer Wechsel des allgemeinen Defaults die Goldwerte still.
# Der Default in `_norm_prestress` bleibt davon unberuehrt (Paritaet zu buildReference im JS-Core).
def build_reference(key: str) -> dict:
    name, l, h, ops = REFERENCE_WALLS[key]
    return build_wall(name, l, h, ops, prestress={"top_connection": "blech"})


if __name__ == "__main__":
    import os
    out = os.path.join(os.path.dirname(__file__), "fixtures")
    os.makedirs(out, exist_ok=True)
    for key in REFERENCE_WALLS:
        w = build_reference(key)
        save(w, os.path.join(out, f"{key}.json"))
        v = w["validation"]
        print(f"{key:20s} buildable={v['buildable']} straenge={len(w['tension_columns'])} bom={w['bom']}")
    print("Fixtures regeneriert.")
