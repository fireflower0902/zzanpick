// SQLite 스키마와 시드 데이터. Node 22.13+ 내장 node:sqlite 사용 (의존성 0).
import { DatabaseSync } from '../shim/sqlite.js';
import { mkdirSync, readFileSync } from '../shim/fs.js';
import { dirname, join } from '../shim/path.js';
import { fileURLToPath } from '../shim/url.js';
import { APPS, APPS_AT } from './seed-apps.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const DB_PATH = process.env.DB_PATH || join(ROOT, 'data', 'jjanpick.db');

mkdirSync(dirname(DB_PATH), { recursive: true });
export const db = new DatabaseSync(DB_PATH);
// 선택적 필터에서 쓰지 않는 named parameter가 있어도 에러가 나지 않도록 한 prepare 헬퍼
export const prep = sql => { const st = db.prepare(sql); st.setAllowUnknownNamedParameters(true); return st; };
db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;'); // busy_timeout: 다른 스크립트가 쓰는 동안 오류 대신 기다린다

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  nickname TEXT UNIQUE NOT NULL,
  token TEXT UNIQUE NOT NULL,
  points INTEGER NOT NULL DEFAULT 0,
  streak INTEGER NOT NULL DEFAULT 0,
  last_checkin TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 크롤링한 핫딜·적립 정보. 원문은 저장하지 않고 제목·요약·링크(아웃링크)만 보관.
CREATE TABLE IF NOT EXISTS deals (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL,              -- deal(핫딜) | reward(쿠폰·적립·퀴즈)
  source TEXT NOT NULL,
  ext_id TEXT NOT NULL,
  title TEXT NOT NULL,
  store TEXT,
  price INTEGER,                   -- 원 단위로 파싱되면 저장
  price_text TEXT,
  shipping TEXT,
  category TEXT,
  summary TEXT,
  link TEXT NOT NULL,
  views INTEGER DEFAULT 0,
  is_free INTEGER DEFAULT 0,
  raw_title TEXT,                  -- 원본 제목 (정리 규칙 검증용)
  extra_items INTEGER DEFAULT 0,   -- 묶음 상품의 나머지 개수 ("외 N개")
  status TEXT,                     -- ended(품절·종료) | restock(재입고)
  foreign_price TEXT,              -- 해외 가격 표기 ($149, ¥53,800)
  member INTEGER DEFAULT 0,        -- 멤버십 전용가
  reward_type TEXT,                -- quiz | mission | click | coupon | freebie | etc
  reward_amount TEXT,              -- 적립액 표기 (25원, 5P, 최대 1만P)
  posted_at TEXT,
  crawled_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(source, ext_id)
);
CREATE INDEX IF NOT EXISTS idx_deals_posted ON deals(kind, posted_at DESC);

-- 응모 이벤트·정부 혜택. 크롤링 + 사용자 제보 모두 여기에.
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL,              -- event(응모) | gov(정부·지자체 혜택)
  source TEXT NOT NULL,
  ext_id TEXT NOT NULL,
  title TEXT NOT NULL,
  host TEXT,
  benefit TEXT,
  method TEXT,                     -- 추첨 | 선착순 | 전원 | 기타
  raw_title TEXT,
  quality INTEGER NOT NULL DEFAULT 1, -- 0이면 경품·마감·방식을 못 뽑은 잡담성 글 → 목록 아래로
  deadline TEXT,                   -- YYYY-MM-DD
  summary TEXT,
  link TEXT NOT NULL,
  created_by INTEGER REFERENCES users(id),
  hidden INTEGER NOT NULL DEFAULT 0,
  posted_at TEXT,
  crawled_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(source, ext_id)
);
CREATE INDEX IF NOT EXISTS idx_events_deadline ON events(deadline);

CREATE TABLE IF NOT EXISTS event_entries (
  user_id INTEGER NOT NULL REFERENCES users(id),
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  status TEXT NOT NULL,            -- entered | won | lost
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(user_id, event_id)
);

