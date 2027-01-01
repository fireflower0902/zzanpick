// 이벤트: 확인 대기 → 작성 → 예약·게시 → 고치기·내리기. 오른쪽에는 고객 화면을 그대로 띄운다 (docs/ADMIN.md)
import { $, $$, api, esc, toast, act, ago, kst, kstInput, dday, mem, hook } from './lib.js';
const SOURCE = { 'ppomppu:event2': '뽐뿌 이벤트', user: '사용자 제보', admin: '운영자가 씀', bulk: '링크로 담음', cafe: '카페 단서', web: '검색 단서', app: '앱 단서', watch: '공식 페이지', openlist: '공개 목록', youtube: '유튜브 채널', gov24: '정부24' };
const COMMUNITY = /ppomppu|ruliweb|clien|fmkorea|quasarzone|arca\.live|cafe\.naver|cafe\.daum/;
const FIELDS = ['title', 'host', 'benefit', 'winners', 'method', 'deadline', 'announce_date', 'announce_url', 'summary'];
const TABS = [['pending', '확인 대기'], ['draft', '작성 중'], ['scheduled', '예약'], ['live', '게시 중'], ['ended', '마감 지남'], ['rejected', '반려·내림']];
const EMPTY = { pending: '확인할 이벤트가 없어요. <a href="#/find">찾아오기</a>에서 더 담을 수 있어요.', draft: '쓰다 만 이벤트가 없어요.', scheduled: '예약한 이벤트가 없어요. 편집 화면 아래의 예약 버튼으로 잡을 수 있어요.', live: '게시 중인 이벤트가 없어요.', ended: '마감이 지난 이벤트가 없어요.', rejected: '반려하거나 내린 이벤트가 없어요.' };
const S = { req: 0, tab: 'pending', items: [], sel: null, ov: null, extracts: {}, forms: {}, form: null, busy: false, picked: new Set(), pv: 'detail', q: '', src: '', group: '' };
const GROUPS = [['', '전부'], ['good', '올릴 만함'], ['check', '조건 확인'], ['skip', '아닐 때 많음']];
export const dirty = () => Object.values(S.forms).some(f => f.touched);
const key = item => item ? item.id : 'new';

// ── 화면 틀 ──
export async function viewEvents(tab = 'pending', id) {
  S.ov = await hook.counts(); S.tab = TABS.some(([k]) => k === tab) ? tab : 'pending'; S.picked.clear();
  frame(); await load(+id || null);
}
export async function viewWrite(q) {
  S.ov = await hook.counts(); S.tab = 'new'; S.items = []; S.sel = null; S.today = S.ov.today; frame();
  const from = q.get('copy') && mem.get('jp_copy', null), kept = mem.get('jp_new', null); if (from) { S.forms.new = null; delete S.extracts.new; mem.del('jp_copy'); history.replaceState(null, '', '#/write'); }
  S.form = S.forms.new ||= initForm(null);
  if (from) fill(S.form, from, true); else if (kept && !S.form.touched) { fill(S.form, kept); S.form.restored = true; }
  document.body.classList.add('detail'); renderEditor(null); if (!from && !kept) $('#url').focus();
}
function fill(f, o, copied) { f.link = o.link || ''; f.conditions = new Set(o.conditions || []); for (const k of FIELDS) if (o[k]) Object.assign(f.fields[k], { value: String(o[k]), src: 'edit' }); f.touched = true; f.copied = !!copied; }
function frame() {
  const c = S.ov.counts, n = { pending: c.pending + c.expired_pending, draft: c.draft, scheduled: c.scheduled, live: c.live };
  document.body.classList.remove('detail');
  $('#main').innerHTML = `<div class="work ${S.tab === 'new' ? 'solo' : ''}">
    <section class="queue"><div class="qh"><h1>이벤트</h1><a class="btn act" href="#/write">새로 쓰기</a></div>
      <nav class="tabs" aria-label="이벤트 상태">${TABS.map(([k, l]) => `<a href="#/events/${k}" ${S.tab === k ? 'aria-current="page"' : ''}>${l}${n[k] ? `<span class="num">${n[k]}</span>` : ''}</a>`).join('')}</nav>
      <div class="qtools"><input id="q" type="search" placeholder="제목·주최 검색" aria-label="목록 검색" value="${esc(S.q)}"><select id="src" aria-label="찾은 곳"></select>${S.tab === 'live' ? '<button class="btn ghost sm" id="lc">링크 점검</button>' : ''}</div>
      <div id="qx"></div><ol class="list" id="list" aria-label="이벤트 목록"></ol><div id="pickbar"></div></section>
    <section class="editor"><div id="editor" class="ed"></div><aside class="pv" aria-label="고객 화면 미리보기"><div class="pv-h"><b>고객에게 보이는 화면</b><div class="seg"><button data-pv="list">목록</button><button data-pv="detail">상세</button></div></div><iframe id="pvf" src="/preview.html" title="고객 화면 미리보기"></iframe></aside></section></div>`;
  $('#q').oninput = e => { S.q = e.target.value; renderList(); }; $('#src').onchange = e => { S.src = e.target.value; renderList(); };
  if ($('#lc')) $('#lc').onclick = act(async e => { e.target.disabled = true; e.target.textContent = '점검 중…'; try { const r = await api('/admin/linkcheck', { body: {} }); toast(`${r.checked}개 점검 · 정상 ${r.ok} · 깨짐 ${r.dead} · 자동으로 못 봄 ${r.blocked}`); } finally { await reload(S.sel); if ($('#lc')) { $('#lc').disabled = false; $('#lc').textContent = '링크 점검'; } } });
  $$('[data-pv]').forEach(b => b.onclick = () => { S.pv = b.dataset.pv; paintPv(); }); paintPv();
}
const paintPv = () => { $$('[data-pv]').forEach(b => b.setAttribute('aria-pressed', b.dataset.pv === S.pv)); send(); };

