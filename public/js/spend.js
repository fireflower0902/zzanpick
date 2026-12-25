// 무지출: 내 기록(달력) · 챌린지 · 짠소리(사도 돼요? 투표, 인증, 게시판)
import { $view, state, api, esc, won, ago, toast, openSheet, closeSheet, onSubmit, act, requireLogin, skeleton, empty, loginSheet, setQuery, todayKST, pageTabs, buzz, reportSheet, loadMe, store } from './core.js';
import { mascot, mascotFace } from './char.js';
import { tag } from './icons.js';
import { postRow, BOARD } from './rows.js';
import { writeSheet } from './more.js';
import { fixedView } from './life.js';

const mdk = d => `${+d.slice(5, 7)}월 ${+d.slice(8)}일`;
const short = n => n >= 100000 ? `${Math.round(n / 10000)}만` : n >= 10000 ? `${(n / 10000).toFixed(1).replace('.0', '')}만` : n.toLocaleString();
const redraw = () => { const y = scrollY; const [p, qs] = location.hash.slice(1).split('?'); const id = p.split('/')[2]; if (p.startsWith('/spend')) viewSpend(new URLSearchParams(qs || ''), id).then(() => scrollTo(0, y)); };
export const spendTabs = on => pageTabs('무지출', [['#/spend', '내 기록', on === 'me'], ['#/spend/fixed', '고정비', on === 'fixed'], ['#/spend/challenge', '챌린지', on === 'challenge'], ['#/spend/sori', '짠소리', on === 'sori']]);

export function viewSpend(q, sec) { return sec === 'fixed' ? fixedView(spendTabs('fixed')) : sec === 'challenge' ? challengeView() : sec === 'sori' ? soriView(q) : recordView(q); }

