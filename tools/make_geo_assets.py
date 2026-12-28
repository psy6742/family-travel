# -*- coding: utf-8 -*-
"""우리 가족 여행 기록 v1.1 — 대한민국 중심 세계지도 · 시·군·구 행정구역 우리나라 지도 SVG + js/geo-data.js

입력(오픈 데이터, /workspace/_work/family-travel/assets 에 받아 둔 파일):
  world.geojson                              Natural Earth 110m 국가 (나라 이름·중심 좌표 메타데이터)
  world50.geojson                            Natural Earth 50m 국가 (확대해도 선명한 세계지도 실루엣)
  skorea_municipalities_topo_simple.json     southkorea/southkorea-maps kostat 2013 시·군·구 251개 (TopoJSON, 경계 공유)
    출처: https://github.com/southkorea/southkorea-maps (통계청 2013 행정구역 경계, simplified)

출력:
  assets/geo/world-shapes.svg   — 대한민국(동경 127.5°) 중심 세계지도. 국가별 <path data-c="ISO3">
                                  (동경 127.5° 반대편 -52.5° 자오선에서 갈라지는 폴리곤은 정확히 잘라 ±180° 경계로 닫음)
  assets/geo/korea-shapes.svg   — 북한 배경 + 시·도 17개 <path data-r="코드"> + 시·군·구 251개 경계선 <path class="kmuni">
                                  (시·도 경계는 시·군·구 TopoJSON의 공유 호(arc)에서 직접 합성 → 경계가 어긋나지 않음)
  js/geo-data.js                — 나라·지역 카탈로그, 투영 상수, 시·도 좌표
"""
import json, math, os, re
from collections import defaultdict

SRC = "/workspace/_work/family-travel/assets"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "assets", "geo")
os.makedirs(OUT, exist_ok=True)

world = json.load(open(os.path.join(SRC, "world.geojson"), encoding="utf-8"))
world50 = json.load(open(os.path.join(SRC, "world50.geojson"), encoding="utf-8"))
muni_topo = json.load(open(os.path.join(SRC, "skorea_municipalities_topo_simple.json"), encoding="utf-8"))

NAME_OVERRIDE = {
    "TWN": "대만", "CHN": "중국", "PRK": "북한", "USA": "미국",
    "GBR": "영국", "ARE": "아랍에미리트", "TUR": "튀르키예",
    "CZE": "체코", "KOR": "대한민국",
}


def polys_of(geom):
    if geom["type"] == "Polygon":
        return [geom["coordinates"]]
    return geom["coordinates"]


def rings_of(geom):
    for poly in polys_of(geom):
        for ring in poly:
            yield ring


# ---------------------------------------------------------------- RDP simplify
def _dist_seg(p, a, b):
    ax, ay = a; bx, by = b; px, py = p
    dx, dy = bx - ax, by - ay
    if dx == 0 and dy == 0:
        return math.hypot(px - ax, py - ay)
    t = ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)
    t = max(0.0, min(1.0, t))
    return math.hypot(px - (ax + t * dx), py - (ay + t * dy))


def rdp(pts, tol):
    if len(pts) <= 2:
        return pts[:]
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        i, j = stack.pop()
        if j <= i + 1:
            continue
        dmax, idx = 0.0, -1
        for k in range(i + 1, j):
            d = _dist_seg(pts[k], pts[i], pts[j])
            if d > dmax:
                dmax, idx = d, k
        if dmax > tol and idx > 0:
            keep[idx] = True
            stack.append((i, idx))
            stack.append((idx, j))
    return [p for p, k in zip(pts, keep) if k]


def dedupe(pts, eps=1e-9):
    out = []
    for p in pts:
        if not out or abs(p[0] - out[-1][0]) > eps or abs(p[1] - out[-1][1]) > eps:
            out.append(p)
    return out


def ring_to_path(ring_xy, min_pts=3):
    ring_xy = dedupe(ring_xy, 0.05)
    if len(ring_xy) < min_pts:
        return ""
    if ring_xy[0] != ring_xy[-1]:
        ring_xy = ring_xy + [ring_xy[0]]
    return "M" + " ".join(("%.1f" % x).rstrip("0").rstrip(".") + "," + ("%.1f" % y).rstrip("0").rstrip(".") for x, y in ring_xy) + "Z"


# ================================================================ WORLD (대한민국 중심)
WB_W, WB_H = 1000.0, 1000.0 * 142.0 / 360.0  # 394.44
WORLD_LAT_TOP, WORLD_LAT_BOT = 84.0, -58.0
WORLD_CENTER_LON = 127.5  # 대한민국(한반도 남부)이 가로 정중앙. 태평양이 오른쪽에 넓게 펼쳐진다.

WORLD_TOL = 0.32  # 1000폭 기준 단순화 허용 오차(px). 50m 원본에서 확대(최대 6배)해도 충분히 매끄럽게.


def wrap_lon(lon):
    """경도를 [CENTER-180, CENTER+180) → [-180, 180) 로 회전"""
    v = ((lon - WORLD_CENTER_LON + 180.0) % 360.0) - 180.0
    return v


