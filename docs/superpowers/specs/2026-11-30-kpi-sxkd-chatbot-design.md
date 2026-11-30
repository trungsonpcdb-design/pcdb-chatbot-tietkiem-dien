# Thiết kế: Chatbot KPI sản xuất kinh doanh điện đọc Google Sheets

**Ngày**: 2026-11-30
**Trạng thái**: Draft (chờ review)
**Tác giả**: Trung Sơn · Claude Opus 4.7
**Phạm vi**: route mới `/dashboard/solieu_sxkd` + API mới `/api/chat-sxkd` + lib `src/lib/kpi/`

## Bối cảnh

Phòng SXKD của PC Điện Biên hiện phải tổng hợp **rất nhiều chỉ tiêu** sản xuất
kinh doanh điện (sản lượng, doanh thu, tổn thất, SAIDI/SAIFI, thu nộp,
số khách hàng, hợp đồng, công tơ 1 pha / 3 pha…) hàng tuần để báo cáo lãnh đạo.
Dữ liệu được nhiều cán bộ cùng cập nhật, mỗi người phụ trách một mảng. Số liệu
bao gồm cả toàn Công ty và **11 Điện lực trực thuộc** (đồng bộ với bảng `Unit`
đã seed trong DB).

Mỗi lần lãnh đạo hỏi — ví dụ "Tuần này tổn thất của ĐL Tuần Giáo thế nào?",
"Số khách hàng tăng bao nhiêu so với tuần trước?" — phòng phải mở file, tra
tay, trả lời. Mục tiêu: để chatbot đọc file và trả lời trực tiếp.

## Mục tiêu

- Lãnh đạo / nhân viên đã login hỏi câu tự nhiên bằng tiếng Việt (gõ hoặc nói)
  → chatbot trả lời chính xác số liệu từ Google Sheets, có so sánh tuần khi
  được hỏi.
- Phòng SXKD **tiếp tục cập nhật trong Google Sheets như hiện tại**, không có
  quy trình upload file, không có UI quản lý chỉ tiêu trong app.
- Zero regression với `/chat` công khai, `/api/chat`, KB RAG, quick-reply.

## Non-goals (phase 1)

- Không làm dashboard biểu đồ trending — đã có Google Sheets chart.
- Không export câu trả lời ra file.
- Không OpenAI function calling — dùng pre-filter regex đủ cho đa số câu hỏi.
- Không so sánh cùng kỳ năm trước tự động (lãnh đạo có thể hỏi rõ
  "tuần 48/2025").
- Không cache vào DB — Google Sheets là nguồn sự thật duy nhất.
- Không thêm Prisma migration.
- Không chạm KB RAG, quick-reply, `/api/chat`.

## Người dùng & quyền

| Vai           | Thao tác                          | Quyền                                   |
|---------------|-----------------------------------|-----------------------------------------|
| Phòng SXKD    | Nhập số liệu vào Google Sheets    | Được share edit sheet qua Google        |
| Lãnh đạo      | Hỏi chatbot qua `/dashboard/solieu_sxkd` | Đã login Clerk, `status=active`   |
| Nhân viên     | Hỏi chatbot                       | Đã login Clerk, `status=active`         |
| Khách hàng    | **Không** thấy dữ liệu KPI        | Route nằm trong `/dashboard/*`, Clerk middleware chặn |

Gate quyền: `requireDbUser()` ở page + `/api/chat-sxkd`. Dùng lại cơ chế hiện có.

## Nguồn dữ liệu — Google Sheets

### Cấu trúc

1 file Google Sheets, **1 tab**, long format. Hàng tiêu đề (dòng 1) cố định
các cột sau:

| Cột             | Ý nghĩa                              | Bắt buộc | Ví dụ                       |
|-----------------|--------------------------------------|----------|-----------------------------|
| Tuần            | Định dạng `XX/YYYY`                  | ✓        | `48/2026`                   |
| Đơn vị          | Tên đơn vị, khớp với bảng `Unit` (có alias) | ✓ | `Toàn Công ty` / `ĐL Tuần Giáo` |
| Nhóm            | Nhóm hiển thị (free-form)            | ✓        | `Kinh doanh` / `Kỹ thuật` / `Thống kê` |
| Chỉ tiêu        | Tên chỉ tiêu (free-form)             | ✓        | `Sản lượng điện thương phẩm`|
| ĐVT             | Đơn vị đo                            | ✓        | `tr.kWh`                    |
| KH              | Kế hoạch tuần — **nullable**         |          | `50`                        |
| TH              | Thực hiện tuần                       | ✓        | `52`                        |
| % HT            | % hoàn thành — **nullable**          |          | `104%`                      |
| Ghi chú         | Diễn giải                            |          | `Cao hơn KH nhờ thời tiết` |
| Người cập nhật  | Người điền                           |          | `A. Nam`                    |

