// 홈 · 내 장부 · 알림함 · 전체 · 설정
import { $view, state, api, esc, won, ago, md, toast, act, skeleton, empty, needLogin, loadMe, loginSheet, whoSheet, logoutSheet, codeSheet, store, applyDisplay, todayKST, setQuery, onSubmit, paintTop, requireLogin, diffDays, openSheet, closeSheet } from './core.js';
import { meta, eventRow, bindRows, reportEventSheet } from './events.js';
import { appRow, routineRow, bindRoutine, rewardRow, bindRewards } from './apps.js';
import { mascot, mascotFace } from './char.js';
import { tag, sidoShort, tabIcon } from './icons.js';
import { foodIcon } from './food.js';
import { spendSheet, closeZero, askCard, bindSori, askSheet } from './spend.js';
import { whyLine } from './zone.js';
import { ic, ig } from './ui-icons.js';

const mon = m => `${+m.slice(5)}월`;
const D7 = t => Array.from({ length: 7 }, (_, i) => new Date(Date.parse(t) - (6 - i) * 864e5).toISOString().slice(0, 10));
/** 홈 머리: 오늘 쓴 돈. 주인공의 자세가 오늘 상태를 말해 준다 */
function headOf(s, prev) {
  const t = s.today, x = s.days[t], days = { ...prev, ...s.days };
  const [pose, big, line, cls] = !x ? ['go', '오늘 얼마 썼어요?', '안 썼으면 0원으로 마감하세요', 'q'] : x.total === 0 ? ['win', '0원', s.stats.streak > 1 ? `${s.stats.streak}일째 이어 가는 중이에요` : '오늘은 한 푼도 안 썼어요', '']
    : x.total <= s.goal ? ['zero', won(x.total), `하루 목표까지 ${won(s.goal - x.total)} 남았어요`, ''] : ['nag', won(x.total), `하루 목표보다 ${won(x.total - s.goal)} 더 썼어요`, 'over'];
  // 예산을 정했으면 하루 목표 대신 오늘 더 쓸 수 있는 돈을 말해 준다
  const B = s.budget, say = B && x?.total !== 0 ? (B.today >= 0 ? `오늘 ${won(B.today)} ${x ? '더 ' : ''}쓸 수 있어요` : `오늘 쓸 돈보다 ${won(-B.today)} 더 썼어요`) : line;
  return `<section class="hm" aria-label="오늘 쓴 돈"><div class="hm-t">${mascot(pose, 152)}<small>${+t.slice(5, 7)}월 ${+t.slice(8)}일 ${'일월화수목금토'[new Date(t).getUTCDay()]}요일</small><strong class="big num ${cls}">${big}</strong><p>${say}</p></div>
    <div class="hm-b">${!x ? '<button class="btn ghost" id="z0">0원으로 마감</button>' : '<a class="btn ghost" href="#/spend">내 기록 보기</a>'}<button class="btn" id="sp">쓴 돈 적기</button></div>
    <ol class="wk" aria-label="최근 7일">${D7(t).map(d => { const y = days[d]; return `<li class="${d === t ? 'now' : ''} ${!y ? 'none' : y.total > s.goal ? 'over' : ''}"><i class="num" aria-label="${+d.slice(8)}일 ${!y ? '기록 없음' : won(y.total)}">${!y ? '' : y.total === 0 ? mascotFace('happy', 34) : y.total >= 10000 ? `${Math.round(y.total / 1000) / 10}만` : y.total.toLocaleString()}</i><span>${'일월화수목금토'[new Date(d).getUTCDay()]}</span></li>`; }).join('')}</ol></section>`;
}

