/* 우리 가족 여행 기록 — 오프라인에서도 열리는 PWA 서비스 워커 (v1.2.0)
   · 글꼴(MapoPeacefull — jsDelivr URL + 로컬 사본) · 아이콘(새 3번 비행기+지구) · 지도 SVG(대한민국 중심 세계지도 · 시·군 우리나라 지도) · 엽서/캡쳐 · 모든 CSS/JS 를 한 번에 캐시한다
   · 페이지는 네트워크 우선(오프라인이면 캐시), 정적 파일은 캐시 우선
   · activate 는 family-travel- 접두사의 옛 캐시만 지운다 (다른 앱 캐시 보호)
   · 앱 밖(드라이브·Gemini)으로 가는 요청은 건드리지 않는다 (오프라인 동기화는 sync.js 에서 건너뜀)
   · v1.1.1: Gemini 고속 비전(gemini-2.5-flash · thinkingBudget:0 · 모델 캐시 · 404 폴백 2개 · 400 호환 재시도 · 35초 타임아웃 · 연결 테스트)
     · 경비·짐·쇼핑 '전체' 고정 칩 + 가운데 가로 스크롤 + 경비 날짜 교차 필터
   · v1.1.2: Gemini 느린 모델(gemini-3.8-flash) 자동 탈출 — 모델당 12초 타임아웃 + gemini-2.5-flash-lite 빠른 폴백
     · 캐시 키 ft_gemini_model_v2(옛 ft_gemini_model 자동 삭제) · 이미지 1024px/JPEG 0.72 경량화
   · v1.1.3: 죽은 2.5 모델 제거 + gemini-flash-lite-latest → gemini-flash-latest 우선
     · 캐시 키 ft_gemini_model_v3(옛 ft_gemini_model · ft_gemini_model_v2 자동 삭제) · 모델당 18초/총 36초
     · 설정에 실시간 모델 선택 드롭다운(ft_gemini_model_choice) — 연결 테스트가 v1beta/models 목록을 채운다
   · v1.1.4: gemini-flash-lite-latest 의 generic 'HTTP 400 Request contains an invalid argument.' 자동 호환 재시도
     · API 키 오류가 아닌 HTTP 400 에서 thinkingConfig → responseSchema → responseMimeType 순으로 빼며 최대 3회 재시도
   · v1.1.5: 쇼핑 캡처 구글 드라이브 자동 백업·자동 복원(기존 photo_upload/photo_get 재사용 · Apps Script 재배포 불필요)
     · 경비·짐·쇼핑 가로 칩 줄(.chips-scroll) scrollLeft 유지(같은 탭 안 재렌더) · ✨ 추천 일정(조건 시트 → 결과 → 선택 추가)
     · 쇼핑 상품 수정 창의 📷 캡처 다시 붙이기
   · v1.1.6: 쇼핑 캡처 드라이브 복원을 최대 4장 동시 워커 풀로 + 1장 받을 때마다 즉시 화면 표시(onProgress)
     · ✨ 추천 일정 조건·결과·체크 상태 localStorage(ft_rec_last:<tripId>) 자동 저장·복원 + 버튼 배지
     · 📌 미정(날짜 미정 가고 싶은 곳) 왼쪽 고정 칩 · 카드 날짜로 옮기기 ▾ · 추천 결과 미정으로 담기 · 아이 모드 미정 제외
   · v1.1.7: 세부 일정 카드 📍 아이콘 알약 · ≡ 자리 이모지(장소명 왼쪽 정사각형 입력칸) · 일정 추가/수정 날짜 맨 위 📌 미정
     · 🗺️ 일정 지도(③ 미니멀 OpenStreetMap · Leaflet 로컬 벤더 vendor/leaflet.* · Nominatim 1초 간격 좌표 검색·저장)
     · 아이 모드 읽기 전용 일정 지도(위치 수정 숨김 · 📌 미정 제외 · 큰 글씨)
     · 외부 OSM 타일·Nominatim 요청은 프리캐시하지 않고 서비스 워커가 건드리지 않는다
   · v1.1.8: 📌 미정 초슬림 1줄 카드(📷 대신 📅 날짜로 옮기기 · 아래 줄 삭제) · 📌 미정 부제 삭제
     · 어른 모드 일정 기본 날짜(여행 중 오늘 · 여행 전/후 📌 미정) · 빠른 바 4버튼 동일 폭 4등분
     · 일정 카드 이모지 알약 34×34 · 수정 모달 [삭제]│[저장] 50:50 한 줄(취소 삭제)
     · 경비 이모지 입력칸(비우면 자동) · 짐 체크박스 톡=체크/끌기=순서(≡ 삭제)
     · 지도 숙소 동선(첫날 일정→숙소 · 중간날 숙소→일정→숙소 · 마지막날 숙소→일정 · 이름/🏨 일정 숙소 좌표 자동)
     · 일정 모달 🏨 입력 시 그날 숙소 이름·링크·좌표 자동 채움
   · v1.1.9: 동시 수정 안전(항목 id 별 자동 합치기 · tombstone · 항목별 updatedAt) · 일정 카드 메모 전체 가로 폭 · ≡ 34×34 칼정렬
     · 경비 이모지 단색 · 경비 이모지 placeholder 삭제(≡) · 아이 모드 추억 지도 라벨 확대 시 선명·큰 글씨(화면 좌표 오버레이)
     · 아이 모드 🗺️ 지도 탭 → 좌하단 🧭 일정 버튼 · 상단 부제 삭제 · 다른 기기 사진 드라이브 자동 복원(일정 사진도 photo_get 4장 동시)
   · v1.2.0: 🍑 피치 크림 테마 · 새 앱 아이콘(3번 비행기+지구, 좌측 상단 로고도 교체) · 마포한아름(MapoPeacefull) 글꼴(CDN URL 캐시 + 로컬 사본)
     · 사진 설정 시트 버그 수정(z-index·스크롤·삭제 확인) · 아이 모드 대표 사진 드라이브 원본 직접 표시
     · 아이 모드 🧭 일정 버튼 제목 줄 오른쪽 끝 · 일정 지도(제목 🧭 일정 · 날짜 탭만 · 하단 ‹ › 넘기기 · 번호 배지 1줄)
     · 추억 지도 우리나라 시·군 단위 색칠 · 구 경계 합치기 · 충북 라벨 가운데 정렬
   · v1.2.1: 아이 모드 일정 지도 상단 1줄 통합(‹ 🧭 일정 + 날짜 칩 + N곳) · 📍 위치를 찾지 못한 곳 누를 때마다 순차 이동
     · 파비콘 ?v=121 캐시 갱신 · 폰 지도 하단 카드 손잡이 띠 삭제 · 아이 모드 일정 이모지 자연 표시(시간 이모지 장소명)
     · 추억 지도 우리나라 지역 추가·관리 2단계(시·도 알약 → 도별 시·군) · 제주시/서귀포시 분리 색칠
     · 💰 용돈 탭(설정 ON/OFF · 여행 통화 자동/변경 · 국내 원화 전용 · 수기 환전·쓴 돈 기록 · 어른 모드 경비 맨 끝 아이 용돈)
   · v1.2.2: 어른 모드(폰) 경비 탭 줄 — 고정은 [날짜 ▾] [전체] 까지만, [💰 아이 용돈] · [＋] 는 내 분류 칩 끝에 붙어 함께 가로 스크롤
     · 어른 모드 경비 → 아이 용돈을 보통 경비처럼 컴팩트하게(슬림 요약 띠 · 경비와 같은 크기 목록 · 접힌 환전 기록 토글)
     · 아이 모드 💰 용돈 탭(저금통 대시보드)은 v1.2.1 그대로
   · v1.2.3: 설정 ‘아이 용돈 탭’ 스위치 한 줄(표시 이름 💰 아이) · 경비 3등분 [경비 추가][영수증 인식][환율 계산기]
     · 💱 환율 계산기(내 환전 기록 기준 가중/평균 환율 → 현지 금액을 우리 돈으로 즉시) · 어른 모드 용돈 모달을 보통 경비 입력 폼처럼 컴팩트하게(아이 모드 모달 그대로)
     · 헤더 ⚙️ 왼쪽 🎫 (배지 없음) → 항공·교통 관리(가는 편·오는 편·경유·이동 · 추가/수정/삭제 · 모바일 체크인 링크 · id 별 합치기 포함)
     · 폰 상단 컴팩트(237 → ~195px) + 세로 리듬 6px 통일 · 🖨️ PDF 만들기(어른용 책자 · 아이용 일기장 · 순백색 A4 · window.print · OSM 번호 핀 지도 · 용돈/추억 지도 제외)
   · v1.2.4: 💱 환율 계산기 → 아이 용돈과 완전 분리 + 무료 기준환율 자동(open.er-api.com/v6/latest/KRW · 키 없음 · 출처 표기) + 환율 직접 수정
     · 🎫 항공·교통 모달 '📷 캡처로 자동 채우기'(예약 캡처 1장 → Gemini extractTicket · 가족 사진 0)
     · 어른용 PDF: 그날 산 쇼핑 삭제(아이 글 없으면 경비·동선 지도 2칸 꽉 차게) · 첫 장에 분류별 합계 추가
     · 아이용 일기장: 상단 어른용 틀 통일 · 하단 왼쪽 지도 / 오른쪽 오늘의 생각 50:50 · 맨 아래 💰 내 용돈으로 산 것 칩(ON·그날 기록 있을 때만)
     · 아이용 1장 요약판(순백색 A4 1장 · 비용·금액·경비·용돈·결제 0 · 부연 설명 0)
     · 폰 아이 용돈 쓴 돈 모달 이모지 칸 · 아이 용돈 탭 ON/OFF(allowanceOn) 기기 간 동기화(prefs · allowanceOnAt)
   · v1.2.5: 아이용 PDF 그날 갔던 곳 → 어른용과 같은 세로 타임라인(시간+이모지+장소명 · 긴 이름 줄바꿈) · 시간 없는 일정은 '시간 미정' 없이 시간 칸 비우기
     · 환율 계산기 컴팩트 개편(통화 한 줄 + 여행 기본 통화로 · 금액 큰 칸 · 빠른 금액 칩 4개 · 한 줄 결과 · 작은 출처 줄 누르면 인라인 환율 수정 · [닫기][＋ 이 금액으로 경비 추가])
     · PDF 인쇄 295mm(여유 1.5~2mm)로 삼성 인쇄 미리보기 빈 2쪽(1/2) 방지 · 아이 모드 환전 기록 ↔ 쓴 돈 기록 헤더·안쪽 박스 높이 정렬
     · 아이 모드 쓴 돈 추가 모달 재디자인(2열 겹침 0 · 이모지 칸 · ① 번지 삭제 → 💰 얼마 · 아담한 3줄 카드형) · 환전 기록 추가 모달 2열 겹침 0(iOS date 최소폭)
     · 🎫 항공·교통 캡처 왕복·다구간 동시 인식(extractTicket legs 배열 · 구간 미리보기 카드 · [모두 저장하기] 한 번에 등록)
     · 파비콘 ?v=125 캐시 갱신
   · v1.2.6: 🎫 항공·교통 저장 → 그 날 일정에 출발·도착 2줄 자동 (🛫/🛬 항공 · 🚄 기차 · 🚌 버스 · ⛴️ 배 · 날짜 없으면 가는 편·경유는 첫날, 오는 편은 마지막 날)
     · 티켓을 고치면 연결된 일정 2줄도 함께 갱신(날짜가 바뀌면 이동 · 중복 0 · 손으로 넣은 같은 줄은 새로 만들지 않고 연결) · 티켓을 지우면 일정 2줄도 함께 삭제
     · 파비콘 ?v=126 캐시 갱신
   · v1.2.7: 🖨️ PDF 만들기 전 설정(아이용·어른용 공통) — 🧒 아이 이름 칸 → '아이의 오늘의 생각' 제목이 '○○의 생각' (비우면 '아이의 생각' · 아이용 일기장·1장 요약판·어른용 날짜별 PDF 모두)
     · 📷 아이용 1장 요약판 대표 사진 직접 고르기(여행 전체 기간 썸네일 · 최대 4장 · 0~4장 · 5장째는 안내하고 막음 · 안 고르면 기존 자동 4컷)
     · 📷 아이용·어른용 날짜별 PDF 날짜 아코디언마다 그날 사진 최대 4장 직접 고르기(안 고른 날은 기존 자동 4컷)
     · 이름·고른 사진은 기기 localStorage(ft_pdf_prefs_v1)에만 · 가족 사진 AI 전송 0 · 파비콘 ?v=127 캐시 갱신 */
