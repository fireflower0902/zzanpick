// 챙길 것(직접 만드는 알림) · 고정비 · 응모함 달력
import { $view, state, api, esc, won, md, toast, openSheet, closeSheet, onSubmit, act, skeleton, empty, needLogin, diffDays, todayKST } from './core.js';
import { calSheet } from './cal.js';
import { ic } from './ui-icons.js';
const plus = n => new Date(Date.parse(todayKST()) + n * 864e5).toISOString().slice(0, 10);
export const left = (d, t) => { const n = diffDays(d, t); return n < 0 ? `${-n}일 지남` : n === 0 ? '오늘' : n === 1 ? '내일' : `${n}일 뒤`; };
const KIND = { care: '챙길 것', fixed: '고정비', claim: '경품 받는 기한', use: '쓰는 기한', deadline: '마감', announce: '발표' };

// ── 챙길 것 ── 자주 쓰는 것은 골라서 날짜만 정하면 된다. [이름, 며칠 뒤로 채울지, 미리 알릴 날]
const PRESET = [['당첨 경품 왔는지 확인', 7, [0]], ['쿠폰·기프티콘 쓰는 기한', null, [7, 1]], ['무료 체험 끝나기 전 해지', 30, [3, 1]], ['포인트 사라지는 날', null, [14, 3]], ['설문 앱 다시 확인', 14, [0]]];
const BEFORE = [[0, '그날'], [1, '하루 전'], [3, '사흘 전'], [7, '일주일 전'], [14, '2주 전']];
export function careSheet(done, init = {}) {
  const bf = new Set(init.before || [0]);
  openSheet(`<h3>챙길 것 더하기</h3><form class="form"><div class="opts" role="group" aria-label="자주 쓰는 것">${PRESET.map((p, i) => `<button type="button" class="opt" data-ps="${i}">${p[0]}</button>`).join('')}</div>
    <label>무엇을 챙길까요? <input name="title" maxlength="40" required value="${esc(init.title || '')}" placeholder="예: 도서관 책 돌려주기"></label><label>언제까지예요? <input name="day" type="date" required min="${todayKST()}" value="${init.day || ''}"></label>
    <fieldset class="fg" style="margin:0"><legend>언제 알릴까요? <small>여러 개 골라도 돼요</small></legend><div class="opts">${BEFORE.map(([n, l]) => `<button type="button" class="opt" data-b="${n}">${l}</button>`).join('')}</div></fieldset><button class="btn">더하기</button></form>`, el => {
    const f = el.querySelector('form'), paint = () => el.querySelectorAll('[data-b]').forEach(b => b.setAttribute('aria-pressed', bf.has(+b.dataset.b))); paint();
    el.querySelectorAll('[data-b]').forEach(b => b.onclick = () => { const n = +b.dataset.b; bf.has(n) ? bf.delete(n) : bf.add(n); paint(); });
    el.querySelectorAll('[data-ps]').forEach(b => b.onclick = () => { const p = PRESET[b.dataset.ps]; f.title.value = p[0]; if (p[1] != null) f.day.value = plus(p[1]); bf.clear(); p[2].forEach(n => bf.add(n)); paint(); if (p[1] == null) f.day.focus(); });
    onSubmit(f, async () => { await api('/cares', { body: { title: f.title.value, day: f.day.value, before: [...bf] } }); closeSheet(); toast('더했어요. 그날이 되면 알림함과 홈에 보여 드려요'); done?.(); });
  });
}
export async function viewCare() {
  $view.innerHTML = '<a href="#/all" class="back">‹ 전체</a><h1 class="page">챙길 것</h1>';
  if (!state.token) return needLogin('쿠폰 기한이나 무료 체험 해지처럼 날짜가 있는 일을 적어 두면 알려 드려요.');
  $view.insertAdjacentHTML('beforeend', skeleton(3)); const [d, a] = await Promise.all([api('/cares'), api('/agenda?days=60')]), live = d.items.filter(x => !x.done_at), done = d.items.filter(x => x.done_at), other = a.items.filter(x => x.kind !== 'care');
  const row = x => `<div class="row routine"><label class="check"><input type="checkbox" data-c="${x.id}" ${x.done_at ? 'checked' : ''} aria-label="${esc(x.title)} 챙겼어요"><span></span></label><div class="main"><span class="t">${esc(x.title)}</span><div class="m"><span>${md(x.day)}</span>${x.done_at ? '' : `<b class="${diffDays(x.day, d.today) <= 1 ? 'hot' : ''}">${left(x.day, d.today)}</b>`}</div></div><button class="link-btn" data-d="${x.id}" aria-label="${esc(x.title)} 지우기">지우기</button></div>`;
  $view.innerHTML = `<a href="#/all" class="back">‹ 전체</a><div class="h-row"><h1 class="page">챙길 것</h1>${live.length || other.length ? '<button class="link-btn" id="cal">휴대폰 달력에 넣기</button>' : ''}</div>
    ${live.length ? `<div class="card">${live.map(row).join('')}</div>` : empty('날짜가 있는 일을 적어 두세요', '쿠폰 기한, 무료 체험 해지, 당첨 경품 배송처럼 잊으면 손해인 일을 미리 알려 드려요.', '', 'walk')}
    <button class="btn wide" id="add">챙길 것 더하기</button>
    ${other.length ? `<section class="sec"><h2>두 달 안에 다가오는 날</h2>${agendaList(other, d.today)}</section>` : ''}
    ${done.length ? `<h2 class="gh">챙긴 것</h2><div class="card">${done.map(row).join('')}</div>` : ''}<p class="notice">앱을 열었을 때 알림함과 홈에서 볼 수 있어요. 휴대폰이 알려 주길 바라면 달력에 넣어 두세요.</p>`;
  $view.querySelector('#add').onclick = () => careSheet(viewCare);
  $view.querySelector('#cal')?.addEventListener('click', () => calSheet(a.items.map(toCal)));
  $view.querySelectorAll('[data-c]').forEach(c => c.onchange = act(async () => { await api('/cares/' + c.dataset.c, { body: { done: c.checked } }); toast(c.checked ? '챙겼어요' : '다시 챙길 것으로 돌렸어요'); viewCare(); }));
  $view.querySelectorAll('[data-d]').forEach(b => b.onclick = act(async () => { if (!confirm('이 알림을 지울까요?')) return; await api('/cares/' + b.dataset.d, { method: 'DELETE' }); viewCare(); }));
}
export const agendaList = (items, t) => `<div class="ag">${items.map(x => `<a href="${x.link}"><b class="${diffDays(x.day, t) <= 1 ? 'hot' : ''}">${left(x.day, t)}</b><span>${esc(x.title)}<small>${KIND[x.kind]} · ${md(x.day)}${x.amount ? ` · ${won(x.amount)}` : ''}</small></span></a>`).join('')}</div>`;
export const toCal = x => ({ id: `${x.kind}-${x.id}-${x.day}`, day: x.day, title: { deadline: '[응모 마감] ', announce: '[당첨 발표] ', claim: '[경품 받기] ', use: '[기한] ', fixed: '[고정비] ', care: '' }[x.kind] + x.title, note: x.amount ? won(x.amount) : '', url: x.url || '', early: x.kind !== 'announce' });

