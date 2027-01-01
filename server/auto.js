// 자동 게시: 주최 측 원본을 다시 읽어, 경품과 마감일이 글자로 적혀 있고 구매 조건이 없는 이벤트만 사람 없이 올린다. (docs/ADMIN.md)
// 조금이라도 애매하면 올리지 않고 확인 대기에 그대로 둔다. 올린 것은 매일 다시 읽어 끝났거나 내용이 달라졌으면 내린다.
import { db } from './db.js';
import { extractEvent, findDates, clean, coreTitle, bodyOf, yearsOld, postedOn, staleYears, fullDate, longYear } from './crawler/extract.js'; export { bodyOf };
import { COLLECTOR, TELLER } from './crawler/scout.js';
import { likeness } from './events.js';

const plus = (d, n) => new Date(Date.parse(d) + n * 86400_000).toISOString().slice(0, 10);
export const setting = { get: k => db.prepare('SELECT value FROM settings WHERE key = ?').get(k)?.value ?? null, set: (k, v) => db.prepare('INSERT INTO settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(k, String(v)) };
export const autoOn = () => setting.get('auto_publish') !== '0';
const PER_DAY = 80, PER_HOST = 3; // 하루에 올리는 수, 한 곳에서 하루에 올리는 수

// ── 경품 ── 이름표에 있는 말만 경품으로 본다. 문장을 잘라 붙이지 않는다
const BRAND = '스타벅스|투썸플레이스|투썸|이디야|메가\\s?MGC\\s?커피|메가\\s?커피|컴포즈\\s?커피|빽다방|폴\\s?바셋|배스킨라빈스|베스킨라빈스|던킨|파리바게[뜨트]|뚜레쥬르|성심당|BHC|BBQ|교촌|굽네|푸라닭|도미노|맥도날드|버거킹|롯데리아|맘스터치|배달의\\s?민족|배민|요기요|올리브영|다이소|CU|GS25|GS칼텍스|세븐일레븐|이마트24|이마트|홈플러스|신세계(?:백화점)?|롯데(?:백화점)?|현대백화점|교보문고|CGV|메가박스|롯데시네마|구글\\s?플레이|컬쳐랜드|편의점|백화점|주유|모바일|문화|도서|외식|온누리|농촌사랑';
const NOUN = '네이버\\s?페이(?:\\s?포인트)?|N\\s?페이(?:\\s?포인트)?|카카오\\s?페이(?:\\s?포인트)?|토스\\s?포인트|기프티콘|기프트\\s?콘|기프트\\s?카드|상품권|교환권|금액권|영화\\s?(?:관람권|예매권)|(?:커피|치킨|피자|간식|음료)\\s?(?:쿠폰|기프티콘|교환권|세트)|아메리카노|카페\\s?라떼|치킨|피자|케이크|아이스크림|바나나맛?\\s?우유|도넛|커피|에어팟(?:\\s?(?:프로|맥스))?|갤럭시\\s?(?:워치|버즈|탭)|애플\\s?워치|아이패드|닌텐도\\s?스위치|다이슨|텀블러|머그컵|에코백(?!스)|굿즈|달력|캘린더|다이어리|키링|인형|우산|도서|배송비\\s?쿠폰|입장권|초대권|숙박권|관람권|이용권';
const AMT = '(?:\\d{1,3}(?:,\\d{3})+|\\d+(?:\\.\\d)?\\s?(?:만|천)|\\d{4,6}|(?<![\\d가-힣])만)\\s?원(?:\\s?(?:권|상당))?';
const PRIZE = new RegExp(`(?:(${AMT})(?:의)?\\s*)?(?:(${BRAND})\\s*)?(?:(${AMT})\\s*)?(${NOUN})(?:\\s*[(]?(${AMT})[)]?)?`, 'i');
const GIVE = /경품|증정|추첨|당첨|선물|드립니다|드려요|드리는|지급|시상|상품\s*[:：]|\d+\s*명/;
const NOT_GIVE = /유효\s*기간|제세\s*공과금|수수료|관리\s*내역|구매|결제|환불|환전|분실|할인|판매|품절|교환\s*(방법|안내)|사용\s*(방법|안내)|주문|장바구니|잔액|사전\s*예약|출시|신메뉴|상위\s*\d|가장\s*많이/;
/** '이벤트 경품: 갓 책갈피 (3명)'처럼 이름표와 사람 수(또는 금액)가 함께 적힌 줄은, 목록에 없는 물건이라도 적힌 그대로 경품으로 본다 */
const TAG = /^[^가-힣a-z0-9]*(?:\d[.)]\s*)?(?:이벤트|참여|당첨|추첨|응모)?\s*(?:경품|선물|상품)\s*(?:안내|내용)?\s*[①-⑩]?(?=\s|[:：|｜\-]|$)\s*[:：|｜\-]?\s*/i, MANY = /\s*[(（\[,|｜/·\-]?\s*(?:총|각|추첨)?\s*\d[\d,]*\s*(?:명|인(?![가-힣])|분(?!\s*(?:간|이내)))[^\n]*$/;
const VAGUE = /소정|다양한|푸짐한|특별한|풍성한|기념품|경품|선물|상품|증정품|사은품|랜덤|등등|외|총|및|의|을|를/g;
function tagged(lines) {
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].match(TAG); if (!t || lines[i].length > 120) continue; let v = lines[i].slice(t[0].length), line = lines[i]; if (!v && lines[i + 1]) { v = lines[i + 1].replace(/^[^가-힣a-z0-9「『‘“'"]+/i, ''); line = lines[i + 1]; }
    if (!v || v.length > 90 || NOT_GIVE.test(v) || /부담|기준이|\d\s*인\s*\d\s*실|씩\s*추첨|에게|분께/.test(v) || /발송|발표|제공|지급|드립|드려|해당|경우|까지|에게|분께|취소|등수|니다|추후|공지|예정|별도|부담|\d\s*등(?![가-힣])/.test(v.replace(MANY, '')) || !(MANY.test(v) || (/경품\s*(?:안내|내용)?\s*[:：|｜]/.test(t[0]) && v.length <= 45) || lines.slice(Math.max(0, i - 3), i + 4).some(l => /(?:당첨|추첨|선정)\s*(?:인원|자\s*수)?\s*[:：]\s*(?:총\s*)?\d+\s*명/.test(l)) || /\d\s*(?:만|천)?\s*원\s*(?:권|상당)/.test(v))) continue;
    const name = v.replace(/\*{2,}/g, '').replace(/^\s*(?:\d{1,2}[.)]\s+|(?:블로그|유튜브|인스타그램|페이스북)\s*[:：]\s*)/, '').replace(/[\[\]]/g, ' ').replace(/^[^가-힣a-z0-9「『‘“'"《<(]+/i, '').replace(MANY, '').replace(/^(?:(?:추첨|선착순|대상|최우수상?|우수상?|\d+등)\s*[|｜:：\-]?\s+|\d\s+(?=[가-힣]))/, '').replace(/\s*[(（][^)）]*$/, '').replace(/\s*[,|｜:：*\-]+\s*$/, '').replace(/\s*총\s*\d[\d,]*\s*(?:장|개|잔|매)\s*!?$/, '').replace(/\s*(증정|선물)$/, '').replace(/[\s—–×•·,]+$/, '').replace(/\s+/g, ' ').trim();
    if (/^(추첨|선착순|대상|메가박스|CGV|롯데시네마|스타벅스|투썸플레이스|올리브영|배달의\s?민족|배민|네이버)$/i.test(name) || /(시|달성)\s*[:：]/.test(name)) continue;
    if (name.length >= 2 && name.length <= 40 && name.replace(VAGUE, '').replace(/[^가-힣a-z]/gi, '').length >= 2) return { name, line: line.slice(0, 120) };
  }
  return null;
}
/** 글에서 경품 이름을 찾는다 → { name, line } | null */
export function prizeOf(title, lines) {
  const pick = s => {
    s = s.replace(/[\[\]「」『』]/g, ' '); const m = PRIZE.exec(s); if (!m) return null; const [, a1, brand, a2, noun, a3] = m, amt = a1 || a2 || a3; if (noun === '이용권' && !brand && !amt) return null; // 무엇을 이용하는지 알 수 없다
    if (/^(도서|커피|치킨|피자|우산|인형|달력|굿즈|케이크)$/.test(noun) && !brand && !amt && !new RegExp(`${noun}[^가-힣]{0,3}(쿠폰|증정|지급|선물|\\d+\\s*(명|잔|개|마리|판|세트)|을|를|추첨)`).test(s)) return null; // 흔한 낱말은 준다는 말이 바로 붙어 있을 때만
    const neat = x => x.replace(/\s+/g, ' ').trim(); return [brand && neat(brand), neat(noun), amt && neat(amt).replace(/\s?상당$/, '')].filter(Boolean).join(' ').slice(0, 40);
  };
  let best = null; if (GIVE.test(title) || /이벤트|퀴즈|설문/.test(title)) { const n = !/할인|판매/.test(title) && pick(title); if (n && /원/.test(n)) return { name: n, line: title }; best = n ? { name: n, line: title } : null; }
  if (!best) for (const l of lines) { if (l.length > 240 || !GIVE.test(l) || NOT_GIVE.test(l) || BANNER.test(l)) continue; const n = pick(l); if (n && (!best || (/원|만/.test(n) && !/원|만/.test(best.name)))) best = { name: n, line: l.slice(0, 120) }; if (best && /원/.test(best.name)) break; }
  const t = tagged(lines); // '기프티콘'보다 이름표에 적힌 '쿠팡이츠 1만원 쿠팡캐시 교환권'이 낫다
  const flat = x => x.replace(/\s/g, ''); // 같은 이름인데 이름표 쪽이 더 온전하면('다이소 모바일 금액권 1만원권') 그쪽을 쓴다
  return t && best && (!/원/.test(best.name) || flat(t.name).includes(flat(best.name))) ? t : best || t;
}

// ── 마감일 ──
const PERIOD = /(응모|참여|이벤트|행사|신청|접수|설문|투표|조사|퀴즈|진행|모집)\s*(기간|마감|일정|일시)|^\W{0,4}기\s*간|기간\s*[:：]|마감일?\s*[:：]/, UNTIL = /까지/, NOT_END = /발표|발송|배송|수령|유효|사용\s*기한|교환|전시|상영|운영\s*시간|환급|취소|휴무|점검|개인\s*정보|보유|이용\s*기간|게시\s*기간|구매|순회|개최|열립니다|축제/;
/** 당첨 발표·안내 날짜는 마감일이 아니다: '12.31 – 1.3 (1.5 개별 DM 안내)', '~ 1.3 당첨자 발표 1.5' */
const noNews = l => l.replace(/\s*[(（][^)）]*(안내|발표|DM|발송|공지|연락|지급)[^)）]*[)）]/g, ' ').replace(/당첨자?\s*발표.*/, '');
/** 응모 마감일. 서로 다른 날짜가 섞여 있어 하나로 정할 수 없으면 null (지난 날짜가 섞여 있으면 옆 글이나 지난 회차의 날짜일 수 있다) → { day, line } */
export function endOf(title, lines, today, hint = null) {
  const now = new Date(today + 'T03:00:00Z'), max = plus(today, 100), year = s => /20\d\d\s*[.\-\/년]|['’]\s?\d\d\s*[.\-\/년]|\d\d\.\d{1,2}\.\d{1,2}/.test(s);
  // 해가 적히지 않은 날짜는, 글에 요즘 날짜(연도 포함)가 있을 때만 올해 것으로 본다
  const recent = lines.some(l => [...l.matchAll(/(20\d\d)\s?[.\-\/년]\s?(\d{1,2})\s?[.\-\/월]\s?(\d{1,2})/g)].some(m => { const d = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`; return d >= plus(today, -75) && d <= max; }));
  const get = re => { const m = new Map(); for (const l of [title, ...lines]) { if (l.length > 300 || !re.test(l) || NOT_END.test(noNews(l))) continue; const d = days(noNews(l), now).at(-1); if (d && (year(l) || recent)) m.set(d, l.slice(0, 120)); } return m; };
  const strong = get(PERIOD), weak = get(UNTIL);
  for (const m of [strong, weak]) { const all = [...m.keys()], live = all.filter(d => d >= today); if (hint && m.has(hint) && hint >= today && hint <= max) return { day: hint, line: m.get(hint) }; if (live.length === 1 && all.length === 1) return live[0] <= max ? { day: live[0], line: m.get(live[0]) } : null; if (all.length) return null; }
  return null;
}
/** '26.12.21 ~ 27.1.3' 처럼 두 자리 해가 붙은 날짜도 읽는다 */
const days = (l, now) => findDates(longYear(l), now);

// ── 올리지 않을 것 ──
const BUY = /구매\s*(시|후|고객|금액|인증|자|하신|한\s|완료|확정|건)|결제\s*(시|후|고객|금액|하신|한\s|완료)|주문\s*(시|후|고객|하신|한\s|완료)|예매\s*(시|후|고객|자|하신)|이용\s*금액|\d\s*만?\s*원\s*이상|투숙|정기\s*구독|유료\s*(회원|가입)|계약\s*(시|고객|하신)|수강\s*(신청|등록)|(상담|예약)\s*(시|후|완료|고객|신청)|영수증|(교체|장착|설치|시공|렌탈|개통)\s*(시|후|하신|완료|고객)(?!간)|[\d한두세네]\s*(본|개|매|장|박스|병|세트)\s*이상\s*(교체|구매|구입|주문)|구입\s*(시|후|고객|하신|금액)|답례품|기부\s*(하신|한\s|하고|시\s|후|금액|인증|완료)|매수\s*(시|후|고객|하신|한\s|금액|이벤트|인증)/;
const MENU = /주문\s*(배송)?\s*조회|주문\s*내역|구매\s*(후기|안전|평)|장바구니|에스크로|구매\s*조건\s*없|구매\s*없이|무통장/;
const LIMIT = /재학생|재직자|교직원|임직원|본교|교내|학부생|대학원생|신입생|졸업생|동문|조합원|회원사|입주민|입주자|원생|가맹점주|소속\s*(직원|기관|학생)|(대상|자격)[^\n]{0,30}(구민|시민|군민|도민|주민|거주)|[가-힣]{2,4}(구|시|군)에?\s*(거주|주소)|종사자|의료진|면허\s*번호|연회비|정회원|준회원|(골드|블루|그린|VIP|유료|우수)[^\n가-힣]{0,3}(블루|골드|그린)?\s*회원|회비\s*(완납|납부)|사번|학번|약사|간호사|교사|공무원/;
const MONEY = /수수료|무이자|(?<!(?:도서|장서|책|자료)\s?)대출(?!\s?(?:도서|증|반납|회원|권수|자료))|금리|환전|환율|청약|증권|계좌\s*개설|카드\s*(발급|신청)|보험|휴면|주식|펀드|코인|가상\s?자산|거래소|IRP|ISA\b|ETF/;
const OTHER = /공모전|서포터즈|기자단|체험단|홍보대사|모집|선발|수강|교육생|강좌|특강|세미나|포럼|콘퍼런스|컨퍼런스|대회|콘테스트|마라톤|캠프|투어|워크숍|박람회|전시회|공연|채용|입찰|할인|특가|세일|판매|기획전|사전\s*예약|출시|멤버십|추천인|친구\s*(초대|추천)|당첨자|결과|종료|마감된/;
// '조기 종료될 수 있습니다'는 흔한 안내 문구라 끝난 것으로 보지 않는다
const OVER = /종료된\s*이벤트\s*(입니다|이에요|예요)|이벤트[가는은]?\s*(이미\s*)?(종료|마감)\s*(되었|됐|했)|(응모|참여|접수|신청)[가는은이]?\s*(종료|마감)\s*(되었|됐)|조기\s*(종료|마감)\s*(되었|됐|했|하였|안내|공지|[\])】]|$)/m;
const NOTICE = /[^\n.]{0,60}(사이트|홈페이지|콘텐츠|컨텐츠)[^\n.]{0,30}저작권법[^\n.]{0,30}무단\s*전재[^\n]{0,40}/g; // 회사 홈페이지 맨 아래의 저작권 안내문은 기사 표시가 아니다
const NEWS = /기자\s*[=\]]|무단\s*전재|저작권자\s*(ⓒ|©|\()|[가-힣]{2,4}(?<!구)\s*기자\s|기사\s*(제보|입력|원문|본문)|전체\s*기사|입력\s*[:：]?\s*20\d\d\s?[.\-]|선호\s*(뉴스|매체)|사진\s*(출처|제공)?\s*[:：=]\s*[^\n]{0,30}(제공|인스타그램|공식)|보도\s*자료\s*(제공|배포)/;
/** 게임 안에서만 쓰는 보상: 두 낱말 이상 나오면 게임 이벤트로 본다 */
const GAME = /퀘스트|인게임|패치\s*노트|킬피드|길드|캐시샵|접속\s*(보상|유지)|출석\s*보상|미니\s*게임|스킨|서버\s*(점검|이전|통합)|레벨\s*\d|던전|몬스터|강화석|확률\s*공시|캐릭터\s*(생성|명)|닉네임\s*우편|우편함|점프맵|\d\s*크리스탈|런처\s*안내|유저\s*상점|마인크래프트|디스코드\s*(연동|포럼)|서버\s*위키/g;
/** 다른 곳의 소식을 옮겨 적은 글 */
const COPIED = /[\[(<]\s*출처\s*[\])>]|(^|\n)\s*(출처|원문)\s*[:：]|(본문|원문)\s*혹은\s*공고문|원문\s*(보기|바로\s*가기|링크)|주최자\s*공지|주최\s*측\s*(홈페이지|사정)[^\n]{0,20}(확인|문의)/;
/** 누구나 글을 올리는 홍보 게시판: 주최 측 글이 아니다 */
const ADBOARD = /무료\s*(홍보|광고)\s*게시판|자유롭게\s*홍보|공모전\s*(무료\s*)?(등록|견적\s*요청|대행\s*문의)|배너\s*광고\s*및\s*공모전/;
/** 화면 위아래에 붙는 배너 줄: 다른 이벤트의 경품일 수 있다 */
const BANNER = /→|응모하기\s*$|추첨\s*D-\d/;
/** 당첨되면 후기나 SNS 글을 꼭 올려야 하는 것: 경품 응모보다 체험단에 가깝다 */
const DUTY = /(?:콘텐츠|후기|리뷰|게시물)[^\n]{0,20}(?:업로드|작성|게시|등록)[^\n]{0,6}필수|미션[^\n]{0,12}필수[^\n]{0,8}수행|(?:미션|후기|리뷰)[^\n]{0,6}미(?:이행|작성|등록)/;
const ASK = /추첨|당첨|선착순|경품|전원\s*(증정|지급)|100%\s*(증정|지급)/;
const WIN = /성인\s*인증|토토|카지노|바카라|먹튀|유흥|성형|시술|의원|치과|한의원|담배|주류|와인|위스키|맥주|소주|NFT|업비트|빗썸|디지털\s*(컬렉션|자산)/;

/** 게시판 글자에 붙은 꼬리표를 떼고 제목만 남긴다 */
export function tidy(raw) {
  let s = clean(String(raw || '')).replace(/^\s*20\d\d\s*년\s*\d{1,2}\s*월\s*\d{1,2}\s*일\s*(\([월화수목금토일]\))?\s+(?=.{8})/, '').replace(/[\p{Extended_Pictographic}\uFE0F\u200d★☆♥♡◆◇■□▶►▷●○※✔✓]/gu, ' ');
  s = s.replace(/^\s*(공지\s*사항|공지|새\s?글|NEW|HOT|진행\s?중?|D-?\s?(\d+|DAY)|모집중|접수중|이벤트\s*(?=\[)|(?!20\d\d\s)\d{1,5}(?=\s+\S))\s*[:|·\]\-]?\s+/i, '').replace(/\s*(등록일|작성일|작성자|게시일|조회\s*수?|기간|참여\s*기간|응모\s*기간|당첨자?\s*발표일?|첨부\s*파일|자세히\s*보기|바로\s*가기|더\s*보기)\s*[:：]?\s*(\d.*|~.*|:.*|)$/, '');
  s = s.replace(/\s*[(\[]?\s*[~∼～]\s*\d{1,2}\s*[.\/월]\s*\d{1,2}\s*일?\s*(\([월화수목금토일]\))?\s*(까지)?\s*[)\]]?\s*$/, '').replace(/\s*(20\d\d[.\-\/]\s?\d{1,2}[.\-\/]\s?\d{1,2}\.?\s*([~∼-]\s*)?)+$/, '').replace(/\s+(새\s?글|N|NEW|HOT|진행\s?중)\s*$/i, '');
  s = s.replace(/\s+/g, ' ').trim(); if ((s.match(/\[/g) || []).length !== (s.match(/\]/g) || []).length) s = s.replace(/^\[\s*|\s*\]$/g, ''); if ((s.match(/\(/g) || []).length > (s.match(/\)/g) || []).length) s = s.replace(/\s*\([^)]*$/, '');
  return s.trim();
}
const grams = s => { const t = String(s).toLowerCase().replace(/[^0-9a-z가-힣]/g, ''); return new Set([...t].slice(1).map((c, i) => t[i] + c)); };
const plainTitle = s => s.replace(/이벤트|댓글|참여|하기|안내|공지|경품|증정|추첨|퀴즈|설문|조사|응모|[^가-힣a-z0-9]/gi, '');
/** 도메인만 있는 주최 이름을 페이지 제목에서 찾은 이름으로 바꾼다 */
export function hostOf(host, pageTitle, spotName = null) {
  host = String(host || '').replace(/^\s*[\[(]?\s*(event|이벤트|notice|공지(사항)?)\s*[\])]\s*.*$/i, '').replace(/\s*[-|(]?\s*(대표|공식)?\s*(홈페이지|누리집|사이트|국문|한국어|공식몰|쇼핑몰)\)?\s*$/, '').replace(/\s*(대표|공식)$/, '').trim() || null;
  if (host && !/^[\w.-]+\.\w{2,}$/.test(host)) return host;
  for (const x of [...String(pageTitle || '').split(/\s*[|<>»:–—·]\s*|\s-\s/).reverse(), ...String(spotName || '').split(/\s*[|<>»:–—·]\s*|\s-\s/)]) { const s = x.trim(); if (s.length >= 2 && s.length <= 18 && /[가-힣]/.test(s) && !/이벤트|공지|안내|게시판|홈페이지|소식|목록|상세|페이지|메인|뉴스|알림|환영|\d{2,}/.test(s)) return s; }
  return host || null;
}

/** 목록의 설명까지 한 줄로 붙어 온 제목: 앞의 '…이벤트'까지만 쓴다. 자를 자리가 없으면 그대로 둔다(너무 길어 올리지 않는다) */
const headOf = t => t.match(/^.{5,60}?(이벤트|퀴즈|만족도\s*조사|설문\s*조사|챌린지|투표)(\s*이벤트)?(?=[\s,!.｜|:~(]|$)/)?.[0] || t;

/** '주최: ○○생명'처럼 적힌 이름이 이 사이트 이름과 다르면 남의 이벤트를 소개하는 글로 본다 */
const byOther = (lines, site) => { const flat = s => s.toLowerCase().replace(/\(주\)|㈜|주식회사|[^0-9a-z가-힣]/g, ''); for (const l of lines) { const m = l.length <= 60 && l.match(/^\W{0,3}주최(?:사|자|기관)?\s*[:：]\s*([^,/·|(]{2,25})/); if (m && flat(m[1]).length >= 2 && !flat(site).includes(flat(m[1]))) return true; } return false; };
/** 쇼핑몰 바닥글의 책임 안내('상거래의 책임은 구매자와 판매자에게 있습니다'): 이벤트의 구매 조건이 아니다 */
const FOOTER = /(상거래|거래|상품\s*판매|통신판매)[^.]{0,60}(책임|당사자|중개)/;
/** 경품 줄부터 이어지는 줄에 적힌 사람 수를 더한다: '치킨 (20명)' 다음 줄 '커피 (30명)' → 50 */
/** 금융 상품 이야기인지. 보험사 이름('○○손해보험')과 도서관의 '대출'(책 빌리기)은 금융 상품으로 보지 않는다 */
const money = (s, lib) => MONEY.test(s.replace(/(손해|생명|화재)보험(?!\s*(가입|상담|상품|견적|비교|계약|료))/g, ' ').replace(lib ? /대출/g : /(?!)/, ' '));
export function peopleOf(line, lines) {
  let i = lines.findIndex(l => l.length >= 6 && (l.startsWith(line) || line.endsWith(l))), sum = 0; if (i < 0) return null;
  for (; i < lines.length; i++) { const m = [...lines[i].matchAll(/(\d[\d,]*)\s*(?:명|인(?=\s*[)）\]])|분)(?!\s*(?:간|이내))/g)]; if (m.length !== 1 || !/(?:명|인|분)\s*(?:추첨)?\s*[)）\]]?\s*$/.test(lines[i])) break; sum += +m[0][1].replace(/,/g, ''); }
  return sum || null;
}
/** 이름이 비슷하면 같은 이벤트로 본다. 유튜브는 '○○ 유튜브 댓글 이벤트'처럼 이름이 다 비슷해서 채널과 마감일로 가른다 */
const PLAIN = /유튜브 (댓글 )?이벤트$/;
export const sameEvent = (a, b) => a.source === 'youtube' && b.source === 'youtube' ? a.host === b.host && a.deadline === b.deadline : !(PLAIN.test(a.title) || PLAIN.test(b.title)) && likeness(a.title, b.title) >= (a.deadline === b.deadline ? .5 : .7);
/** 원본(r = extractEvent 결과)을 보고 올려도 되는지 정한다 → { ok, why, f(고칠 값), proof(근거 문장) } */
export function judge(e, r, today) {
  const no = why => ({ ok: false, why }); if (!r.ok || r.manual || !r.text) return no('원본을 글자로 읽을 수 없음');
  const text = r.text, lines = text.split('\n').map(s => s.trim()).filter(s => s.length >= 4), real = lines.filter(l => !MENU.test(l)), page = r.fields.title || '', host = new URL(r.final_url).hostname;
  const own = tidy(coreTitle(e.title, text)), whole = plainTitle(own).length >= 4 ? own : tidy(page) || own, // 게시판에 '댓글 이벤트'라고만 적혀 있으면 원본의 제목을 쓴다
    title = whole.length > 70 ? headOf(whole) : whole, all = `${title}\n${page}`;
  if (/\.(ac|hs|ms|es|sc)\.kr$|\.edu$/.test(host)) return no('학교 안 이벤트');
  if (NEWS.test(text.replace(NOTICE, ' ')) || /news(?!room)|ilbo|times|(?<!ex)press|journal|paper/i.test(host)) return no('뉴스 기사'); if (new Set(text.match(GAME) || []).size >= 2) return no('게임 안 이벤트'); if (COPIED.test(text) || /\/articles?\/\d/.test(new URL(r.final_url).pathname)) return no('다른 곳의 소식을 옮긴 글'); if (ADBOARD.test(text) || TELLER.test(page) || TELLER.test(e.host || '') || TELLER.test(r.fields.host || '')) return no('주최 측 주소가 아님'); if (byOther(lines, `${page} ${r.fields.host || ''} ${e.spot_name || ''} ${host}`)) return no('주최 측 글인지 분명하지 않음');
  if (WIN.test(all)) return no('올리지 않는 업종'); const lib = /도서관/.test(`${all} ${r.fields.host || ''}`); if (money(all, lib)) return no('금융 상품'); if (OTHER.test(title) && !(e.source === 'youtube' && !/종료|마감된|결과|당첨자|모집|선발|채용|서포터즈|기자단|체험단|할인|특가|판매/.test(title) && /(댓글|퀴즈|시청|구독|출시)[^\n]{0,12}(이벤트|event)|이벤트[^\n]{0,4}(참여|응모)\s*방법/i.test(text))) return no('응모형이 아님'); if (!/추첨/.test(text) && lines.some(l => l.length <= 200 && /(\d\s*(등|위)|순위|랭킹|상위\s*\d+\s*(명|위|등|%)?)\s*(안|권|이내)?에\s*(들|드)/.test(l))) return no('추첨이 아니라 순위로 줌');
  if (/수료|수강|교육\s*이수/.test(title)) return no('강의를 들어야 하는 이벤트');
  if (title.length < 8 || title.length > 70 || plainTitle(title).length < 4) return no('제목이 분명하지 않음'); if (/(대상|최우수상?|우수상|장려상|총?\s*상금)\s*\d[\d,]*\s*(만|천|백|원)/.test(title)) return no('공모전');
  if (!/이벤트|퀴즈|경품|추첨|응모|기프티콘|기프트콘|증정|만족도|설문|소문내기|인증샷|룰렛|챌린지|투표|댓글/.test(title)) return no('응모형이 아님');
  { const a = grams(title), b = grams(text); if ([...a].filter(x => b.has(x)).length < a.size * .8) return no('원본에 같은 제목이 없음'); }
  if (OVER.test(text)) return no('끝났다고 적혀 있음');
  const buy = real.find(l => l.length <= 300 && BUY.test(l) && !(FOOTER.test(l) && !/이벤트|응모|참여|추첨|경품/.test(l))); if (buy || (r.conditions || []).some(c => c.name === '구매 조건')) return no('구매·예약 조건이 있을 수 있음');
  if (LIMIT.test(title) || /면허\s*번호|연회비|회비\s*(완납|납부)/.test(text) || real.some(l => l.length <= 200 && ((/대상|자격|참여|응모/.test(l) && LIMIT.test(l)) || (/대상/.test(l) && /이용\s*(후|하신|한|완료|고객|회원)|(방문|수강|참가)\s*(하신|한|완료|고객|회원)/.test(l))))) return no('참여 대상이 정해져 있음');
  if (real.some(l => /대상|방법|조건/.test(l) && money(l, lib))) return no('금융 상품');
  if (DUTY.test(text)) return no('당첨된 뒤 꼭 해야 할 일이 있음');
  if (!ASK.test(text)) return no('추첨·증정한다는 말이 없음');
  const body = bodyOf(real, title), p = prizeOf(title, body); if (!p) return no('경품이 분명하지 않음'); if (WIN.test(p.name)) return no('올리지 않는 업종');
  if (/(실린|실리신|게재된|게재되신|소개된|채택된|채택되신)\s*(시민|독자|분|고객|회원|사연|후기|글)/.test(p.line)) return no('경품은 글이 실린 사람에게만 줌'); // 설문·퀴즈에 참여만 하면 주는 것처럼 보이지 않게
  const d = endOf(title, body, today, e.source === 'openlist' ? e.deadline : null); if (!d) return no('마감일이 분명하지 않음');
  if (d.day < today) return no('마감이 지남'); if (yearsOld(body, d.day)) return no('적힌 요일이 올해와 맞지 않음'); if (!fullDate(d.line) && staleYears(d.day, postedOn(lines, title))) return no('올린 지 오래된 글');
  const total = (r.candidates?.winners || []).filter(c => c.total), w = total.length === 1 ? total[0].value : (r.candidates?.winners || []).length === 1 ? r.candidates.winners[0].value : (r.candidates?.winners || []).length ? null : peopleOf(p.line, body), ann = r.fields.announce_date;
  const own1 = [...p.line.matchAll(/(\d[\d,]*)\s*(?:명|인(?=\s*[)）\]])|분(?!\s*(?:간|이내)))/g)].map(m => +m[1].replace(/,/g, '')), more = w && own1.length === 1 && own1[0] < w ? ' 외' : ''; // 경품이 여럿인데 첫 경품에 모든 당첨자가 붙어 보이지 않게
  return { ok: true, why: null, f: { title, host: hostOf(e.host || r.fields.host, page, e.spot_name), benefit: p.name + more, deadline: d.day, winners: w, announce_date: ann && ann >= d.day && ann <= plus(d.day, 90) ? ann : null, method: r.fields.method || (/추첨/.test(text) ? '추첨' : '기타'), conditions: (r.conditions || []).map(c => c.name).join(',') || null }, proof: { 경품: clean(p.line).slice(0, 120), 마감: clean(d.line).slice(0, 120) } };
}

/** 확인 대기를 사람이 볼 순서로 나눈다. good: 한두 칸만 채우면 올릴 만함, check: 조건을 읽어 봐야 함, skip: 올릴 것이 아닐 때가 많음 */
const SKIP = /^(다시 보니 )?(뉴스 기사|게임 안|학교 안|다른 곳의|주최 측|올리지 않는|금융 상품|끝났다고|강의를|공모전|마감이 지남|올린 지)/, GOOD = /^(다시 보니 )?(경품은 글이|마감일이|경품이|제목이|원본을 글자로)/;
const LURE = /퀴즈|댓글|기프티콘|기프트콘|추첨|경품|설문|만족도|인증샷|소문내기|초성|투표|룰렛|소원|응모/, SELL = /상품명|인쇄|[1-9]\s?\+\s?1|세일|할인|특가|적립금|구매|분양|예식|시술|\d\s?%|테니스장|사물함|강당|추첨\s*신청|추첨제|로또|래플|체험단|정원\s*\d/;
export function groupOf(e) {
  const t = `${e.raw_title || ''} ${e.title || ''}`, note = e.auto_note && e.auto_note[0] !== '{' ? e.auto_note : '';
  if (/뉴스 기사$/.test(note) && /\.(go|or|re)\.kr(\/|:|$)/.test(e.link || '')) return 'check'; // 공공기관 웹진은 기사처럼 생겼다
  if (/뉴스 기사$/.test(note) && e.deadline && e.benefit && /퀴즈|댓글\s*이벤트/.test(t) && !/진행|개최|실시|운영|성료|눈길|마련|쏜다|기자|…|[‘“'"]/.test(t)) return 'check'; // 신문사가 직접 여는 독자 퀴즈
  if (SKIP.test(note)) return 'skip'; if (e.source === 'user') return 'good';
  if (SELL.test(t) || e.quality === 0) return note && !GOOD.test(note) ? 'skip' : 'check';
  return (!note || GOOD.test(note)) && LURE.test(t) ? 'good' : 'check';
}

/** 주최 측이 아니라 이벤트를 모아 두는 곳·커뮤니티·기사: 읽지도 올리지도 않는다 */
const AGGREGATOR = /eventhouse|event-?(yu|you|pick|mania|zone\.kr)|freeticket|supertoday|thinkcontest|wevity|allcon|campuspick|linkareer|ppomppu|ruliweb|clien|fmkorea|dealbada|quasarzone|arca\.live|dcinside|theqoo|instiz|cafe\.(naver|daum)|tistory\.com|github\.io/i;
const log = (act, target) => db.prepare('INSERT INTO admin_logs (who, act, target) VALUES (?,?,?)').run('자동 게시', act, String(target).slice(0, 200));
// 네이버 블로그는 글자가 있는 모바일 주소로 읽는다 (고객에게 보여 주는 주소는 그대로)
const readable = u => u.replace(/^https?:\/\/blog\.naver\.com\//, 'https://m.blog.naver.com/');
const live = `review = 'approved' AND hidden = 0 AND kind = 'event'`;
const SOURCES = `('watch','openlist','bulk','cafe','web','app','youtube')`; // 회원 제보와 뽐뿌 단서는 사람이 본다

let busy = false;
/** 확인 대기를 훑어 기준에 맞는 것만 올린다. dry면 올리지 않고 결과만 돌려준다 */
export async function runAuto(today, { limit = 60, dry = false, read = extractEvent } = {}) {
  if (busy || (!dry && !autoOn())) return { skipped: true }; busy = true; const out = [];
  try {
    const at = new Date().toISOString(), day = db.prepare(`SELECT COUNT(*) c FROM events WHERE auto = 1 AND date(reviewed_at, '+9 hours') = ?`).get(today).c; let room = PER_DAY - day; if (room <= 0 && !dry) return { posted: 0, full: true };
    const q = db.prepare(`SELECT e.*, (SELECT s.name FROM watch_links l JOIN watch_pages w ON w.id = l.page_id JOIN spots s ON s.id = w.spot_id WHERE l.url = e.link LIMIT 1) spot_name FROM events e WHERE e.review = 'pending' AND e.kind = 'event' AND e.source IN ${SOURCES} AND (e.auto_at IS NULL OR (e.auto_note = '접속 실패' AND e.auto_at < ?)) AND (e.deadline IS NULL OR e.deadline >= ?) ORDER BY e.deadline IS NULL, e.deadline LIMIT ?`).all(new Date(Date.now() - 20 * 3600_000).toISOString(), today, limit);
    await Promise.all(Array.from({ length: 5 }, async () => {
      while (q.length) {
        const e = q.shift(); let j; if ([AGGREGATOR, COLLECTOR].some(x => x.test(new URL(e.link).hostname))) j = { ok: false, why: '주최 측 주소가 아님' }; else try { const r = await read(readable(e.link)); j = !r.ok && !r.http_status && !r.manual ? { ok: false, why: '접속 실패' } : judge(e, r, today); if (r.final_url && j.ok) j.link = /m\.blog\.naver\.com/.test(r.final_url) ? e.link : r.final_url; } catch { j = { ok: false, why: '접속 실패' }; }
        // 확인과 저장은 이어서 한 번에 한다: 같은 원본, 비슷한 제목, 한 곳에서 너무 많이
        if (j.ok) {
          const f = j.f, others = db.prepare(`SELECT id, title, host, link, deadline, source FROM events WHERE id <> ? AND kind = 'event' AND (review IN ('approved','scheduled') OR (review = 'rejected' AND reject_reason IN ('중복','이벤트 아님','광고·홍보성'))) AND (deadline IS NULL OR deadline >= ?)`).all(e.id, today);
          const same = others.find(o => o.link === e.link || o.link === j.link || sameEvent(o, { ...f, source: e.source })) || out.find(o => o.ok && o.id !== e.id && sameEvent({ ...o.f, source: o.source }, { ...f, source: e.source }));
          if (same) j = { ok: false, why: `비슷한 이벤트가 있음 #${same.id}` }; else if ((dry ? out.filter(o => o.ok && o.f.host === f.host).length : 0) + db.prepare(`SELECT COUNT(*) c FROM events WHERE auto = 1 AND host = ? AND date(reviewed_at, '+9 hours') = ?`).get(f.host, today).c >= PER_HOST) j = { ok: false, why: '접속 실패', hold: true };
          else if (room <= 0) j = { ok: false, why: '접속 실패', hold: true };
        }
        out.push({ id: e.id, was: e.title, link: e.link, source: e.source, ...j }); if (dry) continue;
        if (j.ok) { room--; const f = j.f; db.prepare(`UPDATE events SET title = ?, host = ?, benefit = ?, deadline = ?, winners = ?, announce_date = ?, method = ?, conditions = ?, link = ?, found_link = COALESCE(found_link, ?), review = 'approved', reviewed_at = ?, quality = 1, hidden = 0, auto = 1, auto_at = ?, auto_note = ?, link_status = 'ok', link_checked_at = ? WHERE id = ? AND review = 'pending'`).run(f.title, f.host?.slice(0, 30) || null, f.benefit, f.deadline, f.winners, f.announce_date, f.method, f.conditions, j.link || e.link, e.link, at, at, JSON.stringify(j.proof), at, e.id); log('이벤트 게시', `#${e.id} ${f.title}`); }
        else if (!j.hold) db.prepare('UPDATE events SET auto_at = ?, auto_note = ? WHERE id = ?').run(new Date().toISOString(), j.why, e.id);
      }
    }));
    return { looked: out.length, posted: out.filter(o => o.ok).length, items: out };
  } finally { busy = false; }
}

let again = false;
/** 저절로 올린 이벤트를 하루에 한 번 다시 읽는다. 끝났으면 내리고, 마감일이 달라졌으면 고치고, 근거가 사라졌으면 확인 대기로 돌린다 */
export async function recheckAuto(today, { limit = 30, read = extractEvent } = {}) {
  if (again) return { skipped: true }; again = true; const n = { ok: 0, moved: 0, down: 0, back: 0, miss: 0 };
  try {
    for (const e of db.prepare(`SELECT * FROM events WHERE auto = 1 AND ${live} AND deadline >= ? AND link_checked_at < ? ORDER BY link_checked_at LIMIT ?`).all(today, new Date(Date.now() - 20 * 3600_000).toISOString(), limit)) {
      let r; try { r = await read(readable(e.link)); } catch { r = { ok: false }; } const now = new Date().toISOString(), seen = s => db.prepare('UPDATE events SET link_checked_at = ?, link_status = ? WHERE id = ?').run(now, s, e.id);
      if ([404, 410].includes(r.http_status)) { db.prepare(`UPDATE events SET review = 'rejected', reject_reason = '이미 종료', reviewed_at = ?, link_status = 'dead' WHERE id = ?`).run(now, e.id); log('이벤트 내림 (원본이 없어짐)', `#${e.id} ${e.title}`); n.down++; continue; }
      if (!r.ok || !r.text) { seen('blocked'); n.miss++; continue; } // 잠깐 접속이 안 되는 것과 끝난 것은 다르다
      if (OVER.test(r.text)) { db.prepare(`UPDATE events SET review = 'rejected', reject_reason = '이미 종료', reviewed_at = ? WHERE id = ?`).run(now, e.id); log('이벤트 내림 (끝났다고 적힘)', `#${e.id} ${e.title}`); n.down++; continue; }
      const j = judge({ ...e, source: 'openlist' }, r, today);
      if (!j.ok) { db.prepare(`UPDATE events SET review = 'pending', auto = 0, auto_at = ?, auto_note = ? WHERE id = ?`).run(now, `다시 보니 ${j.why}`, e.id); log(`확인 대기로 돌림 (${j.why})`, `#${e.id} ${e.title}`); n.back++; continue; }
      if (j.f.deadline !== e.deadline) { db.prepare('UPDATE events SET deadline = ?, auto_note = ? WHERE id = ?').run(j.f.deadline, JSON.stringify(j.proof), e.id); log(`마감일 고침 ${e.deadline} → ${j.f.deadline}`, `#${e.id} ${e.title}`); n.moved++; } else n.ok++;
      seen('ok');
    }
    return n;
  } finally { again = false; }
}
/** 기계가 모은 후보 가운데 마감이 지났거나 3주 넘게 마감일을 모르는 것은 목록에서 치운다 */
export function sweep(today) { const now = new Date().toISOString(); return Number(db.prepare(`UPDATE events SET review = 'rejected', reject_reason = '이미 종료', reviewed_at = ? WHERE review = 'pending' AND kind = 'event' AND source IN ('watch','openlist','youtube') AND (deadline < ? OR (deadline IS NULL AND crawled_at < datetime('now','-21 days')))`).run(now, today).changes); }
export function autoStats(today) {
  const c = (s, ...a) => db.prepare(s).get(...a).c;
  return { on: autoOn(), today: c(`SELECT COUNT(*) c FROM events WHERE auto = 1 AND date(reviewed_at, '+9 hours') = ?`, today), live: c(`SELECT COUNT(*) c FROM events WHERE auto = 1 AND ${live} AND deadline >= ?`, today), waiting: c(`SELECT COUNT(*) c FROM events WHERE review = 'pending' AND auto_at IS NULL AND source IN ${SOURCES}`), per_day: PER_DAY, why: db.prepare(`SELECT CASE WHEN auto_note LIKE '비슷한%' THEN '비슷한 이벤트가 있음' ELSE auto_note END why, COUNT(*) n FROM events WHERE review = 'pending' AND auto = 0 AND auto_note IS NOT NULL GROUP BY 1 ORDER BY 2 DESC LIMIT 12`).all() };
}
