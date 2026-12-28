# 짠픽 (프로토타입)

응모, 앱테크, 무지출, 짠내존 네 가지를 한곳에 모은 짠테크 웹앱입니다. 마스코트는 **짠이**와 **솔이**(이름은 임시)이고, 가입할 때 한 명을 고릅니다.

| 탭 | 색 | 하는 일 |
|---|---|---|
| 홈 | 하늘 | 오늘 쓴 돈, 오늘 할 것, 네 메뉴의 오늘 치 |
| 응모 | 노랑 | 이벤트 찾기·필터, 내 응모함, 제보 |
| 앱테크 | 초록 | 내 루틴(아침·점심·저녁), 퀴즈·적립, 앱 모음(170개, 종류·휴대폰·스토어 평점으로 고르기) |
| 무지출 | 파랑 | 지출 달력, 챌린지 5종, 짠소리(살까 말까 투표·인증) |
| 짠내존 | 주황 | 착한가격업소 지도, 최소~최대 가격 조건, 싼 집 표시, 메뉴별 최저가, 메뉴·종류·거리 필터, 가격 고치기·제보 |

**휴대폰 시험판**: https://fireflower0902.github.io/zzanpick/ (서버 없이 휴대폰 안에서만 돌아가는 화면. 기록은 그 기기에만 남습니다)

문서: [기능 설명서](docs/FEATURES.md), [짠내존 음식 종류 기준](docs/ZONE_KINDS.md), [배포·DB 검토](docs/DEPLOY.md). 기획·조사·운영 문서는 저장소에 올리지 않고 `docs/`에만 둡니다.

화면은 두 곳입니다. 서로의 화면과 API가 열리지 않습니다.

| | 주소 | 누가 |
|---|---|---|
| 고객 화면 | http://localhost:5173 | 누구나 |
| 운영자 화면 | http://localhost:5174 | 운영자 로그인. 계정을 만들기 전에는 이 컴퓨터에서만 |

예전 디자인 시안은 운영자 서버의 `/design/concepts.html`, `/design/characters.html`, `/design/wireframes.html`에 있습니다.

## 실행
Node.js 22.13 이상만 있으면 됩니다 (외부 패키지 없음).

```bash
npm start          # http://localhost:5173  — 첫 실행 시 자동 수집, 이후 15분마다 (이벤트 지도는 15분마다 200곳씩 살핌)
npm run crawl      # 수동 수집
npm run reset      # DB 삭제 후 재수집
```

환경변수 (`.env` 또는 셸):
| 이름 | 기본값 | 설명 |
|---|---|---|
| `PORT` | 5173 | 고객 서버 포트 |
| `ADMIN_PORT` | PORT + 1 | 운영자 서버 포트. 0이면 켜지 않음 |
| `ADMIN_HOST` | 127.0.0.1 | 운영자 서버가 받을 주소. 기본은 이 컴퓨터에서만 |
| `PUBLIC_URL` | http://localhost:PORT | 고객 화면 주소. 운영자 화면의 "고객 화면 열기"와 카카오톡 공유 미리보기에 씀 |
| `CRAWL_INTERVAL_MIN` | 15 | 자동 수집 주기(분), 0이면 끔, 최소 10 |
| `DATA_GO_KR_KEY` | — | 공공데이터포털 '대한민국 공공서비스(혜택) 정보' 인증키 → 정부혜택 수집 |
| `DB_PATH` | data/jjanpick.db | SQLite 파일 |
| `NAVER_HUB_ID`, `NAVER_HUB_SECRET` | — | 운영자 화면의 네이버 카페·블로그·웹 검색 |
| `KAKAO_REST_KEY` | — | 운영자 화면의 다음 카페·블로그·웹 검색 |
| `THREADS_TOKEN` | — | 운영자 화면의 스레드 검색 (메타 앱 심사 필요) |
| `ADMIN_TOKEN` | — | 스크립트로 운영자 API를 부를 때 쓰는 토큰(`X-Admin-Token` 헤더). 화면 로그인과 별개 |
| `DEMO_SEED` | 1 | 0이면 데모용 가짜 사용자·글·평가를 넣지 않음 (출시 시 0) |

