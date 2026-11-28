# AI-CONTEXT.md — Bộ nhớ chia sẻ giữa Claude & Antigravity

File này giúp đồng bộ context khi user chuyển đổi giữa các AI assistant.
Cả Claude và Antigravity đều nên **đọc file này đầu tiên** khi bắt đầu session mới.
Khi hoàn thành một thay đổi quan trọng, AI nào thực hiện nên **cập nhật lại file này**.

---

## 1. Tổng quan dự án

**Cò Con Dự Báo** — PWA tư vấn nông nghiệp cho nông dân xã Trường Khánh, Sóc Trăng.
- Monorepo: `frontend/` (React + Vite) + `backend/` (Express ESM) + `supabase/migrations/`.
- 3 vai trò: `farmer`, `engineer`, `admin`.
- Triết lý thiết kế: "Nông dân lớn tuổi, dùng điện thoại ngoài đồng, nắng chói, một tay".

---

## 2. Memory items (từ Claude)

Danh sách các quyết định và kiến thức đã ghi nhận:

- **[Lộ trình Cò Con]** — Ưu tiên xử lý rủi ro/hạn chế trước, mở rộng tính năng sau.
- **[OTP Twilio giữ tạm]** — Đừng gỡ code OTP; Twilio kém ở VN, sẽ đổi provider sau.
- **[Backlog cải thiện]** — các đợt G/H/I/J/K/L/M/N/P trong IMPROVEMENTS.md, sửa lần lượt theo đợt. Xem IMPROVEMENTS.md cho trạng thái chi tiết.
- **[PWA SW cache + reload]** — Deploy mới không tới session đang chạy tới khi reload thật; "vẫn bị" thường là code cũ.
- **[Migration cần psql của user]** — .env không có mật khẩu Postgres; viết code degrade mềm, user tự áp migration bằng psql.
- **[Phóng cỡ chữ = --read-scale]** — KHÔNG dùng CSS zoom cả trang; chỉ scale nội dung đọc.
- **[Plan bỏ langchain + tắt thinking]** — Xem mục 3 bên dưới.
- **[⚠️ Lockfile]** — Sau khi thêm/đổi dependency: PHẢI đồng bộ `package-lock.json` rồi commit nó. Railway build qua `nixpacks.toml` (`npm install --legacy-peer-deps --include=optional`), CI dùng `npm ci` — lockfile lệch/thiếu transitive dep → deploy crash `ERR_MODULE_NOT_FOUND` lúc chạy (đã dính với @sentry, commit `1f1a2eb`). ⚠️ npm 10.9.2 trên máy dev dính bug `edgesOut` khi update/audit fix → dùng `npx -y npm@11.6.2 ...` (lockfile vẫn chạy được với npm 10).
- **[Giờ VN]** — Server Railway + CI chạy UTC. Mọi logic theo giờ/ngày của nông dân (giờ yên tĩnh, thống kê theo ngày, ngày cảnh báo thời tiết) phải tính theo `Asia/Ho_Chi_Minh` (UTC+7, không DST). Không dùng `getHours()`/`toLocaleDateString()` trần.
- **[Vai trò staff trong JWT]** — tạo/đổi vai trò engineer/admin ở chỗ mới → gọi `setUserRole()` (middleware/auth.js), nếu không token mới bị 401 tới lượt poll 60s.

---

## 3. LLM stack — đã gỡ Langchain & TẮT thinking (DONE, verify API thật)

Hiện dùng **`@google/genai` ^2.10.0** (SDK hợp nhất MỚI của Google), KHÔNG còn langchain (kể cả splitter — tự viết `splitTextRecursive` trong `rag.js`).

| Việc | Trạng thái |
|-----|------------|
| Gỡ langchain (generate + splitter) | ✅ (Antigravity, 2026-06-28) `3fcda0b` |
| Native SDK → đi tiếp lên **`@google/genai`** (KHÔNG dừng ở `@google/generative-ai`) | ✅ `d736363` |
| Tắt thinking → `thinkingConfig:{ thinkingBudget:0 }`, `maxOutputTokens:512` → **~1.8s** (trước ~6s) | ✅ `6b1f0d6` |