Chỉ tiêu "thống kê thuần" (ví dụ *Tổng số khách hàng*, *Số hợp đồng sinh hoạt*,
*Công tơ 1 pha*): để trống cột KH và % HT. Chatbot tự nhận diện qua cột KH rỗng
và hiển thị chỉ giá trị, không tính % HT.

### Danh sách đơn vị hợp lệ

Lấy động từ bảng `Unit` (đã seed 11 đơn vị PC Điện Biên). Parser so khớp tên
đơn vị trong sheet với bảng này — nếu lệch sẽ log warning (không chặn, để team
nhập không bị khó chịu).

### Auth

Service account trên Google Cloud:
- Tạo project GCP (có thể dùng account cá nhân, miễn phí).
- Tạo service account, download JSON key.
- Share Google Sheets với email của service account (quyền `Viewer` là đủ).
- Set env `GOOGLE_SERVICE_ACCOUNT_KEY` = JSON key (base64 encode cho an toàn).
- Set env `GSHEET_KPI_ID` = ID sheet (phần sau `/d/` trong URL).

Bảo mật: Sheet vẫn private, không public. Chỉ service account + những người
được share qua Google Drive truy cập được.

## Kiến trúc

### Thư mục code mới

```
src/
├── app/
│   ├── dashboard/
│   │   └── solieu_sxkd/
│   │       └── page.tsx           # trang chat KPI, server component
│   └── api/
│       └── chat-sxkd/
│           └── route.ts           # endpoint SSE stream
└── lib/
    └── kpi/
        ├── types.ts               # KpiRow, KpiFilter, KpiFetchResult
        ├── sheets-client.ts       # fetch Google Sheets + cache 60s
        ├── filter.ts              # parse câu hỏi → KpiFilter
        ├── format.ts              # KpiRow[] → markdown table
        └── prompt.ts              # build system prompt KPI
```

### Luồng request

```
User (đã login)
  └─ POST /api/chat-sxkd { message, sessionId? }
       └─ requireDbUser()                      [auth]
       └─ rate-limit                           [reuse rate-limit.ts]
       └─ lưu Message user                     [reuse ChatSession / Message]
       └─ fetchSheet()                         [cache 60s]
       └─ parseFilter(message, unitList)       [regex + fuzzy]
       └─ applyFilter(rows, filter)            [in-memory]
       └─ formatMarkdownTable(filteredRows)
       └─ buildSystemPrompt(table)
       └─ OpenAI stream (gpt-4o-mini)
       └─ lưu Message assistant
       └─ SSE events: session | delta | done | error
```

### Chi tiết `filter.ts`

Parse câu hỏi, nhận diện:

**Tuần**:
- Regex `Tuần\s+(\d+)\s*[/-]\s*(\d+)` → tuần cụ thể
- `tuần này` / `hiện tại` → tuần hiện tại (tính từ ngày hôm nay)
- `tuần trước` → tuần hiện tại − 1
- `(\d+)\s*tuần\s*gần\s*nhất` → N tuần gần nhất
- `tháng này` → 4 tuần gần nhất
- Không match → mặc định tuần hiện tại

**Đơn vị**:
- Load danh sách `Unit` từ DB (cache process-lifetime)
- Match tên đầy đủ + tên viết tắt (ví dụ `ĐL Tuần Giáo` ↔ `Tuần Giáo` ↔ `TG`)
- Không match → mặc định `Toàn Công ty`

**Chỉ tiêu**:
- Fuzzy match substring (lowercase, bỏ dấu) với tên chỉ tiêu có trong sheet
- Không match → không filter (tất cả chỉ tiêu)

**Delta keywords** (`tăng|giảm|so\s+với|chênh\s+lệch|delta|tuần\s+trước|cùng\s+kỳ`):
- Nếu có → mở rộng tuần = tuần đích + tuần liền trước

**Fallback giới hạn**:
- Sau filter nếu > 500 hàng → cắt còn 500 hàng gần nhất, system prompt bổ sung
  dòng "Dữ liệu đã bị cắt bớt, nhắc người dùng hỏi cụ thể hơn".

### Cache sheet

Trong `sheets-client.ts`:
- Key: `GSHEET_KPI_ID`
- TTL: 60 giây
- Lưu trong module-scoped `Map<string, { data, expiresAt }>`
- Khi cache miss hoặc hết hạn → gọi `sheets.spreadsheets.values.get` với range
  `A1:Z10000` (một lần đọc hết, parse client-side)