// ── 적기 ──
export function spendSheet(day, done, cats = ['식비', '배달', '카페', '편의점', '교통', '쇼핑', '생활', '기타']) {
  let cat = '';
  openSheet(`<h3>${day === todayKST() ? '오늘' : mdk(day)} 쓴 돈</h3><form class="form"><div class="amt"><input name="amount" inputmode="numeric" autocomplete="off" placeholder="0" aria-label="금액" autofocus required><b>원</b></div>
    <div class="opts" aria-label="금액 더하기">${[1000, 5000, 10000].map(n => `<button type="button" class="opt" data-plus="${n}">+${n.toLocaleString()}</button>`).join('')}</div>
    <fieldset class="fg" style="margin:0"><legend>어디에 썼어요?</legend><div class="opts">${cats.map(c => `<button type="button" class="opt" data-c="${c}" aria-pressed="false">${c}</button>`).join('')}</div></fieldset>
    <label>메모 <input name="memo" maxlength="40" placeholder="안 적어도 돼요"></label><button class="btn">적기</button></form>`, el => {
    const f = el.querySelector('form'), val = () => +f.amount.value.replace(/\D/g, '') || 0, put = n => { f.amount.value = n ? n.toLocaleString() : ''; };
    f.amount.oninput = () => put(val());
    el.querySelectorAll('[data-plus]').forEach(b => b.onclick = () => put(val() + +b.dataset.plus));
    el.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { cat = b.dataset.c; el.querySelectorAll('[data-c]').forEach(x => x.setAttribute('aria-pressed', x === b)); });
    onSubmit(f, async () => { if (!cat) throw new Error('어디에 썼는지 골라 주세요'); const r = await api('/spend', { body: { day, amount: val(), category: cat, memo: f.memo.value } }); closeSheet();
      toast(r.total > r.goal ? `하루 목표보다 ${won(r.total - r.goal)} 더 썼어요` : `적었어요. 목표까지 ${won(r.goal - r.total)} 남았어요`, { label: '하나 더', run: () => spendSheet(day, done, cats) }); done(); });
  });
}
/** 0원으로 마감: 축하하고, 원하면 짠소리에 인증 글을 올린다 */
export const closeZero = act(async (day, done) => {
  const r = await api('/spend/zero', { body: { day } }); buzz(); done();
  openSheet(`<div class="cheer">${mascot('win', 150)}<h3>${r.streak > 1 ? `${r.streak}일째 이어 가는 중` : '오늘은 0원'}</h3><p class="lead">한 푼도 안 쓴 날로 달력에 도장을 찍었어요.</p></div>
    <form class="form"><label>짠소리에 자랑하기 <input name="body" maxlength="200" placeholder="예: 집에 있던 걸로 볶음밥 해 먹음"></label><div class="sheet-f" style="margin:0"><button type="button" class="btn ghost" data-close>다음에</button><button class="btn">인증 올리기</button></div></form>`,
  el => onSubmit(el.querySelector('form'), async f => { if (!f.body.value.trim()) throw new Error('한마디를 적어 주세요'); await api('/sori', { body: { type: 'log', day, body: f.body.value } }); closeSheet(); toast('짠소리에 올렸어요', { label: '보기', run: () => location.hash = '#/spend/sori?t=log' }); }));
});
function daySheet(d, day) {
  const logs = d.logs.filter(l => l.day === day), x = d.days[day];
  openSheet(`<h3>${mdk(day)}</h3>${logs.length ? `<div>${logs.map(l => `<div class="lgs"><span>${esc(l.category)}${l.memo ? `<small>${esc(l.memo)}</small>` : ''}${l.saved ? `<small class="sv">평균보다 ${won(l.saved)} 덜 씀</small>` : ''}</span><b class="num">${won(l.amount)}</b><button class="link-btn" data-del="${l.id}" aria-label="${esc(l.category)} ${won(l.amount)} 지우기">지우기</button></div>`).join('')}</div>`
    : x?.zero ? `<div class="cheer">${mascotFace('happy', 84)}<p class="lead">한 푼도 안 쓴 날이에요.</p></div>` : '<p class="lead">아직 적은 것이 없어요.</p>'}
    <div class="sheet-f">${x?.zero ? '<button class="btn ghost" id="un">0원 마감 취소</button>' : !logs.length ? '<button class="btn ghost" id="zr">0원으로 마감</button>' : ''}<button class="btn" id="ad">쓴 돈 적기</button></div>`, el => {
    el.querySelectorAll('[data-del]').forEach(b => b.onclick = act(async () => { await api('/spend/' + b.dataset.del, { method: 'DELETE' }); closeSheet(); toast('지웠어요'); redraw(); }));
    el.querySelector('#un')?.addEventListener('click', act(async () => { await api('/spend/zero', { body: { day, on: false } }); closeSheet(); redraw(); }));
    el.querySelector('#zr')?.addEventListener('click', () => closeZero(day, redraw));
    el.querySelector('#ad').onclick = () => spendSheet(day, redraw, d.cats);
  });
}

