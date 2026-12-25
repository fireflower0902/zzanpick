// 수집 소스 정의. 원칙: ① 공식 RSS/오픈API 우선 ② robots.txt 준수 ③ 제목·요약·링크만 저장(본문·이미지 복제 금지)
// ④ 원문으로 아웃링크해서 원 사이트에 트래픽을 돌려준다. 새 소스를 추가할 땐 이용약관도 확인할 것.
import { politeFetch, parseRss } from './fetch.js';
import { categorize, parseDealTitle, parseDeadline, guessMethod, guessBenefit, parseHits, toIso, ymd } from './parse.js';
import { cleanDeal, classifyReward, isQuizAnswer, eventQuality } from './clean.js';

// 말머리 없이 올라오는 퀴즈 글("토스 퀴즈 정답")에서 앱 이름을 찾기 위한 목록
const KNOWN_APPS = /^(토스|카카오페이|카카오뱅크|케이뱅크|네이버페이|신한\s*(슈퍼)?\s*SOL|신한|KB\s*Pay|KB스타뱅킹|하나Pay|하나원큐|우리WON|모니모|캐시워크|캐시닥|OK캐쉬백|오퀴즈|무신사|버즈빌|지니어트|비트버니)/i;

const ppomppuId = link => link.match(/[?&]no=(\d+)/)?.[1] || link;

function ppomppuRss(boardId, label) {
  return () => politeFetch(`https://www.ppomppu.co.kr/rss.php?id=${boardId}`).then(parseRss).then(items => ({ items, label }));
}

export const SOURCES = [
  {
    key: 'ppomppu:ppomppu', label: '뽐뿌 국내핫딜', kind: 'deal',
    load: ppomppuRss('ppomppu'),
    map: it => dealRow('ppomppu:ppomppu', 'deal', it),
  },
  {
    key: 'ppomppu:ppomppu4', label: '뽐뿌 해외핫딜', kind: 'deal',
    load: ppomppuRss('ppomppu4'),
    map: it => dealRow('ppomppu:ppomppu4', 'deal', it),
  },
  {
    key: 'ppomppu:coupon', label: '뽐뿌 쿠폰·적립', kind: 'reward',
    load: ppomppuRss('coupon'),
    map: it => dealRow('ppomppu:coupon', 'reward', it),
  },
  {
    key: 'ruliweb:hotdeal', label: '루리웹 유저 핫딜', kind: 'deal',
    load: () => politeFetch('https://bbs.ruliweb.com/market/board/1020/rss').then(parseRss).then(items => ({ items })),
    map: it => ({ ...dealRow('ruliweb:hotdeal', 'deal', it), ext_id: it.link.match(/read\/(\d+)/)?.[1] || it.link }),
  },
  {
    // 주의: id=event 는 2020년 이후 갱신이 멈춘 게시판. 현재 이벤트 게시판은 event2.
    key: 'ppomppu:event2', label: '뽐뿌 이벤트', kind: 'event',
    load: ppomppuRss('event2'),
    map: it => {
      // 이벤트 게시판에 섞인 퀴즈 정답 글은 퀴즈·적립으로 보낸다
      if (isQuizAnswer(it.title)) return dealRow('ppomppu:event2', 'reward', it);
      const p = parseDealTitle(it.title);
      const posted = new Date(toIso(it.pubDate));
      const closed = /\((완료|종료|마감됨)\)|^\s*(완료|종료)\b/.test(it.title);
      const text = it.title + ' ' + it.description;
      const row = {
        table: 'events', kind: 'event', source: 'ppomppu:event2', ext_id: ppomppuId(it.link),
        title: (p.name || it.title).replace(/^\((완료|종료|오늘마감)\)\s*/, '').replace(/\s*\(~[^)]*\)\s*$/, '').replace(/[!！]+\s*$/, '').trim(),
        raw_title: it.title, host: p.store, benefit: guessBenefit(text), method: guessMethod(text),
        deadline: closed ? ymd(new Date(posted.getTime() - 86400000)) : (parseDeadline(it.title, posted) || parseDeadline(it.description, posted)),
        summary: it.description.slice(0, 140), link: it.link, found_link: it.link, posted_at: posted.toISOString(),
        views: parseHits(it.hits), found_urls: outLinks(it.description),
      };
      row.quality = eventQuality(row);
      return row;
    },
  },
  {
    // 행정안전부_대한민국 공공서비스(혜택) 정보 (공공데이터포털 15113968). 인증키 필요 → .env 의 DATA_GO_KR_KEY
    key: 'gov24', label: '정부24 공공서비스(혜택)', kind: 'gov',
    enabled: () => !!process.env.DATA_GO_KR_KEY,
    load: async () => {
      const url = `https://api.odcloud.kr/api/gov24/v3/serviceList?page=1&perPage=100&returnType=JSON&serviceKey=${encodeURIComponent(process.env.DATA_GO_KR_KEY)}`;
      const json = await politeFetch(url, { json: true });
      return { items: json.data || [] };
    },
    map: it => ({
      table: 'events', kind: 'gov', source: 'gov24', ext_id: String(it['서비스ID']),
      title: it['서비스명'], host: it['소관기관명'], benefit: it['지원유형'], method: '신청',
      deadline: parseDeadline(String(it['신청기한'] || '')),
      summary: String(it['서비스목적요약'] || it['지원내용'] || '').slice(0, 160),
      link: it['상세조회URL'] || 'https://www.gov.kr/portal/rcvfvrSvc/main', review: 'approved', posted_at: toIso(it['수정일시'] || it['등록일시']),
    }),
  },
];

