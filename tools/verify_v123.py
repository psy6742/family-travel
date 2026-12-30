# -*- coding: utf-8 -*-
"""우리 가족 여행 기록 v1.2.3 검증 — 로컬/라이브 공용 Playwright 테스트

사용:  python3 tools/verify_v123.py [BASE_URL|local] [OUT_DIR]
   BASE_URL 기본값 https://psy6742.github.io/family-travel/   ('local' 이면 로컬 서버 자동 기동)
   OUT_DIR  기본값 /workspace/downloads/family-travel-v123/live

검사 항목 (v1.2.3 — 6건 + 하얀 PDF):
 1) 설정 ‘아이 용돈 탭’ 한 줄 스위치(긴 설명 없음) · 켰을 때 어른 경비 하위 탭 / 아이 모드 상단 탭 ‘💰 아이’
 2) 폰 경비 버튼 3등분 [＋ 경비 추가][📷 영수증 인식][💱 환율 계산기] (390·360px 동일 폭)
    · 환율 계산기: 환전 기록 1건=9.434원/엔 → ¥1,000 = ₩9,434 · 여러 건이면 받은 외화 가중평균(9.804 → ₩9,804)
    · 환전 기록 없음/국내 여행 안내
 3) 폰 어른 모드 쓴 돈·환전·받은 돈 모달 = 보통 경비 입력 폼(.field/.input) 컴팩트 · 360px 칸 넘침 0
    · 아이 모드 💰 아이 탭(전 .alw-body) md5 == c634f77c5acec74b1e7180332ab8a27c 그대로 · 아이 모드 모달 .alw-modal 유지
 4) 헤더 ⚙️ 왼쪽 🎫 (배지 없음) → 항공·교통 관리(추가·수정·삭제·모바일 체크인 링크) → 추가/수정 모달(3칩+9필드)
    · trip.tickets 저장 · id 별 자동 합치기(추가 보존·늦은 updatedAt 우선·삭제 tombstone) · 내보내기 포함
 5) 폰 상단 237.47 → 194~200px · 헤더~여행 배너~4탭~날짜 줄~빠른 바~날짜 머리~숙소 바~일정 카드 사이 모두 6px
    · 390·360 가로 넘침 0 · 겹침 0 · 360 사진 줄 잘림 0
 6) 🖨️ PDF 만들기: 어른용 책자(9p = 요약 1 + 날짜별 8) · 아이용 일기장(8p)
    · 순백색 #FFFFFF · @page A4 · 용돈·추억 지도 없음 · OSM 타일 + 번호 핀 ①②③④ + 점선 경로
    · 어른: 첫 장 총 경비·숙소·항공·전체 여정 날짜 칩 / 날짜별 DAY 타임라인 & 사진 4컷 /
            하단 3칸(그날의 경비 내역 · 그날의 동선 지도 · 아이의 오늘의 생각 → 없으면 그날 산 쇼핑)
    · 아이: 날짜별 제목 배너 · 대표 사진 4컷 폴라로이드 · 그날 갔던 곳 ①~④ · 왼쪽 오늘의 생각 · 오른쪽 지도
    · window.print() 1회 호출 · page.pdf() 페이지 수 9/8 · AI 호출 0
 7) sw.js family-travel-v1.2.3 · family-travel- 접두사 한정 정리 · 콘솔/페이지/HTTP 오류 0
"""
import asyncio, base64, hashlib, json, os, re, sys, threading
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from urllib.parse import urlparse
from playwright.async_api import async_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'https://psy6742.github.io/family-travel/'
if BASE not in ('local', 'LOCAL', 'LOCAL/'):
    if not BASE.endswith('/'):
        BASE += '/'
OUT = sys.argv[2] if len(sys.argv) > 2 else '/workspace/downloads/family-travel-v123/live'
os.makedirs(OUT, exist_ok=True)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
KID_BODY_MD5_V121 = 'c634f77c5acec74b1e7180332ab8a27c'

results = []
def ok(name, cond, extra=''):
    results.append((bool(cond), name, str(extra)))
    print(('PASS ' if cond else 'FAIL ') + name + ((' — ' + str(extra)) if extra != '' else ''), flush=True)
    return bool(cond)

def seed_js(mode='adult', allow=False):
    return """() => {
      const st = FT.Demo.build(); st.currentTripId = st.trips[0].id;
      localStorage.setItem('ft_v1', JSON.stringify(st));
      localStorage.setItem('ft_settings_v1', JSON.stringify({mode:'%s', modeChosen:true, deviceId:'verify-v123', allowanceOn:%s}));
    }""" % (mode, 'true' if allow else 'false')

async def clear_toasts(pg):
    try:
        await pg.evaluate("const r=document.getElementById('toastRoot'); if(r) r.innerHTML='';")
    except Exception:
        pass

async def route_external(pg):
    async def nomi(route):
        await route.fulfill(status=200, content_type='application/json', body='[]')
    await pg.route(re.compile(r'nominatim\.openstreetmap\.org'), nomi)

def collect(errs, pg, reqs=None):
    pg.on('console', lambda m: errs.append('console.error: ' + m.text) if m.type == 'error' else None)
    pg.on('pageerror', lambda e: errs.append('pageerror: ' + str(e)))
    pg.on('response', lambda r: errs.append('http ' + str(r.status) + ' ' + r.url) if r.status >= 400 else None)
    if reqs is not None:
        pg.on('request', lambda r: reqs.append(r.url))

async def wait_tiles(pg, root='#printRoot', max_ms=12000):
    step = 300
    waited = 0
    while waited < max_ms:
        st = await pg.evaluate("""(root) => { const r=document.querySelector(root); if(!r) return {n:0, loaded:0, imgs:0, imgLoaded:0};
          const t=[...r.querySelectorAll('img.pdf-tile')]; const im=[...r.querySelectorAll('.pdf-pola img')];
          return {n:t.length, loaded:t.filter(i=>i.complete&&i.naturalWidth>0).length, imgs:im.length, imgLoaded:im.filter(i=>i.complete&&i.naturalWidth>0).length}; }""", root)
        if st['n'] > 0 and st['loaded'] >= st['n'] and st['imgLoaded'] >= st['imgs']:
            return st
        await pg.wait_for_timeout(step); waited += step
    return await pg.evaluate("""(root) => { const r=document.querySelector(root); const t=[...r.querySelectorAll('img.pdf-tile')]; const im=[...r.querySelectorAll('.pdf-pola img')];
      return {n:t.length, loaded:t.filter(i=>i.complete&&i.naturalWidth>0).length, imgs:im.length, imgLoaded:im.filter(i=>i.complete&&i.naturalWidth>0).length}; }""", root)

GEOM_JS = """() => {
  const q = (s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return {t:+r.top.toFixed(2), b:+r.bottom.toFixed(2), h:+r.height.toFixed(2), l:+r.left.toFixed(1), r:+r.right.toFixed(1), w:+r.width.toFixed(2)}; };
  const cards = [...document.querySelectorAll('.icards .icard')];
  const cgaps = cards.slice(1).map((c, i) => +(c.getBoundingClientRect().top - cards[i].getBoundingClientRect().bottom).toFixed(2));
  return {
    head: q('.ph-head'), trip: q('.trip'), tabs: q('.tabs'), dates: q('.dates-bar'), quick: q('.quickbar'),
    dayhead: q('.day-head'), stay: q('.stay-bar'), icards: q('.icards'), cards: cards.length, cgaps: cgaps,
    topEnd: q('.dates-bar') ? +q('.dates-bar').b.toFixed(2) : null,
    gaps: { head_trip: +(q('.trip').t - q('.ph-head').b).toFixed(2), trip_tabs: +(q('.tabs').t - q('.trip').b).toFixed(2),
      tabs_dates: +(q('.dates-bar').t - q('.tabs').b).toFixed(2), dates_quick: +(q('.quickbar').t - q('.dates-bar').b).toFixed(2),
      quick_dayhead: +(q('.day-head').t - q('.quickbar').b).toFixed(2),
      dayhead_stay: q('.stay-bar') ? +(q('.stay-bar').t - q('.day-head').b).toFixed(2) : null,
      stay_cards: (q('.stay-bar') && q('.icards')) ? +(q('.icards').t - q('.stay-bar').b).toFixed(2) : null },
    scrollW: document.documentElement.scrollWidth, iw: innerWidth,
    thumbsClip: [...document.querySelectorAll('.icard-thumbs')].filter(e => e.scrollWidth > e.clientWidth + 1).length,
    headerOverlap: (() => { const hd=document.querySelector('.ph-head'); const b=hd.querySelector('.brand').getBoundingClientRect(); const t=hd.querySelector('.head-tools').getBoundingClientRect(); return b.right > t.left; })(),
    headOverflow: (() => { const hd=document.querySelector('.ph-head'); return hd.scrollWidth > hd.clientWidth + 1; })()
  };
}"""


