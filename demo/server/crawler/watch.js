// 원본에서 바로 후보 만들기: (1) 링크 여러 개 한 번에 (2) 공식 이벤트 목록 페이지에서 새 링크 찾기
// 커뮤니티를 거치지 않으므로 처음부터 원본 주소를 가진다. 게시는 여전히 운영자가 확인한 뒤에만 한다. (docs/ADMIN.md)
import { createHash } from '../../shim/crypto.js';
import { db } from '../db.js';
import { extractEvent, findDates, assertPublicHost, readCapped, decode, clean } from './extract.js';
import { robotsAllows, USER_AGENT, sleep } from './fetch.js';

const EVENT_WORD = /이벤트|응모|경품|퀴즈|당첨|추첨|선착순|기프티콘|챌린지|서포터즈|event|promotion/i;
const NOT_EVENT = /당첨자|수상자|당첨\s*(후기|인증)|당첨\s*!|^(완료|종료|마감)(\s|$)|내가\s*(응모|당첨)|공지\/이벤트|이벤트\s*&\s*설문|결과\s*(발표|안내)|종료|지난|마감된|목록|더\s*보기|이용약관|개인정보|로그인|공지사항$|^이벤트$|^(진행\s*중인?\s*)?이벤트\s*(안내|전체|바로가기)?$/;
const NOT_PATH = /winner|apply(event)?list|mypage|\/faq|\/notice\//i;   // 당첨 후기·내 응모 내역 같은 곳
const NOT_ORIGIN = /(^|\.)cafe\.(naver|daum)\.|supertoday|(^|\.)search\.(naver|daum)\./; // 단서로만 쓰는 곳은 읽지 않는다
const PER_CHECK = 10;            // 한 번에 읽는 새 글 수
export const EVERY_HOURS = 6;    // 같은 페이지는 6시간에 한 번만

