// 예의 바른 수집기: robots.txt 확인, 식별 가능한 User-Agent, 타임아웃, 소스 간 간격.
export const USER_AGENT = 'JjanpickBot/0.1 (+https://jjanpick.example/bot; RSS reader)';

import { lookup } from '../../shim/dns-promises.js';

/** 사이트 주인을 가르는 도메인: www.busan.go.kr → busan.go.kr */
export const root = h => { const p = h.toLowerCase().split('.'); return p.slice(/^(co|go|or|ac|re|ne|pe|kg|ms|hs|es|sc)$/.test(p.at(-2)) && p.at(-1) === 'kr' ? -3 : -2).join('.'); };

// 차례 지키기: 같은 기관(도메인)이나 같은 서버 묶음(IP 앞 세 자리)에는 하위 사이트가 달라도 한 번에 하나씩, 2초 간격으로만 간다.
// 2026-12-27 하위 사이트를 한꺼번에 열었다가 지자체 보안 장비에 차단된 뒤로 넣었다. 정부·지자체(go.kr)는 같은 보안 장비를 나눠 쓰는 곳이 많아 전부 한 줄로 세우고, 같은 기관은 10초를 띄운다
const GAP = 2000, lanes = new Map(), ips = new Map(), strikes = new Map(), DAY = 86400_000;
const CDN = /^(104\.(1[6-9]|2\d|3[01])|172\.(6[4-9]|7[01])|13\.|18\.|3\.|52\.|54\.|23\.|34\.|35\.|43\.|151\.101|185\.199)/; // 서로 남남인 사이트가 함께 쓰는 곳
export class Later extends Error {}
export async function turn(hostname, maxWait = 45_000) {
  const r = root(hostname); if (refused(hostname)) throw new Error('접속을 거절한 곳이에요');
  if (!ips.has(hostname)) { if (ips.size > 5000) ips.clear(); ips.set(hostname, (await lookup(hostname, { family: 4 }).catch(() => ({}))).address || ''); }
  const ip = ips.get(hostname), gov = /\.go\.kr$/.test(r), gap = k => k === 'go.kr' ? 3000 : gov ? 10_000 : GAP, keys = [r, ...(ip && !CDN.test(ip) ? [ip.split('.').slice(0, 3).join('.')] : []), ...(gov ? ['go.kr'] : [])], now = Date.now(), at = Math.max(now, ...keys.map(k => lanes.get(k) || 0));
  if (at - now > maxWait) throw new Later('차례가 멀었어요');
  if (lanes.size > 20000) for (const [k, v] of lanes) if (v < now) lanes.delete(k);
  for (const k of keys) lanes.set(k, at + gap(k)); if (at > now) await new Promise(z => setTimeout(z, at - now));
}
/** 도메인 전체를 쉰다. 접속 거절(401)은 30일, 천천히 오라는 응답(429)은 하루, 응답 없음은 세 번 이어지면 여섯 시간 */
export function strike(hostname, status = 0) {
  const k = root(hostname), s = strikes.get(k) || { n: 0, until: 0 }; s.n++;
  if ([401, 429].includes(status)) s.deny = Date.now() + (status === 401 ? 30 * DAY : DAY);
  const rest = status === 401 ? 30 * DAY : status === 429 ? DAY : s.n >= 3 ? DAY / 4 : 0;
  if (rest) { s.until = Math.max(s.until, Date.now() + rest); s.n = 0; console.log(`[쉬기] ${k} ${status || '응답 없음'} → ${Math.round(rest / 3600_000)}시간`); }
  strikes.set(k, s);
}
export const refused = hostname => (strikes.get(root(hostname))?.until || 0) > Date.now(); // 지금은 쉬는 곳 (거절했거나 응답이 없거나)
export const denied = hostname => (strikes.get(root(hostname))?.deny || 0) > Date.now(); // 그 가운데 접속을 거절한 곳. 응답이 없는 것은 거절이 아니다

export const unverified = new Set(); // robots.txt를 확인하지 못한 곳 (막은 것과 구분)
export const wrongDoor = new Set(); // 그 가운데 인증서나 연결이 맞지 않아 이 주소로는 열리지 않는 곳 (www.나 http로는 열릴 수 있다)
const robotsCache = new Map(); // origin -> { rules, at }

/** robots.txt의 User-agent: * 그룹(또는 우리 봇 그룹)만 해석하는 최소 구현. */
function parseRobots(txt) {
  const groups = [];
  let cur = null;
  let lastWasAgent = false;
  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    if (!line) continue;
    const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const val = m[2].trim();
    if (key === 'user-agent') {
      if (!lastWasAgent || !cur) { cur = { agents: [], rules: [] }; groups.push(cur); }
      cur.agents.push(val.toLowerCase());
      lastWasAgent = true;
    } else {
      lastWasAgent = false;
      if (cur && (key === 'allow' || key === 'disallow')) cur.rules.push({ allow: key === 'allow', path: val });
    }
  }
  const mine = groups.find(g => g.agents.some(a => a !== '*' && USER_AGENT.toLowerCase().includes(a)));
  const star = groups.filter(g => g.agents.includes('*'));
  return mine ? mine.rules : star.flatMap(g => g.rules);
}

