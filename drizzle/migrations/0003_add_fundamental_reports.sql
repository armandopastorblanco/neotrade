ALTER TABLE public.settings ADD COLUMN fundamental_grid jsonb;
COMMENT ON COLUMN public.settings.fundamental_grid IS 'Thresholds and weight of each fundamental criterion, null for the default grid';

CREATE TABLE public.fundamental_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  symbol text NOT NULL CHECK (char_length(symbol) BETWEEN 1 AND 20),
  name text NOT NULL,
  sector text,
  figures jsonb NOT NULL,
  scores jsonb NOT NULL,
  global_score numeric CHECK (global_score BETWEEN 1 AND 5),
  comments jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON COLUMN public.fundamental_reports.figures IS 'Raw figures the scores and comments come from';
COMMENT ON COLUMN public.fundamental_reports.comments IS 'French texts written by the AI, null when it could not answer';
CREATE INDEX fundamental_reports_user_symbol_idx
  ON public.fundamental_reports (user_id, symbol, created_at DESC);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.fundamental_reports TO authenticated;
GRANT ALL ON public.fundamental_reports TO service_role;
ALTER TABLE public.fundamental_reports ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users manage their own fundamental reports" ON public.fundamental_reports
  FOR ALL TO authenticated
  USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()));