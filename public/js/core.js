// 공통: 상태·API·시트·로그인·표시 설정
import { mascot, mascotFace, setWho, getWho, WHO } from './char.js';
export const $view = document.getElementById('view');
const $sheet = document.getElementById('sheet');
export const state = { token: localStorage.getItem('jp_token'), me: null };
export const nav = { render: () => {} }; // main.js 가 채운다

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const safeUrl = u => /^https?:\/\//i.test(u || '') ? esc(u) : '#';
export const won = n => n == null ? '' : n.toLocaleString('ko-KR') + '원';
export const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem('jp_' + k)) ?? d; } catch { return d; } },
  set: (k, v) => localStorage.setItem('jp_' + k, JSON.stringify(v)),
};
export const todayKST = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
const DAY = '일월화수목금토';
export const md = d => d ? `${+d.slice(5, 7)}/${+d.slice(8)}(${DAY[new Date(d + 'T00:00:00Z').getUTCDay()]})` : '';
export const diffDays = (d, today) => Math.round((Date.parse(d) - Date.parse(today)) / 86400000);

export function ago(iso) {
  if (!iso) return '';
  const t = new Date(iso.includes('T') ? iso : iso.replace(' ', 'T') + 'Z');
  const s = (Date.now() - t) / 1000;
  if (s < 60) return '방금';
  if (s < 3600) return `${Math.floor(s / 60)}분 전`;
  if (s < 86400) return `${Math.floor(s / 3600)}시간 전`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}일 전`;
  return t.toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' });
}
export function dday(deadline, today) {
  if (!deadline) return { label: '마감일 모름', cls: '' };
  const n = diffDays(deadline, today);
  if (n < 0) return { label: '마감', cls: 'over' };
  return { label: n === 0 ? '오늘 마감' : n === 1 ? '내일 마감' : `D-${n}`, cls: n === 0 ? 'hot' : n <= 3 ? 'soon' : '' };
}

export async function api(path, opts = {}) {
  const res = await fetch('/api' + path, {
    method: opts.method || (opts.body ? 'POST' : 'GET'),
    headers: { 'Content-Type': 'application/json', ...(state.token ? { Authorization: 'Bearer ' + state.token } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && state.token) logout(false);
  if (!res.ok) throw new Error(data.error || '요청에 실패했어요. 잠시 뒤 다시 해 주세요');
  return data;
}

/** action: { label, run } 을 주면 되돌리기 같은 버튼이 붙는다 */
export function toast(msg, action) {
  const el = document.getElementById('toast');
  el.innerHTML = `<span>${esc(msg)}</span>${action ? `<button>${esc(action.label)}</button>` : ''}`;
  if (action) el.querySelector('button').onclick = () => { el.classList.remove('show'); action.run(); };
  el.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => el.classList.remove('show'), action ? 5000 : 2400);
}

let sheetFrom = null, sheetClosed = null;
export function openSheet(html, onMount, onClose) {
  if ($sheet.hidden) sheetFrom = document.activeElement;
  $sheet.innerHTML = `<div class="sheet-inner" role="dialog" aria-modal="true" tabindex="-1">${html}</div>`;
  $sheet.hidden = false; sheetClosed = onClose || null;
  document.body.classList.add('locked');
  $sheet.onclick = e => { if (e.target === $sheet || e.target.closest('[data-close]')) closeSheet(); };
  onMount?.($sheet.firstElementChild);
  ($sheet.querySelector('[autofocus]') || $sheet.firstElementChild).focus();
}
export function closeSheet() {
  if ($sheet.hidden) return;
  $sheet.hidden = true; $sheet.innerHTML = ''; document.body.classList.remove('locked');
  const f = sheetClosed; sheetClosed = null; f?.();
  if (sheetFrom?.isConnected) sheetFrom.focus({ preventScroll: true });
}
document.addEventListener('keydown', e => {
  if ($sheet.hidden) return;
  if (e.key === 'Escape') return closeSheet();
  if (e.key !== 'Tab') return;
  const f = [...$sheet.querySelectorAll('a[href],button:not([disabled]),input,select,textarea')].filter(x => x.offsetParent);
  if (!f.length) return;
  if (e.shiftKey && (document.activeElement === f[0] || document.activeElement === $sheet.firstElementChild)) { e.preventDefault(); f.at(-1).focus(); }
  else if (!e.shiftKey && document.activeElement === f.at(-1)) { e.preventDefault(); f[0].focus(); }
});
/** 폼 시트: 보내는 동안 버튼을 잠그고 오류는 토스트로 알린다 */
export const onSubmit = (form, fn) => { form.onsubmit = async e => {
  e.preventDefault(); const b = form.querySelector('button:not([type=button])'); if (b?.disabled) return; if (b) b.disabled = true;
  try { await fn(form); } catch (err) { toast(err.message); } finally { if (b) b.disabled = false; }
}; };
export const act = fn => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message); } };

export function requireLogin() { if (state.token) return true; loginSheet(); return false; }
/** 캐릭터 고르기 칸: 가입할 때와 나중에 바꿀 때 같이 쓴다. now 가 없으면 아무것도 고르지 않은 채로 보여 준다 */
const whoPick = now => `<fieldset class="who"><legend>함께할 캐릭터</legend><div>${Object.entries(WHO).map(([k, [n, s]]) => `<label><input type="radio" name="who" value="${k}" ${now === k ? 'checked' : ''} aria-label="${s} 캐릭터 ${n}">${mascot(k === 'f' ? 'ticket' : 'go', 128, '', k)}<b>${n}</b></label>`).join('')}</div></fieldset>`;
const paintWho = () => { document.getElementById('bf').innerHTML = mascotFace('happy', 27); };
export function whoSheet() {
  openSheet(`<h3>캐릭터 바꾸기</h3><form class="form">${whoPick(getWho())}<button class="btn">이 캐릭터로 하기</button></form>`, el => onSubmit(el.querySelector('form'), async f => {
    const r = await api('/me/mascot', { body: { mascot: f.who.value } }); state.me.mascot = r.mascot; setWho(r.mascot); store.set('who', r.mascot); paintWho(); closeSheet(); toast(`이제 ${WHO[r.mascot][0]}와 함께해요`); await nav.render();
  }));
}
export function loginSheet() {
  openSheet(`<h3>닉네임으로 시작하기</h3>
    <form class="form">${whoPick()}<label>닉네임 <input name="nickname" maxlength="12" placeholder="예: 짠돌이123" autocomplete="nickname" required></label>
      <button class="btn">시작하기</button>
      <p class="notice">캐릭터는 전체 메뉴에서 언제든 바꿀 수 있어요. 지금은 시험판이라 닉네임만 받아요. 휴대폰을 바꾸거나 로그아웃할 때를 위해, 들어온 뒤 “기록 되찾기 코드”를 꼭 받아 두세요.</p></form><button class="btn ghost wide" id="rc">쓰던 기록 되찾기</button>`,
  el => { el.querySelector('#rc').onclick = recoverSheet; onSubmit(el.querySelector('form'), async f => {
    if (!f.who.value) { f.querySelector('.who').scrollIntoView({ block: 'nearest' }); f.querySelector('[name=who]').focus(); throw new Error('함께할 캐릭터를 골라 주세요'); }
    const r = await api('/auth', { body: { nickname: f.nickname.value, mascot: f.who.value } });
    state.token = r.token; localStorage.setItem('jp_token', r.token);
    closeSheet(); await loadMe(); toast(`${r.nickname}님, 반가워요`); await nav.render();
    if (!state.me?.keywords.length && !store.get('kw_asked', false)) keywordStart();
  }); });
}
function recoverSheet() {
  openSheet(`<h3>쓰던 기록 되찾기</h3><p class="lead">받아 둔 코드가 있어야 해요. 대문자·소문자와 줄표는 신경 쓰지 않아도 돼요.</p><form class="form"><label>닉네임 <input name="nickname" maxlength="12" required autofocus autocomplete="nickname"></label><label>되찾기 코드 <input name="code" maxlength="20" required autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABCD-EFGH-JKMN"></label><button class="btn">되찾기</button></form>`,
    el => onSubmit(el.querySelector('form'), async f => { const r = await api('/auth/recover', { body: { nickname: f.nickname.value, code: f.code.value } }); state.token = r.token; localStorage.setItem('jp_token', r.token); store.set('kw_asked', true); closeSheet(); await loadMe(); toast(`${r.nickname}님, 다시 만나 반가워요`); await nav.render(); }));
}
/** 되찾기 코드: 받을 때 한 번만 보여 준다. 새로 받으면 전에 받은 것은 못 쓴다 */
export function codeSheet(done) {
  const has = state.me?.has_code;
  openSheet(`<h3>기록 되찾기 코드</h3><p class="lead">${has ? '이미 받은 코드가 있어요. 새로 받으면 전에 받은 코드는 쓸 수 없어요.' : '휴대폰을 바꾸거나 로그아웃해도 이 코드로 기록을 되찾을 수 있어요.'}</p><div class="sheet-f"><button class="btn ghost" data-close>다음에</button><button class="btn" id="mk">${has ? '새로 받기' : '코드 받기'}</button></div>`, el => el.querySelector('#mk').onclick = act(async () => {
    const r = await api('/me/recover-code', { body: {} }); state.me.has_code = true; const text = `짠픽 되찾기 코드\n닉네임: ${r.nickname}\n코드: ${r.code}`;
    openSheet(`<h3>지금 저장해 두세요</h3><p class="lead">이 코드는 다시 보여 드리지 않아요. 메모장이나 나에게 보내는 메시지에 적어 두세요. 남에게는 알려 주지 마세요.</p><div class="code"><small>${esc(r.nickname)}</small><b class="num">${r.code}</b></div><div class="sheet-f"><button class="btn ghost" id="cp">복사하기</button><button class="btn" data-close>저장했어요</button></div>`,
      e2 => { e2.querySelector('#cp').onclick = act(async () => { await navigator.clipboard.writeText(text); toast('복사했어요. 메모장에 붙여 두세요'); }); }, done); }));
}
export function logoutSheet() {
  const has = state.me?.has_code; openSheet(`<h3>로그아웃할까요?</h3><p class="lead">${has ? '다시 들어오려면 받아 둔 되찾기 코드가 필요해요. 코드를 가지고 있는지 먼저 확인하세요.' : '<b>되찾기 코드를 아직 안 받으셨어요.</b> 이대로 나가면 지금까지 적은 기록을 다시 볼 수 없어요.'}</p><div class="sheet-f"><button class="btn ghost" id="out">${has ? '로그아웃' : '그래도 나가기'}</button><button class="btn" id="code">${has ? '코드 새로 받기' : '코드 받기'}</button></div>`,
    el => { el.querySelector('#code').onclick = () => codeSheet(); el.querySelector('#out').onclick = () => { closeSheet(); logout(false); location.hash === '#/' ? nav.render() : location.hash = '#/'; toast('로그아웃했어요'); }; });
}
/** 처음 한 번만: 관심 있는 말을 고르면 새 이벤트가 올라올 때 알림함에 넣어 준다 */
export function keywordStart() {
  store.set('kw_asked', true);
  const picks = new Set();
  openSheet(`<h3>어떤 이벤트를 기다리세요?</h3><p class="lead">고른 말이 들어간 이벤트가 새로 올라오면 알림함에 넣어 드려요.</p>
    <div class="opts">${['스타벅스', '커피', '치킨', '네이버페이', '상품권', '편의점', '올리브영', '영화', '에어팟', '기저귀'].map(k => `<button class="opt" data-k="${k}" aria-pressed="false">${k}</button>`).join('')}</div>
    <div class="sheet-f"><button class="btn ghost" data-close>나중에</button><button class="btn" id="kwok" disabled>고른 말로 알림 받기</button></div>`, el => {
    el.querySelectorAll('.opt').forEach(b => b.onclick = () => { const k = b.dataset.k; picks.has(k) ? picks.delete(k) : picks.add(k); b.setAttribute('aria-pressed', picks.has(k)); el.querySelector('#kwok').disabled = !picks.size; });
    el.querySelector('#kwok').onclick = act(async () => { for (const k of picks) await api('/me/keywords', { body: { keyword: k } }); closeSheet(); await loadMe(); toast(`${picks.size}개 단어로 알림을 받아요`); });
  });
}
export function logout(rerender = true) {
  state.token = null; state.me = null; localStorage.removeItem('jp_token'); paintTop(); if (rerender) nav.render();
}
export async function loadMe() {
  setWho(store.get('who', 'm'));
  if (state.token) { try { state.me = await api('/me'); store.set('who', state.me.mascot || 'm'); state.unread = (await api('/notices')).unread; } catch { state.me = null; } }
  paintTop();
}
export function paintTop() {
  setWho(state.me ? state.me.mascot : store.get('who', 'm')); paintWho();
  const b = document.getElementById('meBtn');
  b.textContent = state.me ? state.me.nickname : '시작하기';
  b.onclick = () => state.me ? location.hash = '#/all' : loginSheet();
  const n = document.getElementById('bellN'); n.hidden = !(state.me && state.unread); n.textContent = state.unread > 9 ? '9+' : state.unread || '';
  document.getElementById('bell').setAttribute('aria-label', state.unread ? `알림 ${state.unread}개 안 읽음` : '알림');
}

