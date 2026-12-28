// 앱테크 앱의 스토어 숫자(평점·평가 수·다운로드 수)를 조금씩 새로 읽는다. 앱마다 일주일에 한 번.
// 구글플레이는 robots.txt가 허용하는 앱 상세 페이지, 애플은 공개 조회 주소(/lookup)만 쓴다. 검색 주소는 둘 다 막혀 있어 쓰지 않는다. 거절(403·429)하면 그 회차를 바로 멈춘다
import { db } from '../db.js';

const UA = { 'user-agent': 'Mozilla/5.0 (compatible; EventMapBot/1.0)' }, sleep = ms => new Promise(r => setTimeout(r, ms));
/** '1,000만+' → 10000000 */
export const dlNum = s => { const m = String(s || '').match(/([\d,.]+)\s*(천|만|억)?/); return m ? Math.round(+m[1].replace(/,/g, '') * ({ 천: 1e3, 만: 1e4, 억: 1e8 }[m[2]] || 1)) : null; };
/** 구글플레이 앱 페이지에서 평점, 평가 수, 다운로드 구간을 꺼낸다 */
/** 앱 아이콘은 두 스토어의 이미지 주소만 쓴다. 파일을 내려받아 두지 않고 화면에서 바로 보여 준다 */
export const iconUrl = u => (/^https:\/\/(is\d-ssl\.mzstatic\.com|play-lh\.googleusercontent\.com)\/[^"'<>\s]+$/.test(u || '') ? u.replace(/100x100(?=bb\.)/, '128x128').replace(/^(https:\/\/play-lh[^=]+)(=.*)?$/, '$1=s128') : null);
export function readPlay(html) {
  let j = {}; try { j = JSON.parse(html.match(/<script type="application\/ld\+json"[^>]*>(.*?)<\/script>/s)?.[1] || '{}'); } catch { /* 숫자만 비운다 */ }
  const text = html.replace(/<script.*?<\/script>|<style.*?<\/style>/gs, '').replace(/<[^>]+>/g, '|').replace(/\|+/g, '|'), dl = text.match(/\|([\d,.]+[천만억]?\+)\|다운로드\|/)?.[1] || null, r = j.aggregateRating;
  return { ok: j['@type'] === 'SoftwareApplication', g_rating: r ? Math.round(r.ratingValue * 100) / 100 : null, g_count: r ? +r.ratingCount : 0, g_dl: dl, g_dl_n: dlNum(dl), icon: iconUrl(j.image) };
}
let busy = false;
export async function refreshAppStores({ limit = 12, days = 7, get = fetch, gap = 3000 } = {}) {
  if (busy) return 0; busy = true; let done = 0;
  try {
    const due = db.prepare(`SELECT id, android, ios FROM apps WHERE off_at IS NULL AND (store_at IS NULL OR store_at < date('now', ?)) ORDER BY store_at LIMIT ?`).all(`-${days} days`, limit); if (!due.length) return 0;
    const ios = {}, ids = due.map(a => a.ios).filter(Boolean);
    if (ids.length) { const r = await get(`https://itunes.apple.com/lookup?id=${ids.join(',')}&country=kr`, { headers: UA, signal: AbortSignal.timeout(20_000) }); if (!r.ok) return 0; for (const x of (await r.json()).results) ios[x.trackId] = x; if (!Object.keys(ios).length) return 0; }
    for (const a of due) {
      if (a.ios) { const x = ios[a.ios]; if (x) db.prepare('UPDATE apps SET i_rating = ?, i_count = ?, icon = COALESCE(?, icon), i_miss = 0 WHERE id = ?').run(Math.round(x.averageUserRating * 100) / 100, x.userRatingCount, iconUrl(x.artworkUrl100), a.id); else db.prepare('UPDATE apps SET i_miss = i_miss + 1 WHERE id = ?').run(a.id); }
      if (a.android) {
        const r = await get(`https://play.google.com/store/apps/details?id=${a.android}&hl=ko&gl=KR`, { headers: UA, signal: AbortSignal.timeout(25_000) }); if ([403, 429, 503].includes(r.status)) return done;
        if (r.status === 404) db.prepare('UPDATE apps SET g_miss = g_miss + 1 WHERE id = ?').run(a.id);
        else if (r.ok) { const p = readPlay(await r.text()); if (p.ok) db.prepare('UPDATE apps SET g_rating = ?, g_count = ?, g_dl = COALESCE(?, g_dl), g_dl_n = COALESCE(?, g_dl_n), icon = CASE WHEN ios IS NULL OR icon IS NULL THEN COALESCE(?, icon) ELSE icon END, g_miss = 0 WHERE id = ?').run(p.g_rating, p.g_count, p.g_dl, p.g_dl_n, p.icon, a.id); }
        await sleep(gap);
      }
      db.prepare(`UPDATE apps SET store_at = date('now', '+9 hours') WHERE id = ?`).run(a.id); done++;
    }
    return done;
  } finally { busy = false; }
}
