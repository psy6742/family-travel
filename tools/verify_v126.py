# -*- coding: utf-8 -*-
"""우리 가족 여행 기록 v1.2.6 검증 — 로컬/라이브 공용 Playwright 테스트

사용:  python3 tools/verify_v126.py [BASE_URL|local] [OUT_DIR]
   BASE_URL 기본값 https://psy6742.github.io/family-travel/   ('local' 이면 로컬 서버 자동 기동)
   OUT_DIR  기본값 /workspace/downloads/family-travel-v126/live

검사 항목 (v1.2.6 — 항공·교통 저장 → 그 날 일정에 출발·도착 2줄 자동):
 1) 가상 왕복 티켓(XX901 · XX902 · AB12CD) 캡처 [모두 저장하기]
    → DAY 1(1/5)에 🛫 08:35 인천공항 T1 · 🛬 11:05 나리타공항 T3 (시간순 정렬)
    → 마지막 날(1/12)에 🛫 10:40 나리타공항 T3 · 🛬 13:30 인천공항 T1
    → 각 줄에 ticketId · ticketRole('dep'|'arr') 메타
 2) 티켓 수정(시각·장소 변경) → 연결된 일정 2줄 동기 갱신 · 중복 0 · 날짜를 바꾸면 그 날로 이동
 3) 티켓 삭제 → 연결된 일정 2줄 함께 삭제 (tombstone 포함)
 4) 빈 쪽 처리 — 장소 빈 쪽은 만들지 않음 · 시각 빈 쪽은 time ''(시간 미정) · 날짜 없으면 가는 편·경유는 첫날, 오는 편은 마지막 날 · 기차 🚄 버스 🚌
 5) 예전에 손으로 넣어 둔 같은 날·같은 시각·같은 장소 줄은 새로 만들지 않고 연결(중복 0)
 6) 이미 저장해 둔 티켓의 빠진 출발·도착 줄은 🎫 항공·교통 관리를 열 때 안전하게 채움 (두 번째 열기엔 중복 0)
 7) 아이 모드(패드 1024) · 어른용 PDF 에도 자동 줄이 그대로 보임
 + 버전 family-travel-v1.2.6 · 파비콘 ?v=126 · 콘솔/pageerror/4xx 0 · 가족 사진 AI 전송 0 · 실제 예약번호 0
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
OUT = sys.argv[2] if len(sys.argv) > 2 else '/workspace/downloads/family-travel-v126/live'
os.makedirs(OUT, exist_ok=True)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ICON_PNG = os.path.join(ROOT, 'icons', 'favicon-32.png')

results = []
def ok(name, cond, extra=''):
    results.append((bool(cond), name, str(extra)))
    print(('PASS ' if cond else 'FAIL ') + name + ((' — ' + str(extra)) if extra != '' else ''), flush=True)
    return bool(cond)

# v1.2.6 검증용 가상 왕복 티켓 (실제 예약번호·편명 아님 — 전부 가상)
MULTI_RESP = {
    'booking': 'AB12CD',
    'legs': [
        {'kind': 'going', 'cat': '항공', 'code': 'XX901', 'date': '2027-01-05', 'depTime': '08:35', 'arrTime': '11:05',
         'from': '인천공항', 'to': '나리타공항', 'depTerminal': '1 터미널', 'arrTerminal': '3 터미널', 'booking': '', 'memo': '창가 좌석'},
        {'kind': 'return', 'cat': '항공', 'code': 'XX902', 'date': '2027-01-12', 'depTime': '10:40', 'arrTime': '13:30',
         'from': '나리타공항', 'to': '인천공항', 'depTerminal': '3 터미널', 'arrTerminal': '1 터미널', 'booking': '', 'memo': ''}
    ]
}

def seed_js(mode='adult'):
    return """() => {
      const st = FT.Demo.build(); const t = st.trips[0];
      t.tickets = [];
      t.itinerary = [
        { id:'it-manual-1', date:'2027-01-05', time:'14:00', place:'호텔 체크인', memo:'', mapUrl:'', emoji:'🏨', lat:null, lng:null, geoLabel:'', photoIds:[], repPhotoId:null, updatedAt:1 },
        { id:'it-manual-2', date:'2027-01-12', time:'19:30', place:'저녁 식사', memo:'', mapUrl:'', emoji:'🍜', lat:null, lng:null, geoLabel:'', photoIds:[], repPhotoId:null, updatedAt:1 }
      ];
      t.itineraryOrder = {};
      st.currentTripId = t.id;
      localStorage.setItem('ft_v1', JSON.stringify(st));
      localStorage.setItem('ft_settings_v1', JSON.stringify({mode:'%s', modeChosen:true, deviceId:'verify-v126', allowanceOn:false}));
    }""" % mode

async def clear_toasts(pg):
    try:
        await pg.evaluate("const r=document.getElementById('toastRoot'); if(r) r.innerHTML='';")
    except Exception:
        pass

async def route_external(pg):
    async def nomi(route):
        await route.fulfill(status=200, content_type='application/json', body='[]')
    await pg.route(re.compile(r'nominatim\.openstreetmap\.org'), nomi)

def collect(errs, pg):
    pg.on('console', lambda m: errs.append('console.error: ' + m.text) if m.type == 'error' else None)
    pg.on('pageerror', lambda e: errs.append('pageerror: ' + str(e)))
    pg.on('response', lambda r: errs.append('http ' + str(r.status) + ' ' + r.url) if r.status >= 400 else None)

ROWS_JS = """((code) => {
  const t = FT.Store.currentTrip(); const tk = t.tickets.find(x => x.code === code);
  if (!tk) return { tk: null, rows: [] };
  const rows = t.itinerary.filter(x => x.ticketId === tk.id)
    .map(x => ({ id:x.id, role:x.ticketRole, date:x.date, time:x.time, place:x.place, emoji:x.emoji, updatedAt:x.updatedAt }));
  return { tk: tk, rows: rows, total: t.itinerary.filter(x => x.ticketId === tk.id).length };
})"""

DAY_JS = """((date) => {
  const t = FT.Store.currentTrip();
  return FT.Store.dayItems(t, date).map(x => ({ id:x.id, time:x.time, place:x.place, emoji:x.emoji, ticketRole:x.ticketRole || '', ticketId:x.ticketId || '' }));
})"""

DOM_CARDS_JS = """() => [...document.querySelectorAll('.icards .icard')].map(c => ({
  emoji: (c.querySelector('.drag-handle .dh-emoji') || {}).textContent || '',
  time: (c.querySelector('.time') || {}).textContent || '',
  timeNone: !!c.querySelector('.time.none'),
  place: (c.querySelector('.icard-ttl h3') || {}).textContent || ''
}))"""

async def pick_day(pg, date):
    await pg.click('[data-act="pick-day"][data-date="%s"]' % date)
    await pg.wait_for_timeout(300)

# ============================================================ 어른 폰 390×844 — 티켓 → 일정 출발·도착 자동
async def run_adult(b):
    errs, reqs = [], []
    ctx = await b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2)
    pg = await ctx.new_page()
    collect(errs, pg)
    pg.on('request', lambda r: reqs.append({'url': r.url, 'body': (r.post_data or '') if 'generativelanguage' in r.url else ''}))
    await route_external(pg)
    resp = await pg.goto(BASE, wait_until='networkidle')
    ok('폰: HTTP 200', resp.status == 200, resp.status)
    await pg.evaluate('document.fonts.ready'); await pg.wait_for_timeout(300)
    await pg.evaluate(seed_js('adult'))
    await pg.reload(wait_until='networkidle'); await pg.wait_for_timeout(500)

    # ── 버전·캐시
    sw = await pg.evaluate("fetch('sw.js').then(r => r.text())")
    ok("버전: sw.js 캐시 'family-travel-v1.2.6' · family-travel- 접두사 한정 정리",
       "const CACHE = 'family-travel-v1.2.6'" in sw and "k.startsWith('family-travel-')" in sw and "k !== CACHE" in sw, '')
    fav = await pg.evaluate("""() => [...document.querySelectorAll('link[rel*="icon"]')].map(l => l.getAttribute('href'))""")
    ok('버전: 파비콘 3종 ?v=126 캐시 갱신', len(fav) == 3 and all('?v=126' in x for x in fav), fav)
    photos_js = open(os.path.join(ROOT, 'js', 'photos.js'), encoding='utf-8').read()
    ok('🔒 js/photos.js 에 AI(Gemini) 호출 코드 0줄 (가족 사진은 AI 경로를 지나지 않는다)',
       not re.search(r'generativelanguage|generative-?ai|gemini|FT\.AI|inlineData|extractShopping|parseReceipt|extractTicket', photos_js, re.I), '')

    # ── 왕복 캡처 → 모두 저장하기
    await pg.evaluate("FT.Store.setSettings({geminiKey:'AIza-verify-v126'}); 0")
    state = {'resp': MULTI_RESP}
    async def ai_handler(route):
        body = json.dumps({'candidates': [{'content': {'parts': [{'text': json.dumps(state['resp'], ensure_ascii=False)}]}}]}, ensure_ascii=False)
        await route.fulfill(status=200, content_type='application/json', body=body)
    await pg.route(re.compile(r'generativelanguage\.googleapis\.com'), ai_handler)

    await pg.click('[data-act="open-tickets"]'); await pg.wait_for_timeout(350)
    await pg.click('#tkAdd'); await pg.wait_for_timeout(350)
    hint = await pg.evaluate("() => { const h=document.querySelector('.tk-auto-hint'); return h ? h.textContent.trim() : ''; }")
    ok('티켓 추가 모달: “저장하면 이 날 일정에 출발·도착 두 줄이 자동으로 들어가요” 안내 한 줄', '자동으로 들어가요' in hint and '출발·도착' in hint, hint)
    async with pg.expect_file_chooser() as fc_info:
        await pg.click('#tkCapture')
    fc = await fc_info.value
    await fc.set_files(ICON_PNG)
    for _ in range(50):
        st = await pg.evaluate("""() => ({ n: document.querySelectorAll('#tkMulti .tk-mleg').length, hidden: document.getElementById('tkMulti') ? document.getElementById('tkMulti').hidden : true,
          ai: document.querySelectorAll('.ai-wait').length })""")
        if st['n'] == 2 and st['ai'] == 0 and not st['hidden']:
            break
        await pg.wait_for_timeout(200)
    await clear_toasts(pg)
    await pg.click('#tkSaveAll'); await pg.wait_for_timeout(500)
    toast_after = await pg.evaluate("document.getElementById('toastRoot').innerText.trim()")
    ok('왕복 저장 토스트: “항공·교통 2건을 추가했어요 · 일정에 출발·도착 줄을 넣었어요”', '2건을 추가했어요' in toast_after and '출발·도착' in toast_after, toast_after)

    a = await pg.evaluate(ROWS_JS + "('XX901')")
    b2 = await pg.evaluate(ROWS_JS + "('XX902')")
    ok('① XX901 저장 → 출발 줄(🛫 2027-01-05 08:35 인천공항 T1 · ticketRole dep) + 도착 줄(🛬 2027-01-05 11:05 나리타공항 T3 · ticketRole arr) 2줄 자동',
       a['tk'] and len(a['rows']) == 2
       and a['rows'][0]['role'] == 'dep' and a['rows'][0]['date'] == '2027-01-05' and a['rows'][0]['time'] == '08:35' and a['rows'][0]['place'] == '인천공항 T1' and a['rows'][0]['emoji'] == '🛫'
       and a['rows'][1]['role'] == 'arr' and a['rows'][1]['date'] == '2027-01-05' and a['rows'][1]['time'] == '11:05' and a['rows'][1]['place'] == '나리타공항 T3' and a['rows'][1]['emoji'] == '🛬', a['rows'])
    ok('① XX902 저장 → 출발 줄(🛫 2027-01-12 10:40 나리타공항 T3) + 도착 줄(🛬 2027-01-12 13:30 인천공항 T1) 2줄 자동',
       b2['tk'] and len(b2['rows']) == 2
       and b2['rows'][0]['role'] == 'dep' and b2['rows'][0]['date'] == '2027-01-12' and b2['rows'][0]['time'] == '10:40' and b2['rows'][0]['place'] == '나리타공항 T3' and b2['rows'][0]['emoji'] == '🛫'
       and b2['rows'][1]['role'] == 'arr' and b2['rows'][1]['date'] == '2027-01-12' and b2['rows'][1]['time'] == '13:30' and b2['rows'][1]['place'] == '인천공항 T1' and b2['rows'][1]['emoji'] == '🛬', b2['rows'])
    ok('① 가는 편·오는 편 모두 예약번호 AB12CD 유지 (가상 예약번호)', a['tk']['booking'] == 'AB12CD' and b2['tk']['booking'] == 'AB12CD', [a['tk']['booking'], b2['tk']['booking']])

    d1 = await pg.evaluate(DAY_JS + "('2027-01-05')")
    dl = await pg.evaluate(DAY_JS + "('2027-01-12')")
    ok('① DAY 1(1/5) 시간순 정렬: 08:35 인천공항 T1 → 11:05 나리타공항 T3 → 14:00 호텔 체크인',
       [(x['time'], x['place'], x['emoji']) for x in d1] == [('08:35', '인천공항 T1', '🛫'), ('11:05', '나리타공항 T3', '🛬'), ('14:00', '호텔 체크인', '🏨')],
       [(x['time'], x['place']) for x in d1])
    ok('① 마지막 날(1/12) 시간순 정렬: 10:40 나리타공항 T3 → 13:30 인천공항 T1 → 19:30 저녁 식사',
       [(x['time'], x['place'], x['emoji']) for x in dl] == [('10:40', '나리타공항 T3', '🛫'), ('13:30', '인천공항 T1', '🛬'), ('19:30', '저녁 식사', '🍜')],
       [(x['time'], x['place']) for x in dl])

    # ── 화면 확인 + 스크린샷 (DAY 1 / 마지막 날)
    await pg.evaluate("FT.UI.closeAllSheets(); 0"); await pg.wait_for_timeout(300)
    await pick_day(pg, '2027-01-05')
    cards1 = await pg.evaluate(DOM_CARDS_JS)
    ok('어른 모드 DAY 1 화면: 카드에 🛫 08:35 인천공항 T1 · 🛬 11:05 나리타공항 T3 가 그대로 보인다',
       len(cards1) == 3 and cards1[0]['emoji'] == '🛫' and cards1[0]['time'] == '08:35' and cards1[0]['place'] == '인천공항 T1'
       and cards1[1]['emoji'] == '🛬' and cards1[1]['time'] == '11:05' and cards1[1]['place'] == '나리타공항 T3', cards1)
    await clear_toasts(pg)
    await pg.screenshot(path=os.path.join(OUT, '01-day1-auto-dep-arr.png'))
    await pick_day(pg, '2027-01-12')
    cards2 = await pg.evaluate(DOM_CARDS_JS)
    ok('어른 모드 마지막 날 화면: 카드에 🛫 10:40 나리타공항 T3 · 🛬 13:30 인천공항 T1 이 그대로 보인다',
       len(cards2) == 3 and cards2[0]['emoji'] == '🛫' and cards2[0]['time'] == '10:40' and cards2[0]['place'] == '나리타공항 T3'
       and cards2[1]['emoji'] == '🛬' and cards2[1]['time'] == '13:30' and cards2[1]['place'] == '인천공항 T1', cards2)
    await clear_toasts(pg)
    await pg.screenshot(path=OUT + '/02-lastday-auto-dep-arr.png')

    # ── ② 티켓 수정 → 연결된 일정 2줄 동기 갱신 (중복 0)
    await pg.click('[data-act="open-tickets"]'); await pg.wait_for_timeout(350)
    await pg.click('.tk-card:has-text("XX901") [data-t="edit"]'); await pg.wait_for_timeout(350)
    await pg.fill('#tkDep', '0910'); await pg.fill('#tkArr', '1140')
    await pg.fill('#tkFrom', '인천공항 T2'); await pg.fill('#tkTo', '나리타공항 T2')
    await pg.click('#tkSave'); await pg.wait_for_timeout(450)
    a2 = await pg.evaluate(ROWS_JS + "('XX901')")
    ok('② XX901 수정(출발 09:10 · 도착 11:40 · 인천공항 T2 → 나리타공항 T2) → 연결된 일정 2줄도 함께 갱신 · 중복 0 (2줄 그대로)',
       len(a2['rows']) == 2
       and a2['rows'][0]['role'] == 'dep' and a2['rows'][0]['time'] == '09:10' and a2['rows'][0]['place'] == '인천공항 T2' and a2['rows'][0]['emoji'] == '🛫'
       and a2['rows'][1]['role'] == 'arr' and a2['rows'][1]['time'] == '11:40' and a2['rows'][1]['place'] == '나리타공항 T2' and a2['rows'][1]['emoji'] == '🛬'
       and a2['rows'][0]['id'] == a['rows'][0]['id'] and a2['rows'][1]['id'] == a['rows'][1]['id'], a2['rows'])
    d1b = await pg.evaluate(DAY_JS + "('2027-01-05')")
    ok('② 수정 뒤 DAY 1 은 09:10 인천공항 T2 → 11:40 나리타공항 T2 → 14:00 호텔 체크인 (옛 08:35·11:05 줄 없음)',
       [(x['time'], x['place']) for x in d1b] == [('09:10', '인천공항 T2'), ('11:40', '나리타공항 T2'), ('14:00', '호텔 체크인')],
       [(x['time'], x['place']) for x in d1b])

    # 날짜를 바꾸면 일정도 새 날짜로 이동
    mv = await pg.evaluate("""() => { const t=FT.Store.currentTrip(); const tk=t.tickets.find(x=>x.code==='XX901');
      FT.Store.updateTicket(t, tk.id, {date:'2027-01-06'});
      const d5=FT.Store.dayItems(t,'2027-01-05').map(x=>x.time+' '+x.place);
      const d6=FT.Store.dayItems(t,'2027-01-06').map(x=>x.time+' '+x.place);
      const rows=t.itinerary.filter(x=>x.ticketId===tk.id).map(x=>x.ticketRole+' '+x.date);
      FT.Store.updateTicket(t, tk.id, {date:'2027-01-05'});
      const back5=FT.Store.dayItems(t,'2027-01-05').map(x=>x.time+' '+x.place);
      const back6=FT.Store.dayItems(t,'2027-01-06').map(x=>x.time+' '+x.place);
      return { d5, d6, rows, back5, back6 }; }""")
    ok('② 티켓 날짜를 1/6 으로 바꾸면 일정 2줄도 1/6 으로 이동 · 원래 날짜에서는 사라짐 · 되돌리면 다시 1/5 로',
       mv['d5'] == ['14:00 호텔 체크인'] and mv['d6'] == ['09:10 인천공항 T2', '11:40 나리타공항 T2']
       and mv['rows'] == ['dep 2027-01-06', 'arr 2027-01-06'] and mv['back5'] == ['09:10 인천공항 T2', '11:40 나리타공항 T2', '14:00 호텔 체크인'] and mv['back6'] == [], mv)

    # 두 번 더 동기해도 중복 0 · 같은 줄 유지
    idem = await pg.evaluate("""() => { const t=FT.Store.currentTrip(); const tk=t.tickets.find(x=>x.code==='XX901');
      FT.Store.syncTicketItinerary(t, tk); FT.Store.syncTicketItinerary(t, tk);
      const rows=t.itinerary.filter(x=>x.ticketId===tk.id);
      return { n: rows.length, ids: rows.map(x=>x.id), roles: rows.map(x=>x.ticketRole) }; }""")
    ok('중복 방지: 같은 티켓을 여러 번 동기해도 출발·도착 2줄 그대로 (새 줄 0)', idem['n'] == 2 and idem['roles'] == ['dep', 'arr'] and idem['ids'] == [a['rows'][0]['id'], a['rows'][1]['id']], idem)

    # ── ④ 빈 쪽 처리 · 날짜 기본값 · 기차·버스 이모지 (가상 XX903/XX904)
    edge = await pg.evaluate("""() => { const t=FT.Store.currentTrip();
      const r1=FT.Store.addTicket(t, {kind:'out', cat:'기차', code:'XX903', depTime:'09:00', arrTime:'', from:'서울역', to:''});
      const e1=t.itinerary.filter(x=>x.ticketId===r1.id).map(x=>({role:x.ticketRole,date:x.date,time:x.time,place:x.place,emoji:x.emoji}));
      const r2=FT.Store.addTicket(t, {kind:'via', cat:'버스', code:'XX904', depTime:'', arrTime:'13:00', from:'도쿄역', to:'신주쿠'});
      const e2=t.itinerary.filter(x=>x.ticketId===r2.id).map(x=>({role:x.ticketRole,date:x.date,time:x.time,place:x.place,emoji:x.emoji}));
      const r3=FT.Store.addTicket(t, {kind:'back', cat:'배', code:'XX905', depTime:'20:00', arrTime:'08:00', from:'오사카항', to:'부산항'});
      const e3=t.itinerary.filter(x=>x.ticketId===r3.id).map(x=>({role:x.ticketRole,date:x.date,time:x.time,place:x.place,emoji:x.emoji}));
      FT.Store.deleteTicket(t, r1.id); FT.Store.deleteTicket(t, r2.id); FT.Store.deleteTicket(t, r3.id);
      const left=[r1,r2,r3].reduce((n,r)=>n+t.itinerary.filter(x=>x.ticketId===r.id).length,0);
      return { e1, e2, e3, left, today: FT.Store.dayItems(t,'2027-01-05').map(x=>x.place) }; }""")
    ok('④ 장소 빈 쪽은 만들지 않음 · 날짜 없는 가는 편 기차는 첫날: XX903 → 🚄 서울역 1줄(1/5 09:00)만',
       edge['e1'] == [{'role': 'dep', 'date': '2027-01-05', 'time': '09:00', 'place': '서울역', 'emoji': '🚄'}], edge['e1'])
    e2r = {r['role']: r for r in edge['e2']}
    ok('④ 날짜 없는 경유·이동 버스는 첫날 · 시각 빈 출발 줄은 time \'\'(시간 미정): XX904 → 🚌 도쿄역(시각 미정) + 🚌 신주쿠 13:00 (1/5)',
       len(edge['e2']) == 2 and e2r.get('dep') == {'role': 'dep', 'date': '2027-01-05', 'time': '', 'place': '도쿄역', 'emoji': '🚌'}
       and e2r.get('arr') == {'role': 'arr', 'date': '2027-01-05', 'time': '13:00', 'place': '신주쿠', 'emoji': '🚌'}, edge['e2'])
    e3r = {r['role']: r for r in edge['e3']}
    ok('④ 날짜 없는 오는 편 배는 마지막 날: XX905 → ⛴️ 오사카항 20:00 + ⛴️ 부산항 08:00 (1/12)',
       len(edge['e3']) == 2 and e3r.get('dep') == {'role': 'dep', 'date': '2027-01-12', 'time': '20:00', 'place': '오사카항', 'emoji': '⛴️'}
       and e3r.get('arr') == {'role': 'arr', 'date': '2027-01-12', 'time': '08:00', 'place': '부산항', 'emoji': '⛴️'}, edge['e3'])
    ok('④ 티켓 삭제 → 그 티켓의 자동 일정도 함께 사라짐 (남은 줄 0)', edge['left'] == 0, edge['left'])

    # ── ⑤ 예전에 손으로 넣어 둔 같은 날·같은 시각·같은 장소 줄은 새로 만들지 않고 연결 (가상 XX906)
    adopt = await pg.evaluate("""() => { const t=FT.Store.currentTrip();
      const manual=FT.Store.addItinerary(t, [{date:'2027-01-12', time:'15:00', place:'도쿄역', emoji:'🚉', memo:'손으로 넣은 줄'}])[0];
      const before=t.itinerary.filter(x=>x.date==='2027-01-12' && x.place==='도쿄역').length;
      const r=FT.Store.addTicket(t, {kind:'via', cat:'기차', code:'XX906', date:'2027-01-12', depTime:'15:00', arrTime:'16:02', from:'도쿄역', to:'신주쿠'});
      const rows=t.itinerary.filter(x=>x.ticketId===r.id).map(x=>({id:x.id,role:x.ticketRole,time:x.time,place:x.place,emoji:x.emoji,memo:x.memo}));
      const after=t.itinerary.filter(x=>x.date==='2027-01-12' && x.place==='도쿄역').length;
      FT.Store.deleteTicket(t, r.id);
      const gone=t.itinerary.filter(x=>x.id===manual.id).length;
      return { manualId: manual.id, before, after, rows, gone }; }""")
    ok('⑤ 손으로 넣어 둔 15:00 도쿄역 줄은 새로 만들지 않고 그 줄을 연결(같은 줄 1개 유지 · id 그대로 · emoji 🚄 · memo 유지) + 신주쿠 16:02 도착 줄 추가',
       adopt['before'] == 1 and adopt['after'] == 1 and len(adopt['rows']) == 2
       and adopt['rows'][0]['id'] == adopt['manualId'] and adopt['rows'][0]['role'] == 'dep' and adopt['rows'][0]['emoji'] == '🚄' and adopt['rows'][0]['memo'] == '손으로 넣은 줄'
       and adopt['rows'][1]['role'] == 'arr' and adopt['rows'][1]['time'] == '16:02' and adopt['rows'][1]['place'] == '신주쿠', adopt)
    ok('⑤ 연결된 티켓을 지우면 그 줄까지 함께 삭제', adopt['gone'] == 0, adopt['gone'])

    # ── ③ 티켓 삭제(UI 확인창) → 연결된 일정 2줄 함께 삭제
    await pg.evaluate("FT.UI.closeAllSheets(); 0"); await pg.wait_for_timeout(200)
    await pg.click('[data-act="open-tickets"]'); await pg.wait_for_timeout(350)
    await pg.click('.tk-card:has-text("XX901") [data-t="del"]'); await pg.wait_for_timeout(350)
    confirm_txt = await pg.evaluate("() => { const s=[...document.querySelectorAll('.sheet')].pop(); return s ? s.innerText.replace(/\\s+/g,' ').trim() : ''; }")
    ok('삭제 확인창: 자동으로 들어간 출발·도착 2줄도 함께 지워진다고 안내', 'XX901' in confirm_txt and '출발·도착 2줄도 함께 지워' in confirm_txt, confirm_txt)
    await pg.evaluate("() => { const s=[...document.querySelectorAll('.sheet')].pop(); s.querySelector('[data-r=ok]').click(); }")
    await pg.wait_for_timeout(450)
    after_del = await pg.evaluate("""() => { const t=FT.Store.currentTrip();
      return { tk: !!t.tickets.find(x=>x.code==='XX901'), linked: t.itinerary.filter(x=>x.ticketId===t.tickets.find(x=>x.code==='XX901')?.id).length,
        day5: t.itinerary.filter(x=>x.date==='2027-01-05').map(x=>x.time+' '+x.place),
        tombs: ['%s','%s'].map(id => !!(t.deleted && t.deleted[id])), leftXX902: (() => { const tk=t.tickets.find(x=>x.code==='XX902'); return tk ? t.itinerary.filter(x=>x.ticketId===tk.id).length : -1; })() }; }""" % (a['rows'][0]['id'], a['rows'][1]['id']))
    ok('③ XX901 삭제 → 연결된 일정 2줄 함께 삭제 · 1/5 에는 14:00 호텔 체크인만 남음 · 두 줄 모두 tombstone 표시(다른 기기 동기화에도 삭제 유지)',
       after_del['tk'] is False and after_del['linked'] == 0 and after_del['day5'] == ['14:00 호텔 체크인'] and after_del['tombs'] == [True, True], after_del)
    ok('③ XX902 의 일정 2줄은 그대로 남아 있음 (다른 티켓은 영향 없음)', after_del['leftXX902'] == 2, after_del['leftXX902'])
    # XX902 도 API 로 삭제 → 일정 2줄 삭제 확인
    del2 = await pg.evaluate("""() => { const t=FT.Store.currentTrip(); const tk=t.tickets.find(x=>x.code==='XX902');
      const id0=tk.id; FT.Store.deleteTicket(t, id0);
      return { linked: t.itinerary.filter(x=>x.ticketId===id0).length, day12: t.itinerary.filter(x=>x.date==='2027-01-12').map(x=>x.time+' '+x.place), tickets: t.tickets.length }; }""")
    ok('③ XX902 삭제 → 1/12 의 자동 2줄도 삭제 · 남은 일정은 19:30 저녁 식사만 · 티켓 0건',
       del2['linked'] == 0 and del2['day12'] == ['19:30 저녁 식사'] and del2['tickets'] == 0, del2)

    # ── ⑥ 예전에 저장해 둔 티켓(연결 일정 없음)은 🎫 항공·교통 관리를 열 때 안전하게 채움 (가상 XX907)
    await pg.evaluate("""() => { const t=FT.Store.currentTrip();
      t.tickets.push({ id:'tk-legacy-x', kind:'back', cat:'항공', code:'XX907', date:'', depTime:'17:00', arrTime:'19:00',
        from:'나리타공항 T2', to:'인천공항 T2', booking:'AB12CD', checkinUrl:'', memo:'', updatedAt:1 });
      FT.Store.save('verify'); }""")
    await pg.evaluate("FT.UI.closeAllSheets(); 0"); await pg.wait_for_timeout(200)
    await pg.click('[data-act="open-tickets"]'); await pg.wait_for_timeout(400)
    bf = await pg.evaluate("""() => { const t=FT.Store.currentTrip();
      return t.itinerary.filter(x=>x.ticketId==='tk-legacy-x').map(x=>({role:x.ticketRole,date:x.date,time:x.time,place:x.place,emoji:x.emoji})); }""")
    ok('⑥ 예전에 저장해 둔 티켓(날짜 없음 · 오는 편)은 🎫 항공·교통 관리를 열 때 마지막 날(1/12)에 🛫 17:00 나리타공항 T2 · 🛬 19:00 인천공항 T2 2줄이 채워짐',
       bf == [{'role': 'dep', 'date': '2027-01-12', 'time': '17:00', 'place': '나리타공항 T2', 'emoji': '🛫'},
              {'role': 'arr', 'date': '2027-01-12', 'time': '19:00', 'place': '인천공항 T2', 'emoji': '🛬'}], bf)
    await pg.evaluate("FT.UI.closeAllSheets(); 0"); await pg.wait_for_timeout(200)
    await pg.click('[data-act="open-tickets"]'); await pg.wait_for_timeout(400)
    bf2 = await pg.evaluate("""() => { const t=FT.Store.currentTrip();
      return { n: t.itinerary.filter(x=>x.ticketId==='tk-legacy-x').length, day12: t.itinerary.filter(x=>x.date==='2027-01-12').map(x=>x.time+' '+x.place) }; }""")
    ok('⑥ 관리를 다시 열어도 중복 0 (2줄 그대로) · 1/12 는 17:00 → 19:00 → 19:30 시간순', bf2['n'] == 2 and bf2['day12'] == ['17:00 나리타공항 T2', '19:00 인천공항 T2', '19:30 저녁 식사'], bf2)

    # ── AI 요청: 예약 캡처 1장뿐 (가족 사진 0)
    ai_reqs = [r for r in reqs if 'generativelanguage' in r['url']]
    nimg = 0
    try:
        j = json.loads(ai_reqs[0]['body']); nimg = sum(1 for p in j['contents'][0]['parts'] if 'inlineData' in p)
    except Exception:
        nimg = -1
    ok('🔒 Gemini 요청은 사용자가 누른 예약 캡처 1장(inlineData 1)뿐 · 가족 사진 AI 전송 0', len(ai_reqs) == 1 and nimg == 1, {'reqs': len(ai_reqs), 'nimg': nimg})

    # 실제 개인정보(실제 PNR·편명) 코드 0건 — 테스트는 가상 XX901~XX907 · AB12CD 만
    all_src = ''
    for dirpath, _, files in os.walk(ROOT):
        if '.git' in dirpath:
            continue
        for fn in files:
            if fn in ('verify_v126.py', 'verify_v125.py'):
                continue
            if fn.endswith(('.js', '.css', '.html', '.json', '.md', '.py')):
                try:
                    all_src += open(os.path.join(dirpath, fn), encoding='utf-8', errors='ignore').read()
                except Exception:
                    pass
    banned_codes = ['I8L' + '7JY', '7C' + '1187', '7C' + '1182']
    ok('🔒 실제 예약번호·실제 편명 코드/저장소 0건 (테스트는 가상 XX901·XX902·AB12CD 만)',
       all(c not in all_src for c in banned_codes), '')

    ok('어른 폰: 콘솔 오류 · pageerror · 4xx/5xx 0', len(errs) == 0, errs[:4])
    await ctx.close()

# ============================================================ 아이 모드 패드 1024 — 자동 줄이 그대로 보임
async def run_kid(b):
    errs = []
    ctx = await b.new_context(viewport={'width': 1024, 'height': 768}, device_scale_factor=1)
    pg = await ctx.new_page()
    collect(errs, pg); await route_external(pg)
    await pg.goto(BASE, wait_until='networkidle'); await pg.evaluate('document.fonts.ready')
    await pg.evaluate(seed_js('kid')); await pg.reload(wait_until='networkidle'); await pg.wait_for_timeout(500)
    # 티켓 2건을 API 로 저장 → 자동 일정 2+2줄 (capture 없이 Store 경로 그대로)
    await pg.evaluate("""() => { const t=FT.Store.currentTrip();
      FT.Store.addTicket(t, {kind:'out', cat:'항공', code:'XX921', date:'2027-01-05', depTime:'08:35', arrTime:'11:05', from:'인천공항 T1', to:'나리타공항 T3', booking:'AB12CD'});
      FT.Store.addTicket(t, {kind:'back', cat:'항공', code:'XX922', date:'2027-01-12', depTime:'10:40', arrTime:'13:30', from:'나리타공항 T3', to:'인천공항 T1', booking:'AB12CD'});
      FT.App.render(); }""")
    await pg.wait_for_timeout(400)
    await pg.click('[data-act="kid-day"][data-date="2027-01-05"]'); await pg.wait_for_timeout(300)
    k1 = await pg.evaluate("""() => { const t=FT.Store.currentTrip(); const items=FT.Store.dayItems(t,'2027-01-05'); const idx=+(document.getElementById('kv11Stage')||{getAttribute:()=>0}).getAttribute('data-index') || 0;
      const c=document.querySelector('.kv11-card'); return { count: items.length, idx: idx, aria: c ? c.getAttribute('aria-label') : '', txt: c ? c.innerText.replace(/\\s+/g,' ').trim() : '' }; }""")
    # 첫 카드 = 08:35 인천공항 T1 (시간순), 다음 카드 = 11:05 나리타공항 T3
    await pg.click('.kv11-arrow.next'); await pg.wait_for_timeout(250)
    k2 = await pg.evaluate("""() => { const c=document.querySelector('.kv11-card'); const t=document.querySelector('.kc-time'); const e=document.querySelector('.kc-emoji'); const h=document.querySelector('.kc-head h3');
      return { aria: c ? c.getAttribute('aria-label') : '', time: t ? t.textContent.trim() : '', emoji: e ? e.textContent.trim() : '', title: h ? h.textContent.replace(/\\s+/g,' ').trim() : '' }; }""")
    ok('아이 모드 1024 (1/5): 자동 줄이 아이 일정 카드로 그대로 — 첫 카드 08:35 인천공항 T1 · 다음 카드 11:05 🛬 나리타공항 T3',
       k1['count'] == 3 and '08:35' in k1['txt'] and '🛫' in k1['txt'] and '인천공항 T1' in k1['aria'] and k2['aria'] == '나리타공항 T3' and k2['time'] == '11:05' and k2['emoji'] == '🛬' and k2['title'] == '🛬 나리타공항 T3',
       {'k1': k1, 'k2': k2})
    await pg.click('[data-act="kid-day"][data-date="2027-01-12"]'); await pg.wait_for_timeout(300)
    k3 = await pg.evaluate("""() => { const c=document.querySelector('.kv11-card'); const t=document.querySelector('.kc-time'); const e=document.querySelector('.kc-emoji');
      return { aria: c ? c.getAttribute('aria-label') : '', time: t ? t.textContent.trim() : '', emoji: e ? e.textContent.trim() : '' }; }""")
    ok('아이 모드 1024 (1/12): 첫 카드 10:40 🛫 나리타공항 T3', k3['aria'] == '나리타공항 T3' and k3['time'] == '10:40' and k3['emoji'] == '🛫', k3)
    ok('아이 모드 1024: 콘솔 오류 · pageerror · 4xx/5xx 0', len(errs) == 0, errs[:4])
    await ctx.close()

# ============================================================ 어른용 PDF — 자동 줄이 타임라인에 그대로
async def run_pdf(b):
    errs = []
    ctx = await b.new_context(viewport={'width': 900, 'height': 1200}, device_scale_factor=1)
    pg = await ctx.new_page()
    collect(errs, pg); await route_external(pg)
    await pg.goto(BASE, wait_until='networkidle'); await pg.evaluate('document.fonts.ready')
    await pg.evaluate(seed_js('adult')); await pg.reload(wait_until='networkidle'); await pg.wait_for_timeout(500)
    await pg.evaluate("""() => { const t=FT.Store.currentTrip();
      FT.Store.addTicket(t, {kind:'out', cat:'항공', code:'XX931', date:'2027-01-05', depTime:'08:35', arrTime:'11:05', from:'인천공항 T1', to:'나리타공항 T3', booking:'AB12CD'});
      FT.Store.addTicket(t, {kind:'back', cat:'항공', code:'XX932', date:'2027-01-12', depTime:'10:40', arrTime:'13:30', from:'나리타공항 T3', to:'인천공항 T1', booking:'AB12CD'});
      window.print = () => {}; FT.App.render(); }""")
    await pg.wait_for_timeout(300)
    await pg.evaluate("FT.PDF.openPreview('adult')"); await pg.wait_for_timeout(1500)
    pdf = await pg.evaluate("""() => { const r=document.getElementById('printRoot');
      const rows=[...r.querySelectorAll('.pdf-tl-item')].map(x => ({ time:x.querySelector('.pdf-tl-time').textContent.trim(), ico:x.querySelector('.pdf-tl-ico').textContent.trim(), place:x.querySelector('.pdf-tl-txt b').textContent.trim() }));
      return { rows: rows, n: r.querySelectorAll('.pdf-page').length }; }""")
    rws = pdf['rows']
    ok('어른용 PDF 타임라인: 🛫 08:35 인천공항 T1 · 🛬 11:05 나리타공항 T3 (1/5) 와 🛫 10:40 나리타공항 T3 · 🛬 13:30 인천공항 T1 (1/12) 이 그대로 들어감',
       {'time': '08:35', 'ico': '🛫', 'place': '인천공항 T1'} in rws and {'time': '11:05', 'ico': '🛬', 'place': '나리타공항 T3'} in rws
       and {'time': '10:40', 'ico': '🛫', 'place': '나리타공항 T3'} in rws and {'time': '13:30', 'ico': '🛬', 'place': '인천공항 T1'} in rws,
       [x for x in rws if '공항' in x['place']][:6])
    await pg.evaluate("FT.PDF.close(); 0"); await pg.wait_for_timeout(200)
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
    async with async_playwright() as p:
        env = dict(os.environ)
        libp = '/workspace/.local/browserlibs'
        if os.path.isdir(libp):
            env['LD_LIBRARY_PATH'] = libp + ((':' + env['LD_LIBRARY_PATH']) if env.get('LD_LIBRARY_PATH') else '')
        b = await p.chromium.launch(args=['--force-color-profile=srgb'], env=env)
        await run_adult(b)
        await run_kid(b)
        await run_pdf(b)
        await b.close()
    good = sum(1 for r in results if r[0])
    print('\n=== RESULT %d / %d PASS ===' % (good, len(results)), flush=True)
    fails = [r for r in results if not r[0]]
    for r in fails:
        print('FAILED:', r[1], '—', r[2], flush=True)
    sys.exit(0 if not fails else 1)

if __name__ == '__main__':
    asyncio.run(main())