## 구조
```
server/
  server.js          API + 정적 파일 서버 (node:http)
  db.js              스키마·시드 (node:sqlite)
  seed-apps.js       앱테크 앱 170개 목록 (종류, 받는 방법, 스토어 번호)
  ranking.js         앱 모음 정렬·거르기, 쿠폰게시판 말머리 ↔ 앱 연결
  events.js          이벤트 API (필터·문장 찾기·응모함·방문 시간·제보·정정·알림함)
  spend.js           무지출 달력·챌린지·짠소리 API
  cheap.js           짠내존 '진짜 싼 집' 판정 (한 끼 값, 지역·음식별 견주기)
  find.js            운영자용 카페·블로그·웹 실시간 검색 (저장하지 않음)
  kinds.js           짠내존 음식 종류 25가지와 메뉴 분류 규칙
  zone.js            짠내존 API (지도·필터 개수·찜·가격 확인·제보)
  seed/places.json   착한가격업소 12,494곳 (처음 켤 때 자동으로 넣음)
  taxonomy.js        플랫폼·할 일·경품·응모 시간 분류와 문장 → 필터 변환
  admin.js           운영자 서버와 이벤트 API (확인·임시저장·예약·게시·미리보기·찾아오기)
  admin-auth.js      운영자 로그인
  admin-desk.js      오늘·신고·가게 고치기·공지·회원·기록·백업
  crawler/
    sources.js       수집 소스 정의 (뽐뿌 RSS 4종, 루리웹 RSS, 정부24 API)
    fetch.js         robots.txt 검사, RSS 파서
    parse.js         제목 → 쇼핑몰/가격/배송비/카테고리/마감일/방식/경품
    clean.js         핫딜 정리·짠지수·퀴즈 분류·이벤트 품질
    extract.js       이벤트 원본 페이지 → 마감·경품·인원·조건 + 근거 문장 (운영자 요청 시 한 페이지)
    openlist.js      수집을 허용한 공개 이벤트 목록 (12시간에 한 번, 확인 대기로)
    watch.js         링크 일괄 등록, 이벤트 게시판에서 새 글 찾기 (게시판마다 12~48시간에 한 번)
    scout.js         홈페이지 주소 하나로 이벤트 게시판과 공식 SNS 계정 찾기 (한 사이트에 최대 6쪽, 1초 간격)
    spots.js         이벤트 지도: 이벤트가 들어올 때마다 주최처를 더하고 15분마다 200곳씩 정찰
    crawl.js, run.js 수집 실행기
demo/                휴대폰 시험판: 서버 코드를 브라우저 안에서 돌리는 대체 모듈(shim)과 SQLite(wasm)
public/              모바일 SPA (index.html, styles.css, PWA manifest)
  js/                main(라우터) core(공통) home events box apps spend zone more rows char(짠이·솔이) icons app-icons ui-icons routines
  vendor/            MapLibre GL 5.6.0 (짠내존에서만 불러옴)
admin/               운영자 화면 (고객 서버에서는 열리지 않음). design/ 은 예전 시안
```

## 자료 갱신
```bash
# 휴대폰 시험판 다시 올리기 (site/ 를 만들어 gh-pages 가지로 보냄)
sh scripts/pages-push.sh

# 이벤트 지도: 후보 넣기(앱이 천천히 살핌) / 정찰 결과 넣기 / 규칙이 바뀐 뒤 다시 판정
node scripts/map-seeds.mjs 후보.json
node scripts/map-import.mjs 결과.jsonl
node scripts/map-clean.mjs --dry

# 기능 설명서 다시 만들기 (내용은 scripts/features-data.mjs)
node scripts/features.mjs

# 원본을 확인한 이벤트 올리기 (이미 있는 링크와 마감 지난 것은 건너뜀)
node scripts/publish-events.mjs data/verified-events-2026-12-24.json http://localhost:5174

# 식당 자료 (분기마다): docs/SOURCES.md 9장의 두 파일을 한 폴더에 받은 뒤
cd <자료 폴더> && python3 <프로젝트>/scripts/places-geo.py
python3 scripts/places-build.py <자료 폴더> 2026-12-31
```
식당은 DB에 착한가격업소가 하나도 없을 때만 자동으로 들어갑니다. 이미 쓰는 DB의 식당을 새 자료로 바꾸는 기능은 아직 없습니다.

## 수집 원칙
공식 RSS·공개 API만, robots.txt 준수, 제목·요약·링크만 저장, 원문 아웃링크. 자세한 내용은 기획서 6장.

응모 이벤트는 커뮤니티 글을 단서로만 쓰고, 운영자가 주최 측 원본을 확인한 것만 앱에 게시하며 원본으로 연결합니다 (docs/ADMIN.md). 정부24 API 항목은 바로 게시.

이벤트 후보가 들어오는 길은 다섯 가지입니다: 커뮤니티 RSS(단서), 공개 이벤트 목록, 사용자 제보, 운영자 링크 등록(검색으로 찾기·붙여넣어 담기), 공식 이벤트 페이지 확인. 어느 길로 와도 운영자가 원본을 확인해야 게시됩니다.

`backup/`에는 큰 변경 전의 코드와 DB 사본이 있습니다.
