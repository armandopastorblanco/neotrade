ALTER TABLE public.settings
  ADD COLUMN version integer NOT NULL DEFAULT 1,
  ADD COLUMN max_open_positions integer NOT NULL DEFAULT 10 CHECK (max_open_positions BETWEEN 1 AND 100),
  ADD COLUMN max_sector_percent numeric NOT NULL DEFAULT 30 CHECK (max_sector_percent > 0 AND max_sector_percent <= 100),
  ADD COLUMN min_reward_risk numeric NOT NULL DEFAULT 2 CHECK (min_reward_risk BETWEEN 0 AND 20),
  ADD COLUMN reward_multiple numeric NOT NULL DEFAULT 2 CHECK (reward_multiple > 0 AND reward_multiple <= 20),
  ADD COLUMN atr_multiple numeric NOT NULL DEFAULT 2 CHECK (atr_multiple > 0 AND atr_multiple <= 20),
  ADD COLUMN scan_exchanges text[] NOT NULL DEFAULT '{XNAS,XNYS,XPAR,XETR,XAMS,XBRU,XLIS,XMAD}',
  ADD COLUMN scan_crypto boolean NOT NULL DEFAULT false,
  ADD COLUMN scan_asset_types text[] NOT NULL DEFAULT '{action,etf}' CHECK (scan_asset_types <@ '{action,etf}'),
  ADD COLUMN excluded_sectors text[] NOT NULL DEFAULT '{}',
  ADD COLUMN pullback_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN breakout_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN index_filter boolean NOT NULL DEFAULT true,
  ADD COLUMN volume_threshold numeric NOT NULL DEFAULT 1.5 CHECK (volume_threshold > 0 AND volume_threshold <= 20),
  ADD COLUMN min_market_cap numeric NOT NULL DEFAULT 0 CHECK (min_market_cap BETWEEN 0 AND 10000),
  ADD COLUMN long_average_days integer NOT NULL DEFAULT 200 CHECK (long_average_days BETWEEN 20 AND 500),
  ADD COLUMN short_average_days integer NOT NULL DEFAULT 50 CHECK (short_average_days BETWEEN 5 AND 500),
  ADD COLUMN pullback_days integer NOT NULL DEFAULT 10 CHECK (pullback_days BETWEEN 1 AND 100),
  ADD COLUMN pullback_percent numeric NOT NULL DEFAULT 2 CHECK (pullback_percent BETWEEN 0 AND 50),
  ADD COLUMN breakout_days integer NOT NULL DEFAULT 252 CHECK (breakout_days BETWEEN 5 AND 1000),
  ADD COLUMN volume_days integer NOT NULL DEFAULT 50 CHECK (volume_days BETWEEN 5 AND 500),
  ADD COLUMN atr_days integer NOT NULL DEFAULT 14 CHECK (atr_days BETWEEN 2 AND 100),
  ADD COLUMN earnings_days integer NOT NULL DEFAULT 14 CHECK (earnings_days BETWEEN 0 AND 90),
  ADD COLUMN min_stars numeric NOT NULL DEFAULT 0 CHECK (min_stars BETWEEN 0 AND 5),
  ADD COLUMN notification_channels text[] NOT NULL DEFAULT '{app}' CHECK (notification_channels <@ '{app,email}'),
  ADD COLUMN notification_hour integer NOT NULL DEFAULT 8 CHECK (notification_hour BETWEEN 8 AND 22),
  ADD COLUMN max_daily_alerts integer NOT NULL DEFAULT 5 CHECK (max_daily_alerts BETWEEN 1 AND 50);
COMMENT ON COLUMN public.settings.version IS 'Raised by a trigger at each change, never by the app';
COMMENT ON COLUMN public.settings.min_market_cap IS 'Billions, in the currency of the stock; 0 for no limit';
COMMENT ON COLUMN public.settings.min_stars IS '0 for no limit';
COMMENT ON COLUMN public.settings.notification_hour IS 'Europe/Paris';
ALTER TABLE public.settings ALTER COLUMN fundamental_grid SET DEFAULT
  '{"valuation":{"limits":[10,15,22,35],"weight":1},"growth":{"limits":[20,10,5,0],"weight":1},"profitability":{"limits":[25,15,10,5],"weight":1},"debt":{"limits":[0.5,1.5,2.5,4],"weight":1},"dividend":{"limits":[40,50,70,100],"weight":1}}';

-- Everyone keeps the thresholds the shared scan used until now.
UPDATE public.settings s SET
  fundamental_grid = coalesce(s.fundamental_grid, '{"valuation":{"limits":[10,15,22,35],"weight":1},"growth":{"limits":[20,10,5,0],"weight":1},"profitability":{"limits":[25,15,10,5],"weight":1},"debt":{"limits":[0.5,1.5,2.5,4],"weight":1},"dividend":{"limits":[40,50,70,100],"weight":1}}'),
  atr_multiple = r.atr_multiple, volume_threshold = r.volume_threshold,
  reward_multiple = r.reward_multiple, min_reward_risk = r.min_reward_risk,
  long_average_days = r.long_average_days, short_average_days = r.short_average_days,
  pullback_days = r.pullback_days, pullback_percent = r.pullback_percent,
  breakout_days = r.breakout_days, volume_days = r.volume_days,
  atr_days = r.atr_days, earnings_days = r.earnings_days