// ── 내 기록 ──
async function recordView(q) {
  $view.innerHTML = spendTabs('me') + skeleton(4);
  const d = await api(setQuery('/spend', { month: q.get('month') || '' })); const s = d.stats || { zero: 0, low: 0, over: 0, total: 0, streak: 0, best: 0, held: 0, held_n: 0 };
  const [y, m] = d.month.split('-').map(Number), first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(), n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const step = k => { const t = new Date(Date.UTC(y, m - 1 + k, 1)); return t.toISOString().slice(0, 7); }; const now = d.month === d.today.slice(0, 7);
  const min = new Date(Date.parse(d.today) - 31 * 864e5).toISOString().slice(0, 10);
  const cell = i => { const day = `${d.month}-${String(i).padStart(2, '0')}`, x = d.days[day], future = day > d.today; const c = !x ? '' : x.total === 0 ? 'zero' : x.total <= d.goal ? 'low' : 'over';
    return `<button class="${c} ${day === d.today ? 'now' : ''}" data-day="${day}" ${future || (day < min && !x) ? 'disabled' : ''} aria-label="${i}일 ${!x ? '기록 없음' : x.total === 0 ? '0원' : won(x.total)}"><span>${i}</span>${!x ? '' : x.total === 0 ? mascotFace('happy', 34) : `<em class="num">${short(x.total)}</em>`}</button>`; };
  const top = d.by_cat?.[0]?.[1] || 1, B = d.budget, pc = B ? Math.min(100, Math.round((B.budget - B.left) / B.budget * 100)) : 0, pv = d.prev && d.prev.spent - s.total;
  // 예산을 정했으면 "오늘 더 쓸 수 있는 돈"이 가장 먼저다
  const head = B && now ? `<p class="dim" style="margin:0">${B.today >= 0 ? '오늘 더 쓸 수 있는 돈' : '오늘 쓸 돈을 넘었어요'}</p><p class="mtot num ${B.today < 0 ? 'over' : ''}">${won(Math.abs(B.today))}</p>`
    : `<p class="mtot num">${won(s.total)}</p><p class="dim" style="margin:2px 0 0">${now ? '이번 달에 쓴 돈이에요' : `${m}월에 쓴 돈이에요`}</p>`;
  const line = B ? `<div class="bar lg ${B.left < 0 ? 'over' : ''}" role="img" aria-label="예산의 ${pc}%를 썼어요"><i style="width:${pc}%"></i>${now ? `<u style="left:${Math.round((d.today.slice(8) - 0) / n * 100)}%"></u>` : ''}</div><p class="dim" style="margin:6px 0 0">한 달 예산 ${won(B.budget)} 가운데 ${B.left >= 0 ? `<b>${won(B.left)}</b> 남았어요` : `<b class="hot">${won(-B.left)}</b> 넘었어요`}${now ? `. 오늘까지 넣어 ${B.days}일 남았어요` : ''} <button class="link-btn" id="bg">바꾸기</button></p>`
    : now && state.me ? '<button class="btn ghost sm" id="bg" style="margin-top:10px">한 달 예산 정하기</button>' : '';
  $view.innerHTML = `${spendTabs('me')}
    <div class="mh"><button id="pv" aria-label="지난달">‹</button><b>${y}년 ${m}월</b><button id="nx" aria-label="다음 달" ${now ? 'disabled' : ''}>›</button></div>
    ${head}${line}${pv ? `<p class="box-n">${now ? `지난달 ${+d.today.slice(8)}일까지보다` : `${+d.prev.month.slice(5)}월보다`} <b>${won(Math.abs(pv))}</b> ${pv > 0 ? '덜 썼어요' : '더 썼어요'}</p>` : ''}
    <div class="sum" style="margin-top:16px">${B && now ? `<div><b class="num">${won(s.total)}</b><span>이번 달 쓴 돈</span></div>` : ''}${d.fixed.n && now ? `<div><b class="num"><a href="#/spend/fixed">${won(d.fixed.total)}</a></b><span>고정비 ${d.fixed.n}개</span></div>` : ''}<div><b class="num">${s.zero}일</b><span>0원으로 산 날</span></div><div><b class="num">${s.low}일</b><span>목표 안에 쓴 날</span></div><div><b class="num">${s.streak}일</b><span>이어 가는 중${s.best > s.streak ? ` (최고 ${s.best})` : ''}</span></div>${s.held ? `<div><b class="num">${won(s.held)}</b><span>안 사고 참은 돈</span></div>` : ''}</div>
    ${now ? `<div class="hm-b"><button class="btn ghost" id="z0" ${d.days[d.today] ? 'disabled' : ''}>${d.days[d.today]?.zero ? '오늘 0원 마감함' : '0원으로 마감'}</button><button class="btn" id="ad">쓴 돈 적기</button></div>` : ''}
    <div class="cal">${[...'일월화수목금토'].map(x => `<span>${x}</span>`).join('')}${'<i></i>'.repeat(first)}${Array.from({ length: n }, (_, i) => cell(i + 1)).join('')}</div>
    <p class="key"><span><i style="background:var(--y)"></i>0원</span><span><i style="background:#DCEAFE"></i>목표 안</span><span><i style="background:var(--r-2)"></i>목표 넘음</span><span><i style="background:var(--fill)"></i>기록 없음</span></p><p class="dim" style="margin:4px 0 0">하루 목표는 ${won(d.goal)}이에요 <button class="link-btn" id="gl">바꾸기</button></p>
    ${d.by_cat?.length ? `<section class="sec"><h2>어디에 썼나</h2><div class="cats">${d.by_cat.map(([k, v]) => `<div><div class="lbl"><span>${k}</span><span class="num">${won(v)}</span></div><div class="bar"><i style="width:${v / top * 100}%"></i></div></div>`).join('')}</div></section>` : ''}
    ${!state.me ? `<section class="sec">${empty('적은 기록은 나만 볼 수 있어요', '닉네임을 정하면 바로 쓸 수 있어요.', '<button class="btn" id="lg">닉네임으로 시작하기</button>', 'zero')}</section>` : ''}`;
  const go = k => location.hash = '#/spend?month=' + step(k);
  $view.querySelector('#pv').onclick = () => go(-1); $view.querySelector('#nx').onclick = () => go(1);
  $view.querySelector('#lg')?.addEventListener('click', loginSheet);
  $view.querySelector('#z0')?.addEventListener('click', () => requireLogin() && closeZero(d.today, redraw));
  $view.querySelector('#ad')?.addEventListener('click', () => requireLogin() && spendSheet(d.today, redraw, d.cats));
  $view.querySelectorAll('[data-day]').forEach(b => b.onclick = () => requireLogin() && daySheet(d, b.dataset.day));
  $view.querySelector('#bg')?.addEventListener('click', () => requireLogin() && budgetSheet(d));
  $view.querySelector('#gl').onclick = () => requireLogin() && openSheet(`<h3>하루에 얼마까지 쓸까요?</h3><p class="lead">이 금액 안에 쓴 날은 저지출로 쳐요.</p><form class="form"><div class="amt"><input name="g" inputmode="numeric" value="${d.goal.toLocaleString()}" aria-label="하루 목표" autofocus><b>원</b></div><div class="opts">${[5000, 10000, 15000, 20000].map(v => `<button type="button" class="opt" data-g="${v}">${v.toLocaleString()}</button>`).join('')}</div><button class="btn">저장</button></form>`, el => {
    const f = el.querySelector('form'); el.querySelectorAll('[data-g]').forEach(b => b.onclick = () => { f.g.value = (+b.dataset.g).toLocaleString(); });
    onSubmit(f, async () => { await api('/spend/goal', { body: { goal: +f.g.value.replace(/\D/g, '') } }); closeSheet(); toast('목표를 바꿨어요'); redraw(); }); });
}

