// 짠내존: 싸게 한 끼 먹는 곳 지도. 바탕은 행정안전부 착한가격업소(이용허락 제한 없음), 거기에 사용자 제보·가격 확인을 더한다
import { readFileSync } from '../shim/fs.js';
import { db, prep } from './db.js';
import { averageOf, bestGain, areaOf, DINING } from './dining.js';
import { KINDS, TAGS, OTHER, KIND_NAME, tagsIn, sideOf, kindIn, kindsOf } from './kinds.js';
import { mainMeal, perMeal, notMeal, priceStats, gradeOf, isSnack } from './cheap.js';

const CAT = { 한식_일반: '한식', 한식_기타: '한식', 한식_찌개류: '한식', 한식_한정식: '한식', 한식_육류: '고기', 한식_면류: '면', 한식_분식: '분식', 중식: '중식', 일식: '일식', 양식: '양식', 기타요식업: '카페·간식', 베이커리: '카페·간식', 미용업: '머리', 이용업: '머리', 세탁업: '세탁', 목욕업: '목욕', 숙박업: '그 밖', 기타비요식업: '그 밖' };
export const EAT = ['한식', '분식', '면', '고기', '중식', '일식', '양식', '카페·간식']; const LIFE = ['머리', '세탁', '목욕', '그 밖'], SIDES = ['eat', 'cafe', 'life'];
const TAG_KIND = Object.fromEntries([...TAGS.eat, ...TAGS.cafe].map(t => [t[0], t[2]]));
// 가 본 사람이 고르는 특징
export const TRAITS = ['혼밥 편해요', '양 많아요', '반찬 푸짐해요', '금방 나와요', '포장돼요', '주차돼요', '아침에 열어요', '저녁에도 열어요', '일요일도 열어요', '점심에만 싸요', '현금이 좋아요'];
const SKIP = /공기밥|추가|사리|음료/;
const CAT_OF = { chinese: '중식', japanese: '일식', donkatsu: '양식', pizza: '양식', western: '양식', meat: '고기', noodle: '면', cold: '면', bunsik: '분식', burger: '분식', coffee: '카페·간식', bread: '카페·간식', tteok: '카페·간식' }; // 제보에서 고른 종류 → 정부 업종 이름
const oneOf = n => `${n.replace(/\s*\([^)]*\d\s*(g|인)[^)]*\)/i, '').replace(/\s*\d\s*(~\s*\d\s*)?인분?/, '').replace(/\s*\d+\s*g/i, '').trim()} 1인분`; // 1인분으로 바꿔 셈한 값
/** 가게마다 메뉴 이름표와 그 값(가장 싼 것). 규칙(kinds.js)을 고칠 수 있게 서버를 켤 때마다 새로 만든다 */
const tagsOf = p => { const menus = JSON.parse(p.menus), side = sideOf(p.cat, menus, p.pick), out = new Map();
  for (const [n, raw] of menus) { if (SKIP.test(n) || (side === 'eat' && (raw < 1000 || notMeal(n, raw)))) continue; const w = side === 'eat' ? perMeal(n, raw) : raw; for (const t of tagsIn(side, n, p.cat)) if (!(out.get(t)?.[1] <= w)) out.set(t, [w === raw ? n : oneOf(n), w]); }
  return { side, tags: out }; };
