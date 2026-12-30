REVOKE ALL ON public.order_tickets, public.order_executions, public.sell_cards FROM anon;
REVOKE ALL ON public.order_executions, public.sell_cards FROM authenticated;
GRANT SELECT ON public.order_executions TO authenticated;
GRANT SELECT, UPDATE (answer, answered_kinds) ON public.sell_cards TO authenticated;