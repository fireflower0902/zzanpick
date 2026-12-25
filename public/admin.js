// 짠픽 운영자 화면: 이벤트 원본 확인 (docs/ADMIN.md)
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SOURCE_LABEL = { 'ppomppu:event2': '뽐뿌 이벤트', user: '사용자 제보', admin: '운영자 등록', bulk: '링크 등록', cafe: '카페 단서', web: '검색 단서', app: '앱 단서', watch: '공식 페이지', openlist: '공개 목록', gov24: '정부24' };
const COMMUNITY = /ppomppu|ruliweb|clien|fmkorea|quasarzone|arca\.live|cafe\.naver|cafe\.daum/;
const FIELDS = ['title', 'host', 'benefit', 'winners', 'method', 'deadline', 'announce_date', 'announce_url', 'summary'];

const S = { req: 0, tab: 'pending', items: [], sel: null, ov: null, extracts: {}, form: null, busy: false };

async function api(path, { body, method } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  const tok = localStorage.getItem('jp_admin_token');
  if (tok) headers['X-Admin-Token'] = tok;
  const res = await fetch('/api' + path, { method: method || (body ? 'POST' : 'GET'), headers, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    const t = prompt('운영자 토큰을 입력해 주세요 (.env 의 ADMIN_TOKEN)');
    if (t) { localStorage.setItem('jp_admin_token', t); return api(path, { body, method }); }
  }
  if (!res.ok) throw new Error(data.error || `요청 실패 (${res.status})`);
  return data;
}
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('on'), 2200); }

const ago = iso => {
  if (!iso) return '';
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  return m < 60 ? `${Math.max(1, m)}분 전` : m < 1440 ? `${Math.round(m / 60)}시간 전` : `${Math.round(m / 1440)}일 전`;
};
const dday = (d, today) => {
  if (!d) return { label: '미정', sub: '' };
  const n = Math.round((Date.parse(d) - Date.parse(today)) / 86400000);
  return { label: n < 0 ? '종료' : n === 0 ? 'D-DAY' : `D-${n}`, sub: d.slice(5).replace('-', '/'), n };
};

// ── 현황 줄 ──
async function loadOverview() {
  S.ov = await api('/admin/overview');
  const { counts: c, sources, today } = S.ov;
  $('#today').textContent = today; $('#fixn').textContent = c.fixes || ''; $('#placen').textContent = c.places || '';
  const srcRows = sources.filter(s => s.kind === 'event' || s.kind === 'gov' || s.state !== 'ok').concat(sources.filter(s => !(s.kind === 'event' || s.kind === 'gov' || s.state !== 'ok')))
    .map(s => `<div title="${esc(s.last_error || '')}"><i class="dot ${s.state}"></i>${esc(s.label)} <span class="dim">${
      s.state === 'off' ? '꺼짐' : s.state === 'error' ? '오류' : s.last_ok_min == null ? '기록 없음' : s.last_ok_min < 1 ? '방금' : s.last_ok_min < 60 ? `${s.last_ok_min}분 전` : `${Math.round(s.last_ok_min / 60)}시간 전`}</span></div>`).join('');
  const stale = sources.some(s => s.state === 'stale' || s.state === 'error');
  $('#strip').innerHTML = `
    <button class="cell" data-tab="pending"><div class="k">확인 대기</div>
      <div class="v num">${c.pending}<small>급함 <span class="${c.urgent ? 'hot' : ''}">${c.urgent}</span> · 오늘 들어옴 ${c.new_today}</small></div></button>
    <button class="cell" data-tab="pending"><div class="k">오늘 처리</div>
      <div class="v num">${c.approved_today + c.rejected_today}<small>게시 ${c.approved_today} · 반려 ${c.rejected_today}</small></div></button>
    <button class="cell" data-tab="live"><div class="k">앱에 게시 중 (응모)</div>
      <div class="v num">${c.live}<small>3일 내 마감 ${c.live_closing} · 정부 ${c.live_gov}</small></div></button>
    <button class="cell" data-tab="live"><div class="k">점검 필요</div>
      <div class="v num"><span class="${c.issues ? 'bad' : ''}">${c.issues}</span><small>링크 미점검 ${c.link_unchecked}</small></div></button>
    <div class="cell src"><div class="k">수집 상태 ${stale ? `<span class="chip warn">${S.ov.interval_min ? '확인 필요' : '자동 수집 꺼짐'}</span>` : ''}</div><div class="srcs">${srcRows}</div></div>`;
  $('#strip').querySelectorAll('[data-tab]').forEach(b => b.onclick = () => setTab(b.dataset.tab));
  renderTabs();
}

function renderTabs() {
  const c = S.ov?.counts || {};
  const tabs = [['pending', '확인 대기', c.pending], ['live', '게시 중', c.live], ['rejected', '반려', '']];
  $('#tabs').innerHTML = tabs.map(([k, n, v]) => `<button role="tab" aria-selected="${S.tab === k}" data-k="${k}">${n}<span class="num">${v ?? ''}</span></button>`).join('');
  $('#tabs').querySelectorAll('button').forEach(b => b.onclick = () => setTab(b.dataset.k));
  if (S.tab === 'live') $('#tabs').appendChild(linkBtn);
}

