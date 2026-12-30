# -*- coding: utf-8 -*-
"""우리 가족 여행 기록 v1.2.7 검증 — 로컬/라이브 공용 Playwright 테스트

사용:  python3 tools/verify_v127.py [BASE_URL|local] [OUT_DIR]
   BASE_URL 기본값 https://psy6742.github.io/family-travel/   ('local' 이면 로컬 서버 자동 기동)
   OUT_DIR  기본값 /workspace/downloads/family-travel-v127/live

검사 항목 (v1.2.7 — PDF 만들기 전 설정: 아이 이름 + 사진 고르기):
 1) 🧒 아이 이름 칸 (아이용·어른용 공통) — 넣으면 '○○의 생각'(민수의 생각) · 비우면 '아이의 생각'
    → 아이용 일기장 8쪽 · 아이용 1장 요약판 · 어른용 날짜별 PDF(생각 칸이 있는 날) 모두 · 기기 localStorage 유지
 2) 아이용 1장 요약판 대표 사진 직접 고르기 — 여행 전체 사진 썸네일 · 최대 4장(5장째는 안내하고 막힘)
    · 0장/2장/4장 그대로 반영 · 안 고르면 기존 자동 summaryPhotos(t,4) · 페이지 1장 유지
 3) 아이용·어른용 날짜별 사진 직접 고르기 — 날짜 아코디언마다 그날 사진 중 최대 4장(5장째 막힘)
    · 고른 장수 그대로(0장이면 안내 한 줄) · 안 고른 날은 기존 자동 4컷 · 페이지 넘침 0
 4) reload 뒤에도 이름·고른 사진 유지 · 페이지 넘침 0 · 인쇄 page.pdf 쪽수 그대로
 + 버전 family-travel-v1.2.7 · 파비콘 ?v=127 · 콘솔/pageerror/4xx 0 · 가족 사진 AI 전송 0 · 이름 내보내기/동기화 0
"""
import asyncio, json, os, re, sys, threading
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from urllib.parse import urlparse
from playwright.async_api import async_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'https://psy6742.github.io/family-travel/'
if BASE not in ('local', 'LOCAL', 'LOCAL/'):
    if not BASE.endswith('/'):
        BASE += '/'
OUT = sys.argv[2] if len(sys.argv) > 2 else '/workspace/downloads/family-travel-v127/live'
os.makedirs(OUT, exist_ok=True)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ICON_PNG = os.path.join(ROOT, 'icons', 'favicon-32.png')
FONT_WOFF = os.path.join(ROOT, 'assets', 'fonts', 'MapoPeacefullA.woff')

results = []
def ok(name, cond, extra=''):
    results.append((bool(cond), name, str(extra)))
    print(('PASS ' if cond else 'FAIL ') + name + ((' — ' + str(extra)) if extra != '' else ''), flush=True)
    return bool(cond)

NAME = '민수'
NAME_TITLE = '민수의 생각'


def seed_js(mode='adult'):
    return """() => {
      const st = FT.Demo.build(); st.currentTripId = st.trips[0].id;
      localStorage.setItem('ft_v1', JSON.stringify(st));
      localStorage.setItem('ft_settings_v1', JSON.stringify({mode:'%s', modeChosen:true, deviceId:'verify-v127', allowanceOn:true}));
      try { localStorage.removeItem('ft_pdf_prefs_v1'); } catch(e) {}
    }""" % mode


async def clear_toasts(pg):
    try:
        await pg.evaluate("const r=document.getElementById('toastRoot'); if(r) r.innerHTML='';")
    except Exception:
        pass


async def route_external(pg):
    """외부 요청은 테스트에서 고정 응답으로 바꾼다 — OSM 타일·글꼴 CDN 이 네트워크 사정에 흔들리지 않게 (요청 자체는 기록된다)."""
    icon = open(ICON_PNG, 'rb').read()
    font = open(FONT_WOFF, 'rb').read() if os.path.exists(FONT_WOFF) else b''
    async def nomi(route):
        await route.fulfill(status=200, content_type='application/json', body='[]')
    async def tile(route):
        await route.fulfill(status=200, content_type='image/png', body=icon)
    async def woff(route):
        await route.fulfill(status=200, content_type='font/woff', body=font)
    await pg.route(re.compile(r'nominatim\.openstreetmap\.org'), nomi)
    await pg.route(re.compile(r'tile\.openstreetmap\.org'), tile)
    await pg.route(re.compile(r'cdn\.jsdelivr\.net'), woff)


def collect(errs, pg, reqs=None):
    pg.on('console', lambda m: errs.append('console.error: ' + m.text) if m.type == 'error' else None)
    pg.on('pageerror', lambda e: errs.append('pageerror: ' + str(e)))
    pg.on('response', lambda r: errs.append('http ' + str(r.status) + ' ' + r.url) if r.status >= 400 else None)
    if reqs is not None:
        pg.on('request', lambda r: reqs.append(r.url))


async def wait_pdf_ready(pg, max_ms=12000):
    waited = 0
    js = """() => { const r=document.getElementById('printRoot'); if(!r || r.hidden) return {ok:false};
      const im=[...r.querySelectorAll('img')];
      return {ok: im.length > 0 && im.every(i => i.complete) && im.filter(i=>i.naturalWidth>0).length === im.length,
        imgs: im.length, good: im.filter(i=>i.complete && i.naturalWidth>0).length}; }"""
    while waited < max_ms:
        st = await pg.evaluate(js)
        if st.get('ok'):
            return st
        await pg.wait_for_timeout(250); waited += 250
    return await pg.evaluate(js)


async def open_choice(pg):
    await pg.evaluate("FT.PDF.openChoice(); 0")
    await pg.wait_for_timeout(300)


async def pick_choice(pg, kind):
    await pg.click('[data-pdf="%s"]' % kind)
    await pg.wait_for_timeout(350)


async def setup_state(pg):
    return await pg.evaluate("""() => {
      const s = document.querySelector('.sheet');
      if (!s) return null;
      const nameEl = s.querySelector('#pdfChildName');
      const sum = s.querySelector('#pdfPickSummary');
      const daysWrap = s.querySelector('#pdfPickDays');
      const st = { title: (s.querySelector('h2')||{}).textContent || '', kicker: (s.querySelector('.sheet-kicker')||{}).textContent || '',
        hasName: !!nameEl, name: nameEl ? nameEl.value : null,
        preview: (s.querySelector('#pdfNamePreview')||{}).textContent || '',
        note: (s.querySelector('.pdf-pick-note')||{}).textContent || '',
        goBtn: (s.querySelector('#pdfSetupGo')||{}).textContent || '', summary: null, days: null,
        printHidden: (() => { const r=document.getElementById('printRoot'); return !r || r.hidden; })() };
      if (sum) {
        const btns = [...sum.querySelectorAll('[data-pdf-pick]')];
        const grid = sum.querySelector('.pdf-pick-grid');
        st.summary = { count: sum.querySelector('#pdfSummaryCount').textContent.trim(), btns: btns.length,
          on: btns.filter(b=>b.getAttribute('aria-pressed')==='true').map(b=>b.getAttribute('data-pick-id')),
          msg: (sum.querySelector('#pdfSummaryMsg')||{}).textContent || '',
          cols: grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : 0 };
      }
      if (daysWrap) {
        const accs = [...daysWrap.querySelectorAll('.pdf-day-acc')];
        const one = (a) => { const btns=[...a.querySelectorAll('[data-pdf-pick]')]; return {
          day: a.getAttribute('data-pdf-day'), open: a.hasAttribute('open'), count: a.querySelector('[data-day-count]').textContent.trim(),
          btns: btns.length, on: btns.filter(b=>b.getAttribute('aria-pressed')==='true').map(b=>b.getAttribute('data-pick-id')),
          msg: (a.querySelector('[data-day-msg]')||{}).textContent || '' }; };
        st.days = { n: accs.length, list: accs.map(one), pill: (daysWrap.querySelector('#pdfDaysCount')||{}).textContent || '' };
      }
      return st;
    }""")


