// 게시글 제목에서 구조화된 정보를 뽑아낸다.
// 핫딜 제목 관례: "[쇼핑몰] 상품명 (가격/배송비)"

const CATEGORY_RULES = [
  ['상품권·쿠폰', /상품권|기프티콘|쿠폰|모바일교환권|e쿠폰|금액권|문화상품권|컬쳐랜드|해피머니/],
  ['앱테크·적립', /퀴즈|적립|포인트|캐시|리워드|출석|버즈빌|페이백|만보기|챌린지|미션|정답/],
  ['게임', /PS5|PS4|플스|닌텐도|스위치|스팀|Steam|엑스박스|Xbox|게임|타이틀|DLC|에픽/i],
  // 이용권·브랜드처럼 다른 규칙의 단어를 품고 있는 경우가 많은 분류를 먼저 검사한다 ("키즈월드 종일권", "폴햄 팬츠")
  ['여행·문화', /항공|호텔|숙박|여행|티켓|영화|공연|CGV|메가박스|롯데시네마|렌터카|입장권|종일권|이용권|관람권|키즈월드|워터파크|테마파크/],
  ['패션·뷰티', /폴햄|팬츠|슬랙스|골덴|코듀로이|부츠|어그|버킷햇|이너타이즈|내복/],
  ['식품', /스테이크|등심|안심|목살|콜라|사이다|탄산|당근|채소|고구마|감자|양파|계란|달걀|대게|새우|딤섬|굴비|생선|갈비|불고기|소시지|떡볶이|카레|짜장|볶음밥|식혜|주스|차\b|녹차|홍차|꿀|잼|소스|조미료|오일|올리브|버터|치즈|라면|과자|우유|커피|생수|햄|만두|닭|고기|한우|돼지|삼겹|육개장|김치|쌀|과일|사과|귤|딸기|음료|맥주|치킨|피자|버거|간식|산도|빵|떡|견과|두유|요거트|아이스크림|국밥|도시락|밀키트|김|참치|스팸|식빵/],
  ['생활·주방', /탈취|방향제|세정|세제|휴지|화장지|물티슈|샴푸|치약|칫솔|섬유유연제|바디|로션|주방|냄비|프라이팬|팬|수건|이불|청소|마스크|기저귀|생리대|비누|건전지|전기요/],
  ['디지털·가전', /Apple|AirPods|Watch|애플|시계|워치|DDR|메모리|로지텍|마샬|코세어|Corsair|삼성|LG|노트북|모니터|키보드|마우스|SSD|HDD|이어폰|헤드폰|버즈|에어팟|갤럭시|아이폰|아이패드|태블릿|충전기|케이블|TV|청소기|에어컨|냉장고|세탁기|공유기|USB|스피커|CPU|그래픽|램|폰/i],
  ['패션·뷰티', /다운|덕다운|구스|남성|여성|키즈|조던|나이키|아디다스|뉴발란스|노스페이스|디스커버리|아이더|플리스|맨투맨|후드|레깅스|티셔츠|셔츠|바지|청바지|패딩|자켓|코트|신발|운동화|양말|가방|모자|화장품|선크림|립|쿠션|향수|팬티|속옷|니트/],
  ['여행·문화', /항공|호텔|숙박|여행|티켓|영화|공연|CGV|메가박스|롯데시네마|렌터카|입장권/],
  ['통신·구독', /요금제|유심|알뜰폰|OTT|넷플릭스|티빙|웨이브|멜론|FLO|구독|멤버십/],
];

export function categorize(text) {
  for (const [name, re] of CATEGORY_RULES) if (re.test(text)) return name;
  return '기타';
}

