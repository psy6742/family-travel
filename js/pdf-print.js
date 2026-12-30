/* ============================================================
   pdf-print.js — 🖨️ PDF 만들기 (v1.2.3 · v1.2.4 · v1.2.5 · v1.2.7)
   · 설정 → 🖨️ PDF 만들기 → 선택 시트(어른용 책자 / 아이용 일기장 / 아이용 1장 요약판) → 만들기 전 설정 시트
   · v1.2.7 만들기 전 설정(기기 localStorage 'ft_pdf_prefs_v1' 에만 저장 · 내보내기·드라이브 동기화·AI 전송 0):
       - 🧒 아이 이름 칸: 넣으면 '아이의 생각' 제목이 '○○의 생각'(예: 민수의 생각) · 비우면 '아이의 생각'
         (아이용 일기장·1장 요약판 · 어른용 날짜별 PDF 의 생각 칸 모두 같은 제목)
       - 📷 대표 사진 고르기(1장 요약판): 여행 전체 사진 썸네일에서 최대 4장 직접 체크(0~4장 · 5장째는 안내하고 막음)
       - 📷 날짜별 사진 고르기(아이용 일기장 · 어른용 책자): 날짜 아코디언마다 그날 사진 중 최대 4장 직접 체크(0~4장)
       - 고르지 않은 날/요약판은 기존 자동 선택(summaryPhotos(t,4) · collectDayPhotos) 그대로
   · 인쇄 / PDF 저장은 window.print() + @page A4 · 순백색(#FFFFFF) 바탕 인쇄 전용 뷰
   · 용돈 · 추억 지도는 빠지고, 동선 지도는 알록달록한 OpenStreetMap 타일 + 번호 핀(①→②→③→④)
   · 어른용 책자 (v1.2.4): 첫 장 요약(총 경비 + 분류별 합계 · 숙소 · 항공 · 전체 여정 날짜 칩) + 날짜별 1장
       (DAY N 타임라인 & 사진 4컷 + 💰 그날의 경비 내역 · 🗺️ 그날의 동선 지도 · 🧒 아이의 생각(이름을 넣으면 ○○의 생각)
        → 아이 글이 없는 날은 🛍️ 쇼핑 대신 경비·지도 2칸이 가로를 꽉 채운다 · 그날 산 쇼핑 완전 삭제)
   · 아이용 일기장 (v1.2.4 · v1.2.5): 날짜별 1장 (제목 배너 + 어른용 틀과 같은 2단 상단: 그날 갔던 곳 | 대표 사진 4컷
       + 하단 50:50: 왼쪽 🗺️ 그날의 일정 경로 지도 · 오른쪽 📝 아이의 생각(이름을 넣으면 ○○의 생각)
       + 맨 아래 얇은 한 줄 💰 내 용돈으로 산 것 — allowanceOn 이 켜져 있고 그날 쓴 돈이 있을 때만)
   · v1.2.5: 어른용·아이용 날짜별 타임라인 통일(시간 + 이모지 + 장소명 세로 1줄 · 긴 이름 줄바꿈)
       · 시간이 비어 있는 일정은 '시간 미정' 문구 없이 시간 칸을 비우고 장소 이름만 (어른·아이·요약판 전수)
   · 아이용 1장 요약판 (v1.2.4): 순백색 A4 딱 1장 — 제목(여행 기록 요약) · 여행 기간 · 인원 · 대표 사진 2~4컷 ·
       날짜별로 간 곳 · 아이의 생각(이름을 넣으면 ○○의 생각) 모음 · 비용·금액·경비·환율·용돈·결제 정보는 0
   · 외부 유료 API 0 · 가족 사진 AI 전송 0 (이 파일에는 AI 호출이 한 줄도 없다)
   · 사진은 이 기기에 있는 썸네일(IndexedDB 메모리 캐시)과 예시 여행 그림 엽서만 쓴다
   ============================================================ */