async def day_state(pg, day):
    return await pg.evaluate("""(day) => {
      const a = document.querySelector('.pdf-day-acc[data-pdf-day="' + day + '"]'); if (!a) return null;
      const btns = [...a.querySelectorAll('[data-pdf-pick]')];
      return { day: day, open: a.hasAttribute('open'), count: a.querySelector('[data-day-count]').textContent.trim(),
        btns: btns.length, on: btns.filter(b=>b.getAttribute('aria-pressed')==='true').map(b=>b.getAttribute('data-pick-id')),
        msg: (a.querySelector('[data-day-msg]')||{}).textContent || '' };
    }""", day)


async def child_name_state(pg):
    return await pg.evaluate("""() => { const o = JSON.parse(localStorage.getItem('ft_pdf_prefs_v1') || '{}');
      let sel = null; try { const t = FT.Store.currentTrip(); sel = (o.sel || {})[t.id] || null; } catch (e) {}
      return { name: o.childName, sel: sel }; }""")


async def trip_ids(pg):
    return await pg.evaluate("""() => { const t = FT.Store.currentTrip();
      return { summaryDef: FT.PDF.summaryPhotos(t, 4).map(p => p.id), summaryDefSrc: FT.PDF.summaryPhotos(t, 4).map(p => p.src),
        cands: FT.PDF.allTripPhotos(t).map(c => ({ id: c.id, src: c.src, day: c.day, cap: c.caption })),
        day1Def: FT.PDF.collectDayPhotos(t, '2027-01-05').map(p => p.id),
        day1DefSrc: FT.PDF.collectDayPhotos(t, '2027-01-05').map(p => p.src),
        day1Cands: FT.PDF.dayCandidates(t, '2027-01-05').map(c => ({ id: c.id, src: c.src })),
        day2Def: FT.PDF.collectDayPhotos(t, '2027-01-06').map(p => p.id),
        day2DefSrc: FT.PDF.collectDayPhotos(t, '2027-01-06').map(p => p.src),
        day2Cands: FT.PDF.dayCandidates(t, '2027-01-06').map(c => ({ id: c.id, src: c.src })) }; }""")


async def kid_preview(pg):
    return await pg.evaluate("""() => { const r=document.getElementById('printRoot'); const pages=[...r.querySelectorAll('.pdf-page')];
      const txt=r.querySelector('.pdf-pages').innerText;
      const info = pages.map((p, i) => {
        const pola=[...p.querySelectorAll('.pdf-pola')].map(f => ({ img: !!f.querySelector('img'), src: (f.querySelector('img')||{}).getAttribute ? f.querySelector('img').getAttribute('src') : '', empty: f.classList.contains('empty') }));
        const ph=p.querySelector('.pdf-photos4');
        return { i: i, h3: [...p.querySelectorAll('.pdf-kid-diary h3')].map(h => h.textContent.trim()),
          pola: pola, pickCls: ph ? ph.className : '', pickedNone: !!p.querySelector('.pdf-picked-none'),
          noneTxt: (p.querySelector('.pdf-picked-none')||{}).textContent || '',
          overflow: p.scrollHeight > p.clientHeight + 1,
          childOver: [...p.children].some(c => c.getBoundingClientRect().bottom > p.getBoundingClientRect().bottom - 8) };
      });
      return { n: pages.length, type: r.getAttribute('data-type'), widths: pages.map(p => +p.getBoundingClientRect().width.toFixed(1)),
        bgs: [...new Set(pages.map(p => getComputedStyle(p).backgroundColor))],
        old: (txt.match(/아이의\\s*오늘의\\s*생각/g) || []).length,
        named: (txt.match(/민수의\\s*생각/g) || []).length, plain: (txt.match(/아이의\\s*생각/g) || []).length,
        pages: info }; }""")


async def adult_preview(pg):
    return await pg.evaluate("""() => { const r=document.getElementById('printRoot'); const pages=[...r.querySelectorAll('.pdf-page')];
      const txt=r.querySelector('.pdf-pages').innerText;
      const info = pages.map((p, i) => {
        const pola=[...p.querySelectorAll('.pdf-pola')].map(f => ({ img: !!f.querySelector('img'), src: (f.querySelector('img')||{}).getAttribute ? f.querySelector('img').getAttribute('src') : '', empty: f.classList.contains('empty') }));
        const ph=p.querySelector('.pdf-photos4'); const dh=p.querySelector('.pdf-cell-diary h3');
        return { i: i, diaryH3: dh ? dh.textContent.trim() : null, pola: pola, pickCls: ph ? ph.className : '',
          pickedNone: !!p.querySelector('.pdf-picked-none'),
          overflow: p.scrollHeight > p.clientHeight + 1,
          childOver: [...p.children].some(c => c.getBoundingClientRect().bottom > p.getBoundingClientRect().bottom - 8) };
      });
      return { n: pages.length, type: r.getAttribute('data-type'),
        old: (txt.match(/아이의\\s*오늘의\\s*생각/g) || []).length,
        named: (txt.match(/민수의\\s*생각/g) || []).length,
        plain: (txt.match(/아이의\\s*생각/g) || []).length,
        diaryCount: pages.filter(p => p.querySelector('.pdf-cell-diary')).length,
        pages: info }; }""")


async def kid1_preview(pg):
    return await pg.evaluate("""() => { const r=document.getElementById('printRoot'); const pages=[...r.querySelectorAll('.pdf-page')]; const p=pages[0];
      const txt=r.querySelector('.pdf-pages').innerText;
      const ph=p.querySelector('.pdf-s1-photos');
      return { n: pages.length, type: r.getAttribute('data-type'), width: +p.getBoundingClientRect().width.toFixed(1),
        bg: getComputedStyle(p).backgroundColor, overflow: p.scrollHeight > p.clientHeight + 1,
        childOver: [...p.children].some(c => c.getBoundingClientRect().bottom > p.getBoundingClientRect().bottom - 8),
        h1: (p.querySelector('h1')||{}).textContent || '', h2s: [...p.querySelectorAll('h2')].map(h => h.textContent.trim()),
        photoCls: ph ? ph.className : null, imgs: [...p.querySelectorAll('.pdf-s1-photo img')].map(i => i.getAttribute('src')),
        days: p.querySelectorAll('.pdf-s1-day').length,
        old: (txt.match(/아이의\\s*오늘의\\s*생각/g) || []).length, named: (txt.match(/민수의\\s*생각/g) || []).length,
        plain: (txt.match(/아이의\\s*생각/g) || []).length }; }""")


async def pdf_page_count(pg):
    b = await pg.pdf(format='A4', print_background=True, prefer_css_page_size=True)
    return b.count(b'/Type /Page') - b.count(b'/Type /Pages')


async def shot_page(pg, idx, name):
    await clear_toasts(pg)
    pages = await pg.query_selector_all('.pdf-page')
    if not pages or idx >= len(pages):
        return False
    await pages[idx].scroll_into_view_if_needed()
    await pg.wait_for_timeout(200)
    await pages[idx].screenshot(path=os.path.join(OUT, name))
    return True


