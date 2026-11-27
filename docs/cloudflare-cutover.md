# watch365 搬到 Cloudflare：切換步驟與退回方式

2026-11-24 準備完成。**2026-11-27 晚上的進度**：

| 步驟 | 狀態 |
|---|---|
| 開始前的條件 | 通過（11/25–11/27 的排程與資料檔都正常，見下面） |
| 0 合併到 `main` | **還沒做**：要推送 `main`，等 Ray 同意 |
| 1 設 `W365_DATA_URL` | **已做、已確認**（11/27 21:36）；`main` 合併前不會生效 |
| 2 正式 Worker 加上網站 | **還沒做**：一個指令，等 Ray 執行或同意（這個 session 的權限擋下了正式部署） |
| 3 網域換到 Worker | **已準備好**（一個指令），等 Ray 同意 |

正式站（`watch365.just1stock.com`）、正式 Worker（`watch365-api`）、正式 KV、LINE webhook、GitHub Pages、三個舊排程都還沒動。

- **分支**：`claude/cloudflare-site-8c57a9` 在 11/24 21:03 推到 origin（`473d8fb`）；之後的 commit 只在本機。`main` 沒動（`96fb8cb`），分支可以直接快轉合併。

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
| 開始前的條件 | PM | 沒有（改用測試 KV 的監控確認，見步驟 1） | PM、watch365 session | 不需要 |
| 0 合併到 `main` | PM | 說「可以合併」 | watch365 session | PM |
| 1 設 `W365_DATA_URL` | watch365 session（11/27 已做） | 沒有 | watch365 session | watch365 session |
| 2 正式 Worker 加上網站 | Ray 在終端機跑一個指令，或同意後由 watch365 session 跑 | 跑指令或說「可以部署」；之後用 LINE 測一次 | watch365 session、Ray | watch365 session |
| 3 網域換到 Worker | Ray 在終端機跑一個指令並回答 `y` | 跑指令 | watch365 session、Ray | Ray（Cloudflare 網頁兩個動作） |
| 4 觀察三個交易日 | PM | 沒有 | PM | 照步驟 3、2、1 的退回 |
| 5 收掉舊的 | PM、watch365 session | 逐項同意；關 GitHub Pages | PM | 見步驟 5 |

順序一定是 0 → 1 → 2 → 3：步驟 3 之後網站沒有 `/data/`，13:01 檢查要靠步驟 0 的新程式加步驟 1 的變數才讀得到 HF。
每一步確認通過才做下一步；任何一步確認不過，先退回那一步再討論。步驟 2、3 不在交易日 08:30–13:45 做。

## 開始前的條件（11/27 晚上確認，通過）

k3s 的 `web/watch365-data-*` 六次排程全部成功，每天都在晚上那次就拿到當天的日 K：

| 執行（台北時間） | 結果 | 最後一根日 K | 檔數 | HF commit |
|---|---|---|---|---|
| 11/25 07:45 早上 | 清單變了，提交 | 11/24 | 553 | `3768dd2` |
| 11/25 17:10 晚上 | 盤後下載已完成，沒等；提交 | 11/25 | 555 | `afab480` |
| 11/26 07:45 早上 | 清單變了，提交 | 11/25 | 556 | `1b67235` |
| 11/26 17:10 晚上 | 等股票清單 2 分鐘；提交 | 11/26 | 556 | `3028ad7` |
| 11/27 07:45 早上 | 沒變，不提交 | 11/26 | 556 | — |
| 11/27 17:10 晚上 | 沒等；提交 | 11/27 | 547 | `62ea0ab` |

