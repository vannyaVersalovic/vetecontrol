-- ============================================================
-- PASO 4: quitar la función antigua sin PIN
-- Ejecutar SOLO cuando el frontend nuevo ya esté publicado en Vercel.
-- Si no se elimina, cualquiera podría seguir activando el modo perdido sin PIN.
-- ============================================================
drop function if exists public.set_modo_perdido(text, boolean);
