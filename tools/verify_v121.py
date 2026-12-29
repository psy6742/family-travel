# -*- coding: utf-8 -*-
"""우리 가족 여행 기록 v1.2.1 검증 — 로컬/라이브 공용 Playwright 테스트

사용:  python3 tools/verify_v121.py [BASE_URL] [OUT_DIR]
   BASE_URL 기본값 https://psy6742.github.io/family-travel/
   OUT_DIR  기본값 /workspace/downloads/family-travel-v121/live

검사 항목(v1.2.1 6건 + 💰 용돈 탭):
  · index.html 파비콘 ?v=121 (apple-touch · icon-192 · favicon-32)
  · 폰 지도: 하단 카드 가운데 손잡이 띠 삭제 · 📍 위치를 찾지 못한 곳 누를 때마다 1/3 → 2/3 → 3/3 → 1/3 순차 이동
  · 아이 모드 지도: [‹] [🧭 일정] [날짜 칩] [• 1/5 8곳] 1줄 통합 · 지도 영역 확대
  · 아이 모드 일정 제목: 이모지가 배경 없이 시간과 장소명 사이에 (시간 ✈️ 장소명)
  · 추억 지도: 지역 추가·관리 우리나라 2단계 (서울 먼저 시 8 + 도 9 → 도별 시·군) · 제주시/서귀포시 분리 색칠
  · 💰 용돈: 설정 ON/OFF · 아이 모드 3번째 탭 + 어른 경비 맨 끝 [아이 용돈] · 해외 통화 자동/변경 · 환전 3칸 수기(자동 계산 0)
    · 왼쪽 패널 3종 삭제(수수료 안내·÷ 공식·바꾼 우리 돈 박스) · `원화` 표기 · 타일 `우리 돈` · 국내 원화 전용
  · 항목(id)별 동기화 합치기(allowance) · photos.js/allowance.js AI 호출 0 · sw.js v1.2.1 접두사 정리 · 콘솔/페이지 오류 0
"""
import asyncio, base64, json, os, re, sys, threading
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from playwright.async_api import async_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'https://psy6742.github.io/family-travel/'
if not BASE.endswith('/'):
    BASE += '/'
OUT = sys.argv[2] if len(sys.argv) > 2 else '/workspace/downloads/family-travel-v121/live'
os.makedirs(OUT, exist_ok=True)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PNG_BYTES = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAFElEQVR4nGP8z8Dwn4EIwESMolGFlCkEAI2sAgH6f6Z8AAAAAElFTkSuQmCC')

results = []
def ok(name, cond, extra=''):
    results.append((bool(cond), name, str(extra)))
    print(('PASS ' if cond else 'FAIL ') + name + ((' — ' + str(extra)) if extra != '' else ''))
    return bool(cond)

async def clear_toasts(pg):
    try:
        await pg.evaluate("const r = document.getElementById('toastRoot'); if (r) r.innerHTML = '';")
    except Exception:
        pass

async def route_external(pg):
    """Nominatim 은 빈 결과 [] 로 응답 (위치 못 찾은 곳 테스트 결정성). 로컬일 때만 OSM 타일도 1px PNG 로.
    라이브에서는 실제 OSM 타일로 스크린샷을 남긴다."""
    async def tiles(route):
        await route.fulfill(status=200, content_type='image/png', body=PNG_BYTES)
    async def nomi(route):
        await route.fulfill(status=200, content_type='application/json', body='[]')
    if BASE.startswith('http://127.0.0.1'):
        await pg.route(re.compile(r'tile\.openstreetmap\.org'), tiles)
    await pg.route(re.compile(r'nominatim\.openstreetmap\.org'), nomi)

def collect(errs, pg):
    pg.on('console', lambda m: errs.append('console.error: ' + m.text) if m.type == 'error' else None)
    pg.on('pageerror', lambda e: errs.append('pageerror: ' + str(e)))
    pg.on('response', lambda r: errs.append('http ' + str(r.status) + ' ' + r.url) if r.status >= 400 else None)


