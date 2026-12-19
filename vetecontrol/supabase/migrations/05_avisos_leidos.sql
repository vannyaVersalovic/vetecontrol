-- ============================================================
-- PASO 5: marcar como leídos los avisos de mascotas perdidas
-- (lo usa la bandeja "🔔 Avisos" del panel). Se puede ejecutar antes o
-- después de publicar el frontend: si no existe, solo no se marcan como leídos.
-- ============================================================
create or replace function public.marcar_avisos_leidos()
returns void
language sql
security definer
set search_path = public
as $$
  update public.avisos_perdida a
     set leido = true
   where coalesce(a.leido, false) = false
     and a.mascota_id in (
       select m.id
       from public.mascotas m
       join public.clinicas c on c.id = m.clinica_id
       where c.user_id = auth.uid()
     );
$$;

revoke all on function public.marcar_avisos_leidos() from public, anon;
grant execute on function public.marcar_avisos_leidos() to authenticated;