# ============================================================ 데스크톱 900×1400 — 전체 흐름
async def run_desktop(b):
    errs, reqs = [], []
    ctx = await b.new_context(viewport={'width': 900, 'height': 1400}, device_scale_factor=1)
    pg = await ctx.new_page()
    collect(errs, pg, reqs)
    await route_external(pg)
    resp = await pg.goto(BASE, wait_until='networkidle')
    ok('HTTP 200', resp.status == 200, resp.status)
    await pg.evaluate('document.fonts.ready'); await pg.wait_for_timeout(300)

    # ── 버전 · 소스 점검
    sw = await pg.evaluate("fetch('sw.js').then(r => r.text())")
    ok("버전: sw.js 캐시 'family-travel-v1.2.7' · family-travel- 접두사 한정 정리 · pdf-print.js/style.css 프리캐시",
       "const CACHE = 'family-travel-v1.2.7'" in sw and "k.startsWith('family-travel-')" in sw and "k !== CACHE" in sw
       and "'./js/pdf-print.js'" in sw and "'./css/style.css'" in sw, '')
    ok('버전: sw.js 주석에 v1.2.7 · 파비콘 ?v=127 캐시 갱신',
       'v1.2.7' in sw and '?v=127' in sw, '')
    fav = await pg.evaluate("""() => [...document.querySelectorAll('link[rel*="icon"]')].map(l => l.getAttribute('href'))""")
    ok('버전: 파비콘 3종 ?v=127', len(fav) == 3 and all('?v=127' in x for x in fav), fav)
    html = await pg.evaluate("fetch('index.html').then(r => r.text())")
    ok('버전: index.html 파비콘 링크 3종 ?v=127', html.count('?v=127') == 3 and '?v=126' not in html, html.count('?v=127'))
    pdfjs = await pg.evaluate("fetch('js/pdf-print.js').then(r => r.text())")
    ok('🔒 js/pdf-print.js 에 AI(Gemini) 호출 코드 0줄 (가족 사진·이름은 AI 경로를 지나지 않는다)',
       not re.search(r'generativelanguage|generative-?ai|gemini|FT\.AI|inlineData|extractShopping|parseReceipt|extractTicket', pdfjs, re.I), '')
    ok('v1.2.7: 아이 이름·사진 고르기 저장 키 ft_pdf_prefs_v1 · 이름 제목 함수(의 생각) 존재',
       'ft_pdf_prefs_v1' in pdfjs and "의 생각" in pdfjs and 'summaryPhotos' in pdfjs, '')

    # ── 예시 여행 심고 첫 진입(저장값 없음)
    await pg.evaluate(seed_js('adult'))
    await pg.reload(wait_until='networkidle'); await pg.wait_for_timeout(500)
    ids = await trip_ids(pg)

    # ── 실제 UI 경로: 설정 → 🖨️ PDF 만들기 → 선택 시트
    await pg.click('[data-act="open-settings"]'); await pg.wait_for_timeout(300)
    await pg.click('#btnPdf'); await pg.wait_for_timeout(350)
    ch = await pg.evaluate("""() => { const s=document.querySelector('.sheet');
      return { title: s.querySelector('h2').textContent.trim(), opts: [...s.querySelectorAll('.pdf-opt')].map(b => ({ k: b.getAttribute('data-pdf'), t: b.innerText.replace(/\\s+/g,' ').trim() })), txt: s.innerText.replace(/\\s+/g,' ').trim() }; }""")
    ok('PDF 선택 시트: 3개 옵션(어른용 책자 · 아이용 일기장 · 아이용 1장 요약판) · 부연 설명(학교·제출) 0 · 아이의 생각 문구',
       ch['title'] == '어떤 책자로 만들까요?' and [o['k'] for o in ch['opts']] == ['adult', 'kid', 'kid1']
       and not re.search(r'학교|제출|보고서|숙제', ch['txt']) and '아이의 생각' in ch['txt'] and '아이의 오늘의 생각' not in ch['txt'],
       [o['k'] for o in ch['opts']])

    # ── 신선한 기본값: 1장 요약판 설정
    await pick_choice(pg, 'kid1')
    st = await setup_state(pg)
    ok('만들기 전 설정 시트(아이용 1장 요약판): 미리보기 전에 열림 · 🧒 아이 이름 칸 · 제목 미리보기 기본 "아이의 생각"',
       st and st['title'] == '아이용 1장 요약판 설정' and st['hasName'] and st['name'] == '' and st['preview'] == '아이의 생각'
       and st['printHidden'] and '미리보기' in st['goBtn'], st and st['title'])
    ok('1장 요약판 사진 고르기(기본): 여행 전체 사진 썸네일 전부 · 자동 선택 4컷이 체크 · 4 / 4 · 4열 그리드',
       st['summary'] and st['summary']['btns'] == len(ids['cands']) and st['summary']['btns'] > 4
       and st['summary']['on'] == ids['summaryDef'] and st['summary']['count'] == '4 / 4' and st['summary']['cols'] == 4,
       {'btns': st['summary']['btns'], 'on': st['summary']['on'], 'def': ids['summaryDef']})
    await pg.click('#pdfSetupClose'); await pg.wait_for_timeout(200)
    ok('설정 시트 닫기 → 미리보기는 아직 안 열림', await pg.evaluate("document.querySelector('.sheet') === null && (!document.getElementById('printRoot') || document.getElementById('printRoot').hidden)"))

    # ── 신선한 기본값: 날짜별 설정
    await open_choice(pg); await pick_choice(pg, 'kid')
    st = await setup_state(pg)
    ok('만들기 전 설정 시트(아이용 일기장): 날짜 아코디언 8일 · 첫날 펼침 · 첫날 자동 4컷 체크 · 4/4',
       st and st['title'] == '아이용 일기장 설정' and st['hasName'] and st['days'] and st['days']['n'] == 8
       and st['days']['list'][0]['open'] and st['days']['list'][0]['day'] == '2027-01-05'
       and st['days']['list'][0]['count'] == '4/4' and st['days']['list'][0]['on'] == ids['day1Def']
       and st['days']['list'][0]['btns'] == len(ids['day1Cands']) and st['days']['list'][0]['btns'] > 4,
       {'n': st['days']['n'], 'd1': st['days']['list'][0]['count'], 'btns': st['days']['list'][0]['btns']})
    await pg.click('#pdfSetupClose'); await pg.wait_for_timeout(200)

    # ── 신선한 기본값 미리보기 (고르지 않으면 기존 자동 그대로)
    await pg.evaluate("window.print = () => {}; 0")
    await pg.evaluate("FT.PDF.openPreview('kid1')"); await pg.wait_for_timeout(450); await wait_pdf_ready(pg)
    s0_def = await kid1_preview(pg)
    ok('기본(고르지 않음) 1장 요약판: 1쪽 · 사진 자동 4컷(summaryPhotos(t,4) 그대로) · 제목 기본 "아이의 생각" · 넘침 0',
       s0_def['n'] == 1 and s0_def['photoCls'] == 'pdf-s1-photos n4' and s0_def['imgs'] == ids['summaryDefSrc']
       and any(h == '📝 아이의 생각' for h in s0_def['h2s']) and s0_def['old'] == 0 and s0_def['named'] == 0
       and not s0_def['overflow'] and not s0_def['childOver'],
       {'cls': s0_def['photoCls'], 'imgs': s0_def['imgs'], 'h2': s0_def['h2s']})
    await pg.evaluate("FT.PDF.close(); 0"); await pg.wait_for_timeout(200)
    await pg.evaluate("FT.PDF.openPreview('kid')"); await pg.wait_for_timeout(450); await wait_pdf_ready(pg)
    kp = await kid_preview(pg)
    ok('기본(고르지 않음) 아이용 일기장: 8쪽 · 순백색 · 자동 4컷 그대로(pick 클래스 0 · 고른 사진 없음 안내 0) · 제목 기본 "아이의 생각"',
       kp['n'] == 8 and all(w == 794 for w in kp['widths']) and kp['bgs'] == ['rgb(255, 255, 255)']
       and kp['old'] == 0 and kp['named'] == 0 and kp['plain'] == 8 and not any(p['pickCls'].find('pick') >= 0 for p in kp['pages'])
       and not any(p['pickedNone'] for p in kp['pages']) and all(len(p['pola']) == 4 for p in kp['pages'])
       and all(p['h3'] == ['📝 아이의 생각'] for p in kp['pages'])
       and not any(p['overflow'] or p['childOver'] for p in kp['pages']),
       {'n': kp['n'], 'plain': kp['plain'], 'old': kp['old'], 'h3': kp['pages'][0]['h3']})
    ok('기본 아이용 일기장 인쇄 page.pdf 8쪽', await pdf_page_count(pg) == 8, '')
    await pg.evaluate("FT.PDF.close(); 0"); await pg.wait_for_timeout(200)
    await pg.evaluate("FT.PDF.openPreview('adult')"); await pg.wait_for_timeout(450); await wait_pdf_ready(pg)
    ap = await adult_preview(pg)
    ok('기본(고르지 않음) 어른용 책자: 9쪽 · 생각 칸은 일기 있는 2일만 · 제목 "🧒 아이의 생각" · 고른 사진 없음 안내 0 · 넘침 0',
       ap['n'] == 9 and ap['diaryCount'] == 2 and ap['pages'][1]['diaryH3'] == '🧒 아이의 생각' and ap['pages'][2]['diaryH3'] == '🧒 아이의 생각'
       and ap['pages'][3]['diaryH3'] is None and ap['old'] == 0 and ap['named'] == 0 and ap['plain'] == 2
       and not any(p['pickedNone'] for p in ap['pages']) and not any(p['overflow'] or p['childOver'] for p in ap['pages'])
       and all(p['pickCls'].find('pick') < 0 for p in ap['pages'] if p['pickCls']),
       {'n': ap['n'], 'diary': ap['diaryCount'], 'd1': ap['pages'][1]['diaryH3']})
    ok('기본 어른용 책자 인쇄 page.pdf 9쪽', await pdf_page_count(pg) == 9, '')
    await pg.evaluate("FT.PDF.close(); 0"); await pg.wait_for_timeout(200)

    # ── 이름 + 1장 요약판 사진 고르기
    await open_choice(pg); await pick_choice(pg, 'kid1')
    await pg.fill('#pdfChildName', NAME); await pg.wait_for_timeout(200)
    st = await setup_state(pg)
    cn = await child_name_state(pg)
    ok('이름 입력: 제목 미리보기 "민수의 생각" · localStorage ft_pdf_prefs_v1.childName 민수',
       st['preview'] == NAME_TITLE and st['name'] == NAME and cn['name'] == NAME and 'AI' in st['note'], {'prev': st['preview'], 'name': cn['name']})
    # 5장째 막기 (기본 4장 체크 상태)
    first_un = st['summary']['on']
    un_id = next(c['id'] for c in ids['cands'] if c['id'] not in first_un)
    await pg.click('#pdfSummaryGrid [data-pick-id="%s"]' % un_id); await pg.wait_for_timeout(180)
    st2 = await setup_state(pg)
    cn2 = await child_name_state(pg)
    ok('1장 요약판 4장 초과: 5장째 클릭은 막히고 안내 문구 · 체크 4장 유지 · 저장값 없음(자동 유지)',
       st2['summary']['count'] == '4 / 4' and st2['summary']['on'] == ids['summaryDef']
       and '최대 4장' in st2['summary']['msg'] and (cn2['sel'] is None or cn2['sel'].get('summary') is None),
       {'msg': st2['summary']['msg'], 'on': st2['summary']['on']})
    # 모두 풀기 → 0장 (명시적 0)
    for _ in range(4):
        await pg.click('#pdfSummaryGrid .pdf-ph.on'); await pg.wait_for_timeout(80)
    st3 = await setup_state(pg); cn3 = await child_name_state(pg)
    ok('1장 요약판 모두 풀기: 0 / 4 · 0장 선택이 명시 저장([]) · 안내 문구 지워짐',
       st3['summary']['count'] == '0 / 4' and st3['summary']['on'] == [] and st3['summary']['msg'] == ''
       and cn3['sel'] and cn3['sel'].get('summary') == [], {'count': st3['summary']['count'], 'sel': cn3['sel']})
    # 2장 고르기
    c5, c6 = ids['cands'][5], ids['cands'][6]
    await pg.click('#pdfSummaryGrid [data-pick-id="%s"]' % c5['id']); await pg.wait_for_timeout(120)
    await pg.click('#pdfSummaryGrid [data-pick-id="%s"]' % c6['id']); await pg.wait_for_timeout(120)
    st4 = await setup_state(pg); cn4 = await child_name_state(pg)
    ok('1장 요약판 2장 고르기: 2 / 4 · 고른 id 저장([c5,c6])',
       st4['summary']['count'] == '2 / 4' and st4['summary']['on'] == [c5['id'], c6['id']]
       and cn4['sel']['summary'] == [c5['id'], c6['id']], st4['summary']['on'])
    await pg.click('#pdfSetupGo'); await pg.wait_for_timeout(450); await wait_pdf_ready(pg)
    s1 = await kid1_preview(pg)
    ok('1장 요약판 미리보기(2장 고름 + 이름): 1쪽 · 사진 2컷(n2) 정확히 고른 src 순서 · 제목 "민수의 생각" · 아이의 오늘의 생각 0 · 넘침 0',
       s1['n'] == 1 and s1['type'] == 'kid1' and s1['width'] == 794 and s1['bg'] == 'rgb(255, 255, 255)'
       and s1['photoCls'] == 'pdf-s1-photos n2' and s1['imgs'] == [c5['src'], c6['src']]
       and any(h == '📝 ' + NAME_TITLE for h in s1['h2s']) and s1['named'] >= 1 and s1['old'] == 0
       and not s1['overflow'] and not s1['childOver'], {'cls': s1['photoCls'], 'imgs': s1['imgs'], 'h2': s1['h2s']})
    ok('1장 요약판 인쇄 page.pdf 정확히 1쪽 (고른 사진 2장이어도)', await pdf_page_count(pg) == 1, '')
    await pg.screenshot(path=os.path.join(OUT, '05-pdf-kid1-named-2picked.png'))
    await pg.evaluate("FT.PDF.close(); 0"); await pg.wait_for_timeout(200)

    # 다시 열어 4장으로 (상태 유지 확인 + 4장 스크린샷)
    await open_choice(pg); await pick_choice(pg, 'kid1')
    st5 = await setup_state(pg)
    ok('1장 요약판 설정 다시 열기: 이름 "민수" · 2장 체크 유지',
       st5['name'] == NAME and st5['summary']['on'] == [c5['id'], c6['id']] and st5['summary']['count'] == '2 / 4', st5['summary']['on'])
    c7, c8 = ids['cands'][7], ids['cands'][8]
    await pg.click('#pdfSummaryGrid [data-pick-id="%s"]' % c7['id']); await pg.wait_for_timeout(120)
    await pg.click('#pdfSummaryGrid [data-pick-id="%s"]' % c8['id']); await pg.wait_for_timeout(150)
    st6 = await setup_state(pg)
    ok('1장 요약판 4장 고르기: 4 / 4 · 4장 모두 체크', st6['summary']['count'] == '4 / 4' and st6['summary']['on'] == [c5['id'], c6['id'], c7['id'], c8['id']], st6['summary']['on'])
    await clear_toasts(pg)
    await pg.set_viewport_size({'width': 900, 'height': 2000}); await pg.wait_for_timeout(250)
    await pg.screenshot(path=os.path.join(OUT, '01-setup-kid1-name-summary-4pick.png'))
    await pg.set_viewport_size({'width': 900, 'height': 1400}); await pg.wait_for_timeout(250)
    await pg.click('#pdfSetupGo'); await pg.wait_for_timeout(450); await wait_pdf_ready(pg)
    s2 = await kid1_preview(pg)
    ok('1장 요약판 미리보기(4장 고름): 4컷(n4) · 고른 src 순서 그대로 · 1쪽 · 제목 "민수의 생각" · 넘침 0',
       s2['n'] == 1 and s2['photoCls'] == 'pdf-s1-photos n4' and s2['imgs'] == [c5['src'], c6['src'], c7['src'], c8['src']]
       and any(h == '📝 ' + NAME_TITLE for h in s2['h2s']) and not s2['overflow'] and not s2['childOver'],
       {'cls': s2['photoCls'], 'imgs': s2['imgs']})
    await shot_page(pg, 0, '06-pdf-kid1-named-4picked.png')
    await pg.evaluate("FT.PDF.close(); 0"); await pg.wait_for_timeout(200)

    # 1장 요약판 0장 → 사진 없이
    await open_choice(pg); await pick_choice(pg, 'kid1')
    for _ in range(4):
        await pg.click('#pdfSummaryGrid .pdf-ph.on'); await pg.wait_for_timeout(80)
    await pg.click('#pdfSetupGo'); await pg.wait_for_timeout(450); await wait_pdf_ready(pg)
    s0 = await kid1_preview(pg)
    ok('1장 요약판 미리보기(모두 풀어 0장): 사진 영역 없음 · 1쪽 · 제목 "민수의 생각" · 넘침 0 · 인쇄 1쪽',
       s0['n'] == 1 and s0['imgs'] == [] and s0['photoCls'] is None and any(h == '📝 ' + NAME_TITLE for h in s0['h2s'])
       and not s0['overflow'] and not s0['childOver'] and await pdf_page_count(pg) == 1,
       {'imgs': s0['imgs'], 'cls': s0['photoCls']})
    await pg.evaluate("FT.PDF.close(); 0"); await pg.wait_for_timeout(200)

    # ── 날짜별 사진 고르기 (아이용 일기장)
    await open_choice(pg); await pick_choice(pg, 'kid')
    d1 = await day_state(pg, '2027-01-05')
    ok('날짜별 설정: 이름 "민수" · DAY 1 자동 4컷 체크 유지 · 4/4 · 후보 > 4', d1 and d1['count'] == '4/4' and d1['on'] == ids['day1Def'] and d1['btns'] == len(ids['day1Cands']) > 4, d1)
    # 5장째 막기
    un_day = next(c['id'] for c in ids['day1Cands'] if c['id'] not in ids['day1Def'])
    await pg.click('.pdf-day-acc[data-pdf-day="2027-01-05"] [data-pick-id="%s"]' % un_day); await pg.wait_for_timeout(180)
    d1b = await day_state(pg, '2027-01-05'); cnb = await child_name_state(pg)
    ok('날짜별 4장 초과: 5장째 클릭 막힘 · 안내 문구 · 4/4 유지 · 저장값 없음',
       d1b['count'] == '4/4' and d1b['on'] == ids['day1Def'] and '최대 4장' in d1b['msg']
       and (not cnb['sel'] or not (cnb['sel'].get('days') or {}).get('2027-01-05')),
       {'msg': d1b['msg'], 'count': d1b['count']})
    # DAY 1: 자동 첫 컷 빼고 다른 사진 넣기 → 4장 (새 선택)
    out_id = ids['day1Def'][0]
    in_id = next(c['id'] for c in ids['day1Cands'] if c['id'] not in ids['day1Def'])
    await pg.click('.pdf-day-acc[data-pdf-day="2027-01-05"] [data-pick-id="%s"]' % out_id); await pg.wait_for_timeout(120)
    d1c = await day_state(pg, '2027-01-05')
    await pg.click('.pdf-day-acc[data-pdf-day="2027-01-05"] [data-pick-id="%s"]' % in_id); await pg.wait_for_timeout(180)
    d1d = await day_state(pg, '2027-01-05'); cnd = await child_name_state(pg)
    exp_on = [c['id'] for c in ids['day1Cands'] if c['id'] in ids['day1Def'][1:] or c['id'] == in_id]
    ok('DAY 1 사진 바꿔 고르기: 한 장 빼고(3/4) 다른 사진 넣어 4/4 · 안내 지워짐 · 저장된 id 일치 · 안 고른 DAY 2 는 저장값 없음(자동)',
       d1c['count'] == '3/4' and d1d['count'] == '4/4' and d1d['on'] == exp_on and d1d['msg'] == ''
       and cnd['sel']['days']['2027-01-05'] == exp_on and '2027-01-06' not in cnd['sel']['days'],
       {'on': d1d['on'], 'exp': exp_on})
    # DAY 2 아코디언 펼치기/접기 동작 확인
    await pg.click('.pdf-day-acc[data-pdf-day="2027-01-06"] > summary'); await pg.wait_for_timeout(200)
    d2 = await day_state(pg, '2027-01-06')
    ok('날짜 아코디언: DAY 2 펼치면 그날 자동 4컷 체크 · 4/4 · 후보 > 4', d2['open'] and sorted(d2['on']) == sorted(ids['day2Def']) and d2['count'] == '4/4' and d2['btns'] == len(ids['day2Cands']) > 4, d2)
    await pg.click('.pdf-day-acc[data-pdf-day="2027-01-06"] > summary'); await pg.wait_for_timeout(180)
    await clear_toasts(pg)
    await pg.screenshot(path=os.path.join(OUT, '02-setup-kid-day-name-4pick.png'))
    await pg.click('#pdfSetupGo'); await pg.wait_for_timeout(450); await wait_pdf_ready(pg)
    kp2 = await kid_preview(pg)
    p0 = kp2['pages'][0]; p1 = kp2['pages'][1]
    in_src = next(c['src'] for c in ids['day1Cands'] if c['id'] == in_id)
    out_src = next((c['src'] for c in ids['day1Cands'] if c['id'] == out_id), '')
    ok('아이용 일기장(DAY 1 직접 고른 4장 · DAY 2 자동): 8쪽 · DAY 1 pick n4 고른 src 그대로(뺀 사진 없음) · DAY 2 자동 4컷(빈 자리 포함 4칸)',
       kp2['n'] == 8 and p0['pickCls'] == 'pdf-photos4 pick n4' and len(p0['pola']) == 4 and all(x['img'] for x in p0['pola'])
       and [x['src'] for x in p0['pola']] == [c['src'] for c in ids['day1Cands'] if c['id'] in exp_on]
       and in_src in [x['src'] for x in p0['pola']] and (out_src not in [x['src'] for x in p0['pola']] or out_id == '' )
       and p1['pickCls'] == 'pdf-photos4' and len(p1['pola']) == 4 and [x['src'] for x in p1['pola']] == ids['day2DefSrc'],
       {'p0cls': p0['pickCls'], 'p0': [x['src'].split('/')[-1] for x in p0['pola']], 'p1cls': p1['pickCls']})
    ok('아이용 일기장(이름 적용): 8쪽 모두 생각 제목 "📝 민수의 생각" · "아이의 오늘의 생각" 0건 · 페이지 넘침 0',
       all(p['h3'] == ['📝 ' + NAME_TITLE] for p in kp2['pages']) and kp2['old'] == 0 and kp2['named'] == 8
       and not any(p['overflow'] or p['childOver'] for p in kp2['pages']),
       {'h3': kp2['pages'][0]['h3'], 'named': kp2['named'], 'old': kp2['old']})
    await shot_page(pg, 0, '03-pdf-kid-day-name-thought.png')
    await pg.evaluate("FT.PDF.close(); 0"); await pg.wait_for_timeout(200)

    # ── 아이용 일기장: DAY 1 2장만 → 2컷만(빈 자리표 없음)
    await open_choice(pg); await pick_choice(pg, 'kid')
    d1e = await day_state(pg, '2027-01-05')
    ok('아이용 날짜별 설정 다시 열기: DAY 1 고른 4장 유지', d1e['on'] == exp_on and d1e['count'] == '4/4', d1e['on'])
    await pg.click('.pdf-day-acc[data-pdf-day="2027-01-05"] [data-pick-id="%s"]' % exp_on[0]); await pg.wait_for_timeout(100)
    await pg.click('.pdf-day-acc[data-pdf-day="2027-01-05"] [data-pick-id="%s"]' % exp_on[1]); await pg.wait_for_timeout(150)
    d1f = await day_state(pg, '2027-01-05')
    await pg.click('#pdfSetupGo'); await pg.wait_for_timeout(450); await wait_pdf_ready(pg)
    kp3 = await kid_preview(pg)
    ok('아이용 일기장(DAY 1 2장만 고름): pick n2 · 폴라로이드 정확히 2컷(빈 자리표 0) · 넘침 0',
       d1f['count'] == '2/4' and kp3['pages'][0]['pickCls'] == 'pdf-photos4 pick n2' and len(kp3['pages'][0]['pola']) == 2
       and all(x['img'] and not x['empty'] for x in kp3['pages'][0]['pola'])
       and not any(p['overflow'] or p['childOver'] for p in kp3['pages']),
       {'cls': kp3['pages'][0]['pickCls'], 'n': len(kp3['pages'][0]['pola'])})
    await pg.evaluate("FT.PDF.close(); 0"); await pg.wait_for_timeout(200)

    # ── 아이용 일기장: DAY 1 0장 → 안내 한 줄
    await open_choice(pg); await pick_choice(pg, 'kid')
    for _ in range(2):
        await pg.click('.pdf-day-acc[data-pdf-day="2027-01-05"] .pdf-ph.on'); await pg.wait_for_timeout(100)
    d1g = await day_state(pg, '2027-01-05')
    await pg.click('#pdfSetupGo'); await pg.wait_for_timeout(450); await wait_pdf_ready(pg)
    kp4 = await kid_preview(pg)
    ok('아이용 일기장(DAY 1 0장): "이 날은 고른 사진이 없어요" 안내 · 폴라로이드 0 · DAY 2 는 그대로 4컷 · 넘침 0',
       d1g['count'] == '0/4' and kp4['pages'][0]['pickedNone'] and '고른 사진이 없어요' in kp4['pages'][0]['noneTxt']
       and len(kp4['pages'][0]['pola']) == 0 and len(kp4['pages'][1]['pola']) == 4
       and not any(p['overflow'] or p['childOver'] for p in kp4['pages']),
       {'none': kp4['pages'][0]['noneTxt'], 'pola0': len(kp4['pages'][0]['pola'])})
    await pg.evaluate("FT.PDF.close(); 0"); await pg.wait_for_timeout(200)

    # ── 어른용 책자: 같은 날짜 선택 반영 + 이름 적용 + 인쇄 9쪽
    await pg.evaluate("FT.PDF.openPreview('adult')"); await pg.wait_for_timeout(450); await wait_pdf_ready(pg)
    ap2 = await adult_preview(pg)
    ok('어른용 책자(이름 + DAY 1 0장 · DAY 2 자동): 9쪽 · 생각 칸 2일 모두 "🧒 민수의 생각" · DAY 1 고른 사진 없음 안내 · "아이의 오늘의 생각" 0건 · 넘침 0',
       ap2['n'] == 9 and ap2['diaryCount'] == 2 and ap2['pages'][1]['diaryH3'] == '🧒 ' + NAME_TITLE and ap2['pages'][2]['diaryH3'] == '🧒 ' + NAME_TITLE
       and ap2['pages'][1]['pickedNone'] and len(ap2['pages'][1]['pola']) == 0
       and len(ap2['pages'][2]['pola']) == 4 and ap2['pages'][2]['pickCls'] == 'pdf-photos4' and ap2['old'] == 0 and ap2['named'] == 2
       and not any(p['overflow'] or p['childOver'] for p in ap2['pages']),
       {'n': ap2['n'], 'd1': ap2['pages'][1]['diaryH3'], 'd2': ap2['pages'][2]['diaryH3'], 'named': ap2['named']})
    await shot_page(pg, 2, '04-pdf-adult-day-name-thought.png')
    ok('어른용 책자 인쇄 page.pdf 9쪽 (고른 사진이 바뀌어도 쪽수 그대로)', await pdf_page_count(pg) == 9, '')
    await pg.evaluate("FT.PDF.close(); 0"); await pg.wait_for_timeout(200)

    # ── 어른용 책자 날짜별 1장 선택 (DAY 2: 1장만 → n1 한 줄 꽉 · 넘침 0)
    await open_choice(pg); await pick_choice(pg, 'adult')
    st_ad = await setup_state(pg)
    ok('어른용 책자 설정에도 같은 날짜별 사진 고르기 · DAY 1 0/4 유지 · 이름 "민수"',
       st_ad['title'] == '어른용 책자 설정' and st_ad['days']['n'] == 8 and st_ad['days']['list'][0]['count'] == '0/4' and st_ad['name'] == NAME, st_ad['days']['list'][0])
    await pg.click('.pdf-day-acc[data-pdf-day="2027-01-06"] > summary'); await pg.wait_for_timeout(200)
    d2b = await day_state(pg, '2027-01-06')
    for _ in range(3):
        await pg.click('.pdf-day-acc[data-pdf-day="2027-01-06"] .pdf-ph.on'); await pg.wait_for_timeout(100)
    d2c = await day_state(pg, '2027-01-06')
    await pg.click('#pdfSetupGo'); await pg.wait_for_timeout(450); await wait_pdf_ready(pg)
    ap3 = await adult_preview(pg)
    ok('어른용 책자(DAY 2 1장만 고름): pick n1 한 줄 꽉 · 사진 1컷 · 생각 제목 유지 · 페이지 넘침 0 · 인쇄 9쪽',
       d2b['count'] == '4/4' and d2c['count'] == '1/4' and ap3['pages'][2]['pickCls'] == 'pdf-photos4 pick n1'
       and len(ap3['pages'][2]['pola']) == 1 and ap3['pages'][2]['diaryH3'] == '🧒 ' + NAME_TITLE
       and not any(p['overflow'] or p['childOver'] for p in ap3['pages']) and ap3['n'] == 9,
       {'cls': ap3['pages'][2]['pickCls'], 'n': len(ap3['pages'][2]['pola'])})
    await pg.evaluate("FT.PDF.close(); 0"); await pg.wait_for_timeout(200)

    # ── 이름 비우면 기본 '아이의 생각' 으로 돌아온다
    await open_choice(pg); await pick_choice(pg, 'adult')
    await pg.fill('#pdfChildName', ''); await pg.wait_for_timeout(200)
    st_blank = await setup_state(pg); cn_blank = await child_name_state(pg)
    await pg.click('#pdfSetupGo'); await pg.wait_for_timeout(450); await wait_pdf_ready(pg)
    ap4 = await adult_preview(pg)
    ok('이름 비우기: 제목 미리보기 "아이의 생각" · 어른용 생각 칸 2일 "🧒 아이의 생각" · 민수의 생각 0 · 저장 이름 빈 값',
       st_blank['preview'] == '아이의 생각' and cn_blank['name'] == '' and ap4['pages'][1]['diaryH3'] == '🧒 아이의 생각'
       and ap4['named'] == 0 and ap4['plain'] == 2 and ap4['old'] == 0,
       {'prev': st_blank['preview'], 'd1': ap4['pages'][1]['diaryH3']})
    await pg.evaluate("FT.PDF.close(); 0"); await pg.wait_for_timeout(200)

    # ── 긴 이름(12자)도 생각 제목이 칸을 넘지 않는다
    long_name = '가나다라마바사아자차카타'
    await open_choice(pg); await pick_choice(pg, 'kid')
    await pg.fill('#pdfChildName', long_name); await pg.wait_for_timeout(200)
    st_long = await setup_state(pg)
    await pg.click('#pdfSetupGo'); await pg.wait_for_timeout(450); await wait_pdf_ready(pg)
    kp_long = await kid_preview(pg)
    await pg.evaluate("FT.PDF.close(); 0"); await pg.wait_for_timeout(200)
    await pg.evaluate("FT.PDF.openPreview('adult')"); await pg.wait_for_timeout(450); await wait_pdf_ready(pg)
    ap_long = await adult_preview(pg)
    clip = await pg.evaluate("""() => [...document.querySelectorAll('#printRoot .pdf-kid-diary h3, #printRoot .pdf-cell-diary h3')].map(h => ({
      t:h.textContent.trim(), sw:h.scrollWidth, cw:h.clientWidth }))""")
    ok('긴 이름 12자: 제목 "가나다라마바사아자차카타의 생각" · 12자 그대로 저장 · 생각 제목 칸 넘침 0 · 페이지 넘침 0',
       st_long['preview'] == long_name + '의 생각' and kp_long['pages'][0]['h3'] == ['📝 ' + long_name + '의 생각']
       and ap_long['pages'][1]['diaryH3'] == '🧒 ' + long_name + '의 생각'
       and len(clip) > 0 and all(c['sw'] <= c['cw'] + 1 for c in clip)
       and not any(p['overflow'] or p['childOver'] for p in kp_long['pages'])
       and not any(p['overflow'] or p['childOver'] for p in ap_long['pages']),
       {'prev': st_long['preview'], 'clip': clip[:2]})
    await pg.evaluate("FT.PDF.close(); 0"); await pg.wait_for_timeout(200)

    # 이름 다시 '민수' 로 (유지 시험용) — 설정 화면에서 이름만 바꾸고 닫아도 저장
    await open_choice(pg); await pick_choice(pg, 'kid')
    await pg.fill('#pdfChildName', NAME); await pg.wait_for_timeout(150)
    await pg.click('#pdfSetupClose'); await pg.wait_for_timeout(200)

    # ── reload 뒤 유지: 이름 · 요약 0장(명시) · DAY 1 0장 · DAY 2 1장
    await pg.reload(wait_until='networkidle'); await pg.wait_for_timeout(500)
    kept_name = await pg.evaluate("FT.PDF.getChildName()")
    await open_choice(pg); await pick_choice(pg, 'kid1')
    st_r1 = await setup_state(pg)
    await pg.click('#pdfSetupClose'); await pg.wait_for_timeout(150)
    await open_choice(pg); await pick_choice(pg, 'kid')
    d1_r = await day_state(pg, '2027-01-05')
    await pg.click('.pdf-day-acc[data-pdf-day="2027-01-06"] > summary'); await pg.wait_for_timeout(150)
    d2_r = await day_state(pg, '2027-01-06')
    st_r2 = await setup_state(pg)
    ok('reload 뒤 유지: 이름 "민수" · 1장 요약판 0/4(명시 0장 유지) · DAY 1 0/4 · DAY 2 1/4',
       kept_name == NAME and st_r1['name'] == NAME and st_r1['summary']['count'] == '0 / 4' and st_r1['summary']['on'] == []
       and d1_r['count'] == '0/4' and d2_r['count'] == '1/4' and len(d2_r['on']) == 1, {'name': kept_name, 'sum': st_r1['summary']['count'], 'd1': d1_r['count'], 'd2': d2_r['count']})
    await pg.click('#pdfSetupClose'); await pg.wait_for_timeout(150)
    await pg.evaluate("FT.PDF.openPreview('kid')"); await pg.wait_for_timeout(450); await wait_pdf_ready(pg)
    kp5 = await kid_preview(pg)
    ok('reload 뒤 미리보기: DAY 1 고른 사진 없음 안내 · DAY 2 pick n1 1컷 · 제목 "민수의 생각" · 넘침 0',
       kp5['pages'][0]['pickedNone'] and kp5['pages'][1]['pickCls'] == 'pdf-photos4 pick n1' and len(kp5['pages'][1]['pola']) == 1
       and all(p['h3'] == ['📝 ' + NAME_TITLE] for p in kp5['pages'])
       and not any(p['overflow'] or p['childOver'] for p in kp5['pages']), {'p1': kp5['pages'][1]['pickCls']})
    await pg.evaluate("FT.PDF.close(); 0"); await pg.wait_for_timeout(200)

    # ── 프라이버시: 이름은 기기 안에만 (설정·여행 state·내보내기·드라이브 동기화 페이로드에 없음)
    priv = await pg.evaluate("""() => { const settings = localStorage.getItem('ft_settings_v1') || '';
      const trip = localStorage.getItem('ft_v1') || '';
      const prefs = localStorage.getItem('ft_pdf_prefs_v1') || '';
      let exp = '', pay = ''; try { exp = FT.Store.exportJson(); } catch (e) { exp = String(e); }
      try { pay = JSON.stringify(FT.Sync.payloadState()); } catch (e) { pay = String(e); }
      return { inSettings: settings.indexOf('민수') >= 0, inTrip: trip.indexOf('민수') >= 0, inPrefs: prefs.indexOf('민수') >= 0,
        inExport: exp.indexOf('민수') >= 0 || exp.indexOf('ft_pdf_prefs') >= 0, inSync: pay.indexOf('민수') >= 0 || pay.indexOf('ft_pdf_prefs') >= 0 }; }""")
    ok('🔒 이름·사진 선택은 기기 localStorage(ft_pdf_prefs_v1)에만 — 설정·여행 state·내보내기 JSON·드라이브 동기화 페이로드에 0건',
       priv['inPrefs'] and not priv['inSettings'] and not priv['inTrip'] and not priv['inExport'] and not priv['inSync'], priv)
    ai = [u for u in reqs if re.search(r'generativelanguage|generativemini|aiplatform|openai|anthropic', u, re.I)]
    ext = sorted(set(urlparse(u).netloc for u in reqs if not u.startswith(BASE)))
    allowed = {'tile.openstreetmap.org', 'cdn.jsdelivr.net', 'nominatim.openstreetmap.org', ''}
    ok('🔒 PDF 흐름: AI 호출 0 · 외부 요청은 OSM 타일·글꼴 CDN 뿐 (가족 사진 AI 전송 0)',
       len(ai) == 0 and set(ext).issubset(allowed), {'ext': ext, 'ai': ai[:3]})
    ok('데스크톱: 콘솔 오류 · pageerror · 4xx/5xx 0', len(errs) == 0, errs[:4])
    await ctx.close()


