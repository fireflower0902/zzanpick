// 앱테크 앱 모음: 카테고리로 나누고, 스토어 평점·다운로드 수나 짠픽 회원 평점으로 줄 세운다.
//
// 원칙
//  1) 얼마 번다는 숫자는 쓰지 않는다. 사람마다 다르고 확인할 수 없다 → 스토어가 공개한 숫자와 회원 평점만 쓴다.
//  2) 평가 몇 개로 별점 5.0인 앱이 1등 하지 않게, 평가가 적으면 전체 평균 쪽으로 당겨서 줄 세운다. 화면에는 원래 점수를 보여 준다.
//  3) 다운로드 수는 구글플레이만 공개한다(구간 값). 여러 나라에서 쓰는 앱은 세계 합계라 국내 앱과 견줄 수 없어 뒤에 둔다.
//  4) 광고·제휴 여부는 순서에 들어가지 않는다.
import { db } from './db.js';

/** 큰 묶음. 앱 하나가 여러 묶음에 들 수 있고 첫째가 대표다 */
export const CATS = {
  walk: '걷기·이동', pay: '은행·페이', point: '멤버십', quiz: '출석·미션', survey: '설문', shop: '영수증·쇼핑', idle: '방치·잠금화면', game: '게임',
  review: '체험단', green: '공공·환경', study: '공부·습관', work: '짧은 일거리',
};
export const PAYS = { cash: '현금 출금', pay: '페이·포인트', gift: '기프티콘·상품권' };
export const SORTS = {
  dl:    { label: '다운로드 많은 순', desc: '구글플레이가 공개한 다운로드 수예요. 같은 구간이면 두 스토어의 평가가 많은 앱을 먼저 보여 드려요. 여러 나라에서 쓰는 앱은 세계 합계라 뒤에 두었어요.' },
  star:  { label: '스토어 평점 높은 순', desc: '구글플레이와 앱스토어 평점을 평가 수만큼 반영해 합쳤어요. 평가가 적은 앱은 전체 평균 쪽으로 당겨서 줄 세워요.' },
  cnt:   { label: '스토어 평가 많은 순', desc: '두 스토어에 달린 평가 수를 더했어요.' },
  jjan:  { label: '짠픽 평점 높은 순', desc: '짠픽 회원이 매긴 별점이에요. 평가가 쌓일수록 정확해져요. 아직 평가가 없는 앱은 뒤에 있어요.' },
  using: { label: '짠픽에서 많이 쓰는 순', desc: '짠픽에서 “사용 중”으로 표시한 사람이 많은 순서예요.' },
  name:  { label: '가나다순', desc: '' },
};

// 쿠폰·적립 피드의 [말머리]를 앱과 연결 (말머리가 없으면 제목 앞부분으로). 적지 않은 앱은 이름으로 찾는다
const ALIASES = {
  toss: /토스(?!뱅크)/, monimo: /모니모/, cashwalk: /캐시워크/, naverpay: /네이버\s*페이|N페이|엔페이/, kakaopay: /카카오\s*페이|카페이/, kakaobank: /카카오\s*뱅크|카뱅/, kbank: /케이\s*뱅크|케뱅/, payco: /페이코|PAYCO/i,
  'shinhan-solpay': /(SOL|쏠)\s*페이|신한카드|신한\s*플레이/i, 'shinhan-sol': /신한(?!카드|\s*플레이|\s*(SOL|쏠)\s*페이)|슈퍼\s*(SOL|쏠)|쏠\s*(퀴즈|야구)/i,
  'kb-star': /스타\s*뱅킹|국민은행|KB\s*스타/i, kbpay: /KB\s*(Pay|페이)|국민카드/i, hana: /하나\s*(머니|은행|원큐)/, hanapay: /하나\s*(Pay|페이|카드)/i, okcashbag: /OK\s*[캐케][쉬시]백|오퀴즈|오케이\s*캐쉬백/i,
  'nh-allone': /올원|농협은행|NH농협/i, wooriwon: /우리\s*(WON|원)\s*뱅킹|우리은행/i, wooricard: /우리\s*(WON|원)?\s*카드/i, paybooc: /페이북|BC카드/i, 'tiktok-lite': /틱톡/, embrain: /엠브레인|패널파워/, ahealth: /에이헬스|머니워크/, 'tmembership': /T\s*(멤버십|데이|우주)|티데이/i,
  hpoint: /H\.?\s*Point|에이치포인트/i, lpoint: /L\.?\s*POINT|엘포인트/i, cjone: /CJ\s*ONE/i, happypoint: /해피\s*포인트/, daangn: /당근/, syrup: /시럽|Syrup/i,
};
const safe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// 이름으로 찾을 때는 낱말째 맞아야 한다 ('에어'가 '에어컨'에, '오락'이 '오락실'에 붙지 않게)
const aliasOf = a => ALIASES[a.id] || new RegExp(`(?<![가-힣a-z0-9])${safe(a.name.split(/[(·]/)[0].trim())}(?![가-힣a-z0-9])`, 'i');
const list = s => (s || '').split(',').filter(Boolean);
const avg = arr => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null);
const round1 = v => (v == null ? null : Math.round(v * 10) / 10);
const pull = (v, n, base, m) => (n ? (n * v + m * base) / (n + m) : 0); // 평가가 적으면 base 쪽으로 당긴다

