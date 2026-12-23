# Phase 2A — Quản lý thực đơn

## Phạm vi
- Quản lý danh mục: thêm, sửa, ẩn/hiện bằng `is_active`.
- Quản lý món: thêm, sửa, ẩn món bằng `is_active=false`; không xóa vật lý.
- Quản lý size/giá: thêm, sửa, ẩn size bằng `is_active=false`.
- API quản trị yêu cầu đăng nhập và role `OWNER`.
- Mọi giá gửi lên backend được kiểm tra kiểu/số dương; API đặt món công khai vẫn lấy giá từ database.
- Ghi audit log vào `audit_logs` sau thao tác thành công.

## API quản trị
Tất cả endpoint dưới đây nằm dưới `/api/admin/menu` và yêu cầu Bearer access token của OWNER.

| Method | Path | Mục đích |
|---|---|---|
| GET | `/` | Lấy danh mục, món và size (bao gồm mục đã ẩn) |
| POST | `/categories` | Tạo danh mục |
| PATCH | `/categories/:id` | Sửa/ẩn/hiện danh mục |
| POST | `/products` | Tạo món cùng ít nhất một size |
| PATCH | `/products/:id` | Sửa thông tin món |
| POST | `/products/:id/hide` | Ẩn món khỏi thực đơn |
| POST | `/products/:productId/variants` | Thêm size |
| PATCH | `/variants/:variantId` | Sửa giá/tên/ẩn hiện size |

## Cơ sở dữ liệu
Tận dụng các bảng có sẵn `categories`, `products`, `product_variants`, `audit_logs`. Không thêm bảng, không tạo migration và không chạy SQL trong Phase 2A.

Các thao tác ẩn dùng cờ `is_active`, không xóa lịch sử. Nếu thêm món thành công nhưng thêm size thất bại, món mới được ẩn mềm để không lộ món chưa có giá.

## Kiểm thử và giới hạn
- Chạy kiểm tra schema Zod và kiểm tra route guard bằng Node test.
- Chưa có Supabase staging nên chưa thể kiểm thử truy vấn thật, RLS, audit log hoặc giao diện với dữ liệu thật.
- Không chạy smoke test có tạo đơn hàng.
- Không kết nối hoặc thay đổi production.