# ============================================================ 폰 390×844 (어른 모드)
async def run_phone(b, shots):
    errs = []
    ctx = await b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2)
    pg = await ctx.new_page()
    collect(errs, pg)
    await route_external(pg)
    resp = await pg.goto(BASE, wait_until='networkidle')
    ok('폰: HTTP 200', resp.status == 200, resp.status)
    await pg.evaluate('document.fonts.ready'); await pg.wait_for_timeout(400)

    # ── 3. 파비콘 ?v=121
    fav = await pg.evaluate("""() => [...document.querySelectorAll('link[rel*="icon"]')].map(l => ({rel: l.rel, href: l.getAttribute('href')}))""")
    ok('파비콘 3종 모두 ?v=121', len(fav) == 3 and all(str(f['href']).endswith('?v=121') for f in fav), fav)
    html = await (await pg.request.get(BASE + 'index.html')).text()
    ok('index.html 파비콘 ?v=121 3곳', html.count('?v=121') >= 3 and 'favicon-32.png?v=121' in html and 'icon-192.png?v=121' in html and 'apple-touch-icon.png?v=121' in html, html.count('?v=121'))
    ok('파비콘 파일 실제 200', (await pg.request.get(BASE + 'icons/favicon-32.png?v=121')).status == 200)

    # ── 기본: 용돈 기능 OFF → 탭 없음
    await pg.evaluate("FT.Store.setActive('demo')"); await pg.wait_for_timeout(600)
    await pg.click('[data-act="tab"][data-tab="expense"]'); await pg.wait_for_timeout(400)
    off = await pg.evaluate("""() => ({chip: document.querySelectorAll('#expAllowChip').length, txt: document.querySelector('.cats').textContent, on: FT.Store.getSettings().allowanceOn})""")
    ok('설정 기본값: 아이 용돈 OFF', off['on'] is False, off['on'])
    ok('어른 경비: OFF일 때 아이 용돈 탭 없음', off['chip'] == 0 and '아이 용돈' not in off['txt'], off['txt'][:60])

    # ── 설정에서 ON
    await pg.click('[data-act="open-settings"]'); await pg.wait_for_timeout(400)
    sw0 = await pg.evaluate("""() => { const b=document.getElementById('setAllow'); return b ? {aria:b.getAttribute('aria-checked'), on:b.classList.contains('on'), txt: b.closest('.field').textContent} : null; }""")
    ok('설정에 아이 용돈 기능 스위치(기본 꺼짐)', sw0 and sw0['aria'] == 'false' and sw0['on'] is False and '아이 용돈' in sw0['txt'], sw0 and sw0['aria'])
    await pg.click('#setAllow'); await pg.wait_for_timeout(400)
    sw1 = await pg.evaluate("""() => { const b=document.getElementById('setAllow'); return {aria:b.getAttribute('aria-checked'), on:b.classList.contains('on'), stored:FT.Store.getSettings().allowanceOn}; }""")
    ok('스위치 ON → 설정 저장', sw1['aria'] == 'true' and sw1['on'] and sw1['stored'] is True, sw1)
    await pg.click('.sheet-close'); await pg.wait_for_timeout(400)

    # ── 어른 경비 맨 끝 [ 아이 용돈 ] 탭
    chips = await pg.evaluate("""() => [...document.querySelectorAll('.cats .cat:not(.add)')].map(e => ({t: e.textContent.trim(), id: e.id, cls: e.className}))""")
    ok('어른 경비: 맨 끝에 [💰 아이 용돈] 탭', len(chips) >= 3 and '아이 용돈' in chips[-1]['t'] and chips[-1]['id'] == 'expAllowChip', [c['t'] for c in chips])
    await pg.click('#expAllowChip'); await pg.wait_for_timeout(500)

    ad = await pg.evaluate("""() => {
      const q = (s) => document.querySelector(s);
      const cards = [...document.querySelectorAll('.alw-card')].map(e => e.className);
      const exch = q('.alw-card.exch'); const spend = q('.alw-card.spend');
      return {
        exist: !!q('.alw-adult'), cards,
        hero: q('.alw-hero').innerText.replace(/\\n+/g, ' | '),
        bal: q('.alw-bal').textContent, sub: q('.alw-bal-sub').textContent, pct: q('.alw-pct').textContent,
        lg: [...document.querySelectorAll('.alw-lg')].map(e => e.textContent.replace(/\\s+/g, ' ').trim()),
        tiles: [...document.querySelectorAll('.alw-tile')].map(e => e.innerText.replace(/\\n+/g, ' | ')),
        cur: q('#alwCurSel') ? {v: q('#alwCurSel').value, opts: [...q('#alwCurSel').options].map(o => o.value)} : null,
        exchTxt: exch ? exch.innerText : '', spendTxt: spend ? spend.innerText : '',
        tip: document.querySelectorAll('.alw-tipbig').length, sum: document.querySelectorAll('.alw-exsum').length, note: document.querySelectorAll('.alw-exnote').length,
        cells: [...document.querySelectorAll('.alw-excell')].map(e => e.innerText.replace(/\\n+/g, ' | ')),
        total: q('.alw-total') ? q('.alw-total').innerText.replace(/\\n+/g, ' | ') : '',
        sw: document.documentElement.scrollWidth, iw: innerWidth
      };
    }""")
    ok('어른 경비 → 아이 용돈 화면 열림', ad['exist'] and len(ad['cards']) == 2, ad['cards'])
    ok('환전 통화 자동 = ¥ 엔 (JPY)', ad['cur'] and ad['cur']['v'] == 'JPY' and ad['cur']['opts'] == ['JPY', 'USD', 'EUR', 'CNY', 'TWD', 'THB', 'VND', 'HKD', 'SGD', 'GBP', 'AUD', 'PHP'], ad['cur'])
    ok('왼쪽 환전 기록: 3종 삭제(수수료 안내·÷ 공식·바꾼 우리 돈 박스)', ad['tip'] == 0 and ad['sum'] == 0 and ad['note'] == 0 and '수수료 때문에' not in ad['exchTxt'] and '÷' not in ad['exchTxt'], (ad['tip'], ad['sum'], ad['note']))
    ok('환전 기록 행: 원화 표기(원화 얼마 아님)', '원화 얼마' not in ad['exchTxt'] and any(c.startswith('원화 |') for c in ad['cells']) and '50,000원' in ad['exchTxt'] and '9.25원/엔' in ad['exchTxt'] and '¥5,300' in ad['exchTxt'], ad['cells'])
    ok('상단 타일: 환전 / 우리 돈 (쓴 돈 아님)', len(ad['tiles']) == 2 and '환전' in ad['tiles'][0] and '¥5,300' in ad['tiles'][0] and '우리 돈' in ad['tiles'][1] and '₩50,000' in ad['tiles'][1] and '쓴 돈' not in ad['tiles'][1], ad['tiles'])
    ok('요약: 남은 용돈 ¥2,650 · 50% 썼어요 · 쓴 돈/남은 돈 바', ad['bal'] == '¥2,650' and ad['pct'] == '50% 썼어요' and ad['lg'] == ['쓴 돈 ¥2,650', '남은 돈 ¥2,650'] and '기념품 5개를 사고도 ¥2,650이 남았어요!' in ad['sub'], (ad['bal'], ad['pct'], ad['lg'], ad['sub']))
    ok('쓴 돈 기록: 5개 · 합계 ¥2,650', '쓴 돈 기록' in ad['spendTxt'] and '쓴 돈 모두 5개' in ad['total'] and '합계 ¥2,650' in ad['total'], ad['total'])
    ok('폰: 가로 넘침 없음(용돈 탭)', ad['sw'] <= ad['iw'] + 1, (ad['sw'], ad['iw']))
    await clear_toasts(pg)
    if shots:
        await pg.screenshot(path=OUT + '/01-phone-adult-allowance-tab.png')

    # 통화 바꾸기
    await pg.select_option('#alwCurSel', 'USD'); await pg.wait_for_timeout(500)
    usd = await pg.evaluate("""() => { const q=(s)=>document.querySelector(s); const t=FT.Store.currentTrip(); return {cur:t.allowance.cur, tile: q('.alw-tile.exch').innerText.replace(/\\n+/g,' | '), bal: q('.alw-bal').textContent, sel: q('#alwCurSel').value}; }""")
    ok('통화 변경 USD → $ 표시 · 저장', usd['cur'] == 'USD' and usd['sel'] == 'USD' and '$' in usd['tile'] and '$' in usd['bal'], usd)
    await pg.select_option('#alwCurSel', 'JPY'); await pg.wait_for_timeout(500)
    jpy = await pg.evaluate("() => FT.Store.currentTrip().allowance.cur")
    ok('통화 다시 JPY 로 복원', jpy == 'JPY', jpy)

    # ── 환전 기록 추가 모달 (수기 3칸 · 자동 계산 0)
    await pg.click('[data-act="allow-exchange-add"]'); await pg.wait_for_timeout(500)
    md = await pg.evaluate("""() => { const sh=document.querySelector('.sheet.alw-modal'); if(!sh) return null; const q=(s)=>sh.querySelector(s);
      return { title: sh.querySelector('h2').textContent, note: q('.alw-mnote').innerText.includes('수수료 때문에 자동으로 계산하지 않고'), labels: [...sh.querySelectorAll('.alw-mcard-lb')].map(e=>e.textContent), units: [...sh.querySelectorAll('.alw-mfields .unit')].map(e=>e.textContent), sufs: [...sh.querySelectorAll('.alw-mfields .suf')].map(e=>e.textContent),
        date: q('#alwExDate') ? q('#alwExDate').value : null, place: q('#alwExPlace') ? q('#alwExPlace').value : null, krw: q('#alwExKrw').value, rate: q('#alwExRate').value, yen: q('#alwExYen').value,
        btns: [...sh.querySelectorAll('.alw-mbtn')].map(e=>e.textContent), hasWonAlma: sh.textContent.includes('원화 얼마') }; }""")
    ok('환전 추가 모달: 수수료 안내는 팝업에만', md and md['note'] and md['title'] == '환전 기록 추가', md and md['title'])
    ok('환전 추가 모달: 라벨 원화 · 환율 얼마 · 최종 외화 얼마', md and md['labels'] == ['원화', '환율 얼마', '최종 외화 얼마'] and not md['hasWonAlma'], md and md['labels'])
    ok('환전 추가 모달: 단위 ₩ 원 / 원/엔 / ¥ 엔 · 빈 입력칸', md and md['units'] == ['₩', '¥'] and md['sufs'] == ['원', '원/엔', '엔'] and md['krw'] == '' and md['rate'] == '' and md['yen'] == '', md and (md['units'], md['sufs']))
    ok('환전 추가 모달: 버튼 계속 추가 · 추가하고 닫기', md and md['btns'] == ['계속 추가', '추가하고 닫기'], md and md['btns'])
    await pg.fill('#alwExKrw', '30000'); await pg.fill('#alwExRate', '9.0'); await pg.wait_for_timeout(300)
    auto_yen = await pg.evaluate("() => document.getElementById('alwExYen').value")
    ok('자동 계산 없음: 원화·환율을 적어도 최종 외화 칸은 비어 있음', auto_yen == '', auto_yen)
    if shots:
        await pg.screenshot(path=OUT + '/02-phone-allowance-add-exchange.png')
    await pg.fill('#alwExPlace', '신주쿠 환전소'); await pg.fill('#alwExYen', '3,200')
    await pg.click('#alwSave'); await pg.wait_for_timeout(600)
    a1 = await pg.evaluate("""() => { const t=FT.Store.currentTrip(); const a=t.allowance; const e=a.exchanges[a.exchanges.length-1]; return {n:a.exchanges.length, e:{place:e.place, krw:e.krw, rate:e.rate, rateUnit:e.rateUnit, foreign:e.foreign, cur:e.cur, hasId:!!e.id, hasTs:e.updatedAt>0}, hero:document.querySelector('.alw-hero').innerText.replace(/\\n+/g,' | '), tiles:[...document.querySelectorAll('.alw-tile')].map(x=>x.innerText.replace(/\\n+/g,' | ')), modal:document.querySelectorAll('.sheet.alw-modal').length}; }""")
    ok('환전 추가: 저장(항목 id·updatedAt) · 2건', a1['n'] == 2 and a1['e']['place'] == '신주쿠 환전소' and a1['e']['krw'] == 30000 and a1['e']['foreign'] == 3200 and a1['e']['hasId'] and a1['e']['hasTs'] and a1['modal'] == 0, a1['e'])
    ok('환전 추가 후 합계: 환전 ¥8,500 · 우리 돈 ₩80,000 · 남은 용돈 ¥5,850', '¥8,500' in a1['tiles'][0] and '₩80,000' in a1['tiles'][1] and '¥5,850' in a1['hero'], (a1['tiles'], a1['hero'][:80]))

    # 환전 기록 고치기 → 삭제
    await pg.click('.alw-exrow:has-text("신주쿠 환전소")'); await pg.wait_for_timeout(400)
    em = await pg.evaluate("""() => { const sh=document.querySelector('.sheet.alw-modal'); return sh ? {title: sh.querySelector('h2').textContent, btns:[...sh.querySelectorAll('.alw-mbtn')].map(e=>e.textContent), krw: sh.querySelector('#alwExKrw').value, rate: sh.querySelector('#alwExRate').value, yen: sh.querySelector('#alwExYen').value} : null; }""")
    ok('환전 기록 행 탭 → 고치기 모달 [삭제][저장]', em and em['title'] == '환전 기록 고치기' and em['btns'] == ['삭제', '저장'] and em['krw'] == '30,000' and em['yen'] == '3,200', em)
    await pg.click('#alwDel'); await pg.wait_for_timeout(400)
    await pg.click('.modal-backdrop [data-r="ok"]'); await pg.wait_for_timeout(600)
    a2 = await pg.evaluate("""() => { const t=FT.Store.currentTrip(); return {n:t.allowance.exchanges.length, tomb:Object.keys(t.deleted).length, tiles:[...document.querySelectorAll('.alw-tile')].map(x=>x.innerText.replace(/\\n+/g,' | '))}; }""")
    ok('환전 기록 삭제: 1건으로 복귀 · tombstone 기록', a2['n'] == 1 and a2['tomb'] >= 1 and '¥5,300' in a2['tiles'][0], a2)

    # ── 쓴 돈 추가 · 고치기 · 삭제
    await pg.click('[data-act="allow-spend-add"]'); await pg.wait_for_timeout(500)
    sm = await pg.evaluate("""() => { const sh=document.querySelector('.sheet.alw-modal'); if(!sh) return null; return {title: sh.querySelector('h2').textContent, date: sh.querySelector('#alwSpDate').value, ph: sh.querySelector('#alwSpPlace').placeholder, it: sh.querySelector('#alwSpItem').placeholder, unit: sh.querySelector('.alw-mfields .unit').textContent, suf: sh.querySelector('.alw-mfields .suf').textContent, btns:[...sh.querySelectorAll('.alw-mbtn')].map(e=>e.textContent)}; }""")
    ok('쓴 돈 추가 모달: 날짜·어디서·무엇을·얼마', sm and sm['title'] == '쓴 돈 추가' and sm['date'] == '2027-01-05' and sm['unit'] == '¥' and sm['suf'] == '엔' and sm['btns'] == ['계속 추가', '추가하고 닫기'], sm)
    await pg.fill('#alwSpPlace', '도쿄역 기념품점'); await pg.fill('#alwSpItem', '포켓몬 인형'); await pg.fill('#alwSpAmt', '500')
    await pg.click('#alwSave'); await pg.wait_for_timeout(600)
    s1 = await pg.evaluate("""() => { const t=FT.Store.currentTrip(); const a=t.allowance; const s=a.spends[a.spends.length-1]; return {n:a.spends.length, s:{place:s.place,item:s.item,amount:s.amount,hasId:!!s.id,hasTs:s.updatedAt>0}, total:document.querySelector('.alw-total').innerText.replace(/\\n+/g,' | '), hero:document.querySelector('.alw-hero').innerText.replace(/\\n+/g,' | '), row:[...document.querySelectorAll('.alw-srow')].some(b => b.textContent.includes('포켓몬 인형'))}; }""")
    ok('쓴 돈 추가: 6개 · 합계 ¥3,150 · 남은 ¥2,150', s1['n'] == 6 and s1['s']['amount'] == 500 and s1['s']['hasId'] and s1['s']['hasTs'] and '쓴 돈 모두 6개' in s1['total'] and '합계 ¥3,150' in s1['total'] and '¥2,150' in s1['hero'] and s1['row'], (s1['total'], s1['hero'][:70]))
    await pg.click('.alw-srow:has-text("포켓몬 인형")'); await pg.wait_for_timeout(400)
    se = await pg.evaluate("""() => { const sh=document.querySelector('.sheet.alw-modal'); return sh ? {title:sh.querySelector('h2').textContent, amt:sh.querySelector('#alwSpAmt').value, place:sh.querySelector('#alwSpPlace').value, item:sh.querySelector('#alwSpItem').value} : null; }""")
    ok('쓴 돈 행 탭 → 고치기 모달', se and se['title'] == '쓴 돈 고치기' and se['amt'] == '500' and se['place'] == '도쿄역 기념품점' and se['item'] == '포켓몬 인형', se)
    await pg.fill('#alwSpAmt', '600'); await pg.click('#alwSave'); await pg.wait_for_timeout(500)
    s2 = await pg.evaluate("() => document.querySelector('.alw-total').innerText.replace(/\\n+/g,' | ')")
    ok('쓴 돈 고치기: 합계 ¥3,250', '합계 ¥3,250' in s2, s2)
    await pg.click('.alw-srow:has-text("포켓몬 인형")'); await pg.wait_for_timeout(400)
    await pg.click('#alwDel'); await pg.wait_for_timeout(400)
    await pg.click('.modal-backdrop [data-r="ok"]'); await pg.wait_for_timeout(600)
    s3 = await pg.evaluate("""() => { const t=FT.Store.currentTrip(); return {n:t.allowance.spends.length, total:document.querySelector('.alw-total').innerText.replace(/\\n+/g,' | '), tomb:Object.keys(t.deleted).length}; }""")
    ok('쓴 돈 삭제: 5개 · 합계 ¥2,650 복귀 · tombstone', s3['n'] == 5 and '합계 ¥2,650' in s3['total'] and s3['tomb'] >= 1, s3)

    # ── 국내 여행: 원화 전용
    await pg.evaluate("""() => { FT.Store.setActive('real'); const st = FT.Store.state(); st.trips.length = 0; st.currentTripId = null;
      FT.Store.createTrip({title:'부산 가족여행', kind:'domestic', start:'2027-03-01', end:'2027-03-02'});
      FT.App.ui.tab='expense'; FT.App.ui.expCat='__allowance'; FT.App.render(); }""")
    await pg.wait_for_timeout(600)
    dom = await pg.evaluate("""() => { const w=document.querySelector('.alw-adult'); return {exist:!!w, txt:w?w.innerText:'', cur:FT.Allowance.curCode(FT.Store.currentTrip()), sel:!!document.querySelector('#alwCurSel'), tiles:[...document.querySelectorAll('.alw-tile')].map(x=>x.innerText.replace(/\\n+/g,' | ')), addBtn: !!document.querySelector('[data-act="allow-receive-add"]')}; }""")
    ok('국내 여행: 원화(₩) 전용 — 환율·외화·환전 칸 없음 · 통화 선택 없음', dom['exist'] and dom['cur'] == 'KRW' and not dom['sel'] and dom['addBtn'] and all(k not in dom['txt'] for k in ['환율', '외화', '환전', '¥']), dom['txt'][:120])
    ok('국내 여행: 받은 돈 기록 카드 · 타일 받은 돈/쓴 돈', '받은 돈 기록' in dom['txt'] and '받은 돈' in dom['tiles'][0] and '₩0' in dom['tiles'][0] and '쓴 돈' in dom['tiles'][1], dom['tiles'])
    await pg.click('[data-act="allow-receive-add"]'); await pg.wait_for_timeout(400)
    rm = await pg.evaluate("""() => { const sh=document.querySelector('.sheet.alw-modal'); if(!sh) return null; return {title:sh.querySelector('h2').textContent, hasRate:!!sh.querySelector('#alwExRate'), hasYen:!!sh.querySelector('#alwExYen'), hasAmt:!!sh.querySelector('#alwRcAmt'), labels:[...sh.querySelectorAll('.alw-mcard-lb')].map(e=>e.textContent), txt:sh.textContent}; }""")
    ok('국내 받은 돈 모달: 원화 한 칸만 (환율·외화 없음)', rm and rm['title'] == '받은 돈 추가' and rm['hasAmt'] and not rm['hasRate'] and not rm['hasYen'] and rm['labels'] == ['원화'] and '환율' not in rm['txt'], rm and rm['title'])
    await pg.fill('#alwRcPlace', '할머니'); await pg.fill('#alwRcAmt', '10,000'); await pg.click('#alwSave'); await pg.wait_for_timeout(500)
    await pg.click('[data-act="allow-spend-add"]'); await pg.wait_for_timeout(400)
    await pg.fill('#alwSpPlace', '문방구'); await pg.fill('#alwSpItem', '스티커'); await pg.fill('#alwSpAmt', '1,500'); await pg.click('#alwSave'); await pg.wait_for_timeout(600)
    d2 = await pg.evaluate("""() => { const t=FT.Store.currentTrip(); const w=document.querySelector('.alw-adult'); return {rec:t.allowance.receives.length, sp:t.allowance.spends.length, hero:document.querySelector('.alw-hero').innerText.replace(/\\n+/g,' | '), total:document.querySelector('.alw-total').innerText.replace(/\\n+/g,' | '), tiles:[...document.querySelectorAll('.alw-tile')].map(x=>x.innerText.replace(/\\n+/g,' | ')), hasYen:w.innerText.includes('¥'), hasRate:w.innerText.includes('환율'), row:[...document.querySelectorAll('.alw-exrow')].some(b => b.textContent.includes('할머니')), sw:document.documentElement.scrollWidth, iw:innerWidth}; }""")
    ok('국내 받은 돈 10,000원 → 남은 용돈 ₩10,000', d2['rec'] == 1 and '₩10,000' in d2['tiles'][0] and '₩10,000' in d2['hero'], (d2['tiles'], d2['hero'][:80]))
    ok('국내 쓴 돈 1,500원 → 남은 ₩8,500 · 합계 ₩1,500 · ¥ 없음', d2['sp'] == 1 and '₩8,500' in d2['hero'] and '합계 ₩1,500' in d2['total'] and not d2['hasYen'] and not d2['hasRate'] and d2['row'] and d2['sw'] <= d2['iw'] + 1, (d2['hero'][:70], d2['total']))
    await clear_toasts(pg)
    if shots:
        await pg.screenshot(path=OUT + '/03-phone-domestic-allowance.png')

    # ── OFF 로 돌리면 탭이 사라진다
    await pg.click('[data-act="open-settings"]'); await pg.wait_for_timeout(400)
    await pg.click('#setAllow'); await pg.wait_for_timeout(400)
    await pg.click('.sheet-close'); await pg.wait_for_timeout(500)
    off2 = await pg.evaluate("""() => ({on: FT.Store.getSettings().allowanceOn, chip: document.querySelectorAll('#expAllowChip').length, adult: !!document.querySelector('.alw-adult'), exp: !!document.querySelector('.summary')})""")
    ok('설정 OFF → 경비 맨 끝 아이 용돈 탭 사라지고 경비 화면 복귀', off2['on'] is False and off2['chip'] == 0 and not off2['adult'] and off2['exp'], off2)

    # ── 폰 지도: 손잡이 띠 삭제 + 위치 못 찾은 곳 순차 이동 (3곳)
    await pg.evaluate("""() => {
      FT.Store.setActive('real'); const st = FT.Store.state(); st.trips.length = 0; st.currentTripId = null;
      const t = FT.Store.createTrip({title:'지도 테스트', kind:'domestic', start:'2027-02-01', end:'2027-02-01'});
      FT.Store.addItinerary(t, [
        { date:'2027-02-01', time:'10:00', place:'알수없는곳가', memo:'', emoji:'' },
        { date:'2027-02-01', time:'12:00', place:'아는곳', memo:'', emoji:'', lat:37.5665, lng:126.978 },
        { date:'2027-02-01', time:'13:00', place:'알수없는곳나', memo:'', emoji:'' },
        { date:'2027-02-01', time:'14:00', place:'알수없는곳다', memo:'', emoji:'' }
      ]);
      FT.App.setMode('adult'); FT.App.ui.tab='route'; FT.App.ui.day='2027-02-01'; FT.App.render();
    }""")
    await pg.wait_for_timeout(500)
    await pg.click('[data-act="open-map"]'); await pg.wait_for_timeout(600)
    hint = None
    for _ in range(40):
        hint = await pg.evaluate("""() => { const h=document.getElementById('ftmGeoHint'); if(!h) return null; return {hidden:h.hidden, text:h.textContent.replace(/\\s+/g,' ').trim(), cls:h.className, dis:h.disabled, tag:h.tagName}; }""")
        if hint and '못한 곳 3곳' in hint['text']:
            break
        await pg.wait_for_timeout(300)
    ok('폰 지도: 위치를 찾지 못한 곳 3곳 알약(버튼)', hint and hint['tag'] == 'BUTTON' and not hint['hidden'] and not hint['dis'] and 'can-cycle' in hint['cls'] and '3곳' in hint['text'], hint)
    hd = await pg.evaluate("""() => ({handles: document.querySelectorAll('#ftmSheet .handle').length, nav: !!document.querySelector('#ftmSheet .ps-nav'), edit: !!document.querySelector('.ps-editico'), place: document.querySelector('.ps-place').textContent, badge: document.querySelector('.ps-numbadge').textContent, pos: document.querySelector('.ps-posnum').textContent})""")
    ok('폰 지도: 하단 카드 가운데 손잡이 띠 삭제', hd['handles'] == 0 and hd['nav'] and hd['edit'], hd)

    seq = []
    for k in range(4):
        await pg.click('#ftmGeoHint'); await pg.wait_for_timeout(350)
        s = await pg.evaluate("""() => { const h=document.getElementById('ftmGeoHint'); const hp=h.querySelector('.ps-hitpos'); return {hit: hp?hp.textContent:'', place:document.querySelector('.ps-place').textContent, badge:document.querySelector('.ps-numbadge').textContent, pos:document.querySelector('.ps-posnum').textContent, sel: document.querySelector('.ps-mk.sel') ? document.querySelector('.ps-mk.sel .ps-pin').textContent.trim() : null, jump: document.getElementById('ftmSheet').classList.contains('hitjump')}; }""")
        seq.append(s)
        if k == 0 and shots:
            await pg.screenshot(path=OUT + '/04-phone-travel-map-missing-cycle.png')
    ok('위치 못 찾은 곳 순차 이동: 1/3 → 2/3 → 3/3 → 1/3', [x['hit'] for x in seq] == ['1/3', '2/3', '3/3', '1/3'], [x['hit'] for x in seq])
    ok('순차 이동: 빠진 일정을 차례로 골라 하단 카드 점프(1·3·4번, 위치 있는 2번 건너뜀)', [x['place'] for x in seq] == ['알수없는곳가', '알수없는곳나', '알수없는곳다', '알수없는곳가'] and [x['badge'] for x in seq] == ['1', '3', '4', '1'] and [x['pos'] for x in seq] == ['1/4', '3/4', '4/4', '1/4'], [(x['place'], x['badge'], x['pos']) for x in seq])
    ok('순차 이동: 하단 카드 강조(hitjump) · ✎ 위치 수정 버튼 유지', all(x['jump'] for x in seq), [x['jump'] for x in seq])
    await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)

    # ── 동기화 합치기 (allowance 항목 id 별 · tombstone)
    await pg.evaluate("""() => {
      const S = FT.Store;
      const N = Date.now();
      const mkBase = () => ({ id:'t1', title:'T', kind:'abroad', start:'2027-01-01', end:'2027-01-02', days:['2027-01-01','2027-01-02'], updatedAt: N - 5000,
        allowance: { cur:'JPY', exchanges:[{id:'a1', date:'2027-01-01', place:'A', krw:100, rate:'1', rateUnit:'원/엔', foreign:100, cur:'JPY', updatedAt: N - 5000}], receives:[], spends:[] } });
      const A = mkBase();
      A.allowance.exchanges.push({id:'a2', date:'2027-01-01', place:'A2', krw:200, rate:'1', rateUnit:'원/엔', foreign:200, cur:'JPY', updatedAt: N - 4000});
      A.deleted = { 'a3': N - 3000 };
      const B = mkBase();
      B.allowance.spends.push({id:'s1', date:'2027-01-02', place:'P', item:'I', amount:50, emoji:'', cur:'JPY', updatedAt: N - 3500});
      B.allowance.exchanges.push({id:'a1', date:'2027-01-01', place:'A-fixed', krw:100, rate:'1', rateUnit:'원/엔', foreign:120, cur:'JPY', updatedAt: N - 2000});
      B.allowance.exchanges.push({id:'a3', date:'2027-01-02', place:'A3', krw:300, rate:'1', rateUnit:'원/엔', foreign:300, cur:'JPY', updatedAt: N - 4500});
      const M = S.mergeStates({v:1, currentTripId:'t1', updatedAt: N - 5000, trips:[A]}, {v:1, currentTripId:'t1', updatedAt: N - 5000, trips:[B]});
      const m = M.trips[0];
      window.__merge = { ex: m.allowance.exchanges.map(x => x.id + ':' + x.place).sort(), sp: m.allowance.spends.map(x => x.id), cur: m.allowance.cur, tomb: Object.keys(m.deleted || {}).length };
    }""")
    mg = await pg.evaluate("() => window.__merge")
    ok('동기화 합치기: allowance 항목 id 별 합치기(늦은 수정 우선 · tombstone 삭제 유지)', mg['ex'] == ['a1:A-fixed', 'a2:A2'] and mg['sp'] == ['s1'] and mg['cur'] == 'JPY' and mg['tomb'] >= 1, mg)

    # ── 정적 검사
    pj = await (await pg.request.get(BASE + 'js/photos.js')).text()
    ok('photos.js: AI 호출 0', len(re.findall(r'gemini|generativelanguage|googleapis\.com/v1beta|openai|anthropic', pj, re.I)) == 0)
    aj = await (await pg.request.get(BASE + 'js/allowance.js')).text()
    ok('allowance.js: AI 호출 0 (용돈 기록도 가족 사진·AI 와 무관)', len(re.findall(r'gemini|generativelanguage|googleapis\.com/v1beta|openai|anthropic', aj, re.I)) == 0 and len(aj) > 5000, len(aj))
    sw = await (await pg.request.get(BASE + 'sw.js')).text()
    ok('sw.js: CACHE family-travel-v1.2.1 · allowance.js 프리캐시', "const CACHE = 'family-travel-v1.2.1'" in sw and "./js/allowance.js" in sw)
    ok('sw.js: family-travel- 접두사만 삭제', "k.startsWith('family-travel-')" in sw and 'caches.keys()' in sw)
    idx = await (await pg.request.get(BASE + 'index.html')).text()
    ok('index.html: allowance.js 로드', '<script src="js/allowance.js"></script>' in idx)

    ok('폰: 콘솔/페이지/HTTP 오류 0', len(errs) == 0, errs[:6])
    await ctx.close()


