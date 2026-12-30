CREATE TABLE public.annual_accounts (
  lei text PRIMARY KEY CHECK (lei ~ '^[A-Z0-9]{18}[0-9]{2}$'),
  currency text NOT NULL,
  years jsonb NOT NULL,
  url text,
  read_at timestamptz NOT NULL DEFAULT now(),
  read_again_at timestamptz NOT NULL
);
GRANT SELECT ON public.annual_accounts TO authenticated;
GRANT ALL ON public.annual_accounts TO service_role;
ALTER TABLE public.annual_accounts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Signed-in people can read annual accounts"
  ON public.annual_accounts FOR SELECT TO authenticated USING (true);