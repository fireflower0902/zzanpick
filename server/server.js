// 짠픽 API + 정적 파일 서버 (의존성 0, node:http)
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { join, dirname, extname, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes, randomInt } from 'node:crypto';
import './guard.js';

await loadEnv();
const { db, prep } = await import('./db.js');
const { rankApps, startApps, rewardsForApp, ratingStats, dedupeRewards, SORTS, CATS, PAYS } = await import('./ranking.js');
const { runCrawl } = await import('./crawler/crawl.js');
const { jjanScore } = await import('./crawler/clean.js');
const { runWatch } = await import('./crawler/watch.js');
const { growMap, traceOne } = await import('./crawler/spots.js');
const { refreshAppStores } = await import('./crawler/app-stores.js');
const { runOpenList } = await import('./crawler/openlist.js');
const { runYoutube, discover } = await import('./crawler/youtube.js');
const { runAuto, recheckAuto, sweep } = await import('./auto.js');
const { registerAdmin, startAdmin, movedAdmin } = await import('./admin.js');
const { registerEvents } = await import('./events.js');
const { registerSpend } = await import('./spend.js'), { registerRoutines } = await import('./routines.js');
const { registerZone } = await import('./zone.js');
const { registerLife } = await import('./life.js');
const { registerAccount } = await import('./account.js');
const { rewardFeed, registerRewards } = await import('./rewards.js');

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = join(ROOT, 'public'), ADMIN = join(ROOT, 'admin');
const PORT = +(process.env.PORT || 5173);
const CRAWL_MIN = +(process.env.CRAWL_INTERVAL_MIN || 15);

const POINTS = { post: 10, comment: 2, rating: 20, earning: 10, checkin: 5, eventReport: 5, eventFix: 3 };
const PROS = ['적립 많음', '출금 쉬움', '시간 적게 듦', '광고 적음', '퀴즈 쉬움', '이벤트 많음', '오래 써도 꾸준함'];
const CONS = ['적립 줄었음', '출금 조건 까다로움', '광고 많음', '오류 잦음', '개인정보 요구', '시간 많이 듦', '초대 강요'];
const REPORT_HIDE_AT = 3;
const BOARDS = ['free', 'proof', 'share', 'tip', 'qna'];

// ── 라우터 ─────────────────────────────────────────
const routes = [];
const route = (method, pattern, handler) => {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => (keys.push(k), '([^/]+)')) + '$');
  routes.push({ method, re, keys, handler });
};

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const need = (cond, status, msg) => { if (!cond) throw new HttpError(status, msg); };

function currentUser(req) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  return token ? db.prepare('SELECT id, nickname, points, streak, last_checkin, mascot FROM users WHERE token = ?').get(token) : null;
}
const requireUser = req => { const u = currentUser(req); need(u, 401, '로그인이 필요해요'); return u; };
const addPoints = (uid, n) => db.prepare('UPDATE users SET points = points + ? WHERE id = ?').run(n, uid);
const str = (v, max, name) => {
  const s = String(v ?? '').trim();
  need(s.length > 0, 400, `${name}을(를) 입력해 주세요`);
  need(s.length <= max, 400, `${name}은(는) ${max}자 이하로 입력해 주세요`);
  return s;
};
const today = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);

// ── 인증 (프로토타입: 닉네임 기반. 운영 시 카카오/애플 로그인으로 교체) ──
const whoOf = v => { need(v === 'm' || v === 'f', 400, '함께할 캐릭터를 골라 주세요'); return v; };
route('POST', '/api/auth', ({ body }) => {
  const nickname = str(body.nickname, 12, '닉네임');
  need(/^[가-힣a-zA-Z0-9_]+$/.test(nickname), 400, '닉네임은 한글·영문·숫자만 쓸 수 있어요');
  need(!db.prepare('SELECT 1 FROM users WHERE nickname = ?').get(nickname), 409, '이미 쓰는 닉네임이에요. 내 것이라면 되찾기 코드로 들어와 주세요');
  const mascot = body.mascot == null ? null : whoOf(body.mascot), token = randomBytes(24).toString('hex');
  db.prepare('INSERT INTO users (nickname, token, mascot) VALUES (?, ?, ?)').run(nickname, token, mascot);
  return { token, nickname };
});

route('GET', '/api/me', ({ req }) => {
  const u = requireUser(req);
  const keywords = db.prepare('SELECT keyword FROM keywords WHERE user_id = ?').all(u.id).map(r => r.keyword);
  const entries = db.prepare(`SELECT status, COUNT(*) c FROM event_entries WHERE user_id = ? GROUP BY status`).all(u.id);
  return { ...u, has_code: !!db.prepare('SELECT recover_hash h FROM users WHERE id = ?').get(u.id).h, keywords, entries: Object.fromEntries(entries.map(e => [e.status, e.c])), checked_today: u.last_checkin === today() };
});

route('POST', '/api/me/mascot', ({ req, body }) => {
  const u = requireUser(req), mascot = whoOf(body.mascot);
  db.prepare('UPDATE users SET mascot = ? WHERE id = ?').run(mascot, u.id);
  return { mascot };
});

route('POST', '/api/me/checkin', ({ req }) => {
  const u = requireUser(req);
  const t = today();
  need(u.last_checkin !== t, 409, '오늘은 이미 출석했어요');
  const yesterday = new Date(Date.now() + 9 * 3600_000 - 86400000).toISOString().slice(0, 10);
  const streak = u.last_checkin === yesterday ? u.streak + 1 : 1;
  const bonus = POINTS.checkin + (streak % 7 === 0 ? 30 : 0); // 7일 연속 보너스
  db.prepare('UPDATE users SET last_checkin = ?, streak = ?, points = points + ? WHERE id = ?').run(t, streak, bonus, u.id);
  return { streak, earned: bonus };
});

