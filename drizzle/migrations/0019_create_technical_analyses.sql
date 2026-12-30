ALTER TABLE public.settings
  ADD COLUMN analysis_rsi_threshold numeric NOT NULL DEFAULT 75 CHECK (analysis_rsi_threshold BETWEEN 50 AND 95),
  ADD COLUMN analysis_extension_percent numeric NOT NULL DEFAULT 15 CHECK (analysis_extension_percent BETWEEN 0 AND 100);

CREATE TABLE public.technical_analyses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  ticker text NOT NULL,
  currency text NOT NULL,
  opened_on date NOT NULL,
  symbol text NOT NULL,
  name text NOT NULL,
  verdict text NOT NULL CHECK (verdict IN ('vendre', 'alleger', 'renforcer', 'conserver', 'surveiller')),
  rule text NOT NULL,
  figures jsonb NOT NULL,
  comment text,
  language text NOT NULL CHECK (language IN ('fr', 'en', 'es')),
  analyzed_on date NOT NULL,
  settings_version integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (user_id, ticker, currency)
    REFERENCES public.portfolio_positions (user_id, ticker, currency) ON DELETE CASCADE
);
COMMENT ON TABLE public.technical_analyses IS 'One saved technical reading per click: computed figures and verdict stay fixed, AI only wrote the comment.';
COMMENT ON COLUMN public.technical_analyses.figures IS 'Indicators, performances, levels and position figures shown with the verdict. Null means insufficient data.';
COMMENT ON COLUMN public.technical_analyses.comment IS 'Five-part AI explanation, null when the AI was unavailable; figures and verdict are still kept.';
CREATE INDEX technical_analyses_position_idx
  ON public.technical_analyses (user_id, ticker, currency, created_at DESC);

GRANT SELECT, INSERT ON public.technical_analyses TO authenticated;
GRANT ALL ON public.technical_analyses TO service_role;
ALTER TABLE public.technical_analyses ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users read their own technical analyses" ON public.technical_analyses
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
CREATE POLICY "Users save their own technical analyses" ON public.technical_analyses
  FOR INSERT TO authenticated WITH CHECK (user_id = (SELECT auth.uid()));