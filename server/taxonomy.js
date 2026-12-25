// 이벤트 분류 기준 — 플랫폼·참여 방법·경품·걸리는 시간·추천 점수 (docs/BENCHMARK_SUPERTODAY.md 4장)
// 화면·운영자 도구·필터가 모두 이 파일 하나를 기준으로 쓴다.

// ── 어디서 참여하나 (원본 링크 주소로 자동 판정) ──
export const PLATFORMS = [
  ['instagram', '인스타그램', /(^|\.)instagram\.com$/],
  ['youtube', '유튜브', /(^|\.)youtube\.com$|(^|\.)youtu\.be$/],
  ['blog', '네이버 블로그', /^(m\.)?blog\.naver\.com$/],
  ['cafe', '네이버 카페', /^(m\.)?cafe\.naver\.com$/],
  ['kakao', '카카오톡 채널', /(^|\.)pf\.kakao\.com$|(^|\.)kakao\.com$/],
  ['facebook', '페이스북', /(^|\.)facebook\.com$|(^|\.)fb\.com$/],
  ['x', 'X', /(^|\.)(x|twitter)\.com$/],
  ['threads', '스레드', /(^|\.)threads\.(net|com)$/],
  ['tiktok', '틱톡', /(^|\.)tiktok\.com$/],
  ['form', '설문 폼', /^docs\.google\.com$|^forms\.gle$|^form\.naver\.com$|(^|\.)walla\.my$|(^|\.)typeform\.com$/],
  ['app', '앱 전용', /^play\.google\.com$|^apps\.apple\.com$|^itunes\.apple\.com$/],
  ['web', '홈페이지', /./],
];
export function platformOf(link) {
  try { const h = new URL(link).hostname; return PLATFORMS.find(([, , re]) => re.test(h))[0]; } catch { return 'web'; }
}

// ── 무엇을 해야 하나 ── [이름, 예상 초, 부담(0 없음 · 1 가입/설치 · 2 돈·이동), 제목에서 찾는 말]
export const ACTIONS = [
  ['클릭 응모', 15, 0, /클릭|버튼|룰렛|출석|즉석/],
  ['팔로우', 15, 0, /팔로우|구독|채널\s*추가|친구\s*추가/],
  ['댓글', 60, 0, /댓글|한\s*줄|응원|덕담|N행시|삼행시/i],
  ['친구 태그', 30, 0, /친구\s*(태그|소환)/],
  ['공유', 45, 0, /공유|리그램|리포스트/],
  ['퀴즈', 60, 0, /퀴즈|정답|초성|OX/i],
  ['설문', 150, 0, /설문|만족도|투표/],
  ['회원가입', 120, 1, /회원\s*가입|신규\s*가입/],
  ['앱 설치', 120, 1, /앱\s*(설치|다운|출시)/],
  ['사진 인증', 300, 1, /인증샷|사진|후기|리뷰/],
  ['방문 인증', 1800, 2, /방문/],
  ['구매 조건', 300, 2, /구매|결제|주문/],
];
const ACTION = new Map(ACTIONS.map(a => [a[0], a]));
export const CONDITIONS = ACTIONS.map(a => a[0]);

/** 운영자가 확인한 조건이 있으면 그대로, 없으면 제목에서만 추정 (추정은 guessed: true) */
export function actionsOf(e) {
  const set = (e.conditions || '').split(',').filter(c => ACTION.has(c));
  if (set.length) return { list: set, guessed: false };
  const t = `${e.title || ''} ${e.summary || ''}`;
  return { list: ACTIONS.filter(([, , , re]) => re.test(t)).map(a => a[0]).slice(0, 3), guessed: true };
}

// ── 얼마나 걸리나 ──
export const TIME_BUCKETS = [['30', '30초 안에', 30], ['60', '1분 안에', 60], ['180', '3분 안에', 180], ['long', '3분 넘게', Infinity]];
export const bucketOf = sec => sec == null ? null : TIME_BUCKETS.find(b => sec <= b[2])[0];
export const estimateSec = actions => actions.length ? actions.reduce((s, a) => s + ACTION.get(a)[1], 0) : null;
export const MIN_SAMPLES = 5; // 이만큼 모이기 전에는 실제 기록이 아니라 예상 시간이라고 표시한다
/** 실제로 다녀온 사람 4명 중 3명이 끝낸 시간 (75번째 백분위) */
export function measuredSec(samples) {
  if (samples.length < MIN_SAMPLES) return null;
  const s = [...samples].sort((a, b) => a - b);
  return s[Math.ceil(s.length * 0.75) - 1];
}

// ── 무엇을 받나 ──
export const PRIZES = [
  ['pay', '페이·상품권', /페이|포인트|상품권|문화상품|금액권|네페|네포|컬쳐|해피머니|온누리/],
  ['cafe', '커피·간식', /커피|아메리카노|스타벅스|스벅|투썸|메가|이디야|컴포즈|케이크|빙수|아이스크림|도넛|베이커리|떡|CU|GS25|세븐일레븐|편의점/i],
  ['food', '치킨·외식·배달', /치킨|피자|배달|배민|버거|롯데리아|맥도날드|외식|식사권|한우|과일/],
  ['cash', '현금·적립금', /현금|적립금|페이백|캐시|주유/],
  ['tech', '가전·IT', /PC 부품|키보드|에어팟|아이폰|아이패드|갤럭시|워치|노트북|맥북|닌텐도|다이슨|이어폰|안경|가전|청소기/],
  ['beauty', '뷰티', /올리브영|올영|화장품|크림|마스크|향수|세럼|선크림/],
  ['life', '생활·육아', /다이소|기저귀|물티슈|세제|굿즈|달력|텀블러|키트|생필품|장난감/],
  ['trip', '여행·문화', /숙박|호텔|항공|여행|영화|CGV|메가박스|공연|전시|입장권|이용권|티켓|도서|책/i],
];
export function prizesOf(e) {
  const t = `${e.benefit || ''} ${e.title || ''}`;
  const hit = PRIZES.filter(([, , re]) => re.test(e.benefit || '')).map(p => p[0]);
  return hit.length ? hit : PRIZES.filter(([, , re]) => re.test(t)).map(p => p[0]).slice(0, 2);
}

