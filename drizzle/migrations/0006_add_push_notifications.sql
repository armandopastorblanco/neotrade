ALTER TABLE public.settings DROP CONSTRAINT settings_notification_channels_check;
ALTER TABLE public.settings ADD CONSTRAINT settings_notification_channels_check
  CHECK (notification_channels <@ '{app,email,push}');

CREATE TABLE public.push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  endpoint text NOT NULL CHECK (endpoint LIKE 'https://%' AND char_length(endpoint) <= 1000),
  p256dh text NOT NULL CHECK (char_length(p256dh) <= 200),
  auth text NOT NULL CHECK (char_length(auth) <= 100),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, endpoint)
);
COMMENT ON TABLE public.push_subscriptions IS 'Devices that accept notifications, one row per browser';
GRANT SELECT, INSERT, UPDATE, DELETE ON public.push_subscriptions TO authenticated;
GRANT ALL ON public.push_subscriptions TO service_role;
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users manage their own devices" ON public.push_subscriptions
  FOR ALL TO authenticated
  USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()));

CREATE TABLE public.push_keys (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  public_key text NOT NULL,
  private_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.push_keys IS 'Key pair that signs the notifications, made by the server at first use. No policy: only the server reads it';
GRANT ALL ON public.push_keys TO service_role;
ALTER TABLE public.push_keys ENABLE ROW LEVEL SECURITY;