# ============================================================ 아이패드 1180×820 (아이 모드)
async def run_ipad(b, shots):
    errs = []
    ctx = await b.new_context(viewport={'width': 1180, 'height': 820}, device_scale_factor=2)
    pg = await ctx.new_page()
    collect(errs, pg)
    await route_external(pg)
    resp = await pg.goto(BASE, wait_until='networkidle')
    ok('아이패드: HTTP 200', resp.status == 200, resp.status)
    await pg.evaluate('document.fonts.ready'); await pg.wait_for_timeout(400)
    await pg.evaluate("() => { FT.Store.setActive('demo'); FT.App.ui.day='2027-01-05'; FT.App.setMode('kid'); }")
    await pg.wait_for_timeout(900)

    # 용돈 OFF 기본: 상단 2탭 그대로
    t0 = await pg.evaluate("""() => ({alw: document.querySelectorAll('.pad-tab[data-tab="allowance"]').length, tabs: [...document.querySelectorAll('.pad-tabs .pad-tab')].map(e => e.textContent.trim()), cls: document.querySelector('.pad-tabs').className, on: FT.Store.getSettings().allowanceOn})""")
    ok('아이 모드: 용돈 OFF 기본 → [여행][추억 지도] 2탭 그대로', t0['alw'] == 0 and len(t0['tabs']) == 2 and 'alw-tabs' not in t0['cls'] and t0['on'] is False, t0)

    # ── 5. 메인 일정 제목 이모지 (배경 없이 시간과 장소명 사이)
    await pg.evaluate("""() => { const t = FT.Store.currentTrip(); const it = t.itinerary.find(x => x.id === 'it-demo-1'); FT.Store.updateItineraryItem(t, it.id, { emoji: '✈️' }); }""")
    await pg.wait_for_timeout(500)
    em = await pg.evaluate("""() => { const h=document.querySelector('.kv11-card .kc-head'); const e=h.querySelector('.kc-emoji'); const t=h.querySelector('.kc-time'); const h3=h.querySelector('h3'); if(!e) return {no:true}; const cs=getComputedStyle(e); const er=e.getBoundingClientRect(), tr=t.getBoundingClientRect(); const placeOk=h3.textContent.trim().startsWith('✈️'); return { txt:e.textContent, h3:h3.textContent, bg:cs.backgroundColor, border:cs.borderTopStyle, pad:cs.paddingLeft, ff:cs.fontFamily.split(',')[0].replace(/"/g,''), between: tr.right <= er.left + 1 && er.right <= h3.getBoundingClientRect().right + 1, placeOk, timeFirst: t.textContent }; }""")
    ok('아이 모드 일정 제목: 이모지가 시간과 장소명 사이에', em and not em.get('no') and em['txt'] == '✈️' and em['h3'].strip().startswith('✈️ ') and em['between'], em)
    ok('아이 모드 일정 이모지: 배경 알약 없음(투명·테두리 없음·패딩 0 · 컬러 이모지 글꼴)', em and em['bg'] == 'rgba(0, 0, 0, 0)' and em['border'] in ('none', '0px none rgb(58, 38, 32)') and em['pad'] in ('0px', '0px 0px') and 'Noto Color Emoji' in em['ff'], em and (em['bg'], em['border'], em['pad'], em['ff']))
    if shots:
        await clear_toasts(pg)
        await pg.screenshot(path=OUT + '/05-ipad-kid-schedule-emoji.png')

    # ── 1. 아이 모드 일정 지도 상단 1줄 통합
    await pg.click('.kv11-card .kv11-schedmap'); await pg.wait_for_timeout(1700)
    km = await pg.evaluate("""() => { const head=document.querySelector('.ps-head'); const row=document.querySelector('.ps-headrow.ps-head-kid-row'); const back=row.querySelector('.ps-back'), title=row.querySelector('.ps-title'), dates=row.querySelector('#ftmDatesBar'), cnt=row.querySelector('#ftmCount');
      const cy = (e) => { const r=e.getBoundingClientRect(); return +(r.top + r.height/2).toFixed(1); };
      const sc = dates.querySelector('.chips-scroll');
      return { kid: !!document.querySelector('.ps-app.is-kid'), headH: +head.getBoundingClientRect().height.toFixed(1), rowH: +row.getBoundingClientRect().height.toFixed(1), rowN: head.querySelectorAll('.ps-headrow').length,
        datesInRow: !!dates && !!row.contains(dates), cntInRow: !!cnt && !!row.contains(cnt), centers: [cy(back), cy(title), cy(dates), cy(cnt)], titleText: title.textContent.trim(), cntText: cnt.textContent.trim(),
        chips: dates.querySelectorAll('.dchip').length, datesScrollW: sc.scrollWidth, datesClientW: sc.clientWidth, headScrollW: head.scrollWidth, headClientW: head.clientWidth,
        mapTop: +document.querySelector('.ps-mapwrap').getBoundingClientRect().top.toFixed(1), mapH: +document.querySelector('.ps-mapwrap').getBoundingClientRect().height.toFixed(1), headBottom: +head.getBoundingClientRect().bottom.toFixed(1), vh: innerHeight, sw: document.documentElement.scrollWidth, iw: innerWidth }; }""")
    ok('아이 모드 지도: [‹] [🧭 일정] [날짜 칩] [• 1/5 8곳] 한 줄(headrow 1개)', km['kid'] and km['datesInRow'] and km['cntInRow'] and km['rowN'] == 1 and km['titleText'] == '🧭일정' and km['chips'] == 8, (km['titleText'], km['chips'], km['rowN']))
    spread = max(km['centers']) - min(km['centers'])
    ok('아이 모드 지도: 머리 요소 4종이 한 줄에 정렬(세로 중심 차 ≤ 3px)', spread <= 3, (km['centers'], spread))
    ok('아이 모드 지도: 머리 높이 76px 이하로 줄어 지도 영역 확대(≥ 740px)', km['headH'] <= 76 and km['mapH'] >= 740 and abs(km['mapTop'] - km['headBottom']) <= 1.5, (km['headH'], km['mapH']))
    ok('아이 모드 지도: 머리 가로 넘침 0 · 날짜 칩 8개가 한 줄에 들어옴', km['headScrollW'] <= km['headClientW'] + 1 and km['datesScrollW'] <= km['datesClientW'] + 1 and km['sw'] <= km['iw'] + 1, (km['headScrollW'], km['headClientW'], km['datesScrollW'], km['datesClientW']))
    await pg.click('#ftmDatesBar .dchip[data-ftm-day="2027-01-06"]'); await pg.wait_for_timeout(900)
    kd = await pg.evaluate("() => ({cnt: document.getElementById('ftmCount').textContent.replace(/\\s+/g,' ').trim(), on: document.querySelector('#ftmDatesBar .dchip.on b').textContent})")
    ok('아이 모드 지도: 날짜 칩 1/6 탭 → 1/6 4곳(일정 3 + 숙소)', '1/6' in kd['cnt'] and '4곳' in kd['cnt'] and kd['on'] == '1/6', kd)
    await pg.click('#ftmDatesBar .dchip[data-ftm-day="2027-01-05"]'); await pg.wait_for_timeout(900)
    await clear_toasts(pg)
    if shots:
        await pg.screenshot(path=OUT + '/06-ipad-kid-map-one-row.png')
    await pg.keyboard.press('Escape'); await pg.wait_for_timeout(400)

    # ── 6. 추억 지도: 제주시/서귀포시 분리 색칠 · 지역 관리 2단계
    await pg.click('.pad-tab[data-tab="map"]'); await pg.wait_for_timeout(500)
    await pg.click('[data-act="kid-mapview"][data-v="korea"]'); await pg.wait_for_timeout(1000)
    j0 = await pg.evaluate("""() => ({vis: [...document.querySelectorAll('.kunit.vis-region')].map(p => p.getAttribute('data-n')), visits: FT.Store.currentTrip().visits.regions.slice(), js: !!document.querySelector('.kunit[data-r="39010"][data-n="제주시"]'), jsg: !!document.querySelector('.kunit[data-r="39020"][data-n="서귀포시"]'), units: document.querySelectorAll('.kunit').length})""")
    ok('우리나라 지도: 제주시·서귀포시 별도 영역(168개 시·군)', j0['js'] and j0['jsg'] and j0['units'] == 168, (j0['js'], j0['jsg'], j0['units']))
    ok('우리나라 지도: 예전 도 단위(kr:39) 기록은 제주시·서귀포시 둘 다 색칠', '제주시' in j0['vis'] and '서귀포시' in j0['vis'], j0['vis'])
    await pg.evaluate("() => document.querySelector('.kunit[data-r=\"39010\"]').dispatchEvent(new MouseEvent('click', {bubbles:true}))"); await pg.wait_for_timeout(700)
    j1 = await pg.evaluate("() => ({vis: [...document.querySelectorAll('.kunit.vis-region')].map(p => p.getAttribute('data-n')), visits: FT.Store.currentTrip().visits.regions.slice()})")
    ok('제주시 누르기 → 제주시만 꺼지고 서귀포시는 남음 (분리 색칠)', '제주시' not in j1['vis'] and '서귀포시' in j1['vis'] and 'kr:39010' not in j1['visits'] and 'kr:39020' in j1['visits'] and 'kr:39' not in j1['visits'], j1)
    if shots:
        await clear_toasts(pg)
        await pg.screenshot(path=OUT + '/07-ipad-korea-jeju-split.png')
    await pg.evaluate("() => document.querySelector('.kunit[data-r=\"39010\"]').dispatchEvent(new MouseEvent('click', {bubbles:true}))"); await pg.wait_for_timeout(600)
    await pg.evaluate("() => document.querySelector('.kunit[data-r=\"39020\"]').dispatchEvent(new MouseEvent('click', {bubbles:true}))"); await pg.wait_for_timeout(600)
    j2 = await pg.evaluate("() => ({vis: [...document.querySelectorAll('.kunit.vis-region')].map(p => p.getAttribute('data-n'))})")
    ok('서귀포시 누르기 → 이번엔 서귀포시만 꺼짐 (제주시는 유지)', '제주시' in j2['vis'] and '서귀포시' not in j2['vis'], j2['vis'])
    await pg.evaluate("() => document.querySelector('.kunit[data-r=\"39020\"]').dispatchEvent(new MouseEvent('click', {bubbles:true}))"); await pg.wait_for_timeout(600)

    await pg.click('[data-act="manage-regions"]'); await pg.wait_for_timeout(500)
    await pg.evaluate("() => { const s=document.getElementById('rmCountry'); s.value='KOR'; s.dispatchEvent(new Event('change', {bubbles:true})); }"); await pg.wait_for_timeout(500)
    m1 = await pg.evaluate("""() => ({ cities: [...document.querySelectorAll('.kr-cities .kr-pill')].map(e => e.textContent.trim()), provs: [...document.querySelectorAll('.kr-provs .kr-pill')].map(e => e.textContent.replace(/\\d+$/, '').trim()),
      munis: document.querySelectorAll('.kr-munis .kr-pill').length, btns: document.querySelectorAll('.kr-pick .kr-pill').length, step2: !!document.querySelector('.kr-step2'), sug: document.querySelectorAll('.sug.sug-scroll').length,
      cityOn: [...document.querySelectorAll('.kr-cities .kr-pill.on')].map(e => e.textContent.trim()), flatCount: document.querySelectorAll('.sheet .sug button').length })""")
    ok('우리나라 1단계: 지도에 이름 나온 시 8개 (서울 먼저, 표준 순서)', m1['cities'] == ['서울', '부산', '대구', '인천', '광주', '대전', '울산', '세종'], m1['cities'])
    ok('우리나라 1단계: 도 알약 9개', m1['provs'] == ['경기', '강원', '충북', '충남', '전북', '전남', '경북', '경남', '제주'], m1['provs'])
    ok('우리나라 1단계: 168개 평면 목록 사라짐(버튼 17개 · 2단계 닫힘)', m1['btns'] == 17 and m1['munis'] == 0 and not m1['step2'] and m1['sug'] == 0 and m1['flatCount'] == 0, (m1['btns'], m1['munis'], m1['sug']))
    ok('1단계 시 알약: 이미 색칠한 서울·부산은 켜짐 표시', '서울' in m1['cityOn'] and '부산' in m1['cityOn'], m1['cityOn'])

    # 시를 누르면 바로 색칠 (서울 off → on)
    await pg.evaluate("() => { const b=[...document.querySelectorAll('.kr-cities .kr-pill')].find(x=>x.textContent.trim()==='서울'); b.click(); }"); await pg.wait_for_timeout(600)
    c1 = await pg.evaluate("() => ({on: [...document.querySelectorAll('.kr-cities .kr-pill')].find(x=>x.textContent.trim()==='서울').classList.contains('on'), visits: FT.Store.currentTrip().visits.regions.slice(), vis: [...document.querySelectorAll('.kunit.vis-region')].map(p => p.getAttribute('data-n'))})")
    ok('시 알약 탭 → 바로 색칠 꺼짐(서울)', not c1['on'] and 'kr:11' not in c1['visits'] and '서울' not in c1['vis'], (c1['on'], c1['visits']))
    await pg.evaluate("() => { const b=[...document.querySelectorAll('.kr-cities .kr-pill')].find(x=>x.textContent.trim()==='서울'); b.click(); }"); await pg.wait_for_timeout(600)
    c2 = await pg.evaluate("() => ({on: [...document.querySelectorAll('.kr-cities .kr-pill')].find(x=>x.textContent.trim()==='서울').classList.contains('on'), visits: FT.Store.currentTrip().visits.regions.slice()})")
    ok('시 알약 다시 탭 → 바로 색칠 켜짐(서울)', c2['on'] and 'kr:11' in c2['visits'], c2)

    # 도를 누르면 그 도의 시·군 펼침
    await pg.click('.kr-provs .kr-pill[data-kr-prov="31"]'); await pg.wait_for_timeout(500)
    p31 = await pg.evaluate("""() => ({step: document.querySelector('.kr-step2') ? document.querySelector('.kr-step2').getAttribute('data-kr-step2') : null, n: document.querySelectorAll('.kr-munis .kr-pill').length, names: [...document.querySelectorAll('.kr-munis .kr-pill')].slice(0, 4).map(e => e.textContent.trim()), suwon: !!document.querySelector('.kr-munis .kr-pill[data-kr-toggle="kr:31011"]'), hasSuwon: [...document.querySelectorAll('.kr-munis .kr-pill')].some(e => e.textContent.trim() === '수원시')})""")
    ok('도 경기 탭 → 그 도의 시·군 31개 펼침 (수원시 포함)', p31['step'] == '31' and p31['n'] == 31 and p31['suwon'] and p31['hasSuwon'], p31)
    await pg.click('.kr-munis .kr-pill[data-kr-toggle="kr:31011"]'); await pg.wait_for_timeout(600)
    s1 = await pg.evaluate("""() => ({on: document.querySelector('.kr-munis .kr-pill[data-kr-toggle=\"kr:31011\"]').classList.contains('on'), visits: FT.Store.currentTrip().visits.regions.slice(), vis: [...document.querySelectorAll('.kunit.vis-region')].map(p => p.getAttribute('data-n'))})""")
    ok('2단계 시·군(수원시) 탭 → 바로 색칠', s1['on'] and 'kr:31011' in s1['visits'] and '수원시' in s1['vis'], s1['visits'][-4:])

    # 제주 도 → 제주시 · 서귀포시
    await pg.click('.kr-provs .kr-pill[data-kr-prov="39"]'); await pg.wait_for_timeout(500)
    pj = await pg.evaluate("() => ({names: [...document.querySelectorAll('.kr-munis .kr-pill')].map(e => e.textContent.trim()), on: [...document.querySelectorAll('.kr-munis .kr-pill.on')].map(e => e.textContent.trim()), note: (document.querySelector('.kr-splitnote')||{}).textContent || ''})")
    ok('도 제주 탭 → 제주시 · 서귀포시 두 알약으로 분리', pj['names'] == ['제주시', '서귀포시'] and '제주시' in pj['on'] and '서귀포시' in pj['on'] and '제주시' in pj['note'], pj)
    await pg.click('.kr-munis .kr-pill[data-kr-toggle="kr:39010"]'); await pg.wait_for_timeout(600)
    jj = await pg.evaluate("() => ({on: [...document.querySelectorAll('.kr-munis .kr-pill.on')].map(e => e.textContent.trim()), vis: [...document.querySelectorAll('.kunit.vis-region')].map(p => p.getAttribute('data-n'))})")
    ok('2단계 제주시 알약 탭 → 제주시만 꺼지고 서귀포시 유지', jj['on'] == ['서귀포시'] and '제주시' not in jj['vis'] and '서귀포시' in jj['vis'], jj)
    await pg.click('.kr-munis .kr-pill[data-kr-toggle="kr:39010"]'); await pg.wait_for_timeout(600)
    if shots:
        await clear_toasts(pg)
        await pg.screenshot(path=OUT + '/08-ipad-korea-region-2step.png')
    await pg.click('.kr-backprov'); await pg.wait_for_timeout(400)
    back = await pg.evaluate("() => ({step2: !!document.querySelector('.kr-step2'), btns: document.querySelectorAll('.kr-pick .kr-pill').length})")
    ok('도 다시 고르기 → 2단계 닫히고 1단계 17개로', not back['step2'] and back['btns'] == 17, back)
    await pg.click('#rmDone'); await pg.wait_for_timeout(400)

    # ── 💰 용돈: 설정 ON → 세 번째 탭
    await pg.click('.pad-gear'); await pg.wait_for_timeout(500)
    sw0 = await pg.evaluate("() => { const b=document.getElementById('setAllow'); return b ? b.getAttribute('aria-checked') : null; }")
    ok('아이패드 설정: 아이 용돈 스위치 있고 꺼짐 상태', sw0 == 'false', sw0)
    await pg.click('#setAllow'); await pg.wait_for_timeout(500)
    await pg.click('.sheet-close'); await pg.wait_for_timeout(500)
    tabs = await pg.evaluate("""() => ({tabs: [...document.querySelectorAll('.pad-tabs .pad-tab')].map(e => e.textContent.trim()), cls: document.querySelector('.pad-tabs').className, alw: !!document.querySelector('.pad-tab[data-tab="allowance"]'), sw: document.documentElement.scrollWidth, iw: innerWidth})""")
    ok('설정 ON → 아이 모드 상단 3탭 [🧳 여행 ▾][🗺️ 추억 지도][💰 용돈]', len(tabs['tabs']) == 3 and tabs['tabs'][2] == '💰용돈' and tabs['alw'] and 'alw-tabs' in tabs['cls'] and tabs['sw'] <= tabs['iw'] + 1, tabs['tabs'])
    await pg.click('.pad-tab[data-tab="allowance"]'); await pg.wait_for_timeout(700)
    await clear_toasts(pg)
    if shots:
        await pg.screenshot(path=OUT + '/09-ipad-kid-allowance-main.png')
    ka = await pg.evaluate("""() => {
      const q = (s) => document.querySelector(s);
      const cs = getComputedStyle(q('.alw-bal'));
      const left = q('.alw-card.exch'), right = q('.alw-card.spend'), cols = q('.alw-cols'), hero = q('.alw-hero');
      const ell = (sel) => [...document.querySelectorAll(sel)].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.textContent.slice(0, 20));
      return { body: !!q('.alw-body'), tabs: [...document.querySelectorAll('.pad-tab.on')].map(e => e.textContent.trim()),
        heroH: +hero.getBoundingClientRect().height.toFixed(1), leftW: +left.getBoundingClientRect().width.toFixed(1), rightW: +right.getBoundingClientRect().width.toFixed(1),
        colsBottom: +cols.getBoundingClientRect().bottom.toFixed(1), vh: innerHeight, docSH: document.documentElement.scrollHeight, docSW: document.documentElement.scrollWidth, iw: innerWidth,
        leftSH: left.scrollHeight, leftCH: left.clientHeight, rightSH: right.scrollHeight, rightCH: right.clientHeight, listSH: q('.alw-list').scrollHeight, listCH: q('.alw-list').clientHeight,
        hero: hero.innerText.replace(/\\n+/g, ' | '), bal: q('.alw-bal').textContent, sub: q('.alw-bal-sub').textContent, pct: q('.alw-pct').textContent,
        lg: [...document.querySelectorAll('.alw-lg')].map(e => e.textContent.replace(/\\s+/g, ' ').trim()), adultnote: q('.alw-adultnote').textContent,
        tiles: [...document.querySelectorAll('.alw-tile')].map(e => e.innerText.replace(/\\n+/g, ' | ')),
        exch: left.innerText.replace(/\\n+/g, ' | '), spend: right.innerText.replace(/\\n+/g, ' | '), total: q('.alw-total').innerText.replace(/\\n+/g, ' | '),
        groups: [...document.querySelectorAll('.alw-sgroup')].map(g => g.querySelector('.alw-sdate').innerText.replace(/\\n+/g, ' ')),
        tip: document.querySelectorAll('.alw-tipbig').length, sum: document.querySelectorAll('.alw-exsum').length, note: document.querySelectorAll('.alw-exnote').length,
        ff: cs.fontFamily.split(',')[0].replace(/"/g, ''), fs: cs.fontSize, bg: getComputedStyle(document.body).backgroundColor,
        ell: ell('.alw-ex-place, .alw-stxt b, .alw-stxt small, .alw-h-t p, .alw-bal-sub, .alw-tile-sub, .alw-tile-val, .alw-total, .alw-adultnote, .alw-excell b, .alw-excell small, .alw-hand'),
        cur: q('#alwCurSel') ? q('#alwCurSel').value : null, curs: [...q('#alwCurSel').options].map(o => o.textContent) };
    }""")
    ok('아이 용돈 탭: 1180×820 한 화면(스크롤 0 · 넘침 0 · 히어로 152 · 좌 398 / 우 732)', ka['body'] and ka['heroH'] >= 149 and ka['heroH'] <= 155 and abs(ka['leftW'] - 398) <= 3 and abs(ka['rightW'] - 732) <= 4 and ka['docSH'] <= 821 and ka['docSW'] <= 1181 and ka['colsBottom'] <= 821, (ka['heroH'], ka['leftW'], ka['rightW'], ka['colsBottom'], ka['docSH']))
    ok('아이 용돈: 카드 안 세로 스크롤 없음 · 말줄임 0', ka['leftSH'] <= ka['leftCH'] + 1 and ka['rightSH'] <= ka['rightCH'] + 1 and ka['listSH'] <= ka['listCH'] + 1 and len(ka['ell']) == 0, (ka['leftSH'], ka['leftCH'], ka['rightSH'], ka['rightCH'], ka['listSH'], ka['listCH'], ka['ell']))
    ok('아이 용돈: 마포한아름 글꼴 · 🍑 피치 크림 배경', ka['ff'] == 'MapoPeacefull' and ka['bg'] == 'rgb(255, 249, 245)' and ka['fs'] == '47px', (ka['ff'], ka['fs'], ka['bg']))
    ok('아이 용돈 요약: 남은 용돈 ¥2,650 · 50% 썼어요 · 쓴 돈/남은 돈 ¥2,650', ka['bal'] == '¥2,650' and ka['pct'] == '50% 썼어요' and ka['lg'] == ['쓴 돈 ¥2,650', '남은 돈 ¥2,650'] and ka['sub'] == '기념품 5개를 사고도 ¥2,650이 남았어요!', (ka['bal'], ka['pct'], ka['lg'], ka['sub']))
    ok('아이 용돈 타일: 환전 ¥5,300 / 우리 돈 ₩50,000', len(ka['tiles']) == 2 and '환전' in ka['tiles'][0] and '¥5,300' in ka['tiles'][0] and '1건' in ka['tiles'][0] and '우리 돈' in ka['tiles'][1] and '₩50,000' in ka['tiles'][1] and '쓴 돈' not in ka['tiles'][1], ka['tiles'])
    ok('환전 기록: 원화 · 50,000원 · 적용 환율 9.25원/엔 · 최종 받은 외화 ¥5,300', '환전 기록' in ka['exch'] and '원화' in ka['exch'] and '원화 얼마' not in ka['exch'] and '50,000원' in ka['exch'] and '9.25원/엔' in ka['exch'] and '최종 받은 외화' in ka['exch'] and '¥5,300' in ka['exch'] and '✍️ 직접 입력' in ka['exch'], ka['exch'][:160])
    ok('환전 기록 패널: 수수료 안내·÷ 공식·바꾼 우리 돈 박스 모두 없음', ka['tip'] == 0 and ka['sum'] == 0 and ka['note'] == 0 and '수수료 때문에' not in ka['exch'] and '÷' not in ka['exch'] and '받은 외화 모두' not in ka['exch'], (ka['tip'], ka['sum'], ka['note']))
    ok('환전 기록 하단 안내: 어른 모드 경비 → 아이 용돈 · 시안 태그 없음', '어른 모드 경비 → 아이 용돈' in ka['adultnote'] and '시안' not in ka['adultnote'] and 'v1.2.1' not in ka['adultnote'] and '🔒' in ka['adultnote'], ka['adultnote'])
    ok('쓴 돈 기록: 날짜별 3묶음(1/5·1/6·1/7) · 5개 · 합계 ¥2,650', ka['groups'] == ['1/5 화요일', '1/6 수요일', '1/7 목요일'] and '쓴 돈 모두 5개' in ka['total'] and '합계 ¥2,650' in ka['total'] and all(x in ka['spend'] for x in ['피카츄 키링', '가챠폰 한 번', '딸기 모찌', '구미 젤리', '포켓몬 카드 스티커', '¥1,320', '¥400', '¥350', '¥200', '¥380']), (ka['groups'], ka['total']))
    ok('통화 선택: ¥ 엔 자동 · 바꿀 수 있음', ka['cur'] == 'JPY' and ka['curs'][0] == '¥ 엔' and len(ka['curs']) == 12, (ka['cur'], ka['curs'][:3]))

    # 환전 기록 추가 모달 (시안 02)
    await pg.click('[data-act="allow-exchange-add"]'); await pg.wait_for_timeout(700)
    km2 = await pg.evaluate("""() => { const sh=document.querySelector('.sheet.alw-modal'); const r=sh.getBoundingClientRect(); const q=(s)=>sh.querySelector(s);
      return { w:+r.width.toFixed(1), h:+r.height.toFixed(1), kicker: q('.sheet-kicker').textContent, title: sh.querySelector('h2').textContent, note: q('.alw-mnote').innerText.replace(/\\n+/g,' | '), labels: [...sh.querySelectorAll('.alw-mcard-lb')].map(e=>e.textContent),
        sub: [...sh.querySelectorAll('.alw-mcard-sub')].map(e=>e.textContent), units: [...sh.querySelectorAll('.alw-mfields .unit')].map(e=>e.textContent), sufs: [...sh.querySelectorAll('.alw-mfields .suf')].map(e=>e.textContent),
        hint: q('.alw-mhint').textContent, btns: [...sh.querySelectorAll('.alw-mbtn')].map(e=>e.textContent), date: q('#alwExDate').value, shW: sh.scrollWidth, shCW: sh.clientWidth, sw: document.documentElement.scrollWidth, iw: innerWidth }; }""")
    ok('환전 추가 모달(아이패드): 제목·kick에서 · 수수료 안내 박스', km2['title'] == '환전 기록 추가' and km2['kicker'] == '💰 용돈 · 환전 기록' and '수수료 때문에 자동으로 계산하지 않고 직접 적어요' in km2['note'] and abs(km2['w'] - 664) <= 8, (km2['title'], km2['w']))
    ok('환전 추가 모달: 세 칸 라벨 원화 · 환율 얼마 · 최종 외화 얼마 (원화 얼마 아님)', km2['labels'] == ['원화', '환율 얼마', '최종 외화 얼마'] and km2['units'] == ['₩', '¥'] and km2['sufs'] == ['원', '원/엔', '엔'] and km2['sub'][0] == '바꾼 우리 돈' and km2['sub'][2] == '실제로 손에 받은 엔화', (km2['labels'], km2['sub']))
    ok('환전 추가 모달: 세 칸 모두 직접 적기 안내 · 계속 추가/추가하고 닫기 · 넘침 0', '세 칸을 모두 직접 적어요' in km2['hint'] and '채우지 않아요' in km2['hint'] and km2['btns'] == ['계속 추가', '추가하고 닫기'] and km2['shW'] <= km2['shCW'] + 1 and km2['sw'] <= km2['iw'] + 1, (km2['hint'], km2['btns'], km2['shW'], km2['shCW']))
    await pg.fill('#alwExKrw', '50000'); await pg.fill('#alwExRate', '9.25'); await pg.wait_for_timeout(300)
    ay = await pg.evaluate("() => document.getElementById('alwExYen').value")
    ok('환전 추가 모달: 자동 계산 없음 (원화·환율 입력해도 외화 칸 빈칸)', ay == '', ay)
    if shots:
        await pg.screenshot(path=OUT + '/10-ipad-kid-allowance-add-exchange.png')
    await pg.keyboard.press('Escape'); await pg.wait_for_timeout(400)

    # 쓴 돈 고치기 (행 탭) → 금액 변경 → 복원
    await pg.click('.alw-srow:has-text("피카츄 키링")'); await pg.wait_for_timeout(500)
    ke = await pg.evaluate("""() => { const sh=document.querySelector('.sheet.alw-modal'); return sh ? {title: sh.querySelector('h2').textContent, amt: sh.querySelector('#alwSpAmt').value, place: sh.querySelector('#alwSpPlace').value, item: sh.querySelector('#alwSpItem').value, btns:[...sh.querySelectorAll('.alw-mbtn')].map(e=>e.textContent)} : null; }""")
    ok('쓴 돈 행 탭 → 고치기 모달(금액·어디서·무엇을 미리 채워짐 · [삭제][저장])', ke and ke['title'] == '쓴 돈 고치기' and ke['amt'] == '1,320' and ke['place'] == '포켓몬센터 도쿄역' and ke['item'] == '피카츄 키링' and ke['btns'] == ['삭제', '저장'], ke)
    await pg.fill('#alwSpAmt', '1400'); await pg.click('#alwSave'); await pg.wait_for_timeout(600)
    k2 = await pg.evaluate("() => ({total: document.querySelector('.alw-total').innerText.replace(/\\n+/g,' | '), hero: document.querySelector('.alw-hero').innerText.replace(/\\n+/g,' | ')})")
    ok('쓴 돈 금액 고치기 → 합계 ¥2,730 · 남은 ¥2,570', '합계 ¥2,730' in k2['total'] and '¥2,570' in k2['hero'], k2['total'])
    await pg.click('.alw-srow:has-text("피카츄 키링")'); await pg.wait_for_timeout(400)
    await pg.fill('#alwSpAmt', '1320'); await pg.click('#alwSave'); await pg.wait_for_timeout(500)

    # ── 국내 여행 아이 모드 용돈 (원화 전용) 스크린샷
    await pg.evaluate("""() => { FT.Store.setActive('real'); const st=FT.Store.state(); st.trips.length=0; st.currentTripId=null;
      const t = FT.Store.createTrip({title:'부산 가족여행', kind:'domestic', start:'2027-03-01', end:'2027-03-02'});
      FT.Store.addAllowReceive(t, {date:'2027-03-01', place:'할머니', amount:10000});
      FT.Store.addAllowSpend(t, {date:'2027-03-01', place:'해운대 문방구', item:'스티커', amount:1500});
      FT.Store.addAllowSpend(t, {date:'2027-03-01', place:'광안리 간식 가게', item:'붕어빵', amount:2000});
      FT.App.ui.kidTab='allowance'; FT.App.ui.day=null; FT.App.render(); }""")
    await pg.wait_for_timeout(700)
    kd2 = await pg.evaluate("""() => { const w=document.querySelector('.alw-body'); return {exist:!!w, txt:w?w.innerText:'', hero: document.querySelector('.alw-hero').innerText.replace(/\\n+/g,' | '), tiles:[...document.querySelectorAll('.alw-tile')].map(e=>e.innerText.replace(/\\n+/g,' | ')), total: document.querySelector('.alw-total').innerText.replace(/\\n+/g,' | ') }; }""")
    ok('아이 모드 국내 용돈: 원화(₩)만 — 환율·외화·환전·¥ 없음', kd2['exist'] and all(k not in kd2['txt'] for k in ['환율', '외화', '환전', '¥']) and not await pg.locator('#alwCurSel').count(), kd2['txt'][:100])
    ok('아이 모드 국내 용돈: 받은 돈 ₩10,000 − 쓴 돈 ₩3,500 = 남은 ₩6,500', '₩10,000' in kd2['tiles'][0] and '₩3,500' in kd2['tiles'][1] and '₩6,500' in kd2['hero'] and '합계 ₩3,500' in kd2['total'], (kd2['tiles'], kd2['total']))
    if shots:
        await clear_toasts(pg)
        await pg.screenshot(path=OUT + '/11-ipad-kid-allowance-domestic.png')
    # 설정 OFF → 아이 모드 용돈 탭 사라지고 일정으로
    await pg.click('.pad-gear'); await pg.wait_for_timeout(400)
    await pg.click('#setAllow'); await pg.wait_for_timeout(400)
    await pg.click('.sheet-close'); await pg.wait_for_timeout(600)
    kOff = await pg.evaluate("""() => ({alw: document.querySelectorAll('.pad-tab[data-tab=\"allowance\"]').length, tabs: [...document.querySelectorAll('.pad-tabs .pad-tab')].map(e => e.textContent.trim()), kidTab: FT.App.ui.kidTab, sched: !!document.querySelector('.kv11-card') || !!document.querySelector('.kid-empty')})""")
    ok('설정 OFF → 아이 모드 용돈 탭 사라지고 일정 화면으로 복귀', kOff['alw'] == 0 and len(kOff['tabs']) == 2 and kOff['kidTab'] == 'schedule' and kOff['sched'], kOff)

    ok('아이패드: 콘솔/페이지/HTTP 오류 0', len(errs) == 0, errs[:6])
    await ctx.close()


