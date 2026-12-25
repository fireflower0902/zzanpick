// "진짜 싼 집" 고르기. 1만원 이하라고 다 싼 게 아니므로, 같은 지역의 같은 음식끼리 견준다. (docs/PLAN.md 14-6)
// 1) 한 끼 값: 곁들이·맛보기·어린이·100g 값이 아니라 그 집에서 실제로 한 끼가 되는 메뉴의 값
// 2) 견주기: 그 지역(시도) 착한가격업소의 같은 메뉴 값 분포. 곳이 적으면 전국 분포를 쓴다
// 3) 등급: 2 = 아주 싼 집(가장 싼 10% 안쪽), 1 = 싼 집(가장 싼 25% 안쪽 또는 참가격 지역 평균보다 25% 넘게 쌈), 0 = 보통. 가운데 값보다 10%는 싸야 한다
import { averageOf } from './dining.js';

// 값이 싸도 한 끼로 치지 않는 것
const TOO_LOW = .33; // 그 메뉴 가운데 값의 3분의 1도 안 되면 양이 다르거나 잘못 적힌 값으로 본다
const NOT_MEAL = /공기밥|사리|추가|음료|소주|맥주|막걸리|콜라|사이다|어묵|오뎅|튀김|계란후라이|계란말이|꽈배기|찐빵|떡꼬치|돌솥밥$|도[너넛]|무침|고춧가루|찹쌀|가래떡|백설기|기정떡|호떡|붕어빵|나물(?!.*(밥|국|탕|찌개))|반찬|셀프|김치$|맛보기|미니|후식|초등|어린이|아동|유아|소아|키즈|경로|소인|미취학|~\s*\d+\s*세|꼬마김밥|컵떡|컵밥|\d\s*kg|푸줏|밀프랩|밀키트|피카츄|납작만두|방울만두|유부초밥|주먹밥|멘보샤|변경|주문\s*시|아메리카노|커피|라[떼테]|메밀전|부추전|김치전|파전|감자전|녹두전|빈대떡|순대\s*1|반줄|반\)|1\/2|껍데기|똥집|\(\s*1\s*(개|p|pcs)\s*\)|초밥\s*\(1|한\s?접시|\d\s*종\s*토핑/i;
const MEAT = /삼겹|목살|갈비(?!탕|찜|만두|찌개)|구이|등심|안심|항정|대패|주물럭|한우|한돈/;
// 한 끼가 될 수는 있지만, 밥집에서는 곁들이로 파는 것
const SNACK = new Set(['김밥', '떡볶이', '라면', '만두', '햄버거', '토스트·샌드위치', '순대', '샐러드']); const SNACK_RE = /김밥|떡볶이|라면|만두(?!국)|토스트|순대$|군만두/;
const FEW = 12; // 이보다 적게 모인 칸은 믿지 않는다

/** 고기는 100g 값으로 싸 보이는 일이 많아서 1인분(180g)으로 바꿔 본다. 여러 명이 먹는 양은 1인분으로 나눈다 */
export function perMeal(name, price) {
  const g = name.match(/(\d{2,4})\s*g/i); const many = name.match(/([2-9])\s*(~\s*\d\s*)?인/); const least = /[2-9]\s*인\s*(이상|부터)/.test(name);
  if (g && +g[1] < 150 && /삼겹|목살|갈비|구이|등심|안심|항정|대패|주물럭|불고기|한우|한돈|고기|살/.test(name)) return Math.round(price * 180 / +g[1] / 100) * 100;
  if (many && !least && price >= 12000) return Math.round(price / +many[1] / 100) * 100;
  return price;
}
/** 그 집에서 한 끼로 먹을 수 있는 가장 싼 메뉴 [이름, 값]. 밥집이면 김밥·만두 같은 곁들이보다 밥 메뉴를 본다 */
export function mainMeal(menus) {
  const l = menus.filter(([n, w]) => !notMeal(n, w) && w >= 1000).map(([n, w]) => ({ name: n, price: w, meal: perMeal(n, w), snack: SNACK_RE.test(n) })); if (!l.length) return null;
  const rice = l.filter(x => !x.snack), pick = rice.length ? rice : l; pick.sort((a, b) => a.meal - b.meal);
  // 여러 메뉴 가운데 하나만 유난히 싸면(가운데 값의 4분의 1 아래) 잘못 적힌 값으로 본다
  const mid = pick[Math.floor(pick.length / 2)].meal; return pick.find(x => x.meal >= mid / 4) || null;
}
const at = (a, f) => a[Math.min(a.length - 1, Math.floor(a.length * f))];
/** 지역·메뉴마다 값 분포 만들기. rows: [{tag, area, meal}] */
export function priceStats(rows) {
  const box = {}; for (const r of rows) for (const k of [`${r.area}|${r.tag}`, `전국|${r.tag}`]) (box[k] ||= []).push(r.meal);
  const out = {}; for (const [k, a] of Object.entries(box)) { if (a.length < FEW) continue; a.sort((x, y) => x - y); out[k] = { n: a.length, p10: at(a, .1), p25: at(a, .25), mid: at(a, .5) }; } return out;
}
/** 메뉴 하나가 얼마나 싼지. 견줄 자료가 없으면 null */
export function gradeOf(stats, place, area, tag, name, meal) {
  const s = stats[`${area}|${tag}`] || stats[`전국|${tag}`]; const local = !!stats[`${area}|${tag}`], avg = averageOf(place, name, meal);
  if (!s || (meal < s.mid * TOO_LOW && !(tag === '백반·정식' && meal === 1000))) return null; const off = Math.round((1 - meal / s.mid) * 100);
  const g = off < 10 ? 0 : meal <= s.p10 ? 2 : meal <= s.p25 || (avg && avg.save >= avg.avg * .25) ? 1 : 0; // 값이 몰려 있어 가운데 값과 10%도 차이가 안 나면 싸다고 하지 않는다
  return { grade: g, tag, name, price: meal, mid: s.mid, off, n: s.n, where: local ? area : '전국', avg: avg ? avg.avg : null };
}
export const isSnack = tag => SNACK.has(tag);
/** 한 끼로 치지 않는 메뉴. 양을 안 적은 6천원 아래 고기는 100g 값일 때가 많아서 뺀다 */
export const notMeal = (name, price) => NOT_MEAL.test(name) || (price < 6000 && MEAT.test(name) && !/\d\s*g/i.test(name) && !/정식|백반|덮밥|국밥|찌개|김밥|버거|고등어|생선|오징어|두부/.test(name));
