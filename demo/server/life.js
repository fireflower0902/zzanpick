// 챙길 것: 고정비 · 직접 만든 알림 · 경품 기한. 날짜가 있는 일을 한 줄로 세워 홈·달력·알림함이 같이 쓴다
import { db } from './db.js';
const DAY = /^\d{4}-\d{2}-\d{2}$/, add = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10), gap = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 864e5);
const lastDay = m => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).getUTCDate();
/** 31일에 내는 것은 30일까지 있는 달엔 30일로 본다 */
export const payOn = (month, d) => `${month}-${String(Math.min(d, lastDay(month))).padStart(2, '0')}`;
export const fixedOf = uid => db.prepare('SELECT id, name, amount, pay_day FROM fixed_costs WHERE user_id = ? ORDER BY pay_day, id').all(uid);
const months = (from, to) => { const o = []; for (let m = from.slice(0, 7); m <= to.slice(0, 7);) { o.push(m); const t = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 1)); m = t.toISOString().slice(0, 7); } return o; };
const BEFORE = [0, 1, 3, 7, 14];

/** from~to 사이의 일정. 이벤트 마감·발표는 응모함이 따로 보여 주므로 여기에 넣지 않는다 */
export function agenda(uid, from, to) {
  const out = [];
  for (const c of db.prepare('SELECT * FROM cares WHERE user_id = ? AND done_at IS NULL AND day BETWEEN ? AND ?').all(uid, from, to)) out.push({ kind: 'care', id: c.id, day: c.day, title: c.title, before: c.before.split(',').map(Number), link: '#/care' });
  for (const f of fixedOf(uid)) for (const m of months(from, to)) { const d = payOn(m, f.pay_day); if (d >= from && d <= to) out.push({ kind: 'fixed', id: f.id, day: d, title: f.name, amount: f.amount, before: [1], link: '#/spend/fixed' }); }
  for (const e of db.prepare(`SELECT ee.event_id id, COALESCE(ee.prize_name, e.benefit, e.title) name, ee.received, ee.used, ee.claim_by, ee.use_by FROM event_entries ee JOIN events e ON e.id = ee.event_id WHERE ee.user_id = ? AND ee.status = 'won'`).all(uid)) {
    if (e.claim_by && !e.received && e.claim_by >= from && e.claim_by <= to) out.push({ kind: 'claim', id: e.id, day: e.claim_by, title: e.name, before: [7, 1, 0], link: '#/box?g=won' });
    if (e.use_by && !e.used && e.use_by >= from && e.use_by <= to) out.push({ kind: 'use', id: e.id, day: e.use_by, title: e.name, before: [7, 1, 0], link: '#/box?g=won' });
  }
  return out.sort((a, b) => a.day.localeCompare(b.day));
}
const SAY = { care: n => n ? `${n}일 남았어요` : '오늘이에요', fixed: n => n ? '내일 돈이 빠져요' : '오늘 돈이 빠져요', claim: n => n ? `경품 받는 기한이 ${n}일 남았어요` : '경품 받는 마지막 날이에요', use: n => n ? `쓰는 기한이 ${n}일 남았어요` : '오늘까지 쓸 수 있어요' };

