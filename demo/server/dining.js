// 지역 평균 외식비와 견주기. 자료: 한국소비자원 참가격 (server/seed/dining.json, 달마다 새 값으로 바꾼다)
import { readFileSync } from '../shim/fs.js';
const D = JSON.parse(readFileSync(new URL('./seed/dining.json', import.meta.url), 'utf8'));
export const DINING = { as_of: D.as_of, source: D.source, url: D.url, items: D.items };
// 같은 음식끼리만 견준다: 곱빼기·후식용·재료가 크게 다른 것은 넣지 않는다. [자료 항목, 메뉴 이름표, 메뉴 이름]
const MATCH = [
  ['냉면', '냉면·밀면', /^(물|비빔|함흥|평양|칡|열무)?냉면$/], ['비빔밥', '비빔밥·덮밥', /^(돌솥|야채|산채|전주|나물|열무)?비빔밥$/], ['김치찌개백반', '찌개', /^(돼지|묵은지|참치)?김치찌개(백반|정식)?$/],
  ['짜장면', '짜장면', /^(옛날|손|수타)?(짜장|자장)면?$/], ['삼계탕', '백숙·삼계탕', /^(한방)?삼계탕$/], ['칼국수', '칼국수', /^(손|바지락|해물|닭|멸치|사골|들깨|팥|장)?(손)?칼국수$/], ['김밥', '김밥', /^(야채|원조|기본|일반|옛날|집)?김밥$/],
];
const SIDO = [[/^서울/, '서울'], [/^부산/, '부산'], [/^대구/, '대구'], [/^인천/, '인천'], [/^대전/, '대전'], [/^울산/, '울산'], [/^경기/, '경기'], [/^강원/, '강원'], [/^충청?북/, '충북'], [/^충청?남/, '충남'], [/^전라?북/, '전북'], [/^경상?북/, '경북'], [/^경상?남/, '경남'], [/^제주/, '제주']];
/** 세종은 자료가 없어서 견주지 않는다. 전남광주통합특별시는 자치구면 광주, 시·군이면 전남 값을 쓴다 */
export const areaOf = (sido = '', sg = '') => /^전남광주/.test(sido) ? (/구$/.test(sg) ? '광주' : '전남') : SIDO.find(([re]) => re.test(sido))?.[1] || null;
/** 메뉴 하나의 지역 평균. 견줄 수 없으면 null */
export function averageOf(place, name, price) {
  const area = areaOf(place.sido, place.sigungu); if (!area || /곱|미니|소\)|반\)|반줄|[2-9]\s*(줄|인)|추가|세트/.test(name)) return null;
  const bare = name.replace(/\([^)]*\)/g, '').replace(/\s/g, ''), m = MATCH.find(x => x[2].test(bare)); if (!m || (m[0] === '냉면' && place.cat === '고기')) return null; // 고깃집 냉면은 후식용일 때가 많다
   const avg = D.avg[area][D.items.indexOf(m[0])]; return price < avg * .25 ? null : { item: m[0], tag: m[1], area, avg, save: avg - price }; // 너무 싸면 양이 다른 메뉴로 본다
}
/** 그 집에서 평균보다 가장 많이 아끼는 메뉴 */
export function bestGain(place, menus, tags = [], cap = Infinity) {
  let best = null; for (const [name, price] of menus) { if (price > cap) continue; const a = averageOf(place, name, price); if (!a || a.save < 100 || (tags.length && !tags.includes(a.tag))) continue; if (!best || a.save > best.save) best = { name, price, avg: a.avg, area: a.area, save: a.save }; }
  return best;
}
