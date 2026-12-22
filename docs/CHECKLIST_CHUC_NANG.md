# BẢNG CHỨC NĂNG VÀ KẾT QUẢ KIỂM TRA (đối chiếu Master Prompt V3)

> **Cập nhật 22/12/2026 – PR #1:** tài liệu bên dưới là ảnh chụp đánh giá trước khi tích hợp. Trên nhánh `fix/complete-system-integration` đã bổ sung core API, API quản trị OWNER, các trang Admin đơn hàng/thực đơn/bàn/nhân viên/cấu hình, migrations thanh toán và CI kiểm tra cú pháp. Chưa đánh dấu các hạng mục này là kiểm thử thực tế đạt; cần chạy smoke test với Supabase staging và kiểm thử thao tác trên trình duyệt/điện thoại.

Ngày kiểm tra: 21/12/2026. Cách kiểm tra: đọc code trong 5 file zip và README đã gửi. **Chưa chạy** code, nên mục "Có" nghĩa là có code, chưa chắc chạy đúng.

Ký hiệu: ✅ Có và khớp spec · ⚠️ Có nhưng lệch hoặc sẽ lỗi · ❌ Chưa có

## 0. Kết luận nhanh

| Giai đoạn | Kết quả | Tóm tắt |
|---|---|---|
| GĐ1 Thiết kế | ✅ | Có Master Prompt V3 |
| GĐ2 Database | ⚠️ | Có 14 bảng, RLS, `create_order`. Lệch spec ở 3 chỗ (mục 1) |
| GĐ3 Backend API | ❌ | `server.js` chỉ có `/api/health`. Chưa có auth, đơn, món, bàn, nhân viên, cấu hình |
| GĐ4 Giao diện khách | ⚠️ | Có 2 bản trùng nhau, cần chọn 1 (mục 2) |
| GĐ5 Giao diện admin | ❌ | Chỉ là khung tĩnh, bảng rỗng, đăng nhập chưa lưu phiên |
| GĐ6 Telegram | ⚠️ | Có code nhưng viết kiểu `require`, backend dùng `import` nên không chạy |
| GĐ7 Thanh toán, báo cáo, in bill | ⚠️ | `reports.sql` xung đột với `functions.sql`; code viết kiểu `require` |
| GĐ8 Kiểm thử, deploy, README | ⚠️ | Có checklist, README, render.yaml, vercel.json. Sai tên biến và phiên bản Node |

**Chưa đủ để chạy thật.** Thiếu lớn nhất là GĐ3 và GĐ5; GĐ6, GĐ7 và GĐ8 cần sửa cho khớp trước khi ghép.

## 1. Database (GĐ2)

| # | Chức năng theo spec | Mục spec | TT | Ghi chú |
|---|---|---|---|---|
| 1 | 14 bảng, enum, index, trigger `set_updated_at` | 8.1-8.16 | ✅ | |
| 2 | `create_order` transaction, idempotency, lỗi `PRODUCT_UNAVAILABLE`, chỉ `service_role` | 8.17, 7.7, 7.8 | ✅ | Đọc `functions.sql`, chưa chạy |
| 3 | State machine, không nhảy cóc | 7.1 | ✅ | Trigger `enforce_order_transition` |
| 4 | Hủy `preparing`/`ready` chỉ OWNER, bắt buộc lý do | 7.1 | ✅ | `change_order_status` |
| 5 | Không khóa hoặc hạ OWNER cuối cùng | 6.6 | ✅ | Trigger `protect_last_owner` |
| 6 | Bàn về `empty` khi hết đơn mở | 7.5 | ✅ | Trigger `release_table` |
| 7 | `payment_status` có `cancelled` | 7.2 | ⚠️ | Enum chỉ có `unpaid, pending, paid, refunded` |
| 8 | Hủy đơn: payment → `cancelled` hoặc `refunded` | 7.3 | ❌ | `change_order_status` không đụng bảng `payments` |
| 9 | Bảng `admin_audit_logs` (`user_id, action, target_type, target_id, metadata`) | 8.14 | ⚠️ | Bảng tên `audit_logs`, cột `actor_id, note`, thiếu `target_type, metadata` |
| 10 | Xác nhận thanh toán, chặn trả thừa | 7.2 | ✅ | `confirm_payment` (có `OVERPAYMENT`) |
| 11 | In bill ghi `bill_prints` | 6.2 | ✅ | `record_bill_print` |
| 12 | Báo cáo doanh thu theo giờ VN | 7.4 | ⚠️ | Nằm trong `reports.sql`, đang xung đột (mục 7) |
| 13 | Khách theo dõi đơn bằng polling | 5.7 | ⚠️ | README GĐ2 ghi dùng Realtime Broadcast. Giao diện khách đang polling nên cứ polling, bỏ phần Broadcast để khỏi lệch |

