# TD83 – Giai đoạn 1: kiểm tra schema và kế hoạch migration an toàn

## Quyết định đã duyệt
- Supabase là database chính; Google Sheets chỉ nhận bản xuất báo cáo.
- Khách đặt tại bàn qua QR; không mở luồng takeaway mới.
- Thanh toán thủ công: chỉ nhân viên xác nhận sau khi kiểm tra tiền thực nhận.
- Mỗi bàn có tối đa một đơn đang mở. Đơn được coi là đóng khi trạng thái là completed hoặc cancelled.
- Không chạy migration, seed, test tạo đơn hoặc thao tác dữ liệu trên Supabase production trong PR này.

## Hiện trạng đọc từ repository
Schema có 14 bảng chính: profiles, categories, products, product_variants, dining_tables, orders, order_items, payments, order_events, bill_prints, settings, telegram_recipients, telegram_logs, audit_logs.
Đã có RPC create_order, change_order_status, confirm_payment, record_bill_print; RLS và Realtime publication cho orders, order_items, dining_tables.
Backend hiện mount health, Telegram admin và billing; thiếu các route khách hàng/auth/order được frontend sử dụng.

## Migration 20261223_one_open_order_per_table.sql
1. Chạy trong transaction.
2. Preflight đếm các bàn có hơn một đơn không ở trạng thái completed/cancelled. Nếu có, migration raise exception và rollback; không tự chọn/xóa/hủy đơn.
3. Tạo unique partial index trên orders(table_id) cho đơn đang mở. Đây là lớp bảo vệ cuối cùng trước race condition.
4. Thay RPC create_order để khóa bản ghi bàn, kiểm tra đơn đang mở rồi mới insert. Giá vẫn được đọc từ product_variants ở database.
5. Các đơn lịch sử và các đơn đã đóng không bị sửa.

## Triển khai được khuyến nghị sau khi PR được duyệt
- Backup Supabase trước migration.
- Chạy migration ở staging trước.
- Kiểm tra preflight và index; kiểm tra đặt đơn đồng thời cùng một bàn (chỉ một request thành công).
- Chạy smoke tests với tài khoản/bàn staging, rồi mới lập kế hoạch production riêng.
- Không chạy database/schema.sql trên database hiện có; file này dành cho project mới.

## Giới hạn của PR
- Không có quyền truy cập thông tin Supabase staging trong môi trường này; không thể xác nhận schema thực tế trên Supabase đang chạy.
- Không chạy backend/tests/smoke.test.js vì test đó tạo đơn thật.
- Không tự thêm bảng topping/đường/đá hoặc sửa giao diện ở giai đoạn này; cần migration riêng sau khi chốt catalog modifiers và luồng tem.
