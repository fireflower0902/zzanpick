export const mkdirSync = () => {};
export const readFileSync = url => { const x = new XMLHttpRequest(); x.open('GET', url, false); x.send(); if (x.status !== 200) throw new Error('파일을 읽지 못했어요: ' + url); return x.responseText; };
