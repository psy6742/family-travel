/* ============================================================
   allowance.js — 💰 아이 용돈 탭 (v1.2.1 · v1.2.2 어른 컴팩트 · v1.2.4 환율 계산기 독립 · v1.2.5 환율 계산기 컴팩트 + 아이 쓴 돈 모달 재디자인)
   · 설정(⚙️)의 '아이 용돈 기능'을 켰을 때만: 아이 모드 상단 [ 💰 용돈 ] 탭 + 어른 모드 경비 분류 줄 끝 [ 아이 용돈 ]
   · v1.2.2 — 어른 모드(폰)는 보통 경비처럼 컴팩트: 슬림 요약 띠 · 경비와 같은 크기의 목록 · 접힌 환전 기록 토글 (아이 모드 💰 용돈 대시보드는 v1.2.1 그대로)
   · v1.2.4 — 💱 환율 계산기는 아이 용돈과 완전 분리 (환전 기록 없이도 동작 · 오늘 기준환율 자동 + 직접 수정) · 어른 쓴 돈 모달에 이모지 칸
   · 해외 여행: 여행지 통화 자동(바꿀 수 있음) · 환전 기록은 원화·환율·최종 외화 세 칸 전부 수기 입력 (자동 계산 없음)
   · 국내 여행: 원화(₩)만 — 받은 돈 기록 + 쓴 돈 기록 (환율·외화 칸 없음)
   · 쓴 돈 기록: 날짜 · 어디서 · 무엇을 · 얼마
   · 저장은 여행 state(t.allowance) 안 → v1.1.9 항목(id)별 자동 합치기(드라이브 동기화)와 그대로 호환
   · 사진·AI 와 무관 (이 파일에는 AI 호출이 한 줄도 없다)
   ============================================================ */
