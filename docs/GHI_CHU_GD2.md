# Restaurant Management System

Trạng thái: **Giai đoạn 2/8** (cơ sở dữ liệu, bảo mật, khung backend).

## Cần chuẩn bị
- Node.js **22 trở lên** (`node -v`). Đề bài ghi ≥ 18, nhưng thư viện Supabase đã ngừng hỗ trợ 18 và 20.
- Tài khoản Supabase.

## Bước 1. Tạo project Supabase
Vào supabase.com, chọn New project, chọn vùng Singapore, lưu mật khẩu database ở nơi an toàn.

## Bước 2. Chạy SQL
Mở **SQL Editor**, dán và Run **lần lượt đúng thứ tự**, mỗi file một lần:

1. `database/schema.sql` - bảng, enum, index
2. `database/functions.sql` - trigger, tạo đơn, đổi trạng thái, thanh toán, in bill
3. `database/policies.sql` - GRANT, RLS, Realtime
4. `database/storage.sql` - kho ảnh món
5. `database/seed.sql` - cấu hình rỗng ban đầu

File 1-3 chạy trong transaction: lỗi giữa chừng thì không có gì được tạo, sửa xong chạy lại.
Chỉ chạy trên project mới.

## Bước 3. Cấu hình Authentication
Trong phần **Authentication**, tắt **Allow new users to sign up**.

## Bước 4. Biến môi trường
```bash
cp .env.example backend/.env
```
Điền `SUPABASE_URL` và hai key lấy ở **Project Settings > API Keys** (publishable và secret).
Đây là tên mới của `anon` và `service_role`; Supabase sẽ bỏ kiểu cũ vào cuối 2026.

## Bước 5. Chạy
```bash
cd backend
npm install
npm run create-owner -- ban@email.com "Tên Chủ Quán"
npm run verify      # mọi dòng phải ĐẠT
npm run dev
```
Mở http://localhost:3000/api/health, phải thấy `"database":"up"`.

## Lỗi hay gặp
| Hiện tượng | Cách xử lý |
|---|---|
| `Biến môi trường thiếu hoặc sai` | Kiểm tra file `backend/.env` |
| `permission denied for table ...` ở backend | Chưa chạy `policies.sql`, hoặc đang điền nhầm publishable key vào `SUPABASE_SECRET_KEY` |
| `type ... already exists` | SQL đã chạy rồi, không chạy lại |

## Sơ đồ quan hệ
```mermaid
erDiagram
  categories ||--o{ products : "chứa"
  dining_tables ||--o{ orders : "có"
  orders ||--|{ order_items : "gồm"
  products ||--|{ product_variants : "có size"
  product_variants ||--o{ order_items : "được gọi"
  profiles ||--o{ audit_logs : "ghi"
  orders ||--o{ payments : "thanh toán"
  orders ||--o{ order_events : "lịch sử"
  orders ||--o{ bill_prints : "in bill"
  orders ||--o{ telegram_logs : "thông báo"
  profiles ||--o{ orders : "tạo hộ"
  profiles ||--o{ payments : "xác nhận"
  profiles ||--o{ order_events : "thao tác"
  profiles ||--o{ bill_prints : "in"
  settings
  telegram_recipients
```

## Phân quyền ở database
| | Khách | STAFF | OWNER | Backend |
|---|---|---|---|---|
| Danh mục, món | xem món đang bật | xem | xem, thêm, sửa | toàn quyền |
| Bàn (trừ qr_token) | không | xem | xem, sửa | toàn quyền |
| Đơn, món trong đơn, tiền, lịch sử, bill | không | xem | xem | toàn quyền |
| Cấu hình | không | thông tin quán, ngân hàng | xem, thêm, sửa | toàn quyền |
| Telegram | không | không | quản lý người nhận, xem log | toàn quyền |

## Khác với đề bài (có chủ đích)
1. **Không ai ghi thẳng vào đơn/thanh toán từ trình duyệt**, kể cả OWNER. RLS không chặn được việc sửa từng cột hay nhảy cóc trạng thái, nên mọi thay đổi đi qua backend.
2. **Trang theo dõi của khách hỏi lại API mỗi 5 giây**, không dùng Realtime.
3. Thêm hàm `change_order_status`, `confirm_payment`, `record_bill_print` để đổi dữ liệu và ghi lịch sử trong cùng một transaction.
4. Chuyển khoản tạo payment `pending`, tiền mặt tạo `unpaid` (mục 6.7 và 9.16 của đề nói khác nhau).
5. Bật Realtime thêm cho `dining_tables` để xem trạng thái bàn (mục 6.5).

## Test SQL trên PostgreSQL cục bộ (tùy chọn)
Trên một database trống, chạy bằng `psql -v ON_ERROR_STOP=1 -f`:
`tests/supabase_shim.sql`, `schema.sql`, `functions.sql`, `policies.sql`, `seed.sql`, `tests/test.sql`
(đường dẫn tính từ thư mục `database/`). Không chạy shim và test trên Supabase thật.