export const applyDisplay = () => { const d = store.get('display', {}); document.documentElement.dataset.size = d.size || 'm'; document.documentElement.dataset.compact = d.compact ? '1' : ''; };

export const skeleton = n => `<div class="list" aria-hidden="true">${'<div class="skeleton"></div>'.repeat(n)}</div>`;
export const empty = (title, body, btn = '', pose = 'empty') => `<div class="empty">${pose ? mascot(pose, 118) : ''}<b>${title}</b>${body ? `<p>${body}</p>` : ''}${btn}</div>`;
export const needLogin = body => { $view.insertAdjacentHTML('beforeend', empty('로그인하면 쓸 수 있어요', body, '<button class="btn" id="lg">닉네임으로 시작하기</button>', 'go')); $view.querySelector('#lg').onclick = loginSheet; };
/** 탭마다 있는 큰 글자 메뉴. items: [주소, 이름, 켜짐, 숫자] */
export const pageTabs = (label, items) => `<nav class="pt" aria-label="${label}">${items.map(([h, l, on, n]) => `<a href="${h}" ${on ? 'aria-current="page"' : ''}>${l}${n ? `<sup>${n}</sup>` : ''}</a>`).join('')}</nav>`;
export const buzz = () => { try { navigator.vibrate?.(18); } catch { /* 없는 기기 */ } };
export const setQuery = (base, params) => { const p = new URLSearchParams(); for (const [k, v] of Object.entries(params)) if (v) p.set(k, v); const s = p.toString().replace(/%2C/g, ','); return base + (s ? '?' + s : ''); };

export function reportSheet(type, id) {
  openSheet(`<h3>신고하기</h3><form class="form">
      <label>사유 <select name="reason"><option>광고·추천인 코드 홍보</option><option>허위 정보</option><option>욕설·비방</option><option>개인정보 노출</option><option>기타</option></select></label>
      <button class="btn">신고하기</button></form>`,
  el => onSubmit(el.querySelector('form'), async f => { await api('/reports', { body: { type, id, reason: f.reason.value } }); closeSheet(); toast('신고했어요. 확인할게요'); }));
}
