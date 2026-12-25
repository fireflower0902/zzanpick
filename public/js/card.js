// 이달의 짠 성적표 그림 (1080×1350). 서버로 보내지 않고 기기 안에서만 그린다
import { mascot, onColor } from './char.js';
import { won } from './core.js';
const F = "'Pretendard Variable', Pretendard, 'Apple SD Gothic Neo', sans-serif", K = '#16130B';
const img = svg => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ')); });
export async function drawCard(cv, l, taste, hide) {
  const c = cv.getContext('2d'), m = v => hide ? '비밀' : won(v), t = (s, x, y, size, w = 700, col = K, al = 'left') => { c.font = `${w} ${size}px ${F}`; c.fillStyle = col; c.textAlign = al; c.fillText(s, x, y); };
  const month = `${l.month.slice(0, 4)}년 ${+l.month.slice(5)}월`, total = l.total + l.saved.total, all = `${month} 짠 성적표 벌고 아낀 돈 이달의 간 ${taste[1]} 번 돈 당첨 앱테크 아낀 돈 참은 것 짠내존 0원으로 산 날 목표 안에 쓴 날 일 비밀 짠픽 0123456789,`;
  await Promise.all([600, 700, 800].map(w => document.fonts?.load(`${w} 40px 'Pretendard Variable'`, all).catch(() => {})));
  c.fillStyle = '#CDE7FA'; c.fillRect(0, 0, 1080, 1350); c.drawImage(await img(onColor(mascot(taste[2], 460))), 590, 250, 440, 422);
  t(`${month} 짠 성적표`, 72, 130, 46, 700, '#234E6E'); t('벌고 아낀 돈', 72, 270, 44, 600); let s = 116; do c.font = `800 ${s}px ${F}`; while (c.measureText(m(total)).width > 540 && (s -= 4)); t(m(total), 68, 400, s, 800);
  t('이달의 간', 72, 510, 40, 600); t(taste[1], 70, 590, 72, 800, '#1D63D8');
  c.fillStyle = '#fff'; c.beginPath(); c.roundRect(48, 690, 984, 560, 36); c.fill();
  const col = (x, h, v, rows) => { t(h, x, 780, 38, 700, '#45423A'); let z = 64; do c.font = `800 ${z}px ${F}`; while (c.measureText(m(v)).width > 420 && (z -= 3)); t(m(v), x, 858, z, 800); rows.forEach(([a, b], i) => { t(a, x, 930 + i * 54, 34, 600, '#6D6A61'); t(m(b), x + 420, 930 + i * 54, 34, 700, K, 'right'); }); };
  col(96, '번 돈', l.total, [['당첨', l.event], ['앱테크', l.app]]); col(570, '아낀 돈', l.saved.total, [['참은 것', l.saved.held], ['짠내존', l.saved.zone]]);
  c.fillStyle = '#E8E7E2'; c.fillRect(96, 1040, 888, 3); t('0원으로 산 날', 96, 1130, 38, 600, '#45423A'); t(`${l.spend.zero}일`, 984, 1130, 46, 800, K, 'right'); t('목표 안에 쓴 날', 96, 1200, 38, 600, '#45423A'); t(`${l.spend.low}일`, 984, 1200, 46, 800, K, 'right');
  t('짠픽', 540, 1314, 36, 800, '#234E6E', 'center');
}