export async function viewHome() {
  if (!$view.querySelector('.hm')) $view.innerHTML = skeleton(6);
  const me = state.me, t = todayKST(), area = store.get('zone_area', null);
  const [b, s, pm, h, r, c, ask, z, ag] = await Promise.all([api('/events/board'), api('/spend'), +t.slice(8) < 7 && me ? api('/spend?month=' + new Date(Date.parse(t) - 7 * 864e5).toISOString().slice(0, 7)) : null, api('/home'), api('/routine'), me ? api('/challenges') : null, api('/sori?tab=open&limit=1'),
    api(setQuery('/zone/list', area ? { cheap: 1, sido: area.sido, sigungu: area.sigungu, limit: 3 } : { cheap: 1, limit: 3 })), api('/agenda?days=7'), meta()]);
  if (!['', '#/', '#'].includes(location.hash)) return;
  const tdi = u => u === '#checkin' ? 'coin' : u === '#code' ? 'key' : /check/.test(u) ? 'check' : /due=/.test(u) ? 'due' : /apps/.test(u) ? 'routine' : /challenge/.test(u) ? 'goal' : /fixed/.test(u) ? 'fixed' : /box|event/.test(u) ? 'won' : 'pin'; // 오늘 할 것의 그림
  const left = r.apps.filter(a => !a.done), run = c?.items.filter(x => x.my?.state === 'run') || [], q = ask.items[0];
  const evs = [...(b.pinned || []), ...b.closing_soon.slice(0, 2), ...b.quick].filter((e, i, l) => l.findIndex(x => x.id === e.id) === i).slice(0, 4);
  const td = [b.check && me && ['#/box?g=check', '발표 난 응모 확인하기', `${b.check}건`, 'hot'], b.closing && ['#/events?due=today', '오늘 마감하는 응모', `${b.closing}개`, 'hot'], r.apps.length && ['#/apps', left.length ? '앱테크 루틴 챙기기' : '앱테크 루틴 다 챙김', `${r.apps.length - left.length}/${r.apps.length}`], ...run.slice(0, 2).map(x => ['#/spend/challenge', x.name, x.kind === 'budget' ? `${x.my.left}일 남음` : `${x.my.n}/${x.goal}일`]),
    ...ag.items.filter(x => diffDays(x.day, ag.today) <= Math.max(1, ...x.before)).slice(0, 3).map(x => { const n = diffDays(x.day, ag.today); return [x.link, `${x.title}${x.kind === 'use' ? ' 쓰기' : x.kind === 'claim' ? ' 받기' : x.kind === 'fixed' ? ` ${won(x.amount)}` : ''}`, n === 0 ? '오늘' : n === 1 ? '내일' : `${n}일 뒤`, n <= 1 ? 'hot' : '']; }),
    me && !me.has_code && me.points >= 10 && ['#code', '기록 되찾기 코드 받아 두기', '1분'], me && !me.checked_today && ['#checkin', '오늘 출석하기', '+5P']].filter(Boolean);
  $view.innerHTML = `${h.announce && store.get('ann_off') !== h.announce.id ? `<div class="ann" role="note"><b>공지</b>${h.announce.link ? `<a href="${h.announce.link.startsWith('#/') ? esc(h.announce.link) : safeUrl(h.announce.link)}" ${h.announce.link.startsWith('#/') ? '' : 'target="_blank" rel="noopener"'}>${esc(h.announce.text)}</a>` : `<span>${esc(h.announce.text)}</span>`}<button id="annx" aria-label="공지 닫기">×</button></div>` : ''}${headOf(s, pm?.days)}
    ${td.length ? `<section class="sec" style="border:0;margin-top:0"><h2 style="margin-bottom:2px">오늘 할 것</h2><div class="card td">${td.map(([u, l, n, k]) => `<a href="${u}" ${u === '#checkin' ? 'id="checkin"' : u === '#code' ? 'id="code"' : ''}>${ic(tdi(u), 38)}<b>${esc(l)}</b><i class="num ${k || ''}">${n}</i></a>`).join('')}</div></section>` : ''}
    <section class="sec c-ev" ${td.length ? '' : 'style="border:0;margin-top:0"'}><div class="sec-h"><h2>${tabIcon('events')}지금 응모할 만한 것</h2><a href="#/events">${b.open ? `${b.open}개 모두 보기` : '응모 찾기'}</a></div>
      ${evs.length ? `<div class="card" id="evs">${evs.map(e => eventRow(e, b.today)).join('')}</div>` : '<p class="dim">지금은 새로 응모할 것이 없어요. 원본을 확인한 이벤트만 올려요.</p><button class="btn ghost sm" id="rep">아는 이벤트 제보하기</button>'}</section>
    <section class="sec c-ap"><div class="sec-h"><h2>${tabIcon('apps')}${r.apps.length ? '오늘 챙길 앱테크' : '앱테크, 여기서 시작해요'}</h2><a href="${r.apps.length ? '#/apps' : '#/apps?tab=rank'}">${r.apps.length ? '내 루틴' : '앱 모음'}</a></div>
      <div class="card" id="rt">${r.apps.length ? (left.length ? left.slice(0, 4).map(a => routineRow(a)).join('') : '') : h.topApps.map(a => appRow(a)).join('')}</div>${r.apps.length && !left.length ? '<p class="dim">오늘 치는 다 챙겼어요. 내일 또 만나요.</p>' : ''}
      ${h.rewards.length ? `<div class="sec-h" style="margin-top:16px"><h3 style="font-size:1rem">오늘 퀴즈 정답·적립</h3><a href="#/apps?tab=quiz">더 보기</a></div><div class="card" id="rw">${h.rewards.slice(0, 3).map(x => rewardRow(x, { today: t, hour: new Date(Date.now() + 9 * 36e5).getUTCHours() })).join('')}</div>` : ''}</section>
    <section class="sec c-sp" id="sr"><div class="sec-h"><h2>${tabIcon('spend')}이거 사도 돼요?</h2><a href="#/spend/sori">짠소리 더 보기</a></div>${q ? `<div class="card">${askCard(q)}</div>` : '<p class="dim">살까 말까 고민되는 물건을 올리면 다른 사람들이 참으라고, 또는 사도 된다고 답해 줘요.</p><button class="btn ghost sm" id="ak">물어보기</button>'}</section>
    <section class="sec c-zn"><div class="sec-h"><h2>${tabIcon('zone')}${area ? `${esc(area.sigungu || area.sido)} 짠내존` : '짠내존에서 제일 싼 밥'}</h2><a href="#/zone">지도 보기</a></div>
      <div class="card">${z.items.map(p => `<a class="pl" href="#/zone?id=${p.id}"><i class="fi">${foodIcon(p.kind || p.cat, 38)}</i><span><strong>${esc(p.name)}</strong><small><em>${esc(p.hit || '')}</em> · ${esc(area ? p.addr.replace(/^\S+\s\S+\s/, '') : `${sidoShort(p.sido)} ${p.sigungu}`)}</small>${whyLine(p)}</span>${tag(p.price)}</a>`).join('')}</div>${area ? '' : '<p class="dim">전국에서 고른 곳이에요. 지도에서 동네를 정하면 우리 동네 순서로 바뀌어요.</p>'}</section>
    <p class="notice">퀴즈·적립은 공개 RSS의 제목과 링크만 모아 원문으로 연결해요.${h.lastCrawl ? ` ${ago(h.lastCrawl)}에 모았어요.` : ''} 식당 정보는 행정안전부 착한가격업소 자료예요.</p>`;
  const again = () => { const y = scrollY; return viewHome().then(() => scrollTo(0, y)); }; const on = (x, fn) => $view.querySelector(x)?.addEventListener('click', fn);
  on('#annx', () => { store.set('ann_off', h.announce.id); $view.querySelector('.ann').remove(); });
  on('#z0', () => requireLogin() && closeZero(t, again)); on('#sp', () => requireLogin() && spendSheet(t, again, s));
  on('#rep', () => requireLogin() && reportEventSheet()); on('#ak', () => requireLogin() && askSheet(again));
  on('#code', ev => { ev.preventDefault(); codeSheet(again); }); const rw = $view.querySelector('#rw'); if (rw) bindRewards(rw, again);
  on('#checkin', ev => { ev.preventDefault(); act(async () => { const x = await api('/me/checkin', { body: {} }); toast(`${x.streak}일째 출석, ${x.earned}P 받았어요`); await loadMe(); again(); })(); });
  const el = $view.querySelector('#evs'); if (el) bindRows(el, evs, again); bindRoutine($view.querySelector('#rt'), again); bindSori($view.querySelector('#sr'), again);
}