route('POST', '/api/me/keywords', ({ req, body }) => {
  const u = requireUser(req);
  const kw = str(body.keyword, 20, '키워드');
  need(db.prepare('SELECT COUNT(*) c FROM keywords WHERE user_id = ?').get(u.id).c < 10, 400, '키워드는 10개까지예요');
  db.prepare('INSERT OR IGNORE INTO keywords (user_id, keyword, created_at) VALUES (?, ?, datetime(\'now\'))').run(u.id, kw);
  return { ok: true };
});
route('DELETE', '/api/me/keywords/:kw', ({ req, params }) => {
  const u = requireUser(req);
  db.prepare('DELETE FROM keywords WHERE user_id = ? AND keyword = ?').run(u.id, decodeURIComponent(params.kw));
  return { ok: true };
});

// ── 홈 ─────────────────────────────────────────────
route('GET', '/api/home', ({ req }) => {
  const u = currentUser(req);
  const rewards = rewardFeed(u?.id, today()).items.filter(r => r.day === today() && !r.done).slice(0, 6);
  // 오늘의 짠딜: 하루 200건 넘는 핫딜 중 짠지수 상위 5개만 (식품·생필품·저가·화제성 우선, 게임·고가·해외 후순위)
  const hot = db.prepare(`SELECT * FROM deals WHERE kind='deal' AND (status IS NULL OR status != 'ended')
      AND posted_at > strftime('%Y-%m-%dT%H:%M:%SZ','now','-1 day')`).all()
    .map(d => ({ ...d, jjan: jjanScore(d) })).sort((a, b) => b.jjan - a.jjan).slice(0, 5);
  const topApps = startApps(3);
  const posts = db.prepare(`SELECT p.*, u.nickname FROM posts p JOIN users u ON u.id = p.user_id WHERE p.hidden = 0 ORDER BY p.likes * 2 + p.comment_count DESC, p.created_at DESC LIMIT 4`).all();
  let keywordHits = [];
  if (u) {
    const kws = db.prepare('SELECT keyword FROM keywords WHERE user_id = ?').all(u.id).map(r => r.keyword);
    if (kws.length) {
      keywordHits = db.prepare(`SELECT * FROM deals WHERE posted_at > strftime('%Y-%m-%dT%H:%M:%SZ','now','-2 day') ORDER BY posted_at DESC LIMIT 300`).all()
        .filter(d => kws.some(k => d.title.toLowerCase().includes(k.toLowerCase()))).slice(0, 5);
    }
  }
  const lastCrawl = db.prepare('SELECT MAX(finished_at) t FROM crawl_runs WHERE error IS NULL').get().t;
  const announce = db.prepare('SELECT id, text, link FROM announcements WHERE off_at IS NULL AND from_day <= ? AND until_day >= ? ORDER BY id DESC LIMIT 1').get(today(), today()) || null; // 운영자가 올린 공지 한 줄
  return { rewards, hot, topApps, posts, keywordHits, lastCrawl, announce };
});

// ── 핫딜·적립 피드 ─────────────────────────────────
route('GET', '/api/deals', ({ query }) => {
  const kind = query.kind === 'reward' ? 'reward' : 'deal';
  const where = ['kind = $kind'];
  const p = { $kind: kind };
  if (query.q) { where.push('(title LIKE $q OR store LIKE $q)'); p.$q = `%${query.q}%`; }
  if (query.category) { where.push('category = $cat'); p.$cat = query.category; }
  if (query.days) { where.push(`posted_at > strftime('%Y-%m-%dT%H:%M:%SZ','now', $days)`); p.$days = `-${Math.min(30, Math.max(1, +query.days || 1))} days`; }
  if (query.free === '1') where.push("(is_free = 1 OR (shipping = '무료배송' AND price < 5000))");
  const page = Math.max(1, +query.page || 1);
  let rows;
  if (query.sort === 'jjan' && kind === 'deal') {
    // 짠지수순: 점수가 조회 시점(경과 시간)에 따라 바뀌므로 JS에서 계산해 정렬한다
    rows = prep(`SELECT * FROM deals WHERE ${where.join(' AND ')}`).all(p)
      .map(d => ({ ...d, jjan: jjanScore(d) })).sort((a, b) => b.jjan - a.jjan).slice((page - 1) * 30, page * 30 + 1);
  } else {
    const order = query.sort === 'popular' ? 'views DESC' : query.sort === 'cheap' ? 'price IS NULL, price ASC' : 'posted_at DESC';
    rows = prep(`SELECT * FROM deals WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT 31 OFFSET ${(page - 1) * 30}`).all(p)
      .map(d => ({ ...d, jjan: d.kind === 'deal' ? jjanScore(d) : null }));
  }
  const items = kind === 'reward' ? dedupeRewards(rows.slice(0, 30)) : rows.slice(0, 30);
  const categories = db.prepare(`SELECT category, COUNT(*) c FROM deals WHERE kind = ? GROUP BY category ORDER BY c DESC`).all(kind);
  return { items, categories, page, has_more: rows.length > 30 };
});

// ── 이벤트·응모함·알림함 (server/events.js) ────────
const { push, onNotice, preview, metaOf } = registerEvents({ route, need, str, currentUser, requireUser, today, POINTS });

