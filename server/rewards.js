// 퀴즈·적립: 날짜로 묶고, 내가 쓰는 앱을 앞에 두고, 했는지 표시한다. 글은 공개 RSS의 제목과 링크만 쓴다
import { db } from './db.js';
import { appOf } from './ranking.js';
const kst = iso => new Date(Date.parse(iso) + 9 * 3600_000).toISOString();
/** 제목의 "14시 오픈", "(18시 2개, 19시 1개)"에서 열리는 시각을 뽑는다 */
export const opensAt = title => [...new Set([...title.matchAll(/(?<![\d/])(\d{1,2})시(?!간)/g)].map(m => +m[1]).filter(h => h <= 24))].sort((a, b) => a - b);

export function rewardFeed(uid, today, days = 3) {
  const from = new Date(Date.parse(today) - (days - 1) * 864e5).toISOString().slice(0, 10), seen = new Map(), items = [];
  const using = uid ? new Set(db.prepare(`SELECT app_id FROM app_usage WHERE user_id = ? AND status = 'using'`).all(uid).map(r => r.app_id)) : new Set(), done = uid ? new Set(db.prepare('SELECT deal_id FROM reward_checks WHERE user_id = ? AND day >= ?').all(uid, from).map(r => r.deal_id)) : new Set();
  const icon = Object.fromEntries(db.prepare('SELECT id, icon FROM apps').all().map(a => [a.id, a.icon]));
  for (const r of db.prepare(`SELECT id, title, store, link, reward_type, reward_amount, posted_at FROM deals WHERE kind = 'reward' AND posted_at >= ? ORDER BY posted_at DESC`).all(new Date(Date.parse(from) - 9 * 3600_000).toISOString().slice(0, 19))) {
    const at = kst(r.posted_at), key = `${r.store}|${r.title.replace(/\s/g, '')}`, last = seen.get(key);
    if (last && last - Date.parse(r.posted_at) < 2 * 3600_000) continue; // 두 시간 안에 또 올라온 같은 글은 하나로. 하루 세 번 열리는 퀴즈는 따로 둔다
    seen.set(key, Date.parse(r.posted_at)); const app = appOf(r);
    items.push({ id: r.id, title: r.title, store: r.store, link: r.link, type: r.reward_type, amount: r.reward_amount, day: at.slice(0, 10), time: at.slice(11, 16), opens: opensAt(r.title), app, icon: icon[app] || null, mine: !!app && using.has(app), done: done.has(r.id) });
  }
  items.sort((a, b) => b.day.localeCompare(a.day) || a.done - b.done || b.mine - a.mine || b.time.localeCompare(a.time));
  return { today, hour: +kst(new Date().toISOString()).slice(11, 13), items };
}
export function registerRewards({ route, need, currentUser, requireUser, today }) {
  route('GET', '/api/rewards', ({ req }) => rewardFeed(currentUser(req)?.id, today()));
  route('POST', '/api/rewards/:id/check', ({ req, params, body }) => {
    const u = requireUser(req), id = +params.id; need(db.prepare(`SELECT 1 FROM deals WHERE id = ? AND kind = 'reward'`).get(id), 404, '내려간 글이에요');
    if (body.on) db.prepare('INSERT OR IGNORE INTO reward_checks (user_id, deal_id, day) VALUES (?,?,?)').run(u.id, id, today()); else db.prepare('DELETE FROM reward_checks WHERE user_id = ? AND deal_id = ?').run(u.id, id); return { on: !!body.on };
  });
}
