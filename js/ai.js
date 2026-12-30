/* ============================================================
   ai.js — 사용자가 직접 누르는 버튼에서만 쓰는 Gemini 호출

     ① 📷 쇼핑 캡쳐 올리기 (Gemini 분석 → extractShopping)
     ② 📷 영수증 인식 (Gemini → parseReceipt)
     ②-b 🎫 항공·교통 예약 캡처 자동 채우기 (Gemini → extractTicket, v1.2.4 — 예약 캡처 1장)
     ③ ✨ 추천 일정 (글자 조건만 → recommendItinerary, v1.1.5 — 사진 0장)
     ④ ⚙️ 설정 → 🔍 Gemini 연결 테스트 (짧은 텍스트 1회 — ping)

   · 가족 여행 사진은 이 파일을 절대 거치지 않는다 (호출 경로 없음)
   · 사용자가 그 자리에서 고른 이미지 1장만, 버튼을 누른 그 순간에 보낸다
   · API 키는 이 기기의 localStorage 에만 있고, 저장된 사진·원본은 보내지 않는다
   · v1.1  — 타임아웃(AbortController) · 모델 폴백(목록 조회 10초 타임아웃)
            · 이미지를 긴 변 1024px / JPEG 0.72 이하로 가볍게 줄여 전송 · JSON 응답 견고 파싱
            · 진행 상태 콜백(onProgress) · 취소(signal) 지원
   · v1.1.1 — 고속 비전 + 교차 필터 대응:
            · 기본 모델 gemini-2.5-flash, 성공 모델을 localStorage 에 캐시(404 왕복 0회)
            · thinkingConfig:{ thinkingBudget: 0 } 로 초고속 비전! 400 이면 빼고 1회 재시도
            · responseSchema(nullable) 400 이면 responseSchema 없이 1회 재시도
   · v1.1.2 — 느린 3.x 모델 탈출 + 모델당 12초 빠른 폴백 + 경량 이미지:
            · 캐시 키 ft_gemini_model_v2 — 옛 ft_gemini_model(예: gemini-3.8-flash)은 읽지 않고 자동 삭제
            · gemini-2.5-flash → gemini-2.5-flash-lite 를 최우선 안정 모델로 시도
            · findFallbackModels(): 2.5 flash / 2.5 flash-lite / 안정 2.x flash 우선,
              느린 3.x · preview · exp 는 뒤로 (성공해도 캐시에 남기지 않음)
            · 모델당 12초 타임아웃(PER_MODEL_TIMEOUT_MS) · 한 번 분석 총 ~24초 상한(TOTAL_TIMEOUT_MS)
            · 404 뿐 아니라 타임아웃 · 500/502/503/504 · 빈 결과 · 해석 실패에도 즉시 다음 후보 모델로
            · 타임아웃 난 모델은 캐시에서 즉시 삭제 · 이미지 긴 변 1024px · JPEG 품질 0.72
   · v1.1.3 — 죽은 2.5 모델 제거 + flash-lite 우선 + 설정에서 모델 선택:
            · 캐시 키 ft_gemini_model_v3 — 옛 ft_gemini_model · ft_gemini_model_v2 자동 삭제
            · PREFERRED_MODELS = ['gemini-flash-lite-latest', 'gemini-flash-latest']
              (404 로 죽은 gemini-2.5-flash · gemini-2.5-flash-lite 는 기본 목록에서 제거)
            · findFallbackModels(): flash-lite-latest → 살아 있는 다른 flash-lite → flash-latest → 다른 flash
              (404 · 503 · 타임아웃 · 빈 답 모두 즉시 다음 후보로 · 최대 3후보)
            · 모델당 18초 타임아웃(PER_MODEL_TIMEOUT_MS) · 한 번 분석 총 36초 상한(TOTAL_TIMEOUT_MS)
            · ft_gemini_model_choice('auto' 또는 사용자가 고른 모델 ID) — 고른 모델을 최우선 호출,
              실패 시에만 자동 폴백 · listModels() 로 v1beta/models 의 generateContent 가능한 flash 모델 조회
   · v1.1.4 — generic '400 Request contains an invalid argument.' 자동 호환 재시도:
            · API 키 오류(API_KEY_INVALID · API key not valid · API key expired)가 아닌 모든 HTTP 400 에서
              (최대 guard < 3) ① thinkingConfig 제거 → ② responseSchema 제거(responseMimeType 유지)
              → ③ responseMimeType 까지 제거(순수 텍스트 응답 → extractJson() 파싱) 순으로 1회씩 재시도
            · 죽은 모델 400(is no longer available · not found · not supported)은 재시도 없이 다음 모델 폴백
   · v1.1.5 — ✨ 추천 일정(recommendItinerary): 지역·시기·기간·테마·요청 메모 + (켜면) 이미 넣은 일정 '날짜 · 시간 · 제목'과 숙소 글자만 전송
            · text part 하나뿐 — 가족 사진·이미지(inlineData) 절대 0장 · callGemini(v1.1.4 고속 호환 호출) 그대로 재사용
            · 클라이언트에서도 기존 일정과 같은 장소·비슷한 이름을 다시 걸러 중복 제외
   ============================================================ */