# ============================================================ 폰 390×844
async def run_phone(b, all_reqs):
    errs, reqs = [], []
    ctx = await b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2)
    pg = await ctx.new_page()
    collect(errs, pg, reqs)
    await route_external(pg)
    resp = await pg.goto(BASE, wait_until='networkidle')
    ok('폰: HTTP 200', resp.status == 200, resp.status)
    await pg.evaluate('document.fonts.ready'); await pg.wait_for_timeout(300)
    await pg.evaluate(seed_js('adult', False))
    await pg.reload(wait_until='networkidle'); await pg.wait_for_timeout(500)

    base = await pg.evaluate("""() => ({
      mapo: document.fonts.check("16px 'MapoPeacefull'"),
      bg: getComputedStyle(document.body).backgroundColor,
      logo: (() => { const i=document.querySelector('.ph-head .logo-img'); return i ? i.getAttribute('src') : null; })(),
      tickets: (FT.Store.currentTrip().tickets || []).length,
      ticketCodes: (FT.Store.currentTrip().tickets || []).map(t => t.kind + ':' + t.code)
    })""")
    ok('마포한아름 글꼴 · 🍑 피치 크림 배경 · 좌상단 앱 아이콘 유지', base['mapo'] and base['bg'] == 'rgb(255, 249, 245)' and base['logo'] == 'icons/icon-192.png', base)
    ok('trip.tickets 예시 2건(가는 편 KE703 · 오는 편 KE704) 정규화', base['tickets'] == 2 and base['ticketCodes'] == ['out:KE703', 'back:KE704'], base['ticketCodes'])

    sw = await pg.evaluate("fetch('sw.js').then(r => r.text())")
    ok("sw.js 캐시 'family-travel-v1.2.3' · family-travel- 접두사 한정 정리 · tickets.js·pdf-print.js 프리캐시",
       "const CACHE = 'family-travel-v1.2.3'" in sw and "k.startsWith('family-travel-')" in sw and "k !== CACHE" in sw
       and "'./js/tickets.js'" in sw and "'./js/pdf-print.js'" in sw, '')

    # ── 헤더 🎫 (⚙️ 바로 왼쪽 · 배지 없음)
    head = await pg.evaluate("""() => {
      const tools=[...document.querySelectorAll('.head-tools > *')];
      const tk=document.querySelector('.head-tools [data-act="open-tickets"]');
      const gear=document.querySelector('.head-tools [data-act="open-settings"]');
      const tr=tk.getBoundingClientRect(), gr=gear.getBoundingClientRect();
      return { n:tools.length, order:tools.map(x=>x.getAttribute('data-act')||x.className), tkText:tk.textContent.trim(), tkHTML:tk.innerHTML.trim(),
        tkR:+tr.right.toFixed(1), gearL:+gr.left.toFixed(1), gap:+(gr.left-tr.right).toFixed(1), tkW:+tr.width.toFixed(1), tkH:+tr.height.toFixed(1),
        badgeLike:/\\d/.test(tk.textContent) || tk.querySelectorAll('span,b,i').length > 0 };
    }""")
    ok('헤더: ⚙️ 바로 왼쪽 🎫 버튼 · 건수 배지 없음', head['order'][1] == 'open-tickets' and head['order'][2] == 'open-settings' and head['tkText'] == '🎫' and head['tkHTML'] == '🎫' and not head['badgeLike'] and head['gap'] == 5, head)

    # ── 상단 6px 리듬 (날짜 선택 → 숙소 바·일정 카드 보임)
    await pg.click('[data-act="pick-day"][data-date="2027-01-05"]'); await pg.wait_for_timeout(350)
    g = await pg.evaluate(GEOM_JS)
    ok('폰 상단 높이: 237.47 → 194~200px (약 40px 절약)', g['topEnd'] is not None and 194 <= g['topEnd'] <= 200, g['topEnd'])
    gaps = g['gaps']
    ok('세로 줄간격 6px 통일: 헤더↔여행 배너↔4탭↔날짜 줄↔빠른 바↔날짜 머리↔숙소 바↔일정 카드',
       all(abs(gaps[k] - 6) <= 0.51 for k in ('head_trip', 'trip_tabs', 'tabs_dates', 'dates_quick', 'quick_dayhead', 'dayhead_stay', 'stay_cards'))
       and len(g['cgaps']) > 0 and all(abs(x - 6) <= 0.51 for x in g['cgaps']), gaps | {'cards': g['cards'], 'cgaps': g['cgaps']})
    ok('390px: 가로 넘침 0 · 헤더 겹침 0 · 사진 줄 잘림 0', g['scrollW'] == 390 and not g['headerOverlap'] and not g['headOverflow'] and g['thumbsClip'] == 0, {'sw': g['scrollW'], 'thumbsClip': g['thumbsClip']})
    await clear_toasts(pg)
    await pg.screenshot(path=os.path.join(OUT, '01-phone-6px-header.png'))

    # ── 설정: 아이 용돈 탭 한 줄 스위치
    await pg.click('[data-act="open-settings"]'); await pg.wait_for_timeout(350)
    setinfo = await pg.evaluate("""() => { const sw=document.getElementById('setAllow'); const row=sw.closest('.set-switch-row');
      return { rowTxt: row.innerText.replace(/\\s+/g,' ').trim(), hasSmall: !!row.querySelector('small, .set-switch-txt'), checked: sw.getAttribute('aria-checked'), on: sw.classList.contains('on'),
        sheetHasLong: /켜면 아이 모드|환전·쓴 돈은 전부 직접|아이 용돈 기능/.test(document.querySelector('.sheet').innerText) }; }""")
    ok("설정: ‘아이 용돈 탭’ 라벨 + ON/OFF 스위치만 한 줄 (긴 설명 삭제 · 기본 OFF)",
       setinfo['rowTxt'] == '아이 용돈 탭' and not setinfo['hasSmall'] and not setinfo['sheetHasLong'] and setinfo['checked'] == 'false' and not setinfo['on'], setinfo)

    # 용돈 OFF 면 경비 탭에 아이 칩 없음
    await pg.evaluate("FT.UI.closeAllSheets()"); await pg.wait_for_timeout(150)
    await pg.click('[data-act="tab"][data-tab="expense"]'); await pg.wait_for_timeout(350)
    off = await pg.evaluate("() => ({ chip: document.querySelectorAll('#expAllowChip').length })")
    ok('아이 용돈 탭 OFF: 경비 줄에 💰 아이 칩 없음', off['chip'] == 0, off)

    # 스위치 ON
    await pg.click('[data-act="open-settings"]'); await pg.wait_for_timeout(350)
    await pg.click('#setAllow'); await pg.wait_for_timeout(350)
    onst = await pg.evaluate("""() => { const sw=document.getElementById('setAllow'); return { on: sw.classList.contains('on'), checked: sw.getAttribute('aria-checked'), saved: FT.Store.getSettings().allowanceOn, row: sw.closest('.set-switch-row').innerText.trim() }; }""")
    ok('스위치 ON → 저장 · 켜짐 표시', onst['on'] and onst['checked'] == 'true' and onst['saved'] is True, onst)
    await clear_toasts(pg)
    await pg.screenshot(path=os.path.join(OUT, '04-phone-settings-kid-toggle.png'))
    await pg.evaluate("FT.UI.closeAllSheets()"); await pg.wait_for_timeout(200)

    # ── 경비 탭 3등분 버튼 + 💰 아이 칩
    await pg.evaluate("document.querySelector('.view .chips-scroll').scrollLeft = 99999"); await pg.wait_for_timeout(200)
    chip = await pg.evaluate("""() => { const c=document.getElementById('expAllowChip'); if(!c) return null; const sc=c.closest('.chips-scroll'); return { txt:c.textContent.trim(), inScroll: !!sc, aria:c.getAttribute('aria-label') }; }""")
    ok("켰을 때 경비 하위 탭 이름 ‘💰 아이’ (스크롤 안)", chip and chip['txt'] == '💰 아이' and chip['inScroll'], chip)
    qb = await pg.evaluate("""() => [...document.querySelectorAll('.view .quickbar .qbtn')].map(b => ({ t:b.textContent.trim(), w:+b.getBoundingClientRect().width.toFixed(1), sw:b.scrollWidth, cw:b.clientWidth }))""")
    ok('경비 버튼 3등분: [＋ 경비 추가] [📷 영수증 인식] [💱 환율 계산기] 동일 폭',
       len(qb) == 3 and [x['t'] for x in qb] == ['＋ 경비 추가', '📷 영수증 인식', '💱 환율 계산기'] and max(x['w'] for x in qb) - min(x['w'] for x in qb) <= 0.2
       and all(x['sw'] <= x['cw'] + 1 for x in qb), qb)
    await clear_toasts(pg)
    await pg.screenshot(path=os.path.join(OUT, '03-phone-expense-3btn-fx.png'))

    # ── 환율 계산기 (1건)
    await pg.click('[data-act="open-fx-calc"]'); await pg.wait_for_timeout(300)
    fx0 = await pg.evaluate("""() => ({ title: document.querySelector('.sheet h2').textContent, rate: document.querySelector('.fx-rate') ? document.querySelector('.fx-rate').textContent : null,
      sub: document.querySelector('.fx-sub') ? document.querySelector('.fx-sub').textContent : null })""")
    ok('환율 계산기 열림: 내 환전 기록 기준 평균 환율 9.434원/엔 · 환전 1건 (₩50,000 → ¥5,300)',
       fx0['title'] == '현지 금액 → 우리 돈' and fx0['rate'] == '9.434원/엔' and '환전 1건' in fx0['sub'] and '₩50,000' in fx0['sub'] and '¥5,300' in fx0['sub'], fx0)
    await pg.fill('#fxAmount', '1000'); await pg.wait_for_timeout(150)
    fx1 = await pg.evaluate("() => ({ val: document.getElementById('fxResVal').textContent, sub: document.getElementById('fxResSub').textContent, has: document.getElementById('fxResult').classList.contains('has') })")
    ok('¥1,000 입력 → 즉시 ₩9,434 표시', fx1['val'] == '₩9,434' and fx1['has'] and '1,000 ¥ × 9.434원/엔' in fx1['sub'], fx1)
    await clear_toasts(pg)
    await pg.screenshot(path=os.path.join(OUT, '03b-phone-fx-calculator.png'))
    await pg.fill('#fxAmount', '12345'); await pg.wait_for_timeout(120)
    ok('¥12,345 → ₩116,462 (12345×9.43396 반올림)', (await pg.evaluate("document.getElementById('fxResVal').textContent")) == '₩116,462', await pg.evaluate("document.getElementById('fxResVal').textContent"))
    await pg.click('#fxReset'); await pg.wait_for_timeout(120)
    ok('지우기 → ₩0 · 안내 복귀', (await pg.evaluate("document.getElementById('fxResVal').textContent")) == '₩0', '')
    await pg.click('#fxClose'); await pg.wait_for_timeout(200)

    # ── 가중평균 환율 (두 번째 환전 기록)
    wres = await pg.evaluate("""() => { const t=FT.Store.currentTrip(); FT.Store.addAllowExchange(t, {date:'2027-01-06', place:'도쿄 환전소', krw:100000, rate:'10', rateUnit:'원/엔', foreign:10000, cur:'JPY'}); const i=FT.Allowance.fxRateInfo(t); return {count:i.count, txt:FT.Allowance.fxRateText(i.rate), krw:FT.Allowance.fxKrwOf(i,1000)}; }""")
    ok('여러 번 환전 → 받은 외화 가중평균 (₩150,000 ÷ ¥15,300 = 9.804)', wres['count'] == 2 and wres['txt'] == '9.804' and wres['krw'] == 9804, wres)
    await pg.click('[data-act="open-fx-calc"]'); await pg.wait_for_timeout(250)
    await pg.fill('#fxAmount', '1000'); await pg.wait_for_timeout(150)
    fx2 = await pg.evaluate("""() => ({ lb: document.querySelector('.fx-lb').textContent, rate: document.querySelector('.fx-rate').textContent, sub: document.querySelector('.fx-sub').textContent, val: document.getElementById('fxResVal').textContent })""")
    ok('가중평균 안내 · ¥1,000 → ₩9,804', '가중평균' in fx2['lb'] and fx2['rate'] == '9.804원/엔' and '환전 2건' in fx2['sub'] and '가중평균' in fx2['sub'] and fx2['val'] == '₩9,804', fx2)
    await clear_toasts(pg)
    await pg.screenshot(path=os.path.join(OUT, '12-phone-fx-weighted.png'))
    await pg.click('#fxClose'); await pg.wait_for_timeout(200)

    # ── 환전 기록 없음 (해외) · 국내 여행 안내
    await pg.evaluate("() => { const t=FT.Store.createTrip({title:'빈 해외 여행', kind:'abroad', start:'2027-02-01', end:'2027-02-02'}); window.__tmpTrip1=t.id; FT.App.render(); }")
    await pg.wait_for_timeout(300)
    await pg.click('[data-act="open-fx-calc"]'); await pg.wait_for_timeout(250)
    emptyfx = await pg.evaluate("() => ({ txt: document.querySelector('.sheet').innerText.replace(/\\s+/g,' '), amount: !!document.getElementById('fxAmount') })")
    ok('환전 기록이 없으면 안내 문구 (계산칸 없음)', '환전 기록이 아직 없어요' in emptyfx['txt'] and not emptyfx['amount'], emptyfx['txt'][:90])
    await clear_toasts(pg)
    await pg.screenshot(path=os.path.join(OUT, '13-phone-fx-empty.png'))
    await pg.click('#fxClose'); await pg.wait_for_timeout(150)
    await pg.evaluate("""() => { const t=FT.Store.createTrip({title:'국내 테스트', kind:'domestic', start:'2027-02-03', end:'2027-02-04'}); window.__tmpTrip2=t.id; FT.App.render(); }""")
    await pg.wait_for_timeout(250)
    await pg.click('[data-act="open-fx-calc"]'); await pg.wait_for_timeout(250)
    domfx = await pg.evaluate("() => document.querySelector('.sheet').innerText.replace(/\\s+/g,' ')")
    ok('국내 여행이면 원화 전용 안내', '국내 여행은 원화(₩)로만 써요' in domfx, domfx[:70])
    await pg.click('#fxClose'); await pg.wait_for_timeout(150)
    await pg.evaluate("""() => { FT.Store.setCurrentTrip('demo-trip'); FT.Store.deleteTrip(window.__tmpTrip1); FT.Store.deleteTrip(window.__tmpTrip2); FT.App.render(); }""")
    await pg.wait_for_timeout(350)

    # ── 어른 모드 💰 아이 (컴팩트) + 어른용 모달
    await pg.click('[data-act="tab"][data-tab="expense"]'); await pg.wait_for_timeout(300)
    await pg.evaluate("document.querySelector('.view .chips-scroll').scrollLeft = 99999"); await pg.wait_for_timeout(150)
    await pg.click('#expAllowChip'); await pg.wait_for_timeout(300)
    alw = await pg.evaluate("""() => { const c=document.querySelector('.alw-compact'); return { compact: !!c, hero: document.querySelectorAll('.alw-hero').length, rows: document.querySelectorAll('#alwSpendList .erow').length,
      bal: document.querySelector('.alw-mini-bal').textContent, sub: [...document.querySelectorAll('.alw-mini-sub span')].map(e=>e.textContent.replace(/\\s+/g,' ').trim()), tg: document.getElementById('alwXToggle').innerText.replace(/\\s+/g,' ').trim() }; }""")
    ok('경비 → 💰 아이: 컴팩트 화면 유지 · 남은 ¥(통합) · 쓴 돈 5줄 · 접힌 환전 기록', alw['compact'] and alw['hero'] == 0 and alw['rows'] == 5 and alw['bal'] == '¥12,650' and alw['sub'] == ['환전 ¥15,300', '쓴 돈 ¥2,650', '우리 돈 ₩150,000'] and '환전 기록 2건' in alw['tg'], alw)
    await clear_toasts(pg)
    await pg.screenshot(path=os.path.join(OUT, '07-phone-adult-allowance-compact.png'))

    # 쓴 돈 추가 모달 (어른용 컴팩트)
    await pg.click('[data-act="allow-spend-add"]'); await pg.wait_for_timeout(300)
    sm = await pg.evaluate("""() => { const s=document.querySelector('.sheet'); const r=s.getBoundingClientRect();
      const labels=[...s.querySelectorAll('.field > span')].map(x=>x.textContent.trim());
      return { cls:s.className, alwModal:s.classList.contains('alw-modal'), title:s.querySelector('h2').textContent, labels,
        sw:s.scrollWidth, cw:s.clientWidth, h:+r.height.toFixed(1), inputH: s.querySelector('#alwSpAmt') ? +s.querySelector('#alwSpAmt').getBoundingClientRect().height.toFixed(1) : null,
        usesInput: !!s.querySelector('.input#alwSpAmt') && !!s.querySelector('.input#alwSpPlace') && !!s.querySelector('.input#alwSpItem') && !!s.querySelector('.input#alwSpDate'),
        btns:[...s.querySelectorAll('.sheet-foot button')].map(b=>b.textContent.trim()) }; }""")
    ok('어른 쓴 돈 추가 모달: 보통 경비 입력 폼(.field/.input · 40px 칸) · alw-modal 아님 · 칸 넘침 0',
       'alw-adult-form' in sm['cls'] and not sm['alwModal'] and sm['title'] == '쓴 돈 추가' and sm['usesInput'] and sm['inputH'] == 40
       and sm['sw'] <= sm['cw'] and sm['labels'][:4] == ['날짜', '어디서 샀나요', '무엇을 샀나요?', '얼마 (¥ 엔)'] and sm['btns'] == ['계속 추가', '추가하고 닫기'], sm)
    await clear_toasts(pg)
    await pg.screenshot(path=os.path.join(OUT, '08-phone-spend-modal-adult.png'))
    await pg.fill('#alwSpPlace', '검증 가게'); await pg.fill('#alwSpItem', '검증 인형'); await pg.fill('#alwSpAmt', '1,500')
    await pg.click('#alwSave'); await pg.wait_for_timeout(300)
    after = await pg.evaluate("""() => { const t=FT.Store.currentTrip(); const sp=t.allowance.spends; return { n: sp.length, item: sp[sp.length-1], rows: [...document.querySelectorAll('#alwSpendList .erow .etxt b')].map(e=>e.textContent), bal: document.querySelector('.alw-mini-bal').textContent, sec: document.querySelector('.sec-head span').textContent.replace(/\\s+/g,' ').trim() }; }""")
    ok('쓴 돈 추가 → 6건 · 목록·합계·남은 용돈 갱신', after['n'] == 6 and after['item']['item'] == '검증 인형' and after['item']['amount'] == 1500 and '검증 인형' in after['rows'] and after['bal'] == '¥11,150' and after['sec'] == '6건 · ¥4,150', after)
    # 줄 탭 → 고치기 모달
    await pg.click('#alwSpendList .erow:has-text("검증 인형")'); await pg.wait_for_timeout(300)
    em = await pg.evaluate("""() => { const s=document.querySelector('.sheet'); return { cls:s.className, title:s.querySelector('h2').textContent, btns:[...s.querySelectorAll('.sheet-foot button')].map(b=>b.textContent.trim()), amt:document.getElementById('alwSpAmt').value, place:document.getElementById('alwSpPlace').value }; }""")
    ok('쓴 돈 고치기 모달: [삭제][저장] · 값 미리 채움 (어른용 컴팩트)', 'alw-adult-form' in em['cls'] and em['title'] == '쓴 돈 고치기' and em['btns'] == ['삭제', '저장'] and em['amt'] == '1,500' and em['place'] == '검증 가게', em)
    await pg.fill('#alwSpAmt', '500'); await pg.click('#alwSave'); await pg.wait_for_timeout(300)
    edited = await pg.evaluate("() => { const sp=FT.Store.currentTrip().allowance.spends; const x=sp.find(s=>s.item==='검증 인형'); return { amount:x.amount, bal:document.querySelector('.alw-mini-bal').textContent }; }")
    ok('쓴 돈 금액 고치기 → 500 저장 · 남은 용돈 ¥12,150', edited['amount'] == 500 and edited['bal'] == '¥12,150', edited)

    # 환전 기록 추가 모달 (어른용 컴팩트)
    await pg.click('[data-act="allow-exchange-add"]'); await pg.wait_for_timeout(300)
    xm = await pg.evaluate("""() => { const s=document.querySelector('.sheet'); const labels=[...s.querySelectorAll('.field > span')].map(x=>x.textContent.trim());
      return { cls:s.className, alwModal:s.classList.contains('alw-modal'), title:s.querySelector('h2').textContent, labels, sw:s.scrollWidth, cw:s.clientWidth, h:+s.getBoundingClientRect().height.toFixed(1),
        usesInput: ['alwExDate','alwExPlace','alwExKrw','alwExRate','alwExYen'].every(id => !!s.querySelector('.input#'+id)), btns:[...s.querySelectorAll('.sheet-foot button')].map(b=>b.textContent.trim()) }; }""")
    ok('어른 환전 기록 추가 모달: 컴팩트 폼(날짜·곳·원화·환율·최종 외화) · alw-modal 아님 · 칸 넘침 0',
       'alw-adult-form' in xm['cls'] and not xm['alwModal'] and xm['title'] == '환전 기록 추가' and xm['usesInput'] and xm['sw'] <= xm['cw']
       and xm['labels'] == ['📅 언제 환전했나요', '🏦 어디서 환전했나요', '원화 (₩)', '환율 (원/엔)', '최종 외화 (¥ 엔)'] and xm['btns'] == ['계속 추가', '추가하고 닫기'], xm)
    await clear_toasts(pg)
    await pg.screenshot(path=os.path.join(OUT, '09-phone-exchange-modal-adult.png'))
    await pg.fill('#alwExDate', '2027-01-06'); await pg.fill('#alwExPlace', '검증 환전소'); await pg.fill('#alwExKrw', '20,000'); await pg.fill('#alwExRate', '9.1'); await pg.fill('#alwExYen', '2,200')
    await pg.click('#alwSave'); await pg.wait_for_timeout(300)
    xa = await pg.evaluate("() => { const t=FT.Store.currentTrip(); const ex=t.allowance.exchanges; return { n:ex.length, last:ex[ex.length-1], bal:document.querySelector('.alw-mini-bal').textContent, toast:document.getElementById('toastRoot').innerText.trim() }; }")
    ok('환전 기록 추가 → 3건 · ₩20,000 → ¥2,200 저장', xa['n'] == 3 and xa['last']['place'] == '검증 환전소' and xa['last']['krw'] == 20000 and xa['last']['foreign'] == 2200 and xa['bal'] == '¥14,350', xa)

    # ── 🎫 항공·교통 관리
    await pg.evaluate("FT.UI.closeAllSheets()"); await pg.wait_for_timeout(200)
    await pg.click('[data-act="open-tickets"]'); await pg.wait_for_timeout(350)
    tm = await pg.evaluate("""() => { const s=document.querySelector('.sheet'); const cards=[...s.querySelectorAll('.tk-card')];
      return { title:s.querySelector('h2').textContent, kick:s.querySelector('.sheet-kicker').textContent, n:cards.length,
        kinds: cards.map(c=>c.querySelector('.tk-kind').textContent.trim()), codes: cards.map(c=>c.querySelector('.tk-code').textContent.trim()),
        times: cards.map(c=>c.querySelector('.tk-time').textContent.trim()), routes: cards.map(c=>c.querySelector('.tk-route').textContent.trim()),
        checkins: cards.map(c=>{ const a=c.querySelector('.tk-checkin'); return a ? { txt:a.textContent.trim(), href:a.getAttribute('href'), tgt:a.getAttribute('target'), rel:a.getAttribute('rel') } : null; }),
        btns: cards.map(c=>[...c.querySelectorAll('.tk-btn')].map(b=>b.textContent.trim())), add: s.querySelector('#tkAdd') ? s.querySelector('#tkAdd').textContent.trim() : null, sw:s.scrollWidth, cw:s.clientWidth }; }""")
    ok('🎫 버튼 → 항공·교통 관리 시트: 가는 편 KE703 · 오는 편 KE704 · 모바일 체크인 링크 · 고치기/삭제 · ＋ 추가',
       tm['title'] == '항공·교통 관리' and tm['n'] == 2 and tm['kinds'] == ['🛫 가는 편', '🛬 오는 편'] and tm['codes'] == ['KE703', 'KE704']
       and tm['checkins'][0]['txt'] == '📱 모바일 체크인' and tm['checkins'][0]['href'] == 'https://www.koreanair.com/' and tm['checkins'][0]['tgt'] == '_blank' and tm['checkins'][0]['rel'] == 'noopener'
       and tm['btns'][0] == ['✎ 고치기', '🗑 삭제'] and tm['add'] == '＋ 항공·교통 추가' and tm['sw'] <= tm['cw'], tm)
    await clear_toasts(pg)
    await pg.screenshot(path=os.path.join(OUT, '02-phone-ticket-modal.png'))

    await pg.click('#tkAdd'); await pg.wait_for_timeout(300)
    tf = await pg.evaluate("""() => { const ss=[...document.querySelectorAll('.sheet')]; const s=ss[ss.length-1]; const labels=[...s.querySelectorAll('.field > span')].map(x=>x.textContent.trim());
      return { title:s.querySelector('h2').textContent, seg:[...s.querySelectorAll('#tkKind button')].map(b=>b.textContent.trim()), labels,
        cats:[...s.querySelectorAll('#tkCat option')].map(o=>o.textContent.trim()), sw:s.scrollWidth, cw:s.clientWidth, h:+s.getBoundingClientRect().height.toFixed(1) }; }""")
    ok('항공·교통 추가 모달: 가는 편·오는 편·경유·이동 칩 + 구분·편명·차편·출발/도착 시각·출발지→도착지·예약번호·체크인 링크·메모',
       tf['title'] == '항공·교통 추가' and tf['seg'] == ['🛫 가는 편', '🛬 오는 편', '🚉 경유·이동']
       and all(x in tf['labels'] for x in ['구분', '편명·차편', '출발 시각', '도착 시각', '출발지 → 도착지', '예약번호 (선택)', '모바일 체크인 링크 (선택)', '메모 (선택)'])
       and any('항공' in c for c in tf['cats']) and tf['sw'] <= tf['cw'], tf)
    await clear_toasts(pg)
    await pg.screenshot(path=os.path.join(OUT, '02b-phone-ticket-add.png'))
    await pg.click('#tkKind [data-v="via"]')
    await pg.select_option('#tkCat', '기차')
    await pg.fill('#tkCode', 'NEX 41')
    await pg.fill('#tkDep', '1500'); await pg.fill('#tkArr', '1600')
    await pg.evaluate("document.getElementById('tkDep').dispatchEvent(new Event('change')); document.getElementById('tkArr').dispatchEvent(new Event('change'));")
    await pg.fill('#tkFrom', '나리타공항'); await pg.fill('#tkTo', '도쿄역')
    await pg.fill('#tkBooking', 'XYZ9'); await pg.fill('#tkUrl', 'https://example.com/checkin'); await pg.fill('#tkMemo', '리무진')
    await pg.click('#tkSave'); await pg.wait_for_timeout(350)
    ta = await pg.evaluate("""() => { const t=FT.Store.currentTrip(); const s=[...document.querySelectorAll('.sheet')].pop();
      const cards=[...s.querySelectorAll('.tk-card')]; return { n:t.tickets.length, list: t.tickets.map(x=>[x.kind,x.cat,x.code,x.depTime,x.arrTime,x.from,x.to,x.booking,x.checkinUrl,x.memo]),
        order: cards.map(c=>c.querySelector('.tk-code').textContent.trim()), viaCard: cards[1] ? cards[1].innerText.replace(/\\s+/g,' ').trim() : '' }; }""")
    ok('항공·교통 추가 저장 → 3건 (가는 편 → 경유·이동 → 오는 편 순서) · 1500→15:00 자동 콜론 · 값 저장',
       ta['n'] == 3 and ta['order'] == ['KE703', 'NEX 41', 'KE704'] and ta['list'][2] == ['via', '기차', 'NEX 41', '15:00', '16:00', '나리타공항', '도쿄역', 'XYZ9', 'https://example.com/checkin', '리무진']
       and '경유·이동' in ta['viaCard'] and '15:00 → 16:00' in ta['viaCard'] and '모바일 체크인' in ta['viaCard'], ta)

    # 수정
    await pg.click('.tk-card:has-text("NEX 41") [data-t="edit"]'); await pg.wait_for_timeout(300)
    ef = await pg.evaluate("""() => { const s=[...document.querySelectorAll('.sheet')].pop(); return { title:s.querySelector('h2').textContent, code:document.getElementById('tkCode').value, segOn: s.querySelector('#tkKind button.on') ? s.querySelector('#tkKind button.on').textContent.trim() : null, btns:[...s.querySelectorAll('.sheet-foot button')].map(b=>b.textContent.trim()) }; }""")
    ok('고치기 모달: 제목 · 값 미리 채움 · 경유·이동 선택 · [삭제][저장]', ef['title'] == '항공·교통 고치기' and ef['code'] == 'NEX 41' and ef['segOn'] == '🚉 경유·이동' and ef['btns'] == ['삭제', '저장'], ef)
    await pg.fill('#tkCode', 'NEX 43'); await pg.click('#tkSave'); await pg.wait_for_timeout(350)
    ed = await pg.evaluate("""() => { const t=FT.Store.currentTrip(); const x=t.tickets.find(k=>k.code==='NEX 43'); const s=[...document.querySelectorAll('.sheet')].pop(); return { found:!!x, ts: x ? x.updatedAt : 0, codes:[...s.querySelectorAll('.tk-code')].map(e=>e.textContent.trim()) }; }""")
    ok('항공·교통 고치기 → NEX 43 저장 · 목록 갱신 · updatedAt 기록', ed['found'] and ed['ts'] > 0 and ed['codes'] == ['KE703', 'NEX 43', 'KE704'], ed)

    # 삭제 (확인 → tombstone)
    await pg.click('.tk-card:has-text("NEX 43") [data-t="del"]'); await pg.wait_for_timeout(300)
    cf = await pg.evaluate("() => { const ss=[...document.querySelectorAll('.sheet')]; const s=ss[ss.length-1]; return { title:s.querySelector('h2').textContent, ok:s.querySelector('[data-r=ok]') ? s.querySelector('[data-r=ok]').textContent.trim() : null }; }")
    ok('삭제 확인 창', cf['ok'] == '지우기' and '항공·교통' in cf['title'], cf)
    await pg.click('[data-r="ok"]'); await pg.wait_for_timeout(350)
    dl = await pg.evaluate("""() => { const t=FT.Store.currentTrip(); const s=[...document.querySelectorAll('.sheet')].pop(); return { n:t.tickets.length, codes:t.tickets.map(x=>x.code), cards:[...s.querySelectorAll('.tk-card')].length, tombstones: Object.keys(t.deleted||{}).length }; }""")
    ok('삭제 → 2건 · 목록에서 사라짐 · 삭제 표시(tombstone) 기록', dl['n'] == 2 and dl['codes'] == ['KE703', 'KE704'] and dl['cards'] == 2 and dl['tombstones'] >= 1, dl)
    await pg.evaluate("FT.UI.closeAllSheets()"); await pg.wait_for_timeout(200)

    # 동기화 합치기 · 내보내기 · 레거시 호환
    mg = await pg.evaluate("""() => {
      const mk = (upd, tickets, deleted) => { const st=FT.Demo.build(); st.trips[0].updatedAt=upd; st.trips[0].tickets=tickets; st.trips[0].deleted=deleted||{}; return st; };
      const s1 = mk(100, [{id:'tk-m1', kind:'out', cat:'항공', code:'A1', updatedAt:100}]);
      const s2 = mk(300, [{id:'tk-m1', kind:'out', cat:'항공', code:'A2', updatedAt:200}, {id:'tk-m2', kind:'back', cat:'기차', code:'B1', updatedAt:150}]);
      const m = FT.Store.mergeStates(s1, s2);
      const mt = (m.trips[0].tickets||[]).map(x => x.id + ':' + x.code + ':' + x.updatedAt).sort();
      const s3 = mk(600, [{id:'tk-m3', kind:'via', cat:'버스', code:'C1', updatedAt:500}], {'tk-m2': 500});
      const m2 = FT.Store.mergeStates(s2, s3);
      const mt2 = (m2.trips[0].tickets||[]).map(x => x.code).sort();
      const ex = JSON.parse(FT.Store.exportJson());
      return { merged: mt, merged2: mt2, exported: (ex.state.trips[0].tickets||[]).length,
        tmp: (() => { const t=FT.Store.createTrip({title:'레거시 확인', kind:'domestic', start:'2027-03-01', end:'2027-03-01'}); const n=Array.isArray(t.tickets) ? t.tickets.length : -1; FT.Store.setCurrentTrip('demo-trip'); FT.Store.deleteTrip(t.id); return n; })() };
    }""")
    ok('자동 합치기(id별): 양쪽 항공·교통 보존 · 같은 id 는 늦은 updatedAt(A2) · 삭제 tombstone 우선(m2 제외)',
       mg['merged'] == ['tk-m1:A2:200', 'tk-m2:B1:150'] and mg['merged2'] == ['A2', 'C1'], mg)
    ok('내보내기 JSON 에 tickets 포함 · 새 여행 trip.tickets 빈 배열 호환', mg['exported'] == 2 and mg['tmp'] == 0, mg)

    # ── 🖨️ PDF 선택 시트 (폰)
    await pg.click('[data-act="open-settings"]'); await pg.wait_for_timeout(300)
    btnpdf = await pg.evaluate("() => { const b=document.getElementById('btnPdf'); return b ? b.textContent.trim() : null; }")
    ok('설정에 🖨️ PDF 만들기 버튼', btnpdf is not None and 'PDF 만들기' in btnpdf, btnpdf)
    await pg.click('#btnPdf'); await pg.wait_for_timeout(350)
    ch = await pg.evaluate("""() => { const s=document.querySelector('.sheet'); return { title:s.querySelector('h2').textContent, opts:[...s.querySelectorAll('.pdf-opt')].map(b=>({k:b.getAttribute('data-pdf'), t:b.innerText.replace(/\\s+/g,' ').trim().slice(0,60)})), settingsGone: !document.getElementById('btnPdf') }; }""")
    ok('PDF 선택 시트: 어른용 책자 / 아이용 일기장', ch['title'] == '어떤 책자로 만들까요?' and len(ch['opts']) == 2 and [o['k'] for o in ch['opts']] == ['adult', 'kid'] and '어른용 책자' in ch['opts'][0]['t'] and '아이용 일기장' in ch['opts'][1]['t'] and ch['settingsGone'], ch)
    await clear_toasts(pg)
    await pg.screenshot(path=os.path.join(OUT, '10-pdf-choice.png'))
    await pg.click('[data-pdf="adult"]'); await pg.wait_for_timeout(1000)
    ph = await pg.evaluate("""() => { const r=document.getElementById('printRoot'); const pages=[...r.querySelectorAll('.pdf-page')];
      return { open: !r.hidden, type: r.getAttribute('data-type'), n: pages.length, bg: getComputedStyle(pages[0]).backgroundColor, toolbar: document.getElementById('pdfPrintBtn') ? document.getElementById('pdfPrintBtn').textContent.trim() : null,
        zoom: parseFloat(getComputedStyle(r.querySelector('.pdf-pages')).zoom || '1'), docSw: document.documentElement.scrollWidth, iw: innerWidth, pageW: +pages[0].getBoundingClientRect().width.toFixed(1) }; }""")
    ok('폰에서 어른용 책자 미리보기: 9장(요약 1 + 날짜 8) · 순백색 · 인쇄 버튼 · 화면 폭에 맞춰 축소(가로 넘침 0)',
       ph['open'] and ph['type'] == 'adult' and ph['n'] == 9 and ph['bg'] == 'rgb(255, 255, 255)' and '인쇄 · PDF 저장' in (ph['toolbar'] or '')
       and ph['docSw'] <= 390 and ph['zoom'] < 1 and ph['pageW'] <= 380, ph)
    await pg.click('#pdfCloseBtn'); await pg.wait_for_timeout(250)
    ok('PDF 미리보기 닫기', await pg.evaluate("document.getElementById('printRoot').hidden === true"))

    ai = [u for u in reqs if re.search(r'generativelanguage|generativemini|aiplatform|openai|anthropic', u, re.I)]
    ok('폰: AI 호출 0 (PDF·항공·환율 포함)', len(ai) == 0, ai[:3])
    ok('폰: 콘솔 오류 · pageerror · 4xx/5xx 0', len(errs) == 0, errs[:4])
    all_reqs.extend(reqs)
    await ctx.close()


