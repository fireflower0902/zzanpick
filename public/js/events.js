// 이벤트: 찾기 · 상세 · 응모 · 제보
import { $view, state, api, esc, safeUrl, won, md, dday, ago, toast, openSheet, closeSheet, onSubmit, act, requireLogin, reportSheet, skeleton, empty, store, setQuery, todayKST, loadMe, diffDays, pageTabs, buzz } from './core.js';
import { BM, prizeIcon } from './icons.js';
import { mascot } from './char.js';
import { calSheet } from './cal.js';
import { ig, prizeTile, taskIcon } from './ui-icons.js';

let META; export const meta = async () => META ||= await api('/events/meta');
const labelOf = (list, k) => list.find(x => x.key === k)?.label || k;
export const secText = s => s == null ? null : s < 60 ? `${s}초` : `${Math.round(s / 60)}분`;
export const STAGE = { todo: '관심', waiting: '응모함', check: '결과 확인', won: '당첨', done: '낙첨', missed: '놓침' };

export function eventRow(e, today, { pick = false, picked = false, when = 'deadline' } = {}) {
  const dd = when === 'announce' && e.announce_date ? { label: `발표 ${md(e.announce_date)}`, cls: e.announce_date <= today ? 'soon' : '' } : dday(e.deadline, today);
  const people = e.method === '전원' ? '모두 증정' : e.winners ? `${e.winners.toLocaleString()}명` : '';
  const P = META.platforms;
  return `<article class="ev ${e.stage && !['todo'].includes(e.stage) ? 'did' : ''}" data-ev="${e.id}">
    ${pick ? `<label class="check"><input type="checkbox" data-pick="${e.id}" ${picked ? 'checked' : ''} aria-label="${esc(e.title)} 고르기"><span></span></label>` : ''}
    <a class="ev-a" href="#/event/${e.id}">
      ${prizeTile(e.prizes?.[0])}<span class="ev-b"><span class="ev-top"><b class="dd ${dd.cls}">${dd.label}</b><span>${labelOf(P, e.platform)}${e.host ? ` · ${esc(e.host)}` : ''}</span>${e.review === 'pending' ? '<em>확인 중</em>' : ''}${e.stage && e.stage !== 'todo' ? `<em class="st-${e.stage}">${e.stage === 'waiting' ? '응모했어요' : STAGE[e.stage]}</em>` : ''}</span>
      <span class="ev-p">${esc(e.benefit || e.title)}${people ? ` <i>${e.method === '선착순' ? '선착순 ' : ''}${people}</i>` : ''}</span>
      ${e.benefit ? `<span class="ev-t">${esc(e.title)}</span>` : ''}
      <span class="ev-m">${e.sec != null ? `<span class="tm">${ig('fast', 16)}${e.time_measured ? '' : '약 '}${secText(e.sec)}</span>` : ''}${e.actions.map(a => `<span class="${a === '구매 조건' ? 'buy' : ''}">${taskIcon(a, 16)}${a}</span>`).join('')}${when === 'deadline' && e.announce_date ? `<span class="q">${ig('won', 16)}발표 ${md(e.announce_date)}</span>` : ''}</span>
      ${e.my_memo ? `<span class="ev-memo">${esc(e.my_memo)}</span>` : ''}</span>
    </a>
    ${pick ? '' : `<button class="bm ${e.my_status ? 'on' : ''}" data-bm="${e.id}" aria-label="${e.my_status ? '상태 바꾸기' : '응모함에 담기'}">${BM}</button>`}
  </article>`;
}

