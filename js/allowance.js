/* ============================================================
   allowance.js — 💰 아이 용돈 탭 (v1.2.1 · v1.2.2 어른 컴팩트)
   · 설정(⚙️)의 '아이 용돈 기능'을 켰을 때만: 아이 모드 상단 [ 💰 용돈 ] 탭 + 어른 모드 경비 분류 줄 끝 [ 아이 용돈 ]
   · v1.2.2 — 어른 모드(폰)는 보통 경비처럼 컴팩트: 슬림 요약 띠 · 경비와 같은 크기의 목록 · 접힌 환전 기록 토글 (아이 모드 💰 용돈 대시보드는 v1.2.1 그대로)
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

  /** 해외 여행 → 여행지 통화 자동 (여행 제목·숙소·다녀온 나라에서 알아내고, 설정했던 통화가 있으면 그것) */
  function detectCurrency(t) {
    if (!t) return 'KRW';
    if (t.kind === 'domestic') return 'KRW';
    const a = S.ensureAllowance(t);
    if (a.cur && FOREIGN_CURS.indexOf(a.cur) >= 0) return a.cur;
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

  /* v1.2.3 — 💱 환율 계산기: 내가 적은 환전 기록 기준 가중(평균) 환율
     여러 번 환전했다면 받은 외화로 가중평균 = 바꾼 원화 합계 ÷ 받은 외화 합계 */
  function fxRateInfo(t) {
    if (!t) return null;
    if (t.kind === 'domestic') return { domestic: true, ok: false };
    const cur = curCode(t);
    const a = S.ensureAllowance(t);
    const list = (a.exchanges || []).filter((e) => Number(e.foreign) > 0 && Number(e.krw) > 0 && (!e.cur || e.cur === cur));
    const foreign = list.reduce((x, e) => x + (Number(e.foreign) || 0), 0);
    const krw = list.reduce((x, e) => x + (Number(e.krw) || 0), 0);
    if (!list.length || foreign <= 0 || krw <= 0) return { domestic: false, ok: false, cur: cur, sym: curSymOf(cur), unit: curShort(cur), count: 0 };
    return {
      domestic: false, ok: true, cur: cur, sym: curSymOf(cur), unit: curShort(cur),
      count: list.length, foreign: foreign, krw: krw, rate: krw / foreign
    };
  }
  function fxRateText(rate) {
    const n = Number(rate) || 0;
    return (Math.round(n * 1000) / 1000).toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
  }
  function fxKrwOf(info, amount) {
    const v = Number(amount);
    if (!info || !info.ok || !(v > 0)) return 0;
    return Math.round(v * info.rate);
  }
  function openFxCalculator() {
    const t = S.currentTrip();
    if (!t) return;
    const info = fxRateInfo(t);
    let body;
    if (!info || !info.ok) {
      const msg = info && info.domestic
        ? '<b>국내 여행은 원화(₩)로만 써요</b><span class="alw-mnote-sub">해외 여행에서 현지 금액을 우리 돈으로 계산할 수 있어요.</span>'
        : '<b>환전 기록이 아직 없어요</b><span class="alw-mnote-sub">경비 → 💰 아이의 <b>환전 추가</b>에서 환전 기록을 먼저 넣어 두면, 그 환율로 바로 계산해 드려요.</span>';
      body = '<div class="alw-mnote fx-empty"><span class="pig">💱</span><div>' + msg + '</div></div>' +
        '<div class="sheet-foot split"><button class="btn soft" type="button" id="fxClose">닫기</button></div>';
    } else {
      body = '<div class="fx-info">' +
          '<div class="fx-info-top"><span class="fx-lb">내 환전 기록 기준 ' + (info.count > 1 ? '가중평균 환율' : '평균 환율') + '</span>' +
          '<div class="fx-rate"><b>' + esc(fxRateText(info.rate)) + '</b>원/' + esc(info.unit) + '</div></div>' +
          '<div class="fx-sub">환전 ' + info.count + '건 · ₩' + fmt(info.krw) + ' → ' + esc(info.sym) + fmt(info.foreign) +
            (info.count > 1 ? ' (받은 외화로 가중평균)' : '') + '</div>' +
        '</div>' +
        '<label class="field"><span>현지 금액 (' + esc(info.sym) + ' ' + esc(info.unit) + ')</span>' +
          '<div class="fx-inputrow"><span class="fx-sym">' + esc(info.sym) + '</span>' +
          '<input class="input fx-amount" id="fxAmount" inputmode="decimal" autocomplete="off" placeholder="예: 1,000" aria-label="현지 금액"></div></label>' +
        '<div class="fx-result" id="fxResult" aria-live="polite">' +
          '<div class="fx-res-lb">우리 돈(₩)</div>' +
          '<div class="fx-res-val" id="fxResVal">₩0</div>' +
          '<div class="fx-res-sub" id="fxResSub">현지 금액을 넣으면 바로 계산돼요</div>' +
        '</div>' +
        '<div class="sheet-foot split"><button class="btn soft" type="button" id="fxReset">지우기</button><button class="btn primary" type="button" id="fxClose">닫기</button></div>';
    }
    const sh = FT.UI.openSheet({
      kicker: '💱 환율 계산기',
      title: '현지 금액 → 우리 돈',
      body: body
    });
    const $ = (q) => sh.sheet.querySelector(q);
    if ($('#fxClose')) $('#fxClose').addEventListener('click', () => sh.close());
    if (info && info.ok) {
      const inp = $('#fxAmount');
      const resVal = $('#fxResVal'), resSub = $('#fxResSub'), box = $('#fxResult');
      function update() {
        const raw = String(inp.value || '').replace(/[^0-9.]/g, '');
        const amt = raw ? Number(raw) : 0;
        if (amt > 0) {
          const krw = fxKrwOf(info, amt);
          resVal.textContent = '₩' + fmt(krw);
          resSub.textContent = fmt(amt) + ' ' + info.sym + ' × ' + fxRateText(info.rate) + '원/' + info.unit + ' = ₩' + fmt(krw);
          box.classList.add('has');
        } else {
          resVal.textContent = '₩0';
          resSub.textContent = '현지 금액을 넣으면 바로 계산돼요';
          box.classList.remove('has');
        }
      }
      inp.addEventListener('input', update);
      const rb = $('#fxReset');
      if (rb) rb.addEventListener('click', () => { inp.value = ''; update(); try { inp.focus(); } catch (e) { /* ignore */ } });
      update();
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
    const base = sp || { date: defDate, place: '', item: '', amount: '' };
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
        '<label class="field"><span>무엇을 샀나요?</span><input class="input" id="alwSpItem" maxlength="40" value="' + esc(base.item) + '" placeholder="예: 피카츄 키링" aria-label="무엇을 샀나요" autocomplete="off"></label>' +
        '<label class="field"><span>얼마 (' + esc(sym) + ' ' + esc(unit) + ')</span><input class="input" id="alwSpAmt" inputmode="numeric" value="' + (editing ? fmt(sp.amount) : '') + '" placeholder="예: 1,320" aria-label="얼마"></label>' +
        '<div class="note-box">' + (dom ? '원화(₩)로 직접 적어요.' : '실제로 낸 금액 그대로 적어요.') + '</div>' +
        footHTML
      : '<div class="alw-mrow">' +
        '<label class="alw-mf"><span class="alw-mf-lb">📅 언제 샀나요</span>' +
          '<input class="alw-min" id="alwSpDate" type="date" value="' + esc(base.date) + '" aria-label="쓴 날짜"></label>' +
        '<label class="alw-mf"><span class="alw-mf-lb">🏪 어디서 샀나요</span>' +
          '<input class="alw-min" id="alwSpPlace" maxlength="30" value="' + esc(base.place) + '" placeholder="예: 포켓몬센터 도쿄역" aria-label="어디서 샀나요" autocomplete="off"></label>' +
      '</div>' +
      '<label class="alw-mf alw-mf-block"><span class="alw-mf-lb">🎁 무엇을 샀나요</span>' +
        '<input class="alw-min" id="alwSpItem" maxlength="40" value="' + esc(base.item) + '" placeholder="예: 피카츄 키링" aria-label="무엇을 샀나요" autocomplete="off"></label>' +
      '<div class="alw-mthree one">' +
        '<label class="alw-mcard final">' +
          '<span class="alw-mcard-top"><span class="alw-mstep">1</span><span class="alw-mcard-lb">얼마</span></span>' +
          '<span class="alw-mfields"><span class="unit">' + esc(sym) + '</span><input id="alwSpAmt" inputmode="numeric" value="' + (editing ? fmt(sp.amount) : '') + '" placeholder="1,320" aria-label="얼마"><span class="suf">' + esc(unit) + '</span></span>' +
          '<span class="alw-mcard-sub">' + (dom ? '원화로 직접 적어요' : '실제로 낸 금액 그대로') + '</span>' +
        '</label>' +
      '</div>' +
      footHTML;

    const sh = FT.UI.openSheet({
      kicker: (adult ? '💰 아이 · ' : '💰 용돈 · ') + '쓴 돈 기록',
      title: editing ? '쓴 돈 고치기' : '쓴 돈 추가',
      body: body
    });
    if (!adult) sh.sheet.classList.add('alw-modal');
    else sh.sheet.classList.add('alw-adult-form');
    const $ = (q) => sh.sheet.querySelector(q);

    function save(closeAfter) {
      const date = $('#alwSpDate').value || defDate;
      const place = String($('#alwSpPlace').value || '').trim();
      const item = String($('#alwSpItem').value || '').trim();
      const amount = numOf($('#alwSpAmt').value);
      if (!place) { FT.UI.toast('어디서 샀는지 적어 주세요'); return; }
      if (!item) { FT.UI.toast('무엇을 샀는지 적어 주세요'); return; }
      if (!amount) { FT.UI.toast('얼마인지 적어 주세요'); return; }
      if (editing) {
        S.updateAllowSpend(t, sp.id, { date: date, place: place, item: item, amount: amount });
        sh.close(); FT.UI.toast('쓴 돈 기록을 고쳤어요');
        return;
      }
      S.addAllowSpend(t, { date: date, place: place, item: item, amount: amount, emoji: '', cur: cur });
      if (closeAfter) { sh.close(); FT.UI.toast('쓴 돈 기록을 추가했어요'); return; }
      $('#alwSpAmt').value = ''; $('#alwSpItem').value = '';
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
    // v1.2.3 — 💱 환율 계산기 (내 환전 기록 기준 가중/평균 환율)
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
    // v1.2.3 — 💱 환율 계산기
    openFxCalculator: openFxCalculator, fxRateInfo: fxRateInfo, fxKrwOf: fxKrwOf, fxRateText: fxRateText,
    FOREIGN_CURS: FOREIGN_CURS
  };
})(window.FT = window.FT || {});