CREATE TABLE IF NOT EXISTS apps (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  monthly_min INTEGER NOT NULL,
  monthly_max INTEGER NOT NULL,
  daily_minutes INTEGER NOT NULL,
  payout TEXT NOT NULL,            -- 현금 | 페이포인트 | 기프티콘
  withdraw TEXT NOT NULL,
  trust INTEGER NOT NULL,          -- 운영 안정성 1~5 (운영사 규모·정산 이력)
  summary TEXT,
  tip TEXT,
  caution TEXT,
  link TEXT,
  updated_at TEXT
);

-- 앱 평점·의견: 한 사람이 앱마다 1개 (수정 가능)
CREATE TABLE IF NOT EXISTS app_ratings (
  id INTEGER PRIMARY KEY,
  app_id TEXT NOT NULL REFERENCES apps(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),      -- 종합 별점
  r_reward INTEGER CHECK (r_reward BETWEEN 1 AND 5),           -- 적립 체감
  r_payout INTEGER CHECK (r_payout BETWEEN 1 AND 5),           -- 출금 편의
  r_ads INTEGER CHECK (r_ads BETWEEN 1 AND 5),                 -- 광고 부담 (5 = 거의 없음)
  r_stable INTEGER CHECK (r_stable BETWEEN 1 AND 5),           -- 앱 안정성 (오류·튕김·정산 지연)
  period TEXT,                                                 -- lt1m | 1to6m | gt6m
  pros TEXT, cons TEXT,                                        -- 태그 (쉼표 구분)
  comment TEXT NOT NULL,
  helpful INTEGER NOT NULL DEFAULT 0,
  hidden INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(app_id, user_id)
);
CREATE TABLE IF NOT EXISTS app_rating_votes (
  user_id INTEGER NOT NULL, rating_id INTEGER NOT NULL REFERENCES app_ratings(id) ON DELETE CASCADE,
  PRIMARY KEY(user_id, rating_id)
);