// ── 고정비 ──
export async function fixedView(tabs) {
  $view.innerHTML = tabs + skeleton(3); if (!state.token) { $view.innerHTML = tabs; return needLogin('구독료, 통신비, 월세처럼 달마다 나가는 돈을 한곳에 모아 볼 수 있어요.'); }
  const d = await api('/fixed'), again = () => fixedView(tabs);
  $view.innerHTML = `${tabs}${d.items.length ? `<p class="dim" style="margin:0">달마다 나가는 돈</p><p class="mtot num">${won(d.total)}</p><p class="dim" style="margin:2px 0 12px">한 해로 치면 ${won(d.total * 12)}이에요.</p>
      <div class="card">${d.items.map(f => `<button class="mn" data-f="${f.id}">${ic(/휴대폰|통신|요금/.test(f.name) ? 'tel' : /영상|넷플|티빙|유튜브/.test(f.name) ? 'live' : /멤버십|쇼핑/.test(f.name) ? 'bag' : /보험/.test(f.name) ? 'about' : /월세|관리비|전세/.test(f.name) ? 'key' : 'fixed', 38)}<span>${esc(f.name)}<br><small>매달 ${f.pay_day}일 · ${f.left === 0 ? '<b class="hot">오늘</b>' : f.left === 1 ? '<b class="hot">내일</b>' : `${f.left}일 뒤`}</small></span><b class="num">${won(f.amount)}</b></button>`).join('')}</div>`
    : empty('달마다 나가는 돈부터 모아 보세요', '안 쓰는 구독 하나만 끊어도 앱테크 한 달 치보다 클 때가 많아요.', '', 'zero')}
    <button class="btn wide" id="add">고정비 더하기</button><p class="notice">나가기 하루 전에 알림함과 홈에서 알려 드려요. 날마다 적는 돈과 따로 세니까 0원 날에는 영향이 없어요.</p>`;
  $view.querySelector('#add').onclick = () => fixedSheet(null, again); $view.querySelectorAll('[data-f]').forEach(b => b.onclick = () => fixedSheet(d.items.find(f => f.id === +b.dataset.f), again));
}
function fixedSheet(f, done) {
  openSheet(`<h3>${f ? '고정비 고치기' : '고정비 더하기'}</h3><form class="form">${f ? '' : `<div class="opts" role="group" aria-label="자주 쓰는 이름">${['휴대폰 요금', '인터넷', '영상 구독', '음악 구독', '쇼핑 멤버십', '보험', '월세·관리비'].map(x => `<button type="button" class="opt" data-n="${x}">${x}</button>`).join('')}</div>`}
    <label>이름 <input name="name" maxlength="20" required value="${esc(f?.name || '')}"></label><label>한 달에 얼마예요? <div class="amt"><input name="amount" inputmode="numeric" required placeholder="0" value="${f ? f.amount.toLocaleString() : ''}"><b>원</b></div></label>
    <label>돈 나가는 날 <select name="pay_day">${Array.from({ length: 31 }, (_, i) => `<option value="${i + 1}" ${(f?.pay_day || 1) === i + 1 ? 'selected' : ''}>매달 ${i + 1}일</option>`).join('')}</select></label><button class="btn">${f ? '저장' : '더하기'}</button></form>${f ? '<button class="btn ghost wide" id="rm">끊었어요, 목록에서 빼기</button>' : ''}`, el => {
    const x = el.querySelector('form'); x.amount.oninput = () => { const n = +x.amount.value.replace(/\D/g, ''); x.amount.value = n ? n.toLocaleString() : ''; };
    el.querySelectorAll('[data-n]').forEach(b => b.onclick = () => { x.name.value = b.dataset.n; x.amount.focus(); });
    onSubmit(x, async () => { await api('/fixed' + (f ? '/' + f.id : ''), { body: { name: x.name.value, amount: +x.amount.value.replace(/\D/g, ''), pay_day: +x.pay_day.value } }); closeSheet(); toast(f ? '고쳤어요' : '더했어요'); done(); });
    el.querySelector('#rm')?.addEventListener('click', act(async () => { await api('/fixed/' + f.id, { method: 'DELETE' }); closeSheet(); toast(`한 해에 ${won(f.amount * 12)} 덜 나가요`); done(); }));
  });
}