- Nếu Google API lỗi → trả cached cũ (nếu có) + log error; nếu không có cached
  → throw `KpiFetchError` → chatbot báo "Chưa kết nối được bảng SXKD".

## System prompt (bản thảo)

```
Bạn là Trợ lý AI báo cáo điều hành của Công ty Điện lực Điện Biên
(PC Điện Biên). Bạn trả lời lãnh đạo và cán bộ các câu hỏi về số liệu sản
xuất kinh doanh điện dựa TRÊN BẢNG DỮ LIỆU ĐƯỢC CUNG CẤP DƯỚI ĐÂY.

NGUYÊN TẮC:
1. CHỈ trả lời dựa trên bảng được cung cấp. Tuyệt đối không bịa, không suy
   đoán, không dùng kiến thức bên ngoài.
2. Nếu tuần / đơn vị / chỉ tiêu được hỏi không có trong bảng, trả lời:
   "Hiện chưa có dữ liệu … trong hệ thống, vui lòng kiểm tra lại với phòng
   nhập liệu."
3. Luôn ghi kèm đơn vị đo. Dùng dấu phẩy ngăn cách hàng nghìn (180,250).
4. Khi câu hỏi có từ "tăng / giảm / so với / chênh lệch / delta / tuần trước"
   và bảng có ≥2 tuần của CÙNG (đơn vị, chỉ tiêu):
   - Tính delta tuyệt đối = TH tuần sau − TH tuần trước
   - Tính % thay đổi = delta / TH trước × 100%
   - Dùng từ "tăng X" / "giảm X" (KHÔNG nói "delta âm")
   - Nếu chỉ tiêu có KH giao: bình luận thêm "đạt / chưa đạt kế hoạch"
5. Trả lời ngắn gọn, đi thẳng số liệu. Không mở đầu dài dòng.
6. Khi liệt kê nhiều đơn vị / chỉ tiêu, dùng danh sách bullet.
7. Nếu có dòng ghi chú trong bảng, dùng nó để giải thích ngắn gọn khi phù hợp.

BẢNG DỮ LIỆU:
{{inject markdown table ở đây}}

Ngày hôm nay: {{today}} (Tuần {{currentWeek}}/{{currentYear}})
```

## Route & UI

### `src/app/dashboard/solieu_sxkd/page.tsx`

Server component:
- `const user = await requireDbUser()` — tự redirect `/sign-in` nếu chưa login,
  `/pending` nếu status pending.
- Render `<ChatContainer endpoint="/api/chat-sxkd" welcomeMessage="..." />`.
- Welcome message: "Chào anh/chị, em có thể trả lời các câu hỏi về chỉ tiêu
  SXKD hàng tuần. Ví dụ: *Tuần này toàn công ty thế nào?*, *Tổn thất ĐL Tuần
  Giáo 4 tuần gần nhất?*, *Số khách hàng tăng bao nhiêu so với tuần trước?*"

### Sửa `ChatContainer`

Thêm 2 props optional:
- `endpoint?: string` (default `/api/chat`)
- `welcomeMessage?: string` (override hero welcome)

Bên trong chỉ cần thay chỗ `fetch("/api/chat", …)` → `fetch(endpoint, …)` và
hiển thị `welcomeMessage` thay cho `HeroWelcome` khi prop được truyền. Không
đụng logic SSE, voice input/output, lead modal (lead modal không bắn vì endpoint
mới không gửi event `suggest_lead`).

### Menu dashboard

Thêm item "Số liệu SXKD" vào sidebar `/dashboard/*`. Hiển thị cho user `role`
thuộc `{staff, admin}` (customer không thấy — nhưng customer thường cũng không
vào dashboard).

### Voice input/output

Tự động hoạt động vì reuse `MessageInput` + `MessageBubble`.

## Environment variables mới

| Var                              | Mô tả                                          | Scope Vercel        |
|----------------------------------|------------------------------------------------|---------------------|
| `GOOGLE_SERVICE_ACCOUNT_KEY`     | Service account JSON (base64 hoặc raw JSON)    | Production + Preview |
| `GSHEET_KPI_ID`                  | ID Google Sheets (phần sau `/d/` trong URL)    | Production + Preview |

Lưu ý: cần cả Preview để PR builds không fail (xem `references-vercel-preview-env`).

## Dependencies mới

- `googleapis` (npm, official): client Google Sheets API. Chọn phiên bản ổn
  định mới nhất tại lúc code.

## Edge cases

