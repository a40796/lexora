<div align="center">

# Lexora

**用 AI 記錄、練習、複習，把每個單字變成你的語言。**

[English](README.en.md) · 繁體中文

[正式網站](https://languagesnotes.kansoapp.org)（目前採邀請制）

React 19 · Express 5 · PostgreSQL · TypeScript · PWA

<img src="docs/screenshots/zh-home.png" alt="Lexora 首頁：今天要複習的卡片、快速新增單字，以及發音、口說、聽力練習" width="900">

</div>

查到一個單字，抄下來，然後再也沒翻開過。Lexora 想解決的就是這件事。

輸入一個單字或句子，AI 會整理好意思、音標、用法、例句和相關字，存成筆記，並自動排進複習。同一份筆記還會變成發音、口說和聽力練習的題材，網頁、手機和 LINE 都能用。

## 特色

- **打一個字，得到一則完整筆記**：AI 邊寫邊顯示，每段例句旁都能播放和複製。
- **例句裡有不懂的字，點一下就有翻譯**：依整句話解釋那個字的原形、讀音和意思，可以直接存成筆記。
- **想得到意思、想不到單字也能查**：切到「用意思查」輸入中文，AI 會列出各語言的說法，點選就看完整解釋。結果都在首頁，查完直接打下一個。
- **複習時間自動安排**：依你記得的程度決定下次什麼時候出現。可以翻卡、拼字，或造句請 AI 批改。
- **聽說都練得到**：跟讀後看系統聽懂多少；和 AI 演咖啡店點餐、工作面試等情境，每句都會給更自然的說法；AI 還會用你的單字寫短文，讓你聽寫。
- **自己選要練的單字**：勾選幾個字做記憶訓練，先跟讀，再看意思回想，最後在例句裡填空。答錯的隔幾題會再考，直到答對；還可以請 AI 想記法。
- **LINE 也能記**：把單字傳給 LINE bot 就存成筆記，每天到了設定的時間會推一題複習。
- **筆記格式自己決定**：欄位、順序、哪些由 AI 填、給 AI 的指示都能改。
- **AI 可以換**：Gemma、Gemini、OpenAI、Claude、Ollama、自架服務，或任何 OpenAI 相容的 API。可以依用途指定，並設定備援。
- **看得到自己的進步**：筆記成長、每日紀錄、連續天數、掌握程度，以及最常錯的字。
- **三種介面語言**：繁體中文、English、日本語。學習語言可以自由追加。
- **可以和朋友一起用**：每個人的資料互相分開；管理者可以發邀請連結，並設定每人每天的 AI 用量。
- **裝得進手機**：支援 PWA，離線時仍能翻看之前開過的筆記。

<div align="center">
<img src="docs/screenshots/zh-mobile.png" alt="手機畫面：單字筆記、翻卡複習、和 AI 練習點餐" width="820">
<br><br>
<img src="docs/screenshots/zh-stats.png" alt="學習進度：筆記成長、每日紀錄、掌握程度與最常錯的字" width="820">
</div>

## 技術上的重點

- **回應快**：AI 的 JSON 還沒寫完就能解析並顯示。以自架的 Gemma 實測，新單字約 1 秒開始出現內容，3 到 4.5 秒寫完；查過的單字直接重用，不到 0.2 秒。
- **資料隔離**：個人資料的讀寫都限定目前登入的人，漏了身分就直接失敗。測試會用另一個帳號逐一嘗試讀取和修改別人的資料。
- **金鑰與密碼**：AI 與 LINE 金鑰加密後才存進資料庫，頁面只顯示末四碼；密碼用 scrypt 雜湊；登入、邀請和重設代碼只存雜湊值。
- **翻譯不會漏**：測試會檢查每一段介面文字和後端訊息都有英文與日文。

## 開始使用

需要 Node.js（開發時使用 25）和在本機執行的 PostgreSQL。

```bash
git clone https://github.com/a40796/lexora.git
cd lexora
npm install
npm run setup     # 建立 .env、資料庫 language_notes、資料表（可重複執行）
npm run build
npm start         # http://localhost:4100
```

打開網頁建立管理者帳號，再到「AI 服務」選一個服務並填入金鑰。沒有設定 AI 也能自己寫筆記和複習。

開發時用 `npm run dev`，開 http://localhost:5180（前端即時更新，API 在 4100）。
測試用 `npm test`，會重建獨立的 `language_notes_test` 資料庫，不碰正式資料；型別檢查用 `npm run typecheck`。

## Mac 桌面版

`./desktop/mac/build.sh` 會在 `desktop/mac/dist/` 產生 `Lexora.app` 和 `Lexora.dmg`，只需要 Xcode Command Line Tools，支援 macOS 12 以上的 Apple 晶片與 Intel。它用系統內建的 WebKit 開啟正式網站，帳號和筆記跟網頁版相同；要連到自己架的網站，執行 `LEXORA_URL=https://example.com ./desktop/mac/build.sh`。

預設沒有 Apple 開發者簽章，在別台 Mac 第一次開啟時會被擋下，要到「系統設定 → 隱私權與安全性」選「強制打開」。有憑證時用 `SIGN_ID` 指定。

## 設定

| 項目 | 位置 |
| --- | --- |
| AI 金鑰、模型、備援、依用途指定服務 | 網頁「AI 服務」（加密後存進資料庫），或 `.env` 的 `GEMMA_API_KEY`、`GEMINI_API_KEY`（兩者可共用同一把 Google AI Studio 金鑰）、`OPENAI_API_KEY`、`ANTHROPIC_API_KEY`、`CUSTOM_AI_API_KEY` |
| LINE | 網頁「LINE 連結」，或 `.env` 的 `LINE_CHANNEL_SECRET`、`LINE_CHANNEL_ACCESS_TOKEN` |
| 介面語言（繁體中文、English、日本語） | 側邊欄下方或網頁「一般」 |
| 學習語言（可追加、移除）、稱呼 | 網頁「一般」 |
| 時區 | `.env` 的 `APP_TZ`，預設使用系統時區 |

`APP_SECRET` 用來加密金鑰，換掉之後要重新輸入金鑰。`.env` 不要上傳到 Git。

## 從手機或 LINE 連線

伺服器預設只接受本機連線。手機安裝 PWA、使用麥克風，以及 LINE webhook 都需要公開的 HTTPS 網址，例如 Cloudflare Tunnel 指到 `http://localhost:4100`。

- 所有連線（包含 localhost）都要登入，見下方「帳號」。
- LINE Developers 的 Webhook URL 填 `https://你的網址/api/line/webhook`，再到網頁「LINE 連結」產生代碼綁定自己的帳號，每個人各自綁定。沒綁定的人傳訊息不會寫入筆記。

## 帳號

- 第一次開啟時建立管理者帳號，原本單人使用的資料會歸到這個帳號。從外部網址建立時，要輸入 `.env` 的 `APP_PASSWORD`；建立之後就不再使用它。
- 註冊方式（關閉、邀請制、任何人）、邀請連結、每人每日 AI 上限、重設密碼、停用與刪除帳號都在網頁「使用者」。邀請與重設連結只顯示一次，要自己傳給對方；系統不寄 Email，也不驗證 Email。
- 筆記、範本、進度、學習語言、LINE 綁定與提醒依帳號分開；AI 服務、金鑰與語音辨識是全站設定，只有管理者看得到。
- 讀寫個人資料的程式要用 `context.ts` 的 `uid()` 限定擁有者；沒有登入身分時會直接失敗。

## API token

給外部程式新增筆記用（例如自己的腳本或自動化流程）。token 只能呼叫 `POST /api/notes`，不能讀取、修改或刪除任何資料；資料庫只存雜湊，建立時才會顯示一次。

```bash
npm run token -- create you@example.com 腳本名稱   # 建立
npm run token -- list                            # 列出（不顯示 token）
npm run token -- revoke 3                        # 撤銷
```

```bash
curl -X POST https://你的網址/api/notes \
  -H "Authorization: Bearer lxn_..." -H "Content-Type: application/json" \
  -d '{"title":"serendipity","tags":["工作"]}'
```

## AI 速度

- 解釋與口說對話邊產生邊顯示（`text/event-stream`）；輸出用 JSON Schema 限制成緊湊格式。
- 40 字以內的單字解釋存在 `ai_cache`，所有帳號共用，重用時不呼叫 AI 也不計次；「重新產生」會更新它。改了範本的指示或欄位、換模型都會視為不同的查詢。
- kotonoha（[gemma-api](https://github.com/a40796/gemma-api)）的 token 由背景提前更新。

## 語音

- 標準發音：瀏覽器內建語音。
- 語音辨識：預設用瀏覽器內建；可改用 OpenAI（LINE 語音訊息需要這個）。
- 發音分數是「辨識結果和目標文字的相符程度」，不是音素層級的評分。要做到逐音節的評分，需要另接發音評估服務。

## 程式結構

- `server/src/access.ts`：帳號、登入、邀請與使用者管理；`context.ts` 是目前登入的人；`usage.ts` 是每日 AI 上限
- `server/src/ai.ts`：AI 服務與各種提示；新增服務改這裡和 `settings.ts`
- `server/src/speech.ts`：語音辨識服務
- `server/src/templates.ts`：欄位類型與預設範本
- `server/src/srs.ts`：間隔重複排程
- `server/src/line.ts`：LINE webhook、綁定、測驗與每日提醒
- `web/src/pages/`：各頁面

## 新增介面文字

介面文字以中文原文當鍵，寫成 `tr('中文')`，英文與日文放在 `web/src/dict.ts`。`npm run check:i18n`（`npm test` 也會執行）會列出漏掉的翻譯。後端錯誤訊息維持中文，由前端翻譯。

## 部署

- 服務可以用 PM2 之類的工具常駐，更新後執行 `npm run build` 再重新啟動。
- 管理者忘記密碼：在伺服器上執行 `npm run password`。
- 顯示名稱與小標題設定在 `brand.ts`。