const srow = r => `<a class="mn" href="${r.kind === 'held' ? '#/post/' + r.id : '#/zone?id=' + r.place_id}"><span>${esc(r.name)}<br><small>${+r.day.slice(5, 7)}월 ${+r.day.slice(8)}일 · ${r.kind === 'held' ? '안 사고 참음' : `짠내존 ${won(r.amount)}`}</small></span><b class="num">${won(r.value)}</b></a>`;
// 이달의 간: 0원으로 산 날과 하루 목표 안에 쓴 날을 더해서 정한다
const TASTE = [[20, '왕소금', 'win'], [12, '짭짤해요', 'zero'], [5, '간간해요', 'go'], [0, '아직 싱거워요', 'walk']];
const lrow = r => `<a class="mn" href="${r.kind === 'event' ? '#/event/' : '#/apps/'}${r.id}"><span>${esc(r.name)}<br><small>${r.day ? `${+r.day.slice(5, 7)}월 ${+r.day.slice(8)}일` : mon(r.month)} · ${r.kind === 'event' ? '당첨' : '앱테크'}${r.kind === 'event' && !r.received ? ' · 받기 전' : ''}</small></span><b class="num">${r.value == null ? '금액 안 적음' : won(r.value)}</b></a>`;
export async function viewLedger(q) {
  $view.innerHTML = '<a href="#/all" class="back">‹ 전체</a><h1 class="page">내 장부</h1>';
  if (!state.token) return needLogin('번 돈과 아낀 돈을 달마다 모아 드려요.');
  const l = await api(setQuery('/ledger', { month: q.get('month') }));
  const taste = TASTE.find(x => l.spend.zero + l.spend.low >= x[0]);
  $view.insertAdjacentHTML('beforeend', `<nav class="chips" aria-label="달 고르기">${l.months.map(m => `<a class="chip ${m === l.month ? 'on' : ''}" href="#/ledger?month=${m}">${m.slice(2, 4)}년 ${mon(m)}</a>`).join('')}</nav>
    <div class="rt-h c-sp sc">${mascot(taste[2], 118)}<p>${mon(l.month)}에 벌고 아낀 돈</p><b class="big num">${won(l.total + l.saved.total)}</b><p>이달의 간: <b>${taste[1]}</b><br><small>0원 ${l.spend.zero}일, 목표 안에 쓴 ${l.spend.low}일</small></p></div>
    <div class="two-n"><div><span>${ig('coin', 24)}번 돈</span><b class="num">${won(l.total)}</b><small>당첨 ${won(l.event)}<br>앱테크 ${won(l.app)}</small></div><div><span>${ig('wallet', 24)}아낀 돈</span><b class="num">${won(l.saved.total)}</b><small>참은 것 ${won(l.saved.held)}<br>짠내존 ${won(l.saved.zone)}</small></div></div>
    <button class="btn wide" id="card">성적표 그림으로 저장</button>
    ${l.rows.length ? `<h2 class="gh">번 돈</h2><div class="card">${l.rows.map(lrow).join('')}</div>` : ''}${l.save_rows.length ? `<h2 class="gh">아낀 돈</h2><div class="card">${l.save_rows.map(srow).join('')}</div>` : ''}
    ${l.unpriced ? `<p class="box-n">금액을 안 적은 당첨이 ${l.unpriced}개 있어요. <a class="lk" href="#/box?g=won">적으러 가기</a></p>` : ''}
    <section class="sec"><h2>어떻게 쌓이나요?</h2><ul class="how"><li>응모함에서 “당첨됐어요”를 누르고 받은 것과 금액을 적으면 그날 줄이 생겨요.</li><li>앱테크 앱 화면에서 지난달 받은 금액을 인증하면 그달 줄이 생겨요.</li><li>짠소리에 올린 물건을 “참았어요”로 바꾸면 그 값이 아낀 돈에 들어가요.</li><li>짠내존에서 “여기서 먹었어요”를 누르면 그 지역 평균 외식비보다 덜 낸 만큼 들어가요. 평균 자료가 있는 7가지 메뉴만 세요.</li><li>지금까지 번 돈은 모두 ${won(l.all_time)}이에요.</li></ul></section>`);
  $view.querySelector('#card').onclick = () => cardSheet(l, taste);
}
/** 성적표 그림: 기기 안에서 그린다. 닉네임은 넣지 않고, 금액은 숨길 수 있다 */
function cardSheet(l, taste) {
  let hide = false; openSheet(`<h3>이달의 짠 성적표</h3><canvas id="cv" width="1080" height="1350" role="img" aria-label="${mon(l.month)} 성적표"></canvas><label class="tg wide"><input type="checkbox" id="hd"><span></span>금액 숨기기</label><div class="sheet-f"><button class="btn ghost" id="dl">그림 저장</button><button class="btn" id="sh">공유하기</button></div>`, el => {
    const cv = el.querySelector('#cv'), draw = act(async () => { const { drawCard } = await import('./card.js'); await drawCard(cv, l, taste, hide); }); draw();
    el.querySelector('#hd').onchange = e => { hide = e.target.checked; draw(); }; const name = `짠픽-${l.month}.png`, blob = () => new Promise(r => cv.toBlob(r, 'image/png')), save = b => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10_000); toast('그림을 저장했어요'); };
    el.querySelector('#dl').onclick = act(async () => save(await blob())); el.querySelector('#sh').onclick = act(async () => { const b = await blob(), f = new File([b], name, { type: 'image/png' }); if (!navigator.canShare?.({ files: [f] })) return save(b); try { await navigator.share({ files: [f] }); closeSheet(); } catch { /* 공유 창을 닫음 */ } }); });
}