-- 받은 금액: 월별로 1건. 내 장부의 번 돈에만 더하고 앱 순서에는 쓰지 않는다.
CREATE TABLE IF NOT EXISTS app_earnings (
  id INTEGER PRIMARY KEY,
  app_id TEXT NOT NULL REFERENCES apps(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  month TEXT NOT NULL,                                         -- YYYY-MM (받은 달)
  monthly_earned INTEGER NOT NULL,
  minutes_per_day INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(app_id, user_id, month)
);

-- 사용 현황: 사용 중 / 써봤음(그만둠) / 관심. "많이 쓰는 순"과 홈의 '오늘의 루틴'에 쓰인다.
CREATE TABLE IF NOT EXISTS app_usage (
  user_id INTEGER NOT NULL, app_id TEXT NOT NULL REFERENCES apps(id),
  status TEXT NOT NULL,                                        -- using | quit | want
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(user_id, app_id)
);

-- 신고 (리뷰·게시글·댓글·이벤트 공통). 3건 이상 쌓이면 자동 숨김.
CREATE TABLE IF NOT EXISTS reports (
  user_id INTEGER NOT NULL, target_type TEXT NOT NULL, target_id INTEGER NOT NULL,
  reason TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(user_id, target_type, target_id)
);

CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  board TEXT NOT NULL,             -- free | proof | share | tip | qna
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  share_status TEXT,               -- open | done (나눔 게시판)
  share_mode TEXT,                 -- first(선착순) | draw(추첨)
  winner_id INTEGER REFERENCES users(id),
  likes INTEGER NOT NULL DEFAULT 0,
  comment_count INTEGER NOT NULL DEFAULT 0,
  hidden INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_posts_board ON posts(board, created_at DESC);

CREATE TABLE IF NOT EXISTS comments (
  id INTEGER PRIMARY KEY,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  body TEXT NOT NULL,
  hidden INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS post_likes (
  user_id INTEGER NOT NULL, post_id INTEGER NOT NULL,
  PRIMARY KEY(user_id, post_id)
);

CREATE TABLE IF NOT EXISTS share_applies (
  user_id INTEGER NOT NULL, post_id INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(user_id, post_id)
);

CREATE TABLE IF NOT EXISTS keywords (
  user_id INTEGER NOT NULL, keyword TEXT NOT NULL,
  PRIMARY KEY(user_id, keyword)
);

CREATE TABLE IF NOT EXISTS crawl_runs (
  id INTEGER PRIMARY KEY,
  source TEXT NOT NULL,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  fetched INTEGER DEFAULT 0,
  inserted INTEGER DEFAULT 0,
  error TEXT
);
`);

// ── 컬럼 추가 (기존 DB를 지우지 않고 새 컬럼을 붙인다) ──
function addColumn(table, col, def) {
  const has = db.prepare(`PRAGMA table_info(${table})`).all().some(c => c.name === col);
  if (!has) { db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`); return true; }
  return false;
}
// 이벤트 원본 확인 흐름 (docs/ADMIN.md)
const addedReview = addColumn('events', 'review', "TEXT NOT NULL DEFAULT 'pending'"); // pending | approved | rejected
addColumn('users', 'mascot', 'TEXT');            // 가입할 때 고른 캐릭터: m 짠이 · f 솔이 (비어 있으면 짠이)
addColumn('events', 'found_link', 'TEXT');      // 처음 발견한 곳 (커뮤니티 글·제보 링크). link 는 게시 후 원본 URL
addColumn('events', 'found_urls', 'TEXT');      // 커뮤니티 글 요약 안에 있던 외부 링크 (JSON 배열) — 원본 후보
addColumn('events', 'views', 'INTEGER NOT NULL DEFAULT 0');
addColumn('events', 'winners', 'INTEGER');      // 당첨 인원
addColumn('events', 'announce_date', 'TEXT');   // 당첨 발표일
addColumn('events', 'conditions', 'TEXT');      // 참여 조건 (쉼표 구분: 팔로우,댓글,구매 필요…)
addColumn('events', 'reviewed_at', 'TEXT');
addColumn('events', 'reject_reason', 'TEXT');
addColumn('events', 'link_status', 'TEXT');     // ok | dead | blocked
addColumn('events', 'link_checked_at', 'TEXT');
// 제보 포인트 지급 여부 (게시 확정 시 1회). 이전 방식(제보 즉시 지급)으로 받은 기존 제보는 지급된 것으로 표시
if (addColumn('events', 'rewarded', 'INTEGER NOT NULL DEFAULT 0')) db.exec('UPDATE events SET rewarded = 1 WHERE created_by IS NOT NULL');
if (addedReview) {
  db.exec(`UPDATE events SET found_link = link;
           UPDATE events SET review = 'approved', reviewed_at = datetime('now') WHERE kind = 'gov';`);
}
// 응모함·필터·알림·장부 (docs/BENCHMARK_SUPERTODAY.md 4장)
addColumn('events', 'announce_url', 'TEXT');             // 당첨자 발표 페이지
addColumn('event_entries', 'memo', 'TEXT');              // 나만 보는 메모
addColumn('event_entries', 'remind', 'TEXT');            // deadline,announce
addColumn('event_entries', 'prize_name', 'TEXT');        // 받은 것
addColumn('event_entries', 'prize_value', 'INTEGER');    // 받은 것의 가치(원) — 내 장부에 더해진다
addColumn('event_entries', 'received', 'INTEGER NOT NULL DEFAULT 0');
addColumn('event_entries', 'result_at', 'TEXT');         // 당첨으로 표시한 날
addColumn('users', 'notice_prefs', 'TEXT');
addColumn('keywords', 'created_at', 'TEXT');
db.exec(`
CREATE TABLE IF NOT EXISTS event_visits (                -- 원본에 다녀온 기록 (하루 한 번)
  id INTEGER PRIMARY KEY, event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id),
  opened_at TEXT NOT NULL, sec INTEGER                   -- 응모했다고 표시할 때까지 걸린 초
);
CREATE INDEX IF NOT EXISTS idx_visits_event ON event_visits(event_id);
CREATE TABLE IF NOT EXISTS saved_filters (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), name TEXT NOT NULL, query TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS blocked_words (user_id INTEGER NOT NULL REFERENCES users(id), keyword TEXT NOT NULL, PRIMARY KEY (user_id, keyword));
CREATE TABLE IF NOT EXISTS event_fixes (                 -- 사용자가 알려 준 고칠 점
  id INTEGER PRIMARY KEY, event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id),
  field TEXT NOT NULL, value TEXT, status TEXT NOT NULL DEFAULT 'open', created_at TEXT NOT NULL DEFAULT (datetime('now'))  -- open | accepted | dismissed
);
CREATE TABLE IF NOT EXISTS notices (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), type TEXT NOT NULL, key TEXT NOT NULL, title TEXT NOT NULL, body TEXT, link TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), read_at TEXT, UNIQUE (user_id, key)
);
CREATE TABLE IF NOT EXISTS watch_pages (                 -- 지켜보는 공식 이벤트 목록 페이지
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, url TEXT UNIQUE NOT NULL, active INTEGER NOT NULL DEFAULT 1,
  last_checked TEXT, last_error TEXT, last_links INTEGER, added INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS watch_links (page_id INTEGER NOT NULL REFERENCES watch_pages(id) ON DELETE CASCADE, url TEXT NOT NULL, PRIMARY KEY (page_id, url));
CREATE TABLE IF NOT EXISTS routine_checks (user_id INTEGER NOT NULL REFERENCES users(id), app_id TEXT NOT NULL REFERENCES apps(id), day TEXT NOT NULL, PRIMARY KEY (user_id, app_id, day));
`);
db.exec(`CREATE INDEX IF NOT EXISTS idx_events_review ON events(review, deadline);`);