// ── 앱테크 루틴 ── '사용 중'으로 표시한 앱을 매일 체크하는 목록
const kstDay = n => new Date(Date.now() + 9 * 3600_000 + n * 86400000).toISOString().slice(0, 10);
route('GET', '/api/routine', ({ req }) => {
  const u = currentUser(req); const t = today();
  const days = Array.from({ length: 7 }, (_, i) => kstDay(i - 6));
  if (!u) return { today: t, days: days.map(d => ({ day: d, n: 0 })), apps: [], streak: 0 };
  const mine = new Map(db.prepare(`SELECT app_id, slot FROM app_usage WHERE user_id = ? AND status = 'using'`).all(u.id).map(r => [r.app_id, r.slot]));
  const since = new Date(Date.now() - 86400000).toISOString();
  const checks = db.prepare('SELECT app_id, day FROM routine_checks WHERE user_id = ? AND day > ?').all(u.id, kstDay(-120));
  const byDay = {}; for (const c of checks) byDay[c.day] = (byDay[c.day] || 0) + 1;
  const items = db.prepare('SELECT i.*, EXISTS(SELECT 1 FROM routine_item_checks c WHERE c.item_id = i.id AND c.day = ?) done FROM routine_items i WHERE user_id = ?').all(t, u.id);
  for (const c of db.prepare('SELECT c.day FROM routine_item_checks c JOIN routine_items i ON i.id = c.item_id WHERE i.user_id = ? AND c.day > ?').all(u.id, kstDay(-120))) byDay[c.day] = (byDay[c.day] || 0) + 1;
  const apps = rankApps().filter(a => mine.has(a.id)).map(a => ({ id: a.id, slot: mine.get(a.id), name: a.name, group: a.group, cat: a.cats[0], icon: a.icon, link: a.link,
    done: checks.some(c => c.app_id === a.id && c.day === t), rewards: rewardsForApp(a.id, 3).filter(r => r.posted_at > since) }));
  let streak = 0; for (let i = byDay[t] ? 0 : -1; byDay[kstDay(i)]; i--) streak++;
  const mineItems = items.map(i => ({ id: 'my' + i.id, own: true, slot: i.slot, name: i.name, link: i.link, done: !!i.done, rewards: [] }));
  return { today: t, days: days.map(d => ({ day: d, n: byDay[d] || 0 })), apps: [...apps, ...mineItems], streak };
});
const SLOTS = ['am', 'noon', 'pm'];
route('POST', '/api/routine', ({ req, body }) => {
  const u = requireUser(req); need(db.prepare('SELECT COUNT(*) c FROM routine_items WHERE user_id = ?').get(u.id).c < 20, 400, '직접 추가는 20개까지예요');
  const link = String(body.link || '').trim(); need(!link || /^https?:\/\//.test(link), 400, '주소는 http(s)로 시작해야 해요');
  db.prepare('INSERT INTO routine_items (user_id, name, slot, link) VALUES (?,?,?,?)').run(u.id, str(body.name, 30, '할 일'), SLOTS.includes(body.slot) ? body.slot : null, link.slice(0, 300) || null); return { ok: true };
});
route('POST', '/api/routine/:id/slot', ({ req, params, body }) => {
  const u = requireUser(req), s = SLOTS.includes(body.slot) ? body.slot : null;
  if (params.id.startsWith('my')) db.prepare('UPDATE routine_items SET slot = ? WHERE id = ? AND user_id = ?').run(s, +params.id.slice(2), u.id); else db.prepare('UPDATE app_usage SET slot = ? WHERE app_id = ? AND user_id = ?').run(s, params.id, u.id); return { slot: s };
});
route('DELETE', '/api/routine/:id', ({ req, params }) => {
  const u = requireUser(req); if (params.id.startsWith('my')) db.prepare('DELETE FROM routine_items WHERE id = ? AND user_id = ?').run(+params.id.slice(2), u.id); else db.prepare(`UPDATE app_usage SET status = 'quit' WHERE app_id = ? AND user_id = ?`).run(params.id, u.id); return { ok: true };
});
route('POST', '/api/routine/:id/check', ({ req, params, body }) => {
  const u = requireUser(req);
  if (params.id.startsWith('my')) {
    const i = db.prepare('SELECT id FROM routine_items WHERE id = ? AND user_id = ?').get(+params.id.slice(2), u.id); need(i, 404, '없는 할 일이에요');
    if (body.on) db.prepare('INSERT OR IGNORE INTO routine_item_checks (item_id, day) VALUES (?,?)').run(i.id, today()); else db.prepare('DELETE FROM routine_item_checks WHERE item_id = ? AND day = ?').run(i.id, today()); return { on: !!body.on };
  }
  need(db.prepare(`SELECT 1 FROM app_usage WHERE user_id = ? AND app_id = ? AND status = 'using'`).get(u.id, params.id), 400, '사용 중으로 표시한 앱만 체크할 수 있어요');
  if (body.on) db.prepare('INSERT OR IGNORE INTO routine_checks (user_id, app_id, day) VALUES (?,?,?)').run(u.id, params.id, today());
  else db.prepare('DELETE FROM routine_checks WHERE user_id = ? AND app_id = ? AND day = ?').run(u.id, params.id, today());
  return { on: !!body.on };
});

// ── 내 장부 ── 번 돈(당첨·앱테크) + 아낀 돈(안 사고 참은 것, 짠내존에서 평균보다 덜 낸 것)
route('GET', '/api/ledger', ({ req, query }) => {
  const u = requireUser(req);
  const month = /^\d{4}-\d{2}$/.test(query.month || '') ? query.month : today().slice(0, 7);
  const prizes = db.prepare(`SELECT ee.event_id id, COALESCE(ee.prize_name, e.benefit, e.title) name, e.host, ee.prize_value value, ee.received, ee.result_at day
    FROM event_entries ee JOIN events e ON e.id = ee.event_id WHERE ee.user_id = ? AND ee.status = 'won'`).all(u.id);
  const apps = db.prepare(`SELECT r.app_id id, a.name, r.monthly_earned value, r.month FROM app_earnings r JOIN apps a ON a.id = r.app_id WHERE r.user_id = ?`).all(u.id);
  const rows = [...prizes.filter(p => (p.day || '').startsWith(month)).map(p => ({ kind: 'event', ...p })), ...apps.filter(a => a.month === month).map(a => ({ kind: 'app', ...a, day: null, received: 1 }))]
    .sort((a, b) => (b.day || '').localeCompare(a.day || ''));
  const held = db.prepare(`SELECT id, title name, price value, COALESCE(result_at, date(created_at, '+9 hours')) day FROM posts WHERE user_id = ? AND board = 'ask' AND result = 'held'`).all(u.id);
  const ate = db.prepare('SELECT id, place_id, memo name, saved value, amount, day FROM spend_logs WHERE user_id = ? AND saved > 0').all(u.id);
  const inM = l => l.filter(x => x.day.startsWith(month)), add = l => l.reduce((s, x) => s + (x.value || 0), 0), save_rows = [...inM(held).map(x => ({ kind: 'held', ...x })), ...inM(ate).map(x => ({ kind: 'zone', ...x }))].sort((a, b) => b.day.localeCompare(a.day));
  const sp = db.prepare('SELECT day, SUM(amount) t FROM spend_logs WHERE user_id = ? AND day LIKE ? GROUP BY day').all(u.id, month + '%'), zero = db.prepare('SELECT COUNT(*) c FROM spend_zero WHERE user_id = ? AND day LIKE ?').get(u.id, month + '%').c, goal = db.prepare('SELECT daily_goal g FROM users WHERE id = ?').get(u.id).g, low = sp.filter(x => x.t <= goal).length;
  const spent = db.prepare('SELECT DISTINCT substr(day, 1, 7) m FROM spend_logs WHERE user_id = ? UNION SELECT DISTINCT substr(day, 1, 7) FROM spend_zero WHERE user_id = ?').all(u.id, u.id).map(r => r.m);
  const sum = (l, k) => l.filter(r => !k || r.kind === k).reduce((s, r) => s + (r.value || 0), 0);
  const months = [...new Set([today().slice(0, 7), ...prizes.map(p => (p.day || '').slice(0, 7)), ...apps.map(a => a.month), ...held.map(h => h.day.slice(0, 7)), ...spent].filter(Boolean))].sort().reverse().slice(0, 12);
  return { month, months, rows, save_rows, saved: { held: add(inM(held)), zone: add(inM(ate)), total: add(inM(held)) + add(inM(ate)) }, spend: { total: sp.reduce((s, x) => s + x.t, 0), zero, low, days: sp.length + zero, goal }, event: sum(rows, 'event'), app: sum(rows, 'app'), total: sum(rows),
    all_time: prizes.reduce((s, p) => s + (p.value || 0), 0) + apps.reduce((s, a) => s + a.value, 0), unpriced: prizes.filter(p => p.value == null).length };
});

// ── 앱테크 앱 모음 ────────────────────────────────────
route('GET', '/api/apps', ({ req, query }) => {
  const u = currentUser(req);
  const items = query.start ? startApps(5) : rankApps({ sort: query.sort, group: CATS[query.group] ? query.group : '', os: query.os, pay: PAYS[query.pay] ? query.pay : '', q: query.q });
  const mine = u ? Object.fromEntries(db.prepare('SELECT app_id, status FROM app_usage WHERE user_id = ?').all(u.id).map(r => [r.app_id, r.status])) : {};
  for (const a of items) a.my_usage = mine[a.id] || null;
  return { items: [...items], sorts: SORTS, cats: CATS, pays: PAYS, counts: items.counts, all: items.all };
});

route('GET', '/api/apps/:id', ({ req, params, query }) => {
  const u = currentUser(req);
  const app = rankApps().find(a => a.id === params.id);
  need(app, 404, '앱을 찾을 수 없어요');
  const order = { recent: 'r.updated_at DESC', low: 'r.rating ASC, r.updated_at DESC', high: 'r.rating DESC, r.helpful DESC' }[query.rsort] || 'r.helpful DESC, r.updated_at DESC';
  const ratings = prep(`SELECT r.*, u.nickname, us.status AS usage,
      EXISTS(SELECT 1 FROM app_rating_votes v WHERE v.rating_id = r.id AND v.user_id = $uid) AS voted
    FROM app_ratings r JOIN users u ON u.id = r.user_id
    LEFT JOIN app_usage us ON us.user_id = r.user_id AND us.app_id = r.app_id
    WHERE r.app_id = $app AND r.hidden = 0 ORDER BY ${order} LIMIT 50`).all({ $app: params.id, $uid: u?.id ?? -1 });
  const my = u ? {
    rating: db.prepare('SELECT * FROM app_ratings WHERE app_id = ? AND user_id = ?').get(params.id, u.id) || null,
    earning: db.prepare('SELECT * FROM app_earnings WHERE app_id = ? AND user_id = ? ORDER BY month DESC LIMIT 1').get(params.id, u.id) || null,
    usage: db.prepare('SELECT status FROM app_usage WHERE app_id = ? AND user_id = ?').get(params.id, u.id)?.status || null,
  } : null;
  return { app, ratings, stats: ratingStats(params.id), rewards: rewardsForApp(params.id), my, tags: { pros: PROS, cons: CONS } };
});

// 사용 현황: using | quit | want | null(해제)
route('POST', '/api/apps/:id/usage', ({ req, params, body }) => {
  const u = requireUser(req);
  need(db.prepare('SELECT 1 FROM apps WHERE id = ?').get(params.id), 404, '앱을 찾을 수 없어요');
  if (!body.status) { db.prepare('DELETE FROM app_usage WHERE user_id = ? AND app_id = ?').run(u.id, params.id); return { status: null }; }
  need(['using', 'quit', 'want'].includes(body.status), 400, '상태값 오류');
  db.prepare(`INSERT INTO app_usage (user_id, app_id, status) VALUES (?,?,?)
    ON CONFLICT(user_id, app_id) DO UPDATE SET status = excluded.status, updated_at = datetime('now')`).run(u.id, params.id, body.status);
  return { status: body.status };
});

// 평점·의견 작성/수정
route('POST', '/api/apps/:id/ratings', ({ req, params, body }) => {
  const u = requireUser(req);
  need(db.prepare('SELECT 1 FROM apps WHERE id = ?').get(params.id), 404, '앱을 찾을 수 없어요');
  const star = (v, name, required) => {
    if (v == null || v === '') { need(!required, 400, `${name}을(를) 선택해 주세요`); return null; }
    const n = Math.round(+v); need(n >= 1 && n <= 5, 400, `${name}은(는) 1~5점이에요`); return n;
  };
  const rating = star(body.rating, '종합 별점', true);
  const comment = str(body.comment, 500, '의견');
  need(comment.length >= 10, 400, '의견은 10자 이상 남겨 주세요 (다른 분들께 도움이 되도록!)');
  const tags = (v, allowed) => (Array.isArray(v) ? v : String(v || '').split(',')).map(t => String(t).trim()).filter(t => allowed.includes(t)).join(',');
  const vals = {
    $app: params.id, $uid: u.id, $rating: rating,
    $r_reward: star(body.r_reward, '적립 체감'), $r_payout: star(body.r_payout, '출금 편의'),
    $r_ads: star(body.r_ads, '광고 부담'), $r_stable: star(body.r_stable, '앱 안정성'),
    $period: ['lt1m', '1to6m', 'gt6m'].includes(body.period) ? body.period : null,
    $pros: tags(body.pros, PROS), $cons: tags(body.cons, CONS), $comment: comment,
  };
  const existed = db.prepare('SELECT 1 FROM app_ratings WHERE app_id = ? AND user_id = ?').get(params.id, u.id);
  db.prepare(`INSERT INTO app_ratings (app_id,user_id,rating,r_reward,r_payout,r_ads,r_stable,period,pros,cons,comment)
    VALUES ($app,$uid,$rating,$r_reward,$r_payout,$r_ads,$r_stable,$period,$pros,$cons,$comment)
    ON CONFLICT(app_id, user_id) DO UPDATE SET rating=excluded.rating, r_reward=excluded.r_reward, r_payout=excluded.r_payout,
      r_ads=excluded.r_ads, r_stable=excluded.r_stable, period=excluded.period, pros=excluded.pros, cons=excluded.cons,
      comment=excluded.comment, updated_at=datetime('now')`).run(vals);
  // 평가를 남겼는데 사용 현황이 없으면 '써봤음'으로 기록
  db.prepare(`INSERT OR IGNORE INTO app_usage (user_id, app_id, status) VALUES (?, ?, 'quit')`).run(u.id, params.id);
  if (!existed) addPoints(u.id, POINTS.rating);
  return { ok: true, earned: existed ? 0 : POINTS.rating };
});

route('DELETE', '/api/apps/:id/ratings', ({ req, params }) => {
  const u = requireUser(req);
  db.prepare('DELETE FROM app_ratings WHERE app_id = ? AND user_id = ?').run(params.id, u.id);
  return { ok: true };
});

route('POST', '/api/ratings/:rid/helpful', ({ req, params }) => {
  const u = requireUser(req);
  const r = db.prepare('SELECT user_id FROM app_ratings WHERE id = ?').get(+params.rid);
  need(r, 404, '의견이 없어요');
  need(r.user_id !== u.id, 400, '내 의견에는 누를 수 없어요');
  const had = db.prepare('SELECT 1 FROM app_rating_votes WHERE user_id = ? AND rating_id = ?').get(u.id, +params.rid);
  if (had) db.prepare('DELETE FROM app_rating_votes WHERE user_id = ? AND rating_id = ?').run(u.id, +params.rid);
  else db.prepare('INSERT INTO app_rating_votes (user_id, rating_id) VALUES (?, ?)').run(u.id, +params.rid);
  db.prepare('UPDATE app_ratings SET helpful = helpful + ? WHERE id = ?').run(had ? -1 : 1, +params.rid);
  return { voted: !had };
});

// 받은 금액 적기 (내 장부에 더해진다. 앱 순서에는 쓰지 않는다) — 같은 달은 덮어쓰기
route('POST', '/api/apps/:id/earnings', ({ req, params, body }) => {
  const u = requireUser(req);
  need(db.prepare('SELECT 1 FROM apps WHERE id = ?').get(params.id), 404, '앱을 찾을 수 없어요');
  const earned = Math.round(+body.monthly_earned);
  need(Number.isFinite(earned) && earned >= 0 && earned <= 1_000_000, 400, '월 수익은 0~100만원 사이로 입력해 주세요');
  const minutes = body.minutes_per_day ? Math.min(600, Math.max(1, Math.round(+body.minutes_per_day))) : null;
  const month = /^\d{4}-\d{2}$/.test(body.month) ? body.month : new Date(Date.now() + 9 * 3600_000 - 30 * 86400000).toISOString().slice(0, 7);
  const existed = db.prepare('SELECT 1 FROM app_earnings WHERE app_id = ? AND user_id = ? AND month = ?').get(params.id, u.id, month);
  db.prepare(`INSERT INTO app_earnings (app_id, user_id, month, monthly_earned, minutes_per_day) VALUES (?,?,?,?,?)
    ON CONFLICT(app_id, user_id, month) DO UPDATE SET monthly_earned = excluded.monthly_earned, minutes_per_day = excluded.minutes_per_day`)
    .run(params.id, u.id, month, earned, minutes);
  db.prepare(`INSERT INTO app_usage (user_id, app_id, status) VALUES (?, ?, 'using') ON CONFLICT DO NOTHING`).run(u.id, params.id);
  if (!existed) addPoints(u.id, POINTS.earning);
  return { ok: true, month };
});

// 신고 (rating | post | comment | event) — REPORT_HIDE_AT 건 이상이면 자동 숨김
const REPORT_TABLE = { note: 'place_notes', rating: 'app_ratings', post: 'posts', comment: 'comments', event: 'events' };
route('POST', '/api/reports', ({ req, body }) => {
  const u = requireUser(req);
  const table = REPORT_TABLE[body.type];
  need(table, 400, '신고 대상이 올바르지 않아요');
  const id = +body.id;
  need(db.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).get(id), 404, '대상이 없어요');
  db.prepare('INSERT OR IGNORE INTO reports (user_id, target_type, target_id, reason) VALUES (?,?,?,?)')
    .run(u.id, body.type, id, body.reason ? String(body.reason).slice(0, 100) : null);
  const n = db.prepare('SELECT COUNT(*) c FROM reports WHERE target_type = ? AND target_id = ?').get(body.type, id).c;
  const hideAt = body.type === 'event' && db.prepare('SELECT auto FROM events WHERE id = ?').get(id).auto ? 1 : REPORT_HIDE_AT; // 사람이 보지 않고 올린 이벤트는 한 번만 신고돼도 내리고 확인한다
  if (n >= hideAt) db.prepare(`UPDATE ${table} SET hidden = 1 WHERE id = ?`).run(id);
  return { ok: true };
});