const CACHE = 'family-travel-v1.2.7';
const CORE = [
  './',
  './index.html',
  './manifest.json',
  './css/style.css',
  './vendor/leaflet.css',
  './vendor/leaflet.js',
  './js/geo-data.js',
  './js/parser.js',
  './js/store.js',
  './js/sync.js',
  './js/photos.js',
  './js/ai.js',
  './js/travel-map.js',
  './js/demo.js',
  './js/ui-kid.js',
  './js/allowance.js',
  './js/tickets.js',
  './js/pdf-print.js',
  './js/ui-adult.js',
  './js/app.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png',
  './assets/fonts/MapoPeacefullA.woff',
  './assets/geo/world-shapes.svg',
  './assets/geo/korea-shapes.svg',
  './assets/postcards/aquarium.svg',
  './assets/postcards/castle.svg',
  './assets/postcards/character-street.svg',
  './assets/postcards/family.svg',
  './assets/postcards/fireworks.svg',
  './assets/postcards/gacha.svg',
  './assets/postcards/hotel.svg',
  './assets/postcards/narita.svg',
  './assets/postcards/parade.svg',
  './assets/postcards/plane.svg',
  './assets/postcards/popcorn.svg',
  './assets/postcards/ramen.svg',
  './assets/postcards/room.svg',
  './assets/postcards/shopping.svg',
  './assets/postcards/skytree.svg',
  './assets/postcards/store.svg',
  './assets/postcards/temple.svg',
  './assets/postcards/tokyo-station.svg',
  './assets/postcards/train.svg',
  './assets/postcards/yokohama.svg',
  './assets/captures/cap-kitkat.svg',
  './assets/captures/cap-pass.svg',
  './assets/captures/cap-pikachu.svg'
];

