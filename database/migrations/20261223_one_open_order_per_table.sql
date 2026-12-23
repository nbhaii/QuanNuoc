-- TD83: enforce at most one active order for each dining table.
-- Safe-by-default migration: if existing data violates the rule, abort without changing rows.
begin;

do $$
declare
  v_conflicts text;
begin
  select string_agg(format('%s (%s đơn mở)', table_id, open_count), ', ')
    into v_conflicts
  from (
    select table_id, count(*) as open_count
    from public.orders
    where table_id is not null
      and status not in ('completed', 'cancelled')
    group by table_id
    having count(*) > 1
  ) conflicts;

  if v_conflicts is not null then
    raise exception 'DUPLICATE_OPEN_ORDERS_EXIST: %', v_conflicts
      using hint = 'Không có dữ liệu nào bị thay đổi. Hãy rà soát thủ công các đơn đang mở của từng bàn rồi chạy lại migration.';
  end if;
end $$;

-- Database-level race-condition guard. Closed orders are excluded.
create unique index if not exists uq_orders_one_open_per_table
  on public.orders (table_id)
  where table_id is not null
    and status not in ('completed', 'cancelled');

-- Replace create_order: lock the table row, reject an existing open order,
-- then rely on the unique partial index as the final concurrency guard.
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

  -- Idempotency: a retry of the same request returns the original order.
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

  -- TD83 only accepts dine-in QR orders. The row lock serializes submissions
  -- from different phones scanning the same table QR.
  if p_order_type <> 'dine_in' then
    raise exception 'INVALID_ORDER_TYPE';
  end if;

  select id into v_table_id
    from public.dining_tables
   where qr_token = p_qr_token and is_active
   for update;
  if v_table_id is null then raise exception 'INVALID_QR_TOKEN'; end if;

  if exists (
    select 1 from public.orders
     where table_id = v_table_id
       and status not in ('completed', 'cancelled')
  ) then
    raise exception 'TABLE_HAS_OPEN_ORDER';
  end if;

  -- Insert order only after table is locked and confirmed free.
  for attempt in 1..5 loop
    begin
      insert into public.orders (order_code, order_type, table_id, customer_name, customer_phone,
                                 note, session_id, client_request_id, created_by)
      values (public.generate_order_code('dine_in'), 'dine_in', v_table_id, null, null,
              nullif(btrim(p_note), ''), p_session_id, p_client_request_id, p_created_by)
      returning * into v_order;
      exit;
    exception when unique_violation then
      if attempt = 5 then raise; end if;
    end;
  end loop;

  -- Always resolve variant/product and price from the database.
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
      raise exception 'PRODUCT_UNAVAILABLE' using detail = v_label, hint = v_variant.id::text;
    end if;

    insert into public.order_items (order_id, product_id, variant_id, product_name, variant_name,
                                    unit_price, quantity, note, subtotal)
    values (v_order.id, v_product.id, v_variant.id, v_product.name, v_variant.name,
            v_variant.price, v_qty, nullif(btrim(v_item->>'note'), ''), v_variant.price * v_qty);
    v_subtotal := v_subtotal + v_variant.price * v_qty;
  end loop;

  if v_subtotal <= 0 then raise exception 'INVALID_TOTAL'; end if;

  update public.orders set subtotal = v_subtotal, total_amount = v_subtotal - discount
   where id = v_order.id returning * into v_order;

  -- Bank transfer is pending until a staff member verifies the actual credit.
  insert into public.payments (order_id, method, amount, status)
  values (v_order.id, p_payment_method, v_order.total_amount,
          case when p_payment_method = 'bank_transfer' then 'pending'::public.payment_status
               else 'unpaid'::public.payment_status end);

  insert into public.order_events (order_id, old_status, new_status, changed_by)
  values (v_order.id, null, 'pending', p_created_by);

  update public.dining_tables set status = 'occupied' where id = v_table_id;

  return jsonb_build_object('order_id', v_order.id, 'order_code', v_order.order_code,
                            'total_amount', v_order.total_amount, 'duplicated', false);
end $$;

commit;
