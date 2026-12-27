# AI 客戶管理系統

以業務人員日常工作為核心的個人 AI CRM：打開就知道今天該聯絡誰、該說什麼，做完一鍵記錄。每位業務只看得到自己的客戶。

## 主要功能

- **今日工作台**：依「逾期 → 今天到期 → 客戶變冷（14 天未聯絡）→ 未設下一步」與加權金額排序，一鍵完成 / 延後 / 設定行動，並可取得 AI 一句話建議。
- **Gmail 整合**
  - 客戶頁顯示與該客戶的往來郵件（收到 / 寄出），可一鍵記錄或「AI 摘要並記錄」（同時建議下一步）
  - AI 草擬的郵件可檢視、修改後直接用 Gmail 寄出，並自動記錄
  - 新增客戶的「貼上文字」可直接從最近的 Gmail 收件匣挑選郵件建立客戶
- **文件代理**：上傳詢價單、報價單、採購單、合約或發票（20 MB 以內的 PDF，或照片）。
  - 有文字的 PDF 直接在瀏覽器讀取（pdf.js，`lib/pdf.ts`），檔案不上傳到伺服器。掃描頁、含圖片的頁面和照片在瀏覽器轉成縮小的圖片，和文字一起交給 Gemini（最多 15 頁圖片）。
  - 使用 Google Drive 時，套用後原始檔案會存到「PulseCRM AI／文件」，並連結到那筆互動記錄；刪除客戶或記錄時會先確認，再一起移到 Drive 垃圾桶，按「復原」會一起還原。
  - AI 判斷文件類型、對應到哪位客戶（Email 完全相符 → AI 判斷 → 公司名稱），整理金額、重要日期與要注意的條款。
  - 列出建議更新（交易金額、階段只往前、下一步、新痛點與競爭者），逐項勾選後才套用，並記成一筆互動；可復原。
  - 寄件人不在 CRM 裡時，直接帶入新增客戶表單。
- **AI 助理**：可在「設定 > AI」使用自己的 Gemini 金鑰；串流回覆、可停止 / 重試；建議下一步可一鍵套用，回覆可存成備註。
- **快速記錄**：用說的或打字記下剛剛談了什麼。較長的語音會自動整理成摘要並保留原文，AI 聽到的下一步、痛點與競爭對手，按了才會加入。
- **客戶管理**：列表 / 看板（拖曳卡片改階段或順序，點卡片開啟客戶；觸控裝置用選單移動階段）、搜尋、篩選、批次操作、刪除可復原、結案時詢問原因。
- **銷售產品與到期提醒**：每位客戶可記錄產品、數量、單價與到期日；到期前 30 天起出現在今日工作台，可一鍵安排續約。讀取文件時也會帶出品項。
- **雙幣別**：支援 15 種幣別，所有金額可同時以自選的兩種幣別顯示並一鍵對調；客戶列表可依交易幣別篩選。
- **行事曆**：月、週檢視（手機為每日清單），會議、待辦與產品到期日放在一起；安排會議時會提醒時間重疊，會後提醒記錄結果。會議可一鍵加入 Google 日曆或下載 .ics，也能產生 AI 會前簡報。
- **Google Drive 儲存**：設定 Google 用戶端 ID 後，使用者必須登入，客戶資料以 JSON 檔存在使用者自己的 Drive，跨裝置同步，有修改的日子備份一次（「備份」子資料夾，保留最近 14 份）；登出時會從瀏覽器移除。
- **儀表板**：預估成交金額、成交率、階段轉換率與停留天數、每週活動量、成交 / 流失原因與 AI 規律分析。
- **跟進不漏接**：記錄互動後立即詢問下一步（明天／3 天後／下週）；下一步可一鍵加入 Google 日曆或下載 .ics；可開啟每日桌面到期提醒，分頁標題顯示待辦數。
- **互動記錄**：可編輯、刪除（可復原）。
- **匯入**：CSV／Excel（另存 CSV）匯入客戶，支援中英文欄位名稱、匯入前預覽、逐列錯誤說明與自動略過重複；新增客戶時偵測可能重複。
- **資料**：雲端模式存於 Supabase（自動儲存，失敗可重試）；可匯出 JSON / CSV、匯入備份；登入後可把先前存在瀏覽器的資料上傳。
- 繁中 / 英文、深色模式、手機底部導覽、鍵盤快捷鍵（`N` 新增、`/` 搜尋、`L` 記錄、`1`–`4` 切換頁面、`?` 說明）。

## 架構

```
瀏覽器（React, Vercel 靜態托管）
 ├─ 客戶資料 → Supabase（Row Level Security：只能存取自己的資料）
 └─ /api/*  → Vercel Functions（server/）
       ├─ /api/ai              Gemini 代理（驗證登入、每日用量上限）
       ├─ /api/company         查詢公司登記（經濟部公開資料）
       ├─ /api/google/connect  儲存 / 查詢 / 中斷 Gmail 授權
       └─ /api/gmail/*         讀取往來郵件、寄信
```

