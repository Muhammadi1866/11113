#!/usr/bin/env python3
"""
«Surxondaryo arxeologiya 1.xlsx» faylini loyiha bazasiga import qiladi.

Natija (data/ papkasida):
  arxeologiya.db      – ilova ichiga joylanadigan oflayn SQLite baza
  seed.sql            – Supabase (PostgreSQL) uchun boshlang'ich ma'lumotlar
  json/*.json         – har bir jadvalning JSON nusxasi
  tekshirish.csv      – adabiyot↔obyekt mosligi "Текшириш талаб этилади" ro'yxati
  import_hisobot.txt  – import statistikasi

Ishlatish:
  python3 tools/import_excel.py "loyiha_uchun.xlsx" "Surxondaryo arxeologiya 1.xlsx" data/
  (birinchi fayl ustun: yodgorliklar va adabiyotlar shu yerdan olinadi; qolgan
   varaqlar – jurnallar, ИМКУ, dissertatsiyalar – keyingi fayldan)

Qoida: Excelda yo'q ma'lumot to'qib kiritilmaydi. Bo'sh maydonlar NULL bo'lib qoladi.
"""
import csv
import datetime as dt
import difflib
import json
import os
import re
import sqlite3
import sys

import openpyxl

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import manzilgoh_qarorlar as Q  # noqa: E402

NOW = dt.datetime(2026, 1, 1, tzinfo=dt.timezone.utc).isoformat()

# --------------------------------------------------------------------------
# Matnni tozalash va nomlarni solishtirish uchun normallashtirish
# (Dart tomonidagi lib/core/normalize.dart bilan bir xil qoidalar)
# --------------------------------------------------------------------------

def clean(v):
    if v is None:
        return None
    if isinstance(v, float) and v.is_integer():
        v = int(v)
    s = str(v).replace("\xa0", " ").replace("​", "")
    s = re.sub(r"[ \t]+", " ", s).strip()
    return s or None


def to_year(v):
    s = clean(v)
    if not s:
        return None
    m = re.search(r"(1[6-9]\d\d|20\d\d)", s)
    return int(m.group(1)) if m else None


CYR = {
    "а": "a", "б": "b", "в": "v", "г": "g", "ғ": "g", "д": "d", "е": "e", "ё": "yo",
    "ж": "j", "з": "z", "и": "i", "й": "y", "к": "k", "қ": "k", "л": "l", "м": "m",
    "н": "n", "о": "o", "п": "p", "р": "r", "с": "s", "т": "t", "у": "u", "ў": "u",
    "ф": "f", "х": "h", "ҳ": "h", "ц": "s", "ч": "ch", "ш": "sh", "щ": "sh", "ъ": "",
    "ь": "", "ы": "i", "э": "e", "ю": "yu", "я": "ya",
}


def basic_norm(s):
    """Faqat registr, bo'shliq, tire va qo'shtirnoqlarni olib tashlaydi."""
    s = (s or "").lower().replace("ё", "е")
    return re.sub(r"[\s\-–—«»\"'“”‘’`ʻʼ.,()]+", "", s)


def skeleton(s):
    """Transliteratsiyaga chidamli 'skelet': Қоратепа = Каратепа = Kara-tepa = Qoratepa."""
    s = (s or "").lower()
    # o‘ / g‘ (lotin o'zbek) -> u / g
    s = re.sub(r"o[‘’'`ʻʼ]", "u", s)
    s = re.sub(r"g[‘’'`ʻʼ]", "g", s)
    s = s.replace("дж", "j")
    s = "".join(CYR.get(ch, ch) for ch in s)
    s = s.replace("kh", "h").replace("q", "k").replace("x", "h").replace("ts", "s")
    s = s.replace("o", "a")
    s = re.sub(r"[^a-z0-9]", "", s)
    for a in ("tyupe", "tyube", "tupe", "tepe", "tapa"):
        s = s.replace(a, "tepa")
    s = re.sub(r"(.)\1+", r"\1", s)  # qo'sh harflar: Сополли = Сополи
    return s


GENERIC = re.compile(r"(tepa|kurgan|gari|masjidi|makbarasi|makbara|dahmalari|harabalari|minarasi|shahar)")


def stem(sk):
    """Umumiy so'zlarsiz o'zak – noaniq o'xshashlikni faqat xos nom bo'yicha hisoblash uchun."""
    return GENERIC.sub("", sk)


