// 가계부 글 읽기: "점심 국밥 8천원, 커피 1500" → [{memo, amount, category}]. 화면과 상관없는 순수 함수라 따로 시험할 수 있다
const RULE = [
  ['배달', /배달|배민|요기요|쿠팡\s*이츠|땡겨요/], ['편의점', /편의점|^cu$|\bcu\b|씨유|gs\s*25|세븐|이마트\s*24|삼각김밥/i],
  ['카페', /커피|카페|라떼|라테|아메리카노|아아|스타벅스|스벅|메가|빽다방|컴포즈|투썸|이디야|음료|주스|빙수|디저트|케이크|도넛|빵/],
  ['교통', /버스|지하철|택시|교통|주유|기름값|주차|기차|ktx|srt|톨비|통행료|하이패스|따릉이|킥보드|대리/i],
  ['쇼핑', /옷|신발|양말|가방|쿠팡|무신사|다이소|올리브영|화장품|책|선물|11번가|지마켓|네이버\s*쇼핑|당근/],
  ['생활', /약국|약값|병원|치과|세제|휴지|샴푸|치약|미용실|머리|커트|세탁|통신|관리비|전기|가스|수도|목욕|헬스|택배/],
  ['식비', /밥|식사|점심|저녁|아침|간식|찌개|국수|면$|냉면|짜장|짬뽕|고기|치킨|피자|버거|돈가스|돈까스|떡볶이|분식|만두|회식|술|맥주|마트|시장|장보기|장봄|반찬|과일|우유|계란|죽|(?:곰|해장|매운|감자|갈비|추어|설렁|삼계|해물)탕|덮밥|샐러드|토스트|라면|족발|보쌈|구내식당|도시락/],
];
/** mine: 전에 이 사람이 적은 { 메모: 분류 }. 있으면 그것을 먼저 따른다 */
export const guessCat = (memo, mine = {}) => { const m = String(memo || '').trim(); return !m ? '' : mine[m] || RULE.find(([, re]) => re.test(m))?.[0] || ''; };
const AMT = /(\d+(?:\.\d+)?)\s*만\s*(?:(\d+(?:\.\d+)?)\s*천)?\s*(\d{3,4}(?!\d))?\s*원?|(\d+(?:\.\d+)?)\s*천\s*(?:(\d)\s*백|(\d{3}(?!\d)))?\s*원?|(\d{3,9})\s*원?|(\d{1,2})\s*원/g;
const value = m => m[1] ? +m[1] * 1e4 + (+m[2] || 0) * 1e3 + (+m[3] || 0) : m[4] ? +m[4] * 1e3 + (+m[5] || 0) * 100 + (+m[6] || 0) : +(m[7] || m[8]);
export function readSpend(text, mine = {}) {
  const out = [], t = String(text || '').replace(/(\d),(?=\d{3}(?!\d))/g, '$1');
  for (const part of t.split(/[,\n;·]+/)) { const hits = [...part.matchAll(AMT)]; if (!hits.length) { const memo = part.trim(); if (memo) out.push({ memo: memo.slice(0, 40), amount: 0, category: guessCat(memo, mine) }); continue; }
    let at = 0; const front = part.slice(0, hits[0].index).trim(); // "8000 국밥"처럼 값이 앞에 오면 뒤에 오는 말을 이름으로 본다
    hits.forEach((m, i) => { const end = m.index + m[0].length, memo = (front ? part.slice(at, m.index) : part.slice(end, hits[i + 1]?.index ?? part.length)).replace(/^[\s:=\-–]+|[\s:=\-–]+$/g, '').slice(0, 40); at = end; out.push({ memo, amount: Math.round(value(m)), category: guessCat(memo, mine) }); }); }
  return out.slice(0, 20);
}
