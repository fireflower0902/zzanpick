// 짠픽 — 해시 라우팅 SPA (의존성 없음)
import { $view, nav, loadMe, closeSheet, empty, applyDisplay, requireLogin } from './core.js';
import { mascotFace } from './char.js';
import { viewEvents, viewEvent, reportEventSheet } from './events.js';
import { viewApps, viewAppDetail } from './apps.js';
import { viewBox } from './box.js';
import { viewHome, viewLedger, viewNotices, viewAll, viewAbout, viewSettings } from './home.js';
import { viewSpend } from './spend.js';
import { viewDeals, viewPost } from './more.js';
import { viewCare } from './life.js';

const ROUTES = {
  '': ['home', () => viewHome()], events: ['events', q => viewEvents(q)], event: ['events', (q, id) => viewEvent(id)], apps: ['apps', (q, id) => id ? viewAppDetail(id, q) : viewApps(q)],
  box: ['events', q => viewBox(q)], spend: ['spend', (q, id) => viewSpend(q, id)], zone: ['zone', async q => (await import('./zone.js')).viewZone(q)], all: ['all', () => viewAll()], ledger: ['all', q => viewLedger(q)], notices: ['', q => viewNotices(q)], settings: ['all', (q, s) => viewSettings(s)], about: ['all', () => viewAbout()],
  care: ['all', () => viewCare()], deals: ['all', q => q.get('kind') === 'reward' ? (location.hash = '#/apps?tab=quiz') : viewDeals(q)], community: ['spend', q => viewSpend(q, 'sori')], post: ['spend', (q, id) => viewPost(id)], me: ['all', () => viewAll()],
};
async function render() {
  const [path, qs] = (location.hash.slice(1) || '/').split('?');
  const [name = '', id] = path.split('/').filter(Boolean);
  const [tab, view] = ROUTES[name] || ROUTES[''];
  document.body.dataset.c = tab || 'all'; document.body.dataset.tab = tab === 'home' ? 'home' : name === 'zone' ? 'zone' : '';
  document.querySelectorAll('.tabbar a').forEach(a => { const on = a.dataset.tab === tab; a.classList.toggle('on', on); on ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'); });
  const mine = location.hash;
  try { await view(new URLSearchParams(qs || ''), id); }
  catch (e) { if (mine !== location.hash) return; const d = document.createElement('i'); d.textContent = e.message; $view.innerHTML = empty('불러오지 못했어요', d.innerHTML, '<button class="btn" id="re">다시 불러오기</button>'); $view.querySelector('#re').onclick = render; }
}
nav.render = render;
// 목록 → 상세 → 뒤로 왔을 때 보던 자리로 돌아간다
const memo = new Map(); let cur = location.hash;
window.addEventListener('hashchange', async () => {
  memo.set(cur, window.scrollY); cur = location.hash; closeSheet(); document.getElementById('toast').classList.remove('show');
  await render(); window.scrollTo(0, memo.get(location.hash) || 0); memo.delete(location.hash);
});
history.scrollRestoration = 'manual';
applyDisplay();
document.getElementById('bf').innerHTML = mascotFace('happy', 27);
await loadMe();
const sh = new URLSearchParams(location.search); const shared = `${sh.get('share_url') || ''} ${sh.get('share_text') || ''}`.trim();
if (shared) history.replaceState(null, '', location.pathname + '#/events');
await render();
if (shared && requireLogin()) { const url = shared.match(/https?:\/\/\S+/)?.[0]; reportEventSheet({ url, text: shared.replace(url || '', '').trim() }); }
