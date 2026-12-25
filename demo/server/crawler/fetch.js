// 예의 바른 수집기: robots.txt 확인, 식별 가능한 User-Agent, 타임아웃, 소스 간 간격.
export const USER_AGENT = 'JjanpickBot/0.1 (+https://jjanpick.example/bot; RSS reader)';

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
      const res = await fetch(u.origin + '/robots.txt', { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(8000) });
      entry = { rules: res.ok ? parseRobots(await res.text()) : [401, 403].includes(res.status) ? [{ allow: false, path: '/' }] : [], at: Date.now() }; // 규칙 파일부터 막는 곳은 자동 접근을 거절한 것으로 본다
    } catch {
      entry = { rules: [], at: Date.now() };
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
