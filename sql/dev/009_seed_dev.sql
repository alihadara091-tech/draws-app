-- بيانات تطوير فقط (لا تُنشر في الإنتاج)
INSERT INTO public.products (name, description, image_url, active)
SELECT 'منتج تجريبي', 'وصف المنتج التجريبي', NULL, true
WHERE NOT EXISTS (SELECT 1 FROM public.products WHERE name = 'منتج تجريبي');

INSERT INTO public.draws (product_id, title, description, ticket_price, max_tickets, status)
SELECT p.id, 'سحب تجريبي', 'سحب للتطوير والاختبار', 50.00, 100, 'draft'
FROM public.products p
WHERE p.name = 'منتج تجريبي'
 AND NOT EXISTS (SELECT 1 FROM public.draws WHERE title = 'سحب تجريبي');
-- UPDATE public.draws SET status = 'open' WHERE title = 'سحب تجريبي' AND status = 'draft';
