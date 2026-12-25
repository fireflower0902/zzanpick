// 운영자만 보는 검색: 카페·블로그·웹에서 이벤트 단서를 찾는다.
// 검색 결과는 누를 때마다 새로 받아 화면에 그대로 보여 주기만 하고, 저장·가공·자동 반복·AI 전달을 하지 않는다.
// 운영자가 글을 열어 주최 측 원본을 찾으면, 그 원본 주소를 따로 등록한다. (docs/SOURCES.md 11장)
const naver = (path, label) => ({ label, by: '네이버', need: ['NAVER_HUB_ID', 'NAVER_HUB_SECRET'],
  req: q => [`https://naverapihub.apigw.ntruss.com/search/v1/${path}?query=${encodeURIComponent(q)}&display=${path === 'cafearticle' ? 100 : 30}&start=1${path === 'webkr' ? '' : '&sort=date'}&format=json`, { 'X-NCP-APIGW-API-KEY-ID': process.env.NAVER_HUB_ID, 'X-NCP-APIGW-API-KEY': process.env.NAVER_HUB_SECRET }],
  read: j => (j.items || []).map(i => ({ title: i.title, text: i.description, url: i.link, from: i.cafename || i.bloggername || '', at: i.postdate ? i.postdate.replace(/(\d{4})(\d\d)(\d\d)/, '$1-$2-$3') : '' })) });
const daum = (path, label) => ({ label, by: '다음', need: ['KAKAO_REST_KEY'],
  req: q => [`https://dapi.kakao.com/v2/search/${path}?query=${encodeURIComponent(q)}&size=${path === 'cafe' ? 50 : 30}&sort=recency`, { Authorization: `KakaoAK ${process.env.KAKAO_REST_KEY}` }],
  read: j => (j.documents || []).map(i => ({ title: i.title, text: i.contents, url: i.url, from: i.cafename || i.blogname || '', at: (i.datetime || '').slice(0, 10) })) });
const threads = { label: '스레드', by: '스레드', need: ['THREADS_TOKEN'],
  req: q => [`https://graph.threads.com/v1.0/keyword_search?q=${encodeURIComponent(q)}&search_type=RECENT&limit=30&fields=id,text,permalink,timestamp,username&access_token=${encodeURIComponent(process.env.THREADS_TOKEN)}`, {}],
  read: j => (j.data || []).map(i => ({ title: String(i.text || '').split('\n')[0].slice(0, 80), text: i.text, url: i.permalink, from: '@' + (i.username || ''), at: (i.timestamp || '').slice(0, 10) })) };
export const PLACES = { ncafe: naver('cafearticle', '네이버 카페'), nblog: naver('blog', '네이버 블로그'), nweb: naver('webkr', '네이버 웹'), dcafe: daum('cafe', '다음 카페'), dblog: daum('blog', '다음 블로그'), dweb: daum('web', '다음 웹'), threads };
const plain = s => String(s || '').replace(/<\/?b>/gi, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').trim();
const ready = p => p.need.every(k => process.env[k]);
export const findPlaces = () => Object.entries(PLACES).map(([key, p]) => ({ key, label: p.label, ready: ready(p), need: p.need }));
export async function find(key, q, get = fetch) {
  const p = PLACES[key]; if (!p) throw Object.assign(new Error('찾을 곳을 골라 주세요'), { status: 400 });
  if (!ready(p)) throw Object.assign(new Error(`${p.by} 검색 키가 아직 없어요 (${p.need.join(', ')})`), { status: 400 });
  const [url, headers] = p.req(q); const r = await get(url, { headers, signal: AbortSignal.timeout(9000) });
  if (!r.ok) throw Object.assign(new Error(r.status === 401 || r.status === 403 ? `${p.by} 키가 맞지 않거나 권한이 없어요` : r.status === 429 ? `${p.by} 하루 한도를 다 썼어요` : `${p.by} 검색이 응답하지 않아요 (${r.status})`), { status: 502 });
  return { items: p.read(await r.json()).map(i => ({ ...i, title: plain(i.title), text: plain(i.text).slice(0, 220) })).filter(i => /^https?:/.test(i.url || '')), by: p.by, label: p.label };
}
