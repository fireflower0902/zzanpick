// 살펴볼 홈페이지 후보를 지도에 "차례 대기"로 넣는다. 접속은 앱이 천천히 한다: node scripts/map-seeds.mjs 후보.json  ([{ h: 호스트, hint: 이미 아는 게시판 주소(선택), src }])
import { readFileSync } from 'node:fs';
import { db } from '../server/db.js';
import { learn } from '../server/crawler/spots.js';
let n = 0, i = 0; db.exec('BEGIN');
for (const f of process.argv.slice(2)) for (const x of JSON.parse(readFileSync(f, 'utf8'))) { n += learn(x.hint || `https://${x.h}/`, { src: x.src || 'seed', seen: 0 }) || 0; if (++i % 500 === 0) { db.exec('COMMIT'); db.exec('BEGIN'); } }
db.exec('COMMIT'); console.log('새 후보', n, '차례 대기', db.prepare("SELECT COUNT(*) n FROM spots WHERE ch = 'site' AND status = 'todo'").get().n); process.exit(0);
