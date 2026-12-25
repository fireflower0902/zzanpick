// 앱 아이콘 만들기: node tools/icon.mjs (주인공을 바꾼 뒤 다시 돌린다)
import { writeFileSync } from 'node:fs'; import { mascotFace, onColor } from '../public/js/char.js';
const face = onColor(mascotFace('happy', 48)).replace('<svg ', '<svg x="8" y="8" ').replace(/class="\w+" /, '').replace(' aria-hidden="true"', '');
writeFileSync(new URL('../public/icon.svg', import.meta.url), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#CDE7FA"/>${face}</svg>`);
