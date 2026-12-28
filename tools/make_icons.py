# -*- coding: utf-8 -*-
"""우리 가족 여행 기록 v1.2.0 — 새 앱 아이콘(3번 · 비행기+지구) PNG 크기별 생성

원본: downloads/family-travel-icon-opt3.png (1024×1024, 서연 님이 고른 3번 안 — 사람 없음)
출력: icons/icon-512.png · icon-192.png · apple-touch-icon.png (180) · favicon-32.png
"""
import os, pathlib
from PIL import Image

ROOT = pathlib.Path(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = ROOT / "icons"
OUT.mkdir(exist_ok=True)
CANDIDATES = [
    ROOT.parent / "downloads" / "family-travel-icon-opt3.png",
    ROOT.parent / "attachments" / "2026-12-29" / "family-travel-icon-opt3.png",
]
SRC = next((p for p in CANDIDATES if p.exists()), None)
if SRC is None:
    raise SystemExit("원본 아이콘을 찾지 못했어요: downloads/family-travel-icon-opt3.png")

src = Image.open(SRC).convert("RGB")
for size, name in ((512, "icon-512.png"), (192, "icon-192.png"), (180, "apple-touch-icon.png"), (32, "favicon-32.png")):
    src.resize((size, size), Image.LANCZOS).save(OUT / name, optimize=True)
    print(name, size)
