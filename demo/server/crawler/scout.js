// 이벤트 지도 정찰: 홈페이지 주소 하나를 주면 그 사이트의 '이벤트가 올라오는 게시판'과 공식 SNS 계정을 스스로 찾는다. (docs/SOURCES.md 13장)
// 한 사이트에 최대 6쪽만, 1초 간격으로 읽고 robots.txt가 막은 곳은 읽지 않는다. 본문은 저장하지 않는다.
import { assertPublicHost, readCapped, decode, clean, FORBID } from './extract.js';
import { robotsAllows, USER_AGENT, sleep, root, turn, strike, denied, unverified, wrongDoor, Later } from './fetch.js';
import { eventLinks, linkDates } from './watch.js';

const LONG = 180_000;
const HOT = /이벤트|퀴즈|경품|추첨|응모|기프티콘|댓글|소문내기|챌린지|서포터즈|공모|설문|룰렛|출석/;
const SKIP = /당첨|종료|지난|마감|개인정보|로그인|회원가입|이용약관|채용|입찰|후기|FAQ/i;
export { root };

/** 주소 → 어느 채널의 누구인지. 게시물 주소라 계정을 알 수 없으면 null */
export function accountOf(raw) {
  let u; try { u = new URL(raw); } catch { return null; }
  const h = u.hostname.toLowerCase().replace(/^(www|m)\./, ''), p = u.pathname.split('/').filter(Boolean).map(x => { try { return decodeURIComponent(x); } catch { return x; } });
  const id = (x, re) => x && re.test(x) ? x : null; let k;
  if (h === 'instagram.com') return (k = id(p[0], /^[\w.]{2,30}$/)) && !/^(p|reels?|stories|explore|accounts|tv|share|about|legal|developer|directory)$/i.test(k) ? { ch: 'instagram', key: k.toLowerCase(), url: `https://www.instagram.com/${k.toLowerCase()}/` } : null;
  if (h === 'youtube.com') { k = /^@/.test(p[0] || '') ? p[0] : ['channel', 'c', 'user'].includes(p[0]) && p[1] ? `${p[0]}/${p[1]}` : null; return k ? { ch: 'youtube', key: k, url: `https://www.youtube.com/${k}` } : null; }
  if (h === 'blog.naver.com') { k = id(u.searchParams.get('blogId') || p[0], /^[\w-]{3,30}$/); return k && !/\.(naver|nhn)$/i.test(k) && !/^(PostList|PostView|prologue)$/i.test(k) ? { ch: 'blog', key: k.toLowerCase(), url: `https://m.blog.naver.com/${k}` } : null; }
  if (h === 'pf.kakao.com') return (k = id(p[0], /^_\w+$/)) ? { ch: 'kakao', key: k, url: `https://pf.kakao.com/${k}` } : null;
  return null;
}
const SNS_HOST = /(^|\.)(instagram|youtube|facebook|twitter|x|threads|tiktok)\.(com|net)$|youtu\.be$|(^|\.)(naver|kakao)\.(com|me)$|forms\.gle$|google\.com$/;
// 주최 측이 아니라 이용자들이 글을 쓰는 곳, 파일 공유·성인 사이트: 지도에 넣지 않는다
const NOT_HOST = /(^|\.)(inven|dmitory|muko|eomisae|itssa|orbi|theqoo|instiz|dcinside|fmkorea|ruliweb|clien|quasarzone|damoang|82cook|bobaedream|mlbpark|ygosu|humoruniv|todayhumor|etoland|slrclub|dogdrip|arca|extmovie|cobak|coinpan|gasengi|ilbe|pgr21|hygall|nate|zum|korcham-?bbs|bigfile|filenori|filejo|filecity|fileis|wedisk|yesfile|applefile|megafile|sharebox|bomtv|ondisk)\.|disk\d*\.|webhard|torrent|toon\d|sub(s|title)s?\.|(^|[.-])av(subs|dbs?|mov|gle|xxx|see|nori)\d*\.|jjtv|19(tv|sora)|yadong|sora(net)?\./i;
// 여러 곳의 이벤트·퀴즈 정답·게임 공략을 옮겨 모아 두는 곳: 주최 측이 아니다. 자동 게시(auto.js)도 이 목록을 쓴다
export const COLLECTOR = /eventhouse|cointok|st-abc\.com|clicknaragalax|loainsight|alba-free|events-?today|ddalkak\.work|(^|\.)(daejeon|daegu|incheon|gwangju|ulsan|sejong|gyeonggi|gangwon|chungbuk|chungnam|jeonbuk|jeonnam|gyeongbuk|gyeongnam|jeju|seoul|gw|gg)zine\.com$|monthler|rewardrank|rewardtip|(^|\.)cools\.kr$|ecouponville|honeytong|busanzine|dategom|siteinfor|(^|\.)imyou\.com$|assaview|(^|\.)(dealo|myevent|donzomyo|kupon|infomoa|cobrand|contestindex|infopick|ssokssokinfo|hohoblog|shareinfo|aniimo|sagye|allwintalk|lineageclassic|ssok2|coincost|mvnohub|runwiki|daviya|events|mzone)(\.co)?\.kr$|(^|\.)(momcalendar|pickmoa|gonggucalendar|hotdealyo|dajabahot|chinahd911|jbescape|aquamico|kssembly|gongmotop|gongmobox|gongmonara|kkongmoa|guidejung|motorwayvista|insamal|uslpb|gongnote|pickupcal|arokim00|manlepnote|ggemguide|mhnowcalc|ntegame|celuvu|rainygenius|allwintalk|sajuclip|zero5858|cvsprice|kongkool|ilovecon|pickinglabs|cpicker|weubeauty)\.(com|net)$|metahub\.wiki$|minjae\.kr$|howtodoit\.kr$/i;
// 홈페이지 제작사의 견본·시연용 사이트: 이벤트도 지어낸 글이다
const DEMO_HOST = /^demo\d*[.-]|sample\d*[.-]|^demo(shop|parcel|enter|gift)\.|(^|\.)(whalessoft|shiningcorp|cgimall|mallpro|mallup|three-four|megaweb1)\./i, DEMO_NAME = /데모\s*(몰|사이트|$)|샘플\s*(몰|쇼핑몰|사이트)|홈페이지\s*샘플|[\[(]샘플[\])]|솔루션\s*Ver|기능\s*소개\s*사이트/i;
export const demo = (url, name = '') => { try { return DEMO_HOST.test(new URL(url).hostname) || DEMO_NAME.test(name || ''); } catch { return false; } };
export const isOwnSite = raw => { try { const u = new URL(raw); return /^https?:$/.test(u.protocol) && !SNS_HOST.test(u.hostname) && !NOT_HOST.test(u.hostname) && !COLLECTOR.test(u.hostname) && !DEMO_HOST.test(u.hostname) && !/\.github\.io$|\.tistory\.com$|formlow|moaform|linktr\.ee|walla\.my|tally\.so|typeform|surveymonkey|opentest|litt\.ly|smore\.im|office\.com|cafe24\.com$|cdninstagram|fbcdn|coupang|11st|gmarket|auction\.co|aliexpress|(^|\.)temu\.|bit\.ly|me2\.|url\.kr|vo\.la|han\.gl|cafe\.(naver|daum)|ppomppu/.test(u.hostname); } catch { return false; } };

