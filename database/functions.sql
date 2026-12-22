-- =====================================================================
-- FILE 2/5: functions.sql  -  Trigger và hàm nghiệp vụ
-- Lỗi nghiệp vụ được ném ra dưới dạng mã (vd 'PRODUCT_UNAVAILABLE')
-- để backend đổi thành thông báo tiếng Việt.
-- =====================================================================
begin;

-- ---------- updated_at ----------
create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger trg_profiles_updated before update on public.profiles for each row execute function public.set_updated_at();
create trigger trg_products_updated before update on public.products for each row execute function public.set_updated_at();
create trigger trg_orders_updated   before update on public.orders   for each row execute function public.set_updated_at();
create trigger trg_settings_updated before update on public.settings for each row execute function public.set_updated_at();

-- ---------- Vai trò của người đang đăng nhập (NULL nếu bị khóa) ----------
create or replace function public.get_user_role()
returns public.user_role
language sql stable security definer set search_path = '' as $$
  select role from public.profiles where id = auth.uid() and is_active
$$;

-- ---------- Kiểm tra nhân viên thực hiện thao tác (dùng nội bộ) ----------
create or replace function public.require_actor(p_actor uuid)
returns public.user_role
language plpgsql stable security definer set search_path = '' as $$
declare v_role public.user_role;
begin
  select role into v_role from public.profiles where id = p_actor and is_active;
  if v_role is null then raise exception 'FORBIDDEN'; end if;
  return v_role;
end $$;

-- ---------- Không được mất OWNER cuối cùng ----------
create or replace function public.protect_last_owner()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.role = 'OWNER' and old.is_active
     and (tg_op = 'DELETE' or new.role <> 'OWNER' or not new.is_active) then
    perform pg_advisory_xact_lock(hashtext('protect_last_owner'));
    if not exists (select 1 from public.profiles
                   where role = 'OWNER' and is_active and id <> old.id) then
      raise exception 'LAST_OWNER';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

create trigger trg_profiles_last_owner before update or delete on public.profiles
  for each row execute function public.protect_last_owner();

-- ---------- State machine: chặn nhảy cóc ở tầng DB ----------
create or replace function public.enforce_order_transition()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status = old.status then return new; end if;
  if (old.status = 'pending'   and new.status in ('confirmed','cancelled')) or
     (old.status = 'confirmed' and new.status in ('preparing','cancelled')) or
     (old.status = 'preparing' and new.status in ('ready','cancelled'))     or
     (old.status = 'ready'     and new.status in ('completed','cancelled'))
  then return new;
  end if;
  raise exception 'INVALID_TRANSITION';
end $$;

create trigger trg_orders_transition before update of status on public.orders
  for each row execute function public.enforce_order_transition();

-- ---------- Trả bàn về trống khi không còn đơn nào đang mở ----------
create or replace function public.release_table()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.table_id is not null and new.status in ('completed','cancelled') then
    -- khóa bàn trước rồi mới đếm đơn, tránh đua với đơn đang được tạo
    perform 1 from public.dining_tables where id = new.table_id for update;
    update public.dining_tables t set status = 'empty'
     where t.id = new.table_id and t.status = 'occupied'
       and not exists (select 1 from public.orders o
                       where o.table_id = t.id and o.status not in ('completed','cancelled'));
  end if;
  return null;
end $$;

create trigger trg_orders_release_table after update of status on public.orders
  for each row when (old.status is distinct from new.status)
  execute function public.release_table();

-- ---------- Sinh mã đơn: {DI|TA}{YYYYMMDD}-XXXX (ngày theo giờ VN) ----------
create or replace function public.generate_order_code(p_type public.order_type)
returns text language plpgsql volatile set search_path = '' as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';  -- bỏ 0,O,1,I cho dễ đọc
  v_bytes bytea;
  v_code  text;
begin
  loop
    v_bytes := extensions.gen_random_bytes(4);
    v_code := case p_type when 'dine_in' then 'DI' else 'TA' end
           || to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'YYYYMMDD') || '-';
    for i in 0..3 loop
      v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, i) % 32) + 1, 1);
    end loop;
    exit when not exists (select 1 from public.orders where order_code = v_code);
  end loop;
  return v_code;
end $$;

