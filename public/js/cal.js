// 휴대폰 달력으로 내보내기. 앱 푸시가 없는 동안 마감·발표·기한을 놓치지 않게 한다
import { esc, openSheet, toast, md } from './core.js';
const pad = n => String(n).padStart(2, '0'), next = d => new Date(Date.parse(d) + 864e5).toISOString().slice(0, 10), flat = d => d.replace(/-/g, '');
const txt = s => String(s || '').replace(/([\\;,])/g, '\\$1').replace(/\r?\n/g, '\\n');
// 한 줄은 75바이트까지: 한글은 3바이트라 글자 가운데가 잘리지 않게 나눈다
const fold = line => { const out = []; let cur = '', n = 0; for (const ch of line) { const b = new TextEncoder().encode(ch).length; if (n + b > (out.length ? 74 : 75)) { out.push(cur); cur = ''; n = 0; } cur += ch; n += b; } out.push(cur); return out.join('\r\n '); };
/** items: { id, day, title, note, url, early } → 하루 종일 일정. 그날 아침 9시에, early면 전날 아침 9시에도 울린다 */
export function icsOf(items) {
  const n = new Date(), stamp = `${n.getUTCFullYear()}${pad(n.getUTCMonth() + 1)}${pad(n.getUTCDate())}T${pad(n.getUTCHours())}${pad(n.getUTCMinutes())}${pad(n.getUTCSeconds())}Z`, alarm = (t, s) => ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${txt(s)}`, `TRIGGER:${t}`, 'END:VALARM'];
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//jjanpick//KO', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    ...items.flatMap(i => ['BEGIN:VEVENT', `UID:${i.id}@jjanpick`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${flat(i.day)}`, `DTEND;VALUE=DATE:${flat(next(i.day))}`, `SUMMARY:${txt(i.title)}`, ...(i.note ? [`DESCRIPTION:${txt(i.note)}`] : []), ...(i.url ? [`URL:${i.url}`] : []), 'TRANSP:TRANSPARENT', ...alarm('PT9H', i.title), ...(i.early ? alarm('-PT15H', i.title) : []), 'END:VEVENT']), 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n';
}
const save = items => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([icsOf(items)], { type: 'text/calendar;charset=utf-8' })); a.download = items.length > 1 ? 'jjanpick.ics' : `jjanpick-${items[0].day}.ics`; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10_000); toast('달력 파일을 받았어요. 열면 휴대폰 달력에 들어가요'); };
export function calSheet(items) {
  if (!items.length) return toast('달력에 넣을 날짜가 없어요');
  const g = i => 'https://calendar.google.com/calendar/render?' + new URLSearchParams({ action: 'TEMPLATE', text: i.title, dates: `${flat(i.day)}/${flat(next(i.day))}`, details: [i.note, i.url].filter(Boolean).join('\n') });
  openSheet(`<h3>휴대폰 달력에 넣기</h3><p class="lead">그날 아침 9시에 휴대폰 달력이 알려 줘요. 여기서 바뀐 날짜는 달력에 저절로 옮겨지지 않아요.</p>
    <div class="ag">${items.slice(0, 6).map(i => `<div><b>${md(i.day)}</b><span>${esc(i.title)}</span>${items.length <= 2 ? `<a class="lk" href="${esc(g(i))}" target="_blank" rel="noopener">구글 달력</a>` : ''}</div>`).join('')}${items.length > 6 ? `<p class="dim">그 밖에 ${items.length - 6}개</p>` : ''}</div>
    <div class="sheet-f"><button class="btn" id="ics">${items.length > 1 ? `${items.length}개 모두 ` : ''}달력 파일 받기</button></div>`, el => { el.querySelector('#ics').onclick = () => save(items); });
}
