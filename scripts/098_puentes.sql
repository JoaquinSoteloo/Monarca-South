-- Estado del puente de la sede (pedido de Joaquín, 13/11/2026).
--
-- EJECUTADO en producción el 27/11/2026, antes de publicar la app que lo usa.
--
-- Cada vez que la notebook de la sede (bridge/puente.py) pregunta por órdenes
-- (cada 15 s) queda anotado acá cuándo se conectó y con qué versión. La app lo
-- muestra en Control manual ("Puente de la sede: conectado hace 1 min") y el
-- motor manda un push si pasan 10 minutos sin conexión, y otro cuando vuelve
-- (lib/bridge/latido.ts). aviso_caido_en evita repetir el aviso.
--
-- Lee: cualquier usuario logueado. Escribe: la API del puente y el motor,
-- con service_role (sin políticas de escritura).
--
-- Script idempotente, envuelto en una transacción.

BEGIN;

CREATE TABLE IF NOT EXISTS public.puentes (
  id TEXT PRIMARY KEY,
  ultimo_contacto TIMESTAMPTZ NOT NULL DEFAULT now(),
  version TEXT,
  aviso_caido_en TIMESTAMPTZ
);

ALTER TABLE public.puentes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "puentes_leer" ON public.puentes;
CREATE POLICY "puentes_leer" ON public.puentes
  FOR SELECT TO authenticated USING (true);

COMMIT;

-- =============================================================================
-- VERIFICACIÓN Y ROLLBACK
-- =============================================================================
--   SELECT id, ultimo_contacto, version, aviso_caido_en FROM public.puentes;
--
--   Volver atrás: publicar la versión anterior de la app y después
--   DROP TABLE public.puentes;