/** 글 요약 안의 외부 링크 → 원본 후보 (커뮤니티 자체 링크·이미지 제외). JSON 문자열 또는 null */
function outLinks(text) {
  const urls = [...new Set((text.match(/https?:\/\/[A-Za-z0-9\-._~:/?#@!$&*+,;=%]+/g) || [])
    .map(u => u.replace(/[.,!?…]+$/, ''))
    .filter(u => !/ppomppu\.co\.kr|\.(jpe?g|png|gif|webp)(\?|$)/i.test(u) && !/\.\.\.$/.test(u)))].slice(0, 5);
  return urls.length ? JSON.stringify(urls) : null;
}

function dealRow(source, kind, it) {
  const ext_id = ppomppuId(it.link);
  const base = { table: 'deals', kind, source, ext_id, raw_title: it.title, summary: it.description.slice(0, 140), link: it.link,
    views: parseHits(it.hits), posted_at: toIso(it.pubDate) };
  if (kind === 'reward') {
    const storeM = it.title.match(/^\s*\[([^\]]{1,20})\]/);
    let store = storeM?.[1].trim() || null;
    let title = it.title.replace(/^\s*\[[^\]]*\]\s*/, '');
    if (!store) { const m = title.match(KNOWN_APPS); if (m) { store = m[1]; title = title.slice(m[0].length).trim(); } }
    title = title.replace(/^[\s\-ㅡ:]+/, '').replace(/\s*[!！]+\s*/g, ' ').replace(/\s*ㅡ\s*/g, ' · ').trim();
    return { ...base, store, title: title || it.title, category: '앱테크·적립', ...classifyReward(it.title) };
  }
  const d = cleanDeal(it.title);
  // 가격이 없고 포인트·적립·뽑기 글이면 핫딜이 아니라 퀴즈·적립이다 ("네이버지도 랜덤포인트뽑기")
  if (d.price == null && !d.foreign_price && /포인트|적립|뽑기|퀴즈|출석|리워드/.test(it.title)) return dealRow(source, 'reward', it);
  return {
    ...base, title: d.name || it.title, store: d.store, price: d.price, price_text: d.priceText, shipping: d.shipping,
    category: categorize(`${it.title} ${it.category || ''}`), is_free: d.isFree ? 1 : 0,
    extra_items: d.extra_items, status: d.status, foreign_price: d.foreign_price, member: d.member,
  };
}
