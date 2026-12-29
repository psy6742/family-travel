/* ============================================================
   ui-kid.js — 아이 모드 v1.1 (아이패드 가로 1180×690 · 1180×820)
     · 일정/여행 탭: 하루 일정 1장씩 크게(‹ › 스와이프 + ● ○ 점 + 1 / 4)
                    · 오른쪽 1/3 '오늘의 생각' 일기장 고정
                    · 아이 모드 카드에는 시간 + 장소 이름만 (메모 숨김)
                    · 대표 사진 고르기(썸네일) + 📷 사진 찍기/올리기 유지
                    · 상단 중앙 탭 '일정' → '여행', 다시 누르면 전체 여행 목록
                    · 기본 표시 여행 규칙: 여행 중 → 가장 가까운 예정 → 가장 직전
     · 추억 지도 탭: 대한민국 중심 세계지도(동아시아 확대경 제거)
                    · 시·도 + 시·군·구 행정구역 경계 우리나라 지도
                    · 두 손가락 핀치 확대/축소 + 한 손가락 패닝 + ＋/－/전체 보기
                    · 가본 나라(연한 세이지) vs 가본 지역(진한 포레스트 핀)
     · 아이 모드 전용 CSS는 <style id="ft-kid-v11-style"> 하나로만 주입 (v1.1)
   ============================================================ */
