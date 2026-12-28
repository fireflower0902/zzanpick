// 핫딜 · 게시판 글
import { $view, api, esc, ago, toast, openSheet, closeSheet, onSubmit, act, requireLogin, reportSheet, skeleton, loadMe } from './core.js';
import { BOARD, dealRow } from './rows.js';
import { routineFull, bindRoutines } from './routines.js';
import { askCard, bindSori } from './spend.js';
import { ig, DEALCAT } from './ui-icons.js';

// ── 화면: 핫딜·적립 ─────────────────────────────
export async function viewDeals(q) {
  const kind = 'deal';
  const params = new URLSearchParams({ kind, sort: q.get('sort') || 'new', q: q.get('q') || '', category: q.get('category') || '', free: q.get('free') || '', days: q.get('days') || '' });
  const nav = patch => { const p = new URLSearchParams(params); for (const [k, v] of Object.entries(patch)) v ? p.set(k, v) : p.delete(k); location.hash = '#/deals?' + p; };
  $view.innerHTML = `
    <a href="#/all" class="back">‹ 전체</a><h1 class="page">핫딜</h1>
    <p class="sub">뽐뿌·루리웹에 올라온 핫딜을 15분마다 모아요. 가격과 재고는 원문에서 확인하세요.</p>
    <form class="search" id="sf"><input name="q" placeholder="상품명·쇼핑몰 검색" value="${esc(params.get('q'))}" aria-label="검색"></form>
    <div class="chips" id="cats"></div>
    ${kind === 'deal' ? `<div class="chips">
      ${[['new', '최신순'], ['popular', '인기순'], ['cheap', '낮은가격']].map(([k, l]) => `<button class="chip ${params.get('sort') === k ? 'on' : ''}" data-sort="${k}">${l}</button>`).join('')}
      <button class="chip ${params.get('days') ? 'on' : ''}" data-days>최근 24시간</button>
      <button class="chip ${params.get('free') ? 'on' : ''}" data-free>무료·5천원 미만 무배</button></div>` : ''}
    <div id="list">${skeleton(6)}</div>`;
  $view.querySelector('#sf').onsubmit = e => { e.preventDefault(); nav({ q: e.target.q.value.trim() }); };
  $view.querySelectorAll('[data-sort]').forEach(b => b.onclick = () => nav({ sort: b.dataset.sort }));
  $view.querySelector('[data-free]')?.addEventListener('click', () => nav({ free: params.get('free') ? '' : '1' }));
  $view.querySelector('[data-days]')?.addEventListener('click', () => nav({ days: params.get('days') ? '' : '1' }));
  const d = await api('/deals?' + params);
  if (kind === 'deal') {
    $view.querySelector('#cats').innerHTML = `<button class="chip ${!params.get('category') ? 'on' : ''}" data-cat="">${ig('deal')}전체</button>` +
      d.categories.map(c => `<button class="chip ${params.get('category') === c.category ? 'on' : ''}" data-cat="${esc(c.category)}">${ig(DEALCAT[c.category] || 'bag')}${esc(c.category)} <span class="num">${c.c}</span></button>`).join('');
    $view.querySelectorAll('[data-cat]').forEach(b => b.onclick = () => nav({ category: b.dataset.cat }));
  }
  const list = $view.querySelector('#list');
  list.innerHTML = d.items.length ? `<div class="card" id="dealCard">${d.items.map(dealRow).join('')}</div>${d.has_more ? '<button class="btn ghost wide" id="more">더보기</button>' : ''}`
    : '<div class="empty">조건에 맞는 정보가 없어요</div>';
  let page = 1;
  const bindMore = () => list.querySelector('#more')?.addEventListener('click', async e => {
    e.target.disabled = true; page += 1;
    const next = await api('/deals?' + params + '&page=' + page);
    list.querySelector('#dealCard').insertAdjacentHTML('beforeend', next.items.map(dealRow).join(''));
    e.target.remove();
    if (next.has_more) { list.insertAdjacentHTML('beforeend', '<button class="btn ghost wide" id="more">더보기</button>'); bindMore(); }
  });
  bindMore();
}