def split_ring_at_cut(ring):
    """회전한 경도([-180,180))에서 ±180 경계를 가로지르는 링을 정확히 잘라 여러 조각으로.
    각 조각은 경계(−180 또는 +180) 위의 점에서 시작/끝나며 Z로 닫으면 경계를 따라 곧게 닫힌다."""
    pts = [(wrap_lon(lon), lat) for lon, lat in ring]
    if len(pts) < 3:
        return []
    # 닫힌 링이면 마지막 점 제거 후 순환 처리
    if abs(pts[0][0] - pts[-1][0]) < 1e-9 and abs(pts[0][1] - pts[-1][1]) < 1e-9:
        pts = pts[:-1]
    if len(pts) < 3:
        return []
    pieces = []
    cur = [pts[0]]
    n = len(pts)
    for i in range(n):
        a = pts[i]
        b = pts[(i + 1) % n]
        diff = b[0] - a[0]
        if abs(diff) <= 180.0:
            cur.append(b)
            continue
        # 경계를 가로지름: b를 a 쪽으로 ±360 감아서 교점 계산
        if diff < -180.0:  # a(+쪽) → b(-쪽): 오른쪽 경계 +180
            b_adj = b[0] + 360.0
            t = (180.0 - a[0]) / (b_adj - a[0])
            latI = a[1] + t * (b[1] - a[1])
            cur.append((180.0, latI))
            pieces.append(cur)
            cur = [(-180.0, latI), b]
        else:  # a(-쪽) → b(+쪽): 왼쪽 경계 -180
            b_adj = b[0] - 360.0
            t = (-180.0 - a[0]) / (b_adj - a[0])
            latI = a[1] + t * (b[1] - a[1])
            cur.append((-180.0, latI))
            pieces.append(cur)
            cur = [(180.0, latI), b]
    if len(cur) >= 3:
        pieces.append(cur)
    out = []
    for pc in pieces:
        pc = dedupe(pc, 1e-7)
        if len(pc) >= 3:
            out.append(pc)
    return out


def world_project(lon_w, lat):
    x = (lon_w + 180.0) / 360.0 * WB_W
    latc = max(WORLD_LAT_BOT, min(WORLD_LAT_TOP, lat))
    y = (WORLD_LAT_TOP - latc) / (WORLD_LAT_TOP - WORLD_LAT_BOT) * WB_H
    return x, y


def country_code(p):
    c = p.get("ISO_A3")
    if not c or c == "-99":
        c = p.get("ADM0_A3") or ""
    return c


def iso2_of(p):
    i2 = p.get("ISO_A2")
    if not i2 or i2 == "-99":
        i2 = p.get("ISO_A2_EH") or ""
    if i2 and re.fullmatch(r"[A-Z]{2}", i2):
        return i2
    return ""


def flag_of(i2):
    if not i2 or len(i2) != 2:
        return "🏳️"
    return chr(0x1F1E6 + ord(i2[0]) - 65) + chr(0x1F1E6 + ord(i2[1]) - 65)


world_paths = []   # (code, d)
countries = {}
for f in world["features"]:
    p = f["properties"]
    admin = p.get("ADMIN")
    if admin == "Antarctica":
        continue
    code = country_code(p)
    if not code:
        continue
    ko = NAME_OVERRIDE.get(code) or p.get("NAME_KO") or p.get("NAME") or admin
    lon = p.get("LABEL_X", 0.0)
    lat = p.get("LABEL_Y", 0.0)
    countries[code] = {
        "c": code, "i2": iso2_of(p), "n": ko, "e": admin,
        "lon": round(float(lon), 2), "lat": round(float(lat), 2),
    }

# 110m 데이터에 없는 작은 나라·지역(지도 경로는 없지만 지역 핀·목록에 쓴다)
EXTRA_COUNTRIES = [
    ("SGP", "SG", "싱가포르", "Singapore", 103.82, 1.35),
    ("HKG", "HK", "홍콩", "Hong Kong", 114.17, 22.32),
    ("MAC", "MO", "마카오", "Macao", 113.54, 22.20),
    ("GUM", "GU", "괌", "Guam", 144.79, 13.44),
    ("MNP", "MP", "북마리아나 제도", "Northern Mariana Islands", 145.73, 15.19),
    ("MDV", "MV", "몰디브", "Maldives", 73.51, 4.18),
]
for c, i2, ko, en, lon, lat in EXTRA_COUNTRIES:
    countries[c] = {"c": c, "i2": i2, "n": ko, "e": en, "lon": lon, "lat": lat}

# --- geometries from 50m
tears = 0
segs_max_dx = 0.0
for f in world50["features"]:
    p = f["properties"]
    if p.get("ADMIN") == "Antarctica":
        continue
    code = country_code(p)
    if not code:
        continue
    ds = []
    for ring in rings_of(f["geometry"]):
        if max(lat for _, lat in ring) < WORLD_LAT_BOT:
            continue
        for piece in split_ring_at_cut(ring):
            xy = [world_project(lo, la) for lo, la in piece]
            # 조각 첫·끝점이 경계(±180)면 정확히 x=0/1000 유지
            simp = rdp(xy, WORLD_TOL)
            d = ring_to_path(simp)
            if d:
                ds.append(d)
                for a, b in zip(simp, simp[1:]):
                    segs_max_dx = max(segs_max_dx, abs(b[0] - a[0]))
                    if abs(b[0] - a[0]) > 600:
                        tears += 1
    if ds:
        world_paths.append((code, " ".join(ds)))

svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 %.0f %.2f" width="%.0f" height="%.2f" class="world-svg" role="img" aria-label="대한민국 중심 세계 지도" preserveAspectRatio="xMidYMid meet" data-center-lon="%.1f">' % (WB_W, WB_H, WB_W, WB_H, WORLD_CENTER_LON),
    '<rect width="%.0f" height="%.2f" class="ocean"/>' % (WB_W, WB_H),
]
for code, d in world_paths:
    svg.append('<path data-c="%s" d="%s"/>' % (code, d))
