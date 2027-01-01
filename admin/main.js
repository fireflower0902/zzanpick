// 짠픽 운영자 화면: 메뉴, 로그인, 오늘·신고·짠내존·공지·회원·기록·설정 (docs/ADMIN.md)
import { $, $$, api, esc, toast, act, ago, kst, md, dday, hook, head, none } from './lib.js';
import { viewEvents, viewWrite, dirty } from './events.js';
import { findTool, bulkTool, watchTool, mapTool, ytTool, autoTool, statusTool } from './find.js';
const main = $('#main'); let me = null, ov = null, APP = '';
const NAV = [['', '오늘'], ['events', '이벤트', c => c.pending + c.draft], ['find', '찾아오기'], ['reports', '신고·고칠 점', c => c.reports + c.fixes], ['shops', '짠내존', c => c.places], ['notice', '공지'], ['members', '회원'], ['logs', '기록'], ['settings', '설정']];
function paintNav() { const cur = location.hash.replace(/^#\/?/, '').split(/[/?]/)[0]; $('#nav').innerHTML = NAV.map(([k, l, n]) => { const c = ov && n ? n(ov.counts) : 0; return `<a href="#/${k}" ${k === cur || (k === 'events' && cur === 'write') ? 'aria-current="page"' : ''}>${l}${c ? `<span class="num">${c}</span>` : ''}</a>`; }).join(''); $('#nav [aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' }); }
hook.counts = async () => { ov = await api('/admin/overview'); paintNav(); return ov; };
const link = h => `${APP}/${h}`, out = (h, t) => `<a href="${esc(link(h))}" target="_blank" rel="noopener">${t}</a>`;
const form = (el, fn) => el.onsubmit = act(async e => { e.preventDefault(); const b = el.querySelector('button:not([type=button])'); b.disabled = true; try { await fn(Object.fromEntries(new FormData(el))); } finally { b.disabled = false; } });

// ── 로그인 ──
hook.login = () => viewLogin();
function viewLogin(setup) {
  $('#side').hidden = true; document.body.classList.add('login');
  main.innerHTML = `<form class="lg" id="lg"><b class="mk">짠픽 운영자</b><h1>${setup ? '비밀번호 정하기' : '로그인'}</h1>${setup ? '<p>정하고 나면 이 화면은 로그인해야만 열려요. 잊으면 되찾을 방법이 없으니 꼭 적어 두세요.</p>' : ''}<label>이름<input name="name" autocomplete="username" required minlength="2" maxlength="20"></label><label>비밀번호<input name="password" type="password" autocomplete="${setup ? 'new-password' : 'current-password'}" required ${setup ? 'minlength="10"' : ''}></label>${setup ? '<label>비밀번호 한 번 더<input name="again" type="password" autocomplete="new-password" required></label><small>10자 이상</small>' : ''}<button class="btn act">${setup ? '정하기' : '로그인'}</button>${setup ? '<a href="#/settings" class="btn ghost">나중에</a>' : ''}</form>`;
  form($('#lg'), async v => { if (setup && v.password !== v.again) throw new Error('비밀번호 두 개가 달라요'); await api(setup ? '/admin/setup' : '/admin/login', { body: v }); await start(); if (setup) location.hash = '#/'; }); $('#lg input').focus();
}

// ── 오늘 ──
async function viewToday() {
  const [d, o] = await Promise.all([api('/admin/desk'), hook.counts()]), c = o.counts, bad = o.sources.filter(s => s.state === 'error'), stale = o.sources.filter(s => s.state === 'stale');
  const job = (n, text, to, hot) => n ? `<li><a href="${to}"><b class="num ${hot ? 'hot' : ''}">${n}</b><span>${text}</span></a></li>` : '';
  const jobs = [job(c.urgent, '이틀 안에 마감되는 확인 대기', '#/events/pending', 1), job(c.pending - c.urgent, '그 밖의 확인 대기', '#/events/pending'), job(d.reports, '신고된 글', '#/reports', 1), job(c.fixes, '회원이 알려 준 고칠 점', '#/reports'), job(c.places, '짠내존 가게 제보', '#/shops'), job(c.issues, '게시 중인데 손볼 이벤트', '#/events/live', 1), job(d.announce.length, '발표가 났는데 발표 페이지가 없는 이벤트', '#/events/ended'), job(c.draft, '쓰다 만 이벤트', '#/events/draft'), job(bad.length, `가져오지 못한 곳: ${bad.map(s => esc(s.label)).join(', ')}`, '#/find/status', 1)].join('');
  const list = (l, f, no) => l.length ? `<ul class="mini">${l.map(f).join('')}</ul>` : none(no), ev = (e, right, tab) => `<li><a href="#/events/${tab}/${e.id}">${esc(e.title)}</a><span class="num">${right}</span></li>`;
  main.innerHTML = `${head('오늘', `${+d.today.slice(5, 7)}월 ${+d.today.slice(8)}일 ${'일월화수목금토'[new Date(d.today).getUTCDay()]}요일` + (d.notice ? ` · 지금 보이는 공지: ${esc(d.notice.text)}` : ''), '<a class="btn act" href="#/write">이벤트 새로 쓰기</a>')}
    ${me.has_account || me.signed ? '' : `<p class="note warn wide">아직 비밀번호가 없어요. 지금은 이 컴퓨터에서만 열려요. ${me.can_setup ? '<a href="#/setup">비밀번호 정하기</a>' : ''}</p>`}
    <div class="today"><div><section class="panel"><h2>할 일</h2>${jobs ? `<ul class="jobs">${jobs}</ul>` : none('밀린 일이 없어요.')}</section>
    <section class="panel"><h2>곧 올라갈 예약</h2>${list(d.scheduled, e => ev(e, kst(e.publish_at), 'scheduled'), '예약한 이벤트가 없어요.')}</section>
    <section class="panel"><h2>일주일 동안 많이 간 이벤트</h2>${list(d.top, e => ev(e, `${e.n}번`, 'live'), '아직 기록이 없어요.')}</section></div>
    <div><section class="panel"><h2>오늘 고객 화면</h2><dl class="nums">${[['게시 중', c.live], ['응모하러 간 횟수', d.visits], ['가계부 쓴 사람', d.spend], ['새 글', d.posts], ['새 회원', d.joined], ['전체 회원', d.members]].map(([k, v]) => `<div><dt>${k}</dt><dd class="num">${v.toLocaleString()}</dd></div>`).join('')}</dl></section>
    <section class="panel"><h2>내일까지 마감</h2>${list(d.closing, e => ev(e, dday(e.deadline, d.today).label === '오늘' ? '오늘' : '내일', 'live'), '없어요.')}</section>
    <section class="panel"><h2>최근 한 일</h2>${list(d.logs, l => `<li><span>${esc(l.act)} ${esc(l.target || '')}</span><span>${ago(l.at)}</span></li>`, '기록이 없어요.')}</section></div></div>
    ${stale.length ? `<p class="dim foot">한 시간 넘게 새로 읽지 않은 곳: ${stale.map(s => esc(s.label)).join(', ')} · <a href="#/find/status">수집 상태</a></p>` : ''}`;
}

// ── 신고·고칠 점 ──
async function viewReports() {
  const [{ items }, fx] = await Promise.all([api('/admin/reports'), api('/admin/fixes'), hook.counts()]);
  main.innerHTML = `${head('신고·고칠 점', '세 사람이 신고하면 저절로 숨겨져요. 여기에서 되살리거나 숨깁니다.')}<div class="tool"><h2>신고 ${items.length}</h2><ul>${items.map((r, i) => `<li><div><b>${r.kind}</b> ${r.hidden ? '<span class="chip bad">지금 숨겨짐</span>' : '<span class="chip">지금 보임</span>'} <span class="chip warn">신고 ${r.n}</span><p class="qt">${esc(r.text || '(내용 없음)')}${r.more ? `<br><span class="dim">${esc(r.more.slice(0, 200))}</span>` : ''}</p><span class="dim">${esc(r.reasons || '이유 안 적음')} · ${ago(r.at)}${r.nickname ? ` · 쓴 사람 <a href="#/members?q=${encodeURIComponent(r.nickname)}">${esc(r.nickname)}</a>` : ''}${r.hidden ? '' : ` · ${out(r.link, '고객 화면에서 보기')}`}</span></div><div class="actions"><button class="btn danger sm" data-r="${i}" data-a="hide">${r.hidden ? '숨긴 채로 두기' : '숨기기'}</button><button class="btn ghost sm" data-r="${i}" data-a="keep">${r.hidden ? '문제없음, 되살리기' : '문제없음'}</button></div></li>`).join('') || '<li class="dim">들어온 신고가 없어요</li>'}</ul>
    <h2>회원이 알려 준 고칠 점 ${fx.items.length}</h2><p class="dim">원본을 보고 맞으면 반영하세요. 알려 준 사람에게 3P가 가요.</p><ul>${fx.items.map(f => `<li><div><b>${esc(f.label)}</b> ${f.current != null ? `${esc(f.current)} → ` : ''}<b>${esc(f.value || '')}</b><br>${esc(f.title)} · ${esc(f.nickname)} · <a href="${esc(f.link)}" target="_blank" rel="noopener">원본 보기</a></div><div class="actions"><button class="btn act sm" data-fx="${f.id}" data-ok="1">반영</button><button class="btn ghost sm" data-fx="${f.id}">무시</button></div></li>`).join('') || '<li class="dim">확인할 것이 없어요</li>'}</ul></div>`;
  $$('[data-r]').forEach(b => b.onclick = act(async () => { const r = items[b.dataset.r]; await api('/admin/reports', { body: { type: r.type, id: r.id, act: b.dataset.a } }); toast(b.dataset.a === 'hide' ? '숨겼어요' : '그대로 보이게 했어요'); viewReports(); }));
  $$('[data-fx]').forEach(b => b.onclick = act(async () => { await api(`/admin/fixes/${b.dataset.fx}`, { body: { accept: !!b.dataset.ok } }); toast(b.dataset.ok ? '반영했어요' : '무시했어요'); viewReports(); }));
}

// ── 짠내존 ──
async function viewShops(q) {
  const { items } = await api('/admin/places'); await hook.counts(); const at = q.get('at') || '', word = q.get('q') || '';
  main.innerHTML = `${head('짠내존', '제보를 확인하고, 이미 올라간 가게의 메뉴·종류를 고쳐요.')}<div class="tool"><h2>가게 제보 ${items.length}</h2><ul>${items.map(p => `<li><div><b>${esc(p.name)}</b> ${esc(p.cat)} · ${p.menus.map(m => `${esc(m[0])} ${m[1].toLocaleString()}원`).join(', ')}<br>${esc(p.addr || `${p.sido} ${p.sigungu} (주소 안 적음)`)}${p.memo ? ` · ${esc(p.memo)}` : ''} · ${esc(p.nickname || '')}<br><a href="https://map.naver.com/p/search/${encodeURIComponent(`${p.sigungu} ${p.name}`)}" target="_blank" rel="noopener">네이버지도에서 찾기</a> · <a href="https://map.kakao.com/link/map/${encodeURIComponent(p.name)},${p.lat},${p.lng}" target="_blank" rel="noopener">찍은 위치 보기</a></div><div class="actions"><button class="btn act sm" data-pl="${p.id}" data-ok="1">올리기</button><button class="btn ghost sm" data-pl="${p.id}">안 올림</button></div></li>`).join('') || '<li class="dim">확인할 제보가 없어요</li>'}</ul>
    <h2>가게 찾아 고치기</h2><form class="row" id="sf"><input name="q" type="search" placeholder="가게 이름이나 동네 (예: 종로 국밥)" value="${esc(word)}" aria-label="가게 이름이나 동네"><button class="btn act">찾기</button></form><div class="actions">${[['user', '회원이 올린 가게'], ['fixed', '고친 적 있는 가게'], ['hidden', '숨긴 가게']].map(([k, l]) => `<a class="btn ghost sm" href="#/shops?at=${k}" ${at === k ? 'aria-current="page"' : ''}>${l}</a>`).join('')}</div><div id="sr"></div></div>`;
  $$('[data-pl]').forEach(b => b.onclick = act(async () => { await api(`/admin/places/${b.dataset.pl}`, { body: { accept: !!b.dataset.ok } }); toast(b.dataset.ok ? '지도에 올렸어요' : '올리지 않았어요'); viewShops(q); }));
  form($('#sf'), async v => { const h = `#/shops?q=${encodeURIComponent(v.q.trim())}`; if (location.hash === h) viewShops(new URLSearchParams(h.split('?')[1])); else location.hash = h; });
  if (!word && !at) return; const r = await api(`/admin/shops?q=${encodeURIComponent(word)}&at=${at}`); if (!$('#sr')) return;
  $('#sr').innerHTML = `<p class="dim">${r.items.length === 40 ? '먼저 40곳만 보여 드려요. 이름이나 동네를 더 적어 보세요.' : `${r.items.length}곳`}</p><ul>${r.items.map((p, i) => `<li class="blk"><div class="ch"><div><b>${esc(p.name)}</b> ${p.hidden ? '<span class="chip bad">숨김</span>' : ''}${p.fixed_at ? '<span class="chip good">고침</span>' : ''}<br><span class="dim">${esc(p.addr || `${p.sido} ${p.sigungu}`)} · ${p.source === 'user' ? '회원 제보' : '착한가격업소'}</span><br>${p.menus.map(m => `${esc(m[0])} ${m[1].toLocaleString()}원`).join(', ')}</div><div class="actions"><select data-k="${i}" aria-label="${esc(p.name)} 종류"><option value="">자동 분류${p.pick ? '' : `: ${esc(r.kinds.find(k => k.key === p.kind)?.name || '없음')}`}</option>${r.kinds.map(k => `<option value="${k.key}" ${p.pick === k.key ? 'selected' : ''}>${esc(k.name)}</option>`).join('')}</select><button class="btn ghost sm" data-m="${i}">메뉴 고치기</button><button class="btn ghost sm" data-h="${i}">${p.hidden ? '다시 보이기' : '숨기기'}</button></div></div><div data-e="${i}"></div></li>`).join('') || '<li class="dim">찾은 가게가 없어요</li>'}</ul>`;
  const put = act(async (p, body, msg) => { await api(`/admin/shops/${p.id}`, { body }); toast(msg); viewShops(q); });
  $$('[data-k]').forEach(s => s.onchange = () => put(r.items[s.dataset.k], { pick: s.value || null }, '종류를 바꿨어요')); $$('[data-h]').forEach(b => b.onclick = () => { const p = r.items[b.dataset.h]; put(p, { hidden: !p.hidden }, p.hidden ? '다시 보이게 했어요' : '지도에서 숨겼어요'); });
  $$('[data-m]').forEach(b => b.onclick = () => { const p = r.items[b.dataset.m], box = $(`[data-e="${b.dataset.m}"]`); if (box.innerHTML) return void (box.innerHTML = ''); box.innerHTML = `<form class="col"><label>한 줄에 메뉴 하나, 끝에 값<textarea name="t">${esc(p.menus.map(m => m.join(' ')).join('\n'))}</textarea></label><button class="btn act sm">저장</button></form>`;
    form(box.firstChild, async v => { const menus = v.t.split('\n').map(l => l.trim()).filter(Boolean).map(l => { const m = l.match(/^(.+?)\s+([\d,]+)\s*원?$/); if (!m) throw new Error(`"${l}" 에서 값을 못 읽었어요. 이름 뒤에 한 칸 띄고 숫자를 적어 주세요`); return [m[1], +m[2].replaceAll(',', '')]; }); await api(`/admin/shops/${p.id}`, { body: { menus } }); toast('메뉴를 고쳤어요'); viewShops(q); }); });
}

// ── 공지 ──
async function viewNotice() {
  const { items, today } = await api('/admin/announce'), next = new Date(Date.parse(today) + 6 * 864e5).toISOString().slice(0, 10), st = x => x.off_at ? '내림' : x.until_day < today ? '끝남' : x.from_day > today ? '기다리는 중' : '보이는 중', liveId = items.find(x => st(x) === '보이는 중')?.id;
  main.innerHTML = `${head('공지', '고객 홈 맨 위에 한 줄로 보여요. 여러 개면 가장 나중에 올린 것 하나만 보여요.')}<div class="tool"><form class="col" id="nf"><label>공지 <input name="text" maxlength="60" required placeholder="예: 크리스마스 이벤트 12개를 모았어요"></label><label>누르면 갈 곳 <small>선택</small><input name="link" placeholder="#/events?prize=coffee 또는 https://"></label><div class="two"><label>시작<input type="date" name="from_day" value="${today}" required></label><label>끝<input type="date" name="until_day" value="${next}" min="${today}" required></label></div><button class="btn act">공지 올리기</button></form>
    <ul>${items.map(x => `<li><div><b>${esc(x.text)}</b> <span class="chip ${x.id === liveId ? 'good' : ''}">${st(x) === '보이는 중' && x.id !== liveId ? '새 공지에 가려짐' : st(x)}</span><br><span class="dim">${md(x.from_day)}~${md(x.until_day)}${x.link ? ` · ${esc(x.link)}` : ''}</span></div>${['내림', '끝남'].includes(st(x)) ? '' : `<button class="btn ghost sm" data-n="${x.id}">내리기</button>`}</li>`).join('') || '<li class="dim">올린 공지가 없어요</li>'}</ul></div>`;
  form($('#nf'), async v => { await api('/admin/announce', { body: v }); toast('공지를 올렸어요'); viewNotice(); }); $$('[data-n]').forEach(b => b.onclick = act(async () => { await api(`/admin/announce/${b.dataset.n}/off`, { body: {} }); toast('공지를 내렸어요'); viewNotice(); }));
}

// ── 회원 ──
async function viewMembers(q) {
  const at = q.get('at') || '', word = q.get('q') || '', d = await api(`/admin/members?q=${encodeURIComponent(word)}&at=${at}`), today = ov?.today || '';
  main.innerHTML = `${head('회원', `모두 ${d.total.toLocaleString()}명. 가계부와 응모 내용은 운영자에게도 보이지 않아요.`)}<div class="tool"><form class="row" id="mf"><input name="q" type="search" placeholder="닉네임" value="${esc(word)}" aria-label="닉네임"><button class="btn act">찾기</button></form><div class="actions">${[['', '새로 온 순'], ['reported', '신고 많은 순'], ['stopped', '글쓰기 멈춘 회원']].map(([k, l]) => `<a class="btn ghost sm" href="#/members${k ? `?at=${k}` : ''}" ${at === k ? 'aria-current="page"' : ''}>${l}</a>`).join('')}</div>
    <ul>${d.items.map((u, i) => { const stop = u.stopped_until > today; return `<li class="blk"><div class="ch"><div><b>${esc(u.nickname)}</b> ${stop ? `<span class="chip bad">${u.stopped_until > '2030' ? '계속' : md(u.stopped_until) + '까지'} 글쓰기 멈춤</span>` : ''}${u.reported ? `<span class="chip warn">신고 ${u.reported}</span>` : ''}<br><span class="dim">${ago(u.created_at)} 가입 · 제보 ${u.tips}건 중 ${u.tips_ok}건 게시 · 글 ${u.posts} · 댓글 ${u.comments} · ${u.points.toLocaleString()}P${stop ? ` · 이유: ${esc(u.stop_reason || '')}` : ''}</span></div><button class="btn ghost sm" data-s="${i}">${stop ? '멈춤 풀기' : '글쓰기 멈추기'}</button></div><div data-sf="${i}"></div></li>`; }).join('') || '<li class="dim">찾은 회원이 없어요</li>'}</ul></div>`;
  form($('#mf'), async v => { const h = `#/members?q=${encodeURIComponent(v.q.trim())}`; if (location.hash === h) viewMembers(new URLSearchParams(h.split('?')[1])); else location.hash = h; });
  $$('[data-s]').forEach(b => b.onclick = act(async () => { const u = d.items[b.dataset.s], box = $(`[data-sf="${b.dataset.s}"]`); if (u.stopped_until > today) { await api(`/admin/members/${u.id}/stop`, { body: { days: 0 } }); toast('다시 글을 쓸 수 있어요'); return viewMembers(q); } if (box.innerHTML) return void (box.innerHTML = '');
    box.innerHTML = '<form class="row"><select name="days" aria-label="기간"><option value="1">하루</option><option value="7" selected>7일</option><option value="30">30일</option><option value="3650">계속</option></select><input name="reason" maxlength="60" required placeholder="이유 (회원에게 그대로 보여요)" aria-label="이유"><button class="btn danger">멈추기</button></form><p class="dim">글·댓글·제보·신고만 막혀요. 가계부와 응모함은 그대로 쓸 수 있어요.</p>'; form(box.firstChild, async v => { await api(`/admin/members/${u.id}/stop`, { body: v }); toast('글쓰기를 멈췄어요'); viewMembers(q); }); }));
}

async function viewLogs(q) {
  const word = q.get('q') || '', { items } = await api('/admin/logs?q=' + encodeURIComponent(word));
  main.innerHTML = `${head('기록', '누가 언제 무엇을 했는지 최근 200건')}<div class="tool"><form class="row" id="lf"><input name="q" type="search" placeholder="한 일, 이벤트 이름, #번호" value="${esc(word)}" aria-label="기록 찾기"><button class="btn act">찾기</button></form><table class="logs"><thead><tr><th>때</th><th>누가</th><th>한 일</th><th>무엇에</th></tr></thead><tbody>${items.map(l => `<tr><td class="num">${kst(l.at)}</td><td>${esc(l.who)}</td><td>${esc(l.act)}</td><td>${esc(l.target || '')}</td></tr>`).join('') || '<tr><td colspan="4" class="dim">기록이 없어요</td></tr>'}</tbody></table></div>`;
  form($('#lf'), async v => { location.hash = `#/logs?q=${encodeURIComponent(v.q.trim())}`; });
}

const mb = n => `${(n / 1048576).toFixed(1)}MB`;
async function viewSettings() {
  const s = await api('/admin/settings');
  main.innerHTML = `${head('설정')}<div class="tool"><h2>로그인</h2>${me.signed ? '<form class="col" id="pw"><label>지금 비밀번호<input name="old" type="password" autocomplete="current-password" required></label><label>새 비밀번호 <small>10자 이상</small><input name="password" type="password" autocomplete="new-password" minlength="10" required></label><button class="btn act">비밀번호 바꾸기</button></form>' : `<p>아직 비밀번호가 없어서 이 컴퓨터에서만 열려요. 다른 곳에서 쓰거나 배포하기 전에 정해 주세요.</p>${me.can_setup ? '<a class="btn act" href="#/setup">비밀번호 정하기</a>' : ''}`}
    <h2>자료 백업</h2><p class="dim">DB ${mb(s.db_size)} · 백업 ${s.backup_n}개. 이 컴퓨터의 data/backups에 저장돼요. 배포한 뒤에는 다른 곳에도 자동으로 복사해야 해요(docs/DEPLOY.md).</p><button class="btn act" id="bk">지금 백업</button><ul>${s.backups.map(b => `<li><div>${esc(b.name)} <span class="dim">${mb(b.size)} · ${ago(b.at)}</span></div></li>`).join('') || '<li class="dim">백업이 없어요</li>'}</ul>
    <h2>연결 키</h2><p class="dim">.env 파일에 넣고 서버를 다시 켜면 켜져요. 값은 여기에 보이지 않아요.</p><ul>${s.keys.map(k => `<li><div><i class="dot ${k.on ? 'ok' : 'off'}"></i> <b>${esc(k.name)}</b> <span class="dim">${k.on ? '켜짐' : `없음 · ${k.need.join(', ')}`}</span></div></li>`).join('')}</ul>
    <h2>서버</h2><p>${s.node} · 켠 지 ${s.up_min < 60 ? `${s.up_min}분` : `${Math.round(s.up_min / 60)}시간`} · ${s.crawl_min ? `${Math.max(10, s.crawl_min)}분마다 수집` : '자동 수집 꺼짐'}${s.demo ? ` · <span class="chip warn">시험용 회원 ${s.demo}명이 남아 있어요</span>` : ''}</p></div>`;
  $('#bk').onclick = act(async e => { e.target.disabled = true; try { const r = await api('/admin/backup', { body: {} }); toast(`백업했어요 · ${mb(r.size)}`); viewSettings(); } finally { e.target.disabled = false; } });
  if ($('#pw')) form($('#pw'), async v => { await api('/admin/password', { body: v }); $('#pw').reset(); toast('비밀번호를 바꿨어요. 다른 기기는 로그아웃됐어요'); });
}

// ── 주소 → 화면 ──
let turn = 0;
async function render() {
  const [path, qs] = (location.hash.slice(1) || '/').split('?'), [name = '', a, b] = path.split('/').filter(Boolean), q = new URLSearchParams(qs || ''), my = ++turn;
  if (name === 'setup' && me.can_setup) return viewLogin(true);
  document.body.className = ['events', 'write'].includes(name) ? 'wide' : ''; $('#side').hidden = false; paintNav(); scrollTo(0, 0);
  const V = { '': viewToday, events: () => viewEvents(a, b), write: () => viewWrite(q), find: async () => { await ({ paste: () => bulkTool(q.get('add') || ''), pages: watchTool, map: () => mapTool(), auto: autoTool, youtube: ytTool, status: statusTool }[a] || (() => findTool(['web', 'app'].includes(a) ? a : 'cafe')))(); hook.counts(); }, reports: viewReports, shops: () => viewShops(q), notice: viewNotice, members: () => viewMembers(q), logs: () => viewLogs(q), settings: viewSettings };
  try { await (V[name] || viewToday)(); } catch (e) { if (my === turn && !document.body.classList.contains('login')) main.innerHTML = `<p class="note error">${esc(e.message)}</p><button class="btn" id="re">다시 불러오기</button>`; if ($('#re')) $('#re').onclick = render; }
}
addEventListener('hashchange', render); addEventListener('beforeunload', e => { if (dirty()) e.preventDefault(); });
$('#out').onclick = act(async () => { await api('/admin/logout', { body: {} }); location.hash = '#/'; location.reload(); });
async function start() {
  me = await api('/admin/session'); APP = me.app; $('#app').href = APP; document.body.classList.remove('login');
  if (!me.name) return viewLogin(); $('#me').textContent = me.name; $('#out').hidden = !me.signed;
  const add = new URLSearchParams(location.search).get('add'); if (add) history.replaceState(null, '', `/#/find/paste?add=${encodeURIComponent(add)}`); await render(); if (!ov) hook.counts();
}
start().catch(e => { main.innerHTML = `<p class="note error">${esc(e.message)}</p>`; });