# ============================================================ 폰 360×780
async def run_360(b):
    errs = []
    ctx = await b.new_context(viewport={'width': 360, 'height': 780}, device_scale_factor=2)
    pg = await ctx.new_page()
    collect(errs, pg)
    await route_external(pg)
    await pg.goto(BASE, wait_until='networkidle'); await pg.evaluate('document.fonts.ready')
    await pg.evaluate(seed_js('adult', True)); await pg.reload(wait_until='networkidle'); await pg.wait_for_timeout(500)
    await pg.click('[data-act="pick-day"][data-date="2027-01-05"]'); await pg.wait_for_timeout(350)
    g = await pg.evaluate(GEOM_JS)
    gaps = g['gaps']
    ok('360px: 상단 높이 194~200px · 6px 리듬 · 가로 넘침 0 · 헤더 겹침 0 · 사진 줄 잘림 0',
       g['topEnd'] is not None and 194 <= g['topEnd'] <= 200 and abs(gaps['head_trip'] - 6) <= 0.51 and abs(gaps['stay_cards'] - 6) <= 0.51
       and g['scrollW'] == 360 and not g['headerOverlap'] and not g['headOverflow'] and g['thumbsClip'] == 0, {k: g[k] for k in ('topEnd', 'scrollW', 'headerOverlap', 'headOverflow', 'thumbsClip')})
    await clear_toasts(pg)
    await pg.screenshot(path=os.path.join(OUT, '01b-phone-360-header.png'))
    await pg.click('[data-act="tab"][data-tab="expense"]'); await pg.wait_for_timeout(350)
    qb = await pg.evaluate("""() => [...document.querySelectorAll('.view .quickbar .qbtn')].map(b => ({ t:b.textContent.trim(), w:+b.getBoundingClientRect().width.toFixed(1), sw:b.scrollWidth, cw:b.clientWidth }))""")
    ok('360px 경비 3등분 버튼 동일 폭 · 글자 넘침 0', len(qb) == 3 and max(x['w'] for x in qb) - min(x['w'] for x in qb) <= 0.2 and all(x['sw'] <= x['cw'] + 1 for x in qb), qb)
    await pg.evaluate("document.querySelector('.view .chips-scroll').scrollLeft = 99999"); await pg.wait_for_timeout(150)
    await pg.click('#expAllowChip'); await pg.wait_for_timeout(300)
    await pg.click('[data-act="allow-spend-add"]'); await pg.wait_for_timeout(300)
    sm = await pg.evaluate("""() => { const s=document.querySelector('.sheet'); const r=s.getBoundingClientRect(); const ins=[...s.querySelectorAll('input')]; return { sw:s.scrollWidth, cw:s.clientWidth, h:+r.height.toFixed(1), out: ins.filter(i=>{ const q=i.getBoundingClientRect(); return q.left < r.left - 0.5 || q.right > r.right + 0.5; }).length, docSw: document.documentElement.scrollWidth }; }""")
    ok('360px 어른 쓴 돈 추가 모달: 칸 넘침 0 · 입력칸 시트 밖 0', sm['sw'] <= sm['cw'] and sm['out'] == 0 and sm['docSw'] == 360 and sm['h'] <= 780, sm)
    await clear_toasts(pg); await pg.screenshot(path=os.path.join(OUT, '14-phone-360-spend-modal.png'))
    await pg.evaluate("FT.UI.closeAllSheets()"); await pg.wait_for_timeout(150)
    await pg.click('[data-act="allow-exchange-add"]'); await pg.wait_for_timeout(300)
    xm = await pg.evaluate("""() => { const s=document.querySelector('.sheet'); const r=s.getBoundingClientRect(); const ins=[...s.querySelectorAll('input')]; return { sw:s.scrollWidth, cw:s.clientWidth, h:+r.height.toFixed(1), out: ins.filter(i=>{ const q=i.getBoundingClientRect(); return q.left < r.left - 0.5 || q.right > r.right + 0.5; }).length, docSw: document.documentElement.scrollWidth }; }""")
    ok('360px 어른 환전 기록 모달: 칸 넘침 0 · 입력칸 시트 밖 0', xm['sw'] <= xm['cw'] and xm['out'] == 0 and xm['docSw'] == 360 and xm['h'] <= 780, xm)
    await clear_toasts(pg); await pg.screenshot(path=os.path.join(OUT, '15-phone-360-exchange-modal.png'))
    await pg.evaluate("FT.UI.closeAllSheets()"); await pg.wait_for_timeout(150)
    await pg.click('[data-act="open-tickets"]'); await pg.wait_for_timeout(250)
    await pg.click('#tkAdd'); await pg.wait_for_timeout(300)
    tf = await pg.evaluate("""() => { const s=[...document.querySelectorAll('.sheet')].pop(); const seg=[...s.querySelectorAll('#tkKind button')]; return { sw:s.scrollWidth, cw:s.clientWidth, segOver: seg.filter(b=>b.scrollWidth > b.clientWidth + 1).length, h:+s.getBoundingClientRect().height.toFixed(1) }; }""")
    ok('360px 항공·교통 추가 모달: 넘침 0 · 3칩 글자 넘침 0', tf['sw'] <= tf['cw'] and tf['segOver'] == 0, tf)
    await pg.evaluate("FT.UI.closeAllSheets()"); await pg.wait_for_timeout(150)
    ok('360px: 콘솔 오류 · pageerror · 4xx/5xx 0', len(errs) == 0, errs[:4])
    await ctx.close()