(function (FT) {
  'use strict';
  const S = FT.Store;
  const esc = S.esc;

  const FOREIGN_CURS = ['JPY', 'USD', 'EUR', 'CNY', 'TWD', 'THB', 'VND', 'HKD', 'SGD', 'GBP', 'AUD', 'PHP'];

  /* ---------------------------------------------------------- 통화 */
  function curShort(code) {
    if (code === 'KRW') return '원';
    const n = S.curName(code) || code;
    return n.replace(/화$/, '') || code;
  }
  function curSymOf(code) { return S.curSym(code || 'KRW'); }

  const DEST_RULES = [
    [/도쿄|일본|오사카|교토|후쿠오카|오키나와|삿포로|나고야|요코하마|나라현|JPY|JPN/i, 'JPY'],
    [/미국|뉴욕|로스앤젤레스|라스베이거스|하와이|괌|사이판|샌프란시스코|시애틀|USD|USA/i, 'USD'],
    [/프랑스|파리|이탈리아|로마|스페인|바르셀로나|독일|베를린|뮌헨|네덜란드|암스테르담|오스트리아|비엔나|체코|프라하|포르투갈|리스본|벨기에|브뤼셀|그리스|EUR/i, 'EUR'],
    [/영국|런던|GBP|GBR/i, 'GBP'],
    [/중국|상하이|베이징|북경|칭다오|청도|항저우|청두|CNY|CHN/i, 'CNY'],
    [/대만|타이베이|가오슝|TWD|TWN/i, 'TWD'],
    [/태국|방콕|치앙마이|푸껫|THB|THA/i, 'THB'],
    [/베트남|다낭|하노이|호치민|나트랑|푸꾸옥|VND|VNM/i, 'VND'],
    [/홍콩|HKD|HKG/i, 'HKD'],
    [/싱가포르|SGD|SGP/i, 'SGD'],
    [/호주|시드니|멜버른|브리즈번|AUD|AUS/i, 'AUD'],
    [/필리핀|세부|마닐라|보라카이|PHP|PHL/i, 'PHP']
  ];
  const ISO_CUR = {
    JPN: 'JPY', USA: 'USD', FRA: 'EUR', ITA: 'EUR', ESP: 'EUR', DEU: 'EUR', NLD: 'EUR', AUT: 'EUR', PRT: 'EUR', BEL: 'EUR',
    GRC: 'EUR', FIN: 'EUR', IRL: 'EUR', GBR: 'GBP', CHN: 'CNY', TWN: 'TWD', THA: 'THB', VNM: 'VND', HKG: 'HKD',
    SGP: 'SGD', AUS: 'AUD', PHL: 'PHP'
  };

  /** 해외 여행 → 여행지 통화 자동 (여행 제목·숙소·다녀온 나라에서 알아내고, 설정했던 통화가 있으면 그것)
      v1.2.4 — 읽기만 한다 (ensureAllowance 로 용돈 객체를 만들지 않음 → 환율 계산기·어른 화면과 완전 분리) */
  function detectCurrency(t) {
    if (!t) return 'KRW';
    if (t.kind === 'domestic') return 'KRW';
    const savedCur = (t.allowance && typeof t.allowance === 'object' && t.allowance.cur) ? String(t.allowance.cur).toUpperCase() : '';
    if (savedCur && FOREIGN_CURS.indexOf(savedCur) >= 0) return savedCur;
    const hay = [t.title || '', t.people || '', ((t.stays || []).map((s) => ((s && s.name) || '') + ' ' + ((s && s.address) || '')).join(' '))].join(' ');
    for (const [re, code] of DEST_RULES) { if (re.test(hay)) return code; }
    const codes = new Set();
    ((t.visits && t.visits.countries) || []).forEach((c) => codes.add(c));
    ((t.visits && t.visits.regions) || []).forEach((id) => { const r = S.regionById(id, t); if (r && r.c) codes.add(r.c); });
    for (const c of codes) { if (ISO_CUR[c]) return ISO_CUR[c]; }
    return 'USD';
  }
  function curCode(t) { return t && t.kind === 'domestic' ? 'KRW' : detectCurrency(t); }

  /* v1.2.3 — 어른 모드(폰)에서는 용돈 모달도 보통 경비 입력 모달(.field/.input)처럼 컴팩트한 폰 폼을 쓴다.
     아이 모드(패드)는 v1.2.1 의 큰 .alw-modal 폼 그대로다. */
  function isAdultMode() {
    return !!(typeof document !== 'undefined' && document.body && document.body.getAttribute('data-mode') === 'adult');
  }

  /* ============================================================ v1.2.4 — 💱 환율 계산기 (아이 용돈과 완전 분리)
     · 환전 기록이 없어도 언제든 바로 작동한다 (경비 탭의 독립 도구 · t.allowance 를 읽지도 쓰지도 않는다)
     · 오늘 기준환율: 무료·API 키 없음·상업 이용 가능(출처 표기 조건) Open Access API
         https://open.er-api.com/v6/latest/KRW
       2026-12-30 직접 확인: HTTP 200 · access-control-allow-origin: * · 응답 rates 166개 통화
         (JPY·USD·EUR·CNY·TWD·THB·VND·HKD·SGD·GBP·AUD·PHP 모두 포함)
       · frankfurter(api.frankfurter.app)는 301 로 api.frankfurter.dev/v1 로 넘어가고 v1 deprecation 헤더가 있으며
         ECB 기준이라 TWD·VND 가 없어 쓰지 않는다
       · 약관: 캐시 허용 · 재배포 금지 · 출처 링크 필수 → 계산기 아래에 '환율 제공: Exchange Rate API' 링크
       · 하루 1회 갱신 · 1시간에 1번 이하 요청 권장 → localStorage 'ft_fx_rates_v1' 에 캐시(다음 갱신 시각까지)
     · 오프라인/실패 → 마지막 저장값 · 저장값도 없으면 내장 참고 기본값(화면에 '기본값' 이라고 표시)
     · 환율 숫자를 직접 고쳐 쓰면 그 값으로 계산 · '기준값으로' 를 누르면 기준환율로 되돌아간다 */
  const FX_API = 'https://open.er-api.com/v6/latest/KRW';
  const FX_CACHE_KEY = 'ft_fx_rates_v1';
  const FX_LAST_CUR_KEY = 'ft_fx_cur_v1';
  const FX_TIMEOUT_MS = 8000;
  const FX_CACHE_MS = 24 * 60 * 60 * 1000;
  /* 기준환율을 한 번도 받지 못한 기기(오프라인 첫 사용)에서만 쓰는 참고용 기본값 — 원/현지 1단위. 화면에 '기본값'으로 표시 */
  const FX_FALLBACK = { JPY: 9.0, USD: 1350, EUR: 1450, CNY: 195, TWD: 42, THB: 40, VND: 0.052, HKD: 172, SGD: 1000, GBP: 1750, AUD: 880, PHP: 23 };
  const FX_SOURCE = 'ExchangeRate-API';
  const FX_LINK = 'https://www.exchangerate-api.com';

  function fxLoadCache() {
    try {
      const o = JSON.parse(localStorage.getItem(FX_CACHE_KEY) || 'null');
      if (o && o.krwPer && typeof o.krwPer === 'object' && Number(o.fetchedAt) > 0) return o;
    } catch (e) { /* ignore */ }
    return null;
  }
  function fxSaveCache(o) {
    try { localStorage.setItem(FX_CACHE_KEY, JSON.stringify(o)); } catch (e) { /* ignore */ }
  }
  function fxCacheFresh(c) {
    if (!c) return false;
    const now = Date.now();
    if (now - Number(c.fetchedAt) < FX_CACHE_MS * 0.97) {
      // API 가 알려 준 다음 갱신 시각(+1시간 여유)이 있으면 그 전까지만 신선하다고 본다
      const next = Number(c.nextUpdate) * 1000;
      if (!next || now < next + 3600 * 1000) return true;
    }
    return false;
  }
  function fxFallbackRates() {
    const krwPer = {};
    FOREIGN_CURS.forEach((c) => { if (FX_FALLBACK[c]) krwPer[c] = FX_FALLBACK[c]; });
    return { base: 'KRW', krwPer: krwPer, fetchedAt: 0, nextUpdate: Math.floor(Date.now() / 1000), source: 'fallback' };
  }
  /** 지금 쓸 기준환율 묶음: { krwPer, source: 'cache'|'fallback', updatedAt(unix), fetchedAt } */
  function fxRates() {
    const c = fxLoadCache();
    if (c) return Object.assign({}, c, { source: 'cache' });
    return fxFallbackRates();
  }
  /** 기준환율을 API 에서 받아 캐시한다. 실패하면 null (오프라인·차단·형식 오류) */
  async function fxFetchRates() {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), FX_TIMEOUT_MS) : null;
    try {
      const res = await fetch(FX_API, { method: 'GET', cache: 'no-store', signal: ctrl ? ctrl.signal : undefined });
      if (timer) clearTimeout(timer);
      if (!res.ok) return null;
      const data = await res.json();
      if (!data || data.result !== 'success' || !data.rates) return null;
      const krwPer = {};
      FOREIGN_CURS.forEach((code) => {
        const r = Number(data.rates[code]);
        if (r > 0) krwPer[code] = 1 / r;   // 1 KRW = r 현지통화 → 1 현지통화 = 1/r 원
      });
      if (!Object.keys(krwPer).length) return null;
      const out = {
        base: 'KRW', krwPer: krwPer,
        updatedAt: Number(data.time_last_update_unix) || Math.floor(Date.now() / 1000),
        nextUpdate: Number(data.time_next_update_unix) || 0,
        fetchedAt: Date.now(), source: 'live'
      };
      fxSaveCache(out);
      return out;
    } catch (e) {
      if (timer) clearTimeout(timer);
      return null;
    }
  }
  /** 원/현지 1단위 환율 표시 문자열 (JPY 8.184 · USD 1,331.56 · VND 0.0513) */
  function fxRateText(rate) {
    const n = Number(rate) || 0;
    const comma = (s) => { const a = s.split('.'); a[0] = a[0].replace(/\B(?=(\d{3})+(?!\d))/g, ','); return a.join('.'); };
    if (n >= 100) return comma((Math.round(n * 100) / 100).toFixed(2).replace(/\.?0+$/, ''));
    if (n >= 1) return (Math.round(n * 1000) / 1000).toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
    return (Math.round(n * 10000) / 10000).toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
  }
  function fxKrwOf(rate, amount) {
    const r = Number(rate), v = Number(amount);
    if (!(r > 0) || !(v > 0)) return 0;
    return Math.round(v * r);
  }
  function fxTimeText(unix) {
    if (!unix) return '';
    const d = new Date(Number(unix) * 1000);
    if (isNaN(d.getTime())) return '';
    const p2 = (x) => String(x).padStart(2, '0');
    return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes());
  }
  function fxCurOptions(sel) {
    return S.CURRENCIES.filter((c) => c.code !== 'KRW').map((c) =>
      '<option value="' + c.code + '"' + (c.code === sel ? ' selected' : '') + '>' + esc(c.sym + ' ' + c.name + ' (' + c.code + ')') + '</option>').join('');
  }
  function fxDefaultCur(t) {
    if (t && t.kind !== 'domestic') {
      const det = detectCurrency(t);
      if (FOREIGN_CURS.indexOf(det) >= 0) return det;
    }
    try {
      const last = String(localStorage.getItem(FX_LAST_CUR_KEY) || '').toUpperCase();
      if (FOREIGN_CURS.indexOf(last) >= 0) return last;
    } catch (e) { /* ignore */ }
    return 'JPY';
  }
  function fxParseAmount(v) {
    const raw = String(v == null ? '' : v).replace(/[^0-9.]/g, '');
    if (!raw) return 0;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }
  function fxParseRate(v) {
    const raw = String(v == null ? '' : v).replace(/,/g, '').replace(/[^0-9.]/g, '');
    if (!raw) return 0;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  /* v1.2.5 — 💱 환율 계산기 컴팩트 개편
     · 통화 드롭다운 + 여행 기본 통화로(한 줄) · 여행 지역 자동 설정 칩 · 큰 금액 입력 + 단위
     · 빠른 금액 칩 4개(100·500·1,000·5,000) · 한 줄 결과 박스 · 작은 출처 한 줄(누르면 환율 직접 수정 인라인)
     · 하단 [닫기] [＋ 이 금액으로 경비 추가] → 환산한 현지 금액·통화·환율 메모를 채워 경비 추가 모달로 이어짐
     · 아이 용돈(t.allowance)과는 계속 완전 분리 */
  function fxMemoUnit(code) { return (code === 'JPY' || code === 'VND') ? 100 : 1; }
  function fxMemoAmount(rate, code) {
    const n = fxMemoUnit(code);
    const raw = (Number(rate) || 0) * n;
    if (!(raw > 0)) return 0;
    return raw >= 10 ? Math.round(raw) : Math.round(raw * 100) / 100;
  }
  function fxRatePerText(rate, code) {
    const n = fxMemoUnit(code);
    return S.fmtNum(n) + curShort(code) + ' = ' + S.fmtNum(fxMemoAmount(rate, code)) + '원';
  }
  function fxDateText(unix) {
    if (!unix) return '';
    const d = new Date(Number(unix) * 1000);
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '.' + (d.getMonth() + 1) + '.' + d.getDate();
  }
  function fxTripCur(t) {
    if (!t || t.kind === 'domestic') return '';
    const det = detectCurrency(t);
    return FOREIGN_CURS.indexOf(det) >= 0 ? det : '';
  }

  function openFxCalculator() {
    const t = S.currentTrip();
    const tCur = fxTripCur(t);
    let cur = tCur || fxDefaultCur(t);
    let base = fxRates();             // { krwPer, source, updatedAt, fetchedAt }
    let loading = false;
    let fetchFailed = false;
    let override = 0;                 // 사용자가 직접 고친 환율 (0 = 기준환율 그대로)
    const QUICK = [100, 500, 1000, 5000];
    const body =
      '<div class="fx-top">' +
        '<label class="fx-curfield"><span class="fx-top-lb">통화</span>' +
          '<select class="input fx-cursel" id="fxCur" aria-label="현지 통화 고르기">' + fxCurOptions(cur) + '</select></label>' +
        '<button class="fx-tripcur" type="button" id="fxTripCur" title="여행 지역에 맞는 기본 통화로 바꾸기">여행 기본 통화로</button>' +
      '</div>' +
      '<div class="fx-autochip" id="fxAutoChip"></div>' +
      '<label class="fx-amtfield"><span class="fx-top-lb">금액</span>' +
        '<div class="fx-amtrow">' +
          '<input class="fx-amt" id="fxAmount" inputmode="decimal" autocomplete="off" placeholder="예: 500" aria-label="현지 금액">' +
          '<span class="fx-amt-unit" id="fxUnitShown">엔</span>' +
        '</div></label>' +
      '<div class="fx-chips" role="group" aria-label="빠른 금액">' +
        QUICK.map((n) => '<button class="fx-chip" type="button" data-fx-amt="' + n + '">' + S.fmtNum(n) + '</button>').join('') +
      '</div>' +
      '<div class="fx-result" id="fxResult" aria-live="polite">' +
        '<div class="fx-res-val" id="fxResVal">금액을 넣으면 원화로 바로 알려 드려요</div>' +
        '<div class="fx-res-sub" id="fxResSub"></div>' +
      '</div>' +
      '<div class="fx-credit">' +
        '<button class="fx-credit-rate" type="button" id="fxRateToggle" aria-expanded="false" aria-controls="fxEditRow" title="누르면 환율을 직접 고칠 수 있어요"><span id="fxRateLine">–</span><i aria-hidden="true">✎</i></button>' +
        '<span class="fx-credit-dot" aria-hidden="true">·</span><span id="fxDateLine">오늘 기준</span>' +
        '<span class="fx-credit-dot" aria-hidden="true">·</span><a href="' + FX_LINK + '" target="_blank" rel="noopener" data-native="1">' + FX_SOURCE + '</a>' +
      '</div>' +
      '<div class="fx-editrow" id="fxEditRow" hidden>' +
        '<label class="fx-ratef"><span>환율 직접 입력 (원/<span id="fxUnitEdit">엔</span>)</span>' +
          '<input class="input" id="fxRateInput" inputmode="decimal" autocomplete="off" placeholder="예: 9.2" aria-label="환율 직접 입력"></label>' +
        '<button class="btn soft sm fx-rate-reset" type="button" id="fxRateReset" hidden>기준값으로</button>' +
      '</div>' +
      '<div class="fx-foot">' +
        '<button class="fx-close" type="button" id="fxClose">닫기</button>' +
        '<button class="fx-add" type="button" id="fxAddExpense">＋ 이 금액으로 경비 추가</button>' +
      '</div>';
    const sh = FT.UI.openSheet({
      kicker: '💱 환율 계산기' + (t && t.title ? ' · ' + t.title : ''),
      title: '환율 계산기',
      body: body
    });
    const $ = (q) => sh.sheet.querySelector(q);
    const elCur = $('#fxCur'), elTripCur = $('#fxTripCur'), elAutoChip = $('#fxAutoChip');
    const elRateIn = $('#fxRateInput'), elRateReset = $('#fxRateReset'), elAmount = $('#fxAmount');
    const elResVal = $('#fxResVal'), elResSub = $('#fxResSub'), elBox = $('#fxResult');
    const elEditRow = $('#fxEditRow'), elRateToggle = $('#fxRateToggle'), elRateLine = $('#fxRateLine'), elDateLine = $('#fxDateLine');
    const chips = Array.from(sh.sheet.querySelectorAll('[data-fx-amt]'));

    function baseRateFor(code) {
      const r = base && base.krwPer ? Number(base.krwPer[code]) : 0;
      return r > 0 ? r : 0;
    }
    function effectiveRate() { return override > 0 ? override : baseRateFor(cur); }
    function paintLabels() {
      const unit = curShort(cur);
      $('#fxUnitShown').textContent = unit;
      $('#fxUnitEdit').textContent = unit;
      if (tCur) {
        elAutoChip.textContent = '여행 지역 자동 설정 → ' + S.curName(tCur) + ' (' + tCur + ')' + (cur !== tCur ? ' · 지금은 ' + S.curName(cur) + ' (' + cur + ')' : '');
        elTripCur.hidden = false;
        elTripCur.classList.toggle('on', cur === tCur);
      } else {
        elAutoChip.textContent = '국내 여행 · 해외 통화를 골라 계산해 보세요';
        elTripCur.hidden = true;
      }
    }
    function paintCredit() {
      const rate = effectiveRate();
      elRateLine.textContent = rate > 0 ? fxRatePerText(rate, cur) : '환율 확인 중';
      let when;
      if (override > 0) when = '직접 입력한 환율';
      else if (loading) when = '불러오는 중…';
      else if (base && (base.source === 'live' || base.source === 'cache') && base.updatedAt) when = fxDateText(base.updatedAt) + ' 기준' + (fetchFailed ? ' · 저장값' : '');
      else if (base && base.source === 'cache') when = '저장된 기준환율';
      else when = (fetchFailed ? '불러오지 못했어요 · 기본값 참고' : '기본값 참고');
      elDateLine.textContent = when;
      elRateReset.hidden = !(override > 0);
    }
    function paintInfo(resetInput) {
      paintLabels();
      paintCredit();
      if (resetInput) {
        const b = baseRateFor(cur);
        elRateIn.value = override > 0 ? String(override) : (b > 0 ? fxRateText(b) : '');
      }
    }
    function update() {
      const amt = fxParseAmount(elAmount.value);
      const rate = effectiveRate();
      if (amt > 0) {
        if (rate > 0) {
          const krw = fxKrwOf(rate, amt);
          elResVal.textContent = '₩' + fmt(krw);
          elResSub.textContent = fmt(amt) + curSymOf(cur) + ' × ' + fxRateText(rate) + '원/' + curShort(cur);
          elBox.classList.add('has');
        } else {
          elResVal.textContent = '환율을 먼저 넣어 주세요';
          elResSub.textContent = '';
          elBox.classList.remove('has');
        }
      } else {
        elResVal.textContent = '금액을 넣으면 원화로 바로 알려 드려요';
        elResSub.textContent = '';
        elBox.classList.remove('has');
      }
      chips.forEach((c) => c.classList.toggle('on', amt > 0 && Number(c.getAttribute('data-fx-amt')) === amt));
    }
    function refreshAll() { paintInfo(true); update(); }

    elCur.addEventListener('change', () => {
      cur = FOREIGN_CURS.indexOf(elCur.value) >= 0 ? elCur.value : 'JPY';
      override = 0;
      try { localStorage.setItem(FX_LAST_CUR_KEY, cur); } catch (e) { /* ignore */ }
      refreshAll();
    });
    elTripCur.addEventListener('click', () => {
      if (!tCur) return;
      cur = tCur;
      override = 0;
      elCur.value = cur;
      try { localStorage.setItem(FX_LAST_CUR_KEY, cur); } catch (e) { /* ignore */ }
      refreshAll();
    });
    elRateToggle.addEventListener('click', () => {
      const opening = elEditRow.hidden;
      elEditRow.hidden = !opening;
      elRateToggle.setAttribute('aria-expanded', opening ? 'true' : 'false');
      if (opening) {
        paintInfo(true);
        try { elRateIn.focus(); elRateIn.select(); } catch (e) { /* ignore */ }
      }
    });
    elRateIn.addEventListener('input', () => {
      const r = fxParseRate(elRateIn.value);
      const b = baseRateFor(cur);
      override = (r > 0 && Math.abs(r - b) > 1e-9) ? r : 0;
      paintCredit();
      update();
    });
    elRateReset.addEventListener('click', () => {
      override = 0;
      paintInfo(true); update();
      try { elRateIn.focus(); } catch (e) { /* ignore */ }
    });
    chips.forEach((c) => c.addEventListener('click', () => {
      const n = Number(c.getAttribute('data-fx-amt')) || 0;
      elAmount.value = S.fmtNum(n);
      update();
    }));
    elAmount.addEventListener('input', update);
    $('#fxClose').addEventListener('click', () => sh.close());
    $('#fxAddExpense').addEventListener('click', () => {
      const amt = fxParseAmount(elAmount.value);
      const rate = effectiveRate();
      if (!(amt > 0) || !(rate > 0)) {
        FT.UI.toast('금액을 먼저 넣어 주세요');
        try { elAmount.focus(); } catch (e) { /* ignore */ }
        return;
      }
      const days = (t && Array.isArray(t.days)) ? t.days : [];
      const today = S.todayIso();
      const dateVal = days.indexOf(today) >= 0 ? today : (days[0] || today);
      const memoRate = fxMemoAmount(rate, cur);
      const prefill = { amount: amt, cur: cur, rateMemo: String(memoRate), date: dateVal, krw: fxKrwOf(rate, amt) };
      sh.close();
      if (FT.Adult && typeof FT.Adult.openExpenseForm === 'function') FT.Adult.openExpenseForm(null, prefill);
      else FT.UI.toast('경비 추가 창을 열지 못했어요');
    });

    refreshAll();
    // 캐시가 신선하면 그대로 쓰고, 아니면 오늘 기준환율을 한 번 받아 온다 (실패해도 저장값/기본값으로 계속 동작)
    const cached = fxLoadCache();
    if (!fxCacheFresh(cached)) {
      loading = true; paintInfo(true);
      fxFetchRates().then((fresh) => {
        loading = false;
        if (sh.closed) return;
        if (fresh) { base = fresh; fetchFailed = false; }
        else { fetchFailed = true; }
        refreshAll();
      });
    }
    return sh;
  }

  function totals(t) {
    const a = S.ensureAllowance(t);
    const spend = a.spends.reduce((x, s) => x + (Number(s.amount) || 0), 0);
    if (t.kind === 'domestic') {
      const recv = a.receives.reduce((x, r) => x + (Number(r.amount) || 0), 0);
      return { cur: 'KRW', exch: recv, received: recv, krw: recv, spend: spend, left: recv - spend, nEx: a.receives.length, nSp: a.spends.length };
    }
    const exch = a.exchanges.reduce((x, e) => x + (Number(e.foreign) || 0), 0);
    const krw = a.exchanges.reduce((x, e) => x + (Number(e.krw) || 0), 0);
    return { cur: curCode(t), exch: exch, received: exch, krw: krw, spend: spend, left: exch - spend, nEx: a.exchanges.length, nSp: a.spends.length };
  }

  function fmt(n) { return S.fmtNum(Math.abs(Number(n) || 0)); }
  function parts(iso) {
    const d = new Date(String(iso) + 'T00:00:00');
    if (isNaN(d.getTime())) return { md: String(iso || ''), wd: '', shortWd: '', iso: iso };
    const wd = ['일', '월', '화', '수', '목', '금', '토'][d.getDay()] || '';
    return { md: (d.getMonth() + 1) + '/' + d.getDate(), wd: wd + '요일', shortWd: wd, iso: iso };
  }
  function defaultDate(t) {
    const today = S.todayIso();
    if ((t.days || []).indexOf(today) >= 0) return today;
    return (t.days && t.days[0]) || t.start || today;
  }
  function sortByDate(list) {
    return (list || []).slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (Number(a.updatedAt) || 0) - (Number(b.updatedAt) || 0)));
  }

  /* ---------------------------------------------------------- 모양 조각 */
  const PIGGY = '' +
    '<svg viewBox="0 0 64 64" aria-hidden="true">' +
      '<ellipse cx="32" cy="58" rx="23" ry="3.6" fill="#E3AC98" opacity=".55"/>' +
      '<rect x="17" y="45" width="9" height="11" rx="4.5" fill="#E88A72"/>' +
      '<rect x="39" y="45" width="9" height="11" rx="4.5" fill="#E88A72"/>' +
      '<path d="M51 32c6-2 8 3 4 6s-7-1-3-5" fill="none" stroke="#C25A3D" stroke-width="2.6" stroke-linecap="round"/>' +
      '<path d="M21 20l4-11 11 6z" fill="#E88A72" stroke="#C25A3D" stroke-width="1.7" stroke-linejoin="round"/>' +
      '<ellipse cx="31" cy="34" rx="21" ry="17" fill="#F6A68F" stroke="#C25A3D" stroke-width="2"/>' +
      '<ellipse cx="29" cy="40" rx="13" ry="7.5" fill="#FBC4B2" opacity=".7"/>' +
      '<rect x="25" y="20" width="14" height="4" rx="2" fill="#9E4730"/>' +
      '<ellipse cx="12" cy="36" rx="6.5" ry="5.2" fill="#E88A72" stroke="#C25A3D" stroke-width="1.6"/>' +
      '<circle cx="10.5" cy="35" r="1.15" fill="#9E4730"/><circle cx="14" cy="35" r="1.15" fill="#9E4730"/>' +
      '<circle cx="26" cy="30" r="2.3" fill="#3A2620"/>' +
      '<ellipse cx="28" cy="39" rx="4.2" ry="2.2" fill="#E77B63" opacity=".45"/>' +
      '<circle cx="43" cy="13" r="7.5" fill="#FFD37E" stroke="#C98B2E" stroke-width="1.6"/>' +
      '<text x="43" y="16.8" text-anchor="middle" font-size="9.5" font-family="Arial, Helvetica, sans-serif" font-weight="700" fill="#8A5A1C">₩</text>' +
    '</svg>';

  const SPEND_EMOJI = [
    [/딸기|모찌/, '🍓'], [/젤리|사탕|캔디|구미/, '🍬'], [/가챠/, '🎁'],
    [/포켓몬|피카츄|피규어|인형|키링|열쇠고리|스티커|카드|캐릭터/, '🎁'],
    [/라멘|우동|소바|파스타|국수|면/, '🍜'], [/아이스크림|젤라또|빙수/, '🍦'],
    [/음료|주스|콜라|커피|밀크티|차($|\s)/, '🥤'], [/과자|팝콘|간식|빵|쿠키|초코/, '🍿'],
    [/책|문구|노트|필기구|펜($|\s)/, '📚'], [/옷|모자|양말|신발/, '👕'], [/장난감|블록|레고|완구/, '🧸']
  ];
  function spendEmoji(s) {
    if (s && s.emoji) return s.emoji;
    const item = String((s && s.item) || '');
    for (const [re, e] of SPEND_EMOJI) { if (re.test(item)) return e; }
    return '🛍️';
  }

  function currencySelectHTML(t, cur) {
    const opts = FOREIGN_CURS.map((code) => '<option value="' + code + '"' + (code === cur ? ' selected' : '') + '>' + esc(curSymOf(code) + ' ' + curShort(code)) + '</option>').join('');
    return '<select class="alw-cursel" id="alwCurSel" aria-label="용돈 통화 바꾸기" title="용돈 통화 바꾸기">' + opts + '</select>';
  }

  /* ---------------------------------------------------------- 위쪽 요약 */
  function heroHTML(t) {
    const dom = t.kind === 'domestic';
    const tt = totals(t);
    const cur = tt.cur;
    const sym = curSymOf(cur);
    const pctRaw = tt.exch > 0 ? Math.round(tt.spend / tt.exch * 100) : (tt.spend > 0 ? 100 : 0);
    const pct = Math.max(0, Math.min(100, pctRaw));
    let sub;
    if (!tt.nEx && !tt.nSp) sub = dom ? '받은 용돈을 적어 보세요!' : '첫 환전을 적어 보세요!';
    else if (tt.left >= 0) sub = tt.nSp > 0 ? ('기념품 ' + tt.nSp + '개를 사고도 ' + sym + fmt(tt.left) + '이 남았어요!') : ('아직 안 썼어요 · ' + sym + fmt(tt.left) + '이 남았어요!');
    else sub = sym + fmt(tt.left) + '을 더 썼어요!';

    let tiles;
    if (dom) {
      tiles = '<div class="alw-tile exch"><div class="alw-tile-top"><span class="ic">🪙</span>받은 돈</div>' +
          '<div class="alw-tile-val">' + sym + fmt(tt.received) + '</div>' +
          '<div class="alw-tile-sub">' + (tt.nEx ? '용돈 ' + tt.nEx + '번 받았어요' : '아직 받은 돈이 없어요') + '</div></div>' +
        '<div class="alw-tile spend"><div class="alw-tile-top"><span class="ic">🛍️</span>쓴 돈</div>' +
          '<div class="alw-tile-val">' + sym + fmt(tt.spend) + '</div>' +
          '<div class="alw-tile-sub">기념품 ' + tt.nSp + '개</div></div>';
    } else {
      const a = S.ensureAllowance(t);
      const last = sortByDate(a.exchanges).pop();
      const lastRate = last && last.rate ? (last.rate + (last.rateUnit || ('원/' + curShort(cur)))) : '';
      tiles = '<div class="alw-tile exch"><div class="alw-tile-top"><span class="ic">💱</span>환전</div>' +
          '<div class="alw-tile-val">' + sym + fmt(tt.exch) + '</div>' +
          '<div class="alw-tile-sub">' + a.exchanges.length + '건' + (lastRate ? ' · ' + esc(lastRate) : '') + '</div></div>' +
        '<div class="alw-tile spend"><div class="alw-tile-top"><span class="ic">🇰🇷</span>우리 돈</div>' +
          '<div class="alw-tile-val">₩' + fmt(tt.krw) + '</div>' +
          '<div class="alw-tile-sub">바꾼 원화</div></div>';
    }

    return '<section class="alw-hero" aria-label="용돈 요약">' +
        '<div class="alw-hero-l">' +
          '<div class="alw-piggy">' + PIGGY + '</div>' +
          '<div class="alw-hero-t">' +
            '<div class="alw-bal-lb">🐷 남은 용돈' + (dom ? '' : currencySelectHTML(t, cur)) + '</div>' +
            '<div class="alw-bal"><small>' + sym + '</small>' + (tt.left < 0 ? '−' : '') + fmt(tt.left) + '</div>' +
            '<div class="alw-bal-sub">' + esc(sub) + '</div>' +
          '</div>' +
        '</div>' +
        '<div class="alw-prog">' +
          '<div class="alw-prog-top"><span class="lb">🪙 용돈 사용량</span><span class="alw-pct">' + pctRaw + '% 썼어요</span></div>' +
          '<div class="alw-bar" role="img" aria-label="' + esc((dom ? '받은 돈 ' : '환전 ') + sym + fmt(tt.exch) + ' 중 ' + sym + fmt(tt.spend) + ' 씀') + '">' +
            '<span class="alw-bar-fill" style="width:' + pct + '%"></span>' +
            '<span class="alw-bar-pig" style="left:' + pct + '%">🐷</span>' +
          '</div>' +
          '<div class="alw-legend">' +
            '<span class="alw-lg spent"><i></i>쓴 돈 <b>' + sym + fmt(tt.spend) + '</b></span>' +
            '<span class="alw-lg left"><i></i>남은 돈 <b>' + sym + fmt(tt.left) + '</b></span>' +
          '</div>' +
        '</div>' +
        '<div class="alw-tiles">' + tiles + '</div>' +
      '</section>';
  }

  /* ---------------------------------------------------------- 왼쪽: 환전 기록 (해외) / 받은 돈 기록 (국내) */
  function exchangeCardHTML(t) {
    const a = S.ensureAllowance(t);
    const cur = curCode(t);
    const sym = curSymOf(cur);
    const unit = curShort(cur);
    const list = sortByDate(a.exchanges);
    const rows = list.length ? list.map((e) => {
      const p = parts(e.date);
      return '<button class="alw-exrow" type="button" data-act="allow-exchange-edit" data-id="' + esc(e.id) + '" aria-label="' + esc((e.place || '환전한 곳') + ' 환전 기록 고치기') + '">' +
          '<span class="alw-exrow-top">' +
            '<span class="alw-datepill">' + esc(p.md) + ' (' + esc(p.shortWd) + ')</span>' +
            '<span class="alw-ex-place">' + esc(e.place || '환전한 곳') + '</span>' +
            '<span class="alw-hand">✍️ 직접 입력</span>' +
          '</span>' +
          '<span class="alw-ex3">' +
            '<span class="alw-excell"><span class="clb">원화</span><b>' + fmt(e.krw) + '원</b><small>바꾼 우리 돈</small></span>' +
            '<span class="alw-excell"><span class="clb">적용 환율</span><b>' + esc(e.rate) + esc(e.rateUnit || ('원/' + unit)) + '</b><small>그날 환전소 환율</small></span>' +
            '<span class="alw-excell last"><span class="clb">최종 받은 외화</span><b>' + sym + fmt(e.foreign) + '</b><small>실제로 받은 돈</small></span>' +
          '</span>' +
        '</button>';
    }).join('') : '<div class="alw-exempty">아직 환전 기록이 없어요.<br>아래 버튼으로 첫 환전을 적어 보세요!</div>';

    return '<section class="alw-card exch" aria-label="환전 기록">' +
        '<div class="alw-card-h">' +
          '<span class="alw-h-ico">💱</span>' +
          '<div class="alw-h-t"><h2>환전 기록</h2><p>수수료 포함 · 직접 적은 금액 그대로</p></div>' +
          '<span class="alw-count">' + a.exchanges.length + '건</span>' +
        '</div>' +
        '<div class="alw-exlist">' + rows + '</div>' +
        '<div class="alw-spacer"></div>' +
        '<button class="alw-add wfull" type="button" data-act="allow-exchange-add"><span class="plus">+</span>환전 추가</button>' +
        '<div class="alw-adultnote"><span class="txt"><span class="lk">🔒</span>어른 모드 <b>경비 → 아이 용돈</b>에서도 보고 고칠 수 있어요</span></div>' +
      '</section>';
  }

  function receiveCardHTML(t) {
    const a = S.ensureAllowance(t);
    const list = sortByDate(a.receives);
    const rows = list.length ? list.map((r) => {
      const p = parts(r.date);
      return '<button class="alw-exrow" type="button" data-act="allow-receive-edit" data-id="' + esc(r.id) + '" aria-label="' + esc((r.place || '받은 곳') + ' 받은 돈 고치기') + '">' +
          '<span class="alw-exrow-top">' +
            '<span class="alw-datepill">' + esc(p.md) + ' (' + esc(p.shortWd) + ')</span>' +
            '<span class="alw-ex-place">' + esc(r.place || '받은 곳') + '</span>' +
            '<span class="alw-hand">✍️ 직접 입력</span>' +
          '</span>' +
          '<span class="alw-ex3 one">' +
            '<span class="alw-excell last"><span class="clb">원화</span><b>' + fmt(r.amount) + '원</b><small>받은 용돈</small></span>' +
          '</span>' +
        '</button>';
    }).join('') : '<div class="alw-exempty">아직 받은 돈 기록이 없어요.<br>아래 버튼으로 받은 용돈을 적어 보세요!</div>';

    return '<section class="alw-card exch" aria-label="받은 돈 기록">' +
        '<div class="alw-card-h">' +
          '<span class="alw-h-ico">🪙</span>' +
          '<div class="alw-h-t"><h2>받은 돈 기록</h2><p>누가 · 언제 · 얼마</p></div>' +
          '<span class="alw-count">' + a.receives.length + '번</span>' +
        '</div>' +
        '<div class="alw-exlist">' + rows + '</div>' +
        '<div class="alw-spacer"></div>' +
        '<button class="alw-add wfull" type="button" data-act="allow-receive-add"><span class="plus">+</span>받은 돈 추가</button>' +
        '<div class="alw-adultnote"><span class="txt"><span class="lk">🔒</span>어른 모드 <b>경비 → 아이 용돈</b>에서도 보고 고칠 수 있어요</span></div>' +
      '</section>';
  }

  /* ---------------------------------------------------------- 오른쪽: 쓴 돈 기록 */
  function spendCardHTML(t) {
    const a = S.ensureAllowance(t);
    const tt = totals(t);
    const sym = curSymOf(tt.cur);
    const list = sortByDate(a.spends);
    const groups = [];
    list.forEach((s) => {
      const g = groups[groups.length - 1];
      if (g && g.date === s.date) g.items.push(s); else groups.push({ date: s.date, items: [s] });
    });
    const rows = groups.length ? groups.map((g) => {
      const p = parts(g.date);
      return '<div class="alw-sgroup">' +
          '<div class="alw-sdate"><b>' + esc(p.md) + '</b><span>' + esc(p.wd) + '</span></div>' +
          '<div class="alw-srows">' +
            g.items.map((s) =>
              '<button class="alw-srow" type="button" data-act="allow-spend-edit" data-id="' + esc(s.id) + '" aria-label="' + esc((s.item || '쓴 돈') + ' 고치기') + '">' +
                '<span class="alw-sico">' + esc(spendEmoji(s)) + '</span>' +
                '<span class="alw-stxt"><b>' + esc(s.item || '기념품') + '</b><small><i class="locdot" aria-hidden="true"></i>' + esc(s.place || '어디서 샀는지') + '</small></span>' +
                '<span class="alw-samt">' + sym + fmt(s.amount) + '</span>' +
              '</button>').join('') +
          '</div>' +
        '</div>';
    }).join('') : '<div class="alw-sempty">아직 쓴 돈이 없어요.<br>오른쪽 위 <b>＋ 쓴 돈 추가</b>로 첫 기록을 적어 보세요!</div>';

    return '<section class="alw-card spend" aria-label="쓴 돈 기록">' +
        '<div class="alw-card-h">' +
          '<span class="alw-h-ico">🛍️</span>' +
          '<div class="alw-h-t"><h2>쓴 돈 기록</h2><p>언제 · 어디서 · 무엇을 · 얼마</p></div>' +
          '<span class="alw-count">' + a.spends.length + '개</span>' +
          '<button class="alw-add" type="button" data-act="allow-spend-add"><span class="plus">+</span>쓴 돈 추가</button>' +
        '</div>' +
        '<div class="alw-list">' + rows + '</div>' +
        '<div class="alw-total"><span>쓴 돈 모두 <b>' + a.spends.length + '개</b></span><span>합계 <b>' + sym + fmt(tt.spend) + '</b></span></div>' +
      '</section>';
  }

  /* ---------------------------------------------------------- 본문 (아이 모드 / 어른 모드) */
  function kidBody(t) {
    const dom = t.kind === 'domestic';
    return '<div class="kid-body alw-body">' + heroHTML(t) +
      '<div class="alw-cols">' + (dom ? receiveCardHTML(t) : exchangeCardHTML(t)) + spendCardHTML(t) + '</div>' +
      '</div>';
  }

  /* ---------------------------------------------------------- 어른 모드: 콤팩트 (v1.2.2)
     폰 어른 모드에서는 아이 화면처럼 큰 저금통·환전 기록 카드를 쓰지 않는다.
     보통 경비 항목과 같은 크기의 목록(.elist / .erow)으로만 보여 준다.
     · 위: 경비 탭과 같은 고정 슬림 버튼 [＋ 쓴 돈 추가] [＋ 환전 추가] (국내는 [＋ 받은 돈 추가])
     · 요약: 한 줄 슬림 띠 (남은 용돈 · 환전(받은 돈) · 쓴 돈 · 우리 돈) + 통화 선택
     · 쓴 돈 내역: 경비 세부내역과 똑같은 행 (이모지 · 무엇을 · 날짜·어디서 · 금액) → 누르면 고치기/삭제
     · 환전 기록(국내는 받은 돈 기록): 접힌 한 줄 토글 → 펼치면 같은 크기의 행 → 누르면 고치기/삭제
     아이 모드(kidBody)는 이 함수를 쓰지 않는다 — v1.2.1 그대로. */
  let adultXOpen = false;

  function adultSpendRowHTML(s, sym) {
    const p = parts(s.date);
    return '<li><button class="erow" type="button" data-act="allow-spend-edit" data-id="' + esc(s.id) + '" aria-label="' + esc((s.item || '기념품') + ' 고치기') + '">' +
      '<span class="eico">' + esc(spendEmoji(s)) + '</span>' +
      '<span class="etxt"><span class="etop"><b>' + esc(s.item || '기념품') + '</b></span>' +
        '<small>' + esc(p.md + ' (' + p.shortWd + ')') + (s.place ? ' · ' + esc(s.place) : '') + '</small>' +
      '</span>' +
      '<span class="eamt">' + esc(sym + fmt(s.amount)) + '</span></button></li>';
  }
  function adultExRowHTML(e, sym, unit) {
    const p = parts(e.date);
    return '<li><button class="erow" type="button" data-act="allow-exchange-edit" data-id="' + esc(e.id) + '" aria-label="' + esc((e.place || '환전한 곳') + ' 환전 기록 고치기') + '">' +
      '<span class="eico">💱</span>' +
      '<span class="etxt"><span class="etop"><b>' + esc(e.place || '환전한 곳') + '</b></span>' +
        '<small>' + esc(p.md + ' (' + p.shortWd + ')') + ' · 원화 ' + fmt(e.krw) + '원 · 환율 ' + esc(e.rate) + esc(e.rateUnit || ('원/' + unit)) + '</small>' +
      '</span>' +
      '<span class="eamt">' + esc(sym + fmt(e.foreign)) + '</span></button></li>';
  }
  function adultRcRowHTML(r, sym) {
    const p = parts(r.date);
    return '<li><button class="erow" type="button" data-act="allow-receive-edit" data-id="' + esc(r.id) + '" aria-label="' + esc((r.place || '받은 곳') + ' 받은 돈 고치기') + '">' +
      '<span class="eico">🪙</span>' +
      '<span class="etxt"><span class="etop"><b>' + esc(r.place || '받은 곳') + '</b></span>' +
        '<small>' + esc(p.md + ' (' + p.shortWd + ')') + ' · 받은 용돈</small>' +
      '</span>' +
      '<span class="eamt">' + esc(sym + fmt(r.amount)) + '</span></button></li>';
  }

  function adultToggleHTML(t, dom, cur, sym, tt) {
    const a = S.ensureAllowance(t);
    const unit = curShort(cur);
    const list = sortByDate(dom ? a.receives : a.exchanges);
    const label = dom ? '받은 돈 기록' : '환전 기록';
    let note;
    if (dom) note = a.receives.length + '번' + (a.receives.length ? ' · 받은 돈 합계 ' + sym + fmt(tt.received) : '');
    else note = a.exchanges.length + '건' + (a.exchanges.length ? ' · 환전 합계 ' + sym + fmt(tt.exch) + ' (₩' + fmt(tt.krw) + ')' : '');
    const rows = list.length ? list.map((e) => (dom ? adultRcRowHTML(e, sym) : adultExRowHTML(e, sym, unit))).join('')
      : '<li class="alw-xempty">아직 ' + (dom ? '받은 돈' : '환전') + ' 기록이 없어요</li>';
    return '<button class="alw-xtoggle' + (adultXOpen ? ' open' : '') + '" type="button" data-act="allow-toggle-x" aria-expanded="' + (adultXOpen ? 'true' : 'false') + '" id="alwXToggle">' +
        '<span class="xico">' + (dom ? '🪙' : '💱') + '</span>' +
        '<span class="xtxt"><b>' + label + '</b><small>' + esc(note) + '</small></span>' +
        '<span class="xchev" aria-hidden="true">▾</span>' +
      '</button>' +
      '<ul class="elist alw-xlist" id="alwXList"' + (adultXOpen ? '' : ' hidden') + '>' + rows + '</ul>';
  }

  function adultTab(t) {
    const dom = t.kind === 'domestic';
    const tt = totals(t);
    const cur = tt.cur;
    const sym = curSymOf(cur);
    const a = S.ensureAllowance(t);
    const list = sortByDate(a.spends);
    const leftTxt = (tt.left < 0 ? '−' : '') + fmt(tt.left);
    const curSel = dom ? '' : currencySelectHTML(t, cur);
    const sub = dom
      ? '<span>받은 돈 <b>' + sym + fmt(tt.received) + '</b></span><span>쓴 돈 <b>' + sym + fmt(tt.spend) + '</b></span>'
      : '<span>환전 <b>' + sym + fmt(tt.exch) + '</b></span><span>쓴 돈 <b>' + sym + fmt(tt.spend) + '</b></span><span>우리 돈 <b>₩' + fmt(tt.krw) + '</b></span>';
    const rows = list.length ? '<ul class="elist alw-elist" id="alwSpendList">' + list.map((s) => adultSpendRowHTML(s, sym)).join('') + '</ul>'
      : '<div class="empty-line">쓴 돈 내역이 아직 없어요</div>';
    return '<div class="alw-adult alw-compact">' +
      '<div class="quickbar">' +
        '<button class="qbtn main" type="button" data-act="allow-spend-add">＋ 쓴 돈 추가</button>' +
        '<button class="qbtn alt" type="button" data-act="' + (dom ? 'allow-receive-add' : 'allow-exchange-add') + '">＋ ' + (dom ? '받은 돈 추가' : '환전 추가') + '</button>' +
      '</div>' +
      '<section class="summary alw-mini" aria-label="용돈 요약">' +
        '<div class="alw-mini-top">' +
          '<div class="alw-mini-lb">🐷 남은 용돈' + curSel + '</div>' +
          '<div class="alw-mini-bal"><small>' + esc(sym) + '</small>' + leftTxt + '</div>' +
        '</div>' +
        '<div class="alw-mini-sub">' + sub + '</div>' +
      '</section>' +
      '<div class="sec-head"><h2>쓴 돈 내역</h2><span>' + list.length + '건 · <b>' + esc(list.length ? sym + fmt(tt.spend) : '0') + '</b></span></div>' +
      rows +
      adultToggleHTML(t, dom, cur, sym, tt) +
    '</div>';
  }

  /* ---------------------------------------------------------- 숫자 helper */
  function numOf(v) {
    const s = String(v == null ? '' : v).replace(/[^0-9]/g, '');
    return s ? Number(s) : 0;
  }
  function rateOf(v) {
    return String(v == null ? '' : v).trim().replace(/,/g, '').replace(/[^0-9.]/g, '');
  }
  function validRate(s) {
    return !!s && /^[0-9]+(\.[0-9]+)?$/.test(s) && Number(s) > 0;
  }

  /* ====================================================== 환전 기록 추가/고치기 (해외) */
  function openExchangeForm(exId) {
    const t = S.currentTrip();
    if (!t) return;
    if (t.kind === 'domestic') return;
    const a = S.ensureAllowance(t);
    const cur = curCode(t);
    const sym = curSymOf(cur);
    const unit = curShort(cur);
    const rateUnit = '원/' + unit;
    const ex = exId ? a.exchanges.find((x) => x.id === exId) : null;
    const editing = !!ex;
    const defDate = defaultDate(t);
    const base = ex || { date: defDate, place: '', krw: '', rate: '', foreign: '' };
    const adult = isAdultMode();
    const footHTML = adult
      ? (editing
          ? '<div class="sheet-foot split edit-foot"><button class="btn danger" type="button" id="alwDel">삭제</button><button class="btn primary" type="button" id="alwSave">저장</button></div>'
          : '<div class="sheet-foot split"><button class="btn soft" type="button" id="alwMore">계속 추가</button><button class="btn primary" type="button" id="alwSave">추가하고 닫기</button></div>')
      : (editing
          ? '<div class="alw-mfoot"><button class="alw-mbtn danger" type="button" id="alwDel">삭제</button><button class="alw-mbtn primary" type="button" id="alwSave">저장</button></div>'
          : '<div class="alw-mfoot"><button class="alw-mbtn soft" type="button" id="alwMore">계속 추가</button><button class="alw-mbtn primary" type="button" id="alwSave">추가하고 닫기</button></div>');

    const body = adult
      ? /* v1.2.3 — 폰 어른 모드: 보통 경비 입력 모달(.field/.input)과 같은 컴팩트 폼 (큰 글씨·칸 넘침 없음) */
        '<div class="row2">' +
          '<label class="field"><span>📅 언제 환전했나요</span><input class="input" id="alwExDate" type="date" value="' + esc(base.date) + '" aria-label="환전한 날짜"></label>' +
          '<label class="field"><span>🏦 어디서 환전했나요</span><input class="input" id="alwExPlace" maxlength="30" value="' + esc(base.place) + '" placeholder="예: 인천공항 환전소" aria-label="환전한 곳" autocomplete="off"></label>' +
        '</div>' +
        '<div class="row2">' +
          '<label class="field"><span>원화 (₩)</span><input class="input" id="alwExKrw" inputmode="numeric" value="' + (editing ? fmt(ex.krw) : '') + '" placeholder="예: 50,000" aria-label="원화"></label>' +
          '<label class="field"><span>환율 (' + esc(rateUnit) + ')</span><input class="input" id="alwExRate" inputmode="decimal" value="' + (editing ? esc(ex.rate) : '') + '" placeholder="예: 9.25" aria-label="환율 얼마"></label>' +
        '</div>' +
        '<label class="field"><span>최종 외화 (' + esc(sym) + ' ' + esc(unit) + ')</span><input class="input" id="alwExYen" inputmode="numeric" value="' + (editing ? fmt(ex.foreign) : '') + '" placeholder="예: 5,300" aria-label="최종 외화 얼마"></label>' +
        '<div class="note-box">✍️ <b>세 칸을 모두 직접 적어요</b> · 수수료 때문에 앱이 대신 계산해서 채우지 않아요.</div>' +
        footHTML
      : '<div class="alw-mnote">' +
        '<span class="pig">' + PIGGY + '</span>' +
        '<div><b>수수료 때문에 자동으로 계산하지 않고 직접 적어요</b>' +
          '<span class="alw-mnote-sub">환전소에서 실제로 받은 금액을 그대로 세 칸에 적어 주세요.</span></div>' +
      '</div>' +
      '<div class="alw-mrow">' +
        '<label class="alw-mf"><span class="alw-mf-lb">📅 언제 환전했나요</span>' +
          '<input class="alw-min" id="alwExDate" type="date" value="' + esc(base.date) + '" aria-label="환전한 날짜"></label>' +
        '<label class="alw-mf"><span class="alw-mf-lb">🏦 어디서 환전했나요</span>' +
          '<input class="alw-min" id="alwExPlace" maxlength="30" value="' + esc(base.place) + '" placeholder="예: 인천공항 환전소" aria-label="환전한 곳" autocomplete="off"></label>' +
      '</div>' +
      '<div class="alw-mthree">' +
        '<label class="alw-mcard">' +
          '<span class="alw-mcard-top"><span class="alw-mstep">1</span><span class="alw-mcard-lb">원화</span></span>' +
          '<span class="alw-mfields"><span class="unit">₩</span><input id="alwExKrw" inputmode="numeric" value="' + (editing ? fmt(ex.krw) : '') + '" placeholder="50,000" aria-label="원화"><span class="suf">원</span></span>' +
          '<span class="alw-mcard-sub">바꾼 우리 돈</span>' +
        '</label>' +
        '<label class="alw-mcard">' +
          '<span class="alw-mcard-top"><span class="alw-mstep">2</span><span class="alw-mcard-lb">환율 얼마</span></span>' +
          '<span class="alw-mfields"><input id="alwExRate" inputmode="decimal" value="' + (editing ? esc(ex.rate) : '') + '" placeholder="9.25" aria-label="환율 얼마"><span class="suf">' + esc(rateUnit) + '</span></span>' +
          '<span class="alw-mcard-sub">그날 환전소에서 적용한 환율</span>' +
        '</label>' +
        '<label class="alw-mcard final">' +
          '<span class="alw-mcard-top"><span class="alw-mstep">3</span><span class="alw-mcard-lb">최종 외화 얼마</span></span>' +
          '<span class="alw-mfields"><span class="unit">' + esc(sym) + '</span><input id="alwExYen" inputmode="numeric" value="' + (editing ? fmt(ex.foreign) : '') + '" placeholder="5,300" aria-label="최종 외화 얼마"><span class="suf">' + esc(unit) + '</span></span>' +
          '<span class="alw-mcard-sub">실제로 손에 받은 ' + esc(S.curName(cur)) + '</span>' +
        '</label>' +
      '</div>' +
      '<div class="alw-mhint">✍️ <b>세 칸을 모두 직접 적어요</b> · 앱이 대신 계산해서 채우지 않아요</div>' +
      footHTML;

    const sh = FT.UI.openSheet({
      kicker: (adult ? '💰 아이 · ' : '💰 용돈 · ') + '환전 기록',
      title: editing ? '환전 기록 고치기' : '환전 기록 추가',
      body: body
    });
    if (!adult) sh.sheet.classList.add('alw-modal');
    else sh.sheet.classList.add('alw-adult-form');
    const $ = (q) => sh.sheet.querySelector(q);

    function save(closeAfter) {
      const krw = numOf($('#alwExKrw').value);
      const rate = rateOf($('#alwExRate').value);
      const yen = numOf($('#alwExYen').value);
      const date = $('#alwExDate').value || defDate;
      const place = String($('#alwExPlace').value || '').trim() || '환전한 곳';
      if (!krw || !validRate(rate) || !yen) { FT.UI.toast('원화·환율·최종 외화를 모두 적어 주세요'); return; }
      if (editing) {
        S.updateAllowExchange(t, ex.id, { date: date, place: place, krw: krw, rate: rate, rateUnit: rateUnit, foreign: yen, cur: cur });
        sh.close();
        FT.UI.toast('환전 기록을 고쳤어요');
        return;
      }
      S.addAllowExchange(t, { date: date, place: place, krw: krw, rate: rate, rateUnit: rateUnit, foreign: yen, cur: cur });
      if (closeAfter) { sh.close(); FT.UI.toast('환전 기록을 추가했어요'); return; }
      // 계속 추가 — 날짜·장소는 그대로 두고 세 금액 칸만 비운다 (자동 계산 없음)
      $('#alwExKrw').value = ''; $('#alwExRate').value = ''; $('#alwExYen').value = '';
      FT.UI.toast('추가했어요!');
      try { $('#alwExKrw').focus(); } catch (e) { /* ignore */ }
    }

    $('#alwSave').addEventListener('click', () => save(true));
    if (!editing) $('#alwMore').addEventListener('click', () => save(false));
    if (editing) {
      $('#alwDel').addEventListener('click', async () => {
        const ok = await FT.UI.confirm({
          title: '환전 기록을 지울까요?',
          message: '「' + esc(ex.place || '환전한 곳') + '」 ' + fmt(ex.krw) + '원 → ' + esc(sym) + fmt(ex.foreign),
          okLabel: '지우기', danger: true
        });
        if (!ok) return;
        S.deleteAllowExchange(t, ex.id);
        sh.close();
        FT.UI.toast('환전 기록을 지웠어요');
      });
    }
    return sh;
  }

  /* ====================================================== 받은 돈 추가/고치기 (국내 · 원화만) */
  function openReceiveForm(rcId) {
    const t = S.currentTrip();
    if (!t) return;
    const a = S.ensureAllowance(t);
    const rc = rcId ? a.receives.find((x) => x.id === rcId) : null;
    const editing = !!rc;
    const defDate = defaultDate(t);
    const base = rc || { date: defDate, place: '', amount: '' };
    const adult = isAdultMode();
    const footHTML = adult
      ? (editing
          ? '<div class="sheet-foot split edit-foot"><button class="btn danger" type="button" id="alwDel">삭제</button><button class="btn primary" type="button" id="alwSave">저장</button></div>'
          : '<div class="sheet-foot split"><button class="btn soft" type="button" id="alwMore">계속 추가</button><button class="btn primary" type="button" id="alwSave">추가하고 닫기</button></div>')
      : (editing
          ? '<div class="alw-mfoot"><button class="alw-mbtn danger" type="button" id="alwDel">삭제</button><button class="alw-mbtn primary" type="button" id="alwSave">저장</button></div>'
          : '<div class="alw-mfoot"><button class="alw-mbtn soft" type="button" id="alwMore">계속 추가</button><button class="alw-mbtn primary" type="button" id="alwSave">추가하고 닫기</button></div>');
    const body = adult
      ? '<div class="row2">' +
          '<label class="field"><span>📅 언제 받았나요</span><input class="input" id="alwRcDate" type="date" value="' + esc(base.date) + '" aria-label="받은 날짜"></label>' +
          '<label class="field"><span>🎁 누가 · 어디서 받았나요</span><input class="input" id="alwRcPlace" maxlength="30" value="' + esc(base.place) + '" placeholder="예: 할머니 · 엄마 지갑" aria-label="받은 곳" autocomplete="off"></label>' +
        '</div>' +
        '<label class="field"><span>원화 (₩)</span><input class="input" id="alwRcAmt" inputmode="numeric" value="' + (editing ? fmt(rc.amount) : '') + '" placeholder="예: 10,000" aria-label="받은 원화"></label>' +
        '<div class="note-box">국내 여행은 원화(₩)로만 적어요 · 받은 금액을 그대로 적어 주세요.</div>' +
        footHTML
      : '<div class="alw-mnote">' +
        '<span class="pig">' + PIGGY + '</span>' +
        '<div><b>받은 용돈은 원화로 직접 적어요</b>' +
          '<span class="alw-mnote-sub">국내 여행은 원화(₩)로만 적어요 · 받은 금액을 그대로 적어 주세요.</span></div>' +
      '</div>' +
      '<div class="alw-mrow">' +
        '<label class="alw-mf"><span class="alw-mf-lb">📅 언제 받았나요</span>' +
          '<input class="alw-min" id="alwRcDate" type="date" value="' + esc(base.date) + '" aria-label="받은 날짜"></label>' +
        '<label class="alw-mf"><span class="alw-mf-lb">🎁 누가 · 어디서 받았나요</span>' +
          '<input class="alw-min" id="alwRcPlace" maxlength="30" value="' + esc(base.place) + '" placeholder="예: 할머니 · 엄마 지갑" aria-label="받은 곳" autocomplete="off"></label>' +
      '</div>' +
      '<div class="alw-mthree one">' +
        '<label class="alw-mcard final">' +
          '<span class="alw-mcard-top"><span class="alw-mstep">1</span><span class="alw-mcard-lb">원화</span></span>' +
          '<span class="alw-mfields"><span class="unit">₩</span><input id="alwRcAmt" inputmode="numeric" value="' + (editing ? fmt(rc.amount) : '') + '" placeholder="10,000" aria-label="받은 원화"><span class="suf">원</span></span>' +
          '<span class="alw-mcard-sub">받은 용돈</span>' +
        '</label>' +
      '</div>' +
      footHTML;

    const sh = FT.UI.openSheet({
      kicker: (adult ? '💰 아이 · ' : '💰 용돈 · ') + '받은 돈',
      title: editing ? '받은 돈 고치기' : '받은 돈 추가',
      body: body
    });
    if (!adult) sh.sheet.classList.add('alw-modal');
    else sh.sheet.classList.add('alw-adult-form');
    const $ = (q) => sh.sheet.querySelector(q);

    function save(closeAfter) {
      const amount = numOf($('#alwRcAmt').value);
      const date = $('#alwRcDate').value || defDate;
      const place = String($('#alwRcPlace').value || '').trim() || '받은 곳';
      if (!amount) { FT.UI.toast('받은 원화 금액을 적어 주세요'); return; }
      if (editing) {
        S.updateAllowReceive(t, rc.id, { date: date, place: place, amount: amount });
        sh.close(); FT.UI.toast('받은 돈 기록을 고쳤어요');
        return;
      }
      S.addAllowReceive(t, { date: date, place: place, amount: amount });
      if (closeAfter) { sh.close(); FT.UI.toast('받은 돈 기록을 추가했어요'); return; }
      $('#alwRcAmt').value = '';
      FT.UI.toast('추가했어요!');
      try { $('#alwRcAmt').focus(); } catch (e) { /* ignore */ }
    }
    $('#alwSave').addEventListener('click', () => save(true));
    if (!editing) $('#alwMore').addEventListener('click', () => save(false));
    if (editing) {
      $('#alwDel').addEventListener('click', async () => {
        const ok = await FT.UI.confirm({
          title: '받은 돈 기록을 지울까요?',
          message: '「' + esc(rc.place || '받은 곳') + '」 ' + fmt(rc.amount) + '원', okLabel: '지우기', danger: true
        });
        if (!ok) return;
        S.deleteAllowReceive(t, rc.id);
        sh.close(); FT.UI.toast('받은 돈 기록을 지웠어요');
      });
    }
    return sh;
  }

  /* ====================================================== 쓴 돈 추가/고치기 */
  function openSpendForm(spId) {
    const t = S.currentTrip();
    if (!t) return;
    const a = S.ensureAllowance(t);
    const dom = t.kind === 'domestic';
    const cur = curCode(t);
    const sym = curSymOf(cur);
    const unit = curShort(cur);
    const sp = spId ? a.spends.find((x) => x.id === spId) : null;
    const editing = !!sp;
    const defDate = defaultDate(t);
    const base = sp || { date: defDate, place: '', item: '', amount: '', emoji: '' };
    const adult = isAdultMode();
    const footHTML = adult
      ? (editing
          ? '<div class="sheet-foot split edit-foot"><button class="btn danger" type="button" id="alwDel">삭제</button><button class="btn primary" type="button" id="alwSave">저장</button></div>'
          : '<div class="sheet-foot split"><button class="btn soft" type="button" id="alwMore">계속 추가</button><button class="btn primary" type="button" id="alwSave">추가하고 닫기</button></div>')
      : (editing
          ? '<div class="alw-mfoot"><button class="alw-mbtn danger" type="button" id="alwDel">삭제</button><button class="alw-mbtn primary" type="button" id="alwSave">저장</button></div>'
          : '<div class="alw-mfoot"><button class="alw-mbtn soft" type="button" id="alwMore">계속 추가</button><button class="alw-mbtn primary" type="button" id="alwSave">추가하고 닫기</button></div>');

    const body = adult
      ? /* v1.2.3 — 폰 어른 모드: 보통 경비 추가 모달(.field/.input · row2 · [삭제][저장]/[계속 추가][추가하고 닫기])와 같은 형태 */
        '<div class="row2">' +
          '<label class="field"><span>날짜</span><input class="input" id="alwSpDate" type="date" value="' + esc(base.date) + '" aria-label="쓴 날짜"></label>' +
          '<label class="field"><span>어디서 샀나요</span><input class="input" id="alwSpPlace" maxlength="30" value="' + esc(base.place) + '" placeholder="예: 포켓몬센터 도쿄역" aria-label="어디서 샀나요" autocomplete="off"></label>' +
        '</div>' +
        '<label class="field"><span>얼마 (' + esc(sym) + ' ' + esc(unit) + ')</span><input class="input" id="alwSpAmt" inputmode="numeric" value="' + (editing ? fmt(sp.amount) : '') + '" placeholder="예: 1,320" aria-label="얼마"></label>' +
        // v1.2.4 — 경비 모달과 같은 자리(무엇을 샀나요 왼쪽)에 이모지 입력/선택 칸 — 비워 두면 어울리는 이모지로 보여요
        '<div class="field"><span>무엇을 샀나요?</span><div class="place-row">' +
          '<input class="input place-emoji exp-emoji" id="alwSpEmoji" type="text" inputmode="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="≡" aria-label="쓴 돈 이모지 (선택 · 한 글자)" title="이모지 1개 (선택 · 비워 두면 어울리는 이모지로 보여요)" value="' + esc(base.emoji || '') + '">' +
          '<input class="input place-name" id="alwSpItem" maxlength="40" value="' + esc(base.item) + '" placeholder="예: 피카츄 키링" aria-label="무엇을 샀나요" autocomplete="off">' +
        '</div></div>' +
        '<div class="note-box">' + (dom ? '원화(₩)로 직접 적어요.' : '실제로 낸 금액 그대로 적어요.') + '</div>' +
        footHTML
      /* v1.2.5 — 아이 모드 `쓴 돈 추가` 새 디자인: 1줄 [📅 언제 | 📍 어디서] · 2줄 [🛍️ 무엇을 (이모지 칸 + 이름)] ·
         3줄 [💰 얼마 (₩/¥ + 큰 숫자 + 단위 + 작은 보조 문구)] — 아담하고 정돈된 3줄 카드형 */
      : '<div class="alw-sp">' +
        '<div class="alw-sp-row2">' +
          '<label class="alw-sp-f"><span class="alw-sp-lb"><i aria-hidden="true">📅</i>언제 샀나요</span>' +
            '<input class="alw-sp-in" id="alwSpDate" type="date" value="' + esc(base.date) + '" aria-label="쓴 날짜"></label>' +
          '<label class="alw-sp-f"><span class="alw-sp-lb"><i aria-hidden="true">📍</i>어디서 샀나요</span>' +
            '<input class="alw-sp-in" id="alwSpPlace" maxlength="30" value="' + esc(base.place) + '" placeholder="예: 포켓몬센터 도쿄역" aria-label="어디서 샀나요" autocomplete="off"></label>' +
        '</div>' +
        '<div class="alw-sp-card">' +
          '<span class="alw-sp-lb"><i aria-hidden="true">🛍️</i>무엇을 샀나요</span>' +
          '<div class="alw-sp-whatrow">' +
            '<input class="alw-sp-emoji" id="alwSpEmoji" type="text" inputmode="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="≡" aria-label="쓴 돈 이모지 (선택 · 한 글자)" title="이모지 1개 (선택 · 비워 두면 어울리는 이모지로 보여요)" value="' + esc(base.emoji || '') + '">' +
            '<input class="alw-sp-in" id="alwSpItem" maxlength="40" value="' + esc(base.item) + '" placeholder="예: 피카츄 키링" aria-label="무엇을 샀나요" autocomplete="off">' +
          '</div>' +
        '</div>' +
        '<div class="alw-sp-card money">' +
          '<span class="alw-sp-lb"><i aria-hidden="true">💰</i>얼마</span>' +
          '<div class="alw-sp-amtrow"><span class="alw-sp-sym" aria-hidden="true">' + esc(sym) + '</span>' +
            '<input id="alwSpAmt" inputmode="numeric" value="' + (editing ? fmt(sp.amount) : '') + '" placeholder="1,320" aria-label="얼마">' +
            '<span class="alw-sp-unit">' + esc(unit) + '</span></div>' +
          '<span class="alw-sp-hint">' + (dom ? '원화로 직접 적어요' : '실제로 낸 금액 그대로') + '</span>' +
        '</div>' +
        footHTML +
      '</div>';

    const sh = FT.UI.openSheet({
      kicker: (adult ? '💰 아이 · ' : '💰 용돈 · ') + '쓴 돈 기록',
      title: editing ? '쓴 돈 고치기' : '쓴 돈 추가',
      body: body
    });
    if (!adult) sh.sheet.classList.add('alw-modal');
    else sh.sheet.classList.add('alw-adult-form');
    const $ = (q) => sh.sheet.querySelector(q);
    // v1.2.4 · v1.2.5 — 이모지 칸은 경비 모달과 같은 규칙: 첫 grapheme cluster 1개만 (비어 있으면 자동 이모지)
    //   아이 모드 새 디자인에도 어른 모드와 똑같이 이모지 칸이 있다
    const emojiEl = $('#alwSpEmoji');
    if (emojiEl) {
      const tidyEmoji = () => {
        const g = S.firstGrapheme(emojiEl.value);
        if (emojiEl.value !== g) emojiEl.value = g;
      };
      emojiEl.addEventListener('input', (e) => { if (e.isComposing) return; tidyEmoji(); });
      emojiEl.addEventListener('compositionend', tidyEmoji);
      emojiEl.addEventListener('blur', tidyEmoji);
    }

    function save(closeAfter) {
      const date = $('#alwSpDate').value || defDate;
      const place = String($('#alwSpPlace').value || '').trim();
      const item = String($('#alwSpItem').value || '').trim();
      const amount = numOf($('#alwSpAmt').value);
      const emoji = emojiEl ? S.firstGrapheme(emojiEl.value) : '';
      if (!place) { FT.UI.toast('어디서 샀는지 적어 주세요'); return; }
      if (!item) { FT.UI.toast('무엇을 샀는지 적어 주세요'); return; }
      if (!amount) { FT.UI.toast('얼마인지 적어 주세요'); return; }
      if (editing) {
        S.updateAllowSpend(t, sp.id, { date: date, place: place, item: item, amount: amount, emoji: emoji });
        sh.close(); FT.UI.toast('쓴 돈 기록을 고쳤어요');
        return;
      }
      S.addAllowSpend(t, { date: date, place: place, item: item, amount: amount, emoji: emoji, cur: cur });
      if (closeAfter) { sh.close(); FT.UI.toast('쓴 돈 기록을 추가했어요'); return; }
      $('#alwSpAmt').value = ''; $('#alwSpItem').value = '';
      if (emojiEl) emojiEl.value = '';
      FT.UI.toast('추가했어요!');
      try { $('#alwSpItem').focus(); } catch (e) { /* ignore */ }
    }
    $('#alwSave').addEventListener('click', () => save(true));
    if (!editing) $('#alwMore').addEventListener('click', () => save(false));
    if (editing) {
      $('#alwDel').addEventListener('click', async () => {
        const ok = await FT.UI.confirm({
          title: '쓴 돈 기록을 지울까요?',
          message: '「' + esc(sp.item) + '」 ' + esc(sym) + fmt(sp.amount), okLabel: '지우기', danger: true
        });
        if (!ok) return;
        S.deleteAllowSpend(t, sp.id);
        sh.close(); FT.UI.toast('쓴 돈 기록을 지웠어요');
      });
    }
    return sh;
  }

  /* ---------------------------------------------------------- 동작 연결 */
  Object.assign(FT.Actions = FT.Actions || {}, {
    'allow-exchange-add': function () { openExchangeForm(null); },
    'allow-exchange-edit': function (el) { openExchangeForm(el.getAttribute('data-id')); },
    'allow-receive-add': function () { openReceiveForm(null); },
    'allow-receive-edit': function (el) { openReceiveForm(el.getAttribute('data-id')); },
    'allow-spend-add': function () { openSpendForm(null); },
    'allow-spend-edit': function (el) { openSpendForm(el.getAttribute('data-id')); },
    // v1.2.2 — 어른 모드 환전 기록(국내: 받은 돈 기록) 접힌 줄 펼치기/접기
    'allow-toggle-x': function () { adultXOpen = !adultXOpen; FT.App.render(); },
    // v1.2.4 — 💱 환율 계산기 (아이 용돈과 무관한 독립 계산기 · 오늘 기준환율 자동 + 직접 수정)
    'open-fx-calc': function () { openFxCalculator(); }
  });

  // 통화 바꾸기 (해외 여행만 · 국내는 원화 고정)
  document.addEventListener('change', (e) => {
    const el = e.target;
    if (!el || el.id !== 'alwCurSel') return;
    const t = S.currentTrip();
    if (!t || t.kind === 'domestic') return;
    S.setAllowanceCurrency(t, el.value);
    FT.UI.toast(S.curName(el.value) + ' (' + S.curSym(el.value) + ')로 바꿨어요');
  });

  FT.Allowance = {
    kidBody: kidBody, adultTab: adultTab,
    heroHTML: heroHTML, exchangeCardHTML: exchangeCardHTML, receiveCardHTML: receiveCardHTML, spendCardHTML: spendCardHTML,
    openExchangeForm: openExchangeForm, openReceiveForm: openReceiveForm, openSpendForm: openSpendForm,
    curCode: curCode, detectCurrency: detectCurrency, totals: totals, spendEmoji: spendEmoji,
    // v1.2.4 — 💱 환율 계산기 (용돈과 완전 분리 · 오늘 기준환율 자동 + 직접 수정)
    openFxCalculator: openFxCalculator, fxRateText: fxRateText, fxKrwOf: fxKrwOf,
    FOREIGN_CURS: FOREIGN_CURS
  };
  // v1.2.4 — 환율 계산기 전용 공개(테스트·검증용)
  FT.FX = {
    API: FX_API, CACHE_KEY: FX_CACHE_KEY, SOURCE: FX_SOURCE, LINK: FX_LINK, FALLBACK: FX_FALLBACK,
    loadCache: fxLoadCache, saveCache: fxSaveCache, cacheFresh: fxCacheFresh, fetchRates: fxFetchRates,
    rates: fxRates, formatRate: fxRateText, krwOf: fxKrwOf, defaultCur: fxDefaultCur,
    perText: fxRatePerText, memoAmount: fxMemoAmount, dateText: fxDateText,
    clearCache: function () { try { localStorage.removeItem(FX_CACHE_KEY); } catch (e) { /* ignore */ } }
  };
})(window.FT = window.FT || {});