## 2. Giao diện khách (GĐ4)

| # | Chức năng | Mục spec | TT | Ghi chú |
|---|---|---|---|---|
| 1 | Quét QR, lấy tên bàn, báo lỗi token sai | 5.1 | ✅ | |
| 2 | `session_id` UUID, giỏ `cart_<session_id>` | 5.1, 5.3 | ✅ | |
| 3 | Danh mục, tìm kiếm, ảnh lazy, nhãn "Hết món" | 5.2 | ✅ | |
| 4 | Chọn size, giá "từ …đ" | 5.2 | ✅ | |
| 5 | Giỏ: thêm, bớt, xóa, ghi chú; nút đặt dính đáy | 5.3 | ✅ | |
| 6 | Không gửi `unit_price`, dùng `variant_id` | 5.3 | ✅ | |
| 7 | Chọn tiền mặt hoặc chuyển khoản; hiện QR, STK | 5.4 | ⚠️ | QR ngân hàng cần ảnh `qr_image_url` trong `bank_info`. Chưa chốt cách tạo QR |
| 8 | Mang về: tên, SĐT 10 số bắt đầu bằng 0 | 5.5 | ✅ | |
| 9 | `client_request_id` giữ nguyên khi gửi lại | 5.6 | ✅ | |
| 10 | Theo dõi đơn, polling 5 giây, dừng khi xong | 5.7 | ✅ | |

**Việc cần làm:** thư mục `frontend/customer` trong gói "đầy đủ" và bản `giai-doan-4-frontend` cùng viết một việc nhưng khác cấu trúc (`shared/api.js` với `API_BASE` có `/api`, so với `shared/js/config.js` và `common.js`). Giữ **một** bản, xóa bản còn lại. Nếu giữ bản mới, sửa `API_BASE` cho khớp cách gọi `/api/...`.

## 3. Backend API (GĐ3)

Hiện có: `/api/health`, helmet, cors, `express.json`, script `create-owner` và `verify`.

| # | Chức năng | Mục spec | TT |
|---|---|---|---|
| 1 | Middleware đăng nhập (JWT) và `requireRole` | 6.1, 11 | ❌ |
| 2 | `POST /api/auth/login`, `logout`, `GET /me` + rate limit 5/5 phút | 9.2 | ❌ |
| 3 | `GET /api/tables/qr/:token`, `/categories`, `/products`, `/settings/public` | 9.1 | ❌ |
| 4 | `POST /api/orders` (zod, rate limit 5/phút, gọi `create_order`) | 9.1 | ❌ |
| 5 | `GET /api/orders/track/:code`, `/session/:id` (chỉ trả trường cho phép, 30/phút) | 9.1 | ❌ |
| 6 | Admin đơn: danh sách, chi tiết, đổi trạng thái, hủy | 9.3 | ❌ |
| 7 | CRUD danh mục, món, size (chặn xóa size cuối) | 9.4 | ❌ |
| 8 | Upload ảnh: 2MB, MIME, `sharp` 800×800, xóa ảnh cũ | 6.4 | ❌ |
| 9 | CRUD bàn, QR PNG, reset QR + ghi audit | 6.5 | ❌ |
| 10 | CRUD nhân viên, đổi role, khóa, đặt lại mật khẩu | 6.6 | ❌ |
| 11 | Cấu hình quán, ngân hàng | 6.7 | ❌ |
| 12 | Header CSP | 11 | ❌ |
| 13 | Thư viện thiếu trong `package.json`: `node-cron`, `sharp`, `qrcode`, upload multipart | 4 | ❌ |

## 4. Giao diện admin (GĐ5)

Hiện có 7 trang khung (mỗi trang khoảng 18 dòng), `nav.js` 3 dòng, `login.js` 7 dòng.

| # | Chức năng | Mục spec | TT |
|---|---|---|---|
| 1 | Đăng nhập, lưu phiên, tự làm mới token, chặn STAFF vào trang OWNER | 6.1 | ❌ (chỉ có form) |
| 2 | Đơn hàng: bảng, lọc, tìm, chi tiết, timeline | 6.2 | ❌ (bảng rỗng) |
| 3 | Realtime đơn mới, có tiếng bíp | 6.2 | ❌ |
| 4 | Nút đổi trạng thái, hủy có lý do, thu tiền, in bill | 6.2, 7 | ❌ (có `billing.js` nhưng đang chờ `orders.js`) |
| 5 | Dashboard, biểu đồ Chart.js, xuất CSV | 6.3 | ⚠️ (có `dashboard.html/js` ở GĐ7, chưa nối được) |
| 6 | Thực đơn: danh mục, món, size, ảnh | 6.4 | ❌ |
| 7 | Bàn: QR, reset token + modal xác nhận | 6.5 | ❌ |
| 8 | Nhân viên | 6.6 | ❌ |
| 9 | Cấu hình, người nhận Telegram, Gửi thử, log | 6.7 | ⚠️ (có `telegram-section.html`) |

