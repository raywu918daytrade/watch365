# watch365 搬到 Cloudflare：切換步驟與退回方式

2026-11-24 準備完成，**還沒切換**。正式站（`watch365.just1stock.com`）、正式 Worker（`watch365-api`）、KV、LINE webhook、GitHub Pages 都沒動。

## 現在的狀態

| 部分 | 正式（沒動） | 新的（已上線、並行中） |
|---|---|---|
| 網站 | GitHub Pages，`watch365.just1stock.com` | 測試 Worker `watch365-web`：https://watch365-web.raywu918daytrade.workers.dev |
| API、LINE webhook | Worker `watch365-api`，KV `W365` | 同一個測試 Worker（同網域 `/api/*`），**另一個測試用 KV**（`watch365-api-W365_TEST`），沒有 LINE、沒有 AI 金鑰 |
| 每日資料檔 | `site.yml` 每天 18:30、08:20 重建整個網站，資料在網站的 `/data/` | k3s CronJob `web/watch365-data-evening`（17:10，等盤後下載完成）、`-morning`（07:45）寫到 HF `db/watch365/web/` |
| 13:01 檢查 | `daily-close.yml` 讀網站的 `/data/` | 不變；資料來源可用 repo 變數 `W365_DATA_URL` 改成 HF |

測試 Worker 用另一個 KV 的原因：如果共用正式 KV，在測試網址建立的監控會被 13:01 的正式檢查當成真的監控，AI 公式庫與指標需求也會寫進正式資料。

## 切換的做法（建議）

把「網站 + API」這一份程式部署成**原本的** `watch365-api`，再把網域從 GitHub Pages 換到這個 Worker。
這樣 KV 裡的監控與 LINE 綁定、Worker 的金鑰、LINE webhook 網址、GitHub 的 `W365_API` 都不用動。

每一步都要 Ray 同意才做；步驟 2、3 不要在交易日 08:30–13:45 做。

### 步驟 0：推送程式（Ray 同意推送後）

把分支 `claude/cloudflare-site-8c57a9` 合併進 `main`。影響：
- `site.yml` 會重建 GitHub Pages：行為和現在一樣（資料仍讀同網域 `/data/`），多了首頁熱門策略「計算今天符合幾檔…」卡住的修正。
- 兩個 workflow 讀 HF 不再需要權杖（資料集是公開的；`HF_TOKEN` 失效也會自動改成不帶權杖讀）。
- 13:01 的 `daily-close.yml` 沒設 `W365_DATA_URL` 時照舊讀網站的 `/data/`。

檢查：`site.yml` 成功、網站正常；手動跑一次 `daily-close.yml`（`force` 填 1、`dry_run` 填 1）成功。

### 步驟 1：13:01 檢查改讀 HF 的資料檔

GitHub repo → Settings → Secrets and variables → Actions → Variables，新增
`W365_DATA_URL` = `https://huggingface.co/datasets/raywu918daytrade/daytrade/resolve/main/db/watch365/web`

檢查：手動跑 `daily-close.yml`（`force` 1、`dry_run` 1），log 的「daily history … 」那行最後日期是前一個交易日。
注意：沒有任何監控時（11/24 是 0 個），這支程式在讀資料檔之前就結束（log 是 `0 D1 monitors due`），看不到那一行；要先在正式站建立一個監控再測。
這一步一定要在步驟 3 之前完成：網域換到 Worker 之後，網站就沒有 `/data/` 了。

退回：刪掉這個變數。

### 步驟 2：正式 Worker 開始同時提供網站

```bash
npm run cutover:deploy
```

（= `wrangler deploy --config worker/wrangler.web.toml --env production`。輸出要看到 `Uploaded watch365-api`，KV 是 `155bea93…`。）

這時 `watch365.just1stock.com` 還是 GitHub Pages，照舊呼叫 `watch365-api`；API 的行為沒變。新的是
https://watch365-api.raywu918daytrade.workers.dev 打開就是網站（同網域 API、資料讀 HF）。

檢查（在 `watch365-api…workers.dev` 上，這是正式資料）：
- `/api/health` 回 `"service":"watch365-web","site":true`
- 首頁六個熱門策略有檔數；套用一個 → 看到名單與範例圖 → 確認頁
- 用 LINE 登入、建立一個監控、按「傳測試訊息」收到 LINE（這一段在測試網址沒辦法測）
- 原本的 `watch365.just1stock.com` 仍正常

