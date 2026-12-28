# -*- coding: utf-8 -*-
"""우리 가족 여행 기록 v1.2.0 검증 — 로컬/라이브 공용 Playwright 테스트

사용:  python3 tools/verify_v120.py [BASE_URL] [OUT_DIR]
   BASE_URL 기본값 https://psy6742.github.io/family-travel/
   OUT_DIR  기본값 /workspace/downloads/family-travel-v120/live

검사 항목(v1.2.0 12건 + 좌측 상단 로고 교체):
  · 폰 390×844: 피치 크림 토큰 · MapoPeacefull 글꼴 · 새 로고/아이콘 · 일정 탭 1줄 유지
  · 사진 설정 시트: flex/스크롤/× 고정 · 확인 창이 시트 위(z 130>85) · 실제 삭제 성공(Esc 사이도 포함) · 짧은 화면 스크롤
  · 일정 지도(폰): 날짜 탭만 · 한 줄 [번호][이모지][시간][장소명] · 구글맵/주소 제거 · ‹ › 넘기기 + 핀 가운데 정렬
  · 아이 모드(1180×820): 🧭 일정 제목 줄 오른쪽 끝 · 좌측 상단 로고 · 원본 사진 직접 표시(드라이브 mock) · 지도 제목 🧭 일정/날짜 탭만/한 줄/넘기기
  · 추억 지도: 시·군 168개 단위 · 구 합침(서울 등) · 수원시만 색칠 · 충북 라벨이 충북 안 가운데(테두리 여유)
  · photos.js AI 호출 0 · sw.js v1.2.0 접두사 정리 + 글꼴 URL 캐시 · 콘솔/페이지 오류 0 · 4xx/5xx 0
"""
import asyncio, json, os, re, sys
from playwright.async_api import async_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'https://psy6742.github.io/family-travel/'
if not BASE.endswith('/'):
    BASE += '/'
OUT = sys.argv[2] if len(sys.argv) > 2 else '/workspace/downloads/family-travel-v120/live'
os.makedirs(OUT, exist_ok=True)

results = []
def ok(name, cond, extra=''):
    results.append((bool(cond), name, str(extra)))
    print(('PASS ' if cond else 'FAIL ') + name + ((' — ' + str(extra)) if extra != '' else ''))
    return bool(cond)

PNG_1PX = 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAFElEQVR4nGP8z8Dwn4EIwESMolGFlCkEAI2sAgH6f6Z8AAAAAElFTkSuQmCC'
ICON_FONT = "const e=document.createElement('i');e.style.cssText='position:fixed;left:-9999px;top:0;font-style:normal';document.body.appendChild(e);return e;"

async def mark_font(pg):
    return await pg.evaluate("""() => {
      const i = document.createElement('i'); i.style.cssText='position:fixed;left:-9999px;top:0;font:400 16px MapoPeacefull, monospace;white-space:nowrap';
      i.textContent='우리 가족 여행 기록 12345'; document.body.appendChild(i);
      const wM = i.getBoundingClientRect().width;
      i.style.fontFamily = 'monospace'; const wX = i.getBoundingClientRect().width;
      document.body.removeChild(i); return {wM, wX};
    }""")

