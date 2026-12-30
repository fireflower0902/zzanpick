// 이벤트 지도: 이벤트가 '올라오는 곳'을 기억하고, 그 자리만 정기적으로 본다. (docs/SOURCES.md 13장)
// 자라는 길: 확인 대기·게시된 이벤트의 원본, 뽐뿌 글 속 주최 측 주소, 운영자가 카페 등에서 보고 넣은 주소, 게시판을 찾은 사이트의 유관기관
import { db } from '../db.js';
import { accountOf, isOwnSite, scout, junk, hollow, VICE } from './scout.js';
import { cleanLink } from './watch.js';
import { robotsAllows, USER_AGENT, sleep, root, strike, refused, unverified } from './fetch.js';
import { readCapped, decode } from './extract.js';

db.exec(`CREATE TABLE IF NOT EXISTS spots (
  id INTEGER PRIMARY KEY, ch TEXT NOT NULL,              -- site | instagram | youtube | blog | kakao
  key TEXT NOT NULL, name TEXT, url TEXT NOT NULL,       -- key: 도메인 또는 계정
  status TEXT NOT NULL,                                  -- board(게시판 찾음) | page(이벤트 메뉴는 있으나 지금 비었거나 못 읽음) | todo(정찰 전) | none(못 찾음) | robots(읽지 말라는 곳) | fail | refused(접속 거절, 30일 쉼) | gone(없어진 주소) | api(공식 API로만)
  board TEXT, label TEXT, n INTEGER, draw INTEGER, latest TEXT, sample TEXT, hint TEXT,
  seen INTEGER NOT NULL DEFAULT 0, src TEXT, owner TEXT,  -- seen: 여기서 나온 이벤트 수 · owner: SNS 계정이 걸려 있던 홈페이지
  found_at TEXT NOT NULL DEFAULT (datetime('now')), scouted_at TEXT, tries INTEGER NOT NULL DEFAULT 0, UNIQUE (ch, key)
); CREATE INDEX IF NOT EXISTS idx_spots_st ON spots(status, ch);`);
const col = (t, c, d) => { if (!db.prepare(`PRAGMA table_info(${t})`).all().some(x => x.name === c)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${d}`); };
col('events', 'mapped', 'INTEGER'); // 지도에 옮겼는지
col('watch_pages', 'every_h', 'INTEGER NOT NULL DEFAULT 6'); col('watch_pages', 'quiet', 'INTEGER NOT NULL DEFAULT 0'); // quiet: 새 글 없이 지나간 확인 횟수
  col('watch_pages', 'mixed', 'INTEGER NOT NULL DEFAULT 0'); // mixed: 공지 게시판이라 응모형 제목만 본다
col('watch_pages', 'spot_id', 'INTEGER'); col('watch_pages', 'form', 'TEXT'); // form: 글 주소의 모양

const siteKey = h => h.toLowerCase().replace(/^(www|m|mobile)\./, '');
const plus = (d, n) => new Date(Date.parse(d) + n * 86400_000).toISOString().slice(0, 10);
const put = db.prepare(`INSERT INTO spots (ch,key,name,url,status,hint,seen,src,owner) VALUES (?,?,?,?,?,?,?,?,?)
  ON CONFLICT(ch,key) DO UPDATE SET name = COALESCE(spots.name, excluded.name), hint = COALESCE(spots.hint, excluded.hint), seen = spots.seen + excluded.seen, owner = COALESCE(spots.owner, excluded.owner)`);

/** 이벤트 원본 주소 하나를 지도에 더한다. 새 자리면 1, 이미 있으면 0, 지도에 넣을 수 없는 주소면 null */
export function learn(rawUrl, { name = null, src = 'event', seen = 1, owner = null } = {}) {
  const url = cleanLink(rawUrl); if (!url) return null;
  const a = accountOf(url), has = db.prepare('SELECT 1 FROM spots WHERE ch = ? AND key = ?');
  if (a) { const isNew = !has.get(a.ch, a.key); put.run(a.ch, a.key, name, a.url, 'api', null, seen, src, owner); return +isNew; }
  if (!isOwnSite(url)) return null;
  const u = new URL(url), key = siteKey(u.hostname), isNew = !has.get('site', key);
  put.run('site', key, name, u.origin + '/', 'todo', u.pathname.length > 1 ? url : null, seen, src, null); return +isNew;
}
const eventOnly = b => /이벤트|event|퀴즈|경품|promotion|프로모션/i.test(b.label || '') || /event|evnt|promotion/i.test((() => { try { return new URL(b.url).pathname; } catch { return ''; } })());
/** 게시판의 됨됨이: 1 살아 있는 이벤트 게시판 · 2 날짜를 모르거나 공지와 섞인 곳 · 3 오래 쉰 곳 */
export function gradeOf(b, today) { const ev = eventOnly(b); if (b.latest && b.latest < plus(today, -240)) return 3; return ev && b.latest && b.draw >= 2 ? 1 : 2; }

/** 정찰 결과를 저장한다. 게시판을 찾았으면 정기 확인 목록에도 올린다 */
export function saveScout(key, r, today, { src = null, name = null, url = null } = {}) {
  key = siteKey(key); const nm = name || r.name || null; if (r.status === 'board' && junk(`${name || ''} ${r.name || ''}`, r.board)) r = { ...r, status: 'none', board: null };
  if (r.status === 'board' && hollow(r.board)) r = r.board.label === '첫 화면' ? { ...r, status: 'none', board: null } : { ...r, status: 'page', board: { ...r.board, n: 0, draw: 0, latest: null, sample: null } };
  if (r.status === 'page' && VICE.test(`${name || ''} ${r.name || ''}`)) r = { ...r, status: 'none', board: null };
  put.run('site', key, nm, url || r.home || `https://${key}/`, 'todo', null, 0, src, null);
  const old = db.prepare("SELECT id, status FROM spots WHERE ch = 'site' AND key = ?").get(key), b = r.board, now = new Date().toISOString();
  if (old.status === 'page' && ['fail', 'later'].includes(r.status)) db.prepare('UPDATE spots SET scouted_at = ? WHERE id = ?').run(now, old.id); // 메뉴를 확인한 곳은 한 번 안 열렸다고 지우지 않는다
  else if (r.status === 'board' || old.status !== 'board') db.prepare('UPDATE spots SET name = COALESCE(name, ?), status = ?, board = ?, label = ?, n = ?, draw = ?, latest = ?, sample = ?, scouted_at = ?, tries = tries + 1 WHERE id = ?').run(nm, r.status, b?.url || null, b?.label?.slice(0, 30) || null, b?.n ?? null, b?.draw ?? null, b?.latest || null, b?.sample || null, now, old.id);
  else db.prepare('UPDATE spots SET scouted_at = ? WHERE id = ?').run(now, old.id); // 알던 게시판을 이번에 못 찾았으면 그대로 두고 다음에 다시 본다
  const korean = /[가-힣]/.test(`${nm} ${r.name || ''}`) || /\.kr$/.test(key); // 해외 기관의 계정은 넣지 않는다
  for (const a of r.sns || []) if (korean || a.ch === 'blog' || a.ch === 'kakao') put.run(a.ch, a.key, nm, a.url, 'api', null, 0, 'homepage', key);
  if (r.status === 'refused') db.prepare("UPDATE watch_pages SET active = 0 WHERE spot_id = ? OR spot_id IN (SELECT id FROM spots WHERE key = ? OR key LIKE ?)").run(old.id, root(key), '%.' + root(key));
  if (r.status === 'board') { const g = gradeOf(b, today); db.prepare('DELETE FROM watch_pages WHERE spot_id = ? AND url <> ?').run(old.id, b.url); if (g < 3) db.prepare('INSERT OR IGNORE INTO watch_pages (name, url, every_h, mixed, spot_id, form) VALUES (?,?,?,?,?,?)').run((nm || key).slice(0, 30), b.url, g === 1 ? 12 : 48, eventOnly(b) ? 0 : 1, old.id, b.form || null); }
  return old.id;
}

/** 아직 옮기지 않은 이벤트에서 배운다 */
export async function learnEvents() {
  let added = 0; const done = db.prepare('UPDATE events SET mapped = 1 WHERE id = ?');
  for (const e of db.prepare("SELECT id, source, link, host, found_urls FROM events WHERE mapped IS NULL AND kind = 'event' LIMIT 300").all()) {
    if (/^ppomppu/.test(e.source) && !e.found_urls && /ppomppu\.co\.kr/.test(e.link)) continue; // 글 속 주소를 아직 모른다 → traceOne
    const name = /^(openlist|admin)$/.test(e.source) ? e.host : null;
    for (const u of [e.link, ...(e.found_urls ? JSON.parse(e.found_urls) : [])]) added += Number(learn(await channelOf(u), { name, src: e.source.split(':')[0] }));
    done.run(e.id);
  }
  return added;
}
/** 유튜브 영상 주소 → 채널 주소 (공식 oEmbed) */
export async function channelOf(u) {
  if (!/youtu\.be\/|youtube\.com\/(watch|shorts|live|post)/.test(u)) return u;
  try { const r = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(u)}`, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(8000) }); return r.ok ? (await r.json()).author_url || u : u; } catch { return u; }
}
/** 글 속의 바깥 주소만 고른다 (글 내용은 쓰지 않는다) */
export function outUrls(html) {
  const L = new Set();
  for (const m of html.matchAll(/https?:\/\/[^\s"'<>\\)]+/g)) {
    let u = m[0].replace(/&amp;/g, '&'); const t = u.match(/[?&]target=([^&]+)/);
    if (/ppomppu\.co\.kr/.test(u) && t) { try { const d = decodeURIComponent(t[1]), x = Buffer.from(d, 'base64').toString(); u = /^https?:/.test(x) ? x : d; } catch {} }
    if (!/^https?:\/\//.test(u) || /ppomppu|cdninstagram|fbcdn|google-|googletag|googleapis|google\.com\/recaptcha|doubleclick|gstatic|facebook\.(com|net)\/(sharer|tr|en_US)|twitter\.com\/(share|intent)|w3\.org|schema\.org|cloudflare|jquery|criteo|kakao\.com\/sdk|kakaocdn|adsystem|\.(js|css|png|jpe?g|gif|webp|svg|woff2?|ico)(\?|$)/i.test(u)) continue;
    L.add(u.replace(/[.,]+$/, ''));
  }
  return [...L].slice(0, 5);
}
let rest = 0; // 천천히 읽어 달라는 응답(429)을 받으면 쉬는 시각
/** 뽐뿌 이벤트 글 하나에서 주최 측 주소를 찾는다. 1분에 한 건만 부른다 */
export async function traceOne() {
  if (Date.now() < rest) return null;
  const e = db.prepare("SELECT id, link FROM events WHERE source = 'ppomppu:event2' AND mapped IS NULL AND found_urls IS NULL ORDER BY id DESC LIMIT 1").get(); if (!e) return null;
  const done = () => db.prepare('UPDATE events SET mapped = 1 WHERE id = ?').run(e.id);
  if (!(await robotsAllows(e.link))) { if (unverified.has(new URL(e.link).origin) || refused(new URL(e.link).hostname)) rest = Date.now() + 3600_000; else done(); return null; } // 잠깐 못 읽은 것이면 나중에 다시
  let r; try { r = await fetch(e.link.replace(/^http:/, 'https:'), { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(15000) }); } catch { rest = Date.now() + 10 * 60_000; return null; }
  if (r.status === 429 || r.status >= 500) { if (r.status === 429) strike('ppomppu.co.kr', 429); rest = Date.now() + 6 * 3600_000; return null; }
  if (!r.ok) { done(); return null; }
  const urls = outUrls(decode(await readCapped(r), r.headers.get('content-type') || ''));
  if (urls.length) db.prepare('UPDATE events SET found_urls = ? WHERE id = ?').run(JSON.stringify(urls), e.id); else done();
  return { id: e.id, urls };
}

let busy = false;
/** 15분마다: 새 이벤트에서 배우고, 정찰하지 않은 곳을 살핀다. 메뉴만 있는 곳은 이레, 글이 오래 끊긴 게시판은 3주마다 되살아났는지 보고, 계속 읽히지 않는 게시판은 주소가 바뀌었는지 다시 찾는다 */
export async function growMap(today, { limit = 200 } = {}) {
  if (busy) return { skipped: true }; busy = true; let boards = 0, n = 0;
  try {
    const learned = await learnEvents();
    const q = db.prepare(`SELECT key, url, hint, name FROM spots WHERE ch = 'site' AND (status = 'todo' OR (status = 'fail' AND tries < 3 AND scouted_at < ?)  OR (status = 'none' AND seen > 0 AND scouted_at < ?) OR (status = 'page' AND scouted_at < ?)
      OR (status = 'board' AND scouted_at < ? AND NOT EXISTS (SELECT 1 FROM watch_pages w WHERE w.spot_id = spots.id AND w.active = 1))
      OR (status = 'board' AND scouted_at < ? AND EXISTS (SELECT 1 FROM watch_pages w WHERE w.spot_id = spots.id AND w.active = 1 AND w.last_error IS NOT NULL AND w.quiet >= 3))) ORDER BY status = 'todo' DESC, hint IS NULL, seen DESC, id`).all(new Date(Date.now() - 3 * 86400_000).toISOString(), new Date(Date.now() - 30 * 86400_000).toISOString(), new Date(Date.now() - 7 * 86400_000).toISOString(), new Date(Date.now() - 21 * 86400_000).toISOString(), new Date(Date.now() - 5 * 86400_000).toISOString()).filter((go => s => !/\.go\.kr$/.test(s.key) || go++ < 25)(0)).slice(0, limit); // 정부·지자체는 한 번에 25곳까지만
    await Promise.all(Array.from({ length: 6 }, async () => { while (q.length) { const s = q.shift(); let r; if (db.prepare("SELECT 1 FROM spots WHERE status = 'refused' AND scouted_at > ? AND (key = ? OR key LIKE ?) LIMIT 1").get(new Date(Date.now() - 30 * 86400_000).toISOString(), root(s.key), '%.' + root(s.key))) continue; try { r = await scout(s.url, today, { hint: s.hint }); } catch (e) { r = { status: 'fail', sns: [] }; } if (r.status === 'later') continue; saveScout(s.key, r, today, { name: s.name }); n++; if (r.status === 'board') { boards++; for (const h of (r.near || []).slice(0, 20)) learn(`https://${h}/`, { src: 'near', seen: 0 }); } await sleep(300); } }));
    return { learned, scouted: n, boards };
  } finally { busy = false; }
}

