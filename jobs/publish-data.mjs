// k3s CronJob (deploy/k3s/): builds the site's data files (jobs/webData.mjs) and commits them to the HF dataset in
// one commit, where the browser reads them (web/dataSource.js) and the 13:01 job can too.
//
//   <W365_DATA_PREFIX>/daily.json.gz, universe.json, latest.json     default prefix db/watch365/web
//
// Evening run: first waits until the post-market download says today's daily bars are complete
// (manifest/postmarket/live/latest.json: trading_date == today and completeness.d1.status == complete, or the whole
// run complete), then until the filter system has written tonight's stock list (db/universe/latest.json, a few
// minutes later). Past the deadline it builds from what HF has and says so in the log and in latest.json.
// Morning run (W365_WAIT_MINUTES=0): no waiting, picks up a stock list changed before the open.
// Nothing is committed when the data is the same as what HF already has.
//
// Env: HF_TOKEN (write; reads need none), HF_REPO_ID (default raywu918daytrade/daytrade),
//   W365_DATA_PREFIX, W365_WAIT_MINUTES (default 0), W365_WAIT_UNIVERSE_MINUTES (default 20), W365_POLL_SECONDS (120),
//   W365_POSTMARKET_MANIFEST, W365_FORCE=1 (commit even if unchanged), DRY_RUN=1 (build, no commit), DATA_MONTHS.
// Exit codes: 0 committed or nothing new; 1 failed. A deadline fallback still exits 0 (the files are usable) and
// prints a line starting with "WARNING".
import { DEFAULT_REPO_ID } from '../src/hfAdapter.js';
import { taipeiDate } from '../src/ruleState.js';
import { buildWebData, latestFile } from './webData.mjs';
import { commitFiles } from './hfCommit.mjs';

const env = process.env;
const REPO = env.HF_REPO_ID || DEFAULT_REPO_ID;
const PREFIX = String(env.W365_DATA_PREFIX || 'db/watch365/web').replace(/^\/+|\/+$/g, '');
const WAIT_MINUTES = Number(env.W365_WAIT_MINUTES || 0), WAIT_UNIVERSE_MINUTES = Number(env.W365_WAIT_UNIVERSE_MINUTES ?? 20);
const POLL_MS = Math.max(5, Number(env.W365_POLL_SECONDS || 120)) * 1000;
const MANIFEST = env.W365_POSTMARKET_MANIFEST || 'manifest/postmarket/live/latest.json';
const DRY = env.DRY_RUN === '1', FORCE = env.W365_FORCE === '1';
// The k3s token can write the whole dataset; this job only ever writes its own folder (or a staging one for tests).
if (!/^(db\/watch365|staging\/watch365)(\/|$)/.test(PREFIX) || PREFIX.split('/').includes('..')) throw new Error(`refusing to write outside db/watch365 or staging/watch365: ${PREFIX}`);

const log = (message) => console.log(`${new Date().toISOString()} [watch365-data] ${message}`);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const resolveUrl = (path) => `https://huggingface.co/datasets/${REPO}/resolve/main/${path}`;
async function readJson(path) {
  const response = await fetch(resolveUrl(path), { cache:'no-store', signal:AbortSignal.timeout(60_000) });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return response.json();
}
const quiet = (task) => task().catch((error) => { log(`read failed (${error.message}), will retry`); return undefined; });

const today = taipeiDate(new Date());
const postmarket = { manifest:MANIFEST, waited:WAIT_MINUTES ? 'timeout' : 'not_waited', tradingDate:null, status:null, d1:null };
const universeWait = { waited:WAIT_MINUTES && WAIT_UNIVERSE_MINUTES ? 'timeout' : 'not_waited', generatedAt:null, stage:null };

async function waitFor(label, minutes, check) {
  const deadline = Date.now() + minutes * 60_000;
  for (let attempt = 1; ; attempt++) {
    const state = await check();
    if (state.ready) { log(`${label}: ready (${state.text})`); return true; }
    if (Date.now() + POLL_MS > deadline) { log(`WARNING ${label}: not ready after ${minutes} min (${state.text}); building from what HF has now`); return false; }
    if (attempt === 1 || attempt % 5 === 0) log(`${label}: waiting (${state.text})`);
    await sleep(POLL_MS);
  }
}

if (WAIT_MINUTES > 0) {
  const done = await waitFor(`post-market ${today}`, WAIT_MINUTES, async () => {
    const report = await quiet(() => readJson(MANIFEST));
    const d1 = report?.completeness?.d1?.status ?? null;
    Object.assign(postmarket, { tradingDate:report?.trading_date ?? null, status:report?.status ?? null, d1 });
    return { ready:report?.trading_date === today && (report.status === 'complete' || d1 === 'complete'), text:report ? `trading_date ${report.trading_date}, status ${report.status}, d1 ${d1}` : 'no report' };
  });
  if (done) {
    postmarket.waited = 'complete';
    if (WAIT_UNIVERSE_MINUTES > 0 && await waitFor(`stock list (evening of ${today})`, WAIT_UNIVERSE_MINUTES, async () => {
      const pointer = await quiet(() => readJson('db/universe/latest.json'));
      Object.assign(universeWait, { generatedAt:pointer?.generated_at ?? null, stage:pointer?.stage ?? null });
      return { ready:String(pointer?.generated_at || '').slice(0, 10) === today && pointer?.stage === 'evening', text:pointer ? `generated_at ${pointer.generated_at}, stage ${pointer.stage}` : 'no pointer' };
    })) universeWait.waited = 'complete';
  }
}

const { files, latest } = await buildWebData({ log });
Object.assign(latest, { prefix:PREFIX, postmarket, stockList:universeWait });
if (postmarket.waited === 'complete' && latest.lastDate !== today) log(`WARNING post-market says ${today} is complete but the last daily bar is ${latest.lastDate}`);

const current = await readJson(`${PREFIX}/latest.json`).catch((error) => { log(`could not read the published latest.json (${error.message}); publishing`); return null; });
if (current?.version === latest.version && !FORCE) {
  log(`nothing new: HF already has version ${latest.version} (last bar ${current.lastDate}, built ${current.builtAt}); no commit`);
  process.exit(0);
}
if (DRY) { log(`dry run: would commit ${[...files.keys(), 'latest.json'].join(', ')} to ${REPO}/${PREFIX} (version ${latest.version}, last bar ${latest.lastDate})`); process.exit(0); }

const result = await commitFiles({
  repoId:REPO, token:env.HF_TOKEN, log,
  summary:`watch365 web data ${latest.lastDate} (${latest.stocks} stocks)`,
  description:`version ${latest.version}; post-market ${postmarket.waited}; by watch365-data (k3s)`,
  files:[...[...files].map(([name, content]) => ({ path:`${PREFIX}/${name}`, content })), { path:`${PREFIX}/latest.json`, content:latestFile(latest) }]
});
log(`committed ${REPO}/${PREFIX} version ${latest.version} (last bar ${latest.lastDate}, previous ${current?.version ?? 'none'}): ${result.commit}`);
