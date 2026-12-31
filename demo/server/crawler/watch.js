// 원본에서 바로 후보 만들기: (1) 링크 여러 개 한 번에 (2) 공식 이벤트 목록 페이지에서 새 링크 찾기
// 커뮤니티를 거치지 않으므로 처음부터 원본 주소를 가진다. 게시는 여전히 운영자가 확인한 뒤에만 한다. (docs/ADMIN.md)
import { createHash } from '../../shim/crypto.js';
import { db } from '../db.js';
import { extractEvent, findDates, coreTitle, assertPublicHost, readCapped, decode, clean, FORBID, postedOn, staleYears } from './extract.js';
import { robotsAllows, USER_AGENT, sleep, turn } from './fetch.js';

const EVENT_WORD = /이벤트|응모|경품|퀴즈|당첨|추첨|선착순|기프티콘|챌린지|서포터즈|event|promotion/i;
const NOT_EVENT = /당첨자|수상자|당첨\s*(후기|인증)|당첨\s*!|^(완료|종료|마감)(\s|$)|내가\s*(응모|당첨)|공지\/이벤트|이벤트\s*&\s*설문|결과\s*(발표|안내)|이벤트\s*(문의|기획|대행|신청하기|참여방법)|^(진행\s*중인?|현재|전체|모든|새로운)\s*이벤트\s*(\(\s*\d*\s*\)|\d+)?$|종료|지난|마감된|목록|더\s*보기|이용약관|개인정보|로그인|공지사항$|^이벤트$|^(진행\s*중인?\s*)?이벤트\s*(안내|전체|바로가기|게시판|보러가기)?$|^(이벤트|공연|공모전|뉴스|소식|혜택|행사|프로모션|공지)\s*[\/&·∙,]\s*[가-힣]{2,6}$|\d+\s*페이지$|^(이전|다음|처음|마지막|맨\s*(앞|뒤))\s*(\d+\s*)?페이지|^(공지|공지\s*사항|소식|뉴스)\s*(및|&|\/|·)\s*이벤트$|^event\s*이벤트$/i;
/** 끝난 글·당첨자 명단·메뉴인지. 목록 카드에는 설명까지 붙어 오므로 '당첨자 발표: 1/6', '소진 시 종료' 같은 안내 문구는 지우고, 긴 글은 앞(제목)과 끝(상태 표시)만 본다 */
export function notEvent(text) {
  if (!NOT_EVENT.test(text)) return false; if (text.length < 24 && !/\d/.test(text)) return true;
  const s = text.replace(/(당첨자?|선정자?)\s*(발표|공지|안내)\s*((일정|일자|일시|일|예정일?)\s*[:：]?|[:：])\s*(['’]?(20)?\d\d\s?[.\-\/년]\s?)?\d{1,2}\s?[.\-\/월]\s?\d{1,2}\s?일?\.?\s*(\([월화수목금토일]\))?/g, ' ').replace(/당첨자\s*(발표(일|일자|일시)?|인원|수)?\s*[:：]\s*(총\s*)?(\d+\s*명|추후|개별|별도)/g, ' ')
    .replace(/(소진|품절|마감|이벤트|행사)\s*(시까지|시|될\s*때)?\s*(조기\s*)?(까지|종료|마감)(\s*(시|시까지|될\s*수))+|(소진|품절|미달)\s*시\s*(까지|(조기\s*)?(종료|마감))|조기\s*(종료|마감)(될|\s*가능|\s*시)?/g, ' ').replace(/\s*(더|자세히|상세)\s*보기\s*$/, '').replace(/\s+/g, ' ').trim();
  if ((s.match(/[가-힣]/g) || []).length < 4) return true; return s.length <= 70 ? NOT_EVENT.test(s) : !EVENT_WORD.test(s.slice(0, 60)) || NOT_EVENT.test(s.slice(0, 60)) || /(종료|마감|지난\s*이벤트|발표\s*완료)\s*$/.test(s);
}
const NOT_PATH = /winner|apply(event)?list|mypage|\/faq|\/notice\/|goods_list|mall_list|shopbrand|\/board\/product\/|\/product\/(list|detail\.html|[^?]+\/\d+\/(category|display)\/)|password\.php/i;   // 당첨 후기·내 응모 내역·상품 진열대·상품 후기 같은 곳
const NOT_ORIGIN = /(^|\.)cafe\.(naver|daum)\.|supertoday|(^|\.)search\.(naver|daum)\./; // 단서로만 쓰는 곳은 읽지 않는다
const PER_CHECK = 10;            // 한 번에 읽는 새 글 수
export const EVERY_HOURS = 6;    // 손으로 등록한 페이지는 6시간에 한 번만

// 추적용 꼬리표를 뗀다. 화면 이동에 쓰는 #/… 은 남긴다
const norm = u => { const x = new URL(String(u).replace(/;jsessionid=[^?#]*/i, '')); if (!/^#[!/]/.test(x.hash)) x.hash = ''; const yt = /(^|\.)(youtube\.com|youtu\.be)$/.test(x.hostname); for (const k of [...x.searchParams.keys()]) if (/^(utm_|fbclid|igsh|gclid)/.test(k) || (yt && k === 'si')) x.searchParams.delete(k); return x.href; };
export const cleanLink = u => { try { const x = norm(String(u).trim()); return /^https?:/.test(x) ? x : null; } catch { return null; } };

/** '[2021년] … (~03/15까지)': 제목에는 지난 연도가 있고 마감일에는 연도가 없으면 지난 글이다. 바로 전 해는 연말 이벤트일 수 있어 그대로 둔다 */
export function oldTitle(title, deadline, by) {
  const y = [...String(title).matchAll(/(?<!\d)20[12]\d(?!\d|\s?(원|명|개|점|캐시|포인트))/g)].map(m => +m[0]);
  return !!(deadline && y.length && Math.max(...y) < +deadline.slice(0, 4) - 1 && !/(20)?\d\d\s?[.\-\/년]\s?\d{1,2}\s?[.\-\/월]\s?\d/.test(by || ''));
}
/** 링크 하나를 읽어 확인 대기에 넣는다 */
export async function addCandidate(rawUrl, source, today, fallbackTitle = '', { onlyDraw = false, sure = false, dated = false } = {}) {
  const url = cleanLink(rawUrl);
  if (!url) return { url: rawUrl, status: 'bad', text: '주소 형식이 아니에요' };
  if (NOT_ORIGIN.test(new URL(url).hostname)) return { url, status: 'bad', text: '카페나 앱의 글이 아니라 주최 측 주소를 넣어 주세요' };
  const known = u => db.prepare('SELECT id, title, review FROM events WHERE link = ? OR found_link = ? LIMIT 1').get(u, u);
  let dup = known(url);
  if (dup) return { url, status: 'dup', text: `이미 있어요 #${dup.id} ${dup.title}` };
  if (/종료된\s*이벤트/.test(fallbackTitle)) return { url, status: 'over', text: '목록에 끝났다고 적혀 있어요' };
  const r = await extractEvent(url); const f = r.fields; const link = r.final_url || url;
  dup = known(link); if (dup) return { url, status: 'dup', text: `이미 있어요 #${dup.id} ${dup.title}` };
  if (!r.ok && !r.manual) return { url, status: 'fail', text: r.notes[0]?.text || '읽지 못했어요' };
  // 목록 글자에 붙은 'D-07', '2026-12-01 ~ 2026-12-31'은 제목에서 떼고, 기간은 마감일로 쓴다
  let by = r.evidence?.deadline || ''; const whole = `${fallbackTitle} ${f.title || ''}`;
  const period = fallbackTitle.match(/\d{2,4}[.\-/]\s?\d{1,2}[.\-/]\s?\d{1,2}[.\s]*(\([^)]*\)\s*)?([~–-]\s*(\d{2,4}[.\-/]\s?)?\d{1,2}[.\-/]\s?\d{1,2}[.\s]*(\([^)]*\))?)?/)?.[0];
  if (period) { const end = findDates(period).at(-1) || null, range = /\d\D{0,8}[~–]|\d\s+-|-\s+\d/.test(period); /* 날짜 하나뿐이고 지났으면 작성일이다. 원본에서 읽은 날짜가 지났는데 목록의 기간이 남았으면 목록을 따른다 */ if (end && (end >= today ? !f.deadline || f.deadline < today : !f.deadline && range)) { f.deadline = end; by = period; } fallbackTitle = fallbackTitle.replace(period, ' ').replace(/\s*대상\s*:.*$/, ''); }
  fallbackTitle = fallbackTitle.replace(/^\s*(D-?\s?(\d+|DAY)|NEW|진행\s?중)\s*/i, '').replace(/\(\s*새\s*창\s*\)/g, '').replace(/\s*(이벤트\s*상세\s*정보|자세히\s*보기|바로가기).*$/, '').trim();
  const till = !f.deadline && fallbackTitle.match(/[~∼–]\s*(20\d\d\s?[.\-\/]\s?)?\d{1,2}\s?[.\/월]\s?\d{1,2}(?!\d)/)?.[0]; if (till) { f.deadline = findDates(till, new Date(today + 'T03:00:00Z')).at(-1) || null; by = till; // 제목의 (~12/31)
    const old = f.deadline && !/20\d\d/.test(till) ? staleYears(f.deadline, postedOn(String(r.text || '').split('\n').map(s => s.trim()).filter(Boolean), fallbackTitle)) : 0; if (old) f.deadline = String(+f.deadline.slice(0, 4) - old) + f.deadline.slice(4); }
  if (oldTitle(whole, f.deadline, by)) return { url, status: 'over', text: '제목에 지난 연도가 적혀 있어요' };
  if (f.deadline && f.deadline < today) return { url, status: 'over', text: `마감이 지났어요 (${f.deadline})` };
  if (/^\W{0,3}[\[(【<]\s*(이벤트\s*)?(마감|종료|완료)\s*[\])】>]/.test(fallbackTitle) || /^\W{0,3}[\[(【<]\s*(이벤트\s*)?(마감|종료|완료)\s*[\])】>]/.test(f.title || '')) return { url, status: 'over', text: '제목에 끝났다고 적혀 있어요' };
  const title = (coreTitle(fallbackTitle, r.text) || f.title || `${f.host || '이벤트'} (제목 확인 필요)`).slice(0, 80);
  if (FORBID.test(`${title} ${f.title || ''}`)) return { url, status: 'sale', text: `${title} · 올리지 않는 업종이에요` };
  if (onlyDraw && !r.manual && drawKind(title, r) === 'sale') return { url, status: 'sale', text: `${title} · 할인·판매 행사라 넣지 않았어요` };
  const blind = sure && (dated || !!period) && named(title, today) && (/robots/.test(r.notes?.[0]?.text || '') || (r.ok && r.text_len < 300)); // 글은 못 읽었지만 목록의 제목과 날짜로 이벤트가 분명한 것 → 사람이 확인
  if (sure && !blind && !sureDraw(title, r, today)) return { url, status: 'maybe', text: `${title} · 경품이나 마감일을 찾지 못해 넣지 않았어요` };
  const twin = !f.deadline && db.prepare("SELECT id FROM events WHERE title = ? AND link LIKE ? AND posted_at > ? LIMIT 1").get(title, `%//${new URL(link).hostname}/%`, new Date(Date.now() - 3 * 86400_000).toISOString()); // 지난 회차 글이 같은 제목으로 한꺼번에 들어오는 것
  if (twin) return { url, status: 'dup', text: `같은 제목이 방금 들어왔어요 #${twin.id} ${title}` };
  const now = new Date().toISOString();
  const x = db.prepare(`INSERT INTO events (kind,source,ext_id,title,raw_title,host,benefit,method,deadline,announce_date,winners,conditions,link,found_link,review,posted_at)
    VALUES ('event',?,?,?,?,?,?,?,?,?,?,?,?,?,'pending',?) ON CONFLICT(source,ext_id) DO NOTHING`)
    .run(source, createHash('sha1').update(link).digest('hex').slice(0, 20), title, title, f.host || null, f.benefit || null, f.method || null, f.deadline || null, f.announce_date || null, f.winners || null,
      r.conditions.map(c => c.name).join(',') || null, link, link, now);
  return { url, status: r.manual || blind ? 'manual' : 'ok', id: Number(x.lastInsertRowid), text: r.manual || blind ? `${title} · 직접 확인해야 해요` : title };
}

/** 지도에서 저절로 온 글은 응모형이 분명할 때만: 제목이 이벤트이고, 앞으로 남은 마감일이나 경품·발표일이 원본에 있을 때 */
const NOT_PRIZE = /입찰|계약|동호수|신입생|배정|분양|임대|채용|논문|특강|세미나|정답|대회\s*개최|제작|방영|예약|졸업|수강|장학|공모(전)?\s*(안내|공고)?$|다운(로드|받기)|신청합니다|참여합니다|(신청|접수)[이가]\s*완료|\.(pdf|hwpx?|jpe?g|png|zip)\b|[{}<>]/i;
export function sureDraw(title, r, today) {
  const f = r.fields || {}, live = f.deadline && f.deadline >= today; if (NOT_PRIZE.test(title)) return false;
  if (!/이벤트|퀴즈|경품|추첨|응모|기프티콘|증정|쿠폰|만족도|설문|소문내기|인증샷|룰렛|챌린지/.test(title)) return !!(live && f.benefit && (f.winners || f.method === '추첨') && /(이벤트|응모|참여)\s*기간/.test(r.evidence?.deadline || '')); // 제목은 평범해도 본문에 이벤트 기간·경품·추첨이 있는 글
  return live || !!(f.benefit && (f.winners || f.announce_date || f.method === '추첨'));
}
/** 본문 없이 제목만 보고도 이벤트라고 할 수 있는가 */
export function named(title, today) {
  if (title.length < 10 || NOT_PRIZE.test(title) || !/이벤트|(?<!스)퀴즈|경품|추첨|응모|증정|인증샷|기프티콘/.test(title)) return false;
  if (/당첨|결과|후기|현황|대기|명단|참여합니다|문학|응모원서|퀴즈\s*(쇼|대회)|구장|수영|할인|무이자|구매|강좌|강습|정답|종료|마감|입주|게시판|이전\s*페이지|(하기|보기|신청|확인|안내\s*문)\s*$|축제\s*개최|성료|개최\s*$/.test(title)) return false;
  const y = title.match(/20\d\d/g), m = title.match(/(?:^|[^\d])(\d{1,2})\s?월/), now = +today.slice(5, 7); if (y && !y.includes(today.slice(0, 4)) && !y.includes(String(+today.slice(0, 4) + 1)) && !(now === 1 && y.includes(String(+today.slice(0, 4) - 1)))) return false; // 1월에는 지난 연말에 시작한 이벤트도 있다
  return !m || (now - +m[1] + 12) % 12 <= 1 || (+m[1] - now + 12) % 12 <= 2; // 지난 달 이전의 '3월 이벤트'는 뺀다
}
/** 응모형인지 할인·판매 행사인지. 근거가 있을 때만 'draw', 본문이 그림뿐이라 알 수 없으면 'unknown'(사람이 본다) */
export function drawKind(title, r) {
  const f = r.fields || {};
  if (/추첨|경품|응모|퀴즈|댓글|소문내기|룰렛|복권|출석|인증샷|기대평|의견|설문|만족도\s*조사|공모|네이버\s?페이|기프티콘|(커피|모바일)\s*(쿠폰|상품권)|가입하고.*받/.test(title)) return 'draw';
  if (['추첨', '선착순', '전원'].includes(f.method) && (f.winners || f.announce_date) || (f.winners && f.announce_date)) return 'draw';
  if (/할인|사전\s*예약|1\s*\+\s*1|특가|신상|출시|모아보기|쿠폰|적립|제휴|콜라보|기획전|카드/.test(title)) return 'sale';
  return (r.text_len ?? 0) < 300 ? 'unknown' : f.method === '추첨' || f.announce_date ? 'draw' : 'sale';
}

export async function addMany(urls, source, today) {
  const out = []; const last = new Map();
  for (const u of urls) {
    let host = ''; try { host = new URL(u).hostname; } catch {}
    const wait = 1200 - (Date.now() - (last.get(host) || 0)); if (wait > 0) await sleep(wait); // 같은 사이트는 간격을 둔다
    try { out.push(await addCandidate(u, source, today)); } catch (e) { out.push({ url: u, status: 'fail', text: String(e.message || e) }); }
    last.set(host, Date.now());
  }
  return out;
}

// 글 목록의 모양: 숫자만 다른 주소끼리 한 묶음으로 본다
const shape = u => u.pathname.replace(/\d+/g, '#') + '?' + [...u.searchParams].filter(([k]) => !/page|pageindex|keyword|search/i.test(k)).map(([k, v]) => `${k}=${/\d/.test(v) || v.length > 24 ? '#' : v}`).sort().join('&');
/** 목록 페이지에서 이벤트로 보이는 링크만 고른다. only: 이벤트만 올라오는 게시판이면 제목에 '이벤트'가 없어도 글 목록을 통째로 본다. skip: 첫 화면에도 있는 주소(메뉴) · form: 지난번에 알아낸 글 주소의 모양 */
/** 그림이나 '자세히 보기'만 걸린 링크의 제목: 그림이면 뒤에, 단추면 앞에 적힌 글 (다른 링크를 넘어가지 않는다) */
const VAGUE = /^(자세히|더|내용|상세|바로)?\s*(보기|가기|참여(하기)?|신청(하기)?|응모(하기)?)?$|^(view|read|learn|see)?\s*(more|detail|details|go)?$/i;
function beside(html, from, to, before) {
  const cut = before ? html.slice(Math.max(0, from - 900), from).split(/<\/a>|<li\b|<tr\b|<article\b/i).at(-1) : html.slice(to, to + 900).split(/<a\b|<\/li>|<\/tr>|<\/article>/i)[0];
  const t = clean(cut.replace(/^[^<]*>/, '').replace(/<[^>]*$/, '').replace(/<[^>]+>/g, ' ')); const say = t.replace(/관리자|운영자|작성(자|일)|등록일|조회수?|이벤트\s*기간|[\d\s.,:~\-\/()]/g, ''); // 글쓴이와 날짜만 있으면 제목이 아니다
  return say.length >= 4 && t.length >= 6 && t.length <= 300 && /[가-힣]/.test(say) ? t.slice(0, 120) : '';
}
/** 지금 보는 게시판에 올라온 글의 주소인지: 게시판 이름 칸이 같고 글 번호가 있다 (그누보드·고도몰·메이크샵·카페24) */
export function sameBoard(raw, b) {
  const u = new URL(raw), id = b.searchParams.get('board_no') || b.pathname.match(/^\/board\/[^/]+\/(\d+)\/?$/)?.[1];
  if (id && new RegExp(`^/article/[^/]+/${id}/\\d+/?$`).test(u.pathname)) return true;
  return ['bo_table', 'bdId', 'code', 'board_no', 'bbsId'].some(k => b.searchParams.get(k) && b.searchParams.get(k) === u.searchParams.get(k)) && ['wr_id', 'sno', 'num1', 'no', 'nttId'].some(k => /^\d+$/.test(u.searchParams.get(k) || ''));
}
export function eventLinks(html, base, { only = false, skip = null, form = null } = {}) {
  const out = new Map(), rest = new Map(); const b = new URL(base); const go = scriptLinks(html, base); // onclick으로만 이동하는 목록
  html = html.replace(/<script\b[\s\S]*?<\/script>|<template\b[\s\S]*?<\/template>|<!--[\s\S]*?-->/gi, ''); // 화면 틀(${title} 같은)이 링크로 잡히지 않게
  for (const m of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const own = m[1].match(/href\s*=\s*["']([^"']+)["']/i)?.[1];
    const href = own && !/^(#|javascript:)/i.test(own) ? own : go(m[1]);
    if (!href || /^(#|javascript:|mailto:|tel:)/i.test(href)) continue;
    let u; try { u = new URL(norm(new URL(href.replace(/&amp;/g, '&'), b).href)); } catch { continue; }
    if (u.hostname.replace(/^(www|m)\./, '') !== b.hostname.replace(/^(www|m)\./, '') || u.href === norm(base)) continue;
    const alt = (m[2].match(/alt\s*=\s*["']([^"']{4,})["']/i)?.[1] || '').replace(/^.*\.(jpe?g|png|gif|webp)$/i, ''); // 파일 이름은 제목이 아니다
    let text = clean(m[2].replace(/<[^>]+>/g, ' ')) || clean(alt);
    if (VAGUE.test(text) && /\d/.test(u.pathname + u.search) && /event|evnt|evt|promotion|view|detail|read/i.test(u.pathname + u.search)) text = beside(html, m.index, m.index + m[0].length, !!text) || text;
    if (text.length < 6 || NOT_PATH.test(u.pathname) || /\$\{|\{\{|\{#|%7B/i.test(text + u.href) || notEvent(text) || FORBID.test(text)) continue;
    if (/\.(pdf|hwpx?|jpe?g|png|gif|zip|docx?|xlsx?)$|download/i.test(u.pathname)) continue; // 첨부파일
    if (!/\d|=/.test(u.pathname + u.search)) continue; // 글 번호가 없는 주소는 메뉴일 때가 많다
    if (!(EVENT_WORD.test(text) || /event|promotion/i.test(u.pathname))) { if (only && !skip?.has(u.href) && text.length >= 8 && /\d/.test(u.pathname + u.search)) { const k = shape(u); rest.has(k) || rest.set(k, new Map()); rest.get(k).set(u.href, text.slice(0, 140)); } continue; }
    if (!out.has(u.href)) out.set(u.href, text.slice(0, 140));
  }
  let used = null; if (only) { const seg = b.pathname.split('/').filter(Boolean)[0], near = [...rest].filter(([k, l]) => form ? k === form : [...l.keys()].every(x => sameBoard(x, b)) ? l.size >= 1 : l.size >= 3 && (!seg || k.startsWith('/' + seg.replace(/\d+/g, '#')))).sort((x, y) => y[1].size - x[1].size)[0]; if (near) { used = near[0]; for (const [u, t] of near[1]) if (!out.has(u)) out.set(u, t); } }
  return Object.assign([...out].map(([url, text]) => ({ url, text })), { form: used });
}

/** onclick="onDetail(584)" 처럼 함수로 이동하는 링크의 실제 주소를, 페이지 안의 그 함수에 적힌 대로 만든다 */
export function scriptLinks(html, base) {
  const cache = new Map();
  const esc = s => s.replace(/[$]/g, '\\$&');
  const plan = name => { // 함수 내용을 한 번만 읽는다
    if (cache.has(name)) return cache.get(name);
    const f = html.match(new RegExp(`(?:function\\s+${esc(name)}\\s*\\(|${esc(name)}\\s*=\\s*function\\s*\\()([^)]*)\\)\\s*\\{([\\s\\S]{0,700})`));
    let p = null;
    if (f) {
      const args = f[1].split(',').map(s => s.trim()).filter(Boolean); const end = f[2].search(/\n\s*(async\s+)?function\s/); const body = end > 0 ? f[2].slice(0, end) : f[2];
      const loc = body.match(/location(?:\.href)?\s*=\s*(["'`])([^"'`]*)\1\s*\+\s*(\w+)(?:\s*\+\s*(["'`])([^"'`]*)\4)?/);
      if (loc && args.includes(loc[3])) p = v => loc[2] + encodeURIComponent(v[args.indexOf(loc[3])] ?? '') + (loc[5] || '');
      else {
        const sets = [...body.matchAll(/(?:document\.(?:forms\.)?(\w+)\.(\w+)\.value\s*=\s*(\w+)|\$\(\s*["'](?:#|[^"']*name=['"]?)([\w-]+)['"]?\]?["']\s*\)\.val\(\s*(\w+)\s*\))/g)].map(s => ({ form: s[1], key: s[2] || s[4], arg: args.indexOf(s[3] || s[5]) })).filter(s => s.arg >= 0);
        const name2 = sets.find(s => s.form)?.form || body.match(/\$\(\s*["']#?(\w+)["']\s*\)\.(?:submit|attr)/)?.[1];
        const tag = name2 && [...html.matchAll(/<form\b[^>]*>/gi)].map(x => x[0]).find(t => new RegExp(`(?:name|id)=["']${name2}["']`).test(t));
        const act = body.match(/action["']?\s*[,=]\s*["']([^"']+)["']/)?.[1] || tag?.match(/action=["']([^"']+)["']/i)?.[1];
        if (sets.length && act) p = v => { const u = new URL(act, base); for (const s of sets) if (v[s.arg] != null) u.searchParams.set(s.key, v[s.arg]); return u.href; };
      }
    }
    cache.set(name, p); return p;
  };
  return attrs => {
    const c = attrs.match(/(?:javascript:\s*|onclick\s*=\s*["']\s*(?:javascript:)?\s*)(?:return\s+)?([\w$]+)\s*\(([^)]*)\)/i); if (!c) return null;
    const vals = c[2].split(',').map(s => s.trim().replace(/^(&#39;|&quot;|["'])|(&#39;|&quot;|["'])$/g, '')); if (!vals.some(v => /\d/.test(v))) return null;
    if (/^gd_btn_(board_)?view$/.test(c[1])) return /^\w+$/.test(vals[0]) && /^\d+$/.test(vals[1]) ? `/board/view.php?bdId=${vals[0]}&sno=${vals[1]}` : null; // 고도몰: 함수가 바깥 파일에 있어 정해진 주소를 쓴다
    return plan(c[1])?.(vals) || null;
  };
}

/** 링크 글자 가까이에 적힌 가장 늦은 날짜 (게시일이나 마감일). 주소 → 날짜 */
export function linkDates(html, links, today) {
  const txt = clean(html.replace(/<(script|style|template)\b[\s\S]*?<\/\1>|<!--[\s\S]*?-->/gi, ' ').replace(/<[^>]+>/g, ' ')), max = new Date(Date.parse(today) + 120 * 86400_000).toISOString().slice(0, 10), out = new Map();
  for (const x of links) { const i = txt.indexOf(x.text.slice(0, 30)); if (i < 0) continue; for (const d of txt.slice(Math.max(0, i - 80), i + x.text.length + 160).matchAll(/(20[12]\d)\s?[.\-/년]\s?(\d{1,2})\s?[.\-/월]\s?(\d{1,2})/g)) { const v = `${d[1]}-${d[2].padStart(2, '0')}-${d[3].padStart(2, '0')}`; if (+d[2] <= 12 && +d[3] <= 31 && v <= max && v > (out.get(x.url) || '')) out.set(x.url, v); } }
  return out;
}
/** 목록 글자에 적힌 기간의 끝날: '12/7 ~ 12/31', '(~1/15)', '2026.12.01 - 2026.12.31'. 없으면 null */
export function openUntil(text, today) {
  const m = [...text.matchAll(/(?:[~∼～]|\d\s*(?:\([^)]*\))?\s*[–-](?=\s*20\d\d))\s*((?:20)?\d\d\s?[.\-\/년]\s?)?(\d{1,2})\s?[.\-\/월]\s?(\d{1,2})(?!\d)/g)].at(-1); if (!m || +m[2] > 12 || +m[2] < 1 || +m[3] > 31 || +m[3] < 1) return null;
  const md = `${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`; if (m[1]) return `20${m[1].replace(/\D/g, '').slice(-2)}-${md}`; const y = +today.slice(0, 4), a = `${y}-${md}`; if (a < today) return (Date.parse(today) - Date.parse(a)) / 864e5 > 200 ? `${y + 1}-${md}` : a; // 12월에 보는 '~1/15'는 내년
  const from = text.slice(0, m.index + 1).match(/(\d{1,2})\s?[.\-\/월]\s?(\d{1,2})\D{0,8}$/), started = from && `${from[1].padStart(2, '0')}-${from[2].padStart(2, '0')}` <= today.slice(5); // 1월에 보는 '12/7 ~ 12/31'은 지난 연말, '1/1 ~ 12/31'은 올해
  return !started && (Date.parse(today) - Date.parse(`${y - 1}-${md}`)) / 864e5 < 100 ? `${y - 1}-${md}` : a;
}
const DRAW_TITLE = /이벤트|퀴즈|경품|추첨|응모|기프티콘|댓글|소문내기/; // 공지와 섞인 게시판에서는 이런 제목만

/** 다음 확인까지의 시간. 새 글이 없는 게시판은 점점 드물게 본다: 12시간 → 최대 이틀, 48시간 → 최대 이레. 새 글이 나오면 처음 간격으로 돌아간다 */
export const gapHours = p => { const h = p.every_h || EVERY_HOURS; return p.spot_id && p.quiet >= 2 ? Math.max(h, Math.min(h * 2 ** (p.quiet - 1), h <= 12 ? 48 : 168)) : h; };
/** 목록 페이지 하나 확인. 처음 볼 때는 예전 글을 '본 것'으로 표시만 하고, 요즘 글 몇 개만 후보로 만든다 */
export async function checkPage(page, today) {
  const first = !page.last_checked, ago = n => new Date(Date.parse(today) - n * 86400_000).toISOString().slice(0, 10);
  let error = null, links = [], added = 0, moved = 0; const results = [];
  try {
    let cur = new URL(page.url), res;
    for (let hop = 0; hop < 4; hop++) {
      await assertPublicHost(cur.hostname);
      if (!(await robotsAllows(cur.href))) throw new Error('robots.txt가 수집을 막고 있어요');
      await turn(cur.hostname); res = await fetch(cur, { redirect: 'manual', signal: AbortSignal.timeout(12000), headers: { 'User-Agent': USER_AGENT, Accept: 'text/html' } });
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) { cur = new URL(res.headers.get('location'), cur); continue; }
      break;
    }
    if (!res.ok) throw new Error(`사이트가 응답하지 않아요 (HTTP ${res.status})`);
    const html = decode(await readCapped(res), res.headers.get('content-type') || ''); links = eventLinks(html, cur.href, { only: !!page.form, form: page.form }); if (page.mixed) links = links.filter(l => DRAW_TITLE.test(l.text));
    if (!links.length) error = '이벤트 링크를 찾지 못했어요. 화면을 스크립트로 그리는 사이트일 수 있어요';
    const seen = db.prepare('SELECT status FROM watch_links WHERE page_id = ? AND url = ?'), open = l => { const e = openUntil(l.text, today); return !!e && e >= today && e <= new Date(Date.parse(today) + 120 * 86400_000).toISOString().slice(0, 10); };
    const mark = db.prepare('INSERT OR IGNORE INTO watch_links (page_id, url, status, title, seen_at) VALUES (?,?,?,?,?)'), when = linkDates(html, links, today); let undated = 0;
    const fresh = links.filter(l => !seen.get(page.id, l.url)).filter(l => { const d = when.get(l.url); if (open(l) || (d ? d >= ago(first ? 10 : 30) : !first || undated++ < 2)) return true; mark.run(page.id, l.url, 'old', l.text.slice(0, 120), new Date().toISOString()); return false; });
    moved = fresh.length;
    // 처음 등록할 때 날짜만 보고 넘긴 글 가운데, 기간이 남았거나 한 달 반 안에 올라온 응모형 글은 한 번씩 읽는다
    const again = first ? [] : links.filter(l => seen.get(page.id, l.url)?.status === 'old' && !NOT_PRIZE.test(l.text) && (open(l) || ((when.get(l.url) || '') >= ago(45) && DRAW_TITLE.test(l.text) && !(openUntil(l.text, today) < today && openUntil(l.text, today))))).slice(0, 5);
    const reread = new Set(again.map(l => l.url)), done = db.prepare('UPDATE watch_links SET status = ?, seen_at = ? WHERE page_id = ? AND url = ?');
    for (const l of [...fresh.slice(0, first ? 4 : PER_CHECK), ...again]) {
      await sleep(1500);
      let r; try { r = await addCandidate(l.url, 'watch', today, l.text, { onlyDraw: true, sure: !!page.spot_id, dated: when.has(l.url) }); } catch (e) { r = { status: 'fail', text: String(e.message || e) }; }
      if (reread.has(l.url)) done.run(r.status === 'fail' ? 'none' : r.status, new Date().toISOString(), page.id, l.url); // 다시 읽기는 한 번만
      else if (r.status !== 'fail') mark.run(page.id, l.url, r.status, l.text.slice(0, 120), new Date().toISOString()); // 실패한 것은 다음에 다시
      if (['ok', 'manual'].includes(r.status)) added++;
      results.push(r);
    }
  } catch (e) { error = String(e.message || e); }
  db.prepare('UPDATE watch_pages SET last_checked = ?, last_error = ?, last_links = ?, added = added + ?, quiet = ? WHERE id = ?').run(new Date().toISOString(), error, links.length, added, first || moved ? 0 : (page.quiet || 0) + 1, page.id);
  return { links: links.length, added, error, results };
}

let busy = false;
/** 확인할 때가 된 페이지를 서로 다른 사이트끼리 열두 곳씩 나란히 본다. 살아 있는 이벤트 게시판은 12시간, 나머지는 이틀에 한 번 (손으로 등록한 곳은 6시간) */
export async function runWatch(today, { limit = 400 } = {}) {
  if (busy) return; busy = true;
  try {
    const now = Date.now(), q = db.prepare('SELECT * FROM watch_pages WHERE active = 1 ORDER BY last_checked IS NOT NULL, every_h, last_checked').all().filter(p => !p.last_checked || now - Date.parse(p.last_checked) > gapHours(p) * 3600_000).slice(0, limit), on = new Set();
    await Promise.all(Array.from({ length: 12 }, async () => { for (;;) { const i = q.findIndex(p => !on.has(new URL(p.url).hostname)); if (i < 0) return; const [p] = q.splice(i, 1), h = new URL(p.url).hostname; on.add(h); try { await checkPage(p, today); } catch (e) { console.error('watch', p.id, e.message); } on.delete(h); } }));
  } finally { busy = false; }
}