# ============================================================ 아이패드 1024×768
async def run_ipad_1024(b):
    errs = []
    ctx = await b.new_context(viewport={'width': 1024, 'height': 768})
    pg = await ctx.new_page()
    collect(errs, pg)
    await route_external(pg)
    await pg.goto(BASE, wait_until='networkidle'); await pg.evaluate('document.fonts.ready'); await pg.wait_for_timeout(300)
    await pg.evaluate("() => { FT.Store.setActive('demo'); FT.Store.setSettings({allowanceOn: true}); FT.App.ui.day='2027-01-05'; FT.App.ui.kidTab='allowance'; FT.App.setMode('kid'); }")
    await pg.wait_for_timeout(900)
    m = await pg.evaluate("""() => {
      const tabs=[...document.querySelectorAll('.pad-tabs .pad-tab')].map(e=>e.getBoundingClientRect()); const right=document.querySelector('.pad-right').getBoundingClientRect(); const head=document.querySelector('.pad-head'); const hr=head.getBoundingClientRect();
      const hero=document.querySelector('.alw-hero'), cols=document.querySelector('.alw-cols'), list=document.querySelector('.alw-list'), l=document.querySelector('.alw-card.exch'), r=document.querySelector('.alw-card.spend');
      return { n: tabs.length, tabsRight: +Math.max(...tabs.map(t=>t.right)).toFixed(1), rightLeft: +right.left.toFixed(1), tabsFit: tabs.every((t,i)=> i===0 || t.left >= tabs[i-1].right - 1), headSW: head.scrollWidth, headCW: head.clientWidth,
        sw: document.documentElement.scrollWidth, iw: innerWidth, heroSW: hero.scrollWidth, heroCW: hero.clientWidth, heroH: +hero.getBoundingClientRect().height.toFixed(1),
        colsSW: cols.scrollWidth, colsCW: cols.clientWidth, lSW: l.scrollWidth, lCW: l.clientWidth, rSW: r.scrollWidth, rCW: r.clientWidth, listSH: list.scrollHeight, listCH: list.clientHeight,
        docSH: document.documentElement.scrollHeight, vh: innerHeight, colsBottom: +cols.getBoundingClientRect().bottom.toFixed(1),
        wide: [...document.querySelectorAll('.alw-body *')].filter(e => { const r=e.getBoundingClientRect(); return r.right > innerWidth + 1 || r.width > 1200; }).length };
    }""")
    ok('1024: 상단 3탭 한 줄에 들어오고 오른쪽 묶음과 겹치지 않음', m['n'] == 3 and m['tabsRight'] <= m['rightLeft'] + 1 and m['headSW'] <= m['headCW'] + 1, (m['n'], m['tabsRight'], m['rightLeft']))
    ok('1024: 용돈 탭 가로 넘침 0 · 한 화면(세로 스크롤 0, 카드 안 목록만 스크롤)', m['sw'] <= m['iw'] + 1 and m['heroSW'] <= m['heroCW'] + 1 and m['colsSW'] <= m['colsCW'] + 1 and m['lSW'] <= m['lCW'] + 1 and m['rSW'] <= m['rCW'] + 1 and m['docSH'] <= m['vh'] + 1 and m['colsBottom'] <= m['vh'] + 1 and m['listSH'] <= m['listCH'] + 24 and m['wide'] == 0, m)
    ok('1024: 콘솔/페이지/HTTP 오류 0', len(errs) == 0, errs[:4])
    await ctx.close()


