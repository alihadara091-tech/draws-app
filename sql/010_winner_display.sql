ALTER TABLE public.draws ADD COLUMN IF NOT EXISTS winner_ticket_number INTEGER;
ALTER TABLE public.draws ADD COLUMN IF NOT EXISTS winner_sender_name TEXT;

CREATE OR REPLACE FUNCTION public.draw_winner(p_draw_id UUID)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_winner_ticket_id UUID;
    v_ticket_number INTEGER;
    v_sender_name TEXT;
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
    SELECT id, ticket_number, sender_name INTO v_winner_ticket_id, v_ticket_number, v_sender_name
    FROM public.tickets WHERE draw_id = p_draw_id AND status = 'confirmed'
    ORDER BY random() LIMIT 1;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'no confirmed tickets to draw from';
    END IF;
    UPDATE public.tickets SET status = 'winner' WHERE id = v_winner_ticket_id;
    UPDATE public.draws SET status = 'drawn',
        winner_ticket_id = v_winner_ticket_id,
        winner_ticket_number = v_ticket_number,
        winner_sender_name = v_sender_name
    WHERE id = p_draw_id;
    INSERT INTO public.audit_log (actor_id, action, entity_type, entity_id, details)
    VALUES (auth.uid(), 'draw_winner', 'draw', p_draw_id,
        jsonb_build_object('winner_ticket_id', v_winner_ticket_id, 'ticket_number', v_ticket_number));
    RETURN v_winner_ticket_id;
END;
$$;
GRANT EXECUTE ON FUNCTION public.draw_winner(UUID) TO authenticated;

UPDATE public.draws d SET winner_ticket_number = t.ticket_number,
    winner_sender_name = t.sender_name
FROM public.tickets t WHERE d.winner_ticket_id = t.id AND d.winner_ticket_number IS NULL;
