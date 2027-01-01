// 이벤트 API: 찾기(필터·정렬·문장) · 응모함(관심→응모→결과) · 방문 시간 기록 · 제보 자동 채우기 · 정정 · 알림함
import { randomBytes } from '../shim/crypto.js';
import { db } from './db.js';
import { classify, parsePhrase, PLATFORMS, ACTIONS, PRIZES, TIME_BUCKETS, SORTS, CONDITIONS } from './taxonomy.js';
import { extractEvent, analyzeLines } from './crawler/extract.js';
import { cleanLink } from './crawler/watch.js';
import { matcher } from './search.js';

export const STAGES = ['saved', 'entered', 'won', 'lost'];
export const FIX_FIELDS = { deadline: '마감일', announce_date: '발표일', winners: '당첨 인원', benefit: '경품', announce_url: '당첨 발표 주소', ended: '이미 끝났어요', duplicate: '같은 이벤트가 또 있어요', other: '기타' };
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const addDays = (d, n) => new Date(Date.parse(d) + n * 86400000).toISOString().slice(0, 10);
const list = v => String(v || '').split(',').map(s => s.trim()).filter(Boolean);
const METHOD = ['추첨', '선착순', '전원'];
// 올린 사람이 이득을 보는 초대·추천인 링크. 흔한 추적값(ref 하나만 있는 것)은 막지 않는다
const INVITE = /[?&#](recommend(er)?(_?(code|id))?|invit(e|er|ation)(_?(code|id))?|refer(ral|rer)?_?(code|id)|friend_?(code|id))=/i;

/** 제목이 얼마나 비슷한가 (두 글자씩 잘라 겹치는 비율 0~1) */
export function likeness(a, b) {
  const g = s => { const t = String(s).toLowerCase().replace(/\[[^\]]*\]|이벤트|[^0-9a-z가-힣]/g, ''); return new Set([...t].slice(1).map((c, i) => t[i] + c)); };
  const A = g(a), B = g(b); if (A.size < 3 || B.size < 3) return 0;
  return 2 * [...A].filter(x => B.has(x)).length / (A.size + B.size);
}
export function registerEvents({ route, need, str, currentUser, requireUser, today, POINTS }) {
  // ── 조회 공통 ──
  const samplesByEvent = () => {
    const m = new Map();
    for (const r of db.prepare('SELECT event_id, sec FROM event_visits WHERE sec IS NOT NULL').all()) (m.get(r.event_id) || m.set(r.event_id, []).get(r.event_id)).push(r.sec);
    return m;
  };
  // 단서를 어디서 얻었는지(카페, 앱 등)는 운영자만 본다. 출처 표시가 조건인 공개 목록만 앱에 알린다
  const SELECT = `SELECT e.id, e.kind, CASE WHEN e.source = 'openlist' THEN e.source END source, CASE WHEN e.source = 'youtube' THEN e.raw_title END video_title, e.title, e.host, e.benefit, e.method, e.deadline, e.announce_date, e.announce_url, e.winners, e.summary, e.link,
      e.conditions, e.review, e.hidden, e.pinned, e.auto, e.created_by, e.posted_at, e.reviewed_at, u.nickname AS reporter,
      ee.status AS my_status, ee.memo AS my_memo, ee.remind AS my_remind, ee.prize_name, ee.prize_value, ee.received, ee.claim_by, ee.use_by, ee.used, ee.updated_at AS my_updated,
      (SELECT COUNT(*) FROM event_entries x WHERE x.event_id = e.id AND x.status IN ('entered','won','lost')) AS entry_count,
      (SELECT COUNT(*) FROM event_entries x WHERE x.event_id = e.id) AS save_count,
      (SELECT COUNT(*) FROM event_visits v WHERE v.event_id = e.id AND date(v.opened_at, '+9 hours') = ?) AS today_visits
    FROM events e LEFT JOIN event_entries ee ON ee.event_id = e.id AND ee.user_id = ? LEFT JOIN users u ON u.id = e.created_by`;
  const shape = (e, samples, t) => {
    const c = classify(e, samples.get(e.id) || []);
    return { ...e, ...c, review: ['draft', 'scheduled'].includes(e.review) ? 'pending' : e.review, created_by: undefined, is_mine: undefined, conditions: list(e.conditions), stage: stageOf(e, t), is_new: !!e.reviewed_at && kst(e.reviewed_at) === t };
  };
  const kst = iso => new Date(Date.parse(iso.includes('T') ? iso : iso.replace(' ', 'T') + 'Z') + 9 * 3600_000).toISOString().slice(0, 10);

  /** 응모함 분류는 날짜로 자동 판단한다: 사용자는 '관심'과 '응모했어요'와 '결과'만 누르면 된다 */
  function stageOf(e, t) {
    if (!e.my_status) return null;
    if (e.my_status === 'won') return 'won';
    if (e.my_status === 'lost') return 'done';
    const closed = e.deadline && e.deadline < t;
    if (e.my_status === 'saved') return closed || e.review !== 'approved' ? 'missed' : 'todo';
    // 발표일이 지났거나, 발표일을 모르는데 마감 뒤 2주가 지났으면 결과를 확인할 때
    if (e.announce_date ? e.announce_date <= t : closed && addDays(e.deadline, 14) <= t) return 'check';
    return 'waiting';
  }

  const live = (uid, t) => {
    const samples = samplesByEvent();
    return db.prepare(`${SELECT} WHERE e.hidden = 0 AND (e.review = 'approved' OR (e.created_by = ? AND e.review IN ('pending','draft','scheduled')))`).all(t, uid, uid).map(e => shape(e, samples, t));
  };

  // ── 필터 ── 같은 항목 안은 "또는", 항목끼리는 "그리고"
  const DIMS = {
    platform: (e, v) => v.includes(e.platform), not_platform: (e, v) => !v.includes(e.platform),
    action: (e, v) => e.actions.some(a => v.includes(a)), not_action: (e, v) => !e.actions.some(a => v.includes(a)),
    prize: (e, v) => e.prizes.some(p => v.includes(p)), time: (e, v) => v.includes(e.time_bucket),
    method: (e, v) => v.includes(e.method),
    winners: (e, v) => e.method === '전원' || (e.winners || 0) >= +v[0],
    nobuy: e => !e.needs_buy,
    // SNS 계정이 없어도 되는 것: 참여하는 곳도, 해야 하는 일도 SNS가 아니어야 한다
    nosns: e => ['web', 'form', 'app'].includes(e.platform) && !e.actions.some(a => ['팔로우', '친구 태그', '공유'].includes(a)),
    due: (e, v, t) => !!e.deadline && e.deadline >= t && e.deadline <= (v[0] === 'today' ? t : v[0] === 'week' ? addDays(t, 7) : addDays(t, 3)),
    announce: (e, v, t) => e.announce_date === (v[0] === 'today' ? t : v[0]),
    fresh: e => e.is_new, kind: (e, v) => v.includes(e.kind),
  };
  const SORTERS = {
    pick: (a, b) => b.score.total - a.score.total || (a.deadline || '9').localeCompare(b.deadline || '9'),
    closing: (a, b) => (a.deadline || '9').localeCompare(b.deadline || '9') || b.score.total - a.score.total,
    quick: (a, b) => (a.sec ?? 1e9) - (b.sec ?? 1e9) || b.score.total - a.score.total,
    winners: (a, b) => (b.method === '전원') - (a.method === '전원') || (b.winners || 0) - (a.winners || 0),
    announce: (a, b) => (a.announce_date || '9').localeCompare(b.announce_date || '9'),
    new: (a, b) => (b.reviewed_at || b.posted_at || '').localeCompare(a.reviewed_at || a.posted_at || ''),
  };

  route('GET', '/api/events', ({ req, query }) => {
    const u = currentUser(req); const t = today();
    const hit = matcher(String(query.q || '').slice(0, 80)); const nameOf = Object.fromEntries(PLATFORMS);
    const blocked = u ? db.prepare('SELECT keyword FROM blocked_words WHERE user_id = ?').all(u.id).map(r => r.keyword.toLowerCase()) : [];
    const hide = list(query.hide);
    const base = live(u?.id ?? -1, t).filter(e => (!e.deadline || e.deadline >= t || query.ended === '1')
      && hit(`${e.title} | ${e.host || ''} | ${e.benefit || ''} | ${nameOf[e.platform]} | ${e.actions.join(' | ')}`)
      && !blocked.some(w => `${e.title} ${e.host || ''} ${e.benefit || ''}`.toLowerCase().includes(w)));
    const active = Object.keys(DIMS).filter(k => query[k]).map(k => [k, list(query[k])]);
    const pass = (e, skip) => active.every(([k, v]) => k === skip || DIMS[k](e, v, t));
    const doneHidden = e => (hide.includes('entered') && ['waiting', 'check', 'won', 'done'].includes(e.stage)) || (hide.includes('saved') && e.stage === 'todo');
    const matched = base.filter(e => pass(e));
    const shown = matched.filter(e => !doneHidden(e)).sort(SORTERS[query.sort] || SORTERS.pick);
    // 필터 화면에 "이걸 고르면 몇 개"를 보여주기 위한 개수 (그 항목만 빼고 나머지 조건을 적용)
    const count = (dim, get) => { const c = {}; for (const e of base) if (pass(e, dim) && !doneHidden(e)) for (const k of [].concat(get(e) ?? [])) c[k] = (c[k] || 0) + 1; return c; };
    const page = Math.max(1, +query.page || 1); const size = 30;
    return {
      today: t, total: shown.length, hidden_done: matched.length - shown.length, blocked: blocked.length,
      items: shown.slice((page - 1) * size, page * size), page, has_more: shown.length > page * size,
      facets: { platform: count('platform', e => e.platform), action: count('action', e => e.actions), prize: count('prize', e => e.prizes), time: count('time', e => e.time_bucket), method: count('method', e => e.method) },
    };
  });

  const metaOf = () => ({
    platforms: PLATFORMS.map(([key, label]) => ({ key, label })), actions: ACTIONS.map(([key, , , ]) => ({ key, label: key })),
    prizes: PRIZES.map(([key, label]) => ({ key, label })), times: TIME_BUCKETS.map(([key, label]) => ({ key, label })),
    methods: METHOD.map(k => ({ key: k, label: k === '전원' ? '전원 증정' : k })), sorts: SORTS.map(([key, label]) => ({ key, label })), fix_fields: FIX_FIELDS,
  });
  route('GET', '/api/events/meta', metaOf);

  // 오늘 현황: 새로 올라온 · 오늘 마감 · 오늘 발표
  route('GET', '/api/events/board', ({ req }) => {
    const u = currentUser(req); const t = today();
    const all = live(u?.id ?? -1, t).filter(e => e.review === 'approved' && e.kind === 'event');
    const open = all.filter(e => !e.deadline || e.deadline >= t);
    const mine = all.filter(e => e.stage);
    return { today: t, open: open.length, fresh: open.filter(e => e.is_new).length, closing: open.filter(e => e.deadline === t).length, announce: all.filter(e => e.announce_date === t).length,
      pinned: open.filter(e => e.pinned && !['waiting', 'check', 'won', 'done'].includes(e.stage)).slice(0, 3),
      quick: open.filter(e => !e.my_status && !e.needs_buy && (e.sec == null || e.sec <= 180)).sort(SORTERS.pick).slice(0, 5),
      closing_soon: open.filter(e => !['waiting', 'check', 'won', 'done'].includes(e.stage) && e.deadline && e.deadline <= addDays(t, 2)).sort(SORTERS.closing).slice(0, 5),
      check: mine.filter(e => e.stage === 'check').length, todo: mine.filter(e => e.stage === 'todo').length };
  });

  route('GET', '/api/events/phrase', ({ query }) => parsePhrase(str(query.q, 80, '찾을 말')));

  // ── 내 필터 ──
  const savedFilters = uid => db.prepare('SELECT id, name, query FROM saved_filters WHERE user_id = ? ORDER BY id').all(uid);
  route('GET', '/api/me/filters', ({ req }) => ({ items: savedFilters(requireUser(req).id) }));
  route('POST', '/api/me/filters', ({ req, body }) => {
    const u = requireUser(req); const name = str(body.name, 20, '필터 이름');
    const src = new URLSearchParams(String(body.query || '').slice(0, 600)); const keep = new URLSearchParams();
    for (const [k, v] of src) if ((DIMS[k] || ['sort', 'hide'].includes(k)) && v) keep.set(k, v);
    need([...keep].length, 400, '먼저 조건을 하나 이상 골라 주세요');
    need(savedFilters(u.id).length < 10, 400, '필터는 10개까지 저장할 수 있어요');
    const r = db.prepare('INSERT INTO saved_filters (user_id, name, query) VALUES (?,?,?)').run(u.id, name, keep.toString());
    return { id: Number(r.lastInsertRowid) };
  });
  route('DELETE', '/api/me/filters/:id', ({ req, params }) => { db.prepare('DELETE FROM saved_filters WHERE id = ? AND user_id = ?').run(+params.id, requireUser(req).id); return { ok: true }; });
  route('GET', '/api/me/blocked', ({ req }) => ({ items: db.prepare('SELECT keyword FROM blocked_words WHERE user_id = ?').all(requireUser(req).id).map(r => r.keyword) }));
  route('POST', '/api/me/blocked', ({ req, body }) => {
    const u = requireUser(req); const w = str(body.keyword, 20, '단어'); need(w.length >= 2, 400, '두 글자 이상 적어 주세요');
    need(db.prepare('SELECT COUNT(*) c FROM blocked_words WHERE user_id = ?').get(u.id).c < 20, 400, '20개까지 숨길 수 있어요');
    db.prepare('INSERT OR IGNORE INTO blocked_words (user_id, keyword) VALUES (?,?)').run(u.id, w); return { ok: true };
  });
  route('DELETE', '/api/me/blocked/:kw', ({ req, params }) => { db.prepare('DELETE FROM blocked_words WHERE user_id = ? AND keyword = ?').run(requireUser(req).id, decodeURIComponent(params.kw)); return { ok: true }; });

  // ── 응모함 ──
  route('GET', '/api/box', ({ req }) => {
    const u = requireUser(req); const t = today(); const samples = samplesByEvent();
    // 게시가 내려간 이벤트도 담아 둔 사람에게는 남긴다
    const items = db.prepare(`${SELECT} WHERE ee.status IS NOT NULL ORDER BY ee.updated_at DESC`).all(t, u.id).map(e => ({ ...shape(e, samples, t), removed: e.review !== 'approved' || !!e.hidden }));
    const by = s => items.filter(e => e.stage === s);
    const near = (a, b, k) => (a[k] || '9').localeCompare(b[k] || '9');
    const due = e => (!e.received && e.claim_by) || (!e.used && e.use_by) || '9', won = by('won').sort((a, b) => due(a).localeCompare(due(b)));
    return {
      today: t,
      groups: { todo: by('todo').sort((a, b) => near(a, b, 'deadline')), waiting: by('waiting').sort((a, b) => near(a, b, 'announce_date')), check: by('check').sort((a, b) => near(a, b, 'announce_date')), won, done: [...by('done'), ...by('missed')] },
      announce: { today: items.filter(e => e.my_status === 'entered' && e.announce_date === t).length, tomorrow: items.filter(e => e.my_status === 'entered' && e.announce_date === addDays(t, 1)).length, week: items.filter(e => e.my_status === 'entered' && e.announce_date > t && e.announce_date <= addDays(t, 7)).length, unknown: items.filter(e => e.stage === 'waiting' && !e.announce_date).length },
      totals: { entered: items.filter(e => e.my_status !== 'saved').length, won: won.length, value: won.reduce((s, e) => s + (e.prize_value || 0), 0), unreceived: won.filter(e => !e.received).length },
    };
  });

  route('POST', '/api/events/:id/entry', ({ req, params, body }) => {
    const u = requireUser(req); const id = +params.id;
    const e = db.prepare('SELECT id, deadline, announce_date FROM events WHERE id = ?').get(id);
    need(e, 404, '이벤트가 없어요');
    const cur = db.prepare('SELECT * FROM event_entries WHERE user_id = ? AND event_id = ?').get(u.id, id);
    if ('status' in body && !body.status) { db.prepare('DELETE FROM event_entries WHERE user_id = ? AND event_id = ?').run(u.id, id); return { status: null, previous: cur?.status || null }; }
    const status = body.status ?? cur?.status ?? 'saved'; // 메모나 알림만 남겨도 관심에 담는다
    need(STAGES.includes(status), 400, '상태값 오류');
    const pick = (k, f) => k in body ? f(body[k]) : cur?.[k] ?? null;
    const memo = pick('memo', v => String(v || '').trim().slice(0, 200) || null);
    const remind = pick('remind', v => list(v).filter(x => ['deadline', 'announce'].includes(x)).join(',') || null);
    const value = pick('prize_value', v => v === '' || v == null ? null : Math.round(+v));
    need(value == null || (Number.isFinite(value) && value >= 0 && value <= 1e8), 400, '금액은 0원에서 1억원 사이로 적어 주세요');
    const by = (k, name) => pick(k, v => { need(!v || DATE.test(v), 400, `${name} 날짜를 다시 골라 주세요`); return v || null; });
    db.prepare(`INSERT INTO event_entries (user_id, event_id, status, memo, remind, prize_name, prize_value, received, result_at, claim_by, use_by, used) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(user_id, event_id) DO UPDATE SET status=excluded.status, memo=excluded.memo, remind=excluded.remind, prize_name=excluded.prize_name,
        prize_value=excluded.prize_value, received=excluded.received, result_at=excluded.result_at, claim_by=excluded.claim_by, use_by=excluded.use_by, used=excluded.used, updated_at=datetime('now')`)
      .run(u.id, id, status, memo, remind, pick('prize_name', v => String(v || '').trim().slice(0, 40) || null), value, pick('received', v => v ? 1 : 0) ?? 0,
        status === 'won' ? (cur?.status === 'won' && cur.result_at) || today() : null, by('claim_by', '받는 기한'), by('use_by', '쓰는 기한'), pick('used', v => v ? 1 : 0) ?? 0);
    return { status, previous: cur?.status || null, ask_remind: status === 'entered' && !!e.announce_date && !list(remind).includes('announce') };
  });

  route('POST', '/api/box/bulk', ({ req, body }) => {
    const u = requireUser(req); const ids = (Array.isArray(body.ids) ? body.ids : []).map(Number).filter(Number.isInteger).slice(0, 200);
    need(ids.length, 400, '항목을 골라 주세요'); need(body.status === null || STAGES.includes(body.status), 400, '상태값 오류');
    const st = body.status === null ? db.prepare('DELETE FROM event_entries WHERE user_id = ? AND event_id = ?')
      : db.prepare(`UPDATE event_entries SET status = '${body.status}', result_at = ${body.status === 'won' ? `COALESCE(result_at, '${today()}')` : 'NULL'}, updated_at = datetime('now') WHERE user_id = ? AND event_id = ?`);
    let n = 0; for (const id of ids) n += Number(st.run(u.id, id).changes);
    return { changed: n };
  });

  // ── 원본에 다녀온 기록 → "오늘 N명이 보러 갔어요"와 실제 걸린 시간 ──
  route('POST', '/api/events/:id/visit', ({ req, params }) => {
    const u = currentUser(req); need(db.prepare(`SELECT 1 FROM events WHERE id = ? AND review = 'approved'`).get(+params.id), 404, '이벤트가 없어요');
    if (!u) return { visit: null }; // 로그인하지 않으면 중복을 가려낼 수 없어 세지 않는다
    const same = db.prepare(`SELECT id FROM event_visits WHERE user_id = ? AND event_id = ? AND date(opened_at,'+9 hours') = ?`).get(u.id, +params.id, today());
    if (same) { db.prepare(`UPDATE event_visits SET opened_at = ? WHERE id = ? AND sec IS NULL`).run(new Date().toISOString(), same.id); return { visit: same.id }; }
    return { visit: Number(db.prepare('INSERT INTO event_visits (event_id, user_id, opened_at) VALUES (?,?,?)').run(+params.id, u.id, new Date().toISOString()).lastInsertRowid) };
  });
  route('POST', '/api/visits/:id/done', ({ req, params, body }) => {
    const u = requireUser(req); const sec = Math.round(+body.sec);
    if (!(sec >= 5 && sec <= 1800)) return { recorded: false }; // 바로 돌아왔거나 켜 둔 채 잊은 기록은 뺀다
    const r = db.prepare('UPDATE event_visits SET sec = ? WHERE id = ? AND user_id = ? AND sec IS NULL').run(sec, +params.id, u.id);
    return { recorded: !!r.changes };
  });

  // ── 상세 ──
  route('GET', '/api/events/:id', ({ req, params }) => {
    const u = currentUser(req); const uid = u?.id ?? -1; const t = today(); const id = +params.id;
    const row = db.prepare(`${SELECT} WHERE e.id = ? AND ((e.review = 'approved' AND e.hidden = 0) OR e.created_by = ? OR ee.status IS NOT NULL)`).get(t, uid, id, uid);
    need(row, 404, '이벤트를 찾을 수 없어요');
    const e = shape(row, samplesByEvent(), t);
    const similar = live(uid, t).filter(x => x.id !== id && x.review === 'approved' && !x.my_status && (!x.deadline || x.deadline >= t))
      .map(x => ({ x, s: x.prizes.filter(p => e.prizes.includes(p)).length * 2 + x.actions.filter(a => e.actions.includes(a)).length })).filter(o => o.s > 0)
      .sort((a, b) => b.s - a.s || b.x.score.total - a.x.score.total).slice(0, 3).map(o => o.x);
    return { event: { ...e, removed: row.review === 'rejected' || !!row.hidden }, similar, today: t, my_fix: u ? db.prepare(`SELECT field FROM event_fixes WHERE event_id = ? AND user_id = ? AND status = 'open'`).all(id, u.id).map(r => r.field) : [] };
  });

  // ── 고칠 점 알리기 (운영자가 확인하면 반영하고 포인트 지급) ──
  route('POST', '/api/events/:id/fix', ({ req, params, body }) => {
    const u = requireUser(req); need(FIX_FIELDS[body.field], 400, '무엇이 다른지 골라 주세요');
    need(db.prepare(`SELECT 1 FROM events WHERE id = ? AND review = 'approved'`).get(+params.id), 404, '이벤트가 없어요');
    const value = String(body.value || '').trim().slice(0, 300);
    if (['deadline', 'announce_date'].includes(body.field)) need(DATE.test(value), 400, '날짜를 골라 주세요');
    if (body.field === 'announce_url') need(/^https?:\/\//.test(value), 400, 'http로 시작하는 주소를 넣어 주세요');
    if (['benefit', 'winners', 'other', 'duplicate'].includes(body.field)) need(value, 400, '바른 내용을 적어 주세요');
    need(db.prepare(`SELECT COUNT(*) c FROM event_fixes WHERE user_id = ? AND created_at > datetime('now','-1 day')`).get(u.id).c < 10, 429, '하루 10건까지 보낼 수 있어요');
    need(!db.prepare(`SELECT 1 FROM event_fixes WHERE event_id = ? AND user_id = ? AND field = ? AND status = 'open'`).get(+params.id, u.id, body.field), 409, '이미 보내 주셨어요. 확인하고 있어요');
    db.prepare('INSERT INTO event_fixes (event_id, user_id, field, value) VALUES (?,?,?,?)').run(+params.id, u.id, body.field, value || null);
    if (body.field === 'ended') db.prepare('UPDATE events SET hidden = 1 WHERE id = ? AND auto = 1').run(+params.id); // 사람이 보지 않고 올린 이벤트는 끝났다는 말이 오면 먼저 내리고 확인한다
    return { ok: true };
  });

  // ── 제보 ──
  const uses = new Map(); // 자동 채우기 하루 횟수 (서버를 다시 켜면 초기화)
  route('POST', '/api/events/extract', async ({ req, body }) => {
    const u = requireUser(req); const key = `${u.id}:${today()}`; const n = uses.get(key) || 0;
    need(n < 20, 429, '자동 채우기는 하루 20번까지예요. 직접 적어 주세요'); uses.set(key, n + 1);
    let r;
    if (body.text) {
      const lines = String(body.text).slice(0, 5000).split('\n').map(s => s.trim()).filter(s => s.length >= 2 && s.length <= 400);
      need(lines.length, 400, '공고 글을 붙여넣어 주세요');
      r = { fields: {}, evidence: {}, candidates: { deadline: [], winners: [] }, conditions: [], notes: [], ok: true };
      analyzeLines(r, lines, lines[0]); r.fields.title = lines[0].slice(0, 80);
    } else r = await extractEvent(str(body.url, 1000, '링크'));
    const link = cleanLink(r.final_url || body.url) || null;
    const dup = link && db.prepare(`SELECT id, title FROM events WHERE (link = ? OR link = ?) AND review = 'approved' LIMIT 1`).get(link, body.url || link);
    return { fields: r.fields, conditions: (r.conditions || []).map(c => c.name), notes: r.notes.map(x => x.text), manual: !!r.manual, link, dup: dup || null };
  });

  route('POST', '/api/events', ({ req, body }) => {
    const u = requireUser(req); const raw = str(body.link, 500, '링크');
    need(/^https?:\/\//.test(raw), 400, '링크는 http(s)로 시작해야 해요');
    const link = cleanLink(raw); need(link, 400, '링크 주소를 다시 확인해 주세요');
    need(!INVITE.test(link), 400, '초대·추천인 링크는 올릴 수 없어요. 코드를 뺀 공식 페이지 주소를 넣어 주세요');
    const date = (v, name) => { need(!v || DATE.test(v), 400, `${name} 형식이 올바르지 않아요`); return v || null; };
    const deadline = date(body.deadline, '마감일'), announce = date(body.announce_date, '발표일');
    const dup = db.prepare(`SELECT title FROM events WHERE (link IN (?,?) OR found_link IN (?,?)) AND review IN ('approved','pending','draft','scheduled') LIMIT 1`).get(link, raw, link, raw);
    need(!dup, 409, `이미 올라온 이벤트예요: ${dup?.title}`);
    // 주소는 달라도 같은 이벤트일 수 있다. 막지는 않고 한 번 되묻는다
    if (!body.sure) {
      const near = db.prepare(`SELECT title FROM events WHERE review IN ('approved','pending','draft','scheduled') AND kind = 'event' AND (deadline IS NULL OR deadline >= ?)`).all(today()).find(e => likeness(e.title, body.title || '') >= 0.7);
      need(!near, 409, `비슷한 이벤트가 이미 있어요: ${near?.title}`);
    }
    // 올라간 제보가 20건을 넘으면 하루 50건까지
    const good = db.prepare(`SELECT COUNT(*) c FROM events WHERE created_by = ? AND review = 'approved'`).get(u.id).c, limit = good >= 20 ? 50 : 10;
    need(db.prepare(`SELECT COUNT(*) c FROM events WHERE created_by = ? AND crawled_at > datetime('now','-1 day')`).get(u.id).c < limit, 429, `하루 제보는 ${limit}건까지예요`);
    const s = (v, n) => v ? String(v).trim().slice(0, n) || null : null;
    const r = db.prepare(`INSERT INTO events (kind, source, ext_id, title, host, benefit, method, deadline, announce_date, winners, conditions, summary, link, created_by, posted_at, found_link)
      VALUES ('event','user',?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(randomBytes(8).toString('hex'), str(body.title, 80, '제목'), s(body.host, 30), s(body.benefit, 40),
      ['추첨', '선착순', '전원', '기타'].includes(body.method) ? body.method : '기타', deadline, announce, Math.min(1e6, Math.max(0, parseInt(body.winners, 10) || 0)) || null,
      (Array.isArray(body.conditions) ? body.conditions : list(body.conditions)).filter(c => CONDITIONS.includes(c)).join(',') || null, s(body.summary, 200), link, u.id, new Date().toISOString(), link);
    return { id: Number(r.lastInsertRowid), review: 'pending' };
  });

  // ── 알림함 ── 볼 때 만들어 넣는다 (푸시는 아직 없음). key가 같으면 한 번만 생긴다
  const push = (uid, type, key, title, body, link) => db.prepare('INSERT OR IGNORE INTO notices (user_id, type, key, title, body, link) VALUES (?,?,?,?,?,?)').run(uid, type, key, title, body, link);
  const NOTICE_TYPES = { deadline: '마감 알림', announce: '발표 알림', keyword: '키워드 알림', care: '챙길 것', reward: '제보·포인트' }, hooks = [];
  const prefsOf = uid => { try { return { deadline: true, announce: true, keyword: true, care: true, reward: true, ...JSON.parse(db.prepare('SELECT notice_prefs FROM users WHERE id = ?').get(uid).notice_prefs || '{}') }; } catch { return { deadline: true, announce: true, keyword: true, care: true, reward: true }; } };
  function refreshNotices(u) {
    const t = today(); const p = prefsOf(u.id);
    for (const e of db.prepare(`SELECT e.id, e.title, e.deadline, e.announce_date, ee.status, ee.remind FROM event_entries ee JOIN events e ON e.id = ee.event_id WHERE ee.user_id = ? AND ee.remind IS NOT NULL AND e.review = 'approved'`).all(u.id)) {
      const r = list(e.remind);
      if (p.deadline && r.includes('deadline') && e.status === 'saved' && e.deadline >= t && e.deadline <= addDays(t, 1)) push(u.id, 'deadline', `dl:${e.id}:${e.deadline}:${e.deadline === t ? 0 : 1}`, e.deadline === t ? '오늘 마감돼요' : '내일 마감돼요', e.title, `#/event/${e.id}`);
      if (p.announce && r.includes('announce') && e.status === 'entered' && e.announce_date && e.announce_date <= t && e.announce_date >= addDays(t, -7)) push(u.id, 'announce', `an:${e.id}:${e.announce_date}`, '당첨자 발표일이에요', e.title, `#/event/${e.id}`);
    }
    for (const h of hooks) h(u, p, push);
    if (p.keyword) {
      const kws = db.prepare('SELECT keyword, created_at FROM keywords WHERE user_id = ?').all(u.id);
      if (kws.length) for (const e of db.prepare(`SELECT id, title, host, benefit, reviewed_at FROM events WHERE review = 'approved' AND hidden = 0 AND kind = 'event' AND reviewed_at > ? AND (deadline IS NULL OR deadline >= ?)`).all(new Date(Date.now() - 3 * 86400000).toISOString(), t)) {
        const text = `${e.title} | ${e.host || ''} | ${e.benefit || ''}`; const k = kws.find(k => matcher(k.keyword)(text) && (!k.created_at || Date.parse(e.reviewed_at) >= Date.parse(k.created_at.replace(' ', 'T') + 'Z')));
        if (k) push(u.id, 'keyword', `kw:${e.id}`, `'${k.keyword}' 새 이벤트`, e.title, `#/event/${e.id}`);
      }
    }
  }
  route('GET', '/api/notices', ({ req }) => {
    const u = requireUser(req); refreshNotices(u);
    const items = db.prepare('SELECT id, type, title, body, link, created_at, read_at FROM notices WHERE user_id = ? ORDER BY id DESC LIMIT 60').all(u.id);
    return { items, unread: items.filter(i => !i.read_at).length, types: NOTICE_TYPES, prefs: prefsOf(u.id) };
  });
  route('POST', '/api/notices/read', ({ req, body }) => {
    const u = requireUser(req); const now = new Date().toISOString();
    if (body.id) db.prepare('UPDATE notices SET read_at = ? WHERE id = ? AND user_id = ? AND read_at IS NULL').run(now, +body.id, u.id);
    else db.prepare('UPDATE notices SET read_at = ? WHERE user_id = ? AND read_at IS NULL').run(now, u.id);
    return { ok: true };
  });
  route('POST', '/api/me/notice-prefs', ({ req, body }) => {
    const u = requireUser(req); const p = prefsOf(u.id);
    for (const k of Object.keys(NOTICE_TYPES)) if (k in body) p[k] = !!body[k];
    db.prepare('UPDATE users SET notice_prefs = ? WHERE id = ?').run(JSON.stringify(p), u.id); return { prefs: p };
  });
  /** 운영자 미리보기: 아직 저장하지 않은 내용을 고객 화면이 받는 모양으로 만든다 */
  const preview = f => { const t = today(), e = shape({ id: 0, kind: 'event', source: null, hidden: 0, review: 'approved', reporter: null, my_status: null, my_memo: null, my_remind: null, entry_count: 0, save_count: 0, today_visits: 0, reviewed_at: new Date().toISOString(), posted_at: new Date().toISOString(), announce_url: null, ...f }, new Map(), t); return { event: { ...e, removed: false }, similar: [], today: t, my_fix: [] }; };
  return { push, preview, metaOf, refreshNotices, onNotice: f => hooks.push(f) };
}