### ⚠️ Lưu ý kỹ thuật (ĐỪNG làm sai lại)
- **thinkingConfig CHỈ chạy trên `@google/genai`.** SDK cũ `@google/generative-ai` v0.24.1 set thinkingConfig → **LỖI 400 TRÊN PROD** (dù test local có vẻ ok) → chính là lý do phải lên `@google/genai`. Đã verify GỌI API THẬT trên genai: không 400, ~1.8s, `thoughtsTokenCount` mất, chất lượng giữ.
- Cú pháp tắt đúng: **`thinkingConfig: { thinkingBudget: 0 }`** (KHÔNG phải `thinkingBudgetTokens`).
- **Embed:** `ai.models.embedContent({ model:'gemini-embedding-001', contents, config:{ taskType, outputDimensionality:1536 } })` → parse **`result.embeddings[0].values`**. Giữ model/dims/taskType → **đổi SDK KHÔNG cần re-embed**.
- **Generate:** `ai.models.generateContent({ model:'gemini-2.5-flash', contents, config:{ systemInstruction, temperature, maxOutputTokens:512, thinkingConfig:{thinkingBudget:0} } })` → parse **`result.text`** (property, KHÔNG `.text()`).
- **Vision + STT** (chat.js): cũng `ai.models.generateContent` với `inlineData` base64.
- Messages: `{ role:'user'|'model', parts:[{text}] }`, **bắt buộc luân phiên user/model** (gộp message liền cùng role — `fedd39c`).

---

## 4. Trạng thái hiện tại của codebase

### Đợt UI/UX màn nông dân (2026-11-28, Claude)
Chi tiết Q1–Q10 trong IMPROVEMENTS.md. Đo bằng Playwright ở khổ 360px (API giả lập) trước/sau. Gotcha:
- **Quy tắc thiết kế mới ghi ở CLAUDE.md mục Thương hiệu**: chữ ≥ 14px, vùng bấm ≥ 44px, tương phản ≥ 4.5:1, dùng token màu (`bg-brand`, `text-muted`…) — bảng token cũ (65 token mẫu Material) KHÔNG ai dùng nên đã thay bằng 15 token thật.
- **Trang tự viết mới**: bọc `max-w-[480px] mx-auto` (CSS đã ép width 100%), hoặc inline style thì nhớ `width: '100%'`. Thiếu là trang co/tràn (lỗi ChatMain 378px trên máy 360px).
- **Toast hiện ở ĐẦU màn** (trước ở góc dưới che ô nhập chat).
- **Chụp/đo UI trên máy này**: chạy dev server từ Git Bash phải `MSYS_NO_PATHCONV=1 VITE_API_URL=/api/v1 npx vite …` — không có `MSYS_NO_PATHCONV` thì Git Bash đổi `/api/v1` thành đường dẫn Windows, mọi API giả lập hỏng.
- **Test frontend (vitest) cũng dính lỗi ổ đĩa chữ thường** như backend: shell mở ở `c:\…` → "Cannot read properties of undefined (reading 'config')". Chạy từ đường dẫn `C:\…` (PowerShell `Set-Location 'C:\Users\…\frontend'`).

### Rà trạng thái + ghi bù đợt 11-21/22 (2026-11-28, Claude)
Chi tiết trong IMPROVEMENTS.md mục "Đợt 2026-11-21 → 11-28". Tóm tắt:
- **Mọi migration trong repo ĐÃ ÁP trên prod** (verify chỉ đọc qua PostgREST), kể cả `20261025000000` + `20261113000000` mà các mục cũ bên dưới ghi "user còn nợ". Đừng nhắc user áp lại.
- **L14 xong**: ảnh chat ở bucket private `chat-photos` (`services/chatPhotos.js`, signed URL). Bucket `images` (public) chỉ còn ảnh cộng đồng + ảnh thông báo. Ảnh chat mới KHÔNG được ghi vào `images`.
- **Gotcha mới (11-21/22)**: lưu câu hỏi/ảnh nông dân qua RPC `save_chat_submission` (idempotent theo request ID — thử lại không nhân đôi); kỹ sư trả lời qua RPC `save_engineer_answer` (gắn `engineer_queue.answer_message_id`); xin kỹ sư xem lại qua RPC `request_engineer_review`. `engineer_queue(message_id)` giờ unique. Thêm luồng ghi mới thì đi qua các RPC này, đừng insert trần.
- **Icon PWA**: manifest dùng `pwa-192/512.png` + `pwa-maskable-512.png`, favicon `favicon-64.png`, iOS `apple-touch-icon.png` — đều sinh từ `cocon-icon-bg.png` (sửa logo thì sinh lại bằng sharp). `icon.png`/`cocon-icon.png` đã xoá. Mọi `*.png` trong `public/` đều bị Workbox precache → đừng để ảnh nặng ở đó.
- Kiểm tra: backend 211 pass, frontend 13 + lint 0 + build OK, Playwright e2e 10/10 (`npx playwright test`, mock API hoàn toàn — an toàn, không đụng prod).
- **Còn của user**: billing Gemini; Render always-on (N8b); thu hồi Sentry auth token, tắt Railway/`RUN_SCHEDULERS=false`, xoá Google key cũ; quyết định N10d; 1 truy vấn `pg_policies` xác nhận `users_self` đã mất.