// ── 진짜 싼 집 ── 이름표마다 값 분포를 만들고, 가게의 메뉴마다 등급을 매긴다. 낱개 값이 제각각인 빵·떡·세탁은 견주지 않는다
const NO_GRADE = new Set(['빵', '떡', '세탁']); let stats = null;
const areaKey = p => areaOf(p.sido, p.sigungu) || '전국';
const judge = p => { const { side, tags } = tagsOf(p), eat = side === 'eat', main = eat ? mainMeal(JSON.parse(p.menus)) : null, low = eat ? null : JSON.parse(p.menus).filter(m => !SKIP.test(m[0])).sort((a, b) => a[1] - b[1])[0];
  if (!tags.size && side !== 'life') { const x = eat ? main && [main.meal === main.price ? main.name : oneOf(main.name), main.meal] : low; if (x) tags.set(OTHER[p.cat][1], x); } // 이름표를 못 붙였으면 정부 업종으로
  const kinds = side === 'life' ? [] : kindsOf(p, [...tags.keys()]), only = kinds[0] === 'buffet' ? { baekban: 'buffet' } : {}, kd = t => { const k = kindIn(t, p.cat), y = only[k] || k; return kinds.includes(y) ? y : [...tags.keys()].length === 1 ? kinds[0] : null; };
  const l = [...tags].map(([t, [n, w]]) => ({ t, n, w, k: side === 'life' ? null : kd(t), g: NO_GRADE.has(t) || /^그 밖/.test(t) ? null : gradeOf(stats, p, areaKey(p), t, n, w) }));
  const ins = prep('INSERT OR REPLACE INTO place_menus (place_id, tag, name, price, grade, mid, off, n, area, kind) VALUES (?,?,?,?,?,?,?,?,?,?)'); prep('DELETE FROM place_menus WHERE place_id = ?').run(p.id);
  // 올랐다는 사람이 두 명 이상이고 그대로라는 사람보다 많으면, 값이 고쳐질 때까지 싼 집에서 뺀다
  const c = {}; for (const r of prep(`SELECT v, COUNT(DISTINCT user_id) n FROM place_checks WHERE place_id = ? AND day > date('now','-180 days') AND day > COALESCE(?, '') GROUP BY v`).all(p.id, p.fixed_at)) c[r.v] = r.n; const up = (c.up || 0) >= 2 && c.up > (c.same || 0);
  for (const x of l) { if (x.g && up) x.g.grade = 0; ins.run(p.id, x.t, x.n, x.w, x.g?.grade ?? null, x.g?.mid ?? null, x.g?.off ?? null, x.g?.n ?? null, x.g?.where ?? null, x.k ?? null); }
  // 가게 등급: 밥집이면 밥 메뉴로만 본다. 고깃집의 냉면·아주 싼 찌개는 후식용일 때가 많아서 뺀다
  const rice = l.some(x => !isSnack(x.t)), ok = l.filter(x => x.g && (!eat || (x.w <= 10000 && (!rice || !isSnack(x.t)) && !(p.cat === '고기' && (x.t === '냉면·밀면' || (x.t === '찌개' && x.w < 6000))))));
  const best = ok.filter(x => x.g.grade).sort((a, b) => a.w - b.w || b.g.off - a.g.off)[0], grade = best ? Math.max(...ok.map(x => x.g.grade)) : l.some(x => x.g) ? 0 : null;
  prep('UPDATE places SET price = ?, main = ?, grade = ?, g_name = ?, g_price = ?, g_tag = ?, g_mid = ?, g_off = ?, g_n = ?, g_where = ?, side = ?, kind = ?, kinds = ? WHERE id = ?').run(eat ? main?.meal ?? null : low?.[1] ?? null, eat ? main && (main.meal === main.price ? main.name : oneOf(main.name)) : low?.[0] ?? null, grade, best?.n ?? null, best?.w ?? null, best?.t ?? null, best?.g.mid ?? null, best?.g.off ?? null, best?.g.n ?? null, best?.g.where ?? null, side, kinds[0] ?? null, kinds.join(',') || null, p.id); };
/** write=false: 값 분포만 만든다 */
export function indexMenus(write = true) { const all = db.prepare("SELECT id, name, cat, pick, sido, sigungu, menus, fixed_at, review, hidden FROM places").all(); stats = priceStats(all.filter(p => p.review === 'approved' && !p.hidden).flatMap(p => [...tagsOf(p).tags].map(([tag, [, meal]]) => ({ tag, meal, area: areaKey(p) }))));
  if (!write) return; db.exec('BEGIN'); try { all.forEach(judge); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } }
const rejudge = id => { if (!stats) indexMenus(false); judge(db.prepare('SELECT * FROM places WHERE id = ?').get(id)); };
export function seedPlaces() {
  if (db.prepare(`SELECT 1 FROM places WHERE source = 'gov' LIMIT 1`).get()) return 0;
  const { rows, as_of } = JSON.parse(readFileSync(new URL('./seed/places.json', import.meta.url), 'utf8'));
  const ins = db.prepare(`INSERT INTO places (source, name, cat, sido, sigungu, addr, menus, price, lat, lng, near, open_ok, as_of, review) VALUES ('gov',?,?,?,?,?,?,?,?,?,?,?,?,'approved')`);
  db.exec('BEGIN');
  for (const [sido, sg, c, name, addr, menus, lat, lng, near, ok] of rows) { const cat = CAT[c] || '그 밖'; ins.run(name, cat, sido, sg, addr, JSON.stringify(menus), null, lat, lng, near, ok, as_of); }
  db.exec('COMMIT'); return rows.length;
}
const KM = (a, b, c, d) => { const r = Math.PI / 180, x = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2; return 12742 * Math.asin(Math.sqrt(x)); };
const num = v => v === '' || v == null || !Number.isFinite(+v) ? null : +v;