/** 목록 어디서나 같은 동작: 처음 누르면 관심에 담고, 담긴 것을 누르면 상태를 고른다 */
export function bindRows(root, items, reload) {
  root.querySelectorAll('[data-bm]').forEach(b => b.onclick = act(async () => {
    if (!requireLogin()) return;
    const e = items.find(x => x.id === +b.dataset.bm);
    if (e.my_status) return statusSheet(e, reload);
    await api(`/events/${e.id}/entry`, { body: { status: 'saved' } }); e.my_status = 'saved'; e.stage = 'todo'; b.classList.add('on'); b.setAttribute('aria-label', '상태 바꾸기');
    toast('응모함에 담았어요', { label: '응모했어요', run: () => setEntered(e, reload) });
  }));
}
export function statusSheet(e, done) {
  const O = [['saved', '관심', '아직 응모하지 않았어요'], ['entered', '응모했어요', '발표가 날 때까지 기다려요'], ['won', '당첨됐어요', '받은 것을 장부에 적어요'], ['lost', '떨어졌어요', '끝난 것으로 옮겨요']];
  openSheet(`<h3>어디까지 하셨어요?</h3><p class="lead">${esc(e.title)}</p><div class="pick-list">${O.map(([k, l, s]) => `<button data-s="${k}" aria-pressed="${e.my_status === k}"><i class="s-${k}"></i><span><b>${l}</b><small>${s}</small></span></button>`).join('')}</div>
    ${e.my_status ? '<button class="btn ghost wide" data-s="">응모함에서 빼기</button>' : ''}`, el => el.querySelectorAll('[data-s]').forEach(b => b.onclick = act(async () => {
    const s = b.dataset.s;
    if (s === 'entered') return setEntered(e, done);
    if (s === 'won') return wonSheet(e, done);
    const before = e.my_status;
    if (!s && e.my_memo && !confirm('적어 둔 메모도 함께 지워져요. 뺄까요?')) return;
    await api(`/events/${e.id}/entry`, { body: { status: s || null } }); closeSheet();
    toast(s ? '상태를 바꿨어요' : '응모함에서 뺐어요', before && !(before === 'won' || (!s && e.my_memo)) ? { label: '되돌리기', run: act(async () => { await api(`/events/${e.id}/entry`, { body: { status: before } }); done?.(); }) } : null); done?.();
  })));
}
export const setEntered = act(async (e, done) => {
  const r = await api(`/events/${e.id}/entry`, { body: { status: 'entered' } });
  closeSheet(); buzz(); done?.();
  const nx = location.hash === '#/event/' + e.id ? await nextOf(e.id) : null;
  if (!r.ask_remind && !nx) return toast('응모했어요로 옮겼어요');
  openSheet(`<h3>응모했어요로 옮겼어요</h3>${r.ask_remind ? `<label class="tg wide"><input type="checkbox" id="rm"><span></span>발표일에 알림 받기<small>당첨자 발표가 ${md(e.announce_date)}이에요</small></label>` : ''}
    ${nx ? `<h4 class="nx-h">이어서 응모할 것${nx.left > 1 ? ` <small>${nx.left}개 남음</small>` : ''}</h4><a class="nx" href="#/event/${nx.e.id}">${prizeIcon(nx.e.prizes?.[0])}<span><b>${esc(nx.e.benefit || nx.e.title)}</b><small>${[dday(nx.e.deadline, nx.today).label, nx.e.sec != null && `약 ${secText(nx.e.sec)}`, ...nx.e.actions.slice(0, 2)].filter(Boolean).join(' · ')}</small></span></a>` : ''}
    <div class="sheet-f"><button class="btn ghost" data-close>${nx ? '여기까지 할래요' : '닫기'}</button>${nx ? `<a class="btn" href="#/event/${nx.e.id}">다음 응모 보기</a>` : ''}</div>`, el => el.querySelector('#rm')?.addEventListener('change', act(async ev => {
      const cur = new Set((e.my_remind || '').split(',').filter(Boolean)); ev.target.checked ? cur.add('announce') : cur.delete('announce');
      await api(`/events/${e.id}/entry`, { body: { remind: [...cur].join(',') } }); toast(ev.target.checked ? `${md(e.announce_date)}에 알려 드릴게요` : '알림을 껐어요'); })), done);
});
// 마지막으로 본 목록의 조건과 순서를 지켜 다음 것을 고른다
let trail = { params: {}, ids: [] };
async function nextOf(id) {
  try { const d = await api(setQuery('/events', { ...trail.params, page: '', hide: 'entered' })), l = d.items.filter(x => x.id !== id && (!x.my_status || x.stage === 'todo')); if (!l.length) return null;
    const after = trail.ids.slice(trail.ids.indexOf(id) + 1); return { e: after.map(i => l.find(x => x.id === i)).find(Boolean) || l[0], left: Math.max(l.length, d.total - (d.items.length - l.length)), today: d.today }; } catch { return null; }
}
export function wonSheet(e, done) {
  openSheet(`<div class="cheer">${mascot('win', 130)}<h3>당첨 축하해요!</h3><p class="lead">무엇을 받으셨어요?</p></div><form class="form">
      <label>받은 것 <input name="prize_name" maxlength="40" value="${esc(e.prize_name || e.benefit || '')}" placeholder="예: 아메리카노 기프티콘"></label>
      <label>얼마짜리인가요? <span class="hint">모르면 비워 두세요. 적으면 내 장부에 더해져요</span><input name="prize_value" type="number" min="0" max="100000000" inputmode="numeric" placeholder="원" value="${e.prize_value ?? ''}"></label>
      <label class="line"><input type="checkbox" name="received" ${e.received ? 'checked' : ''}> 이미 받았어요</label>
      <div class="col2"><label id="cb">받는 기한 <input name="claim_by" type="date" value="${e.claim_by || ''}"></label><label>쓰는 기한 <input name="use_by" type="date" value="${e.use_by || ''}"></label></div>
      <p class="hint" style="margin:-6px 0 0;font-size:.84rem">적어 두면 일주일 전, 하루 전, 당일에 알려 드려요. 모르면 비워 두세요.</p>
      <button class="btn">당첨으로 저장</button>
      <p class="notice">경품이 5만원을 넘으면 주최 측이 제세공과금 22%를 안내할 수 있어요. 주민등록번호를 문자나 메신저로 달라고 하면 먼저 주최 측 공식 연락처로 확인하세요.</p></form>`,
  el => onSubmit(el.querySelector('form'), async f => {
    await api(`/events/${e.id}/entry`, { body: { status: 'won', prize_name: f.prize_name.value, prize_value: f.prize_value.value, received: f.received.checked, claim_by: f.claim_by.value, use_by: f.use_by.value } });
    closeSheet(); toast('장부에 적었어요', { label: '장부 보기', run: () => location.hash = '#/ledger' }); done?.();
  }));
}