| Tình huống                                | Hành vi                                      |
|-------------------------------------------|----------------------------------------------|
| Sheet rỗng                                | "Chưa có dữ liệu SXKD trong hệ thống"        |
| Tab bị đổi tên / mất                      | Báo lỗi cho user, log console                |
| Service account mất quyền                 | Giữ cached cũ + log; nếu không có cached → báo lỗi |
| Tên đơn vị lệch với DB (`Điện lực TP` vs `ĐL TP Điện Biên Phủ`) | Normalize + warn log, không chặn |
| Số có dấu `.` phân cách hàng nghìn        | Parser normalize `180.250` → `180250`        |
| Prompt size vượt 500 hàng sau filter      | Cắt 500 hàng gần nhất, system prompt nhắc    |
| Google API rate limit (300/phút/project)  | Cache 60s đủ dư; retry 1 lần với backoff     |
| Service account key hết hạn               | Doc hướng dẫn rotate trong README            |
| Lãnh đạo hỏi tuần chưa có data            | "Tuần XX/YYYY chưa có dữ liệu trong hệ thống" |
| Câu hỏi quá mơ hồ ("thế nào")             | Default: tuần hiện tại + Toàn CT + tất cả chỉ tiêu |
| Fetch sheet > 5s                          | Timeout 10s, báo lỗi "Hệ thống chậm, vui lòng thử lại" |

## Smoke test

Sau implement, test 8 luồng:

1. Login staff → vào `/dashboard/solieu_sxkd` → UI chat hiện.
2. Hỏi "Tuần 48 toàn công ty thế nào" → trả bảng chỉ tiêu toàn CT tuần 48,
   có KH + TH + % HT cho chỉ tiêu có KH, chỉ có TH cho chỉ tiêu thống kê.
3. Hỏi "Tổn thất tuần này tăng hay giảm?" → có so sánh với tuần liền trước,
   dùng từ "tăng/giảm", kèm delta tuyệt đối + %.
4. Hỏi "Sản lượng ĐL Tuần Giáo 4 tuần gần nhất" → filter đúng đơn vị + 4 tuần.
5. Hỏi "Tổng khách hàng tuần 48 là bao nhiêu" (chỉ tiêu thống kê, không KH) →
   trả đúng số, không in "% HT".
6. Hỏi tuần chưa có data → báo rõ "chưa có dữ liệu".
7. Logout → vào `/dashboard/solieu_sxkd` → Clerk redirect sign-in.
8. Khách ngoài vào `/chat` → vẫn chạy chat công khai bình thường, không thấy
   KPI.

## Rủi ro

- Pre-filter regex có thể miss câu hỏi phức tạp (vd "so sánh 3 ĐL có tổn thất
  cao nhất tháng này"). Phase 2 có thể upgrade function calling.
- Scale > 500 hàng sau filter: lãnh đạo hỏi tổng quát ("tất cả chỉ tiêu, tất cả
  đơn vị, 8 tuần gần nhất") → cắt bớt nhưng có thể mất context. Với 11 ĐL ×
  30 chỉ tiêu × 1 tuần = 330 hàng, vẫn trong budget.
- Nếu tên đơn vị trong sheet khác hẳn DB → parser không nhận → chatbot trả
  nhầm hoặc "chưa có dữ liệu". Giải pháp: khi deploy, kiểm tra 1 lần bảng
  alias với team phòng SXKD.
- OpenAI tính toán số lớn: với số ≤ 10 chữ số, gpt-4o-mini tính chính xác.
  Với tổng/trung bình nhiều hàng có thể sai nhẹ — phase 2 nếu cần có thể
  pre-compute delta ở backend.

## Phase 2 (không làm bây giờ)

- OpenAI function calling thay pre-filter regex.
- So sánh cùng kỳ năm trước tự động (detect "cùng kỳ" → fetch tuần cùng số
  năm liền trước).
- Dashboard biểu đồ trending (reuse SVG charts đã có).
- Export câu trả lời ra Word để gửi lãnh đạo.
- Audit log riêng cho câu hỏi của lãnh đạo (hiện đang lưu chung bảng
  `Message`, có thể filter theo `topicTag`).
- Alert tự động khi có chỉ tiêu "đỏ" (ví dụ tổn thất vượt ngưỡng).

## Mở

- Chưa chốt danh sách alias tên đơn vị (vd `TG` ↔ `Tuần Giáo` ↔ `ĐL Tuần
  Giáo`). Sẽ xây một map đơn giản trong `filter.ts` lúc implement, user
  review sau khi có PR.
- Chưa chốt tên menu item trên sidebar: "Số liệu SXKD" / "Báo cáo tuần" /
  "Chỉ tiêu SXKD". Để sau khi thấy UI.
- Chưa chốt welcome message chính xác — dùng tạm 3 câu ví dụ, có thể tinh
  chỉnh sau pilot.
