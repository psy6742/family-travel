/* ============================================================
   tickets.js — 🎫 항공·교통 관리 (v1.2.3 · v1.2.4 캡처 자동 채우기 · v1.2.5 왕복·다구간 동시 인식)
   · 어른 폰 상단 헤더 ⚙️ 왼쪽 🎫 버튼 → 항공·교통 관리 시트
   · [+ 항공·교통 추가] → 항공·교통 추가/수정 모달
     (가는 편 · 오는 편 · 경유·이동 칩 / 구분 / 편명·차편 / 출발 시각 / 도착 시각 /
      출발지→도착지 / 예약번호 / 모바일 체크인 링크 / 메모)
   · v1.2.4 — 모달의 '📷 캡처로 자동 채우기': 사용자가 고른 항공·기차·버스 예약·티켓 캡처 1장만
     그 순간에 Gemini(FT.AI.extractTicket)로 읽어 빈 칸을 채워 준다 · 가족 사진은 거치지 않는다
   · v1.2.5 — 한 캡처에 가는 편·오는 편(왕복)이나 경유·다구간이 함께 있으면 구간 미리보기 카드를 띄우고
     체크한 구간을 `[모두 저장하기]` 한 번으로 등록 · 한 구간만 골라 저장하거나 폼에 채워 고칠 수도 있다
   · 목록에서 고치기 · 삭제(확인) · 모바일 체크인 링크 열기
   · 데이터는 여행 state(t.tickets) 안 → 드라이브 백업·항목(id)별 자동 합치기와 그대로 호환
   ============================================================ */
