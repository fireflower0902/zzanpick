// 공식 페이지에서 직접 확인한 이벤트 목록(JSON)을 운영자 API로 게시한다. 이미 올린 링크는 건너뛴다.
// 사용: node scripts/publish-events.mjs data/verified-events-2026-12-24.json http://localhost:5199
//       ADMIN_TOKEN 을 쓰는 서버라면 환경변수로 같이 넘긴다.
import { readFile } from 'node:fs/promises';
const [file, base = 'http://localhost:5199'] = process.argv.slice(2);
if (!file) { console.error('목록 파일을 넣어 주세요'); process.exit(1); }
const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
let ok = 0, dup = 0, old = 0, bad = 0;
for (const e of JSON.parse(await readFile(file, 'utf8'))) {
  if (e.deadline < today) { old++; continue; }
  const r = await fetch(`${base}/api/admin/events`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(process.env.ADMIN_TOKEN ? { 'x-admin-token': process.env.ADMIN_TOKEN } : {}) },
    body: JSON.stringify({ method: '추첨', ...e }),
  });
  if (r.ok) ok++;
  else if (r.status === 409) dup++;
  else { bad++; console.log('실패:', e.title, r.status, await r.text()); }
}
console.log(`게시 ${ok} · 이미 있음 ${dup} · 마감 지남 ${old} · 실패 ${bad}`);
process.exitCode = bad ? 1 : 0;
