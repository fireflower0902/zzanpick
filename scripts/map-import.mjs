// 정찰 결과(jsonl)를 이벤트 지도에 넣는다: node scripts/map-import.mjs 파일... (같은 곳은 합쳐지므로 여러 번 돌려도 된다)
import { readFileSync } from 'node:fs';
import { db } from '../server/db.js';
import { isOwnSite } from '../server/crawler/scout.js';
import { saveScout, learn, mapStats } from '../server/crawler/spots.js';
const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date());
db.exec('BEGIN'); let n = 0;
for (const f of process.argv.slice(2)) for (const l of readFileSync(f, 'utf8').split('\n')) { if (!l) continue; let x; try { x = JSON.parse(l); } catch { continue; }
  if (x.learn) { learn(x.learn, { name: x.n || null, src: x.src, seen: x.seen ?? 1 }); n++; } else { let h; try { h = new URL(x.u).hostname; } catch { continue; } if (!isOwnSite(x.u)) continue; saveScout(h, x, today, { src: x.src || 'wikidata', name: x.n || null, url: x.u }); n++; }
  if (n % 100 === 0) { db.exec('COMMIT'); db.exec('BEGIN'); } }
db.exec('COMMIT'); console.log(n, JSON.stringify(mapStats())); process.exit(0);