### Đợt "sửa hết" N4–N25 (2026-11-13, Claude)
Chi tiết + phần còn mở trong IMPROVEMENTS.md. Gotcha mới cho AI làm sau:
- **Lỗi 500**: dùng `fail500(res, err, '<KHU VỰC>')` (`services/dbUtil.js`), đừng trả `error.message` cho client.
- **Truy vấn có thể > 1000 dòng**: bọc bằng `fetchAllRows(() => query.order(...))` — PostgREST cắt âm thầm ở 1000.
- **Khoá dò PIN / PIN yếu** nằm ở `services/loginLockout.js` (không còn trong routes/auth.js).
- **OTP** tắt mặc định (`OTP_ENABLED=true` mới bật) — code vẫn giữ nguyên.
- **Nháp thời tiết bị bỏ** = đổi `region` sang `wxx:…`, KHÔNG xoá dòng.
- **Gửi thông báo đặt lịch / duyệt nháp**: phải "nhận việc" bằng `UPDATE … WHERE sent_at IS NULL … select` trước khi `dispatchNotification`.
- **Vision**: `confidence: null`; mọi thống kê phải chịu được confidence null.
- **Test backend trên máy này**: chạy `cd <gốc repo> && cd backend && npm test`. Mở shell thẳng trong `backend` với ổ đĩa viết thường (`c:/…`) làm vitest không khớp mock → mọi file lỗi "supabaseUrl is required".
- **Việc user còn nợ** (cập nhật 2026-11-28): 2 migration đã áp; còn đọc log `[NET]` trên Render để chỉnh `TRUST_PROXY_HOPS`.

### Rà toàn bộ codebase — ghi nhận N1–N25 (2026-11-12, Claude)
Chi tiết N1–N25 trong IMPROVEMENTS.md (kèm SQL kiểm). Bốn mục nặng nhất:
- **N1 (ĐÃ SỬA)** `checkFAQ` nuốt câu hỏi nông nghiệp thật ("Hiện tại lúa…", "Chào Cò Con, lúa…", "… có đúng không?") → trả câu xã giao. Gotcha: `\b` của regex JS không dùng được với tiếng Việt — FAQ giờ dùng `faqWhole`/`faqHas` (ranh giới `\p{L}\p{N}`); thêm pattern FAQ mới thì dùng 2 helper này, đừng viết regex trần. `FOLLOWUP_RE` cũng đã chuyển sang ranh giới unicode (N19).
- **N2 (ĐÃ SỬA)** Thông báo đặt lịch trễ 7 tiếng (chuỗi `datetime-local` không múi giờ, server UTC). Giờ từ client không có múi giờ phải qua `parseScheduleAt()` (push.js) — mặc định UTC+7.
- **N3 (ĐÃ SỬA 2026-11-13, xác nhận trên prod)** prod còn `messages_source_check` → mọi câu trả lời source ngoài rag/llm/engineer (faq, qa_direct, *_cached…) KHÔNG được lưu. Giờ lưu câu trả lời phải qua `insertAnswerMessage()` (chat.js) — gặp CHECK thì lưu lại với source=null. Migration `20261113000000` gỡ constraint (user áp psql). Cùng đợt: `main.jsx` không reload ở lần đầu SW claim (N24).
- **N4 (ĐÃ SỬA)** "Lỗ hổng tri thức" + tab "Tin cậy thấp" luôn rỗng; `ragRate` bị thổi phồng.