// ── 목록 ──
async function setTab(tab) { S.tab = tab; S.sel = null; renderTabs(); await loadList(); }
async function loadList(keepSel) {
  const my = ++S.req, tab = S.tab;
  const d = await api('/admin/events?tab=' + tab);
  if (my !== S.req) return; // 그사이 탭을 바꿨으면 늦게 온 응답은 버린다
  S.items = d.items; S.today = d.today;
  if (!keepSel || !S.items.some(i => i.id === S.sel)) S.sel = visibleItems()[0]?.id ?? null;
  renderList(); openItem(S.sel);
}
function visibleItems() {
  const q = $('#q').value.trim().toLowerCase();
  const hideExp = $('#hide-expired').checked;
  return S.items.filter(i => (!q || `${i.title} ${i.raw_title || ''} ${i.host || ''}`.toLowerCase().includes(q)) && !(hideExp && S.tab === 'pending' && i.d_left != null && i.d_left < 0));
}
function renderList() {
  const items = visibleItems();
  if (!items.length) { $('#list').innerHTML = `<li class="empty">${S.tab === 'pending' ? '확인할 후보가 없어요. 수고하셨어요.' : '없어요'}</li>`; return; }
  $('#list').innerHTML = items.map(i => {
    const meta = S.tab === 'pending'
      ? [SOURCE_LABEL[i.source] || i.source, i.reporter ? `제보 ${esc(i.reporter)}` : '', ago(i.posted_at),
         ...(i.missing || []).map(m => `<span class="miss">${m} 없음</span>`)].filter(Boolean).join(' · ')
      : S.tab === 'live'
        ? [esc(i.host || '주최 없음'), `${dday(i.deadline, S.today).label}`, i.entry_count ? `응모 ${i.entry_count}` : '응모 0', i.win_count ? `당첨 ${i.win_count}` : ''].filter(Boolean).join(' · ')
        : [esc(i.reject_reason || ''), ago(i.reviewed_at)].join(' · ');
    const chips = S.tab === 'pending' ? i.reasons.map(r => `<span class="chip ${r.tone}">${esc(r.text)}</span>`).join('')
      : S.tab === 'live' ? i.issues.map(x => `<span class="chip ${x.level === 'bad' ? 'bad' : 'warn'}">${esc(x.text)}</span>`).join('') : '';
    return `<li class="item ${i.priority < 0 ? 'dim' : ''}" data-id="${i.id}" aria-current="${i.id === S.sel}">
      <div class="pri">${S.tab === 'pending' ? `<b class="num">${Math.round(i.priority)}</b>우선` : S.tab === 'live' ? `<b>${dday(i.deadline, S.today).label.replace('D-DAY', 'D0')}</b>` : ''}</div>
      <div><div class="t">${esc(S.tab === 'pending' ? (i.raw_title || i.title) : i.title)}</div>
        ${chips ? `<div class="chips">${chips}</div>` : ''}<div class="meta">${meta}</div></div></li>`;
  }).join('');
  $('#list').querySelectorAll('.item').forEach(li => li.onclick = () => select(+li.dataset.id));
}
function select(id) {
  S.sel = id;
  $('#list').querySelectorAll('.item').forEach(li => li.setAttribute('aria-current', +li.dataset.id === id));
  $('#list').querySelector(`[data-id="${id}"]`)?.scrollIntoView({ block: 'nearest' });
  openItem(id);
}

// ── 편집 ──
function initForm(item) {
  const f = { id: item?.id ?? null, link: '', conditions: new Set(Array.isArray(item?.conditions) ? item.conditions : (item?.conditions || '').split(',').filter(Boolean)), fields: {} };
  for (const k of FIELDS) {
    const v = item?.[k] ?? '';
    f.fields[k] = { value: v === null ? '' : String(v), src: v ? 'comm' : 'none', evidence: '', comm: v ? String(v) : '' };
  }
  if (item && item.review === 'approved') { f.link = item.link; for (const k of FIELDS) if (f.fields[k].value) f.fields[k].src = 'orig'; }
  // 사용자 제보 링크가 커뮤니티 글이 아니면 원본일 가능성이 높으니 미리 넣어 둔다
  else if (['user', 'bulk', 'watch', 'cafe', 'web', 'app'].includes(item?.source) && !COMMUNITY.test(item.link)) f.link = item.link;
  if (item?.title && item.review === 'pending') f.fields.title.value = item.title;
  // 한 줄 설명은 우리 말로 새로 쓴다. 커뮤니티 글 요약은 '발견한 글'에서만 보여준다
  if (item && item.review !== 'approved') Object.assign(f.fields.summary, { value: '', src: 'none', comm: '' });
  return f;
}
function openItem(id) {
  const item = S.items.find(i => i.id === id);
  if (!item && S.tab !== 'new') { $('#editor').innerHTML = `<div class="skeleton">왼쪽 목록에서 후보를 고르세요. <kbd>J</kbd> <kbd>K</kbd> 로 이동할 수 있어요.</div>`; return; }
  S.form = initForm(item);
  const ex = item && S.extracts[item.id];
  if (ex) applyExtract(ex, false);
  renderEditor(item);
}