// ── 커뮤니티 ───────────────────────────────────────
route('GET', '/api/posts', ({ query }) => {
  const where = ['p.hidden = 0'];
  const p = {};
  if (BOARDS.includes(query.board)) { where.push('p.board = $board'); p.$board = query.board; }
  if (query.q) { where.push('(p.title LIKE $q OR p.body LIKE $q)'); p.$q = `%${query.q}%`; }
  const order = query.sort === 'best' ? 'p.likes DESC, p.created_at DESC' : 'p.created_at DESC';
  const items = prep(`SELECT p.id, p.board, p.title, substr(p.body, 1, 90) AS preview, p.likes, p.comment_count, p.share_status,
      p.share_mode, p.created_at, u.nickname,
      (SELECT COUNT(*) FROM share_applies s WHERE s.post_id = p.id) AS apply_count
    FROM posts p JOIN users u ON u.id = p.user_id WHERE ${where.join(' AND ')}
    ORDER BY ${order} LIMIT 50`).all(p);
  return { items };
});

route('GET', '/api/posts/:id', ({ req, params }) => {
  const u = currentUser(req);
  const post = db.prepare(`SELECT p.*, u.nickname, u.mascot AS who, w.nickname AS winner FROM posts p JOIN users u ON u.id = p.user_id
    LEFT JOIN users w ON w.id = p.winner_id WHERE p.id = ?`).get(+params.id);
  need(post && !post.hidden, 404, '글이 없거나 신고로 숨겨졌어요');
  const comments = db.prepare(`SELECT c.*, u.nickname FROM comments c JOIN users u ON u.id = c.user_id WHERE post_id = ? AND c.hidden = 0 ORDER BY c.created_at`).all(post.id);
  const applies = db.prepare(`SELECT u.nickname, s.user_id FROM share_applies s JOIN users u ON u.id = s.user_id WHERE post_id = ? ORDER BY s.created_at`).all(post.id);
  return {
    post, comments, applies: applies.map(a => a.nickname),
    is_owner: u?.id === post.user_id, me_id: u?.id ?? null,
    liked: u ? !!db.prepare('SELECT 1 FROM post_likes WHERE user_id = ? AND post_id = ?').get(u.id, post.id) : false,
    applied: u ? applies.some(a => a.user_id === u.id) : false,
  };
});

