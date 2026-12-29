ALTER TABLE public.scan_settings
  ADD COLUMN long_average_days integer NOT NULL DEFAULT 200 CHECK (long_average_days BETWEEN 20 AND 500),
  ADD COLUMN short_average_days integer NOT NULL DEFAULT 50 CHECK (short_average_days BETWEEN 5 AND 500),
  ADD COLUMN pullback_days integer NOT NULL DEFAULT 10 CHECK (pullback_days BETWEEN 1 AND 100),
  ADD COLUMN pullback_percent numeric NOT NULL DEFAULT 2 CHECK (pullback_percent BETWEEN 0 AND 50),
  ADD COLUMN breakout_days integer NOT NULL DEFAULT 252 CHECK (breakout_days BETWEEN 5 AND 1000),
  ADD COLUMN volume_days integer NOT NULL DEFAULT 50 CHECK (volume_days BETWEEN 5 AND 500),
  ADD COLUMN atr_days integer NOT NULL DEFAULT 14 CHECK (atr_days BETWEEN 2 AND 100),
  ADD COLUMN reward_multiple numeric NOT NULL DEFAULT 2 CHECK (reward_multiple > 0 AND reward_multiple <= 20),
  ADD COLUMN min_reward_risk numeric NOT NULL DEFAULT 2 CHECK (min_reward_risk >= 0 AND min_reward_risk <= 20),
  ADD COLUMN earnings_days integer NOT NULL DEFAULT 14 CHECK (earnings_days BETWEEN 0 AND 90);

ALTER TABLE public.opportunities
  ADD COLUMN next_earnings_on date,
  ADD COLUMN earnings_soon boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.opportunities.next_earnings_on IS 'Next results known when the signal was created, null when unknown';

UPDATE public.universe SET benchmark = 'STOXX Europe 600' WHERE currency = 'EUR';