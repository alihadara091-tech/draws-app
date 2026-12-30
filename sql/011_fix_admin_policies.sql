ALTER POLICY "profiles_select_admin" ON public.profiles USING (public.is_admin());
ALTER POLICY "products_select_admin" ON public.products USING (public.is_admin());
ALTER POLICY "draws_select_admin" ON public.draws USING (public.is_admin());
ALTER POLICY "tickets_select_admin" ON public.tickets USING (public.is_admin());
ALTER POLICY "payments_select_admin" ON public.payments USING (public.is_admin());
ALTER POLICY "audit_select_admin" ON public.audit_log USING (public.is_admin());