svg.append("</svg>")
open(os.path.join(OUT, "world-shapes.svg"), "w", encoding="utf-8").write("\n".join(svg))

# v1.1: 동아시아 확대경(lens-shapes.svg) 제거 — 더 이상 만들지 않는다

# ================================================================ KOREA (시·도 + 시·군·구 경계)
def decode_topo(t):
    sx, sy = t["transform"]["scale"]; tx, ty = t["transform"]["translate"]
    arcs = []
    for arc in t["arcs"]:
        x = y = 0; pts = []
        for dx, dy in arc:
            x += dx; y += dy
            pts.append((x * sx + tx, y * sy + ty))
        arcs.append(pts)
    return arcs


arcs = decode_topo(muni_topo)
geoms = list(muni_topo["objects"].values())[0]["geometries"]
assert len(geoms) == 251, len(geoms)


def geom_rings(geom):
    """TopoJSON geometry → GeoJSON-style polygon list [[ring arcIdx...], ...]"""
    if geom["type"] == "Polygon":
        return [geom["arcs"]]
    if geom["type"] == "MultiPolygon":
        return geom["arcs"]
    return []


def ring_coords(arc_idx_list):
    pts = []
    for i in arc_idx_list:
        a = arcs[i] if i >= 0 else arcs[~i][::-1]
        if pts:
            pts.extend(a[1:])
        else:
            pts.extend(a)
    return pts


# arc usage by province → 시·도 경계 호 = 한 시·도 안에서 두 시·군·구가 공유하지 않는 호
use_count = defaultdict(int)
arc_provs = defaultdict(set)
muni_polys = []  # (code, name, prov, polygons: [[ring coords], ...])
for g in geoms:
    code = g["properties"]["code"]; prov = code[:2]
    polys = []
    for poly in geom_rings(g):
        rings = []
        for r in poly:
            rings.append(ring_coords(r))
            for i in r:
                ai = i if i >= 0 else ~i
                use_count[ai] += 1
                arc_provs[ai].add(prov)
        polys.append(rings)
    muni_polys.append((code, g["properties"]["name"], prov, polys))
boundary_arcs = {ai for ai in use_count if use_count[ai] == 1 or len(arc_provs[ai]) > 1}


def pkey(p):
    return (round(p[0], 7), round(p[1], 7))


# 시·도별 경계 호를 이어 닫힌 링으로 합성
prov_segs = defaultdict(list)  # prov → list of (startkey, endkey, ai, rev)
for g in geoms:
    prov = g["properties"]["code"][:2]
    for poly in geom_rings(g):
        for r in poly:
            for i in r:
                ai = i if i >= 0 else ~i
                if ai in boundary_arcs:
                    rev = i < 0
                    a = arcs[ai]
                    s, e = (a[-1], a[0]) if rev else (a[0], a[-1])
                    prov_segs[prov].append((pkey(s), pkey(e), ai, rev))

prov_rings = {}  # prov → list of rings (coords)
for prov, segs in prov_segs.items():
    by_start = defaultdict(list)
    for idx, (s, e, ai, rev) in enumerate(segs):
        by_start[s].append(idx)
    used = [False] * len(segs)
    rings = []
    for i in range(len(segs)):
        if used[i]:
            continue
        chain = []
        cur = i
        start_key = segs[i][0]
        while True:
            used[cur] = True
            chain.append((segs[cur][2], segs[cur][3]))
            end_key = segs[cur][1]
            if end_key == start_key:
                break
            nxt = [j for j in by_start.get(end_key, []) if not used[j]]
            if not nxt:
                break
            cur = nxt[0]
        pts = ring_coords([(ai if not rev else ~ai) for ai, rev in chain])
        if len(pts) >= 3:
            rings.append(pts)
    prov_rings[prov] = rings

# ================================================================ v1.2.0 — 시·군 단위 지도 (구로 나뉜 시는 구 경계를 합쳐 하나로)
KOREA_SHORT_G = {
    "11": "서울", "21": "부산", "22": "대구", "23": "인천", "24": "광주", "25": "대전",
    "26": "울산", "29": "세종", "31": "경기", "32": "강원", "33": "충북", "34": "충남",
    "35": "전북", "36": "전남", "37": "경북", "38": "경남", "39": "제주",
}
KOREA_FULL_G = {
    "11": "서울특별시", "21": "부산광역시", "22": "대구광역시", "23": "인천광역시",
    "24": "광주광역시", "25": "대전광역시", "26": "울산광역시", "29": "세종특별자치시",
    "31": "경기도", "32": "강원특별자치도", "33": "충청북도", "34": "충청남도",
    "35": "전북특별자치도", "36": "전라남도", "37": "경상북도", "38": "경상남도",
    "39": "제주특별자치도",
}
KOREA_METRO_G = {"11", "21", "22", "23", "24", "25", "26", "29"}


def unit_key_of(code, name):
    """(unit key, unit name) — 광역시의 '구' 는 광역시 하나로, '수원시장안구' 같은 시의 구는 '수원시' 하나로 합친다."""
    prov = code[:2]
    if prov in KOREA_METRO_G:
        if name == "세종시":
            return prov, "세종"
        if name.endswith("구") and "시" not in name:  # 서울 강남구 · 부산 해운대구 …
            return prov, KOREA_SHORT_G[prov]
        return code, name  # 기장군 · 달성군 · 강화군 · 옹진군 · 울주군
    m = re.match(r"^(.+?시)(.+구)$", name)
    if m:
        return "city:" + prov + ":" + m.group(1), m.group(1)
    return code, name