# ============================================================ 서비스 워커 (접두사 캐시 · 오프라인)
async def run_sw(b):
    ctx = await b.new_context(viewport={'width': 390, 'height': 844})
    pg = await ctx.new_page()
    await pg.goto(BASE, wait_until='networkidle')
    await pg.evaluate("() => caches.open('boardgame-play-keep-test').then(c => c.put('/__keep__', new Response('x')))")
    registered = await pg.evaluate("""async () => {
      try { let reg = await navigator.serviceWorker.getRegistration(); if (!reg) reg = await navigator.serviceWorker.register('sw.js'); await navigator.serviceWorker.ready; return true; } catch (e) { return String(e); }
    }""")
    ok('SW: 등록 가능', registered is True, registered)
    if registered is True:
        await pg.reload(wait_until='networkidle'); await pg.wait_for_timeout(1800)
        if await pg.evaluate("async () => !!(await caches.open('family-travel-v1.2.1').then(c => c.keys())).length"):
            await pg.reload(wait_until='networkidle'); await pg.wait_for_timeout(1800)
        info = await pg.evaluate("""async () => { const keys = await caches.keys(); const c = await caches.open('family-travel-v1.2.1'); const reqs = (await c.keys()).map(r => r.url);
          return { keys, n: reqs.length, hasAlw: reqs.some(u => u.endsWith('/js/allowance.js')), hasStyle: reqs.some(u => u.endsWith('/css/style.css')), hasIcon: reqs.some(u => u.endsWith('/icons/icon-192.png')), hasFont: reqs.some(u => u.endsWith('/assets/fonts/MapoPeacefullA.woff')), keep: keys.includes('boardgame-play-keep-test'), others: keys.filter(k => k.startsWith('family-travel-')) }; }""")
        ok('SW: 캐시 family-travel-v1.2.1 · 다른 앱 캐시 보존', 'family-travel-v1.2.1' in info['keys'] and info['keep'] and info['others'] == ['family-travel-v1.2.1'] and info['hasAlw'], info['keys'])
        await pg.evaluate("() => caches.delete('boardgame-play-keep-test')")
        await ctx.set_offline(True)
        try:
            await pg.reload(wait_until='domcontentloaded'); await pg.wait_for_timeout(1300)
            off = await pg.evaluate("() => ({ font: document.fonts.check('16px MapoPeacefull'), shell: !!document.getElementById('shell') && document.getElementById('shell').children.length > 0, hasAllowance: typeof FT.Allowance === 'object' })")
        except Exception as e:
            off = {'err': str(e)}
        ok('오프라인: 캐시로 앱 열림 · 글꼴 · allowance.js 로드', off.get('font') is True and off.get('shell') is True and off.get('hasAllowance') is True, off)
        await ctx.set_offline(False)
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
    print('BASE', BASE, '\nOUT', OUT)
    async with async_playwright() as p:
        env = dict(os.environ)
        libp = '/workspace/.local/browserlibs'
        if os.path.isdir(libp):
            env['LD_LIBRARY_PATH'] = libp + ((':' + env['LD_LIBRARY_PATH']) if env.get('LD_LIBRARY_PATH') else '')
        b = await p.chromium.launch(args=['--force-color-profile=srgb'], env=env)
        shots = ('live' in OUT) or ('/live/' in OUT)
        await run_phone(b, shots)
        await run_ipad(b, shots)
        await run_ipad_1024(b)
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
