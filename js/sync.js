/* ============================================================
   sync.js — 가족 공유용 구글 드라이브 텍스트 동기화 (Apps Script)

   · 같은 URL + 가족 코드를 넣은 가족 모두가 같은 기록을 본다
   · 오직 사용자의 구글 드라이브(피클_가족여행_백업)와만 이야기한다
   · 앱 설정(API 키·가족 코드)은 드라이브로 보내지 않는다
   · 연결이 없어도 앱은 localStorage 로 100% 동작한다
   ============================================================ */
(function (FT) {
  'use strict';

  let pushTimer = null;
  let pushing = false;
  let status = { state: 'off', message: '', at: 0 };

  function cfg() {
    const s = FT.Store.getSettings();
    return {
      url: String(s.appsUrl || '').trim().replace(/[?#].*$/, '').replace(/\/+$/, ''),
      code: String(s.familyCode || '').trim()
    };
  }
  function isConfigured() {
    const c = cfg();
    return !!(c.url && c.code);
  }
  function getStatus() { return status; }
  function setStatus(state, message) {
    status = { state: state, message: message || '', at: Date.now() };
    if (FT.Store.getSettings) FT.Store.setSettings({ syncState: state });
  }

  function errText(data) {
    const code = data && data.error;
    if (code === 'unauthorized') return '가족 코드가 맞지 않아요 (Apps Script의 FAMILY_CODE 확인)';
    if (code === 'unknown_action') return '웹 앱이 이 기능을 모릅니다 — 가족여행 Apps Script를 새로 배포해 주세요';
    if (code === 'not_found') return '드라이브에 아직 저장된 기록이 없어요';
    return '드라이브 오류' + (code ? ' — ' + code : '');
  }

  async function parseRes(res) {
    const raw = await res.text();
    if (!res.ok) {
      if (/<html/i.test(raw)) throw new Error('웹 앱이 HTML로 답했어요 — 배포 주소와 접근 권한(모든 사용자)을 확인해 주세요');
      throw new Error('드라이브 서버 오류 (' + res.status + ')');
    }
    let data = null;
    try { data = JSON.parse(raw); } catch (e) { data = null; }
    if (!data) {
      if (/<html/i.test(raw)) throw new Error('웹 앱이 HTML로 답했어요 — 배포 주소와 접근 권한(모든 사용자)을 확인해 주세요');
      throw new Error('웹 앱의 답을 읽지 못했어요');
    }
    return data;
  }
  function niceError(e) {
    const m = (e && e.message) ? e.message : String(e);
    if (isOfflineError(e)) return '오프라인 저장됨 — 인터넷이 연결되면 다시 확인할 수 있어요';
    if (/Failed to fetch|NetworkError|Load failed|ERR_/i.test(m)) return '인터넷 연결과 웹 앱 주소를 확인해 주세요';
    return m;
  }
  /** 인터넷이 끊겨서 드라이브에 못 보내는 상황인지 (오류 대신 '오프라인 저장됨'으로 차분하게 표시) */
  function isOffline() { return typeof navigator !== 'undefined' && navigator.onLine === false; }
  function isOfflineError(e) {
    if (isOffline()) return true;
    const m = (e && e.message) ? e.message : String(e || '');
    return /Failed to fetch|NetworkError|Load failed|ERR_INTERNET_DISCONNECTED|ERR_NETWORK|ERR_CONNECTION/i.test(m);
  }

  async function getJson(params, timeoutMs) {
    const c = cfg();
    if (!c.url || !c.code) throw new Error('설정(⚙️)에서 Apps Script 주소와 가족 코드를 먼저 넣어 주세요.');
    if (isOffline()) throw new Error('오프라인 저장됨 — 인터넷이 연결되면 다시 확인할 수 있어요');
    const q = Object.assign({ code: c.code }, params || {});
    const qs = Object.keys(q).map((k) => encodeURIComponent(k) + '=' + encodeURIComponent(q[k])).join('&');
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs || 15000) : null;
    let res;
    try {
      res = await fetch(c.url + '?' + qs, { method: 'GET', cache: 'no-store', redirect: 'follow', signal: ctrl ? ctrl.signal : undefined });
    } catch (e) {
      if (timer) clearTimeout(timer);
      throw new Error(niceError(e));
    }
    if (timer) clearTimeout(timer);
    const data = await parseRes(res);
    if (data.ok === false) throw new Error(errText(data));
    return data;
  }

  async function postJson(body, timeoutMs) {
    const c = cfg();
    if (!c.url || !c.code) throw new Error('설정(⚙️)에서 Apps Script 주소와 가족 코드를 먼저 넣어 주세요.');
    if (isOffline()) throw new Error('오프라인 저장됨 — 인터넷이 연결되면 다시 확인할 수 있어요');
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs || 20000) : null;
    let res;
    try {
      res = await fetch(c.url, {
        method: 'POST',
        redirect: 'follow',
        // text/plain 이라 CORS 미리보내기(OPTIONS) 없이 Apps Script 로 바로 간다
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(Object.assign({ code: c.code, app: 'family-travel' }, body || {})),
        signal: ctrl ? ctrl.signal : undefined
      });
    } catch (e) {
      if (timer) clearTimeout(timer);
      throw new Error(niceError(e));
    }
    if (timer) clearTimeout(timer);
    const data = await parseRes(res);
    if (data.ok === false) throw new Error(errText(data));
    return data;
  }

  async function health() {
    const data = await getJson({ action: 'health' }, 12000);
    setStatus('ok', '연결됐어요');
    return data;
  }

  function payloadState() {
    const st = FT.Store.realState();
    // v1.2.4 — 아이 용돈 탭 ON/OFF(prefs)도 함께 올려 폰↔패드에서 같은 값으로 자동 반영된다
    const pr = st.prefs || {};
    return {
      v: 1, trips: st.trips, currentTripId: st.currentTripId, updatedAt: st.updatedAt,
      prefs: { allowanceOn: pr.allowanceOn === true, allowanceOnAt: Number(pr.allowanceOnAt) || 0 }
    };
  }

  /** v1.1.9 — 가벼운 원격 메타(rev·updatedAt)만 먼저 확인한다 (family_meta) */
  async function metaNow() {
    const data = await getJson({ action: 'family_meta' }, 12000);
    return { exists: !!data.exists, rev: Number(data.rev || 0), updatedAt: Number(data.updatedAt || 0) };
  }

  /** v1.1.9 — 보내기 전에 드라이브 최신 rev 가 내가 마지막으로 본 rev 와 다르거나,
      원격 updatedAt 이 마지막으로 본 시각보다 새로우면 통째로 덮어쓰지 않고
      먼저 family_load 로 받아 항목(id)별로 합친다 (Apps Script 수정 없이 앱 안에서). */
  async function syncBeforePush() {
    const settings = FT.Store.getSettings();
    const knownRev = Number(settings.lastRev || 0);
    const knownAt = Number(settings.lastRemoteAt || 0);
    const meta = await metaNow();
    if (!meta.exists) return { merged: false };
    const sameRev = meta.rev === knownRev;
    const notNewer = meta.updatedAt <= knownAt;
    if (sameRev && notNewer) return { merged: false };
    const remote = await pullNow();
    if (!remote.exists || !remote.state) return { merged: false };
    const res = FT.Store.mergeFromSync(remote.state, { noSchedule: true });
    return { merged: true, changed: !!(res && res.changed), remoteRev: remote.rev };
  }

  async function pushNow(opts) {
    if (!isConfigured()) return { ok: false, error: 'not_configured' };
    if (FT.Store.isDemo()) return { ok: false, error: 'demo' };
    // 오프라인이면 서버를 부르지 않고 기기에만 저장된 상태로 둔다 (에러 아님)
    if (isOffline()) { setStatus('offline', '오프라인 저장됨'); return { ok: false, error: 'offline' }; }
    const st = FT.Store.realState();
    if (!st.trips.length) return { ok: false, error: 'empty' };
    if (pushing) return { ok: false, error: 'busy' };
    pushing = true;
    setStatus('pushing', '드라이브로 보내는 중…');
    try {
      // 1) 다른 기기가 그새 고쳤으면 먼저 항목별로 합친다 (덮어쓰기 사고 방지)
      let mergeInfo = { merged: false };
      try {
        mergeInfo = await syncBeforePush();
      } catch (e) {
        if (isOfflineError(e)) {
          setStatus('offline', '오프라인 저장됨');
          if (opts && opts.silent !== true && FT.App && FT.App.refreshIfSettingsOpen) FT.App.refreshIfSettingsOpen();
          return { ok: false, error: 'offline' };
        }
        throw e;
      }
      const settings = FT.Store.getSettings();
      const st2 = FT.Store.realState();
      const data = await postJson({
        action: 'family_save',
        device: settings.deviceId || '',
        updatedAt: st2.updatedAt || Date.now(),
        state: payloadState()
      });
      FT.Store.setSettings({
        lastSyncAt: Date.now(),
        lastRev: Number(data.rev || 0),
        lastRemoteAt: Number(data.updatedAt || st2.updatedAt || Date.now())
      });
      setStatus('ok', mergeInfo.merged ? '다른 기기 변경과 합쳐서 드라이브에 저장했어요' : '드라이브에 저장했어요');
      if (mergeInfo.merged && mergeInfo.changed && FT.App && typeof FT.App.render === 'function') {
        try { FT.App.render(); } catch (e) { /* ignore */ }
      }
      if (opts && opts.silent !== true && FT.App && FT.App.refreshIfSettingsOpen) FT.App.refreshIfSettingsOpen();
      return { ok: true, rev: data.rev, updatedAt: data.updatedAt, merged: !!mergeInfo.merged };
    } catch (e) {
      if (isOfflineError(e)) {
        setStatus('offline', '오프라인 저장됨');
        if (opts && opts.silent !== true && FT.App && FT.App.refreshIfSettingsOpen) FT.App.refreshIfSettingsOpen();
        return { ok: false, error: 'offline' };
      }
      setStatus('error', e.message || String(e));
      return { ok: false, error: e.message || String(e) };
    } finally {
      pushing = false;
    }
  }

  async function pullNow() {
    if (!isConfigured()) throw new Error('설정(⚙️)에서 Apps Script 주소와 가족 코드를 먼저 넣어 주세요.');
    const data = await getJson({ action: 'family_load' }, 20000);
    if (!data.exists || !data.state) return { ok: true, exists: false };
    return { ok: true, exists: true, rev: data.rev, updatedAt: data.updatedAt, state: data.state };
  }

  function schedulePush() {
    if (!isConfigured() || FT.Store.isDemo() || isOffline()) return;
    if (pushTimer) clearTimeout(pushTimer);
    pushTimer = setTimeout(() => {
      pushTimer = null;
      if (!FT.Store.isDemo() && isConfigured()) pushNow({ silent: true });
    }, 3000);
  }

  async function checkRemoteNewer() {
    if (!isConfigured()) return null;
    if (isOffline()) { setStatus('offline', '오프라인 저장됨'); return null; }
    try {
      const r = await pullNow();
      if (!r.exists) return null;
      const local = FT.Store.realState();
      const remoteAt = Number(r.updatedAt || (r.state && r.state.updatedAt) || 0);
      if (remoteAt > Number(local.updatedAt || 0) + 1500) return r;
      return null;
    } catch (e) {
      if (isOfflineError(e)) setStatus('offline', '오프라인 저장됨');
      else setStatus('error', e.message || String(e));
      return null;
    }
  }

  /* 오프라인이 되면 차분한 '오프라인 저장됨' 상태로, 인터넷이 돌아오면 밀린 기록을 다시 보낸다 */
  if (typeof window !== 'undefined') {
    window.addEventListener('offline', () => {
      if (isConfigured() && !FT.Store.isDemo()) setStatus('offline', '오프라인 저장됨');
    });
    window.addEventListener('online', () => {
      if (isConfigured() && !FT.Store.isDemo()) schedulePush();
    });
  }

  function statusText() {
    if (status.state === 'off') return '아직 연결 확인 전이에요';
    if (status.state === 'offline') return '오프라인 저장됨 — 이 기기에 저장했어요 (인터넷이 되면 드라이브로 보내요)';
    return status.message || '';
  }

  FT.Sync = {
    cfg: cfg, isConfigured: isConfigured, getStatus: getStatus, setStatus: setStatus, statusText: statusText,
    isOfflineError: isOfflineError,
    getJson: getJson, postJson: postJson, payloadState: payloadState,
    health: health, pushNow: pushNow, pullNow: pullNow, schedulePush: schedulePush,
    checkRemoteNewer: checkRemoteNewer, metaNow: metaNow
  };
})(window.FT = window.FT || {});