unit_of_code = {}
unit_names = {}
unit_members = defaultdict(list)
for code, name, prov, polys in muni_polys:
    key, uname = unit_key_of(code, name)
    unit_of_code[code] = key
    unit_names[key] = (uname, prov)
    unit_members[key].append(code)

unit_code = {}
for key, codes in unit_members.items():
    prov = unit_names[key][1]
    if prov in KOREA_METRO_G and key == prov:
        unit_code[key] = prov
    else:
        unit_code[key] = min(codes)

arc_units = defaultdict(set)
arc_unit_use = defaultdict(int)
for g in geoms:
    key = unit_of_code[g["properties"]["code"]]
    for poly in geom_rings(g):
        for r in poly:
            for i in r:
                ai = i if i >= 0 else ~i
                arc_units[ai].add(key)
                arc_unit_use[ai] += 1

# 한 시·군 안에서만 공유되는 호(구 경계)는 뺀다 → 구 내부 경계가 사라지고 시의 바깥 경계만 남는다
unit_boundary = defaultdict(set)
for ai, keys in arc_units.items():
    if len(keys) == 1 and arc_unit_use[ai] > 1:
        continue
    for k in keys:
        unit_boundary[k].add(ai)

unit_segs = defaultdict(list)
unit_seen = defaultdict(set)
for g in geoms:
    key = unit_of_code[g["properties"]["code"]]
    for poly in geom_rings(g):
        for r in poly:
            for i in r:
                ai = i if i >= 0 else ~i
                if ai not in unit_boundary[key]:
                    continue
                rev = i < 0
                a = arcs[ai]
                s0, e0 = (a[-1], a[0]) if rev else (a[0], a[-1])
                tup = (pkey(s0), pkey(e0), ai, rev)
                if tup in unit_seen[key]:
                    continue
                unit_seen[key].add(tup)
                unit_segs[key].append(tup)


def chain_rings(segs):
    by_start = defaultdict(list)
    for idx, (s0, e0, ai, rev) in enumerate(segs):
        by_start[s0].append(idx)
    used = [False] * len(segs)
    rings = []
    for i in range(len(segs)):
        if used[i]:
            continue
        chain = []
        cur = i
        start_key = segs[i][0]
        while True:
            used[cur] = True
            chain.append((segs[cur][2], segs[cur][3]))
            end_key = segs[cur][1]
            if end_key == start_key:
                break
            nxt = [j for j in by_start.get(end_key, []) if not used[j]]
            if not nxt:
                break
            cur = nxt[0]
        pts = ring_coords([(ai if not rev else ~ai) for ai, rev in chain])
        if len(pts) >= 3:
            rings.append(pts)
    return rings


unit_rings = {}
for key in unit_members:
    unit_rings[key] = chain_rings(unit_segs.get(key, []))

# --- projection for Korea
K_W, K_H = 760.0, 824.0
K_PAD = 22.0
all_pts = [q for _, _, _, polys in muni_polys for poly in polys for ring in poly for q in ring]
klon0 = min(q[0] for q in all_pts); klon1 = max(q[0] for q in all_pts)
klat0 = min(q[1] for q in all_pts); klat1 = max(q[1] for q in all_pts)
kcos = math.cos(math.radians(36.3))
k_span_x = (klon1 - klon0) * kcos
k_span_y = klat1 - klat0
kscale = min((K_W - 2 * K_PAD) / k_span_x, (K_H - 2 * K_PAD) / k_span_y)
koff_x = (K_W - k_span_x * kscale) / 2
koff_y = (K_H - k_span_y * kscale) / 2


def proj_k(lon, lat):
    return (koff_x + (lon - klon0) * kcos * kscale, koff_y + (klat1 - lat) * kscale)


# 북한 배경 (world50)
nk = [f for f in world50["features"] if f["properties"].get("ADMIN") == "North Korea"][0]
nk_ds = []
for ring in rings_of(nk["geometry"]):
    xy = [proj_k(lo, la) for lo, la in ring]
    d = ring_to_path(rdp(xy, 0.2))
    if d:
        nk_ds.append(d)

KOREA_SHORT = {
    "11": "서울", "21": "부산", "22": "대구", "23": "인천", "24": "광주", "25": "대전",
    "26": "울산", "29": "세종", "31": "경기", "32": "강원", "33": "충북", "34": "충남",
    "35": "전북", "36": "전남", "37": "경북", "38": "경남", "39": "제주",
}
KOREA_FULL = {
    "11": "서울특별시", "21": "부산광역시", "22": "대구광역시", "23": "인천광역시",
    "24": "광주광역시", "25": "대전광역시", "26": "울산광역시", "29": "세종특별자치시",
    "31": "경기도", "32": "강원특별자치도", "33": "충청북도", "34": "충청남도",
    "35": "전북특별자치도", "36": "전라남도", "37": "경상북도", "38": "경상남도",
    "39": "제주특별자치도",
}
KOREA_METRO = {"11", "21", "22", "23", "24", "25", "26", "29"}
KOREA_CENTER = {
    # 시·도 대표 좌표(도청·시청 부근, 핀·라벨 기준점)
    "11": (126.9780, 37.5665), "21": (129.0756, 35.1796), "22": (128.6014, 35.8714),
    "23": (126.7052, 37.4563), "24": (126.8526, 35.1595), "25": (127.3845, 36.3504),
    "26": (129.3114, 35.5384), "29": (127.2890, 36.4800), "31": (127.52, 37.10),
    "32": (128.15, 37.72), "33": (127.95, 36.72), "34": (126.72, 36.40),
    "35": (127.05, 35.72), "36": (126.62, 34.86), "37": (128.55, 36.55),
    "38": (128.02, 35.22), "39": (126.5312, 33.4996),
}

