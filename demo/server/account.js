// 기록 되찾기: 닉네임만으로 시작하므로, 다른 기기에서 들어오려면 이 코드가 있어야 한다. 코드 원문은 저장하지 않는다
import { randomInt, createHash } from '../shim/crypto.js';
import { db } from './db.js';
const AB = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; // 헷갈리는 0·O·1·I·L 은 뺀다
const clean = c => String(c || '').toUpperCase().replace(/[^0-9A-Z]/g, ''); const hash = c => createHash('sha256').update(clean(c)).digest('hex');
const HOUR = 3600_000, fails = new Map(); // 열쇠(닉네임·접속 주소)마다 한 시간에 틀린 횟수
const tooMany = (k, max) => { const l = (fails.get(k) || []).filter(t => t > Date.now() - HOUR); l.length ? fails.set(k, l) : fails.delete(k); return l.length >= max; };

export function registerAccount({ route, need, requireUser, str }) {
  route('POST', '/api/me/recover-code', ({ req }) => {
    const u = requireUser(req), c = Array.from({ length: 12 }, () => AB[randomInt(AB.length)]).join('');
    db.prepare('UPDATE users SET recover_hash = ? WHERE id = ?').run(hash(c), u.id); return { nickname: u.nickname, code: c.match(/.{4}/g).join('-') };
  });
  route('POST', '/api/auth/recover', ({ req, body }) => {
    const nickname = str(body.nickname, 12, '닉네임'), ks = [['n:' + nickname, 10], ['a:' + (req.socket.remoteAddress || ''), 30]];
    need(!ks.some(([k, m]) => tooMany(k, m)), 429, '여러 번 틀렸어요. 한 시간 뒤에 다시 해 주세요');
    const u = db.prepare('SELECT id, nickname, recover_hash FROM users WHERE nickname = ?').get(nickname);
    if (!u?.recover_hash || u.recover_hash !== hash(body.code)) { for (const [k] of ks) fails.set(k, [...(fails.get(k) || []), Date.now()]); need(false, 401, '닉네임이나 코드가 맞지 않아요'); }
    return { token: db.prepare('SELECT token FROM users WHERE id = ?').get(u.id).token, nickname: u.nickname };
  });
}