- 每次執行 20 秒到 2.5 分鐘；沒有一次用到「超過期限、用現有資料」的備案（`postmarket.waited` 都是 `complete`）。
- 舊的三個排程（`triggers/watch365-daily-close`、`watch365-site`、`watch365-site-retry`）與它們觸發的 GitHub Actions 這三天全部成功。GitHub Pages 的資料（18:30 重建）和 HF 的檔數一致（11/27 都是 547 檔），HF 比 Pages 早約 1 小時 20 分更新。
- 13:01 檢查這三天都是「0 個監控」，在讀資料檔之前就結束。正式資料裡沒有監控，所以改用測試 KV 的監控確認步驟 1（不必請 Ray 先建立監控）。
- 沒有擋住切換的問題。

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

**11/27 21:36 已做**（watch365 session 用 `gh variable set`）：repo 變數 `W365_DATA_URL` = `https://huggingface.co/datasets/raywu918daytrade/daytrade/resolve/main/db/watch365/web`。

- **現在的效果**：沒有。`main` 上的 `daily-close.yml` 還不讀這個變數，步驟 0 合併後才開始讀 HF。
- **已確認**：
  - 在分支上手動觸發乾跑（run `46008603061`，`force=1`、`dry_run=1`）：成功，log 裡 `DATA_BASE_URL` 是 HF 網址。正式資料 0 個監控，所以在讀資料前結束。
  - 為了確認真的讀得到、算得對：在測試網址建立一個「站上季線」監控（只寫進測試 KV），用分支的 `jobs/daily-close.mjs` 讀 HF 資料、對測試 Worker 乾跑：`1 D1 monitors due`、`daily history 2025-04-01 … 2026-11-27 (547 stocks)`、符合 11 檔（和網頁上「11/27 收盤 11 檔」一致）、`done … (dry run)`。
- **合併後再確認一次**（watch365 session）：`gh workflow run daily-close.yml -f force=1 -f dry_run=1`，log 的 `DATA_BASE_URL` 是 HF 網址、執行成功。
- **順序**：一定要在步驟 3 之前生效（= 步驟 0 也要先做）。網域換到 Worker 之後，網站就沒有 `/data/` 了。
- **退回**（watch365 session 或 Ray）：`gh variable delete W365_DATA_URL`，或在 repo → Settings → Secrets and variables → Actions → Variables 刪掉。刪掉後下一次執行就讀回網站的 `/data/`（步驟 3 之後就不能退這一步）。

## 步驟 2：正式 Worker 開始同時提供網站

- **誰做**：Ray 在終端機跑下面的指令；或 Ray 同意後由 watch365 session 跑（11/27 這個 session 的權限把正式部署擋下了，要 Ray 親自同意）。
- **Ray 要做的**：跑指令或說「可以部署正式 Worker」。部署完用 LINE 測一次（見下面的確認）。
- **部署前（11/27 已確認）**：`npm test` 173 項全過；乾跑顯示 Worker 是 `watch365-api`、KV 是 `155bea93…`、`DATA_BASE_URL` 是 HF；正式 Worker 的金鑰名稱 9 個（`ADMIN_TOKEN`、`FORMULA_TOKEN_SECRET`、`GEMINI_API_KEY`、`GROQ_API_KEY`、`INDICATOR_AGENT_MODEL`、`INDICATOR_AGENT_PROVIDER`、`LINE_CHANNEL_ACCESS_TOKEN`、`LINE_CHANNEL_SECRET`、`OPENROUTER_API_KEY`）。現在的版本是 `2f9baece-5c1a-4c9a-996a-8276535556c9`（11/09，只有 API）。
- **部署**（在這個分支的檢出：`Dropbox/watch365/.claude/worktrees/cloudflare-site-8c57a9`）：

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

  備用：`npx wrangler rollback 2f9baece-5c1a-4c9a-996a-8276535556c9 --name watch365-api`（回到 11/09 的版本）。

## 步驟 3：網域從 GitHub Pages 換到 Worker

