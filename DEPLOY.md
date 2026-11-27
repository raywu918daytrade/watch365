# watch365 部署

2026-11-24 的狀態。正式站還在 GitHub Pages；搬到 Cloudflare 的新版已經並行上線在測試網址，切換步驟見 [`docs/cloudflare-cutover.md`](docs/cloudflare-cutover.md)。
Railway、TiDB、cron-job.org 都已經不用了。

## 各部分在哪裡

| 部分 | 正式（現在） | 新的（並行中，等切換） |
|---|---|---|
| 網站 `public/` | GitHub Pages，`watch365.just1stock.com`（`.github/workflows/site.yml`） | Cloudflare Worker 的靜態檔（`worker/wrangler.web.toml`），測試網址 https://watch365-web.raywu918daytrade.workers.dev |
| API、LINE webhook `worker/` | Cloudflare Worker `watch365-api`（`worker/wrangler.toml`），資料在 KV `W365` | 同一份程式，和網站同一個 Worker、同網域 |
| 每日資料檔 | `site.yml` 重建網站時產生，放網站的 `/data/` | k3s CronJob `web/watch365-data-evening`、`-morning`（`deploy/k3s/`），寫到 HF `raywu918daytrade/daytrade` 的 `db/watch365/web/` |
| 13:01 檢查 `jobs/daily-close.mjs` | GitHub Actions `daily-close.yml` | 不變 |
| 排程 | k3s 的 `triggers` namespace 用 workflow_dispatch 觸發：13:01 `daily-close.yml`、18:30 與 08:20 `site.yml`（設定在 `oracle.k8s/cluster/apps/triggers/`） | 資料檔由 k3s CronJob 自己跑，不經 GitHub |

篩選、回測都在使用者的瀏覽器裡算（`web/`，打包成 `public/engine/`）。Worker 只負責要保存或保密的東西：監控設定、LINE 綁定與 webhook、AI 建指標、公式庫。

## 資料檔

`jobs/webData.mjs` 從 HF 讀 `db/d1`、`db/info/info.parquet`、`db/tickers/tick_universe.parquet`、`db/tickers/tickers.parquet`（公開資料集，不需要權杖），產生：

- `daily.json.gz`：系統股票範圍最近 20 個月的日 K
- `universe.json`：股票範圍與代號對照
- `latest.json`：版本檔（`version`、`lastDate`、`builtAt`、兩個檔的 `sha256`）

網頁從 `window.WATCH365_DATA`（`public/config.js`）指定的位置讀；空白就是同網域的 `/data/`。Cloudflare 版讀
`https://huggingface.co/datasets/raywu918daytrade/daytrade/resolve/main/db/watch365/web/`。
k3s 那支的排程、手動執行、部署方式見 [`deploy/k3s/README.md`](deploy/k3s/README.md)。

## 部署指令

```bash
npm run web:deploy        # 測試 Worker watch365-web（網站 + API，測試用 KV）
npm run worker:deploy     # 正式 Worker watch365-api（目前只有 API）
npm run cutover:deploy    # 切換步驟 2：把網站 + API 部署成 watch365-api。要 Ray 同意，見 docs/cloudflare-cutover.md
npm run cutover:domain    # 切換步驟 3：同一份程式 + 網域 watch365.just1stock.com（切換後的部署也用這個）。要 Ray 同意
```

GitHub Pages 由 `site.yml` 在 push 到 `main` 或被觸發時部署。

## 金鑰放哪裡（只列名稱）

- Worker `watch365-api`（`wrangler secret put <名稱> --config worker/wrangler.toml`）：`LINE_CHANNEL_SECRET`、`LINE_CHANNEL_ACCESS_TOKEN`、`FORMULA_TOKEN_SECRET`、`ADMIN_TOKEN`、AI 金鑰（供應商與模型用 `INDICATOR_AGENT_PROVIDER`、`INDICATOR_AGENT_MODEL`）。
- 測試 Worker `watch365-web`：只有 `FORMULA_TOKEN_SECRET`（測試值），所以測試網址沒有 LINE、13:01 檢查、AI 建指標。
- GitHub repo：Secrets `ADMIN_TOKEN`、`LINE_CHANNEL_SECRET`、`LINE_CHANNEL_ACCESS_TOKEN`、`HF_TOKEN`（選用，讀 HF 不需要）；Variables `W365_API`、`W365_DATA_URL`（選用，13:01 檢查的資料檔位置）。
- k3s：Secret `web/watch365-hf`（HF 寫入權杖，`deploy/k3s/secrets.sh` 從 `oracle.k8s/hf-k3s.env` 建）。
- LINE Developers 的 Webhook URL：`https://watch365-api.raywu918daytrade.workers.dev/api/line/webhook`。
- DNS：just1stock.com 在 Cloudflare；`watch365` 目前是指向 `raywu918daytrade.github.io` 的 CNAME。

## 本機開發

```bash
npm run build:css && npm run build:web && npm run build:data   # build:data 讀 HF，產生 public/data/
npm run web:dev                                                 # http://localhost:8787 ：網站 + API（本機模擬的 KV），資料讀 HF
```

`npm run web:dev` 讀 `worker/.dev.vars`（至少放 `FORMULA_TOKEN_SECRET=<32 字元以上>`）。
只開 API：`npm run worker:dev`，再用任何靜態伺服器開 `public/`，並把 `public/config.js` 的 `WATCH365_API` 暫時改成 `http://localhost:8787`。

## 還沒做、不能用的

- 舊 Railway Volume 上的監控與綁定資料沒有搬過來；使用者要重新建立監控、重新綁 LINE。
- `admin.html` 後台還是舊伺服器的 API，新架構下不能用。
- 一分 K 盤中監控是第二階段（即將推出）。
- `src/server.js`、`src/db.js`、`src/backup.js` 是搬離 Railway 前的單機伺服器，現在只用來在本機跑舊流程與測試，不是正式環境。
