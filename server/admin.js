// 운영자 API: 이벤트 원본 확인 대기열·게시·반려·링크 점검·수집 상태 (docs/ADMIN.md)
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { db } from './db.js';
import { registerAuth, whoIs, isLocal, sameSite } from './admin-auth.js';
import { registerDesk } from './admin-desk.js';
import { SOURCES } from './crawler/sources.js';
import { extractEvent, assertPublicHost } from './crawler/extract.js';
import { CONDITIONS, classify } from './taxonomy.js';
import { FIX_FIELDS } from './events.js';
import { addMany, checkPage, cleanLink } from './crawler/watch.js';
import { learn, channelOf, growMap, mapStats, mapList } from './crawler/spots.js';
import { PAGES } from './crawler/pages.js';
import { OPENLIST, runOpenList } from './crawler/openlist.js';
import { find, findPlaces } from './find.js';
import { ytStats, addChannel, runYoutube, settle } from './crawler/youtube.js';
import { robotsAllows, USER_AGENT, sleep } from './crawler/fetch.js';
import { autoStats, groupOf, runAuto, setting } from './auto.js';

const METHODS = ['추첨', '선착순', '전원', '신청', '기타'];
export const REJECT_REASONS = ['이벤트 아님', '중복', '이미 종료', '원본 못 찾음', '참여 조건 과함', '광고·홍보성', '기타'];

