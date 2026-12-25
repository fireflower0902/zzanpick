// 시험판: /api 요청을 네트워크 대신 demo/worker.js 로 보낸다
(() => {
  const here = document.currentScript, V = here.dataset.v, day = here.dataset.day, real = window.fetch.bind(window), wait = new Map(); let n = 0, dead = '';
  const w = new Worker(new URL('worker.js?v=' + V, here.src), { type: 'module' });
  const bar = document.createElement('div'); bar.id = 'dm-load'; bar.setAttribute('role', 'status'); const say = t => { bar.textContent = t; if (!bar.isConnected) document.body.append(bar); };
  const slow = setTimeout(() => say('여는 중이에요'), 700);
  w.onmessage = ({ data: d }) => {
    if (d.type === 'res') { const f = wait.get(d.id); wait.delete(d.id); f?.(new Response(d.text, { status: d.status, headers: { 'Content-Type': 'application/json' } })); }
    else if (d.type === 'load') { clearTimeout(slow); say(`가게 자료를 내려받고 있어요 ${d.p}% (처음 한 번만)`); }
    else if (d.type === 'ready') { clearTimeout(slow); bar.remove(); if (!d.keep) { say('이 창에서는 기록이 저장되지 않아요. 다른 탭을 닫거나 시크릿 창이 아닌 곳에서 열어 주세요'); setTimeout(() => bar.remove(), 9000); } }
    else if (d.type === 'fail') { clearTimeout(slow); dead = d.msg; say('열지 못했어요: ' + d.msg + '. 새로고침해 주세요'); for (const f of wait.values()) f(new Response(JSON.stringify({ error: '시험판을 열지 못했어요' }), { status: 503 })); wait.clear(); }
    else if (d.type === 'reset') { Object.keys(localStorage).filter(k => k.startsWith('jp_')).forEach(k => localStorage.removeItem(k)); location.reload(); }
  };
  w.onerror = e => { console.error('worker', e.message, e.filename, e.lineno); clearTimeout(slow); say('이 브라우저에서는 시험판을 열 수 없어요. 최신 크롬이나 사파리로 열어 주세요'); };
  window.fetch = (u, o = {}) => typeof u === 'string' && u.startsWith('/api/') ? dead ? Promise.resolve(new Response(JSON.stringify({ error: '시험판을 열지 못했어요. 새로고침해 주세요' }), { status: 503 }))
    : new Promise(ok => { const id = ++n; wait.set(id, ok); w.postMessage({ id, url: u, method: o.method || 'GET', body: o.body, headers: Object.fromEntries(Object.entries(o.headers || {}).map(([k, v]) => [k.toLowerCase(), v])) }); }) : real(u, o);
  document.addEventListener('DOMContentLoaded', () => {
    const b = document.createElement('button'); b.id = 'dm-tag'; b.textContent = '시험판'; document.querySelector('.topbar .brand').after(b);
    b.onclick = () => { if (confirm(`휴대폰 시험용 화면이에요.\n\n· 기록은 이 기기 안에만 저장되고 다른 사람에게 보이지 않아요\n· 이벤트와 핫딜은 ${day}에 멈춘 자료예요\n\n[확인]을 누르면 이 기기의 시험 기록을 모두 지우고 처음부터 시작해요.`)) w.postMessage({ reset: true }); };
  });
  const st = document.createElement('style'); st.textContent = '#dm-tag{border:0;margin:0 auto 0 8px;padding:5px 8px;border-radius:6px;background:#16130B;color:#fff;font:700 .72rem/1.2 inherit;font-family:inherit}#dm-load{position:fixed;z-index:60;left:16px;right:16px;bottom:84px;max-width:480px;margin:auto;padding:13px 16px;border-radius:10px;background:#16130B;color:#fff;font-size:.9rem;font-weight:600;text-align:center}'; document.head.append(st);
})();
