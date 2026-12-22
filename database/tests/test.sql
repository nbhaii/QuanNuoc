-- Chạy sau shim + schema + functions + policies + seed (chỉ trên DB test).
\set ON_ERROR_STOP on
set client_min_messages = notice;

create function pg_temp.fails(p_sql text, p_expect text, p_label text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if position(p_expect in sqlerrm) = 0 then raise exception 'FAIL %: lỗi khác: %', p_label, sqlerrm; end if;
    raise notice 'PASS %', p_label; return;
  end;
  raise exception 'FAIL %: đáng lẽ phải bị chặn', p_label;
end $$;
create function pg_temp.ok(p_cond boolean, p_label text) returns void language plpgsql as $$
begin
  if p_cond is not true then raise exception 'FAIL %', p_label; end if;
  raise notice 'PASS %', p_label;
end $$;
grant execute on all functions in schema pg_temp to public;

insert into auth.users values ('00000000-0000-0000-0000-000000000001'), ('00000000-0000-0000-0000-000000000002');
insert into profiles (id, full_name, role) values
 ('00000000-0000-0000-0000-000000000001','Chủ','OWNER'),
 ('00000000-0000-0000-0000-000000000002','NV','STAFF');
insert into dining_tables (id, table_name, qr_token) values ('10000000-0000-0000-0000-000000000001','B1', repeat('a',32));
insert into products (id, name, is_available) values
 ('20000000-0000-0000-0000-000000000001','Món A', true),
 ('20000000-0000-0000-0000-000000000002','Món hết', false);
insert into product_variants (id, product_id, name, price) values
 ('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','M', 35000),
 ('30000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000001','L', 45000),
 ('30000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000002','Mặc định', 10000);

-- ===== Tạo đơn =====
set role service_role;
create temp table r1 as select create_order('req-00000001','dine_in',
  '[{"variant_id":"30000000-0000-0000-0000-000000000001","quantity":2,"unit_price":1}]', p_qr_token => repeat('a',32)) j;
select pg_temp.ok((j->>'total_amount')::int = 70000, 'giá lấy từ DB, bỏ qua giá client gửi') from r1;
select pg_temp.ok((j->>'order_code') ~ '^DI[0-9]{8}-[A-Z2-9]{4}$', 'định dạng mã đơn') from r1;
select pg_temp.ok((create_order('req-00000001','dine_in','[]')->>'duplicated')::boolean, 'gửi trùng trả về đơn cũ');
select pg_temp.ok((select count(*) from orders) = 1, 'không tạo đơn thứ hai');
select pg_temp.ok((select status from dining_tables) = 'occupied', 'bàn chuyển occupied');
select pg_temp.fails($q$select create_order('req-00000002','dine_in','[{"variant_id":"30000000-0000-0000-0000-000000000002","quantity":1}]', p_qr_token => repeat('a',32))$q$,'PRODUCT_UNAVAILABLE','chặn món hết');
select pg_temp.fails($q$select create_order('req-00000003','dine_in','[{"variant_id":"30000000-0000-0000-0000-000000000001","quantity":-1}]', p_qr_token => repeat('a',32))$q$,'INVALID_QUANTITY','chặn số lượng âm');
select pg_temp.fails($q$select create_order('req-00000004','dine_in','[]', p_qr_token => 'sai')$q$,'INVALID_ITEMS','chặn đơn rỗng');
select pg_temp.fails($q$select create_order('req-00000005','takeaway','[{"variant_id":"30000000-0000-0000-0000-000000000001","quantity":1}]', p_customer_name => 'An', p_customer_phone => '123')$q$,'INVALID_PHONE','chặn SĐT sai');
select pg_temp.ok((select count(*) from orders) = 1, 'đơn lỗi được rollback hết');
select create_order('req-00000006','takeaway','[{"variant_id":"30000000-0000-0000-0000-000000000001","quantity":1}]',
  p_customer_name => 'An', p_customer_phone => '0901234567', p_payment_method => 'bank_transfer');
select pg_temp.ok((select p.status from payments p join orders o on o.id=p.order_id where o.order_type='takeaway') = 'pending', 'chuyển khoản = pending');

select create_order('req-size-0001','takeaway','[{"variant_id":"30000000-0000-0000-0000-000000000003","quantity":2}]',
  p_customer_name => 'Bình', p_customer_phone => '0901234568');
select pg_temp.ok((select unit_price = 45000 and variant_name = 'L' and subtotal = 90000 from order_items where variant_name = 'L'), 'size L tính đúng giá');

-- ===== State machine =====
select id as oid from orders where client_request_id='req-00000001' \gset
\set staff '00000000-0000-0000-0000-000000000002'
\set owner '00000000-0000-0000-0000-000000000001'
select pg_temp.fails(format('select change_order_status(%L,''ready'',%L)', :'oid', :'staff'),'INVALID_TRANSITION','không nhảy cóc');
select pg_temp.fails(format('update orders set status=''completed'' where id=%L', :'oid'),'INVALID_TRANSITION','backend cũng không nhảy cóc được');
select change_order_status(:'oid','confirmed',:'staff');
select change_order_status(:'oid','preparing',:'staff');
select pg_temp.fails(format('select change_order_status(%L,''cancelled'',%L,''x'')', :'oid', :'staff'),'FORBIDDEN','STAFF không hủy đơn đang nấu');
select pg_temp.fails(format('select change_order_status(%L,''cancelled'',%L)', :'oid', :'owner'),'CANCEL_REASON_REQUIRED','hủy phải có lý do');
select change_order_status(:'oid','ready',:'staff');
select change_order_status(:'oid','completed',:'staff');
select pg_temp.fails(format('select change_order_status(%L,''cancelled'',%L,''x'')', :'oid', :'owner'),'INVALID_TRANSITION','đơn completed không hủy được');
-- Hủy đơn chuyển khoản chưa thu: payment phải thành cancelled.
select id as pending_oid from orders where client_request_id='req-00000006' \gset
select change_order_status(:'pending_oid','cancelled',:'owner','Khách hủy');
select pg_temp.ok((select status from payments where order_id=:'pending_oid') = 'cancelled', 'hủy đơn chưa thanh toán => payment cancelled');

-- Hủy đơn đã thu tiền: payment phải thành refunded.
select create_order('req-cancel-paid-1','takeaway',
  '[{"variant_id":"30000000-0000-0000-0000-000000000001","quantity":1}]',
  p_customer_name => 'Lan', p_customer_phone => '0901234569');
select id as paid_oid from orders where client_request_id='req-cancel-paid-1' \gset
select id as paid_pid from payments where order_id=:'paid_oid' \gset
select confirm_payment(:'paid_pid', :'staff');
select change_order_status(:'paid_oid','cancelled',:'owner','Hoàn tiền đơn test');
select pg_temp.ok((select status from payments where id=:'paid_pid') = 'refunded', 'hủy đơn đã thanh toán => payment refunded');

select pg_temp.ok((select status from dining_tables) = 'empty', 'bàn tự về empty');
select pg_temp.ok((select count(*) from order_events where order_id=:'oid') = 5, 'ghi đủ 5 sự kiện');

-- ===== Thanh toán, in bill =====
select id as pid from payments where order_id=:'oid' \gset
select confirm_payment(:'pid', :'staff');
select pg_temp.fails(format('select confirm_payment(%L,%L)', :'pid', :'staff'),'PAYMENT_NOT_CONFIRMABLE','không xác nhận tiền 2 lần');
select record_bill_print(:'oid', :'staff');
select pg_temp.ok((record_bill_print(:'oid', :'staff')).copy_number = 2, 'in lại là COPY 2');
reset role;

-- ===== Khách (anon) =====
set role anon;
select pg_temp.ok((select count(*) from products) = 2, 'khách xem được thực đơn');
select pg_temp.fails('select * from orders','permission denied','khách không đọc đơn');
select pg_temp.fails('select * from dining_tables','permission denied','khách không đọc bàn');
select pg_temp.fails('update product_variants set price=0','permission denied','khách không sửa giá');
select pg_temp.fails('update payments set status=''paid''','permission denied','khách không tự xác nhận tiền');
select pg_temp.fails('select create_order(''req-hack-0001'',''takeaway'',''[]'')','permission denied','khách không gọi thẳng create_order');
reset role;

-- ===== STAFF =====
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000002';
set role authenticated;
select pg_temp.ok((select count(*) from orders) = 3, 'STAFF xem được đơn');
select pg_temp.ok((select count(*) from profiles) = 1, 'STAFF chỉ xem hồ sơ của mình');
select pg_temp.ok((select count(*) from settings) = 2, 'STAFF không xem cấu hình Telegram');
select pg_temp.fails('update orders set total_amount=0','permission denied','STAFF không sửa thẳng đơn');
select pg_temp.fails('update profiles set role=''OWNER''','permission denied','STAFF không tự nâng quyền');
select pg_temp.fails('select qr_token from dining_tables','permission denied','STAFF không đọc qr_token');
select pg_temp.fails('select confirm_payment(gen_random_uuid(),gen_random_uuid())','permission denied','không giả danh người khác qua hàm');
with u as (update product_variants set price=1 returning 1) select pg_temp.ok(count(*)=0, 'STAFF không đổi được giá') from u;
reset role;

-- ===== OWNER =====
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
set role authenticated;
with u as (update product_variants set price=40000 where name='M' returning 1) select pg_temp.ok(count(*)=1, 'OWNER đổi được giá') from u;
select pg_temp.ok((select unit_price from order_items limit 1) = 35000, 'đơn cũ giữ giá cũ');
select pg_temp.fails('delete from products','permission denied','không xóa cứng món');
reset role;

-- ===== Nhân viên bị khóa / OWNER cuối =====
update profiles set is_active=false where role='STAFF';
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000002';
set role authenticated;
select pg_temp.ok((select count(*) from orders) = 0, 'tài khoản bị khóa không thấy đơn');
reset role;
select pg_temp.fails('update profiles set role=''STAFF'' where role=''OWNER''','LAST_OWNER','giữ OWNER cuối cùng');