def search_text(*parts):
    parts = [p for p in parts if p]
    raw = " ".join(parts)
    sk = [skeleton(w) for w in raw.split()] + [skeleton(p) for p in parts]
    return (raw.lower().replace("ё", "е") + " | " + " ".join(sk)).strip()


# --------------------------------------------------------------------------
# Lug'atlar
# --------------------------------------------------------------------------

PUB_TYPE = {
    "maqola": "Мақола", "мақола": "Мақола", "gazeta xabari": "Газета хабари",
    "monografiya": "Монография", "монография": "Монография", "tezis": "Тезис",
    "тезис": "Тезис", "рисола": "Рисола",
}
LANG = {"ru": "ru", "рус": "ru", "rus": "ru", "uz": "uz", "уз": "uz", "eng": "en",
        "энг": "en", "en": "en", "нем": "de"}


def norm_type(v):
    s = clean(v)
    return PUB_TYPE.get(s.lower(), s) if s else None


def norm_lang(v):
    s = clean(v)
    return LANG.get(s.lower(), s) if s else None


REGIONS = [  # id, nomi, markaz koordinatasi (xarita belgisi uchun), tartib
    ("qoraqalpogiston", "Қорақалпоғистон Республикаси", 42.46, 59.60, 1),
    ("andijon", "Андижон вилояти", 40.78, 72.34, 2),
    ("buxoro", "Бухоро вилояти", 39.77, 64.42, 3),
    ("jizzax", "Жиззах вилояти", 40.12, 67.84, 4),
    ("qashqadaryo", "Қашқадарё вилояти", 38.86, 65.79, 5),
    ("navoiy", "Навоий вилояти", 40.10, 65.38, 6),
    ("namangan", "Наманган вилояти", 41.00, 71.67, 7),
    ("samarqand", "Самарқанд вилояти", 39.65, 66.96, 8),
    ("sirdaryo", "Сирдарё вилояти", 40.49, 68.78, 9),
    ("surxondaryo", "Сурхондарё вилояти", 37.94, 67.57, 10),
    ("toshkent_v", "Тошкент вилояти", 41.31, 69.75, 11),
    ("fargona", "Фарғона вилояти", 40.39, 71.78, 12),
    ("xorazm", "Хоразм вилояти", 41.55, 60.63, 13),
    ("toshkent_sh", "Тошкент шаҳри", 41.30, 69.24, 14),
]

# --------------------------------------------------------------------------

# --------------------------------------------------------------------------
# Adabiyot ↔ yodgorlik biriktirish (asosiy nom – 1-varaqdagi o'zbekcha nom)
# --------------------------------------------------------------------------
AREA_WORDS = re.compile(r"\b(viloyat\w*|вилоят\w*|област\w*|region\w*|tog‘lar\w*|tog'lar\w*|тоғлар\w*|"
                        r"daryo\w*|дарёси|vohasi|воҳаси|botig\w*|Baqtriya|Transoksiana|манзилго[ҳх]\w*|"
                        r"давр\w*|асрлар|экспедиция\w*)\b", re.I)


def split_sites(v):
    if not v:
        return []
    parts = re.split(r"[,;]| ва | va | и |\s–\s|\.\s+(?=[А-ЯЎҚҒҲA-Z])", v)
    out = []
    for x in parts:
        x = x.strip(" .")
        if not x:
            continue
        # "Тешиктепа 1, 2" -> "Тешиктепа 2"
        if re.fullmatch(r"[0-9IVX]+", x) and out:
            base = re.sub(r"\s*[0-9IVX]+$", "", out[-1])
            x = f"{base} {x}"
        out.append(x)
    return out


