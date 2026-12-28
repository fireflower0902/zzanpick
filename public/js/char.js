// 마스코트: 짠이(남)와 솔이(여). 맛소금 봉지를 우비처럼 뒤집어쓰고 다니는 두 사람. 가입할 때 고른 쪽이 앱 전체에 나온다
// 주인공을 바꾸려면 이 파일만 고치면 된다: 다른 파일은 mascot(자세, 크기), mascotFace(표정, 크기)와 WHO만 쓴다 (탭 아이콘과 공유 그림은 scripts/brand.mjs, icon.svg 는 tools/icon.mjs 로 다시 만든다)
export const WHO = { m: ['짠이', '남자'], f: ['솔이', '여자'] };
let who = 'm';
/** 화면에 나올 캐릭터 정하기. 모르는 값이면 짠이 */
export const setWho = w => { who = Object.hasOwn(WHO, w) ? w : 'm'; };
export const getWho = () => who;
// 검은 외곽선 없이 색 면으로만. 표정과 글자만 진한 색. 봉지는 흰 바탕에서 옅은 회청색, 색 바탕에서는 --bag 으로 흰색
const K = '#35261F', W = '#fff', SK = '#FFCFA8', R = '#DD4334', JN = '#4A5D8F', BG = 'var(--bag,#E2EBF4)', BS = 'var(--bag2,#C3D3E3)';
const L = (w = 5) => `stroke="${K}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"`;
const limb = (d, c = SK, w = 11) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w + 5}" stroke-linecap="round" stroke-linejoin="round"/>`;
const hand = (x, y) => `<circle cx="${x}" cy="${y}" r="10.5" fill="${SK}"/>`;
const shoe = (x, y, f = 1, r = 0) => `<g transform="translate(${x} ${y}) rotate(${r}) scale(${f} 1)"><path d="M-12 9q-2-18 10-18 5 0 8 5 15 1 17 13z" fill="${R}"/><path d="M-12.500 6.500h35.600l.4 4.500h-36z" fill="#A82A1E"/></g>`;
const T = (x, y, s, t, c = K) => `<text x="${x}" y="${y}" text-anchor="middle" font-family="Pretendard Variable,Pretendard,Apple SD Gothic Neo,sans-serif" font-weight="900" font-size="${s}" fill="${c}" letter-spacing="-.5">${t}</text>`;
const eyes = (x, y, g) => `<circle cx="${x - g}" cy="${y}" r="4.4" fill="${K}"/><circle cx="${x + g}" cy="${y}" r="4.4" fill="${K}"/>`, X = 100, Y = 103, G = 16;
const FACE = {
  go: `<path d="M75 90l13 4M125 90l-13 4" ${L(4.4)}/>${eyes(X, Y, G)}<path d="M92 117q8 7 17-1" fill="none" ${L(4.2)}/>`,
  happy: `<path d="M77 105q7-10 14 0M109 105q7-10 14 0" fill="none" ${L(4.6)}/><path d="M89 113h22q-1 13-11 13t-11-13z" fill="${R}" ${L(3.8)}/>`,
  sad: `<path d="M77 94l11-5M123 94l-11-5" ${L(4.2)}/>${eyes(X, Y, G)}<path d="M92 121q8-8 16 0" fill="none" ${L(4.2)}/>`,
  nag: `<path d="M74 91l14 7M126 91l-14 7" ${L(4.6)}/><path d="M78 104h12M110 104h12" ${L(4.8)}/><path d="M89 118q11-6 22 0 0 8-11 8t-11-8z" fill="${K}" ${L(3)}/>`,
  sleep: `<path d="M77 103q7 6 14 0M109 103q7 6 14 0" fill="none" ${L(4.6)}/><ellipse cx="100" cy="118" rx="5" ry="4" fill="${K}"/>`,
  yum: `<path d="M77 104q7-9 14 0M109 104q7-9 14 0" fill="none" ${L(4.6)}/><path d="M90 114q10 9 20 0" fill="none" ${L(4.4)}/>`,
};
const cheek = '<ellipse cx="75" cy="114" rx="6" ry="4" fill="#FF9E8A" opacity=".75"/><ellipse cx="125" cy="114" rx="6" ry="4" fill="#FF9E8A" opacity=".75"/>';
const pin = `<g transform="translate(134 38) rotate(10)"><path d="M-10-21h8l2 9 2-9h8l-3 25 3 15H2L0 10l-2 9h-8l3-15z" fill="#FF7A4D"/><path d="M-7.500-1.500h15v5h-15z" fill="#C94A20"/></g>`;
// 봉지: 파란 톱니 윗단, 얼굴 구멍, 노란 띠
const BAG = 'M50 60q-16 50-10 112 2 8 11 9 48 7 98 0 9-1 11-9 6-62-10-112z', TOP = 'M49 60l2-24 10 6 10-7 10 7 10-7 9 7 10-7 10 7 10-7 9 7 10-6 2 24q-51 9-102 0z';
const HB = '#3B2B25', HG = '#7A4934', HG2 = '#5C3424';
const hole = `<path d="M57 97q0-36 43-36t43 36q0 38-43 38T57 97z" fill="${BS}"/><path d="M62 97q0-31 38-31t38 31q0 33-38 33T62 97z" fill="${SK}"/>`;
// 솔이: 둥근 앞머리와 옆머리, 봉지 밖으로 내놓은 땋은 머리 두 갈래, 속눈썹
const braid = f => `<g transform="translate(${f > 0 ? 0 : 200} 0) scale(${f} 1)"><path d="M66 114q-12 0-14 10 0 9 9 10 9-3 9-12z" fill="${HG}"/><path d="M61 128q-11 0-12 9 1 8 9 8 8-2 8-10z" fill="${HG2}"/><path d="M57 141q-10 0-10 8 1 7 8 7t8-8z" fill="${HG}"/><path d="M55 158q-9 4-7 15 9 0 12-14z" fill="${HG2}"/><rect x="48" y="153" width="14" height="6.500" rx="3" fill="#FF8FA3" transform="rotate(8 55 156)"/></g>`;
const HEAD = {
  m: `${hole}<path d="M63 89q4-23 37-23t37 23q-11 1-17-9-6 9-17 7-7 5-15-3-8 8-25 5z" fill="${HB}"/>`,
  f: `${hole}<path d="M62 100q-2-34 38-34t38 34q0 11-5 19-6-7-5-26-28-3-29-16-3 13-27 16 1 19-5 26-5-8-5-19z" fill="${HG}"/><path d="M99 77q9-5 9-10 24 3 29 24-6 4-9 2-27-3-29-16z" fill="${HG2}" opacity=".45"/>`,
};
// 솔이 표정: 눈은 둥글고 크게, 눈썹과 입은 가늘고 작게 그려 순한 인상으로
const l = (w, c = K) => `fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"`;
const eye2 = [84, 116].map(x => `<ellipse cx="${x}" cy="104" rx="5" ry="5.800" fill="${K}"/><circle cx="${x + 1.7}" cy="101.600" r="1.900" fill="#fff"/>`).join('') + `<path d="M78.500 100.500l-3-2M121.500 100.500l3-2" ${l(2.6)}/>`;
const brow2 = d => `<path d="${d}" ${l(2.8, HG2)}/>`, shut = d => `<path d="${d}" ${l(3.8)}/>`, smile = '<path d="M94 115.500q6 5 12 0" ' + l(3.4) + '/>';
const FACE2 = {
  go: brow2('M79 92q4-3 9-1.500M121 92q-4-3-9-1.500') + eye2 + smile,
  happy: shut('M77 105q7-9 14 0M109 105q7-9 14 0') + `<path d="M92 113.500q8 2.500 16 0-.5 10-8 10t-8-10z" fill="#E8604F" ${L(2.8)}/>`,
  sad: brow2('M78 94q5-1 9-4.500M122 94q-5-1-9-4.500') + eye2 + `<path d="M95 119q5-4.500 10 0" ${l(3.4)}/>`,
  nag: brow2('M78 90.500q5 0 9 3M122 90.500q-5 0-9 3') + eye2 + `<path d="M94.500 118q2.800-3.500 5.500 0 2.800-3.500 5.500 0" ${l(3.2)}/>`,
  sleep: shut('M77 103q7 6 14 0M109 103q7 6 14 0') + `<ellipse cx="100" cy="117" rx="3.600" ry="3" fill="${K}"/>`,
  yum: shut('M77 104q7-8 14 0M109 104q7-8 14 0') + `<path d="M92 114.500q8 7 16 0" ${l(3.6)}/>`,
};
const cheek2 = '<ellipse cx="75" cy="114.500" rx="7" ry="4.800" fill="#FF9AA0" opacity=".7"/><ellipse cx="125" cy="114.500" rx="7" ry="4.800" fill="#FF9AA0" opacity=".7"/>';
const face = f => who === 'f' ? cheek2 + (FACE2[f] || FACE2.go) : cheek + (FACE[f] || FACE.go);
// 봉지 옷감: 맛소금 봉지에서 떠오르는 색(흰 면, 남색, 노란 주황)만 빌리고 실제 상품의 상표·그림·배치는 쓰지 않는다
const NV = '#1F3C78', OR = '#F7A21B';
const band = `<path d="M41 144q59 9 118 0 1 15-1 28-1 8-9 9-50 7-98 0-9-1-11-9-1-13 1-28z" fill="${OR}" stroke="${OR}" stroke-width="4" stroke-linejoin="round"/><path d="M39.300 142.500q60.700 9.500 121.400 0l.5 7.500q-61 9.500-122.400 0z" fill="${NV}"/><path d="M139 154.500l22-3.300q0 13-2 21-1 9-10 10l-14 1.500q4-15 4-29.200z" fill="#A85A00" opacity=".2"/>${T(100, 176.500, 22.500, '맛소금', '#fff')}`;
const suit = f => `<path d="${BAG}" fill="${BG}" stroke="${BG}" stroke-width="4" stroke-linejoin="round"/><path d="M151 62q17 52 11 108-2 10-11 11l-17 2q14-62 4-120z" fill="${BS}"/><path d="${TOP}" fill="${NV}" stroke="${NV}" stroke-width="4" stroke-linejoin="round"/><path d="M139 42l10-6 3 26-15 2z" fill="#0B2E73" opacity=".28"/><path d="M53 53q47 7 94 0" fill="none" stroke="${W}" stroke-width="3" stroke-linecap="round"/>
${HEAD[who]}${face(f)}${band}${who === 'f' ? braid(1) + braid(-1) : ''}${pin}`;
const leg = d => limb(d, JN, 14), stand = leg('M82 180v12') + leg('M118 180v12') + shoe(80, 204, -1) + shoe(120, 204);
const receipt = (x, y, r) => `<g transform="translate(${x} ${y}) rotate(${r})"><path d="M0 0h32v44l-5-4-6 4-5-4-5 4-6-4-5 4z" fill="#F7F9FC"/><path d="M24 0h8v44l-5-4-3 2z" fill="#B9C6D3" opacity=".55"/><path d="M7 11h18M7 19h18M7 27h11" stroke="#7E8894" stroke-width="3" stroke-linecap="round"/></g>`;
const coin = (x, y) => `<circle cx="${x}" cy="${y}" r="14.500" fill="#F0A800"/><circle cx="${x - 1}" cy="${y - 1}" r="11.500" fill="#FFD84A"/>${T(x - 1, y + 4.500, 15, '₩', '#8A5600')}`, spark = d => `<path d="${d}" ${L(4)} fill="none"/>`;
const POSE = {
  go: () => `${stand}${suit('go')}${limb('M42 132q-22 2-26-20')}${hand(15, 108)}${limb('M158 134q18 6 20 20')}${receipt(170, 158, 10)}${hand(179, 156)}${coin(14, 82)}`,
  ticket: () => `${stand}${suit('happy')}${limb('M42 136q-20 6-20 24')}${hand(22, 162)}${limb('M158 130q22-4 22-30')}${hand(181, 96)}<g transform="translate(147 54) rotate(12)"><path d="M0 0h54v11a6 6 0 0 0 0 12v11H0V23a6 6 0 0 0 0-12z" fill="#F2685A"/><path d="M36 0h18v11a6 6 0 0 0 0 12v11H36z" fill="#7A0F06" opacity=".18"/><path d="M36 5v26" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-dasharray=".1 6"/><path d="M9 13h16M9 22h10" stroke="#fff" stroke-width="3.6" stroke-linecap="round"/></g>`,
  walk: () => `${leg('M82 178q-3 12-16 16')}${leg('M118 178q5 10 20 12')}${shoe(60, 202, -1, 6)}${shoe(144, 196, 1, -10)}${suit('go')}${limb('M42 130q-20-2-24-18')}${hand(17, 108)}${limb('M157 138q10 12-10 20')}<g transform="translate(116 132) rotate(-12)"><rect width="28" height="44" rx="6" fill="${K}"/><rect x="4.5" y="6" width="19" height="29" rx="1.5" fill="#4CC38A"/><path d="M8.5 20l4.5 5 7-9" stroke="#fff" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round" fill="none"/></g>${hand(146, 160)}${spark('M4 142h16M0 158h20M8 174h14')}`,
  zero: () => `${stand}${suit('go')}${limb('M43 136q-14 26 14 34')}${limb('M157 136q14 26-14 34')}<g transform="translate(58 140)"><path d="M6 14q34-20 74 0 10 8 8 22-2 14-14 18l-2 8H58l-2-6H34l-2 6H18l-2-8Q2 48 0 34q-1-12 6-20z" fill="#FF8FB1"/><path d="M80 14q10 8 8 22-2 14-14 18l-2 8H58l-2-6h-6q26-10 24-46z" fill="#A01448" opacity=".18"/><path d="M34 13h16" stroke="#A83A60" stroke-width="5" stroke-linecap="round"/><circle cx="22" cy="28" r="3.6" fill="${K}"/><ellipse cx="6" cy="35" rx="7" ry="8" fill="#FFC4D4"/><circle cx="4" cy="35" r="1.700" fill="#C95A80"/><circle cx="9" cy="35" r="1.700" fill="#C95A80"/></g>${hand(58, 172)}${hand(146, 172)}`,
  eat: () => `${suit('yum')}${limb('M43 134q-16 14 2 30')}${limb('M158 130q24-8 16-34')}<path d="M176 90q-10-16 1-27t14 4-8 23z" fill="#AEBBC8"/><path d="M182 66q6-4 8 2 0 6-5 12-6-5-3-14z" fill="#D5DEE7"/>${hand(174, 96)}<ellipse cx="100" cy="160" rx="49" ry="14" fill="#2F78B0"/><path d="M66 158q6-14 20-10 10-10 24-1 14-4 20 11-32 9-64 0z" fill="#FFF7DC"/><path d="M52 161q4 36 30 40h36q26-4 30-40-18 12-48 12t-48-12z" fill="#4DA3E0"/><path d="M148 161q-4 36-30 40h-14q26-6 30-33 8-3 14-7z" fill="#0C3A60" opacity=".2"/><path d="M62 180q38 13 76 0" fill="none" stroke="${W}" stroke-width="5" stroke-linecap="round"/>${hand(47, 164)}`,
  nag: () => `${stand}${suit('nag')}${limb('M42 134q-22 8-4 26')}${hand(40, 160)}${limb('M158 132q22-4 22-30')}<path d="M181 100V75" stroke="${SK}" stroke-width="9.500" stroke-linecap="round"/>${hand(181, 100)}<path d="M181 94v-6" stroke="${SK}" stroke-width="6"/>`,
  win: () => `${leg('M82 178q-4 12-18 14')}${leg('M118 178q4 12 18 14')}${shoe(58, 198, -1, 10)}${shoe(142, 198, 1, -10)}${limb('M44 128q-26-8-24-42')}${limb('M156 128q26-8 24-42')}${suit('happy')}${hand(20, 80)}${hand(180, 80)}${coin(20, 50)}${coin(180, 50)}${spark('M4 66l6 4M42 26l5 7M196 66l-6 4M160 26l-5 7')}`,
  empty: () => `<g transform="translate(0 6)">${leg('M80 178q-10 12-28 12')}${leg('M120 178q10 12 28 12')}${shoe(42, 194, -1)}${shoe(158, 194)}${suit('sad')}${limb('M43 134q-18 8-16 28')}${hand(27, 164)}${limb('M157 134q18 6 18 22')}<g transform="translate(152 150) rotate(-6)"><path d="M0 4h40v28H0z" fill="#B4793F"/><path d="M0 4h40v9H0z" fill="#8A5626"/><circle cx="31" cy="21" r="3" fill="#FFD800"/></g>${hand(176, 158)}<path d="M184 132q7-10 13-4M188 132q-8-8-13 0" fill="none" ${L(3.6)}/></g>`,
};
const as = (w, fn) => { const old = who; if (w) setWho(w); try { return fn(); } finally { who = old; } }; // 그림 한 장만 다른 사람으로
/** 온몸 한 컷. pose: go ticket walk zero eat nag win empty */
export const mascot = (pose = 'go', size = 120, label = '', w) => as(w, () => `<svg class="sg sg-${pose}" viewBox="-6 14 212 204" width="${size}" height="${Math.round(size * .96)}" ${label ? `role="img" aria-label="${label}"` : 'aria-hidden="true"'}>${(POSE[pose] || POSE.go)()}</svg>`);
/** 얼굴만: 달력 도장·프로필·로고. face: go happy sad nag sleep yum. 작은 크기에서도 보이게 얼굴 구멍을 키우고 띠를 뺀다 */
export const mascotFace = (f = 'go', size = 40, w) => as(w, () => `<svg class="sgf" viewBox="38 26 124 124" width="${size}" height="${size}" aria-hidden="true"><path d="M50 60q-9 40-8 72 1 13 13 14 45 5 90 0 12-1 13-14 1-32-8-72z" fill="${BG}" stroke="${BG}" stroke-width="5" stroke-linejoin="round"/><path d="M148 58q12 44 9 76-1 11-12 12l-14 1q14-44 4-88z" fill="${BS}"/><path d="${TOP}" fill="${NV}" stroke="${NV}" stroke-width="5" stroke-linejoin="round"/><path d="M139 42l10-6 3 26-15 2z" fill="#0B2E73" opacity=".28"/><g transform="translate(100 100) scale(1.12) translate(-100 -98)">${HEAD[who]}${face(f)}</g></svg>`);

/** 스타일시트가 닿지 않는 그림 파일용: 봉지 색을 흰색으로 굳힌다 */
export const onColor = svg => svg.replaceAll(BG, '#fff').replaceAll(BS, '#D5E2EE');