export function registerZone({ route, need, currentUser, requireUser, addPoints, str, today, push }) {
  if (process.env.INDEX_READY !== '1') { seedPlaces(); indexMenus(); } // 시험판(scripts/pages.mjs)은 셈을 마친 DB를 싣는다
  const csv = v => String(v || '').split(',').map(x => x.trim()).filter(Boolean).slice(0, 30);
  const COLS = 'p.id, p.source, p.name, p.cat, p.sido, p.sigungu, p.addr, p.menus, p.lat, p.lng, p.near, p.open_ok, p.as_of, p.fixed_at, p.grade, p.g_name, p.g_price, p.g_tag, p.g_mid, p.g_off, p.g_where, p.side, p.kind, p.kinds';
  // 고른 것: 종류(cat)와 메뉴(menu). 고른 종류 안에서 메뉴까지 골랐으면 그 메뉴만 본다
  const choice = q => { const all = csv(q.cat), kinds = all.filter(c => KIND_NAME[c]), tags = csv(q.menu).slice(0, 30); return { kinds: kinds.filter(k => !tags.some(t => TAG_KIND[t] === k)), tags, old: all.filter(c => EAT.includes(c) || LIFE.includes(c)) }; };
  const where = q => {
    const w = [`p.review = 'approved'`, 'p.hidden = 0'], a = {};
    const { kinds, tags, old } = choice(q), pick = kinds.length || tags.length, cheap = q.cheap === '1' && q.saved !== '1', P = pick ? 'm.price' : cheap ? 'COALESCE(p.g_price, p.price)' : 'p.price', side = SIDES.includes(q.kind) ? q.kind : 'eat', eatOnly = side === 'eat' && !old.some(c => LIFE.includes(c) || c === '카페·간식');
    if (cheap) w.push(pick ? (eatOnly ? 'm.grade >= 1' : '(m.grade >= 1 OR m.grade IS NULL)') : eatOnly ? 'p.grade >= 1' : '(p.grade >= 1 OR p.grade IS NULL)'); // 빵·세탁처럼 견줄 수 없는 것은 그대로 둔다
    if (old.length) { w.push('p.cat IN (SELECT value FROM json_each($cats))'); a.$cats = JSON.stringify(old); if (eatOnly) w.push(`p.side = 'eat'`); }
    else if (q.saved !== '1') { w.push(q.q && !q.kind ? `p.side != 'life'` : 'p.side = $side'); if (!q.q || q.kind) a.$side = side; } // 빵·커피는 한 끼가 아니라서 골랐거나 찾을 때만
    // 값은 미리 거르지 않는다. 쓰는 사람이 고른 최소~최대만 따른다
    if (num(q.min)) { w.push(`${P} >= $min`); a.$min = num(q.min); } if (num(q.max)) { w.push(`${P} <= $max`); a.$max = num(q.max); }
    const traits = csv(q.trait).filter(t => TRAITS.includes(t)); traits.forEach((t, i) => { w.push(`EXISTS (SELECT 1 FROM place_tags g WHERE g.place_id = p.id AND g.tag = $tr${i})`); a['$tr' + i] = t; });
    if (q.ok === '1') w.push(`(p.open_ok = 1 OR EXISTS (SELECT 1 FROM place_checks v WHERE v.place_id = p.id AND v.v != 'closed' AND v.day > date('now','-90 days')))`);
    // 내 위치에서 걸을 수 있는 거리 (미터). 네모로 먼저 거르고 거리는 아래에서 다시 잰다
    if (num(q.walk) && num(q.mlat) != null && num(q.mlng) != null) { const d = num(q.walk) / 1000; w.push('p.lat BETWEEN $ma AND $mb AND p.lng BETWEEN $mc AND $md'); Object.assign(a, { $ma: num(q.mlat) - d / 111, $mb: num(q.mlat) + d / 111, $mc: num(q.mlng) - d / 88, $md: num(q.mlng) + d / 88 }); }
    if (q.q) { w.push('(p.name LIKE $q OR p.menus LIKE $q OR p.addr LIKE $q)'); a.$q = `%${String(q.q).trim().slice(0, 30)}%`; }
    if (q.sido) { w.push('p.sido = $sido'); a.$sido = q.sido; } if (q.sigungu) { w.push('p.sigungu = $sg'); a.$sg = q.sigungu; }
    // 종류나 메뉴를 골랐으면 그 가운데 가장 싼 것의 이름과 값을 쓴다
    if (pick) { a.$tags = JSON.stringify(tags); a.$kinds = JSON.stringify(kinds); }
    const from = pick ? `places p JOIN (SELECT place_id, name, MIN(price) price, grade, mid, off, area, tag, kind FROM place_menus WHERE (tag IN (SELECT value FROM json_each($tags)) OR kind IN (SELECT value FROM json_each($kinds)))${cheap && eatOnly ? ' AND grade >= 1' : ''} GROUP BY place_id) m ON m.place_id = p.id` : 'places p';
    return [w, a, `SELECT ${COLS}, ${P} price, ${pick ? 'm.name hit, m.grade mg, m.mid mm, m.off mo, m.area ma, m.tag mt, m.kind mk' : cheap ? 'COALESCE(p.g_name, p.main) hit' : 'p.main hit'} FROM ${from}`, P];
  };
  const wanted = q => { const { kinds, tags } = choice(q); return [...tags, ...TAGS.eat.filter(t => kinds.includes(t[2])).map(t => t[0])]; };
  const walked = (rows, q) => { const m = num(q.walk), la = num(q.mlat), lo = num(q.mlng); if (la == null || lo == null) return rows; rows.forEach(p => { p.km = KM(la, lo, p.lat, p.lng); }); return m ? rows.filter(p => p.km <= m / 1000) : rows; };
  // gain: 그 지역 평균 외식비보다 가장 많이 아끼는 메뉴. 메뉴를 골랐으면 그 메뉴 안에서만 찾는다
  // why: 싸다고 본 근거. 화면에 적힌 메뉴와 같은 메뉴의 것만 준다
  const shape = ({ g_name, g_price, g_tag, g_mid, g_off, g_where, g_n, mg, mm, mo, ma, mt, mk, menus0, pick, main, ...p }, q = {}) => { const menus = JSON.parse(p.menus), why = mt ? mg && { tag: mt, mid: mm, off: mo, where: ma } : p.grade ? { tag: g_tag, mid: g_mid, off: g_off, where: g_where, n: g_n, name: g_name, price: g_price } : null; return { ...p, kind: mk || p.kind, kinds: (p.kinds || '').split(',').filter(Boolean), hit: p.hit ?? main, grade: mt ? mg : p.grade, why: why || null, menus, gain: p.gain !== undefined ? p.gain : p.side === 'eat' ? bestGain(p, menus, wanted(q), num(q.max) || Infinity) : null }; };
  // 지도에 보이는 만큼만. 많으면 칸으로 묶고 칸마다 가장 싼 값을 준다
  route('GET', '/api/zone/map', ({ query: q }) => {
    const [w, a, sel, P] = where({ ...q, sido: '', sigungu: '' }); const b = ['s', 'w', 'n', 'e'].map(k => num(q[k])); need(b.every(x => x != null), 400, '지도 범위가 필요해요');
    w.push('p.lat BETWEEN $s AND $n AND p.lng BETWEEN $w AND $e', `${P} IS NOT NULL`); Object.assign(a, { $s: b[0], $w: b[1], $n: b[2], $e: b[3] });
    const rows = walked(prep(`${sel} WHERE ${w.join(' AND ')} ORDER BY ${P}, p.id`).all(a), q);
    // 가까운 순은 내 위치, 모르면 지도 가운데에서 잰다
    const la = num(q.mlat) ?? (b[0] + b[2]) / 2, lo = num(q.mlng) ?? (b[1] + b[3]) / 2;
    if (q.sort === 'gain') rows.forEach(p => { p.gain = p.side === 'eat' ? bestGain(p, JSON.parse(p.menus), wanted(q), num(q.max) || Infinity) : null; });
    const list = (q.sort === 'gain' ? rows.filter(p => p.gain).sort((x, y) => y.gain.save - x.gain.save).slice(0, 40) : q.sort === 'near' ? rows.map(p => [KM(la, lo, p.lat, p.lng), p]).sort((x, y) => x[0] - y[0]).slice(0, 40).map(x => x[1]) : rows.slice(0, 40)).map(p => shape(p, q)); if (rows.length <= 45) return { total: rows.length, pins: rows.map(p => shape(p, q)), groups: [], list };
    const nx = 5, ny = 7, cell = {}; for (const p of rows) { const k = Math.min(nx - 1, Math.floor((p.lng - b[1]) / (b[3] - b[1]) * nx)) + ':' + Math.min(ny - 1, Math.floor((p.lat - b[0]) / (b[2] - b[0]) * ny)); (cell[k] ||= []).push(p); }
    const groups = [], pins = []; for (const c of Object.values(cell)) c.length === 1 ? pins.push(shape(c[0], q)) : groups.push({ n: c.length, min: c[0].price, lat: c.reduce((s, p) => s + p.lat, 0) / c.length, lng: c.reduce((s, p) => s + p.lng, 0) / c.length });
    return { total: rows.length, pins, groups, list };
  });
  // 필터 화면에 쓰는 개수: 지금 지도에 보이는 곳을 기준으로, 각 묶음은 자기 조건만 빼고 센다
  route('GET', '/api/zone/facets', ({ query: q }) => {
    const b = ['s', 'w', 'n', 'e'].map(k => num(q[k])), kind = SIDES.includes(q.kind) ? q.kind : 'eat'; need(b.every(x => x != null), 400, '지도 범위가 필요해요');
    const cheap = q.cheap === '1', [w, a] = where({ q: q.q, kind, ok: q.ok, trait: q.trait, walk: q.walk, mlat: q.mlat, mlng: q.mlng }); w.push('p.lat BETWEEN $s AND $n AND p.lng BETWEEN $w AND $e', 'p.price IS NOT NULL'); Object.assign(a, { $s: b[0], $w: b[1], $n: b[2], $e: b[3] });
    const rows = walked(prep(`SELECT p.id, p.cat, p.price, p.grade, p.g_price, p.lat, p.lng, (SELECT json_group_array(json_array(tag, price, grade, kind)) FROM place_menus WHERE place_id = p.id) tags FROM places p WHERE ${w.join(' AND ')}`).all(a), q);
    const { kinds, tags, old } = choice(q), pick = kinds.length || tags.length, cap = num(q.max) || Infinity, lo = num(q.min) || 0, step = kind === 'life' ? 5000 : 1000, N = kind === 'life' ? 10 : 15; // 마지막 칸은 그보다 비싼 곳
    const out = { total: 0, cats: {}, menus: {}, traits: {}, hist: Array(N + 1).fill(0), step }, tr = {}; for (const r of db.prepare('SELECT DISTINCT place_id, tag FROM place_tags').all()) (tr[r.place_id] ||= []).push(r.tag);
    const pass = g => !cheap || g >= 1 || (g == null && kind !== 'eat'), fit = v => Number.isFinite(v) && v <= cap && v >= lo, up = (o, k) => { o[k] = (o[k] || 0) + 1; }; // null >= 1 은 거짓
    for (const p of rows) { const t = JSON.parse(p.tags).filter(x => pass(x[2])), least = l => Math.min(...l.map(x => x[1]), Infinity); if (!pick) { if (!pass(p.grade)) p.price = NaN; else if (cheap && p.g_price) p.price = p.g_price; }
      const inOld = !old.length || old.includes(p.cat), v = pick ? least(t.filter(x => tags.includes(x[0]) || kinds.includes(x[3]))) : p.price;
      if (kind === 'life') { if (fit(v)) up(out.cats, p.cat); } else for (const k of new Set(t.map(x => x[3]).filter(Boolean))) if (fit(least(t.filter(x => x[3] === k)))) up(out.cats, k);
      if (!inOld) continue; if (fit(v)) { out.total++; for (const x of tr[p.id] || []) up(out.traits, x); }
      for (const x of t) if (fit(x[1])) up(out.menus, x[0]); if (Number.isFinite(v)) out.hist[Math.min(N, Math.max(0, Math.ceil(v / step) - 1))]++; }
    return out;
  });
  // 지금 보이는 곳에서 메뉴마다 가장 싼 집
  route('GET', '/api/zone/best', ({ query: q }) => { const b = ['s', 'w', 'n', 'e'].map(k => num(q[k])); need(b.every(x => x != null), 400, '지도 범위가 필요해요'); const lo = num(q.min) || 0, hi = num(q.max) || 1e9;
    const l = db.prepare(`SELECT m.tag, m.name, m.price, m.mid, m.off, m.area, m.grade, p.id, p.name place, p.addr, p.sigungu, p.cat, p.open_ok, m.kind FROM place_menus m JOIN places p ON p.id = m.place_id WHERE p.review = 'approved' AND p.hidden = 0 AND p.side = 'eat' AND m.grade IS NOT NULL AND m.price BETWEEN ? AND ? AND p.lat BETWEEN ? AND ? AND p.lng BETWEEN ? AND ? ORDER BY m.price, p.open_ok DESC, p.id`).all(lo, hi, b[0], b[2], b[1], b[3]); const by = {}, n = {};
    for (const x of l) { n[x.tag] = (n[x.tag] || 0) + 1; if (!by[x.tag] && !(x.cat === '고기' && x.tag === '냉면·밀면')) by[x.tag] = x; } return { items: TAGS.eat.map(([t]) => by[t]).filter(Boolean).map(x => ({ ...x, count: n[x.tag] })) }; });
  route('GET', '/api/zone/regions', () => {
    const out = {}; for (const r of db.prepare(`SELECT sido, sigungu, COUNT(*) n, AVG(lat) lat, AVG(lng) lng FROM places WHERE review = 'approved' AND hidden = 0 AND cat NOT IN ('머리','세탁','목욕','그 밖') GROUP BY sido, sigungu ORDER BY sigungu`).all()) (out[r.sido] ||= []).push({ name: r.sigungu, n: r.n, lat: r.lat, lng: r.lng });
    return { regions: out, life: LIFE, traits: TRAITS, dining: DINING, kinds: Object.fromEntries(['eat', 'cafe'].map(s => [s, KINDS[s].map(([key, name, about]) => ({ key, name, about, menus: TAGS[s].filter(t => t[2] === key).map(t => t[0]) }))])), menus: Object.fromEntries(Object.entries(TAGS).map(([k, l]) => [k, l.map(x => x[0])])), total: Object.values(out).flat().reduce((s, x) => s + x.n, 0) };
  });
  route('GET', '/api/zone/list', ({ req, query: q }) => {
    const u = currentUser(req); const [w, a, sel, P] = where(q); if (q.saved === '1') { need(u, 401, '로그인이 필요해요'); w.push('EXISTS (SELECT 1 FROM place_saves s WHERE s.place_id = p.id AND s.user_id = $u)'); a.$u = u.id; } else w.push(`${P} IS NOT NULL`);
    const lat = num(q.lat), lng = num(q.lng); let rows;
    if (lat != null && lng != null) { w.push('p.lat BETWEEN $la AND $lb AND p.lng BETWEEN $ga AND $gb'); Object.assign(a, { $la: lat - .03, $lb: lat + .03, $ga: lng - .037, $gb: lng + .037 }); }
    rows = walked(prep(`${sel} WHERE ${w.join(' AND ')} ORDER BY ${P}, p.id LIMIT 400`).all(a), q);
    if (lat != null && lng != null) rows = rows.map(p => ({ ...p, km: KM(lat, lng, p.lat, p.lng) })).sort((x, y) => q.sort === 'near' ? x.km - y.km : x.price - y.price || x.km - y.km);
    return { total: rows.length, items: rows.slice(0, Math.min(60, +q.limit || 40)).map(p => shape(p, q)) };
  });
  route('GET', '/api/zone/:id', ({ req, params }) => {
    const u = currentUser(req); const p = db.prepare('SELECT * FROM places WHERE id = ?').get(+params.id); need(p && !p.hidden && (p.review === 'approved' || p.created_by === u?.id), 404, '없는 가게예요');
    const c = { same: 0, up: 0, closed: 0 }; for (const r of db.prepare(`SELECT v, COUNT(*) n FROM place_checks WHERE place_id = ? AND day > date('now','-90 days') GROUP BY v`).all(p.id)) c[r.v] = r.n;
    const s = shape(p), eat = EAT.includes(p.cat), tg = {}, fx = db.prepare('SELECT menu, price, COUNT(*) n FROM place_fixes WHERE place_id = ? AND day > date(\'now\',\'-90 days\') AND day >= COALESCE(?, \'\') GROUP BY menu, price ORDER BY n DESC').all(p.id, p.fixed_at).filter(f => s.menus.some(m => m[0] === f.menu && m[1] !== f.price)); for (const r of db.prepare('SELECT tag, COUNT(*) n FROM place_tags WHERE place_id = ? GROUP BY tag').all(p.id)) tg[r.tag] = r.n;
    return { ...s, fixes: fx, marks: db.prepare('SELECT tag, name, price, grade, mid, off, n, area FROM place_menus WHERE place_id = ? AND grade IS NOT NULL ORDER BY grade DESC, off DESC').all(p.id), avgs: s.menus.map(([n, w]) => eat ? averageOf(p, n, w) : null), dining: DINING, eat, traits: tg, my_traits: u ? db.prepare('SELECT tag FROM place_tags WHERE place_id = ? AND user_id = ?').all(p.id, u.id).map(r => r.tag) : [], ate: u ? db.prepare('SELECT COUNT(*) c FROM spend_logs WHERE place_id = ? AND user_id = ?').get(p.id, u.id).c : 0, checks: c, last_check: db.prepare('SELECT v, price, day FROM place_checks WHERE place_id = ? ORDER BY day DESC LIMIT 1').get(p.id) || null, mine: p.created_by === u?.id,
      saved: !!(u && db.prepare('SELECT 1 FROM place_saves WHERE place_id = ? AND user_id = ?').get(p.id, u.id)), my_check: u ? db.prepare('SELECT v FROM place_checks WHERE place_id = ? AND user_id = ? AND day = ?').get(p.id, u.id, today())?.v || null : null,
      notes: db.prepare('SELECT n.id, n.body, n.created_at, u.nickname, n.user_id = ? AS me FROM place_notes n JOIN users u ON u.id = n.user_id WHERE n.place_id = ? AND n.hidden = 0 ORDER BY n.id DESC LIMIT 30').all(u?.id ?? -1, p.id) };
  });
  const live = id => { const p = db.prepare(`SELECT * FROM places WHERE id = ? AND hidden = 0 AND review = 'approved'`).get(+id); need(p, 404, '없는 가게예요'); return p; };
  route('POST', '/api/zone/:id/save', ({ req, params }) => { const u = requireUser(req), p = live(params.id); if (db.prepare('DELETE FROM place_saves WHERE place_id = ? AND user_id = ?').run(p.id, u.id).changes) return { saved: false }; db.prepare('INSERT INTO place_saves (place_id, user_id) VALUES (?,?)').run(p.id, u.id); return { saved: true }; });
  // 메뉴판 값이 바뀌었다는 제보. 두 사람이 같은 값을 적으면 바로 고치고, 처음 자료는 menus0에 남겨 둔다
  const fix = (p, u, menu, price) => { const l = JSON.parse(p.menus), i = l.findIndex(m => m[0] === menu); need(i >= 0, 400, '메뉴를 골라 주세요'); need(price >= 100 && price <= 1_000_000, 400, '가격을 적어 주세요'); if (l[i][1] === price) return false;
    db.prepare('INSERT INTO place_fixes (place_id, user_id, menu, price, day) VALUES (?,?,?,?,?) ON CONFLICT(place_id, user_id, menu) DO UPDATE SET price = excluded.price, day = excluded.day').run(p.id, u.id, menu, price, today());
    if (db.prepare(`SELECT COUNT(*) c FROM place_fixes WHERE place_id = ? AND menu = ? AND price = ? AND day > date('now','-90 days')`).get(p.id, menu, price).c < 2) return false;
    l[i][1] = price; db.prepare('UPDATE places SET menus0 = COALESCE(menus0, menus), menus = ?, fixed_at = ? WHERE id = ?').run(JSON.stringify(l), today(), p.id); db.prepare('DELETE FROM place_fixes WHERE place_id = ? AND menu = ?').run(p.id, menu); return true; };
  const mark = (p, u, v, price = null) => db.prepare('INSERT INTO place_checks (place_id, user_id, day, v, price) VALUES (?,?,?,?,?) ON CONFLICT(place_id, user_id, day) DO UPDATE SET v = excluded.v, price = excluded.price').run(p.id, u.id, today(), v, price);
  // 가 본 사람의 확인: 그대로 / 올랐어요 / 문 닫았어요. 문 닫았다는 사람이 3명이면 숨긴다
  route('POST', '/api/zone/:id/check', ({ req, params, body }) => {
    const u = requireUser(req), p = live(params.id); need(['same', 'up', 'closed'].includes(body.v), 400, '하나를 골라 주세요'); const price = body.v === 'up' ? num(body.price) : null, old = JSON.parse(p.menus).find(m => m[0] === body.menu)?.[1];
    if (price && body.menu) { const done = fix(p, u, String(body.menu), Math.round(price)); mark(p, u, price > old ? 'up' : 'same', price); rejudge(p.id); return { ok: true, fixed: done }; } // 메뉴를 콕 집어 고친 경우. 내렸으면 올랐다고 세지 않는다
    mark(p, u, body.v, price);
    const closed = db.prepare(`SELECT COUNT(DISTINCT user_id) c FROM place_checks WHERE place_id = ? AND v = 'closed' AND day > date('now','-90 days')`).get(p.id).c; if (closed >= 3) db.prepare('UPDATE places SET hidden = 1 WHERE id = ?').run(p.id); rejudge(p.id);
    return { ok: true };
  });
  route('POST', '/api/zone/:id/notes', ({ req, params, body }) => { const u = requireUser(req), p = live(params.id); need(db.prepare(`SELECT COUNT(*) c FROM place_notes WHERE user_id = ? AND created_at > datetime('now','-1 day')`).get(u.id).c < 20, 429, '한마디는 하루 20개까지예요'); db.prepare('INSERT INTO place_notes (place_id, user_id, body) VALUES (?,?,?)').run(p.id, u.id, str(body.body, 100, '한마디')); return { ok: true }; });
  route('POST', '/api/zone/:id/traits', ({ req, params, body }) => { const u = requireUser(req), p = live(params.id), t = TRAITS.find(x => x === body.tag); need(t && EAT.includes(p.cat), 400, '특징을 골라 주세요');
    if (db.prepare('DELETE FROM place_tags WHERE place_id = ? AND user_id = ? AND tag = ?').run(p.id, u.id, t).changes) return { on: false }; db.prepare('INSERT INTO place_tags (place_id, user_id, tag) VALUES (?,?,?)').run(p.id, u.id, t); return { on: true }; });
  // 여기서 먹었어요: 무지출 기록에 식비로 적고, 지역 평균과 견줄 수 있는 메뉴면 덜 낸 돈도 남긴다
  route('POST', '/api/zone/:id/ate', ({ req, params, body }) => {
    const u = requireUser(req), p = live(params.id), t = today(), amount = Math.round(+body.price), menu = str(body.menu, 30, '메뉴'); need(EAT.includes(p.cat), 400, '식당에서만 쓸 수 있어요'); need(amount > 0 && amount <= 1_000_000, 400, '낸 돈을 적어 주세요');
    need(db.prepare('SELECT COUNT(*) c FROM spend_logs WHERE user_id = ? AND day = ?').get(u.id, t).c < 50, 400, '하루에 50건까지 적을 수 있어요');
    const a = averageOf(p, menu, amount), saved = a && a.save > 0 ? a.save : null, was = JSON.parse(p.menus).find(m => m[0] === menu)?.[1];
    // 먹고 낸 값은 가장 믿을 만한 가격 확인이다. 메뉴판과 같으면 그대로라고 세고, 바뀌었다고 하면 고치기 제보로 받는다
    let fixed = false; if (was === amount) mark(p, u, 'same'); else if (was && body.changed) { fixed = fix(p, u, menu, amount); mark(p, u, amount > was ? 'up' : 'same', amount); } rejudge(p.id);
    db.prepare('DELETE FROM spend_zero WHERE user_id = ? AND day = ?').run(u.id, t);
    db.prepare('INSERT INTO spend_logs (user_id, day, amount, category, memo, place_id, saved) VALUES (?,?,?,?,?,?,?)').run(u.id, t, amount, p.side === 'cafe' ? '카페' : '식비', `${p.name} ${menu}`.slice(0, 40), p.id, saved);
    return { saved, fixed, avg: a?.avg ?? null, area: a?.area ?? null, total: db.prepare('SELECT SUM(amount) s FROM spend_logs WHERE user_id = ? AND day = ?').get(u.id, t).s, goal: db.prepare('SELECT daily_goal g FROM users WHERE id = ?').get(u.id).g, month_saved: db.prepare('SELECT COALESCE(SUM(saved),0) s FROM spend_logs WHERE user_id = ? AND day >= ?').get(u.id, t.slice(0, 7) + '-01').s };
  });
  route('DELETE', '/api/zone-notes/:id', ({ req, params }) => { const u = requireUser(req); need(db.prepare('DELETE FROM place_notes WHERE id = ? AND user_id = ?').run(+params.id, u.id).changes, 403, '내 글만 지울 수 있어요'); return { ok: true }; });
  // 제보: 위치는 지도 가운데 값을 받는다. 운영자가 확인하면 모두에게 보인다
  route('POST', '/api/zone', ({ req, body }) => {
    const u = requireUser(req), lat = num(body.lat), lng = num(body.lng); need(lat > 33 && lat < 39 && lng > 124 && lng < 132, 400, '지도에서 가게 위치를 맞춰 주세요');
    const pick = KIND_NAME[body.cat] ? body.cat : null, cat = pick ? CAT_OF[pick] || '한식' : body.cat; need(pick || EAT.includes(cat) || LIFE.includes(cat), 400, '종류를 골라 주세요'); const price = Math.round(+body.price); need(price >= 100 && price <= 1_000_000, 400, '가격을 적어 주세요'); need(!EAT.includes(cat) || price <= 10000, 400, '식당은 1만원 이하 메뉴만 올릴 수 있어요');
    const name = str(body.name, 30, '가게 이름'), menu = str(body.menu, 30, '메뉴'); need(db.prepare(`SELECT COUNT(*) c FROM places WHERE created_by = ? AND created_at > datetime('now','-1 day')`).get(u.id).c < 10, 429, '제보는 하루 10곳까지예요');
    const same = db.prepare('SELECT id, name, lat, lng FROM places WHERE hidden = 0 AND lat BETWEEN ? AND ? AND lng BETWEEN ? AND ?').all(lat - .002, lat + .002, lng - .0025, lng + .0025).find(p => p.name.replace(/\s/g, '') === name.replace(/\s/g, '')); need(!same, 409, `이미 있는 가게예요: ${same?.name}`);
    const nb = db.prepare(`SELECT sido, sigungu FROM places WHERE lat IS NOT NULL AND source = 'gov' ORDER BY (lat - ?) * (lat - ?) + (lng - ?) * (lng - ?) LIMIT 1`).get(lat, lat, lng, lng) || {};
    const r = db.prepare(`INSERT INTO places (source, name, cat, sido, sigungu, addr, menus, price, lat, lng, near, open_ok, as_of, review, created_by, memo, pick) VALUES ('user',?,?,?,?,?,?,?,?,?,0,1,?,'pending',?,?,?)`).run(name, cat, nb.sido || '', nb.sigungu || '', body.addr ? String(body.addr).trim().slice(0, 80) : '', JSON.stringify([[menu, price]]), price, lat, lng, today(), u.id, body.memo ? String(body.memo).trim().slice(0, 100) : null, pick);
    rejudge(Number(r.lastInsertRowid));
    return { id: Number(r.lastInsertRowid) };
  });
  return { rejudge, // 운영자 화면이 쓰는 것
    pending: () => db.prepare(`SELECT p.*, u.nickname FROM places p LEFT JOIN users u ON u.id = p.created_by WHERE p.review = 'pending' ORDER BY p.id`).all().map(p => shape(p)),
    decide: (id, ok) => { const p = db.prepare(`SELECT * FROM places WHERE id = ? AND review = 'pending'`).get(+id); need(p, 404, '이미 처리한 제보예요'); db.prepare('UPDATE places SET review = ? WHERE id = ?').run(ok ? 'approved' : 'rejected', p.id); rejudge(p.id); if (ok && p.created_by) { addPoints(p.created_by, 5); push?.(p.created_by, 'reward', `pl:${p.id}`, '짠내존 제보가 올라갔어요 +5P', p.name, `#/zone?id=${p.id}`); } return { ok: true }; },
  };
}
