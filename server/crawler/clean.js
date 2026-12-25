// 콘텐츠 정리 규칙 (docs/CONTENT.md 3장).
// 수집한 제목을 화면에 바로 쓸 수 있게 다듬고, 화면이 강조할 숫자(가격·적립액·마감)를 따로 뽑는다.
import { parseDealTitle } from './parse.js';

const STATUS_RULES = [
  ['ended', /\((완료|종료|품절|마감)\)|^\s*(품절|종료|완료)\b|품절\s*$/],
  ['restock', /다시\s*풀림|재입고|재오픈|재판매/],
];
const NOISE = /다시\s*풀림|재입고|\((완료|종료|품절|마감)\)|^\s*(품절|종료|완료)\s*/g;

const fmt = n => n.toLocaleString('ko-KR');

/** 핫딜 제목 정리: 상태·배송·묶음상품·해외가격·멤버십가를 분리하고 상품명만 남긴다 */
export function cleanDeal(rawTitle) {
  const p = parseDealTitle(rawTitle);
  let name = p.name;
  let price = p.price;
  let shipping = p.shipping;
  let extra = 0;
  let foreign = null;

  const status = STATUS_RULES.find(([, re]) => re.test(rawTitle))?.[0] || null;
  name = name.replace(NOISE, '').trim();

  // 묶음 상품: "A 10개(10,360원), B 20개(8,633원), …" → 첫 상품 + "외 N개", 가격은 최저가
  const bundle = [...name.matchAll(/([^,()/]+?)\s*\(([\d,]+)원\)/g)];
  if (bundle.length >= 2) {
    name = bundle[0][1].trim();
    extra = bundle.length - 1;
    price = Math.min(...bundle.map(m => +m[2].replace(/,/g, '')));
  }

  // 제목 안에 섞인 배송 정보: "/ 배송비 2500원", "유배", "무배", "/무료"
  const fee = rawTitle.match(/배송비\s*([\d,]+)\s*원/);
  if (fee) shipping = `배송비 ${fmt(+fee[1].replace(/,/g, ''))}원`;
  else if (/유배|유료배송/.test(rawTitle) && !shipping) shipping = '유료배송';
  else if (/무배|무료배송|\/\s*무료\b/.test(rawTitle) && !shipping) shipping = '무료배송';
  if (shipping && /무료|무배|free/i.test(shipping)) shipping = /직배/.test(shipping) ? '무료배송 (직배)' : '무료배송';
  name = name.replace(/\/?\s*배송비\s*[\d,]+\s*원/, '').replace(/\s*(유배|무배)\s*$/, '').replace(/\s*\/\s*(무료|가격\s*다양)\s*$/, '');

  // 제목 끝에 붙은 가격 토큰 제거 ("… 33,800원유배" → "…")
  name = name.replace(/\s*([\d,]{3,})\s*원\s*$/, '').trim();

  // 해외 가격: $, 불, jpy, ¥, € → 원화로 바꾸지 않고 표기만 통일
  const fx = (p.priceText || rawTitle).match(/(\$|US\$|USD)\s*([\d,.]+)|([\d,.]+)\s*(불|달러)|(jpy|JPY|¥|엔)\s*([\d,.]+)|([\d,.]+)\s*(엔)|€\s*([\d,.]+)/);
  if (fx && price == null) {
    if (fx[2] || fx[3]) foreign = `$${fx[2] || fx[3]}`;
    else if (fx[6] || fx[7]) foreign = `¥${fx[6] || fx[7]}`;
    else if (fx[9]) foreign = `€${fx[9]}`;
  }
  // 통화 표시 없이 숫자만 있는 해외몰 가격 ("(149.99/직배무료)")
  if (!foreign && price == null && /amazon|아마존|ebay|bestbuy/i.test(p.store || '') && /^[\d.]+$/.test(p.priceText || '')) foreign = `$${p.priceText}`;
  if (foreign) {
    foreign = foreign.replace(/[,.]$/, '');
    name = name.replace(/\s*(\$|US\$)\s*[\d,.]+\s*$/, '').trim(); // "애플 에어팟 5세대 $89" → 가격은 따로 표시
  }

  const member = /네멤|와우|스마일클럽|멤버십|회원가/.test(rawTitle) ? 1 : 0;
  return { ...p, name: name || p.name, price, shipping, extra_items: extra, status, foreign_price: foreign, member };
}

/** 퀴즈·적립 글의 종류와 적립액 */
export function classifyReward(title) {
  const type =
    /퀴즈|정답|문제/.test(title) ? 'quiz' :
    /출석|미션|챌린지|걷기|만보|인증/.test(title) ? 'mission' :
    /\d+\s*(원|p|P|포인트)\b|클릭|뽑기|쇼라|라이브/.test(title) ? 'click' :
    /쿠폰|할인/.test(title) ? 'coupon' :
    /체험|증정|샘플|무료/.test(title) ? 'freebie' : 'etc';
  const m = title.match(/최대\s*([\d,.]+\s*만?)\s*(원|p|P|포인트)?/) || title.match(/([\d,]+)\s*(원|p|P|포인트)/);
  let amount = null;
  if (m) amount = (/최대/.test(m[0]) ? '최대 ' : '') + m[1].replace(/\s/g, '') + ((m[2] || '원').toUpperCase() === 'P' || m[2] === '포인트' ? 'P' : '원');
  return { reward_type: type, reward_amount: amount };
}

/** 이벤트 게시판에 섞여 올라오는 퀴즈 정답 글은 퀴즈·적립으로 보낸다 */
export const isQuizAnswer = title => /퀴즈\s*정답|정답\s*(공유|입니다)?\s*$|\d{1,2}\/\d{1,2}\s*\S*\s*정답/.test(title);

/** 이벤트 신뢰도: 경품·마감·방식 중 아무것도 못 뽑았고 질문·잡담 말투면 낮음(0) */
export function eventQuality({ title, benefit, deadline, method }) {
  const chatter = /\?|보세요|인가요|하네요|했어요|어떤가요|후기/.test(title);
  if (chatter && !deadline) return 0;
  if (!benefit && !deadline && method === '기타') return 0;
  return 1;
}

/** 짠지수: 짠테크 사용자에게 얼마나 쓸모 있는 핫딜인지 (홈의 '오늘의 짠딜' 선별용, 0~10) */
const CAT_WEIGHT = { '식품': 3, '생활·주방': 3, '상품권·쿠폰': 3, '앱테크·적립': 3, '통신·구독': 2, '패션·뷰티': 1, '디지털·가전': 1, '여행·문화': 1, '게임': 0, '기타': 1 };
export function jjanScore(d, now = Date.now()) {
  if (d.status === 'ended') return 0;
  let s = CAT_WEIGHT[d.category] ?? 1;
  if (d.is_free) s += 3;
  if (d.price != null) s += d.price <= 10000 ? 2 : d.price <= 30000 ? 1 : d.price > 150000 ? -2 : 0;
  if (d.shipping === '무료배송') s += 1;
  if (d.foreign_price) s -= 1;
  const hours = Math.max(1, (now - new Date(d.posted_at)) / 3600_000);
  s += Math.min(3, Math.log10(1 + (d.views || 0) / hours)); // 시간당 조회수(화제성)
  if (hours > 48) s -= 2; // 오래된 딜은 품절 가능성이 높다
  return Math.max(0, Math.min(10, Math.round(s * 10) / 10));
}
