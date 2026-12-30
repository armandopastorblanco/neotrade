CREATE TABLE public.portfolio_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  fingerprint text NOT NULL,
  occurred_at timestamptz,
  ticker text,
  type text NOT NULL,
  kind text NOT NULL,
  quantity numeric,
  price numeric,
  amount numeric,
  currency text,
  fx_rate numeric,
  issues text[] NOT NULL DEFAULT '{}',
  raw text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, fingerprint)
);
CREATE INDEX portfolio_movements_user_date_idx ON public.portfolio_movements (user_id, occurred_at, id);
GRANT SELECT ON public.portfolio_movements TO authenticated;
GRANT ALL ON public.portfolio_movements TO service_role;
ALTER TABLE public.portfolio_movements ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users read their own movements" ON public.portfolio_movements
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

CREATE TABLE public.ticker_mapping (
  user_id uuid NOT NULL DEFAULT auth.uid(),
  ticker text NOT NULL,
  currency text NOT NULL,
  symbol text,
  name text,
  sector text,
  last_price numeric,
  priced_at timestamptz,
  closes jsonb NOT NULL DEFAULT '[]',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, ticker, currency)
);
COMMENT ON COLUMN public.ticker_mapping.symbol IS 'Symbol at the price provider; null while the owner has not chosen it.';
COMMENT ON COLUMN public.ticker_mapping.closes IS 'Weekly closes as [day, price], in the shares of that day (splits undone).';
GRANT SELECT ON public.ticker_mapping TO authenticated;
GRANT ALL ON public.ticker_mapping TO service_role;
ALTER TABLE public.ticker_mapping ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users read their own ticker mapping" ON public.ticker_mapping
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

CREATE TABLE public.portfolio_positions (
  user_id uuid NOT NULL DEFAULT auth.uid(),
  ticker text NOT NULL,
  currency text NOT NULL,
  quantity numeric NOT NULL,
  average_cost numeric NOT NULL,
  cost numeric NOT NULL,
  opened_on date NOT NULL,
  symbol text,
  name text,
  sector text,
  last_price numeric,
  value_eur numeric,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, ticker, currency)
);
GRANT SELECT ON public.portfolio_positions TO authenticated;
GRANT ALL ON public.portfolio_positions TO service_role;
ALTER TABLE public.portfolio_positions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users read their own positions" ON public.portfolio_positions
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

CREATE TABLE public.portfolio_snapshots (
  user_id uuid NOT NULL DEFAULT auth.uid(),
  week_on date NOT NULL,
  value_eur numeric,
  net_deposits_eur numeric NOT NULL,
  rebuilt boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, week_on)
);
COMMENT ON COLUMN public.portfolio_snapshots.value_eur IS 'Null when a stock held that week has no known price.';
COMMENT ON COLUMN public.portfolio_snapshots.rebuilt IS 'True for weeks before the first sync, computed afterwards from weekly closes.';
GRANT SELECT ON public.portfolio_snapshots TO authenticated;
GRANT ALL ON public.portfolio_snapshots TO service_role;
ALTER TABLE public.portfolio_snapshots ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users read their own snapshots" ON public.portfolio_snapshots
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

CREATE TABLE public.portfolio_sync (
  user_id uuid PRIMARY KEY DEFAULT auth.uid(),
  attempted_at timestamptz NOT NULL DEFAULT now(),
  synced_at timestamptz,
  error text,
  error_detail text,
  report jsonb,
  usd_rate numeric,
  usd_closes jsonb NOT NULL DEFAULT '[]',
  total_eur numeric,
  valued_at timestamptz,
  analysis jsonb,
  analysis_at timestamptz
);
COMMENT ON COLUMN public.portfolio_sync.usd_rate IS 'Dollars for one euro, on the day of the last valuation.';
COMMENT ON COLUMN public.portfolio_sync.total_eur IS 'Last complete value, with a price for every position. The capital of the settings follows it.';
GRANT SELECT ON public.portfolio_sync TO authenticated;
GRANT ALL ON public.portfolio_sync TO service_role;
ALTER TABLE public.portfolio_sync ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users read their own sync" ON public.portfolio_sync
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));