// ── 목록 ──
async function load(want) {
  const my = ++S.req, d = await api('/admin/events?tab=' + S.tab); if (my !== S.req || !$('#list')) return;
  S.items = d.items; S.today = d.today; const srcs = [...new Set(S.items.map(i => i.source))]; if (!srcs.includes(S.src)) S.src = '';
  $('#src').innerHTML = `<option value="">찾은 곳 모두</option>${srcs.map(s => `<option value="${s}" ${s === S.src ? 'selected' : ''}>${esc(SOURCE[s] || s)} ${S.items.filter(i => i.source === s).length}</option>`).join('')}`;
  const vis = visible(), on = S.items.find(i => i.id === want); S.sel = on ? on.id : innerWidth > 900 ? vis[0]?.id ?? null : null; renderList(); if (on) document.body.classList.add('detail'); open(S.sel);
}
const hideOld = () => mem.get('jp_hide_old', false);
const visible = () => { const q = S.q.trim().toLowerCase(); return S.items.filter(i => (!q || `${i.title} ${i.raw_title || ''} ${i.host || ''} #${i.id}`.toLowerCase().includes(q)) && (!S.src || i.source === S.src) && (S.tab !== 'pending' || !S.group || i.group === S.group) && !(S.tab === 'pending' && hideOld() && i.d_left != null && i.d_left < 0)); };
function renderList() {
  const items = visible(), t = S.tab, old = S.items.filter(i => i.d_left != null && i.d_left < 0).length;
  $('#qx').innerHTML = t !== 'pending' || !S.items.length ? '' : `<div class="seg grp" role="group" aria-label="후보 묶음">${GROUPS.map(([k, l]) => `<button data-g="${k}" aria-pressed="${S.group === k}">${l} <span class="num">${k ? S.items.filter(i => i.group === k).length : S.items.length}</span></button>`).join('')}</div><div class="qtools2"><label class="chk"><input type="checkbox" id="all" ${items.length && items.every(i => S.picked.has(i.id)) ? 'checked' : ''}> 보이는 ${items.length}개 모두 고르기</label>${old ? `<label class="chk"><input type="checkbox" id="old" ${hideOld() ? 'checked' : ''}> 마감 지난 ${old}개 숨기기</label>` : ''}</div>`;
  $$('#qx [data-g]').forEach(b => b.onclick = () => { S.group = b.dataset.g; S.picked.clear(); renderList(); $('#list').scrollTop = 0; });
  if ($('#all')) $('#all').onchange = e => { items.forEach(i => e.target.checked ? S.picked.add(i.id) : S.picked.delete(i.id)); renderList(); }; if ($('#old')) $('#old').onchange = e => { mem.set('jp_hide_old', e.target.checked); renderList(); };
  $('#list').innerHTML = items.map(i => {
    const d = dday(i.deadline, S.today), left = t === 'pending' ? `<b class="num">${Math.round(i.priority)}</b>우선` : `<b>${d.label}</b>${d.sub}`;
    const meta = t === 'pending' || t === 'draft' ? [esc(SOURCE[i.source] || i.source), i.reporter ? `제보 ${esc(i.reporter)}` : '', ago(i.posted_at), ...(i.missing || []).map(m => `<span class="miss">${m} 없음</span>`)]
      : t === 'scheduled' ? [`<b>${kst(i.publish_at)}에 올라가요</b>`, esc(i.host || '')] : t === 'rejected' ? [esc(i.reject_reason || ''), ago(i.reviewed_at)] : [esc(i.host || '주최 없음'), `응모 ${i.entry_count || 0}`, i.win_count ? `당첨 ${i.win_count}` : '', t === 'ended' && !i.announce_url ? '<span class="miss">발표 페이지 없음</span>' : ''];
    const chips = t === 'pending' ? i.reasons.map(r => [r.tone, r.text]) : t === 'live' ? [...(i.pinned ? [['good', '홈 고정']] : []), ...(i.auto ? [['plain', '자동']] : []), ...i.issues.map(x => [x.level === 'bad' ? 'bad' : 'warn', x.text])] : [];
    return `<li class="item ${i.priority < 0 && t === 'pending' ? 'dim' : ''}" data-id="${i.id}" ${i.id === S.sel ? 'aria-current="true"' : ''}>${t === 'pending' ? `<input type="checkbox" data-p="${i.id}" ${S.picked.has(i.id) ? 'checked' : ''} aria-label="${esc(i.title)} 고르기">` : ''}<button class="ib"><span class="pri">${left}</span>
      <span><span class="t">${esc(t === 'pending' ? i.raw_title || i.title : i.title)}</span>${chips.length ? `<span class="chips">${chips.map(([k, x]) => `<span class="chip ${k}">${esc(x)}</span>`).join('')}</span>` : ''}<span class="meta">${meta.filter(Boolean).join(' · ')}${S.forms[i.id]?.touched ? ' · <span class="miss">저장 안 함</span>' : ''}</span></span></button></li>`;
  }).join('') || `<li class="none">${S.items.length ? '조건에 맞는 이벤트가 없어요.' : EMPTY[t] || ''}</li>`;
  $$('#list .ib').forEach(b => b.onclick = () => select(+b.parentNode.dataset.id, true)); $$('[data-p]').forEach(c => c.onchange = () => { c.checked ? S.picked.add(+c.dataset.p) : S.picked.delete(+c.dataset.p); renderList(); });
  const n = S.picked.size; $('#pickbar').innerHTML = n ? `<div class="pick"><b>${n}개 골랐어요</b><select id="pr" aria-label="반려 이유">${S.ov.reject_reasons.map(r => `<option>${r}</option>`).join('')}</select><button class="btn danger" id="pg">한꺼번에 반려</button><button class="btn ghost" id="pc">고르기 취소</button></div>` : '';
  if (n) { $('#pc').onclick = () => { S.picked.clear(); renderList(); }; $('#pg').onclick = act(async () => { const r = await api('/admin/events/reject-many', { body: { ids: [...S.picked], reason: $('#pr').value } }); S.picked.clear(); toast(`${r.rejected}건을 반려했어요. 반려·내림에서 되돌릴 수 있어요`); await reload(); }); }
}
function select(id, byHand) {
  S.sel = id; $$('#list .item').forEach(li => +li.dataset.id === id ? li.setAttribute('aria-current', 'true') : li.removeAttribute('aria-current')); $(`#list [data-id="${id}"]`)?.scrollIntoView({ block: 'nearest' });
  history.replaceState(null, '', `#/events/${S.tab}/${id}`); if (byHand) document.body.classList.add('detail'); open(id); $('#editor').scrollTop = 0;
}
/** 다시 읽고 고른 것(없으면 옆의 것)으로 옮긴다 */
async function reload(next) { S.ov = await hook.counts(); const n = { pending: S.ov.counts.pending + S.ov.counts.expired_pending, draft: S.ov.counts.draft, scheduled: S.ov.counts.scheduled, live: S.ov.counts.live }; $$('.queue .tabs a').forEach((a, i) => { const [k, l] = TABS[i]; a.innerHTML = l + (n[k] ? `<span class="num">${n[k]}</span>` : ''); }); if (S.tab !== 'new') await load(next); }