/** 지도에 넣지 않을 곳: 한글이 없는 해외 행사 일정, 도박·불법 공유, 할인만 올리는 의원 광고, 당첨자 명단 */
const NEWS = /신문|일보|뉴스|방송|저널|매거진|트리뷴|타임[스즈]|미디어$|news|press|journal|daily|ytn/i; // 기사 제목의 '퀴즈'·'경품'은 이벤트가 아니다
export const hollow = b => b.n <= 2 && /(모두|전체|더)\s*보기\s*$|^\S{0,6}\s*이벤트\s*([\d+\s]*|규약|작성하기|바로\s*가기|게시판|목록|안내)\s*$|보상\s*요청\s*$/.test(b.sample || ''); // 메뉴 글자만 걸린 곳: 게시판은 맞지만 지금 글이 없다
/** 첫 화면에 걸린 상품 이름이나 메뉴 설명: 이벤트 글이 아니다 */
const GOODS = /\d,\d{3}\s*원|풍선|(?<!회)용품|소품|트로피|감사패|용돈|응모함|모금함|추첨기|피규어|1\s*\+\s*1|특가|이벤트\s*(플라워|의상|가격|상품|케이크)|이벤트\s*[)\]]\s*[A-Z]{1,3}\d{2,}|안내해\s*드립니다|만나\s*보세요\.?$|시뮬레이션|(추첨|응모)\s*신청\s*현황|(공지\s*사항|이벤트)\s*(&|및)\s*(이벤트|홍보|공지\s*사항)\s*$/;
const SHADY = /누누\s*티비|noonoo|티비몬|무료\s*웹툰|룸\s*알바|노래방\s*알바|도우미\s*알바|유흥\s*알바|밤\s*알바|셔츠룸|전자\s*담배|액상|베이포|vape|티비\s*(위키|착|나무)|(?<![가-힣])(조이|호두|두리안|킹콩|스피드|배트맨)\s*(티비|TV)|실시간\s*(TV|티비)\s*(보기|무료)|(드라마|영화|예능)[^|]{0,8}다시\s*보기|무료\s*영화\s*및|국민\s*퀴즈\s*2026|헝거게임\s*50번째|오피(아트|러브|가자|스타|뷰)|스웨디시|홈\s*타이|타이\s*마사지|출장\s*(마사지|안마)|마사지\s*(구인|왕국|몬|뱅크|알바|지구인구직)|(이용료|소액\s*결제|상품권)\s*현금화|가입\s*머니|보증\s*업체|sportsbook|casino|포커(?!스)|해외\s*선물\s*(vip|거래|리딩|대여|트레이|★)|프리\s*서버|(남자들의|밤문화)[^|]{0,6}(정보|커뮤니티|모든)/i;
// 다른 앱의 퀴즈 정답을 옮겨 적는 곳, 번호를 예측하거나 해외 복권을 대신 사 주는 곳, 여러 이벤트를 '총정리'하는 글: 이벤트를 여는 주최 측이 아니다
const RETOLD = /캐시\s*워크|돈\s*버는\s*퀴즈|오\s?퀴즈|행운\s*퀴즈|쏠\s*(퀴즈|야구)|퀴즈\s*정답\s*(모음|공개|정리|총정리)|정답\s*(모음|총정리)/, TELLER = /공략\s*(집|가이드|노트|·|및)|·\s*공략|뉴스\s*및\s*공략|파워볼|좋은\s*글귀|(의|유용한|알뜰)\s*생활\s*정보|생활\s*정보\s*(가이드|모음|블로그)|이슈\s*모(아|음)|로또|해외\s*복권|복권\s*생활|앱테크|퀴즈\s*정답|스포츠\s*(중계|분석)|라이브\s*스코어|꿀팁/;
export { TELLER };
const retold = (name, b) => RETOLD.test(b.sample || '') || (TELLER.test(name) && !/동행복권|복권위원회/.test(name)) || (b.label === '첫 화면' && b.n <= 3 && /총정리|(하는|신청)\s*(법|방법)(?!.*(이벤트|드립|증정))|방법\s*(완벽|정리)|완벽\s*(정리|가이드)|이벤트\s*상세\s*정보/.test(b.sample || '') && !/공식|은행|공사|재단/.test(name));
/** 도박·성인·유흥 사이트의 이름. 메뉴만 확인된 곳에도 쓴다 */
export const VICE = /카지노|casino|바카라|홀덤|먹튀|꽁\s?머니|[베배]팅\s?(사이트|하세요|은여기)|토토\s?사이트|슬롯\s?(사이트|머신|커뮤)|아이슬롯|성인\s?용품|유흥|밤\s?문화|출장\s?(마사지|안마)|(밤|룸)\s?알바|룸\s?싸롱|가라오케|야동|korea\s?(today\s?)?pools|togel/i;
export const junk = (name, b) => VICE.test(name || '') || DEMO_NAME.test(name || '') || FORBID.test(`${name} ${b.label} ${b.url} ${b.sample}`) || SHADY.test(`${name} ${b.sample}`) || retold(name, b) || (b.label === '첫 화면' && b.n <= 2 && GOODS.test(b.sample || '')) || (b.label === '첫 화면' && NEWS.test(`${name} ${b.url}`)) ||  !/[가-힣]/.test(b.sample || b.label || '') || /토토|카지노|바카라|홀덤|슬롯|파일(마루|노리|조|시티|콕)|먹튀|P2P\s*사이트|웹하드|디스크$|파일\s*공유|성인용품|비아그라|시알리스|발기부전|유흥|망사|가슴골|노출|야동|커뮤니티/.test(`${name} ${b.sample}`) || /성형외과|피부과|안과|의원|치과|한의원|비뇨|클리닉|clinic|호빠|룸싸롱|가라오케|분양|모델하우스|샘플|테스트|demo\d|대출/i.test(name || '') || /게시판\s*입니다|이벤트\s*배너|테스트\s*이벤트|청약|분양/.test(b.sample || '') || /winner|win_list|당첨/i.test(b.url + b.label)
  || /용품|판촉물/.test(b.label || '') || /\/goods\/goods_(list|view)|(?<!\/board)\/product\/(list|detail|project|maker)|\/shop\/(shopbrand|shopdetail|list|item)\.|\/category\/[^/]*(경품|이벤트\s*상품|기획전)/i.test((() => { try { return decodeURI(b.url || ''); } catch { return b.url || ''; } })()); // 게시판이 아니라 상품 진열대
