-- ============================================================
-- PASO 8b: convertirte en superadmin (se hace UNA vez, a mano, desde el SQL Editor)
-- Cambia el correo por el de tu cuenta de VeteControl. Nadie puede darse este rol desde la app.
-- ============================================================
insert into public.superadmins (user_id)
select id from auth.users where email = 'TU-CORREO@ejemplo.com'
on conflict (user_id) do nothing
returning user_id;
