// 규칙이 바뀐 뒤 이미 지도에 있는 게시판을 다시 판정한다(사이트 접속 없음): node scripts/map-clean.mjs [--dry]
import { db } from '../server/db.js';
import { junk, hollow, isOwnSite, demo } from '../server/crawler/scout.js';
import { FORBID } from '../server/crawler/extract.js';
const dry = process.argv.includes('--dry'), off = db.prepare('UPDATE watch_pages SET active = 0 WHERE spot_id = ?');
const none = db.prepare("UPDATE spots SET status = 'none', board = NULL, label = NULL, n = NULL, draw = NULL, latest = NULL, sample = NULL WHERE id = ?"), page = db.prepare("UPDATE spots SET status = 'page', n = 0, draw = 0, latest = NULL, sample = NULL WHERE id = ?");
const c = { '지도에서 뺌': 0, '메뉴만 있음': 0, '그대로': 0 };
const bad = new Set(), hits = new Map(); for (const l of db.prepare('SELECT w.spot_id id, l.title FROM watch_links l JOIN watch_pages w ON w.id = l.page_id WHERE l.title IS NOT NULL').iterate()) if (FORBID.test(l.title)) { hits.set(l.id, (hits.get(l.id) || 0) + 1); }
for (const [id, n] of hits) if (n >= 3 && n >= .3 * db.prepare('SELECT COUNT(*) c FROM watch_links l JOIN watch_pages w ON w.id = l.page_id WHERE w.spot_id = ?').get(id).c) bad.add(id); // 그런 글이 셋 이상이면서 열에 셋이 넘는 게시판 (광고 글이 몇 개 박힌 멀쩡한 게시판은 둔다)
db.exec('BEGIN');
for (const s of db.prepare("SELECT id, name, url home, board url, label, n, draw, latest, sample, status FROM spots WHERE ch = 'site' AND status IN ('board','page')").all()) {
  const out = !isOwnSite(s.home) || demo(s.home, s.name) || FORBID.test(`${s.name} ${s.home} ${s.label}`) || bad.has(s.id) || (s.url && !isOwnSite(s.url)) || (s.status === 'board' && (junk(s.name || '', s) || (hollow(s) && s.label === '첫 화면'))), menu = !out && s.status === 'board' && hollow(s);
  c[out ? '지도에서 뺌' : menu ? '메뉴만 있음' : '그대로']++; if (!dry && (out || menu)) { (out ? none : page).run(s.id); off.run(s.id); }
}
db.exec(dry ? 'ROLLBACK' : 'COMMIT'); console.log(dry ? '(시험)' : '', JSON.stringify(c)); process.exit(0);