-- ---------- TẠO ĐƠN (một transaction duy nhất) ----------
-- p_items: [{"variant_id":"uuid","quantity":2,"note":"ít hành"}]
-- Cố ý KHÔNG có tham số giá: giá luôn đọc từ bảng product_variants.
create or replace function public.create_order(
  p_client_request_id text,
  p_order_type        public.order_type,
  p_items             jsonb,
  p_qr_token          text default null,
  p_customer_name     text default null,
  p_customer_phone    text default null,
  p_note              text default null,
  p_session_id        uuid default null,
  p_payment_method    public.payment_method default 'cash',
  p_created_by        uuid default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_order    public.orders%rowtype;
  v_product  public.products%rowtype;
  v_item     jsonb;
  v_variant  public.product_variants%rowtype;
  v_label    text;
  v_table_id uuid;
  v_name     text := nullif(btrim(p_customer_name), '');
  v_phone    text := nullif(btrim(p_customer_phone), '');
  v_qty      int;
  v_subtotal numeric(12,0) := 0;
begin
  if coalesce(length(p_client_request_id), 0) not between 8 and 100 then
    raise exception 'INVALID_REQUEST_ID';
  end if;

  -- 1. Chống trùng: 2 request cùng mã sẽ xếp hàng ở đây
  perform pg_advisory_xact_lock(hashtextextended(p_client_request_id, 0));
  select * into v_order from public.orders where client_request_id = p_client_request_id;
  if found then
    return jsonb_build_object('order_id', v_order.id, 'order_code', v_order.order_code,
                              'total_amount', v_order.total_amount, 'duplicated', true);
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) not between 1 and 50 then
    raise exception 'INVALID_ITEMS';
  end if;
  if length(p_note) > 500 then raise exception 'NOTE_TOO_LONG'; end if;

  -- 2. Kiểm tra bàn hoặc thông tin khách mang về
  if p_order_type = 'dine_in' then
    select id into v_table_id from public.dining_tables
     where qr_token = p_qr_token and is_active for update;
    if v_table_id is null then raise exception 'INVALID_QR_TOKEN'; end if;
  elsif p_order_type = 'takeaway' then
    if v_name is null or length(v_name) > 100 then raise exception 'INVALID_CUSTOMER_NAME'; end if;
    if v_phone is null or v_phone !~ '^0[0-9]{9}$' then raise exception 'INVALID_PHONE'; end if;
  else
    raise exception 'INVALID_ORDER_TYPE';
  end if;

  -- 3. Tạo đơn rỗng (nếu trùng mã đơn hiếm gặp thì sinh lại)
  for attempt in 1..5 loop
    begin
      insert into public.orders (order_code, order_type, table_id, customer_name, customer_phone,
                                 note, session_id, client_request_id, created_by)
      values (public.generate_order_code(p_order_type), p_order_type, v_table_id, v_name, v_phone,
              nullif(btrim(p_note), ''), p_session_id, p_client_request_id, p_created_by)
      returning * into v_order;
      exit;
    exception when unique_violation then
      if attempt = 5 then raise; end if;
    end;
  end loop;

  -- 4. Từng món: đọc giá thật, chụp lại tên + giá
  for v_item in select * from jsonb_array_elements(p_items) loop
    if coalesce(v_item->>'quantity', '') !~ '^[0-9]{1,2}$' then
      raise exception 'INVALID_QUANTITY';
    end if;
    v_qty := (v_item->>'quantity')::int;
    if v_qty < 1 then raise exception 'INVALID_QUANTITY'; end if;
    if length(v_item->>'note') > 200 then raise exception 'NOTE_TOO_LONG'; end if;

    select * into v_variant from public.product_variants
     where id = (v_item->>'variant_id')::uuid for share;
    if not found then raise exception 'PRODUCT_UNAVAILABLE' using hint = v_item->>'variant_id'; end if;
    select * into v_product from public.products where id = v_variant.product_id for share;

    if not v_variant.is_active or not v_product.is_active or not v_product.is_available
       or exists (select 1 from public.categories c
                   where c.id = v_product.category_id and not c.is_active) then
      v_label := v_product.name || case when v_variant.name = 'Mặc định' then ''
                                        else ' - size ' || v_variant.name end;
      -- backend đọc detail (tên món) và hint (variant_id) để báo cho khách
      raise exception 'PRODUCT_UNAVAILABLE' using detail = v_label, hint = v_variant.id::text;
    end if;

    insert into public.order_items (order_id, product_id, variant_id, product_name, variant_name,
                                    unit_price, quantity, note, subtotal)
    values (v_order.id, v_product.id, v_variant.id, v_product.name, v_variant.name,
            v_variant.price, v_qty, nullif(btrim(v_item->>'note'), ''), v_variant.price * v_qty);
    v_subtotal := v_subtotal + v_variant.price * v_qty;
  end loop;

  if v_subtotal <= 0 then raise exception 'INVALID_TOTAL'; end if;

  -- 5. Cập nhật tổng tiền
  update public.orders set subtotal = v_subtotal, total_amount = v_subtotal - discount
   where id = v_order.id returning * into v_order;

  -- 6. Thanh toán: tiền mặt = unpaid, chuyển khoản = pending (chờ nhân viên đối chiếu)
  insert into public.payments (order_id, method, amount, status)
  values (v_order.id, p_payment_method, v_order.total_amount,
          case when p_payment_method = 'bank_transfer' then 'pending'::public.payment_status
               else 'unpaid'::public.payment_status end);

  -- 7. Lịch sử
  insert into public.order_events (order_id, old_status, new_status, changed_by)
  values (v_order.id, null, 'pending', p_created_by);

  -- 8. Đánh dấu bàn có khách
  if v_table_id is not null then
    update public.dining_tables set status = 'occupied' where id = v_table_id;
  end if;

  return jsonb_build_object('order_id', v_order.id, 'order_code', v_order.order_code,
                            'total_amount', v_order.total_amount, 'duplicated', false);
