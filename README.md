# Hệ thống quản lý quán ăn và gọi món bằng QR

Khách quét QR trên bàn (hoặc đặt mang về) để gọi món. Nhân viên nhận đơn theo thời gian thực, xử lý, thu tiền, in bill. Chủ quán xem doanh thu và quản lý thực đơn, bàn, nhân viên.

Tài liệu yêu cầu gốc: `MASTER_PROMPT_V3.md`. Danh sách kiểm thử: `docs/TEST_CHECKLIST.md`. Tình trạng chức năng: `docs/CHECKLIST_CHUC_NANG.md` (lập trước khi gộp).

> **Chưa chạy thật được:** backend API (GĐ3) và phần lớn giao diện admin (GĐ5) chưa làm.

## 1. Kiến trúc

```
Khách (điện thoại) ──┐                          ┌── Supabase (PostgreSQL, Auth, Storage, Realtime)
Admin (trình duyệt) ─┼─► Frontend tĩnh (Vercel) │
                     └─► Backend Express (Render) ─┤
                              │                    └── Telegram Bot API
                              └─ cron mỗi phút: gửi lại tin Telegram lỗi
```

- Mọi thao tác **ghi** đều đi qua backend. Backend dùng secret key và tự đọc giá từ database.
- Đặt đơn chạy trong một transaction (`create_order`, PL/pgSQL). Có idempotency qua `client_request_id`.
- Khách theo dõi đơn bằng polling 5 giây. Chỉ admin dùng Supabase Realtime (cần publishable key + JWT nhân viên).

## 2. Yêu cầu
- Node.js 22 trở lên
- Tài khoản Supabase, Render, Vercel (hoặc Render Static) và Telegram
- Git

## 3. Chạy ở máy local

### 3.1. Tạo Supabase project
1. Vào supabase.com, tạo project mới (chọn region gần Việt Nam, ví dụ Singapore).
2. Vào **SQL Editor**, chạy lần lượt (đúng thứ tự), mỗi file một lần:
   `schema.sql`, `functions.sql`, `policies.sql`, `storage.sql`, `seed.sql`, `reports.sql` (đều trong `database/`).
3. Realtime và bucket ảnh đã được các file SQL tạo sẵn.
4. **Authentication > Sign In / Providers > Email**: tắt "Allow new users to sign up" (hệ thống không cho tự đăng ký).
5. Lấy `Project URL`, publishable key và secret key ở **Project Settings > API Keys**.

### 3.2. Tạo tài khoản OWNER đầu tiên
Sau khi điền `backend/.env` (mục 3.3):
```bash
cd backend
npm install
npm run create-owner -- ban@email.com "Tên Chủ Quán"
npm run verify
```

### 3.3. Backend
```bash
cd backend
npm install
cp ../.env.example .env      # rồi điền giá trị thật
npm run dev
```
Kiểm tra: mở `http://localhost:3000/api/health`.

### 3.4. Frontend
Sửa `frontend/shared/js/config.js`: `API_BASE` (không có `/api` ở cuối). Mở thư mục `frontend` bằng Live Server.
- Khách: `frontend/customer/index.html?t=<qr_token>`
- Admin: `frontend/admin/index.html`

`FRONTEND_ORIGIN` trong `.env` phải trùng đúng origin Live Server (ví dụ `http://127.0.0.1:5500`), nếu không trình duyệt báo lỗi CORS.

### 3.5. Telegram
1. Chat với `@BotFather`, tạo bot, lấy token, điền `TELEGRAM_BOT_TOKEN`.
2. Mỗi người nhận phải **mở bot và bấm Start** trước, nếu không bot không nhắn được.
3. Lấy `chat_id` (nhắn cho `@userinfobot`, hoặc gọi `https://api.telegram.org/bot<TOKEN>/getUpdates` sau khi nhắn bot).
4. Vào admin > **Cấu hình**, thêm `chat_id`, bấm **Gửi thử**.

## 4. Kiểm thử