- 網站自己的金鑰（Gemini、Google client secret、Supabase service role）只存在伺服器端。
- **回報問題**：`/#feedback` 的表單經 `/api/feedback` 以 [Resend](https://resend.com) 寄到開發者信箱，伺服器不保存。需要 `RESEND_API_KEY` 和 `FEEDBACK_EMAIL`（兩者設定後要重新部署）；沒有設定時改為連到 GitHub Issues。
- **使用者自己的 Gemini 金鑰**：存在瀏覽器，並可存到使用者 Drive 的應用程式專用資料夾（權限 `drive.appdata`，使用者按「存到 Drive」時才詢問）。設定後，瀏覽器直接呼叫 Gemini，金鑰與內容不經過伺服器；失敗時不會改用網站的金鑰。Google Cloud 的 Data Access 要加入 `drive.file` 與 `drive.appdata` 兩個 scope。
- Google refresh token 存在 `google_tokens` 表，瀏覽器端無任何讀取權限。
- **Google Drive 模式**：未設定 Supabase、但設定了 `VITE_GOOGLE_CLIENT_ID` 時，**必須用 Google 登入**才能使用。瀏覽器直接呼叫 Drive API（權限 `drive.file`，只能存取本網站建立的檔案），客戶資料不經過也不儲存於伺服器。存取權杖約一小時失效，由 `/api/google/session` 自動更新：Google 的更新權杖以 AES-256-GCM 加密後放在使用者自己瀏覽器的 HttpOnly Cookie，伺服器不保存（`server/googleSession.ts`）；更換 `GOOGLE_CLIENT_SECRET` 會讓所有人重新登入。兩台裝置同時修改會逐欄合併（`lib/driveSync.ts`）。AI 與文件讀取仍會將相關內容送到 Gemini。
- Supabase 與 Google 用戶端 ID 都沒設定時（開發、試用）：不需登入、資料存於瀏覽器，適合試用與開發。
- 正式環境（Vercel）未設定 Supabase 時，但有設定 `VITE_GOOGLE_CLIENT_ID` 時，AI、文件讀取與公司登記查詢都**必須用 Google 登入**：伺服器向 Google 確認登入（`server/googleUser.ts`），每個帳號每天有 `AI_USER_DAILY_LIMIT` 次免費額度（預設 30），全站另有 `AI_DAILY_LIMIT` 上限（預設 300）。次數記在伺服器記憶體，並寫在使用者 Drive 客戶資料檔的屬性裡，讓各裝置顯示同一個數字；沒有資料庫，所以仍是近似值；使用者加入自己的 Gemini 金鑰後，AI 不受此限。兩者都沒設定時，任何人都能使用，只受全站上限限制；要限制使用者時，設定 `APP_ACCESS_CODE`：第一次使用 AI 時輸入存取碼，瀏覽器會記住，沒有存取碼的人無法使用你的 Gemini 額度。Gmail 整合仍需 Supabase 登入。

## 部署步驟

### 1. Supabase
1. 建立專案，於 SQL Editor 依序執行 `supabase/migrations/` 內的檔案（或 `supabase db push`）。
2. Authentication → Providers：啟用 Email；啟用 Google（填入步驟 2 的 Client ID / Secret）。
3. Authentication → URL Configuration：Site URL 設為正式網址，Redirect URLs 加入正式網址與 `http://localhost:3000`。
4. 若要讓 Email 帳號之後再連結 Gmail：Authentication → 啟用 **Manual linking**。

### 2. Google Cloud
1. 建立 OAuth 用戶端（Web application），Authorized redirect URI 填 `https://<專案>.supabase.co/auth/v1/callback`。
2. 啟用 **Gmail API**。
3. OAuth 同意畫面加入 scope：`gmail.readonly`、`gmail.send`。
   - 這兩個屬於 Google 的「受限範圍」：測試模式下最多 100 位測試使用者（需加入名單）；對外公開需通過 Google 驗證。

#### 只使用 Google Drive 儲存（不需 Supabase）
登入前的首頁（`components/HomePage.tsx`）、隱私權政策（`privacy/index.html`，網址 `/privacy/`）與服務條款（`terms/index.html`，網址 `/terms/`）可填入 Google 同意畫面的「應用程式首頁」「隱私權政策連結」與「服務條款連結」。服務條款改寫自 [Basecamp 公開條款](https://github.com/basecamp/policies)（CC BY 4.0）。資料的存取、傳送或儲存方式有改變時，請同步更新隱私權政策。

1. 啟用 **Google Drive API**，OAuth 同意畫面加入 scope `drive.file`。
2. 建立 OAuth 用戶端（Web application），**Authorized JavaScript origins** 填正式網址與 `http://localhost:3000`；不需要 redirect URI。
3. 將用戶端 ID 設為 `VITE_GOOGLE_CLIENT_ID`、用戶端密鑰設為 `GOOGLE_CLIENT_SECRET`（僅伺服器端）後重新部署。沒有密鑰也能使用，但使用者約每小時要重新連線一次。
4. 同意畫面的發布狀態是「測試中」時，Google 會讓登入在 7 天後失效；發布為「正式版」後才不受此限。

### 3. Vercel
1. 匯入此 repo（Framework：Vite）。
2. 依 `.env.example` 設定環境變數（`VITE_*` 為前端公開值，其餘僅伺服器端）。
3. 部署。`vercel.json` 已設定函式執行時間與安全標頭。

## 本機開發

```bash
npm install
cp .env.example .env.local   # 填入金鑰；VITE_SUPABASE_* 留空即為本機模式
npm run dev                  # http://localhost:3000（/api 由 Vite 伺服器提供）
```

| 指令 | 用途 |
|---|---|
| `npm run check` | lint + 型別檢查 + 測試 + 建置（CI 同樣執行） |
| `npm test` | 單元測試（含以 PGlite 驗證資料庫 RLS） |
| `npm run test:e2e` | 瀏覽器測試（AI、Supabase 皆為模擬，不需金鑰）；第一次先執行 `npx playwright install chromium` |

## 授權

程式碼採用 [MIT 授權](LICENSE)：任何人都可以使用、修改和商用，只需保留版權與授權聲明。服務條款頁的文字改寫自 Basecamp，另依 CC BY 4.0 授權。