### Render đã chạy + sửa luồng đăng nhập (2026-11-12, Claude)
- **Backend LIVE trên Render**: `https://cocon-backend.onrender.com` (`/health` ok). Vercel đã trỏ `VITE_API_URL` sang Render + `VITE_VAPID_PUBLIC_KEY` mới. Secret đã rotate: Google key, `JWT_SECRET`, cặp VAPID (tạo mới 2026-11-12); legacy JWT keys của Supabase đã tắt (key lộ trong git trả 401).
- **Còn của user**: thu hồi Sentry auth token (từng bị dán nhầm vào `SENTRY_DSN` → in ra log Render); tắt Railway hoặc `RUN_SCHEDULERS=false`; xoá Google key cũ.
- **Luồng đăng nhập/đăng ký** (`Login.jsx`, `api.js`, `auth.js`):
  - Lỗi gốc: interceptor 401 coi cả request KHÔNG mang token (đăng nhập sai PIN) là hết phiên → tải lại `/login`, thông báo lỗi không bao giờ hiện. Nay chỉ kết thúc phiên khi request có gửi token.
  - Nông dân: chỉ SĐT (ô chỉ nhận số) + PIN 6 số. Bỏ lựa chọn "mật khẩu chữ tài khoản cũ" (DB không còn nông dân nào cần; ai còn thì admin "Đặt lại PIN"). Đăng ký có nhập lại PIN + nút hiện/ẩn mã.
  - Ô đồng ý điều khoản chỉ hỏi lúc ĐĂNG KÝ, không chặn đăng nhập. Kỹ sư/admin: email + mật khẩu ≥ 8 ký tự (giữ nguyên, không hạ xuống PIN).
- **RAG**: LLM vẫn có lúc dùng mẫu từ chối "lạc đề" cho câu nông nghiệp tài liệu không phủ (vd "lúa bị đổ ngã") rồi bị cache → thêm `isWrongRefusal()`: câu có từ khoá nông nghiệp mà LLM từ chối → chuyển kỹ sư, không cache. Kho tri thức CHƯA có bài về lúa đổ ngã.

### ⚠️ Chuyển backend sang Render (2026-11-01, Claude)
- User quyết định dùng **Render** (có thể quay lại Railway làm dự phòng). Đã thêm `backend/Dockerfile`, `backend/.dockerignore`, `render.yaml` (Singapore, free, healthcheck `/health`), biến `RUN_SCHEDULERS` (máy dự phòng = `false`). Hướng dẫn deploy + rotate secret + failover: OPERATIONS.md mục 0/0b.
- **Railway bị sự cố lộ biến môi trường 2026-10-21** → mọi secret từng đặt trên Railway coi như lộ: rotate hết trước khi deploy Render (Google key tạo mới trong CÙNG project để giữ quyền gemini-2.5-*).
- Model Gemini: giữ `gemini-2.5-flash` (rẻ nhất, tắt được thinking, không deprecated). 3.x không tắt hẳn thinking được. `gemini-embedding-001` tắt ngày 2028-05-14 → cần chuyển `gemini-embedding-2` + re-embed trước đó.
- Docker Desktop có cài nhưng daemon chưa chạy → image CHƯA build thử local; build đầu tiên trên Render là lần kiểm tra.

### ⚠️ Trạng thái hạ tầng (2026-10-26)
- **Backend Railway ĐANG TẮT**: gói Railway hết hạn → domain `laudable-happiness-production-cdfb.up.railway.app` trả "Application not found". User sẽ gia hạn sau; khi chạy lại Railway tự deploy từ `master` (đã có mọi fix). Frontend Vercel vẫn chạy nhưng mọi API lỗi.
- **Việc user phải làm ở dashboard** (code không làm được): (1) Supabase → API Keys: tắt legacy keys / rotate JWT secret (service_role legacy từng lộ trong lịch sử git repo public); (2) áp migration `supabase/migrations/20261025000000_security_hardening.sql` (RLS + cột `tokens_valid_after`) rồi chạy các truy vấn kiểm tra ở cuối file; (3) tạo cặp VAPID mới (khoá cũ từng lộ).

