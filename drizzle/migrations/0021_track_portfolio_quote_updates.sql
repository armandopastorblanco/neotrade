ALTER TABLE public.ticker_mapping ADD COLUMN IF NOT EXISTS quote_checked_at timestamptz, ADD COLUMN IF NOT EXISTS quote_failed boolean NOT NULL DEFAULT false, ADD COLUMN IF NOT EXISTS quote_market_open boolean;
ALTER TABLE public.portfolio_sync ADD COLUMN IF NOT EXISTS quotes_updated_at timestamptz, ADD COLUMN IF NOT EXISTS quotes_report jsonb;
GRANT SELECT (quote_checked_at, quote_failed, quote_market_open) ON public.ticker_mapping TO authenticated;
GRANT SELECT (quotes_updated_at, quotes_report) ON public.portfolio_sync TO authenticated;