(function (FT) {
  'use strict';
  const S = FT.Store;
  const esc = S.esc;
  const A = FT.Actions = FT.Actions || {};
  function ui() { return FT.App.ui; }
  function trip() { return S.currentTrip(); }
  function geo() {
    return window.FT_GEO || {
      world: { w: 1000, h: 394.44, latTop: 84, latBot: -58, centerLon: 127.5 },
      korea: { w: 760, h: 824, lon0: 124.6, lon1: 130.95, lat0: 33.1, lat1: 38.65, cosm: 0.806, scale: 140, offX: 0, offY: 0 },
      countries: [], koreaRegions: [], catalog: []
    };
  }
  function imgOf(p) {
    if (!p) return '';
    if (p.demo && p.src) return p.src;
    return FT.Photos.peekThumb(p.id) || '';
  }

  /* ========================================================== v1.1 CSS (한 번만 주입) */
  const STYLE_ID = 'ft-kid-v11-style';
  const CSS = `
/* ---------- 전체 틀 스크롤 잠금 (아이패드 가로 1000px 이상) ---------- */
@media (min-width: 1000px){
  html.kv11-kid, html.kv11-kid body{height:100%;min-height:0;overflow:hidden;overscroll-behavior:none}
  html.kv11-kid body{position:relative}
  html.kv11-kid .app{height:100dvh;min-height:0;overflow:hidden}
  html.kv11-kid .shell{height:100dvh;max-width:none;padding:0;min-height:0;overflow:hidden}
  html.kv11-kid .pad{height:100dvh;max-height:100dvh;overflow:hidden}
  html.kv11-kid .kv11-main .diary{width:clamp(300px, 30%, 380px)}
}

/* ---------- 상단 '여행' 탭 꾸밈 ---------- */
.kv11-tab-caret{font-size:12px;margin-left:-3px;opacity:.75;transform:translateY(1px)}

/* ---------- 일정: 왼쪽 2/3 1장씩 크게 ---------- */
.kv11-sched .date-strip{flex:none}
.kv11-stagecol{flex:1;min-width:0;min-height:0;display:flex;flex-direction:column;gap:8px}
.kv11-stage{position:relative;flex:1;min-height:0;min-width:0;border-radius:26px;overflow:hidden;touch-action:pan-y;user-select:none;-webkit-user-select:none}
.kv11-card{height:100%;display:flex;flex-direction:column;min-height:0;min-width:0;background:var(--card);border:1px solid var(--line);border-radius:26px;padding:14px 16px 14px;box-shadow:var(--shadow-lift);transition:transform .2s ease;will-change:transform}
.kv11-card.dragging{transition:none}
.kv11-card img{pointer-events:none;-webkit-user-drag:none;user-drag:none}
.kv11-card .kc-head{gap:10px}
.kv11-card .kc-head h3{font-size:27px;line-height:1.2;flex:1}
.kv11-card .kc-time{height:34px;padding:0 13px;border-radius:12px;font-size:19px}
.kv11-card .kc-time.none{font-size:14px}
.kv11-card .kc-photo{margin-top:10px;border-radius:20px;min-height:0;flex:1}
.kv11-card .kc-photo img{object-position:center}
.kv11-card .kc-rep{height:28px;font-size:13px;padding:0 11px;left:10px;top:10px}
.kv11-card .kc-count{font-size:12px;height:26px;right:10px;bottom:10px;padding:0 10px}
.kv11-card .kc-photo.empty .cam{width:72px;height:72px;font-size:34px}
.kv11-card .kc-photo.empty b{font-size:20px}
.kv11-card .kc-photo.empty span{font-size:14px}
.kv11-foot{flex:none;display:flex;align-items:flex-end;gap:12px;margin-top:10px;min-width:0}
.kv11-foot .kc-pick{flex:1;min-width:0;margin-top:0}
.kv11-foot .kc-picklabel{font-size:12.5px}
.kv11-foot .kc-thumbs{margin-top:6px;gap:8px}
.kv11-foot .kc-th{width:52px;height:52px;border-radius:14px}
.kv11-foot .kc-pickhint{height:52px;margin-top:6px;font-size:12.5px}
.kv11-foot .kc-btn{flex:none;margin-top:0;height:52px;padding:0 20px;border-radius:16px;font-size:16px;width:auto;min-width:188px}
/* v1.1.9 — 일정 카드 좌측 하단 🧭 일정 버튼 (오른쪽 📷 사진 찍기/올리기와 높이·모서리 균형) */
.kv11-schedmap{flex:none;height:52px;padding:0 16px;border-radius:16px;background:#FDF4EF;border:1.5px solid #F0CDBD;color:var(--deep);font-family:'MapoPeacefull',sans-serif;font-size:16px;font-weight:700;line-height:1;display:inline-flex;align-items:center;justify-content:center;gap:6px;white-space:nowrap;box-shadow:0 1px 2px rgba(92,50,32,.05)}
.kv11-schedmap .ti{font-family:'Noto Color Emoji',sans-serif;font-size:18px;line-height:1}
.kv11-schedmap:hover{background:#fff;border-color:var(--main)}
.kv11-schedmap:active{transform:scale(.97)}
/* v1.2.0 — 🧭 일정 버튼을 카드 제목 줄(시간·장소) 오른쪽 끝으로: 제목 줄 안에서는 알약 크기 */
.kv11-card .kc-head .kv11-schedmap{height:36px;padding:0 13px;border-radius:13px;font-size:15px;gap:4px;margin-left:2px;background:#FDF4EF}
.kv11-card .kc-head .kv11-schedmap .ti{font-size:17px}
.kv11-card .kc-head h3{min-width:0}
.kv11-empty-map{display:flex;justify-content:flex-start;padding:0 2px}
.sug.sug-scroll{max-height:176px;overflow-y:auto;-webkit-overflow-scrolling:touch;padding-right:3px;padding-bottom:2px}
.kv11-pager.empty-pager{justify-content:flex-start;padding-left:2px}
/* v1.1.9 — 다른 기기에서 사진을 복원하는 동안(빈 회색 네모 대신) 잠김 안내 */
.kc-photo.loading{background:linear-gradient(100deg,#FAEAE2 30%,#FEF6F1 50%,#FAEAE2 70%);background-size:200% 100%;animation:kvLoadShimmer 1.4s linear infinite}
.kc-photo .kc-loading{position:absolute;inset:0;display:grid;place-items:center;font-family:'MapoPeacefull',sans-serif;font-size:15px;font-weight:700;color:#A07F72}
.kc-photo.loading .kc-count,.kc-photo.loading .kc-rep{z-index:2}
.kc-th.loading{background:linear-gradient(100deg,#FAEAE2 30%,#FEF6F1 50%,#FAEAE2 70%);background-size:200% 100%;animation:kvLoadShimmer 1.4s linear infinite}
@keyframes kvLoadShimmer{0%{background-position:200% 0}100%{background-position:-200% 0}}
.kv11-arrow{position:absolute;top:50%;transform:translateY(-50%);z-index:6;width:58px;height:88px;border-radius:22px;background:rgba(255,255,255,.93);border:1.5px solid var(--line);box-shadow:0 8px 18px -8px rgba(92,50,32,.38);color:var(--deep);font-size:46px;line-height:1;display:grid;place-items:center;font-family:'MapoPeacefull',sans-serif;padding-bottom:7px}
.kv11-arrow:hover{background:#fff;border-color:var(--main)}
.kv11-arrow:active{transform:translateY(-50%) scale(.96)}
.kv11-arrow.prev{left:10px}
.kv11-arrow.next{right:10px}
.kv11-pager{flex:none;min-height:36px;display:flex;align-items:center;justify-content:center;gap:14px;padding:0 4px}
.kv11-pdots{display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:7px;max-width:460px}
.kv11-pdot{width:11px;height:11px;border-radius:50%;background:#E6C6B8;border:0;padding:0;transition:all .16s ease}
.kv11-pdot.on{width:28px;border-radius:999px;background:var(--deep)}
.kv11-pcount{font-size:14px;font-weight:700;color:var(--deep);background:var(--soft);border-radius:999px;padding:3px 12px;white-space:nowrap;font-variant-numeric:tabular-nums}
.kv11-stagecol .kid-empty{flex:1}

/* ---------- 추억 지도: 확대/축소 + 핀/라벨 ---------- */
.kv11-mapcanvas{position:relative;overflow:hidden}
.kv11-map-view{position:absolute;inset:0;overflow:hidden;border-radius:22px;background:var(--map-sea);touch-action:none;user-select:none;-webkit-user-select:none;cursor:grab}
.kv11-map-view.dragging{cursor:grabbing}
.kv11-map-stage{position:absolute;left:0;top:0;width:100%;height:100%;transform-origin:0 0;will-change:transform}
.kv11-map-stage > svg.world-svg,.kv11-map-stage > svg.korea-svg{display:block;width:100%;height:100%}
.kv11-map-view .world-svg path{fill:var(--map-land);stroke:var(--map-stroke);stroke-width:.55px;stroke-linejoin:round;fill-rule:evenodd;vector-effect:non-scaling-stroke;cursor:pointer;transition:fill .15s ease}
.kv11-map-view .world-svg path.vis-country{fill:#F3C9B6;stroke:#D89A82;stroke-width:.7px}
.kv11-map-view .world-svg path:hover{fill:#FBEDE4}
.kv11-map-view .world-svg path.vis-country:hover{fill:#EFC2B0}
.kv11-map-view .world-svg rect.ocean,.kv11-map-view .world-svg path.ocean{fill:var(--map-sea);stroke:none;cursor:default}
/* v1.2.0 — 우리나라 지도: 시·군 168개 단위(구로 나뉜 시는 구 경계를 합쳐 시 하나) — 누르면 그 시·군만 색칠 */
.kv11-map-view .korea-svg path.kunit{fill:var(--map-land);stroke:#E6D6CB;stroke-width:.9px;stroke-linejoin:round;fill-rule:evenodd;vector-effect:non-scaling-stroke;cursor:pointer;transition:fill .15s ease}
.kv11-map-view .korea-svg path.kunit:hover{fill:#FBEDE4}
.kv11-map-view .korea-svg path.kunit.vis-region{fill:var(--map-visit);stroke:var(--map-visit-line);stroke-width:1.1px}
.kv11-map-view .korea-svg path.kunit.vis-region:hover{fill:#B8533A}
.kv11-map-view .korea-svg path.kprovb{fill:none!important;stroke:#B99C8D;stroke-width:1.5px;stroke-opacity:.72;stroke-linejoin:round;vector-effect:non-scaling-stroke;pointer-events:none;cursor:default}
.kv11-map-view .korea-svg path.nk{fill:#F4EEE8;stroke:#E6DCD3;stroke-width:1px;cursor:default;fill-rule:evenodd;pointer-events:none}

.kv11-overlay{position:absolute;inset:0;pointer-events:none;z-index:4;overflow:hidden}
.kv11-lines{position:absolute;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none}
.kv11-lines line{stroke:#9C4A33;stroke-width:1.1;stroke-linecap:round;vector-effect:non-scaling-stroke;stroke-opacity:.6}
.kv11-nodes{position:absolute;inset:0}
.kv11-node{position:absolute;width:0;height:0}
/* v1.1.9 — 라벨·핀은 확대되는 stage 밖(화면 좌표 오버레이)에 두어 글자가 늘 선명하게 그려진다.
   확대 배율(--lz) 만큼 글자 크기·주변 여백을 키워 칼같이 큰 라벨로 보인다. */
.kv11-pin{position:absolute;left:0;top:0;width:0;height:0;padding:0;border:0;background:none;pointer-events:none;display:block}
.kv11-pin i{position:absolute;left:0;top:0;width:calc(14px * var(--lz,1));height:calc(14px * var(--lz,1));box-sizing:border-box;border-radius:50%;background:#8A3C28;border:2px solid #FFFFFF;box-shadow:0 0 0 1.6px #8A3C28,0 2px 5px rgba(70,35,22,.38);transform:translate(-50%,-50%);transform-origin:center;display:block;pointer-events:auto;cursor:pointer}
.kv11-pin-country i{width:calc(12px * var(--lz,1));height:calc(12px * var(--lz,1));background:#E0A085;box-shadow:0 0 0 1.5px #B86348,0 2px 4px rgba(70,35,22,.28)}
.kv11-tag{position:absolute;left:var(--dx,16px);top:var(--dy,0px);transform:translate(-50%,-50%);display:block;white-space:nowrap;font-family:'MapoPeacefull',sans-serif;font-size:calc(12.5px * var(--lz,1));font-weight:700;line-height:1;padding:calc(4px * var(--lz,1)) calc(8px * var(--lz,1)) calc(5px * var(--lz,1));border-radius:calc(9px * var(--lz,1));background:rgba(255,255,255,.97);color:#5A2A1C;border:calc(1.5px * var(--lz,1)) solid #8A3C28;box-shadow:0 2px 6px -1px rgba(70,35,22,.3);pointer-events:auto;cursor:pointer}
.kv11-pin-country .kv11-tag{border-color:#C58F7B;color:#8A4130;background:rgba(255,250,246,.97);font-size:calc(12px * var(--lz,1))}
.kv11-pin:hover .kv11-tag,.kv11-pin:focus-visible .kv11-tag{background:#8A3C28;color:#FFFFFF}
.kv11-klabel{position:absolute;left:var(--dx,0px);top:var(--dy,0px);transform:translate(-50%,-50%);white-space:nowrap;line-height:1;display:block}
.kv11-klabel.kv11-prov{font-family:'MapoPeacefull',sans-serif;font-size:calc(14px * var(--lz,1));font-weight:700;color:#A98D80;letter-spacing:.05em;text-shadow:0 1px 0 rgba(255,255,255,.85),0 -1px 0 rgba(255,255,255,.85);pointer-events:none;z-index:2}
.kv11-klabel.kv11-prov.on{color:#FFFFFF;text-shadow:0 1px 2px rgba(70,35,22,.65)}
.kv11-klabel.kv11-city{font-family:'MapoPeacefull',sans-serif;font-size:calc(12px * var(--lz,1));font-weight:700;color:#5A3425;background:rgba(255,255,255,.95);border:calc(1.5px * var(--lz,1)) solid #E5C9BC;border-radius:999px;padding:calc(3px * var(--lz,1)) calc(8px * var(--lz,1)) calc(4px * var(--lz,1));box-shadow:0 2px 5px -2px rgba(92,50,32,.32);pointer-events:auto;cursor:pointer;z-index:3}
.kv11-klabel.kv11-city:hover{border-color:#8A3C28}
.kv11-klabel.kv11-city.on{background:#8A3C28;border-color:#8A3C28;color:#FFFFFF}

.kv11-zoombtns{position:absolute;right:10px;bottom:10px;z-index:8;display:flex;gap:6px;align-items:center}
.kv11-zoombtns button{height:38px;min-width:38px;padding:0 11px;border-radius:13px;background:rgba(255,255,255,.96);border:1.5px solid var(--line);color:var(--deep);font-size:20px;font-weight:700;line-height:1;display:inline-flex;align-items:center;justify-content:center;box-shadow:0 4px 10px -4px rgba(92,50,32,.4);font-family:'MapoPeacefull',sans-serif}
.kv11-zoombtns button.reset{font-size:12.5px;padding:0 13px}
.kv11-zoombtns button:hover{background:#fff;border-color:var(--main)}
.kv11-zoombtns button:active{transform:scale(.96)}
.kv11-zoomhint{position:absolute;left:12px;top:10px;z-index:8;font-size:11px;font-weight:700;color:#3F6E8C;background:rgba(255,255,255,.86);border:1px solid #C3D9E6;border-radius:999px;padding:3px 10px;pointer-events:none;white-space:nowrap}
.kv11-map-view .canvas-hint{z-index:8;max-width:calc(100% - 210px);overflow:hidden;text-overflow:ellipsis}
.kv11-legend .sw-visit{background:#8A3C28;border-color:#8A3C28}
.kv11-legend .sw-country{background:#F3C9B6;border-color:#D89A82}

/* ---------- 우측 하단 '다음엔 어디로 갈까?' 정확히 두 줄 ---------- */
.kv11-next{align-items:center}
.kv11-next .kv11-next-txt{display:flex;flex-direction:column;gap:1px;min-width:0}
.kv11-next .kv11-next-txt span{display:block;white-space:nowrap;font-family:'MapoPeacefull',sans-serif;font-weight:700;font-size:19px;line-height:1.22;color:#5E4B18}

/* ---------- 여행 고르기 시트 ---------- */
.kv11-tp-list{display:flex;flex-direction:column;gap:11px}
.kv11-tp-group{display:flex;flex-direction:column;gap:6px}
.kv11-tp-gh{display:flex;align-items:center;gap:6px;font-family:'MapoPeacefull',sans-serif;font-size:15px;color:var(--ink);padding:2px 2px 0}
.kv11-tp-gh em{font-style:normal;font-size:11.5px;font-weight:700;color:var(--deep);background:var(--soft);border-radius:999px;padding:1px 8px}
.kv11-tp-item{display:flex;align-items:center;gap:10px;width:100%;text-align:left;padding:9px 11px;border-radius:16px;background:var(--card);border:1.5px solid var(--line);box-shadow:0 2px 4px rgba(92,50,32,.04)}
.kv11-tp-item.on{border-color:var(--main);background:#FDF2EC;box-shadow:0 0 0 2px rgba(194,90,61,.18)}
.kv11-tp-ico{width:38px;height:38px;flex:none;border-radius:12px;background:var(--soft);display:grid;place-items:center;font-size:19px}
.kv11-tp-txt{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px}
.kv11-tp-txt b{font-size:14px;font-weight:700;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.kv11-tp-txt small{font-size:11px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.kv11-tp-badge{flex:none;font-size:11px;font-weight:700;border-radius:999px;padding:3px 9px;white-space:nowrap}
.kv11-tp-badge.ongoing{background:#FBE3D8;color:#8A3C28}
.kv11-tp-badge.upcoming{background:#E3EEF5;color:#3F7192}
.kv11-tp-badge.past{background:#FBF1EB;color:var(--muted)}
.kv11-tp-foot{font-size:11.5px;color:var(--muted);text-align:center;margin-top:10px;line-height:1.4}
`;
  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = CSS;
    (document.head || document.documentElement).appendChild(st);
  }
  function syncLock() {
    const on = !!(document.body && document.body.getAttribute('data-mode') === 'kid' && window.innerWidth >= 1000);
    document.documentElement.classList.toggle('kv11-kid', on);
  }
  let lockWired = false;
  function wireLock() {
    if (lockWired) return;
    lockWired = true;
    window.addEventListener('resize', syncLock);
    if (typeof MutationObserver !== 'undefined' && document.body) {
      new MutationObserver(syncLock).observe(document.body, { attributes: true, attributeFilter: ['data-mode'] });
    }
  }

  /* ========================================================== 지도 좌표 helpers */
  function centerLon() { const G = geo().world; return G && G.centerLon != null ? G.centerLon : 127.5; }
  function wrapLon(lon) { return ((lon - centerLon() + 180) % 360 + 360) % 360 - 180; }
  function worldSvgPt(lon, lat) {
    const G = geo().world;
    const x = (wrapLon(lon) + 180) / 360 * G.w;
    const latc = Math.max(G.latBot, Math.min(G.latTop, lat));
    const y = (G.latTop - latc) / (G.latTop - G.latBot) * G.h;
    return { x: x, y: y };
  }
  function worldPct(lon, lat) { const G = geo().world; const p = worldSvgPt(lon, lat); return { x: p.x / G.w * 100, y: p.y / G.h * 100 }; }
  function lensPct() { return { x: 0, y: 0, inside: false }; } // v1.1: 확대경 제거 (호환용)
  function koreaSvgPt(lon, lat) {
    const K = geo().korea;
    return { x: K.offX + (lon - K.lon0) * K.cosm * K.scale, y: K.offY + (K.lat1 - lat) * K.scale };
  }
  function koreaPct(lon, lat) { const K = geo().korea; const p = koreaSvgPt(lon, lat); return { x: p.x / K.w * 100, y: p.y / K.h * 100 }; }

  /* ========================================================== 기본 여행 규칙 */
  const TRIP_STATE_BASE = 'ft_kid_v11_trip_';
  function tripStateKey() { return TRIP_STATE_BASE + (S.isDemo() ? 'demo' : 'real'); }
  function readTripState() { try { const o = JSON.parse(localStorage.getItem(tripStateKey()) || 'null'); return o && typeof o === 'object' ? o : null; } catch (e) { return null; } }
  function writeTripState(o) { try { localStorage.setItem(tripStateKey(), JSON.stringify(o)); } catch (e) { /* 저장 못 해도 동작 */ } }
  function tripRange(t) {
    const a = t.start || t.startDate || ''; const b = t.end || t.endDate || a;
    return a <= b ? { s: a, e: b } : { s: b, e: a };
  }
  /** 기본 표시 여행 규칙 (순수 함수 — 단위 테스트용):
   *  1순위 지금 여행 중 (start <= today <= end)
   *  2순위 가장 가까운 예정 (start > today 중 start가 가장 이른 여행)
   *  3순위 가장 직전 (end < today 중 end가 가장 늦은 여행) */
  function pickDefaultTrip(trips, today) {
    const list = (Array.isArray(trips) ? trips : []).filter((t) => t && (t.start || t.startDate) && (t.end || t.endDate));
    if (!list.length) return null;
    const items = list.map((t) => ({ t: t, r: tripRange(t) }));
    const ongoing = items.filter((x) => x.r.s <= today && today <= x.r.e)
      .sort((a, b) => (a.r.s < b.r.s ? 1 : a.r.s > b.r.s ? -1 : (a.r.e < b.r.e ? -1 : a.r.e > b.r.e ? 1 : 0)));
    if (ongoing.length) return ongoing[0].t;
    const upcoming = items.filter((x) => x.r.s > today)
      .sort((a, b) => (a.r.s < b.r.s ? -1 : a.r.s > b.r.s ? 1 : (a.r.e < b.r.e ? -1 : a.r.e > b.r.e ? 1 : 0)));
    if (upcoming.length) return upcoming[0].t;
    const past = items.filter((x) => x.r.e < today)
      .sort((a, b) => (a.r.e > b.r.e ? -1 : a.r.e < b.r.e ? 1 : (a.r.s > b.r.s ? -1 : a.r.s < b.r.s ? 1 : 0)));
    if (past.length) return past[0].t;
    return list[0];
  }
  let applyingTrip = false;
  /** 직접 고른 적이 없으면 기본 규칙으로 여행을 고른다. 바뀌었으면 true */
  function applyDefaultTrip() {
    if (applyingTrip) return false;
    const st = S.state();
    const trips = (st && st.trips) || [];
    if (!trips.length) return false;
    const today = S.todayIso();
    const curId = st.currentTripId;
    const saved = readTripState();
    if (saved && saved.picked && trips.some((t) => t.id === saved.picked)) {
      if (curId === saved.picked) return false;
      if (trips.some((t) => t.id === curId)) { writeTripState({ picked: curId }); return false; } // 어른 모드에서 직접 고른 여행 존중
    } else if (saved && saved.auto && trips.some((t) => t.id === saved.auto)) {
      if (curId !== saved.auto && trips.some((t) => t.id === curId)) { writeTripState({ picked: curId }); return false; }
    }
    const def = pickDefaultTrip(trips, today);
    if (!def) return false;
    if (def.id !== curId) {
      applyingTrip = true;
      try { S.setCurrentTrip(def.id); } finally { applyingTrip = false; }
      writeTripState({ auto: def.id });
      return true;
    }
    writeTripState({ auto: def.id });
    return false;
  }

  /* ========================================================== 일정 탭 */
  /** v1.1.6 — 아이 모드 일정은 여행 날짜(t.days)에 실제로 들어 있는 항목만. 어른 모드 📌 미정(date:'undecided')은 절대 섞지 않는다 */
  function kidDayItems(t, day) {
    if (!t || !day) return [];
    if ((t.days || []).indexOf(day) < 0) return [];
    return S.dayItems(t, day).filter((it) => it && it.date === day && (t.days || []).indexOf(it.date) >= 0 && !(S.isUndecided && S.isUndecided(it)));
  }
  function clampItem(i, n) {
    if (!n || n < 1) return 0;
    let v = parseInt(i, 10);
    if (!isFinite(v)) v = 0;
    return ((v % n) + n) % n;
  }
  function flushDiary(t) {
    const ta = document.getElementById('diaryInput');
    if (!ta || !t) return;
    const day = ui().day;
    t.diaries = t.diaries || {};
    if ((t.diaries[day] || '') !== ta.value) {
      t.diaries[day] = ta.value;
      t.diaryAt = (t.diaryAt && typeof t.diaryAt === 'object') ? t.diaryAt : {};
      t.diaryAt[day] = Date.now();
      S.saveQuiet();
    }
  }
  function stepItem(delta) {
    const t = trip();
    if (!t) return;
    const items = kidDayItems(t, ui().day);
    if (items.length < 2) return;
    flushDiary(t);
    const cur = clampItem(ui().kidItem, items.length);
    ui().kidItem = clampItem(cur + delta, items.length);
    FT.App.render();
  }

  /** v1.1.9 — 일정 카드 좌측 하단 🧭 일정 버튼 (누르면 아이 모드 읽기 전용 🗺️ 일정 지도) */
  function kidMapBtnHTML() {
    return '<button class="kv11-schedmap" type="button" data-act="kid-map-open" aria-label="일정 지도 열기" title="일정 지도 열기"><span class="ti">🧭</span>일정</button>';
  }

  /** 하루 일정 1장 — 시간 + 장소 이름만 (메모는 숨김), 대표 사진 크게 */
  function kidSlideCard(t, it) {
    const photos = (it.photoIds || []).map((id) => t.photos[id]).filter(Boolean);
    const rep = (it.repPhotoId && photos.find((p) => p.id === it.repPhotoId)) || photos[0] || null;
    // v1.2.0 — 아이 패드는 대표 사진을 내 드라이브의 '원본 그대로' 보여 준다 (받아 둔 원본 캐시가 있으면 바로, 없으면 썸네일 먼저 → 도착하면 교체)
    const origUrl = (rep && FT.Photos.peekKidOriginal) ? FT.Photos.peekKidOriginal(rep.id) : '';
    const repSrc = rep ? (origUrl || imgOf(rep)) : '';
    let photoHTML;
    if (rep) {
      // v1.1.9 — 다른 기기에서 올린 사진은 드라이브에서 자동으로 받아 오는 동안(빈 회색 네모 대신) 불러오는 중 모양으로 보여 준다
      photoHTML = '<button class="kc-photo' + (repSrc ? '' : ' loading') + (origUrl ? ' is-orig' : '') + '" type="button" data-act="open-photo" data-item="' + it.id + '" data-photo="' + rep.id + '" data-kid="1" aria-label="사진 크게 보기">' +
        (repSrc ? '<img src="' + esc(repSrc) + '" alt="' + esc(it.place) + '"' + (origUrl ? ' data-orig="1"' : '') + '>' : '<span class="kc-loading">🖼 사진 불러오는 중…</span>') +
        '<span class="kc-rep">' + (origUrl ? '📷 원본 사진' : '⭐ 대표 사진') + '</span>' +
        '<span class="kc-count">🖼 사진 ' + photos.length + '장</span></button>';
    } else {
      photoHTML = '<div class="kc-photo empty"><div class="cam">📷</div><b>아직 사진이 없어요</b><span>사진을 찍거나 올려 보세요!</span></div>';
    }
    const maxTh = 5;
    const thumbs = photos.slice(0, maxTh).map((p) => {
      const on = rep && p.id === rep.id;
      const thSrc = imgOf(p);
      return '<button class="kc-th' + (on ? ' on' : '') + (thSrc ? '' : ' loading') + '" type="button" data-act="kid-set-rep" data-item="' + it.id + '" data-photo="' + p.id + '" aria-label="대표 사진 고르기">' + (thSrc ? '<img src="' + esc(thSrc) + '" alt="">' : '') + '</button>';
    }).join('');
    const pick = photos.length
      ? '<div class="kc-pick"><div class="kc-picklabel">대표 사진 고르기</div><div class="kc-thumbs">' + thumbs +
        (photos.length > maxTh ? '<span class="kv11-more">+' + (photos.length - maxTh) + '</span>' : '') + '</div></div>'
      : '<div class="kc-pick"><div class="kc-picklabel">대표 사진 고르기</div><div class="kc-pickhint">🖼 사진을 올리면 여기서 대표 사진을 골라요</div></div>';
    const btnCls = photos.length ? 'kc-btn' : 'kc-btn soft';
    // v1.2.0 — 🧭 일정 버튼은 제목 줄(시간 · 장소) 오른쪽 끝으로 옮겨 아래 사진 줄은 '대표 사진 고르기 + 📷 사진 찍기/올리기'만 깔끔하게
    // v1.2.1 — 아이 모드 메인 일정 제목에 이모지를 배경색 없이 시간과 장소명 사이에 자연스럽게 (예: 08:35 ✈️ 인천공항 T1)
    const emojiHTML = it.emoji ? '<span class="kc-emoji" aria-hidden="true">' + esc(it.emoji) + '</span> ' : '';
    return '<article class="kc-card kv11-card" data-item="' + esc(it.id) + '" aria-label="' + esc(it.place) + '">' +
      '<div class="kc-head">' + (it.time ? '<span class="kc-time">' + esc(it.time) + '</span>' : '<span class="kc-time none">시간 미정</span>') +
        '<h3>' + emojiHTML + esc(it.place) + '</h3>' + kidMapBtnHTML() + '</div>' +
      photoHTML +
      '<div class="kv11-foot">' + pick +
        '<button class="' + btnCls + '" type="button" data-act="kid-add-photo" data-item="' + it.id + '">📷 사진 찍기/올리기</button>' +
      '</div>' +
      '</article>';
  }

  function schedBody(t) {
    const day = ui().day;
    const items = kidDayItems(t, day);
    const many = t.days.length > 8;
    const chips = t.days.map((d) => {
      const lab = (t.dayLabels && t.dayLabels[d]) || S.dayLabel(t, d) || '';
      return '<button class="kdate' + (d === day ? ' on' : '') + '" type="button" data-act="kid-day" data-date="' + d + '">' +
        '<span class="kd-top"><b>' + S.shortDate(d) + '</b> <i>' + S.weekdayOf(d) + '</i></span>' +
        '<span class="kd-sub">' + esc(lab || '일정 없음') + '</span></button>';
    }).join('');
    let main;
    if (items.length) {
      const idx = clampItem(ui().kidItem, items.length);
      ui().kidItem = idx;
      const card = kidSlideCard(t, items[idx]);
      const dots = items.map((_, i) => '<button class="kv11-pdot' + (i === idx ? ' on' : '') + '" type="button" data-act="kid-step" data-i="' + i + '" aria-label="' + (i + 1) + '번째 일정 보기" aria-current="' + (i === idx ? 'true' : 'false') + '"></button>').join('');
      main = '<div class="kv11-stagecol">' +
        '<div class="kv11-stage" id="kv11Stage" data-count="' + items.length + '" data-index="' + idx + '">' + card +
          (items.length > 1
            ? '<button class="kv11-arrow prev" type="button" data-act="kid-step" data-d="-1" aria-label="이전 일정">‹</button>' +
              '<button class="kv11-arrow next" type="button" data-act="kid-step" data-d="1" aria-label="다음 일정">›</button>'
            : '') +
        '</div>' +
        '<div class="kv11-pager" aria-live="polite">' +
          (items.length > 1 ? '<div class="kv11-pdots">' + dots + '</div>' : '') +
          '<span class="kv11-pcount" id="kv11Count">' + (idx + 1) + ' / ' + items.length + '</span>' +
        '</div>' +
      '</div>';
    } else {
      main = '<div class="kv11-stagecol"><section class="kid-empty" aria-label="일정 없음">' +
        '<img src="assets/postcards/plane.svg" alt=""><b>이 날은 일정이 없어요</b><span>어른 모드에서 일정을 추가해 주면 여기에 보여요!</span></section>' +
        '<div class="kv11-empty-map">' + kidMapBtnHTML() + '</div></div>';
    }
    const label = (t.dayLabels && t.dayLabels[day]) || S.dayLabel(t, day) || '';
    const diaryText = (t.diaries && t.diaries[day]) || '';
    const diary = '<aside class="diary" aria-label="오늘의 생각">' +
      '<div class="diary-head"><div class="d-title">📝 오늘의 생각</div><div class="d-date">' + S.dateWithWeek(day) + (label ? ' · ' + esc(label) : '') + '</div></div>' +
      '<div class="diary-paper"><textarea class="diary-input" id="diaryInput" placeholder="오늘은 어땠어요? 여기에 적어 보세요!" spellcheck="false">' + esc(diaryText) + '</textarea></div>' +
      '<div class="diary-foot"><span class="saved" id="diarySaved">✓ 저장됐어요</span><span class="d-hint">눌러서 고쳐 쓸 수 있어요</span></div>' +
      '</aside>';
    return '<div class="kid-body kv11-sched">' +
      '<div class="' + (many ? 'date-strip many' : 'date-strip') + '" role="tablist" aria-label="날짜">' + chips + '</div>' +
      '<div class="kid-main kv11-main">' + main + diary + '</div></div>';
  }

  function attachSwipe(stage) {
    const card = stage.querySelector('.kv11-card');
    if (!card) return;
    let pd = null;
    let suppressUntil = 0;
    stage.addEventListener('dragstart', (e) => e.preventDefault());
    stage.addEventListener('pointerdown', (e) => {
      if (pd) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (e.target.closest('.kv11-arrow, .kv11-pager')) return;
      pd = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
    });
    stage.addEventListener('pointermove', (e) => {
      if (!pd || e.pointerId !== pd.id) return;
      if (e.pointerType === 'mouse' && e.buttons === 0) return;
      const dx = e.clientX - pd.x;
      const dy = e.clientY - pd.y;
      if (!pd.moved) {
        if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) {
          pd.moved = true;
          card.classList.add('dragging');
          try { stage.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
        } else if (Math.abs(dy) > 16) {
          pd = null;
          return;
        } else {
          return;
        }
      }
      card.style.transform = 'translateX(' + (dx * 0.32).toFixed(1) + 'px)';
    });
    function endSwipe(e, commit) {
      if (!pd || e.pointerId !== pd.id) return;
      const dx = e.clientX - pd.x;
      const moved = pd.moved;
      pd = null;
      card.classList.remove('dragging');
      card.style.transform = '';
      if (moved) {
        suppressUntil = Date.now() + 380;
        // 손가락 제스처 취소(pointercancel)는 이동으로 치지 않는다
        if (commit && Math.abs(dx) >= 46) stepItem(dx < 0 ? 1 : -1);
      }
    }
    stage.addEventListener('pointerup', (e) => endSwipe(e, true));
    stage.addEventListener('pointercancel', (e) => endSwipe(e, false));
    stage.addEventListener('click', (e) => {
      if (Date.now() < suppressUntil && !e.target.closest('.kv11-arrow, .kv11-pager')) { e.preventDefault(); e.stopPropagation(); }
    }, true);
  }

  /* ========================================================== 추억 지도 */
  function textW(text, fs) {
    let w = 0;
    for (const ch of String(text)) {
      if (/[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7A3]/.test(ch)) w += fs;
      else if (ch === ' ') w += fs * 0.34;
      else w += fs * 0.62;
    }
    return w;
  }
  /** 핀/라벨 겹침을 피해 빈 자리를 찾는다 (필요하면 리더선을 그린다) */
  function placeLabels(items, anchors, W, H) {
    const placed = [];
    const margin = 3;
    function hit(box) {
      for (const p of placed) {
        if (!(box.x2 + margin < p.x1 || box.x1 - margin > p.x2 || box.y2 + margin < p.y1 || box.y1 - margin > p.y2)) return true;
      }
      return false;
    }
    function inside(box) { return box.x1 >= 3 && box.y1 >= 3 && box.x2 <= W - 3 && box.y2 <= H - 3; }
    function coversPin(box, self) {
      for (const a of anchors) {
        if (Math.abs(a.x - self.x) < 0.6 && Math.abs(a.y - self.y) < 0.6) continue;
        if (a.x >= box.x1 - 5 && a.x <= box.x2 + 5 && a.y >= box.y1 - 5 && a.y <= box.y2 + 5) return true;
      }
      return false;
    }
    items.forEach((it) => {
      const cands = [];
      if (it.centerFirst) cands.push({ dx: 0, dy: 0, leader: false });
      const radii = it.radii || [16, 30, 48, 68, 92, 120];
      const angles = it.angles || [0, 90, 180, 270, 45, 135, 225, 315];
      for (const r of radii) {
        for (const ang of angles) {
          const rad = ang * Math.PI / 180;
          const ux = Math.cos(rad), uy = Math.sin(rad);
          const dx = ux * (r + it.w / 2), dy = uy * (r + it.h / 2);
          cands.push({ dx: dx, dy: dy, leader: true });
        }
      }
      let chosen = cands[cands.length - 1];
      for (const c of cands) {
        const cx = it.x + c.dx, cy = it.y + c.dy;
        const box = { x1: cx - it.w / 2, x2: cx + it.w / 2, y1: cy - it.h / 2, y2: cy + it.h / 2 };
        if (!inside(box)) continue;
        if (hit(box)) continue;
        if (coversPin(box, it)) continue;
        chosen = c;
        break;
      }
      it.dx = chosen.dx; it.dy = chosen.dy; it.leader = chosen.leader;
      placed.push({ x1: it.x + chosen.dx - it.w / 2, x2: it.x + chosen.dx + it.w / 2, y1: it.y + chosen.dy - it.h / 2, y2: it.y + chosen.dy + it.h / 2 });
    });
    return items;
  }

  const KOREA_METRO_CODES = { '11': 1, '21': 1, '22': 1, '23': 1, '24': 1, '25': 1, '26': 1, '29': 1 };
  // 광역시·특별시 라벨을 먼저 놓아 볼 방향(도: 0=오른쪽, 90=아래, 180=왼쪽, 270=위)
  const METRO_ANGLES = {
    '11': [180, 225, 270, 135, 315, 0, 45, 90],
    '23': [225, 270, 180, 135, 315, 90, 0, 45],
    '29': [45, 0, 315, 90, 270, 135, 180, 225],
    '25': [225, 180, 135, 270, 90, 0, 315, 45],
    '22': [45, 90, 0, 135, 270, 180, 315, 225],
    '24': [180, 225, 270, 135, 90, 0, 315, 45],
    '26': [45, 0, 315, 90, 270, 135, 180, 225],
    '21': [90, 180, 135, 225, 270, 0, 45, 315]
  };

  function zoomControlsHTML() {
    return '<div class="kv11-zoombtns" role="group" aria-label="지도 확대 · 축소">' +
      '<button type="button" data-act="kid-zoom" data-z="in" aria-label="확대">＋</button>' +
      '<button type="button" data-act="kid-zoom" data-z="out" aria-label="축소">－</button>' +
      '<button type="button" data-act="kid-zoom" data-z="reset" class="reset" aria-label="전체 보기">전체 보기</button>' +
      '</div>';
  }
  function mapViewHTML(kind, svg, hint) {
    // v1.1.9 — 확대되는 stage 에는 지도 SVG 만 넣고, 핀·라벨(overlay)은 stage 밖에 둔다 (화면 좌표 · 항상 선명)
    return '<div class="map-canvas kv11-mapcanvas">' +
      '<div class="kv11-map-view kv11-view-' + kind + '" id="kv11MapView" data-map="' + kind + '" aria-label="' + (kind === 'world' ? '세계 지도' : '우리나라 지도') + ' — 두 손가락으로 확대하고 끌어서 옮겨요">' +
        '<div class="kv11-map-stage" id="kv11MapStage">' + (svg || '') + '</div>' +
        '<div class="kv11-overlay"><svg class="kv11-lines" aria-hidden="true"></svg><div class="kv11-nodes"></div></div>' +
        '<span class="kv11-zoomhint">🤏 두 손가락으로 확대 · 끌어서 옮기기</span>' +
        zoomControlsHTML() +
        '<span class="canvas-hint">' + hint + '</span>' +
      '</div>' +
      '</div>';
  }
  function worldCanvas() {
    const svgs = FT.Kid.svgs || {};
    return mapViewHTML('world', svgs.world || '', '👆 나라·지역을 누르면 다녀온 곳으로 표시해요');
  }
  function koreaCanvas() {
    const svgs = FT.Kid.svgs || {};
    return mapViewHTML('korea', svgs.korea || '', '👆 시·군을 누르면 다녀온 곳으로 표시해요');
  }

  function sidePanel(t) {
    const regions = S.visitedRegions(t);
    const countries = S.visitedCountries(t);
    const byCountry = {};
    regions.forEach((r) => {
      const c = r.c || '';
      (byCountry[c] = byCountry[c] || []).push(r);
    });
    const countryCodes = Array.from(new Set(countries.map((c) => c.c).concat(Object.keys(byCountry))));
    const groups = countryCodes.map((code) => ({ c: S.countryByCode(code), regs: byCountry[code] || [] }))
      .sort((a, b) => (b.regs.length - a.regs.length) || a.c.n.localeCompare(b.c.n, 'ko'));
    const groupHTML = groups.map((g) => {
      const title = g.c.c === 'KOR' ? '우리나라' : g.c.n;
      const chips = g.regs.map((r) => '<button class="chip" type="button" data-act="tap-region" data-id="' + esc(r.id) + '" title="눌러서 표시 끄기"><i></i>' + esc(r.name) + '</button>').join('');
      return '<div class="country">' +
        '<div class="c-head"><span class="flag">' + g.c.f + '</span><h3>' + esc(title) + '</h3><span class="c-cnt">' + (g.regs.length ? g.regs.length + '곳' : '나라만') + '</span></div>' +
        (chips ? '<div class="chips">' + chips + '</div>' : '') + '</div>';
    }).join('');
    const places = groups.length ? groupHTML : '<div class="places-empty">아직 색칠한 곳이 없어요.<br>지도에서 나라·지역을 누르거나 아래에서 추가해 보세요.</div>';
    const nCountries = countries.length;
    const nRegions = regions.length;
    return '<aside class="map-side">' +
      '<div class="visit-badge"><span class="vb-ico">🌏</span><span class="vb-txt">다녀온 나라 <b>' + nCountries + '</b>개 · 지역 <b>' + nRegions + '</b>곳</span></div>' +
      '<section class="side-card places" aria-label="다녀온 곳">' +
        '<div class="places-title">다녀온 곳 <button class="manage-btn" type="button" data-act="manage-regions" style="width:auto;height:30px;padding:0 10px;font-size:11.5px">＋ 지역 추가 · 관리</button></div>' +
        (places) +
      '</section>' +
      '<section class="side-card legend-card"><h3>색깔이 무슨 뜻일까?</h3>' +
        '<ul class="legend kv11-legend"><li><i class="sw-visit"></i>다녀온 지역</li><li><i class="sw-country"></i>다녀온 나라</li><li><i class="sw-land"></i>아직 안 가본 곳</li><li><i class="sw-sea"></i>바다</li></ul>' +
      '</section>' +
      '<div class="nextnote kv11-next"><span class="kv11-next-txt"><span>다음엔 어디로 갈까?</span><span>같이 정해 보자!</span></span><span class="pen">✏️</span></div>' +
      '</aside>';
  }

  function mapBody(t) {
    const view = ui().mapView;
    const canvas = view === 'korea' ? koreaCanvas() : worldCanvas();
    return '<div class="map-body">' +
      '<section class="map-card" aria-label="추억 지도">' +
        '<div class="map-top">' +
          '<div class="map-title"><h2>' + (view === 'korea' ? '우리나라에서 가본 곳' : '우리가 가본 곳') + '</h2><p>색칠한 곳을 눌러 봐!</p></div>' +
          '<div class="map-toggle" role="tablist" aria-label="지도 종류">' +
            '<button class="mtog' + (view === 'world' ? ' on' : '') + '" type="button" data-act="kid-mapview" data-v="world"><span class="ti">🌍</span>세계 지도</button>' +
            '<button class="mtog' + (view === 'korea' ? ' on' : '') + '" type="button" data-act="kid-mapview" data-v="korea"><span class="ti">🇰🇷</span>우리나라 지도</button>' +
          '</div>' +
        '</div>' + canvas +
      '</section>' + sidePanel(t) + '</div>';
  }

  function applyMapClasses(t, kind) {
    kind = kind || ui().mapView;
    const shell = document.getElementById('shell');
    if (!shell) return;
    const visitedCountries = new Set(S.visitedCountries(t).map((c) => c.c));
    shell.querySelectorAll('.kv11-map-view .world-svg path[data-c]').forEach((p) => {
      if (p.classList.contains('ocean')) return;
      const c = p.getAttribute('data-c');
      p.setAttribute('data-act', 'tap-country');
      p.setAttribute('data-id', c);
      p.classList.toggle('vis-country', visitedCountries.has(c));
    });
    // v1.2.0 — 시·군 단위 색칠: 방문한 시·군 id(kr:<시·군코드>)만 칠하고,
    //   예전에 시·도 단위(kr:31 경기 …)로 표시해 둔 기록은 그 도 안의 모든 시·군을 칠해 그대로 이어 준다.
    const visitedRegions = new Set(t.visits.regions || []);
    const legacyProvs = new Set();
    visitedRegions.forEach((id) => {
      const r = geo().koreaRegions.find((x) => x.id === id);
      if (r && !r.metro) legacyProvs.add(r.code);
    });
    shell.querySelectorAll('.kv11-map-view .korea-svg path.kunit[data-r]').forEach((p) => {
      const code = p.getAttribute('data-r');
      const prov = p.getAttribute('data-p');
      const id = 'kr:' + code;
      p.setAttribute('data-act', 'tap-region');
      p.setAttribute('data-id', id);
      p.classList.toggle('vis-region', visitedRegions.has(id) || legacyProvs.has(prov));
    });
  }

  /* ------------------------------------------------ 지도 확대/축소 + 핀 배치 */
  const mapViewState = { world: { s: 1, tx: 0, ty: 0 }, korea: { s: 1, tx: 0, ty: 0 } };
  function labelScale(s) { return Math.max(1, Math.min(2.2, Math.pow(Math.max(1, s || 1), 0.42))); }
  let mctl = null;
  let mapRO = null;
  function resetMapViews() { mapViewState.world = { s: 1, tx: 0, ty: 0 }; mapViewState.korea = { s: 1, tx: 0, ty: 0 }; }

  function initMapView(kind, t) {
    const view = document.getElementById('kv11MapView');
    if (!view) return;
    if (mapRO) { try { mapRO.disconnect(); } catch (e) { /* noop */ } mapRO = null; }
    const stage = view.querySelector('.kv11-map-stage');
    const nodesEl = view.querySelector('.kv11-nodes');
    const linesEl = view.querySelector('.kv11-lines');
    if (!stage || !nodesEl || !linesEl) return;
    const st = mapViewState[kind] || (mapViewState[kind] = { s: 1, tx: 0, ty: 0 });
    const dims = { vw: 1, vh: 1, fit: 1, fox: 0, foy: 0 };

    function computeDims() {
      const vw = view.clientWidth || 1, vh = view.clientHeight || 1;
      const vb = kind === 'world' ? { w: geo().world.w, h: geo().world.h } : { w: geo().korea.w, h: geo().korea.h };
      const fit = Math.min(vw / vb.w, vh / vb.h);
      dims.vw = vw; dims.vh = vh; dims.fit = fit;
      dims.fox = (vw - vb.w * fit) / 2;
      dims.foy = (vh - vb.h * fit) / 2;
    }
    function toPx(lon, lat) {
      const p = kind === 'world' ? worldSvgPt(lon, lat) : koreaSvgPt(lon, lat);
      return { x: dims.fox + p.x * dims.fit, y: dims.foy + p.y * dims.fit };
    }

    let layoutItems = [];

    function buildWorld() {
      const regs = S.visitedRegions(t);
      const pinned = new Set();
      const items = [];
      regs.forEach((r) => {
        const p = toPx(r.lon, r.lat);
        items.push({ type: 'region', id: r.id, name: r.name, x: p.x, y: p.y, act: 'tap-region' });
        if (r.c) pinned.add(r.c);
      });
      // 지역 없이 '다녀온 나라'로만 표시한 나라 (연한 세이지 핀)
      S.visitedCountries(t).forEach((c) => {
        if (!c || !c.c || pinned.has(c.c)) return;
        const p = toPx(c.lon, c.lat);
        items.push({ type: 'country', id: c.c, name: c.c === 'KOR' ? '우리나라' : c.n, x: p.x, y: p.y, act: 'tap-country' });
      });
      items.forEach((it) => { it.w = textW(it.name, 12.5) + 18; it.h = 22; it.radii = [16, 30, 48, 68, 92, 120]; it.angles = [0, 90, 180, 270, 45, 135, 225, 315]; });
      let nodeHTML = '', lineHTML = '';
      items.forEach((it, i) => {
        nodeHTML += '<div class="kv11-node" style="left:' + it.x.toFixed(1) + 'px;top:' + it.y.toFixed(1) + 'px">' +
          '<button class="kv11-pin kv11-pin-' + it.type + '" type="button" data-act="' + it.act + '" data-id="' + esc(it.id) + '" aria-label="' + esc(it.name) + ' 다녀온 곳">' +
          '<i></i><span class="kv11-tag">' + esc(it.name) + '</span></button></div>';
        lineHTML += lineTag(it, i);
      });
      nodesEl.innerHTML = nodeHTML;
      linesEl.innerHTML = lineHTML;
      layoutItems = items;
      Array.from(nodesEl.children).forEach((nodeEl, i) => { layoutItems[i].nodeEl = nodeEl; layoutItems[i].el = nodeEl.querySelector('.kv11-tag'); });
    }

    function buildKorea() {
      const list = geo().koreaRegions || [];
      const visited = new Set(t.visits.regions || []);
      const provs = [], cities = [];
      list.forEach((r) => {
        const p = toPx(r.lon, r.lat);
        const isMetro = !!r.metro || !!KOREA_METRO_CODES[r.code];
        const it = { code: r.code, id: r.id, name: r.name, x: p.x, y: p.y, on: visited.has(r.id), metro: isMetro };
        if (isMetro) cities.push(it); else provs.push(it);
      });
      provs.forEach((it) => { it.w = textW(it.name, 14) + 4; it.h = 18; it.centerFirst = true; it.radii = [10, 18, 28, 40, 56, 76]; it.angles = [0, 90, 180, 270, 45, 135, 225, 315]; });
      cities.forEach((it) => { it.w = textW(it.name, 12) + 20; it.h = 22; it.radii = [14, 24, 36, 50, 66, 84, 104]; it.angles = METRO_ANGLES[it.code] || [0, 90, 180, 270, 45, 135, 225, 315]; });
      const items = provs.concat(cities);
      let nodeHTML = '', lineHTML = '';
      items.forEach((it, i) => {
        if (it.metro) {
          nodeHTML += '<div class="kv11-node" style="left:' + it.x.toFixed(1) + 'px;top:' + it.y.toFixed(1) + 'px">' +
            '<button class="kv11-klabel kv11-city' + (it.on ? ' on' : '') + '" type="button" data-act="tap-region" data-id="' + esc(it.id) + '" aria-label="' + esc(it.name) + ' 다녀온 곳 표시">' + esc(it.name) + '</button></div>';
        } else {
          nodeHTML += '<div class="kv11-node" style="left:' + it.x.toFixed(1) + 'px;top:' + it.y.toFixed(1) + 'px">' +
            '<span class="kv11-klabel kv11-prov' + (it.on ? ' on' : '') + '">' + esc(it.name) + '</span></div>';
        }
        lineHTML += lineTag(it, i);
      });
      nodesEl.innerHTML = nodeHTML;
      linesEl.innerHTML = lineHTML;
      layoutItems = items;
      Array.from(nodesEl.children).forEach((nodeEl, i) => { layoutItems[i].nodeEl = nodeEl; layoutItems[i].el = nodeEl.querySelector('.kv11-klabel'); });
    }

    function lineTag(it, idx) {
      // 리더선은 items와 1:1 (data-idx). relayout()이 화면 좌표 기준으로 끝점·표시 여부를 정한다
      return '<line data-idx="' + idx + '" x1="' + it.x.toFixed(1) + '" y1="' + it.y.toFixed(1) + '" x2="' + it.x.toFixed(1) + '" y2="' + it.y.toFixed(1) + '" style="display:none"/>';
    }

    function relayout() {
      if (!layoutItems.length) return;
      // v1.1.9 — 라벨·핀이 stage 밖(화면 좌표)에 있으므로 매번 화면 좌표로 옮기고,
      //   확대 배율만큼 글자를 키워(--lz) 어떤 배율에서도 칼같이 선명하고 크게 보여 준다.
      const lz = labelScale(st.s);
      const anchors = layoutItems.map((it) => ({ x: it.x * st.s + st.tx, y: it.y * st.s + st.ty }));
      const work = layoutItems.map((it) => ({
        x: it.x * st.s + st.tx, y: it.y * st.s + st.ty, w: it.w * lz, h: it.h * lz,
        centerFirst: !!it.centerFirst, radii: (it.radii || [16, 30, 48, 68, 92, 120]).map((r) => r * lz),
        angles: it.angles, _it: it
      }));
      placeLabels(work, anchors, dims.vw, dims.vh);
      const lines = linesEl.querySelectorAll('line');
      work.forEach((w, i) => {
        const it = w._it;
        it.dx = w.dx; it.dy = w.dy; it.leader = w.leader;
        if (it.nodeEl) {
          it.nodeEl.style.left = w.x.toFixed(1) + 'px';
          it.nodeEl.style.top = w.y.toFixed(1) + 'px';
        }
        if (it.el) {
          it.el.style.setProperty('--dx', w.dx.toFixed(1) + 'px');
          it.el.style.setProperty('--dy', w.dy.toFixed(1) + 'px');
        }
        const ln = lines[i];
        if (ln) {
          if (w.leader) {
            ln.style.display = '';
            ln.setAttribute('x1', w.x.toFixed(1));
            ln.setAttribute('y1', w.y.toFixed(1));
            ln.setAttribute('x2', (w.x + w.dx).toFixed(1));
            ln.setAttribute('y2', (w.y + w.dy).toFixed(1));
          } else {
            ln.style.display = 'none';
          }
        }
      });
    }

    function clamp() {
      if (st.s <= 1.0001) { st.s = 1; st.tx = 0; st.ty = 0; return; }
      st.tx = Math.min(0, Math.max(dims.vw - dims.vw * st.s, st.tx));
      st.ty = Math.min(0, Math.max(dims.vh - dims.vh * st.s, st.ty));
    }
    function apply() {
      stage.style.transform = 'translate(' + st.tx.toFixed(2) + 'px,' + st.ty.toFixed(2) + 'px) scale(' + st.s.toFixed(4) + ')';
      // 확대 배율이 커질수록 라벨 글자도 커진다 (s=1 → 1배, 최대 2.2배 · 글자는 화면 좌표라 선명)
      view.style.setProperty('--lz', labelScale(st.s).toFixed(3));
      view.classList.toggle('is-zoomed', st.s > 1.35);
      relayout();
    }
    function zoomAt(px, py, factor) {
      const ns = Math.max(1, Math.min(6, st.s * factor));
      if (Math.abs(ns - st.s) < 1e-6) return;
      const k = ns / st.s;
      st.tx = px - (px - st.tx) * k;
      st.ty = py - (py - st.ty) * k;
      st.s = ns;
      clamp(); apply();
    }
    function panBy(dx, dy) { if (st.s <= 1) return; st.tx += dx; st.ty += dy; clamp(); apply(); }
    function reset() { st.s = 1; st.tx = 0; st.ty = 0; apply(); }
    function zoomToLonLat(lon, lat, s) {
      const p = toPx(lon, lat);
      st.s = Math.max(1, Math.min(6, s || 2));
      st.tx = dims.vw / 2 - p.x * st.s;
      st.ty = dims.vh / 2 - p.y * st.s;
      clamp(); apply();
    }
    function zoomCenter(factor) { zoomAt(dims.vw / 2, dims.vh / 2, factor); }

    function build() {
      computeDims();
      if (kind === 'world') buildWorld(); else buildKorea();
      clamp();
      apply();
    }
    build();

    /* --- 마우스 휠 확대 */
    view.addEventListener('wheel', (e) => {
      e.preventDefault();
      const rect = view.getBoundingClientRect();
      const px = e.clientX - rect.left, py = e.clientY - rect.top;
      zoomAt(px, py, Math.exp(-e.deltaY * 0.0018));
    }, { passive: false });

    /* --- 터치: 두 손가락 핀치 확대/축소 + 한 손가락 패닝 (Pointer Events) */
    const ptrs = new Map();
    let dragDist = 0;
    let suppressUntil = 0;
    view.addEventListener('dragstart', (e) => e.preventDefault());
    view.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.kv11-zoombtns, .kv11-pin, .kv11-klabel')) { suppressUntil = 0; return; }
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      dragDist = 0;
    });
    view.addEventListener('pointermove', (e) => {
      const prev = ptrs.get(e.pointerId);
      if (!prev) return;
      const cur = { x: e.clientX, y: e.clientY };
      if (ptrs.size === 1) {
        const dx = cur.x - prev.x, dy = cur.y - prev.y;
        dragDist += Math.abs(dx) + Math.abs(dy);
        if (dragDist > 6 && !view.classList.contains('dragging')) {
          view.classList.add('dragging');
          try { view.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
        }
        if (st.s > 1 && dragDist > 6) panBy(dx, dy);
        ptrs.set(e.pointerId, cur);
      } else if (ptrs.size === 2) {
        let other = null;
        ptrs.forEach((v, id) => { if (id !== e.pointerId) other = v; });
        if (!other) return;
        const prevDist = Math.hypot(prev.x - other.x, prev.y - other.y);
        const curDist = Math.hypot(cur.x - other.x, cur.y - other.y);
        const prevMid = { x: (prev.x + other.x) / 2, y: (prev.y + other.y) / 2 };
        const curMid = { x: (cur.x + other.x) / 2, y: (cur.y + other.y) / 2 };
        const rect = view.getBoundingClientRect();
        dragDist += 20;
        if (!view.classList.contains('dragging')) {
          view.classList.add('dragging');
          try { view.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
        }
        if (prevDist > 2 && curDist > 2) zoomAt(curMid.x - rect.left, curMid.y - rect.top, curDist / prevDist);
        panBy(curMid.x - prevMid.x, curMid.y - prevMid.y);
        ptrs.set(e.pointerId, cur);
        suppressUntil = Date.now() + 500;
      }
    });
    function endPtr(e) {
      if (!ptrs.has(e.pointerId)) return;
      ptrs.delete(e.pointerId);
      if (dragDist > 6) suppressUntil = Date.now() + 400;
      if (ptrs.size === 0) view.classList.remove('dragging');
    }
    view.addEventListener('pointerup', endPtr);
    view.addEventListener('pointercancel', endPtr);
    view.addEventListener('click', (e) => {
      if (Date.now() < suppressUntil && !e.target.closest('.kv11-zoombtns, .kv11-pin, .kv11-klabel')) { e.preventDefault(); e.stopPropagation(); }
    }, true);

    mctl = {
      kind: kind, view: view, stage: stage,
      get state() { return { s: st.s, tx: st.tx, ty: st.ty }; },
      get scale() { return st.s; },
      dims: dims,
      zoomIn: function () { zoomCenter(1.5); },
      zoomOut: function () { zoomCenter(1 / 1.5); },
      zoomAt: zoomAt, panBy: panBy, zoomToLonLat: zoomToLonLat, reset: reset
    };
    if (FT.Kid) FT.Kid._mapCtl = mctl;
  }

  /* ========================================================== 상단 여행 목록 */
  function patchTabs() {
    const btn = document.querySelector('.pad-tab[data-tab="schedule"]');
    if (!btn) return;
    if (btn.getAttribute('data-kv11') === '1') return;
    btn.setAttribute('data-kv11', '1');
    btn.setAttribute('aria-label', '여행 목록 열기 · 일정 보기');
    btn.title = '다시 누르면 여행 목록이 열려요';
    btn.innerHTML = '<span class="ti">🧳</span>여행<span class="kv11-tab-caret">▾</span>';
  }

  function tripKindOf(t, today) {
    const r = tripRange(t);
    if (r.s <= today && today <= r.e) return 'ongoing';
    if (r.s > today) return 'upcoming';
    return 'past';
  }

  function openTripPicker() {
    const st = S.state();
    const trips = (st.trips || []).slice();
    const cur = S.currentTrip();
    const today = S.todayIso();
    const groups = [
      { k: 'ongoing', title: '지금 여행 중', ico: '🧳' },
      { k: 'upcoming', title: '다가오는 여행', ico: '🗓️' },
      { k: 'past', title: '지난 여행', ico: '📚' }
    ];
    const by = { ongoing: [], upcoming: [], past: [] };
    trips.forEach((t) => { by[tripKindOf(t, today)].push(t); });
    by.ongoing.sort((a, b) => (tripRange(a).s < tripRange(b).s ? 1 : -1));
    by.upcoming.sort((a, b) => (tripRange(a).s < tripRange(b).s ? -1 : 1));
    by.past.sort((a, b) => (tripRange(a).e < tripRange(b).e ? 1 : -1));
    let bodyHTML = '';
    groups.forEach((g) => {
      const arr = by[g.k];
      if (!arr.length) return;
      bodyHTML += '<div class="kv11-tp-group" data-group="' + g.k + '">' +
        '<div class="kv11-tp-gh"><span>' + g.ico + '</span>' + g.title + '<em>' + arr.length + '</em></div>' +
        arr.map((t) => {
          const on = cur && t.id === cur.id;
          const meta = [S.rangeLabel(t), t.people].filter(Boolean).join(' · ');
          const badge = g.k === 'ongoing' ? '여행 중' : g.k === 'upcoming' ? '예정' : '다녀왔어요';
          return '<button class="kv11-tp-item' + (on ? ' on' : '') + '" type="button" data-trip="' + esc(t.id) + '" data-kind="' + g.k + '">' +
            '<span class="kv11-tp-ico">' + (t.kind === 'domestic' ? '🚗' : '✈️') + '</span>' +
            '<span class="kv11-tp-txt"><b>' + esc(t.title) + '</b><small>' + esc(meta) + '</small></span>' +
            '<span class="kv11-tp-badge ' + g.k + '">' + (on ? '✓ 보고 있어요' : badge) + '</span></button>';
        }).join('') + '</div>';
    });
    if (!bodyHTML) bodyHTML = '<div class="places-empty">아직 여행이 없어요.</div>';
    const sh = FT.UI.openSheet({
      kicker: '🧳 여행 고르기',
      title: '어느 여행을 볼까요?',
      body: '<div class="kv11-tp-list">' + bodyHTML + '</div>' +
        '<div class="kv11-tp-foot">보고 싶은 여행을 누르면 그 여행의 일정과 추억 지도를 보여 줘요.</div>'
    });
    sh.body.addEventListener('click', (e) => {
      const b = e.target.closest('[data-trip]');
      if (!b) return;
      pickTrip(b.getAttribute('data-trip'), sh);
    });
    return sh;
  }

  function pickTrip(id, sh) {
    const t = S.getTrip(id);
    if (!t) return;
    writeTripState({ picked: id });
    ui().kidItem = 0;
    ui().day = null;
    resetMapViews();
    S.setCurrentTrip(id);
    if (sh && sh.close) sh.close();
    FT.App.render();
    const after = function () { FT.App.render(); FT.UI.toast('「' + t.title + '」 여행을 열었어요'); };
    try {
      if (FT.Photos && FT.Photos.preload) FT.Photos.preload(t).then(after, after);
      else after();
    } catch (e) { after(); }
  }

  /* ========================================================== afterRender */
  function afterRender(t) {
    ensureStyle();
    wireLock();
    syncLock();
    if (ui().kidItem == null) ui().kidItem = 0;
    patchTabs();
    if (applyDefaultTrip()) {
      // 기본 규칙으로 여행이 바뀜 → 새 여행으로 다시 그린다.
      // (앱 첫 render에서는 아직 S.subscribe가 붙기 전이라 setCurrentTrip의 emit을 아무도 듣지 못한다)
      Promise.resolve().then(function () { try { FT.App.render(); } catch (e) { console.error(e); } });
      return;
    }
    if (ui().kidTab === 'map') {
      applyMapClasses(t, ui().mapView);
      initMapView(ui().mapView, t);
      return;
    }
    // v1.2.1 — 💰 용돈 탭은 일정 카드·일기장과 무관하므로 여기서 마친다
    if (ui().kidTab === 'allowance') return;
    // v1.2.0 — 아이 패드 대표 사진을 드라이브 원본으로 미리 받아 둔다 (받은 사진부터 하나씩 원본으로 교체 · AI 호출 0)
    if (FT.Photos && FT.Photos.loadKidOriginals) {
      const dayNow = ui().day;
      FT.Photos.loadKidOriginals(t, {
        day: dayNow,
        onUpdate: function () {
          if (document.body && document.body.getAttribute('data-mode') === 'kid' && ui().kidTab === 'schedule') {
            try { FT.App.render(); } catch (e) { /* ignore */ }
          }
        }
      }).catch(function () { /* 조용히 */ });
    }
    const ta = document.getElementById('diaryInput');
    if (ta) {
      const saved = document.getElementById('diarySaved');
      const day = ui().day;
      let timer = null;
      ta.addEventListener('input', () => {
        if (saved) { saved.classList.add('off'); saved.textContent = '저장 중…'; }
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
          t.diaries = t.diaries || {};
          t.diaries[day] = ta.value;
          t.diaryAt = (t.diaryAt && typeof t.diaryAt === 'object') ? t.diaryAt : {};
          t.diaryAt[day] = Date.now();
          S.saveQuiet();
          if (saved) { saved.classList.remove('off'); saved.textContent = '✓ 저장됐어요'; }
        }, 450);
      });
    }
    const stage = document.getElementById('kv11Stage');
    if (stage) attachSwipe(stage);
  }

  /* ========================================================== 동작들 */
  Object.assign(A, {
    'kid-tab': function (el) {
      const tab = el.getAttribute('data-tab');
      if (tab === 'schedule' && ui().kidTab === 'schedule') { openTripPicker(); return; }
      ui().kidTab = tab;
      FT.App.render();
    },
    'kid-day': function (el) {
      const t = trip();
      flushDiary(t);
      ui().day = el.getAttribute('data-date');
      ui().kidItem = 0;
      FT.App.render();
    },
    'kid-step': function (el) {
      const t = trip();
      if (!t) return;
      const items = kidDayItems(t, ui().day);
      if (items.length < 2) return;
      flushDiary(t);
      const cur = clampItem(ui().kidItem, items.length);
      let next;
      const iAttr = el.getAttribute('data-i');
      if (iAttr != null && iAttr !== '') next = parseInt(iAttr, 10);
      else {
        const d = parseInt(el.getAttribute('data-d') || '0', 10) || 0;
        next = cur + d;
      }
      ui().kidItem = clampItem(next, items.length);
      FT.App.render();
    },
    // v1.1.7 — 아이 모드에서도 같은 🗺️ 일정 지도 (읽기 전용 · 📌 미정 제외)
    'kid-map-open': function () {
      if (FT.TravelMap) FT.TravelMap.open({ mode: 'kid', day: ui().day });
    },
    'kid-zoom': function (el) {
      const c = FT.Kid && FT.Kid.getMapCtl ? FT.Kid.getMapCtl() : null;
      if (!c) return;
      const z = el.getAttribute('data-z');
      if (z === 'in') c.zoomIn();
      else if (z === 'out') c.zoomOut();
      else c.reset();
    },
    'kid-mapview': function (el) {
      ui().mapView = el.getAttribute('data-v');
      FT.App.render();
    },
    'kid-add-photo': function (el) {
      FT.Adult.addPhotos(el.getAttribute('data-item'));
    },
    'kid-set-rep': function (el) {
      const t = trip(); const itemId = el.getAttribute('data-item'); const pid = el.getAttribute('data-photo');
      const it = (t.itinerary || []).find((x) => x.id === itemId);
      // store.updateItineraryItem은 patch에 time이 없으면 time을 ''로 비우므로, 기존 시간을 함께 넘겨 지켜 준다
      S.updateItineraryItem(t, itemId, { repPhotoId: pid, time: it ? (it.time || '') : '' });
      FT.UI.toast('대표 사진으로 골랐어요');
    },
    'tap-region': function (el) {
      const t = trip(); const id = el.getAttribute('data-id');
      const info = S.regionById(id, t);
      const on = S.toggleRegion(t, id);
      FT.UI.toast((info ? info.name : '지역') + (on ? '을(를) 다녀온 곳으로 표시했어요' : ' 표시를 껐어요'), {
        actionLabel: '되돌리기',
        onAction: function () { S.toggleRegion(t, id); }
      });
    },
    'tap-country': function (el) {
      const t = trip(); const code = el.getAttribute('data-id');
      const c = S.countryByCode(code);
      const name = code === 'KOR' ? '우리나라' : c.n;
      const on = S.toggleCountry(t, code);
      const stillVisited = S.visitedCountries(t).some((x) => x.c === code);
      let msg;
      if (on) msg = name + '을(를) 다녀온 나라로 표시했어요';
      else if (stillVisited) msg = name + ' 표시를 껐어요 (아직 지역이 남아 있어요)';
      else msg = name + ' 표시를 껐어요';
      FT.UI.toast(msg, { actionLabel: '되돌리기', onAction: function () { S.toggleCountry(t, code); } });
    },
    'manage-regions': function () { openRegionManager(); }
  });

  /* ------------------------------------------------ 지역 추가 · 관리 */
  function openRegionManager() {
    const t = trip();
    const countries = geo().countries.slice().sort((a, b) => (a.c === 'KOR' ? -1 : b.c === 'KOR' ? 1 : a.n.localeCompare(b.n, 'ko')));
    let sel = ui().regionSel || 'JPN';
    if (!countries.some((c) => c.c === sel)) sel = 'KOR';
    const sh = FT.UI.openSheet({
      kicker: '🗺️ 추억 지도',
      title: '다녀온 지역 추가 · 관리',
      body: '<div id="rmBody"></div>'
    });
    // v1.2.1 — 우리나라는 2단계: 1단계 시(지도에 이름이 나온 8개 시) + 도 알약 → 도를 누르면 그 도의 시·군 2단계
    let krProv = null;

    function suggestionsFor(code) {
      if (code === 'KOR') {
        const units = geo().koreaMunis || [];
        if (units.length) return units.map((r) => ({ id: r.id, name: r.name, full: r.full || r.name }));
        return geo().koreaRegions.map((r) => ({ id: r.id, name: r.name }));
      }
      return geo().catalog.filter((r) => r.c === code).map((r) => ({ id: r.id, name: r.name }));
    }

    /* 우리나라 2단계 선택 — 도: 0 = 시(서울…세종) 와 도(경기…제주) / 도를 누르면 그 도의 시·군 (제주는 제주시·서귀포시) */
    function koreaPickerHTML(visited) {
      const regs = geo().koreaRegions || [];
      const munis = geo().koreaMunis || [];
      const metros = regs.filter((r) => r.metro);
      const provs = regs.filter((r) => !r.metro);
      const legacyProv = new Set();
      (t.visits.regions || []).forEach((id) => {
        const lr = regs.find((x) => x.id === id);
        if (lr && !lr.metro) legacyProv.add(lr.code);
      });
      const isOn = (id, prov) => visited.has(id) || (prov && legacyProv.has(prov));
      const cityHTML = metros.map((r) =>
        '<button class="kr-pill city' + (visited.has('kr:' + r.code) ? ' on' : '') + '" type="button" data-kr-toggle="kr:' + esc(r.code) + '" aria-pressed="' + (visited.has('kr:' + r.code) ? 'true' : 'false') + '">' + esc(r.name) + '</button>').join('');
      const provHTML = provs.map((r) => {
        const cnt = munis.filter((m) => m.prov === r.code && isOn(m.id, m.prov)).length;
        const open = krProv === r.code;
        return '<button class="kr-pill prov' + (open ? ' open' : '') + (cnt ? ' has' : '') + '" type="button" data-kr-prov="' + esc(r.code) + '" aria-expanded="' + (open ? 'true' : 'false') + '">' + esc(r.name) + (cnt ? '<i>' + cnt + '</i>' : '') + '</button>';
      }).join('');
      let step2 = '';
      if (krProv) {
        const pr = provs.find((x) => x.code === krProv);
        const ms = munis.filter((m) => m.prov === krProv);
        const pills = ms.map((m) =>
          '<button class="kr-pill muni' + (isOn(m.id, m.prov) ? ' on' : '') + '" type="button" data-kr-toggle="' + esc(m.id) + '" aria-pressed="' + (isOn(m.id, m.prov) ? 'true' : 'false') + '" title="' + esc(m.full || m.name) + '">' + esc(m.name) + '</button>').join('');
        step2 = '<div class="kr-step2" data-kr-step2="' + esc(krProv) + '">' +
          '<div class="kr-step2-h"><button class="kr-backprov" type="button" data-kr-prov-back="1" aria-label="도 다시 고르기">‹</button>' +
            '<b>' + esc(pr ? pr.name : '') + '</b><span>시·군을 누르면 바로 색칠돼요</span></div>' +
          '<div class="kr-pills kr-munis">' + pills + '</div>' +
          (krProv === '39' ? '<div class="kr-splitnote">제주는 제주시 · 서귀포시로 나눠 색칠해요</div>' : '') +
        '</div>';
      }
      return '<div class="kr-pick">' +
        '<div class="kr-step1">' +
          '<div class="kr-label">시 <em>지도에 이름이 나온 시 · 누르면 바로 색칠</em></div>' +
          '<div class="kr-pills kr-cities">' + cityHTML + '</div>' +
          '<div class="kr-label">도 <em>누르면 아래에 시·군이 펼쳐져요</em></div>' +
          '<div class="kr-pills kr-provs">' + provHTML + '</div>' +
        '</div>' + step2 +
      '</div>';
    }

    function draw() {
      const visited = new Set(t.visits.regions || []);
      const countriesVisited = S.visitedCountries(t);
      const groups = {};
      const extraOnly = new Set(t.visits.countries || []);
      extraOnly.forEach((c) => { groups[c] = groups[c] || []; });
      (t.visits.regions || []).forEach((id) => {
        const r = S.regionById(id, t);
        if (!r) return;
        (groups[r.c || ''] = groups[r.c || ''] || []).push(r);
      });
      const active = Object.keys(groups);
      const activeHTML = active.length ? active.map((code) => {
        const c = S.countryByCode(code);
        const title = code === 'KOR' ? '우리나라' : (c.n || '기타');
        const chips = (groups[code] || []).map((r) =>
          '<span class="region-chip">' + esc(r.name) + '<button type="button" data-rm="' + esc(r.id) + '" aria-label="표시 끄기">✕</button></span>').join('');
        return '<div class="region-group"><h4><span>' + c.f + '</span>' + esc(title) + '</h4>' + (chips ? '<div class="chips">' + chips + '</div>' : '<div class="places-empty" style="margin-top:4px">나라만 다녀온 곳으로 표시돼 있어요</div>') + '</div>';
      }).join('') : '<div class="places-empty">아직 다녀온 곳이 없어요. 아래에서 지역을 추가해 보세요.</div>';

      const selCountry = S.countryByCode(sel);
      const sugs = suggestionsFor(sel).filter((r) => !visited.has(r.id));
      const sugsHTML = sugs.length ? sugs.slice(0, 40).map((r) => '<button type="button" data-add="' + esc(r.id) + '" title="' + esc(r.full || r.name) + '">＋ ' + esc(r.name) + '</button>').join('') : '<span class="places-empty">추천 지역을 모두 표시했어요 — 아래에 이름을 직접 넣어도 돼요</span>';
      const selIsCountryVisited = countriesVisited.some((x) => x.c === sel);
      const pickHTML = sel === 'KOR'
        ? '<div class="field"><span>우리나라 — 시는 누르면 바로 색칠 · 도는 누르면 시·군이 펼쳐져요</span>' + koreaPickerHTML(visited) + '</div>'
        : '<div class="field"><span>' + esc(selCountry.n + ' 추천 지역') + ' — 누르면 추가</span><div class="sug">' + sugsHTML + '</div></div>';

      sh.body.querySelector('#rmBody').innerHTML =
        '<div class="sec-head" style="margin-top:2px"><h2>다녀온 곳</h2><span>' + countriesVisited.length + '개 나라 · ' + (t.visits.regions || []).length + '곳</span></div>' +
        activeHTML +
        '<div class="sec-head"><h2>지역 추가</h2><span>누르면 바로 색칠돼요</span></div>' +
        '<label class="field" style="margin-top:0"><span>나라</span><select class="input" id="rmCountry">' +
          countries.map((c) => '<option value="' + c.c + '"' + (c.c === sel ? ' selected' : '') + '>' + c.f + ' ' + esc(c.n) + (c.i2 ? ' (' + c.i2 + ')' : '') + '</option>').join('') +
        '</select></label>' +
        pickHTML +
        '<div class="field"><span>지역 이름 직접 넣기</span><div style="display:flex;gap:6px"><input class="input" id="rmName" maxlength="20" placeholder="예: 후쿠오카 · 교토" style="flex:1"><button class="btn soft sm" type="button" id="rmAdd" style="width:70px;flex:none">추가</button></div></div>' +
        '<button class="btn ' + (selIsCountryVisited ? 'soft' : 'dash') + ' sm" type="button" id="rmCountryToggle" style="margin-top:9px">' +
          (sel === 'KOR' ? '우리나라' : esc(selCountry.n)) + ' ' + (selIsCountryVisited ? '다녀온 나라 표시 끄기' : '다녀온 나라로 표시') + '</button>' +
        '<div class="sheet-foot"><button class="btn primary" type="button" id="rmDone">완료</button></div>';
    }

    sh.body.addEventListener('change', (e) => {
      if (e.target.id === 'rmCountry') { sel = e.target.value; ui().regionSel = sel; krProv = null; draw(); }
    });
    sh.body.addEventListener('click', (e) => {
      const tBtn = e.target.closest('button');
      if (!tBtn) return;
      if (tBtn.id === 'rmDone') { sh.close(); return; }
      if (tBtn.id === 'rmAdd') {
        const name = sh.body.querySelector('#rmName').value.trim();
        if (!name) { FT.UI.toast('지역 이름을 넣어 주세요'); return; }
        const reg = S.addCustomRegion(t, sel, name, null, null);
        if (reg && !t.visits.regions.includes(reg.id)) {
          S.toggleRegion(t, reg.id);
          FT.UI.toast(name + '을(를) 다녀온 곳으로 표시했어요');
        }
        draw();
        return;
      }
      if (tBtn.id === 'rmCountryToggle') {
        const on = S.toggleCountry(t, sel);
        FT.UI.toast((sel === 'KOR' ? '우리나라' : S.countryByCode(sel).n) + (on ? '을(를) 다녀온 나라로 표시했어요' : ' 표시를 껐어요'));
        draw();
        return;
      }
      // v1.2.1 — 우리나라 2단계: 도 알약 → 그 도의 시·군 펼치기 / 시·군 알약 → 바로 색칠
      const krProvBtn = tBtn.getAttribute('data-kr-prov');
      if (krProvBtn) { krProv = (krProv === krProvBtn) ? null : krProvBtn; draw(); return; }
      if (tBtn.getAttribute('data-kr-prov-back') != null) { krProv = null; draw(); return; }
      const krTog = tBtn.getAttribute('data-kr-toggle');
      if (krTog) {
        const info = S.regionById(krTog, t);
        const on = S.toggleRegion(t, krTog);
        FT.UI.toast((info ? info.name : '지역') + (on ? '을(를) 다녀온 곳으로 표시했어요' : ' 표시를 껐어요'));
        draw();
        return;
      }
      const add = tBtn.getAttribute('data-add');
      if (add) {
        if (!t.visits.regions.includes(add)) S.toggleRegion(t, add);
        draw();
        return;
      }
      const rm = tBtn.getAttribute('data-rm');
      if (rm) {
        if (t.visits.regions.includes(rm)) S.toggleRegion(t, rm);
        draw();
      }
    });
    draw();
  }

  FT.Kid = {
    svgs: { world: '', lens: '', korea: '' },
    schedBody: schedBody, mapBody: mapBody, afterRender: afterRender,
    applyMapClasses: applyMapClasses,
    worldPct: worldPct, lensPct: lensPct, koreaPct: koreaPct,
    pickDefaultTrip: pickDefaultTrip,
    applyDefaultTrip: applyDefaultTrip,
    openTripPicker: openTripPicker,
    pickTrip: pickTrip,
    stepItem: stepItem,
    resetMapViews: resetMapViews,
    mapViewState: mapViewState,
    getMapCtl: function () { return mctl; },
    worldSvgPt: worldSvgPt, koreaSvgPt: koreaSvgPt, wrapLon: wrapLon
  };

  // 스타일은 앱이 열릴 때 바로 한 번 주입
  ensureStyle();
  if (document.body) wireLock(); else if (typeof document !== 'undefined') document.addEventListener('DOMContentLoaded', wireLock);
})(window.FT = window.FT || {});