const strip = h => h.replace(/<(script|style|template)\b[\s\S]*?<\/\1>|<!--[\s\S]*?-->/gi, ' ');
const plain = h => clean(strip(h).replace(/<[^>]+>/g, ' '));
/** 같은 사이트를 여는 다른 주소: 인증서가 www.에만 있거나 http로만 열리는 곳이 많다. 인증서 오류를 무시하고 열지는 않는다 */
export const doors = raw => { const u = new URL(raw), h = u.hostname, sub = h.replace(/^www\./, '') !== root(h), w = sub ? [] : [/^www\./.test(h) ? h.slice(4) : 'www.' + h]; return [...w.map(x => `https://${x}/`), `http://${h}/`, ...w.map(x => `http://${x}/`)].filter(x => x !== raw); };
async function front(start) {
  let first = null, slow = false; const bare = `http://${new URL(start).hostname}/`, all = [start, ...doors(start)];
  // 응답이 없으면 http(443만 막힌 오래된 서버)와 https://www. 두 곳만 더 두드린다
  for (let i = 0; i < all.length; i++) { const u = all[i]; if (slow && u !== bare && !/^https:\/\/www\./.test(u)) continue; let r; try { r = await page(u); } catch (e) { if (!/ENOTFOUND|ENETUNREACH|EHOSTUNREACH|ECONNREFUSED/.test(e.code || e.cause?.code)) throw e; r = { gone: e }; } first ||= r; if (r.why === 'norobots' && !slow && !wrongDoor.has(new URL(u).origin) && u === start) { slow = true; all.splice(1, 9, ...[bare, ...doors(start)].filter((x, n, a) => a.indexOf(x) === n && x !== start)); continue; } if (r.html || !(r.gone || (r.why === 'norobots' && (slow || wrongDoor.has(new URL(u).origin))))) return r; }
  if (first.gone) throw first.gone; return first;
}
async function page(url, wait) {
  let c = new URL(url);
  for (let hop = 0; hop < 5; hop++) {
    await assertPublicHost(c.hostname);
    if (!(await robotsAllows(c.href, wait))) return { why: unverified.has(c.origin) ? 'norobots' : 'robots' };
    await turn(c.hostname, wait);
    let r; try { r = await fetch(c, { redirect: 'manual', signal: AbortSignal.timeout(9000), headers: { 'User-Agent': USER_AGENT, Accept: 'text/html', 'Accept-Language': 'ko-KR,ko;q=0.9' } }); } catch (e) { if (/Timeout/.test(e.name)) strike(c.hostname); throw e; }
    if ([401, 429].includes(r.status)) strike(c.hostname, r.status);
    if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { r.body?.cancel(); c = new URL(r.headers.get('location'), c); continue; }
    if (!r.ok || !/html|xml/.test(r.headers.get('content-type') || 'html')) { r.body?.cancel(); return { why: r.ok ? 'nothtml' : `http${r.status}` }; }
    const html = decode(await readCapped(r), r.headers.get('content-type') || '');
    // 첫 화면이 다른 곳으로 넘기기만 하는 사이트
    const to = plain(html).length < 200 && (html.match(/<meta[^>]+refresh[^>]+url\s*=\s*['"]?([^"'>\s]+)/i)?.[1] || html.match(/location(?:\.href|\.replace)?\s*(?:=|\()\s*["']([^"']+)["']/)?.[1] || html.match(/<i?frame[^>]+src\s*=\s*["']([^"']+)["']/i)?.[1]);
    if (to && hop < 4) { try { const n = new URL(to.replace(/&amp;/g, '&'), c); if (n.href !== c.href && /^https?:$/.test(n.protocol) && root(n.hostname) === root(c.hostname)) { c = n; continue; } } catch {} }
    return { html, url: c.href };
  }
  return { why: 'redirect' };
}
/** 이벤트 글 주소에서 그 글이 올라온 게시판을 짐작한다: '목록' 단추, 글 번호를 뗀 주소 */
export function parents(html, url) {
  const out = []; for (const m of strip(html).matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) if (/^(목록|목록\s*(보기|으로)|리스트|list)$/i.test(clean(m[2].replace(/<[^>]+>/g, ' ')))) try { const u = new URL(m[1].replace(/&amp;/g, '&'), url); if (/^https?:$/.test(u.protocol) && root(u.hostname) === root(new URL(url).hostname)) out.push(u.href); } catch {}
  const u = new URL(url); if (/\/\d+\/?$/.test(u.pathname)) out.push(u.origin + u.pathname.replace(/\/\d+\/?$/, '')); else if (u.searchParams.has('wr_id')) { u.searchParams.delete('wr_id'); out.push(u.href); }
  return [...new Set(out)].filter(x => x !== url && new URL(x).pathname.length > 1).slice(0, 2);
}
/** 메뉴에서 이벤트 게시판일 법한 링크를 점수순으로 */
export function boardCandidates(html, base) {
  const out = new Map(), rb = root(new URL(base).hostname); let map = null;
  for (const m of strip(html).matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const href = m[1].match(/href\s*=\s*["']([^"']+)["']/i)?.[1]; if (!href || /^(#|javascript:|mailto:|tel:)/i.test(href)) continue;
    let u; try { u = new URL(href.replace(/&amp;/g, '&').replace(/;jsessionid=[^?#]*/i, ''), base); } catch { continue; } if (!/^https?:$/.test(u.protocol) || root(u.hostname) !== rb || /\.(pdf|hwpx?|zip|jpe?g|png|xlsx?)$/i.test(u.pathname)) continue; u.hash = '';
    const t = clean(m[2].replace(/<[^>]+>/g, ' ')) || clean(m[2].match(/alt\s*=\s*["']([^"']+)["']/i)?.[1] || '') || clean(m[1].match(/title\s*=\s*["']([^"']+)["']/i)?.[1] || '');
    if (/^(사이트\s*맵|sitemap|전체\s*메뉴)/i.test(t)) map ||= u.href;
    if (!t || t.length > 18 || SKIP.test(t)) continue;
    const s = (/이벤트|event/i.test(t) ? 6 : /경품|퀴즈/.test(t) ? 5 : /프로모션|promotion/i.test(t) ? 4 : /참여\s*(마당|소식|하기|광장)?$|설문|공모/.test(t) ? 3 : /공지|알림|새\s*소식|소식|notice|news/i.test(t) ? 1 : 0) + (/event|evnt/i.test(u.pathname + u.search) ? 3 : 0);
    if (s && s > (out.get(u.href)?.s || 0)) out.set(u.href, { url: u.href, t, s });
  }
  return { list: [...out.values()].sort((a, b) => b.s - a.s), map };
}
export function snsLinks(html) { const out = new Map(); for (const m of html.matchAll(/https?:\\?\/\\?\/(?:www\.|m\.)?(?:instagram\.com|youtube\.com|blog\.naver\.com|pf\.kakao\.com)[^\s"'<>)]*/gi)) { const a = accountOf(m[0].replace(/\\/g, '').replace(/&amp;/g, '&')); if (a && !out.has(a.ch + a.key)) out.set(a.ch + a.key, a); } const n = {}; return [...out.values()].filter(a => (n[a.ch] = (n[a.ch] || 0) + 1) <= 3); }

/** 홈페이지에 걸린 다른 기관·회사 홈페이지(패밀리 사이트, 유관기관) — 다음에 정찰할 곳 */
export function neighbors(html, base) { const me = root(new URL(base).hostname), out = new Set(); for (const m of html.matchAll(/(?:href|value)\s*=\s*["'](https?:\/\/[^"'\s\/?#]+)/gi)) { try { const h = new URL(m[1]).hostname.toLowerCase(); if (root(h) !== me && isOwnSite('https://' + h) && /\.kr$|\.com$|\.net$|\.org$|\.co$|\.shop$|\.store$/.test(h)) out.add(h); } catch {} if (out.size >= 60) break; } return [...out]; }

/** 이벤트 글 하나나 블로그 글이 아니라 '이벤트 게시판'인 주소인지: 주소의 끝이나 게시판 이름 칸이 이벤트여야 한다 */
const EV_NAME = /^(m_?)?(event|evnt|evt|promotion|이벤트)s?([_-]?(list|main|board|page|zone|ing|now|index|bbs|l|all|home|안내|게시판|목록))?(\.\w{2,5})?$|^(bbs|board|cs|shop|news|now|current|ing|community|mall|company|notice)[_-]?(event|이벤트)s?([_-]?list)?(\.\w{2,5})?$/i;
export const looksList = raw => {
  try {
    const u = new URL(raw), seg = decodeURIComponent(u.pathname).split('/').filter(Boolean), q = [...u.searchParams];
    if (/(^|\/)(en|eng|english|cn|chn|jp|jpn|vn|tag|tags|search|login|member|blog|archives?|profile|portfolio_tag|write\.\w+)(\/|$)/i.test(decodeURIComponent(u.pathname)) || q.some(([k, v]) => /^(wr_id|no|idx|seq|num|uid|article\w*|event_?(no|id|idx|seq|cd)|bno|q)$/i.test(k) && v) || /view|detail|read/i.test(seg.at(-1) || '') || /^(view|detail|read)$/i.test(u.searchParams.get('mode') || '')) return false;
    while (seg.length > 1 && /^\d{1,2}$/.test(seg.at(-1))) seg.pop(); // cafe24의 /board/event/8/
    return EV_NAME.test(seg.at(-1) || '') || (/^(index|main|list|default)\.?\w*$/i.test(seg.at(-1) || '') && EV_NAME.test(seg.at(-2) || '')) || q.some(([k, v]) => /^(bo_table|bdid|id|code|board|bbsid|boardid|board_id|tb|table|db|bid|mid|tid|board_code|b_id|bbs)$/i.test(k) && /event|evnt|이벤트/i.test(v));
  } catch { return false; }
};

/** 목록이 맞는지 채점: n 이벤트 링크 수, draw 응모형 낱말이 든 링크 수, latest 글 옆에 적힌 가장 최근 날짜 */
export function scoreBoard(html, url, today, only = false, skip = null) {
  const l = eventLinks(html, url, { only, skip }); if (!l.length) return { n: 0, draw: 0 };
  const latest = [...linkDates(html, l, today).values()].sort().at(-1) || null;
  return { form: l.form, n: l.length, draw: l.filter(x => HOT.test(x.text)).length, latest, sample: (l.find(x => HOT.test(x.text)) || l[0]).text.slice(0, 60) };
}
/** 검색엔진에 알려 주려고 공개한 주소 목록(sitemap.xml)에서 이벤트 게시판을 고른다. 메뉴를 스크립트로 그리는 사이트에 쓴다 */
export function sitemapBoards(xml, base) {
  const rb = root(new URL(base).hostname), n = new Map(); let child = null;
  for (const m of xml.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]\s]+)/gi)) { let u; try { u = new URL(m[1].replace(/&amp;/g, '&'), base); } catch { continue; } if (root(u.hostname) !== rb) continue; if (/\.xml(\.gz)?$/i.test(u.pathname)) { if (/event|promo|이벤트/i.test(decodeURIComponent(u.pathname)) && !/\.gz$/.test(u.pathname)) child ||= u.href; continue; }
    if (/\/(event|events|promotion|promotions|evt)\/\d+\/?$/i.test(u.pathname) && !/\/board\//i.test(u.pathname)) { u.pathname = u.pathname.replace(/\/\d+\/?$/, ''); n.set(u.href, (n.get(u.href) || 0) + 1); continue; } // 글 주소 → 게시판
    if (looksList(u.href)) n.set(u.href, (n.get(u.href) || 0) + 5); else { const i = u.pathname.search(/\/(event|events|promotion|promotions|evt)\//i); if (i >= 0) { const b = u.origin + u.pathname.slice(0, i) + u.pathname.slice(i).match(/^\/[^/]+/)[0]; if (looksList(b)) n.set(b, (n.get(b) || 0) + 1); } } }
  return { child, list: [...n].filter(([, c]) => c >= 2).sort((a, b) => b[1] - a[1] || a[0].length - b[0].length).slice(0, 2).map(x => x[0]) };
}

/** 홈페이지(또는 이벤트 글) 주소 → { status: board | page(이벤트 메뉴는 있으나 지금 목록이 비었거나 못 읽음) | none | robots | refused(접속 거절) | later(차례가 멀어 다음에) | fail | gone, board:{url,label,n,draw,latest,sample}, sns:[…] } */
export async function scout(start, today, { hint = null, gap = 1000, lean = false } = {}) {
  const out = { status: 'none', board: null, sns: [], name: null }; let best = null, menu = null; const homeLinks = new Set(); const seen = new Set(), queue = [];
  // s: 메뉴 이름 점수. 6 이상이면 이벤트만 올라오는 게시판으로 본다
  const take = (html, url, label, s) => {
    if (/login|signin|member\/join/i.test(new URL(url).pathname)) return;
    const b = scoreBoard(html, url, today, s >= 6, homeLinks), rank = (s >= 6 ? Math.max(b.draw, b.n / 2) * 3 : s >= 4 ? b.draw * 2 : b.draw);
    const ok = s >= 6 ? b.n >= 1 && (b.draw >= 1 || b.n >= 3 || b.latest) : s >= 4 ? b.draw >= 1 : s === 0 ? b.draw >= 1 && /이벤트|퀴즈|경품|추첨|응모|기프티콘/.test(b.sample) : b.draw >= 2;
    if (ok && (!best || rank > best.rank)) best = { url, label, n: b.n, draw: b.draw, latest: b.latest, sample: b.sample, form: b.form, rank }; else if (!ok && s >= 6 && !menu && /이벤트|event/i.test(label)) menu = { url, label };
  };
  // 이벤트 게시판 주소를 이미 알면 그 한 쪽만 본다. 이름과 SNS 계정도 그 쪽의 머리말·꼬리말에서 얻는다
  if (hint && looksList(hint)) {
    let h; try { h = await page(hint); } catch (e) { if (e instanceof Later) return { ...out, status: 'later' }; h = {}; } if (denied(new URL(hint).hostname)) return { ...out, status: 'refused' };
    if (h.html) { seen.add(h.url); out.name = clean(h.html.match(/<meta[^>]+og:site_name["'][^>]*content=["']([^"']+)/i)?.[1] || h.html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '').slice(0, 40) || null; out.home = new URL(h.url).origin + '/'; out.sns = snsLinks(h.html); out.near = neighbors(h.html, h.url); take(h.html, h.url, '이벤트', 6);
      if (best && ((best.draw < 1 && !best.latest) || junk(`${out.name || ''} ${start}`, best))) { menu ||= { url: best.url, label: best.label }; best = null; } /* 글이 못 미더워도 이벤트 메뉴가 있는 것은 맞다 */ if (best) { delete best.rank; out.status = 'board'; out.board = best; return out; } }
    if (lean) return h.html && menu && looksList(h.url) && /[가-힣]/.test(plain(h.html).slice(0, 3000)) && !junk(out.name, { sample: '이벤트', url: hint, label: '' }) ? { ...out, status: 'page', board: { url: h.url, label: '이벤트', n: 0, draw: 0, latest: null, sample: null } } : { ...out, status: h.html ? 'none' : h.why === 'robots' ? 'robots' : 'fail', why: h.why };
    await sleep(gap);
  }
  let home; try { home = await front(start); } catch (e) { if (e instanceof Later) return { ...out, status: 'later' }; if (denied(new URL(start).hostname)) return { ...out, status: 'refused' }; return { ...out, status: /ENOTFOUND/.test(e.code || e.cause?.code) ? 'gone' : 'fail', why: String(e.cause?.code || e.code || e.name || e.message).slice(0, 40) }; }
  if (!home.html) return { ...out, status: denied(new URL(start).hostname) ? 'refused' : home.why === 'robots' ? 'robots' : 'fail', why: home.why };
  out.name = clean(home.html.match(/<meta[^>]+og:site_name["'][^>]*content=["']([^"']+)/i)?.[1] || home.html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '').slice(0, 40) || null; out.home = home.url; out.sns = snsLinks(home.html); out.near = neighbors(home.html, home.url);
  for (const m of home.html.matchAll(/href\s*=\s*["']([^"'#]+)/gi)) try { homeLinks.add(new URL(m[1].replace(/&amp;/g, '&'), home.url).href); } catch {}
  const words = plain(home.html); if (words.length > 200 && !/[가-힣]{2}/.test(words) && !/<html[^>]+lang\s*=\s*["']ko/i.test(home.html)) return { ...out, sns: [], near: [], why: '한글 없음' };
  let c = boardCandidates(home.html, home.url); seen.add(home.url); if (/event/i.test(home.url)) take(home.html, home.url, '이벤트', 6);
  if (hint && hint !== home.url && !seen.has(hint)) { await sleep(gap); const h = await page(hint, LONG).catch(() => ({})); if (h.html) { seen.add(h.url); out.sns.push(...snsLinks(h.html).filter(a => !out.sns.some(b => b.ch === a.ch && b.key === a.key))); const m = c.list.find(x => x.url === hint || x.url === h.url); if (m) take(h.html, h.url, m.t, m.s); /* 메뉴에 걸린 주소면 글이 아니라 게시판이다 */ else for (const u of parents(h.html, h.url)) queue.push({ url: u, t: '글이 나온 게시판', s: 5 }); } }
  if (!c.list.some(x => x.s >= 6)) { await sleep(gap); const from = async u => { const x = await page(u, LONG).catch(() => ({})); return x.html ? sitemapBoards(x.html, home.url) : { list: [] }; }; let m = await from(new URL('/sitemap.xml', home.url).href); if (!m.list.length && m.child) { await sleep(gap); m = await from(m.child); } queue.push(...m.list.map(url => ({ url, t: '이벤트', s: 6 }))); }
  queue.push(...c.list.slice(0, 4));
  if (!c.list.some(x => x.s >= 4) && c.map) { await sleep(gap); const m = await page(c.map, LONG).catch(() => ({})); if (m.html) queue.unshift(...boardCandidates(m.html, m.url).list.filter(x => x.s >= 3).slice(0, 3)); }
  for (const q of queue.slice(0, 4)) { if (seen.has(q.url)) continue; seen.add(q.url); await sleep(gap); const p = await page(q.url, LONG).catch(() => ({})); if (p.html && !(p.url !== q.url && seen.has(p.url))) { seen.add(p.url); take(p.html, p.url, q.t, q.s); if (best && best.rank >= 12) break; } }
  if (!best && !menu) take(home.html.replace(/<a\b[^>]*>\s*(이벤트|event)\s*<\/a>/gi, ''), home.url, '첫 화면', 0); // 게시판은 없지만 첫 화면에 이벤트 글이 걸린 곳
  if (!best && menu && !DEMO_NAME.test(out.name || '')) { out.status = 'page'; out.board = { url: menu.url.replace(/;jsessionid=[^?#]*/i, ''), label: menu.label, n: 0, draw: 0, latest: null, sample: null }; }
  if (best && junk(`${out.name || ''} ${start}`, best)) { if (!/[가-힣]/.test(best.sample || '') && /이벤트|event/i.test(best.label) && !junk(`${out.name || ''} ${start}`, { sample: '이벤트', url: best.url, label: '' })) { out.status = 'page'; out.board = { url: best.url, label: best.label, n: 0, draw: 0, latest: null, sample: null }; } best = null; // 게시판은 맞는데 지금 걸린 글에 한글 제목이 없는 곳
    if (out.status === 'none' && menu && !DEMO_NAME.test(out.name || '') && !junk(`${out.name || ''} ${start}`, { sample: '이벤트', url: menu.url, label: menu.label })) { out.status = 'page'; out.board = { url: menu.url.replace(/;jsessionid=[^?#]*/i, ''), label: menu.label, n: 0, draw: 0, latest: null, sample: null }; } } // 상품 진열대를 버릴 때 이벤트 메뉴까지 버리지 않는다
  if (best) { delete best.rank; best.url = best.url.replace(/;jsessionid=[^?#]*/i, ''); out.status = 'board'; out.board = best; }
  return out;
}