// 무지출·짠소리·짠내존·루틴 시간대 (docs/PLAN.md 14장)
addColumn('users', 'daily_goal', 'INTEGER NOT NULL DEFAULT 10000'); // 저지출 기준(하루)
addColumn('posts', 'price', 'INTEGER');      // 사고 싶은 것의 값 / 그날 쓴 돈
addColumn('posts', 'result', 'TEXT');        // held(참았다) | bought(샀다)
addColumn('posts', 'log_day', 'TEXT');
addColumn('app_usage', 'slot', 'TEXT');      // am | noon | pm (없으면 아무 때나)
addColumn('users', 'recover_hash', 'TEXT');   // 기록 되찾기 코드 (원문은 저장하지 않는다)
addColumn('users', 'month_budget', 'INTEGER'); // 한 달 생활비 예산 (고정비 빼고)
addColumn('event_entries', 'claim_by', 'TEXT'); // 경품 받는 기한
addColumn('event_entries', 'use_by', 'TEXT');   // 경품 쓰는 기한
addColumn('event_entries', 'used', 'INTEGER NOT NULL DEFAULT 0');
addColumn('posts', 'result_at', 'TEXT');        // 참았다/샀다를 고른 날
db.exec(`
CREATE TABLE IF NOT EXISTS spend_logs (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), day TEXT NOT NULL, amount INTEGER NOT NULL, category TEXT NOT NULL, memo TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE INDEX IF NOT EXISTS idx_spend ON spend_logs(user_id, day);
CREATE TABLE IF NOT EXISTS spend_zero (user_id INTEGER NOT NULL REFERENCES users(id), day TEXT NOT NULL, PRIMARY KEY (user_id, day));
CREATE TABLE IF NOT EXISTS challenge_joins (key TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id), start_day TEXT NOT NULL, done_at TEXT, PRIMARY KEY (key, user_id, start_day));
CREATE TABLE IF NOT EXISTS ask_votes (post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id), v TEXT NOT NULL, PRIMARY KEY (post_id, user_id));
CREATE TABLE IF NOT EXISTS places (
  id INTEGER PRIMARY KEY, source TEXT NOT NULL,            -- gov(착한가격업소) | user(제보)
  name TEXT NOT NULL, cat TEXT NOT NULL, sido TEXT, sigungu TEXT, addr TEXT, menus TEXT NOT NULL, price INTEGER,   -- price: 한 끼가 되는 메뉴 중 가장 싼 값
  lat REAL, lng REAL, near INTEGER NOT NULL DEFAULT 0,     -- near=1: 같은 길의 가까운 번지로 짐작한 위치
  open_ok INTEGER NOT NULL DEFAULT 0,                      -- 상가정보에 같은 이름의 가게가 있음
  as_of TEXT, review TEXT NOT NULL DEFAULT 'approved', hidden INTEGER NOT NULL DEFAULT 0, created_by INTEGER REFERENCES users(id), memo TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_places_geo ON places(lat, lng); CREATE INDEX IF NOT EXISTS idx_places_sg ON places(sido, sigungu, price);
CREATE TABLE IF NOT EXISTS place_menus ( -- 메뉴로 거르기용. menus에서 만들어 내는 값이라 서버를 켤 때 새로 채운다
  place_id INTEGER NOT NULL REFERENCES places(id) ON DELETE CASCADE, tag TEXT NOT NULL, name TEXT NOT NULL, price INTEGER NOT NULL, PRIMARY KEY(tag, place_id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS idx_place_menus_p ON place_menus(place_id);
CREATE TABLE IF NOT EXISTS place_saves (place_id INTEGER NOT NULL REFERENCES places(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id), PRIMARY KEY (place_id, user_id));
CREATE TABLE IF NOT EXISTS place_checks (place_id INTEGER NOT NULL REFERENCES places(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id), day TEXT NOT NULL, v TEXT NOT NULL, price INTEGER, PRIMARY KEY (place_id, user_id, day));
CREATE TABLE IF NOT EXISTS place_notes (id INTEGER PRIMARY KEY, place_id INTEGER NOT NULL REFERENCES places(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id), body TEXT NOT NULL, hidden INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS routine_items (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), name TEXT NOT NULL, slot TEXT, link TEXT);
CREATE TABLE IF NOT EXISTS routine_item_checks (item_id INTEGER NOT NULL REFERENCES routine_items(id) ON DELETE CASCADE, day TEXT NOT NULL, PRIMARY KEY (item_id, day));
-- 공유한 루틴: 올릴 때의 모습 그대로 남긴다 (글은 posts, board = 'routine'). app_id 가 없으면 직접 적은 할 일
CREATE TABLE IF NOT EXISTS post_routines (post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE, ord INTEGER NOT NULL, app_id TEXT REFERENCES apps(id), name TEXT NOT NULL, slot TEXT, PRIMARY KEY (post_id, ord));
CREATE TABLE IF NOT EXISTS routine_saves (user_id INTEGER NOT NULL REFERENCES users(id), post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE, created_at TEXT NOT NULL DEFAULT (datetime('now')), PRIMARY KEY (user_id, post_id));
CREATE INDEX IF NOT EXISTS idx_routine_saves_post ON routine_saves(post_id);
-- 2026-12-24 4차: 고정비 · 챙길 것 · 가게 특징 · 퀴즈 했어요
CREATE TABLE IF NOT EXISTS fixed_costs (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), name TEXT NOT NULL, amount INTEGER NOT NULL, pay_day INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS cares (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), title TEXT NOT NULL, day TEXT NOT NULL, before TEXT NOT NULL DEFAULT '0', done_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS place_tags (place_id INTEGER NOT NULL REFERENCES places(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id), tag TEXT NOT NULL, PRIMARY KEY (place_id, user_id, tag));
CREATE TABLE IF NOT EXISTS reward_checks (user_id INTEGER NOT NULL REFERENCES users(id), deal_id INTEGER NOT NULL REFERENCES deals(id) ON DELETE CASCADE, day TEXT NOT NULL, PRIMARY KEY (user_id, deal_id));
`);
addColumn('watch_links', 'status', 'TEXT');       // ok | manual | dup | over | sale(할인 행사라 거름) | maybe(근거가 부족해 거름) | old(처음 볼 때 이미 있던 글)
addColumn('watch_links', 'title', 'TEXT');
addColumn('watch_links', 'seen_at', 'TEXT');
// 짠내존 '진짜 싼 집' (server/cheap.js). 서버를 켤 때마다 새로 셈한다. g_*: 싸다고 본 근거가 된 메뉴
for (const [c, t] of [['main', 'TEXT'], ['grade', 'INTEGER'], ['g_name', 'TEXT'], ['g_price', 'INTEGER'], ['g_tag', 'TEXT'], ['g_mid', 'INTEGER'], ['g_off', 'INTEGER'], ['g_n', 'INTEGER'], ['g_where', 'TEXT'], ['menus0', 'TEXT'], ['fixed_at', 'TEXT']]) addColumn('places', c, t);
for (const [c, t] of [['grade', 'INTEGER'], ['mid', 'INTEGER'], ['off', 'INTEGER'], ['n', 'INTEGER'], ['area', 'TEXT']]) addColumn('place_menus', c, t);
db.exec(`CREATE TABLE IF NOT EXISTS place_fixes (place_id INTEGER NOT NULL REFERENCES places(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id), menu TEXT NOT NULL, price INTEGER NOT NULL, day TEXT NOT NULL, PRIMARY KEY (place_id, user_id, menu))`); // 메뉴판 값이 바뀌었다는 제보
// 짠내존 음식 종류 (server/kinds.js). side: eat|cafe|life, kind: 대표 종류, kinds: 최대 3개, pick: 제보한 사람이 고르거나 운영자가 정한 종류
for (const c of ['side', 'kind', 'kinds', 'pick']) addColumn('places', c, 'TEXT'); addColumn('place_menus', 'kind', 'TEXT');
// 운영자 화면 (docs/ADMIN.md). events.review 에 draft(작성 중)·scheduled(예약)가 더해진다
db.exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)');
// auto: 사람 없이 올렸는지 · auto_at: 기계가 살펴본 때 · auto_note: 올린 근거 문장(JSON) 또는 올리지 않은 까닭
addColumn('events', 'auto', 'INTEGER NOT NULL DEFAULT 0'); addColumn('events', 'auto_at', 'TEXT'); addColumn('events', 'auto_note', 'TEXT');
addColumn('events', 'publish_at', 'TEXT'); addColumn('events', 'pinned', 'INTEGER NOT NULL DEFAULT 0'); addColumn('users', 'stopped_until', 'TEXT'); addColumn('users', 'stop_reason', 'TEXT');
db.exec(`CREATE TABLE IF NOT EXISTS admin_logs (id INTEGER PRIMARY KEY, at TEXT NOT NULL DEFAULT (datetime('now')), who TEXT NOT NULL, act TEXT NOT NULL, target TEXT);
CREATE TABLE IF NOT EXISTS announcements (id INTEGER PRIMARY KEY, text TEXT NOT NULL, link TEXT, from_day TEXT NOT NULL, until_day TEXT NOT NULL, off_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS report_done (target_type TEXT NOT NULL, target_id INTEGER NOT NULL, at TEXT NOT NULL, act TEXT NOT NULL, PRIMARY KEY (target_type, target_id));`);
addColumn('spend_logs', 'place_id', 'INTEGER');  // 짠내존에서 먹고 적은 기록
addColumn('spend_logs', 'saved', 'INTEGER');     // 그 지역 평균 외식비보다 덜 낸 돈

