# CNE WJ1 DCS 品控力風險智控平台 — 開發規格書 v2.0（qcm-system-v3）

> 規格驅動開發（SDD）：本文件是唯一事實來源。程式碼必須符合本文件；若實作時發現本文件有誤，先改本文件再改程式碼。
>
> 文件狀態：**已鎖定，可開工**（D-01~D-04 已決議，見 §11）
> 最後更新：2026-12-31
>
> v1.1 變更：新增 §2.5 偵測方式字典、§3 等級生命週期（維修驅動的等級升降）、§5 事件帳本資料模型。
> v1.3 變更（實作後回填）：修正 KPOV 筆數為 244、移除不存在的「未評估」計數、現況等級改為應用層推算、
> 修正「惡化中／已改善」的計數定義。
> **v1.4 變更（實作後回填，2026-10）**：資料來源改為 `數據庫-1008／1011.xlsx`（含 OP 人工站、客訴報表、PCN／ECN、
> 高風險項點檢）；IMPROVE 生效時間改用修護報表「改善時間」；新增期間篩選（天／週／月／年）、
> 象限圖「期初 → 現在」、站別柱狀圖、站別風險地圖、措施表、緊急措施分類、Level 3 點檢監控與拍照點檢、
> 客訴回饋清單與製程異常清單、側邊導覽；移除口徑切換。**新功能的規格集中在 §13**，
> 前面各節中被取代的條文以「⚠ v1.4」標註。
> **v2.0 變更（qcm-system-v3，2026-10-20）**：資料來源改為 `數據庫-1019.xlsx`（**只支援 1019 版，不再相容 1008／1011 測試**）；
> 修護報表與客訴報表新增**緊急措施**與 8D 區塊；措施表的緊急措施／長期措施改讀新欄位、措施層別一律讀 Excel（移除手動分類）；
> 8D 明細側欄；高風險項點檢改為 KPIV(x) 點檢內容與管控等級、「開線/班」每班一次；點檢紀錄不可刪除；
> 側邊導覽改名；總覽頁暫時拿掉整線 Layout；部署目標改為 Cloudflare（Containers＋R2，SQLite 由 Litestream 備份）。**v2.0 規格集中在 §14**，被取代的條文以「⚠ v2.0」標註。
> **v2.1 變更（2026-10-26，RBAC）**：新增登入（系統自建帳號＋JWT）與三種角色（最高權限管理者／廠管理者／一般使用者），
> 資料依廠（WJ1～WJ8）隔離；匯入檔名改為 `廠-產品廠-線別-數據庫-月日.xlsx`，同一個廠可有多條線、每條線各自保留生效資料；
> 部署目標為 VM 與 Zeabur（v2.74 起不再部署到 Zeabur，見 §78）（Cloudflare 程式共用，登入設定為選用 secret）。**規格集中在 §15**。
> **v2.2 變更（2026-10-26，總覽廣播）**：總覽頁頂端新增廣播列（Level 3 個數變化、當班點檢次數、站別等級提升）。**規格見 §16**。
> **v2.3 變更（2026-10-26，完成期限與清單篩選）**：製程風險管理、客訴案件管理移除關鍵字搜尋，改為發生時間／機種（客訴為客戶）／站別／KPOV／改善時間篩選；上方新增預計完成與逾期圓餅（逾期依 8D 預計 vs 實際完成，分 7 天內、7–14 天、14 天以上），逾期以紅色標示。**規格見 §17**。
> **v2.4 變更（2026-10-26，點檢看板趨勢）**：點檢看板站別卡片上方新增左右兩半：每日異常次數＋漏點檢數折線、KPIV 點檢內容異常分布圓餅。**規格見 §18**。
> **v2.5 變更（2026-10-26，匯入歷史點檢數量）**：點檢看板新增最高權限管理者專用的「匯入歷史點檢數量」，重新部署後補回站別卡片的正常／異常次數（不建立點檢紀錄）。**規格見 §19**。
> **v2.28 變更（2026-11-26，風險優先分數）**：Level 2／3 的 KPOV 依嚴重度、實際發生（維修／客訴）、管理執行（點檢／改善逾期／PCN）加權成 0–100 分，產生「本週優先處理清單」，每筆列出上榜原因；權重全廠共用一套，管理者在「風險權重設定」調整（先預覽清單變化再儲存）；每週存清單快照；「主管成對比較」累積主管判斷，以網格搜尋建議權重。**規格見 §33**。
>
> **v2.29 變更（2026-11-28，Excel 填寫檢查）**：新增「Excel 填寫檢查」頁，上傳數據庫 Excel 後以正式匯入程式匯進暫存資料庫（不動正式資料），依功能列出缺哪些欄位、在第幾列、怎麼補；登入的人都能用。**偵測方式字典改為全廠固定、系統內建**，各廠 Excel 不必再放。匯入順帶修正：日期接受「2025.12.01」寫法、品控力等級「Level1／level 1」不再算不一致、警告的列號改以 Excel 實際列號為準。**規格見 §34**。
> **v2.30 變更（2026-12-05，AI 風險助理試用）**：新增「AI 風險助理（試用）」頁：一個只能讀資料的 Agent（Google Gemini），用六個唯讀工具查本週清單、快照差異、等級異動、客訴、維修與點檢統計，回答「本週上榜原因」與自由提問；工具白名單與參數檢查（L2）、回答數字與工具資料逐一比對（L1）、每次執行完整留紀錄；送給模型的資料不含客戶名稱、負責人與產品序號。只有設定 `QCM_AGENT_GEMINI_API_KEY` 的環境啟用（Cloudflare 另開測試環境 `qcm-v3-agent`），正式環境不變。**規格見 §35**。
> **v2.36 變更（2026-12-19，設備參數等級庫）**：選單新增「設備參數等級庫」，下有「參數等級管理」（KPIV 參數管理分級盤查 1～5 級，依產品廠／SPU／線別篩選，頂端為各級設備台數）與「品控力模組」（設備庫盤點：以小y／大Y 偵測度重算品控力等級，和盤點表填的等級比對，不採用填寫值）。兩份 Excel 由最高權限管理者或該廠廠管理者在各子頁上傳，整份取代並留版本紀錄。既有 Level、風險與點檢不變。**規格見 §41**。
> **v2.37 變更（2026-12-20，8D 在系統上新增與修改）**：製程風險管理與客訴案件管理的明細側欄，8D 可在系統上直接修改，Excel 沒填 8D 的紀錄也能新增。登入者都能改，每次修改留紀錄；系統修改為準，重新匯入 Excel 不會蓋掉，可一鍵還原成 Excel 的值。品質管控力依偵測度自動算，只影響 8D 明細（總覽、象限圖與等級事件不變）；完成率、逾期與結案率跟著修改後的完成時間與改善判定。**規格見 §42**。
>
> **v2.38 變更（2026-12-20，在系統上新增維修與客訴紀錄）**：製程風險管理與客訴案件管理各加「＋ 新增」按鈕，必填最少（維修：序號、測試時間、KPOV×設備；客訴：日期、客戶、KPOV×設備），存檔後直接接著填 8D。系統新增的維修和 Excel 的維修一樣影響 KPOV 等級（新增與刪除都重算）。登入者都能新增；新增者本人或管理者可刪除。之後 Excel 也有同一筆時標「待決定」，由新增者本人或管理者在明細選擇以系統或 Excel 為主。**規格見 §43**。
> **v2.39 變更（2026-12-21，模塊頁、管理層角色與管理層看板）**：登入後先到模塊頁，選模塊再進去，左側選單只列該模塊的頁面；沒有權限的模塊照樣顯示但鎖住並說明需要什麼權限。新增「管理層」角色（全部廠區、只能看，後端統一擋寫入）。新增管理層看板：全公司 → 廠區 → 產品廠 → 線別的風險佔比（目標 20%）、高風險與改善、8D 完成率，比上期與近 12 個月趨勢。AI 風險助理改為只開放最高權限管理者。**規格見 §44**。
> **v2.43 變更（2026-12-23，模塊頁頁首）**：頁首改為藍底的 Delta logo｜品質風險智控平台，加上地區（目前只開放華東）；拿掉「今日需要關注」與「各線資料更新時間」，只留 6 個模塊。**規格見 §48**。
>
> **v2.77 變更（2026-12-31，一次性清除產線資料）**：設定環境變數 `QCM_PURGE_LINES` 後，啟動時清掉 WJ1～WJ8 的產線資料、保留帳號；同一個代號只執行一次。**規格見 §81**。
> **v2.78 變更（2026-12-31，點檢異常觸發 Block）**：1pcs停線清單裡的項目點檢異常也會產生 Block，下一次點檢正常就解除；不算製程件數。**規格見 §82**。
> **v2.79 變更（2026-12-31，氣泡圖只留製程維修）**：總覽氣泡圖拿掉單純 Level 3 的泡泡，只留製程維修進來、短期對策還沒填完的，改名「製程維修待處理氣泡圖」。**規格見 §83**。
> **v2.80 變更（2026-12-31，模塊頁順序）**：模塊頁 SQA 與 VQA 對調。**規格見 §84**，取代 §69 的順序。
> **v2.81 變更（2026-12-31，DQA 選單）**：DQA 只留總覽、新機種製程風險管理（子分頁：高風險項參數設定、Issue log）、1pcs停線清單。**規格見 §85**，取代 §79 REQ-DQA-01 的選單。
> **v2.83 變更（2026-12-31，DQA 開放上傳）**：DQA 可以上傳和 MQA 同格式的「數據庫」Excel，各頁都能看也能編輯；兩邊資料完全分開。Issue log 仍是「規劃中」。**規格見 §87**，取代 §79 的空白模式。
> **v2.82 變更（2026-12-31，VQA 選單）**：VQA 放三頁：關鍵供應商SPU全製程管理、關鍵材料SPU管理、KPOV/KPIV 高風險項管理，內容都是「規劃中」。**規格見 §86**。
> **v2.76 變更（2026-12-30，選單調整與客訴案件維護）**：製程風險管理移到總覽下面；「Level 3＋設備參數等級設定」改名「高風險項參數設定」；SQA 新增空白的「客訴案件維護」頁；模塊頁卡片回到上一版的大小（2026-12-31）。**規格見 §80**。
> **v2.75 變更（2026-12-30，DQA 空白模塊）**：DQA 不再是「規劃中」，頁面與選單同 MQA，但沒有任何資料，也還不能新增或匯入。**規格見 §79**，取代 §69 REQ-SIX-01、REQ-SIX-05 中 DQA 的部分。
> **v2.74 變更（2026-12-30，部署環境）**：部署環境只保留本機電腦、Cloudflare、公司內網 VM，拿掉 Zeabur。**規格見 §78**，取代 §10.3 等章節提到 Zeabur 的內容。
> **v2.73 變更（2026-12-30，拍照點檢選「全部」機種）**：拍照點檢的機種可以選「全部」，一次點檢這條線的所有機種。**規格見 §77**。
> **v2.72 變更（2026-12-30，登入頁背景與填寫欄位底色）**：登入頁加管制圖背景；填寫畫面的欄位名稱與表頭改為淺藍底。**規格見 §76**。
> **v2.71 變更（2026-12-30，1pcs停線清單）**：高風險項 KPOV 清單管理新增「1pcs停線清單」頁，由各廠管理者在頁面上維護。**規格見 §75**。
> **v2.70 變更（2026-12-30，點檢項目設定）**：點檢項目改在系統裡維護（等級、頻率、班別、機種），以系統設定為準；拍照點檢要先選機種。**規格見 §74**，取代 §13.9 REQ-CHK-01 每次匯入重建的規則。
> **v2.69 變更（2026-12-30，Delta 看板歷程、氣泡與機種篩選）**：Delta 層的下方圖表橫軸改為時間；短期對策填完後氣泡馬上消失；總覽篩選加機種。**規格見 §73**，取代 §57 的部分圖表與 §71 REQ-BUB-01 的對應內容。
> **v2.68 變更（2026-12-30，製程件數與客訴筆數只算未處理）**：「製程件數」改為 Block 未解除的維修筆數，「客訴筆數」改為短期對策還沒下完的客訴筆數，都不隨期間改變。**規格見 §72**，取代 §67。
> **v2.67 變更（2026-12-30，氣泡圖跟著 Block）**：Block 未解除的 KPOV 一定出現在氣泡圖並排最前面；泡泡拿掉 Level 文字與底色，邊框改為現況 Level 的顏色。**規格見 §71**。
> **v2.66 變更（2026-12-30，1pcs 異常 Block）**：Level 1／3 的 KPOV 發生維修不良時，總覽廣播釘住一列 Block、站別風險地圖加「Block N」，短期對策的內容與執行日期都填才解除；維修的新增與編輯畫面都可以填短期、長期對策。**規格見 §70**。
> **v2.65 變更（2026-12-30，六大模塊）**：模塊頁改為 DQA、MQA、VQA、SQA、系統管理、AI 助理六大模塊；設備風險管理與高風險項目管理中心併入 MQA，客訴移到 SQA，品控力模組與本週優先處理清單從選單拿掉。**規格見 §69**，取代 §45 REQ-OV-06、§56 REQ-SN-02／03、§59 REQ-MN-01／03 的模塊與選單。
> **v2.64 變更（2026-12-29，維修自動判定）**：Excel 匯入的維修，編輯 8D 時也由公式自動判定，與新增維修相同；Level 0～2 不必填監控方式就能判定。**規格見 §68**，取代 §62 的對應內容。
> **v2.63 變更（2026-12-29，總覽製程件數）**：「製程件數」改為全部維修筆數，與製程風險管理的總數相同。**規格見 §67**，取代 §49 REQ-FOC-02 的算法。
> **v2.62 變更（2026-12-29，上線前測試與修正）**：多人同時使用不再出錯或遺失資料、Excel 時間不再多 8 小時、載入失敗不再顯示成 0；新增併發、廠區隔離、前端單元與瀏覽器 e2e 測試。**規格見 §66**。
> **v2.61 變更（2026-12-28，設備參數點檢）**：「高風險項點檢」沒有 KPOV 編號的設備參數列不再被略過。**規格見 §65**。
> **v2.60 變更（2026-12-28，小調整）**：側邊欄選單方塊改為圓角；地區順序改為華東、華南、華西、台灣，其餘不變（§48 REQ-HD-02 已更新）。
> **v2.59 變更（2026-12-28，站別柱狀圖放回總覽）**：象限圖與站別風險地圖之間放回「站別 Level 分佈」堆疊柱狀圖。**規格見 §64**。
> **v2.58 變更（2026-12-28，紀錄下載 Excel）**：製程風險管理、客訴案件管理新增「下載 Excel」，不含等級歷程。**規格見 §63**。
> **v2.57 變更（2026-12-28，新增維修紀錄的判定公式）**：x 管控等級、管理解判定、對策項目有效性判定、改善判定改由公式自動帶出。**規格見 §62**。
> **v2.56 變更（2026-12-27，匯入歷程）**：表格的筆數只留 KPOV、維修紀錄、客訴，其餘筆數與警告改在「明細」看。**規格見 §61**。
>
> **v2.55 變更（2026-12-27，據點地圖）**：開放據點的圓點不再顯示數字，外圍改為發亮效果。**規格見 §60**。
>
> **v2.54 變更（2026-12-26，選單調整）**：「本週優先處理清單」移到全製程品質風險管理、客訴案件管理下方；「Excel 填寫檢查」改名「匯入自查」；系統管理選單重新排序。**規格見 §59**。
>
> **v2.53 變更（2026-12-26，總覽放回 Level 3 項目點檢監控）**：廠區以下的總覽在「Level 3 點檢」下方恢復「Level 3 項目點檢監控」表。**規格見 §58**，取代 §45 REQ-OV-05 中移除該表的部分。
>
> **v2.52 變更（2026-12-26，總覽全公司層操作調整）**：篩選的 CNE 改名 Delta；六張數字卡改為高風險項目數、高風險佔比、等級惡化數、高風險項目異常率、高風險項目漏點率、異常改善結案率，點卡片帶出 WJ1～WJ8、再點廠區看數量；每月趨勢改為 8 廠折線圖，維修與客訴都能帶出前 5 名 KPOV。**規格見 §57**，取代 §51 的 REQ-CNE-02 趨勢與 KPOV、REQ-CNE-03、REQ-CNE-05。
>
> **v2.51 變更（2026-12-26，側邊選單與模塊名稱）**：側邊選單改為藍底白字方塊加圖示，子分頁用箭頭線連接；模塊「設備參數等級管理」改名「設備風險管理」、「點檢控制中心」改名「高風險項目管理中心」並改顯示高風險項目數；高風險點檢看板拿掉「設備參數管理等級（KPIV）」；設備參數 5 級顏色改成和 4 級相同。**規格見 §56**。
>
> **v2.50 變更（2026-12-26，高風險點檢看板四張圖）**：異常與漏點檢拆開，改為高風險點檢異常趨勢、高風險異常項目分布、高風險漏點檢趨勢、高風險漏點檢項目分布四張圖；模塊頁系統管理卡片拿掉最近匯入日期。**規格見 §55**。
>
> **v2.49 變更（2026-12-24，原因分析風險欄位、Level 3 高風險項目管理）**：維修與客訴的原因分析加風險排查、風險判定、風險區間、產品數量、風險評估、處理方式、完成時間；選單「Level 3 管理」改為「Level 3 高風險項目管理」，下分「Level 3 管理」與「高風險點檢看板」。**規格見 §54**。
>
> **v2.48 變更（2026-12-24，新增維修紀錄頁調整）**：KPOV × 設備移到原因分析並改為點了才展開的下拉；拿掉短期、長期對策與處理對策；基本資料加站別、不良代碼等欄位與照片；改善對策改為一個對策內容對應一位責任人，可加多組與照片；區塊標題加粗。**規格見 §53，取代 §43、§47 中的對應部分**。
>
> **v2.47 變更（2026-12-24，拍照點檢 API 對外呼叫）**：`POST /check-inspections` 新增選填的設備名稱 `equipment_name`；Swagger 上的 snake_case 欄位名稱改為真的可用（先前照文件呼叫會 422），舊的 camelCase 照收。**規格見 §52**。
>
> **v2.46 變更（2026-12-23，總覽 CNE 層改為各廠彙總）**：總覽選 CNE 時整頁換成 WJ1～WJ8 的彙總版面：六張數字卡、可拖拉縮放的據點地圖、柱狀圖與長條圖；廠區、產品廠、線別維持原畫面。沒有資料的廠顯示 0。**規格見 §51**，取代 §45 在 CNE 層的版面。
>
> **v2.45 變更（2026-12-23，製程與客訴頁三個圓餅）**：製程風險管理、客訴案件管理上方改為完成率（結案率）、逾期、KPOV 分布三個圓餅；篩選列拿掉日期，排成一列。**規格見 §50**，取代 §17 REQ-DUE-03、05 的版面。
> **v2.44 變更（2026-12-23，總覽數字卡與氣泡圖）**：製程件數與氣泡圖只算「惡化中＋Level 3」的項目，泡泡改寫 Level＋KPOV 中文名稱，拿掉底色，數字置中。**規格見 §49**，取代 §45 的對應內容。
>
> **v2.42 變更（2026-12-22，新增紀錄與編輯 8D 改全螢幕、對策照片）**：新增維修／客訴與編輯 8D 都改為全螢幕填寫，8D 依報表表頭的分組表格填；短期、長期對策可加照片。**規格見 §47**。
>
> **v2.41 變更（2026-12-22，模塊頁改版）**：模塊頁加上深藍橫幅與產線圖，卡片只留放大的標題與一個關鍵數字，下方新增「今日需要關注」與「各線資料更新時間」。**規格見 §46**。
>
> **v2.40 變更（2026-12-22，總覽改版）**：不再有獨立的管理層看板，統一在「總覽」以 CNE（全公司）› 廠區 › 產品廠 › 線別 四層篩選呈現，只有管理層與最高權限管理者看得到 CNE；象限圖只留現況數字，右側改為製程件數、客訴筆數與 Level 2＋3 氣泡圖（小y × 大Y），站別風險地圖選到線別才顯示，最下方為 Level 3 點檢的異常率、漏檢率與異常項目；拿掉客訴／製程柱狀圖、站別 Level 分佈、等級異動總覽與趨勢、Level 3 項目點檢監控。「製程線別品控力」只留 4 頁，本週優先處理清單、KPOV 字典、Excel 填寫檢查移到「系統管理」。**規格見 §45**。
> **v2.35 變更（2026-12-18，總覽版面美化）**：總覽右側「等級異動總覽」加上 Level 0～3 氣泡圖（面積＝KPOV 個數、顏色同象限圖、滑過或點選顯示期初→現在）；期間內沒有高風險時改列已改善前 3 筆，下方加「Level 3 待處理」前 3 筆（含設備參數等級）；右欄不再拉到和左欄等高。站別柱狀圖（客訴、製程、站別 Level 分佈）改為顏色堆疊、柱子加寬、柱上不標數字（滑過看各 Level 個數）。不改後端與 API。**規格見 §40**。
> **v2.34 變更（2026-12-17，設備參數管理等級）**：點檢看板新增「設備參數管理等級（KPIV）」：Level 3 點檢項目所用設備的參數屬於 1～5 級中的哪一級，以及整線盤查表；Level 3 管理頁與其匯出、總覽的「Level 3 項目點檢監控」也加上這個等級。資料來自數據庫 Excel 的「KPIV 參數管理」分頁，**上線後需重新匯入一次**。Level、風險評分與點檢完成率不變。**規格見 §39**。
> **v2.33 變更（2026-12-17，Level 3 管理頁）**：一般選單新增「Level 3 管理」（`/level3`，登入者都能用）：以表格列出這條線現況為 Level 3 的項目，每項可上傳一張不良圖片，可匯出 Excel。Level 計算不變。**規格見 §38**。
> **v2.32 變更（2026-12-16，KPOV 總表匯入頁與字典頁）**：新增兩個頁面。系統管理的「KPOV 總表」（`/admin/kpov-master`，只有最高權限管理者）：選檔預覽差異後才匯入；一般選單的「KPOV 字典」（`/kpov-dictionary`，登入者都能用）：搜尋、篩選、看目前這條線的使用狀況。**規格見 §37**。
> **v2.31 變更（2026-12-16，KPOV 字典）**：新增全公司共用的 KPOV 主檔（來源為「CNE製程單元产品KPOV库汇总表」，2,679 個編號）：主檔表、最高權限管理者專用的匯入（先比對差異、保留版本）、搜尋 API（簡繁體通用，附目前這條線的使用狀況與 Level）。只有後端，尚無頁面；各線的 Level、維修對應、風險評分與 Excel 匯入不變。**規格見 §36**。
> **v2.27 變更（2026-11-25，移除 AR 掃碼點檢、安全標頭）**：AR 掃碼點檢（AR 掃描頁、AR 設備管理、`/api/ar/*` 設備與點檢 API、A-Frame／AR.js 套件與 marker 圖檔）整個移除，舊 AR 點檢紀錄保留在資料庫；所有回應加上瀏覽器安全標頭（nosniff、Referrer-Policy、X-Frame-Options、Permissions-Policy、CSP 先以 Report-Only 觀察）。**規格見 §32**。
> **v2.26 變更（2026-11-24，點檢頻率下拉與每日一次）**：數據庫範本「高風險項點檢」的點檢頻率改為下拉選單（每班一次／每 1、2、4 小時／每日一次）；新增「每日一次」：只算當天第一班。**規格見 §31**。
> **v2.25 變更（2026-11-24，多廠站別與產線設定）**：站別風險地圖不再寫死 PM1 的 18 站，改由該資料集的 KPOV 庫產生；PM1 的現場名稱、站序對調、設備ID 修正、人工站預設對照與別名只套用在 WJ1-DCS-PM1；點檢頻率讀不懂時匯入提出警告；新增管理頁「產線設定」：班別（帶生效日）、點檢起算日、不生產星期、站別現場名稱與順序每條線各自設定；瀏覽器分頁標題依目前的廠別顯示。**規格見 §30**。
> **v2.24 變更（2026-11-18，站名與站序）**：站名改用現場名稱，鎖保險絲／鎖軟銅排2 取消對調（鎖保險絲在前），柱狀圖與風險地圖同步。**規格見 §29 REQ-ORD-04**。
> **v2.23 變更（2026-11-16，站序調整）**：站別柱狀圖的站序對調兩組（鎖銅排1 在鎖銅排2 前、鎖Fuse 在鎖銅排3 前），站別風險地圖的卡片順序改為跟柱狀圖 X 軸由左而右一致；地圖上「維修 N／客訴 N」標籤改為紅字。**規格見 §29**。
> **v2.22 變更（2026-11-15，站別 Level 分佈／風險地圖基準與現況切換）**：「站別 Level 分佈」標題列加「基準／現況」切換，同時控制下方站別風險地圖的卡片底色，兩邊永遠一致；現況全線加總等於四象限（不篩選）的現況分佈。**規格見 §28**。
> **v2.21 變更（2026-11-12，製程柱狀圖現況檢視）**：首頁製程柱狀圖加切換「發生當時（維修筆數）／現況（KPOV 項數）」；現況檢視各站加總等於四象限的現況分佈。**規格見 §27**。
> **v2.20 變更（2026-11-12，刪除維修紀錄）**：製程風險管理的維修明細新增管理者專用「刪除維修紀錄」，刪除後立即以剩下的維修與 PCN 重算等級（在 Excel 刪列再匯入不會移除累積的舊紀錄）。**規格見 §26**。
> **v2.19 變更（2026-11-12，PCN 計入現況）**：PCN 紀錄的「切入後」小y／大Y 視為一筆等級異動事件（生效日＝切入時間），與維修事件依日期排序，現況取最後一筆；四象限、風險地圖、Level 分佈、等級異動總覽與時間軸都連動。**規格見 §25**。
> **v2.18 變更（2026-11-12，維修對不到 KPOV 庫的警告）**：修護報表的（KPOV 編號, 設備ID）在 KPOV 庫找不到時，匯入警告逐筆列出（這些維修算不出 Level，製程清單顯示 －）。**規格見 §24**。
> **v2.17 變更（2026-11-10，客訴產品序號、點檢結果篩選）**：客訴報表的序號欄可填 13 碼英數產品序號（例 IOV25C75081W0）；點檢看板的點檢紀錄新增「點檢結果」篩選（全部／正常／異常）。**規格見 §23**。
> **v2.16 變更（2026-11-10，匯入歷程頁、線別標籤去底色）**：系統管理新增「匯入歷程」頁，每次匯入數據庫 Excel 都留一筆紀錄；頁首線別標籤拿掉底色；點檢看板起算日改為 10/21。**規格見 §22**。
> **v2.15 變更（2026-11-10，總覽與點檢看板調整）**：① 頁面標題與線別標籤字放大加深；② 站別風險地圖底色改為「站別 Level 分佈」該站出現過的最高 Level；③ 點檢看板的起算日改為 10/21（原 10/27），異常次數、分布與站別卡片也從起算日算，新增「不含星期日」勾選（預設勾）；④ 製程頁加完成率、客訴頁加結案率（左），圓餅移到右邊；⑤ 點檢紀錄加「異常說明」「緊急措施」兩欄，緊急措施可填寫並儲存。**見 §13.7 REQ-RISK-02、§14.4 REQ-V2-CHK-05、§17.1 REQ-DUE-05、§18.1 REQ-CHT-06**。
> **v2.14 變更（2026-11-10，表頭不分簡繁體）**：1106 版數據庫的「KPOV-by 站」表頭整列變成簡體（站别、设备ID、小y侦测度…）、「高風險項點檢」反而變成繁體（KPOV 編號），匯入因對不到欄位而失敗（舊版映像則把 KPOV 編號讀成空白，只剩 18 筆）。表頭比對改為不分簡繁體、忽略空白。**見 §6 REQ-IMP-02**。
> **v2.13 變更（2026-10-29，Windows 安裝版）**：新增 `desktop/`，產生單一安裝檔 `QCM-Setup.exe`：裝在產線網的一台 Windows 主機上，不需要 Docker、Python 或外網，平板以瀏覽器連這台主機拍照上傳。後端在設定 `QCM_STATIC_DIR` 時直接提供前端。**規格見 §21**。
> **v2.12 變更（2026-10-28，漏點檢排除試運行、週日與沒開線的班）**：漏點檢自 2026-10-27 起算（之前為試運行）；星期日、以及整班沒有任何點檢紀錄的班別不算漏點檢。**見 §18.1 REQ-CHT-05**。
> **v2.11 變更（2026-10-28，匯入的點檢也算進漏點檢時段）**：點檢時段內有匯入的歷史點檢就不算漏點檢；起算點維持第一筆拍照點檢所在的班（正式系統為 10/21）。**見 §18.1 REQ-CHT-02**。
> **v2.10 變更（2026-10-28，匯入歷史點檢數量可勾選覆蓋）**：匯入對話框新增「覆蓋」勾選，勾選時先清除這條線先前匯入的數量，再以這份檔案為準。**見 §19 REQ-CNT-07**。
> **v2.9 變更（2026-10-28，匯入去重只比對卡片有算到的拍照點檢）**：點檢內容改版後，舊文字的拍照點檢不會出現在卡片與趨勢圖，但匯入歷史點檢數量時仍被當成重複而略過，造成數量對不上；改為只比對目前點檢項目底下的拍照點檢。**見 §19 REQ-CNT-04**。
> **v2.8 變更（2026-10-27，偵測方式以 8D 補值）**：修護報表的偵測方式欄（BQ～BT）空白時，改用同一列 8D 區塊的偵測度分數換成字典裡的偵測方式，照樣算出 Level，並在匯入報告列出補值的列。**規格見 §20**。
> **v2.7 變更（2026-10-27，廣播改跑馬燈）**：總覽廣播由三格並排改為無限跑馬燈，只列需要關注的項目（升到 Level 3、新增 Level 3、當班點檢異常、當班漏點檢）；沒有時顯示一行「目前沒有需要關注的項目」。**規格見 §16.4**。
> **v2.6 變更（2026-10-27，趨勢圖連動匯入、圓餅只畫異常）**：匯入的歷史點檢數量也算入點檢趨勢的異常次數折線與 KPIV 異常分布（漏點檢仍只看拍照點檢）；圓餅拿掉「正常」，只顯示異常的點檢內容名稱與次數。**見 §18.1、§19.1**。

---

## 1. 目標與範圍

### 1.1 目標
將現行以 Power BI 建立的「品控力模型」轉為獨立 Web 系統。系統不只呈現靜態的品控力分佈，更要**追蹤每個 KPOV 的品控力隨不良事件與改善措施而升降的完整歷程**。

### 1.2 v1 範圍（In Scope）
- 品控力 2×2 象限圖（KPOV 數量分佈 + 全廠基準對比）
- 站別 / 線別篩選
- Level 0~3 KPOV 數量柱狀圖
- **等級生命週期**：維修報表驅動的等級惡化 / 改善追蹤（§3）
- **等級異動歷程查詢**
- Excel 上傳匯入（取代 Power Query）
- 匯入批次管理與歷史保留
- **v1.4 新增**（詳見 §13）：期間篩選、站別 Level 柱狀圖、客訴／製程柱狀圖、站別風險地圖、
  等級異動措施表與緊急措施分類、PCN／ECN 時間軸、Level 3 點檢監控、拍照點檢、客訴回饋清單、製程異常清單

### 1.3 v1 不做（Out of Scope）
- 告警事件次數統計（資料已具備，UI 未定義；等級異動趨勢圖已於 v1.4 實作）
- AR 設備管理與 AR 掃描點檢：程式保留，但以功能開關暫時關閉（§13.11）
- 使用者登入與權限
- 自動接源（SQL Server / Dataverse 排程同步）
- 系統內手動登記等級異動（v1 僅匯入觸發，見 D-04）

---

## 2. 核心計算規則：品控力等級

> **這是整個系統的心臟。以下規則已用 244 筆 KPOV 與 3 筆維修紀錄完整驗證。**

### 2.1 偵測度評分語意

`小y偵測度` 與 `大Y偵測度` 採 FMEA 式 1–10 分制，**分數越小 = 偵測能力越強**。

| 分數 | 語意 | 對應實務 |
|---|---|---|
| 1–5 | 偵測能力**高** | 100% 機測 |
| 6–10 | 偵測能力**低** | 人檢 / 機測（未證實可靠） |

**切點固定為 5 / 6 之間。** 雙重佐證：
1. `gemini-svg.svg` 座標軸刻度（軸端標 1，中軸兩側標 5 與 6，另一端標 10）。
2. §2.5 偵測方式字典中，≥6 的方式全是「人工檢測」「隨機稽查」「未建立」或「未證實可靠的機器偵測」，
   ≤5 則全是已證實可靠的自動化手段——與象限圖標註的「100%机测」vs「人检/机测(未证实可靠)」完全吻合。
   （註：分數 1 的「失效模式不會實際發生」屬於預防而非偵測，仍落在 ≤5 的「高」側。）

### 2.2 象限定義

軸向（依 `gemini-svg.svg`）：
- **X 軸 = 小y 偵測度**，向右為「高」（分數小）
- **Y 軸 = 大Y 偵測度**，向上為「高」（分數小）

```
       大Y 高 (≤5)
            ↑
  Level 2   │   Level 0
  #F3EA95   │   #BFFFDA
  y 人檢/未證實 │ y 100%機測
  Y 100%機測 │ Y 100%機測
────────────┼────────────→ 小y 高 (≤5)
  Level 3   │   Level 1
  #FFCCFF   │   #C5E9FF
  y 人檢/未證實 │ y 100%機測
  Y 人檢/未證實 │ Y 人檢/未證實
            │
       大Y 低 (≥6)
   ←小y 低 (≥6)
```

### 2.3 判定演算法（虛擬碼）

```
function computeLevel(smallY: int, bigY: int) -> 0|1|2|3|null:
    if smallY is null or bigY is null:
        return null            # 資料不完整，不計入任何象限
    yHigh = (smallY <= 5)      # 小y 偵測能力高
    YHigh = (bigY   <= 5)      # 大Y 偵測能力高
    if  yHigh and  YHigh: return 0
    if  yHigh and !YHigh: return 1
    if !yHigh and  YHigh: return 2
    if !yHigh and !YHigh: return 3
```

### 2.4 驗證結果（對現有 244 筆有效資料）

| 小y | 大Y | 演算結果 | 原始欄位 | 筆數 | 一致 |
|---|---|---|---|---|---|
| 1 | 1 | Level 0 | Level 0 | 148 | ✅ |
| 3 | 5 | Level 0 | Level 0 | 12 | ✅ |
| 3 | 7 | Level 1 | Level 1 | 73 | ✅ |
| 4 | 7 | Level 1 | Level 1 | 1 | ✅ |
| 5 | 7 | Level 1 | Level 1 | 8 | ✅ |
| 7 | 7 | Level 3 | Level 3 | 1 | ✅ |
| 7 | 7 | Level 3 | **Level 0** | 1 | ❌ 來源錯誤 |

**一致率 243 / 244。**

### 2.5 偵測方式字典（**新增，v1 必備**）

來源：`修護報表` 工作表第 27–28 欄（無表頭，實為停在該處的對照表，與左側維修紀錄無關）。

> **v2.29 起改為全廠固定**：字典內建在系統（`mapping.DETECTION_DICTIONARY`，9 種，見 §34 REQ-CHK-11），匯入不再讀 Excel 裡的字典欄，各廠的 Excel 不必再放。下表為 v1 當時的 10 種（含已拿掉的「製程下游」4 分）。

| 偵測方式 | 偵測度分數 | 偵測能力 |
|---|---|---|
| 未建立 | 10 | 低 |
| 隨機稽查 | 9 | 低 |
| 人工檢測(未證實可靠) | 8 | 低 |
| 機器偵測(未證實可靠) | 7 | 低 |
| 人工檢測(已證實可靠) | 6 | 低 |
| 機器偵測(已證實可靠) | 5 | 高 |
| 機器自動偵測(製程下游) | 4 | 高 |
| 機器自動偵測(站內) | 3 | 高 |
| 機器偵測可偵測出失效原因且預防失效模式發生 | 2 | 高 |
| 失效模式不會實際發生 | 1 | 高 |

**REQ-DICT-01** 此表匯入為 `dim_detection_method`，是「偵測方式 ↔ 分數」的唯一轉換來源。
**REQ-DICT-02** 維修報表的偵測方式欄位以**字串完全比對**（trim 後）查此表。查不到 → 該列匯入失敗並列入錯誤報告，**不得以 0 或 NULL 帶過**。
**REQ-DICT-03** UI 中凡需輸入或顯示偵測度之處，一律顯示偵測方式名稱，分數為輔（例：`機器偵測(已證實可靠) (5)`）。

### 2.6 等級嚴重度排序（**REQ-CALC-02**）

```
Level 0  <  Level 1  <  Level 2  <  Level 3
（品控力最佳）                    （品控力最差）
```

語意：`Level 2`（站內小y偵測失效）比 `Level 1`（下游大Y偵測失效）**更嚴重**，因為不良已能通過站內管制。

此排序用於：判斷等級異動是「惡化(escalate)」或「改善(de-escalate)」、UI 警示色、待辦清單排序。**它不影響象限圖的幾何位置**——象限位置永遠依 §2.2。

### 2.7 等級處理原則（**REQ-CALC-01**）
1. 系統一律以 §2.3 演算法**重算**等級，不直接採用 Excel 的 `品控力等級` 欄位。
2. 匯入時若演算結果與來源欄位不符，**以演算結果為準**，並標記 `level_mismatch = true`。
3. 匯入完成頁需列出所有不符列。
4. Level 2 在基準資料中無筆數屬正常，UI 仍須顯示該象限並標示 0。

---

## 3. 等級生命週期（**v1.1 核心新增**）

### 3.1 概念

品控力等級**不是 KPOV 的靜態屬性**，而是 `(KPOV 編號 × 設備代碼)` 這個組合的**時序狀態**。

> KPOV 編號會跨設備重複：37 個編號攤在 246 列，光是 `K00004`（浮鎖）就掛在 9 台設備上。
> 某台設備發生不良，只降該台的等級，**不連坐其他 8 台**。

### 3.2 三種口徑

| 口徑 | 定義 | 來源 |
|---|---|---|
| **基準 (baseline)** | KPOV 庫原始評分算出的等級 | `KPOV库-by 站` |
| **現況 (current)** | 套用所有已生效異動事件後的等級 | 基準 + 事件帳本 |
| **目標 (target)** | 最新一次改善措施宣告要達到的等級 | 最近一筆 IMPROVE 事件 |

**系統預設顯示「現況」**（REQ-UI-16）。

> ⚠ v1.4：三種口徑仍由後端計算（API 的 `view` 參數保留），但畫面已**移除口徑切換**。
> 象限圖改為同時顯示「期初 → 現在」（§13.4），Level 明細依現在 Level。

### 3.3 狀態轉移

```
        ┌──────────────┐
        │   基準狀態    │  KPOV 庫評分
        └──────┬───────┘
               │
     發生不良，維修報表填入「變化後」偵測方式
               ↓
        ┌──────────────┐
        │  DEGRADE 事件 │  等級依新分數重算
        └──────┬───────┘  （通常惡化，但雙軸各自重評，
               │            單軸可能反向——見 §3.5）
     完成改善措施，維修報表填入「提升後」偵測方式
               ↓
        ┌──────────────┐
        │  IMPROVE 事件 │  等級依新分數重算
        └──────────────┘
```

**現況等級 = 該 (KPOV, 設備) 最新一筆已生效事件的等級；無事件則為基準等級。**

### 3.4 事件產生規則（**REQ-LIFE-01 ~ 06**）

- **REQ-LIFE-01** 匯入 `修護報表` 時，每一列若 `設備ID` 與 `KPOV 编号` 皆有值，則產生事件。無此兩欄的列略過並列入報告。
- **REQ-LIFE-02** 若該列有填 `小y偵測方式(變化後)` 與 `大y偵測方式(變化後)` → 產生一筆 **DEGRADE** 事件，生效時間 = `測試時間`（不良被發現的時刻）。
- **REQ-LIFE-03** 若該列有填 `小y偵測方式(提升後)` 與 `大y偵測方式(提升後)` → 產生一筆 **IMPROVE** 事件。「提升後」視為**已完成的事實**，匯入即生效。
- **REQ-LIFE-04** IMPROVE 事件的生效時間 = 修護報表的 **`改善時間`** 欄（⚠ v1.4，取代原「改善生效日／匯入批次時間」；⚠ v2.0 補充下限規則見 REQ-V2-LIFE-01）：
  - 來源檔有 `改善時間` 欄、但該列未填 → **不產生 IMPROVE**，列入匯入報告；**不得以匯入時間代替**。
  - 只有完全沒有此欄的舊版檔案（如 `raw_data.xlsx`），才退回以匯入批次時間代替。
  - `改善時間` 晚於現在者為**預計改善**：事件照樣入帳，但現況等級要到該時間才採用（`build_states` 的 `as_of`）；
    畫面以虛線「預計」標記，逾期未到者標「預計・已逾期」。
  > ⚠ **不得使用 `修復時間`**。`修復時間` 是 touchup 的完工時間，不是「鎖付角度 DOE 優化」這類改善措施的生效時間。見 D-03。
  > `修復時間` 改作為措施表中「緊急措施時間」（§13.6）。
- **REQ-LIFE-05** 事件為**冪等**：同一批次重複匯入不得重複產生事件。以 `(維修序號, KPOV編號, 設備代碼, 事件類型)` 為自然鍵去重。
- **REQ-LIFE-06** 每筆事件都必須保存：變更前後的兩軸偵測方式與分數、變更前後的等級、事件類型、生效時間、來源維修紀錄 ID、改善措施文字。**帳本只增不改**，任何修正都以新事件表達。

### 3.5 已驗證案例（K00004 浮鎖 @ OT00420118）

| 階段 | 小y 偵測方式 | 小y | 大Y 偵測方式 | 大Y | 等級 | 判定 |
|---|---|---|---|---|---|---|
| 基準 | 機器自動偵測(站內) | 3 | 機器偵測(未證實可靠) | 7 | **Level 1** | — |
| DEGRADE | 機器偵測(未證實可靠) | 7 | 機器偵測(已證實可靠) | 5 | **Level 2** | 惡化 ↑ |
| IMPROVE | 機器偵測(已證實可靠) | 5 | 機器偵測(已證實可靠) | 5 | **Level 0** | 改善 ↓↓ |

判讀：不良逃出站內、在下游被攔截 → 證明站內 `小y` 偵測不可靠（3→7 惡化），同時證明下游 `大Y` 偵測確實有效（7→5 修正）。**兩軸各自重評，可以一升一降**，等級由重評後的象限位置決定，不是單軸加減。

### 3.6 異動判定（**REQ-LIFE-07**）

```
function classifyTransition(levelBefore, levelAfter):
    if levelAfter > levelBefore: return 'ESCALATED'   # 惡化（依 §2.6 排序）
    if levelAfter < levelBefore: return 'IMPROVED'    # 改善
    return 'UNCHANGED'                                # 換軸但同級
```
`UNCHANGED` 事件仍須入帳（兩軸分數確實變了），但不計入「惡化中」清單。

---

## 4. 資料來源與對應

> ⚠ v1.4：目前的來源檔為 `數據庫-1008.xlsx`／`數據庫-1011.xlsx`，工作表與匯入規則見 **§13.1**。
> 以下為 v1.0～v1.3 對 `raw_data.xlsx` 的描述，保留作為舊版檔案的相容規格（測試仍以它驗證 AC-1~15）。

來源檔：`raw_data.xlsx`（5 個工作表）

| 工作表 | 列數 | 角色 | v1 使用 |
|---|---|---|---|
| `KPOV库-by 站 `（結尾有空白） | 246 | **主事實表 / 基準等級** | ✅ |
| `修護報表` | 10 | **等級異動事件來源 + 偵測方式字典** | ✅ |
| `Dim_Equipment` | 132 | 設備維度 | ✅ |
| `7_8月設備告警(與品質相關)` | 17,069 | 告警事件明細 | 匯入，v1 不呈現 |
| `設備告警品質相關代碼庫` | 8 | 錯誤碼字典 | ✅ |
| `與品質相關設M-error庫` | 8 | **與上表內容完全相同** | ❌ 忽略 |

### 4.1 關聯鍵（已驗證）

```
fact_kpov.equipment_code       ──→ dim_equipment.equipment_code     ✅ 10/10
fact_alarm.equipment_code      ──→ dim_equipment.equipment_code     ✅ 38/38
fact_kpov.alarm_code           ──→ dim_error_code.error_code        ⚠ 246 筆僅 65 筆有值
level_event.(kpov_no,equip)    ──→ fact_kpov.(kpov_no,equipment_code) ✅ 3/3
修護報表偵測方式字串            ──→ dim_detection_method.method_name  ✅ 全數命中
```

KPOV 表欄位名為 `設備ID`，Dim_Equipment 為 `設備代碼`，**值域相同**，統一命名 `equipment_code`。

### 4.2 已知資料現況
- `屬性1` 全部為 `CTP`（244/244）。
- `站別` 共 10 個值，與 `設備ID` 呈 **1:1**，全部位於 `DCS-PM1` 線。
- `Dim_Equipment` 中 `DCS-PM2` 線存在孿生設備，**但無對應 KPOV**（見 D-01）。
- 來源檔第 246 列為空白列、第 247 列是殘留公式 `=COUNTA(UNIQUE(L2:L245))`，兩列皆非資料，匯入時略過。
  因此**有效 KPOV 為 244 筆，且沒有「未評估」的 KPOV**。
- `KPOV 编号` 37 個唯一值，26 個跨設備重複。

---

## 5. 資料模型（PostgreSQL）

### 5.1 匯入批次與維度

```sql
CREATE TABLE import_batch (
  id          BIGSERIAL PRIMARY KEY,
  filename    TEXT NOT NULL,
  imported_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  imported_by TEXT,
  row_counts  JSONB NOT NULL,
  status      TEXT NOT NULL,          -- pending|success|failed
  error_log   JSONB,
  is_active   BOOLEAN NOT NULL DEFAULT false
);

CREATE TABLE dim_detection_method (
  batch_id    BIGINT REFERENCES import_batch(id) ON DELETE CASCADE,
  method_name TEXT NOT NULL,
  score       SMALLINT NOT NULL CHECK (score BETWEEN 1 AND 10),
  PRIMARY KEY (batch_id, method_name)
);

CREATE TABLE dim_equipment (
  batch_id        BIGINT REFERENCES import_batch(id) ON DELETE CASCADE,
  equipment_key   TEXT,
  production_area TEXT,
  line            TEXT,
  model_code      TEXT,
  model_desc      TEXT,
  equipment_code  TEXT NOT NULL,
  equipment_desc  TEXT,
  PRIMARY KEY (batch_id, equipment_code)
);

CREATE TABLE dim_error_code (
  batch_id       BIGINT REFERENCES import_batch(id) ON DELETE CASCADE,
  error_code     TEXT NOT NULL,
  alert_category TEXT, error_content TEXT,
  breakdown_zh   TEXT, breakdown_en  TEXT,
  module_name    TEXT, io_signal     TEXT, component_code TEXT,
  PRIMARY KEY (batch_id, error_code)
);
```

### 5.2 KPOV 基準

```sql
CREATE TABLE fact_kpov (
  id               BIGSERIAL PRIMARY KEY,
  batch_id         BIGINT NOT NULL REFERENCES import_batch(id) ON DELETE CASCADE,
  spu_seq TEXT, spu_edms TEXT,
  process_category TEXT, process_nature TEXT,
  attribute TEXT, attribute1 TEXT,
  process_unit_zh TEXT, process_unit_en TEXT,
  station          TEXT NOT NULL,
  category         TEXT,
  kpov_name        TEXT NOT NULL,
  kpov_no          TEXT,
  alarm_code       TEXT,
  equipment_code   TEXT NOT NULL,
  small_y_score    SMALLINT,
  big_y_score      SMALLINT,
  cc_sc_reason     TEXT,
  level_source     TEXT,
  level_baseline   SMALLINT,   -- 0|1|2|3|NULL ← §2.3 算出的基準等級
  level_mismatch   BOOLEAN NOT NULL DEFAULT false
);
CREATE UNIQUE INDEX ON fact_kpov (batch_id, kpov_no, equipment_code);
CREATE INDEX ON fact_kpov (batch_id, station, level_baseline);
```

### 5.3 等級異動帳本（**核心新增**）

```sql
CREATE TYPE level_event_type AS ENUM ('DEGRADE', 'IMPROVE');
CREATE TYPE level_transition AS ENUM ('ESCALATED', 'IMPROVED', 'UNCHANGED');

CREATE TABLE fact_level_event (
  id              BIGSERIAL PRIMARY KEY,
  batch_id        BIGINT NOT NULL REFERENCES import_batch(id) ON DELETE CASCADE,

  -- 作用對象：KPOV × 設備
  kpov_no         TEXT NOT NULL,
  equipment_code  TEXT NOT NULL,

  event_type      level_event_type NOT NULL,
  effective_at    TIMESTAMPTZ NOT NULL,

  -- 變更前（前一筆事件的 after；無前筆則為 fact_kpov 基準）
  small_y_method_before TEXT, small_y_score_before SMALLINT,
  big_y_method_before   TEXT, big_y_score_before   SMALLINT,
  level_before          SMALLINT,

  -- 變更後
  small_y_method_after  TEXT NOT NULL, small_y_score_after SMALLINT NOT NULL,
  big_y_method_after    TEXT NOT NULL, big_y_score_after   SMALLINT NOT NULL,
  level_after           SMALLINT NOT NULL,

  transition      level_transition NOT NULL,

  -- 溯源
  repair_id       BIGINT REFERENCES fact_repair(id),
  repair_serial   TEXT,              -- 維修序號，冪等鍵之一
  defect_desc     TEXT,              -- 不良描述
  improvement     TEXT,              -- 改善措施
  note            TEXT
);
CREATE UNIQUE INDEX ON fact_level_event
  (batch_id, repair_serial, kpov_no, equipment_code, event_type);   -- REQ-LIFE-05 冪等
CREATE INDEX ON fact_level_event (batch_id, kpov_no, equipment_code, effective_at DESC);
```

### 5.4 現況等級視圖

> ⚠ **實作採用應用層推算，不建此 view。** 下列 SQL 使用 PostgreSQL 專有的 `LATERAL` join，
> SQLite 不支援，會讓開發環境與正式環境行為分歧。實際實作在 `services/lifecycle.py`，
> 邏輯與此 view 等價且兩種資料庫一致。此段保留作為語意定義。

```sql
CREATE VIEW v_kpov_current AS
SELECT
  k.*,
  COALESCE(e.level_after,          k.level_baseline)   AS level_current,
  COALESCE(e.small_y_score_after,  k.small_y_score)    AS small_y_current,
  COALESCE(e.big_y_score_after,    k.big_y_score)      AS big_y_current,
  e.id            AS last_event_id,
  e.event_type    AS last_event_type,
  e.effective_at  AS last_event_at,
  (e.id IS NOT NULL AND e.level_after <> k.level_baseline) AS deviates_from_baseline
FROM fact_kpov k
LEFT JOIN LATERAL (
  SELECT * FROM fact_level_event ev
  WHERE ev.batch_id = k.batch_id
    AND ev.kpov_no = k.kpov_no
    AND ev.equipment_code = k.equipment_code
    AND ev.effective_at <= now()
  ORDER BY ev.effective_at DESC, ev.id DESC
  LIMIT 1
) e ON true;
```

### 5.5 其餘事實表

```sql
CREATE TABLE fact_alarm (
  id BIGSERIAL PRIMARY KEY,
  batch_id BIGINT NOT NULL REFERENCES import_batch(id) ON DELETE CASCADE,
  period TEXT, region TEXT, site TEXT, production_area TEXT, line TEXT,
  model_code TEXT, model_desc TEXT, model_desc_en TEXT,
  product_category TEXT, process_unit TEXT, shared_equipment TEXT,
  equipment_code TEXT NOT NULL, equipment_desc TEXT,
  prev_start_at TIMESTAMPTZ, stop_start_at TIMESTAMPTZ, stop_end_at TIMESTAMPTZ,
  tbs_min NUMERIC(12,2), downtime_min NUMERIC(12,2),
  stop_code TEXT, stop_duration_min NUMERIC(12,2),
  breakdown_desc TEXT, alarm_subcategory TEXT, alarm_content TEXT
);
CREATE INDEX ON fact_alarm (batch_id, equipment_code, stop_start_at);

CREATE TABLE fact_repair (
  id BIGSERIAL PRIMARY KEY,
  batch_id BIGINT NOT NULL REFERENCES import_batch(id) ON DELETE CASCADE,
  month TEXT, serial_no TEXT, product_model TEXT, work_order TEXT,
  line TEXT, team TEXT, tested_at TIMESTAMPTZ,
  defect_desc TEXT, product_defect_desc TEXT, repair_part_location TEXT,
  responsibility TEXT, defect_cause TEXT, sub_category TEXT,
  technician TEXT, repaired_at TIMESTAMPTZ, countermeasure TEXT,
  responsible_dept TEXT, remark TEXT,
  equipment_code TEXT, kpov_no TEXT,
  small_y_method_after TEXT, big_y_method_after TEXT,      -- 「變化後」
  improvement TEXT,
  small_y_method_improved TEXT, big_y_method_improved TEXT, -- 「提升後」
  improvement_effective_at TIMESTAMPTZ                      -- 來源新增欄位，可為 NULL
);
```

**版本策略**：每次匯入建立新 `import_batch`，成功後單一交易內切換 `is_active`。查詢預設讀 active 批次，舊批次保留可回溯。

---

## 6. 匯入規格

- **REQ-IMP-01** 接受 `.xlsx`。工作表以名稱 trim 後前綴比對（`KPOV库-by 站 ` 結尾有空白）。
- **REQ-IMP-02** 欄位以表頭名稱對應。表頭需 `strip()` 並移除 `_x000D_`、換行符。
  （v2.14）表頭與工作表名稱比對時不分簡繁體、忽略空白（`mapping.header_key`）：「KPOV 编号」＝「KPOV 編號」、「站别／设备ID／小y侦测度」＝「站別／設備ID／小y偵測度」。只影響比對，不改寫資料值。
- **REQ-IMP-03** 缺必要工作表 / 欄位 → 整批 rollback，回報缺哪張表、哪個欄位。
- **REQ-IMP-04** `與品質相關設M-error庫` 忽略；若與 `設備告警品質相關代碼庫` 內容不一致則報警告。
- **REQ-IMP-05**（v2.29 起由 REQ-CHK-11 取代：字典改為系統內建）`修護報表` 第 27–28 欄為偵測方式字典（§2.5），**須與左側維修紀錄分開解析**：從第 27 欄往下讀至空白列為止。維修紀錄只解析第 0–24 欄。
- **REQ-IMP-06** 偵測度欄位轉 int；空值存 NULL，不視為 0。
- **REQ-IMP-07** 匯入順序（有相依）：
  `dim_detection_method` → `dim_equipment` / `dim_error_code` → `fact_kpov`（算 baseline）→ `fact_repair` → `fact_level_event`（依 §3.4 推導，需回查 fact_kpov 取 before 值）
- **REQ-IMP-08** 匯入完成頁回報：各表筆數、等級不符列、關聯鍵未命中列、偵測方式查無字典的列、產生的等級異動事件清單（含 ESCALATED / IMPROVED 統計）。
- **REQ-IMP-09** 匯入為單一交易；失敗不留半套資料。

---

## 7. API 規格

Base: `/api/v1`。所有統計端點共用參數 `view=current|baseline|target`（預設 `current`）、`station`、`line`、`attribute`、`target`（Layout 熱區選取）（多值者以逗號分隔）。

> ⚠ v1.4：新增端點與期間參數 `window=day|week|month|year` 見 **§13.12**；`/quadrant` 的新欄位 `start` 見 §13.4。

### `GET /filters`
```json
{
  "stations": [{"code":"鎖銅排","equipmentCode":"OT00420118","kpovCount":26}],
  "lines": [{"code":"DCS-PM1","label":"DCS-PM1"}],
  "batch": {"id":12,"filename":"raw_data.xlsx","importedAt":"2026-09-21T12:56:00Z"}
}
```

### `GET /quadrant?view=&station=&line=`
```json
{
  "view": "current",
  "scope":    {"level0":161,"level1":81,"level2":0,"level3":2,"unrated":2,"total":246},
  "plant":    {"level0":161,"level1":81,"level2":0,"level3":2,"unrated":2,"total":246},
  "baseline": {"level0":160,"level1":82,"level2":0,"level3":2,"unrated":2,"total":246},
  "filtered": false,
  "deviationCount": 3
}
```
- `scope` = 套用篩選後的數字
- `plant` = 全廠基準對比（永遠未篩選的全量，同 view）
- `baseline` = 同篩選範圍的基準口徑，供「現況 vs 基準」對照
- `deviationCount` = 現況與基準不同的 KPOV×設備 組合數

### `GET /levels/bar?view=&station=&line=`
口徑為 **KPOV 項目數**。
```json
{
  "bars": [
    {"level":0,"count":161,"baselineCount":160,"color":"#BFFFDA"},
    {"level":1,"count":81, "baselineCount":82, "color":"#C5E9FF"},
    {"level":2,"count":0,  "baselineCount":0,  "color":"#F3EA95"},
    {"level":3,"count":2,  "baselineCount":2,  "color":"#FFCCFF"}
  ],
  "unrated": 2
}
```

### `GET /kpov?view=&station=&line=&level=&deviatedOnly=`
KPOV 明細（分頁）。每列含 `levelBaseline`、`levelCurrent`、`lastEventAt`、`transition`。

### `GET /kpov/{kpovNo}/{equipmentCode}/history`
單一 KPOV×設備 的完整等級歷程（時間軸）。
```json
{
  "kpovNo":"K00004","kpovName":"浮鎖","equipmentCode":"OT00420118","station":"鎖銅排",
  "baseline": {"smallY":{"method":"機器自動偵測(站內)","score":3},
               "bigY":{"method":"機器偵測(未證實可靠)","score":7},"level":1},
  "events": [
    {"type":"DEGRADE","effectiveAt":"2025-11-17T08:44:48Z","transition":"ESCALATED",
     "levelBefore":1,"levelAfter":2,
     "smallY":{"method":"機器偵測(未證實可靠)","score":7},
     "bigY":{"method":"機器偵測(已證實可靠)","score":5},
     "defectDesc":"螺絲浮鎖/高翹","repairSerial":"ALG25B01310WB"},
    {"type":"IMPROVE","effectiveAt":"2026-09-21T12:56:00Z","transition":"IMPROVED",
     "levelBefore":2,"levelAfter":0,
     "smallY":{"method":"機器偵測(已證實可靠)","score":5},
     "bigY":{"method":"機器偵測(已證實可靠)","score":5},
     "improvement":"鎖付角度DOE優化，得出最佳參數保護"}
  ],
  "current": {"level":0}
}
```

### `GET /events?station=&line=&transition=&from=&to=`
等級異動事件列表，供「異動總覽」頁。

### `POST /import` / `GET /import/history`
匯入與批次歷史。

---

## 8. 畫面規格

> ⚠ v1.4：首頁版面、象限圖數字、柱狀圖與篩選器皆已更新，現行規格見 **§13.3～§13.11**。
> 本節保留未被取代的條文（REQ-UI-01~03、05、06、13~15、18~21）；被取代者逐條標註。

### 8.1 版面（⚠ v1.4 已由 §13.3 取代）

```
┌─────────────────────────────────────────────────────────────┐
│  品質管控力            口徑：[現況 ▾]           [匯入資料]   │
├──────────────────────────────┬──────────────────────────────┤
│  品控力象限圖 (2×2 SVG)       │  等級異動總覽                │
│  700×550 viewBox, 自適應      │  ↑惡化中 N  ↓已改善 M        │
│                              │  最近異動清單（可點擊）       │
├──────────────────────────────┴──────────────────────────────┤
│  CTP 站別：[ 全部 ▾ ]     線別：[ 全部 ▾ ]        [清除篩選] │
├─────────────────────────────────────────────────────────────┤
│  Level 0~3 KPOV 數量                                         │
│  ▇▇▇▇▇▇▇▇▇▇ 柱狀圖（虛線疊基準）                             │
│  ■ Level 0  ■ Level 1  ■ Level 2  ■ Level 3                 │
└─────────────────────────────────────────────────────────────┘
```

> 原「右欄預留空白」現指派給**等級異動總覽**（原 D-03 解除）。

### 8.2 象限圖（REQ-UI-01 ~ 06）

- **REQ-UI-01** 以 `gemini-svg.svg` 為視覺基準：座標軸、箭頭、軸標籤、刻度數字 1/5/6/10 全部保留。
- **REQ-UI-02** 四象限位置與配色固定：

  | 象限 | 位置 | 等級 | 色碼 |
  |---|---|---|---|
  | 右上 | 小y高·大Y高 | Level 0 | `#BFFFDA` |
  | 右下 | 小y高·大Y低 | Level 1 | `#C5E9FF` |
  | 左上 | 小y低·大Y高 | Level 2 | `#F3EA95` |
  | 左下 | 小y低·大Y低 | Level 3 | `#FFCCFF` |

- **REQ-UI-03** 每格顯示：Level 標籤 + KPOV 數量（大字）+ 佔比 + 原 SVG 的兩行偵測方式說明。
- **REQ-UI-04** 象限圖跟隨篩選器連動。有套用篩選時，每格在大數字下方以淡灰小字顯示全廠基準：`全廠 160`。
- **REQ-UI-05** 點擊任一象限 → 側邊面板列出該象限 KPOV 明細（站別、KPOV、編號、設備、小y/大Y 偵測方式與分數、基準等級、現況等級）。
- **REQ-UI-06** 數量為 0 的象限仍完整繪製並顯示 `0`。

### 8.3 等級生命週期呈現（**REQ-UI-16 ~ 21**）

- ~~**REQ-UI-16** 頁首「口徑」切換：`現況` / `基準` / `目標`，預設現況。~~ ⚠ v1.4 移除，見 §13.4。
- **REQ-UI-17** ⚠ v1.4 修訂：象限每格的增減（`▲+1` / `▼-1` / `持平`）改為「現在 − 期初」，顯示在大數字**下方**
  （原本放在角落會壓到刻度數字），顏色規則不變：Level 0 增加為綠，其他格增加為紅。
- **REQ-UI-18** 右欄「等級異動總覽」顯示：
  - 兩個計數卡：**惡化中**（現況等級比基準嚴重）、**已改善**（現況等級優於基準）。
    刻意比對「現況 vs 基準」而非最後一筆事件的 transition：同一 (KPOV, 設備) 若有多張維修單
    宣告同一項改善，最後一筆會是 UNCHANGED，但該 KPOV 相對基準確實已改善。
  - 最近異動清單，每列：`KPOV 名稱 · 設備 · Level X → Level Y · 日期`，等級變化以箭頭與顏色標示
  - 點擊任一列 → 開啟該 KPOV×設備 的歷程時間軸
- **REQ-UI-19** 歷程時間軸（側邊面板）：垂直時間線，依序顯示基準 → 各事件 → 現況。每個節點顯示兩軸偵測方式變化（`機器自動偵測(站內) (3) → 機器偵測(未證實可靠) (7)`）、等級變化、不良描述或改善措施、來源維修序號。
- **REQ-UI-20** 「惡化中」計數 > 0 時，該計數卡以警示色呈現，作為待辦提示。
- **REQ-UI-21** KPOV 明細列表中，現況等級與基準不同的列以左側色條標記，並提供 `僅顯示有異動` 篩選開關。

### 8.4 篩選器（REQ-UI-07 ~ 09）
- **REQ-UI-07** ⚠ v1.4 修訂：三個多選下拉 `線別`、`屬性`（CTP 自動站／OP 人工站）、`站別`，旁邊為 `期間` 分段按鈕（§13.2）。**不設「選擇設備」下拉**。
- **REQ-UI-08** 皆多選，預設「全部」，各條件為 AND。
- **REQ-UI-09** 篩選狀態、期間與 Layout 選取皆同步到 URL query string（`line`、`attribute`、`station`、`window`、`target`、`deviatedOnly`）；預設值不寫入網址。

### 8.5 柱狀圖（REQ-UI-10 ~ 12）（⚠ v1.4：首頁改為三張站別 × Level 柱狀圖，見 §13.5；象限圖下方保留 Level 0~3 計數列）
- **REQ-UI-10** X 軸固定四根柱，數量為 0 仍保留柱位。
- **REQ-UI-11** 柱體顏色同 8.2。柱頂標數值。現況口徑下，以虛線水平標記疊上基準值供對照。
- **REQ-UI-12** 有未評估 KPOV 時於圖下註記 `另有 N 筆 KPOV 未評估偵測度`，不畫成第五根柱。

### 8.6 通用
- **REQ-UI-13** 繁體中文介面；資料值照原樣顯示（來源含簡體，不轉換）。
- **REQ-UI-14** 頁尾顯示當前資料批次：檔名 + 匯入時間。
- **REQ-UI-15** 載入中 / 無資料 / 錯誤三種狀態皆須有明確畫面。

---

## 9. 驗收條件

| # | 條件 |
|---|---|
| AC-1 | 上傳 `raw_data.xlsx` 匯入成功：KPOV **244**、告警 17,069、設備 132、錯誤碼 8、偵測方式字典 10、維修紀錄 3 |
| AC-2 | 匯入報告列出 1 筆等級不符（小y=7, 大Y=7 標為 Level 0） |
| AC-3 | 基準口徑無篩選：L0=160、L1=82、L2=0、L3=2，未評估 0，合計 244 |
| AC-4 | 柱狀圖四根柱皆存在，Level 2 柱高 0 但柱位保留 |
| AC-5 | 選擇站別「鎖銅排」後，象限圖數字變動且每格出現全廠基準小字 |
| AC-6 | 點擊 Level 1 象限，側邊面板列出對應筆數的 KPOV |
| AC-7 | 篩選與口徑切換後重新整理頁面，條件保留 |
| AC-8 | 格式錯誤的檔案回傳明確錯誤且資料庫無殘留 |
| AC-9 | 四象限色碼與 `gemini-svg.svg` 逐字相符 |
| **AC-10** | 匯入產生 **6 筆**等級異動事件（3 筆維修紀錄 × DEGRADE + IMPROVE） |
| **AC-11** | K00004 @ OT00420118 歷程為：基準 L1 → DEGRADE L2（ESCALATED）→ IMPROVE L0（IMPROVED） |
| **AC-12** | K00004 的其餘 7 台設備（未出現在維修報表）現況等級**仍為 L1**，未被連坐 |
| **AC-13** | 口徑切「基準」與「現況」，象限數字不同；切回結果一致 |
| **AC-14** | 同一檔案重複匯入兩次，等級異動事件數仍為 6（冪等，REQ-LIFE-05） |
| **AC-15** | 偵測方式字串改為字典中不存在的值，該列匯入失敗並出現在錯誤報告，不以 0 帶過 |

> AC-1~15 以 `raw_data.xlsx` 驗證。v1.4 對 `數據庫-1011.xlsx` 的驗收條件：

| # | 條件 |
|---|---|
| **AC-16** | 匯入 1011：KPOV 331 筆（CTP 244、OP 87），18 個設備；OP 站設備代碼 A0001–A0008 依 §13.1 補上 |
| **AC-17** | 象限圖無期間時 `start` 為 null；任一期間 `scope.total = start.total = 331`；期初分佈與逐筆以 history 推算的結果一致 |
| **AC-18** | 選「年」時期初分佈等於 KPOV 原始 Level（L0=165、L1=126、L2=33、L3=7） |
| **AC-19** | 站別 Level 分佈圖 18 站、各 Level 加總等於象限圖基準口徑的數字 |
| **AC-20** | 客訴／製程柱狀圖：期間內維修筆數（含算不出 Level 者）等於站別風險地圖的維修筆數；序號 1 的客訴計在 OT00420118 的 Level 3；未填設備ID 的 7 筆列為 `unmappedComplaints` |
| **AC-21** | `改善時間` 未填的維修列不產生 IMPROVE；改善時間在未來者為預計改善，不計入現況與「已改善」 |
| **AC-22** | 重新匯入後，已儲存的緊急措施分類仍在（自然鍵，不掛批次） |

---

## 10. 技術選型

| 層 | 選擇 | 理由 |
|---|---|---|
| 前端 | React 19 + TypeScript + Vite + react-router | 象限圖用手寫 inline SVG（版面固定，不需圖表庫） |
| 圖表 | 象限圖：inline SVG；柱狀圖：Recharts | |
| 樣式 | Tailwind CSS | |
| 後端 | Python 3.12 + FastAPI + Pydantic | 與 openpyxl 同生態，Excel 處理最順 |
| ORM | SQLAlchemy 2.0 | 欄位增補以 `app/migrations.py` 的 `ADDED_COLUMNS` 於啟動時補上（v1.4） |
| DB | 開發：SQLite；正式：PostgreSQL | 現況等級改在應用層推算（§5.4），兩者行為一致 |
| 部署 | Linux VM：Docker Compose（`DEPLOY.vm.md`）；雲端：Zeabur（v2.74 起不再部署到 Zeabur，見 §78） | 見 §10.3 |

測試一律使用暫存資料庫（`backend/tests/conftest.py` 在收集測試前設定 `QCM_DATABASE_URL`），
不得連到開發用的 `backend/data/qcm.db`。

### 10.1 專案結構
```
QualityControlModeling/
├── spec.md                      ← 本文件
├── docker-compose.yml
├── backend/
│   ├── app/
│   │   ├── main.py
│   │   ├── models.py            # §5
│   │   ├── schemas.py           # §7
│   │   ├── importer/
│   │   │   ├── excel.py         # §6
│   │   │   ├── mapping.py       # 工作表/欄位名對應
│   │   │   └── level_events.py  # §3.4 事件推導
│   │   ├── services/
│   │   │   ├── level.py         # §2.3 判定（唯一實作處）
│   │   │   └── lifecycle.py     # §3.6 異動分類、現況推算
│   │   └── api/v1/
│   ├── alembic/
│   └── tests/
│       ├── test_level.py        # §2.4 表格逐列測試
│       └── test_lifecycle.py    # §3.5 K00004 案例端到端測試
└── frontend/
    ├── src/
    │   ├── components/
    │   │   ├── QuadrantChart.tsx
    │   │   ├── LevelBarChart.tsx
    │   │   ├── FilterBar.tsx
    │   │   ├── ViewToggle.tsx        # 現況/基準/目標
    │   │   ├── DeviationPanel.tsx    # 等級異動總覽
    │   │   └── LevelTimeline.tsx     # 歷程時間軸
    │   ├── api/
    │   └── constants.ts         # LEVEL_COLORS / LEVEL_SEVERITY 單一來源
    └── ...
```

### 10.3 部署（REQ-DEP-01 ~ 06）

- **REQ-DEP-01** 三個容器：`db`（postgres:16-alpine）、`api`（`backend/Dockerfile`）、`web`（`frontend/Dockerfile`，nginx 提供靜態頁並把 `/api/` 反向代理到 `api`）。只有 `web` 對外開 port（`WEB_PORT`，預設 8080）。
- **REQ-DEP-02** 設定集中在 `.env`（範本 `.env.example`，不進版控）；`POSTGRES_PASSWORD` 必填，未設定時 compose 直接報錯。
- **REQ-DEP-03** 資料持久化：資料庫在 volume `pgdata`；拍照點檢照片與 AR 圖檔在 `apidata`（`QCM_DATA_DIR=/app/data`）。
- **REQ-DEP-04** 三個服務皆 `restart: unless-stopped` 並有健康檢查（db：`pg_isready`；api：`/health`；web：首頁），依序等待前一個 healthy 才啟動。
- **REQ-DEP-05** `api` 的後端程序以非 root（uid 10001）執行，且只能單一程序（線上人數存在程序記憶體）。
  容器以 root 啟動，`docker-entrypoint.sh` 先把 `QCM_DATA_DIR` 的擁有者改成 app，再以 `setpriv` 降權——
  平台掛上的 volume（Zeabur、compose）多半屬於 root，直接以非 root 啟動會無法寫入照片。
  Zeabur 的 api 服務 volume 須掛在 `/app/data`（與 `QCM_DATA_DIR` 預設一致）。（v2.74 起不再部署到 Zeabur，見 §78）
- **REQ-DEP-06** VM 不能連外網時，以 `docker save` 打包 `qcm-api`、`qcm-web`、`postgres:16-alpine` 成 `qcm-images.tar.gz`，VM 上 `docker load` 後 `docker compose up -d --no-build`，不需原始碼（步驟見 `DEPLOY.vm.md`）。

### 10.2 開發順序
1. DB schema + Alembic migration
2. `services/level.py` + 單元測試（§2.4 為測資）← **先做這個**
3. `services/lifecycle.py` + 單元測試（§3.5 K00004 為測資）
4. Excel importer（含字典解析 REQ-IMP-05）+ 對 `raw_data.xlsx` 整合測試
5. 事件推導 `level_events.py` + 冪等測試（AC-14）
6. API
7. 前端象限圖（先切版對齊 SVG，再接資料）
8. 前端柱狀圖 + 篩選器 + 口徑切換
9. 異動總覽 + 歷程時間軸
10. 匯入頁面
11. Docker Compose 打包

---

## 11. 決議事項（2026-09-21 確認，規格已鎖定）

| # | 問題 | **決議** |
|---|---|---|
| **D-01** | KPOV 只建在 DCS-PM1。篩選 DCS-PM2 時顯示什麼？ | ✅ KPOV 定義綁「站別」不綁「線別」。選 PM2 時同站別 KPOV 照樣顯示，畫面標註「KPOV 定義繼承自 DCS-PM1」。 |
| **D-02** | 匯入權限：誰能上傳？ | ✅ v1 不做登入、不做權限控管。 |
| **D-03** | 改善措施的生效日沒有欄位可放。 | ✅ 以**匯入批次時間**為 IMPROVE 生效時間；`fact_repair.improvement_effective_at` 欄位預留，來源 Excel 一加上 `改善生效日` 即自動優先採用（REQ-LIFE-04）。 |
| **D-04** | 是否需要在系統內手動登記等級異動（不經 Excel）？ | ✅ v1 不做，僅匯入觸發。資料模型已支援（`fact_level_event.repair_id` 可為 NULL），v2 加表單即可。 |

### 11.1 D-01 實作細則（**REQ-LINE-01 ~ 03**）
- **REQ-LINE-01** KPOV 的歸屬維度是 `station`。線別篩選時，取該線別在 `dim_equipment` 中的所有設備 → 反查其 `station` → 顯示這些站別的 KPOV。
- **REQ-LINE-02** 若某設備的站別有 KPOV 定義、但該設備本身在 `fact_kpov` 中無列（如 DCS-PM2 的孿生設備），視為**繼承**該站別的 KPOV 定義，並在 API 回應中標記 `inherited: true`、來源線別 `inheritedFrom: "DCS-PM1"`。
- **REQ-LINE-03** UI 於篩選列下方顯示提示條：`DCS-PM2 的 KPOV 定義繼承自 DCS-PM1`。繼承而來的 KPOV **不產生獨立的等級異動狀態**——等級異動仍只綁實際出現在維修報表中的 `(KPOV, 設備)` 組合。

## 12. 已知資料問題（請於來源端修正）

1. KPOV 庫有 1 筆 `小y=7, 大Y=7` 被標為 `Level 0`，應為 `Level 3`。
2. KPOV 庫第 246 列為空白列、第 247 列殘留公式 `=COUNTA(UNIQUE(L2:L245))`，建議刪除，以免日後被誤當資料。
3. `與品質相關設M-error庫` 與 `設備告警品質相關代碼庫` 內容完全重複，建議刪除其一。
4. `修護報表` 的偵測方式字典停在第 27–28 欄且無表頭，容易被誤當成資料欄。**建議移到獨立工作表**（例如 `Dim_偵測方式`）並補上表頭，匯入程式會更穩固。
5. `修護報表` 缺少 `改善生效日` 欄位（見 D-03）。
6. `設備告警代碼` 在 246 筆 KPOV 中僅 65 筆有值，其餘 KPOV 無法與告警事件關聯——這會限制未來「告警次數」口徑的覆蓋率。

v1.4（`數據庫-1011.xlsx`）：

7. `客訴報表` 8 筆中只有序號 1 填了 `設備ID`／`KPOV 編號`，其餘 7 筆無法歸到站別與 KPOV
   （畫面以「未對應 KPOV」及 `unmappedComplaints` 標示）。
8. 修護報表中鎖後蓋的 `K00051 @ A0003` 不在 KPOV 庫，無法產生等級事件，柱狀圖列為「算不出 Level」。
9. `K00056`（理線不良）改善後反而由 L2 變 L3，疑似「提升後」偵測方式填錯。
10. 1011 版移除了「設備對應參考」的 OP 區，且自動3／自動4 站位對調；系統以內建對照補足（§13.1）。
11. `KPOV-by 站` 工作表存檔時帶著自動篩選（只顯示 16 列），容易誤判資料筆數。

---

## 13. v1.4 功能規格（2026-10 實作後回填）

### 13.1 資料來源與匯入（REQ-IMP-10 ~ 17）

來源檔：`數據庫-1008.xlsx`／`數據庫-1011.xlsx`。工作表以名稱前綴比對（`importer/mapping.py` 的 `SHEET_PREFIXES`）：

| 工作表 | 角色 |
|---|---|
| `KPOV-by 站`（舊名 `KPOV库-by 站`） | KPOV 基準。1011 版 331 筆：CTP 自動站 244、OP 人工站 87 |
| `修護報表` | 維修紀錄＋偵測方式字典；新增 `改善時間`、`長期措施` 欄 |
| `設備對應參考` | 取代 `Dim_Equipment`，含 OP 人工站設備 |
| `客訴報表` | 客訴（8D），§13.10 |
| `PCN 紀錄`／`ECN 紀錄` | 變更紀錄。ECN 只供時間軸顯示（§13.8）；PCN 的切入後偵測度自 v2.19 起計入等級（§25） |
| `高風險項點檢` | Level 3 點檢項目（§13.9） |
| `鎖附設備告警`／`塗覆設備告警` | 告警明細（匯入，不呈現） |

- **REQ-IMP-10** 只有 `修護報表` 每次必須提供。其他工作表未提供（不存在或完全空白）時，**沿用目前生效批次**的資料複製到新批次，並在匯入報告列出警告。首次匯入時 KPOV 庫與設備對應仍為必要。
- **REQ-IMP-11** 維修紀錄跨批次累積：以（序號, KPOV 編號, 設備ID）比對前一批次——內容相同略過、內容有變（例如補上改善）以新版取代、新的新增；這次檔案沒有的舊紀錄保留。等級事件以合併後的全部紀錄重新推導。（⚠ 所以在 Excel 刪列不會刪除紀錄；要刪除請用 v2.20 的「刪除維修紀錄」，見 §26）
- **REQ-IMP-12** OP 人工站設備代碼：修護報表中沒有設備ID 的列即 OP 站。對照以檔案中的「設備對應參考」OP 區為準；1011 版移除該區，故內建預設 `DEFAULT_OP_EQUIPMENT`：
  人工一 插線/理線 A0001、人工二 固定散熱片 A0002、人工三 鎖後蓋 A0003、人工四 固定銅排/ 電感 A0004、
  人工五 固定保險絲/軟銅排 A0005、人工六 軟銅排1 A0006、人工七 固定絕緣片/PWB板 A0007、人工八 鎖PWB板 A0008。
- **REQ-IMP-13** 站別強制對照 `EQUIPMENT_OVERRIDES = {"鎖銅排": "OT00420118"}`（以站別為鍵；1011 版自動3／自動4 站位對調）。
- **REQ-IMP-14** KPOV 庫用到、但設備維度沒有的設備代碼，自動補入 `dim_equipment`，AR 綁定與線別篩選才找得到。
- **REQ-IMP-15** 修護報表 `長期措施` 存入 `fact_repair.long_term_measure`。
- **REQ-IMP-16** 客訴報表 Z–AE 欄存為措施層別（有填內容即視為採用）：Z 管理解、AA 技術解 CCSC 攔截、AB 技術解 KPOV 設計消除、
  AC 技術解 KPOV 攔截、AD 技術解 KPIV 防呆、AE 技術解 KPIV 智能監控。未填設備ID／KPOV 編號者標為未對應。
- **REQ-IMP-17** 新增欄位以 `app/migrations.py` 的 `ADDED_COLUMNS` 在啟動時補上，既有資料庫不需重建。

### 13.2 期間篩選（REQ-WIN-01 ~ 03）

- **REQ-WIN-01** 篩選列在線別／屬性／站別旁提供 `期間` 分段按鈕：天／週／月／年＝近 1／7／30／365 天，**預設月**，選中色 `#0086DB`。
- **REQ-WIN-02** 期間同步到網址 `?window=`（預設月不寫入），切換時各分頁表回到第 1 頁。
- **REQ-WIN-03** 連動範圍：象限圖（期初，§13.4）、客訴／製程柱狀圖（§13.5）、等級異動總覽（§13.6）、站別風險地圖（§13.7）。
  **不**連動：站別 Level 分佈圖、趨勢圖、點檢監控、Level 明細。

### 13.3 首頁版面（整線品控力總覽，取代 §8.1）

```
┌ 側邊導覽 ┬───────────────────────────────────────────────────────────┐
│          │ WJ1 DCS 品控力風險智控平台            ● 線上 N 人  [匯入資料] │
│          ├───────────────────────────────────────────────────────────┤
│          │ 線別▾  屬性▾  站別▾   期間 [天|週|月|年]                       │
│          ├──────────────────────────────┬────────────────────────────┤
│          │ 象限圖（期初 → 現在）           │ 等級異動總覽                 │
│          │ Level 0~3 計數列               │ [高風險 N] [已改善 M]        │
│          │ 客訴柱狀圖（站別 × Level）      │ 措施表（9 欄，§13.6）        │
│          │ 製程柱狀圖（站別 × Level）      │                            │
│          ├──────────────────────────────┴────────────────────────────┤
│          │ 整線 Layout（熱區點選）                                      │
│          │ 站別 Level 分佈（站別 × Level，KPOV 原始 Level）              │
│          │ 站別風險地圖（18 站卡片）                                     │
│          ├──────────────────────────────┬────────────────────────────┤
│          │ 等級異動趨勢圖                  │ Level 3 點檢監控             │
└──────────┴──────────────────────────────┴────────────────────────────┘
```
頁尾顯示資料批次檔名與匯入時間（REQ-UI-14）。

### 13.4 象限圖：期初 → 現在（REQ-QUAD-01 ~ 05）

- **REQ-QUAD-01** 母體固定為**全部 KPOV**（目前 331），四格合計不隨期間變動。
  （取代先前「只計入期間內有維修或客訴的 KPOV」的做法——該做法讓四格合計只有十幾個，易被誤讀。）
- **REQ-QUAD-02** 每格大字顯示 `期初 → 現在`：
  - 期初（灰）＝期間第一天當時的 Level：`build_states(as_of = now − 期間天數)`，只套用生效時間不晚於該時點的事件。
  - 現在（黑）＝套用到今天為止所有已生效事件後的 Level（預計改善不算）。
  - 期間涵蓋全部事件時（例：年），期初等於 KPOV 原始 Level。
- **REQ-QUAD-03** 大字下方顯示增減（`▲+n`／`▼-n`／`持平`，顏色依 REQ-UI-17）與現在的佔比；圖上方一行說明
  「每格數字：期初（近 N 天的第一天）→ 現在（KPOV 數，共 331）」。
- **REQ-QUAD-04** 點格子開 Level 明細：依**現在**的 Level 列出全部 KPOV（不受期間影響），筆數與格子右邊數字一致；保留「僅顯示有異動」開關（REQ-UI-21）。
- **REQ-QUAD-05** 有篩選時仍顯示 `全廠 N`（REQ-UI-04）。

### 13.5 站別 × Level 柱狀圖（REQ-BAR-01 ~ 05）

三張圖共用同一個元件（`StationLevelChart`）：X 軸各站、每站四根柱子 Level 0～3，柱色同四象限並加深色描邊，柱頂標數值（0 不標）。
（⚠ v2.35：改為每站一根顏色堆疊柱、柱上不標數字，見 REQ-OVW-04。）

- **REQ-BAR-01** 站別以**設備代碼**區分（同名站可能是不同設備），順序依 KPOV 庫列序（製程順序）。
  站名用 Layout 顯示名稱（去掉「（人工三）」這類括號補註），先在「/」斷行、每行最多 5 字；站數多時在框內左右捲動。
- **REQ-BAR-02** **站別 Level 分佈**（Layout 下方）：各站 KPOV 個數，依 KPOV 庫**原始 Level**；全線一覽，不套用篩選與期間。
- **REQ-BAR-03** **客訴柱狀圖**：期間內（依客訴日期）各站客訴筆數，Level 取**改善前**；套用線別／屬性／站別篩選。
  未填設備ID 者無法歸站，於圖下方註明筆數。
- **REQ-BAR-04** **製程柱狀圖**：期間內（依測試時間）各站維修筆數，Level 取該筆**惡化事件後**的 Level；套用篩選。
  算不出 Level 者（KPOV 不在 KPOV 庫）於圖下方註明筆數。
- **REQ-BAR-05** 客訴與製程的明細表不在首頁顯示，改由側邊導覽的清單頁查看（§13.10）。

### 13.6 等級異動總覽與措施表（REQ-CHG-01 ~ 06）

- （⚠ v2.35：面板加氣泡圖、無高風險時的已改善預覽與 Level 3 待處理，見 §40。）
- **REQ-CHG-01** 兩張卡片：**高風險**（期間內發生的惡化，依測試時間）、**已改善**（期間內生效的改善，依改善時間；預計改善不算）。點卡片切換下方清單，後端分頁每頁 10 筆（⚠ v2.35：總覽面板改每頁 5 筆，見 REQ-OVW-01）。
- **REQ-CHG-02** 措施表九欄（`MeasureTable`，等級異動總覽、客訴清單、製程清單共用）：
  `高風險站別｜高風險KPOV｜Level 等級變化(原)｜緊急措施｜長期措施｜措施層別｜Level 等級變化(變化後)｜改善時間｜客訴筆數`

  | 欄位 | 維修列 | 客訴列 |
  |---|---|---|
  | Level(原) | 惡化事件前→後，下方為發生日 | 改善前單一等級 |
  | 緊急措施 | 改善措施；下方紅字＝`修復時間` | 對策內容；下方紅字＝預計完成時間 |
  | 長期措施 | `long_term_measure` | — |
  | 措施層別 | ⚠ v2.0：改讀 Excel 8D 區塊（REQ-V2-MEAS-01） | Excel Z–AE 欄摘要（唯讀） |
  | Level(變化後) | 改善事件前→後；未到者標「預計」 | 改善前→改善後 |
  | 改善時間 | `改善時間`；未到者標「預計改善」，逾期標「預計・已逾期」 | 實際完成時間（未完成顯示預計） |
  | 客訴筆數 | 0 | 實際筆數 |

  表頭底色 `#1F5C7A`、最小寬度 60rem，窄欄位內左右捲動；點有對應 KPOV 的列開歷程時間軸。
- ⚠ v2.0 已移除（手動分類改由 Excel 提供，見 REQ-V2-MEAS-02）：**REQ-CHG-03** 緊急措施分類（`PUT /emergency-measures`，upsert）：技術解／管理解二選一；技術解再選 KPOV（設計消除、設備攔截）或 KPIV（防呆、智能監控），可複選；管理解填說明文字。切換分類時另一組勾選一律清除。
- ⚠ v2.0 已移除（手動分類改由 Excel 提供，見 REQ-V2-MEAS-02）：**REQ-CHG-04** 只有「高風險」清單可編輯分類（在該列下方展開編輯器）；已改善與製程清單唯讀，同一筆維修共用同一份分類。
- ⚠ v2.0 已移除（手動分類改由 Excel 提供，見 REQ-V2-MEAS-02）：**REQ-CHG-05** 分類以（維修序號, KPOV 編號, 設備代碼）為自然鍵存於 `emergency_measure`，**不掛匯入批次**，重新匯入不會遺失。
- ⚠ v2.0 已移除（手動分類改由 Excel 提供，見 REQ-V2-MEAS-02）：**REQ-CHG-06** 摘要文字格式：`技術解・KPOV：設計消除、設備攔截`／`管理解：說明`／`未分類`。

### 13.7 站別風險地圖（REQ-RISK-01 ~ 04）

- **REQ-RISK-01** 18 站卡片（Layout 熱區 12 站＋未放上熱區的 OP 人工站），標示 CTP／OP、站名、期間內維修與客訴筆數。
- **REQ-RISK-02** ~~卡片底色＝期間內維修／客訴「發生當時」最嚴重的 Level 顏色~~（v2.15 改）：卡片底色＝上方「**站別 Level 分佈**」該站 KPOV 出現過的**最高 Level**
  （例：鎖 Fuse 站有任何 Level 3 的 KPOV 就是 L3 色），兩張圖的判斷一致；該站沒有 KPOV 為白底並標「無 KPOV」；Level 3 標「高風險・L3」。
  期間內的維修／客訴筆數仍以標籤顯示，「N 站有預警」仍以期間內有維修或客訴計算。不顯示圖例。
- **REQ-RISK-03** 點卡片等同點 Layout 熱區（下方趨勢與點檢監控切到該站），再點取消。
- **REQ-RISK-04** 不套用上方篩選（全線一覽）；未填設備ID 的客訴另列「另有 N 筆客訴未對應站別」連到客訴清單。

### 13.8 歷程時間軸與 PCN／ECN（REQ-UI-19 補充）

- 時間軸由新到舊：預計改善 → 現況 → 維修事件與 PCN／ECN 依日期交錯 → 基準。同一天時 PCN／ECN 排在維修事件之後（較舊）。
- PCN 以（KPOV 編號, 設備ID）對應，無設備ID 時以（KPOV 編號, 站別）；ECN 影響站別與設備ID 皆為 NA 時視為全廠。
- PCN／ECN 只標示時間與前後狀態，**不參與等級計算**。（⚠ v2.19 起 PCN 的切入後偵測度計入等級，見 §25；ECN 仍只供顯示）

### 13.9 Level 3 點檢監控與拍照點檢（REQ-CHK-01 ~ 05）

- **REQ-CHK-01** （「每次匯入重建」v2.70 起由 §74 REQ-CKI-02 取代：以系統設定為準）點檢項目來自 `高風險項點檢` 工作表，每次匯入重建；點檢紀錄（AR 逐項點檢、拍照點檢）持續累積，
  以（設備代碼, KPOV 編號, 點檢內容）自然鍵對應，不建外鍵。
- **REQ-CHK-02** 班別：日班 08:00–18:00、夜班 20:00–06:00（廠區時區 UTC+8，`QCM_SITE_UTC_OFFSET` 可調）。兩班之間的空檔顯示剛結束的那一班。
- **REQ-CHK-03** 每個項目依點檢間隔把班別切成時段（例：10 小時班、每 2 小時一次＝5 格，20%→100%；⚠ v2.0「開線/班」＝每班 1 格，見 REQ-V2-CHK-02）；
  每格取該時段內最後一次點檢：正常（綠）、異常（紅，仍算完成）、已過未點（漏檢）、進行中、未到。同一時段點多次只算一格。
- **REQ-CHK-04** 項目狀態：正常、異常、逾期（最近一次正常但已超過間隔）、從未點檢。監控表每分鐘重抓。
- **REQ-CHK-05** 拍照點檢（`/ar/photo`）：免掃碼，選站別→項目→拍照上傳，**照片上傳成功即記一次點檢**，預設正常、可回報異常。
- **REQ-CHK-06** 點檢儀表板（`/ar/dashboard`）**只顯示拍照點檢**（AR 掃碼紀錄不顯示，資料保留）：
  - 站別良率卡片：依設備代碼彙總正常／異常次數與良率。
  - 篩選：站別、開始／結束時間。
  - 紀錄表欄位：`站別（KPOV・點檢內容、KPIV 管控等級、備註）｜狀態｜點檢時間｜照片`（⚠ v2.0 拿掉「操作」欄，見 REQ-V2-CHK-04）。
  - 照片欄為 48px 縮圖，點擊後在頁面上彈出大圖（站別、項目、狀態、時間、在新分頁開啟原圖），可按 ✕、點背景或 Esc 關閉；
    照片檔遺失時顯示「照片遺失」。
  - ⚠ v2.0 已移除：點檢紀錄不可刪除（REQ-V2-CHK-04）。
  - 「匯出紀錄（含照片）」依目前的站別與時間篩選匯出，格式見 REQ-CHK-08。
- **REQ-CHK-07** 時間的儲存與顯示：資料庫與 API 一律用 **UTC，且輸出必須帶時區**（`+00:00`；SQLite 讀回不帶時區，須經 `check_monitor.utc()` 補上）。
  前端以 `new Date()` 轉成本地時間顯示（`utils/datetime.ts` 的 `formatLocalDateTime`），**不得直接截字串**；
  `datetime-local` 輸入框的值須先轉成帶時區的 ISO 再送後端。匯出的 Excel 換成廠區時間並在表頭註明時區。
  > 修正前儀表板直接截 `isoformat()` 字串，顯示的是 UTC，比首頁點檢監控慢 8 小時。
- **REQ-CHK-08** 點檢紀錄匯出（`GET /check-inspections/export`，Excel）：
  - 篩選條件與列表相同（站別、開始／結束時間），依點檢時間**由舊到新**排列。
  - 欄位：`日期｜班別｜點檢時間（UTC+8）｜站別｜設備代碼｜KPOV 編號｜點檢內容｜點檢結果｜備註｜照片｜原圖連結`。
  - 班別（`check_monitor.shift_of`）：白班 08:00–18:00、夜班 20:00–06:00（廠區時間）；
    空檔 18–20 歸白班、06–08 歸夜班（剛結束的班，與首頁一致）；夜班跨午夜時「日期」記為開班日。
    匯出用「白班」，首頁沿用「日班」（`EXPORT_SHIFT_NAMES`）。
  - 照片：以 Pillow 縮成寬 240px 的 JPEG（依 EXIF 轉正）嵌入「照片」欄；照片檔不存在或無法讀取時寫「照片遺失」。
  - 原圖連結：前端帶 `baseUrl`（`window.location.origin`）組成可點的超連結；`baseUrl` 只接受 http／https。
  - 點檢結果為異常時以紅色粗體標示；表頭凍結。
  - 最多 1000 筆（取最新的 1000 筆）；超過時在表頭上方加提醒列，並回應標頭 `X-Export-Truncated: 1`。沒有符合的紀錄回 404。
  - 檔名 `點檢紀錄_<廠區時間>.xlsx`（`filename*` 以 RFC 5987 編碼）。

### 13.10 客訴回饋清單、製程異常清單

- `/complaints`：客訴報表（8D），後端分頁、關鍵字搜尋，新到舊。⚠ v2.3：關鍵字搜尋移除，改為 §17 的篩選。
- `/process`：修護報表，每筆維修一列，依測試時間新到舊。
- 兩頁皆使用 §13.6 的措施表欄位；客訴未對應 KPOV 者標「未對應 KPOV」。

### 13.11 外殼與導覽（REQ-NAV-01 ~ 05）

- **REQ-NAV-01** ⚠ v2.0 平台名稱改為 **CNE WJ1 DCS 品控力風險智控平台**（REQ-V2-NAV-01）；側邊欄標題與頁首一致，標題**一行顯示不換行**（側邊欄寬 17rem）。
- **REQ-NAV-02** ⚠ v2.0 已由 REQ-V2-NAV-02 取代。原側邊導覽分組：
  - 品質管控：整線品控力總覽、客訴回饋清單、製程異常清單
  - AR 點檢：點檢儀表板、拍照點檢
  - 選中項目為反藍 `#0086DB`、白字。
- **REQ-NAV-03** 桌機側邊欄可**固定**或**收合**：固定時常駐展開並推開內容；收合成 48px 窄條，滑過或點 ☰ 時浮出、移開或換頁收回；選擇記在瀏覽器（`localStorage`，失敗時預設固定）。手機版為抽屜。
- **REQ-NAV-04** ⚠ v2.27：AR 設備管理與 AR 掃描點檢已移除（見 §32 REQ-SEC-01）。
- **REQ-NAV-05** 頁首顯示線上人數（以 heartbeat 統計開著本站的分頁數）。

### 13.12 API 一覽（v1.4 新增與修訂）

| 端點 | 說明 |
|---|---|
| `GET /quadrant?view=&station=&line=&attribute=&target=&window=` | 母體全部 KPOV；給 `window` 時回 `start`（期初分佈），否則 `start: null` |
| `GET /kpov?...&window=` | `window` 保留相容，不再篩選 |
| `GET /trend` | 等級異動趨勢（累計惡化／累計改善） |
| `GET /level-changes?window=&kind=escalated或improved&page=` | 等級異動總覽，`counts` 兩張卡片＋措施表列 |
| `PUT /emergency-measures` | 緊急措施分類 upsert（§13.6） |
| `GET /station-risk?window=` | 各設備維修／客訴筆數與 `worstLevel`、`unmappedComplaints` |
| `GET /station-levels/kpov` | 各站 KPOV 原始 Level 分佈（站別依製程順序） |
| `GET /station-levels/events?window=&station=&line=&attribute=` | 各站期間內客訴／維修筆數（依 Level），另回 `unmappedComplaints`、`unknownLevel` |
| `GET /complaints/summary`、`GET /process/summary` | 客訴／製程追蹤（首頁已不使用，保留） |
| `GET /complaints`、`GET /repairs` | 客訴、製程清單頁（分頁、關鍵字）⚠ v2.3：改為 §17 的篩選與完成期限 |
| `GET /check-monitor`、`GET /check-items`、`POST /check-inspections` | Level 3 點檢監控、拍照點檢 |
| `GET /check-inspections?equipmentCode=&start=&end=&limit=` | 點檢儀表板：拍照點檢紀錄（新到舊，`inspectedAt` 帶時區的 UTC） |
| `GET /check-inspections/stats` | 依設備（站別）彙總的正常／異常次數與良率 |
| `DELETE /check-inspections/{id}` | 刪除拍照點檢紀錄與照片檔 |
| `GET /check-inspections/export?equipmentCode=&start=&end=&baseUrl=` | 匯出 Excel：班別、點檢結果、照片縮圖（REQ-CHK-08） |
| `POST /presence/heartbeat`、`POST /presence/leave` | 線上人數 |
| `GET /kpov/{kpovNo}/{equipmentCode}/history` | 新增 `changes`（PCN／ECN） |

`window` 一律為 `day|week|month|year`，其他值回 422。


---

## 14. v2.0 功能規格（qcm-system-v3，2026-10-20）

### 14.1 資料來源：數據庫-1019（REQ-V2-IMP-01 ~ 08）

- **REQ-V2-IMP-01** 只支援 `數據庫-1019.xlsx` 格式；測試只以 1019 驗證（不再用 1008／1011／raw_data）。
- **REQ-V2-IMP-02** 修護報表表頭在第 5 列（上方 4 列為 8D 分組標題）；表頭掃描列數為 8。基本欄位（A–S、BJ–BT）以名稱對應。
- **REQ-V2-IMP-03** 修護報表新增 **BM 緊急措施、BN 緊急措施時間**，存 `fact_repair.emergency_measure(_at)`。
- **REQ-V2-IMP-04** **8D 區塊**：客訴報表 I–AX 與修護報表 T–BI 結構完全相同（修護整段右移 11 欄）。欄位定義只有一份
  （`mapping.EIGHT_D_COLUMNS`，以客訴欄位字母為準），以 `EIGHT_D_HEADER_CHECKS` 的表頭文字驗證位置；
  全部對上才讀，部分對上則警告並略過（不讀錯欄）。修護報表的 8D 欄位在 `fact_repair` 加 `d8_` 前綴。
  欄位：現狀（製程單元、Y 檢測項目／偵測方式／偵測度、y 產品 KPOV／偵測方式／偵測度、品質管控力、KPIV 因子／防呆防錯有無與方式／
  監控方式與說明／x 管控等級）、原因（發生、流出）、對策（管理解判定、管理對策、技術解五項、對策內容、責任人、預計／實際完成時間、有效性判定）、
  改善後（同現狀）、改善判定。
- **REQ-V2-IMP-05**（v2.29 起由 REQ-CHK-11 取代）偵測方式字典（BW–BX）：挑選相鄰兩欄時**先比「不同分數的個數」再比筆數**——8D 區塊的「偵測方式／偵測度」欄
  分數大量重複，字典則 1–10 分各一種，避免誤抓（1019 版正確為 9 筆）。
- **REQ-V2-IMP-06** 客訴報表 BA 緊急措施、BB 緊急措施時間、改善時間、改善措施以**表頭文字**定位（位置可能再變）。1019 版只有 1 筆客訴（使用者確認）。
- **REQ-V2-IMP-07** 高風險項點檢：點檢內容欄接受「KPIV(x) 點檢內容」（舊名「點檢內容」亦可）；新增 **KPIV(x) 管控等級**
  （例「A: 防呆防錯+智能」「B／E: 防呆防錯+人工」）存 `fact_check_item.kpiv_control_level`。1019 版 10 項。
- **REQ-V2-IMP-08** 新欄位登錄於 `migrations.ADDED_COLUMNS`，既有資料庫啟動時自動補欄。

### 14.2 等級事件（REQ-V2-LIFE-01）

- **REQ-V2-LIFE-01** IMPROVE 生效時間**不得早於同一筆維修的測試時間**：改善時間多半只填日期（00:00），若早於當天稍晚的不良，
  以測試時間為準。否則事件會先套改善再套不良，現況停在惡化後的等級，前後等級也接不起來（例：K00051@A0006，修正後現況 L0）。

### 14.3 措施表與 8D 明細（REQ-V2-MEAS-01 ~ 04）

- **REQ-V2-MEAS-01** 措施表欄位來源（維修與客訴一致）：
  | 欄位 | 來源 |
  |---|---|
  | 緊急措施（下方紅字時間） | 緊急措施／緊急措施時間（修護 BM／BN；客訴同名欄） |
  | 長期措施（下方時間） | 改善措施／改善時間（修護 BR／BQ；客訴同名欄） |
  | 措施層別 | 8D 區塊的管理對策與技術解五項（有填即採用），摘要如「管理解／技術解・KPOV：設備攔截；KPIV：防呆防錯」，**唯讀** |
  | 改善時間 | 維修：IMPROVE 生效時間；客訴：改善時間，沒有時以實際完成時間（未完成以預計代替並標示） |
- **REQ-V2-MEAS-02** 移除系統內手動「措施層別」分類：`PUT /emergency-measures` 與前端編輯器刪除；`emergency_measure` 表保留但不再讀寫。
- **REQ-V2-MEAS-03** 措施表、製程風險管理、客訴案件管理的列可點，開啟**明細側欄**（`RecordDetailDrawer`）：
  - 「8D 明細」分頁：基本資料、緊急措施、長期措施（改善措施）、8D 四段（現狀盤查 → 原因 → 改善對策 → 改善後盤查）。
  - 「等級歷程」分頁：該 KPOV×設備 的時間軸（REQ-UI-19）。按 ✕ 或 Esc 關閉。
- **REQ-V2-MEAS-04** API：`GET /repairs/{id}`、`GET /complaints/{id}`（含 `eightD`）；`/repairs`、`/complaints` 清單列加 `emergencyMeasure(At)`、`improvement(At)`；
  措施表列加 `repairId`／`complaintId`，`longTerm` 改為 `{text, at}`，`layer` 只剩 `summary`。

### 14.4 點檢（REQ-V2-CHK-01 ~ 04）

- **REQ-V2-CHK-01** 點檢項目顯示 **KPIV(x) 管控等級**標籤（A 綠、B 藍、C 黃、D 橘、E 紅），出現在首頁點檢監控、拍照點檢、點檢看板。
- **REQ-V2-CHK-02** 點檢頻率只有「開線/班」時＝**每班一次**（間隔＝班長 10 小時，進度 1 格）；有「巡檢: 2h/次」時維持 2 小時一格。
- **REQ-V2-CHK-03** 點檢內容改版後，**舊項目底下的點檢紀錄不顯示**：點檢看板、統計、匯出只列目前生效批次點檢項目（設備＋KPOV＋點檢內容）的紀錄；首頁監控本來就只看目前項目。
- **REQ-V2-CHK-04** **點檢紀錄不可刪除**（稽核證據）：點檢看板拿掉「操作／刪除」欄，後端移除 `DELETE /check-inspections/{id}`。
- **REQ-V2-CHK-05**（v2.15）點檢看板的點檢紀錄表加兩欄：
  - **異常說明**：拍照點檢「回報異常」時填的內容（原本顯示在站別欄的「備註」移到這欄），不可修改。
  - **緊急措施**：工程師補填，按「儲存」寫入；有該廠權限的人都可以填寫、修改或清空；顯示最後修改人與時間。
    `PUT /check-inspections/{id}/emergency-measure`（`{emergencyMeasure}`，上限 2000 字；別的資料集的紀錄回 404）。點檢結果、照片、異常說明仍不可改。
  - 匯出 Excel 的「備註」欄改名「異常說明」，並在其後加「緊急措施」欄。

### 14.5 時間顯示（REQ-V2-TIME-01）

- **REQ-V2-TIME-01** 實際時刻（測試時間、點檢時間、匯入時間）一律以 `formatLocalDateTime` 轉本地時間顯示，不得截 ISO 字串；
  只有日期意義的欄位（緊急措施時間、改善時間、預計／實際完成）以日期顯示。修正前製程頁與措施表的發生日會差 8 小時。

### 14.6 外殼與導覽（REQ-V2-NAV-01 ~ 03）

- **REQ-V2-NAV-01** 平台名稱 **CNE WJ1 DCS 品控力風險智控平台**（側邊欄標題、瀏覽器分頁標題），標題一行不換行。
- **REQ-V2-NAV-02** 側邊導覽（平台_左邊目錄列修改方案 1015）：拿掉「品質管控」分組列；第一層
  **總覽 Overview**（`/quality`）、**製程風險管理 Process Risk Mgmt**（`/process`，修護報表）、**客訴案件管理 RMA Event**（`/complaints`）；
  **點檢控制中心 Inspection Control Center** 為兩層：**點檢看板 Dashboard**（`/ar/dashboard`）、**拍照點檢 Photo Verification**（`/ar/photo`）。
  各頁頁首標題與導覽名稱一致。
- **REQ-V2-NAV-03** 總覽頁**暫時拿掉 PM1 整線 Layout 圖**（`LayoutMap` 元件保留）；站別 Level 分佈與站別風險地圖照常顯示，點卡片仍可切換下方範圍。

### 14.7 部署：Cloudflare（REQ-V2-DEP-01 ~ 06）

- **REQ-V2-DEP-01** 架構：Cloudflare Worker（`cloudflare/src/index.ts`）提供前端靜態檔（`frontend/dist`，SPA），
  `/api/*`、`/health` 轉給後端容器（`@cloudflare/containers`，`backend/Dockerfile`）。步驟見 `DEPLOY.cloudflare.md`。
- **REQ-V2-DEP-02** 資料庫：容器內 SQLite（`/app/data/qcm.db`，WAL 模式、busy_timeout 5 秒），由 **Litestream v0.5.17**
  持續備份到 R2 的 `db/`（約每秒同步）；容器啟動時先 `litestream restore -if-replica-exists -if-db-not-exists` 再
  `litestream replicate -exec` 執行後端（`QCM_LITESTREAM=1` 啟用，見 `backend/docker-entrypoint.sh`）。不使用 D1（無交易、需重寫資料層）。
- **REQ-V2-DEP-03** 上傳檔（照片、AR 設備圖）經儲存層 `services/storage.py`：`QCM_STORAGE=local`（預設，磁碟）或 `s3`（R2，S3 相容 API，
  `QCM_S3_ENDPOINT／BUCKET／ACCESS_KEY_ID／SECRET_ACCESS_KEY／REGION`）。對外網址一律 `/api/ar/uploads/<key>`，由後端讀出回傳；
  key 只允許「子目錄/檔名.副檔名」，禁止 `..`。
- **REQ-V2-DEP-04** 後端只能 1 個執行個體（`max_instances: 1`；SQLite 單一寫入者＋線上人數在記憶體），`getContainer` 固定同一名稱。
  閒置 30 分鐘休眠（`sleepAfter`），喚醒時自 R2 還原。
- **REQ-V2-DEP-05** R2 金鑰以 `wrangler secret put` 設定，不進版控；`cloudflare/.dev.vars` 列入 `.gitignore`。
- **REQ-V2-DEP-06** 本機驗證：`cloudflare/docker-compose.sim.yml`（後端不掛 volume、SeaweedFS 扮演 R2、nginx 扮演 Worker 路由），
  刪除重建後端容器後資料與照片須完整還原（Windows 的 `wrangler dev` 不支援容器）。

### 14.8 驗收條件（v2.0，以數據庫-1019 為準）

| # | 條件 |
|---|---|
| **AC-V2-1** | 匯入：偵測方式字典 9 筆、KPOV 331、維修 28、等級事件 52、點檢項目 10、客訴 1；無查不到字典的偵測方式 |
| **AC-V2-2** | 28 筆維修皆有緊急措施與時間；8D 欄位（例 ALG25B01310WB：Level 2 → 0、責任人肖華陽、預計 2025-12-30、實際 2026-04-08） |
| **AC-V2-3** | 客訴序號 1：緊急措施「1. 已導入使用智能電鎖…」2026-05-11、改善措施 2025-12-05、KPIV 管控等級 E → A |
| **AC-V2-4** | 點檢監控：「開線/班」項目 1 格、K00053 巡檢 2h 為 5 格；鎖軟銅排2 為 OT00420108、管控等級 A |
| **AC-V2-5** | K00051@A0006（IOW26A00347W0）：改善不早於不良，現況 Level 0 |
| **AC-V2-6** | `PUT /emergency-measures`、`DELETE /check-inspections/{id}` 皆不存在（404／405） |
| **AC-V2-7** | e2e：瀏覽器開前後端，逐頁檢查並截圖存於 `docs/e2e/` |
| **AC-V2-8** | Cloudflare 模擬：S3 模式下照片寫入 bucket 並可經 `/api/ar/uploads` 讀取；後端容器刪除重建後，資料庫（331 KPOV）與照片自 R2 還原；還原後的新寫入在下次重建後仍在 |
| **AC-V2-9** | `wrangler deploy --dry-run` 通過（設定、容器映像建置、靜態檔） |

---

## 15. v2.1 權限控管 RBAC（2026-10-26）

### 15.1 角色與權限（REQ-RBAC-01 ~ 06）

| 角色 | 代碼 | 看資料 | 拍照點檢 | 匯入 Excel | 使用者管理 |
|---|---|---|---|---|---|
| 最高權限管理者 | `super_admin` | 所有廠 | ✓ | 任何廠 | 所有帳號；**唯一能指派廠管理者** |
| 廠管理者 | `plant_admin` | 自己的廠 | ✓ | 只限檔名廠別＝自己的廠 | 自己廠的一般使用者（新增、改名、停用／啟用、重設密碼） |
| 一般使用者 | `user` | 自己的廠 | ✓ | ✗ | ✗ |

- **REQ-RBAC-01** 權限只管到**廠**（WJ1～WJ8）；同一個廠的所有線都看得到。
- **REQ-RBAC-02** 「修改內容」＝匯入新的 Excel；只有管理者能匯入。一般使用者畫面上不顯示「匯入資料」與「系統管理」。
- **REQ-RBAC-03** 廠管理者新增帳號時，角色固定為一般使用者、廠別固定為自己的廠（後端強制，不採用前端送來的值）。
- **REQ-RBAC-04** 角色與廠別只有最高權限管理者能改；任何人都不能停用自己、也不能改自己的角色或廠別。
- **REQ-RBAC-05** 拍照點檢的照片 `/api/ar/uploads/checks/…` 需登入，且照片所屬資料集的廠必須是使用者可看的廠；
  其他上傳檔（AR 設備圖檔）只開放最高權限管理者。照片回應 `Cache-Control: private, no-store`，登出後不能從瀏覽器快取看到。
- **REQ-RBAC-06** ⚠ v2.27：AR 掃碼相關 API 已移除；`/api/ar/uploads/*` 只剩拍照點檢照片（REQ-RBAC-05）。⚠ v2.33：另有 Level 3 不良圖片，權限相同（§38）。

### 15.2 帳號與登入（REQ-AUTH-01 ~ 07）

- **REQ-AUTH-01** 帳號由系統自建（資料表 `app_user`）：帳號（唯一，英數字與 `_ . - @`，3～64 字）、名稱、角色、廠別（最高權限管理者為空）、
  啟用狀態、`token_version`、建立時間、最後登入時間。
- **REQ-AUTH-02** 密碼至少 8 碼；以 scrypt＋隨機 salt 雜湊儲存，比對用常數時間。
- **REQ-AUTH-03** 登入成功發 JWT（HS256，有效 12 小時），放在 httpOnly cookie `qcm_session`（SameSite=Lax；HTTPS 時加 Secure，依 `X-Forwarded-Proto` 判斷）。
  前端碰不到權杖。簽章金鑰為 `QCM_JWT_SECRET`；未設定時以隨機值啟動並警告（重啟後所有人需重新登入）。
- **REQ-AUTH-04** 每次請求都回資料庫確認帳號仍啟用、且權杖的 `ver` 等於 `token_version`。停用、重設密碼、修改密碼、變更角色或廠別時
  `token_version` 加一，該帳號的舊權杖立即失效。
- **REQ-AUTH-05** 除 `/health` 與 `POST /api/v1/auth/login` 外，所有 `/api/*` 都需登入（未登入 401）。前端收到 401 一律回登入頁，
  登入後回到原本的頁面。
- **REQ-AUTH-06** 啟動時若資料庫沒有任何最高權限管理者，依 `QCM_ADMIN_USERNAME`／`QCM_ADMIN_PASSWORD` 建立第一位（名稱「系統管理員」）；
  未設定或密碼不符規則時只記錄警告、不建立。已有最高權限管理者後，這兩個變數不再有作用。
  （v2.16）例外：`QCM_ADMIN_RESET=1` 時，啟動會把 `QCM_ADMIN_USERNAME` 的密碼重設為 `QCM_ADMIN_PASSWORD`，並設為啟用中的最高權限管理者（舊登入全部失效）；
  帳號不存在就建立。供忘記唯一管理者密碼、或主機無法進入（Cloudflare 容器）時使用，**用完必須移除**，否則每次重啟都會重設。Cloudflare 以 secret 傳入，VM 寫在 `.env`。
- **REQ-AUTH-07** 停用的帳號登入回 403「帳號已停用，請洽管理者」；帳號或密碼錯誤回 401「帳號或密碼錯誤」（不區分帳號是否存在）。

### 15.3 資料集：一條線的生效資料（REQ-DS-01 ~ 06）

- **REQ-DS-01** 匯入檔名規則：`^(WJ[1-8])-([A-Za-z0-9]+)-([A-Za-z0-9]+)-數據庫-(\d{4})\.xlsx?$`，即
  `廠-產品廠-線別-數據庫-月日.xlsx`（例 `WJ1-DCS-PM1-數據庫-1026.xlsx`）。不符合回 422，訊息附正確範例。
- **REQ-DS-02** 資料集 key＝`廠-產品廠-線別`（例 `WJ1-DCS-PM1`）。`import_batch` 新增 `plant`、`factory`、`line_code`、`dataset`、`data_date`。
- **REQ-DS-03** 每個資料集只有一個生效批次：匯入時只停用**同一資料集**的舊批次；沿用上一批與維修累積也只看同一資料集。
- **REQ-DS-04** 拍照點檢紀錄 `check_photo_inspection.dataset` 記錄所屬的線（不同廠可能有相同設備代碼）；列表、統計、匯出依目前資料集過濾。
- **REQ-DS-05** 前端以 header `X-QCM-Dataset` 指定資料集；瀏覽器直接下載（匯出 Excel）改用 `?dataset=`，權限檢查相同。
  未指定時用使用者可看的第一個資料集。指定別廠回 403；該資料集尚無資料回 404「尚無資料，請管理者匯入 Excel」。
- **REQ-DS-06** 舊版資料升級時（`migrations.ensure_schema` 補欄位）一律歸到 `WJ1-DCS-PM1`。

### 15.4 API

| 方法 | 路徑 | 權限 | 說明 |
|---|---|---|---|
| POST | `/api/v1/auth/login` | 公開 | `{username, password}`；設 cookie，回使用者 |
| POST | `/api/v1/auth/logout` | 登入 | 清除 cookie |
| GET | `/api/v1/auth/me` | 登入 | 使用者＋可看的 `datasets` |
| POST | `/api/v1/auth/password` | 登入 | `{oldPassword, newPassword}` 改自己的密碼 |
| GET | `/api/v1/datasets` | 登入 | 可看的生效資料集：`key, plant, factory, line, filename, importedAt` |
| GET／POST | `/api/v1/users` | 管理者 | 列表（廠管理者只看自己廠）／新增 |
| PATCH | `/api/v1/users/{id}` | 管理者 | `{displayName?, role?, plant?, isActive?}`；角色與廠別限最高權限管理者 |
| POST | `/api/v1/users/{id}/reset-password` | 管理者 | `{password}` |
| POST | `/api/v1/import` | 管理者 | 依檔名決定資料集；回傳 `batch.dataset` |

其餘 `/api/v1/*` 不變，皆依 §15.3 的資料集取資料。

### 15.5 畫面（REQ-RBAC-UI-01 ~ 05）

- **REQ-RBAC-UI-01** 登入頁 `/login`：帳號、密碼、錯誤訊息；「忘記密碼請洽各廠管理者重設」。
- **REQ-RBAC-UI-02** 頁首：**廠／線別**下拉（依廠分組；只有一個資料集時顯示文字；沒有資料時顯示「尚無資料」），
  切換後各頁重新載入；選擇記在瀏覽器（`localStorage qcm.dataset`），失效時改用第一個。
- **REQ-RBAC-UI-03** 頁首右側使用者選單：名稱、角色・廠別、帳號、**修改密碼**、**登出**。
- **REQ-RBAC-UI-04** 匯入對話框標明檔名格式；匯入成功後更新線別清單並切到剛匯入的線。總覽「尚無資料」畫面包在頁框內（仍可登出、切換線別）；
  一般使用者看到「請洽廠管理者匯入 Excel」。
- **REQ-RBAC-UI-05** 側邊欄「系統管理 › 使用者管理」（`/admin/users`，只有管理者看得到，一般使用者直接開會被導回總覽）：
  表格（帳號、名稱、角色、廠別、狀態、最後登入）、新增、編輯、重設密碼、停用／啟用。廠管理者的角色與廠別欄位鎖定。

### 15.6 部署設定（REQ-RBAC-DEP-01）

| 變數 | 說明 |
|---|---|
| `QCM_JWT_SECRET` | 必填（長隨機字串）；改掉會讓所有人登出 |
| `QCM_ADMIN_USERNAME`／`QCM_ADMIN_PASSWORD` | 第一位最高權限管理者（只在還沒有時建立） |

VM：`docker-compose.yml`／`.env.example`／`DEPLOY.vm.md`；Zeabur：api Variables（v2.74 起不再部署到 Zeabur，見 §78）；
Cloudflare：`wrangler secret put`（`cloudflare/src/index.ts` 有設定才傳入）。

### 15.7 驗收條件

| # | 條件 |
|---|---|
| **AC-RBAC-1** | 未登入呼叫 `/api/v1/*`、照片網址皆 401；帳密錯誤 401；JWT 竄改或過期無效 |
| **AC-RBAC-2** | 三個資料集（WJ1-DCS-PM1、WJ1-DCS-PM2、WJ2-DCS-PM1）各自生效；重新匯入 PM1 不影響 PM2 |
| **AC-RBAC-3** | WJ2 一般使用者只看得到 WJ2 的線；指定 WJ1（header 或 `?dataset=`）403；匯入 403；使用者管理 403 |
| **AC-RBAC-4** | WJ2 廠管理者：匯入 WJ1 檔名 403、WJ2 檔名成功；不能建立廠管理者；看不到也改不了別廠帳號；不能停用自己 |
| **AC-RBAC-5** | 不合格檔名 422 且訊息含範例；密碼少於 8 碼 422；帳號重複 409 |
| **AC-RBAC-6** | 停用帳號或重設密碼後，舊權杖立即 401；停用帳號再登入 403 |
| **AC-RBAC-7** | 照片跨廠存取被拒；同廠可看 |
| **AC-RBAC-8** | e2e（截圖 `docs/e2e/2026-10-26-13～26`）：錯誤密碼 → 最高權限管理者匯入三條線、不合格檔名被拒、指派 WJ2 廠管理者 → 廠管理者新增一般使用者（角色／廠別鎖定）、匯入別廠被拒、匯入新線並自動切換 → 一般使用者看不到匯入與系統管理、拍照點檢、看板顯示照片、切線後紀錄隔離 → 帳號被停用後自動回登入頁 |

---

## 16. v2.2 總覽廣播（2026-10-26）

### 16.1 畫面（REQ-BC-01 ~ 05）

- **REQ-BC-01** 總覽頁標題列下方、篩選器上方顯示「廣播」列，三則訊息並排（窄螢幕改為上下排）。
  廣播一律看**目前這條線的全部 KPOV**，**不受線別／屬性／站別篩選器影響**，只跟**期間**（天／週／月／年）連動。
- **REQ-BC-02** a. **Level 3 個數**：期初（期間第一天當時）→ 現在，與象限圖同一套算法（`build_states(as_of=期初)`）。
  - 增加：紅色「增加 N 項（期初 → 現在）」
  - 減少：綠色「減少 N 項（期初 → 現在）」
  - 不變：灰色「無變化，維持 N 項」
- **REQ-BC-03** b. **當班點檢次數**：只看當班（白班 08:00–18:00、夜班 20:00–06:00；兩班之間的空檔顯示剛結束的那一班並標「已結束」），
  「已點檢 X / Y 次」。Y＝所有點檢項目在當班的應點檢時段數，X＝其中已拍照點檢的時段數（與點檢監控的時段相同，§14.4）；
  有異常時加「異常 N」。顏色：有異常紅、全部完成綠、班已結束仍未完成黃、進行中藍。
- **REQ-BC-04** c. **站別等級提升**：期間內有 ESCALATED 事件（依不良發生時間，與等級異動總覽的惡化筆數相同）的站別。
  - 沒有：綠色「無站別等級提升」
  - 有：紅色「N 站提升：」，列出最多 3 站，各站顯示最近一次的 Level 變化（L2 ↑ L3）。超過 3 站時結尾加「等」，滑鼠移上去看完整清單。
- **REQ-BC-05** 每 60 秒自動更新（拍照點檢在其他裝置上進行）；切換期間、匯入新資料、切換線別時立即更新。

> v2.7 起畫面改為跑馬燈（§16.4）；REQ-BC-02～04 的統計仍保留在 API，供其他用途。

### 16.2 API

`GET /api/v1/broadcast?window=day|week|month|year`（登入；資料集依 §15.3）

```json
{
  "window": "month", "since": "…",
  "alerts": [
    { "kind": "escalatedL3", "station": "軟銅排1", "equipmentCode": "…", "kpovNo": "K00051", "text": "(KPOV 名稱)", "levelBefore": 2, "levelAfter": 3 },
    { "kind": "level3New", "station": "…", "equipmentCode": "…", "kpovNo": "…", "text": "(KPOV 名稱)" },
    { "kind": "warn", "station": "…", "equipmentCode": "…", "kpovNo": "…", "text": "(點檢內容)", "count": 1 },
    { "kind": "missed", "station": "…", "equipmentCode": "…", "kpovNo": "…", "text": "(點檢內容)", "count": 2 }
  ],
  "level3": { "start": 8, "now": 6, "delta": -2 },
  "inspection": {
    "shift": { "name": "夜班", "label": "夜班 20:00–06:00", "start": "…", "end": "…", "ended": false },
    "items": 8, "expected": 24, "completed": 2, "warn": 0
  },
  "escalations": [{ "station": "軟銅排1", "kpovNo": "K00051", "kpovName": "…", "equipmentCode": "…",
                    "levelBefore": 2, "levelAfter": 3, "at": "…" }],
  "escalatedStations": ["軟銅排1"]
}
```

### 16.3 驗收條件

| # | 條件 |
|---|---|
| **AC-BC-1** | 各期間的 `level3` 等於 `/quadrant?window=` 的 `start.level3 → scope.level3` |
| **AC-BC-2** | `inspection.expected／completed` 等於 `/check-monitor` 各項 `slots` 數與 `completed` 加總；班別名稱為白班／夜班 |
| **AC-BC-3** | `escalations` 筆數等於 `/level-changes?window=` 的 `counts.escalated`，且全部為升級 |
| **AC-BC-4** | 未登入 401 |
| **AC-BC-5** | e2e（`docs/e2e/2026-10-26-27～28`）：夜班拍照 2 次後廣播顯示「已點檢 2 / 24 次」；月：Level 3 減少 2 項（8 → 6）、1 站提升（軟銅排1 L2↑L3）；切到年：Level 3 無變化、6 站提升 |

### 16.4 v2.7 跑馬燈（REQ-BC-06 ~ 09）

- **REQ-BC-06** 廣播列改為單行**無限跑馬燈**，只顯示需要關注的項目（`alerts`），依嚴重度排序：（v2.66 起由 §70 REQ-BLK-04 取代：上方多一列固定的 Block）
  1. **升到 Level 3**（期間內 ESCALATED 且升級後為 L3；同一 KPOV 取最近一次）：站別、KPOV 名稱、L2 ↑ L3
  2. **新增 Level 3**（期初不是 L3、現在是 L3，且未在 1. 列出）：站別、KPOV 名稱
  3. **點檢異常**（當班有異常結果的時段）：站別、點檢內容、異常 N 次
  4. **漏點檢**（當班已結束卻沒點檢的時段，§14.4）：站別、點檢內容、N 個時段未點檢
  各項前面的標籤註明範圍（Level 類用期間，例「近 30 天」；點檢類用白班／夜班）。「廣播」旁的紅色數字＝項目數。
- **REQ-BC-07** 跑馬燈一開始內容就在畫面上（從 0 開始往左捲），後面接一模一樣的一份；捲完一份（-50%）剛好接回起點，看起來無限循環。
  內容比畫面窄時先重複到至少一個畫面寬，避免出現空白。速度固定約 60 px／秒（內容越多一圈越久）；滑鼠移上去暫停。（v2.16 起系統設定「減少動態效果」時也照常捲動，使用者要求廣播一定要跑。）
- **REQ-BC-08** 沒有任何關注項目時不捲動，顯示一行綠字「目前沒有需要關注的項目（當班無漏點檢與異常、期間內無新增 Level 3）」。
- **REQ-BC-09** 每 60 秒自動更新（同 REQ-BC-05）。Level 3 減少、站別升到 L2 等不需處理的變化不再顯示。

| # | 條件 |
|---|---|
| **AC-BC-6** | 整合（1019）：當班一筆異常點檢 → `alerts` 有 1 筆 warn（count 1）；missed 的 count 合計＝點檢監控 missed 時段數；escalatedL3＝期間內升到 L3 的 KPOV；level3New 與 escalatedL3 不重複 |

---

## 17. v2.3 完成期限與清單篩選（2026-10-26）

適用：**製程風險管理**（修護報表 `GET /api/v1/repairs`）與**客訴案件管理**（客訴報表 `GET /api/v1/complaints`）。原本的關鍵字搜尋（`q`）移除。

### 17.1 完成期限（REQ-DUE-01 ~ 04）

- **REQ-DUE-01** 一律以 **8D 預計完成時間 vs 實際完成時間** 判定（修護報表 8D 區塊；客訴報表 AH／AI 欄），日期換成廠區當地日期，天數為日曆天：

| 狀態 | 條件 | 逾期天數 |
|---|---|---|
| 預計完成（未到期） | 沒有實際完成，且預計完成 ≥ 今天 | — |
| 逾期 | 有實際完成且實際 > 預計 | 實際 − 預計 |
| 逾期 | 沒有實際完成，且預計完成 < 今天 | 今天 − 預計 |
| 準時完成 | 有實際完成且實際 ≤ 預計 | — |
| 不列入 | 沒有預計完成 | — |

- **REQ-DUE-02** 逾期分組：**7 天內**（1–6 天）、**7–14 天**、**14 天以上**（15 天起）。
- **REQ-DUE-03** 圓餅圖放在頁面最上方，共四塊：預計完成（未到期）＋三組逾期；**準時完成與沒有預計完成的不列入**。中央顯示逾期總數，旁邊列出預計完成數、逾期數與四組圖例。
  圓餅依目前的其他篩選條件統計（不受「完成期限」篩選影響）；點圓餅、圖例或「預計完成／逾期」按鈕即以該組篩選清單，再點一次取消。
- **REQ-DUE-05**（v2.15）圓餅左邊加比率卡，圓餅移到右邊：**製程＝完成率**（8D 有實際完成日期的筆數／總數）、**客訴＝結案率**（客訴報表 AX「改善判定」為 OK 的筆數／總數）。
  分母與圓餅同一組篩選結果（不受「完成期限」篩選影響）；API 的清單回應多 `rate: {done, total}`。
- **REQ-DUE-04** 逾期以紅色標示（準時完成以綠色「已完成」＋實際完成日標示；未到期不另加標記）：製程頁在「改善時間」欄（保留原本的「預計改善」標記）下方加紅底「逾期 N 天」與「預計 … ・實際 …（或未完成）」；
  客訴頁的「預計完成」日期轉紅，「實際完成」欄下方加同樣的紅色標記。

### 17.2 篩選（REQ-FLT-01 ~ 03）

| 篩選 | 製程風險管理 | 客訴案件管理 | 參數 |
|---|---|---|---|
| 發生時間（日期範圍） | 測試時間 | 日期（E 欄） | `occurredFrom`、`occurredTo` |
| 多選 | 機種 | **客戶**（客訴報表沒有機種欄位） | `group`（可重複） |
| 多選 | 站別 | 站別（KPOV 對應的站別；對不到時用製程單元） | `station`（可重複） |
| 多選 | KPOV（顯示名稱，值為 KPOV 編號） | 同左 | `kpov`（可重複） |
| 日期範圍 | 改善時間 | 改善時間（BE 欄） | `improvedFrom`、`improvedTo` |
| 單選 | 完成期限：預計完成／已完成（準時）／全部逾期／7 天內／7–14 天／14 天以上 | 同左 | `due`＝`planned`／`ontime`／`overdue`／`lt7`／`d7_14`／`gt14` |

- **REQ-FLT-01** 日期為廠區當地日期（`YYYY-MM-DD`），起訖皆含；有給範圍時沒有該日期的資料不符合。
- **REQ-FLT-02** 多選以重複的查詢參數傳入（`?station=A&station=B`），同一項內為「或」、不同項之間為「且」；篩選改變時回到第 1 頁。
- **REQ-FLT-03** 選項（`options.groups／stations／kpovs`）取自該資料集全部資料，不隨篩選縮減。客訴頁表格新增「站別」「KPOV」「改善時間」欄。

### 17.3 API 回應

兩個清單在原本的分頁欄位外，每列多 `due`（`{status, overdueDays, bucket, plannedAt, doneAt}` 或 `null`），另回：

```json
{ "dueStats": { "planned": 0, "overdue": 9, "lt7": 6, "d7_14": 0, "gt14": 3 },
  "options": { "groups": ["3915102661", "…"], "stations": ["…"], "kpovs": [{ "value": "K00004", "label": "浮鎖" }] } }
```

### 17.4 驗收條件

| # | 條件 |
|---|---|
| **AC-DUE-1** | 單元：未完成且今天到期＝預計完成；未完成過期 7 天＝7–14 天；預計 2025-12-30／實際 2026-04-08＝逾期 99 天（14 天以上）；實際＝預計為準時、不進圓餅；1／6／7／14／15 天分組正確 |
| **AC-DUE-2** | 1026 修護報表 30 筆：逾期 9（7 天內 6、7–14 天 0、14 天以上 3）、預計完成 0；各 `due` 篩選的筆數等於圓餅該組，且圓餅不變；`due=bad` 422 |
| **AC-DUE-3** | 機種、站別（兩站）、KPOV、測試時間 10 月（3 筆）、改善時間篩選結果與逐筆比對一致；測試時間以廠區日期判定 |
| **AC-DUE-4** | 客訴：站別取 KPOV 對應（鎖銅排）、客戶篩選、日期篩選；1019 唯一一筆客訴準時完成 |
| **AC-DUE-6** | 1026 修護報表：`due=ontime` 21 筆，與逾期 9、預計完成 0 合計 30；製程頁改善時間欄與客訴頁實際完成欄顯示綠色「已完成」（`docs/e2e/2026-10-26-33`） |
| **AC-DUE-5** | e2e（`docs/e2e/2026-10-26-29～32`）：製程頁圓餅 9 逾期；點「逾期 14 天以上」清單剩 3 筆且改善時間欄紅色「逾期 29／99 天」；測試時間 8/1–10/31＋機種 3915102661 → 6 筆、逾期 2；客訴頁圓餅與篩選 |

---

## 18. v2.4 點檢看板：趨勢與異常分布（2026-10-26）

### 18.1 畫面（REQ-CHT-01 ~ 04）

> 圖的數量與標題由 §55（v2.50）取代；計算規則不變。

- **REQ-CHT-01** 點檢看板「站別良率總覽」卡片上方新增一列，寬螢幕（≥ lg）左右各半、窄螢幕上下排；右上角期間切換「近 7／14／30 天」（預設 14 天），兩張圖共用。
  一律看目前這條線的全部點檢項目，不受下方點檢紀錄的站別／時間篩選影響；按「重新整理」時一併更新。
- **REQ-CHT-02** 左半：**異常次數與漏點檢數**折線（依日）。
  - 異常次數＝拍照點檢結果為異常的次數，**加上匯入的歷史點檢數量（§19）中結果為異常的筆數**（v2.6）；依所屬班別的**開班日**歸日（夜班跨午夜算開班當天；兩班之間的空檔歸剛結束的班，與匯出相同）。
  - ~~漏點檢只依拍照點檢計算~~（v2.6～v2.10）。**v2.11 起匯入的點檢也算進點檢時段**：某時段內有匯入的點檢（依設備代碼＋點檢內容對回目前的點檢項目；對不到的舊文字不算）就不算漏點檢。
    起算點仍是第一筆**拍照點檢**所在的班，匯入的舊資料不會讓起算點提前（正式系統為 10/21）。期間內有匯入資料時，圖下說明註明筆數。
  - 漏點檢數＝各點檢項目在當日各班的點檢時段（與點檢監控 §14.4 相同：開線/班一班一格、巡檢依間隔切格）中，**已結束卻沒有拍照點檢**的格數；進行中與未到的時段不算。
  - 漏點檢**從這條線第一筆拍照點檢所在的班開始算**（系統啟用前的日子不算漏點檢）；尚無拍照點檢時不計。標題旁顯示期間內異常與漏點檢總數。
- **REQ-CHT-05**（v2.12）漏點檢另外排除：
  - **試運行期間**：起算日 `QCM_CHECK_MISSED_FROM`（預設 `2026-10-21`；v2.12 原為 10/27，v2.15 依使用者改為 10/21）之前的班別不算；實際起算＝「第一筆拍照點檢所在的班」與「起算日日班 08:00」取較晚者（`trackingFrom`）。
  - **不生產的星期**：`QCM_CHECK_OFF_WEEKDAYS`（0＝週一 … 6＝週日，逗號分隔；預設 `6`＝週日），依班別的開班日判斷。
  - **沒開線的班**：整班沒有任何點檢紀錄（拍照或匯入，不限目前點檢項目）的班別，視為沒有生產，不算應點檢也不算漏點檢。
  只影響點檢趨勢的漏點檢；點檢監控與廣播的當班漏點檢不變。圖下說明改為「自 YYYY-MM-DD 起算（之前為試運行）；星期日與整班沒有任何點檢的班別不算」。
- **REQ-CHT-06**（v2.15）起算日與星期日擴大到整個點檢看板：
  - **異常次數、KPIV 異常分布、站別卡片的正常／異常次數**也只算起算日（同 `QCM_CHECK_MISSED_FROM`）之後的點檢（拍照與匯入都一樣），依班別開班日判斷；點檢紀錄清單與匯出仍列出全部。
  - 看板加「**不含星期日**」勾選（預設勾），同時控制趨勢圖、圓餅與站別卡片：勾選時異常次數、漏點檢、卡片都不算星期日；取消勾選時星期日照算（漏點檢仍排除整班沒有紀錄的班）。
    API：`/check-inspections/trend` 與 `/check-inspections/stats` 加 `excludeOffDays`（預設 `true`）；趨勢回應多 `countFrom`、`excludeOffDays`。
- **REQ-CHT-03** 右半：**KPIV 點檢內容異常分布**圓餅（v2.6 起**只畫異常**，不畫「正常」）：每個有異常的點檢項目一塊（依異常次數多到少，最多 6 塊，超過的合併為「其他 N 項」）；
  中央顯示期間內異常次數。圖例列出點檢內容（名稱）、站別與異常次數；下方小字「共 N 次點檢（含匯入 M 次），異常 X 次・異常率 Y%」。
  期間內有點檢但都正常時顯示「期間內 N 次點檢都正常，沒有異常」；沒有點檢時顯示「期間內沒有點檢」。
  匯入列沒有 KPOV 編號：依設備代碼＋點檢內容對回目前的點檢項目，與拍照點檢合為同一塊；對不到的（舊點檢內容文字已改）另列一項，站別用檔案的站別。
- **REQ-CHT-04** 顏色：異常線橘、漏點檢線紫；異常扇形為暖色系。

### 18.2 API

`GET /api/v1/check-inspections/trend?days=14`（1–90；登入；資料集依 §15.3）

```json
{ "days": 14, "since": "…", "trackingFrom": "…(第一筆點檢所在班的開班時間)",
  "series": [{ "date": "2026-10-25", "warn": 1, "inspected": 2, "missed": 4, "expected": 6 }],
  "items": [{ "station": "…", "equipmentCode": "…", "kpovNo": "…", "checkContent": "…", "kpivControlLevel": "B", "total": 2, "warn": 1 }],
  "totals": { "total": 241, "ok": 217, "warn": 24, "missed": 75, "imported": 0 } }
```

`total`／`ok`／`warn`／`series[].warn`／`series[].inspected`／`items` 皆含期間內的匯入列；`totals.imported`＝其中匯入列的筆數；`missed` 的時段比對含匯入列（v2.11）。

### 18.3 驗收條件

| # | 條件 |
|---|---|
| **AC-CHT-1** | 單元：開線/班（一班一格）與每 5 小時（一班兩格）兩項；第一筆點檢之前的日子漏點檢 0；已結束的班未點的格計入漏點檢；夜班 21:00 的異常歸開班日；進行中的班只算已結束的格 |
| **AC-CHT-2** | 沒有拍照點檢時 series 全 0、trackingFrom 為 null；`days=0` 422 |
| **AC-CHT-3** | e2e（`docs/e2e/2026-10-26-34～36`，以模擬的 6 天點檢資料）：左右兩半版面；折線 10/20 起有值、今天日班未點顯示 24 格漏點檢；圓餅異常率 10.0%（241 次中 24 次異常）、6 個點檢項目＋正常；切換 7／14／30 天重新查詢 |
| **AC-CHT-4** | v2.6／v2.11 單元：匯入列算入每日異常／點檢次數與分布（依設備代碼＋點檢內容對回點檢項目、對不到另列），期間外不算；匯入的點檢填掉該時段的漏點檢，第一筆拍照點檢前的日子漏點檢仍為 0；整合：API `totals.imported`＝期間內匯入筆數 |
| **AC-CHT-6** | v2.12 單元：起算日前、週日、整班沒有紀錄的班 expected／missed 皆 0；只有一筆對不到項目的匯入也算有開線 |
| **AC-CHT-5** | v2.6 e2e（`docs/e2e/2026-10-27-41～43`，1026＋兩份點檢紀錄、無拍照點檢）：匯入後折線 10/16 1、10/21 1、10/26 3（共 5），漏點檢 0；圓餅只有 3 個異常項目（3／1／1 次）、中央 5、下方「共 190 次點檢（含匯入 190 次）…異常率 2.6%」；清除匯入後兩張圖回到空白 |

---

## 19. v2.5 匯入歷史點檢數量（2026-10-26）

### 19.1 目的與範圍（REQ-CNT-01 ~ 06）

- **REQ-CNT-01** 重新部署（例：Zeabur）後拍照點檢紀錄會從零開始；最高權限管理者可把舊系統匯出的點檢紀錄 Excel 匯入，**只補回點檢看板站別卡片的正常／異常／共 N 次**。
  匯入的資料**不**出現在點檢紀錄列表、匯出、點檢監控與廣播。
  v2.6 起**會**算入點檢趨勢的異常次數與 KPIV 異常分布（§18.1），但不影響漏點檢；匯入或清除後關閉對話框，卡片與趨勢圖一起重新載入。
- **REQ-CNT-02** 只有 `super_admin` 看得到「匯入歷史點檢數量」按鈕，也只有它能呼叫匯入／查詢／清除 API（其他角色 403）；匯入到目前選的線（§15.3）。卡片數字所有人都看得到。
- **REQ-CNT-03** 格式：建議直接用本系統點檢看板「匯出紀錄（含照片）」的檔案；舊版（v2）匯出也可。依**表頭名稱**找欄位（前 3 列內），不看順序：

| 欄位 | 必要 | 表頭 |
|---|---|---|
| 設備代碼 | ✓ | 設備代碼 |
| 點檢結果 | ✓ | 點檢結果（正常／異常；也接受 ok／warn） |
| 點檢時間 | ✓ | 點檢時間（UTC+8）或 點檢時間；Excel 日期或 `YYYY-MM-DD HH:MM:SS`，一律視為廠區時間 |
| 站別、點檢內容 | 選填 | 站別、點檢內容 |

- **REQ-CNT-04** 去重：以（資料集, 設備代碼, 點檢內容, 點檢時間到秒）判定同一筆。已匯入過、系統內已有同一筆拍照點檢、或同一份檔案內重複的列都略過；重複匯入同一份不會重算。
  v2.9：「系統內已有的拍照點檢」只算**目前點檢項目底下**、卡片與趨勢圖有算到的（REQ-V2-CHK-03）。點檢內容改版後（例：「絕緣片數量管控, 點檢: 24pcs/h」→「確認當站有做絕緣片數量管控, 點檢: 48pcs/2h」），
  舊文字的拍照點檢不再顯示，匯入時要能補回。對齊手動盤點時：先「清除匯入數量」，再匯入盤點的 Excel（讀第一個工作表），卡片＝拍照點檢（目前項目）＋匯入，與 Excel 筆數相同。
  實測（1026＋`點檢紀錄1028.xlsx` 160 筆：正常 149、異常 11）：清除後匯入新增 127、與拍照點檢重複 33；卡片與近 14 天趨勢皆為 160／149／11；再匯入一次全部重複。
  缺設備代碼、點檢結果不是正常／異常、時間無法辨識的列略過，回報前 5 個原因。
- **REQ-CNT-05** 卡片計數＝目前點檢項目的拍照點檢（§14.4）＋匯入列（依設備代碼；不受目前點檢項目過濾，舊點檢內容的文字可能已改）。站名優先取 KPOV 庫，沒有時用檔案的站別。
  卡片「共 N 次」旁顯示「（含匯入 M 次）」。
- **REQ-CNT-07**（v2.10）對話框的「**覆蓋**」勾選（預設不勾）：勾選時，檔案解析成功後先刪除這條線全部的匯入數量，再匯入這份檔案（同一交易；檔案無法讀取時不刪）。
  拍照點檢紀錄不受影響，仍依 REQ-CNT-04 去重。API：`POST /check-inspections/count-import` 表單欄位 `replace=true`，回應多 `replaced`（清掉的筆數）。
  不勾選時與已匯入的累加（原行為）。
- **REQ-CNT-06** 對話框顯示這條線已匯入的檔案（次數、正常／異常、點檢期間、匯入時間與人），可「清除匯入數量」（二次確認；不影響拍照點檢紀錄）。
  匯入數量存在資料庫（表 `check_count_import`），Zeabur 需使用 PostgreSQL 或掛載 volume 才會保留。

### 19.2 API（皆需 `super_admin`）

| 方法 | 路徑 | 說明 |
|---|---|---|
| POST | `/api/v1/check-inspections/count-import` | 上傳 .xlsx；回 `added／addedOk／addedWarn／duplicates／invalid／invalidReasons／stations／summary` |
| GET | `/api/v1/check-inspections/count-import` | 這條線已匯入：`total`、`files[]`（source、count、okCount、warnCount、from、to、importedAt、importedBy） |
| DELETE | `/api/v1/check-inspections/count-import` | 清除這條線的匯入數量，回 `deleted` |

`GET /check-inspections/stats` 每列多 `importedCount`。

### 19.3 驗收條件

| # | 條件 |
|---|---|
| **AC-CNT-1** | 單元：表頭在第 2 列、欄位順序不同皆可；時間字串與 Excel 日期視為 UTC+8；同檔重複只算一次；無效值略過並列原因；缺必要表頭回錯誤 |
| **AC-CNT-2** | 實檔：`點檢紀錄1017全.xlsx` 99 筆、`點檢紀錄_20261026_224746.xlsx` 91 筆皆可解析、無無效列 |
| **AC-CNT-3** | 整合：兩檔匯入（其中 1 筆與系統內拍照點檢相同被略過）；第二次匯入全部重複；卡片 total＝原本＋importedCount；點檢紀錄列表筆數不變；廠管理者 403；DELETE 後回到原本 |
| **AC-CNT-4** | e2e（`docs/e2e/2026-10-26-37～40`）：super 匯入兩檔（99＋91）、重複匯入顯示略過 91、卡片顯示「含匯入」；一般使用者看不到按鈕、API 403、卡片仍含匯入數量 |

---

## 20. v2.8 偵測方式空白時以 8D 偵測度補值（2026-10-27）

### 20.1 背景

1026 版修護報表有 2 筆（`IOW26A01997W0`、`IOW26A02741W0`，固定銅排/ 電感・K00057）的 8D 區塊都有填，
但系統計算 Level 用的 BQ～BT 四欄（小y／大y偵測方式、小y／大y偵測方式(變化後)）是空白，導致沒有等級事件、站別風險地圖顯示「Level 未知」。

### 20.2 規則（REQ-8DF-01 ~ 03）

- **REQ-8DF-01** 修護報表某列的偵測方式欄空白、且同一列 8D 區塊有偵測度分數時，依分數到「偵測方式字典」找對應的偵測方式補上：

  | 空白欄 | 用的 8D 分數 |
  |---|---|
  | 小y偵測方式（不良發生時） | 改善前 y-KPOV 偵測度（Z 欄） |
  | 大y偵測方式（不良發生時） | 改善前 Y-CC/SC 偵測度（W 欄） |
  | 小y偵測方式(變化後)（改善後） | 改善後 y-KPOV 偵測度（AX 欄） |
  | 大y偵測方式(變化後)（改善後） | 改善後 Y-CC/SC 偵測度（BA 欄） |

  欄位以 8D 表頭定位（§13 的 8D 欄位對照），不寫死欄號。有填的欄不動；字典裡同分有兩種以上偵測方式、或分數不在字典時不補。
- **REQ-8DF-02** 補上的值存入維修紀錄（等同 Excel 有填），之後的等級事件、象限圖、站別風險地圖、措施表都照常計算。
- **REQ-8DF-03** 匯入報告的警告列出每一筆補值：「修護報表第 N 列（序號 …）偵測方式空白，依 8D 偵測度補上：小y偵測方式＝人工檢測(未證實可靠)（8D 8 分）…」；
  對不到的列「8D 分數在字典中對不到唯一的偵測方式」。提醒維護者回頭補 Excel。

### 20.3 驗收條件

| # | 條件 |
|---|---|
| **AC-8DF-1** | 單元：只補空白欄；4 分（字典沒有）不補並列警告；沒有可補時不產生警告 |
| **AC-8DF-2** | 整合（1026）：上述 2 筆各有 1 則補值警告；補上 人工檢測(未證實可靠)／機器偵測(已證實可靠)；等級事件 DEGRADE Level 2、IMPROVE Level 0，與 8D 上的改善前／改善後 Level 相同 |

---

## 21. v2.13 Windows 安裝版（2026-10-29）

產線網連不到外網、也沒有 Linux VM 時，把整套系統裝在**一台**產線網的 Windows 主機上，電腦與平板都連這台（資料只有一份，不需要同步）。
與 Docker／Zeabur 部署並存，資料彼此獨立。

### 21.1 組成

| 部分 | 做法 |
|---|---|
| 後端 | Python 官方可嵌入版（`python.exe` 有 PSF 簽章）＋ `backend/requirements.txt` 套件＋`backend/app`。不用 PyInstaller：未簽章的 exe 會被企業防毒（實測 Trend Micro）在寫檔時靜默終止 |
| 前端 | `frontend/dist`，由後端直接提供（不需要 nginx） |
| 資料庫 | SQLite（`%ProgramData%\QCM\qcm.db`） |
| 常駐 | WinSW 註冊為 Windows 服務 `QCM`：開機自動啟動（延遲啟動）、不用登入、異常結束 10 秒後重啟；記錄在 `%ProgramData%\QCM\logs` |
| 安裝程式 | Inno Setup 6，`desktop/build.ps1` 一鍵產生 `desktop/output/QCM-Setup.exe` |

### 21.2 需求

- **REQ-WIN-01** 目標主機只需要 Windows 10／11 x64 與系統管理員權限；不需要外網、Docker、Python、Node。
- **REQ-WIN-02** 設定環境變數 `QCM_STATIC_DIR` 時，後端提供前端：檔案存在就回檔案，其餘路徑回 `index.html`（`Cache-Control: no-cache`）；`/api/` 底下找不到的路徑仍回 404；不提供前端資料夾以外的檔案。沒設定時行為不變（Docker、Zeabur 不受影響）。
- **REQ-WIN-03** 設定與資料在 `%ProgramData%\QCM`，資料夾權限只給 SYSTEM 與 Administrators：
  - `settings.json`：`port`、`jwtSecret`（第一次啟動時產生並保存，重啟不會登出）、`adminUsername`，以及首次安裝時的 `adminPassword`（建立管理者後由 `desktop/launcher.py` 自動移除）。
  - `qcm.db`、`ar-uploads\`（照片）、`logs\`。
- **REQ-WIN-04** 首次安裝時，精靈要求設定第一位最高權限管理者（密碼至少 8 碼、輸入兩次）與網頁埠號（預設 8080）。更新安裝時只顯示埠號（帳號與資料沿用），可改埠號；新埠號由安裝程式寫入 `port-override.txt`，launcher 啟動時寫回 `settings.json`。
  按「下一步」時檢查埠號：落在 Windows 動態保留範圍（`netsh interface ipv4 show excludedportrange`，Hyper-V／WSL／Docker）或已有其他程式 LISTENING 時擋下並請改用其他埠號（正在跑的是舊版 QCM 則不算）。
  安裝時把埠號登記為系統管理員保留（`netsh int ipv4 add excludedportrange … store=persistent`），重開機後 Hyper-V／WSL 不會佔走；改埠號或解除安裝時釋放。
  launcher 啟動前先試佔埠號，失敗時在 `qcm-service.err.log` 印出原因、檢查指令與改埠號方法後結束（實際案例：8080 被保留，uvicorn 只顯示 WinError 10013）。
- **REQ-WIN-05** 安裝程式建立防火牆輸入規則 `QCM`（允許內附的 `python.exe`）、桌面捷徑 `http://localhost:<port>`；完成頁顯示平板連線網址的格式。
  啟動服務後等 `/health` 回應（最多 60 秒）才進完成頁；沒回應時完成頁改為說明啟動失敗與記錄位置，不提供開網頁。回應正常時完成頁有「立即開啟網頁」勾選（預設勾選），以安裝者本人身分用 localhost 開瀏覽器，不受 IP 是否固定影響，可立即確認安裝成功。
- **REQ-WIN-06** 更新：直接執行新版安裝檔；先停服務、刪除舊的 `python\`、`app\`、`web\` 再覆蓋，資料保留，資料表由 `init_db` 自動補欄位。
- **REQ-WIN-07** 解除安裝：停止並移除服務、刪除防火牆規則與程式；**保留** `%ProgramData%\QCM`。
- **REQ-WIN-08** 單一 worker（線上人數存在程序記憶體）；啟動時於記錄印出本機各網卡的連線網址。

### 21.3 限制

- 只有 HTTP：拍照點檢（`<input capture>`）可用；AR 點檢需要 HTTPS，不支援。
- 安裝檔沒有程式碼簽章：第一次執行會出現 SmartScreen 提示；企業防毒若攔截，需請 IT 將 `C:\Program Files\QCM` 加入信任。
- 主機需固定 IP、關閉睡眠；平板 Wi-Fi 與主機需在可互通的網段。

### 21.4 驗收條件

| # | 條件 |
|---|---|
| **AC-WIN-1** | 單元（`test_frontend_static.py`）：靜態檔、SPA 回退與 no-cache、API 路由優先、`/api/` 未知路徑 404、不提供資料夾外檔案 |
| **AC-WIN-2** | 以打包內容（`build\stage\python\python.exe launcher.py`）啟動：首次建立管理者後 `settings.json` 不再有密碼；登入、匯入數據庫 Excel、拍照上傳、照片讀取、匯出皆成功 |
| **AC-WIN-3** | 手機尺寸以區網 IP 開拍照點檢頁：可選站別、拍照按鈕為 `capture="environment"`，沒有任何外網請求 |
| **AC-WIN-4** | 在乾淨的 Windows 實際安裝：服務啟動、重開機自動啟動、覆蓋安裝資料保留、解除安裝後資料夾保留（需系統管理員權限，於目標主機驗證） |

---

## 22. v2.16 匯入歷程（2026-11-10）

- **REQ-IMH-01** 側邊欄「系統管理 › **匯入歷程**」（`/admin/imports`，最高權限管理者與廠管理者），列出每一次數據庫 Excel 匯入，新到舊；只列自己看得到的廠。
- **REQ-IMH-02** 每筆顯示：匯入時間（本地時間）、檔名、廠／線別、匯入者、狀態（**生效中**＝這條線目前使用的批次／**已被新批次取代**／失敗）、
  KPOV、維修紀錄、客訴、告警事件、點檢項目、等級異動事件的筆數，以及匯入警告數；可依廠／線別篩選。
- **REQ-IMH-03** 「明細」展開全部筆數、等級異動摘要（惡化／改善／不變）、對不到的資料與略過的維修列數，以及完整的匯入警告清單（例：KPOV 重複列、表頭補值）。
- **REQ-IMH-04** 資料來源為既有的 `import_batch`（匯入報告本來就存在 `error_log`），不需新增資料表；`GET /import/history` 多回 `warnings`、`levelEventSummary`、`unmatchedCount`、`skippedRepairCount`。
- 限制：匯入失敗（例：缺必要欄位）時不會建立批次，目前不會出現在匯入歷程；「匯入歷史點檢數量」另見點檢看板的匯入對話框（§19）。

## 23. v2.17 客訴產品序號、點檢結果篩選（2026-11-10）

- **REQ-CPS-01** 客訴報表 A 欄（序號）可填兩種值：
  - 數字流水號：照舊，存在 `fact_complaint.seq`。
  - **產品序號**：13 碼、只含英文字母與數字、英數交雜，例如 `IOV25C75081W0`。前後空白會去掉並轉成大寫，存在新欄位 `fact_complaint.serial_no`（TEXT，既有資料庫啟動時自動補欄位），`seq` 為空。
  - 同一份檔案兩種寫法可以混用。
- **REQ-CPS-02** 序號欄是英數交雜、但長度不是 13 碼（或含有其他符號）時，**這一列不匯入**，並在匯入警告列出：「客訴報表第 N 列序號「…」不是 13 碼英數產品序號，也不是數字流水號，未匯入」。空白、中文表頭、純英文或純數字以外的文字列仍照舊略過，不發警告。
- **REQ-CPS-03** `GET /complaints` 每筆多回 `serialNo`。客訴頁「序號」欄有產品序號時顯示產品序號（等寬字），否則顯示流水號；明細抽屜的標題沒有 8D 編號時同樣優先用產品序號。
- **REQ-CHK-FLT-01** 點檢看板「點檢紀錄」篩選列新增「**點檢結果**」：全部／正常／異常，可與站別、時間一起用，「清除篩選」一併清掉。
  `GET /check-inspections` 與 `GET /check-inspections/export` 新增查詢參數 `status=ok|warn`（其他值回 422）。「匯出紀錄（含照片）」也依這個條件匯出。站別卡片、趨勢圖與異常分布不受影響。

## 24. v2.18 維修對不到 KPOV 庫的警告（2026-11-12）

背景：1026／1106 版修護報表中，鎖後蓋（A0003）與鎖PWB板（A0008）有維修填了 K00051（组歪斜/偏移），但 KPOV 庫的 K00051 只登記在 A0001、A0004～A0007。
這些維修對不到基準／現況等級，製程清單的「Level 基準→現況」顯示 －，匯入時卻沒有任何提示。

- **REQ-UMR-01** 匯入時，合併後的每一筆維修若（KPOV 編號, 設備ID）不在本次 KPOV 庫，匯入警告逐筆列出：
  「修護報表第 N 列（序號 … · 站別）的 KPOV K… × 設備 A… 在 KPOV 庫中找不到，Level 無法計算；請修正修護報表的 KPOV 編號／設備ID，或在 KPOV 庫補上這個組合」。
  沿用前一批次（這次檔案沒有）的舊維修以「沿用前一批次的維修紀錄（序號 …）」開頭。
- **REQ-UMR-02** 同時依組合彙總到匯入報告的 `unmatchedKeys`（`table: "fact_repair"`、`count`），匯入歷程的「對不到的資料」數會包含它們。
- **REQ-UMR-03** 只提出警告，維修照常匯入（清單照樣列出，Level 顯示 －）；修正來源檔後重新匯入，警告即消失。

## 25. v2.19 PCN 計入現況（2026-11-12）

背景：1112 版 A0002 固定散熱片・K00003 錯螺絲在 2026-02-26 有 PCN（鎖附角度調整，切入後 y:5 Y:7＝Level 1），
但現況只看修護報表，沒有維修紀錄就停在基準 Level 3。使用者確認 PCN 的切入後結果應反映在現況（取代 §13.8「PCN 不參與等級計算」）。

- **REQ-PCN-01** 匯入時，每一筆 PCN 紀錄的「切入後」小y／大Y 依 §2.2 算出等級，產生一筆等級異動事件（`fact_level_event.event_type = 'PCN'`）：（數字卡的算法 v2.68 起由 §72 取代）
  - 生效時間＝切入時間；`note` 記 `PCN#<變更紀錄 id>`，`improvement` 記 PCN 內容；沒有維修序號（`repair_id`／`repair_serial` 為空）。
  - 對應 KPOV：有設備ID 以（KPOV 編號, 設備ID），沒有則以（KPOV 編號, 站別），與時間軸相同；對不到 KPOV 庫的 PCN 不產生事件。
  - 偵測度欄可填分數（例 `5.0`）或偵測方式名稱；未填或無法辨識時不產生事件，匯入警告列出。
  - 未來日期的 PCN 照樣入帳，到切入時間才生效（同預計改善）。
- **REQ-PCN-02** PCN 事件與維修事件（DEGRADE／IMPROVE）一起依生效時間排序、串接前後等級；同一時刻的順序為 **PCN → DEGRADE → IMPROVE**（變更先切入，之後才觀察到不良）。（數字卡的算法 v2.68 起由 §72 取代）
  現況＝最後一筆已生效事件的等級；目標等級取最後一筆 IMPROVE 或 PCN。PCN 事件的「前」等級是系統當時的等級（基準或之前的維修／PCN），**不採用 PCN 表上的「切入前」**。
- **REQ-PCN-03** 匯入警告：
  - PCN 讓等級變差（例：已改善到 L0 的 KPOV 被 PCN 切入後 L1 蓋過）時逐筆警告「切入後 Level x 比當時的 Level y 差，現況會變差，請確認 PCN 的切入後偵測度」。
  - PCN 表的「切入前」等級與系統當時等級不同時（常見於 KPOV 庫已更新成 PCN 後的偵測度），**彙總成一則**警告：筆數＋前 5 筆例子。
- **REQ-PCN-04** 連動：四象限、Level 明細、站別風險地圖、總覽廣播的 Level 3 數、趨勢圖（改善／惡化）都以新的現況與事件計算。
  - 等級異動總覽（`/level-changes`）納入 PCN 事件：列的 `source = "PCN"`、措施層別「PCN 變更」、長期措施＝PCN 內容，沒有 8D 明細可開；卡片數字與清單筆數一致。
  - 已改善措施表、製程／客訴清單、站別 Level 分佈（依維修的惡化事件）不變。
- **REQ-PCN-05** 歷程時間軸：PCN 事件不重複列在維修事件中，而是併在對應的 PCN 節點（`changes[].counted`：前後等級、前後偵測度、`transition`），
  節點顯示系統計入後的「前 → 後」等級與「計入現況」標記；PCN 表的切入前與系統不同時，以小字註明 PCN 表原本填的值。ECN 節點維持只顯示。
- **REQ-PCN-06** 資料庫遷移：既有資料庫的 `ck_event_type` 只允許 DEGRADE／IMPROVE，啟動時自動放寬為含 PCN（PostgreSQL 換檢查條件；SQLite 以新建表語法重建 `fact_level_event` 並搬資料、重建索引），冪等。
  既有批次的事件不會自動補 PCN，**重新匯入一次**數據庫 Excel 才會套用。
- 驗證（1112 版）：KPOV 338 筆，現況 Level 3 由 41 筆降為 14 筆（L0 169→183、L1 88→103、L2 40→38）；A0002・K00003 現況 Level 1；
  鎖銅排・K00006（OT00420118）因 2026-02-26 PCN 切入後 L1 晚於 2025-11-22 改善到 L0，現況 L0→L1 並提出警告。

## 26. v2.20 刪除維修紀錄（2026-11-12）

背景：使用者反映在修護報表刪掉一筆維修再匯入，製程清單與 Level 等級明細都沒變。原因是維修紀錄跨批次累積（REQ-IMP-11），
這次檔案沒有的舊紀錄會沿用，系統也沒有刪除功能。保留累積（只上傳新維修的檔案不會掉資料），改為提供畫面上的刪除。

- **REQ-DEL-01** `DELETE /api/v1/repairs/{id}`：只有可匯入該廠的管理者（最高權限管理者、該廠的廠管理者）能刪，一般使用者 403；
  紀錄不在目前資料集的生效批次（含已刪除）回 404。只動生效批次，舊批次保留原樣。
- **REQ-DEL-02** 刪除後立即重算：刪除該批次全部等級事件，以剩下的維修與該批次的 PCN 重新推導（同匯入的推導，§3、§25）；
  結果與「一開始匯入的 Excel 就沒有這一列」完全相同。匯入時「沒有改善時間欄、以匯入時間代替」的設定由既有事件反推沿用。
  回應帶被刪的（序號, KPOV, 設備ID）與該 KPOV 重算後的基準／現況等級。
- **REQ-DEL-03** 批次的 `row_counts.repairs`／`levelEvents` 與 `levelEventSummary` 同步更新；`error_log.repairDeletions` 記錄刪除者、時間與刪除的鍵。
- **REQ-DEL-04** 之後匯入以這個批次為基礎合併，被刪的紀錄不會再沿用回來；但新檔案若仍有這一列會再新增，所以也要從 Excel 刪除（確認框與按鈕說明都有提醒）。
- **REQ-DEL-05** 畫面：製程風險管理點列開明細，「8D 明細」分頁底部有「刪除維修紀錄」（只有管理者看得到），確認後關閉明細、清單重新載入，
  上方顯示「已刪除…，現況重算為 Level x（基準 Level y）」。四象限、Level 明細、時間軸等其他頁面重新開啟即反映新等級。

## 27. v2.21 製程柱狀圖現況檢視（2026-11-12）

背景：製程柱狀圖算的是期間內的維修筆數、依每筆維修當下惡化後的 Level 上色，和上方四象限（全部 KPOV 的現況）單位、範圍都不同，數字對不上。
保留原本的看法，另外加一個可以和四象限對上的檢視。

- **REQ-SLC-01** 製程柱狀圖標題列右側有切換，預設為「發生當時」：
  - **發生當時（維修筆數）**：原本的圖。期間內的維修依測試時間計入，顏色是該筆惡化事件後的 Level，期間切換會變。
  - **現況（KPOV 項數）**：各站（依設備代碼）有幾個 KPOV 在現況 Level 0／1／2／3，顏色與四象限相同（L0 綠、L1 藍、L2 黃、L3 紫），
    **不分期間**，套用上方的站別／線別／屬性篩選。
- **REQ-SLC-02** `GET /station-levels/events` 每站多回 `current`（各 Level 項數），`unknownLevel.current` 為現況算不出 Level 或沒有設備代碼的 KPOV 項數。
  各站 `current` 加總＝`/quadrant` 同篩選的 `scope.level0..3`；加總＋`unknownLevel.current`＝`scope.total`。
- **REQ-SLC-03** 現況檢視的標題小字為「全部 KPOV・現況 Level（與四象限一致）・不分期間」，總數單位「項 KPOV」；有算不出 Level 的 KPOV 時圖下註明項數。

## 28. v2.22 站別 Level 分佈與風險地圖的基準／現況切換（2026-11-15）

背景：站別風險地圖的卡片底色取「站別 Level 分佈」該站 KPOV 的最高 Level，原本只用 KPOV 數據庫的原始（基準）Level，
改善（變化後偵測方式）、PCN、新的惡化都不會反映在顏色上。

- **REQ-SKC-01** 「站別 Level 分佈」標題列右側有切換，預設「基準」：
  - **基準**：原本的圖，KPOV 數據庫原始 Level（`level_baseline`）。
  - **現況**：各站 KPOV 的現況 Level（含維修惡化、改善、PCN），與四象限 `view=current` 同一套算法。
  - 兩種都是全線一覽，**不套用上方篩選與期間**。
- **REQ-SKC-02** 同一個切換也決定站別風險地圖的卡片底色（該站最高 Level），圖與地圖永遠用同一份資料；
  地圖標題小字標示「底色依基準 Level」或「底色依現況 Level」。維修／客訴預警標籤照舊依期間計算，不受切換影響。
- **REQ-SKC-03** `GET /station-levels/kpov` 每站多回 `current`（各 Level 個數），並回 `unratedCurrent`（現況算不出 Level 的 KPOV 數）。
  各站 `current` 加總＝`/quadrant?view=current`（不篩選）的 `scope.level0..3`；加總＋`unratedCurrent`＝`scope.total`。
  現況檢視有算不出 Level 的 KPOV 時，圖下註明個數。
- **REQ-SKC-04** 製程柱狀圖與站別 Level 分佈的切換鈕共用同一個元件與樣式（`SegmentedToggle`）。

## 29. v2.23 站序調整（2026-11-16）

- **REQ-ORD-01** 站別柱狀圖（站別 Level 分佈、客訴柱狀圖、製程柱狀圖）的站序仍以 KPOV 數據庫的列序為準，
  另依 `frontend/src/layoutConfig.ts` 的 `STATION_ORDER_SWAPS` 對調指定的兩站（兩站都在圖上時互換位置，其他站相對順序不變）：
  - 鎖銅排2（OT00420104）↔ 鎖銅排1（OT00420118）：鎖銅排1 在前。
  - ~~鎖銅排3（OT00420105）↔ 鎖Fuse（OT00420108）：鎖Fuse 在前。~~ v2.24 取消此組（見下）。
- **REQ-ORD-04**（v2.24，2026-11-18）站名改為現場名稱（`displayName`）：OT00420118 鎖電感、OT00420104 鎖銅排、
  OT00420105 鎖保險絲、OT00420108 鎖軟銅排2、OT00420110 鎖螺柱。OT00420105／OT00420108 不再對調，
  回到數據庫列序（鎖保險絲在前、鎖軟銅排2 在後）；柱狀圖與風險地圖同步。
- **REQ-ORD-02** 站別風險地圖的卡片依「站別 Level 分佈」X 軸由左而右的順序排列；圖上沒有的站（該站沒有 KPOV）排在最後，維持原本的相對順序。
- **REQ-ORD-03** 站別風險地圖卡片上的「維修 N」「客訴 N」標籤用紅字（`text-red-600`、淺紅框），「無預警」維持綠字，一眼分得出有沒有預警。

## 30. v2.25 多廠站別、PM1 專屬規則與產線設定（2026-11-24）

背景：其他廠匯入自己的數據庫後，站別風險地圖顯示的仍是 PM1 的站（前端 `layoutConfig.ts` 寫死 18 站）；
匯入程式也有幾條 PM1 現場確認的修正規則對所有資料集生效，別廠同名站或相同 A000N 代碼會被對錯。

- **REQ-SITE-01** 站別清單（站別 Level 分佈、客訴／製程柱狀圖、站別風險地圖）一律由**目前資料集生效批次的 KPOV 庫**產生：
  以設備代碼區分站，順序＝KPOV 庫列序；每站回傳 `equipmentCode`、`station`（KPOV 庫站名）、`displayName`（現場名稱）、
  `attribute`（屬性1：CTP／OP）。`/station-levels/kpov`、`/station-levels/events` 已依資料集排好順序，前端照順序畫。
- **REQ-SITE-02** 現場名稱與站序對調依資料集指定（`backend/app/services/station_display.py` 的 `_PRESETS`）。
  目前只有 WJ1-DCS-PM1：§29 的現場名稱與鎖銅排 ↔ 鎖電感對調，畫面與 v2.24 相同。其他資料集 `displayName`＝KPOV 庫站名、不對調。
  `layoutConfig.ts` 只留 PM1 Layout 圖的熱區（元件目前未放在首頁）。
- **REQ-SITE-03** 站別風險地圖的卡片＝上方柱狀圖的同一份站別清單（含該站沒有任何 Level 的站，顯示「無 KPOV」）；
  CTP／OP 標籤取自屬性1。點卡片後的範圍名稱、Level 時間軸的現場名稱（`/kpov/{no}/{code}/history` 新增 `displayName`）同樣依資料集。
- **REQ-SITE-04** 匯入程式的 PM1 專屬規則（`mapping.py` 的 `line_rules(dataset)`）只套用在 WJ1-DCS-PM1：
  CTP 站「鎖銅排」設備ID 改為 OT00420118、OP 人工一～八預設對照 A0001～A0008、OP 站別別名（固定絕緣片、鎖軟銅排2）。
  其他資料集的 OP 站沒填設備ID 時，只能靠自己檔案的「設備對應參考」查代碼，查不到的列會列在匯入結果（對不到／略過的維修）。
- **REQ-SITE-05** 高風險項點檢的「點檢頻率」讀不懂（不是「2h/次」這類小時數，也不含「班」）時，匯入結果提出警告，
  列出頻率文字與列號，暫以每 2 小時一次計算（之前不提示）。
- **REQ-SITE-06** PCN 依站別對應 KPOV 時，略過沒有設備代碼的 KPOV（OP 站查不到代碼者），否則別廠匯入會失敗（PM1 有內建人工站對照，不會遇到）。
- **REQ-SITE-07**（第二階段）產線設定存在 `dataset_setting`（每個資料集一筆：起算日、不生產星期、站別現場名稱、站別順序）與
  `dataset_shift_version`（班別版本：生效日＋班別清單）。沒存過的線用系統預設：班別＝`config.CHECK_SHIFTS`（日班 08:00、夜班 20:00 各 10 小時，
  日班匯出為「白班」）、起算日＝`QCM_CHECK_MISSED_FROM`、不生產星期＝`QCM_CHECK_OFF_WEEKDAYS`；PM1 另有 REQ-SITE-02 的站名與對調。
  第一次儲存後以存的設定為準（頁面會帶出目前生效的值，原樣儲存結果不變）。
- **REQ-SITE-08** 班別帶生效日（使用者選 B）：某個廠區日期開的班用「生效日不晚於那天」的最新一版，沒有就用系統預設；
  改班別是新增一版（同一生效日再存則覆蓋），生效日前的點檢時段、漏點檢、異常次數、匯出的班別都沿用舊班別。
  班別 1～4 個、名稱不重複、開始時間 HH:MM、時數 0.5～24、一天內不可重疊（最後一班可跨午夜，不能蓋到隔天第一班）；
  每班可設「匯出名稱」（點檢紀錄匯出、總覽廣播用，例：日班 → 白班）。刪除一版後那段期間改用前一版。
- **REQ-SITE-09** 點檢頻率只寫「開線/班」（每班一次）的項目，點檢間隔＝該班的時數，班別長度不同也只畫 1 格；寫小時數的照小時數。
- **REQ-SITE-10** 點檢監控、拍照點檢頁、總覽廣播、點檢看板（良率卡片、趨勢、漏點檢、起算日）、點檢紀錄匯出都依目前資料集的產線設定。
  時區仍是整個系統一個值（`QCM_SITE_UTC_OFFSET`），完成期限、匯入點檢數量等都依它換算廠區日期。
- **REQ-SITE-11** 管理頁「產線設定」（`/admin/settings`，系統管理底下）：對象是目前選的線。API `GET /settings`（所有登入者可讀）、
  `PUT /settings`（起算日、不生產星期、站別名稱與順序）、`POST /settings/shift-versions`、`DELETE /settings/shift-versions/{生效日}`；
  修改限可匯入這個廠的管理者（最高權限管理者或該廠的廠管理者），其他人 403。站別現場名稱留白或與 KPOV 庫站名相同＝不另外指定。
- **REQ-SITE-12** 瀏覽器分頁標題依目前選的線所屬的廠與產品廠顯示（例：`CNE WJ2 DCS 品控力風險智控平台`）；未登入時為 `CNE 品控力風險智控平台`。

## 31. v2.26 點檢頻率下拉選單與每日一次（2026-11-24）

背景：點檢頻率是自由文字，各廠寫法不一（2h、2 hour、兩小時…），讀不懂的被默默當成每 2 小時。使用者決定只從源頭改：範本改下拉選單。

- **REQ-FREQ-01** 數據庫範本（`最小範例/WJ2-DCS-PM1-數據庫-1121.xlsx`）新增「高風險項點檢」工作表（第 1 列標題、第 2 列表頭），
  「點檢頻率」欄為下拉選單，選項固定為：每班一次、每 1 小時、每 2 小時、每 4 小時、每日一次（`services/frequency.py` 的 `FREQUENCY_OPTIONS`）。
  各廠填寫說明（Word／PDF）同步補上這張表與頻率的算法。
- **REQ-FREQ-02** 頻率解讀（`frequency_kind`）：含小時數（2h、2hr、2小時、每 2 小時）＝每 N 小時；含「班」＝每班一次；
  含「每日／每天」或「日/次」「次/日」＝每日一次；其他讀不懂，匯入時警告（REQ-SITE-05），訊息列出下拉選項。舊檔案的自由文字照舊解讀。
- **REQ-FREQ-03** 每日一次只算當天第一班（使用者選 A）：第一班＝該廠區日期生效班別中開始時間最早的一班（依產線設定）。
  第一班有 1 個時段（整班），沒點算漏點檢；其他班不需點檢——點檢監控與拍照點檢頁顯示「本班免點檢（每日一次，只在第一班點檢）」，
  不計入平均完成率；點檢看板的漏點檢只算第一班。逾期判斷（狀態「逾期」、下次到期時間）以 24 小時為準。

## 32. v2.27 移除 AR 掃碼點檢、瀏覽器安全標頭（2026-11-25）

背景：AR 掃碼點檢不再使用（現場改用拍照點檢）；另依安全檢查結果補上瀏覽器安全標頭。

- **REQ-SEC-01** 移除 AR 掃碼點檢：前端 AR 掃描頁（`/ar/inspect`）、AR 設備管理（`/ar/devices`）、`arClient.ts`、`features.ts`、
  `public/ar`、`public/fonts`（A-Frame 字型）、`public/markers`，以及 `aframe`、`@ar-js-org/ar.js` 套件；
  後端 `/api/ar/devices`、`/api/ar/inspections`、`/api/ar/results`、`/api/ar/stats`、`/api/ar/export`、`/api/ar/equipment-options` 等 API。
  保留：點檢看板（`/ar/dashboard`）、拍照點檢（`/ar/photo`）、照片網址 `/api/ar/uploads/*`；
  資料表 `ar_device`／`ar_inspection` 與既有紀錄不刪，點檢監控仍會讀舊 AR 點檢紀錄（不再新增）。
- **REQ-SEC-02** 所有回應帶下列標頭：`X-Content-Type-Options: nosniff`、`Referrer-Policy: same-origin`、`X-Frame-Options: DENY`、
  `Permissions-Policy: camera=(self), microphone=(), geolocation=()`（拍照點檢需要相機）、
  `Content-Security-Policy-Report-Only`（`default-src 'self'`，style 允許 inline，img／media 允許 data:、blob:，`frame-ancestors 'none'`）。
- **REQ-SEC-03** 同一組標頭設定在三處，內容必須一致（`tests/test_security_headers.py` 檢查）：
  `backend/app/security_headers.py`（API 與 Windows 本機版的前端靜態檔）、`frontend/security-headers.conf`（VM／Zeabur 的 nginx，
  每個有 `add_header` 的 location 都要 include）、`frontend/public/_headers`（Cloudflare 靜態資產）。nginx 的 `/api/` 不重複加，由後端帶。
- **REQ-SEC-04** CSP 先以 Report-Only 觀察；各頁（含拍照點檢）確認瀏覽器 console 沒有違規後，再把標頭名稱改為 `Content-Security-Policy` 正式生效。
- **REQ-SEC-05** 後端程式風格依 PEP 8，以 ruff 檢查與排版（`backend/pyproject.toml`）：行長上限 99（PEP 8 允許團隊放寬到 99；
  ruff 以顯示寬度計算，中文字算 2）、啟用 E／W（pycodestyle）與 F（pyflakes）。提交前執行 `ruff check app tests` 與 `ruff format app tests`，
  兩者都要通過。

## 33. v2.28 風險優先分數（2026-11-26）

背景：Level 由小y／大Y 以 5／6 切分判定，本身已是規則，不需要 AI。缺的是「這些 Level 2／3 該先處理哪一個」。
第一版用可以解釋的加權規則，不用機器學習；權重由品保與製程主管共同訂定，放在網頁設定。

- **REQ-RISK-01** 計分對象：只算目前 Level 2、Level 3 的 KPOV（L0／L1 不列入清單）。
- **REQ-RISK-02** 分數 0–100，由三組加總，每一項都有上限（起始值，可在網頁調整）：

  | 群組 | 項目 | 計分方式 | 上限 |
  | --- | --- | --- | --- |
  | 嚴重度 35 | Level | L3＝25、L2＝18（L2 比 L1 重：站內攔不住，要到後段才發現） | 25 |
  | | 偵測深度 | 不合格那一軸超過 5 分的分數合計，例：小y 8＋大Y 7 → 3＋2＝5 | 10 |
  | 實際發生 40 | 維修 | 近 30 天每筆 5 分 | 20 |
  | | 客訴 | 近 90 天每筆 10 分（客訴代表已流到客戶端，且筆數少，視窗較長） | 20 |
  | 管理執行 25 | 點檢 | 近 30 天異常每次 3 分、漏檢每次 2 分 | 10 |
  | | 改善逾期 | 8D 預計完成已過仍未完成：1–14 天 4 分、15–30 天 7 分、超過 30 天 10 分 | 10 |
  | | PCN／ECN | 近 30 天有變更，但變更後尚未重新評估小y／大Y | 5 |

  第一版不做時間遞減：視窗內的事件一律等權。
- **REQ-RISK-03** 強制上榜（不看分數，直接列入「本週必處理」）：
  1. Level 3 且近 90 天有客訴；
  2. 改善逾期超過 30 天；
  3. 近 30 天內 Level 惡化（等級事件為 ESCALATED，且生效時間已到）。
- **REQ-RISK-04** 分級與筆數：
  - 本週必處理：強制上榜，或分數 ≥ 60；最多 10 筆。排序先強制上榜、再依分數，同分依 Level、偵測深度、KPOV 編號。
    強制上榜的項目一律列出，即使超過 10 筆也不剔除；分數 ≥ 60 但超出名額的，移到「本週優先」並標示「超出必處理名額」。
  - 本週優先：40–59 分。
  - 觀察：20–39 分。
  - 低於 20 分不列入清單。
- **REQ-RISK-05** 每筆都要列出上榜原因，由有計分的項目組成文字，例如「Level 3（y7／Y8）＋近 30 天維修 3 筆＋改善逾期 12 天」；
  強制上榜的原因放在最前面（例如「近 30 天 Level 惡化 2→3」）。
- **REQ-RISK-06** 權重、上限、視窗天數、分級門檻與必處理筆數上限，都在網頁設定頁調整；全廠共用一套（`risk_setting`，id＝1），
  沒有存過時用預設值。儲存前可「預覽清單變化」：以新權重重算目前這條線，列出分級或分數有變的 KPOV。
  檢查：Level 3 > Level 2、逾期分數短 ≤ 中 ≤ 長、逾期「中」天數 < 「長」、門檻必處理 > 優先 > 觀察。
  滿分（每項上限加總）不是 100 時提示，但不擋；總分超過 100 以 100 計。
- **REQ-RISK-07** 每週清單快照（`risk_snapshot`）：每條線每週（廠區日期的 ISO 週）一份，在該週第一次打開清單時存下
  當時的權重，與每個 Level 2／3 KPOV 的因子、分數、分級、強制上榜原因（含低於觀察門檻的）。
  第二階段用來回測：還原當時的清單，對照之後 30 天實際發生的客訴、Level 惡化與維修。
- **REQ-RISK-08** 網格搜尋：以表單目前的權重為中心，下列 8 項各試 −步距、0、＋步距（共 3⁸＝6,561 組），
  找出最符合主管成對比較的組合：Level 3 基礎分（3）、Level 2 基礎分（3）、維修每筆（2）、客訴每筆（3）、
  點檢異常每次（1）、漏檢每次（1）、改善逾期短／中／長同加減（2）、PCN／ECN（2）。上限、天數、門檻不搜尋。
  - 限制：Level 3 > Level 2、客訴每筆 ≥ 維修每筆、分數不為負。
  - 符合率＝主管選的那邊分數較高的比例（同分算一半）。用全部主管、全部線的比較（權重全廠共用）。
  - 一樣好的組合取與現行權重差距最小（步距數合計）的那組；列出一樣好的組合數與各項範圍。
  - 比較少於 20 筆時標示「僅供參考」。結果只帶入表單，要預覽後按儲存才生效。
- **REQ-RISK-09** 主管成對比較（`risk_judgement`）：管理者看兩個 Level 2／3 KPOV 的因子（不顯示分數），選哪個先處理；
  可跳過、可收回自己在這條線的上一筆。系統優先出目前分數相差 ≤ 15 分、因子不同、這個人還沒比過的組合。
  兩邊的因子由伺服器依當下資料重算後存下，資料之後重新匯入也不影響校準。
- **REQ-RISK-10** 因子的資料來源：
  - Level、小y／大Y：現況（含已生效的維修、PCN 事件）。KPOV 以（KPOV 編號, 設備ID）為單位；沒有設備ID 的 OP 舊資料以站別。
  - 維修：修護報表的測試時間落在觀察天數內；客訴：客訴日期落在觀察天數內。以（KPOV 編號, 設備ID）對應。
  - 點檢：與點檢看板同一套算法（異常次數、漏點檢格數，排除不生產的星期與起算日前），依點檢項目的（設備, KPOV）加總。
  - 改善逾期：這個 KPOV 尚未完成的 8D（維修的 8D 預計／實際完成、客訴的預計／實際完成），取逾期天數最大者；已完成的不算。
  - PCN／ECN 未重新評估：觀察天數內切入、作用在這個 KPOV（比對規則與 KPOV 歷程時間軸相同），且沒有產生等級事件
    （切入後偵測度沒填或無法辨識；ECN 一律不產生）。全廠適用的 ECN（站別、設備都空白）不區分 KPOV，不計。
  - Level 惡化：觀察天數內已生效、`transition = ESCALATED` 的等級事件，取最後一筆。
- **REQ-RISK-11** 頁面與權限：
  - 「本週優先處理清單」（`/risk`，所有登入者）：目前選的線，三級各一張表，列 KPOV、站別、Level、分數（滑過看各項分數）、
    強制上榜原因（紅色標籤）與上榜原因；超出必處理名額的標示出來。
  - 「風險權重設定」（`/admin/risk`）、「主管成對比較」（`/admin/risk-compare`）：最高權限管理者與廠管理者
    都能調整權重（使用者確認，2026-11-26）；權重全廠共用，頁面記錄最後修改人與時間。一般使用者只能看清單。
  - API：`GET /api/v1/risk/priority`；管理者：`GET／PUT /risk/settings`、`POST /risk/preview`、`GET /risk/pair`、
    `POST /risk/judgements`、`DELETE /risk/judgements/last`、`POST /risk/grid-search`。
- **REQ-RISK-12** 實作紀錄（v2.28）：
  - 後端：`services/risk.py`（權重定義 `PARAMS`、因子收集 `collect_items`、計分 `score_item`、強制上榜 `forced_reasons`、
    分級 `build_priority`、預覽差異 `diff_tiers`、每週快照 `ensure_snapshot`、挑選比較組合 `pick_pair`、網格搜尋 `grid_search`）、
    `api/v1/risk_routes.py`（`/api/v1/risk/*`）；資料表 `risk_setting`、`risk_snapshot`、`risk_judgement`（新表，啟動時自動建立）。
  - 共用：點檢看板的趨勢計算拆出 `check_trend.item_check_counts`（各點檢項目的異常與漏點檢次數，算法不變）；
    PCN／ECN 對應 KPOV 的規則抽成 `risk.change_applies`，KPOV 歷程時間軸改用同一個函式。
  - 前端：`pages/RiskPriorityPage.tsx`、`RiskSettingsPage.tsx`、`RiskComparePage.tsx`；側邊欄新增「本週優先處理清單」，
    系統管理新增「風險權重設定」「主管成對比較」。
  - 驗證：`tests/test_risk.py`（計分範例、上限與逾期分段、強制上榜、必處理名額與超出、預覽差異、比較組合挑選、網格搜尋、
    API 權限與快照）；全部 pytest、ruff、tsc 通過；瀏覽器 e2e 以 1111 範例走過清單、預覽、儲存、成對比較、收回、網格搜尋。
  - 已知限制：沒有排程，整週沒人打開清單的線那週沒有快照；網格搜尋只在現行權重 ± 一個步距內找，
    主管判斷與現行權重差距大時需先手動調整。
- **REQ-RISK-13** 權重設定頁的區塊呈現（2026-12-03）：嚴重度、實際發生、管理執行、強制上榜、分級各自一個色塊（左側色條＋淡底色），
  標題放大加粗並用區塊色：嚴重度紫、實際發生藍、管理執行綠、強制上榜紅、分級灰（與清單說明頁同色）。三個計分區塊標題旁顯示「上限合計 N 分」，
  隨表單即時更新；強制上榜註明「符合就直接列入必處理，不看分數」。只改畫面，權重與計分不變。

---

## 34. v2.29 Excel 填寫檢查（2026-11-28）

> 起因：WJ4（`WJ4-MS-AT01-數據庫-1124.xlsx`）匯入後「偵測方式查無字典」、總覽製程柱狀圖空白。原因散在好幾張表，
> 匯入報告只列出結果、沒有說要補哪一欄，填表的單位無從下手。

- **REQ-CHK-01** 頁面：側邊欄「Excel 填寫檢查」（`/import-check`），**登入的人都能用**（填表單位多半不是管理者）。
  「匯入資料」對話框附連結。上傳 `.xlsx`／`.xlsm`，數秒內回傳結果；**只檢查、不匯入、不改動任何資料**。
- **REQ-CHK-02** 作法：用正式的 `import_workbook` 把檔案匯進**暫存的空 SQLite**（每次檢查新建、用完即刪），
  檢查結果與正式匯入一致；再逐張工作表檢查功能需要的欄位。檔案視為**首次匯入**（不沿用任何前批資料）。
- **REQ-CHK-03** 問題分三級：**需補齊**（功能不會出現或資料不會進系統）、**建議修正**（部分資料算不進去）、**提醒**（資料沒錯，
  例：近 30 天沒有維修所以預設「月」看不到）。每個問題附工作表、Excel 列號（表頭不在第 1 列時也對得上）、說明、明細、「怎麼補」。
- **REQ-CHK-04** 功能檢查表：四象限與 KPOV 基準 Level、等級歷程與現況 Level、總覽製程柱狀圖、總覽客訴柱狀圖、PCN／ECN 等級變化、
  點檢監控、設備告警、本週優先處理清單；狀態為正常／正常有提醒／部分資料缺漏／需補齊才完整／沒有資料，點一下只看相關問題。
- **REQ-CHK-05** 檢查項目：
  | 工作表 | 檢查 |
  |---|---|
  | 全檔 | 檔名格式；必要工作表（KPOV-by 站、修護報表）；首次匯入需要的設備對應參考；匯入會不會失敗 |
  | KPOV-by 站 | KPOV 编号、CTP 站設備ID、小y／大Y 偵測度（1–10）；品控力等級與偵測度算出的不同（寫法差異不算）；同站別同編號掛多台設備（目前只收第一台） |
  | 修護報表 | 用到的偵測方式不在（全廠固定的）偵測方式字典；缺 KPOV 编号／設備ID；KPOV × 設備不在 KPOV 庫；測試時間空白或讀不到；惡化後偵測方式空白；有改善後方式卻沒有改善時間；近 30 天沒有維修 |
  | PCN／ECN | 切入時間空白或讀不到；PCN 沒有 KPOV 编号；切入後偵測度空白；KPOV × 設備不在 KPOV 庫 |
  | 高風險項點檢 | 點檢頻率空白；KPOV × 設備不在 KPOV 庫 |
  | 客訴報表 | 沒讀到任何客訴；日期、設備ID、改善前品質管控力空白；KPOV × 設備不在 KPOV 庫；近 30 天沒有客訴 |
  | 設備告警 | KPOV × 設備不在 KPOV 庫 |
  | 修護報表、PCN、點檢 | **資料與表頭錯開**：「KPOV 编号」欄的值多半不是 KPOV 庫的編號、左右隔壁欄反而是 |
- **REQ-CHK-06** 對不到 KPOV 庫的組合若是因為「同站多台設備只收第一台」被略過，明細註明原因，提醒先修 KPOV-by 站。
- **REQ-CHK-07** 頁面下方列出全廠固定的偵測方式字典，填表時照著寫（括號為半形）。
- **REQ-CHK-08** 結果可「複製檢查結果」或「下載文字檔」，直接貼給填表單位。
- **REQ-CHK-09** 匯入程式順帶修正（正式匯入同樣適用）：日期多接受 `2025.12.01`（含時間）與不帶秒的寫法；品控力等級比對忽略空白與大小寫；
  KPOV、修護報表、高風險項點檢警告裡的列號改為 Excel 實際列號（修護報表表頭在第 5 列時，以前會少算 3 列）。
- **REQ-CHK-11** **偵測方式字典全廠固定**（使用者確認：這一塊是固定的，不要叫各廠區加）：
  | 偵測方式 | 分數 |
  |---|---|
  | 未建立 | 10 |
  | 隨機稽查 | 9 |
  | 人工檢測(未證實可靠) | 8 |
  | 機器偵測(未證實可靠) | 7 |
  | 人工檢測(已證實可靠) | 6 |
  | 機器偵測(已證實可靠) | 5 |
  | 機器自動偵測(站內) | 3 |
  | 機器偵測可偵測出失效原因且預防失效模式發生 | 2 |
  | 失效模式不會實際發生 | 1 |
  - 內建於 `importer/mapping.py` 的 `DETECTION_DICTIONARY`；匯入一律用這一套，Excel 裡的字典欄（修護報表 BW:BX）有沒有放、放了什麼都不讀，
    原本「找不到偵測方式字典」的匯入錯誤與自動找字典欄的邏輯（`parse_detection_dictionary`）一併移除。
  - 每批次仍寫入 `dim_detection_method`（刪除維修後重算等級時讀它），舊批次保留當時的字典。
  - 與 1011 起各版範本的字典完全相同（已比對 1011、1019、1026、1106、1111）；最早的 `raw_data.xlsx` 多一種「機器自動偵測(製程下游)｜4」，沒有維修紀錄用到。
  - 日後要改分數或新增方式，改 `DETECTION_DICTIONARY` 一處即可，所有廠同時生效（只影響之後的匯入）。
- **REQ-CHK-10** 實作紀錄（v2.29）：
  - 後端：`importer/precheck.py`（`precheck_workbook`）、`POST /api/v1/import/check`；`excel._read_table` 回傳的資料列帶 `start`（第一列資料的 Excel 列號）。
  - 前端：`pages/ImportCheckPage.tsx`、`api.checkImport`；側邊欄與匯入對話框的連結。
  - 驗證：`tests/test_precheck.py`（合成 Excel：多台設備、等級不一致、偵測度空白、全形括號對不到字典、維修對不到 KPOV、測試時間／改善時間空白、
    點分隔日期、PCN 時間讀不到、點檢錯欄、Excel 沒放字典照樣算得出等級；檔名錯誤；API 需登入、一般使用者可用、不產生匯入批次、壞檔 422）；
    WJ4 1124、PM1 1111、1019 實檔試跑；瀏覽器 e2e（8011 暫存環境）上傳 WJ4 檔、功能篩選、下載文字、手機寬度。
  - WJ4 1124 檢查結果：修護報表沒有偵測方式字典（改為全廠固定後不必補，等級事件 0 → 52 筆）、KPOV-by 站同站多台設備 54 列被略過、高風險項點檢資料往右偏一欄、
    20 列品控力等級與偵測度不符；維修（最新 2026-09-29）與客訴（2026-05-10）都不在近 30 天內。
  - 已知限制：同站別同 KPOV 編號掛多台設備時只收第一台，是資料表唯一鍵（屬性1 × 站別 × KPOV 編號）的限制，
    目前請填表單位以站別區分設備；要正式支援需改唯一鍵並遷移資料表。
- **REQ-CHK-12** **每次檢查互不影響**（2026-12-01，使用者反映多條線輪流檢查時，第二份結果像受到第一份影響）：
  - 後端：每次檢查都新建一個暫存空資料庫，用完即刪，不沿用任何前一次的資料；已實測 1111 → WJ4 → 1111 連續檢查與各自單獨檢查結果完全相同，
    並加回歸測試 `test_consecutive_checks_do_not_affect_each_other`。
  - 前端（原因所在）：問題卡以流水號當 key，換檔後沿用上一份檔案的「展開」狀態。改為每份檔案一個檢查編號，結果區以它為 key 整個重建；
    選新檔時清空結果、篩選與「已複製」狀態，晚到的舊回應直接丟棄，畫面只顯示最後選的那份檔案。
  - 驗證：瀏覽器 e2e（8011 暫存環境）WJ4 → 1111 連續檢查的畫面與重新整理後單獨檢查 1111 完全相同；WJ4 展開後再檢查一次，卡片回到收合。

## 35. v2.30 AI 風險助理（試用）（2026-12-05）

> 起因：要給主管看「導入 AI Agent 之後的效果」（對應《AI Agent 導入路徑與差距評估》的階段 1～3：
> 一個 Agent、只能讀資料、程式自動做 L1／L2 驗證、每次執行留紀錄）。內網 VM 不能連外，
> 所以只在 Cloudflare 另開的測試環境 `qcm-v3-agent` 啟用，模型用 Google Gemini API（使用者指定）。
> 不做多 Agent、寫入動作（點檢頻率建議、8D 草稿）、L3 回測、L4 模型評審、對外通知。

- **REQ-AGT-01** 啟用條件：環境變數 `QCM_AGENT_GEMINI_API_KEY` 有值才啟用。正式環境（Cloudflare `qcm-v3`、Zeabur、內網 VM）不設，
  `GET /api/v1/agent/status` 回 `{"enabled": false}`，其他 agent API 回 404，側邊欄不出現選單。其餘設定：
  | 環境變數 | 預設 | 說明 |
  |---|---|---|
  | `QCM_AGENT_MODEL` | `gemini-3.8-flash` | 模型 ID（2026-12-05 依 Google 模型頁，3.8 Flash 為現行穩定版且支援 function calling） |
  | `QCM_AGENT_MAX_STEPS` | 8 | 一次執行最多幾輪工具呼叫（1～20） |
  | `QCM_AGENT_DAILY_LIMIT` | 50 | 全站每日（廠區日）執行次數上限，控制費用（1～1000） |
  | `QCM_AGENT_FAKE` | — | 設 `1` 用固定腳本的假模型、不連網；**僅供測試與 e2e** |
  Gemini API 必須使用**付費層**（金鑰所屬的 Google Cloud 專案已啟用計費）：免費層條款允許 Google 用輸入內容改進產品，也可能人工審閱。
- **REQ-AGT-02** 工具（全部唯讀，範圍固定為目前選的線，模型不能指定別條線）。每個工具都直接呼叫網頁上同一份查詢，不另寫計算：
  | 工具 | 來源 | 參數 |
  |---|---|---|
  | `get_risk_priority` | 本週優先處理清單（§33 `collect_items`→`build_priority`）：分級、分數、強制上榜與計分原因、門檻 | `limit` 1～30 |
  | `get_risk_snapshot_diff` | 最近兩份每週快照：新上榜、離榜、分級升降（不足兩週回 `available: false`） | — |
  | `get_level_events` | 首頁「等級異動」（`/level-changes`） | `kind` escalated／improved、`window` week／month／year |
  | `get_complaints` | 客訴案件管理（`/complaints`） | `limit` 1～30 |
  | `get_repairs` | 製程風險管理（`/repairs`） | `limit` 1～30 |
  | `get_check_stats` | 點檢看板的站別統計與每日趨勢（`/check-inspections/stats`、`/trend`） | `days` 1～90 |
  工具**不會寫入**：`get_risk_priority` 不存快照（快照仍由清單頁存）。
- **REQ-AGT-03** 去識別：送給模型的欄位採**白名單**，不含客戶名稱（`customer`）、負責人（`owner`）、產品序號（`serialNo`、`repairSerial`）。
  不良描述、原因、對策等自由文字仍會送出（品質資料本身）。
- **REQ-AGT-04** 驗證：
  - **L2（規則）**：模型只能呼叫上表的工具；白名單外的名稱、未定義的參數、型別或範圍不符一律拒絕，
    拒絕訊息回給模型、記入執行紀錄（狀態「已拒絕」），不執行。整數送成 `5.0` 視為 5。
  - **L1（數字核對）**：回答中的每個數字與這次執行所有工具回傳值（含字串裡的數字，例如原因「近 30 天維修 3 筆」）比對，
    標「已核對」或「找不到來源」，整體給一致率。百分比也接受來源為比率（95.1% ↔ 0.951），依回答的小數位數四捨五入比對。
    略過：日期與時間（`2026-11-03`、`11/03`、`12 月 5 日`、`2026 年`、`2026-W49`、`08:30`）、序數（`第 2 項`）、行首清單編號（`1.`、`2、`）、
    夾在英數代號裡的數字（`PM1`、`K012`、`y7`）。
  - 已知限制：L1 只檢查「數字在工具資料中存在」，不檢查對應的是不是同一筆（例如把 A 站的 3 寫成 B 站的）；那是 L4／L5 的範圍。
- **REQ-AGT-05** 執行迴圈：自己控制工具迴圈（關閉 SDK 的自動 function calling），每輪：模型回工具呼叫 → L2 檢查 → 執行 → 結果接回對話；
  模型回文字即完成（`done`），工具呼叫輪數達上限即停（`stopped_limit`），模型或網路錯誤為 `failed`。
  執行在背景執行緒進行，前端每 1.5 秒輪詢；每輪工具呼叫後就寫回進度。卡在 `running` 超過 10 分鐘（例如伺服器重啟）視為失敗。
  Gemini 3 的工具呼叫帶 `thought_signature`，模型回傳的 content 原樣接回對話。系統指示：只根據工具資料回答、數字必須來自工具、
  分數與分級引用系統結果不自行重算、不提客戶／人名／序號、繁體中文、先重點再分點並附 KPOV 編號與站別、只能讀不能改。
- **REQ-AGT-06** 執行紀錄（資料表 `agent_run`，`create_all` 自動建立）：資料集、使用者、種類（`weekly_explain`／`question`）、問題、狀態、回答、
  步驟（每次工具呼叫的名稱、實際參數、狀態、回傳摘要、**完整回傳值**、耗時）、L1 結果、模型、輸入／輸出 tokens（含 thinking）、錯誤、建立與完成時間。
  完整回傳值只存資料庫供稽核，API 只送摘要。
- **REQ-AGT-07** API（需登入，資料集依 `X-QCM-Dataset`）：
  - `GET /api/v1/agent/status`：是否啟用、模型、是否假模型、步數上限、每日上限與今日剩餘、工具清單。
  - `POST /api/v1/agent/runs` `{kind, question?}` → 202 `{id}`。未啟用 404；`question` 種類沒有問題 422（最長 500 字）；
    今日已達上限 429；同一使用者已有執行中 409。
  - `GET /api/v1/agent/runs/{id}`：本人，或可看該廠的管理者；其他人 404。
  - `GET /api/v1/agent/runs`：這條線最近 20 次；一般使用者只看自己的，管理者看全部。
- **REQ-AGT-08** 頁面「AI 風險助理（試用）」（`/agent`，只在啟用時出現在側邊欄）：
  - 頁首固定提示「試用功能：回答由 AI 產生，請以系統資料為準」，並說明只讀、不送客戶／負責人／序號。
  - 「產生本週上榜原因說明」按鈕；自由提問輸入框與三個範例問題；顯示模型、步數上限、今日剩餘次數。
  - 執行中顯示已呼叫幾次工具與最近一個工具；回答上方顯示 L1 一致率；回答中的數字**不只用顏色區分**：已核對加「✓」，
    找不到來源加「⚠ 找不到來源」文字。
  - 可展開「執行紀錄」：每次工具呼叫的輪次、名稱、參數、結果（已執行／已拒絕（白名單外）／執行錯誤）、耗時、回傳摘要，以及模型與 token 用量。
  - 「最近的執行」列表，點選可重看。
- **REQ-AGT-09** Cloudflare 測試環境：`wrangler.jsonc` 的 `env.agent`（Worker `qcm-v3-agent`、R2 bucket `qcm-v3-agent`、獨立容器與 Durable Object），
  `vars` 設 `QCM_AGENT_MODEL`、`QCM_AGENT_DAILY_LIMIT`；Gemini 金鑰用 `wrangler secret put QCM_AGENT_GEMINI_API_KEY --env agent`。
  `src/index.ts` 只在有值時把三個 agent 變數帶進容器，正式環境行為不變。部署步驟見 `DEPLOY.cloudflare.md`「AI 風險助理測試環境」。
- **REQ-AGT-10** 實作紀錄（v2.30）：
  - 後端：`services/agent/`（`tools.py` 工具與白名單、`gemini.py` Gemini 與假模型、`verify.py` L1、`runner.py` 迴圈與背景執行）、
    `api/v1/agent_routes.py`、`models.AgentRun`、`config.agent_settings()`；`requirements.txt` 加 `google-genai`（只在啟用時才 import）。
  - 前端：`pages/AgentPage.tsx`、`api.agentStatus／agentRuns／agentRun／startAgentRun`、側邊欄依 `status.enabled` 顯示。
  - 驗證：`tests/test_agent.py`（全部用假模型，不連網）：L1 數字／日期／序數／代號、參數檢查、未啟用 404、本週說明跑兩個工具且數字全核對、
    數字與清單頁一致、找不到來源、白名單外工具被拒、步數上限、每日上限 429、並行 409、他人的執行看不到、
    客訴／維修／等級異動等工具輸出不含 1019 的客戶名稱、負責人與序號、逾時的執行自動失敗、
    以 SDK 真實型別驗證 Gemini 轉接層（關閉自動 function calling、thought_signature 原樣接回、function response 格式）；
    `wrangler deploy --dry-run --env agent` 通過（容器映像含 google-genai）；瀏覽器 e2e（8011 暫存環境、匯入 1019、假模型）：本週說明 11／11 數字核對、找不到來源標示與一致率 91.7%、白名單外工具在執行紀錄顯示「已拒絕」、手機寬度下步數上限停止；e2e 時修正手機寬度「最近的執行」標題被擠掉。截圖 `docs/e2e/2026-12-05-agent-*.jpg`。
  - 真實 Gemini 尚未實測：由使用者在 `qcm-v3-agent` 設好金鑰後執行一次確認（費用記在使用者的 Google 帳號）。

## 36. v2.31 KPOV 字典（2026-12-16）

背景：系統原本只有各線檔案裡的「KPOV-by 站」，不完整。使用者提供全公司總表 `CNE製程單元产品KPOV库汇总表20260806 F00.xlsx`
（工作表「KPOV库」，2,679 筆，K00001～K02679，編號不重複，10 個製程類別），之後以它為準搜尋 KPOV。
總表沒有站別、設備ID、偵測度，**不能取代 `fact_kpov`**：Level 仍由各線檔案的「KPOV 編號 × 設備ID」計算。

範圍：主檔表、主檔匯入、搜尋 API。不含頁面、各線匯入對照主檔、WJ4 編號轉換。

- **REQ-KM-01** 資料表（`create_all` 自動建立，不掛 `batch_id`，各線重新匯入不影響）：
  - `kpov_master_version`：版本標籤（取自檔名，例 `20260806 F00`；取不到用檔名）、檔名、筆數、差異筆數、是否生效、匯入者、匯入時間。舊版本保留，同時只有一個生效。
  - `kpov_master_item`：總表 A～L 欄，加上搜尋用的折疊字串；唯一鍵（版本, KPOV 編號）。M 欄以後的 WJ1～WJ8 標記（▲、★、/）**不讀、不存**（使用者指定）。
- **REQ-KM-02** 匯入檢查：工作表名稱要等於「KPOV库／KPOV庫」（不用前綴比對，各廠檔案的「KPOV库-by 站」不會被誤收）；
  必要欄位為製程類別、製程單元_繁體、KPOV、KPOV 编号；整列空白略過。編號空白、名稱空白、編號重複、編號不是 `K`＋5 碼時**整份不收**（422，列出 Excel 列號）。
- **REQ-KM-03** 差異比對（對目前生效版本）：新增、消失、改名、其他欄位變更，各回總筆數與前 200 筆明細。改名只是簡繁或空白不同時標 `variantOnly`；
  消失的編號列出目前還在用的線（`usedBy`），還在用的排前面。
- **REQ-KM-04** 匯入為單一交易，失敗時原版本不變。有編號消失時回 409 並附差異，帶 `confirmRemoved=true` 才收。內容與版本標籤都沒變時不建新版本（`unchanged: true`）。
- **REQ-KM-05** 搜尋字與資料都先折疊（NFKC、小寫、繁轉簡、去空白）再比對，簡體、繁體都查得到。對照表寫死在 `services/zh_fold.py`，不加套件、不連網。只換字不換詞（例：「鐳射」與「激光」視為不同的詞）。
- **REQ-KM-06** API（皆需登入）：
  | API | 權限 | 說明 |
  |---|---|---|
  | `POST /api/v1/kpov-master/check` | 最高權限管理者 | 只回差異，不寫入 |
  | `POST /api/v1/kpov-master/import` | 最高權限管理者 | 匯入為新的生效版本（`file`、`confirmRemoved`） |
  | `GET /api/v1/kpov-master/versions` | 最高權限管理者 | 版本歷程，新到舊 |
  | `GET /api/v1/kpov-master` | 登入者 | 生效版本、製程類別與製程單元清單（含筆數）；尚未匯入回 `version: null` |
  | `GET /api/v1/kpov-master/search` | 登入者 | `q`、`processCategory`、`processUnit`、`category`（分类）、`page`、`pageSize`（預設 50，上限 200） |
- **REQ-KM-07** 搜尋：`q` 以空白分隔多個關鍵字，全部都要符合；比對編號、名稱、分类、製程單元（繁／簡／英）、製程類別，關鍵字不跨欄比對，`%`、`_` 視為一般字元。
  排序：編號完全相符 → 名稱完全相符 → 名稱開頭相符 → 其他，同級依編號。
  同名多號是正常的（510 個名稱對到多個編號，例「漏塗覆」K00288 為人工線、K00298 為自動線），所以每筆都回分类與製程單元。
- **REQ-KM-08** 每筆附 `usage`：目前這條線（`X-QCM-Dataset`）用到該編號的站別、設備ID、線上名稱、基準與現況 Level，與 `/kpov` 同一份計算。
  沒用到回 `[]`；這條線還沒有資料回 `null`，字典照樣能查；指定沒有權限的廠回 403。
- **REQ-KM-09** 已知事項：WJ4-MS-AT01（1124 版）的 24 個編號（K02803～K06102）全部不在總表，需由 WJ4 提供新舊對照，尚未處理。
- **REQ-KM-10** 實作紀錄（v2.31）：
  - `importer/kpov_master.py`、`api/v1/kpov_master_routes.py`、`services/zh_fold.py`、`models.KpovMasterVersion／KpovMasterItem`、`mapping.KPOV_MASTER_*`。
  - 驗證：`tests/test_kpov_master.py` 13 項（含真實總表與 `WJ1-DCS-PM1-數據庫-1213.xlsx`：45 個編號全部查得到、`usage` 的 Level 與 `/kpov` 一致、匯入主檔前後 `/kpov` 不變），完整 pytest 147 項通過；
    瀏覽器 e2e（8011 暫存環境、1213 與真實總表）：在 API 文件頁 `/docs` 以簡體搜尋「漏涂覆 自动线」得到 K00298，總覽頁正常。截圖 `docs/e2e/2026-12-16-kpov-master-*.jpg`。
  - 部署後每個環境由最高權限管理者各匯入一次總表。VM（nginx）與 Cloudflare 只轉發 `/api/`，**開不了 `/docs`**，在有頁面之前要以程式或指令呼叫 API 匯入。

## 37. v2.32 KPOV 總表匯入頁與 KPOV 字典頁（2026-12-16）

§36 的後端已有匯入與搜尋，本版補上畫面；匯入與查詢分成兩頁，§36「尚無頁面」的說明由本節取代。

- **REQ-KP-01** 位置與權限：
  | 頁面 | 選單 | 網址 | 權限 |
  |---|---|---|---|
  | KPOV 總表（匯入） | 系統管理，「匯入歷程」下方 | `/admin/kpov-master` | 最高權限管理者；其他人看不到選單，直接開網址會導回總覽，API 回 403 |
  | KPOV 字典（搜尋） | 一般選單，「本週優先處理清單」下方 | `/kpov-dictionary` | 登入者 |
- **REQ-KP-02** 匯入流程：選檔 → 只檢查並列差異，不寫入 → 按「匯入並生效」才寫入。檔案有錯時顯示後端訊息（含 Excel 列號）；選成各廠數據庫檔時提示到「總覽」頁用「匯入資料」。
- **REQ-KP-03** 差異：新增／消失／改名／其他變更四格筆數，點格子看明細（每類前 200 筆），預設先開消失 → 改名 → 其他變更 → 新增中第一個有資料的。
  消失的編號列出還在用的線；改名只是簡繁或空白不同時註明；內容相同只有版本名稱不同時另外說明；完全相同時不提供匯入。
- **REQ-KP-04** 有編號消失時要先勾選確認。預覽之後字典被別人更新、按匯入時才出現消失的編號（409），畫面換成最新差異並清掉勾選，要重新確認。
- **REQ-KP-05** 頁面上方顯示生效版本，下方列版本紀錄。不提供一鍵退回，要退回就重新匯入舊檔。
- **REQ-KP-06** 字典頁：關鍵字按 Enter 或「搜尋」送出；製程類別、製程單元下拉附筆數，選了類別只列該類別的單元；每頁 50 筆。
  條件放在網址（`q`、`category`、`unit`、`page`），重新整理、切換線別、分享連結都保留。
- **REQ-KP-07** 每筆列出編號、名稱、分类、製程單元、製程類別、屬性1（空白時用屬性），以及目前這條線用到幾筆、各現況 Level 的筆數；
  「明細」展開主檔其他欄位，與各站別、設備ID 的基準 → 現況 Level。沒用到顯示「沒有用到」，這條線沒有資料顯示「沒有線別資料」。
- **REQ-KP-08** 尚未匯入總表時，字典頁提示聯絡最高權限管理者；最高權限管理者則看到匯入頁連結。
- **REQ-KP-09** 實作紀錄（v2.32）：
  - `pages/KpovMasterPage.tsx`、`pages/KpovDictionaryPage.tsx`；`App.tsx` 的 `Protected` 加 `superOnly`；`AppShell` 選單項目加 `superOnly`；`api/client.ts` 加對應方法。後端只改一句錯誤訊息。
  - 驗證：`tsc -b`、`vite build` 通過；完整 pytest 147 項通過；瀏覽器 e2e（8011 暫存環境、真實總表與 `WJ1-DCS-PM1-數據庫-1213.xlsx`，另以改過的總表測差異）：
    空字典、選錯檔、編號重複、首次匯入、相同檔、差異明細、未勾選擋下、409 重新確認、搜尋／篩選／分頁、四種身分的選單與導頁、手機版面。截圖 `docs/e2e/2026-12-16-kpov-master-3～6-*.jpg`。

## 38. v2.33 Level 3 管理頁（2026-12-17）

背景：要看現在有哪些 Level 3 項目，得到總覽頁篩選，也沒有地方放不良照片。

- **REQ-L3-01** 位置：一般選單「本週優先處理清單」下方，網址 `/level3`，登入者都能用；只看得到自己有權限的廠。
- **REQ-L3-02** 只列**現況**為 Level 3 的 KPOV，與總覽同一份計算（`build_states`）；依產線設定的站序、KPOV 編號排列，站名用現場名稱。
  欄位：站別、設備ID、KPOV 編號、KPOV 名稱、Level（基準→現況）、最近一次等級變化、不良圖片。沒有項目時顯示「這條線目前沒有 Level 3 項目」。
  （v2.34 起多一欄「設備參數管理（KPIV）」，見 REQ-KPIV-06。）
- **REQ-L3-03** 最近一次等級變化：日期、類型（維修變差／改善完成／PCN 變更）與前後 Level。前後等級相同的維修紀錄、尚未生效的改善不算；沒有則顯示「未變化過」。
- **REQ-L3-04** 不良圖片每項**一張**，再上傳就取代舊的，舊檔刪除、無法復原；更換與刪除都要再確認一次。顯示縮圖、上傳人與時間，點縮圖看大圖。
  可從相簿或檔案選；上傳前長邊縮到 1600 px。
- **REQ-L3-05** 格式 jpg／png／webp，上限 10 MB；以檔案內容判斷是不是圖片，不是的回 422。
- **REQ-L3-06** 權限：有該廠權限的登入者都能看、上傳、更換、刪除。指定別廠的線回 403，直接開別廠的照片網址回 404。
- **REQ-L3-07** 資料表 `level3_photo`（`create_all` 自動建立）以（線別, 設備ID, KPOV 編號）為唯一鍵，不掛 `batch_id`，**重新匯入 Excel 不影響**。
  項目改善後不再列出，照片保留，之後變回 Level 3 時再出現。
- **REQ-L3-08** 只能對目前是 Level 3 的項目上傳，否則回 409。更換與刪除都帶畫面上那張照片的網址；別人已先換過時回 409，畫面換成最新內容，不會蓋掉或誤刪別人的照片。
- **REQ-L3-09** API（皆需登入，線別以 `X-QCM-Dataset` 指定）：
  | API | 說明 |
  |---|---|
  | `GET /api/v1/level3` | 清單、總數、已上傳數 |
  | `POST /api/v1/level3/photo` | 上傳或更換（`equipmentCode`、`kpovNo`、`replaces`、`file`） |
  | `DELETE /api/v1/level3/photo/{id}?photoUrl=` | 刪除 |
  | `GET /api/v1/level3/export` | 匯出 Excel，內容與頁面相同，含照片縮圖 |
- **REQ-L3-10** 實作紀錄（v2.33）：
  - `api/v1/level3_routes.py`、`models.Level3Photo`、`pages/Level3Page.tsx`。拍照點檢的讀檔檢查與縮圖抽成 `services/photos.py`、`components/Photo.tsx`、`utils/image.ts` 共用，行為不變。照片存在 `level3/`（本機磁碟或 R2）。
  - 驗證：`tests/test_level3.py` 8 項，完整 pytest 155 項通過；`tsc -b`、`vite build` 通過；
    真實 Excel：`WJ1-DCS-PM1-數據庫-1213.xlsx` 6 項、`WJ4-MS-AT01-數據庫-1124.xlsx` 3 項，與總覽現況 Level 3 的數字一致；
    瀏覽器 e2e（8011 暫存環境）：上傳、更換、刪除、大圖、非圖片檔、兩人同時更換、匯出、切換線別、別廠、登出後、手機版面，以及點檢看板照片。截圖 `docs/e2e/2026-12-17-level3-*.png`
    （「鎖軟銅排2」的 2026-05-12 等級變化是測試用假資料，照片也是測試圖）。

## 39. v2.34 設備參數管理等級（KPIV 盤查）（2026-12-17）

背景：KPIV 參數管理分級盤查把設備參數分成 1～5 級，越高代表參數越沒有管理、風險越高；系統看不出 Level 3 點檢項目的設備屬於哪一級。

- **REQ-KPIV-01** 等級定義：

  | 等級 | 定義 | 追溯 | 風險判定 |
  |---|---|---|---|
  | 1級 | 系統自動設定＋系統自動修改 | 可追溯 | 低風險 |
  | 2級 | 人工發起＋系統執行修改 | 可追溯 | 低風險 |
  | 3級 | 人工修改＋系統自動留痕 | 可追溯，需確認日誌不可篡改 | 中風險 |
  | 4級 | 人工修改＋無系統留痕 | 紙質追溯 | 高風險 |
  | 5級 | 人工修改＋無任何記錄 | 無法追溯 | 極高風險 |

  畫面一律寫「N級」，和品控力 Level 0～3、KPIV 管控等級 A～E 是不同的東西，互不影響。
- **REQ-KPIV-02** 來源：數據庫 Excel 的「KPIV 參數管理」分頁（1213 版起有），必要欄位為廠區、產品廠、線別、站別、KPIV參數、風險等級。
  只收和檔名同一條線的列，其他線略過並在匯入報告列出筆數。沒有這個分頁時沿用上一批。
- **REQ-KPIV-03** 對應設備：先用設備編號；空白時用站名**完全相符**補（「鎖PWB」和「鎖PWB板」是不同站，不代用）。
  不在 KPOV 庫的站（例：ATS-T1）仍保留，只出現在整線盤查表，匯入報告會列出。
- **REQ-KPIV-04** 等級取開頭的「N級」；空白或看不懂標為「未判定」，匯入報告與填寫檢查都會警告，不猜測。
- **REQ-KPIV-05** 點檢看板趨勢圖下方新增區塊，兩個分頁都可依等級篩選：
  - 「Level 3 點檢項目」：來自「高風險項點檢」分頁，同設備同 KPOV 併成一列；最高等級取該設備各參數中最高的一級，由高到低排。盤查表沒有這一站時顯示「未盤查」，排最後。
  - 「整線盤查表」：每個參數一列，等級高的排前面。
  - 「等級說明」可展開 REQ-KPIV-01 的定義。沒有盤查資料時提示匯入。
- **REQ-KPIV-06** Level 3 管理頁（§38）在 Level 後面加一欄「設備參數管理（KPIV）」，以設備代碼對應：顯示最高等級與各參數等級。
  盤查表沒有這一站顯示「未盤查」；這條線還沒有盤查資料顯示「尚無盤查資料」。匯出 Excel 同樣加上「設備參數最高等級（KPIV）」「設備參數（KPIV）」兩欄。排序與照片功能不變。
- **REQ-KPIV-07** 總覽的「Level 3 項目點檢監控」加一欄「設備參數管理（KPIV）」，只顯示最高等級（例：「3級 中風險」），不列各參數；未盤查、尚無盤查資料的顯示同 REQ-KPIV-06。
  `GET /api/v1/check-monitor` 每列加 `kpiv`，並回傳 `hasKpiv`。為容納新欄位，寬螢幕時趨勢圖與監控表由 1:1 改為 2:3；手機上表格只在區塊內左右捲動。排序、完成率與漏檢計算不變。
- **REQ-KPIV-08** 實作紀錄（v2.34）：
  - 表 `fact_kpiv_param`（`create_all` 自動建立，隨匯入批次）、`importer/excel.py` 的 `_import_kpiv_params`、`services/kpiv_params.py`、`GET /api/v1/kpiv-params`（登入、限有權限的廠）、`components/KpivParamPanel.tsx`；等級標籤 `components/KpivParamLevel.tsx` 與後端 `device_level` 由點檢看板和 Level 3 管理頁共用。
  - 已匯入的批次沒有這份資料，**上線後要重新匯入一次 1213 版**。
  - 驗證：`tests/test_kpiv_params.py` 18 項，完整 pytest 173 項通過；`tsc -b`、`vite build` 通過。
    真實 Excel：`WJ1-DCS-PM1-數據庫-1213.xlsx` 收 37 筆（3級 34、4級 3），略過 MW 29 筆；6 個點檢項目為 3級 4 項、未盤查 2 項（固定絕緣片/PWB板）；匯入前後 338 項 KPOV 的 Level 完全相同。`WJ4-MS-AT01-數據庫-1124.xlsx` 沒有盤查資料。
    瀏覽器 e2e（8011 暫存環境）：重新匯入前後、篩選、等級說明、手機版面、切換線別、API 失敗只影響這一塊；Level 3 管理頁的等級欄、照片上傳刪除、匯出、WJ4 顯示「尚無盤查資料」；總覽監控表的等級欄與手機版面。截圖 `docs/e2e/2026-12-17-kpiv-*.png`（第 4 張的 5級與未判定是測試資料）。

## 40. v2.35 總覽版面美化：Level 氣泡圖與堆疊柱狀圖（2026-12-18）

背景：期間內沒有高風險時，總覽右側「等級異動總覽」只剩兩張卡片和一句空白說明，畫面過空。設計稿經使用者確認（B 排法）後實作；不改後端與 API。

- **REQ-OVW-01** 氣泡圖（`components/LevelBubbleChart.tsx`）：Level 0～3 由左到右一排、底部對齊，**泡泡面積與 KPOV 個數成正比**，顏色同象限圖（`LEVEL_COLORS`），外框用同色加深（`LEVEL_STROKES`），Level 3 加紅框。資料與象限圖下方的 Level 個數條相同（`quadrant.scope` 為現在、`quadrant.start` 為期間第一天），算不出 Level 的 KPOV 不畫並註明筆數。
  - 半徑依面板寬度計算：每顆佔「直徑」與「外側標籤寬」的較大者，加上間距不得超過面板寬；縮到下限仍放不下時換行。半徑小於 44px 的泡泡，Level 與占比改寫在泡泡下方。
  - 滑過、鍵盤聚焦或點選泡泡，下方顯示「Level N：近 30 天期初 a → 現在 b（▲／▼差值或持平），占 x%」；再點一次取消。點泡泡不篩選其他清單。
  - 期間內有高風險，或使用者點了「已改善」卡片時，氣泡圖維持同樣大小（不縮成圖例），下方顯示措施表；總覽的措施表每頁 **5 筆**（前端送 `pageSize=5`，API 預設仍是 10），避免右欄拉得太長。
  - 窄螢幕單欄時，上層格線用 `minmax(0,1fr)`，寬表格只在表格框內左右捲動，不會把面板與氣泡撐寬。
- **REQ-OVW-02** 選「高風險」且期間內 0 筆時，措施表改為「近 N 天已改善」精簡清單：列前 3 筆（站別、KPOV、改善前後 Level、生效日），可開明細的列點了開 8D 側欄；超過 3 筆時顯示「看全部 N 項已改善」，點了切到「已改善」卡片的完整表格。資料取 `GET /api/v1/level-changes?kind=improved&page=1`。
- **REQ-OVW-03** 面板最下方「Level 3 待處理」（`components/Level3PendingList.tsx`）：取 `GET /api/v1/level3`，列前 3 筆（站別、KPOV、設備參數最高等級，規則同 REQ-KPIV-06），其餘以「還有 N 項，到 Level 3 管理看全部」連到 `/level3`；每列也連到 `/level3`。這份清單是整個數據庫的 Level 3，上方有篩選時註明「不受上方篩選影響」。
- **REQ-OVW-04** 站別柱狀圖（`StationLevelChart`，客訴、製程、站別 Level 分佈三張共用）改為每站一根**顏色堆疊柱**，由下而上 Level 0～3，`barCategoryGap` 12%；柱上不標任何數字，各 Level 個數看滑過的說明框。資料、站序與捲動規則（REQ-BAR-01～04）不變。
- **REQ-OVW-05** 版面：上層（象限圖＋等級異動總覽）改為頂端對齊（`lg:items-start`），右欄內容放完就結束，不再拉到與左欄等高。兩份預覽清單各列 3 筆，是為了讓右欄高度接近左欄（1440 寬實測左 881px、右 922px）。
- **REQ-OVW-06** 實作紀錄（v2.35）：
  - 新增 `LevelBubbleChart.tsx`、`Level3PendingList.tsx`；修改 `DeviationPanel.tsx`、`StationLevelChart.tsx`、`QualityPage.tsx`、`constants.ts`（`LEVEL_STROKES`）。後端未改。
  - 驗證：完整 pytest 173 項通過；`tsc -b`、`vite build` 通過。
    瀏覽器 e2e（8011 暫存環境，1213 版資料）：氣泡數字與期初值（L0 180→186、L1 114、L2 38→32、L3 6）、滑過說明、已改善預覽與「看全部」、Level 3 待處理連到管理頁、堆疊柱的滑過說明、WJ4 顯示「尚無盤查資料」；1024／1280／1440／1920、平板與手機寬度泡泡不超出框、頁面不左右溢出；無 console 錯誤。截圖 `docs/e2e/2026-12-18-overview-*.png`。
    補充（同日）：期間選「年」時（高風險 3 筆、已改善 55 筆），1440／1024／768／375 寬的泡泡大小都和選「月」相同、不超出框、頁面不左右溢出；已改善每頁 5 筆並可換頁。
    測試資料期間內客訴與維修為 0 筆，客訴／製程柱狀圖的堆疊樣式以「站別 Level 分佈」確認。未測 PostgreSQL、真實手機與 Cloudflare。

## 41. v2.36 設備參數等級庫（2026-12-19）

背景：設備參數的管理等級（KPIV 參數管理分級盤查，整廠各線）與設備庫盤點（各線設備 × KPOV 的偵測度與品控力等級）目前只在 Excel，系統看不到全廠分布，也無從檢查盤點表填的品控力等級對不對。

- **REQ-EQL-01** 選單：一般選單新增群組「設備參數等級庫」（Equipment Level Library），在「點檢控制中心」上方，下有兩頁，登入者都能看：
  | 頁面 | 網址 | 資料來源 |
  |---|---|---|
  | 參數等級管理 | `/equip-levels/params` | 「KPIV參數管理分級盤查-WJ1.xlsx」 |
  | 品控力模組 | `/equip-levels/qc` | 「設備庫盤點-1218.xlsx」 |
- **REQ-EQL-02** 資料依廠區分開，廠別取目前選的線（header `X-QCM-Dataset`）的廠；看不到別廠的資料（403）。
  兩頁各有「資料來源」區塊：顯示目前版本（檔名、列數、匯入時間與匯入者）、匯入警告、版本紀錄。**最高權限管理者與該廠廠管理者**可上傳新檔，上傳後整份取代（舊版本保留紀錄、標「已取代」），沒有預覽步驟；一般使用者看不到上傳按鈕，API 回 403。還沒有資料時提示聯絡管理者。
  與各線數據庫 Excel 無關：重新匯入數據庫不影響這裡，這裡也不影響 Level、風險評分與點檢。
- **REQ-EQL-03** 讀檔：在每個工作表前 10 列找表頭，以 `zh_fold` 比對（不分簡繁、大小寫與空白），用第一個含全部必要欄位的工作表。
  - 盤查表必要欄位：廠區、產品廠、線別、站別、KPIV參數、風險等級（表頭以「風險等級」開頭即可）；另讀 SPU、設備名稱、設備編號、Remark。只收廠區＝目前廠的列，其他廠略過並警告；一列都沒有時拒收。等級取開頭的「N級」（同 REQ-KPIV-04），看不懂標「未判定」並警告列號。
  - 設備庫必要欄位：線別、設備編號、KPOV編號、小y偵測度、大Y偵測度；另讀設備型號、型號描述、產品類別、製程單元_繁體／英文、分類、KPOV、CC/SC原因、品控力等級。偵測度只收 1～10 的整數，否則該列「算不出」並警告列號。
  - 傳錯檔（例：盤查表傳到品控力模組）回 422，訊息寫出缺哪些欄位；不是 .xlsx 回 400。
- **REQ-EQL-04** 參數等級管理：
  - 頂端「各等級設備台數」：1～5 級各幾台與合計。**一台設備只算一次，算在它所有參數中最高的一級**；沒有設備編號的列以「產品廠＋線別＋設備名稱」當一台。等級全看不懂的設備另計「未判定」。點等級卡片可篩選（再點取消）。台數跟著產品廠／SPU／線別篩選變，不跟等級篩選變。
  - 篩選：產品廠、SPU、線別、設備最高等級，下拉附筆數；選了產品廠，SPU 與線別只列該產品廠的。**SPU 不分大小寫與簡繁合併**（COATING／Coating、测试／測試），顯示最常用的寫法。
  - 表格：產品廠、線別、SPU、站別、設備名稱、設備編號、KPIV 參數、風險等級（N級＋風險判定）、設備最高等級、Remark；風險高的設備排前面，每頁 50 筆。「等級說明」展開 REQ-KPIV-01 的定義。
- **REQ-EQL-05** 品控力模組：**品控力等級一律以 `compute_level(小y, 大Y)` 重算（§2.3，與總覽象限圖同一套），盤點表填的等級只拿來比對，絕不當答案**；資料庫只存原始填寫值。
  - 比對結果：一致、不一致、填寫看不懂（不是 Level 0～3 的寫法）、未填、算不出（偵測度空白或不是 1～10）。「Level1」「level 1」「L1」視為相同寫法。
  - 頂端：只放系統算出的 Level 0～3 項數（附判定規則），點卡片可篩選；統計跟著線別／製程單元／設備編號篩選變。比對結果不另做統計卡（2026-12-19 依使用者意見拿掉），改用下方「比對結果」下拉篩選。
  - 篩選：線別、製程單元、設備編號、系統算出 Level、比對結果。表格：線別、設備編號、設備型號（含型號描述）、製程單元、KPOV 編號、KPOV、小y、大Y、系統算出、盤點表填寫、比對結果；**不一致排最前面**並以淡紅底標示，每頁 50 筆。
- **REQ-EQL-06** API（登入、限有權限的廠）：`GET /api/v1/equip-levels/kpiv`（`productFactory`、`spu`、`line`、`grade`）、`GET /api/v1/equip-levels/qc`（`line`、`unit`、`device`、`level`、`result`）、`POST /api/v1/equip-levels/{kpiv|qc}/import`（multipart `file`）。GET 一併回傳 `plant`、`canImport`、`version`、`history`（最近 10 版）。
- **REQ-EQL-07** 實作紀錄（v2.36）：
  - 表 `equip_lib_version`、`equip_kpiv_item`、`equip_qc_item`（`create_all` 自動建立）；`importer/equip_library.py`、`services/equip_library.py`、`api/v1/equip_library_routes.py`；前端 `pages/EquipKpivPage.tsx`、`pages/EquipQcPage.tsx`、`components/EquipLibImport.tsx`，`AppShell` 選單與 `App.tsx` 路由。
  - 驗證：`tests/test_equip_library.py` 5 項，完整 pytest 178 項通過；`tsc -b`、`vite build` 通過。
    真實 Excel：盤查表收 451 列、194 台設備（2級 81、3級 6、4級 1、5級 106 台），無警告；設備庫收 196 列、8 台設備，系統算出 Level 0 133、Level 1 58、Level 3 5，與盤點表填寫**全部一致**。
    瀏覽器 e2e（8011 暫存環境）：空狀態、傳錯檔訊息、匯入兩份真實檔、等級卡片篩選、產品廠連動 SPU、等級說明、版本紀錄、一般使用者看得到但不能上傳、WJ4 顯示尚未匯入、手機寬度不左右溢出、無 console 錯誤；另以改過 3 列等級、1 列偵測度、1 列填「高」的複本確認不一致排最前、各列比對結果正確。截圖 `docs/e2e/2026-12-19-equip-levels-*.png`（第 4 張為改過的測試檔）。
    未測 PostgreSQL、真實手機與 Cloudflare。

## 42. v2.37 8D 在系統上新增與修改（2026-12-20）

背景：修護報表 T～BI 欄與客訴報表 I～AX 欄是同一套 8D（現狀盤查、原因、改善對策、改善後盤查），系統已會匯入並在明細側欄顯示，但只能看。使用者希望直接在系統上填寫與修改，Excel 沒填 8D 的紀錄也能開空白表單來填。

- **REQ-8DE-01** 範圍：製程風險管理（維修）與客訴案件管理（客訴）共用同一個明細側欄（`RecordDetailDrawer`／`EightDPanel`）與同一份欄位定義（`EIGHT_D_COLUMNS`，42 欄），兩頁行為相同。**登入者都能新增與修改**（不分角色），只能改目前所選線、目前生效批次的紀錄（別條線回 404）。不能新增維修或客訴紀錄本身（v2.38 起可以，見 §43）。
- **REQ-8DE-02** 以系統修改為準：
  - 修改存在表 `eight_d_edit`（每筆紀錄一列，以資料集＋種類＋`record_key` 認同一筆），`fields` **只存和 Excel 原值不同的欄位**；改回和 Excel 相同時該欄不再算修改，全部改回則刪除這列。
  - `record_key`：維修為「序號｜KPOV｜設備ID」（同 REQ-IMP-11 的比對；沒有序號時加測試時間）；客訴為「8D 編號（沒有時用產品序號，再沒有用 #流水號）｜KPOV」。
  - 匯入時把 Excel 的 8D 原值存進 `fact_repair.eight_d_source`／`fact_complaint.eight_d_source`（整段空白存 null），還原時用它；舊版匯入沒有原值的紀錄，第一次修改時以當下的值當原值。
  - 每次匯入在等級事件推導**之後**、切換生效批次之前，把該資料集的修改重新套到新批次（`reapply_all`）：維修跨批次累積、客訴整份換新都靠 `record_key` 找回同一筆。Excel 改了同一欄仍以系統修改為準；沒改的欄位照 Excel。維修合併時以 `eight_d_source` 比對，所以系統修改不會讓「內容有變」筆數增加。
  - 對不到紀錄的修改（例：那筆維修被刪除）保留不刪，匯入報告列一則警告；紀錄回來時會再套用。匯入報告 `rowCounts.eightDEdits` 為套用筆數。
- **REQ-8DE-03** 驗證（不合格回 422，`detail.errors` 為 {欄位: 訊息}，前端標在欄位下方）：偵測度只收 1～10 的整數；預計／實際完成時間要含有效日期（可寫多個，例「1.2026/11/3 2.2026/7/30」）。**和 Excel 原值相同的欄位不檢查**（例：Excel 寫「待定」），不擋住其他欄位的儲存。
- **REQ-8DE-04** 計算：
  - 改善前／改善後品質管控力（Level）不能手填；該側的小y 或大Y 偵測度有改時以 `compute_level`（§2.3）重算，沒改則沿用 Excel。
  - 預計／實際完成時間以 `_complaint_dates` 換算成日期（同匯入），所以製程完成率、逾期圓餅、風險分數的改善逾期、客訴結案率（改善判定＝OK）都跟著修改後的值。
  - **總覽、象限圖、等級事件與等級異動不受 8D 修改影響**（等級事件在套用修改之前已推導完）。
- **REQ-8DE-05** API（登入即可）：
  | 方法 | 路徑 | 說明 |
  |---|---|---|
  | PUT | `/api/v1/repairs/{id}/eight-d`、`/api/v1/complaints/{id}/eight-d` | 儲存整張表單（body 為 {欄位: 值}）；回 `changed`（有無變動）與 `edit` |
  | DELETE | `/api/v1/repairs/{id}/eight-d/edit`、`/api/v1/complaints/{id}/eight-d/edit` | 還原成 Excel 的值；沒有修改時回 409 |
  `GET /repairs/{id}`、`GET /complaints/{id}` 多回傳 `eightDEdit`：`edited`（改過的欄位；偵測度有改時含該側 `level_*`）、`editedBy`、`editedAt`、`log`（最近 20 筆：動作 save／revert、誰、何時、各欄舊值→新值）。修改紀錄存在 `eight_d_edit_log`，還原後也保留。
- **REQ-8DE-06** 前端（明細側欄「8D 明細」分頁）：
  - 唯讀時上方一列：「最後修改：誰・時間・系統修改 N 欄」或「內容來自 Excel」，右側「編輯 8D」；有修改時多「還原成 Excel」（先確認）。改過的欄位旁標黃色「系統修改」。下方可展開「修改紀錄（N）」。
  - 沒有 8D 時顯示「這筆還沒有 8D」與「＋ 新增 8D」，按下開空白表單。
  - 表單四段同 Excel 表頭；偵測度為 1～10 下拉，段落標題旁即時顯示算出的品質管控力（標「自動算」）；有無、判定欄可下拉建議（有／無、OK／NG）也可自填；完成時間空白或 ISO 日期時用日期選擇器，Excel 原文（例「2026/11/18」）保留文字輸入並提示多日期寫法。改過的欄位黃底；沒有改動時「儲存」不能按；「儲存／取消」固定在側欄底部。手機為單欄。
  - 存檔或還原後重新載入明細，並通知所在頁重新載入，完成率／結案率即時更新。
- **REQ-8DE-07** 實作紀錄（v2.37）：
  - 後端：`models.py`（`EightDEdit`、`EightDEditLog`，兩表的 `eight_d_source` 欄；`migrations.py` 補欄）、`services/eight_d_edit.py`、`api/v1/eight_d_routes.py`；`importer/excel.py` 匯入存原值、維修合併以原值比對、`import_workbook` 呼叫 `reapply_all`；`routes.py` 明細加 `eightDEdit`。
  - 前端：`components/EightDForm.tsx`（新）、`components/EightDPanel.tsx`、`components/RecordDetailDrawer.tsx`、`pages/ProcessPage.tsx`、`pages/ComplaintsPage.tsx`、`api/client.ts`（`saveEightD`、`revertEightD`）。
  - 驗證：`tests/test_eight_d_edit.py` 4 項（驗證規則與 Level 重算；維修：新增修改、422、完成率變動、等級不變、重新匯入保留、Excel 改同欄仍以系統為準、還原與紀錄、刪除後對不到時警告；客訴：結案率變動、重新匯入保留、還原；別條線 404），完整 pytest 182 項通過；`tsc -b`、`vite build` 通過。
    真實 Excel（1213）：清空一筆維修 8D 的複本匯入後在系統新增 8D，再匯入原始 1213，修改保留（`eightDEdits`＝1），沒改的欄位回到 Excel 的值，Level 依分數算出（現狀 L1、改善後 L0）。
    瀏覽器 e2e（8011 暫存環境，一般使用者 op1）：新增 8D 空白狀態、表單即時算 Level、黃底與儲存按鈕狀態、存檔後系統修改標籤與修改紀錄、重新匯入後保留、還原成 Excel、客訴 8D 修改、手機單欄不溢出、儲存列貼齊底部、無 console 錯誤。截圖 `docs/e2e/2026-12-20-eight-d-edit-*.png`。
    未測 PostgreSQL、真實手機與 Cloudflare。

## 43. v2.38 在系統上新增維修與客訴紀錄（2026-12-20）

背景：v2.37 讓 8D 能在系統上修改，但只能替 Excel 已有的紀錄填。使用者希望在系統上直接新增一筆維修或客訴，之後 Excel 也補上同一筆時由使用者決定以哪一邊為主。

- **REQ-REC-01** 範圍與權限：
  - 製程風險管理新增維修、客訴案件管理新增客訴；存進目前所選線、目前生效批次（`origin = system`，記 `created_by`、`created_by_name`、`created_at`）。
  - **登入者都能新增**；系統新增的紀錄由**新增者本人或管理者**（最高權限或該廠廠管理者）刪除與決定「待決定」。Excel 匯入的維修照舊只有管理者能刪；Excel 匯入的客訴不能刪。
  - 基本欄位（序號、KPOV、設備、日期等）存檔後不能改，填錯就刪掉重建；8D 照常可改（REQ-REC-04）。
- **REQ-REC-02** 表單（`POST /api/v1/repairs`、`POST /api/v1/complaints`，成功回 201 `{id}`）：
  - 維修必填：序號（4～40 碼英數、`-`、`_`，存成大寫）、測試時間（不能晚於現在；前端用本地時間輸入、送出帶時區的 ISO，存真正的 UTC）、KPOV×設備（從這條線的 KPOV 清單選，站別跟著帶出）。選填：機種、工單、線別、組別、產品不良描述、不良描述、不良原因、處理對策、維修人員、備註、緊急措施（含日期）、長期措施與改善生效日期，以及**失效後／改善後的小y、大Y 偵測方式**（只能選偵測方式字典裡的項目）。月份由測試時間依廠區時區算出。
  - 客訴必填：客訴日期、客戶、KPOV×設備。選填：8D 編號、產品序號（13 碼英數）、類別、客訴項目、廠區、產品廠、緊急措施（含日期）、長期措施與改善生效日期。
  - 不合格回 422（`detail.errors` 為 {欄位: 訊息}）；同一個 `record_key`（REQ-8DE-02）已存在回 409，`detail.id` 為那一筆，前端提供「打開那一筆」。
  - 表單選項：`GET /api/v1/records/form-options` 回 `kpovs`（KPOV 編號、設備、站別、名稱、製程單元）與 `methods`（偵測方式名稱與分數，分數高到低）。
- **REQ-REC-03** 等級：
  - 系統新增的維修和 Excel 的維修一樣推導等級事件（§2.3）：失效後小y、大Y 都填時，在測試時間產生劣化事件；改善後兩個都填並有改善生效日期時，產生改善事件。存檔後以 `rederive_batch_events` 重算整個批次，總覽、象限圖、等級異動、Level 3 清單跟著變；刪除時同樣重算，回到沒新增時的等級。
  - 客訴照舊不影響等級，只影響結案率與客訴清單。
- **REQ-REC-04** 8D：系統新增的紀錄沒有 Excel 原值，8D 直接寫在紀錄上（不建 `eight_d_edit`），品質管控力一律依偵測度算；仍留修改紀錄，但沒有「還原成 Excel」（呼叫還原回 409）。`eightDEdit.system` 為 true。
- **REQ-REC-05** 匯入：
  - 維修跨批次累積，系統新增的自然留下；客訴每次整份換新，匯入時把上一批的系統新增客訴複製到新批次。
  - Excel 出現和系統新增紀錄同一個 `record_key` 的列時：
    - 沒決定過 → **保留系統那筆**（等級照系統那筆算，清單不會出現兩筆），Excel 那列存進 `excel_pending`，匯入報告警告「N 筆系統新增的…紀錄 Excel 也有了，請到「…」決定以系統或 Excel 為主」，`rowCounts.repairsPending`／`complaintsPending` 為筆數。
    - 選過以系統為主（`prefer = system`）→ 略過 Excel 那列，不再詢問，匯入報告記一行。
- **REQ-REC-06** 決定（`POST /api/v1/{repairs|complaints}/{id}/resolve`，body `{"use": "system" | "excel"}`；沒有待決定回 409，無權限回 403）：
  - 以系統為主：清掉 `excel_pending`，`prefer` 設為 `system`。
  - 以 Excel 為主：用 Excel 那一列取代內容（8D 原值存進 `eight_d_source`），`origin` 改回 Excel，之後就是一般 Excel 紀錄；系統新增時填的內容不保留（修改紀錄保留）。維修會重算等級。
- **REQ-REC-07** 刪除：`DELETE /api/v1/repairs/{id}`（放寬為新增者本人或管理者可刪系統新增的維修，刪後重算等級）；新增 `DELETE /api/v1/complaints/{id}`（只能刪系統新增的客訴，Excel 的回 409）。
- **REQ-REC-08** 清單與明細：
  - 清單每列多 `origin`、`pending`；回應多 `sourceCounts {system, pending}`；篩選多 `source=system|pending`。
  - 列上標「系統新增」，待決定再標橘色「待決定」。清單上方有「⚠ N 筆系統新增的紀錄與 Excel 重複，待決定」（點了只看這些）與「只看系統新增（N）」切換；沒有系統新增紀錄時不顯示。
  - 明細多回傳 `record`：`origin`、`createdBy`、`createdAt`、`canDelete`、`canResolve`、`prefer`、`pending`（兩邊不同的欄位：欄位、分區 base／8d、名稱、系統值、Excel 值；只有日期的欄位只顯示日期）。
  - 明細側欄上方顯示「系統新增：誰・時間」；待決定時為橘色對照框（欄位｜系統｜Excel，只列不同的欄位），下方「以系統為主」「以 Excel 為主」（先確認）；沒有權限時改顯示「由新增者本人或管理者決定」。可刪除時下方有「刪除維修紀錄」／「刪除客訴」。
  - （v2.42 起表單改為全螢幕，見 §47）新增表單為右側側欄（`RecordCreateForm`）：KPOV 可輸入關鍵字篩選；偵測方式下拉顯示分數，旁邊即時顯示算出的 Level 並說明哪些欄位會影響等級；必填標 *；改了欄位就清掉那欄的錯誤；「儲存並填 8D」後打開這筆的明細並直接進入 8D 表單。
- **REQ-REC-09** ⚠ v2.62 已修正：Excel 匯入的時間原本把牆上時間標成 UTC，會多 8 小時；現在一律視為廠區時間再轉成 UTC（見 §66 REQ-PRD-07）。
- **REQ-REC-10** 實作紀錄（v2.38）：
  - 後端：`models.py`（`fact_repair`／`fact_complaint` 加 `origin`、`created_by`、`created_by_name`、`created_at`、`excel_pending`、`prefer`；`migrations.py` 補欄）、`services/record_create.py`（新）、`api/v1/record_routes.py`（新）、`services/eight_d_edit.py`（系統新增紀錄直接寫 8D）、`importer/excel.py`（系統新增紀錄的保留、待決定與複製）、`routes.py`（清單 `source` 篩選與 `sourceCounts`、明細 `record`、維修刪除權限）。
  - 前端：`components/RecordCreateForm.tsx`（新）、`components/RecordSource.tsx`（新）、`components/RecordDetailDrawer.tsx`、`components/EightDPanel.tsx`、`pages/ProcessPage.tsx`、`pages/ComplaintsPage.tsx`、`api/client.ts`（`recordFormOptions`、`createRecord`、`deleteComplaint`、`resolveRecord`）。
  - 驗證：`tests/test_record_create.py` 3 項（維修新增後等級改變、刪除後恢復、422／409、權限；Excel 出現同一筆時待決定、清單不重複、以系統為主後不再詢問、以 Excel 為主後內容換成 Excel 並重算；客訴新增後結案率改變、重新匯入保留、待決定與決定、刪除權限），完整 pytest 185 項通過；`tsc -b`、`vite build` 通過。
    真實 Excel（1213）：匯入少了一筆客訴的複本，在系統新增同一筆，再匯入原始 1213，匯入報告出現待決定警告（`complaintsPending`＝1）；兩種決定結果正確。
    瀏覽器 e2e（8011 暫存環境，一般使用者 op1、op2）：兩頁新增（必填檢查、即時 Level、存檔後直接進 8D 表單）、系統新增標籤與篩選、新增維修後等級歷程改變、刪除後恢復、op2 看得到待決定但不能決定或刪除、對照框只列不同欄位、以系統為主、以 Excel 為主、刪除客訴、手機版不溢出、無 console 錯誤。截圖 `docs/e2e/2026-12-20-record-create-*.png`。
    未測 PostgreSQL、真實手機與 Cloudflare。

## 44. v2.39 模塊頁、管理層角色與管理層看板（2026-12-21）

背景：主管不看線別的細數字，需要從全公司往下看的看板，並配合權限：廠管理者不能看到跨廠的資料。設計稿兩份（管理層看板、模塊頁）已和使用者確認。

- **REQ-MOD-01** 模塊頁（`/home`）：
  - 登入後一律先到模塊頁（`/`、找不到的網址、登入後預設也都到這裡）；只有一個模塊可用時直接進那個模塊的第一頁。
  - 模塊：製程線別品控力（總覽、製程風險管理、客訴案件管理、本週優先處理清單、Level 3 管理、KPOV 字典、Excel 填寫檢查）、設備參數等級庫（參數等級管理、品控力模組）、點檢控制中心（點檢看板、拍照點檢）、管理層看板、AI 風險助理（試用）、系統管理（使用者管理、匯入歷程、KPOV 總表、產線設定、風險權重設定、主管成對比較），以及「產線積木」（規劃中，全部鎖住）。
  - 卡片顯示名稱、說明、包含的頁面與一個關鍵數字（`GET /api/v1/modules/kpis`：品控力為可看各線 Level 3 項數合計；最高權限與管理層另有全公司風險佔比；拿不到就不顯示）。只能看的模塊標「只能看」。
  - 沒有權限的模塊照樣顯示，灰色加鎖頭，寫「需要『xx』權限，請洽系統管理者」，點了只顯示原因；AI 風險助理在後端未啟用的環境寫「此環境未啟用 AI 風險助理」。
- **REQ-MOD-02** 角色 × 模塊（前端 `src/modules.ts` 統一定義）：

  | 模塊 | 最高權限管理者 | 管理層 | 廠管理者 | 一般使用者 |
  |---|---|---|---|---|
  | 製程線別品控力 | ✓ | 只能看，全部廠區 | ✓ 自己的廠 | ✓ 自己的廠 |
  | 設備參數等級庫 | ✓ | 只能看 | ✓ | ✓ |
  | 點檢控制中心 | ✓ | 只能看（不列拍照點檢） | ✓ | ✓ |
  | 管理層看板 | ✓ | ✓ | 鎖住 | 鎖住 |
  | AI 風險助理 | ✓ | 鎖住 | 鎖住 | 鎖住 |
  | 系統管理 | ✓ | 鎖住 | ✓ 自己的廠（KPOV 總表除外） | 鎖住 |

  直接輸入鎖住模塊的網址會導回模塊頁並顯示原因。進入模塊後左側選單只列該模塊的頁面；點上方平台名稱回模塊頁換模塊（v2.42 拿掉「‹ 模塊頁」連結與「切換模塊」下拉）。
- **REQ-MOD-03** 管理層角色（`manager`，標籤「管理層」）：
  - 不綁廠區，可看全部廠區的資料集；不能匯入；只有最高權限管理者能建立或修改管理層帳號。`app_user` 的角色 CHECK 由 `migrations._widen_user_roles` 放寬（SQLite 重建表、PostgreSQL 換 constraint，可重複執行）。
  - **只能看由後端統一擋**：`api/deps.current_user` 對管理層的非 GET／HEAD／OPTIONS 請求一律回 403「管理層帳號只能看，不能修改」，只放行登出、改自己的密碼、上線人數心跳與離開、Excel 填寫檢查（不寫入）。
  - 前端 `canWrite` 為 false 時不顯示寫入按鈕：新增維修／客訴、8D 編輯／新增／還原、Level 3 照片上傳與刪除、拍照點檢、緊急措施編輯；刪除與「待決定」由後端的 `canDelete`／`canResolve` 控制；匯入按鈕本來就只給管理者。
- **REQ-MOD-04** AI 風險助理只開放最高權限管理者：`agent_routes` 全部改用 `require_super`，其他角色 403「需要最高權限管理者」。
> ⚠ v2.40：管理層看板（REQ-EXEC-01～04 的看板部分）已移除，由 §45 的總覽取代；上表「管理層看板」一列與模塊頁的風險佔比數字也一併拿掉。管理層角色與「只能看」的限制不變。

- **REQ-EXEC-01** 管理層看板（`/exec`，`GET /api/v1/exec/summary?path=&period=1|3|12`，只有最高權限與管理層，其他 403）：
  - `path` 空白為全公司，否則為 `廠區`、`廠區/產品廠`、`廠區/產品廠/線別`；不合格 422，沒有資料 404。資料來源為各資料集的生效批次（`WJ1-DCS-PM1` 拆成廠區／產品廠／線別）。
  - 回傳這一層的本期與上期合計、下一層各單位（全公司這一層固定列 WJ1～WJ8，沒有資料的標 `off`＝尚未導入）、近 12 個月趨勢（合計與每個下一層單位），線別這一層另回 `dataset`。
  - 期間：月／季／年，從當月（往前 3 或 12 個月）第一天到今天，依廠區時區；上期為前一個同長度期間。
- **REQ-EXEC-02** 指標算法（`services/exec_board.py`）：
  - Level 分布：期末（期間結束或現在，取較早者）每個 KPOV×設備套用到當時為止已生效的等級事件，與總覽同一套（`lifecycle.build_states`）；未來才生效的不算。
  - 風險佔比＝期末 Level 2＋3 項數 ÷ 已評等級的項數；目標 `EXEC_RISK_TARGET`＝20%（`config.py`）。
  - 新增高風險＝期間內生效、使 KPOV×設備從 Level 0／1（或未評）變成 Level 2／3 的事件數；已改善＝從 Level 2／3 降到 Level 0／1 的事件數；高風險之間的變化（L2↔L3）不算。
  - 改善率＝已改善 ÷（期初高風險＋新增高風險）。
  - 8D 完成率＝期間內預計完成且已到期的維修 8D 中，已填實際完成日的比例；逾期＝其中已過預計完成日但還沒完成的筆數（廠區當地日期）。
  - 每一層的數字為下一層的加總；線別的期末 Level 分布等於該線總覽。
- **REQ-EXEC-03** 畫面：麵包屑（全公司 › 廠區 › 產品廠 › 線別）、月／季／年；6 張指標卡（KPOV 總項數、風險佔比、Level 3 項數、本期新增高風險、已改善與改善率、8D 完成率與逾期），比上期紅色代表變差、綠色代表變好；各單位 Level 0～3 的 100% 堆疊柱（依風險佔比排序，紅色虛線為目標，點柱子換右邊趨勢、雙擊往下看）；近 12 個月風險佔比折線與新增高風險／已改善柱；可排序的排名表（風險佔比超過目標、改善率低於這一層的八成、8D 有逾期標紅；「往下看 ›」）；尚未導入的廠區列在最後。線別這一層改為 Level 0～3 小卡與「到總覽／製程風險管理／Level 3 管理」，會先把那條線設為目前資料集。看板頁不顯示資料集選單。
- **REQ-EXEC-04** 實作紀錄（v2.39）：
  - 後端：`services/auth.py`（`ROLE_MANAGER`、`ALL_PLANT_ROLES`）、`api/deps.py`（管理層寫入阻擋、`require_exec`）、`api/auth_routes.py`、`models.py`、`migrations.py`、`config.py`、`services/exec_board.py`（新）、`api/v1/exec_routes.py`（新）、`api/v1/agent_routes.py`、`main.py`。
  - 前端：`src/modules.ts`（新）、`pages/ModulesPage.tsx`（新）、`pages/ExecBoardPage.tsx`（新）、`App.tsx`、`components/AppShell.tsx`、`pages/LoginPage.tsx`、`auth/AuthContext.tsx`（`isManager`、`canWrite`）、`api/client.ts`、`pages/UsersPage.tsx`，以及隱藏寫入按鈕的 `EightDPanel`、`ProcessPage`、`ComplaintsPage`、`Level3Page`、`PhotoCheckButton`、`ArDashboardPage`。
  - 驗證：`tests/test_exec_board.py` 6 項（角色權限單元、舊資料庫角色 CHECK 放寬、管理層帳號規則、管理層 9 種寫入一律 403 且放行登出／改密碼／心跳、AI 只給最高權限、看板各層加總一致且線別等於總覽與跨門檻事件數）；`tests/test_agent.py` 改為非最高權限一律 403；完整 pytest 191 項通過。`tsc -b`、`vite build` 通過。
    真實 Excel（1213）：同一份檔案以 WJ1-DCS-PM1、WJ1-DCS-PM2、WJ2-PCS-PM1 匯入，月／季／年三種期間下全公司＝廠區加總＝線別加總，WJ3～8 標尚未導入，三條線的期末 Level 分布各自等於該線總覽（PM1：186／114／32／6）。四種角色的 API 權限與權限表一致。
    瀏覽器 e2e（8011 暫存環境，admin、mgr1、pa1、op1）64 項：四種角色的模塊鎖住狀態、鎖住卡片顯示原因、直接開鎖住網址導回模塊頁；管理層看板指標卡、堆疊柱、排名表點列換趨勢、期間切換、排序、全公司 → WJ1 → DCS → PM1 往下看、線別小卡等於總覽、麵包屑回上一層、「到製程風險管理」切換資料集；管理層看不到新增、8D 編輯、照片上傳、拍照點檢、設備庫匯入；廠管理者看不到 KPOV 總表與管理層角色選項；手機版不溢出；無 console 錯誤。截圖 `docs/e2e/2026-12-21-exec-board-*.png`。
    「只有一個模塊可用時直接進去」目前沒有角色符合（每個角色至少 3 個模塊），只在程式中處理，未實測。未測 PostgreSQL 的 constraint 置換、真實手機與 Cloudflare。

## 45. v2.40 總覽改版：四層範圍（2026-12-22）

背景：管理階層與線別人員改看同一頁，用範圍篩選切換，不另外維護管理層看板。設計稿已和使用者逐項確認。本節取代 §44 的 REQ-EXEC，以及前面各節中「總覽」頁的象限圖期初數字、柱狀圖、等級異動總覽、趨勢、Level 3 項目點檢監控與基準／現況切換。

- **REQ-OV-01** 範圍與權限：
  - 四層連動：CNE（全公司）› 廠區 › 產品廠 › 線別；換上層時下層清空。沒有資料的廠區標「尚未導入」，不能選。
  - 只有最高權限管理者與管理層看得到 CNE；廠管理者與一般使用者的廠區固定為自己的廠。後端同樣檢查：path 空白對其他角色回 403，別廠 403，沒有資料 404，格式不合 422。
  - 預設範圍：最高權限與管理層為 CNE，其他人為目前的線別；期間預設「年」（天／週／月／年＝近 1／7／30／365 天）。原本的屬性、站別篩選拿掉。
  - 範圍與期間記在網址（`/quality?scope=WJ1/DCS/PM1&window=month`），重新整理或分享都一樣；網址的範圍無效時用預設。選到線別時同步切換資料集，其他頁就是同一條線；總覽不顯示頂端的線別選單。
- **REQ-OV-02** `GET /api/v1/overview?path=&window=`（`services/overview.py`），每一層都是底下各線生效批次的加總：
  - `levels`：各 KPOV×設備 現況 Level 0～3 的項數（與 `/quadrant` 同一套），`unrated` 為算不出 Level 的項數。
  - `repairs`（製程件數，依測試時間）、`complaints`（客訴筆數，依客訴日期）：期間內的筆數，含未填設備ID、對不到站別的。
  - `bubbles`：現況 Level 2／3 的 KPOV，附小y、大Y 偵測度、風險優先分數（§33 同一套權重）、期間內製程／客訴件數與線別，依分數由高到低。
  - `checks`：Level 3 點檢，與點檢看板同一套（§18，含起算日、不生產日與沒開線排除）。異常率＝異常 ÷ 已點檢次數；漏檢率＝漏檢格數 ÷ 應點檢格數，應點檢只算已到時間的格（`check_trend` 的 `totals.due`，不含進行中與未到的時段）；分母為 0 時為 null，畫面寫「尚無點檢資料」。異常項目依點檢內容合併，取前 5 名。
- **REQ-OV-03** 廣播 `GET /api/v1/overview/broadcast?path=&window=`：合併範圍內各線的關注項目（§16 同一套，`services/broadcast.py`），範圍不只一條線時每則標出線別；各線班別不同時說明寫「當班」。原本的 `/broadcast` 保留。
- **REQ-OV-04** 畫面由上而下：
  1. 廣播。
  2. 篩選列：四層範圍與期間。
  3. 左：象限圖，每格只有 Level 名稱與現況數字，數字與刻度用 Arial；選到線別時可點，列出該 Level 的 KPOV 與等級歷程，其他層不可點。有算不出 Level 的 KPOV 時在圖下註明項數。右：製程件數、客訴筆數兩張數字卡；下方 Level 2＋3 氣泡圖，X＝小y、Y＝大Y 偵測度，泡泡寫「L3 K00026」，顏色為 Level，大小依期間內製程＋客訴件數，同分的攤開不重疊、不跨 Level 區，每頁 10 個（圖寬不到 440px 時 5 個），滑過或點擊顯示名稱、站別、設備、分數與件數。
  4. 站別風險地圖：選到線別才顯示站別卡片（底色為現況最高 Level，標籤為期間內維修／客訴次數，不可點）；其他層顯示「請在上方選到線別」。
  5. Level 3 點檢：異常率、漏檢率環圈圖與異常項目橫條。
- **REQ-OV-05** 移除：管理層看板頁與模塊卡片（`/exec` 導向 `/quality`）、`GET /api/v1/exec/summary`、`/modules/kpis` 的 `board`、`EXEC_RISK_TARGET`、`require_exec`；總覽的客訴／製程柱狀圖、站別 Level 分佈、等級異動總覽、異動趨勢、Level 3 項目點檢監控。拍照點檢改由「點檢控制中心」進入。其他頁或 AI 助理用到的既有 API 不變。
- **REQ-OV-06** 模塊頁面調整（取代 §44 REQ-MOD-01 的頁面清單）：（v2.65 起由 §69 取代）
  - 「製程線別品控力」只有 4 頁：總覽、製程風險管理、客訴案件管理、Level 3 管理。
  - 本週優先處理清單、KPOV 字典、Excel 填寫檢查移到「系統管理」，順序為：使用者管理、匯入歷程、Excel 填寫檢查、KPOV 總表（只有最高權限）、KPOV 字典、產線設定、本週優先處理清單、風險權重設定、主管成對比較。網址不變。
  - 系統管理只開放最高權限與廠管理者，所以**管理層與一般使用者不能再開這三頁**，直接輸入網址會導回模塊頁並說明原因（只擋頁面，API 權限不變）。
  - Excel 填寫檢查的說明文字改成新總覽的名稱（製程件數、客訴筆數、站別風險地圖），不再提柱狀圖與「預設看月」。
- **REQ-OV-07** 實作紀錄（v2.40）：
  - 後端：`services/overview.py`（新，取代 `exec_board.py`）、`services/broadcast.py`（新，由 `routes.py` 抽出）、`api/v1/overview_routes.py`（新，取代 `exec_routes.py`）、`services/check_trend.py`（`totals.due`）、`api/deps.py`、`config.py`、`main.py`、`importer/precheck.py`（說明文字）。
  - 前端：`pages/QualityPage.tsx`（重寫）、`components/ScopeFilter.tsx`、`RiskBubbleChart.tsx`、`CheckRates.tsx`（新）、`QuadrantChart.tsx`、`StationRiskMap.tsx`、`BroadcastBar.tsx`、`modules.ts`、`App.tsx`、`pages/ModulesPage.tsx`、`api/client.ts`；刪除 `ExecBoardPage`、`StationLevelChart`、`TrendChart`、`CheckMonitorTable`、`DeviationPanel`、`LevelBubbleChart`、`Level3PendingList`、`LevelCountBar`。
  - 驗證：`tests/test_overview.py`（由 `test_exec_board.py` 改寫，8 項：四種角色 × 各層權限、四種期間下 CNE＝廠區＝線別加總、線別等於象限圖與站別風險地圖、氣泡數＝Level 2＋3、點檢數字等於點檢看板、沒有點檢資料不除以 0）；完整 pytest 193 項通過；`tsc -b`、`vite build` 通過。
    真實 Excel（1213）匯入為 WJ1-DCS-PM1、WJ1-DCS-PM2、WJ2-PCS-PM1：PM1 為 186／114／32／6，近一年製程 30 件（報表 32 列，2 列早於一年）、客訴 1 筆；三條線時 CNE 約 0.2 秒回應。點檢資料為測試時加入的假資料。
    瀏覽器 e2e（8011 暫存環境，四種角色）：範圍與期間篩選、網址還原、無效範圍、切頁沿用線別、氣泡全部 19 頁不超出不跨區、KPOV 明細與等級歷程、匯入後切到該線、`/exec` 導向；四種角色的品控力 4 頁選單、系統管理選單，以及移走的三頁可開或導回；1440／1366／1100／700／375 寬不溢出、無 console 錯誤。截圖 `docs/e2e/2026-12-22-overview-*.png`。
    未測真實手機、PostgreSQL、Cloudflare，以及線數很多時的 CNE 載入時間。

## 46. v2.41 模塊頁改版（2026-12-22）

- **REQ-HOME-01** 版面：深藍漸層橫幅，右側為程式畫的產線線條圖（SVG，內網離線可用；寬度不到 768px 不顯示）。卡片只留圖示、28px 標題與一個關鍵數字，英文名稱、說明與頁面清單拿掉（說明改為滑鼠停留時顯示）。鎖住與規劃中的卡片不放數字。模塊順序：製程線別品控力、設備參數等級庫、點檢控制中心、系統管理、AI 風險助理、產線積木。平台名稱放大（模塊頁 26px、側邊選單 20px），點了回模塊頁。
- **REQ-HOME-02** 數字來源 `GET /api/v1/modules/kpis`（`services/home.py`），只算登入者看得到的廠區；載入失敗時顯示訊息，仍可進入各模塊：
  - 製程線別品控力＝現況 Level 3 項數，與總覽同一套（逐列計數，同編號同設備不合併）。
  - 設備參數等級庫＝4、5 級設備台數（一台取最高等級）；看得到的廠區都沒匯入盤查表時寫「尚未匯入」。
  - 高風險項目管理中心（原點檢控制中心）＝高風險項目數（v2.51，§56）；系統管理不顯示數字（v2.50 拿掉最近匯入日期）。
- **REQ-HOME-03**（v2.43 拿掉，見 §48）今日需要關注：每項列總數與件數最多的 3 條線，其餘寫「還有 N 條」；點線別會切到該線並開啟對應頁面。
  - 新增 Level 3：現在是 Level 3、30 天前不是；開 Level 3 管理（該頁列出全部 Level 3，不另外篩選）。
  - 點檢異常：本班異常次數，與廣播同一套；開點檢看板並篩「異常」（該頁列出所有日期的異常，不只本班）。
  - 漏點檢：本班已過時段沒點檢的次數，與廣播同一套；開拍照點檢，管理層只能看，改開點檢看板。
  - 8D 逾期：製程維修的 8D 超過預計完成日且還沒有實際完成日；開製程風險管理並篩「逾期且未完成」（新的完成期限選項 `due=overdue_open`，客訴案件管理也可用）。已完成但晚於預計的不算，所以和「全部逾期」不同。客訴的 8D 不列入。
- **REQ-HOME-04**（v2.43 拿掉，見 §48）各線資料更新時間：各線目前生效資料的 Excel 匯入日期（廠區日期），最久沒更新的在前，超過 30 天標紅。
- **REQ-HOME-05** 實作紀錄（v2.41）：
  - 後端：`services/home.py`（新）、`services/due.py`、`api/v1/overview_routes.py`。前端：`pages/ModulesPage.tsx`、`components/HomePanels.tsx`、`LineArt.tsx`（新）、`DueTracking.tsx`、`pages/ProcessPage.tsx`、`ArDashboardPage.tsx`、`api/client.ts`。
  - 驗證：`tests/test_overview.py`、`tests/test_equip_library.py` 通過；瀏覽器 e2e（四種角色）數字與總覽、清單一致，點擊後線別與篩選正確，1378／1024／768／375 寬不溢出、無 console 錯誤；3 條線約 0.4 秒回應。截圖 `docs/e2e/2026-12-22-home.png`。完整 pytest 196 項通過；`tsc -b`、`vite build` 通過。未測線數很多時的載入時間。

## 47. v2.42 新增紀錄與編輯 8D 改全螢幕、對策照片（2026-12-22）

- **REQ-RF-01** 新增維修、新增客訴都改為全螢幕表單（取代 §43 REQ-REC-08 的右側側欄），由上而下：基本資料、原因分析、短期對策（緊急措施）、長期對策（改善措施與改善生效日期）、製程分析（客訴為客訴分析）--品質管控力現狀盤查、改善對策、改善後--品質管控力盤查。後三段為表格，分組表頭與報表相同；畫面較窄時只有表格左右捲動。
- **REQ-RF-02** 偵測方式為「分數-名稱」下拉（偵測方式字典），偵測度與品質管控力自動帶出，不能手填。維修的現狀盤查同時當作「失效後」、改善後盤查當作「改善後」的偵測方式計算等級（§43 REQ-REC-03），不再另外選一次；選了改善後但沒填改善生效日期時提示。防呆防錯存 V／X（顯示有／無），監控方式為智能／人工／無，與 Excel 下拉相同。
- **REQ-RF-03** 選了 KPOV 後自動帶出製程單元與產品 KPOV，可改。沒有動過 8D 欄位時不送 8D。
- **REQ-RF-04** 一次儲存：`POST /api/v1/repairs`、`/complaints` 可帶 `eightD`（整張 8D 表單），任一邊不合格整筆不存，錯誤一起回（8D 欄位加 `eightD.` 前綴），畫面捲到第一個標紅的欄位。存檔後回清單並提示。填到一半按 Esc、關閉或取消會先詢問。
- **REQ-RF-05** 編輯 8D：明細側欄（維修、客訴）按「編輯 8D」打開同樣的全螢幕表格（取代 §42 側欄內的表單）。
  - 有改的欄位標黃，沒改不能儲存。基本資料與短期、長期對策的文字只能看（REQ-REC-01），照片可加可刪。（維修的短期、長期對策文字 v2.66 起由 §70 REQ-BLK-07 取代：可以修改）
  - Excel 自由填寫、不在字典裡的偵測方式（和防呆防錯、監控方式、判定的舊值）保留成下拉選項，不會被清掉；這時偵測度可自己選 1～10。改選字典的方式就自動帶分數，選回原值則恢復原分數。
  - Esc 只關最上面一層（大圖 → 編輯畫面 → 明細側欄）。
- **REQ-RF-07** 對策照片：
  - 維修與客訴的短期、長期對策各最多 6 張，jpg／png／webp、每張 10 MB 以內，前端先縮到長邊 1600px。新增時先預覽，紀錄存檔後才上傳，有失敗時提示到「編輯 8D」補傳；編輯時選了就上傳。明細側欄的緊急措施、長期措施下方顯示縮圖，可放大。
  - `POST /api/v1/{repairs|complaints}/{id}/photos`（`slot`＝`short`／`long`、`file`）回 201；超過張數 409、不是圖片 422。`DELETE …/photos/{photoId}` 回 204。明細多回傳 `photos`。有該廠權限的登入者都能上傳與刪除，管理層只能看；照片檔只給有該廠權限的人讀取。
  - 存在 `measure_photo`，以（資料集、種類、`record_key`）認紀錄，重新匯入 Excel 不會掉；檔案沿用 §13 的儲存層（本機或 R2）。刪除紀錄時照片一併刪除。
- **REQ-RF-06** 實作紀錄（v2.42）：
  - 後端：`models.py`（`measure_photo` 新表，啟動時自動建立）、`services/measure_photos.py`（新）、`api/v1/measure_photo_routes.py`（新）、`services/photos.py`（`drop_photo`）、`api/v1/record_routes.py`、`routes.py`、`services/eight_d_edit.py`（`write_system`）、`main.py`（讀圖權限）。
  - 前端：`components/FullScreenForm.tsx`、`EightDTables.tsx`、`EightDEditScreen.tsx`、`MeasurePhotos.tsx`（新）、`RecordCreateForm.tsx`（重寫）、`EightDForm.tsx`（只留欄位定義與換算）、`EightDPanel.tsx`、`RecordDetailDrawer.tsx`、`Photo.tsx`、`pages/ProcessPage.tsx`、`ComplaintsPage.tsx`。
  - 驗證：`test_record_create`、`test_measure_photos`、`test_level3`、`test_eight_d_edit` 共 17 項通過；瀏覽器 e2e（一般使用者）新增、照片、編輯 Excel 紀錄與客訴、Esc 層次、1600／1100／375 寬不溢出、無 console 錯誤。截圖 `docs/e2e/2026-12-22-record-form-*.png`。未測 PostgreSQL、R2 與真實手機。

## 48. v2.43 模塊頁頁首改 Delta 樣式（2026-12-23）

- **REQ-HD-01** 模塊頁頁首為藍底橫列：白色 Delta logo｜品質風險智控平台（點了回模塊頁）、地區、右側使用者選單。寬度不到 1280px 時地區換到第二列。側邊選單與登入頁的平台名稱不變。
- **REQ-HD-02** 地區列出華東、華南、華西、台灣、泰國、SK、印度、美國。目前只有華東可用並固定選取，其他反灰、不能點，滑鼠停留顯示「尚未開放」。地區只是顯示，不影響資料範圍。
- **REQ-HD-03** 拿掉「今日需要關注」與「各線資料更新時間」，6 張模塊卡片不變；深色橫幅加高到包住第一排卡片，交界在兩排卡片中間。`GET /api/v1/modules/kpis` 不再回傳 `attention`、`updates`、`staleDays`。完成期限篩選「逾期且未完成」（`due=overdue_open`）保留。
- **REQ-HD-05** 側邊選單：文字改深藍粗體（頁面名稱 16px、模塊名稱 18px），每個項目加淺藍邊框，目前頁面為藍底、深藍邊框；手機抽屜相同。
- **REQ-HD-06** 模塊圖示重畫：製程線別品控力＝產線＋品質盾牌、設備參數等級庫＝機械手臂＋等級長條、點檢控制中心＝點檢表、系統管理＝齒輪、AI 風險助理＝機器人、產線積木＝堆疊積木。
- **REQ-HD-04** 實作紀錄（v2.43）：
  - 前端：`components/ModuleHeader.tsx`（新）、`AppShell.tsx`、`modules.ts`、`SessionControls.tsx`、`pages/ModulesPage.tsx`、`api/client.ts`、`assets/delta-logo-white.png`（取自公司簡報，224×69）；刪除 `components/HomePanels.tsx`。後端：`services/home.py`、`services/due.py`（註解）、`api/v1/overview_routes.py`（註解）。
  - 驗證：`test_overview`、`test_equip_library` 共 15 項通過；`tsc -b`、`vite build` 通過；瀏覽器 e2e（四種角色）頁首、地區狀態、模塊進出正確，1537／1280／1100／768／375 寬不溢出、無 console 錯誤。截圖 `docs/e2e/2026-12-23-home.png`。未跑完整 pytest。

## 49. v2.44 總覽：製程件數與氣泡圖只看惡化中＋Level 3（2026-12-23）

（氣泡圖的項目、排序、泡泡文字與配色 v2.67 起由 §71 取代）

- **REQ-FOC-01** 範圍：現況 Level 3，或惡化中（現況 Level 比基準嚴重，§2.6，含 0→1、1→2）的 KPOV×設備；同時符合只算一次。沒有惡化的 Level 2 不列入。`bubbles` 改回傳這份清單並加 `levelBaseline`；`risk.collect_items(focus=True)`，本週優先處理清單的範圍不變。
- **REQ-FOC-02**（⚠ v2.63：製程件數改為維修總筆數，見 §67）「製程件數」＝這份清單的項數，與氣泡圖的「共 N 項」一定相同。它是現況，不隨期間改變。API 的 `repairs`（期間內維修筆數）保留，畫面不顯示。製程件數、客訴筆數兩張卡片內容置中、白字，底色分別為品牌藍 `#0076C8` 與深藍 `#0A4F86`，數字下方不放說明小字。
- **REQ-FOC-03** 泡泡寫「Level 3」＋KPOV 中文名稱（最多兩行，放不下以 … 結尾），惡化中的加紅色 ↑；滑過或點擊時，下方說明欄只寫 Level、中文名稱、KPOV 編號、線別、站別與設備（惡化中另寫 Level 前→後），不寫風險分數、偵測度與件數；標題下不放說明小字。拿掉底色。清單內沒有偵測度 5 以下的項目時，該軸只畫 6～10。大小仍依期間內製程＋客訴件數，每頁 10 個（窄螢幕 5 個）。
- **REQ-FOC-05** Level 3 點檢：異常率、漏檢率的標題、環圈與說明置中；異常項目前 5 名改為柏拉圖（取代 §45 的橫條）：長條為異常次數由高到低，折線為累計佔**全部**異常次數的百分比（超過 5 種時第 5 名的累計不到 100%），左軸頂端等於全部異常次數，與右軸 100% 對齊。
- **REQ-FOC-04** 驗證：`test_overview` 11 項、風險與 AI 助理相關測試 21 項通過；`tsc -b`、`vite build` 通過；瀏覽器 e2e（8011 暫存環境）CNE 全部分頁與 PM1，1440／1100／375 寬，泡泡不重疊、文字不超出泡泡、數字卡等於氣泡總數。1213 版資料目前沒有惡化中的項目，↑ 與 Level 1／2 的畫面以改寫回傳資料確認。未跑完整 pytest。

## 50. v2.45 製程風險管理、客訴案件管理：三個圓餅與一列篩選（2026-12-23）

- **REQ-PIE-01** 頁面上方並排三個圓餅，圖例附筆數，不放說明小字（定義在滑過標題時顯示）：
  1. **完成率**（客訴為**結案率**）：已完成／未完成，中央為百分比。定義不變（§17 REQ-DUE-05）。
  2. **逾期**：未到期＋三組逾期，中央為逾期總數。定義不變（§17）。
  3. **KPOV 分布**：依 KPOV 中文名稱合併同名編號（同一編號只用一個名稱，部分設備對不到名稱時也算在一起），取前 5 種，其餘合併為「其他 N 種」，中央為總筆數。沒有 KPOV 的列為「未填 KPOV」。
- **REQ-PIE-02** 點逾期或 KPOV 分布的一塊（或圖例）即篩選下方清單，再點一次取消。逾期圓餅不受完成期限篩選影響；KPOV 分布不受 KPOV 與完成期限篩選影響；其他篩選三個圓餅都跟著變。
- **REQ-PIE-03** 篩選列為一列：機種（客訴為客戶）、站別、KPOV、完成期限。測試時間（日期）與改善時間從畫面拿掉，API 參數保留。寬度不到 1024px 時換行。
- **REQ-PIE-04** API：`GET /repairs`、`/complaints` 多回傳 `kpovStats: [{name, count, nos}]`，依筆數多到少。
- **REQ-PIE-05** 驗證：`test_due`、`test_ar`、`test_eight_d_edit`、`test_overview` 共 34 項通過；`tsc -b`、`vite build` 通過；瀏覽器 e2e（8011 暫存環境，1213 版資料）兩頁在 1600／1280／1100／375 寬不溢出，點 KPOV 與逾期後清單筆數等於圓餅、再點一次與「清除篩選」會還原，無 console 錯誤。截圖含序號與人名，未放進 `docs/e2e`。未跑完整 pytest。

---

## 51. 總覽 CNE 層：各廠彙總（v2.46）

總覽選 CNE（全公司）時整頁改為 WJ1～WJ8 的彙總；選到廠區、產品廠、線別時維持 §45～§49 的畫面。只有管理層與最高權限管理者看得到。

| 編號 | 需求 |
|---|---|
| REQ-CNE-01 | `GET /api/v1/overview/plants?window=day\|week\|month\|year` 固定回傳 WJ1～WJ8 八列；沒有資料的廠全部為 0，系統沒有任何資料時也回 0（不是 404）。管理層與最高權限管理者以外回 403 |
| REQ-CNE-02 | 算法與既有頁面相同：等級、製程件數（Level 3＋惡化中）、客訴、點檢等於該廠總覽；8D 完成率與逾期等於製程風險管理（全部維修，不隨期間改變）；每月趨勢為近 12 個日曆月（廠區當地日期）；KPOV 為期間內維修筆數，同名合併 |
| REQ-CNE-03 | 數字卡：製程件數、客訴筆數、高風險佔比（Level 2＋3 ÷ 已評等項目）、8D 完成率、點檢異常率、漏檢率。CNE 的比率由各廠分子、分母加總後計算，不是各廠比率平均；分母為 0 顯示 0% |
| REQ-CNE-04 | 圖表：製程件數排名、品控力等級分布（佔比／件數）、客訴筆數、8D 完成率（低的在前）、Level 3 點檢、每月趨勢（維修／客訴）、跨廠共通 KPOV 前 5 名。排名圖中沒有資料的廠排最後。滑過或以鍵盤移到圖形顯示明細 |
| REQ-CNE-05 | 點廠別（圖或廠別按鈕）時，數字卡、每月趨勢與 KPOV 換成該廠，其他廠變淡；可「進入該廠總覽」或「看全部」。沒有資料的廠不能進入 |
| REQ-CNE-06 | 據點地圖可拖拉、滾輪縮放（先點過地圖或按住 Ctrl）、兩指縮放，另有放大、縮小、原位按鈕。海岸線為示意，不標國界 |
| REQ-CNE-07 | 地區目前只開放華東，其他地區顯示但不能選；WJ1～WJ8 都算華東。其他地區上線時再加「廠區屬於哪個地區」的設定 |

---

## 52. 拍照點檢 API 對外呼叫（v2.47）

`POST /api/v1/check-inspections`，`multipart/form-data`：

| 欄位 | 必填 | 說明 |
|---|---|---|
| `equipment_code` | 是 | 設備代碼，須與點檢項目相同 |
| `equipment_name` | 否 | 設備名稱；去頭尾空白後留存，空白視為沒填；不參與比對 |
| `kpov_no` | 否 | KPOV 編號；點檢項目有 KPOV 編號時必須帶，否則 404 |
| `check_content` | 是 | 點檢內容，須與點檢項目文字相同 |
| `status` | 否 | `ok`（預設）／`warn` |
| `note` | 否 | 異常說明 |
| `file` | 是 | 點檢照片 |

- **REQ-CAPI-01** 欄位名稱以 Swagger 的 snake_case 為準；舊的 camelCase（`equipmentCode` 等）照收，兩者都有時以 snake_case 為準。
- **REQ-CAPI-02** 認證不變：先 `POST /api/v1/auth/login` 取得 cookie（12 小時有效），再帶 cookie 呼叫；以 header `X-QCM-Dataset: WJ1-DCS-PM1` 指定線別，沒帶時用該帳號看得到的第一條線。
- **REQ-CAPI-03** 回應 201；未登入 401、沒有該廠權限或管理層帳號 403、找不到點檢項目 404、欄位或照片格式不符 422。
- **REQ-CAPI-04** 設備名稱存在 `check_photo_inspection.equipment_name`，由 `GET /check-inspections` 的 `equipmentName` 回傳；既有資料庫啟動時自動補欄位，舊紀錄為空。點檢看板與匯出 Excel 不顯示。

---

## 53. 新增維修紀錄頁調整（v2.48）

取代 §43、§47 中維修表單的短期／長期對策、KPOV 位置與改善生效日期；客訴表單維持短期、長期對策，KPOV 同樣移到原因分析。（短期、長期對策 v2.66 起由 §70 REQ-BLK-06 取代：維修表單放回這兩段）

- **REQ-RF-01** 基本資料欄位：序號*、測試時間*、機種、工單、線別、組別、站別、維修人員、修復時間、不良代碼、產品不良代碼、維修零件位置、責任分類、不良描述、產品不良描述、不良原因、維修備註，加照片。沒有「處理對策」。
- **REQ-RF-02** 維修與客訴的 KPOV × 設備都在原因分析內，預設收合，點了才展開並可輸入關鍵字；選取、按 Esc 或點外面收合（Esc 不會關掉表單）。維修選了站別只列該站的 KPOV；選 KPOV 會帶出站別；存檔的站別一律是該 KPOV 的站別。
- **REQ-RF-03** 修復時間不能早於測試時間，也不能是未來。
- **REQ-RF-04** 改善對策：一個對策內容對應一位責任人，可新增、刪除多組；只填一邊不能存檔，整組空白的略過；預計、實際完成時間整筆共用。一組時存原文，兩組以上時兩欄各以「1. 」「2. 」編號存放。既有內容兩欄編號對不起來時當成一組原文，不改動。8D 編輯畫面與客訴表單相同。
- **REQ-RF-05** 照片位置新增 `basic`（基本資料，畫面只在維修提供）、`action`（改善對策），張數限制與 §47 相同；既有資料庫啟動時自動升級。
- **REQ-RF-06** 改善後 Y、y 偵測方式都選時，改善生效時間取改善對策的實際完成時間；沒填則等級停在改善前的 Level，畫面會提示。
- **REQ-RF-07** Excel 匯入的維修在明細與編輯畫面仍顯示短期、長期對策；系統新增的維修只在已有內容時顯示。（系統新增的維修 v2.66 起由 §70 REQ-BLK-06 取代：一律顯示）
- **REQ-RF-08** 修護報表若有「不良代碼」「產品不良代碼」欄會匯入；1213 版沒有這兩欄。
- **REQ-RF-09** 同日配色調整：總覽氣泡圖的泡泡與圖例邊框改為淺綠色（取代各 Level 的邊框色）；模塊頁鎖住與規劃中的卡片改為淡藍底。（泡泡邊框 v2.67 起由 §71 REQ-BUB-03 取代）

---

## 54. 原因分析風險欄位與 Level 3 高風險項目管理（v2.49）

- **REQ-RK-01** 維修與客訴的原因分析在流出原因之後加：風險排查、風險判定、風險區間、產品數量、風險評估、處理方式、完成時間，全部選填。新增表單、8D 編輯與明細都有。
- **REQ-RK-02** 產品數量為 0 以上的整數；完成時間要是有效日期。這個完成時間只作紀錄，不影響 Level、8D 完成率、結案率與逾期（仍看改善對策的實際完成時間）。
- **REQ-RK-03** 這些欄位 Excel 沒有，匯入不會讀；Excel 紀錄在系統上填的內容，重新匯入後照樣套回，並標「系統修改」。既有資料庫啟動時自動補欄位。
- **REQ-RK-04** 選單「Level 3 高風險項目管理」下有兩個子分頁：`/level3`（Level 3 管理）、`/level3/dashboard`（高風險點檢看板）。原「點檢看板」改名「高風險點檢看板」，點檢控制中心的入口 `/ar/dashboard` 保留，兩邊是同一頁、同一份資料。

---

## 55. 高風險點檢看板四張圖（v2.50）

- **REQ-HC-01** 看板上方改為四張圖，寬螢幕兩欄、窄螢幕一欄：
  - 上排：**高風險點檢異常趨勢**（每日異常次數折線）、**高風險異常項目分布**（圓餅）。
  - 下排：**高風險漏點檢趨勢**（每日漏點檢數折線）、**高風險漏點檢項目分布**（圓餅）。
- **REQ-HC-02** 四張圖共用期間（近 7／14／30 天）與「不含星期日」；兩張趨勢圖的縱軸各自縮放。異常與漏點檢的計算規則沿用 §18.1。
- **REQ-HC-03** 漏點檢項目分布以點檢項目為單位，依漏點檢次數由多到少，最多 6 塊，超過的合併為「其他 N 項」；各項加總等於期間內漏點檢數。下方顯示應點檢次數、漏點檢次數與漏檢率。沒有漏點檢時顯示文字。
- **REQ-HC-04** `/check-inspections/trend` 回應加 `missedItems`（station、equipmentCode、kpovNo、checkContent、missed、due），其他欄位不變。
- **REQ-HC-05** 顏色：異常為暖色系，漏點檢為冷色系。

---

## 56. 側邊選單、模塊名稱與設備參數顏色（v2.51）

- **REQ-SN-01** 側邊選單：每個項目為藍底白字方塊加圖示，目前頁面為深藍底；不顯示英文小字。有子分頁的項目，下方以黃點與箭頭線連到各子分頁。頁面與權限不變。
- **REQ-SN-02** 模塊改名：設備參數等級管理 → **設備風險管理**；點檢控制中心 → **高風險項目管理中心**。（v2.65 起由 §69 取代）
- **REQ-SN-03** 高風險項目管理中心卡片改顯示「高風險項目數」＝看得到的各線現況 Level 3 項數，和總覽的「高風險項目數」同一個數字（v2.52）（`/modules/kpis` 的 `checkMissed` 拿掉）。（v2.65 起由 §69 取代）
- **REQ-SN-04** 高風險點檢看板拿掉「設備參數管理等級（KPIV）」區塊。`/kpiv-params` API、Level 3 管理頁的設備參數等級與設備風險管理頁不變。
- **REQ-SN-05** 設備參數 5 級的標籤與卡片顏色和 4 級相同，以文字區分。

---

## 57. 總覽全公司層：指標帶出各廠、8 廠折線圖（v2.52）

- **REQ-DB-01** 篩選最上層名稱 CNE 改為 **Delta**。平台名稱「CNE 品質風險智控平台」不變。
- **REQ-DB-02** 數字卡依序為下表，固定顯示全公司，不因選廠區改變。高風險＝現況 Level 3；比率由各廠分子、分母加總後計算，分母為 0 顯示 0%。

  | 卡片 | 算法 |
  |---|---|
  | 高風險項目數 | 現況 Level 3 項數 |
  | 高風險佔比 | Level 3 ÷ 已評等項目（v2.46 為 Level 2＋3） |
  | 等級惡化數 | 現況比基準嚴重的項數，含已到 Level 3 的 |
  | 高風險項目異常率 | 異常 ÷ 已點檢次數（期間內） |
  | 高風險項目漏點率 | 漏點檢 ÷ 應點檢次數（期間內） |
  | 異常改善結案率 | 維修 8D 有實際完成 ÷ 全部維修（不隨期間改變） |

- **REQ-DB-03** 操作順序：點卡片 → 右側列出 WJ1～WJ8 的該項指標 → 點廠區在原地展開分子、分母與各線明細，可「進入該廠總覽」；再點一次收合。換卡片時保留已選的廠區。地圖下方的 WJ1～WJ8 方框拿掉。
- **REQ-DB-04** （v2.69 起另有各廠等級惡化趨勢，見 §73）各廠趨勢：X 軸為時間，WJ1～WJ8 各一條折線，可切換維修件數／客訴筆數。時間軸跟著期間：年＝近 12 個日曆月，月＝近 30 天，週與天＝近 7 天。
- **REQ-DB-05** （v2.69 起另有惡化的 KPOV 前 5 名，見 §73）KPOV 前 5 名跟著趨勢圖的維修／客訴與時間範圍；點廠區（圖例、折線或其他圖）換成該廠，「看全部」回到跨廠合計。
- **REQ-DB-06** `GET /api/v1/overview/plants`：`months` 改為 `buckets`；各廠新增 `worsened`、`byLine`、`repairs`、`complaintRecords`（各含 `trend`、`kpovs`），拿掉 `level3`、`escalated`、`repairsByMonth`、`complaintsByMonth`、`kpovs`。

---

## 58. 總覽放回 Level 3 項目點檢監控（v2.53）

- **REQ-CM-01** 位置在總覽「Level 3 點檢」下方，同寬度的一張卡片。要選到線別才有資料，廠區、產品廠層顯示提示；Delta 層不放。
- **REQ-CM-02** 欄位：站別、KPOV、KPIV(x) 點檢內容（含管控等級）、點檢頻率、執行狀況（本班每個時段一格、完成率、上次點檢日期時間與照片）。排序：有異常 → 有漏檢 → 完成率低。表格超過高度時在卡片內捲動，標題列固定。
- **REQ-CM-03** 資料來自 `GET /api/v1/check-monitor`，每分鐘更新；可直接「拍照」「異常」上傳點檢，上傳後上方的異常率、漏檢率一起更新。管理層只能看，不顯示這兩個按鈕。

---

## 59. 選單調整（v2.54）

- **REQ-MN-01** 「本週優先處理清單」（`/risk`）移到「全製程品質風險管理」，在「客訴案件管理」下方；該模塊的使用者（含管理層、一般使用者）都看得到。取代 §45 移到系統管理的規定。（v2.65 起由 §69 取代）
- **REQ-MN-02** 「Excel 填寫檢查」改名 **匯入自查**（選單、頁面標題、匯入視窗的連結、下載的檢查結果檔名）；網址與檢查內容不變。
- **REQ-MN-03** 系統管理選單順序：KPOV 字典、匯入自查、匯入歷程、產線設定、風險權重設定、主管成對比較、使用者管理、KPOV 總表（只有最高權限）。（v2.65 起由 §69 取代）

---

## 60. 據點地圖發亮效果（v2.55）

- **REQ-MAP-01** 開放據點（目前為華東）的圓點不顯示數字，大小固定；外圍有光暈與向外擴散的光圈。件數保留在滑鼠提示。
- **REQ-MAP-02** 系統開啟「減少動態效果」時不顯示擴散光圈，只保留光暈的明暗變化。

---

## 61. 匯入歷程表格精簡（v2.56）

- **REQ-IMH-05** 表格欄位：匯入時間、檔名、廠／線別、匯入者、狀態、KPOV、維修紀錄、客訴、明細。告警事件、點檢項目、等級異動事件與警告不列在表格；點「明細」展開後列出該次匯入的全部筆數、等級異動統計與警告內容。

---

## 62. 新增維修紀錄的判定公式（v2.57）

依「全製程品質風險管理程序表單1228」的 01020-0022-02-B。只用在系統新增的維修紀錄（新增表單，以及之後編輯同一筆的 8D）；Excel 匯入的維修與客訴維持原本做法。（⚠ v2.64：Excel 匯入的維修也改為自動判定，REQ-RULE-05、07 有修改，見 §68）

- **REQ-RULE-01** x 管控等級（防呆防錯＋監控方式）：有＋智能 A、有＋人工 B、有＋無 C、無＋智能 D、無＋人工 E、無＋無 F。改善前、改善後各算一次。
- **REQ-RULE-02** 管理解判定：改善前為 Level 3 且 x 為 E 或 F → 選填；其他 → 必填。
- **REQ-RULE-03** 對策項目有效性判定：選填時，五個技術解欄位任一有填 → OK；必填時，管理對策有填 → OK；否則 NG。
- **REQ-RULE-04** 改善判定：改善後為 Level 3 且 x 為 C、E 或 F → NG；其他 → OK。
- **REQ-RULE-05** 公式需要的欄位沒填齊時留空白。四種判定不能手填，後端存檔時重算，不採用送來的值。
- **REQ-RULE-06** 判定不擋存檔；還缺的對策欄位以紅色虛線框標示。
- **REQ-RULE-07** 編輯已存在的紀錄時，相關欄位沒改就沿用原值。

---

## 63. 維修紀錄與客訴下載 Excel（v2.58）

- **REQ-EXP-01** 製程風險管理、客訴案件管理右上角有「下載 Excel」；看得到清單的人都能下載，清單沒有資料時不顯示。
- **REQ-EXP-02** 內容為目前篩選結果的全部筆數（不只當頁），順序同清單。一列一筆，兩層表頭：基本資料、緊急與長期措施、現狀盤查、原因分析、改善對策、改善後盤查。
- **REQ-EXP-03** 不含等級歷程，也不含由歷程算出的「Level 基準→現況」。8D 表單的「品質管控力」是填寫內容，照樣列出。不含照片。
- **REQ-EXP-04** 測試時間、修復時間換成廠區時間；使用者填的「=」開頭文字一律當文字，不變成公式。
- **REQ-EXP-05** 端點：`GET /repairs/export`、`GET /complaints/export`，篩選參數同清單；沒有符合的紀錄回 404。

---

## 64. 總覽放回站別 Level 分佈（v2.59）

取代 §45 REQ-OV-05 中移除「站別 Level 分佈」的部分；客訴、製程柱狀圖維持移除。

- **REQ-SLB-01** 位置在象限圖／氣泡圖與站別風險地圖之間，整列寬。每站一根柱子，由下而上疊 Level 0～3 的 KPOV 個數，顏色同象限圖，滑過顯示各 Level 個數。
- **REQ-SLB-02** 可切換「基準／現況」，預設現況；現況各站加總等於象限圖，不受期間影響。
- **REQ-SLB-03** 選到線別才顯示，其他層顯示提示。站別與順序和站別風險地圖共用同一份資料（`GET /station-levels/kpov`，只抓一次）。

---

## 65. 設備參數點檢（v2.61）

起因：1228 版數據庫的「高風險項點檢」新增三列設備參數（刮刀路徑、塗覆速度、出膠路徑），沒有 KPOV 編號，匯入時被略過且沒有提示。

- **REQ-CPI-01** 有點檢內容，且有 KPOV 編號、站別或設備ID 任一項，就收為點檢項目。沒有設備ID 時以站別對應。
- **REQ-CPI-02** 沒有 KPOV 編號的列視為設備參數點檢：監控、拍照點檢、漏檢與點檢看板和其他項目相同，但不連到 KPOV 的 Level；匯入結果列出這些列號。
- **REQ-CPI-03** 管控等級可填 A～F 或 1級～5級，標籤依等級上色。

---

## 66. 上線前測試與修正（v2.62）

- **REQ-PRD-01** 同一條線的寫入（新增／刪除／結案、8D、計數匯入、Excel 匯入）排隊執行，取得順序後重新讀取生效批次；等太久回 503 與中文訊息。鎖在程序記憶體內，**後端只能跑一個 worker**，多開前要改成資料庫層級的鎖。
- **REQ-PRD-02** 後端同時處理的請求數有上限，其餘排隊，不占資料庫連線（`db.py`）。
- **REQ-PRD-03** 連按儲存只留一筆。沒有編號與序號的客訴，只有在前一筆還沒存完時送出相同內容才擋。
- **REQ-PRD-04** 帳號重複回 409；讀不了的 Excel、極端日期、過大的 id 回 422；資料庫暫時無法使用回 503。未預期的例外仍回 500 並寫入記錄。
- **REQ-PRD-05** 載入失敗要顯示錯誤與「重試」，不可顯示成 0、空清單或上一次篩選的資料；較慢回來的舊結果不可覆蓋新的。
- **REQ-PRD-06** 只有 401／403 才清除登入狀態；伺服器錯誤或斷線保留登入。
- **REQ-PRD-07** Excel 的時間視為廠區時間（`QCM_SITE_UTC_OFFSET`）轉成 UTC 儲存，篩選、趨勢與匯出以廠區日期為準。只有日期的值存成當天 00:00 UTC，畫面只顯示日期；真正的 08:00 加 1 微秒區別（`services/site_time.py`）。Excel 的 00:00 分不出是半夜還是只填日期，視為只有日期。
- **REQ-PRD-08** 同一天只有日期的 PCN／ECN 排在當天維修之前；只有日期的改善不會早於它的維修。
- **REQ-PRD-09** 舊資料庫不轉換：v2.62 之前匯入的時間仍多 8 小時，要清空後重新匯入。
- **REQ-PRD-10** 後端的 keep-alive 為 3600 秒（`docker-entrypoint.sh`），要比前面的代理久。uvicorn 預設 5 秒會先關連線，Cloudflare 重用到剛關閉的連線就回 500「Container suddenly disconnected」。

測試：後端 `backend/tests`（`test_concurrency`、`test_plant_isolation`、`test_excel_time`）；多人模擬 `backend/tests/prodsim`；前端 `frontend/tests`（`node --test`）；瀏覽器 `frontend/e2e/run.mjs`；兩者都可以對 `qcm-v3` 測試環境執行（見 `frontend/e2e/README.md`）。

已知未修：同時上傳照片可能超過張數上限；連按 AI 助理會重複執行；客訴改善在到期當天 08:00 就顯示逾期。

---

## 67. 總覽「製程件數」改為維修總筆數（v2.63）

- **REQ-PCN-01** 廠區、產品廠、線別總覽的「製程件數」＝範圍內各線的全部維修筆數（含系統新增、測試時間空白、對不到 KPOV 的），等於各線「製程風險管理」未篩選時的總數加總，不隨期間改變。API 為 `GET /overview` 的 `repairsTotal`；`repairs`（期間內筆數）保留。（數字卡的算法 v2.68 起由 §72 取代）
- **REQ-PCN-02** 氣泡圖仍是 Level 3＋惡化中的項目，「共 N 項」不再等於製程件數。客訴筆數仍隨期間改變。（項目 v2.67 起由 §71 REQ-BUB-01 取代：加上 Block）（數字卡的算法 v2.68 起由 §72 取代）（項目 v2.79 起由 §83 取代）
- **REQ-PCN-03** Excel 填寫檢查的說明改為：測試時間空白不影響製程件數，只影響站別風險地圖的維修件數與等級歷程。

---

## 68. 維修的 8D 一律自動判定（v2.64）

- **REQ-JDG-01** 所有維修（系統新增與 Excel 匯入）的 x 管控等級、管理解判定、對策項目有效性判定、改善判定都由 §62 的公式帶出，不能手填，後端存檔時重算。客訴仍手填。
- **REQ-JDG-02** Level 0～2 的管理解判定（必填）與改善判定（OK）和 x 無關，沒填防呆防錯或監控方式也會判定；Level 3 仍要兩者都填。
- **REQ-JDG-03** 編輯時算得出來就用公式結果，即使和 Excel 填的不同。算不出來時，相關欄位沒改就保留原值，有改就清空；Excel 的公式錯誤（`#NAME?` 等）不保留。
- **REQ-JDG-04** Excel 沒有品質管控力、但兩個偵測度都有時，編輯維修會補算 Level。
- **REQ-JDG-05** 打開編輯就看得到判定，和存檔的不同時標黃並可直接儲存；沒有儲存就不寫入，匯入時也不會整批改寫。重新匯入後，有系統修改的維修會重算判定；「還原」回到 Excel 的值。

---

## 69. 六大模塊（v2.65）

- **REQ-SIX-01** 模塊頁依序為六張卡片，前四張以英文代號為主標題、中文名稱為副標題。「產線積木」卡片拿掉。

  | 模塊 | 內容 |
  |---|---|
  | DQA 設計品質風險管理 | 規劃中，點進去是「規劃中」頁（`/dqa`）（v2.75 起由 §79 取代） |
  | MQA 全製程品質風險管理 | 見 REQ-SIX-02，卡片顯示 Level 3 項目數 |
  | VQA 供應商品質風險管理 | 規劃中（`/vqa`）（順序 v2.80 起由 §84 取代，頁面 v2.82 起由 §86 取代） |
  | SQA 客戶品質管理 | 客訴案件管理（v2.76 起加上客訴案件維護，§80） |
  | 系統管理 | 匯入自查、匯入歷程、風險權重設定、主管成對比較、使用者管理、KPOV 總表（只有最高權限） |
  | AI 助理 | AI 風險助理（試用） |

- **REQ-SIX-02** MQA 側邊選單依序為：總覽、KPOV 字典、產線設定、製程風險管理、高風險項 KPOV 清單管理（子項目：高風險點檢看板、拍照管理、Level 3＋設備參數等級設定；v2.71 起加上 1pcs停線清單，§75）。（順序與「Level 3＋設備參數等級設定」的名稱 v2.76 起由 §80 取代）
- **REQ-SIX-03** 「拍照點檢」頁改名 **拍照管理**，功能不變。Level 3 管理（`/level3`）與設備參數等級設定（`/equip-levels/params`，原參數等級管理）在選單是同一項，頁面上方用分頁切換（v2.70 起加上第三個分頁「點檢項目設定」，§74）。高風險點檢看板只留 `/ar/dashboard`，`/level3/dashboard` 導向它。
- **REQ-SIX-04** 品控力模組（`/equip-levels/qc`）拿掉選單與頁面入口，網址導回模塊頁；程式、API 與已匯入的資料保留。本週優先處理清單（`/risk`）不列在選單，頁面保留，網址與風險權重設定頁的連結仍可開。
- **REQ-SIX-05** 權限：DQA、VQA 四種角色都能進（DQA v2.75 起同 MQA，§79）；MQA、SQA 管理層只能看，其他角色可用；系統管理、AI 助理不變。KPOV 字典開放給所有角色；產線設定只有最高權限與廠管理者看得到；拍照管理不列給管理層。直接輸入沒有權限的網址會導回模塊頁並說明需要的權限。「可使用 N 個模塊」不計規劃中的模塊。

---

## 70. 1pcs 異常 Block（v2.66）

- **REQ-BLK-01** 一筆維修不良進來（系統新增或 Excel 匯入），該 KPOV 在**不良發生前**的等級是 Level 1 或 Level 3，就產生一筆 Block；Level 0、Level 2 不會。不良前的等級取該筆維修失效事件的 `level_before`；沒選偵測方式、沒有事件的，取測試時間以前最後一次等級異動，都沒有就用基準。對不到 KPOV 庫的維修判斷不出等級，不算。（v2.78 起點檢異常也會觸發，見 §82）
- **REQ-BLK-02** 短期對策（緊急措施）的**內容與執行日期都有**才解除；清掉任一個，Block 就回來。（這是維修的 Block；點檢觸發的由下一次點檢正常解除，v2.78，見 §82）
- **REQ-BLK-03** Block 不另存狀態，每次由維修紀錄算出，更正、刪除、重新匯入後自動跟著變。Block 是畫面上的停線提醒，不會控制設備。
- **REQ-BLK-04** 總覽廣播分兩列：Block 固定在上面、不捲動，每筆顯示站別、KPOV、Level；其他項目在下面照原本的跑馬燈。沒有 Block 時不顯示那一列；筆數多時在列內上下捲。範圍不只一條線時標出線別。
- **REQ-BLK-05** 站別風險地圖的站別卡片加「Block N」。解除時 Block 減 1，地圖的維修件數不變；總覽的製程件數跟著減 1（v2.68，§72）。沒解除的 Block 一直顯示，不受天／週／月／年影響。地圖與廣播都每分鐘更新。API：`/overview/broadcast`、`/broadcast` 的 `alerts` 加 `kind: "block"`（`level`、`repairId`、`serialNo`），`/station-risk` 各站加 `blocks`。
- **REQ-BLK-06** 新增維修紀錄表單放回短期對策、長期對策（內容、日期、照片），明細一律顯示。長期對策的改善生效日期沒填時，仍由改善對策的實際完成日帶出（§53）。
- **REQ-BLK-07** 維修的編輯畫面可以改短期、長期對策的內容與日期，系統新增與 Excel 匯入的都可以。Excel 維修的修改和 8D 一樣：重新匯入不會蓋掉、列入修改紀錄、可還原成 Excel 的值。管理層只能看；客訴的對策仍只能看。
- **REQ-BLK-08** 長期對策的內容或改善生效日期改了，會重算該線的等級事件；重新匯入與還原後也一樣。

測試：`backend/tests/test_block.py`。瀏覽器截圖只留在本機，不放進公開的程式庫。

---

## 71. 氣泡圖跟著 Block（v2.67）

- **REQ-BUB-01** 氣泡圖的項目＝Block 未解除（§70，不論現況 Level）＋惡化中＋現況 Level 3，同一個 KPOV × 設備只有一顆。Block 解除後，現況不是 Level 3 也沒有惡化的就移除（v2.69 起由 §73 REQ-DLT-01 取代：短期對策填完就移除，不等長期對策）。API `GET /overview` 的 `bubbles` 加 `blocked`。（v2.78 起點檢觸發的 Block 也列入，見 §82）（項目 v2.79 起由 §83 取代）
- **REQ-BUB-02** 排序：Block 在最前面，再依風險分數由高到低，所以 Block 從第一頁開始列。
- **REQ-BUB-03** 泡泡白底、不寫 Level，只寫 KPOV 名稱（惡化中的上方加紅色 ↑）；邊框為現況 Level 的顏色，用象限圖同色系的深色（`LEVEL_STROKES`），圖例相同。Level、Block 狀態、編號與站別在下方說明。

---

## 72. 製程件數、客訴筆數只算未處理的（v2.68）

- **REQ-OPN-01** 總覽的「製程件數」＝範圍內 Block 未解除的維修筆數（§70：不良發生前 Level 1／3），和廣播、站別地圖的 Block 合計相同。新的進來 +1，短期對策的內容與執行日期都填完 −1。API 為 `GET /overview` 的 `openRepairs`，取代 `repairsTotal`。（「和廣播、站別地圖的 Block 合計相同」v2.78 起由 §82 REQ-CBK-04 取代：製程件數不含點檢觸發的 Block）
- **REQ-OPN-02** 「客訴筆數」＝短期對策的內容或執行日期還沒填完的客訴筆數，不分 Level。API 為 `openComplaints`；期間內筆數 `complaints` 保留。
- **REQ-OPN-03** 兩個數字都不隨天／週／月／年改變，開著的總覽每分鐘更新。站別風險地圖的維修、客訴標籤仍是期間內筆數。

---

## 73. Delta 看板歷程、氣泡與機種篩選（v2.69）

- **REQ-DLT-01** 氣泡圖：Block 的短期對策內容與執行日期都填完後，氣泡馬上消失，不必等長期對策。等級只是被這些維修拉高的，改看失效發生前的等級；失效前就是 Level 3 或已比基準嚴重的仍列出。現況 Level、象限圖與等級惡化數不受影響。（「失效前就是 Level 3 或已比基準嚴重的仍列出」v2.79 起由 §83 取代）
- **REQ-DLT-02** Delta 層的六張數字卡、據點地圖與各廠指標不變（§57）。下面的圖橫軸改為時間，時間軸與 REQ-DB-04 相同；預設為全公司合計，點廠區換成該廠，「看全部」回到全公司。

  | 圖 | 內容 |
  |---|---|
  | 品控力等級分布 | 每個時間點 Level 0～3 的堆疊長條，可切換佔比／件數 |
  | 等級惡化數 | 每個時間點仍惡化的項數 |
  | 異常改善結案率 | 該段時間發生的維修，已結案與未結案的比率 |
  | 高風險項目點檢 | 該段時間的異常率與漏點率 |
  | 各廠趨勢、共通 KPOV | 與 REQ-DB-04、05 相同 |
  | 各廠等級惡化趨勢、惡化的 KPOV | WJ1～WJ8 折線；右側為現在仍惡化的 KPOV 前 5 名 |

- **REQ-DLT-03** 等級與惡化數取每段結束時的狀態，最後一點是現在，所以等於數字卡。維修依測試日期歸段，點檢依點檢日期歸段。
- **REQ-DLT-04** `GET /api/v1/overview/plants` 各廠新增 `history`（依 `buckets`：`levels`、`worsened`、`eightD`、`checks`）與 `worsenedKpovs`。
- **REQ-DLT-05** 總覽的篩選在線別後面加「機種」。WJ1/DCS/PM1 列出 3915102661、3915102662，其他範圍不能選；換線回到「全部」。目前只有選單，選了機種還不會篩選畫面上的數字，因為維修紀錄還沒有依機種計算。

測試：`backend/tests/test_overview.py`、`test_check_trend.py`。

---

## 74. 點檢項目設定（v2.70）

起因：哪些項目要點檢、誰點、多久點一次原本只能改 Excel 重新匯入，也沒辦法依班別、機種分開。

- **REQ-CKI-01** 「Level 3＋設備參數等級設定」（v2.76 起改名「高風險項參數設定」，§80）加第三個分頁「點檢項目設定」（`/level3/check-items`），分兩區：Level 3 高風險項目點檢、設備參數 4、5 級點檢。每項有站別、KPOV（或參數名稱）、點檢內容、管控等級、頻率、適用班別、適用機種。班別與機種全選＝不限定。
- **REQ-CKI-02** 以系統設定為準。Excel「高風險項點檢」第一次匯入時帶入；之後重新匯入只補系統沒有的項目，不改也不刪已有的，Excel 拿掉的要在頁面上停用。升級前就匯入的線，啟動時自動帶入一次。
- **REQ-CKI-03** 所有登入者可以看；新增、修改、停用限這個廠的管理者（與產線設定相同）。同站別、同 KPOV、同點檢內容的項目不能重複，已停用的要直接啟用。別人剛改過的不覆蓋，提示重新整理。
- **REQ-CKI-04** 停用的項目不用點檢，紀錄保留。新增之前、停用期間不算漏點檢。
- **REQ-CKI-05** 修改頻率、班別、機種只影響還沒結束的班，已結束的班沿用當時的設定。改站別、KPOV 或點檢內容後，之前的點檢紀錄仍算這一項。
- **REQ-CKI-06** 有分機種的線（目前 WJ1/DCS/PM1：3915102661、3915102662），拍照點檢要先選目前生產的機種，點檢紀錄存下機種，看板的紀錄與 Excel 匯出都有機種欄。沒有分機種的線不變。
- **REQ-CKI-07** 計算規則（現場確認）：
  1. 同一個時段有一張照片就算已點檢，不分機種。
  2. 限定機種的項目，該班點檢過那個機種，整班都要點檢；沒有點檢過的班不算漏點檢。
  3. Excel 拿掉的項目不會自己消失，要在頁面上停用。
- **REQ-CKI-08** 資料表 `dataset_check_item`。API：`GET`／`POST /api/v1/check-item-settings`、`PUT /api/v1/check-item-settings/{id}`、`PUT /api/v1/check-item-settings/{id}/active`。PM1 的 Excel 只寫站名時，用產線設定的站名對回設備代碼。

測試：`backend/tests/test_check_settings.py`。

---

## 75. 1pcs停線清單（v2.71）

- **REQ-STP-01** 高風險項 KPOV 清單管理加「1pcs停線清單」（`/stop-list`），列出現 1pcs 不良就要停線的項目：序號、線別、站別、SPU 製程單元、KPOV、KPOV 編號、Level 等級、原因、圖片。圖片點了放大。
- **REQ-STP-02** 只在頁面上維護：這個廠的管理者可以新增、修改、刪除與換圖片（jpg、png、webp，10 MB 以內），其他人只能看。重新匯入數據庫不會動到這份清單。
- **REQ-STP-03** Level 等級照清單填的顯示，不跟系統的現況 Level 連動。這份清單也不會產生 Block（§70）。（「不會產生 Block」v2.78 起由 §82 取代：清單內的項目點檢異常會 Block）
- **REQ-STP-04** WJ1/DCS/PM1 的初始 10 項在啟動時帶入一次；之後修改或整份刪光，重新啟動都不會再帶入。
- **REQ-STP-05** 現場照片不放進公開的程式庫。部署的程式裡沒有圖檔時，10 項的文字照樣帶入、圖片空白，由管理者在頁面上補。
- **REQ-STP-06** 資料表 `stop_list_item`（刪除只做註記）。API：`GET`／`POST /api/v1/stop-list`、`PUT`／`DELETE /api/v1/stop-list/{id}`。別人剛改過的不覆蓋，提示重新整理。

測試：`backend/tests/test_stop_list.py`。

---

## 76. 登入頁背景與填寫欄位底色（v2.72）

- **REQ-UIB-01** 登入頁背景為藍色漸層加管制圖線條，登入表單放在白色卡片上。背景直接畫在頁面裡，不另外下載圖檔。
- **REQ-UIB-02** 填寫畫面（新增維修、新增客訴、編輯 8D）的欄位名稱與表頭用淺藍底 `#DCEFFB`，和可以填的白底欄位分開。只改外觀，欄位與必填規則不變。

---

## 77. 拍照點檢選「全部」機種（v2.73）

- **REQ-ALL-01** 有兩個以上機種的線，拍照點檢的機種選單加「全部」，代表這些機種同時生產。選擇記在瀏覽器分頁內，關掉分頁要重選。
- **REQ-ALL-02** 選「全部」會列出所有機種的點檢項目，限定機種的標「只限機種 …」。
- **REQ-ALL-03** 不限機種的項目，紀錄的機種存成「3915102661、3915102662」；限定機種的項目只存它自己的機種。
- **REQ-ALL-04** 選「全部」拍了不限機種的項目，這一班就算兩個機種都有生產，各機種限定的項目當班都要點檢（REQ-CKI-07）。
- **REQ-ALL-05** API：`GET /api/v1/check-items?model=全部`、`POST /api/v1/check-inspections` 的 `product_model` 可填「全部」。

測試：`backend/tests/test_check_settings.py`。

---

## 78. 部署環境（v2.74）

- **REQ-ENV-01** 部署環境只有下面三種。Zeabur 不再使用，`DEPLOY.zeabur.md` 刪除；前面章節提到 Zeabur 的內容都不再適用。

  | 環境 | 資料庫 | 用途 | 說明文件 |
  |---|---|---|---|
  | 本機電腦 | SQLite | 開發與本機使用 | `DEPLOY.windows.md` |
  | Cloudflare `qcm-v3` | SQLite（持續備份到 R2） | 測試環境 | `DEPLOY.cloudflare.md` |
  | 公司內網 VM（Docker Compose） | PostgreSQL | 正式環境 | `DEPLOY.vm.md` |

- **REQ-ENV-02** 網頁容器沒有設定 `API_URL` 時，預設連 `http://api:8000`（compose 的後端服務名稱）。

---

## 79. DQA 空白模塊（v2.75）

DQA 先照 MQA 的樣子放好畫面，資料留空，等 DQA 的資料來源確定後再接。

- **REQ-DQA-01** DQA 的選單、頁面與各角色的權限都和 MQA 相同：總覽、KPOV 字典、產線設定、製程風險管理、高風險點檢看板、拍照管理、Level 3＋設備參數等級設定（三個分頁）、1pcs停線清單（順序與名稱 v2.76 起隨 MQA 調整，§80）。網址為 MQA 的網址前面加 `/dqa`，`/dqa` 直接進總覽。（選單 v2.81 起由 §85 取代）
- **REQ-DQA-02** DQA 不顯示任何資料：數字為 0 或「—」，表格與圖表顯示「沒有資料」。廠區、產品廠、線別的選單照常可選，只用來看各層的版面；機種選單沒有選項。（v2.83 起由 §87 取代）
- **REQ-DQA-03** 新增、匯入、匯出、儲存等按鈕照樣顯示但不能按，滑鼠移上去說明 DQA 還不能新增或匯入。（v2.83 起由 §87 取代）
- **REQ-DQA-04** DQA 頁面不向後端讀取，也不寫入 MQA 的資料。除了登入狀態、上線人數、模塊頁數字與 AI 助理狀態，其他請求在前端就擋下（`frontend/src/api/blank.ts`）。（v2.83 起由 §87 取代）
- **REQ-DQA-05** DQA 頁面裡的分頁與連結都留在 DQA。DQA 與 MQA 互相切換時，不會留著另一邊的內容。
- **REQ-DQA-06** 模塊頁的 DQA 卡片可以點，並計入「可使用 N 個模塊」；Level 3 項目顯示「尚未匯入」。（v2.83 起由 §87 取代）

測試：`frontend/tests/dqa.test.ts`（v2.83 前為 `blank.test.ts`）、`frontend/tests/modules.test.ts`。

---

## 80. 選單調整與客訴案件維護（v2.76）

- **REQ-NAV-01** MQA 側邊選單依序為：總覽、製程風險管理、KPOV 字典、產線設定、高風險項 KPOV 清單管理（子項目：高風險點檢看板、拍照管理、高風險項參數設定、1pcs停線清單）。DQA 的選單隨 MQA 一起調整。（「DQA 的選單隨 MQA 一起調整」v2.81 起由 §85 取代）
- **REQ-NAV-02** 「Level 3＋設備參數等級設定」改名 **高風險項參數設定**，選單與頁面標題都改；裡面三個分頁（Level 3 管理、設備參數等級設定、點檢項目設定）的名稱、網址與功能不變。
- **REQ-NAV-03** SQA 新增 **客訴案件維護** 頁（`/complaint-maintenance`），排在客訴案件管理下面，四種角色都看得到。目前只有標題，內容空白，等需求確定後再做。
- **REQ-NAV-04** 模塊頁六張卡片高度一律 208px（改六大模塊前的大小），兩排同高；代號與中文名稱兩行、關鍵數字都放得下，字級不變。

測試：`frontend/tests/modules.test.ts`。

## 81. 一次性清除產線資料（v2.77，2026-12-31）

背景：Cloudflare 測試環境的容器沒有 shell，要清掉測試資料只能在啟動時做。

- **REQ-PURGE-01** 環境變數 `QCM_PURGE_LINES` 填清除代號（例：`2026-12-30-a`），後端啟動時執行一次；沒有設定就不做任何事。Cloudflare 部署時以 `wrangler deploy --var QCM_PURGE_LINES:<代號>` 帶入。
- **REQ-PURGE-02** 刪除 WJ1～WJ8 所有線別的資料：匯入批次與其內容（KPOV、維修、客訴、告警、PCN／ECN、點檢項目、KPIV 參數、等級事件）、點檢紀錄、照片與照片檔、8D 修改與紀錄、產線設定、班別、點檢項目設定、1pcs停線清單、風險快照與判定、AI 助理紀錄。廠別整段比對，WJ1 不會比到 WJ10。
- **REQ-PURGE-03** 保留：帳號、風險權重設定、KPOV 總表、設備參數等級庫、AR 設備資料。
- **REQ-PURGE-04** 完成紀錄存在 `purge_log`，和刪除在同一筆交易：同一代號重新啟動不會再清，之後匯入的資料不受影響。刪除失敗時資料不變，且不啟動服務，避免下次重試清掉新資料。
- **REQ-PURGE-05** 清除過的資料庫，啟動時不再自動帶入 1pcs停線清單的初始項目。
- **REQ-PURGE-06** 清除後不能從系統復原；執行前要先經使用者確認。

測試：`backend/tests/test_purge_lines.py`。

## 82. 1pcs停線清單的項目點檢異常觸發 Block（v2.78，2026-12-31）

- **REQ-CBK-01** 點檢項目的**站別與 KPOV 都和 1pcs停線清單（§75）的某一項相同**，且最近一次點檢是異常，就產生一筆 Block。清單的站別先對產線設定的現場名稱，對不到才對 KPOV 庫與點檢項目的站名；清單沒填 KPOV 編號時改比 KPOV 名稱。比對不分簡繁體。清單上的項目不分 Level 都會觸發。
- **REQ-CBK-02** 同一個點檢項目**下一次點檢正常就解除**，和短期對策無關；再次異常會再出現。每個點檢項目各算一筆，別項正常不會解除這一項。
- **REQ-CBK-03** 不會觸發的情形：清單外的項目、設備參數（沒有 KPOV 編號）、已停用的點檢項目。從清單刪除該項或停用點檢項目，Block 也跟著消失。清單上的項目沒有對應的點檢項目時，要先到「點檢項目設定」新增才會觸發。
- **REQ-CBK-04** 顯示在廣播釘住列、站別風險地圖、氣泡圖，不受期間篩選影響；**不算製程件數**（製程件數只算維修），所以兩邊的數字可以不同。廣播文字：「站別、KPOV、Level（清單上填的）、點檢內容、點檢異常，請停線；下次點檢正常即解除」。（氣泡圖 v2.79 起由 §83 取代：點檢觸發的不列入）
- **REQ-CBK-05** Block 不另外存檔，每次讀取時由點檢紀錄推算，所以上線當下最近一次點檢已是異常的項目會直接出現。API `GET /broadcast` 的 block 加 `source`（`repair`／`check`）、`checkItemId`、`checkContent`。

驗收：
- **AC-CBK-01** 清單內項目回報異常 → 廣播、站別地圖各 +1、氣泡圖標示 Block，製程件數不變；再點檢正常 → 全部消失。（氣泡圖部分 v2.79 起由 §83 取代）
- **AC-CBK-02** 同站別不同 KPOV、同 KPOV 不同站別，都不觸發。

測試：`backend/tests/test_check_block.py`。

## 83. 氣泡圖只留製程維修（v2.79，2026-12-31）

- **REQ-BUB-10** 總覽氣泡圖只列**製程維修進來、短期對策還沒填完**的 KPOV：維修觸發的 Block（§70，不良發生前 Level 1／3），以及惡化中而且有這種維修失效的（例：Level 0 → 2）。同一個 KPOV × 設備只有一顆。
- **REQ-BUB-11** 不列入：沒有待處理維修的 Level 3、點檢觸發的 Block（§82，仍在廣播與站別風險地圖）、只因變更（PCN／ECN）或客訴而惡化的。
- **REQ-BUB-12** 短期對策的內容與執行日期都填完，泡泡就消失，原本就是 Level 3 的也一樣；清掉就回來。
- **REQ-BUB-13** 圖名改為「製程維修待處理氣泡圖」；沒有項目時顯示「這個範圍沒有待處理的製程維修。」座標、邊框顏色、泡泡大小、排序與分頁不變。
- **REQ-BUB-14** 象限圖、站別 Level 分佈、Delta 層的等級惡化數不受影響。

測試：`backend/tests/test_block.py`、`backend/tests/test_check_block.py`、`backend/tests/test_overview.py`。

## 84. 模塊頁順序（v2.80，2026-12-31）

- **REQ-SIX-10** 六大模塊的順序為 DQA、MQA、SQA、VQA、系統管理、AI 助理：第一排 DQA、MQA、SQA，第二排 VQA、系統管理、AI 助理。只改順序，各模塊的頁面、權限與「規劃中」標示不變。

測試：`frontend/tests/modules.test.ts`。

## 85. DQA 選單（v2.81，2026-12-31）

- **REQ-DQA-10** DQA 側邊選單依序為：總覽、新機種製程風險管理、1pcs停線清單。DQA 的選單不再隨 MQA 調整，各角色都看得到。
- **REQ-DQA-11** 新機種製程風險管理就是原本的製程風險管理頁（`/dqa/process`），點選單開啟這一頁；下面有兩個子分頁：高風險項參數設定（`/dqa/level3`）、Issue log（`/dqa/issue-log`）。
- **REQ-DQA-12** Issue log 目前只顯示「規劃中」，內容等需求確定後再做。
- **REQ-DQA-13** DQA 拿掉 KPOV 字典、產線設定、高風險點檢看板、拍照管理，網址也不再提供。MQA 的選單與頁面不變。

測試：`frontend/tests/modules.test.ts`。

## 86. VQA 選單（v2.82，2026-12-31）

- **REQ-VQA-01** VQA 側邊選單依序為：關鍵供應商SPU全製程管理（`/vqa/supplier-spu`）、關鍵材料SPU管理（`/vqa/material-spu`）、KPOV/KPIV 高風險項管理（`/vqa/high-risk`）。四種角色都看得到；`/vqa` 直接進第一頁。
- **REQ-VQA-02** 三頁目前只有標題與「規劃中」，內容等需求確定後再做。模塊頁的 VQA 卡片仍標「規劃中」，不計入「可使用 N 個模塊」。

測試：`frontend/tests/modules.test.ts`。

## 87. DQA 開放上傳（v2.83，2026-12-31）

DQA 與 MQA 用同一套頁面與規則，資料各自一份。

- **REQ-DQA-14** DQA 總覽的「匯入資料」可以上傳和 MQA 相同的「數據庫」Excel：檔名規則（`WJ1-DCS-PM1-數據庫-1228.xlsx`）、工作表、欄位與檢查都一樣。視窗標題為「匯入資料（DQA）」，並說明不會改到 MQA。
- **REQ-DQA-15** 權限同 MQA：最高權限可上傳全部廠，廠管理者只能上傳自己廠，一般使用者與管理層不能上傳。看與編輯的權限也相同。
- **REQ-DQA-16** 上傳後 DQA 各頁都顯示 DQA 的資料，也能新增維修紀錄、填 8D、調整點檢項目、拍照點檢（總覽的點檢監控表）、匯入設備參數盤查表、維護 1pcs停線清單。Issue log 仍是「規劃中」（REQ-DQA-12）。
- **REQ-DQA-17** DQA 與 MQA 完全分開：同一條線可以兩邊都有，匯入、修改、刪除只影響自己這一邊；拿另一邊的紀錄編號查詢或修改回 404。設備參數盤查表也各自一份。1pcs停線清單在 DQA 從空白開始，不帶入 MQA 的初始項目。帳號、風險權重、KPOV 總表兩邊共用。
- **REQ-DQA-18** 線別專屬的規則（機種選單、站別名稱與順序等）照線別走，DQA 與 MQA 相同。DQA 沒有產線設定頁（REQ-DQA-13），班別與點檢起算日用預設值。
- **REQ-DQA-19** 選的線兩邊分開記。模塊頁 DQA 卡片顯示 DQA 的 Level 3 項數，還沒匯入過顯示「尚未匯入」；MQA 卡片的數字只算 MQA。匯入歷程兩邊都列，DQA 的線別前面標「DQA」。
- **REQ-DQA-20** 還沒匯入時，DQA 頁面顯示和 MQA 相同的「尚無資料」提示。

實作：資料表不變。DQA 的資料集代號在後端加 `@DQA`（例：`WJ1-DCS-PM1@DQA`），API 回應一律不含這個後綴。DQA 頁面的請求帶 `X-QCM-Module: dqa`，直接下載的網址帶 `module=dqa`；沒帶就是 MQA，其他值回 422。`GET /auth/me` 加 `dqaDatasets`，`GET /modules/kpis` 加 `dqaLevel3`，`GET /import/history` 加 `module`。

注意：
- DQA 已有資料後若退回 v2.82 以前的版本，舊版不認得後綴，會把 DQA 的線當成 MQA 的線顯示；退版前先備份並處理 DQA 資料。
- `QCM_PURGE_LINES`（§81）會連同 DQA 的資料一起清除。

驗收：
- **AC-DQA-01** 同一條線先匯入一邊，再到另一邊匯入、修改、重新匯入，前者所有查詢結果不變；兩個方向都成立。
- **AC-DQA-02** 四種角色的上傳、查看、編輯權限和 MQA 相同，他廠的照片也打不開。

測試：`backend/tests/test_dqa.py`、`frontend/tests/dqa.test.ts`。