/** 앱 한 개에 붙일 스토어 숫자. 휴대폰을 하나만 고르면 그 스토어 숫자만 쓴다 */
function storeOf(a, os) {
  const one = os.length === 1, g = a.android && !(one && os[0] === 'ios'), i = a.ios && !(one && os[0] === 'android'), gn = g ? a.g_count || 0 : 0, inn = i ? a.i_count || 0 : 0, n = gn + inn;
  return { n, star: n ? ((gn ? a.g_rating * gn : 0) + (inn ? a.i_rating * inn : 0)) / n : null };
}

export function rankApps({ sort = 'dl', group, os: osText, pay, q } = {}) {
  const os = (osText || '').split(',').filter(o => o === 'android' || o === 'ios'); // 둘 다 고르면 두 휴대폰에서 모두 되는 앱
  const ratings = db.prepare('SELECT app_id, rating, r_reward, r_payout, r_ads, r_stable FROM app_ratings WHERE hidden = 0').all(), usage = db.prepare(`SELECT app_id, status FROM app_usage`).all(), rewardCounts = countTodayRewards();
  const rows = db.prepare('SELECT * FROM apps WHERE off_at IS NULL').all().map(({ monthly_min, monthly_max, daily_minutes, trust, category, g_miss, i_miss, ...a }) => {
    if (g_miss > 1) a.android = null; if (i_miss > 1) a.ios = null; // 두 번 이어서 스토어에 없으면 내려간 것으로 본다
    const rs = ratings.filter(r => r.app_id === a.id), us = usage.filter(u => u.app_id === a.id), sub = k => { const v = rs.map(r => r[k]).filter(Boolean); return { avg: round1(avg(v)), n: v.length }; };
    const st = storeOf(a, os), raw = avg(rs.map(r => r.rating)), cats = list(category);
    return { ...a, cats, group: CATS[cats[0]] || '', cat_names: cats.map(c => CATS[c]), pays: list(a.payout), pay_names: list(a.payout).map(p => PAYS[p]), store_n: st.n, store_star: round1(st.star), store_raw: st.star,
      rating_count: rs.length, rating_avg: round1(raw), rating_raw: raw, subs: { reward: sub('r_reward'), payout: sub('r_payout'), ads: sub('r_ads'), stable: sub('r_stable') },
      using_count: us.filter(u => u.status === 'using').length, today_rewards: rewardCounts[a.id] || 0 };
  }).filter(a => a.android || a.ios);
  const base = avg(rows.filter(r => r.store_n >= 1000).map(r => r.store_raw)) || 4, mine = avg(rows.filter(r => r.rating_count).map(r => r.rating_raw)) || 4;
  for (const r of rows) { r.star_adj = pull(r.store_raw, r.store_n, base, 500); r.jjan_adj = pull(r.rating_raw, r.rating_count, mine, 5); delete r.store_raw; delete r.rating_raw; }
  const word = (q || '').trim().toLowerCase().replace(/\s/g, ''), hit = r => os.every(o => r[o]) && (!pay || r.pays.includes(pay)) && (!word || `${r.name}${r.alias || ''}${r.summary}`.toLowerCase().replace(/\s/g, '').includes(word));
  const pool = rows.filter(r => hit(r)), counts = Object.fromEntries(Object.keys(CATS).map(c => [c, pool.filter(r => r.cats.includes(c)).length]));
  const by = { dl: (a, b) => (a.global || 0) - (b.global || 0) || (b.g_dl_n || 0) - (a.g_dl_n || 0) || b.store_n - a.store_n, star: (a, b) => b.star_adj - a.star_adj, cnt: (a, b) => (a.global || 0) - (b.global || 0) || b.store_n - a.store_n,
    jjan: (a, b) => b.jjan_adj - a.jjan_adj || b.store_n - a.store_n, using: (a, b) => b.using_count - a.using_count || b.store_n - a.store_n, name: (a, b) => a.name.localeCompare(b.name, 'ko') };
  const out = pool.filter(r => !group || r.cats.includes(group)).sort(Object.hasOwn(by, sort) ? by[sort] : by.dl); out.forEach((r, i) => { r.rank = i + 1; });
  return Object.assign(out, { counts, all: pool.length });
}