### 4.1. Test tự động (smoke test)
Chạy khi backend đang chạy. Test tạo đơn thật nên hãy dùng database dev/staging.
```bash
cd backend
API_BASE=http://localhost:3000 \
TABLE_TOKEN=<qr_token của 1 bàn> \
OWNER_EMAIL=ban@example.com OWNER_PASSWORD='***' \
node --test tests/smoke.test.js
```
Tuỳ chọn: `STAFF_EMAIL`/`STAFF_PASSWORD` để test phân quyền; `RUN_RATE_LIMIT=1` để test khóa đăng nhập (sẽ khóa IP của bạn khoảng 5 phút).

Script kiểm tra: giá do server tính, idempotency, mã đơn, validate SĐT, không lộ PII ở `track`, API admin cần token, state machine, hủy cần lý do, STAFF bị chặn ở API của OWNER.

### 4.2. Test thủ công
Làm theo `docs/TEST_CHECKLIST.md` trên điện thoại thật trước khi mở bán.

## 5. Triển khai

Thứ tự: Supabase, rồi Backend, rồi Frontend, rồi quay lại cập nhật CORS và URL.

### 5.1. Supabase (production)
Nên tạo project **riêng** cho production, chạy lại các file SQL ở mục 3.1 và tạo OWNER ở mục 3.2. Bật backup tự động (gói Pro có daily backup).

### 5.2. Backend lên Render
1. Đẩy code lên GitHub (kiểm tra `.env` không bị commit).
2. Render > **New > Blueprint**, chọn repo. Render đọc `render.yaml`.
3. Điền các biến bí mật trong Dashboard:
   - `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`
   - `TELEGRAM_BOT_TOKEN`
   - `FRONTEND_ORIGIN`: tạm để trống hoặc điền sau khi có domain frontend
   - `CUSTOMER_BASE_URL`: URL trang khách, dùng để tạo nội dung QR
4. Deploy xong, kiểm tra `https://<ten>.onrender.com/api/health`.

> **Quan trọng:** gói Free của Render tự ngủ sau 15 phút không có request. Khi ngủ, cron gửi lại Telegram **không chạy** và request đầu tiên rất chậm. Dùng gói trả phí, hoặc ít nhất gắn UptimeRobot ping `/api/health` mỗi 5 phút.

### 5.3. Frontend lên Vercel
1. Vercel > **Add New Project**, chọn repo, đặt **Root Directory = `frontend`**, Framework Preset = Other, không cần build.
2. Trước khi deploy, sửa `frontend/shared/js/config.js` thành `API_BASE` của Render (https).
3. Deploy, được domain dạng `https://ten-quan.vercel.app`.

### 5.4. Nối các phần với nhau
1. Render: đặt `FRONTEND_ORIGIN=https://ten-quan.vercel.app` (không có `/` cuối) và `CUSTOMER_BASE_URL=https://ten-quan.vercel.app/customer/index.html`. Render sẽ tự deploy lại.
2. Vào admin, trang **Bàn**: với mỗi bàn bấm **Tải QR**, in và dán lên bàn. QR cũ tạo lúc local trỏ về `localhost` nên phải tải lại.
3. Nếu CSP của backend chặn Chart.js, kiểm tra `script-src` có `https://cdn.jsdelivr.net` (đã có trong spec).

### 5.5. Trước khi mở bán
- Chạy toàn bộ `docs/TEST_CHECKLIST.md` trên bản production.
- Nhập thông tin quán, ngân hàng, người nhận Telegram ở trang **Cấu hình**; kiểm tra STK ngân hàng hai lần.
- Tạo tài khoản cho nhân viên, đưa mật khẩu tạm và nhắc đổi.
- In thử một bill 80mm trên máy in thật (chỉnh lề và khổ giấy trong hộp thoại in của trình duyệt).

## 6. Vận hành

