ALTER TABLE public.settings
  ADD COLUMN calculator_capital numeric NOT NULL DEFAULT 2000
    CHECK (calculator_capital >= 1 AND calculator_capital <= 100000000);
COMMENT ON COLUMN public.settings.calculator_capital IS
  'Amount the risk calculator starts with, in the currency of the settings. Independent of capital, which follows the portfolio.';