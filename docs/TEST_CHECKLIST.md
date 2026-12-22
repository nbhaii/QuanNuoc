# Checklist kiểm thử trước khi mở bán

Chạy trên bản đã deploy (staging hoặc production), bằng điện thoại thật cho phần khách.
Đánh dấu `[x]` khi đạt. Có mục nào không đạt thì ghi lại cách tái hiện và sửa đúng lỗi đó.

## A. Khách quét QR (điện thoại, màn 375px)
- [ ] Quét QR bàn: hiện đúng tên bàn.
- [ ] Mở link với token sai: báo lỗi rõ ràng, mời quét lại.
- [ ] Danh mục và món tải đúng; chỉ thấy danh mục và món đang bật.
- [ ] Món một size: tự chọn size, hiện giá cụ thể. Món nhiều size: hiện "từ ...đ" và bắt chọn size.
- [ ] Món "Hết món" không thêm được vào giỏ.
- [ ] Thêm, bớt, xóa món, ghi chú món. Tạm tính đúng.
- [ ] Tắt mạng, bấm "Đặt món", bật mạng, bấm lại: chỉ có **1 đơn** (idempotency).
- [ ] Hai điện thoại cùng bàn: giỏ hàng không ghi đè nhau.
- [ ] Nút "Đặt món" luôn dính ở đáy màn hình.
- [ ] Chọn chuyển khoản: sau khi đặt thấy QR ngân hàng, STK, đúng số tiền.
- [ ] Trong lúc khách đang xem menu, admin ẩn một món; khách bấm đặt: báo lỗi rõ tên món, cho xóa món rồi đặt lại, không bị mất món âm thầm.

## B. Mang về
- [ ] Thiếu tên hoặc SĐT: không đặt được. SĐT sai định dạng (không phải 10 số bắt đầu bằng 0): báo lỗi.
- [ ] Đặt thành công, theo dõi được bằng mã đơn.

## C. Theo dõi đơn
- [ ] Trạng thái tự đổi trong ~5 giây khi nhân viên đổi (không cần tải lại).
- [ ] Dừng cập nhật khi đơn `completed` hoặc `cancelled`.
- [ ] Mã đơn không tồn tại: báo "không tìm thấy", không báo lỗi hệ thống.
- [ ] Mở DevTools, tab Network: phản hồi **không có** tên, SĐT khách, `session_id`, `id`.

## D. Admin: đơn hàng
- [ ] Đăng nhập sai 5 lần: bị khóa tạm. Tài khoản bị khóa (`is_active=false`) không đăng nhập được.
- [ ] Đơn mới từ khách hiện ngay (không cần F5), có tiếng bíp.
- [ ] Chạy đúng chuỗi pending → confirmed → preparing → ready → completed. Không có nút nhảy cóc.
- [ ] Hủy đơn không nhập lý do: không cho hủy.
- [ ] STAFF hủy đơn đang `preparing`/`ready`: không có nút (và API trả 403 nếu gọi tay).
- [ ] Đơn `completed`: không có nút hủy.
- [ ] Đơn tiền mặt: xác nhận đã thu → `paid`, có người xác nhận và giờ.
- [ ] Đơn chuyển khoản: khách bấm "đã chuyển" **không** làm đơn thành `paid`; chỉ nhân viên xác nhận mới đổi.
- [ ] Hủy đơn đã `paid`: payment thành `refunded`; hủy đơn chưa trả: payment thành `cancelled`.
- [ ] Đơn dine-in đang mở: bàn `occupied`. Bàn còn đơn mở khác thì **chưa** về `empty` khi một đơn xong.
- [ ] In bill: ra khổ 80mm, số lần in tăng, có bản ghi `bill_prints`.
- [ ] Sửa giá một size sau khi đã có đơn: đơn cũ giữ nguyên giá.

## E. Admin: OWNER
- [ ] Tạo món một giá và món hai size. Xóa size cuối cùng của món: bị chặn.
- [ ] Upload ảnh: file `.gif` hoặc > 2MB bị từ chối; ảnh hợp lệ ra 800×800. Thay ảnh: file cũ biến mất khỏi Storage.
- [ ] Bàn: tải QR PNG, quét thử bằng điện thoại. Đổi mã QR: có modal cảnh báo, QR cũ không còn dùng được, có dòng `reset_qr` trong `admin_audit_logs`.
- [ ] Nhân viên: tạo, đổi vai trò, khóa, đặt lại mật khẩu. **Không** hạ cấp hoặc khóa được OWNER cuối cùng.
- [ ] STAFF đăng nhập: không thấy menu Bàn, Nhân viên, Cấu hình; gõ thẳng URL các trang đó thì bị đưa về Đơn hàng.
- [ ] Dashboard: doanh thu chỉ tính payment `paid`, theo ngày giờ VN (thử đơn thanh toán lúc 23:30 và 00:30). "Số món đã bán" bằng tổng số lượng, không phải số dòng.
- [ ] Xuất CSV mở được bằng Excel, tiếng Việt không lỗi font.

## F. Telegram
- [ ] Nút "Gửi thử" nhận được tin.
- [ ] Đơn mới gửi tin đủ: mã đơn, bàn/mang về, món + size + SL + ghi chú, tổng tiền, cách trả.
- [ ] Nhập sai chat_id hoặc tạm sai token: đơn **vẫn tạo được**, log ghi `failed`; sửa lại, trong ~1 phút cron gửi lại; tối đa 3 lần; có nút gửi tay.
- [ ] Đổi trạng thái đơn: **không** gửi tin (đúng phạm vi).

## G. Bảo mật
- [ ] Repo GitHub không chứa `.env`, service_role key, bot token (tìm bằng `git log -p | grep -i service_role`).
- [ ] `frontend/shared/js/config.js` chỉ có anon key.
- [ ] Gọi API từ domain lạ (CORS): bị chặn.
- [ ] Header phản hồi có CSP và các header của helmet.
- [ ] Gọi `rpc/create_order` trực tiếp bằng anon key vào Supabase: bị từ chối.
- [ ] Dùng anon key đọc `dining_tables`, `orders`, `profiles`: không ra dữ liệu.
- [ ] Rate limit: đặt đơn > 5/phút/IP và tra cứu > 30/phút/IP trả 429.
- [ ] Nhập `<script>alert(1)</script>` vào ghi chú món, ghi chú đơn, tên khách: hiện thành chữ, không chạy, ở cả admin và bill.

## H. Vận hành
- [ ] `/api/health` trả 200 và đã gắn monitor (UptimeRobot hoặc tương đương).
- [ ] Dịch vụ backend không bị "ngủ" (gói free của Render sẽ ngủ và làm cron Telegram dừng).
- [ ] Đã thử khôi phục từ backup Supabase ít nhất một lần.