function budgetSheet(d) {
  const n = new Date(Date.UTC(+d.today.slice(0, 4), +d.today.slice(5, 7), 0)).getUTCDate(), cur = d.budget?.budget;
  openSheet(`<h3>한 달에 얼마까지 쓸까요?</h3><p class="lead">월세나 구독료 같은 고정비는 빼고, 날마다 쓰는 생활비로 정해 주세요. 남은 날로 나눠서 오늘 쓸 수 있는 돈을 알려 드려요.</p><form class="form"><div class="amt"><input name="b" inputmode="numeric" value="${cur ? cur.toLocaleString() : ''}" placeholder="0" aria-label="한 달 예산" required autofocus><b>원</b></div><div class="opts">${[200000, 300000, 400000, 600000].map(v => `<button type="button" class="opt" data-g="${v}">${v / 10000}만원</button>`).join('')}</div>
    <label class="tg wide"><input type="checkbox" name="g"><span></span>하루 목표도 여기에 맞추기<small id="gd">한 달 예산을 날수로 나눠요</small></label><button class="btn">저장</button></form>${cur ? '<button class="btn ghost wide" id="no">예산 없이 쓰기</button>' : ''}`, el => {
    const f = el.querySelector('form'), val = () => +f.b.value.replace(/\D/g, '') || 0, day = () => Math.max(1000, Math.floor(val() / n / 100) * 100), put = v => { f.b.value = v ? v.toLocaleString() : ''; el.querySelector('#gd').textContent = v ? `하루 ${won(day())}` : '한 달 예산을 날수로 나눠요'; };
    f.b.oninput = () => put(val()); el.querySelectorAll('[data-g]').forEach(b => b.onclick = () => put(+b.dataset.g)); put(cur || 0);
    onSubmit(f, async () => { await api('/spend/budget', { body: { budget: val() } }); if (f.g.checked) await api('/spend/goal', { body: { goal: day() } }); closeSheet(); toast('예산을 정했어요'); redraw(); });
    el.querySelector('#no')?.addEventListener('click', act(async () => { await api('/spend/budget', { body: { budget: null } }); closeSheet(); toast('예산을 지웠어요'); redraw(); }));
  });
}