def resolve_links(pubs, objects, districts, candidates):
    obj = {o["id"]: o for o in objects}
    dname = {d["id"]: d["name"] for d in districts.values()}
    dist_of = {o["id"]: dname.get(o["district_id"]) for o in objects}

    ov = {}
    for variants, dec, why in Q.OVERRIDES:
        for v in variants:
            ov[skeleton(v)] = (dec, why)

    def district_hint(title):
        for w in re.findall(r"[\wʻ‘’'-]+", title or ""):
            sk = skeleton(w)
            for k, dn in Q.DISTRICT_HINTS.items():
                if sk.startswith(k):
                    return dn
        return None

    links, decisions = [], []

    def add(p, oid, site, method, why, score=1.0, status="confirmed"):
        links.append({"publication_id": p["id"], "object_id": oid, "site_name": site,
                      "score": round(score, 3), "method": method, "status": status})
        if status == "confirmed":
            decisions.append({"pub": p, "site": site, "oid": oid, "method": method, "why": why,
                              "status": "Бириктирилди"})

    def unresolved(p, site, why, cands=()):
        for oid, sc, meth, _v in cands:
            add(p, oid, site, meth, why, sc, status="needs_review")
        decisions.append({"pub": p, "site": site, "oid": None, "method": "—", "why": why,
                          "status": "Текшириш талаб этилади",
                          "cands": [c[0] for c in cands]})

    def apply_ids(p, site, ids, why, method):
        present = [i for i in ids if i in obj]
        missing = [i for i in ids if i not in obj]
        for i in present:
            add(p, i, site, method, why)
        if not present:
            if missing:
                unresolved(p, site, "1-варақдаги ёдгорликлар рўйхатида йўқ (" + why + ")")
            else:
                unresolved(p, site, why)
        return bool(present)

    for p in pubs:
        p["match_state"] = None
        if p["id"] in Q.BLOCKED:
            unresolved(p, p["site_name"] or "", Q.BLOCKED[p["id"]])
            p["match_state"] = "blocked"
            continue
        title = p.get("title") or ""
        dh = district_hint(title)
        sites = split_sites(p["site_name"])

        for site in sites:
            k = skeleton(site)
            if k in ov:
                dec, why = ov[k]
                if callable(dec):
                    ids, why = dec(p, dh)
                elif dec == "district":
                    ids = None
                else:
                    ids = dec
                if ids is not None:
                    if ids:
                        apply_ids(p, site, ids, why, "қарор")
                    else:
                        unresolved(p, site, why)
                    continue
            if AREA_WORDS.search(site) and not candidates(site):
                decisions.append({"pub": p, "site": site, "oid": None, "method": "—",
                                  "why": "умумий ҳудуд номи, алоҳида ёдгорлик эмас", "status": "Ҳудуд"})
                continue
            cands = candidates(site)
            strong = [c for c in cands if c[2] in ("aniq", "transliteratsiya", "qisman")]
            if len(strong) == 1:
                meth = {"aniq": "ном айнан мос", "transliteratsiya": "транслитерация",
                        "qisman": "ном боши мос"}[strong[0][2]]
                add(p, strong[0][0], site, meth, meth, strong[0][1])
            elif len(strong) > 1 and dh and len([c for c in strong if dist_of[c[0]] == dh]) == 1:
                c = [c for c in strong if dist_of[c[0]] == dh][0]
                add(p, c[0], site, "туман бўйича", f"сарлавҳада {dh} кўрсатилган", c[1])
            elif strong:
                unresolved(p, site, "бир неча бир хил номли ёдгорлик – туман аниқ эмас", strong)
            elif cands:
                unresolved(p, site, "фақат ўхшаш ном топилди, айнан мос эмас", cands)
            else:
                unresolved(p, site, "1-варақда мос ёдгорлик топилмади")

        # sarlavhadagi aniq nomlar
        tl = title.lower()
        have = {l["object_id"] for l in links if l["publication_id"] == p["id"] and l["status"] == "confirmed"}
        for rx, ids, why in Q.TITLE_RULES:
            if re.search(rx, tl):
                if ids is None:
                    ids, why = Q._kampir(p, dh)
                for i in ids:
                    if i in obj and i not in have:
                        add(p, i, "(сарлавҳадан)", "сарлавҳадан", why)
                        have.add(i)
        if not have:
            for rx, ids, why in Q.FALLBACK_TITLE_RULES:
                if re.search(rx, tl):
                    for i in ids:
                        if i in obj:
                            add(p, i, "(сарлавҳадан)", "сарлавҳадан", why)
                            have.add(i)
        if have:
            p["match_state"] = "linked"
        elif any(l["publication_id"] == p["id"] for l in links):
            p["match_state"] = "needs_review"
        else:
            p["match_state"] = "no_site" if not sites else "unmatched"
        p["site_name_uz"] = "; ".join(dict.fromkeys(obj[i]["name"] for i in
                                       [l["object_id"] for l in links if l["publication_id"] == p["id"]
                                        and l["status"] == "confirmed"])) or None
    return links, decisions


