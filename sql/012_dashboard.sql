-- Review against the deployed schema before running once.
begin;
do $$
begin
  if (select count(*) from public.profiles where role='admin') <> 1 then
    raise exception 'Resolve admin accounts before applying this migration';
  end if;
end $$;
create unique index profiles_one_admin on public.profiles(role) where role='admin';
revoke update on public.profiles from authenticated, anon, public;
grant update(full_name, phone, birth_date) on public.profiles to authenticated;

create table public.notifications (
  id bigint generated always as identity primary key,
  recipient uuid references auth.users(id),
  body text not null check (length(trim(body)) between 1 and 500),
  created_at timestamptz not null default now()
);
alter table public.notifications enable row level security;
revoke all on public.notifications from public, anon, authenticated;
grant select on public.notifications to authenticated;
create policy inbox on public.notifications for select to authenticated
  using (recipient is null or recipient=auth.uid());

create function public.broadcast_message(message text) returns void
language plpgsql security definer set search_path='' as $$
begin
  if public.is_admin() is not true then raise exception 'Forbidden'; end if;
  insert into public.notifications(body) values(trim(message));
end $$;
revoke execute on function public.broadcast_message(text) from public, anon;
grant execute on function public.broadcast_message(text) to authenticated;

create function public.ticket_notice() returns trigger
language plpgsql security definer set search_path='' as $$
declare label text;
begin
  label := case new.status when 'winner' then 'فازت'
    when 'confirmed' then 'تم تأكيد' when 'rejected' then 'تم رفض'
    when 'cancelled' then 'تم إلغاء' end;
  if label is not null and new.user_id is not null then
    insert into public.notifications(recipient,body)
    values(new.user_id,label || ' القسيمة رقم ' || new.ticket_number);
  end if;
  return new;
end $$;
create trigger ticket_status_notice after update of status on public.tickets
for each row when (old.status is distinct from new.status)
execute function public.ticket_notice();

create table public.draw_expenses (
  id bigint generated always as identity primary key,
  draw_id uuid not null references public.draws(id),
  description text not null check(length(trim(description)) between 1 and 160),
  amount numeric(14,2) not null check(amount > 0 and amount <> 'NaN'),
  created_at timestamptz not null default now()
);
alter table public.draw_expenses enable row level security;
revoke all on public.draw_expenses from public, anon, authenticated;
grant select,insert on public.draw_expenses to authenticated;
create policy manage_costs on public.draw_expenses to authenticated
  using(public.is_admin()) with check(public.is_admin());

create function public.finance_report()
returns table(draw_id uuid,title text,revenue numeric,costs numeric,profit numeric)
language sql stable security invoker set search_path='' as $$
  select d.id,d.title::text,r.total,c.total,r.total-c.total
  from public.draws d
  cross join lateral (
    select coalesce(sum(p.amount),0)::numeric total from public.payments p
    join public.tickets t on t.id=p.ticket_id
    where t.draw_id=d.id and p.status='confirmed' and p.currency='TRY'
  ) r
  cross join lateral (
    select coalesce(sum(e.amount),0)::numeric total from public.draw_expenses e
    where e.draw_id=d.id
  ) c
  where public.is_admin() order by d.created_at desc
$$;
revoke execute on function public.finance_report() from public, anon;
grant execute on function public.finance_report() to authenticated;
commit;
