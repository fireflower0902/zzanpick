// 앱테크 랭킹 v2 — 산식은 화면에 그대로 공개한다.
//
// 핵심 원칙
//  1) 숫자 하나로 모든 앱을 줄 세우지 않는다 → 정렬 기준 7가지를 사용자가 고른다.
//  2) 평가가 적은 앱이 별점 5.0으로 1등 하는 걸 막는다 → 베이지안 평균 (운영자 기준값 쪽으로 당김).
//  3) 설문앱(시간 많이, 돈 많이)과 만보기(시간 적게, 돈 적게)를 같은 잣대로만 재지 않는다
//     → 효율은 "전체 대비" 50% + "같은 유형 안에서의 순위" 50%.
//  4) 사용자 데이터가 쌓일수록 운영자 추정치의 비중이 줄어든다.
//  5) 광고·제휴 여부는 점수에 들어가지 않는다.
//  6) 사용자 데이터가 없는 앱은 '검증 부족' 감점(최대 8점)을 받는다.
import { db } from './db.js';

const M = 5; // 베이지안 평균의 기준 표본 수: 평가 5개가 쌓이면 사용자 의견이 절반 반영
const bayes = (avg, n, prior) => (n ? (n * avg + M * prior) / (n + M) : prior);
const to100 = v => Math.round(((v - 1) / 4) * 100); // 1~5점 → 0~100

// 운영자 기준값(prior): 사용자 평가가 없을 때 쓰는 출발점
const PRIOR_RATING = { 5: 4.0, 4: 3.7, 3: 3.3, 2: 3.0, 1: 2.5 };          // 운영 안정성(trust) → 기대 별점
const PRIOR_PAYOUT = { '현금': 4.5, '페이포인트': 3.8, '기프티콘': 3.0 };   // 출금 방식 → 기대 출금편의

export const SORTS = {
  score:    { label: '짠픽 추천', desc: '만족도·효율·출금·신뢰를 합친 종합 점수' },
  rating:   { label: '평점 높은', desc: '사용자 별점 (평가가 적으면 기준값 쪽으로 보정)' },
  monthly:  { label: '많이 버는', desc: '실제 받은 월 금액 (최근 90일 인증 중앙값 반영)' },
  hourly:   { label: '시간 효율', desc: '1시간 쓰면 얼마 버는지' },
  payout:   { label: '출금 쉬운', desc: '현금 출금 여부 + 사용자 출금편의 평가' },
  popular:  { label: '많이 쓰는', desc: '짠픽 사용자 중 지금 쓰고 있는 사람 수' },
  trending: { label: '요즘 뜨는', desc: '최근 30일 새 평가·사용 등록이 많은 순' },
};
export const GROUPS = ['걷기', '퀴즈·출석', '설문', '적립·리뷰', '방치·시청'];

// 쿠폰·적립 피드의 [말머리]를 앱과 연결 (말머리가 없으면 제목 앞부분으로)
export const APP_ALIASES = {
  toss: /토스(?!뱅크)/, monimo: /모니모/, cashwalk: /캐시워크/, naverpay: /네이버\s*페이|N페이/,
  'shinhan-sol': /신한|SOL|쏠/, 'kb-star': /KB|스타뱅킹|국민/, hana: /하나/, okcashbag: /OK캐쉬백|오퀴즈|오케이캐쉬백/,
  panelnow: /패널나우/, embrain: /엠브레인|패널파워/, ovey: /오베이/, cashdoc: /캐시닥/, cashslide: /캐시슬라이드/,
  'tiktok-lite': /틱톡/,
};

const median = arr => {
  if (!arr.length) return null;
  const s = [...arr].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
};
const avg = arr => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null);
const round1 = v => (v == null ? null : Math.round(v * 10) / 10);

/** 앱 유형을 큰 묶음으로: 같은 묶음 안에서 효율 순위를 매긴다 */
export function groupOf(category) {
  if (/설문/.test(category)) return '설문';
  if (/만보기|걷기/.test(category)) return '걷기';
  if (/퀴즈|출석|미션/.test(category)) return '퀴즈·출석';
  if (/영수증|클릭|쇼핑/.test(category)) return '적립·리뷰';
  return '방치·시청';
}

