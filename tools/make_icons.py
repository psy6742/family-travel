# -*- coding: utf-8 -*-
"""우리 가족 여행 기록 — 세이지 그린 종이비행기 PWA 아이콘 생성"""
import os, pathlib
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = ROOT / "icons"
OUT.mkdir(exist_ok=True)

HTML = """<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;padding:0;background:#4E7059}
.icon{position:relative;width:SIZEpx;height:SIZEpx;overflow:hidden;
  background:linear-gradient(150deg,#8FB29A 0%,#6E947A 52%,#4E7059 100%);
  display:grid;place-items:center}
.icon::before{content:"";position:absolute;inset:0;
  background-image:radial-gradient(rgba(255,255,255,.20) 1.5px, transparent 1.9px);
  background-size:9% 9%;opacity:.55}
.icon::after{content:"";position:absolute;left:-18%;top:-22%;width:80%;height:70%;border-radius:50%;
  background:radial-gradient(circle, rgba(255,255,255,.28) 0%, rgba(255,255,255,0) 70%)}
.plane{position:relative;width:64%;height:64%;filter:drop-shadow(0 5% 4% rgba(26,48,34,.28))}
</style></head><body>
<div class="icon"><svg class="plane" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
  <path d="M2.6 11.4 21.6 3.4c.5-.2 1 .3.8.8l-5 15.6c-.2.5-.8.6-1.1.2l-4.5-5.1-3.4 2.9c-.4.3-1 .1-1-.4V13.4L2.9 12.6c-.6-.2-.7-.9-.3-1.2Z" fill="#FFFDFB"/>
  <path d="M8.3 13.6 21.4 4.4" stroke="#CBE0D0" stroke-width="1.15" stroke-linecap="round"/>
  <circle cx="18.8" cy="6.4" r="1.15" fill="#6A9EC2"/>
</svg></div>
</body></html>"""

with sync_playwright() as p:
    b = p.chromium.launch()
    for size, name in ((512, "icon-512.png"), (192, "icon-192.png"), (180, "apple-touch-icon.png")):
        ctx = b.new_context(viewport={"width": size, "height": size}, device_scale_factor=1)
        pg = ctx.new_page()
        pg.set_content(HTML.replace("SIZE", str(size)))
        pg.locator(".icon").screenshot(path=str(OUT / name), omit_background=False)
        ctx.close()
    b.close()
for f in sorted(OUT.iterdir()):
    print(f.name, f.stat().st_size)
