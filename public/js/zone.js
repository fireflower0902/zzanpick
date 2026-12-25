// 짠내존: 지도에 가격표를 꽂아 보여 준다. 지도 라이브러리는 이 화면에서만 불러온다
import { $view, state, api, esc, won, ago, toast, openSheet, closeSheet, onSubmit, act, requireLogin, setQuery, store, empty, reportSheet, safeUrl, buzz } from './core.js';
import { tag, CHEAP, sidoShort } from './icons.js';
import { mascot } from './char.js';
import { foodIcon } from './food.js';

let lib, regions; const SEOUL = [126.9784, 37.5665];
const loadLib = () => lib ||= new Promise((ok, no) => { const c = document.createElement('link'); c.rel = 'stylesheet'; c.href = new URL('../vendor/maplibre-gl.css', import.meta.url).href; const css = new Promise(r => { c.onload = c.onerror = r; }); document.head.append(c); const s = document.createElement('script'); s.src = new URL('../vendor/maplibre-gl.js', import.meta.url).href; s.onload = () => css.then(() => ok(window.maplibregl)); s.onerror = () => { lib = null; no(new Error('지도를 불러오지 못했어요')); }; document.head.append(s); });
const loadRegions = async () => regions ||= await api('/zone/regions');
const kindName = k => [...regions.kinds.eat, ...regions.kinds.cafe].find(x => x.key === k)?.name || k;
const short = a => a.replace(/^\S+(특별시|광역시|특별자치시|특별자치도|도)\s/, '');
// 평균보다 싼 메뉴가 가격표에 적힌 것과 다르면 그 메뉴 이름과 값도 적는다
const gainLine = p => p.gain ? `<small class="sv">${p.gain.price === p.price ? '' : `${esc(p.gain.name)} ${won(p.gain.price)}, `}평균보다 ${won(p.gain.save)} 싸요</small>` : '';
// 싸다고 본 근거: 같은 지역, 같은 음식의 보통값(가운데 값)과 견준다
const where = w => w === '전국' ? '전국' : w; export const whyLine = p => p.why ? `<small class="sv">${p.why.name && p.why.name !== p.hit ? `${esc(p.why.name)} ${won(p.why.price)}, ` : ''}${where(p.why.where)} ${esc(p.why.tag)}보다 ${p.why.off}% 싸요</small>` : '';
export const topBadge = p => p.grade === 2 ? ' <i class="top">아주 싼 집</i>' : '';
export const placeRow = (p, sort) => `<button class="pl" data-p="${p.id}"><i class="fi">${foodIcon(p.kind || p.cat, 38)}</i><span><strong>${esc(p.name)}${topBadge(p)}</strong><small><em>${esc(p.hit || p.menus[0]?.[0] || '')}</em> · ${p.km != null ? `${p.km < 1 ? `${Math.round(p.km * 100) * 10}m` : `${p.km.toFixed(1)}km`} · ` : ''}${esc(short(p.addr) || p.sigungu)}</small>${sort === 'gain' ? gainLine(p) : whyLine(p) || gainLine(p)}</span>${tag(p.price)}</button>`;

// 지역 평균과 견준 줄: 견줄 수 있는 메뉴가 있을 때만
// 메뉴마다 이 지역 보통값과 견준 자리
const markBox = p => { const l = p.marks.filter(x => x.off > 0).slice(0, 3); return p.eat && l.length ? `<div class="mk"><h3>${p.grade ? '왜 싼 집인가요?' : '이 지역 값과 견주면'}</h3>${l.map(x => `<p><span>${esc(x.name)}</span><b class="${x.grade ? 'sv' : ''}">${x.off}% 싸요</b><small>${where(x.area)} ${esc(x.tag)} ${x.n}곳의 가운데 값은 ${won(x.mid)}${x.grade === 2 ? ', 가장 싼 10%에 들어요' : ''}</small></p>`).join('')}</div>` : ''; };
const avgBox = p => { const l = p.menus.map(([n, w], i) => [n, w, p.avgs?.[i]]).filter(x => x[2]); if (!l.length) return ''; const top = Math.max(...l.map(x => Math.max(x[1], x[2].avg)));
  return `<div class="avg"><h3>${l[0][2].area} 평균과 견주면</h3>${l.slice(0, 3).map(([n, w, a]) => `<div><p><span>${esc(n)}</span><b class="${a.save > 0 ? 'sv' : ''}">${a.save > 0 ? `${won(a.save)} 싸요` : a.save < 0 ? `${won(-a.save)} 비싸요` : '같아요'}</b></p><div class="ab"><i style="width:${w / top * 100}%"></i><span class="num">${won(w)}</span></div><div class="ab all"><i style="width:${a.avg / top * 100}%"></i><span class="num">평균 ${won(a.avg)}</span></div></div>`).join('')}<small>${p.dining.source}, ${p.dining.as_of.slice(0, 4)}년 ${+p.dining.as_of.slice(5)}월</small></div>`; };
function ateSheet(p, done) {
  let k = p.menus.findIndex(m => m[1] === p.price); if (k < 0) k = 0;
  openSheet(`<h3>무엇을 드셨어요?</h3><p class="lead">오늘 쓴 돈에 적어 둘게요. 평균보다 덜 냈으면 아낀 돈에도 더해요.</p><form class="form"><div class="opts">${p.menus.map((m, i) => `<button type="button" class="opt" data-m="${i}">${esc(m[0])}<i class="num">${won(m[1])}</i></button>`).join('')}</div><label>낸 돈 <div class="amt"><input name="price" inputmode="numeric" required><b>원</b></div></label><label class="tg wide" id="chg" hidden><input type="checkbox" name="changed"><span></span>메뉴판 값이 이 값으로 바뀌었어요<small>두 명이 같은 값을 알려 주면 바로 고쳐요</small></label><button class="btn">적기</button></form>`, el => {
    const diff = () => { const n = +f.price.value.replace(/\D/g, ''); el.querySelector('#chg').hidden = !n || n === p.menus[k][1]; if (el.querySelector('#chg').hidden) f.changed.checked = false; };
    const f = el.querySelector('form'), paint = () => { el.querySelectorAll('[data-m]').forEach(b => b.setAttribute('aria-pressed', +b.dataset.m === k)); f.price.value = p.menus[k][1].toLocaleString(); diff(); }; paint(); el.querySelectorAll('[data-m]').forEach(b => b.onclick = () => { k = +b.dataset.m; paint(); }); f.price.oninput = () => { const n = +f.price.value.replace(/\D/g, ''); f.price.value = n ? n.toLocaleString() : ''; diff(); };
    onSubmit(f, async () => { const r = await api(`/zone/${p.id}/ate`, { body: { menu: p.menus[k][0], price: +f.price.value.replace(/\D/g, ''), changed: f.changed.checked } }); buzz(); done();
      if (!r.saved) { closeSheet(); return toast(`적었어요. ${r.total > r.goal ? `하루 목표보다 ${won(r.total - r.goal)} 더 썼어요` : `목표까지 ${won(r.goal - r.total)} 남았어요`}`, { label: '기록 보기', run: () => location.hash = '#/spend' }); }
      openSheet(`<div class="cheer">${mascot('eat', 150)}<h3>${won(r.saved)} 아꼈어요</h3><p class="lead">${r.area} 평균 ${won(r.avg)}보다 덜 냈어요.<br>이번 달 짠내존에서 아낀 돈은 모두 <b>${won(r.month_saved)}</b>이에요.</p></div><div class="sheet-f"><a class="btn ghost" href="#/ledger">성적표 보기</a><button class="btn" data-close>좋아요</button></div>`); }); });
}