export function rankApps({ sort = 'score', group, cashOnly, quick } = {}) {
  const apps = db.prepare('SELECT * FROM apps').all();
  const ratings = db.prepare(`SELECT app_id, rating, r_reward, r_payout, r_ads, r_stable, created_at FROM app_ratings WHERE hidden = 0`).all();
  const earnings = db.prepare(`SELECT app_id, monthly_earned, minutes_per_day FROM app_earnings WHERE created_at > datetime('now','-90 days')`).all();
  const usage = db.prepare(`SELECT app_id, status, updated_at FROM app_usage`).all();
  const rewardCounts = countTodayRewards();
  const cutoff = new Date(Date.now() - 30 * 86400000).toISOString().replace('T', ' ').slice(0, 19);

  const rows = apps.map(a => {
    const rs = ratings.filter(r => r.app_id === a.id);
    const es = earnings.filter(e => e.app_id === a.id);
    const us = usage.filter(u => u.app_id === a.id);
    const n = rs.length;

    // 수익: 운영자 보수적 추정(범위 하위 35%) ↔ 사용자 인증 중앙값
    const base = a.monthly_min + (a.monthly_max - a.monthly_min) * 0.35;
    const userMedian = median(es.map(e => e.monthly_earned));
    const w = Math.min(es.length / 10, 0.7);
    const effective = Math.round(userMedian == null ? base : base * (1 - w) + userMedian * w);
    const minutes = median(es.map(e => e.minutes_per_day).filter(Boolean)) ?? a.daily_minutes;
    const hourly = Math.round(effective / ((minutes * 30) / 60));

    // 평점: 베이지안 평균
    const priorR = PRIOR_RATING[a.trust] ?? 3.3;
    const rawAvg = avg(rs.map(r => r.rating));
    const sub = key => { const v = rs.map(r => r[key]).filter(Boolean); return { avg: round1(avg(v)), n: v.length }; };
    const subs = { reward: sub('r_reward'), payout: sub('r_payout'), ads: sub('r_ads'), stable: sub('r_stable') };

    return {
      ...a, group: groupOf(a.category),
      effective, user_median: userMedian, earning_count: es.length, minutes, hourly,
      rating_count: n, rating_avg: round1(rawAvg), rating_adj: round1(bayes(rawAvg, n, priorR)), subs,
      payout_adj: round1(bayes(subs.payout.avg, subs.payout.n, PRIOR_PAYOUT[a.payout] ?? 3.5)),
      stable_adj: bayes(subs.stable.avg, subs.stable.n, priorR),
      using_count: us.filter(u => u.status === 'using').length,
      quit_count: us.filter(u => u.status === 'quit').length,
      trend: rs.filter(r => r.created_at > cutoff).length * 2 + us.filter(u => u.status === 'using' && u.updated_at > cutoff).length,
      today_rewards: rewardCounts[a.id] || 0, low_data: n < 5,
    };
  });

  // 효율: 전체 대비(√ 정규화) 50% + 같은 유형 내 순위 백분위 50%
  const maxH = Math.max(...rows.map(r => r.hourly));
  for (const r of rows) {
    const peers = rows.filter(p => p.group === r.group).sort((x, y) => y.hourly - x.hourly);
    const pos = peers.indexOf(r);
    const pct = peers.length > 1 ? (1 - pos / (peers.length - 1)) * 100 : 70;
    const efficiency = Math.round((Math.sqrt(r.hourly) / Math.sqrt(maxH)) * 100 * 0.5 + pct * 0.5);
    r.breakdown = {
      satisfaction: to100(r.rating_adj),
      efficiency,
      payout: to100(r.payout_adj),
      trust: Math.round((r.trust / 5) * 100 * 0.6 + to100(r.stable_adj) * 0.4),
    };
    const raw = r.breakdown.satisfaction * 0.35 + r.breakdown.efficiency * 0.25 + r.breakdown.payout * 0.2 + r.breakdown.trust * 0.2;
    // 검증 부족 감점: 사용자 평가·수익 인증이 하나도 없으면 최대 8점 감점, 평가 5개 + 인증 5건이면 0점.
    // 운영자 추정치만으로 1등이 되는 것을 막는다.
    const evidence = Math.min(r.rating_count, 5) / 5 * 0.6 + Math.min(r.earning_count, 5) / 5 * 0.4;
    r.data_penalty = Math.round(8 * (1 - evidence));
    r.score = Math.max(0, Math.round(raw - r.data_penalty));
    delete r.stable_adj;
  }

  let out = rows;
  if (group) out = out.filter(r => r.group === group);
  if (cashOnly) out = out.filter(r => r.payout === '현금');
  if (quick) out = out.filter(r => r.minutes <= 5);

  const sorters = {
    score: (a, b) => b.score - a.score,
    rating: (a, b) => b.rating_adj - a.rating_adj || b.rating_count - a.rating_count,
    monthly: (a, b) => b.effective - a.effective,
    hourly: (a, b) => b.hourly - a.hourly,
    payout: (a, b) => b.payout_adj - a.payout_adj || b.score - a.score,
    popular: (a, b) => b.using_count - a.using_count || b.score - a.score,
    trending: (a, b) => b.trend - a.trend || b.score - a.score,
  };
  out = [...out].sort(sorters[sort] || sorters.score);
  out.forEach((r, i) => { r.rank = i + 1; });
  return out;
}

function countTodayRewards() {
  const items = db.prepare(`SELECT store, title FROM deals WHERE kind='reward' AND posted_at > strftime('%Y-%m-%dT%H:%M:%SZ','now','-1 day')`).all();
  const counts = {};
  for (const it of items) for (const [id, re] of Object.entries(APP_ALIASES)) {
    if (re.test(it.store || it.title.slice(0, 12))) counts[id] = (counts[id] || 0) + 1;
  }
  return counts;
}

export function rewardsForApp(appId, limit = 10) {
  const re = APP_ALIASES[appId];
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