ksvg = [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 %.0f %.0f" width="%.0f" height="%.0f" class="korea-svg" role="img" aria-label="대한민국 시·도 · 시·군·구 행정구역 지도" preserveAspectRatio="xMidYMid meet">' % (K_W, K_H, K_W, K_H),
    '<defs><clipPath id="kClip"><rect x="0" y="0" width="%.0f" height="%.0f"/></clipPath></defs>' % (K_W, K_H),
    '<g clip-path="url(#kClip)">',
    '<path class="nk" d="%s"/>' % " ".join(nk_ds),
]

def ring_area(r):
    a = 0.0
    for i in range(len(r)):
        x1, y1 = r[i]; x2, y2 = r[(i + 1) % len(r)]
        a += x1 * y2 - x2 * y1
    return a / 2.0


def ring_centroid(r):
    a = 0.0; cx = 0.0; cy = 0.0
    for i in range(len(r)):
        x1, y1 = r[i]; x2, y2 = r[(i + 1) % len(r)]
        f = x1 * y2 - x2 * y1
        a += f; cx += (x1 + x2) * f; cy += (y1 + y2) * f
    if abs(a) < 1e-9:
        return (sum(p[0] for p in r) / len(r), sum(p[1] for p in r) / len(r))
    return (cx / (3 * a), cy / (3 * a))


def _pdist(px, py, a, b):
    dx = b[0] - a[0]; dy = b[1] - a[1]
    if dx == 0 and dy == 0:
        return math.hypot(px - a[0], py - a[1])
    t = max(0.0, min(1.0, ((px - a[0]) * dx + (py - a[1]) * dy) / (dx * dx + dy * dy)))
    return math.hypot(px - (a[0] + t * dx), py - (a[1] + t * dy))


def polylabel(rings_xy, grid=46):
    """폴리곤 안에서 '가장 넓은 여유'가 있는 시각적 가운데 (pole of inaccessibility) — 라벨이 경계에 붙지 않게."""
    outer = max(rings_xy, key=lambda r: abs(ring_area(r)))
    xs = [p[0] for p in outer]; ys = [p[1] for p in outer]
    x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)

    def inside(x, y):
        c = False
        for ring in rings_xy:
            n = len(ring)
            for i in range(n):
                ax, ay = ring[i]; bx, by = ring[(i + 1) % n]
                if ((ay > y) != (by > y)) and x < (bx - ax) * (y - ay) / (by - ay) + ax:
                    c = not c
        return c

    def dist(x, y):
        m = 1e18
        for ring in rings_xy:
            n = len(ring)
            for i in range(n):
                d = _pdist(x, y, ring[i], ring[(i + 1) % n])
                if d < m:
                    m = d
        return m

    best = (ring_centroid(outer)[0], ring_centroid(outer)[1], -1.0)
    if inside(best[0], best[1]):
        best = (best[0], best[1], dist(best[0], best[1]))
    for ix in range(grid):
        for iy in range(grid):
            x = x0 + (x1 - x0) * (ix + 0.5) / grid
            y = y0 + (y1 - y0) * (iy + 0.5) / grid
            if not inside(x, y):
                continue
            d = dist(x, y)
            if d > best[2]:
                best = (x, y, d)
    bx, by, bd = best
    step = max((x1 - x0) / grid, (y1 - y0) / grid)
    for _ in range(6):
        step /= 2.0
        moved = False
        for dx in (-step, 0, step):
            for dy in (-step, 0, step):
                x = bx + dx; y = by + dy
                if not inside(x, y):
                    continue
                d = dist(x, y)
                if d > bd:
                    bx, by, bd = x, y, d; moved = True
        if not moved:
            continue
    return bx, by


def inv_k(x, y):
    return klon0 + (x - koff_x) / (kcos * kscale), klat1 - (y - koff_y) / kscale


ksvg = [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 %.0f %.0f" width="%.0f" height="%.0f" class="korea-svg" role="img" aria-label="대한민국 시·군 행정구역 지도" preserveAspectRatio="xMidYMid meet">' % (K_W, K_H, K_W, K_H),
    '<defs><clipPath id="kClip"><rect x="0" y="0" width="%.0f" height="%.0f"/></clipPath></defs>' % (K_W, K_H),
    '<g clip-path="url(#kClip)">',
    '<path class="nk" d="%s"/>' % " ".join(nk_ds),
]

