# watch365 搬到 Cloudflare：切換步驟與退回方式

2026-11-24 準備完成，**還沒切換**。正式站（`watch365.just1stock.com`）、正式 Worker（`watch365-api`）、KV、LINE webhook、GitHub Pages 都沒動。

- **切換日**：2026-11-26（週四）收盤後，14:30 之後，PM 通知才開始。沒有 PM 通知，誰都不先動。
- **分支**：`claude/cloudflare-site-8c57a9` 已在 11/24 21:03 推到 origin；`main` 沒動（`96fb8cb`）。分支比 `main` 多的 commit 可以直接快轉合併。

文件裡的三個角色：
- **Ray**：同意每一步；需要登入網頁點的動作只有他能做。
- **PM**：`Dropbox/oracle.k8s` 的 PM session，負責推送、k3s 與監控。
- **watch365 session**：這個分支的 Claude session，負責 Worker 部署與網站檢查。

## 現在的狀態

| 部分 | 正式（沒動） | 新的（已上線、並行中） |
|---|---|---|
| 網站 | GitHub Pages，`watch365.just1stock.com` | 測試 Worker `watch365-web`：https://watch365-web.raywu918daytrade.workers.dev |
| API、LINE webhook | Worker `watch365-api`，KV `W365` | 同一個測試 Worker（同網域 `/api/*`），**另一個測試用 KV**（`watch365-api-W365_TEST`），沒有 LINE、沒有 AI 金鑰 |
| 每日資料檔 | `site.yml` 每天 18:30、08:20 重建整個網站，資料在網站的 `/data/` | k3s CronJob `web/watch365-data-evening`（17:10，等盤後下載完成）、`-morning`（07:45）寫到 HF `db/watch365/web/` |
| 13:01 檢查 | `daily-close.yml` 讀網站的 `/data/` | 不變；資料來源可用 repo 變數 `W365_DATA_URL` 改成 HF |

測試 Worker 用另一個 KV 的原因：如果共用正式 KV，在測試網址建立的監控會被 13:01 的正式檢查當成真的監控，AI 公式庫與指標需求也會寫進正式資料。

## 切換的做法

把「網站 + API」這一份程式部署成**原本的** `watch365-api`，再把網域從 GitHub Pages 換到這個 Worker。
這樣 KV 裡的監控與 LINE 綁定、Worker 的金鑰、LINE webhook 網址、GitHub 的 `W365_API` 都不用動。

## 分工總表

| 步驟 | 誰執行 | Ray 要做的 | 確認的人 | 退回由誰做 |
|---|---|---|---|---|
| 開始前的條件 | PM | 在正式站建立一個監控 | PM | 不需要 |
| 0 合併到 `main` | PM | 說「可以合併」 | watch365 session | PM |
| 1 設 `W365_DATA_URL` | Ray（GitHub 網頁） | 新增一個 repo 變數 | watch365 session | Ray |
| 2 正式 Worker 加上網站 | watch365 session | 說「可以部署」；之後用 LINE 測一次 | watch365 session、Ray | watch365 session |
| 3 網域換到 Worker | Ray（Cloudflare 網頁） | 刪一筆 DNS、加一個 Custom Domain | watch365 session、Ray | Ray |
| 4 觀察三個交易日 | PM | 沒有 | PM | 照步驟 3、2、1 的退回 |
| 5 收掉舊的 | PM、watch365 session | 逐項同意；關 GitHub Pages | PM | 見步驟 5 |

步驟 0–3 可以在同一個晚上做完。每一步確認通過才做下一步；任何一步確認不過，先退回那一步再討論。
步驟 2、3 不在交易日 08:30–13:45 做。

## 開始前的條件（11/26 14:30 之後，PM 確認）

- **誰做**：PM。
- **要全部成立**：
  - k3s 的 `watch365-data` 三次排程都成功：11/25 07:45、11/25 17:10、11/26 07:45。
  - HF `db/watch365/web/latest.json` 的 `lastDate` 是 `2026-11-25`，`postmarket.waited` 是 `complete`。
  - 11/26 13:01 的 `daily-close.yml` 成功（這次跑的還是舊程式、舊資料來源）。
  - 正式站與 `https://watch365-api.raywu918daytrade.workers.dev/api/health` 正常。
