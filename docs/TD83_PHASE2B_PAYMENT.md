# Phase 2B — Xác nhận thanh toán thủ công

## Luồng nghiệp vụ
1. Khi khách tạo đơn dine-in, RPC `create_order` đã tạo sẵn một bản ghi `payments` theo tổng tiền tính từ database.
2. Nhân viên xem đơn trong trang Đơn hàng, thấy phương thức và trạng thái thanh toán.
3. Với tiền mặt, nhân viên chỉ xác nhận sau khi đã thu đủ tiền.
4. Với chuyển khoản, nhân viên phải tự kiểm tra giao dịch thực nhận trong ứng dụng ngân hàng trước khi xác nhận.
5. Backend gọi RPC `confirm_payment`; RPC khóa đơn và khoản thanh toán, kiểm tra trạng thái và tổng tiền, rồi ghi `confirmed_by` và `paid_at` trong cùng transaction.
6. Trang Đơn hàng hiển thị trạng thái đã thanh toán, thời điểm nhận và mã tài khoản nhân viên xác nhận.

## API
- `POST /api/admin/orders/:id/payments`: đổi phương thức tiền mặt/chuyển khoản cho bản ghi thanh toán hiện có. Backend không nhận số tiền từ client.
- `PATCH /api/admin/payments/:id/confirm`: xác nhận đã nhận tiền qua RPC `confirm_payment`.

Cả hai endpoint yêu cầu đăng nhập và role STAFF hoặc OWNER.

## Bảo vệ dữ liệu
- Không tạo khoản thanh toán mới nếu đơn không có bản ghi thanh toán; trả lỗi để tránh tạo khoản trùng khi request đồng thời.
- Từ chối đổi phương thức nếu có nhiều khoản thanh toán gắn với đơn, hoặc khoản hiện tại đã trả/đã hủy/đã hoàn.
- ID đơn và ID thanh toán được kiểm tra UUID.
- Số tiền luôn lấy từ bản ghi thanh toán/đơn trong database; client không thể sửa số tiền.
- Lưu dấu vết thao tác vào `audit_logs`; `payments.confirmed_by` và `payments.paid_at` là thông tin xác nhận chính.
- Khi đơn bị hủy, migration Phase 1 đồng bộ khoản chưa trả thành cancelled và khoản đã trả thành refunded. Ghi nhận refunded không đồng nghĩa hệ thống đã thực hiện chuyển tiền hoàn lại; việc hoàn thực tế do chủ quán xử lý.

## Kiểm thử
- Node tests kiểm tra route role, RPC actor, không nhận amount từ client và UI cảnh báo xác nhận.
- CI kiểm tra cú pháp backend và JavaScript giao diện.
- Chưa có Supabase staging nên chưa chạy kiểm thử giao dịch thật, concurrency hoặc RLS. Không chạy smoke test có tạo đơn và không kết nối production.
