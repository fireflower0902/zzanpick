// 고객 앱의 화면 코드(public/js/events.js)를 그대로 불러 그린다. 서버 대신 편집 중인 내용을 돌려준다
let data = null; const real = window.fetch;
const reply = (x, status = 200) => new Response(JSON.stringify(x), { status, headers: { 'Content-Type': 'application/json' } });
window.fetch = async (u, o) => { const p = String(u);
  if (p === '/api/events/meta') return real('/api/admin/preview-meta', o);
  if (p === '/api/events/0' && data) return reply(data.preview);
  return p.startsWith('/api/') ? reply({ error: '미리보기에서는 눌러도 저장되지 않아요' }, 400) : real(u, o); };
const { viewEvent, eventRow, meta } = await import('/js/events.js'); await meta(); const $view = document.getElementById('view');
document.addEventListener('click', e => { const a = e.target.closest('a'); if (a && !a.target) e.preventDefault(); }, true);
async function draw(d) { data = d; if (d.at === 'list') $view.innerHTML = `<p class="count"><b class="num">1</b>개</p><div class="card evs">${eventRow(d.preview.event, d.preview.today)}</div>`; else await viewEvent(0); }
addEventListener('message', e => { if (e.origin === location.origin && e.data?.preview) draw(e.data); });
parent.postMessage({ previewReady: true }, location.origin);
