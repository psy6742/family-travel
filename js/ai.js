/* ============================================================
   ai.js — 사용자가 직접 누르는 두 버튼에서만 쓰는 Gemini 호출

     ① 📷 쇼핑 캡쳐 올리기 (Gemini 분석)
     ② 📷 영수증 인식 (Gemini)

   · 가족 여행 사진은 이 파일을 절대 거치지 않는다 (호출 경로 없음)
   · 사용자가 그 자리에서 고른 이미지 1장만, 버튼을 누른 그 순간에 보낸다
   · API 키는 이 기기의 localStorage 에만 있고, 저장된 사진·원본은 보내지 않는다
   ============================================================ */
(function (FT) {
  'use strict';

  const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models/';
  const LIST_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000&key=';
  // v1.0.2 — 기본 모델을 gemini-3.8-flash 로. 이름이 또 바뀌어 404 가 돌아오면
  // v1beta/models 목록에서 generateContent 를 지원하는 최신 flash 모델을 찾아 1회 재시도한다.
  const PRIMARY_MODEL = 'gemini-3.8-flash';
  let resolvedModel = null;

  function apiKey() {
    const s = FT.Store.getSettings();
    return String((s && s.geminiKey) || '').trim();
  }
  function hasKey() { return !!apiKey(); }

  function friendly(status, detail) {
    const d = String(detail || '');
    if (status === 400 && /API key not valid|API_KEY_INVALID/i.test(d)) return 'Gemini API 키가 맞지 않아요. 설정(⚙️)에서 다시 확인해 주세요.';
    if (status === 403) return 'Gemini API 키 권한을 확인해 주세요 (Google AI Studio에서 키·API 사용 설정).';
    if (status === 429) return 'Gemini 무료 한도를 잠시 넘었어요. 조금 뒤 다시 해 보세요.';
    if (status === 0) return '인터넷에 연결하지 못했어요. 연결을 확인해 주세요.';
    return 'Gemini가 답하지 못했어요' + (status ? ' (' + status + ')' : '') + (d ? ' — ' + d.slice(0, 120) : '');
  }

  async function callOnce(model, key, parts, schema) {
    let res;
    try {
      res = await fetch(ENDPOINT + model + ':generateContent?key=' + encodeURIComponent(key), {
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
      });
    } catch (e) {
      const err = new Error(friendly(0, e && e.message));
      err.status = 0;
      throw err;
    }
    const raw = await res.text();
    let data = null;
    try { data = JSON.parse(raw); } catch (e) { data = null; }
    if (!res.ok) {
      const detail = data && data.error ? data.error.message : raw;
      const err = new Error(friendly(res.status, detail));
      err.status = res.status;
      throw err;
    }
    const cand = data && data.candidates && data.candidates[0];
    const text = cand && cand.content && cand.content.parts ? cand.content.parts.map((p) => p.text || '').join('') : '';
    return text || '';
  }

  function isModelGone(e) {
    if (!e) return false;
    if (e.status === 404) return true;
    return e.status === 400 && /is no longer available|not found|not supported/i.test(e.message || '');
  }

  function modelVersion(name) {
    const m = /gemini-(\d+(?:\.\d+)?)/i.exec(name || '');
    return m ? parseFloat(m[1]) : 0;
  }

  async function findFallbackModel(key, exclude) {
    try {
      const res = await fetch(LIST_ENDPOINT + encodeURIComponent(key), { method: 'GET' });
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
      return '';
    }
  }

  async function callGemini(parts, schema) {
    const key = apiKey();
    if (!key) throw new Error('먼저 설정(⚙️)에서 Gemini API 키를 넣어 주세요.');
    const first = resolvedModel || PRIMARY_MODEL;
    try {
      const text = await callOnce(first, key, parts, schema);
      return extractJson(text);
    } catch (e) {
      if (!isModelGone(e)) throw e;
      const alt = await findFallbackModel(key, first);
      if (!alt) throw e;
      resolvedModel = alt;
      const text = await callOnce(alt, key, parts, schema);
      return extractJson(text);
    }
  }

  function extractJson(text) {
    let t = String(text || '').trim();
    t = t.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
    try { return JSON.parse(t); } catch (e) { /* fallthrough */ }
    const a = t.indexOf('{');
    const b = t.lastIndexOf('}');
    if (a >= 0 && b > a) {
      try { return JSON.parse(t.slice(a, b + 1)); } catch (e2) { /* fallthrough */ }
    }
    throw new Error('Gemini의 답을 읽지 못했어요. 다시 한 번 해 보세요.');
  }

  function splitDataUrl(dataUrl) {
    const s = String(dataUrl || '');
    const i = s.indexOf(',');
    const m = /^data:([^;]+);base64,/.exec(s);
    return { mime: m ? m[1] : 'image/jpeg', base64: i >= 0 ? s.slice(i + 1) : s };
  }

  /* ---------------------------------------------------------- ① 쇼핑 캡쳐 분석 */
  async function analyzeShoppingCapture(opts) {
    const img = splitDataUrl(opts.dataUrl);
    const domestic = opts.tripKind === 'domestic';
    const storeHint = opts.store ? String(opts.store) : '';
    const prompt = [
      '너는 여행 쇼핑 캡처(상품 페이지·매장 사진·가격표)에서 상품 정보를 뽑는 도우미야.',
      '이미지에 보이는 대표 상품 하나에 대해 아래 JSON만 답해.',
      domestic
        ? '- 국내 여행이야: nameKo(우리말 상품명)만 채우고 nameOrig 는 빈 문자열로 둬.'
        : '- nameOrig: 이미지에 적힌 상품명 그대로(원문 언어, 번역하지 말 것). 한국어면 빈 문자열.',
      '- nameKo: 자연스럽고 짧은 한국어 상품명(예: "피카츄 키링").',
      '- price: 숫자만(쉼표·통화기호 없이). 이미지에 없으면 null.',
      '- currency: ISO 통화 코드(JPY, KRW, USD, EUR, CNY, TWD, THB, VND, HKD, SGD, GBP, AUD, PHP). 이미지에 통화 표시가 없으면 상품 언어·가게 이름으로 추정' + (domestic ? ' (국내 여행이면 KRW)' : '') + '.',
      '- store: 이미지에서 확인되는 구매처 이름(한국어로 알 수 있으면 한국어). 없으면 빈 문자열' + (storeHint ? ' (지금 보고 있는 구매처 힌트: ' + storeHint + ')' : '') + '.',
      '- memo: 상품의 짧은 특징 한 줄(선택, 없으면 빈 문자열).',
      '이미지에 상품이 여러 개면 가장 크게 보이는 하나만 골라.'
    ].join('\n');
    const schema = {
      type: 'OBJECT',
      properties: {
        nameOrig: { type: 'STRING' },
        nameKo: { type: 'STRING' },
        price: { type: 'NUMBER', nullable: true },
        currency: { type: 'STRING' },
        store: { type: 'STRING' },
        memo: { type: 'STRING' }
      },
      required: ['nameOrig', 'nameKo', 'currency', 'store']
    };
    const out = await callGemini([
      { inlineData: { mimeType: img.mime, data: img.base64 } },
      { text: prompt }
    ], schema);
    return {
      nameOrig: domestic ? '' : String(out.nameOrig || '').trim(),
      nameKo: String(out.nameKo || out.nameOrig || '').trim(),
      price: (out.price === null || out.price === undefined || out.price === '') ? null : (Number(out.price) || null),
      currency: String(out.currency || (domestic ? 'KRW' : 'JPY')).trim().toUpperCase().slice(0, 4),
      store: String(out.store || '').trim(),
      memo: String(out.memo || '').trim()
    };
  }

  /* ---------------------------------------------------------- ② 영수증 인식 */
  async function recognizeReceipt(opts) {
    const img = splitDataUrl(opts.dataUrl);
    const year = opts.tripYear || new Date().getFullYear();
    const cats = (opts.categories || ['식비', '교통', '숙소', '입장료']).join(', ');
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
    ], schema);
    return {
      date: /^\d{4}-\d{2}-\d{2}$/.test(String(out.date || '')) ? out.date : '',
      store: String(out.store || '').trim(),
      currency: String(out.currency || 'JPY').trim().toUpperCase().slice(0, 4),
      total: (out.total === null || out.total === undefined || out.total === '') ? null : (Number(out.total) || null),
      category: String(out.category || '').trim(),
      memo: String(out.memo || '').trim()
    };
  }

  FT.AI = {
    hasKey: hasKey,
    analyzeShoppingCapture: analyzeShoppingCapture,
    recognizeReceipt: recognizeReceipt
  };
})(window.FT = window.FT || {});
