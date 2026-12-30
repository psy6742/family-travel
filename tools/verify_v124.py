# -*- coding: utf-8 -*-
"""우리 가족 여행 기록 v1.2.4 검증 — 로컬/라이브 공용 Playwright 테스트

사용:  python3 tools/verify_v124.py [BASE_URL|local] [OUT_DIR]
   BASE_URL 기본값 https://psy6742.github.io/family-travel/   ('local' 이면 로컬 서버 자동 기동)
   OUT_DIR  기본값 /workspace/downloads/family-travel-v124/live

검사 항목 (v1.2.4 — 7건):
 1) 💱 환율 계산기 — 아이 용돈과 완전 분리(t.allowance 를 만들지도 읽지도 않음 · 환전 기록 0에서 동작)
    · 무료 Open Access 기준환율 API https://open.er-api.com/v6/latest/KRW 자동 호출(HTTP 200 · CORS) → localStorage 캐시
    · 통화 선택 + 현지 금액 → ₩ 즉시 · 환율 숫자 직접 수정 → 그 값으로 계산 · 기준값으로 되돌리기
    · 오프라인/실패: 저장된 기준환율 → 캐시도 없으면 내장 기본값 · 출처 링크(Exchange Rate API)
 2) 🎫 항공·교통 추가/수정 모달 '📷 캡처로 자동 채우기' — Gemini 키 없으면 설정 안내 · 키 있으면
    예약 캡처 1장 → mock Gemini 응답으로 구분·편명·출발/도착 시각·출발지→도착지·예약번호·메모 자동 채움 · 저장
    · 요청에는 이미지(inlineData) 1장뿐 · js/photos.js 에 AI 호출 0
 3) 어른용 PDF — 🛍️ 그날 산 쇼핑 완전 삭제 · 아이 글 있으면 3칸, 없으면 경비+동선 지도 2칸 가로 꽉 차게
    · 첫 장 요약에 분류별 합계(건수 · 원화/외화 구분 · 개별 내역 없음)
 4) 아이용 일기장 — 상단 [그날 갔던 곳 | 대표 사진 4컷] 어른용 틀(2단 2×2) 통일 · 하단 50:50 [왼쪽 지도 | 오른쪽 오늘의 생각]
    · 맨 아래 💰 내 용돈으로 산 것 칩 한 줄(allowanceOn ON · 그날 기록 있을 때만 · 없으면 숨김)
 5) 아이용 1장 요약판 — 선택 시트 3번째 옵션 · 순백색 A4 딱 1장(page.pdf 1쪽) · 제목 '여행 기록 요약' · 기간·인원 ·
    대표 사진 2~4컷 · 날짜별로 간 곳 · 오늘의 생각 모음 · 비용·금액·경비·환율·용돈·결제 0 · 부연 설명(제출·학교) 0
 6) 폰 💰 아이 쓴 돈 모달 이모지 칸(경비 모달과 같은 ≡ 칸) · 저장·목록·고치기 표시
 7) 아이 용돈 탭 ON/OFF(allowanceOn) 기기 간 동기화 — prefs{allowanceOn, allowanceOnAt} 병합 · mergeFromSync · replaceRealFromSync · 레거시 시드
 + 버전 family-travel-v1.2.4 · 콘솔/pageerror/4xx 0 · 가족 사진 AI 전송 0
"""
import asyncio, hashlib, json, os, re, sys, threading
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from urllib.parse import urlparse
from playwright.async_api import async_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'https://psy6742.github.io/family-travel/'
if BASE not in ('local', 'LOCAL', 'LOCAL/'):
    if not BASE.endswith('/'):
        BASE += '/'
OUT = sys.argv[2] if len(sys.argv) > 2 else '/workspace/downloads/family-travel-v124/live'
os.makedirs(OUT, exist_ok=True)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
KID_BODY_MD5_V121 = 'c634f77c5acec74b1e7180332ab8a27c'
ICON_PNG = os.path.join(ROOT, 'icons', 'favicon-32.png')

results = []
def ok(name, cond, extra=''):
    results.append((bool(cond), name, str(extra)))
    print(('PASS ' if cond else 'FAIL ') + name + ((' — ' + str(extra)) if extra != '' else ''), flush=True)
    return bool(cond)

def seed_js(mode='adult', allow=False):
    return """() => {
      const st = FT.Demo.build(); st.currentTripId = st.trips[0].id;
      localStorage.setItem('ft_v1', JSON.stringify(st));
      localStorage.setItem('ft_settings_v1', JSON.stringify({mode:'%s', modeChosen:true, deviceId:'verify-v124', allowanceOn:%s}));
    }""" % (mode, 'true' if allow else 'false')

def seed_legacy_on_js():
    """v1.2.3 이하처럼 prefs(공유) 없이 기기 설정에만 allowanceOn:true 인 상태"""
    return """() => {
      const st = FT.Demo.build(); st.currentTripId = st.trips[0].id; delete st.prefs;
      localStorage.setItem('ft_v1', JSON.stringify(st));
      localStorage.setItem('ft_settings_v1', JSON.stringify({mode:'adult', modeChosen:true, deviceId:'verify-v124-legacy', allowanceOn:true}));
    }"""

async def clear_toasts(pg):
    try:
        await pg.evaluate("const r=document.getElementById('toastRoot'); if(r) r.innerHTML='';")
    except Exception:
        pass

async def route_external(pg):
    async def nomi(route):
        await route.fulfill(status=200, content_type='application/json', body='[]')
    await pg.route(re.compile(r'nominatim\.openstreetmap\.org'), nomi)

MOCK_TICKET = {
    'kind': 'via', 'cat': '기차', 'code': 'NEX 41', 'depTime': '15:00', 'arrTime': '16:02',
    'from': '나리타공항', 'to': '도쿄역', 'booking': 'XYZ9', 'memo': '리무진 · 4호차'
}

async def route_ai_mock(pg, ai_reqs):
    async def handler(route):
        req = route.request
        ai_reqs.append({'url': req.url, 'body': req.post_data or ''})
        body = json.dumps({'candidates': [{'content': {'parts': [{'text': json.dumps(MOCK_TICKET, ensure_ascii=False)}]}}]}, ensure_ascii=False)
        await route.fulfill(status=200, content_type='application/json', body=body)
    await pg.route(re.compile(r'generativelanguage\.googleapis\.com'), handler)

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