### Đã làm 2026-10-26 — Claude: security audit (cloudflare/security-audit-skill) + sửa
Chi tiết L1–L14 trong IMPROVEMENTS.md. Skill cài ở `.claude/skills/security-audit` (validator `.cjs` không chạy được trên Windows vì thiếu O_NOFOLLOW — dùng shim gọi `validateDocument`). Gotcha mới:
- **Express 4 + async**: đã vá toàn cục ở `middleware/asyncErrors.js` (import đầu `index.js`) — lỗi handler async giờ tới error handler JSON. Đừng gỡ.
- **Thu hồi token**: đổi PIN/reset PIN/khoá tài khoản → gọi `revokeTokens(userId)`; chỗ mới đổi bí mật cũng phải gọi.
- **QA biên soạn**: luôn tạo nội dung bằng `buildQaContent(question, answer)` (rag.js), đừng tự ghép chuỗi "Câu hỏi:/Câu trả lời:".
- **register-phone** không còn gán PIN cho tài khoản có sẵn (409) → nông dân OTP cũ nhờ admin "Đặt lại PIN".
- Frontend không còn Supabase client (đã gỡ `services/supabase.js` + dependency).

### Đã làm gần đây (2026-10-25) — Claude: rà toàn bộ codebase
Chi tiết K1–K21 trong IMPROVEMENTS.md. Tóm tắt:
- **Deps:** backend 16 lỗ (1 critical) + frontend 17 → **0 vuln** (update trong semver, sharp 0.35.5). `@google/genai` 2.10→2.31 (không đổi API dùng).
- **Bảo mật:** chặn SSRF ở `/push/subscribe` (whitelist push service); hạ vai trò có hiệu lực ngay (Map vai trò staff); `register-phone` không còn mở khoá tài khoản bị khoá; khoá dò mật khẩu cho đăng nhập email; tự xoá tài khoản xoá cả SĐT/email/hash; JWT ghim HS256; error handler JSON + body 1MB; security header Vercel.
- **Bug logic lớn:** (1) QA biên soạn (crop_tags rỗng) vô hình với nông dân đã chọn cây → lọc cây chuyển sang JS (`searchChunks`); (2) câu nối bị cache theo chuỗi → trả nhầm ngữ cảnh người khác → bỏ qua cache; (3) giờ yên tĩnh lệch 7 tiếng (UTC); (4) "đã đọc" thông báo dùng chung cho mọi user; (5) insert hàng đợi kỹ sư / câu trả lời kỹ sư không kiểm lỗi.
- **Khác:** xoá cache khi tri thức đổi; LLM rỗng → kỹ sư; trần retry 30s; ảnh xoay theo EXIF; rò AudioContext ở STT; CI Node 22.
- Tests backend **158 pass** (+16), frontend 12, lint 0, build OK. Chưa chạy lại Playwright e2e.

### Đã làm 2026-07-02 → 07-09 (commit của user, chưa được ghi lúc đó)
- `2f9cfc6` SYSTEM_PROMPT: phân biệt "câu nông nghiệp tài liệu không có" (→ "hỏi kỹ sư") với câu lạc đề thật.
- `6ccbe2f` + `7e13015` `useSTT`: **ép MediaRecorder + STT server (`gemini-2.5-flash-lite`) cho MỌI trình duyệt** (`USE_WEB_SPEECH = false`) vì Web Speech trên Chrome lỗi im lặng. ⇒ STT giờ tốn quota Gemini với mọi người dùng.
- `13e7193` bộ tài liệu `docs/` (charter, SRS, architecture, DB, API, test plan, risk, deployment, UAT, hướng dẫn 4 vai trò, sơ đồ C4/ERD) + `backend/.env.example` + sửa lint frontend.

