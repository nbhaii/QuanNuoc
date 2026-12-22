-- =====================================================================
-- FILE 1/5: schema.sql  -  Kiểu dữ liệu, bảng, index
-- Chạy trên project Supabase MỚI, đúng 1 lần.
-- =====================================================================
begin;

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- ---------- ENUM ----------
create type public.user_role       as enum ('OWNER','STAFF');
create type public.order_type      as enum ('dine_in','takeaway');
create type public.order_status    as enum ('pending','confirmed','preparing','ready','completed','cancelled');
create type public.payment_method  as enum ('cash','bank_transfer');
create type public.payment_status  as enum ('unpaid','pending','paid','refunded','cancelled');
create type public.telegram_status as enum ('pending','sent','failed');
create type public.table_status    as enum ('empty','occupied','reserved');

-- ---------- NHÂN SỰ ----------
create table public.profiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  full_name  text not null,
  phone      text,
  role       public.user_role not null default 'STAFF',
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- THỰC ĐƠN ----------
create table public.categories (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(btrim(name)) > 0),
  description text,
  sort_order  int not null default 0,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);

create table public.products (
  id           uuid primary key default gen_random_uuid(),
  category_id  uuid references public.categories(id) on delete set null,
  name         text not null check (length(btrim(name)) > 0),
  description  text,
  image_url    text,
  is_available boolean not null default true,
  is_active    boolean not null default true,
  sort_order   int not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- Mỗi món có ít nhất 1 size. Món một giá dùng size 'Mặc định'.
create table public.product_variants (
  id         uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  name       text not null default 'Mặc định' check (length(btrim(name)) > 0),
  price      numeric(12,0) not null check (price > 0),
  is_active  boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  unique (product_id, name)
);

-- ---------- BÀN ----------
create table public.dining_tables (
  id         uuid primary key default gen_random_uuid(),
  table_name text not null unique,
  qr_token   text not null unique default encode(extensions.gen_random_bytes(16),'hex'),
  zone       text,
  capacity   int check (capacity > 0),
  is_active  boolean not null default true,
  status     public.table_status not null default 'empty',
  created_at timestamptz not null default now()
);

-- ---------- ĐƠN HÀNG ----------
create table public.orders (
  id                   uuid primary key default gen_random_uuid(),
  order_code           text not null unique,
  order_type           public.order_type not null,
  table_id             uuid references public.dining_tables(id) on delete set null,
  customer_name        text,
  customer_phone       text,
  status               public.order_status not null default 'pending',
  subtotal             numeric(12,0) not null default 0 check (subtotal >= 0),
  discount             numeric(12,0) not null default 0 check (discount >= 0),
  total_amount         numeric(12,0) not null default 0 check (total_amount >= 0),
  note                 text,
  session_id           uuid,
  client_request_id    text not null unique,
  created_by           uuid references public.profiles(id) on delete set null,
  telegram_notified_at timestamptz,
  printed_at           timestamptz,
  print_count          int not null default 0,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint orders_table_by_type check (
    (order_type = 'dine_in' and table_id is not null) or
    (order_type = 'takeaway' and table_id is null)),
  constraint orders_takeaway_contact check (
    order_type = 'dine_in' or (customer_name is not null and customer_phone is not null)),
  constraint orders_total_matches check (total_amount = subtotal - discount)
);

create table public.order_items (
  id           uuid primary key default gen_random_uuid(),
  order_id     uuid not null references public.orders(id) on delete cascade,
  product_id   uuid references public.products(id) on delete set null,
  variant_id   uuid references public.product_variants(id) on delete set null,
  product_name text not null,
  variant_name text not null,
  unit_price   numeric(12,0) not null check (unit_price >= 0),
  quantity     int not null check (quantity > 0),
  note         text,
  subtotal     numeric(12,0) not null check (subtotal >= 0),
  constraint order_items_subtotal_matches check (subtotal = unit_price * quantity)
);

create table public.payments (
  id           uuid primary key default gen_random_uuid(),
  order_id     uuid not null references public.orders(id) on delete cascade,
  method       public.payment_method not null,
  amount       numeric(12,0) not null check (amount > 0),
  status       public.payment_status not null default 'unpaid',
  confirmed_by uuid references public.profiles(id) on delete set null,
  paid_at      timestamptz,
  created_at   timestamptz not null default now(),
  constraint payments_paid_has_time check (status <> 'paid' or paid_at is not null)
);

create table public.order_events (
  id         uuid primary key default gen_random_uuid(),
  order_id   uuid not null references public.orders(id) on delete cascade,
  old_status public.order_status,
  new_status public.order_status not null,
  changed_by uuid references public.profiles(id) on delete set null,
  note       text,
  created_at timestamptz not null default now()
);

create table public.bill_prints (
  id          uuid primary key default gen_random_uuid(),
  order_id    uuid not null references public.orders(id) on delete cascade,
  printed_by  uuid references public.profiles(id) on delete set null,
  copy_number int not null default 1 check (copy_number > 0),
  created_at  timestamptz not null default now(),
  unique (order_id, copy_number)
);

-- ---------- CẤU HÌNH & TELEGRAM ----------
create table public.settings (
  key        text primary key,
  value      jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table public.telegram_recipients (
  id         uuid primary key default gen_random_uuid(),
  chat_id    text not null unique,
  name       text,
  is_active  boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.telegram_logs (
  id            uuid primary key default gen_random_uuid(),
  order_id      uuid references public.orders(id) on delete set null,
  chat_id       text not null,
  status        public.telegram_status not null default 'pending',
  error_message text,
  retry_count   int not null default 0,
  created_at    timestamptz not null default now()
);

-- Nhật ký thao tác không gắn với đơn (vd: đổi mã QR)
create table public.audit_logs (
  id         uuid primary key default gen_random_uuid(),
  actor_id   uuid references public.profiles(id) on delete set null,
  action     text not null,
  target_id  uuid,
  note       text,
  created_at timestamptz not null default now()
);

-- ---------- INDEX ----------
create index idx_variants_product on public.product_variants (product_id);
create index idx_orders_status_created on public.orders (status, created_at desc);
create index idx_orders_created_at     on public.orders (created_at desc);
create index idx_orders_table          on public.orders (table_id);
create index idx_orders_session        on public.orders (session_id) where session_id is not null;
create index idx_order_items_order     on public.order_items (order_id);
create index idx_payments_order        on public.payments (order_id);
create index idx_order_events_order    on public.order_events (order_id, created_at desc);
create index idx_products_cat          on public.products (category_id);
create index idx_products_active       on public.products (is_active, is_available);
create index idx_tables_qr_active      on public.dining_tables (qr_token) where is_active = true;
create index idx_tg_logs_status        on public.telegram_logs (status, created_at);

commit;