for (const [c, d] of [['alias', 'TEXT'], ['android', 'TEXT'], ['ios', 'TEXT'], ['global', 'INTEGER'], ['g_rating', 'REAL'], ['g_count', 'INTEGER'], ['g_dl', 'TEXT'], ['g_dl_n', 'INTEGER'], ['g_miss', 'INTEGER NOT NULL DEFAULT 0'], ['i_rating', 'REAL'], ['i_count', 'INTEGER'], ['i_miss', 'INTEGER NOT NULL DEFAULT 0'], ['icon', 'TEXT'], ['store_at', 'TEXT'], ['off_at', 'TEXT']]) addColumn('apps', c, d); // 앱스토어·구글플레이에서 읽은 값

// ── 시드 ────────────────────────────────────────────
const upsertApp = db.prepare(`INSERT INTO apps (id, name, category, monthly_min, monthly_max, daily_minutes, payout, withdraw, trust, summary, tip, caution, link, updated_at, alias, android, ios, global)
  VALUES ($id, $name, $cats, 0, 0, 0, $pay, $withdraw, 3, $summary, $tip, $caution, $link, $at, $alias, $android, $ios, $global)
  ON CONFLICT(id) DO UPDATE SET name = excluded.name, category = excluded.category, monthly_min = 0, monthly_max = 0, daily_minutes = 0, payout = excluded.payout, withdraw = excluded.withdraw, summary = excluded.summary, tip = excluded.tip,
    caution = excluded.caution, link = excluded.link, updated_at = excluded.updated_at, alias = excluded.alias, android = excluded.android, ios = excluded.ios, global = excluded.global, off_at = NULL`);
