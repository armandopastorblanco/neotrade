ALTER POLICY reference_read ON public.reference_universe
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));