export async function viewZone(q) {
  const NONE = { cheap: false, kind: 'eat', cats: [], menus: [], min: '', max: '', ok: false, walk: '', traits: [] }, f = { ...NONE, sort: 'price', ...store.get('zone_f4', {}), walk: '', q: '' }; let map, marks = [], sel = null, req = 0, data = null, saved = q.get('saved') === '1', me = null, gl, tab = 'list', budget = null;
  const area = store.get('zone_area', null), at = store.get('zone_at', null);
  $view.innerHTML = `<section class="zone" aria-label="짠내존"><h1 class="vh">짠내존</h1><div id="map"></div>
    <div class="z-top"><div class="z-row"><button class="fbtn" id="rg">${esc(area ? area.sigungu || area.sido : '동네 고르기')}</button><form class="find" id="zf" role="search" style="padding:1px 4px 1px 12px"><input name="q" placeholder="메뉴나 가게 이름" aria-label="메뉴나 가게 이름 찾기" enterkeyhint="search"></form></div><div class="chips" id="zc" role="group" aria-label="조건"></div><div class="z-menu" id="zm" role="group" aria-label="먹고 싶은 것"></div></div>
    <button class="z-loc" id="loc" aria-label="내 주변 보기"><svg class="ic-s" viewBox="0 0 24 24"><circle cx="12" cy="12" r="6"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg></button>
    <div class="z-sheet" data-h="low"><button class="z-grab" id="grab" aria-label="목록 펼치기"><span id="zn">찾고 있어요…</span></button><div class="z-body" id="zb"></div></div></section>`;
  const sheet = $view.querySelector('.z-sheet'), body = $view.querySelector('#zb'), cap = $view.querySelector('#zn'), alive = () => sheet.isConnected;
  const size = h => { sheet.dataset.h = h; $view.querySelector('#grab').setAttribute('aria-label', h === 'full' ? '목록 접기' : '목록 펼치기'); };

  // ── 조건 ── 지도 위에는 자주 쓰는 것만, 전체는 필터 화면에서. 누른 자리로 바로 연다
  // 종류는 서버가 준다(server/kinds.js). 고른 것은 cats(종류)와 menus(그 안의 메뉴)로 나눠 갖는다
  const KIND = { eat: '식당', cafe: '카페·간식', life: '머리·세탁·목욕' }, LIFE = ['머리', '세탁', '목욕', '그 밖'], kindsIn = k => k === 'life' ? LIFE.map(x => ({ key: x, name: x, menus: [] })) : regions?.kinds[k] || [], nameOf = k => kindsIn(f.kind).find(x => x.key === k)?.name || k;
  /** 고른 음식 이름들: 메뉴까지 골랐으면 메뉴, 아니면 종류 */
  const picked = () => [...f.cats.filter(k => !kindsIn(f.kind).find(x => x.key === k)?.menus.some(m => f.menus.includes(m))).map(nameOf), ...f.menus];
  const wn = n => `${n >= 10000 ? `${Math.floor(n / 10000)}만` : ''}${n % 10000 ? `${n % 10000 / 1000}천` : ''}원`, capText = (a, b) => a && b ? `${wn(a)}~${wn(b)}` : b ? `${wn(b)} 이하` : a ? `${wn(a)} 이상` : '', few = l => l.length > 1 ? `${l[0]} 외 ${l.length - 1}` : l[0];
  const nSet = () => (f.kind !== 'eat') + !!f.cats.length + !!f.menus.length + !!(f.min || f.max) + f.cheap + f.ok + !!f.walk + !!f.traits.length;
  const save = () => store.set('zone_f4', { cheap: f.cheap, kind: f.kind, cats: f.cats, menus: f.menus, min: f.min, max: f.max, ok: f.ok, traits: f.traits, sort: f.sort });
  const set = p => { Object.assign(f, p); save(); chips(); circle(); sel = null; refresh(); };
  const FI = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="17" r="2.2"/></svg>';
  const chips = () => {
    const n = nSet(), c = (k, l, on) => `<button class="chip dn ${on ? 'on' : ''}" data-open="${k}">${l}</button>`;
    $view.querySelector('#zc').innerHTML = `<button class="chip flt ${n ? 'on' : ''}" data-open="" aria-label="필터${n ? ` ${n}개 켜짐` : ''}">${FI}${n || ''}</button>${c('price', capText(+f.min, +f.max) || '가격 전체', f.min || f.max)}<button class="chip ${f.cheap ? 'on' : ''}" data-cheap aria-pressed="${f.cheap}">싼 집만</button>${c('cat', picked().length ? few(picked()) : f.kind === 'eat' ? '음식 종류' : KIND[f.kind], picked().length || f.kind !== 'eat')}
      <button class="chip ${f.walk ? 'on' : ''}" data-walk>걸어서 10분</button><button class="chip ${f.ok ? 'on' : ''}" data-ok>영업 확인</button><button class="chip ${saved ? 'on' : ''}" data-saved>찜</button>`;
    $view.querySelectorAll('[data-open]').forEach(b => b.onclick = act(() => filterSheet(b.dataset.open))); $view.querySelector('[data-cheap]').onclick = () => { saved = false; set({ cheap: !f.cheap }); toast(f.cheap ? '같은 지역, 같은 음식끼리 견줘서 싼 집만 보여요' : '착한가격업소를 모두 보여요'); };
    // 음식 빨리 고르기: 그림을 눌러 하나만 고른다. 여러 개나 메뉴까지는 필터에서
    const zm = $view.querySelector('#zm'); if (regions) { const x = zm.scrollLeft; zm.innerHTML = [{ key: '', name: '전체' }, ...kindsIn(f.kind)].map(k => `<button data-m="${k.key}" aria-pressed="${k.key ? f.cats.includes(k.key) : !f.cats.length && !f.menus.length}">${foodIcon(k.key || 'all', 34)}<span>${esc(k.name)}</span></button>`).join(''); zm.scrollLeft = x;
      zm.querySelectorAll('button').forEach(b => b.onclick = () => { saved = false; set({ menus: [], cats: b.dataset.m && !(f.cats.length === 1 && f.cats[0] === b.dataset.m) ? [b.dataset.m] : [] }); }); }
    $view.querySelector('[data-ok]').onclick = () => set({ ok: !f.ok }); $view.querySelector('[data-walk]').onclick = () => f.walk ? set({ walk: '' }) : locate(() => set({ walk: 800 }));
    $view.querySelector('[data-saved]').onclick = () => { if (!saved && !requireLogin()) return; saved = !saved; chips(); sel = null; refresh(); };
  };
  const query = x => ({ cheap: (x.cheap ?? f.cheap) ? 1 : '', kind: x.kind === 'eat' ? '' : x.kind, cat: x.cats.join(','), menu: x.menus.join(','), min: x.min, max: x.max, ok: x.ok ? 1 : '', trait: x.traits.join(','), q: f.q, ...(me ? { mlat: me[1], mlng: me[0], walk: x.walk } : {}) });
  const box = () => { const b = map.getBounds(); return { s: b.getSouth(), w: b.getWest(), n: b.getNorth(), e: b.getEast() }; };
  // 필터 화면: 고를 때마다 이 화면에 몇 곳이 남는지 바로 보여 준다
  const filterSheet = async at => {
    const R = await loadRegions(), only = at === 'price', d = { cheap: f.cheap, kind: f.kind, cats: [...f.cats], menus: [...f.menus], min: f.min, max: f.max, ok: f.ok, walk: f.walk, traits: [...f.traits] }; let n = 0;
    openSheet(`<div class="sheet-h"><h3>${only ? '가격' : '필터'}</h3><button class="link-btn" id="fx">처음으로</button></div><div id="fb"></div><div class="sheet-f stick"><button class="btn wide" id="fo">보기</button></div>`, el => {
      const fb = el.querySelector('#fb');
      const draw = c => {
        const life = d.kind === 'life', step = life ? 5000 : 1000, N = life ? 10 : 15, top = Math.max(1, ...(c?.hist || [])), lo = d.min ? d.min / step : 0, hi = d.max ? d.max / step : N + 1, inn = (j, x, y) => j >= x && j < y, opt = (k, v, on, m) => `<button class="opt ${m === 0 && !on ? 'zero' : ''}" data-k="${k}" data-v="${esc(v)}" aria-pressed="${on}">${esc(v)}${m != null ? `<i class="num">${m}</i>` : ''}</button>`;
        const own = !life && budget >= 3000 ? Math.min(15000, Math.floor(budget / 1000) * 1000) : 0, picks = [['', '상관없음'], ...(life ? [5000, 10000, 20000, 30000] : [5000, 7000, 8000, 10000, 15000]).map(v => [v, capText(0, v)])];
        const cheapBox = `<label class="tg wide chw"><input type="checkbox" id="fc1" ${d.cheap ? 'checked' : ''}><span></span>싼 집만<small>같은 지역, 같은 음식을 파는 집들과 견줘 값이 싼 쪽 4분의 1에 드는 곳이에요. 밥집은 1만원 이하 메뉴로만 견줘요.</small></label>`;
        const priceBox = `<fieldset class="fg" data-at="price"><legend>${only ? '' : '가격 '}<b class="num" id="pv">${capText(+d.min, +d.max) || '상관없음'}</b>${d.menus.length || d.cats.length && !life ? '<small>고른 음식의 값으로 골라요</small>' : ''}</legend>
            <div class="opts">${picks.map(([v, l]) => `<button class="opt" data-k="cap" data-v="${v}" aria-pressed="${!d.min && String(d.max) === String(v)}">${l}</button>`).join('')}${own ? `<button class="opt own" data-k="cap" data-v="${own}">오늘 남은 돈 ${capText(0, own)}</button>` : ''}</div>
            <div class="hist" aria-hidden="true">${Array.from({ length: N + 1 }, (_, j) => `<i class="${inn(j, lo, hi) ? 'in' : ''}" style="height:${c ? Math.round((c.hist[j] || 0) / top * 100) : 0}%"></i>`).join('')}</div>
            <div class="dual"><input type="range" id="p0" min="0" max="${N}" value="${lo}" aria-label="가장 낮은 값" aria-valuetext="${d.min ? wn(d.min) : '제한 없음'}"><input type="range" id="p1" min="1" max="${N + 1}" value="${hi}" aria-label="가장 높은 값" aria-valuetext="${d.max ? wn(d.max) : '제한 없음'}"></div><p class="ends num"><span>0원</span><span>${wn(N * step)} 넘게</span></p></fieldset>`;
        fb.innerHTML = only ? priceBox + cheapBox : `<fieldset class="fg"><legend>무엇을 찾나요</legend><div class="seg">${Object.entries(KIND).map(([k, l]) => `<button data-k="kind" data-v="${k}" aria-pressed="${d.kind === k}">${l}</button>`).join('')}</div></fieldset>
          ${priceBox}${cheapBox}
          <fieldset class="fg" data-at="cat"><legend>${life ? '종류' : '음식 종류'} <small>여러 개 골라도 돼요</small></legend><div class="fk">${kindsIn(d.kind).map(k => { const n = c ? c.cats[k.key] || 0 : null, on = d.cats.includes(k.key); return `<button data-k="cats" data-v="${k.key}" aria-pressed="${on}" class="${n === 0 && !on ? 'zero' : ''}">${foodIcon(k.key, 42)}<span>${esc(k.name)}</span><i class="num">${n ?? ''}</i></button>`; }).join('')}</div>
            ${kindsIn(d.kind).filter(k => d.cats.includes(k.key) && k.menus.length > 1).map(k => `<div class="fk-m"><b>${esc(k.name)} 가운데</b><div class="opts">${k.menus.map(m => opt('menus', m, d.menus.includes(m), c ? c.menus[m] || 0 : null)).join('')}</div></div>`).join('')}</fieldset>
          <fieldset class="fg"><legend>내 위치에서</legend><div class="opts">${[['', '상관없음'], [400, '걸어서 5분'], [800, '걸어서 10분'], [1600, '걸어서 20분']].map(([v, l]) => `<button class="opt" data-k="walk" data-v="${v}" aria-pressed="${String(d.walk) === String(v)}">${l}</button>`).join('')}</div></fieldset>
          ${d.kind === 'eat' && c && (Object.keys(c.traits).length || d.traits.length) ? `<fieldset class="fg"><legend>가 본 사람이 고른 특징</legend><div class="opts">${R.traits.filter(m => c.traits[m] || d.traits.includes(m)).map(m => opt('traits', m, d.traits.includes(m), c.traits[m] || 0)).join('')}</div></fieldset>` : ''}
          <label class="tg wide"><input type="checkbox" id="fk" ${d.ok ? 'checked' : ''}><span></span>영업을 확인한 곳만<small>상가정보에 같은 가게가 있거나, 석 달 안에 다녀온 사람이 확인한 곳</small></label>`;
        fb.querySelectorAll('[data-k]').forEach(b => b.onclick = () => { const { k, v } = b.dataset;
          if (k === 'kind') { if (d.kind !== v) Object.assign(d, { kind: v, cats: [], menus: [], min: '', max: '', traits: [] }); return count(); }
          if (k === 'cap') { Object.assign(d, { min: '', max: v ? +v : '' }); return count(); }
          if (k === 'walk') return v ? locate(() => { d.walk = +v; count(); }) : (d.walk = '', count());
          d[k] = d[k].includes(v) ? d[k].filter(x => x !== v) : [...d[k], v]; if (k === 'cats' && !d.cats.includes(v)) d.menus = d.menus.filter(m => !kindsIn(d.kind).find(x => x.key === v).menus.includes(m)); count(); }); // 종류를 끄면 그 안에서 고른 메뉴도 끈다
        // 손잡이 둘: 서로 넘어가지 못하게 하고, 놓을 때 다시 센다
        const p0 = fb.querySelector('#p0'), p1 = fb.querySelector('#p1'), slide = e => { if (+p0.value >= +p1.value) e.target === p0 ? p0.value = p1.value - 1 : p1.value = +p0.value + 1; d.min = +p0.value ? p0.value * step : ''; d.max = +p1.value > N ? '' : p1.value * step; fb.querySelector('#pv').textContent = capText(+d.min, +d.max) || '상관없음'; fb.querySelectorAll('.hist i').forEach((x, j) => x.classList.toggle('in', inn(j, +p0.value, +p1.value))); };
        p0.oninput = p1.oninput = slide; p0.onchange = () => count('#p0'); p1.onchange = () => count('#p1');
        fb.querySelector('#fc1').onchange = e => { d.cheap = e.target.checked; count('#fc1'); }; if (only) return;
        fb.querySelector('#fk').onchange = e => { d.ok = e.target.checked; count('#fk'); };
      };
      // 다시 그려도 누르던 자리와 스크롤을 지킨다
      const count = async keep => { const mine = ++n, foc = keep || (document.activeElement?.dataset?.k ? `[data-k="${document.activeElement.dataset.k}"][data-v="${document.activeElement.dataset.v}"]` : ''), wrap = el.closest('.sheet-inner') || el, y = wrap.scrollTop;
        const c = map ? await api(setQuery('/zone/facets', { ...query(d), ...box() })).catch(() => null) : null; if (mine !== n || !fb.isConnected) return; draw(c); wrap.scrollTop = y; if (foc) fb.querySelector(foc)?.focus({ preventScroll: true });
        const go = el.querySelector('#fo'); go.textContent = !c ? '이 조건으로 보기' : c.total ? `${c.total.toLocaleString()}곳 보기` : '이 화면에는 없어요'; go.classList.toggle('off', c?.total === 0); };
      draw(null); count().then(() => at && fb.querySelector(`[data-at=${at}]`)?.scrollIntoView({ block: 'start' }));
      el.querySelector('#fx').onclick = () => { Object.assign(d, only ? { min: '', max: '', cheap: false } : structuredClone(NONE)); count(); };
      el.querySelector('#fo').onclick = () => { closeSheet(); saved = false; set(d); };
    });
  };
  // 걸어갈 수 있는 범위를 지도에 동그라미로
  const circle = () => { if (!map?.isStyleLoaded?.() && !map?.getSource?.('walk')) return; const k = f.walk && me ? f.walk / 1000 : 0, pts = k ? Array.from({ length: 65 }, (_, i) => { const t = i / 64 * 2 * Math.PI; return [me[0] + k / (111.32 * Math.cos(me[1] * Math.PI / 180)) * Math.cos(t), me[1] + k / 110.57 * Math.sin(t)]; }) : [];
    const g = { type: 'FeatureCollection', features: k ? [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [pts] } }] : [] };
    if (map.getSource('walk')) map.getSource('walk').setData(g); else { map.addSource('walk', { type: 'geojson', data: g }); map.addLayer({ id: 'walk-f', type: 'fill', source: 'walk', paint: { 'fill-color': '#1D63D8', 'fill-opacity': .07 } }); map.addLayer({ id: 'walk-l', type: 'line', source: 'walk', paint: { 'line-color': '#1D63D8', 'line-width': 1.6, 'line-dasharray': [2, 2] } }); }
    if (k) map.fitBounds([[pts[32][0], pts[48][1]], [pts[0][0], pts[16][1]]], { padding: 24, duration: 400 }); };

  // ── 목록과 핀 ──
  const list = () => {
    sel = null; paintSel(); const { total, items } = data;
    cap.innerHTML = saved ? `찜한 곳 <b>${total}</b>` : total ? `${f.walk ? `걸어서 ${f.walk / 80}분 안에` : '이 화면에'} ${f.cheap ? '싼 ' : ''}${picked().length === 1 ? `${esc(picked()[0])} ` : ''}${f.cheap && !picked().length ? '집 ' : ''}<b>${total.toLocaleString()}곳</b>${total > 1 ? `, ${won(data.lo)}부터` : ''}` : f.walk ? `걸어서 ${f.walk / 80}분 안에는 없어요` : '이 화면에는 없어요';
    const on = nSet() || f.q, tabs = map && !saved && f.kind === 'eat' ? `<div class="z-tab"><button data-tb="list" aria-pressed="${tab === 'list'}">가게</button><button data-tb="best" aria-pressed="${tab === 'best'}">메뉴별 최저가</button>${items.length > 1 ? '<button class="pk" id="pk">골라 주세요</button>' : ''}</div>` : ''; if (tab === 'best' && tabs) return best(tabs);
    body.innerHTML = tabs + (items.length ? `${saved ? '' : `<div class="srt" role="group" aria-label="순서">${[['price', '싼 순'], ['near', '가까운 순'], ...(f.kind === 'eat' ? [['gain', '평균보다 싼 순']] : [])].map(([k, l]) => `<button data-sort="${k}" aria-pressed="${f.sort === k}">${l}</button>`).join('')}${f.sort === 'gain' || !items.some(p => p.grade === 2) ? '' : '<span>아주 싼 집</span>'}</div>`}<div class="card">${items.map(p => placeRow(p, f.sort)).join('')}</div>${f.cheap && !saved && total < 8 && map ? `<div class="two" style="margin:12px 0 0"><button class="btn ghost" id="zo">지도 넓히기</button><button class="btn ghost" id="fa">모두 보기</button></div>` : ''}${total > items.length && !saved ? '<p class="dim c">지도를 넓히거나 옮기면 더 볼 수 있어요.</p>' : ''}<button class="btn ghost wide" id="addp">아는 곳 제보하기</button><p class="notice">행정안전부 착한가격업소(2026년 9월)와 사용자 제보예요. 가격은 바뀌었을 수 있어요. “몇 % 싸요”와 “아주 싼 집”은 이 자료 안에서 같은 지역, 같은 음식끼리 견준 거예요. 평균은 한국소비자원 참가격의 지역별 외식비(2026년 11월)예요.</p>`
      : saved ? empty('찜한 곳이 없어요', '가게를 열어 “찜하기”를 누르면 여기에 모여요.', '', 'eat') : empty(on ? '이 조건에 맞는 곳이 없어요' : '여기엔 아직 없어요', on ? '조건을 줄이거나 지도를 넓혀 보세요.' : '지도를 옮기거나, 아는 곳을 제보해 주세요.', `<span class="two" style="justify-content:center;gap:8px">${f.cheap ? '<button class="btn ghost" id="fa">모두 보기</button>' : on ? '<button class="btn ghost" id="fc">조건 지우기</button>' : ''}${map ? '<button class="btn" id="zo">지도 넓히기</button>' : ''}</span><br><button class="link-btn" id="addp">아는 곳 제보하기</button>`, 'eat')); bindTabs(); body.querySelector('#fa')?.addEventListener('click', () => set({ cheap: false }));
    body.querySelectorAll('[data-sort]').forEach(b => b.onclick = () => { f.sort = b.dataset.sort; save(); refresh(); }); body.querySelector('#zo')?.addEventListener('click', () => { if (f.walk) set({ walk: '' }); map.easeTo({ zoom: map.getZoom() - 1.6 }); }); body.querySelector('#fc')?.addEventListener('click', () => { f.q = ''; $view.querySelector('#zf input').value = ''; set(structuredClone(NONE)); });
    body.querySelectorAll('[data-p]').forEach(b => b.onclick = () => open(+b.dataset.p, true)); body.querySelector('#addp')?.addEventListener('click', () => requireLogin() && addMode());
  };
  const bindTabs = () => { body.querySelectorAll('[data-tb]').forEach(b => b.onclick = () => { tab = b.dataset.tb; if (sheet.dataset.h === 'low') size('mid'); list(); }); body.querySelector('#pk')?.addEventListener('click', act(pickOne)); };
  // 메뉴별 최저가: 지금 지도에 보이는 곳에서 음식마다 가장 싼 집
  const best = act(async tabs => { const my = req, { items } = await api(setQuery('/zone/best', { ...box(), min: f.min, max: f.max })); if (my !== req || sel || tab !== 'best') return;
    body.innerHTML = tabs + (items.length ? `<div class="card bst">${items.map(x => `<button data-p="${x.id}"><i class="fi">${foodIcon(x.kind, 34)}</i><b>${esc(x.tag)}</b><span><strong class="num">${won(x.price)}</strong><small>${esc(x.place)}${x.off >= 10 ? ` <i class="sv">${x.off}% 싸요</i>` : ''}</small></span></button>`).join('')}</div><p class="notice">지금 지도에 보이는 곳에서 음식마다 가장 싼 집이에요. 몇 %는 ${esc(items[0].area)}에서 같은 음식을 파는 집들의 가운데 값과 견준 거예요.</p>` : empty('여기엔 아직 없어요', '지도를 옮기거나 넓혀 보세요.', '', 'eat')); bindTabs(); body.querySelectorAll('[data-p]').forEach(b => b.onclick = () => open(+b.dataset.p, true)); });
  // 못 고르겠을 때: 지금 조건에 맞는 곳에서 하나를 뽑는다. 아주 싼 집이 조금 더 자주 나온다
  let last = 0; const pickOne = async () => { const l = data.items.filter(p => p.id !== last && (!budget || p.price <= Math.max(budget, 3000))); const pool = l.length ? l : data.items, bag = pool.flatMap(p => p.grade === 2 ? [p, p] : [p]), p = bag[Math.floor(Math.random() * bag.length)]; last = p.id;
    openSheet(`<div class="cheer">${mascot('eat', 120)}<h3>${esc(p.name)} 어때요?</h3><p class="lead">${esc(p.hit)} <b class="num">${won(p.price)}</b>${p.why ? `<br>${where(p.why.where)} ${esc(p.why.tag)}보다 ${p.why.off}% 싸요` : ''}${budget != null ? `<br>${p.price <= budget ? `먹고 나면 오늘 쓸 돈이 ${won(budget - p.price)} 남아요` : `오늘 남은 돈보다 ${won(p.price - budget)} 비싸요`}` : ''}</p></div><div class="sheet-f"><button class="btn ghost" id="ag">다른 데로</button><button class="btn" id="go">여기 볼래요</button></div>`, el => { el.querySelector('#ag').onclick = act(pickOne); el.querySelector('#go').onclick = () => { closeSheet(); open(p.id, true); }; }); };
  const paintSel = () => marks.forEach(m => m.el.classList.toggle('sel', m.id === sel));
  // 싼 곳부터 가격표를 놓고, 앞서 놓은 표와 겹치면 작은 점으로 줄인다. 점도 눌러서 열 수 있다
  const drawPins = d => { if (!map) return; marks.forEach(m => m.mk.remove()); marks = []; const taken = [];
    const free = (x, y, w, h) => { const r = [x - w / 2 - 3, y - h - 3, x + w / 2 + 3, y + 3]; if (taken.some(t => r[0] < t[2] && r[2] > t[0] && r[1] < t[3] && r[3] > t[1])) return false; taken.push(r); return true; };
    // 겹치는 묶음은 큰 쪽에 합친다
    const gs = []; for (const g of [...d.groups].sort((a, b) => b.n - a.n)) { const c = map.project([g.lng, g.lat]), o = gs.find(x => Math.abs(x.x - c.x) < 108 && Math.abs(x.y - c.y) < 36); if (o) { o.n += g.n; o.min = Math.min(o.min, g.min); } else gs.push({ ...g, x: c.x, y: c.y }); }
    for (const g of gs) { const el = document.createElement('button'), c = map.project([g.lng, g.lat]); free(c.x, c.y + 16, 96, 32); el.className = 'grp'; el.innerHTML = `<i>${g.n}</i>${g.min.toLocaleString()}원~`; el.setAttribute('aria-label', `${g.n}곳, ${won(g.min)}부터. 가까이 보기`); el.onclick = e => { e.stopPropagation(); map.easeTo({ center: [g.lng, g.lat], zoom: map.getZoom() + 1.8 }); }; marks.push({ el, mk: new gl.Marker({ element: el }).setLngLat([g.lng, g.lat]).addTo(map) }); }
    for (const p of [...d.pins].sort((a, b) => (b.id === sel) - (a.id === sel) || a.price - b.price)) { const el = document.createElement('button'), c = map.project([p.lng, p.lat]), nm = map.getZoom() >= 14.6 ? (p.why?.tag || p.hit || '').slice(0, 7) : '', dot = !free(c.x, c.y, Math.max(won(p.price).length * 8, nm.length * 10) + 38, nm ? 46 : 36);
      el.className = `pin ${p.grade === 2 ? 'cp' : ''} ${dot ? 'dot' : ''}`; el.innerHTML = dot ? '' : `${foodIcon(p.kind || p.cat, 24)}<b>${nm ? `<i>${esc(nm)}</i>` : ''}${won(p.price)}</b>`; el.setAttribute('aria-label', `${p.name} ${p.hit || ''} ${won(p.price)}${p.grade === 2 ? ', 아주 싼 집' : ''}`); el.onclick = e => { e.stopPropagation(); open(p.id); }; marks.push({ id: p.id, el, mk: new gl.Marker({ element: el, anchor: dot ? 'center' : 'bottom', offset: dot ? [0, 0] : [0, -5] }).setLngLat([p.lng, p.lat]).addTo(map) }); }
    paintSel(); };
  const refresh = act(async () => { const my = ++req; let d;
    if (saved) { d = await api('/zone/list?saved=1&limit=60'); d = { total: d.total, items: d.items, pins: d.items.filter(p => p.lat && p.price != null), groups: [] }; }
    else if (map) { d = await api(setQuery('/zone/map', { ...query(f), ...box(), sort: f.sort })); d.items = d.list; }
    else { const r = await api(setQuery('/zone/list', { ...query(f), sido: area?.sido, sigungu: area?.sigungu })); d = { ...r, pins: [], groups: [] }; }
    if (my !== req || !alive()) return; data = d; d.lo = Math.min(...[...d.items, ...d.pins].map(p => p.price ?? Infinity), ...d.groups.map(g => g.min)); drawPins(d); if (!sel) list(); });

  // ── 가게 ──
  const open = act(async (id, fly) => {
    const [p] = await Promise.all([api('/zone/' + id), loadRegions()]); if (!alive()) return; sel = id; if (map && p.lat && data && !marks.some(m => m.id === id)) drawPins({ ...data, pins: [...data.pins, p] }); paintSel(); if (sheet.dataset.h === 'low') size('mid'); body.scrollTop = 0;
    if (map && p.lat && (fly || !map.getBounds().contains([p.lng, p.lat]))) map.easeTo({ center: [p.lng, p.lat], zoom: Math.max(map.getZoom(), 15), offset: [0, -40] });
    const name = encodeURIComponent(`${p.name} ${p.sigungu}`), c = p.checks, lc = p.last_check;
    cap.innerHTML = '<b>‹ 목록으로</b>';
    body.innerHTML = `<div class="ask-h zh" style="margin-top:4px"><i class="fi">${foodIcon(p.kind || p.cat, 52)}</i><div><h2 style="font-size:1.3rem;font-weight:800;line-height:1.3">${esc(p.name)}${topBadge(p)}</h2><p class="dim" style="margin:3px 0 0">${esc(p.kinds.length ? p.kinds.map(kindName).join(', ') : p.cat)} · ${esc(short(p.addr) || p.sigungu)}</p></div>${tag(p.price, 'lg')}</div>
      ${p.review === 'pending' ? '<p class="box-n">제보해 주신 곳이에요. 확인되면 모두에게 보여요.</p>' : ''}
      <ul class="menu">${p.menus.map(([n, w]) => `<li><span>${esc(n)}</span><b class="num">${won(w)}</b></li>`).join('')}</ul>${p.fixes.map(x => `<p class="box-n">${esc(x.menu)} 값이 <b>${won(x.price)}</b>이라고 ${x.n}명이 알려 줬어요. 한 명 더 같다고 하면 고쳐요.</p>`).join('')}${markBox(p)}${avgBox(p)}${p.memo ? `<p class="box-n">${esc(p.memo)}</p>` : ''}
      <div class="z-act"><button class="btn ghost" id="sv" aria-pressed="${p.saved}">${p.saved ? '찜 풀기' : '찜하기'}</button><a class="btn ghost" href="https://map.naver.com/p/search/${name}" target="_blank" rel="noopener">네이버지도</a><a class="btn ghost" href="https://map.kakao.com/?q=${name}" target="_blank" rel="noopener">카카오맵</a></div>
      ${p.eat && p.review === 'approved' ? `<button class="btn wide" id="ate" style="margin:0 0 12px">여기서 먹었어요${p.ate ? ` <small>${p.ate}번 먹음</small>` : ''}</button>` : ''}
      <p class="dim">${p.source === 'gov' ? `가격은 ${p.as_of.slice(0, 4)}년 ${+p.as_of.slice(5, 7)}월 행정안전부 자료예요.${p.fixed_at ? ` 일부 값은 ${+p.fixed_at.slice(5, 7)}월 ${+p.fixed_at.slice(8)}일에 가 본 사람들이 고쳤어요.` : ''}` : `${p.as_of}에 사용자가 제보했어요.`}${p.open_ok && p.source === 'gov' ? ' 같은 달 상가정보에서도 영업을 확인했어요.' : p.source === 'gov' ? ' 상가정보에서는 같은 이름을 찾지 못했으니 먼저 전화나 지도로 확인하세요.' : ''}${p.near ? ' 지도 위치는 가까운 번지로 짐작한 곳이에요.' : ''}</p>
      ${p.review === 'approved' ? `<h3 style="font-size:1rem;margin:18px 0 8px">가 보셨어요?</h3><div class="opts">${[['same', '가격 그대로예요'], ['up', '가격이 달라요'], ['closed', '문 닫았어요']].map(([k, l]) => `<button class="opt" data-ck="${k}" aria-pressed="${p.my_check === k}">${l}${c[k] ? `<i class="num">${c[k]}</i>` : ''}</button>`).join('')}</div>${lc ? `<p class="dim">마지막 확인 ${+lc.day.slice(5, 7)}월 ${+lc.day.slice(8)}일${lc.v === 'up' && lc.price ? `, ${won(lc.price)}이라고 해요` : ''}</p>` : ''}
      ${p.eat ? `<h3 style="font-size:1rem;margin:18px 0 8px">어떤 곳이에요? <small class="hint">맞는 것을 모두 눌러 주세요</small></h3><div class="opts">${regions.traits.map(x => `<button class="opt" data-tr="${x}" aria-pressed="${p.my_traits.includes(x)}">${x}${p.traits[x] ? `<i class="num">${p.traits[x]}</i>` : ''}</button>`).join('')}</div>` : ''}
      <h3 style="font-size:1rem;margin:20px 0 4px">한마디 ${p.notes.length || ''}</h3>${p.notes.map(n => `<div class="comment"><b>${esc(n.nickname)}</b> <span class="by">${ago(n.created_at)}</span> ${n.me ? `<button class="link-btn" data-dn="${n.id}">지우기</button>` : state.me ? `<button class="link-btn" data-rn="${n.id}">신고</button>` : ''}<div>${esc(n.body)}</div></div>`).join('')}
      <form class="say" id="nf"><input name="body" maxlength="100" required placeholder="양, 맛, 기다린 시간" aria-label="한마디"><button class="btn">남기기</button></form>` : ''}`;
    const on = (s, fn) => body.querySelector(s)?.addEventListener('click', act(fn));
    on('#sv', async () => { if (!requireLogin()) return; const r = await api(`/zone/${id}/save`, { method: 'POST' }); buzz(); toast(r.saved ? '찜했어요' : '찜을 풀었어요'); open(id); });
    on('#ate', async () => { if (requireLogin()) ateSheet(p, () => open(id)); });
    body.querySelectorAll('[data-tr]').forEach(b => b.onclick = act(async () => { if (!requireLogin()) return; const y = body.scrollTop, r = await api(`/zone/${id}/traits`, { body: { tag: b.dataset.tr } }); if (r.on) buzz(); await open(id); body.scrollTop = y; }));
    body.querySelectorAll('[data-ck]').forEach(b => b.onclick = act(async () => { if (!requireLogin()) return; const v = b.dataset.ck;
      if (v === 'up') return openSheet(`<h3>지금은 얼마예요?</h3><p class="lead">두 명이 같은 값을 알려 주면 바로 고쳐요.</p><form class="form"><div class="opts">${p.menus.map((m, i) => `<label class="opt"><input type="radio" name="m" value="${i}" ${i ? '' : 'checked'}>${esc(m[0])}<i class="num">${won(m[1])}</i></label>`).join('')}</div><div class="amt"><input name="p" inputmode="numeric" aria-label="지금 가격" autofocus><b>원</b></div><button class="btn">알려 주기</button></form>`, el => onSubmit(el.querySelector('form'), async x => { const r = await api(`/zone/${id}/check`, { body: { v, menu: p.menus[+new FormData(x).get('m')][0], price: +x.p.value.replace(/\D/g, '') || null } }); closeSheet(); toast(r.fixed ? '두 분이 같은 값을 알려 줘서 바로 고쳤어요' : '고마워요. 한 명 더 같다고 하면 고쳐요'); open(id); }));
      await api(`/zone/${id}/check`, { body: { v } }); toast(v === 'closed' ? '알려 줘서 고마워요. 세 명이 같다고 하면 지도에서 내려요' : '고마워요'); open(id); }));
    body.querySelectorAll('[data-dn]').forEach(b => b.onclick = act(async () => { await api('/zone-notes/' + b.dataset.dn, { method: 'DELETE' }); open(id); })); body.querySelectorAll('[data-rn]').forEach(b => b.onclick = () => reportSheet('note', b.dataset.rn));
    const nf = body.querySelector('#nf'); if (nf) onSubmit(nf, async x => { if (!requireLogin()) return; await api(`/zone/${id}/notes`, { body: { body: x.body.value } }); open(id); });
  });

  // ── 제보: 지도 가운데에 가게를 맞춘다 ──
  const addMode = () => {
    if (!map) return toast('지도를 불러온 뒤에 제보할 수 있어요'); size('low'); if (map.getZoom() < 16) map.easeTo({ zoom: 16.5 }); sel = -1; paintSel();
    $view.querySelector('.aim')?.remove(); $view.querySelector('.zone').insertAdjacentHTML('beforeend', '<div class="aim pin sel"><b>여기</b></div>');
    const stop = () => { $view.querySelector('.aim')?.remove(); sel = null; if (data) list(); };
    cap.innerHTML = '<b>지도를 움직여 가게에 맞춰 주세요</b>'; body.innerHTML = '<div class="hm-b"><button class="btn ghost" id="no">그만두기</button><button class="btn" id="ok">여기예요</button></div>';
    body.querySelector('#no').onclick = stop; body.querySelector('#ok').onclick = () => { const r = $view.querySelector('#map').getBoundingClientRect(), a = $view.querySelector('.aim').getBoundingClientRect(), ll = map.unproject([a.left + a.width / 2 - r.left, a.bottom + 5 - r.top]);
      openSheet(`<h3>어떤 곳인가요?</h3><p class="lead">확인한 뒤 지도에 올려요. 올라가면 5P를 드려요.</p><form class="form"><label>가게 이름 <input name="name" maxlength="30" required autofocus></label><div class="col2"><label>종류 <select name="cat">${[...regions.kinds.eat, ...regions.kinds.cafe].map(c => `<option value="${c.key}">${c.name}</option>`).join('')}${regions.life.map(c => `<option>${c}</option>`).join('')}</select></label><label>가격(원) <input name="price" inputmode="numeric" required placeholder="1만원 이하"></label></div><label>가장 싼 한 끼 메뉴 <input name="menu" maxlength="30" required></label><label>주소 <input name="addr" maxlength="80" placeholder="알면 적어 주세요"></label><label>알려 줄 것 <input name="memo" maxlength="100" placeholder="예: 점심에만, 현금만"></label><button class="btn">제보하기</button></form>`,
        el => onSubmit(el.querySelector('form'), async x => { const b = Object.fromEntries(new FormData(x)); b.price = +b.price.replace(/\D/g, ''); const p = await api('/zone', { body: { ...b, lat: ll.lat, lng: ll.lng } }); closeSheet(); stop(); toast('제보했어요. 확인되면 알림함으로 알려 드릴게요'); open(p.id); })); };
  };
  const pickRegion = async () => { const { regions: R } = await loadRegions(); let sido = area?.sido || '';
    openSheet('<h3>동네 고르기</h3><div id="rs"></div>', el => { const box = el.querySelector('#rs'); const draw = () => {
      box.innerHTML = `<div class="opts">${Object.keys(R).map(s => `<button class="opt" data-sido="${s}" aria-pressed="${s === sido}">${sidoShort(s)}</button>`).join('')}</div>${sido ? `<h2 class="gh">${sido}</h2><div class="opts" style="margin-top:8px">${R[sido].map((g, i) => `<button class="opt" data-g="${i}">${esc(g.name || sido)}<i class="num">${g.n}</i></button>`).join('')}</div>` : ''}`;
      box.querySelectorAll('[data-sido]').forEach(b => b.onclick = () => { sido = b.dataset.sido; draw(); });
      box.querySelectorAll('[data-g]').forEach(b => b.onclick = () => { const g = R[sido][b.dataset.g]; store.set('zone_area', { sido, sigungu: g.name, lat: g.lat, lng: g.lng }); store.set('zone_at', null); closeSheet(); if (map) { $view.querySelector('#rg').textContent = g.name || sido; saved = false; chips(); sel = null; map.jumpTo({ center: [g.lng, g.lat], zoom: 13.2 }); } else viewZone(new URLSearchParams()); }); }; draw(); }); };

  chips(); $view.querySelector('.zone').style.setProperty('--zt', $view.querySelector('.z-top').offsetHeight + 'px'); $view.querySelector('#rg').onclick = act(pickRegion);
  $view.querySelector('#zf').onsubmit = e => { e.preventDefault(); f.q = e.target.q.value.trim(); saved = false; chips(); sel = null; refresh(); e.target.q.blur(); }; $view.querySelector('#zf input').oninput = e => { if (!e.target.value && f.q) { f.q = ''; refresh(); } };
  function locate(then) { if (me && then) return then(); if (!navigator.geolocation) return toast('이 기기에서는 위치를 쓸 수 없어요'); if (!map) return toast('지도를 불러온 뒤에 쓸 수 있어요'); toast('위치를 확인하고 있어요');
    navigator.geolocation.getCurrentPosition(p => { if (!map) return; me = [p.coords.longitude, p.coords.latitude]; $view.querySelector('#me')?.remove(); const el = document.createElement('i'); el.id = 'me'; new gl.Marker({ element: el }).setLngLat(me).addTo(map); toast('내 주변이에요. 위치는 저장하지 않아요'); if (then) return then(); sel = null; map.easeTo({ center: me, zoom: 15 }); }, () => toast('위치를 쓸 수 없어요. “동네 고르기”로 찾아보세요'), { timeout: 8000, maximumAge: 60000 }); }
  $view.querySelector('#loc').onclick = () => { me = null; locate(); };
  // 목록 끌어올리기
  const grab = $view.querySelector('#grab'), H = ['low', 'mid', 'full']; let y0 = null, moved = false;
  grab.onpointerdown = e => { y0 = e.clientY; moved = false; grab.setPointerCapture(e.pointerId); }; grab.onpointermove = e => { if (y0 == null) return; const dy = e.clientY - y0; if (Math.abs(dy) > 36) { const i = H.indexOf(sheet.dataset.h) + (dy < 0 ? 1 : -1); if (H[i]) size(H[i]); y0 = e.clientY; moved = true; } }; grab.onpointerup = grab.onpointercancel = () => { y0 = null; };
  grab.onclick = () => { if (moved) { moved = false; return; } if (sel > 0) { size('low'); return data ? list() : refresh(); } size(sheet.dataset.h === 'low' ? 'mid' : 'low'); };

  loadRegions().then(() => alive() && (chips(), $view.querySelector('.zone').style.setProperty('--zt', $view.querySelector('.z-top').offsetHeight + 'px'), map?.resize())).catch(() => {});
  if (state.me) api('/spend').then(s => { const B = s.budget; budget = Math.max(0, B?.today ?? s.goal - (s.days[s.today]?.total || 0)); }).catch(() => {}); // 오늘 남은 돈
  try {
    gl = await loadLib(); if (!alive()) return;
    const start = q.get('id') ? await api('/zone/' + q.get('id')).catch(() => null) : null; if (!alive()) return;
    const style = await (await fetch('https://tiles.openfreemap.org/styles/positron')).json(); if (!alive()) return;
    for (const l of style.layers) if (l.layout?.['text-field'] && !/shield/.test(l.id)) l.layout['text-field'] = ['coalesce', ['get', 'name:ko'], ['get', 'name']];
    for (const l of style.layers) { if (l.type === 'fill' && /water/.test(l.id)) l.paint['fill-color'] = '#C9E4F8'; if (l.type === 'fill' && /park|wood|landcover|grass/.test(l.id)) l.paint['fill-color'] = '#DCEFD9'; } // 물과 공원만 옅게 칠한다
    map = new gl.Map({ container: $view.querySelector('#map'), style, center: start?.lat ? [start.lng, start.lat] : at?.c || (area ? [area.lng, area.lat] : SEOUL), zoom: start ? 15.5 : at?.z || (area ? 13.2 : 13), minZoom: 6, maxZoom: 18, attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false, localIdeographFontFamily: "'Pretendard Variable', 'Apple SD Gothic Neo', sans-serif", locale: { 'Map.Title': '짠내존 지도', 'AttributionControl.ToggleAttribution': '지도 출처' } });
    map.touchZoomRotate.disableRotation(); map.on('moveend', () => { if (!alive()) return; const c = map.getCenter(); store.set('zone_at', { c: [c.lng, c.lat], z: map.getZoom() }); if (!saved) refresh(); });
    map.on('error', () => {}); map.once('load', circle); window.addEventListener('hashchange', () => { map?.remove(); map = null; }, { once: true });
    await refresh(); if (start) open(start.id);
  } catch { map = null; if (!alive()) return; $view.querySelector('#map').innerHTML = `<div class="empty" style="padding-top:110px">${mascot('empty', 90)}<p>지도를 불러오지 못했어요.<br>목록은 볼 수 있어요.</p></div>`; await refresh(); if (q.get('id')) open(+q.get('id')); }
}
