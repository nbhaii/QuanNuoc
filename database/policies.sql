-- =====================================================================
-- FILE 3/5: policies.sql  -  Quyền truy cập (GRANT) + RLS + Realtime
--
-- Hai lớp khóa:
--   GRANT : vai trò được chạm vào BẢNG/CỘT nào
--   RLS   : trong bảng đó được thấy/sửa DÒNG nào
-- Nguyên tắc: thu hồi hết, rồi cấp đúng thứ cần.
-- =====================================================================
begin;

-- ---------- 1. Thu hồi toàn bộ ----------
revoke all on all tables    in schema public from anon, authenticated, service_role;
revoke all on all functions in schema public from public, anon, authenticated, service_role;

grant usage on schema public to anon, authenticated, service_role;

-- ---------- 2. Backend (secret key = service_role) ----------
grant select, insert, update, delete on all tables in schema public to service_role;
grant execute on all functions in schema public to service_role;

-- ---------- 3. Khách (anon): chỉ xem thực đơn ----------
grant select on public.categories, public.products, public.product_variants to anon;

-- ---------- 4. Người đã đăng nhập (RLS lọc tiếp theo vai trò) ----------
grant execute on function public.get_user_role() to authenticated;

grant select on
  public.profiles, public.categories, public.products, public.product_variants, public.audit_logs,
  public.orders, public.order_items, public.payments, public.order_events, public.bill_prints,
  public.settings, public.telegram_recipients, public.telegram_logs
to authenticated;

-- qr_token không cấp cho ai ngoài backend
grant select (id, table_name, zone, capacity, is_active, status, created_at)
  on public.dining_tables to authenticated;

-- OWNER sửa danh mục / cấu hình (không có DELETE ở món, danh mục, bàn: chỉ xóa mềm)
grant insert, update on public.categories, public.products, public.product_variants, public.settings to authenticated;
grant update (table_name, zone, capacity, is_active, status) on public.dining_tables to authenticated;
grant insert, update, delete on public.telegram_recipients to authenticated;

-- LƯU Ý: không cấp INSERT/UPDATE/DELETE trên orders, order_items, payments,
-- order_events, bill_prints, profiles. Mọi thay đổi đi qua backend + hàm SQL.

-- ---------- 5. Bật RLS cho cả 14 bảng ----------
alter table public.profiles            enable row level security;
alter table public.categories          enable row level security;
alter table public.products            enable row level security;
alter table public.dining_tables       enable row level security;
alter table public.orders              enable row level security;
alter table public.order_items         enable row level security;
alter table public.payments            enable row level security;
alter table public.order_events        enable row level security;
alter table public.bill_prints         enable row level security;
alter table public.settings            enable row level security;
alter table public.telegram_recipients enable row level security;
alter table public.telegram_logs       enable row level security;

alter table public.product_variants    enable row level security;
alter table public.audit_logs          enable row level security;

-- ---------- 6. Policy ----------
-- (select ...) giúp Postgres chỉ gọi hàm 1 lần cho cả câu truy vấn

-- Thực đơn công khai
create policy menu_public_read on public.categories for select to anon, authenticated using (is_active);
create policy menu_public_read on public.products   for select to anon, authenticated using (is_active);

create policy menu_public_read on public.product_variants for select to anon, authenticated
  using (is_active and exists (select 1 from public.products p where p.id = product_id and p.is_active));
create policy staff_read on public.product_variants for select to authenticated using ((select public.get_user_role()) is not null);
create policy owner_insert on public.product_variants for insert to authenticated with check ((select public.get_user_role()) = 'OWNER');
create policy owner_update on public.product_variants for update to authenticated
  using ((select public.get_user_role()) = 'OWNER') with check ((select public.get_user_role()) = 'OWNER');
create policy owner_read on public.audit_logs for select to authenticated using ((select public.get_user_role()) = 'OWNER');

-- Nhân viên đang hoạt động: xem dữ liệu vận hành
create policy staff_read on public.categories    for select to authenticated using ((select public.get_user_role()) is not null);
create policy staff_read on public.products      for select to authenticated using ((select public.get_user_role()) is not null);
create policy staff_read on public.dining_tables for select to authenticated using ((select public.get_user_role()) is not null);
create policy staff_read on public.orders        for select to authenticated using ((select public.get_user_role()) is not null);
create policy staff_read on public.order_items   for select to authenticated using ((select public.get_user_role()) is not null);
create policy staff_read on public.payments      for select to authenticated using ((select public.get_user_role()) is not null);
create policy staff_read on public.order_events  for select to authenticated using ((select public.get_user_role()) is not null);
create policy staff_read on public.bill_prints   for select to authenticated using ((select public.get_user_role()) is not null);

-- Hồ sơ: ai cũng xem được của mình, OWNER xem tất cả
create policy own_or_owner_read on public.profiles for select to authenticated
  using ((id = (select auth.uid()) and is_active) or (select public.get_user_role()) = 'OWNER');

-- Cấu hình: nhân viên xem thông tin quán + ngân hàng, OWNER xem tất cả
create policy settings_read on public.settings for select to authenticated
  using ((select public.get_user_role()) = 'OWNER'
      or ((select public.get_user_role()) = 'STAFF' and key in ('restaurant_info','bank_info')));

-- OWNER ghi
create policy owner_insert on public.categories for insert to authenticated with check ((select public.get_user_role()) = 'OWNER');
create policy owner_update on public.categories for update to authenticated
  using ((select public.get_user_role()) = 'OWNER') with check ((select public.get_user_role()) = 'OWNER');
create policy owner_insert on public.products for insert to authenticated with check ((select public.get_user_role()) = 'OWNER');
create policy owner_update on public.products for update to authenticated
  using ((select public.get_user_role()) = 'OWNER') with check ((select public.get_user_role()) = 'OWNER');
create policy owner_insert on public.settings for insert to authenticated with check ((select public.get_user_role()) = 'OWNER');
create policy owner_update on public.settings for update to authenticated
  using ((select public.get_user_role()) = 'OWNER') with check ((select public.get_user_role()) = 'OWNER');
create policy owner_update on public.dining_tables for update to authenticated
  using ((select public.get_user_role()) = 'OWNER') with check ((select public.get_user_role()) = 'OWNER');

create policy owner_all on public.telegram_recipients for all to authenticated
  using ((select public.get_user_role()) = 'OWNER') with check ((select public.get_user_role()) = 'OWNER');
create policy owner_read on public.telegram_logs for select to authenticated
  using ((select public.get_user_role()) = 'OWNER');

-- ---------- 7. Realtime cho trang admin ----------
alter publication supabase_realtime add table public.orders;
alter publication supabase_realtime add table public.order_items;
alter publication supabase_realtime add table public.dining_tables;

commit;
