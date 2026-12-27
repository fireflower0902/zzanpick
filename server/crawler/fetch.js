// 예의 바른 수집기: robots.txt 확인, 식별 가능한 User-Agent, 타임아웃, 소스 간 간격.
export const USER_AGENT = 'JjanpickBot/0.1 (+https://jjanpick.example/bot; RSS reader)';

import { lookup } from 'node:dns/promises';

/** 사이트 주인을 가르는 도메인: www.busan.go.kr → busan.go.kr */
export const root = h => { const p = h.toLowerCase().split('.'); return p.slice(/^(co|go|or|ac|re|ne|pe|kg|ms|hs|es|sc)$/.test(p.at(-2)) && p.at(-1) === 'kr' ? -3 : -2).join('.'); };

// 차례 지키기: 같은 기관(도메인)이나 같은 서버 묶음(IP 앞 세 자리)에는 하위 사이트가 달라도 한 번에 하나씩, 2초 간격으로만 간다.
// 2026-12-27 하위 사이트를 한꺼번에 열었다가 지자체 보안 장비에 차단된 뒤로 넣었다
const GAP = 2000, lanes = new Map(), ips = new Map(), strikes = new Map(), DAY = 86400_000;
const CDN = /^(104\.(1[6-9]|2\d|3[01])|172\.(6[4-9]|7[01])|13\.|18\.|3\.|52\.|54\.|23\.|34\.|35\.|43\.|151\.101|185\.199)/; // 서로 남남인 사이트가 함께 쓰는 곳
export class Later extends Error {}
export async function turn(hostname, maxWait = 45_000) {
  const r = root(hostname); if (refused(hostname)) throw new Error('접속을 거절한 곳이에요');
  if (!ips.has(hostname)) { if (ips.size > 5000) ips.clear(); ips.set(hostname, (await lookup(hostname, { family: 4 }).catch(() => ({}))).address || ''); }
  const ip = ips.get(hostname), keys = [r, ...(ip && !CDN.test(ip) ? [ip.split('.').slice(0, 3).join('.')] : [])], now = Date.now(), at = Math.max(now, ...keys.map(k => lanes.get(k) || 0));
  if (at - now > maxWait) throw new Later('차례가 멀었어요');
  if (lanes.size > 20000) for (const [k, v] of lanes) if (v < now) lanes.delete(k);
  for (const k of keys) lanes.set(k, at + GAP); if (at > now) await new Promise(z => setTimeout(z, at - now));
}
/** 거절(401·429)은 바로, 응답 없음은 같은 도메인에서 세 번이면 30일 동안 그 도메인 전체를 쉰다 */
export function strike(hostname, hard = false) { const k = root(hostname), s = strikes.get(k) || { n: 0, until: 0 }; s.n += hard ? 3 : 1; if (s.n >= 3) s.until = Date.now() + 30 * DAY; strikes.set(k, s); }
export const refused = hostname => (strikes.get(root(hostname))?.until || 0) > Date.now();

export const unverified = new Set(); // robots.txt를 확인하지 못한 곳 (막은 것과 구분)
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

export async function robotsAllows(url) {
  const u = new URL(url);
  let entry = robotsCache.get(u.origin);
  if (!entry || Date.now() - entry.at > 6 * 3600_000) {
    try {
      await turn(u.hostname);
      const res = await fetch(u.origin + '/robots.txt', { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(8000) });
      if ([401, 429].includes(res.status)) strike(u.hostname, true);
      entry = { rules: res.ok ? parseRobots(await res.text()) : [401, 403, 429].includes(res.status) || res.status >= 500 ? [{ allow: false, path: '/' }] : [], at: Date.now() }; // 규칙 파일부터 막는 곳은 자동 접근을 거절한 것으로 본다
    } catch (e) {
      if (e instanceof Later) throw e;
      if (/Timeout/.test(e.name)) strike(u.hostname); if (unverified.size > 5000) unverified.clear(); unverified.add(u.origin);
      return false; // 규칙을 확인하지 못했으면 이번에는 읽지 않는다
    }
    robotsCache.set(u.origin, entry);
  }
  return isAllowed(entry.rules, u.pathname + u.search);
}

export async function politeFetch(url, { json = false } = {}) {
  if (!(await robotsAllows(url))) throw new Error(`robots.txt disallows ${url}`);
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
