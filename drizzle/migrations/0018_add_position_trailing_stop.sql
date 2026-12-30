ALTER TABLE public.portfolio_positions
  ADD COLUMN trailing_stop numeric CHECK (trailing_stop > 0);
COMMENT ON COLUMN public.portfolio_positions.trailing_stop IS
  'Written by the sell check only, in the currency of the stock. Null while its prices cannot be read. The typed stop stays in position_stops.';