// CLI: npm run crawl
import { runCrawl } from './crawl.js';
await loadEnv();
const { results } = await runCrawl();
const failed = results.filter(r => r.error);
process.exit(failed.length && failed.length === results.filter(r => !r.skipped).length ? 1 : 0);

async function loadEnv() {
  const { readFile } = await import('node:fs/promises');
  try {
    const txt = await readFile(new URL('../../.env', import.meta.url), 'utf8');
    for (const line of txt.split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  } catch {}
}
