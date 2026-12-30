/* ============================================================
   store.js — 우리 가족 여행 기록 데이터 (localStorage)
   · 실제 기록: localStorage 'ft_v1'
   · 예시 여행: localStorage 'ft_v1_demo' (실제 기록과 완전히 분리 — 섞이지 않음)
   · 설정(Gemini 키·Apps Script 주소·가족 코드·모드): localStorage 'ft_settings_v1'
     → 설정은 내보내기·드라이브 동기화에 절대 싣지 않는다
   ============================================================ */
(function (FT) {
  'use strict';

  const REAL_KEY = 'ft_v1';
  const DEMO_KEY = 'ft_v1_demo';
  const SET_KEY = 'ft_settings_v1';

  const CURRENCIES = [
    { code: 'KRW', sym: '₩', name: '원화' },
    { code: 'JPY', sym: '¥', name: '엔화' },
    { code: 'USD', sym: '$', name: '달러' },
    { code: 'EUR', sym: '€', name: '유로' },
    { code: 'CNY', sym: '¥', name: '위안' },
    { code: 'TWD', sym: 'NT$', name: '대만 달러' },
    { code: 'THB', sym: '฿', name: '바트' },
    { code: 'VND', sym: '₫', name: '동' },
    { code: 'HKD', sym: 'HK$', name: '홍콩 달러' },
    { code: 'SGD', sym: 'S$', name: '싱가포르 달러' },
    { code: 'GBP', sym: '£', name: '파운드' },
    { code: 'AUD', sym: 'A$', name: '호주 달러' },
    { code: 'PHP', sym: '₱', name: '페소' }
  ];
  const CUR_MAP = {};
  CURRENCIES.forEach((c) => { CUR_MAP[c.code] = c; });

  const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
  const pad2 = (n) => String(n).padStart(2, '0');

  /* ---------------------------------------------------------- util */
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function uid(prefix) {
    return (prefix || 'id') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }
  /* v1.1.7 — 일정 이모지: 키보드로 넣은 이모지 1개(첫 grapheme cluster)만 보관 */
  function firstGrapheme(v) {
    const s = String(v == null ? '' : v).trim();
    if (!s) return '';
    try {
      if (typeof Intl !== 'undefined' && Intl.Segmenter) {
        const seg = new Intl.Segmenter('ko', { granularity: 'grapheme' });
        for (const part of seg.segment(s)) return part.segment;
      }
    } catch (e) { /* fallback */ }
    const cp = Array.from(s);
    let out = cp[0] || '';
    for (let i = 1; i < cp.length; i++) {
      const c = cp[i];
      const code = c.codePointAt(0);
      const mark = /[\uFE0E\uFE0F\u20E3\u200D]/.test(c) || (code >= 0x1F3FB && code <= 0x1F3FF);
      let comb = mark;
      try { comb = comb || /\p{Mark}/u.test(c); } catch (e) { /* ignore */ }
      if (comb || out.endsWith('\u200D')) out += c;
      else break;
    }
    return out;
  }
  function numOrNull(v) {
    if (v == null || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  function curSym(code) { return (CUR_MAP[code] && CUR_MAP[code].sym) || (code ? code + ' ' : ''); }
  function curName(code) { return (CUR_MAP[code] && CUR_MAP[code].name) || code || ''; }
  function fmtNum(n) {
    const v = Number(n) || 0;
    const neg = v < 0 ? '-' : '';
    const abs = Math.abs(v);
    const rounded = Math.round(abs * 100) / 100;
    const str = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
    return neg + str.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function money(cur, n) { return curSym(cur) + fmtNum(n); }
  /* v1.0.1 — 항목별 환율 메모: 숫자만 적으면 '100엔 = 935원'처럼 단위만 붙여 보여 준다 (금액 환산은 절대 하지 않음) */
  const RATE_UNIT = {
    JPY: [100, '엔'], VND: [100, '동'], USD: [1, '달러'], EUR: [1, '유로'], CNY: [1, '위안'],
    TWD: [1, '대만 달러'], THB: [1, '바트'], HKD: [1, '홍콩 달러'], SGD: [1, '싱가포르 달러'],
    GBP: [1, '파운드'], AUD: [1, '호주 달러'], PHP: [1, '페소']
  };
  function rateMemoText(text, cur) {
    const s = String(text == null ? '' : text).trim();
    if (!s) return '';
    if (!/^\d[\d,]*(?:\.\d+)?$/.test(s)) return s;
    const code = String(cur || 'JPY').toUpperCase();
    if (code === 'KRW') return s;
    const unit = RATE_UNIT[code];
    if (!unit) return s;
    return unit[0] + unit[1] + ' = ' + s + '원';
  }

  function parseIso(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
    if (!m) return null;
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return isNaN(d.getTime()) ? null : d;
  }
  function isoAdd(iso, n) {
    const d = parseIso(iso);
    if (!d) return iso;
    d.setUTCDate(d.getUTCDate() + n);
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }
  function daysBetween(a, b) {
    const da = parseIso(a), db = parseIso(b);
    if (!da || !db) return 0;
    return Math.round((db - da) / 86400000);
  }
  function genDays(start, end) {
    if (!parseIso(start) || !parseIso(end)) return [];
    let s = start, e = end;
    if (daysBetween(s, e) < 0) { const t = s; s = e; e = t; }
    const out = [];
    let cur = s;
    let guard = 0;
    while (guard < 90) {
      out.push(cur);
      if (cur === e) break;
      cur = isoAdd(cur, 1);
      guard++;
    }
    return out;
  }
  function shortDate(iso) { const d = parseIso(iso); return d ? (d.getUTCMonth() + 1) + '/' + d.getUTCDate() : iso; }
  function weekdayOf(iso) { const d = parseIso(iso); return d ? WEEK[d.getUTCDay()] : ''; }
  function dateWithWeek(iso) { return shortDate(iso) + ' (' + weekdayOf(iso) + ')'; }
  /* v1.0.2 — 경비 날짜에 '여행 전' · '여행 후' (여행 일정 밖 지출) */
  const EXP_BEFORE = 'before';
  const EXP_AFTER = 'after';
  /* v1.1.6 — 📌 미정: 날짜를 아직 정하지 않은 '가고 싶은 곳 · 식당 · 카페'. 기존 itinerary 항목 그대로 date: 'undecided' */
  const UNDECIDED = 'undecided';
  function isUndecided(it) { return !!(it && it.date === UNDECIDED); }
  function expenseDateLabel(date) {
    if (date === EXP_BEFORE) return '여행 전';
    if (date === EXP_AFTER) return '여행 후';
    return dateWithWeek(date);
  }
  function expenseDateRank(date) {
    if (date === EXP_BEFORE) return '0000-00-00';
    if (date === EXP_AFTER) return '9999-99-99';
    return String(date || '');
  }
  function sortExpenses(list) {
    return (list || []).slice().sort((a, b) => {
      const ra = expenseDateRank(a.date), rb = expenseDateRank(b.date);
      return ra < rb ? -1 : ra > rb ? 1 : 0;
    });
  }
  function longDate(iso) { const d = parseIso(iso); return d ? d.getUTCFullYear() + '.' + (d.getUTCMonth() + 1) + '.' + d.getUTCDate() + '(' + WEEK[d.getUTCDay()] + ')' : iso; }
  function rangeLabel(trip) {
    const d = parseIso(trip.start);
    const e = parseIso(trip.end);
    if (!d || !e) return '';
    const nights = daysBetween(trip.start, trip.end);
    const head = d.getUTCFullYear() + '.' + (d.getUTCMonth() + 1) + '.' + d.getUTCDate() + '(' + WEEK[d.getUTCDay()] + ')';
    const tail = (e.getUTCMonth() + 1) + '.' + e.getUTCDate() + '(' + WEEK[e.getUTCDay()] + ')';
    if (nights === 0) return head + ' · 당일치기';
    return head + ' ~ ' + tail + ' · ' + nights + '박 ' + (nights + 1) + '일';
  }
  function todayIso() {
    const now = new Date();
    return now.getFullYear() + '-' + pad2(now.getMonth() + 1) + '-' + pad2(now.getDate());
  }

  /* ---------------------------------------------------------- settings */
  let settingsCache = null;
  function getSettings() {
    if (settingsCache) return settingsCache;
    let o = {};
    try { o = JSON.parse(localStorage.getItem(SET_KEY) || '{}') || {}; } catch (e) { o = {}; }
    {
      const chosen = o.modeChosen === true || (o.mode === 'kid' && o.modeChosen === undefined);
      settingsCache = {
        geminiKey: String(o.geminiKey || ''),
        appsUrl: String(o.appsUrl || ''),
        familyCode: String(o.familyCode || ''),
        // 사용자가 직접 고른 모드만 우선 유지한다. 예전 버전이 자동으로 적어 둔 mode:'adult'(modeChosen 없음)는 무시하고
        // 화면 폭으로 첫 모드를 정한다 — 예전에 고른 'kid'는 직접 고른 것으로 본다 (v1.0.1)
        mode: chosen ? (o.mode === 'kid' ? 'kid' : 'adult') : '',
        modeChosen: chosen,
        deviceId: String(o.deviceId || uid('dev')),
        lastSyncAt: Number(o.lastSyncAt || 0),
        lastRev: Number(o.lastRev || 0),
        lastRemoteAt: Number(o.lastRemoteAt || 0),
        syncState: String(o.syncState || ''),
        // v1.2.1 — 💰 아이 용돈 기능 (기본 OFF · 설정에서 켜야 아이 모드 용돈 탭과 어른 모드 경비 맨 끝 아이 용돈 탭이 생긴다)
        allowanceOn: o.allowanceOn === true
      };
    }
    if (!o.deviceId) saveSettings();
    return settingsCache;
  }
  function saveSettings() {
    try { localStorage.setItem(SET_KEY, JSON.stringify(settingsCache)); } catch (e) { /* 저장 못 해도 동작 */ }
  }
  function setSettings(patch) {
    settingsCache = Object.assign(getSettings(), patch || {});
    saveSettings();
    return settingsCache;
  }

  /* ---------------------------------------------------------- state */
  let real = null;
  let demo = null;
  let active = 'real';
  const listeners = [];

  function blankState() { return { v: 1, trips: [], currentTripId: null, updatedAt: 0, prefs: { allowanceOn: false, allowanceOnAt: 0 } }; }

  function ensureTrip(t) {
    if (!t || typeof t !== 'object') return t;
    t.id = t.id || uid('trip');
    t.title = t.title || '우리 가족 여행';
    t.kind = t.kind === 'domestic' ? 'domestic' : 'abroad';
    t.start = t.start || todayIso();
    t.end = t.end || t.start;
    t.people = t.people || '';
    t.days = (Array.isArray(t.days) && t.days.length) ? t.days : genDays(t.start, t.end);
    if (!t.days.length) t.days = [t.start];
    t.dayLabels = t.dayLabels || {};
    t.diaries = t.diaries || {};
    t.itinerary = Array.isArray(t.itinerary) ? t.itinerary : [];
    t.itinerary.forEach((it) => {
      it.id = it.id || uid('it');
      it.photoIds = Array.isArray(it.photoIds) ? it.photoIds : [];
      it.time = it.time || '';
      it.place = it.place || '';
      it.memo = it.memo || '';
      it.mapUrl = it.mapUrl || '';
      // v1.1.7 — 일정 이모지 + 🗺️ 일정 지도 좌표 (기존 데이터에는 없어도 그대로 호환)
      it.emoji = firstGrapheme(it.emoji || '');
      it.lat = numOrNull(it.lat);
      it.lng = numOrNull(it.lng);
      it.geoLabel = String(it.geoLabel || '').trim();
      // v1.1.9 — 항목별 수정 시각 (동시 수정 병합에서 어느 쪽이 더 늦은지 가린다 · 없으면 0 = 부모 여행 시각으로 비교)
      it.updatedAt = Number(it.updatedAt) || 0;
      // v1.2.6 — 🎫 항공·교통에서 자동으로 만든 출발·도착 줄: ticketId(티켓 id) · ticketRole('dep' 출발 / 'arr' 도착)
      it.ticketId = String(it.ticketId || '').trim();
      it.ticketRole = it.ticketId ? (it.ticketRole === 'arr' ? 'arr' : 'dep') : (it.ticketRole === 'arr' ? 'arr' : (it.ticketRole === 'dep' ? 'dep' : ''));
    });
    // v1.1 — 하루 안의 수동 순서(≡ 드래그)와 숙소 목록
    t.itineraryOrder = (t.itineraryOrder && typeof t.itineraryOrder === 'object' && !Array.isArray(t.itineraryOrder)) ? t.itineraryOrder : {};
    t.stays = Array.isArray(t.stays) ? t.stays.filter((s) => s && typeof s === 'object').map((s) => ({
      id: s.id || uid('stay'),
      name: String(s.name || '').trim(),
      address: String(s.address || '').trim(),
      mapUrl: String(s.mapUrl || '').trim(),
      startDate: String(s.startDate || t.start || '').slice(0, 10),
      endDate: String(s.endDate || s.startDate || t.start || '').slice(0, 10),
      memo: String(s.memo || '').trim(),
      // v1.1.7 — 🗺️ 일정 지도에서 저장한 좌표·표시 이름
      lat: numOrNull(s.lat),
      lng: numOrNull(s.lng),
      geoLabel: String(s.geoLabel || '').trim(),
      updatedAt: Number(s.updatedAt) || 0
    })).filter((s) => s.name) : [];
    // v1.2.3 — 🎫 항공·교통 (가는 편 · 오는 편 · 경유·이동) — id 별 자동 합치기·드라이브 백업에 그대로 포함
    t.tickets = Array.isArray(t.tickets) ? t.tickets.filter((x) => x && typeof x === 'object').map((x) => ({
      id: x.id || uid('tk'),
      kind: (x.kind === 'back' || x.kind === 'via') ? x.kind : 'out',
      cat: String(x.cat || '항공').trim() || '항공',
      code: String(x.code || '').trim(),
      date: /^\d{4}-\d{2}-\d{2}$/.test(String(x.date || '')) ? String(x.date) : '',
      depTime: String(x.depTime || '').trim(),
      arrTime: String(x.arrTime || '').trim(),
      from: String(x.from || '').trim(),
      to: String(x.to || '').trim(),
      booking: String(x.booking || '').trim(),
      checkinUrl: String(x.checkinUrl || '').trim(),
      memo: String(x.memo || '').trim(),
      updatedAt: Number(x.updatedAt) || 0
    })) : [];
    t.photos = t.photos || {}; 
    // v1.1.9 — 동시 수정 병합용: 삭제 표시(tombstone) + 메모·날짜이름·일차별 시각 (없던 예전 데이터는 빈 객체로)
    t.deleted = (t.deleted && typeof t.deleted === 'object' && !Array.isArray(t.deleted)) ? t.deleted : {};
    t.diaryAt = (t.diaryAt && typeof t.diaryAt === 'object' && !Array.isArray(t.diaryAt)) ? t.diaryAt : {};
    t.dayLabelAt = (t.dayLabelAt && typeof t.dayLabelAt === 'object' && !Array.isArray(t.dayLabelAt)) ? t.dayLabelAt : {};
    t.expenses = Array.isArray(t.expenses) ? t.expenses : [];
    // v1.1.8 — 경비 직접 이모지 (기존 데이터에는 없어도 빈 값으로 호환 · 비워 두면 화면이 자동 이모지)
    t.expenses.forEach((e) => { if (e && typeof e === 'object') e.emoji = firstGrapheme(e.emoji || ''); });
    t.expenseCats = (Array.isArray(t.expenseCats) && t.expenseCats.length) ? t.expenseCats : ['식비', '교통', '숙소', '입장료'];
    t.rates = Array.isArray(t.rates) ? t.rates : [];
    // v1.2.1 — 💰 아이 용돈: 해외 환전 기록(exchanges) · 국내 받은 돈(receives) · 쓴 돈 기록(spends)
    ensureAllowance(t);
    t.packing = Array.isArray(t.packing) ? t.packing : [];
    t.packingCats = (Array.isArray(t.packingCats) && t.packingCats.length) ? t.packingCats : ['아이 옷', '어른', '세면/약'];
    t.shopping = Array.isArray(t.shopping) ? t.shopping : [];
    t.stores = (Array.isArray(t.stores) && t.stores.length) ? t.stores : (t.kind === 'domestic' ? ['편의점', '기념품가게', '마트'] : ['돈키호테', '포켓몬센터', '디즈니스토어']);
    t.visits = t.visits && typeof t.visits === 'object' ? t.visits : { countries: [], regions: [] };
    t.visits.countries = Array.isArray(t.visits.countries) ? t.visits.countries : [];
    t.visits.regions = Array.isArray(t.visits.regions) ? t.visits.regions : [];
    t.customRegions = Array.isArray(t.customRegions) ? t.customRegions : [];
    ['itinerary', 'stays', 'tickets', 'expenses', 'rates', 'packing', 'shopping', 'customRegions'].forEach((k) => {
      (t[k] || []).forEach((x) => { if (x && typeof x === 'object') x.updatedAt = Number(x.updatedAt) || 0; });
    });
    Object.values(t.photos || {}).forEach((p) => { if (p && typeof p === 'object') p.updatedAt = Number(p.updatedAt) || Number(p.createdAt) || 0; });
    t.createdAt = Number(t.createdAt) || Date.now();
    t.updatedAt = Number(t.updatedAt) || t.createdAt;
    return t;
  }
  function ensureState(st) {
    if (!st || typeof st !== 'object') return blankState();
    st.v = 1;
    st.trips = Array.isArray(st.trips) ? st.trips.map(ensureTrip) : [];
    if (!st.trips.some((t) => t.id === st.currentTripId)) st.currentTripId = st.trips.length ? st.trips[st.trips.length - 1].id : null;
    st.updatedAt = Number(st.updatedAt) || 0;
    st.deletedTrips = (st.deletedTrips && typeof st.deletedTrips === 'object' && !Array.isArray(st.deletedTrips)) ? st.deletedTrips : {};
    // v1.2.4 — 기기 간 함께 동기화되는 앱 설정: 아이 용돈 탭 ON/OFF(allowanceOn) + 바꾼 시각(allowanceOnAt)
    const pr = (st.prefs && typeof st.prefs === 'object' && !Array.isArray(st.prefs)) ? st.prefs : {};
    st.prefs = { allowanceOn: pr.allowanceOn === true, allowanceOnAt: Number(pr.allowanceOnAt) || 0 };
    return st;
  }

  /* ---------------------------------------------------------- v1.1.9 동시 수정 병합 helpers */
  const TOMB_KEEP_MS = 45 * 24 * 60 * 60 * 1000;
  function markTomb(trip, key) {
    if (!trip || !key) return;
    trip.deleted = (trip.deleted && typeof trip.deleted === 'object') ? trip.deleted : {};
    trip.deleted[key] = Date.now();
    const cut = Date.now() - TOMB_KEEP_MS;
    Object.keys(trip.deleted).forEach((k) => { if (Number(trip.deleted[k]) < cut) delete trip.deleted[k]; });
  }
  function markTripTomb(st, tripId) {
    if (!st || !tripId) return;
    st.deletedTrips = (st.deletedTrips && typeof st.deletedTrips === 'object') ? st.deletedTrips : {};
    st.deletedTrips[tripId] = Date.now();
    const cut = Date.now() - TOMB_KEEP_MS;
    Object.keys(st.deletedTrips).forEach((k) => { if (Number(st.deletedTrips[k]) < cut) delete st.deletedTrips[k]; });
  }
  function itemTs(x, fallback) {
    const u = Number(x && x.updatedAt);
    if (isFinite(u) && u > 0) return u;
    const f = Number(fallback);
    return isFinite(f) && f > 0 ? f : 0;
  }
  function mergeTombMaps(a, b) {
    const out = {};
    const cut = Date.now() - TOMB_KEEP_MS;
    [a, b].forEach((m) => {
      if (!m || typeof m !== 'object') return;
      Object.keys(m).forEach((k) => {
        const t = Number(m[k]) || 0;
        if (t >= cut && t > (out[k] || 0)) out[k] = t;
      });
    });
    return out;
  }
  /** id 가 있는 항목 배열 병합: 양쪽 추가 보존 · 같은 id 는 더 늦은 updatedAt 우선 · 더 늦은 tombstone 이면 삭제 유지 */
  function mergeById(aList, bList, tombA, tombB, aFallback, bFallback) {
    const a = Array.isArray(aList) ? aList : [];
    const b = Array.isArray(bList) ? bList : [];
    const aMap = new Map(), bMap = new Map();
    a.forEach((x) => { if (x && x.id) aMap.set(x.id, x); });
    b.forEach((x) => { if (x && x.id) bMap.set(x.id, x); });
    const ids = [];
    a.forEach((x) => { if (x && x.id && !ids.includes(x.id)) ids.push(x.id); });
    b.forEach((x) => { if (x && x.id && !ids.includes(x.id)) ids.push(x.id); });
    const out = [];
    ids.forEach((id) => {
      const xa = aMap.get(id), xb = bMap.get(id);
      const tomb = Math.max(Number(tombA && tombA[id]) || 0, Number(tombB && tombB[id]) || 0);
      if (xa && xb) {
        const ta = itemTs(xa, aFallback), tb = itemTs(xb, bFallback);
        const ea = Number(xa.updatedAt) || 0, eb = Number(xb.updatedAt) || 0;
        // 항목 updatedAt 이 있는 쪼(새 앱에서 실제로 고쳤다)을 오지 않은 지저기 사본보다 우선
        let winner;
        if (ea && eb) winner = eb > ea ? xb : xa;
        else if (ea && !eb) winner = xa;
        else if (eb && !ea) winner = xb;
        else winner = tb > ta ? xb : xa;
        if (tomb && tomb >= Math.max(ta, tb)) return;
        out.push(winner);
      } else {
        const x = xa || xb;
        const ts = itemTs(x, xa ? aFallback : bFallback);
        if (tomb && tomb >= ts) return;
        out.push(x);
      }
    });
    return out;
  }
  /** 문자열 맵(일기 diaries · 날짜이름 dayLabels) 병합: 같은 키는 기록 시각(at 맵 → 없으면 부모 시각)이 늦은 쪽 */
  function mergeTextMap(aMap, bMap, atA, atB, aFallback, bFallback) {
    const a = (aMap && typeof aMap === 'object') ? aMap : {};
    const b = (bMap && typeof bMap === 'object') ? bMap : {};
    const out = {};
    const keys = [];
    Object.keys(a).forEach((k) => { if (!keys.includes(k)) keys.push(k); });
    Object.keys(b).forEach((k) => { if (!keys.includes(k)) keys.push(k); });
    keys.forEach((k) => {
      const hasA = Object.prototype.hasOwnProperty.call(a, k), hasB = Object.prototype.hasOwnProperty.call(b, k);
      if (!hasB) { out[k] = a[k]; return; }
      if (!hasA) { out[k] = b[k]; return; }
      if (a[k] === b[k]) { out[k] = a[k]; return; }
      const ta = Number(atA && atA[k]) || aFallback;
      const tb = Number(atB && atB[k]) || bFallback;
      out[k] = tb > ta ? b[k] : a[k];
    });
    return out;
  }
  /** 시각 맵(diaryAt · dayLabelAt) 병합: 키별로 더 늦은 시각 유지 */
  function mergeNumMap(a, b) {
    const out = {};
    [a, b].forEach((m) => {
      if (!m || typeof m !== 'object') return;
      Object.keys(m).forEach((k) => { const v = Number(m[k]) || 0; if (v > (out[k] || 0)) out[k] = v; });
    });
    return out;
  }
  /** 이름 목록(분류·구매처·날짜) 합집합 — 삭제 tombstone('cat:key:name') 을 가진 쪽에 그 이름이 없으면 삭제 유지
      (다시 추가할 때는 addCategory/renameCategory 가 tombstone 을 지운다) */
  function mergeNames(aList, bList, tombA, tombB, aFallback, bFallback, prefix) {
    const a = Array.isArray(aList) ? aList : [];
    const b = Array.isArray(bList) ? bList : [];
    const out = [];
    a.forEach((n) => { if (n && out.indexOf(n) < 0) out.push(n); });
    b.forEach((n) => { if (n && out.indexOf(n) < 0) out.push(n); });
    return out.filter((n) => {
      const key = prefix + n;
      const ta = Number(tombA && tombA[key]) || 0, tb = Number(tombB && tombB[key]) || 0;
      const tomb = Math.max(ta, tb);
      if (!tomb) return true;
      const aHas = a.indexOf(n) >= 0, bHas = b.indexOf(n) >= 0;
      if (aHas && bHas) return true;
      if (ta >= tb && !aHas) return false;   // A 가 지웠고 A 에 없다
      if (tb > ta && !bHas) return false;    // B 가 지웠고 B 에 없다
      return true;
    });
  }
  function mergeTrip(a, b) {
    if (!a) return b;
    if (!b) return a;
    const au = Number(a.updatedAt) || 0, bu = Number(b.updatedAt) || 0;
    const newer = bu > au ? b : a;
    const older = bu > au ? a : b;
    const tombA = mergeTombMaps(a.deleted, b.deleted);
    const out = Object.assign({}, newer);
    // 단순 값은 더 늦게 고친 여행 쪽을 쓴다
    ['title', 'kind', 'start', 'end', 'people'].forEach((k) => {
      if (older[k] !== undefined && (newer[k] === undefined || newer[k] === '')) out[k] = older[k];
    });
    out.deleted = tombA;
    out.itinerary = mergeById(a.itinerary, b.itinerary, a.deleted, b.deleted, au, bu);
    out.stays = mergeById(a.stays, b.stays, a.deleted, b.deleted, au, bu);
    // v1.2.3 — 🎫 항공·교통도 항목 id 별로 합친다 (추가·수정 보존 · 삭제 tombstone · 같은 id 는 늦은 updatedAt)
    out.tickets = mergeById(a.tickets, b.tickets, a.deleted, b.deleted, au, bu);
    out.expenses = mergeById(a.expenses, b.expenses, a.deleted, b.deleted, au, bu);
    out.rates = mergeById(a.rates, b.rates, a.deleted, b.deleted, au, bu);
    // v1.2.1 — 💰 아이 용돈 항목도 id 별로 합친다 (추가·수정 보존 · 삭제 tombstone · 같은 id 는 늦은 updatedAt)
    const alwA = a.allowance || {}, alwB = b.allowance || {};
    const alwCur = (newer.allowance && newer.allowance.cur) || (older.allowance && older.allowance.cur) || '';
    out.allowance = {
      cur: String(alwCur || '').toUpperCase(),
      exchanges: mergeById(alwA.exchanges, alwB.exchanges, a.deleted, b.deleted, au, bu),
      receives: mergeById(alwA.receives, alwB.receives, a.deleted, b.deleted, au, bu),
      spends: mergeById(alwA.spends, alwB.spends, a.deleted, b.deleted, au, bu)
    };
    out.packing = mergeById(a.packing, b.packing, a.deleted, b.deleted, au, bu);
    out.shopping = mergeById(a.shopping, b.shopping, a.deleted, b.deleted, au, bu);
    out.customRegions = mergeById(a.customRegions, b.customRegions, a.deleted, b.deleted, au, bu);
    // 사진 메타(id → 객체)
    const photoList = mergeById(Object.values(a.photos || {}), Object.values(b.photos || {}), a.deleted, b.deleted, au, bu);
    const photos = {};
    photoList.forEach((p) => { if (p && p.id) photos[p.id] = p; });
    out.photos = photos;
    // 일기 · 날짜 이름
    out.diaries = mergeTextMap(a.diaries, b.diaries, a.diaryAt, b.diaryAt, au, bu);
    out.diaryAt = mergeNumMap(a.diaryAt, b.diaryAt);
    out.dayLabels = mergeTextMap(a.dayLabels, b.dayLabels, a.dayLabelAt, b.dayLabelAt, au, bu);
    out.dayLabelAt = mergeNumMap(a.dayLabelAt, b.dayLabelAt);
    // 하루 순서(itineraryOrder)
    const ord = {};
    const ordKeys = [];
    [a.itineraryOrder, b.itineraryOrder].forEach((m) => { if (m && typeof m === 'object') Object.keys(m).forEach((k) => { if (!ordKeys.includes(k)) ordKeys.push(k); }); });
    const liveIds = new Set(out.itinerary.map((x) => x.id));
    ordKeys.forEach((k) => {
      const oa = a.itineraryOrder && Array.isArray(a.itineraryOrder[k]) ? a.itineraryOrder[k] : null;
      const ob = b.itineraryOrder && Array.isArray(b.itineraryOrder[k]) ? b.itineraryOrder[k] : null;
      let pick = null;
      if (oa && ob) {
        // 더 늦은 쪼의 순서를 기본으로, 다른 쪼에만 있는 id 는 뒤에 붙여 양쪽 일정을 다 보존
        const pref = bu > au ? ob : oa;
        const other = bu > au ? oa : ob;
        pick = pref.slice();
        other.forEach((id) => { if (pick.indexOf(id) < 0) pick.push(id); });
      } else pick = oa || ob;
      if (pick) ord[k] = pick.filter((id) => liveIds.has(id));
    });
    out.itineraryOrder = ord;
    // 분류·구매처·날짜 목록
    out.expenseCats = mergeNames(a.expenseCats, b.expenseCats, a.deleted, b.deleted, au, bu, 'cat:expenseCats:');
    out.packingCats = mergeNames(a.packingCats, b.packingCats, a.deleted, b.deleted, au, bu, 'cat:packingCats:');
    out.stores = mergeNames(a.stores, b.stores, a.deleted, b.deleted, au, bu, 'cat:stores:');
    out.days = mergeNames(a.days, b.days, null, null, au, bu, 'none:').sort();
    if (!out.days.length) out.days = newer.days || older.days || [newer.start || older.start];
    // 다녀온 곳
    const va = a.visits || {}, vb = b.visits || {};
    const uniq = (x, y) => { const o = []; (Array.isArray(x) ? x : []).concat(Array.isArray(y) ? y : []).forEach((v) => { if (v && o.indexOf(v) < 0) o.push(v); }); return o; };
    out.visits = { countries: uniq(va.countries, vb.countries), regions: uniq(va.regions, vb.regions) };
    out.createdAt = Math.min(Number(a.createdAt) || 0, Number(b.createdAt) || 0) || newer.createdAt;
    out.updatedAt = Math.max(au, bu);
    return out;
  }
  /** 두 상태를 항목(id)별로 합친다 — 양쪽 추가·수정 보존, 삭제 tombstone 우선, 같은 id 는 더 늦은 updatedAt */
  function mergeStates(localState, remoteState) {
    const a = ensureState(localState || blankState());
    const b = remoteState ? ensureState(remoteState) : blankState();
    const tombA = a.deletedTrips || {}, tombB = b.deletedTrips || {};
    const deletedTrips = mergeTombMaps(tombA, tombB);
    const aMap = new Map(a.trips.map((t) => [t.id, t])), bMap = new Map(b.trips.map((t) => [t.id, t]));
    const ids = [];
    a.trips.forEach((t) => { if (!ids.includes(t.id)) ids.push(t.id); });
    b.trips.forEach((t) => { if (!ids.includes(t.id)) ids.push(t.id); });
    const trips = [];
    ids.forEach((id) => {
      const ta = aMap.get(id), tb = bMap.get(id);
      const tomb = Math.max(Number(tombA[id]) || 0, Number(tombB[id]) || 0);
      const t = mergeTrip(ta, tb);
      if (!t) return;
      if (tomb && tomb >= (Number(t.updatedAt) || 0)) return; // 삭제가 더 늦다
      trips.push(t);
    });
    // v1.2.4 — 아이 용돈 탭 ON/OFF(prefs)는 바꾼 시각(allowanceOnAt)이 더 늦은 쪽을 따른다 (폰에서 켜면 패드에도 켜짐)
    const pa = a.prefs || {}, pb = b.prefs || {};
    const atA = Number(pa.allowanceOnAt) || 0, atB = Number(pb.allowanceOnAt) || 0;
    let prefs;
    if (atA === 0 && atB === 0) prefs = { allowanceOn: false, allowanceOnAt: 0 };
    else if (atB > atA) prefs = { allowanceOn: pb.allowanceOn === true, allowanceOnAt: atB };
    else prefs = { allowanceOn: pa.allowanceOn === true, allowanceOnAt: atA };
    const out = { v: 1, trips: trips, currentTripId: a.currentTripId, updatedAt: Math.max(Number(a.updatedAt) || 0, Number(b.updatedAt) || 0), deletedTrips: deletedTrips, prefs: prefs };
    if (!trips.some((t) => t.id === out.currentTripId)) out.currentTripId = (trips.some((t) => t.id === b.currentTripId) ? b.currentTripId : (trips[0] ? trips[0].id : null));
    return out;
  }
  function loadKey(key) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return null;
      return ensureState(JSON.parse(raw));
    } catch (e) { return null; }
  }

  function init() {
    real = loadKey(REAL_KEY) || blankState();
    demo = loadKey(DEMO_KEY);
    active = 'real';
    const stg = getSettings();
    // v1.2.4 — 예전 버전(v1.2.3 이하)에서 이 기기 설정에만 켜 두었던 아이 용돈 탭을 공유 prefs 의 첫 값으로 옮긴다
    // (이미 prefs 에 값이 있으면 건드리지 않는다 — 다른 기기에서 바꾼 값과 시각으로 견준다)
    if (real && Number(real.prefs.allowanceOnAt) === 0 && stg.allowanceOn === true) {
      real.prefs = { allowanceOn: true, allowanceOnAt: Number(real.updatedAt) || Date.now() };
      try { localStorage.setItem(REAL_KEY, JSON.stringify(real)); } catch (e) { /* ignore */ }
    }
    return state();
  }
  function state() { return active === 'demo' ? (demo || (demo = FT.Demo ? FT.Demo.state() : blankState())) : real; }
  function isDemo() { return active === 'demo'; }
  function realState() { return real; }
  function demoState() { return demo; }
  function setActive(name) {
    active = name === 'demo' ? 'demo' : 'real';
    if (active === 'demo' && !demo) demo = FT.Demo ? FT.Demo.state() : blankState();
    emit('active');
  }
  function clearDemo() {
    demo = null;
    try { localStorage.removeItem(DEMO_KEY); } catch (e) { /* ignore */ }
    if (active === 'demo') active = 'real';
    emit('active');
  }
  function persistActive() {
    const st = state();
    st.updatedAt = Date.now();
    try { localStorage.setItem(active === 'demo' ? DEMO_KEY : REAL_KEY, JSON.stringify(st)); } catch (e) { /* 용량 초과 등 */ }
    if (active === 'real' && FT.Sync && FT.Sync.schedulePush) FT.Sync.schedulePush();
  }
  function save(reason) {
    persistActive();
    emit(reason || 'save');
  }
  /** 화면을 다시 그리지 않고 저장만 (아이 모드 손글씨 일기처럼 타이핑 중인 칸을 지키기 위해) */
  function saveQuiet() {
    persistActive();
  }
  function subscribe(fn) { listeners.push(fn); }
  function emit(reason) { listeners.forEach((fn) => { try { fn(reason); } catch (e) { console.error(e); } }); }

  /* ---------------------------------------------------------- trips */
  function getTrip(id) { return state().trips.find((t) => t.id === id) || null; }
  function currentTrip() { const st = state(); return st.trips.find((t) => t.id === st.currentTripId) || null; }
  function setCurrentTrip(id) { state().currentTripId = id; save('trip'); }

  function defaultCatsFor(kind) {
    return kind === 'domestic'
      ? { expenseCats: ['식비', '교통', '숙소', '입장료'], packingCats: ['아이 옷', '어른', '세면/약'], stores: ['편의점', '기념품가게', '마트'] }
      : { expenseCats: ['식비', '교통', '숙소', '입장료'], packingCats: ['아이 옷', '어른', '세면/약'], stores: ['돈키호테', '포켓몬센터', '디즈니스토어'] };
  }
  function createTrip(input) {
    const kind = input && input.kind === 'domestic' ? 'domestic' : 'abroad';
    const cats = defaultCatsFor(kind);
    let start = input.start || todayIso();
    let end = input.end || start;
    if (daysBetween(start, end) < 0) { const t = start; start = end; end = t; }
    const days = genDays(start, end);
    const t = ensureTrip({
      id: uid('trip'),
      title: String((input.title || '').trim() || (kind === 'domestic' ? '국내 가족여행' : '해외 가족여행')),
      kind: kind, start: start, end: end, people: String(input.people || '').trim(),
      days: days, dayLabels: {}, diaries: {}, itinerary: [], photos: {},
      expenses: [], expenseCats: cats.expenseCats.slice(), rates: [],
      packing: [], packingCats: cats.packingCats.slice(),
      shopping: [], stores: cats.stores.slice(),
      visits: { countries: [], regions: [] }, customRegions: [],
      createdAt: Date.now(), updatedAt: Date.now()
    });
    const st = state();
    st.trips.push(t);
    st.currentTripId = t.id;
    save('trip');
    return t;
  }
  function updateTrip(id, patch) {
    const t = getTrip(id);
    if (!t) return null;
    const before = { start: t.start, end: t.end, kind: t.kind };
    Object.assign(t, patch || {});
    if (t.kind !== 'domestic') t.kind = 'abroad';
    if (t.start !== before.start || t.end !== before.end) {
      if (daysBetween(t.start, t.end) < 0) { const x = t.start; t.start = t.end; t.end = x; }
      t.days = genDays(t.start, t.end); // 날짜 칩은 여행 기간 그대로 (기간 밖 일정은 남겨 둠)
    }
    t.updatedAt = Date.now();
    save('trip');
    return t;
  }
  function deleteTrip(id) {
    const st = state();
    const idx = st.trips.findIndex((t) => t.id === id);
    if (idx < 0) return null;
    const [removed] = st.trips.splice(idx, 1);
    markTripTomb(st, id);
    if (st.currentTripId === id) st.currentTripId = st.trips.length ? st.trips[Math.max(0, idx - 1)].id : null;
    save('trip');
    return removed;
  }

  /* ---------------------------------------------------------- itinerary */
  function sortDay(trip, date) {
    const mine = [];
    const byDate = {};
    trip.itinerary.forEach((it) => {
      if (it.date === date) mine.push(it); else (byDate[it.date] = byDate[it.date] || []).push(it);
    });
    mine.sort((a, b) => {
      const ta = a.time || '99:99';
      const tb = b.time || '99:99';
      if (ta < tb) return -1;
      if (ta > tb) return 1;
      return 0;
    });
    byDate[date] = mine;
    const flat = [];
    Object.keys(byDate).sort().forEach((d) => { byDate[d].forEach((it) => flat.push(it)); });
    trip.itinerary = flat;
    // v1.1 — 시간순으로 정리한 결과를 이 날의 순서로 기억해 둔다
    trip.itineraryOrder = (trip.itineraryOrder && typeof trip.itineraryOrder === 'object') ? trip.itineraryOrder : {};
    trip.itineraryOrder[date] = mine.map((it) => it.id);
  }
  function dayItems(trip, date) {
    const mine = trip.itinerary.filter((it) => it.date === date);
    const ord = trip.itineraryOrder && trip.itineraryOrder[date];
    if (Array.isArray(ord) && ord.length) {
      const rank = {};
      ord.forEach((id, i) => { rank[id] = i; });
      mine.sort((a, b) => {
        const ra = rank[a.id] !== undefined ? rank[a.id] : 99999;
        const rb = rank[b.id] !== undefined ? rank[b.id] : 99999;
        return ra - rb;
      });
    }
    return mine;
  }
  function addItinerary(trip, rows) {
    const added = [];
    rows.forEach((r) => {
      const it = {
        id: uid('it'), date: r.date, time: r.time || '', place: String(r.place || '').trim(),
        memo: String(r.memo || '').trim(), mapUrl: String(r.mapUrl || '').trim(), photoIds: [], repPhotoId: null,
        // v1.1.7 — 일정 이모지 + 좌표 (있으면 함께 보관)
        emoji: firstGrapheme(r.emoji || ''), lat: numOrNull(r.lat), lng: numOrNull(r.lng),
        geoLabel: String(r.geoLabel || '').trim(), updatedAt: Date.now()
      };
      if (!it.place) return;
      trip.itinerary.push(it);
      added.push(it);
    });
    Array.from(new Set(added.map((a) => a.date))).forEach((d) => sortDay(trip, d));
    if (added.length) { trip.updatedAt = Date.now(); save('itinerary'); }
    return added;
  }
  function updateItineraryItem(trip, itemId, patch) {
    const it = trip.itinerary.find((x) => x.id === itemId);
    if (!it) return null;
    const oldDate = it.date;
    const oldTime = it.time;
    const oldPlace = it.place;
    Object.assign(it, patch || {});
    if (patch && patch.place != null) {
      it.place = String(patch.place).trim();
      // v1.1.7 — 장소 이름이 바뀌면 예전 장소 좌표는 더 이상 이 일정의 위치가 아니다 (지도에서 새로 찾도록 비움)
      if (it.place !== oldPlace && !('lat' in patch) && !('lng' in patch)) {
        it.lat = null; it.lng = null; it.geoLabel = '';
      }
    }
    if (patch && patch.memo != null) it.memo = String(patch.memo).trim();
    if (patch && 'emoji' in patch) it.emoji = firstGrapheme(patch.emoji);
    if (patch && 'lat' in patch) it.lat = numOrNull(patch.lat);
    if (patch && 'lng' in patch) it.lng = numOrNull(patch.lng);
    if (patch && 'geoLabel' in patch) it.geoLabel = String(patch.geoLabel || '').trim();
    // v1.1 통합 — patch 에 time 키가 아예 없으면(예: 대표 사진 변경 { repPhotoId } 같은 부분 패치) 기존 시간을 그대로 둔다.
    // 시간을 빈 값으로 넘긴 경우('time' in patch && !patch.time)에만 시간을 지운다.
    if (patch && ('time' in patch) && !patch.time) it.time = '';
    if (it.date !== oldDate) { sortDay(trip, oldDate); sortDay(trip, it.date); }
    // v1.1 — 메모·장소만 고쳤을 때는 시간 재정렬을 하지 않아 ≡ 로 바꾼 순서를 지킨다 (시간이 바뀐 경우에만 시간순)
    else if (patch && patch.time != null && it.time !== oldTime) sortDay(trip, it.date);
    it.updatedAt = Date.now();
    trip.updatedAt = Date.now();
    save('itinerary');
    return it;
  }
  function deleteItineraryItem(trip, itemId) {
    const removed = removeItineraryNoSave(trip, itemId);
    if (!removed) return null;
    trip.updatedAt = Date.now();
    save('itinerary');
    return removed;
  }
  /** v1.2.6 — 저장은 하지 않고 일정 항목 하나만 목록·순서·tombstone 에서 지운다 (티켓 삭제 연동 등에서 여러 개를 한 번에 지울 때) */
  function removeItineraryNoSave(trip, itemId) {
    if (!trip || !Array.isArray(trip.itinerary)) return null;
    const idx = trip.itinerary.findIndex((x) => x.id === itemId);
    if (idx < 0) return null;
    const [removed] = trip.itinerary.splice(idx, 1);
    markTomb(trip, itemId);
    if (trip.itineraryOrder) {
      Object.keys(trip.itineraryOrder).forEach((d) => {
        if (Array.isArray(trip.itineraryOrder[d])) trip.itineraryOrder[d] = trip.itineraryOrder[d].filter((id) => id !== itemId);
      });
    }
    return removed;
  }
  /** v1.1 — ≡ 드래그로 바꾼 하루 일정 순서를 그대로 저장 */
  function reorderItinerary(trip, date, ids) {
    const same = dayItems(trip, date);
    if (!Array.isArray(ids) || ids.length !== same.length || !same.length) return false;
    const byId = {};
    same.forEach((it) => { byId[it.id] = it; });
    if (!ids.every((id) => byId[id]) || new Set(ids).size !== ids.length) return false;
    const slots = [];
    trip.itinerary.forEach((it, i) => { if (it.date === date) slots.push(i); });
    ids.forEach((id, k) => { trip.itinerary[slots[k]] = byId[id]; });
    trip.itineraryOrder = (trip.itineraryOrder && typeof trip.itineraryOrder === 'object') ? trip.itineraryOrder : {};
    trip.itineraryOrder[date] = ids.slice();
    trip.updatedAt = Date.now();
    save('itinerary');
    return true;
  }
  function moveItineraryItem(trip, itemId, dir) {
    const it = trip.itinerary.find((x) => x.id === itemId);
    if (!it) return false;
    const same = dayItems(trip, it.date);
    const i = same.indexOf(it);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= same.length) return false;
    const ids = same.map((x) => x.id);
    const t0 = ids[i]; ids[i] = ids[j]; ids[j] = t0;
    return reorderItinerary(trip, it.date, ids);
  }
  /** v1.1 — 하루 일정 목록 + 하루 테마 이름(dayLabels)을 다른 날과 통째로 맞바꾸기 (사진은 일정에 붙어 따라감) */
  function swapDays(trip, dateA, dateB) {
    if (!dateA || !dateB || dateA === dateB) return false;
    trip.itinerary.forEach((it) => {
      if (it.date === dateA) it.date = dateB;
      else if (it.date === dateB) it.date = dateA;
    });
    trip.dayLabels = trip.dayLabels || {};
    const la = trip.dayLabels[dateA];
    const lb = trip.dayLabels[dateB];
    if (lb) trip.dayLabels[dateA] = lb; else delete trip.dayLabels[dateA];
    if (la) trip.dayLabels[dateB] = la; else delete trip.dayLabels[dateB];
    trip.itineraryOrder = (trip.itineraryOrder && typeof trip.itineraryOrder === 'object') ? trip.itineraryOrder : {};
    const oa = trip.itineraryOrder[dateA];
    const ob = trip.itineraryOrder[dateB];
    if (ob) trip.itineraryOrder[dateA] = ob.slice(); else delete trip.itineraryOrder[dateA];
    if (oa) trip.itineraryOrder[dateB] = oa.slice(); else delete trip.itineraryOrder[dateB];
    trip.updatedAt = Date.now();
    save('itinerary');
    return true;
  }

  /* ---------------------------------------------------------- 숙소 (v1.1)
     trip.stays = [{ id, name, address, mapUrl, startDate, endDate, memo }]
     startDate(체크인) ~ endDate(체크아웃) 사이의 날짜는 그 숙소에서 자는 날.
     같은 날에 체크아웃과 체크인이 겹치면 그날 새로 체크인하는 숙소를 보여 준다. */
  function staysOnDate(trip, date) {
    const list = ((trip && trip.stays) || []).filter((s) => s && s.startDate && s.endDate && s.startDate <= date && date <= s.endDate);
    list.sort((a, b) => {
      const ca = a.startDate === date ? 0 : 1;
      const cb = b.startDate === date ? 0 : 1;
      if (ca !== cb) return ca - cb;
      if (a.startDate !== b.startDate) return a.startDate < b.startDate ? 1 : -1;
      return 0;
    });
    return list;
  }
  function stayForDate(trip, date) {
    const list = staysOnDate(trip, date);
    return list.length ? list[0] : null;
  }
  function stayMapLink(stay) {
    if (stay && stay.mapUrl) return stay.mapUrl;
    return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent([stay && stay.name, stay && stay.address].filter(Boolean).join(' ') || '');
  }
  function stayPeriodLabel(stay) {
    if (!stay) return '';
    const a = shortDate(stay.startDate), b = shortDate(stay.endDate);
    const nights = Math.max(0, daysBetween(stay.startDate, stay.endDate));
    return (a === b ? a + ' · 당일' : a + '~' + b + ' · ' + nights + '박');
  }
  function addStay(trip, s) {
    const name = String((s && s.name) || '').trim();
    if (!name) return null;
    let startDate = String((s && s.startDate) || (trip.days && trip.days[0]) || trip.start || '').slice(0, 10);
    let endDate = String((s && s.endDate) || startDate).slice(0, 10);
    if (parseIso(startDate) && parseIso(endDate) && daysBetween(startDate, endDate) < 0) { const x = startDate; startDate = endDate; endDate = x; }
    const item = {
      id: uid('stay'), name: name,
      address: String((s && s.address) || '').trim(),
      mapUrl: String((s && s.mapUrl) || '').trim(),
      startDate: startDate, endDate: endDate,
      memo: String((s && s.memo) || '').trim(),
      lat: numOrNull(s && s.lat), lng: numOrNull(s && s.lng), geoLabel: String((s && s.geoLabel) || '').trim(),
      updatedAt: Date.now()
    };
    trip.stays = Array.isArray(trip.stays) ? trip.stays : [];
    trip.stays.push(item);
    trip.updatedAt = Date.now();
    save('stay');
    return item;
  }
  function updateStay(trip, id, patch) {
    const it = (trip.stays || []).find((x) => x.id === id);
    if (!it) return null;
    const oldName = it.name, oldAddr = it.address;
    Object.assign(it, patch || {});
    ['name', 'address', 'mapUrl', 'memo'].forEach((k) => { if (patch && patch[k] != null) it[k] = String(patch[k]).trim(); });
    // v1.1.7 — 숙소 이름·주소가 바뀌면 예전 좌표는 비운다 (지도에서 새로 찾도록)
    if ((it.name !== oldName || it.address !== oldAddr) && !(patch && ('lat' in patch || 'lng' in patch))) {
      it.lat = null; it.lng = null; it.geoLabel = '';
    }
    if (patch && 'geoLabel' in patch) it.geoLabel = String(patch.geoLabel || '').trim();
    if (patch && 'lat' in patch) it.lat = numOrNull(patch.lat);
    if (patch && 'lng' in patch) it.lng = numOrNull(patch.lng);
    if (patch && (patch.startDate || patch.endDate)) {
      it.startDate = String(it.startDate || '').slice(0, 10);
      it.endDate = String(it.endDate || it.startDate || '').slice(0, 10);
      if (parseIso(it.startDate) && parseIso(it.endDate) && daysBetween(it.startDate, it.endDate) < 0) { const x = it.startDate; it.startDate = it.endDate; it.endDate = x; }
    }
    it.updatedAt = Date.now();
    trip.updatedAt = Date.now();
    save('stay');
    return it;
  }
  function deleteStay(trip, id) {
    const i = (trip.stays || []).findIndex((x) => x.id === id);
    if (i < 0) return null;
    const [removed] = trip.stays.splice(i, 1);
    markTomb(trip, id);
    trip.updatedAt = Date.now();
    save('stay');
    return removed;
  }
  /* ---------------------------------------------------------- v1.2.3 🎫 항공·교통 */
  /* v1.2.6 — 항공·교통 티켓 1구간 → 일정에 출발·도착 2줄 자동
     · 출발 줄: ✈️ 항공 🛫 / 기차 🚄 / 버스 🚌 / 배 ⛴️ (렌터카 🚗 · 기타 🎫) + depTime + from
     · 도착 줄: 항공 🛬 / 기차·버스·배·렌터카·기타는 같은 이모지 + arrTime + to
     · 날짜(ticket.date)가 비어 있으면 가는 편(out)·경유(via)는 여행 첫날, 오는 편(back)은 여행 마지막 날
     · 장소명이 빈 쪽은 만들지 않고, 시각이 빈 쪽은 time: ''(시간 미정)으로 만든다
     · 각 줄에 ticketId · ticketRole('dep'|'arr') 메타 → 티켓을 고치거나 지우면 함께 맞춰지고·지워진다 */
  const TICKET_EMOJI = {
    '항공': { dep: '🛫', arr: '🛬' },
    '기차': { dep: '🚄', arr: '🚄' },
    '버스': { dep: '🚌', arr: '🚌' },
    '배': { dep: '⛴️', arr: '⛴️' }
  };
  function ticketEmoji(cat, role) {
    const m = TICKET_EMOJI[String(cat || '').trim()];
    if (m) return m[role === 'arr' ? 'arr' : 'dep'];
    return String(cat || '').trim() === '렌터카' ? '🚗' : '🎫';
  }
  function ticketDay(trip, tk) {
    if (tk && /^\d{4}-\d{2}-\d{2}$/.test(String(tk.date || ''))) return String(tk.date);
    const days = (trip && Array.isArray(trip.days) && trip.days.length) ? trip.days : [];
    if (tk && tk.kind === 'back') return days.length ? days[days.length - 1] : String((trip && (trip.end || trip.start)) || '');
    return days.length ? days[0] : String((trip && (trip.start || trip.end)) || '');
  }
  function ticketItineraryRows(trip, tk) {
    if (!tk) return [];
    const date = ticketDay(trip, tk);
    const rows = [];
    const from = String(tk.from || '').trim(), to = String(tk.to || '').trim();
    if (!date) return rows;
    if (from) rows.push({ role: 'dep', date: date, time: String(tk.depTime || '').trim(), place: from, emoji: ticketEmoji(tk.cat, 'dep') });
    if (to) rows.push({ role: 'arr', date: date, time: String(tk.arrTime || '').trim(), place: to, emoji: ticketEmoji(tk.cat, 'arr') });
    return rows;
  }
  function normPlaceText(s) { return String(s || '').replace(/\s+/g, '').toLowerCase(); }
  function samePlaceLoose(a, b) {
    const x = normPlaceText(a), y = normPlaceText(b);
    if (!x || !y) return false;
    if (x === y) return true;
    if (Math.min(x.length, y.length) < 2) return false;
    return x.indexOf(y) >= 0 || y.indexOf(x) >= 0;
  }
  /** 티켓 하나의 출발·도착 일정 2줄을 일정(t.itinerary)에 맞춘다 — 이미 있으면 갱신(중복 0) · 없으면 생성 · 필요 없어진 줄은 삭제 */
  function syncTicketItinerary(trip, tk) {
    const stat = { added: 0, updated: 0, removed: 0 };
    if (!trip || !tk || !tk.id) return stat;
    trip.itinerary = Array.isArray(trip.itinerary) ? trip.itinerary : [];
    const rows = ticketItineraryRows(trip, tk);
    const touched = {};
    const now = Date.now();
    ['dep', 'arr'].forEach((role) => {
      const linked = trip.itinerary.filter((it) => it && it.ticketId === tk.id && it.ticketRole === role);
      const row = rows.find((r) => r.role === role) || null;
      if (!row) {
        linked.forEach((it) => { if (removeItineraryNoSave(trip, it.id)) stat.removed++; });
        return;
      }
      let target = linked[0] || null;
      if (!target) {
        // 예전에 손으로 넣어 둔 같은 날·같은 시각·같은 장소 일정이 있으면 새로 만들지 않고 그것을 연결한다 (중복 방지)
        target = trip.itinerary.find((it) => it && !it.ticketId && it.date === row.date && String(it.time || '') === row.time && samePlaceLoose(it.place, row.place)) || null;
      }
      if (target) {
        const oldDate = target.date, oldPlace = String(target.place || '');
        const changed = oldDate !== row.date || String(target.time || '') !== row.time || oldPlace !== row.place
          || String(target.emoji || '') !== row.emoji || target.ticketId !== tk.id || target.ticketRole !== role;
        if (changed) {
          if (oldDate !== row.date) touched[oldDate] = true;
          target.date = row.date;
          target.time = row.time;
          target.place = row.place;
          target.emoji = row.emoji;
          target.ticketId = tk.id;
          target.ticketRole = role;
          // 장소가 바뀌면 예전 장소의 좌표는 더 이상 이 일정의 위치가 아니다 (지도에서 새로 찾도록 비움)
          if (oldPlace !== row.place) { target.lat = null; target.lng = null; target.geoLabel = ''; }
          target.updatedAt = now;
          stat.updated++;
        }
        touched[row.date] = true;
        // 같은 ticketId + ticketRole 이 중복으로 있으면 첫 줄만 남기고 정리
        linked.slice(1).forEach((it) => { if (removeItineraryNoSave(trip, it.id)) stat.removed++; });
      } else {
        trip.itinerary.push({
          id: uid('it'), date: row.date, time: row.time, place: row.place, memo: '', mapUrl: '', photoIds: [], repPhotoId: null,
          emoji: row.emoji, lat: null, lng: null, geoLabel: '', ticketId: tk.id, ticketRole: role, updatedAt: now
        });
        touched[row.date] = true;
        stat.added++;
      }
    });
    if (stat.added || stat.updated || stat.removed) Object.keys(touched).forEach((d) => { if (d) sortDay(trip, d); });
    return stat;
  }
  /** v1.2.6 — 이미 저장돼 있던 티켓 중 출발·도착 줄이 없는 것들을 안전하게 채운다 (이미 맞는 줄은 그대로 · 중복 0) */
  function syncAllTicketItineraries(trip) {
    if (!trip) return 0;
    let changed = 0;
    (trip.tickets || []).forEach((tk) => {
      if (!tk || !tk.id) return;
      const st = syncTicketItinerary(trip, tk);
      changed += (st.added || 0) + (st.updated || 0) + (st.removed || 0);
    });
    if (changed) { trip.updatedAt = Date.now(); save('itinerary'); }
    return changed;
  }
  function addTicket(trip, d) {
    if (!trip) return null;
    const it = {
      id: uid('tk'),
      kind: (d && (d.kind === 'back' || d.kind === 'via')) ? d.kind : 'out',
      cat: String((d && d.cat) || '항공').trim() || '항공',
      code: String((d && d.code) || '').trim(),
      date: /^\d{4}-\d{2}-\d{2}$/.test(String((d && d.date) || '')) ? String(d.date) : '',
      depTime: String((d && d.depTime) || '').trim(),
      arrTime: String((d && d.arrTime) || '').trim(),
      from: String((d && d.from) || '').trim(),
      to: String((d && d.to) || '').trim(),
      booking: String((d && d.booking) || '').trim(),
      checkinUrl: String((d && d.checkinUrl) || '').trim(),
      memo: String((d && d.memo) || '').trim(),
      updatedAt: Date.now()
    };
    trip.tickets = Array.isArray(trip.tickets) ? trip.tickets : [];
    trip.tickets.push(it);
    // v1.2.6 — 저장하면 해당 날짜 일정에 출발·도착 2줄이 자동으로 들어간다
    syncTicketItinerary(trip, it);
    trip.updatedAt = Date.now();
    save('ticket');
    return it;
  }
  function updateTicket(trip, id, patch) {
    const it = (trip && trip.tickets || []).find((x) => x.id === id);
    if (!it) return null;
    Object.assign(it, patch || {});
    ['cat', 'code', 'depTime', 'arrTime', 'from', 'to', 'booking', 'checkinUrl', 'memo'].forEach((k) => {
      if (patch && patch[k] != null) it[k] = String(patch[k]).trim();
    });
    if (patch && patch.kind != null) it.kind = (patch.kind === 'back' || patch.kind === 'via') ? patch.kind : 'out';
    if (patch && patch.date != null) it.date = /^\d{4}-\d{2}-\d{2}$/.test(String(patch.date)) ? String(patch.date) : '';
    if (patch && patch.cat != null && !it.cat) it.cat = '항공';
    it.updatedAt = Date.now();
    // v1.2.6 — 티켓을 고치면 연결된 출발·도착 일정 2줄도 함께 갱신 (날짜가 바뀌면 일정도 새 날짜로 이동 · 중복 0)
    syncTicketItinerary(trip, it);
    trip.updatedAt = Date.now();
    save('ticket');
    return it;
  }
  function deleteTicket(trip, id) {
    const i = (trip && trip.tickets || []).findIndex((x) => x.id === id);
    if (i < 0) return null;
    const [removed] = trip.tickets.splice(i, 1);
    // v1.2.6 — 티켓을 지우면 자동으로 만들어진 출발·도착 일정 2줄도 함께 지운다 (tombstone 포함)
    const linkedIds = (trip.itinerary || []).filter((it) => it && it.ticketId === id).map((it) => it.id);
    linkedIds.forEach((itId) => { removeItineraryNoSave(trip, itId); });
    markTomb(trip, id);
    trip.updatedAt = Date.now();
    save('ticket');
    return removed;
  }
  /* v1.1.7 — 🗺️ 일정 지도 좌표 저장 (saveQuiet: 지도 화면을 유지한 채 기록만 보관) */
  function setItemGeo(trip, itemId, geo) {
    const it = trip && trip.itinerary ? trip.itinerary.find((x) => x.id === itemId) : null;
    if (!it || !geo) return null;
    const lat = numOrNull(geo.lat), lng = numOrNull(geo.lng);
    if (lat == null || lng == null) return null;
    it.lat = lat; it.lng = lng; it.geoLabel = String(geo.geoLabel || '').trim();
    it.updatedAt = Date.now();
    trip.updatedAt = Date.now();
    saveQuiet();
    return it;
  }
  function setStayGeo(trip, stayId, geo) {
    const st = trip && trip.stays ? trip.stays.find((x) => x.id === stayId) : null;
    if (!st || !geo) return null;
    const lat = numOrNull(geo.lat), lng = numOrNull(geo.lng);
    if (lat == null || lng == null) return null;
    st.lat = lat; st.lng = lng; st.geoLabel = String(geo.geoLabel || '').trim();
    st.updatedAt = Date.now();
    trip.updatedAt = Date.now();
    saveQuiet();
    return st;
  }
  function mapLinkFor(it) {
    if (it && it.mapUrl) return it.mapUrl;
    return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent((it && it.place) || '');
  }
  function mapsSearchLink(q) {
    return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q || '');
  }
  function dayLabel(trip, date) {
    const lab = (trip.dayLabels && trip.dayLabels[date]) || '';
    if (lab) return lab;
    const first = dayItems(trip, date)[0];
    return first ? first.place : '';
  }
  function setDayLabel(trip, date, label) {
    trip.dayLabels = trip.dayLabels || {};
    trip.dayLabelAt = (trip.dayLabelAt && typeof trip.dayLabelAt === 'object') ? trip.dayLabelAt : {};
    const v = String(label || '').trim();
    if (v) trip.dayLabels[date] = v; else delete trip.dayLabels[date];
    trip.dayLabelAt[date] = Date.now();
    trip.updatedAt = Date.now();
    save('day');
  }

  /* ---------------------------------------------------------- expenses */
  function addExpense(trip, e) {
    const item = {
      id: uid('ex'), cat: e.cat || trip.expenseCats[0], date: e.date || trip.days[0],
      name: String(e.name || '').trim() || '경비', amount: Number(e.amount) || 0,
      cur: e.cur || (trip.kind === 'domestic' ? 'KRW' : 'JPY'), pay: e.pay === 'card' ? 'card' : 'cash',
      memo: String(e.memo || '').trim(), rateMemo: String(e.rateMemo || '').trim(),
      // v1.1.8 — 직접 넣은 이모지 1개 (비워 두면 자동 이모지)
      emoji: firstGrapheme(e.emoji || ''),
      updatedAt: Date.now()
    };
    trip.expenses.push(item);
    trip.updatedAt = Date.now();
    save('expense');
    return item;
  }
  function updateExpense(trip, id, patch) {
    const it = trip.expenses.find((x) => x.id === id);
    if (!it) return null;
    Object.assign(it, patch || {});
    if (patch && patch.amount != null) it.amount = Number(it.amount) || 0;
    if (patch && patch.name != null) it.name = String(it.name || '').trim() || it.name;
    if (patch && patch.rateMemo != null) it.rateMemo = String(patch.rateMemo || '').trim();
    if (patch && 'emoji' in patch) it.emoji = firstGrapheme(patch.emoji);
    it.updatedAt = Date.now();
    trip.updatedAt = Date.now();
    save('expense');
    return it;
  }
  function deleteExpense(trip, id) {
    const i = trip.expenses.findIndex((x) => x.id === id);
    if (i < 0) return;
    trip.expenses.splice(i, 1);
    markTomb(trip, id);
    trip.updatedAt = Date.now();
    save('expense');
  }
  function totalsByCur(trip, list) {
    const map = {};
    (list || trip.expenses).forEach((e) => {
      const c = e.cur || (trip.kind === 'domestic' ? 'KRW' : 'JPY');
      if (!map[c]) map[c] = { cur: c, total: 0, count: 0 };
      map[c].total += Number(e.amount) || 0;
      map[c].count += 1;
    });
    return Object.values(map).sort((a, b) => {
      if (a.cur === 'KRW') return -1;
      if (b.cur === 'KRW') return 1;
      const ia = CURRENCIES.findIndex((c) => c.code === a.cur);
      const ib = CURRENCIES.findIndex((c) => c.code === b.cur);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
  }
  function catTotals(trip, cat) {
    return totalsByCur(trip, trip.expenses.filter((e) => e.cat === cat));
  }
  function totalsText(list, sep) {
    if (!list || !list.length) return '0';
    return list.map((t) => money(t.cur, t.total)).join(sep || ' · ');
  }
  function addRate(trip, r) {
    const item = { id: uid('rt'), date: r.date || trip.days[0], label: String(r.label || '').trim() || '환율 메모', text: String(r.text || '').trim(), pay: r.pay === 'card' ? 'card' : 'cash', updatedAt: Date.now() };
    trip.rates.push(item);
    trip.updatedAt = Date.now();
    save('rate');
    return item;
  }
  function updateRate(trip, id, patch) {
    const it = trip.rates.find((x) => x.id === id);
    if (!it) return null;
    Object.assign(it, patch || {});
    it.updatedAt = Date.now();
    trip.updatedAt = Date.now();
    save('rate');
    return it;
  }
  function deleteRate(trip, id) {
    const i = trip.rates.findIndex((x) => x.id === id);
    if (i < 0) return;
    trip.rates.splice(i, 1);
    markTomb(trip, id);
    trip.updatedAt = Date.now();
    save('rate');
  }

  /* ---------------------------------------------------------- v1.2.1 💰 아이 용돈 */
  function normAllowDate(v, trip) {
    const s = String(v || '').slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    return (trip && (trip.days && trip.days[0] || trip.start)) || todayIso();
  }
  function ensureAllowance(trip) {
    if (!trip) return null;
    if (!trip.allowance || typeof trip.allowance !== 'object' || Array.isArray(trip.allowance)) trip.allowance = {};
    const a = trip.allowance;
    a.cur = String(a.cur || '').toUpperCase();
    if (a.cur === 'KRW') a.cur = ''; // 국내 여행은 원화 고정 (따로 저장하지 않는다)
    a.exchanges = Array.isArray(a.exchanges) ? a.exchanges.filter((x) => x && typeof x === 'object').map((x) => ({
      id: x.id || uid('alex'), date: normAllowDate(x.date, trip), place: String(x.place || '').trim(),
      krw: Number(x.krw) || 0, rate: String(x.rate == null ? '' : x.rate).trim(), rateUnit: String(x.rateUnit || '').trim(),
      foreign: Number(x.foreign) || 0, cur: String(x.cur || '').toUpperCase(), updatedAt: Number(x.updatedAt) || 0
    })) : [];
    a.receives = Array.isArray(a.receives) ? a.receives.filter((x) => x && typeof x === 'object').map((x) => ({
      id: x.id || uid('alrc'), date: normAllowDate(x.date, trip), place: String(x.place || '').trim(),
      amount: Number(x.amount) || 0, updatedAt: Number(x.updatedAt) || 0
    })) : [];
    a.spends = Array.isArray(a.spends) ? a.spends.filter((x) => x && typeof x === 'object').map((x) => ({
      id: x.id || uid('alsp'), date: normAllowDate(x.date, trip), place: String(x.place || '').trim(),
      item: String(x.item || '').trim(), amount: Number(x.amount) || 0, emoji: firstGrapheme(x.emoji || ''),
      cur: String(x.cur || '').toUpperCase(), updatedAt: Number(x.updatedAt) || 0
    })) : [];
    return a;
  }
  function setAllowanceCurrency(trip, code) {
    const a = ensureAllowance(trip);
    if (trip.kind === 'domestic') return a; // 국내 여행은 원화(₩)만
    a.cur = String(code || '').toUpperCase() === 'KRW' ? '' : String(code || '').toUpperCase();
    trip.updatedAt = Date.now();
    save('allowance');
    return a;
  }
  function addAllowExchange(trip, d) {
    const a = ensureAllowance(trip);
    const it = {
      id: uid('alex'), date: normAllowDate(d.date, trip), place: String(d.place || '').trim() || '환전한 곳',
      krw: Number(d.krw) || 0, rate: String(d.rate == null ? '' : d.rate).trim(), rateUnit: String(d.rateUnit || '').trim(),
      foreign: Number(d.foreign) || 0, cur: String(d.cur || a.cur || '').toUpperCase(), updatedAt: Date.now()
    };
    a.exchanges.push(it);
    trip.updatedAt = Date.now();
    save('allowance');
    return it;
  }
  function updateAllowExchange(trip, id, patch) {
    const a = ensureAllowance(trip);
    const it = a.exchanges.find((x) => x.id === id);
    if (!it) return null;
    if (patch && patch.date != null) it.date = normAllowDate(patch.date, trip);
    if (patch && patch.place != null) it.place = String(patch.place).trim() || it.place;
    if (patch && patch.krw != null) it.krw = Number(patch.krw) || 0;
    if (patch && patch.rate != null) it.rate = String(patch.rate).trim();
    if (patch && patch.rateUnit != null) it.rateUnit = String(patch.rateUnit).trim();
    if (patch && patch.foreign != null) it.foreign = Number(patch.foreign) || 0;
    if (patch && patch.cur != null) it.cur = String(patch.cur).toUpperCase();
    it.updatedAt = Date.now();
    trip.updatedAt = Date.now();
    save('allowance');
    return it;
  }
  function deleteAllowExchange(trip, id) {
    const a = ensureAllowance(trip);
    const i = a.exchanges.findIndex((x) => x.id === id);
    if (i < 0) return;
    a.exchanges.splice(i, 1);
    markTomb(trip, id);
    trip.updatedAt = Date.now();
    save('allowance');
  }
  function addAllowReceive(trip, d) {
    const a = ensureAllowance(trip);
    const it = {
      id: uid('alrc'), date: normAllowDate(d.date, trip), place: String(d.place || '').trim() || '받은 곳',
      amount: Number(d.amount) || 0, updatedAt: Date.now()
    };
    a.receives.push(it);
    trip.updatedAt = Date.now();
    save('allowance');
    return it;
  }
  function updateAllowReceive(trip, id, patch) {
    const a = ensureAllowance(trip);
    const it = a.receives.find((x) => x.id === id);
    if (!it) return null;
    if (patch && patch.date != null) it.date = normAllowDate(patch.date, trip);
    if (patch && patch.place != null) it.place = String(patch.place).trim() || it.place;
    if (patch && patch.amount != null) it.amount = Number(patch.amount) || 0;
    it.updatedAt = Date.now();
    trip.updatedAt = Date.now();
    save('allowance');
    return it;
  }
  function deleteAllowReceive(trip, id) {
    const a = ensureAllowance(trip);
    const i = a.receives.findIndex((x) => x.id === id);
    if (i < 0) return;
    a.receives.splice(i, 1);
    markTomb(trip, id);
    trip.updatedAt = Date.now();
    save('allowance');
  }
  function addAllowSpend(trip, d) {
    const a = ensureAllowance(trip);
    const it = {
      id: uid('alsp'), date: normAllowDate(d.date, trip), place: String(d.place || '').trim(),
      item: String(d.item || '').trim() || '기념품', amount: Number(d.amount) || 0,
      emoji: firstGrapheme(d.emoji || ''), cur: String(d.cur || a.cur || '').toUpperCase(), updatedAt: Date.now()
    };
    a.spends.push(it);
    trip.updatedAt = Date.now();
    save('allowance');
    return it;
  }
  function updateAllowSpend(trip, id, patch) {
    const a = ensureAllowance(trip);
    const it = a.spends.find((x) => x.id === id);
    if (!it) return null;
    if (patch && patch.date != null) it.date = normAllowDate(patch.date, trip);
    if (patch && patch.place != null) it.place = String(patch.place).trim();
    if (patch && patch.item != null) it.item = String(patch.item).trim() || it.item;
    if (patch && patch.amount != null) it.amount = Number(patch.amount) || 0;
    if (patch && patch.emoji != null) it.emoji = firstGrapheme(patch.emoji);
    if (patch && patch.cur != null) it.cur = String(patch.cur).toUpperCase();
    it.updatedAt = Date.now();
    trip.updatedAt = Date.now();
    save('allowance');
    return it;
  }
  function deleteAllowSpend(trip, id) {
    const a = ensureAllowance(trip);
    const i = a.spends.findIndex((x) => x.id === id);
    if (i < 0) return;
    a.spends.splice(i, 1);
    markTomb(trip, id);
    trip.updatedAt = Date.now();
    save('allowance');
  }

  /* ---------------------------------------------------------- categories */
  function listKeyFor(kind) {
    if (kind === 'expense') return 'expenseCats';
    if (kind === 'packing') return 'packingCats';
    return 'stores';
  }
  function addCategory(trip, kind, name) {
    const key = listKeyFor(kind);
    const v = String(name || '').trim();
    if (!v) return false;
    if (trip[key].includes(v)) return false;
    trip[key].push(v);
    // v1.1.9 — 전에 지운 같은 이름을 다시 추가하면 삭제 tombstone 도 지운다
    if (trip.deleted && trip.deleted['cat:' + key + ':' + v]) delete trip.deleted['cat:' + key + ':' + v];
    trip.updatedAt = Date.now();
    save('cat');
    return true;
  }
  function renameCategory(trip, kind, oldName, newName) {
    const key = listKeyFor(kind);
    const v = String(newName || '').trim();
    if (!v || oldName === v) return false;
    const i = trip[key].indexOf(oldName);
    if (i < 0) return false;
    if (trip[key].includes(v)) return false;
    trip[key][i] = v;
    markTomb(trip, 'cat:' + key + ':' + oldName);
    if (trip.deleted && trip.deleted['cat:' + key + ':' + v]) delete trip.deleted['cat:' + key + ':' + v];
    if (kind === 'expense') trip.expenses.forEach((e) => { if (e.cat === oldName) e.cat = v; });
    else if (kind === 'packing') trip.packing.forEach((p) => { if (p.cat === oldName) p.cat = v; });
    else trip.shopping.forEach((s) => { if (s.store === oldName) s.store = v; });
    trip.updatedAt = Date.now();
    save('cat');
    return true;
  }
  /** v1.1 — ≡ 드래그로 바꾼 분류·구매처 탭 순서를 그대로 저장 */
  function reorderCategories(trip, kind, names) {
    const key = listKeyFor(kind);
    const cur = trip[key];
    if (!Array.isArray(cur) || !Array.isArray(names) || names.length !== cur.length) return false;
    const set = {};
    cur.forEach((n) => { set[n] = 1; });
    const seen = {};
    for (const n of names) {
      if (!set[n] || seen[n]) return false;
      seen[n] = 1;
    }
    trip[key] = names.slice();
    trip.updatedAt = Date.now();
    save('cat');
    return true;
  }
  /** v1.1 — 정렬된 화면에서 끌어 바꾼 id 순서를 배열의 같은 자리들에 다시 채워 넣는다 (짐·쇼핑 공용) */
  function reorderByGroup(trip, arrKey, ids, reason) {
    const arr = trip[arrKey];
    if (!Array.isArray(arr) || !Array.isArray(ids) || !ids.length) return false;
    const idSet = {};
    ids.forEach((id) => { idSet[id] = 1; });
    const picked = arr.filter((x) => idSet[x.id]);
    if (picked.length !== ids.length || new Set(ids).size !== ids.length) return false;
    const map = {};
    picked.forEach((x) => { map[x.id] = x; });
    let k = 0;
    for (let i = 0; i < arr.length; i++) {
      if (idSet[arr[i].id]) arr[i] = map[ids[k++]];
    }
    trip.updatedAt = Date.now();
    save(reason || arrKey);
    return true;
  }
  function deleteCategory(trip, kind, name) {
    const key = listKeyFor(kind);
    if (trip[key].length <= 1) return false;
    const i = trip[key].indexOf(name);
    if (i < 0) return false;
    trip[key].splice(i, 1);
    markTomb(trip, 'cat:' + key + ':' + name);
    const fallback = trip[key][0];
    if (kind === 'expense') trip.expenses.forEach((e) => { if (e.cat === name) e.cat = fallback; });
    else if (kind === 'packing') trip.packing.forEach((p) => { if (p.cat === name) p.cat = fallback; });
    else trip.shopping.forEach((s) => { if (s.store === name) s.store = fallback; });
    trip.updatedAt = Date.now();
    save('cat');
    return true;
  }

  /* ---------------------------------------------------------- packing */
  function addPacking(trip, p) {
    const item = { id: uid('pk'), cat: p.cat || trip.packingCats[0], text: String(p.text || '').trim(), note: String(p.note || '').trim(), done: !!p.done, updatedAt: Date.now() };
    if (!item.text) return null;
    trip.packing.push(item);
    trip.updatedAt = Date.now();
    save('packing');
    return item;
  }
  function updatePacking(trip, id, patch) {
    const it = trip.packing.find((x) => x.id === id);
    if (!it) return null;
    Object.assign(it, patch || {});
    if (patch && patch.text != null) it.text = String(it.text || '').trim() || it.text;
    it.updatedAt = Date.now();
    trip.updatedAt = Date.now();
    save('packing');
    return it;
  }
  function togglePacking(trip, id) {
    const it = trip.packing.find((x) => x.id === id);
    if (!it) return;
    it.done = !it.done;
    it.updatedAt = Date.now();
    trip.updatedAt = Date.now();
    save('packing');
  }
  function deletePacking(trip, id) {
    const i = trip.packing.findIndex((x) => x.id === id);
    if (i < 0) return;
    trip.packing.splice(i, 1);
    markTomb(trip, id);
    trip.updatedAt = Date.now();
    save('packing');
  }
  function copyPackingFrom(trip, srcTripId) {
    const src = state().trips.find((t) => t.id === srcTripId);
    if (!src || src.id === trip.id) return 0;
    const existing = new Set(trip.packing.map((p) => p.cat + '|' + p.text));
    let added = 0;
    src.packing.forEach((p) => {
      const k = p.cat + '|' + p.text;
      if (existing.has(k)) return;
      existing.add(k);
      if (!trip.packingCats.includes(p.cat)) trip.packingCats.push(p.cat);
      trip.packing.push({ id: uid('pk'), cat: p.cat, text: p.text, note: p.note || '', done: false, updatedAt: Date.now() });
      added++;
    });
    trip.updatedAt = Date.now();
    save('packing');
    return added;
  }

  /* ---------------------------------------------------------- shopping */
  function addShopping(trip, s) {
    const item = {
      id: uid('sh'), store: s.store || trip.stores[0],
      nameOrig: String(s.nameOrig || s.nameLocal || '').trim(), nameLocal: String(s.nameLocal || s.nameOrig || '').trim(),
      nameKo: String(s.nameKo || '').trim() || String(s.nameOrig || s.nameLocal || '').trim(),
      price: (s.price === '' || s.price == null || isNaN(Number(s.price))) ? null : Number(s.price),
      cur: s.cur || (trip.kind === 'domestic' ? 'KRW' : 'JPY'),
      bought: !!s.bought, vote: s.vote || null,
      captureId: s.captureId || null, captureSrc: s.captureSrc || null, captureDriveId: s.captureDriveId || null,
      memo: String(s.memo || '').trim(), updatedAt: Date.now()
    };
    if (!item.nameKo) return null;
    trip.shopping.push(item);
    trip.updatedAt = Date.now();
    save('shopping');
    return item;
  }
  function updateShopping(trip, id, patch) {
    const it = trip.shopping.find((x) => x.id === id);
    if (!it) return null;
    Object.assign(it, patch || {});
    if (patch && patch.price !== undefined) it.price = (patch.price === '' || patch.price == null || isNaN(Number(patch.price))) ? null : Number(patch.price);
    it.updatedAt = Date.now();
    trip.updatedAt = Date.now();
    save('shopping');
    return it;
  }
  function deleteShopping(trip, id) {
    const i = trip.shopping.findIndex((x) => x.id === id);
    if (i < 0) return null;
    const [removed] = trip.shopping.splice(i, 1);
    markTomb(trip, id);
    trip.updatedAt = Date.now();
    save('shopping');
    return removed;
  }

  /* ---------------------------------------------------------- photos (meta only) */
  function addPhotoMeta(trip, itemId, meta) {
    const it = trip.itinerary.find((x) => x.id === itemId);
    if (!it) return null;
    meta.updatedAt = Number(meta.updatedAt) || Number(meta.createdAt) || Date.now();
    trip.photos[meta.id] = meta;
    if (!it.photoIds.includes(meta.id)) it.photoIds.push(meta.id);
    if (!it.repPhotoId) it.repPhotoId = meta.id;
    trip.updatedAt = Date.now();
    save('photo');
    return meta;
  }
  function updatePhotoMeta(trip, photoId, patch) {
    if (!trip.photos[photoId]) return;
    Object.assign(trip.photos[photoId], patch || {});
    trip.photos[photoId].updatedAt = Date.now();
    trip.updatedAt = Date.now();
    save('photo');
  }
  function removePhotoMeta(trip, itemId, photoId) {
    const it = trip.itinerary.find((x) => x.id === itemId);
    if (it) {
      it.photoIds = it.photoIds.filter((p) => p !== photoId);
      if (it.repPhotoId === photoId) it.repPhotoId = it.photoIds[0] || null;
    }
    delete trip.photos[photoId];
    markTomb(trip, photoId);
    trip.updatedAt = Date.now();
    save('photo');
  }

  /* ---------------------------------------------------------- visits / maps */
  function geo() { return window.FT_GEO || { countries: [], koreaRegions: [], koreaMunis: [], catalog: [] }; }
  function countryByCode(code) { return geo().countries.find((c) => c.c === code) || { c: code, n: code, e: code, i2: '', f: '🏳️', lon: 0, lat: 0 }; }
  function regionById(regionId, trip) {
    if (!regionId) return null;
    const k = geo().koreaRegions.find((r) => r.id === regionId);
    if (k) return { id: k.id, name: k.name, c: k.c || 'KOR', lon: k.lon, lat: k.lat, isKorea: true, prov: k.code };
    const m = (geo().koreaMunis || []).find((r) => r.id === regionId);
    if (m) return { id: m.id, name: m.name, c: m.c || 'KOR', lon: m.lon, lat: m.lat, isKorea: true, prov: m.prov, provName: m.provName, full: m.full };
    const c = geo().catalog.find((r) => r.id === regionId);
    if (c) return { id: c.id, name: c.name, c: c.c, lon: c.lon, lat: c.lat };
    const custom = trip && trip.customRegions ? trip.customRegions.find((r) => r.id === regionId) : null;
    if (custom) return custom;
    return { id: regionId, name: regionId, c: '', lon: 0, lat: 0 };
  }
  function visitedRegions(trip) {
    if (!trip) return [];
    return (trip.visits.regions || []).map((id) => regionById(id, trip)).filter(Boolean);
  }
  function visitedCountries(trip) {
    if (!trip) return [];
    const set = new Set();
    (trip.visits.regions || []).forEach((id) => { const r = regionById(id, trip); if (r && r.c) set.add(r.c); });
    (trip.visits.countries || []).forEach((c) => set.add(c));
    return Array.from(set).map(countryByCode);
  }
  function toggleRegion(trip, regionId) {
    // v1.2.1 — 예전 도 단위(kr:39 제주 …)로 저장된 기록은, 그 도의 시·군 하나를 누를 때 먼저 시·군 전체로 펼친 뒤
    //   누른 곳만 끈다 (제주는 제주시·서귀포시가 따로 색칠된다)
    const allMunis = geo().koreaMunis || [];
    const muni = allMunis.find((m) => m.id === regionId);
    if (muni) {
      const provId = 'kr:' + muni.prov;
      const li = trip.visits.regions.indexOf(provId);
      if (li >= 0 && trip.visits.regions.indexOf(regionId) < 0) {
        trip.visits.regions.splice(li, 1);
        allMunis.filter((m) => m.prov === muni.prov).forEach((m) => {
          if (m.id !== regionId && trip.visits.regions.indexOf(m.id) < 0) trip.visits.regions.push(m.id);
        });
        trip.updatedAt = Date.now();
        save('visits');
        return false;
      }
    }
    const i = trip.visits.regions.indexOf(regionId);
    const on = i < 0;
    if (on) trip.visits.regions.push(regionId); else trip.visits.regions.splice(i, 1);
    trip.updatedAt = Date.now();
    save('visits');
    return on;
  }
  function toggleCountry(trip, code) {
    const i = trip.visits.countries.indexOf(code);
    const on = i < 0;
    if (on) trip.visits.countries.push(code); else trip.visits.countries.splice(i, 1);
    trip.updatedAt = Date.now();
    save('visits');
    return on;
  }
  function addCustomRegion(trip, c, name, lon, lat) {
    const clean = String(name || '').trim();
    if (!clean) return null;
    const existing = (trip.customRegions || []).find((r) => r.c === c && r.name === clean);
    if (existing) return existing;
    const co = countryByCode(c);
    const reg = { id: 'r:' + c + ':x' + Date.now().toString(36) + Math.random().toString(36).slice(2, 4), c: c, name: clean, lon: lon != null ? lon : co.lon, lat: lat != null ? lat : co.lat, updatedAt: Date.now() };
    trip.customRegions = trip.customRegions || [];
    trip.customRegions.push(reg);
    return reg;
  }

  /* ---------------------------------------------------------- v1.2.4 아이 용돈 탭 ON/OFF 기기 간 동기화
     · 설정(localStorage ft_settings_v1)·공유 state(prefs) 양쪽에 쓰고 드라이브 동기화를 예약한다
     · 병합(mergeFromSync)·드라이브에서 불러오기(replaceRealFromSync) 뒤에는 applyPrefsToSettings() 로 이 기기 설정에 반영 */
  function applyPrefsToSettings(st) {
    const p = (st && st.prefs) || null;
    if (!p || !(Number(p.allowanceOnAt) > 0)) return false;
    const want = p.allowanceOn === true;
    if (getSettings().allowanceOn === want) return false;
    setSettings({ allowanceOn: want });
    return true;
  }
  function setAllowanceOn(on) {
    const v = on === true;
    setSettings({ allowanceOn: v });
    if (active === 'real' && real) {
      real.prefs = { allowanceOn: v, allowanceOnAt: Date.now() };
      persistActive();   // 저장 + (설정돼 있으면) 드라이브 동기화 예약
      emit('allowanceOn');
    }
    return v;
  }

  /* ---------------------------------------------------------- export / import */
  function exportJson() {
    const st = state();
    return JSON.stringify({ app: 'family-travel', version: 1, exportedAt: new Date().toISOString(), state: { v: 1, trips: st.trips, currentTripId: st.currentTripId, updatedAt: st.updatedAt, prefs: st.prefs } }, null, 1);
  }
  function importJson(text) {
    let obj = null;
    try { obj = JSON.parse(String(text || '')); } catch (e) { throw new Error('파일을 읽지 못했어요. 이 앱에서 내보낸 JSON·TXT 파일인지 확인해 주세요.'); }
    const incoming = obj && obj.state ? obj.state : obj;
    if (!incoming || !Array.isArray(incoming.trips)) throw new Error('여행 기록 파일이 아니에요.');
    const clean = ensureState(incoming);
    if (active === 'demo') active = 'real';
    if (!real) real = blankState();
    let added = 0, updated = 0;
    clean.trips.forEach((t) => {
      const i = real.trips.findIndex((x) => x.id === t.id);
      if (i < 0) { real.trips.push(t); added++; }
      else if (Number(t.updatedAt) > Number(real.trips[i].updatedAt)) { real.trips[i] = t; updated++; }
    });
    if (!real.trips.some((t) => t.id === real.currentTripId)) real.currentTripId = clean.currentTripId || (real.trips[0] ? real.trips[0].id : null);
    real.updatedAt = Date.now();
    try { localStorage.setItem(REAL_KEY, JSON.stringify(real)); } catch (e) { /* ignore */ }
    if (FT.Sync && FT.Sync.schedulePush) FT.Sync.schedulePush();
    emit('import');
    return { added: added, updated: updated, total: clean.trips.length };
  }
  function replaceRealFromSync(remoteState) {
    const clean = ensureState(remoteState);
    real = clean;
    try { localStorage.setItem(REAL_KEY, JSON.stringify(real)); } catch (e) { /* ignore */ }
    applyPrefsToSettings(real);   // v1.2.4 — 드라이브의 아이 용돈 탭 ON/OFF 를 이 기기 설정에도 반영
    emit('sync');
  }
  /** v1.1.9 — 드라이브 최신 상태와 이 기기 기록을 항목(id)별로 자동 합치기
      · 양쪽 추가·수정을 모두 보존 · 같은 id 는 더 늦은 updatedAt 우선 · 삭제는 tombstone 우선
      · 바뀐 게 있으면 저장하고 'sync' 로 화면을 다시 그린다 */
  function mergeFromSync(remoteState, opts) {
    if (!real) real = blankState();
    const remoteClean = remoteState ? ensureState(JSON.parse(JSON.stringify(remoteState))) : blankState();
    const beforeLocal = JSON.stringify({ trips: real.trips, currentTripId: real.currentTripId, prefs: real.prefs });
    const beforeRemote = JSON.stringify({ trips: remoteClean.trips, currentTripId: remoteClean.currentTripId, prefs: remoteClean.prefs });
    const merged = mergeStates(real, remoteClean);
    const after = JSON.stringify({ trips: merged.trips, currentTripId: merged.currentTripId, prefs: merged.prefs });
    const changed = beforeLocal !== after;
    const localExtra = beforeRemote !== after; // 이 기기에만 있던 내용이 원격에 없는 경우
    real = ensureState(merged);
    if (changed) real.updatedAt = Date.now();
    try { localStorage.setItem(REAL_KEY, JSON.stringify(real)); } catch (e) { /* ignore */ }
    // v1.2.4 — 합친 prefs(아이 용돈 탭 ON/OFF)를 이 기기 설정에도 반영
    const prefsApplied = applyPrefsToSettings(real);
    if (changed) {
      if (!(opts && opts.noSchedule) && FT.Sync && FT.Sync.schedulePush) FT.Sync.schedulePush();
      emit('sync');
    } else if (prefsApplied) {
      emit('sync');
    }
    return { changed: changed, localExtra: localExtra, prefsApplied: prefsApplied };
  }

  FT.Store = {
    CURRENCIES: CURRENCIES, WEEK: WEEK,
    esc: esc, uid: uid, firstGrapheme: firstGrapheme, curSym: curSym, curName: curName, fmtNum: fmtNum, money: money, rateMemoText: rateMemoText,
    parseIso: parseIso, isoAdd: isoAdd, daysBetween: daysBetween, genDays: genDays,
    shortDate: shortDate, weekdayOf: weekdayOf, dateWithWeek: dateWithWeek, longDate: longDate,
    EXP_BEFORE: EXP_BEFORE, EXP_AFTER: EXP_AFTER, expenseDateLabel: expenseDateLabel, sortExpenses: sortExpenses,
    UNDECIDED: UNDECIDED, isUndecided: isUndecided,
    rangeLabel: rangeLabel, todayIso: todayIso,
    init: init, state: state, isDemo: isDemo, realState: realState, demoState: demoState,
    setActive: setActive, clearDemo: clearDemo, save: save, saveQuiet: saveQuiet, subscribe: subscribe, emit: emit,
    getSettings: getSettings, setSettings: setSettings, setAllowanceOn: setAllowanceOn, applyPrefsToSettings: applyPrefsToSettings,
    getTrip: getTrip, currentTrip: currentTrip, setCurrentTrip: setCurrentTrip,
    createTrip: createTrip, updateTrip: updateTrip, deleteTrip: deleteTrip,
    sortDay: sortDay, dayItems: dayItems, addItinerary: addItinerary, updateItineraryItem: updateItineraryItem,
    deleteItineraryItem: deleteItineraryItem, moveItineraryItem: moveItineraryItem,
    reorderItinerary: reorderItinerary, swapDays: swapDays,
    staysOnDate: staysOnDate, stayForDate: stayForDate, stayMapLink: stayMapLink, stayPeriodLabel: stayPeriodLabel,
    addStay: addStay, updateStay: updateStay, deleteStay: deleteStay,
    // v1.2.3 — 🎫 항공·교통 (v1.2.6 출발·도착 일정 자동 연동)
    addTicket: addTicket, updateTicket: updateTicket, deleteTicket: deleteTicket,
    ticketDay: ticketDay, ticketItineraryRows: ticketItineraryRows, ticketEmoji: ticketEmoji,
    syncTicketItinerary: syncTicketItinerary, syncAllTicketItineraries: syncAllTicketItineraries,
    mapLinkFor: mapLinkFor, mapsSearchLink: mapsSearchLink, setItemGeo: setItemGeo, setStayGeo: setStayGeo,
    dayLabel: dayLabel, setDayLabel: setDayLabel,
    addExpense: addExpense, updateExpense: updateExpense, deleteExpense: deleteExpense,
    totalsByCur: totalsByCur, catTotals: catTotals, totalsText: totalsText,
    addRate: addRate, updateRate: updateRate, deleteRate: deleteRate,
    // v1.2.1 — 💰 아이 용돈
    ensureAllowance: ensureAllowance, setAllowanceCurrency: setAllowanceCurrency,
    addAllowExchange: addAllowExchange, updateAllowExchange: updateAllowExchange, deleteAllowExchange: deleteAllowExchange,
    addAllowReceive: addAllowReceive, updateAllowReceive: updateAllowReceive, deleteAllowReceive: deleteAllowReceive,
    addAllowSpend: addAllowSpend, updateAllowSpend: updateAllowSpend, deleteAllowSpend: deleteAllowSpend,
    addCategory: addCategory, renameCategory: renameCategory, deleteCategory: deleteCategory, reorderCategories: reorderCategories, reorderByGroup: reorderByGroup,
    addPacking: addPacking, updatePacking: updatePacking, togglePacking: togglePacking,
    deletePacking: deletePacking, copyPackingFrom: copyPackingFrom,
    addShopping: addShopping, updateShopping: updateShopping, deleteShopping: deleteShopping,
    addPhotoMeta: addPhotoMeta, updatePhotoMeta: updatePhotoMeta, removePhotoMeta: removePhotoMeta,
    countryByCode: countryByCode, regionById: regionById, visitedRegions: visitedRegions,
    visitedCountries: visitedCountries, toggleRegion: toggleRegion, toggleCountry: toggleCountry,
    addCustomRegion: addCustomRegion,
    exportJson: exportJson, importJson: importJson, replaceRealFromSync: replaceRealFromSync,
    mergeStates: mergeStates, mergeFromSync: mergeFromSync
  };
})(window.FT = window.FT || {});
