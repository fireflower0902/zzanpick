// 휴대폰 시험판 만들기: node scripts/pages.mjs → site/ (GitHub Pages 에 그대로 올린다)
// 서버가 없는 곳에서도 돌아가게 server/*.js 를 브라우저용 대체 모듈(demo/shim)에 연결한다. 회원·커뮤니티 글·확인 전 이벤트·운영자 화면은 넣지 않는다
import { cpSync, mkdirSync, readFileSync, writeFileSync, readdirSync, existsSync, mkdtempSync, unlinkSync } from 'node:fs';
import { join } from 'node:path'; import { tmpdir } from 'node:os'; import { createHash } from 'node:crypto'; import { gzipSync } from 'node:zlib'; import { DatabaseSync } from 'node:sqlite';
const ROOT = new URL('..', import.meta.url).pathname.replace(/%[0-9A-F]{2}/gi, m => m), R = p => join(decodeURIComponent(ROOT), p), OUT = process.argv[2] || R('site'), SRC = process.env.DB || R('data/jjanpick.db');
if (existsSync(join(OUT, 'index.html')) && !existsSync(join(OUT, 'demo/boot.js'))) throw new Error(OUT + ' 는 시험판 폴더가 아니에요'); // 다른 폴더를 덮어쓰지 않는다
mkdirSync(join(OUT, 'demo'), { recursive: true });

// 1) 자료: 실제 DB를 읽기만 해서 사본을 만들고, 사본에서 공개하지 않을 것을 뺀다
const tmp = join(mkdtempSync(join(tmpdir(), 'jjanpick-')), 'base.db'), src = new DatabaseSync(SRC, { readOnly: true }); src.exec(`VACUUM INTO '${tmp.replaceAll("'", "''")}'`); src.close();
process.env.DB_PATH = tmp; process.env.DEMO_SEED = '0'; const { db } = await import('../server/db.js'), { indexMenus } = await import('../server/zone.js');
const KEEP = new Set(['apps', 'deals', 'events', 'places', 'place_menus']); db.exec('PRAGMA foreign_keys = OFF');
for (const { name } of db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`).all()) if (!KEEP.has(name)) db.exec(`DELETE FROM ${name}`);
db.exec(`DELETE FROM events WHERE review != 'approved' OR hidden = 1 OR created_by IS NOT NULL OR source = 'youtube'; UPDATE events SET found_link = NULL, found_urls = NULL, raw_title = NULL, reject_reason = NULL, auto_note = NULL;
  DELETE FROM places WHERE source != 'gov' OR hidden = 1; UPDATE deals SET summary = NULL, raw_title = NULL; DELETE FROM deals WHERE posted_at < datetime('now', '-7 days')`);
indexMenus(); const n = t => db.prepare(`SELECT COUNT(*) c FROM ${t}`).get().c, left = [...KEEP].map(t => `${t} ${n(t)}`).join(', '); if (n('users')) throw new Error('회원 자료가 남아 있어요');
db.exec('PRAGMA journal_mode = DELETE'); db.exec('VACUUM'); db.close();
const raw = readFileSync(tmp), gz = gzipSync(raw, { level: 9 }), V = createHash('sha256').update(raw).digest('hex').slice(0, 10); writeFileSync(join(OUT, `demo/base-${V}.db.gz`), gz);
for (const f of readdirSync(join(OUT, 'demo'))) if (/^base-[0-9a-f]{10}\.db\.gz$/.test(f) && !f.includes(V)) unlinkSync(join(OUT, 'demo', f)); // 지난 판의 자료

// 2) 화면
const SKIP = /^(admin|concepts|characters|wireframes)|char-(concepts|suits)/; cpSync(R('public'), OUT, { recursive: true, filter: f => !SKIP.test(f.split('/').pop()) });
cpSync(R('demo'), join(OUT, 'demo'), { recursive: true });
const day = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10), at = '<script type="module" src="js/main.js"></script>', SITE = (process.env.PAGES_URL || 'https://fireflower0902.github.io/zzanpick').replace(/\/+$/, ''), html = readFileSync(R('public/index.html'), 'utf8').replaceAll('{{SITE}}', SITE); if (!html.includes(at)) throw new Error('index.html 구조가 바뀌었어요');
writeFileSync(join(OUT, 'index.html'), html.replace('<meta name="theme-color"', '<meta name="robots" content="noindex, nofollow">\n  <meta name="theme-color"').replace(at, `<script src="demo/boot.js" data-v="${V}" data-day="${day}"></script>\n  ${at}`)); writeFileSync(join(OUT, '.nojekyll'), '');

// 3) 서버 코드: node: 모듈만 대체 모듈로 바꾼다
const copy = (dir, up) => { mkdirSync(join(OUT, 'demo/server', dir), { recursive: true }); for (const f of readdirSync(R('server/' + dir))) { if (!f.endsWith('.js') || f === 'run.js' || f.startsWith('admin-')) continue; // 운영자 파일은 넣지 않는다
  const js = f === 'admin.js' ? `export * from '${up}shim/admin.js';\n` : readFileSync(R(`server/${dir}/${f}`), 'utf8').replace(/from 'node:([a-z/]+)'/g, (_, m) => `from '${up}shim/${m.replace('/', '-')}.js'`); if (/['"]node:/.test(js)) throw new Error(f + ' 에 바꾸지 못한 모듈이 있어요'); writeFileSync(join(OUT, 'demo/server', dir, f), js); } };
copy('', '../'); copy('crawler', '../../'); mkdirSync(join(OUT, 'demo/server/seed'), { recursive: true }); for (const f of ['dining.json', 'app-stores.json']) cpSync(R('server/seed/' + f), join(OUT, 'demo/server/seed', f));
console.log(`시험판 ${OUT}\n자료 ${V}: ${left}, ${(raw.length / 1e6).toFixed(1)}MB → 내려받는 크기 ${(gz.length / 1e6).toFixed(1)}MB`);