// ── 찾기 ──
const KEYS = ['q', 'platform', 'not_platform', 'action', 'not_action', 'prize', 'time', 'method', 'winners', 'nobuy', 'nosns', 'due', 'announce', 'fresh'];
const DUE = { today: '오늘 마감', soon: '3일 안에 마감', week: '일주일 안에 마감' };
// 한 번에 켜는 조건. "SNS 없이", "금방 되는 것"을 앞에 둔다
const QUICK = [['오늘 마감', 'due', 'today', 'due'], ['1분 안에', 'time', '30,60', 'fast'], ['SNS 없이', 'nosns', '1', 'nosns'], ['구매 없이', 'nobuy', '1', 'nobuy'], ['100명 이상', 'winners', '100', 'people'], ['오늘 올라온 것', 'fresh', '1', 'fresh']];
const listOf = v => (v || '').split(',').filter(Boolean);
function activeChips(f, M) {
  const out = [];
  const each = (k, fn) => listOf(f[k]).forEach(v => out.push({ k, v, label: fn(v) }));
  if (f.q) out.push({ k: 'q', label: `“${f.q}”` });
  each('platform', v => labelOf(M.platforms, v)); each('not_platform', v => labelOf(M.platforms, v) + ' 빼고');
  each('action', v => v); each('not_action', v => v + ' 빼고'); each('time', v => labelOf(M.times, v)); each('prize', v => labelOf(M.prizes, v)); each('method', v => labelOf(M.methods, v));
  if (f.winners) out.push({ k: 'winners', label: `${f.winners}명 이상` });
  if (f.nobuy) out.push({ k: 'nobuy', label: '구매 조건 없음' });
  if (f.nosns) out.push({ k: 'nosns', label: 'SNS 계정 필요 없음' });
  if (f.due) out.push({ k: 'due', label: DUE[f.due] || '마감 임박' });
  if (f.announce) out.push({ k: 'announce', label: f.announce === 'today' ? '오늘 발표' : `${md(f.announce)} 발표` });
  if (f.fresh) out.push({ k: 'fresh', label: '오늘 올라온 것' });
  return out;
}

