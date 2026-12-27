/* ============================================================
   parser.js — 일정 한 번에 붙여 넣기 (AI 없이 순수 규칙 파서)

   · 날짜 : 1/5 · 1월 5일 · 1.5 · 2027-01-05 · 1/5(화)
   · 시간 : 11:5 → 11:05 · 2시 / 오후 2시 / 2시 반 → 14:00 / 14:30
            (시간이 줄 앞이든 뒤든 상관없음)
   · 나머지 글자는 장소 이름, | 또는 - 뒤는 메모
   ============================================================ */
(function (FT) {
  'use strict';

  const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
  const pad2 = (n) => String(n).padStart(2, '0');

  function isoOf(y, m, d) {
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
    return y + '-' + pad2(m) + '-' + pad2(d);
  }

  function parseIso(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
    if (!m) return null;
    const dt = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return isNaN(dt.getTime()) ? null : dt;
  }
  function weekday(dateStr) {
    const dt = parseIso(dateStr);
    return dt ? WEEK[dt.getUTCDay()] : '';
  }
  function addDays(dateStr, n) {
    const dt = parseIso(dateStr);
    if (!dt) return dateStr;
    dt.setUTCDate(dt.getUTCDate() + n);
    return isoOf(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
  }

  /** 여행 날짜(들)를 보고 가장 그럴듯한 연도를 골라 YYYY-MM-DD 로 */
  function resolveDate(month, day, yearHint, tripDays) {
    const days = (tripDays || []).map(parseIso).filter(Boolean).sort((a, b) => a - b);
    if (yearHint) {
      const iso = isoOf(yearHint, month, day);
      return iso ? { date: iso, exactYear: true } : null;
    }
    const candidates = new Set();
    if (days.length) {
      candidates.add(days[0].getUTCFullYear());
      candidates.add(days[days.length - 1].getUTCFullYear());
      candidates.add(days[0].getUTCFullYear() - 1);
      candidates.add(days[days.length - 1].getUTCFullYear() + 1);
    } else {
      candidates.add(new Date().getFullYear());
    }
    let best = null;
    const first = days.length ? days[0].getTime() : null;
    const last = days.length ? days[days.length - 1].getTime() : null;
    candidates.forEach((y) => {
      const iso = isoOf(y, month, day);
      if (!iso) return;
      const t = parseIso(iso).getTime();
      let score;
      if (first != null && t >= first && t <= last) score = 0;                   // 여행 기간 안이면 최우선
      else if (first != null) score = Math.min(Math.abs(t - first), Math.abs(t - last));
      else score = 0;
      if (!best || score < best.score) best = { date: iso, score: score };
    });
    return best ? { date: best.date, exactYear: false } : null;
  }

  const DATE_PATTERNS = [
    // 2027-01-05 / 2027.1.5 / 2027/1/5  (뒤에 (화) 나 화요일이 붙을 수 있음)
    { re: /(?:^|\s)(\d{4})\s*[.\-\/]\s*(\d{1,2})\s*[.\-\/]\s*(\d{1,2})(?:\s*(?:\(\s*([월화수목금토일])\s*\)|([월화수목금토일])요일))?/, y: 1, mo: 2, d: 3 },
    // 1월 5일
    { re: /(?:^|\s)(\d{1,2})\s*월\s*(\d{1,2})\s*일(?:\s*(?:\(\s*([월화수목금토일])\s*\)|([월화수목금토일])요일))?/, mo: 1, d: 2 },
    // 1/5 · 1.5  (뒤에 (화) · 화요일 · 혼자 있는 '화' 토큰)
    { re: /(?:^|\s)(\d{1,2})\s*[\/.]\s*(\d{1,2})(?:\s*(?:\(\s*([월화수목금토일])\s*\)|([월화수목금토일])요일|([월화수목금토일])(?=\s|$)))?/, mo: 1, d: 2 }
  ];

  function takeDate(line, tripDays) {
    for (let i = 0; i < DATE_PATTERNS.length; i++) {
      const p = DATE_PATTERNS[i];
      const m = p.re.exec(line);
      if (!m) continue;
      const mo = parseInt(m[p.mo], 10);
      const d = parseInt(m[p.d], 10);
      if (!(mo >= 1 && mo <= 12 && d >= 1 && d <= 31)) continue;
      const yearHint = p.y ? parseInt(m[p.y], 10) : 0;
      const resolved = resolveDate(mo, d, yearHint, tripDays);
      if (!resolved) continue;
      const rest = (line.slice(0, m.index) + ' ' + line.slice(m.index + m[0].length)).trim();
      return { date: resolved.date, rest: rest, exactYear: resolved.exactYear, raw: m[0].trim() };
    }
    return null;
  }

  /** 시간 토큰 하나 찾기 — 줄 어디에 있든 */
  function takeTime(text) {
    // 1) 11:5 · 14:00 · 오후 2:30
    let m = /(오전|오후|아침|점심|낮|저녁|밤)?\s*(\d{1,2})\s*:\s*(\d{1,2})/.exec(text);
    if (m) {
      let h = parseInt(m[2], 10);
      const mi = parseInt(m[3], 10);
      if (h > 23 || mi > 59) { /* 잘못된 시간은 시(時) 패턴으로 넘김 */ }
      else {
        const pre = m[1] || '';
        if ((pre === '오후' || pre === '저녁' || pre === '밤' || pre === '낮') && h < 12) h += 12;
        if ((pre === '오전' || pre === '아침') && h === 12) h = 0;
        return { time: pad2(h) + ':' + pad2(mi), rest: (text.slice(0, m.index) + ' ' + text.slice(m.index + m[0].length)).trim(), raw: m[0].trim() };
      }
    }
    // 2) 2시 · 2시 30분 · 2시 반 · 오후 2시 반
    m = /(오전|오후|아침|점심|낮|저녁|밤)?\s*(\d{1,2})\s*시(?:\s*(\d{1,2})\s*분|\s*(반))?/.exec(text);
    if (m) {
      let h = parseInt(m[2], 10);
      const mi = m[3] ? parseInt(m[3], 10) : (m[4] ? 30 : 0);
      if (h > 24 || mi > 59) return null;
      const pre = m[1] || '';
      if (pre) {
        if (pre === '오전' || pre === '아침') { if (h === 12) h = 0; }
        else if (pre === '오후' || pre === '점심' || pre === '낮' || pre === '저녁' || pre === '밤') { if (h < 12) h += 12; }
      } else if (h >= 1 && h <= 6) {
        h += 12; // '2시'처럼 오전·오후 없이 1~6시면 오후로 (미리보기에서 고칠 수 있어요)
      }
      if (h >= 24) h -= 24;
      return { time: pad2(h) + ':' + pad2(mi), rest: (text.slice(0, m.index) + ' ' + text.slice(m.index + m[0].length)).trim(), raw: m[0].trim() };
    }
    return null;
  }

  function cleanSpaces(s) {
    return String(s || '')
      .replace(/^[\s,;:·•]+/, '')
      .replace(/[\s,;:·•]+$/, '')
      .replace(/[ \t]+/g, ' ')
      .trim();
  }

  function splitPlaceMemo(rest) {
    let s = cleanSpaces(rest);
    if (!s) return { place: '', memo: '' };
    let idx = -1;
    // | 우선
    const bar = s.indexOf('|');
    if (bar >= 0) idx = bar;
    else {
      // ' - ' · ' – ' · ' — ' · 또는 붙어 있는 '-'
      const m = /\s+[-–—]\s+|\s*[-–—]\s*/.exec(s);
      if (m && m.index > 0) idx = m.index;
    }
    if (idx >= 0) {
      const left = cleanSpaces(s.slice(0, idx).replace(/[-–—]\s*$/, ''));
      const right = cleanSpaces(s.slice(idx + 1).replace(/^[-–—]\s*/, ''));
      return { place: left, memo: right };
    }
    return { place: s, memo: '' };
  }

  function isHeaderJunk(s) {
    const t = cleanSpaces(s);
    return !t || /^[\(\[\{（【]*\s*(일정|여행|날짜)?\s*[\)\]\}）】]*$/.test(t);
  }

  /**
   * @param {string} text 붙여 넣은 글 전체
   * @param {{days:string[], defaultDate?:string}} opts 여행 날짜 목록(ISO)
   * @returns {{rows:Array, notes:string[]}}
   */
  function parseSchedule(text, opts) {
    const tripDays = (opts && opts.days) || [];
    const defaultDate = (opts && opts.defaultDate) || tripDays[0] || new Date().toISOString().slice(0, 10);
    const notes = [];
    const rows = [];
    let curDate = defaultDate;
    let dateSeen = false;
    const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');

    lines.forEach((rawLine, lineIdx) => {
      let line = rawLine.trim();
      if (!line) return;
      // 줄 앞의 목록 기호(• · * - – —) 제거
      line = line.replace(/^[\s•·*\-–—]+/, '').trim();
      if (!line) return;

      // 날짜 토큰 (한 줄에 하나)
      const dres = takeDate(line, tripDays);
      if (dres) {
        curDate = dres.date;
        dateSeen = true;
        line = dres.rest;
        if (!line || isHeaderJunk(line)) return; // 날짜만 있는 머리줄
      }

      // 시간 토큰 (앞이든 뒤든)
      const tres = takeTime(line);
      let time = '';
      if (tres) {
        time = tres.time;
        line = tres.rest;
      }

      const pm = splitPlaceMemo(line);
      let place = pm.place;
      let memo = pm.memo;
      if (!place && memo) { place = memo; memo = ''; }
      place = cleanSpaces(place).replace(/^[\-–—·•:]+|[\-–—·•:]+$/g, '').trim();
      memo = cleanSpaces(memo);
      if (!place) return; // 아무것도 없는 줄

      const row = { date: curDate, time: time, place: place, memo: memo, notes: [] };
      if (!tres) row.notes.push('시간을 못 찾았어요');
      if (!dateSeen) row.notes.push('날짜가 없어서 ' + defaultDate.slice(5).replace('-', '/') + '로 넣었어요');
      rows.push(row);
    });

    if (!rows.length) notes.push('읽을 수 있는 일정이 없었어요. 예: "나리타 11:5" · "2시 체크인"');
    return { rows: rows, notes: notes };
  }

  FT.Parser = {
    parseSchedule: parseSchedule,
    takeTime: takeTime,
    takeDate: takeDate,
    splitPlaceMemo: splitPlaceMemo,
    weekday: weekday,
    addDays: addDays,
    isoOf: isoOf,
    parseIso: parseIso
  };
})(window.FT = window.FT || {});
