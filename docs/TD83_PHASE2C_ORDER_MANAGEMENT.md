# Phase 2C — Quản lý đơn hàng

## Danh sách và bộ lọc
- Lọc theo trạng thái đơn.
- Lọc theo trạng thái thanh toán.
- Lọc theo ngày bắt đầu/kết thúc, tính theo múi giờ Việt Nam (UTC+7).
- Hỗ trợ phân trang, tìm nhanh mã đơn/tên bàn trên trang hiện tại.
- Backend xác thực định dạng ngày, khoảng ngày, UUID bàn và trạng thái thanh toán.

## Chi tiết và tiến độ đơn
- Xem các món, size, số lượng, đơn giá, thành tiền và ghi chú.
- Xem tổng tiền, bàn, thời gian tạo, phương thức/trạng thái thanh toán.
- Xem lịch sử thay đổi trạng thái theo thời gian.
- Nhân viên có thể chuyển đơn theo từng bước: pending → confirmed → preparing → ready → completed.
- Hủy đơn cần nhập lý do. Quyền hủy các đơn đang pha chế/đã sẵn sàng tiếp tục được database giới hạn cho OWNER.

## Cập nhật danh sách
- Trang quản trị tự tải lại danh sách mỗi 20 giây khi tab đang hiển thị.
- Đây là polling có giới hạn, không phải Supabase Realtime push. Giải pháp này không yêu cầu đưa khóa Supabase lên trình duyệt và phù hợp khi chưa có staging.
- Nút tải lại thủ công vẫn có sẵn.

## Bảo vệ
- Backend tiếp tục dùng RPC `change_order_status`; state machine và quyền hủy ở database vẫn là nguồn quyết định cuối cùng.
- ID đơn được kiểm tra UUID trước khi truy vấn.
- Không thay đổi bảng hoặc migration.

## Kiểm thử và giới hạn
- Kiểm thử offline cho bộ lọc, xác thực ngày, chi tiết đơn, trạng thái và giao diện.
- CI kiểm tra cú pháp backend/frontend.
- Chưa có staging nên chưa kiểm tra truy vấn Supabase, timezone với dữ liệu thật, quyền theo tài khoản hoặc tải đồng thời.
