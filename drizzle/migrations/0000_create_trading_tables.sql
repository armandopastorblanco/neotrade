CREATE TABLE public.opportunities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  symbol text NOT NULL CHECK (char_length(symbol) BETWEEN 1 AND 20),
  name text NOT NULL,
  asset_type text NOT NULL CHECK (asset_type IN ('action', 'etf', 'crypto')),
  direction text NOT NULL CHECK (direction IN ('achat', 'vente')),
  thesis text NOT NULL,
  entry_price numeric NOT NULL CHECK (entry_price > 0),
  stop_price numeric NOT NULL CHECK (stop_price > 0),
  target_price numeric NOT NULL CHECK (target_price > 0),
  currency text NOT NULL DEFAULT 'EUR',
  horizon text NOT NULL,
  published_on date NOT NULL DEFAULT current_date,
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT opportunities_levels_check CHECK (
    (direction = 'achat' AND stop_price < entry_price AND entry_price < target_price)
    OR (direction = 'vente' AND target_price < entry_price AND entry_price < stop_price)
  )
);
CREATE INDEX opportunities_published_on_idx ON public.opportunities (published_on DESC);
GRANT SELECT ON public.opportunities TO authenticated;
GRANT ALL ON public.opportunities TO service_role;
ALTER TABLE public.opportunities ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Signed-in users read opportunities" ON public.opportunities
  FOR SELECT TO authenticated USING (true);

CREATE TABLE public.opportunity_statuses (
  user_id uuid NOT NULL DEFAULT auth.uid(),
  opportunity_id uuid NOT NULL REFERENCES public.opportunities(id) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('nouvelle', 'suivie', 'ignoree')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, opportunity_id)
);
CREATE INDEX opportunity_statuses_opportunity_id_idx ON public.opportunity_statuses (opportunity_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.opportunity_statuses TO authenticated;
GRANT ALL ON public.opportunity_statuses TO service_role;
ALTER TABLE public.opportunity_statuses ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users manage their own opportunity statuses" ON public.opportunity_statuses
  FOR ALL TO authenticated
  USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()));

CREATE TABLE public.watchlist (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  symbol text NOT NULL CHECK (char_length(symbol) BETWEEN 1 AND 20),
  name text CHECK (char_length(name) <= 80),
  asset_type text NOT NULL CHECK (asset_type IN ('action', 'etf', 'crypto')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, symbol, asset_type)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.watchlist TO authenticated;
GRANT ALL ON public.watchlist TO service_role;
ALTER TABLE public.watchlist ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users manage their own watchlist" ON public.watchlist
  FOR ALL TO authenticated
  USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()));

CREATE TABLE public.trades (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  symbol text NOT NULL CHECK (char_length(symbol) BETWEEN 1 AND 20),
  direction text NOT NULL CHECK (direction IN ('achat', 'vente')),
  entry_price numeric NOT NULL CHECK (entry_price > 0),
  exit_price numeric CHECK (exit_price >= 0),
  stop_price numeric CHECK (stop_price > 0),
  size numeric NOT NULL CHECK (size > 0),
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 1000),
  emotion text NOT NULL CHECK (emotion IN ('calme', 'confiant', 'hesitant', 'stresse', 'euphorique', 'frustre', 'fomo')),
  opened_on date NOT NULL DEFAULT current_date,
  closed_on date,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT trades_exit_check CHECK ((exit_price IS NULL) = (closed_on IS NULL)),
  CONSTRAINT trades_dates_check CHECK (closed_on IS NULL OR closed_on >= opened_on)
);
CREATE INDEX trades_user_id_opened_on_idx ON public.trades (user_id, opened_on DESC);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.trades TO authenticated;
GRANT ALL ON public.trades TO service_role;
ALTER TABLE public.trades ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users manage their own trades" ON public.trades
  FOR ALL TO authenticated
  USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()));

CREATE TABLE public.settings (
  user_id uuid PRIMARY KEY DEFAULT auth.uid(),
  capital numeric NOT NULL DEFAULT 0 CHECK (capital >= 0),
  risk_percent numeric NOT NULL DEFAULT 1 CHECK (risk_percent > 0 AND risk_percent <= 100),
  currency text NOT NULL DEFAULT 'EUR' CHECK (currency IN ('EUR', 'USD', 'CHF', 'GBP')),
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.settings TO authenticated;
GRANT ALL ON public.settings TO service_role;
ALTER TABLE public.settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users manage their own settings" ON public.settings
  FOR ALL TO authenticated
  USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()));

INSERT INTO public.opportunities (symbol, name, asset_type, direction, thesis, entry_price, stop_price, target_price, horizon, published_on, is_demo) VALUES
  ('AI', 'Air Liquide', 'action', 'achat', 'Repli sur la moyenne à 200 jours. Dividende régulier et volatilité faible.', 172.40, 158.00, 215.00, '12 à 18 mois', current_date, true),
  ('CW8', 'Amundi MSCI World', 'etf', 'achat', 'Renforcement progressif après consolidation. Cœur de portefeuille diversifié.', 545.00, 498.00, 680.00, '3 à 5 ans', current_date, true),
  ('SU', 'Schneider Electric', 'action', 'achat', 'Sortie de range par le haut. Porté par les besoins en électrification.', 228.00, 205.00, 290.00, '12 mois', current_date - 1, true),
  ('ASML', 'ASML Holding', 'action', 'achat', 'Retour sur un support testé trois fois. Position dominante en lithographie.', 640.00, 565.00, 860.00, '18 mois', current_date - 3, true),
  ('MC', 'LVMH', 'action', 'vente', 'Sommets descendants depuis plusieurs mois. Rebond qui échoue sous résistance.', 590.00, 640.00, 470.00, '6 à 9 mois', current_date - 5, true),
  ('BTC', 'Bitcoin', 'crypto', 'achat', 'Consolidation au-dessus de l''ancien sommet. Les volumes baissent sur le repli.', 78400.00, 71900.00, 98000.00, '2 à 4 mois', current_date, true),
  ('SOL', 'Solana', 'crypto', 'achat', 'Double creux en journalier. Achat sur retour au niveau de cassure.', 118.50, 104.00, 152.00, '3 à 6 semaines', current_date, true),
  ('ETH', 'Ethereum', 'crypto', 'achat', 'Force relative qui remonte face au Bitcoin. Stop sous le dernier creux.', 2640.00, 2380.00, 3290.00, '1 à 3 mois', current_date - 1, true),
  ('LINK', 'Chainlink', 'crypto', 'achat', 'Longue accumulation en bas de range. Invalidation claire sous le support.', 14.20, 12.60, 19.80, '2 à 3 mois', current_date - 2, true),
  ('ADA', 'Cardano', 'crypto', 'vente', 'Rejet net sous la moyenne à 50 jours. Structure baissière intacte.', 0.5120, 0.5580, 0.4050, '2 à 4 semaines', current_date - 4, true);