# ============================================================ 폰 390×844
async def run_phone(b, summary):
    errs, reqs, fx_resps, ai_reqs = [], [], [], []
    ctx = await b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2)
    pg = await ctx.new_page()
    collect(errs, pg, reqs, fx_resps)
    await route_external(pg)
    resp = await pg.goto(BASE, wait_until='networkidle')
    ok('폰: HTTP 200', resp.status == 200, resp.status)
    await pg.evaluate('document.fonts.ready'); await pg.wait_for_timeout(300)
    await pg.evaluate(seed_js('adult', False))
    await pg.reload(wait_until='networkidle'); await pg.wait_for_timeout(500)

    base = await pg.evaluate("""() => ({
      mapo: document.fonts.check("16px 'MapoPeacefull'"),
      bg: getComputedStyle(document.body).backgroundColor,
      ver: document.querySelector('script') ? 1 : 0
    })""")
    ok('마포한아름 글꼴 · 🍑 피치 크림 배경 유지', base['mapo'] and base['bg'] == 'rgb(255, 249, 245)', base)

    sw = await pg.evaluate("fetch('sw.js').then(r => r.text())")
    ok("sw.js 캐시 'family-travel-v1.2.4' · family-travel- 접두사 한정 정리 · tickets/pdf-print/allowance 프리캐시",
       "const CACHE = 'family-travel-v1.2.4'" in sw and "k.startsWith('family-travel-')" in sw and "k !== CACHE" in sw
       and "'./js/tickets.js'" in sw and "'./js/pdf-print.js'" in sw and "'./js/allowance.js'" in sw, '')

    # ── ⑦ 설정: 아이 용돈 탭 ON → 기기 설정 + 공유 prefs 기록
    await pg.click('[data-act="open-settings"]'); await pg.wait_for_timeout(350)
    await pg.click('#setAllow'); await pg.wait_for_timeout(350)
    onst = await pg.evaluate("""() => { const S=FT.Store; const p=S.realState().prefs||{}; const pay=FT.Sync.payloadState();
      return { on: document.getElementById('setAllow').classList.contains('on'), setting: S.getSettings().allowanceOn,
        prefOn: p.allowanceOn, prefAt: p.allowanceOnAt, payload: pay.prefs }; }""")
    ok('⑦ 스위치 ON → 설정(allowanceOn) + 공유 state prefs{allowanceOn:true, allowanceOnAt>0} + sync 페이로드에 포함',
       onst['on'] and onst['setting'] is True and onst['prefOn'] is True and onst['prefAt'] > 0
       and onst['payload']['allowanceOn'] is True and onst['payload']['allowanceOnAt'] == onst['prefAt'], onst)
    await clear_toasts(pg)
    await pg.screenshot(path=os.path.join(OUT, '04b-phone-settings-kid-toggle.png'))
    await pg.evaluate("FT.UI.closeAllSheets()"); await pg.wait_for_timeout(200)

    # ── ① 💱 환율 계산기 — 아이 용돈과 완전 분리 + 오늘 기준환율 자동 + 직접 수정
    await pg.click('[data-act="tab"][data-tab="expense"]'); await pg.wait_for_timeout(350)
    qb = await pg.evaluate("""() => [...document.querySelectorAll('.view .quickbar .qbtn')].map(b => ({ t:b.textContent.trim(), w:+b.getBoundingClientRect().width.toFixed(1), sw:b.scrollWidth, cw:b.clientWidth }))""")
    ok('경비 버튼 3등분 [＋ 경비 추가] [📷 영수증 인식] [💱 환율 계산기] 유지 · 글자 넘침 0',
       len(qb) == 3 and [x['t'] for x in qb] == ['＋ 경비 추가', '📷 영수증 인식', '💱 환율 계산기']
       and max(x['w'] for x in qb) - min(x['w'] for x in qb) <= 0.2 and all(x['sw'] <= x['cw'] + 1 for x in qb), qb)

    # 환전 기록(allowance)을 아예 없앤 여행에서도 작동해야 한다
    noallow = await pg.evaluate("() => { const t = FT.Store.currentTrip(); delete t.allowance; return !('allowance' in t); }")
    await pg.evaluate("FT.FX.clearCache(); 0")
    await pg.click('[data-act="open-fx-calc"]')
    live = None
    for _ in range(45):
        live = await pg.evaluate("""() => ({ cache: !!FT.FX.loadCache(), lb: document.getElementById('fxLb').textContent,
          rate: document.getElementById('fxRateShown').textContent, cur: document.getElementById('fxCur').value,
          sub: document.getElementById('fxSub').textContent })""")
        if live.get('cache') or '불러오지 못했' in live.get('sub', ''):
            break
        await pg.wait_for_timeout(300)
    await pg.wait_for_timeout(200)
    fx = await pg.evaluate("""() => { const c = FT.FX.loadCache(); const r = c ? c.krwPer.JPY : 0;
      return { cache: !!c, r: r, fmt: FT.FX.formatRate(r), shown: document.getElementById('fxRateShown').textContent,
        lb: document.getElementById('fxLb').textContent,
        inp: document.getElementById('fxRateInput').value, sub: document.getElementById('fxSub').textContent,
        unit: document.getElementById('fxUnitShown').textContent, sym: document.getElementById('fxSym').textContent,
        cur: document.getElementById('fxCur').value, src: FT.FX.rates().source,
        stillNoAllowance: !('allowance' in FT.Store.currentTrip()),
        link: (() => { const a = document.querySelector('.fx-credit a'); return a ? { href: a.getAttribute('href'), text: a.textContent.trim(), rel: a.getAttribute('rel'), tgt: a.getAttribute('target') } : null; })(),
        opts: [...document.querySelectorAll('#fxCur option')].map(o => o.value) }; }""")
    fx_ok = [x for x in fx_resps if 'open.er-api.com' in x['url'] and x['status'] == 200]
    ok('① 환율 계산기: 환전 기록(allowance) 없는 여행에서도 바로 동작 · t.allowance 를 만들지 않음',
       noallow and fx['stillNoAllowance'] and fx.get('cache'), fx.get('stillNoAllowance'))
    ok('① 오늘 기준환율 자동: open.er-api.com/v6/latest/KRW HTTP 200 · localStorage 캐시(ft_fx_rates_v1) · 화면에 표시',
       len(fx_ok) >= 1 and fx['cache'] and fx['r'] > 0 and fx['shown'] == fx['fmt'] and fx['inp'] == fx['fmt']
       and fx['lb'] == '오늘 기준환율' and 'ExchangeRate-API' in fx['sub'] and '하루 1회 갱신' in fx['sub'], {'shown': fx['shown'], 'fmt': fx['fmt'], 'api200': len(fx_ok), 'sub': fx['sub']})
    ok('① 여행 통화 자동 선택(도쿄 → JPY) · 통화 목록 12개 · 출처 링크', fx['cur'] == 'JPY' and len(fx['opts']) == 12 and 'KRW' not in fx['opts']
       and fx['link'] and fx['link']['href'] == 'https://www.exchangerate-api.com' and 'Exchange Rate API' in fx['link']['text'] and fx['link']['rel'] == 'noopener', fx['link'])

    await pg.fill('#fxAmount', '1000'); await pg.wait_for_timeout(200)
    jpy = await pg.evaluate("""() => { const c = FT.FX.loadCache(); const r = c.krwPer.JPY; const krw = Math.round(1000 * r);
      return { val: document.getElementById('fxResVal').textContent, sub: document.getElementById('fxResSub').textContent,
        expect: '₩' + krw.toLocaleString('en-US'), has: document.getElementById('fxResult').classList.contains('has') }; }""")
    ok('① ¥1,000 입력 → 우리 돈(₩) 즉시 표시 (기준환율 × 1,000 반올림)',
       jpy['val'] == jpy['expect'] and jpy['has'] and '1,000 ¥ ×' in jpy['sub'] and '원/엔' in jpy['sub'], jpy)

    await pg.select_option('#fxCur', 'USD'); await pg.wait_for_timeout(200)
    usd = await pg.evaluate("""() => { const c = FT.FX.loadCache(); const r = c.krwPer.USD;
      return { shown: document.getElementById('fxRateShown').textContent, fmt: FT.FX.formatRate(r), unit: document.getElementById('fxUnitShown').textContent,
        sym: document.getElementById('fxSym').textContent, val: document.getElementById('fxResVal').textContent,
        expect: '₩' + Math.round(1000 * r).toLocaleString('en-US') }; }""")
    ok('① 통화 선택(USD) → $ 달러 환율·기호·금액 갱신', usd['shown'] == usd['fmt'] and usd['unit'] == '달러' and usd['sym'] == '$' and usd['val'] == usd['expect'], usd)

    await pg.fill('#fxAmount', '100'); await pg.fill('#fxRateInput', '1300'); await pg.wait_for_timeout(200)
    ovr = await pg.evaluate("""() => ({ val: document.getElementById('fxResVal').textContent, sub: document.getElementById('fxResSub').textContent,
      resetHidden: document.getElementById('fxRateReset').hidden, lb: document.getElementById('fxLb').textContent, infosub: document.getElementById('fxSub').textContent,
      resub: document.querySelector('.fx-rate').textContent })""")
    ok('① 환율 숫자 직접 수정(1,300원/달러) → $100 = ₩130,000 즉시 계산 · "직접 입력한 환율" 안내 · 기준값으로 버튼 보임',
       ovr['val'] == '₩130,000' and '1,300원/달러' in ovr['sub'] and ovr['resetHidden'] is False and '직접 입력한 환율' in ovr['infosub'], ovr)

    await pg.select_option('#fxCur', 'JPY'); await pg.wait_for_timeout(200)
    await pg.fill('#fxAmount', '1000'); await pg.fill('#fxRateInput', '9.5'); await pg.wait_for_timeout(150)
    ovr2 = await pg.evaluate("() => ({ val: document.getElementById('fxResVal').textContent, sub: document.getElementById('fxResSub').textContent })")
    ok('① JPY 로 돌아와 직접 환율 9.5원/엔 → ¥1,000 = ₩9,500', ovr2['val'] == '₩9,500' and '9.5원/엔' in ovr2['sub'], ovr2)
    await clear_toasts(pg)
    await pg.screenshot(path=os.path.join(OUT, '01-fx-standalone.png'))
    await pg.click('#fxRateReset'); await pg.wait_for_timeout(200)
    rst = await pg.evaluate("""() => { const c = FT.FX.loadCache(); const r = c.krwPer.JPY;
      return { val: document.getElementById('fxResVal').textContent, inp: document.getElementById('fxRateInput').value,
        expect: '₩' + Math.round(1000 * r).toLocaleString('en-US'), hidden: document.getElementById('fxRateReset').hidden }; }""")
    ok('① "기준값으로" → 기준환율 복귀 · 다시 계산', rst['val'] == rst['expect'] and rst['hidden'] is True and rst['inp'] == fx['fmt'], rst)
    await pg.fill('#fxAmount', '1000'); await pg.wait_for_timeout(100)
    await pg.click('#fxClose'); await pg.wait_for_timeout(200)

    # 오프라인/실패 1: 캐시가 있으면 저장된 기준환율을 쓴다
    async def fx_abort(route):
        await route.abort()
    await pg.route(re.compile(r'open\.er-api\.com'), fx_abort)
    await pg.click('[data-act="open-fx-calc"]'); await pg.wait_for_timeout(500)
    cached_ui = await pg.evaluate("""() => ({ lb: document.getElementById('fxLb').textContent, rate: document.getElementById('fxRateShown').textContent, inp: document.getElementById('fxRateInput').value })""")
    ok('① 오프라인/실패(캐시 있음): 저장된 기준환율을 그대로 사용', cached_ui['lb'] == '저장된 기준환율' and cached_ui['rate'] == fx['fmt'] and cached_ui['inp'] == fx['fmt'], cached_ui)
    await pg.click('#fxClose'); await pg.wait_for_timeout(150)

    # 오프라인/실패 2: 캐시도 없으면 내장 기본값 → 환율 직접 입력
    await pg.evaluate("FT.FX.clearCache(); 0")
    await pg.click('[data-act="open-fx-calc"]'); await pg.wait_for_timeout(2500)
    fb = await pg.evaluate("""() => ({ lb: document.getElementById('fxLb').textContent, rate: document.getElementById('fxRateShown').textContent,
      sub: document.getElementById('fxSub').textContent, inp: document.getElementById('fxRateInput').value })""")
    await pg.fill('#fxAmount', '1000'); await pg.wait_for_timeout(150)
    fb2 = await pg.evaluate("() => ({ val: document.getElementById('fxResVal').textContent, cache: !!FT.FX.loadCache() })")
    ok('① 오프라인/실패(캐시 없음): 내장 기본값 9원/엔 표시 · ¥1,000 = ₩9,000 · 불러오지 못했다는 안내',
       fb['lb'] == '기본값 (참고용)' and fb['rate'] == '9' and fb['inp'] == '9' and '불러오지 못했어요' in fb['sub']
       and fb2['val'] == '₩9,000' and fb2['cache'] is False, dict(fb, **fb2))
    await pg.fill('#fxRateInput', '10'); await pg.wait_for_timeout(150)
    ok('① 오프라인에서도 환율 직접 입력(10원/엔) → ¥1,000 = ₩10,000', (await pg.evaluate("document.getElementById('fxResVal').textContent")) == '₩10,000', '')
    await pg.click('#fxClose'); await pg.wait_for_timeout(150)
    await pg.unroute(re.compile(r'open\.er-api\.com'), fx_abort)
    # 상태 원복 (방금 delete 한 allowance 는 저장되지 않았으므로 다시 읽으면 demo 그대로)
    await pg.evaluate("FT.Store.init(); FT.App.render(); 0"); await pg.wait_for_timeout(300)

    # ── ⑦ 병합 로직: 폰 ON(늦은 시각) ↔ 패드 OFF(이전 시각)
    mg = await pg.evaluate("""() => {
      const S = FT.Store;
      const trips = FT.Demo.build().trips;
      const mk = (prefs, upd) => ({ v:1, trips: JSON.parse(JSON.stringify(trips)), currentTripId: trips[0].id, updatedAt: upd, prefs: prefs });
      const phoneOn = mk({ allowanceOn:true, allowanceOnAt: 2000 }, 2000);
      const padOff = mk({ allowanceOn:false, allowanceOnAt: 1000 }, 1000);
      const m1 = S.mergeStates(padOff, phoneOn);   // 패드(로컬) OFF 가 오래됨 + 원격 폰 ON 이 늦음
      const m2 = S.mergeStates(phoneOn, padOff);
      const phoneOffLater = mk({ allowanceOn:false, allowanceOnAt: 3000 }, 3000);
      const m3 = S.mergeStates(phoneOn, phoneOffLater);
      const legacy = { v:1, trips: JSON.parse(JSON.stringify(trips)), currentTripId: trips[0].id, updatedAt: 500 };
      const m4 = S.mergeStates(phoneOn, legacy);
      const legacy2 = S.mergeStates(mk({allowanceOn:false, allowanceOnAt:0}, 500), phoneOn);
      return { m1: m1.prefs, m2: m2.prefs, m3: m3.prefs, m4: m4.prefs, m5: legacy2.prefs };
    }""")
    ok('⑦ mergeStates: 늦은 시각의 prefs 가 이김 (패드 OFF/폰 ON → ON · 순서 무관 · 더 늦은 OFF → OFF · 레거시 → ON)',
       mg['m1'] == {'allowanceOn': True, 'allowanceOnAt': 2000} and mg['m2'] == {'allowanceOn': True, 'allowanceOnAt': 2000}
       and mg['m3'] == {'allowanceOn': False, 'allowanceOnAt': 3000} and mg['m4'] == {'allowanceOn': True, 'allowanceOnAt': 2000}
       and mg['m5'] == {'allowanceOn': True, 'allowanceOnAt': 2000}, mg)

    syncres = await pg.evaluate("""() => {
      const S = FT.Store;
      S.setSettings({ allowanceOn: false });
      S.realState().prefs = { allowanceOn:false, allowanceOnAt: 1000 };
      const remote = JSON.parse(JSON.stringify(FT.Sync.payloadState()));
      remote.prefs = { allowanceOn:true, allowanceOnAt: Date.now() + 100000 };
      const r = S.mergeFromSync(remote, { noSchedule: true });
      const afterMerge = { changed: r.changed, setting: S.getSettings().allowanceOn, pref: S.realState().prefs.allowanceOn, prefAt: S.realState().prefs.allowanceOnAt };
      const remote2 = JSON.parse(JSON.stringify(remote));
      remote2.prefs = { allowanceOn:false, allowanceOnAt: Date.now() + 200000 };
      S.replaceRealFromSync(remote2);
      const afterReplace = { setting: S.getSettings().allowanceOn, pref: S.realState().prefs.allowanceOn };
      S.setAllowanceOn(true);
      return { afterMerge, afterReplace, payload: FT.Sync.payloadState().prefs };
    }""")
    ok('⑦ mergeFromSync: 드라이브의 폰 ON(prefs) → 패드 설정 allowanceOn true 로 자동 반영',
       syncres['afterMerge']['changed'] is True and syncres['afterMerge']['setting'] is True and syncres['afterMerge']['pref'] is True
       and syncres['afterMerge']['prefAt'] == syncres['afterMerge']['prefAt'], syncres['afterMerge'])
    ok('⑦ replaceRealFromSync(드라이브에서 불러오기): 꺼진 prefs(더 늦은 시각) → 설정 false · setAllowanceOn(true) → 페이로드 true',
       syncres['afterReplace'] == {'setting': False, 'pref': False} and syncres['payload']['allowanceOn'] is True and syncres['payload']['allowanceOnAt'] > 0, syncres)

    # ── ⑥ 폰 💰 아이 쓴 돈 모달 이모지 칸
    await pg.evaluate("document.querySelector('.view .chips-scroll').scrollLeft = 99999"); await pg.wait_for_timeout(150)
    await pg.click('#expAllowChip'); await pg.wait_for_timeout(350)
    await pg.click('[data-act="allow-spend-add"]'); await pg.wait_for_timeout(350)
    em = await pg.evaluate("""() => { const s=document.querySelector('.sheet'); const e=document.getElementById('alwSpEmoji'); const it=document.getElementById('alwSpItem');
      const er=e?e.getBoundingClientRect():null, ir=it?it.getBoundingClientRect():null;
      return { cls:s.className, title:s.querySelector('h2').textContent, has: !!e, placeholder: e?e.getAttribute('placeholder'):null,
        aria: e?e.getAttribute('aria-label'):null, w: er?+er.width.toFixed(1):0, h: er?+er.height.toFixed(1):0,
        sameRow: !!(e && it && Math.abs(er.top - ir.top) < 2 && er.right < ir.left), fields:[...s.querySelectorAll('.field > span')].map(x=>x.textContent.trim()),
        sw:s.scrollWidth, cw:s.clientWidth, emojiCls: e?e.className:null }; }""")
    ok('⑥ 어른 쓴 돈 추가 모달: 경비 모달과 같은 ≡ 40×40 이모지 칸 · 무엇을 샀나요와 한 줄',
       em['has'] and 'alw-adult-form' in em['cls'] and em['placeholder'] == '≡' and em['w'] == 40 and em['h'] == 40
       and em['sameRow'] and '무엇을 샀나요?' in em['fields'] and 'place-emoji' in em['emojiCls'] and em['sw'] <= em['cw'], em)
    await pg.fill('#alwSpEmoji', '🍜'); await pg.fill('#alwSpPlace', '검증 가게'); await pg.fill('#alwSpItem', '검증 라멘'); await pg.fill('#alwSpAmt', '1200')
    await pg.click('#alwSave'); await pg.wait_for_timeout(350)
    sp1 = await pg.evaluate("""() => { const t=FT.Store.currentTrip(); const x=t.allowance.spends.find(s=>s.item==='검증 라멘');
      const row=[...document.querySelectorAll('#alwSpendList .erow')].find(r=>r.textContent.indexOf('검증 라멘')>=0);
      return { emoji: x?x.emoji:null, amount: x?x.amount:0, rowIco: row?row.querySelector('.eico').textContent.trim():null, n: t.allowance.spends.length }; }""")
    ok('⑥ 이모지 🍜 저장 → spend.emoji · 목록 .eico 에도 이모지 표시', sp1['emoji'] == '🍜' and sp1['amount'] == 1200 and sp1['rowIco'] == '🍜' and sp1['n'] == 6, sp1)
    await pg.click('#alwSpendList .erow:has-text("검증 라멘")'); await pg.wait_for_timeout(350)
    em2 = await pg.evaluate("""() => ({ title: document.querySelector('.sheet h2').textContent, emoji: document.getElementById('alwSpEmoji').value, item: document.getElementById('alwSpItem').value })""")
    ok('⑥ 쓴 돈 고치기 모달: 저장한 이모지 🍜 미리 채움', em2['title'] == '쓴 돈 고치기' and em2['emoji'] == '🍜' and em2['item'] == '검증 라멘', em2)
    await pg.fill('#alwSpEmoji', '🍦'); await pg.click('#alwSave'); await pg.wait_for_timeout(350)
    sp2 = await pg.evaluate("""() => { const t=FT.Store.currentTrip(); const x=t.allowance.spends.find(s=>s.item==='검증 라멘');
      const row=[...document.querySelectorAll('#alwSpendList .erow')].find(r=>r.textContent.indexOf('검증 라멘')>=0);
      const demoRow=[...document.querySelectorAll('#alwSpendList .erow')].find(r=>r.textContent.indexOf('피카츄 키링')>=0);
      return { emoji: x.emoji, rowIco: row.querySelector('.eico').textContent.trim(), demoIco: demoRow?demoRow.querySelector('.eico').textContent.trim():null,
        all: [...document.querySelectorAll('#alwSpendList .erow .eico')].map(e=>e.textContent.trim()) }; }""")
    ok('⑥ 이모지 고치기 🍦 → 저장·목록 갱신 · 기존 목록 이모지(⚡ 등) 표시 유지', sp2['emoji'] == '🍦' and sp2['rowIco'] == '🍦' and sp2['demoIco'] == '⚡', sp2)
    await pg.click('#alwSpendList .erow:has-text("검증 라멘")'); await pg.wait_for_timeout(350)
    await pg.fill('#alwSpEmoji', '🍦'); await pg.wait_for_timeout(100)
    await clear_toasts(pg)
    await pg.screenshot(path=os.path.join(OUT, '07-adult-allow-emoji.png'))
    await pg.evaluate("FT.UI.closeAllSheets()"); await pg.wait_for_timeout(200)

    # ── ② 🎫 항공·교통 캡처로 자동 채우기
    await pg.click('[data-act="open-tickets"]'); await pg.wait_for_timeout(350)
    await pg.click('#tkAdd'); await pg.wait_for_timeout(350)
    tk = await pg.evaluate("""() => { const ss=[...document.querySelectorAll('.sheet')]; const s=ss[ss.length-1]; const b=s.querySelector('#tkCapture');
      const r=b?b.getBoundingClientRect():null; const hint=s.querySelector('.tk-captureblock .hint');
      return { has: !!b, txt: b?b.textContent.trim():null, hint: hint?hint.textContent.replace(/\\s+/g,' ').trim():null,
        w: r?+r.width.toFixed(1):0, h: r?+r.height.toFixed(1):0, sw:s.scrollWidth, cw:s.clientWidth,
        title:s.querySelector('h2').textContent }; }""")
    ok('② 항공·교통 추가 모달에 「📷 캡처로 자동 채우기」 버튼 · 예약 캡처 1장 안내 · 가족 사진 올리지 말 것 명시',
       tk['has'] and tk['txt'] == '📷 캡처로 자동 채우기' and '예약 캡처' in tk['hint'] and '가족 사진은 올리지 마세요' in tk['hint']
       and tk['sw'] <= tk['cw'] and tk['h'] >= 36, tk)
    await clear_toasts(pg)
    await pg.screenshot(path=os.path.join(OUT, '02-ticket-capture-btn.png'))

    # 키 없음 → 설정 안내 문구
    nokey = await pg.evaluate("""() => ({ key: FT.AI.hasKey(), noteHidden: document.getElementById('tkAiNote').hidden })""")
    await pg.click('#tkCapture'); await pg.wait_for_timeout(350)
    nk = await pg.evaluate("""() => { const n=document.getElementById('tkAiNote'); return { hidden:n.hidden, cls:n.className, txt:n.innerText.replace(/\\s+/g,' ').trim(), toast:document.getElementById('toastRoot').innerText.trim() }; }""")
    ok('② Gemini 키가 없으면 설정 안내 문구 표시(모달 안 note + 토스트) · AI 요청 0',
       nokey['key'] is False and nk['hidden'] is False and 'Gemini API 키가 없어요' in nk['txt'] and '설정(⚙️)' in nk['txt']
       and 'Gemini API 키' in nk['toast'] and len(ai_reqs) == 0, nk)

    # 키 있음 + mock Gemini
    await pg.evaluate("FT.Store.setSettings({geminiKey:'AIza-verify-v124'}); 0")
    await route_ai_mock(pg, ai_reqs)
    async with pg.expect_file_chooser() as fc_info:
        await pg.click('#tkCapture')
    fc = await fc_info.value
    await fc.set_files(ICON_PNG)
    cap = None
    for _ in range(40):
        cap = await pg.evaluate("""() => ({ code: document.getElementById('tkCode') ? document.getElementById('tkCode').value : null,
          note: document.getElementById('tkAiNote') ? document.getElementById('tkAiNote').innerText.replace(/\\s+/g,' ').trim() : null,
          waits: document.querySelectorAll('.ai-wait').length })""")
        if cap['code'] == 'NEX 41' and cap['waits'] == 0:
            break
        await pg.wait_for_timeout(250)
    filled = await pg.evaluate("""() => { const s=[...document.querySelectorAll('.sheet')].pop();
      return { kindOn: s.querySelector('#tkKind button.on') ? s.querySelector('#tkKind button.on').getAttribute('data-v') : null,
        cat: document.getElementById('tkCat').value, code: document.getElementById('tkCode').value,
        dep: document.getElementById('tkDep').value, arr: document.getElementById('tkArr').value,
        from: document.getElementById('tkFrom').value, to: document.getElementById('tkTo').value,
        booking: document.getElementById('tkBooking').value, memo: document.getElementById('tkMemo').value,
        url: document.getElementById('tkUrl').value, note: document.getElementById('tkAiNote').innerText.replace(/\\s+/g,' ').trim(),
        noteCls: document.getElementById('tkAiNote').className, sheets: document.querySelectorAll('.sheet').length }; }""")
    ok('② 캡처 1장 → Gemini 자동 채움: 경유·이동 · 기차 · NEX 41 · 15:00/16:02 · 나리타공항→도쿄역 · 예약번호 XYZ9 · 메모 · 확인 안내',
       filled['kindOn'] == 'via' and filled['cat'] == '기차' and filled['code'] == 'NEX 41' and filled['dep'] == '15:00' and filled['arr'] == '16:02'
       and filled['from'] == '나리타공항' and filled['to'] == '도쿄역' and filled['booking'] == 'XYZ9' and '리무진' in filled['memo']
       and filled['note'].startswith('✅') and '확인하고 저장' in filled['note'] and 'ok' in filled['noteCls'] and filled['sheets'] == 2, filled)
    await clear_toasts(pg)
    await pg.screenshot(path=os.path.join(OUT, '02b-ticket-capture-filled.png'))
    await pg.click('#tkSave'); await pg.wait_for_timeout(400)
    saved = await pg.evaluate("""() => { const t=FT.Store.currentTrip(); const x=t.tickets.find(k=>k.code==='NEX 41');
      return { n: t.tickets.length, x: x || null }; }""")
    ok('② 자동 채운 값 그대로 저장 → 항공·교통 3건 (NEX 41 · 15:00 → 16:02 · XYZ9)',
       saved['n'] == 3 and saved['x'] and saved['x']['kind'] == 'via' and saved['x']['cat'] == '기차'
       and saved['x']['depTime'] == '15:00' and saved['x']['arrTime'] == '16:02' and saved['x']['from'] == '나리타공항'
       and saved['x']['to'] == '도쿄역' and saved['x']['booking'] == 'XYZ9', saved)

    # AI 요청 내용 확인: 이미지 1장 + 예약 캡처 프롬프트 (가족 사진·다른 사진 없음)
    body0 = ai_reqs[0]['body'] if ai_reqs else ''
    try:
        j = json.loads(body0)
        parts = j['contents'][0]['parts']
        nimg = sum(1 for p in parts if 'inlineData' in p)
        ptext = ' '.join(p.get('text', '') for p in parts if 'text' in p)
    except Exception:
        nimg, ptext = -1, ''
    ok('② Gemini 요청은 사용자가 누른 순간의 캡처 이미지 1장 + 예약 캡처 프롬프트뿐 (요청 1회 · 가족 사진 0)',
       len(ai_reqs) == 1 and nimg == 1 and '예약 캡처' in ptext and '항공' in ptext and 'inlineData' in body0 and body0.count('inlineData') == 1,
       {'reqs': len(ai_reqs), 'nimg': nimg})
    await pg.evaluate("FT.UI.closeAllSheets()"); await pg.wait_for_timeout(200)

    # 정적 경계: photos.js 에는 AI 호출 코드가 없다
    photos_js = open(os.path.join(ROOT, 'js', 'photos.js'), encoding='utf-8').read()
    ok('🔒 js/photos.js 에 AI(Gemini) 호출 코드 0줄 (가족 사진은 AI 경로를 지나지 않는다)',
       not re.search(r'generativelanguage|generative-?ai|gemini|FT\.AI|inlineData|extractShopping|parseReceipt|extractTicket', photos_js, re.I), '')

    # 일부러 끊은 open.er-api.com 요청(route.abort)이 브라우저 콘솔에 남기는 net::ERR_FAILED 한 줄만 제외
    errs[:] = [e for e in errs if 'net::ERR_FAILED' not in e]
    ok('폰: 콘솔 오류 · pageerror · 4xx/5xx 0 (일부러 끊은 open.er-api.com 요청의 ERR_FAILED 만 제외)', len(errs) == 0, errs[:4])
    summary['ai_reqs'] = len(ai_reqs)
    summary['fx_resps'] = fx_resps
    await ctx.close()


