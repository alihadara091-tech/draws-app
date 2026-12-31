begin;
-- Demo and paid entries cannot share a draw. Existing draws remain demo.
alter table public.draws add column if not exists payment_mode text not null default 'demo'
    check (payment_mode in ('demo','live'));
create table if not exists draws_private.payment_settings (
    singleton boolean primary key default true check (singleton),
    enabled boolean not null default false,
    method text check (method in ('iban','kolay_adres')),
    recipient text,
    destination text,
    permit_reference text,
    updated_at timestamptz not null default now(),
    updated_by uuid references public.profiles(id)
);
insert into draws_private.payment_settings(singleton) values(true) on conflict do nothing;
create table if not exists draws_private.order_instructions (
    order_id uuid primary key,
    user_id uuid not null references public.profiles(id),
    draw_id uuid not null references public.draws(id),
    method text not null check (method in ('iban','kolay_adres')),
    recipient text not null,
    destination text not null,
    created_at timestamptz not null default now()
);
alter table draws_private.payment_settings enable row level security;
alter table draws_private.order_instructions enable row level security;
revoke all on draws_private.payment_settings,draws_private.order_instructions from public,anon,authenticated;

create or replace function public.get_payment_settings() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
    if public.is_admin() is not true then raise exception 'only admins' using errcode='42501'; end if;
    return (select jsonb_build_object('enabled',enabled,'method',method,'recipient',recipient,
        'destination',destination,'permit_reference',permit_reference) from draws_private.payment_settings where singleton);
end $$;

create or replace function public.set_payment_settings(p_enabled boolean,p_method text,p_recipient text,p_destination text,p_permit_reference text) returns void
language plpgsql security definer set search_path='' as $$
declare normalized text; iban_digits text;
begin
    if public.is_admin() is not true then raise exception 'only admins' using errcode='42501'; end if;
    if p_enabled is null or p_method is null or p_method not in ('iban','kolay_adres')
        or nullif(trim(p_recipient),'') is null or length(trim(p_recipient))>160
        or nullif(trim(p_destination),'') is null or length(trim(p_destination))>160
        or length(coalesce(trim(p_permit_reference),''))>160 then raise exception 'تحقق من بيانات التحويل'; end if;
    normalized := trim(p_destination);
    if p_method='iban' then
        normalized:=upper(regexp_replace(normalized,'[[:space:]]','','g'));
        if normalized !~ '^TR[0-9]{24}$' then raise exception 'أدخل IBAN تركياً صحيحاً'; end if;
        iban_digits:=substr(normalized,5) || '2927' || substr(normalized,3,2);
        if mod(iban_digits::numeric,97)<>1 then raise exception 'رقم IBAN غير صحيح'; end if;
    end if;
    if p_enabled and nullif(trim(p_permit_reference),'') is null then raise exception 'أدخل مرجع التصريح'; end if;
    update draws_private.payment_settings set enabled=p_enabled,method=p_method,recipient=trim(p_recipient),
        destination=normalized,permit_reference=nullif(trim(p_permit_reference),''),updated_by=auth.uid(),updated_at=now()
        where singleton;
    if not found then raise exception 'Payment settings missing'; end if;
    insert into public.audit_log(actor_id,action,entity_type,details)
        values(auth.uid(),'payment_settings','draw',jsonb_build_object('enabled',p_enabled,'method',p_method));
end $$;

create or replace function public.set_draw_payment_mode(p_draw uuid,p_mode text) returns void
language plpgsql security definer set search_path='' as $$
declare d public.draws;
begin
    if public.is_admin() is not true then raise exception 'only admins' using errcode='42501'; end if;
    if p_mode is null or p_mode not in ('demo','live') then raise exception 'Invalid payment mode'; end if;
    select * into d from public.draws where id=p_draw for update;
    if not found or d.status not in ('draft','open','closed') then raise exception 'السحب غير متاح للتعديل'; end if;
    if d.payment_mode=p_mode then return; end if;
    if exists(select 1 from public.tickets where draw_id=p_draw) then
        raise exception 'لا يمكن خلط قسائم حقيقية وتجريبية؛ أنشئ سحباً جديداً'; end if;
    if p_mode='live' and not exists(select 1 from draws_private.payment_settings where singleton and enabled) then
        raise exception 'فعّل إعدادات التحويل أولاً'; end if;
    update public.draws set payment_mode=p_mode where id=p_draw;
    insert into public.audit_log(actor_id,action,entity_type,entity_id,details)
        values(auth.uid(),'payment_mode','draw',p_draw,jsonb_build_object('mode',p_mode));
end $$;