route('POST', '/api/posts', ({ req, body }) => {
  const u = requireUser(req);
  need(BOARDS.includes(body.board), 400, '게시판을 선택해 주세요');
  const isShare = body.board === 'share';
  const r = db.prepare(`INSERT INTO posts (user_id, board, title, body, share_status, share_mode) VALUES (?,?,?,?,?,?)`).run(
    u.id, body.board, str(body.title, 60, '제목'), str(body.body, 3000, '내용'),
    isShare ? 'open' : null, isShare ? (body.share_mode === 'first' ? 'first' : 'draw') : null);
  addPoints(u.id, POINTS.post);
  return { id: Number(r.lastInsertRowid) };
});

route('POST', '/api/posts/:id/comments', ({ req, params, body }) => {
  const u = requireUser(req);
  need(db.prepare('SELECT 1 FROM posts WHERE id = ?').get(+params.id), 404, '글이 없어요');
  db.prepare('INSERT INTO comments (post_id, user_id, body) VALUES (?,?,?)').run(+params.id, u.id, str(body.body, 500, '댓글'));
  db.prepare('UPDATE posts SET comment_count = comment_count + 1 WHERE id = ?').run(+params.id);
  addPoints(u.id, POINTS.comment);
  return { ok: true };
});

route('DELETE', '/api/posts/:id', ({ req, params }) => {
  const u = requireUser(req);
  const post = db.prepare('SELECT user_id FROM posts WHERE id = ?').get(+params.id);
  need(post && post.user_id === u.id, 403, '내 글만 삭제할 수 있어요');
  db.prepare('DELETE FROM posts WHERE id = ?').run(+params.id);
  db.prepare('DELETE FROM share_applies WHERE post_id = ?').run(+params.id);
  return { ok: true };
});
route('DELETE', '/api/comments/:id', ({ req, params }) => {
  const u = requireUser(req);
  const c = db.prepare('SELECT user_id, post_id FROM comments WHERE id = ?').get(+params.id);
  need(c && c.user_id === u.id, 403, '내 댓글만 삭제할 수 있어요');
  db.prepare('DELETE FROM comments WHERE id = ?').run(+params.id);
  db.prepare('UPDATE posts SET comment_count = comment_count - 1 WHERE id = ?').run(c.post_id);
  return { ok: true };
});