| Việc | Cách làm |
|---|---|
| Nhân viên nghỉ việc | Admin > Nhân viên > **Khóa** (không xóa, để giữ lịch sử) |
| QR bị lộ hoặc bị phá | Admin > Bàn > **Đổi mã QR**, in và dán lại |
| Đơn chuyển khoản | Kiểm tra app ngân hàng, rồi bấm **Xác nhận đã thu**. Hệ thống không tự đối soát |
| Tin Telegram lỗi | Cron tự thử lại tối đa 3 lần; sau đó gửi tay ở Cấu hình > Log Telegram |
| Lộ khóa | Supabase: đổi (rotate) secret/publishable key; Telegram: `/revoke` ở BotFather; cập nhật lại trên Render rồi redeploy |
| Sao lưu | Bật backup Supabase; thỉnh thoảng xuất CSV đơn hàng từ Dashboard |

## 7. Xử lý sự cố thường gặp

| Triệu chứng | Nguyên nhân thường gặp |
|---|---|
| Lỗi CORS trong Console | `FRONTEND_ORIGIN` sai (thừa `/` cuối, sai http/https, sai cổng) |
| Admin bị đẩy về trang đăng nhập liên tục | Backend thiếu `POST /api/auth/refresh`, hoặc đồng hồ máy lệch quá nhiều |
| Đơn mới không tự hiện ở admin | Bảng chưa nằm trong publication `supabase_realtime`; sai publishable key trong `config.js`; thiếu policy SELECT cho `authenticated` |
| Khách quét QR báo token sai | Bàn bị tắt, hoặc đã đổi mã QR; hoặc QR in từ môi trường local |
| Không nhận tin Telegram | Người nhận chưa bấm Start với bot; sai `chat_id`; sai token. Xem log ở Cấu hình |
| Request đầu tiên rất chậm | Render gói Free đang "ngủ" |
| Ảnh món không hiện | Bucket `product-images` chưa để Public |
| Lỗi `PRODUCT_UNAVAILABLE` khi đặt | Món vừa bị ẩn hoặc hết: khách xóa món đó rồi đặt lại (đúng thiết kế) |

## 8. Cấu trúc thư mục

```
restaurant-ordering/
├── frontend/
│   ├── customer/        # index.html, takeaway.html, track.html
│   ├── admin/           # login, orders, dashboard, products, tables, staff, settings
│   ├── shared/          # config.js và mã dùng chung
│   └── vercel.json
├── backend/
│   ├── routes/ controllers/ services/ middleware/ config/ utils/
│   ├── cron/telegramRetry.js
│   ├── tests/smoke.test.js
│   └── server.js
├── database/            # 6 file SQL + tests/
├── docs/TEST_CHECKLIST.md
├── render.yaml
├── .env.example
└── README.md
```

## 9. Quản lý nhân viên (Phase 4)

- Mở **Admin > Nhân viên** bằng tài khoản OWNER.
- Tạo tài khoản mới bằng email và mật khẩu tạm (tối thiểu 8 ký tự); tài khoản mới luôn có vai trò STAFF.
- Có thể sửa họ tên/số điện thoại, đổi vai trò OWNER/STAFF, khóa/mở khóa và đặt lại mật khẩu cho nhân viên.
- Tài khoản bị khóa không thể đăng nhập hoặc gọi API admin; không xóa tài khoản để giữ lịch sử đơn và nhật ký.
- Không thể tự khóa/tự hạ quyền tài khoản đang đăng nhập hoặc khóa chủ quán hoạt động cuối cùng.
- Mật khẩu tạm chỉ được gửi qua kết nối API và không lưu vào hồ sơ; chủ quán cần chuyển cho nhân viên qua kênh riêng.
- Phase này chưa chạy tích hợp Supabase staging; cần kiểm tra tạo user, đồng bộ hồ sơ và quyền OWNER trước khi vận hành thật.

## 10. Ngoài phạm vi hiện tại
Topping, nhiều chi nhánh, tự động đối soát chuyển khoản, quy trình trả hàng sau khi đơn `completed`.
