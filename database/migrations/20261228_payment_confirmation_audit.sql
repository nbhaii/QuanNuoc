-- TD83 Phase 2: audit manual payment confirmation atomically.
-- Reuses the existing audit_logs table; does not create or alter tables.
begin;

create or replace function public.confirm_payment(p_payment_id uuid, p_actor uuid)
returns public.payments
language plpgsql security definer set search_path = '' as $$
declare
  v_pay   public.payments%rowtype;
  v_order public.orders%rowtype;
  v_paid  numeric(12,0);
begin
  perform public.require_actor(p_actor);

  select o.* into v_order
    from public.orders o
    join public.payments p on p.order_id = o.id
   where p.id = p_payment_id
   for update of o;
  if not found then raise exception 'PAYMENT_NOT_FOUND'; end if;
  if v_order.status = 'cancelled' then raise exception 'ORDER_CANCELLED'; end if;

  select * into v_pay from public.payments where id = p_payment_id for update;
  if v_pay.status not in ('unpaid', 'pending') then
    raise exception 'PAYMENT_NOT_CONFIRMABLE';
  end if;

  select coalesce(sum(amount), 0) into v_paid
    from public.payments
   where order_id = v_order.id and status = 'paid';
  if v_paid + v_pay.amount > v_order.total_amount then raise exception 'OVERPAYMENT'; end if;

  update public.payments
     set status = 'paid', confirmed_by = p_actor, paid_at = now()
   where id = p_payment_id
   returning * into v_pay;

  insert into public.audit_logs (actor_id, action, target_id, note)
  values (
    p_actor,
    'PAYMENT_CONFIRMED',
    v_pay.id,
    format('order_id=%s; method=%s; amount=%s', v_order.id, v_pay.method, v_pay.amount)
  );

  return v_pay;
end $$;

commit;