route('POST', '/api/posts/:id/like', ({ req, params }) => {
  const u = requireUser(req);
  const id = +params.id;
  const had = db.prepare('SELECT 1 FROM post_likes WHERE user_id = ? AND post_id = ?').get(u.id, id);
  if (had) db.prepare('DELETE FROM post_likes WHERE user_id = ? AND post_id = ?').run(u.id, id);
  else db.prepare('INSERT INTO post_likes (user_id, post_id) VALUES (?, ?)').run(u.id, id);
  db.prepare('UPDATE posts SET likes = likes + ? WHERE id = ?').run(had ? -1 : 1, id);
  return { liked: !had };
});

// 나눔: 신청 → (선착순이면 첫 신청자 자동 확정 / 추첨이면 작성자가 추첨 버튼)
route('POST', '/api/posts/:id/apply', ({ req, params }) => {
  const u = requireUser(req);
  const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(+params.id);
  need(post?.board === 'share', 404, '나눔 글이 아니에요');
  need(post.share_status === 'open', 409, '이미 마감된 나눔이에요');
  need(post.user_id !== u.id, 400, '내 나눔에는 신청할 수 없어요');
  db.prepare('INSERT OR IGNORE INTO share_applies (user_id, post_id) VALUES (?, ?)').run(u.id, post.id);
  if (post.share_mode === 'first') {
    db.prepare(`UPDATE posts SET share_status = 'done', winner_id = ? WHERE id = ?`).run(u.id, post.id);
    return { winner: u.nickname };
  }
  return { ok: true };
});

