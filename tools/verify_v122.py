# -*- coding: utf-8 -*-
"""우리 가족 여행 기록 v1.2.2 검증 — 로컬/라이브 공용 Playwright 테스트

사용:  python3 tools/verify_v122.py [BASE_URL|local] [OUT_DIR]
   BASE_URL 기본값 https://psy6742.github.io/family-travel/   ('local' 이면 로컬 서버 자동 기동)
   OUT_DIR  기본값 /workspace/downloads/family-travel-v122/live

검사 항목 (v1.2.2 — 어른 폰 경비 → 아이 용돈 컴팩트):
  · 경비 탭 분류 줄: 용돈 ON 일 때 고정은 왼쪽 [날짜 ▾]·[전체] 까지만
      - 내 분류 칩 끝에 [💰 아이 용돈], 그 뒤 [＋] 가 같은 .chips-scroll 안에 들어가 함께 가로 스크롤
      - 390px 폰에서 스크롤 폭 83→224px · 내 분류 칩 3개 이상이 온전히 보이고 [아이 용돈] 은 끝으로 밀어야 나옴
      - 스크롤해도 [전체]·[날짜] 위치 고정, 끝에서 [아이 용돈]·[＋] 온전히 보임
      - 용돈 OFF 면 v1.2.1 그대로 ([＋] 오른쪽 고정)
  · 어른 모드 경비 → 아이 용돈 컴팩트:
      - 큰 저금통 히어로·타일·환전 기록 카드 없음 (.alw-hero/.alw-card/.alw-piggy 0)
      - 위 고정 슬림 버튼 [＋ 쓴 돈 추가] [＋ 환전 추가](국내 [＋ 받은 돈 추가])
      - 한 줄 요약 띠 (남은 용돈 ¥2,650 · 환전 ¥5,300 · 쓴 돈 ¥2,650 · 우리 돈 ₩50,000 · 통화 선택)
      - 쓴 돈 내역 5건: 보통 경비 .erow 와 같은 높이(측정)·같은 글자 크기·같은 이모지 칸·같은 elist 라운드
      - 접힌 💱 환전 기록 토글 → 펼치면 같은 크기 행 → 누르면 고치기 모달 → 저장/삭제
      - 쓴 돈 추가/고치기/삭제 · 환전 추가/고치기/삭제 · 통화 변경 · 국내(원화 전용) · 빈 상태
  · 아이 모드 💰 용돈 탭은 v1.2.1 그대로: .alw-body outerHTML md5 == c634f77c5acec74b1e7180332ab8a27c
    + 1180·1024 레이아웃(히어로 152 · 좌 398 / 우 732 · 스크롤 0 · 말줄임 0 · 마포한아름 47px)
  · 항목(id)별 동기화 합치기(allowance) · photos.js/allowance.js AI 호출 0 · sw.js family-travel-v1.2.2 접두사 정리
  · 콘솔/페이지/HTTP 오류 0 · 가로 넘침 0
"""
import asyncio, base64, hashlib, json, os, re, sys, threading
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from playwright.async_api import async_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'https://psy6742.github.io/family-travel/'
if BASE not in ('local', 'LOCAL', 'LOCAL/'):
    if not BASE.endswith('/'):
        BASE += '/'
