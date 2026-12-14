-- ============================================================
-- PASO 2: cerrar las políticas abiertas
-- Ejecutar SOLO después de:
--   (a) haber ejecutado 01_funciones_publicas.sql
--   (b) haber desplegado la función notificar-dueno
--   (c) haber publicado en Vercel el Carnet.tsx y Sticker.tsx nuevos
-- ============================================================

-- 1) Quitar lectura/escritura pública
drop policy if exists "cualquiera puede activar modo perdido"      on public.mascotas;
drop policy if exists "lectura publica mascotas"                   on public.mascotas;
drop policy if exists "lectura publica clinicas"                   on public.clinicas;
drop policy if exists "lectura publica atenciones"                 on public.atenciones;
drop policy if exists "lectura publica stickers"                   on public.stickers;
drop policy if exists "cualquiera puede reportar mascota perdida"  on public.avisos_perdida;

-- 2) clinicas: el vet solo puede ver y editar su clínica (ya no crear ni borrar)
drop policy if exists "vet puede editar su clinica" on public.clinicas;

create policy "vet ve su clinica" on public.clinicas
  for select to authenticated
  using (auth.uid() = user_id);

create policy "vet edita su clinica" on public.clinicas
  for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 3) El vet no puede cambiar plan, suscripción, límites ni dueño de la clínica.
--    Desde el SQL Editor y las Edge Functions (auth.uid() es null) sí se puede.
create or replace function public.proteger_columnas_clinica()
returns trigger
language plpgsql
as $$
begin
  if auth.uid() is not null and (
        new.activa            is distinct from old.activa
     or new.plan              is distinct from old.plan
     or new.suscripcion_hasta is distinct from old.suscripcion_hasta
     or new.max_mascotas      is distinct from old.max_mascotas
     or new.user_id           is distinct from old.user_id
     or new.slug              is distinct from old.slug
  ) then
    raise exception 'No puedes modificar el plan ni la suscripción de la clínica';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_proteger_columnas_clinica on public.clinicas;
create trigger trg_proteger_columnas_clinica
  before update on public.clinicas
  for each row execute function public.proteger_columnas_clinica();

-- 4) Reforzar en la base de datos el límite de mascotas y la suscripción activa
create or replace function public.validar_limite_mascotas()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  c record;
  total int;
begin
  if auth.uid() is null then
    return new;  -- SQL Editor / service role
  end if;

  select activa, suscripcion_hasta, max_mascotas into c
  from public.clinicas where id = new.clinica_id;

  if not found then
    raise exception 'Clínica no encontrada';
  end if;
  if not coalesce(c.activa, false)
     or (c.suscripcion_hasta is not null and c.suscripcion_hasta < now()) then
    raise exception 'La suscripción de la clínica no está activa';
  end if;
  if c.max_mascotas is not null then
    select count(*) into total from public.mascotas where clinica_id = new.clinica_id;
    if total >= c.max_mascotas then
      raise exception 'Se alcanzó el límite de mascotas del plan';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_validar_limite_mascotas on public.mascotas;
create trigger trg_validar_limite_mascotas
  before insert on public.mascotas
  for each row execute function public.validar_limite_mascotas();

-- 5) Logos: cada vet solo sube/actualiza el archivo de su propia clínica
--    (el archivo se llama <id-de-la-clinica>.<extensión>)
drop policy if exists "Subir logos autenticados"       on storage.objects;
drop policy if exists "Actualizar logos autenticados"  on storage.objects;

create policy "vet sube su logo" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'logos'
    and split_part(name, '.', 1) in (select id::text from public.clinicas where user_id = auth.uid())
  );

create policy "vet actualiza su logo" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'logos'
    and split_part(name, '.', 1) in (select id::text from public.clinicas where user_id = auth.uid())
  );