const NI = { deadline: 'due', announce: 'won', keyword: 'word', care: 'pin', reward: 'coin', system: 'bell', report: 'report' };
export async function viewNotices(q) {
  $view.innerHTML = '<h1 class="page">알림</h1>';
  if (!state.token) return needLogin('마감·발표 날짜와 기다리던 이벤트를 알려 드려요.');
  const d = await api('/notices'); const t = q.get('t') || ''; const items = d.items.filter(n => !t || n.type === t);
  $view.innerHTML = `<div class="h-row"><h1 class="page">알림</h1><span>${d.unread ? '<button class="link-btn" id="ra">모두 읽음</button>' : ''}<a class="link-btn" href="#/settings/notice">설정</a></span></div>
    <nav class="chips" aria-label="알림 종류"><a class="chip ${t ? '' : 'on'}" href="#/notices">전체</a>${Object.entries(d.types).map(([k, l]) => `<a class="chip ${t === k ? 'on' : ''}" href="#/notices?t=${k}">${ig(NI[k] || 'bell')}${l}</a>`).join('')}</nav>
    ${items.length ? `<div class="card">${items.map(n => `<a class="nt ${n.read_at ? '' : 'new'}" href="${esc(n.link || '#/notices')}" data-n="${n.id}">${ic(NI[n.type] || 'bell', 38)}<b>${esc(n.title)}</b><span>${esc(n.body)}</span><small>${ago(n.created_at)}</small></a>`).join('')}</div>`
      : empty('알림이 없어요', '이벤트 화면에서 마감·발표 알림을 켜거나, 기다리는 단어를 등록해 보세요.', '<a class="btn" href="#/settings/keyword">단어 등록하기</a>')}
    <p class="notice">지금은 앱을 열었을 때 이 화면에서만 볼 수 있어요. 휴대폰이 알려 주길 바라면 <a class="lk" href="#/box?v=cal">응모 달력</a>에서 휴대폰 달력에 넣어 두세요.</p>`;
  state.unread = d.unread; paintTop();
  $view.querySelector('#ra')?.addEventListener('click', act(async () => { await api('/notices/read', { body: {} }); await loadMe(); viewNotices(q); }));
  $view.querySelectorAll('[data-n]').forEach(a => a.onclick = () => { api('/notices/read', { body: { id: +a.dataset.n } }).then(loadMe).catch(() => {}); });
}

