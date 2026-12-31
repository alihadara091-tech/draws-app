begin;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('draw-products','draw-products',true,2097152,array['image/jpeg']),
       ('draw-receipts','draw-receipts',false,2097152,array['image/jpeg']);
create policy product_image_upload on storage.objects for insert to authenticated
with check(bucket_id='draw-products' and public.is_admin() and name ~ '^[a-f0-9-]+[.]jpg$');
create policy receipt_upload on storage.objects for insert to authenticated
with check(bucket_id='draw-receipts' and exists (
    select 1 from public.payments p join public.tickets t on t.id=p.ticket_id
    where t.user_id=auth.uid() and p.status='pending' and storage.objects.name=auth.uid()::text||'/'||p.order_id::text||'.jpg'
));
create policy receipt_read on storage.objects for select to authenticated
using(bucket_id='draw-receipts' and (public.is_admin() or split_part(name,'/',1)=auth.uid()::text));
create function public.attach_receipt(p_order uuid) returns void
language plpgsql security definer set search_path='' as $$
declare path text := auth.uid()::text||'/'||p_order::text||'.jpg';
begin
    if not exists(select 1 from storage.objects where bucket_id='draw-receipts' and name=path)
        then raise exception 'لم يتم رفع الصورة'; end if;
    update public.payments p set receipt_url=path from public.tickets t
      where p.ticket_id=t.id and p.order_id=p_order and t.user_id=auth.uid() and p.status='pending';
    if not found then raise exception 'لم يعد الطلب معلقاً'; end if;
end $$;
revoke execute on function public.attach_receipt(uuid) from public,anon;
grant execute on function public.attach_receipt(uuid) to authenticated;
commit;
