begin;
create sequence public.ticket_numbers start 1000001;
create function public.buy_ticket(p_draw uuid,p_sender text,p_method text,p_note text)
returns public.tickets language plpgsql security definer set search_path='' as $$
declare
  d public.draws;
  t public.tickets;
  uid uuid := auth.uid();
begin
  if uid is null or nullif(trim(p_sender),'') is null or length(p_sender)>160
    or p_method is null or p_method not in ('iban','kolay_adres') or length(p_note)>500
    then raise exception 'Invalid purchase'; end if;
  select * into d from public.draws where id=p_draw for update;
  if not found or d.status is distinct from 'open' or d.draw_date<=clock_timestamp()
    then raise exception 'السحب غير متاح'; end if;
  if d.max_tickets is not null and d.max_tickets <=
    (select count(*) from public.tickets where draw_id=p_draw and status not in ('rejected','cancelled'))
    then raise exception 'نفدت القسائم'; end if;
  t.payment_method := p_method;
  insert into public.tickets(draw_id,user_id,ticket_number,price,status,payment_reference,payment_method,sender_name,transfer_note)
    values(p_draw,uid,nextval('public.ticket_numbers'),d.ticket_price,'pending_payment',
      'DRW-' || gen_random_uuid(),t.payment_method,trim(p_sender),p_note)
    returning * into t;
  insert into public.payments(ticket_id,amount,currency,method,reference,status)
    values(t.id,t.price,'TRY',t.payment_method,t.payment_reference,'pending');
  return t;
end $$;
revoke all on function public.buy_ticket(uuid,text,text,text) from public, anon;
grant execute on function public.buy_ticket(uuid,text,text,text) to authenticated;
revoke insert,update on public.tickets,public.payments from public,anon,authenticated;

create function public.check_draw_review() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from public.tickets t left join public.payments p on p.ticket_id=t.id
    where t.draw_id=new.id and (t.status='pending_payment' or p.status='pending'))
    then raise exception 'راجع الدفعات المعلّقة قبل السحب'; end if;
  return new;
end $$;
create trigger review_before_draw before update of status on public.draws
for each row when (new.status='drawn' and old.status is distinct from new.status)
execute function public.check_draw_review();
commit;