async def run_phone(b, shots):
    tag = 'phone'
    errs = []
    ctx = await b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2)
    pg = await ctx.new_page()
    pg.on('console', lambda m: errs.append('console.error: ' + m.text) if m.type == 'error' else None)
    pg.on('pageerror', lambda e: errs.append('pageerror: ' + str(e)))
    pg.on('response', lambda r: errs.append('http ' + str(r.status) + ' ' + r.url) if r.status >= 400 else None)
    resp = await pg.goto(BASE, wait_until='networkidle')
    ok('폰: HTTP 200', resp.status == 200, resp.status)
    await pg.evaluate('document.fonts.ready'); await pg.wait_for_timeout(400)

    # ── 글꼴 (MapoPeacefull 실제 로드)
    f = await pg.evaluate("() => ({check: document.fonts.check('16px MapoPeacefull'), loaded: [...document.fonts].filter(x=>x.family.includes('MapoPeacefull')).map(x=>x.status), body: getComputedStyle(document.body).fontFamily})")
    ok('폰: MapoPeacefull 글꼴 로드', f['check'] and 'loaded' in f['loaded'], f)
    ok('폰: 본문 글꼴 MapoPeacefull', f['body'].split(',')[0].strip().strip('"').strip("'") == 'MapoPeacefull', f['body'][:40])
    fm = await mark_font(pg)
    ok('폰: MapoPeacefull 이 대체 글꼴과 다른 폭', abs(fm['wM'] - fm['wX']) > 1, fm)

    # ── 테마 토큰 · meta
    th = await pg.evaluate("""() => { const cs=getComputedStyle(document.documentElement); const g=(k)=>cs.getPropertyValue(k).trim().toUpperCase();
      return {bg:g('--bg'), card:g('--card'), main:g('--main'), deep:g('--deep'), soft:g('--soft'), tab:g('--tab-bg'), bodyBg:getComputedStyle(document.body).backgroundColor, meta:(document.querySelector('meta[name=theme-color]')||{}).content}; }""")
    ok('폰: 피치 크림 토큰', th['bg'] == '#FFF9F5' and th['main'] == '#C25A3D' and th['deep'] == '#9E4730' and th['soft'] == '#FCECE6' and th['tab'] == '#F8E7E0', th)
    ok('폰: theme-color 피치', th['meta'] == '#F8E7E0', th['meta'])
    man = await (await pg.request.get(BASE + 'manifest.json')).json()
    ok('manifest: 피치 색 · 새 아이콘', man.get('theme_color') == '#F8E7E0' and man.get('background_color') == '#FFF9F5' and any('icon-512.png' in x['src'] for x in man.get('icons', [])), man.get('theme_color'))

    # ── 헤더 로고 = 새 앱 아이콘
    lg = await pg.evaluate("""() => { const img=document.querySelector('.ph-head .logo img'); if(!img) return null; const r=img.getBoundingClientRect(); return {src: img.getAttribute('src'), nw: img.naturalWidth, nh: img.naturalHeight, w:+r.width.toFixed(1), h:+r.height.toFixed(1)}; }""")
    ok('폰: 좌측 상단 로고 = 새 아이콘(icon-192)', lg and lg['src'] == 'icons/icon-192.png' and lg['nw'] == 192 and abs(lg['w'] - 38) < 1.5, lg)
    ic = await pg.evaluate("""async () => { const out={}; for (const [k,sel,size] of [['192','icons/icon-192.png',192],['512','icons/icon-512.png',512],['apple','icons/apple-touch-icon.png',180],['fav','icons/favicon-32.png',32]]) { const im=new Image(); await new Promise((res)=>{ im.onload=res; im.onerror=res; im.src=sel+'?t='+Date.now(); }); out[k]={nw:im.naturalWidth,nh:im.naturalHeight,ok:im.naturalWidth===size&&im.naturalHeight===size}; } return out; }""")
    ok('아이콘 4종 크기(512·192·180·32) 정상', all(v['ok'] for v in ic.values()), ic)

    # 데모 여행 시작 → 1/5
    await pg.evaluate("FT.Store.setActive('demo')"); await pg.wait_for_timeout(600)
    await pg.click('[data-act="tab"][data-tab="route"]'); await pg.wait_for_timeout(200)
    await pg.click('[data-act="pick-day"][data-date="2027-01-05"]'); await pg.wait_for_timeout(500)

    # ── 피치 크림 활성 탭 · 1줄 유지
    look = await pg.evaluate("""() => { const on=document.querySelector('.tab.on'); const cs=getComputedStyle(on); const q=[...document.querySelectorAll('.quickbar .qbtn')].map(e=>({h:+e.getBoundingClientRect().height.toFixed(1), sw:e.scrollWidth, cw:e.clientWidth, txt:e.textContent.trim()})); const h3=[...document.querySelectorAll('.icard h3')].slice(0,4).map(e=>({h:+e.getBoundingClientRect().height.toFixed(1), sw:e.scrollWidth, cw:e.clientWidth})); const tabs=[...document.querySelectorAll('.tab')].map(e=>+e.getBoundingClientRect().height.toFixed(1)); const chips=[...document.querySelectorAll('.dchip')].map(e=>({h:+e.getBoundingClientRect().height.toFixed(1), sw:e.scrollWidth, cw:e.clientWidth})); return {viBg:cs.backgroundImage, viColor:cs.color, q, h3, tabs, chips, hs: document.documentElement.scrollWidth, iw: innerWidth}; }""")
    ok('폰: 활성 탭 피치 그라데이션', 'rgb(213, 113, 79)' in look['viBg'] and 'rgb(158, 71, 48)' in look['viBg'], look['viBg'][:60])
    ok('폰: 빠른 바 4버튼 1줄·넘침 0', len(look['q']) == 4 and all(x['h'] == 42 and x['sw'] <= x['cw'] + 1 for x in look['q']), look['q'])
    ok('폰: 탭 4개 높이 38 · 날짜 칩 47', all(h == 38 for h in look['tabs']) and all(c['h'] == 47 and c['sw'] <= c['cw'] + 1 for c in look['chips']), look['tabs'])
    ok('폰: 일정 카드 제목 1줄(24px)', all(h['h'] == 24 for h in look['h3']), look['h3'])
    ok('폰: 가로 넘침 없음', look['hs'] <= look['iw'] + 1, (look['hs'], look['iw']))
    if shots:
        await pg.screenshot(path=OUT + '/01-phone-adult-schedule-peach-font.png')

    # ── 사진 설정 시트
    t0 = await pg.evaluate("() => { const t=FT.Store.currentTrip(); const it=t.itinerary.find(x=>x.date==='2027-01-05'); return {item:it.id, photos:it.photoIds.slice(), total:Object.keys(t.photos).length}; }")
    await pg.click('.icard .thumb'); await pg.wait_for_timeout(450)
    ms = await pg.evaluate("""() => { const sh=document.querySelector('.photo-sheet'); if(!sh) return null; const r=sh.getBoundingClientRect(); const cs=getComputedStyle(sh); const head=sh.querySelector('.m-head'); const body=sh.querySelector('.m-body'); const close=sh.querySelector('.m-close'); const cr=close.getBoundingClientRect(); const hit=document.elementFromPoint(cr.left+cr.width/2, cr.top+cr.height/2);
      return {display:cs.display, dir:cs.flexDirection, maxH:cs.maxHeight, top:+r.top.toFixed(1), h:+r.height.toFixed(1), vh:innerHeight, headTop:+head.getBoundingClientRect().top.toFixed(1), closeVisible: hit===close||close.contains(hit), ov: body?getComputedStyle(body).overflowY:null, z:+cs.zIndex}; }""")
    ok('폰: 사진 시트 flex column · max-height 92dvh', ms and ms['display'] == 'flex' and ms['dir'] == 'column' and abs(float(ms['maxH'].replace('px','')) - ms['vh'] * 0.92) <= 1.5, ms)
    ok('폰: 사진 시트 ≤ 92dvh · × 닫기 보임', ms and ms['h'] <= ms['vh'] * 0.92 + 1 and ms['closeVisible'] and ms['headTop'] >= ms['top'], ms and (ms['h'], ms['vh']))
    ok('폰: 사진 본문만 스크롤', ms and ms['ov'] == 'auto', ms and ms['ov'])

    # 확인 창이 시트 위
    await pg.click('[data-pm="del"]'); await pg.wait_for_timeout(400)
    z = await pg.evaluate("""() => { const mb=document.querySelector('.modal-backdrop'); const ps=document.querySelector('.photo-sheet'); if(!mb||!ps) return null; const btn=mb.querySelector('[data-r=ok]'); const r=btn.getBoundingClientRect(); const hit=document.elementFromPoint(r.left+r.width/2, r.top+r.height/2);
      return {mbz:+getComputedStyle(mb).zIndex, psz:+getComputedStyle(ps).zIndex, hitOk: hit===btn||btn.contains(hit), okText: btn.textContent, inView: r.top>=0 && r.bottom<=innerHeight}; }""")
    ok('폰: 확인 창이 사진 시트보다 위(z 130>85)', z and z['mbz'] > z['psz'] and z['hitOk'] and z['inView'], z)
    if shots:
        await pg.screenshot(path=OUT + '/02-phone-photo-sheet-confirm-above.png')
    await pg.click('.modal-backdrop [data-r="ok"]'); await pg.wait_for_timeout(800)
    t1 = await pg.evaluate("() => { const t=FT.Store.currentTrip(); const it=t.itinerary.find(x=>x.date==='2027-01-05'); return {total:Object.keys(t.photos).length, has:!!t.photos['ph-demo-1-1'], photos:it.photoIds.slice(), modal: FT.PhotoModal.isOpen(), badge:document.querySelector('.photo-sheet .m-badge.tr') ? document.querySelector('.photo-sheet .m-badge.tr').textContent : null}; }")
    ok('폰: 지우기 확인 → 실제 삭제 성공(사진 -1)', t1['total'] == t0['total'] - 1 and not t1['has'] and t0['photos'][0] not in t1['photos'], (t0['total'], t1['total']))
    ok('폰: 삭제 후 다음 사진으로 넘어감(1/3)', t1['modal'] and '1/3' in (t1['badge'] or ''), t1['badge'])

    # 확인 창 떠 있는 사이 사진 시트가 닫혀도(Esc) 지우기 계속
    await pg.click('[data-pm="del"]'); await pg.wait_for_timeout(300)
    await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
    mid = await pg.evaluate("() => ({photoOpen: FT.PhotoModal.isOpen(), backdrops: document.querySelectorAll('.modal-backdrop').length})")
    ok('폰: Esc 로 사진 시트가 먼저 닫혀도 확인 창은 남음', (not mid['photoOpen']) and mid['backdrops'] == 1, mid)
    await pg.click('.modal-backdrop [data-r="ok"]'); await pg.wait_for_timeout(800)
    t2 = await pg.evaluate("() => { const t=FT.Store.currentTrip(); return {total:Object.keys(t.photos).length}; }")
    ok('폰: 시트가 닫힌 뒤에도 지우기 완료(사진 -1)', t2['total'] == t1['total'] - 1, (t1['total'], t2['total']))

    # 짧은 화면(390×560) 에서 본문 스크롤 · × 유지
    pg2 = await ctx.new_page()
    await pg2.set_viewport_size({'width': 390, 'height': 560})
    await pg2.goto(BASE, wait_until='networkidle'); await pg2.evaluate('document.fonts.ready'); await pg2.wait_for_timeout(300)
    await pg2.evaluate("() => { FT.Store.setActive('demo'); }"); await pg2.wait_for_timeout(500)
    await pg2.click('[data-act="pick-day"][data-date="2027-01-06"]'); await pg2.wait_for_timeout(400)
    if await pg2.locator('.icard .thumb').count():
        await pg2.click('.icard .thumb'); await pg2.wait_for_timeout(400)
        sc = await pg2.evaluate("""() => { const sh=document.querySelector('.photo-sheet'); const body=sh.querySelector('.m-body'); const r=sh.getBoundingClientRect(); const before=body.scrollTop; body.scrollTop = body.scrollHeight; const cr=sh.querySelector('.m-close').getBoundingClientRect(); return {sh:body.scrollHeight, ch:body.clientHeight, scrollable: body.scrollHeight > body.clientHeight + 2, moved: body.scrollTop > before, sheetH:+r.height.toFixed(1), vh:innerHeight, closeIn: cr.top >= r.top && cr.bottom <= r.bottom && cr.top >= 0}; }""")
        ok('폰(390×560): 사진 본문 스크롤 가능 · × 고정', sc['scrollable'] and sc['moved'] and sc['sheetH'] <= sc['vh'] * 0.92 + 1 and sc['closeIn'], sc)
        await pg2.close()
    else:
        ok('폰(390×560): 사진 본문 스크롤 가능 · × 고정', False, 'no thumb')
        await pg2.close()

    await pg.keyboard.press('Escape') if await pg.locator('.photo-sheet').count() else None
    if await pg.locator('.photo-sheet').count():
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200)

    # ── 일정 지도 (어른 폰)
    await pg.click('[data-act="open-map"]'); await pg.wait_for_timeout(1600)
    mp = await pg.evaluate("""() => { const sh=document.getElementById('ftmSheet'); const nav=document.querySelector('.ps-nav'); const nl=document.querySelector('.ps-nline');
      const m=document.querySelector('.ps-mk.sel'); const mw=document.querySelector('.ps-mapwrap').getBoundingClientRect(); const sr=sh.getBoundingClientRect();
      const links=sh.querySelectorAll('a, .btn, .gm').length; const txt=sh.textContent;
      const gl=[...document.querySelectorAll('#ftmDatesBar .dchip')].map(c=>c.textContent.trim());
      return {seg: document.querySelectorAll('.ps-seg').length, title: document.querySelector('.ps-title').textContent.trim(), gl, links, hasAddr:!!sh.querySelector('.ps-addr'), txt: txt.slice(0,80),
        navH: nav? +nav.getBoundingClientRect().height.toFixed(1):0, nlineH: nl? +nl.getBoundingClientRect().height.toFixed(1):0, badge:document.querySelector('.ps-numbadge').textContent, time:document.querySelector('.ps-timepill')?document.querySelector('.ps-timepill').textContent:'', place:document.querySelector('.ps-place').textContent, pos:document.querySelector('.ps-posnum').textContent,
        edit: !!document.querySelector('.ps-editico'), prev: !!document.querySelector('.ps-navbtn.prev'), next: !!document.querySelector('.ps-navbtn.next'),
        sheetH:+sr.height.toFixed(1), pins:[...document.querySelectorAll('.ps-pin')].map(p=>p.textContent.trim()), viewText: document.querySelector('.ps-head').textContent.includes('오늘 동선')||document.querySelector('.ps-head').textContent.includes('전체')}; }""")
    ok('폰 지도: 보기 탭(오늘 동선·전체) 제거 · 날짜 탭만', mp['seg'] == 0 and not mp['viewText'] and mp['gl'][1].startswith('1/5') and mp['gl'][1].endswith('화') and not any('오늘 동선' in g or g == '전체' for g in mp['gl']), mp['gl'][:4])
    ok('폰 지도: 기본 날짜 = 고른 날(1/5) · 5곳', '1/5' in await pg.locator('#ftmCount').inner_text() and '5곳' in await pg.locator('#ftmCount').inner_text(), await pg.locator('#ftmCount').inner_text())
    ok('폰 지도: 하단 카드 한 줄 슬림(번호·시간·장소)', mp['nlineH'] <= 40 and mp['badge'] == '1' and mp['time'] == '11:05' and mp['place'] == '나리타공항 도착' and mp['pos'] == '1/5', mp)
    ok('폰 지도: 하단 카드 구글맵 버튼·주소 없음', mp['links'] == 0 and not mp['hasAddr'] and '지도에서 직접' not in mp['txt'] and '주소' not in mp['txt'], (mp['links'], mp['hasAddr']))
    ok('폰 지도: ‹ › 넘기기 · ✎ 위치 수정 유지', mp['prev'] and mp['next'] and mp['edit'], (mp['prev'], mp['next'], mp['edit']))
    ok('폰 지도: 시트 높이 슬림(≤100px)', mp['sheetH'] <= 100, mp['sheetH'])
    if shots:
        await pg.screenshot(path=OUT + '/03-phone-travel-map-slim-nav.png')
    await pg.click('.ps-navbtn.next'); await pg.wait_for_timeout(500)
    st = await pg.evaluate("""() => { const sel=document.querySelector('.ps-mk.sel'); const mw=document.querySelector('.ps-mapwrap').getBoundingClientRect(); const sr=document.getElementById('ftmSheet').getBoundingClientRect();
      let lx=null, ly=null; if (sel) { const r=sel.getBoundingClientRect(); lx = r.left + 23; ly = r.top + 52; }
      const expX = mw.left + mw.width/2, expY = mw.top + (mw.height - sr.height)/2;
      return {badge:document.querySelector('.ps-numbadge').textContent, place:document.querySelector('.ps-place').textContent, time:document.querySelector('.ps-timepill')?document.querySelector('.ps-timepill').textContent:'', pos:document.querySelector('.ps-posnum').textContent, selPin: sel?sel.querySelector('.ps-pin').textContent.trim():null, lx, ly, expX:+expX.toFixed(1), expY:+expY.toFixed(1), dx: lx!=null? +(lx-expX).toFixed(1): null, dy: ly!=null? +(ly-expY).toFixed(1): null}; }""")
    ok('폰 지도 ›: 2번 핀 선택·번호 배지 2·장소 갱신', st['badge'] == '2' and st['selPin'] == '2' and st['place'] == '호텔 체크인 (Kaigan)' and st['pos'] == '2/5', (st['badge'], st['place'], st['pos']))
    ok('폰 지도 ›: 핀을 지도 보이는 영역 한가운데로', st['dx'] is not None and abs(st['dx']) <= 8 and abs(st['dy']) <= 10, (st['dx'], st['dy']))
    await pg.click('.ps-navbtn.prev'); await pg.wait_for_timeout(400)
    pv = await pg.evaluate("() => ({badge:document.querySelector('.ps-numbadge').textContent, pos:document.querySelector('.ps-posnum').textContent})")
    ok('폰 지도 ‹: 이전 핀으로 돌아감', pv['badge'] == '1' and pv['pos'] == '1/5', pv)
    await pg.click('#ftmDatesBar .dchip[data-ftm-day="2027-01-07"]'); await pg.wait_for_timeout(1200)
    d7 = await pg.evaluate("() => ({cnt: document.getElementById('ftmCount').textContent, badge:document.querySelector('.ps-numbadge').textContent, place:document.querySelector('.ps-place').textContent, pos:document.querySelector('.ps-posnum').textContent, pins:[...document.querySelectorAll('.ps-pin')].map(p=>p.textContent.trim())})")
    ok('폰 지도: 날짜 탭 1/7 → 그날 동선만', '1/7' in d7['cnt'] and d7['pos'].endswith('/5') and d7['pins'].count('1') == 1, d7)
    await pg.keyboard.press('Escape'); await pg.wait_for_timeout(250)
    ok('폰 지도: Esc 닫힘', await pg.locator('#ftTravelMap').count() == 0)

    # ── photos.js AI 호출 0 · sw.js 정적 검사
    pj = await (await pg.request.get(BASE + 'js/photos.js')).text()
    ai_hits = len(re.findall(r'gemini|generativelanguage|googleapis\.com/v1beta|openai|anthropic', pj, re.I))
    ok('photos.js: AI 호출 0', ai_hits == 0, ai_hits)
    sw = await (await pg.request.get(BASE + 'sw.js')).text()
    ok('sw.js: CACHE family-travel-v1.2.0', "const CACHE = 'family-travel-v1.2.0'" in sw)
    ok('sw.js: family-travel- 접두사만 삭제', "k.startsWith('family-travel-')" in sw and 'caches.keys()' in sw)
    ok('sw.js: 새 아이콘·글꼴·favicon 프리캐시', all(x in sw for x in ['./icons/icon-192.png', './icons/favicon-32.png', './assets/fonts/MapoPeacefullA.woff', 'MapoPeacefullA.woff']))
    ok('sw.js: 글꼴 CDN URL 캐시 처리', 'FONT_URLS' in sw and 'caches.open(CACHE).then((c) => c.match(req.url))' in sw)
    ok('sw.js: 구 Gowun Dodum 제거', 'GowunDodum' not in sw)

    ok('폰: 콘솔/페이지/HTTP 오류 0', len(errs) == 0, errs[:6])
    await ctx.close()

