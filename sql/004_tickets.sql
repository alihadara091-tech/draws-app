-- جدول القسائم
CREATE TABLE IF NOT EXISTS public.tickets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    draw_id UUID NOT NULL REFERENCES public.draws(id) ON DELETE RESTRICT,
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
    ticket_number INTEGER NOT NULL CHECK (ticket_number > 0),
    price NUMERIC(10,2) NOT NULL CHECK (price >= 5 AND price <= 200),
    status TEXT NOT NULL DEFAULT 'pending_payment'
        CHECK (status IN ('pending_payment','confirmed','rejected','cancelled','winner')),
    payment_reference TEXT UNIQUE,
    payment_method TEXT CHECK (payment_method IS NULL OR payment_method IN ('kolay_adres','iban')),
    sender_name TEXT,
    transfer_note TEXT,
    confirmed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    confirmed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (draw_id,ticket_number)
);
CREATE INDEX IF NOT EXISTS idx_tickets_draw_id ON public.tickets(draw_id);
CREATE INDEX IF NOT EXISTS idx_tickets_user_id ON public.tickets(user_id);
CREATE INDEX IF NOT EXISTS idx_tickets_status ON public.tickets(status);
CREATE INDEX IF NOT EXISTS idx_tickets_payment_reference ON public.tickets(payment_reference);
ALTER TABLE public.draws ADD CONSTRAINT fk_draws_winner_ticket
    FOREIGN KEY (winner_ticket_id) REFERENCES public.tickets(id) ON DELETE SET NULL;
ALTER TABLE public.tickets ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tickets_select_own" ON public.tickets FOR SELECT TO authenticated
    USING (user_id = auth.uid());
CREATE POLICY "tickets_select_admin" ON public.tickets FOR SELECT TO authenticated
    USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin'));
CREATE POLICY "tickets_insert_own" ON public.tickets FOR INSERT TO authenticated
    WITH CHECK (user_id = auth.uid());
CREATE POLICY "tickets_update_admin" ON public.tickets FOR UPDATE TO authenticated
    USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin')) WITH CHECK (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin'));