- **誰做**：Ray，在終端機跑一個指令（在這個分支的檢出）：

  ```bash
  npm run cutover:domain
  ```

  這會部署和步驟 2 完全相同的程式（11/27 乾跑比對過，打包內容一樣），另外把 `watch365.just1stock.com` 掛到 `watch365-api`。
  wrangler 會發現已有一筆 DNS 記錄（`watch365` CNAME → `raywu918daytrade.github.io`），問「Update them to point to this script instead?」，Ray 回答 `y`。回答 `n` 就什麼都不改。
  設定在 `worker/wrangler.web.toml` 的 `[env.domain]`：和 `[env.production]` 只差一行網域。分開成兩個環境，步驟 2 的指令就不會不小心換網域。
- **前提**：步驟 0、1、2 都做完且確認過（含 Ray 的 LINE 測試）。
- **現在的 DNS**（11/27 查）：`watch365` CNAME → `raywu918daytrade.github.io`，沒有開 Cloudflare 代理（DNS only），TTL 自動（約 5 分鐘）。
- **訪客會看到什麼**：
  - 預期不會打不開。舊的 DNS 記錄會一次換成新的，中間沒有空檔；`*.just1stock.com` 已有 Cloudflare 的憑證，不用等新憑證。
  - 換完後最多約 5 分鐘內，有些人仍會打開 GitHub Pages 的版本（他們的 DNS 還記著舊記錄）。兩邊都能用、資料一樣，只是新版的資料讀 HF。
  - 網址沒變，所以瀏覽器裡存的草稿、還沒綁 LINE 的監控身分都還在。已綁 LINE 的監控、LINE 通知不受影響（存在同一個 KV）。
  - 看得出的差別：首頁熱門策略的檔數不再卡在「計算今天符合幾檔…」；晚上 17:10 後就看得到當天資料（以前要等 18:30）。
  - GitHub Pages 本身不動，退回時立刻能用。
- **確認**（watch365 session，換完 5 分鐘後）：
  - `https://watch365.just1stock.com/api/health` 回 `"service":"watch365-web","site":true`。
  - `https://watch365.just1stock.com/data/universe.json` 回 404（表示現在是 Worker 在回應，不是 GitHub Pages）。
  - `dig watch365.just1stock.com` 不再出現 `raywu918daytrade.github.io`。
  - 首頁、套用一個熱門策略、確認頁都正常；資料檔的請求是到 `huggingface.co`；主控台沒有錯誤。
- **確認**（Ray）：用平常的瀏覽器和手機打開 `watch365.just1stock.com`，監控還在；按「傳測試訊息」，LINE 收到。
- **確認**（PM，隔天）：13:01 的 `daily-close.yml` 成功；有監控的話，log 有 `daily history …` 那一行。
- **退回**：
  - **網站壞了但網域正常**（程式問題）：一個指令，watch365 session 或 Ray 都能跑：

    ```bash
    npx wrangler rollback --name watch365-api
    ```

    回到上一個版本（步驟 2 部署的那版，網站仍由 Worker 提供）。
  - **換回 GitHub Pages**：Ray 在 Cloudflare 網頁做兩個動作，約 2 分鐘：
    1. Workers & Pages → `watch365-api` → Settings → Domains & Routes → `watch365.just1stock.com` 的「…」→ Remove（Worker 的 DNS 記錄會一起刪掉）。
    2. just1stock.com → DNS → Records → Add record：Type `CNAME`、Name `watch365`、Target `raywu918daytrade.github.io`、Proxy status 關（DNS only）、TTL Auto → Save。

    第 1、2 個動作之間網站打不開（約 1 分鐘）。`https://watch365.just1stock.com/data/universe.json` 回 200 就是退回完成。只退這一步的話，步驟 1 的變數要刪掉（`gh variable delete W365_DATA_URL`），不然 13:01 會繼續讀 HF——這也能用，刪不刪都可以。
  - **為什麼換回 GitHub Pages 不是一個指令**：Mac 上 wrangler 的登入只能讀 DNS、不能改。要變成一個指令，需要 Ray 在 Cloudflare 建一把只限 just1stock.com「DNS 編輯」加「Workers 編輯」的 API token，再由 watch365 session 寫一個退回腳本。要不要做由 Ray 決定；不做的話就照上面兩個動作。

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
| 拿掉 `worker/wrangler.toml`（只有 API 的設定）與 `wrangler.web.toml` 的 `[env.production]`，`[env.domain]` 變成唯一的正式設定 | watch365 session（commit），PM 推送 | `npm run cutover:domain -- --dry-run` 正常 |
| 選做：LINE webhook 與 GitHub 變數 `W365_API` 改成 `https://watch365.just1stock.com`（不改也能用） | Ray（LINE Developers、GitHub 網頁） | LINE 傳測試訊息收到；13:01 檢查成功 |
| 選做：刪 GitHub secrets 的 `HF_TOKEN`（讀取不需要） | Ray | 13:01 檢查成功 |

