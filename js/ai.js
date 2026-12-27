/* ============================================================
   ai.js — 사용자가 직접 누르는 두 버튼에서만 쓰는 Gemini 호출

     ① 📷 쇼핑 캡쳐 올리기 (Gemini 분석 → extractShopping)
     ② 📷 영수증 인식 (Gemini → parseReceipt)

   · 가족 여행 사진은 이 파일을 절대 거치지 않는다 (호출 경로 없음)
   · 사용자가 그 자리에서 고른 이미지 1장만, 버튼을 누른 그 순간에 보낸다
   · API 키는 이 기기의 localStorage 에만 있고, 저장된 사진·원본은 보내지 않는다
   · v1.1 — 20초 타임아웃(AbortController) · 404 모델 폴백(목록 조회 10초 타임아웃)
            · 1280px / JPEG 0.78 이하로 가볍게 줄여 전송 · JSON 응답 견고 파싱
            · 진행 상태 콜백(onProgress) · 취소(signal) 지원
   ============================================================ */
(function (FT) {
  'use strict';

  const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models/';
  const LIST_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000&key=';
  // v1.0.2 — 기본 모델을 gemini-3.8-flash 로. 이름이 또 바뀌어 404 가 돌아오면
  // v1beta/models 목록에서 generateContent 를 지원하는 최신 flash 모델을 찾아 1회 재시도한다.
  const PRIMARY_MODEL = 'gemini-3.8-flash';
  const REQUEST_TIMEOUT_MS = 20000;   // 본문 요청: 20초
  const LIST_TIMEOUT_MS = 10000;      // 모델 목록 조회: 10초
  const IMG_MAX_DIM = 1280;           // 보내는 이미지 긴 변 최대 1280px
  const IMG_QUALITY = 0.78;           // JPEG 품질 0.78 이하
  const KNOWN_CURRENCIES = ['KRW', 'JPY', 'USD', 'EUR', 'CNY', 'TWD', 'THB', 'VND', 'HKD', 'SGD', 'GBP', 'AUD', 'PHP'];
  let resolvedModel = null;

  function apiKey() {
    const s = FT.Store.getSettings();
    return String((s && s.geminiKey) || '').trim();
  }
  function hasKey() { return !!apiKey(); }

  function mkErr(message, code, status, detail) {
    const e = new Error(message);
    e.code = code || '';
    if (status !== undefined && status !== null) e.status = status;
    if (detail !== undefined) e.detail = detail;
    return e;
  }

  function timeoutErr() {
    return mkErr('Gemini 응답이 20초 안에 오지 않아요. 다시 해 보거나 직접 적어 저장해 주세요.', 'TIMEOUT', 0);
  }
  function cancelErr() {
    return mkErr('분석을 취소했어요.', 'CANCELLED', 0);
  }

  function friendly(status, detail) {
    const d = String(detail || '');
    if (status === 400 && /API key not valid|API_KEY_INVALID|API key expired/i.test(d)) return 'Gemini API 키가 맞지 않아요. 설정(⚙️)에서 다시 확인해 주세요.';
    if (status === 403) return 'Gemini API 키 권한을 확인해 주세요 (Google AI Studio에서 키·API 사용 설정).';
    if (status === 429) return 'Gemini 무료 한도를 잠시 넘었어요. 조금 뒤 다시 해 보세요.';
    if (status === 0) return '인터넷에 연결하지 못했어요. 연결을 확인해 주세요.';
    if (status === 404) return '지금 쓸 수 있는 Gemini 모델을 찾지 못했어요.';
    return 'Gemini가 답하지 못했어요' + (status ? ' (' + status + ')' : '') + (d ? ' — ' + d.slice(0, 120) : '');
  }

  function isModelGone(e) {
    if (!e) return false;
    if (e.status === 404) return true;
    return e.status === 400 && /is no longer available|not found|not supported|unsupported/i.test(e.message || '');
  }

  function modelVersion(name) {
    const m = /gemini-(\d+(?:\.\d+)?)/i.exec(name || '');
    return m ? parseFloat(m[1]) : 0;
  }

  /* ---------------------------------------------------------- 20초 타임아웃 + 취소 지원 fetch
     · 실제 fetch 는 AbortController 로 끊고
     · fetch 가 abort 를 무시하는 환경(또는 테스트 mock)에서도 Promise.race 로 확실히 20초에 끝낸다 */
  async function fetchWithTimeout(url, opts, timeoutMs, signal, timeoutFactory) {
    const ctrl = new AbortController();
    let reason = '';
    const onExt = () => { reason = 'cancel'; try { ctrl.abort(); } catch (e) { /* ignore */ } };
    if (signal) {
      if (signal.aborted) throw cancelErr();
      signal.addEventListener('abort', onExt, { once: true });
    }
    let timer = null;
    let timerReject = null;
    const timeoutP = new Promise((_, rej) => {
      timerReject = rej;
      timer = setTimeout(() => {
        reason = 'timeout';
        try { ctrl.abort(); } catch (e) { /* ignore */ }
        rej(timeoutFactory());
      }, timeoutMs);
    });
    let cancelP = new Promise(() => {});
    if (signal) {
      cancelP = new Promise((_, rej) => {
        signal.addEventListener('abort', () => rej(cancelErr()), { once: true });
      });
    }
    const work = (async () => {
      try {
        return await fetch(url, Object.assign({}, opts || {}, { signal: ctrl.signal }));
      } catch (e) {
        if (reason === 'cancel') throw cancelErr();
        if (reason === 'timeout') throw timeoutFactory();
        throw mkErr(friendly(0, e && e.message), 'NETWORK', 0, e && e.message);
      }
    })();
    try {
      return await Promise.race([work, timeoutP, cancelP]);
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onExt);
      void timerReject;
    }
  }

  async function callOnce(model, key, parts, schema, opts) {
    const o = opts || {};
    const signal = o.signal;
    const res = await fetchWithTimeout(ENDPOINT + model + ':generateContent?key=' + encodeURIComponent(key), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: parts }],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json',
          responseSchema: schema
        }
      })
    }, REQUEST_TIMEOUT_MS, signal, timeoutErr);

    const raw = await res.text().catch((e) => {
      if (signal && signal.aborted) throw cancelErr();
      throw mkErr(friendly(0, e && e.message), 'NETWORK', 0);
    });
    let data = null;
    try { data = JSON.parse(raw); } catch (e) { data = null; }
    if (!res.ok) {
      const detail = data && data.error ? data.error.message : raw;
      throw mkErr(friendly(res.status, detail), 'HTTP', res.status, detail);
    }
    if (data && data.error) {
      throw mkErr(friendly(Number(data.error.code) || 500, data.error.message), 'HTTP', Number(data.error.code) || 500, data.error.message);
    }
    if (data && data.promptFeedback && data.promptFeedback.blockReason) {
      throw mkErr('Gemini가 이 이미지를 읽지 않았어요 (' + data.promptFeedback.blockReason + '). 직접 적어 저장해 주세요.', 'BLOCKED', 200);
    }
    const cand = data && data.candidates && data.candidates[0];
    const text = cand && cand.content && cand.content.parts ? cand.content.parts.map((p) => p.text || '').join('') : '';
    return text || '';
  }

  async function findFallbackModel(key, exclude, opts) {
    const o = opts || {};
    try {
      const res = await fetchWithTimeout(LIST_ENDPOINT + encodeURIComponent(key), { method: 'GET' },
        LIST_TIMEOUT_MS, o.signal, () => mkErr('모델 목록을 10초 안에 불러오지 못했어요.', 'LIST_TIMEOUT', 0));
      if (!res.ok) return '';
      const data = await res.json();
      const list = (data && data.models) || [];
      const cands = list.filter((m) => {
        if (!m || !m.name) return false;
        if (Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.indexOf('generateContent') < 0) return false;
        const n = String(m.name).toLowerCase();
        if (!/flash/.test(n)) return false;
        if (/embedding|tts|image|audio|live|veo|imagen/.test(n)) return false;
        return true;
      }).map((m) => {
        const id = String(m.name).replace(/^models\//, '');
        return { id: id, v: modelVersion(id), lite: /lite/i.test(id) ? 1 : 0, preview: /preview|exp/i.test(id) ? 1 : 0 };
      }).filter((x) => x.id && x.id !== exclude);
      cands.sort((a, b) => (b.v - a.v) || (a.lite - b.lite) || (a.preview - b.preview));
      return cands.length ? cands[0].id : '';
    } catch (e) {
      if (e && e.code === 'CANCELLED') throw e;
      return '';
    }
  }

  function emitProgress(opts, startedAt, patch) {
    if (!opts || typeof opts.onProgress !== 'function') return;
    try {
      opts.onProgress(Object.assign({ elapsedMs: Date.now() - startedAt }, patch || {}));
    } catch (e) { /* 콜백 오류가 분석을 막지 않게 */ }
  }

  async function callGemini(parts, schema, opts) {
    const o = opts || {};
    const started = o.startedAt || Date.now();
    const key = apiKey();
    if (!key) throw mkErr('먼저 설정(⚙️)에서 Gemini API 키를 넣어 주세요.', 'NO_KEY', 400);
    const first = resolvedModel || PRIMARY_MODEL;
    try {
      emitProgress(o, started, { phase: 'request', message: 'Gemini가 이미지를 읽고 있어요…' });
      const text = await callOnce(first, key, parts, schema, o);
      emitProgress(o, started, { phase: 'parse', message: '읽은 내용을 정리하는 중…' });
      return extractJson(text);
    } catch (e) {
      if (e && e.code === 'CANCELLED') throw e;
      if (!isModelGone(e)) throw e;
      emitProgress(o, started, { phase: 'fallback', message: '다른 Gemini 모델로 다시 시도하는 중…' });
      const alt = await findFallbackModel(key, first, o);
      if (!alt) throw e;
      resolvedModel = alt;
      emitProgress(o, started, { phase: 'retry', message: '다른 Gemini 모델로 다시 읽고 있어요…' });
      const text = await callOnce(alt, key, parts, schema, o);
      emitProgress(o, started, { phase: 'parse', message: '읽은 내용을 정리하는 중…' });
      return extractJson(text);
    }
  }

  /* ---------------------------------------------------------- 견고한 JSON 추출
     코드펜스(```json … ```)·앞뒤 설명 글·여러 개 중 첫 번째 객체·끝 쉼표까지 처리 */
  function tryParse(text) {
    try { return { ok: true, val: JSON.parse(text) }; } catch (e) { /* fallthrough */ }
    try { return { ok: true, val: JSON.parse(String(text).replace(/,\s*([}\]])/g, '$1')) }; } catch (e2) { return { ok: false }; }
  }
  function scanFirstObject(text) {
    const s = String(text || '');
    for (let start = s.indexOf('{'); start >= 0; start = s.indexOf('{', start + 1)) {
      let depth = 0, inStr = false, esc = false;
      for (let i = start; i < s.length; i++) {
        const ch = s[i];
        if (inStr) {
          if (esc) { esc = false; continue; }
          if (ch === '\\') { esc = true; continue; }
          if (ch === '"') inStr = false;
          continue;
        }
        if (ch === '"') { inStr = true; continue; }
        if (ch === '{') depth++;
        else if (ch === '}') {
          depth--;
          if (depth === 0) {
            const r = tryParse(s.slice(start, i + 1));
            if (r.ok && r.val && typeof r.val === 'object') return r.val;
            break;
          }
        }
      }
    }
    return null;
  }
  function extractJson(text) {
    const t = String(text || '').trim();
    if (!t) throw mkErr('Gemini가 빈 답을 보냈어요. 다시 한 번 해 보세요.', 'PARSE', 200);
    // 1) 그대로 JSON
    const direct = tryParse(t);
    if (direct.ok && direct.val && typeof direct.val === 'object') return direct.val;
    // 2) 코드펜스 블록 안쪽
    const fence = /```(?:json|JSON)?\s*([\s\S]*?)```/g;
    let m;
    while ((m = fence.exec(t))) {
      const inner = String(m[1] || '').trim();
      const r = tryParse(inner);
      if (r.ok && r.val && typeof r.val === 'object') return r.val;
      const obj = scanFirstObject(inner);
      if (obj) return obj;
    }
    // 3) 앞뒤에 글이 섞인 경우: 균형 잡힌 첫 번째 객체
    const obj = scanFirstObject(t);
    if (obj) return obj;
    throw mkErr('Gemini의 답을 읽지 못했어요. 다시 한 번 해 보세요.', 'PARSE', 200);
  }

  function splitDataUrl(dataUrl) {
    const s = String(dataUrl || '');
    const i = s.indexOf(',');
    const m = /^data:([^;]+);base64,/.exec(s);
    return { mime: m ? m[1] : 'image/jpeg', base64: i >= 0 ? s.slice(i + 1) : s };
  }
  function kbOfBase64(b64) { return Math.max(1, Math.round(String(b64 || '').length * 3 / 4 / 1024)); }

  /* ---------------------------------------------------------- 이미지 가볍게 줄이기 (1280px · JPEG 0.78 이하) */
  function loadBitmapAny(source) {
    return new Promise((resolve, reject) => {
      if (typeof source === 'string') {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(mkErr('이미지를 열지 못했어요. 다른 캡처로 해 보세요.', 'IMAGE', 0));
        img.src = source;
        return;
      }
      if (typeof createImageBitmap === 'function') {
        createImageBitmap(source, { imageOrientation: 'from-image' }).then(resolve).catch(() => byUrl());
      } else byUrl();
      function byUrl() {
        const url = URL.createObjectURL(source);
        const img = new Image();
        img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
        img.onerror = () => { URL.revokeObjectURL(url); reject(mkErr('이 사진은 열 수 없어요.', 'IMAGE', 0)); };
        img.src = url;
      }
    });
  }

  /** 파일이나 data URL 을 긴 변 1280px · JPEG 품질 0.78 이하 사본으로 만든다 (Gemini 전송 전용) */
  async function shrinkImage(source, opts) {
    const o = opts || {};
    const maxDim = Math.min(Number(o.maxDim) || IMG_MAX_DIM, IMG_MAX_DIM);
    const quality = Math.min(Number(o.quality) || IMG_QUALITY, IMG_QUALITY);
    let bmp;
    try { bmp = await loadBitmapAny(source); }
    catch (e) { if (e instanceof Error) throw e; throw mkErr('이미지를 열지 못했어요.', 'IMAGE', 0); }
    const w0 = bmp.width || bmp.naturalWidth || 0;
    const h0 = bmp.height || bmp.naturalHeight || 0;
    if (!w0 || !h0) throw mkErr('이미지 크기를 읽지 못했어요.', 'IMAGE', 0);
    const scale = Math.min(1, maxDim / Math.max(w0, h0));
    const w = Math.max(1, Math.round(w0 * scale));
    const h = Math.max(1, Math.round(h0 * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFDFB';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bmp, 0, 0, w, h);
    if (bmp.close) { try { bmp.close(); } catch (e) { /* ignore */ } }
    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
    return { dataUrl: dataUrl, mime: 'image/jpeg', base64: base64, w: w, h: h, kb: kbOfBase64(base64), maxDim: maxDim, quality: quality, srcW: w0, srcH: h0 };
  }

  /* ---------------------------------------------------------- ① 쇼핑 캡쳐 분석 → extractShopping */
  function pickStore(raw, stores, hint) {
    const s = String(raw || '').trim();
    const list = Array.isArray(stores) ? stores.filter(Boolean) : [];
    if (!s) return '';
    // 1) 정확히 같은 이름
    for (const name of list) if (String(name).trim() === s) return name;
    // 2) 대소문자·공백 무시하고 같은 이름
    const norm = (x) => String(x || '').toLowerCase().replace(/\s+/g, '');
    for (const name of list) if (norm(name) === norm(s)) return name;
    // 3) 추천 이름 안에 기존 구매처 이름이 들어 있으면 (예: "돈키호테 신주쿠점" → "돈키호테")
    for (const name of list) { if (norm(s).indexOf(norm(name)) >= 0) return name; }
    // 4) 기존 구매처 이름 안에 추천 이름이 들어 있으면
    for (const name of list) { if (norm(name).indexOf(norm(s)) >= 0) return name; }
    return s;
  }
  function normPrice(v) {
    if (v === null || v === undefined || v === '') return null;
    if (typeof v === 'number') return isFinite(v) ? v : null;
    const s = String(v).replace(/,/g, '').replace(/[^\d.]/g, '');
    if (!s) return null;
    const n = Number(s);
    return isFinite(n) ? n : null;
  }
  function normCurrency(v, domestic) {
    let c = String(v || '').trim().toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
    if (!c) c = domestic ? 'KRW' : 'JPY';
    if (KNOWN_CURRENCIES.indexOf(c) < 0) {
      const map = { '¥': domestic ? 'JPY' : 'JPY', '円': 'JPY', '원': 'KRW', '₩': 'KRW', '$': 'USD', '€': 'EUR' };
      if (map[c]) c = map[c];
    }
    return c;
  }

  async function extractShopping(opts) {
    const o = opts || {};
    const started = Date.now();
    const domestic = o.tripKind === 'domestic';
    const stores = Array.isArray(o.stores) ? o.stores.slice() : [];
    const storeHint = o.store ? String(o.store) : '';

    // 1) 이미지를 가볍게 줄인다 (파일이면 여기서, dataUrl 이면 그대로 쓰되 필요하면 다시 압축)
    emitProgress(o, started, { phase: 'compress', message: '캡처를 가볍게 줄이는 중…' });
    let img;
    if (o.file) {
      img = await shrinkImage(o.file);
    } else {
      const sp = splitDataUrl(o.dataUrl);
      img = { mime: sp.mime || 'image/jpeg', base64: sp.base64, dataUrl: o.dataUrl, kb: kbOfBase64(sp.base64) };
    }
    if (o.signal && o.signal.aborted) throw cancelErr();

    const prompt = [
      '너는 여행 쇼핑 캡처(상품 페이지·매장 사진·SNS 캡처·가격표)에서 상품 정보를 뽑는 도우미야.',
      '이미지에 보이는 대표 상품 하나에 대해 아래 JSON만 답해.',
      domestic
        ? '- 국내 여행이야: nameKo(우리말 상품명)만 채우고 nameLocal 은 빈 문자열로 둬.'
        : '- nameLocal: 이미지에 적힌 상품명 그대로 원문 언어(일본어·영어·중국어 등, 번역하지 말 것). 한국어 상품이거나 원문이 없으면 빈 문자열.',
      '- nameKo: 자연스럽고 짧은 한국어 상품명 (예: "피카츄 키링", "칼디 초콜릿크림 (바닐라)").',
      '- price: 판매 가격 숫자만(쉼표·통화기호 없이). 이미지에 없으면 null.',
      '- currency: ISO 통화 코드(JPY, KRW, USD, EUR, CNY, TWD, THB, VND, HKD, SGD, GBP, AUD, PHP). 이미지에 통화 표시가 없으면 상품 언어·가게 이름·캡처 속 글자로 추정' + (domestic ? ' (국내 여행이면 KRW)' : '') + '.',
      '- store: 이 상품을 살 수 있는 구매처 추천 한 곳. 아래 "이미 있는 구매처" 중 맞는 게 있으면 이름을 글자 그대로 정확히 적어. 없으면 짧은 한국어 이름으로 추천해.' +
        (stores.length ? ' 이미 있는 구매처: [' + stores.join(', ') + '].' : '') +
        (storeHint ? ' (지금 보고 있는 구매처 힌트: ' + storeHint + ' — 이미지와 다르면 이미지 기준)' : ''),
      '- note: 상품의 짧은 특징·맛·주의사항 한 줄(예: "한 입 가득 바닐라 크림"). 없으면 빈 문자열.',
      '이미지에 상품이 여러 개면 가장 크게 보이는 하나만 골라.'
    ].join('\n');
    const schema = {
      type: 'OBJECT',
      properties: {
        nameKo: { type: 'STRING' },
        nameLocal: { type: 'STRING' },
        price: { type: 'NUMBER', nullable: true },
        currency: { type: 'STRING' },
        store: { type: 'STRING' },
        note: { type: 'STRING' }
      },
      required: ['nameKo', 'nameLocal', 'currency', 'store', 'note']
    };
    const out = await callGemini([
      { inlineData: { mimeType: img.mime, data: img.base64 } },
      { text: prompt }
    ], schema, { signal: o.signal, onProgress: o.onProgress, startedAt: started });

    const nameLocal = domestic ? '' : String(out.nameLocal || out.nameOrig || '').trim();
    const nameKo = String(out.nameKo || out.nameLocal || out.nameOrig || '').trim();
    const price = normPrice(out.price);
    const currency = normCurrency(out.currency, domestic);
    const store = pickStore(out.store, stores, storeHint);
    const note = String(out.note || out.memo || '').trim();
    emitProgress(o, started, { phase: 'done', message: '분석이 끝났어요!' });
    return {
      nameKo: nameKo,
      nameLocal: nameLocal,
      nameOrig: nameLocal,   // 예전 이름 호환
      price: price,
      currency: currency,
      store: store,
      note: note,
      memo: note             // 예전 이름 호환
    };
  }

  /* ---------------------------------------------------------- ② 영수증 인식 → parseReceipt */
  async function parseReceipt(opts) {
    const o = opts || {};
    const started = Date.now();
    emitProgress(o, started, { phase: 'compress', message: '영수증 사진을 가볍게 줄이는 중…' });
    let img;
    if (o.file) {
      img = await shrinkImage(o.file, { maxDim: 1280, quality: 0.78 });
    } else {
      const sp = splitDataUrl(o.dataUrl);
      img = { mime: sp.mime || 'image/jpeg', base64: sp.base64 };
    }
    if (o.signal && o.signal.aborted) throw cancelErr();
    const year = o.tripYear || new Date().getFullYear();
    const cats = (o.categories || ['식비', '교통', '숙소', '입장료']).join(', ');
    const prompt = [
      '너는 여행 영수증·계산서 사진을 읽는 도우미야. 영수증 1장에서 아래 JSON만 뽑아.',
      '- date: 영수증 날짜를 YYYY-MM-DD 로. 연도가 안 보이면 ' + year + '년으로. 못 읽으면 빈 문자열.',
      '- store: 가게·식당 이름(알 수 있으면 한국어로).',
      '- currency: ISO 통화 코드(JPY, KRW, USD, EUR, CNY, TWD, THB, VND, HKD, SGD, GBP, AUD, PHP) — 영수증의 통화 표시(¥, 円, ₩, $ 등)를 보고 정해.',
      '- total: 최종 결제 합계 금액(숫자만, 세금 포함 총액).',
      '- category: ' + cats + ', 기타 중 가장 알맞은 것 하나.',
      '- memo: 짧은 한국어 메모(예: "돈카츠 저녁", "공항 편의점").'
    ].join('\n');
    const schema = {
      type: 'OBJECT',
      properties: {
        date: { type: 'STRING' },
        store: { type: 'STRING' },
        currency: { type: 'STRING' },
        total: { type: 'NUMBER', nullable: true },
        category: { type: 'STRING' },
        memo: { type: 'STRING' }
      },
      required: ['date', 'store', 'currency', 'category', 'memo']
    };
    const out = await callGemini([
      { inlineData: { mimeType: img.mime, data: img.base64 } },
      { text: prompt }
    ], schema, { signal: o.signal, onProgress: o.onProgress, startedAt: started });
    emitProgress(o, started, { phase: 'done', message: '영수증을 다 읽었어요!' });
    return {
      date: /^\d{4}-\d{2}-\d{2}$/.test(String(out.date || '')) ? out.date : '',
      store: String(out.store || '').trim(),
      currency: normCurrency(out.currency, false),
      total: normPrice(out.total),
      category: String(out.category || '').trim(),
      memo: String(out.memo || '').trim()
    };
  }

  FT.AI = {
    hasKey: hasKey,
    extractShopping: extractShopping,
    parseReceipt: parseReceipt,
    // 예전 이름 호환
    analyzeShoppingCapture: extractShopping,
    recognizeReceipt: parseReceipt,
    shrinkImage: shrinkImage,
    extractJson: extractJson,
    REQUEST_TIMEOUT_MS: REQUEST_TIMEOUT_MS,
    LIST_TIMEOUT_MS: LIST_TIMEOUT_MS,
    IMG_MAX_DIM: IMG_MAX_DIM,
    IMG_QUALITY: IMG_QUALITY,
    PRIMARY_MODEL: PRIMARY_MODEL
  };
})(window.FT = window.FT || {});
