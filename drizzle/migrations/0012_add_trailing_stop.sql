ALTER TABLE public.settings
  ADD COLUMN trailing_atr_multiple numeric NOT NULL DEFAULT 3
    CHECK (trailing_atr_multiple > 0 AND trailing_atr_multiple <= 20);

CREATE TABLE public.position_stops (
  user_id uuid NOT NULL DEFAULT auth.uid(),
  ticker text NOT NULL CHECK (length(ticker) BETWEEN 1 AND 30),
  currency text NOT NULL CHECK (length(currency) = 3),
  opened_on date NOT NULL,
  stop_price numeric NOT NULL CHECK (stop_price > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, ticker, currency)
);
COMMENT ON TABLE public.position_stops IS
  'Stop typed by the owner on a held stock. The sync rewrites portfolio_positions, so it lives here.';
COMMENT ON COLUMN public.position_stops.opened_on IS
  'Opening day of the position it was typed for: a position opened again later ignores it.';

GRANT SELECT, INSERT, UPDATE, DELETE ON public.position_stops TO authenticated;
GRANT ALL ON public.position_stops TO service_role;
ALTER TABLE public.position_stops ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users manage their own position stops" ON public.position_stops
  FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));