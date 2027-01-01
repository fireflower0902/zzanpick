// 유튜브: 이벤트를 자주 여는 채널만 골라 공식 API(YouTube Data API v3)로 새 영상의 설명을 읽는다. 키(YOUTUBE_API_KEY)가 없으면 아무것도 하지 않는다.
// 지키는 것: 영상 제목은 고치지 않고 유튜브에서 온 것임을 화면에 적는다 · 받은 자료는 일주일마다 새로 받고 없어진 영상의 자료는 지운다(규정은 30일)
//           이벤트가 아닌 영상은 저장하지 않는다 · 하루 쓰는 점수에 한도를 둔다 · 페이지를 직접 긁지 않는다
import { createHash } from 'node:crypto';
import { db } from '../db.js';
import { analyzeLines, findDates, longYear, joinCells, FORBID } from './extract.js';

db.exec(`CREATE TABLE IF NOT EXISTS yt_channels (
  id TEXT PRIMARY KEY, name TEXT, active INTEGER NOT NULL DEFAULT 1, hits INTEGER NOT NULL DEFAULT 0,   -- id: UC… · hits: 고를 때 지난 1년 동안 본 이벤트 수
  last_checked TEXT, last_video TEXT, last_error TEXT, added INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')))`);

// 새로 찾은 채널. 이름과 본보기 영상 하나만 적어 두고 30일이 지나면 지운다 (added: 저절로 등록 · new: 운영자가 정함 · skip: 안 씀)
db.exec(`CREATE TABLE IF NOT EXISTS yt_found (id TEXT PRIMARY KEY, name TEXT, subs INTEGER, sample TEXT, video TEXT, status TEXT NOT NULL DEFAULT 'new', found_at TEXT NOT NULL DEFAULT (datetime('now')))`);

