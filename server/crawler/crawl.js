import { db } from '../db.js';
import { SOURCES } from './sources.js';
import { sleep } from './fetch.js';

const insertDeal = db.prepare(`
  INSERT INTO deals (kind,source,ext_id,title,store,price,price_text,shipping,category,summary,link,views,is_free,posted_at,
    raw_title,extra_items,status,foreign_price,member,reward_type,reward_amount)
  VALUES ($kind,$source,$ext_id,$title,$store,$price,$price_text,$shipping,$category,$summary,$link,$views,$is_free,$posted_at,
    $raw_title,$extra_items,$status,$foreign_price,$member,$reward_type,$reward_amount)
  ON CONFLICT(source, ext_id) DO UPDATE SET
    -- 정리 규칙이 바뀌면 다음 수집 때 기존 글에도 다시 적용된다
    kind = excluded.kind, views = excluded.views, title = excluded.title, store = excluded.store, price = excluded.price, price_text = excluded.price_text,
    shipping = excluded.shipping, category = excluded.category, is_free = excluded.is_free, raw_title = excluded.raw_title,
    extra_items = excluded.extra_items, status = excluded.status, foreign_price = excluded.foreign_price, member = excluded.member,
    reward_type = excluded.reward_type, reward_amount = excluded.reward_amount, summary = excluded.summary`);
const insertEvent = db.prepare(`
  INSERT INTO events (kind,source,ext_id,title,host,benefit,method,deadline,summary,link,posted_at,raw_title,quality,
    review,found_link,found_urls,views)
  VALUES ($kind,$source,$ext_id,$title,$host,$benefit,$method,$deadline,$summary,$link,$posted_at,$raw_title,$quality,
    $review,$found_link,$found_urls,$views)
  ON CONFLICT(source, ext_id) DO UPDATE SET views = excluded.views,
    -- 운영자가 확인(게시·반려)한 뒤에는 자동 추출값으로 덮어쓰지 않는다
    title = CASE WHEN events.review = 'pending' THEN excluded.title ELSE events.title END,
    host = CASE WHEN events.review = 'pending' THEN excluded.host ELSE events.host END,
    benefit = CASE WHEN events.review = 'pending' THEN excluded.benefit ELSE events.benefit END,
    method = CASE WHEN events.review = 'pending' THEN excluded.method ELSE events.method END,
    deadline = CASE WHEN events.review = 'pending' THEN excluded.deadline ELSE events.deadline END,
    quality = CASE WHEN events.review = 'pending' THEN excluded.quality ELSE events.quality END,
    summary = CASE WHEN events.review = 'pending' THEN excluded.summary ELSE events.summary END,
    raw_title = excluded.raw_title, found_urls = excluded.found_urls`);

let running = false;

const lastOk = db.prepare('SELECT finished_at f FROM crawl_runs WHERE source = ? AND error IS NULL ORDER BY id DESC LIMIT 1');

export async function runCrawl({ log = console.log } = {}) {
  if (running) return { skipped: true };
  running = true;
  const results = [];
  try {
    for (const src of SOURCES) {
      if (src.enabled && !src.enabled()) { results.push({ source: src.key, skipped: 'disabled' }); continue; }
      if (Date.now() - Date.parse(lastOk.get(src.key)?.f || 0) < 8 * 60_000) { results.push({ source: src.key, skipped: 'recent' }); continue; } // 서버를 연달아 다시 켜도 같은 곳을 바로 또 읽지 않는다
      const started = new Date().toISOString();
      const run = { source: src.key, fetched: 0, inserted: 0, error: null };
      try {
        const { items } = await src.load();
        run.fetched = items.length;
        const table = src.kind === 'deal' || src.kind === 'reward' ? 'deals' : 'events';
        const countSql = db.prepare(`SELECT COUNT(*) c FROM ${table} WHERE source = ?`);
        const before = countSql.get(src.key).c;
        db.exec('BEGIN');
        for (const it of items) {
          let row;
          try { row = src.map(it); } catch { continue; }
          if (!row?.title || !row?.link) continue;
          const { table: _t, ...vals } = row;
          (row.table === 'deals' ? insertDeal : insertEvent).run(fill(vals, row.table));
        }
        db.exec('COMMIT');
        run.inserted = countSql.get(src.key).c - before;
      } catch (e) {
        try { db.exec('ROLLBACK'); } catch {}
        run.error = String(e.message || e);
      }
      db.prepare('INSERT INTO crawl_runs (source,started_at,finished_at,fetched,inserted,error) VALUES (?,?,?,?,?,?)')
        .run(src.key, started, new Date().toISOString(), run.fetched, run.inserted, run.error);
      log(`[crawl] ${src.key}: fetched=${run.fetched} new=${run.inserted}${run.error ? ' error=' + run.error : ''}`);
      results.push(run);
      await sleep(1500); // 소스 간 간격
    }
    // 오래된 데이터 정리: 핫딜 30일, 마감 지난 이벤트 30일 경과분
    db.exec(`DELETE FROM deals WHERE posted_at < datetime('now','-30 days');
             DELETE FROM events WHERE created_by IS NULL AND deadline IS NOT NULL AND deadline < date('now','-30 days');`);
  } finally {
    running = false;
  }
  return { results };
}

function fill(vals, table) {
  const keys = table === 'deals'
    ? ['kind','source','ext_id','title','store','price','price_text','shipping','category','summary','link','views','is_free','posted_at',
       'raw_title','extra_items','status','foreign_price','member','reward_type','reward_amount']
    : ['kind','source','ext_id','title','host','benefit','method','deadline','summary','link','posted_at','raw_title','quality',
       'review','found_link','found_urls','views'];
  const defaults = { is_free: 0, extra_items: 0, member: 0, views: 0, quality: 1, review: 'pending' };
  const out = {};
  for (const k of keys) out[k] = vals[k] ?? defaults[k] ?? null;
  return out;
}
