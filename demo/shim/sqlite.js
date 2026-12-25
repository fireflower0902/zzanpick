// node:sqlite 의 DatabaseSync 를 sqlite-wasm 위에 흉내 낸다. 우리 서버 코드가 쓰는 만큼만 (prepare/get/all/run/exec)
const { db, sqlite3 } = globalThis.__sqlite, KEEP = 300;
const cache = new Map(); // SQL → 준비된 문장. 가비지 수집이 안 되므로 오래된 것부터 닫는다
const stmtOf = sql => {
  let s = cache.get(sql); if (s) { cache.delete(sql); cache.set(sql, s); return s; }
  s = db.prepare(sql); cache.set(sql, s);
  if (cache.size > KEEP) { const [k, old] = cache.entries().next().value; cache.delete(k); old.finalize(); }
  return s;
};
class Statement {
  #sql; #loose = false;
  constructor(sql) { this.#sql = sql; stmtOf(sql); }
  setAllowUnknownNamedParameters(v) { this.#loose = v; }
  #bind(args) {
    const s = stmtOf(this.#sql); s.reset(); if (!s.parameterCount) return s; s.clearBindings();
    const ok = v => { if (v === undefined || typeof v === 'boolean') throw new TypeError('묶을 수 없는 값'); return v; };
    if (args[0] && typeof args[0] === 'object' && !ArrayBuffer.isView(args[0])) for (const [k, v] of Object.entries(args[0])) {
      const i = s.getParamIndex(/^[$:@]/.test(k) ? k : '$' + k); if (i) s.bind(i, ok(v)); else if (!this.#loose) throw new Error(`Unknown named parameter '${k}'`);
    } else args.forEach((v, i) => s.bind(i + 1, ok(v)));
    return s;
  }
  all(...a) { const s = this.#bind(a), out = []; try { while (s.step()) out.push(s.get({})); } finally { s.reset(); } return out; }
  get(...a) { const s = this.#bind(a); try { return s.step() ? s.get({}) : undefined; } finally { s.reset(); } }
  run(...a) { const s = this.#bind(a); try { while (s.step()); } finally { s.reset(); } return { changes: db.changes(), lastInsertRowid: Number(sqlite3.capi.sqlite3_last_insert_rowid(db.pointer)) }; }
}
export class DatabaseSync { prepare(sql) { return new Statement(sql); } exec(sql) { db.exec(sql); } close() {} }