async def run_ipad(b, shots):
    errs = []
    ctx = await b.new_context(viewport={'width': 1180, 'height': 820}, device_scale_factor=2)
    pg = await ctx.new_page()
    pg.on('console', lambda m: errs.append('console.error: ' + m.text) if m.type == 'error' else None)
    pg.on('pageerror', lambda e: errs.append('pageerror: ' + str(e)))
    pg.on('response', lambda r: errs.append('http ' + str(r.status) + ' ' + r.url) if r.status >= 400 else None)
    resp = await pg.goto(BASE, wait_until='networkidle')
    ok('아이패드: HTTP 200', resp.status == 200, resp.status)
    await pg.evaluate('document.fonts.ready'); await pg.wait_for_timeout(400)
    await pg.evaluate("() => { FT.Store.setActive('demo'); FT.App.ui.day='2027-01-05'; FT.App.setMode('kid'); }")
    await pg.wait_for_timeout(900)

    lg = await pg.evaluate("""() => { const img=document.querySelector('.pad-head .logo img'); if(!img) return null; const r=img.getBoundingClientRect(); return {src:img.getAttribute('src'), nw:img.naturalWidth, w:+r.width.toFixed(1), h:+r.height.toFixed(1)}; }""")
    ok('아이패드: 좌측 상단 로고 = 새 아이콘(44×44)', lg and lg['src'] == 'icons/icon-192.png' and lg['nw'] == 192 and abs(lg['w'] - 44) < 1.5 and abs(lg['h'] - 44) < 1.5, lg)

    # ── 제목 줄 오른쪽 끝 🧭 일정
    kc = await pg.evaluate("""() => { const head=document.querySelector('.kv11-card .kc-head'); const btn=head && head.querySelector('.kv11-schedmap'); if(!btn) return null; const hr=head.getBoundingClientRect(), br=btn.getBoundingClientRect(); const h3=head.querySelector('h3').getBoundingClientRect(); const foot=document.querySelector('.kv11-foot');
      const footKids=[...foot.children].map(e=>e.className); const footMap=!!foot.querySelector('.kv11-schedmap');
      return {inHead:true, rightGap:+(hr.right-br.right).toFixed(1), centerDiff:+Math.abs((br.top+br.height/2)-(hr.top+hr.height/2)).toFixed(1), afterTitle: br.left >= h3.right - 1, btnH:+br.height.toFixed(1), footKids, footMap, footCount: foot.children.length, text: btn.textContent.trim()}; }""")
    ok('아이패드: 🧭 일정 버튼이 제목 줄 오른쪽 끝', kc and kc['text'] == '🧭일정' and kc['rightGap'] <= 2 and kc['centerDiff'] <= 2 and kc['afterTitle'], kc)
    ok('아이패드: 아래 사진 줄은 대표 사진 고르기 + 📷 버튼만', kc and not kc['footMap'] and kc['footCount'] == 2 and 'kc-pick' in kc['footKids'][0] and 'kc-btn' in kc['footKids'][1], kc and kc['footKids'])
    kb = await pg.evaluate("""() => { const r=document.querySelector('.kv11-card').getBoundingClientRect(); const head=document.querySelector('.kv11-card .kc-head').getBoundingClientRect(); const h3=document.querySelector('.kv11-card h3'); return {cardH:+r.height.toFixed(1), headH:+head.height.toFixed(1), h3Single: h3.getBoundingClientRect().height <= 40, scrollH: document.documentElement.scrollHeight, vh: innerHeight}; }""")
    ok('아이패드: 카드 한 화면 · 스크롤 0', kb['scrollH'] <= kb['vh'] + 1, kb)
    if shots:
        await pg.screenshot(path=OUT + '/04-ipad-kid-schedule-title-mapbtn.png')

    # ── 아이 모드 지도
    await pg.click('.kv11-card .kc-head .kv11-schedmap'); await pg.wait_for_timeout(1700)
    km = await pg.evaluate("""() => { const sh=document.getElementById('ftmSheet'); const nl=document.querySelector('.ps-nline'); const m=document.querySelector('.ps-mk.sel'); const mw=document.querySelector('.ps-mapwrap').getBoundingClientRect(); const sr=sh.getBoundingClientRect();
      return {kid:!!document.querySelector('.ps-app.is-kid'), title: document.querySelector('.ps-title').textContent.trim(), seg: document.querySelectorAll('.ps-seg').length, gl:[...document.querySelectorAll('#ftmDatesBar .dchip')].map(c=>c.textContent.trim()), links: sh.querySelectorAll('a,.btn,.gm').length, hasAddr: !!sh.querySelector('.ps-addr'),
        nlineH: nl? +nl.getBoundingClientRect().height.toFixed(1):0, badge:document.querySelector('.ps-numbadge').textContent, time:document.querySelector('.ps-timepill')?document.querySelector('.ps-timepill').textContent:'', place:document.querySelector('.ps-place').textContent, pos:document.querySelector('.ps-posnum').textContent, edit:!!document.querySelector('.ps-editico'), sheetW:+sr.width.toFixed(1), sheetH:+sr.height.toFixed(1), placeH:+document.querySelector('.ps-place').getBoundingClientRect().height.toFixed(1)}; }""")
    ok('아이패드 지도: 제목 🧭 일정 (아이 모드)', km['kid'] and km['title'] == '🧭일정', km['title'])
    ok('아이패드 지도: 날짜 탭만(📌 미정 없음) · 보기 탭 없음', km['seg'] == 0 and len(km['gl']) == 8 and not any('미정' in g for g in km['gl']), km['gl'])
    ok('아이패드 지도: 하단 카드 한 줄 슬림·큰 글씨', km['nlineH'] == 58 and km['placeH'] <= 40 and km['badge'] == '1' and km['time'] == '11:05' and km['place'] == '나리타공항 도착', (km['nlineH'], km['placeH'], km['place']))
    ok('아이패드 지도: 위치 수정·구글맵·주소 없음', (not km['edit']) and km['links'] == 0 and not km['hasAddr'])
    if shots:
        await pg.screenshot(path=OUT + '/05-ipad-kid-travel-map-slim.png')
    await pg.click('.ps-navbtn.next'); await pg.wait_for_timeout(500)
    ks = await pg.evaluate("""() => { const sel=document.querySelector('.ps-mk.sel'); const mw=document.querySelector('.ps-mapwrap').getBoundingClientRect(); const sr=document.getElementById('ftmSheet').getBoundingClientRect(); let lx=null, ly=null; if(sel){ const r=sel.getBoundingClientRect(); lx=r.left+30; ly=r.top+62; } const expX=mw.left+mw.width/2, expY=mw.top+(mw.height-sr.height)/2; return {badge:document.querySelector('.ps-numbadge').textContent, place:document.querySelector('.ps-place').textContent, pos:document.querySelector('.ps-posnum').textContent, dx: lx!=null?+(lx-expX).toFixed(1):null, dy: ly!=null?+(ly-expY).toFixed(1):null}; }""")
    ok('아이패드 지도 ›: 다음 핀 선택·번호 2·가운데 정렬', ks['badge'] == '2' and ks['place'] == '호텔 체크인 (Kaigan)' and ks['pos'] == '2/5' and ks['dx'] is not None and abs(ks['dx']) <= 10 and abs(ks['dy']) <= 12, ks)
    await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)

    # ── 추억 지도 (우리나라)
    await pg.click('.pad-tab[data-tab="map"]'); await pg.wait_for_timeout(500)
    await pg.click('[data-act="kid-mapview"][data-v="korea"]'); await pg.wait_for_timeout(1000)
    units = await pg.evaluate("""() => { const u=[...document.querySelectorAll('.kunit')]; const by={}; u.forEach(p=>{by[p.getAttribute('data-n')]=(by[p.getAttribute('data-n')]||0)+1});
      const prev=[...document.querySelectorAll('.kunit.vis-region')].map(p=>p.getAttribute('data-n'));
      const chung=[...document.querySelectorAll('.kv11-prov')].find(e=>e.textContent==='충북'); let chungInfo=null;
      if (chung) { const path=document.querySelector('.kprovb[data-p="33"]'); const r=chung.getBoundingClientRect(); const cx=r.left+r.width/2, cy=r.top+r.height/2; const svg=path.ownerSVGElement; const ctm=svg.getScreenCTM(); const pt=new DOMPoint(cx,cy).matrixTransform(ctm.inverse()); const inside=path.isPointInFill(pt);
        // 라벨 중심에서 상하좌우 10px(svg 10px) 떨어진 점이 모두 충북 안이면 경계에 붙지 않은 것
        let margin=0; for (const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1],[0.7,0.7],[-0.7,0.7],[0.7,-0.7],[-0.7,-0.7]]) { const q=new DOMPoint(cx+dx*10, cy+dy*10).matrixTransform(ctm.inverse()); if (path.isPointInFill(q)) margin++; }
        // 경북(37) 영역과의 거리 대충: 라벨 중심이 충북 안인지 + 경북 밖인지
        const gy=document.querySelector('.kprovb[data-p="37"]'); const inGyeong = gy ? gy.isPointInFill(pt) : null;
        chungInfo={inside, margin, inGyeong, x:+cx.toFixed(1), y:+cy.toFixed(1)}; }
      return {count:u.length, provb:document.querySelectorAll('.kprovb').length, oldKmuni:document.querySelectorAll('.kmuni').length, seoulPaths:by['서울'], suwon:by['수원시'], busan:by['부산'], js:by['제주시'], jsg:by['서귀포시'], prev, chungInfo}; }""")
    ok('우리나라 지도: 시·군 168개 단위 · 시·도 경계 17', units['count'] == 168 and units['provb'] == 17, (units['count'], units['provb']))
    ok('우리나라 지도: 구 경계선 제거(구 합침)', units['oldKmuni'] == 0 and units['seoulPaths'] == 1 and units['busan'] == 1 and units['suwon'] == 1, (units['oldKmuni'], units['seoulPaths'], units['busan'], units['suwon']))
    ok('우리나라 지도: 서울·부산·제주(예전 도 단위 기록) 색칠', '서울' in units['prev'] and '부산' in units['prev'] and '제주시' in units['prev'] and '서귀포시' in units['prev'], units['prev'])
    ok('충북 라벨: 충북 안 · 경계 여유 · 경북 아님', units['chungInfo'] and units['chungInfo']['inside'] and units['chungInfo']['margin'] == 8 and units['chungInfo']['inGyeong'] == False, units['chungInfo'])
    # 수원시 누르기 → 수원시만 추가로 색칠
    await pg.evaluate("() => document.querySelector('.kunit[data-r=\"31011\"]').dispatchEvent(new MouseEvent('click',{bubbles:true}))"); await pg.wait_for_timeout(600)
    vis = await pg.evaluate("() => ({vis:[...document.querySelectorAll('.kunit.vis-region')].map(p=>p.getAttribute('data-n')), visits: FT.Store.currentTrip().visits.regions, chips:[...document.querySelectorAll('.places .chip')].map(c=>c.textContent.trim())})")
    ok('우리나라 지도: 수원시만 눌러 색칠(시·군 단위)', '수원시' in vis['vis'] and 'kr:31011' in vis['visits'] and len(vis['vis']) == 5 and '수원시' in vis['chips'], vis)
    ok('우리나라 지도: 수원시 구 3개 경계 합침(한 덩어리)', units['suwon'] == 1)
    if shots:
        await pg.screenshot(path=OUT + '/06-ipad-korea-memory-map-units.png')
    # 관리 시트: 시·군 목록
    await pg.click('[data-act="manage-regions"]'); await pg.wait_for_timeout(500)
    await pg.evaluate("() => { const s=document.querySelector('#rmCountry'); if(s){ s.value='KOR'; s.dispatchEvent(new Event('change',{bubbles:true})); } }"); await pg.wait_for_timeout(400)
    rm = await pg.evaluate("() => { const s=document.querySelector('.sug.sug-scroll'); return {n: document.querySelectorAll('.sug.sug-scroll button').length, scroll: s? s.scrollHeight > s.clientHeight : false, h: s? +s.clientHeight.toFixed(1):0}; }")
    ok('지역 관리: 우리나라 시·군 목록(스크롤)', rm['n'] == 165 and rm['scroll'] and rm['h'] <= 200, rm)
    await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
    ok('아이패드: 콘솔/페이지/HTTP 오류 0', len(errs) == 0, errs[:6])
    await ctx.close()

    # ── 원본 사진 직접 표시 (드라이브 mock · 실제 여행 상태)
    errs2 = []
    ctx = await b.new_context(viewport={'width': 1180, 'height': 820}, device_scale_factor=2)
    pg = await ctx.new_page()
    pg.on('console', lambda m: errs2.append('console.error: ' + m.text) if m.type == 'error' else None)
    pg.on('pageerror', lambda e: errs2.append('pageerror: ' + str(e)))
    await pg.goto(BASE, wait_until='networkidle'); await pg.evaluate('document.fonts.ready'); await pg.wait_for_timeout(400)
    await pg.evaluate("""(png) => {
      FT.Store.setActive('real');
      const t=FT.Store.createTrip({title:'테스트 여행', start:'2027-01-05', end:'2027-01-06'});
      t.itinerary.push({id:'it-real-1', date:'2027-01-05', time:'10:00', place:'테스트 장소', memo:'x', emoji:'🏰', mapUrl:'', photoIds:['ph-real-1'], repPhotoId:'ph-real-1'});
      t.photos['ph-real-1']={id:'ph-real-1', w:8, h:8, kb:2, createdAt:Date.now(), driveFileId:'TESTFILE1', driveName:'orig.png', origKb:2500, name:'orig.png', demo:false};
      window.__calls=[];
      FT.Sync.isConfigured=()=>true;
      FT.Sync.getJson=async (body)=>{ window.__calls.push(body); return {dataBase64: png, mime:'image/png', name:'orig.png'}; };
      FT.App.ui.day='2027-01-05'; FT.App.setMode('kid');
    }""", PNG_1PX)
    await pg.wait_for_timeout(1500)
    warm = await pg.evaluate("""() => { const img=document.querySelector('.kc-photo img'); return {calls: window.__calls.map(c=>c.action+':'+c.fileId), src: img? img.src.slice(0,5):null, orig: img? img.getAttribute('data-orig'):null, badge: document.querySelector('.kc-rep')?document.querySelector('.kc-rep').textContent:null}; }""")
    ok('아이 모드 원본: 대표 사진이 드라이브 원본(blob)으로 표시', warm['src'] == 'blob:' and warm['orig'] == '1' and warm['badge'] == '📷 원본 사진' and warm['calls'] == ['photo_get:TESTFILE1'], warm)
    await pg.click('.kc-photo'); await pg.wait_for_timeout(700)
    kpm = await pg.evaluate("""() => { const sh=document.querySelector('.photo-sheet'); const img=sh?sh.querySelector('#pmImg'):null; const pr=sh?sh.querySelector('#pmOriginal'):null; return {kid: sh? sh.classList.contains('is-kid'):false, badge: sh? sh.querySelector('.m-badge.tl').textContent:null, primary: pr? pr.textContent:null, disabled: pr? pr.disabled:null, img: img? img.src.slice(0,5):null, sizes: sh? sh.querySelectorAll('.m-sizes').length:0, calls: window.__calls.length}; }""")
    ok('아이 모드 원본: 사진 창도 원본을 바로 표시(캐시 재사용)', kpm['kid'] and kpm['img'] == 'blob:' and '원본 그대로' in (kpm['badge'] or '') and kpm['primary'] and kpm['disabled'] and kpm['sizes'] == 0 and kpm['calls'] == 1, kpm)
    if shots:
        await pg.screenshot(path=OUT + '/07-ipad-kid-photo-original.png')
    await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)

    # 어른 폰 모드는 자동으로 원본을 받지 않는다 (가벼운 썸네일 유지 + 원본 보기 버튼)
    await pg.set_viewport_size({'width': 390, 'height': 844}); await pg.wait_for_timeout(300)
    await pg.evaluate("() => { FT.App.setMode('adult'); }"); await pg.wait_for_timeout(600)
    await pg.click('[data-act="pick-day"][data-date="2027-01-05"]'); await pg.wait_for_timeout(500)
    am = await pg.evaluate("() => ({calls: window.__calls.length, thumbs: document.querySelectorAll('.icard .thumb').length, card: !!document.querySelector('.icard')})")
    ok('어른 폰: 원본 자동 요청 없음(썸네일 유지)', am['calls'] == 1 and am['card'], am)
    if await pg.locator('.icard .thumb').count():
        await pg.click('.icard .thumb'); await pg.wait_for_timeout(500)
        await pg.click('#pmOriginal'); await pg.wait_for_timeout(700)
        ao = await pg.evaluate("() => { const sh=document.querySelector('.photo-sheet'); return {badge: sh.querySelector('.m-badge.tl').textContent, img: sh.querySelector('#pmImg').src.slice(0,5), calls: window.__calls.length, sizes: sh.querySelectorAll('.m-sizes').length}; }")
        ok('어른 폰: [원본 보기] 누르면 드라이브에서 잠깐 불러옴', ao['img'] == 'blob:' and '원본' in ao['badge'] and ao['calls'] == 2 and ao['sizes'] == 1, ao)
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200)
    ok('원본 mock: 콘솔/페이지 오류 0', len(errs2) == 0, errs2[:5])
    await ctx.close()

