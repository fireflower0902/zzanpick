// 찾아오기: 단서로 원본 찾기, 붙여넣어 담기, 공식 페이지 지켜보기, 수집 상태 (docs/ADMIN.md)
import { $, api, esc, toast, act, ago, mem, hook, head } from './lib.js';
const TABS = [['cafe', '카페에서 찾기'], ['web', '블로그·웹·스레드'], ['app', '앱에서 본 것'], ['paste', '붙여넣어 담기'], ['pages', '공식 페이지'], ['status', '수집 상태']];
const tool = (on, html) => { $('#main').innerHTML = `${head('찾아오기', '이벤트를 찾아 확인 대기에 넣어요. 게시는 원본을 확인한 뒤에 따로 해요.')}<nav class="tabs" aria-label="찾는 방법">${TABS.map(([k, l]) => `<a href="#/find/${k}" ${k === on ? 'aria-current="page"' : ''}>${l}</a>`).join('')}</nav><div class="tool">${html}</div>`; };
const ST = { ok: '넣었어요', manual: '넣었어요', dup: '중복', over: '마감', sale: '할인 행사', fail: '실패', bad: '형식 오류' };
const resultRows = items => `<ul>${items.map(i => `<li class="${['ok', 'manual'].includes(i.status) ? '' : 'bad'}"><div><b>${ST[i.status]}</b> ${esc(i.text)}<br><span class="dim">${esc(i.url || '')}</span></div></li>`).join('')}</ul>`;
// 붙여넣어 담기: 사람이 보고 있던 글을 복사해 넣으면 그 안에서 주최 측 주소만 골라 준다. 붙여넣은 글 자체는 서버로 보내지 않는다
const NOT_ORIGIN = /(^|\.)(ppomppu|ruliweb|clien|fmkorea|quasarzone|damoang|82cook|dcinside|theqoo|instiz)\.|arca\.live|cafe\.(naver|daum)|supertoday|(^|\.)(naver\.me|kakaocdn|daumcdn|pstatic|gstatic|google-analytics|doubleclick)\.?|search\.(naver|daum)|(^|\.)(coupang|11st|gmarket)\.|link\.coupang/;
const WORD = /이벤트|응모|경품|추첨|퀴즈|당첨|선착순|기프티콘|증정|설문|댓글|챌린지/;
const pickLinks = (html, text) => {
  const out = new Map(); const add = (u, t) => { try { const x = new URL(u); if (!/^https?:$/.test(x.protocol) || NOT_ORIGIN.test(x.hostname) || (x.pathname === '/' && !x.search)) return; if (!out.has(x.href) || (t && t.length > out.get(x.href).length)) out.set(x.href, (t || '').replace(/\s+/g, ' ').trim().slice(0, 90)); } catch {} };
  if (html) for (const el of new DOMParser().parseFromString(html, 'text/html').querySelectorAll('a[href]')) add(el.getAttribute('href'), el.textContent);
  for (const m of String(text || '').matchAll(/https?:\/\/[^\s"'<>)\]]+/g)) add(m[0], '');
  const leads = [...new Set(String(text || '').split('\n').map(l => l.replace(/https?:\S+/g, '').replace(/\s+/g, ' ').trim()).filter(l => l.length >= 8 && l.length <= 90 && WORD.test(l) && !/당첨자\s*(발표|명단)|공지|규칙|로그인|후기/.test(l)))].slice(0, 60);
  return { links: [...out].map(([url, title]) => ({ url, title })).slice(0, 100), leads };
};
const seek = q => `<a class="btn ghost sm" href="https://search.naver.com/search.naver?query=${encodeURIComponent(q)}" target="_blank" rel="noopener">네이버</a><a class="btn ghost sm" href="https://www.google.com/search?q=${encodeURIComponent(q)}" target="_blank" rel="noopener">구글</a><a class="btn ghost sm" href="https://www.instagram.com/explore/search/keyword/?q=${encodeURIComponent(q)}" target="_blank" rel="noopener">인스타</a>`;
async function addUrls(urls, out, from) { // 20개씩 나눠 넣고 되는 대로 보여 준다
  const all = []; for (let i = 0; i < urls.length; i += 5) { out.innerHTML = `<p>${urls.length}개 가운데 ${i}개를 읽었어요…</p>${resultRows(all)}`; try { all.push(...(await api('/admin/bulk', { body: { text: urls.slice(i, i + 5).join('\n'), from } })).items); } catch (e) { all.push({ status: 'fail', text: e.message, url: '' }); } }
  out.innerHTML = `<p>${all.filter(x => ['ok', 'manual'].includes(x.status)).length}건을 확인 대기에 넣었어요. <a href="#/events/pending">확인 대기 보기</a></p>${resultRows(all)}`; await hook.counts();
}
export function bulkTool(first = '') {
  const mark = `javascript:void(open('${location.origin}/?add='+encodeURIComponent(location.href)))`;
  tool('paste', `<p class="dim">카페나 앱에서 보던 글을 전체 선택해 복사한 뒤 여기에 붙여넣으세요. 그 안에서 <b>주최 측 주소</b>만 골라 드려요. 붙여넣은 글은 저장하지 않아요. 주소를 한 줄에 하나씩 넣어도 돼요.</p><textarea id="bulk-t" placeholder="여기에 붙여넣기 (⌘V)">${esc(first)}</textarea><div id="bulk-p"></div><div id="bulk-r"></div>
    <details><summary>보던 페이지를 바로 담는 즐겨찾기 버튼</summary><p class="dim">아래 버튼을 즐겨찾기 줄로 끌어다 놓으세요. 이벤트 원본을 보다가 누르면 이 화면으로 주소가 넘어와요.</p><a class="btn act" href="${esc(mark)}" id="bm">짠픽에 담기</a></details>`); $('#bm').onclick = e => { e.preventDefault(); toast('누르지 말고 즐겨찾기 줄로 끌어다 놓으세요'); };
  const t = $('#bulk-t'); let html = '';
  const show = async () => { const { links, leads } = pickLinks(html, t.value); const { known } = links.length ? await api('/admin/known', { body: { urls: links.map(l => l.url) } }) : { known: {} };
    $('#bulk-p').innerHTML = !t.value.trim() ? '' : `<h4>주최 측 주소 ${links.length}개</h4>${links.length ? `<ul>${links.map((l, i) => `<li><label><input type="checkbox" data-l="${i}" ${known[l.url] ? 'disabled' : 'checked'}> <span>${l.title ? `<b>${esc(l.title)}</b><br>` : ''}<span class="dim">${esc(l.url.slice(0, 110))}${known[l.url] ? ` · 이미 있어요 #${known[l.url]}` : ''}</span></span></label></li>`).join('')}</ul><button class="btn act" id="bulk-go">고른 것 확인 대기에 넣기</button>` : '<p class="dim">글 안에 주최 측 주소가 없어요. 아래 제목으로 원본을 찾아보세요.</p>'}
      ${leads.length ? `<details ${links.length ? '' : 'open'}><summary>주소 없이 제목만 있는 것 ${leads.length}개</summary><ul>${leads.map(l => `<li><div>${esc(l)}</div><div class="actions">${seek(l)}</div></li>`).join('')}</ul></details>` : ''}`;
    if ($('#bulk-go')) $('#bulk-go').onclick = async e => { const urls = [...document.querySelectorAll('[data-l]:checked')].map(c => links[c.dataset.l].url); if (!urls.length) return toast('담을 것을 골라 주세요'); e.target.disabled = true; await addUrls(urls, $('#bulk-r')); }; };
  t.onpaste = e => { html = e.clipboardData.getData('text/html') || ''; setTimeout(show); }; t.oninput = () => { clearTimeout(t.h); t.h = setTimeout(show, 300); }; t.focus(); if (first) show();
}
// 단서로 찾기: 카페·블로그·앱에서 본 이벤트를 단서 삼아 주최 측 원본을 찾아 담는다.
// 검색은 누를 때만 하고 결과는 화면에만 보여 준다(저장·자동 반복·AI 전달 없음). 직접 적은 이벤트 이름만 이 브라우저에 남긴다
const ASK = ['이벤트 응모 추첨', '댓글 이벤트 기프티콘', '퀴즈 이벤트 정답 응모', '설문 이벤트 커피', '인스타 이벤트 경품', '유튜브 이벤트 추첨', '초성퀴즈 이벤트', '앱테크 이벤트'];
const REF_CAFES = ['짠돌이 부자되기', '월급쟁이 재테크', '짠돌이', '띠끌모아'];
const flatName = s => String(s || '').toLowerCase().replace(/[^0-9a-z가-힣]/g, '');
const WEB = { ncafe: q => `https://search.naver.com/search.naver?ssc=tab.cafe.all&query=${q}`, nblog: q => `https://search.naver.com/search.naver?ssc=tab.blog.all&query=${q}`, nweb: q => `https://search.naver.com/search.naver?where=web&query=${q}`, dcafe: q => `https://search.daum.net/search?w=fusion&col=cafe&q=${q}`, dblog: q => `https://search.daum.net/search?w=fusion&col=blog&q=${q}`, dweb: q => `https://search.daum.net/search?w=web&q=${q}`, threads: q => `https://www.threads.com/search?q=${q}&filter=recent` };
const FIND_TABS = { cafe: ['카페에서 찾기', ['ncafe', 'dcafe']], web: ['블로그·웹·스레드', ['nblog', 'nweb', 'dblog', 'dweb', 'threads']], app: ['앱에서 본 것', []] };
/** 글 제목에서 원본을 찾을 검색어만 남긴다: 말머리, 그림 글자, 느낌표를 뺀다 */
const clueWord = s => String(s || '').replace(/^\s*(\[[^\]]*\]|\([^)]*\))\s*/, '').replace(/[^\p{L}\p{N}\s%&+.,·:~\-/()]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 50);
const clueBox = t => `<div class="clue"><form class="row" data-cq><input name="q" value="${esc(clueWord(t))}" aria-label="원본을 찾을 말"><button class="btn sm act">원본 찾기</button></form><div data-cr></div><form class="row" data-ca><input name="u" type="url" placeholder="찾은 주최 측 주소 붙여넣기 (https://)" aria-label="주최 측 주소" required><button class="btn sm act">확인 대기에 넣기</button></form><p class="dim" data-cs role="status"></p></div>`;
/** 단서 하나: 웹에서 원본 찾기 → 주소 담기 */
function bindClue(box, from, places, done) {
  const st = box.querySelector('[data-cs]'), out = box.querySelector('[data-cr]');
  const put = async u => { if (NOT_ORIGIN.test((() => { try { return new URL(u).hostname; } catch { return ''; } })()) && !/naver\.me/.test(u)) { st.textContent = '카페나 앱의 글이 아니라 주최 측 주소를 넣어 주세요.'; return; }
    st.textContent = '원본을 읽는 중이에요…'; try { const r = (await api('/admin/bulk', { body: { text: u, from } })).items[0]; st.innerHTML = `<b>${ST[r.status]}</b> ${esc(r.text)}`; if (['ok', 'manual'].includes(r.status)) { done?.(); st.innerHTML += ' · <a href="#/events/pending">확인 대기 보기</a>'; await hook.counts(); } } catch (e) { st.textContent = e.message; } };
  box.querySelector('[data-ca]').onsubmit = e => { e.preventDefault(); put(e.target.u.value.trim()); };
  box.querySelector('[data-cq]').onsubmit = async e => { e.preventDefault(); const q = e.target.q.value.trim(); if (!q) return; const web = ['nweb', 'dweb'].find(k => places.find(p => p.key === k)?.ready);
    const links = `<div class="actions">${seek(q)}</div>`; if (!web) { out.innerHTML = `<p class="dim">아래에서 새 창으로 찾아보세요.</p>${links}`; return; }
    out.textContent = '찾는 중이에요…'; try { const r = await api(`/admin/find?at=${web}&q=${encodeURIComponent(q)}`);
      out.innerHTML = `<p class="dim">${r.label} 검색 결과 (${r.by} 제공)</p><ul>${r.items.slice(0, 10).map((i, n) => { let h = ''; try { h = new URL(i.url).hostname; } catch {} return `<li><div><a href="${esc(i.url)}" target="_blank" rel="noopener"><b>${esc(i.title)}</b></a><br><span class="dim">${esc(h)}</span></div>${NOT_ORIGIN.test(h) ? '' : `<button class="btn ghost sm" data-cu="${n}">담기</button>`}</li>`; }).join('') || '<li class="dim">찾은 페이지가 없어요</li>'}</ul>${links}`;
      out.querySelectorAll('[data-cu]').forEach(b => b.onclick = () => put(r.items[b.dataset.cu].url)); } catch (err) { out.innerHTML = `<p class="dim">${esc(err.message)}</p>${links}`; } };
}
export async function findTool(tab = 'cafe') {
  const { places } = await api('/admin/find'); const pl = k => places.find(p => p.key === k);
  tool(tab, `<p class="dim">카페나 앱에서 본 이벤트는 단서로만 씁니다. 주최 측 원본을 찾아 그 주소를 담으면, 원본을 읽어 확인 대기에 넣어요. 글 내용은 옮기지 않아요.</p><div id="fd-b"></div>`); const body = $('#fd-b');
  if (tab === 'app') return appPanel(body, places);
  const keys = FIND_TABS[tab][1], off = keys.filter(k => !pl(k).ready), on = keys.filter(k => pl(k).ready); let refs = mem.get('jp_ref_cafes', REF_CAFES), last = [];
  body.innerHTML = `<form class="row" id="fd"><input name="q" placeholder="예: 연말 이벤트 스타벅스" aria-label="찾을 말" required><button class="btn act">찾기</button></form><div class="actions">${ASK.map(a => `<button class="btn ghost sm" data-a="${a}">${a}</button>`).join('')}</div>
    ${tab === 'cafe' ? `<div class="refs"><b>참고 카페</b><span id="rf"></span><form id="rf-f"><input name="n" placeholder="카페 이름 추가" maxlength="30" aria-label="참고 카페 이름"></form></div><label class="only"><input type="checkbox" id="rf-o"> 참고 카페 글만 보기</label>` : ''}
    ${off.length ? `<p class="dim">${[...new Set(off.map(k => pl(k).label))].join(', ')}는 검색 키가 없어 새 창으로 열어요. <b>.env</b>에 ${[...new Set(off.flatMap(k => pl(k).need))].join(', ')} 값을 넣고 서버를 다시 켜면 여기에서 바로 볼 수 있어요. 발급 방법은 docs/ADMIN.md에 있어요.</p>` : ''}<div id="fd-r"></div>`;
  const f = $('#fd'), out = $('#fd-r'), isRef = i => refs.some(n => flatName(i.from).includes(flatName(n)));
  const show = () => { const only = $('#rf-o')?.checked; let n = 0; const flatAll = [];
    out.innerHTML = last.map(r => { if (r.open) return `<h4>${esc(r.label)}</h4><p><a class="btn ghost sm" href="${esc(r.open)}" target="_blank" rel="noopener">${esc(r.label)}에서 찾기 ↗</a></p>`; if (r.error) return `<h4>${esc(r.label)}</h4><p class="dim">${esc(r.error)}</p>`;
      const l = only ? r.items.filter(isRef) : r.items; return `<h4>${esc(r.label)} ${l.length}개 <small class="dim">${esc(r.by)} 제공${tab === 'cafe' ? ` · 참고 카페 ${r.items.filter(isRef).length}개` : ''}</small></h4><ul>${l.map(i => { flatAll.push(i); return `<li class="ld"><div><a href="${esc(i.url)}" target="_blank" rel="noopener"><b>${esc(i.title)}</b></a>${tab === 'cafe' && isRef(i) ? ' <em>참고 카페</em>' : ''}<br>${esc(i.text)}<br><span class="dim">${esc([i.from, i.at].filter(Boolean).join(' · '))}</span></div><button class="btn ghost sm" data-c="${n++}" aria-expanded="false">원본 찾기</button></li>`; }).join('') || `<li class="dim">${only && r.items.length ? '참고 카페에서 올라온 글은 없어요' : '찾은 글이 없어요'}</li>`}</ul>`; }).join('');
    out.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { const li = b.closest('li'), was = li.nextElementSibling?.classList.contains('cl'); if (was) { li.nextElementSibling.remove(); b.setAttribute('aria-expanded', 'false'); return; } const x = document.createElement('li'); x.className = 'cl'; x.innerHTML = clueBox(flatAll[b.dataset.c].title); li.after(x); b.setAttribute('aria-expanded', 'true'); bindClue(x, tab, places); }); };
  const go = async () => { const q = f.q.value.trim(); if (!q) return f.q.focus(); if (on.length) out.textContent = '찾는 중이에요…';
    last = await Promise.all(keys.map(async k => { const p = pl(k); if (!p.ready) return { label: p.label, open: WEB[k](encodeURIComponent(q)) }; try { return await api(`/admin/find?at=${k}&q=${encodeURIComponent(q)}`); } catch (e) { return { label: p.label, error: e.message }; } })); show(); };
  f.onsubmit = e => { e.preventDefault(); go(); }; body.querySelectorAll('[data-a]').forEach(b => b.onclick = () => { f.q.value = b.dataset.a; go(); }); f.q.focus();
  if (tab === 'cafe') { const paint = () => { $('#rf').innerHTML = refs.map((n, i) => `<button class="btn ghost sm" data-rx="${i}" aria-label="${esc(n)} 빼기">${esc(n)} ×</button>`).join(''); document.querySelectorAll('[data-rx]').forEach(b => b.onclick = () => { refs = refs.filter((_, i) => i !== +b.dataset.rx); save(); }); }; const save = () => { mem.set('jp_ref_cafes', refs); paint(); if (last.length) show(); };
    $('#rf-f').onsubmit = e => { e.preventDefault(); const n = e.target.n.value.trim(); if (flatName(n).length < 2) return; if (!refs.includes(n)) refs = [...refs, n]; e.target.reset(); save(); }; $('#rf-o').onchange = show; paint(); }
}
// 슈퍼투데이 같은 앱: 서버나 목록을 읽지 않는다. 사람이 앱에서 보고 고른 이벤트의 이름이나 원본 주소만 적는다
function appPanel(body, places) {
  let clues = mem.get('jp_clues', []);
  body.innerHTML = `<ol class="how"><li>앱에서 괜찮은 이벤트를 고릅니다.</li><li>앱의 참여 버튼을 누르면 주최 측 페이지가 열립니다. 응모하지 않아도 주소를 복사할 수 있어요.</li><li>복사한 주소를 아래에 넣습니다. 주소를 모르면 이벤트 이름만 적으세요.</li></ol>
    <textarea id="ap-t" placeholder="한 줄에 하나씩\nhttps://brand.co.kr/event/123\nOO은행 연말 퀴즈 이벤트" aria-label="이벤트 이름이나 주최 측 주소"></textarea><div class="row"><button class="btn act" id="ap-go">정리하기</button></div><p class="dim">필요한 것만 골라 적으세요. 다른 서비스의 목록을 통째로 옮기면 법적으로 문제가 될 수 있어서 한 번에 20줄까지만 받아요. 적은 이름은 이 브라우저에만 남아요.</p><div id="ap-r"></div><ul id="ap-l"></ul>`;
  const paint = () => { mem.set('jp_clues', clues); $('#ap-l').innerHTML = clues.map((c, i) => `<li class="cl"><div class="ch"><b>${esc(c)}</b><button class="btn ghost sm" data-cx="${i}">지우기</button></div>${clueBox(c)}</li>`).join('');
    document.querySelectorAll('#ap-l > li').forEach((li, i) => { const c = clues[i]; bindClue(li, 'app', places, () => { clues = clues.filter(x => x !== c); mem.set('jp_clues', clues); }); li.querySelector('[data-cx]').onclick = () => { clues = clues.filter(x => x !== c); paint(); }; }); };
  $('#ap-go').onclick = async e => { const lines = $('#ap-t').value.split('\n').map(s => s.trim()).filter(Boolean); if (!lines.length) return $('#ap-t').focus(); if (lines.length > 20) return toast('한 번에 20줄까지 넣을 수 있어요');
    const urls = [...new Set(lines.flatMap(l => l.match(/https?:\/\/[^\s"'<>]+/g) || []))], names = lines.map(l => l.replace(/https?:\S+/g, '').trim()).filter((l, i) => l.length >= 3 && !/https?:/.test(lines[i])).map(l => l.slice(0, 80));
    clues = [...new Set([...names, ...clues])].slice(0, 60); $('#ap-t').value = ''; paint(); if (urls.length) { e.target.disabled = true; await addUrls(urls, $('#ap-r'), 'app'); e.target.disabled = false; } };
  paint(); $('#ap-t').focus();
}
export async function watchTool() {
  const { items, ready, dropped } = await api('/admin/watch');
  tool('pages', `<p class="dim">브랜드나 기관의 이벤트 목록 주소를 등록하면 6시간마다 새 글을 찾아 확인 대기에 넣어요. robots.txt가 막은 곳은 읽지 않아요. 할인·판매 행사는 걸러서 아래에 따로 모아 둬요.</p>
    ${ready.length ? `<div class="row"><button class="btn act" id="w-ready">미리 시험해 본 ${ready.length}곳 등록</button><span class="dim">${ready.map(p => esc(p.name)).join(', ')}</span></div>` : ''}
    <form class="row" id="w-f"><input name="name" placeholder="이름 (예: OO은행)" maxlength="30"><input name="url" type="url" placeholder="https:// 이벤트 목록 주소" required><button class="btn act">등록</button></form>
    <ul>${items.map(w => `<li class="${w.last_error ? 'bad' : ''}"><div><b>${esc(w.name)}</b> <span class="dim">${w.last_checked ? `${ago(w.last_checked)} 확인 · 링크 ${w.last_links} · 지금까지 ${w.added}건 추가` : '아직 확인 전'}</span><br><a href="${esc(w.url)}" target="_blank" rel="noopener">${esc(w.url)}</a>${w.last_error ? `<br>${esc(w.last_error)}` : ''}</div><div class="actions"><button class="btn ghost sm" data-wc="${w.id}">지금 확인</button><button class="btn ghost sm" data-wd="${w.id}">빼기</button></div></li>`).join('') || '<li class="dim">등록한 페이지가 없어요</li>'}</ul><div id="w-r"></div>
    ${dropped.length ? `<details><summary>할인 행사라 거른 글 ${dropped.length}개</summary><ul>${dropped.map(d => `<li><div><b>${esc(d.title)}</b><br><a class="dim" href="${esc(d.url)}" target="_blank" rel="noopener">${esc(d.name)} 원본 보기</a></div><div class="actions"><button class="btn ghost sm" data-wk="${esc(d.url)}">응모형이에요</button></div></li>`).join('')}</ul></details>` : ''}`);
  if ($('#w-ready')) $('#w-ready').onclick = async () => { try { const r = await api('/admin/watch/ready', { body: {} }); toast(`${r.added}곳을 등록했어요. 30분 안에 처음 확인해요`); watchTool(); } catch (err) { toast(err.message); } };
  document.querySelectorAll('[data-wk]').forEach(b => b.onclick = async () => { b.disabled = true; try { const r = await api('/admin/bulk', { body: { text: b.dataset.wk } }); toast(`${ST[r.items[0].status]} · ${r.items[0].text}`); await hook.counts(); } catch (err) { toast(err.message); b.disabled = false; } });
  $('#w-f').onsubmit = async e => { e.preventDefault(); try { await api('/admin/watch', { body: Object.fromEntries(new FormData(e.target)) }); watchTool(); } catch (err) { toast(err.message); } };
  document.querySelectorAll('[data-wc]').forEach(b => b.onclick = async () => { b.disabled = true; b.textContent = '확인 중…'; try { const r = await api(`/admin/watch/${b.dataset.wc}/check`, { body: {} }); await watchTool(); $('#w-r').innerHTML = `<p>이벤트 링크 ${r.links}개 중 새로 ${r.added}건을 넣었어요.</p>${resultRows(r.results)}`; await hook.counts(); } catch (err) { toast(err.message); } });
  document.querySelectorAll('[data-wd]').forEach(b => b.onclick = async () => { await api(`/admin/watch/${b.dataset.wd}`, { method: 'DELETE' }); watchTool(); });
}
// 수집 상태: 어디서 언제 마지막으로 가져왔는지
export async function statusTool() {
  const [ov, runs] = await Promise.all([api('/admin/overview'), api('/admin/crawl-runs')]); const name = Object.fromEntries(ov.sources.map(s => [s.key, s.label]));
  const when = s => s.state === 'off' ? '꺼짐' : s.last_ok_min == null ? '기록 없음' : s.last_ok_min < 1 ? '방금' : s.last_ok_min < 60 ? `${s.last_ok_min}분 전` : `${Math.round(s.last_ok_min / 60)}시간 전`;
  tool('status', `<p class="dim">${ov.interval_min ? `${Math.max(10, ov.interval_min)}분마다 저절로 가져와요.` : '자동 수집이 꺼져 있어요. .env의 CRAWL_INTERVAL_MIN 값을 확인해 주세요.'} 공개 목록은 하루 두 번, 공식 페이지는 6시간에 한 번 봐요.</p><div class="actions"><button class="btn act" id="crawl">지금 가져오기</button><button class="btn ghost" id="openl">공개 목록 다시 읽기</button></div>
    <ul>${ov.sources.map(s => `<li class="${s.state === 'error' ? 'bad' : ''}"><div><i class="dot ${s.state}"></i> <b>${esc(s.label)}</b> <span class="dim">${when(s)}${s.last_fetched != null ? ` · ${s.last_fetched}건 읽음` : ''}</span>${s.last_error ? `<br>${esc(s.last_error)}` : ''}</div></li>`).join('')}</ul>
    <details><summary>최근 수집 기록</summary><ul>${runs.items.map(r => `<li><div>${esc(name[r.source] || r.source)} <span class="dim">${ago(r.finished_at)} · 읽음 ${r.fetched ?? 0} · 새 글 ${r.inserted ?? 0}${r.error ? ` · ${esc(r.error)}` : ''}</span></div></li>`).join('') || '<li class="dim">기록이 없어요</li>'}</ul></details>`);
  $('#crawl').onclick = act(async e => { e.target.disabled = true; e.target.textContent = '가져오는 중…'; try { const r = await api('/admin/crawl', { body: {} }); toast(r.skipped ? '이미 가져오는 중이에요' : `가져왔어요 · 이벤트 새 글 ${r.results?.find(x => x.source === 'ppomppu:event2')?.inserted ?? 0}건`); } finally { await hook.counts(); statusTool(); } });
  $('#openl').onclick = act(async e => { e.target.disabled = true; try { await api('/admin/openlist', { body: {} }); toast('공개 목록을 다시 읽었어요'); } finally { await hook.counts(); statusTool(); } });
}