退回：`npm run worker:deploy`（部署回只有 API 的版本），或 `npx wrangler rollback --name watch365-api`。

### 步驟 3：網域從 GitHub Pages 換到 Worker

Cloudflare dashboard（just1stock.com 的 DNS 已在 Cloudflare）：
1. DNS → 刪除 `watch365` 的 CNAME（指向 `raywu918daytrade.github.io` 那筆）。
2. Workers & Pages → `watch365-api` → Settings → Domains & Routes → Add → Custom Domain → `watch365.just1stock.com`。

中間大約一兩分鐘網站打不開。GitHub repo 的 Pages 設定先不要動（退回用）。

檢查：`https://watch365.just1stock.com/api/health` 回 `watch365-web`；重做一次步驟 2 的檢查；隔天 13:01 的 `daily-close.yml` 成功。

退回：刪掉 Worker 的 Custom Domain，把 DNS 的 `watch365` CNAME 加回 `raywu918daytrade.github.io`（DNS only），GitHub Pages 幾分鐘內恢復。

### 步驟 4：觀察

至少三個交易日：
- HF `db/watch365/web/latest.json` 每個交易日 17:30 前 `lastDate` 是當天
- 13:01 檢查成功、有監控的人收到 LINE
- 網站首頁頁尾的資料時間是前一晚

### 步驟 5：收掉舊的（穩定後，Ray 同意）

- 停掉 k3s triggers 的 `watch365-site`、`watch365-site-retry`（`oracle.k8s/cluster/apps/triggers/gen.py`）與監控裡對應的兩筆；`site.yml` 停用或刪除。
- GitHub repo → Settings → Pages 關掉；刪 `public/CNAME`。`scripts/build-data.mjs` 只剩本機開發用。
- 刪測試 Worker `watch365-web` 與測試 KV `watch365-api-W365_TEST`；`worker/wrangler.toml`（只有 API 的設定）可以拿掉，`wrangler.web.toml` 的 production 變成唯一設定。
- 選做：LINE webhook 與 GitHub 變數 `W365_API` 改成 `https://watch365.just1stock.com`（不改也能用）。
- GitHub secrets 的 `HF_TOKEN` 可以刪（讀取不需要）。

## Ray 要決定的事

1. 可不可以推送這個分支（步驟 0）。
2. 步驟 1–3 什麼時候做（建議收盤後；步驟 2、3 可以同一個晚上）。
3. LINE webhook 要不要改到 `watch365.just1stock.com`（建議先不改，少一個變動）。
4. 觀察幾天後停 `site.yml` 和 GitHub Pages（建議三個交易日）。
5. 之後 Worker 的部署方式：先用 Mac 上的 `npm run cutover:deploy`；要不要像 fade 一樣加 GitHub Actions（需要在 repo 放一把 Cloudflare API token）。

## 沒有驗證的部分

- LINE 登入、建立監控、傳測試訊息、AI 建指標：測試 Worker 沒有 LINE 與 AI 金鑰，也刻意不碰正式 KV，所以沒測；要在步驟 2 用正式 Worker 測。
- `daily-close.mjs` 改讀 HF 的資料檔：程式改好了，本機沒有 `ADMIN_TOKEN` 所以沒實跑；步驟 1 用 dry run 驗證。
- `npm run cutover:deploy` 只做過 `--dry-run`（確認綁的是正式 KV、打包內容和測試版相同），沒有真的部署。

## 注意事項

- Hugging Face 的 CDN 會擋 Referer 是 `*.workers.dev` 的請求（回 404、沒有 CORS 標頭）。網頁讀資料檔時已設定不帶 Referer（`web/dataSource.js`），在 workers.dev 與正式網域都能讀。
- 網頁先讀 `latest.json`（每次都重新抓），資料檔的 `sha256` 沒變就用瀏覽器裡存的那份，不會重新下載 2.4 MB，也不會讀到舊檔。
- 靜態檔由 Cloudflare 直接回應，不算 Worker 請求數；只有 `/`、`/api/*`、`/admin/*` 會執行 Worker（免費方案每天 10 萬次）。
- 測試網址 `/` 的回應帶 `X-Robots-Tag: noindex`，不會被搜尋引擎收錄。
