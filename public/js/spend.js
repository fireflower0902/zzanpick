// 무지출: 내 기록(달력) · 챌린지 · 짠소리(사도 돼요? 투표, 인증, 게시판)
import { $view, state, api, esc, won, ago, toast, openSheet, closeSheet, onSubmit, act, requireLogin, skeleton, empty, loginSheet, setQuery, todayKST, pageTabs, buzz, reportSheet, loadMe, store } from './core.js';
import { mascot, mascotFace } from './char.js';
import { tag } from './icons.js';
import { postRow, BOARD } from './rows.js';
import { writeSheet } from './more.js';
import { fixedView } from './life.js';
import { routinesList } from './routines.js';
import { spendIcon } from './spend-icons.js';
import { guessCat, readSpend } from './spend-text.js';
import { ic, ig } from './ui-icons.js';

const mdk = d => `${+d.slice(5, 7)}월 ${+d.slice(8)}일`;
const short = n => n >= 100000 ? `${Math.round(n / 10000)}만` : n >= 10000 ? `${(n / 10000).toFixed(1).replace('.0', '')}만` : n.toLocaleString();
const redraw = () => { const y = scrollY; const [p, qs] = location.hash.slice(1).split('?'); const id = p.split('/')[2]; if (p.startsWith('/spend')) viewSpend(new URLSearchParams(qs || ''), id).then(() => scrollTo(0, y)); };
export const spendTabs = on => pageTabs('무지출', [['#/spend', '내 기록', on === 'me'], ['#/spend/fixed', '고정비', on === 'fixed'], ['#/spend/challenge', '챌린지', on === 'challenge'], ['#/spend/sori', '짠소리', on === 'sori']]);

export function viewSpend(q, sec) { return sec === 'fixed' ? fixedView(spendTabs('fixed')) : sec === 'challenge' ? challengeView() : sec === 'sori' ? soriView(q) : recordView(q); }