route('POST', '/api/posts/:id/draw', ({ req, params }) => {
  const u = requireUser(req);
  const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(+params.id);
  need(post && post.user_id === u.id, 403, '작성자만 추첨할 수 있어요');
  need(post.share_status === 'open', 409, '이미 추첨했어요');
  const applies = db.prepare('SELECT s.user_id, u.nickname FROM share_applies s JOIN users u ON u.id = s.user_id WHERE post_id = ?').all(post.id);
  need(applies.length > 0, 400, '아직 신청자가 없어요');
  const w = applies[randomInt(applies.length)]; // crypto 난수로 공정 추첨
  db.prepare(`UPDATE posts SET share_status = 'done', winner_id = ? WHERE id = ?`).run(w.user_id, post.id);
  db.prepare('INSERT INTO comments (post_id, user_id, body) VALUES (?,?,?)')
    .run(post.id, u.id, `🎉 추첨 결과: ${w.nickname}님 당첨! (신청자 ${applies.length}명 중 무작위 추첨)`);
  db.prepare('UPDATE posts SET comment_count = comment_count + 1 WHERE id = ?').run(post.id);
  return { winner: w.nickname, total: applies.length };
});

route('GET', '/api/ranking/users', () => ({
  items: db.prepare(`SELECT nickname, points, streak FROM users ORDER BY points DESC LIMIT 10`).all(),
}));

// ── 관리 ───────────────────────────────────────────
const ctx = { route, need, currentUser, requireUser, addPoints, POINTS, str, today, runCrawl, push, onNotice, preview, metaOf };
registerAccount(ctx); registerLife(ctx); registerRewards(ctx);
registerSpend(ctx); registerRoutines({ ...ctx, POINTS });
ctx.zone = registerZone(ctx);
registerAdmin(ctx);

// ── HTTP ───────────────────────────────────────────
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon' };