# ============================================================ 아이 패드 1180 · 1024
async def run_kid(b, w, h, shot_prefix=None):
    errs = []
    ctx = await b.new_context(viewport={'width': w, 'height': h}, device_scale_factor=1)
    pg = await ctx.new_page()
    collect(errs, pg)
    await route_external(pg)
    await pg.goto(BASE, wait_until='networkidle'); await pg.evaluate('document.fonts.ready')
    await pg.evaluate(seed_js('kid', True)); await pg.reload(wait_until='networkidle'); await pg.wait_for_timeout(500)
    tabs = await pg.evaluate("() => [...document.querySelectorAll('.pad-tab')].map(t => t.textContent.replace(/\\s+/g,' ').trim())")
    ok(f'아이 모드 {w}: 상단 탭 이름 ‘💰 아이’ (v1.2.1 ‘용돈’ 아님)', any('아이' in t for t in tabs) and not any('용돈' in t for t in tabs), tabs)
    await pg.click('[data-act="kid-tab"][data-tab="allowance"]'); await pg.wait_for_timeout(450)
    kb = await pg.evaluate("() => { const b=document.querySelector('.alw-body'); return b ? b.outerHTML : null; }")
    md5 = hashlib.md5(kb.encode('utf-8')).hexdigest() if kb else ''
    ok(f'아이 모드 {w}: 💰 아이 탭(저금통 대시보드) v1.2.1 그대로 (alw-body md5 일치)', md5 == KID_BODY_MD5_V121, md5)
    lay = await pg.evaluate("""() => ({ hero: document.querySelector('.alw-hero') ? +document.querySelector('.alw-hero').getBoundingClientRect().height.toFixed(1) : 0,
      tiles: document.querySelectorAll('.alw-tile').length, sw: document.documentElement.scrollWidth, iw: innerWidth, sh: document.documentElement.scrollHeight, ih: innerHeight })""")
    ok(f'아이 모드 {w}: 용돈 대시보드 레이아웃 · 가로 넘침 0', lay['hero'] == 152 and lay['tiles'] == 2 and lay['sw'] == w, lay)
    if shot_prefix:
        await clear_toasts(pg)
        await pg.screenshot(path=os.path.join(OUT, shot_prefix + '-ipad-kid-allowance-unchanged.png'))
    await pg.click('[data-act="allow-spend-add"]'); await pg.wait_for_timeout(350)
    km = await pg.evaluate("""() => { const s=document.querySelector('.sheet'); const inp=s.querySelector('.alw-mfields input'); return { cls:s.className, alwModal:s.classList.contains('alw-modal'), w:+s.getBoundingClientRect().width.toFixed(1), h2:s.querySelector('h2').textContent,
      font: inp ? getComputedStyle(inp).fontSize : null, hasAlwFields: !!s.querySelector('.alw-mthree .alw-mcard') }; }""")
    ok(f'아이 모드 {w}: 쓴 돈 추가 모달은 기존 큰 alw-modal 그대로 (32px 글씨)', km['alwModal'] and km['h2'] == '쓴 돈 추가' and km['hasAlwFields'] and km['font'] == '32px', km)
    if shot_prefix:
        await clear_toasts(pg)
        await pg.screenshot(path=os.path.join(OUT, shot_prefix + '-ipad-kid-spend-modal-unchanged.png'))
    ok(f'아이 모드 {w}: 콘솔 오류 · pageerror · 4xx/5xx 0', len(errs) == 0, errs[:4])
    await ctx.close()


