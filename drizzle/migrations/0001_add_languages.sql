ALTER TABLE public.settings
  ADD COLUMN language text CHECK (language IN ('fr', 'en', 'es'));

ALTER TABLE public.opportunities
  ADD COLUMN thesis_en text,
  ADD COLUMN thesis_es text,
  ADD COLUMN horizon_en text,
  ADD COLUMN horizon_es text;

UPDATE public.opportunities AS o SET
  thesis_en = v.thesis_en, thesis_es = v.thesis_es, horizon_en = v.horizon_en, horizon_es = v.horizon_es
FROM (VALUES
  ('AI', 'Pullback to the 200-day average. Steady dividend and low volatility.', 'Retroceso a la media de 200 días. Dividendo regular y baja volatilidad.', '12 to 18 months', '12 a 18 meses'),
  ('CW8', 'Gradual top-up after a consolidation. Diversified core holding.', 'Refuerzo gradual tras una consolidación. Núcleo diversificado de la cartera.', '3 to 5 years', '3 a 5 años'),
  ('SU', 'Upside breakout from its range. Driven by demand for electrification.', 'Ruptura del rango al alza. Impulsada por la demanda de electrificación.', '12 months', '12 meses'),
  ('ASML', 'Back on a support tested three times. Dominant position in lithography.', 'Vuelta a un soporte probado tres veces. Posición dominante en litografía.', '18 months', '18 meses'),
  ('MC', 'Lower highs for several months. The rebound is failing under resistance.', 'Máximos decrecientes desde hace meses. El rebote falla bajo la resistencia.', '6 to 9 months', '6 a 9 meses'),
  ('BTC', 'Consolidating above the previous high. Volume is fading on the pullback.', 'Consolidación sobre el máximo anterior. El volumen baja en el retroceso.', '2 to 4 months', '2 a 4 meses'),
  ('SOL', 'Double bottom on the daily chart. Buy on a retest of the breakout level.', 'Doble suelo en gráfico diario. Compra al volver al nivel de ruptura.', '3 to 6 weeks', '3 a 6 semanas'),
  ('ETH', 'Relative strength is recovering against Bitcoin. Stop below the last low.', 'La fuerza relativa se recupera frente a Bitcoin. Stop bajo el último mínimo.', '1 to 3 months', '1 a 3 meses'),
  ('LINK', 'Long accumulation at the bottom of its range. Clear invalidation below support.', 'Larga acumulación en la parte baja del rango. Invalidación clara bajo el soporte.', '2 to 3 months', '2 a 3 meses'),
  ('ADA', 'Sharp rejection below the 50-day average. Bearish structure intact.', 'Rechazo claro bajo la media de 50 días. Estructura bajista intacta.', '2 to 4 weeks', '2 a 4 semanas')
) AS v(symbol, thesis_en, thesis_es, horizon_en, horizon_es)
WHERE o.symbol = v.symbol AND o.is_demo;