// 이벤트가 세 번 미만이던 채널은 열두 시간마다 본다
const PER_DAY = 5000, SEARCH_DAY = 60, EVERY_H = 6, SLOW_H = 12, OFTEN = 3, DAY = 86400_000, kst = iso => new Date(Date.parse(iso) + 9 * 3600_000).toISOString().slice(0, 10);
const get = k => db.prepare('SELECT value FROM settings WHERE key = ?').get(k)?.value ?? null, set = (k, v) => db.prepare('INSERT INTO settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(k, String(v));
export const ytReady = () => !!process.env.YOUTUBE_API_KEY;
const ptDay = () => new Date(Date.now() - 8 * 3600_000).toISOString().slice(0, 10); // 유튜브 한도는 미국 서부 시각 자정(한국 오후 네다섯 시)에 풀린다
/** 오늘 쓴 점수. 한도가 풀리면 0부터 */
export const spent = () => { const [d, n] = (get('yt_units') || '').split(' '); return d === ptDay() ? +n : 0; };
let stopUntil = 0;
export class YtError extends Error { constructor(why, status) { super(why); this.status = status; } }

/** 공식 API 한 번 부르기. 한도를 다 썼거나 키에 문제가 있으면 여섯 시간 쉰다 */
async function call(path, params) {
  if (!ytReady()) throw new YtError('키가 없어요'); if (Date.now() < stopUntil) throw new YtError('쉬는 중'); if (spent() >= PER_DAY) throw new YtError('오늘 쓸 점수를 다 썼어요');
  if (path !== 'search') set('yt_units', `${ptDay()} ${spent() + 1}`);
  const r = await fetch(`https://www.googleapis.com/youtube/v3/${path}?${new URLSearchParams(params)}`, { headers: { 'X-Goog-Api-Key': process.env.YOUTUBE_API_KEY }, signal: AbortSignal.timeout(15_000) }), j = await r.json().catch(() => ({}));
  if (r.ok) return j; const why = j.error?.errors?.[0]?.reason || `HTTP ${r.status}`;
  if (path === 'search') throw new YtError(why, r.status); // 검색 한도(하루 100번)는 다른 읽기와 따로 센다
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
const CLOSED = /^[^가-힣a-z0-9]*(이벤트\s*)?(마감|종료|완료)(되었|됐|했|\s*[\])】>!:]|\s*$)|[\[(【<][^\])】>]{0,12}(마감|종료)\s*[\])】>]|^[^가-힣a-z0-9]*이벤트\s*종료(?!\s*(후|시|일|까지|되면|전))/i;
/** extractEvent와 같은 모양으로 돌려준다: 자동 게시(auto.js)가 홈페이지 글과 똑같이 판정한다 */
export function readVideo(v) {
  const at = new Date(v.at), out = { url: watchUrl(v.id), final_url: watchUrl(v.id), ok: true, http_status: 200, notes: [], fields: { host: v.channel.slice(0, 30) }, evidence: { host: '유튜브 채널 이름', title: '영상 설명' }, candidates: { deadline: [], winners: [] }, conditions: [], video: { title: v.title, at: v.at, channel_id: v.channel_id } };
  const p = eventPart(v); if (!p) { out.fields.title = v.title; out.manual = true; out.notes.push({ level: 'warn', text: '영상 설명에 이벤트 기간이 적혀 있지 않아요. 영상을 보고 입력해 주세요.' }); return out; }
  // 해가 안 적힌 날짜는 영상을 올린 날을 기준으로 읽어 해를 붙여 둔다 ('12/31 ~ 1/13' → '2026.12.31 ~ 2027.01.13')
  const year = l => { if (!PERIOD.test(l) && !/발표/.test(l)) return l; const s = longYear(l), d = findDates(s, at); let i = 0; return s.replace(/(?:(20\d{2})\s*[.\-/년]\s*)?(\d{1,2})\s*(?:[.\-/]|월)\s*(\d{1,2})(?!\s*(?:등|위|명|편|회))(?:\s*일)?/g, m => { const x = d[i]; const n = m.match(/(\d{1,2})\s*(?:[.\-/]|월)\s*(\d{1,2})(?:\s*일)?$/); return x && n && +x.slice(5, 7) === +n[1] && +x.slice(8) === +n[2] ? (i++, x.replaceAll('-', '.')) : m; }); };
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
    const q = db.prepare('SELECT * FROM yt_channels WHERE active = 1 AND (last_checked IS NULL OR last_checked < CASE WHEN hits + added >= ? THEN ? ELSE ? END) ORDER BY last_checked IS NOT NULL, last_checked LIMIT ?').all(OFTEN, ...[EVERY_H, SLOW_H].map(h => new Date(Date.now() - h * 3600_000).toISOString()), limit);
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
// ── 새 채널 찾기 ──
const TOPIC = '시청 공식|군청 공식|구청 공식|도청 공식|교육청|공사|공단|진흥원|문화재단|관광재단|박물관 미술관|도서관|의회|국립|연구원|협회|중앙부처 정부|은행|카드|보험|화장품|식품|음료|치킨|커피|편의점|마트|백화점|전자|자동차|타이어|통신|아파트 건설|항공|호텔 리조트|여행|패션|신발|아웃도어|제약|건강기능식품|출판사|교육 기업|가구|반려동물|육아 유아|골프|놀이공원|에너지 정유|화학|중공업 조선|그룹|보일러|생활용품|제과|유업 우유|라면|주방|국방 병무|소방 경찰|청년센터|복지재단|체육회|농협 축협|항만 공항|철도 교통|전력 발전|환경|안전|공공기관|문화예술회관|수목원 공원|과학관|대학교|게임|영화|공연|방송|쇼핑몰|배달|렌터카|안경|침대 매트리스|문구|완구|스포츠 구단|재단|상공회의소|농업 수산|축제|시장 상권'.split('|');
const MIX = /쌀먹|앱테크|이벤트\s*(정보|소개|모음|레이더|추천|공유)|꿀정보|무료\s*(경품|이벤트)|기프티콘\s*(정보|모음)|공짜|줍줍|체험단|당첨\s*(꿀팁|후기)/, AVOID = /증권|투자|자산운용|ETF|저축은행|병원|의원|치과|한의|안과|피부|성형|대출|코인|토토|카지노|렌트|리스|중고차|부동산|분양|변호사|법무|교회|소주|맥주|담배|유심|포켓몬|TCG|NFT/i;
const PUBLIC = /(특별시|광역시|특별자치|도청|시청|군청|구청|의회|교육청|공사|공단|진흥원|연구원|평가원|기술원|관리원|보전원|안전원|정보원|개발원|중재원|서비스원|가족센터|문화원|박물관|미술관|도서관|과학관|기념관|자원관|위원회|재단|공제회|중앙회|대학교)|^(국립|시립|구립|대한민국|서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충북|충남|전북|전남|경북|경남|제주)|^[가-힣]{2,4}(시|군|구|도|부|처|청)(\s|$|TV)/;
/** 채널 이름과 소개글로 나눈다: 'public' 공공기관 · 'official' 회사 공식 채널 · 'mix' 남의 이벤트를 소개하는 곳 · 'avoid' 올리지 않는 업종 · null 모르겠음(운영자가 정함) */
export function kindOf(name, about = '', subs = 0) {
  if (MIX.test(`${name} ${about}`)) return 'mix'; if (AVOID.test(name)) return 'avoid'; const ad = /(협찬|광고|제휴|콜라보|비즈니스)\s*(및\s*[가-힣]+\s*)?문의|@(gmail|naver|daum|hanmail)\./i.test(about);
  if (PUBLIC.test(name.trim()) && !ad) return 'public'; return !ad && subs >= 3000 && /공식\s*(유튜브|유투브|채널|계정|youtube)|official\s*(youtube|channel)|(그룹|회사|기업|브랜드)[^\n]{0,20}(채널|유튜브)입니다/i.test(about) ? 'official' : null;
}
let finding = false;
/** 하루 한 번, 업종과 기관을 바꿔 가며 이벤트 영상을 검색해 모르던 채널을 찾는다. 기준에 맞는 이벤트를 실제로 연 곳만 남긴다 */
export async function discover(today, { max = SEARCH_DAY } = {}) {
  if (finding || !ytReady() || get('yt_search_day') === ptDay()) return { skipped: true }; finding = true; const n = { searched: 0, added: 0, asked: 0 };
  try {
    db.prepare("DELETE FROM yt_found WHERE found_at < datetime('now','-30 days')").run(); const { judge } = await import('../auto.js'), ids = new Set(), known = id => db.prepare('SELECT 1 FROM yt_channels WHERE id = ? UNION SELECT 1 FROM yt_found WHERE id = ?').get(id, id); let at = +(get('yt_topic') || 0);
    for (; n.searched < max; n.searched++, at++) {
      let j; try { j = await call('search', { part: 'snippet', type: 'video', maxResults: 50, regionCode: 'KR', relevanceLanguage: 'ko', q: `${TOPIC[at % TOPIC.length]} ${['이벤트 당첨자 발표 경품', '댓글 이벤트 기간 추첨', '구독 이벤트 참여방법 네이버폼'][Math.floor(at / TOPIC.length) % 3]}`, publishedAfter: new Date(Date.now() - 60 * DAY).toISOString().slice(0, 19) + 'Z', fields: 'items(id/videoId,snippet(channelId,title,description))' }); } catch (e) { if (!n.searched) throw e; break; }
      for (const x of j.items || []) if (x.id?.videoId && /이벤트|event|추첨|경품|당첨|증정|퀴즈/i.test(x.snippet.title + x.snippet.description) && !known(x.snippet.channelId)) ids.add(x.id.videoId); await new Promise(z => setTimeout(z, 200));
    }
    set('yt_search_day', ptDay()); set('yt_topic', at); const hit = new Map(), all = [...ids];
    for (let i = 0; i < all.length; i += 50) for (const v of (await videos(all.slice(i, i + 50))).values()) { const r = readVideo(v), day = kst(v.at); if (r.manual || !(r.fields.deadline >= day) || !judge({ title: r.fields.title, host: r.fields.host, source: 'youtube' }, r, day).ok) continue; const h = hit.get(v.channel_id) || { n: 0, live: [] }; h.n++; h.title = r.fields.title; h.video = v.id; if (r.fields.deadline >= today) h.live.push(v); hit.set(v.channel_id, h); }
    const cs = [...hit.keys()];
    for (let i = 0; i < cs.length; i += 50) for (const c of (await call('channels', { part: 'snippet,statistics', id: cs.slice(i, i + 50).join(','), maxResults: 50, fields: 'items(id,snippet(title,description),statistics/subscriberCount)' })).items || []) {
      const h = hit.get(c.id), subs = +c.statistics?.subscriberCount || 0, k = kindOf(c.snippet.title, c.snippet.description || '', subs), st = k === 'public' || k === 'official' ? 'added' : k ? 'skip' : 'new';
      db.prepare('INSERT INTO yt_found (id, name, subs, sample, video, status) VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING').run(c.id, c.snippet.title, subs, h.title, h.video, st);
      if (st === 'added') { db.prepare('INSERT INTO yt_channels (id, name, hits) VALUES (?,?,?) ON CONFLICT(id) DO NOTHING').run(c.id, c.snippet.title, h.n); n.added++; for (const v of h.live) takeVideo(v, today); } else if (st === 'new') n.asked++;
    }
    return n;
  } finally { finding = false; }
}
/** 운영자가 후보를 더하거나 뺀다 */
export function settle(id, yes) { const f = db.prepare('SELECT * FROM yt_found WHERE id = ?').get(id); if (!f) throw new YtError('없는 후보예요'); db.prepare('UPDATE yt_found SET status = ? WHERE id = ?').run(yes ? 'added' : 'skip', id); if (yes) db.prepare('INSERT INTO yt_channels (id, name, hits) VALUES (?,?,1) ON CONFLICT(id) DO UPDATE SET active = 1').run(id, f.name); return { name: f.name }; }
export const ytStats = () => ({ found: db.prepare("SELECT * FROM yt_found WHERE status = 'new' ORDER BY subs DESC LIMIT 200").all(), auto_week: db.prepare("SELECT COUNT(*) n FROM yt_found WHERE status = 'added' AND found_at > datetime('now','-7 days')").get().n, ready: ytReady(), spent: spent(), per_day: PER_DAY, channels: db.prepare('SELECT COUNT(*) n FROM yt_channels WHERE active = 1').get().n, resting: Date.now() < stopUntil, items: db.prepare('SELECT * FROM yt_channels ORDER BY active DESC, added DESC, hits DESC, name').all() });
/** 채널 주소(@이름, /channel/…, /user/…)를 등록한다 */
export async function addChannel(raw) {
  const k = decodeURIComponent(String(raw).trim().replace(/^https?:\/\/(www\.|m\.)?youtube\.com\//i, '').split(/[?#]/)[0]), p = k.split('/'), by = /^UC[\w-]{22}$/.test(k) ? { id: k } : p[0] === 'channel' ? { id: p[1] } : p[0] === 'user' ? { forUsername: p[1] } : p[0].startsWith('@') ? { forHandle: p[0] } : null; if (!by) throw new YtError('채널 주소를 넣어 주세요');
  const x = (await call('channels', { part: 'id,snippet', fields: 'items(id,snippet/title)', ...by })).items?.[0]; if (!x) throw new YtError('채널을 찾지 못했어요');
  db.prepare('INSERT INTO yt_channels (id, name) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET active = 1, name = excluded.name').run(x.id, x.snippet.title); return { id: x.id, name: x.snippet.title };
}
