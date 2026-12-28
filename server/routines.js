// 앱테크 루틴 공유: 내 루틴을 그때 모습 그대로 글(posts.board = 'routine')로 올리고, 다른 사람은 저장하거나 골라서 자기 루틴에 담는다.
// 댓글·좋아요·신고·지우기는 다른 글과 같은 것을 쓴다
import { db, prep } from './db.js';
import { rankApps } from './ranking.js';

const SLOTS = ['am', 'noon', 'pm'], MAX = 30, OWN_MAX = 20, DAY_MAX = 3;
/** 짠픽이 묶은 것: 회원 글이 아니라는 것을 화면에 밝힌다. 앱은 앱 모음에 있는 것만 쓴다 */
const SETS = [
  { id: 's1', title: '은행·페이 앱으로 가볍게', body: '이미 쓰는 앱에 출석과 걷기만 더하는 묶음이에요.', items: [['kakaobank', 'am'], ['toss', 'am'], ['naverpay', 'noon'], ['kakaopay', 'pm']] },
  { id: 's2', title: '걸으면서 모으기', body: '걸음 수로 모으는 앱만 골랐어요. 자기 전에 한 번씩 열어 받으면 돼요.', items: [['cashwalk', 'pm'], ['monimo', 'pm'], ['hpoint', 'pm'], ['ahealth', 'pm']] },
  { id: 's3', title: '장보고 영수증 챙기기', body: '물건을 산 날 여는 앱 묶음이에요.', items: [['okcashbag', null], ['cashmore', 'pm'], ['yeongkkeul', 'pm'], ['gs25', null]] },
];