### Đã làm gần đây (2026-06-30)
- ✅ **Gate lạc đề — hạn chế đẩy kỹ sư** (Claude): SYSTEM_PROMPT đã xử câu lạc đề ở band confidence ≥ 0.5 (đi qua LLM → từ chối lịch sự, verify câu bóng đá sim 0.602 OK). NHƯNG câu lạc đề rơi **< 0.5** trước đó bị đẩy kỹ sư (phí công). Thêm `looksOffTopic()` ở nhánh `confidence < 0.5`: lạc đề rõ ràng (bóng đá/giải trí/chính trị...) → từ chối lịch sự (`source:'faq'` để frontend không gắn disclaimer/badge & không lọt knowledge-gaps), **0 quota** (token-match, KHÔNG gọi LLM). BẢO THỦ: chỉ từ chối khi khớp chủ đề ngoài NN **và** không có từ khoá NN nào → nghi ngờ vẫn đẩy kỹ sư. ⚠️ Dùng tokenize `\p{L}` chứ KHÔNG `\b` (chữ có dấu đ/ĩ/ố không phải word-char ASCII → `\b` trượt). Bỏ token mơ hồ 'quả' (trùng "kết quả"). +4 test (rag.test.js 142 pass), eval 8/8.
- ✅ **Rà "đạt chuẩn sản phẩm" 3 mảng** (Claude): (1) **Security review** toàn codebase — kết luận rất chắc (IDOR check khắp nơi, role-based, rate-limit nhiều tầng, bcrypt, denylist, PostgREST injection đã strip, 0 `dangerouslySetInnerHTML`). Vá **CSV formula injection** ở `/admin/users/export` (tên/ấp nông dân tự nhập, mở Excel chạy công thức → prefix `'`). Điểm nhỏ còn lại: route `/admin/sentry-test` thực ra unreachable (thiếu `verifyJWT` → 401), bucket `images` public-URL (ảnh sâu bệnh/cộng đồng ai có link đều xem được — path UUID khó đoán). (2) **Khung eval RAG** `backend/eval/` + `scripts/eval_rag.js` + `npm run eval`: chấm hành vi/từ khoá/LLM-judge, exit≠0 dưới ngưỡng (cổng regression). Dataset là MẪU — kỹ sư phải mở rộng `reference` + thêm case từ câu bị 👎. (3) **OPERATIONS.md** (runbook backup PITR/pg_dump + uptime monitor `/health` + quota Gemini) + thêm `healthcheckPath:/health` vào `railway.json`.
- ✅ **Verify thực tế** (Claude): migration `message_bookmarks` ĐÃ áp (PostgREST 200); `NODE_ENV=production` Railway ĐÃ set (`/health` trả env=production → Sentry backend bật). 2 file doc trước ghi "chưa áp/cần xác nhận" là CŨ — đã sửa.
- ✅ **Review + sửa lỗi đợt song song** (Claude rà code Antigravery thêm: quotaMonitor + e2e + integration test + consent Login): (1) `playwright.config.js` gây **4 lỗi lint `process` no-undef → CI frontend đỏ** → thêm block node-globals cho `*.config.js`+`tests/**` trong eslint flat config. (2) `tests/e2e/critical-path.spec.js` viết MÙ (endpoint bịa `/engineer/reply`, `/chat/transfer-engineer`; route `/engineer/chat/:id` sai; KHÔNG tick consent nên nút disabled) → **viết lại khớp code thật** (login-phone/login-email, route `/home`/`/engineer/queue`, tick `#consent`), `webServer` chỉ chạy frontend, **đã `npx playwright install chromium` + chạy thật: 3/3 PASS**. (3) `backend/test/integration/db_flow.test.js` GHI VÀO PROD (dùng `SUPABASE_SERVICE_KEY` prod) → đổi sang yêu cầu `RUN_DB_INTEGRATION=1`+`SUPABASE_TEST_URL/KEY` riêng, có chốt chặn nếu trùng URL prod → `npm test` giờ **skip an toàn** (138 pass + 2 skip). Thêm `test:e2e` script + gitignore rác Playwright.

### Đã làm gần đây (2026-06-29)
- ✅ **Realtime engineer queue → polling** (Claude): verify no-op (RLS chặn anon) rồi thay bằng polling ở Queue/Dashboard/WaitEngineer + gỡ helper chết. Lint 0 error, build OK.
- ✅ **Đợt hoàn thiện 5 phase** (Claude): (1) Nén ảnh client `utils/compressImage.js` (canvas ≤1280px JPEG, fallback file gốc) áp ImageUpload+Community. (2) Giảm bundle: `manualChunks` tách react/supabase/sentry/query + lazy-load trang nông dân phụ → entry **653KB→137KB** (gz 200→44). (3) **Test frontend** (vitest 4 + Testing Library, 12 test: compressImage/AnswerContent/WaitEngineer) + nối CI (`npm test`, node 22). (4) Security review: upload+auth đã chắc (userId từ JWT, isOwnSession, sharp re-encode); vá 2 lỗ high vite dev-server (`npm audit fix`, 0 vuln). (5) **Bookmark câu hữu ích** + **tìm sâu nội dung** lịch sử — xem mục Còn lại về migration.
- ✅ **MIGRATION ĐÃ ÁP** (verify 2026-06-30 qua PostgREST: `message_bookmarks` HTTP 200): `supabase/migrations/20260629000000_message_bookmarks.sql`. Nút "Lưu" (bookmark) hoạt động.

