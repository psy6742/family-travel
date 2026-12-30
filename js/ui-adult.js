/* ============================================================
   ui-adult.js — 어른 모드 4탭(일정 · 경비 · 짐 · 쇼핑) + 사진 모달
   v1.1 — 쇼핑 캡처 AI 흐름(분석 중 → 상품 추가 자동 프리필) · 숙소 바 ·
          계속 추가/추가하고 닫기 · ≡ 드래그 순서 변경 · 하루 맞바꾸기
   ============================================================ */
(function (FT) {
  'use strict';
  const S = FT.Store;
  const esc = S.esc;
  const A = FT.Actions = FT.Actions || {};
  function ui() { return FT.App.ui; }
  function trip() { return S.currentTrip(); }

  /* v1.1.1 — 경비·짐·쇼핑 '전체' 교차 필터 */
  const ALL = '__all';
  function isAll(v) { return !v || v === ALL; }
  function activeExpCat(t) {
    const c = ui().expCat;
    return (c && c !== ALL && t.expenseCats.indexOf(c) >= 0) ? c : t.expenseCats[0];
  }
  function activePackCat(t) {
    const c = ui().packCat;
    return (c && c !== ALL && t.packingCats.indexOf(c) >= 0) ? c : t.packingCats[0];
  }
  function activeStore(t) {
    const s = ui().store;
    return (s && s !== ALL && t.stores.indexOf(s) >= 0) ? s : t.stores[0];
  }
  function validExpDate(t, v) {
    if (!v) return ALL;
    if (v === S.EXP_BEFORE || v === S.EXP_AFTER) return v;
    return t.days.indexOf(v) >= 0 ? v : ALL;
  }
  /* v1.1.8 — 어른 모드 일정 탭 기본 날짜가 📌 미정일 때도 경비·숙소 추가 열의 날짜 기본값은 유효한 날짜여야 한다 */
  function formDay(t) {
    const d = ui().day;
    if (d && d !== S.UNDECIDED && t.days.indexOf(d) >= 0) return d;
    const today = S.todayIso();
    return t.days.indexOf(today) >= 0 ? today : t.days[0];
  }

  /* ---------------------------------------------------------- helpers */
  function photoSrc(p) {
    if (!p) return '';
    if (p.demo && p.src) return p.src;
    return FT.Photos.peekThumb(p.id) || '';
  }
  function capSrc(s) {
    if (!s) return '';
    if (s.captureSrc) return s.captureSrc;
    if (s.captureId) return FT.Photos.peekCapture(s.captureId) || '';
    return '';
  }
  function dateOptions(t, selected) {
    return t.days.map((d) => '<option value="' + d + '"' + (d === selected ? ' selected' : '') + '>' + S.dateWithWeek(d) + '</option>').join('');
  }
  /* v1.1.7 — 일정 추가/수정 모달 날짜 선택: 📌 미정 (가고 싶은 곳)을 맨 첫 번째로 (일정 탭 날짜 칩 순서와 통일) */
  function itemDateOptions(t, selected) {
    return '<option value="' + S.UNDECIDED + '"' + (selected === S.UNDECIDED ? ' selected' : '') + '>📌 미정 (가고 싶은 곳)</option>' +
      dateOptions(t, selected);
  }
  /* v1.0.2 — 경비 날짜: 여행 전 → 날짜순 → 여행 후 */
  function expenseDateOptions(t, selected) {
    return '<option value="' + S.EXP_BEFORE + '"' + (selected === S.EXP_BEFORE ? ' selected' : '') + '>여행 전</option>' +
      dateOptions(t, selected) +
      '<option value="' + S.EXP_AFTER + '"' + (selected === S.EXP_AFTER ? ' selected' : '') + '>여행 후</option>';
  }
  function currencyOptions(selected) {
    return S.CURRENCIES.map((c) => '<option value="' + c.code + '"' + (c.code === selected ? ' selected' : '') + '>' + c.sym + ' ' + c.name + ' (' + c.code + ')' + '</option>').join('');
  }
  function normalizeTime(v) {
    let s = String(v || '').trim();
    if (!s) return '';
    s = s.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/：/g, ':');
    // '2시' · '오후 3시 반' 같은 글자식 표현은 기존 파서로
    const tm = FT.Parser.takeTime(s);
    if (tm && !tm.rest.trim()) return tm.time;
    // 숫자만 쳐도 자동 콜론: 830→08:30 · 1105→11:05 · 14→14:00 · 8→08:00 · 8.30/8,30/8 30→08:30
    const sep = /^(\d{1,2})\s*[:.,\s]\s*(\d{1,2})$/.exec(s);
    if (sep) {
      const h = +sep[1], mi = +sep[2];
      if (h <= 23 && mi <= 59) return String(h).padStart(2, '0') + ':' + String(mi).padStart(2, '0');
      return null;
    }
    if (/^\d+$/.test(s)) {
      let h, mi;
      if (s.length <= 2) { h = +s; mi = 0; }
      else if (s.length === 3) { h = +s.slice(0, 1); mi = +s.slice(1); }
      else if (s.length === 4) { h = +s.slice(0, 2); mi = +s.slice(2); }
      else return null;
      if (h <= 23 && mi <= 59) return String(h).padStart(2, '0') + ':' + String(mi).padStart(2, '0');
      return null;
    }
    return null;
  }
  function defaultCur(t) {
    if (t.kind === 'domestic') return 'KRW';
    return ui().lastCur || 'JPY';
  }
  /* v1.1.8 — 경비 이모지: 직접 넣은 emoji 가 있으면 그것, 비어 있으면 분류에 어울리는 자동 이모지 */
  function expIconOf(cat, t, emoji) {
    const custom = S.firstGrapheme(emoji || '');
    if (custom) return custom;
    const map = { '식비': '🍙', '교통': '🚃', '숙소': '🏨', '입장료': '🎟️', '쇼핑': '🛍️', '기타': '🧾' };
    if (map[cat]) return map[cat];
    const i = Math.max(0, t.expenseCats.indexOf(cat));
    return ['🍙', '🚃', '🏨', '🎟️'][i % 4];
  }

  /* ========================================================== ① 일정 */
  function itemCard(t, it, opts) {
    const undecided = !!(opts && opts.undecided);
    const photos = (it.photoIds || []).map((id) => t.photos[id]).filter(Boolean);
    const thumbs = photos.slice(0, 3).map((p) => {
      const src = photoSrc(p);
      return '<button class="thumb' + (src ? '' : ' loading') + '" type="button" data-act="open-photo" data-item="' + it.id + '" data-photo="' + p.id + '" aria-label="사진 크게 보기">' +
        (src ? '<img src="' + esc(src) + '" alt="">' : '<span class="thumb-wait" aria-hidden="true">🖼</span>') + '</button>';
    }).join('');
    const more = photos.length > 3
      ? '<button class="more-th" type="button" data-act="open-photo" data-item="' + it.id + '" data-photo="' + photos[3].id + '">+' + (photos.length - 3) + '</button>' : '';
    // v1.1.8 — 📌 미정 카드는 [≡/이모지] [장소명] [📅] [📍] 초슬림 1줄이라 시간 알약을 넣지 않는다
    const time = undecided ? '' : (it.time ? '<span class="time">' + esc(it.time) + '</span>' : '<span class="time none">시간 미정</span>');
    const link = S.mapLinkFor(it);
    const hasPhotos = photos.length > 0;
    // v1.1.8 — 📌 미정 카드는 사진 버튼(📷) 대신 📅(날짜로 옮기기) 아이콘만 두고, 카드 전체를 초슬림 1줄로
    const camBtn = (hasPhotos || undecided) ? '' : '<button class="photobtn" type="button" data-act="add-photo" data-item="' + it.id + '" aria-label="사진 추가">📷</button>';
    const photoRow = hasPhotos
      ? '<div class="icard-thumbs">' + thumbs + more +
          '<button class="add-photo" type="button" data-act="add-photo" data-item="' + it.id + '">＋ 사진</button>' +
          '<span class="ph-count">사진 ' + photos.length + '장</span>' +
        '</div>'
      : '';
    // v1.1.7 — 아이템에 이모지가 있으면 ≡ 자리에 이모지를 (없으면 기존 ≡), 드래그 기능은 그대로
    // v1.1.8 — 이모지 알약은 34×34 정사각형(is-emoji)으로 넓혀 이모지가 밖으로 삐져나오지 않게
    const handle = '<span class="drag-handle' + (it.emoji ? ' has-emoji is-emoji' : '') + '" data-act="drag-handle" data-drag="items" data-id="' + it.id + '" role="button" aria-label="드래그해서 순서 바꾸기" title="드래그해서 순서 바꾸기">' + (it.emoji ? '<span class="dh-emoji" aria-hidden="true">' + esc(it.emoji) + '</span>' : '≡') + '</span>';
    // v1.1.8 — 📌 미정 카드의 📅 버튼: 누르면(투명 <select>) 원하는 날짜를 골라 즉시 그 날짜로 이동 + 토스트 (별도 '날짜로 옮기기' 줄 삭제)
    const moveBtn = undecided
      ? '<label class="mapbtn mapico movebtn" data-native="1" aria-label="날짜로 옮기기" title="날짜로 옮기기">' +
          '<span class="mb-ico" aria-hidden="true">📅</span>' +
          '<select class="move-date-sel" data-item="' + esc(it.id) + '" aria-label="' + esc(it.place + ' 날짜로 옮기기') + '">' +
            '<option value="" selected disabled>날짜 고르기</option>' +
            t.days.map((d) => '<option value="' + d + '">' + S.dateWithWeek(d) + '</option>').join('') +
          '</select></label>'
      : '';
    return '<article class="icard' + (undecided ? ' undecided-card' : '') + '" data-act="edit-item" data-id="' + it.id + '">' +
      '<div class="icard-top">' + handle + time +
        '<div class="icard-ttl"><h3>' + esc(it.place) + '</h3></div>' +
        camBtn + moveBtn +
        // v1.1.7 — 숙소 바의 📍 버튼처럼 작은 아이콘 알약만 (글자 '구글맵' 없음 · 클릭 링크는 그대로)
        '<a class="mapbtn mapico" href="' + esc(link) + '" target="_blank" rel="noopener" aria-label="구글맵" title="구글맵">📍</a>' +
      '</div>' +
      // v1.1.9 — 메모는 1행 좁은 칸(제목 옆)이 아니라 2행 전체 가로 폭(이모지 아래 ~ 오른쪽 끝까지)으로
      ((it.memo && !undecided) ? '<p class="icard-memo">' + esc(it.memo) + '</p>' : '') +
      photoRow +
      '</article>';
  }

  /* v1.1 — 날짜 줄 바로 아래 얇은 🏨 숙소 바 */
  function stayBarHTML(t, day, stay) {
    if (!stay) {
      return '<button class="stay-bar empty" type="button" data-act="add-stay" data-date="' + day + '">' +
        '<span class="sb-ico">🏨</span><span class="sb-name">오늘 숙소 등록하기</span></button>';
    }
    const link = S.stayMapLink(stay);
    const period = S.stayPeriodLabel(stay);
    let flag = '';
    if (stay.startDate !== stay.endDate) {
      if (stay.startDate === day) flag = ' · 체크인';
      else if (stay.endDate === day) flag = ' · 체크아웃';
    }
    return '<div class="stay-bar has" data-stay="' + esc(stay.id) + '">' +
      '<a class="stay-link" href="' + esc(link) + '" target="_blank" rel="noopener" aria-label="' + esc(stay.name + ' 구글맵 열기') + '">' +
        '<span class="sb-ico">🏨</span>' +
        '<span class="sb-name">' + esc(stay.name) + '</span>' +
        '<span class="sb-period">' + esc(period + flag) + '</span>' +
      '</a>' +
      '<a class="stay-pin" href="' + esc(link) + '" target="_blank" rel="noopener" aria-label="구글맵에서 숙소 위치 보기">📍</a>' +
      '<button class="stay-edit" type="button" data-act="edit-stay" data-id="' + esc(stay.id) + '" data-date="' + day + '" aria-label="숙소 관리">✎</button>' +
      '</div>';
  }

  function tabRoute(t) {
    const day = ui().day;
    const undecided = day === S.UNDECIDED;
    const items = S.dayItems(t, day);
    const undCount = S.dayItems(t, S.UNDECIDED).length;
    // v1.1.6 — 날짜 줄: 맨 왼쪽 고정 [📌 미정] + 가운데 날짜 칩만 가로 스크롤 (경비·짐·쇼핑 [전체] 고정 패턴과 통일)
    const pinChip = '<button class="dchip pin-chip' + (undecided ? ' on' : '') + '" type="button" data-act="pick-day" data-date="' + S.UNDECIDED + '" id="undecidedChip" aria-label="미정 · 날짜 미정 가고 싶은 곳"><b>📌 미정</b><span>' + (undCount ? undCount + '곳' : '가고 싶은 곳') + '</span></button>';
    const chips = t.days.map((d) => '<button class="dchip' + (d === day ? ' on' : '') + '" type="button" data-act="pick-day" data-date="' + d + '"><b>' + S.shortDate(d) + '</b><span>' + S.weekdayOf(d) + '</span></button>').join('');
    const chipsBar = '<div class="dates-bar" role="tablist" aria-label="날짜">' + pinChip +
      '<div class="chips-scroll dates-scroll" role="presentation">' + chips + '</div></div>';
    let head;
    if (undecided) {
      // v1.1.8 — 머리줄 부제('가고 싶은 곳 · 식당 · 카페') 삭제 → 📌 미정 + N곳만
      head = '<div class="day-head"><h2>📌 미정</h2>' +
        '<div class="day-tools"><span class="day-sum">' + items.length + '곳</span></div></div>';
    } else {
      const label = (t.dayLabels && t.dayLabels[day]) || '';
      head = '<div class="day-head"><h2>' + S.dateWithWeek(day) +
        ' <button class="day-tag' + (label ? '' : ' empty') + '" type="button" data-act="edit-day-label" aria-label="이 날의 이름 정하기">' + esc(label || '＋ 이름 붙이기') + '</button></h2>' +
        '<div class="day-tools"><span class="day-sum">일정 ' + items.length + '곳</span>' +
        '<button class="day-swap" type="button" data-act="swap-day" aria-label="다른 날과 맞바꾸기" title="하루 일정 통째로 맞바꾸기">⇄</button></div></div>';
    }
    const stayBar = undecided ? '' : stayBarHTML(t, day, S.stayForDate(t, day));
    let cards;
    if (items.length) {
      cards = '<section class="icards" aria-label="' + esc(undecided ? '📌 미정' : S.dateWithWeek(day)) + ' 일정">' + items.map((it) => itemCard(t, it, undecided ? { undecided: true } : null)).join('') + '</section>';
    } else if (undecided) {
      cards = '<div class="empty-day"><div class="ed-ico">📌</div><b>날짜를 아직 정하지 않은 곳이 없어요</b><span>가고 싶은 식당 · 카페 · 장소를<br>여기에 먼저 모아 두고, 나중에 날짜로 옮겨요.</span></div>';
    } else {
      cards = '<div class="empty-day"><div class="ed-ico">🗺️</div><b>이 날 일정이 아직 없어요</b><span>위의 ＋ 일정 추가로 하나씩 넣거나,<br>붙여 넣기로 한 번에 넣어 보세요.</span></div>';
    }
    const savedRec = recLoad(t);
    const recSavedN = savedRec ? recCountSaved(savedRec) : 0;
    const quick = '<div class="quickbar four">' +
      '<button class="qbtn main" type="button" data-act="add-item">＋ 일정 추가</button>' +
      '<button class="qbtn alt" type="button" data-act="paste-schedule">붙여 넣기</button>' +
      '<button class="qbtn rec" type="button" data-act="recommend-open">✨ 추천 일정' + (recSavedN ? '<span class="rec-badge" aria-label="저장된 추천 ' + recSavedN + '개">' + recSavedN + '</span>' : '') + '</button>' +
      '<button class="qbtn map" type="button" data-act="open-map" aria-label="일정 지도 열기">🗺️ 지도</button>' +
      '</div>';
    return chipsBar + quick + head + stayBar + cards;
  }

  /* ========================================================== ② 경비 */
  function tabExpense(t) {
    const domestic = t.kind === 'domestic';
    const cat = ui().expCat;
    const allowOn = S.getSettings().allowanceOn === true;
    const ALLOW = '__allowance';
    const catAllow = cat === ALLOW;
    const catAll = isAll(cat);
    const dateF = validExpDate(t, ui().expDate);
    const dateAll = dateF === ALL;
    const totals = S.totalsByCur(t);
    // v1.1.1 — 왼쪽 고정: [날짜 ▾] [전체] · 가운데 스크롤: 분류 칩 · 오른쪽 고정: [＋]
    const dateLabel = dateAll ? '📅 전체 ▾' : (S.expenseDateLabel(dateF) + ' ▾');
    const dateOpts =
      '<option value="' + ALL + '"' + (dateAll ? ' selected' : '') + '>전체</option>' +
      '<option value="' + S.EXP_BEFORE + '"' + (dateF === S.EXP_BEFORE ? ' selected' : '') + '>여행 전</option>' +
      t.days.map((d) => '<option value="' + d + '"' + (d === dateF ? ' selected' : '') + '>' + S.dateWithWeek(d) + '</option>').join('') +
      '<option value="' + S.EXP_AFTER + '"' + (dateF === S.EXP_AFTER ? ' selected' : '') + '>여행 후</option>';
    const dateBtn = '<label class="cat date-sel' + (dateAll ? '' : ' on') + '" id="expDateBtn">' +
      '<span id="expDateLabel">' + esc(dateLabel) + '</span>' +
      '<select id="expDateSel" aria-label="경비 날짜 고르기">' + dateOpts + '</select></label>';
    const allChip = '<button class="cat all' + (catAll ? ' on' : '') + '" type="button" data-act="pick-expcat" data-cat="' + ALL + '" id="expAllChip">전체</button>';
    const cats = t.expenseCats.map((c) => '<button class="cat' + (c === cat ? ' on' : '') + '" type="button" data-act="pick-expcat" data-cat="' + esc(c) + '">' + esc(c) + '</button>').join('');
    let sumHTML;
    if (!totals.length) {
      sumHTML = '<div class="sum-top"><b>이번 여행 쓴 돈</b><span>' + (domestic ? '원화로만 더해요' : '통화별로 따로 더해요') + '</span></div><p class="sum-empty">아직 적은 경비가 없어요. 위의 ＋ 경비 추가로 첫 경비를 넣어 보세요.</p>';
    } else if (domestic) {
      const krw = totals[0];
      sumHTML = '<div class="sum-top"><b>이번 여행 쓴 돈</b><span>원화로만 더해요</span></div><div class="cur-row"><div class="cur domestic"><span class="sym">₩</span><span class="amt">' + S.fmtNum(krw.total) + '</span><span class="cnt">원화 ' + krw.count + '건</span></div></div>';
    } else {
      const cols = totals.map((x) => '<div class="cur"><span class="sym">' + esc(S.curSym(x.cur)) + '</span><span class="amt">' + S.fmtNum(x.total) + '</span><span class="cnt">' + esc(S.curName(x.cur)) + ' ' + x.count + '건</span></div>').join('');
      sumHTML = '<div class="sum-top"><b>이번 여행 쓴 돈</b><span>통화별로 따로 더해요</span></div><div class="cur-row">' + cols + '</div>';
    }
    const mine = S.sortExpenses(t.expenses.filter((e) => (catAll || e.cat === cat) && (dateAll || e.date === dateF)));
    const mineTotals = S.totalsByCur(t, mine);
    const rows = mine.map((e) => {
      // v1.1.9 — 경비 세부내역 이모지 배경은 4색 순환 대신 일정 카드 이모지 알약과 같은 연한 단색 하나로 통일
      return '<li><button class="erow" type="button" data-act="edit-expense" data-id="' + e.id + '">' +
        '<span class="eico">' + expIconOf(e.cat, t, e.emoji) + '</span>' +
        '<span class="etxt"><span class="etop"><b>' + esc(e.name) + '</b>' +
          (catAll ? '<em class="ecat">' + esc(e.cat) + '</em>' : '') + '</span>' +
        '<small>' + esc(S.expenseDateLabel(e.date)) + (e.memo ? ' · ' + esc(e.memo) : '') + '<em class="pay ' + (e.pay === 'card' ? 'card' : 'cash') + '">' + (e.pay === 'card' ? '카드' : '현금') + '</em></small>' +
        ((!domestic && e.rateMemo) ? '<em class="erate">' + esc(S.rateMemoText(e.rateMemo, e.cur)) + '</em>' : '') +
        '</span>' +
        '<span class="eamt">' + esc(S.money(e.cur, e.amount)) + '</span></button></li>';
    }).join('');
    const secTitle = (catAll ? '전체' : cat) + (dateAll ? '' : ' · ' + S.expenseDateLabel(dateF));
    const listHTML = mine.length ? '<ul class="elist">' + rows + '</ul>' : '<div class="empty-line">' + esc(secTitle) + ' 내역이 아직 없어요</div>';

    // v1.2.1 — 설정에서 아이 용돈 기능을 켰을 때만 경비 탭 맨 끝에 [ 💰 아이 용돈 ] 탭
    // v1.2.2 — 용돈 ON 이면 고정은 왼쪽 [날짜 ▾] [전체] 까지만 · 내 분류 칩 끝에 [💰 아이 용돈], 그 뒤 [＋] 를 붙여
    //          셋 다 한 줄(.chips-scroll) 안에서 함께 가로 스크롤된다 (고정 탭이 줄을 잡아먹지 않게)
    //          용돈 OFF 면 v1.2.1 그대로: [날짜 ▾] [전체] [내 칩 스크롤] [＋ 고정]
    // v1.2.3 — 설정에서 켰을 때의 표시 이름은 ‘💰 아이’ (기능은 그대로 아이 용돈)
    const allowChip = allowOn ? '<button class="cat allow' + (catAllow ? ' on' : '') + '" type="button" data-act="pick-expcat" data-cat="__allowance" id="expAllowChip" aria-pressed="' + (catAllow ? 'true' : 'false') + '" aria-label="아이 용돈 탭">💰 아이</button>' : '';
    const addChip = '<button class="cat add" type="button" data-act="manage-cats" data-kind="expense" aria-label="분류 편집"><span class="plus">＋</span></button>';
    const catsRow = '<div class="cats" role="tablist" aria-label="경비 분류">' + dateBtn + allChip +
        '<div class="chips-scroll" role="presentation">' + cats + allowChip + (allowOn ? addChip : '') + '</div>' +
        (allowOn ? '' : addChip) + '</div>';
    if (catAllow) return catsRow + (FT.Allowance ? FT.Allowance.adultTab(t) : '');

    return catsRow +
      // v1.2.3 — 폰 경비 탭 버튼 3등분: [ 경비 추가 ] [ 영수증 인식 ] [ 환율 계산기 ]
      '<div class="quickbar three eq3">' +
        '<button class="qbtn main" type="button" data-act="add-expense">＋ 경비 추가</button>' +
        '<button class="qbtn alt" type="button" data-act="receipt-capture">📷 영수증 인식</button>' +
        '<button class="qbtn alt fx" type="button" data-act="open-fx-calc">💱 환율 계산기</button>' +
      '</div>' +
      '<section class="summary" aria-label="경비 합계">' + sumHTML + '</section>' +
      '<div class="sec-head"><h2>' + esc(secTitle) + ' 세부 내역</h2><span>' + mine.length + '건 · <b>' + esc(mine.length ? S.totalsText(mineTotals) : '0') + '</b></span></div>' +
      listHTML;
  }

  /* ========================================================== ③ 짐목록 */
  function tabPacking(t) {
    const cat = ui().packCat;
    const catAll = isAll(cat);
    const label = catAll ? '전체' : cat;
    const allChip = '<button class="cat all' + (catAll ? ' on' : '') + '" type="button" data-act="pick-packcat" data-cat="' + ALL + '" id="packAllChip">전체</button>';
    const cats = t.packingCats.map((c) => '<button class="cat' + (c === cat ? ' on' : '') + '" type="button" data-act="pick-packcat" data-cat="' + esc(c) + '">' + esc(c) + '</button>').join('');
    const mine = t.packing.filter((p) => catAll || p.cat === cat);
    const done = mine.filter((p) => p.done).length;
    const pct = mine.length ? Math.round(done / mine.length * 100) : 0;
    const sorted = mine.slice().sort((a, b) => (b.done ? 1 : 0) - (a.done ? 1 : 0));
    // v1.1.8 — 짐 카드의 ≡ 버튼 삭제: 체크박스를 톡 누르면 체크/체크 해제, 누른 채 위아래로 끌면 순서 바꾸기
    const rows = sorted.map((p) =>
      '<li class="prow' + (p.done ? ' done' : '') + '" data-id="' + p.id + '">' +
        '<button class="chk" type="button" data-act="toggle-pack" data-drag="packing" data-id="' + p.id + '" aria-label="' + (p.done ? '체크 풀기' : '챙김 체크') + '" title="톡 누르면 체크 · 누른 채 위아래로 끌면 순서 바꾸기">✓</button>' +
        '<button class="ptxt" type="button" data-act="edit-pack" data-id="' + p.id + '">' + esc(p.text) + '</button>' +
        (catAll ? '<span class="pcat">' + esc(p.cat) + '</span>' : '') +
        (p.note ? '<span class="pnote">' + esc(p.note) + '</span>' : '') +
        '<button class="pedit" type="button" data-act="edit-pack" data-id="' + p.id + '" aria-label="수정">✎</button>' +
      '</li>').join('');
    const listHTML = mine.length ? '<ul class="packlist">' + rows + '</ul>' : '<div class="empty-line">' + esc(label) + ' 항목이 아직 없어요. 위의 ＋ 항목 추가로 넣어 보세요.</div>';
    return '<div class="cats" role="tablist" aria-label="짐 분류">' + allChip +
        '<div class="chips-scroll" role="presentation">' + cats + '</div>' +
        '<button class="cat add" type="button" data-act="manage-cats" data-kind="packing" aria-label="분류 편집"><span class="plus">＋</span></button></div>' +
      '<div class="quickbar">' +
        '<button class="qbtn main" type="button" data-act="add-pack">＋ 항목 추가</button>' +
        '<button class="qbtn alt" type="button" data-act="load-prev-pack">이전 여행</button>' +
      '</div>' +
      '<section class="pack-sum" aria-label="짐 준비 진행">' +
        '<div class="pack-top"><b>🎒 ' + esc(label) + ' 챙기기</b><span><b>' + done + '</b> / ' + mine.length + ' 챙겼어요</span></div>' +
        '<div class="bar"><i style="width:' + pct + '%"></i></div>' +
        '<p class="pack-sub">챙긴 건 초록색으로 체크돼요 · 안 챙긴 건 아래에 모여 있어요</p>' +
      '</section>' +
      listHTML;
  }

  /* ========================================================== ④ 쇼핑리스트 */
  function tabShopping(t) {
    const store = ui().store;
    const storeAll = isAll(store);
    const domestic = t.kind === 'domestic';
    const allChip = '<button class="store all' + (storeAll ? ' on' : '') + '" type="button" data-act="pick-store" data-cat="' + ALL + '" id="shopAllChip">전체</button>';
    const chips = t.stores.map((s) => '<button class="store' + (s === store ? ' on' : '') + '" type="button" data-act="pick-store" data-cat="' + esc(s) + '">' + esc(s) + '</button>').join('');
    const mine = t.shopping.filter((s) => storeAll || s.store === store);
    const bought = mine.filter((s) => s.bought).length;
    const cards = mine.map((s) => {
      const src = capSrc(s);
      const hasCap = !!src;
      return '<article class="pcard" data-id="' + s.id + '">' +
        '<div class="pmain">' +
          '<span class="drag-handle" data-act="drag-handle" data-drag="shopping" data-id="' + s.id + '" role="button" aria-label="드래그해서 순서 바꾸기" title="드래그해서 순서 바꾸기">≡</span>' +
          '<div class="shot-frame">' +
            '<button class="shot" type="button" data-act="' + (hasCap ? 'view-capture" data-id="' + s.id : 'edit-shop" data-id="' + s.id) + '" aria-label="캡쳐 보기">' +
              (hasCap ? '<img src="' + esc(src) + '" alt="보관한 캡쳐">' : '<span class="noimg">🛍️</span>') +
            '</button>' +
            '<span class="keep' + (hasCap ? '' : ' none') + '">' + (hasCap ? '📷 보관' : '캡쳐 없음') + '</span>' +
          '</div>' +
          '<div class="pinfo">' +
            (!domestic && s.nameOrig ? '<div class="jp" lang="ja">' + esc(s.nameOrig) + '</div>' : '') +
            '<button class="pname" type="button" data-act="edit-shop" data-id="' + s.id + '">' + esc(s.nameKo) + '</button>' +
            '<div class="pmeta">' +
              (s.price != null ? '<span class="price">' + esc(S.money(s.cur, s.price)) + '</span>' : '') +
              '<span class="ptag">' + esc(s.store) + '</span>' +
              (s.memo ? '<span class="pmemo">' + esc(s.memo) + '</span>' : '') +
            '</div>' +
          '</div>' +
          '<button class="buy' + (s.bought ? ' on' : '') + '" type="button" data-act="toggle-bought" data-id="' + s.id + '"><span class="box">✓</span>샀어요</button>' +
        '</div>' +
        '<div class="votes">' +
          '<button class="vote like' + (s.vote === 'like' ? ' on' : '') + '" type="button" data-act="vote-shop" data-id="' + s.id + '" data-v="like">👍 좋아요</button>' +
          '<button class="vote dis' + (s.vote === 'dislike' ? ' on' : '') + '" type="button" data-act="vote-shop" data-id="' + s.id + '" data-v="dislike">👎 싫어요</button>' +
        '</div>' +
        '</article>';
    }).join('');
    return '<div class="stores" role="tablist" aria-label="구매처">' + allChip +
        '<div class="chips-scroll" role="presentation">' + chips + '</div>' +
        '<button class="store add" type="button" data-act="manage-cats" data-kind="store" aria-label="구매처 편집"><span class="plus">＋</span></button></div>' +
      '<div class="quickbar">' +
        '<button class="qbtn main" type="button" data-act="add-shop">＋ 상품 추가</button>' +
        '<button class="qbtn alt" type="button" data-act="shopping-capture">📷 캡쳐 올리기</button>' +
      '</div>' +
      '<div class="shop-head"><h2>' + esc(storeAll ? '전체' : store) + ' 살 것</h2>' +
        '<div class="shop-right">' + (storeAll ? '' : '<a class="shop-map" href="' + esc(S.mapsSearchLink(store)) + '" target="_blank" rel="noopener">📍 근처 ' + esc(store) + '</a>') +
        '<span class="shop-cnt"><b>' + bought + '</b> / ' + mine.length + ' 샀어요</span></div></div>' +
      (mine.length ? '<section class="plist" aria-label="쇼핑 상품">' + cards + '</section>' : '<div class="empty-line">' + (storeAll ? '쇼핑 목록에 살 것이 아직 없어요' : esc(store) + '에서 살 것이 아직 없어요') + '. 캡쳐를 올리거나 ＋ 상품 추가로 넣어 보세요.</div>');
  }

  /* ========================================================== 사진 업로드 */
  async function handleAddPhotos(itemId) {
    const t = trip();
    if (!t) return;
    const files = await FT.UI.pickFiles({ accept: 'image/*', multiple: true });
    if (!files.length) return;
    FT.UI.toast('사진을 가볍게 줄여 저장하는 중… (' + files.length + '장)');
    const res = await FT.Photos.addPhotosToItem({
      trip: t, itemId: itemId, files: files,
      onProgress: (i, n) => { /* 진행 표시는 토스트로 대신 */ }
    });
    if (res.added > 0) {
      let msg = '사진 ' + res.added + '장을 저장했어요 (가벼운 썸네일 ' + (t.photos ? '' : '') + ')';
      if (FT.Sync.isConfigured()) {
        if (res.uploaded) msg = '사진 ' + res.added + '장 저장 · 원본 ' + res.uploaded + '장을 내 드라이브에 올렸어요';
        if (res.failed && res.uploaded) msg += ' (드라이브 실패 ' + res.failed + '장 — 썸네일은 저장됨)';
        else if (res.failed && !res.uploaded) msg = '썸네일 ' + res.added + '장은 저장됐어요 · 드라이브 원본 올리기 실패: ' + (res.errors[0] || '');
      } else {
        msg += ' · 드라이브 원본 백업은 설정(⚙️)에서 연결하면 켜져요';
      }
      FT.UI.toast(msg, { ms: 4200 });
    } else {
      FT.UI.toast('사진을 저장하지 못했어요' + (res.errors[0] ? ' — ' + res.errors[0] : ''), { ms: 3800 });
    }
  }

  /* ========================================================== 사진 모달 */
  let pm = null; // { overlay, sheet, trip, itemId, photoId, originalUrl, originalPhotoId, kidCache, kid, kidLoading }

  function closePhotoModal() {
    if (!pm) return;
    if (pm.originalUrl && !pm.kidCache) FT.Photos.releaseUrl(pm.originalUrl);
    FT.Photos.releaseAll();
    if (pm.overlay && pm.overlay.parentNode) pm.overlay.parentNode.removeChild(pm.overlay);
    if (pm.sheet && pm.sheet.parentNode) pm.sheet.parentNode.removeChild(pm.sheet);
    pm = null;
  }

  function openPhotoModal(opts) {
    const t = opts.trip || trip();
    const it = t && t.itinerary.find((x) => x.id === opts.itemId);
    if (!it) return;
    const idsNow = () => (it.photoIds || []).filter((id) => t.photos[id]);
    const photoIds0 = idsNow();
    if (!photoIds0.length) { FT.UI.toast('아직 사진이 없어요'); return; }
    const startId = photoIds0.includes(opts.photoId) ? opts.photoId : (it.repPhotoId && photoIds0.includes(it.repPhotoId) ? it.repPhotoId : photoIds0[0]);
    if (pm) closePhotoModal();

    /* v1.2.0 — 아이 모드(아이 패드)에서는 드라이브 원본을 바로 대표 사진으로 보여 준다.
       어른 모드(폰)는 예전처럼 가벼운 썸네일 먼저 + '원본 보기' 버튼. */
    const kid = !!opts.kid || !!(document.body && document.body.getAttribute('data-mode') === 'kid');

    const overlay = document.createElement('div');
    overlay.className = 'overlay';
    const sheet = document.createElement('section');
    sheet.className = 'photo-sheet' + (kid ? ' is-kid' : '');
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-modal', 'true');
    sheet.setAttribute('aria-label', '가족 사진 보기');
    document.body.appendChild(overlay);
    document.body.appendChild(sheet);

    pm = { overlay: overlay, sheet: sheet, trip: t, itemId: it.id, photoId: startId, originalUrl: null, originalPhotoId: null, kidCache: false, kid: kid, kidLoading: null };

    function draw() {
      if (!pm) return;
      const photoIds = idsNow();
      if (!photoIds.length) { closePhotoModal(); return; }
      if (!photoIds.includes(pm.photoId)) pm.photoId = photoIds[0];
      const cur = t.photos[pm.photoId];
      const idx = photoIds.indexOf(pm.photoId);
      const thumbSrc = photoSrc(cur);
      const isOriginal = !!(pm.originalUrl && pm.originalPhotoId === pm.photoId);
      const imgSrc = isOriginal ? pm.originalUrl : thumbSrc;
      const loadingKid = !!(pm.kid && pm.kidLoading === pm.photoId && !isOriginal);
      const kbText = (cur.kb || 38) + 'KB';
      const origText = cur.origKb ? (cur.origKb >= 1024 ? (cur.origKb / 1024).toFixed(1) + 'MB' : cur.origKb + 'KB') : '—';
      const repOn = it.repPhotoId === pm.photoId;
      const strip = photoIds.map((id) =>
        '<button class="m-th' + (id === pm.photoId ? ' on' : '') + '" type="button" data-pth="' + id + '" aria-label="사진 고르기">' +
        '<img src="' + esc(photoSrc(t.photos[id])) + '" alt=""></button>').join('');

      let badgeTL;
      if (isOriginal) badgeTL = pm.kid ? '🖼 원본 그대로' : '🔍 원본 · 드라이브에서 잠깐';
      else if (loadingKid) badgeTL = '⏳ 원본 불러오는 중…';
      else badgeTL = '⚡ 가벼운 썸네일 · ' + esc(kbText);

      let primaryHTML;
      if (pm.kid) {
        if (isOriginal) primaryHTML = '<button class="m-primary loaded" type="button" id="pmOriginal" disabled>🖼 원본 그대로 보여 주는 중</button>';
        else if (loadingKid) primaryHTML = '<button class="m-primary" type="button" id="pmOriginal" disabled>⏳ 드라이브에서 원본 불러오는 중…</button>';
        else if (cur.driveFileId) primaryHTML = '<button class="m-primary" type="button" id="pmOriginal">🔍 원본 다시 불러오기</button>';
        else primaryHTML = '<button class="m-primary" type="button" id="pmOriginal" disabled>썸네일만 있어요</button>';
      } else {
        primaryHTML = '<button class="m-primary' + (isOriginal ? ' loaded' : '') + '" type="button" id="pmOriginal">' +
          (isOriginal ? '원본 닫기 (바로 비우기)' : '🔍 원본 보기 (드라이브에서 잠깐 불러오기)') + '</button>';
      }

      const sizesHTML = pm.kid ? '' :
        '<div class="m-sizes">' +
          '<div class="m-size"><b>' + esc(kbText) + '</b><span>썸네일 한 장</span></div>' +
          '<div class="m-size"><b>500장 ≈ 5~10MB</b><span>폰에 두는 썸네일 전부</span></div>' +
          '<div class="m-size"><b>0MB</b><span>폰에 남는 원본</span></div>' +
        '</div>';
      const noteHTML = pm.kid
        ? '<div class="m-note"><span class="ico">🖼</span><div><b>아이 패드에서는 원본 사진 그대로 보여요</b>' +
          '<p>한 번 받은 원본은 이 패드에 캐시해 다음에도 바로 보여요 · 가족 사진은 AI에 보내지 않아요</p></div></div>'
        : '<div class="m-note"><span class="ico">🧹</span><div><b>닫으면 폰에서 바로 비워요 (용량 0)</b>' +
          '<p>원본은 볼 때만 잠깐 받아 오고, 닫으면 폰에 남기지 않아요</p></div></div>';
      const footText = pm.kid
        ? '아이 패드 · 사진은 내 구글 드라이브에만 보관해요 · 바깥을 누르면 닫혀요'
        : '썸네일이 먼저 가볍게 뜨고, 원본은 필요할 때만 불러와요 · 바깥을 누르면 닫혀요';

      sheet.innerHTML =
        '<div class="handle" aria-hidden="true"></div>' +
        '<div class="m-head"><div style="min-width:0"><div class="m-kicker">🖼 우리 가족 사진 · ' + (isOriginal ? (pm.kid ? '원본' : '원본') : (loadingKid ? '원본 준비 중' : '썸네일')) + '</div>' +
        '<h2>' + S.dateWithWeek(it.date) + ' · ' + esc(it.place) + '</h2></div>' +
        '<button class="m-close" type="button" data-pm="close" aria-label="닫기">✕</button></div>' +
        '<div class="m-body">' +
          '<div class="m-photo">' +
            '<img id="pmImg" src="' + esc(imgSrc) + '" alt="' + esc(it.place) + ' 가족 사진">' +
            '<span class="m-badge tl">' + badgeTL + '</span>' +
            '<span class="m-badge tr">' + (it.time ? esc(it.time) + ' · ' : '') + (idx + 1) + '/' + photoIds.length + '</span>' +
          '</div>' +
          '<div class="m-strip">' + strip + '<span class="cnt">이 일정 사진 ' + photoIds.length + '장</span></div>' +
          '<div class="m-info">📁 우리 가족 앨범 · 원본 ' + esc(origText) + ' · 내 구글 드라이브에만 보관' + (cur.demo ? ' (예시 사진)' : '') + '</div>' +
          sizesHTML +
          primaryHTML +
          '<div class="m-tools">' +
            '<button type="button" data-pm="rep"' + (repOn ? ' disabled style="opacity:.6"' : '') + '>' + (repOn ? '⭐ 대표 사진이에요' : '⭐ 대표 사진으로') + '</button>' +
            '<button type="button" class="danger" data-pm="del">🗑 이 사진 지우기</button>' +
          '</div>' +
          noteHTML +
          '<p class="m-foot">' + footText + '</p>' +
        '</div>';

      const imgEl = sheet.querySelector('#pmImg');
      imgEl.addEventListener('error', () => {
        // 다시 그리기로 사라진 옛 이미지의 error 는 무시 (원본이 정상으로 떠 있는데 썸네일로 되돌아가는 것 방지)
        if (!imgEl.isConnected) return;
        if (!(pm && pm.originalUrl && pm.originalPhotoId === pm.photoId && imgEl.getAttribute('src') === pm.originalUrl)) return;
        if (pm.kid) { pm.kidLoading = null; /* 썸네일로 자연스럽게 */ }
        else { FT.UI.toast('원본을 보여 줄 수 없어요 — 썸네일로 보여요'); }
        dropOriginal();
        draw();
      });
    }

    function dropOriginal() {
      if (pm && pm.originalUrl) {
        if (!pm.kidCache) FT.Photos.releaseUrl(pm.originalUrl);
        pm.originalUrl = null;
        pm.originalPhotoId = null;
        pm.kidCache = false;
      }
    }

    async function loadOriginal() {
      if (!pm) return;
      const cur = t.photos[pm.photoId];
      if (!cur) return;
      const btn = sheet.querySelector('#pmOriginal');
      if (pm.originalUrl && pm.originalPhotoId === pm.photoId) { dropOriginal(); draw(); return; }
      if (!cur.driveFileId) {
        if (cur.demo) FT.UI.toast('예시 사진이라 원본은 없어요 — 실제 여행 사진은 내 드라이브에서 원본을 불러와요');
        else FT.UI.toast('이 사진은 드라이브에 원본이 없어요 (썸네일만 보관됨) — 썸네일로 보여요', { ms: 3600 });
        return;
      }
      if (btn) { btn.disabled = true; btn.textContent = '드라이브에서 불러오는 중…'; }
      try {
        const res = await FT.Photos.getOriginalUrl(cur);
        if (!pm || pm.photoId !== cur.id) { FT.Photos.releaseUrl(res.url); return; }
        dropOriginal();
        pm.originalUrl = res.url;
        pm.originalPhotoId = cur.id;
        pm.kidCache = false;
        draw();
      } catch (e) {
        if (btn) { btn.disabled = false; btn.textContent = '🔍 원본 보기 (드라이브에서 잠깐 불러오기)'; }
        FT.UI.toast(e.message || '원본을 불러오지 못했어요', { ms: 3800 });
      }
    }

    /* v1.2.0 — 아이 모드: 사진을 열면 드라이브 원본을 바로 불러와(캐시 우선) 크게 보여 준다. 실패하면 썸네일 그대로. */
    async function kidAutoOriginal() {
      if (!pm || !pm.kid) return;
      const cur = t.photos[pm.photoId];
      if (!cur || cur.demo || !cur.driveFileId) return;
      const cached = FT.Photos.peekKidOriginal(cur.id);
      if (cached) {
        if (pm.originalPhotoId !== cur.id) { dropOriginal(); pm.originalUrl = cached; pm.originalPhotoId = cur.id; pm.kidCache = true; pm.kidLoading = null; draw(); }
        return;
      }
      const wantId = cur.id;
      pm.kidLoading = wantId;
      draw();
      let url = '';
      try { url = await FT.Photos.getKidOriginalUrl(t, cur); } catch (e) { url = ''; }
      if (!pm || pm.photoId !== wantId) return;
      pm.kidLoading = null;
      if (url) { dropOriginal(); pm.originalUrl = url; pm.originalPhotoId = wantId; pm.kidCache = true; }
      draw();
    }

    sheet.addEventListener('click', async (e) => {
      if (!pm) return;
      const pth = e.target.closest('[data-pth]');
      if (pth) {
        const id = pth.getAttribute('data-pth');
        if (id !== pm.photoId) { dropOriginal(); pm.photoId = id; pm.kidLoading = null; draw(); if (pm.kid) kidAutoOriginal(); }
        return;
      }
      const b = e.target.closest('[data-pm]');
      if (b) {
        const act = b.getAttribute('data-pm');
        if (act === 'close') { closePhotoModal(); return; }
        if (act === 'rep') {
          const repId = pm.photoId;
          S.updateItineraryItem(t, it.id, { repPhotoId: repId });
          it.repPhotoId = repId;
          FT.UI.toast('대표 사진으로 골랐어요');
          if (pm) draw();
          return;
        }
        if (act === 'del') {
          /* v1.2.0 버그 수정 — 확인 창이 사진 시트 위로 뜨고(z-index), 확인을 기다리는 동안
             사진 시트가 닫혀 pm 이 null 이 되어도 '지우기'가 취소되지 않도록 값을 먼저 붙잡아 둔다. */
          const delId = pm.photoId;
          const delItemId = it.id;
          const wasLast = idsNow().length <= 1;
          const ok = await FT.UI.confirm({ title: '이 사진을 지울까요?', message: '이 기기의 썸네일과 내 드라이브의 원본이 함께 지워져요.', okLabel: '지우기', danger: true });
          if (!ok) return;
          if (pm) { if (pm.photoId === delId) dropOriginal(); else if (pm.originalPhotoId === delId) dropOriginal(); }
          await FT.Photos.deletePhoto(t, delItemId, delId);
          if (!pm) { FT.UI.toast('사진을 지웠어요'); return; }
          const left = idsNow();
          if (!left.length || wasLast) { closePhotoModal(); FT.UI.toast('사진을 지웠어요'); return; }
          if (pm.photoId === delId) pm.photoId = left[0];
          pm.kidLoading = null;
          draw();
          FT.UI.toast('사진을 지웠어요');
          if (pm.kid) kidAutoOriginal();
        }
        return;
      }
      if (e.target.closest('#pmOriginal')) {
        if (pm.kid) { if (!(pm.originalUrl && pm.originalPhotoId === pm.photoId)) kidAutoOriginal(); }
        else loadOriginal();
      }
    });
    overlay.addEventListener('click', closePhotoModal);
    draw();
    if (kid) kidAutoOriginal();
  }
  FT.PhotoModal = { open: openPhotoModal, close: closePhotoModal, isOpen: function () { return !!pm; } };

  /* ========================================================== 동작들: 일정 */
  Object.assign(A, {
    'pick-day': function (el) {
      ui().day = el.getAttribute('data-date');
      FT.App.render();
    },
    'edit-day-label': function () {
      const t = trip(); const day = ui().day;
      const cur = (t.dayLabels && t.dayLabels[day]) || '';
      const sh = FT.UI.openSheet({
        kicker: '🏷️ ' + S.dateWithWeek(day),
        title: '이 날의 이름',
        body: '<label class="field"><span>이 날을 한마디로 (예: 🏰 디즈니랜드)</span><input class="input" id="dlInput" maxlength="20" value="' + esc(cur) + '" placeholder="예: 디즈니랜드"></label>' +
          '<div class="sheet-foot"><button class="btn primary" type="button" id="dlSave">저장</button><button class="btn ghost" type="button" id="dlCancel">취소</button></div>'
      });
      sh.body.querySelector('#dlCancel').addEventListener('click', () => sh.close());
      sh.body.querySelector('#dlSave').addEventListener('click', () => {
        S.setDayLabel(t, day, sh.body.querySelector('#dlInput').value);
        sh.close();
      });
    },
    'add-item': function () { openItemForm(null); },
    'edit-item': function (el) { openItemForm(el.getAttribute('data-id')); },
    'add-photo': function (el) { handleAddPhotos(el.getAttribute('data-item')); },
    'open-photo': function (el) {
      openPhotoModal({ trip: trip(), itemId: el.getAttribute('data-item'), photoId: el.getAttribute('data-photo'), kid: (document.body && document.body.getAttribute('data-mode') === 'kid') });
    },
    'paste-schedule': function () { openPasteSheet(); },
    // v1.1 — 숙소 바 · 하루 맞바꾸기 · ≡ 드래그 핸들(클릭은 아무것도 안 함)
    'add-stay': function (el) { openStayForm(null, el.getAttribute('data-date') || formDay(trip())); },
    'edit-stay': function (el) { openStayForm(el.getAttribute('data-id'), el.getAttribute('data-date') || formDay(trip())); },
    'swap-day': function () { openSwapSheet(); },
    'open-map': function () { if (FT.TravelMap) FT.TravelMap.open({ mode: 'adult', day: ui().day }); },
    'drag-handle': function () { /* 드래그는 pointer 이벤트로 처리 */ }
  });

  /* ------------------------------------------------ 일정 추가/수정 */
  function openItemForm(itemId) {
    const t = trip();
    const it = itemId ? t.itinerary.find((x) => x.id === itemId) : null;
    const editing = !!it;
    const base = it || { date: ui().day, time: '', place: '', memo: '', mapUrl: '', emoji: '' };
    const startLabel = base.date === S.UNDECIDED ? '📌 미정' : S.dateWithWeek(base.date);
    const sh = FT.UI.openSheet({
      kicker: editing ? '✎ 일정 고치기' : '＋ ' + startLabel + ' 일정',
      title: editing ? '일정 고치기' : '일정 추가',
      body: '' +
        '<div class="row2">' +
          '<label class="field"><span>날짜</span><select class="input" id="itDate">' + itemDateOptions(t, base.date) + '</select></label>' +
          '<label class="field"><span>시간 (선택)</span><input class="input" id="itTime" inputmode="numeric" placeholder="830 · 14 · 2시" value="' + esc(base.time || '') + '"></label>' +
        '</div>' +
        // v1.1.7 — 장소 이름 왼쪽에 작은 정사각형 이모지 입력칸 [ ≡ ][ 장소명 ] (추가되는 줄 0줄 · 비워 두면 흐릿한 ≡)
        '<div class="field"><span>장소 이름 (필수)</span><div class="place-row">' +
          '<input class="input place-emoji" id="itEmoji" type="text" inputmode="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="≡" aria-label="일정 이모지 (선택 · 한 글자)" title="이모지 1개 (비워 두면 ≡)" value="' + esc(base.emoji || '') + '">' +
          '<input class="input place-name" id="itPlace" maxlength="50" placeholder="예: 오다이바 레고랜드" aria-label="장소 이름" value="' + esc(base.place || '') + '">' +
        '</div></div>' +
        '<label class="field"><span>짧은 메모 (선택)</span><input class="input" id="itMemo" maxlength="80" placeholder="예: 제2터미널 · 스카이라이너" value="' + esc(base.memo || '') + '"></label>' +
        '<label class="field"><span>구글맵 링크 (선택)</span><input class="input" id="itMap" inputmode="url" placeholder="비워 두면 장소 이름으로 자동 검색해요" value="' + esc(base.mapUrl || '') + '"></label>' +
        (editing
          // v1.1.8 — 수정 모달 버튼 통일: [삭제] │ [저장] 50:50 한 줄 · 취소는 우상단 ×
          ? '<div class="sheet-foot split edit-foot">' +
              '<button class="btn danger" type="button" id="itDel">삭제</button>' +
              '<button class="btn primary" type="button" id="itSave">저장</button>' +
            '</div>'
          : '<div class="sheet-foot split" id="itFoot">' +
              '<button class="btn soft" type="button" id="itSaveMore">계속 추가</button>' +
              '<button class="btn primary" type="button" id="itSave">추가하고 닫기</button>' +
            '</div>')
    });
    const $ = (s) => sh.body.querySelector(s);
    const fmtTimeInput = () => {
      const el = $('#itTime');
      if (!el) return;
      const nt = normalizeTime(el.value);
      if (nt !== null && el.value.trim() !== nt) el.value = nt;
    };
    $('#itTime').addEventListener('blur', fmtTimeInput);
    $('#itTime').addEventListener('change', fmtTimeInput);
    // v1.1.7 — 이모지 입력칸: 첫 grapheme cluster(이모지 1개)만 남긴다 (IME 조합 중에는 건드리지 않음)
    const emojiEl = $('#itEmoji');
    const tidyEmoji = () => {
      const g = S.firstGrapheme(emojiEl.value);
      if (emojiEl.value !== g) emojiEl.value = g;
    };
    // v1.1.8 — 🏨 이모지를 넣었는데 장소명이 비어 있으면 그날 숙소 이름·구글맵 링크·좌표를 자동으로 채운다 (이미 적은 글자는 덮어쓰지 않음)
    let autoStayGeo = null;
    function fillFromStayIfHotel() {
      const em = S.firstGrapheme(emojiEl.value);
      if (em.indexOf('🏨') < 0) return;
      const dv = $('#itDate').value;
      if (!dv || dv === S.UNDECIDED) return;
      const stay = S.stayForDate(t, dv);
      if (!stay) return;
      const placeEl = $('#itPlace');
      if (placeEl.value.trim()) return;
      placeEl.value = stay.name || '';
      const mapEl = $('#itMap');
      if (mapEl && !mapEl.value.trim() && stay.mapUrl) mapEl.value = stay.mapUrl;
      autoStayGeo = { name: placeEl.value.trim(), lat: stay.lat, lng: stay.lng, geoLabel: stay.geoLabel || stay.address || '' };
    }
    emojiEl.addEventListener('input', (e) => { if (e.isComposing) return; tidyEmoji(); fillFromStayIfHotel(); });
    emojiEl.addEventListener('compositionend', () => { tidyEmoji(); fillFromStayIfHotel(); });
    emojiEl.addEventListener('blur', tidyEmoji);
    $('#itDate').addEventListener('change', fillFromStayIfHotel);
    function saveItem(closeAfter) {
      const place = $('#itPlace').value.trim();
      if (!place) { FT.UI.toast('장소 이름은 꼭 넣어 주세요'); return; }
      const rawTime = $('#itTime').value.trim();
      const time = normalizeTime(rawTime);
      if (time === null) { FT.UI.toast('시간은 830 · 14 · 2시 처럼 숫자만 넣어도 돼요'); return; }
      const data = {
        date: $('#itDate').value, time: time, place: place,
        memo: $('#itMemo').value.trim(), mapUrl: $('#itMap').value.trim(),
        emoji: S.firstGrapheme(emojiEl.value)
      };
      if (autoStayGeo && place === autoStayGeo.name && autoStayGeo.lat != null && autoStayGeo.lng != null) {
        data.lat = autoStayGeo.lat; data.lng = autoStayGeo.lng; data.geoLabel = autoStayGeo.geoLabel || '';
      }
      if (editing) {
        ui().day = data.date;
        S.updateItineraryItem(t, it.id, data);
        sh.close();
        FT.UI.toast('일정을 고쳤어요');
        return;
      }
      ui().day = data.date;
      S.addItinerary(t, [data]);
      if (closeAfter) {
        sh.close();
        FT.UI.toast(data.date === S.UNDECIDED ? '📌 미정에 담았어요' : '일정을 추가했어요');
      } else {
        // 계속 추가 — 날짜는 유지하고 입력 칸만 비워 바로 다음 일정을 적을 수 있게
        $('#itPlace').value = ''; $('#itTime').value = ''; $('#itMemo').value = ''; $('#itMap').value = ''; emojiEl.value = '';
        autoStayGeo = null;
        FT.UI.toast(data.date === S.UNDECIDED ? '📌 미정에 담았어요!' : '추가했어요!');
        try { $('#itPlace').focus(); } catch (e) { /* ignore */ }
      }
    }
    $('#itSave').addEventListener('click', () => saveItem(true));
    if (!editing) $('#itSaveMore').addEventListener('click', () => saveItem(false));
    if (editing) {
      $('#itDel').addEventListener('click', async () => {
        const ok = await FT.UI.confirm({ title: '일정을 지울까요?', message: '「' + it.place + '」 일정을 지워요. 사진 썸네일도 함께 지워져요.', okLabel: '지우기', danger: true });
        if (!ok) return;
        for (const pid of (it.photoIds || []).slice()) {
          try { await FT.Photos.deletePhoto(t, it.id, pid); } catch (e) { /* ignore */ }
        }
        const day = it.date;
        S.deleteItineraryItem(t, it.id);
        ui().day = day;
        sh.close();
        FT.UI.toast('일정을 지웠어요');
      });
    }
  }

  /* ------------------------------------------------ 일정 한 번에 붙여 넣기 */
  function openPasteSheet() {
    const t = trip();
    let pv = null;
    const sh = FT.UI.openSheet({
      kicker: '📋 일정 한 번에 붙여 넣기',
      title: '여러 줄을 붙여 넣어요',
      body: '' +
        '<label class="field"><span>일정 글을 그대로 붙여 넣어 주세요</span>' +
        '<textarea class="input" id="pasteText" rows="6" spellcheck="false" placeholder="1/5&#10;나리타 11:5&#10;2시 체크인 | 미나토구 카이간 3-3-18&#10;1/6 9시 디즈니랜드 - 성 앞에서 사진"></textarea>' +
        '<small class="hint">날짜(1/5 · 1월 5일 · 1.5 · 2027-01-05), 시간(11:5 → 11:05 · 2시 → 14:00 · 2시 반 → 14:30)을 줄 앞이든 뒤든 알아서 찾아요. 나머지는 장소 이름, | 또는 - 뒤는 메모. AI 없이 규칙으로만 읽어요.</small></label>' +
        '<div class="btn-row" style="margin-top:8px">' +
          '<button class="btn soft sm" type="button" id="pasteSample">예시 넣어 보기</button>' +
          '<button class="btn primary sm" type="button" id="pastePreview">미리보기</button>' +
        '</div>' +
        '<div id="pasteResult"></div>'
    });
    const $ = (s) => sh.body.querySelector(s);
    $('#pasteSample').value = '';
    $('#pasteSample').addEventListener('click', () => {
      $('#pasteText').value = '1/5\n나리타 11:5\n2시 체크인\n1/6 9시 디즈니랜드 - 성 앞에서 가족사진\n1/6 3시 반 퍼레이드 | 길목에서\n1/7 오후 7시 불꽃놀이 | 밤하늘';
      $('#pastePreview').click();
    });

    function renderPreview() {
      const res = $('#pasteResult');
      if (!pv) { res.innerHTML = ''; return; }
      const onCount = pv.filter((r) => r.on && r.place.trim()).length;
      const notes = pv.notes || [];
      const rows = pv.map((r, i) =>
        '<div class="pv-row' + (r.on ? '' : ' off') + '" data-i="' + i + '">' +
          '<div class="pv-top">' +
            '<button class="pv-chk' + (r.on ? ' on' : '') + '" type="button" data-f="on" aria-label="포함">✓</button>' +
            '<select class="pv-date" data-f="date">' + dateOptions(t, r.date) + '</select>' +
            '<input class="pv-time" data-f="time" inputmode="numeric" placeholder="시간" value="' + esc(r.time) + '">' +
            '<button class="pv-del" type="button" data-f="del" aria-label="줄 빼기">✕</button>' +
          '</div>' +
          '<input class="pv-place" data-f="place" placeholder="장소 이름" value="' + esc(r.place) + '">' +
          '<input class="pv-memo" data-f="memo" placeholder="메모 (선택)" value="' + esc(r.memo) + '">' +
          (r.notes && r.notes.length ? r.notes.map((n) => '<div class="pv-note">' + esc(n) + '</div>').join('') : '') +
        '</div>').join('');
      res.innerHTML =
        (notes.length ? '<div class="note-box warn">' + notes.map((n) => esc(n)).join('<br>') + '</div>' : '') +
        (pv.length ? '<div class="sec-head"><h2>미리보기 표</h2><span><b>' + onCount + '</b>개 저장 예정</span></div><div class="pv-list">' + rows + '</div>' +
          '<div class="sheet-foot"><button class="btn primary" type="button" id="pasteSave">' + onCount + '개 일정 저장하기</button></div>' +
          '<p class="m-foot">날짜·시간·장소·메모를 여기서 고친 뒤 저장하세요</p>'
          : '<div class="note-box warn">읽을 수 있는 일정이 없었어요. 예: <b>나리타 11:5</b> · <b>2시 체크인</b></div>');
    }

    $('#pastePreview').addEventListener('click', () => {
      const text = $('#pasteText').value;
      const out = FT.Parser.parseSchedule(text, { days: t.days, defaultDate: ui().day === S.UNDECIDED ? t.days[0] : ui().day });
      pv = out.rows.map((r) => ({ on: true, date: r.date, time: r.time, place: r.place, memo: r.memo, notes: r.notes }));
      pv.notes = out.notes;
      renderPreview();
    });

    $('#pasteResult').addEventListener('input', (e) => {
      if (!pv) return;
      const rowEl = e.target.closest('.pv-row');
      const f = e.target.getAttribute('data-f');
      if (!rowEl || !f || f === 'on' || f === 'del') return;
      const i = Number(rowEl.getAttribute('data-i'));
      if (!pv[i]) return;
      pv[i][f] = e.target.value;
      if (f === 'date') pv[i].date = e.target.value;
    });
    $('#pasteResult').addEventListener('change', (e) => {
      if (!pv) return;
      const rowEl = e.target.closest('.pv-row');
      const f = e.target.getAttribute('data-f');
      if (!rowEl || !f || f === 'on' || f === 'del') return;
      const i = Number(rowEl.getAttribute('data-i'));
      if (!pv[i]) return;
      if (f === 'date') pv[i].date = e.target.value;
      if (f === 'time') {
        const nt = normalizeTime(e.target.value);
        if (nt !== null) { pv[i].time = nt; e.target.value = nt; }
      }
    });
    $('#pasteResult').addEventListener('click', (e) => {
      if (!pv) return;
      if (e.target.closest('#pasteSave')) {
        const rows = [];
        for (let i = 0; i < pv.length; i++) {
          const r = pv[i];
          if (!r.on) continue;
          const place = String(r.place || '').trim();
          if (!place) continue;
          const time = normalizeTime(r.time);
          if (time === null) { FT.UI.toast((i + 1) + '번째 줄 시간을 확인해 주세요: ' + r.time); return; }
          rows.push({ date: r.date, time: time, place: place, memo: String(r.memo || '').trim(), mapUrl: '' });
        }
        if (!rows.length) { FT.UI.toast('저장할 일정이 없어요'); return; }
        const added = S.addItinerary(t, rows);
        sh.close();
        // 📌 미정 화면에서 붙여 넣었으면 첫 번째로 넣은 날짜 화면으로 옮겨 결과를 보여 준다
        if (added.length && ui().day === S.UNDECIDED) { ui().day = added[0].date; FT.App.render(); }
        FT.UI.toast(added.length + '개 일정을 넣었어요');
        return;
      }
      const b = e.target.closest('[data-f]');
      if (!b) return;
      const rowEl = b.closest('.pv-row');
      const f = b.getAttribute('data-f');
      const i = Number(rowEl.getAttribute('data-i'));
      if (f === 'on') { pv[i].on = !pv[i].on; renderPreview(); }
      else if (f === 'del') { pv.splice(i, 1); renderPreview(); }
    });
  }

  /* ------------------------------------------------ 숙소 관리 (v1.1) */
  function openStayForm(stayId, day) {
    const t = trip();
    const s0 = stayId ? (t.stays || []).find((x) => x.id === stayId) : null;
    const editing = !!s0;
    const firstDay = t.days[0] || t.start;
    const lastDay = t.days[t.days.length - 1] || t.end || t.start;
    const base = s0 || { name: '', address: '', mapUrl: '', startDate: day || firstDay, endDate: lastDay, memo: '' };
    if (!t.days.includes(base.startDate)) base.startDate = firstDay;
    if (!t.days.includes(base.endDate)) base.endDate = lastDay;
    if (S.daysBetween(base.startDate, base.endDate) < 0) base.endDate = base.startDate;
    const all = (t.stays || []);
    const stayList = all.length
      ? '<div class="stay-list"><span class="stay-list-t">🏨 여행 숙소 ' + all.length + '곳</span>' +
          all.map((x) => '<button class="stay-chip' + (s0 && x.id === s0.id ? ' on' : '') + '" type="button" data-stay-pick="' + esc(x.id) + '"><b>' + esc(x.name) + '</b><small>' + esc(S.stayPeriodLabel(x)) + '</small></button>').join('') +
          (editing ? '<button class="stay-chip add" type="button" data-stay-new="1">＋ 새 숙소</button>' : '') +
        '</div>'
      : '';
    const sh = FT.UI.openSheet({
      kicker: editing ? '✎ 숙소 관리' : '🏨 숙소 등록',
      title: editing ? '숙소 고치기' : '오늘 숙소 등록하기',
      body: '' +
        stayList +
        '<label class="field"><span>숙소 이름 (필수)</span><input class="input" id="stName" maxlength="40" placeholder="예: 미나토구 카이간 숙소" value="' + esc(base.name) + '"></label>' +
        '<label class="field"><span>위치 · 주소 (선택)</span><input class="input" id="stAddr" maxlength="80" placeholder="예: 도쿄도 미나토구 카이간 3-3-18" value="' + esc(base.address) + '"></label>' +
        '<div class="row2">' +
          '<label class="field"><span>체크인 날짜</span><select class="input" id="stStart">' + dateOptions(t, base.startDate) + '</select></label>' +
          '<label class="field"><span>체크아웃 날짜</span><select class="input" id="stEnd">' + dateOptions(t, base.endDate) + '</select></label>' +
        '</div>' +
        '<button class="btn dash sm" type="button" id="stAllDays" style="margin-top:8px">🗓 여행 기간 전체 한 번에 적용 (' + S.shortDate(firstDay) + '~' + S.shortDate(lastDay) + ')</button>' +
        '<label class="field"><span>구글맵 링크 (선택)</span><input class="input" id="stMap" inputmode="url" placeholder="비워 두면 숙소 이름·주소로 구글맵 검색" value="' + esc(base.mapUrl) + '"></label>' +
        '<label class="field"><span>메모 (선택)</span><input class="input" id="stMemo" maxlength="80" placeholder="예: 7박 · 조식 포함 · 체크인 15시" value="' + esc(base.memo) + '"></label>' +
        (editing
          // v1.1.8 — 수정 모달 버튼 통일: [삭제] │ [저장] 50:50 · 취소 없음
          ? '<div class="sheet-foot split edit-foot">' +
              '<button class="btn danger" type="button" id="stDel">삭제</button>' +
              '<button class="btn primary" type="button" id="stSave">저장</button>' +
            '</div>'
          : '<div class="sheet-foot">' +
              '<button class="btn primary" type="button" id="stSave">이 숙소 등록</button>' +
              '<button class="btn ghost" type="button" id="stCancel">취소</button>' +
            '</div>') +
        '<p class="m-foot">숙소 바의 이름·📍 를 누르면 구글맵으로 열려요 · 기간 중 숙소가 바뀌면 각각 등록하세요</p>'
    });
    const $ = (q) => sh.body.querySelector(q);
    $('#stAllDays').addEventListener('click', () => {
      $('#stStart').value = firstDay;
      $('#stEnd').value = lastDay;
      FT.UI.toast('여행 기간 전체로 날짜를 맞췄어요');
    });
    const stCancelBtn = $('#stCancel');
    if (stCancelBtn) stCancelBtn.addEventListener('click', () => sh.close());
    sh.body.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-stay-pick]');
      if (chip) { const id = chip.getAttribute('data-stay-pick'); sh.close(); openStayForm(id, day); return; }
      if (e.target.closest('[data-stay-new]')) { sh.close(); openStayForm(null, day); }
    });
    $('#stSave').addEventListener('click', () => {
      const name = $('#stName').value.trim();
      if (!name) { FT.UI.toast('숙소 이름을 넣어 주세요'); return; }
      let startDate = $('#stStart').value, endDate = $('#stEnd').value;
      if (S.daysBetween(startDate, endDate) < 0) { const x = startDate; startDate = endDate; endDate = x; }
      const data = { name: name, address: $('#stAddr').value.trim(), mapUrl: $('#stMap').value.trim(), startDate: startDate, endDate: endDate, memo: $('#stMemo').value.trim() };
      if (editing) { S.updateStay(t, s0.id, data); sh.close(); FT.UI.toast('숙소 정보를 고쳤어요'); }
      else { S.addStay(t, data); sh.close(); FT.UI.toast('숙소를 등록했어요'); }
    });
    if (editing) {
      $('#stDel').addEventListener('click', async () => {
        const ok = await FT.UI.confirm({ title: '이 숙소를 지울까요?', message: '「' + s0.name + '」 (' + S.stayPeriodLabel(s0) + ')', okLabel: '지우기', danger: true });
        if (!ok) return;
        S.deleteStay(t, s0.id); sh.close(); FT.UI.toast('숙소를 지웠어요');
      });
    }
  }

  /* ------------------------------------------------ 하루 일정 통째로 다른 날과 맞바꾸기 (v1.1) */
  function openSwapSheet() {
    const t = trip();
    const cur = ui().day;
    const curItems = S.dayItems(t, cur).length;
    const curLab = (t.dayLabels && t.dayLabels[cur]) || '';
    const rows = t.days.filter((d) => d !== cur).map((d) => {
      const n = S.dayItems(t, d).length;
      const lab = (t.dayLabels && t.dayLabels[d]) || '';
      return '<button class="swap-row" type="button" data-swap="' + d + '">' +
        '<b>' + S.dateWithWeek(d) + '</b>' +
        (lab ? '<span class="swap-lab">' + esc(lab) + '</span>' : '<span class="swap-lab none">이름 없음</span>') +
        '<small>일정 ' + n + '곳</small><em>⇄</em></button>';
    }).join('');
    const sh = FT.UI.openSheet({
      kicker: '⇄ 하루 통째로 맞바꾸기',
      title: S.dateWithWeek(cur) + ' 일정을 어느 날과 바꿀까요?',
      body: '' +
        '<div class="note-box">' + S.dateWithWeek(cur) + ' <b>' + esc(curLab || '이름 없음') + ' · 일정 ' + curItems + '곳</b> 과 고른 날의 <b>세부 일정 목록 + 하루 이름(테마)</b> 이 한 번에 서로 바뀌어요. 사진도 일정을 따라 함께 옮겨져요.</div>' +
        '<div class="swap-list">' + rows + '</div>' +
        '<div class="sheet-foot"><button class="btn ghost" type="button" id="swapCancel">취소</button></div>'
    });
    sh.body.querySelector('#swapCancel').addEventListener('click', () => sh.close());
    sh.body.addEventListener('click', (e) => {
      const b = e.target.closest('[data-swap]');
      if (!b) return;
      const other = b.getAttribute('data-swap');
      const ok = S.swapDays(t, cur, other);
      sh.close();
      FT.UI.toast(ok ? S.dateWithWeek(cur) + ' ↔ ' + S.dateWithWeek(other) + ' 일정을 맞바꿨어요' : '맞바꾸지 못했어요');
    });
  }

  /* ========================================================== 동작들: 경비 */
  Object.assign(A, {
    'pick-expcat': function (el) { ui().expCat = el.getAttribute('data-cat'); FT.App.render(); },
    'pick-packcat': function (el) { ui().packCat = el.getAttribute('data-cat'); FT.App.render(); },
    'pick-store': function (el) { ui().store = el.getAttribute('data-cat'); FT.App.render(); },
    'add-expense': function () { openExpenseForm(null); },
    'edit-expense': function (el) { openExpenseForm(el.getAttribute('data-id')); },
    'manage-cats': function (el) { openCatManager(el.getAttribute('data-kind')); },
    'toggle-pack': function (el) { S.togglePacking(trip(), el.getAttribute('data-id')); },
    'add-pack': function () { openPackingForm(null); },
    'edit-pack': function (el) { openPackingForm(el.getAttribute('data-id')); },
    'load-prev-pack': function () { openLoadPrevPacking(); },
    'add-shop': function () { openShopForm(null); },
    'edit-shop': function (el) { openShopForm(el.getAttribute('data-id')); },
    'view-capture': function (el) {
      const t = trip(); const s = t.shopping.find((x) => x.id === el.getAttribute('data-id'));
      const src = capSrc(s);
      if (!src) return;
      FT.UI.openSheet({
        kicker: '📷 보관한 캡쳐',
        title: s.nameKo,
        body: '<div class="m-photo" style="height:auto;max-height:58vh;background:#FAF0EA"><img src="' + esc(src) + '" alt="보관한 캡쳐" style="object-fit:contain;max-height:58vh"></div>' +
          '<p class="m-foot">앱 안에 보관된 캡쳐 이미지예요 · 사진첩에서 지워도 여기 남아 있어요</p>' +
          '<div class="sheet-foot"><button class="btn soft" type="button" id="capEdit">상품 정보 고치기</button></div>',
        onClose: () => {}
      }).body.querySelector('#capEdit').addEventListener('click', () => { FT.UI.closeAllSheets(); openShopForm(s.id); });
    },
    'toggle-bought': function (el) {
      const t = trip(); const s = t.shopping.find((x) => x.id === el.getAttribute('data-id'));
      if (!s) return;
      S.updateShopping(t, s.id, { bought: !s.bought });
    },
    'vote-shop': function (el) {
      const t = trip(); const s = t.shopping.find((x) => x.id === el.getAttribute('data-id'));
      if (!s) return;
      const v = el.getAttribute('data-v');
      S.updateShopping(t, s.id, { vote: s.vote === v ? null : v });
    },
    'recommend-open': function () {
      const t = trip();
      if (!t) return;
      // v1.1.6 — 저장해 둔 추천 결과가 있으면 조건 화면을 건너뛰고 방금 보던 결과·체크 상태 그대로 바로 복원
      const saved = recLoad(t);
      if (saved) {
        openRecommendResults(t, { groups: saved.groups }, recRestoreCond(saved, t), Number(saved.excludedCount) || 0, { selectedIdxs: saved.checked });
        return;
      }
      openRecommendConditions(t, null, '');
    },
    'receipt-capture': function () { receiptCapture(); },
    'shopping-capture': function () { shoppingCapture(); }
  });

  /* ------------------------------------------------ 경비 추가/수정 */
  function rateMemoPlaceholder(cur) {
    const code = cur || 'JPY';
    const sample = code === 'KRW' ? '100엔 = 935원' : S.rateMemoText('935', code);
    return code === 'KRW' ? '예: ' + sample : '예: 935 → ' + sample;
  }
  function openExpenseForm(expId, prefill) {
    const t = trip();
    const abroad = t.kind !== 'domestic';
    const ex = expId ? t.expenses.find((x) => x.id === expId) : null;
    const editing = !!ex;
    const base = ex || { cat: activeExpCat(t), date: formDay(t), name: '', amount: '', cur: defaultCur(t), pay: 'cash', memo: '', rateMemo: '', emoji: '' };
    // v1.2.5 — 💱 환율 계산기 `＋ 이 금액으로 경비 추가` 에서 넘어온 미리 채움 (현지 금액 · 통화 · 환율 메모 · 날짜)
    if (!editing && prefill && typeof prefill === 'object') {
      if (prefill.cur) base.cur = String(prefill.cur).toUpperCase();
      if (prefill.amount != null && prefill.amount !== '') base.amount = prefill.amount;
      if (prefill.rateMemo != null) base.rateMemo = String(prefill.rateMemo);
      if (prefill.name != null) base.name = String(prefill.name);
      if (prefill.memo != null) base.memo = String(prefill.memo);
      if (prefill.emoji != null) base.emoji = String(prefill.emoji);
      if (prefill.cat && t.expenseCats.indexOf(prefill.cat) >= 0) base.cat = prefill.cat;
      if (prefill.date && (prefill.date === S.EXP_BEFORE || prefill.date === S.EXP_AFTER || (t.days || []).indexOf(prefill.date) >= 0)) base.date = prefill.date;
    }
    const catOpts = t.expenseCats.map((c) => '<option value="' + esc(c) + '"' + (c === base.cat ? ' selected' : '') + '>' + esc(c) + '</option>').join('');
    const sh = FT.UI.openSheet({
      kicker: editing ? '✎ 경비 고치기' : '💰 ' + esc(base.cat) + ' 경비 추가',
      title: editing ? '경비 고치기' : '경비 추가하기',
      body: '' +
        // v1.1.8 — '무엇에 썼나요?' 입력칸 바로 왼쪽에 일정과 똑같은 40×40 이모지 입력칸 (추가 줄 0줄)
        // v1.1.9 — 분류별 자동 이모지 미리 채움(placeholder) 삭제 · 직접 넣은 expense.emoji 만 표시 (비면 일정처럼 흐릿한 ≡)
        '<div class="field"><span>무엇에 썼나요?</span><div class="place-row">' +
          '<input class="input place-emoji exp-emoji" id="exEmoji" type="text" inputmode="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="≡" aria-label="경비 이모지 (선택 · 한 글자)" title="이모지 1개 (선택 · 비워 두면 분류에 맞는 이모지로 보여요)" value="' + esc(base.emoji || '') + '">' +
          '<input class="input place-name" id="exName" maxlength="40" placeholder="예: 도쿄역 라멘 저녁" aria-label="어디에 썼나요" value="' + esc(base.name) + '">' +
        '</div></div>' +
        '<div class="row2">' +
          '<label class="field"><span>금액</span><input class="input" id="exAmount" inputmode="decimal" placeholder="예: 3150" value="' + (base.amount === '' ? '' : esc(String(base.amount))) + '"></label>' +
          '<label class="field"><span>통화</span><select class="input" id="exCur">' + currencyOptions(base.cur) + '</select></label>' +
        '</div>' +
        '<div class="field"><span>현금 · 카드</span><div class="seg" id="exPay">' +
          '<button type="button" data-v="cash" class="' + (base.pay !== 'card' ? 'on' : '') + '">💵 현금</button>' +
          '<button type="button" data-v="card" class="' + (base.pay === 'card' ? 'on' : '') + '">💳 카드</button></div></div>' +
        '<div class="row2">' +
          '<label class="field"><span>분류</span><select class="input" id="exCat">' + catOpts + '</select></label>' +
          '<label class="field"><span>날짜</span><select class="input" id="exDate">' + expenseDateOptions(t, base.date) + '</select></label>' +
        '</div>' +
        '<label class="field"><span>짧은 메모 (선택)</span><input class="input" id="exMemo" maxlength="40" placeholder="예: 마이하마" value="' + esc(base.memo) + '"></label>' +
        (abroad ? '<label class="field"><span>환율 메모 (선택)</span><input class="input" id="exRate" maxlength="30" placeholder="' + esc(rateMemoPlaceholder(base.cur)) + '" value="' + esc(base.rateMemo || '') + '"><small class="hint">직접 적는 메모예요 · 수수료 때문에 자동으로 환산하지 않아요</small></label>' : '') +
        (editing
          // v1.1.8 — 수정 모달 버튼 통일: [삭제] │ [저장] 50:50 한 줄 · 취소 없음
          ? '<div class="sheet-foot split edit-foot">' +
              '<button class="btn danger" type="button" id="exDel">삭제</button>' +
              '<button class="btn primary" type="button" id="exSave">저장</button>' +
            '</div>'
          : '<div class="sheet-foot split" id="exFoot">' +
              '<button class="btn soft" type="button" id="exSaveMore">계속 추가</button>' +
              '<button class="btn primary" type="button" id="exSave">추가하고 닫기</button>' +
            '</div>')
    });
    const $ = (s) => sh.body.querySelector(s);
    // v1.1.8 — 경비 이모지: 일정 이모지 칸과 같은 규칙 (첫 grapheme cluster 1개만 · 비워 두면 자동 이모지)
    const exEmojiEl = $('#exEmoji');
    const tidyExEmoji = () => {
      const g = S.firstGrapheme(exEmojiEl.value);
      if (exEmojiEl.value !== g) exEmojiEl.value = g;
    };
    exEmojiEl.addEventListener('input', (e) => { if (e.isComposing) return; tidyExEmoji(); });
    exEmojiEl.addEventListener('compositionend', tidyExEmoji);
    exEmojiEl.addEventListener('blur', tidyExEmoji);
    // v1.1.9 — 분류를 바꿔도 이모지 칸 placeholder 는 건드리지 않는다 (빈 칸은 흐릿한 ≡ 그대로)
    let pay = base.pay === 'card' ? 'card' : 'cash';
    $('#exPay').addEventListener('click', (e) => {
      const b = e.target.closest('[data-v]'); if (!b) return;
      pay = b.getAttribute('data-v');
      sh.body.querySelectorAll('#exPay button').forEach((x) => x.classList.toggle('on', x === b));
    });
    function saveExpense(closeAfter) {
      const name = $('#exName').value.trim();
      const amtRaw = $('#exAmount').value.replace(/[,\s₩¥$€₫]/g, '');
      const amount = Number(amtRaw);
      if (!name) { FT.UI.toast('어디에 썼는지 이름을 넣어 주세요'); return; }
      if (amtRaw === '' || isNaN(amount) || amount < 0) { FT.UI.toast('금액을 숫자로 넣어 주세요'); return; }
      const data = { name: name, amount: amount, cur: $('#exCur').value, pay: pay, cat: $('#exCat').value, date: $('#exDate').value, memo: $('#exMemo').value.trim(), emoji: S.firstGrapheme(exEmojiEl.value) };
      if (abroad && $('#exRate')) data.rateMemo = $('#exRate').value.trim();
      if (ui().expCat !== ALL) ui().expCat = data.cat; ui().lastCur = data.cur; ui().lastCat = data.cat;
      if (editing) {
        S.updateExpense(t, ex.id, data);
        sh.close();
        FT.UI.toast('경비를 고쳤어요');
        return;
      }
      S.addExpense(t, data);
      if (closeAfter) {
        sh.close();
        FT.UI.toast('경비를 추가했어요');
      } else {
        // 계속 추가 — 분류·통화·날짜·현금/카드는 그대로 두고 이름·금액·메모·이모지만 비운다
        $('#exName').value = ''; $('#exAmount').value = ''; $('#exMemo').value = ''; exEmojiEl.value = '';
        if ($('#exRate')) $('#exRate').value = '';
        FT.UI.toast('추가했어요!');
        try { $('#exName').focus(); } catch (e) { /* ignore */ }
      }
    }
    $('#exSave').addEventListener('click', () => saveExpense(true));
    if (!editing) $('#exSaveMore').addEventListener('click', () => saveExpense(false));
    if (editing) {
      $('#exDel').addEventListener('click', async () => {
        const ok = await FT.UI.confirm({ title: '경비를 지울까요?', message: '「' + ex.name + '」 ' + S.money(ex.cur, ex.amount), okLabel: '지우기', danger: true });
        if (!ok) return;
        S.deleteExpense(t, ex.id); sh.close(); FT.UI.toast('경비를 지웠어요');
      });
    }
  }

  /* ------------------------------------------------ 분류/구매처 편집 */
  let catCtx = null;
  function openCatManager(kind) {
    const t = trip();
    const key = kind === 'expense' ? 'expenseCats' : kind === 'packing' ? 'packingCats' : 'stores';
    const title = kind === 'expense' ? '경비 분류 편집' : kind === 'packing' ? '짐 분류 편집' : '구매처 편집';
    const kicker = kind === 'expense' ? '💰 경비 분류' : kind === 'packing' ? '🎒 짐 분류' : '🛍️ 구매처';
    const ctx = { t: t, kind: kind, key: key, editingName: null, draw: null, sheet: null };
    catCtx = ctx;
    const sh = FT.UI.openSheet({ kicker: kicker, title: title, body: '<div id="catMgr"></div>', onClose: () => { if (catCtx === ctx) catCtx = null; } });
    ctx.sheet = sh;
    const editingName = () => ctx.editingName;
    const setEditing = (v) => { ctx.editingName = v; };

    function draw() {
      const list = t[key];
      const rows = list.map((name, i) =>
        '<div class="cat-row' + (editingName() === name ? ' editing' : '') + '" data-i="' + i + '" data-name="' + esc(name) + '">' +
          '<span class="drag-handle" data-drag="cats" data-name="' + esc(name) + '" role="button" aria-label="드래그해서 순서 바꾸기" title="드래그해서 순서 바꾸기">≡</span>' +
          (editingName() === name
            ? '<input type="text" maxlength="16" value="' + esc(name) + '" aria-label="이름 고치기">' +
              '<button type="button" data-c="ok">확인</button><button type="button" data-c="cancel">취소</button>'
            : '<span class="cat-name">' + esc(name) + '</span><button type="button" data-c="ren">✎ 이름 고치기</button><button type="button" data-c="del" aria-label="지우기">🗑</button>') +
        '</div>').join('');
      sh.body.querySelector('#catMgr').innerHTML =
        '<p class="cat-hint">≡ 를 꾹 누르고 위아래로 끌면 순서를 바꿔요</p>' +
        '<div class="cat-list">' + rows + '</div>' +
        '<div class="field" style="margin-top:10px"><span>새 ' + (kind === 'store' ? '구매처' : '분류') + ' 추가</span>' +
          '<div class="cat-add-row"><input class="input" id="catNew" maxlength="16" placeholder="예: ' + (kind === 'expense' ? '간식 · 기념품' : kind === 'packing' ? '전자기기 · 상비약' : '스타벅스 · 편의점') + '"><button class="btn soft sm" type="button" id="catAdd">추가</button></div></div>' +
        '<div class="note-box">' + (kind === 'store' ? '구매처' : '분류') + '를 지우면 그 안의 항목은 맨 첫 번째 ' + (kind === 'store' ? '구매처' : '분류') + '로 옮겨져요.</div>' +
        '<div class="sheet-foot"><button class="btn primary" type="button" id="catDone">완료</button></div>';
    }
    ctx.draw = draw;
    sh.body.addEventListener('click', async (e) => {
      const b = e.target.closest('button');
      if (!b || !sh.body.contains(b)) return;
      if (b.id === 'catDone') { sh.close(); return; }
      if (b.id === 'catAdd') {
        const inp = sh.body.querySelector('#catNew');
        const v = inp.value.trim();
        if (!v) { FT.UI.toast('이름을 넣어 주세요'); return; }
        if (!S.addCategory(t, kind, v)) { FT.UI.toast('이미 있는 이름이에요'); return; }
        draw();
        return;
      }
      const row = b.closest('.cat-row');
      if (!row) return;
      const i = Number(row.getAttribute('data-i'));
      const name = t[key][i];
      const c = b.getAttribute('data-c');
      if (c === 'ren') { setEditing(name); draw(); const inp = sh.body.querySelector('.cat-row input'); if (inp) { inp.focus(); inp.select(); } return; }
      if (c === 'cancel') { setEditing(null); draw(); return; }
      if (c === 'ok') {
        const inp = row.querySelector('input');
        const v = inp.value.trim();
        if (!v || v === name) { setEditing(null); draw(); return; }
        if (!S.renameCategory(t, kind, name, v)) { FT.UI.toast('이미 있는 이름이에요'); return; }
        setEditing(null); draw();
        return;
      }
      if (c === 'del') {
        if (t[key].length <= 1) { FT.UI.toast('하나 이상은 남아 있어야 해요'); return; }
        const ok = await FT.UI.confirm({ title: '「' + name + '」을(를) 지울까요?', message: '이 안의 항목은 「' + t[key].filter((x) => x !== name)[0] + '」로 옮겨져요.', okLabel: '지우기', danger: true });
        if (!ok) return;
        S.deleteCategory(t, kind, name);
        draw();
        return;
      }
    });
    draw();
  }

  /* ------------------------------------------------ 짐 항목 추가/수정 */
  function openPackingForm(itemId) {
    const t = trip();
    const p = itemId ? t.packing.find((x) => x.id === itemId) : null;
    const editing = !!p;
    const base = p || { cat: activePackCat(t), text: '', note: '', done: false };
    const catOpts = t.packingCats.map((c) => '<option value="' + esc(c) + '"' + (c === base.cat ? ' selected' : '') + '>' + esc(c) + '</option>').join('');
    const sh = FT.UI.openSheet({
      kicker: editing ? '✎ 짐 항목 고치기' : '🎒 짐 항목 추가',
      title: editing ? '짐 항목 고치기' : '무엇을 챙길까요?',
      body: '' +
        '<label class="field"><span>항목 이름</span><input class="input" id="pkText" maxlength="40" placeholder="예: 아이 속옷 8장" value="' + esc(base.text) + '"></label>' +
        '<div class="row2">' +
          '<label class="field"><span>분류</span><select class="input" id="pkCat">' + catOpts + '</select></label>' +
          '<label class="field"><span>짧은 메모 (선택)</span><input class="input" id="pkNote" maxlength="16" placeholder="예: 필수 · 입고 가요" value="' + esc(base.note) + '"></label>' +
        '</div>' +
        (editing
          // v1.1.8 — 수정 모달 버튼 통일: [삭제] │ [저장] 50:50 한 줄 · 취소 없음
          ? '<div class="sheet-foot split edit-foot">' +
              '<button class="btn danger" type="button" id="pkDel">삭제</button>' +
              '<button class="btn primary" type="button" id="pkSave">저장</button>' +
            '</div>'
          : '<div class="sheet-foot split" id="pkFoot">' +
              '<button class="btn soft" type="button" id="pkSaveMore">계속 추가</button>' +
              '<button class="btn primary" type="button" id="pkSave">추가하고 닫기</button>' +
            '</div>')
    });
    const $ = (s) => sh.body.querySelector(s);
    function savePacking(closeAfter) {
      const text = $('#pkText').value.trim();
      const cat = $('#pkCat').value;
      const note = $('#pkNote').value.trim();
      if (!text) { FT.UI.toast('항목 이름을 넣어 주세요'); return; }
      if (ui().packCat !== ALL) ui().packCat = cat;
      if (editing) {
        S.updatePacking(t, p.id, { text: text, cat: cat, note: note });
        sh.close();
        FT.UI.toast('짐 항목을 고쳤어요');
        return;
      }
      S.addPacking(t, { text: text, cat: cat, note: note, done: false });
      if (closeAfter) {
        sh.close();
        FT.UI.toast('짐 항목을 추가했어요');
      } else {
        // 계속 추가 — 분류는 그대로 두고 항목 이름·메모만 비운다
        $('#pkText').value = ''; $('#pkNote').value = '';
        FT.UI.toast('추가했어요!');
        try { $('#pkText').focus(); } catch (e) { /* ignore */ }
      }
    }
    $('#pkSave').addEventListener('click', () => savePacking(true));
    if (!editing) $('#pkSaveMore').addEventListener('click', () => savePacking(false));
    if (editing) {
      $('#pkDel').addEventListener('click', async () => {
        const ok = await FT.UI.confirm({ title: '짐 항목을 지울까요?', message: '「' + p.text + '」', okLabel: '지우기', danger: true });
        if (!ok) return;
        S.deletePacking(t, p.id); sh.close(); FT.UI.toast('짐 항목을 지웠어요');
      });
    }
  }

  /* ------------------------------------------------ 이전 여행 짐 목록 불러오기 */
  function openLoadPrevPacking() {
    const t = trip();
    const others = S.state().trips.filter((x) => x.id !== t.id && x.packing.length);
    const rows = others.map((x) =>
      '<div class="trip-item">' +
        '<span class="ti-ico">' + (x.kind === 'domestic' ? '🚗' : '✈️') + '</span>' +
        '<span class="ti-txt"><b>' + esc(x.title) + '</b><small>짐 ' + x.packing.length + '개 · ' + esc(S.rangeLabel(x)) + '</small></span>' +
        '<button class="btn soft sm" style="width:auto;padding:0 12px;flex:none" type="button" data-load="' + x.id + '">불러오기</button>' +
      '</div>').join('');
    const sh = FT.UI.openSheet({
      kicker: '🧳 이전 여행에서 가져오기',
      title: '어느 여행의 짐 목록을 불러올까요?',
      body: (others.length ? '<div class="trip-list">' + rows + '</div>' : '<div class="empty-line">불러올 다른 여행이 없어요.<br>새 여행을 만들면 그 여행의 짐 목록을 여기서 불러올 수 있어요.</div>') +
        '<div class="note-box">지금 여행에 없는 항목만 새로 추가해요 (이미 있는 항목은 그대로). 불러온 뒤에도 자유롭게 고치고 더하고 지울 수 있어요.</div>' +
        '<div class="sheet-foot"><button class="btn ghost" type="button" id="lpClose">닫기</button></div>'
    });
    sh.body.querySelector('#lpClose').addEventListener('click', () => sh.close());
    sh.body.addEventListener('click', (e) => {
      const b = e.target.closest('[data-load]');
      if (!b) return;
      const n = S.copyPackingFrom(t, b.getAttribute('data-load'));
      sh.close();
      FT.UI.toast(n > 0 ? n + '개 항목을 불러왔어요 · 자유롭게 고치고 더할 수 있어요' : '이미 있는 항목이라 새로 추가된 게 없어요', { ms: 3600 });
    });
  }

  /* ------------------------------------------------ 쇼핑 상품 추가/수정 (v1.1 — 캡처 프리필·캡처 보관·계속 추가) */
  function openShopForm(itemId, opts) {
    const t = trip();
    const o = opts || {};
    const s0 = itemId ? t.shopping.find((x) => x.id === itemId) : null;
    const editing = !!s0;
    const domestic = t.kind === 'domestic';
    const pf = o.prefill || {};
    // 캡처에서 넘어온 값 + 직접 추가 기본값
    let pendingCapture = (!editing && o.capture && o.capture.dataUrl) ? { dataUrl: o.capture.dataUrl, kb: o.capture.kb || 0 } : null;
    let pendingNewStore = (!editing && pf.store && t.stores.indexOf(pf.store) < 0) ? String(pf.store).trim() : '';
    const base = s0 || {
      store: pf.store || activeStore(t),
      nameOrig: pf.nameLocal || '',
      nameKo: pf.nameKo || '',
      price: (pf.price === '' || pf.price == null) ? '' : String(pf.price),
      cur: pf.cur || defaultCur(t),
      memo: pf.memo || ''
    };
    const selStore = (!editing && pendingNewStore) ? '__new' : base.store;
    const storeOpts = t.stores.map((s) => '<option value="' + esc(s) + '"' + (s === selStore ? ' selected' : '') + '>' + esc(s) + '</option>').join('') +
      (pendingNewStore ? '<option value="__new"' + (selStore === '__new' ? ' selected' : '') + '>' + esc(pendingNewStore) + ' (새 구매처로 추가)</option>' : '');
    const fromAi = !editing && !!o.fromAi;
    const banner = (!editing && o.banner)
      ? '<div class="note-box ' + (o.banner.type === 'err' ? 'err' : 'warn') + ' cap-banner" id="shBanner" role="alert">' + (o.banner.type === 'err' ? '⚠️ ' : '💡 ') + esc(o.banner.text) + '</div>'
      : '';
    const capBlock = (function () {
      return function () {
        const src = (pendingCapture && pendingCapture.dataUrl) ? pendingCapture.dataUrl : (editing ? capSrc(s0) : '');
        const hasPending = !!(pendingCapture && pendingCapture.dataUrl);
        const pickLabel = editing ? '📷 캡처 다시 붙이기' : (hasPending ? '📷 다른 캡처로 바꾸기' : '📷 캡처 붙이기 (선택)');
        let inner = '';
        if (hasPending) {
          const title = editing ? '📷 새 캡처를 붙여 두었어요' : (fromAi ? '✨ Gemini가 읽은 캡처' : '📷 캡처를 그대로 붙여 두었어요');
          const sub = editing
            ? '저장하면 이 캡처로 바꾸고 드라이브에도 백업해요'
            : (pendingCapture.kb ? '앱에 가볍게 보관하고 드라이브에도 백업해요 (' + pendingCapture.kb + 'KB) · 저장하면 사진첩에서 지워도 남아요' : '저장하면 앱과 드라이브에 보관해요 · 사진첩에서 지워도 남아요');
          inner = '<div class="cap-preview" id="shCapPreview"><div class="cap-preview-img"><img id="shCapImg" src="' + esc(src) + '" alt="올린 캡처"></div>' +
            '<div class="cap-preview-txt"><b>' + title + '</b><span>' + esc(sub) + '</span></div></div>';
        } else if (src) {
          inner = '<div class="cap-preview" id="shCapPreview"><div class="cap-preview-img"><img id="shCapImg" src="' + esc(src) + '" alt="보관한 캡처"></div>' +
            '<div class="cap-preview-txt"><b>📷 보관한 캡처</b><span>저장하면 그대로 두고, 다시 붙이면 새 캡처로 바뀌어요</span></div></div>';
        } else if (editing) {
          inner = '<div class="cap-empty" id="shCapPreview"><span class="cap-empty-ico">📷</span>' +
            '<div class="cap-empty-txt"><b>보관한 캡처가 없어요</b><span>사진첩에서 같은 캡처를 다시 붙이면 앱과 드라이브에 다시 보관해요</span></div></div>';
        }
        return inner +
          '<button class="btn dash sm cap-pick" type="button" id="shCapPick">' + pickLabel + '</button>' +
          '<input type="file" accept="image/*" id="shCapFile" class="cap-file" aria-hidden="true" tabindex="-1">';
      };
    })();
    const sh = FT.UI.openSheet({
      kicker: editing ? '✎ 상품 고치기' : (fromAi ? '🛍️ 캡처에서 읽은 상품 추가' : '🛍️ 상품 추가'),
      title: editing ? '상품 고치기' : (fromAi ? '이 상품이 맞나요? 확인하고 추가하세요' : '살 것을 직접 넣어요'),
      body: '' +
        banner + '<div class="cap-slot" id="shCapSlot">' + capBlock() + '</div>' +
        (!domestic ? '<label class="field"><span>원문 상품명 (해외 상품 그대로 · 선택)</span><input class="input" id="shOrig" maxlength="60" placeholder="예: ピカチュウ キーホルダー" value="' + esc(base.nameOrig) + '"></label>' : '') +
        '<label class="field"><span>' + (domestic ? '상품명' : '우리말 상품명') + ' (필수)</span><input class="input" id="shKo" maxlength="40" placeholder="예: 피카츄 키링" value="' + esc(base.nameKo) + '"></label>' +
        '<div class="row2">' +
          '<label class="field"><span>가격 (선택)</span><input class="input" id="shPrice" inputmode="decimal" placeholder="예: 1320" value="' + esc(base.price) + '"></label>' +
          '<label class="field"><span>통화</span><select class="input" id="shCur">' + currencyOptions(base.cur) + '</select></label>' +
        '</div>' +
        '<label class="field"><span>구매처</span><select class="input" id="shStore">' + storeOpts + '</select></label>' +
        '<label class="field"><span>짧은 메모 (선택)</span><input class="input" id="shMemo" maxlength="60" placeholder="예: 3층 캐릭터 코너" value="' + esc(base.memo) + '"></label>' +
        (editing
          // v1.1.8 — 수정 모달 버튼 통일: [삭제] │ [저장] 50:50 한 줄 · 취소 없음
          ? '<div class="sheet-foot split edit-foot">' +
              '<button class="btn danger" type="button" id="shDel">삭제</button>' +
              '<button class="btn primary" type="button" id="shSave">저장</button>' +
            '</div>'
          : '<div class="sheet-foot split" id="shFoot">' +
              '<button class="btn soft" type="button" id="shSaveMore">계속 추가</button>' +
              '<button class="btn primary" type="button" id="shSave">추가하고 닫기</button>' +
            '</div>'),
      onClose: o.onClose || null
    });
    const $ = (q) => sh.body.querySelector(q);
    // v1.1.1 — 진단·경고 배너는 모달 맨 위에서 절대 안 묻히게: 보이는 자리로 스크롤 + 빨간 강조
    if (!editing && o.banner) {
      const bn = sh.body.querySelector('#shBanner');
      if (bn && typeof bn.scrollIntoView === 'function') {
        try { bn.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
        catch (e) { try { bn.scrollIntoView(); } catch (e2) { /* ignore */ } }
      }
    }
    function bindCap() {
      const pick = sh.body.querySelector('#shCapPick');
      const file = sh.body.querySelector('#shCapFile');
      if (pick && file) pick.addEventListener('click', () => { try { file.click(); } catch (e) { /* ignore */ } });
      if (file) file.addEventListener('change', async () => {
        const f = (file.files || [])[0];
        if (!f) return;
        try {
          const th = await FT.Photos.makeThumb(f, 800, 0.72);
          pendingCapture = { dataUrl: th.dataUrl, kb: th.kb };
          const slot = sh.body.querySelector('#shCapSlot');
          if (slot) slot.innerHTML = capBlock();
          bindCap();
        } catch (e) { FT.UI.toast('이미지를 열지 못했어요. 다른 캡처로 해 보세요.'); }
      });
    }
    bindCap();
    async function saveShop(closeAfter) {
      const btnMain = $('#shSave');
      if (btnMain && btnMain.disabled) return;
      if (btnMain) btnMain.disabled = true;
      try {
        const nameKo = $('#shKo').value.trim();
        if (!nameKo) { FT.UI.toast(domestic ? '상품명을 넣어 주세요' : '우리말 상품명을 넣어 주세요'); return; }
        const priceRaw = $('#shPrice').value.replace(/[,\s₩¥$€₫]/g, '');
        const price = priceRaw === '' ? null : Number(priceRaw);
        if (price !== null && (isNaN(price) || price < 0)) { FT.UI.toast('가격은 숫자로 넣어 주세요'); return; }
        let storeVal = $('#shStore').value;
        if (storeVal === '__new') {
          const newName = (pendingNewStore || '').trim() || '새 구매처';
          if (t.stores.indexOf(newName) < 0) S.addCategory(t, 'store', newName);
          storeVal = newName;
        }
        const localName = domestic ? '' : ($('#shOrig') ? $('#shOrig').value.trim() : '');
        const data = { store: storeVal, nameOrig: localName, nameLocal: localName, nameKo: nameKo, price: price, cur: $('#shCur').value, memo: $('#shMemo').value.trim() };
        if (ui().store !== ALL) ui().store = storeVal;
        ui().lastCur = data.cur;
        const newCap = (pendingCapture && pendingCapture.dataUrl) ? pendingCapture : null;
        if (editing) {
          let capSaved = false;
          if (newCap) {
            // v1.1.5 — 수정 창에서 캡처를 다시 붙이면 같은 captureId 로 교체 + 드라이브에도 자동 백업
            const capId = s0.captureId || S.uid('cap');
            let up = null;
            try { up = await FT.Photos.putCapture(capId, newCap.dataUrl, t.id, { trip: t }); } catch (e) { up = null; }
            data.captureId = capId;
            data.captureSrc = null;
            data.captureDriveId = up && up.driveFileId ? up.driveFileId : null;
            capSaved = true;
          }
          S.updateShopping(t, s0.id, data);
          if (o.onClose) o.onClose(true);
          sh.close();
          FT.UI.toast(capSaved ? '상품 정보와 캡처를 저장했어요' : '상품 정보를 고쳤어요');
          return;
        }
        let capId = null, capDriveId = null;
        if (newCap) {
          // v1.1.5 — putCapture 가 로컬(IndexedDB) 저장 후 드라이브에도 자동 업로드 → captureDriveId 기록
          capId = S.uid('cap');
          let up = null;
          try { up = await FT.Photos.putCapture(capId, newCap.dataUrl, t.id, { trip: t }); } catch (e) { up = null; }
          capDriveId = up && up.driveFileId ? up.driveFileId : null;
        }
        const saved = S.addShopping(t, Object.assign({ captureId: capId, captureSrc: null, captureDriveId: capDriveId }, data));
        if (closeAfter) {
          if (o.onClose) o.onClose(true);
          sh.close();
          let msg = '상품을 추가했어요';
          if (capId) msg = capDriveId ? '상품을 저장했어요 · 캡처를 앱과 드라이브에 보관했어요' : '상품을 저장했어요 · 캡처도 앱에 보관했어요';
          FT.UI.toast(msg, { ms: capId ? 3000 : 2600 });
        } else {
          // 계속 추가 — 구매처·통화는 유지하고 이름·가격·메모·캡처만 비운다
          $('#shKo').value = ''; if ($('#shOrig')) $('#shOrig').value = ''; $('#shPrice').value = ''; $('#shMemo').value = '';
          pendingCapture = null;
          const slot = $('#shCapSlot'); if (slot) slot.innerHTML = capBlock();
          bindCap();
          const bn = $('#shBanner'); if (bn && bn.parentNode) bn.parentNode.removeChild(bn);
          const sel = $('#shStore');
          if (sel && sel.value === '__new') {
            const nw = sel.querySelector('option[value="__new"]');
            if (nw) { nw.value = storeVal; nw.textContent = storeVal; }
            if (!Array.from(sel.options).some((op) => op.value === storeVal)) {
              const op = document.createElement('option'); op.value = storeVal; op.textContent = storeVal; sel.appendChild(op);
            }
            sel.value = storeVal;
          }
          pendingNewStore = '';
          FT.UI.toast(saved ? '추가했어요!' : '추가하지 못했어요');
          try { $('#shKo').focus(); } catch (e) { /* ignore */ }
        }
      } finally {
        if (btnMain && document.body.contains(btnMain)) btnMain.disabled = false;
      }
    }
    $('#shSave').addEventListener('click', () => saveShop(true));
    if (!editing) $('#shSaveMore').addEventListener('click', () => saveShop(false));
    if (editing) {
      $('#shDel').addEventListener('click', async () => {
        const ok = await FT.UI.confirm({ title: '상품을 지울까요?', message: '「' + s0.nameKo + '」' + (s0.captureId ? ' · 보관한 캡처도 함께 지워져요' : ''), okLabel: '지우기', danger: true });
        if (!ok) return;
        if (s0.captureId) { try { await FT.Photos.deleteCapture(s0.captureId, s0.captureDriveId); } catch (e) { /* ignore */ } }
        S.deleteShopping(t, s0.id); sh.close(); FT.UI.toast('상품을 지웠어요');
      });
    }
  }

  /* ------------------------------------------------ 쇼핑 캡처 (Gemini, v1.1)
     캡처 올리기 → 분석 중 시트(경과 초 + 취소) → 끝나면(성공·실패 모두!) 바로 '상품 추가' 모달로 자동 이동
     · 성공: 원어·우리말·가격·구매처·메모·캡처 썸네일을 미리 채워 확인·수정 후 저장
     · 실패/타임아웃/키 없음: 이유를 배너로 띄우고 캡처는 붙인 채 수동 입력해 저장
     사용자가 고른 이미지 1장만 그 순간에 보낸다 (가족 사진은 절대 거치지 않음) */
  /* v1.1.3 — 모델당 18초·총 36초 상한(FT.AI.TOTAL_TIMEOUT_MS) */
  function totalTimeoutSec() { return Math.round((Number((FT.AI.TOTAL_TIMEOUT_MS)) || 36000) / 1000); }
  function perModelTimeoutSec() { return Math.round((Number((FT.AI.PER_MODEL_TIMEOUT_MS)) || 18000) / 1000); }
  function captureErrText(e) {
    const code = e && e.code;
    const status = e && e.status;
    if (code === 'TIMEOUT') return '빠른 모델로 자동 전환했지만 ' + totalTimeoutSec() + '초 안에 응답이 없어 자동 분석을 멈췄어요. 캡처는 그대로 붙여 두었으니 아래에 직접 적어 저장해 주세요.';
    if (code === 'EMPTY') return '읽은 내용이 비어 있어요. 캡처는 그대로 붙여 두었으니 아래에 직접 적어 저장해 주세요.';
    if (code === 'NO_KEY') return 'Gemini API 키가 없어요. 설정(⚙️)에서 키를 넣으면 캡처를 자동으로 읽어 줘요.';
    if (status === 404) return '지금 쓸 수 있는 Gemini 모델을 찾지 못했어요. 직접 적어 저장하거나 잠시 뒤 다시 해 보세요.';
    if (status === 429) return 'Gemini 무료 한도를 잠시 넘었어요. 직접 적어 저장하거나 조금 뒤 다시 해 보세요.';
    if (status === 400 || status === 403) return (e && e.message) || 'Gemini API 키를 확인해 주세요.';
    if (code === 'NETWORK') return '인터넷에 연결하지 못했어요. 연결을 확인하거나 아래에 직접 적어 저장해 주세요.';
    if (code === 'IMAGE') return (e && e.message) || '이미지를 열지 못했어요. 다른 캡처로 해 보세요.';
    return (e && e.message) ? e.message : '캡처를 분석하지 못했어요. 아래에 직접 적어 저장해 주세요.';
  }

  /* v1.1.1 — 실패 진단(모델명 · 경과 초 · 원인)을 한 줄로 */
  function elapsedText(ms) {
    const s = Math.max(0, ms) / 1000;
    return (s < 10 ? s.toFixed(1) : String(Math.round(s))) + '초';
  }
  function captureDiag(error, started, causeOverride) {
    const info = (FT.AI.lastAttempt && FT.AI.lastAttempt()) || {};
    const model = (error && error.model) || info.model || (FT.AI.currentModel ? FT.AI.currentModel() : '');
    let cause = causeOverride || '';
    if (!cause) {
      const code = error && error.code;
      const status = error && error.status;
      if (code === 'TIMEOUT') cause = perModelTimeoutSec() + '초 타임아웃';
      else if (code === 'NO_KEY') cause = 'API 키 없음';
      else if (code === 'CANCELLED') cause = '취소';
      else if (code === 'NETWORK') cause = '네트워크 오류';
      else if (code === 'IMAGE') cause = '이미지 열기 실패';
      else if (code === 'PARSE') cause = '응답 해석 실패';
      else if (code === 'BLOCKED') cause = '이미지 차단됨';
      else if (code === 'EMPTY') cause = '빈 결과';
      else if (status) cause = 'HTTP ' + status;
      else cause = '오류';
    }
    const sec = elapsedText(Date.now() - started);
    // v1.1.2 — 성공 전 실패한 모델 이력 (예: flash-lite-latest 503 → flash-latest 성공 같은 식의 진단)
    const fails = (FT.AI.lastFailures && FT.AI.lastFailures()) || [];
    const before = fails.length > 1 ? fails.slice(0, -1) : [];
    const hist = before.length ? ' · 이전 시도: ' + before.map((f) => String(f.model || '').replace(/^gemini-/, '') + ' ' + (f.cause || '')).join(' → ') : '';
    return { model: model, sec: sec, cause: cause, prefix: (model ? model + ' · ' : '') + sec + ' · ' + cause + hist };
  }

  async function shoppingCapture() {
    const t = trip();
    const files = await FT.UI.pickFiles({ accept: 'image/*', multiple: false });
    if (!files.length) return;
    const file = files[0];
    const storeNow = activeStore(t);
    const focusStore = ui().store !== ALL ? storeNow : '';

    // 1) 앱에 보관할 가벼운 캡처 썸네일 (기기에만 보관)
    let stored = null;
    try { stored = await FT.Photos.makeThumb(file, 800, 0.72); } catch (e) { stored = null; }

    // 2) 키가 없으면 분석 없이 바로 상품 추가 모달로 (캡처 썸네일은 그대로 붙임)
    if (!FT.AI.hasKey()) {
      openShopForm(null, {
        prefill: { store: storeNow }, capture: stored,
        banner: { type: 'warn', text: 'Gemini API 키가 없어 자동 분석은 건너뛰었어요. 설정(⚙️)에서 키를 넣으면 캡처를 자동으로 읽어 줘요. 캡처를 그대로 붙여 두었으니 아래에 직접 적어 저장해 주세요.' }
      });
      return;
    }

    // 3) 분석 중 시트 — 경과 초 + 취소 버튼
    const started = Date.now();
    const ctrl = new AbortController();
    let done = false, cancelled = false, userClosed = false;
    const sheet = FT.UI.openSheet({
      kicker: '📷 쇼핑 캡처 분석',
      title: '캡처에서 상품 정보를 읽고 있어요',
      body: '' +
        (stored ? '<div class="ai-wait-thumb"><img src="' + esc(stored.dataUrl) + '" alt="올린 캡처"></div>' : '') +
        '<div class="ai-wait">' +
          '<div class="ai-spin" aria-hidden="true"></div>' +
          '<div class="ai-wait-main"><b>분석 중… <span id="capSec">0</span>초</b><span id="capPhase">이미지를 가볍게 줄이는 중…</span></div>' +
        '</div>' +
        '<div class="ai-model" id="capModel">모델: ' + esc(FT.AI.currentModel ? FT.AI.currentModel() : '') + '</div>' +
        '<div class="note-box">보통 2~5초면 끝나요. 느리면 다른 빠른 모델로 자동 전환해요…</div>' +
        '<div class="sheet-foot"><button class="btn ghost" type="button" id="capCancel">취소하고 직접 입력</button></div>',
      onClose: () => { if (!done) { userClosed = true; try { ctrl.abort(); } catch (e) { /* ignore */ } } }
    });
    const tick = setInterval(() => {
      const el = sheet.body.querySelector('#capSec');
      if (el) el.textContent = String(Math.floor((Date.now() - started) / 1000));
    }, 250);
    sheet.body.querySelector('#capCancel').addEventListener('click', () => {
      if (done) return;
      cancelled = true; done = true;
      try { ctrl.abort(); } catch (e) { /* ignore */ }
      clearInterval(tick);
      sheet.close();
      FT.UI.toast('분석을 취소했어요 — 직접 적어 저장해 주세요');
      openShopForm(null, {
        prefill: { store: storeNow }, capture: stored,
        banner: { type: 'warn', text: '분석을 취소했어요. 캡처는 그대로 붙여 두었으니 아래에 직접 적어 저장해 주세요.' }
      });
    });

    let result = null, error = null;
    try {
      const apiImg = await FT.AI.shrinkImage(file);   // 긴 변 1024px · JPEG 0.72 이하
      if (cancelled || userClosed) throw Object.assign(new Error('cancelled'), { code: 'CANCELLED' });
      result = await FT.AI.extractShopping({
        dataUrl: apiImg.dataUrl, tripKind: t.kind, store: focusStore, stores: t.stores.slice(),
        signal: ctrl.signal,
        onProgress: (p) => {
          const ph = sheet.body.querySelector('#capPhase'); if (ph && p && p.message) ph.textContent = p.message;
          const md = sheet.body.querySelector('#capModel'); if (md && p && p.model) md.textContent = '모델: ' + p.model;
        }
      });
    } catch (e) { error = e; }
    clearInterval(tick);
    if (cancelled || userClosed || done) return;
    done = true;
    sheet.close();

    if (result) {
      // v1.1.1 — 빈 결과 방어: nameKo·nameLocal 이 둘 다 비면 '캡처를 읽었어요' 토스트 금지 → 경고 배너로 수동 입력 유도
      const named = String(result.nameKo || '').trim() || String(result.nameLocal || '').trim();
      if (named) {
        FT.UI.toast('캡처를 읽었어요 · 맞는지 확인하고 저장해 주세요', { ms: 2600 });
        openShopForm(null, {
          fromAi: true, capture: stored,
          prefill: {
            nameLocal: result.nameLocal || '', nameKo: result.nameKo || '',
            price: result.price == null ? '' : String(result.price),
            cur: result.currency || defaultCur(t), store: result.store || storeNow, memo: result.note || ''
          }
        });
      } else {
        const d0 = captureDiag(null, started, '빈 결과');
        openShopForm(null, {
          prefill: { store: storeNow }, capture: stored,
          banner: { type: 'err', text: '[' + d0.prefix + '] Gemini가 상품 이름을 찾지 못했어요(빈 결과). 캡처는 그대로 붙여 두었으니 아래에 직접 적어 저장해 주세요.' }
        });
      }
    } else {
      const d = captureDiag(error, started);
      openShopForm(null, {
        prefill: { store: storeNow }, capture: stored,
        banner: { type: 'err', text: '[' + d.prefix + '] ' + captureErrText(error) }
      });
    }
  }

  /* ------------------------------------------------ 영수증 인식 (Gemini) */
  async function receiptCapture() {
    const t = trip();
    if (!FT.AI.hasKey()) {
      FT.UI.toast('먼저 설정(⚙️)에서 Gemini API 키를 넣어 주세요');
      openSettingsHint();
      return;
    }
    const files = await FT.UI.pickFiles({ accept: 'image/*', multiple: false, capture: 'environment' });
    if (!files.length) return;
    FT.UI.toast('영수증을 읽는 중… (잠시만요)');
    try {
      const img = await FT.AI.shrinkImage(files[0]);   // 긴 변 1024px · JPEG 0.72 이하
      const r = await FT.AI.parseReceipt({
        dataUrl: img.dataUrl,
        tripYear: String(t.start || '').slice(0, 4) || String(new Date().getFullYear()),
        categories: t.expenseCats.concat(['쇼핑', '기타'])
      });
      openReceiptPreview(t, r);
    } catch (e) {
      FT.UI.toast(e.message || '영수증을 읽지 못했어요', { ms: 4400 });
    }
  }

  function openReceiptPreview(t, r) {
    const abroad = t.kind !== 'domestic';
    const cats = t.expenseCats.concat(['쇼핑', '기타'].filter((c) => !t.expenseCats.includes(c)));
    const cat = cats.includes(r.category) ? r.category : (cats.includes(ui().expCat) ? ui().expCat : cats[0]);
    const dateVal = /^\d{4}-\d{2}-\d{2}$/.test(r.date || '') ? r.date : formDay(t);
    const cur = r.currency || defaultCur(t);
    const catOpts = cats.map((c) => '<option value="' + esc(c) + '"' + (c === cat ? ' selected' : '') + '>' + esc(c) + '</option>').join('');
    const sh = FT.UI.openSheet({
      kicker: '📷 영수증 인식 결과 (Gemini)',
      title: '이 영수증이 맞나요?',
      body: '' +
        '<label class="field"><span>가게 · 어디에 썼나요?</span><input class="input" id="rcName" maxlength="40" value="' + esc(r.store || '') + '" placeholder="예: 돈카츠 마이하마점"></label>' +
        '<div class="row2">' +
          '<label class="field"><span>합계 금액</span><input class="input" id="rcAmount" inputmode="decimal" placeholder="예: 3150" value="' + (r.total == null ? '' : esc(String(r.total))) + '"></label>' +
          '<label class="field"><span>통화</span><select class="input" id="rcCur">' + currencyOptions(cur) + '</select></label>' +
        '</div>' +
        '<div class="field"><span>현금 · 카드</span><div class="seg" id="rcPay">' +
          '<button type="button" data-v="cash" class="on">💵 현금</button>' +
          '<button type="button" data-v="card">💳 카드</button></div></div>' +
        '<div class="row2">' +
          '<label class="field"><span>분류</span><select class="input" id="rcCat">' + catOpts + '</select></label>' +
          '<label class="field"><span>날짜</span><input class="input" type="date" id="rcDate" value="' + esc(dateVal) + '"></label>' +
        '</div>' +
        '<label class="field"><span>짧은 메모</span><input class="input" id="rcMemo" maxlength="40" value="' + esc(r.memo || '') + '"></label>' +
        (abroad ? '<label class="field"><span>환율 메모 (선택)</span><input class="input" id="rcRate" maxlength="30" placeholder="' + esc(rateMemoPlaceholder(cur)) + '"><small class="hint">직접 적는 메모예요 · 자동으로 환산하지 않아요</small></label>' : '') +
        '<div class="note-box">영수증 사진은 Gemini로 읽기만 하고 <b>어디에도 저장하지 않아요</b>. 가족 여행 사진과는 상관없어요.</div>' +
        '<div class="sheet-foot">' +
          '<button class="btn primary" type="button" id="rcSave">이 경비 저장하기</button>' +
          '<button class="btn ghost" type="button" id="rcCancel">취소</button>' +
        '</div>'
    });
    const $ = (q) => sh.body.querySelector(q);
    let pay = 'cash';
    $('#rcPay').addEventListener('click', (e) => {
      const b = e.target.closest('[data-v]'); if (!b) return;
      pay = b.getAttribute('data-v');
      sh.body.querySelectorAll('#rcPay button').forEach((x) => x.classList.toggle('on', x === b));
    });
    $('#rcCancel').addEventListener('click', () => sh.close());
    $('#rcSave').addEventListener('click', () => {
      const name = $('#rcName').value.trim();
      const amtRaw = $('#rcAmount').value.replace(/[,\s₩¥$€₫]/g, '');
      const amount = Number(amtRaw);
      if (!name) { FT.UI.toast('가게 이름을 넣어 주세요'); return; }
      if (amtRaw === '' || isNaN(amount) || amount < 0) { FT.UI.toast('금액을 숫자로 넣어 주세요'); return; }
      const data = {
        name: name, amount: amount, cur: $('#rcCur').value, pay: pay,
        cat: $('#rcCat').value, date: $('#rcDate').value || formDay(t), memo: $('#rcMemo').value.trim()
      };
      if (abroad && $('#rcRate')) data.rateMemo = $('#rcRate').value.trim();
      S.addExpense(t, data);
      if (ui().expCat !== ALL) ui().expCat = data.cat; ui().lastCur = data.cur; ui().lastCat = data.cat;
      sh.close();
      FT.UI.toast('영수증을 ' + data.cat + ' 경비로 저장했어요');
      if (ui().tab !== 'expense') { ui().tab = 'expense'; FT.App.render(); }
    });
  }

  function openSettingsHint() {
    const ok = window.confirm ? true : true;
    // 설정 창을 바로 열어 키를 넣을 수 있게
    FT.Actions['open-settings']();
  }

  /* ========================================================== ✨ 추천 일정 (v1.1.5)
     조건 입력 시트 → Gemini(글자만 · 사진 0장) → 일차별 추천 결과 → 체크한 것만 기존 일정에 '추가' 저장
     · 이미 넣은 일정 참고하기 ON 이면 '날짜 · 시간 · 제목' 글자와 숙소 글자만 보낸다 (가족 사진 절대 0장)
     · 결과에서 기존 일정은 절대 덮어쓰지 않는다 (S.addItinerary = 해당 날짜에 추가) */
  const REC_THEMES = [
    { key: '아이 동반', ico: '👨‍👩‍👧' },
    { key: '맛집', ico: '🍜' },
    { key: '쇼핑', ico: '🛍️' },
    { key: '자연/공원', ico: '🌿' },
    { key: '실내', ico: '☔' },
    { key: '체험/전시', ico: '🎡' },
    { key: '인생샷', ico: '📸' },
    { key: '카페', ico: '☕' }
  ];
  function recShortRegion(region) {
    return String(region || '').split(',')[0].trim();
  }
  function recShortWhen(when) {
    const s = String(when || '');
    const m = s.match(/(\d{1,2})\s*월/);
    if (m) return m[1] + '월';
    const y = s.match(/(\d{4})\s*년/);
    return y ? y[1] + '년' : s.trim();
  }
  function recAutoRegion(t) {
    try {
      const regs = S.visitedRegions(t) || [];
      const title = String(t.title || '');
      let pick = regs.find((r) => r && r.name && r.c && title.indexOf(r.name) >= 0) || regs.find((r) => r && r.name && r.c);
      if (pick) {
        const co = S.countryByCode(pick.c);
        const cn = co && co.n ? co.n : '';
        return cn && cn !== pick.name ? pick.name + ', ' + cn : pick.name;
      }
    } catch (e) { /* ignore */ }
    const title = String(t.title || '');
    try {
      const geo = window.FT_GEO || {};
      const cats = geo.catalog || [];
      for (let i = 0; i < cats.length; i++) {
        const r = cats[i];
        if (r && r.name && title.indexOf(r.name) >= 0) {
          const co = S.countryByCode(r.c);
          return r.name + (co && co.n && co.n !== r.name ? ', ' + co.n : '');
        }
      }
      const countries = geo.countries || [];
      for (let i = 0; i < countries.length; i++) {
        const c = countries[i];
        if (c && c.n && title.indexOf(c.n) >= 0) return c.n;
      }
    } catch (e) { /* ignore */ }
    const guess = title.replace(/^\d{4}\s*[.\-/]?\s*\d{0,2}\s*[.\-/]?\s*/, '').replace(/가족\s*여행$/, '').replace(/여행$/, '').trim();
    return guess || title;
  }
  function recAutoWhen(t) {
    const d = S.parseIso(t.start || '');
    if (!d) return '';
    return d.getUTCFullYear() + '년 ' + (d.getUTCMonth() + 1) + '월';
  }
  function recAutoPeriod(t) {
    const nights = S.daysBetween(t.start, t.end);
    if (nights <= 0) return '당일 (' + S.shortDate(t.start) + ')';
    return nights + '박 ' + (nights + 1) + '일 (' + S.shortDate(t.start) + '~' + S.shortDate(t.end) + ')';
  }
  function recExistingLines(t) {
    const out = [];
    (t.days || []).forEach((d) => {
      S.dayItems(t, d).forEach((it) => {
        const place = String(it.place || '').trim();
        if (place) out.push({ date: d, time: it.time || '', place: place });
      });
    });
    (t.itinerary || []).forEach((it) => {
      const place = String(it.place || '').trim();
      if (!place) return;
      // v1.1.6 — 📌 미정에 담아 둔 곳도 '이미 가고 싶어 하는 곳'이니 '미정'으로 중복 제외 목록에 포함
      if (S.isUndecided(it)) { out.push({ date: '미정', time: it.time || '', place: place }); return; }
      if ((t.days || []).indexOf(it.date) < 0) out.push({ date: it.date || '', time: it.time || '', place: place });
    });
    return out;
  }
  function recStayLines(t) {
    return (t.stays || []).filter((s) => s && s.name).map((s) => ({
      name: s.name, address: s.address || '', startDate: s.startDate || '', endDate: s.endDate || ''
    }));
  }
  function recShortPlace(place) {
    let s = String(place || '').replace(/\([^)]*\)/g, ' ').replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F]/gu, ' ').replace(/\s+/g, ' ').trim();
    const suf = [' 입장', ' 구경', ' 산책', ' 들르기', ' 관람', ' 체험', ' 방문', ' 먹기', ' 하기', ' 장보기', ' 체크인', ' 출발', ' 도착', ' 쇼핑'];
    let changed = true;
    while (changed) {
      changed = false;
      for (let i = 0; i < suf.length; i++) {
        const w = suf[i].trim();
        if (s.length > w.length + 1 && s.slice(-suf[i].length) === suf[i]) { s = s.slice(0, -suf[i].length).trim(); changed = true; break; }
      }
    }
    if (s.length > 10) s = s.slice(0, 10).trim();
    return s || String(place || '').trim();
  }
  function recExChips(t) {
    const lines = recExistingLines(t);
    const names = [];
    const seen = {};
    lines.forEach((l) => {
      const n = recShortPlace(l.place);
      if (!n || seen[n]) return;
      seen[n] = 1; names.push(n);
    });
    const shown = names.slice(0, 3);
    return { total: lines.length, shown: shown, more: Math.max(0, lines.length - shown.length) };
  }

  function recommendErrText(e) {
    const code = e && e.code;
    const status = e && e.status;
    if (code === 'TIMEOUT') return '빠른 모델로 자동 전환했지만 ' + totalTimeoutSec() + '초 안에 응답이 없어 멈췄어요. 잠시 뒤 다시 해 보거나 조건을 바꿔 주세요.';
    if (code === 'EMPTY') return '추천 결과가 비어 있어요. 조건을 바꿔 다시 해 보세요.';
    if (code === 'NO_KEY') return 'Gemini API 키가 없어요. 설정(⚙️)에서 키를 넣어 주세요.';
    if (status === 404) return '지금 쓸 수 있는 Gemini 모델을 찾지 못했어요. 잠시 뒤 다시 해 보세요.';
    if (status === 429) return 'Gemini 무료 한도를 잠시 넘었어요. 조금 뒤 다시 해 보세요.';
    if (status === 400 || status === 403) return (e && e.message) || 'Gemini API 키를 확인해 주세요.';
    if (code === 'NETWORK') return '인터넷에 연결하지 못했어요. 연결을 확인해 주세요.';
    return (e && e.message) ? e.message : '추천 일정을 받지 못했어요. 잠시 뒤 다시 해 보세요.';
  }

  /* v1.1.6 — ✨ 추천 일정 조건 · 추천 결과 · 체크 상태를 여행별 localStorage 에 자동 저장/복원
     · 구글맵 앱에 갔다 와 삼성 인터넷이 탭을 새로고침해도 ✨ 추천 일정 을 누르면 보던 결과가 그대로 다시 뜬다
     · 키: ft_rec_last:<tripId> · 일정에 담아 비우면 지운다 → 다음엔 조건 화면부터 */
  const REC_KEY_PREFIX = 'ft_rec_last:';
  function recStoreKey(t) { return REC_KEY_PREFIX + String((t && t.id) || 'none'); }
  function recCountSaved(o) {
    if (!o || !Array.isArray(o.groups)) return 0;
    let n = 0;
    o.groups.forEach((g) => { if (g && Array.isArray(g.items)) n += g.items.length; });
    return n;
  }
  function recLoad(t) {
    if (!t) return null;
    try {
      const raw = localStorage.getItem(recStoreKey(t));
      if (!raw) return null;
      const o = JSON.parse(raw);
      if (!o || o.v !== 1 || !Array.isArray(o.groups)) return null;
      if (!recCountSaved(o)) return null;
      return o;
    } catch (e) { return null; }
  }
  function recSave(t, payload) {
    if (!t) return;
    try { localStorage.setItem(recStoreKey(t), JSON.stringify(payload)); } catch (e) { /* 저장 못 해도 동작 */ }
  }
  function recClear(t) {
    if (!t) return;
    try { localStorage.removeItem(recStoreKey(t)); } catch (e) { /* ignore */ }
  }
  function recRestoreCond(saved, t) {
    const c = (saved && saved.cond) || {};
    return {
      region: c.region || '', when: c.when || '', period: c.period || '',
      themes: Array.isArray(c.themes) ? c.themes.slice() : [],
      includeExisting: c.includeExisting !== undefined ? !!c.includeExisting : !!c.useExisting,
      memo: c.memo || '', tripId: (t && t.id) || c.tripId || ''
    };
  }

  function openRecommendConditions(t, preset, bannerText) {
    if (!t) return;
    let st = preset;
    if (!st) {
      const people = String(t.people || '');
      st = {
        region: recAutoRegion(t), when: recAutoWhen(t), period: recAutoPeriod(t),
        themes: people.indexOf('아이') >= 0 ? ['아이 동반'] : [],
        includeExisting: true, memo: '', tripId: t.id
      };
    }
    const ex = recExChips(t);
    const exCount = ex.total;
    if (exCount === 0) st.includeExisting = false;
    const chipsHTML = ex.shown.map((n) => '<span class="rc-ex-chip">' + esc(n) + ' 제외</span>').join('') +
      (ex.more > 0 ? '<span class="rc-ex-more">+' + ex.more + '</span>' : '');
    const subOn = exCount > 0
      ? '이미 넣은 일정 <b>' + exCount + '개</b>는 빼고, 빈 시간대·숙소 동선에 맞춰 추천해요'
      : '아직 넣은 일정이 없어요 · 빈 시간대 위주로 추천해요';
    const subOff = '이미 넣은 일정은 빼지 않고 새로 추천해요 · 겹치는 곳이 나올 수 있어요';
    const themesHTML = REC_THEMES.map((x) => {
      const on = st.themes.indexOf(x.key) >= 0;
      return '<button type="button" class="rc-theme' + (on ? ' on' : '') + '" data-theme="' + esc(x.key) + '" aria-pressed="' + (on ? 'true' : 'false') + '"><i>' + x.ico + '</i>' + esc(x.key) + '</button>';
    }).join('');
    const body = '' +
      '<p class="rc-sub">현재 여행 정보를 자동으로 채웠어요</p>' +
      '<div class="rc-sec">' +
        '<div class="rc-sec-head"><b>지역 · 시기 · 기간</b><span>눌러서 바꿀 수 있어요</span></div>' +
        '<div class="rc-fields">' +
          '<label class="rc-field"><span class="rc-lab">📍 지역</span><input class="rc-in" id="rcRegion" type="text" maxlength="40" autocomplete="off" spellcheck="false" value="' + esc(st.region) + '"><i class="rc-pen" aria-hidden="true">✎</i></label>' +
          '<label class="rc-field"><span class="rc-lab">🗓️ 시기</span><input class="rc-in" id="rcWhen" type="text" maxlength="30" autocomplete="off" spellcheck="false" value="' + esc(st.when) + '"><i class="rc-pen" aria-hidden="true">✎</i></label>' +
          '<label class="rc-field wide"><span class="rc-lab">📅 기간</span><input class="rc-in" id="rcPeriod" type="text" maxlength="40" autocomplete="off" spellcheck="false" value="' + esc(st.period) + '"><i class="rc-pen" aria-hidden="true">✎</i></label>' +
        '</div>' +
      '</div>' +
      '<div class="rc-sec">' +
        '<div class="rc-sec-head"><b>테마</b><span>여러 개 선택</span></div>' +
        '<div class="rc-themes" id="rcThemes">' + themesHTML + '</div>' +
      '</div>' +
      '<div class="rc-ref' + (st.includeExisting && exCount > 0 ? ' on' : '') + '" id="rcRefCard">' +
        '<div class="rc-ref-head"><span class="rc-ref-ico" aria-hidden="true">📌</span>' +
          '<div class="rc-ref-t"><b>이미 넣은 일정 참고하기</b></div>' +
          '<button type="button" class="rc-switch' + (st.includeExisting && exCount > 0 ? ' on' : '') + '" id="rcRefSwitch" role="switch" aria-checked="' + (st.includeExisting && exCount > 0 ? 'true' : 'false') + '" aria-label="이미 넣은 일정 참고하기"' + (exCount === 0 ? ' disabled' : '') + '><span class="knob"></span></button>' +
        '</div>' +
        '<p class="rc-ref-sub" id="rcRefSub">' + (st.includeExisting && exCount > 0 ? subOn : (exCount > 0 ? subOff : subOn)) + '</p>' +
        '<div class="rc-ref-chips" id="rcRefChips"' + (st.includeExisting && exCount > 0 ? '' : ' style="display:none"') + '>' + chipsHTML + '</div>' +
      '</div>' +
      '<div class="rc-sec">' +
        '<div class="rc-sec-head"><b>추가 요청</b><span>선택</span></div>' +
        '<textarea class="input rc-memo" id="rcMemo" maxlength="200" rows="2" placeholder="예: 6살 아이 체력 아끼기, 매운 음식 빼기">' + esc(st.memo || '') + '</textarea>' +
      '</div>' +
      '<div class="note-box err rc-err" id="rcErr"' + (bannerText ? '' : ' style="display:none"') + ' role="alert">' + esc(bannerText || '') + '</div>' +
      '<div class="rc-go-wrap"><button class="btn primary rc-go" type="button" id="rcGo">✨ 추천 일정 찾아보기</button></div>';

    const sh = FT.UI.openSheet({ kicker: '', title: '✨ 추천 일정', body: body });
    const $ = (q) => sh.body.querySelector(q);
    const sw = $('#rcRefSwitch');
    const refCard = $('#rcRefCard');
    const refSub = $('#rcRefSub');
    const refChips = $('#rcRefChips');
    function applyRef() {
      const on = !!st.includeExisting && exCount > 0;
      sw.classList.toggle('on', on);
      sw.setAttribute('aria-checked', on ? 'true' : 'false');
      refCard.classList.toggle('on', on);
      refSub.innerHTML = on ? subOn : subOff;
      refChips.style.display = on ? '' : 'none';
    }
    sw.addEventListener('click', () => {
      if (exCount === 0) return;
      st.includeExisting = !st.includeExisting;
      applyRef();
    });
    $('#rcThemes').addEventListener('click', (e) => {
      const b = e.target.closest('.rc-theme');
      if (!b) return;
      const key = b.getAttribute('data-theme');
      const i = st.themes.indexOf(key);
      if (i >= 0) st.themes.splice(i, 1); else st.themes.push(key);
      const on = st.themes.indexOf(key) >= 0;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    $('#rcGo').addEventListener('click', () => {
      st.region = $('#rcRegion').value.trim();
      st.when = $('#rcWhen').value.trim();
      st.period = $('#rcPeriod').value.trim();
      st.memo = $('#rcMemo').value.trim();
      if (!st.region) { FT.UI.toast('지역을 넣어 주세요'); try { $('#rcRegion').focus(); } catch (e) { /* ignore */ } return; }
      runRecommend(t, st, sh);
    });
  }

  async function runRecommend(t, st, condSheet) {
    if (!FT.AI.hasKey()) {
      const err = condSheet ? condSheet.body.querySelector('#rcErr') : null;
      if (err) { err.style.display = ''; err.textContent = 'Gemini API 키가 없어요. 설정(⚙️)에서 키를 넣으면 추천 일정을 받아 볼 수 있어요.'; }
      FT.UI.toast('먼저 설정(⚙️)에서 Gemini API 키를 넣어 주세요');
      return;
    }
    if (condSheet) condSheet.close();
    const started = Date.now();
    const ctrl = new AbortController();
    let done = false, cancelled = false, userClosed = false;
    const wait = FT.UI.openSheet({
      kicker: '✨ 추천 일정',
      title: '추천 일정을 찾고 있어요',
      body: '' +
        '<div class="ai-wait"><div class="ai-spin" aria-hidden="true"></div>' +
          '<div class="ai-wait-main"><b>찾는 중… <span id="rcSec">0</span>초</b><span id="rcPhase">여행 조건을 정리하는 중…</span></div></div>' +
        '<div class="ai-model" id="rcModel">모델: ' + esc(FT.AI.currentModel ? FT.AI.currentModel() : '') + '</div>' +
        '<div class="note-box">이미 넣은 일정은 글로만 참고하고, 가족 사진은 보내지 않아요.</div>' +
        '<div class="sheet-foot"><button class="btn ghost" type="button" id="rcCancel">취소하고 조건 고르기</button></div>',
      onClose: () => { if (!done) { userClosed = true; try { ctrl.abort(); } catch (e) { /* ignore */ } } }
    });
    const tick = setInterval(() => {
      const el = wait.body.querySelector('#rcSec');
      if (el) el.textContent = String(Math.floor((Date.now() - started) / 1000));
    }, 250);
    wait.body.querySelector('#rcCancel').addEventListener('click', () => {
      if (done) return;
      cancelled = true; done = true;
      try { ctrl.abort(); } catch (e) { /* ignore */ }
      clearInterval(tick);
      wait.close();
      FT.UI.toast('추천을 취소했어요');
      openRecommendConditions(t, st, '');
    });
    let res = null, error = null;
    try {
      const existing = st.includeExisting ? recExistingLines(t) : [];
      const stays = st.includeExisting ? recStayLines(t) : [];
      res = await FT.AI.recommendItinerary({
        region: st.region, when: st.when, period: st.period,
        themes: st.themes.slice(), memo: st.memo, tripKind: t.kind,
        days: (t.days || []).slice(), today: S.todayIso(),
        existing: existing, stays: stays, signal: ctrl.signal,
        onProgress: (p) => {
          const ph = wait.body.querySelector('#rcPhase'); if (ph && p && p.message) ph.textContent = p.message;
          const md = wait.body.querySelector('#rcModel'); if (md && p && p.model) md.textContent = '모델: ' + p.model;
        }
      });
    } catch (e) { error = e; }
    clearInterval(tick);
    if (cancelled || userClosed || done) return;
    done = true;
    wait.close();
    if (res && res.groups && res.groups.length) {
      openRecommendResults(t, res, st, st.includeExisting ? recExistingLines(t).length : 0);
      return;
    }
    // v1.1.6 — 새 추천 결과가 0개면 예전에 저장해 둔 결과도 비운다 (다음에 ✨ 을 누르면 조건 화면부터)
    if (res) recClear(t);
    let msg;
    if (error) { const d = captureDiag(error, started); msg = '[' + d.prefix + '] ' + recommendErrText(error); }
    else msg = '추천 일정을 찾지 못했어요. 조건을 조금 바꿔 다시 해 보세요.';
    FT.UI.toast(error ? '추천 일정을 받지 못했어요' : '추천 일정을 찾지 못했어요', { ms: 2800 });
    openRecommendConditions(t, st, msg);
  }

  function openRecommendResults(t, res, st, excludedCount, opts) {
    const o = opts || {};
    const restoreSel = Array.isArray(o.selectedIdxs) ? o.selectedIdxs : null;
    const selSet = restoreSel ? new Set(restoreSel.map((x) => Number(x))) : null;
    const items = [];
    const groups = res.groups.map((g) => {
      const gi = { date: g.date, part: g.part, slot: g.slot, items: [] };
      (g.items || []).forEach((it) => {
        const idx = items.length;
        const rec = { date: g.date, part: g.part, time: it.time || '', place: it.place, category: it.category || '추천', tip: it.tip || '', selected: selSet ? selSet.has(idx) : true, idx: idx };
        gi.items.push(rec); items.push(rec);
      });
      return gi;
    });
    const themeOrdered = REC_THEMES.filter((x) => st.themes.indexOf(x.key) >= 0).map((x) => x.key);
    const sumLine = [recShortRegion(st.region), recShortWhen(st.when), themeOrdered.length ? themeOrdered.join('·') : '테마 자유'].filter(Boolean).join(' · ');
    const groupsHTML = groups.map((g) => {
      const head = '<div class="rc-day-head"><b>' + esc(S.dateWithWeek(g.date) + ' ' + g.part) + '</b>' +
        '<span class="rc-slot">' + esc(g.slot || '빈 시간') + '</span><span class="rc-n">추천 ' + g.items.length + '곳</span></div>';
      const cards = g.items.map((it) => {
        const href = S.mapsSearchLink([it.place, recShortRegion(st.region)].filter(Boolean).join(' '));
        return '<article class="rc-card' + (it.selected ? ' on' : '') + '" data-i="' + it.idx + '">' +
          '<button class="rc-check" type="button" role="checkbox" aria-checked="' + (it.selected ? 'true' : 'false') + '" aria-label="' + esc(it.place + ' 선택') + '"><span>✓</span></button>' +
          '<div class="rc-body">' +
            '<div class="rc-line1">' + (it.time ? '<span class="rc-time">' + esc(it.time) + '</span>' : '') + '<span class="rc-place">' + esc(it.place) + '</span></div>' +
            '<div class="rc-line2"><span class="rc-cat">' + esc(it.category) + '</span>' + (it.tip ? '<span class="rc-tip">' + esc(it.tip) + '</span>' : '') + '</div>' +
          '</div>' +
          '<a class="rc-map" href="' + esc(href) + '" target="_blank" rel="noopener">📍 구글맵</a>' +
        '</article>';
      }).join('');
      return '<section class="rc-day">' + head + cards + '</section>';
    }).join('');
    const badgeText = excludedCount > 0 ? '기존 ' + excludedCount + '개 제외됨' : '기존 일정 미참고';
    const initSel = items.filter((x) => x.selected).length;
    const body = '' +
      '<div class="rc-sum">' +
        '<div class="rc-sum-line">' + esc(sumLine) + '</div>' +
        '<div class="rc-sum-row">' +
          '<span class="rc-badge' + (excludedCount > 0 ? '' : ' off') + '" id="rcBadge">' + esc(badgeText) + '</span>' +
          '<button type="button" class="rc-again" id="rcAgain">↺ 조건 다시 고르기</button>' +
        '</div>' +
      '</div>' +
      '<div class="rc-groups" id="rcGroups">' + groupsHTML + '</div>' +
      '<p class="rc-note">영업시간·휴무일은 <b>📍 구글맵</b>에서 한 번 확인해 주세요</p>' +
      '<div class="rc-foot">' +
        '<div class="rc-foot-row">' +
          '<button type="button" class="btn ghost rc-all" id="rcAll">전체 선택/해제</button>' +
          '<button type="button" class="btn soft rc-undc" id="rcUndc">📌 미정으로 담기</button>' +
        '</div>' +
        '<button type="button" class="btn primary rc-add" id="rcAdd">선택한 ' + initSel + '개 일정에 넣기</button>' +
      '</div>';
    const sh = FT.UI.openSheet({ kicker: '', title: '✨ 추천 일정', body: body });
    const $ = (q) => sh.body.querySelector(q);
    function condOut() {
      return {
        region: st.region || '', when: st.when || '', period: st.period || '',
        themes: (st.themes || []).slice(),
        includeExisting: !!st.includeExisting, useExisting: !!st.includeExisting,
        memo: st.memo || ''
      };
    }
    function persist() {
      recSave(t, {
        v: 1, savedAt: Date.now(), tripId: t.id,
        cond: condOut(),
        groups: groups.map((g) => ({
          date: g.date, part: g.part, slot: g.slot || '',
          items: g.items.map((x) => ({ time: x.time || '', place: x.place, category: x.category || '추천', tip: x.tip || '' }))
        })),
        excludedCount: Number(excludedCount) || 0,
        checked: items.filter((x) => x.selected).map((x) => x.idx)
      });
    }
    persist(); // 결과가 뜨자마자 자동 저장 (복원해서 열었을 때도 같은 구조로 정리)
    // 일정 탭의 ✨ 버튼 배지도 바로 갱신 (시트는 modalRoot 라 shell 재렌더에 영향 없음)
    if (FT.App && typeof FT.App.render === 'function') { try { FT.App.render(); } catch (e) { /* ignore */ } }
    function selectedCount() { let n = 0; items.forEach((x) => { if (x.selected) n++; }); return n; }
    function syncCard(it) {
      const el = sh.body.querySelector('.rc-card[data-i="' + it.idx + '"]');
      if (!el) return;
      el.classList.toggle('on', it.selected);
      const cb = el.querySelector('.rc-check');
      if (cb) cb.setAttribute('aria-checked', it.selected ? 'true' : 'false');
    }
    function syncFoot() {
      const n = selectedCount();
      const btn = $('#rcAdd');
      if (btn) { btn.textContent = '선택한 ' + n + '개 일정에 넣기'; btn.disabled = n === 0; }
      const ub = $('#rcUndc');
      if (ub) ub.disabled = n === 0;
    }
    function afterSelectChange() { syncFoot(); persist(); }
    $('#rcGroups').addEventListener('click', (e) => {
      if (e.target.closest('a')) return;
      const card = e.target.closest('.rc-card');
      if (!card) return;
      const it = items[Number(card.getAttribute('data-i'))];
      if (!it) return;
      it.selected = !it.selected;
      syncCard(it); afterSelectChange();
    });
    $('#rcAgain').addEventListener('click', () => { sh.close(); openRecommendConditions(t, st, ''); });
    $('#rcAll').addEventListener('click', () => {
      const allOn = items.every((x) => x.selected);
      items.forEach((x) => { x.selected = !allOn; syncCard(x); });
      afterSelectChange();
    });
    function addChosen(dateFor, toastText) {
      const chosen = items.filter((x) => x.selected);
      if (!chosen.length) { FT.UI.toast('넣을 일정을 하나 이상 골라 주세요'); return; }
      const regionShort = recShortRegion(st.region);
      const rows = chosen.map((x) => ({
        date: dateFor(x), time: x.time || '', place: x.place, memo: x.tip || '',
        mapUrl: S.mapsSearchLink([x.place, regionShort].filter(Boolean).join(' '))
      }));
      const added = S.addItinerary(t, rows);
      if (!added.length) { FT.UI.toast('일정을 넣지 못했어요'); return; }
      recClear(t); // 추천 결과를 일정(또는 📌 미정)에 담았으니 저장된 추천은 비운다 → 다음 ✨ 은 조건 화면부터
      sh.close();
      ui().tab = 'route';
      ui().day = added[0].date;
      FT.App.render();
      FT.UI.toast(toastText(added), { ms: 3200 });
    }
    $('#rcAdd').addEventListener('click', () => addChosen(
      (x) => x.date,
      (added) => '선택한 ' + added.length + '개 일정을 일정표에 넣었어요'
    ));
    $('#rcUndc').addEventListener('click', () => addChosen(
      () => S.UNDECIDED,
      (added) => '선택한 ' + added.length + '개를 📌 미정에 담았어요'
    ));
  }

  /* ========================================================== ≡ 드래그 순서 변경 (v1.1)
     포인터 이벤트 기반 — 안드로이드 터치 · 아이패드 · 마우스 모두 동작.
     핸들(.drag-handle)에는 touch-action:none 을 줘서 페이지 스크롤과 츩돌하지 않는다. */
  let dragCtx = null;
  let dragBound = false;

  function dragItemSelector(kind) {
    if (kind === 'cats') return '.cat-row';
    if (kind === 'items') return '.icard';
    if (kind === 'packing') return '.prow';
    if (kind === 'shopping') return '.pcard';
    return '';
  }
  function dragKeyAttr(kind) { return kind === 'cats' ? 'data-name' : 'data-id'; }
  function dragContainer(handle, kind) {
    if (kind === 'cats') return handle.closest('.cat-list');
    if (kind === 'items') return handle.closest('.icards');
    if (kind === 'packing') return handle.closest('.packlist');
    if (kind === 'shopping') return handle.closest('.plist');
    return null;
  }
  function closestScroller(el) {
    let n = el ? el.parentElement : null;
    while (n && n !== document.body) {
      const cs = window.getComputedStyle(n);
      if (/(auto|scroll)/.test(cs.overflowY) && n.scrollHeight > n.clientHeight + 2) return n;
      n = n.parentElement;
    }
    return null;
  }
  /* v1.1.8 — 짐 체크박스는 톡(이동 거리 < 6px)=체크 토글 · 누른 채 위아래 끌기(>= 6px)=순서 변경
     드래그 뒤에 따라오는 click 이 체크를 한 번 더 토글하지 않도록 아주 잠깐 click 을 막아 둔다 */
  let packSuppressClickUntil = 0;
  function dragHandleFrom(target) {
    if (!target || !target.closest) return null;
    const h = target.closest('.drag-handle');
    if (h) return h;
    return target.closest('.chk[data-drag="packing"]');
  }
  function onDragPointerDown(e) {
    const handle = dragHandleFrom(e.target);
    if (!handle || dragCtx) return;
    if (e.pointerType === 'mouse' && e.button !== undefined && e.button !== 0) return;
    const kind = handle.getAttribute('data-drag');
    const container = dragContainer(handle, kind);
    const itemSel = dragItemSelector(kind);
    const item = handle.closest(itemSel);
    if (!container || !item || item.parentNode !== container) return;
    e.preventDefault();
    const fromChk = !!(handle.classList && handle.classList.contains('chk'));
    dragCtx = {
      kind: kind, container: container, itemSel: itemSel, keyAttr: dragKeyAttr(kind),
      item: item, pid: e.pointerId, startX: e.clientX, startY: e.clientY, moved: false,
      fromChk: fromChk, scroller: closestScroller(container)
    };
    if (!fromChk) item.classList.add('dragging');
    document.body.classList.add('dragging-order');
    window.addEventListener('pointermove', onDragPointerMove, { passive: false });
    window.addEventListener('pointerup', onDragPointerUp);
    window.addEventListener('pointercancel', onDragPointerUp);
  }
  function onDragPointerMove(e) {
    const c = dragCtx;
    if (!c) return;
    if (c.pid !== undefined && e.pointerId !== undefined && e.pointerId !== c.pid) return;
    if (e.cancelable) e.preventDefault();
    const y = e.clientY;
    if (!c.moved && Math.hypot(e.clientX - c.startX, y - c.startY) >= 6) {
      c.moved = true;
      if (c.fromChk) c.item.classList.add('dragging');
    }
    if (!c.moved) return;
    if (c.scroller) {
      const sr = c.scroller.getBoundingClientRect();
      if (y < sr.top + 36) c.scroller.scrollTop -= 12;
      else if (y > sr.bottom - 36) c.scroller.scrollTop += 12;
    }
    const nodes = Array.from(c.container.children).filter((n) => n.matches && n.matches(c.itemSel));
    for (let i = 0; i < nodes.length; i++) {
      const it = nodes[i];
      if (it === c.item) continue;
      const r = it.getBoundingClientRect();
      const mid = r.top + r.height / 2;
      const rel = it.compareDocumentPosition(c.item);
      const itBeforeDragged = !!(rel & Node.DOCUMENT_POSITION_FOLLOWING); // c.item follows it
      const itAfterDragged = !!(rel & Node.DOCUMENT_POSITION_PRECEDING);  // c.item precedes it
      if (itBeforeDragged && y < mid) { c.container.insertBefore(c.item, it); break; }
      if (itAfterDragged && y > mid) { c.container.insertBefore(c.item, it.nextSibling); break; }
    }
  }
  function onDragPointerUp(e) {
    const c = dragCtx;
    if (!c) return;
    if (c.pid !== undefined && e.pointerId !== undefined && e.pointerId !== c.pid) return;
    dragCtx = null;
    window.removeEventListener('pointermove', onDragPointerMove);
    window.removeEventListener('pointerup', onDragPointerUp);
    window.removeEventListener('pointercancel', onDragPointerUp);
    if (c.item && c.item.classList) c.item.classList.remove('dragging');
    document.body.classList.remove('dragging-order');
    if (c.fromChk) {
      // 끌었든 톡 눌렀든 뒤따르는 click 이 중복 동작하지 않게 막는다
      packSuppressClickUntil = Date.now() + 700;
      if (!c.moved) {
        const t = trip();
        if (t) S.togglePacking(t, c.item.getAttribute('data-id'));
        return;
      }
    }
    if (!c.moved) return;
    const nodes = Array.from(c.container.children).filter((n) => n.matches && n.matches(c.itemSel));
    const keys = nodes.map((n) => n.getAttribute(c.keyAttr)).filter(Boolean);
    commitDragOrder(c.kind, keys);
  }
  function commitDragOrder(kind, keys) {
    const t = trip();
    if (!t || !keys || keys.length < 2) return;
    if (kind === 'cats') {
      if (!catCtx || catCtx.t !== t) return;
      if (S.reorderCategories(t, catCtx.kind, keys)) {
        catCtx.editingName = null;
        catCtx.draw();
      }
      return;
    }
    if (kind === 'items') { S.reorderItinerary(t, ui().day, keys); return; }
    if (kind === 'packing') { S.reorderByGroup(t, 'packing', keys, 'packing'); return; }
    if (kind === 'shopping') { S.reorderByGroup(t, 'shopping', keys, 'shopping'); return; }
  }
  function bindDragOnce() {
    if (dragBound) return;
    dragBound = true;
    document.addEventListener('pointerdown', onDragPointerDown, { passive: false });
    // 짐 체크박스: 포인터 업에서 토글/순서를 직접 처리하므로 그 뒤에 오는 click 은 잠깐 무시한다 (키보드 click 은 통과)
    document.addEventListener('click', (e) => {
      if (Date.now() > packSuppressClickUntil) return;
      const chk = e.target && e.target.closest ? e.target.closest('.chk[data-drag="packing"]') : null;
      if (!chk) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.stopImmediatePropagation) e.stopImmediatePropagation();
      packSuppressClickUntil = 0;
    }, true);
  }

  /* v1.1.1 — 경비 날짜 교차 필터(칩 안의 투명 <select> 를 고르면 바로 다시 그린다)
     v1.1.6 — 📌 미정 카드의 '날짜로 옮기기 ▾' 도 같은 방식으로 바로 옮긴다 */
  let filterBound = false;
  function bindFiltersOnce() {
    if (filterBound) return;
    filterBound = true;
    document.addEventListener('change', (e) => {
      const mv = e.target && e.target.closest ? e.target.closest('.move-date-sel') : null;
      if (mv) {
        const t = trip();
        if (!t) return;
        const itemId = mv.getAttribute('data-item');
        const nd = mv.value || '';
        const it = t.itinerary.find((x) => x.id === itemId);
        if (!it || !nd || nd === it.date || t.days.indexOf(nd) < 0) return;
        const place = it.place;
        ui().day = nd;
        S.updateItineraryItem(t, itemId, { date: nd });
        FT.UI.toast('「' + place + '」을(를) ' + S.dateWithWeek(nd) + '으로 옮겼어요');
        FT.App.render();
        return;
      }
      const sel = e.target && e.target.closest ? e.target.closest('#expDateSel') : null;
      if (!sel) return;
      ui().expDate = sel.value || ALL;
      FT.App.render();
    });
  }

  /* v1.1 — 어른 모드 탭 이름 '경로' → '일정' (app.js 는 통합 단계에서 갱신되므로 여기서 한 번 더 보정) */
  function patchAdultLabels() {
    const tabs = document.querySelectorAll('.tabs .tab[data-tab="route"]');
    for (let i = 0; i < tabs.length; i++) {
      const tab = tabs[i];
      if (tab.getAttribute('data-label-patched') === '1') continue;
      const walk = document.createTreeWalker(tab, NodeFilter.SHOW_TEXT, null);
      let n;
      while ((n = walk.nextNode())) {
        if (n.nodeValue && n.nodeValue.indexOf('경로') >= 0) n.nodeValue = n.nodeValue.replace('경로', '일정');
      }
      if (tab.textContent.indexOf('경로') >= 0) tab.innerHTML = tab.innerHTML.replace('경로', '일정');
      tab.setAttribute('data-label-patched', '1');
    }
  }

  /* ========================================================== 공개 */
  FT.Adult = {
    tabRoute: tabRoute,
    tabExpense: tabExpense,
    tabPacking: tabPacking,
    tabShopping: tabShopping,
    addPhotos: handleAddPhotos,
    openExpenseForm: openExpenseForm,
    afterRender: function (t) {
      patchAdultLabels();
      bindDragOnce();
      bindFiltersOnce();
    }
  };
})(window.FT = window.FT || {});
