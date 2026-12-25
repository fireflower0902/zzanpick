// 수집을 허용한다고 밝힌 공개 목록에서 단서를 받는다. (robots.txt와 llms.txt에 "모든 크롤러의 수집을 허용, 재사용 시 출처 링크 유지")
// 하루 두 번 파일 하나만 읽는다. 값은 확인 대기에만 넣고, 운영자가 주최 측 원본을 확인한 뒤 게시한다. 게시되면 이벤트 화면에 출처 링크를 보여 준다.
import { db } from '../db.js';
import { politeFetch } from './fetch.js';
import { cleanLink } from './watch.js';

export const OPENLIST = { key: 'openlist', label: '공공기관 경품 이벤트 모음', url: 'https://maldives7700-commits.github.io/', data: 'https://maldives7700-commits.github.io/events.json' };
const COND = { 퀴즈: '퀴즈', 설문: '설문', 투표: '설문' };
const day = s => /^\d{4}-\d{2}-\d{2}/.exec(s || '')?.[0] || null;

/** 목록 한 줄 → 확인 대기 후보. 쓸 수 없으면 null (따로 시험할 수 있게 나눔) */
export function toLead(e, today) {
  const link = cleanLink(e.official || e.url); const deadline = day(e.deadline);
  if (!link || !e.name || (deadline && deadline < today)) return null;
  const benefit = String(e.prize || '').split(' · ')[0].trim().slice(0, 60) || null;
  return { ext: String(e.id).slice(0, 80), title: String(e.name).trim().slice(0, 80), host: String(e.organizer || '').trim().slice(0, 30) || null, benefit, deadline, announce: day(e.announce), winners: Number.isInteger(e.winners) && e.winners > 0 ? e.winners : null, conditions: COND[e.type] || null, link };
}
export async function runOpenList(today, { force = false, load = () => politeFetch(OPENLIST.data, { json: true }) } = {}) {
  const last = db.prepare('SELECT finished_at f FROM crawl_runs WHERE source = ? AND error IS NULL ORDER BY id DESC LIMIT 1').get(OPENLIST.key);
  if (!force && last && Date.now() - Date.parse(last.f) < 12 * 3600_000) return { skipped: true };
  const start = new Date().toISOString(); let fetched = 0, inserted = 0, error = null;
  try {
    const j = await load(); if (!Array.isArray(j?.events)) throw new Error('목록 모양이 바뀌었어요');
    fetched = j.events.length; const now = new Date().toISOString();
    const known = db.prepare('SELECT 1 FROM events WHERE link = ? OR found_link = ? LIMIT 1');
    const ins = db.prepare(`INSERT INTO events (kind,source,ext_id,title,raw_title,host,benefit,deadline,announce_date,winners,conditions,link,found_link,review,posted_at) VALUES ('event','openlist',?,?,?,?,?,?,?,?,?,?,?,'pending',?) ON CONFLICT(source,ext_id) DO NOTHING`);
    for (const e of j.events) { const x = toLead(e, today); if (!x || known.get(x.link, x.link)) continue; inserted += Number(ins.run(x.ext, x.title, x.title, x.host, x.benefit, x.deadline, x.announce, x.winners, x.conditions, x.link, x.link, now).changes); }
  } catch (e) { error = String(e.message || e); }
  db.prepare('INSERT INTO crawl_runs (source,started_at,finished_at,fetched,inserted,error) VALUES (?,?,?,?,?,?)').run(OPENLIST.key, start, new Date().toISOString(), fetched, inserted, error);
  return { fetched, inserted, error };
}