# 시·군 단위 168개 (구로 나뉜 시는 구 경계를 합쳐 시 하나) — 클릭해서 '다녀온 곳' 색칠
korea_munis = []
kunit = ['<g class="kunits">']
unit_order = sorted(unit_members.keys(), key=lambda k: (int(unit_names[k][1]), int(unit_code[k]), unit_names[k][0]))
for key in unit_order:
    rings = unit_rings.get(key) or []
    if not rings:
        print("WARN unit no rings", key, unit_names[key])
        continue
    ds = []
    best_ring = None
    for ring in rings:
        xy = [proj_k(lo, la) for lo, la in ring]
        simp = rdp(xy, 0.12)
        d = ring_to_path(simp)
        if d:
            ds.append(d)
        if best_ring is None or abs(ring_area(xy)) > abs(ring_area(best_ring)):
            best_ring = xy
    if not ds:
        continue
    uname, prov = unit_names[key]
    ucode = unit_code[key]
    full = (KOREA_FULL_G[prov] if uname == KOREA_SHORT_G[prov] else KOREA_FULL_G[prov] + " " + uname)
    kunit.append('<path class="kunit" data-r="%s" data-p="%s" data-n="%s" d="%s"><title>%s</title></path>' % (ucode, prov, uname, " ".join(ds), full))
    cx, cy = ring_centroid(best_ring)
    lon, lat = inv_k(cx, cy)
    korea_munis.append({
        "id": "kr:" + ucode, "code": ucode, "c": "KOR", "prov": prov,
        "provName": KOREA_SHORT_G[prov], "name": uname, "full": full,
        "lon": round(lon, 4), "lat": round(lat, 4),
    })
kunit.append("</g>")
ksvg.extend(kunit)

# 시·도 바깥 경계선 (얇은 실선 · 누르기 없음) — 시·군 색칠 위에 얹어 도 경계가 또렷하게
kpb = ['<g class="kprovb-g">']
for code in sorted(prov_rings.keys(), key=lambda c: int(c)):
    rings = prov_rings[code]
    ds = []
    for ring in rings:
        xy = [proj_k(lo, la) for lo, la in ring]
        d = ring_to_path(rdp(xy, 0.16))
        if d:
            ds.append(d)
    kpb.append('<path class="kprovb" data-p="%s" d="%s"/>' % (code, " ".join(ds)))
kpb.append("</g>")
ksvg.extend(kpb)
ksvg.append("</g></svg>")
open(os.path.join(OUT, "korea-shapes.svg"), "w", encoding="utf-8").write("\n".join(ksvg))

# 시·도 라벨 기준점 — 폴리곤 안 시각적 가운데(충북 라벨이 경북 경계에 붙지 않게)
korea_regions = []
for code in sorted(prov_rings.keys(), key=lambda c: int(c)):
    rings_px = []
    for ring in prov_rings[code]:
        xy = [proj_k(lo, la) for lo, la in ring]
        rings_px.append(rdp(xy + [xy[0]], 0.3))
    largest = max(rings_px, key=lambda r: abs(ring_area(r)))
    lx, ly = polylabel([largest] if len(rings_px) == 1 else [largest] + [r for r in rings_px if r is not largest and abs(ring_area(r)) > 40])
    lon, lat = inv_k(lx, ly)
    korea_regions.append({
        "id": "kr:" + code, "code": code, "c": "KOR",
        "name": KOREA_SHORT_G.get(code, code), "full": KOREA_FULL_G.get(code, code),
        "metro": code in KOREA_METRO_G,
        "lon": round(lon, 4), "lat": round(lat, 4),
    })
print("province labels", [(r["code"], r["name"], r["lon"], r["lat"]) for r in korea_regions])
print("kunits", len(korea_munis))
open(os.path.join(OUT, "korea-shapes.svg"), "w", encoding="utf-8").write("\n".join(ksvg))