const CH = ['site', 'instagram', 'youtube', 'blog', 'kakao'];
export function mapStats() {
  const by = {}; for (const r of db.prepare('SELECT ch, status, COUNT(*) n FROM spots GROUP BY 1, 2').all()) (by[r.ch] ||= {})[r.status] = r.n;
  const g = (s, ...a) => db.prepare(s).get(...a).n;
  return { total: g("SELECT COUNT(*) n FROM spots WHERE status IN ('board','page','api')"), looked: g("SELECT COUNT(*) n FROM spots WHERE ch = 'site' AND scouted_at IS NOT NULL"), channels: CH.map(c => ({ ch: c, n: Object.values(by[c] || {}).reduce((a, b) => a + b, 0), ...by[c] })), watching: g('SELECT COUNT(*) n FROM watch_pages WHERE active = 1'), week: g("SELECT COUNT(*) n FROM spots WHERE status IN ('board','page','api') AND found_at > datetime('now','-7 days')"), found: g("SELECT COUNT(*) n FROM events WHERE source = 'watch'") };
}
export function mapList({ ch = '', st = '', q = '', page = 0 }) {
  const w = [], a = []; if (CH.includes(ch)) { w.push('s.ch = ?'); a.push(ch); } if (/^(board|page|gone|refused|todo|none|robots|fail|api)$/.test(st)) { w.push('s.status = ?'); a.push(st); }
  if (q) { w.push('(s.name LIKE ? OR s.key LIKE ? OR s.owner LIKE ?)'); a.push(...Array(3).fill(`%${q}%`)); } const W = w.length ? 'WHERE ' + w.join(' AND ') : '', SIZE = 50;
  return { total: db.prepare(`SELECT COUNT(*) n FROM spots s ${W}`).get(...a).n, size: SIZE, items: db.prepare(`SELECT s.*, p.id page_id, p.active, p.last_checked, p.last_error, p.last_links, p.added FROM spots s LEFT JOIN watch_pages p ON p.spot_id = s.id ${W} ORDER BY s.status = 'board' DESC, s.status = 'page' DESC, s.seen DESC, s.latest DESC NULLS LAST, s.id LIMIT ? OFFSET ?`).all(...a, SIZE, Math.max(0, page) * SIZE) };
}