FROM public.scan_settings r;
ALTER TABLE public.settings ADD CONSTRAINT settings_grid_check
  CHECK (fundamental_grid IS NULL OR jsonb_typeof(fundamental_grid) = 'object');
INSERT INTO public.settings (user_id) SELECT id FROM auth.users ON CONFLICT (user_id) DO NOTHING;
COMMENT ON TABLE public.scan_settings IS 'DEPRECATED: replaced by the per-user columns of settings';
-- A deleted row would restart its versions, which past opportunities still point to.
REVOKE DELETE ON public.settings FROM authenticated;

CREATE TABLE public.settings_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  version integer NOT NULL,
  field text NOT NULL,
  old_value jsonb,
  new_value jsonb,
  changed_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON COLUMN public.settings_history.version IS 'Version of the settings that this change produced';
CREATE INDEX settings_history_user_idx ON public.settings_history (user_id, changed_at DESC);
GRANT SELECT ON public.settings_history TO authenticated;
GRANT ALL ON public.settings_history TO service_role;
ALTER TABLE public.settings_history ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users read their own settings history" ON public.settings_history
  FOR SELECT TO authenticated USING (user_id = (select auth.uid()));

CREATE FUNCTION public.track_settings_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  untracked constant text[] := '{user_id,created_at,language,version,fundamental_grid}';
  before_values jsonb;
  after_values jsonb;
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.version := 1;
    RETURN NEW;
  END IF;
  -- Each threshold list and weight of the grid counts as a field of its own.
  before_values := (to_jsonb(OLD) - untracked) || coalesce((
    SELECT jsonb_object_agg('fundamental_grid.' || c.key || '.' || p.key, p.value)
    FROM jsonb_each(coalesce(OLD.fundamental_grid, '{}')) c, jsonb_each(c.value) p), '{}');
  after_values := (to_jsonb(NEW) - untracked) || coalesce((
    SELECT jsonb_object_agg('fundamental_grid.' || c.key || '.' || p.key, p.value)
    FROM jsonb_each(coalesce(NEW.fundamental_grid, '{}')) c, jsonb_each(c.value) p), '{}');
  NEW.version := OLD.version;
  IF before_values IS DISTINCT FROM after_values THEN
    NEW.version := OLD.version + 1;
    INSERT INTO public.settings_history (user_id, version, field, old_value, new_value)
    SELECT OLD.user_id, NEW.version, key, before_values -> key, after_values -> key
    FROM (SELECT jsonb_object_keys(before_values || after_values) AS key) keys
    WHERE before_values -> key IS DISTINCT FROM after_values -> key;
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.track_settings_change() FROM public, anon, authenticated;
CREATE TRIGGER track_settings_change BEFORE INSERT OR UPDATE ON public.settings
  FOR EACH ROW EXECUTE FUNCTION public.track_settings_change();

ALTER TABLE public.universe
  ADD COLUMN asset_type text NOT NULL DEFAULT 'action' CHECK (asset_type IN ('action', 'etf'));

CREATE TABLE public.market_data (
  symbol text NOT NULL,
  exchange text NOT NULL,
  bars jsonb NOT NULL DEFAULT '[]',
  bars_on date,
  industry text,
  market_cap numeric,
  figures jsonb,
  fundamentals_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (symbol, exchange)
);
COMMENT ON TABLE public.market_data IS 'Latest prices and figures read by the scan, also for the index funds; feeds the settings preview';
COMMENT ON COLUMN public.market_data.bars IS 'Daily [date, high, low, close, volume], oldest first';
COMMENT ON COLUMN public.market_data.market_cap IS 'Millions, in the currency of the stock';
GRANT SELECT ON public.market_data TO authenticated;
GRANT ALL ON public.market_data TO service_role;
ALTER TABLE public.market_data ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Signed-in users read the market data" ON public.market_data
  FOR SELECT TO authenticated USING (true);

ALTER TABLE public.opportunities
  ADD COLUMN user_id uuid,
  ADD COLUMN settings_version integer,
  ADD COLUMN sector text,
  ADD COLUMN fundamental_score numeric CHECK (fundamental_score BETWEEN 1 AND 5),
  ADD CONSTRAINT opportunities_owner_check CHECK (
    signal_type IS NULL OR (user_id IS NOT NULL AND settings_version IS NOT NULL));
COMMENT ON COLUMN public.opportunities.user_id IS 'Whose settings created the signal, null for examples shared by everyone';
CREATE INDEX opportunities_user_idx ON public.opportunities (user_id, published_on DESC);
DROP INDEX public.opportunities_active_signal_key;
DROP INDEX public.opportunities_signal_day_key;
CREATE UNIQUE INDEX opportunities_active_signal_key
  ON public.opportunities (user_id, symbol, exchange, signal_type)
  WHERE signal_type IS NOT NULL AND closed_on IS NULL;
CREATE UNIQUE INDEX opportunities_signal_day_key
  ON public.opportunities (user_id, symbol, exchange, signal_type, published_on)
  WHERE signal_type IS NOT NULL;
ALTER POLICY "Signed-in users read opportunities" ON public.opportunities
  USING (user_id IS NULL OR user_id = (select auth.uid()));