// ── 적기 ──
const CATS = ['식비', '배달', '카페', '편의점', '교통', '쇼핑', '생활', '기타'], plus = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10), WD = '일월화수목금토';
const dayName = d => { const t = todayKST(); return d === t ? '오늘' : d === plus(t, -1) ? '어제' : d === plus(t, -2) ? '그제' : mdk(d); };
const catGrid = on => `<div class="ct" role="group" aria-label="분류">${CATS.map(c => `<button type="button" data-c="${c}" aria-pressed="${c === on}">${spendIcon(c, 34)}<span>${c}</span></button>`).join('')}</div>`;
const said = r => r.total > r.goal ? `${dayName(r.day)} 목표보다 ${won(r.total - r.goal)} 더 썼어요` : `${dayName(r.day)} 목표까지 ${won(r.goal - r.total)} 남았어요`;
/** 쓴 돈 적기·고치기. log를 주면 고치기 */
export function spendSheet(day, done, info = {}, log = null) {
  const often = info.often || [], mine = Object.fromEntries([...often].reverse().map(o => [o.memo, o.category])), t = todayKST(), min = log?.day < plus(t, -31) ? log.day : plus(t, -31); let cat = log?.category || '', chose = !!log, many = false, n = 0;
  openSheet(`<div class="sheet-h"><h3>${log ? '기록 고치기' : '쓴 돈 적기'}</h3>${log ? '' : '<button type="button" class="link-btn" id="mode"></button>'}</div>
    <div class="dy" role="group" aria-label="날짜">${[t, plus(t, -1), plus(t, -2)].map(d => `<button type="button" class="opt" data-d="${d}">${dayName(d)}</button>`).join('')}<label class="opt" id="dl"><span>다른 날</span><input type="date" id="dd" min="${min}" max="${t}" aria-label="다른 날짜 고르기"></label></div>
    <div id="bd"></div>`, el => {
    const $ = q => el.querySelector(q), bd = $('#bd'), num = i => +i.value.replace(/\D/g, '') || 0;
    const paintDay = () => { el.querySelectorAll('[data-d]').forEach(b => b.setAttribute('aria-pressed', b.dataset.d === day)); const far = ![...el.querySelectorAll('[data-d]')].some(b => b.dataset.d === day); $('#dl').classList.toggle('on', far); $('#dl span').textContent = far ? `${mdk(day)}(${WD[new Date(day).getUTCDay()]})` : '다른 날'; $('#dd').value = day; };
    el.querySelectorAll('[data-d]').forEach(b => b.onclick = () => { day = b.dataset.d; paintDay(); }); $('#dd').onchange = e => { if (e.target.value && e.target.value >= min && e.target.value <= t) day = e.target.value; paintDay(); }; paintDay();
    const finish = (r, stay) => { n += r.ids?.length || 1; done(); if (!stay) { closeSheet(); toast(`${n > 1 ? `${n}건 적었어요. ` : ''}${said(r)}`); } };
    // 한 건씩
    const one = () => { many = false; if ($('#mode')) $('#mode').textContent = '여러 개 한 번에 적기';
      bd.innerHTML = `<form class="form"><div class="amt"><input name="amount" inputmode="numeric" autocomplete="off" placeholder="0" aria-label="금액" value="${log ? log.amount.toLocaleString() : ''}" required><b>원</b></div>
        <div class="opts" aria-label="금액 더하기">${[1000, 5000, 10000].map(v => `<button type="button" class="opt" data-plus="${v}">+${v.toLocaleString()}</button>`).join('')}<button type="button" class="opt" id="c0">지우기</button></div>
        ${often.length && !log ? `<fieldset class="fg" style="margin:0"><legend>자주 적는 것 <small>누르면 채워져요</small></legend><div class="oft">${often.map((o, i) => `<button type="button" data-o="${i}">${spendIcon(o.category, 26)}<span>${esc(o.memo)}</span><i class="num">${won(o.amount)}</i></button>`).join('')}</div></fieldset>` : ''}
        <label>무엇에 썼어요? <input name="memo" maxlength="40" autocomplete="off" placeholder="예: 국밥, 버스 (안 적어도 돼요)" value="${esc(log?.memo || '')}"></label>
        <fieldset class="fg" style="margin:0"><legend>분류 <small id="gs"></small></legend>${catGrid(cat)}</fieldset>
        <p class="dim" id="lg" role="status" hidden></p>
        <div class="sheet-f stick">${log ? '<button type="button" class="btn ghost" id="del">지우기</button><button class="btn">고치기</button>' : '<button type="button" class="btn ghost" id="more">적고 하나 더</button><button class="btn">적기</button>'}</div></form>`;
      const f = bd.querySelector('form'), put = v => { f.amount.value = v ? v.toLocaleString() : ''; }, setCat = (c, by) => { cat = c; bd.querySelectorAll('[data-c]').forEach(x => x.setAttribute('aria-pressed', x.dataset.c === c)); $('#gs').textContent = by && c ? '적은 말을 보고 골랐어요' : ''; };
      f.amount.oninput = () => put(num(f.amount)); bd.querySelectorAll('[data-plus]').forEach(b => b.onclick = () => put(num(f.amount) + +b.dataset.plus)); $('#c0').onclick = () => { put(0); f.amount.focus(); };
      bd.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { chose = true; setCat(b.dataset.c); }); f.memo.oninput = () => { if (chose) return; setCat(guessCat(f.memo.value, mine), true); }; // 직접 고른 분류는 바꾸지 않는다
      bd.querySelectorAll('[data-o]').forEach(b => b.onclick = () => { const o = often[b.dataset.o]; put(o.amount); f.memo.value = o.memo; chose = true; setCat(o.category); });
      const send = async stay => { if (!num(f.amount)) { f.amount.focus(); throw new Error('얼마 썼는지 적어 주세요'); } if (!cat) throw new Error('분류를 골라 주세요'); const r = await api(log ? '/spend/' + log.id : '/spend', { body: { day, amount: num(f.amount), category: cat, memo: f.memo.value } });
        if (log) { closeSheet(); toast('고쳤어요'); return done(); } finish(r, stay);
        if (stay) { const l = $('#lg'); l.hidden = false; l.innerHTML = `<b>${esc(f.memo.value.trim() || cat)} ${won(num(f.amount))}</b> 적었어요. ${esc(said(r))}`; put(0); f.memo.value = ''; chose = false; setCat(''); f.amount.focus(); } };
      onSubmit(f, () => send(false)); $('#more')?.addEventListener('click', act(() => send(true))); $('#del')?.addEventListener('click', () => removeLog(log.id, done)); if (!log) f.amount.focus(); };
    // 한 줄로 여러 개: 글을 읽어 바로 아래에 나눠 보여 주고, 눌러서 분류를 바꾼다
    const multi = () => { many = true; $('#mode').textContent = '하나씩 적기'; let rows = [];
      bd.innerHTML = `<form class="form"><label>쉼표나 줄바꿈으로 나눠 적어 주세요 <textarea name="text" rows="3" placeholder="점심 국밥 8천원, 커피 1500, 버스 1,500"></textarea></label><div id="rd"></div><div class="sheet-f stick"><button class="btn" disabled>적기</button></div></form>`;
      const f = bd.querySelector('form'), rd = $('#rd'), go = f.querySelector('.sheet-f .btn'), paint = () => { const ok = rows.length && rows.every(x => x.amount && x.category), sum = rows.reduce((a, x) => a + x.amount, 0);
        rd.innerHTML = rows.map((x, i) => `<div class="rdl"><span>${x.category ? spendIcon(x.category, 26) : ''}<b>${esc(x.memo || '이름 없음')}</b></span><b class="num ${x.amount ? '' : 'hot'}">${x.amount ? won(x.amount) : '얼마인지 적어 주세요'}</b><select data-i="${i}" aria-label="${esc(x.memo)} 분류"><option value="">분류 고르기</option>${CATS.map(c => `<option ${c === x.category ? 'selected' : ''}>${c}</option>`).join('')}</select></div>`).join('');
        go.disabled = !ok; go.textContent = !rows.length ? '적기' : ok ? `${rows.length}건, ${won(sum)} 적기` : rows.some(x => !x.amount) ? '값이 빠진 것이 있어요' : '분류를 골라 주세요'; rd.querySelectorAll('select').forEach(s => s.onchange = () => { rows[s.dataset.i].category = own[rows[s.dataset.i].memo] = s.value; paint(); }); }, own = {};
      f.text.oninput = () => { rows = readSpend(f.text.value, { ...mine, ...own }); paint(); }; onSubmit(f, async () => finish(await api('/spend', { body: { day, items: rows } }))); f.text.focus(); };
    $('#mode')?.addEventListener('click', () => many ? one() : multi()); one();
  });
}
/** 지우고 되돌리기 */
const removeLog = act(async (id, done) => { await api('/spend/' + id, { method: 'DELETE' }); closeSheet(); done(); toast('지웠어요', { label: '되돌리기', run: act(async () => { await api('/spend/undo', { body: {} }); done(); }) }); });
const logRow = l => `<button class="lg-r" data-log="${l.id}">${spendIcon(l.category, 32)}<span><b>${esc(l.memo || l.category)}</b><small>${l.memo ? esc(l.category) : ''}${l.saved ? `${l.memo ? ' · ' : ''}<i class="sv">평균보다 ${won(l.saved)} 덜 씀</i>` : ''}</small></span><b class="num">${won(l.amount)}</b></button>`;
const bindLogs = (root, d) => root.querySelectorAll('[data-log]').forEach(b => b.onclick = () => { const l = d.logs.find(x => x.id === +b.dataset.log); spendSheet(l.day, redraw, d, l); });
/** 0원으로 마감: 축하하고, 원하면 짠소리에 인증 글을 올린다 */
export const closeZero = act(async (day, done) => {
  const r = await api('/spend/zero', { body: { day } }); buzz(); done();
  openSheet(`<div class="cheer">${mascot('win', 150)}<h3>${r.streak > 1 ? `${r.streak}일째 이어 가는 중` : '오늘은 0원'}</h3><p class="lead">한 푼도 안 쓴 날로 달력에 도장을 찍었어요.</p></div>
    <form class="form"><label>짠소리에 자랑하기 <input name="body" maxlength="200" placeholder="예: 집에 있던 걸로 볶음밥 해 먹음"></label><div class="sheet-f" style="margin:0"><button type="button" class="btn ghost" data-close>다음에</button><button class="btn">인증 올리기</button></div></form>`,
  el => onSubmit(el.querySelector('form'), async f => { if (!f.body.value.trim()) throw new Error('한마디를 적어 주세요'); await api('/sori', { body: { type: 'log', day, body: f.body.value } }); closeSheet(); toast('짠소리에 올렸어요', { label: '보기', run: () => location.hash = '#/spend/sori?t=log' }); }));
});
function daySheet(d, day) {
  const logs = d.logs.filter(l => l.day === day), x = d.days[day];
  openSheet(`<h3>${mdk(day)}</h3>${logs.length ? `<div>${logs.map(logRow).join('')}</div>`
    : x?.zero ? `<div class="cheer">${mascotFace('happy', 84)}<p class="lead">한 푼도 안 쓴 날이에요.</p></div>` : '<p class="lead">아직 적은 것이 없어요.</p>'}
    <div class="sheet-f">${x?.zero ? '<button class="btn ghost" id="un">0원 마감 취소</button>' : !logs.length ? '<button class="btn ghost" id="zr">0원으로 마감</button>' : ''}<button class="btn" id="ad">쓴 돈 적기</button></div>`, el => {
    bindLogs(el, d);
    el.querySelector('#un')?.addEventListener('click', act(async () => { await api('/spend/zero', { body: { day, on: false } }); closeSheet(); redraw(); }));
    el.querySelector('#zr')?.addEventListener('click', () => closeZero(day, redraw));
    el.querySelector('#ad').onclick = () => spendSheet(day, redraw, d);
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
    <div class="sum" style="margin-top:16px">${B && now ? `<div>${ig('coin', 26)}<b class="num">${won(s.total)}</b><span>이번 달 쓴 돈</span></div>` : ''}${d.fixed.n && now ? `<div>${ig('fixed', 26)}<b class="num"><a href="#/spend/fixed">${won(d.fixed.total)}</a></b><span>고정비 ${d.fixed.n}개</span></div>` : ''}<div>${ig('nospend', 26)}<b class="num">${s.zero}일</b><span>0원으로 산 날</span></div><div>${ig('goal', 26)}<b class="num">${s.low}일</b><span>목표 안에 쓴 날</span></div><div>${ig('fire', 26)}<b class="num">${s.streak}일</b><span>이어 가는 중${s.best > s.streak ? ` (최고 ${s.best})` : ''}</span></div>${s.held ? `<div>${ig('wallet', 26)}<b class="num">${won(s.held)}</b><span>안 사고 참은 돈</span></div>` : ''}</div>
    ${now ? `<div class="hm-b"><button class="btn ghost" id="z0" ${d.days[d.today] ? 'disabled' : ''}>${d.days[d.today]?.zero ? '오늘 0원 마감함' : '0원으로 마감'}</button><button class="btn" id="ad">쓴 돈 적기</button></div>` : ''}
    ${now && d.missed?.length ? `<div class="mis"><b>${d.missed.length > 1 ? `${d.missed.length}일을 빠뜨렸어요` : `${dayName(d.missed[0])} 기록이 없어요`}</b>${d.missed.map(x => `<div><span>${dayName(x)}${dayName(x) === mdk(x) ? '' : ` <small>${mdk(x)}</small>`}</span><button class="btn ghost sm" data-mz="${x}">0원이었어요</button><button class="btn ghost sm" data-ma="${x}">쓴 돈 적기</button></div>`).join('')}</div>` : ''}
    <div class="cal">${[...'일월화수목금토'].map(x => `<span>${x}</span>`).join('')}${'<i></i>'.repeat(first)}${Array.from({ length: n }, (_, i) => cell(i + 1)).join('')}</div>
    <p class="key"><span><i style="background:var(--y)"></i>0원</span><span><i style="background:#DCEAFE"></i>목표 안</span><span><i style="background:var(--r-2)"></i>목표 넘음</span><span><i style="background:var(--fill)"></i>기록 없음</span></p><p class="dim" style="margin:4px 0 0">하루 목표는 ${won(d.goal)}이에요 <button class="link-btn" id="gl">바꾸기</button></p>
    ${d.by_cat?.length ? `<section class="sec"><h2>어디에 썼나</h2><div class="cats">${d.by_cat.map(([k, v]) => `<button data-cat="${k}" aria-pressed="false">${spendIcon(k, 30)}<span><span class="lbl"><span>${k}</span><span class="num">${won(v)}</span></span><span class="bar"><i style="width:${v / top * 100}%"></i></span></span></button>`).join('')}</div></section>
    <section class="sec" id="ls"></section>` : ''}
    ${!state.me ? `<section class="sec">${empty('적은 기록은 나만 볼 수 있어요', '닉네임을 정하면 바로 쓸 수 있어요.', '<button class="btn" id="lg">닉네임으로 시작하기</button>', 'zero')}</section>` : ''}`;
  // 적은 것 모두 보기: 날짜별로 묶고, 위의 분류를 누르면 그것만 남긴다. 줄을 누르면 고칠 수 있다
  const ls = $view.querySelector('#ls'); let only = '', all = false;
  const list = () => { if (!ls) return; const l = d.logs.filter(x => !only || x.category === only), show = all ? l : l.slice(0, 15), by = {}; for (const x of show) (by[x.day] ||= []).push(x);
    ls.innerHTML = `<div class="sec-h"><h2>${only || '적은 것'} <small class="num">${l.length}건, ${won(l.reduce((a, x) => a + x.amount, 0))}</small></h2>${only ? '<button class="link-btn" id="oa">전체 보기</button>' : '<button class="link-btn" id="cs">엑셀로 받기</button>'}</div>${Object.entries(by).map(([k, v]) => `<div class="lg-d"><p><b>${mdk(k)} (${WD[new Date(k).getUTCDay()]})</b><span class="num">${won(v.reduce((a, x) => a + x.amount, 0))}</span></p>${v.map(logRow).join('')}</div>`).join('')}${l.length > show.length ? `<button class="btn ghost wide" id="al">${l.length - show.length}건 더 보기</button>` : ''}`;
    bindLogs(ls, d); ls.querySelector('#al')?.addEventListener('click', () => { all = true; list(); }); ls.querySelector('#oa')?.addEventListener('click', () => pick('')); ls.querySelector('#cs')?.addEventListener('click', () => { const q = v => { const t = String(v ?? ''); return `"${(/^[=+\-@]/.test(t) ? "'" + t : t).replace(/"/g, '""')}"`; }, a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + [['날짜', '분류', '메모', '금액'], ...d.logs.map(x => [x.day, x.category, x.memo, x.amount])].map(r => r.map(q).join(',')).join('\r\n')], { type: 'text/csv' })); a.download = `짠픽 가계부 ${d.month}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }); };
  const pick = c => { only = only === c ? '' : c; all = false; $view.querySelectorAll('[data-cat]').forEach(b => b.setAttribute('aria-pressed', b.dataset.cat === only)); list(); };
  list(); $view.querySelectorAll('[data-cat]').forEach(b => b.onclick = () => pick(b.dataset.cat));
  $view.querySelectorAll('[data-ma]').forEach(b => b.onclick = () => spendSheet(b.dataset.ma, redraw, d)); $view.querySelectorAll('[data-mz]').forEach(b => b.onclick = act(async () => { await api('/spend/zero', { body: { day: b.dataset.mz } }); toast(`${dayName(b.dataset.mz)}는 0원으로 적었어요`); redraw(); }));
  const go = k => location.hash = '#/spend?month=' + step(k);
  $view.querySelector('#pv').onclick = () => go(-1); $view.querySelector('#nx').onclick = () => go(1);
  $view.querySelector('#lg')?.addEventListener('click', loginSheet);
  $view.querySelector('#z0')?.addEventListener('click', () => requireLogin() && closeZero(d.today, redraw));
  $view.querySelector('#ad')?.addEventListener('click', () => requireLogin() && spendSheet(d.today, redraw, d));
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
  const card = c => `<article class="ch"><div class="ch-h">${ic({ zero3: 'nospend', nodeli: 'delivery', nocafe: 'cafe', week5: 'wallet', zero10: 'cal' }[c.key] || 'goal', 48)}<div><span class="badge lv-${{ '첫 도전': 1, '보통': 2, '짠함': 3, '왕소금': 4 }[c.level] || 1}">${c.level}</span><h2>${c.name}</h2><p>${c.my ? stateLine(c, c.my) : c.desc}</p></div>${!c.my || c.my.state !== 'run' ? `<button class="btn sm" data-join="${c.key}">${c.my ? '다시 하기' : '도전하기'}</button>` : ''}</div>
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
  if (p.board === 'log') return `<article class="ask"><div class="ask-h"><div><h3>${esc(p.title)}</h3><p class="by">${esc(p.nickname)} · ${ago(p.created_at)}</p></div>${mascotFace(p.price ? 'go' : 'happy', 50, p.who || 'm')}</div><p class="bd">${esc(p.body)}</p>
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
const TAB = [['ask', '사도 돼요?'], ['log', '무지출 인증'], ['routine', BOARD.routine], ['tip', BOARD.tip], ['proof', BOARD.proof], ['share', BOARD.share], ['qna', BOARD.qna], ['free', BOARD.free]];
async function soriView(q) {
  const t = TAB.some(x => x[0] === (q.get('t') || q.get('board'))) ? q.get('t') || q.get('board') : 'ask', talk = ['ask', 'log'].includes(t);
  $view.innerHTML = `${spendTabs('sori')}<nav class="chips" aria-label="짠소리 게시판">${TAB.map(([k, l]) => `<a class="chip ${k === t ? 'on' : ''}" href="#/spend/sori?t=${k}" ${k === t ? 'aria-current="page"' : ''}>${ig({ ask: 'quiz', log: 'nospend', routine: 'routine', tip: 'tip', proof: 'won', share: 'hands', qna: 'phrase', free: 'chat' }[k])}${l}</a>`).join('')}</nav><div id="list">${skeleton(4)}</div><button class="fab" id="wr">${t === 'ask' ? '나도 물어보기' : t === 'log' ? '오늘 기록 인증' : '글쓰기'}</button>`;
  if (t === 'routine') { $view.querySelector('#wr').remove(); return routinesList($view.querySelector('#list'), q.get('show') || '', k => setQuery('#/spend/sori', { t, show: k })); }
  const list = $view.querySelector('#list'); const load = async () => { const d = await api('/sori?tab=' + t); if (!list.isConnected) return;
    list.innerHTML = d.items.length ? `<div class="card">${d.items.map(p => talk ? askCard(p) : postRow(p)).join('')}</div>` : t === 'ask' ? empty('살까 말까 고민되는 것이 있나요?', '물건과 값을 올리면 참으라고, 또는 사도 된다고 투표해 줘요.', '', 'nag') : t === 'log' ? empty('첫 인증을 올려 보세요', '무지출이나 저지출로 보낸 하루를 자랑하는 곳이에요.', '', 'zero') : empty('아직 글이 없어요', '첫 글을 남겨 보세요.', '', 'go');
    bindSori(list, load); };
  $view.querySelector('#wr').onclick = act(async () => { if (!requireLogin()) return; if (t === 'ask') return askSheet(load); if (t !== 'log') return writeSheet(t);
    const s = await api('/spend'); const x = s.days[s.today]; if (!x) return openSheet('<h3>오늘 기록이 먼저예요</h3><p class="lead">0원으로 마감하거나 쓴 돈을 적으면 인증할 수 있어요.</p><div class="sheet-f"><a class="btn" href="#/spend">오늘 기록하러 가기</a></div>');
    openSheet(`<h3>${x.total ? `오늘 ${won(x.total)} 쓴 날` : '오늘 0원'} 인증하기</h3><p class="lead">금액과 한마디가 함께 올라가요.</p><form class="form"><label>한마디 <textarea name="body" maxlength="200" required autofocus placeholder="어떻게 아꼈는지 들려주세요"></textarea></label><button class="btn">올리기</button></form>`, el => onSubmit(el.querySelector('form'), async f => { await api('/sori', { body: { type: 'log', body: f.body.value } }); closeSheet(); toast('올렸어요'); load(); })); });
  await load();
}
