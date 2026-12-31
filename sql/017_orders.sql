begin;
alter table public.payments add column order_id uuid not null default gen_random_uuid();
create index payments_by_order on public.payments(order_id);
alter table public.profiles add column purchasing_paused boolean not null default false;

create function public.pause_purchases(p_user uuid,p_paused boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
    if public.is_admin() is not true then raise exception 'Forbidden'; end if;
    update public.profiles set purchasing_paused=p_paused where id=p_user and role='user';
    if not found then raise exception 'Invalid user'; end if;
    insert into public.audit_log(actor_id,action,entity_type,entity_id)
    values(auth.uid(),case when p_paused then 'pause' else 'resume' end,'profile',p_user);
end $$;

create function public.buy_order(p_draw uuid,p_sender text,p_method text,p_note text,p_quantity int,p_order uuid)
returns table(ticket_number integer,reference text,price numeric)
language plpgsql security definer set search_path='' as $$
declare
    item public.tickets;
    ref text;
begin
    if p_quantity is null or p_quantity not between 1 and 20 or p_order is null then
        raise exception 'اختر من 1 إلى 20 قسيمة'; end if;
    perform 1 from public.profiles where id=auth.uid() and not purchasing_paused for share;
    if not found then raise exception 'الشراء موقوف لهذا الحساب'; end if;
    perform pg_advisory_xact_lock(hashtextextended(p_order::text,0));
    if exists(select 1 from public.payments where order_id=p_order) then
        if (select count(*) from public.payments p join public.tickets t on t.id=p.ticket_id
            where p.order_id=p_order and t.user_id=auth.uid() and t.draw_id=p_draw
              and t.sender_name=trim(p_sender) and t.payment_method=p_method
              and t.transfer_note is not distinct from p_note) <> p_quantity then
            raise exception 'تحقق من طلبك السابق في قسائمي'; end if;
    else
        for i in 1..p_quantity loop
            item := public.buy_ticket(p_draw,p_sender,p_method,p_note);
            ref := coalesce(ref,item.payment_reference);
            update public.payments set order_id=p_order,reference=ref where ticket_id=item.id;
        end loop;
    end if;
    return query select t.ticket_number,p.reference,t.price from public.payments p
        join public.tickets t on t.id=p.ticket_id where p.order_id=p_order and t.user_id=auth.uid()
        order by t.ticket_number;
end $$;

create function public.review_order(p_order uuid,p_confirm boolean,p_reason text) returns void
language plpgsql security definer set search_path='' as $$
declare r public.payments;
begin
    if public.is_admin() is not true or p_confirm is null then raise exception 'Forbidden'; end if;
    for r in select * from public.payments where order_id=p_order order by id for update loop
        if p_confirm then perform public.confirm_payment(r.id,r.ticket_id);
        else perform public.reject_payment(r.id,p_reason); end if;
    end loop;
    if not found then raise exception 'Order missing'; end if;
end $$;

revoke execute on function public.buy_ticket(uuid,text,text,text),public.confirm_payment(uuid,uuid),public.reject_payment(uuid,text) from public,anon,authenticated;
revoke execute on function public.pause_purchases(uuid,boolean),public.buy_order(uuid,text,text,text,int,uuid),public.review_order(uuid,boolean,text) from public,anon;
grant execute on function public.pause_purchases(uuid,boolean),public.buy_order(uuid,text,text,text,int,uuid),public.review_order(uuid,boolean,text) to authenticated;
commit;
