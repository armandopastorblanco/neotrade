ALTER TABLE public.universe ADD COLUMN symbole_tradingview text;

UPDATE public.universe
SET symbole_tradingview = CASE exchange
    WHEN 'XNAS' THEN 'NASDAQ'
    WHEN 'XNYS' THEN 'NYSE'
    WHEN 'XPAR' THEN 'EURONEXT'
    WHEN 'XAMS' THEN 'EURONEXT'
    WHEN 'XBRU' THEN 'EURONEXT'
    WHEN 'XLIS' THEN 'EURONEXT'
    WHEN 'XETR' THEN 'XETR'
    WHEN 'XMAD' THEN 'BME'
  END || ':' || symbol
WHERE exchange IN ('XNAS', 'XNYS', 'XPAR', 'XAMS', 'XBRU', 'XLIS', 'XETR', 'XMAD');

ALTER TABLE public.universe
  ADD CONSTRAINT universe_symbole_tradingview_format
  CHECK (symbole_tradingview ~ '^[A-Z0-9_]{1,20}:[A-Z0-9._-]{1,30}$');

COMMENT ON COLUMN public.universe.symbole_tradingview IS
  'Symbol of the TradingView chart, as PLACE:SYMBOL. Null means the default for the exchange.';