export async function viewAll() {
  await loadMe(); const me = state.me;
  const row = (i, h, l, x = '') => `<a class="mn" href="${h}">${ic(i, 38)}<span>${l}</span>${x ? `<small>${x}</small>` : ''}</a>`; const E = me?.entries || {};
  $view.innerHTML = `<div class="rt-h c-sp">${mascot('go', 112)}${me ? `<b class="big">${esc(me.nickname)}</b><p>${me.points.toLocaleString()}P · ${me.streak}일 이어서 출석<br>응모 ${(E.entered || 0) + (E.won || 0) + (E.lost || 0)}번 중 ${E.won || 0}번 당첨</p>` : '<b class="big">짠내나게<br>잘 살아 봐요</b><p><button class="btn sm" id="lg">닉네임으로 시작하기</button></p>'}</div>
    ${me && !me.has_code ? '<button class="box-n rcv" id="cd"><b>되찾기 코드를 받아 두세요</b><span>휴대폰을 바꾸거나 로그아웃해도 기록을 되찾을 수 있어요.</span></button>' : ''}
    <h2 class="gh">내 기록</h2><div class="mg">${row('book', '#/ledger', '짠 성적표·장부')}${row('pin', '#/care', '챙길 것')}${row('box', '#/box', '응모함')}${row('cal', '#/box?v=cal', '응모 달력')}${row('zero', '#/spend', '무지출 달력')}${row('fixed', '#/spend/fixed', '고정비')}${row('routine', '#/apps', '앱테크 루틴')}${row('love', '#/zone?saved=1', '찜한 식당')}</div>
    <h2 class="gh">알림</h2><div class="mg">${row('bell', '#/notices', '알림함', state.unread ? `${state.unread}` : '')}${row('bellset', '#/settings/notice', '알림 설정')}${row('word', '#/settings/keyword', '기다리는 단어', me?.keywords.length ? `${me.keywords.length}` : '')}</div>
    <h2 class="gh">응모 편하게</h2><div class="mg">${row('filter', '#/settings/filters', '내 필터')}${row('phrase', '#/settings/phrases', '자주 쓰는 문구')}${row('hide', '#/settings/blocked', '숨길 단어')}<button class="mn" id="rp">${ic('report', 38)}<span>이벤트 제보</span></button></div>
    <h2 class="gh">더 보기</h2><div class="mg">${row('deal', '#/deals', '핫딜')}${row('text', '#/settings/display', '글자 크기')}${row('about', '#/about', '운영 기준')}${me ? `<button class="mn" id="wh">${mascotFace('happy', 38)}<span>캐릭터 바꾸기</span></button><button class="mn" id="cd2">${ic('key', 38)}<span>되찾기 코드</span></button>` : ''}</div>
    ${me ? '<p class="dim c" style="margin-top:20px"><button class="link-btn" id="lo">로그아웃</button></p>' : ''}`;
  $view.querySelector('#lg')?.addEventListener('click', loginSheet);
  $view.querySelector('#wh')?.addEventListener('click', whoSheet); $view.querySelector('#rp').onclick = () => requireLogin() && reportEventSheet();
  $view.querySelector('#lo')?.addEventListener('click', logoutSheet); $view.querySelectorAll('#cd, #cd2').forEach(b => b.onclick = () => codeSheet(viewAll));
}