# ================================================================ region catalog (v1.0 그대로)
CATALOG_RAW = [
    # (ISO3, 지역 이름, lon, lat)
    ("JPN", "도쿄", 139.6917, 35.6895), ("JPN", "오사카", 135.5023, 34.6937), ("JPN", "교토", 135.7681, 35.0116),
    ("JPN", "후쿠오카", 130.4017, 33.5904), ("JPN", "삿포로", 141.3544, 43.0621), ("JPN", "오키나와", 127.6809, 26.2124),
    ("JPN", "나고야", 136.9066, 35.1815), ("JPN", "히로시마", 132.4553, 34.3853), ("JPN", "고베", 135.1955, 34.6901),
    ("JPN", "요코하마", 139.6380, 35.4437), ("JPN", "가나자와", 136.6562, 36.5614), ("JPN", "하코네", 139.1069, 35.2324),
    ("JPN", "시모노세키", 130.9415, 33.9578), ("JPN", "가마쿠라", 139.5467, 35.3192),
    ("CHN", "베이징", 116.4074, 39.9042), ("CHN", "상하이", 121.4737, 31.2304), ("CHN", "칭다오", 120.3826, 36.0671),
    ("CHN", "다롄", 121.6147, 38.9140), ("CHN", "하얼빈", 126.5349, 45.8038), ("CHN", "시안", 108.9398, 34.3416),
    ("CHN", "청두", 104.0668, 30.5728), ("CHN", "광저우", 113.2644, 23.1291), ("CHN", "선전", 114.0579, 22.5431),
    ("TWN", "타이베이", 121.5654, 25.0330), ("TWN", "가오슝", 120.3014, 22.6273), ("TWN", "타이중", 120.6736, 24.1477),
    ("HKG", "홍콩", 114.1694, 22.3193), ("MAC", "마카오", 113.5439, 22.1987),
    ("THA", "방콕", 100.5018, 13.7563), ("THA", "치앙마이", 98.9853, 18.7883), ("THA", "푸껫", 98.3923, 7.8804),
    ("VNM", "다낭", 108.2022, 16.0544), ("VNM", "하노이", 105.8342, 21.0278), ("VNM", "호찌민", 106.6297, 10.8231),
    ("VNM", "호이안", 108.3380, 15.8801), ("VNM", "나트랑", 109.1967, 12.2388),
    ("PHL", "세부", 123.8854, 10.3157), ("PHL", "보라카이", 121.9248, 11.9674), ("PHL", "마닐라", 120.9842, 14.5995),
    ("PHL", "클락", 120.5596, 15.1860),
    ("SGP", "싱가포르", 103.8198, 1.3521),
    ("MYS", "쿠알라룸푸르", 101.6869, 3.1390), ("MYS", "코타키나발루", 116.0735, 5.9804),
    ("IDN", "발리", 115.1889, -8.4095), ("IDN", "자카르타", 106.8456, -6.2088),
    ("GUM", "괌", 144.7937, 13.4443), ("MNP", "사이판", 145.7322, 15.1851),
    ("USA", "뉴욕", -74.0060, 40.7128), ("USA", "로스앤젤레스", -118.2437, 34.0522), ("USA", "호놀룰루", -157.8583, 21.3069),
    ("USA", "샌프란시스코", -122.4194, 37.7749), ("USA", "라스베거스", -115.1398, 36.1699), ("USA", "시카고", -87.6298, 41.8781),
    ("USA", "시애틀", -122.3321, 47.6062), ("USA", "워싱턴 D.C.", -77.0369, 38.9072), ("USA", "올랜도", -81.3792, 28.5383),
    ("USA", "보스턴", -71.0589, 42.3601), ("USA", "샌디에이고", -117.1611, 32.7157),
    ("CAN", "밴쿠버", -123.1207, 49.2827), ("CAN", "토론토", -79.3832, 43.6532),
    ("MEX", "칸쿤", -86.8515, 21.1619),
    ("GBR", "런던", -0.1276, 51.5072), ("GBR", "에든버러", -3.1883, 55.9533),
    ("FRA", "파리", 2.3522, 48.8566), ("FRA", "니스", 7.2620, 43.7102), ("FRA", "리옹", 4.8357, 45.7640),
    ("ESP", "바르셀로나", 2.1734, 41.3851), ("ESP", "마드리드", -3.7038, 40.4168),
    ("ITA", "로마", 12.4964, 41.9028), ("ITA", "밀라노", 9.1900, 45.4642), ("ITA", "베네치아", 12.3155, 45.4408),
    ("ITA", "피렌체", 11.2558, 43.7696),
    ("DEU", "베를린", 13.4050, 52.5200), ("DEU", "뮌헨", 11.5820, 48.1351), ("DEU", "프랑크푸르트", 8.6821, 50.1109),
    ("CHE", "인터라켄", 7.8632, 46.6863), ("CHE", "취리히", 8.5417, 47.3769), ("CHE", "루체른", 8.3093, 47.0502),
    ("AUT", "빈", 16.3738, 48.2082), ("NLD", "암스테르담", 4.9041, 52.3676), ("CZE", "프라하", 14.4378, 50.0755),
    ("HUN", "부다페스트", 19.0402, 47.4979), ("GRC", "아테네", 23.7275, 37.9838), ("GRC", "산토리니", 25.4615, 36.3932),
    ("TUR", "이스탄불", 28.9784, 41.0082), ("ARE", "두바이", 55.2708, 25.2048), ("ARE", "아부다비", 54.3773, 24.4539),
    ("EGY", "카이로", 31.2357, 30.0444),
    ("AUS", "시드니", 151.2093, -33.8688), ("AUS", "멜버른", 144.9631, -37.8136), ("AUS", "브리즈번", 153.0251, -27.4698),
    ("AUS", "골드코스트", 153.4000, -28.0167),
    ("NZL", "오클랜드", 174.7633, -36.8485), ("NZL", "퀸스타운", 168.6626, -45.0312),
    ("IND", "델리", 77.2090, 28.6139), ("IND", "뭄바이", 72.8777, 19.0760),
    ("BRA", "리우데자네이루", -43.1729, -22.9068), ("BRA", "상파울루", -46.6333, -23.5505),
    ("PER", "리마", -77.0428, -12.0464), ("PER", "쿠스코", -71.9675, -13.5320),
    ("ISL", "레이캬비크", -21.8174, 64.1466),
    ("FIN", "헬싱키", 24.9384, 60.1699), ("FIN", "로바니에미", 25.7294, 66.5039),
    ("SWE", "스톡홀름", 18.0686, 59.3293), ("NOR", "오슬로", 10.7522, 59.9139),
    ("DNK", "코펜하겐", 12.5683, 55.6761), ("HRV", "두브로브니크", 18.0944, 42.6507),
    ("MDV", "몰디브", 73.51, 4.18),
]

