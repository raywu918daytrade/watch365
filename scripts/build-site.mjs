// Builds the folder the Cloudflare Worker serves as the site (worker/site/, static assets of worker/wrangler.web.toml):
// the browser engine bundle (scripts/build-web.mjs) plus a copy of public/ with
//   - config.js written for this deployment: API on the same origin, market data from the HF folder the k3s job
//     publishes (W365_DATA_URL to override)
//   - no data/ (market data is not part of the deploy any more) and no CNAME (GitHub Pages only)
// Run by `wrangler deploy` / `wrangler dev` ([build] command) or by hand: node scripts/build-site.mjs
import { cp, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url)), source = join(root, 'public'), out = join(root, 'worker', 'site');
const DATA_URL = String(process.env.W365_DATA_URL || 'https://huggingface.co/datasets/raywu918daytrade/daytrade/resolve/main/db/watch365/web/').replace(/\/*$/, '/');
const SKIP = new Set(['data', 'CNAME', 'config.js', '.DS_Store']);

process.chdir(root);
await import('./build-web.mjs');
await rm(out, { recursive:true, force:true });
await mkdir(out, { recursive:true });
for (const name of await readdir(source)) if (!SKIP.has(name)) await cp(join(source, name), join(out, name), { recursive:true });
await writeFile(join(out, 'config.js'), `// Written by scripts/build-site.mjs for the Cloudflare Worker that serves this site.
// API: same origin (this Worker). Market data: the HF folder written by the k3s job (jobs/publish-data.mjs).
window.WATCH365_API = location.origin;
window.WATCH365_DATA = ${JSON.stringify(DATA_URL)};
`);
const count = async (dir) => { let total = 0; for (const entry of await readdir(dir, { withFileTypes:true })) total += entry.isDirectory() ? await count(join(dir, entry.name)) : 1; return total; };
console.log(`site: ${await count(out)} files → worker/site/ (data from ${DATA_URL})`);
