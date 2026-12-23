# Phase 3 — Quản lý bàn và mã QR

## Chức năng
- Danh sách bàn gồm tên, khu vực, sức chứa, trạng thái và trạng thái hoạt động.
- OWNER có thể thêm bàn, sửa thông tin, ẩn/bật lại bàn.
- Chỉ cho phép ẩn bàn khi trạng thái đang là empty; không xóa vật lý.
- Mỗi bàn có QR token riêng; trang quản trị tạo QR từ CUSTOMER_BASE_URL + ?t=<token>, tương thích với trang khách hiện tại.
- Có thể xem, sao chép liên kết và in mã QR.
- Đổi QR sinh token ngẫu nhiên 128-bit; mã cũ lập tức không còn hiệu lực. Chỉ cho đổi khi bàn đang trống và đang hoạt động.
- Ghi audit log cho tạo/sửa bàn và đổi QR.

## API
Tất cả endpoint yêu cầu đăng nhập và role OWNER:
- GET /api/admin/tables
- POST /api/admin/tables
- PATCH /api/admin/tables/:id
- POST /api/admin/tables/:id/reset-qr

## Cấu hình URL khách
Backend sử dụng biến CUSTOMER_BASE_URL, ví dụ:
https://ten-quan.vercel.app/customer/index.html

Khi chạy local, cấu hình thành URL trang khách chạy qua Live Server, ví dụ:
http://127.0.0.1:5500/customer/index.html

Nếu chưa cấu hình biến này, hệ thống vẫn quản lý bàn được nhưng chưa thể tạo QR URL để in. Không đưa khóa Supabase vào frontend.

## Bảo vệ dữ liệu
- QR token chỉ được trả về qua API OWNER.
- Không có thao tác DELETE.
- Không cho ẩn bàn đang có khách hoặc đổi QR khi bàn không trống.
- Không sửa bảng hoặc migration.

## Kiểm thử và giới hạn
- Node tests kiểm tra role guard, soft hide, reset QR và URL tương thích với ?t=.
- CI kiểm tra cú pháp backend/frontend.
- Chưa có Supabase staging nên chưa thử tạo/sửa bàn hoặc xác minh QR trên điện thoại với DB thật.
- QR được render trên trình duyệt bằng thư viện QRCodeJS CDN; cần kết nối Internet để tải thư viện.