// ── 응모함 달력 ── 마감·발표·경품 기한·챙길 것을 한 달로 본다
export function boxCalendar(root, box, agenda, month, go) {
  const t = box.today, m0 = month || t.slice(0, 7), items = [...Object.values(box.groups).flat().flatMap(e => [e.stage === 'todo' && e.deadline && { kind: 'deadline', id: e.id, day: e.deadline, title: e.benefit || e.title, link: '#/event/' + e.id, url: e.link }, ['waiting', 'check'].includes(e.stage) && e.announce_date && { kind: 'announce', id: e.id, day: e.announce_date, title: e.benefit || e.title, link: '#/event/' + e.id, url: e.announce_url || e.link }]).filter(Boolean), ...agenda].sort((a, b) => a.day.localeCompare(b.day));
  const [y, m] = m0.split('-').map(Number), first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(), n = new Date(Date.UTC(y, m, 0)).getUTCDate(), step = k => new Date(Date.UTC(y, m - 1 + k, 1)).toISOString().slice(0, 7), inM = items.filter(x => x.day.startsWith(m0)), soon = inM.filter(x => x.day >= t); let pick = '';
  const draw = () => { const list = pick ? inM.filter(x => x.day === pick) : m0 === t.slice(0, 7) ? soon : inM;
    root.innerHTML = `<div class="mh"><button data-m="-1" aria-label="지난달">‹</button><b>${y}년 ${m}월</b><button data-m="1" aria-label="다음 달">›</button></div>
      <div class="cal bx">${[...'일월화수목금토'].map(x => `<span>${x}</span>`).join('')}${'<i></i>'.repeat(first)}${Array.from({ length: n }, (_, i) => { const d = `${m0}-${String(i + 1).padStart(2, '0')}`, l = inM.filter(x => x.day === d), ks = [...new Set(l.map(x => x.kind === 'deadline' ? 'd' : x.kind === 'announce' ? 'a' : 'c'))]; return `<button data-day="${d}" class="${d === t ? 'now' : ''}" ${l.length ? `aria-pressed="${pick === d}"` : 'disabled'} aria-label="${i + 1}일 ${l.length ? `${l.length}개` : '없음'}"><span>${i + 1}</span>${l.length ? `<em class="num">${l.length}</em><u>${ks.map(k => `<s class="k-${k}"></s>`).join('')}</u>` : ''}</button>`; }).join('')}</div>
      <p class="key"><span><i class="k-d"></i>마감</span><span><i class="k-a"></i>발표</span><span><i class="k-c"></i>기한·챙길 것</span></p>
      <div class="sec-h" style="margin-top:18px"><h2 style="font-size:1.05rem;font-weight:800">${pick ? md(pick) : m0 === t.slice(0, 7) ? '남은 일정' : `${m}월 일정`}</h2>${soon.length ? '<button class="link-btn" id="cal">휴대폰 달력에 넣기</button>' : ''}</div>${list.length ? agendaList(list, t) : '<p class="dim">이달에는 남은 일정이 없어요.</p>'}`;
    root.querySelectorAll('[data-m]').forEach(b => b.onclick = () => go(step(+b.dataset.m))); root.querySelectorAll('[data-day]').forEach(b => b.onclick = () => { pick = pick === b.dataset.day ? '' : b.dataset.day; const s = scrollY; draw(); scrollTo(0, s); });
    root.querySelector('#cal')?.addEventListener('click', () => calSheet((pick ? list : soon).filter(x => x.day >= t).map(toCal))); };
  draw();
}
