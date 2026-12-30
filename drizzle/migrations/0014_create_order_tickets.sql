CREATE TABLE public.order_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  opportunity_id uuid REFERENCES public.opportunities(id) ON DELETE SET NULL,
  symbol text NOT NULL CHECK (length(symbol) BETWEEN 1 AND 30),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
  ticker text NOT NULL CHECK (length(ticker) BETWEEN 1 AND 30),
  currency text NOT NULL CHECK (currency IN ('EUR', 'USD')),
  direction text NOT NULL CHECK (direction IN ('achat', 'vente')),
  order_type text NOT NULL DEFAULT 'limite' CHECK (order_type IN ('limite', 'marche')),
  quantity numeric NOT NULL CHECK (quantity > 0),
  price numeric NOT NULL CHECK (price > 0),
  stop_price numeric CHECK (stop_price > 0),
  target_price numeric CHECK (target_price > 0),
  status text NOT NULL DEFAULT 'brouillon'
    CHECK (status IN ('brouillon', 'passe', 'partiel', 'confirme', 'annule', 'expire')),
  stop_placed boolean NOT NULL DEFAULT false,
  note text NOT NULL DEFAULT '' CHECK (length(note) <= 2000),
  placed_at timestamptz,
  asked_at timestamptz,
  closed_at timestamptz,
  executed_quantity numeric NOT NULL DEFAULT 0 CHECK (executed_quantity >= 0),
  executed_price numeric CHECK (executed_price > 0),
  executed_on date,
  declined_movement_ids uuid[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT order_tickets_whole_limit CHECK (order_type <> 'limite' OR quantity = trunc(quantity))
);
COMMENT ON TABLE public.order_tickets IS
  'Orders the owner types at the broker. The app never sends one. The sync confirms them.';
COMMENT ON COLUMN public.order_tickets.symbol IS 'Symbol at the price source; ticker is the name Revolut gives the stock.';
COMMENT ON COLUMN public.order_tickets.price IS 'Limit of a limit order, expected price of a market order.';
COMMENT ON COLUMN public.order_tickets.asked_at IS 'Last time the owner answered that the order is still waiting.';
COMMENT ON COLUMN public.order_tickets.declined_movement_ids IS 'Movements the owner said are not this order.';
CREATE INDEX order_tickets_user_created_idx ON public.order_tickets (user_id, created_at DESC);
CREATE INDEX order_tickets_opportunity_idx ON public.order_tickets (opportunity_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.order_tickets TO authenticated;
GRANT ALL ON public.order_tickets TO service_role;
ALTER TABLE public.order_tickets ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users manage their own order tickets" ON public.order_tickets
  FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE TABLE public.order_executions (
  movement_id uuid PRIMARY KEY REFERENCES public.portfolio_movements(id) ON DELETE CASCADE,
  ticket_id uuid NOT NULL REFERENCES public.order_tickets(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.order_executions IS
  'Imported movements that executed an order. The primary key lets a movement confirm one ticket only.';
CREATE INDEX order_executions_ticket_idx ON public.order_executions (ticket_id);
CREATE INDEX order_executions_user_idx ON public.order_executions (user_id);

GRANT SELECT ON public.order_executions TO authenticated;
GRANT ALL ON public.order_executions TO service_role;
ALTER TABLE public.order_executions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users read their own order executions" ON public.order_executions
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));