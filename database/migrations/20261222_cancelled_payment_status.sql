-- Migration: synchronize payment state when an order is cancelled.
-- Safe to apply to an existing Supabase database.
-- Run this file as a whole in Supabase SQL Editor.

alter type public.payment_status add value if not exists 'cancelled';
commit;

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

  update public.orders set status = p_new where id = p_order_id returning * into v_order;

  insert into public.order_events (order_id, old_status, new_status, changed_by, note)
  values (p_order_id, v_old, p_new, p_actor, nullif(btrim(p_note), ''));

  -- Paid orders become refunded; unpaid/pending payments become cancelled.
  if p_new = 'cancelled' then
    update public.payments
       set status = case when status = 'paid' then 'refunded'::public.payment_status
                         else 'cancelled'::public.payment_status end
     where order_id = p_order_id
       and status in ('unpaid', 'pending', 'paid');
  end if;

  return v_order;
end $$;
