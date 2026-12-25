// 이름 검색: 띄어쓰기·줄임말·초성을 이해한다. "스벅"으로 찾으면 "스타벅스"도, "ㅅㅌㅂㅅ"도 나온다.
// 한 줄 = 같은 뜻으로 볼 말. 맨 앞이 대표 말
const SAME = [
  ['스타벅스', '스벅'], ['투썸플레이스', '투썸'], ['메가커피', '메가mgc', '메가엠지씨'], ['네이버페이', '네페', '네이버포인트'], ['카카오페이', '카페이'], ['배달의민족', '배민'],
  ['올리브영', '올영'], ['문화상품권', '문상', '컬쳐랜드'], ['배스킨라빈스', '베라', '배라'], ['인스타그램', '인스타'], ['유튜브', '유튭'], ['기프티콘', '모바일쿠폰', '모바일교환권', '교환권', '모바일상품권'],
  ['세븐일레븐', '세븐'], ['맥도날드', '맥날'], ['롯데리아', '롯리'], ['파리바게뜨', '파바', '파리바게트'], ['아이스아메리카노', '아아'], ['에어팟', 'airpods'],
];
// 넓은 말 → 거기에 드는 것 (반대로는 넓히지 않는다: '스타벅스'를 찾는데 '이디야'가 나오면 안 된다)
const WIDE = {
  커피: ['아메리카노', '카페라떼', '스타벅스', '투썸', '메가커피', '메가mgc', '이디야', '컴포즈', '빽다방', '할리스'], 편의점: ['cu', 'gs25', '세븐일레븐', '이마트24'],
  치킨: ['bbq', 'bhc', '교촌', '굽네', '푸라닭', '처갓집'], 영화: ['cgv', '메가박스', '롯데시네마', '관람권'], 상품권: ['상품권', '문상'], 책: ['도서', '예스24', '교보문고', '알라딘'],
  아이스크림: ['배스킨라빈스', '하겐다즈', '빙수'], 포인트: ['네이버페이', '카카오페이', '적립금', '토스포인트'],
};
const flat = s => String(s || '').toLowerCase().replace(/[^0-9a-z가-힣ㄱ-ㅎ]/g, '');
const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const initials = s => [...s].map(c => { const n = c.charCodeAt(0) - 0xac00; return n >= 0 && n < 11172 ? CHO[Math.floor(n / 588)] : c; }).join('');

function variants(w) {
  const same = SAME.find(g => g.includes(w)); const all = new Set([w, ...(same || [])]);
  for (const x of WIDE[w] || []) { all.add(x); for (const y of SAME.find(g => g.includes(x)) || []) all.add(y); }
  return [...all];
}
/** 찾을 말을 받아, 글자를 넣으면 맞는지 알려 주는 함수를 만든다. 띄어 쓴 말은 모두 들어 있어야 한다 */
export function matcher(q) {
  const words = String(q || '').toLowerCase().split(/\s+/).map(flat).filter(Boolean); if (!words.length) return () => true;
  const tests = words.map(w => {
    if (/^[ㄱ-ㅎ]{2,}$/.test(w)) return h => initials(h.flat).includes(w);
    const vs = variants(w); const short = vs.filter(v => /^[a-z0-9]{1,3}$/.test(v)).map(v => new RegExp(`(^|[^a-z0-9])${v}([^a-z0-9]|$)`)); const long = vs.filter(v => !/^[a-z0-9]{1,3}$/.test(v)); // 'CU'가 'focus'에 걸리지 않게
    return h => long.some(v => h.flat.includes(v)) || short.some(re => re.test(h.raw));
  });
  return text => { const h = { raw: String(text || '').toLowerCase(), flat: flat(text) }; return tests.every(t => t(h)); };
}
