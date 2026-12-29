# 瀏覽器 E2E 測試（模擬 WJ1～WJ8 使用者）

用真的 Chrome（無頭模式）模擬各廠、各角色的使用者，找出上線前會出現的錯誤。
只用 Node 內建的 `fetch` 與 `WebSocket` 透過 Chrome DevTools Protocol（CDP）驅動瀏覽器，
**不需要安裝任何套件**（沒有 Playwright、沒有 Puppeteer，也不會 `npm install` 或 `npx` 下載）。

## 執行

```
node frontend/e2e/run.mjs
```

前置條件：

- Node 24（內建 `fetch`、`WebSocket`）
- Python 3.13，且 `backend` 的相依套件已安裝（後端與假資料產生器都用到）
- 已安裝 Chrome：`C:/Program Files/Google/Chrome/Application/chrome.exe`
- 本機 `8013` 與 `9333` 埠沒有被占用（被占用時會直接中止，不接管別人的程式）
- `frontend/node_modules` 已存在（使用其中的 `typescript` 與 `vite`，不呼叫 `npx`）

完整執行約 4 分鐘（依機器負載）。最後會印出 `PASS 名稱`、`FAIL 名稱 - 細節` 與摘要，
有任何 FAIL 時以非零代碼結束。

## 對測試環境（qcm-v3）執行

設定 `E2E_BASE`（網址）、`E2E_ADMIN_USERNAME`、`E2E_ADMIN_PASSWORD`、`E2E_PASSWORD`（測試帳號共用密碼）後執行同一個指令。
不建置前端、不啟動後端，每頁多等 1.5 秒。只接受本機或 `qcm-v3.*.workers.dev`，**不可對正式環境執行**（會建帳號、寫入假資料）。
WJ8 要先沒有資料；跑過一次後 WJ8 已匯入，測試 2 只有第一次有效。
多人模擬：設定 `QCM_ADMIN_USERNAME`、`QCM_ADMIN_PASSWORD`、`PRODSIM_PASSWORD`、`PRODSIM_REMOTE=1`，
執行 `python -m tests.prodsim.simulate --url <網址>`。

## 會做什麼

1. **準備**：在暫存目錄產生 WJ1～WJ8 的假數據庫 Excel（`lib/make_workbooks.py`，沿用 `backend/tests/prodsim/workbook.py`）。
2. **建置**：`tsc -b` 與 `vite build`，輸出到暫存目錄 `dist`，**不寫入 `frontend/dist`**。
3. **後端**：`python -m uvicorn app.main:app` 於 `127.0.0.1:8013`，資料庫、資料目錄、靜態檔都指向暫存目錄，
   管理者與 JWT 密鑰是本測試用的假值。
4. **造種子資料**：建立超級管理者以外的帳號（每廠一位廠管理者、一位一般使用者，另有一位管理層），
   並匯入 WJ1～WJ7 的假資料。**WJ8 刻意不匯入**，用來測「沒有資料的廠」。
