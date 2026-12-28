// 앱테크: 내 루틴 · 퀴즈·적립 · 앱 모음 · 평가 · 받은 금액
import { $view, state, api, esc, safeUrl, ago, toast, openSheet, closeSheet, onSubmit, act, requireLogin, reportSheet, skeleton, empty, needLogin, loadMe, setQuery, pageTabs, buzz } from './core.js';
import { dealRow } from './rows.js';
import { appIcon, catIcon, osIcon, payTag, starIcon } from './app-icons.js';
import { mascot } from './char.js';
import { ic, rewardKind } from './ui-icons.js';
import { SLOT, routinesList, shareSheet } from './routines.js';

// ── 화면: 앱 모음 ───────────────────────────
const USAGE = { using: '사용 중', quit: '써봤어요', want: '관심 있어요' };
const PERIOD = { lt1m: '1개월 미만', '1to6m': '1~6개월', gt6m: '6개월 이상' };
const SUBS = [['r_reward', 'reward', '적립 체감'], ['r_payout', 'payout', '출금 편의'], ['r_ads', 'ads', '광고 부담 적음'], ['r_stable', 'stable', '앱 안정성']];
const stars = (n, size = '') => `<span class="stars ${size}" role="img" aria-label="별점 ${(+n).toFixed(1)}점"><i>★★★★★</i><b style="width:${n * 20}%">★★★★★</b></span>`;

/** 평가 수: 12,345 → 1.2만 */
const big = n => (n >= 1e4 ? `${(n / 1e4).toFixed(n < 1e5 ? 1 : 0).replace(/\.0$/, '')}만` : (n || 0).toLocaleString('ko-KR'));
const OS = { android: '안드로이드', ios: '아이폰' };
function appMetric(a, sort) {
  switch (sort) {
    case 'star': return [a.store_star != null ? a.store_star.toFixed(1) : '–', a.store_n ? `평가 ${big(a.store_n)}` : '평가 없음'];
    case 'cnt': return [big(a.store_n), '스토어 평가'];
    case 'jjan': return [a.rating_avg != null ? a.rating_avg.toFixed(1) : '–', a.rating_count ? `짠픽 평가 ${a.rating_count}` : '평가 없음'];
    case 'using': return [a.using_count, '명 사용 중'];
    default: return a.g_dl ? [a.g_dl, a.global ? '세계 다운로드' : '다운로드'] : ['–', '다운로드 비공개'];
  }
}
/** 어느 휴대폰에서 되는지와 그 스토어 평점. 한쪽에만 있으면 없는 쪽은 흐리게 */
const osTags = a => Object.entries(OS).map(([k, l]) => { const r = k === 'ios' ? a.i_rating : a.g_rating, n = k === 'ios' ? a.i_count : a.g_count; return a[k] ? `<span class="os">${osIcon(k)}<span class="vh">${l}</span>${n ? `${starIcon}<b class="num">${r.toFixed(1)}</b>` : '<span>평가 없음</span>'}</span>` : `<span class="os no">${osIcon(k)}<span class="vh">${l}</span>없음</span>`; }).join('');
const PAY = { cash: '현금', pay: '포인트', gift: '상품권' };
const payTags = a => a.pays.map(p => payTag(p, PAY[p])).join('');
/** '걷기·이동'이 좁은 칸에서 가운뎃점 뒤로 넘어가게 */
const wbr = l => esc(l).replace('·', '·<wbr>');

export const appRow = (a, sort = 'dl') => {
  const [v, unit] = appMetric(a, sort);
  return `<a class="rank-row" href="#/apps/${a.id}"><div class="rk">${appIcon(a)}${a.rank ? `<b class="num">${a.rank}</b>` : ''}</div>
    <div><strong>${esc(a.name)}</strong> ${a.my_usage === 'using' ? '<span class="badge green">쓰는 중</span>' : ''}<p class="ap-s">${esc(a.summary)}</p><div class="m">${osTags(a)}</div>${a.pays.length ? `<div class="m">${payTags(a)}</div>` : ''}</div>
    <div class="score"><b class="num">${v}</b><small>${unit}</small></div></a>`;
};

