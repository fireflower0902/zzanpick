// 운영자 로그인. 계정이 하나도 없으면 이 컴퓨터에서 연 화면만 받아 준다(처음 쓰는 상태)
import { scryptSync, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { db } from './db.js';
db.exec(`CREATE TABLE IF NOT EXISTS admins (id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL, pass TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')), last_login TEXT);
CREATE TABLE IF NOT EXISTS admin_sessions (hash TEXT PRIMARY KEY, admin_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE, expires TEXT NOT NULL);`);
const LOCAL = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']), DAYS = 14, NAME = 'jp_admin';
const sha = s => createHash('sha256').update(s).digest('hex');
const pack = pw => { const salt = randomBytes(16); return salt.toString('hex') + ':' + scryptSync(pw, salt, 32).toString('hex'); };
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };
const check = (pw, stored) => { const [salt, h] = stored.split(':'); return same(scryptSync(pw, Buffer.from(salt, 'hex'), 32).toString('hex'), h); };
const DUMMY = pack('없는 계정도 같은 시간이 걸리게');
/** 프록시(Caddy, Cloudflare) 뒤에서는 접속 주소가 늘 127.0.0.1이다. 전달 표시가 있거나 주소창의 이름이 localhost가 아니면 이 컴퓨터로 보지 않는다 */
export const isLocal = req => LOCAL.has(req.socket.remoteAddress) && !['x-forwarded-for', 'x-forwarded-host', 'forwarded', 'cf-connecting-ip', 'x-real-ip'].some(h => req.headers[h]) && /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.host || '');
const cookieOf = req => (req.headers.cookie || '').split(/;\s*/).find(c => c.startsWith(NAME + '='))?.slice(NAME.length + 1);
const hasAdmin = () => !!db.prepare('SELECT 1 FROM admins LIMIT 1').get();

/** 누구인지. 못 들어오면 null */
export function whoIs(req) {
  if (process.env.ADMIN_TOKEN && req.headers['x-admin-token'] && same(sha(String(req.headers['x-admin-token'])), sha(process.env.ADMIN_TOKEN))) return { id: 0, name: '스크립트' };
  const c = cookieOf(req), a = c && db.prepare(`SELECT a.id, a.name FROM admin_sessions s JOIN admins a ON a.id = s.admin_id WHERE s.hash = ? AND s.expires > ?`).get(sha(c), new Date().toISOString()); if (a) return a;
  return !hasAdmin() && !process.env.ADMIN_TOKEN && isLocal(req) ? { id: 0, name: '이 컴퓨터' } : null;
}
/** 다른 사이트가 운영자 브라우저를 시켜 보낸 요청을 막는다 */
export const sameSite = req => { const o = req.headers.origin; if (!o) return req.headers['sec-fetch-site'] !== 'cross-site'; try { return new URL(o).host === req.headers.host; } catch { return false; } };

const tries = new Map(); // 열쇠(접속 주소·이름)마다 10분 동안 틀린 횟수
const recent = k => (tries.get(k) || []).filter(t => t > Date.now() - 600_000);
export function registerAuth({ route, need, log }) {
  const guard = req => need(sameSite(req), 403, '다른 사이트에서 온 요청이에요');
  const goodPw = pw => { need(typeof pw === 'string' && pw.length >= 10 && pw.length <= 200, 400, '비밀번호는 10자 이상으로 정해 주세요'); return pw; };
  const open = (req, res, a) => { const t = randomBytes(32).toString('hex'); db.prepare('DELETE FROM admin_sessions WHERE expires < ?').run(new Date().toISOString()); db.prepare('INSERT INTO admin_sessions (hash, admin_id, expires) VALUES (?,?,?)').run(sha(t), a.id, new Date(Date.now() + DAYS * 864e5).toISOString()); db.prepare('UPDATE admins SET last_login = ? WHERE id = ?').run(new Date().toISOString(), a.id);
    res.setHeader('Set-Cookie', `${NAME}=${t}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${DAYS * 86400}${req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''}`); return { ok: true, name: a.name }; };
  route('GET', '/api/admin/session', ({ req }) => { const w = whoIs(req), has = hasAdmin(); return { name: w?.name || null, signed: !!w?.id, has_account: has, can_setup: !has && isLocal(req), app: process.env.PUBLIC_URL || `http://localhost:${process.env.PORT || 5173}` }; });
  route('POST', '/api/admin/setup', ({ req, res, body }) => { guard(req); need(!hasAdmin(), 409, '이미 운영자 계정이 있어요'); need(isLocal(req), 403, '첫 계정은 서버가 켜진 컴퓨터에서만 만들 수 있어요'); const name = String(body.name || '').trim(); need(/^[\p{L}\p{N}_]{2,20}$/u.test(name), 400, '이름은 2~20자의 글자와 숫자로 정해 주세요');
    const id = Number(db.prepare('INSERT INTO admins (name, pass) VALUES (?,?)').run(name, pack(goodPw(body.password))).lastInsertRowid); log(name, '운영자 계정 만듦', name); return open(req, res, { id, name }); });
  route('POST', '/api/admin/login', ({ req, res, body }) => { guard(req); const name = String(body.name || '').trim().slice(0, 40), ks = [['n:' + name, 8], ['a:' + (req.headers['x-forwarded-for'] || req.socket.remoteAddress), 20]]; need(!ks.some(([k, m]) => recent(k).length >= m), 429, '여러 번 틀렸어요. 10분 뒤에 다시 해 주세요');
    const a = db.prepare('SELECT * FROM admins WHERE name = ?').get(name), ok = check(String(body.password || '').slice(0, 200), a?.pass || DUMMY) && !!a; if (!ok) { for (const [k] of ks) tries.set(k, [...recent(k), Date.now()]); need(false, 401, '이름이나 비밀번호가 맞지 않아요'); } tries.delete(ks[0][0]); log(a.name, '로그인', ''); return open(req, res, a); });
  route('POST', '/api/admin/logout', ({ req, res }) => { guard(req); const c = cookieOf(req); if (c) db.prepare('DELETE FROM admin_sessions WHERE hash = ?').run(sha(c)); res.setHeader('Set-Cookie', `${NAME}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`); return { ok: true }; });
  route('POST', '/api/admin/password', ({ req, body }) => { guard(req); const w = whoIs(req); need(w?.id, 401, '먼저 로그인해 주세요'); const a = db.prepare('SELECT * FROM admins WHERE id = ?').get(w.id); need(check(String(body.old || ''), a.pass), 400, '지금 비밀번호가 맞지 않아요');
    db.prepare('UPDATE admins SET pass = ? WHERE id = ?').run(pack(goodPw(body.password)), a.id); db.prepare('DELETE FROM admin_sessions WHERE admin_id = ? AND hash <> ?').run(a.id, sha(cookieOf(req) || '')); log(a.name, '비밀번호 바꿈', ''); return { ok: true }; });
}