async def run_sw(b):
    """서비스 워커(로컬은 수동 등록 · 라이브는 앱이 등록) 캐시 검증"""
    ctx = await b.new_context(viewport={'width': 390, 'height': 844})
    pg = await ctx.new_page()
    await pg.goto(BASE, wait_until='networkidle')
    # 다른 앱 캐시가 지워지지 않는지 (접두사만 정리)
    await pg.evaluate("() => caches.open('boardgame-play-keep-test').then(c => c.put('/__keep__', new Response('x')))")
    registered = await pg.evaluate("""async () => {
      try { let reg = await navigator.serviceWorker.getRegistration(); if (!reg) reg = await navigator.serviceWorker.register('sw.js'); await navigator.serviceWorker.ready; return true; } catch (e) { return String(e); }
    }""")
    ok('SW: 등록 가능', registered is True, registered)
    if registered is True:
        # 새 SW 가 제어할 때까지 새로고침
        await pg.reload(wait_until='networkidle'); await pg.wait_for_timeout(1500)
        info = await pg.evaluate("""async () => { const keys = await caches.keys(); const c = await caches.open('family-travel-v1.2.0'); const reqs = (await c.keys()).map(r => r.url); return {keys, n: reqs.length, hasIcon: reqs.some(u=>u.endsWith('/icons/icon-192.png')), hasFav: reqs.some(u=>u.endsWith('/icons/favicon-32.png')), hasFont: reqs.some(u=>u.endsWith('/assets/fonts/MapoPeacefullA.woff')), hasCdn: reqs.some(u=>u.includes('cdn.jsdelivr.net') && u.endsWith('MapoPeacefullA.woff')), keep: keys.includes('boardgame-play-keep-test'), others: keys.filter(k=>k.startsWith('family-travel-'))}; }""")
        ok('SW: 캐시 family-travel-v1.2.0 존재 · 다른 앱 캐시 보존', 'family-travel-v1.2.0' in info['keys'] and info['keep'] and info['others'] == ['family-travel-v1.2.0'], info['keys'])
        ok('SW: 새 아이콘·favicon·로컬 글꼴 프리캐시', info['hasIcon'] and info['hasFav'] and info['hasFont'], info)
        ok('SW: 마포한아름 CDN URL 도 캐시', info['hasCdn'], info['hasCdn'])
        await pg.evaluate("() => caches.delete('boardgame-play-keep-test')")
        # 오프라인: 캐시로 앱 열림 · 마포한아름 글꼴(CDN URL 캐시 또는 로컬 사본) 로드
        await ctx.set_offline(True)
        try:
            await pg.reload(wait_until='domcontentloaded'); await pg.wait_for_timeout(1200)
            off = await pg.evaluate("() => ({title: document.title, font: document.fonts.check('16px MapoPeacefull'), loaded: [...document.fonts].filter(x=>x.family.includes('MapoPeacefull')&&x.status==='loaded').length, body: getComputedStyle(document.body).fontFamily.split(',')[0], shell: !!document.getElementById('shell') && document.getElementById('shell').children.length > 0})")
        except Exception as e:
            off = {'err': str(e)}
        ok('오프라인: 캐시로 앱 열림 · MapoPeacefull 로드', off.get('font') is True and off.get('loaded', 0) >= 1 and off.get('shell') is True, off)
        await ctx.set_offline(False)
    await ctx.close()

async def main():
    async with async_playwright() as p:
        env = dict(os.environ)
        libp = '/workspace/.local/browserlibs'
        if os.path.isdir(libp):
            env['LD_LIBRARY_PATH'] = libp + ((':' + env['LD_LIBRARY_PATH']) if env.get('LD_LIBRARY_PATH') else '')
        b = await p.chromium.launch(args=['--force-color-profile=srgb'], env=env)
        shots = '/live/' in OUT or 'live' in os.path.basename(OUT)
        await run_phone(b, shots)
        await run_ipad(b, shots)
        await run_sw(b)
        await b.close()
    good = sum(1 for r in results if r[0])
    print('\n=== RESULT %d / %d PASS ===' % (good, len(results)))
    fails = [r for r in results if not r[0]]
    for r in fails:
        print('FAILED:', r[1], '—', r[2])
    sys.exit(0 if not fails else 1)

if __name__ == '__main__':
    asyncio.run(main())
