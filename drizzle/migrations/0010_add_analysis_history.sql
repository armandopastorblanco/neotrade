ALTER TABLE public.fundamental_reports
  ADD COLUMN figures_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN recommendation jsonb;
UPDATE public.fundamental_reports SET figures_at = created_at WHERE figures_at <> created_at;
COMMENT ON COLUMN public.fundamental_reports.created_at IS 'Date of the analysis. Reports are never replaced';
COMMENT ON COLUMN public.fundamental_reports.figures_at IS 'When the figures were read; several analyses can reuse them';
COMMENT ON COLUMN public.fundamental_reports.keep_until IS 'Until when the figures are reused. The report itself is kept';
COMMENT ON COLUMN public.fundamental_reports.recommendation IS 'Copy of the recommendation card on the day of the analysis';

CREATE VIEW public.latest_fundamental_reports WITH (security_invoker = true) AS
  SELECT DISTINCT ON (user_id, symbol)
    id, user_id, symbol, name, global_score, created_at,
    lag(global_score) OVER (PARTITION BY user_id, symbol ORDER BY created_at, id) AS previous_score
  FROM public.fundamental_reports
  ORDER BY user_id, symbol, created_at DESC, id DESC;
REVOKE ALL ON public.latest_fundamental_reports FROM anon, authenticated;
GRANT SELECT ON public.latest_fundamental_reports TO authenticated, service_role;

ALTER TABLE public.opportunities ADD COLUMN on_demand boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.opportunities.on_demand IS 'Found while analysing a stock outside the scanned list; the scan keeps following it';

CREATE TABLE public.signal_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  symbol text NOT NULL CHECK (char_length(symbol) BETWEEN 1 AND 20),
  exchange text NOT NULL CHECK (char_length(exchange) BETWEEN 1 AND 10),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, symbol, exchange)
);
COMMENT ON TABLE public.signal_alerts IS 'Stocks a person wants to hear about as soon as a buy signal appears; the scan reads them too';
GRANT SELECT, INSERT, DELETE ON public.signal_alerts TO authenticated;
GRANT ALL ON public.signal_alerts TO service_role;
ALTER TABLE public.signal_alerts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users manage their own signal alerts" ON public.signal_alerts
  FOR ALL TO authenticated
  USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()));