/** 처음 시작하는 사람에게 보일 앱: 종류마다 다운로드가 가장 많은 것 하나씩 (순위 번호는 붙이지 않는다) */
export function startApps(n = 5) {
  const all = rankApps();
  return ['walk', 'pay', 'survey', 'quiz', 'shop'].map(c => all.find(a => a.cats[0] === c)).filter(Boolean).slice(0, n).map(a => ({ ...a, rank: null }));
}

let names = null;
/** 앱 이름 찾기 목록 (앱이 바뀌면 서버를 다시 켤 때 새로 만든다) */
const aliases = () => names ||= db.prepare('SELECT id, name FROM apps WHERE off_at IS NULL').all().map(a => [a.id, aliasOf(a)]);
/** 적립 글의 말머리(없으면 제목 앞부분)로 어느 앱 이야기인지 찾는다 */
export const appOf = it => { const text = it.store || it.title.slice(0, 12); return aliases().find(([, re]) => re.test(text))?.[0] || null; };
function countTodayRewards() {
  const counts = {}, items = db.prepare(`SELECT store, title FROM deals WHERE kind='reward' AND posted_at > strftime('%Y-%m-%dT%H:%M:%SZ','now','-1 day')`).all();
  for (const it of items) for (const [id, re] of aliases()) if (re.test(it.store || it.title.slice(0, 12))) counts[id] = (counts[id] || 0) + 1;
  return counts;
}

export function rewardsForApp(appId, limit = 10) {
  const re = aliases().find(x => x[0] === appId)?.[1];
  if (!re) return [];
  return dedupeRewards(db.prepare(`SELECT * FROM deals WHERE kind='reward' ORDER BY posted_at DESC LIMIT 200`).all()
    .filter(it => re.test(it.store || it.title.slice(0, 12)))).slice(0, limit);
}

/** 같은 앱의 같은 제목 글이 하루에 여러 번 올라오면 ("[카카오뱅크] AI 퀴즈" ×3) 최신 1개만 남기고 횟수를 붙인다.
 *  list 는 최신순이어야 한다. */
export function dedupeRewards(list) {
  const seen = new Map();
  const out = [];
  for (const r of list) {
    const kstDay = new Date(new Date(r.posted_at).getTime() + 9 * 3600_000).toISOString().slice(0, 10); // 한국 날짜 기준
    const key = `${r.store || ''}|${r.title.replace(/\s+/g, '')}|${kstDay}`;
    if (seen.has(key)) { seen.get(key).repeat_count += 1; continue; }
    const item = { ...r, repeat_count: 1 };
    seen.set(key, item);
    out.push(item);
  }
  return out;
}

/** 별점 분포, 장점·단점 태그 집계 */
export function ratingStats(appId) {
  const rows = db.prepare('SELECT rating, pros, cons FROM app_ratings WHERE app_id = ? AND hidden = 0').all(appId);
  const count = key => {
    const m = {};
    for (const r of rows) for (const t of (r[key] || '').split(',').map(s => s.trim()).filter(Boolean)) m[t] = (m[t] || 0) + 1;
    return Object.entries(m).sort((a, b) => b[1] - a[1]).map(([tag, n]) => ({ tag, n }));
  };
  const dist = [5, 4, 3, 2, 1].map(star => ({ star, n: rows.filter(r => r.rating === star).length }));
  return { pros: count('pros'), cons: count('cons'), dist };
}