拿掉 `worker/wrangler.toml` 之後，步驟 2 的退回指令 `npm run worker:deploy` 就不能用了，只剩 `wrangler rollback`。

## Ray 要決定的事

1. ~~可不可以推送這個分支~~：已同意，分支在 11/24 推送。合併到 `main` 還要再同意一次（步驟 0）。
2. 步驟 0（推送 `main`）、步驟 2（部署正式 Worker）可不可以做；步驟 3（換網域）什麼時候做。
3. 換回 GitHub Pages 要不要變成一個指令（要建一把限定範圍的 Cloudflare API token）。
4. LINE webhook 要不要改到 `watch365.just1stock.com`（建議先不改，少一個變動）。
5. 觀察幾天後做步驟 5（建議三個交易日）。
6. 之後 Worker 的部署方式：切換後推送到 `main` 不會自動更新網站，要在 Mac 上跑 `npm run cutover:domain`（切換後用這個，網域設定才會一直在）。要不要像 fade 一樣加 GitHub Actions（需要在 repo 放一把 Cloudflare API token）。

## 沒有驗證的部分

- 綁定 LINE、傳測試訊息、AI 建指標：測試 Worker 沒有 LINE 與 AI 金鑰，也刻意不碰正式 KV，所以沒測；要在步驟 2 用正式 Worker 測。建立監控在 11/27 已在測試網址測過（測試 KV）。
- `daily-close.mjs` 讀 HF 的資料檔：11/27 已在本機對測試 Worker 完整乾跑過；在 GitHub Actions 上要等步驟 0 合併、有監控之後才會真的讀到。
- `npm run cutover:deploy`、`npm run cutover:domain` 只做過 `--dry-run`，沒有真的部署；wrangler 問要不要覆蓋 DNS 記錄那一段，是照 wrangler 3.90 的程式碼確認的，沒有實際跑過。
- 測試網址留下的東西：測試 KV 裡一個測試監控；測試 Worker 多了一把隨機的 `ADMIN_TOKEN`（只存在這個 session 的暫存資料夾）。步驟 5 刪測試 Worker 與測試 KV 時一起清掉。

## 注意事項

- Hugging Face 的 CDN 會擋 Referer 是 `*.workers.dev` 的請求（回 404、沒有 CORS 標頭）。網頁讀資料檔時已設定不帶 Referer（`web/dataSource.js`），在 workers.dev 與正式網域都能讀。
- 網頁先讀 `latest.json`（每次都重新抓），資料檔的 `sha256` 沒變就用瀏覽器裡存的那份，不會重新下載 2.4 MB，也不會讀到舊檔。
- 靜態檔由 Cloudflare 直接回應，不算 Worker 請求數；只有 `/`、`/api/*`、`/admin/*` 會執行 Worker（免費方案每天 10 萬次）。
- 測試網址 `/` 的回應帶 `X-Robots-Tag: noindex`，不會被搜尋引擎收錄。
- 瀏覽器的身分（還沒綁定 LINE 時）是照網址分開存的。步驟 3 之後網址沒變，原本的使用者不會被當成新的人。
