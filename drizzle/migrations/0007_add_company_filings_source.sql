ALTER TABLE public.universe
  ADD COLUMN lei text CHECK (lei ~ '^[A-Z0-9]{18}[0-9]{2}$');

ALTER TABLE public.fundamental_reports
  ADD COLUMN source jsonb,
  ADD COLUMN keep_until timestamptz;
UPDATE public.fundamental_reports SET keep_until = created_at + interval '90 days';
ALTER TABLE public.fundamental_reports
  ALTER COLUMN keep_until SET DEFAULT now() + interval '90 days',
  ALTER COLUMN keep_until SET NOT NULL;

ALTER TABLE public.market_data ADD COLUMN fundamentals_until timestamptz;
UPDATE public.market_data SET fundamentals_until = fundamentals_at + interval '7 days'
  WHERE fundamentals_at IS NOT NULL;