## 5. Telegram (GĐ6)

| # | Chức năng | Mục spec | TT | Ghi chú |
|---|---|---|---|---|
| 1 | Gửi tin khi có đơn mới, không chờ (async) | 10 | ⚠️ | Có `notifyNewOrder`; cần gắn vào route tạo đơn (GĐ3 chưa có) |
| 2 | Ghi `telegram_logs`, lỗi không hủy đơn | 10 | ✅ | |
| 3 | Cron mỗi phút, tối đa 3 lần | 10 | ⚠️ | Có `cron/telegramRetry.js`; chưa có `node-cron` trong `package.json` |
| 4 | Gửi lại tay, Gửi thử, quản lý người nhận | 9.4 | ⚠️ | Có controller, route |
| 5 | **Toàn bộ file dùng `require`, backend là `"type": "module"`** | - | ⚠️ | Phải đổi sang `import`/`export` |

## 6. Thanh toán, báo cáo, in bill (GĐ7)

| # | Chức năng | Mục spec | TT | Ghi chú |
|---|---|---|---|---|
| 1 | Xác nhận thu tiền (cash, chuyển khoản) | 7.2 | ⚠️ | Xem mục 7 |
| 2 | In bill 80mm + `bill_prints` | 6.2 | ⚠️ | Có `receiptService`; trùng chức năng với `record_bill_print` |
| 3 | Doanh thu chỉ `paid`, theo ngày giờ VN | 7.4 | ✅ | `dashboard_summary`, `revenue_series` |
| 4 | Số món đã bán = `SUM(quantity)` | 6.3 | ✅ | |
| 5 | Xuất CSV đơn và doanh thu | 6.3 | ⚠️ | Có `csv.js`; chưa kiểm tra BOM để Excel đọc tiếng Việt |

## 7. Lỗi chắc chắn gặp khi ghép

1. **`reports.sql` ghi đè `confirm_payment`.** Hàm cũ: `(p_payment_id, p_actor)` trả `payments`; hàm mới: `(p_payment_id, p_user_id)` trả `jsonb`. Postgres sẽ báo lỗi đổi tên tham số hoặc kiểu trả về, và nếu lách được thì mất kiểm tra `OVERPAYMENT` và `require_actor`. **Cách sửa:** bỏ hai hàm `confirm_payment`, `print_bill` trong `reports.sql`; controller gọi `confirm_payment(p_payment_id, p_actor)` và `record_bill_print(p_order_id, p_actor)` có sẵn trong `functions.sql`. Chỉ giữ `dashboard_summary` và `revenue_series`.
2. **Gói GĐ6, GĐ7 viết kiểu CommonJS** (`require`, `module.exports`), backend chạy ESM. Đổi hết sang `import`/`export` (và `__dirname` nếu có dùng).
3. **Đường dẫn middleware:** code GĐ6-7 giả định có `middleware/auth.js` xuất `authenticate`, `requireRole`. File này chưa tồn tại (thuộc GĐ3).
4. **Gói GĐ8 sai tên biến môi trường:** `render.yaml` và `.env.example` dùng `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`; `config/env.js` đòi `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` (thiếu là backend không khởi động).
5. **Phiên bản Node không thống nhất:** README GĐ2 và `package.json` yêu cầu ≥ 22; `render.yaml` đặt `NODE_VERSION=20`, README GĐ8 ghi "18 trở lên". Sửa thành 22.
6. **`smoke.test.js` dùng `require`:** trong thư mục `backend` (ESM) sẽ lỗi. Đổi đuôi thành `.cjs` hoặc viết lại bằng `import`.
7. **Thiếu 1 bước README GĐ8:** README GĐ8 hướng dẫn chạy `seed.sql` nhưng bỏ `storage.sql`; bucket tạo tay hay bằng `storage.sql` cần thống nhất với README GĐ2.

## 8. Thứ tự làm tiếp (đề xuất)

1. Chốt 3 chỗ lệch ở database: thêm `cancelled` vào `payment_status`, xử lý payment khi hủy đơn (7.3), đổi `audit_logs` thành `admin_audit_logs` đúng cột.
2. **Làm GĐ3** (backend đầy đủ). Đây là chỗ chặn mọi thứ khác.
3. Làm GĐ5 (admin).
4. Sửa gói GĐ6, GĐ7 cho khớp (mục 7) rồi gắn vào.
5. Sửa gói GĐ8 (tên biến, Node 22), chạy `TEST_CHECKLIST.md`.