export const eventTabs = (on, n) => pageTabs('응모', [['#/events', '응모 찾기', on === 'find'], ['#/box', '내 응모함', on === 'box', n]]);
export async function viewEvents(q) {
  const M = await meta();
  const f = Object.fromEntries(KEYS.map(k => [k, q.get(k) || '']));
  const sort = q.get('sort') || 'pick';
  const hide = store.get('hide_done', false) ? 'entered' : '';
  const go = patch => { const h = setQuery('#/events', { ...f, sort: sort === 'pick' ? '' : sort, ...patch }); if (h === location.hash) viewEvents(new URLSearchParams(h.split('?')[1])); else location.hash = h; };
  const all = activeChips(f, M), n = all.filter(c => c.k !== 'q').length, on = QUICK.map(([, k, v]) => f[k] === v);
  const chips = all.filter(c => c.k !== 'q' && !QUICK.some(([, k], i) => on[i] && k === c.k)); // 빠른 조건으로 켠 것은 아래에 또 적지 않는다
  const kinds = listOf(f.prize);
  $view.innerHTML = `${eventTabs('find')}
    <form class="find" id="find" role="search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>
      <input name="q" value="${esc(f.q)}" placeholder="브랜드·경품·주최 검색" aria-label="브랜드, 경품, 주최 이름으로 검색" enterkeyhint="search" autocomplete="off">${f.q ? '<button type="button" class="qx" id="qx" aria-label="검색어 지우기">×</button>' : ''}<button class="btn sm">찾기</button></form>
    <div class="kinds" role="group" aria-label="받는 것으로 고르기">${M.prizes.map(p => `<button data-kind="${p.key}" aria-pressed="${kinds.includes(p.key)}">${prizeIcon(p.key, 40)}${esc(p.label)}</button>`).join('')}</div>
    <div class="chips" id="qk" role="group" aria-label="자주 쓰는 조건">${QUICK.map(([l, , , pic], i) => `<button class="chip ${on[i] ? 'on' : ''}" data-qk="${i}" aria-pressed="${on[i]}">${ig(pic)}${l}</button>`).join('')}</div>
    <div class="bar-f"><button class="fbtn ${n ? 'on' : ''}" id="openF"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M7 12h10M10 17h4"/></svg>필터${n ? ` ${n}` : ''}</button>
      <label class="sel"><span class="vh">정렬</span><select id="sort">${M.sorts.map(s => `<option value="${s.key}" ${s.key === sort ? 'selected' : ''}>${s.label}</option>`).join('')}</select></label>
      <label class="tg"><input type="checkbox" id="hide" ${hide ? 'checked' : ''}><span></span>응모한 것 숨기기</label></div>
    ${chips.length ? `<div class="chips act">${chips.map((c, i) => `<button class="chip x" data-x="${i}" aria-label="${esc(c.label)} 조건 빼기">${esc(c.label)}<b>×</b></button>`).join('')}<button class="link-btn" id="clr">모두 지우기</button></div>` : ''}${n && state.me ? '<button class="link-btn" id="saveF" style="padding-left:0">이 조건을 내 필터로 저장</button>' : ''}
    <div id="list">${skeleton(5)}</div>`;
  const params = { ...f, sort, hide };
  $view.querySelector('#find').onsubmit = act(async e => {
    e.preventDefault(); const text = e.target.q.value.trim(); if (!text) return f.q ? go({ q: '' }) : null;
    const r = await api('/events/phrase?q=' + encodeURIComponent(text));
    if (!r.understood) return go({ q: text }); // 조건으로 못 알아들으면 그대로 이름 검색
    const { sort: s, ...rest } = r.filter;
    location.hash = setQuery('#/events', { ...rest, sort: s && s !== 'pick' ? s : '' });
    if (Object.keys(rest).some(k => k !== 'q') || (s && s !== 'pick')) toast('말을 조건으로 바꿨어요. 아래에서 빼거나 더할 수 있어요');
  });
  $view.querySelector('#qx')?.addEventListener('click', () => go({ q: '' }));
  if (q.get('find')) $view.querySelector('#find input').focus();
  $view.querySelectorAll('[data-kind]').forEach(b => b.onclick = () => { const k = b.dataset.kind; go({ prize: (kinds.includes(k) ? kinds.filter(x => x !== k) : [...kinds, k]).join(',') }); });
  $view.querySelectorAll('[data-qk]').forEach(b => b.onclick = () => { const [, k, v] = QUICK[b.dataset.qk]; go({ [k]: f[k] === v ? '' : v }); });
  $view.querySelector('#sort').onchange = e => go({ sort: e.target.value === 'pick' ? '' : e.target.value });
  $view.querySelector('#hide').onchange = e => { if (e.target.checked && !requireLogin()) { e.target.checked = false; return; } store.set('hide_done', e.target.checked); viewEvents(q); };
  $view.querySelector('#openF').onclick = () => filterSheet({ ...f }, M, hide, nf => go(nf));
  $view.querySelectorAll('[data-x]').forEach(b => b.onclick = () => { const c = chips[b.dataset.x]; go({ [c.k]: c.v ? listOf(f[c.k]).filter(v => v !== c.v).join(',') : '' }); });
  $view.querySelector('#clr')?.addEventListener('click', () => go(Object.fromEntries(KEYS.map(k => [k, '']))));
  $view.querySelector('#saveF')?.addEventListener('click', () => openSheet(`<h3>내 필터로 저장</h3><p class="lead">${all.map(c => esc(c.label)).join(' · ')}</p><form class="form"><label>이름 <input name="name" maxlength="20" required autofocus value="${esc(all.filter(c => c.k !== 'q').slice(0, 2).map(c => c.label).join(' ').slice(0, 20))}"></label><button class="btn">저장</button></form>`,
    el => onSubmit(el.querySelector('form'), async x => { await api('/me/filters', { body: { name: x.name.value, query: setQuery('', { ...f, sort }).slice(1) } }); closeSheet(); toast('저장했어요'); viewEvents(q); })));
  if (state.me) api('/me/filters').then(({ items }) => { const box = $view.querySelector('#qk'); if (box) box.insertAdjacentHTML('afterbegin', items.map(x => `<a class="chip mine" href="#/events?${esc(x.query)}">${esc(x.name)}</a>`).join('')); }).catch(() => {});

  const list = $view.querySelector('#list'); let items = [], page = 1;
  const load = async () => {
    const d = await api(setQuery('/events', { ...params, page }));
    if (!list.isConnected) return;
    items = page === 1 ? d.items : [...items, ...d.items]; trail = { params: { ...f, sort }, ids: items.map(e => e.id) };
    const hidden = d.hidden_done ? `<button class="link-btn" id="showDone">응모한 ${d.hidden_done}개 보기</button>` : '';
    // 찾은 말을 그대로 "기다리는 단어"로: 새 이벤트가 올라오면 알림함에 넣는다
    const kw = f.q.slice(0, 20).trim(), onKw = !!state.me?.keywords.includes(kw);
    const bell = kw ? `<button class="kwb ${onKw ? 'on' : ''}" id="kwb" aria-pressed="${onKw}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15zM10 21h4"/></svg>${onKw ? `‘${esc(kw)}’ 알림 받는 중` : `‘${esc(kw)}’ 새 이벤트 알림 받기`}</button>` : '';
    list.innerHTML = items.length ? `<p class="count"><b class="num">${d.total}</b>개 ${hidden || '<button class="link-btn" id="rep2">이벤트 제보</button>'}</p>${bell}<div class="card evs">${items.map(e => eventRow(e, d.today, { when: f.announce ? 'announce' : 'deadline' })).join('')}</div>${d.has_more ? '<button class="btn ghost wide" id="more">더 보기</button>' : ''}`
      : d.hidden_done ? empty('남은 이벤트가 없어요', '이 조건에 맞는 건 모두 응모하셨어요.', '<button class="btn ghost" id="showDone">응모한 것도 보기</button>', 'win')
      : kw ? empty(`‘${esc(kw)}’ 이벤트가 지금은 없어요`, n ? '함께 켠 조건을 빼면 나올 수도 있어요.' : '알림을 켜 두면 새로 올라올 때 알려 드려요.', `${bell}<button class="btn ghost" id="clr2">전체 이벤트 보기</button>`)
      : all.length ? empty('조건에 맞는 이벤트가 없어요', '조건을 하나 빼면 더 나올 수 있어요.', '<button class="btn ghost" id="clr2">조건 모두 지우기</button>')
      : empty('올라온 이벤트가 아직 없어요', '원본 페이지를 확인한 이벤트만 올려요. 아는 이벤트가 있다면 알려 주세요.', '<button class="btn" id="rep2">이벤트 제보</button>');
    bindRows(list, items, () => { page = 1; load(); });
    list.querySelector('#kwb')?.addEventListener('click', act(async () => {
      if (!requireLogin()) return;
      await (onKw ? api('/me/keywords/' + encodeURIComponent(kw), { method: 'DELETE' }) : api('/me/keywords', { body: { keyword: kw } })); await loadMe();
      toast(onKw ? '알림을 껐어요' : `‘${kw}’ 이벤트가 새로 올라오면 알려 드릴게요`, onKw ? null : { label: '단어 관리', run: () => location.hash = '#/settings/keyword' }); page = 1; load(); }));
    list.querySelector('#more')?.addEventListener('click', () => { page++; load(); });
    list.querySelector('#showDone')?.addEventListener('click', () => { store.set('hide_done', false); viewEvents(q); });
    list.querySelector('#clr2')?.addEventListener('click', () => go(Object.fromEntries(KEYS.map(k => [k, '']))));
    list.querySelector('#rep2')?.addEventListener('click', () => requireLogin() && reportEventSheet());
  };
  await load();
}