async function rankView(q, root) {
  const st = Object.fromEntries(['sort', 'group', 'os', 'pay', 'q'].map(k => [k, q.get(k) || ''])), go = patch => { location.hash = setQuery('#/apps', { tab: 'rank', ...st, ...patch }); };
  const on = st.os.split(','), d = await api('/apps?' + new URLSearchParams({ ...st, sort: st.sort || 'dl' })), sort = d.sorts[st.sort] ? st.sort : 'dl', sel = (name, label, first, map) => `<label class="sel"><span class="vh">${label}</span><select data-k="${name}">${first ? `<option value="">${first}</option>` : ''}${Object.entries(map).map(([k, l]) => `<option value="${k}" ${(name === 'sort' ? sort : st[name]) === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`;
  root.innerHTML = `<form class="find" role="search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.500 4.500"/></svg><input name="q" placeholder="앱 이름이나 하는 일" value="${esc(st.q)}" aria-label="앱 찾기" enterkeyhint="search"><button class="btn sm">찾기</button></form>
    <nav class="ap-k" aria-label="종류로 고르기"><button type="button" data-g="" aria-pressed="${!st.group}">${catIcon('all')}<span>전체</span><small class="num">${d.all}</small></button>${Object.entries(d.cats).map(([k, l]) => `<button type="button" data-g="${k}" aria-pressed="${st.group === k}" ${d.counts[k] ? '' : 'disabled'}>${catIcon(k)}<span>${wbr(l)}</span><small class="num">${d.counts[k]}</small></button>`).join('')}</nav>
    <div class="ap-f"><div class="ap-os" role="group" aria-label="되는 휴대폰">${Object.entries(OS).map(([k, l]) => `<label><input type="checkbox" value="${k}" ${on.includes(k) ? 'checked' : ''}>${osIcon(k, 24)}<span>${l}</span><i></i></label>`).join('')}</div>${sel('pay', '받는 방법', '받는 방법 전체', d.pays)}${sel('sort', '순서', '', Object.fromEntries(Object.entries(d.sorts).map(([k, x]) => [k, x.label])))}</div>
    <p class="count"><b class="num">${d.items.length}</b>개${st.group || st.os || st.pay || st.q ? '<button class="link-btn" data-reset>조건 지우기</button>' : ''}</p>
    ${d.sorts[sort].desc ? `<p class="dim" style="margin:0 0 4px">${d.sorts[sort].desc}${sort === 'dl' && st.os === 'ios' ? ' 앱스토어는 다운로드 수를 공개하지 않아서 구글플레이 숫자로 줄 세웠어요.' : ''}</p>` : ''}
    <div class="card" id="list">${d.items.length ? d.items.map(a => appRow(a, sort)).join('') : empty('조건에 맞는 앱이 없어요', '종류나 휴대폰 조건을 바꿔 보세요.', '<button class="btn ghost" data-reset>조건 지우기</button>')}</div>
    <p class="notice">평점과 다운로드 수는 구글플레이와 앱스토어에 공개된 숫자이고 일주일마다 새로 읽어요. 앱 아이콘과 이름은 각 회사의 것이고 어떤 앱인지 알려 드리려고만 써요. 광고비나 제휴 여부는 순서에 넣지 않아요. 받는 방법과 조건은 앱마다 자주 바뀌니 시작하기 전에 앱 안내를 확인하세요.</p>`;
  root.querySelector('form').onsubmit = e => { e.preventDefault(); go({ q: e.target.q.value.trim() }); };
  root.querySelectorAll('[data-g]').forEach(b => b.onclick = () => go({ group: b.dataset.g })); const os = [...root.querySelectorAll('.ap-os input')]; os.forEach(b => b.onchange = () => go({ os: os.filter(x => x.checked).map(x => x.value).join(',') }));
  root.querySelectorAll('[data-k]').forEach(x => x.onchange = () => go({ [x.dataset.k]: x.value === 'dl' ? '' : x.value })); root.querySelectorAll('[data-reset]').forEach(b => b.onclick = () => go({ group: '', os: '', pay: '', q: '' }));
}

export async function viewAppDetail(id, q) {
  $view.innerHTML = skeleton(4);
  const rsort = q.get('rsort') || 'helpful';
  const { app: a, ratings, stats, rewards, my, tags } = await api(`/apps/${id}?rsort=${rsort}`);
  const total = stats.dist.reduce((s, x) => s + x.n, 0);
  $view.innerHTML = `
    <a href="#/apps" class="back">‹ 앱테크</a>
    <div class="ap-h">${appIcon(a, 64)}<div><h1 class="page">${esc(a.name)}</h1><p class="sub">${esc(a.summary)}</p></div></div>
    <div class="m ap-c">${a.cat_names.map((c, i) => `<a href="#/apps?tab=rank&group=${a.cats[i]}">${catIcon(a.cats[i], 26)}${esc(c)}</a>`).join('')}</div>
    <div class="stores">${Object.entries(OS).map(([k, l]) => { const on = a[k], r = k === 'ios' ? a.i_rating : a.g_rating, n = k === 'ios' ? a.i_count : a.g_count; return `<div class="${on ? '' : 'no'}"><b>${osIcon(k, 24)}${l}</b>${on ? `<p>${n ? starIcon : ''}<strong class="num">${n ? r.toFixed(1) : '–'}</strong> <span>${n ? `평가 ${big(n)}` : '평가 없음'}</span></p><p class="dim">${k === 'ios' ? '다운로드 수 비공개' : `다운로드 ${esc(a.g_dl || '–')}${a.global ? ' (세계 합계)' : ''}`}</p><a class="btn ghost sm" href="${k === 'ios' ? `https://apps.apple.com/kr/app/id${a.ios}` : `https://play.google.com/store/apps/details?id=${a.android}`}" target="_blank" rel="noopener">${k === 'ios' ? '앱스토어' : '구글플레이'}에서 보기</a>` : `<p class="dim">${k === 'ios' ? '한국 앱스토어' : '구글플레이'}에서 찾지 못했어요</p>`}</div>`; }).join('')}</div>

    <div class="usage-bar" role="group" aria-label="내 사용 현황">
      ${Object.entries(USAGE).map(([k, l]) => `<button class="entry-btn ${my?.usage === k ? 'on' : ''}" data-usage="${k}">${l}</button>`).join('')}
      <span class="usage-count">${a.using_count}명 사용 중</span>
    </div>

    ${a.rating_count ? `<div class="rating-summary">
      <div class="big-rating">
        <b class="num">${a.rating_avg != null ? a.rating_avg.toFixed(1) : '–'}</b>
        ${stars(a.rating_avg || 0)}
        <small>평가 ${a.rating_count}개</small>
      </div>
      <div class="dist">${stats.dist.map(x => `<div><span>${x.star}</span><div class="bar"><i style="width:${total ? x.n / total * 100 : 0}%"></i></div><span class="num">${x.n}</span></div>`).join('')}</div>
    </div>` : ''}
    ${a.rating_count ? `<div class="sub-ratings">${SUBS.map(([, k, l]) => `<div><span>${l}</span><b class="num">${a.subs[k].avg != null ? a.subs[k].avg.toFixed(1) : '–'}</b></div>`).join('')}</div>` : ''}
    ${stats.pros.length || stats.cons.length ? `<div class="tag-cloud">
      ${stats.pros.slice(0, 4).map(t => `<span class="tag good">${esc(t.tag)} <b>${t.n}</b></span>`).join('')}
      ${stats.cons.slice(0, 4).map(t => `<span class="tag bad">${esc(t.tag)} <b>${t.n}</b></span>`).join('')}</div>` : ''}

    <section class="sec"><h2>어떻게 받나</h2><dl class="facts">
      <div><dt>받는 방법</dt><dd>${a.pays.length ? `<span class="m">${a.pays.map((p, i) => payTag(p, esc(a.pay_names[i]))).join('')}</span>` : '앱 안내에서 확인해 주세요'}</dd></div>${a.withdraw ? `<div><dt>조건</dt><dd>${esc(a.withdraw)}</dd></div>` : ''}${a.tip ? `<div><dt>알아 둘 점</dt><dd>${esc(a.tip)}</dd></div>` : ''}${a.caution ? `<div><dt>주의할 점</dt><dd>${esc(a.caution)}</dd></div>` : ''}</dl>
      <p class="dim">${+(a.updated_at || '').slice(5, 7)}월 ${+(a.updated_at || '').slice(8)}일에 확인한 내용이에요. 조건은 바뀔 수 있어요.${a.store_at ? ` 스토어 숫자는 ${+a.store_at.slice(5, 7)}월 ${+a.store_at.slice(8)}일 기준.` : ''}${a.link ? ` <a class="lk" href="${safeUrl(a.link)}" target="_blank" rel="noopener">공식 안내</a>` : ''}</p>
      <button class="btn ghost sm" id="earn">${my?.earning ? `받은 금액 고치기 (${+my.earning.month.slice(5)}월)` : '받은 금액 내 장부에 적기 +10P'}</button></section>

    <section class="sec"><div class="sec-h"><h2>최근 퀴즈·적립</h2></div>
      <div class="card">${rewards.length ? rewards.map(r => dealRow({ ...r, kind: 'reward' })).join('') : '<div class="empty">최근 올라온 정보가 없어요</div>'}</div></section>

    <section class="sec"><div class="sec-h"><h2>평점·의견 ${a.rating_count}</h2></div>
      <button class="btn" id="rate" style="width:100%">${my?.rating ? '내 평가 수정하기' : '평가 남기기 +20P'}</button>
      <div class="chips" style="margin-top:14px">${[['helpful', '도움순'], ['recent', '최신순'], ['high', '높은 평점'], ['low', '낮은 평점']]
        .map(([k, l]) => `<button class="chip ${rsort === k ? 'on' : ''}" data-rs="${k}">${l}</button>`).join('')}</div>
      <div class="card">${ratings.length ? ratings.map(r => reviewItem(r, my)).join('') : '<div class="empty">첫 평가를 남겨주세요! 다른 분들이 앱을 고를 때 큰 도움이 돼요.</div>'}</div>
    </section>`;

  const reload = () => viewAppDetail(id, q);
  $view.querySelectorAll('[data-rs]').forEach(b => b.onclick = () => location.hash = `#/apps/${id}?rsort=${b.dataset.rs}`);
  $view.querySelectorAll('[data-usage]').forEach(b => b.onclick = async () => {
    if (!requireLogin()) return;
    const status = b.classList.contains('on') ? null : b.dataset.usage;
    try { await api(`/apps/${id}/usage`, { body: { status } }); toast(status === 'using' ? '내 루틴에 넣었어요' : status ? '기록했어요' : '해제했어요'); reload(); }
    catch (e) { toast(e.message); }
  });
  $view.querySelector('#rate').onclick = () => requireLogin() && ratingSheet(a, my?.rating, tags, reload);
  $view.querySelector('#earn').onclick = () => requireLogin() && earningSheet(a, my?.earning, reload);
  $view.querySelectorAll('[data-helpful]').forEach(b => b.onclick = async () => {
    if (!requireLogin()) return;
    try { await api(`/ratings/${b.dataset.helpful}/helpful`, { body: {} }); reload(); } catch (e) { toast(e.message); }
  });
  $view.querySelectorAll('[data-report-rating]').forEach(b => b.onclick = () => requireLogin() && reportSheet('rating', b.dataset.reportRating));
  $view.querySelector('[data-del-rating]')?.addEventListener('click', async () => {
    if (!confirm('내 평가를 삭제할까요?')) return;
    await api(`/apps/${id}/ratings`, { method: 'DELETE' }); toast('삭제했어요'); reload();
  });
}

function reviewItem(r, my) {
  const mine = my?.rating?.id === r.id;
  const tagsHtml = [...(r.pros ? r.pros.split(',').map(t => `<span class="tag good">${esc(t)}</span>`) : []),
    ...(r.cons ? r.cons.split(',').map(t => `<span class="tag bad">${esc(t)}</span>`) : [])].join('');
  return `<div class="review">
    <div class="review-h">${stars(r.rating, 'sm')} <b>${esc(r.nickname)}</b>
      ${r.usage ? `<span class="badge ${r.usage === 'using' ? 'green' : ''}">${USAGE[r.usage]}</span>` : ''}
      ${r.period ? `<span class="badge">${PERIOD[r.period]}</span>` : ''}
      <span class="when">${ago(r.updated_at)}</span></div>
    ${tagsHtml ? `<div class="tag-cloud sm">${tagsHtml}</div>` : ''}
    <p>${esc(r.comment)}</p>
    <div class="review-f">
      ${mine ? `<button class="link-btn" data-del-rating>삭제</button>`
        : `<button class="entry-btn ${r.voted ? 'on' : ''}" data-helpful="${r.id}">도움돼요 ${r.helpful || ''}</button>
           <button class="link-btn" data-report-rating="${r.id}">신고</button>`}
    </div>
  </div>`;
}

function starInput(name, value, label, required) {
  return `<fieldset class="star-input"><legend>${label}${required ? ' <span class="vh">(필수)</span>' : ''}</legend>
    ${[5, 4, 3, 2, 1].map(n => `<label aria-label="${n}점"><input type="radio" name="${name}" value="${n}" ${value === n ? 'checked' : ''} ${required ? 'required' : ''}><span>★</span></label>`).join('')}</fieldset>`;
}

function ratingSheet(a, mine, tags, done) {
  const has = (field, t) => (mine?.[field] || '').split(',').includes(t);
  openSheet(`<h3>${esc(a.name)} 평가하기</h3>
    <form class="form" id="rf">
      ${starInput('rating', mine?.rating, '종합 별점', true)}
      <div class="sub-inputs">
        ${SUBS.map(([f, , l]) => `<label>${l}<select name="${f}"><option value="">선택 안 함</option>${[5, 4, 3, 2, 1].map(n => `<option value="${n}" ${mine?.[f] === n ? 'selected' : ''}>${n}점</option>`).join('')}</select></label>`).join('')}
      </div>
      <label>사용 기간 <select name="period"><option value="">선택 안 함</option>${Object.entries(PERIOD).map(([k, l]) => `<option value="${k}" ${mine?.period === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <fieldset class="tag-pick"><legend>좋았던 점</legend>${tags.pros.map(t => `<label><input type="checkbox" name="pros" value="${esc(t)}" ${has('pros', t) ? 'checked' : ''}><span>${esc(t)}</span></label>`).join('')}</fieldset>
      <fieldset class="tag-pick bad"><legend>아쉬운 점</legend>${tags.cons.map(t => `<label><input type="checkbox" name="cons" value="${esc(t)}" ${has('cons', t) ? 'checked' : ''}><span>${esc(t)}</span></label>`).join('')}</fieldset>
      <label>의견 <textarea name="comment" minlength="10" maxlength="500" required placeholder="실제로 써 보니 어땠나요? 하루 루틴, 출금 경험, 주의할 점 등 (10자 이상)">${esc(mine?.comment || '')}</textarea></label>
      <button class="btn">${mine ? '수정하기' : '등록하기 +20P'}</button>
      <p class="notice">추천인 코드·홍보 문구는 삭제될 수 있어요. 신고가 3건 쌓이면 자동으로 숨겨져요.</p>
    </form>`, el => el.querySelector('form').onsubmit = async e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const body = Object.fromEntries(fd);
      body.pros = fd.getAll('pros'); body.cons = fd.getAll('cons');
      try { const r = await api(`/apps/${a.id}/ratings`, { body }); closeSheet(); toast(r.earned ? `평가 고마워요! +${r.earned}P` : '평가를 수정했어요'); await loadMe(); done(); }
      catch (err) { toast(err.message); }
    });
}

function earningSheet(a, mine, done) {
  const last = new Date(Date.now() + 9 * 3600_000); last.setUTCMonth(last.getUTCMonth() - 1);
  openSheet(`<h3>${esc(a.name)}에서 받은 금액</h3>
    <form class="form">
      <label>받은 달 <input name="month" type="month" value="${mine?.month || last.toISOString().slice(0, 7)}" required></label>
      <label>그 달에 실제로 받은 금액(원) <input name="monthly_earned" type="number" min="0" max="1000000" inputmode="numeric" required value="${mine?.monthly_earned ?? ''}"></label>
      <button class="btn">장부에 적기</button>
      <p class="notice">나만 보는 내 장부의 번 돈에 더해져요. 앱 순서에는 쓰지 않아요.</p>
    </form>`, el => el.querySelector('form').onsubmit = async e => {
      e.preventDefault();
      try { await api(`/apps/${a.id}/earnings`, { body: Object.fromEntries(new FormData(e.target)) }); closeSheet(); toast('장부에 적었어요'); await loadMe(); done(); }
      catch (err) { toast(err.message); }
    });
}


// ── 앱테크 첫 화면: 내 루틴 · 오늘의 퀴즈·적립 · 앱 모음 ──
export async function viewApps(q) {
  const tab = ['quiz', 'share'].includes(q.get('tab')) ? q.get('tab') : q.get('tab') === 'rank' || ['sort', 'group', 'os', 'pay'].some(k => q.has(k)) ? 'rank' : 'routine';
  $view.innerHTML = `${pageTabs('앱테크', [['#/apps', '내 루틴', tab === 'routine'], ['#/apps?tab=quiz', '퀴즈·적립', tab === 'quiz'], ['#/apps?tab=rank', '앱 모음', tab === 'rank'], ['#/apps?tab=share', '루틴 구경', tab === 'share']])}<div id="ar">${skeleton(5)}</div>`;
  const root = $view.querySelector('#ar');
  return tab === 'rank' ? rankView(q, root) : tab === 'share' ? routinesList(root, q.get('show') || '', k => setQuery('#/apps', { tab: 'share', show: k })) : tab === 'quiz' ? quizView(q, root) : routineView(root);
}
/** 루틴 체크 한 줄: 홈과 앱테크 화면이 같이 쓴다 */
export const routineRow = (a, dots = false) => `<div class="row routine"><label class="check"><input type="checkbox" data-rt="${a.id}" ${a.done ? 'checked' : ''} aria-label="${esc(a.name)} 했어요"><span></span></label>${a.cat ? appIcon(a, 40) : ic('routine', 40)}
    <div class="main">${a.own ? (a.link ? `<a class="t" href="${safeUrl(a.link)}" target="_blank" rel="noopener">${esc(a.name)}</a>` : `<span class="t">${esc(a.name)}</span>`) : `<a class="t" href="#/apps/${a.id}">${esc(a.name)}</a><div class="m"><span>${esc(a.group)}</span></div>`}
    ${a.rewards.map(x => `<a class="routine-link" href="${safeUrl(x.link)}" target="_blank" rel="noopener">${esc(x.title)}</a>`).join('')}</div>${dots ? `<button class="dots" data-dots="${a.id}" aria-label="${esc(a.name)} 바꾸기">···</button>` : ''}</div>`;
export function bindRoutine(root, reload) {
  root.querySelectorAll('[data-rt]').forEach(c => c.onchange = async () => { try { await api(`/routine/${c.dataset.rt}/check`, { body: { on: c.checked } }); if (c.checked) buzz(); reload(c.checked); } catch (e) { c.checked = !c.checked; toast(e.message); } });
}
function addSheet(done) {
  let slot = '';
  openSheet(`<h3>할 일 더하기</h3><form class="form"><label>무엇을 챙길까요? <input name="name" maxlength="30" required autofocus placeholder="예: 은행 앱 출석, 카드사 룰렛"></label><fieldset class="fg" style="margin:0"><legend>언제 할까요?</legend><div class="opts">${SLOT.map(([k, l]) => `<button type="button" class="opt" data-s="${k}" aria-pressed="${k === ''}">${l}</button>`).join('')}</div></fieldset>
    <label>바로 갈 주소 <input name="link" type="url" placeholder="안 적어도 돼요"></label><button class="btn">더하기</button></form><p class="notice">앱테크 앱은 <a class="lk" href="#/apps?tab=rank">앱 모음</a>에서 고르면 그 앱의 퀴즈와 적립 소식도 함께 나와요.</p>`, el => {
    el.querySelectorAll('[data-s]').forEach(b => b.onclick = () => { slot = b.dataset.s; el.querySelectorAll('[data-s]').forEach(x => x.setAttribute('aria-pressed', x === b)); });
    onSubmit(el.querySelector('form'), async f => { await api('/routine', { body: { name: f.name.value, link: f.link.value, slot } }); closeSheet(); done(); }); });
}
async function routineView(root) {
  const r = await api('/routine'); const again = checked => routineView(root).then(() => { if (checked && root.querySelector('[data-all]')) openSheet(`<div class="cheer">${mascot('win', 150)}<h3>오늘 치 다 챙겼어요</h3><p class="lead">${r.streak > 1 ? `${r.streak}일째 이어 가는 중이에요.` : '내일 또 만나요.'}</p></div><div class="sheet-f"><button class="btn" data-close>좋아요</button></div>`); });
  if (!r.apps.length) {
    root.innerHTML = empty('매일 챙길 것을 정해 보세요', '쓰는 앱을 고르거나 직접 적으면 시간대별로 모아 드려요.', '<button class="btn ghost" id="ad">직접 적기</button> <a class="btn" href="#/apps?tab=rank">앱 고르기</a>', 'walk') + `<a class="see" href="#/apps?tab=share">${ic('hands', 38)}<span><b>다른 사람 루틴 보기</b><small>마음에 들면 저장하거나 내 루틴에 담아요</small></span><i aria-hidden="true">›</i></a><section class="sec"><div class="sec-h"><h2>종류별로 많이 받은 앱</h2><a href="#/apps?tab=rank">앱 모음</a></div><div class="card" id="tp"></div></section>`;
    root.querySelector('#ad').onclick = () => requireLogin() && addSheet(() => routineView(root));
    root.querySelector('#tp').innerHTML = (await api('/apps?start=1')).items.map(a => appRow(a)).join(''); return;
  }
  const n = r.apps.filter(a => a.done).length, all = n === r.apps.length;
  root.innerHTML = `<div class="rt-h" ${all ? 'data-all' : ''}>${mascot(all ? 'win' : 'walk', 118)}<b class="big num">${n}<i>/${r.apps.length}</i></b><p>${all ? '오늘 치 다 챙겼어요' : `${r.apps.length - n}개 남았어요`}${r.streak > 1 ? `, ${r.streak}일째` : ''}</p>
      <ol class="wk" aria-label="최근 7일">${r.days.map(d => `<li class="${d.day === r.today ? 'now' : ''}"><span>${'일월화수목금토'[new Date(d.day).getUTCDay()]}</span><i class="num ${d.n ? 'on' : ''}" aria-label="${d.n}개">${d.n || '·'}</i></li>`).join('')}</ol></div>
    ${SLOT.map(([k, l]) => { const g = r.apps.filter(a => (a.slot || '') === k); return g.length ? `<h2 class="slot">${l}<span class="num">${g.filter(a => a.done).length}/${g.length}</span></h2><div class="card">${g.map(a => routineRow(a, true)).join('')}</div>` : ''; }).join('')}
    <div class="hm-b" style="margin-top:14px"><button class="btn ghost" id="ad">직접 적기</button><a class="btn ghost" href="#/apps?tab=rank">앱 더하기</a></div><button class="btn wide" id="sh" style="margin-top:8px">내 루틴 공유하기</button><a class="see" href="#/apps?tab=share">${ic('hands', 38)}<span><b>다른 사람 루틴 보기</b><small>마음에 들면 저장하거나 내 루틴에 담아요</small></span><i aria-hidden="true">›</i></a>`; root.querySelector('#sh').onclick = act(shareSheet);
  bindRoutine(root, again); root.querySelector('#ad').onclick = () => addSheet(() => routineView(root));
  root.querySelectorAll('[data-dots]').forEach(b => b.onclick = () => { const a = r.apps.find(x => String(x.id) === b.dataset.dots);
    openSheet(`<h3>${esc(a.name)}</h3><fieldset class="fg"><legend>언제 할까요?</legend><div class="opts">${SLOT.map(([k, l]) => `<button class="opt" data-s="${k}" aria-pressed="${(a.slot || '') === k}">${l}</button>`).join('')}</div></fieldset><button class="btn ghost wide" id="rm">루틴에서 빼기</button>`, el => {
      el.querySelectorAll('[data-s]').forEach(x => x.onclick = act(async () => { await api(`/routine/${a.id}/slot`, { body: { slot: x.dataset.s } }); closeSheet(); routineView(root); }));
      el.querySelector('#rm').onclick = act(async () => { await api('/routine/' + a.id, { method: 'DELETE' }); closeSheet(); toast('루틴에서 뺐어요'); routineView(root); }); }); });
}
/** 퀴즈·적립 한 줄: 앱 이름을 먼저, 했는지 표시할 수 있게. 홈도 같이 쓴다 */
export const rewardRow = (r, d) => { const later = r.day === d.today ? r.opens.find(h => h > d.hour) : null, name = r.store && !r.title.startsWith(r.store) ? r.store : '';
  return `<div class="row routine qz"><label class="check"><input type="checkbox" data-rw="${r.id}" ${r.done ? 'checked' : ''} aria-label="${esc(name)} ${esc(r.title)} 했어요"><span></span></label>${r.icon ? `<span class="ak">${appIcon(r, 40)}${ic(rewardKind(r.title), 22)}</span>` : ic(rewardKind(r.title), 40)}<a class="main" href="${safeUrl(r.link)}" target="_blank" rel="noopener"><span class="t">${name ? `<b>${esc(name)}</b> ` : ''}${esc(r.title)}</span><span class="m">${later ? `<b class="op">${later}시에 열려요</b>` : ''}<span>${r.day === d.today ? r.time : `${+r.day.slice(5, 7)}월 ${+r.day.slice(8)}일`}에 올라옴</span>${r.mine ? '<span class="badge green">내 앱</span>' : ''}</span></a></div>`; };
export function bindRewards(root, reload) {
  root.querySelectorAll('[data-rw]').forEach(c => c.onchange = async () => { if (!requireLogin()) { c.checked = false; return; } try { await api(`/rewards/${c.dataset.rw}/check`, { body: { on: c.checked } }); if (c.checked) buzz(); reload(); } catch (e) { c.checked = !c.checked; toast(e.message); } });
}
async function quizView(q, root) {
  const d = await api('/rewards'), word = (q.get('q') || '').trim(), app = q.get('app') || '', yest = new Date(Date.parse(d.today) - 864e5).toISOString().slice(0, 10);
  const hit = d.items.filter(r => (!app || (app === 'mine' ? r.mine : r.store === app)) && (!word || `${r.store || ''} ${r.title}`.toLowerCase().includes(word.toLowerCase())));
  const cnt = {}; for (const r of d.items) if (r.store && r.day === d.today) cnt[r.store] = (cnt[r.store] || 0) + 1; const apps = Object.entries(cnt).sort((a, b) => b[1] - a[1]).map(x => x[0]); if (app && app !== 'mine' && !apps.includes(app)) apps.unshift(app);
  const td = hit.filter(r => r.day === d.today), n = td.filter(r => r.done).length, link = a => setQuery('#/apps', { tab: 'quiz', q: word, app: a }), group = (t, l) => l.length ? `<h2 class="slot">${t}<span class="num">${l.length}개</span></h2><div class="card">${l.map(r => rewardRow(r, d)).join('')}</div>` : '';
  root.innerHTML = `<form class="find" role="search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg><input name="q" placeholder="앱 이름이나 퀴즈 이름" value="${esc(word)}" aria-label="퀴즈·적립 찾기" enterkeyhint="search"><button class="btn sm">찾기</button></form>
    <nav class="chips" style="margin-top:10px" aria-label="앱으로 고르기"><a class="chip ${app ? '' : 'on'}" href="${link('')}">전체</a>${d.items.some(r => r.mine) ? `<a class="chip ${app === 'mine' ? 'on' : ''}" href="${link('mine')}">내 앱</a>` : ''}${apps.map(a => `<a class="chip ${app === a ? 'on' : ''}" href="${esc(link(a))}">${esc(a)}${cnt[a] ? ` <span class="num">${cnt[a]}</span>` : ''}</a>`).join('')}</nav>
    ${td.length ? `<div class="qh"><b class="num">오늘 ${td.length}개 중 ${n}개 했어요</b><div class="bar"><i style="width:${n / td.length * 100}%"></i></div></div>` : ''}
    ${hit.length ? group('오늘', td) + group('어제', hit.filter(r => r.day === yest)) + group('그 전', hit.filter(r => r.day < yest)) : empty(word || app ? '맞는 퀴즈·적립이 없어요' : '올라온 퀴즈·적립이 없어요', word || app ? '다른 앱을 골라 보세요.' : '15분마다 새로 모아요.', word || app ? '<a class="btn ghost" href="#/apps?tab=quiz">모두 보기</a>' : '')}
    <p class="notice">공개 RSS의 제목과 링크예요. 누르면 원문으로 가고, 정답은 원문에 있어요. 최근 사흘 치를 보여 드려요.</p>`;
  root.querySelector('form').onsubmit = e => { e.preventDefault(); location.hash = setQuery('#/apps', { tab: 'quiz', app, q: e.target.q.value.trim() }); };
  bindRewards(root, () => { const y = scrollY; quizView(q, root).then(() => scrollTo(0, y)); });
}
