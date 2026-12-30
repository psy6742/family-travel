# -*- coding: utf-8 -*-
"""우리 가족 여행 기록 v1.2.5 검증 — 로컬/라이브 공용 Playwright 테스트

사용:  python3 tools/verify_v125.py [BASE_URL|local] [OUT_DIR]
   BASE_URL 기본값 https://psy6742.github.io/family-travel/   ('local' 이면 로컬 서버 자동 기동)
   OUT_DIR  기본값 /workspace/downloads/family-travel-v125/live

검사 항목 (v1.2.5 — 7건 + 추가 #8):
 1) 💱 환율 계산기 컴팩트 개편 — 통화+여행 기본 통화로(한 줄) · 여행 지역 자동 설정 칩 · 큰 금액 칸+단위
    · 빠른 금액 칩 4개(100·500·1,000·5,000) · 한 줄 결과 · 작은 출처 한 줄(누르면 인라인 환율 수정 · 평소 숨김)
    · [닫기][＋ 이 금액으로 경비 추가] → 경비 추가 모달에 현지 금액·통화·환율 메모 채움 · 아이 용돈과 완전 분리
 2) 아이용·어른용 PDF — 시간 + 이모지 + 장소명 세로 타임라인 통일 · 긴 장소명 줄바꿈(잘림 0)
 3) PDF 공통 — 시간이 비어 있는 일정은 '시간 미정' 없이 시간 칸을 비우고 장소 이름만 (전수 0건)
 4) PDF 인쇄 — @page 여유(295mm)로 1장 요약판 page.pdf() 딱 1쪽(1/1) · 어른 9쪽 · 아이 8쪽
 5) 아이 모드 💰 아이 탭 — 환전 기록 ↔ 쓴 돈 기록 헤더·안쪽 박스 시작 y Δ≤1px (1180·1024 · 빈 상태/기록 상태)
 6) 아이 모드 `쓴 돈 추가` 모달 재디자인 — 2열 겹침 0 · 이모지 칸 · ① 번지 삭제 → 💰 얼마 · 아담한 3줄 카드형
 7) 아이 모드 `환전 기록 추가` 모달 — 2열 겹침 0 (iOS date 최소폭 대비 CSS 실측)
 8) 🎫 항공·교통 캡처 왕복·다구간 — extractTicket legs 배열 · 터미널 병합(인천 T1) · 공통 PNR · 미리보기 카드
    · 체크 선택 · [모두 저장하기] 한 번에 2건 저장 · 예전 단일 객체 응답 하위 호환
 + 버전 family-travel-v1.2.5 · 파비콘 ?v=125 · 콘솔/pageerror/4xx 0 · 가족 사진 AI 전송 0 · 실제 예약번호 0
"""
import asyncio, hashlib, json, os, re, sys, threading
from datetime import datetime, timezone
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from urllib.parse import urlparse
from playwright.async_api import async_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'https://psy6742.github.io/family-travel/'
if BASE not in ('local', 'LOCAL', 'LOCAL/'):
    if not BASE.endswith('/'):
        BASE += '/'
OUT = sys.argv[2] if len(sys.argv) > 2 else '/workspace/downloads/family-travel-v125/live'
os.makedirs(OUT, exist_ok=True)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
KID_BODY_MD5_V121 = 'c634f77c5acec74b1e7180332ab8a27c'
ICON_PNG = os.path.join(ROOT, 'icons', 'favicon-32.png')

FX_UNIX = int(datetime(2026, 12, 30, 6, 0, tzinfo=timezone.utc).timestamp())
FX_BODY = json.dumps({
    'result': 'success', 'base_code': 'KRW',
    'time_last_update_unix': FX_UNIX, 'time_next_update_unix': FX_UNIX + 86400,
    'rates': {'JPY': 0.1056, 'USD': 0.00075, 'EUR': 0.00069, 'CNY': 0.00543, 'TWD': 0.0238,
              'THB': 0.025, 'VND': 19.2, 'HKD': 0.00583, 'SGD': 0.001, 'GBP': 0.00057,
              'AUD': 0.00114, 'PHP': 0.0435}
})

results = []
def ok(name, cond, extra=''):
    results.append((bool(cond), name, str(extra)))
    print(('PASS ' if cond else 'FAIL ') + name + ((' — ' + str(extra)) if extra != '' else ''), flush=True)
    return bool(cond)