// ── 편집 ──
function initForm(item) {
  const f = { link: '', conditions: new Set(Array.isArray(item?.conditions) ? item.conditions : []), fields: {}, touched: false };
  const mine = item && ['approved', 'draft', 'scheduled'].includes(item.review);
  for (const k of FIELDS) { const v = item?.[k] == null ? '' : String(item[k]); f.fields[k] = { value: v, src: v ? mine ? 'saved' : 'comm' : 'none', evidence: '', comm: v }; }
  if (item && !COMMUNITY.test(item.link) && (mine || ['user', 'bulk', 'watch', 'cafe', 'web', 'app', 'openlist', 'youtube'].includes(item.source))) f.link = item.link;
  if (item?.source === 'admin' && !item.link) f.link = '';
  if (item && !mine) Object.assign(f.fields.summary, { value: '', src: 'none', comm: '' }); // 한 줄 설명은 우리 말로 새로 쓴다. 글 요약은 '발견한 글'에서만 보여 준다
  return f;
}
function open(id) {
  const item = S.items.find(i => i.id === id); if (!item) { $('#editor').innerHTML = `<p class="none">왼쪽에서 이벤트를 고르세요.</p>`; S.form = null; document.body.classList.add('nopv'); return; }
  S.form = S.forms[id] ||= initForm(item); renderEditor(item);
}
const TAG = { orig: ['orig', '원본에서 찾음'], comm: ['comm', '글에서 짐작'], none: ['none', ''], edit: ['edit', '직접 적음'], saved: ['edit', ''] };
const tagText = (k, x) => x.src === 'none' && ['title', 'benefit', 'deadline'].includes(k) ? '비어 있음' : TAG[x.src][1];
function renderEditor(item) {
  document.body.classList.remove('nopv');
  const f = S.form, mode = !item ? 'new' : item.review, ex = S.extracts[key(item)], today = S.today, over = mode === 'approved' && item.deadline && item.deadline < today;
  const q = encodeURIComponent([f.fields.host.value, item?.title || f.fields.title.value].filter(Boolean).join(' ').slice(0, 60)), urls = item?.found_urls || [];
  const found = !item || ['admin'].includes(item.source) || mode === 'approved' ? '' : `<section class="panel found"><h2>발견한 글 <small>${esc(SOURCE[item.source] || item.source)}${item.reporter ? ` · ${esc(item.reporter)}` : ''}</small></h2><div class="raw">${esc(item.raw_title || item.title)}</div>${item.summary ? `<div class="sum">${esc(item.summary)}</div>` : ''}
    <div class="facts num"><span>올라옴 ${ago(item.posted_at)}</span>${item.views ? `<span>조회 ${item.views.toLocaleString()}</span>` : ''}${item.dup ? `<span class="chip bad">비슷한 것 #${item.dup.id}: ${esc(item.dup.title)}</span>` : ''}${item.reject_reason ? `<span class="chip bad">${esc(item.reject_reason)}</span>` : ''}</div>
    <div class="actions">${item.found_link || item.link ? `<a class="btn ghost sm" href="${esc(item.found_link || item.link)}" target="_blank" rel="noopener">찾은 글 보기</a>` : ''}<a class="btn ghost sm" href="https://search.naver.com/search.naver?query=${q}" target="_blank" rel="noopener">네이버</a><a class="btn ghost sm" href="https://www.google.com/search?q=${q}" target="_blank" rel="noopener">구글</a><a class="btn ghost sm" href="https://www.instagram.com/explore/search/keyword/?q=${q}" target="_blank" rel="noopener">인스타</a></div>
    ${urls.length ? `<div class="actions"><span class="dim">글 속 링크</span>${urls.map(u => `<button class="chip good" data-url="${esc(u)}">${esc(u.replace(/^https?:\/\//, '').slice(0, 48))}</button>`).join('')}</div>` : ''}</section>`;
  const live = mode === 'approved' ? `<section class="panel livebox num"><span>응모 표시 <b>${item.entry_count ?? 0}</b></span><span>당첨 <b>${item.win_count ?? 0}</b></span>${over ? '' : `<span>신고 <b>${item.report_count ?? 0}</b></span><span>링크 <b>${{ ok: '정상', dead: '깨짐', blocked: '자동으로 못 봄' }[item.link_status] || '점검 전'}</b></span>`}<span>게시 <b>${ago(item.reviewed_at)}</b></span><span class="sp"></span>${over ? '' : `<button class="btn ghost sm" id="pin" aria-pressed="${!!item.pinned}">${item.pinned ? '홈 고정 풀기' : '홈에 고정'}</button>`}<button class="btn ghost sm" id="copy">복사해서 새로 쓰기</button></section>${over ? '<p class="note info">마감이 지난 이벤트예요. 발표가 났으면 아래에 발표 페이지 주소를 넣어 주세요. 응모한 사람의 응모함에 보여요.</p>' : item.hidden ? '<p class="note error">신고가 쌓여 숨겨졌어요. <a href="#/reports">신고·고칠 점</a>에서 되살릴 수 있어요.</p>' : ''}` : '';
  const note = f.copied ? '<p class="note info">지난 이벤트를 복사했어요. 원본 주소와 날짜는 비워 뒀으니 새로 넣어 주세요.</p>' : f.restored ? '<p class="note info">쓰다 만 내용을 불러왔어요. <button class="link" id="clear">비우고 새로 쓰기</button></p>' : '';
  const notes = ex ? `<div class="notes">${ex.notes.map(n => `<p class="note ${n.level}">${esc(n.text)}</p>`).join('')}${ex.ok && !ex.manual ? '<p class="note info">원본에서 찾은 값을 채웠어요. 근거 문장을 보고 맞는지 확인하세요.</p>' : ''}</div>${ex.final_url ? `<p class="dim brk"><a href="${esc(ex.final_url)}" target="_blank" rel="noopener">${esc(ex.final_url)}</a></p>` : ''}` : '';
  const cands = k => { const l = ex?.candidates?.[k] || []; return l.length < 2 ? '' : `<div class="cands">${l.slice(0, 6).map(c => `<button type="button" class="chip" data-cand="${k}" data-v="${c.value}" title="${esc(c.line)}" aria-pressed="${String(c.value) === f.fields[k].value}">${k === 'deadline' ? c.value.slice(5).replace('-', '/') : c.value + '명'}</button>`).join('')}</div>`; };
  const fld = (k, label, input, wide) => { const x = f.fields[k], was = x.src === 'orig' && x.comm && x.comm !== x.value ? ` <span class="was">글에서는: ${esc(x.comm)}</span>` : ''; return `<div class="f ${wide ? 'wide' : ''}"><label for="f-${k}"><span>${label}</span><span class="src ${TAG[x.src][0]}" data-src="${k}">${tagText(k, x)}</span></label>${input}${x.evidence || was ? `<div class="ev">${x.evidence ? `근거 <q>${esc(x.evidence)}</q>` : ''}${was}</div>` : ''}${k === 'deadline' || k === 'winners' ? cands(k) : ''}</div>`; };
  const inp = (k, type = 'text', attrs = '') => `<input id="f-${k}" data-k="${k}" type="${type}" value="${esc(f.fields[k].value)}" ${attrs}>`, condEv = Object.fromEntries((ex?.conditions || []).map(c => [c.name, c.line]));
  $('#editor').innerHTML = `<div class="ed-b"><button class="back" id="back">‹ 목록</button><div class="edt"><h2 class="big">${{ new: '새 이벤트', pending: '원본 확인', draft: '작성 중', scheduled: `예약됨 · ${kst(item?.publish_at)}`, approved: over ? '마감 지남' : '게시 중', rejected: '반려·내림' }[mode]}</h2>${item ? `<span class="dim num">#${item.id}</span>` : ''}</div>
    ${note}${found}${live}
    <section class="panel"><h2>원본 주소 <small>주최 측 공식 페이지나 게시물</small></h2><div class="urlrow"><input id="url" type="url" placeholder="https:// 붙여넣고 Enter" value="${esc(f.link)}" aria-label="원본 주소"><button class="btn act" id="fetch" ${S.busy ? 'disabled' : ''}>${S.busy ? '읽는 중…' : '읽어서 채우기'}</button>${/^https?:/.test(f.link) ? `<a class="btn ghost" href="${esc(f.link)}" target="_blank" rel="noopener">열기</a>` : ''}</div>${notes}</section>
    <section class="panel"><h2>고객에게 보일 내용</h2><div class="grid">
      ${fld('title', '제목', inp('title', 'text', 'maxlength="80"'), true)}${fld('benefit', '받는 것', inp('benefit', 'text', 'maxlength="40" placeholder="스타벅스 아메리카노"'))}${fld('winners', '뽑는 인원', inp('winners', 'number', 'min="0" placeholder="모르면 비워 두기"'))}
      ${fld('host', '주최', inp('host', 'text', 'maxlength="30"'))}${fld('method', '뽑는 방식', `<div class="seg" role="group" aria-label="뽑는 방식">${S.ov.methods.map(m => `<button type="button" data-method="${m}" aria-pressed="${f.fields.method.value === m}">${m}</button>`).join('')}</div>`)}
      ${fld('deadline', '마감일', inp('deadline', 'date'))}${fld('announce_date', '발표일', inp('announce_date', 'date'))}
      <div class="f wide"><label><span>해야 하는 일</span></label><div class="conds">${S.ov.conditions.map(c => `<button type="button" class="${c === '구매 조건' ? 'money' : ''}" data-cond="${c}" aria-pressed="${f.conditions.has(c)}">${c}</button>`).join('')}</div>${Object.keys(condEv).length ? `<div class="ev">${Object.entries(condEv).map(([n, l]) => `${n}: <q>${esc(l)}</q>`).join('<br>')}</div>` : ''}</div>
      ${fld('summary', '한 줄 설명 <small>선택</small>', `<textarea id="f-summary" data-k="summary" maxlength="200" placeholder="원본 글을 옮기지 말고 우리 말로 짧게">${esc(f.fields.summary.value)}</textarea>`, true)}${mode === 'approved' ? fld('announce_url', '당첨자 발표 페이지', inp('announce_url', 'url', 'placeholder="https://"'), true) : ''}</div></section>
    <section class="panel" id="checks" aria-live="polite"></section></div>
  <div class="bar"><div id="pop" hidden></div>${mode === 'rejected' ? '<button class="btn act" id="reopen">확인 대기로 되돌리기</button>' : `${mode === 'new' || over ? '' : `<button class="btn danger" id="rej">${mode === 'approved' ? '내리기' : mode === 'pending' ? '반려' : '버리기'}</button>`}<button class="btn ghost" id="see">고객 화면</button><span class="sp"></span>
    ${mode === 'approved' ? '<button class="btn act" id="ok">고친 내용 저장</button>' : `<button class="btn ghost" id="draft">${mode === 'scheduled' ? '예약 풀고 작성 중으로' : '임시저장'}</button><button class="btn ghost" id="sch">${mode === 'scheduled' ? '예약 시각 바꾸기' : '예약'}</button><button class="btn act" id="ok">${mode === 'scheduled' ? '지금 게시' : '게시하기'}</button>`}`}</div>`;
  bind(item, mode); check(item);
}
function bind(item, mode) {
  const f = S.form, ed = $('#editor'), again = () => { const y = ed.scrollTop; renderEditor(item); ed.scrollTop = y; };
  const touch = () => { f.touched = true; if (!item) mem.set('jp_new', bodyOf()); clearTimeout(touch.h); touch.h = setTimeout(() => S.form === f && check(item), 350); };
  ed.querySelectorAll('[data-k]').forEach(el => el.oninput = () => { const x = f.fields[el.dataset.k]; x.value = el.value; x.src = el.value ? 'edit' : 'none'; const t = $(`[data-src="${el.dataset.k}"]`); t.className = 'src ' + TAG[x.src][0]; t.textContent = tagText(el.dataset.k, x); touch(); });
  $('#url').oninput = e => { f.link = e.target.value.trim(); touch(); }; $('#url').onkeydown = e => { if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) { e.preventDefault(); extract(item); } }; $('#fetch').onclick = () => extract(item);
  ed.querySelectorAll('[data-url]').forEach(b => b.onclick = () => { f.link = b.dataset.url; $('#url').value = f.link; extract(item); });
  ed.querySelectorAll('[data-method]').forEach(b => b.onclick = () => { Object.assign(f.fields.method, { value: b.dataset.method, src: 'edit' }); again(); touch(); });
  ed.querySelectorAll('[data-cond]').forEach(b => b.onclick = () => { const c = b.dataset.cond, on = !f.conditions.has(c); on ? f.conditions.add(c) : f.conditions.delete(c); b.setAttribute('aria-pressed', on); touch(); });
  ed.querySelectorAll('[data-cand]').forEach(b => b.onclick = () => { const k = b.dataset.cand, c = S.extracts[key(item)].candidates[k].find(c => String(c.value) === b.dataset.v); Object.assign(f.fields[k], { value: String(c.value), src: 'orig', evidence: c.line }); again(); touch(); });
  $('#back').onclick = () => { if (!item) return void (location.hash = '#/events'); document.body.classList.remove('detail', 'seeing'); }; const on = (s, fn) => $(s) && ($(s).onclick = act(fn));
  on('#ok', () => save(item, 'publish')); on('#draft', () => save(item, 'draft')); on('#sch', () => schedPop(item)); on('#rej', () => rejPop(item)); on('#see', () => { const s = document.body.classList.toggle('seeing'); $('#see').textContent = s ? '적는 화면' : '고객 화면'; send(); });
  if (document.body.classList.contains('seeing') && $('#see')) $('#see').textContent = '적는 화면';
  on('#reopen', async () => { await api(`/admin/events/${item.id}/reopen`, { body: {} }); toast('확인 대기로 옮겼어요'); await reload(near(item)); });
  on('#clear', () => { mem.del('jp_new'); delete S.extracts.new; S.form = S.forms.new = initForm(null); renderEditor(null); $('#url').focus(); });
  on('#pin', async () => { await api(`/admin/events/${item.id}/pin`, { body: { on: !item.pinned } }); toast(item.pinned ? '홈 고정을 풀었어요' : '홈 맨 앞에 고정했어요'); await reload(item.id); });
  on('#copy', () => { mem.set('jp_copy', { ...bodyOf(), link: '', deadline: '', announce_date: '', announce_url: '' }); location.hash = '#/write?copy=1'; });
}
const bodyOf = () => { const f = S.form, b = { link: f.link, conditions: [...f.conditions] }; for (const k of FIELDS) b[k] = f.fields[k].value; return b; };

// ── 점검표와 고객 화면 ──
let shown = null; addEventListener('message', e => { if (e.origin === location.origin && e.data?.previewReady) send(); });
const send = () => { if (shown) $('#pvf')?.contentWindow?.postMessage({ ...shown, at: S.pv }, location.origin); };
async function check(item) {
  const f = S.form; let r; try { r = await api('/admin/preview', { body: { ...bodyOf(), id: item?.id, publish_at: f.at } }); } catch (e) { if (S.form === f && $('#checks')) $('#checks').innerHTML = `<h2>점검</h2><p class="note error">${esc(e.message)}</p>`; return; }
  if (S.form !== f || !$('#checks')) return; shown = r; send();
  const M = { ok: '확인', bad: '고쳐야 해요', warn: '살펴보세요', info: '참고' }, o = ['bad', 'warn', 'info', 'ok']; $('#checks').innerHTML = `<h2>올리기 전 점검 <small>${r.blocked ? '고칠 것이 남아 있어요' : '올려도 돼요'}</small></h2><ul class="ck">${[...r.checks].sort((a, b) => o.indexOf(a.level) - o.indexOf(b.level)).map(c => `<li class="${c.level}"><b>${M[c.level]}</b><span>${esc(c.text)}</span></li>`).join('')}</ul>`;
  if (item?.review !== 'approved') for (const s of ['#ok', '#sch']) if ($(s)) $(s).disabled = r.blocked;
}
async function extract(item) {
  const url = $('#url').value.trim(), f = S.form; if (!url) return $('#url').focus(); f.link = url; S.busy = true; $('#fetch').disabled = true; $('#fetch').textContent = '읽는 중…';
  try { const ex = await api('/admin/extract', { body: { url, id: item?.id } }); S.extracts[key(item)] = ex; fillFrom(f, ex); f.touched = true; if (!item && S.form === f) mem.set('jp_new', bodyOf()); } catch (e) { toast(e.message); }
  S.busy = false; if (S.form === f && $('#editor')) renderEditor(item);
}
function fillFrom(f, ex) {
  if (ex.final_url) f.link = ex.final_url;
  for (const [k, v] of Object.entries(ex.fields || {})) {
    if (v == null || v === '' || !f.fields[k]) continue;
    // 원본 페이지 제목은 사이트 이름뿐인 경우가 많아, 이미 적힌 제목이 있으면 근거로만 보여 준다
    if (k === 'title' && f.fields.title.value) { f.fields.title.evidence = `원본 페이지 제목: ${v}`; continue; }
    if (k === 'host' && ex.host_from === 'domain' && f.fields.host.value) { f.fields.host.evidence = `원본 도메인: ${v}`; continue; }
    Object.assign(f.fields[k], { value: String(v), src: 'orig', evidence: ex.evidence?.[k] || '' });
  }
  for (const c of ex.conditions || []) f.conditions.add(c.name);
}

// ── 저장·예약·반려 ──
const near = item => { const v = visible(), i = v.findIndex(x => x.id === item?.id); return (v[i + 1] || v[i - 1])?.id; };
async function save(item, how, at) {
  const r = await api(item ? `/admin/events/${item.id}/save` : '/admin/events', { body: { ...bodyOf(), act: how, publish_at: at } });
  delete S.forms[key(item)]; delete S.extracts[key(item)]; if (!item) mem.del('jp_new');
  toast(item?.review === 'approved' ? '고친 내용을 저장했어요' : how === 'draft' ? '작성 중에 저장했어요' : how === 'schedule' ? `${kst(new Date(at + ':00+09:00').toISOString())}에 올라가요` : r.rewarded ? '게시했어요. 제보한 사람에게 5P를 줬어요' : '게시했어요');
  if (!item) { location.hash = `#/events/${{ publish: 'live', draft: 'draft', schedule: 'scheduled' }[how]}/${r.id}`; return; }
  const stay = item.review === 'approved' || (how === 'draft' && item.review === 'draft') || (how === 'schedule' && item.review === 'scheduled'); await reload(stay ? item.id : near(item));
}
const pop = html => { const p = $('#pop'); p.hidden = false; p.innerHTML = html; p.onkeydown = e => { if (e.key === 'Escape') { p.hidden = true; e.stopPropagation(); } }; return p; };
function schedPop(item) {
  if (!$('#pop').hidden) return void ($('#pop').hidden = true); const now = Date.now(), at = (d, h) => { const x = new Date(now + 9 * 36e5 + d * 864e5); return `${x.toISOString().slice(0, 10)}T${h}`; }, dow = new Date(now + 9 * 36e5).getUTCDay(), nowK = kstInput(now);
  const quick = [['오늘 18:00', at(0, '18:00')], ['내일 09:00', at(1, '09:00')], ['내일 12:00', at(1, '12:00')], ['다음 월요일 09:00', at((8 - dow) % 7 || 7, '09:00')]].filter(([, v]) => v > nowK), first = item?.publish_at ? kstInput(Date.parse(item.publish_at)) : quick.find(([l]) => l === '내일 09:00')[1];
  const p = pop(`<b>언제 올릴까요?</b><div class="actions">${quick.map(([l, v]) => `<button type="button" class="btn ghost sm" data-at="${v}">${l}</button>`).join('')}</div><form class="row"><input type="datetime-local" name="at" value="${first}" min="${nowK}" required aria-label="올릴 날짜와 시각 (한국 시각)"><button class="btn act">예약하기</button></form>`);
  const inp = p.querySelector('input'), sync = () => { S.form.at = inp.value; check(item); }; p.querySelectorAll('[data-at]').forEach(b => b.onclick = () => { inp.value = b.dataset.at; sync(); }); inp.onchange = sync; sync(); inp.focus(); p.querySelector('form').onsubmit = act(async e => { e.preventDefault(); await save(item, 'schedule', inp.value); });
}
function rejPop(item) {
  if (!$('#pop').hidden) return void ($('#pop').hidden = true); const live = item.review === 'approved';
  const p = pop(`<b>${live ? '왜 내리나요?' : '왜 올리지 않나요?'}</b><div class="actions">${S.ov.reject_reasons.map((r, i) => `<button type="button" class="btn ghost sm" data-r="${r}"><kbd>${i + 1}</kbd> ${r}</button>`).join('')}</div>`);
  const go = act(async r => { const n = near(item); await api(`/admin/events/${item.id}/reject`, { body: { reason: r } }); delete S.forms[item.id]; toast(`${live ? '내렸어요' : '올리지 않기로 했어요'} · ${r}`); await reload(n); }); p.querySelectorAll('[data-r]').forEach(b => b.onclick = () => go(b.dataset.r)); p.querySelector('button').focus();
}

document.addEventListener('keydown', e => {
  if (!$('#editor') || $('dialog[open]') || e.isComposing) return; const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) && document.activeElement.type !== 'checkbox', item = S.items.find(i => i.id === S.sel) || null;
  if (e.metaKey || e.ctrlKey) { if (!S.form) return; if (e.key === 'Enter' && $('#ok') && !$('#ok').disabled) { e.preventDefault(); $('#ok').click(); } else if (e.key === 's') { e.preventDefault(); $(item?.review === 'approved' ? '#ok' : '#draft')?.click(); } return; }
  if (typing) { if (e.key === 'Escape') document.activeElement.blur(); return; }
  if ($('#pop') && !$('#pop').hidden && /^[1-9]$/.test(e.key)) return void $$('#pop [data-r]')[e.key - 1]?.click();
  const vis = visible(), i = vis.findIndex(x => x.id === S.sel), move = d => { const n = vis[Math.max(0, Math.min(vis.length - 1, i + d))]; if (n) { e.preventDefault(); select(n.id); } };
  if (e.key === 'j') move(1); else if (e.key === 'k') move(-1); else if (e.key === 'u' && $('#url')) { e.preventDefault(); $('#url').focus(); $('#url').select(); } else if (e.key === 'x' && $('#rej')) { e.preventDefault(); $('#rej').click(); } else if (e.key === '?') $('#help').showModal();
});