const STORE = JSON.parse(readFileSync(new URL('./seed/app-stores.json', import.meta.url), 'utf8')), setStore = db.prepare(`UPDATE apps SET g_rating = $g_rating, g_count = $g_count, g_dl = $g_dl, g_dl_n = $g_dl_n, i_rating = $i_rating, i_count = $i_count, icon = $icon, store_at = $at WHERE id = $id AND (store_at IS NULL OR store_at < $at OR icon IS NULL)`);
for (const a of APPS) upsertApp.run({ tip: null, caution: null, link: null, alias: null, android: null, ios: null, global: 0, withdraw: '', at: APPS_AT, ...a, cats: a.cats.join(','), pay: a.pay.join(',') });
for (const [id, s] of Object.entries(STORE)) setStore.run({ g_rating: null, g_count: null, g_dl: null, g_dl_n: null, i_rating: null, i_count: null, ...s, id });
{ const ids = new Set(APPS.map(a => a.id)); for (const { id } of db.prepare('SELECT id FROM apps WHERE off_at IS NULL').all()) if (!ids.has(id)) db.prepare(`UPDATE apps SET off_at = datetime('now') WHERE id = ?`).run(id); } // 목록에서 뺀 앱은 지우지 않고 가린다 (남긴 평가가 있을 수 있다)