SLUG = {
    "도쿄": "tokyo", "오사카": "osaka", "교토": "kyoto", "후쿠오카": "fukuoka", "삿포로": "sapporo",
    "오키나와": "okinawa", "나고야": "nagoya", "히로시마": "hiroshima", "고베": "kobe", "요코하마": "yokohama",
    "가나자와": "kanazawa", "하코네": "hakone", "시모노세키": "shimonoseki", "가마쿠라": "kamakura",
    "베이징": "beijing", "상하이": "shanghai", "칭다오": "qingdao", "다롄": "dalian", "하얼빈": "harbin",
    "시안": "xian", "청두": "chengdu", "광저우": "guangzhou", "선전": "shenzhen",
    "타이베이": "taipei", "가오슝": "kaohsiung", "타이중": "taichung",
    "홍콩": "hongkong", "마카오": "macao",
    "방콕": "bangkok", "치앙마이": "chiangmai", "푸껫": "phuket",
    "다낭": "danang", "하노이": "hanoi", "호찌민": "hochiminh", "호이안": "hoian", "나트랑": "nhatrang",
    "세부": "cebu", "보라카이": "boracay", "마닐라": "manila", "클락": "clark",
    "싱가포르": "singapore", "쿠알라룸푸르": "kualalumpur", "코타키나발루": "kotakinabalu",
    "발리": "bali", "자카르타": "jakarta", "괌": "guam", "사이판": "saipan",
    "뉴욕": "newyork", "로스앤젤레스": "losangeles", "호놀룰루": "honolulu",
    "샌프란시스코": "sanfrancisco", "라스베거스": "lasvegas", "시카고": "chicago",
    "시애틀": "seattle", "워싱턴 D.C.": "washingtondc", "올랜도": "orlando", "보스턴": "boston",
    "샌디에이고": "sandiego", "밴쿠버": "vancouver", "토론토": "toronto", "칸쿤": "cancun",
    "런던": "london", "에든버러": "edinburgh", "파리": "paris", "니스": "nice", "리옹": "lyon",
    "바르셀로나": "barcelona", "마드리드": "madrid", "로마": "rome", "밀라노": "milan",
    "베네치아": "venice", "피렌체": "florence", "베를린": "berlin", "뮌헨": "munich",
    "프랑크푸르트": "frankfurt", "인터라켄": "interlaken", "취리히": "zurich", "루체른": "lucerne",
    "빈": "vienna", "암스테르담": "amsterdam", "프라하": "prague", "부다페스트": "budapest",
    "아테네": "athens", "산토리니": "santorini", "이스탄불": "istanbul", "두바이": "dubai",
    "아부다비": "abudhabi", "카이로": "cairo", "시드니": "sydney", "멜버른": "melbourne",
    "브리즈번": "brisbane", "골드코스트": "goldcoast", "오클랜드": "auckland", "퀸스타운": "queenstown",
    "델리": "delhi", "뭄바이": "mumbai", "리우데자네이루": "rio", "상파울루": "saopaulo",
    "리마": "lima", "쿠스코": "cusco", "레이캬비크": "reykjavik", "헬싱키": "helsinki",
    "로바니에미": "rovaniemi", "스톡홀름": "stockholm", "오슬로": "oslo", "코펜하겐": "copenhagen",
    "두브로브니크": "dubrovnik", "몰디브": "maldives",
}
catalog = []
for code, name, lon, lat in CATALOG_RAW:
    if code not in countries:
        print("WARN missing country", code, name)
    slug = SLUG.get(name) or re.sub(r"[^a-z0-9]+", "", name.lower()) or str(len(catalog))
    catalog.append({
        "id": "r:%s:%s" % (code, slug), "c": code, "name": name,
        "lon": lon, "lat": lat,
    })

countries_list = sorted(countries.values(), key=lambda x: x["n"])
for c in countries_list:
    c["f"] = flag_of(c["i2"])

geo = {
    "world": {"w": WB_W, "h": round(WB_H, 2), "latTop": WORLD_LAT_TOP, "latBot": WORLD_LAT_BOT, "centerLon": WORLD_CENTER_LON},
    "korea": {"w": K_W, "h": K_H, "lon0": round(klon0, 5), "lon1": round(klon1, 5), "lat0": round(klat0, 5), "lat1": round(klat1, 5),
              "cosm": round(kcos, 6), "scale": round(kscale, 6), "offX": round(koff_x, 4), "offY": round(koff_y, 4)},
    "countries": countries_list,
    "koreaRegions": sorted(korea_regions, key=lambda x: int(x["code"])),
    "koreaMunis": korea_munis,
    "catalog": catalog,
    "sources": {
        "world": "Natural Earth 1:50m Admin 0 Countries (public domain) — 동경 127.5° 중심 재투영",
        "korea": "southkorea/southkorea-maps kostat 2013 시·군·구 251개 경계 (통계청, simplified) — v1.2.0 구로 나뉜 시(서울·부산 등 광역시와 수원·성남·고양·용인·창원·청주·천안·전주·포항 등)는 구 경계를 합쳐 시·군 168개 단위로 합성 · 시·도 라벨은 폴리곤 안 시각적 가운데(pole of inaccessibility)",
    },
}

js = "/* 우리 가족 여행 기록 — 지도 데이터 (tools/make_geo_assets.py 로 생성) */\n"
js += "window.FT_GEO = " + json.dumps(geo, ensure_ascii=False, separators=(",", ":")) + ";\n"
open(os.path.join(ROOT, "js", "geo-data.js"), "w", encoding="utf-8").write(js)

for f in ("world-shapes.svg", "korea-shapes.svg"):
    print(f, os.path.getsize(os.path.join(OUT, f)))
print("geo-data.js", os.path.getsize(os.path.join(ROOT, "js", "geo-data.js")))
print("countries", len(countries_list), "korea", len(korea_regions), "muni", len(muni_polys), "catalog", len(catalog))
print("world paths", len(world_paths), "max seg dx %.1f" % segs_max_dx, "tears", tears)
print("korea bbox", round(klon0, 3), round(klon1, 3), round(klat0, 3), round(klat1, 3))
print("province codes", sorted(prov_rings.keys(), key=lambda c: int(c)), "rings", {k: len(v) for k, v in sorted(prov_rings.items())})