(function (FT) {
  'use strict';
  const S = FT.Store;
  const esc = S.esc;

  const CIRCLED = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩', '⑪', '⑫', '⑬', '⑭', '⑮', '⑯', '⑰', '⑱', '⑲', '⑳'];
  function circled(n) { return CIRCLED[n - 1] || (n + '.'); }
  function photoSrc(p) {
    if (!p) return '';
    if (p.demo && p.src) return p.src;
    return (FT.Photos && FT.Photos.peekThumb) ? (FT.Photos.peekThumb(p.id) || '') : '';
  }
  function longKo(iso) {
    const d = S.parseIso(iso);
    if (!d) return String(iso || '');
    return (d.getUTCMonth() + 1) + '월 ' + d.getUTCDate() + '일 ' + S.weekdayOf(iso) + '요일';
  }
  function dayLabelOf(t, day) { return (t.dayLabels && t.dayLabels[day]) || S.dayLabel(t, day) || ''; }
  function dayItemsOf(t, day) { return S.dayItems(t, day).filter((it) => it && it.date === day); }

  /* ---------------------------------------------------------- v1.2.7 만들기 전 설정 (기기 localStorage 전용)
     · 아이 이름과 고른 사진 id 만 이 기기의 'ft_pdf_prefs_v1' 에 둔다 — 내보내기·드라이브 동기화·AI 전송에는 절대 싣지 않는다
     · sel[tripId].summary: 없음(null) = 자동 summaryPhotos(t,4) · 배열 = 직접 고른 사진 id(0~4장)
     · sel[tripId].days[날짜]: 없음(null) = 자동 그날 4컷 · 배열 = 직접 고른 사진 id(0~4장) */
  const PREF_KEY = 'ft_pdf_prefs_v1';
  const MAX_PICK = 4;
  let prefsCache = null;
  function loadPrefs() {
    if (prefsCache) return prefsCache;
    let o = {};
    try { o = JSON.parse(localStorage.getItem(PREF_KEY) || '{}') || {}; } catch (e) { o = {}; }
    prefsCache = {
      childName: String(o.childName || '').trim().slice(0, 12),
      sel: (o.sel && typeof o.sel === 'object' && !Array.isArray(o.sel)) ? o.sel : {}
    };
    return prefsCache;
  }
  function savePrefs() {
    try { localStorage.setItem(PREF_KEY, JSON.stringify(prefsCache)); } catch (e) { /* 저장 못 해도 인쇄는 그대로 동작 */ }
  }
  function getChildName() { return loadPrefs().childName; }
  function setChildName(v) {
    const p = loadPrefs();
    p.childName = String(v == null ? '' : v).trim().slice(0, 12);
    savePrefs();
    return p.childName;
  }
  function thoughtTitle(name) {
    const n = String(name == null ? getChildName() : name).trim();
    return n ? n + '의 생각' : '아이의 생각';
  }
  function storedSummarySel(t) {
    const tr = loadPrefs().sel[t.id];
    return (tr && Array.isArray(tr.summary)) ? tr.summary.filter((x) => typeof x === 'string').slice(0, MAX_PICK) : null;
  }
  function storedDaySel(t, day) {
    const tr = loadPrefs().sel[t.id];
    return (tr && tr.days && Array.isArray(tr.days[day])) ? tr.days[day].filter((x) => typeof x === 'string').slice(0, MAX_PICK) : null;
  }
  function writeSummarySel(t, ids) {
    const p = loadPrefs();
    const tr = p.sel[t.id] || (p.sel[t.id] = {});
    if (ids === null) delete tr.summary; else tr.summary = ids.slice(0, MAX_PICK);
    savePrefs();
  }
  function writeDaySel(t, day, ids) {
    const p = loadPrefs();
    const tr = p.sel[t.id] || (p.sel[t.id] = {});
    const days = tr.days || (tr.days = {});
    if (ids === null) delete days[day]; else days[day] = ids.slice(0, MAX_PICK);
    savePrefs();
  }

  function placeEmoji(it) {
    if (it && it.emoji) return it.emoji;
    const p = String((it && it.place) || '');
    const map = [
      [/공항|나리타|인천공항/, '✈️'], [/호텔|숙소/, '🏨'], [/디즈니|캐슬/, '🏰'], [/퍼레이드/, '🎠'], [/불꽃/, '🎆'],
      [/수족관|아쿠아/, '🐬'], [/시장/, '🛍️'], [/사원|센소지|절|신사|아사쿠사/, '⛩️'], [/공원/, '🌳'],
      [/타워/, '🗼'], [/박물관/, '🏛️'], [/쇼핑|백화점|긴자/, '🛍️'], [/포켓몬/, '⚡'], [/라멘|우동|소바/, '🍜'],
      [/지하철|스카이라이너|모노레일|전철|기차|브리지/, '🚃'], [/캐릭터/, '🎁'], [/브리지|바다|해변/, '🌊']
    ];
    for (const [re, e] of map) { if (re.test(p)) return e; }
    return '📍';
  }
  function expEmoji(e) {
    const custom = S.firstGrapheme((e && e.emoji) || '');
    if (custom) return custom;
    const map = { '식비': '🍙', '교통': '🚃', '숙소': '🏨', '입장료': '🎟️', '쇼핑': '🛍️', '기타': '🧾' };
    return map[e && e.cat] || '🧾';
  }

  /* ---------------------------------------------------------- 사진 4컷 */
  function collectDayPhotos(t, day) {
    const items = dayItemsOf(t, day);
    const out = [], seen = {};
    function push(p, it) {
      if (out.length >= 4 || !p || seen[p.id]) return;
      const src = photoSrc(p);
      if (!src) return;
      seen[p.id] = 1;
      out.push({ id: p.id, src: src, caption: it.place || '' });
    }
    items.forEach((it) => {
      const ps = (it.photoIds || []).map((id) => t.photos[id]).filter(Boolean);
      if (!ps.length) return;
      const rep = ps.find((p) => p.id === it.repPhotoId) || ps[0];
      push(rep, it);
    });
    items.forEach((it) => { (it.photoIds || []).forEach((id) => push(t.photos[id], it)); });
    return out;
  }
  /* v1.2.7 — 날짜별 사진 고르기: 그날 일정 사진 전부(썸네일 있는 것만) · 자동 선택 · 직접 고른 사진 해석 */
  function dayCandidates(t, day) {
    const out = [], seen = {};
    dayItemsOf(t, day).forEach((it) => {
      (it.photoIds || []).forEach((id) => {
        if (seen[id]) return;
        const p = t.photos && t.photos[id];
        const src = photoSrc(p);
        if (!src) return;
        seen[id] = 1;
        out.push({ id: id, src: src, caption: it.place || '', day: day });
      });
    });
    return out;
  }
  /* 여행 전체 기간(날짜가 있는 일정) 사진 전부 — 1장 요약판 대표 사진 고르기 후보 */
  function allTripPhotos(t) {
    const out = [], seen = {};
    (t.days || []).forEach((day) => {
      dayCandidates(t, day).forEach((c) => {
        if (seen[c.id]) return;
        seen[c.id] = 1;
        out.push(c);
      });
    });
    return out;
  }
  function selPhotos(selIds, candidates, max) {
    const byId = {};
    candidates.forEach((c) => { byId[c.id] = c; });
    const out = [], seen = {};
    (selIds || []).forEach((id) => {
      const c = byId[id];
      if (!c || seen[id] || out.length >= max) return;
      seen[id] = 1;
      out.push(c);
    });
    return out;
  }
  /* v1.2.7 — 아이용 1장 요약판 사진: 직접 고른 사진이 있으면 그 사진(0~4장) · 없으면 기존 자동 summaryPhotos(t,4) */
  function resolveSummaryPhotos(t) {
    const sel = storedSummarySel(t);
    if (sel === null) return summaryPhotos(t, MAX_PICK);
    return selPhotos(sel, allTripPhotos(t), MAX_PICK);
  }
  /* v1.2.7 — 날짜별 PDF 사진: 그날 직접 고른 사진(0~4장, custom=true) · 고르지 않은 날은 기존 자동 4컷 */
  function resolveDayPhotos(t, day) {
    const sel = storedDaySel(t, day);
    if (sel === null) return { photos: collectDayPhotos(t, day), custom: false };
    return { photos: selPhotos(sel, dayCandidates(t, day), MAX_PICK), custom: true };
  }
  function polaroidsHTML(photos, custom) {
    let h = '';
    if (custom) {
      /* 직접 고른 사진: 고른 장수 그대로(빈 자리표 없음) · 0장이면 안내 한 줄 */
      if (!photos.length) return '<div class="pdf-none-sm pdf-picked-none">이 날은 고른 사진이 없어요</div>';
      photos.slice(0, 4).forEach((ph) => {
        h += '<figure class="pdf-pola"><div class="pdf-pola-img"><img src="' + esc(ph.src) + '" alt=""></div>' +
          '<figcaption>' + esc(ph.caption) + '</figcaption></figure>';
      });
      return '<div class="pdf-photos4 pick n' + Math.min(4, photos.length) + '">' + h + '</div>';
    }
    for (let i = 0; i < 4; i++) {
      const ph = photos[i];
      if (ph) {
        h += '<figure class="pdf-pola"><div class="pdf-pola-img"><img src="' + esc(ph.src) + '" alt=""></div>' +
          '<figcaption>' + esc(ph.caption) + '</figcaption></figure>';
      } else {
        h += '<figure class="pdf-pola empty"><div class="pdf-pola-img"><span>📷</span></div><figcaption>사진</figcaption></figure>';
      }
    }
    return '<div class="pdf-photos4">' + h + '</div>';
  }

  /* ---------------------------------------------------------- 정적 OSM 지도 (번호 핀 + 점선 동선) */
  function project(lat, lng, z) {
    const n = Math.pow(2, z) * 256;
    const x = (lng + 180) / 360 * n;
    const s = Math.sin(lat * Math.PI / 180);
    const y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n;
    return { x: x, y: y };
  }
  /* travel-map.js 와 같은 숙소 동선 규칙: 첫날 일정→숙소 · 중간날 숙소→일정→숙소 · 마지막날 숙소→일정 */
  function dayPins(t, day) {
    const items = dayItemsOf(t, day);
    const days = t.days || [];
    const idx = days.indexOf(day);
    const first = idx <= 0, last = idx === days.length - 1;
    const stay = S.stayForDate(t, day);
    const stayCoord = (stay && stay.lat != null && stay.lng != null) ? { lat: Number(stay.lat), lng: Number(stay.lng) } : null;
    const pins = [], chain = [];
    let sp = null;
    if (stay && stayCoord) {
      sp = { kind: 'stay', num: null, short: stay.name || '숙소', coord: stayCoord };
      pins.push(sp);
      if (!first) chain.push(sp);
    }
    items.forEach((it, i) => {
      let c = (it.lat != null && it.lng != null) ? { lat: Number(it.lat), lng: Number(it.lng) } : null;
      if (!c && stayCoord && (String(it.emoji || '').indexOf('🏨') >= 0 || String(it.place || '').indexOf('숙소') >= 0)) c = stayCoord;
      const p = { kind: 'item', num: i + 1, short: it.place || '', coord: c };
      pins.push(p); chain.push(p);
    });
    if (sp && !last) chain.push(sp);
    return { pins: pins, chain: chain, items: items };
  }
  function shortLabel(v, max) {
    const s = String(v || '').trim();
    const n = max || 7;
    return s.length > n ? s.slice(0, n) + '…' : s;
  }
  function drawMap(el, t, day, kind) {
    const W = el.offsetWidth || (kind === 'kid' ? 300 : 220);
    const H = el.offsetHeight || (kind === 'kid' ? 250 : 150);
    const data = dayPins(t, day);
    const located = data.pins.filter((p) => p.coord);
    if (!located.length) {
      el.classList.add('pdf-map-empty');
      el.innerHTML = '<div class="pdf-map-none"><span>📍</span>위치를 찾은 곳이 없어요</div>';
      return;
    }
    const lats = located.map((p) => p.coord.lat), lngs = located.map((p) => p.coord.lng);
    const latMax = Math.min(85, Math.max.apply(null, lats)), latMin = Math.max(-85, Math.min.apply(null, lats));
    const lngMin = Math.min.apply(null, lngs), lngMax = Math.max.apply(null, lngs);
    const padX = kind === 'kid' ? 34 : 20, padY = kind === 'kid' ? 44 : 26;
    let z = 16, left = 0, top = 0, tiles = 1;
    for (; z >= 3; z--) {
      const a = project(latMax, lngMin, z), b = project(latMin, lngMax, z);
      const w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y);
      if (w <= Math.max(10, W - padX * 2) && h <= Math.max(10, H - padY * 2)) break;
    }
    if (z < 3) z = 3;
    for (; z >= 3; z--) {
      const a = project(latMax, lngMin, z), b = project(latMin, lngMax, z);
      const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
      left = cx - W / 2; top = cy - H / 2;
      const x0 = Math.floor(left / 256), x1 = Math.floor((left + W) / 256);
      const y0 = Math.floor(top / 256), y1 = Math.floor((top + H) / 256);
      tiles = (x1 - x0 + 1) * (y1 - y0 + 1);
      if (tiles <= 12) break;
    }
    const maxTile = Math.pow(2, z) - 1;
    const x0 = Math.max(0, Math.floor(left / 256)), x1 = Math.min(maxTile, Math.floor((left + W) / 256));
    const y0 = Math.max(0, Math.floor(top / 256)), y1 = Math.min(maxTile, Math.floor((top + H) / 256));
    let html = '<div class="pdf-tiles">';
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const src = 'https://tile.openstreetmap.org/' + z + '/' + tx + '/' + ty + '.png';
        html += '<img class="pdf-tile" src="' + src + '" alt="" draggable="false" style="left:' + (tx * 256 - left).toFixed(1) + 'px;top:' + (ty * 256 - top).toFixed(1) + 'px">';
      }
    }
    html += '</div>';
    const toXY = (coord) => { const q = project(coord.lat, coord.lng, z); return [q.x - left, q.y - top]; };
    const pts = data.chain.filter((p) => p.coord).map((p) => toXY(p.coord));
    let svg = '<svg class="pdf-map-svg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" aria-hidden="true">';
    if (pts.length > 1) {
      const d = pts.map((p) => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ');
      svg += '<polyline points="' + d + '" fill="none" stroke="#FFFFFF" stroke-width="7" stroke-opacity=".85" stroke-linejoin="round" stroke-linecap="round"/>' +
        '<polyline points="' + d + '" fill="none" stroke="#C25A3D" stroke-width="3" stroke-dasharray="2 7" stroke-linejoin="round" stroke-linecap="round"/>';
    }
    svg += '</svg>';
    html += svg;
    // 핀 위치: 같은 자리에 겹치는 핀들은 살짝 둘레로 퍼뜨려 번호가 모두 보이게 한다
    const usedXY = [];
    located.forEach((p) => {
      const base = toXY(p.coord);
      let xy = [base[0], base[1]], tries = 0;
      while (tries < 24 && usedXY.some((u) => Math.hypot(u[0] - xy[0], u[1] - xy[1]) < 17)) {
        const ang = (Math.PI * 2 / 8) * ((tries % 8) + 1);
        const rad = 15 + Math.floor(tries / 8) * 9;
        xy = [base[0] + Math.cos(ang) * rad, base[1] + Math.sin(ang) * rad];
        tries++;
      }
      usedXY.push(xy);
      p._xy = xy;
    });
    // 라벨은 서로 겹치거나 지도 밖으로 나가면 생략한다 (번호·목록으로 알 수 있다)
    const placedRects = [];
    const fs = kind === 'kid' ? 9 : 8.5;
    located.forEach((p) => {
      const xy = p._xy;
      html += '<div class="pdf-pin ' + (p.kind === 'stay' ? 'stay' : 'item') + '" style="left:' + xy[0].toFixed(1) + 'px;top:' + xy[1].toFixed(1) + 'px">' +
        '<span class="pdf-pin-dot">' + (p.kind === 'stay' ? '🏨' : esc(String(p.num))) + '</span>';
      const lb = shortLabel(p.short, kind === 'kid' ? 9 : 7);
      const w = Math.min(130, lb.length * fs * 0.98 + 10);
      const rect = [xy[0] - w / 2, xy[1] + 11, xy[0] + w / 2, xy[1] + 24];
      const inBox = rect[0] >= 2 && rect[2] <= W - 2 && rect[1] >= 0 && rect[3] <= H - 2;
      const hit = placedRects.some((r) => !(rect[2] < r[0] || rect[0] > r[2] || rect[3] < r[1] || rect[1] > r[3]));
      if (inBox && !hit) {
        placedRects.push(rect);
        html += '<span class="pdf-pin-lb">' + esc(lb) + '</span>';
      }
      html += '</div>';
    });
    html += '<div class="pdf-map-credit">© OpenStreetMap contributors</div>';
    el.classList.remove('pdf-map-empty');
    el.innerHTML = html;
  }
  function drawAllMaps(root, t) {
    root.querySelectorAll('.pdf-map[data-day]').forEach((el) => {
      drawMap(el, t, el.getAttribute('data-day'), el.getAttribute('data-kind') || 'adult');
    });
  }

  /* ---------------------------------------------------------- 공통 조각 */
  function footerHTML(left, right) {
    return '<footer class="pdf-foot"><span>' + esc(left) + '</span><span>' + esc(right) + '</span></footer>';
  }
  function totalsText(list) {
    if (!list || !list.length) return '0';
    return list.map((x) => S.curSym(x.cur) + S.fmtNum(x.total)).join(' · ');
  }
  function stayPeriod(st) { return S.stayPeriodLabel ? S.stayPeriodLabel(st) : ''; }
  function ticketLines(t) {
    const list = (FT.Tickets && FT.Tickets.sortedTickets) ? FT.Tickets.sortedTickets(t) : ((t.tickets || []).slice());
    return list;
  }

  /* ---------------------------------------------------------- 어른용: 첫 장 요약 */
  /* v1.2.4 — 분류별 합계 (분류별 합계 금액만 · 개별 상세 내역 없음 · 건수와 원화/외화는 통화별로 나누어 표시) */
  function catTotalsHTML(t) {
    const cats = [];
    (t.expenseCats || []).forEach((c) => { if (c && cats.indexOf(c) < 0) cats.push(c); });
    (t.expenses || []).forEach((e) => { if (e && e.cat && cats.indexOf(e.cat) < 0) cats.push(e.cat); });
    const fallbackIco = { '식비': '🍙', '교통': '🚃', '숙소': '🏨', '입장료': '🎟️', '쇼핑': '🛍️', '기타': '🧾' };
    const cards = cats.map((c) => {
      const list = (t.expenses || []).filter((e) => e.cat === c);
      if (!list.length) return '';
      const tot = S.totalsByCur(t, list);
      const ico = fallbackIco[c] || '🧾';
      return '<div class="pdf-cat">' +
          '<div class="pdf-cat-top"><span class="pdf-cat-ico">' + ico + '</span><b>' + esc(c) + '</b><em class="pdf-cat-cnt">' + list.length + '건</em></div>' +
          '<div class="pdf-cat-amts">' + tot.map((x) => '<span><i>' + esc(S.curName(x.cur)) + '</i><b>' + esc(S.curSym(x.cur)) + S.fmtNum(x.total) + '</b></span>').join('') + '</div>' +
        '</div>';
    }).filter(Boolean).join('');
    if (!cards) return '';
    return '<section class="pdf-catsum">' +
        '<div class="pdf-sec-head"><h2>📊 분류별 합계</h2><span>분류별 합계만 · 건수 · 원화/외화 구분</span></div>' +
        '<div class="pdf-cat-grid">' + cards + '</div>' +
      '</section>';
  }
  function adultSummaryPage(t) {
    const days = t.days || [];
    const totals = S.totalsByCur(t);
    const nPlaces = t.itinerary.filter((it) => !S.isUndecided(it)).length;
    const costHTML = totals.length
      ? '<div class="pdf-cost-main">' + totals.map((x) => '<span><b>' + esc(S.curSym(x.cur)) + S.fmtNum(x.total) + '</b></span>').join('') + '</div>' +
        '<div class="pdf-cost-sub">' + totals.map((x) => esc(S.curName(x.cur)) + ' ' + x.count + '건').join(' · ') + '</div>'
      : '<div class="pdf-cost-sub">아직 적은 경비가 없어요</div>';
    const stayHTML = (t.stays || []).length
      ? (t.stays || []).map((st) => '<div class="pdf-stay"><span class="pdf-stay-ico">🏨</span><div><b>' + esc(st.name) + '</b>' +
          '<small>' + esc(stayPeriod(st)) + (st.address ? ' · ' + esc(st.address) : '') + '</small></div></div>').join('')
      : '<div class="pdf-none-sm">등록한 숙소가 없어요</div>';
    const tks = ticketLines(t);
    const airHTML = tks.length
      ? tks.map((tk) => {
          const k = FT.Tickets ? FT.Tickets.kindOf(tk.kind) : { ico: '🎫', label: '' };
          const tr = [tk.depTime, tk.from].filter(Boolean).join(' ');
          const ar = [tk.arrTime, tk.to].filter(Boolean).join(' ');
          return '<div class="pdf-tk"><span class="pdf-tk-k">' + k.ico + ' ' + esc(k.label) + '</span>' +
            '<b>' + esc(tk.code || '') + '</b>' +
            '<small>' + esc([tr, ar].filter(Boolean).join(' → ')) + (tk.booking ? ' · 예약 ' + esc(tk.booking) : '') + '</small></div>';
        }).join('')
      : '<div class="pdf-none-sm">등록한 항공·교통이 없어요</div>';
    const chips = days.map((d, i) => '<div class="pdf-chip"><b>DAY ' + (i + 1) + '</b><span>' + esc(S.dateWithWeek(d)) + '</span>' +
      (dayLabelOf(t, d) ? '<em>' + esc(dayLabelOf(t, d)) + '</em>' : '') + '</div>').join('');
    const overview = days.map((d, i) => {
      const items = dayItemsOf(t, d);
      const places = items.map((it) => it.place).filter(Boolean);
      return '<div class="pdf-ov">' +
        '<div class="pdf-ov-l"><b>DAY ' + (i + 1) + '</b><span>' + esc(S.dateWithWeek(d)) + (dayLabelOf(t, d) ? ' · ' + esc(dayLabelOf(t, d)) : '') + '</span></div>' +
        '<div class="pdf-ov-r"><b>' + items.length + '곳</b><span>' + esc(places.length ? places.join(' · ') : '이 날 일정이 아직 없어요') + '</span></div>' +
      '</div>';
    }).join('');
    return '<section class="pdf-page pdf-adult-summary">' +
      '<header class="pdf-cover">' +
        '<div class="pdf-cover-tag">우리 가족 여행 기록 · 어른용 책자</div>' +
        '<h1>' + esc(t.title) + '</h1>' +
        '<div class="pdf-cover-meta">' + esc(S.rangeLabel(t)) + (t.people ? ' · ' + esc(t.people) : '') + '</div>' +
      '</header>' +
      '<div class="pdf-sum3">' +
        '<section class="pdf-sumcard"><h3>💰 총 경비</h3>' + costHTML + '</section>' +
        '<section class="pdf-sumcard"><h3>🏨 숙소</h3>' + stayHTML + '</section>' +
        '<section class="pdf-sumcard"><h3>🎫 항공</h3>' + airHTML + '</section>' +
      '</div>' +
      catTotalsHTML(t) +
      '<section class="pdf-journey">' +
        '<div class="pdf-sec-head"><h2>전체 여정</h2><span>' + days.length + '일 · ' + nPlaces + '곳</span></div>' +
        '<div class="pdf-chips">' + chips + '</div>' +
        '<div class="pdf-ov-list">' + overview + '</div>' +
      '</section>' +
      footerHTML('우리 가족 여행 기록 · 어른용 책자', '요약 · ' + days.length + '일 · 1 / ' + (days.length + 1)) +
    '</section>';
  }

  /* ---------------------------------------------------------- 어른용: 날짜별 1장 */
  function dayExpenses(t, day) {
    return S.sortExpenses((t.expenses || []).filter((e) => e.date === day));
  }
  /* v1.2.4 — 아이 글(오늘의 생각)이 있는 날만 3칸 (경비 · 동선 지도 · 아이의 생각),
     없는 날은 🛍️ 그날 산 쇼핑을 완전히 빼고 2칸 (경비 · 동선 지도)이 가로를 꽉 채운다 */
  function dayExpenseCell(t, day) {
    const exp = dayExpenses(t, day);
    const expTotals = S.totalsByCur(t, exp);
    const expHTML = exp.length
      ? exp.map((e) => '<div class="pdf-exp-row"><span class="pdf-exp-ico">' + esc(expEmoji(e)) + '</span>' +
          '<span class="pdf-exp-txt"><b>' + esc(e.name) + '</b><small>' + esc(e.cat || '') + '</small></span>' +
          '<em>' + esc(S.money(e.cur, e.amount)) + '</em></div>').join('') +
        '<div class="pdf-exp-total"><span>합계</span><b>' + esc(totalsText(expTotals)) + '</b></div>'
      : '<div class="pdf-none-sm">이 날 적은 경비가 없어요</div>';
    return '<section class="pdf-cell pdf-cell-exp"><h3>💰 그날의 경비 내역</h3><div class="pdf-exp-list">' + expHTML + '</div></section>';
  }
  function dayMapCell(t, day) {
    return '<section class="pdf-cell pdf-cell-map"><h3>🗺️ 그날의 동선 지도</h3><div class="pdf-map" data-day="' + esc(day) + '" data-kind="adult"></div></section>';
  }
  function adultDayPage(t, day, idx, total, days) {
    const items = dayItemsOf(t, day);
    const tl = items.length ? items.map((it) =>
      '<div class="pdf-tl-item">' +
        '<span class="pdf-tl-time' + (it.time ? '' : ' none') + '">' + esc(it.time || '') + '</span>' +
        '<span class="pdf-tl-ico" aria-hidden="true">' + esc(placeEmoji(it)) + '</span>' +
        '<div class="pdf-tl-txt"><b>' + esc(it.place) + '</b>' + (it.memo ? '<small>' + esc(it.memo) + '</small>' : '') + '</div>' +
      '</div>').join('') : '<div class="pdf-none-sm">이 날은 일정이 아직 없어요</div>';
    const label = dayLabelOf(t, day);
    const diary = String((t.diaries && t.diaries[day]) || '').trim();
    const dayPick = resolveDayPhotos(t, day);
    const bottom = diary
      ? '<div class="pdf-cols3">' + dayExpenseCell(t, day) + dayMapCell(t, day) +
          '<section class="pdf-cell pdf-cell-diary"><h3>🧒 ' + esc(thoughtTitle()) + '</h3><div class="pdf-diary">' + esc(diary) + '</div></section>' +
        '</div>'
      : '<div class="pdf-cols2">' + dayExpenseCell(t, day) + dayMapCell(t, day) + '</div>';
    return '<section class="pdf-page pdf-adult-day">' +
      '<header class="pdf-dayhead">' +
        '<span class="pdf-daybadge">DAY ' + (idx + 1) + '</span>' +
        '<div class="pdf-daytitle"><h2>' + esc(S.dateWithWeek(day)) + (label ? ' <em>' + esc(label) + '</em>' : '') + '</h2>' +
          '<small>' + esc(longKo(day)) + ' · 일정 ' + items.length + '곳</small></div>' +
      '</header>' +
      '<div class="pdf-daymain">' +
        '<div class="pdf-timeline">' + tl + '</div>' +
        '<div class="pdf-dayphotos">' + polaroidsHTML(dayPick.photos, dayPick.custom) + '</div>' +
      '</div>' +
      bottom +
      footerHTML('우리 가족 여행 기록 · 어른용 책자', 'DAY ' + (idx + 1) + ' / ' + total + ' · ' + S.dateWithWeek(day) + ' · ' + (idx + 2) + ' / ' + (total + 1)) +
    '</section>';
  }

  /* ---------------------------------------------------------- 아이용 일기장: 날짜별 1장 (v1.2.4) */
  /* 그날 아이가 용돈으로 산 것 — allowanceOn 이 켜져 있고 그날 쓴 돈 기록이 있을 때만 보여 준다 (어른 경비·환전 금액은 넣지 않음) */
  function allowanceOn() { return S.getSettings().allowanceOn === true; }
  function kidSpendsOf(t, day) {
    if (!allowanceOn()) return [];
    const a = t.allowance;
    if (!a || !Array.isArray(a.spends)) return [];
    const cur = (FT.Allowance && FT.Allowance.curCode) ? FT.Allowance.curCode(t) : 'JPY';
    return a.spends.filter((s) => s && s.date === day).map((s) => {
      const emoji = (s.emoji && String(s.emoji).trim()) || (FT.Allowance && FT.Allowance.spendEmoji ? FT.Allowance.spendEmoji(s) : '🛍️');
      const code = String(s.cur || cur || 'JPY').toUpperCase();
      return { emoji: emoji, item: String(s.item || '기념품'), amountText: S.curSym(code) + S.fmtNum(s.amount) };
    });
  }
  function kidAllowRowHTML(t, day) {
    const list = kidSpendsOf(t, day);
    if (!list.length) return '';
    const MAX = 10;
    const shown = list.slice(0, MAX);
    const more = list.length > MAX ? '<span class="pdf-kid-allow-more">+' + (list.length - MAX) + '개</span>' : '';
    return '<section class="pdf-kid-allow" aria-label="내 용돈으로 산 것">' +
        '<div class="pdf-kid-allow-lb">💰 내 용돈으로 산 것</div>' +
        '<div class="pdf-kid-allow-chips">' +
          shown.map((x) => '<span class="pdf-kid-allow-chip"><i aria-hidden="true">' + esc(x.emoji) + '</i><b>' + esc(x.item) + '</b><em>' + esc(x.amountText) + '</em></span>').join('') +
          more +
        '</div>' +
      '</section>';
  }
  function kidDayPage(t, day, idx, total) {
    const items = dayItemsOf(t, day);
    const label = dayLabelOf(t, day);
    const diary = String((t.diaries && t.diaries[day]) || '').trim();
    /* v1.2.5 — 아이용도 어른용 일별과 똑같은 세로 1줄 타임라인(시간 + 이모지 + 장소명 · 긴 이름 줄바꿈 · 시간 없으면 빈 칸) */
    const places = items.length
      ? items.map((it) => '<div class="pdf-tl-item pdf-kid-tl-item">' +
          '<span class="pdf-tl-time' + (it.time ? '' : ' none') + '">' + esc(it.time || '') + '</span>' +
          '<span class="pdf-tl-ico" aria-hidden="true">' + esc(placeEmoji(it)) + '</span>' +
          '<div class="pdf-tl-txt"><b>' + esc(it.place) + '</b>' + (it.memo ? '<small>' + esc(it.memo) + '</small>' : '') + '</div></div>').join('')
      : '<div class="pdf-none-sm">이 날은 간 곳이 아직 없어요</div>';
    const diaryHTML = diary
      ? '<div class="pdf-kid-diary-text">' + esc(diary) + '</div>'
      : '<div class="pdf-kid-diary-empty"><div class="pdf-diary-line"></div><div class="pdf-diary-line"></div><div class="pdf-diary-line"></div><div class="pdf-diary-line"></div><span>오늘의 생각을 아직 적지 않았어요</span></div>';
    const dayPick = resolveDayPhotos(t, day);
    // v1.2.4 — 상단(그날 갔던 곳 | 대표 사진 4컷)은 어른용 틀(pdf-daymain 2단)과 같게 · 하단은 왼쪽 지도 / 오른쪽 오늘의 생각 50:50
    return '<section class="pdf-page pdf-kid-day">' +
      '<header class="pdf-kid-banner">' +
        '<div class="pdf-kid-banner-l"><div class="pdf-kid-kicker">🧒 나의 여행 일기</div>' +
          '<h1>' + esc(t.title) + '</h1>' +
          '<div class="pdf-kid-meta">' + esc(S.rangeLabel(t)) + (t.people ? ' · ' + esc(t.people) : '') + '</div></div>' +
        '<div class="pdf-kid-datebadge"><b>DAY ' + (idx + 1) + '</b><span>' + esc(S.dateWithWeek(day)) + '</span>' + (label ? '<em>' + esc(label) + '</em>' : '') + '</div>' +
      '</header>' +
      '<div class="pdf-daymain pdf-kid-main">' +
        '<section class="pdf-kid-sec pdf-kid-places"><div class="pdf-sec-head"><h2>📍 그날 갔던 곳</h2><span>' + items.length + '곳</span></div>' +
          '<div class="pdf-timeline pdf-kid-timeline">' + places + '</div></section>' +
        '<section class="pdf-kid-sec pdf-kid-photos"><div class="pdf-sec-head"><h2>📷 대표 사진 4컷</h2><span>오늘의 기억 4컷</span></div>' +
          polaroidsHTML(dayPick.photos, dayPick.custom) + '</section>' +
      '</div>' +
      '<div class="pdf-kid-bottom">' +
        '<section class="pdf-cell pdf-kid-mapcell"><h3>🗺️ 그날의 일정 경로 지도</h3><div class="pdf-map" data-day="' + esc(day) + '" data-kind="kid"></div></section>' +
        '<section class="pdf-cell pdf-kid-diary"><h3>📝 ' + esc(thoughtTitle()) + '</h3>' + diaryHTML + '</section>' +
      '</div>' +
      kidAllowRowHTML(t, day) +
      footerHTML('우리 가족 여행 기록 · 아이용 일기장', 'DAY ' + (idx + 1) + ' / ' + total + ' · ' + S.dateWithWeek(day) + ' · ' + (idx + 1) + ' / ' + total) +
    '</section>';
  }

  /* ---------------------------------------------------------- 아이용 1장 요약판 (v1.2.4)
     · 순백색 A4 딱 1장 · 비용·금액·경비·환율·용돈·결제 정보 0 · 부연 설명 문구 0 (제목은 '여행 기록 요약'만) */
  function summaryPhotos(t, max) {
    const days = t.days || [];
    const out = [], seen = {};
    const add = (ph) => { if (ph && ph.src && !seen[ph.src] && out.length < max) { seen[ph.src] = 1; out.push(ph); } };
    days.forEach((d) => { add(collectDayPhotos(t, d)[0]); });   // 하루에 1컷씩 먼저
    if (out.length < max) days.forEach((d) => { collectDayPhotos(t, d).forEach(add); });  // 모자라면 나머지 사진으로
    return out.slice(0, max);
  }
  function kidSummaryPage(t) {
    const days = t.days || [];
    const nPlaces = t.itinerary.filter((it) => !S.isUndecided(it)).length;
    const photos = resolveSummaryPhotos(t);
    const photoHTML = photos.length
      ? '<div class="pdf-s1-photos n' + photos.length + '">' + photos.map((p) =>
          '<figure class="pdf-s1-photo"><img src="' + esc(p.src) + '" alt=""></figure>').join('') + '</div>'
      : '';
    const dayRows = days.map((d, i) => {
      const items = dayItemsOf(t, d);
      const label = dayLabelOf(t, d);
      const acts = items.map((it) => (it.time ? it.time + ' ' : '') + it.place).join(' · ');
      return '<div class="pdf-s1-day">' +
          '<div class="pdf-s1-day-l"><b>DAY ' + (i + 1) + '</b><span>' + esc(S.dateWithWeek(d)) + '</span>' + (label ? '<em>' + esc(label) + '</em>' : '') + '</div>' +
          '<div class="pdf-s1-day-r">' + esc(acts || '이 날은 정한 일정이 없어요') + '</div>' +
        '</div>';
    }).join('');
    const diaries = days.map((d) => ({ d: d, text: String((t.diaries && t.diaries[d]) || '').trim() })).filter((x) => x.text);
    const diaryHTML = diaries.length
      ? diaries.map((x) => {
          const i = days.indexOf(x.d);
          return '<div class="pdf-s1-diary"><b>DAY ' + (i + 1) + ' · ' + esc(S.dateWithWeek(x.d)) + '</b><p>' + esc(x.text) + '</p></div>';
        }).join('')
      : '<div class="pdf-none-sm">아직 적은 오늘의 생각이 없어요</div>';
    return '<section class="pdf-page pdf-kid-summary">' +
      '<header class="pdf-s1-head">' +
        '<div class="pdf-s1-kicker">우리 가족 여행 기록</div>' +
        '<h1>여행 기록 요약</h1>' +
        '<div class="pdf-s1-meta"><span>📅 ' + esc(S.rangeLabel(t)) + '</span>' + (t.people ? '<span>👨‍👩‍👦 ' + esc(t.people) + '</span>' : '') + '<span>🧳 ' + esc(t.title) + '</span></div>' +
      '</header>' +
      photoHTML +
      '<section class="pdf-s1-sec"><div class="pdf-sec-head"><h2>📅 날짜별로 간 곳</h2><span>' + days.length + '일 · ' + nPlaces + '곳</span></div>' +
        '<div class="pdf-s1-days">' + dayRows + '</div></section>' +
      '<section class="pdf-s1-sec"><div class="pdf-sec-head"><h2>📝 ' + esc(thoughtTitle()) + '</h2><span>기록한 날 ' + diaries.length + '일</span></div>' +
        '<div class="pdf-s1-diaries">' + diaryHTML + '</div></section>' +
      footerHTML('여행 기록 요약', days.length + '일 · DAY 1 ~ DAY ' + days.length + ' · 1 / 1') +
    '</section>';
  }


  /* ---------------------------------------------------------- 미리보기 / 인쇄 */
  let printEl = null;
  let currentType = null;
  let bound = false;

  function ensureRoot() {
    if (printEl && printEl.parentNode) return printEl;
    printEl = document.getElementById('printRoot');
    if (!printEl) {
      printEl = document.createElement('div');
      printEl.id = 'printRoot';
      printEl.className = 'pdf-root';
      document.body.appendChild(printEl);
    }
    printEl.hidden = true;
    return printEl;
  }
  function fitZoom() {
    if (!printEl) return;
    const z = Math.min(1, Math.max(0.28, (window.innerWidth - 10) / 794));
    printEl.style.setProperty('--pdf-zoom', z.toFixed(4));
  }
  function waitImages(root) {
    const imgs = Array.from(root.querySelectorAll('img'));
    const loaded = Promise.all(imgs.map((im) => (im.complete ? Promise.resolve() : new Promise((res) => {
      im.addEventListener('load', res, { once: true });
      im.addEventListener('error', res, { once: true });
    }))));
    return Promise.race([loaded, new Promise((res) => setTimeout(res, 6000))]);
  }
  function close() {
    if (printEl) printEl.hidden = true;
    document.body.classList.remove('pdf-open');
    currentType = null;
  }
  function bindOnce() {
    if (bound) return;
    bound = true;
    document.addEventListener('click', (e) => {
      if (!printEl || printEl.hidden) return;
      const t = e.target;
      if (t.closest && t.closest('#pdfCloseBtn')) { close(); return; }
      if (t.closest && t.closest('#pdfPrintBtn')) {
        const root = printEl, trip = S.currentTrip();
        (async () => {
          await waitImages(root);
          try { if (document.fonts && document.fonts.ready) await document.fonts.ready; } catch (err) { /* ignore */ }
          try { window.print(); } catch (err) { /* ignore */ }
        })();
      }
    }, true);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && printEl && !printEl.hidden) { close(); e.preventDefault(); }
    });
    window.addEventListener('resize', () => { if (printEl && !printEl.hidden) fitZoom(); });
  }

  function buildPages(t, type) {
    const days = t.days || [];
    if (type === 'kid1') return kidSummaryPage(t);
    if (type === 'kid') return days.map((d, i) => kidDayPage(t, d, i, days.length)).join('');
    return adultSummaryPage(t) + days.map((d, i) => adultDayPage(t, d, i, days.length, days)).join('');
  }
  function pdfTitleOf(kind) {
    if (kind === 'kid1') return '아이용 1장 요약판';
    if (kind === 'kid') return '아이용 일기장';
    return '어른용 책자';
  }

  function openPreview(type) {
    const t = S.currentTrip();
    if (!t) { FT.UI.toast('여행을 먼저 만들어 주세요'); return; }
    const kind = type === 'kid1' ? 'kid1' : (type === 'kid' ? 'kid' : 'adult');
    const root = ensureRoot();
    bindOnce();
    root.hidden = false;
    root.setAttribute('data-type', kind);
    root.innerHTML =
      '<div class="pdf-toolbar">' +
        '<div class="pdf-tb-txt"><b>🖨️ ' + pdfTitleOf(kind) + '</b>' +
          '<span>' + esc(t.title) + ' · A4 하얀 바탕 · 인쇄 창에서 "PDF로 저장"을 고르세요</span></div>' +
        '<div class="pdf-tb-btns"><button class="pdf-print-btn" type="button" id="pdfPrintBtn">🖨️ 인쇄 · PDF 저장</button>' +
          '<button class="pdf-close-btn" type="button" id="pdfCloseBtn">닫기</button></div>' +
      '</div>' +
      '<div class="pdf-pages">' + buildPages(t, kind) + '</div>';
    document.body.classList.add('pdf-open');
    currentType = kind;
    drawAllMaps(root, t);
    fitZoom();
    root.scrollTop = 0;
    try { window.scrollTo(0, 0); } catch (e) { /* ignore */ }
    return root;
  }

  /* ---------------------------------------------------------- v1.2.7 만들기 전 설정 시트 (아이 이름 + 사진 고르기) */
  function pickButtonHTML(scope, day, c, on) {
    return '<button type="button" class="pdf-ph' + (on ? ' on' : '') + '" data-pdf-pick="' + scope + '"' +
      (day ? ' data-pdf-day="' + esc(day) + '"' : '') + ' data-pick-id="' + esc(c.id) + '"' +
      ' aria-pressed="' + (on ? 'true' : 'false') + '" aria-label="' + esc((c.caption || '사진') + ' 사진 ' + (on ? '빼기' : '고르기')) + '">' +
      '<span class="pdf-ph-img"><img src="' + esc(c.src) + '" alt="" draggable="false"></span>' +
      '<span class="pdf-ph-check" aria-hidden="true">✓</span>' +
      '<span class="pdf-ph-cap">' + esc(c.caption || '사진') + '</span>' +
    '</button>';
  }
  function pickCountText(n) { return n + ' / ' + MAX_PICK; }

  /* 아이용 1장 요약판: 여행 전체 기간 사진 중 최대 4장 직접 고르기 (0~4장) */
  function summaryPickHTML(t) {
    const cands = allTripPhotos(t);
    const valid = {}; cands.forEach((c) => { valid[c.id] = 1; });
    let sel = storedSummarySel(t);
    if (sel === null) sel = summaryPhotos(t, MAX_PICK).map((p) => p.id);   // 처음엔 기존 자동 선택 4컷이 체크되어 있다
    sel = sel.filter((id) => valid[id]).slice(0, MAX_PICK);
    const on = {}; sel.forEach((id) => { on[id] = 1; });
    const grid = cands.map((c) => pickButtonHTML('summary', '', c, !!on[c.id])).join('');
    return '<section class="pdf-pick" id="pdfPickSummary" data-pick-scope="summary">' +
      '<div class="pdf-pick-head"><h3>📷 대표 사진 고르기</h3><span class="pdf-pick-count' + (sel.length >= MAX_PICK ? ' full' : '') + '" id="pdfSummaryCount">' + pickCountText(sel.length) + '</span></div>' +
      '<p class="pdf-pick-hint">여행 전체 기간 사진 중 1장 요약판에 넣을 사진을 최대 4장까지 골라요 · 체크된 사진 그대로 들어가요 (처음엔 자동 4컷 · 모두 풀면 사진 없이)</p>' +
      (cands.length
        ? '<div class="pdf-pick-grid" id="pdfSummaryGrid">' + grid + '</div>'
        : '<p class="pdf-pick-empty">이 여행에는 아직 사진이 없어요.</p>') +
      '<div class="pdf-pick-msg" id="pdfSummaryMsg" role="status"></div>' +
    '</section>';
  }

  /* 아이용 일기장 · 어른용 책자: 날짜 아코디언마다 그날 사진 중 최대 4장 직접 고르기 (0~4장) */
  function dayPickHTML(t) {
    const days = t.days || [];
    let first = true, any = false;
    const parts = days.map((day, i) => {
      const cands = dayCandidates(t, day);
      if (!cands.length) return '';
      any = true;
      const valid = {}; cands.forEach((c) => { valid[c.id] = 1; });
      let sel = storedDaySel(t, day);
      if (sel === null) sel = collectDayPhotos(t, day).map((p) => p.id);   // 처음엔 기존 자동 4컷이 체크
      sel = sel.filter((id) => valid[id]).slice(0, MAX_PICK);
      const on = {}; sel.forEach((id) => { on[id] = 1; });
      const label = dayLabelOf(t, day);
      const grid = cands.map((c) => pickButtonHTML('day', day, c, !!on[c.id])).join('');
      const open = first ? ' open' : '';
      first = false;
      return '<details class="pdf-day-acc" data-pdf-day="' + esc(day) + '"' + open + '>' +
        '<summary><span class="pdf-day-acc-t"><b>DAY ' + (i + 1) + '</b><span>' + esc(S.dateWithWeek(day)) + '</span>' + (label ? '<em>' + esc(label) + '</em>' : '') + '</span>' +
          '<span class="pdf-day-acc-n' + (sel.length >= MAX_PICK ? ' full' : '') + '" data-day-count="' + esc(day) + '">' + sel.length + '/' + MAX_PICK + '</span></summary>' +
        '<div class="pdf-day-acc-body">' +
          '<div class="pdf-pick-grid">' + grid + '</div>' +
          '<div class="pdf-pick-msg" data-day-msg="' + esc(day) + '" role="status"></div>' +
        '</div>' +
      '</details>';
    }).filter(Boolean).join('');
    return '<section class="pdf-pick" id="pdfPickDays" data-pick-scope="day">' +
      '<div class="pdf-pick-head"><h3>📷 날짜별 사진 고르기</h3><span class="pdf-pick-count" id="pdfDaysCount">' + days.filter((d) => dayCandidates(t, d).length).length + '일</span></div>' +
      '<p class="pdf-pick-hint">날짜를 펼쳐 그날 사진 중 최대 4장까지 고를 수 있어요 · 체크된 사진 그대로 들어가요 (처음엔 자동 4컷 · 모두 풀면 사진 없이)</p>' +
      (any ? '<div class="pdf-day-list">' + parts + '</div>' : '<p class="pdf-pick-empty">이 여행에는 아직 사진이 없어요.</p>') +
    '</section>';
  }

  function handlePick(t, btn) {
    const scope = btn.getAttribute('data-pdf-pick');
    const id = btn.getAttribute('data-pick-id');
    const day = btn.getAttribute('data-pdf-day') || '';
    const wrap = btn.closest(scope === 'summary' ? '#pdfPickSummary' : '.pdf-day-acc');
    if (!wrap) return false;
    const btns = Array.from(wrap.querySelectorAll('[data-pdf-pick]'));
    const order = [];
    btns.forEach((x) => { const pid = x.getAttribute('data-pick-id'); if (order.indexOf(pid) < 0) order.push(pid); });
    const cur = order.filter((pid) => btns.some((x) => x.getAttribute('data-pick-id') === pid && x.getAttribute('aria-pressed') === 'true'));
    const isOn = cur.indexOf(id) >= 0;
    const msgEl = scope === 'summary' ? wrap.querySelector('#pdfSummaryMsg') : wrap.querySelector('[data-day-msg]');
    if (!isOn && cur.length >= MAX_PICK) {
      if (msgEl) msgEl.textContent = '최대 4장까지 고를 수 있어요 · 다른 사진을 빼고 골라 주세요';
      return false;
    }
    const next = (isOn ? cur.filter((x) => x !== id) : order.filter((pid) => cur.indexOf(pid) >= 0 || pid === id)).slice(0, MAX_PICK);
    const nextSet = {}; next.forEach((pid) => { nextSet[pid] = 1; });
    btns.forEach((x) => {
      const on = !!nextSet[x.getAttribute('data-pick-id')];
      x.classList.toggle('on', on);
      x.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    if (msgEl) msgEl.textContent = '';
    if (scope === 'summary') {
      writeSummarySel(t, next);
      const c = wrap.querySelector('#pdfSummaryCount');
      if (c) { c.textContent = pickCountText(next.length); c.classList.toggle('full', next.length >= MAX_PICK); }
    } else {
      writeDaySel(t, day, next);
      const c = wrap.querySelector('[data-day-count]');
      if (c) { c.textContent = next.length + '/' + MAX_PICK; c.classList.toggle('full', next.length >= MAX_PICK); }
    }
    return true;
  }

  function openSetup(type) {
    const t = S.currentTrip();
    if (!t) { FT.UI.toast('여행을 먼저 만들어 주세요'); return; }
    const kind = type === 'kid1' ? 'kid1' : (type === 'kid' ? 'kid' : 'adult');
    const nameVal = getChildName();
    const sh = FT.UI.openSheet({
      kicker: '🖨️ PDF 만들기 전 설정 · A4 하얀 바탕',
      title: pdfTitleOf(kind) + ' 설정',
      body: '<label class="field pdf-name-field"><span>🧒 아이 이름 (선택)</span>' +
          '<input class="input" id="pdfChildName" maxlength="12" placeholder="예: 민수" autocomplete="off" autocapitalize="off" spellcheck="false" value="' + esc(nameVal) + '">' +
          '<small class="hint">제목 미리보기: <b id="pdfNamePreview">' + esc(thoughtTitle(nameVal)) + '</b> · 비워 두면 ‘아이의 생각’으로 나와요</small>' +
        '</label>' +
        (kind === 'kid1' ? summaryPickHTML(t) : dayPickHTML(t)) +
        '<div class="pdf-pick-note">고른 이름·사진은 이 기기에만 저장되고 내보내기·드라이브 동기화·AI 전송에는 들어가지 않아요.</div>' +
        '<div class="sheet-foot split">' +
          '<button class="btn ghost" type="button" id="pdfSetupClose">닫기</button>' +
          '<button class="btn primary" type="button" id="pdfSetupGo">🖨️ 미리보기</button>' +
        '</div>'
    });
    const body = sh.body;
    const nameEl = body.querySelector('#pdfChildName');
    const prevEl = body.querySelector('#pdfNamePreview');
    const syncName = () => {
      setChildName(nameEl.value);
      if (prevEl) prevEl.textContent = thoughtTitle(nameEl.value);
    };
    nameEl.addEventListener('input', syncName);
    nameEl.addEventListener('change', syncName);
    body.addEventListener('click', (e) => {
      if (!e.target.closest) return;
      const pick = e.target.closest('[data-pdf-pick]');
      if (pick) { e.preventDefault(); handlePick(t, pick); return; }
      if (e.target.closest('#pdfSetupClose')) { sh.close(); return; }
      if (e.target.closest('#pdfSetupGo')) {
        syncName();
        sh.close();
        openPreview(kind);
      }
    });
    return sh;
  }

  function openChoice() {
    const t = S.currentTrip();
    if (!t) { FT.UI.toast('여행을 먼저 만들어 주세요'); return; }
    const sh = FT.UI.openSheet({
      kicker: '🖨️ PDF 만들기 · A4 하얀 바탕',
      title: '어떤 책자로 만들까요?',
      body: '<p class="pdf-choice-lead">' + esc(t.title) + ' · ' + esc(S.rangeLabel(t)) + '</p>' +
        '<div class="pdf-choice">' +
          '<button class="pdf-opt" type="button" data-pdf="adult">' +
            '<span class="pdf-opt-ico">📘</span>' +
            '<span class="pdf-opt-txt"><b>어른용 책자</b><small>첫 장 요약(총 경비 · 분류별 합계 · 숙소 · 항공 · 전체 여정 날짜 칩) + 날짜별 1장 — DAY N 타임라인 &amp; 사진 4컷 · 💰 그날의 경비 내역 · 🗺️ 그날의 동선 지도 · 🧒 아이의 생각(이름을 넣으면 ○○의 생각 · 아이 글이 없는 날은 경비 내역 · 동선 지도 2칸이 가로를 꽉 채워요)</small></span>' +
            '<span class="pdf-opt-go" aria-hidden="true">›</span>' +
          '</button>' +
          '<button class="pdf-opt" type="button" data-pdf="kid">' +
            '<span class="pdf-opt-ico">🧒</span>' +
            '<span class="pdf-opt-txt"><b>아이용 일기장</b><small>날짜별 1장 — 제목 배너 · 상단 [그날 갔던 곳 세로 타임라인 | 대표 사진 4컷] · 하단 [왼쪽 🗺️ 그날의 일정 경로 지도 | 오른쪽 📝 아이의 생각(이름을 넣으면 ○○의 생각)] 50:50 · 맨 아래 💰 내 용돈으로 산 것(용돈 탭 ON이고 그날 쓴 돈이 있을 때만)</small></span>' +
            '<span class="pdf-opt-go" aria-hidden="true">›</span>' +
          '</button>' +
          '<button class="pdf-opt" type="button" data-pdf="kid1">' +
            '<span class="pdf-opt-ico">📄</span>' +
            '<span class="pdf-opt-txt"><b>아이용 1장 요약판</b><small>순백색 A4 딱 1장 — 제목 · 여행 기간 · 인원 · 대표 사진 2~4컷(다음 화면에서 직접 고르기) · 날짜별로 간 곳 한눈에 · 아이의 생각 모음</small></span>' +
            '<span class="pdf-opt-go" aria-hidden="true">›</span>' +
          '</button>' +
        '</div>' +
        '<div class="note-box">🖨️ 인쇄 / PDF 저장은 브라우저의 <b>window.print()</b>로 해요 · 외부 유료 API 0 · 가족 사진은 이 기기 안에서만 인쇄 뷰에 들어가고 어디에도 보내지 않아요.<br>지도는 알록달록한 <b>OpenStreetMap + 번호 핀(①→②→③→④)</b> 그대로이고, 추억 지도와 어른 경비·쇼핑 목록은 빠져요.</div>'
    });
    sh.body.addEventListener('click', (e) => {
      const b = e.target.closest('[data-pdf]');
      if (!b) return;
      const type = b.getAttribute('data-pdf');
      sh.close();
      openSetup(type);
    });
  }

  FT.PDF = {
    openChoice: openChoice, openSetup: openSetup, openPreview: openPreview, close: close,
    buildPages: buildPages, drawAllMaps: drawAllMaps, dayPins: dayPins,
    collectDayPhotos: collectDayPhotos, kidSpendsOf: kidSpendsOf, summaryPhotos: summaryPhotos,
    dayCandidates: dayCandidates, allTripPhotos: allTripPhotos,
    resolveDayPhotos: resolveDayPhotos, resolveSummaryPhotos: resolveSummaryPhotos,
    getChildName: getChildName, setChildName: setChildName, thoughtTitle: thoughtTitle,
    isOpen: function () { return !!(printEl && !printEl.hidden); },
    currentType: function () { return currentType; }
  };
})(window.FT = window.FT || {});
