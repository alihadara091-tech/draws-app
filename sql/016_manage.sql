begin;
create function public.manage_draw(p_id uuid,p_status text,p_title text,p_price numeric,p_limit int,p_date timestamptz,p_prize text)
returns void language plpgsql security definer set search_path='' as $$
declare d public.draws;
begin
    if public.is_admin() is not true then raise exception 'Forbidden'; end if;
    select * into strict d from public.draws where id=p_id for update;
    if d.status not in ('open','draft','closed') or p_status not in ('open','draft','closed','cancelled')
        or nullif(trim(p_title),'') is null then raise exception 'بيانات غير صالحة'; end if;
    if exists(select 1 from public.tickets where draw_id=d.id) and
        (p_status not in ('open','closed') or (p_price,p_limit,p_date,trim(p_title),p_prize)
        is distinct from (d.ticket_price,d.max_tickets,d.draw_date,d.title,d.prize_description))
        then raise exception 'بعد أول حجز يمكن فقط فتح السحب أو إغلاقه'; end if;
    if p_status='open' and (p_date<=now() or not exists(select 1 from public.products where id=d.product_id and active))
        then raise exception 'تحقق من موعد السحب وتفعيل المنتج'; end if;
    update public.draws set title=trim(p_title),ticket_price=p_price,max_tickets=p_limit,
        draw_date=p_date,prize_description=p_prize,status=p_status where id=p_id;
    insert into public.audit_log(actor_id,action,entity_type,entity_id,details)
        values(auth.uid(),'manage_draw','draw',p_id,jsonb_build_object('status',p_status));
end $$;
revoke execute on function public.manage_draw(uuid,text,text,numeric,int,timestamptz,text) from public,anon;
grant execute on function public.manage_draw(uuid,text,text,numeric,int,timestamptz,text) to authenticated;
commit;
