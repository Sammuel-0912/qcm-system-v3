---
name: qcm-release-test
description: 品控力平台（qcm-system-v3）上線前後的測試流程：本機 API／Regression、部署到 qcm-v3 測試環境、Smoke、瀏覽器 E2E、WJ1～WJ8 多人模擬、手機與效能、正式環境唯讀 Smoke。使用者說「跑上線測試」「跑 regression／smoke／e2e」「模擬多人使用」「部署前檢查」「上 VM 前測一次」時使用，也可以只跑其中一步。
---

# 上線測試

環境：正式＝內網 VM（Docker Compose、PostgreSQL）；測試＝Cloudflare `qcm-v3`（SQLite、R2）。不要用 `qcm-v3-agent`。

使用者只要其中一步就只跑那一步。要求完整流程時照順序跑，前一步有失敗就停下來回報，不要往下跑。

腳本都在這個 skill 的 `scripts/`，在 Git Bash 執行；紀錄存在 `~/.qcm-test/`，不進 git。

## 絕對不可以

- 對正式環境寫入資料。`run-remote.ps1` 與 `simulate.py` 會建帳號、匯入假資料，只能對本機或 `qcm-v3`。
- 替使用者輸入、詢問或顯示密碼，或讀 `~/.qcm-test/test-pass.dpapi`、`.env`。需要登入線上網站的腳本由使用者自己執行並輸入。
- 沒問過就部署、清資料、刪帳號、commit 或 push。以前的同意不算這一次的。
- 動使用者自己的伺服器（8000、5173 埠）或 `backend/data/qcm.db`。
- 為了通過而放寬或刪掉測試。

## 第 1 步：本機 API 與 Regression

先確認 Docker Desktop 有開（要用本機已有的 `postgres:16-alpine`）。兩個都要跑，用背景執行，一個跑完再跑另一個，同時跑會互相拖慢而誤判：

```bash
bash .claude/skills/qcm-release-test/scripts/regression.sh all    # 後端 SQLite＋PostgreSQL、前端單元、型別檢查
bash .claude/skills/qcm-release-test/scripts/local-e2e.sh         # 多人模擬 → 瀏覽器 E2E → 再一次多人模擬
```

`regression.sh` 可以只跑 `sqlite`、`pg` 或 `front`。使用的埠：8014、9333、55432；被占用就停，不接管。

## 第 2 步：部署到 qcm-v3，再跑 Smoke

1. `git status`、`git log -1` 確認要部署的版本，問使用者可不可以部署。
2. 同意後在 `cloudflare/` 執行 `npm run deploy`（會先建置前端；要開 Docker Desktop）。不可加 `--env agent`。
3. 記下 Version ID，等 `/health` 回 200。換容器時請求約等 20 秒是正常的。
4. 給使用者執行，由使用者輸入帳密；帳號留空則只跑免登入的檢查：

```powershell
powershell -ExecutionPolicy Bypass -File .claude\skills\qcm-release-test\scripts\smoke.ps1 -Url <網址>
```

5. 用瀏覽器確認登入後的主要頁面沒有空白或錯誤。只有測試環境才試一次寫入：匯入、拍照點檢、新增維修。
6. 部署會重啟容器：前後各看一次筆數與一張照片，確認資料有還原。

## 第 3 步：E2E、手機相容性、效能

會在測試環境建立 17 個測試帳號（`WJ1～WJ8-admin`、`WJ1～WJ8-u0`、`e2e-mgr`），並在 `WJ1-SIM-L1`～`WJ8-SIM-L1` 寫入假資料，不動其他線別。先說明再請使用者執行，約 10 分鐘：

```powershell
powershell -ExecutionPolicy Bypass -File .claude\skills\qcm-release-test\scripts\run-remote.ps1 -Url <網址>
```

跑完讀 `~/.qcm-test/remote/<時間>/` 的 `e2e.txt` 與 `sim.txt`（可能是 UTF-16）。

- 手機：E2E 只模擬 375 寬度。請使用者用真的手機登入、拍照點檢、上傳，確認照片有出現而且方向正確。
- 效能：看 `sim.txt` 最後的「中位數／最慢」。`qcm-v3` 只有半顆 CPU，數字不能當成 VM 的速度。

## 第 4 步：正式環境 Smoke（唯讀）

打包與更新照 `DEPLOY.vm.md`。更新前先備份資料庫與照片。完成後請使用者執行第 2 步的 `smoke.ps1`，網址換成 `http://<VM IP>:8080`。除了登入與登出，它只讀取資料。

再請使用者在 VM 確認 `docker compose ps` 三個服務都是 `healthy`，並開幾頁看畫面。不匯入、不拍照、不新增紀錄。

## 判讀失敗

先看測試程式與伺服器紀錄，重現後才下結論；沒有查證的原因要說是推測。

| 現象 | 先查什麼 |
|---|---|
| 500「Container suddenly disconnected」 | 後端 keep-alive 比代理短。`docker-entrypoint.sh` 要有 `--timeout-keep-alive 3600` |
| 存檔 503「這條線正在匯入或有其他人在存檔」 | 排隊超過 30 秒的設計行為，資料沒有寫入。偶發可接受，要回報次數與存檔時間 |
| 維修 409 | 序號重複。模擬的序號帶有執行時間，出現就要查 |
| 對帳少筆 | 等全部存檔請求結束再對一次；還是少才是遺失資料，屬於嚴重問題 |
| Excel 時間多 8 小時 | v2.62 之前匯入的資料，要清空後重新匯入 |
| E2E「按了沒反應」 | 先確認點擊有沒有落在按鈕上、請求有沒有送出；同時打包映像等吃 CPU 的工作會讓它更容易發生 |
| 只有重跑才失敗 | 測試假設了乾淨的資料庫。用 `local-e2e.sh` 重現，修測試的選取方式，不放寬檢查 |

已知未修（不算新問題）：見 `spec.md` §66「已知未修」。

測不到的：真的手機與相機、VM 的 nginx＋PostgreSQL 整套、慢速網路、長時間運轉、真實資料量。回報時要說，不要保證零錯誤。

## 回報

用繁體中文，先說能不能進下一步，再列：每一步通過／失敗數、失敗的原因與是否已查證、沒有測到的部分、需要使用者決定的事。

測試結束後問使用者要不要清掉測試帳號與假資料。只能動上面 17 個帳號與 `WJn-SIM-L1`，其他帳號與線別都是使用者的。
