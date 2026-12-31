begin;
create function public.pending_orders() returns table(
    order_id uuid, amount numeric, currency text, method text, reference text,
    receipt_url text, sender_name text, numbers int[], title text)
language sql stable security invoker set search_path='' as $$
    select p.order_id,sum(p.amount),min(p.currency),min(p.method),min(p.reference),
        min(p.receipt_url),min(t.sender_name),array_agg(t.ticket_number order by t.ticket_number),min(d.title)
    from public.payments p join public.tickets t on p.ticket_id=t.id
    join public.draws d on d.id=t.draw_id
    where p.status='pending' and public.is_admin()
    group by p.order_id order by min(p.created_at)
$$;
revoke all on function public.pending_orders() from public,anon;
grant execute on function public.pending_orders() to authenticated;
commit;