create or replace function public.get_draw_payment_option(p_draw uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare d public.draws; s draws_private.payment_settings;
begin
    if auth.uid() is null then raise exception 'Forbidden' using errcode='42501'; end if;
    select * into d from public.draws where id=p_draw and (status in ('open','closed','drawn') or public.is_admin());
    if not found then raise exception 'السحب غير متاح'; end if;
    if d.payment_mode='demo' then return jsonb_build_object('mode','demo','enabled',true); end if;
    select * into s from draws_private.payment_settings where singleton;
    return jsonb_build_object('mode','live','enabled',coalesce(s.enabled,false),'method',s.method,'permit_reference',s.permit_reference);
end $$;

-- Keep the existing RPC contract for demo clients. Live orders require an explicit RPC.
create or replace function draws_private.place_order(p_draw uuid,p_sender text,p_method text,p_note text,p_quantity int,p_order uuid,p_live boolean)
returns table(ticket_number integer,reference text,price numeric)
language plpgsql security definer set search_path='' as $$
declare item public.tickets; ref text; d public.draws; s draws_private.payment_settings;
begin
    if auth.uid() is null or p_quantity is null or p_quantity not between 1 and 20 or p_order is null
        or p_live is null then raise exception 'Invalid purchase'; end if;
    perform 1 from public.profiles where id=auth.uid() and not purchasing_paused for share;
    if not found then raise exception 'الشراء موقوف لهذا الحساب'; end if;
    perform pg_advisory_xact_lock(hashtextextended(p_order::text,0));
    select * into d from public.draws where id=p_draw for update;
    if not found or d.payment_mode is distinct from (case when p_live then 'live' else 'demo' end) then
        raise exception 'حدّث التطبيق وتأكد من نوع السحب'; end if;
    if exists(select 1 from public.payments where order_id=p_order) then
        if (select count(*) from public.payments p join public.tickets t on t.id=p.ticket_id
            where p.order_id=p_order and t.user_id=auth.uid() and t.draw_id=p_draw
              and t.sender_name=trim(p_sender) and t.payment_method=p_method
              and t.transfer_note is not distinct from p_note) <> p_quantity then
            raise exception 'تحقق من طلبك السابق في قسائمي'; end if;
    else
        if p_live then
            select * into s from draws_private.payment_settings where singleton for share;
            if not found or s.enabled is not true or p_method is distinct from s.method then
                raise exception 'طريقة التحويل غير متاحة؛ حدّث الصفحة'; end if;
        end if;
        for i in 1..p_quantity loop
            item := public.buy_ticket(p_draw,p_sender,p_method,p_note);
            ref := coalesce(ref,item.payment_reference);
            update public.payments set order_id=p_order,reference=ref where ticket_id=item.id;
        end loop;
        if p_live then
            insert into draws_private.order_instructions(order_id,user_id,draw_id,method,recipient,destination)
                values(p_order,auth.uid(),p_draw,s.method,s.recipient,s.destination);
        end if;
    end if;
    return query select t.ticket_number,p.reference,t.price from public.payments p
        join public.tickets t on t.id=p.ticket_id where p.order_id=p_order and t.user_id=auth.uid()
        order by t.ticket_number;
end $$;
create or replace function public.buy_order(p_draw uuid,p_sender text,p_method text,p_note text,p_quantity int,p_order uuid)
returns table(ticket_number integer,reference text,price numeric)
language sql security definer set search_path='' as $$
    select * from draws_private.place_order(p_draw,p_sender,p_method,p_note,p_quantity,p_order,false)
$$;
create or replace function public.buy_order_live(p_draw uuid,p_sender text,p_method text,p_note text,p_quantity int,p_order uuid)
returns table(ticket_number integer,reference text,price numeric)
language sql security definer set search_path='' as $$
    select * from draws_private.place_order(p_draw,p_sender,p_method,p_note,p_quantity,p_order,true)
$$;
create or replace function public.get_order_payment_details(p_order uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare s draws_private.order_instructions;
begin
    if auth.uid() is null then raise exception 'Forbidden' using errcode='42501'; end if;
    if not exists(select 1 from public.payments p join public.tickets t on t.id=p.ticket_id
        where p.order_id=p_order and t.user_id=auth.uid()) then raise exception 'Forbidden' using errcode='42501'; end if;
    select * into s from draws_private.order_instructions where order_id=p_order and user_id=auth.uid();
    if not found then return jsonb_build_object('mode','demo'); end if;
    return jsonb_build_object('mode','live','method',s.method,'recipient',s.recipient,'destination',s.destination);
end $$;
revoke all on function draws_private.place_order(uuid,text,text,text,int,uuid,boolean) from public,anon,authenticated;
revoke all on function public.get_payment_settings(),public.set_payment_settings(boolean,text,text,text,text),
    public.set_draw_payment_mode(uuid,text),public.get_draw_payment_option(uuid),
    public.buy_order(uuid,text,text,text,int,uuid),public.buy_order_live(uuid,text,text,text,int,uuid),
    public.get_order_payment_details(uuid) from public,anon,authenticated;
grant execute on function public.get_payment_settings(),public.set_payment_settings(boolean,text,text,text,text),
    public.set_draw_payment_mode(uuid,text),public.get_draw_payment_option(uuid),
    public.buy_order(uuid,text,text,text,int,uuid),public.buy_order_live(uuid,text,text,text,int,uuid),
    public.get_order_payment_details(uuid) to authenticated;
create or replace function public.pending_orders_with_mode() returns table(
    order_id uuid, amount numeric, currency text, method text, reference text,
    receipt_url text, sender_name text, numbers int[], title text, payment_mode text)
language plpgsql stable security definer set search_path='' as $$
begin
    if public.is_admin() is not true then raise exception 'Forbidden' using errcode='42501'; end if;
    return query select p.order_id,p.amount,p.currency,p.method,p.reference,p.receipt_url,p.sender_name,p.numbers,p.title,
        case when i.order_id is null then 'demo' else 'live' end
    from public.pending_orders() p left join draws_private.order_instructions i on i.order_id=p.order_id;
end $$;
revoke all on function public.pending_orders_with_mode() from public,anon,authenticated;
grant execute on function public.pending_orders_with_mode() to authenticated;
notify pgrst,'reload schema';
commit;