# ============================================================ 폰 360×780
async def run_360(b):
    errs = []
    ctx = await b.new_context(viewport={'width': 360, 'height': 780}, device_scale_factor=2)
    pg = await ctx.new_page()
    collect(errs, pg)
    await route_external(pg)
    await pg.goto(BASE, wait_until='networkidle'); await pg.evaluate('document.fonts.ready')
    # v1.2.3 이하처럼 공유 prefs 없이 이 기기 설정에만 allowanceOn:true → init 이 공유 prefs 로 옮긴다
    await pg.evaluate(seed_legacy_on_js()); await pg.reload(wait_until='networkidle'); await pg.wait_for_timeout(500)
    seed = await pg.evaluate("""() => { const p=FT.Store.realState().prefs||{}; return { setting: FT.Store.getSettings().allowanceOn, on: p.allowanceOn, at: p.allowanceOnAt, payload: FT.Sync.payloadState().prefs }; }""")
    ok('⑦ 예전 기기 설정(allowanceOn:true) → 첫 로드에 공유 prefs{allowanceOn:true, allowanceOnAt} 로 시드 → sync 페이로드에 포함',
       seed['setting'] is True and seed['on'] is True and seed['at'] > 0 and seed['payload']['allowanceOn'] is True, seed)

    await pg.click('[data-act="tab"][data-tab="expense"]'); await pg.wait_for_timeout(300)
    await pg.click('[data-act="open-fx-calc"]'); await pg.wait_for_timeout(500)
    fx = await pg.evaluate("""() => { const s=document.querySelector('.sheet'); const r=s.getBoundingClientRect();
      const out=[...s.querySelectorAll('input,select,.fx-editrow button')].filter(el=>{ const q=el.getBoundingClientRect(); return q.width>0 && (q.left < r.left - 0.5 || q.right > r.right + 0.5); }).length;
      return { sw:s.scrollWidth, cw:s.clientWidth, out: out, docSw: document.documentElement.scrollWidth, h:+r.height.toFixed(1) }; }""")
    ok('360px: 환율 계산기 시트 가로 넘침 0 · 칸 넘침 0', fx['sw'] <= fx['cw'] and fx['out'] == 0 and fx['docSw'] == 360 and fx['h'] <= 780, fx)
    await pg.click('#fxClose'); await pg.wait_for_timeout(200)

    await pg.evaluate("document.querySelector('.view .chips-scroll').scrollLeft = 99999"); await pg.wait_for_timeout(150)
    await pg.click('#expAllowChip'); await pg.wait_for_timeout(300)
    await pg.click('[data-act="allow-spend-add"]'); await pg.wait_for_timeout(300)
    sm = await pg.evaluate("""() => { const s=document.querySelector('.sheet'); const r=s.getBoundingClientRect(); const e=document.getElementById('alwSpEmoji').getBoundingClientRect(); const it=document.getElementById('alwSpItem').getBoundingClientRect();
      return { sw:s.scrollWidth, cw:s.clientWidth, h:+r.height.toFixed(1), emojiW:+e.width.toFixed(1), gap:+(it.left-e.right).toFixed(1), sameRow: Math.abs(e.top-it.top)<2, docSw: document.documentElement.scrollWidth }; }""")
    ok('360px: 쓴 돈 모달 이모지 칸 + 무엇을 샀나요 한 줄 · 넘침 0', sm['sw'] <= sm['cw'] and sm['h'] <= 780 and sm['emojiW'] == 40 and sm['sameRow'] and sm['gap'] >= 4 and sm['docSw'] == 360, sm)
    await pg.evaluate("FT.UI.closeAllSheets()"); await pg.wait_for_timeout(150)

    await pg.click('[data-act="open-tickets"]'); await pg.wait_for_timeout(250)
    await pg.click('#tkAdd'); await pg.wait_for_timeout(300)
    tk = await pg.evaluate("""() => { const s=[...document.querySelectorAll('.sheet')].pop(); const b=document.getElementById('tkCapture').getBoundingClientRect(); const r=s.getBoundingClientRect();
      return { sw:s.scrollWidth, cw:s.clientWidth, h:+s.getBoundingClientRect().height.toFixed(1), capIn: b.left >= r.left && b.right <= r.right, capW:+b.width.toFixed(1) }; }""")
    ok('360px: 항공·교통 추가 모달 + 캡처 버튼 넘침 0', tk['sw'] <= tk['cw'] and tk['capIn'] and tk['h'] <= 780, tk)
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
    ok(f'아이 모드 {w}: 상단 탭 ‘💰 아이’ (v1.2.1 용돈 대시보드 유지)', any('아이' in t for t in tabs) and not any('용돈' in t for t in tabs), tabs)
    await pg.click('[data-act="kid-tab"][data-tab="allowance"]'); await pg.wait_for_timeout(450)
    kb = await pg.evaluate("() => { const b=document.querySelector('.alw-body'); return b ? b.outerHTML : null; }")
    md5 = hashlib.md5(kb.encode('utf-8')).hexdigest() if kb else ''
    ok(f'아이 모드 {w}: 💰 아이 탭(저금통 대시보드) v1.2.1 그대로 (alw-body md5 일치)', md5 == KID_BODY_MD5_V121, md5)
    lay = await pg.evaluate("() => ({ tiles: document.querySelectorAll('.alw-tile').length, sw: document.documentElement.scrollWidth })")
    ok(f'아이 모드 {w}: 용돈 대시보드 유지 · 가로 넘침 0', lay['tiles'] == 2 and lay['sw'] == w, lay)
    ok(f'아이 모드 {w}: 콘솔 오류 · pageerror · 4xx/5xx 0', len(errs) == 0, errs[:4])
    await ctx.close()


