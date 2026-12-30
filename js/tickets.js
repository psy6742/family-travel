/* ============================================================
   tickets.js — 🎫 항공·교통 관리 (v1.2.3)
   · 어른 폰 상단 헤더 ⚙️ 왼쪽 🎫 버튼 → 항공·교통 관리 시트
   · [+ 항공·교통 추가] → 항공·교통 추가/수정 모달
     (가는 편 · 오는 편 · 경유·이동 칩 / 구분 / 편명·차편 / 출발 시각 / 도착 시각 /
      출발지→도착지 / 예약번호 / 모바일 체크인 링크 / 메모)
   · 목록에서 고치기 · 삭제(확인) · 모바일 체크인 링크 열기
   · 데이터는 여행 state(t.tickets) 안 → 드라이브 백업·항목(id)별 자동 합치기와 그대로 호환
   · 사진·AI 와 무관 (이 파일에는 AI 호출이 한 줄도 없다)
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
        const ok = await FT.UI.confirm({
          title: '항공·교통을 지울까요?',
          message: '「' + esc(kindOf(tk.kind).label + ' · ' + (tk.code || routeText(tk))) + '」 기록을 지워요.',
          okLabel: '지우기', danger: true
        });
        if (!ok) return;
        S.deleteTicket(cur, id);
        ctx.render();
        FT.UI.toast('항공·교통을 지웠어요');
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
        FT.UI.toast('항공·교통을 고쳤어요');
        return;
      }
      S.addTicket(t, data);
      if (closeAfter) {
        sh.close();
        if (activeMgr) activeMgr.render();
        FT.UI.toast('항공·교통을 추가했어요');
      } else {
        // 계속 추가 — 어느 쪽·구분은 그대로 두고 글자 칸만 비운다
        ['#tkCode', '#tkDep', '#tkArr', '#tkFrom', '#tkTo', '#tkBooking', '#tkUrl', '#tkMemo'].forEach((s) => { const el = $(s); if (el) el.value = ''; });
        if (activeMgr) activeMgr.render();
        FT.UI.toast('추가했어요!');
        try { $('#tkCode').focus(); } catch (e) { /* ignore */ }
      }
    }
    $('#tkSave').addEventListener('click', () => save(true));
    if (!editing) $('#tkSaveMore').addEventListener('click', () => save(false));
    if (editing) {
      $('#tkDel').addEventListener('click', async () => {
        const ok = await FT.UI.confirm({
          title: '항공·교통을 지울까요?',
          message: '「' + esc(kindOf(tk.kind).label + ' · ' + (tk.code || routeText(tk))) + '」 기록을 지워요.',
          okLabel: '지우기', danger: true
        });
        if (!ok) return;
        S.deleteTicket(t, tk.id);
        sh.close();
        if (activeMgr) activeMgr.render();
        FT.UI.toast('항공·교통을 지웠어요');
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
