-- Migration 002: đồng bộ payment khi hủy đơn.
-- Chỉ chạy SAU KHI migration 001 đã hoàn tất.
CREATE OR REPLACE FUNCTION public.change_order_status(
  p_order_id uuid,
  p_new public.order_status,
  p_actor uuid,
  p_note text DEFAULT NULL
) RETURNS public.orders
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_role public.user_role := public.require_actor(p_actor);
  v_order public.orders%rowtype;
  v_old public.order_status;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ORDER_NOT_FOUND'; END IF;
  v_old := v_order.status;
  IF v_old = p_new THEN RAISE EXCEPTION 'INVALID_TRANSITION'; END IF;

  IF p_new = 'cancelled' THEN
    IF nullif(btrim(p_note), '') IS NULL THEN RAISE EXCEPTION 'CANCEL_REASON_REQUIRED'; END IF;
    IF v_old IN ('preparing','ready') AND v_role <> 'OWNER' THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  END IF;

  UPDATE public.orders SET status = p_new WHERE id = p_order_id RETURNING * INTO v_order;
  INSERT INTO public.order_events (order_id, old_status, new_status, changed_by, note)
  VALUES (p_order_id, v_old, p_new, p_actor, nullif(btrim(p_note), ''));

  IF p_new = 'cancelled' THEN
    UPDATE public.payments
       SET status = CASE WHEN status = 'paid' THEN 'refunded'::public.payment_status
                         ELSE 'cancelled'::public.payment_status END
     WHERE order_id = p_order_id AND status IN ('unpaid','pending','paid');
  END IF;
  RETURN v_order;
END $$;
