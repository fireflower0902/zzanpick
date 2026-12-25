// 서버가 등록한 처리 함수를 잡아 두고, worker.js 가 요청을 넣어 준다
export const createServer = fn => ({ listen() { globalThis.__handle = fn; } });