// ── 챌린지 ──
const MK = { zero: d => mascotFace('happy', 26), spent: () => '씀', none: d => +d.slice(8), wait: d => +d.slice(8) };
export const marks = (my, sm = '') => `<ol class="marks ${sm}">${my.marks.map(x => `<li class="${x.s}" aria-label="${+x.day.slice(8)}일 ${{ zero: '0원', spent: '쓴 날', none: '기록 없음', wait: '남은 날' }[x.s]}">${MK[x.s](x.day)}</li>`).join('')}</ol>`;
const stateLine = (c, m) => m.state === 'ok' ? '성공했어요!' : m.state === 'fail' ? '이번엔 아쉽게 끝났어요. 내일부터 다시 할 수 있어요.' : c.kind === 'budget' ? `${won(m.spent)} 썼어요. ${won(c.max - m.spent)} 남았고 ${m.left}일 더 가면 돼요.` : `${m.n}/${c.goal}일 채웠어요. ${m.left ? `${m.left}일 남았어요.` : '오늘이 마지막 날이에요.'}`;
async function challengeView() {
  $view.innerHTML = spendTabs('challenge') + skeleton(4); const { items } = await api('/challenges');
  const mine = items.filter(c => c.my && (c.my.state === 'run' || c.my.state === 'ok')), rest = items.filter(c => !mine.includes(c));
  const card = c => `<article class="ch"><div class="ch-h"><div><span class="badge">${c.level}</span><h2>${c.name}</h2><p>${c.my ? stateLine(c, c.my) : c.desc}</p></div>${!c.my || c.my.state !== 'run' ? `<button class="btn sm" data-join="${c.key}">${c.my ? '다시 하기' : '도전하기'}</button>` : ''}</div>
    ${c.my ? marks(c.my, c.days > 7 ? 'sm' : '') : ''}${c.crew.length ? `<p class="crew"><span>같이 하는 사람 ${c.joined}명</span>${c.crew.filter(x => !x.me).slice(0, 4).map(x => `<span><b>${esc(x.nickname)}</b> ${x.n}/${c.goal}일</span>`).join('')}</p>` : ''}${c.done ? `<p class="crew">지금까지 ${c.done}명이 성공했어요</p>` : ''}
    ${c.my?.state === 'run' ? `<button class="link-btn" data-quit="${c.key}" style="margin:6px 0 -6px -4px">그만두기</button>` : ''}</article>`;
  $view.innerHTML = `${spendTabs('challenge')}<p class="sub">내 기록을 보고 자동으로 세요. 성공하면 30P를 드려요.</p>
    ${mine.length ? `<div class="card">${mine.map(card).join('')}</div><h2 class="gh">다른 챌린지</h2>` : ''}<div class="card">${rest.map(card).join('')}</div>
    <p class="notice">참여한 날부터 세고, 적지 않은 날은 세지 않아요. 참여하면 닉네임과 채운 날수가 다른 사람에게 보여요. 금액과 쓴 곳은 보이지 않아요.</p>`;
  const won1 = items.find(c => c.my?.just); if (won1) { buzz(); loadMe(); openSheet(`<div class="cheer">${mascot('win', 160)}<h3>챌린지 성공!</h3><p class="lead">“${won1.name}”을 해냈어요. 30P를 드렸어요.</p></div><div class="sheet-f"><button class="btn" data-close>좋아요</button></div>`); }
  $view.querySelectorAll('[data-join]').forEach(b => b.onclick = act(async () => { if (!requireLogin()) return; await api('/challenges/' + b.dataset.join, { body: {} }); toast('오늘부터 시작이에요. 매일 적어 주세요', { label: '오늘 적기', run: () => location.hash = '#/spend' }); redraw(); }));
  $view.querySelectorAll('[data-quit]').forEach(b => b.onclick = act(async () => { if (!confirm('그만둘까요? 채운 날은 달력에 그대로 남아요.')) return; await api('/challenges/' + b.dataset.quit, { body: { on: false } }); redraw(); }));
}

