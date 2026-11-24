// Builds the data files the browser engine reads, from the HF dataset (public, no token needed):
//   daily.json.gz  D1 bars of the system universe (last `months` months), one row per stock aligned to `dates`
//   universe.json  universe (symbol, name, group), ticker master (symbol → [name, market])
//   latest.json    version pointer: what the two files contain and their sha256. The browser reads this small file
//                  first (never cached) and only downloads a data file again when its sha256 changed.
// Used by scripts/build-data.mjs (writes public/data/ for the GitHub Pages build) and jobs/publish-data.mjs (k3s
// CronJob, commits the three files to HF). The content is deterministic for the same HF inputs: `version` is a hash
// of the data without timestamps, so a rebuild with nothing new can be recognised and skipped.
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { listHfD1Months, readD1Rows } from '../src/history.js';
import { readHfAssetVersion, readHfSystemUniverse, readHfTickerMaster } from '../src/hfAdapter.js';

export const WEB_DATA_SCHEMA = 'watch365-web/1';
const sha256 = (value) => createHash('sha256').update(value).digest('hex');

export async function buildWebData({ months:monthCount = Number(process.env.DATA_MONTHS || 20), log = console.log, now = new Date() } = {}) {
  const version = await readHfAssetVersion('db/tickers/tick_universe.parquet');
  const universe = await readHfSystemUniverse({ version });
  const master = await readHfTickerMaster();
  const symbols = new Set(universe.items.map((item) => item.symbol));
  const months = (await listHfD1Months()).slice(-monthCount);
  const rows = [];
  for (const file of months) { rows.push(...await readD1Rows(file.path, { maxAgeSeconds:0, symbols })); log(`d1 ${file.month}: ${rows.length} rows so far`); }

  const dates = [...new Set(rows.map((row) => row.date))].sort();
  const slot = new Map(dates.map((date, index) => [date, index]));
  const series = {};
  for (const row of rows) {
    const list = series[row.symbol] ??= Array(dates.length).fill(null);
    list[slot.get(row.date)] = [row.open, row.high, row.low, row.close, row.volume];
  }
  const sorted = Object.fromEntries(Object.keys(series).sort().map((symbol) => [symbol, series[symbol]]));
  const bars = rows.length, stocks = Object.keys(sorted).length;
  if (!stocks || bars / stocks < Math.min(20, months.length * 5)) throw new Error(`daily data looks wrong: ${bars} bars for ${stocks} stocks`);

  const builtAt = now.toISOString();
  const dailyBody = { months:months.map((file) => file.month), dates, series:sorted };
  const universeBody = { universe:{ ...universe, items:universe.items }, master:Object.fromEntries([...master.metadata.values()].map((item) => [item.symbol, [item.name, item.market]])) };
  const contentVersion = sha256(JSON.stringify([dailyBody, universeBody])).slice(0, 16);
  const files = new Map([
    ['daily.json.gz', gzipSync(JSON.stringify({ builtAt, ...dailyBody }), { level:9 })],
    ['universe.json', Buffer.from(JSON.stringify({ builtAt, ...universeBody }))]
  ]);
  const latest = {
    schema:WEB_DATA_SCHEMA, version:contentVersion, builtAt,
    lastDate:dates.at(-1) ?? null, firstDate:dates[0] ?? null, dates:dates.length, stocks, bars,
    months:[months[0]?.month ?? null, months.at(-1)?.month ?? null],
    universe:{ total:universe.total, updatedDate:universe.updatedDate, sourceRevision:universe.sourceRevision },
    files:Object.fromEntries([...files].map(([name, body]) => [name, { bytes:body.length, sha256:sha256(body) }]))
  };
  log(`data: ${stocks} stocks × ${dates.length} dates (${months[0]?.month} … ${months.at(-1)?.month}, last ${latest.lastDate}), universe ${universe.total}, master ${master.metadata.size}, version ${contentVersion}`);
  return { files, latest };
}

export const latestFile = (latest) => Buffer.from(`${JSON.stringify(latest, null, 1)}\n`);