/** "(13,250원/무료)", "($14.95/$19.64)", "(네멤1,309,000원/무배)" 형태 파싱 */
export function parseDealTitle(title) {
  const storeM = title.match(/^\s*\[([^\]]{1,20})\]/);
  const store = storeM ? storeM[1].trim() : null;
  const tail = title.match(/\(([^()]*)\)\s*$/);
  let priceText = null, shipping = null, price = null;
  if (tail && (/\d\s*원|원\s*$|\$|€|¥|달러|\d\s*불|무료|무배/.test(tail[1]) || /^\s*[\d,]{3,}\s*\//.test(tail[1]))) {
    const [p, s] = tail[1].split('/');
    priceText = p?.trim() || null;
    shipping = s?.trim() || null;
    const won = priceText?.match(/([\d,]+)\s*원/) || priceText?.match(/^\s*([\d]{1,3}(?:,\d{3})+|\d{3,})\s*$/);
    if (won) price = parseInt(won[1].replace(/,/g, ''), 10);
    if (shipping && /^(무료|무배|무료배송)$/.test(shipping)) shipping = '무료배송';
  }
  if (price == null) {
    const any = title.match(/([\d]{1,3}(?:,\d{3})+|\d{3,})\s*원/);
    if (any) { price = parseInt(any[1].replace(/,/g, ''), 10); priceText = priceText || any[0]; }
  }
  let name = title.replace(/^\s*\[[^\]]*\]\s*/, '');
  if (priceText || shipping) name = name.replace(/\([^()]*\)\s*$/, '');
  name = name.trim();
  const isFree = /(^|[^\d,])0원|무료\s*(나눔|증정|체험|이용|듣기|쿠폰)|공짜|100%\s*증정|\(무료\//.test(title) || price === 0;
  return { store, name, priceText, shipping, price, isFree };
}

/** 이벤트 제목에서 마감일 추출: "(~7/30)", "(~12.31)", "~2026.1.15", "1/5까지" */
export function parseDeadline(text, now = new Date()) {
  if (/오늘\s*마감|금일\s*마감|~\s*\d{1,2}:\d{2}\s*까지|오늘\s*\(\d{1,2}\/\d{1,2}\)|오늘\s*(오전|오후)?\s*\d{1,2}시/.test(text)) return ymd(now);
  if (/내일\s*마감/.test(text)) return ymd(new Date(now.getTime() + 86400000));
  const pats = [
    /~\s*(20\d{2})[./-](\d{1,2})[./-](\d{1,2})/,
    /~\s*(\d{1,2})[./](\d{1,2})/,
    /(\d{1,2})[./](\d{1,2})\s*까지/,
    /(\d{1,2})월\s*(\d{1,2})일\s*까지/,
  ];
  for (const re of pats) {
    const m = text.match(re);
    if (!m) continue;
    let y, mo, d;
    if (m.length === 4) [y, mo, d] = [+m[1], +m[2], +m[3]];
    else {
      [mo, d] = [+m[1], +m[2]];
      y = now.getFullYear();
      // 기준일(게시일)보다 2달 넘게 이전이면 해를 넘긴 마감으로 본다. (12월 글의 "~1/15" → 내년)
      const cand = new Date(y, mo - 1, d);
      if (cand < new Date(now.getFullYear(), now.getMonth() - 2, now.getDate())) y += 1;
    }
    if (mo < 1 || mo > 12 || d < 1 || d > 31) continue;
    return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  return null;
}

export function guessMethod(text) {
  if (/선착순|선착/.test(text)) return '선착순';
  if (/전원|100%|모두\s*증정|누구나/.test(text)) return '전원';
  if (/추첨|응모|당첨|경품|댓글|공유|인증|이벤트/.test(text)) return '추첨';
  return '기타';
}

/** 뽐뿌 RSS의 <hits> [a|b|c|d] 에서 조회수(두 번째 값)를 쓴다. */
export function parseHits(h) {
  const m = h?.match(/\[\s*(\d+)\|(\d+)/);
  return m ? +m[2] : 0;
}

export function toIso(pubDate) {
  const d = new Date(pubDate);
  return isNaN(d) ? new Date().toISOString() : d.toISOString();
}

/** 한국시간 기준 YYYY-MM-DD */
export function ymd(d) {
  return new Date(d.getTime() + 9 * 3600_000).toISOString().slice(0, 10);
}

const BENEFIT_RE = /(스타벅스|아메리카노|커피|기프티콘|상품권|네이버\s*포인트|네이버페이|포인트|페이백|치킨|배달의민족|배민|케이크|이용권|관람권|에어팟|아이패드|갤럭시|현금|적립금|쿠폰|굿즈|마스크|[\d,]+\s*(?:원|만원|P|p))/;
export function guessBenefit(text) {
  const m = text.match(BENEFIT_RE);
  return m ? m[1] : null;
}