### Đã làm gần đây (2026-06-28)
- ✅ Migrate `@google/genai` + TẮT thinking (~1.8s), verify API thật — `d736363`, `6b1f0d6`.
- ✅ Gỡ HẲN langchain (generate + splitter tự viết `splitTextRecursive`) — `3fcda0b`.
- ✅ RAG hiểu câu nối/câu đế: `checkFAQ` bắt "vậy hả"/"ờ"; `contextualizeQuery` ghép chủ đề trước khi embed (fix lạc đề) — `db181d6`.
- ✅ Answer cache L2 DB (`answer_cache`, bền qua deploy, giảm 429) — `a087535`.
- ✅ Admin tải ảnh thông báo trực tiếp — `66d90c5`. Khép vòng 👍→QA + báo cáo bài ở feed — `add85bd`.
- ✅ Phóng cỡ chữ đọc `--read-scale` (không zoom cả trang) — `d56cb31`. Fix tràn Weather/Notif — `5383c53`. Chặn spam push + auto-reload SW — `f667c17`.
- ✅ G23/G24/Profile-toast; re-embed an toàn khi 429 + giảm nhiễu cảnh báo mưa — `8e41f79`.
- ✅ **B — Kỹ năng chẩn đoán**: SYSTEM_PROMPT ép HỎI NGƯỢC 1 câu / XÚI CHỤP ẢNH khi triệu chứng mơ hồ (vàng lá...), trả thẳng khi câu rõ. Verify API thật: mơ hồ→xúi ảnh, cụ thể→trả thuốc+liều.
- ✅ **Cron dọn ảnh**: `services/storageCleanup.js` xóa `pest-images/` > 30 ngày (mỗi 24h) + null `image_url` message tương ứng. KHÔNG đụng `community/`.
- ✅ **Sentry** (G15): backend `instrument.js` (init ĐẦU TIÊN — ESM hoist), frontend `main.jsx`. Gate production (`NODE_ENV==='production'` / `import.meta.env.PROD`), sampling 0.1, bỏ Replay. DSN qua `SENTRY_DSN`/`VITE_SENTRY_DSN` (fallback hardcode). ⚠️ Railway cần `NODE_ENV=production` thì backend mới bật.
- Tests **138/138 pass**.

### Còn lại
- ⬜ **OTP**: đổi provider (Twilio kém ở VN), giữ code hiện tại.
- ⬜ **A — QA differential** cho triệu chứng mơ hồ: nguyên nhân + dấu hiệu phân biệt + cách trị. ⚠️ LƯU Ý: prompt (B) chỉ tác động câu đi qua LLM; câu đã có **curated QA (qa_direct, sim≥0.80)** thì serve thẳng QA → muốn đổi hành vi phải SỬA QA đó (việc kỹ sư, nút "Soạn Hỏi–Đáp").
- ⬜ **Scale** (trần 1 replica): Redis (cache L1/rate-limit/lockout) + leader-election scheduler (advisory lock PG) + billing Gemini + index pgvector. L2 `answer_cache` đã sẵn cross-replica.
- ✅ **Realtime engineer queue** — ĐÃ VERIFY no-op + sửa (Claude, 2026-06-29): anon client (`auth.uid()`=NULL) + `engineer_queue` RLS bật không policy → Realtime bị chặn. Thay bằng polling (Queue 20s / Dashboard React Query 30s / WaitEngineer getMessages 12s, đều pause khi tab ẩn). Chi tiết ở IMPROVEMENTS.md.
- ✅ **Dọn ảnh chat sâu bệnh cũ** — đã có từ H15 (`storageCleanup.js`, cron 24h xoá `pest-images/` > 30 ngày); mục "chưa làm" cũ ở đây là lỗi thời.
- ⬜ **Billing Gemini** — STT giờ chạy server cho mọi trình duyệt + vision + RAG đều ăn quota free tier rất thấp → bật billing là cách triệt để duy nhất cho 429.

---

## 5. Quy ước khi AI cập nhật file này

1. Sau khi hoàn thành task quan trọng → thêm vào mục 4 ("Trạng thái hiện tại").
2. Nếu có quyết định kiến trúc mới → thêm vào mục 2 ("Memory items").
3. Giữ file ngắn gọn, tránh lặp lại nội dung đã có trong `CLAUDE.md` hoặc `IMPROVEMENTS.md`.
4. Ghi rõ AI nào thực hiện và ngày, ví dụ: `(Antigravity, 2026-06-28)`.
