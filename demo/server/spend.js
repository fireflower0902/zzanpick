// 무지출·저지출: 하루 기록 · 이어가기 · 챌린지 · 짠소리(사도 돼요? 투표와 인증)
import { db, prep } from './db.js';
import { fixedOf } from './life.js';

export const SPEND_CATS = ['식비', '배달', '카페', '편의점', '교통', '쇼핑', '생활', '기타'];
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const add = (d, n) => new Date(Date.parse(d) + n * 86400000).toISOString().slice(0, 10);
const gap = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 86400000);

// 챌린지 규칙. 모두 참여한 날부터 세고, 기록하지 않은 날은 세지 않는다
export const CHALLENGES = [
  { key: 'zero3', name: '일주일에 세 번 0원', days: 7, goal: 3, unit: '일', kind: 'zero', desc: '7일 안에 한 푼도 안 쓴 날을 3일 만들어요', level: '첫 도전' },
  { key: 'nodeli', name: '배달 앱 일주일 끊기', days: 7, goal: 7, unit: '일', kind: 'without', cat: '배달', desc: '7일 내내 기록하고, 배달 지출이 없으면 성공', level: '보통' },
  { key: 'nocafe', name: '커피는 집에서', days: 7, goal: 7, unit: '일', kind: 'without', cat: '카페', desc: '7일 내내 기록하고, 카페 지출이 없으면 성공', level: '보통' },
  { key: 'week5', name: '5만원으로 일주일', days: 7, goal: 7, unit: '일', kind: 'budget', max: 50000, desc: '7일 내내 기록하고, 모두 더해 5만원을 넘지 않으면 성공', level: '짠함' },
  { key: 'zero10', name: '한 달에 열흘 0원', days: 30, goal: 10, unit: '일', kind: 'zero', desc: '30일 안에 한 푼도 안 쓴 날을 10일 만들어요', level: '왕소금' },
];

/** 날짜별 합계. 기록이 있는 날만 들어 있다 */
function daysOf(uid, from, to) {
  const out = {};
  for (const r of db.prepare('SELECT day, SUM(amount) t, GROUP_CONCAT(DISTINCT category) c FROM spend_logs WHERE user_id = ? AND day BETWEEN ? AND ? GROUP BY day').all(uid, from, to)) out[r.day] = { total: r.t, cats: r.c.split(',') };
  for (const r of db.prepare('SELECT day FROM spend_zero WHERE user_id = ? AND day BETWEEN ? AND ?').all(uid, from, to)) out[r.day] ||= { total: 0, zero: true, cats: [] };
  return out;
}
export function progress(ch, days, start, today) {
  const end = add(start, ch.days - 1); const left = Math.max(0, gap(end, today)); let n = 0, spent = 0, broke = null;
  for (let d = start; d <= end && d <= today; d = add(d, 1)) {
    const x = days[d]; if (!x) continue; spent += x.total;
    if (ch.kind === 'zero') { if (x.total === 0) n++; } else { n++; if (ch.kind === 'without' && x.cats.includes(ch.cat)) broke = broke || d; }
  }
  if (ch.kind === 'budget' && spent > ch.max) broke = today;
  const over = today > end; const ok = !broke && n >= ch.goal && (ch.kind === 'zero' || over || (today === end && n >= ch.goal));
  return { n, spent, end, left, state: ok ? 'ok' : broke || (over && n < ch.goal) || (ch.kind !== 'zero' && n + left < ch.goal - (days[today] ? 0 : 1)) ? 'fail' : 'run', broke };
}

/** 한 달 예산에서 오늘 쓸 수 있는 돈: 남은 예산을 오늘까지 넣어 남은 날로 똑같이 나눈다 (100원 아래는 버린다) */
export function pace(budget, before, todaySpent, t) {
  const n = new Date(Date.UTC(+t.slice(0, 4), +t.slice(5, 7), 0)).getUTCDate(), days = n - +t.slice(8) + 1, share = Math.max(0, Math.floor((budget - before) / days / 100) * 100);
  return { budget, left: budget - before - todaySpent, days, share, today: share - todaySpent };
}

