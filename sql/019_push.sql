begin;
create extension if not exists pg_net;
create schema draws_private;
revoke all on schema draws_private from public,anon,authenticated;
create table draws_private.settings (
    id boolean primary key default true check(id),
    token uuid not null default gen_random_uuid(),
    signing_key jsonb
);
insert into draws_private.settings default values;
create table draws_private.devices (
    endpoint text primary key,
    account uuid not null references auth.users(id),
    added timestamptz default now()
);
create index devices_account on draws_private.devices(account);
create function public.register_draw_device(p_endpoint text,p_enable boolean)
returns void language plpgsql security definer set search_path='' as $$
begin
    if auth.uid() is null or length(p_endpoint)>2048 or
       p_endpoint !~ '^https://(fcm[.]googleapis[.]com|updates[.]push[.]services[.]mozilla[.]com|web[.]push[.]apple[.]com|[a-z0-9-]+[.]notify[.]windows[.]com)/[A-Za-z0-9_~.:%/?=&-]+$'
       then raise exception 'متصفح غير مدعوم'; end if;
    if p_enable then
        insert into draws_private.devices(endpoint,account) values(p_endpoint,auth.uid())
        on conflict(endpoint) do update set account=excluded.account,added=now();
    else
        update draws_private.devices set added=null where account=auth.uid() and endpoint=p_endpoint;
    end if;
end $$;
revoke all on function public.register_draw_device(text,boolean) from public,anon;
grant execute on function public.register_draw_device(text,boolean) to authenticated;
create function draws_private.queue_push() returns trigger language plpgsql security definer set search_path='' as $$
begin
    if exists(select 1 from draws_private.devices where added is not null and (new.recipient is null or account=new.recipient)) then
        perform net.http_post(
            url:='https://cxfizfcenlvflbaircay.supabase.co/functions/v1/draw-alert',
            headers:=jsonb_build_object('Content-Type','application/json','x-draw-token',(select token from draws_private.settings)),
            body:=jsonb_build_object('id',new.id),timeout_milliseconds:=15000);
    end if;
    return new;
exception when others then
    raise warning 'Push dispatch unavailable';
    return new;
end $$;
create trigger dispatch_draw_alert after insert on public.notifications
for each row execute function draws_private.queue_push();
commit;