# ============================================================ PDF (데스크톱 900×1200, A4 794px = zoom 1)
async def run_pdf(b, summary):
    errs, reqs = [], []
    ctx = await b.new_context(viewport={'width': 900, 'height': 1200}, device_scale_factor=2)
    pg = await ctx.new_page()
    collect(errs, pg, reqs)
    await route_external(pg)
    await pg.goto(BASE, wait_until='networkidle'); await pg.evaluate('document.fonts.ready')
    await pg.evaluate(seed_js('adult', True)); await pg.reload(wait_until='networkidle'); await pg.wait_for_timeout(500)
    await pg.evaluate("window.__printed = 0; window.print = () => { window.__printed++; }; 0")

    # ---------- 선택 시트: 3개 옵션 + 부연 설명(학교·제출) 없음
    await pg.evaluate("FT.PDF.openChoice()"); await pg.wait_for_timeout(350)
    ch = await pg.evaluate("""() => { const s=document.querySelector('.sheet');
      return { title: s.querySelector('h2').textContent, opts: [...s.querySelectorAll('.pdf-opt')].map(b => ({ k: b.getAttribute('data-pdf'), t: b.innerText.replace(/\\s+/g,' ').trim() })),
        txt: s.innerText.replace(/\\s+/g,' ').trim() }; }""")
    ok('⑤ PDF 선택 시트: 어른용 책자 · 아이용 일기장 · 아이용 1장 요약판 3개 옵션',
       ch['title'] == '어떤 책자로 만들까요?' and [o['k'] for o in ch['opts']] == ['adult', 'kid', 'kid1']
       and '아이용 1장 요약판' in ch['opts'][2]['t'] and '순백색 A4 딱 1장' in ch['opts'][2]['t'], [o['k'] for o in ch['opts']])
    ok('⑤ 선택 시트에 "학교"·"제출" 같은 부연 설명 문구 0',
       not re.search(r'학교|제출|보고서|숙제', ch['txt']) and '그날 산 쇼핑' not in ch['txt'], '')
    await pg.evaluate("FT.UI.closeAllSheets()"); await pg.wait_for_timeout(150)

    # ---------- ③ 어른용 책자
    await pg.evaluate("FT.PDF.openPreview('adult')"); await pg.wait_for_timeout(400)
    tiles = await wait_tiles(pg)
    ok('어른 PDF: 지도 OSM 타일 · 사진 모두 로드', tiles['n'] >= 8 and tiles['loaded'] == tiles['n'] and tiles['imgLoaded'] == tiles['imgs'], tiles)
    ad = await pg.evaluate("""() => { const r=document.getElementById('printRoot'); const pages=[...r.querySelectorAll('.pdf-page')]; const txt=r.querySelector('.pdf-pages').innerText;
      const p0=pages[0], p1=pages[1], p3=pages[3], p7=pages[7];
      const cellHeads = (p) => [...p.querySelectorAll('.pdf-cell h3')].map(h=>h.textContent.trim());
      const cats = [...p0.querySelectorAll('.pdf-cat')].map(c => ({ name: c.querySelector('.pdf-cat-top b').textContent.trim(), cnt: c.querySelector('.pdf-cat-cnt').textContent.trim(),
        amts: [...c.querySelectorAll('.pdf-cat-amts b')].map(b=>b.textContent.trim()), labels: [...c.querySelectorAll('.pdf-cat-amts i')].map(i=>i.textContent.trim()) }));
      return {
        n: pages.length, widths: pages.map(p=>+p.getBoundingClientRect().width.toFixed(1)), bgs: [...new Set(pages.map(p=>getComputedStyle(p).backgroundColor))],
        overflow: pages.map((p,i)=>[i, p.scrollHeight > p.clientHeight + 1]).filter(x=>x[1]).map(x=>x[0]),
        childOver: pages.map((p,i)=>{ const pr=p.getBoundingClientRect(); let over=false; [...p.children].forEach(c=>{ if (c.getBoundingClientRect().bottom > pr.bottom - 8) over = true; }); return over ? i : -1; }).filter(i=>i>=0),
        banned: /용돈|추억\\s*지도|그날 산 쇼핑|그날의 쇼핑/.test(txt), shopRows: r.querySelectorAll('.pdf-shop-row,.pdf-shopping').length,
        shopHead: [...r.querySelectorAll('.pdf-cell h3')].filter(h=>/쇼핑/.test(h.textContent)).length,
        dayHeads: pages.slice(1).map(cellHeads), dayCols: pages.slice(1).map(p => p.querySelector('.pdf-cols3') ? 'c3' : (p.querySelector('.pdf-cols2') ? 'c2' : 'none')),
        p0: { text: p0.innerText, chips: p0.querySelectorAll('.pdf-chip').length, overview: p0.querySelectorAll('.pdf-ov').length, cats: cats,
          sum: (p0.querySelector('.pdf-cost-main')||{innerText:''}).innerText.replace(/\\s+/g,' ').trim() },
        p1: { heads: cellHeads(p1), tl: p1.querySelectorAll('.pdf-tl-item').length, pola: p1.querySelectorAll('.pdf-pola').length, polaImgs: p1.querySelectorAll('.pdf-pola img').length,
          diary: (p1.querySelector('.pdf-diary')||{innerText:''}).innerText.trim(), mapW: +(p1.querySelector('.pdf-cols3 .pdf-cell-map').getBoundingClientRect().width.toFixed(1)) },
        p3: { heads: cellHeads(p3), hasDiary: !!p3.querySelector('.pdf-diary'), hasDiaryCell: !!p3.querySelector('.pdf-cell-diary'),
          cells: p3.querySelectorAll('.pdf-cols2 .pdf-cell').length,
          gridW: +(p3.querySelector('.pdf-cols2').getBoundingClientRect().width.toFixed(1)),
          expW: +(p3.querySelector('.pdf-cols2 .pdf-cell-exp').getBoundingClientRect().width.toFixed(1)),
          mapW: +(p3.querySelector('.pdf-cols2 .pdf-cell-map').getBoundingClientRect().width.toFixed(1)),
          pageInnerW: +(p3.clientWidth - 80).toFixed(1) },
        p7: { heads: cellHeads(p7), hasDiary: !!p7.querySelector('.pdf-diary') }
      }; }""")
    ok('어른용 책자: 1 + 8 = 9장 · A4 794px · 모두 순백색 rgb(255,255,255) · 페이지 넘침 0',
       ad['n'] == 9 and all(w == 794 for w in ad['widths']) and ad['bgs'] == ['rgb(255, 255, 255)']
       and len(ad['overflow']) == 0 and len(ad['childOver']) == 0, {'n': ad['n'], 'overflow': ad['overflow'], 'childOver': ad['childOver']})
    ok('③ 어른 PDF: 🛍️ 그날 산 쇼핑(셀·제목·행) 완전 삭제 · 용돈/추억 지도 없음',
       ad['banned'] is False and ad['shopRows'] == 0 and ad['shopHead'] == 0, {'banned': ad['banned'], 'shopRows': ad['shopRows']})
    ok('③ 어른 PDF 하단: 아이 글 있는 날(DAY 1·2) 3칸 [경비 내역 · 동선 지도 · 아이의 오늘의 생각] · 글 없는 날(DAY 3~8) 2칸 [경비 내역 · 동선 지도]',
       ad['p1']['heads'] == ['💰 그날의 경비 내역', '🗺️ 그날의 동선 지도', '🧒 아이의 오늘의 생각'] and '드디어 도쿄에 왔어요' in ad['p1']['diary']
       and ad['dayCols'] == ['c3', 'c3', 'c2', 'c2', 'c2', 'c2', 'c2', 'c2']
       and ad['p3']['heads'] == ['💰 그날의 경비 내역', '🗺️ 그날의 동선 지도'] and not ad['p3']['hasDiary'] and not ad['p3']['hasDiaryCell'],
       {'p1': ad['p1']['heads'], 'cols': ad['dayCols'], 'p3': ad['p3']['heads']})
    ok('③ 아이 글 없는 날 2칸이 가로를 꽉 채움 (그리드 폭 = 본문 폭 714 · 경비 326 + 지도 378 · 셀 2개)',
       ad['p3']['cells'] == 2 and abs(ad['p3']['gridW'] - 714) <= 1 and abs(ad['p3']['gridW'] - ad['p3']['pageInnerW']) <= 1
       and ad['p3']['expW'] + ad['p3']['mapW'] + 10 >= 700 and ad['p3']['mapW'] > ad['p1']['mapW'], ad['p3'])
    cats = {c['name']: c for c in ad['p0']['cats']}
    ok('③ 첫 장 요약에 분류별 합계: 식비(6건 ₩125,000·¥8,380) · 교통(4건 ₩60,000·¥4,590) · 숙소(1건 ¥52,000) · 입장료(3건 ¥21,200)',
       len(ad['p0']['cats']) == 4 and cats.get('식비', {}).get('cnt') == '6건' and cats.get('식비', {}).get('amts') == ['₩125,000', '¥8,380']
       and cats.get('식비', {}).get('labels') == ['원화', '엔화']
       and cats.get('교통', {}).get('cnt') == '4건' and cats.get('교통', {}).get('amts') == ['₩60,000', '¥4,590']
       and cats.get('숙소', {}).get('cnt') == '1건' and cats.get('숙소', {}).get('amts') == ['¥52,000']
       and cats.get('입장료', {}).get('cnt') == '3건' and cats.get('입장료', {}).get('amts') == ['¥21,200']
       and '분류별 합계' in ad['p0']['text'] and ad['p0']['chips'] == 8 and ad['p0']['overview'] == 8
       and '₩185,000' in ad['p0']['sum'] and '¥86,170' in ad['p0']['sum'], ad['p0']['cats'])
    ok('③ 분류별 합계는 합계만 — 개별 경비 이름(공항 편의점 간식 · 도쿄역 라멘 저녁)은 첫 장에 없음',
       '공항 편의점 간식' not in ad['p0']['text'] and '도쿄역 라멘 저녁' not in ad['p0']['text'] and '스카이라이너' not in ad['p0']['text'], '')

    pages = await pg.query_selector_all('.pdf-page')
    await pages[0].scroll_into_view_if_needed(); await pg.wait_for_timeout(150)
    await clear_toasts(pg)
    await pages[0].screenshot(path=os.path.join(OUT, '03-pdf-adult-cover.png'))
    await pages[3].scroll_into_view_if_needed(); await pg.wait_for_timeout(150)
    await pages[3].screenshot(path=os.path.join(OUT, '04-pdf-adult-2col.png'))
    await pg.click('#pdfPrintBtn'); await pg.wait_for_timeout(700)
    printed = await pg.evaluate("window.__printed")
    pdfbytes = await pg.pdf(format='A4', print_background=True, prefer_css_page_size=True)
    cnt = pdfbytes.count(b'/Type /Page') - pdfbytes.count(b'/Type /Pages')
    ok('어른 PDF: 🖨️ 인쇄 · PDF 저장 → window.print() 1회 · page.pdf() 9쪽', printed == 1 and cnt == 9, {'printed': printed, 'pages': cnt})
    await pg.evaluate("FT.PDF.close()"); await pg.wait_for_timeout(200)

    # ---------- ④ 아이용 일기장
    await pg.evaluate("FT.PDF.openPreview('kid')"); await pg.wait_for_timeout(400)
    tiles2 = await wait_tiles(pg)
    ok('아이 PDF: 지도 OSM 타일 · 사진 모두 로드', tiles2['n'] >= 8 and tiles2['loaded'] == tiles2['n'] and tiles2['imgLoaded'] == tiles2['imgs'], tiles2)
    kd = await pg.evaluate("""() => { const r=document.getElementById('printRoot'); const pages=[...r.querySelectorAll('.pdf-page')]; const txt=r.querySelector('.pdf-pages').innerText;
      const p0=pages[0], p2=pages[2], p3=pages[3], p7=pages[7];
      const kids = (p) => ({ main: [...p.querySelector('.pdf-kid-main').children].map(c => c.className.replace('pdf-kid-sec ','').split(' ').filter(x=>x.startsWith('pdf-kid-')).join(',')),
        bottom: [...p.querySelector('.pdf-kid-bottom').children].map(c => c.className.replace('pdf-cell ','').split(' ').filter(x=>x.startsWith('pdf-kid-')).join(',')),
        bottomHeads: [...p.querySelectorAll('.pdf-kid-bottom h3')].map(h=>h.textContent.trim()),
        mapW: +p.querySelector('.pdf-kid-mapcell').getBoundingClientRect().width.toFixed(1),
        diaryW: +p.querySelector('.pdf-kid-diary').getBoundingClientRect().width.toFixed(1),
        photoCols: getComputedStyle(p.querySelector('.pdf-kid-photos .pdf-photos4')).gridTemplateColumns.split(' ').length,
        pola: p.querySelectorAll('.pdf-kid-photos .pdf-pola').length, polaImgs: p.querySelectorAll('.pdf-kid-photos .pdf-pola img').length,
        polaAspect: (() => { const im=p.querySelector('.pdf-kid-photos .pdf-pola-img'); return im ? +(im.getBoundingClientRect().width / im.getBoundingClientRect().height).toFixed(2) : 0; })(),
        placeNums: [...p.querySelectorAll('.pdf-place-num')].map(e=>e.textContent.trim()),
        allow: (() => { const a=p.querySelector('.pdf-kid-allow'); if (!a) return null; return { lb: a.querySelector('.pdf-kid-allow-lb').textContent.trim(),
          chips: [...a.querySelectorAll('.pdf-kid-allow-chip')].map(c => ({ ico: c.querySelector('i').textContent.trim(), item: c.querySelector('b').textContent.trim(), amt: c.querySelector('em').textContent.trim() })),
          txt: a.innerText.replace(/\\s+/g,' ').trim() }; })() });
      return { n: pages.length, widths: pages.map(p=>+p.getBoundingClientRect().width.toFixed(1)), bgs:[...new Set(pages.map(p=>getComputedStyle(p).backgroundColor))],
        overflow: pages.map((p,i)=>[i, p.scrollHeight > p.clientHeight + 1]).filter(x=>x[1]).map(x=>x[0]),
        childOver: pages.map((p,i)=>{ const pr=p.getBoundingClientRect(); let over=false; [...p.children].forEach(c=>{ if (c.getBoundingClientRect().bottom > pr.bottom - 8) over = true; }); return over ? i : -1; }).filter(i=>i>=0),
        banned: /어른|경비|환전|₩|원화/.test((p0.querySelector('.pdf-kid-allow')||{innerText:''}).innerText),
        hasShopping: /그날 산 쇼핑/.test(txt) || r.querySelectorAll('.pdf-shop-row,.pdf-shopping').length > 0 || [...r.querySelectorAll('.pdf-cell h3')].some(h=>/쇼핑/.test(h.textContent)),
        p0: kids(p0), p1: kids(pages[1]), p2: kids(p2), p3: kids(p3), p7: kids(p7),
        p0banner: p0.querySelector('.pdf-kid-banner').innerText.replace(/\\s+/g,' ').trim(),
        p0diary: (p0.querySelector('.pdf-kid-diary-text')||{innerText:''}).innerText.trim(),
        p2empty: !!p2.querySelector('.pdf-kid-diary-empty'), p2pins: [...p2.querySelectorAll('.pdf-pin-dot')].map(e=>e.textContent.trim()),
        p0pins: [...p0.querySelectorAll('.pdf-pin-dot')].map(e=>e.textContent.trim()), p0lines: p0.querySelectorAll('.pdf-map-svg polyline').length }; }""")
    ok('④ 아이용 일기장: 날짜별 8장 · 794px A4 · 모두 순백색 · 페이지 넘침 0(용돈 칩 줄 포함)',
       kd['n'] == 8 and all(w == 794 for w in kd['widths']) and kd['bgs'] == ['rgb(255, 255, 255)']
       and len(kd['overflow']) == 0 and len(kd['childOver']) == 0, {'n': kd['n'], 'overflow': kd['overflow'], 'childOver': kd['childOver']})
    ok('④ 아이 PDF: 🛍️ 그날 산 쇼핑 셀·제목·행 없음 유지', kd['hasShopping'] is False, kd['hasShopping'])
    ok('④ 아이 PDF 상단: 어른용 틀과 같은 2단 [그날 갔던 곳 | 대표 사진 4컷] · 사진 2×2(2열) · 폴라로이드 1:1 · ①~④',
       kd['p0']['main'] == ['pdf-kid-places', 'pdf-kid-photos'] and kd['p0']['photoCols'] == 2 and kd['p0']['pola'] == 4 and kd['p0']['polaImgs'] == 4
       and abs(kd['p0']['polaAspect'] - 1) <= 0.03 and kd['p0']['placeNums'] == ['①', '②', '③', '④'], {'main': kd['p0']['main'], 'cols': kd['p0']['photoCols'], 'aspect': kd['p0']['polaAspect']})
    ok('④ 아이 PDF 하단 좌우: 왼쪽 🗺️ 그날의 일정 경로 지도 · 오른쪽 📝 아이의 오늘의 생각 · 50:50 (지도 쪽이 살짝 넓음)',
       kd['p0']['bottom'] == ['pdf-kid-mapcell', 'pdf-kid-diary'] and kd['p0']['bottomHeads'] == ['🗺️ 그날의 일정 경로 지도', '📝 아이의 오늘의 생각']
       and abs(kd['p0']['mapW'] / kd['p0']['diaryW'] - 1.08) <= 0.02 and kd['p2']['bottom'] == ['pdf-kid-mapcell', 'pdf-kid-diary']
       and kd['p2empty'] is True, {'bottom': kd['p0']['bottom'], 'heads': kd['p0']['bottomHeads'], 'ratio': round(kd['p0']['mapW'] / kd['p0']['diaryW'], 3), 'p2empty': kd['p2empty']})
    ok('④ 아이 PDF 지도: OSM 타일 + 번호 핀 + 🏨 숙소 핀 + 점선 경로 그대로 · 아이 글 있는 날(1/5) 일기 표시',
       kd['p0pins'] == ['🏨', '1', '2', '3', '4'] and kd['p0lines'] == 2 and '드디어 도쿄에 왔어요' in kd['p0diary']
       and '나의 여행 일기' in kd['p0banner'], {'pins': kd['p0pins'], 'lines': kd['p0lines']})
    ok('④ 맨 아래 💰 내 용돈으로 산 것 칩: 1/5 ⚡ 피카츄 키링 ¥1,320 · 🎁 가챠폰 한 번 ¥400 / 1/7 🍬 구미 젤리 ¥200 · 🃏 포켓몬 카드 스티커 ¥380',
       kd['p0']['allow'] and kd['p0']['allow']['lb'] == '💰 내 용돈으로 산 것'
       and kd['p0']['allow']['chips'] == [{'ico': '⚡', 'item': '피카츄 키링', 'amt': '¥1,320'}, {'ico': '🎁', 'item': '가챠폰 한 번', 'amt': '¥400'}]
       and kd['p2']['allow'] and kd['p2']['allow']['chips'] == [{'ico': '🍬', 'item': '구미 젤리', 'amt': '¥200'}, {'ico': '🃏', 'item': '포켓몬 카드 스티커', 'amt': '¥380'}], {'p0': kd['p0']['allow'], 'p2': kd['p2']['allow']})
    ok('④ 용돈 사용 기록 없는 날(1/8·1/11·1/12)은 줄 숨김 · 1/6 은 🍓 딸기 모찌 ¥350 1개 · 어른 경비·환전·₩ 금액 없음',
       kd['p1']['allow'] and kd['p1']['allow']['chips'] == [{'ico': '🍓', 'item': '딸기 모찌', 'amt': '¥350'}]
       and kd['p3']['allow'] is None and kd['p7']['allow'] is None and kd['banned'] is False, {'p1': kd['p1']['allow'], 'p3': kd['p3']['allow'], 'p7': kd['p7']['allow'], 'banned': kd['banned']})
    await clear_toasts(pg)
    pages = await pg.query_selector_all('.pdf-page')
    await pages[0].scroll_into_view_if_needed(); await pg.wait_for_timeout(150)
    await pages[0].screenshot(path=os.path.join(OUT, '05-pdf-kid-day.png'))
    pdfbytes2 = await pg.pdf(format='A4', print_background=True, prefer_css_page_size=True)
    cnt2 = pdfbytes2.count(b'/Type /Page') - pdfbytes2.count(b'/Type /Pages')
    ok('아이용 일기장: 인쇄 미디어 page.pdf() 페이지 수 8 (용돈 칩 줄이 있어도 1일 1장 유지)', cnt2 == 8, cnt2)

    # allowanceOn OFF → 용돈 칩 줄 자체가 사라진다
    await pg.evaluate("FT.Store.setSettings({allowanceOn:false}); FT.PDF.openPreview('kid'); 0"); await pg.wait_for_timeout(500)
    off = await pg.evaluate("""() => { const r=document.getElementById('printRoot'); return { allow: r.querySelectorAll('.pdf-kid-allow').length, pages: r.querySelectorAll('.pdf-page').length }; }""")
    ok('④ 아이 용돈 탭 OFF → 아이용 일기장에서 💰 내 용돈으로 산 것 줄이 아예 사라짐', off['allow'] == 0 and off['pages'] == 8, off)
    await pg.evaluate("FT.Store.setSettings({allowanceOn:true}); FT.PDF.close(); 0"); await pg.wait_for_timeout(200)

    # ---------- ⑤ 아이용 1장 요약판
    await pg.evaluate("FT.PDF.openPreview('kid1')"); await pg.wait_for_timeout(400)
    tiles3 = await wait_tiles(pg)
    ok('⑤ 1장 요약판: 사진 2~4컷 모두 로드 (지도 없음)', 2 <= tiles3['s1'] <= 4 and tiles3['s1Loaded'] == tiles3['s1'] and tiles3['n'] == 0, tiles3)
    s1 = await pg.evaluate("""() => { const r=document.getElementById('printRoot'); const pages=[...r.querySelectorAll('.pdf-page')]; const p=pages[0];
      const txt=p.innerText;
      const it = FT.Store.currentTrip();
      const mask = [];
      (it.itinerary||[]).forEach(x => { if (x.place) mask.push(x.place); });
      Object.values(it.dayLabels||{}).forEach(v => { if (v) mask.push(v); });
      Object.values(it.diaries||{}).forEach(v => { if (v) mask.push(String(v).trim()); });
      if (it.title) mask.push(it.title); if (it.people) mask.push(it.people);
      let masked = txt;
      mask.slice().sort((a,b)=>b.length-a.length).forEach(s => { masked = masked.split(s).join(' 〈내용〉 '); });
      const cur = /[₩¥$€₫฿£]|\\d[\\d,]*\\s*(?:원|엔)|(?:^|\\s)(?:원|엔)(?=$|[\\s),.])/gm;
      const banned = /경비|용돈|환율|결제|가격|금액|비용|총액|합계|입장료|식비|교통비|숙소|영수증|현금|카드|제출|학교|보고서|숙제|쇼핑/gm;
      const rawBanned = (txt.match(banned) || []);
      const rawCur = (txt.match(cur) || []);
      const maskedBanned = (masked.match(banned) || []);
      const maskedCur = (masked.match(cur) || []);
      // 원문에서 걸린 쇼핑 단어가 모두 장소명 '긴자 쇼핑'(사용자 일정 내용) 안에만 있는지
      const shopIdx = []; let i = -1; while ((i = txt.indexOf('쇼핑', i + 1)) >= 0) shopIdx.push(i);
      const inPlace = shopIdx.every(k => txt.slice(Math.max(0, k - 3), k + 4).indexOf('긴자 쇼핑') >= 0);
      return { n: pages.length, widths: pages.map(x=>+x.getBoundingClientRect().width.toFixed(1)), bgs:[...new Set(pages.map(x=>getComputedStyle(x).backgroundColor))],
        overflow: p.scrollHeight > p.clientHeight + 1,
        childOver: [...p.children].some(c => c.getBoundingClientRect().bottom > p.getBoundingClientRect().bottom - 8),
        h1: p.querySelector('h1') ? p.querySelector('h1').textContent.trim() : null,
        kicker: p.querySelector('.pdf-s1-kicker') ? p.querySelector('.pdf-s1-kicker').textContent.trim() : null,
        meta: p.querySelector('.pdf-s1-meta') ? p.querySelector('.pdf-s1-meta').innerText.replace(/\\s+/g,' ').trim() : '',
        photos: p.querySelectorAll('.pdf-s1-photo img').length, photoCols: getComputedStyle(p.querySelector('.pdf-s1-photos')).gridTemplateColumns.split(' ').length,
        days: [...p.querySelectorAll('.pdf-s1-day')].map(x => x.innerText.replace(/\\s+/g,' ').trim()),
        diaries: [...p.querySelectorAll('.pdf-s1-diary')].map(x => x.innerText.replace(/\\s+/g,' ').trim()),
        heads: [...p.querySelectorAll('.pdf-s1-sec h2')].map(h=>h.textContent.trim()),
        foot: (p.querySelector('.pdf-foot')||{innerText:''}).innerText.replace(/\\s+/g,' ').trim(),
        rawBanned: rawBanned, rawCur: rawCur, maskedBanned: maskedBanned, maskedCur: maskedCur, shopIdx: shopIdx.length, inPlace: inPlace,
        txt: txt.replace(/\\s+/g,' ').trim(), hasAllow: !!p.querySelector('.pdf-kid-allow'), toolbar: document.querySelector('.pdf-toolbar b') ? document.querySelector('.pdf-toolbar b').textContent.trim() : '' }; }""")
    ok('⑤ 아이용 1장 요약판: 순백색 A4 딱 1장 (794px · 넘침 0) · 툴바 제목 · 제목 "여행 기록 요약"',
       s1['n'] == 1 and s1['widths'] == [794] and s1['bgs'] == ['rgb(255, 255, 255)'] and not s1['overflow'] and not s1['childOver']
       and s1['toolbar'] == '🖨️ 아이용 1장 요약판' and s1['h1'] == '여행 기록 요약' and s1['hasAllow'] is False, {'n': s1['n'], 'w': s1['widths'], 'h1': s1['h1']})
    ok('⑤ 1장 요약 구성: 여행 기간 · 인원 · 대표 사진 2~4컷(4컷) · 날짜별로 간 곳 8일 · 아이의 오늘의 생각 2일',
       '2027.1.5' in s1['meta'] and '7박 8일' in s1['meta'] and '어른 2 · 아이 1' in s1['meta'] and '2027.1 도쿄 가족여행' in s1['meta']
       and 2 <= s1['photos'] <= 4 and len(s1['days']) == 8 and len(s1['diaries']) == 2
       and s1['heads'] == ['📅 날짜별로 간 곳', '📝 아이의 오늘의 생각']
       and 'DAY 1' in s1['days'][0] and '1/5' in s1['days'][0] and '나리타공항 도착' in s1['days'][0] and '11:05' in s1['days'][0]
       and '드디어 도쿄에 왔어요' in s1['diaries'][0] and '디즈니랜드에 갔어요' in s1['diaries'][1], {'meta': s1['meta'], 'photos': s1['photos'], 'days': len(s1['days']), 'diaries': len(s1['diaries']), 'heads': s1['heads']})
    ok('⑤ 비용·금액·경비·환율·용돈·결제 정보 0% (통화기호 0 · 숫자+원/엔 0 · 금액 단어 0 — 일정 장소·아이 글 등 사용자 내용 제외 본문 기준)',
       len(s1['maskedCur']) == 0 and len(s1['maskedBanned']) == 0 and len(s1['rawCur']) == 0
       and all(w in ('쇼핑',) for w in s1['rawBanned']) and s1['inPlace'], {'maskedBanned': s1['maskedBanned'], 'maskedCur': s1['maskedCur'], 'rawCur': s1['rawCur'], 'rawBanned': s1['rawBanned'], 'shopOnlyPlaceName': s1['inPlace']})
    ok('⑤ "제출"·"학교" 같은 부연 설명 문구 0건 (1장 요약판 전체 텍스트)',
       not re.search(r'제출|학교|보고서|숙제', s1['txt']), '')
    await clear_toasts(pg)
    el1 = await pg.query_selector('.pdf-page')
    await el1.scroll_into_view_if_needed(); await pg.wait_for_timeout(150)
    await el1.screenshot(path=os.path.join(OUT, '06-pdf-kid-1page-summary.png'))
    pdfbytes3 = await pg.pdf(format='A4', print_background=True, prefer_css_page_size=True)
    cnt3 = pdfbytes3.count(b'/Type /Page') - pdfbytes3.count(b'/Type /Pages')
    ok('⑤ 1장 요약판: 인쇄 미디어 page.pdf() 페이지 수 정확히 1', cnt3 == 1, cnt3)
    await pg.evaluate("FT.PDF.close()"); await pg.wait_for_timeout(200)

    ext = sorted(set(urlparse(u).netloc for u in reqs if not u.startswith(BASE)))
    ai = [u for u in reqs if re.search(r'generativelanguage|generativemini|aiplatform|openai|anthropic', u, re.I)]
    allowed = {'tile.openstreetmap.org', 'cdn.jsdelivr.net', ''}
    ok('PDF: 외부 요청은 OSM 타일·글꼴 CDN 뿐 · AI 호출 0 · 가족 사진 AI 전송 0', set(ext).issubset(allowed) and len(ai) == 0, {'ext': ext, 'ai': ai[:3]})
    ok('PDF: 콘솔 오류 · pageerror · 4xx/5xx 0', len(errs) == 0, errs[:4])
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
        await run_kid(b, 1180, 820, shot_prefix='11')
        await run_kid(b, 1024, 768, shot_prefix=None)
        await run_pdf(b, summary)
        await b.close()
    good = sum(1 for r in results if r[0])
    print('\n=== RESULT %d / %d PASS ===' % (good, len(results)), flush=True)
    fails = [r for r in results if not r[0]]
    for r in fails:
        print('FAILED:', r[1], '—', r[2], flush=True)
    sys.exit(0 if not fails else 1)

if __name__ == '__main__':
    asyncio.run(main())