export async function viewAbout() {
  const r = await api('/ranking/users');
  $view.innerHTML = `<a href="#/all" class="back">‹ 전체</a><h1 class="page">포인트와 운영 기준</h1>
    <dl class="facts"><div><dt>출석</dt><dd>5P, 7일 이어지면 30P 더</dd></div><div><dt>이벤트 제보</dt><dd>올라가면 5P</dd></div><div><dt>내용 바로잡기</dt><dd>반영되면 3P</dd></div><div><dt>앱 평가·받은 금액 적기</dt><dd>각 20P·10P</dd></div><div><dt>글·댓글</dt><dd>게시판 글 10P, 댓글 2P</dd></div><div><dt>챌린지 성공</dt><dd>30P</dd></div><div><dt>짠내존 제보</dt><dd>올라가면 5P</dd></div></dl>
    <p class="notice">포인트를 쓸 곳은 아직 준비 중이에요.</p>
    <section class="sec"><h2>이벤트는 이렇게 올려요</h2><ul class="how"><li>주최 측 원본 페이지에 경품과 마감일이 적힌 이벤트를 올려요. 사람이 아니라 프로그램이 확인한 것은 ‘자동으로 확인’이라고 적어요. 다른 점을 알려 주시면 바로 내리고 다시 봐요.</li><li>추천 점수는 걸리는 시간, 뽑는 인원, 부담, 정보 충실도로 매겨요. 광고비는 넣지 않아요.</li><li>응모와 개인정보 입력은 모두 주최 측 페이지에서 이루어져요.</li></ul></section>
    <section class="sec"><h2>이런 제보는 올리지 않아요</h2><ul class="how"><li>이미 올라온 이벤트</li><li>초대·추천인 코드가 들어간 링크</li><li>할인 판매나 특가 홍보가 목적인 글</li><li>주최 측 공식 페이지가 없는 이벤트</li></ul></section>
    <section class="sec"><h2>짠내존 자료</h2><ul class="how"><li>행정안전부 착한가격업소(2026년 9월 기준)의 상호, 메뉴, 가격, 주소를 바탕으로 해요. 가격이 바뀌었을 수 있으니 가기 전에 확인하세요.</li><li>“영업 확인”은 소상공인시장진흥공단 상가정보(2026년 9월)에 같은 가게가 있다는 뜻이에요.</li><li>“평균보다 싸요”는 한국소비자원 참가격의 지역별 외식비(2026년 11월)와 견준 값이에요. 냉면, 비빔밥, 김치찌개, 짜장면, 삼계탕, 칼국수, 김밥만 견주고, 세종은 자료가 없어요.</li><li>지도는 OpenFreeMap과 OpenStreetMap을 써요. 지도를 볼 때 보고 있는 곳의 지도 조각을 그 서버에서 받아 와요.</li><li>내 위치는 버튼을 누를 때만 쓰고 저장하지 않아요.</li></ul></section>
    <section class="sec"><h2>포인트 많은 사람</h2><div class="card">${r.items.map((u, i) => `<div class="mn"><span><b class="num">${i + 1}</b> ${esc(u.nickname)}</span><small class="num">${u.points.toLocaleString()}P</small></div>`).join('')}</div></section>`;
}