5. **Chrome**：獨立 `user-data-dir`、除錯埠 `9333`。每個「使用者」是一個獨立的 browser context（cookie 互不影響）。
6. **測試**（`tests/`）：
   - `01-login.mjs`：錯誤密碼提示、正確登入、登出、登出後直接開頁面、cookie 被刪後重新導頁。
   - `02-empty-plant.mjs`：WJ8 一般使用者打開 `App.tsx` 裡每一條路由（路由清單直接從原始碼讀出）。要有訊息、不空白、沒有原始錯誤字。
   - `03-role-sweep.mjs`：超級管理者、廠管理者、一般使用者、管理層各自打開每一條路由（1440×900），
     主要頁面再用 375×812 跑一次。每頁檢查：未捕捉例外、`console.error`、5xx、`#root` 有內容、沒有橫向捲動。
   - `04-isolation.mjs`：WJ1～WJ7 的一般使用者同時上線，頁面文字不可出現其他廠的站別前綴（`WJm站`），
     並且要看得到自己廠的站別（否則判定無效）。
   - `05-flows.mjs`：真實操作（用 DOM 操作，不直接打 API）：
     a. 廠管理者 WJ8 用「匯入資料」上傳 Excel（`DOM.setFileInputFiles`）；
     b. 一般使用者新增維修紀錄（用 API 對帳筆數）；
     c. 拍照點檢上傳一張照片；
     d. 製程清單的下一頁、上一頁；
     e. Level 3 的「匯出 Excel」連結回傳 200；
     f. 雙擊「儲存」只建立一筆（用 API 對帳）。
   - `06-offline.mjs`：用 CDP `Fetch` 攔截 API，模擬 500（回傳與真伺服器相同的純文字）、403 與斷線。
     A 攔截資料 API：頁面要有訊息、不空白、不能有原始錯誤字；
     B 連登入狀態檢查 `/api/v1/auth/me` 一起攔截：顯示錯誤與「重試」，不可跳回登入頁；
     C 取消攔截後重新整理，資料要再次載入；
     D 登入時讀帳號失敗要顯示訊息、匯入後讀帳號失敗不可登出（用 WJ2 重新匯入）、403 才回登入頁；
     E 只讓一支 API 失敗：該區塊顯示錯誤與重試，不可看起來像 0 次／沒有資料，按重試可恢復。
     錯誤畫面會以 1440 與 375 寬各存一張到暫存目錄 `shots`。

   - `07-load-errors.mjs`：換篩選後讀取失敗要藏起舊資料並可重試、舊篩選的慢回應不蓋掉新結果、
     使用者管理與其他顯示載入錯誤的頁面／區塊都有「重試」且保留篩選與已輸入內容、重試不重送任何儲存請求。
     設備庫與客訴在測試資料中沒有內容，用假回應。

測試的分階段：階段一（1～4）彼此獨立、同時跑；階段二（5、6）會寫入資料，等階段一結束後才跑；階段三（7）等寫入做完才跑。

## 結果怎麼看

- `PASS` 代表檢查通過。`FAIL` 的細節一行印出實際看到的文字或狀態碼。
- **FAIL 不代表測試寫錯**：本測試遇到的 FAIL 已逐一確認是應用程式的缺陷，測試本身沒有被放寬。
  若要修測試，請先重現並確認是測試錯（例如選擇器、等待時間），不要為了通過而刪除或弱化檢查。
- 401／403／404 由應用程式自己處理的回應，瀏覽器會在 console 記一行 `Failed to load resource`；
  這類訊息不算缺陷，會被歸類為 expected，不計入 FAIL。
- 截圖不會寫進 repo，只存到暫存目錄。

## 清理

不論成功或失敗，`finally` 都會關閉 Chrome 與後端（以 `taskkill /T /F` 依 PID 結束整棵程序樹）。
暫存目錄（預設 `…/scratchpad/e2e-agent`，可用環境變數 `E2E_TEMP` 改）保留 log 與資料庫，供除錯。

## 檔案

- `run.mjs`：入口
- `lib/cdp.mjs`：CDP 驅動（browser context、分頁、點擊、輸入、檔案上傳、攔截、事件收集）
- `lib/env.mjs`：建置、後端、Chrome、造種子資料、清理
- `lib/intercept.mjs`：API 攔截（失敗、假回應、延遲）與錯誤畫面截圖
- `lib/helpers.mjs`：路由清單、登入後的分頁、頁面問題收集、API 對帳
- `lib/make_workbooks.py`：產生假 Excel
- `tests/01-login.mjs` … `tests/07-load-errors.mjs`：各測試模組

## 限制

- 只跑 Chrome 無頭模式、單一作業系統（Windows），沒有跨瀏覽器測試。
- 「訊息是否合理」的判斷是規則式的（有訊息、不空白、無原始錯誤字），不是語意判斷。
- 假資料是合成的（`workbook.py` 產生），不代表真實現場資料量與格式的全部變化。
- 攔截測試模擬 500、403、斷線與單一 API 失敗與舊請求晚到，沒有模擬逾時。
- 拍照與匯入檔案用的是合成的 1×1 PNG 與假 Excel。
- 同時上線只到「WJ1～WJ7 一般使用者各一人」的瀏覽器層級，沒有壓力測試（壓力測試見 `backend/tests/prodsim`）。