function filterSheet(f, M, hide, apply) {
  let facets = {}, req = 0;
  const toggle = (k, v) => { const s = new Set(listOf(f[k])); s.has(v) ? s.delete(v) : s.add(v); f[k] = [...s].join(','); };
  // 어디서·무엇을 하나: 한 번 누르면 이것만, 두 번 누르면 빼고
  const tri = (k, v) => { const nk = 'not_' + k; if (listOf(f[k]).includes(v)) { toggle(k, v); toggle(nk, v); } else if (listOf(f[nk]).includes(v)) toggle(nk, v); else toggle(k, v); };
  const opt = (k, v, label, c) => { const on = listOf(f[k]).includes(v), no = listOf(f['not_' + k]).includes(v);
    return `<button class="opt ${no ? 'no' : ''} ${c === 0 && !on && !no ? 'zero' : ''}" data-k="${k}" data-v="${esc(v)}" aria-pressed="${on || no}" ${no ? `aria-label="${esc(label)} 빼고"` : ''}>${esc(label)}${c != null ? `<i class="num">${c}</i>` : ''}</button>`; };
  const one = (k, list) => list.map(([v, l]) => `<button class="opt" data-one="${k}" data-v="${v}" aria-pressed="${f[k] === v}">${l}</button>`).join('');
  const group = (t, inner, hint = '') => `<fieldset class="fg"><legend>${t}${hint ? ` <small>${hint}</small>` : ''}</legend><div class="opts">${inner}</div></fieldset>`;
  const many = (k, list, dim = k) => list.map(x => opt(k, x.key, x.label, facets[dim] ? facets[dim][x.key] || 0 : null)).join('');
  openSheet('<div id="fs"></div>', el => {
    const root = el.querySelector('#fs');
    const draw = () => {
      const top = el.scrollTop, foc = document.activeElement?.dataset;
      root.innerHTML = `<div class="sheet-h"><h3>필터</h3><button class="link-btn" id="fr">모두 지우기</button></div>
        ${group('자주 쓰는 조건', one('nobuy', [['1', '구매 조건 없음']]) + one('nosns', [['1', 'SNS 계정 필요 없음']]) + one('fresh', [['1', '오늘 올라온 것']]))}
        ${group('걸리는 시간', many('time', M.times))}
        ${group('받는 것', many('prize', M.prizes))}
        ${group('해야 하는 일', many('action', M.actions), '두 번 누르면 빼고 찾아요')}
        ${group('참여하는 곳', many('platform', M.platforms), '두 번 누르면 빼고 찾아요')}
        ${group('뽑는 방식', many('method', M.methods))}
        ${group('뽑는 인원', one('winners', [['10', '10명 이상'], ['50', '50명 이상'], ['100', '100명 이상'], ['500', '500명 이상']]))}
        ${group('마감', one('due', Object.entries(DUE)))}
        <div class="sheet-f stick"><button class="btn wide" id="fa">${root.dataset.n != null ? `${root.dataset.n}개 보기` : '보기'}</button></div>`;
      el.scrollTop = top;
      if (foc?.v) root.querySelector(`[data-v="${CSS.escape(foc.v)}"]${foc.k ? `[data-k="${foc.k}"]` : `[data-one="${foc.one}"]`}`)?.focus({ preventScroll: true });
      root.querySelectorAll('[data-k]').forEach(b => b.onclick = () => { ['platform', 'action'].includes(b.dataset.k) ? tri(b.dataset.k, b.dataset.v) : toggle(b.dataset.k, b.dataset.v); draw(); count(); });
      root.querySelectorAll('[data-one]').forEach(b => b.onclick = () => { f[b.dataset.one] = f[b.dataset.one] === b.dataset.v ? '' : b.dataset.v; draw(); count(); });
      root.querySelector('#fr').onclick = () => { for (const k of KEYS) if (k !== 'q') f[k] = ''; draw(); count(); };
      root.querySelector('#fa').onclick = () => { closeSheet(); apply(f); };
    };
    const count = act(async () => { const my = ++req; const d = await api(setQuery('/events', { ...f, hide })); if (my !== req || !root.isConnected) return; facets = d.facets; root.dataset.n = d.total; draw(); });
    draw(); count();
  });
}

// ── 상세 ──
let trip = null; // 원본에 다녀오는 중: { id, at, visit, e, reload }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') back(); });
window.addEventListener('focus', () => back());
function back() {
  if (!trip || !trip.left || Date.now() - trip.at < 3000) return;
  const t = trip; trip = null; if (t.e.my_status && t.e.my_status !== 'saved') return;
  const sec = Math.round((Date.now() - t.at) / 1000);
  openSheet(`<h3>응모하셨어요?</h3><p class="lead">${esc(t.e.title)}</p>
    <div class="sheet-f"><button class="btn ghost" data-close>아직이요</button><button class="btn" id="did">응모했어요</button></div>`, el => el.querySelector('#did').onclick = act(async () => {
    if (t.visit) api(`/visits/${t.visit}/done`, { body: { sec } }).catch(() => {});
    await setEntered(t.e, t.reload);
  }));
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && trip) trip.left = true; });
window.addEventListener('blur', () => { if (trip) trip.left = true; });