(function (FT) {
  'use strict';
  const S = FT.Store;
  const esc = S.esc;

  const KINDS = [
    { v: 'out', label: '가는 편', ico: '🛫' },
    { v: 'back', label: '오는 편', ico: '🛬' },
    { v: 'via', label: '경유·이동', ico: '🚉' }
  ];
  const CATS = [
    { v: '항공', ico: '✈️' },
    { v: '기차', ico: '🚄' },
    { v: '버스', ico: '🚌' },
    { v: '렌터카', ico: '🚗' },
    { v: '배', ico: '⛴️' },
    { v: '기타', ico: '🎫' }
  ];

  function kindOf(v) { return KINDS.find((k) => k.v === v) || KINDS[0]; }
  function catIco(v) { const c = CATS.find((c) => c.v === v); return c ? c.ico : '🎫'; }
  /* 목록 순서: 가는 편 → 경유·이동 → 오는 편 (칩 순서는 가는 편 · 오는 편 · 경유·이동 그대로) */
  const SORT_RANK = { out: 0, via: 1, back: 2 };
  function kindRank(k) { return (k in SORT_RANK) ? SORT_RANK[k] : 9; }
  function sortedTickets(t) {
    return ((t && t.tickets) || []).slice().sort((a, b) => (kindRank(a.kind) - kindRank(b.kind)) || ((Number(a.updatedAt) || 0) - (Number(b.updatedAt) || 0)));
  }
  function timeRange(tk) {
    const a = String((tk && tk.depTime) || '').trim(), b = String((tk && tk.arrTime) || '').trim();
    if (a && b) return a + ' → ' + b;
    return a || b || '시간 미정';
  }
  function routeText(tk) {
    const a = String((tk && tk.from) || '').trim(), b = String((tk && tk.to) || '').trim();
    if (a && b) return a + ' → ' + b;
    return a || b || '출발지·도착지 미정';
  }
  function safeUrl(u) {
    const s = String(u || '').trim();
    if (!s) return '';
    if (/^https?:\/\//i.test(s)) return s;
    if (/^[\w.-]+\.[a-z]{2,}(\/.*)?$/i.test(s)) return 'https://' + s;
    return '';
  }
  /* 일정 모달과 같은 시간 규칙: 845→08:45 · 14→14:00 · 2시→02:00 */
  function normalizeTime(v) {
    let s = String(v || '').trim();
    if (!s) return '';
    s = s.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/：/g, ':');
    if (FT.Parser && FT.Parser.takeTime) {
      const tm = FT.Parser.takeTime(s);
      if (tm && !tm.rest.trim()) return tm.time;
    }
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

  /* ---------------------------------------------------------- 목록 */
  let activeMgr = null;

  function cardHTML(tk) {
    const k = kindOf(tk.kind);
    const url = safeUrl(tk.checkinUrl);
    const meta = [];
    if (tk.date) meta.push('📅 ' + esc(tk.date));
    if (tk.booking) meta.push('예약번호 ' + esc(tk.booking));
    if (tk.memo) meta.push(esc(tk.memo));
    return '<article class="tk-card k-' + esc(tk.kind) + '" data-id="' + esc(tk.id) + '">' +
        '<div class="tk-top">' +
          '<span class="tk-kind">' + k.ico + ' ' + esc(k.label) + '</span>' +
          '<span class="tk-cat">' + catIco(tk.cat) + ' ' + esc(tk.cat || '항공') + '</span>' +
          '<b class="tk-code">' + esc(tk.code || '편명·차편 없음') + '</b>' +
        '</div>' +
        '<div class="tk-time">' + esc(timeRange(tk)) + '</div>' +
        '<div class="tk-route">' + esc(routeText(tk)) + '</div>' +
        (meta.length ? '<div class="tk-meta">' + meta.join(' · ') + '</div>' : '') +
        '<div class="tk-btns">' +
          (url ? '<a class="tk-checkin" href="' + esc(url) + '" target="_blank" rel="noopener" data-native="1">📱 모바일 체크인</a>' : '') +
          '<button class="tk-btn" type="button" data-t="edit" aria-label="항공·교통 고치기">✎ 고치기</button>' +
          '<button class="tk-btn del" type="button" data-t="del" aria-label="항공·교통 삭제">🗑 삭제</button>' +
        '</div>' +
      '</article>';
  }

  function listHTML(t) {
    const list = sortedTickets(t);
    if (!list.length) {
      return '<div class="tk-empty"><div class="ed-ico">🎫</div><b>아직 등록한 항공·교통이 없어요</b>' +
        '<span>비행기 · 기차 · 버스 표를 여기에 모아 두면<br>PDF 책자의 「항공」 요약에도 들어가요.</span></div>';
    }
    return '<div class="tk-sum"><b>🎫 ' + list.length + '건</b><span>가는 편 → 경유·이동 → 오는 편 순서</span></div>' +
      '<div class="tk-list">' + list.map(cardHTML).join('') + '</div>';
  }

  function openManager() {
    const t = S.currentTrip();
    if (!t) { FT.UI.toast('여행을 먼저 만들어 주세요'); return; }
    // v1.2.6 — 예전에 저장해 둔 티켓 중 출발·도착 일정이 아직 없는 것만 안전하게 채운다 (이미 맞는 줄은 그대로 · 중복 0)
    if (S.syncAllTicketItineraries) {
      const filled = S.syncAllTicketItineraries(t);
      if (filled) FT.UI.toast('항공·교통 ' + sortedTickets(t).length + '건의 출발·도착 일정을 일정표에 맞췄어요');
    }
    const sh = FT.UI.openSheet({
      kicker: '🎫 항공·교통',
      title: '항공·교통 관리',
      body: '<div id="tkMgr">' + listHTML(t) + '</div>' +
        '<div class="sheet-foot"><button class="btn primary" type="button" id="tkAdd">＋ 항공·교통 추가</button></div>',
      onClose: () => { if (activeMgr && activeMgr.sh === sh) activeMgr = null; }
    });
    const ctx = { sh: sh, render: function () {
      const box = sh.body.querySelector('#tkMgr');
      if (box) box.innerHTML = listHTML(S.currentTrip() || t);
    } };
    activeMgr = ctx;
    sh.body.querySelector('#tkAdd').addEventListener('click', () => openForm(null));
    sh.body.addEventListener('click', async (e) => {
      if (e.target.closest('a[href]')) return; // 모바일 체크인 링크는 그대로 새 창으로
      const b = e.target.closest('[data-t]');
      if (!b) return;
      const card = b.closest('.tk-card');
      if (!card) return;
      const id = card.getAttribute('data-id');
      const cur = S.currentTrip();
      if (!cur) return;
      const tk = (cur.tickets || []).find((x) => x.id === id);
      if (!tk) return;
      const act = b.getAttribute('data-t');
      if (act === 'edit') { openForm(id); return; }
      if (act === 'del') {
        const linkedN = (cur.itinerary || []).filter((it) => it && it.ticketId === id).length;
        const ok = await FT.UI.confirm({
          title: '항공·교통을 지울까요?',
          message: '「' + esc(kindOf(tk.kind).label + ' · ' + (tk.code || routeText(tk))) + '」 기록을 지워요.' + (linkedN ? ' 일정표에 자동으로 들어간 출발·도착 ' + linkedN + '줄도 함께 지워져요.' : ''),
          okLabel: '지우기', danger: true
        });
        if (!ok) return;
        S.deleteTicket(cur, id);
        ctx.render();
        FT.UI.toast(linkedN ? '항공·교통과 출발·도착 일정 ' + linkedN + '줄을 지웠어요' : '항공·교통을 지웠어요');
      }
    });
  }

  /* ---------------------------------------------------------- 추가/수정 모달 */
  function openForm(id) {
    const t = S.currentTrip();
    if (!t) return;
    const tk = id ? (t.tickets || []).find((x) => x.id === id) : null;
    const editing = !!tk;
    const base = tk || { kind: 'out', cat: '항공', code: '', depTime: '', arrTime: '', from: '', to: '', booking: '', checkinUrl: '', memo: '' };
    const catOpts = CATS.map((c) => '<option value="' + esc(c.v) + '"' + (c.v === (base.cat || '항공') ? ' selected' : '') + '>' + c.ico + ' ' + esc(c.v) + '</option>').join('');
    const sh = FT.UI.openSheet({
      kicker: '🎫 항공·교통',
      title: editing ? '항공·교통 고치기' : '항공·교통 추가',
      body: '' +
        // v1.2.4 — 예약·티켓 캡처 1장으로 빈 칸을 자동으로 채운다 (가족 사진이 아닌 예약 캡처 전용)
        '<div class="tk-captureblock">' +
          '<button class="btn soft sm tk-capture-btn" type="button" id="tkCapture">📷 캡처로 자동 채우기</button>' +
          '<small class="hint">항공권·기차·버스 예약 캡처 1장만 Gemini로 읽어 칸을 채워요 · <b>가족 사진은 올리지 마세요</b></small>' +
        '</div>' +
        '<div class="note-box" id="tkAiNote" hidden></div>' +
        '<div class="tk-multi" id="tkMulti" hidden></div>' +
        '<div class="field"><span>어느 쪽인가요?</span><div class="seg seg3" id="tkKind">' +
          KINDS.map((k) => '<button type="button" data-v="' + k.v + '" class="' + (base.kind === k.v ? 'on' : '') + '">' + k.ico + ' ' + esc(k.label) + '</button>').join('') +
        '</div></div>' +
        '<div class="row2">' +
          '<label class="field"><span>구분</span><select class="input" id="tkCat">' + catOpts + '</select></label>' +
          '<label class="field"><span>편명·차편</span><input class="input" id="tkCode" maxlength="30" placeholder="예: KE703" value="' + esc(base.code) + '"></label>' +
        '</div>' +
        '<div class="row2">' +
          '<label class="field"><span>출발 시각</span><input class="input" id="tkDep" inputmode="numeric" placeholder="예: 845" value="' + esc(base.depTime) + '"></label>' +
          '<label class="field"><span>도착 시각</span><input class="input" id="tkArr" inputmode="numeric" placeholder="예: 1105" value="' + esc(base.arrTime) + '"></label>' +
        '</div>' +
        '<div class="field"><span>출발지 → 도착지</span><div class="tk-route2">' +
          '<input class="input" id="tkFrom" maxlength="30" placeholder="예: 인천공항 T2" aria-label="출발지" value="' + esc(base.from) + '">' +
          '<span class="tk-arrow" aria-hidden="true">→</span>' +
          '<input class="input" id="tkTo" maxlength="30" placeholder="예: 나리타공항 T2" aria-label="도착지" value="' + esc(base.to) + '">' +
        '</div></div>' +
        // v1.2.6 — 저장하면 그 날 일정에 출발(🛫)·도착(🛬) 두 줄이 자동으로 들어간다
        '<p class="tk-auto-hint">저장하면 이 날 일정에 출발·도착 두 줄이 자동으로 들어가요 (가는 편·경유는 여행 첫날, 오는 편은 마지막 날 · 시각·장소를 고치거나 지우면 일정도 함께 바뀌어요)</p>' +
        '<label class="field"><span>예약번호 (선택)</span><input class="input" id="tkBooking" maxlength="30" placeholder="예: AB12CD" value="' + esc(base.booking) + '"></label>' +
        '<label class="field"><span>모바일 체크인 링크 (선택)</span><input class="input" id="tkUrl" inputmode="url" autocapitalize="off" spellcheck="false" placeholder="https://..." value="' + esc(base.checkinUrl) + '"></label>' +
        '<label class="field"><span>메모 (선택)</span><input class="input" id="tkMemo" maxlength="60" placeholder="예: 7:30까지 공항 도착" value="' + esc(base.memo) + '"></label>' +
        (editing
          ? '<div class="sheet-foot split edit-foot">' +
              '<button class="btn danger" type="button" id="tkDel">삭제</button>' +
              '<button class="btn primary" type="button" id="tkSave">저장</button>' +
            '</div>'
          : '<div class="sheet-foot split" id="tkFoot">' +
              '<button class="btn soft" type="button" id="tkSaveMore">계속 추가</button>' +
              '<button class="btn primary" type="button" id="tkSave">추가하고 닫기</button>' +
            '</div>')
    });
    const $ = (s) => sh.body.querySelector(s);
    let kind = base.kind || 'out';
    $('#tkKind').addEventListener('click', (e) => {
      const b = e.target.closest('[data-v]');
      if (!b) return;
      kind = b.getAttribute('data-v');
      sh.body.querySelectorAll('#tkKind button').forEach((x) => x.classList.toggle('on', x === b));
    });
    const fmtTime = (el) => {
      if (!el) return;
      const nt = normalizeTime(el.value);
      if (nt !== null && el.value.trim() !== nt) el.value = nt;
    };
    ['#tkDep', '#tkArr'].forEach((sel) => {
      const el = $(sel);
      el.addEventListener('blur', () => fmtTime(el));
      el.addEventListener('change', () => fmtTime(el));
    });
    /* v1.2.4 — 📷 캡처로 자동 채우기 (예약 캡처 1장 → Gemini → 빈 칸 자동 채움) */
    function tkErrText(e) {
      const code = e && e.code;
      const status = e && e.status;
      if (code === 'NO_KEY') return 'Gemini API 키가 없어요. 설정(⚙️) → 🔑 Gemini API 키에 넣으면 예약 캡처를 자동으로 읽어 드려요.';
      if (code === 'CANCELLED') return '분석을 취소했어요. 아래 칸에 직접 적어 주세요.';
      if (code === 'TIMEOUT') return '시간이 오래 걸려 자동 분석을 멈췄어요. 아래 칸에 직접 적어 주세요.';
      if (code === 'EMPTY') return '캡처에서 읽은 내용이 비어 있어요. 아래 칸에 직접 적어 주세요.';
      if (status === 429) return 'Gemini 무료 한도를 잠시 넘었어요. 잠시 뒤 다시 해 보거나 아래 칸에 직접 적어 주세요.';
      if (status === 404) return '지금 쓸 수 있는 Gemini 모델을 찾지 못했어요. 아래 칸에 직접 적어 주세요.';
      if (status === 400 || status === 403) return (e && e.message) || 'Gemini API 키를 확인해 주세요.';
      if (code === 'NETWORK') return '인터넷에 연결하지 못했어요. 연결을 확인하거나 아래 칸에 직접 적어 주세요.';
      if (code === 'BLOCKED') return 'Gemini가 이 이미지를 읽지 않았어요. 아래 칸에 직접 적어 주세요.';
      return (e && e.message) ? e.message : '캡처를 분석하지 못했습니다. 아래 칸에 직접 적어 주세요.';
    }
    /* v1.2.5 — 인식된 구간(1개 또는 여러 개)을 현재 입력 폼에 채운다 */
    const multiBox = $('#tkMulti');
    let multiLegs = [];
    let multiSel = [];
    function fillFields(leg) {
      const filled = [];
      if (!leg) return filled;
      if (leg.kind) { kind = leg.kind; sh.body.querySelectorAll('#tkKind button').forEach((x) => x.classList.toggle('on', x.getAttribute('data-v') === kind)); filled.push('어느 쪽'); }
      if (leg.cat) { const sel = $('#tkCat'); if (Array.from(sel.options).some((o) => o.value === leg.cat)) { sel.value = leg.cat; filled.push('구분'); } }
      if (leg.code) { $('#tkCode').value = leg.code; filled.push('편명·차편'); }
      if (leg.depTime) { $('#tkDep').value = leg.depTime; filled.push('출발 시각'); }
      if (leg.arrTime) { $('#tkArr').value = leg.arrTime; filled.push('도착 시각'); }
      if (leg.from) { $('#tkFrom').value = leg.from; filled.push('출발지'); }
      if (leg.to) { $('#tkTo').value = leg.to; filled.push('도착지'); }
      if (leg.booking) { $('#tkBooking').value = leg.booking; filled.push('예약번호'); }
      if (leg.memo) { $('#tkMemo').value = leg.memo; filled.push('메모'); }
      return filled;
    }
    function legRouteLine(l) {
      const a = [l.depTime, l.from].filter(Boolean).join(' ');
      const b = [l.arrTime, l.to].filter(Boolean).join(' ');
      return [a, b].filter(Boolean).join(' → ') || '시각·장소 없음';
    }
    function legMetaLine(l) {
      const out = [];
      if (l.cat) out.push(catIco(l.cat) + ' ' + l.cat);
      if (l.booking) out.push('예약번호 ' + l.booking);
      if (l.memo) out.push(l.memo);
      return out.join(' · ');
    }
    function refreshMultiSel() {
      if (!multiBox) return;
      const n = multiSel.filter(Boolean).length;
      multiBox.querySelectorAll('.tk-mleg').forEach((el) => {
        const i = Number(el.getAttribute('data-i'));
        const on = !!multiSel[i];
        el.classList.toggle('on', on);
        const c = el.querySelector('.tk-mleg-check');
        if (c) { c.setAttribute('aria-checked', on ? 'true' : 'false'); c.textContent = on ? '✓' : ''; }
      });
      const saveBtn = multiBox.querySelector('#tkSaveAll');
      if (saveBtn) {
        saveBtn.disabled = n === 0;
        saveBtn.textContent = n === multiLegs.length ? ('모두 저장하기 (' + n + '건)') : ('선택한 ' + n + '건 저장하기');
      }
    }
    function paintMulti() {
      if (!multiBox) return;
      const commonBk = multiLegs.length && multiLegs.every((l) => l.booking && l.booking === multiLegs[0].booking) ? multiLegs[0].booking : '';
      multiBox.hidden = false;
      multiBox.innerHTML =
        '<div class="tk-multi-head"><b>📋 구간 ' + multiLegs.length + '개를 찾았어요</b>' +
          '<span>저장할 구간을 고르고 [모두 저장하기]를 눌러 주세요' + (commonBk ? ' · 공통 예약번호 ' + esc(commonBk) : '') + '</span></div>' +
        '<div class="tk-mlegs">' + multiLegs.map((l, i) => {
          const k = kindOf(l.kind);
          const meta = legMetaLine(l);
          return '<div class="tk-mleg on" data-i="' + i + '">' +
              '<button class="tk-mleg-check" type="button" data-sel="' + i + '" role="checkbox" aria-checked="true" aria-label="' + esc(k.label + ' ' + (l.code || '') + ' 구간 선택') + '">✓</button>' +
              '<div class="tk-mleg-body">' +
                '<div class="tk-mleg-top"><span class="tk-mleg-kind k-' + esc(l.kind) + '">' + k.ico + ' ' + esc(k.label) + '</span>' +
                  '<b>' + esc(l.code || '편명·차편 없음') + '</b>' +
                  (l.date ? '<span class="tk-mleg-date">' + esc(l.date) + '</span>' : '') + '</div>' +
                '<div class="tk-mleg-route">' + esc(legRouteLine(l)) + '</div>' +
                (meta ? '<div class="tk-mleg-meta">' + esc(meta) + '</div>' : '') +
              '</div>' +
              '<button class="tk-mleg-fill" type="button" data-fill="' + i + '">✎ 폼에 채우기</button>' +
            '</div>';
        }).join('') + '</div>' +
        '<div class="tk-multi-foot"><button class="btn primary" type="button" id="tkSaveAll">모두 저장하기 (' + multiLegs.length + '건)</button></div>';
      refreshMultiSel();
    }
    function saveAllMulti() {
      const chosen = multiLegs.filter((_, i) => multiSel[i]);
      if (!chosen.length) { FT.UI.toast('저장할 구간을 하나 이상 골라 주세요'); return; }
      chosen.forEach((l) => {
        S.addTicket(t, {
          kind: l.kind, cat: l.cat, code: l.code, date: l.date || '',
          depTime: l.depTime || '', arrTime: l.arrTime || '', from: l.from || '', to: l.to || '',
          booking: l.booking || '', checkinUrl: '', memo: l.memo || ''
        });
      });
      if (activeMgr) activeMgr.render();
      sh.close();
      FT.UI.toast('항공·교통 ' + chosen.length + '건을 추가했어요 · 일정에 출발·도착 줄을 넣었어요');
    }
    function fillOneFromLeg(l) {
      fillFields(l);
      if (multiBox) multiBox.hidden = true;
      const note = $('#tkAiNote');
      if (note) { note.hidden = false; note.className = 'note-box ok'; note.innerHTML = '✎ 「' + esc(kindOf(l.kind).label + ' ' + (l.code || '')) + '」 구간을 아래 칸에 채웠어요. 고친 뒤 저장해 주세요.'; }
      FT.UI.toast('구간을 폼에 채웠어요');
    }
    if (multiBox) {
      multiBox.addEventListener('click', (e) => {
        if (e.target.closest('#tkSaveAll')) { saveAllMulti(); return; }
        const fb = e.target.closest('[data-fill]');
        if (fb) { const i = Number(fb.getAttribute('data-fill')); if (multiLegs[i]) fillOneFromLeg(multiLegs[i]); return; }
        const card = e.target.closest('.tk-mleg');
        if (!card) return;
        const i = Number(card.getAttribute('data-i'));
        if (i >= 0 && i < multiSel.length) { multiSel[i] = !multiSel[i]; refreshMultiSel(); }
      });
    }
    async function captureFill() {
      const note = $('#tkAiNote');
      const showNote = (cls, html) => { if (!note) return; note.hidden = false; note.className = 'note-box ' + cls; note.innerHTML = html; };
      if (!FT.AI || !FT.AI.extractTicket) { showNote('warn', 'AI 기능을 불러오지 못했어요. 아래 칸에 직접 적어 주세요.'); return; }
      if (!FT.AI.hasKey()) {
        showNote('warn', '<b>Gemini API 키가 없어요.</b> 설정(⚙️) → 🔑 Gemini API 키에 키를 넣으면 항공·기차·버스 예약 캡처를 자동으로 읽어 드려요. 지금은 아래 칸에 직접 적어 주세요.');
        FT.UI.toast('설정(⚙️)에서 Gemini API 키를 먼저 넣어 주세요');
        return;
      }
      const files = await FT.UI.pickFiles({ accept: 'image/*', multiple: false });
      if (!files.length) return;
      const file = files[0];
      let thumb = null;
      try { thumb = await FT.Photos.makeThumb(file, 800, 0.72); } catch (e) { thumb = null; }
      const started = Date.now();
      const ctrl = new AbortController();
      let done = false, cancelled = false, userClosed = false;
      const wait = FT.UI.openSheet({
        kicker: '📷 예약 캡처 분석',
        title: '예약 캡처에서 정보를 읽고 있어요',
        body: (thumb ? '<div class="ai-wait-thumb"><img src="' + esc(thumb.dataUrl) + '" alt="올린 예약 캡처"></div>' : '') +
          '<div class="ai-wait"><div class="ai-spin" aria-hidden="true"></div>' +
          '<div class="ai-wait-main"><b>분석 중… <span id="tkCapSec">0</span>초</b><span id="tkCapPhase">이미지를 가볍게 줄이는 중…</span></div></div>' +
          '<div class="ai-model" id="tkCapModel">모델: ' + esc(FT.AI.currentModel ? FT.AI.currentModel() : '') + '</div>' +
          '<div class="note-box">예약 캡처 1장만 Gemini로 읽어요 · 가족 사진은 올리지 마세요.</div>' +
          '<div class="sheet-foot"><button class="btn ghost" type="button" id="tkCapCancel">취소하고 직접 입력</button></div>',
        onClose: () => { if (!done) { userClosed = true; try { ctrl.abort(); } catch (e) { /* ignore */ } } }
      });
      const tick = setInterval(() => {
        const el = wait.body.querySelector('#tkCapSec');
        if (el) el.textContent = String(Math.floor((Date.now() - started) / 1000));
      }, 250);
      wait.body.querySelector('#tkCapCancel').addEventListener('click', () => {
        if (done) return;
        cancelled = true; done = true;
        try { ctrl.abort(); } catch (e) { /* ignore */ }
        clearInterval(tick);
        wait.close();
        showNote('warn', '분석을 취소했어요. 아래 칸에 직접 적어 주세요.');
        FT.UI.toast('분석을 취소했어요 — 직접 적어 주세요');
      });
      let r = null, err = null;
      try {
        const img = await FT.AI.shrinkImage(file);
        if (cancelled || userClosed) throw Object.assign(new Error('cancelled'), { code: 'CANCELLED' });
        r = await FT.AI.extractTicket({
          dataUrl: img.dataUrl, signal: ctrl.signal,
          onProgress: (p) => {
            const ph = wait.body.querySelector('#tkCapPhase'); if (ph && p && p.message) ph.textContent = p.message;
            const md = wait.body.querySelector('#tkCapModel'); if (md && p && p.model) md.textContent = '모델: ' + p.model;
          }
        });
      } catch (e) { err = e; }
      clearInterval(tick);
      if (cancelled || userClosed || done) return;
      done = true;
      wait.close();
      if (!r) { showNote('err', tkErrText(err)); return; }
      // v1.2.5 — extractTicket 은 구간 배열을 돌려준다 (예전 단일 객체 응답도 [single] 로 감싸 호환)
      const legs = Array.isArray(r) ? r : (r && Array.isArray(r.legs) ? r.legs : (r && (r.code || r.from || r.to || r.depTime) ? [r] : []));
      if (!legs.length) { showNote('warn', '캡처에서 읽은 내용이 없어요. 아래 칸에 직접 적어 주세요.'); return; }
      if (legs.length >= 2) {
        multiLegs = legs.map((l) => Object.assign({}, l));
        multiSel = multiLegs.map(() => true);
        paintMulti();
        const bk = multiLegs[0].booking || '';
        showNote('ok', '✅ 캡처에서 구간 ' + legs.length + '개를 찾았어요. 저장할 구간을 고르고 [모두 저장하기]를 눌러 주세요' + (bk ? ' · 공통 예약번호 ' + esc(bk) : ''));
        FT.UI.toast('예약 캡처에서 ' + legs.length + '개 구간을 찾았어요');
        return;
      }
      if (multiBox) multiBox.hidden = true;
      const filled = fillFields(legs[0]);
      if (!filled.length) { showNote('warn', '캡처에서 읽은 내용이 없어요. 아래 칸에 직접 적어 주세요.'); return; }
      showNote('ok', '✅ 캡처에서 ' + esc(filled.join(' · ')) + ' 칸을 채웠어요. 맞는지 확인하고 저장해 주세요.');
      FT.UI.toast('캡처를 읽었어요 · 맞는지 확인하고 저장해 주세요');
    }
    const capBtn = $('#tkCapture');
    if (capBtn) capBtn.addEventListener('click', () => { captureFill(); });
    function collect() {
      const dep = normalizeTime($('#tkDep').value);
      const arr = normalizeTime($('#tkArr').value);
      if (dep === null) { FT.UI.toast('출발 시각은 845 · 14 처럼 숫자만 넣어도 돼요'); return null; }
      if (arr === null) { FT.UI.toast('도착 시각은 1105 · 15 처럼 숫자만 넣어도 돼요'); return null; }
      const code = $('#tkCode').value.trim(), from = $('#tkFrom').value.trim(), to = $('#tkTo').value.trim();
      if (!code && !from && !to) { FT.UI.toast('편명·차편이나 출발지·도착지를 하나는 넣어 주세요'); return null; }
      return {
        kind: kind, cat: $('#tkCat').value, code: code, depTime: dep || '', arrTime: arr || '',
        from: from, to: to, booking: $('#tkBooking').value.trim(),
        checkinUrl: $('#tkUrl').value.trim(), memo: $('#tkMemo').value.trim()
      };
    }
    function save(closeAfter) {
      const data = collect();
      if (!data) return;
      if (editing) {
        S.updateTicket(t, tk.id, data);
        sh.close();
        if (activeMgr) activeMgr.render();
        FT.UI.toast('항공·교통을 고쳤어요 · 일정의 출발·도착 줄도 맞췄어요');
        return;
      }
      const added = S.addTicket(t, data);
      const linked = (added && t.itinerary) ? t.itinerary.filter((x) => x && x.ticketId === added.id).length : 0;
      if (closeAfter) {
        sh.close();
        if (activeMgr) activeMgr.render();
        FT.UI.toast(linked ? '항공·교통을 추가했어요 · 일정에 출발·도착 ' + linked + '줄을 넣었어요' : '항공·교통을 추가했어요 (출발지·도착지를 넣으면 일정에도 들어가요)');
      } else {
        // 계속 추가 — 어느 쪽·구분은 그대로 두고 글자 칸만 비운다
        ['#tkCode', '#tkDep', '#tkArr', '#tkFrom', '#tkTo', '#tkBooking', '#tkUrl', '#tkMemo'].forEach((s) => { const el = $(s); if (el) el.value = ''; });
        if (activeMgr) activeMgr.render();
        FT.UI.toast(linked ? '추가했어요! 일정에 출발·도착 ' + linked + '줄을 넣었어요' : '추가했어요!');
        try { $('#tkCode').focus(); } catch (e) { /* ignore */ }
      }
    }
    $('#tkSave').addEventListener('click', () => save(true));
    if (!editing) $('#tkSaveMore').addEventListener('click', () => save(false));
    if (editing) {
      $('#tkDel').addEventListener('click', async () => {
        const linkedN = (t.itinerary || []).filter((it) => it && it.ticketId === tk.id).length;
        const ok = await FT.UI.confirm({
          title: '항공·교통을 지울까요?',
          message: '「' + esc(kindOf(tk.kind).label + ' · ' + (tk.code || routeText(tk))) + '」 기록을 지워요.' + (linkedN ? ' 일정표에 자동으로 들어간 출발·도착 ' + linkedN + '줄도 함께 지워져요.' : ''),
          okLabel: '지우기', danger: true
        });
        if (!ok) return;
        S.deleteTicket(t, tk.id);
        sh.close();
        if (activeMgr) activeMgr.render();
        FT.UI.toast(linkedN ? '항공·교통과 출발·도착 일정 ' + linkedN + '줄을 지웠어요' : '항공·교통을 지웠어요');
      });
    }
    return sh;
  }

  Object.assign(FT.Actions = FT.Actions || {}, {
    'open-tickets': function () { openManager(); }
  });

  FT.Tickets = {
    openManager: openManager, openForm: openForm,
    KINDS: KINDS, CATS: CATS, kindOf: kindOf, catIco: catIco, safeUrl: safeUrl,
    sortedTickets: sortedTickets, timeRange: timeRange, routeText: routeText, normalizeTime: normalizeTime
  };
})(window.FT = window.FT || {});