SHEET_ALIASES = {
    "obektlar": ["obektlar", "Arxeologik yodgorliklar nomi"],
    "adabiyotlar": ["adabiyotlar", "adabiyot va manzilgoh"],
}


def rows_of(wbs, name):
    """Varaqni berilgan fayllar ichidan (birinchisi ustun) nomi yoki muqobil nomi bo'yicha topadi."""
    names = [n.strip().lower() for n in SHEET_ALIASES.get(name, [name])]
    for wb in wbs:
        for ws in wb.worksheets:
            if ws.title.strip().lower() in names:
                return list(ws.iter_rows(values_only=True))
    raise SystemExit(f"Varaq topilmadi: {name}")


decisions_out = []


def main(xlsx_files, out):
    os.makedirs(os.path.join(out, "json"), exist_ok=True)
    wb = [openpyxl.load_workbook(x, read_only=True, data_only=True) for x in xlsx_files]
    report = []

    # ---------------- obektlar ----------------
    raw = rows_of(wb, "obektlar")
    # 1-qator: sarlavha ("Сурходарё вилояти"), 2-qator: ustun nomlari
    region_title = clean(raw[0][1])
    objects, districts = [], {}
    for r in raw[2:]:
        r = list(r) + [None] * 9
        if not any(clean(x) for x in r[:8]):
            continue
        dname = clean(r[7])
        if dname and dname not in districts:
            districts[dname] = {
                "id": f"surxondaryo_{len(districts) + 1:02d}",
                "region_id": "surxondaryo",
                "name": dname,
            }
        oid = f"SX-{int(clean(r[0])):04d}" if clean(r[0]) and clean(r[0]).isdigit() else f"SX-X{len(objects) + 1:03d}"
        objects.append({
            "id": oid,
            "row_no": clean(r[0]),
            "name": clean(r[2]),
            "type": clean(r[1]),
            "period": clean(r[3]),
            "category_code": clean(r[4]),   # Excelda nomsiz ustun (1/2/3) – o'zgarishsiz saqlanadi
            "region_id": "surxondaryo",
            "district_id": districts[dname]["id"] if dname else None,
            "address": clean(r[5]),
            "ownership": clean(r[6]),
            "lat": None, "lng": None,
            "summary": None, "study_history": None, "research_level": None,
            "photo_url": None, "note": None,
        })
    report.append(f"Varaq sarlavhasi: {region_title}")
    report.append(f"obektlar: {len(objects)} ta obyekt, {len(districts)} ta tuman/shahar")

    # ---------------- adabiyot varaqlari ----------------
    pubs = []

    def add_pub(**kw):
        kw.setdefault("journal", None); kw.setdefault("issue", None); kw.setdefault("pages", None)
        kw.setdefault("conclusions", None); kw.setdefault("tag", None); kw.setdefault("category_code", None)
        kw.setdefault("site_name", None); kw.setdefault("period", None); kw.setdefault("pub_type", None)
        kw.setdefault("note", None); kw.setdefault("citation", None)
        kw["id"] = f"{kw['source']}-{len([p for p in pubs if p['source'] == kw['source']]) + 1:04d}"
        pubs.append(kw)

    # adabiyotlar: № | Муаллиф | нашр номи | йил | манзилгоҳ | даври | тури | изоҳ | тили | (код) | snoska | (тег)
    for r in rows_of(wb, "adabiyotlar")[1:]:
        r = list(r) + [None] * 12
        if not (clean(r[1]) or clean(r[2])):
            continue
        add_pub(source="adabiyotlar", src_no=clean(r[0]), author=clean(r[1]), title=clean(r[2]),
                year=to_year(r[3]), year_raw=clean(r[3]), site_name=clean(r[4]), period=clean(r[5]),
                pub_type=norm_type(r[6]), note=clean(r[7]), language=norm_lang(r[8]),
                category_code=clean(r[9]), citation=clean(r[10]), tag=clean(r[11]))
    n_adab = len(pubs)

    # O'zbekiston arxeologiyasi: ... | 10 snoska | 11 xulosa/tarixshunoslik belgisi
    for r in rows_of(wb, "O'zbekiston arxeologiyasi")[1:]:
        r = list(r) + [None] * 12
        if not (clean(r[1]) or clean(r[2])):
            continue
        add_pub(source="uzarx", src_no=clean(r[0]), author=clean(r[1]), title=clean(r[2]),
                year=to_year(r[3]), year_raw=clean(r[3]), site_name=clean(r[4]), period=clean(r[5]),
                pub_type=norm_type(r[6]), note=clean(r[7]), language=norm_lang(r[8]),
                category_code=clean(r[9]), citation=clean(r[10]), tag=clean(r[11]),
                journal="Ўзбекистон археологияси")
    n_uz = len(pubs) - n_adab

    # Археологические исследования в ...: № | Муаллиф | мақола | йил | манзилгоҳ | даври | изоҳ | (изоҳ2) | тили
    for r in rows_of(wb, "Археологические исследования в")[1:]:
        r = list(r) + [None] * 9
        if not (clean(r[1]) or clean(r[2])):
            continue
        note = "; ".join(x for x in (clean(r[6]), clean(r[7])) if x) or None
        add_pub(source="arxissl", src_no=clean(r[0]), author=clean(r[1]), title=clean(r[2]),
                year=to_year(r[3]), year_raw=clean(r[3]), site_name=clean(r[4]), period=clean(r[5]),
                note=note, language=norm_lang(r[8]), pub_type="Мақола",
                journal="Археологические исследования в Узбекистане")
    n_ai = len(pubs) - n_adab - n_uz

    # ИМКУ: T/r | сон | муаллиф | мақола | журнал | йил | саҳифа | тил | snoska (formula natijasi)
    for r in rows_of(wb, "ИМКУ")[1:]:
        r = list(r) + [None] * 9
        if not (clean(r[2]) or clean(r[3])):
            continue
        add_pub(source="imku", src_no=clean(r[0]), author=clean(r[2]), title=clean(r[3]),
                journal=clean(r[4]), year=to_year(r[5]), year_raw=clean(r[5]), issue=clean(r[1]),
                pages=clean(r[6]), language=norm_lang(r[7]), citation=clean(r[8]), pub_type="Мақола")
    n_imku = len(pubs) - n_adab - n_uz - n_ai

    # Dissertatsiyalar – alohida jadval
    diss = []
    for r in rows_of(wb, "Dissertatsiyalar")[1:]:
        r = list(r) + [None] * 7
        if not (clean(r[1]) or clean(r[2])):
            continue
        title = clean(r[2])
        kind = None
        if title:
            if re.search(r"\bАДД\b|докт", title):
                kind = "Докторлик (АДД)"
            elif re.search(r"\bАКД\b|канд", title):
                kind = "Номзодлик (АКД)"
        no = clean(r[0])
        no = re.sub(r"[.\s]+$", "", no) if no else None
        diss.append({"id": f"diss-{len(diss) + 1:04d}", "src_no": no, "author": clean(r[1]),
                     "title": title, "year": to_year(r[3]) or to_year(title), "year_raw": clean(r[3]),
                     "kind": kind, "extra": "; ".join(x for x in map(clean, r[4:7]) if x) or None})

    report.append(f"adabiyotlar: {n_adab} | O'zbekiston arxeologiyasi: {n_uz} | "
                  f"Археологические исследования: {n_ai} | ИМКУ: {n_imku} | Dissertatsiyalar: {len(diss)}")

    # ---------------- adabiyot ↔ obyekt mosligi ----------------
    obj_basic = {}
    obj_skel = []
    for o in objects:
        if not o["name"]:
            continue
        variants = {o["name"]}
        # qavs ichidagi muqobil nomlar: "Кампиртепа (Номсизтепа1)"
        for m in re.findall(r"\(([^)]+)\)", o["name"]):
            variants.add(m)
        variants.add(re.sub(r"\s*\([^)]*\)", "", o["name"]))
        for v in variants:
            obj_basic.setdefault(basic_norm(v), []).append(o["id"])
            obj_skel.append((skeleton(v), o["id"], v))

    def candidates(site):
        """[(object_id, score, method, matched_variant)]"""
        b = basic_norm(site)
        s = skeleton(site)
        if not s or len(s) < 4:
            return []
        if b in obj_basic:
            return [(oid, 1.0, "aniq", site) for oid in dict.fromkeys(obj_basic[b])]
        out = {}
        for sk, oid, v in obj_skel:
            if sk == s:
                sc, meth = 0.95, "transliteratsiya"
            elif len(s) >= 5 and len(sk) >= 5 and (sk.startswith(s) or s.startswith(sk)):
                sc, meth = 0.90, "qisman"
            else:
                a, b2 = stem(s), stem(sk)
                if len(a) < 3 or len(b2) < 3:
                    continue
                r = difflib.SequenceMatcher(None, a, b2).ratio()
                if r < 0.86:
                    continue
                sc, meth = round(r * 0.88, 3), "o'xshashlik"
            if oid not in out or out[oid][0] < sc:
                out[oid] = (sc, meth, v)
        return sorted([(k, *v) for k, v in out.items()], key=lambda x: -x[1])[:4]

    links, decisions = resolve_links(pubs, objects, districts, candidates)
    # takrorlarni olib tashlash
    uniq = {}
    for l in links:
        k = (l["publication_id"], l["object_id"])
        if k not in uniq or uniq[k]["score"] < l["score"] or (uniq[k]["status"] != "confirmed" and l["status"] == "confirmed"):
            uniq[k] = l
    links = list(uniq.values())
    for i, l in enumerate(links, 1):
        l["id"] = i

    st = {}
    for l in links:
        st[l["status"]] = st.get(l["status"], 0) + 1
    report.append(f"Bog'lanishlar: tasdiqlangan {st.get('confirmed', 0)}, "
                  f"tekshirish talab etiladi {st.get('needs_review', 0)}")
    a2 = [p for p in pubs if p["source"] == "adabiyotlar"]
    report.append(f"2-varaq (adabiyotlar): {len(a2)} ta nashrdan obyektga biriktirildi "
                  f"{sum(1 for p in a2 if p['match_state'] == 'linked')}, tekshirish kerak "
                  f"{sum(1 for p in a2 if p['match_state'] != 'linked')}")
    report.append("Obyektga mos kelmagan nashrlar: "
                  f"{sum(1 for p in pubs if p['match_state'] == 'unmatched')}, "
                  f"manzilgoh ko'rsatilmagan: {sum(1 for p in pubs if p['match_state'] == 'no_site')}")

    # search_text
    dist_name = {d["id"]: d["name"] for d in districts.values()}
    for o in objects:
        o["search_text"] = search_text(o["name"], o["type"], o["period"], o["address"], dist_name.get(o["district_id"]))
        o["updated_at"] = NOW
    for p in pubs:
        p["search_text"] = search_text(p["author"], p["title"], p["site_name"], p.get("site_name_uz"), p["period"], p["journal"])
        p["updated_at"] = NOW
    for d in diss:
        d["search_text"] = search_text(d["author"], d["title"])
        d["updated_at"] = NOW
    for l in links:
        l["updated_at"] = NOW

    regions = [{"id": a, "name": b, "lat": c, "lng": d, "sort": e,
                "has_data": 1 if a == "surxondaryo" else 0, "updated_at": NOW} for a, b, c, d, e in REGIONS]
    dlist = []
    for i, d in enumerate(districts.values(), 1):
        d["sort"] = i
        d["updated_at"] = NOW
        dlist.append(d)

    tables = {"regions": regions, "districts": dlist, "objects": objects, "publications": pubs,
              "dissertations": diss, "publication_links": links}

    # ---------------- SQLite ----------------
    dbp = os.path.join(out, "arxeologiya.db")
    if os.path.exists(dbp):
        os.remove(dbp)
    con = sqlite3.connect(dbp)
    schema = open(os.path.join(os.path.dirname(__file__), "schema_sqlite.sql"), encoding="utf-8").read()
    con.executescript(schema)
    for t, rows in tables.items():
        if not rows:
            continue
        cols = [c[1] for c in con.execute(f"PRAGMA table_info({t})")]
        for row in rows:
            data = {k: row.get(k) for k in cols if k in row}
            con.execute(f"INSERT INTO {t} ({','.join(data)}) VALUES ({','.join('?' * len(data))})", list(data.values()))
    con.execute("INSERT INTO meta(key,value) VALUES('data_version','1'),('source','Surxondaryo arxeologiya 1.xlsx'),"
                "('imported_at',?),('seed_updated_at',?)", (dt.datetime.now(dt.timezone.utc).isoformat(), NOW))
    con.commit()
    con.execute("VACUUM")
    con.close()

    # ---------------- JSON ----------------
    for t, rows in tables.items():
        with open(os.path.join(out, "json", f"{t}.json"), "w", encoding="utf-8") as f:
            json.dump(rows, f, ensure_ascii=False, indent=1)

    # ---------------- Supabase seed.sql ----------------
    pg_cols = {
        "regions": ["id", "name", "lat", "lng", "sort", "has_data", "updated_at"],
        "districts": ["id", "region_id", "name", "sort", "updated_at"],
        "objects": ["id", "row_no", "name", "type", "period", "category_code", "region_id", "district_id",
                    "address", "ownership", "search_text", "updated_at"],
        "publications": ["id", "source", "src_no", "author", "title", "year", "year_raw", "site_name", "period",
                         "pub_type", "note", "language", "category_code", "citation", "tag", "journal", "issue",
                         "pages", "match_state", "site_name_uz", "search_text", "updated_at"],
        "dissertations": ["id", "src_no", "author", "title", "year", "year_raw", "kind", "extra", "search_text", "updated_at"],
        "publication_links": ["id", "publication_id", "object_id", "site_name", "score", "method", "status", "updated_at"],
    }

    def lit(v):
        if v is None:
            return "null"
        if isinstance(v, bool):
            return "true" if v else "false"
        if isinstance(v, (int, float)):
            return repr(v)
        return "'" + str(v).replace("'", "''") + "'"

    with open(os.path.join(out, "seed.sql"), "w", encoding="utf-8") as f:
        f.write("-- Excel'dan avtomatik yaratilgan. tools/import_excel.py\nbegin;\n")
        for t, cols in pg_cols.items():
            for row in tables[t]:
                vals = []
                for c in cols:
                    v = row.get(c)
                    if t == "regions" and c == "has_data":
                        v = bool(v)
                    vals.append(lit(v))
                f.write(f"insert into public.{t} ({','.join(cols)}) values ({','.join(vals)}) on conflict do nothing;\n")
        f.write("select setval(pg_get_serial_sequence('public.publication_links','id'), "
                "(select coalesce(max(id),1) from public.publication_links));\n")
        f.write("commit;\n")

    # ---------------- Biriktirish hisoboti va tekshirish ro'yxati ----------------
    SRC = {"adabiyotlar": "2-варақ (адабиётлар)", "uzarx": "Ўзбекистон археологияси",
           "arxissl": "Археологические исследования", "imku": "ИМКУ"}
    obj_by = {o["id"]: o for o in objects}
    head = ["Нашр ID", "Манба", "Муаллиф", "Нашр номи", "Йили", "Excel'даги манзилгоҳ номи",
            "Ёдгорлик (1-варақдаги асосий ном)", "Объект ID", "Туман", "Асос", "Изоҳ", "Ҳолат", "Эҳтимолий номзодлар"]

    def row(d):
        p, o = d["pub"], obj_by.get(d["oid"]) if d["oid"] else None
        c = "; ".join(f"{obj_by[i]['name']} ({i}, {dist_name.get(obj_by[i]['district_id'])})" for i in d.get("cands", []))
        return [p["id"], SRC.get(p["source"], p["source"]), p["author"], (p["title"] or "").replace("\n", " "),
                p["year"], d["site"], o["name"] if o else "", d["oid"] or "",
                dist_name.get(o["district_id"]) if o else "", d["method"], d["why"], d["status"], c]

    order = {"adabiyotlar": 0, "uzarx": 1, "arxissl": 2, "imku": 3}
    decisions.sort(key=lambda d: (order.get(d["pub"]["source"], 9), d["pub"]["id"]))
    with open(os.path.join(out, "biriktirish_hisoboti.csv"), "w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f); w.writerow(head)
        for d in decisions:
            w.writerow(row(d))
    with open(os.path.join(out, "tekshirish.csv"), "w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f); w.writerow(head)
        for d in decisions:
            if d["status"] == "Текшириш талаб этилади":
                w.writerow(row(d))
        for p in pubs:
            if p["match_state"] == "no_site":
                w.writerow([p["id"], SRC.get(p["source"], p["source"]), p["author"], (p["title"] or "")[:200], p["year"],
                            "", "", "", "", "—", "манзилгоҳ ҳам, сарлавҳада таниш ном ҳам йўқ", "Текшириш талаб этилади", ""])
    decisions_out[:] = decisions

    with open(os.path.join(out, "import_hisobot.txt"), "w", encoding="utf-8") as f:
        f.write("\n".join(report) + "\n")
    print("\n".join(report))


if __name__ == "__main__":
    if len(sys.argv) < 3:
        raise SystemExit(__doc__)
    main(sys.argv[1:-1], sys.argv[-1])
