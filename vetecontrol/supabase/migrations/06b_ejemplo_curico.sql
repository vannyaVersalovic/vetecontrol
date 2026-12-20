-- ============================================================
-- EJEMPLO / PLANTILLA: crear la Municipalidad de Curicó y su programa municipal
-- Edita los correos antes de ejecutar. Ejecutar DESPUÉS de 06_roles_y_municipalidad.sql
-- ============================================================

-- 0) Antes, en Supabase → Authentication → Users → Add user (con "Auto Confirm User"):
--    crea el usuario administrador municipal (y, si quieres, un funcionario).

-- 1) La municipalidad
insert into public.municipalidades (nombre, comuna, region)
values ('Ilustre Municipalidad de Curicó', 'Curicó', 'Maule');

-- 2) Su programa municipal (es una "clínica" de tipo municipal)
--    Se usa plan 'clinica' (el más alto) para no chocar con restricciones de la columna plan.
insert into public.clinicas
  (nombre, telefono, direccion, slug, user_id, activa, plan, suscripcion_hasta, tipo, comuna, municipalidad_id)
values (
  'Programa Municipal de Tenencia Responsable',
  '56912345678',
  'Curicó, Región del Maule',
  'muni-curico',
  (select id from auth.users where email = 'admin-muni@ejemplo.cl'),
  true,
  'clinica',
  now() + interval '365 days',
  'municipal',
  'Curicó',
  (select id from public.municipalidades where comuna = 'Curicó' limit 1)
);

-- 3) (Opcional) más personas en el equipo municipal
-- insert into public.miembros_clinica (clinica_id, user_id, rol)
-- select c.id, u.id, 'funcionario'
--   from public.clinicas c, auth.users u
--  where c.slug = 'muni-curico' and u.email = 'funcionario@ejemplo.cl';

-- 4) Stickers QR para el programa municipal (cambia 20 por la cantidad que necesites)
-- insert into public.stickers (codigo, clinica_id)
-- select upper(substring(md5(random()::text) from 1 for 10)),
--        (select id from public.clinicas where slug = 'muni-curico')
--   from generate_series(1, 20);

-- 5) Indica la comuna de las clínicas privadas para que sus alertas de mascotas perdidas
--    aparezcan en el panel (cada clínica puede dejar de compartir con comparte_alertas_comuna = false)
-- update public.clinicas set comuna = 'Curicó' where tipo = 'clinica' and slug = 'slug-de-la-clinica';
