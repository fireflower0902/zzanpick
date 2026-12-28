// 공유 그림과 아이콘 만들기. 짠이나 이름이 바뀌면 다시 돌린다: PLAYWRIGHT=<playwright/index.mjs 경로> node scripts/brand.mjs [출력 폴더]
// 결과: og.png(카카오톡·문자 공유), favicon.svg/.ico(브라우저 탭), icon-180(아이폰 홈 화면), icon-192/512(안드로이드 홈 화면)
import { readFileSync, writeFileSync } from 'node:fs'; import { join } from 'node:path'; import { createHash } from 'node:crypto';
const { chromium } = await import(process.env.PLAYWRIGHT || 'playwright'), OUT = process.argv[2] || decodeURIComponent(new URL('../public', import.meta.url).pathname);
const { mascot, mascotFace, onColor } = await import('../public/js/char.js'), { prizeIcon } = await import('../public/js/icons.js');
const SKY = '#CDE7FA', FONT = '<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/pretendard.min.css">';
const face = onColor(mascotFace('happy', 64)).replace(/<svg[^>]*>|<\/svg>$/g, '');
// 탭에서는 16px까지 작아진다. 봉지 끝은 잘라 내고 얼굴로 칸을 채운다. 웃는 눈은 뭉개져서 동그란 눈으로 바꾼다
const EYES = /<path d="M77 105q7-10 14 0M109 105q7-10 14 0"[^>]*>/; if (!EYES.test(face)) throw new Error('char.js 의 happy 눈 모양이 바뀌었어요. EYES 를 맞춰 주세요');
const small = face.replace(EYES, '<circle cx="84" cy="101" r="6.5" fill="#35261F"/><circle cx="116" cy="101" r="6.5" fill="#35261F"/>');
const tab = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><clipPath id="r"><rect width="64" height="64" rx="14"/></clipPath><g clip-path="url(#r)"><svg width="64" height="64" viewBox="54 47 92 92">${small}</svg></g></svg>`;
// 홈 화면 아이콘: 짠이와 동전. k 는 그림 크기(안드로이드는 원으로도 자르므로 mask 판은 가운데 80% 안에 들어오게 줄인다)
const won = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r + 3.5}" fill="${SKY}"/><circle cx="${x}" cy="${y}" r="${r}" fill="#F0A800"/><circle cx="${x - r * .05}" cy="${y - r * .05}" r="${r * .82}" fill="#FFD84A"/><g fill="none" stroke="#7A4B00" stroke-width="${r * .15}" stroke-linecap="round" stroke-linejoin="round"><path d="M${x - r * .45} ${y - r * .34}l${r * .21} ${r * .7} ${r * .21}-${r * .56} ${r * .21} ${r * .56} ${r * .21}-${r * .7}"/><path d="M${x - r * .56} ${y - r * .02}h${r * 1.06}"/></g>`;
const app = k => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="${SKY}"/><g transform="translate(50 50) scale(${k}) translate(-50.500 -50)"><svg x="11" y="9" width="70" height="70" viewBox="38 26 124 124">${face}</svg>${won(73, 72, 16)}</g></svg>`;
writeFileSync(join(OUT, 'favicon.svg'), tab);
const b = await chromium.launch(), p = await b.newPage();
const shot = async (html, w, h, clear) => { await p.setViewportSize({ width: w, height: h }); await p.setContent(`${html}<style>body{margin:0}body>svg{display:block;width:100vw;height:100vh}</style>`, { waitUntil: 'networkidle' }); await p.evaluate(() => document.fonts.ready); return p.screenshot({ omitBackground: !!clear }); };
for (const [n, s, pad] of [['icon-180', 180, 1.04], ['icon-192', 192, 1.04], ['icon-512', 512, 1.04], ['icon-mask-512', 512, .86]]) writeFileSync(join(OUT, n + '.png'), await shot(app(pad), s, s));
// .ico: PNG 여러 장을 한 파일에 담는다
const sizes = [16, 32, 48], pngs = []; for (const s of sizes) pngs.push(await shot(tab, s, s, true));
const head = Buffer.alloc(6 + 16 * sizes.length); head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4); let at = head.length;
sizes.forEach((s, i) => { const o = 6 + 16 * i; head[o] = head[o + 1] = s; head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6); head.writeUInt32LE(pngs[i].length, o + 8); head.writeUInt32LE(at, o + 12); at += pngs[i].length; });
writeFileSync(join(OUT, 'favicon.ico'), Buffer.concat([head, ...pngs]));
// 공유 그림 1200×630: 네 칸에서 짠이와 솔이가 메뉴마다 하는 일을 보여 준다. 카카오톡은 2:1로 위아래 15px씩 자르니 그 안쪽에 두고, 제목은 정사각형으로 잘려도 보이게 가운데 630px 안에 둔다
const g = (x, y, r, s) => `<g transform="translate(${x} ${y}) rotate(${r})">${s}</g>`, inner = (svg, x, y, w) => svg.replace(/width="\d+" height="\d+"/, `x="${x}" y="${y}" width="${w}" height="${w}"`);
const coin = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#F0A800"/><circle cx="${x - r * .07}" cy="${y - r * .07}" r="${r * .8}" fill="#FFD84A"/><path d="M${x - r * .42} ${y - r * .3}l${r * .2} ${r * .64} ${r * .2}-${r * .5} ${r * .2} ${r * .5} ${r * .2}-${r * .64}" fill="none" stroke="#8A5600" stroke-width="${r * .15}" stroke-linecap="round" stroke-linejoin="round"/>`;
const check = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#0B8553"/><path d="M${x - r * .45} ${y}l${r * .32} ${r * .34} ${r * .58}-${r * .66}" fill="none" stroke="#fff" stroke-width="${r * .24}" stroke-linecap="round" stroke-linejoin="round"/>`;
const days = [...Array(8)].map((_, i) => { const x = 27 + (i % 4) * 32, y = 58 + (i / 4 | 0) * 30; return [0, 1, 2, 4, 5, 7].includes(i) ? `<circle cx="${x}" cy="${y}" r="11" fill="#1D63D8"/><path d="M${x - 5} ${y}l3.500 4 6.500-7.500" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>` : `<circle cx="${x}" cy="${y}" r="11" fill="#E3EAF3"/>`; }).join('');
const pin = (x, y, k, c) => `<g transform="translate(${x} ${y}) scale(${k})"><path d="M0 0q-26-32-26-52a26 26 0 0 1 52 0q0 20-26 52z" fill="${c}"/><circle cy="-52" r="10" fill="#fff"/></g>`;
const SCENE = [
  ['이벤트 응모', '#FFE372', 'ticket', inner(prizeIcon('voucher'), 34, 88, 116) + g(212, 112, 6, `<rect x="-50" width="100" height="54" rx="14" fill="#16130B"/><text y="39" text-anchor="middle" font-size="36" font-weight="700" fill="#fff">D-1</text>`)],
  ['앱테크', '#BDE5CD', 'walk', coin(66, 140, 32) + coin(118, 112, 21) + check(236, 128, 30)],
  ['무지출 기록', '#BFD8FA', 'zero', g(76, 94, 0, `<rect width="150" height="118" rx="14" fill="#fff"/><path d="M0 34V14A14 14 0 0 1 14 0h122a14 14 0 0 1 14 14v20z" fill="#0B2E73"/><path d="M40-7v18M110-7v18" stroke="#5B6B86" stroke-width="8" stroke-linecap="round"/>${days}`)],
  ['밥집 지도', '#FFCBAA', 'go', `<path d="M0 214q70-22 96 40t-30 170H0z" fill="#BFE3C8"/><path d="M300 250q-60 10-62 70t30 104h32z" fill="#B5DDF5"/><path d="M-10 196q90 34 170 0t150-10M34-10q0 60 36 130t34 146-10 170M270-10q-6 60-30 120t-20 160 30 170M-10 340q150-40 320 0" fill="none" stroke="#fff" stroke-width="15"/>` + pin(56, 238, .8, '#0B6B66') + pin(262, 246, .8, '#1D63D8') + g(150, 98, 0, `<path d="M-62 0h124a16 16 0 0 1 16 16v28a16 16 0 0 1-16 16H13L0 77l-13-17h-49a16 16 0 0 1-16-16V16A16 16 0 0 1-62 0z" fill="#B33B00"/><text y="42" text-anchor="middle" font-size="35" font-weight="700" fill="#fff" letter-spacing="-1">6,000원</text>`)],
];
const cell = ([t, c, pose, prop], i) => `<section style="left:${i * 300}px;background:${c}"><b>${t}</b><svg class="p" viewBox="0 0 300 424" width="300" height="424">${prop}</svg><div>${onColor(mascot(pose, 236, '', i % 2 ? 'f' : 'm'))}</div></section>`;
writeFileSync(join(OUT, 'og.png'), await shot(`${FONT}<style>body{background:#fff;position:relative;overflow:hidden;font-family:Pretendard;color:#16130B;text-align:center}section{position:absolute;top:0;width:300px;height:424px;overflow:hidden}section b{position:absolute;left:0;right:0;top:30px;font-size:42px;line-height:1;font-weight:700;letter-spacing:-.03em}.p{position:absolute;left:0;top:0;font-family:Pretendard}section div{position:absolute;left:32px;bottom:10px;height:227px}h1{position:absolute;left:0;right:0;top:454px;margin:0;font-size:63px;line-height:1;font-weight:700;letter-spacing:-.035em}p{position:absolute;left:0;right:0;top:542px;margin:0;font-size:40px;line-height:1.1;font-weight:500;letter-spacing:-.02em;color:#45423A}p b{font-weight:700;color:#16130B}</style>
  ${SCENE.map(cell).join('')}<h1>알뜰한 하루에 필요한 것들</h1><p>생활비를 챙기는 습관, <b>짠픽</b></p>`, 1200, 630));
await b.close();
// 카카오톡과 휴대폰은 그림을 주소로 기억한다. 그림이 바뀌면 주소의 v 값도 바꾼다
if (!process.argv[2]) for (const n of ['index.html', 'manifest.webmanifest']) { const f = join(OUT, n); writeFileSync(f, readFileSync(f, 'utf8').replace(/((?:og|icon-[\w-]+)\.png)(\?v=\w+)?/g, (_, p) => `${p}?v=${createHash('sha256').update(readFileSync(join(OUT, p))).digest('hex').slice(0, 8)}`)); }