OUT = sys.argv[2] if len(sys.argv) > 2 else '/workspace/downloads/family-travel-v122/live'
os.makedirs(OUT, exist_ok=True)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PNG_BYTES = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAFElEQVR4nGP8z8Dwn4EIwESMolGFlCkEAI2sAgH6f6Z8AAAAAElFTkSuQmCC')
KID_BODY_MD5_V121 = 'c634f77c5acec74b1e7180332ab8a27c'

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
    """Nominatim 은 빈 결과 [] 로 응답. 로컬일 때만 OSM 타일도 1px PNG 로."""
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

    await pg.evaluate("FT.Store.setActive('demo')"); await pg.wait_for_timeout(700)
    info = await pg.evaluate("""() => ({
      mapo: document.fonts.check("16px 'MapoPeacefull'"),
      bg: getComputedStyle(document.body).backgroundColor,
      logo: (() => { const i = document.querySelector('.ph-head .logo-img'); return i ? i.getAttribute('src') : null; })(),
      fav: [...document.querySelectorAll('link[rel*="icon"]')].map(l => l.getAttribute('href')),
      on: FT.Store.getSettings().allowanceOn
    })""")
    ok('마포한아름 글꼴 · 🍑 피치 크림 배경 · 좌상단 앱 아이콘 · ?v=121 파비콘 3종 유지',
       info['mapo'] and info['bg'] == 'rgb(255, 249, 245)' and info['logo'] == 'icons/icon-192.png'
       and len(info['fav']) == 3 and all(str(h).endswith('?v=121') for h in info['fav']),
       (info['mapo'], info['bg'], info['logo'], info['fav']))
    ok('설정 기본값: 아이 용돈 OFF', info['on'] is False, info['on'])

    # ── 용돈 OFF 기본: 경비 탭 줄은 v1.2.1 그대로 (＋ 오른쪽 고정)
    await pg.click('[data-act="tab"][data-tab="expense"]'); await pg.wait_for_timeout(500)
    off = await pg.evaluate("""() => {
      const cats = document.querySelector('.cats'); const sc = cats.querySelector('.chips-scroll');
      return { chip: document.querySelectorAll('#expAllowChip').length, addOut: cats.querySelectorAll(':scope > .cat.add').length,
        addIn: sc.querySelectorAll('.cat.add').length, kids: [...sc.children].map(e => e.textContent.trim()), txt: cats.textContent };
    }""")
    ok('용돈 OFF: 아이 용돈 칩 없음 · [＋] 는 스크롤 밖(오른쪽 고정) v1.2.1 그대로',
       off['chip'] == 0 and '아이 용돈' not in off['txt'] and off['addOut'] == 1 and off['addIn'] == 0 and off['kids'] == ['식비', '교통', '숙소', '입장료'], off)

    # 정규 경비 목록 한 줄의 기준 크기 (아이 용돈 목록과 '같은 크기' 비교용)
    base = await pg.evaluate("""() => {
      const row = document.querySelector('.elist .erow'); const cs = getComputedStyle;
      const ico = row.querySelector('.eico').getBoundingClientRect();
      const hs = [...document.querySelectorAll('.elist .erow')].map(e => +e.getBoundingClientRect().height.toFixed(1));
      return { n: hs.length, minH: Math.min(...hs), h: +row.getBoundingClientRect().height.toFixed(1),
        bSize: cs(row.querySelector('.etxt b')).fontSize, sSize: cs(row.querySelector('.etxt small')).fontSize,
        aSize: cs(row.querySelector('.eamt')).fontSize, icoW: +ico.width.toFixed(1), icoH: +ico.height.toFixed(1),
        pad: cs(row).padding, gap: cs(row).gap, rad: cs(document.querySelector('.elist')).borderRadius,
        ff: cs(row.querySelector('.eamt')).fontFamily.split(',')[0].replace(/"/g, '') };
    }""")
    ok('정규 경비 목록 기준 행 존재 (비교용)', base['n'] >= 3 and base['minH'] > 40 and base['bSize'] == '13px' and base['aSize'] == '15px' and base['icoW'] == 30, base)

    # ── 설정에서 아이 용돈 ON
    await pg.click('[data-act="open-settings"]'); await pg.wait_for_timeout(400)
    await pg.click('#setAllow'); await pg.wait_for_timeout(500)
    await pg.click('.sheet-close'); await pg.wait_for_timeout(500)

    # ── 1. 경비 탭 줄: 고정은 [날짜 ▾] [전체] 까지 · 내 분류 칩 끝에 [💰 아이 용돈] + [＋] (같이 스크롤)
    tb = await pg.evaluate("""() => {
      const cats = document.querySelector('.cats'); const sc = cats.querySelector('.chips-scroll');
      const all = document.getElementById('expAllChip'); const date = document.getElementById('expDateBtn');
      const allow = document.getElementById('expAllowChip'); const add = cats.querySelector('.cat.add');
      const rr = (e) => { const r = e.getBoundingClientRect(); return { l: +r.left.toFixed(1), r: +r.right.toFixed(1), w: +r.width.toFixed(1) }; };
      sc.scrollLeft = 0;
      const rect = sc.getBoundingClientRect();
      const kids = [...sc.children].map(e => { const r = e.getBoundingClientRect(); return { t: e.textContent.trim(), id: e.id, l: +r.left.toFixed(1), r: +r.right.toFixed(1) }; });
      const allInScroll = sc.contains(all) || sc.contains(date);
      return { allInScroll, allowIn: sc.contains(allow), addIn: sc.contains(add), addOutside: cats.querySelectorAll(':scope > .cat.add').length,
        scKids: [...sc.children].map(e => e.id || e.textContent.trim()),
        cw: sc.clientWidth, sw: sc.scrollWidth, scL: +rect.left.toFixed(1), scR: +rect.right.toFixed(1),
        all: rr(all), date: rr(date), a0: rr(allow),
        vis: kids.filter(k => k.l >= rect.left - 1 && k.r <= rect.right + 1).map(k => k.t),
        kids };
    }""")
    ok('[날짜 ▾]·[전체] 는 스크롤 밖 왼쪽 고정 · [아이 용돈]·[＋] 는 .chips-scroll 안 (오른쪽 고정 아님)',
       (not tb['allInScroll']) and tb['allowIn'] and tb['addIn'] and tb['addOutside'] == 0,
       (tb['allInScroll'], tb['allowIn'], tb['addIn'], tb['addOutside']))
    ok('스크롤 안 순서: 내 분류 4개 → 💰 아이 용돈 → ＋ (맨 끝)', tb['scKids'] == ['식비', '교통', '숙소', '입장료', 'expAllowChip', '＋'], tb['scKids'])
    ok('스크롤 폭이 넓어짐 (83 → 224px) · 내 분류 칩 3개 이상 온전히 보임', tb['cw'] >= 210 and tb['sw'] > tb['cw'] + 50 and len(tb['vis']) >= 3 and tb['vis'][:3] == ['식비', '교통', '숙소'], (tb['cw'], tb['sw'], tb['vis']))
    ok('처음엔 [💰 아이 용돈] 이 화면 밖(끝으로 밀어야 나옴)', tb['a0']['l'] >= tb['scR'] - 1, (tb['a0'], tb['scR']))
    if shots:
        await clear_toasts(pg)
        await pg.screenshot(path=OUT + '/01-phone-expense-tabbar-start.png')

    te = await pg.evaluate("""() => {
      const sc = document.querySelector('.chips-scroll'); sc.scrollLeft = sc.scrollWidth;
      const rr = (e) => { const r = e.getBoundingClientRect(); return { l: +r.left.toFixed(1), r: +r.right.toFixed(1) }; };
      const s = rr(sc), a = rr(document.getElementById('expAllowChip')), add = rr(document.querySelector('.cats .cat.add'));
      const all = rr(document.getElementById('expAllChip')), date = rr(document.getElementById('expDateBtn'));
      return { sl: sc.scrollLeft, maxSl: sc.scrollWidth - sc.clientWidth, s, a, add, all, date,
        aIn: a.l >= s.l - 1 && a.r <= s.r + 1, addIn: add.l >= s.l - 1 && add.r <= s.r + 1 };
    }""")
    ok('끝까지 밀면 [💰 아이 용돈]·[＋] 이 온전히 보임 (함께 스크롤)', te['sl'] >= te['maxSl'] - 1 and te['sl'] > 50 and te['aIn'] and te['addIn'], (te['sl'], te['maxSl'], te['aIn'], te['addIn']))
    ok('스크롤해도 [전체]·[날짜 ▾] 위치 그대로 (고정)',
       abs(te['all']['l'] - tb['all']['l']) <= 0.5 and abs(te['date']['l'] - tb['date']['l']) <= 0.5,
       (tb['all'], te['all'], tb['date'], te['date']))
    if shots:
        await clear_toasts(pg)
        await pg.screenshot(path=OUT + '/02-phone-expense-tabbar-end.png')

    # ── 2. [💰 아이 용돈] 탭 → 컴팩트 화면
    await pg.click('#expAllowChip'); await pg.wait_for_timeout(600)
    ad = await pg.evaluate("""() => {
      const q = (s) => document.querySelector(s); const none = (s) => document.querySelectorAll(s).length;
      const comp = q('.alw-compact'); const cs = getComputedStyle;
      const rows = [...document.querySelectorAll('#alwSpendList .erow')].map(e => ({
        item: e.querySelector('.etxt b').textContent, small: e.querySelector('.etxt small').textContent,
        ico: e.querySelector('.eico').textContent, amt: e.querySelector('.eamt').textContent,
        act: e.getAttribute('data-act'), aria: e.getAttribute('aria-label'),
        h: +e.getBoundingClientRect().height.toFixed(1),
        bSize: cs(e.querySelector('.etxt b')).fontSize, sSize: cs(e.querySelector('.etxt small')).fontSize,
        aSize: cs(e.querySelector('.eamt')).fontSize,
        icoW: +e.querySelector('.eico').getBoundingClientRect().width.toFixed(1), icoH: +e.querySelector('.eico').getBoundingClientRect().height.toFixed(1),
        pad: cs(e).padding, gap: cs(e).gap, ff: cs(e.querySelector('.eamt')).fontFamily.split(',')[0].replace(/"/g, '')
      }));
      const mini = q('.alw-mini');
      const sc = q('.chips-scroll'), chip = q('#expAllowChip');
      const sr = sc ? sc.getBoundingClientRect() : null, cr = chip ? chip.getBoundingClientRect() : null;
      return {
        compact: !!comp, cls: comp ? comp.className : '', hero: none('.alw-hero'), card: none('.alw-card'), piggy: none('.alw-piggy'),
        tile: none('.alw-tile'), srow: none('.alw-srow'), total: none('.alw-total'), big: none('.alw-bal'), exrow: none('.alw-exrow'),
        quick: !!q('.alw-compact .quickbar'), qb: [...document.querySelectorAll('.alw-compact .quickbar .qbtn')].map(e => e.textContent.trim()),
        qbPos: q('.alw-compact .quickbar') ? cs(q('.alw-compact .quickbar')).position : null,
        mini: !!mini, miniCls: mini ? mini.className : '', miniTxt: mini ? mini.innerText : '',
        bal: q('.alw-mini-bal') ? q('.alw-mini-bal').textContent : '',
        sub: [...document.querySelectorAll('.alw-mini-sub span')].map(e => e.textContent.replace(/\s+/g, ' ').trim()),
        cur: q('#alwCurSel') ? { v: q('#alwCurSel').value, n: q('#alwCurSel').options.length, first: q('#alwCurSel').options[0].textContent } : null,
        secH: q('.sec-head h2') ? q('.sec-head h2').textContent : '', secS: q('.sec-head span') ? q('.sec-head span').textContent.replace(/\s+/g, ' ').trim() : '',
        listN: rows.length, rows, listRad: q('#alwSpendList') ? cs(q('#alwSpendList')).borderRadius : null,
        listCls: q('#alwSpendList') ? q('#alwSpendList').className : null, listTag: q('#alwSpendList') ? q('#alwSpendList').tagName : null,
        listLi: q('#alwSpendList') ? [...q('#alwSpendList').children].map(e => e.tagName) : null,
        tgTxt: q('#alwXToggle') ? q('#alwXToggle').innerText.replace(/\s+/g, ' ').trim() : '',
        tgAria: q('#alwXToggle') ? q('#alwXToggle').getAttribute('aria-expanded') : null,
        xHidden: q('#alwXList') ? q('#alwXList').hidden : null,
        chipOn: chip ? chip.className : null, chipInView: sr && cr ? (cr.left >= sr.left - 1 && cr.right <= sr.right + 1) : null,
        chipsSl: sc ? sc.scrollLeft : null,
        ff: comp ? cs(q('.alw-mini-bal')).fontFamily.split(',')[0].replace(/"/g, '') : null,
        sw: document.documentElement.scrollWidth, iw: innerWidth
      };
    }""")
    ok('경비 → 아이 용돈: 컴팩트 화면 (.alw-compact) · 큰 저금통 히어로/타일/환전 카드/큰 행 모두 없음',
       ad['compact'] and ad['hero'] == 0 and ad['card'] == 0 and ad['piggy'] == 0 and ad['tile'] == 0 and ad['srow'] == 0 and ad['total'] == 0 and ad['big'] == 0 and ad['exrow'] == 0,
       (ad['compact'], ad['hero'], ad['card'], ad['tile'], ad['srow']))
    ok('위 고정 슬림 버튼: [＋ 쓴 돈 추가] [＋ 환전 추가] (sticky)',
       ad['quick'] and ad['qb'] == ['＋ 쓴 돈 추가', '＋ 환전 추가'] and ad['qbPos'] == 'sticky', (ad['qb'], ad['qbPos']))
    ok('한 줄 요약 띠: 🐷 남은 용돈 ¥2,650 · 환전 ¥5,300 · 쓴 돈 ¥2,650 · 우리 돈 ₩50,000',
       ad['mini'] and 'alw-mini' in ad['miniCls'] and 'summary' in ad['miniCls'] and '남은 용돈' in ad['miniTxt'] and ad['bal'] == '¥2,650'
       and ad['sub'] == ['환전 ¥5,300', '쓴 돈 ¥2,650', '우리 돈 ₩50,000'],
       (ad['bal'], ad['sub']))
    ok('통화 선택 ¥ 엔 (12종) — 요약 띠 안에 그대로',
       ad['cur'] and ad['cur']['v'] == 'JPY' and ad['cur']['n'] == 12 and ad['cur']['first'] == '¥ 엔', ad['cur'])
    ok('섹션 머리: 쓴 돈 내역 · 5건 · ¥2,650', ad['secH'] == '쓴 돈 내역' and ad['secS'] == '5건 · ¥2,650', (ad['secH'], ad['secS']))
    exp_rows = [
        ('피카츄 키링', '1/5 (화) · 포켓몬센터 도쿄역', '⚡', '¥1,320'),
        ('가챠폰 한 번', '1/5 (화) · 도쿄역 캐릭터 스트리트', '🎁', '¥400'),
        ('딸기 모찌', '1/6 (수) · 디즈니랜드 간식 가게', '🍓', '¥350'),
        ('구미 젤리', '1/7 (목) · 오다이바 편의점', '🍬', '¥200'),
        ('포켓몬 카드 스티커', '1/7 (목) · 다이버시티 도쿄 플라자', '🃏', '¥380'),
    ]
    got_rows = [(r['item'], r['small'], r['ico'], r['amt']) for r in ad['rows']]
    ok('쓴 돈 내역 5줄: 날짜 · 이모지 · 무엇을 · 어디서 · 금액 (순서·탭하면 고치기)',
       ad['listN'] == 5 and got_rows == exp_rows and all(r['act'] == 'allow-spend-edit' for r in ad['rows']) and ad['listTag'] == 'UL' and ad['listLi'] == ['LI'] * 5 and 'elist' in (ad['listCls'] or ''),
       got_rows)
    # 높이는 보통 경비 행(현금/카드 배지 포함 48.9px) 대비 1.5px 작음(47.4px) — 글자·이모지 칸·여백은 완전히 동일
    same = all(abs(r['h'] - base['minH']) <= 2.0 and r['bSize'] == base['bSize'] and r['sSize'] == base['sSize'] and r['aSize'] == base['aSize']
               and r['icoW'] == base['icoW'] and r['icoH'] == base['icoH'] and r['pad'] == base['pad'] and r['gap'] == base['gap'] and r['ff'] == base['ff']
               for r in ad['rows'])
    ok('보통 경비 항목과 같은 크기 (행 높이 ±2px · 글자 크기 · 이모지 칸 · 여백 · 마포한아름 · elist 라운드)',
       same and ad['listRad'] == base['rad'],
       ([r['h'] for r in ad['rows']], base['minH'], ad['listRad'], base['rad'], ad['rows'][0] if ad['rows'] else None))
    ok('접힌 💱 환전 기록 토글 (1건 · 환전 합계 ¥5,300 (₩50,000)) · 목록은 숨김',
       ad['tgAria'] == 'false' and ad['xHidden'] is True and '환전 기록' in ad['tgTxt'] and '1건 · 환전 합계 ¥5,300 (₩50,000)' in ad['tgTxt'], ad['tgTxt'])
    ok('[아이 용돈] 탭 선택 유지 · 칩 줄은 보던 위치 그대로', 'on' in ad['chipOn'] and ad['chipInView'] and ad['chipsSl'] > 0, (ad['chipOn'], ad['chipInView'], ad['chipsSl']))
    ok('요약 띠 마포한아름 · 폰 가로 넘침 0', ad['ff'] == 'MapoPeacefull' and ad['sw'] <= ad['iw'] + 1, (ad['ff'], ad['sw'], ad['iw']))
    if shots:
        await clear_toasts(pg)
        await pg.screenshot(path=OUT + '/03-phone-adult-allowance-compact.png')

    # ── 펼친 환전 기록 (같은 크기 행) → 고치기
    await pg.click('#alwXToggle'); await pg.wait_for_timeout(500)
    xo = await pg.evaluate("""() => {
      const l = document.getElementById('alwXList'); const cs = getComputedStyle;
      const rows = [...l.querySelectorAll('.erow')].map(e => ({ item: e.querySelector('.etxt b').textContent, small: e.querySelector('.etxt small').textContent,
        ico: e.querySelector('.eico').textContent, amt: e.querySelector('.eamt').textContent, act: e.getAttribute('data-act'), h: +e.getBoundingClientRect().height.toFixed(1),
        bSize: cs(e.querySelector('.etxt b')).fontSize, aSize: cs(e.querySelector('.eamt')).fontSize }));
      return { hidden: l.hidden, aria: document.getElementById('alwXToggle').getAttribute('aria-expanded'), n: rows.length, rows, tg: document.getElementById('alwXToggle').className };
    }""")
    ok('환전 기록 토글 펼침 → 인천공항 환전소 행 (1/5 (화) · 원화 50,000원 · 환율 9.25원/엔 · ¥5,300)',
       xo['hidden'] is False and xo['aria'] == 'true' and xo['n'] == 1
       and xo['rows'][0]['item'] == '인천공항 환전소' and xo['rows'][0]['small'] == '1/5 (화) · 원화 50,000원 · 환율 9.25원/엔'
       and xo['rows'][0]['ico'] == '💱' and xo['rows'][0]['amt'] == '¥5,300' and xo['rows'][0]['act'] == 'allow-exchange-edit', xo['rows'])
    ok('환전 기록 행도 보통 경비 행과 같은 높이(±2px)·글자 크기', abs(xo['rows'][0]['h'] - base['minH']) <= 2.0 and xo['rows'][0]['bSize'] == base['bSize'] and xo['rows'][0]['aSize'] == base['aSize'], (xo['rows'][0]['h'], base['minH']))
    if shots:
        await clear_toasts(pg)
        await pg.screenshot(path=OUT + '/04-phone-adult-allowance-exchange-open.png')

    await pg.click('#alwXList .erow'); await pg.wait_for_timeout(500)
    em = await pg.evaluate("""() => { const sh = document.querySelector('.sheet.alw-modal'); return sh ? { title: sh.querySelector('h2').textContent, btns: [...sh.querySelectorAll('.alw-mbtn')].map(e => e.textContent), krw: sh.querySelector('#alwExKrw').value, rate: sh.querySelector('#alwExRate').value, yen: sh.querySelector('#alwExYen').value } : null; }""")
    ok('환전 기록 행 탭 → 고치기 모달 [삭제][저장] (값 미리 채워짐)', em and em['title'] == '환전 기록 고치기' and em['btns'] == ['삭제', '저장'] and em['krw'] == '50,000' and em['rate'] == '9.25' and em['yen'] == '5,300', em)
    await pg.fill('#alwExYen', '5400'); await pg.click('#alwSave'); await pg.wait_for_timeout(600)
    e1 = await pg.evaluate("""() => ({ bal: document.querySelector('.alw-mini-bal').textContent, sub: [...document.querySelectorAll('.alw-mini-sub span')].map(e => e.textContent.replace(/\s+/g, ' ').trim()), tg: document.getElementById('alwXToggle').innerText.replace(/\s+/g, ' ').trim(), hidden: document.getElementById('alwXList').hidden, amt: document.querySelector('#alwXList .erow .eamt').textContent })""")
    ok('환전 금액 고치기 → 남은 ¥2,750 · 환전 ¥5,400 · 펼친 상태 유지', e1['bal'] == '¥2,750' and '환전 ¥5,400' in e1['sub'] and '1건 · 환전 합계 ¥5,400 (₩50,000)' in e1['tg'] and e1['hidden'] is False and e1['amt'] == '¥5,400', e1)
    await pg.click('#alwXList .erow'); await pg.wait_for_timeout(400)
    await pg.fill('#alwExYen', '5300'); await pg.click('#alwSave'); await pg.wait_for_timeout(500)
    e2 = await pg.evaluate("() => document.querySelector('.alw-mini-bal').textContent")
    ok('환전 금액 되돌리기 → 남은 ¥2,650 복귀', e2 == '¥2,650', e2)

    # ── 통화 변경
    await pg.select_option('#alwCurSel', 'USD'); await pg.wait_for_timeout(500)
    usd = await pg.evaluate("""() => ({ cur: FT.Store.currentTrip().allowance.cur, sel: document.getElementById('alwCurSel').value, bal: document.querySelector('.alw-mini-bal').textContent, sub: [...document.querySelectorAll('.alw-mini-sub span')].map(e => e.textContent.replace(/\s+/g, ' ').trim()) })""")
    ok('통화 변경 USD → $ 표시 · 저장', usd['cur'] == 'USD' and usd['sel'] == 'USD' and usd['bal'] == '$2,650' and '환전 $5,300' in usd['sub'] and '우리 돈 ₩50,000' in usd['sub'], usd)
    await pg.select_option('#alwCurSel', 'JPY'); await pg.wait_for_timeout(500)
    ok('통화 다시 JPY 로 복원', (await pg.evaluate("() => FT.Store.currentTrip().allowance.cur")) == 'JPY')

    # ── 쓴 돈 추가 (슬림 버튼) → 목록에 경비와 같은 행으로 추가
    await pg.click('.alw-compact [data-act="allow-spend-add"]'); await pg.wait_for_timeout(500)
    sm = await pg.evaluate("""() => { const sh = document.querySelector('.sheet.alw-modal'); if (!sh) return null; return { title: sh.querySelector('h2').textContent, date: sh.querySelector('#alwSpDate').value, ph: sh.querySelector('#alwSpPlace').placeholder, it: sh.querySelector('#alwSpItem').placeholder, unit: sh.querySelector('.alw-mfields .unit').textContent, suf: sh.querySelector('.alw-mfields .suf').textContent, btns: [...sh.querySelectorAll('.alw-mbtn')].map(e => e.textContent) }; }""")
    ok('슬림 버튼 → 쓴 돈 추가 모달 (날짜 기본 · ¥ 엔 · 계속 추가/추가하고 닫기)', sm and sm['title'] == '쓴 돈 추가' and sm['date'] == '2027-01-05' and sm['unit'] == '¥' and sm['suf'] == '엔' and sm['btns'] == ['계속 추가', '추가하고 닫기'], sm)
    await pg.fill('#alwSpPlace', '도쿄역 기념품점'); await pg.fill('#alwSpItem', '포켓몬 인형'); await pg.fill('#alwSpAmt', '500'); await pg.wait_for_timeout(200)
    if shots:
        await clear_toasts(pg)
        await pg.screenshot(path=OUT + '/05-phone-allowance-add-spend.png')
    await pg.click('#alwSave'); await pg.wait_for_timeout(600)
    s1 = await pg.evaluate("""() => { const rows = [...document.querySelectorAll('#alwSpendList .erow')]; const e = rows.find(x => x.querySelector('.etxt b').textContent === '포켓몬 인형'); return { n: rows.length, idx: rows.indexOf(e), newRow: e ? { item: e.querySelector('.etxt b').textContent, small: e.querySelector('.etxt small').textContent, amt: e.querySelector('.eamt').textContent, h: +e.getBoundingClientRect().height.toFixed(1) } : null, order: rows.map(x => x.querySelector('.etxt b').textContent), secS: document.querySelector('.sec-head span').textContent.replace(/\s+/g, ' ').trim(), bal: document.querySelector('.alw-mini-bal').textContent, sub: [...document.querySelectorAll('.alw-mini-sub span')].map(e => e.textContent.replace(/\s+/g, ' ').trim()), modal: document.querySelectorAll('.sheet.alw-modal').length }; }""")
    ok('쓴 돈 추가 → 6건 · 날짜 순서에 들어간 포켓몬 인형 (1/5 (화) · 도쿄역 기념품점 · ¥500) · 남은 ¥2,150',
       s1['n'] == 6 and s1['idx'] == 0 and s1['newRow'] and s1['newRow']['item'] == '포켓몬 인형' and s1['newRow']['small'] == '1/5 (화) · 도쿄역 기념품점' and s1['newRow']['amt'] == '¥500' and s1['order'] == ['포켓몬 인형', '피카츄 키링', '가챠폰 한 번', '딸기 모찌', '구미 젤리', '포켓몬 카드 스티커'] and s1['secS'] == '6건 · ¥3,150' and s1['bal'] == '¥2,150' and '쓴 돈 ¥3,150' in s1['sub'] and s1['modal'] == 0,
       (s1['n'], s1['idx'], s1['order'], s1['secS'], s1['bal']))
    ok('새로 넣은 쓴 돈 줄도 보통 경비 행과 같은 높이(±2px)', s1['newRow'] and abs(s1['newRow']['h'] - base['minH']) <= 2.0, (s1['newRow'] and s1['newRow']['h'], base['minH']))

    await pg.click('#alwSpendList .erow:has-text("포켓몬 인형")'); await pg.wait_for_timeout(400)
    se = await pg.evaluate("""() => { const sh = document.querySelector('.sheet.alw-modal'); return sh ? { title: sh.querySelector('h2').textContent, amt: sh.querySelector('#alwSpAmt').value, place: sh.querySelector('#alwSpPlace').value, item: sh.querySelector('#alwSpItem').value, btns: [...sh.querySelectorAll('.alw-mbtn')].map(e => e.textContent) } : null; }""")
    ok('쓴 돈 행 탭 → 고치기 모달 [삭제][저장]', se and se['title'] == '쓴 돈 고치기' and se['amt'] == '500' and se['place'] == '도쿄역 기념품점' and se['item'] == '포켓몬 인형' and se['btns'] == ['삭제', '저장'], se)
    await pg.fill('#alwSpAmt', '600'); await pg.click('#alwSave'); await pg.wait_for_timeout(500)
    s2 = await pg.evaluate("""() => ({ secS: document.querySelector('.sec-head span').textContent.replace(/\s+/g, ' ').trim(), bal: document.querySelector('.alw-mini-bal').textContent })""")
    ok('쓴 돈 금액 고치기 → 6건 · ¥3,250 · 남은 ¥2,050', s2['secS'] == '6건 · ¥3,250' and s2['bal'] == '¥2,050', s2)
    await pg.click('#alwSpendList .erow:has-text("포켓몬 인형")'); await pg.wait_for_timeout(400)
    await pg.click('#alwDel'); await pg.wait_for_timeout(400)
    await pg.click('.modal-backdrop [data-r="ok"]'); await pg.wait_for_timeout(600)
    s3 = await pg.evaluate("""() => { const t = FT.Store.currentTrip(); return { n: t.allowance.spends.length, rows: document.querySelectorAll('#alwSpendList .erow').length, bal: document.querySelector('.alw-mini-bal').textContent, secS: document.querySelector('.sec-head span').textContent.replace(/\s+/g, ' ').trim(), tomb: Object.keys(t.deleted || {}).length }; }""")
    ok('쓴 돈 삭제 → 5건 · 남은 ¥2,650 · tombstone 기록', s3['n'] == 5 and s3['rows'] == 5 and s3['bal'] == '¥2,650' and s3['secS'] == '5건 · ¥2,650' and s3['tomb'] >= 1, s3)

    # ── 환전 추가 (슬림 버튼) · 자동 계산 없음 · 고치기/삭제
    await pg.click('.alw-compact [data-act="allow-exchange-add"]'); await pg.wait_for_timeout(500)
    md = await pg.evaluate("""() => { const sh = document.querySelector('.sheet.alw-modal'); if (!sh) return null; const q = (s) => sh.querySelector(s); return { title: sh.querySelector('h2').textContent, note: q('.alw-mnote').innerText.includes('수수료 때문에 자동으로 계산하지 않고'), labels: [...sh.querySelectorAll('.alw-mcard-lb')].map(e => e.textContent), units: [...sh.querySelectorAll('.alw-mfields .unit')].map(e => e.textContent), sufs: [...sh.querySelectorAll('.alw-mfields .suf')].map(e => e.textContent), krw: q('#alwExKrw').value, rate: q('#alwExRate').value, yen: q('#alwExYen').value, btns: [...sh.querySelectorAll('.alw-mbtn')].map(e => e.textContent) }; }""")
    ok('슬림 버튼 → 환전 추가 모달 (수기 3칸 · 수수료 안내 · 라벨 원화/환율 얼마/최종 외화 얼마)',
       md and md['title'] == '환전 기록 추가' and md['note'] and md['labels'] == ['원화', '환율 얼마', '최종 외화 얼마'] and md['units'] == ['₩', '¥'] and md['sufs'] == ['원', '원/엔', '엔'] and md['krw'] == '' and md['rate'] == '' and md['yen'] == '' and md['btns'] == ['계속 추가', '추가하고 닫기'], md)
    await pg.fill('#alwExKrw', '30000'); await pg.fill('#alwExRate', '9.0'); await pg.wait_for_timeout(250)
    ay = await pg.evaluate("() => document.getElementById('alwExYen').value")
    ok('자동 계산 없음: 원화·환율을 적어도 최종 외화 칸은 비어 있음', ay == '', ay)
    await pg.fill('#alwExPlace', '신주쿠 환전소'); await pg.fill('#alwExYen', '3,200'); await pg.click('#alwSave'); await pg.wait_for_timeout(600)
    a1 = await pg.evaluate("""() => { const t = FT.Store.currentTrip(); const a = t.allowance; const e = a.exchanges[a.exchanges.length - 1]; return { n: a.exchanges.length, place: e.place, krw: e.krw, foreign: e.foreign, hasId: !!e.id, hasTs: e.updatedAt > 0, bal: document.querySelector('.alw-mini-bal').textContent, sub: [...document.querySelectorAll('.alw-mini-sub span')].map(x => x.textContent.replace(/\s+/g, ' ').trim()), tg: document.getElementById('alwXToggle').innerText.replace(/\s+/g, ' ').trim(), xrows: document.querySelectorAll('#alwXList .erow').length, modal: document.querySelectorAll('.sheet.alw-modal').length }; }""")
    ok('환전 추가 → 2건 · 환전 ¥8,500 (₩80,000) · 남은 ¥5,850 · 펼친 목록 2줄',
       a1['n'] == 2 and a1['place'] == '신주쿠 환전소' and a1['krw'] == 30000 and a1['foreign'] == 3200 and a1['hasId'] and a1['hasTs'] and a1['bal'] == '¥5,850' and '환전 ¥8,500' in a1['sub'] and '2건 · 환전 합계 ¥8,500 (₩80,000)' in a1['tg'] and a1['xrows'] == 2 and a1['modal'] == 0, a1)
    await pg.click('#alwXList .erow:has-text("신주쿠 환전소")'); await pg.wait_for_timeout(400)
    em2 = await pg.evaluate("""() => { const sh = document.querySelector('.sheet.alw-modal'); return sh ? { title: sh.querySelector('h2').textContent, krw: sh.querySelector('#alwExKrw').value, yen: sh.querySelector('#alwExYen').value } : null; }""")
    ok('새 환전 행 탭 → 고치기 모달 (금액 미리 채워짐)', em2 and em2['title'] == '환전 기록 고치기' and em2['krw'] == '30,000' and em2['yen'] == '3,200', em2)
    await pg.click('#alwDel'); await pg.wait_for_timeout(400)
    await pg.click('.modal-backdrop [data-r="ok"]'); await pg.wait_for_timeout(600)
    a2 = await pg.evaluate("""() => { const t = FT.Store.currentTrip(); return { n: t.allowance.exchanges.length, rest: [...document.querySelectorAll('#alwXList .erow .etxt b')].map(e => e.textContent), bal: document.querySelector('.alw-mini-bal').textContent, tg: document.getElementById('alwXToggle').innerText.replace(/\s+/g, ' ').trim() }; }""")
    ok('환전 삭제 → 1건 · 남은 ¥2,650 복귀', a2['n'] == 1 and a2['rest'] == ['인천공항 환전소'] and a2['bal'] == '¥2,650' and '1건 · 환전 합계 ¥5,300 (₩50,000)' in a2['tg'], a2)

    # 토글 접기
    await pg.click('#alwXToggle'); await pg.wait_for_timeout(400)
    ok('환전 기록 토글 다시 누르면 접힘', await pg.evaluate("() => document.getElementById('alwXList').hidden && document.getElementById('alwXToggle').getAttribute('aria-expanded') === 'false'"))

    # ── 국내 여행: 원화 전용 · 컴팩트
    await pg.evaluate("""() => { FT.Store.setActive('real'); const st = FT.Store.state(); st.trips.length = 0; st.currentTripId = null;
      const t = FT.Store.createTrip({title: '부산 가족여행', kind: 'domestic', start: '2027-03-01', end: '2027-03-02'});
      FT.Store.addAllowReceive(t, {date: '2027-03-01', place: '할머니', amount: 10000});
      FT.Store.addAllowSpend(t, {date: '2027-03-01', place: '해운대 문방구', item: '스티커', amount: 1500});
      FT.App.ui.tab = 'expense'; FT.App.ui.expCat = '__allowance'; FT.App.render(); }""")
    await pg.wait_for_timeout(600)
    dom = await pg.evaluate("""() => {
      const c = document.querySelector('.alw-compact'); const txt = c ? c.innerText : '';
      return { exist: !!c, txt, cur: FT.Allowance.curCode(FT.Store.currentTrip()), sel: !!document.querySelector('#alwCurSel'),
        qb: [...document.querySelectorAll('.alw-compact .qbtn')].map(e => e.textContent.trim()),
        bal: document.querySelector('.alw-mini-bal') ? document.querySelector('.alw-mini-bal').textContent : '',
        sub: [...document.querySelectorAll('.alw-mini-sub span')].map(e => e.textContent.replace(/\s+/g, ' ').trim()),
        secS: document.querySelector('.sec-head span') ? document.querySelector('.sec-head span').textContent.replace(/\s+/g, ' ').trim() : '',
        rows: [...document.querySelectorAll('#alwSpendList .erow')].map(e => ({ item: e.querySelector('.etxt b').textContent, small: e.querySelector('.etxt small').textContent, amt: e.querySelector('.eamt').textContent })),
        tg: document.getElementById('alwXToggle') ? document.getElementById('alwXToggle').innerText.replace(/\s+/g, ' ').trim() : '',
        xh: document.getElementById('alwXList') ? document.getElementById('alwXList').hidden : null,
        hero: document.querySelectorAll('.alw-hero').length, sw: document.documentElement.scrollWidth, iw: innerWidth };
    }""")
    ok('국내 여행: 원화(₩) 전용 — 환율·외화·환전·¥ 없음 · 통화 선택 없음 · 히어로 없음',
       dom['exist'] and dom['cur'] == 'KRW' and not dom['sel'] and dom['hero'] == 0 and all(k not in dom['txt'] for k in ['환율', '외화', '환전', '¥']), dom['txt'][:120])
    ok('국내 컴팩트: [＋ 쓴 돈 추가] [＋ 받은 돈 추가] · 남은 ₩8,500 · 받은 돈 ₩10,000 · 쓴 돈 ₩1,500',
       dom['qb'] == ['＋ 쓴 돈 추가', '＋ 받은 돈 추가'] and dom['bal'] == '₩8,500' and dom['sub'] == ['받은 돈 ₩10,000', '쓴 돈 ₩1,500'], (dom['qb'], dom['bal'], dom['sub']))
    ok('국내 컴팩트: 쓴 돈 1건 (스티커 · 3/1 (월) · 해운대 문방구 · ₩1,500)',
       dom['secS'] == '1건 · ₩1,500' and dom['rows'] == [{'item': '스티커', 'small': '3/1 (월) · 해운대 문방구', 'amt': '₩1,500'}], dom['rows'])
    ok('국내 컴팩트: 접힌 🪙 받은 돈 기록 토글 (1번 · 받은 돈 합계 ₩10,000)', dom['xh'] is True and '받은 돈 기록' in dom['tg'] and '1번 · 받은 돈 합계 ₩10,000' in dom['tg'], dom['tg'])
    ok('국내 컴팩트: 폰 가로 넘침 0', dom['sw'] <= dom['iw'] + 1, (dom['sw'], dom['iw']))
    if shots:
        await clear_toasts(pg)
        await pg.screenshot(path=OUT + '/06-phone-domestic-allowance-compact.png')

    await pg.click('#alwXToggle'); await pg.wait_for_timeout(500)
    dx = await pg.evaluate("""() => { const l = document.getElementById('alwXList'); const r = l.querySelector('.erow'); return { hidden: l.hidden, n: l.querySelectorAll('.erow').length, row: r ? { item: r.querySelector('.etxt b').textContent, small: r.querySelector('.etxt small').textContent, amt: r.querySelector('.eamt').textContent, act: r.getAttribute('data-act') } : null }; }""")
    ok('국내 받은 돈 기록 펼침 → 할머니 (3/1 (월) · 받은 용돈 · ₩10,000)', dx['hidden'] is False and dx['n'] == 1 and dx['row'] == {'item': '할머니', 'small': '3/1 (월) · 받은 용돈', 'amt': '₩10,000', 'act': 'allow-receive-edit'}, dx)
    await pg.click('#alwXList .erow'); await pg.wait_for_timeout(400)
    dm = await pg.evaluate("""() => { const sh = document.querySelector('.sheet.alw-modal'); return sh ? { title: sh.querySelector('h2').textContent, amt: sh.querySelector('#alwRcAmt').value, hasRate: !!sh.querySelector('#alwExRate'), labels: [...sh.querySelectorAll('.alw-mcard-lb')].map(e => e.textContent) } : null; }""")
    ok('국내 받은 돈 행 탭 → 고치기 모달 (원화 한 칸만)', dm and dm['title'] == '받은 돈 고치기' and dm['amt'] == '10,000' and not dm['hasRate'] and dm['labels'] == ['원화'], dm)
    await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)

    await pg.click('.alw-compact [data-act="allow-receive-add"]'); await pg.wait_for_timeout(400)
    rm = await pg.evaluate("""() => { const sh = document.querySelector('.sheet.alw-modal'); return sh ? { title: sh.querySelector('h2').textContent, hasRate: !!sh.querySelector('#alwExRate'), hasYen: !!sh.querySelector('#alwExYen'), hasAmt: !!sh.querySelector('#alwRcAmt') } : null; }""")
    ok('국내 슬림 버튼 → 받은 돈 추가 모달 (원화 한 칸)', rm and rm['title'] == '받은 돈 추가' and rm['hasAmt'] and not rm['hasRate'] and not rm['hasYen'], rm)
    await pg.fill('#alwRcPlace', '할아버지'); await pg.fill('#alwRcAmt', '5,000'); await pg.click('#alwSave'); await pg.wait_for_timeout(500)
    await pg.click('.alw-compact [data-act="allow-spend-add"]'); await pg.wait_for_timeout(400)
    await pg.fill('#alwSpPlace', '문방구'); await pg.fill('#alwSpItem', '연필'); await pg.fill('#alwSpAmt', '500'); await pg.click('#alwSave'); await pg.wait_for_timeout(600)
    d2 = await pg.evaluate("""() => { const t = FT.Store.currentTrip(); const c = document.querySelector('.alw-compact'); return { rec: t.allowance.receives.length, sp: t.allowance.spends.length, bal: document.querySelector('.alw-mini-bal').textContent, sub: [...document.querySelectorAll('.alw-mini-sub span')].map(e => e.textContent.replace(/\s+/g, ' ').trim()), tg: document.getElementById('alwXToggle').innerText.replace(/\s+/g, ' ').trim(), rows: [...document.querySelectorAll('#alwSpendList .erow .etxt b')].map(e => e.textContent), hasYen: c.innerText.includes('¥'), hasRate: c.innerText.includes('환율'), sw: document.documentElement.scrollWidth, iw: innerWidth }; }""")
    ok('국내 받은 돈 5,000 · 쓴 돈 500 추가 → 받은 돈 ₩15,000 · 쓴 돈 ₩2,000 · 남은 ₩13,000',
       d2['rec'] == 2 and d2['sp'] == 2 and d2['bal'] == '₩13,000' and d2['sub'] == ['받은 돈 ₩15,000', '쓴 돈 ₩2,000'] and d2['rows'] == ['스티커', '연필'] and '2번 · 받은 돈 합계 ₩15,000' in d2['tg'], (d2['bal'], d2['sub'], d2['rows'], d2['tg']))
    ok('국내 추가 후에도 ¥·환율 없음 · 가로 넘침 0', not d2['hasYen'] and not d2['hasRate'] and d2['sw'] <= d2['iw'] + 1, (d2['hasYen'], d2['hasRate'], d2['sw'], d2['iw']))

    # ── 빈 해외 여행: 빈 상태 문구
    await pg.click('#alwXToggle'); await pg.wait_for_timeout(300)
    await pg.evaluate("""() => { FT.Store.setActive('real'); const st = FT.Store.state(); st.trips.length = 0; st.currentTripId = null;
      FT.Store.createTrip({title: '오사카 가족여행', kind: 'abroad', start: '2027-05-01', end: '2027-05-02'});
      FT.App.ui.tab = 'expense'; FT.App.ui.expCat = '__allowance'; FT.App.render(); }""")
    await pg.wait_for_timeout(600)
    emp = await pg.evaluate("""() => ({ cur: FT.Allowance.curCode(FT.Store.currentTrip()), empty: document.querySelector('.empty-line') ? document.querySelector('.empty-line').textContent : null, secS: document.querySelector('.sec-head span').textContent.replace(/\s+/g, ' ').trim(), bal: document.querySelector('.alw-mini-bal').textContent, tg: document.getElementById('alwXToggle').innerText.replace(/\s+/g, ' ').trim(), xh: document.getElementById('alwXList').hidden })""")
    ok('빈 해외 여행: 쓴 돈 내역이 아직 없어요 · 0건 · 0 · ¥0 · 환전 기록 0건', emp['cur'] == 'JPY' and emp['empty'] == '쓴 돈 내역이 아직 없어요' and emp['secS'] == '0건 · 0' and emp['bal'] == '¥0' and '환전 기록' in emp['tg'] and '0건' in emp['tg'] and emp['xh'] is True, emp)
    await pg.click('#alwXToggle'); await pg.wait_for_timeout(400)
    ok('빈 상태 환전 기록 펼침 → 아직 환전 기록이 없어요', (await pg.evaluate("() => { const l = document.getElementById('alwXList'); return l.hidden ? '' : (l.querySelector('.alw-xempty') ? l.querySelector('.alw-xempty').textContent : ''); }")) == '아직 환전 기록이 없어요')
    await pg.click('#alwXToggle'); await pg.wait_for_timeout(300)

    # ── 설정 OFF → 아이 용돈 탭 사라지고 정규 경비 화면 복귀 (v1.2.1 그대로)
    await pg.click('[data-act="open-settings"]'); await pg.wait_for_timeout(400)
    await pg.click('#setAllow'); await pg.wait_for_timeout(400)
    await pg.click('.sheet-close'); await pg.wait_for_timeout(500)
    off2 = await pg.evaluate("""() => { const cats = document.querySelector('.cats'); const sc = cats.querySelector('.chips-scroll'); return { on: FT.Store.getSettings().allowanceOn, chip: document.querySelectorAll('#expAllowChip').length, comp: !!document.querySelector('.alw-compact'), exp: !!document.querySelector('.summary') && (!!document.querySelector('.elist') || !!document.querySelector('.empty-line')), addOut: cats.querySelectorAll(':scope > .cat.add').length, kids: [...sc.children].map(e => e.textContent.trim()) }; }""")
    ok('설정 OFF → 아이 용돈 칩·화면 사라지고 정규 경비 화면 복귀 (＋ 오른쪽 고정 원복)', off2['on'] is False and off2['chip'] == 0 and not off2['comp'] and off2['exp'] and off2['addOut'] == 1 and off2['kids'] == ['식비', '교통', '숙소', '입장료'], off2)

    # ── 동기화 합치기 (allowance 항목 id 별 · tombstone) — v1.2.1 그대로
    await pg.evaluate("""() => {
      const S = FT.Store; const N = Date.now();
      const mkBase = () => ({ id: 't1', title: 'T', kind: 'abroad', start: '2027-01-01', end: '2027-01-02', days: ['2027-01-01', '2027-01-02'], updatedAt: N - 5000,
        allowance: { cur: 'JPY', exchanges: [{ id: 'a1', date: '2027-01-01', place: 'A', krw: 100, rate: '1', rateUnit: '원/엔', foreign: 100, cur: 'JPY', updatedAt: N - 5000 }], receives: [], spends: [] } });
      const A = mkBase(); A.allowance.exchanges.push({ id: 'a2', date: '2027-01-01', place: 'A2', krw: 200, rate: '1', rateUnit: '원/엔', foreign: 200, cur: 'JPY', updatedAt: N - 4000 }); A.deleted = { 'a3': N - 3000 };
      const B = mkBase(); B.allowance.spends.push({ id: 's1', date: '2027-01-02', place: 'P', item: 'I', amount: 50, emoji: '', cur: 'JPY', updatedAt: N - 3500 });
      B.allowance.exchanges.push({ id: 'a1', date: '2027-01-01', place: 'A-fixed', krw: 100, rate: '1', rateUnit: '원/엔', foreign: 120, cur: 'JPY', updatedAt: N - 2000 });
      B.allowance.exchanges.push({ id: 'a3', date: '2027-01-02', place: 'A3', krw: 300, rate: '1', rateUnit: '원/엔', foreign: 300, cur: 'JPY', updatedAt: N - 4500 });
      const M = S.mergeStates({ v: 1, currentTripId: 't1', updatedAt: N - 5000, trips: [A] }, { v: 1, currentTripId: 't1', updatedAt: N - 5000, trips: [B] });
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
    ok('sw.js: CACHE family-travel-v1.2.2 · allowance.js 프리캐시 · v1.2.1 이름 없음', "const CACHE = 'family-travel-v1.2.2'" in sw and './js/allowance.js' in sw and 'family-travel-v1.2.1' not in sw)
    ok('sw.js: family-travel- 접두사만 삭제', "k.startsWith('family-travel-')" in sw and 'caches.keys()' in sw)
    idx = await (await pg.request.get(BASE + 'index.html')).text()
    ok('index.html: allowance.js 로드 · 파비콘 ?v=121 유지', '<script src="js/allowance.js"></script>' in idx and idx.count('?v=121') >= 3)
    css = await (await pg.request.get(BASE + 'css/style.css')).text()
    ok('style.css: v1.2.2 컴팩트 규칙 (.alw-compact · .alw-mini · .alw-xtoggle) 포함', '.alw-compact' in css and '.alw-mini' in css and '.alw-xtoggle' in css)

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
    await pg.evaluate("() => { FT.Store.setActive('demo'); FT.App.ui.day = '2027-01-05'; FT.App.setMode('kid'); }")
    await pg.wait_for_timeout(900)

    t0 = await pg.evaluate("""() => ({ alw: document.querySelectorAll('.pad-tab[data-tab="allowance"]').length, tabs: [...document.querySelectorAll('.pad-tabs .pad-tab')].map(e => e.textContent.trim()), cls: document.querySelector('.pad-tabs').className, on: FT.Store.getSettings().allowanceOn })""")
    ok('아이 모드: 용돈 OFF 기본 → [일정][추억 지도] 2탭 그대로', t0['alw'] == 0 and len(t0['tabs']) == 2 and 'alw-tabs' not in t0['cls'] and t0['on'] is False, t0)

    await pg.evaluate("() => { FT.Store.setSettings({allowanceOn: true}); FT.App.render(); }")
    await pg.wait_for_timeout(700)
    tabs = await pg.evaluate("""() => ({ tabs: [...document.querySelectorAll('.pad-tabs .pad-tab')].map(e => e.textContent.trim()), cls: document.querySelector('.pad-tabs').className, alw: !!document.querySelector('.pad-tab[data-tab="allowance"]'), sw: document.documentElement.scrollWidth, iw: innerWidth })""")
    ok('설정 ON → 아이 모드 상단 3탭 [📅 일정][🗺️ 추억 지도][💰 용돈]', len(tabs['tabs']) == 3 and tabs['tabs'][2] == '💰용돈' and tabs['alw'] and 'alw-tabs' in tabs['cls'] and tabs['sw'] <= tabs['iw'] + 1, tabs['tabs'])

    await pg.click('.pad-tab[data-tab="allowance"]'); await pg.wait_for_timeout(800)
    html = await pg.evaluate("() => document.querySelector('.alw-body').outerHTML")
    ok('아이 모드 💰 용돈: .alw-body DOM 이 v1.2.1 과 100% 동일 (md5)', hashlib.md5(html.encode()).hexdigest() == KID_BODY_MD5_V121, (hashlib.md5(html.encode()).hexdigest(), len(html)))

    ka = await pg.evaluate("""() => {
      const q = (s) => document.querySelector(s);
      const cs = getComputedStyle(q('.alw-bal'));
      const left = q('.alw-card.exch'), right = q('.alw-card.spend'), cols = q('.alw-cols'), hero = q('.alw-hero');
      const ell = (sel) => [...document.querySelectorAll(sel)].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.textContent.slice(0, 20));
      return { body: !!q('.alw-body'), tabs: [...document.querySelectorAll('.pad-tab.on')].map(e => e.textContent.trim()),
        heroH: +hero.getBoundingClientRect().height.toFixed(1), leftW: +left.getBoundingClientRect().width.toFixed(1), rightW: +right.getBoundingClientRect().width.toFixed(1),
        colsBottom: +cols.getBoundingClientRect().bottom.toFixed(1), vh: innerHeight, docSH: document.documentElement.scrollHeight, docSW: document.documentElement.scrollWidth, iw: innerWidth,
        leftSH: left.scrollHeight, leftCH: left.clientHeight, rightSH: right.scrollHeight, rightCH: right.clientHeight, listSH: q('.alw-list').scrollHeight, listCH: q('.alw-list').clientHeight,
        hero: hero.innerText.replace(/\s+/g, ' ').trim(), bal: q('.alw-bal').textContent, sub: q('.alw-bal-sub').textContent, pct: q('.alw-pct').textContent,
        lg: [...document.querySelectorAll('.alw-lg')].map(e => e.textContent.replace(/\s+/g, ' ').trim()), adultnote: q('.alw-adultnote').textContent,
        tiles: [...document.querySelectorAll('.alw-tile')].map(e => e.innerText.replace(/\s+/g, ' ').trim()),
        exch: left.innerText.replace(/\s+/g, ' ').trim(), spend: right.innerText.replace(/\s+/g, ' ').trim(), total: q('.alw-total').innerText.replace(/\s+/g, ' ').trim(),
        groups: [...document.querySelectorAll('.alw-sgroup')].map(g => g.querySelector('.alw-sdate').innerText.replace(/\s+/g, ' ').trim()),
        ff: cs.fontFamily.split(',')[0].replace(/"/g, ''), fs: cs.fontSize, bg: getComputedStyle(document.body).backgroundColor,
        ell: ell('.alw-ex-place, .alw-stxt b, .alw-stxt small, .alw-h-t p, .alw-bal-sub, .alw-tile-sub, .alw-tile-val, .alw-total, .alw-adultnote, .alw-excell b, .alw-excell small, .alw-hand'),
        cur: q('#alwCurSel') ? q('#alwCurSel').value : null, curs: [...q('#alwCurSel').options].map(o => o.textContent),
        compact: document.querySelectorAll('.alw-compact').length };
    }""")
    ok('아이 용돈 탭: 1180×820 한 화면(스크롤 0 · 넘침 0 · 히어로 152 · 좌 398 / 우 732) · 컴팩트 클래스 0',
       ka['body'] and ka['heroH'] >= 149 and ka['heroH'] <= 155 and abs(ka['leftW'] - 398) <= 3 and abs(ka['rightW'] - 732) <= 4 and ka['docSH'] <= 821 and ka['docSW'] <= 1181 and ka['colsBottom'] <= 821 and ka['compact'] == 0,
       (ka['heroH'], ka['leftW'], ka['rightW'], ka['colsBottom'], ka['docSH'], ka['compact']))
    ok('아이 용돈: 카드 안 세로 스크롤 없음 · 말줄임 0', ka['leftSH'] <= ka['leftCH'] + 1 and ka['rightSH'] <= ka['rightCH'] + 1 and ka['listSH'] <= ka['listCH'] + 1 and len(ka['ell']) == 0, (ka['leftSH'], ka['leftCH'], ka['rightSH'], ka['rightCH'], ka['listSH'], ka['listCH'], ka['ell']))
    ok('아이 용돈: 마포한아름 글꼴 · 🍑 피치 크림 배경 · 47px 잔액', ka['ff'] == 'MapoPeacefull' and ka['bg'] == 'rgb(255, 249, 245)' and ka['fs'] == '47px', (ka['ff'], ka['fs'], ka['bg']))
    ok('아이 용돈 요약: 남은 용돈 ¥2,650 · 50% 썼어요 · 쓴 돈/남은 돈 ¥2,650', ka['bal'] == '¥2,650' and ka['pct'] == '50% 썼어요' and ka['lg'] == ['쓴 돈 ¥2,650', '남은 돈 ¥2,650'] and ka['sub'] == '기념품 5개를 사고도 ¥2,650이 남았어요!', (ka['bal'], ka['pct'], ka['lg'], ka['sub']))
    ok('아이 용돈 타일: 환전 ¥5,300 / 우리 돈 ₩50,000', len(ka['tiles']) == 2 and '환전' in ka['tiles'][0] and '¥5,300' in ka['tiles'][0] and '1건' in ka['tiles'][0] and '우리 돈' in ka['tiles'][1] and '₩50,000' in ka['tiles'][1] and '쓴 돈' not in ka['tiles'][1], ka['tiles'])
    ok('환전 기록: 원화 · 50,000원 · 적용 환율 9.25원/엔 · 최종 받은 외화 ¥5,300 · 어른 안내 유지', '환전 기록' in ka['exch'] and '원화' in ka['exch'] and '50,000원' in ka['exch'] and '9.25원/엔' in ka['exch'] and '최종 받은 외화' in ka['exch'] and '¥5,300' in ka['exch'] and '✍️ 직접 입력' in ka['exch'] and '어른 모드 경비 → 아이 용돈' in ka['adultnote'], ka['exch'][:120])
    ok('쓴 돈 기록: 날짜별 3묶음(1/5·1/6·1/7) · 5개 · 합계 ¥2,650', ka['groups'] == ['1/5 화요일', '1/6 수요일', '1/7 목요일'] and '쓴 돈 모두 5개' in ka['total'] and '합계 ¥2,650' in ka['total'] and all(x in ka['spend'] for x in ['피카츄 키링', '가챠폰 한 번', '딸기 모찌', '구미 젤리', '포켓몬 카드 스티커', '¥1,320', '¥400', '¥350', '¥200', '¥380']), (ka['groups'], ka['total']))
    ok('아이 용돈 통화: ¥ 엔 자동 · 12종', ka['cur'] == 'JPY' and ka['curs'][0] == '¥ 엔' and len(ka['curs']) == 12, (ka['cur'], ka['curs'][:3]))
    if shots:
        await clear_toasts(pg)
        await pg.screenshot(path=OUT + '/07-ipad-kid-allowance-unchanged.png')

    # 아이 모드 환전 추가 모달 (v1.2.1 그대로 · 자동 계산 없음)
    await pg.click('[data-act="allow-exchange-add"]'); await pg.wait_for_timeout(700)
    km2 = await pg.evaluate("""() => { const sh = document.querySelector('.sheet.alw-modal'); const q = (s) => sh.querySelector(s); return { title: sh.querySelector('h2').textContent, kicker: q('.sheet-kicker').textContent, note: q('.alw-mnote').innerText.includes('수수료 때문에 자동으로 계산하지 않고 직접 적어요'), labels: [...sh.querySelectorAll('.alw-mcard-lb')].map(e => e.textContent), btns: [...sh.querySelectorAll('.alw-mbtn')].map(e => e.textContent), date: q('#alwExDate').value, shW: sh.scrollWidth, shCW: sh.clientWidth, sw: document.documentElement.scrollWidth, iw: innerWidth }; }""")
    ok('아이 모드 환전 추가 모달: 제목 · kicker · 수수료 안내 · 라벨 원화/환율 얼마/최종 외화 얼마 · 넘침 0', km2['title'] == '환전 기록 추가' and km2['kicker'] == '💰 용돈 · 환전 기록' and km2['note'] and km2['labels'] == ['원화', '환율 얼마', '최종 외화 얼마'] and km2['btns'] == ['계속 추가', '추가하고 닫기'] and km2['shW'] <= km2['shCW'] + 1 and km2['sw'] <= km2['iw'] + 1, (km2['title'], km2['labels'], km2['btns']))
    await pg.fill('#alwExKrw', '50000'); await pg.fill('#alwExRate', '9.25'); await pg.wait_for_timeout(300)
    ay = await pg.evaluate("() => document.getElementById('alwExYen').value")
    ok('아이 모드 환전 추가: 자동 계산 없음 (원화·환율 입력해도 외화 칸 빈칸)', ay == '', ay)
    if shots:
        await pg.screenshot(path=OUT + '/08-ipad-kid-allowance-add-exchange.png')
    await pg.keyboard.press('Escape'); await pg.wait_for_timeout(400)

    # 아이 모드 쓴 돈 고치기 모달 (열기만 확인 후 닫기)
    await pg.click('.alw-srow:has-text("피카츄 키링")'); await pg.wait_for_timeout(500)
    ke = await pg.evaluate("""() => { const sh = document.querySelector('.sheet.alw-modal'); return sh ? { title: sh.querySelector('h2').textContent, amt: sh.querySelector('#alwSpAmt').value, place: sh.querySelector('#alwSpPlace').value, item: sh.querySelector('#alwSpItem').value, btns: [...sh.querySelectorAll('.alw-mbtn')].map(e => e.textContent) } : null; }""")
    ok('아이 모드 쓴 돈 행 탭 → 고치기 모달 [삭제][저장]', ke and ke['title'] == '쓴 돈 고치기' and ke['amt'] == '1,320' and ke['place'] == '포켓몬센터 도쿄역' and ke['item'] == '피카츄 키링' and ke['btns'] == ['삭제', '저장'], ke)
    await pg.keyboard.press('Escape'); await pg.wait_for_timeout(400)

    # 아이 모드 국내 용돈 (원화 전용) — v1.2.1 그대로
    await pg.evaluate("""() => { FT.Store.setActive('real'); const st = FT.Store.state(); st.trips.length = 0; st.currentTripId = null;
      const t = FT.Store.createTrip({title: '부산 가족여행', kind: 'domestic', start: '2027-03-01', end: '2027-03-02'});
      FT.Store.addAllowReceive(t, {date: '2027-03-01', place: '할머니', amount: 10000});
      FT.Store.addAllowSpend(t, {date: '2027-03-01', place: '해운대 문방구', item: '스티커', amount: 1500});
      FT.Store.addAllowSpend(t, {date: '2027-03-01', place: '광안리 간식 가게', item: '붕어빵', amount: 2000});
      FT.App.ui.kidTab = 'allowance'; FT.App.ui.day = null; FT.App.render(); }""")
    await pg.wait_for_timeout(700)
    kd2 = await pg.evaluate("""() => { const w = document.querySelector('.alw-body'); return { exist: !!w, hero: document.querySelector('.alw-hero') ? document.querySelector('.alw-hero').innerText.replace(/\s+/g, ' ').trim() : '', tiles: [...document.querySelectorAll('.alw-tile')].map(e => e.innerText.replace(/\s+/g, ' ').trim()), total: document.querySelector('.alw-total') ? document.querySelector('.alw-total').innerText.replace(/\s+/g, ' ').trim() : '', txt: w ? w.innerText : '', sw: document.documentElement.scrollWidth, iw: innerWidth }; }""")
    ok('아이 모드 국내 용돈: 원화(₩)만 — 환율·외화·환전·¥ 없음 · 받은 돈 ₩10,000 − 쓴 돈 ₩3,500 = 남은 ₩6,500',
       kd2['exist'] and all(k not in kd2['txt'] for k in ['환율', '외화', '환전', '¥']) and '₩10,000' in kd2['tiles'][0] and '₩3,500' in kd2['tiles'][1] and '₩6,500' in kd2['hero'] and '합계 ₩3,500' in kd2['total'] and kd2['sw'] <= kd2['iw'] + 1,
       (kd2['tiles'], kd2['total'], kd2['hero'][:60]))

    # 설정 OFF → 아이 모드 용돈 탭 사라지고 일정으로
    await pg.evaluate("() => { FT.Store.setSettings({allowanceOn: false}); FT.App.render(); }")
    await pg.wait_for_timeout(600)
    kOff = await pg.evaluate("""() => ({ alw: document.querySelectorAll('.pad-tab[data-tab="allowance"]').length, tabs: [...document.querySelectorAll('.pad-tabs .pad-tab')].map(e => e.textContent.trim()), kidTab: FT.App.ui.kidTab, sched: !!document.querySelector('.kv11-card') || !!document.querySelector('.kid-empty') })""")
    ok('설정 OFF → 아이 모드 용돈 탭 사라지고 일정 화면으로 복귀', kOff['alw'] == 0 and len(kOff['tabs']) == 2 and kOff['kidTab'] == 'schedule' and kOff['sched'], kOff)

    ok('아이패드: 콘솔/페이지/HTTP 오류 0', len(errs) == 0, errs[:6])
    await ctx.close()


# ============================================================ 아이패드 1024×768
async def run_ipad_1024(b, shots):
    errs = []
    ctx = await b.new_context(viewport={'width': 1024, 'height': 768})
    pg = await ctx.new_page()
    collect(errs, pg)
    await route_external(pg)
    await pg.goto(BASE, wait_until='networkidle'); await pg.evaluate('document.fonts.ready'); await pg.wait_for_timeout(300)
    await pg.evaluate("() => { FT.Store.setActive('demo'); FT.Store.setSettings({allowanceOn: true}); FT.App.ui.day = '2027-01-05'; FT.App.ui.kidTab = 'allowance'; FT.App.setMode('kid'); }")
    await pg.wait_for_timeout(900)
    m = await pg.evaluate("""() => {
      const tabs = [...document.querySelectorAll('.pad-tabs .pad-tab')].map(e => e.getBoundingClientRect()); const right = document.querySelector('.pad-right').getBoundingClientRect(); const head = document.querySelector('.pad-head');
      const hero = document.querySelector('.alw-hero'), cols = document.querySelector('.alw-cols'), list = document.querySelector('.alw-list'), l = document.querySelector('.alw-card.exch'), r = document.querySelector('.alw-card.spend');
      return { n: tabs.length, tabsRight: +Math.max(...tabs.map(t => t.right)).toFixed(1), rightLeft: +right.left.toFixed(1), tabsFit: tabs.every((t, i) => i === 0 || t.left >= tabs[i - 1].right - 1), headSW: head.scrollWidth, headCW: head.clientWidth,
        sw: document.documentElement.scrollWidth, iw: innerWidth, heroSW: hero.scrollWidth, heroCW: hero.clientWidth, heroH: +hero.getBoundingClientRect().height.toFixed(1),
        colsSW: cols.scrollWidth, colsCW: cols.clientWidth, lSW: l.scrollWidth, lCW: l.clientWidth, rSW: r.scrollWidth, rCW: r.clientWidth, listSH: list.scrollHeight, listCH: list.clientHeight,
        docSH: document.documentElement.scrollHeight, vh: innerHeight, colsBottom: +cols.getBoundingClientRect().bottom.toFixed(1) };
    }""")
    ok('1024: 상단 3탭 한 줄에 들어오고 오른쪽 묶음과 겹치지 않음', m['n'] == 3 and m['tabsRight'] <= m['rightLeft'] + 1 and m['headSW'] <= m['headCW'] + 1, (m['n'], m['tabsRight'], m['rightLeft']))
    ok('1024: 아이 용돈 탭 가로 넘침 0 · 한 화면(세로 스크롤 0, 카드 안 목록만 스크롤) · 히어로 152',
       m['sw'] <= m['iw'] + 1 and m['heroSW'] <= m['heroCW'] + 1 and m['colsSW'] <= m['colsCW'] + 1 and m['lSW'] <= m['lCW'] + 1 and m['rSW'] <= m['rCW'] + 1 and m['docSH'] <= m['vh'] + 1 and m['colsBottom'] <= m['vh'] + 1 and m['listSH'] <= m['listCH'] + 24 and abs(m['heroH'] - 152) <= 3,
       (m['heroH'], m['docSH'], m['vh'], m['listSH'], m['listCH']))
    if shots:
        await clear_toasts(pg)
        await pg.screenshot(path=OUT + '/09-ipad-1024-kid-allowance.png')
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
        if await pg.evaluate("async () => !(await caches.open('family-travel-v1.2.2').then(c => c.keys())).length"):
            await pg.reload(wait_until='networkidle'); await pg.wait_for_timeout(1800)
        info = await pg.evaluate("""async () => { const keys = await caches.keys(); const c = await caches.open('family-travel-v1.2.2'); const reqs = (await c.keys()).map(r => r.url);
          return { keys, n: reqs.length, hasAlw: reqs.some(u => u.endsWith('/js/allowance.js')), hasStyle: reqs.some(u => u.endsWith('/css/style.css')), hasIcon: reqs.some(u => u.endsWith('/icons/icon-192.png')), hasFont: reqs.some(u => u.endsWith('/assets/fonts/MapoPeacefullA.woff')), keep: keys.includes('boardgame-play-keep-test'), others: keys.filter(k => k.startsWith('family-travel-')) }; }""")
        ok('SW: 캐시 family-travel-v1.2.2 · 옛 v1.2.1 캐시 정리 · 다른 앱 캐시 보존', 'family-travel-v1.2.2' in info['keys'] and info['keep'] and info['others'] == ['family-travel-v1.2.2'] and info['hasAlw'] and info['hasStyle'] and info['hasIcon'] and info['hasFont'], info)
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
        await run_ipad_1024(b, shots)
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
