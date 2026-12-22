# Backend API audit (2026-12-22)

## Kết quả kiểm tra mã nguồn
`backend/server.js` hiện chỉ mount:
- `GET /api/health` qua `backend/routes/health.js`
- Các API Telegram tại `/api/admin/telegram`
- Các API thanh toán, bill và dashboard tại `/api/admin` qua `backend/routes/billingRoutes.js`

Không tìm thấy module route/controller triển khai các nhóm API đang được `backend/tests/smoke.test.js` và frontend mong đợi:
- `/api/auth/login`
- `/api/products`
- `/api/tables/qr/:token`
- `/api/orders` và `/api/orders/track/:order_code`
- `/api/admin/orders`, `/api/admin/products`, `/api/admin/staff`
- `/api/settings/public`

## Quyết định sửa

Không thêm các route giả hoặc trả dữ liệu tĩnh để làm smoke test xanh. Những API này cần controller/service thật, xác thực, phân quyền, validation và giao dịch database. Đặc biệt tạo đơn cần gọi RPC `create_order` và tracking phải giới hạn dữ liệu trả về. Đây là phần triển khai backend còn thiếu, không phải lỗi mount đơn thuần.

## Telegram

Các route quản lý Telegram đã được mount. Tuy nhiên `notifyNewOrder()` hiện không được gọi từ bất kỳ module backend nào trong repository. Vì vậy, gửi thử và retry log có thể hoạt động độc lập, nhưng thông báo tự động khi có đơn mới chưa được nối vào luồng tạo đơn. Cần nối sau khi có order controller thật.

Các chỉnh sửa Telegram trong nhánh này:
- Báo lỗi rõ ràng nếu không đọc được danh sách người nhận hoặc danh sách log retry.
- Không gửi tin nếu không tạo được log theo dõi trước đó.
- Kiểm tra lỗi khi cập nhật log gửi tin và ghi log server nếu cập nhật thất bại.
- Validate `chat_id` ở endpoint gửi thử.
- Chỉ cho gửi lại log có trạng thái `failed`; không cho gửi lại log `pending`.

## Chưa kiểm thử runtime

Chưa có Supabase staging credentials hoặc Telegram bot token trong môi trường kiểm thử. Không chạy smoke test tạo đơn vì test này ghi dữ liệu vào database. Các thay đổi mới chỉ được kiểm tra tĩnh sau khi commit; cần chạy CI và kiểm thử tích hợp trên staging trước khi merge.