const gz = new Map();
// 운영자가 글쓰기를 멈춘 회원: 남에게 보이는 글·댓글·제보·신고만 막고, 본인 기록(가계부, 응모함)은 그대로 쓴다
const PUBLIC_WRITE = /^\/api\/(posts|posts\/\d+\/comments|sori|reports|events|events\/\d+\/fix|apps\/\d+\/ratings|zone|zone\/\d+\/(notes|traits|check))$/;
const checkStopped = req => { const u = currentUser(req), s = u && db.prepare('SELECT stopped_until d, stop_reason r FROM users WHERE id = ?').get(u.id); need(!s?.d || s.d <= today(), 403, `${s?.d > '2030' ? '' : `${s?.d}까지 `}글을 올릴 수 없어요. 이유: ${s?.r || '운영 규칙'}`); };
const SAFE = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin' };
const ADMIN_SAFE = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'SAMEORIGIN', 'X-Robots-Tag': 'noindex', 'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; font-src https://cdn.jsdelivr.net; img-src 'self' data:; frame-ancestors 'self'; base-uri 'none'; form-action 'self'" };
// 공유 미리보기는 전체 주소가 있어야 뜬다. PUBLIC_URL 이 없으면 들어온 주소로 채운다(글자를 제한해 태그가 끼어들지 못하게)
const siteUrl = req => (process.env.PUBLIC_URL || `http://${/^[\w.:[\]-]+$/.test(req.headers.host || '') ? req.headers.host : 'localhost'}`).replace(/\/+$/, '');
/** 고객 서버와 운영자 서버가 같은 처리를 쓰되, 서로의 API와 파일은 열리지 않는다 */
const serve = isAdmin => async (req, res) => {
  const url = new URL(req.url, 'http://x'), safe = isAdmin ? ADMIN_SAFE : SAFE;
  try {
    if (url.pathname.startsWith('/api/')) {
      need(url.pathname.startsWith('/api/admin/') === isAdmin, 404, 'Not found');
      const r = routes.find(r => r.method === req.method && r.re.test(url.pathname));
      need(r, 404, 'Not found');
      const m = url.pathname.match(r.re);
      const params = Object.fromEntries(r.keys.map((k, i) => [k, m[i + 1]]));
      let body = {};
      if (req.method === 'POST' || req.method === 'PUT') {
        let raw = '';
        for await (const chunk of req) { raw += chunk; if (raw.length > 50_000) throw new HttpError(413, '요청이 너무 커요'); }
        try { body = raw ? JSON.parse(raw) : {}; } catch { throw new HttpError(400, 'JSON 형식 오류'); }
      }
      if (!isAdmin && req.method === 'POST' && PUBLIC_WRITE.test(url.pathname)) checkStopped(req);
      const data = await r.handler({ req, res, params, body, query: Object.fromEntries(url.searchParams) });
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...safe });
      return res.end(JSON.stringify(data));
    }
    if (!isAdmin && /^\/admin(\W|$)/i.test(url.pathname)) { const to = movedAdmin(req, url); need(to, 404, 'Not found'); res.writeHead(302, { Location: to }); return res.end(); }
    let name; try { name = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname); } catch { throw new HttpError(400, '주소를 다시 확인해 주세요'); }
    let file, buf; // 운영자 서버는 admin/ 을 먼저 찾고, 미리보기에 쓰는 고객 화면 파일은 public/ 에서 읽는다
    for (const dir of isAdmin ? [ADMIN, PUBLIC] : [PUBLIC]) { file = normalize(join(dir, name)); need(file === dir || file.startsWith(dir + sep), 403, 'Forbidden'); try { buf = await readFile(file); break; } catch { /* 다음 폴더 */ } }
    if (!buf) { need(!isAdmin, 404, '없는 주소예요'); file = join(PUBLIC, 'index.html'); buf = await readFile(file); } // SPA fallback
    if (file === join(PUBLIC, 'index.html')) buf = Buffer.from(buf.toString('utf8').replaceAll('{{SITE}}', siteUrl(req)));
    const type = MIME[extname(file)] || 'application/octet-stream', head = { 'Content-Type': type, 'Cache-Control': file.includes('/vendor/') ? 'public, max-age=2592000' : 'no-cache', ...safe };
    if (buf.length > 1024 && /text|json|svg/.test(type) && /gzip/.test(req.headers['accept-encoding'] || '')) { if (gz.get(file)?.n !== buf.length || !file.includes('/vendor/')) gz.set(file, { n: buf.length, b: gzipSync(buf) }); buf = gz.get(file).b; head['Content-Encoding'] = 'gzip'; head.Vary = 'Accept-Encoding'; }
    res.writeHead(200, head);
    res.end(buf);
  } catch (e) {
    const status = e.status || 500;
    if (status === 500) console.error(e);
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...safe });
    res.end(JSON.stringify({ error: status === 500 ? '서버 오류가 발생했어요' : e.message }));
  }
};
const server = createServer(serve(false)); startAdmin(serve(true));

server.listen(PORT, () => {
  console.log(`짠픽 서버 실행 중 → http://localhost:${PORT}`);
  const count = db.prepare('SELECT COUNT(*) c FROM deals').get().c;
  if (count === 0) runCrawl().catch(console.error);
  if (CRAWL_MIN > 0) { const list = () => runOpenList(today()).catch(console.error); setTimeout(list, 5000); setInterval(list, 30 * 60_000); } // 하루 두 번만 실제로 읽는다
  if (CRAWL_MIN > 0) { const watch = () => runWatch(today()).catch(console.error); setTimeout(watch, 20_000); setInterval(watch, 30 * 60_000); } // 페이지마다 정한 간격(6·12·48시간)에 한 번
  if (CRAWL_MIN > 0) { const yt = () => runYoutube(today()).catch(console.error); setTimeout(yt, 90_000); setInterval(yt, 60 * 60_000); const find = () => discover(today()).catch(e => console.error('youtube 찾기', e.message)); setTimeout(find, 6 * 60_000); setInterval(find, 2 * 60 * 60_000); } // 이벤트를 자주 여는 유튜브 채널 (채널마다 여섯 시간에 한 번, 키가 있을 때만)
  if (CRAWL_MIN > 0) { const grow = () => growMap(today()).catch(console.error); setTimeout(grow, 6 * 60_000); setInterval(grow, 15 * 60_000); setInterval(() => traceOne().catch(console.error), 60_000); } // 이벤트 지도 넓히기
  if (CRAWL_MIN > 0) { const auto = async () => { try { sweep(today()); await recheckAuto(today()); await runAuto(today()); } catch (e) { console.error('auto', e); } }; setTimeout(auto, 3 * 60_000); setInterval(auto, 20 * 60_000); } // 기준에 맞는 이벤트 저절로 올리기
  if (CRAWL_MIN > 0) { const stores = () => refreshAppStores().catch(console.error); setTimeout(stores, 9 * 60_000); setInterval(stores, 6 * 3600_000); } // 앱테크 앱의 스토어 평점·다운로드 수 (앱마다 일주일에 한 번)
  if (CRAWL_MIN > 0) setTimeout(() => runCrawl().catch(console.error), 60_000); // 자주 다시 켜도 수집이 밀리지 않게 (8분 안에 읽은 곳은 건너뛴다)
  if (CRAWL_MIN > 0) setInterval(() => runCrawl().catch(console.error), Math.max(10, CRAWL_MIN) * 60_000);
});

async function loadEnv() {
  try {
    const txt = await readFile(new URL('../.env', import.meta.url), 'utf8');
    for (const line of txt.split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  } catch {}
}