const SET = {
  keyword: ['기다리는 단어', '이 말이 들어간 이벤트가 새로 올라오면 알림함에 넣어 드려요. 10개까지 둘 수 있어요.', '예: 스타벅스', async () => state.me.keywords, v => api('/me/keywords', { body: { keyword: v } }), v => api('/me/keywords/' + encodeURIComponent(v), { method: 'DELETE' }), 20],
  blocked: ['숨길 단어', '이 말이 제목·주최·경품에 들어간 이벤트를 목록에서 빼요.', '예: 화장품', async () => (await api('/me/blocked')).items, v => api('/me/blocked', { body: { keyword: v } }), v => api('/me/blocked/' + encodeURIComponent(v), { method: 'DELETE' }), 20],
  phrases: ['자주 쓰는 문구', '댓글·공유 이벤트 화면에서 눌러 복사할 수 있어요. 이 기기에만 저장돼요.', '예: 새해에도 응원합니다!', async () => store.get('phrases', []), async v => { const l = store.get('phrases', []); if (l.length >= 10) throw new Error('10개까지 저장할 수 있어요'); if (!l.includes(v)) store.set('phrases', [...l, v]); }, async v => store.set('phrases', store.get('phrases', []).filter(x => x !== v)), 200],
};
export async function viewSettings(sec) {
  const head = t => `<a href="#/all" class="back">‹ 전체</a><h1 class="page">${t}</h1>`;
  if (sec === 'display') {
    const d = store.get('display', {});
    const e = { id: 0, title: '겨울 신메뉴 댓글 이벤트', host: '예시 카페', benefit: '아메리카노', winners: 100, method: '추첨', deadline: todayKST(), platform: 'instagram', actions: ['팔로우', '댓글'], sec: 75, conditions: [] };
    await meta();
    $view.innerHTML = `${head('글자 크기·목록 모양')}<fieldset class="fg"><legend>글자 크기</legend><div class="opts">${[['s', '작게'], ['m', '보통'], ['l', '크게'], ['xl', '아주 크게']].map(([k, l]) => `<button class="opt" data-z="${k}" aria-pressed="${(d.size || 'm') === k}">${l}</button>`).join('')}</div></fieldset>
      <label class="tg wide"><input type="checkbox" id="cp" ${d.compact ? 'checked' : ''}><span></span>목록을 짧게 보기 <small>할 일과 발표일을 숨겨요</small></label><h2 class="gh">이렇게 보여요</h2><div class="card evs" inert>${eventRow(e, todayKST())}</div>`;
    const save = p => { store.set('display', { ...d, ...p }); applyDisplay(); viewSettings(sec); };
    $view.querySelectorAll('[data-z]').forEach(b => b.onclick = () => save({ size: b.dataset.z })); $view.querySelector('#cp').onchange = x => save({ compact: x.target.checked }); return;
  }
  const title = SET[sec]?.[0] || { notice: '알림 설정', filters: '내 필터' }[sec] || '설정';
  $view.innerHTML = head(title);
  if (!state.token && sec !== 'phrases') return needLogin('');
  if (sec === 'notice') {
    const d = await api('/notices'); const S = { deadline: '알림을 켠 이벤트의 마감 하루 전과 당일', announce: '알림을 켠 이벤트의 당첨자 발표일', keyword: '기다리는 단어가 들어간 새 이벤트', care: '챙길 것, 고정비, 경품 받는 기한과 쓰는 기한', reward: '제보가 올라가거나 포인트를 받았을 때' };
    $view.insertAdjacentHTML('beforeend', `<div class="card pad">${Object.entries(d.types).map(([k, l]) => `<label class="tg wide"><input type="checkbox" data-p="${k}" ${d.prefs[k] ? 'checked' : ''}><span></span>${l}<small>${S[k]}</small></label>`).join('')}</div><p class="notice">알림함에 쌓이는 알림을 고르는 설정이에요. 휴대폰 푸시 알림은 아직 없어요.</p>`);
    $view.querySelectorAll('[data-p]').forEach(c => c.onchange = act(async () => { await api('/me/notice-prefs', { body: { [c.dataset.p]: c.checked } }); toast(c.checked ? '켰어요' : '껐어요'); })); return;
  }
  if (sec === 'filters') {
    const { items } = await api('/me/filters');
    $view.insertAdjacentHTML('beforeend', items.length ? `<div class="card">${items.map(f => `<div class="mn"><a href="#/events?${esc(f.query)}">${esc(f.name)}</a><button class="link-btn" data-d="${f.id}">지우기</button></div>`).join('')}</div>` : empty('저장한 필터가 없어요', '이벤트에서 조건을 고른 뒤 “내 필터로 저장”을 누르세요.', '<a class="btn" href="#/events">조건 고르러 가기</a>'));
    $view.querySelectorAll('[data-d]').forEach(b => b.onclick = act(async () => { await api('/me/filters/' + b.dataset.d, { method: 'DELETE' }); viewSettings(sec); })); return;
  }
  const s = SET[sec]; if (!s) { location.hash = '#/all'; return; }
  const items = await s[3]();
  $view.insertAdjacentHTML('beforeend', `<p class="sub">${s[1]}</p><form class="search"><input name="v" maxlength="${s[6]}" placeholder="${s[2]}" aria-label="${s[0]}" required><button class="btn">더하기</button></form>
    ${items.length ? `<div class="card">${items.map((v, i) => `<div class="mn"><span>${esc(v)}</span><button class="link-btn" data-i="${i}">지우기</button></div>`).join('')}</div>` : '<p class="dim">아직 없어요.</p>'}`);
  const redo = async () => { await loadMe(); await viewSettings(sec); };
  onSubmit($view.querySelector('form'), async f => { await s[4](f.v.value.trim()); await redo(); $view.querySelector('form input')?.focus(); });
  $view.querySelectorAll('[data-i]').forEach(b => b.onclick = act(async () => { await s[5](items[b.dataset.i]); await redo(); }));
}