- **Ray 要做的**：用平常的瀏覽器在 `watch365.just1stock.com` 建立一個每日監控，並按「開啟 LINE」把 LINE 通知綁好。目前正式資料裡是 0 個監控；沒有監控的話，13:01 那支程式在讀資料檔之前就結束，步驟 1 沒辦法確認。
- **任何一項不成立**：當天不切換，先查原因。

## 步驟 0：合併到 `main`

- **誰做**：PM。先把分支上還沒推的 commit 推上去，再快轉 `main`：

  ```bash
  git push origin claude/cloudflare-site-8c57a9:main
  ```

- **Ray 要做的**：說「可以合併到 main」。不想用指令的話，也可以在 GitHub 開 PR 自己按 Merge。
- **會發生什麼**：
  - `site.yml` 會重建 GitHub Pages。行為和現在一樣（資料仍讀同網域 `/data/`），多了首頁熱門策略「計算今天符合幾檔…」卡住的修正。
  - 兩個 workflow 讀 HF 不再需要權杖（資料集是公開的；`HF_TOKEN` 失效也會自動改成不帶權杖讀）。
  - `daily-close.yml` 沒設 `W365_DATA_URL` 時照舊讀網站的 `/data/`。
- **確認**（watch365 session）：
  - `gh run list --workflow site.yml --limit 1` 是成功。
  - `https://watch365.just1stock.com/data/latest.json` 回 200，內容的 `schema` 是 `watch365-web/1`（合併前沒有這個檔）。
  - 用沒開過這個網站的分頁打開首頁，六個熱門策略都出現檔數，主控台沒有錯誤。
  - 手動跑一次 13:01 檢查的乾跑，結果成功：

    ```bash
    gh workflow run daily-close.yml -f force=1 -f dry_run=1
    ```

- **退回**（PM）：在 `main` 上把這次合併的 commit 反轉後推送，`site.yml` 會重建回原本的網站。

  ```bash
  git revert --no-edit 96fb8cb..HEAD
  ```

## 步驟 1：13:01 檢查改讀 HF 的資料檔

- **誰做**：Ray，在 GitHub 網頁。
- **Ray 要點的**：repo → Settings → Secrets and variables → Actions → Variables → New repository variable
  - Name：`W365_DATA_URL`
  - Value：`https://huggingface.co/datasets/raywu918daytrade/daytrade/resolve/main/db/watch365/web`

  Ray 也可以改成說「可以設變數」，由 watch365 session 用 `gh variable set W365_DATA_URL --body "<上面的網址>"` 設。
- **確認**（watch365 session）：再跑一次乾跑（同步驟 0 的指令），看那次執行的 log：
  - 「Run node jobs/daily-close.mjs」那一步展開後，`env` 裡的 `DATA_BASE_URL` 是 HF 的網址。
  - 有一行 `daily history … `，最後日期等於 HF `latest.json` 的 `lastDate`。
  - 最後一行是 `done: … (dry run)`，沒有送出 LINE。
- **順序**：一定要在步驟 3 之前完成。網域換到 Worker 之後，網站就沒有 `/data/` 了。
- **退回**（Ray）：在同一頁刪掉這個變數，或說一聲由 watch365 session 跑 `gh variable delete W365_DATA_URL`。刪掉後下一次執行就讀回網站的 `/data/`。

## 步驟 2：正式 Worker 開始同時提供網站

- **誰做**：watch365 session，在這個分支的檢出（內容和剛合併的 `main` 相同）。
- **Ray 要做的**：說「可以部署正式 Worker」。部署完用 LINE 測一次（見下面的確認）。
- **部署前**（watch365 session）：
  - `npm test` 全過。
  - `npx wrangler secret list --name watch365-api` 記下金鑰的名稱（只有名稱，不印內容）。
  - `npx wrangler deploy --config worker/wrangler.web.toml --env production --dry-run` 顯示 Worker 名稱是 `watch365-api`、KV 是 `155bea93…`。
