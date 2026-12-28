// 앱테크 루틴 공유: 다른 사람 루틴 보기 · 저장 · 내 루틴에 담기 · 내 루틴 올리기. 앱테크와 짠소리가 같이 쓴다
import { api, esc, ago, toast, openSheet, closeSheet, onSubmit, act, requireLogin, state, empty, loadMe, buzz } from './core.js';
import { appIcon, osIcon } from './app-icons.js';
import { mascot, mascotFace } from './char.js';
import { BM } from './icons.js';
import { ic, ig } from './ui-icons.js';

export const SLOT = [['am', '아침에'], ['noon', '점심에'], ['pm', '자기 전에'], ['', '아무 때나']];
const pic = (i, n) => i.app_id ? appIcon(i, n) : ic('routine', n);
const only = i => i.app_id && i.android !== i.ios ? `<span class="only">${osIcon(i.android ? 'android' : 'ios', 15)}${i.android ? '안드로이드만' : '아이폰만'}</span>` : '';
const bySlot = (items, row) => SLOT.map(([k, l]) => { const g = items.filter(i => (i.slot || '') === k); return g.length ? `<h4 class="slot">${l}</h4>${g.map(row).join('')}` : ''; }).join('');
const saveBtn = r => `<button class="entry-btn sv ${r.saved ? 'on' : ''}" data-sv="${r.id}" aria-pressed="${r.saved}">${BM}${r.saved ? '저장함' : '저장'} <span class="num">${r.saves || ''}</span></button>`;
const addBtn = r => { const n = r.items.filter(i => !i.have && !i.gone).length; return n ? `<button class="btn sm" data-ad="${r.id}">내 루틴에 담기</button>` : '<span class="dim all">모두 내 루틴에 있어요</span>'; };

export function routineCard(r) {
  const show = r.items.slice(0, r.items.length > 7 ? 6 : 7), when = SLOT.map(([k, l]) => [l, r.items.filter(i => (i.slot || '') === k).length]).filter(x => x[1]).map(([l, n]) => `${l} ${n}개`).join(' · ');
  const inner = `<h3>${esc(r.title)}</h3><div class="rc-i">${show.map(i => pic(i, 38)).join('')}${r.items.length > show.length ? `<b class="num">+${r.items.length - show.length}</b>` : ''}</div><p class="rc-w num">${when}</p>${r.body ? `<p class="rc-b">${esc(r.body)}</p>` : ''}`;
  return `<article class="rc">${r.set ? '' : `<p class="rc-h">${mascotFace('go', 28, r.who || 'm')}<b>${esc(r.nickname)}</b><span>${ago(r.created_at)}</span></p>`}${r.set ? `<button class="rc-a" data-see="${r.id}">${inner}</button>` : `<a class="rc-a" href="#/post/${r.id}">${inner}</a>`}
    <div class="rc-f">${r.set || r.mine ? '' : saveBtn(r)}${r.mine ? `<span class="dim">저장한 사람 <b class="num">${r.saves}</b>명</span>` : ''}${r.set ? '' : `<a class="link-btn" href="#/post/${r.id}">댓글 ${r.comment_count || '달기'}</a>`}${r.mine ? '' : addBtn(r)}</div></article>`;
}
/** 글 상세에 들어가는 루틴 전체 */
export const routineFull = r => `<div class="rc-full">${bySlot(r.items, i => `<div class="row">${pic(i, 40)}<div class="main">${i.app_id ? `<a class="t" href="#/apps/${i.app_id}">${esc(i.name)}</a>` : `<span class="t">${esc(i.name)}</span>`}<div class="m">${i.app_id ? `<span>${esc(i.group)}</span>` : `<span>${i.gone ? '지금은 스토어에 없는 앱' : '직접 적은 할 일'}</span>`}${only(i)}${i.have ? '<span class="badge green">내 루틴에 있음</span>' : ''}</div></div></div>`)}</div>${r.mine ? '' : `<div class="rc-f big">${r.set ? '' : saveBtn(r)}${addBtn(r)}</div>`}`;

