# -*- coding: utf-8 -*-
"""우리 가족 여행 기록 — 인터랙티브 지도 SVG + js/geo-data.js 생성

입력(기존 시안 작업 자산):
  /workspace/_work/family-travel/assets/world.geojson              (Natural Earth 110m 국가)
  /workspace/_work/family-travel/assets/world50.geojson            (Natural Earth 50m — 동아시아 확대경)
  /workspace/_work/family-travel/assets/skorea_provinces_geo_simple.json (시·도 17개)

출력:
  assets/geo/world-shapes.svg   — 국가별 <path data-c="ISO3">, 색은 CSS 클래스(.vis-country 등)로
  assets/geo/lens-shapes.svg    — 동아시아 확대경(원형 clip), 국가별 data-c
  assets/geo/korea-shapes.svg   — 북한 배경 + 시·도별 <path data-r="코드">
  js/geo-data.js                — 나라·지역 카탈로그, 좌표(세계/확대경/우리나라), 투영 상수
"""
import json, math, os, re

SRC = "/workspace/_work/family-travel/assets"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "assets", "geo")
os.makedirs(OUT, exist_ok=True)

world = json.load(open(os.path.join(SRC, "world.geojson"), encoding="utf-8"))
world50 = json.load(open(os.path.join(SRC, "world50.geojson"), encoding="utf-8"))
korea = json.load(open(os.path.join(SRC, "skorea_provinces_geo_simple.json"), encoding="utf-8"))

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


# ---------------------------------------------------------------- projections
WB_W, WB_H = 1000.0, 1000.0 * 142.0 / 360.0  # 394.44
WORLD_LAT_TOP, WORLD_LAT_BOT = 84.0, -58.0


def world_project(lon, lat):
    x = (lon + 180.0) / 360.0 * WB_W
    latc = max(WORLD_LAT_BOT, min(WORLD_LAT_TOP, lat))
    y = (WORLD_LAT_TOP - latc) / (WORLD_LAT_TOP - WORLD_LAT_BOT) * WB_H
    return x, y


def ring_to_path(ring, proj, min_step=0.0):
    pts = []
    last = None
    for lon, lat in ring:
        p = proj(lon, lat)
        if last is None or abs(p[0] - last[0]) + abs(p[1] - last[1]) >= min_step:
            pts.append((round(p[0], 1), round(p[1], 1)))
            last = p
    if not pts:
        return ""
    return "M" + " ".join(f"{x},{y}" for x, y in pts) + "Z"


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


# ---------------------------------------------------------------- world svg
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
    ds = []
    for ring in rings_of(f["geometry"]):
        if max(lat for _, lat in ring) < WORLD_LAT_BOT:
            continue
        d = ring_to_path(ring, world_project)
        if d:
            ds.append(d)
    if ds:
        world_paths.append((code, " ".join(ds)))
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

svg = [
    f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {WB_W:.0f} {WB_H:.1f}" width="{WB_W:.0f}" height="{WB_H:.1f}" class="world-svg" role="img" aria-label="세계 지도">',
    f'<rect width="{WB_W:.0f}" height="{WB_H:.1f}" class="ocean"/>',
]
for code, d in world_paths:
    svg.append(f'<path data-c="{code}" d="{d}"/>')
svg.append("</svg>")
open(os.path.join(OUT, "world-shapes.svg"), "w", encoding="utf-8").write("\n".join(svg))

# ---------------------------------------------------------------- lens svg
LENS = 200.0
lon0, lon1 = 119.5, 148.5
lat0, lat1 = 29.0, 48.0
cosm = math.cos(math.radians(38.5))
span_x = (lon1 - lon0) * cosm
span_y = lat1 - lat0
scale = min(LENS / span_x, LENS / span_y)
off_x = (LENS - span_x * scale) / 2
off_y = (LENS - span_y * scale) / 2


def proj_lens(lon, lat):
    x = off_x + (lon - lon0) * cosm * scale
    y = off_y + (lat1 - lat) * scale
    return x, y


lens_paths = []
for f in world50["features"]:
    p = f["properties"]
    if p.get("ADMIN") == "Antarctica":
        continue
    ring_lons, ring_lats = [], []
    for ring in rings_of(f["geometry"]):
        ring_lons.extend(q[0] for q in ring)
        ring_lats.extend(q[1] for q in ring)
    if not ring_lons:
        continue
    if max(ring_lons) < lon0 - 3 or min(ring_lons) > lon1 + 3 or max(ring_lats) < lat0 - 3 or min(ring_lats) > lat1 + 3:
        continue
    code = country_code(p)
    ds = [ring_to_path(r, proj_lens) for r in rings_of(f["geometry"])]
    ds = [d for d in ds if d]
    if ds:
        lens_paths.append((code, " ".join(ds)))

svg = [
    f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {LENS:.0f} {LENS:.0f}" width="{LENS:.0f}" height="{LENS:.0f}" class="lens-svg" role="img" aria-label="동아시아 확대">',
    '<defs><clipPath id="lensClip"><circle cx="100" cy="100" r="100"/></clipPath></defs>',
    f'<rect width="{LENS:.0f}" height="{LENS:.0f}" class="ocean"/>',
    '<g clip-path="url(#lensClip)">',
]
for code, d in lens_paths:
    svg.append(f'<path data-c="{code}" d="{d}"/>')
svg.append("</g></svg>")
open(os.path.join(OUT, "lens-shapes.svg"), "w", encoding="utf-8").write("\n".join(svg))

