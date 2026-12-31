begin;
revoke all on public.profiles,public.tickets,public.payments,public.audit_log,public.products,public.draws from public,anon,authenticated;
grant select on public.profiles,public.tickets,public.payments,public.audit_log,public.products,public.draws to authenticated;
grant update(full_name,phone,birth_date) on public.profiles to authenticated;
grant insert,update on public.products to authenticated;
grant insert(product_id,title,description,ticket_price,max_tickets,draw_date,prize_description,created_by) on public.draws to authenticated;
revoke execute on function public.confirm_payment(uuid,uuid),public.reject_payment(uuid,text),public.draw_winner(uuid),public.is_admin(),public.current_user_role(),public.handle_new_user(),public.ticket_notice(),public.check_draw_review() from public,anon;
grant execute on function public.confirm_payment(uuid,uuid),public.reject_payment(uuid,text),public.draw_winner(uuid),public.is_admin(),public.current_user_role() to authenticated;
create function public.draw_progress() returns table(draw_id uuid,sold bigint)
language sql stable security definer set search_path='' as $$
    select d.id,count(t.id) from public.draws d left join public.tickets t
    on t.draw_id=d.id and t.status in ('confirmed','winner')
    where d.status in ('open','closed','drawn') group by d.id
$$;
revoke execute on function public.draw_progress() from public,anon;
grant execute on function public.draw_progress() to authenticated;
commit;