// ── 정렬 ──
export const SORTS = [
  ['pick', '짠픽 추천'], ['closing', '마감 빠른 순'], ['quick', '빨리 끝나는 순'], ['winners', '많이 뽑는 순'], ['announce', '발표 빠른 순'], ['new', '새로 올라온 순'],
];

/** 짠픽 추천 점수 (100점) — 들이는 시간 40 · 뽑는 인원 30 · 부담 20 · 정보 충실도 10. 광고비는 넣지 않는다. */
export function pickScore({ sec, method, winners, actions, benefit, deadline, announce_date }) {
  const time = sec == null ? 12 : sec <= 30 ? 40 : sec <= 60 ? 34 : sec <= 180 ? 24 : sec <= 420 ? 12 : 4;
  const win = method === '전원' ? 30 : winners ? Math.min(28, Math.round(Math.log10(winners + 1) * 9)) : 6;
  const load = Math.max(0, ...actions.map(a => ACTION.get(a)?.[2] ?? 0));
  const burden = load === 2 ? 0 : load === 1 ? 10 : actions.length ? 20 : 14;
  const info = (benefit ? 5 : 0) + (deadline ? 3 : 0) + (announce_date ? 2 : 0);
  return { total: time + win + burden + info, parts: { time, win, burden, info } };
}

/** 목록·상세에 필요한 분류를 한 번에 붙인다 */
export function classify(e, samples = []) {
  const { list: actions, guessed } = actionsOf(e);
  const measured = measuredSec(samples);
  const sec = measured ?? estimateSec(actions);
  const out = {
    platform: platformOf(e.link), actions, actions_guessed: guessed, prizes: prizesOf(e),
    sec, time_bucket: bucketOf(sec), time_measured: measured != null, time_samples: samples.length,
    needs_buy: actions.includes('구매 조건'),
  };
  out.score = pickScore({ ...e, sec, actions });
  return out;
}

// ── 문장으로 찾기: 말을 필터 조건으로 바꾼다. 무엇으로 바뀌었는지 화면에 그대로 보여준다 ──
const PHRASES = [
  [/간단|쉬운|금방|바로|빨리|1분/, { time: '30,60' }, 0], [/3분|잠깐/, { time: '30,60,180' }, 0],
  [/전원|100%|모두|다\s*주는/, { method: '전원' }], [/선착순/, { method: '선착순' }],
  [/많이\s*뽑|당첨\s*잘|확률/, { sort: 'winners' }], [/오늘\s*마감/, { due: 'today' }], [/마감|급한|임박/, { due: 'soon' }],
  [/구매\s*(없|안)|안\s*사|공짜|무료|돈\s*안/, { nobuy: '1' }], [/새로|신규|최신/, { sort: 'new' }],
  [/(sns|계정|팔로우)\s*(없|안|필요\s*없)/i, { nosns: '1' }],
];
const BRAND = /스타벅스|스벅|투썸|메가\s?커피|이디야|컴포즈|빽다방|할리스|CU(?![A-Za-z])|GS25|세븐일레븐|이마트24|배달의민족|배민|올리브영|올영|다이소|네이버페이|네페|카카오페이|문화상품권|문상|컬쳐랜드|온누리|배스킨라빈스|베라|CGV|메가박스|롯데시네마|에어팟|아이폰|아이패드|갤럭시|닌텐도|다이슨|롯데리아|맥도날드|BBQ|BHC|교촌|굽네|파리바게뜨|파바|다나와|예스24|교보문고/i;
export function parsePhrase(text) {
  const t = String(text).slice(0, 80); const f = {}; const used = [];
  const add = (k, v) => { f[k] = f[k] ? [...new Set([...f[k].split(','), ...v.split(',')])].join(',') : v; used.push(k); };
  // "인스타 말고", "댓글 빼고" → 제외. 나머지 플랫폼·참여 방법을 모두 켜는 대신 not_ 조건으로 둔다
  const neg = word => new RegExp(`${word}\\S*\\s*(말고|빼고|제외|싫|없이|안\\s?(하|해))`).test(t);
  const NICK = { instagram: '인스타', youtube: '유튜브', blog: '블로그', cafe: '카페\\s*글', kakao: '카톡|카카오', facebook: '페북|페이스북', threads: '스레드', tiktok: '틱톡', form: '설문\\s*폼|구글\\s*폼', app: '앱\\s*전용', web: '홈페이지' };
  for (const [k, w] of Object.entries(NICK)) if (new RegExp(w).test(t)) add(neg(`(${w})`) ? 'not_platform' : 'platform', k);
  for (const [name] of ACTIONS) { const w = name.replace(/ (응모|조건)$/, ''); if (name !== '구매 조건' && t.includes(w)) add(neg(w) ? 'not_action' : 'action', name); }
  // 상표 이름은 종류로 넓히지 않고 이름 그대로 찾는다 ("스타벅스"를 찾았는데 다른 커피가 나오지 않게)
  const brand = t.match(BRAND)?.[0]; if (brand) add('q', brand);
  else for (const [k, , re] of PRIZES) if (re.test(t)) add('prize', k);
  for (const [re, patch] of PHRASES) if (re.test(t)) for (const [k, v] of Object.entries(patch)) if (!f[k]) add(k, v);
  return { filter: f, understood: used.length > 0 };
}