# ---------------------------------------------------------------- korea svg
K_W, K_H = 520.0, 616.0
klon0, klon1 = 125.05, 130.95
klat0, klat1 = 33.10, 38.72
kcos = math.cos(math.radians(36.0))
k_span_x = (klon1 - klon0) * kcos
k_span_y = klat1 - klat0
kscale = min((K_W - 36) / k_span_x, (K_H - 36) / k_span_y)
koff_x = (K_W - k_span_x * kscale) / 2
koff_y = (K_H - k_span_y * kscale) / 2


def proj_k(lon, lat):
    return (koff_x + (lon - klon0) * kcos * kscale, koff_y + (klat1 - lat) * kscale)


nk = [f for f in world50["features"] if f["properties"].get("ADMIN") == "North Korea"][0]
nk_ds = [ring_to_path(r, proj_k) for r in rings_of(nk["geometry"])]
nk_ds = [d for d in nk_ds if d]

KOREA_SHORT = {
    "11": "서울", "21": "부산", "22": "대구", "23": "인천", "24": "광주", "25": "대전",
    "26": "울산", "29": "세종", "31": "경기", "32": "강원", "33": "충북", "34": "충남",
    "35": "전북", "36": "전남", "37": "경북", "38": "경남", "39": "제주",
}
KOREA_CENTER = {
    # 시·도별 대표 좌표(핀·라벨 위치)
    "11": (126.9780, 37.5665), "21": (129.0756, 35.1796), "22": (128.6014, 35.8714),
    "23": (126.7052, 37.4563), "24": (126.8526, 35.1595), "25": (127.3845, 36.3504),
    "26": (129.3114, 35.5384), "29": (127.2890, 36.4800), "31": (127.52, 37.10),
    "32": (128.15, 37.72), "33": (127.95, 36.72), "34": (126.72, 36.40),
    "35": (127.05, 35.72), "36": (126.62, 34.86), "37": (128.55, 36.55),
    "38": (128.02, 35.22), "39": (126.5312, 33.4996),
}
svg = [
    f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {K_W:.0f} {K_H:.0f}" width="{K_W:.0f}" height="{K_H:.0f}" class="korea-svg" role="img" aria-label="우리나라 지도">',
    '<defs><clipPath id="kClip"><rect x="0" y="0" width="520" height="616"/></clipPath></defs>',
    '<g clip-path="url(#kClip)">',
    f'<path class="nk" d="{" ".join(nk_ds)}"/>',
]
korea_regions = []
for f in korea["features"]:
    code = f["properties"]["code"]
    full = f["properties"]["name"]
    ds = [ring_to_path(r, proj_k) for r in rings_of(f["geometry"])]
    ds = [d for d in ds if d]
    svg.append(f'<path data-r="{code}" d="{" ".join(ds)}"/>')
    lon, lat = KOREA_CENTER[code]
    korea_regions.append({
        "id": "kr:" + code, "code": code, "c": "KOR",
        "name": KOREA_SHORT.get(code, full), "full": full,
        "lon": lon, "lat": lat,
    })
svg.append("</g></svg>")
open(os.path.join(OUT, "korea-shapes.svg"), "w", encoding="utf-8").write("\n".join(svg))


# ---------------------------------------------------------------- region catalog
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
    ("USA", "샌프란시스코", -122.4194, 37.7749), ("USA", "라스베이거스", -115.1398, 36.1699), ("USA", "시카고", -87.6298, 41.8781),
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
    "샌프란시스코": "sanfrancisco", "라스베이거스": "lasvegas", "시카고": "chicago",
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
        "id": f"r:{code}:{slug}", "c": code, "name": name,
        "lon": lon, "lat": lat,
    })

countries_list = sorted(countries.values(), key=lambda x: x["n"])
for c in countries_list:
    c["f"] = flag_of(c["i2"])

geo = {
    "world": {"w": WB_W, "h": round(WB_H, 2), "latTop": WORLD_LAT_TOP, "latBot": WORLD_LAT_BOT},
    "lens": {"size": LENS, "lon0": lon0, "lon1": lon1, "lat0": lat0, "lat1": lat1,
             "cosm": round(cosm, 6), "scale": round(scale, 6), "offX": round(off_x, 4), "offY": round(off_y, 4)},
    "korea": {"w": K_W, "h": K_H, "lon0": klon0, "lon1": klon1, "lat0": klat0, "lat1": klat1,
              "cosm": round(kcos, 6), "scale": round(kscale, 6), "offX": round(koff_x, 4), "offY": round(koff_y, 4)},
    "countries": countries_list,
    "koreaRegions": sorted(korea_regions, key=lambda x: int(x["code"])),
    "catalog": catalog,
}

js = "/* 우리 가족 여행 기록 — 지도 데이터 (tools/make_geo_assets.py 로 생성) */\n"
js += "window.FT_GEO = " + json.dumps(geo, ensure_ascii=False, separators=(",", ":")) + ";\n"
open(os.path.join(ROOT, "js", "geo-data.js"), "w", encoding="utf-8").write(js)

for f in ("world-shapes.svg", "lens-shapes.svg", "korea-shapes.svg"):
    print(f, os.path.getsize(os.path.join(OUT, f)))
print("geo-data.js", os.path.getsize(os.path.join(ROOT, "js", "geo-data.js")))
print("countries", len(countries_list), "korea", len(korea_regions), "catalog", len(catalog))
