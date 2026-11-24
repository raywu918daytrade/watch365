# watch365-data（k3s CronJob）

每天把網站要讀的資料檔產生好，一次 commit 寫進 HF dataset `raywu918daytrade/daytrade` 的 `db/watch365/web/`：

| 檔案 | 內容 |
|---|---|
| `daily.json.gz` | 系統股票範圍最近 20 個月的日 K（約 2.4 MB） |
| `universe.json` | 股票範圍（代號、名稱、類股）與代號對照表 |
| `latest.json` | 版本檔：`version`（資料內容的雜湊）、`lastDate`（最後一根日 K 的日期）、`builtAt`、兩個檔的 `sha256`、等盤後下載的結果 |

程式是 `jobs/publish-data.mjs`（內容由 `jobs/webData.mjs` 產生，和 `scripts/build-data.mjs` 同一份）。讀 HF 不需要權杖，寫入用 Secret `web/watch365-hf`。

## 排程（台北時間，週一到週五）

| CronJob | 時間 | 做什麼 |
|---|---|---|
| `watch365-data-evening` | 17:10 | 等盤後下載回報當天日 K 完整（`manifest/postmarket/live/latest.json`：`trading_date` 是今天，且 `completeness.d1.status` 或整體 `status` 是 `complete`），再等過濾系統寫好當晚清單（`db/universe/latest.json`，最多 20 分），然後產生並提交。正常約 17:20 完成。 |
| `watch365-data-morning` | 07:45 | 不等待；過濾系統 07:25 若改了清單，這次會更新。 |

- 等盤後下載最多 185 分（到 20:15）。超過就用 HF 現有的資料照樣產生，log 會有一行 `WARNING` 開頭，`latest.json` 的 `postmarket.waited` 是 `timeout`。
- 資料內容和 HF 上的相同（`version` 一樣）就不提交，例如休市日或早上清單沒變。
- 只會寫 `db/watch365/` 或 `staging/watch365/` 底下（程式有檢查）。

## 部署

```
bash deploy/k3s/secrets.sh              # 建立 Secret web/watch365-hf（只印 key 名稱）
bash deploy/k3s/build.sh build          # 在 k3s-arm 上建映像 localhost/watch365-data:<git sha>
# 把 deploy/k3s/kustomization.yaml 的 newTag 改成那個 sha，commit
kubectl --kubeconfig ~/.kube/k3s-oracle.yaml apply -k deploy/k3s
```

正式套用走 `oracle.k8s/cluster/apps/watch365/kustomization.yaml`，它指向固定的檢出 `Dropbox/k3s-deploy-src/watch365`。

## 手動執行

```
bash deploy/k3s/build.sh smoke          # 寫到 staging/watch365/web，不等待（測試用）
bash deploy/k3s/build.sh now            # 寫正式路徑，不等待
bash deploy/k3s/build.sh run            # 和晚上的排程一樣（會等盤後下載）
bash deploy/k3s/build.sh status
```

## 資源與網路

- requests 100m / 256Mi，limits 1 CPU / 1Gi（Mac 實測尖峰 310 MB，一次約 30 秒到 2 分鐘）。
- 網路政策 `web/watch365-data`：不接受任何連入；只能連 DNS 與外部 443。
- 不用 PVC：下載的 parquet 放 emptyDir。