# ============================================================ 폰 390×844 — 설정 시트 가로 넘침 0
async def run_mobile(b):
    errs = []
    ctx = await b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2)
    pg = await ctx.new_page()
    collect(errs, pg); await route_external(pg)
    resp = await pg.goto(BASE, wait_until='networkidle'); await pg.evaluate('document.fonts.ready')
    ok('폰: HTTP 200', resp.status == 200, resp.status)
    await pg.evaluate(seed_js('adult')); await pg.reload(wait_until='networkidle'); await pg.wait_for_timeout(500)
    await pg.click('[data-act="open-settings"]'); await pg.wait_for_timeout(300)
    await pg.click('#btnPdf'); await pg.wait_for_timeout(350)
    await pick_choice(pg, 'kid1')
    info = await pg.evaluate("""() => { const s=document.querySelector('.sheet'); const grid=document.querySelector('#pdfSummaryGrid');
      const ph=grid ? grid.querySelector('.pdf-ph') : null; const inp=document.querySelector('#pdfChildName');
      const sr=s.getBoundingClientRect(); const gr=grid ? grid.getBoundingClientRect() : null;
      const cells = ph ? [...grid.querySelectorAll('.pdf-ph')].slice(0,4).map(b => Math.round(b.getBoundingClientRect().left)) : [];
      return { docSw: document.documentElement.scrollWidth, iw: innerWidth, sheetSw: s.scrollWidth, sheetCw: s.clientWidth,
        inpW: inp ? Math.round(inp.getBoundingClientRect().width) : 0, cols: cells.length === 4 && new Set(cells).size === 4,
        phW: ph ? Math.round(ph.getBoundingClientRect().width) : 0, gridRight: gr ? Math.round(gr.right) : 0, sheetRight: Math.round(sr.right),
        goW: Math.round(document.querySelector('#pdfSetupGo').getBoundingClientRect().width) }; }""")
    ok('폰 390: 1장 요약판 설정 시트 가로 넘침 0 · 이름 칸 꽉 · 사진 4열 그리드(한 칸 70~100px) · 미리보기 버튼 보임',
       info['docSw'] <= 390 and info['sheetSw'] <= info['sheetCw'] + 1 and info['inpW'] >= 300 and info['cols']
       and 68 <= info['phW'] <= 100 and info['gridRight'] <= info['sheetRight'] - 8 and info['goW'] > 100, info)
    # 5장째 안내가 시트 안에서 잘 보이는지
    stm = await setup_state(pg)
    cnt_before = stm['summary']['count']
    await pg.click('#pdfSummaryGrid .pdf-ph[aria-pressed="false"]'); await pg.wait_for_timeout(200)
    stm2 = await setup_state(pg)
    msg_ok = await pg.evaluate("""() => { const m=document.querySelector('#pdfSummaryMsg'); const r=m.getBoundingClientRect();
      const s=document.querySelector('.sheet').getBoundingClientRect();
      return { txt:m.textContent.trim(), visible: !!m.offsetParent, inside: r.left >= s.left && r.right <= s.right + 1 && r.width > 0 }; }""")
    ok('폰 390: 4장 초과 안내가 시트 안에 보이고 4 / 4 유지', cnt_before == '4 / 4' and stm2['summary']['count'] == '4 / 4' and '최대 4장' in msg_ok['txt'] and msg_ok['visible'] and msg_ok['inside'], msg_ok)
    await clear_toasts(pg)
    await pg.screenshot(path=os.path.join(OUT, '07-setup-mobile-kid1.png'))
    await pg.click('#pdfSetupClose'); await pg.wait_for_timeout(200)
    # 날짜별 설정 (폰)
    await open_choice(pg); await pick_choice(pg, 'kid')
    info2 = await pg.evaluate("""() => { const s=document.querySelector('.sheet'); const acc=document.querySelector('.pdf-day-acc[data-pdf-day="2027-01-05"]');
      const grid=acc.querySelector('.pdf-pick-grid'); const ar=acc.getBoundingClientRect(); const gr=grid.getBoundingClientRect();
      const btns=[...acc.querySelectorAll('.pdf-ph')]; const firstRow = btns.slice(0,4).map(b=>Math.round(b.getBoundingClientRect().top));
      return { docSw: document.documentElement.scrollWidth, sheetSw: s.scrollWidth, sheetCw: s.clientWidth,
        accRight: Math.round(ar.right), sheetRight: Math.round(s.getBoundingClientRect().right), cols: new Set(firstRow).size === 1,
        phW: Math.round(btns[0].getBoundingClientRect().width), btnRight: Math.round(btns[0].getBoundingClientRect().right) }; }""")
    ok('폰 390: 날짜별 설정 시트 가로 넘침 0 · DAY 아코디언 펼침 · 4열 그리드',
       info2['docSw'] <= 390 and info2['sheetSw'] <= info2['sheetCw'] + 1 and info2['cols'] and 68 <= info2['phW'] <= 100
       and info2['accRight'] <= info2['sheetRight'] - 8, info2)
    await pg.click('.pdf-day-acc[data-pdf-day="2027-01-05"] .pdf-ph[aria-pressed="true"]'); await pg.wait_for_timeout(180)
    d1m = await day_state(pg, '2027-01-05')
    ok('폰 390: 날짜별 사진 탭으로 선택 해제 동작(3/4)', d1m['count'] == '3/4', d1m['count'])
    await clear_toasts(pg)
    await pg.screenshot(path=os.path.join(OUT, '08-setup-mobile-kid-day.png'))
    await pg.click('#pdfSetupGo'); await pg.wait_for_timeout(500); await wait_pdf_ready(pg)
    kp = await kid_preview(pg)
    mob = await pg.evaluate("""() => { const r=document.getElementById('printRoot'); const pages=[...r.querySelectorAll('.pdf-page')];
      return { open: !r.hidden, zoom: parseFloat(getComputedStyle(r.querySelector('.pdf-pages')).zoom || '1'),
        pageW: +pages[0].getBoundingClientRect().width.toFixed(1), docSw: document.documentElement.scrollWidth }; }""")
    ok('폰 390: 미리보기 열림 · 화면 폭에 맞춰 축소(zoom<1 · pageW≤380 · 가로 넘침 0) · 제목 "아이의 생각"(이름 빈 기본) · 8쪽',
       kp['n'] == 8 and all(p['h3'] == ['📝 아이의 생각'] for p in kp['pages']) and mob['open'] and mob['zoom'] < 1
       and mob['pageW'] <= 380 and mob['docSw'] <= 390, mob)
    await pg.evaluate("FT.PDF.close(); 0"); await pg.wait_for_timeout(200)
    ok('폰: 콘솔 오류 · pageerror · 4xx/5xx 0', len(errs) == 0, errs[:4])
    await ctx.close()


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def start_local():
    srv = ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietHandler, directory=ROOT))
    port = srv.server_address[1]
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return 'http://127.0.0.1:%d/' % port


async def main():
    global BASE
    if BASE in ('local', 'LOCAL', 'LOCAL/'):
        BASE = start_local()
    print('BASE', BASE, '\nOUT', OUT, flush=True)
    async with async_playwright() as p:
        env = dict(os.environ)
        libp = '/workspace/.local/browserlibs'
        if os.path.isdir(libp):
            env['LD_LIBRARY_PATH'] = libp + ((':' + env['LD_LIBRARY_PATH']) if env.get('LD_LIBRARY_PATH') else '')
        b = await p.chromium.launch(args=['--force-color-profile=srgb'], env=env)
        await run_desktop(b)
        await run_mobile(b)
        await b.close()
    good = sum(1 for r in results if r[0])
    print('\n=== RESULT %d / %d PASS ===' % (good, len(results)), flush=True)
    fails = [r for r in results if not r[0]]
    for r in fails:
        print('FAILED:', r[1], '—', r[2], flush=True)
    sys.exit(0 if not fails else 1)


if __name__ == '__main__':
    asyncio.run(main())