end $$;

-- ---------- ĐỔI TRẠNG THÁI / HỦY ĐƠN (kèm audit log) ----------
create or replace function public.change_order_status(
  p_order_id uuid,
  p_new      public.order_status,
  p_actor    uuid,
  p_note     text default null
) returns public.orders
language plpgsql security definer set search_path = '' as $$
declare
  v_role  public.user_role := public.require_actor(p_actor);
  v_order public.orders%rowtype;
  v_old   public.order_status;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  v_old := v_order.status;
  if v_old = p_new then raise exception 'INVALID_TRANSITION'; end if;

  if p_new = 'cancelled' then
    if nullif(btrim(p_note), '') is null then raise exception 'CANCEL_REASON_REQUIRED'; end if;
    if v_old in ('preparing','ready') and v_role <> 'OWNER' then raise exception 'FORBIDDEN'; end if;
  end if;

  -- trigger enforce_order_transition chặn mọi bước không hợp lệ
  update public.orders set status = p_new where id = p_order_id returning * into v_order;

  insert into public.order_events (order_id, old_status, new_status, changed_by, note)
  values (p_order_id, v_old, p_new, p_actor, nullif(btrim(p_note), ''));

  -- Keep payment state consistent with cancellation in the same transaction.
  if p_new = 'cancelled' then
    update public.payments
       set status = case when status = 'paid' then 'refunded'::public.payment_status
                         else 'cancelled'::public.payment_status end
     where order_id = p_order_id
       and status in ('unpaid', 'pending', 'paid');
  end if;

  return v_order;
end $$;

-- ---------- XÁC NHẬN ĐÃ NHẬN TIỀN ----------
create or replace function public.confirm_payment(p_payment_id uuid, p_actor uuid)
returns public.payments
language plpgsql security definer set search_path = '' as $$
declare
  v_pay   public.payments%rowtype;
  v_order public.orders%rowtype;
  v_paid  numeric(12,0);
begin
  perform public.require_actor(p_actor);

  select o.* into v_order from public.orders o
    join public.payments p on p.order_id = o.id
   where p.id = p_payment_id for update of o;
  if not found then raise exception 'PAYMENT_NOT_FOUND'; end if;
  if v_order.status = 'cancelled' then raise exception 'ORDER_CANCELLED'; end if;

  select * into v_pay from public.payments where id = p_payment_id for update;
  if v_pay.status not in ('unpaid','pending') then raise exception 'PAYMENT_NOT_CONFIRMABLE'; end if;

  select coalesce(sum(amount), 0) into v_paid from public.payments
   where order_id = v_order.id and status = 'paid';
  if v_paid + v_pay.amount > v_order.total_amount then raise exception 'OVERPAYMENT'; end if;

  update public.payments set status = 'paid', confirmed_by = p_actor, paid_at = now()
   where id = p_payment_id returning * into v_pay;
  return v_pay;
end $$;

-- ---------- GHI NHẬN IN BILL ----------
create or replace function public.record_bill_print(p_order_id uuid, p_actor uuid)
returns public.bill_prints
language plpgsql security definer set search_path = '' as $$
declare
  v_copy  int;
  v_print public.bill_prints%rowtype;
begin
  perform public.require_actor(p_actor);

  update public.orders set print_count = print_count + 1, printed_at = now()
   where id = p_order_id returning print_count into v_copy;
  if v_copy is null then raise exception 'ORDER_NOT_FOUND'; end if;

  insert into public.bill_prints (order_id, printed_by, copy_number)
  values (p_order_id, p_actor, v_copy) returning * into v_print;
  return v_print;
end $$;

commit;
