/* ============================================================
   photos.js — 가족 사진 썸네일(IndexedDB) · 원본은 내 구글 드라이브에만

   · 평소 폰·패드에는 가벼운 압축 썸네일(10~20KB)만 IndexedDB 에 둔다
   · 원본은 사용자의 구글 드라이브(Apps Script)로만 올린다 (외부로 나가지 않음)
   · '원본 보기' 는 그때그때 드라이브에서 받아 메모리(ObjectURL)로만 보여 주고,
     사진 창을 닫을 때 URL.revokeObjectURL() 로 바로 비운다 (폰에 남는 원본 0MB)
   · 이 파일은 사진을 외부로 보내는 어떤 다른 연결도 갖지 않는다
   ============================================================ */
(function (FT) {
  'use strict';

  const DB_NAME = 'family-travel-photos';
  const DB_VER = 2;   // v1.2.0 — originals 저장소 추가 (아이 패드 대표 사진 원본 캐시)
  let dbPromise = null;
  let useMemory = false;
  const mem = { thumbs: new Map(), captures: new Map(), originals: new Map() };
  const thumbCache = new Map();   // id → dataUrl
  const captureCache = new Map(); // id → dataUrl
  const openUrls = new Set();
  /* v1.1.6 — 쇼핑 캡처 드라이브 복원을 4장 동시 워커 풀로 + 1장 받을 때마다 onProgress 즉시 표시 */
  /* v1.1.5 — 쇼핑 캡처 구글 드라이브 자동 백업 · 자동 복원 (가족 사진과 같은 내 드라이브 「피클_가족여행_백업/사진」 폴더)
     · 캡처가 IndexedDB 에서 사라져도 상품 객체의 captureDriveId 로 조용히 다시 받아 온다
     · Apps Script 의 기존 photo_upload / photo_get 범용 action 을 그대로 재사용한다 (재배포 불필요)
     · 이 파일은 여전히 외부 분석 호출을 전혀 하지 않는다 */
  const restoreInFlight = new Map(); // driveFileId → Promise<captureId|false>
  /* v1.1.9 — 일정 사진(원본이 내 드라이브에 있는 사진)도 다른 기기에서 자동 복원 (같은 photo_get 재사용 · AI 없음) */
  const photoRestoreInFlight = new Map(); // driveFileId → Promise<photoId|false>
  const backupTried = new Set();     // tripId|captureId — 같은 실행에서 반복 업로드 방지

  /* ------------------------------------------------ IndexedDB */
  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve) => {
      try {
        if (!window.indexedDB) { useMemory = true; resolve(null); return; }
        const req = indexedDB.open(DB_NAME, DB_VER);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('thumbs')) db.createObjectStore('thumbs', { keyPath: 'id' });
          if (!db.objectStoreNames.contains('captures')) db.createObjectStore('captures', { keyPath: 'id' });
          if (!db.objectStoreNames.contains('originals')) db.createObjectStore('originals', { keyPath: 'id' });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => { useMemory = true; resolve(null); };
        req.onblocked = () => { useMemory = true; resolve(null); };
      } catch (e) { useMemory = true; resolve(null); }
    });
    return dbPromise;
  }

  async function idbPut(storeName, obj) {
    if (useMemory) { mem[storeName].set(obj.id, obj); return; }
    const db = await openDb();
    if (!db || useMemory) { mem[storeName].set(obj.id, obj); return; }
    return new Promise((resolve, reject) => {
      try {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).put(obj);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error('저장 실패'));
      } catch (e) { reject(e); }
    });
  }
  async function idbGet(storeName, id) {
    if (useMemory) return mem[storeName].get(id) || null;
    const db = await openDb();
    if (!db || useMemory) return mem[storeName].get(id) || null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).get(id);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch (e) { resolve(null); }
    });
  }
  async function idbDel(storeName, id) {
    if (useMemory) { mem[storeName].delete(id); return; }
    const db = await openDb();
    if (!db || useMemory) { mem[storeName].delete(id); return; }
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch (e) { resolve(); }
    });
  }
  async function idbAll(storeName) {
    if (useMemory) return Array.from(mem[storeName].values());
    const db = await openDb();
    if (!db || useMemory) return Array.from(mem[storeName].values());
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => resolve([]);
      } catch (e) { resolve([]); }
    });
  }

  /* ------------------------------------------------ image tools */
  function loadBitmap(file) {
    return new Promise((resolve, reject) => {
      if (typeof createImageBitmap === 'function') {
        createImageBitmap(file, { imageOrientation: 'from-image' }).then(resolve).catch(() => {
          const url = URL.createObjectURL(file);
          const img = new Image();
          img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
          img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('이 사진은 열 수 없어요')); };
          img.src = url;
        });
      } else {
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
        img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('이 사진은 열 수 없어요')); };
        img.src = url;
      }
    });
  }
  function drawToCanvas(bmp, maxSide) {
    const w0 = bmp.width || bmp.naturalWidth;
    const h0 = bmp.height || bmp.naturalHeight;
    const scale = Math.min(1, maxSide / Math.max(w0, h0));
    const w = Math.max(1, Math.round(w0 * scale));
    const h = Math.max(1, Math.round(h0 * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFDFB';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bmp, 0, 0, w, h);
    return { canvas: canvas, w: w, h: h };
  }
  function kbOfDataUrl(dataUrl) {
    const i = dataUrl.indexOf(',');
    return Math.max(1, Math.round((dataUrl.length - i - 1) * 3 / 4 / 1024));
  }

  /** 사진 파일 → 가벼운 썸네일(기본 480px, JPEG 0.72 → 보통 10~25KB) */
  async function makeThumb(file, maxSide, quality) {
    const bmp = await loadBitmap(file);
    const { canvas, w, h } = drawToCanvas(bmp, maxSide || 480);
    if (bmp.close) { try { bmp.close(); } catch (e) { /* ignore */ } }
    const dataUrl = canvas.toDataURL('image/jpeg', quality || 0.72);
    return { dataUrl: dataUrl, w: w, h: h, kb: kbOfDataUrl(dataUrl) };
  }

  /** 외부로 보내지 않고 이 기기 안에서만 읽기 위한 데이터 URL (용량 줄인 사본) */
  async function fileToDataUrl(file, maxSide, quality) {
    const bmp = await loadBitmap(file);
    const { canvas, w, h } = drawToCanvas(bmp, maxSide || 1400);
    if (bmp.close) { try { bmp.close(); } catch (e) { /* ignore */ } }
    const mime = 'image/jpeg';
    const dataUrl = canvas.toDataURL(mime, quality || 0.86);
    return { dataUrl: dataUrl, mime: mime, base64: dataUrl.slice(dataUrl.indexOf(',') + 1), w: w, h: h, kb: kbOfDataUrl(dataUrl) };
  }

  /** 큰 원본 파일은 2400px 이하로만 줄여 드라이브에 올린다 (원본이 그보다 작으면 그대로) */
  async function prepareOriginal(file) {
    const limit = 12 * 1024 * 1024;
    if (file.size <= limit) {
      const dataUrl = await new Promise((resolve, reject) => {
        const fr = new FileReader();
        fr.onload = () => resolve(String(fr.result || ''));
        fr.onerror = () => reject(new Error('사진을 읽지 못했어요'));
        fr.readAsDataURL(file);
      });
      const mime = (file.type && file.type.indexOf('image/') === 0) ? file.type : 'image/jpeg';
      let base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
      // 이미지가 아니거나 data URL 이 아니면 그대로 base64 로
      if (dataUrl.indexOf(';base64,') < 0) base64 = dataUrl;
      return { base64: base64, mime: mime, kb: Math.round(file.size / 1024), name: file.name || 'photo.jpg' };
    }
    const small = await fileToDataUrl(file, 2400, 0.88);
    return { base64: small.base64, mime: small.mime, kb: small.kb, name: (file.name || 'photo').replace(/\.[^.]+$/, '') + '.jpg' };
  }

  function blobToObjectUrl(blob) {
    const url = URL.createObjectURL(blob);
    openUrls.add(url);
    return url;
  }
  function b64ToBlob(base64, mime) {
    const bin = atob(base64 || '');
    const len = bin.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: mime || 'image/jpeg' });
  }
  function releaseUrl(url) {
    if (!url) return;
    try { URL.revokeObjectURL(url); } catch (e) { /* ignore */ }
    openUrls.delete(url);
  }
  function releaseAll() {
    Array.from(openUrls).forEach((u) => { try { URL.revokeObjectURL(u); } catch (e) { /* ignore */ } });
    openUrls.clear();
  }
  function openUrlCount() { return openUrls.size; }

  /* ------------------------------------------------ thumbs & captures */
  function peekThumb(id) { return thumbCache.get(id) || ''; }
  function peekCapture(id) { return captureCache.get(id) || ''; }
  async function putThumb(id, dataUrl, tripId) {
    thumbCache.set(id, dataUrl);
    await idbPut('thumbs', { id: id, dataUrl: dataUrl, tripId: tripId || '', at: Date.now() });
  }
  async function getThumb(id) {
    if (thumbCache.has(id)) return thumbCache.get(id);
    const rec = await idbGet('thumbs', id);
    if (rec && rec.dataUrl) { thumbCache.set(id, rec.dataUrl); return rec.dataUrl; }
    return null;
  }
  function dataUrlParts(dataUrl) {
    const s = String(dataUrl || '');
    const m = /^data:([^;,]+)[^,]*,/.exec(s);
    const i = s.indexOf(',');
    return { mime: m ? m[1] : 'image/jpeg', base64: i >= 0 ? s.slice(i + 1) : s };
  }
  function driveReady() {
    return !!(FT.Sync && typeof FT.Sync.isConfigured === 'function' && FT.Sync.isConfigured()
      && !(FT.Store && FT.Store.isDemo && FT.Store.isDemo()));
  }

  /** 캡처 1장을 내 구글 드라이브에 백업 (Apps Script photo_upload 재사용 · 실패는 조용히 null) */
  async function uploadCapture(trip, capId, dataUrl, opts) {
    const o = opts || {};
    if (!trip || !capId || !dataUrl) return { ok: false, error: 'missing' };
    if (!driveReady()) return { ok: false, error: 'not_configured' };
    const sp = dataUrlParts(dataUrl);
    if (!sp.base64) return { ok: false, error: 'missing_image' };
    try {
      const res = await FT.Sync.postJson({
        action: 'photo_upload',
        tripId: trip.id, tripTitle: trip.title || '',
        date: String(trip.start || '').slice(0, 10), photoId: capId,
        name: 'capture.jpg', mime: sp.mime || 'image/jpeg', dataBase64: sp.base64
      }, Number(o.timeoutMs) > 0 ? Number(o.timeoutMs) : 45000);
      if (!res || !res.fileId) return { ok: false, error: 'no_file_id' };
      return { ok: true, driveFileId: res.fileId, name: res.name || '', kb: kbOfDataUrl(dataUrl) };
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e) };
    }
  }

  /** 캡처 저장: 이 기기(IndexedDB)에 먼저 저장하고, 드라이브가 설정돼 있으면 자동으로 백업한다.
      · 드라이브 실패·오프라인은 로컬 저장을 절대 막지 않는다 (조용히 넘어감)
      · opts.skipUpload=true 이면 드라이브에서 받아 온 사본을 저장만 한다 (되올리기 방지) */
  async function putCapture(id, dataUrl, tripId, opts) {
    const o = opts || {};
    captureCache.set(id, dataUrl);
    let driveFileId = o.driveFileId || '';
    let uploaded = false;
    try { await idbPut('captures', { id: id, dataUrl: dataUrl, tripId: tripId || '', at: Date.now(), driveFileId: driveFileId }); } catch (e) { /* 메모리 캐시는 유지 */ }
    if (!o.skipUpload && driveReady()) {
      let t = o.trip || null;
      if (!t && tripId && FT.Store && FT.Store.getTrip) { try { t = FT.Store.getTrip(tripId); } catch (e) { t = null; } }
      if (t) {
        try {
          const up = await uploadCapture(t, id, dataUrl, o);
          if (up && up.ok && up.driveFileId) {
            driveFileId = up.driveFileId;
            uploaded = true;
            try { await idbPut('captures', { id: id, dataUrl: dataUrl, tripId: tripId || t.id || '', at: Date.now(), driveFileId: driveFileId }); } catch (e2) { /* ignore */ }
          }
        } catch (e) { /* 드라이브 백업 실패는 조용히 — 로컬 저장은 이미 끝났다 */ }
      }
    }
    return { ok: true, driveFileId: driveFileId || null, uploaded: uploaded };
  }
  async function getCapture(id) {
    if (captureCache.has(id)) return captureCache.get(id);
    const rec = await idbGet('captures', id);
    if (rec && rec.dataUrl) { captureCache.set(id, rec.dataUrl); return rec.dataUrl; }
    return null;
  }
  async function deleteCapture(id, driveFileId) {
    captureCache.delete(id);
    await idbDel('captures', id);
    if (driveFileId && driveReady()) {
      try { await FT.Sync.postJson({ action: 'photo_delete', fileId: driveFileId }, 15000); } catch (e) { /* 원본 정리는 다음에 */ }
    }
  }

  /** IndexedDB 가 비어 사라진 캡처를 개인 드라이브(captureDriveId)에서 조용히 다시 받아 온다
      v1.1.6 — 최대 4장 동시(워커 풀)로 받고, 1장 성공할 때마다 opts.onProgress(restored, total) 로 바로 알린다 */
  async function restoreCaptures(trip, opts) {
    if (!trip || !driveReady()) return 0;
    const o = opts || {};
    const concurrency = Math.max(1, Math.min(8, Number(o.concurrency) > 0 ? Number(o.concurrency) : 4));
    let restored = 0;
    const list = (trip.shopping || []).slice();
    const jobs = [];
    const seen = new Set();
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      if (!s) continue;
      const capId0 = s.captureId || '';
      if (capId0) {
        const local = await getCapture(capId0);
        if (local) continue; // 이 기기에 이미 있다
      }
      const driveId = s.captureDriveId || '';
      if (!driveId) continue; // 드라이브 사본도 없다 (다시 붙이기 필요)
      if (seen.has(driveId)) continue; // 같은 드라이브 파일은 한 번만 받는다
      seen.add(driveId);
      jobs.push({ s: s, capId0: capId0, driveId: driveId });
    }
    const total = jobs.length;
    if (!total) return 0;
    async function fetchOne(job) {
      let promise = restoreInFlight.get(job.driveId);
      if (!promise) {
        promise = (async () => {
          try {
            const data = await FT.Sync.getJson({ action: 'photo_get', fileId: job.driveId }, 60000);
            if (!data || !data.dataBase64) return false;
            const mime = data.mime || 'image/jpeg';
            const dataUrl = 'data:' + mime + ';base64,' + data.dataBase64;
            const id = job.capId0 || ('cap_drive_' + String(job.driveId).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 24));
            await putCapture(id, dataUrl, trip.id, { skipUpload: true, trip: trip, driveFileId: job.driveId });
            return id;
          } catch (e) { return false; }
        })();
        restoreInFlight.set(job.driveId, promise);
      }
      let gotId = false;
      try { gotId = await promise; } finally { restoreInFlight.delete(job.driveId); }
      if (gotId) {
        if (!job.capId0 && FT.Store && FT.Store.updateShopping) {
          try { FT.Store.updateShopping(trip, job.s.id, { captureId: gotId, captureSrc: null }); } catch (e) { /* ignore */ }
        }
        return true;
      }
      return false;
    }
    let cursor = 0;
    async function worker() {
      while (true) {
        const idx = cursor++;
        if (idx >= total) return;
        const got = await fetchOne(jobs[idx]);
        if (got) {
          restored++;
          if (typeof o.onProgress === 'function') {
            try { o.onProgress(restored, total); } catch (e) { /* 콜백 오류로 복원이 멈추지 않게 */ }
          }
        }
      }
    }
    const workers = [];
    const n = Math.min(concurrency, total);
    for (let k = 0; k < n; k++) workers.push(worker());
    await Promise.all(workers);
    return restored;
  }

  /** 드라이브 백업이 아직 없는 예전 캡처(captureId 만 있는 상품)를 기기에 남아 있는 동안 조용히 한 번 올려 준다 */
  async function backupMissingCaptures(trip) {
    if (!trip || !driveReady()) return 0;
    let uploaded = 0;
    const list = (trip.shopping || []).slice();
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      if (!s || !s.captureId || s.captureDriveId) continue;
      const key = trip.id + '|' + s.captureId;
      if (backupTried.has(key)) continue;
      const dataUrl = await getCapture(s.captureId);
      if (!dataUrl) continue;
      backupTried.add(key);
      const up = await uploadCapture(trip, s.captureId, dataUrl, {});
      if (up && up.ok && up.driveFileId) {
        uploaded++;
        if (FT.Store && FT.Store.updateShopping) {
          try { FT.Store.updateShopping(trip, s.id, { captureDriveId: up.driveFileId }); } catch (e) { /* ignore */ }
        }
      }
    }
    return uploaded;
  }

  /** v1.1.9 — 이 기기(IndexedDB)에 없는 일정 사진을 내 드라이브(photo_get)에서 받아 가벼운 썸네일로 다시 만들어 캐시한다.
      · 다른 기기(폰)에서 올린 사진이 패드에서 빈 회색 네모로 보이던 문제 해결
      · 최대 4장 동시(워커 풀) · 1장 성공할 때마다 opts.onProgress(restored, total) 로 즉시 화면 갱신
      · 원본은 메모리에서만 잠간 쓰고 빔에 남기지 않는다 (썸네일만 IndexedDB · AI 호출 0) */
  async function restoreItemPhotos(trip, opts) {
    if (!trip || !driveReady()) return 0;
    const o = opts || {};
    const concurrency = Math.max(1, Math.min(8, Number(o.concurrency) > 0 ? Number(o.concurrency) : 4));
    const ids = Object.keys(trip.photos || {});
    const jobs = [];
    const seen = new Set();
    for (let i = 0; i < ids.length; i++) {
      const p = trip.photos[ids[i]];
      if (!p || p.demo || !p.driveFileId) continue;
      if (seen.has(p.driveFileId)) continue;
      seen.add(p.driveFileId);
      if (peekThumb(p.id)) continue;
      const have = await getThumb(p.id);
      if (have) continue;
      jobs.push(p);
    }
    const total = jobs.length;
    if (!total) return 0;
    let restored = 0;
    async function fetchOne(p) {
      let promise = photoRestoreInFlight.get(p.driveFileId);
      if (!promise) {
        promise = (async () => {
          try {
            const data = await FT.Sync.getJson({ action: 'photo_get', fileId: p.driveFileId }, 60000);
            if (!data || !data.dataBase64) return false;
            const blob = b64ToBlob(data.dataBase64, data.mime || 'image/jpeg');
            const thumb = await makeThumb(blob, 480, 0.72);
            await putThumb(p.id, thumb.dataUrl, trip.id);
            return p.id;
          } catch (e) { return false; }
        })();
        photoRestoreInFlight.set(p.driveFileId, promise);
      }
      let gotId = false;
      try { gotId = await promise; } finally { photoRestoreInFlight.delete(p.driveFileId); }
      return !!gotId;
    }
    let cursor = 0;
    async function worker() {
      while (true) {
        const idx = cursor++;
        if (idx >= total) return;
        const ok = await fetchOne(jobs[idx]);
        if (ok) {
          restored++;
          if (typeof o.onProgress === 'function') {
            try { o.onProgress(restored, total); } catch (e) { /* 콜백 오류로 복원이 멈추지 않게 */ }
          }
        }
      }
    }
    const workers = [];
    const n = Math.min(concurrency, total);
    for (let k = 0; k < n; k++) workers.push(worker());
    await Promise.all(workers);
    return restored;
  }

  async function preload(trip) {
    if (!trip) return;
    const ids = Object.keys(trip.photos || {});
    for (let i = 0; i < ids.length; i++) await getThumb(ids[i]);
    const caps = (trip.shopping || []).map((s) => s.captureId).filter(Boolean);
    for (let i = 0; i < caps.length; i++) await getCapture(caps[i]);
    // v1.1.6 — 화면을 먼저 그린 뒤, 사라진 캡처를 드라이브에서 최대 4장 동시로 조용히 자동 복원하고
    //         1장 성공할 때마다 즉시 다시 그린다 (기존 탭·.chips-scroll 스크롤 위치는 app.js render() 가 지켜 준다)
    // v1.1.9 — 일정 사진도 같은 방식으로 드라이브에서 자동 복원 (다른 기기에서 올린 사진 · 빈 네모 → 실제 사진)
    if (driveReady()) {
      const onRestored = () => { if (FT.App && typeof FT.App.render === 'function') { try { FT.App.render(); } catch (e) { /* ignore */ } } };
      restoreItemPhotos(trip, { concurrency: 4, onProgress: onRestored }).catch(() => { /* 조용히 */ });
      restoreCaptures(trip, { concurrency: 4, onProgress: onRestored }).then(() => backupMissingCaptures(trip)).catch(() => { /* 조용히 */ });
    }
  }
  /** 이 여행에 남아 있는 사진·캡쳐(IndexedDB) 전부 지우기 (여행 삭제용) */
  async function purgeTrip(trip) {
    const ids = new Set(Object.keys((trip && trip.photos) || {}));
    const caps = new Set(((trip && trip.shopping) || []).map((s) => s.captureId).filter(Boolean));
    const allThumbs = await idbAll('thumbs');
    allThumbs.forEach((r) => { if (r.tripId === trip.id || ids.has(r.id)) ids.add(r.id); });
    for (const id of ids) { thumbCache.delete(id); dropKidOriginal(id); await idbDel('thumbs', id); try { await idbDel('originals', id); } catch (e) { /* ignore */ } }
    const allCaps = await idbAll('captures');
    allCaps.forEach((r) => { if (r.tripId === trip.id || caps.has(r.id)) caps.add(r.id); });
    for (const id of caps) { captureCache.delete(id); await idbDel('captures', id); }
  }

  /* ------------------------------------------------ Drive original (사용자 본인 드라이브만) */
  async function uploadOriginal(trip, date, photoId, file) {
    if (!FT.Sync || !FT.Sync.isConfigured()) return { ok: false, error: 'not_configured' };
    const packed = await prepareOriginal(file);
    const name = (date || '') + '__' + photoId + '__' + (packed.name || 'photo.jpg');
    const res = await FT.Sync.postJson({
      action: 'photo_upload',
      tripId: trip.id,
      tripTitle: trip.title,
      date: date || '',
      photoId: photoId,
      name: name,
      mime: packed.mime,
      dataBase64: packed.base64
    }, 180000);
    return { ok: true, fileId: res.fileId, name: res.name || name, kb: packed.kb, size: res.size || 0 };
  }

  /** 사진 1장 이상 올리기: 썸네일은 이 기기에, 원본은 (연결돼 있으면) 내 드라이브에 */
  async function addPhotosToItem(opts) {
    const trip = opts.trip;
    const itemId = opts.itemId;
    const files = Array.from(opts.files || []);
    const result = { added: 0, uploaded: 0, failed: 0, errors: [] };
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      if (opts.onProgress) opts.onProgress(i + 1, files.length);
      try {
        const thumb = await makeThumb(file, 480, 0.72);
        const photoId = FT.Store.uid('ph');
        await putThumb(photoId, thumb.dataUrl, trip.id);
        const date = (trip.itinerary.find((x) => x.id === itemId) || {}).date || '';
        FT.Store.addPhotoMeta(trip, itemId, {
          id: photoId, w: thumb.w, h: thumb.h, kb: thumb.kb, createdAt: Date.now(),
          driveFileId: null, driveName: '', origKb: Math.round((file.size || 0) / 1024), name: file.name || ''
        });
        result.added++;
        if (FT.Sync.isConfigured()) {
          try {
            const up = await uploadOriginal(trip, date, photoId, file);
            if (up.ok && up.fileId) {
              FT.Store.updatePhotoMeta(trip, photoId, { driveFileId: up.fileId, driveName: up.name, origKb: up.kb });
              result.uploaded++;
            }
          } catch (e) {
            result.failed++;
            result.errors.push(e.message || String(e));
          }
        }
      } catch (e) {
        result.failed++;
        result.errors.push(e.message || String(e));
      }
    }
    // v1.1.9 — 원본 올리기로 붙은 driveFileId 를 바로 드라이브에 반영 (3초 지연으로 빠지기 전에 한 번 밀어 둠)
    if (result.uploaded > 0 && driveReady() && FT.Sync && FT.Sync.pushNow) {
      try { Promise.resolve(FT.Sync.pushNow({ silent: true })).catch(() => {}); } catch (e) { /* ignore */ }
    }
    return result;
  }

  /** '원본 보기' — 드라이브에서 그때그때 받아 메모리 ObjectURL 로만 (닫으면 revoke) */
  async function getOriginalUrl(photo) {
    if (!photo) throw new Error('사진 정보가 없어요');
    if (photo.demo) throw new Error('예시 사진이라 원본은 없어요');
    if (!photo.driveFileId) throw new Error('이 사진은 드라이브에 원본이 없어서 썸네일만 볼 수 있어요');
    if (!FT.Sync.isConfigured()) throw new Error('설정(⚙️)에서 Apps Script 주소와 가족 코드를 넣으면 원본을 볼 수 있어요');
    const data = await FT.Sync.getJson({ action: 'photo_get', fileId: photo.driveFileId }, 90000);
    if (!data.dataBase64) throw new Error('드라이브에서 원본을 받지 못했어요');
    const blob = b64ToBlob(data.dataBase64, data.mime || 'image/jpeg');
    const url = blobToObjectUrl(blob);
    return { url: url, mime: data.mime || 'image/jpeg', kb: Math.round(blob.size / 1024), name: data.name || photo.driveName || '' };
  }

  /* ------------------------------------------------ v1.2.0 · 아이 패드 원본 직접 보기
     아이 패드는 저장공간이 넉넉해서 대표 사진을 가벼운 썸네일(480px) 대신 내 드라이브의 원본 그대로 보여 준다.
     · 원본은 내 구글 드라이브(photo_get)에서만 받아 온다 (AI·외부 전송 0)
     · 한 번 받은 원본 Blob 은 IndexedDB('originals')와 메모리(오브젝트 URL)에 캐시해 오프라인에서도 원본이 보인다
     · 폰 어른 모드는 예전처럼 가벼운 썸네일 먼저 + '원본 보기' 버튼만 (여기 함수는 아이 모드에서만 부른다) */
  const kidOrigCache = new Map();   // photoId → { url, driveFileId }
  const kidOrigPending = new Map(); // driveFileId → Promise<photoId|false>
  const kidOrigFailed = new Set();  // 이번 실행에서 원본 받기에 실패한 driveFileId (자동 재시도 반복 방지 · 버튼 누르면 다시)
  let kidWarmRunning = false;

  function peekKidOriginal(photoId) {
    if (!photoId) return '';
    const hit = kidOrigCache.get(photoId);
    return hit ? hit.url : '';
  }

  async function ensureKidOriginalCache(photo, tripId) {
    if (!photo || !photo.id) return '';
    const memHit = kidOrigCache.get(photo.id);
    if (memHit && memHit.driveFileId === photo.driveFileId) return memHit.url;
    // IndexedDB 캐시 확인 (오프라인에서도 바로)
    try {
      const rec = await idbGet('originals', photo.id);
      if (rec && rec.blob && rec.driveFileId === photo.driveFileId) {
        const url = URL.createObjectURL(rec.blob);
        kidOrigCache.set(photo.id, { url: url, driveFileId: photo.driveFileId });
        return url;
      }
    } catch (e) { /* 캐시 없음 */ }
    if (photo.demo || !photo.driveFileId) return '';
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return '';
    if (!driveReady()) return '';
    if (kidOrigFailed.has(photo.driveFileId)) return '';
    let promise = kidOrigPending.get(photo.driveFileId);
    if (!promise) {
      promise = (async () => {
        try {
          const data = await FT.Sync.getJson({ action: 'photo_get', fileId: photo.driveFileId }, 90000);
          if (!data || !data.dataBase64) return false;
          const blob = b64ToBlob(data.dataBase64, data.mime || 'image/jpeg');
          const url = URL.createObjectURL(blob);
          kidOrigCache.set(photo.id, { url: url, driveFileId: photo.driveFileId });
          try { await idbPut('originals', { id: photo.id, blob: blob, tripId: tripId || '', driveFileId: photo.driveFileId, at: Date.now() }); } catch (e) { /* 메모리 캐시만 */ }
          return photo.id;
        } catch (e) { kidOrigFailed.add(photo.driveFileId); return false; }
      })();
      kidOrigPending.set(photo.driveFileId, promise);
      promise.finally(() => { kidOrigPending.delete(photo.driveFileId); });
    }
    const got = await promise;
    if (got) return peekKidOriginal(photo.id);
    return '';
  }

  /** 아이 모드용 — 캐시(메모리·IndexedDB)부터 보고, 없으면 드라이브에서 받아 원본 오브젝트 URL 을 돌려 준다.
      '원본 보기'의 getOriginalUrl 과 달리 이 URL 은 사진 창을 닫아도 회수하지 않는 세션·기기 캐시다. */
  async function getKidOriginalUrl(trip, photo) {
    if (!photo || !photo.id) return '';
    const peek = peekKidOriginal(photo.id);
    if (peek) return peek;
    if (photo.driveFileId) kidOrigFailed.delete(photo.driveFileId); // 버튼으로 다시 시도할 때는 한 번 더
    return await ensureKidOriginalCache(photo, trip ? trip.id : '');
  }

  /** 아이 모드에 들어갈 때 이 여행 사진들의 원본을 조용히 미리 받아 둔다 (2장씩 · 실패는 무시) */
  async function loadKidOriginals(trip, opts) {
    if (!trip) return 0;
    const o = opts || {};
    if (kidWarmRunning) return 0;
    kidWarmRunning = true;
    let got = 0;
    try {
      const ids = Object.keys(trip.photos || {});
      // 지금 보던 날의 대표 사진 → 나머지 순서
      const first = [];
      const rest = [];
      const curDay = o.day || '';
      const repIds = new Set(((trip.itinerary || []).filter((it) => it && it.date === curDay).map((it) => it.repPhotoId)).filter(Boolean));
      ids.forEach((id) => {
        const p = trip.photos[id];
        if (!p || p.demo || !p.driveFileId) return;
        if (peekKidOriginal(id)) return;
        if (repIds.has(id)) first.push(p); else rest.push(p);
      });
      const queue = first.concat(rest);
      let cursor = 0;
      async function worker() {
        while (true) {
          const idx = cursor++;
          if (idx >= queue.length) return;
          const url = await ensureKidOriginalCache(queue[idx], trip.id);
          if (url) {
            got++;
            if (typeof o.onUpdate === 'function') { try { o.onUpdate(); } catch (e) { /* ignore */ } }
          }
        }
      }
      const workers = [];
      const n = Math.min(2, queue.length);
      for (let k = 0; k < n; k++) workers.push(worker());
      await Promise.all(workers);
    } finally { kidWarmRunning = false; }
    return got;
  }

  /** IndexedDB 에서 원본 캐시만 확인 (네트워크 없이 · 앱 열 때 먼저 불러오기용) */
  async function peekKidOriginalFromIdb(photo) {
    if (!photo || !photo.id || !photo.driveFileId) return '';
    const memHit = kidOrigCache.get(photo.id);
    if (memHit && memHit.driveFileId === photo.driveFileId) return memHit.url;
    try {
      const rec = await idbGet('originals', photo.id);
      if (rec && rec.blob && rec.driveFileId === photo.driveFileId) {
        const url = URL.createObjectURL(rec.blob);
        kidOrigCache.set(photo.id, { url: url, driveFileId: photo.driveFileId });
        return url;
      }
    } catch (e) { /* ignore */ }
    return '';
  }

  function dropKidOriginal(photoId) {
    const hit = kidOrigCache.get(photoId);
    if (hit) { try { URL.revokeObjectURL(hit.url); } catch (e) { /* ignore */ } kidOrigCache.delete(photoId); }
  }

  async function deletePhoto(trip, itemId, photoId) {
    const photo = trip.photos ? trip.photos[photoId] : null;
    thumbCache.delete(photoId);
    await idbDel('thumbs', photoId);
    dropKidOriginal(photoId);
    try { await idbDel('originals', photoId); } catch (e) { /* ignore */ }
    FT.Store.removePhotoMeta(trip, itemId, photoId);
    if (photo && photo.driveFileId && FT.Sync.isConfigured()) {
      try { await FT.Sync.postJson({ action: 'photo_delete', fileId: photo.driveFileId }, 15000); } catch (e) { /* 원본 정리는 다음에 */ }
    }
  }

  FT.Photos = {
    makeThumb: makeThumb, fileToDataUrl: fileToDataUrl, kbOfDataUrl: kbOfDataUrl,
    peekThumb: peekThumb, peekCapture: peekCapture,
    putThumb: putThumb, getThumb: getThumb, putCapture: putCapture, getCapture: getCapture,
    deleteCapture: deleteCapture, preload: preload, purgeTrip: purgeTrip,
    uploadCapture: uploadCapture, restoreCaptures: restoreCaptures, backupMissingCaptures: backupMissingCaptures,
    restoreItemPhotos: restoreItemPhotos,
    peekKidOriginal: peekKidOriginal, getKidOriginalUrl: getKidOriginalUrl, loadKidOriginals: loadKidOriginals,
    peekKidOriginalFromIdb: peekKidOriginalFromIdb, dropKidOriginal: dropKidOriginal,
    addPhotosToItem: addPhotosToItem, uploadOriginal: uploadOriginal, getOriginalUrl: getOriginalUrl,
    deletePhoto: deletePhoto, releaseUrl: releaseUrl, releaseAll: releaseAll, openUrlCount: openUrlCount
  };
})(window.FT = window.FT || {});