const userCount = db.prepare('SELECT COUNT(*) c FROM users').get().c;
// ⚠ 데모용 가짜 사용자·글·리뷰. 실제 출시 땐 DEMO_SEED=0 으로 끄고, 운영진이 쓴 실제 글로 시작할 것.
if (userCount === 0 && process.env.DEMO_SEED !== '0') seedCommunity();

function seedCommunity() {
  const addUser = db.prepare('INSERT INTO users (nickname, token, points) VALUES (?, ?, ?)');
  const users = [['짠순이마스터', 1240], ['만보걷는직장인', 860], ['응모왕', 2310], ['커피값벌기', 420]]
    .map(([n, p]) => Number(addUser.run(n, 'seed-' + n, p).lastInsertRowid));
  const addPost = db.prepare(`INSERT INTO posts (user_id, board, title, body, share_status, share_mode, likes, created_at)
    VALUES (?,?,?,?,?,?,?, datetime('now', ?))`);
  addPost.run(users[0], 'tip', '토스+모니모+캐시워크 3종 루틴 공유합니다',
    '아침 출근길 걷기 → 점심에 토스 만보기·모니모 젤리 수령 → 자기 전 캐시워크 적립.\n하루 10분 안쪽인데 월 1만원 조금 넘게 나와요. 자정 전에 꼭 받으세요(초기화됨)!', null, null, 32, '-2 hours');
  addPost.run(users[2], 'proof', '이번 달 응모 당첨 인증 (스타벅스 3장)',
    '쿠폰 게시판에 올라온 SNS 이벤트 15개 응모해서 3개 당첨됐어요. 댓글 이벤트가 확률 제일 좋네요.', null, null, 18, '-5 hours');
  addPost.run(users[1], 'share', '편의점 1+1 남는 거 나눔합니다 (추첨)',
    'GS25 바나나우유 1+1 증정분 기프티콘 2장 나눔해요. 신청 댓글 남겨주시면 내일 저녁 추첨합니다.', 'open', 'draw', 9, '-1 hours');
  addPost.run(users[3], 'qna', '설문 앱 중에 현금 출금 제일 빠른 곳 어디인가요?',
    '패널나우랑 엠브레인 고민 중인데 최소 출금 금액이 궁금합니다.', null, null, 3, '-30 minutes');
  addPost.run(users[0], 'free', '고정지출 점검했더니 OTT 3개 구독 중이었네요',
    '앱테크로 한 달 1.5만원 버는 것보다 안 보는 구독 하나 끊는 게 더 컸습니다 ㅎㅎ', null, null, 12, '-1 days');

  const addRating = db.prepare(`INSERT INTO app_ratings (app_id,user_id,rating,r_reward,r_payout,r_ads,r_stable,period,pros,cons,comment,helpful)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`);
  const R = [
    ['toss', 0, 5, 4, 4, 3, 5, 'gt6m', '출금 쉬움,퀴즈 쉬움', '광고 많음', '만보기+행운퀴즈만 챙겨도 커피값은 나와요. 토스페이로 쓰면 수수료도 없음.', 7],
    ['toss', 1, 4, 3, 4, 2, 5, 'gt6m', '출금 쉬움', '광고 많음,적립 줄었음', '예전보다 포인트가 줄긴 했는데 그래도 제일 꾸준함', 3],
    ['monimo', 0, 5, 4, 5, 4, 4, '1to6m', '출금 쉬움,광고 적음', '', '젤리 → 모니머니 → 계좌 수수료 없이 바로 출금되는 게 최고', 9],
    ['monimo', 2, 4, 3, 5, 4, 4, '1to6m', '출금 쉬움', '시간 많이 듦', '걷기 인증 + 모니스쿨 퀴즈까지 하면 은근 쏠쏠', 2],
    ['cashwalk', 1, 3, 3, 2, 2, 4, 'gt6m', '시간 적게 듦', '출금 조건 까다로움,광고 많음', '현금 출금이 안 되고 상품 교환만 돼서 아쉬워요', 4],
    ['embrain', 2, 3, 4, 3, 5, 3, '1to6m', '적립 많음,광고 적음', '시간 많이 듦', '설문 단가는 좋은데 스크리닝 탈락이 너무 잦아요', 6],
    ['embrain', 3, 2, 3, 3, 5, 3, 'lt1m', '광고 적음', '시간 많이 듦,개인정보 요구', '프로필 설문만 30분 했는데 배정이 별로 없네요', 1],
    ['tiktok-lite', 3, 2, 2, 3, 1, 3, 'lt1m', '', '적립 줄었음,광고 많음,시간 많이 듦', '처음 며칠만 많이 주고 이후엔 친구 초대 아니면 거의 안 쌓여요', 5],
    ['naverpay', 0, 4, 3, 4, 4, 5, 'gt6m', '시간 적게 듦,이벤트 많음', '', '영수증 리뷰 + 클릭적립 습관 들이면 은근 모여요', 2],
  ];
  for (const r of R) addRating.run(r[0], users[r[1]], ...r.slice(2));
  const addEarn = db.prepare(`INSERT INTO app_earnings (app_id,user_id,month,monthly_earned,minutes_per_day) VALUES (?,?,strftime('%Y-%m','now','-1 month'),?,?)`);
  for (const [a, u, m, min] of [['toss', 0, 6200, 8], ['toss', 1, 4100, 6], ['monimo', 0, 4800, 5], ['monimo', 2, 3900, 7],
    ['cashwalk', 1, 3200, 3], ['embrain', 2, 9000, 25], ['embrain', 3, 2500, 30], ['tiktok-lite', 3, 2100, 40], ['naverpay', 0, 3500, 4]]) {
    addEarn.run(a, users[u], m, min);
  }
  const addUse = db.prepare(`INSERT INTO app_usage (user_id, app_id, status) VALUES (?,?,?)`);
  for (const [u, a, st] of [[0, 'toss', 'using'], [0, 'monimo', 'using'], [0, 'naverpay', 'using'], [1, 'toss', 'using'], [1, 'cashwalk', 'using'],
    [2, 'monimo', 'using'], [2, 'embrain', 'using'], [3, 'embrain', 'quit'], [3, 'tiktok-lite', 'quit'], [3, 'toss', 'want']]) addUse.run(users[u], a, st);
}
