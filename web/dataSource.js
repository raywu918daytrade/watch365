// Where the browser gets the market data files (daily.json.gz, universe.json, latest.json) and how it keeps them.
// Base URL: window.WATCH365_DATA (public/config.js). Empty = this site's own /data/ (the GitHub Pages build); on
// Cloudflare it is the HF dataset folder the k3s job writes (jobs/publish-data.mjs):
//   https://huggingface.co/datasets/raywu918daytrade/daytrade/resolve/main/db/watch365/web/
// latest.json is the version pointer: it is fetched fresh every time (HF answers resolve/main with a redirect to the
// current commit, never a cached copy), and a data file is downloaded again only when its sha256 there changed;
// otherwise it comes from this browser's Cache Storage. Without latest.json (older build) the file is fetched as before.
const CACHE_NAME = 'w365-data-v1';
// No Referer on these requests: Hugging Face's CDN answers 404 (without CORS headers) to any request whose Referer is
// a *.workers.dev address (checked 2026-11-24; other hosts and requests without a Referer are fine).
const FETCH = { cache:'no-cache', referrerPolicy:'no-referrer' };

export function dataBaseUrl(configured, relativeTo) {
  const base = String(configured || '').trim();
  return new URL(base ? base.replace(/\/*$/, '/') : '../data/', relativeTo).href;
}

const latestByBase = new Map();
export function latestInfo(base) {
  if (!latestByBase.has(base)) latestByBase.set(base, (async () => {
    try {
      const response = await fetch(new URL('latest.json', base), FETCH);
      const latest = response.ok ? await response.json() : null;
      return latest?.files ? latest : null;
    } catch { return null; }
  })());
  return latestByBase.get(base);
}

// A Response for one data file (body as published: daily.json.gz is still gzip).
export async function dataFile(base, name) {
  const url = new URL(name, base).href;
  const fresh = async () => { const response = await fetch(url, FETCH); if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`); return response; };
  const version = (await latestInfo(base))?.files?.[name]?.sha256;
  if (!version || typeof caches === 'undefined') return fresh();
  let cache = null;
  try { cache = await caches.open(CACHE_NAME); } catch { return fresh(); }
  const key = `${url}?v=${version}`;   // cache key only, never requested
  const hit = await cache.match(key).catch(() => null);
  if (hit) return hit;
  const response = await fresh();
  try {
    await cache.put(key, response.clone());
    for (const request of await cache.keys()) if (request.url.startsWith(`${url}?v=`) && request.url !== key) await cache.delete(request);
  } catch {}
  return response;
}