def seed_js(mode='adult', allow=True):
    return """() => {
      const st = FT.Demo.build(); st.currentTripId = st.trips[0].id;
      localStorage.setItem('ft_v1', JSON.stringify(st));
      localStorage.setItem('ft_settings_v1', JSON.stringify({mode:'%s', modeChosen:true, deviceId:'verify-v125', allowanceOn:%s}));
      try { localStorage.removeItem('ft_fx_rates_v1'); } catch(e) {}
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

async def route_fx(pg):
    async def fx_ok(route):
        await route.fulfill(status=200, content_type='application/json', body=FX_BODY)
    await pg.route(re.compile(r'open\.er-api\.com'), fx_ok)

def collect(errs, pg, reqs=None, fx_resps=None):
    pg.on('console', lambda m: errs.append('console.error: ' + m.text) if m.type == 'error' else None)
    pg.on('pageerror', lambda e: errs.append('pageerror: ' + str(e)))
    pg.on('response', lambda r: errs.append('http ' + str(r.status) + ' ' + r.url) if r.status >= 400 and not re.search(r'open\.er-api\.com', r.url) else None)
    if fx_resps is not None:
        pg.on('response', lambda r: fx_resps.append({'url': r.url, 'status': r.status}) if re.search(r'open\.er-api\.com', r.url) else None)
    if reqs is not None:
        pg.on('request', lambda r: reqs.append(r.url))

async def wait_tiles(pg, root='#printRoot', max_ms=15000):
    step = 300; waited = 0
    js = """(root) => { const r=document.querySelector(root); if(!r) return {n:0, loaded:0, imgs:0, imgLoaded:0, s1:0, s1Loaded:0};
      const t=[...r.querySelectorAll('img.pdf-tile')]; const im=[...r.querySelectorAll('.pdf-pola img')]; const s1=[...r.querySelectorAll('.pdf-s1-photo img')];
      return {n:t.length, loaded:t.filter(i=>i.complete&&i.naturalWidth>0).length, imgs:im.length, imgLoaded:im.filter(i=>i.complete&&i.naturalWidth>0).length,
        s1:s1.length, s1Loaded:s1.filter(i=>i.complete&&i.naturalWidth>0).length}; }"""
    while waited < max_ms:
        st = await pg.evaluate(js, root)
        if st['n'] == st['loaded'] and st['imgs'] == st['imgLoaded'] and st['s1'] == st['s1Loaded']:
            return st
        await pg.wait_for_timeout(step); waited += step
    return await pg.evaluate(js, root)

# ============================================================ 폰 390×844 — 환율 계산기 컴팩트 + 경비 추가 연동
async def run_phone(b, summary):
    errs, reqs, fx_resps = [], [], []
    ctx = await b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2)
    pg = await ctx.new_page()
    collect(errs, pg, reqs, fx_resps)
    await route_external(pg)
    await route_fx(pg)
    resp = await pg.goto(BASE, wait_until='networkidle')
    ok('폰: HTTP 200', resp.status == 200, resp.status)
    await pg.evaluate('document.fonts.ready'); await pg.wait_for_timeout(300)
    await pg.evaluate(seed_js('adult', True))
    await pg.reload(wait_until='networkidle'); await pg.wait_for_timeout(500)

    # 버전·캐시
    sw = await pg.evaluate("fetch('sw.js').then(r => r.text())")
    ok("버전: sw.js 캐시 'family-travel-v1.2.5' · family-travel- 접두사 한정 정리 · tickets/pdf-print/allowance 프리캐시",
       "const CACHE = 'family-travel-v1.2.5'" in sw and "k.startsWith('family-travel-')" in sw and "k !== CACHE" in sw
       and "'./js/tickets.js'" in sw and "'./js/pdf-print.js'" in sw and "'./js/allowance.js'" in sw, '')
    fav = await pg.evaluate("""() => [...document.querySelectorAll('link[rel*="icon"]')].map(l => l.getAttribute('href'))""")
    ok('버전: 파비콘 3종 ?v=125 캐시 갱신', len(fav) == 3 and all('?v=125' in x for x in fav), fav)
    photos_js = open(os.path.join(ROOT, 'js', 'photos.js'), encoding='utf-8').read()
    ok('🔒 js/photos.js 에 AI(Gemini) 호출 코드 0줄 (가족 사진은 AI 경로를 지나지 않는다)',
       not re.search(r'generativelanguage|generative-?ai|gemini|FT\.AI|inlineData|extractShopping|parseReceipt|extractTicket', photos_js, re.I), '')

    # 경비 탭 → 환율 계산기
    await pg.click('[data-act="tab"][data-tab="expense"]'); await pg.wait_for_timeout(350)
    noallow = await pg.evaluate("() => { const t = FT.Store.currentTrip(); delete t.allowance; return !('allowance' in t); }")
    await pg.evaluate("FT.FX.clearCache(); FT.App.render(); 0"); await pg.wait_for_timeout(250)
    await pg.click('[data-act="open-fx-calc"]')
    for _ in range(50):
        st = await pg.evaluate("() => ({ cache: !!FT.FX.loadCache(), line: (document.getElementById('fxRateLine')||{}).textContent })")
        if st['cache'] and st['line'] and st['line'] != '–':
            break
        await pg.wait_for_timeout(200)
    await pg.wait_for_timeout(200)

    fx = await pg.evaluate("""() => { const c = FT.FX.loadCache(); const r = c ? c.krwPer.JPY : 0;
      const s = document.querySelector('.sheet'); const sr = s.getBoundingClientRect();
      const sel = document.getElementById('fxCur'), trip = document.getElementById('fxTripCur');
      const selR = sel.getBoundingClientRect(), tripR = trip.getBoundingClientRect();
      const amt = document.getElementById('fxAmount'), row = document.querySelector('.fx-amtrow');
      const unit = document.getElementById('fxUnitShown'); const unitR = unit.getBoundingClientRect();
      const chips = [...document.querySelectorAll('[data-fx-amt]')].map(x => ({ t: x.textContent.trim(), n: +x.getAttribute('data-fx-amt'), w: +x.getBoundingClientRect().width.toFixed(1) }));
      const link = document.querySelector('.fx-credit a');
      const edit = document.getElementById('fxEditRow'), rateBtn = document.getElementById('fxRateToggle');
      const cr = document.querySelector('.fx-credit').getBoundingClientRect();
      const fr = document.querySelector('.fx-foot').getBoundingClientRect();
      return { title: s.querySelector('h2').textContent.trim(), kicker: s.querySelector('.sheet-kicker').textContent.trim(),
        cur: sel.value, tripHidden: trip.hidden, tripTxt: trip.textContent.trim(), sameRow: Math.abs(selR.top - tripR.top) < 3 && tripR.left > selR.right - 1,
        tripOn: trip.classList.contains('on'),
        chip: document.getElementById('fxAutoChip').textContent.trim(),
        placeholder: amt.getAttribute('placeholder'), inputFs: parseFloat(getComputedStyle(amt).fontSize), rowH: +row.getBoundingClientRect().height.toFixed(1),
        unitTxt: unit.textContent.trim(), unitRight: unitR.left > row.getBoundingClientRect().left + row.getBoundingClientRect().width * 0.6,
        chips, chipRow: [...document.querySelectorAll('[data-fx-amt]')].every(x => Math.abs(x.getBoundingClientRect().top - document.querySelector('[data-fx-amt]').getBoundingClientRect().top) < 1),
        res: document.getElementById('fxResVal').textContent.trim(), resCls: document.getElementById('fxResult').className,
        rateLine: document.getElementById('fxRateLine').textContent.trim(), dateLine: document.getElementById('fxDateLine').textContent.trim(),
        link: { href: link.getAttribute('href'), text: link.textContent.trim(), rel: link.getAttribute('rel'), tgt: link.getAttribute('target') },
        editHidden: edit.hidden, editDisplay: getComputedStyle(edit).display, rateExpanded: rateBtn.getAttribute('aria-expanded'),
        creditBelowResult: cr.top >= document.getElementById('fxResult').getBoundingClientRect().bottom - 1,
        footBelowCredit: fr.top >= cr.bottom - 1,
        footBtns: [...document.querySelectorAll('.fx-foot button')].map(x => x.textContent.trim()) ,
        sw: s.scrollWidth, cw: s.clientWidth, sheetH: +sr.height.toFixed(1), docSw: document.documentElement.scrollWidth,
        stillNoAllowance: !('allowance' in FT.Store.currentTrip()), r: r, rateFmt: FT.FX.formatRate(r), src: FT.FX.rates().source,
        apiStatus: FT.FX.rates().source }; }""")
    ok('① 환율 계산기: 환전 기록(allowance) 없는 여행에서도 동작 · t.allowance 를 만들지 않음 · 기준환율 캐시',
       noallow and fx['stillNoAllowance'] and fx['r'] > 0 and fx['src'] in ('cache', 'live'), fx['stillNoAllowance'])
    ok('① 컴팩트 상단: 통화 드롭다운 + [여행 기본 통화로] 한 줄 · 여행 지역 자동 설정 → 엔화 (JPY) · 도쿄→JPY 자동',
       fx['title'] == '환율 계산기' and '환율 계산기' in fx['kicker'] and '도쿄' in fx['kicker']
       and fx['cur'] == 'JPY' and fx['tripHidden'] is False and fx['tripTxt'] == '여행 기본 통화로' and fx['sameRow'] and fx['tripOn']
       and fx['chip'] == '여행 지역 자동 설정 → 엔화 (JPY)', {'title': fx['title'], 'kicker': fx['kicker'], 'chip': fx['chip'], 'cur': fx['cur']})
    ok('① 금액 입력칸: 크게(30px) · placeholder 예: 500 · 오른쪽 단위 엔 · 높이 56 · 가로 넘침 0',
       fx['placeholder'] == '예: 500' and fx['inputFs'] >= 28 and fx['rowH'] == 56 and fx['unitTxt'] == '엔' and fx['unitRight']
       and fx['sw'] <= fx['cw'] and fx['docSw'] == 390, {'fs': fx['inputFs'], 'rowH': fx['rowH'], 'sw': fx['sw']})
    ok('① 빠른 금액 칩 4개: 100 · 500 · 1,000 · 5,000 한 줄 같은 폭',
       [c['t'] for c in fx['chips']] == ['100', '500', '1,000', '5,000'] and [c['n'] for c in fx['chips']] == [100, 500, 1000, 5000]
       and fx['chipRow'] and max(c['w'] for c in fx['chips']) - min(c['w'] for c in fx['chips']) <= 0.5, fx['chips'])
    ok('① 결과 박스(비었을 때): 금액을 넣으면 원화로 바로 알려 드려요 · 출처 줄은 결과 아래 · 판 버튼은 맨 아래',
       fx['res'] == '금액을 넣으면 원화로 바로 알려 드려요' and 'has' not in fx['resCls'] and fx['creditBelowResult'] and fx['footBelowCredit'], fx['res'])
    ok('① 작은 출처 한 줄: 100엔 = 947원 · 2026.12.30 기준 · ExchangeRate-API 링크(noopener) · 평소 환율 수정칸 숨김',
       fx['rateLine'] == '100엔 = 947원' and fx['dateLine'] == '2026.12.30 기준' and fx['link']['href'] == 'https://www.exchangerate-api.com'
       and fx['link']['text'] == 'ExchangeRate-API' and fx['link']['rel'] == 'noopener' and fx['link']['tgt'] == '_blank'
       and fx['editHidden'] is True and fx['editDisplay'] == 'none' and fx['rateExpanded'] == 'false', {'rate': fx['rateLine'], 'date': fx['dateLine'], 'link': fx['link']})
    ok('① 하단 버튼 2개: [닫기] [＋ 이 금액으로 경비 추가] · 시트 높이 844 이내',
       fx['footBtns'] == ['닫기', '＋ 이 금액으로 경비 추가'] and fx['sheetH'] <= 844, {'btns': fx['footBtns'], 'h': fx['sheetH']})

    # 빠른 금액 칩 클릭 → 바로 계산
    await pg.click('[data-fx-amt="500"]'); await pg.wait_for_timeout(200)
    q500 = await pg.evaluate("""() => { const c = FT.FX.loadCache(); const r = c.krwPer.JPY; const krw = Math.round(500 * r);
      return { val: document.getElementById('fxResVal').textContent.trim(), sub: document.getElementById('fxResSub').textContent.trim(),
        amt: document.getElementById('fxAmount').value, has: document.getElementById('fxResult').classList.contains('has'),
        on: document.querySelector('[data-fx-amt="500"]').classList.contains('on'), expect: '₩' + krw.toLocaleString('en-US'),
        lines: Math.round(document.getElementById('fxResVal').getBoundingClientRect().height / parseFloat(getComputedStyle(document.getElementById('fxResVal')).lineHeight)) }; }""")
    ok('① 빠른 칩 500 → 금액 500 입력·바로 계산 ₩4,735 · 결과 한 줄 큼직(32px) · 칩 활성 표시',
       q500['amt'] == '500' and q500['val'] == q500['expect'] == '₩4,735' and q500['has'] and q500['on'] and q500['lines'] == 1
       and '500¥ × ' in q500['sub'] and '원/엔' in q500['sub'], q500)
    await clear_toasts(pg)
    await pg.screenshot(path=os.path.join(OUT, '01-fx-compact.png'))

    # 환율 직접 수정: 출처 줄의 환율 글자를 누르면 인라인 입력칸이 열린다
    await pg.click('#fxRateToggle'); await pg.wait_for_timeout(200)
    op = await pg.evaluate("""() => ({ hidden: document.getElementById('fxEditRow').hidden, exp: document.getElementById('fxRateToggle').getAttribute('aria-expanded'),
      val: document.getElementById('fxRateInput').value, focused: document.activeElement && document.activeElement.id === 'fxRateInput',
      resetHidden: document.getElementById('fxRateReset').hidden })""")
    ok('① 환율 글자 누르면 인라인 수정칸 열림 · 현재 기준환율 미리 채움 · 기준값으로 버튼 숨김',
       op['hidden'] is False and op['exp'] == 'true' and op['val'] == fx['rateFmt'] and op['focused'] and op['resetHidden'] is True, op)
    await pg.fill('#fxRateInput', '10'); await pg.wait_for_timeout(200)
    ovr = await pg.evaluate("""() => ({ val: document.getElementById('fxResVal').textContent.trim(), sub: document.getElementById('fxResSub').textContent.trim(),
      line: document.getElementById('fxRateLine').textContent.trim(), date: document.getElementById('fxDateLine').textContent.trim(),
      resetHidden: document.getElementById('fxRateReset').hidden })""")
    ok('① 환율 직접 수정(10원/엔) → ¥500 = ₩5,000 즉시 · 100엔 = 1,000원 · 직접 입력한 환율 · 기준값으로 표시',
       ovr['val'] == '₩5,000' and ovr['line'] == '100엔 = 1,000원' and ovr['date'] == '직접 입력한 환율' and ovr['resetHidden'] is False
       and '10원/엔' in ovr['sub'], ovr)
    await pg.click('#fxRateReset'); await pg.wait_for_timeout(200)
    rst = await pg.evaluate("""() => ({ val: document.getElementById('fxResVal').textContent.trim(), inp: document.getElementById('fxRateInput').value,
      resetHidden: document.getElementById('fxRateReset').hidden, date: document.getElementById('fxDateLine').textContent.trim() })""")
    ok('① 기준값으로 → 기준환율 복귀 · 다시 ₩4,735 · 2026.12.30 기준', rst['val'] == '₩4,735' and rst['inp'] == fx['rateFmt'] and rst['resetHidden'] is True and rst['date'] == '2026.12.30 기준', rst)

    # 통화 바꾸기 + 여행 기본 통화로
    await pg.select_option('#fxCur', 'USD'); await pg.wait_for_timeout(250)
    usd = await pg.evaluate("""() => { const c = FT.FX.loadCache(); const r = c.krwPer.USD;
      return { unit: document.getElementById('fxUnitShown').textContent.trim(), chip: document.getElementById('fxAutoChip').textContent.trim(),
        line: document.getElementById('fxRateLine').textContent.trim(), tripOn: document.getElementById('fxTripCur').classList.contains('on'),
        val: document.getElementById('fxResVal').textContent.trim(), expect: '₩' + Math.round(500 * r).toLocaleString('en-US'),
        date: document.getElementById('fxDateLine').textContent.trim(), fmt: FT.FX.formatRate(r) }; }""")
    ok('① 통화 USD → 단위 달러 · 칩 지금은 달러 (USD) · 1달러 = 1,333원 · ¥500 → ₩666,667',
       usd['unit'] == '달러' and '지금은 달러 (USD)' in usd['chip'] and usd['tripOn'] is False and usd['line'] == '1달러 = 1,333원'
       and usd['val'] == usd['expect'] == '₩666,667', usd)
    await pg.click('#fxTripCur'); await pg.wait_for_timeout(200)
    back = await pg.evaluate("""() => ({ cur: document.getElementById('fxCur').value, chip: document.getElementById('fxAutoChip').textContent.trim(),
      tripOn: document.getElementById('fxTripCur').classList.contains('on'), val: document.getElementById('fxResVal').textContent.trim(),
      unit: document.getElementById('fxUnitShown').textContent.trim() })""")
    ok('① [여행 기본 통화로] → 엔화 (JPY) 복귀 · 단위 엔 · 칩 원래대로 · ₩4,735',
       back['cur'] == 'JPY' and back['chip'] == '여행 지역 자동 설정 → 엔화 (JPY)' and back['tripOn'] and back['unit'] == '엔' and back['val'] == '₩4,735', back)

    # ＋ 이 금액으로 경비 추가 → 경비 추가 모달 미리 채움
    await pg.click('#fxAddExpense'); await pg.wait_for_timeout(400)
    pre = await pg.evaluate("""() => { const s=[...document.querySelectorAll('.sheet')].pop(); if(!s) return null;
      return { title: s.querySelector('h2').textContent.trim(), amt: (document.getElementById('exAmount')||{}).value, cur: (document.getElementById('exCur')||{}).value,
        rate: (document.getElementById('exRate')||{}).value, name: (document.getElementById('exName')||{}).value,
        date: (document.getElementById('exDate')||{}).value, rateHint: (s.querySelector('#exRate')||{nextElementSibling:null}).nextElementSibling ? s.querySelector('#exRate').nextElementSibling.textContent : '',
        sheets: document.querySelectorAll('.sheet').length }; }""")
    ok('① ＋ 이 금액으로 경비 추가 → 경비 추가하기 모달 · 금액 500 · 통화 JPY · 환율 메모 947(100엔 = 947원) · 날짜 첫날',
       pre and pre['title'] == '경비 추가하기' and pre['amt'] == '500' and pre['cur'] == 'JPY' and pre['rate'] == '947'
       and pre['name'] == '' and pre['date'] == '2027-01-05' and pre['sheets'] == 1, pre)
    await pg.fill('#exName', '환율 계산기 테스트'); await pg.click('#exSave'); await pg.wait_for_timeout(400)
    after = await pg.evaluate("""() => { const t=FT.Store.currentTrip(); const e=t.expenses.find(x=>x.name==='환율 계산기 테스트');
      return { e: e || null, noAllow: !('allowance' in t), n: t.expenses.length }; }""")
    ok('① 경비 추가 모달 저장 → 현지 500 JPY · 환율 메모 947 그대로 경비에 저장 · 아이 용돈(allowance)은 여전히 없음',
       after['e'] and after['e']['amount'] == 500 and after['e']['cur'] == 'JPY' and after['e']['rateMemo'] == '947' and after['noAllow'], after)

    # 오프라인/실패: 캐시 없음 → 내장 기본값 + 환율 직접 수정 가능
    async def fx_abort(route):
        await route.abort()
    async def fx_ok(route):
        await route.fulfill(status=200, content_type='application/json', body=FX_BODY)
    await pg.unroute(re.compile(r'open\.er-api\.com'))
    await pg.route(re.compile(r'open\.er-api\.com'), fx_abort)
    await pg.evaluate("FT.FX.clearCache(); FT.App.render(); 0"); await pg.wait_for_timeout(200)
    await pg.click('[data-act="open-fx-calc"]'); await pg.wait_for_timeout(1800)
    fb = await pg.evaluate("""() => { return { line: document.getElementById('fxRateLine').textContent.trim(), date: document.getElementById('fxDateLine').textContent.trim(),
      val: (() => { document.querySelector('[data-fx-amt="1000"]').click(); return document.getElementById('fxResVal').textContent.trim(); })(), cache: !!FT.FX.loadCache() }; }""")
    ok('① 오프라인/실패(캐시 없음): 내장 기본값 100엔 = 900원 · 기본값 참고 · ¥1,000 = ₩9,000 · 캐시 없음',
       fb['line'] == '100엔 = 900원' and '기본값' in fb['date'] and fb['val'] == '₩9,000' and fb['cache'] is False, fb)
    await pg.click('#fxClose'); await pg.wait_for_timeout(150)
    await pg.unroute(re.compile(r'open\.er-api\.com'), fx_abort)
    await pg.route(re.compile(r'open\.er-api\.com'), fx_ok)

    ok('폰: 콘솔 오류 · pageerror · 4xx/5xx 0 (일부러 끊은 open.er-api.com 의 ERR_FAILED 만 제외)',
       len([e for e in errs if 'net::ERR_FAILED' not in e]) == 0, [e for e in errs if 'net::ERR_FAILED' not in e][:4])
    summary['fx_resps'] = len([x for x in fx_resps if x['status'] == 200])
    await ctx.close()

# ============================================================ 폰 360×780 — 넘침 0
async def run_360(b):
    errs = []
    ctx = await b.new_context(viewport={'width': 360, 'height': 780}, device_scale_factor=2)
    pg = await ctx.new_page()
    collect(errs, pg)
    await route_external(pg); await route_fx(pg)
    await pg.goto(BASE, wait_until='networkidle'); await pg.evaluate('document.fonts.ready')
    await pg.evaluate(seed_js('adult', True)); await pg.reload(wait_until='networkidle'); await pg.wait_for_timeout(500)
    await pg.click('[data-act="tab"][data-tab="expense"]'); await pg.wait_for_timeout(300)
    await pg.click('[data-act="open-fx-calc"]'); await pg.wait_for_timeout(900)
    await pg.click('[data-fx-amt="5000"]'); await pg.wait_for_timeout(150)
    fx = await pg.evaluate("""() => { const s=document.querySelector('.sheet'); const r=s.getBoundingClientRect();
      const out=[...s.querySelectorAll('input,select,button,.fx-credit a')].filter(el=>{ const q=el.getBoundingClientRect(); return q.width>0 && (q.left < r.left - 0.5 || q.right > r.right + 0.5); }).length;
      return { sw:s.scrollWidth, cw:s.clientWidth, out: out, docSw: document.documentElement.scrollWidth, h:+r.height.toFixed(1), val:document.getElementById('fxResVal').textContent.trim() }; }""")
    ok('360px: 환율 계산기 가로 넘침 0 · 칸 넘침 0 · 한 화면 높이 780 이내 · ¥5,000 계산',
       fx['sw'] <= fx['cw'] and fx['out'] == 0 and fx['docSw'] == 360 and fx['h'] <= 780 and fx['val'].startswith('₩'), fx)
    await pg.click('#fxClose'); await pg.wait_for_timeout(150)
    ok('360px: 콘솔 오류 · pageerror · 4xx/5xx 0', len(errs) == 0, errs[:4])
    await ctx.close()

# ============================================================ 아이패드 1180·1024 — 아이 모드 💰 아이 탭 정렬 + 모달 2종
async def run_kid(b, w, h, shot=False):
    errs = []
    ctx = await b.new_context(viewport={'width': w, 'height': h}, device_scale_factor=1)
    pg = await ctx.new_page()
    collect(errs, pg)
    await route_external(pg)
    await pg.goto(BASE, wait_until='networkidle'); await pg.evaluate('document.fonts.ready')
    await pg.evaluate(seed_js('kid', True)); await pg.reload(wait_until='networkidle'); await pg.wait_for_timeout(500)
    tabs = await pg.evaluate("() => [...document.querySelectorAll('.pad-tab')].map(t => t.textContent.replace(/\\s+/g,' ').trim())")
    ok(f'아이 모드 {w}: 상단 탭 ‘💰 아이’', any('아이' in t for t in tabs) and not any('용돈' in t for t in tabs), tabs)
    await pg.click('[data-act="kid-tab"][data-tab="allowance"]'); await pg.wait_for_timeout(500)

    # 빈 기록 상태(서연 님 사진과 같은 상태)로 정렬 실측 — 기록이 없어야 점선 박스가 보인다
    await pg.evaluate("""() => { const t=FT.Store.currentTrip(); t.allowance.exchanges=[]; t.allowance.spends=[]; FT.Store.ensureAllowance(t); FT.App.render(); }""")
    await pg.wait_for_timeout(300)
    await pg.click('[data-act="kid-tab"][data-tab="allowance"]'); await pg.wait_for_timeout(500)

    def align_js(with_data):
        return """() => {
          const q=(s)=>document.querySelector(s);
          const cardEx=q('.alw-card.exch'), cardSp=q('.alw-card.spend');
          const hex=q('.alw-card.exch .alw-card-h'), hsp=q('.alw-card.spend .alw-card-h');
          const boxEx=q('.alw-exempty') || q('.alw-exrow'), boxSp=q('.alw-sempty') || q('.alw-sgroup');
          const rex=hex.getBoundingClientRect(), rsp=hsp.getBoundingClientRect();
          const bex=boxEx.getBoundingClientRect(), bsp=boxSp.getBoundingClientRect();
          const cex=cardEx.getBoundingClientRect(), csp=cardSp.getBoundingClientRect();
          return { hexTop:+rex.top.toFixed(2), hspTop:+rsp.top.toFixed(2), dHeadTop:+(rsp.top-rex.top).toFixed(2),
            dHeadH:+(rsp.height-rex.height).toFixed(2), hexH:+rex.height.toFixed(2), hspH:+rsp.height.toFixed(2),
            dBoxTop:+(bsp.top-bex.top).toFixed(2), boxExTop:+bex.top.toFixed(2), boxSpTop:+bsp.top.toFixed(2),
            cardTopDiff:+(csp.top-cex.top).toFixed(2), padEx:getComputedStyle(cardEx).paddingTop, padSp:getComputedStyle(cardSp).paddingTop,
            boxExCls:boxEx.className, boxSpCls:boxSp.className,
            sw:document.documentElement.scrollWidth, cw:window.innerWidth,
            exH:+cex.height.toFixed(1), spH:+csp.height.toFixed(1) }; }"""
    emp = await pg.evaluate(align_js(False))
    ok(f'아이 모드 {w} (빈 기록): 환전 기록 ↔ 쓴 돈 기록 헤더 top·높이 Δ≤1px · 안쪽 점선 박스 시작 y Δ≤1px · 카드 패딩 동일',
       abs(emp['dHeadTop']) <= 1 and abs(emp['dHeadH']) <= 1 and abs(emp['dBoxTop']) <= 1
       and emp['padEx'] == emp['padSp'] == '14px' and 'alw-exempty' in emp['boxExCls'] and 'alw-sempty' in emp['boxSpCls']
       and emp['sw'] <= emp['cw'], emp)
    if shot and w == 1024:
        await clear_toasts(pg)
        await pg.screenshot(path=os.path.join(OUT, '04-ipad-allow-aligned.png'))

    # 기록이 있는 상태(예시 여행)로 되돌리고 정렬 재실측
    await pg.evaluate(seed_js('kid', True)); await pg.reload(wait_until='networkidle'); await pg.wait_for_timeout(500)
    await pg.click('[data-act="kid-tab"][data-tab="allowance"]'); await pg.wait_for_timeout(500)
    pop = await pg.evaluate(align_js(True))
    ok(f'아이 모드 {w} (기록 있음): 헤더 top·높이 Δ≤1px · 첫 기록 박스 시작 y Δ≤1px · 가로 넘침 0',
       abs(pop['dHeadTop']) <= 1 and abs(pop['dHeadH']) <= 1 and abs(pop['dBoxTop']) <= 1
       and pop['padEx'] == pop['padSp'] == '14px' and 'alw-exempty' not in pop['boxExCls'] and 'alw-sempty' not in pop['boxSpCls']
       and pop['sw'] <= pop['cw'], pop)

    # ── ⑦ 환전 기록 추가 모달 — 2열 겹침 0
    await pg.click('[data-act="allow-exchange-add"]'); await pg.wait_for_timeout(400)
    exm = await pg.evaluate("""() => { const s=document.querySelector('.sheet'); const b=s.querySelector('.sheet-body'); const br=b.getBoundingClientRect();
      const row=s.querySelector('.alw-mrow'); const fs=[...row.children]; const a=fs[0].querySelector('input'), c=fs[1].querySelector('input');
      const ar=a.getBoundingClientRect(), cr=c.getBoundingClientRect(); const ra=fs[0].getBoundingClientRect(), rc=fs[1].getBoundingClientRect();
      const cs=getComputedStyle(row);
      return { cols:cs.gridTemplateColumns.split(' ').length, gap:cs.columnGap, dOverlap:+(cr.left-ar.right).toFixed(1),
        inside: ar.left >= br.left-0.5 && cr.right <= br.right+0.5 && ar.right <= cr.left && Math.abs(ar.top-cr.top) < 2,
        dateMinW:getComputedStyle(a).minWidth, dateW:+ar.width.toFixed(1), colW:+ra.width.toFixed(1), placeW:+rc.width.toFixed(1),
        sw:s.scrollWidth, cw:s.clientWidth, out: [...s.querySelectorAll('input,select,button')].filter(el=>{const q=el.getBoundingClientRect(); return q.width>0 && (q.left<br.left-0.5||q.right>br.right+0.5);}).length,
        h:+s.getBoundingClientRect().height.toFixed(1), title:s.querySelector('h2').textContent.trim() }; }""")
    ok(f'아이 모드 {w} ⑦ 환전 기록 추가: 2열(언제|어디서) 겹침 0 · gap 12px · date 최소폭 0 · 칸 밖 넘침 0',
       exm['title'] == '환전 기록 추가' and exm['cols'] == 2 and exm['gap'] == '12px' and exm['dateMinW'] == '0px'
       and exm['dOverlap'] >= 12 and exm['inside'] and exm['out'] == 0 and exm['sw'] <= exm['cw']
       and exm['dateW'] <= exm['colW'] + 0.5 and exm['h'] <= h, exm)
    if shot and w == 1024:
        await pg.evaluate("FT.UI.closeAllSheets()"); await pg.wait_for_timeout(150)
        await pg.click('[data-act="allow-exchange-add"]'); await pg.wait_for_timeout(350)
        await clear_toasts(pg)
        await pg.screenshot(path=os.path.join(OUT, '06-ipad-exchange-modal-nooverlap.png'))
        await pg.evaluate("FT.UI.closeAllSheets()"); await pg.wait_for_timeout(150)
    else:
        await pg.evaluate("FT.UI.closeAllSheets()"); await pg.wait_for_timeout(150)

    # ── ⑥ 쓴 돈 추가 모달 재디자인
    await pg.click('[data-act="allow-spend-add"]'); await pg.wait_for_timeout(400)
    spm = await pg.evaluate("""() => { const s=document.querySelector('.sheet'); const b=s.querySelector('.sheet-body'); const br=b.getBoundingClientRect();
      const row=s.querySelector('.alw-sp-row2'); const fs=row?[...row.children]:[]; const d=document.getElementById('alwSpDate'); const p=document.getElementById('alwSpPlace');
      const dr=d?d.getBoundingClientRect():null, pr=p?p.getBoundingClientRect():null; const cs=row?getComputedStyle(row):null;
      const em=document.getElementById('alwSpEmoji'), it=document.getElementById('alwSpItem');
      const er=em?em.getBoundingClientRect():null, ir=it?it.getBoundingClientRect():null;
      const amt=document.getElementById('alwSpAmt'); const ar=amt?amt.getBoundingClientRect():null;
      const money=s.querySelector('.alw-sp-card.money'); const mr=money?money.getBoundingClientRect():null;
      const labels=[...s.querySelectorAll('.alw-sp-lb')].map(x=>x.textContent.replace(/\\s+/g,' ').trim());
      const cardLabels=[...s.querySelectorAll('.alw-mcard-lb,.alw-mstep')].map(x=>x.textContent.trim());
      const txt=s.innerText;
      return { title:s.querySelector('h2').textContent.trim(), hasSp:!!s.querySelector('.alw-sp'), cols: cs?cs.gridTemplateColumns.split(' ').length:0, gap: cs?cs.columnGap:null,
        dOverlap: (dr&&pr)?+(pr.left-dr.right).toFixed(1):null, dInside: (dr&&pr)? (dr.left>=br.left-0.5 && pr.right<=br.right+0.5 && Math.abs(dr.top-pr.top)<2):false,
        dateMinW: d?getComputedStyle(d).minWidth:null, dateW: dr?+dr.width.toFixed(1):0, colW: fs.length?+fs[0].getBoundingClientRect().width.toFixed(1):0,
        emoji: em?{has:true, w:+er.width.toFixed(1), h:+er.height.toFixed(1), ph:em.getAttribute('placeholder'), leftOfItem: er.right <= ir.left - 4, sameRow: Math.abs(er.top-ir.top)<2, fs:parseFloat(getComputedStyle(em).fontSize)}:null,
        amt: amt?{fs:parseFloat(getComputedStyle(amt).fontSize), h:+ar.height.toFixed(1), sym:(s.querySelector('.alw-sp-sym')||{}).textContent, unit:(s.querySelector('.alw-sp-unit')||{}).textContent, hint:(s.querySelector('.alw-sp-hint')||{}).textContent}:null,
        moneyH: mr?+mr.height.toFixed(1):0, oldStep: s.querySelectorAll('.alw-mstep').length, circled: /[①-⑳]/.test(txt),
        labels, cardLabels, txt: txt.replace(/\\s+/g,' ').trim(),
        sw:s.scrollWidth, cw:s.clientWidth, out: [...s.querySelectorAll('input,select,button')].filter(el=>{const q=el.getBoundingClientRect(); return q.width>0 && (q.left<br.left-0.5||q.right>br.right+0.5);}).length,
        h:+s.getBoundingClientRect().height.toFixed(1), footBtns:[...s.querySelectorAll('.alw-mfoot button')].map(x=>x.textContent.trim()) }; }""")
    ok(f'아이 모드 {w} ⑥ 쓴 돈 추가 재디자인: 3줄 카드형 · [📅 언제 | 📍 어디서] 2열 겹침 0 · gap 12px · date 최소폭 0 · 넘침 0',
       spm['title'] == '쓴 돈 추가' and spm['hasSp'] and spm['cols'] == 2 and spm['gap'] == '12px' and spm['dateMinW'] == '0px'
       and spm['dOverlap'] >= 12 and spm['dInside'] and spm['out'] == 0 and spm['sw'] <= spm['cw']
       and spm['dateW'] <= spm['colW'] + 0.5 and spm['h'] <= h, spm)
    ok(f'아이 모드 {w} ⑥ 이모지 칸(≡ 52×52) 이 [🛍️ 무엇을 샀나요] 왼쪽 한 줄 · [💰 얼마] 이모지(① 번지 0) · 슬림 금액칸(¥ … 엔) · 실제로 낸 금액 그대로',
       spm['emoji'] and spm['emoji']['has'] and spm['emoji']['w'] == 52 and spm['emoji']['h'] == 52 and spm['emoji']['ph'] == '≡'
       and spm['emoji']['leftOfItem'] and spm['emoji']['sameRow'] and spm['oldStep'] == 0 and spm['circled'] is False
       and spm['labels'] == ['📅언제 샀나요', '📍어디서 샀나요', '🛍️무엇을 샀나요', '💰얼마']
       and spm['amt'] and spm['amt']['sym'] == '¥' and spm['amt']['unit'] == '엔' and spm['amt']['hint'] == '실제로 낸 금액 그대로'
       and spm['amt']['fs'] >= 30 and spm['moneyH'] <= 120
       and spm['footBtns'] == ['계속 추가', '추가하고 닫기'], {'emoji': spm['emoji'], 'amt': spm['amt'], 'moneyH': spm['moneyH'], 'labels': spm['labels'], 'steps': spm['oldStep']})

    # 이모지 첫 grapheme 1개 · 저장 → 목록 표시
    await pg.fill('#alwSpEmoji', '🍜abc'); await pg.locator('#alwSpEmoji').blur(); await pg.wait_for_timeout(100)
    em1 = await pg.evaluate("document.getElementById('alwSpEmoji').value")
    await pg.fill('#alwSpPlace', '포켓몬센터 도쿄역'); await pg.fill('#alwSpItem', '피카츄 키링'); await pg.fill('#alwSpAmt', '1320')
    await pg.fill('#alwSpEmoji', '⚡'); await pg.wait_for_timeout(100)
    if shot and w == 1024:
        await clear_toasts(pg)
        await pg.screenshot(path=os.path.join(OUT, '05-ipad-spend-modal-redesign.png'))
    await pg.click('#alwSave'); await pg.wait_for_timeout(450)
    saved = await pg.evaluate("""() => { const t=FT.Store.currentTrip(); const x=[...t.allowance.spends].reverse().find(s=>s.item==='피카츄 키링' && s.place==='포켓몬센터 도쿄역');
      const row=[...document.querySelectorAll('.alw-srow')].find(r=>r.textContent.indexOf('포켓몬센터 도쿄역')>=0 && r.textContent.indexOf('1,320')>=0);
      return { emoji:x?x.emoji:null, amt:x?x.amount:0, ico:row?row.querySelector('.alw-sico').textContent.trim():null, n:t.allowance.spends.length }; }""")
    ok(f'아이 모드 {w} ⑥ 이모지 첫 글자만(🍜abc→🍜) · 저장 → spend.emoji ⚡ · 목록 이모지 ⚡ 표시',
       em1 == '🍜' and saved['emoji'] == '⚡' and saved['amt'] == 1320 and saved['ico'] == '⚡' and saved['n'] == 6, {'em1': em1, 'saved': saved})

    if shot and w == 1180:
        await pg.click('[data-act="allow-spend-add"]'); await pg.wait_for_timeout(350)
        await pg.fill('#alwSpPlace', '포켓몬센터 도쿄역'); await pg.fill('#alwSpItem', '피카츄 키링'); await pg.fill('#alwSpAmt', '1320'); await pg.fill('#alwSpEmoji', '⚡')
        await clear_toasts(pg)
        await pg.screenshot(path=os.path.join(OUT, '05b-ipad-1180-spend-modal.png'))
        await pg.evaluate("FT.UI.closeAllSheets()"); await pg.wait_for_timeout(150)

    ok(f'아이 모드 {w}: 콘솔 오류 · pageerror · 4xx/5xx 0', len(errs) == 0, errs[:4])
    await ctx.close()

# ============================================================ 아이 모드 폰 390 — 쓴 돈/환전 모달 겹침 0
async def run_kid_phone(b):
    errs = []
    ctx = await b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2)
    pg = await ctx.new_page()
    collect(errs, pg); await route_external(pg)
    await pg.goto(BASE, wait_until='networkidle'); await pg.evaluate('document.fonts.ready')
    await pg.evaluate(seed_js('kid', True)); await pg.reload(wait_until='networkidle'); await pg.wait_for_timeout(500)
    await pg.click('[data-act="kid-tab"][data-tab="allowance"]'); await pg.wait_for_timeout(500)
    await pg.click('[data-act="allow-spend-add"]'); await pg.wait_for_timeout(350)
    sp = await pg.evaluate("""() => { const s=document.querySelector('.sheet'); const d=document.getElementById('alwSpDate'), p=document.getElementById('alwSpPlace');
      const dr=d.getBoundingClientRect(), pr=p.getBoundingClientRect(); const row=document.querySelector('.alw-sp-row2');
      return { gap:getComputedStyle(row).columnGap, dOverlap:+(pr.left-dr.right).toFixed(1), sw:s.scrollWidth, cw:s.clientWidth,
        h:+s.getBoundingClientRect().height.toFixed(1), docSw:document.documentElement.scrollWidth, okInside: pr.right <= s.getBoundingClientRect().right }; }""")
    ok('390px 아이 모드: 쓴 돈 추가 2열 겹침 0 · gap 12 · 넘침 0 · 높이 844 이내', sp['gap'] == '12px' and sp['dOverlap'] >= 12 and sp['sw'] <= sp['cw'] and sp['h'] <= 844 and sp['docSw'] == 390 and sp['okInside'], sp)
    await pg.evaluate("FT.UI.closeAllSheets()"); await pg.wait_for_timeout(150)
    await pg.click('[data-act="allow-exchange-add"]'); await pg.wait_for_timeout(350)
    ex = await pg.evaluate("""() => { const s=document.querySelector('.sheet'); const d=document.getElementById('alwExDate'), p=document.getElementById('alwExPlace');
      const dr=d.getBoundingClientRect(), pr=p.getBoundingClientRect(); const row=document.querySelector('.alw-mrow');
      return { gap:getComputedStyle(row).columnGap, dOverlap:+(pr.left-dr.right).toFixed(1), sw:s.scrollWidth, cw:s.clientWidth, h:+s.getBoundingClientRect().height.toFixed(1), docSw:document.documentElement.scrollWidth }; }""")
    ok('390px 아이 모드: 환전 기록 추가 2열 겹침 0 · gap 12 · 넘침 0 · 높이 844 이내', ex['gap'] == '12px' and ex['dOverlap'] >= 12 and ex['sw'] <= ex['cw'] and ex['h'] <= 844 and ex['docSw'] == 390, ex)
    await pg.evaluate("FT.UI.closeAllSheets()")
    ok('390px 아이 모드: 콘솔 오류 · pageerror · 4xx/5xx 0', len(errs) == 0, errs[:4])
    await ctx.close()

# ============================================================ PDF (900×1200 · A4 794px = zoom 1)
async def run_pdf(b):
    errs, reqs = [], []
    ctx = await b.new_context(viewport={'width': 900, 'height': 1200}, device_scale_factor=2)
    pg = await ctx.new_page()
    collect(errs, pg, reqs)
    await route_external(pg)
    await pg.goto(BASE, wait_until='networkidle'); await pg.evaluate('document.fonts.ready')
    await pg.evaluate(seed_js('adult', True)); await pg.reload(wait_until='networkidle'); await pg.wait_for_timeout(500)
    # 시간이 비어 있는 일정(긴 장소명)을 첫날에 끼워 넣는다 — 어른용·아이용·1장 요약판 전수에서 '시간 미정' 0건이어야 한다
    await pg.evaluate("""() => { const t=FT.Store.currentTrip();
      t.itinerary.push({ id:'it-notime', date:'2027-01-05', time:'', place:'도쿄역 캐릭터 스트리트 아주 긴 장소 이름 테스트', memo:'시간 없는 일정', emoji:'🎁', mapUrl:'', lat:null, lng:null, geoLabel:'', photoIds:[], repPhotoId:null, updatedAt:Date.now() });
      FT.Store.sortDay(t, '2027-01-05'); if (FT.Store.save) FT.Store.save('verify'); FT.App.render(); }""")
    await pg.wait_for_timeout(300)
    await pg.evaluate("window.__printed = 0; window.print = () => { window.__printed++; }; 0")

    # ---------- 어른용 책자
    await pg.evaluate("FT.PDF.openPreview('adult')"); await pg.wait_for_timeout(400)
    tiles = await wait_tiles(pg)
    ok('어른 PDF: 지도 OSM 타일 · 사진 모두 로드', tiles['n'] >= 8 and tiles['loaded'] == tiles['n'] and tiles['imgLoaded'] == tiles['imgs'], tiles)
    ad = await pg.evaluate("""() => { const r=document.getElementById('printRoot'); const pages=[...r.querySelectorAll('.pdf-page')];
      const txt=r.querySelector('.pdf-pages').innerText;
      const p1=pages[1];
      const tl=[...p1.querySelectorAll('.pdf-tl-item')].map(x => ({ time:x.querySelector('.pdf-tl-time').textContent.trim(),
        timeCls:x.querySelector('.pdf-tl-time').className, ico:x.querySelector('.pdf-tl-ico').textContent.trim(), place:x.querySelector('.pdf-tl-txt b').textContent.trim(),
        bg:getComputedStyle(x.querySelector('.pdf-tl-time')).backgroundColor, w:+x.querySelector('.pdf-tl-time').getBoundingClientRect().width.toFixed(1) }));
      return { n:pages.length, widths:pages.map(p=>+p.getBoundingClientRect().width.toFixed(1)), bgs:[...new Set(pages.map(p=>getComputedStyle(p).backgroundColor))],
        overflow:pages.map((p,i)=>[i,p.scrollHeight>p.clientHeight+1]).filter(x=>x[1]).map(x=>x[0]),
        noTime: (txt.match(/시간\\s*미정/g)||[]).length, tl,
        long: tl.find(x => x.place.indexOf('아주 긴 장소 이름') >= 0),
        p1Overflow: (() => { const b=p1.querySelectorAll('.pdf-tl-txt b'); return [...b].filter(x => x.scrollWidth > x.clientWidth + 1).length; })() }; }""")
    ok('어른용 PDF: 1 + 8 = 9장 · A4 794px · 순백색 · 페이지 넘침 0',
       ad['n'] == 9 and ad['widths'] == [794]*9 and ad['bgs'] == ['rgb(255, 255, 255)'] and len(ad['overflow']) == 0, {'n': ad['n'], 'ov': ad['overflow']})
    ok('③ 어른용 PDF 공통: \"시간 미정\" 문자열 0건 · 시간 없는 일정은 시간 칸을 비우고(투명 배경) 이모지 + 장소명만',
       ad['noTime'] == 0 and ad['long'] and ad['long']['time'] == '' and ad['long']['timeCls'].find('none') >= 0
       and ad['long']['bg'] == 'rgba(0, 0, 0, 0)' and ad['long']['ico'] == '🎁' and ad['long']['w'] == 48
       and all(x['time'] != '시간 미정' for x in ad['tl']), ad['long'])
    pdfbytes = await pg.pdf(format='A4', print_background=True, prefer_css_page_size=True)
    cnt = pdfbytes.count(b'/Type /Page') - pdfbytes.count(b'/Type /Pages')
    ok('어른용 PDF: 인쇄 미디어 page.pdf() 9쪽', cnt == 9, cnt)
    await pg.evaluate("FT.PDF.close()"); await pg.wait_for_timeout(200)

    # ---------- 아이용 일기장
    await pg.evaluate("FT.PDF.openPreview('kid')"); await pg.wait_for_timeout(400)
    tiles2 = await wait_tiles(pg)
    ok('아이 PDF: 지도 OSM 타일 · 사진 모두 로드', tiles2['n'] >= 8 and tiles2['loaded'] == tiles2['n'] and tiles2['imgLoaded'] == tiles2['imgs'], tiles2)
    kd = await pg.evaluate("""() => { const r=document.getElementById('printRoot'); const pages=[...r.querySelectorAll('.pdf-page')];
      const txt=r.querySelector('.pdf-pages').innerText; const p0=pages[0];
      const tl=[...p0.querySelectorAll('.pdf-kid-timeline .pdf-tl-item')].map(x => ({ time:x.querySelector('.pdf-tl-time').textContent.trim(),
        timeCls:x.querySelector('.pdf-tl-time').className, ico:x.querySelector('.pdf-tl-ico').textContent.trim(), place:x.querySelector('.pdf-tl-txt b').textContent.trim(),
        bg:getComputedStyle(x.querySelector('.pdf-tl-time')).backgroundColor, w:+x.querySelector('.pdf-tl-time').getBoundingClientRect().width.toFixed(1),
        ws:getComputedStyle(x.querySelector('.pdf-tl-txt b')).whiteSpace, to:getComputedStyle(x.querySelector('.pdf-tl-txt b')).textOverflow,
        sw:x.querySelector('.pdf-tl-txt b').scrollWidth, cw:x.querySelector('.pdf-tl-txt b').clientWidth, top:+x.getBoundingClientRect().top.toFixed(1) }));
      const long=tl.find(x=>x.place.indexOf('아주 긴 장소 이름')>=0);
      return { n:pages.length, widths:pages.map(p=>+p.getBoundingClientRect().width.toFixed(1)), bgs:[...new Set(pages.map(p=>getComputedStyle(p).backgroundColor))],
        overflow:pages.map((p,i)=>[i,p.scrollHeight>p.clientHeight+1]).filter(x=>x[1]).map(x=>x[0]),
        childOver:pages.map((p,i)=>{ const pr=p.getBoundingClientRect(); let over=false; [...p.children].forEach(c=>{ if (c.getBoundingClientRect().bottom > pr.bottom - 8) over=true; }); return over?i:-1; }).filter(i=>i>=0),
        noTime:(txt.match(/시간\\s*미정/g)||[]).length, hasGrid:r.querySelectorAll('.pdf-place-grid').length, hasNums:r.querySelectorAll('.pdf-place-num').length,
        tl, allVertical: tl.length === 5 && tl.every((x,i)=> i===0 || x.top > tl[i-1].top + 10), long,
        first: tl[0], photos: p0.querySelectorAll('.pdf-kid-photos .pdf-pola img').length,
        allow: !!p0.querySelector('.pdf-kid-allow'), pins: [...p0.querySelectorAll('.pdf-pin-dot')].map(e=>e.textContent.trim()),
        lines: p0.querySelectorAll('.pdf-map-svg polyline').length }; }""")
    ok('② 아이용 일기장: 날짜별 8장 · A4 794px · 순백색 · 페이지 넘침 0',
       kd['n'] == 8 and all(w == 794 for w in kd['widths']) and kd['bgs'] == ['rgb(255, 255, 255)'] and len(kd['overflow']) == 0 and len(kd['childOver']) == 0,
       {'n': kd['n'], 'ov': kd['overflow'], 'child': kd['childOver']})
    ok('② 아이용 `그날 갔던 곳`: 어른용과 같은 세로 1줄 타임라인(5줄 세로 · 2×2 격자 0 · ① 번호 0) · 시간 + 이모지 + 장소명',
       kd['hasGrid'] == 0 and kd['hasNums'] == 0 and len(kd['tl']) == 5 and kd['allVertical'] and kd['photos'] == 4 and kd['allow'] and kd['pins'] == ['🏨','1','2','3','4'] and kd['lines'] == 2,
       {'n': len(kd['tl']), 'grid': kd['hasGrid'], 'nums': kd['hasNums']})
    ok('② 아이용 긴 장소명: 잘림(text-overflow ellipsis) 없이 줄바꿈(white-space normal) · 첫 줄은 11:05 나리타공항 도착 · 게스트 이모지 🎁',
       kd['long'] and kd['long']['ws'] == 'normal' and kd['long']['to'] not in ('ellipsis',) and kd['long']['sw'] <= kd['long']['cw'] + 1
       and '도쿄역 캐릭터 스트리트 아주 긴 장소 이름 테스트' == kd['long']['place'] and kd['first']['time'] == '11:05' and kd['first']['ico'] == '✈️' and kd['long']['ico'] == '🎁',
       {'long': kd['long'], 'first': kd['first']})
    ok('③ 아이용 PDF 공통: \"시간 미정\" 문자열 0건 · 시간 없는 일정은 빈 시간 칸(none · 투명) + 이모지 + 장소명만',
       kd['noTime'] == 0 and kd['long']['time'] == '' and 'none' in kd['long']['timeCls'] and kd['long']['bg'] == 'rgba(0, 0, 0, 0)' and kd['long']['w'] == 48
       and all(x['time'] != '시간 미정' for x in kd['tl']), kd['long'])
    await clear_toasts(pg)
    pages = await pg.query_selector_all('.pdf-page')
    await pages[0].scroll_into_view_if_needed(); await pg.wait_for_timeout(200)
    await pages[0].screenshot(path=os.path.join(OUT, '02-pdf-kid-day-timeline.png'))
    pdfbytes2 = await pg.pdf(format='A4', print_background=True, prefer_css_page_size=True)
    cnt2 = pdfbytes2.count(b'/Type /Page') - pdfbytes2.count(b'/Type /Pages')
    ok('② 아이용 일기장: 인쇄 미디어 page.pdf() 8쪽', cnt2 == 8, cnt2)

    # 인쇄 미디어에서 페이지 상자 높이 295mm(여유 1.5~2mm) 확인
    await pg.emulate_media(media='print'); await pg.wait_for_timeout(200)
    ph = await pg.evaluate("""() => { const r=document.getElementById('printRoot'); const p=r.querySelector('.pdf-kid-day');
      const cs=getComputedStyle(p); const mm=96/25.4; return { h:parseFloat(cs.height)/mm, maxH:parseFloat(cs.maxHeight)/mm, minH:parseFloat(cs.minHeight)/mm }; }""")
    ok('④ 인쇄 미디어 .pdf-page: min-height 295mm · 아이용/어른용/요약판 height 295mm · max-height 295.5mm (A4 297mm 대비 1.5~2mm 여유)',
       abs(ph['minH'] - 295) <= 0.4 and abs(ph['h'] - 295) <= 0.4 and abs(ph['maxH'] - 295.5) <= 0.4, ph)
    await pg.emulate_media(media='screen'); await pg.wait_for_timeout(150)
    await pg.evaluate("FT.PDF.close()"); await pg.wait_for_timeout(200)

    # ---------- 아이용 1장 요약판
    await pg.evaluate("FT.PDF.openPreview('kid1')"); await pg.wait_for_timeout(400)
    tiles3 = await wait_tiles(pg)
    ok('⑤ 1장 요약판: 사진 2~4컷 모두 로드 (지도 없음)', 2 <= tiles3['s1'] <= 4 and tiles3['s1Loaded'] == tiles3['s1'] and tiles3['n'] == 0, tiles3)
    s1 = await pg.evaluate("""() => { const r=document.getElementById('printRoot'); const pages=[...r.querySelectorAll('.pdf-page')]; const p=pages[0];
      const txt=p.innerText; const it=FT.Store.currentTrip(); const mask=[];
      (it.itinerary||[]).forEach(x=>{ if(x.place) mask.push(x.place); }); Object.values(it.dayLabels||{}).forEach(v=>{ if(v) mask.push(v); });
      Object.values(it.diaries||{}).forEach(v=>{ if(v) mask.push(String(v).trim()); }); if(it.title) mask.push(it.title); if(it.people) mask.push(it.people);
      let masked=txt; mask.slice().sort((a,b)=>b.length-a.length).forEach(s=>{ masked=masked.split(s).join(' 〈내용〉 '); });
      const cur=/[₩¥$€₫฿£]|\\d[\\d,]*\\s*(?:원|엔)/gm; const banned=/경비|용돈|환율|결제|가격|금액|비용|총액|합계|입장료|식비|교통비|숙소|영수증|현금|카드|제출|학교|보고서|숙제|쇼핑/gm;
      const days=[...p.querySelectorAll('.pdf-s1-day')].map(x=>x.innerText.replace(/\\s+/g,' ').trim());
      return { n:pages.length, h:+p.getBoundingClientRect().height.toFixed(1), overflow:p.scrollHeight>p.clientHeight+1,
        childOver:[...p.children].some(c=>c.getBoundingClientRect().bottom>p.getBoundingClientRect().bottom-8),
        h1:p.querySelector('h1').textContent.trim(), photos:p.querySelectorAll('.pdf-s1-photo img').length, days,
        noTime:(txt.match(/시간\\s*미정/g)||[]).length, maskedCur:(masked.match(cur)||[]), maskedBanned:(masked.match(banned)||[]),
        rawBanned:(txt.match(banned)||[]), rawCur:(txt.match(cur)||[]),
        day1: days[0] || '', hasLong: txt.indexOf('아주 긴 장소 이름') >= 0,
        diag: getComputedStyle(p).height }; }""")
    ok('⑤ 아이용 1장 요약판: 순백색 A4 딱 1장 · 제목 여행 기록 요약 · 사진 4컷 · 날짜별 8일 · 시간 없는 날은 시간 없이 장소만 · \"시간 미정\" 0',
       s1['n'] == 1 and s1['h1'] == '여행 기록 요약' and 2 <= s1['photos'] <= 4 and len(s1['days']) == 8 and s1['noTime'] == 0
       and s1['hasLong'] and '11:05 나리타공항 도착' in s1['day1'] and '도쿄역 캐릭터 스트리트 아주 긴 장소 이름 테스트' in s1['day1'], {'h1': s1['h1'], 'day1': s1['day1'], 'noTime': s1['noTime']})
    ok('⑤ 1장 요약판: 비용·금액·경비·환율·용돈·결제 정보 0% (본문 기준) · 부연 설명(제출·학교) 0건',
       len(s1['maskedCur']) == 0 and len(s1['maskedBanned']) == 0 and len(s1['rawCur']) == 0
       and all(w == '쇼핑' for w in s1['rawBanned']) and not re.search(r'제출|학교|보고서|숙제', re.sub(r'(긴자 쇼핑)', '', '\n'.join(s1['days']))),
       {'mc': s1['maskedCur'], 'mb': s1['maskedBanned'], 'rb': s1['rawBanned']})
    await clear_toasts(pg)
    el1 = await pg.query_selector('.pdf-page')
    await el1.scroll_into_view_if_needed(); await pg.wait_for_timeout(200)
    await el1.screenshot(path=os.path.join(OUT, '03-pdf-kid-summary-1page.png'))
    pdfbytes3 = await pg.pdf(format='A4', print_background=True, prefer_css_page_size=True)
    cnt3 = pdfbytes3.count(b'/Type /Page') - pdfbytes3.count(b'/Type /Pages')
    ok('④ 1장 요약판: 인쇄 미디어 page.pdf() 정확히 1쪽 (텅 빈 2쪽 1/2 없음)', cnt3 == 1, cnt3)
    await pg.emulate_media(media='print'); await pg.wait_for_timeout(150)
    sh = await pg.evaluate("""() => { const cs=getComputedStyle(document.querySelector('.pdf-page.pdf-kid-summary')); const mm=96/25.4;
      return { h:parseFloat(cs.height)/mm, maxH:parseFloat(cs.maxHeight)/mm, over:parseFloat(cs.height) >= 297*mm - 0.5 }; }""")
    ok('④ 1장 요약판 인쇄 높이 295mm · max 295.5mm (297mm 미만 여유)', abs(sh['h'] - 295) <= 0.4 and abs(sh['maxH'] - 295.5) <= 0.4 and not sh['over'], sh)
    await pg.emulate_media(media='screen'); await pg.wait_for_timeout(150)
    await pg.evaluate("FT.PDF.close()"); await pg.wait_for_timeout(150)

    ext = sorted(set(urlparse(u).netloc for u in reqs if not u.startswith(BASE)))
    ai = [u for u in reqs if re.search(r'generativelanguage|generativemini|aiplatform|openai|anthropic', u, re.I)]
    allowed = {'tile.openstreetmap.org', 'cdn.jsdelivr.net', ''}
    ok('PDF: 외부 요청은 OSM 타일·글꼴 CDN 뿐 · AI 호출 0 · 가족 사진 AI 전송 0', set(ext).issubset(allowed) and len(ai) == 0, {'ext': ext, 'ai': ai[:3]})
    ok('PDF: 콘솔 오류 · pageerror · 4xx/5xx 0', len(errs) == 0, errs[:4])
    await ctx.close()

# ============================================================ 🎫 항공·교통 캡처 왕복·다구간 + 단일 하위 호환
MULTI_RESP = {
    'booking': 'AB12CD',
    'legs': [
        {'kind': 'going', 'cat': '항공', 'code': 'XX901', 'date': '2027-01-05', 'depTime': '08:35', 'arrTime': '11:05',
         'from': '인천', 'to': '나리타', 'depTerminal': '1 터미널', 'arrTerminal': '3 터미널', 'booking': '', 'memo': '창가 좌석'},
        {'kind': 'return', 'cat': '항공', 'code': 'XX902', 'date': '2027-01-12', 'depTime': '10:40', 'arrTime': '13:30',
         'from': '나리타', 'to': '인천', 'depTerminal': '3 터미널', 'arrTerminal': '1 터미널', 'booking': '', 'memo': ''}
    ]
}
SINGLE_RESP = {'kind': 'via', 'cat': '기차', 'code': 'NEX 41', 'depTime': '15:00', 'arrTime': '16:02',
               'from': '나리타공항', 'to': '도쿄역', 'booking': 'XYZ9', 'memo': '리무진 · 4호차'}
ARRAY_RESP = [
    {'kind': 'out', 'cat': '항공', 'code': 'XX911', 'date': '2027-02-01', 'depTime': '9:05', 'arrTime': '10:15',
     'from': '부산', 'to': '제주', 'depTerminal': '', 'arrTerminal': '', 'booking': 'CD34EF', 'memo': ''},
    {'kind': 'back', 'cat': '항공', 'code': 'XX912', 'date': '2027-02-03', 'depTime': '18:20', 'arrTime': '19:30',
     'from': '제주', 'to': '부산', 'depTerminal': '', 'arrTerminal': '', 'booking': 'CD34EF', 'memo': ''}
]

async def run_tickets(b):
    errs = []
    ctx = await b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2)
    pg = await ctx.new_page()
    collect(errs, pg); await route_external(pg)
    await pg.goto(BASE, wait_until='networkidle'); await pg.evaluate('document.fonts.ready')
    await pg.evaluate(seed_js('adult', True)); await pg.reload(wait_until='networkidle'); await pg.wait_for_timeout(500)
    await pg.evaluate("FT.Store.setSettings({geminiKey:'AIza-verify-v125'}); 0")
    state = {'resp': MULTI_RESP, 'reqs': []}
    async def ai_handler(route):
        req = route.request
        state['reqs'].append({'url': req.url, 'body': req.post_data or ''})
        body = json.dumps({'candidates': [{'content': {'parts': [{'text': json.dumps(state['resp'], ensure_ascii=False)}]}}]}, ensure_ascii=False)
        await route.fulfill(status=200, content_type='application/json', body=body)
    await pg.route(re.compile(r'generativelanguage\.googleapis\.com'), ai_handler)

    await pg.click('[data-act="open-tickets"]'); await pg.wait_for_timeout(350)
    await pg.click('#tkAdd'); await pg.wait_for_timeout(350)

    # ── 왕복 2구간 mock
    async with pg.expect_file_chooser() as fc_info:
        await pg.click('#tkCapture')
    fc = await fc_info.value
    await fc.set_files(ICON_PNG)
    for _ in range(50):
        st = await pg.evaluate("""() => ({ n: document.querySelectorAll('#tkMulti .tk-mleg').length, hidden: document.getElementById('tkMulti') ? document.getElementById('tkMulti').hidden : true,
          ai: document.querySelectorAll('.ai-wait').length, note: (document.getElementById('tkAiNote')||{}).innerText || '' })""")
        if st['n'] == 2 and st['ai'] == 0 and not st['hidden']:
            break
        await pg.wait_for_timeout(200)
    multi = await pg.evaluate("""() => { const box=document.getElementById('tkMulti'); const cards=[...box.querySelectorAll('.tk-mleg')];
      const rows=cards.map(c => ({ on:c.classList.contains('on'), kind:c.querySelector('.tk-mleg-kind').textContent.trim(), code:c.querySelector('.tk-mleg-top b').textContent.trim(),
        date:(c.querySelector('.tk-mleg-date')||{}).textContent||'', route:c.querySelector('.tk-mleg-route').textContent.trim(),
        meta:(c.querySelector('.tk-mleg-meta')||{}).textContent||'', check:c.querySelector('.tk-mleg-check').getAttribute('aria-checked'), fill:!!c.querySelector('.tk-mleg-fill') }));
      const note=document.getElementById('tkAiNote'); const btn=box.querySelector('#tkSaveAll');
      return { hidden:box.hidden, head:box.querySelector('.tk-multi-head').innerText.replace(/\\s+/g,' ').trim(), rows,
        btn: btn?btn.textContent.trim():null, noteCls: note.className, note: note.innerText.replace(/\\s+/g,' ').trim(),
        sw:box.scrollWidth, cw:box.clientWidth, sheetSw: document.querySelector('.sheet').scrollWidth, sheetCw: document.querySelector('.sheet').clientWidth,
        h:+document.querySelector('.sheet').getBoundingClientRect().height.toFixed(1) }; }""")
    ok('⑧ 왕복 캡처 → 구간 2개 미리보기 카드: 가는 편 XX901 08:35 인천 T1 → 11:05 나리타 T3 · 오는 편 XX902 10:40 나리타 T3 → 13:30 인천 T1',
       multi['hidden'] is False and len(multi['rows']) == 2
       and multi['rows'][0]['kind'] == '🛫 가는 편' and multi['rows'][0]['code'] == 'XX901' and multi['rows'][0]['date'] == '2027-01-05'
       and multi['rows'][0]['route'] == '08:35 인천 T1 → 11:05 나리타 T3'
       and multi['rows'][1]['kind'] == '🛬 오는 편' and multi['rows'][1]['code'] == 'XX902' and multi['rows'][1]['date'] == '2027-01-12'
       and multi['rows'][1]['route'] == '10:40 나리타 T3 → 13:30 인천 T1', multi['rows'])
    ok('⑧ 공통 PNR AB12CD 모든 구간 · 터미널 병합 · 날짜 YYYY-MM-DD · 24시간 HH:MM · 두 카드 모두 체크 · [모두 저장하기 (2건)] · 넘침 0',
       'AB12CD' in multi['head'] and all('예약번호 AB12CD' in r['meta'] for r in multi['rows'])
       and all(r['check'] == 'true' and r['on'] and r['fill'] for r in multi['rows'])
       and multi['btn'] == '모두 저장하기 (2건)' and multi['sw'] <= multi['cw'] and multi['sheetSw'] <= multi['sheetCw'] and multi['h'] <= 844,
       {'head': multi['head'], 'btn': multi['btn'], 'meta': [r['meta'] for r in multi['rows']]})
    # 단일 구간만 고르기: 두 번째 체크 해제 → 버튼 문구 바뀜 → 다시 체크
    await pg.click('#tkMulti .tk-mleg[data-i="1"] .tk-mleg-check'); await pg.wait_for_timeout(150)
    sel1 = await pg.evaluate("() => ({ btn: document.querySelector('#tkSaveAll').textContent.trim(), on2: document.querySelector('#tkMulti .tk-mleg[data-i=\"1\"]').classList.contains('on'), on1: document.querySelector('#tkMulti .tk-mleg[data-i=\"0\"]').classList.contains('on') })")
    await pg.click('#tkMulti .tk-mleg[data-i="1"] .tk-mleg-check'); await pg.wait_for_timeout(150)
    sel2 = await pg.evaluate("() => document.querySelector('#tkSaveAll').textContent.trim()")
    ok('⑧ 구간 선택 가능: 두 번째 체크 해제 → [선택한 1건 저장하기] · 다시 체크 → [모두 저장하기 (2건)]',
       sel1['btn'] == '선택한 1건 저장하기' and sel1['on2'] is False and sel1['on1'] is True and sel2 == '모두 저장하기 (2건)', {'sel1': sel1, 'sel2': sel2})
    await clear_toasts(pg)
    await pg.screenshot(path=os.path.join(OUT, '07-ticket-roundtrip-multi.png'))

    # 모두 저장하기 클릭 → 2건 저장
    await pg.click('#tkSaveAll'); await pg.wait_for_timeout(500)
    tk = await pg.evaluate("""() => { const t=FT.Store.currentTrip(); const ts=t.tickets;
      const a=ts.find(x=>x.code==='XX901'), b=ts.find(x=>x.code==='XX902');
      const cards=[...document.querySelectorAll('.tk-card')].map(c=>({ id:c.getAttribute('data-id'), txt:c.innerText.replace(/\\s+/g,' ').trim() }));
      return { n:ts.length, a:a||null, b:b||null, sheets:document.querySelectorAll('.sheet').length, cards,
        order: FT.Tickets.sortedTickets(t).map(x=>x.code), toast: document.getElementById('toastRoot').innerText.trim() }; }""")
    ok('⑧ [모두 저장하기] 한 번 → 가는 편 XX901 + 오는 편 XX902 2건 모두 저장 (총 4건 · 가는 편 → 경유·이동 → 오는 편 순서)',
       tk['n'] == 4 and tk['a'] and tk['b'] and tk['a']['kind'] == 'out' and tk['b']['kind'] == 'back', {'n': tk['n'], 'order': tk['order']})
    ok('⑧ 저장 값: XX901 out · date 2027-01-05 · 08:35/11:05 · 인천 T1→나리타 T3 · 예약번호 AB12CD / XX902 back · date 2027-01-12 · 10:40/13:30 · 나리타 T3→인천 T1 · AB12CD',
       tk['a'] and tk['a']['kind'] == 'out' and tk['a']['date'] == '2027-01-05' and tk['a']['depTime'] == '08:35' and tk['a']['arrTime'] == '11:05'
       and tk['a']['from'] == '인천 T1' and tk['a']['to'] == '나리타 T3' and tk['a']['booking'] == 'AB12CD'
       and tk['b']['kind'] == 'back' and tk['b']['date'] == '2027-01-12' and tk['b']['depTime'] == '10:40' and tk['b']['arrTime'] == '13:30'
       and tk['b']['from'] == '나리타 T3' and tk['b']['to'] == '인천 T1' and tk['b']['booking'] == 'AB12CD' and tk['sheets'] == 1,
       {'a': tk['a'], 'b': tk['b']})
    ok('⑧ 목록에 새 2건 카드 표시 · 날짜 2027-01-05 / 2027-01-12 메타 표시', len(tk['cards']) == 4
       and sum(1 for c in tk['cards'] if 'XX901' in c['txt'] and '2027-01-05' in c['txt'] and '인천 T1 → 나리타 T3' in c['txt']) == 1
       and sum(1 for c in tk['cards'] if 'XX902' in c['txt'] and '2027-01-12' in c['txt'] and '나리타 T3 → 인천 T1' in c['txt']) == 1,
       [c['txt'] for c in tk['cards'] if 'XX90' in c['txt']])

    # ── 예전 단일 객체 응답 하위 호환
    await pg.click('#tkAdd'); await pg.wait_for_timeout(350)
    state['resp'] = SINGLE_RESP
    async with pg.expect_file_chooser() as fc_info:
        await pg.click('#tkCapture')
    fc = await fc_info.value
    await fc.set_files(ICON_PNG)
    for _ in range(50):
        st = await pg.evaluate("() => ({ code:(document.getElementById('tkCode')||{}).value, waits:document.querySelectorAll('.ai-wait').length, note:(document.getElementById('tkAiNote')||{}).innerText || '' })")
        if st['code'] == 'NEX 41' and st['waits'] == 0 and '✅' in st['note']:
            break
        await pg.wait_for_timeout(200)
    sg = await pg.evaluate("""() => { const s=[...document.querySelectorAll('.sheet')].pop();
      return { code:document.getElementById('tkCode').value, dep:document.getElementById('tkDep').value, arr:document.getElementById('tkArr').value,
        from:document.getElementById('tkFrom').value, to:document.getElementById('tkTo').value, booking:document.getElementById('tkBooking').value,
        kindOn: s.querySelector('#tkKind button.on') ? s.querySelector('#tkKind button.on').getAttribute('data-v') : null,
        multiHidden: document.getElementById('tkMulti').hidden, note:document.getElementById('tkAiNote').innerText.replace(/\\s+/g,' ').trim(), sheets:document.querySelectorAll('.sheet').length }; }""")
    ok('⑧ 예전 단일 객체 응답(하위 호환): [single]로 감싸 1건 → 미리보기 없이 기존처럼 폼 자동 채움(경유·기차·NEX 41·15:00→16:02·나리타공항→도쿄역·XYZ9)',
       sg['multiHidden'] is True and sg['kindOn'] == 'via' and sg['code'] == 'NEX 41' and sg['dep'] == '15:00' and sg['arr'] == '16:02'
       and sg['from'] == '나리타공항' and sg['to'] == '도쿄역' and sg['booking'] == 'XYZ9' and sg['note'].startswith('✅') and '확인하고 저장' in sg['note'], sg)
    await pg.evaluate("FT.UI.closeAllSheets()"); await pg.wait_for_timeout(200)

    # ── 배열 최상위 응답 + 터미널·시간 정규화 직접 호출
    state['resp'] = ARRAY_RESP
    arr = await pg.evaluate("""async () => { const r = await FT.AI.extractTicket({ dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/l3vS0QAAAABJRU5ErkJggg==' });
      return r; }""")
    ok('⑧ 최상위 배열 응답도 배열로 · "9:05"→"09:05" · "18:20"→"18:20" · 날짜/예약번호 유지',
       isinstance(arr, list) and len(arr) == 2 and arr[0]['depTime'] == '09:05' and arr[1]['arrTime'] == '19:30'
       and arr[0]['date'] == '2027-02-01' and arr[1]['kind'] == 'back' and arr[0]['booking'] == 'CD34EF', arr)

    # AI 요청: 이미지 1장뿐 (가족 사진 0)
    bodies = state['reqs'][0]['body'] if state['reqs'] else ''
    try:
        j = json.loads(bodies); parts = j['contents'][0]['parts']; nimg = sum(1 for p in parts if 'inlineData' in p); ptext = ' '.join(p.get('text','') for p in parts if 'text' in p)
    except Exception:
        nimg, ptext = -1, ''
    ok('⑧ Gemini 요청은 캡처 이미지 1장 + 왕복·다구간 legs 프롬프트뿐 (요청 1회 · inlineData 1 · 가족 사진 0)',
       len(state['reqs']) >= 1 and nimg == 1 and 'legs' in ptext and 'depTerminal' in ptext and 'booking' in bodies and bodies.count('inlineData') == 1,
       {'reqs': len(state['reqs']), 'nimg': nimg})

    # 실제 개인정보(실제 PNR·편명) 코드에 0건
    all_src = ''
    for dirpath, _, files in os.walk(ROOT):
        if '.git' in dirpath: continue
        for fn in files:
            if fn == 'verify_v125.py':
                continue
            if fn.endswith(('.js', '.css', '.html', '.json', '.md', '.py')):
                try: all_src += open(os.path.join(dirpath, fn), encoding='utf-8', errors='ignore').read()
                except Exception: pass
    ok('🔒 실제 예약번호·실제 편명·실제 캡처 파일 코드/저장소 0건 (테스트는 가상 XX901·XX902·AB12CD 만)',
       ('I8L7JY' not in all_src) and ('7C1187' not in all_src) and ('7C1182' not in all_src), '')
    ok('⑧ 티켓: 콘솔 오류 · pageerror · 4xx/5xx 0', len(errs) == 0, errs[:4])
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
    summary = {}
    async with async_playwright() as p:
        env = dict(os.environ)
        libp = '/workspace/.local/browserlibs'
        if os.path.isdir(libp):
            env['LD_LIBRARY_PATH'] = libp + ((':' + env['LD_LIBRARY_PATH']) if env.get('LD_LIBRARY_PATH') else '')
        b = await p.chromium.launch(args=['--force-color-profile=srgb'], env=env)
        await run_phone(b, summary)
        await run_360(b)
        await run_kid(b, 1180, 820, shot=True)
        await run_kid(b, 1024, 768, shot=True)
        await run_kid_phone(b)
        await run_pdf(b)
        await run_tickets(b)
        await b.close()
    good = sum(1 for r in results if r[0])
    print('\n=== RESULT %d / %d PASS ===' % (good, len(results)), flush=True)
    fails = [r for r in results if not r[0]]
    for r in fails:
        print('FAILED:', r[1], '—', r[2], flush=True)
    sys.exit(0 if not fails else 1)

if __name__ == '__main__':
    asyncio.run(main())
