// 유튜브: 이벤트를 자주 여는 채널만 골라 공식 API(YouTube Data API v3)로 새 영상의 설명을 읽는다. 키(YOUTUBE_API_KEY)가 없으면 아무것도 하지 않는다.
// 지키는 것: 영상 제목은 고치지 않고 유튜브에서 온 것임을 화면에 적는다 · 받은 자료는 일주일마다 새로 받고 없어진 영상의 자료는 지운다(규정은 30일)
//           이벤트가 아닌 영상은 저장하지 않는다 · 하루 쓰는 점수에 한도를 둔다 · 페이지를 직접 긁지 않는다
import { createHash } from 'node:crypto';
import { db } from '../db.js';
import { analyzeLines, findDates, longYear, joinCells, FORBID } from './extract.js';

db.exec(`CREATE TABLE IF NOT EXISTS yt_channels (
  id TEXT PRIMARY KEY, name TEXT, active INTEGER NOT NULL DEFAULT 1, hits INTEGER NOT NULL DEFAULT 0,   -- id: UC… · hits: 고를 때 지난 1년 동안 본 이벤트 수
  last_checked TEXT, last_video TEXT, last_error TEXT, added INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')))`);

const PER_DAY = 3000, EVERY_H = 6, DAY = 86400_000, kst = iso => new Date(Date.parse(iso) + 9 * 3600_000).toISOString().slice(0, 10);
const get = k => db.prepare('SELECT value FROM settings WHERE key = ?').get(k)?.value ?? null, set = (k, v) => db.prepare('INSERT INTO settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(k, String(v));
export const ytReady = () => !!process.env.YOUTUBE_API_KEY;
/** 오늘 쓴 점수. 날짜가 바뀌면 0부터 */
export const spent = () => { const [d, n] = (get('yt_units') || '').split(' '); return d === kst(new Date().toISOString()) ? +n : 0; };
let stopUntil = 0;
export class YtError extends Error { constructor(why, status) { super(why); this.status = status; } }

/** 공식 API 한 번 부르기. 한도를 다 썼거나 키에 문제가 있으면 여섯 시간 쉰다 */
async function call(path, params) {
  if (!ytReady()) throw new YtError('키가 없어요'); if (Date.now() < stopUntil) throw new YtError('쉬는 중'); if (spent() >= PER_DAY) throw new YtError('오늘 쓸 점수를 다 썼어요');
  set('yt_units', `${kst(new Date().toISOString())} ${spent() + 1}`);
  const r = await fetch(`https://www.googleapis.com/youtube/v3/${path}?${new URLSearchParams(params)}`, { headers: { 'X-Goog-Api-Key': process.env.YOUTUBE_API_KEY }, signal: AbortSignal.timeout(15_000) }), j = await r.json().catch(() => ({}));
  if (r.ok) return j; const why = j.error?.errors?.[0]?.reason || `HTTP ${r.status}`;
  if (r.status === 429 || (r.status === 403 && !/playlist|channel|video/i.test(why)) || /key/i.test(why)) stopUntil = Date.now() + 6 * 3600_000;
  throw new YtError(why, r.status);
}
const video = (id, s) => ({ id, title: s.title || '', text: s.description || '', at: s.publishedAt, channel: s.channelTitle || '', channel_id: s.channelId });
export const videoId = u => { try { const x = new URL(u), h = x.hostname.replace(/^(www|m)\./, ''), id = h === 'youtu.be' ? x.pathname.slice(1) : h === 'youtube.com' ? x.searchParams.get('v') || x.pathname.match(/^\/(?:shorts|live)\/([\w-]{11})/)?.[1] : null; return /^[\w-]{11}$/.test(id || '') ? id : null; } catch { return null; } };
export const watchUrl = id => `https://www.youtube.com/watch?v=${id}`;
/** 영상 여러 개(최대 50)를 1점으로 읽는다 → Map(id → 영상) */
export async function videos(ids) { const j = await call('videos', { part: 'snippet', id: ids.join(','), fields: 'items(id,snippet(title,description,publishedAt,channelTitle,channelId))' }); return new Map((j.items || []).map(x => [x.id, video(x.id, x.snippet)])); }
const uploads = async id => { const j = await call('playlistItems', { part: 'snippet', playlistId: 'UU' + id.slice(2), maxResults: 20, fields: 'items(snippet(title,description,publishedAt,channelTitle,channelId,resourceId/videoId))' }); return (j.items || []).map(x => video(x.snippet.resourceId?.videoId, x.snippet)); };

// ── 영상 설명 읽기 ──
const EV = /이벤트|event|퀴즈/i, HEAD = /(이벤트|event|퀴즈)[\s\p{P}\p{S}\p{Extended_Pictographic}\uFE0F]*$/iu, LABEL = /(기간|방법|대상|경품|일정|발표|안내|참여|유의|문의|기준|페이지|링크|콘텐츠)\s*[:：]?/;
const PERIOD = /(이벤트|참여|응모|접수|진행)?\s*(기간|일정|마감)/, strip = s => s.replace(/[\p{Extended_Pictographic}\p{RI}\u{1F3FB}-\u{1F3FF}\uFE0F\u20E3\u200b-\u200d]/gu, ' ').replace(/#(?=[가-힣a-z0-9_])/gi, '').replace(/[★☆♥♡◆◇■□▶►▷●○※✔✓✅‼⁉~]+(?=\s|$)|^[\s★☆♥♡◆◇■□▶►▷●○※✔✓•·\-–—*]+/gu, ' ').replace(/\s+/g, ' ').trim();
/** 채널 이름을 부르기 좋게 줄인다: '외교부 Ministry of Foreign Affairs, Korea' → '외교부' */
export const shortName = raw => { const ko = s => (s.match(/[가-힣]/g) || []).length >= 2, whole = raw.replace(/\s*(공식)?\s*(유튜브|YouTube)?\s*(공식)?\s*(채널)?$/i, '').trim() || raw, s = whole.split(/\s*[|┃│ㅣ_,(（·]\s*|\s+-\s+/).find(ko) || whole, t = s.replace(/\s+[A-Za-z][A-Za-z\s'&.\-]{3,}$/, '').trim(); return ko(t) ? t : s; };
/** 이벤트 이름 다듬기: 짝이 안 맞는 괄호, 겹친 낱말, 전체를 감싼 괄호 */
const neat = s => { s = s.replace(/[(\[]\s*(댓글\s*참고|진행\s*중)\s*[)\]]/g, ' ').replace(/([\[(【])\s+/g, '$1').replace(/\s+([\])】])/g, '$1').replace(/[(\[](이벤트)\s*있음!?[)\]]/, '[$1]').replace(/^이벤트\s*\]\s*/, '[이벤트] ').replace(/(이벤트)(\s*이벤트)+/g, '$1'); for (const [a, b] of ['[]', '()', '【】']) { const n = s.split(a).length - s.split(b).length; if (n > 0) s = s.replace(new RegExp(`\\${a}(?=[^\\${b}]*$)`), ' '); if (n < 0) s = s.replace(new RegExp(`^([^\\${a}]*)\\${b}`), '$1 '); } return s.replace(/\*{2,}/g, '').replace(/^\[([^\[\]]+)\]([!.\s]*)$/, '$1$2').replace(/\s+/g, ' ').trim(); };
/**
 * 설명에서 이벤트를 적은 부분만 남긴다. 영상 소개가 앞에 길게 붙고 그 아래에 이벤트가 적히는 일이 많다
 * → { title: 이벤트 이름, lines } 또는 null
 */
export function eventPart(v) {
  const raw = joinCells(v.text.replace(/\r/g, '').split('\n').map(strip).filter(s => s && !/^[-─—=_*\s]+$/.test(s)).join('\n')).split('\n'), when = raw.findIndex((l, i) => PERIOD.test(l) && findDates(longYear(l), new Date(v.at)).length && !/전시|공연|상영|판매|할인|배송/.test(l) && raw.slice(Math.max(0, i - 25), i + 20).some(x => EV.test(x)));
  if (when < 0) return null;
  // 기간이 적힌 줄에서 위로 올라가며 이벤트 이름을 찾는다
  let from = -1; for (let i = when; i >= Math.max(0, when - 25); i--) { const l = raw[i]; if (l.length >= 6 && l.length <= 60 && HEAD.test(l) && !LABEL.test(l.replace(HEAD, '')) && !/^https?:/.test(l)) { from = i; break; } }
  const ko = s => neat(s.replace(/event/gi, '이벤트').replace(/!{2,}/g, '!')), own = strip(v.title.replace(/(\s*#[^\s#\])】]+){2,}|\s#[^\s#\])】]+\s*$/g, ' ').replace(/[\[(【]\s*[\])】]/g, ' ')), t = EV.test(own) ? own : EV.test(v.title) ? `[이벤트] ${own}` : '';
  const named = from >= 0 ? ko(raw[from].replace(/^[\[(【]\s*[\])】]\s*/, '').replace(/^\d{1,2}[.)]\s*/, '')) : t ? ko(t) : null, who = shortName(v.channel), plain = s => s.replace(/이벤트|event|유튜브|댓글|퀴즈|참여|안내|[^가-힣a-z0-9]/gi, '');
  const title = (named && named.length >= 8 && named.length <= 70 && plain(named).length >= 4 ? named : `${who} 유튜브 ${/댓글/.test(raw.slice(Math.max(0, when - 12), when + 25).join(' ')) ? '댓글 ' : ''}이벤트`).slice(0, 70);
  return { title, lines: raw.slice(from >= 0 ? from : Math.max(0, when - 12), when + 25) };
}
const CLOSED = /^[^가-힣a-z0-9]*(이벤트\s*)?(마감|종료|완료)(되었|됐|했|\s*[\])】>!:]|\s*$)|[\[(【<][^\])】>]{0,12}(마감|종료)\s*[\])】>]/i;
/** extractEvent와 같은 모양으로 돌려준다: 자동 게시(auto.js)가 홈페이지 글과 똑같이 판정한다 */
export function readVideo(v) {
  const at = new Date(v.at), out = { url: watchUrl(v.id), final_url: watchUrl(v.id), ok: true, http_status: 200, notes: [], fields: { host: v.channel.slice(0, 30) }, evidence: { host: '유튜브 채널 이름', title: '영상 설명' }, candidates: { deadline: [], winners: [] }, conditions: [], video: { title: v.title, at: v.at, channel_id: v.channel_id } };
  const p = eventPart(v); if (!p) { out.fields.title = v.title; out.manual = true; out.notes.push({ level: 'warn', text: '영상 설명에 이벤트 기간이 적혀 있지 않아요. 영상을 보고 입력해 주세요.' }); return out; }
  // 해가 안 적힌 날짜는 영상을 올린 날을 기준으로 읽어 해를 붙여 둔다 ('12/31 ~ 1/13' → '2026.12.31 ~ 2027.01.13')
  const year = l => { if (!PERIOD.test(l) && !/발표/.test(l)) return l; const s = longYear(l), d = findDates(s, at); let i = 0; return s.replace(/(?:(20\d{2})\s*[.\-/년]\s*)?(\d{1,2})\s*(?:[.\-/]|월)\s*(\d{1,2})(?:\s*일)?/g, m => { const x = d[i]; const n = m.match(/(\d{1,2})\s*(?:[.\-/]|월)\s*(\d{1,2})(?:\s*일)?$/); return x && n && +x.slice(5, 7) === +n[1] && +x.slice(8) === +n[2] ? (i++, x.replaceAll('-', '.')) : m; }); };
  const lines = p.lines.map(l => PERIOD.test(l) ? l.replace(/\s*[(（][^)）]*(안내|발표|DM|발송|공지|연락|지급)[^)）]*[)）]/g, '') : l).map(year), closed = [v.title, p.title, p.lines[0] || ''].some(x => CLOSED.test(x)); if (closed) lines.push('이벤트가 종료되었습니다'); // 주최 측이 제목에 '(마감)'이라고 덧붙인 것
  out.fields.title = p.title; analyzeLines(out, lines.filter(l => l.length >= 4 && l.length <= 400), p.title, at);
  const has = new Set(out.conditions.map(c => c.name)); for (const [name, re] of [['팔로우', /구독(?!자\s*(여러분|님))/], ['댓글', /댓글/], ['설문', /구글\s?폼|네이버\s?폼|참여\s?폼|forms\.gle|docs\.google\.com\/forms|form\.naver/]]) { const l = !has.has(name) && lines.find(x => re.test(x)); if (l) out.conditions.push({ name, line: l.slice(0, 120) }); }
  if (v.channel) out.fields.host = v.channel.slice(0, 30); out.text_len = lines.join('\n').length;
  Object.defineProperty(out, 'text', { value: `${p.title}\n게시일 ${kst(v.at).replaceAll('-', '.')}\n${lines.join('\n')}`, enumerable: false });
  return out;
}
/** 주소로 영상 하나 읽기 (운영자 도구와 자동 게시가 쓴다). 없어진 영상이면 404 */
export async function extractVideo(url) { const id = videoId(url), v = (await videos([id])).get(id); return v ? readVideo(v) : { url, final_url: url, ok: false, http_status: 404, notes: [{ level: 'error', text: '없어졌거나 비공개로 바뀐 영상이에요' }], fields: {}, evidence: {}, candidates: { deadline: [], winners: [] }, conditions: [] }; }

/** 이벤트로 보이는 영상이면 확인 대기에 넣는다. 올릴지는 자동 게시가 정한다 → 넣은 번호 또는 null */
export function takeVideo(v, today) {
  const r = readVideo(v), f = r.fields; if (r.manual || /이벤트가 종료되었습니다$/.test(r.text) || !f.deadline || f.deadline < today || f.deadline > kst(new Date(Date.parse(today) + 100 * DAY).toISOString()) || !/추첨|당첨|경품|선착순|증정|드립니다|드려요/.test(r.text)) return null;
  if (FORBID.test(`${v.channel} ${v.title} ${r.text}`)) return null; const link = watchUrl(v.id);
  // 영상마다 같은 이벤트를 적는 채널이 있다: 같은 채널에서 마감일이 같으면 하나만
  if (db.prepare("SELECT 1 FROM events WHERE link = ? OR (source = 'youtube' AND host = ? AND deadline = ?)").get(link, f.host, f.deadline)) return null;
  const now = new Date().toISOString(), x = db.prepare(`INSERT INTO events (kind,source,ext_id,title,raw_title,host,benefit,method,deadline,announce_date,winners,conditions,link,found_link,review,posted_at,link_checked_at)
    VALUES ('event','youtube',?,?,?,?,?,?,?,?,?,?,?,?,'pending',?,?) ON CONFLICT(source,ext_id) DO NOTHING`).run(createHash('sha1').update(link).digest('hex').slice(0, 20), f.title, v.title, f.host, f.benefit || null, f.method || null, f.deadline, f.announce_date || null, f.winners || null, r.conditions.map(c => c.name).join(',') || null, link, link, now, now);
  return Number(x.changes) ? Number(x.lastInsertRowid) : null;
}

let busy = false;
/** 채널을 여섯 시간에 한 번 확인한다. 처음 보는 채널은 최근 30일 영상까지, 그 뒤로는 새 영상만 */
export async function runYoutube(today, { limit = 300 } = {}) {
  if (busy || !ytReady() || Date.now() < stopUntil) return { skipped: true }; busy = true; const n = { looked: 0, added: 0, failed: 0 };
  try {
    const q = db.prepare('SELECT * FROM yt_channels WHERE active = 1 AND (last_checked IS NULL OR last_checked < ?) ORDER BY last_checked IS NOT NULL, last_checked LIMIT ?').all(new Date(Date.now() - EVERY_H * 3600_000).toISOString(), limit);
    for (const c of q) {
      const now = new Date().toISOString();
      try {
        const l = await uploads(c.id), since = c.last_video || new Date(Date.now() - 30 * DAY).toISOString(); let add = 0;
        for (const v of l) if (v.id && v.at > since && takeVideo(v, today)) add++;
        db.prepare('UPDATE yt_channels SET last_checked = ?, last_error = NULL, last_video = ?, name = COALESCE(?, name), added = added + ? WHERE id = ?').run(now, l.map(v => v.at).sort().at(-1) || c.last_video, l[0]?.channel || null, add, c.id); n.looked++; n.added += add;
      } catch (e) { if (!(e instanceof YtError) || e.status) db.prepare('UPDATE yt_channels SET last_checked = ?, last_error = ?, active = CASE WHEN ? = 404 AND last_error IS NOT NULL THEN 0 ELSE active END WHERE id = ?').run(now, String(e.message).slice(0, 80), e.status || 0, c.id); n.failed++; if (Date.now() < stopUntil || (e instanceof YtError && !e.status)) break; }
      await new Promise(z => setTimeout(z, 150));
    }
    await refresh(); return n;
  } finally { busy = false; }
}
/** 저장해 둔 영상 자료를 일주일마다 새로 받는다. 없어진 영상에서 온 글자는 지우고 내린다 */
export async function refresh() {
  const old = db.prepare("SELECT id, link FROM events WHERE source = 'youtube' AND COALESCE(link_checked_at, '') < ? AND link IS NOT '' ORDER BY link_checked_at LIMIT 200").all(new Date(Date.now() - 7 * DAY).toISOString()).filter(e => videoId(e.link)); let gone = 0;
  for (let i = 0; i < old.length; i += 50) { const part = old.slice(i, i + 50), m = await videos(part.map(e => videoId(e.link))), now = new Date().toISOString();
    for (const e of part) { const v = m.get(videoId(e.link)); if (v) db.prepare('UPDATE events SET raw_title = ?, host = ?, link_checked_at = ? WHERE id = ?').run(v.title, v.channel.slice(0, 30), now, e.id);
      else { db.prepare("UPDATE events SET title = '없어진 영상의 이벤트', raw_title = NULL, summary = NULL, auto_note = NULL, hidden = 1, review = 'rejected', reject_reason = '이미 종료', link_status = 'dead', link_checked_at = ?, reviewed_at = COALESCE(reviewed_at, ?) WHERE id = ?").run(now, now, e.id); gone++; } } }
  return { looked: old.length, gone };
}
export const ytStats = () => ({ ready: ytReady(), spent: spent(), per_day: PER_DAY, channels: db.prepare('SELECT COUNT(*) n FROM yt_channels WHERE active = 1').get().n, resting: Date.now() < stopUntil, items: db.prepare('SELECT * FROM yt_channels ORDER BY active DESC, added DESC, hits DESC, name').all() });
/** 채널 주소(@이름, /channel/…, /user/…)를 등록한다 */
export async function addChannel(raw) {
  const k = decodeURIComponent(String(raw).trim().replace(/^https?:\/\/(www\.|m\.)?youtube\.com\//i, '').split(/[?#]/)[0]), p = k.split('/'), by = /^UC[\w-]{22}$/.test(k) ? { id: k } : p[0] === 'channel' ? { id: p[1] } : p[0] === 'user' ? { forUsername: p[1] } : p[0].startsWith('@') ? { forHandle: p[0] } : null; if (!by) throw new YtError('채널 주소를 넣어 주세요');
  const x = (await call('channels', { part: 'id,snippet', fields: 'items(id,snippet/title)', ...by })).items?.[0]; if (!x) throw new YtError('채널을 찾지 못했어요');
  db.prepare('INSERT INTO yt_channels (id, name) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET active = 1, name = excluded.name').run(x.id, x.snippet.title); return { id: x.id, name: x.snippet.title };
}
