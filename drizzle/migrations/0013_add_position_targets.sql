CREATE TABLE public.position_targets (
  user_id uuid NOT NULL DEFAULT auth.uid(),
  ticker text NOT NULL CHECK (length(ticker) BETWEEN 1 AND 30),
  currency text NOT NULL CHECK (length(currency) = 3),
  opened_on date NOT NULL,
  target_price numeric CHECK (target_price > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, ticker, currency)
);
COMMENT ON TABLE public.position_targets IS
  'Target typed by the owner on a held stock. A null price means none, even after a followed opportunity.';
COMMENT ON COLUMN public.position_targets.opened_on IS
  'Opening day of the position it was typed for: a position opened again later ignores it.';

GRANT SELECT, INSERT, UPDATE, DELETE ON public.position_targets TO authenticated;
GRANT ALL ON public.position_targets TO service_role;
ALTER TABLE public.position_targets ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users manage their own position targets" ON public.position_targets
  FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));