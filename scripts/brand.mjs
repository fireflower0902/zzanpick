// 공유 그림과 아이콘 만들기. 짠이나 이름이 바뀌면 다시 돌린다: PLAYWRIGHT=<playwright/index.mjs 경로> node scripts/brand.mjs [출력 폴더]
// 결과: og.png(카카오톡·문자 공유), favicon.svg/.ico(브라우저 탭), icon-180(아이폰 홈 화면), icon-192/512(안드로이드 홈 화면)
import { readFileSync, writeFileSync } from 'node:fs'; import { join } from 'node:path'; import { createHash } from 'node:crypto';
const { chromium } = await import(process.env.PLAYWRIGHT || 'playwright'), OUT = process.argv[2] || decodeURIComponent(new URL('../public', import.meta.url).pathname);
const { mascot, mascotFace, onColor } = await import('../public/js/char.js'), { prizeIcon } = await import('../public/js/icons.js'), { foodIcon } = await import('../public/js/food.js');
const SKY = '#CDE7FA', FONT = '<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/pretendard.min.css">';
const face = onColor(mascotFace('happy', 64)).replace(/<svg[^>]*>|<\/svg>$/g, '');
// 탭에서는 16px까지 작아진다. 봉지 끝은 잘라 내고 얼굴로 칸을 채운다. 웃는 눈은 뭉개져서 동그란 눈으로 바꾼다
const EYES = /<path d="M77 105q7-10 14 0M109 105q7-10 14 0"[^>]*>/; if (!EYES.test(face)) throw new Error('char.js 의 happy 눈 모양이 바뀌었어요. EYES 를 맞춰 주세요');
const small = face.replace(EYES, '<circle cx="84" cy="101" r="6.5" fill="#35261F"/><circle cx="116" cy="101" r="6.5" fill="#35261F"/>');
const tab = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><clipPath id="r"><rect width="64" height="64" rx="14"/></clipPath><g clip-path="url(#r)"><svg width="64" height="64" viewBox="54 47 92 92">${small}</svg></g></svg>`;
const app = pad => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="${SKY}"/><svg x="${pad}" y="${pad}" width="${64 - pad * 2}" height="${64 - pad * 2}" viewBox="38 26 124 124">${face}</svg></svg>`;
writeFileSync(join(OUT, 'favicon.svg'), tab);
const b = await chromium.launch(), p = await b.newPage();
const shot = async (html, w, h, clear) => { await p.setViewportSize({ width: w, height: h }); await p.setContent(`${html}<style>body{margin:0}body>svg{display:block;width:100vw;height:100vh}</style>`, { waitUntil: 'networkidle' }); await p.evaluate(() => document.fonts.ready); return p.screenshot({ omitBackground: !!clear }); };
for (const [n, s, pad] of [['icon-180', 180, 6], ['icon-192', 192, 6], ['icon-512', 512, 6], ['icon-mask-512', 512, 10]]) writeFileSync(join(OUT, n + '.png'), await shot(app(pad), s, s));
// .ico: PNG 여러 장을 한 파일에 담는다
const sizes = [16, 32, 48], pngs = []; for (const s of sizes) pngs.push(await shot(tab, s, s, true));
const head = Buffer.alloc(6 + 16 * sizes.length); head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4); let at = head.length;
sizes.forEach((s, i) => { const o = 6 + 16 * i; head[o] = head[o + 1] = s; head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6); head.writeUInt32LE(pngs[i].length, o + 8); head.writeUInt32LE(at, o + 12); at += pngs[i].length; });
writeFileSync(join(OUT, 'favicon.ico'), Buffer.concat([head, ...pngs]));
// 공유 그림 1200×630. 카카오톡은 2:1로 위아래를 조금 자르고, 가운데 정사각형만 보이는 곳도 있어서 짠이와 이름은 가운데에 둔다
const it = (svg, x, y, r) => `<i style="left:${x}px;top:${y}px;transform:rotate(${r}deg)">${svg}</i>`;
writeFileSync(join(OUT, 'og.png'), await shot(`${FONT}<style>body{background:${SKY};width:1200px;height:630px;position:relative;overflow:hidden;font-family:Pretendard;color:#16130B;text-align:center}.f{position:absolute;left:0;right:0;bottom:0;height:196px;background:#fff}.m{position:absolute;left:396px;top:34px}h1{position:absolute;left:0;right:0;top:452px;margin:0;font-size:76px;line-height:1;font-weight:700;letter-spacing:-.03em}p{position:absolute;left:0;right:0;top:548px;margin:0;font-size:32px;line-height:1.2;font-weight:600;color:#45423A}i{position:absolute}</style>
  <div class="f"></div><div class="m">${onColor(mascot('go', 408))}</div>${it(prizeIcon('cafe', 170), 60, 74, -8)}${it(prizeIcon('voucher', 176), 214, 236, 7)}${it(foodIcon('soup', 178), 812, 84, 6)}${it(foodIcon('bunsik', 168), 984, 238, -6)}<h1>짠픽</h1><p>응모, 앱테크, 무지출, 짠내존</p>`, 1200, 630));
await b.close();
// 카카오톡은 그림을 주소로 기억한다. 그림이 바뀌면 주소의 v 값도 바꾼다
if (!process.argv[2]) { const f = join(OUT, 'index.html'), v = createHash('sha256').update(readFileSync(join(OUT, 'og.png'))).digest('hex').slice(0, 8); writeFileSync(f, readFileSync(f, 'utf8').replace(/og\.png(\?v=\w+)?/g, `og.png?v=${v}`)); }
