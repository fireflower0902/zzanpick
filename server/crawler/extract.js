// 이벤트 원본 페이지에서 정보 뽑기 (운영자가 URL을 붙여넣을 때만, 한 페이지씩).
// 저장하는 건 뽑은 값과 근거 문장뿐이며 본문·이미지는 저장하지 않는다. (docs/ADMIN.md)
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { robotsAllows, USER_AGENT, turn } from './fetch.js';
import { guessBenefit, guessMethod, ymd } from './parse.js';

// 자동 수집을 약관으로 막는 SNS — 운영자가 직접 보고 입력한다
const SNS = [
  [/(^|\.)instagram\.com$/, '인스타그램'], [/(^|\.)facebook\.com$|(^|\.)fb\.com$/, '페이스북'],
  [/(^|\.)(x|twitter)\.com$/, 'X'], [/(^|\.)threads\.(net|com)$/, '스레드'], [/(^|\.)tiktok\.com$/, '틱톡'],
];
const MAX_BYTES = 2_000_000;

/** 불법 도박·유흥·의약품 판매·코인 거래 유도: 사이트 이름·주소·메뉴·글 제목 어디에 있어도 쓰지 않는다 */
export const FORBID = /꽁\s?머니|첫\s?충(전)?\s*([&·\d]|최대|이벤트|무려)|매\s?충(전)?\s*(\d|이벤트)|릴\s?게임|토토\s*(계좌|솔루션|사이트)|계좌\s*매입|메이저\s*놀이터|안전\s*(공원|놀이터)|(농구|축구|야구|배구)\s*쿼터별|호빠|hobba|룸\s?싸롱|양주\s*\d\s*병|\d+\s*정\s*\+\s*\d+\s*정|비아그라|시알리스|cialstar|비아센스|승부의\s*신|쇼부갓|파일\s*무료\s*쿠폰|노제휴|\bUSDT\b|에어드랍|코인\s*상장|게이트아이오|바이낸스/i;
export async function extractEvent(rawUrl, now = new Date()) {
  const out = { url: rawUrl, final_url: null, ok: false, notes: [], fields: {}, evidence: {}, candidates: { deadline: [], winners: [] }, conditions: [] };
  let url;
  try { url = new URL(rawUrl.trim()); } catch { out.notes.push({ level: 'error', text: '올바른 URL이 아니에요' }); return out; }
  if (!/^https?:$/.test(url.protocol)) { out.notes.push({ level: 'error', text: 'http(s) 주소만 불러올 수 있어요' }); return out; }
  out.fields.host = hostLabel(url);

  const sns = SNS.find(([re]) => re.test(url.hostname));
  if (sns) {
    const account = sns[1] === '인스타그램' ? url.pathname.split('/').filter(Boolean)[0] : null;
    if (account && !['p', 'reel', 'reels', 'stories', 'explore'].includes(account)) out.fields.host = '@' + account;
    out.notes.push({ level: 'warn', text: `${sns[1]}은(는) 자동으로 읽지 않아요. 게시물을 열어 보고 직접 입력해 주세요.` });
    out.final_url = url.href;
    out.ok = true; out.manual = true;
    return out;
  }

  // 유튜브: 공식 oEmbed로 제목·채널명만
  if (/(^|\.)youtube\.com$|(^|\.)youtu\.be$/.test(url.hostname)) {
    if (process.env.YOUTUBE_API_KEY) { const { videoId, extractVideo } = await import('./youtube.js'); if (videoId(url.href)) try { return await extractVideo(url.href); } catch {} } // 공식 API 키가 있으면 영상 설명까지 읽는다
    try {
      const r = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url.href)}`,
        { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(8000) });
      if (r.ok) {
        const j = await r.json();
        out.fields.title = j.title; out.fields.host = j.author_name;
        out.evidence.title = 'YouTube oEmbed'; out.evidence.host = 'YouTube 채널명';
      }
    } catch {}
    out.notes.push({ level: 'warn', text: '유튜브는 제목·채널만 가져와요. 참여 방법과 기간은 영상 설명을 보고 입력해 주세요.' });
    out.final_url = url.href; out.ok = true; out.manual = true;
    return out;
  }

  // 일반 페이지
  let res, current = url;
  try {
    for (let hop = 0; hop < 4; hop++) {
      await assertPublicHost(current.hostname);
      if (!(await robotsAllows(current.href))) {
        out.notes.push({ level: 'error', text: `robots.txt가 이 주소의 수집을 막고 있어요 (${current.hostname}). 직접 보고 입력해 주세요.` });
        out.final_url = current.href; out.manual = true; return out;
      }
      await turn(current.hostname);
      res = await fetch(current, { redirect: 'manual', signal: AbortSignal.timeout(12000),
        headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'ko-KR,ko;q=0.9' } });
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
        current = new URL(res.headers.get('location'), current);
        if (!/^https?:$/.test(current.protocol)) throw new Error('지원하지 않는 리다이렉트');
        continue;
      }
      break;
    }
  } catch (e) {
    out.notes.push({ level: 'error', text: `페이지를 불러오지 못했어요: ${e.message}` }); return out;
  }
  out.final_url = current.href;
  out.http_status = res.status;
  if (!res.ok) {
    out.notes.push({ level: 'error', text: `원본이 응답하지 않아요 (HTTP ${res.status}). 종료된 이벤트이거나 봇 접근을 막는 사이트일 수 있어요.` });
    out.manual = true; return out;
  }
  const ctype = res.headers.get('content-type') || '';
  if (!/html|xml/.test(ctype)) { out.notes.push({ level: 'warn', text: `웹페이지가 아니에요 (${ctype.split(';')[0]})` }); out.manual = true; return out; }

  const buf = await readCapped(res);
  const html = decode(buf, ctype);
  const site = meta(html, 'og:site_name');
  out.fields.host = hostLabel(current, site);
  out.host_from = site && clean(site).length <= 20 ? 'site_name' : 'domain';
  out.evidence.host = out.host_from === 'site_name' ? '페이지 og:site_name' : '도메인';
  const title = clean(meta(html, 'og:title') || html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '');
  if (title) { out.fields.title = title.slice(0, 120); out.evidence.title = meta(html, 'og:title') ? '페이지 og:title' : '페이지 <title>'; }
  const desc = clean(meta(html, 'og:description') || meta(html, 'description') || '');
  const text = joinCells(htmlToText(html));
  out.text_len = text.length;
  if (text.length < 300) out.notes.push({ level: 'warn', text: '본문 글자가 거의 없어요. 자바스크립트로 그리는 페이지이거나 이미지로만 된 공지일 수 있어요. 값이 비면 직접 확인해 주세요.' });

  const lines = [desc, ...text.split('\n')].map(s => s.trim()).filter(s => s.length >= 4 && s.length <= 400);
  analyzeLines(out, lines, title, now);
  Object.defineProperty(out, 'text', { value: `${title}\n${desc}\n${text}`, enumerable: false }); // 자동 대조(auto.js)에만 쓰고 저장하거나 내보내지 않는다
  out.ok = true;
  return out;
}

/** 글 제목이 본문 위에 다시 나오면 그 앞(메뉴·배너)은 빼고, 맨 앞 요약 세 줄과 제목 아래만 본다 */
export function bodyOf(lines, title) { const flat = s => s.toLowerCase().replace(/[^0-9a-z가-힣]/g, ''), t = flat(title), i = t.length < 8 ? -1 : lines.findIndex((l, k) => k >= 3 && l.length <= title.length + 60 && flat(l).includes(t)); return i > 3 && lines.length - i >= 5 ? [...lines.slice(0, 3), ...lines.slice(i)] : lines; }
/** 줄 단위로 기간·발표·인원·경품·조건을 찾고, 찾은 줄을 근거로 남긴다 (단위 테스트하기 쉽게 분리) */
/** 표는 칸마다 줄이 끊긴다. '기간' 다음 줄의 날짜, '경품' 다음 줄의 이름, '대상' 다음 줄을 제목 칸에 이어 붙인다 */
const CELL = w => new RegExp(`^[^가-힣A-Za-z0-9]{0,3}(?:(?:이벤트|행사|응모|참여|접수|신청|모집|설문|조사|진행|퀴즈|캠페인)\\s*){0,2}(${w})\\s*[\\])】]?\\s*[:：]?$`);
const C_DATE = CELL('기\\s*간|일\\s*정|마감일?|종료일|당첨자?\\s*발표일?|발표일?|추첨일'), C_TEXT = CELL('경\\s*품|당첨\\s*(경품|상품|선물|혜택)|증정\\s*(상품|선물)|대\\s*상|참여\\s*자격|응모\\s*자격'), DATEY = /^[\d\s.\-~–∼:()년월일시분화수목금토오전후정낮밤부터까지,\/]+$/;
export function joinCells(text) {
  const L = text.split('\n').map(s => s.trim()).filter(s => s && !/^[:：]$/.test(s)), out = [];
  for (let i = 0; i < L.length; i++) {
    if (L[i].length <= 16 && C_DATE.test(L[i])) { let j = i + 1, t = ''; while (j < L.length && j <= i + 8 && DATEY.test(L[j])) t += ' ' + L[j++]; if (/\d{1,2}\s*[.\-\/월]\s*\d/.test(t)) { out.push(L[i] + t); i = j - 1; continue; } }
    else if (L[i].length <= 16 && C_TEXT.test(L[i]) && L[i + 1] && L[i + 1].length >= 2 && L[i + 1].length <= 120 && !C_DATE.test(L[i + 1]) && !C_TEXT.test(L[i + 1])) { out.push(`${L[i]} ${L[++i]}`); continue; }
    out.push(L[i]);
  }
  return out.join('\n');
}
export function analyzeLines(out, lines, title = '', now = new Date()) {
  const KW_PERIOD = /(응모|참여|이벤트|신청|접수|모집)\s*(기간|마감|일정)|기\s*간|마감|까지/;
  const KW_ANN = /발표|당첨자\s*(안내|공지)|추첨일/;
  const own = title.replace(/\s+[|:\-–]\s+[^|:\-–]{1,20}$/, ''), body = /이벤트|퀴즈|추첨|응모|경품|증정/.test(own) ? bodyOf(lines, own) : lines; // 인원·경품·방식은 메뉴와 옆 배너를 빼고 찾는다
  const seen = new Set();
  for (const line of lines) {
    const dates = findDates(longYear(line), now);
    if (!dates.length) continue;
    const short = snippet(line);
    if (KW_ANN.test(line) && !KW_PERIOD.test(line.replace(/발표.*/, ''))) {
      if (!out.fields.announce_date) { out.fields.announce_date = dates[0]; out.evidence.announce_date = short; }
      continue;
    }
    // "당첨되신 분은 12/24까지 확인 댓글" 처럼 당첨 이후 절차의 날짜는 응모 마감이 아니다
    const afterWin = /당첨(되신|된|자는|자\s*확인|\s*확인)|수령|발송|배송|까지[^.]{0,12}(유지|공개|삭제)|(삭제|비공개)[^.]{0,8}(금지|않|마시|마세)/.test(line) && !/(응모|참여|이벤트)\s*기간/.test(line);
    // 적립금·쿠폰의 유효기간, 여행·연구·보관 기간도 응모 마감이 아니다
    const other = /(유효|사용|이용|적용|여행|투숙|연구|보유|보관|이용권|전시|공연|게시|수령)[^\s]{0,3}\s*(기간|기한|일정)/.test(line) && !/(응모|참여|이벤트|행사|신청|접수|모집|설문|투표)\s*(기간|마감|일정)/.test(line);
    if (KW_PERIOD.test(line) && !afterWin && !other) {
      const end = dates[dates.length - 1];
      if (!seen.has(end)) { seen.add(end); out.candidates.deadline.push({ value: end, line: short, start: dates.length > 1 ? dates[0] : null }); }
    }
  }
  // 기간 줄에서 나온 마감 후보 중 오늘 이후의 가장 이른 날짜를 기본값으로 (지난 날짜는 '종료 의심')
  const today = ymd(now);
  // 제목에 '행사기간 12-29 ~ 01-04'가 적혀 있으면 그것이 마감일이다 (댓글이나 이전·다음 글의 날짜보다 우선)
  const span = title.match(/\d{1,2}\s*[.\-\/월]\s*\d{1,2}[.일\s]*(\([^)]*\)\s*)?[~∼～]\s*(20\d\d\s*[.\-\/년]\s*)?\d{1,2}\s*[.\-\/월]\s*\d{1,2}/) ? findDates(title, now) : [], named = span.length > 1 && span.at(-1) >= span[0] ? { value: span.at(-1), line: snippet(title), start: span[0] } : null;
  const starts = new Set(out.candidates.deadline.map(c => c.start !== c.value && c.start).filter(Boolean)); // 다른 줄에 적힌 기간의 시작일만 따로 적힌 줄은 마감일이 아니다
  const future = named ? [named].filter(c => c.value >= today) : out.candidates.deadline.filter(c => c.value >= today && (c.start || !starts.has(c.value) || /까지|마감/.test(c.line))).sort((a, b) => a.value.localeCompare(b.value));
  const pick = future[0] || named || out.candidates.deadline[0];
  if (pick) { out.fields.deadline = pick.value; out.evidence.deadline = pick.line; }
  // 해가 안 적힌 글은 요일로 지난 회차인지 본다. 마감일 줄이나 글 안에 요즘 연도가 적혀 있으면 요일 쪽을 잘못 적은 것으로 보고 그대로 둔다
  const old = !pick ? 0 : (!/20\d\d|['’]?\b\d\d\s?[.년]\s?\d{1,2}\s?[.월]\s?\d/.test(pick.line) && yearsOld(lines, pick.value)) || (!fullDate(pick.line) && staleYears(pick.value, postedOn(lines, own))) || 0;
  if (old) { out.fields.deadline = String(+pick.value.slice(0, 4) - old) + pick.value.slice(4); if (out.fields.announce_date >= pick.value) out.fields.announce_date = String(+out.fields.announce_date.slice(0, 4) - old) + out.fields.announce_date.slice(4); out.notes.push({ level: 'warn', text: '적힌 요일이나 글을 올린 날이 올해와 맞지 않아요. 지난해 글일 수 있어요.' }); }
  if (out.candidates.deadline.length && !future.length) out.notes.push({ level: 'warn', text: '찾은 마감일이 모두 지났어요. 종료된 이벤트일 수 있어요.' });

  // 당첨 인원
  for (const line of body) {
    if (!/당첨|추첨|선착순|증정|드립니다|드려요|명에게|명께/.test(line)) continue;
    for (const m of line.matchAll(/(?:총\s*)?([\d,]{1,7})\s*(?:명|분)/g)) {
      const n = parseInt(m[1].replace(/,/g, ''), 10);
      if (n > 0 && n < 1_000_000 && !out.candidates.winners.some(c => c.value === n)) out.candidates.winners.push({ value: n, line: snippet(line), total: /총/.test(m[0]) });
    }
  }
  const w = out.candidates.winners.find(c => c.total) || out.candidates.winners[0];
  if (w) { out.fields.winners = w.value; out.evidence.winners = w.line; }

  // 경품
  const prizeLine = body.find(l => !/(구매|관리|신청|내역|안내)$/.test(l) && /경품|상품|증정|혜택|선물|지급|적립|드립니다|드려요/.test(l) && guessBenefit(l) && !/불가|소멸|제외|환불|유의|(지급|적립)되지/.test(l.length > 60 ? l : prizePhrase(l) || ''));
  const benefit = prizePhrase(title) || (prizeLine && prizePhrase(prizeLine));
  if (benefit) { out.fields.benefit = benefit; out.evidence.benefit = prizePhrase(title) ? '제목' : snippet(prizeLine); }

  // 방식 (선착순·전원·추첨)
  // '이벤트' 같은 흔한 단어로 추측하지 않고, 방식이 분명히 적힌 줄이 있을 때만 채운다
  const mLine = [title, ...body].find(l => /선착순|전원\s*(증정|지급)|100%\s*(증정|지급|당첨)|추첨/.test(l));
  if (mLine) { out.fields.method = guessMethod(mLine); out.evidence.method = snippet(mLine); }

  // 참여 조건 — 짠테크 사용자에게는 '구매 조건'이 가장 중요한 정보
  const COND = [
    ['구매 조건', /구매\s*(시|후|고객|금액|인증)|결제\s*(시|고객|금액)|주문\s*(시|고객)|이상\s*구매/],
    ['회원가입', /회원\s*가입|신규\s*가입/], ['앱 설치', /앱\s*(설치|다운)/],
    ['팔로우', /팔로우|구독/], ['댓글', /댓글/], ['친구 태그', /친구\s*(태그|소환)|태그\s*하/],
    ['공유', /공유|리그램|리포스트|스토리\s*업로드/], ['설문', /설문/], ['퀴즈', /퀴즈|정답/], ['방문 인증', /방문\s*인증|매장\s*방문/],
    ['사진 인증', /인증샷|사진\s*(업로드|첨부|인증|등록)|후기\s*(작성|등록)|리뷰\s*(작성|등록)/], ['클릭 응모', /(응모하기|참여하기)\s*(버튼|클릭)|버튼을?\s*(클릭|눌)|룰렛|출석\s*체크/],
  ];
  // 사이트 메뉴의 '회원가입'·'앱 설치' 같은 단어를 피하려고, 참여 방법을 설명하는 문장에서만 찾는다
  const howLines = lines.filter(x => x.length >= 10 && /참여|응모|방법|대상|조건|이벤트|하면|하고|후\s|시\s/.test(x));
  for (const [name, re] of COND) {
    const l = howLines.find(x => re.test(x));
    if (l) out.conditions.push({ name, line: snippet(l) });
  }
  return out;
}

/** 경품 이름을 통째로: "경품: 배달의민족 상품권 1만원권 (300명)" → "배달의민족 상품권 1만원권". 못 찾으면 키워드 하나 */
function prizePhrase(line) {
  if (!line) return null;
  const kw = guessBenefit(line);
  if (!kw) return null;
  const i = line.indexOf(kw);
  // 키워드 앞뒤로 브랜드·금액이 붙은 구간(공백 포함 25자 안쪽)을 잘라낸다
  const left = line.slice(Math.max(0, i - 14), i).split(/[:：\]\)\-,·|!]|\s{2,}|을|를|로|에게|께/).pop().replace(/^.*(경품|상품|혜택|선물)\s*/, '').replace(/^[\s※*·•▶►○●▷-]*(\d{1,2}[/.]\d{1,2}\s*)?((는|은|이|가|도)\s+)?/, '');
  const right = line.slice(i + kw.length, i + kw.length + 14).split(/,(?!\d{3})|[(\[·|!]|\s(증정|지급|드|을|를|추첨|당첨|총|\d+\s*(명|분))|\s{2,}/)[0];
  const phrase = (left + kw + right).replace(/\s+/g, ' ').trim().replace(/(을|를|이|가|으로|로|과|와)$/, '');
  return phrase.length >= kw.length && phrase.length <= 30 ? phrase : kw;
}

/** 한 줄에서 날짜를 모두 찾아 YYYY-MM-DD 로. "2026.12.21 ~ 12.31", "12월 31일", "~12/31(수)" */
export function findDates(line, now = new Date()) {
  const found = [], dated = [], back = [], range = []; let end = 0; line = line.replace(/\d{1,2}\s*[~\-–]\s*\d{1,2}\s*(?=등(?!록)|위(?!원)|강(?!남|원|서|동|북)|인(?![가-힣])|명|개(?!월)|편|회|화(?!요)|층|호(?![가-힣]))/g, s => ' '.repeat(s.length)); // '1-10등'은 날짜가 아니다
  const re = /(?:(20\d{2})\s*[.\-/년]\s*)?(\d{1,2})\s*(?:[.\-/]|월)\s*(\d{1,2})(?:\s*일)?/g;
  let lastYear = null;
  for (const m of line.matchAll(re)) {
    // 시간(12:30)·가격(1.5)·버전 등 오탐 줄이기: 앞뒤가 숫자/콜론이면 건너뜀
    const before = line[m.index - 1], after = line[m.index + m[0].length];
    if (/[\d:,]/.test(before || '') || /[\d:%]/.test(after || '')) continue;
    if (!m[1] && /[.]/.test(m[0]) && !/[~\-–]|까지|기간|부터/.test(line)) continue; // "1.5배" 같은 소수 방지
    const mo = +m[2], d = +m[3];
    if (mo < 1 || mo > 12 || d < 1 || d > 31) continue;
    let past = false, y = m[1] ? +m[1] : lastYear ?? now.getFullYear();
    if (!m[1] && lastYear == null) {
      const cand = new Date(y, mo - 1, d);
      // 두 달 넘게 지난 날짜는, 내년으로 넘겨도 100일 안일 때만 내년 것으로 본다 (12월에 본 '7월 4일'은 내년이 아니라 지난여름이다)
      if (cand < new Date(now.getFullYear(), now.getMonth() - 2, now.getDate()) && new Date(y + 1, mo - 1, d) - now < 100 * 86400_000) y += 1;
      // 거꾸로 1~3월에 본 '12월 31일'은 올해 말이 아니라 지난 연말이다 (지난해 것이 100일 안이면 지난해로 본다)
      else if (now - new Date(y - 1, mo - 1, d) < 100 * 86400_000) { y -= 1; past = true; }
      // 요일이 적혀 있으면 그 요일이 맞는 해로 본다 (작년에 올린 '12/31(수)')
      const w = line.slice(m.index + m[0].length).match(/^\s*\.?\s*[(\[]\s*([일월화수목금토])(?:요일)?\s*[)\]]/)?.[1], fits = v => '일월화수목금토'[new Date(v, mo - 1, d).getDay()] === w;
      if (w && !fits(y)) y = past && fits(y + 1) ? y + 1 : [1, 2, 3, 4, 5].map(n => y - n).find(fits) ?? y; // 요일이 어긋나면 지난 회차의 글이다
    }
    if (m[1]) lastYear = y;
    found.push(`${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`); dated.push(!!m[1]); back.push(past); range.push(/^\s*(\.|\([^)]*\)|부터|\s)*[~∼～–-]/.test(line.slice(end, m.index))); end = m.index + m[0].length;
  }
  // 범위 안에서 해를 넘기는 경우 ("2026.12.21 ~ 1.10") 보정
  for (let i = 1; i < found.length; i++) {
    // '3.1 ~ 12.31'처럼 올해 시작한 기간의 끝은 올해다
    if (back[i] && range[i] && !back[i - 1] && found[i] < found[i - 1]) found[i] = String(+found[i].slice(0, 4) + 1) + found[i].slice(4);
    // 해가 적힌 날짜는 그대로 두고, 넘겨도 앞 날짜와 200일 안일 때만 넘긴다 ('공연 11월 22일 · 신청 마감 11월 19일'은 순서가 바뀐 것이지 내년이 아니다)
    const next = String(+found[i].slice(0, 4) + 1) + found[i].slice(4);
    if (found[i] < found[i - 1] && found[i].slice(0, 4) === found[i - 1].slice(0, 4) && !dated[i] && Date.parse(next) - Date.parse(found[i - 1]) < 200 * 86400_000) found[i] = next;
  }
  return found;
}

/**
 * 해가 안 적힌 글이 지난 회차인지 요일로 가린다: '참여기간 12/29 - 1/4' 아래에 '발표 1/5 (목)'이 있는데 올해 1월 5일이 목요일이 아니면 지난 글이다.
 * 같은 줄에 요즘 연도가 적혀 있으면 요일을 잘못 적은 것으로 본다. 마감일과 가까운 날짜(45일 안)의 요일이 하나도 맞지 않을 때만, 모두 맞는 해까지 몇 년 전인지 돌려준다. 아니면 0
 */
export function yearsOld(lines, deadline) {
  if (!deadline) return 0; const end = Date.parse(deadline), Y = +deadline.slice(0, 4), md = new Map(), DAY = '일월화수목금토', at = (y, m, d) => new Date(Date.UTC(y, m - 1, d));
  for (const l of lines) if (![...l.matchAll(/(?<!\d)(?:20)?(2\d)\s?[.\-\/년]\s?\d{1,2}\s?[.\-\/월]\s?\d/g)].some(m => 2001 + +m[1] >= Y)) for (const m of l.matchAll(/(20\d\d\s?[.\-\/년]\s?|['’]?\d\d\s?[.\-\/년]\s?)?(?<![\d.])(\d{1,2})\s?[.\/월]\s?(\d{1,2})\s?일?\s?\.?\s?[(\[]\s?([일월화수목금토])(?:요일)?\s?[)\]]/g)) {
    const mo = +m[2], d = +m[3]; if (m[1] || mo < 1 || mo > 12 || d < 1 || d > 31) continue;
    const y = [Y - 1, Y, Y + 1].find(v => Math.abs(at(v, mo, d) - end) <= 45 * 86400_000); if (y) md.set(`${mo}/${d}${m[4]}`, [y, mo, d, m[4]]);
  }
  const all = [...md.values()], fit = n => ([y, mo, d, w]) => DAY[at(y - n, mo, d).getUTCDay()] === w; if (!all.length || all.some(fit(0))) return 0;
  return [1, 2, 3, 4, 5, 6].find(n => all.every(fit(n))) || 0;
}

/** 글을 올린 날: '작성일' 이름표가 붙은 날짜, 없으면 제목 바로 아래 짧은 줄의 날짜. 기간(~)이 적힌 줄은 보지 않는다 → 'YYYY-MM-DD' 또는 null */
export function postedOn(lines, title = '') {
  const flat = s => String(s).toLowerCase().replace(/[^0-9a-z가-힣]/g, ''), t = flat(title), LABEL = /(작성|등록|게시|입력)\s*(일자?|일시|날짜)/;
  const read = l => { if (!l || l.length > 80 || /[~∼～]/.test(l)) return null; const m = l.match(/(?<![\d.\-\/])(?:20)?(2\d)\s?[.\-\/년]\s?(\d{1,2})\s?[.\-\/월]\s?(\d{1,2})(?!\d)/); return m && +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= 31 ? `20${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : null; };
  const from = t.length < 8 ? -1 : lines.findLastIndex((l, k) => l.length <= title.length + 40 && (flat(l).includes(t) || (flat(l).length >= 10 && flat(l).length >= t.length * .6 && t.startsWith(flat(l)))) && lines.slice(k, k + 7).some(x => read(x))), near = from < 0 ? lines : lines.slice(from, from + 12);
  for (let i = 0; i < near.length; i++) if (LABEL.test(near[i])) { const d = read(near[i]) || (near[i].length <= 12 && read(near[i + 1])); if (d) return d; }
  if (from >= 0) for (const l of lines.slice(from + 1, from + 7)) { const d = l.length <= 50 && !/기간|마감|까지|발표|일정/.test(l) && read(l); if (d) return d; }
  return null;
}
/** '26.12.21 ~ 27.1.3' 처럼 두 자리로 적힌 해를 네 자리로 바꾼다 */
export const longYear = l => l.replace(/(^|[^\d.\/-])['’]?(2\d)\s?([.\/-]|년)\s?(\d{1,2})\s?(?:[.\/-]|월)\s?(\d{1,2})(?!\d)/g, '$120$2.$4.$5');
/** 해·달·날이 이어서 적힌 줄인지. '2026 ○○ 이벤트 (2.24~3.06)'처럼 이름에만 있는 해는 마감일의 해가 아니다 */
export const fullDate = s => /(20\d\d|(?<![\d.\-\/])['’]?2\d)\s?[.\-\/년]\s?\d{1,2}\s?[.\-\/월]\s?\d/.test(s);
/** 연도 없는 마감일은 글을 올린 날 뒤로 처음 오는 그 날짜다. 몇 해 앞당겨야 하는지 돌려준다 (올해가 맞으면 0) */
export function staleYears(deadline, posted) { if (!deadline || !posted || posted > deadline) return 0; let n = 0; while (n < 9 && `${+deadline.slice(0, 4) - n - 1}${deadline.slice(4)}` >= posted) n++; return n; }

/** 목록 제목 뒤에 붙은 '〔행사기간 〕 진행 중 이벤트 26. 12. 24 조회 8 추천 0' 같은 글자를 뗀다 */
export function listTail(s) {
  const cut = s.replace(/^\s*[01]\d-[0-3]\d\s+(?=\S)/, '') // 앞에 붙은 올린 날짜
    .replace(/\s+이벤트\s*기간\s+(\d{2,4}[.\-]\s?\d{1,2}[.\-]\s?\d{1,2}\.?\s+)?\d{1,2}:\d\d(\s*~.*)?$/, '').replace(/\s*남은\s*시간\s*[:：].*$/, '') // 뒤에 붙은 기간·남은 시간
    .replace(/\s*[〔\[(【]\s*(행사|이벤트|참여|응모)\s*기간[^〕\])】]*[〕\])】].*$/, '').replace(/(\s+\d{1,3}){0,2}(\s+(20)?\d\d\s?[.\-]\s?\d{1,2}\s?[.\-]\s?\d{1,2}\.?)?\s+조회\s*수?\s*[:：]?\s*[\d,]+(\s*추천\s*수?\s*[\d,]+)?\s*$/, '').replace(/\s*\[\d{1,4}\]\s*$/, '').replace(/\s+\d{1,2}:\d\d:\d\d\s*$/, '').trim(); // 올린 시각은 조회 수를 뗀 뒤에
  return cut.length >= 6 ? cut : s;
}

/** 목록에서 온 제목에 '4일 남음 … 22명 응모' 같은 글자가 붙어 있으면, 원본에 한 줄로 적힌 제목만 남긴다 */
export function coreTitle(raw, text) {
  const flat = s => s.replace(/\s+/g, ' ').trim(), t = flat(listTail(String(raw || ''))); let best = '';
  for (const l of String(text || '').split('\n')) { const s = flat(l); if (s.length >= 10 && s.length <= 70 && s.length > best.length && t.length >= s.length + 6 && t.includes(s) && /이벤트|퀴즈|경품|추첨|응모|증정|설문|만족도|챌린지|인증샷/.test(s)) best = s; }
  return best || t;
}

// ── 도우미 ──
export async function assertPublicHost(hostname) {
  const h = hostname.replace(/^\[|\]$/g, '');
  if (/^localhost$|\.local$|\.internal$/i.test(h)) throw new Error('내부 주소는 불러올 수 없어요');
  const addrs = isIP(h) ? [{ address: h }] : await lookup(h, { all: true });
  for (const { address } of addrs) {
    if (/^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)|^::1$|^f[cd]|^fe80:|^::ffff:(127|10|192\.168)\./i.test(address))
      throw new Error('내부 주소는 불러올 수 없어요');
  }
}
export async function readCapped(res) {
  const chunks = []; let size = 0;
  for await (const c of res.body) { chunks.push(c); size += c.length; if (size > MAX_BYTES) break; }
  return Buffer.concat(chunks);
}
export function decode(buf, ctype) {
  const head = buf.subarray(0, 4000).toString('latin1');
  const cs = (ctype.match(/charset=([\w-]+)/i)?.[1] || head.match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1] || 'utf-8').toLowerCase();
  try { return new TextDecoder(/euc-kr|ks_c_5601|cp949/.test(cs) ? 'euc-kr' : cs).decode(buf); } catch { return new TextDecoder().decode(buf); }
}
function meta(html, name) {
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${name}["'][^>]*>`, 'i');
  const tag = html.match(re)?.[0];
  return tag?.match(/content=["']([^"']*)["']/i)?.[1] || null;
}
function htmlToText(html) {
  return decodeEntities(html
    .replace(/<(script|style|noscript|svg|template)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(br|\/p|\/div|\/li|\/h\d|\/tr|\/dt|\/dd|\/section|\/article)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' '))
    .replace(/[ \t\u00a0]+/g, ' ').replace(/\n\s*/g, '\n').replace(/\n{2,}/g, '\n').trim();
}
function decodeEntities(s) {
  return s.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => { try { return String.fromCodePoint(+n); } catch { return ' '; } })
    .replace(/&#x([\da-f]+);/gi, (_, n) => { try { return String.fromCodePoint(parseInt(n, 16)); } catch { return ' '; } })
    .replace(/&amp;/g, '&');
}
export const clean = s => decodeEntities(String(s)).replace(/\s+/g, ' ').trim();
const snippet = s => { const t = clean(s); return t.length > 110 ? t.slice(0, 108) + '…' : t; };
function hostLabel(u, siteName) {
  if (siteName && siteName.length <= 20) return clean(siteName);
  return u.hostname.replace(/^(www|m|event|events|promotion|promo)\./, '');
}
