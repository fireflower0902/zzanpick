const hex = u => Array.from(u, b => b.toString(16).padStart(2, '0')).join('');
export const randomBytes = n => { const u = crypto.getRandomValues(new Uint8Array(n)); u.toString = () => hex(u); return u; };
export const randomInt = max => { const lim = Math.floor(2 ** 32 / max) * max; let v; do v = crypto.getRandomValues(new Uint32Array(1))[0]; while (v >= lim); return v % max; };
// 동기 SHA-256 (브라우저의 crypto.subtle 은 비동기라 서버 코드에 끼울 수 없다)
const P = []; for (let n = 2; P.length < 64; n++) if (P.every(p => n % p)) P.push(n);
const frac = x => ((x - Math.floor(x)) * 2 ** 32) | 0, K = P.map(p => frac(Math.cbrt(p))), H0 = P.slice(0, 8).map(p => frac(Math.sqrt(p))), rr = (x, n) => (x >>> n) | (x << (32 - n));
function sha256(m) {
  const n = ((m.length + 72) >> 6) << 6, b = new Uint8Array(n), v = new DataView(b.buffer); b.set(m); b[m.length] = 128; v.setUint32(n - 4, m.length * 8); v.setUint32(n - 8, Math.floor(m.length / 2 ** 29)); const h = [...H0], w = new Int32Array(64);
  for (let o = 0; o < n; o += 64) { for (let i = 0; i < 64; i++) w[i] = i < 16 ? v.getInt32(o + i * 4) : (rr(w[i - 2], 17) ^ rr(w[i - 2], 19) ^ (w[i - 2] >>> 10)) + w[i - 7] + (rr(w[i - 15], 7) ^ rr(w[i - 15], 18) ^ (w[i - 15] >>> 3)) + w[i - 16];
    let [a, c, d, e, f, g, i2, j] = h; for (let i = 0; i < 64; i++) { const t1 = (j + (rr(f, 6) ^ rr(f, 11) ^ rr(f, 25)) + ((f & g) ^ (~f & i2)) + K[i] + w[i]) | 0, t2 = ((rr(a, 2) ^ rr(a, 13) ^ rr(a, 22)) + ((a & c) ^ (a & d) ^ (c & d))) | 0; j = i2; i2 = g; g = f; f = (e + t1) | 0; e = d; d = c; c = a; a = (t1 + t2) | 0; }
    [a, c, d, e, f, g, i2, j].forEach((x, i) => { h[i] = (h[i] + x) | 0; }); }
  return h.map(x => (x >>> 0).toString(16).padStart(8, '0')).join('');
}
export const createHash = alg => { if (alg !== 'sha256') throw new Error(alg); let s = ''; return { update(x) { s += x; return this; }, digest: () => sha256(new TextEncoder().encode(s)) }; };
export const timingSafeEqual = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