- **部署**：

  ```bash
  npm run cutover:deploy
  ```

  輸出要看到 `Uploaded watch365-api`。
- **會發生什麼**：`watch365.just1stock.com` 還是 GitHub Pages，照舊呼叫 `watch365-api`，API 的行為沒變。新的是 https://watch365-api.raywu918daytrade.workers.dev 打開就是網站（同網域 API、資料讀 HF），用的是正式資料。
- **確認**（watch365 session）：
  - `https://watch365-api.raywu918daytrade.workers.dev/api/health` 回 `"service":"watch365-web","site":true`。
  - 金鑰名稱清單和部署前一樣。
  - 在 `watch365-api…workers.dev` 首頁：六個熱門策略有檔數；套用一個 → 名單與範例圖 → 確認頁；主控台沒有錯誤。
  - 原本的 `watch365.just1stock.com` 仍正常，Ray 在開始前建立的監控還在。
- **確認**（Ray，這一段在測試網址沒辦法測）：
  - 在 `watch365-api…workers.dev` 按「開啟 LINE」綁定同一個 LINE 帳號。這個網址對瀏覽器來說是新的網站，一開始看不到原本的監控，綁定 LINE 後才會接回同一個帳號。
  - 看得到開始前建立的那個監控；按「傳測試訊息」，LINE 收到。
- **退回**（watch365 session）：部署回只有 API 的版本，`/api/health` 變回 `"service":"watch365-api"` 就是退回完成。

  ```bash
  npm run worker:deploy
  ```

  備用：`npx wrangler rollback --name watch365-api`。

## 步驟 3：網域從 GitHub Pages 換到 Worker

- **誰做**：Ray，在 Cloudflare dashboard（`just1stock.com` 的 DNS 已在 Cloudflare）。watch365 session 不改 DNS。
- **Ray 要點的**：
  1. DNS → Records → 找到 `watch365` 那筆 CNAME（指向 `raywu918daytrade.github.io`）。**先記下它的內容**（目標、Proxy 是開還是關），再刪除。
  2. Workers & Pages → `watch365-api` → Settings → Domains & Routes → Add → Custom Domain → 填 `watch365.just1stock.com`。
- **會發生什麼**：中間大約一兩分鐘網站打不開。GitHub repo 的 Pages 設定不要動（退回要用）。
- **確認**（watch365 session）：
  - `https://watch365.just1stock.com/api/health` 回 `"service":"watch365-web","site":true`。
  - `https://watch365.just1stock.com/data/universe.json` 回 404（表示現在是 Worker 在回應，不是 GitHub Pages）。
  - 首頁、套用一個熱門策略、確認頁都正常；資料檔的請求是到 `huggingface.co`；主控台沒有錯誤。
- **確認**（Ray）：用平常的瀏覽器和手機打開 `watch365.just1stock.com`，監控還在；按「傳測試訊息」，LINE 收到。
- **確認**（PM，隔天）：11/27 13:01 的 `daily-close.yml` 成功，有監控的人收到 LINE。
- **退回**（Ray）：
  1. `watch365-api` → Domains & Routes → 刪掉 `watch365.just1stock.com` 這個 Custom Domain。
  2. DNS 把剛才記下的 CNAME 原樣加回去（`watch365` → `raywu918daytrade.github.io`）。

  GitHub Pages 幾分鐘內恢復；`/data/universe.json` 回 200 就是退回完成。只退這一步的話，步驟 1 的變數可以留著（HF 的資料檔照常更新）。

## 步驟 4：觀察

- **誰做**：PM（監控已有 `db/watch365` 的新鮮度檢查）。watch365 session 待命，有異常由 PM 通知。
- **Ray 要做的**：沒有。
- **至少三個交易日，每天要成立**：
  - HF `db/watch365/web/latest.json` 的 `lastDate` 在 17:30 前變成當天；盤後下載拖到第三輪時最晚約 20:20。
  - 13:01 檢查成功，有監控的人收到 LINE。
  - 網站首頁頁尾的資料時間是前一晚。
  - `https://watch365.just1stock.com/api/health` 正常。