export function writeSheet(board) {
  openSheet(`<h3>글쓰기</h3>
    <form class="form">
      <label>게시판 <select name="board">${Object.entries(BOARD).filter(([k]) => k !== 'routine').map(([k, l]) => `<option value="${k}" ${board === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label id="modeWrap" hidden>나눔 방식 <select name="share_mode"><option value="draw">추첨 (작성자가 추첨 버튼)</option><option value="first">선착순 (첫 신청자에게)</option></select></label>
      <label>제목 <input name="title" maxlength="60" required></label>
      <label>내용 <textarea name="body" maxlength="3000" required></textarea></label>
      <button class="btn">등록하기</button>
      <p class="notice">기프티콘 바코드·개인정보는 글에 올리지 말고, 당첨자에게만 쪽지로 전달해 주세요. 현금 거래·재판매는 금지예요.</p>
    </form>`, el => {
    const f = el.querySelector('form');
    const sync = () => { el.querySelector('#modeWrap').hidden = f.board.value !== 'share'; };
    f.board.onchange = sync; sync();
    f.onsubmit = async e => {
      e.preventDefault();
      try { const r = await api('/posts', { body: Object.fromEntries(new FormData(f)) }); closeSheet(); toast('등록됐어요 +10P'); await loadMe(); location.hash = '#/post/' + r.id; }
      catch (err) { toast(err.message); }
    };
  });
}

export async function viewPost(id) {
  $view.innerHTML = skeleton(3);
  const [d, card] = await Promise.all([api('/posts/' + id), api('/sori/' + id)]);
  const p = d.post, rt = p.board === 'routine' ? await api('/routines/' + id) : null, spot = rt && document.querySelector('.tabbar a[data-tab=apps]'), share = p.board === 'share', talk = ['ask', 'log'].includes(p.board);
  $view.innerHTML = `${rt ? '<a href="#/apps?tab=share" class="back">‹ 루틴 구경</a>' : `<a href="#/spend/sori?t=${p.board}" class="back">‹ 짠소리</a>`}
    ${talk ? `<div class="card" id="ask">${askCard(card, { full: true })}</div>` : `<h1 style="font-size:1.35rem;line-height:1.4;margin:8px 0 4px">${esc(p.title)}</h1><p class="dim" style="margin:0">${BOARD[p.board]} · ${esc(p.nickname)} · ${ago(p.created_at)}</p>${p.body ? `<div class="post-body">${esc(p.body)}</div>` : ''}${rt ? routineFull(rt) : ''}
      ${share ? `<div class="shr">${p.share_status === 'done' ? `나눔을 마쳤어요. <b>${esc(p.winner)}</b>님께 드렸어요` : `${p.share_mode === 'first' ? '선착순' : '추첨'} 나눔 중 · 신청 <b class="num">${d.applies.length}</b>명`}${d.applies.length ? `<br>신청: ${d.applies.map(esc).join(', ')}` : ''}
        ${p.share_status === 'open' ? (d.is_owner ? `<button class="btn" id="draw" ${d.applies.length ? '' : 'disabled'}>${p.share_mode === 'draw' ? '지금 추첨하기' : '신청을 기다리는 중'}</button>` : `<button class="btn" id="apply" ${d.applied ? 'disabled' : ''}>${d.applied ? '신청했어요' : '나눔 신청하기'}</button>`) : ''}</div>` : ''}
      <button class="entry-btn ${d.liked ? 'on' : ''}" id="like" aria-pressed="${!!d.liked}">좋아요 <span class="num">${p.likes}</span></button>`}
    <p style="margin:8px 0 12px">${d.is_owner ? '<button class="link-btn left" id="delPost">글 지우기</button>' : '<button class="link-btn left" id="repPost">신고</button>'}</p>
    ${d.comments.map(c => `<div class="comment"><b>${esc(c.nickname)}</b> <span class="by">${ago(c.created_at)}</span> ${c.user_id === d.me_id ? `<button class="link-btn" data-del-comment="${c.id}">지우기</button>` : d.me_id ? `<button class="link-btn" data-rep-comment="${c.id}">신고</button>` : ''}<div>${esc(c.body)}</div></div>`).join('')}
    <form class="say" id="cf"><input name="body" maxlength="500" placeholder="${p.board === 'ask' ? '짠소리 한마디' : '댓글 남기기'}" aria-label="댓글" required><button class="btn">등록</button></form>`;
  const reload = () => viewPost(id); const on = (s, fn) => $view.querySelector(s)?.addEventListener('click', act(fn));
  if (spot) { document.body.dataset.c = 'apps'; document.querySelectorAll('.tabbar a').forEach(a => { a.classList.toggle('on', a === spot); a === spot ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'); }); } // 루틴 글은 앱테크 색으로
  if (talk) bindSori($view, reload); if (rt) bindRoutines($view, [rt], reload);
  on('#delPost', async () => { if (!confirm('이 글을 지울까요?')) return; await api('/posts/' + id, { method: 'DELETE' }); toast('지웠어요'); location.hash = rt ? '#/apps?tab=share' : '#/spend/sori?t=' + p.board; });
  on('#repPost', async () => requireLogin() && reportSheet('post', id));
  $view.querySelectorAll('[data-del-comment]').forEach(b => b.onclick = act(async () => { if (!confirm('댓글을 지울까요?')) return; await api('/comments/' + b.dataset.delComment, { method: 'DELETE' }); reload(); }));
  $view.querySelectorAll('[data-rep-comment]').forEach(b => b.onclick = () => reportSheet('comment', b.dataset.repComment));
  on('#like', async () => { if (!requireLogin()) return; await api(`/posts/${id}/like`, { body: {} }); reload(); });
  onSubmit($view.querySelector('#cf'), async f => { if (!requireLogin()) return; await api(`/posts/${id}/comments`, { body: { body: f.body.value } }); await loadMe(); reload(); });
  on('#apply', async () => { if (!requireLogin()) return; const r = await api(`/posts/${id}/apply`, { body: {} }); toast(r.winner ? '선착순에 들었어요! 작성자 쪽지를 기다려 주세요' : '신청했어요. 추첨 결과를 기다려 주세요'); reload(); });
  on('#draw', async () => { const r = await api(`/posts/${id}/draw`, { body: {} }); toast(`${r.winner}님 당첨! (${r.total}명 중)`); reload(); });
}