(function (FT) {
  'use strict';

  const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models/';
  const LIST_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000&key=';
  // v1.1.3 — gemini-flash-lite-latest → gemini-flash-latest 를 최우선으로.
  // 404 로 죽은 gemini-2.5-flash · gemini-2.5-flash-lite 는 기본 우선 목록에서 제거했다.
  // preview / exp 모델은 후보 목록에서도 뒤로 미루고, 성공해도 캐시에 남기지 않는다.
  const PRIMARY_MODEL = 'gemini-flash-lite-latest';
  const PREFERRED_MODELS = ['gemini-flash-lite-latest', 'gemini-flash-latest'];
  const MODEL_CACHE_KEY = 'ft_gemini_model_v3';
  const LEGACY_MODEL_CACHE_KEYS = ['ft_gemini_model', 'ft_gemini_model_v2'];  // v1.1.2 이하 캐시 — 읽지 않고 자동 삭제
  const LEGACY_MODEL_CACHE_KEY = 'ft_gemini_model';      // 예전 이름 호환
  const MODEL_CHOICE_KEY = 'ft_gemini_model_choice';     // 'auto' 또는 사용자가 고른 모델 ID
  const MAX_FALLBACK_MODELS = 2;
  const MAX_MODELS_PER_REQUEST = 1 + MAX_FALLBACK_MODELS; // 첫 모델 + 백업 최대 2개 = 최대 3후보
  const PER_MODEL_TIMEOUT_MS = 18000;  // 모델당 18초 — 혼잡할 때도 성공률을 높인다
  const TOTAL_TIMEOUT_MS = 36000;      // 한 번 분석의 총 상한 (36초 = 18초 타임아웃 두 번)
  const REQUEST_TIMEOUT_MS = PER_MODEL_TIMEOUT_MS; // 예전 이름 호환
  const LIST_TIMEOUT_MS = 10000;       // 모델 목록 조회: 10초
  const IMG_MAX_DIM = 1024;            // 보내는 이미지 긴 변 최대 1024px
  const IMG_QUALITY = 0.72;            // JPEG 품질 0.72 이하
  const KNOWN_CURRENCIES = ['KRW', 'JPY', 'USD', 'EUR', 'CNY', 'TWD', 'THB', 'VND', 'HKD', 'SGD', 'GBP', 'AUD', 'PHP'];

  // 해석된 모델은 localStorage 'ft_gemini_model_v3' 에 캐시한다 (null = 아직 안 읽음)
  let resolvedModel = null;
  let lastModel = '';            // 마지막으로 성공한 모델
  let lastAttemptModel = '';     // 마지막으로 시도한 모델 (실패 진단용)
  let lastElapsedMs = 0;
  let lastFailureLog = [];       // 이번 호출에서 실패한 모델 이력 [{model, cause}] (진단 배너용)
  let lastModelList = [];        // 마지막으로 조회한 선택 가능 모델 ID 목록 (설정 드롭다운용)

  function dropLegacyModelCache() {
    try {
      for (let i = 0; i < LEGACY_MODEL_CACHE_KEYS.length; i++) window.localStorage.removeItem(LEGACY_MODEL_CACHE_KEYS[i]);
    } catch (e) { /* ignore */ }
  }
  dropLegacyModelCache();        // 옛 캐시(ft_gemini_model · ft_gemini_model_v2)는 시작하자마자 버린다

  /* 사용자가 설정에서 고른 모델 ('' = 자동, 그 밖에는 모델 ID) */
  function getModelChoice() {
    try {
      const v = String(window.localStorage.getItem(MODEL_CHOICE_KEY) || '').trim();
      if (!v || v.toLowerCase() === 'auto') return '';
      return v;
    } catch (e) { return ''; }
  }
  function setModelChoice(id) {
    const raw = String(id || '').trim();
    const v = (!raw || raw.toLowerCase() === 'auto') ? '' : raw;
    try { window.localStorage.setItem(MODEL_CHOICE_KEY, v || 'auto'); } catch (e) { /* ignore */ }
    clearModelCache();           // 다음 호출은 고른 모델(또는 자동이면 flash-lite-latest)부터
    return v;
  }

  function readCachedModel() {
    dropLegacyModelCache();
    try {
      const v = window.localStorage.getItem(MODEL_CACHE_KEY);
      return v ? String(v).trim() : '';
    } catch (e) { return ''; }
  }
  function writeCachedModel(id) {
    try {
      if (id) window.localStorage.setItem(MODEL_CACHE_KEY, String(id));
      else window.localStorage.removeItem(MODEL_CACHE_KEY);
    } catch (e) { /* 저장 못 해도 동작 */ }
  }
  function setCachedModel(id) {
    resolvedModel = id || '';
    writeCachedModel(id || '');
  }
  function dropCachedModel(id) {
    if (!id) return;
    try {
      if (window.localStorage.getItem(MODEL_CACHE_KEY) === id) window.localStorage.removeItem(MODEL_CACHE_KEY);
    } catch (e) { /* ignore */ }
    const cur = resolvedModel === null ? readCachedModel() : resolvedModel;
    if (cur === id) resolvedModel = '';
  }
  function currentModel() {
    const choice = getModelChoice();
    if (choice) return choice;
    if (resolvedModel === null) resolvedModel = readCachedModel();
    return resolvedModel || PRIMARY_MODEL;
  }
  function clearModelCache() {
    resolvedModel = '';
    writeCachedModel('');
    dropLegacyModelCache();
  }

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

  function timeoutErr(timeoutMs) {
    const sec = Math.round((Number(timeoutMs) || PER_MODEL_TIMEOUT_MS) / 1000);
    return mkErr('Gemini가 ' + sec + '초 안에 답하지 못했어요.', 'TIMEOUT', 0);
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
    return e.status === 400 && /is no longer available|not found|not supported|unsupported/i.test(String(e.detail || '') + ' ' + (e.message || ''));
  }

  /* v1.1.2 — 404 뿐 아니라 타임아웃 · 5xx · 빈 결과 · 해석 실패에도 다음 후보 모델로 넘어간다.
     (API 키 오류 400/403, 429 한도, 네트워크 끊김, 사용자 취소는 같은 모델 문제가 아니므로 그대로 멈춘다) */
  function isRetryableModelError(e) {
    if (!e || e.code === 'CANCELLED' || e.code === 'NO_KEY') return false;
    if (e.code === 'TIMEOUT' || e.code === 'EMPTY' || e.code === 'PARSE') return true;
    if (e.status === 500 || e.status === 502 || e.status === 503 || e.status === 504) return true;
    return isModelGone(e);
  }
  function errorCause(e) {
    if (!e) return '오류';
    if (e.code === 'TIMEOUT') return '타임아웃';
    if (e.code === 'EMPTY') return '빈 결과';
    if (e.code === 'PARSE') return '해석 실패';
    if (e.status === 404) return 'HTTP 404';
    if (e.status) return 'HTTP ' + e.status;
    return '오류';
  }

  function modelVersion(name) {
    const m = /gemini-(\d+(?:\.\d+)?)/i.exec(name || '');
    return m ? parseFloat(m[1]) : 0;
  }

  /* 불안정 등급: preview · exp · alpha · beta — 후보 맨 뒤로, 성공해도 캐시에 남기지 않는다 */
  function isUnstableModel(id) {
    return /preview|exp|alpha|beta/i.test(String(id || ''));
  }
  function shouldCacheModel(id) { return !isUnstableModel(id); }

  /* 후보 정렬 점수 (작을수록 먼저) — v1.1.3
     0: PREFERRED 순서 — gemini-flash-lite-latest → gemini-flash-latest
     1: 살아 있는 다른 flash-lite (최신 별칭·버전 먼저)
     2: 다른 flash (최신 별칭·버전 먼저)
     3: 404 로 종료된 2.5 계열(목록에 남아 있어도 뒤로) · preview / exp / alpha / beta (맨 뒤) */
  function modelScore(id) {
    const low = String(id || '').toLowerCase();
    const v = modelVersion(low);
    const preview = /preview|exp|alpha|beta/.test(low) ? 1 : 0;
    const retired = /^gemini-2\.5-/.test(low) ? 1 : 0;
    const lite = /lite/.test(low) ? 1 : 0;
    const latest = /-latest$/.test(low) ? 1 : 0;
    const pref = PREFERRED_MODELS.indexOf(low);
    if (pref >= 0) return [0, pref, 0, 0];
    if (preview) return [4, 0, -v, lite];
    if (retired) return [3, 0, -v, lite];
    if (lite) return [1, -latest, -v, 0];
    return [2, -latest, -v, 0];
  }
  function cmpModelScore(a, b) {
    for (let i = 0; i < a.length; i++) { if (a[i] !== b[i]) return a[i] - b[i]; }
    return 0;
  }
  /* 파싱된 JSON 이 '빈 결과'인지 (객체 {} · 모든 값이 빈 문자열/null) */
  function isBlankJson(v) {
    if (v === null || v === undefined) return true;
    if (typeof v === 'string') return !v.trim();
    if (typeof v === 'number' || typeof v === 'boolean') return false;
    if (Array.isArray(v)) return v.length === 0 || v.every(isBlankJson);
    if (typeof v === 'object') {
      const keys = Object.keys(v);
      if (!keys.length) return true;
      return keys.every((k) => isBlankJson(v[k]));
    }
    return false;
  }

  /* ---------------------------------------------------------- 타임아웃 + 취소 지원 fetch
     · 실제 fetch 는 AbortController 로 끊고
     · fetch 가 abort 를 무시하는 환경(또는 테스트 mock)에서도 Promise.race 로 확실히 끝낸다 */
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

  /* ---------------------------------------------------------- 본문 요청 1회
     opts: { signal, json (기본 true), schema, thinkingBudget (0 또는 null), temperature, maxOutputTokens } */
  async function callOnce(model, key, parts, opts) {
    const o = opts || {};
    const signal = o.signal;
    const gen = { temperature: o.temperature === undefined ? 0.1 : o.temperature };
    if (o.json !== false) {
      gen.responseMimeType = 'application/json';
      if (o.schema) gen.responseSchema = o.schema;
    }
    if (o.thinkingBudget !== null && o.thinkingBudget !== undefined) {
      gen.thinkingConfig = { thinkingBudget: o.thinkingBudget };
    }
    if (o.maxOutputTokens) gen.maxOutputTokens = o.maxOutputTokens;
    let timeoutMs = Number(o.timeoutMs) > 0 ? Number(o.timeoutMs) : PER_MODEL_TIMEOUT_MS;
    if (Number(o.deadline) > 0) timeoutMs = Math.max(500, Math.min(timeoutMs, Number(o.deadline) - Date.now()));
    const res = await fetchWithTimeout(ENDPOINT + model + ':generateContent?key=' + encodeURIComponent(key), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: parts }],
        generationConfig: gen
      })
    }, timeoutMs, signal, () => timeoutErr(timeoutMs));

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

  /* ---------------------------------------------------------- 한 모델에서 400 호환 재시도 (v1.1.4)
     · API 키 오류(400 API_KEY_INVALID · API key not valid · API key expired)는 재시도 없이 즉시 실패
     · 그 밖의 모든 HTTP 400 — generic 'Request contains an invalid argument.' 포함 — 은 최대 3번(guard < 3):
       ① thinkingConfig 400 → thinkingBudget 없이 1회 재시도
       ② responseSchema 400 → 스키마 없이(responseMimeType: 'application/json' 유지) 1회 재시도
       ③ responseMimeType 400 → json 모드까지 끄고(순수 텍스트 응답) 1회 재시도 — generate() 가 extractJson() 으로 파싱
     · 죽은 모델 400(is no longer available · not found · not supported)은 모델 자체 문제라 바로 던져 다음 모델로 폴백 */
  async function callModel(model, key, parts, schema, o) {
    let useThinking = true;
    let useSchema = !!schema;
    let useJson = o.json !== false;
    let guard = 0;
    for (;;) {
      try {
        return await callOnce(model, key, parts, {
          signal: o.signal,
          json: useJson,
          schema: (useJson && useSchema) ? schema : null,
          thinkingBudget: useThinking ? 0 : null,
          temperature: o.temperature,
          maxOutputTokens: o.maxOutputTokens,
          timeoutMs: o.timeoutMs,
          deadline: o.deadline
        });
      } catch (e) {
        if (e && e.code === 'CANCELLED') throw e;
        const detail = String((e && e.detail) || '') + ' ' + String((e && e.message) || '');
        const keyInvalid = /API_KEY_INVALID|API key not valid|API key expired/i.test(detail);
        if (e && e.status === 400 && !keyInvalid && !isModelGone(e) && guard < 3) {
          if (useThinking) { useThinking = false; guard++; continue; }
          if (useSchema) { useSchema = false; guard++; continue; }
          if (useJson) { useJson = false; guard++; continue; }
        }
        throw e;
      }
    }
  }

  /* v1beta/models 목록에서 'generateContent' 가능한 flash(텍스트·비전) 모델만 골라 정렬한다.
     v1.1.3 — flash-lite-latest → 살아 있는 다른 flash-lite → flash-latest → 다른 flash → preview/exp */
  function candidateModelsFromList(list) {
    const cands = (Array.isArray(list) ? list : []).filter((m) => {
      if (!m || !m.name) return false;
      if (Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.indexOf('generateContent') < 0) return false;
      const n = String(m.name).toLowerCase();
      if (!/flash/.test(n)) return false;
      if (/embedding|tts|image|audio|live|veo|imagen|learnlm|robotics|computer-use|thinking/.test(n)) return false;
      return true;
    }).map((m) => {
      const id = String(m.name).replace(/^models\//, '');
      return { id: id, score: modelScore(id) };
    }).filter((x) => x.id);
    cands.sort((a, b) => cmpModelScore(a.score, b.score));
    const seen = {};
    const out = [];
    for (let i = 0; i < cands.length; i++) {
      const id = cands[i].id;
      if (seen[id]) continue;
      seen[id] = 1;
      out.push(id);
    }
    return out;
  }

  /* 설정 → 🔍 연결 테스트에서 드롭다운을 채울 모델 목록을 실제 v1beta/models 에서 조회 */
  async function listModels(opts) {
    const o = opts || {};
    const key = apiKey();
    if (!key) throw mkErr('먼저 설정(⚙️)에서 Gemini API 키를 넣어 주세요.', 'NO_KEY', 400);
    const res = await fetchWithTimeout(LIST_ENDPOINT + encodeURIComponent(key), { method: 'GET' },
      LIST_TIMEOUT_MS, o.signal, () => mkErr('모델 목록을 10초 안에 불러오지 못했어요.', 'LIST_TIMEOUT', 0));
    if (!res.ok) {
      let detail = '';
      try { const d = await res.json(); detail = d && d.error ? d.error.message : ''; } catch (e) { detail = ''; }
      throw mkErr(friendly(res.status, detail), 'HTTP', res.status, detail);
    }
    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    const list = (data && data.models) || [];
    const out = candidateModelsFromList(list);
    lastModelList = out.slice();
    return out;
  }

  /* ---------------------------------------------------------- 폴백 후보 (최대 2개)
     v1.1.3 — flash-lite-latest → 살아 있는 다른 flash-lite → flash-latest → 다른 flash 순.
     preview/exp 는 목록 끝으로 미룬다. */
  async function findFallbackModels(key, exclude, opts) {
    const o = opts || {};
    const ex = Array.isArray(exclude) ? exclude : (exclude ? [exclude] : []);
    try {
      const res = await fetchWithTimeout(LIST_ENDPOINT + encodeURIComponent(key), { method: 'GET' },
        LIST_TIMEOUT_MS, o.signal, () => mkErr('모델 목록을 10초 안에 불러오지 못했어요.', 'LIST_TIMEOUT', 0));
      if (!res.ok) return [];
      const data = await res.json();
      const list = (data && data.models) || [];
      const all = candidateModelsFromList(list);
      if (all.length) lastModelList = all.slice();
      const out = all.filter((id) => ex.indexOf(id) < 0).slice(0, MAX_FALLBACK_MODELS);
      return out;
    } catch (e) {
      if (e && e.code === 'CANCELLED') throw e;
      return [];
    }
  }

  function emitProgress(opts, startedAt, patch) {
    if (!opts || typeof opts.onProgress !== 'function') return;
    try {
      opts.onProgress(Object.assign({ elapsedMs: Date.now() - startedAt }, patch || {}));
    } catch (e) { /* 콜백 오류가 분석을 막지 않게 */ }
  }

  /* ---------------------------------------------------------- 모델 선택(캐시·사용자 선택) + 빠른 폴백 핵심 (v1.1.3)
     req: { schema, json, parse, temperature, maxOutputTokens, message, parseMessage, opts }
     · 사용자가 설정에서 고른 모델(ft_gemini_model_choice)이 있으면 그 모델을 최우선으로
     · 자동이면: 캐시된 모델(없으면 gemini-flash-lite-latest)
     · 실패(404 · 18초 타임아웃 · 500/502/503/504 · 빈 결과 · 해석 실패)하면 즉시 다음 후보 모델로
     · 후보 순서: gemini-flash-lite-latest → gemini-flash-latest → (models 목록) 다른 flash-lite → 다른 flash
     · 한 번 분석에 최대 3후보 · 총 36초 상한 (모델당 18초) */
  async function generate(parts, req) {
    const r = req || {};
    const o = r.opts || {};
    const started = o.startedAt || Date.now();
    const key = apiKey();
    if (!key) throw mkErr('먼저 설정(⚙️)에서 Gemini API 키를 넣어 주세요.', 'NO_KEY', 400);

    const choice = getModelChoice();   // '' = 자동, 모델 ID = 사용자가 고른 모델
    const tried = [];
    const failures = [];
    lastFailureLog = [];
    let listCands = null;         // 목록 조회는 필요할 때 한 번만
    let lastErr = null;
    let timedOut = 0;
    let model = choice || currentModel();

    async function pickNext() {
      // 1) 우선 모델 (gemini-flash-lite-latest → gemini-flash-latest) — 목록 조회 없이 바로
      for (let i = 0; i < PREFERRED_MODELS.length; i++) {
        const id = PREFERRED_MODELS[i];
        if (tried.indexOf(id) < 0) return id;
      }
      // 2) 목록에서 다른 flash-lite → 다른 flash → preview/exp 순 후보
      if (listCands === null) {
        emitProgress(o, started, { phase: 'fallback', message: '다른 빠른 Gemini 모델을 찾는 중…', model: lastAttemptModel });
        const found = await findFallbackModels(key, tried.slice(), o);
        listCands = (found || []).filter((id) => tried.indexOf(id) < 0);
      }
      while (listCands.length) {
        const id = listCands.shift();
        if (tried.indexOf(id) < 0) return id;
      }
      return '';
    }

    while (model) {
      if (tried.indexOf(model) >= 0) { model = await pickNext(); continue; }
      if (tried.length >= MAX_MODELS_PER_REQUEST) break;
      const remaining = TOTAL_TIMEOUT_MS - (Date.now() - started);
      if (tried.length > 0 && remaining < 800) break;     // 총 36초 예산 소진
      const attemptTimeout = Math.max(1000, Math.min(PER_MODEL_TIMEOUT_MS, remaining));
      const attemptDeadline = Date.now() + attemptTimeout;
      tried.push(model);
      lastAttemptModel = model;
      const first = tried.length === 1;
      emitProgress(o, started, {
        phase: first ? 'request' : 'retry',
        message: first ? (r.message || 'Gemini가 이미지를 읽고 있어요…') : '다른 빠른 모델로 자동 전환해요…',
        model: model
      });
      try {
        const text = await callModel(model, key, parts, r.schema || null, {
          signal: o.signal, json: r.json, temperature: r.temperature, maxOutputTokens: r.maxOutputTokens,
          timeoutMs: attemptTimeout, deadline: attemptDeadline
        });
        const clean = String(text || '');
        if (!clean.trim()) throw mkErr('Gemini가 빈 답을 보냈어요.', 'EMPTY', 200);
        let parsed = null;
        if (r.parse !== false) {
          parsed = extractJson(clean);                    // 해석 실패(PARSE) → 다음 모델
          if (isBlankJson(parsed)) throw mkErr('Gemini가 빈 답을 보냈어요.', 'EMPTY', 200);
        }
        if (choice) { /* 사용자가 고른 모델은 그대로 유지 — 성공한 폴백 모델로 바꾸지 않는다 */ }
        else if (shouldCacheModel(model)) setCachedModel(model);   // 성공 모델 캐시 → 다음 호출부터 왕복 0회
        else { resolvedModel = ''; writeCachedModel(''); }          // preview/exp 는 캐시에 남기지 않음
        lastModel = model;
        lastElapsedMs = Date.now() - started;
        emitProgress(o, started, {
          phase: 'parse',
          message: r.parseMessage || '읽은 내용을 정리하는 중…',
          model: model
        });
        return { text: clean, parsed: parsed, model: model, elapsedMs: lastElapsedMs };
      } catch (e) {
        if (e && e.code === 'CANCELLED') throw e;
        lastErr = e;
        lastElapsedMs = Date.now() - started;
        try { if (e && typeof e === 'object') { e.model = model; e.elapsedMs = lastElapsedMs; } } catch (e2) { /* ignore */ }
        const cause = errorCause(e);
        failures.push({ model: model, cause: cause });
        lastFailureLog = failures.slice();
        if (!isRetryableModelError(e)) throw e;
        // 실패한 모델은 캐시에서 즉시 삭제 — 다음 번엔 같은 모델을 또 타지 않게
        dropCachedModel(model);
        if (e.code === 'TIMEOUT') timedOut++;
        if (timedOut >= 2) break;                       // 18초 타임아웃 두 번이면 (36초) 여기서 멈춘다
        model = await pickNext();
      }
    }
    if (lastErr) throw lastErr;
    throw mkErr('지금 쓸 수 있는 Gemini 모델을 찾지 못했어요.', 'HTTP', 404);
  }

  async function callGemini(parts, schema, opts) {
    const o = opts || {};
    const started = o.startedAt || Date.now();
    try {
      const res = await generate(parts, {
        schema: schema, json: true, parse: true,
        opts: Object.assign({}, o, { startedAt: started })
      });
      return res.parsed;
    } catch (e) {
      if (e && typeof e === 'object') {
        if (!e.model) e.model = lastAttemptModel;
        if (e.elapsedMs === undefined) e.elapsedMs = Date.now() - started;
      }
      throw e;
    }
  }

  /* ---------------------------------------------------------- ③ 설정 → 🔍 Gemini 연결 테스트
     지금 입력된 키로 짧은 텍스트 1회 — 같은 모델 캐시·사용자 선택·폴백·thinkingBudget:0 경로를 그대로 쓴다 */
  async function ping(opts) {
    const o = opts || {};
    const started = Date.now();
    const choice = getModelChoice();
    const res = await generate([{ text: '연결 테스트야. OK 라고만 아주 짧게 답해.' }], {
      schema: null, json: false, parse: false, maxOutputTokens: 24, temperature: 0,
      message: 'Gemini 연결을 확인하는 중…', parseMessage: '연결을 확인했어요!',
      opts: Object.assign({}, o, { startedAt: started })
    });
    return { ok: true, model: res.model, ms: res.elapsedMs, text: String(res.text || '').trim(), choice: choice, fellBack: !!choice && res.model !== choice };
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

  /* ---------------------------------------------------------- 이미지 가볍게 줄이기 (1024px · JPEG 0.72 이하) */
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

  /** 파일이나 data URL 을 긴 변 1024px · JPEG 품질 0.72 이하 사본으로 만든다 (Gemini 전송 전용) */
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
    emitProgress(o, started, { phase: 'compress', message: '캡처를 가볍게 줄이는 중…', model: currentModel() });
    let img;
    if (o.file) {
      img = await shrinkImage(o.file);
    } else {
      const sp = splitDataUrl(o.dataUrl);
      img = { mime: sp.mime || 'image/jpeg', base64: sp.base64, dataUrl: o.dataUrl, kb: kbOfBase64(sp.base64) };
    }
    if (o.signal && o.signal.aborted) throw cancelErr();

    const prompt = [
      '너는 여행 쇼핑 캡처(인스타 릴스·스레드 같은 SNS 캡처, 상품 페이지, 매장 사진, 매대 가격표, 패키지)에서 상품 정보를 뽑는 도우미야.',
      '이미지에 보이는 대표 상품 하나에 대해 아래 JSON만 답해.',
      domestic
        ? '- 국내 여행이야: nameKo(우리말 상품명)만 채우고 nameLocal 은 빈 문자열로 둬.'
        : '- nameLocal: 이미지에 적힌 상품명 그대로 원문 언어(일본어·영어·중국어 등, 번역하지 말 것). 한국어 상품이거나 원문이 없으면 빈 문자열.',
      '- nameKo: 자연스럽고 짧은 한국어 상품명 (예: "피카츄 키링", "칼디 초콜릿크림 (바닐라)"). nameLocal 이 있으면 그 뜻을 살려서 만들어.',
      '- price: 판매 가격 숫자만(쉼표·통화기호 없이). 이미지에 없으면 null.',
      '- currency: ISO 통화 코드(JPY, KRW, USD, EUR, CNY, TWD, THB, VND, HKD, SGD, GBP, AUD, PHP). 이미지에 통화 표시가 없으면 상품 언어·가게 이름·캡처 속 글자로 추정' + (domestic ? ' (국내 여행이면 KRW)' : '') + '.',
      '- store: 이 상품을 살 수 있는 구매처 추천 한 곳. 아래 "이미 있는 구매처" 중 맞는 게 있으면 이름을 글자 그대로 정확히 적어. 없으면 짧은 한국어 이름으로 추천해.' +
        (stores.length ? ' 이미 있는 구매처: [' + stores.join(', ') + '].' : '') +
        (storeHint ? ' (지금 보고 있는 구매처 힌트: ' + storeHint + ' — 이미지와 다르면 이미지 기준)' : ''),
      '- note: 상품의 짧은 특징·맛·주의사항 한 줄(예: "한 입 가득 바닐라 크림"). 없으면 빈 문자열.',
      '이미지 속 글자를 빠짐없이 읽어:',
      '① SNS 캡처의 한국어 오버레이·본문 텍스트에 적힌 가게 이름(예: 아카짱혼포, 세븐일레븐, 칼디, 돈키호테 같은 이름)은 store 후보로 꼭 확인해. 인스타 릴스·스레드 캡처여도 본문 글자 속 가게 이름과 상품 설명을 읽어.',
      '② 제품 패키지·상자에 적힌 일본어/영어 원문 상품명(예: チェアベルトホールド Plus, チョコっとグミ, Belgian Chocolate Creams Vanilla)은 번역하지 말고 nameLocal 에 그대로 적어. 한글 오버레이가 있으면 nameKo 에 살려.',
      '③ 매대 가격표에 税込(세금 포함) 가격이 있으면 price 는 税込 가격을 우선해. 税込 표시가 없고 税抜(세금 별도)만 있으면 그 가격을 쓰고 note 에 "세금 별도"라고 적어. 여러 가격이 보이면 대표 상품의 税込 가격을 골라.',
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
    emitProgress(o, started, { phase: 'done', message: '분석이 끝났어요!', model: lastModel || lastAttemptModel });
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
    emitProgress(o, started, { phase: 'compress', message: '영수증 사진을 가볍게 줄이는 중…', model: currentModel() });
    let img;
    if (o.file) {
      img = await shrinkImage(o.file);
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
    emitProgress(o, started, { phase: 'done', message: '영수증을 다 읽었어요!', model: lastModel || lastAttemptModel });
    return {
      date: /^\d{4}-\d{2}-\d{2}$/.test(String(out.date || '')) ? out.date : '',
      store: String(out.store || '').trim(),
      currency: normCurrency(out.currency, false),
      total: normPrice(out.total),
      category: String(out.category || '').trim(),
      memo: String(out.memo || '').trim()
    };
  }

  /* ---------------------------------------------------------- ②-b 항공·교통 예약 캡처 → extractTicket (v1.2.4 · v1.2.5 왕복·다구간)
     · 사용자가 항공·교통 추가/수정 모달에서 '📷 캡처로 자동 채우기'를 누르고 그 자리에서 고른
       예약·탑승권·모바일 티켓 캡처 1장만 보낸다 (가족 여행 사진·photos.js 와는 무관)
     · v1.2.5 — 한 캡처에 가는 편·오는 편(왕복)이나 경유·다구간이 함께 있으면 모든 구간을 배열로 돌려준다
       (응답은 항상 구간 배열 · 예전 단일 객체 응답이 돌아와도 [single] 로 감싸 하위 호환)
     · 상단 공통 예약번호(PNR)는 모든 구간에 공통으로 채우고, 터미널 번호(1 터미널 → T1)는 출발지/도착지에 붙여 준다
     · 읽을 수 있는 칸만 채우고 나머지는 사용자가 직접 적는다 */
  function tkNormTime(v) {
    const s = String(v == null ? '' : v).trim();
    if (!s) return '';
    const m = /^(\d{1,2})\s*(?::|시|\.|\s)\s*(\d{0,2})\s*분?$/.exec(s.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)));
    if (!m) return '';
    const h = +m[1], mi = (m[2] === '' || m[2] === undefined) ? 0 : +m[2];
    if (h >= 0 && h <= 23 && mi >= 0 && mi <= 59) return String(h).padStart(2, '0') + ':' + String(mi).padStart(2, '0');
    return '';
  }
  function tkNormDate(v) {
    let s = String(v == null ? '' : v).trim().replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
    if (!s) return '';
    s = s.replace(/[./]/g, '-').replace(/\s+/g, '');
    const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
    if (!m) return '';
    const y = +m[1], mo = +m[2], d = +m[3];
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return '';
    return y + '-' + String(mo).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  }
  function tkNormKind(v) {
    const raw = String(v == null ? '' : v).trim().toLowerCase().replace(/[\s_-]+/g, '');
    const map = {
      going: 'out', out: 'out', outbound: 'out', departure: 'out', depart: 'out', departflight: 'out', heading: 'out',
      return: 'back', back: 'back', returning: 'back', inbound: 'back', comeback: 'back',
      transit: 'via', via: 'via', transfer: 'via', connecting: 'via', connection: 'via', layover: 'via', move: 'via', movement: 'via'
    };
    return map[raw] || 'out';
  }
  function tkNormCat(v) {
    const raw = String(v == null ? '' : v).trim().toLowerCase();
    const map = {
      '항공': '항공', 'flight': '항공', 'air': '항공', 'plane': '항공', 'airplane': '항공',
      '기차': '기차', 'train': '기차', 'rail': '기차', 'ktx': '기차',
      '버스': '버스', 'bus': '버스', 'limousine': '버스', 'coach': '버스',
      '렌터카': '렌터카', 'rental': '렌터카', 'car': '렌터카',
      '배': '배', 'ferry': '배', 'ship': '배', 'boat': '배',
      '기타': '기타', 'other': '기타', 'etc': '기타'
    };
    return map[raw] || '';
  }
  /* "1 터미널" · "제1터미널" · "Terminal 1" · "T1" → "T1" */
  function tkNormTerminal(v) {
    const s = String(v == null ? '' : v).trim();
    if (!s) return '';
    const m = /(?:제\s*)?(\d+)\s*(?:번)?\s*(?:터미널|terminal)/i.exec(s) || /(?:terminal|터미널)\s*#?\s*(\d+)/i.exec(s) || /^T\s*(\d+)$/i.exec(s);
    if (m) return 'T' + m[1];
    return '';
  }
  /* 출발지/도착지에 터미널 번호를 함께 (인천 + 1 터미널 → 인천 T1 · 이미 T1 이 있으면 그대로) */
  function tkMergeTerminal(place, term) {
    const p = String(place == null ? '' : place).trim();
    const t = tkNormTerminal(term);
    if (!t) return p;
    if (!p) return t;
    if (new RegExp('(^|[\\s(])' + t + '([\\s)]|$)', 'i').test(p)) return p;
    if (/(?:터미널|terminal|(?:^|\s)T\d+\b)/i.test(p)) return p;
    return p + ' ' + t;
  }
  async function extractTicket(opts) {
    const o = opts || {};
    const started = Date.now();
    emitProgress(o, started, { phase: 'compress', message: '예약 캡처를 가볍게 줄이는 중…', model: currentModel() });
    let img;
    if (o.file) {
      img = await shrinkImage(o.file);
    } else {
      const sp = splitDataUrl(o.dataUrl);
      img = { mime: sp.mime || 'image/jpeg', base64: sp.base64 };
    }
    if (o.signal && o.signal.aborted) throw cancelErr();
    const prompt = [
      '너는 여행 항공·기차·버스 예약 캡처(항공권·예약 확인서·탑승권·모바일 티켓·기차·버스 예매 내역 캡처)에서 교통 정보를 뽑는 도우미야.',
      '이미지에 보이는 모든 교통 구간을 한 번에 뽑아 아래 JSON 형식만 답해.',
      '{ "booking": "상단의 공통 예약번호(PNR, 없으면 빈 문자열)", "legs": [ { "kind": "going|return|transit", "cat": "항공|기차|버스|렌터카|배|기타", "code": "편명·차편", "date": "YYYY-MM-DD", "depTime": "HH:MM", "arrTime": "HH:MM", "from": "출발지", "to": "도착지", "depTerminal": "출발 터미널", "arrTerminal": "도착 터미널", "booking": "구간 예약번호", "memo": "짧은 한국어 메모" } ] }',
      '- 왕복(가는 편·오는 편)이나 경유·환승처럼 한 캡처에 구간이 여러 개 보이면 legs 에 전부 넣어. 구간이 하나면 legs 에 1개만 넣어.',
      '- kind: "going"(가는 편 · 출국 · 목적지로 가는 편) · "return"(오는 편 · 귀국 · 집으로 돌아오는 편) · "transit"(경유·환승·공항에서 시내까지 기차·버스·지하철 같은 이동). 어느 쪽인지 분명하지 않으면 "going".',
      '- cat: "항공" · "기차" · "버스" · "렌터카" · "배" · "기타" 중 하나.',
      '- code: 편명·차편(예: "KE703", "NEX 41", "리무진 25"). 없으면 빈 문자열.',
      '- date: 그 구간이 출발하는 날짜 "YYYY-MM-DD" (예: "2027-01-05"). 없으면 빈 문자열.',
      '- depTime / arrTime: 출발·도착 시각 24시간 "HH:MM" (예: "08:35"). 오전·오후 표시는 24시간으로 바꿔. 없으면 빈 문자열.',
      '- from / to: 공항·역 이름을 짧게. 터미널 번호가 보이면 "인천 T1", "나리타 T3"처럼 T+번호를 붙여 적어. (예: "1 터미널" → "T1")',
      '- depTerminal / arrTerminal: 출발·도착 터미널이 보이면 원문 그대로(예: "1 터미널", "3 터미널"), 없으면 빈 문자열.',
      '- booking: 각 구간의 예약번호. 상단에 공통 예약번호(PNR)가 있으면 booking 에도 넣고 모든 구간의 booking 에도 같은 값을 넣어.',
      '- memo: 좌석·게이트·수하물 같은 짧은 한국어 메모 한 줄. 없으면 빈 문자열.',
      '이미지 속 글자를 빠짐없이 읽어. 한 구간도 빠뜨리지 마.'
    ].join('\n');
    const legProps = {
      kind: { type: 'STRING' }, cat: { type: 'STRING' }, code: { type: 'STRING' }, date: { type: 'STRING' },
      depTime: { type: 'STRING' }, arrTime: { type: 'STRING' }, from: { type: 'STRING' }, to: { type: 'STRING' },
      depTerminal: { type: 'STRING' }, arrTerminal: { type: 'STRING' }, booking: { type: 'STRING' }, memo: { type: 'STRING' }
    };
    const schema = {
      type: 'OBJECT',
      properties: {
        booking: { type: 'STRING' },
        legs: { type: 'ARRAY', items: { type: 'OBJECT', properties: legProps, required: ['kind', 'cat', 'code', 'date', 'depTime', 'arrTime', 'from', 'to', 'booking', 'memo'] } }
      },
      required: ['booking', 'legs']
    };
    const out = await callGemini([
      { inlineData: { mimeType: img.mime, data: img.base64 } },
      { text: prompt }
    ], schema, { signal: o.signal, onProgress: o.onProgress, startedAt: started });
    emitProgress(o, started, { phase: 'done', message: '예약 캡처를 다 읽었어요!', model: lastModel || lastAttemptModel });
    const s30 = (v) => String(v == null ? '' : v).trim().replace(/\s+/g, ' ').slice(0, 30);
    // 응답이 배열 · { booking, legs: [...] } · 예전 단일 객체 어느 쪽이어도 구간 배열로 맞춘다
    let rawLegs = [];
    let commonBooking = '';
    if (Array.isArray(out)) {
      rawLegs = out.slice();
    } else if (out && typeof out === 'object') {
      commonBooking = s30(out.booking || out.pnr);
      if (Array.isArray(out.legs)) rawLegs = out.legs.slice();
      else if (out.legs && typeof out.legs === 'object') rawLegs = [out.legs];
      else rawLegs = [out];
    }
    const legs = rawLegs.filter((x) => x && typeof x === 'object').map((raw) => {
      let kind = tkNormKind(raw.kind);
      let cat = tkNormCat(raw.cat);
      const code = s30(raw.code);
      if (!cat) cat = /버스|리무진/.test(code) ? '버스' : '항공';
      const from = s30(tkMergeTerminal(raw.from, raw.depTerminal || raw.fromTerminal));
      const to = s30(tkMergeTerminal(raw.to, raw.arrTerminal || raw.toTerminal));
      const booking = commonBooking || s30(raw.booking || raw.pnr);
      const date = tkNormDate(raw.date);
      const memo = String(raw.memo == null ? '' : raw.memo).trim().slice(0, 60);
      return {
        kind: kind, cat: cat, code: code, date: date,
        depTime: tkNormTime(raw.depTime), arrTime: tkNormTime(raw.arrTime),
        from: from, to: to, booking: booking, memo: memo
      };
    }).filter((l) => l.code || l.from || l.to || l.depTime || l.arrTime);
    return legs;
  }

  /* ---------------------------------------------------------- ③ 추천 일정 → recommendItinerary (v1.1.5)
     · 글자 정보만 보낸다 — parts 는 text 하나뿐, 가족 사진·이미지(inlineData)는 절대 보내지 않는다
     · 조건: 지역·시기·기간·테마·추가 요청 + (켜면) 이미 넣은 일정 목록 '날짜 · 시간 · 제목' 텍스트와 숙소 텍스트
     · v1.1.4 고속 호환 호출(callGemini) 그대로 재사용 — 400 자동 호환 재시도 · 18초/36초 타임아웃 · flash-lite 우선 */
  function recNormPlace(v) {
    return String(v || '').replace(/\([^)]*\)/g, '').replace(/[\s·・.,'"~!?\-_/\\()\[\]:;]/g, '').toLowerCase();
  }
  function recSamePlace(a, b) {
    if (!a || !b) return false;
    if (a === b) return true;
    if (a.length >= 2 && b.length >= 2 && (a.indexOf(b) >= 0 || b.indexOf(a) >= 0)) return true;
    return false;
  }
  function recNormTime(v) {
    const s = String(v || '').trim();
    if (!s) return '';
    const m = /^(\d{1,2})\s*(?::|시|\.|,)?\s*(\d{0,2})\s*(?:분)?$/.exec(s);
    if (m) {
      const h = +m[1], mi = (m[2] === '' || m[2] === undefined) ? 0 : +m[2];
      if (h >= 0 && h <= 23 && mi >= 0 && mi <= 59) return String(h).padStart(2, '0') + ':' + String(mi).padStart(2, '0');
    }
    return s.slice(0, 8);
  }

  async function recommendItinerary(opts) {
    const o = opts || {};
    const started = Date.now();
    const region = String(o.region || '').trim();
    const when = String(o.when || '').trim();
    const period = String(o.period || '').trim();
    const themes = Array.isArray(o.themes) ? o.themes.map((x) => String(x || '').trim()).filter(Boolean) : [];
    const memo = String(o.memo || '').trim();
    const domestic = o.tripKind === 'domestic';
    const days = Array.isArray(o.days) ? o.days.slice() : [];
    const existing = (Array.isArray(o.existing) ? o.existing : []).filter((x) => x && String(x.place || '').trim());
    const stays = (Array.isArray(o.stays) ? o.stays : []).filter((x) => x && String(x.name || '').trim());

    const lines = [
      '너는 가족 여행 일정을 짜 주는 도우미야. 아래 조건에 맞는 추천 일정을 JSON만 답해.',
      '여행 정보:',
      '- 지역: ' + (region || '미정'),
      '- 시기: ' + (when || '미정'),
      '- 기간: ' + (period || (days.length ? days.length + '일' : '미정')) + (days.length ? ' · 실제 날짜: ' + days[0] + ' ~ ' + days[days.length - 1] + ' (' + days.length + '일)' : ''),
      '- 테마: ' + (themes.length ? themes.join(', ') : '자유'),
      '- 여행 종류: ' + (domestic ? '국내' : '해외'),
      '- 추가 요청: ' + (memo || '없음'),
      o.today ? '- 오늘 날짜: ' + o.today : '',
      '',
      '꼭 지켜야 할 규칙:',
      '1. 날짜는 실제 날짜(YYYY-MM-DD) 중에서만 고르고, 하루에 최대 2곳만 추천해.',
      '2. part 는 "오전"·"오후"·"저녁" 중 하나, slot 은 "빈 시간"으로 적어.',
      '3. 실제로 있는 장소만 추천해. 확실하지 않은 곳은 넣지 마.',
      '4. place 는 한국어로 짧고 알아보기 쉬운 장소 이름, category 는 "실내"·"맛집"·"자연"·"체험"·"쇼핑"·"카페"·"인생샷" 중 알맞은 짧은 말로 적어.',
      '5. tip 은 이동 시간·예약 필요 여부·아이 체력·메뉴 같은 짧은 한 줄 팁.',
      '6. time 은 24시간 "HH:MM" 형식.'
    ];
    if (existing.length) {
      lines.push('');
      lines.push('이미 일정표에 넣은 일정 (이 장소들은 절대 다시 추천하지 마 · 같은 곳·비슷한 이름·품은 장소도 금지):');
      existing.forEach((x) => {
        lines.push('- ' + String(x.date || '').trim() + ' · ' + (String(x.time || '').trim() || '시간 미정') + ' · ' + String(x.place || '').trim());
      });
      if (stays.length) {
        lines.push('');
        lines.push('숙소 (이동 동선의 기준으로 써):');
        stays.forEach((s) => {
          const addr = String(s.address || '').trim();
          const range = [s.startDate, s.endDate].filter(Boolean).join('~');
          lines.push('- ' + String(s.name || '').trim() + (addr ? ' (' + addr + ')' : '') + (range ? ' · ' + range : ''));
        });
      }
      lines.push('위 일정이 있는 날은 그 시간대를 피해서 빈 시간대에만 넣고, 숙소에서 이동하기 편한 동선으로 골라.');
    } else {
      lines.push('');
      lines.push('아직 넣은 일정이 없어. 날짜마다 오전·오후·저녁 흐름을 살려 하루 2곳씩 알차게 골라.');
    }
    if (domestic) lines.push('국내 여행이야. 이동 시간과 주차·대중교통 팁을 tip 에 살려 줘.');

    const schema = {
      type: 'OBJECT',
      properties: {
        days: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              date: { type: 'STRING' },
              part: { type: 'STRING' },
              slot: { type: 'STRING' },
              items: {
                type: 'ARRAY',
                items: {
                  type: 'OBJECT',
                  properties: {
                    time: { type: 'STRING' },
                    place: { type: 'STRING' },
                    category: { type: 'STRING' },
                    tip: { type: 'STRING' }
                  },
                  required: ['time', 'place', 'category', 'tip']
                }
              }
            },
            required: ['date', 'part', 'items']
          }
        }
      },
      required: ['days']
    };
    // 글자(text)만 보낸다 — 사진 파트 절대 없음
    const out = await callGemini([{ text: lines.join('\n') }], schema, { signal: o.signal, onProgress: o.onProgress, startedAt: started });

    const rawDays = Array.isArray(out && out.days) ? out.days : [];
    const exNorms = existing.map((x) => recNormPlace(x.place)).filter(Boolean);
    const seen = [];
    const groups = [];
    let removed = 0;
    rawDays.forEach((d) => {
      if (!d) return;
      const date = String(d.date || '').slice(0, 10);
      if (!date) return;
      if (days.length && days.indexOf(date) < 0) return;
      const partRaw = String(d.part || '').trim();
      const part = (partRaw === '오전' || partRaw === '오후' || partRaw === '저녁') ? partRaw : (partRaw || '추천');
      const slot = String(d.slot || '').trim() || '빈 시간';
      const rawItems = Array.isArray(d.items) ? d.items : [];
      const items = [];
      rawItems.forEach((it) => {
        if (!it) return;
        const place = String(it.place || '').trim();
        if (!place) return;
        const np = recNormPlace(place);
        if (!np) return;
        if (exNorms.some((e) => recSamePlace(e, np))) { removed++; return; }
        if (seen.some((s) => s.date === date && recSamePlace(s.np, np))) return;
        seen.push({ date: date, np: np });
        items.push({
          time: recNormTime(it.time),
          place: place,
          category: String(it.category || '').trim() || '추천',
          tip: String(it.tip || '').trim()
        });
      });
      if (items.length) groups.push({ date: date, part: part, slot: slot, items: items });
    });
    const partRank = { '오전': 0, '오후': 1, '저녁': 2 };
    groups.sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1;
      return (partRank[a.part] === undefined ? 9 : partRank[a.part]) - (partRank[b.part] === undefined ? 9 : partRank[b.part]);
    });
    groups.forEach((g) => g.items.sort((a, b) => String(a.time || '99:99').localeCompare(String(b.time || '99:99'))));
    emitProgress(o, started, { phase: 'done', message: '추천 일정을 다 찾았어요!', model: lastModel || lastAttemptModel });
    return { groups: groups, removed: removed, excluded: existing.length, model: lastModel || lastAttemptModel };
  }

  FT.AI = {
    hasKey: hasKey,
    extractShopping: extractShopping,
    parseReceipt: parseReceipt,
    extractTicket: extractTicket,
    recommendItinerary: recommendItinerary,
    ping: ping,
    listModels: listModels,
    getModelChoice: getModelChoice,
    setModelChoice: setModelChoice,
    lastModelList: function () { return lastModelList.slice(); },
    // 예전 이름 호환
    analyzeShoppingCapture: extractShopping,
    recognizeReceipt: parseReceipt,
    shrinkImage: shrinkImage,
    extractJson: extractJson,
    currentModel: currentModel,
    clearModelCache: clearModelCache,
    lastAttempt: function () { return { model: lastAttemptModel, elapsedMs: lastElapsedMs }; },
    lastSuccess: function () { return { model: lastModel, elapsedMs: lastElapsedMs }; },
    lastFailures: function () { return lastFailureLog.slice(); },
    REQUEST_TIMEOUT_MS: REQUEST_TIMEOUT_MS,
    PER_MODEL_TIMEOUT_MS: PER_MODEL_TIMEOUT_MS,
    TOTAL_TIMEOUT_MS: TOTAL_TIMEOUT_MS,
    LIST_TIMEOUT_MS: LIST_TIMEOUT_MS,
    IMG_MAX_DIM: IMG_MAX_DIM,
    IMG_QUALITY: IMG_QUALITY,
    PRIMARY_MODEL: PRIMARY_MODEL,
    PREFERRED_MODELS: PREFERRED_MODELS,
    MODEL_CACHE_KEY: MODEL_CACHE_KEY,
    LEGACY_MODEL_CACHE_KEY: LEGACY_MODEL_CACHE_KEY,
    LEGACY_MODEL_CACHE_KEYS: LEGACY_MODEL_CACHE_KEYS,
    MODEL_CHOICE_KEY: MODEL_CHOICE_KEY,
    MAX_FALLBACK_MODELS: MAX_FALLBACK_MODELS,
    MAX_MODELS_PER_REQUEST: MAX_MODELS_PER_REQUEST,
    modelScore: modelScore
  };
})(window.FT = window.FT || {});