function renderEditor(item) {
  const f = S.form;
  const mode = !item ? 'new' : item.review;
  const today = S.today || S.ov?.today;
  const ex = item ? S.extracts[item.id] : S.extracts.new;
  const q = encodeURIComponent([f.fields.host.value, (item?.title || f.fields.title.value)].filter(Boolean).join(' ').slice(0, 60));
  const urls = item?.found_urls || [];

  const foundPanel = !item ? '' : `
  <div class="panel found"><h3>발견한 글 <span class="dim">${esc(SOURCE_LABEL[item.source] || item.source)}${item.reporter ? ` · ${esc(item.reporter)}` : ''}</span></h3><div class="pb">
    <div class="raw">${esc(item.raw_title || item.title)}</div>
    ${item.summary ? `<div class="sum">${esc(item.summary)}</div>` : ''}
    <div class="facts num"><span>올라옴 ${ago(item.posted_at)}</span>${item.views ? `<span>조회 ${item.views.toLocaleString()}</span>` : ''}
      ${item.dup ? `<span class="chip bad">비슷한 ${item.dup.review === 'approved' ? '게시물' : '후보'} #${item.dup.id}: ${esc(item.dup.title)}</span>` : ''}
      ${item.reject_reason ? `<span class="chip bad">반려: ${esc(item.reject_reason)}</span>` : ''}</div>
    <div class="actions">
      ${item.found_link && item.found_link !== item.link ? `<a class="btn ghost sm" href="${esc(item.found_link)}" target="_blank" rel="noopener">커뮤니티 원글 ↗</a>` : item.review !== 'approved' ? `<a class="btn ghost sm" href="${esc(item.link)}" target="_blank" rel="noopener">원글 ↗</a>` : ''}
      <a class="btn ghost sm" href="https://search.naver.com/search.naver?query=${q}" target="_blank" rel="noopener">네이버 검색 ↗</a>
      <a class="btn ghost sm" href="https://www.google.com/search?q=${q}" target="_blank" rel="noopener">구글 검색 ↗</a>
      <a class="btn ghost sm" href="https://www.instagram.com/explore/search/keyword/?q=${q}" target="_blank" rel="noopener">인스타 검색 ↗</a>
    </div>
    ${urls.length ? `<div class="actions"><span class="dim" style="align-self:center">글 속 링크</span>${urls.map(u => `<button class="chip good" data-url="${esc(u)}">${esc(u.replace(/^https?:\/\//, '').slice(0, 48))}</button>`).join('')}</div>` : ''}
  </div></div>`;

  const livePanel = item && item.review === 'approved' ? `
  <div class="panel"><h3>게시 중 상태</h3><div class="pb livebox num">
    <span>마감 <b>${dday(item.deadline, today).label}</b></span><span>응모 표시 <b>${item.entry_count ?? 0}</b></span><span>당첨 <b>${item.win_count ?? 0}</b></span>
    <span>신고 <b>${item.report_count ?? 0}</b></span><span>링크 <b>${{ ok: '정상', dead: '깨짐', blocked: '자동 점검 불가' }[item.link_status] || '미점검'}</b>${item.link_checked_at ? ` <span class="dim">${ago(item.link_checked_at)}</span>` : ''}</span>
    <span>게시 <b>${ago(item.reviewed_at)}</b></span>
  </div></div>` : '';

  const notes = ex ? `<div class="notes">${ex.notes.map(n => `<div class="note ${n.level}">${esc(n.text)}</div>`).join('')}
      ${ex.ok && !ex.manual ? `<div class="note info">원본에서 찾은 값을 아래에 채웠어요. 초록 '원본' 표시 칸은 근거 문장을 보고 확인만 하면 돼요.</div>` : ''}</div>
      ${ex.final_url ? `<div class="fetchinfo">${ex.http_status ? `HTTP ${ex.http_status} · ` : ''}${ex.text_len != null ? `본문 ${ex.text_len.toLocaleString()}자 · ` : ''}<a href="${esc(ex.final_url)}" target="_blank" rel="noopener">${esc(ex.final_url)}</a></div>` : ''}` : '';

  const fld = (k, label, input, wide) => {
    const x = f.fields[k];
    const srcTag = { orig: '<span class="src orig">원본</span>', comm: '<span class="src comm">커뮤니티 추정</span>', none: '<span class="src none">없음</span>', edit: '<span class="src comm">직접 입력</span>' }[x.src];
    const was = x.src === 'orig' && x.comm && x.comm !== x.value ? ` <span class="was">· 커뮤니티 값: ${esc(x.comm)}</span>` : '';
    return `<div class="f ${wide ? 'wide' : ''}"><label for="f-${k}">${label}${srcTag}</label>${input}
      ${x.evidence || was ? `<div class="ev">${x.evidence ? `근거 <q>${esc(x.evidence)}</q>` : ''}${was}</div>` : ''}${k === 'deadline' || k === 'winners' ? cands(k) : ''}</div>`;
  };
  const inp = (k, type = 'text', attrs = '') => `<input id="f-${k}" data-k="${k}" type="${type}" value="${esc(f.fields[k].value)}" ${attrs} class="${f.fields[k].value ? '' : 'empty-v'}">`;
  const cands = k => {
    const list = ex?.candidates?.[k] || [];
    if (list.length < 2) return '';
    return `<div class="cands">${list.slice(0, 6).map(c => `<button class="chip" data-cand="${k}" data-v="${c.value}" title="${esc(c.line)}" aria-pressed="${String(c.value) === f.fields[k].value}">${k === 'deadline' ? c.value.slice(5).replace('-', '/') : c.value + '명'}</button>`).join('')}</div>`;
  };
  const methods = S.ov?.methods || ['추첨', '선착순', '전원', '신청', '기타'];
  const conds = S.ov?.conditions || [];
  const condEv = Object.fromEntries((ex?.conditions || []).map(c => [c.name, c.line]));

  const dd = dday(f.fields.deadline.value, today);
  const metaBits = [f.fields.host.value, f.fields.method.value, f.fields.benefit.value && (f.fields.benefit.value + (f.fields.winners.value ? ` ${f.fields.winners.value}명` : ''))].filter(Boolean);

  $('#editor').innerHTML = `<div class="ed-body">
    ${foundPanel}${livePanel}
    <div class="panel"><h3>원본 URL <span class="dim">주최 측 공식 페이지·게시물</span></h3><div class="pb">
      <div class="urlrow"><input id="url" type="url" placeholder="https:// 원본 주소를 붙여넣고 Enter" value="${esc(f.link)}" aria-label="원본 URL">
        <button class="btn ghost" id="btn-fetch" ${S.busy ? 'disabled' : ''}>${S.busy ? '불러오는 중…' : '불러오기'}</button></div>
      ${notes}
    </div></div>
    <div class="panel"><h3>앱에 올릴 내용</h3><div class="pb grid">
      ${fld('title', '제목', inp('title', 'text', 'maxlength="80"'), true)}
      ${fld('host', '주최', inp('host', 'text', 'maxlength="30"'))}
      ${fld('benefit', '경품', inp('benefit', 'text', 'maxlength="40" placeholder="예: 스타벅스 아메리카노"'))}
      ${fld('deadline', '마감일', inp('deadline', 'date'))}
      ${fld('winners', '당첨 인원', inp('winners', 'number', 'min="0" placeholder="명"'))}
      ${fld('method', '방식', `<div class="seg" role="group" aria-label="방식">${methods.map(m => `<button type="button" data-method="${m}" aria-pressed="${f.fields.method.value === m}">${m}</button>`).join('')}</div>`)}
      ${fld('announce_date', '발표일', inp('announce_date', 'date'))}
      ${fld('announce_url', '발표 페이지 <span class="dim" style="font-weight:500">발표가 난 뒤 넣기</span>', inp('announce_url', 'url', 'placeholder="https://"'), true)}
      <div class="f wide"><label>참여 조건 <span class="dim" style="font-weight:500">원본에서 찾은 건 미리 눌러 둬요</span></label>
        <div class="conds">${conds.map(c => `<button type="button" class="${c === '구매 조건' ? 'money' : ''}" data-cond="${c}" aria-pressed="${f.conditions.has(c)}" title="${esc(condEv[c] || '')}">${c}</button>`).join('')}</div>
        ${Object.keys(condEv).length ? `<div class="ev">${Object.entries(condEv).map(([n, l]) => `${n}: <q>${esc(l)}</q>`).join('<br>')}</div>` : ''}</div>
      ${fld('summary', '한 줄 설명 <span class="dim" style="font-weight:500">선택 · 우리 말로 짧게</span>', `<textarea id="f-summary" data-k="summary" maxlength="200">${esc(f.fields.summary.value)}</textarea>`, true)}
    </div></div>
    <div class="panel"><h3>앱 미리보기 <span class="dim">응모 목록 한 줄</span></h3><div class="pb">
      <div class="preview"><div><div class="pt">${esc(f.fields.title.value || '제목 없음')}</div>
        <div class="pm">${esc(metaBits.join(' · '))}${f.conditions.has('구매 조건') ? ' · <span class="warnm">구매 조건</span>' : ''}</div></div>
        <div class="pd num">${dd.label}<small>${dd.sub}</small></div></div>
    </div></div>
  </div>
  <div class="bar">
    ${mode === 'rejected' ? `<button class="btn ghost" id="btn-reopen">다시 확인 대기로</button>` : mode === 'new' ? '' : `
      <select id="reason" aria-label="반려 이유">${(S.ov?.reject_reasons || []).map(r => `<option ${mode === 'approved' && r === '이미 종료' ? 'selected' : ''}>${r}</option>`).join('')}</select>
      <button class="btn danger" id="btn-reject">${mode === 'approved' ? '내리기' : '반려'} <kbd>X</kbd></button>`}
    <span class="sp"></span>
    <span class="dim" id="readiness"></span>
    <button class="btn act" id="btn-ok">${mode === 'approved' ? '수정 저장' : '게시하기'} <kbd>⌘↵</kbd></button>
  </div>`;
  bindEditor(item);
  updateReadiness();
}

function updateReadiness() {
  const f = S.form; const r = $('#readiness'); if (!r) return;
  const link = $('#url').value.trim();
  const miss = [];
  if (!/^https?:\/\//.test(link)) miss.push('원본 URL');
  else if (COMMUNITY.test(link)) miss.push('원본 URL(커뮤니티 글 말고)');
  if (!f.fields.title.value.trim()) miss.push('제목');
  const soft = [!f.fields.deadline.value && '마감일', !f.fields.benefit.value && '경품'].filter(Boolean);
  r.innerHTML = miss.length ? `<span style="color:var(--bad)">필요: ${miss.join(', ')}</span>` : soft.length ? `비어 있음: ${soft.join(', ')} (그래도 게시 가능)` : '게시 준비 완료';
  $('#btn-ok').disabled = miss.length > 0;
}

function bindEditor(item) {
  const f = S.form;
  const rerender = () => { const pos = $('#editor').scrollTop; renderEditor(item); $('#editor').scrollTop = pos; };
  $('#editor').querySelectorAll('[data-k]').forEach(el => {
    el.oninput = () => { const x = f.fields[el.dataset.k]; x.value = el.value; x.src = 'edit'; el.classList.toggle('empty-v', !el.value); updateReadiness(); };
    el.onchange = rerender; // 미리보기 갱신
  });
  $('#url').oninput = () => { f.link = $('#url').value; updateReadiness(); };
  $('#url').onkeydown = e => { if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) { e.preventDefault(); doExtract(item); } };
  $('#btn-fetch').onclick = () => doExtract(item);
  $('#editor').querySelectorAll('[data-url]').forEach(b => b.onclick = () => { f.link = b.dataset.url; doExtract(item); });
  $('#editor').querySelectorAll('[data-method]').forEach(b => b.onclick = () => { f.fields.method.value = b.dataset.method; f.fields.method.src = 'edit'; rerender(); });
  $('#editor').querySelectorAll('[data-cond]').forEach(b => b.onclick = () => { const c = b.dataset.cond; f.conditions.has(c) ? f.conditions.delete(c) : f.conditions.add(c); rerender(); });
  $('#editor').querySelectorAll('[data-cand]').forEach(b => b.onclick = () => {
    const k = b.dataset.cand; const ex = S.extracts[item?.id ?? 'new'];
    const c = ex.candidates[k].find(c => String(c.value) === b.dataset.v);
    Object.assign(f.fields[k], { value: String(c.value), src: 'orig', evidence: c.line }); rerender();
  });
  $('#btn-ok').onclick = () => submit(item);
  $('#btn-reject') && ($('#btn-reject').onclick = () => reject(item));
  $('#btn-reopen') && ($('#btn-reopen').onclick = async () => { await api(`/admin/events/${item.id}/reopen`, { body: {} }); toast('확인 대기로 옮겼어요'); await refresh(); });
}

async function doExtract(item) {
  const url = $('#url').value.trim();
  if (!url) { $('#url').focus(); return; }
  S.form.link = url; S.busy = true; renderEditor(item);
  try {
    const ex = await api('/admin/extract', { body: { url, id: item?.id } });
    S.extracts[item?.id ?? 'new'] = ex;
    applyExtract(ex, true);
  } catch (e) { toast(e.message); }
  S.busy = false;
  if ((S.items.find(i => i.id === S.sel) || null) === item || !item) renderEditor(item);
}

function applyExtract(ex, fresh) {
  const f = S.form;
  if (ex.final_url) f.link = ex.final_url;
  for (const [k, v] of Object.entries(ex.fields || {})) {
    if (v == null || v === '' || !f.fields[k]) continue;
    if (!fresh && f.fields[k].src === 'edit') continue;
    // 제목은 원본 페이지 제목이 사이트 이름뿐인 경우가 많아, 커뮤니티 제목이 있으면 근거로만 보여준다
    if (k === 'title' && f.fields.title.comm) { f.fields.title.evidence = `원본 페이지 제목: ${v}`; continue; }
    // 사이트 이름을 못 찾아 도메인으로 대신한 주최는 커뮤니티 값이 있으면 덮어쓰지 않는다
    if (k === 'host' && ex.host_from === 'domain' && f.fields.host.comm) { f.fields.host.evidence = `원본 도메인: ${v}`; continue; }
    Object.assign(f.fields[k], { value: String(v), src: 'orig', evidence: ex.evidence?.[k] || '' });
  }
  for (const c of ex.conditions || []) f.conditions.add(c.name);
}

async function submit(item) {
  if ($('#btn-ok').disabled) return;
  const f = S.form;
  const body = { link: $('#url').value.trim(), conditions: [...f.conditions] };
  for (const k of FIELDS) body[k] = f.fields[k].value;
  try {
    if (!item) { const r = await api('/admin/events', { body }); toast(`게시했어요 (#${r.id})`); delete S.extracts.new; S.tab = 'live'; }
    else {
      const r = await api(`/admin/events/${item.id}/approve`, { body });
      toast(item.review === 'approved' ? '저장했어요' : r.rewarded ? '게시했어요 · 제보자에게 5P 지급' : '게시했어요');
      delete S.extracts[item.id];
    }
    await refresh(true, item);
  } catch (e) { toast(e.message); }
}
async function reject(item) {
  const reason = $('#reason').value;
  try { await api(`/admin/events/${item.id}/reject`, { body: { reason } }); toast(`${item.review === 'approved' ? '내렸어요' : '반려했어요'} · ${reason}`); await refresh(true, item); }
  catch (e) { toast(e.message); }
}
// 처리 후 다음 후보로 자동 이동
async function refresh(advance, item) {
  const vis = visibleItems(); const idx = item ? vis.findIndex(i => i.id === item.id) : -1;
  const next = advance && idx >= 0 ? (vis[idx + 1] || vis[idx - 1])?.id : S.sel;
  await loadOverview();
  const my = ++S.req;
  const d = await api('/admin/events?tab=' + S.tab);
  if (my !== S.req) return;
  S.items = d.items; S.today = d.today;
  S.sel = S.items.some(i => i.id === next) ? next : visibleItems()[0]?.id ?? null;
  renderList(); openItem(S.sel);
}

// ── 전역 동작 ──
$('#q').oninput = renderList;
$('#hide-expired').onchange = renderList;
$('#btn-new').onclick = () => {
  S.sel = null; $('#list').querySelectorAll('.item').forEach(li => li.setAttribute('aria-current', 'false'));
  S.form = initForm(null); renderEditor(null); $('#url').focus();
};
$('#btn-crawl').onclick = async e => {
  e.target.disabled = true; e.target.textContent = '수집 중…';
  try { const r = await api('/admin/crawl', { body: {} }); const ev = r.results?.find(x => x.source === 'ppomppu:event2'); toast(r.skipped ? '이미 수집 중이에요' : `수집 완료 · 이벤트 새 글 ${ev?.inserted ?? 0}`); await refresh(); }
  catch (err) { toast(err.message); }
  e.target.disabled = false; e.target.textContent = '지금 수집';
};
const tool = html => { $('#tool-b').innerHTML = html; if (!$('#tool').open) $('#tool').showModal(); };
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
  out.innerHTML = `<p>${all.filter(x => ['ok', 'manual'].includes(x.status)).length}건을 확인 대기에 넣었어요.</p>${resultRows(all)}`; await setTab('pending'); await loadOverview();
}
function bulkTool(first = '') {
  const mark = `javascript:void(open('${location.origin}/admin.html?add='+encodeURIComponent(location.href)))`;
  tool(`<h3>붙여넣어 담기</h3><p class="dim">카페나 앱에서 보던 글을 전체 선택해 복사한 뒤 여기에 붙여넣으세요. 그 안에서 <b>주최 측 주소</b>만 골라 드려요. 붙여넣은 글은 저장하지 않아요. 주소를 한 줄에 하나씩 넣어도 돼요.</p><textarea id="bulk-t" placeholder="여기에 붙여넣기 (⌘V)">${esc(first)}</textarea><div id="bulk-p"></div><div id="bulk-r"></div>
    <details><summary>보던 페이지를 바로 담는 즐겨찾기 버튼</summary><p class="dim">아래 버튼을 즐겨찾기 줄로 끌어다 놓으세요. 이벤트 원본을 보다가 누르면 이 화면으로 주소가 넘어와요.</p><a class="btn act" href="${esc(mark)}" onclick="event.preventDefault()">짠픽에 담기</a></details>`);
  const t = $('#bulk-t'); let html = '';
  const show = async () => { const { links, leads } = pickLinks(html, t.value); const { known } = links.length ? await api('/admin/known', { body: { urls: links.map(l => l.url) } }) : { known: {} };
    $('#bulk-p').innerHTML = !t.value.trim() ? '' : `<h4>주최 측 주소 ${links.length}개</h4>${links.length ? `<ul>${links.map((l, i) => `<li><label><input type="checkbox" data-l="${i}" ${known[l.url] ? 'disabled' : 'checked'}> <span>${l.title ? `<b>${esc(l.title)}</b><br>` : ''}<span class="dim">${esc(l.url.slice(0, 110))}${known[l.url] ? ` · 이미 있어요 #${known[l.url]}` : ''}</span></span></label></li>`).join('')}</ul><button class="btn act" id="bulk-go">고른 것 확인 대기에 넣기</button>` : '<p class="dim">글 안에 주최 측 주소가 없어요. 아래 제목으로 원본을 찾아보세요.</p>'}
      ${leads.length ? `<details ${links.length ? '' : 'open'}><summary>주소 없이 제목만 있는 것 ${leads.length}개</summary><ul>${leads.map(l => `<li><div>${esc(l)}</div><div class="actions">${seek(l)}</div></li>`).join('')}</ul></details>` : ''}`;
    if ($('#bulk-go')) $('#bulk-go').onclick = async e => { const urls = [...document.querySelectorAll('[data-l]:checked')].map(c => links[c.dataset.l].url); if (!urls.length) return toast('담을 것을 골라 주세요'); e.target.disabled = true; await addUrls(urls, $('#bulk-r')); }; };
  t.onpaste = e => { html = e.clipboardData.getData('text/html') || ''; setTimeout(show); }; t.oninput = () => { clearTimeout(t.h); t.h = setTimeout(show, 300); }; t.focus(); if (first) show();
}
$('#btn-bulk').onclick = () => bulkTool();
// 단서로 찾기: 카페·블로그·앱에서 본 이벤트를 단서 삼아 주최 측 원본을 찾아 담는다.
// 검색은 누를 때만 하고 결과는 화면에만 보여 준다(저장·자동 반복·AI 전달 없음). 직접 적은 이벤트 이름만 이 브라우저에 남긴다
const ASK = ['이벤트 응모 추첨', '댓글 이벤트 기프티콘', '퀴즈 이벤트 정답 응모', '설문 이벤트 커피', '인스타 이벤트 경품', '유튜브 이벤트 추첨', '초성퀴즈 이벤트', '앱테크 이벤트'];
const REF_CAFES = ['짠돌이 부자되기', '월급쟁이 재테크', '짠돌이', '띠끌모아'];
const mem = { get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set: (k, v) => localStorage.setItem(k, JSON.stringify(v)) };
const flatName = s => String(s || '').toLowerCase().replace(/[^0-9a-z가-힣]/g, '');
const WEB = { ncafe: q => `https://search.naver.com/search.naver?ssc=tab.cafe.all&query=${q}`, nblog: q => `https://search.naver.com/search.naver?ssc=tab.blog.all&query=${q}`, nweb: q => `https://search.naver.com/search.naver?where=web&query=${q}`, dcafe: q => `https://search.daum.net/search?w=fusion&col=cafe&q=${q}`, dblog: q => `https://search.daum.net/search?w=fusion&col=blog&q=${q}`, dweb: q => `https://search.daum.net/search?w=web&q=${q}`, threads: q => `https://www.threads.com/search?q=${q}&filter=recent` };
const FIND_TABS = { cafe: ['카페', ['ncafe', 'dcafe']], web: ['블로그·웹·스레드', ['nblog', 'nweb', 'dblog', 'dweb', 'threads']], app: ['슈퍼투데이·다른 앱', []] };
/** 글 제목에서 원본을 찾을 검색어만 남긴다: 말머리, 그림 글자, 느낌표를 뺀다 */
const clueWord = s => String(s || '').replace(/^\s*(\[[^\]]*\]|\([^)]*\))\s*/, '').replace(/[^\p{L}\p{N}\s%&+.,·:~\-/()]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 50);
const clueBox = t => `<div class="clue"><form class="row" data-cq><input name="q" value="${esc(clueWord(t))}" aria-label="원본을 찾을 말"><button class="btn sm act">원본 찾기</button></form><div data-cr></div><form class="row" data-ca><input name="u" type="url" placeholder="찾은 주최 측 주소 붙여넣기 (https://)" aria-label="주최 측 주소" required><button class="btn sm act">확인 대기에 넣기</button></form><p class="dim" data-cs role="status"></p></div>`;
/** 단서 하나: 웹에서 원본 찾기 → 주소 담기 */
function bindClue(box, from, places, done) {
  const st = box.querySelector('[data-cs]'), out = box.querySelector('[data-cr]');
  const put = async u => { if (NOT_ORIGIN.test((() => { try { return new URL(u).hostname; } catch { return ''; } })()) && !/naver\.me/.test(u)) { st.textContent = '카페나 앱의 글이 아니라 주최 측 주소를 넣어 주세요.'; return; }
    st.textContent = '원본을 읽는 중이에요…'; try { const r = (await api('/admin/bulk', { body: { text: u, from } })).items[0]; st.innerHTML = `<b>${ST[r.status]}</b> ${esc(r.text)}`; if (['ok', 'manual'].includes(r.status)) { done?.(); await setTab('pending'); await loadOverview(); } } catch (e) { st.textContent = e.message; } };
  box.querySelector('[data-ca]').onsubmit = e => { e.preventDefault(); put(e.target.u.value.trim()); };
  box.querySelector('[data-cq]').onsubmit = async e => { e.preventDefault(); const q = e.target.q.value.trim(); if (!q) return; const web = ['nweb', 'dweb'].find(k => places.find(p => p.key === k)?.ready);
    const links = `<div class="actions">${seek(q)}</div>`; if (!web) { out.innerHTML = `<p class="dim">아래에서 새 창으로 찾아보세요.</p>${links}`; return; }
    out.textContent = '찾는 중이에요…'; try { const r = await api(`/admin/find?at=${web}&q=${encodeURIComponent(q)}`);
      out.innerHTML = `<p class="dim">${r.label} 검색 결과 (${r.by} 제공)</p><ul>${r.items.slice(0, 10).map((i, n) => { let h = ''; try { h = new URL(i.url).hostname; } catch {} return `<li><div><a href="${esc(i.url)}" target="_blank" rel="noopener"><b>${esc(i.title)}</b></a><br><span class="dim">${esc(h)}</span></div>${NOT_ORIGIN.test(h) ? '' : `<button class="btn ghost sm" data-cu="${n}">담기</button>`}</li>`; }).join('') || '<li class="dim">찾은 페이지가 없어요</li>'}</ul>${links}`;
      out.querySelectorAll('[data-cu]').forEach(b => b.onclick = () => put(r.items[b.dataset.cu].url)); } catch (err) { out.innerHTML = `<p class="dim">${esc(err.message)}</p>${links}`; } };
}
async function findTool(tab = 'cafe') {
  const { places } = await api('/admin/find'); const pl = k => places.find(p => p.key === k);
  tool(`<h3>단서로 찾기</h3><p class="dim">카페나 앱에서 본 이벤트는 단서로만 씁니다. 주최 측 원본을 찾아 그 주소를 담으면, 원본을 읽어 확인 대기에 넣어요. 글 내용은 옮기지 않아요.</p>
    <div class="actions tabs2" role="group" aria-label="찾을 곳">${Object.entries(FIND_TABS).map(([k, [l]]) => `<button class="btn ghost sm" data-ft="${k}" aria-pressed="${k === tab}">${l}</button>`).join('')}</div><div id="fd-b"></div>`);
  document.querySelectorAll('[data-ft]').forEach(b => b.onclick = () => findTool(b.dataset.ft)); const body = $('#fd-b');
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
$('#btn-find').onclick = () => findTool();
$('#btn-watch').onclick = async () => {
  const { items, ready, dropped } = await api('/admin/watch');
  tool(`<h3>공식 이벤트 페이지 지켜보기</h3><p class="dim">브랜드나 기관의 이벤트 목록 주소를 등록하면 6시간마다 새 글을 찾아 확인 대기에 넣어요. robots.txt가 막은 곳은 읽지 않아요. 할인·판매 행사는 걸러서 아래에 따로 모아 둬요.</p>
    ${ready.length ? `<div class="row"><button class="btn act" id="w-ready">미리 시험해 본 ${ready.length}곳 등록</button><span class="dim">${ready.map(p => esc(p.name)).join(', ')}</span></div>` : ''}
    <form class="row" id="w-f"><input name="name" placeholder="이름 (예: OO은행)" maxlength="30"><input name="url" type="url" placeholder="https:// 이벤트 목록 주소" required><button class="btn act">등록</button></form>
    <ul>${items.map(w => `<li class="${w.last_error ? 'bad' : ''}"><div><b>${esc(w.name)}</b> <span class="dim">${w.last_checked ? `${ago(w.last_checked)} 확인 · 링크 ${w.last_links} · 지금까지 ${w.added}건 추가` : '아직 확인 전'}</span><br><a href="${esc(w.url)}" target="_blank" rel="noopener">${esc(w.url)}</a>${w.last_error ? `<br>${esc(w.last_error)}` : ''}</div><div class="actions"><button class="btn ghost sm" data-wc="${w.id}">지금 확인</button><button class="btn ghost sm" data-wd="${w.id}">빼기</button></div></li>`).join('') || '<li class="dim">등록한 페이지가 없어요</li>'}</ul><div id="w-r"></div>
    ${dropped.length ? `<details><summary>할인 행사라 거른 글 ${dropped.length}개</summary><ul>${dropped.map(d => `<li><div><b>${esc(d.title)}</b><br><a class="dim" href="${esc(d.url)}" target="_blank" rel="noopener">${esc(d.name)} 원본 보기</a></div><div class="actions"><button class="btn ghost sm" data-wk="${esc(d.url)}">응모형이에요</button></div></li>`).join('')}</ul></details>` : ''}`);
  if ($('#w-ready')) $('#w-ready').onclick = async () => { try { const r = await api('/admin/watch/ready', { body: {} }); toast(`${r.added}곳을 등록했어요. 30분 안에 처음 확인해요`); $('#btn-watch').click(); } catch (err) { toast(err.message); } };
  document.querySelectorAll('[data-wk]').forEach(b => b.onclick = async () => { b.disabled = true; try { const r = await api('/admin/bulk', { body: { text: b.dataset.wk } }); toast(`${ST[r.items[0].status]} · ${r.items[0].text}`); await setTab('pending'); await loadOverview(); } catch (err) { toast(err.message); b.disabled = false; } });
  $('#w-f').onsubmit = async e => { e.preventDefault(); try { await api('/admin/watch', { body: Object.fromEntries(new FormData(e.target)) }); $('#btn-watch').click(); } catch (err) { toast(err.message); } };
  document.querySelectorAll('[data-wc]').forEach(b => b.onclick = async () => { b.disabled = true; b.textContent = '확인 중…'; try { const r = await api(`/admin/watch/${b.dataset.wc}/check`, { body: {} }); await $('#btn-watch').onclick(); $('#w-r').innerHTML = `<p>이벤트 링크 ${r.links}개 중 새로 ${r.added}건을 넣었어요.</p>${resultRows(r.results)}`; await setTab('pending'); await loadOverview(); } catch (err) { toast(err.message); } });
  document.querySelectorAll('[data-wd]').forEach(b => b.onclick = async () => { await api(`/admin/watch/${b.dataset.wd}`, { method: 'DELETE' }); $('#btn-watch').click(); });
};
$('#btn-fixes').onclick = async () => {
  const { items } = await api('/admin/fixes');
  tool(`<h3>사용자가 알려 준 고칠 점</h3><p class="dim">원본을 보고 맞으면 반영하세요. 반영하면 알려 준 사람에게 3P가 가요.</p><ul>${items.map(f => `<li><div><b>${esc(f.label)}</b> ${f.current != null ? `${esc(f.current)} → ` : ''}<b>${esc(f.value || '')}</b><br>${esc(f.title)} · ${esc(f.nickname)} · <a href="${esc(f.link)}" target="_blank" rel="noopener">원본</a></div><div class="actions"><button class="btn act sm" data-fx="${f.id}" data-ok="1">반영</button><button class="btn ghost sm" data-fx="${f.id}">무시</button></div></li>`).join('') || '<li class="dim">확인할 것이 없어요</li>'}</ul>`);
  document.querySelectorAll('[data-fx]').forEach(b => b.onclick = async () => { try { await api(`/admin/fixes/${b.dataset.fx}`, { body: { accept: !!b.dataset.ok } }); await loadOverview(); $('#btn-fixes').click(); } catch (err) { toast(err.message); } });
};
$('#btn-places').onclick = async () => {
  const { items } = await api('/admin/places');
  tool(`<h3>짠내존 식당 제보</h3><p class="dim">지도에서 가게가 실제로 있는지, 가격이 맞는지 보고 올려 주세요. 올리면 제보한 사람에게 5P가 가요.</p><ul>${items.map(p => `<li><div><b>${esc(p.name)}</b> ${esc(p.cat)} · ${p.menus.map(m => `${esc(m[0])} ${m[1].toLocaleString()}원`).join(', ')}<br>${esc(p.addr || `${p.sido} ${p.sigungu} (주소 안 적음)`)}${p.memo ? ` · ${esc(p.memo)}` : ''} · ${esc(p.nickname || '')}<br><a href="https://map.naver.com/p/search/${encodeURIComponent(`${p.sigungu} ${p.name}`)}" target="_blank" rel="noopener">네이버지도에서 찾기</a> · <a href="https://map.kakao.com/link/map/${encodeURIComponent(p.name)},${p.lat},${p.lng}" target="_blank" rel="noopener">찍은 위치 보기</a></div><div class="actions"><button class="btn act sm" data-pl="${p.id}" data-ok="1">올리기</button><button class="btn ghost sm" data-pl="${p.id}">안 올림</button></div></li>`).join('') || '<li class="dim">확인할 제보가 없어요</li>'}</ul>`);
  document.querySelectorAll('[data-pl]').forEach(b => b.onclick = async () => { try { await api(`/admin/places/${b.dataset.pl}`, { body: { accept: !!b.dataset.ok } }); await loadOverview(); $('#btn-places').click(); } catch (err) { toast(err.message); } });
};
$('#btn-help').onclick = () => $('#help').showModal();

document.addEventListener('keydown', e => {
  if (document.querySelector('dialog[open]')) return;
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName);
  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); const it = S.items.find(i => i.id === S.sel) || null; $('#btn-ok') && submit(S.sel == null ? null : it); return; }
  if (typing) { if (e.key === 'Escape') document.activeElement.blur(); return; }
  const vis = visibleItems(); const idx = vis.findIndex(i => i.id === S.sel);
  if (e.key === 'j' || e.key === 'ArrowDown') { e.preventDefault(); const n = vis[Math.min(vis.length - 1, idx + 1)]; n && select(n.id); }
  else if (e.key === 'k' || e.key === 'ArrowUp') { e.preventDefault(); const n = vis[Math.max(0, idx - 1)]; n && select(n.id); }
  else if (e.key === 'u') { e.preventDefault(); $('#url')?.focus(); $('#url')?.select(); }
  else if (e.key === 'x' && $('#btn-reject')) { e.preventDefault(); reject(S.items.find(i => i.id === S.sel)); }
  else if (e.key === '?') $('#help').showModal();
});

// 게시 중 탭: 링크 일괄 점검 버튼을 탭 옆에
const linkBtn = document.createElement('button');
linkBtn.className = 'btn ghost sm'; linkBtn.textContent = '링크 일괄 점검'; linkBtn.style.margin = '6px 4px 6px auto';
linkBtn.onclick = async () => {
  linkBtn.disabled = true; linkBtn.textContent = '점검 중… (최대 15개)';
  try { const r = await api('/admin/linkcheck', { body: {} }); toast(`${r.checked}개 점검 · 정상 ${r.ok} · 깨짐 ${r.dead} · 점검 불가 ${r.blocked}`); await refresh(); }
  catch (e) { toast(e.message); }
  linkBtn.disabled = false; linkBtn.textContent = '링크 일괄 점검';
};

(async () => {
  try { await loadOverview(); await loadList(); const add = new URLSearchParams(location.search).get('add'); if (add) { history.replaceState(null, '', '/admin.html'); bulkTool(add); } }
  catch (e) { $('#editor').innerHTML = `<div class="skeleton">${esc(e.message)}</div>`; }
})();
