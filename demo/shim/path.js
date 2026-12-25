export const join = (...a) => a.join('/').replace(/\/+/g, '/'), dirname = p => p.replace(/\/[^/]*$/, ''), extname = p => p.match(/\.[^./]+$/)?.[0] || '', normalize = p => p;
export const sep = '/';
