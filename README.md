# 🌿 우리 가족 여행 기록 v1.0

우리 가족의 여행을 차곡차곡 쌓는 여행 노트 웹앱입니다.
어른은 폰에서, 아이는 패드(아이 모드)에서 열어요.

- 라이브: https://psy6742.github.io/family-travel/
- 테마: 세이지 그린 (`#6E947A` · `#4E7059` · 바탕 `#F6F8F3`)

## 기능

### 어른 모드 (폰) — 4탭
1. **경로** — 날짜 칩 자동 생성 · 일정 카드(시간·장소·메모·📍 구글맵) · `＋ 일정 추가` · `일정 한 번에 붙여 넣기`(AI 없이 규칙 파서 → 미리보기 표에서 고친 뒤 일괄 저장) · 일정별 가족 사진 썸네일 · 사진 모달(`원본 보기` → 드라이브에서 잠깐 불러오고 닫으면 `revokeObjectURL`로 바로 비움)
2. **경비** — 사용자 정의 분류 · 통화별 합계(국내는 원화만) · 환율 메모(국내 숨김 · 자동 환산 안 함) · `＋ 경비 추가하기` · `📷 영수증 인식 (Gemini)`
3. **짐목록** — 사용자 정의 분류 · 진행률 바 체크리스트 · `＋ 항목 추가` · `이전 여행 불러오기`
4. **쇼핑리스트** — 사용자 정의 구매처 · `📍 근처 <구매처> (구글맵)` · `📷 캡쳐 올리기 (Gemini 분석)`(압축 캡쳐를 IndexedDB에 보관) · `샀어요` · `👍 좋아요` / `👎 싫어요`

### 아이 모드 (아이패드 가로 1180×690, 스크롤 0)
- **일정** — 날짜 스트립 · 일정별 대표 사진 카드(후보 썸네일로 대표 사진 고르기) · `📷 사진 찍기/올리기` · `📝 오늘의 생각`(Gaegu 손글씨 자동 저장)
- **추억 지도** — `세계 지도` / `우리나라 지도` 토글(실제 국가·시·도 GeoJSON 실루엣 SVG + 동아시아 확대경) · 다녀온 지역은 진한 세이지, 그 나라는 연한 세이지 · `다녀온 나라 N개 · 지역 M곳` · 지역 추가/관리
- 아이 모드에는 **경비·짐·쇼핑 탭이 나타나지 않습니다.**

### 설정 (⚙️)
- Gemini API 키(이 기기에만 저장)
- 구글 드라이브 Apps Script 주소 + 가족 코드(배우자와 공유)
- JSON / TXT 내보내기 · 가져오기 · 여행 편집/삭제 · 예시 여행 둘러보기

## 🔒 프라이버시 경계

- **가족 여행 사진(인물·풍경)은 어떤 AI API·외부 공유에도 연결되지 않습니다.** 사진 업로드 경로(`js/photos.js`)에는 AI 호출 코드가 없습니다.
- Gemini API(`js/ai.js`)는 사용자가 직접 누르는 **① 쇼핑 캡쳐 분석 ② 영수증 인식** 두 버튼에서, 그 자리에서 고른 이미지 1장에 한해서만 호출합니다.
- 평소 기기에는 가벼운 압축 썸네일(IndexedDB)만 두고, 원본은 **내 구글 드라이브**에만 업로드합니다.
- `원본 보기`는 드라이브에서 받아 메모리(ObjectURL)로만 표시하고, 사진 창을 닫을 때 `URL.revokeObjectURL()`로 해제합니다.
- 앱 설정(API 키·가족 코드)은 내보내기 파일·드라이브 동기화 데이터에 들어가지 않습니다.
- Apps Script는 `피클_가족여행_백업` 폴더만 사용합니다(다른 앱 백업과 분리).

## 구글 드라이브 가족 공유 (Apps Script)

`downloads/family-travel/family-travel-apps-script.js` (`.txt`) 파일을 Apps Script에 붙여넣고 웹 앱으로 배포한 뒤,
주소(`.../exec`)와 가족 코드를 설정(⚙️)에 넣으면 가족 모두가 같은 기록을 보고 고칩니다.

- `GET ?action=health` / `family_load` / `family_meta` / `photo_get` / `photo_list`
- `POST {action:'family_save' | 'photo_upload' | 'photo_delete'}`
- 연결이 없어도 앱은 localStorage + IndexedDB로 100% 동작합니다.

## 구조

```
index.html · manifest.json · sw.js
css/style.css
js/
  geo-data.js   지도 데이터 (tools/make_geo_assets.py 생성)
  parser.js     일정 붙여넣기 규칙 파서
  store.js      여행 기록 (localStorage: ft_v1 / 예시 ft_v1_demo / 설정 ft_settings_v1)
  sync.js       Apps Script 텍스트 동기화
  photos.js     썸네일·캡쳐 IndexedDB, 드라이브 원본 업로드/받기 (AI 없음)
  ai.js         Gemini 호출 2가지 (쇼핑 캡쳐 · 영수증)
  demo.js       예시 여행
  ui-adult.js   어른 모드 4탭 + 사진 모달
  ui-kid.js     아이 모드 일정 + 추억 지도
  app.js        뼈대 · 모드 전환 · 설정/여행 창
assets/         글꼴(Jua·Gowun Dodum·Gaegu) · 지도 SVG · 엽서/캡쳐 일러스트
icons/          PWA 아이콘 (세이지 그린 종이비행기)
tools/          지도 생성 · 아이콘 생성 · 검증 스크립트
```
