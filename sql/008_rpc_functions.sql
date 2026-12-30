-- يُعاد تعريف draw_winner في 010
CREATE OR REPLACE FUNCTION public.confirm_payment(p_payment_id UUID, p_ticket_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_amount NUMERIC;
    v_ticket_price NUMERIC;
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'only admins can confirm payments';
    END IF;
    SELECT amount INTO v_amount FROM public.payments
    WHERE id = p_payment_id AND ticket_id = p_ticket_id AND status = 'pending';
    IF NOT FOUND THEN
        RAISE EXCEPTION 'payment not found or not pending';
    END IF;
    SELECT price INTO v_ticket_price FROM public.tickets WHERE id = p_ticket_id;
    IF v_amount <> v_ticket_price THEN
        RAISE EXCEPTION 'payment amount does not match ticket price';
    END IF;
    UPDATE public.payments SET status = 'confirmed', reviewed_by = auth.uid(), reviewed_at = now()
    WHERE id = p_payment_id;
    UPDATE public.tickets SET status = 'confirmed', confirmed_by = auth.uid(), confirmed_at = now()
    WHERE id = p_ticket_id;
    INSERT INTO public.audit_log (actor_id, action, entity_type, entity_id, details)
    VALUES (auth.uid(), 'confirm_payment', 'payment', p_payment_id,
        jsonb_build_object('ticket_id', p_ticket_id, 'amount', v_amount));
END;
$$;

CREATE OR REPLACE FUNCTION public.reject_payment(p_payment_id UUID, p_reason TEXT DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_ticket_id UUID;
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'only admins can reject payments';
    END IF;
    SELECT ticket_id INTO v_ticket_id FROM public.payments
    WHERE id = p_payment_id AND status = 'pending';
    IF NOT FOUND THEN
        RAISE EXCEPTION 'payment not found or not pending';
    END IF;
    UPDATE public.payments SET status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now(),
        notes = COALESCE(p_reason, notes) WHERE id = p_payment_id;
    UPDATE public.tickets SET status = 'rejected' WHERE id = v_ticket_id;
    INSERT INTO public.audit_log (actor_id, action, entity_type, entity_id, details)
    VALUES (auth.uid(), 'reject_payment', 'payment', p_payment_id,
        jsonb_build_object('ticket_id', v_ticket_id, 'reason', p_reason));
END;
$$;
GRANT EXECUTE ON FUNCTION public.confirm_payment(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reject_payment(UUID, TEXT) TO authenticated;
CREATE OR REPLACE FUNCTION public.draw_winner(p_draw_id UUID)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_winner_ticket_id UUID;
    v_status TEXT;
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'only admins can run a draw';
    END IF;
    SELECT status INTO v_status FROM public.draws WHERE id = p_draw_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'draw not found';
    END IF;
    IF v_status NOT IN ('open', 'closed') THEN
        RAISE EXCEPTION 'draw cannot be drawn in current status: %', v_status;
    END IF;
    SELECT id INTO v_winner_ticket_id
    FROM public.tickets WHERE draw_id = p_draw_id AND status = 'confirmed'
    ORDER BY random() LIMIT 1;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'no confirmed tickets to draw from';
    END IF;
    UPDATE public.tickets SET status = 'winner' WHERE id = v_winner_ticket_id;
    UPDATE public.draws SET status = 'drawn',
        winner_ticket_id = v_winner_ticket_id
    WHERE id = p_draw_id;
    INSERT INTO public.audit_log (actor_id, action, entity_type, entity_id, details)
    VALUES (auth.uid(), 'draw_winner', 'draw', p_draw_id,
        jsonb_build_object('winner_ticket_id', v_winner_ticket_id));
    RETURN v_winner_ticket_id;
END;
$$;
GRANT EXECUTE ON FUNCTION public.draw_winner(UUID) TO authenticated;
