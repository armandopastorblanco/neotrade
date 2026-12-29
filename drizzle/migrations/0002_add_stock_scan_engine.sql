CREATE TYPE public.app_role AS ENUM ('admin');

CREATE TABLE public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.app_role NOT NULL,
  UNIQUE (user_id, role)
);
GRANT SELECT ON public.user_roles TO authenticated;
GRANT ALL ON public.user_roles TO service_role;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users read their own roles" ON public.user_roles
  FOR SELECT TO authenticated USING (user_id = (select auth.uid()));

CREATE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role) $$;
REVOKE EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated, service_role;

-- Sign-ups are closed: the only account is the owner's.
INSERT INTO public.user_roles (user_id, role) SELECT id, 'admin' FROM auth.users;

CREATE TABLE public.universe (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  symbol text NOT NULL CHECK (symbol ~ '^[A-Z0-9.-]{1,20}$'),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  exchange text NOT NULL CHECK (exchange ~ '^[A-Z]{4}$'),
  currency text NOT NULL CHECK (currency IN ('USD', 'EUR')),
  benchmark text NOT NULL CHECK (char_length(benchmark) BETWEEN 1 AND 40),
  last_bar_on date,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (symbol, exchange)
);
COMMENT ON COLUMN public.universe.exchange IS 'ISO 10383 market code';
COMMENT ON COLUMN public.universe.last_bar_on IS 'Last trading day read by the scan';
COMMENT ON COLUMN public.universe.last_error IS 'Why the last scan skipped this stock, null when it was read';
GRANT SELECT, INSERT, UPDATE, DELETE ON public.universe TO authenticated;
GRANT ALL ON public.universe TO service_role;
ALTER TABLE public.universe ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Signed-in users read the universe" ON public.universe
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "Admins add to the universe" ON public.universe
  FOR INSERT TO authenticated WITH CHECK ((select public.has_role((select auth.uid()), 'admin')));
CREATE POLICY "Admins edit the universe" ON public.universe
  FOR UPDATE TO authenticated USING ((select public.has_role((select auth.uid()), 'admin')))
  WITH CHECK ((select public.has_role((select auth.uid()), 'admin')));
CREATE POLICY "Admins remove from the universe" ON public.universe
  FOR DELETE TO authenticated USING ((select public.has_role((select auth.uid()), 'admin')));

CREATE TABLE public.scan_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  atr_multiple numeric NOT NULL DEFAULT 2 CHECK (atr_multiple > 0 AND atr_multiple <= 20),
  volume_threshold numeric NOT NULL DEFAULT 1.5 CHECK (volume_threshold > 0 AND volume_threshold <= 20),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON COLUMN public.scan_settings.volume_threshold IS 'Multiple of the 50-day average volume';
GRANT SELECT, UPDATE ON public.scan_settings TO authenticated;
GRANT ALL ON public.scan_settings TO service_role;
ALTER TABLE public.scan_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Signed-in users read the scan settings" ON public.scan_settings
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "Admins edit the scan settings" ON public.scan_settings
  FOR UPDATE TO authenticated USING ((select public.has_role((select auth.uid()), 'admin')))
  WITH CHECK ((select public.has_role((select auth.uid()), 'admin')));
INSERT INTO public.scan_settings DEFAULT VALUES;

ALTER TABLE public.opportunities
  ADD COLUMN signal_type text CHECK (signal_type IN ('repli', 'cassure')),
  ADD COLUMN exchange text,
  ADD COLUMN reward_risk numeric GENERATED ALWAYS AS
    (round(abs(target_price - entry_price) / nullif(abs(entry_price - stop_price), 0), 2)) STORED,
  ADD COLUMN closed_on date,
  ADD COLUMN close_reason text CHECK (close_reason IN ('objectif', 'stop', 'retire')),
  ADD CONSTRAINT opportunities_signal_check CHECK (signal_type IS NULL OR exchange IS NOT NULL),
  ADD CONSTRAINT opportunities_close_check CHECK ((closed_on IS NULL) = (close_reason IS NULL));
COMMENT ON COLUMN public.opportunities.signal_type IS 'Set by the scan, null for examples';
CREATE UNIQUE INDEX opportunities_active_signal_key
  ON public.opportunities (symbol, exchange, signal_type)
  WHERE signal_type IS NOT NULL AND closed_on IS NULL;
CREATE UNIQUE INDEX opportunities_signal_day_key
  ON public.opportunities (symbol, exchange, signal_type, published_on)
  WHERE signal_type IS NOT NULL;