// 추적용 꼬리표를 뗀다. 화면 이동에 쓰는 #/… 은 남긴다
const norm = u => { const x = new URL(String(u).replace(/;jsessionid=[^?#]*/i, '')); if (!/^#[!/]/.test(x.hash)) x.hash = ''; const yt = /(^|\.)(youtube\.com|youtu\.be)$/.test(x.hostname); for (const k of [...x.searchParams.keys()]) if (/^(utm_|fbclid|igsh|gclid)/.test(k) || (yt && k === 'si')) x.searchParams.delete(k); return x.href; };
export const cleanLink = u => { try { const x = norm(String(u).trim()); return /^https?:/.test(x) ? x : null; } catch { return null; } };

/** 링크 하나를 읽어 확인 대기에 넣는다 */
export async function addCandidate(rawUrl, source, today, fallbackTitle = '', { onlyDraw = false } = {}) {
  const url = cleanLink(rawUrl);
  if (!url) return { url: rawUrl, status: 'bad', text: '주소 형식이 아니에요' };
  if (NOT_ORIGIN.test(new URL(url).hostname)) return { url, status: 'bad', text: '카페나 앱의 글이 아니라 주최 측 주소를 넣어 주세요' };
  const known = u => db.prepare('SELECT id, title, review FROM events WHERE link = ? OR found_link = ? LIMIT 1').get(u, u);
  let dup = known(url);
  if (dup) return { url, status: 'dup', text: `이미 있어요 #${dup.id} ${dup.title}` };
  const r = await extractEvent(url); const f = r.fields; const link = r.final_url || url;
  dup = known(link); if (dup) return { url, status: 'dup', text: `이미 있어요 #${dup.id} ${dup.title}` };
  if (!r.ok && !r.manual) return { url, status: 'fail', text: r.notes[0]?.text || '읽지 못했어요' };
  // 목록 글자에 붙은 'D-07', '2026-12-01 ~ 2026-12-31'은 제목에서 떼고, 기간은 마감일로 쓴다
  const period = fallbackTitle.match(/\d{2,4}[.\-/]\s?\d{1,2}[.\-/]\s?\d{1,2}[.\s]*(\([^)]*\)\s*)?([~–-]\s*(\d{2,4}[.\-/]\s?)?\d{1,2}[.\-/]\s?\d{1,2}[.\s]*(\([^)]*\))?)?/)?.[0];
  if (period) { if (!f.deadline) f.deadline = findDates(period).at(-1) || null; fallbackTitle = fallbackTitle.replace(period, ' ').replace(/\s*대상\s*:.*$/, ''); }
  fallbackTitle = fallbackTitle.replace(/^\s*(D-?\s?(\d+|DAY)|NEW|진행\s?중)\s*/i, '').replace(/\(\s*새\s*창\s*\)/g, '').replace(/\s*(이벤트\s*상세\s*정보|자세히\s*보기|바로가기).*$/, '').trim();
  if (f.deadline && f.deadline < today) return { url, status: 'over', text: `마감이 지났어요 (${f.deadline})` };
  const title = (fallbackTitle || f.title || `${f.host || '이벤트'} (제목 확인 필요)`).slice(0, 80);
  if (onlyDraw && !r.manual && drawKind(title, r) === 'sale') return { url, status: 'sale', text: `${title} · 할인·판매 행사라 넣지 않았어요` };
  const now = new Date().toISOString();
  const x = db.prepare(`INSERT INTO events (kind,source,ext_id,title,raw_title,host,benefit,method,deadline,announce_date,winners,conditions,link,found_link,review,posted_at)
    VALUES ('event',?,?,?,?,?,?,?,?,?,?,?,?,?,'pending',?) ON CONFLICT(source,ext_id) DO NOTHING`)
    .run(source, createHash('sha1').update(link).digest('hex').slice(0, 20), title, title, f.host || null, f.benefit || null, f.method || null, f.deadline || null, f.announce_date || null, f.winners || null,
      r.conditions.map(c => c.name).join(',') || null, link, link, now);
  return { url, status: r.manual ? 'manual' : 'ok', id: Number(x.lastInsertRowid), text: r.manual ? `${title} · 직접 확인해야 해요` : title };
}

/** 응모형인지 할인·판매 행사인지. 근거가 있을 때만 'draw', 본문이 그림뿐이라 알 수 없으면 'unknown'(사람이 본다) */
export function drawKind(title, r) {
  const f = r.fields || {};
  if (/추첨|경품|응모|퀴즈|댓글|소문내기|룰렛|복권|출석|인증샷|기대평|의견|설문|공모|가입하고.*받/.test(title)) return 'draw';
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

/** 목록 페이지에서 이벤트로 보이는 링크만 고른다 (테스트하기 쉽게 분리) */
export function eventLinks(html, base) {
  const out = new Map(); const b = new URL(base); const go = scriptLinks(html, base); // onclick으로만 이동하는 목록
  html = html.replace(/<script\b[\s\S]*?<\/script>|<template\b[\s\S]*?<\/template>|<!--[\s\S]*?-->/gi, ''); // 화면 틀(${title} 같은)이 링크로 잡히지 않게
  for (const m of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const own = m[1].match(/href\s*=\s*["']([^"']+)["']/i)?.[1];
    const href = own && !/^(#|javascript:)/i.test(own) ? own : go(m[1]);
    if (!href || /^(#|javascript:|mailto:|tel:)/i.test(href)) continue;
    let u; try { u = new URL(norm(new URL(href.replace(/&amp;/g, '&'), b).href)); } catch { continue; }
    if (u.hostname.replace(/^(www|m)\./, '') !== b.hostname.replace(/^(www|m)\./, '') || u.href === norm(base)) continue;
    const alt = m[2].match(/alt\s*=\s*["']([^"']{4,})["']/i)?.[1] || '';
    const text = clean(m[2].replace(/<[^>]+>/g, ' ')) || clean(alt);
    if (text.length < 6 || NOT_PATH.test(u.pathname) || /\$\{|\{\{/.test(text + u.href) || NOT_EVENT.test(text) || !(EVENT_WORD.test(text) || /event|promotion/i.test(u.pathname))) continue;
    if (!/\d|=/.test(u.pathname + u.search)) continue; // 글 번호가 없는 주소는 메뉴일 때가 많다
    if (!out.has(u.href)) out.set(u.href, text.slice(0, 140));
  }
  return [...out].map(([url, text]) => ({ url, text }));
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
    return plan(c[1])?.(vals) || null;
  };
}

export async function checkPage(page, today) {
  let error = null, links = [], added = 0; const results = [];
  try {
    let cur = new URL(page.url), res;
    for (let hop = 0; hop < 4; hop++) {
      await assertPublicHost(cur.hostname);
      if (!(await robotsAllows(cur.href))) throw new Error('robots.txt가 수집을 막고 있어요');
      res = await fetch(cur, { redirect: 'manual', signal: AbortSignal.timeout(12000), headers: { 'User-Agent': USER_AGENT, Accept: 'text/html' } });
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) { cur = new URL(res.headers.get('location'), cur); continue; }
      break;
    }
    if (!res.ok) throw new Error(`사이트가 응답하지 않아요 (HTTP ${res.status})`);
    links = eventLinks(decode(await readCapped(res), res.headers.get('content-type') || ''), cur.href);
    if (!links.length) error = '이벤트 링크를 찾지 못했어요. 화면을 스크립트로 그리는 사이트일 수 있어요';
    const seen = db.prepare('SELECT 1 FROM watch_links WHERE page_id = ? AND url = ?');
    for (const l of links.filter(l => !seen.get(page.id, l.url)).slice(0, PER_CHECK)) {
      await sleep(1500);
      let r; try { r = await addCandidate(l.url, 'watch', today, l.text, { onlyDraw: true }); } catch (e) { r = { status: 'fail', text: String(e.message || e) }; }
      if (r.status !== 'fail') db.prepare('INSERT OR IGNORE INTO watch_links (page_id, url, status, title, seen_at) VALUES (?,?,?,?,?)').run(page.id, l.url, r.status, l.text.slice(0, 120), new Date().toISOString()); // 실패한 것은 다음에 다시
      if (['ok', 'manual'].includes(r.status)) added++;
      results.push(r);
    }
  } catch (e) { error = String(e.message || e); }
  db.prepare('UPDATE watch_pages SET last_checked = ?, last_error = ?, last_links = ?, added = added + ? WHERE id = ?').run(new Date().toISOString(), error, links.length, added, page.id);
  return { links: links.length, added, error, results };
}

let busy = false;
export async function runWatch(today) {
  if (busy) return; busy = true;
  try {
    const old = new Date(Date.now() - EVERY_HOURS * 3600_000).toISOString();
    for (const p of db.prepare('SELECT * FROM watch_pages WHERE active = 1 AND (last_checked IS NULL OR last_checked < ?)').all(old)) await checkPage(p, today);
  } finally { busy = false; }
}
