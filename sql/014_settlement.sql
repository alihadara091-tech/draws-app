begin;
revoke insert,update,delete on public.audit_log from public,anon,authenticated;
-- Serialize review decisions so the second reviewer sees the final state.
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
    WHERE id = p_payment_id AND ticket_id = p_ticket_id AND status = 'pending' FOR UPDATE;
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
    WHERE id = p_payment_id AND status = 'pending' FOR UPDATE;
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

-- Only trusted database jobs and the checked wrapper can invoke this function.
create function public.settle_draw(p_draw_id uuid, automatic boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare
    d public.draws;
    w public.tickets;
    confirmed_count bigint;
begin
    select * into d from public.draws where id=p_draw_id for update;
    if not found or d.status not in ('open','closed') then
        raise exception 'draw cannot be drawn in current status';
    end if;
    if automatic then
        select count(*) into confirmed_count from public.tickets
          where draw_id=d.id and status='confirmed';
        if not (coalesce(d.draw_date<=clock_timestamp(),false)
                or coalesce(confirmed_count>=d.max_tickets,false)) then
            return null;
        end if;
    end if;
    if exists(select 1 from public.tickets t left join public.payments p on p.ticket_id=t.id
        where t.draw_id=d.id and (t.status='pending_payment' or p.status='pending')) then
        if automatic then return null; end if;
        raise exception 'راجع الدفعات المعلّقة قبل السحب';
    end if;
    select * into w from public.tickets where draw_id=d.id and status='confirmed'
      order by random() limit 1 for update;
    if not found then
        if automatic then return null; end if;
        raise exception 'no confirmed tickets to draw from';
    end if;
    update public.tickets set status='winner' where id=w.id;
    update public.draws set status='drawn',winner_ticket_id=w.id,
      winner_ticket_number=w.ticket_number,winner_sender_name=w.sender_name where id=d.id;
    insert into public.audit_log(actor_id,action,entity_type,entity_id,details)
      values(auth.uid(),'draw_winner','draw',d.id,jsonb_build_object(
        'winner_ticket_id',w.id,'ticket_number',w.ticket_number,'automatic',automatic));
    return w.id;
end $$;
revoke all on function public.settle_draw(uuid,boolean) from public,anon,authenticated;

create or replace function public.draw_winner(p_draw_id uuid)
returns uuid language plpgsql security definer set search_path='' as $$
begin
    if public.is_admin() is not true then raise exception 'Forbidden'; end if;
    return public.settle_draw(p_draw_id,false);
end $$;

create function public.run_due_draws() returns void
language plpgsql security invoker set search_path='' as $$
declare item record;
begin
    for item in select id from public.draws where status in ('open','closed')
      order by id for update skip locked loop
        perform public.settle_draw(item.id,true);
    end loop;
end $$;
revoke all on function public.run_due_draws() from public,anon,authenticated;
commit;