export function registerLife({ route, need, requireUser, currentUser, str, today, onNotice }) {
  // 알림함: 정한 날을 놓쳐도 다음에 열었을 때 한 번은 보이게, 지난 시점 가운데 가장 가까운 것을 넣는다
  onNotice((u, prefs, push) => {
    if (!prefs.care) return; const t = today();
    for (const a of agenda(u.id, t, add(t, 14))) { const left = gap(a.day, t), hit = a.before.filter(b => b >= left).sort((x, y) => x - y)[0]; if (hit == null) continue;
      push(u.id, 'care', `${a.kind}:${a.id}:${a.day}:${hit}`, SAY[a.kind](left), a.amount ? `${a.title} ${a.amount.toLocaleString('ko-KR')}원` : a.title, a.link); }
  });
  route('GET', '/api/agenda', ({ req, query }) => { const u = currentUser(req), t = today(); if (!u) return { today: t, items: [] }; const n = Math.min(400, Math.max(1, +query.days || 7)), from = DAY.test(query.from || '') ? query.from : t; return { today: t, items: agenda(u.id, from, add(from, n)) }; });

  // ── 직접 만든 챙김 알림 ──
  route('GET', '/api/cares', ({ req }) => { const u = requireUser(req); return { today: today(), items: db.prepare('SELECT id, title, day, before, done_at FROM cares WHERE user_id = ? AND (done_at IS NULL OR done_at > ?) ORDER BY done_at IS NOT NULL, day, id').all(u.id, add(today(), -30)) }; });
  route('POST', '/api/cares', ({ req, body }) => {
    const u = requireUser(req), t = today(), title = str(body.title, 40, '챙길 것'); need(DAY.test(body.day || '') && add(body.day, 0) === body.day, 400, '날짜를 골라 주세요'); need(body.day >= t && body.day <= add(t, 366 * 3), 400, '오늘부터 3년 안의 날짜로 정해 주세요');
    const before = [...new Set((Array.isArray(body.before) ? body.before : [0]).map(Number))].filter(n => BEFORE.includes(n)); need(before.length, 400, '언제 알릴지 하나는 골라 주세요');
    need(db.prepare('SELECT COUNT(*) c FROM cares WHERE user_id = ? AND done_at IS NULL').get(u.id).c < 50, 400, '챙길 것은 50개까지 둘 수 있어요');
    return { id: Number(db.prepare('INSERT INTO cares (user_id, title, day, before) VALUES (?,?,?,?)').run(u.id, title, body.day, before.sort((a, b) => b - a).join(',')).lastInsertRowid) };
  });
  route('POST', '/api/cares/:id', ({ req, params, body }) => { const u = requireUser(req); need(db.prepare('UPDATE cares SET done_at = ? WHERE id = ? AND user_id = ?').run(body.done ? today() : null, +params.id, u.id).changes, 404, '이미 지운 알림이에요'); return { done: !!body.done }; });
  route('DELETE', '/api/cares/:id', ({ req, params }) => { const u = requireUser(req); need(db.prepare('DELETE FROM cares WHERE id = ? AND user_id = ?').run(+params.id, u.id).changes, 404, '이미 지운 알림이에요'); return { ok: true }; });

  // ── 고정비 ── 날마다 적는 돈과 따로 둔다. 0원 날에 영향을 주지 않는다
  const fixBody = b => { const amount = Math.round(+b.amount), d = Math.round(+b.pay_day); need(amount > 0 && amount <= 100_000_000, 400, '금액을 적어 주세요'); need(d >= 1 && d <= 31, 400, '돈 나가는 날을 골라 주세요'); return [str(b.name, 20, '이름'), amount, d]; };
  route('GET', '/api/fixed', ({ req }) => { const u = requireUser(req), t = today(), items = fixedOf(u.id).map(f => { let next = payOn(t.slice(0, 7), f.pay_day); if (next < t) next = payOn(months(t, add(t, 31)).find(m => m > t.slice(0, 7)) || t.slice(0, 7), f.pay_day); return { ...f, next, left: gap(next, t) }; }); return { today: t, items: items.sort((a, b) => a.left - b.left), total: items.reduce((s, f) => s + f.amount, 0) }; });
  route('POST', '/api/fixed', ({ req, body }) => { const u = requireUser(req), v = fixBody(body); need(fixedOf(u.id).length < 40, 400, '고정비는 40개까지 둘 수 있어요'); return { id: Number(db.prepare('INSERT INTO fixed_costs (user_id, name, amount, pay_day) VALUES (?,?,?,?)').run(u.id, ...v).lastInsertRowid) }; });
  route('POST', '/api/fixed/:id', ({ req, params, body }) => { const u = requireUser(req), v = fixBody(body); need(db.prepare('UPDATE fixed_costs SET name = ?, amount = ?, pay_day = ? WHERE id = ? AND user_id = ?').run(...v, +params.id, u.id).changes, 404, '이미 지운 고정비예요'); return { ok: true }; });
  route('DELETE', '/api/fixed/:id', ({ req, params }) => { const u = requireUser(req); need(db.prepare('DELETE FROM fixed_costs WHERE id = ? AND user_id = ?').run(+params.id, u.id).changes, 404, '이미 지운 고정비예요'); return { ok: true }; });
}