export function registerRoutines({ route, need, str, currentUser, requireUser, addPoints, POINTS }) {
  const has = (uid, pid) => !!db.prepare('SELECT 1 FROM routine_saves WHERE user_id = ? AND post_id = ?').get(uid, pid);
  /** 지금 내 루틴: 겹치는 것을 알려 주고, 같은 것을 두 번 넣지 않으려고 쓴다 */
  const mineOf = u => ({ apps: new Set(u ? db.prepare(`SELECT app_id FROM app_usage WHERE user_id = ? AND status = 'using'`).all(u.id).map(r => r.app_id) : []), own: new Set(u ? db.prepare('SELECT name FROM routine_items WHERE user_id = ?').all(u.id).map(r => r.name.trim()) : []) });
  const dress = (rows, my, apps) => rows.map(r => { const a = r.app_id && apps.get(r.app_id);
    return a ? { ord: r.ord, app_id: a.id, name: a.name, icon: a.icon, cat: a.cats[0], group: a.group, slot: r.slot, android: !!a.android, ios: !!a.ios, have: my.apps.has(a.id) }
      : { ord: r.ord, app_id: null, gone: !!r.app_id, name: r.name, slot: r.slot, have: my.own.has(r.name.trim()) }; });
  const appMap = () => new Map(rankApps().map(a => [a.id, a]));
  const rowsOf = id => db.prepare('SELECT ord, app_id, name, slot FROM post_routines WHERE post_id = ? ORDER BY ord').all(id);
  const shape = (p, u, my, apps) => ({ id: p.id, title: p.title, body: p.body, nickname: p.nickname, who: p.who, created_at: p.created_at, likes: p.likes, comment_count: p.comment_count, mine: p.user_id === u?.id,
    saves: db.prepare('SELECT COUNT(*) c FROM routine_saves WHERE post_id = ?').get(p.id).c, saved: u ? has(u.id, p.id) : false, items: dress(rowsOf(p.id), my, apps) });
  const setOf = (s, my, apps) => ({ id: s.id, set: true, title: s.title, body: s.body, items: dress(s.items.filter(([a]) => apps.has(a)).map(([app_id, slot], ord) => ({ ord, app_id, slot })), my, apps) });
  const SEL = 'SELECT p.*, u.nickname, u.mascot AS who FROM posts p JOIN users u ON u.id = p.user_id';
  const find = id => { const p = db.prepare(`${SEL} WHERE p.id = ? AND p.board = 'routine' AND p.hidden = 0`).get(+id || 0); need(p, 404, '루틴이 없거나 지워졌어요'); return p; };

  route('GET', '/api/routines', ({ req, query }) => {
    const u = currentUser(req), my = mineOf(u), apps = appMap(), lim = 20, off = Math.max(0, Math.floor(+query.offset) || 0), w = [`p.board = 'routine'`, 'p.hidden = 0'], a = { $l: lim + 1, $o: off };
    if (query.show === 'saved' || query.show === 'mine') { if (!u) return { items: [], sets: [], has_more: false }; a.$u = u.id; w.push(query.show === 'mine' ? 'p.user_id = $u' : 'EXISTS (SELECT 1 FROM routine_saves s WHERE s.post_id = p.id AND s.user_id = $u)'); }
    const best = query.show === 'best' ? '(SELECT COUNT(*) FROM routine_saves s WHERE s.post_id = p.id) * 2 + p.likes DESC, ' : '';
    const rows = prep(`${SEL} WHERE ${w.join(' AND ')} ORDER BY ${best}p.created_at DESC, p.id DESC LIMIT $l OFFSET $o`).all(a);
    return { items: rows.slice(0, lim).map(p => shape(p, u, my, apps)), sets: off || ['saved', 'mine'].includes(query.show) ? [] : SETS.map(s => setOf(s, my, apps)), has_more: rows.length > lim };
  });
  route('GET', '/api/routines/:id', ({ req, params }) => { const u = currentUser(req), s = SETS.find(x => x.id === params.id); return s ? setOf(s, mineOf(u), appMap()) : shape(find(params.id), u, mineOf(u), appMap()); });

  route('POST', '/api/routines', ({ req, body }) => {
    const u = requireUser(req), title = str(body.title, 40, '제목'), say = String(body.body || '').trim().slice(0, 300), ids = [...new Set(Array.isArray(body.items) ? body.items.map(String) : [])];
    need(ids.length && ids.length <= MAX, 400, ids.length ? `한 번에 ${MAX}개까지 공유할 수 있어요` : '공유할 것을 하나 이상 골라 주세요');
    need(db.prepare(`SELECT COUNT(*) c FROM posts WHERE user_id = ? AND board = 'routine' AND created_at > datetime('now','-1 day')`).get(u.id).c < DAY_MAX, 429, `루틴은 하루에 ${DAY_MAX}개까지 올릴 수 있어요`);
    // 화면이 보낸 이름은 믿지 않고 내 루틴에서 다시 읽는다. 직접 적은 것의 주소(추천 링크·개인 주소일 수 있음)는 넣지 않는다
    const rows = ids.map(id => /^my\d+$/.test(id) ? db.prepare('SELECT NULL app_id, name, slot FROM routine_items WHERE id = ? AND user_id = ?').get(+id.slice(2), u.id)
      : db.prepare(`SELECT a.id app_id, a.name, g.slot FROM app_usage g JOIN apps a ON a.id = g.app_id WHERE g.app_id = ? AND g.user_id = ? AND g.status = 'using' AND a.off_at IS NULL`).get(id, u.id));
    need(rows.every(Boolean), 400, '내 루틴에 없는 것이 섞여 있어요. 화면을 새로 열어 주세요');
    db.exec('BEGIN');
    try {
      const id = Number(db.prepare(`INSERT INTO posts (user_id, board, title, body) VALUES (?, 'routine', ?, ?)`).run(u.id, title, say).lastInsertRowid);
      const add = db.prepare('INSERT INTO post_routines (post_id, ord, app_id, name, slot) VALUES (?,?,?,?,?)'); rows.forEach((r, i) => add.run(id, i, r.app_id, r.name, r.slot));
      addPoints(u.id, POINTS.post); db.exec('COMMIT'); return { id };
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  });
  route('POST', '/api/routines/:id/save', ({ req, params, body }) => {
    const u = requireUser(req), p = find(params.id); need(p.user_id !== u.id, 400, '내가 올린 루틴이에요');
    if (body.on) db.prepare('INSERT OR IGNORE INTO routine_saves (user_id, post_id) VALUES (?,?)').run(u.id, p.id); else db.prepare('DELETE FROM routine_saves WHERE user_id = ? AND post_id = ?').run(u.id, p.id);
    return { saved: !!body.on, saves: db.prepare('SELECT COUNT(*) c FROM routine_saves WHERE post_id = ?').get(p.id).c };
  });
  /** 고른 것만 내 루틴에 담는다. 이미 있는 것은 그대로 두고 시간대도 바꾸지 않는다. 되돌릴 수 있게 전 상태를 함께 돌려준다 */
  route('POST', '/api/routines/:id/add', ({ req, params, body }) => {
    const u = requireUser(req), s = SETS.find(x => x.id === params.id), my = mineOf(u), apps = appMap(), all = s ? setOf(s, my, apps).items : dress(rowsOf(find(params.id).id), my, apps), pick = new Set((Array.isArray(body.items) ? body.items : []).map(Number));
    const want = all.filter(i => pick.has(i.ord) && !i.have && !i.gone); need(want.length, 400, '새로 담을 것을 골라 주세요');
    const own = want.filter(i => !i.app_id); need(my.own.size + own.length <= OWN_MAX, 400, `직접 적은 할 일은 ${OWN_MAX}개까지예요. 내 루틴에서 몇 개를 빼고 다시 담아 주세요`);
    const added = []; db.exec('BEGIN');
    try {
      for (const i of want) { const slot = SLOTS.includes(i.slot) ? i.slot : null;
        if (!i.app_id) { added.push({ id: 'my' + db.prepare('INSERT INTO routine_items (user_id, name, slot) VALUES (?,?,?)').run(u.id, i.name, slot).lastInsertRowid }); continue; }
        const prev = db.prepare('SELECT status FROM app_usage WHERE user_id = ? AND app_id = ?').get(u.id, i.app_id)?.status || null;
        db.prepare(`INSERT INTO app_usage (user_id, app_id, status, slot) VALUES (?,?,'using',?) ON CONFLICT(user_id, app_id) DO UPDATE SET status = 'using', slot = excluded.slot, updated_at = datetime('now')`).run(u.id, i.app_id, slot);
        added.push({ id: i.app_id, prev }); }
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    return { added };
  });
}
