-- TD83 Phase 2D: optional toppings and sugar/ice preferences with immutable order snapshots.
-- Additive migration. It does not delete or rewrite historical order data.
begin;

alter table public.products
  add column if not exists allow_sugar_level boolean not null default true,
  add column if not exists allow_ice_level boolean not null default true;

create table if not exists public.toppings (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 80),
  price numeric(12,0) not null check (price >= 0),
  is_active boolean not null default true,
  sort_order integer not null default 0 check (sort_order >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists uq_toppings_name_ci on public.toppings (lower(name));

create table if not exists public.product_toppings (
  product_id uuid not null references public.products(id) on delete cascade,
  topping_id uuid not null references public.toppings(id) on delete restrict,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (product_id, topping_id)
);

alter table public.order_items
  add column if not exists customization_total numeric(12,0) not null default 0,
  add column if not exists customizations jsonb not null default '{}'::jsonb;

alter table public.order_items drop constraint if exists order_items_subtotal_matches;
alter table public.order_items
  add constraint order_items_subtotal_matches
  check (subtotal = (unit_price + customization_total) * quantity);

create index if not exists idx_product_toppings_product on public.product_toppings(product_id);
create index if not exists idx_product_toppings_topping on public.product_toppings(topping_id);

alter table public.toppings enable row level security;
alter table public.product_toppings enable row level security;
revoke all on public.toppings, public.product_toppings from anon, authenticated;
grant select, insert, update, delete on public.toppings, public.product_toppings to service_role;
-- Public menu is served by the backend service role; clients never query these tables directly.

create or replace function public.create_order(
  p_client_request_id text,
  p_order_type public.order_type,
  p_items jsonb,
  p_qr_token text default null,
  p_customer_name text default null,
  p_customer_phone text default null,
  p_note text default null,
  p_session_id uuid default null,
  p_payment_method public.payment_method default 'cash',
  p_created_by uuid default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders%rowtype;
  v_product public.products%rowtype;
  v_item jsonb;
  v_variant public.product_variants%rowtype;
  v_topping record;
  v_table_id uuid;
  v_qty integer;
  v_topping_qty integer;
  v_item_custom_total numeric(12,0);
  v_item_subtotal numeric(12,0);
  v_subtotal numeric(12,0) := 0;
  v_customizations jsonb;
  v_topping_snapshots jsonb;
  v_sugar text;
  v_ice text;
  v_topping_input jsonb;
begin
  if coalesce(length(p_client_request_id), 0) not between 8 and 100 then raise exception 'INVALID_REQUEST_ID'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_client_request_id, 0));
  select * into v_order from public.orders where client_request_id = p_client_request_id;
  if found then
    return jsonb_build_object('order_id',v_order.id,'order_code',v_order.order_code,'total_amount',v_order.total_amount,'duplicated',true);
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 50 then
    raise exception 'INVALID_ITEMS';
  end if;
  if length(p_note) > 500 then raise exception 'NOTE_TOO_LONG'; end if;
  if p_order_type <> 'dine_in' then raise exception 'INVALID_ORDER_TYPE'; end if;

  select id into v_table_id from public.dining_tables where qr_token = p_qr_token and is_active for update;
  if v_table_id is null then raise exception 'INVALID_QR_TOKEN'; end if;
  if exists(select 1 from public.orders where table_id=v_table_id and status not in ('completed','cancelled')) then
    raise exception 'TABLE_HAS_OPEN_ORDER';
  end if;

  for attempt in 1..5 loop
    begin
      insert into public.orders(order_code,order_type,table_id,note,session_id,client_request_id,created_by)
      values(public.generate_order_code('dine_in'),'dine_in',v_table_id,nullif(btrim(p_note),''),p_session_id,p_client_request_id,p_created_by)
      returning * into v_order;
      exit;
    exception when unique_violation then
      if attempt=5 then raise; end if;
    end;
  end loop;

  for v_item in select * from jsonb_array_elements(p_items) loop
    if coalesce(v_item->>'quantity','') !~ '^[0-9]{1,2}$' then raise exception 'INVALID_QUANTITY'; end if;
    v_qty := (v_item->>'quantity')::integer;
    if v_qty not between 1 and 99 then raise exception 'INVALID_QUANTITY'; end if;
    if length(v_item->>'note') > 200 then raise exception 'NOTE_TOO_LONG'; end if;
    if coalesce(v_item->>'variant_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
      raise exception 'PRODUCT_UNAVAILABLE';
    end if;
    select * into v_variant from public.product_variants where id=(v_item->>'variant_id')::uuid for share;
    if not found then raise exception 'PRODUCT_UNAVAILABLE'; end if;
    select * into v_product from public.products where id=v_variant.product_id for share;
    if not v_variant.is_active or not v_product.is_active or not v_product.is_available
       or exists(select 1 from public.categories c where c.id=v_product.category_id and not c.is_active) then
      raise exception 'PRODUCT_UNAVAILABLE';
    end if;

    v_sugar := coalesce(v_item->>'sugar_level','100');
    v_ice := coalesce(v_item->>'ice_level','100');
    if v_sugar not in ('0','25','50','75','100') or (not v_product.allow_sugar_level and v_sugar <> '100') then
      raise exception 'INVALID_SUGAR_LEVEL';
    end if;
    if v_ice not in ('0','25','50','75','100') or (not v_product.allow_ice_level and v_ice <> '100') then
      raise exception 'INVALID_ICE_LEVEL';
    end if;

    v_topping_input := coalesce(v_item->'toppings','[]'::jsonb);
    if jsonb_typeof(v_topping_input) <> 'array' or jsonb_array_length(v_topping_input) > 10 then
      raise exception 'INVALID_TOPPINGS';
    end if;
    v_item_custom_total := 0;
    v_topping_snapshots := '[]'::jsonb;
    for v_topping in
      select t.id,t.name,t.price, x.qty
      from jsonb_to_recordset(v_topping_input) as x(topping_id uuid, qty integer)
      join public.product_toppings pt on pt.product_id=v_product.id and pt.topping_id=x.topping_id and pt.is_active
      join public.toppings t on t.id=pt.topping_id and t.is_active
      order by t.sort_order,t.name
      for share of t,pt
    loop
      if v_topping.qty is null or v_topping.qty not between 1 and 5 then raise exception 'INVALID_TOPPING_QUANTITY'; end if;
      v_item_custom_total := v_item_custom_total + v_topping.price * v_topping.qty;
      v_topping_snapshots := v_topping_snapshots || jsonb_build_array(jsonb_build_object(
        'topping_id',v_topping.id,'name',v_topping.name,'unit_price',v_topping.price,'quantity',v_topping.qty));
    end loop;
    if jsonb_array_length(v_topping_input) <> jsonb_array_length(v_topping_snapshots) then raise exception 'INVALID_TOPPINGS'; end if;

    v_customizations := jsonb_build_object('sugar_level',v_sugar,'ice_level',v_ice,'toppings',v_topping_snapshots);
    v_item_subtotal := (v_variant.price + v_item_custom_total) * v_qty;
    insert into public.order_items(order_id,product_id,variant_id,product_name,variant_name,unit_price,quantity,note,subtotal,customization_total,customizations)
    values(v_order.id,v_product.id,v_variant.id,v_product.name,v_variant.name,v_variant.price,v_qty,
      nullif(btrim(v_item->>'note'),''),v_item_subtotal,v_item_custom_total,v_customizations);
    v_subtotal := v_subtotal + v_item_subtotal;
  end loop;
  if v_subtotal <= 0 then raise exception 'INVALID_TOTAL'; end if;
  update public.orders set subtotal=v_subtotal,total_amount=v_subtotal-discount where id=v_order.id returning * into v_order;
  insert into public.payments(order_id,method,amount,status)
  values(v_order.id,p_payment_method,v_order.total_amount,
    case when p_payment_method='bank_transfer' then 'pending'::public.payment_status else 'unpaid'::public.payment_status end);
  insert into public.order_events(order_id,old_status,new_status,changed_by) values(v_order.id,null,'pending',p_created_by);
  update public.dining_tables set status='occupied' where id=v_table_id;
  return jsonb_build_object('order_id',v_order.id,'order_code',v_order.order_code,'total_amount',v_order.total_amount,'duplicated',false);
end $$;

commit;
