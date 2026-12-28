// 응모함: 날짜를 보고 자동으로 나눈다 (응모할 것 → 기다리는 중 → 결과 확인 → 당첨/끝)
import { $view, state, api, esc, won, toast, act, skeleton, empty, needLogin, setQuery, openSheet, closeSheet } from './core.js';
import { boxCalendar, left } from './life.js';
import { meta, eventRow, bindRows, wonSheet, eventTabs } from './events.js';
import { ig } from './ui-icons.js';
const G = [['todo', '응모할 것'], ['waiting', '기다리는 중'], ['check', '결과 확인'], ['won', '당첨'], ['done', '끝난 것']];
const EMPTY = { todo: ['응모할 이벤트를 담아 보세요', '이벤트 옆 책갈피를 누르면 여기에 마감 순으로 모여요.'], waiting: ['발표를 기다리는 이벤트가 없어요', '응모하고 나서 “응모했어요”를 누르면 발표일 순으로 모여요.'],
  check: ['확인할 결과가 없어요', '발표일이 되면 자동으로 이리로 옮겨 드려요. 발표일을 모르면 마감 2주 뒤에 옮겨요.'], won: ['아직 당첨 기록이 없어요', '당첨되면 받은 것을 적어 두세요. 내 장부에 더해져요.'], done: ['끝난 이벤트가 없어요', '떨어졌거나 응모를 놓친 이벤트가 여기에 모여요.'] };