/* v1.2.0 — 마포한아름 글꼴의 jsDelivr 원본 URL 도 함께 캐시한다 (다른 origin 이라 CORS 모드로 받아 두고,
   오프라인일 때 CSS 의 @font-face 요청을 캐시에서 그대로 돌려준다). jsDelivr 가 막혀 있어도 로컬 사본('./assets/fonts/MapoPeacefullA.woff')이 받쳐 준다. */
const FONT_URLS = [
  'https://cdn.jsdelivr.net/gh/projectnoonnu/noonfonts_2001@1.1/MapoPeacefullA.woff'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE).then((c) => {
      // 하나가 실패해도 나머지는 그대로 캐시하고, 응답을 그대로 보관한다 (cache: 'reload' 로 최신을 받는다)
      const same = CORE.map((u) => c.add(new Request(u, { cache: 'reload' })).catch(() => null));
      const fonts = FONT_URLS.map((u) => c.add(new Request(u, { cache: 'reload', mode: 'cors', credentials: 'omit' })).catch(() => null));
      return Promise.all(same.concat(fonts));
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(
      // psy6742.github.io 아래 다른 앱 캐시(boardgame-play·brain-playground 등)는 건드리지 않는다 — family-travel- 접두사만
      keys.filter((k) => k.startsWith('family-travel-') && k !== CACHE).map((k) => caches.delete(k))
    )).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) {
    // v1.2.0 — 글꼴(마포한아름) CDN URL 만 캐시에서 돌려주고, 그 밖의 앱 밖 요청(드라이브·Gemini·OSM 타일)은 건드리지 않는다
    if (FONT_URLS.indexOf(req.url) >= 0) {
      e.respondWith(
        caches.open(CACHE).then((c) => c.match(req.url)).then((hit) => hit || fetch(req).then((res) => {
          if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req.url, copy)).catch(() => {}); }
          return res;
        }))
      );
    }
    return;
  }

  const ourCache = () => caches.open(CACHE);

  if (req.mode === 'navigate') {
    // 페이지는 네트워크 우선, 없으면 캐시 (오프라인에서도 앱이 열린다)
    e.respondWith(
      fetch(req).then((res) => {
        const copy = res.clone();
        ourCache().then((c) => c.put('./index.html', copy)).catch(() => {});
        return res;
      }).catch(() => ourCache().then((c) => c.match('./index.html')).then((hit) => hit || ourCache().then((c) => c.match('./'))))
    );
    return;
  }

  // 정적 파일은 이 앱의 캐시 우선, 없으면 받아서 캐시
  e.respondWith(
    ourCache().then((c) => c.match(req, { ignoreSearch: true })).then((hit) => hit || fetch(req).then((res) => {
      if (res && res.ok) {
        const copy = res.clone();
        ourCache().then((c) => c.put(req, copy)).catch(() => {});
      }
      return res;
    }))
  );
});