- **退回**：照步驟 3 → 步驟 2 → 步驟 1 的退回，倒著做；通常只需要退步驟 3。

## 步驟 5：收掉舊的（穩定後）

每一項都要 Ray 同意才做。做完這一步之後，「退回 GitHub Pages」就要先把 Pages 重新打開。

| 項目 | 誰做 | 確認 |
|---|---|---|
| 停 k3s triggers 的 `watch365-site`、`watch365-site-retry`（`oracle.k8s/cluster/apps/triggers/gen.py`）與監控裡對應的兩筆 | PM | 兩個 CronJob 不在了，監控沒有新告警 |
| 停用或刪除 `site.yml`；刪 `public/CNAME` | watch365 session（commit），PM 推送 | 推送後沒有 Pages 部署 |
| 關掉 GitHub Pages（repo → Settings → Pages） | Ray | `raywu918daytrade.github.io/watch365` 不再回應 |
| 刪測試 Worker `watch365-web` 與測試 KV `watch365-api-W365_TEST` | watch365 session | `wrangler` 清單裡沒有這兩個 |
| 拿掉 `worker/wrangler.toml`（只有 API 的設定），`wrangler.web.toml` 的 production 變成唯一設定 | watch365 session（commit），PM 推送 | `npm run cutover:deploy -- --dry-run` 正常 |
| 選做：LINE webhook 與 GitHub 變數 `W365_API` 改成 `https://watch365.just1stock.com`（不改也能用） | Ray（LINE Developers、GitHub 網頁） | LINE 傳測試訊息收到；13:01 檢查成功 |
| 選做：刪 GitHub secrets 的 `HF_TOKEN`（讀取不需要） | Ray | 13:01 檢查成功 |

拿掉 `worker/wrangler.toml` 之後，步驟 2 的退回指令 `npm run worker:deploy` 就不能用了，只剩 `wrangler rollback`。

## Ray 要決定的事

1. ~~可不可以推送這個分支~~：已同意，分支在 11/24 推送。合併到 `main` 還要再同意一次（步驟 0）。
2. ~~步驟 1–3 什麼時候做~~：11/26 收盤後。
3. LINE webhook 要不要改到 `watch365.just1stock.com`（建議先不改，少一個變動）。
4. 觀察幾天後做步驟 5（建議三個交易日）。
5. 之後 Worker 的部署方式：切換後推送到 `main` 不會自動更新網站，要在 Mac 上跑 `npm run cutover:deploy`。要不要像 fade 一樣加 GitHub Actions（需要在 repo 放一把 Cloudflare API token）。

## 沒有驗證的部分

- 綁定 LINE、建立監控、傳測試訊息、AI 建指標：測試 Worker 沒有 LINE 與 AI 金鑰，也刻意不碰正式 KV，所以沒測；要在步驟 2 用正式 Worker 測。
- `daily-close.mjs` 改讀 HF 的資料檔：程式改好了，本機沒有 `ADMIN_TOKEN` 所以沒實跑；步驟 1 用乾跑驗證。
- `npm run cutover:deploy` 只做過 `--dry-run`（確認綁的是正式 KV、打包內容和測試版相同），沒有真的部署。

## 注意事項

- Hugging Face 的 CDN 會擋 Referer 是 `*.workers.dev` 的請求（回 404、沒有 CORS 標頭）。網頁讀資料檔時已設定不帶 Referer（`web/dataSource.js`），在 workers.dev 與正式網域都能讀。
- 網頁先讀 `latest.json`（每次都重新抓），資料檔的 `sha256` 沒變就用瀏覽器裡存的那份，不會重新下載 2.4 MB，也不會讀到舊檔。
- 靜態檔由 Cloudflare 直接回應，不算 Worker 請求數；只有 `/`、`/api/*`、`/admin/*` 會執行 Worker（免費方案每天 10 萬次）。
- 測試網址 `/` 的回應帶 `X-Robots-Tag: noindex`，不會被搜尋引擎收錄。
- 瀏覽器的身分（還沒綁定 LINE 時）是照網址分開存的。步驟 3 之後網址沒變，原本的使用者不會被當成新的人。
