// Where the Cloudflare Worker API lives (LINE binding, monitors, AI indicator builder). Market screening runs in the
// browser from /data/*.json.gz and does not use it. Override per environment by editing this file.
window.WATCH365_API = 'https://watch365-api.raywu918daytrade.workers.dev';
// Where the market data files come from (daily.json.gz, universe.json, latest.json). Empty = this site's own /data/
// (built by scripts/build-data.mjs in the GitHub Pages workflow). The Cloudflare build (scripts/build-site.mjs) writes
// its own config.js pointing at the HF folder the k3s job publishes: .../resolve/main/db/watch365/web/
window.WATCH365_DATA = '';
