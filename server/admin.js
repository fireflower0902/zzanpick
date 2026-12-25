// 운영자 API: 이벤트 원본 확인 대기열·게시·반려·링크 점검·수집 상태 (docs/ADMIN.md)
import { timingSafeEqual, randomBytes } from 'node:crypto';
import { db } from './db.js';
import { SOURCES } from './crawler/sources.js';
import { extractEvent, assertPublicHost } from './crawler/extract.js';
import { CONDITIONS, classify } from './taxonomy.js';
import { FIX_FIELDS } from './events.js';
import { addMany, checkPage, cleanLink } from './crawler/watch.js';
import { PAGES } from './crawler/pages.js';
import { OPENLIST, runOpenList } from './crawler/openlist.js';
import { find, findPlaces } from './find.js';
import { robotsAllows, USER_AGENT, sleep } from './crawler/fetch.js';

const LOCAL = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];
const METHODS = ['추첨', '선착순', '전원', '신청', '기타'];
export const REJECT_REASONS = ['이벤트 아님', '중복', '이미 종료', '원본 못 찾음', '참여 조건 과함', '광고·홍보성', '기타'];

export function registerAdmin({ route, need, addPoints, POINTS, today, runCrawl, push, zone }) {
  function requireAdmin(req) {
    const token = process.env.ADMIN_TOKEN;
    if (token) {
      const got = Buffer.from(String(req.headers['x-admin-token'] || ''));
      const want = Buffer.from(token);
      need(got.length === want.length && timingSafeEqual(got, want), 401, '운영자 토큰이 필요해요');
    } else {
      need(LOCAL.includes(req.socket.remoteAddress), 403, 'ADMIN_TOKEN 이 없으면 이 컴퓨터에서만 열 수 있어요');
    }
  }
  const admin = (method, path, fn) => route(method, path, ctx => { requireAdmin(ctx.req); return fn(ctx); });
  const daysLeft = (d, t) => d ? Math.round((Date.parse(d) - Date.parse(t)) / 86400000) : null;

  admin('GET', '/api/admin/places', () => ({ items: zone.pending() }));
  admin('POST', '/api/admin/places/:id', ({ params, body }) => zone.decide(params.id, !!body.accept));

  // ── 현황 줄 ──
  admin('GET', '/api/admin/overview', () => {
    const t = today();
    const one = (sql, ...a) => db.prepare(sql).get(...a).c;
    const liveWhere = `review = 'approved' AND hidden = 0 AND (deadline IS NULL OR deadline >= ?)`;
    const counts = {
      pending: one(`SELECT COUNT(*) c FROM events WHERE review = 'pending' AND (deadline IS NULL OR deadline >= ?)`, t),
      urgent: one(`SELECT COUNT(*) c FROM events WHERE review = 'pending' AND deadline BETWEEN ? AND date(?, '+2 days')`, t, t),
      expired_pending: one(`SELECT COUNT(*) c FROM events WHERE review = 'pending' AND deadline < ?`, t),
      new_today: one(`SELECT COUNT(*) c FROM events WHERE date(crawled_at, '+9 hours') = ?`, t),
      approved_today: one(`SELECT COUNT(*) c FROM events WHERE review = 'approved' AND date(reviewed_at, '+9 hours') = ? AND kind <> 'gov'`, t),
      rejected_today: one(`SELECT COUNT(*) c FROM events WHERE review = 'rejected' AND date(reviewed_at, '+9 hours') = ?`, t),
      live: one(`SELECT COUNT(*) c FROM events WHERE ${liveWhere} AND kind = 'event'`, t),
      live_gov: one(`SELECT COUNT(*) c FROM events WHERE ${liveWhere} AND kind = 'gov'`, t),
      live_closing: one(`SELECT COUNT(*) c FROM events WHERE ${liveWhere} AND kind = 'event' AND deadline <= date(?, '+3 days')`, t, t),
      issues: liveRows(t).filter(e => e.issues.some(i => i.level === 'bad')).length,
      places: one(`SELECT COUNT(*) c FROM places WHERE review = 'pending'`),
      fixes: one(`SELECT COUNT(*) c FROM event_fixes WHERE status = 'open'`),
      link_unchecked: one(`SELECT COUNT(*) c FROM events WHERE ${liveWhere} AND kind = 'event' AND (link_checked_at IS NULL OR link_checked_at < datetime('now','-3 days'))`, t),
    };
    // 소스별 최근 수집
    const sources = SOURCES.map(s => {
      const last = db.prepare('SELECT * FROM crawl_runs WHERE source = ? ORDER BY id DESC LIMIT 1').get(s.key);
      const ok = db.prepare('SELECT finished_at, fetched FROM crawl_runs WHERE source = ? AND error IS NULL ORDER BY id DESC LIMIT 1').get(s.key);
      const disabled = s.enabled && !s.enabled();
      const mins = ok ? Math.round((Date.now() - Date.parse(ok.finished_at)) / 60000) : null;
      return {
        key: s.key, label: s.label, kind: s.kind, disabled,
        last_ok_min: mins, last_fetched: ok?.fetched ?? null, last_error: last?.error || null,
        state: disabled ? 'off' : last?.error ? 'error' : mins == null || mins > 60 ? 'stale' : 'ok',
      };
    });
    { const last = db.prepare('SELECT * FROM crawl_runs WHERE source = ? ORDER BY id DESC LIMIT 1').get(OPENLIST.key), mins = last ? Math.round((Date.now() - Date.parse(last.finished_at)) / 60000) : null;
      sources.push({ key: OPENLIST.key, label: OPENLIST.label, kind: 'event', disabled: false, last_ok_min: mins, last_fetched: last?.fetched ?? null, last_error: last?.error || null, state: last?.error ? 'error' : mins == null || mins > 26 * 60 ? 'stale' : 'ok' }); }
    return { today: t, counts, sources, interval_min: +(process.env.CRAWL_INTERVAL_MIN ?? 15), reject_reasons: REJECT_REASONS, conditions: CONDITIONS, methods: METHODS };
  });

  // ── 목록 ──
  admin('GET', '/api/admin/events', ({ query }) => {
    const t = today();
    if (query.tab === 'live') return { items: liveRows(t), today: t };
    if (query.tab === 'rejected') {
      return { today: t, items: db.prepare(`SELECT e.*, u.nickname reporter FROM events e LEFT JOIN users u ON u.id = e.created_by
        WHERE review = 'rejected' ORDER BY reviewed_at DESC LIMIT 60`).all().map(e => decorate(e, t)) };
    }
    const rows = db.prepare(`SELECT e.*, u.nickname reporter FROM events e LEFT JOIN users u ON u.id = e.created_by
      WHERE review = 'pending' ORDER BY e.posted_at DESC LIMIT 300`).all();
    const compare = db.prepare(`SELECT id, title, host, review, link FROM events WHERE review IN ('approved','pending') AND kind = 'event'`).all();
    const items = rows.map(e => decorate(e, t, compare)).sort((a, b) => b.priority - a.priority || (b.posted_at || '').localeCompare(a.posted_at || ''));
    return { items, today: t };
  });

  // ── 원본 불러오기 ──
  admin('POST', '/api/admin/extract', async ({ body }) => {
    need(typeof body.url === 'string' && body.url.length < 1000, 400, 'URL을 입력해 주세요');
    const r = await extractEvent(body.url);
    // 같은 원본이 이미 게시됐는지
    if (r.final_url) {
      const same = db.prepare(`SELECT id, title, review FROM events WHERE (link = ? OR link = ?) AND review = 'approved' AND id <> ?`).get(r.final_url, body.url, +body.id || -1);
      if (same) r.notes.unshift({ level: 'error', text: `이미 게시된 원본이에요: #${same.id} ${same.title}` });
    }
    return r;
  });

  // ── 링크 여러 개 한 번에 · 공식 페이지 지켜보기 ──
  admin('POST', '/api/admin/bulk', async ({ body }) => {
    const urls = [...new Set(String(body.text || '').match(/https?:\/\/[^\s"'<>]+/g) || [])];
    need(urls.length, 400, '링크를 한 줄에 하나씩 넣어 주세요'); need(urls.length <= 20, 400, '한 번에 20개까지 넣을 수 있어요');
    return { items: await addMany(urls, ['cafe', 'web', 'app'].includes(body.from) ? body.from : 'bulk', today()) };
  });
  // ── 검색으로 단서 찾기 ── 결과는 저장하지 않는다
  admin('GET', '/api/admin/find', async ({ query }) => query.at ? find(query.at, String(query.q || '').trim().slice(0, 60) || need(false, 400, '찾을 말을 적어 주세요')) : { places: findPlaces() });
  admin('POST', '/api/admin/openlist', () => runOpenList(today(), { force: true }));
  // 붙여넣은 글에서 고른 주소가 이미 있는지 (주소만 견주고 붙여넣은 글은 받지 않는다)
  admin('POST', '/api/admin/known', ({ body }) => { const q = db.prepare('SELECT id, review FROM events WHERE link = ? OR found_link = ? LIMIT 1'); return { known: Object.fromEntries((Array.isArray(body.urls) ? body.urls : []).slice(0, 200).map(u => { const c = cleanLink(u), r = c && q.get(c, c); return [u, r ? r.id : null]; })) }; });
  admin('GET', '/api/admin/watch', () => {
    const items = db.prepare('SELECT * FROM watch_pages ORDER BY id').all(); const have = new Set(items.map(i => i.url));
    return { items, ready: PAGES.filter(p => !have.has(p.url)), dropped: db.prepare(`SELECT l.url, l.title, l.seen_at, p.name FROM watch_links l JOIN watch_pages p ON p.id = l.page_id WHERE l.status = 'sale' ORDER BY l.seen_at DESC LIMIT 40`).all() };
  });
  admin('POST', '/api/admin/watch/ready', () => { const add = db.prepare('INSERT OR IGNORE INTO watch_pages (name, url) VALUES (?,?)'); let n = 0; for (const p of PAGES) n += Number(add.run(p.name, p.url).changes); return { added: n }; });
  admin('POST', '/api/admin/watch', ({ body }) => {
    const url = cleanLink(body.url); need(url, 400, 'http로 시작하는 주소를 넣어 주세요');
    need(!db.prepare('SELECT 1 FROM watch_pages WHERE url = ?').get(url), 409, '이미 지켜보는 페이지예요');
    return { id: Number(db.prepare('INSERT INTO watch_pages (name, url) VALUES (?,?)').run(String(body.name || '').trim().slice(0, 30) || new URL(url).hostname, url).lastInsertRowid) };
  });
  admin('POST', '/api/admin/watch/:id/check', async ({ params }) => {
    const p = db.prepare('SELECT * FROM watch_pages WHERE id = ?').get(+params.id); need(p, 404, '페이지가 없어요');
    return checkPage(p, today());
  });
  admin('DELETE', '/api/admin/watch/:id', ({ params }) => { db.prepare('DELETE FROM watch_pages WHERE id = ?').run(+params.id); return { ok: true }; });

  // ── 게시·반려·되돌리기 ──
  const readForm = (body, need) => {
    const s = (v, max) => (v == null ? '' : String(v)).trim().slice(0, max) || null;
    const f = {
      title: s(body.title, 80), host: s(body.host, 30), benefit: s(body.benefit, 40), link: s(body.link, 500),
      method: METHODS.includes(body.method) ? body.method : '기타', summary: s(body.summary, 200),
      deadline: s(body.deadline, 10), announce_date: s(body.announce_date, 10), announce_url: s(body.announce_url, 500),
      winners: body.winners ? Math.max(0, Math.min(1e6, parseInt(body.winners, 10) || 0)) || null : null,
      conditions: Array.isArray(body.conditions) ? body.conditions.filter(c => CONDITIONS.includes(c)).join(',') || null : null,
    };
    need(f.title, 400, '제목을 입력해 주세요');
    need(f.link && /^https?:\/\//.test(f.link), 400, '원본 URL(http/https)을 입력해 주세요');
    need(!/ppomppu\.co\.kr|ruliweb\.com|clien\.net|fmkorea\.com|quasarzone\.com|arca\.live|cafe\.naver\.com|cafe\.daum\.net/.test(f.link), 400, '커뮤니티 글이 아니라 주최 측 원본 URL을 넣어 주세요');
    for (const k of ['deadline', 'announce_date']) need(!f[k] || /^\d{4}-\d{2}-\d{2}$/.test(f[k]), 400, '날짜 형식은 YYYY-MM-DD 예요');
    return f;
  };

  admin('POST', '/api/admin/events/:id/approve', ({ params, body }) => {
    const e = db.prepare('SELECT * FROM events WHERE id = ?').get(+params.id);
    need(e, 404, '이벤트가 없어요');
    const f = readForm(body, need);
    db.prepare(`UPDATE events SET title=?, host=?, benefit=?, method=?, deadline=?, summary=COALESCE(?, summary), link=?, winners=?,
      announce_date=?, conditions=?, announce_url=?, review='approved', quality=1, reject_reason=NULL, reviewed_at=?, link_status='ok', link_checked_at=?, hidden=0 WHERE id=?`)
      .run(f.title, f.host, f.benefit, f.method, f.deadline, f.summary, f.link, f.winners, f.announce_date, f.conditions, f.announce_url,
        e.review === 'approved' ? e.reviewed_at : new Date().toISOString(), new Date().toISOString(), e.id);
    // 사용자 제보는 게시가 확정될 때 포인트 지급 (한 번만)
    let rewarded = false;
    if (e.created_by && !e.rewarded) {
      addPoints(e.created_by, POINTS.eventReport);
      db.prepare('UPDATE events SET rewarded = 1 WHERE id = ?').run(e.id);
      rewarded = true;
      push(e.created_by, 'reward', `up:${e.id}`, `제보가 올라갔어요 · ${POINTS.eventReport}P 적립`, f.title, `#/event/${e.id}`);
    }
    return { ok: true, rewarded };
  });

  admin('POST', '/api/admin/events/:id/reject', ({ params, body }) => {
    need(REJECT_REASONS.includes(body.reason), 400, '반려 이유를 골라 주세요');
    const r = db.prepare(`UPDATE events SET review='rejected', reject_reason=?, reviewed_at=? WHERE id=?`)
      .run(body.reason, new Date().toISOString(), +params.id);
    need(r.changes, 404, '이벤트가 없어요');
    return { ok: true };
  });

  admin('POST', '/api/admin/events/:id/reopen', ({ params }) => {
    const r = db.prepare(`UPDATE events SET review='pending', reject_reason=NULL WHERE id=?`).run(+params.id);
    need(r.changes, 404, '이벤트가 없어요');
    return { ok: true };
  });

  // 운영자가 원본 URL로 바로 등록 (후보 없이 직접 발견한 이벤트)
  admin('POST', '/api/admin/events', ({ body }) => {
    const f = readForm(body, need);
    const dup = db.prepare(`SELECT id FROM events WHERE link = ? AND review = 'approved'`).get(f.link);
    need(!dup, 409, `이미 게시된 원본이에요 (#${dup?.id})`);
    const now = new Date().toISOString();
    const r = db.prepare(`INSERT INTO events (kind, source, ext_id, title, host, benefit, method, deadline, summary, link, found_link, winners,
      announce_date, conditions, announce_url, review, reviewed_at, link_status, link_checked_at, posted_at)
      VALUES ('event','admin',?,?,?,?,?,?,?,?,?,?,?,?,?,'approved',?,'ok',?,?)`)
      .run(randomBytes(8).toString('hex'), f.title, f.host, f.benefit, f.method, f.deadline, f.summary, f.link, f.link, f.winners,
        f.announce_date, f.conditions, f.announce_url, now, now, now);
    return { id: Number(r.lastInsertRowid) };
  });

  // ── 사용자가 알려 준 고칠 점 ──
  admin('GET', '/api/admin/fixes', () => ({ items: db.prepare(`SELECT f.*, e.title, e.link, e.deadline, e.announce_date, e.announce_url, e.winners, e.benefit, u.nickname
    FROM event_fixes f JOIN events e ON e.id = f.event_id JOIN users u ON u.id = f.user_id WHERE f.status = 'open' ORDER BY f.id`).all()
    .map(f => ({ ...f, label: FIX_FIELDS[f.field], current: ['deadline', 'announce_date', 'announce_url', 'winners', 'benefit'].includes(f.field) ? f[f.field] : null })) }));
  admin('POST', '/api/admin/fixes/:id', ({ params, body }) => {
    const f = db.prepare(`SELECT * FROM event_fixes WHERE id = ? AND status = 'open'`).get(+params.id);
    need(f, 404, '이미 처리했어요');
    if (body.accept) {
      if (['deadline', 'announce_date', 'announce_url', 'benefit'].includes(f.field)) db.prepare(`UPDATE events SET ${f.field} = ? WHERE id = ?`).run(f.value, f.event_id);
      else if (f.field === 'winners') { const n = parseInt(String(f.value).replace(/[^\d]/g, ''), 10); need(n > 0, 400, '숫자가 아니라서 반영할 수 없어요. 직접 수정해 주세요'); db.prepare('UPDATE events SET winners = ? WHERE id = ?').run(n, f.event_id); }
      else if (['ended', 'duplicate'].includes(f.field)) db.prepare(`UPDATE events SET review = 'rejected', reject_reason = ?, reviewed_at = ? WHERE id = ?`).run(f.field === 'ended' ? '이미 종료' : '중복', new Date().toISOString(), f.event_id);
      addPoints(f.user_id, POINTS.eventFix);
      push(f.user_id, 'reward', `fix:${f.id}`, `알려 주신 내용을 반영했어요 · ${POINTS.eventFix}P 적립`, FIX_FIELDS[f.field], `#/event/${f.event_id}`);
    }
    db.prepare('UPDATE event_fixes SET status = ? WHERE id = ?').run(body.accept ? 'accepted' : 'dismissed', f.id);
    return { ok: true };
  });

  // ── 게시 중 링크 점검 (오래 안 본 것부터 최대 15개, 1초 간격) ──
  let checking = false;
  admin('POST', '/api/admin/linkcheck', async () => {
    need(!checking, 409, '이미 점검 중이에요');
    checking = true;
    try {
      const t = today();
      const rows = db.prepare(`SELECT id, link FROM events WHERE review = 'approved' AND kind = 'event' AND hidden = 0
        AND (deadline IS NULL OR deadline >= ?) ORDER BY COALESCE(link_checked_at, '') LIMIT 15`).all(t);
      const result = { ok: 0, dead: 0, blocked: 0 };
      for (const r of rows) {
        const status = await checkLink(r.link);
        result[status]++;
        db.prepare('UPDATE events SET link_status = ?, link_checked_at = ? WHERE id = ?').run(status, new Date().toISOString(), r.id);
        await sleep(1000);
      }
      return { checked: rows.length, ...result };
    } finally { checking = false; }
  });

  admin('POST', '/api/admin/crawl', () => runCrawl());
  admin('GET', '/api/admin/crawl-runs', () => ({ items: db.prepare('SELECT * FROM crawl_runs ORDER BY id DESC LIMIT 30').all() }));

  // ── 내부 ──
  function liveRows(t) {
    return db.prepare(`SELECT e.*, u.nickname reporter,
        (SELECT COUNT(*) FROM event_entries x WHERE x.event_id = e.id) entry_count,
        (SELECT COUNT(*) FROM event_entries x WHERE x.event_id = e.id AND x.status = 'won') win_count,
        (SELECT COUNT(*) FROM reports r WHERE r.target_type = 'event' AND r.target_id = e.id) report_count
      FROM events e LEFT JOIN users u ON u.id = e.created_by
      WHERE e.review = 'approved' AND e.kind = 'event' AND (e.deadline IS NULL OR e.deadline >= ?)
      ORDER BY CASE WHEN e.deadline IS NULL THEN 1 ELSE 0 END, e.deadline`).all(t).map(e => {
      const issues = [];
      if (e.hidden) issues.push({ level: 'bad', text: '신고로 숨겨짐' });
      else if (e.report_count) issues.push({ level: 'bad', text: `신고 ${e.report_count}` });
      if (e.link_status === 'dead') issues.push({ level: 'bad', text: '링크 깨짐' });
      if (e.link_status === 'blocked') issues.push({ level: 'warn', text: '링크 자동 점검 불가' });
      if (!e.deadline) issues.push({ level: 'bad', text: '마감일 없음' });
      if (!e.link_checked_at || Date.now() - Date.parse(e.link_checked_at) > 3 * 86400000) issues.push({ level: 'warn', text: '링크 3일 넘게 미점검' });
      return { ...e, found_urls: e.found_urls ? JSON.parse(e.found_urls) : [], d_left: daysLeft(e.deadline, t), issues, conditions: e.conditions ? e.conditions.split(',') : [] };
    });
  }

  // 후보 한 줄에 필요한 판단 재료: 우선순위·이유·빠진 값·중복 의심
  function decorate(e, t, compare = []) {
    const reasons = []; let p = 0;
    const d = daysLeft(e.deadline, t);
    if (d == null) { p += 1; reasons.push({ tone: 'warn', text: '마감일 모름' }); }
    else if (d < 0) { p -= 6; reasons.push({ tone: 'bad', text: '마감 지남' }); }
    else if (d <= 1) { p += 4; reasons.push({ tone: 'hot', text: d === 0 ? '오늘 마감' : '내일 마감' }); }
    else if (d <= 3) { p += 3; reasons.push({ tone: 'hot', text: `D-${d}` }); }
    else if (d <= 7) { p += 1; reasons.push({ tone: 'plain', text: `D-${d}` }); }
    if (e.views >= 100) { const add = Math.min(3, Math.log10(e.views / 100 + 1) * 2.5); p += add; reasons.push({ tone: add >= 1.5 ? 'hot' : 'plain', text: `조회 ${fmtNum(e.views)}` }); }
    if (e.method === '전원') { p += 2; reasons.push({ tone: 'good', text: '전원 증정' }); }
    else if (e.method === '선착순') { p += 1; reasons.push({ tone: 'plain', text: '선착순' }); }
    const urls = e.found_urls ? JSON.parse(e.found_urls) : [];
    if (urls.length) { p += 1; reasons.push({ tone: 'good', text: '원본 링크 후보' }); }
    if (e.source === 'user') { p += 1; reasons.push({ tone: 'plain', text: '사용자 제보' }); }
    if (e.quality === 0) { p -= 3; reasons.push({ tone: 'bad', text: '잡담 가능성' }); }
    const ageH = e.posted_at ? (Date.now() - Date.parse(e.posted_at)) / 3600000 : 0;
    if (ageH > 72) p -= 1;
    const missing = [['host', '주최'], ['benefit', '경품'], ['deadline', '마감일']].filter(([k]) => !e[k]).map(([, n]) => n);
    // 제목 비슷한 게시물·후보 (글자 2개씩 묶어 비교)
    let dup = null;
    const mine = bigrams(e.title);
    for (const c of compare) {
      if (c.id === e.id) continue;
      const sc = dice(mine, bigrams(c.title));
      if (sc >= 0.55 && (!dup || sc > dup.score)) dup = { id: c.id, title: c.title, review: c.review, score: +sc.toFixed(2) };
    }
    if (dup) reasons.push({ tone: 'bad', text: dup.review === 'approved' ? '게시된 것과 비슷' : '다른 후보와 비슷' });
    return { ...e, found_urls: urls, priority: +p.toFixed(1), reasons, missing, dup, d_left: d, age_h: Math.round(ageH),
      conditions: e.conditions ? e.conditions.split(',') : [] };
  }
}

async function checkLink(url) {
  try {
    if (/instagram\.com|facebook\.com|(^|\/\/)(www\.)?(x|twitter)\.com|threads\.(net|com)|tiktok\.com/.test(url)) return 'blocked';
    await assertPublicHost(new URL(url).hostname);
    if (!(await robotsAllows(url))) return 'blocked';
    let r = await fetch(url, { method: 'HEAD', redirect: 'follow', headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(10000) });
    if (r.status === 405 || r.status === 403) r = await fetch(url, { redirect: 'follow', headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(10000) });
    if (r.ok) return 'ok';
    return r.status === 404 || r.status === 410 ? 'dead' : 'blocked';
  } catch { return 'dead'; }
}

const norm = s => String(s || '').toLowerCase().replace(/\[[^\]]*\]|\([^)]*\)|[^\p{L}\p{N}]/gu, '');
function bigrams(s) { const t = norm(s); const set = new Set(); for (let i = 0; i < t.length - 1; i++) set.add(t.slice(i, i + 2)); return set; }
function dice(a, b) { if (!a.size || !b.size) return 0; let n = 0; for (const x of a) if (b.has(x)) n++; return (2 * n) / (a.size + b.size); }
const fmtNum = n => n >= 10000 ? (n / 10000).toFixed(1).replace(/\.0$/, '') + '만' : n >= 1000 ? (n / 1000).toFixed(1).replace(/\.0$/, '') + '천' : String(n);