export function registerSpend({ route, need, currentUser, requireUser, addPoints, str, today }) {
  const goalOf = uid => db.prepare('SELECT daily_goal g FROM users WHERE id = ?').get(uid).g;
  function streaks(uid) {
    const t = today(), g = goalOf(uid), d = daysOf(uid, add(t, -365), t); const good = x => x && x.total <= g;
    let cur = 0; for (let i = good(d[t]) ? 0 : d[t] ? 999 : -1; good(d[add(t, i)]); i--) cur++;
    let best = 0, run = 0; for (let x = add(t, -365); x <= t; x = add(x, 1)) { run = good(d[x]) ? run + 1 : 0; best = Math.max(best, run); }
    return { cur, best };
  }
  const held = uid => db.prepare(`SELECT COALESCE(SUM(price),0) s, COUNT(*) c FROM posts WHERE user_id = ? AND board = 'ask' AND result = 'held'`).get(uid);

  route('GET', '/api/spend', ({ req, query }) => {
    const u = currentUser(req), t = today(); const month = /^\d{4}-\d{2}$/.test(query.month || '') ? query.month : t.slice(0, 7);
    if (!u) return { today: t, month, goal: 10000, cats: SPEND_CATS, days: {}, logs: [], stats: null, budget: null, fixed: { n: 0, total: 0 }, often: [], missed: [] };
    const from = month + '-01', to = month + '-31', days = daysOf(u.id, from, to), g = goalOf(u.id), v = Object.values(days), h = held(u.id), s = streaks(u.id);
    const logs = db.prepare('SELECT id, day, amount, category, memo, place_id, saved FROM spend_logs WHERE user_id = ? AND day BETWEEN ? AND ? ORDER BY day DESC, id DESC').all(u.id, from, to);
    const cat = {}; for (const l of logs) cat[l.category] = (cat[l.category] || 0) + l.amount;
    // 지난달과 견주기: 이번 달이면 지난달 같은 날짜까지, 지난 달이면 그 전달 전체
    const pm = add(from, -1).slice(0, 7), cut = month === t.slice(0, 7) ? pm + t.slice(7) : pm + '-31', pv = db.prepare('SELECT COUNT(*) n, SUM(CASE WHEN day <= ? THEN amount ELSE 0 END) s FROM spend_logs WHERE user_id = ? AND day BETWEEN ? AND ?').get(cut, u.id, pm + '-01', pm + '-31');
    const f = fixedOf(u.id), B = db.prepare('SELECT month_budget b FROM users WHERE id = ?').get(u.id).b, sum = logs.reduce((a, l) => a + l.amount, 0), td = days[t]?.total || 0;
    // 자주 적는 것: 석 달 안에 같은 이름으로 적은 것. 값은 가장 최근에 적은 것을 쓴다
    const often = db.prepare(`SELECT memo, category, amount, n FROM (SELECT memo, category, amount, COUNT(*) OVER (PARTITION BY memo, category) n, ROW_NUMBER() OVER (PARTITION BY memo, category ORDER BY day DESC, id DESC) r FROM spend_logs WHERE user_id = ? AND memo IS NOT NULL AND place_id IS NULL AND day > ?) WHERE r = 1 ORDER BY n DESC, memo LIMIT 8`).all(u.id, add(t, -90));
    // 빠뜨린 날: 처음 적은 날 뒤로, 오늘 앞 사흘 가운데 아무것도 없는 날
    const first = db.prepare('SELECT MIN(day) d FROM (SELECT MIN(day) day FROM spend_logs WHERE user_id = $u UNION ALL SELECT MIN(day) FROM spend_zero WHERE user_id = $u)').get({ $u: u.id }).d, near = daysOf(u.id, add(t, -3), t), missed = first ? [-1, -2, -3].map(i => add(t, i)).filter(d => d > first && !near[d]) : [];
    return { today: t, month, often, missed, goal: g, budget: B == null ? null : month === t.slice(0, 7) ? pace(B, sum - td, td, t) : { budget: B, left: B - sum }, prev: pv.n ? { month: pm, spent: pv.s || 0 } : null, fixed: { n: f.length, total: f.reduce((a, x) => a + x.amount, 0) }, cats: SPEND_CATS, days, logs, by_cat: Object.entries(cat).sort((a, b) => b[1] - a[1]),
      stats: { zero: v.filter(x => x.total === 0).length, low: v.filter(x => x.total > 0 && x.total <= g).length, over: v.filter(x => x.total > g).length, total: v.reduce((a, x) => a + x.total, 0), streak: s.cur, best: s.best, held: h.s, held_n: h.c } };
  });
  const okDay = d => { const t = today(); const x = d || t; need(DAY.test(x) && x <= t && x >= add(t, -31), 400, '오늘부터 한 달 전까지만 적을 수 있어요'); return x; };
  const okItem = b => { const amount = Math.round(+b?.amount); need(Number.isFinite(amount) && amount > 0 && amount <= 100_000_000, 400, '쓴 돈을 적어 주세요'); need(SPEND_CATS.includes(b.category), 400, '어디에 썼는지 골라 주세요'); return [amount, b.category, b.memo ? String(b.memo).trim().slice(0, 40) || null : null]; };
  const room = (uid, day, n) => need(db.prepare('SELECT COUNT(*) c FROM spend_logs WHERE user_id = ? AND day = ?').get(uid, day).c + n <= 50, 400, '하루에 50건까지 적을 수 있어요');
  const dayTotal = (uid, day) => ({ day, total: db.prepare('SELECT COALESCE(SUM(amount), 0) s FROM spend_logs WHERE user_id = ? AND day = ?').get(uid, day).s, goal: goalOf(uid) });
  const unzero = (uid, day) => db.prepare('DELETE FROM spend_zero WHERE user_id = ? AND day = ?').run(uid, day);
  // 한 건이면 { amount, category, memo }, 여러 건이면 { items: [...] }. 여러 건은 하나라도 틀리면 아무것도 적지 않는다
  route('POST', '/api/spend', ({ req, body }) => {
    const u = requireUser(req), day = okDay(body.day), many = Array.isArray(body.items); need(!many || (body.items.length && body.items.length <= 20), 400, '한 번에 20건까지 적을 수 있어요');
    const rows = (many ? body.items : [body]).map(okItem); room(u.id, day, rows.length); unzero(u.id, day);
    const ins = db.prepare('INSERT INTO spend_logs (user_id, day, amount, category, memo) VALUES (?,?,?,?,?)'), ids = rows.map(r => Number(ins.run(u.id, day, ...r).lastInsertRowid));
    return { id: ids[0], ids, ...dayTotal(u.id, day) };
  });
  const trash = new Map(); // 되돌리기용: 사람마다 마지막에 지운 것 하나를 10분 동안 갖고 있는다
  route('DELETE', '/api/spend/:id', ({ req, params }) => { const u = requireUser(req), x = db.prepare('SELECT * FROM spend_logs WHERE id = ? AND user_id = ?').get(+params.id, u.id); need(x, 404, '이미 지운 기록이에요'); db.prepare('DELETE FROM spend_logs WHERE id = ?').run(x.id); trash.set(u.id, { x, at: Date.now() }); for (const [k, v] of trash) if (v.at < Date.now() - 600_000) trash.delete(k); return { ok: true, ...dayTotal(u.id, x.day) }; });
  route('POST', '/api/spend/undo', ({ req }) => { const u = requireUser(req), t = trash.get(u.id); need(t && t.at > Date.now() - 600_000, 404, '되돌릴 기록이 없어요'); trash.delete(u.id); const { x } = t; unzero(u.id, x.day);
    db.prepare('INSERT INTO spend_logs (user_id, day, amount, category, memo, place_id, saved, created_at) VALUES (?,?,?,?,?,?,?,?)').run(u.id, x.day, x.amount, x.category, x.memo, x.place_id, x.saved, x.created_at); return dayTotal(u.id, x.day); });
  route('POST', '/api/spend/zero', ({ req, body }) => {
    const u = requireUser(req), day = okDay(body.day);
    if (body.on === false) { db.prepare('DELETE FROM spend_zero WHERE user_id = ? AND day = ?').run(u.id, day); return { on: false }; }
    need(!db.prepare('SELECT 1 FROM spend_logs WHERE user_id = ? AND day = ?').get(u.id, day), 409, '이날 쓴 돈이 적혀 있어요. 지우고 다시 눌러 주세요');
    db.prepare('INSERT OR IGNORE INTO spend_zero (user_id, day) VALUES (?,?)').run(u.id, day);
    return { on: true, streak: streaks(u.id).cur };
  });
  route('POST', '/api/spend/goal', ({ req, body }) => { const u = requireUser(req), g = Math.round(+body.goal); need(g >= 1000 && g <= 1_000_000, 400, '1,000원부터 100만원 사이로 정해 주세요'); db.prepare('UPDATE users SET daily_goal = ? WHERE id = ?').run(g, u.id); return { goal: g }; });
  route('POST', '/api/spend/budget', ({ req, body }) => {
    const u = requireUser(req), b = body.budget == null || body.budget === '' ? null : Math.round(+body.budget); need(b == null || (b >= 10_000 && b <= 100_000_000), 400, '1만원부터 1억원 사이로 정해 주세요');
    db.prepare('UPDATE users SET month_budget = ? WHERE id = ?').run(b, u.id); return { budget: b };
  });
  // 고치기. 짠내존에서 먹은 기록이면 아낀 돈도 달라진 만큼 고친다
  route('POST', '/api/spend/:id', ({ req, params, body }) => {
    const u = requireUser(req), x = db.prepare('SELECT * FROM spend_logs WHERE id = ? AND user_id = ?').get(+params.id, u.id); need(x, 404, '이미 지운 기록이에요');
    const [amount, category, memo] = okItem(body), day = !body.day || body.day === x.day ? x.day : okDay(body.day); if (day !== x.day) { room(u.id, day, 1); unzero(u.id, day); }
    const saved = x.saved == null ? null : Math.max(0, x.saved + x.amount - amount) || null; db.prepare('UPDATE spend_logs SET day = ?, amount = ?, category = ?, memo = ?, saved = ? WHERE id = ?').run(day, amount, category, memo, saved, x.id);
    return dayTotal(u.id, day);
  });

  // ── 챌린지 ──
  route('GET', '/api/challenges', ({ req }) => {
    const u = currentUser(req), t = today();
    return { today: t, items: CHALLENGES.map(ch => {
      const joins = db.prepare('SELECT c.user_id, c.start_day, u.nickname FROM challenge_joins c JOIN users u ON u.id = c.user_id WHERE c.key = ? AND c.start_day > ? ORDER BY c.start_day DESC LIMIT 100').all(ch.key, add(t, -ch.days));
      const crew = joins.map(j => ({ nickname: j.nickname, me: j.user_id === u?.id, ...progress(ch, daysOf(j.user_id, j.start_day, t), j.start_day, t) })).sort((a, b) => b.n - a.n);
      const m = u && db.prepare('SELECT * FROM challenge_joins WHERE key = ? AND user_id = ? ORDER BY start_day DESC LIMIT 1').get(ch.key, u.id);
      let my = null;
      if (m) {
        const d = daysOf(u.id, m.start_day, t); my = { start: m.start_day, ...progress(ch, d, m.start_day, t), marks: Array.from({ length: ch.days }, (_, i) => { const k = add(m.start_day, i), x = d[k]; return { day: k, s: !x ? (k < t ? 'none' : 'wait') : x.total === 0 ? 'zero' : 'spent' }; }) };
        if (my.state === 'ok' && !m.done_at && db.prepare(`UPDATE challenge_joins SET done_at = datetime('now') WHERE key = ? AND user_id = ? AND start_day = ? AND done_at IS NULL`).run(ch.key, u.id, m.start_day).changes) { addPoints(u.id, 30); my.just = true; }
      }
      const done = db.prepare('SELECT COUNT(DISTINCT user_id) c FROM challenge_joins WHERE key = ? AND done_at IS NOT NULL').get(ch.key).c;
      return { ...ch, joined: crew.length, done, crew: crew.slice(0, 10), my };
    }) };
  });
  route('POST', '/api/challenges/:key', ({ req, params, body }) => {
    const u = requireUser(req), t = today(), ch = CHALLENGES.find(c => c.key === params.key); need(ch, 404, '없는 챌린지예요');
    const last = db.prepare('SELECT start_day FROM challenge_joins WHERE key = ? AND user_id = ? ORDER BY start_day DESC LIMIT 1').get(ch.key, u.id);
    const live = last && progress(ch, daysOf(u.id, last.start_day, t), last.start_day, t).state === 'run';
    if (body.on === false) { if (last) db.prepare('DELETE FROM challenge_joins WHERE key = ? AND user_id = ? AND start_day = ? AND done_at IS NULL').run(ch.key, u.id, last.start_day); return { on: false }; }
    need(!live, 409, '이미 하고 있어요'); need(last?.start_day !== t, 409, '다시 도전은 내일부터 할 수 있어요');
    db.prepare('INSERT INTO challenge_joins (key, user_id, start_day) VALUES (?,?,?)').run(ch.key, u.id, t); return { on: true };
  });

  // ── 짠소리 ── posts 의 board: ask(사도 돼요?) log(인증). 댓글·신고·삭제는 커뮤니티와 같은 것을 쓴다
  const votes = (id, uid) => { const v = { no: 0, yes: 0 }; for (const r of db.prepare('SELECT v, COUNT(*) c FROM ask_votes WHERE post_id = ? GROUP BY v').all(id)) v[r.v] = r.c; return { ...v, my: uid ? db.prepare('SELECT v FROM ask_votes WHERE post_id = ? AND user_id = ?').get(id, uid)?.v || null : null }; };
  const shape = (p, u) => ({ ...p, body: p.body, mine: p.user_id === u?.id, votes: p.board === 'ask' ? votes(p.id, u?.id) : null, liked: u ? !!db.prepare('SELECT 1 FROM post_likes WHERE user_id = ? AND post_id = ?').get(u.id, p.id) : false,
    talk: db.prepare('SELECT c.body, u.nickname FROM comments c JOIN users u ON u.id = c.user_id WHERE c.post_id = ? AND c.hidden = 0 ORDER BY c.id DESC LIMIT 2').all(p.id).reverse() });
  route('GET', '/api/sori', ({ req, query }) => {
    const u = currentUser(req), lim = Math.min(40, +query.limit || 30); const w = ['p.hidden = 0'], a = { $l: lim + 1, $o: Math.max(0, +query.offset || 0) };
    if (query.tab === 'open') w.push(`p.board = 'ask' AND p.result IS NULL`); else if (['ask', 'log', 'routine', 'tip', 'share', 'qna', 'free', 'proof'].includes(query.tab)) { w.push('p.board = $b'); a.$b = query.tab; }
    if (query.mine === '1' && u) { w.push('p.user_id = $u'); a.$u = u.id; }
    if (u && query.tab === 'open') a.$me = u.id;
    const rows = prep(`SELECT p.*, u.nickname, u.mascot AS who FROM posts p JOIN users u ON u.id = p.user_id WHERE ${w.join(' AND ')} ORDER BY ${u && query.tab === 'open' ? 'p.user_id = $me, ' : ''}p.created_at DESC, p.id DESC LIMIT $l OFFSET $o`).all(a);
    return { items: rows.slice(0, lim).map(p => shape(p, u)), has_more: rows.length > lim };
  });
  route('POST', '/api/sori', ({ req, body }) => {
    const u = requireUser(req);
    need(db.prepare(`SELECT COUNT(*) c FROM posts WHERE user_id = ? AND created_at > datetime('now','-1 day') AND board IN ('ask','log')`).get(u.id).c < 10, 429, '하루에 10개까지 올릴 수 있어요');
    if (body.type === 'log') {
      const day = okDay(body.day), x = daysOf(u.id, day, day)[day]; need(x, 400, '먼저 그날 기록을 남겨 주세요');
      need(!db.prepare(`SELECT 1 FROM posts WHERE user_id = ? AND board = 'log' AND log_day = ?`).get(u.id, day), 409, '이날 인증은 이미 올렸어요');
      const st = streaks(u.id).cur; const r = db.prepare(`INSERT INTO posts (user_id, board, title, body, price, log_day) VALUES (?,'log',?,?,?,?)`).run(u.id, x.total === 0 ? `${st > 1 ? `${st}일째 이어 가는 중, ` : ''}오늘 0원` : `오늘 ${x.total.toLocaleString('ko-KR')}원`, str(body.body, 200, '한마디'), x.total, day);
      return { id: Number(r.lastInsertRowid) };
    }
    const price = Math.round(+body.price); need(price > 0 && price <= 100_000_000, 400, '얼마인지 적어 주세요');
    const r = db.prepare(`INSERT INTO posts (user_id, board, title, body, price) VALUES (?,'ask',?,?,?)`).run(u.id, str(body.title, 40, '사고 싶은 것'), str(body.body, 200, '이유'), price);
    return { id: Number(r.lastInsertRowid) };
  });
  const ask = id => { const p = db.prepare(`SELECT * FROM posts WHERE id = ? AND board = 'ask' AND hidden = 0`).get(+id); need(p, 404, '글이 없어요'); return p; };
  route('GET', '/api/sori/:id', ({ req, params }) => { const u = currentUser(req); const p = db.prepare('SELECT p.*, u.nickname, u.mascot AS who FROM posts p JOIN users u ON u.id = p.user_id WHERE p.id = ? AND p.hidden = 0').get(+params.id); need(p, 404, '글이 없어요'); return shape(p, u); });
  route('POST', '/api/sori/:id/vote', ({ req, params, body }) => {
    const u = requireUser(req), p = ask(params.id); need(p.user_id !== u.id, 400, '내 글에는 투표할 수 없어요'); need(!p.result, 409, '이미 결정한 글이에요'); need(['no', 'yes'].includes(body.v), 400, '하나를 골라 주세요');
    if (votes(p.id, u.id).my === body.v) db.prepare('DELETE FROM ask_votes WHERE post_id = ? AND user_id = ?').run(p.id, u.id);
    else db.prepare('INSERT INTO ask_votes (post_id, user_id, v) VALUES (?,?,?) ON CONFLICT(post_id, user_id) DO UPDATE SET v = excluded.v').run(p.id, u.id, body.v);
    return votes(p.id, u.id);
  });
  route('POST', '/api/sori/:id/result', ({ req, params, body }) => { const u = requireUser(req), p = ask(params.id); need(p.user_id === u.id, 403, '글쓴이만 정할 수 있어요'); need(['held', 'bought', null].includes(body.r), 400, '하나를 골라 주세요'); db.prepare('UPDATE posts SET result = ?, result_at = ? WHERE id = ?').run(body.r, body.r ? today() : null, p.id); return { result: body.r, held: held(u.id).s }; });
}