/** 규칙은 열어 두고 설명 줄에 자동 수집을 거절한다고 적은 곳이 있다. 그 뜻을 따라 읽지 않는다 */
const OPT_OUT = /^\s*#.*(do not (scrape|crawl or|harvest)|(scraping|automated (access|collection))[^.\n]{0,30} (is|are) (strictly )?(prohibited|forbidden|not (allowed|permitted))|(자동\s*수집|무단\s*(수집|크롤링|복제)|스크래핑)[^\n]{0,40}(하지\s*마|금지|불허|금합니다))/im;
export const rulesOf = txt => (OPT_OUT.test(txt) ? [{ allow: false, path: '/' }] : parseRobots(txt));

function isAllowed(rules, pathWithQuery) {
  // 가장 긴 매칭 규칙이 이긴다 (Google 해석 방식). 빈 Disallow는 전체 허용.
  let best = null;
  for (const r of rules) {
    if (!r.path) continue;
    const pattern = '^' + r.path.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$');
    if (new RegExp(pattern).test(pathWithQuery)) {
      if (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow)) best = r;
    }
  }
  return best ? best.allow : true;
}

export async function robotsAllows(url, maxWait) {
  const u = new URL(url);
  let entry = robotsCache.get(u.origin);
  if (!entry || Date.now() - entry.at > 6 * 3600_000) {
    try {
      await turn(u.hostname, maxWait);
      const res = await fetch(u.origin + '/robots.txt', { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(8000) });
      if ([401, 429].includes(res.status)) strike(u.hostname, res.status); else if (res.ok) strikes.delete(root(u.hostname));
      if (res.status === 429 || res.status >= 500) throw new Error(`robots.txt HTTP ${res.status}`); // 잠깐 못 읽은 것이지 금지가 아니다. 이번에는 읽지 않고 다음에 다시 확인한다
      entry = { rules: res.ok ? rulesOf(await res.text()) : [401, 403].includes(res.status) ? [{ allow: false, path: '/' }] : [], at: Date.now() }; // 규칙 파일부터 막는 곳은 자동 접근을 거절한 것으로 본다
    } catch (e) {
      if (e instanceof Later) throw e;
      if (/Timeout/.test(e.name)) strike(u.hostname); if (unverified.size > 5000) unverified.clear(); unverified.add(u.origin); if (e.cause && !/Timeout/.test(e.name)) { if (wrongDoor.size > 5000) wrongDoor.clear(); wrongDoor.add(u.origin); }
      return false; // 규칙을 확인하지 못했으면 이번에는 읽지 않는다
    }
    robotsCache.set(u.origin, entry); unverified.delete(u.origin);
  }
  return isAllowed(entry.rules, u.pathname + u.search);
}

export async function politeFetch(url, { json = false } = {}) {
  if (!(await robotsAllows(url))) throw new Error(refused(new URL(url).hostname) ? `쉬는 중 (요청이 많다는 응답을 받음) ${url}` : unverified.has(new URL(url).origin) ? `robots.txt를 확인하지 못함, 다음에 다시 ${url}` : `robots.txt disallows ${url}`);
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: json ? 'application/json' : 'application/rss+xml, application/xml, text/xml' },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  if (json) return res.json();
  const buf = Buffer.from(await res.arrayBuffer());
  const head = buf.subarray(0, 200).toString('latin1');
  const enc = /encoding=["']?(euc-kr|cp949)/i.test(head) ? 'euc-kr' : 'utf-8';
  return new TextDecoder(enc).decode(buf);
}

export const sleep = ms => new Promise(r => setTimeout(r, ms));

/** 의존성 없는 RSS 2.0 파서 — item의 단순 필드만 필요하므로 정규식으로 충분하다. */
export function parseRss(xml) {
  const items = [];
  for (const m of xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/g)) {
    const block = m[1];
    const pick = tag => {
      const r = block.match(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`));
      return r ? decodeEntities(r[1].replace(/^<!\[CDATA\[|\]\]>$/g, '').trim()) : '';
    };
    items.push({ title: pick('title'), link: pick('link'), description: decodeEntities(stripTags(pick('description'))), // 뽐뿌 요약은 엔티티가 두 번 인코딩돼 있다 (&amp;#128680;)
      author: pick('author'), category: pick('category'), pubDate: pick('pubDate'), hits: pick('hits') });
  }
  return items;
}

function decodeEntities(s) {
  return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, '&');
}
function stripTags(s) { return s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(); }