export function bindRoutines(root, items, reload) {
  const of = id => items.find(x => String(x.id) === id);
  root.querySelectorAll('[data-sv]').forEach(b => b.onclick = act(async () => { if (!requireLogin()) return; const r = of(b.dataset.sv), d = await api(`/routines/${r.id}/save`, { body: { on: !r.saved } }); Object.assign(r, d); if (d.saved) buzz(); toast(d.saved ? '저장했어요. 앱테크의 루틴 구경, 저장한 것에 있어요' : '저장을 풀었어요'); reload(); }));
  root.querySelectorAll('[data-ad]').forEach(b => b.onclick = () => requireLogin() && addSheet(of(b.dataset.ad), reload));
  root.querySelectorAll('[data-see]').forEach(b => b.onclick = () => { const r = of(b.dataset.see); openSheet(`<h3>${esc(r.title)}</h3>${r.body ? `<p class="lead">${esc(r.body)}</p>` : ''}${routineFull(r)}`, el => bindRoutines(el, items, reload)); });
}
const pickRow = (i, id, on, note = '') => `<label class="pk ${i.have && !note ? 'off' : ''}"><span class="check"><input type="checkbox" name="it" value="${id}" ${on ? 'checked' : ''}><span></span></span>${pic(i, 38)}<span class="pk-t"><b>${esc(i.name)}</b>${note || only(i) ? `<small>${note}${only(i)}</small>` : ''}</span></label>`;
/** 담기: 무엇이 들어올지 보고 고른다. 이미 있는 것은 건드리지 않는다 */
function addSheet(r, reload) {
  const fresh = r.items.filter(i => !i.have && !i.gone), have = r.items.filter(i => i.have);
  openSheet(`<h3>내 루틴에 담기</h3><p class="lead">고른 것만 내 루틴에 들어와요. 시간대는 나중에 바꿀 수 있어요.</p><form class="form">${`<div>${bySlot(fresh, i => pickRow(i, i.ord, true))}</div>`}
    ${have.length ? `<p class="notice" style="margin:0">이미 있어서 그대로 두는 것: ${have.map(i => esc(i.name)).join(', ')}</p>` : ''}<button class="btn"></button></form>`, el => {
    const f = el.querySelector('form'), b = f.querySelector('.btn'), picks = () => [...f.querySelectorAll('[name=it]:checked')].map(x => +x.value), paint = () => { const n = picks().length; b.textContent = n ? `${n}개 담기` : '담을 것을 골라 주세요'; b.disabled = !n; };
    f.onchange = paint; paint();
    onSubmit(f, async () => { const d = await api(`/routines/${r.id}/add`, { body: { items: picks() } }); buzz(); closeSheet();
      toast(`${d.added.length}개를 내 루틴에 담았어요`, { label: '되돌리기', run: act(async () => { for (const a of d.added) await (a.id.startsWith('my') ? api('/routine/' + a.id, { method: 'DELETE' }) : api(`/apps/${a.id}/usage`, { body: { status: a.prev } })); toast('되돌렸어요'); reload(); }) }); reload(); });
  });
}
/** 내 루틴 올리기 */
export async function shareSheet() {
  if (!requireLogin()) return;
  const { apps } = await api('/routine');
  if (!apps.length) return openSheet(`<div class="cheer">${mascot('walk', 130)}<h3>공유할 루틴이 아직 없어요</h3><p class="lead">쓰는 앱을 고르면 내 루틴이 만들어져요.</p></div><div class="sheet-f"><a class="btn" href="#/apps?tab=rank">앱 고르기</a></div>`);
  const list = apps.map(a => ({ ...a, app_id: a.own ? null : a.id })), own = list.some(a => a.own);
  openSheet(`<h3>내 루틴 공유하기</h3><form class="form"><label>제목 <input name="title" maxlength="40" required placeholder="예: 출근길 10분 루틴"></label><label>한마디 <textarea name="body" maxlength="300" placeholder="어떻게 챙기는지, 어떤 점이 좋은지 (안 적어도 돼요)"></textarea></label>
    <div><b class="lb">공유할 것</b>${bySlot(list, i => pickRow(i, i.id, !i.own, i.own ? '직접 적은 할 일' : ''))}</div><button class="btn"></button>
    <p class="notice">닉네임과 고른 항목, 시간대가 보여요. 체크한 기록과 받은 금액은 보이지 않아요.${own ? ' 직접 적은 할 일은 이름만 올라가고 주소는 빠져요. 개인 정보가 없는지 보고 골라 주세요.' : ''} 추천인 코드는 지워질 수 있어요.</p></form>`, el => {
    const f = el.querySelector('form'), b = f.querySelector('.btn'), picks = () => [...f.querySelectorAll('[name=it]:checked')].map(x => x.value), paint = () => { const n = picks().length; b.textContent = n ? `${n}개 공유하기` : '공유할 것을 골라 주세요'; b.disabled = !n; };
    f.onchange = paint; paint();
    onSubmit(f, async () => { const d = await api('/routines', { body: { title: f.title.value, body: f.body.value, items: picks() } }); closeSheet(); toast('루틴을 올렸어요 +10P'); await loadMe(); location.hash = '#/post/' + d.id; });
  });
}
const SHOW = [['', '최신', 'chat'], ['best', '많이 저장한', 'won'], ['saved', '저장한 것', ''], ['mine', '내가 올린 것', 'routine']];
/** 루틴 목록. link: 보기 조건을 바꾼 주소를 만드는 함수 */
export async function routinesList(root, show, link) {
  show = SHOW.some(x => x[0] === show) ? show : '';
  let off = 0, items = [], sets = [];
  const paint = more => { if (!root.isConnected) return;
    const none = { saved: ['저장한 루틴이 없어요', '마음에 드는 루틴에서 저장을 누르면 여기에 모여요.'], mine: ['아직 올린 루틴이 없어요', '내가 매일 챙기는 앱을 다른 사람에게 알려 주세요.'] }[show] || ['첫 루틴을 올려 보세요', '아직 올라온 루틴이 없어요. 내가 매일 챙기는 앱을 알려 주세요.'];
    const need = ['saved', 'mine'].includes(show) && !state.me;
    root.innerHTML = `<nav class="chips" aria-label="루틴 골라 보기">${SHOW.map(([k, l, i]) => `<a class="chip ${k === show ? 'on' : ''}" href="${link(k)}" ${k === show ? 'aria-current="page"' : ''}>${i ? ig(i) : `<span class="bmk">${BM}</span>`}${l}</a>`).join('')}</nav>
      ${items.length ? `<div class="card">${items.map(routineCard).join('')}</div>${more ? '<button class="btn ghost wide" id="mo">더 보기</button>' : ''}` : empty(need ? '로그인하면 볼 수 있어요' : none[0], need ? '닉네임을 정하면 루틴을 저장하고 올릴 수 있어요.' : none[1], '', 'walk')}
      ${sets.length ? `<section class="sec"><h2>짠픽이 묶은 루틴</h2><p class="notice" style="margin:4px 0 0">회원 글이 아니라 짠픽이 앱 모음에서 고른 묶음이에요. 광고가 아니에요.</p><div class="card">${sets.map(routineCard).join('')}</div></section>` : ''}<button class="fab" id="shr">내 루틴 공유</button>`;
    root.querySelector('#shr').onclick = act(shareSheet); root.querySelector('#mo')?.addEventListener('click', act(async () => { off = items.length; await load(true); }));
    bindRoutines(root, [...items, ...sets], () => { const n = items.length; off = 0; return load(false, n); }); };
  const load = async (add, keep = 0) => { const d = await api(`/routines?show=${show}&offset=${off}`); let more = d.has_more; items = add ? [...items, ...d.items] : d.items; if (!off) sets = d.sets;
    while (more && items.length < keep) { const e = await api(`/routines?show=${show}&offset=${items.length}`); items.push(...e.items); more = e.has_more; } paint(more); };
  await load();
}