INSERT INTO public.universe (symbol, name, exchange, currency, benchmark) VALUES
  ('AAPL', 'Apple', 'XNAS', 'USD', 'S&P 500'),
  ('MSFT', 'Microsoft', 'XNAS', 'USD', 'S&P 500'),
  ('NVDA', 'NVIDIA', 'XNAS', 'USD', 'S&P 500'),
  ('AMZN', 'Amazon', 'XNAS', 'USD', 'S&P 500'),
  ('GOOGL', 'Alphabet', 'XNAS', 'USD', 'S&P 500'),
  ('META', 'Meta Platforms', 'XNAS', 'USD', 'S&P 500'),
  ('AVGO', 'Broadcom', 'XNAS', 'USD', 'S&P 500'),
  ('TSLA', 'Tesla', 'XNAS', 'USD', 'S&P 500'),
  ('COST', 'Costco', 'XNAS', 'USD', 'S&P 500'),
  ('NFLX', 'Netflix', 'XNAS', 'USD', 'S&P 500'),
  ('WMT', 'Walmart', 'XNAS', 'USD', 'S&P 500'),
  ('PEP', 'PepsiCo', 'XNAS', 'USD', 'S&P 500'),
  ('AMD', 'AMD', 'XNAS', 'USD', 'S&P 500'),
  ('BRK.B', 'Berkshire Hathaway', 'XNYS', 'USD', 'S&P 500'),
  ('LLY', 'Eli Lilly', 'XNYS', 'USD', 'S&P 500'),
  ('JPM', 'JPMorgan Chase', 'XNYS', 'USD', 'S&P 500'),
  ('V', 'Visa', 'XNYS', 'USD', 'S&P 500'),
  ('MA', 'Mastercard', 'XNYS', 'USD', 'S&P 500'),
  ('XOM', 'ExxonMobil', 'XNYS', 'USD', 'S&P 500'),
  ('UNH', 'UnitedHealth', 'XNYS', 'USD', 'S&P 500'),
  ('JNJ', 'Johnson & Johnson', 'XNYS', 'USD', 'S&P 500'),
  ('PG', 'Procter & Gamble', 'XNYS', 'USD', 'S&P 500'),
  ('HD', 'Home Depot', 'XNYS', 'USD', 'S&P 500'),
  ('ORCL', 'Oracle', 'XNYS', 'USD', 'S&P 500'),
  ('ABBV', 'AbbVie', 'XNYS', 'USD', 'S&P 500'),
  ('BAC', 'Bank of America', 'XNYS', 'USD', 'S&P 500'),
  ('KO', 'Coca-Cola', 'XNYS', 'USD', 'S&P 500'),
  ('CVX', 'Chevron', 'XNYS', 'USD', 'S&P 500'),
  ('MRK', 'Merck & Co.', 'XNYS', 'USD', 'S&P 500'),
  ('CRM', 'Salesforce', 'XNYS', 'USD', 'S&P 500'),
  ('MC', 'LVMH', 'XPAR', 'EUR', 'Euro Stoxx 50'),
  ('RMS', 'Hermès', 'XPAR', 'EUR', 'Euro Stoxx 50'),
  ('OR', 'L''Oréal', 'XPAR', 'EUR', 'Euro Stoxx 50'),
  ('TTE', 'TotalEnergies', 'XPAR', 'EUR', 'Euro Stoxx 50'),
  ('AIR', 'Airbus', 'XPAR', 'EUR', 'Euro Stoxx 50'),
  ('SU', 'Schneider Electric', 'XPAR', 'EUR', 'Euro Stoxx 50'),
  ('AI', 'Air Liquide', 'XPAR', 'EUR', 'Euro Stoxx 50'),
  ('SAN', 'Sanofi', 'XPAR', 'EUR', 'Euro Stoxx 50'),
  ('EL', 'EssilorLuxottica', 'XPAR', 'EUR', 'Euro Stoxx 50'),
  ('SAF', 'Safran', 'XPAR', 'EUR', 'Euro Stoxx 50'),
  ('BNP', 'BNP Paribas', 'XPAR', 'EUR', 'Euro Stoxx 50'),
  ('CS', 'AXA', 'XPAR', 'EUR', 'Euro Stoxx 50'),
  ('DG', 'Vinci', 'XPAR', 'EUR', 'Euro Stoxx 50'),
  ('SAP', 'SAP', 'XETR', 'EUR', 'Euro Stoxx 50'),
  ('SIE', 'Siemens', 'XETR', 'EUR', 'Euro Stoxx 50'),
  ('ALV', 'Allianz', 'XETR', 'EUR', 'Euro Stoxx 50'),
  ('DTE', 'Deutsche Telekom', 'XETR', 'EUR', 'Euro Stoxx 50'),
  ('MUV2', 'Munich Re', 'XETR', 'EUR', 'Euro Stoxx 50'),
  ('RHM', 'Rheinmetall', 'XETR', 'EUR', 'Euro Stoxx 50'),
  ('IFX', 'Infineon', 'XETR', 'EUR', 'Euro Stoxx 50'),
  ('BAS', 'BASF', 'XETR', 'EUR', 'Euro Stoxx 50'),
  ('BMW', 'BMW', 'XETR', 'EUR', 'Euro Stoxx 50'),
  ('MBG', 'Mercedes-Benz', 'XETR', 'EUR', 'Euro Stoxx 50'),
  ('ASML', 'ASML', 'XAMS', 'EUR', 'Euro Stoxx 50'),
  ('PRX', 'Prosus', 'XAMS', 'EUR', 'Euro Stoxx 50'),
  ('ADYEN', 'Adyen', 'XAMS', 'EUR', 'Euro Stoxx 50'),
  ('INGA', 'ING', 'XAMS', 'EUR', 'Euro Stoxx 50'),
  ('UNA', 'Unilever', 'XAMS', 'EUR', 'Euro Stoxx 50'),
  ('ABI', 'AB InBev', 'XBRU', 'EUR', 'Euro Stoxx 50'),
  ('KBC', 'KBC', 'XBRU', 'EUR', 'Euro Stoxx 50');