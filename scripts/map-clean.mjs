// 규칙이 바뀐 뒤 이미 지도에 있는 게시판을 다시 판정한다(사이트 접속 없음): node scripts/map-clean.mjs [--dry]
import { db } from '../server/db.js';
import { junk, hollow, isOwnSite } from '../server/crawler/scout.js';
const dry = process.argv.includes('--dry'), off = db.prepare('UPDATE watch_pages SET active = 0 WHERE spot_id = ?');
const none = db.prepare("UPDATE spots SET status = 'none', board = NULL, label = NULL, n = NULL, draw = NULL, latest = NULL, sample = NULL WHERE id = ?"), page = db.prepare("UPDATE spots SET status = 'page', n = 0, draw = 0, latest = NULL, sample = NULL WHERE id = ?");
const c = { '지도에서 뺌': 0, '메뉴만 있음': 0, '그대로': 0 };
db.exec('BEGIN');
for (const s of db.prepare("SELECT id, name, url home, board url, label, n, draw, latest, sample, status FROM spots WHERE ch = 'site' AND status IN ('board','page')").all()) {
  const out = !isOwnSite(s.home) || (s.url && !isOwnSite(s.url)) || (s.status === 'board' && (junk(s.name || '', s) || (hollow(s) && s.label === '첫 화면'))), menu = !out && s.status === 'board' && hollow(s);
  c[out ? '지도에서 뺌' : menu ? '메뉴만 있음' : '그대로']++; if (!dry && (out || menu)) { (out ? none : page).run(s.id); off.run(s.id); }
}
db.exec(dry ? 'ROLLBACK' : 'COMMIT'); console.log(dry ? '(시험)' : '', JSON.stringify(c)); process.exit(0);
