begin;
alter policy products_insert_admin on public.products with check (public.is_admin());
alter policy products_update_admin on public.products using (public.is_admin()) with check (public.is_admin());
alter policy draws_insert_admin on public.draws with check (public.is_admin());
alter policy draws_update_admin on public.draws using (public.is_admin()) with check (public.is_admin());
alter policy tickets_update_admin on public.tickets using (public.is_admin()) with check (public.is_admin());
alter policy payments_update_admin on public.payments using (public.is_admin()) with check (public.is_admin());

alter table public.draws add column if not exists auto_draw_enabled boolean not null default true;
create table if not exists draws_private.global_settings (
    key text primary key,
    value jsonb not null,
    updated_by uuid references public.profiles(id),
    updated_at timestamptz default now()
);
insert into draws_private.global_settings(key,value)
values ('auto_draw_paused','false'::jsonb) on conflict(key) do nothing;
revoke all on schema draws_private from public,anon,authenticated;
revoke all on draws_private.settings, draws_private.devices, draws_private.global_settings
    from public,anon,authenticated;
alter table draws_private.settings enable row level security;
alter table draws_private.devices enable row level security;
alter table draws_private.global_settings enable row level security;

-- Missing or unrecognized values pause automation. Serialize changes with a running cycle.
create or replace function draws_private.is_paused() returns boolean
language sql volatile security invoker set search_path='' as $$
    select coalesce((select coalesce(value->'paused',value) <> 'false'::jsonb
        from draws_private.global_settings where key='auto_draw_paused' for share),true)
$$;
revoke all on function draws_private.is_paused() from public,anon,authenticated;

create or replace function public.run_due_draws() returns void
language plpgsql security invoker set search_path='' as $$
declare item record;
begin
    if draws_private.is_paused() then return; end if;
    for item in select id from public.draws
        where status in ('open','closed') and auto_draw_enabled=true
        order by id for update skip locked loop
        perform public.settle_draw(item.id,true);
    end loop;
end $$;
revoke all on function public.run_due_draws() from public,anon,authenticated;

create or replace function public.get_auto_draw_paused() returns boolean
language plpgsql stable security definer set search_path='' as $$
begin
    if public.is_admin() is not true then raise exception 'only admins' using errcode='42501'; end if;
    return coalesce((select coalesce(value->'paused',value) <> 'false'::jsonb
        from draws_private.global_settings where key='auto_draw_paused'),true);
end $$;

create or replace function public.set_auto_draw_paused(p_paused boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
    if public.is_admin() is not true then raise exception 'only admins' using errcode='42501'; end if;
    if p_paused is null then raise exception 'Missing pause state'; end if;
    insert into draws_private.global_settings(key,value,updated_by,updated_at)
        values('auto_draw_paused',jsonb_build_object('paused',p_paused),auth.uid(),now())
    on conflict(key) do update set value=excluded.value,updated_by=excluded.updated_by,updated_at=excluded.updated_at;
    insert into public.audit_log(actor_id,action,entity_type,details)
        values(auth.uid(),'set_auto_draw_paused','draw',jsonb_build_object('paused',p_paused));
end $$;

create or replace function public.set_draw_auto_enabled(p_draw_id uuid,p_enabled boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
    if public.is_admin() is not true then raise exception 'only admins' using errcode='42501'; end if;
    update public.draws set auto_draw_enabled=p_enabled
        where id=p_draw_id and status in ('draft','open','closed');
    if not found then raise exception 'حدّث القائمة، السحب غير متاح للتعديل'; end if;
    insert into public.audit_log(actor_id,action,entity_type,entity_id,details)
        values(auth.uid(),'set_draw_auto_enabled','draw',p_draw_id,jsonb_build_object('enabled',p_enabled));
end $$;
revoke all on function public.get_auto_draw_paused(), public.set_auto_draw_paused(boolean),
    public.set_draw_auto_enabled(uuid,boolean) from public,anon,authenticated;
grant execute on function public.get_auto_draw_paused(), public.set_auto_draw_paused(boolean),
    public.set_draw_auto_enabled(uuid,boolean) to authenticated;

do $$
begin
    if exists(select 1 from pg_policies where schemaname='public'
        and (qual ilike '%profiles%' or with_check ilike '%profiles%')) then
        raise exception 'A public policy still references profiles';
    end if;
end $$;
notify pgrst,'reload schema';
commit;
