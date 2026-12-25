// 시험판: 짠픽 서버 코드(server/*.js)를 휴대폰 브라우저 안에서 그대로 돌린다. 기록은 이 기기 안(OPFS)에만 남는다
import { t as sqlite3InitModule } from './sqlite/sqlite3.js';
const V = new URL(import.meta.url).searchParams.get('v'), FILE = `/base-${V}.db`;
const tell = (type, x = {}) => postMessage({ type, ...x }), sleep = ms => new Promise(r => setTimeout(r, ms));
globalThis.process = { env: { CRAWL_INTERVAL_MIN: '0', DEMO_SEED: '0', INDEX_READY: '1', DB_PATH: '/demo/x.db' } };
const box = []; let pool, failed;
onmessage = e => { if (e.data.reset) return reset(); box ? box.push(e.data) : handle(e.data); };

async function base() {
  const r = await fetch(new URL(`base-${V}.db.gz`, import.meta.url)); if (!r.ok) throw new Error('자료를 내려받지 못했어요');
  const all = +r.headers.get('content-length') || 0; let got = 0;
  const count = new TransformStream({ transform(c, ctl) { got += c.length; if (all) tell('load', { p: Math.min(99, Math.round(got / all * 100)) }); ctl.enqueue(c); } });
  return new Uint8Array(await new Response(r.body.pipeThrough(count).pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}
// 새 시험판이 나오면 새 자료로 바꾸되, 이 기기에서 적은 기록은 옮겨 담는다
const PUBLIC = new Set(['apps', 'deals', 'events', 'places', 'place_menus', 'crawl_runs', 'watch_pages', 'watch_links']);
function carry(db, old) {
  const q = s => db.exec({ sql: s, rowMode: 'object', returnValue: 'resultRows' }); db.exec(`PRAGMA foreign_keys = OFF; ATTACH '${old}' AS old; BEGIN`);
  const cols = (d, t) => q(`PRAGMA ${d}.table_info(${t})`).map(c => c.name);
  const move = (t, cond = '') => { const has = new Set(cols('old', t)), c = cols('main', t).filter(x => has.has(x)).join(','); if (c) db.exec(`INSERT OR IGNORE INTO main.${t} (${c}) SELECT ${c} FROM old.${t} ${cond}`); };
  for (const { name } of q(`SELECT name FROM main.sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`)) if (!PUBLIC.has(name)) move(name);
  move('events', 'WHERE created_by IS NOT NULL'); move('places', `WHERE source = 'user'`); db.exec(`INSERT OR IGNORE INTO main.place_menus SELECT m.* FROM old.place_menus m JOIN old.places p ON p.id = m.place_id WHERE p.source = 'user'`);
  db.exec('COMMIT'); db.exec('DETACH old');
}
async function open(sqlite3) {
  // 새로고침 직후에는 앞 화면이 파일을 아직 쥐고 있을 수 있어 잠깐씩 다시 해 본다
  if (navigator.storage?.getDirectory) for (let i = 0; i < 10 && !pool; i++) { try { pool = await sqlite3.installOpfsSAHPoolVfs({ name: 'jjanpick', forceReinitIfPreviouslyFailed: true }); } catch (e) { failed = e; await sleep(300); } }
  if (!pool) { const b = await base(), db = new sqlite3.oo1.DB(':memory:'), p = sqlite3.wasm.allocFromTypedArray(b); sqlite3.capi.sqlite3_deserialize(db.pointer, 'main', p, b.length, b.length, sqlite3.capi.SQLITE_DESERIALIZE_FREEONCLOSE | sqlite3.capi.SQLITE_DESERIALIZE_RESIZEABLE); return db; }
  const old = pool.getFileNames().filter(n => n !== FILE && n.endsWith('.db')); if (!pool.getFileNames().includes(FILE)) await pool.importDb(FILE, await base());
  const db = new pool.OpfsSAHPoolDb(FILE); for (const o of old) { try { carry(db, o); } catch (e) { console.error('옮기지 못한 기록', e); try { db.exec('ROLLBACK'); } catch {} try { db.exec('DETACH old'); } catch {} } pool.unlink(o); }
  return db;
}
async function reset() { try { globalThis.__sqlite?.db.close(); } catch {} try { await pool?.removeVfs(); } catch (e) { console.error(e); } tell('reset'); }
async function handle({ id, method, url, headers, body }) {
  let status = 200; const req = { method, url, headers, socket: { remoteAddress: '' }, async *[Symbol.asyncIterator]() { if (body) yield body; } };
  await globalThis.__handle(req, { writeHead(s) { status = s; }, end(text) { tell('res', { id, status, text }); } });
}
try {
  const sqlite3 = await sqlite3InitModule({ locateFile: f => new URL('./sqlite/' + f, import.meta.url).href, print() {}, printErr: console.warn });
  globalThis.__sqlite = { sqlite3, db: await open(sqlite3) }; await import('./server/server.js');
  const wait = box.splice(0); for (const m of wait) await handle(m); onmessage = e => e.data.reset ? reset() : handle(e.data); for (const m of box.splice(0)) handle(m);
  tell('ready', { keep: !!pool });
} catch (e) { console.error(e); tell('fail', { msg: e.message }); }