export function registerAdmin({ route, need, addPoints, POINTS, today, runCrawl, push, preview, metaOf, zone, str }) {
  const log = (who, act, target) => db.prepare('INSERT INTO admin_logs (who, act, target) VALUES (?,?,?)').run(who, act, target ? String(target).slice(0, 200) : null);
  const admin = (method, path, fn) => route(method, path, ctx => {
    const who = whoIs(ctx.req); need(who, 401, '운영자 로그인이 필요해요');
    need(method === 'GET' || who.name === '스크립트' || sameSite(ctx.req), 403, '다른 사이트에서 온 요청이에요');
    return fn({ ...ctx, who });
  });
  registerAuth({ route, need, log }); const desk = registerDesk({ admin, need, today, str, zone, log });
  const daysLeft = (d, t) => d ? Math.round((Date.parse(d) - Date.parse(t)) / 86400000) : null;

  admin('GET', '/api/admin/places', () => ({ items: zone.pending() }));
  admin('POST', '/api/admin/places/:id', ({ params, body, who }) => { const p = db.prepare('SELECT name FROM places WHERE id = ?').get(+params.id), r = zone.decide(params.id, !!body.accept); log(who.name, body.accept ? '가게 제보 올림' : '가게 제보 안 올림', p?.name); return r; });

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
      draft: one(`SELECT COUNT(*) c FROM events WHERE review = 'draft'`), scheduled: one(`SELECT COUNT(*) c FROM events WHERE review = 'scheduled'`),
      reports: desk.openReports().length, places: one(`SELECT COUNT(*) c FROM places WHERE review = 'pending'`),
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
    if (['draft', 'scheduled', 'ended'].includes(query.tab)) {
      const [w, o] = { draft: [`e.review = 'draft'`, 'e.id DESC'], scheduled: [`e.review = 'scheduled'`, 'e.publish_at'], ended: [`e.review = 'approved' AND e.kind = 'event' AND e.deadline < '${t}'`, 'e.deadline DESC, e.id DESC'] }[query.tab];
      return { today: t, items: db.prepare(`SELECT e.*, u.nickname reporter, (SELECT COUNT(*) FROM event_entries x WHERE x.event_id = e.id) entry_count, (SELECT COUNT(*) FROM event_entries x WHERE x.event_id = e.id AND x.status = 'won') win_count FROM events e LEFT JOIN users u ON u.id = e.created_by WHERE ${w} ORDER BY ${o} LIMIT 100`).all().map(e => decorate(e, t)) };
    }
    if (query.tab === 'rejected') {
      return { today: t, items: db.prepare(`SELECT e.*, u.nickname reporter FROM events e LEFT JOIN users u ON u.id = e.created_by
        WHERE review = 'rejected' ORDER BY reviewed_at DESC LIMIT 60`).all().map(e => decorate(e, t)) };
    }
    const rows = db.prepare(`SELECT e.*, u.nickname reporter FROM events e LEFT JOIN users u ON u.id = e.created_by
      WHERE review = 'pending' ORDER BY e.posted_at DESC LIMIT 2000`).all();
    const compare = db.prepare(`SELECT id, title, host, review, link FROM events WHERE review IN ('approved','pending','draft','scheduled') AND kind = 'event'`).all().map(c => ({ ...c, grams: bigrams(c.title) }));
    // 올릴 만한 것부터 보여 준다. 비슷한 것 찾기는 오래 걸려서 위쪽 200건만 한다
    const rank = { good: 0, check: 1, skip: 2 }, raw = new Map(rows.map(e => [e.id, e]));
    const items = rows.map(e => decorate(e, t)).sort((a, b) => rank[a.group] - rank[b.group] || b.priority - a.priority || (b.posted_at || '').localeCompare(a.posted_at || '')).map((e, i) => i < 200 ? decorate(raw.get(e.id), t, compare) : e);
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
    for (const u of urls) learn(u, { src: ['cafe', 'web', 'app'].includes(body.from) ? body.from : 'hand' }); // 마감된 이벤트라도 올라오는 곳은 기억한다
    return { items: await addMany(urls, ['cafe', 'web', 'app'].includes(body.from) ? body.from : 'bulk', today()) };
  });
  // ── 검색으로 단서 찾기 ── 결과는 저장하지 않는다
  admin('GET', '/api/admin/find', async ({ query }) => query.at ? find(query.at, String(query.q || '').trim().slice(0, 60) || need(false, 400, '찾을 말을 적어 주세요')) : { places: findPlaces() });
  admin('POST', '/api/admin/openlist', () => runOpenList(today(), { force: true }));
  // 붙여넣은 글에서 고른 주소가 이미 있는지 (주소만 견주고 붙여넣은 글은 받지 않는다)
  admin('POST', '/api/admin/known', ({ body }) => { const q = db.prepare('SELECT id, review FROM events WHERE link = ? OR found_link = ? LIMIT 1'); return { known: Object.fromEntries((Array.isArray(body.urls) ? body.urls : []).slice(0, 200).map(u => { const c = cleanLink(u), r = c && q.get(c, c); return [u, r ? r.id : null]; })) }; });
  admin('GET', '/api/admin/watch', () => {
    const items = db.prepare('SELECT * FROM watch_pages ORDER BY id').all(); const have = new Set(items.map(i => i.url));
    return { items, ready: PAGES.filter(p => !have.has(p.url)), dropped: db.prepare(`SELECT l.url, l.title, l.seen_at, l.status, p.name FROM watch_links l JOIN watch_pages p ON p.id = l.page_id WHERE l.status IN ('sale','maybe') ORDER BY l.status = 'maybe' DESC, l.seen_at DESC LIMIT 60`).all() };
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
  // ── 이벤트 지도 ── 이벤트가 올라오는 곳. 주소만 받고, 카페 글 내용은 받지 않는다
  admin('GET', '/api/admin/map', ({ query }) => ({ stats: mapStats(), ...mapList({ ch: query.ch, st: query.st, q: String(query.q || '').trim().slice(0, 40), page: Math.min(5000, +query.page || 0) }) }));
  admin('POST', '/api/admin/map', async ({ body }) => {
    const urls = [...new Set(String(body.text || '').match(/https?:\/\/[^\s"'<>]+/g) || [])].slice(0, 100); need(urls.length, 400, '주소를 한 줄에 하나씩 넣어 주세요');
    let added = 0, known = 0, skip = 0; for (const u of urls) { const c = cleanLink(await channelOf(u)); const r = c ? learn(c, { src: ['cafe', 'web', 'app'].includes(body.from) ? body.from : 'hand' }) : null; if (r === 1) added++; else if (r === 0) known++; else skip++; }
    if (added) growMap(today(), { limit: 20 }).catch(console.error); return { added, known, skip };
  });
  admin('POST', '/api/admin/map/:id', ({ params, body }) => { // 게시판을 직접 알려 주기 · 확인 멈추기
    const s = db.prepare('SELECT * FROM spots WHERE id = ?').get(+params.id); need(s, 404, '없는 곳이에요');
    if (body.board) { const url = cleanLink(body.board); need(url && s.ch === 'site', 400, 'http로 시작하는 게시판 주소를 넣어 주세요'); db.prepare("UPDATE spots SET status = 'board', board = ?, label = '직접 지정', scouted_at = ? WHERE id = ?").run(url, new Date().toISOString(), s.id); db.prepare('DELETE FROM watch_pages WHERE spot_id = ?').run(s.id); db.prepare('INSERT OR IGNORE INTO watch_pages (name, url, every_h, spot_id) VALUES (?,?,12,?)').run((s.name || s.key).slice(0, 30), url, s.id); }
    if (body.active != null) db.prepare('UPDATE watch_pages SET active = ? WHERE spot_id = ?').run(body.active ? 1 : 0, s.id);
    return { ok: true };
  });
  // ── 유튜브 채널 ── 이벤트를 자주 여는 채널만 골라 공식 API로 확인한다
  admin('GET', '/api/admin/youtube', () => ytStats());
  admin('POST', '/api/admin/youtube', async ({ body }) => { try { return await addChannel(body.url || ''); } catch (e) { need(false, 400, e.message); } });
  admin('POST', '/api/admin/youtube/check', async () => { const r = await runYoutube(today(), { limit: 60 }); need(!r.skipped, 409, '키가 없거나 이미 확인하는 중이에요'); return r; });
  admin('POST', '/api/admin/youtube/found/:id', ({ params, body }) => { try { return settle(params.id, !!body.yes); } catch (e) { need(false, 404, e.message); } });
  admin('POST', '/api/admin/youtube/:id', ({ params, body }) => { db.prepare('UPDATE yt_channels SET active = ?, last_error = NULL WHERE id = ?').run(body.active ? 1 : 0, params.id); return { ok: true }; });
  // ── 자동 게시 ── 켜고 끄기, 지금 한 번 돌리기
  admin('GET', '/api/admin/auto', () => ({ ...autoStats(today()), items: db.prepare(`SELECT id, title, host, benefit, deadline, link, reviewed_at, hidden, auto_note FROM events WHERE auto = 1 AND review = 'approved' AND deadline >= ? ORDER BY reviewed_at DESC LIMIT 60`).all(today()).map(e => ({ ...e, auto_note: undefined, proof: JSON.parse(e.auto_note || '{}') })) }));
  admin('POST', '/api/admin/auto', async ({ body, who }) => { if ('on' in body) { setting.set('auto_publish', body.on ? '1' : '0'); log(who.name, body.on ? '자동 게시 켬' : '자동 게시 끔'); return autoStats(today()); } const r = await runAuto(today(), { limit: 20 }); need(!r.skipped, 409, '꺼져 있거나 이미 살펴보는 중이에요'); return { looked: r.looked || 0, posted: r.posted }; });
  admin('DELETE', '/api/admin/watch/:id', ({ params }) => { db.prepare('DELETE FROM watch_pages WHERE id = ?').run(+params.id); return { ok: true }; });

  // ── 쓰기: 임시저장 · 예약 · 게시 ──
  // draft(작성 중)와 scheduled(예약)는 고객 API에 나가지 않는다. 고객 화면은 review = 'approved' 만 읽는다
  const COMMUNITY = /ppomppu\.co\.kr|ruliweb\.com|clien\.net|fmkorea\.com|quasarzone\.com|arca\.live|cafe\.naver\.com|cafe\.daum\.net/;
  const ISO = /^\d{4}-\d{2}-\d{2}$/;
  const readForm = (body, loose) => {
    const s = (v, max) => (v == null ? '' : String(v)).trim().slice(0, max) || null;
    const f = {
      title: s(body.title, 80), host: s(body.host, 30), benefit: s(body.benefit, 40), link: s(body.link, 500),
      method: METHODS.includes(body.method) ? body.method : '기타', summary: s(body.summary, 200),
      deadline: s(body.deadline, 10), announce_date: s(body.announce_date, 10), announce_url: s(body.announce_url, 500),
      winners: body.winners ? Math.max(0, Math.min(1e6, parseInt(body.winners, 10) || 0)) || null : null,
      conditions: Array.isArray(body.conditions) ? body.conditions.filter(c => CONDITIONS.includes(c)).join(',') || null : null,
    };
    for (const k of ['deadline', 'announce_date']) need(!f[k] || ISO.test(f[k]), 400, '날짜 형식은 YYYY-MM-DD 예요');
    if (loose) return f;
    need(f.title, 400, '제목을 입력해 주세요');
    need(f.link && /^https?:\/\//.test(f.link), 400, '원본 URL(http/https)을 입력해 주세요');
    need(!COMMUNITY.test(f.link), 400, '커뮤니티 글이 아니라 주최 측 원본 URL을 넣어 주세요');
    return f;
  };
  /** 화면에서 고른 한국 시각(YYYY-MM-DDTHH:MM)을 UTC ISO로 */
  const whenOf = v => { need(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v || ''), 400, '올릴 날짜와 시각을 골라 주세요'); const at = new Date(v + ':00+09:00'); need(at > new Date(), 400, '지금보다 뒤의 시각을 골라 주세요'); need(at < new Date(Date.now() + 90 * 864e5), 400, '예약은 90일 안으로 잡아 주세요'); return at.toISOString(); };
  const kstDay = iso => new Date(Date.parse(iso) + 9 * 36e5).toISOString().slice(0, 10);
  const COLS = ['title', 'host', 'benefit', 'method', 'deadline', 'summary', 'link', 'winners', 'announce_date', 'conditions', 'announce_url'];
  const sameLink = (link, id) => link && db.prepare(`SELECT id, title, review FROM events WHERE link = ? AND review IN ('approved','scheduled') AND id <> ?`).get(link, id || -1);
  /** 게시가 확정된 순간에 한 번: 제보한 사람에게 포인트 */
  function reward(e, title) {
    if (!e.created_by || e.rewarded) return false;
    addPoints(e.created_by, POINTS.eventReport); db.prepare('UPDATE events SET rewarded = 1 WHERE id = ?').run(e.id);
    push(e.created_by, 'reward', `up:${e.id}`, `제보가 올라갔어요 · ${POINTS.eventReport}P 적립`, title, `#/event/${e.id}`); return true;
  }
  /** e가 없으면 새 글. act: publish(지금 게시, 게시 중이면 고치기) | draft | schedule */
  function save(e, body, act, who) {
    need(['publish', 'draft', 'schedule'].includes(act), 400, '저장 방법을 골라 주세요'); const live = e?.review === 'approved';
    need(!live || act === 'publish', 400, '이미 게시된 이벤트예요. 고친 내용을 저장하거나 내려 주세요');
    const f = readForm(body, act === 'draft'), now = new Date().toISOString(), at = act === 'schedule' ? whenOf(body.publish_at) : null;
    if (act === 'draft') { need(f.title || f.link || f.host || f.benefit, 400, '적은 내용이 없어요'); f.title ||= '제목 없음'; f.link ||= e?.link || ''; }
    else { const dup = sameLink(f.link, e?.id); need(!dup, 409, `이미 ${dup?.review === 'scheduled' ? '예약된' : '게시된'} 원본이에요 (#${dup?.id})`); need(live || !f.deadline || f.deadline >= (at ? kstDay(at) : today()), 400, at ? '올리는 날에는 이미 마감이에요' : '마감일이 지났어요'); }
    const review = { publish: 'approved', draft: 'draft', schedule: 'scheduled' }[act]; let id = e?.id;
    if (!e) id = Number(db.prepare(`INSERT INTO events (kind, source, ext_id, title, link, found_link, posted_at) VALUES ('event','admin',?,?,?,?,?)`).run(randomBytes(8).toString('hex'), f.title, f.link, f.link || null, now).lastInsertRowid);
    db.prepare(`UPDATE events SET ${COLS.map(c => c === 'summary' && !live ? 'summary = COALESCE(?, summary)' : `${c} = ?`).join(', ')}, found_link = COALESCE(found_link, ?), review = ?, publish_at = ?, quality = 1, auto = 0, reject_reason = NULL WHERE id = ?`)
      .run(...COLS.map(c => f[c]), e && !live ? e.link || null : null, review, at, id);
    if (act === 'publish') db.prepare(`UPDATE events SET reviewed_at = ?, link_status = CASE WHEN link = ? AND link_status IS NOT NULL THEN link_status ELSE 'ok' END, link_checked_at = CASE WHEN link = ? AND link_checked_at IS NOT NULL THEN link_checked_at ELSE ? END, hidden = CASE WHEN ? THEN hidden ELSE 0 END WHERE id = ?`).run(live ? e.reviewed_at : now, live ? e.link : '', live ? e.link : '', now, live ? 1 : 0, id);
    log(who.name, live ? '이벤트 고침' : { publish: '이벤트 게시', draft: '임시저장', schedule: `예약 ${body.publish_at?.replace('T', ' ')}` }[act], `#${id} ${f.title}`);
    return { ok: true, id, review, rewarded: act === 'publish' && !!e && reward(e, f.title) };
  }
  const eventOf = id => { const e = db.prepare('SELECT * FROM events WHERE id = ?').get(+id); need(e, 404, '이벤트가 없어요'); return e; };
  admin('POST', '/api/admin/events/:id/save', ({ params, body, who }) => save(eventOf(params.id), body, body.act, who));
  // 후보 없이 직접 쓰는 이벤트. act 를 안 주면 바로 게시한다(scripts/publish-events.mjs)
  admin('POST', '/api/admin/events', ({ body, who }) => save(null, body, body.act || 'publish', who));

  /** 예약한 시각이 지난 것을 게시한다. 서버가 꺼져 있었으면 켜질 때 올린다 */
  function publishDue() {
    const now = new Date().toISOString();
    for (const e of db.prepare(`SELECT * FROM events WHERE review = 'scheduled' AND publish_at <= ?`).all(now)) {
      const dup = sameLink(e.link, e.id), why = e.deadline && e.deadline < today() ? '마감이 지남' : dup?.review === 'approved' ? `같은 원본이 이미 게시됨 #${dup.id}` : null;
      if (why) { db.prepare(`UPDATE events SET review = 'draft', publish_at = NULL WHERE id = ?`).run(e.id); log('예약', `올리지 않고 작성 중으로 옮김 (${why})`, `#${e.id} ${e.title}`); continue; }
      db.prepare(`UPDATE events SET review = 'approved', reviewed_at = ?, publish_at = NULL, hidden = 0, link_status = COALESCE(link_status, 'ok'), link_checked_at = COALESCE(link_checked_at, ?) WHERE id = ?`).run(now, now, e.id); log('예약', '예약한 이벤트 게시', `#${e.id} ${e.title}`); reward(e, e.title);
    }
  }

  // ── 고객 화면 미리보기 + 점검표 ── 저장하지 않는다
  admin('POST', '/api/admin/preview', ({ body }) => {
    const f = readForm(body, true), t = today(), id = +body.id || 0, was = db.prepare('SELECT review, source, reviewed_at FROM events WHERE id = ?').get(id), live = was?.review === 'approved', checks = [], add = (level, text) => checks.push({ level, text }), pubDay = /^\d{4}-\d{2}-\d{2}T/.test(body.publish_at || '') ? body.publish_at.slice(0, 10) : t;
    if (!f.link || !/^https?:\/\//.test(f.link)) add('bad', '원본 주소가 없어요'); else if (COMMUNITY.test(f.link)) add('bad', '커뮤니티 글 주소예요. 주최 측 주소로 바꿔 주세요'); else { const d = sameLink(f.link, id); d ? add('bad', `같은 원본이 이미 ${d.review === 'scheduled' ? '예약돼' : '게시돼'} 있어요: #${d.id} ${d.title}`) : add('ok', '주최 측 원본 주소'); }
    if (!f.title) add('bad', '제목이 없어요');
    if (f.title) { const mine = bigrams(f.title); const s = db.prepare(`SELECT id, title FROM events WHERE id <> ? AND kind = 'event' AND review IN ('approved','scheduled','draft') AND (deadline IS NULL OR deadline >= ?)`).all(id, t).map(e => ({ ...e, sc: dice(mine, bigrams(e.title)) })).sort((a, b) => b.sc - a.sc)[0]; if (s?.sc >= 0.55) add('warn', `비슷한 이벤트가 있어요: #${s.id} ${s.title}`); }
    if (!f.deadline) add('warn', '마감일이 비어 있어요. 원본에 없으면 그대로 올려도 돼요'); else if (f.deadline < pubDay) add(live ? 'info' : 'bad', pubDay === t ? '마감일이 지났어요' : '올리는 날에는 이미 마감이에요'); else add('ok', `마감 ${f.deadline}`);
    if (f.announce_date && f.deadline && f.announce_date < f.deadline) add('warn', '발표일이 마감일보다 빨라요');
    if (!f.benefit) add('warn', '경품이 비어 있어요. 목록에서 제목만 크게 보여요'); if (!f.host) add('warn', '주최가 비어 있어요');
    if (!f.winners && f.method !== '전원') add('info', '당첨 인원을 모르면 "안 밝힘"으로 보여요');
    if (f.conditions?.includes('구매 조건')) add('info', '구매 조건이 있어 "구매 조건 없음" 필터에서는 빠져요');
    return { checks, blocked: checks.some(c => c.level === 'bad'), preview: preview({ ...f, source: was?.source === 'openlist' ? 'openlist' : null, ...(live ? { reviewed_at: was.reviewed_at } : {}), title: f.title || '제목 없음', link: f.link || '' }) };
  });

  admin('GET', '/api/admin/preview-meta', metaOf);

  const PINS = 3;
  admin('POST', '/api/admin/events/:id/pin', ({ params, body, who }) => { const e = eventOf(params.id); need(!body.on || e.review === 'approved', 400, '게시 중인 이벤트만 고정할 수 있어요'); need(!body.on || db.prepare(`SELECT COUNT(*) c FROM events WHERE pinned = 1 AND review = 'approved' AND (deadline IS NULL OR deadline >= ?) AND id <> ?`).get(today(), e.id).c < PINS, 400, `홈에는 ${PINS}개까지 고정할 수 있어요`); db.prepare('UPDATE events SET pinned = ? WHERE id = ?').run(body.on ? 1 : 0, e.id); log(who.name, body.on ? '홈에 고정' : '홈 고정 풀기', `#${e.id} ${e.title}`); return { ok: true }; });

  // ── 반려·내리기·되돌리기 ──
  const drop = db.prepare(`UPDATE events SET review = 'rejected', reject_reason = ?, reviewed_at = ?, publish_at = NULL, pinned = 0 WHERE id = ?`);
  admin('POST', '/api/admin/events/:id/reject', ({ params, body, who }) => { need(REJECT_REASONS.includes(body.reason), 400, '이유를 골라 주세요'); const e = eventOf(params.id); drop.run(body.reason, new Date().toISOString(), e.id); log(who.name, e.review === 'approved' ? `이벤트 내림 (${body.reason})` : `반려 (${body.reason})`, `#${e.id} ${e.title}`); return { ok: true }; });
  admin('POST', '/api/admin/events/reject-many', ({ body, who }) => { need(REJECT_REASONS.includes(body.reason), 400, '이유를 골라 주세요'); const ids = (Array.isArray(body.ids) ? body.ids : []).map(Number).filter(Number.isInteger).slice(0, 2000); let n = 0; for (const id of ids) if (db.prepare(`SELECT 1 FROM events WHERE id = ? AND review = 'pending'`).get(id)) { drop.run(body.reason, new Date().toISOString(), id); n++; } need(n, 400, '골라 둔 후보가 없어요'); log(who.name, `한꺼번에 반려 (${body.reason})`, `${n}건: ${ids.slice(0, 20).map(i => '#' + i).join(' ')}`); return { rejected: n }; });
  admin('POST', '/api/admin/events/:id/reopen', ({ params, who }) => { const e = eventOf(params.id); need(e.review === 'rejected', 400, '반려했거나 내린 이벤트만 되돌릴 수 있어요'); db.prepare(`UPDATE events SET review = 'pending', auto = 0, reject_reason = NULL WHERE id = ?`).run(e.id); log(who.name, '확인 대기로 되돌림', `#${e.id} ${e.title}`); return { ok: true }; });

  // ── 사용자가 알려 준 고칠 점 ──
  admin('GET', '/api/admin/fixes', () => ({ items: db.prepare(`SELECT f.*, e.title, e.link, e.deadline, e.announce_date, e.announce_url, e.winners, e.benefit, u.nickname
    FROM event_fixes f JOIN events e ON e.id = f.event_id JOIN users u ON u.id = f.user_id WHERE f.status = 'open' ORDER BY f.id`).all()
    .map(f => ({ ...f, label: FIX_FIELDS[f.field], current: ['deadline', 'announce_date', 'announce_url', 'winners', 'benefit'].includes(f.field) ? f[f.field] : null })) }));
  admin('POST', '/api/admin/fixes/:id', ({ params, body, who }) => {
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
    log(who.name, body.accept ? '고칠 점 반영' : '고칠 점 무시', `#${f.event_id} ${FIX_FIELDS[f.field]}`);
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

  publishDue(); setInterval(() => { try { publishDue(); } catch (e) { console.error(e); } }, 60_000).unref?.();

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
    if (/\.(go|or|re)\.kr(\/|:|$)|korea\.kr/.test(e.link || '')) { p += 1.5; reasons.push({ tone: 'good', text: '공공기관' }); }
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
      const sc = dice(mine, c.grams || bigrams(c.title));
      if (sc >= 0.55 && (!dup || sc > dup.score)) dup = { id: c.id, title: c.title, review: c.review, score: +sc.toFixed(2) };
    }
    if (dup) reasons.push({ tone: 'bad', text: dup.review === 'approved' ? '게시된 것과 비슷' : '다른 후보와 비슷' });
    const why = e.review === 'pending' && e.auto_note && e.auto_note[0] !== '{' ? e.auto_note : null; if (why) reasons.push({ tone: 'plain', text: why });
    return { ...e, auto_note: undefined, group: e.review === 'pending' ? groupOf(e) : null, found_urls: urls, priority: +p.toFixed(1), reasons, missing, dup, d_left: d, age_h: Math.round(ageH),
      conditions: e.conditions ? e.conditions.split(',') : [] };
  }
}

/** 운영자 화면은 고객 서버와 다른 포트에서 연다. 기본은 이 컴퓨터에서만 들어올 수 있다(ADMIN_HOST=127.0.0.1) */
const PORT = +(process.env.PORT || 5173), ADMIN_PORT = +(process.env.ADMIN_PORT ?? PORT + 1), ADMIN_HOST = process.env.ADMIN_HOST || '127.0.0.1';
export function startAdmin(handler) { if (!ADMIN_PORT) return; const s = createServer(handler); s.on('error', e => console.error(`운영자 화면을 열지 못했어요 (포트 ${ADMIN_PORT}): ${e.message}`)); s.listen(ADMIN_PORT, ADMIN_HOST, () => console.log(`짠픽 운영자 화면 → http://localhost:${ADMIN_PORT}`)); }
/** 고객 서버에서 옛 주소(/admin.html)를 열었을 때: 이 컴퓨터에서 연 사람에게만 새 주소를 알려 준다 */
export const movedAdmin = (req, url) => ADMIN_PORT && isLocal(req) && url.pathname === '/admin.html' ? `http://localhost:${ADMIN_PORT}/${url.search}` : null;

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
