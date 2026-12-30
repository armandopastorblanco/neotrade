ALTER TABLE public.settings
  ADD COLUMN sell_stop_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN sell_target_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN sell_trend_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN sell_valuation_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN sell_weight_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN sell_fundamentals_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN sell_valuation_stars numeric NOT NULL DEFAULT 1 CHECK (sell_valuation_stars BETWEEN 1 AND 5),
  ADD COLUMN sell_gain_percent numeric NOT NULL DEFAULT 30 CHECK (sell_gain_percent BETWEEN 0 AND 1000),
  ADD COLUMN sell_weight_percent numeric NOT NULL DEFAULT 15 CHECK (sell_weight_percent BETWEEN 1 AND 100),
  ADD COLUMN sell_star_drop numeric NOT NULL DEFAULT 1 CHECK (sell_star_drop BETWEEN 0.5 AND 4),
  ADD COLUMN sell_min_stars numeric NOT NULL DEFAULT 2.5 CHECK (sell_min_stars BETWEEN 0 AND 5);

CREATE TABLE public.sell_cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  ticker text NOT NULL,
  currency text NOT NULL,
  opened_on date NOT NULL,
  symbol text NOT NULL,
  name text NOT NULL,
  signals jsonb NOT NULL,
  close numeric NOT NULL,
  close_on date NOT NULL,
  gain_percent numeric,
  weight_percent numeric,
  answer text CHECK (answer IN ('ignoree', 'vendue')),
  answered_kinds text[] NOT NULL DEFAULT '{}',
  published_on date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, ticker, currency)
);
COMMENT ON TABLE public.sell_cards IS 'Reasons to sell a held stock, one card per position. Rewritten at each check, deleted when no signal is left.';
COMMENT ON COLUMN public.sell_cards.answered_kinds IS 'Signals already ignored or answered by a sale: they show the card again only after they went away, or with a new one.';
COMMENT ON COLUMN public.sell_cards.published_on IS 'Day the card last appeared.';

GRANT SELECT, UPDATE (answer, answered_kinds) ON public.sell_cards TO authenticated;
GRANT ALL ON public.sell_cards TO service_role;
ALTER TABLE public.sell_cards ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users read their own sell cards" ON public.sell_cards
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
CREATE POLICY "Users answer their own sell cards" ON public.sell_cards
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()));

ALTER TABLE public.order_tickets
  ADD COLUMN sell_card_id uuid REFERENCES public.sell_cards(id) ON DELETE SET NULL;
CREATE INDEX order_tickets_sell_card_idx ON public.order_tickets (sell_card_id);

ALTER TABLE public.portfolio_sync
  ADD COLUMN sales_checked_at timestamptz,
  ADD COLUMN sales_unread text[] NOT NULL DEFAULT '{}';
COMMENT ON COLUMN public.portfolio_sync.sales_unread IS 'Held stocks whose recent prices could not be read at the last check of the sell signals.';