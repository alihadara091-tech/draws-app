-- جدول السحوبات
CREATE TABLE IF NOT EXISTS public.draws (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
    title TEXT NOT NULL,
    description TEXT,
    ticket_price NUMERIC(10,2) NOT NULL CHECK (ticket_price >= 5 AND ticket_price <= 200),
    max_tickets INTEGER CHECK (max_tickets IS NULL OR max_tickets > 0),
    draw_date TIMESTAMPTZ,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','open','closed','drawn','cancelled')),
    winner_ticket_id UUID,
    prize_description TEXT,
    created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_draws_status ON public.draws(status);
CREATE INDEX IF NOT EXISTS idx_draws_product_id ON public.draws(product_id);
ALTER TABLE public.draws ENABLE ROW LEVEL SECURITY;
CREATE POLICY "draws_select_public" ON public.draws FOR SELECT TO authenticated USING (status IN ('open','closed','drawn'));
CREATE POLICY "draws_select_admin" ON public.draws FOR SELECT TO authenticated
    USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin'));
CREATE POLICY "draws_insert_admin" ON public.draws FOR INSERT TO authenticated
    WITH CHECK (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin'));
CREATE POLICY "draws_update_admin" ON public.draws FOR UPDATE TO authenticated
    USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin')) WITH CHECK (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin'));
