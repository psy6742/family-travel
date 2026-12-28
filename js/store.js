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
        syncState: String(o.syncState || '')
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

  function blankState() { return { v: 1, trips: [], currentTripId: null, updatedAt: 0 }; }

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
      geoLabel: String(s.geoLabel || '').trim()
    })).filter((s) => s.name) : [];
    t.photos = t.photos || {}; 
    t.expenses = Array.isArray(t.expenses) ? t.expenses : [];
    // v1.1.8 — 경비 직접 이모지 (기존 데이터에는 없어도 빈 값으로 호환 · 비워 두면 화면이 자동 이모지)
    t.expenses.forEach((e) => { if (e && typeof e === 'object') e.emoji = firstGrapheme(e.emoji || ''); });
    t.expenseCats = (Array.isArray(t.expenseCats) && t.expenseCats.length) ? t.expenseCats : ['식비', '교통', '숙소', '입장료'];
    t.rates = Array.isArray(t.rates) ? t.rates : [];
    t.packing = Array.isArray(t.packing) ? t.packing : [];
    t.packingCats = (Array.isArray(t.packingCats) && t.packingCats.length) ? t.packingCats : ['아이 옷', '어른', '세면/약'];
    t.shopping = Array.isArray(t.shopping) ? t.shopping : [];
    t.stores = (Array.isArray(t.stores) && t.stores.length) ? t.stores : (t.kind === 'domestic' ? ['편의점', '기념품가게', '마트'] : ['돈키호테', '포켓몬센터', '디즈니스토어']);
    t.visits = t.visits && typeof t.visits === 'object' ? t.visits : { countries: [], regions: [] };
    t.visits.countries = Array.isArray(t.visits.countries) ? t.visits.countries : [];
    t.visits.regions = Array.isArray(t.visits.regions) ? t.visits.regions : [];
    t.customRegions = Array.isArray(t.customRegions) ? t.customRegions : [];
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
    return st;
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
    getSettings();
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
        geoLabel: String(r.geoLabel || '').trim()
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
    trip.updatedAt = Date.now();
    save('itinerary');
    return it;
  }
  function deleteItineraryItem(trip, itemId) {
    const idx = trip.itinerary.findIndex((x) => x.id === itemId);
    if (idx < 0) return null;
    const [removed] = trip.itinerary.splice(idx, 1);
    if (trip.itineraryOrder) {
      Object.keys(trip.itineraryOrder).forEach((d) => {
        if (Array.isArray(trip.itineraryOrder[d])) trip.itineraryOrder[d] = trip.itineraryOrder[d].filter((id) => id !== itemId);
      });
    }
    trip.updatedAt = Date.now();
    save('itinerary');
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
      lat: numOrNull(s && s.lat), lng: numOrNull(s && s.lng), geoLabel: String((s && s.geoLabel) || '').trim()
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
    trip.updatedAt = Date.now();
    save('stay');
    return it;
  }
  function deleteStay(trip, id) {
    const i = (trip.stays || []).findIndex((x) => x.id === id);
    if (i < 0) return null;
    const [removed] = trip.stays.splice(i, 1);
    trip.updatedAt = Date.now();
    save('stay');
    return removed;
  }
  /* v1.1.7 — 🗺️ 일정 지도 좌표 저장 (saveQuiet: 지도 화면을 유지한 채 기록만 보관) */
  function setItemGeo(trip, itemId, geo) {
    const it = trip && trip.itinerary ? trip.itinerary.find((x) => x.id === itemId) : null;
    if (!it || !geo) return null;
    const lat = numOrNull(geo.lat), lng = numOrNull(geo.lng);
    if (lat == null || lng == null) return null;
    it.lat = lat; it.lng = lng; it.geoLabel = String(geo.geoLabel || '').trim();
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
    const v = String(label || '').trim();
    if (v) trip.dayLabels[date] = v; else delete trip.dayLabels[date];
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
      emoji: firstGrapheme(e.emoji || '')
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
    trip.updatedAt = Date.now();
    save('expense');
    return it;
  }
  function deleteExpense(trip, id) {
    const i = trip.expenses.findIndex((x) => x.id === id);
    if (i < 0) return;
    trip.expenses.splice(i, 1);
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
    const item = { id: uid('rt'), date: r.date || trip.days[0], label: String(r.label || '').trim() || '환율 메모', text: String(r.text || '').trim(), pay: r.pay === 'card' ? 'card' : 'cash' };
    trip.rates.push(item);
    trip.updatedAt = Date.now();
    save('rate');
    return item;
  }
  function updateRate(trip, id, patch) {
    const it = trip.rates.find((x) => x.id === id);
    if (!it) return null;
    Object.assign(it, patch || {});
    trip.updatedAt = Date.now();
    save('rate');
    return it;
  }
  function deleteRate(trip, id) {
    const i = trip.rates.findIndex((x) => x.id === id);
    if (i < 0) return;
    trip.rates.splice(i, 1);
    trip.updatedAt = Date.now();
    save('rate');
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
    const item = { id: uid('pk'), cat: p.cat || trip.packingCats[0], text: String(p.text || '').trim(), note: String(p.note || '').trim(), done: !!p.done };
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
    trip.updatedAt = Date.now();
    save('packing');
    return it;
  }
  function togglePacking(trip, id) {
    const it = trip.packing.find((x) => x.id === id);
    if (!it) return;
    it.done = !it.done;
    trip.updatedAt = Date.now();
    save('packing');
  }
  function deletePacking(trip, id) {
    const i = trip.packing.findIndex((x) => x.id === id);
    if (i < 0) return;
    trip.packing.splice(i, 1);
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
      trip.packing.push({ id: uid('pk'), cat: p.cat, text: p.text, note: p.note || '', done: false });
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
      memo: String(s.memo || '').trim()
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
    trip.updatedAt = Date.now();
    save('shopping');
    return it;
  }
  function deleteShopping(trip, id) {
    const i = trip.shopping.findIndex((x) => x.id === id);
    if (i < 0) return null;
    const [removed] = trip.shopping.splice(i, 1);
    trip.updatedAt = Date.now();
    save('shopping');
    return removed;
  }

  /* ---------------------------------------------------------- photos (meta only) */
  function addPhotoMeta(trip, itemId, meta) {
    const it = trip.itinerary.find((x) => x.id === itemId);
    if (!it) return null;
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
    trip.updatedAt = Date.now();
    save('photo');
  }

  /* ---------------------------------------------------------- visits / maps */
  function geo() { return window.FT_GEO || { countries: [], koreaRegions: [], catalog: [] }; }
  function countryByCode(code) { return geo().countries.find((c) => c.c === code) || { c: code, n: code, e: code, i2: '', f: '🏳️', lon: 0, lat: 0 }; }
  function regionById(regionId, trip) {
    if (!regionId) return null;
    const k = geo().koreaRegions.find((r) => r.id === regionId);
    if (k) return { id: k.id, name: k.name, c: k.c || 'KOR', lon: k.lon, lat: k.lat, isKorea: true };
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
    const reg = { id: 'r:' + c + ':x' + Date.now().toString(36) + Math.random().toString(36).slice(2, 4), c: c, name: clean, lon: lon != null ? lon : co.lon, lat: lat != null ? lat : co.lat };
    trip.customRegions = trip.customRegions || [];
    trip.customRegions.push(reg);
    return reg;
  }

  /* ---------------------------------------------------------- export / import */
  function exportJson() {
    const st = state();
    return JSON.stringify({ app: 'family-travel', version: 1, exportedAt: new Date().toISOString(), state: { v: 1, trips: st.trips, currentTripId: st.currentTripId, updatedAt: st.updatedAt } }, null, 1);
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
    emit('sync');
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
    getSettings: getSettings, setSettings: setSettings,
    getTrip: getTrip, currentTrip: currentTrip, setCurrentTrip: setCurrentTrip,
    createTrip: createTrip, updateTrip: updateTrip, deleteTrip: deleteTrip,
    sortDay: sortDay, dayItems: dayItems, addItinerary: addItinerary, updateItineraryItem: updateItineraryItem,
    deleteItineraryItem: deleteItineraryItem, moveItineraryItem: moveItineraryItem,
    reorderItinerary: reorderItinerary, swapDays: swapDays,
    staysOnDate: staysOnDate, stayForDate: stayForDate, stayMapLink: stayMapLink, stayPeriodLabel: stayPeriodLabel,
    addStay: addStay, updateStay: updateStay, deleteStay: deleteStay,
    mapLinkFor: mapLinkFor, mapsSearchLink: mapsSearchLink, setItemGeo: setItemGeo, setStayGeo: setStayGeo,
    dayLabel: dayLabel, setDayLabel: setDayLabel,
    addExpense: addExpense, updateExpense: updateExpense, deleteExpense: deleteExpense,
    totalsByCur: totalsByCur, catTotals: catTotals, totalsText: totalsText,
    addRate: addRate, updateRate: updateRate, deleteRate: deleteRate,
    addCategory: addCategory, renameCategory: renameCategory, deleteCategory: deleteCategory, reorderCategories: reorderCategories, reorderByGroup: reorderByGroup,
    addPacking: addPacking, updatePacking: updatePacking, togglePacking: togglePacking,
    deletePacking: deletePacking, copyPackingFrom: copyPackingFrom,
    addShopping: addShopping, updateShopping: updateShopping, deleteShopping: deleteShopping,
    addPhotoMeta: addPhotoMeta, updatePhotoMeta: updatePhotoMeta, removePhotoMeta: removePhotoMeta,
    countryByCode: countryByCode, regionById: regionById, visitedRegions: visitedRegions,
    visitedCountries: visitedCountries, toggleRegion: toggleRegion, toggleCountry: toggleCountry,
    addCustomRegion: addCustomRegion,
    exportJson: exportJson, importJson: importJson, replaceRealFromSync: replaceRealFromSync
  };
})(window.FT = window.FT || {});