# ============================================================ PDF (데스크톱 900×1200, A4 794px = zoom 1)
async def run_pdf(b, all_reqs):
    errs, reqs = [], []
    ctx = await b.new_context(viewport={'width': 900, 'height': 1200}, device_scale_factor=2)
    pg = await ctx.new_page()
    collect(errs, pg, reqs)
    await route_external(pg)
    await pg.goto(BASE, wait_until='networkidle'); await pg.evaluate('document.fonts.ready')
    await pg.evaluate(seed_js('adult', True)); await pg.reload(wait_until='networkidle'); await pg.wait_for_timeout(500)
    await pg.evaluate("window.__printed = 0; window.print = () => { window.__printed++; }; 0")

    # ---------- 어른용 책자
    await pg.evaluate("FT.PDF.openPreview('adult')"); await pg.wait_for_timeout(400)
    tiles = await wait_tiles(pg)
    ok('어른 PDF: 지도 OSM 타일 · 사진 모두 로드', tiles['n'] >= 8 and tiles['loaded'] == tiles['n'] and tiles['imgLoaded'] == tiles['imgs'], tiles)
    ad = await pg.evaluate("""() => { const r=document.getElementById('printRoot'); const pages=[...r.querySelectorAll('.pdf-page')]; const txt=r.querySelector('.pdf-pages').innerText;
      const p0=pages[0], p1=pages[1], p3=pages[3];
      const cellHeads = (p) => [...p.querySelectorAll('.pdf-cell h3')].map(h=>h.textContent.trim());
      const pins = [...p1.querySelectorAll('.pdf-pin-dot')].map(e=>e.textContent.trim());
      const tileSrcs = [...p1.querySelectorAll('img.pdf-tile')].map(i=>i.getAttribute('src'));
      return {
        n: pages.length, widths: pages.map(p=>+p.getBoundingClientRect().width.toFixed(1)), heights: pages.map(p=>+p.getBoundingClientRect().height.toFixed(1)),
        bgs: [...new Set(pages.map(p=>getComputedStyle(p).backgroundColor))],
        overflow: pages.map((p,i)=>[i, p.scrollHeight > p.clientHeight + 1]).filter(x=>x[1]).map(x=>x[0]),
        childOver: pages.map((p,i)=>{ const pr=p.getBoundingClientRect(); let over=false; [...p.children].forEach(c=>{ if (c.getBoundingClientRect().bottom > pr.bottom - 8) over = true; }); return over ? i : -1; }).filter(i=>i>=0),
        banned: /용돈|추억\\s*지도/.test(txt), allowanceEls: r.querySelectorAll('.alw-compact,.alw-hero').length,
        p0: { text: p0.innerText, chips: p0.querySelectorAll('.pdf-chip').length, overview: p0.querySelectorAll('.pdf-ov').length },
        p1: { head: cellHeads(p1), pola: p1.querySelectorAll('.pdf-pola').length, polaImgs: p1.querySelectorAll('.pdf-pola img').length, tl: p1.querySelectorAll('.pdf-tl-item').length,
          pins: pins, lines: p1.querySelectorAll('.pdf-map-svg polyline').length, tiles: tileSrcs.length, tileOk: tileSrcs.every(s=>s.indexOf('https://tile.openstreetmap.org/')===0),
          expRows: p1.querySelectorAll('.pdf-exp-row').length, diary: (p1.querySelector('.pdf-diary')||{innerText:''}).innerText.trim(), day: p1.innerText.replace(/\\s+/g,' ').slice(0,160) },
        p3: { head: cellHeads(p3), shop: p3.querySelectorAll('.pdf-shop-row').length, hasDiary: !!p3.querySelector('.pdf-diary'), text: p3.innerText.replace(/\\s+/g,' ').slice(0,200) },
        active: document.getElementById('printBtn') ? true : false
      }; }""")
    ok('어른용 책자: 1 + 8 = 9장 · A4 794px 폭 · 모두 순백색 rgb(255,255,255)', ad['n'] == 9 and all(w == 794 for w in ad['widths']) and ad['bgs'] == ['rgb(255, 255, 255)'], {'n': ad['n'], 'w': ad['widths'][0], 'bgs': ad['bgs']})
    ok('어른 PDF: 페이지 내용 넘침 0 · 잘림 0', len(ad['overflow']) == 0 and len(ad['childOver']) == 0, {'overflow': ad['overflow'], 'childOver': ad['childOver']})
    ok('어른 PDF: 용돈 · 추억 지도 제외', ad['banned'] is False and ad['allowanceEls'] == 0, {'banned': ad['banned']})
    ok('어른 PDF 첫 장: 총 경비 · 숙소 · 항공 + 전체 여정 날짜 칩 8개 + 일별 개요 8줄',
       all(x in ad['p0']['text'] for x in ['총 경비', '숙소', '항공', '전체 여정', '₩185,000', '¥86,170', '미나토구 카이간 숙소', 'KE703', 'KE704'])
       and ad['p0']['chips'] == 8 and ad['p0']['overview'] == 8, {'chips': ad['p0']['chips'], 'ov': ad['p0']['overview']})
    ok('어른 PDF DAY 1: 타임라인 4곳 · 사진 4컷(폴라로이드) · 하단 3칸 (경비 내역 · 동선 지도 · 아이의 오늘의 생각)',
       ad['p1']['tl'] == 4 and ad['p1']['pola'] == 4 and ad['p1']['polaImgs'] == 4
       and ad['p1']['head'] == ['💰 그날의 경비 내역', '🗺️ 그날의 동선 지도', '🧒 아이의 오늘의 생각']
       and ad['p1']['expRows'] == 5 and '드디어 도쿄에 왔어요' in ad['p1']['diary'], {'head': ad['p1']['head'], 'tl': ad['p1']['tl'], 'pola': ad['p1']['pola']})
    ok('어른 PDF 동선 지도: 알록달록한 OSM 타일 + 번호 핀 1~4 (①→②→③→④) + 🏨 숙소 핀 + 점선 경로',
       ad['p1']['tiles'] >= 1 and ad['p1']['tileOk'] and ad['p1']['pins'] == ['🏨', '1', '2', '3', '4'] and ad['p1']['lines'] == 2, {'pins': ad['p1']['pins'], 'tiles': ad['p1']['tiles'], 'lines': ad['p1']['lines']})
    ok('어른 PDF 아이 글 없는 날(1/7) → 하단 셋째 칸이 🛍️ 그날 산 쇼핑으로 자동 대체',
       ad['p3']['head'] == ['💰 그날의 경비 내역', '🗺️ 그날의 동선 지도', '🛍️ 그날 산 쇼핑'] and not ad['p3']['hasDiary'] and ad['p3']['shop'] >= 1, {'head': ad['p3']['head'], 'shop': ad['p3']['shop']})

    pages = await pg.query_selector_all('.pdf-page')
    await pages[0].scroll_into_view_if_needed(); await pg.wait_for_timeout(150)
    await pages[0].screenshot(path=os.path.join(OUT, '05-pdf-adult-white.png'))
    await pages[1].scroll_into_view_if_needed(); await pg.wait_for_timeout(150)
    await pages[1].screenshot(path=os.path.join(OUT, '05b-pdf-adult-day.png'))
    await pages[3].scroll_into_view_if_needed(); await pg.wait_for_timeout(150)
    await pages[3].screenshot(path=os.path.join(OUT, '05c-pdf-adult-shopping-day.png'))

    await pg.click('#pdfPrintBtn'); await pg.wait_for_timeout(700)
    printed = await pg.evaluate("window.__printed")
    ok('어른 PDF: 🖨️ 인쇄 · PDF 저장 → window.print() 1회', printed == 1, printed)
    pdfbytes = await pg.pdf(format='A4', print_background=True, prefer_css_page_size=True)
    cnt = pdfbytes.count(b'/Type /Page') - pdfbytes.count(b'/Type /Pages')
    ok('어른 PDF: 인쇄 미디어 page.pdf() 페이지 수 9', cnt == 9, cnt)
    await pg.evaluate("FT.PDF.close()"); await pg.wait_for_timeout(200)

    # ---------- 아이용 일기장
    await pg.evaluate("FT.PDF.openPreview('kid')"); await pg.wait_for_timeout(400)
    tiles2 = await wait_tiles(pg)
    ok('아이 PDF: 지도 OSM 타일 · 사진 모두 로드', tiles2['n'] >= 8 and tiles2['loaded'] == tiles2['n'] and tiles2['imgLoaded'] == tiles2['imgs'], tiles2)
    kd = await pg.evaluate("""() => { const r=document.getElementById('printRoot'); const pages=[...r.querySelectorAll('.pdf-page')]; const txt=r.querySelector('.pdf-pages').innerText;
      const p0=pages[0], p2=pages[2];
      const pins = [...p0.querySelectorAll('.pdf-pin-dot')].map(e=>e.textContent.trim());
      return { n: pages.length, widths: pages.map(p=>+p.getBoundingClientRect().width.toFixed(1)), bgs:[...new Set(pages.map(p=>getComputedStyle(p).backgroundColor))],
        overflow: pages.map((p,i)=>[i, p.scrollHeight > p.clientHeight + 1]).filter(x=>x[1]).map(x=>x[0]),
        childOver: pages.map((p,i)=>{ const pr=p.getBoundingClientRect(); let over=false; [...p.children].forEach(c=>{ if (c.getBoundingClientRect().bottom > pr.bottom - 8) over = true; }); return over ? i : -1; }).filter(i=>i>=0),
        banned: /용돈|추억\\s*지도/.test(txt),
        p0: { text: p0.innerText, banner: p0.querySelector('.pdf-kid-banner') ? p0.querySelector('.pdf-kid-banner').innerText.replace(/\\s+/g,' ').trim() : '',
          pola: p0.querySelectorAll('.pdf-pola').length, polaImgs: p0.querySelectorAll('.pdf-pola img').length,
          places: p0.querySelectorAll('.pdf-place').length, placeNums: [...p0.querySelectorAll('.pdf-place-num')].map(e=>e.textContent.trim()),
          heads: [...p0.querySelectorAll('.pdf-cell h3')].map(h=>h.textContent.trim()),
          diary: (p0.querySelector('.pdf-kid-diary-text')||{innerText:''}).innerText.trim(),
          pins: pins, lines: p0.querySelectorAll('.pdf-map-svg polyline').length, tiles: p0.querySelectorAll('img.pdf-tile').length },
        p2: { placeNums: [...p2.querySelectorAll('.pdf-place-num')].map(e=>e.textContent.trim()), empty: !!p2.querySelector('.pdf-kid-diary-empty'), polaEmpty: p2.querySelectorAll('.pdf-pola.empty').length, polaImgs: p2.querySelectorAll('.pdf-pola img').length } }; }""")
    ok('아이용 일기장: 날짜별 8장 · 794px A4 · 모두 순백색', kd['n'] == 8 and all(w == 794 for w in kd['widths']) and kd['bgs'] == ['rgb(255, 255, 255)'], {'n': kd['n'], 'bgs': kd['bgs']})
    ok('아이 PDF: 페이지 내용 넘침 0 · 잘림 0', len(kd['overflow']) == 0 and len(kd['childOver']) == 0, {'overflow': kd['overflow'], 'childOver': kd['childOver']})
    ok('아이 PDF: 용돈 · 추억 지도 제외', kd['banned'] is False, kd['banned'])
    ok('아이 PDF 1장: 제목 배너 + 대표 사진 4컷(폴라로이드 4장) + 그날 갔던 곳 ①~④ + 왼쪽 오늘의 생각 + 오른쪽 지도',
       '나의 여행 일기' in kd['p0']['banner'] and '2027.1 도쿄 가족여행' in kd['p0']['banner'] and 'DAY 1' in kd['p0']['banner']
       and kd['p0']['pola'] == 4 and kd['p0']['polaImgs'] == 4 and kd['p0']['places'] == 4 and kd['p0']['placeNums'] == ['①', '②', '③', '④']
       and kd['p0']['heads'] == ['📝 아이의 오늘의 생각', '🗺️ 그날의 일정 경로 지도'] and '드디어 도쿄에 왔어요' in kd['p0']['diary'], {'banner': kd['p0']['banner'][:60], 'heads': kd['p0']['heads'], 'nums': kd['p0']['placeNums']})
    ok('아이 PDF 지도: OSM 타일 + 번호 핀 1~4 + 🏨 숙소 핀 + 점선 경로',
       kd['p0']['tiles'] >= 1 and kd['p0']['pins'] == ['🏨', '1', '2', '3', '4'] and kd['p0']['lines'] == 2, {'pins': kd['p0']['pins'], 'tiles': kd['p0']['tiles']})
    ok('아이 PDF 1/7(아이 글 없음): 빈 일기 줄 안내 + 사진 2컷 빈 폴라로이드 · 그날 갔던 곳 ①~③',
       kd['p2']['empty'] and kd['p2']['polaEmpty'] == 2 and kd['p2']['polaImgs'] == 2 and kd['p2']['placeNums'] == ['①', '②', '③'], kd['p2'])
    pages = await pg.query_selector_all('.pdf-page')
    await pages[0].scroll_into_view_if_needed(); await pg.wait_for_timeout(150)
    await pages[0].screenshot(path=os.path.join(OUT, '06-pdf-kid-white.png'))
    await pages[2].scroll_into_view_if_needed(); await pg.wait_for_timeout(150)
    await pages[2].screenshot(path=os.path.join(OUT, '06b-pdf-kid-day3.png'))
    pdfbytes2 = await pg.pdf(format='A4', print_background=True, prefer_css_page_size=True)
    cnt2 = pdfbytes2.count(b'/Type /Page') - pdfbytes2.count(b'/Type /Pages')
    ok('아이 PDF: 인쇄 미디어 page.pdf() 페이지 수 8', cnt2 == 8, cnt2)

    # 외부 요청: OSM 타일 · 글꼴 CDN · 같은 주소만 (AI 0)
    ext = sorted(set(urlparse(u).netloc for u in reqs if not u.startswith(BASE)))
    ai = [u for u in reqs if re.search(r'generativelanguage|generativemini|aiplatform|openai|anthropic', u, re.I)]
    allowed = {'tile.openstreetmap.org', 'cdn.jsdelivr.net', ''}
    ok('PDF: 외부 요청은 OSM 타일·글꼴 CDN 뿐 · AI 호출 0', set(ext).issubset(allowed) and len(ai) == 0, {'ext': ext, 'ai': ai[:3]})
    ok('PDF: 콘솔 오류 · pageerror · 4xx/5xx 0', len(errs) == 0, errs[:4])
    all_reqs.extend(reqs)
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
    all_reqs = []
    async with async_playwright() as p:
        env = dict(os.environ)
        libp = '/workspace/.local/browserlibs'
        if os.path.isdir(libp):
            env['LD_LIBRARY_PATH'] = libp + ((':' + env['LD_LIBRARY_PATH']) if env.get('LD_LIBRARY_PATH') else '')
        b = await p.chromium.launch(args=['--force-color-profile=srgb'], env=env)
        await run_phone(b, all_reqs)
        await run_360(b)
        await run_kid(b, 1180, 820, shot_prefix='11')
        await run_kid(b, 1024, 768, shot_prefix=None)
        await run_pdf(b, all_reqs)
        await b.close()
    ai_all = [u for u in all_reqs if re.search(r'generativelanguage|generativemini|aiplatform|openai|anthropic', u, re.I)]
    ok('전체: AI 호출 0건 (PDF·항공·환율 계산기 포함)', len(ai_all) == 0, ai_all[:3])
    good = sum(1 for r in results if r[0])
    print('\n=== RESULT %d / %d PASS ===' % (good, len(results)), flush=True)
    fails = [r for r in results if not r[0]]
    for r in fails:
        print('FAILED:', r[1], '—', r[2], flush=True)
    sys.exit(0 if not fails else 1)

if __name__ == '__main__':
    asyncio.run(main())
