// Writes the data files the browser engine reads into public/data/ (same-origin copy, used by the GitHub Pages build
// in .github/workflows/site.yml and for local development): daily.json.gz, universe.json, latest.json.
// The content comes from jobs/webData.mjs; the k3s CronJob (jobs/publish-data.mjs) publishes the same files to HF.
// Reads the public HF dataset; HF_TOKEN is optional.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { buildWebData, latestFile } from '../jobs/webData.mjs';

const OUT = new URL('../public/data/', import.meta.url).pathname;
const { files, latest } = await buildWebData();
await mkdir(OUT, { recursive:true });
for (const [name, body] of files) await writeFile(join(OUT, name), body);
await writeFile(join(OUT, 'latest.json'), latestFile(latest));
