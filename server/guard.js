// Node에 들어 있는 통신 기능(undici)의 버그 막이: 상대 서버가 응답 도중 연결을 끊으면 드물게 ERR_ASSERTION이 나며 프로그램이 통째로 꺼진다.
// 그 요청은 시간 제한으로 끝나므로 기록만 하고 넘어간다. 다른 오류는 숨기지 않고 평소처럼 멈춘다 (2026-12-30 정찰 중 확인)
export const isFetchBug = e => e?.code === 'ERR_ASSERTION' && /node:internal\/deps\/undici/.test(e.stack || '');
let n = 0;
if (typeof process.on === 'function') process.on('uncaughtException', e => {
  if (isFetchBug(e)) { console.error(`[통신] 상대가 응답 도중 끊음 (${++n}번째)`); return; }
  console.error(e); process.exit(1);
});
