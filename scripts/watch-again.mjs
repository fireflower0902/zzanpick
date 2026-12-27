// 기준이 바뀐 뒤, 애매해서 넘겼던 글을 다시 본다: node scripts/watch-again.mjs [개수] [--dry]  (같은 사이트는 차례를 지킨다)
import { db } from '../server/db.js';
import { addCandidate } from '../server/crawler/watch.js';
const dry = process.argv.includes('--dry'), n = +process.argv.find(a => /^\d+$/.test(a)) || 100, today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date());
const all = db.prepare("SELECT l.rowid id, l.page_id, l.url, l.title FROM watch_links l WHERE l.status = 'maybe' ORDER BY l.seen_at DESC LIMIT ?").all(n), by = new Map(); for (const x of all) { const h = new URL(x.url).hostname; by.set(h, [...(by.get(h) || []), x]); }
const q = [...by.values()], c = {}, end = Date.now() + 55_000; if (dry) db.exec('BEGIN');
await Promise.all(Array.from({ length: 10 }, async () => { while (q.length && Date.now() < end) for (const x of q.shift()) { if (Date.now() > end) break; let r; try { r = await addCandidate(x.url, 'watch', today, x.title, { onlyDraw: true, sure: true, dated: true }); } catch (e) { r = { status: 'fail', text: e.message }; }
  c[r.status] = (c[r.status] || 0) + 1; if (/ok|manual/.test(r.status)) console.log(r.status, '|', r.text.slice(0, 70)); if (!dry && r.status !== 'fail') db.prepare('UPDATE watch_links SET status = ? WHERE rowid = ?').run(r.status === 'maybe' ? 'none' : r.status, x.id); } }));
if (dry) db.exec('ROLLBACK'); console.log(JSON.stringify(c)); process.exit(0);
