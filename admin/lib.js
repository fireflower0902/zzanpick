// 운영자 화면 공통: 요청, 알림, 날짜
export const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const hook = { login: () => {}, counts: async () => {} }; // main.js 가 채운다
export async function api(path, { body, method } = {}) {
  const res = await fetch('/api' + path, { method: method || (body ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !path.endsWith('/login')) hook.login();
  if (!res.ok) throw new Error(data.error || `요청 실패 (${res.status})`);
  return data;
}
export function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('on'), 2600); }
export const act = fn => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message); } };
const utc = s => Date.parse(/[TZ]/.test(s) ? s : s.replace(' ', 'T') + 'Z');
export const ago = iso => { if (!iso) return ''; const m = Math.round((Date.now() - utc(iso)) / 60000); return m < 60 ? `${Math.max(1, m)}분 전` : m < 1440 ? `${Math.round(m / 60)}시간 전` : `${Math.round(m / 1440)}일 전`; };
/** UTC 시각을 한국 시각 글자로: 12/26(토) 09:00 */
export const kst = iso => { if (!iso) return ''; const d = new Date(utc(iso) + 9 * 36e5); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}(${'일월화수목금토'[d.getUTCDay()]}) ${d.toISOString().slice(11, 16)}`; };
export const kstInput = t => new Date(t + 9 * 36e5).toISOString().slice(0, 16);
export const md = d => d ? `${+d.slice(5, 7)}/${+d.slice(8, 10)}` : '';
export const dday = (d, today) => { if (!d) return { label: '미정', sub: '' }; const n = Math.round((Date.parse(d) - Date.parse(today)) / 86400000); return { label: n < 0 ? '마감' : n === 0 ? '오늘' : `D-${n}`, sub: md(d), n }; };
export const mem = { get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set: (k, v) => localStorage.setItem(k, JSON.stringify(v)), del: k => localStorage.removeItem(k) };
export const head = (title, lead = '', right = '') => `<header class="ph"><div><h1>${title}</h1>${lead ? `<p>${lead}</p>` : ''}</div>${right ? `<div class="ph-r">${right}</div>` : ''}</header>`;
export const none = text => `<p class="none">${text}</p>`;
