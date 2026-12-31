ALTER TABLE public.portfolio_movements
  ADD COLUMN source text NOT NULL DEFAULT 'sheet' CHECK (source IN ('csv', 'sheet', 'manuel')),
  ADD COLUMN note text NOT NULL DEFAULT '' CHECK (length(note) <= 2000),
  ADD COLUMN fees numeric CHECK (fees >= 0);
COMMENT ON COLUMN public.portfolio_movements.source IS 'Where the movement came from. Only "manuel" rows may be changed or deleted by their owner.';
COMMENT ON COLUMN public.portfolio_movements.fees IS 'Already inside the amount; kept for display only.';
CREATE INDEX portfolio_movements_user_source_idx ON public.portfolio_movements (user_id, source);

ALTER TABLE public.ticker_mapping
  ADD COLUMN imported_name text,
  ADD COLUMN isin text;
COMMENT ON COLUMN public.ticker_mapping.imported_name IS 'Name written in the imported file, shown until the owner associates the stock.';

ALTER TABLE public.portfolio_sync
  ADD COLUMN sheet_synced_at timestamptz,
  ADD COLUMN csv_imported_at timestamptz;
COMMENT ON COLUMN public.portfolio_sync.synced_at IS 'Last time the portfolio was brought up to date, from any source. Null while it holds nothing.';
UPDATE public.portfolio_sync SET sheet_synced_at = synced_at;

CREATE TABLE public.portfolio_sheets (
  user_id uuid PRIMARY KEY DEFAULT auth.uid(),
  sheet_id text NOT NULL CHECK (sheet_id ~ '^[A-Za-z0-9_-]{20,100}$'),
  tab_id text CHECK (tab_id ~ '^[0-9]{1,12}$'),
  connected_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.portfolio_sheets IS 'Google Sheet of each person. The browser may only read when it was connected, never its address.';
REVOKE ALL ON public.portfolio_sheets FROM anon, authenticated;
GRANT SELECT (user_id, connected_at) ON public.portfolio_sheets TO authenticated;
GRANT ALL ON public.portfolio_sheets TO service_role;
ALTER TABLE public.portfolio_sheets ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users see that their own sheet is connected" ON public.portfolio_sheets
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

CREATE TABLE public.import_mappings (
  user_id uuid NOT NULL DEFAULT auth.uid(),
  headers text NOT NULL CHECK (length(headers) <= 4000),
  mapping jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, headers)
);
COMMENT ON TABLE public.import_mappings IS 'How a person linked the columns and the types of a file, by its header row.';
REVOKE ALL ON public.import_mappings FROM anon, authenticated;
GRANT SELECT ON public.import_mappings TO authenticated;
GRANT ALL ON public.import_mappings TO service_role;
ALTER TABLE public.import_mappings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users read their own import mappings" ON public.import_mappings
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

CREATE TABLE public.app_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  sheet_template_url text CHECK (sheet_template_url ~ '^https://docs\.google\.com/spreadsheets/d/[A-Za-z0-9_-]{20,100}/copy$'),
  updated_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.app_settings FROM anon, authenticated;
GRANT SELECT, UPDATE (sheet_template_url, updated_at) ON public.app_settings TO authenticated;
GRANT ALL ON public.app_settings TO service_role;
ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Signed-in users read the app settings" ON public.app_settings
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "Admins edit the app settings" ON public.app_settings
  FOR UPDATE TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')))
  WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin')));
INSERT INTO public.app_settings DEFAULT VALUES;

CREATE FUNCTION public.delete_portfolio(_user_id uuid) RETURNS void
LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  DELETE FROM public.portfolio_sheets WHERE user_id = _user_id;
  DELETE FROM public.import_mappings WHERE user_id = _user_id;
  DELETE FROM public.sell_cards WHERE user_id = _user_id;
  DELETE FROM public.position_stops WHERE user_id = _user_id;
  DELETE FROM public.position_targets WHERE user_id = _user_id;
  DELETE FROM public.portfolio_positions WHERE user_id = _user_id;
  DELETE FROM public.portfolio_snapshots WHERE user_id = _user_id;
  DELETE FROM public.portfolio_movements WHERE user_id = _user_id;
  DELETE FROM public.ticker_mapping WHERE user_id = _user_id;
  DELETE FROM public.portfolio_sync WHERE user_id = _user_id;
$$;
REVOKE ALL ON FUNCTION public.delete_portfolio(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_portfolio(uuid) TO service_role;