export async function viewEvent(id) {
  $view.innerHTML = skeleton(4);
  const M = await meta();
  const { event: e, similar, today, my_fix } = await api('/events/' + id);
  const reload = () => { if (location.hash === '#/event/' + id) viewEvent(id); };
  const over = e.removed || (e.deadline && e.deadline < today);
  const dd = dday(e.deadline, today); const remind = new Set((e.my_remind || '').split(',').filter(Boolean));
  const phrases = store.get('phrases', []);
  const facts = [
    ['받는 것', e.benefit ? esc(e.benefit) : '원본에서 확인하세요'],
    ['뽑는 인원', e.method === '전원' ? '참여하면 모두' : e.winners ? `${e.winners.toLocaleString()}명${e.method === '선착순' ? ' (선착순)' : ''}` : e.method === '선착순' ? '선착순, 인원은 안 밝힘' : '안 밝힘'],
    ['마감', e.deadline ? `${md(e.deadline)}${over ? '' : ` · ${diffDays(e.deadline, today) ? `${diffDays(e.deadline, today)}일 남음` : '오늘까지'}`}` : '안 밝힘'],
    ['발표', e.announce_date ? `${md(e.announce_date)}${e.announce_url ? ` · <a class="lk" href="${safeUrl(e.announce_url)}" target="_blank" rel="noopener">발표 페이지</a>` : ''}` : '안 밝힘'],
    ['걸리는 시간', e.sec == null ? '아직 몰라요' : e.time_measured ? `${secText(e.sec)} 안에 <small>${e.time_samples}명 중 4분의 3이 끝낸 시간</small>` : `약 ${secText(e.sec)} <small>할 일을 보고 어림한 시간</small>`],
  ];
  if (e.source === 'openlist') facts.push(['찾은 곳', '<a class="lk" href="https://maldives7700-commits.github.io/" target="_blank" rel="noopener">공공기관 경품 이벤트 모음</a>']); // 이 목록은 출처 링크를 남기는 조건으로 쓸 수 있다
  if (e.video_title) facts.push(['영상 제목', `<a class="lk" href="${safeUrl(e.link)}" target="_blank" rel="noopener">${esc(e.video_title)}</a> <small>YouTube</small>`]); // 유튜브에서 받은 제목은 고치지 않고 보여 준다
  const P = e.score.parts, name = e.benefit || e.title, dates = [e.deadline && !over && { id: `deadline-${id}-${e.deadline}`, day: e.deadline, title: `[응모 마감] ${name}`, note: e.title, url: e.link, early: true }, e.announce_date && e.announce_date >= today && { id: `announce-${id}-${e.announce_date}`, day: e.announce_date, title: `[당첨 발표] ${name}`, note: e.title, url: e.announce_url || e.link }].filter(Boolean);
  $view.innerHTML = `<div class="ed-h pz-${e.prizes?.[0] || 'gift'}"><a href="#/events" class="back" id="back">‹ 응모</a>
    ${prizeIcon(e.prizes?.[0], 60)}<span class="ev-top"><b class="dd ${dd.cls}">${e.removed ? '내려간 이벤트' : dd.label}</b><span>${labelOf(M.platforms, e.platform)}${e.host ? ` · ${esc(e.host)}` : ''}</span></span>
      ${e.benefit ? `<p class="win">${esc(e.benefit)}</p>` : ''}<h1>${esc(e.title)}</h1>${e.summary ? `<p>${esc(e.summary)}</p>` : ''}
      ${e.review === 'pending' ? '<p class="box-n">제보해 주신 이벤트예요. 원본을 확인하는 동안에는 나에게만 보여요.</p>' : ''}</div>
    <dl class="facts">${facts.map(([k, v]) => `<div><dt>${ig({ '받는 것': 'hands', '뽑는 인원': 'people', '마감': 'due', '발표': 'won', '걸리는 시간': 'fast' }[k] || 'word', 20)}${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
    <section class="sec"><h2>해야 하는 일</h2>${e.actions.length ? `<ol class="todo">${e.actions.map(a => `<li class="${a === '구매 조건' ? 'buy' : ''}">${taskIcon(a, 24)}${a}</li>`).join('')}</ol>` : '<p class="dim">참여 방법은 원본에서 확인하세요.</p>'}
      ${e.actions_guessed && e.actions.length ? '<p class="dim">제목을 보고 짐작한 내용이에요. 원본과 다를 수 있어요.</p>' : ''}
      ${phrases.length && e.actions.some(a => ['댓글', '친구 태그', '공유'].includes(a)) ? `<div class="phr"><span>자주 쓰는 문구</span>${phrases.map((p, i) => `<button class="chip" data-ph="${i}">${esc(p.slice(0, 22))}</button>`).join('')}</div>` : ''}</section>
    ${state.me && e.review === 'approved' ? `<section class="sec"><h2>내 기록</h2><div>
      <div class="my-st"><span>${e.stage ? `<b>${e.stage === 'waiting' ? '응모했어요' : STAGE[e.stage]}</b>` : '아직 담지 않았어요'}</span><button class="btn ghost sm" id="st">${e.my_status ? '상태 바꾸기' : '응모함에 담기'}</button></div>
      ${e.deadline && !over && (!e.my_status || e.my_status === 'saved') ? `<label class="tg wide"><input type="checkbox" data-rm="deadline" ${remind.has('deadline') ? 'checked' : ''}><span></span>마감 하루 전과 당일에 알림</label>` : ''}
      ${e.announce_date && e.announce_date >= today && !['won', 'lost'].includes(e.my_status) ? `<label class="tg wide"><input type="checkbox" data-rm="announce" ${remind.has('announce') ? 'checked' : ''}><span></span>발표일에 알림 <small>응모했어요로 바꾸면 켜져요</small></label>` : ''}
      <form id="memo" class="memo"><input name="memo" maxlength="200" placeholder="나만 보는 메모 (예: 부계정으로 응모)" value="${esc(e.my_memo || '')}" aria-label="메모"><button class="btn ghost sm">저장</button></form></div></section>` : ''}
    <details class="why"><summary>짠픽 추천 점수 <b class="num">${e.score.total}</b></summary><div>${[['시간이 적게 들어요', P.time, 40], ['많이 뽑아요', P.win, 30], ['가입·구매 부담이 없어요', P.burden, 20], ['정보가 충분해요', P.info, 10]].map(([l, v, m]) => `<p><span>${l}</span><span class="num">${v} / ${m}</span></p>`).join('')}<p class="dim">당첨 확률이 아니에요. 광고비를 받아도 점수에 넣지 않아요.</p></div></details>
    <p class="meta-l">${e.today_visits >= 3 ? `오늘 ${e.today_visits}명이 보러 갔어요 · ` : ''}${e.reviewed_at ? `${e.auto ? '원본에서 자동으로 확인' : '원본 확인'} ${ago(e.reviewed_at)}` : ''}${e.reporter ? ` · 제보 ${esc(e.reporter)}` : ''}</p>
    ${e.review === 'approved' ? `<div class="two"><button class="link-btn" id="fix">내용이 달라요</button><button class="link-btn" id="rep">신고</button><button class="link-btn" id="shr">공유</button>${dates.length ? '<button class="link-btn" id="cal">휴대폰 달력에 넣기</button>' : ''}</div>` : ''}
    ${e.video_title ? '<p class="meta-l">유튜브 영상 설명에서 확인한 이벤트예요. <a class="lk" href="https://www.youtube.com/t/terms" target="_blank" rel="noopener">YouTube 서비스 약관</a> · <a class="lk" href="https://policies.google.com/privacy" target="_blank" rel="noopener">Google 개인정보처리방침</a></p>' : ''}
    ${similar.length ? `<section class="sec"><h2>비슷한 이벤트</h2><div class="card evs" id="sim">${similar.map(x => eventRow(x, today)).join('')}</div></section>` : ''}
    <div class="cta"><button class="bm big ${e.my_status ? 'on' : ''}" id="st2" aria-label="${e.my_status ? '상태 바꾸기' : '응모함에 담기'}">${BM}</button>
      ${over ? `<span class="btn off">${e.removed ? '지금은 볼 수 없어요' : '마감됐어요'}</span>` : `<a class="btn" id="go" href="${safeUrl(e.link)}" target="_blank" rel="noopener">${e.my_status && e.my_status !== 'saved' ? '원본 다시 보기' : '원본에서 응모하기'}</a>`}</div>`;
  $view.querySelector('#back').onclick = ev => { if (history.length > 1) { ev.preventDefault(); history.back(); } };
  const st = act(async () => { if (!requireLogin()) return; if (e.my_status) return statusSheet(e, reload); await api(`/events/${id}/entry`, { body: { status: 'saved' } }); toast('응모함에 담았어요'); reload(); });
  $view.querySelector('#st')?.addEventListener('click', st); $view.querySelector('#st2').onclick = st;
  $view.querySelector('#go')?.addEventListener('click', () => { const t = trip = { e, at: Date.now(), left: false, visit: null, reload }; if (state.token && e.review === 'approved') api(`/events/${id}/visit`, { method: 'POST' }).then(r => { t.visit = r.visit; }).catch(() => {}); if (!state.token) trip = null; });
  $view.querySelectorAll('[data-rm]').forEach(c => c.onchange = act(async () => { c.checked ? remind.add(c.dataset.rm) : remind.delete(c.dataset.rm); await api(`/events/${id}/entry`, { body: { remind: [...remind].join(',') } }); toast(c.checked ? '알림함에 넣어 드릴게요' : '알림을 껐어요'); if (!e.my_status) reload(); }));
  const memo = $view.querySelector('#memo'); if (memo) onSubmit(memo, async m => { await api(`/events/${id}/entry`, { body: { memo: m.memo.value } }); toast('메모를 저장했어요'); if (!e.my_status) reload(); });
  $view.querySelectorAll('[data-ph]').forEach(b => b.onclick = act(async () => { await navigator.clipboard.writeText(phrases[b.dataset.ph]); toast('복사했어요. 원본에서 붙여넣으세요'); }));
  $view.querySelector('#cal')?.addEventListener('click', () => calSheet(dates));
  $view.querySelector('#fix')?.addEventListener('click', () => requireLogin() && fixSheet(e, M, my_fix));
  $view.querySelector('#rep')?.addEventListener('click', () => requireLogin() && reportSheet('event', e.id));
  $view.querySelector('#shr')?.addEventListener('click', act(async () => { const url = location.href; if (navigator.share) { try { await navigator.share({ title: e.title, url }); } catch { /* 공유 창을 닫음 */ } } else { await navigator.clipboard.writeText(url); toast('주소를 복사했어요'); } }));
  const sim = $view.querySelector('#sim'); if (sim) bindRows(sim, similar, reload);
}

function fixSheet(e, M, sent) {
  openSheet(`<h3>무엇이 다른가요?</h3><p class="lead">확인해서 반영하면 3P를 드려요.</p><form class="form"><label>항목 <select name="field">${Object.entries(M.fix_fields).map(([k, l]) => `<option value="${k}" ${sent.includes(k) ? 'disabled' : ''}>${l}${sent.includes(k) ? ' (확인 중)' : ''}</option>`).join('')}</select></label><label id="fv">바른 내용 <input name="value" maxlength="300"></label><button class="btn">보내기</button></form>`, el => {
    const f = el.querySelector('form');
    const sync = () => { const k = f.field.value, i = f.value; i.type = ['deadline', 'announce_date'].includes(k) ? 'date' : k === 'announce_url' ? 'url' : k === 'winners' ? 'number' : 'text'; el.querySelector('#fv').hidden = k === 'ended'; i.required = k !== 'ended'; i.placeholder = k === 'duplicate' ? '겹치는 이벤트 이름이나 주소' : k === 'announce_url' ? 'https://' : ''; };
    f.field.onchange = () => { f.value.value = ''; sync(); }; sync();
    onSubmit(f, async () => { await api(`/events/${e.id}/fix`, { body: { field: f.field.value, value: f.value.value } }); closeSheet(); toast('보냈어요. 원본을 보고 고칠게요'); e.id && viewEvent(e.id); });
  });
}

// ── 제보: 링크나 공고 글로 빈칸을 채운다 (이미 적은 칸은 바꾸지 않는다) ──
export async function reportEventSheet(pre = {}) {
  const M = await meta(); const conds = new Set(); let sure = '';
  openSheet(`<h3>이벤트 제보</h3><p class="lead">원본을 확인한 뒤 올려요. 올라가면 5P를 드려요. 초대·추천인 링크와 할인 판매 글은 올리지 않아요.</p>
    <form class="form" id="ef">
      <label>이벤트 공식 페이지 주소 <span class="row-i"><input name="link" type="url" required placeholder="https://" autofocus><button type="button" class="btn ghost sm" id="auto">자동 채우기</button></span></label>
      <button type="button" class="link-btn left" id="paste">주소로 안 되면 공고 글 붙여넣기</button>
      <label id="pw" hidden>공고 글 <textarea name="text" maxlength="5000" placeholder="기간, 발표일, 경품이 적힌 부분을 붙여넣으세요"></textarea><button type="button" class="btn ghost sm" id="autoT">글에서 채우기</button></label>
      <div class="msg" id="em" role="status"></div>
      <label>이벤트 이름 <input name="title" maxlength="80" required></label>
      <div class="col2"><label>주최 <input name="host" maxlength="30"></label><label>경품 <input name="benefit" maxlength="40"></label>
      <label>뽑는 방식 <select name="method"><option>추첨</option><option>선착순</option><option value="전원">모두 증정</option><option>기타</option></select></label><label>뽑는 인원 <input name="winners" type="number" min="0" inputmode="numeric"></label>
      <label>마감일 <input name="deadline" type="date" min="${todayKST()}"></label><label>발표일 <input name="announce_date" type="date"></label></div>
      <fieldset class="fg"><legend>해야 하는 일</legend><div class="opts">${M.actions.map(a => `<button type="button" class="opt" data-c="${a.key}" aria-pressed="false">${a.label}</button>`).join('')}</div></fieldset>
      <button class="btn">제보하기</button></form>`, el => {
    const f = el.querySelector('form'), msg = el.querySelector('#em');
    const paint = () => el.querySelectorAll('[data-c]').forEach(b => b.setAttribute('aria-pressed', conds.has(b.dataset.c)));
    el.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { conds.has(b.dataset.c) ? conds.delete(b.dataset.c) : conds.add(b.dataset.c); paint(); });
    el.querySelector('#paste').onclick = () => { el.querySelector('#pw').hidden = false; f.text.focus(); };
    const fill = async (body, btn) => {
      btn.disabled = true; msg.textContent = '읽고 있어요…';
      try {
        const r = await api('/events/extract', { body }); const got = [];
        if (r.manual && /\.(com|net)$/.test(r.fields.host || '')) delete r.fields.host; // SNS 주소만으로는 주최를 알 수 없다
        if (r.dup) { msg.innerHTML = `이미 올라온 이벤트예요: <a class="lk" href="#/event/${r.dup.id}">${esc(r.dup.title)}</a>`; return; }
        for (const [k, l] of [['title', '이름'], ['host', '주최'], ['benefit', '경품'], ['winners', '인원'], ['deadline', '마감일'], ['announce_date', '발표일']]) if (r.fields[k] && !f[k].value) { f[k].value = r.fields[k]; got.push(l); }
        if (r.fields.method && [...f.method.options].some(o => o.value === r.fields.method)) f.method.value = r.fields.method;
        r.conditions.forEach(c => conds.add(c)); paint();
        msg.textContent = got.length ? `채운 칸: ${got.join(', ')}. 원본과 맞는지 봐 주세요.` : r.manual ? '이 사이트는 자동으로 읽을 수 없어요. 공고 글을 붙여넣거나 직접 적어 주세요.' : '채울 내용을 찾지 못했어요. 직접 적어 주세요.';
      } catch (err) { msg.textContent = err.message; } finally { btn.disabled = false; }
    };
    el.querySelector('#auto').onclick = e => f.link.value ? fill({ url: f.link.value }, e.target) : f.link.focus();
    el.querySelector('#autoT').onclick = e => f.text.value.trim() ? fill({ text: f.text.value }, e.target) : f.text.focus();
    if (pre.url) { f.link.value = pre.url; el.querySelector('#auto').click(); }
    if (pre.text) { el.querySelector('#pw').hidden = false; f.text.value = pre.text; }
    onSubmit(f, async () => { const { text, ...b } = Object.fromEntries(new FormData(f)); let r;
      try { r = await api('/events', { body: { ...b, conditions: [...conds], sure: sure === b.title } }); }
      catch (err) { if (!err.message.startsWith('비슷한')) throw err; sure = b.title; msg.textContent = `${err.message}. 다른 이벤트가 맞다면 한 번 더 눌러 주세요.`; msg.scrollIntoView({ block: 'center' }); return; }
      closeSheet(); toast('제보했어요. 확인되면 알림함으로 알려 드릴게요'); loadMe(); location.hash = '#/event/' + r.id; });
  });
}
