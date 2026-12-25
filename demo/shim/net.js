export const isIP = h => /^\d+(\.\d+){3}$/.test(h) ? 4 : h.includes(':') ? 6 : 0;