export async function viewBox(q) {
  $view.innerHTML = eventTabs('box');
  if (!state.token) return needLogin('담아 둔 이벤트를 마감일과 발표일에 맞춰 나눠 드려요.');
  $view.insertAdjacentHTML('beforeend', skeleton(5));
  const [d] = await Promise.all([api('/box'), meta()]);
  if (q.get('v') === 'cal') {
    const month = /^\d{4}-\d{2}$/.test(q.get('m') || '') ? q.get('m') : '', from = (month || d.today.slice(0, 7)) + '-01', a = await api(setQuery('/agenda', { from, days: 31 }));
    $view.innerHTML = `${eventTabs('box', d.groups.check.length)}<div class="h-row"><span class="dim">마감·발표·기한을 한 달로</span><a class="link-btn" href="#/box">목록으로 보기</a></div><div id="bc"></div>`;
    return boxCalendar($view.querySelector('#bc'), d, a.items, month, m => { location.hash = setQuery('#/box', { v: 'cal', m }); });
  }
  const g = d.groups; const tab = G.some(([k]) => k === q.get('g')) ? q.get('g') : g.check.length ? 'check' : g.todo.length ? 'todo' : G.find(([k]) => g[k].length)?.[0] || 'todo';
  const items = g[tab]; let picking = false; const picks = new Set();
  const reload = () => { if (location.hash.startsWith('#/box')) viewBox(new URLSearchParams({ g: tab })); };
  const a = d.announce;
  const draw = () => {
    $view.innerHTML = `${eventTabs('box', g.check.length)}
      <nav class="chips" aria-label="응모함 분류">${G.map(([k, l]) => `<a class="chip ${k === tab ? 'on' : ''}" href="${setQuery('#/box', { g: k })}" ${k === tab ? 'aria-current="page"' : ''}>${ig(k)}${l} <span class="num">${g[k].length}</span></a>`).join('')}</nav>
      <p class="count"><b class="num">${items.length}</b>개<span style="margin-left:auto"><a class="link-btn" href="#/box?v=cal">달력으로 보기</a>${items.length ? `<button class="link-btn" id="pk">${picking ? '그만두기' : '여러 개 고르기'}</button>` : ''}</span></p>
      ${tab === 'waiting' && items.length ? `<p class="strip">발표 <b>내일 ${a.tomorrow}</b><b>일주일 안 ${a.week}</b><b>발표일 모름 ${a.unknown}</b></p>` : ''}
      ${tab === 'check' && items.length ? '<p class="notice first">당첨 연락은 DM이나 문자로 오기도 하고, 몇 시간 안에 답해야 하는 곳도 있어요. 발표 글과 함께 메시지함도 확인하세요. 명단이 길면 브라우저의 “페이지에서 찾기”에 전화번호 뒷자리를 넣어 보세요.</p>' : ''}
      ${tab === 'won' && items.length ? `<p class="strip">지금까지 <b>${d.totals.won}번 당첨</b><b>${won(d.totals.value)}</b>${d.totals.unreceived ? `<b>아직 못 받은 것 ${d.totals.unreceived}</b>` : ''}<a class="lk" href="#/ledger">장부</a></p>` : ''}
      ${items.length ? `<div class="card evs">${items.map(e => `${eventRow(e, d.today, { pick: picking, picked: picks.has(e.id), when: ['waiting', 'check', 'won'].includes(tab) ? 'announce' : 'deadline' })}${picking ? '' : quick(e)}`).join('')}</div>`
        : empty(...EMPTY[tab], ['todo', 'waiting'].includes(tab) ? '<a class="btn" href="#/events">이벤트 보러 가기</a>' : '', { todo: 'ticket', waiting: 'go', won: 'ticket' }[tab] || 'go')}
      ${tab === 'done' && items.some(e => e.stage === 'missed') ? '<p class="notice">“놓침”은 담아 두었지만 응모 표시 없이 마감된 이벤트예요. 실제로 응모하셨다면 책갈피를 눌러 바꿔 주세요.</p>' : ''}
      ${picking ? `<div class="cta"><button class="btn ghost" id="allp">${picks.size === items.length ? '모두 풀기' : '모두 고르기'}</button><button class="btn" id="bulk" ${picks.size ? '' : 'disabled'}>${picks.size}개 상태 바꾸기</button></div>` : ''}`;
    bindRows($view, items, reload);
    $view.querySelector('#pk')?.addEventListener('click', () => { picking = !picking; picks.clear(); draw(); });
    $view.querySelectorAll('[data-pick]').forEach(c => c.onchange = () => { c.checked ? picks.add(+c.dataset.pick) : picks.delete(+c.dataset.pick); const y = scrollY; draw(); scrollTo(0, y); });
    $view.querySelector('#allp')?.addEventListener('click', () => { if (picks.size === items.length) picks.clear(); else items.forEach(e => picks.add(e.id)); draw(); });
    $view.querySelector('#bulk')?.addEventListener('click', bulk);
    $view.querySelectorAll('[data-q]').forEach(b => b.onclick = act(async () => {
      const e = items.find(x => x.id === +b.dataset.id);
      if (b.dataset.q === 'won') return wonSheet(e, reload);
      if (b.dataset.q === 'used') { await api(`/events/${e.id}/entry`, { body: { used: true } }); toast('쓴 것으로 적었어요'); return reload(); }
      if (b.dataset.q === 'got') { await api(`/events/${e.id}/entry`, { body: { received: true } }); toast('받은 것으로 적었어요'); return reload(); }
      await api(`/events/${e.id}/entry`, { body: { status: 'lost' } }); toast('끝난 것으로 옮겼어요', { label: '되돌리기', run: act(async () => { await api(`/events/${e.id}/entry`, { body: { status: 'entered' } }); reload(); }) }); reload();
    }));
  };
  // 받는 기한이나 쓰는 기한이 남았으면 함께 보여 준다
  const lim = e => { const [k, x] = !e.received && e.claim_by ? ['받는 기한', e.claim_by] : !e.used && e.use_by ? ['쓰는 기한', e.use_by] : []; return x ? `<small class="${x <= new Date(Date.parse(d.today) + 7 * 864e5).toISOString().slice(0, 10) ? 'hot' : ''}">${k} ${left(x, d.today)}</small>` : ''; };
  const quick = e => tab === 'check' ? `<div class="ev-q">${e.announce_url ? `<a class="btn ghost sm" href="${esc(e.announce_url)}" target="_blank" rel="noopener">발표 보기</a>` : `<a class="btn ghost sm" href="${esc(e.link)}" target="_blank" rel="noopener">원본 보기</a>`}<button class="btn ghost sm" data-q="lost" data-id="${e.id}">떨어졌어요</button><button class="btn sm" data-q="won" data-id="${e.id}">당첨됐어요</button></div>`
    : tab === 'won' ? `<div class="ev-q got"><span>${esc(e.prize_name || e.benefit || '받은 것을 적어 주세요')} ${e.prize_value != null ? `<b class="num">${won(e.prize_value)}</b>` : ''}${lim(e)}</span><button class="btn ghost sm" data-q="won" data-id="${e.id}">고치기</button>${e.received ? (e.used ? '<em>다 썼어요</em>' : e.use_by ? `<button class="btn sm" data-q="used" data-id="${e.id}">썼어요</button>` : '<em>받음</em>') : `<button class="btn sm" data-q="got" data-id="${e.id}">받았어요</button>`}</div>` : '';
  const bulk = () => openSheet(`<h3>${picks.size}개를 어디로 옮길까요?</h3><div class="pick-list">${[['saved', '관심'], ['entered', '응모했어요'], ['won', '당첨됐어요'], ['lost', '떨어졌어요']].map(([k, l]) => `<button data-s="${k}"><i class="s-${k}"></i><span><b>${l}</b></span></button>`).join('')}</div><button class="btn ghost wide" data-s="">응모함에서 빼기</button>`,
    el => el.querySelectorAll('[data-s]').forEach(b => b.onclick = act(async () => { if (!b.dataset.s && !confirm(`${picks.size}개를 응모함에서 뺄까요? 적어 둔 메모도 지워져요.`)) return; const r = await api('/box/bulk', { body: { ids: [...picks], status: b.dataset.s || null } }); closeSheet(); toast(`${r.changed}개를 바꿨어요`); reload(); })));
  draw();
}
