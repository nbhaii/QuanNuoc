-- ============ DASHBOARD: TỔNG QUAN ============
-- p_from/p_to là NGÀY theo giờ Việt Nam (gồm cả 2 đầu)
create or replace function dashboard_summary(p_from date, p_to date)
returns jsonb
language sql stable security definer set search_path = public as $$
  with r as (
    select (p_from::timestamp at time zone 'Asia/Ho_Chi_Minh') as t0,
           ((p_to + 1)::timestamp at time zone 'Asia/Ho_Chi_Minh') as t1
  )
  select jsonb_build_object(
    'revenue', coalesce((
      select sum(p.amount) from payments p
      join orders o on o.id = p.order_id, r
      where p.status = 'paid' and o.status <> 'cancelled'
        and p.paid_at >= r.t0 and p.paid_at < r.t1), 0),
    'paid_orders', (
      select count(distinct p.order_id) from payments p
      join orders o on o.id = p.order_id, r
      where p.status = 'paid' and o.status <> 'cancelled'
        and p.paid_at >= r.t0 and p.paid_at < r.t1),
    'total_orders', (select count(*) from orders o, r
      where o.created_at >= r.t0 and o.created_at < r.t1),
    'completed', (select count(*) from orders o, r
      where o.status = 'completed' and o.created_at >= r.t0 and o.created_at < r.t1),
    'cancelled', (select count(*) from orders o, r
      where o.status = 'cancelled' and o.created_at >= r.t0 and o.created_at < r.t1),
    -- đơn đang mở TẠI THỜI ĐIỂM HIỆN TẠI (không phụ thuộc khoảng ngày)
    'processing', (select count(*) from orders
      where status in ('pending','confirmed','preparing','ready')),
    -- số món đã bán = SUM(quantity), bỏ đơn đã hủy
    'items_sold', coalesce((
      select sum(oi.quantity) from order_items oi
      join orders o on o.id = oi.order_id, r
      where o.status <> 'cancelled'
        and o.created_at >= r.t0 and o.created_at < r.t1), 0)
  );
$$;

-- ============ DASHBOARD: CHUỖI DOANH THU ============
-- p_group: 'day' | 'week' | 'month'  (backend đã whitelist)
create or replace function revenue_series(p_from date, p_to date, p_group text)
returns table (bucket date, revenue numeric, paid_orders bigint)
language sql stable security definer set search_path = public as $$
  with buckets as (
    select generate_series(
             date_trunc(p_group, p_from::timestamp),
             date_trunc(p_group, p_to::timestamp),
             ('1 ' || p_group)::interval)::date as b
  ), agg as (
    select date_trunc(p_group, (p.paid_at at time zone 'Asia/Ho_Chi_Minh'))::date as b,
           sum(p.amount) as rev,
           count(distinct p.order_id) as cnt
    from payments p join orders o on o.id = p.order_id
    where p.status = 'paid' and o.status <> 'cancelled'
      and p.paid_at >= (p_from::timestamp at time zone 'Asia/Ho_Chi_Minh')
      and p.paid_at <  ((p_to + 1)::timestamp at time zone 'Asia/Ho_Chi_Minh')
    group by 1
  )
  select buckets.b, coalesce(agg.rev, 0), coalesce(agg.cnt, 0)
  from buckets left join agg on agg.b = buckets.b
  order by buckets.b;
$$;

-- ============ QUYỀN: chỉ backend (service_role) ============
revoke all on function dashboard_summary(date, date)    from public, anon, authenticated;
revoke all on function revenue_series(date, date, text) from public, anon, authenticated;
grant execute on function dashboard_summary(date, date)    to service_role;
grant execute on function revenue_series(date, date, text) to service_role;