// ── 짠소리 ──
export function askCard(p, { full = false } = {}) {
  if (p.board === 'log') return `<article class="ask"><div class="ask-h"><div><h3>${esc(p.title)}</h3><p class="by">${esc(p.nickname)} · ${ago(p.created_at)}</p></div>${mascotFace(p.price ? 'go' : 'happy', 50)}</div><p class="bd">${esc(p.body)}</p>
    <div class="own"><button class="entry-btn ${p.liked ? 'on' : ''}" data-like="${p.id}" aria-pressed="${p.liked}">짠하다 ${p.likes || ''}</button>${full ? '' : `<a class="link-btn" href="#/post/${p.id}">댓글 ${p.comment_count || '달기'}</a>`}</div></article>`;
  const v = p.votes, t = v.no + v.yes, seen = v.my || p.mine || p.result, pc = n => seen && t ? Math.round(n / t * 100) : 0;
  const b = (k, l) => `<button data-vote="${k}" data-id="${p.id}" aria-pressed="${v.my === k}" style="--p:${pc(v[k])}%" ${p.mine || p.result ? 'disabled' : ''}><span>${l}</span>${seen ? `<span class="num">${v[k]}</span>` : ''}</button>`;
  return `<article class="ask"><div class="ask-h"><div><h3>${esc(p.title)}</h3><p class="by">${esc(p.nickname)} · ${ago(p.created_at)}${t ? ` · ${t}명 투표` : ''}</p></div>${tag(p.price, 'plain')}</div><p class="bd">${esc(p.body)}</p>
    <div class="vote">${b('no', '참아라')}${b('yes', '사도 된다')}</div>
    ${p.result ? `<span class="done-r ${p.result}">${p.result === 'held' ? `참았어요. ${won(p.price)} 아낌` : '결국 샀어요'}</span>` : p.mine ? `<div class="own"><span>어떻게 하셨어요?</span><button class="btn sm ghost" data-res="bought" data-id="${p.id}">샀어요</button><button class="btn sm" data-res="held" data-id="${p.id}">참았어요</button></div>` : ''}
    ${full ? '' : `<div class="tk">${(p.talk || []).map(c => `<div><b>${esc(c.nickname)}</b>${esc(c.body)}</div>`).join('')}<a href="#/post/${p.id}">${p.comment_count ? `댓글 ${p.comment_count}개 보기` : '한마디 하기'}</a></div>`}</article>`;
}
export function bindSori(root, reload) {
  root.querySelectorAll('[data-vote]').forEach(b => b.onclick = act(async () => { if (!requireLogin()) return; await api(`/sori/${b.dataset.id}/vote`, { body: { v: b.dataset.vote } }); buzz(); reload(); }));
  root.querySelectorAll('[data-res]').forEach(b => b.onclick = act(async () => { const r = await api(`/sori/${b.dataset.id}/result`, { body: { r: b.dataset.res } }); if (b.dataset.res === 'held') { buzz(); openSheet(`<div class="cheer">${mascot('win', 150)}<h3>잘 참았어요</h3><p class="lead">지금까지 안 사고 참은 돈이 <b>${won(r.held)}</b>이에요.</p></div><div class="sheet-f"><button class="btn" data-close>확인</button></div>`); } else toast('적어 뒀어요'); reload(); }));
  root.querySelectorAll('[data-like]').forEach(b => b.onclick = act(async () => { if (!requireLogin()) return; await api(`/posts/${b.dataset.like}/like`, { body: {} }); reload(); }));
}
export function askSheet(done) {
  openSheet(`<h3>이거 사도 될까요?</h3><p class="lead">다른 짠내러들이 솔직하게 답해 줘요.</p><form class="form"><label>사고 싶은 것 <input name="title" maxlength="40" required autofocus placeholder="예: 새로 나온 텀블러"></label><label>얼마예요? <div class="amt"><input name="price" inputmode="numeric" required placeholder="0"><b>원</b></div></label>
    <label>왜 사고 싶어요? <textarea name="body" maxlength="200" required placeholder="예: 집에 세 개 있는데 이 색은 없어요"></textarea></label><button class="btn">물어보기</button></form>`, el => { const f = el.querySelector('form'); f.price.oninput = () => { const n = +f.price.value.replace(/\D/g, ''); f.price.value = n ? n.toLocaleString() : ''; };
    onSubmit(f, async () => { await api('/sori', { body: { type: 'ask', title: f.title.value, price: +f.price.value.replace(/\D/g, ''), body: f.body.value } }); closeSheet(); toast('올렸어요'); done(); }); });
}
const TAB = [['ask', '사도 돼요?'], ['log', '무지출 인증'], ['tip', BOARD.tip], ['proof', BOARD.proof], ['share', BOARD.share], ['qna', BOARD.qna], ['free', BOARD.free]];
async function soriView(q) {
  const t = TAB.some(x => x[0] === (q.get('t') || q.get('board'))) ? q.get('t') || q.get('board') : 'ask', talk = ['ask', 'log'].includes(t);
  $view.innerHTML = `${spendTabs('sori')}<nav class="chips" aria-label="짠소리 게시판">${TAB.map(([k, l]) => `<a class="chip ${k === t ? 'on' : ''}" href="#/spend/sori?t=${k}" ${k === t ? 'aria-current="page"' : ''}>${l}</a>`).join('')}</nav><div id="list">${skeleton(4)}</div><button class="fab" id="wr">${t === 'ask' ? '나도 물어보기' : t === 'log' ? '오늘 기록 인증' : '글쓰기'}</button>`;
  const list = $view.querySelector('#list'); const load = async () => { const d = await api('/sori?tab=' + t); if (!list.isConnected) return;
    list.innerHTML = d.items.length ? `<div class="card">${d.items.map(p => talk ? askCard(p) : postRow(p)).join('')}</div>` : t === 'ask' ? empty('살까 말까 고민되는 것이 있나요?', '물건과 값을 올리면 참으라고, 또는 사도 된다고 투표해 줘요.', '', 'nag') : t === 'log' ? empty('첫 인증을 올려 보세요', '무지출이나 저지출로 보낸 하루를 자랑하는 곳이에요.', '', 'zero') : empty('아직 글이 없어요', '첫 글을 남겨 보세요.', '', 'go');
    bindSori(list, load); };
  $view.querySelector('#wr').onclick = act(async () => { if (!requireLogin()) return; if (t === 'ask') return askSheet(load); if (t !== 'log') return writeSheet(t);
    const s = await api('/spend'); const x = s.days[s.today]; if (!x) return openSheet('<h3>오늘 기록이 먼저예요</h3><p class="lead">0원으로 마감하거나 쓴 돈을 적으면 인증할 수 있어요.</p><div class="sheet-f"><a class="btn" href="#/spend">오늘 기록하러 가기</a></div>');
    openSheet(`<h3>${x.total ? `오늘 ${won(x.total)} 쓴 날` : '오늘 0원'} 인증하기</h3><p class="lead">금액과 한마디가 함께 올라가요.</p><form class="form"><label>한마디 <textarea name="body" maxlength="200" required autofocus placeholder="어떻게 아꼈는지 들려주세요"></textarea></label><button class="btn">올리기</button></form>`, el => onSubmit(el.querySelector('form'), async f => { await api('/sori', { body: { type: 'log', body: f.body.value } }); closeSheet(); toast('올렸어요'); load(); })); });
  await load();
}
