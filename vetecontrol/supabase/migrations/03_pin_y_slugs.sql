-- ============================================================
-- PASO 3: PIN del dueño para el modo perdido
-- Ejecutar ANTES de publicar el frontend nuevo. No rompe nada:
-- solo agrega columnas y funciones nuevas.
-- ============================================================

-- 1) Columnas del PIN (el PIN se guarda siempre encriptado, nunca en texto)
alter table public.mascotas
  add column if not exists pin_hash text,
  add column if not exists pin_intentos int not null default 0,
  add column if not exists pin_bloqueado_hasta timestamptz;

-- 2) El veterinario genera un PIN nuevo (de 4 dígitos) para una mascota de SU clínica.
--    Devuelve el PIN una sola vez; en la base queda solo encriptado.
create or replace function public.generar_pin_mascota(p_mascota_id text)
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_bytes bytea;
  v_num   bigint;
  v_pin   text;
begin
  if auth.uid() is null then
    raise exception 'No autorizado';
  end if;

  if not exists (
    select 1
    from public.mascotas m
    join public.clinicas c on c.id = m.clinica_id
    where m.id::text = p_mascota_id
      and c.user_id = auth.uid()
  ) then
    raise exception 'Mascota no encontrada';
  end if;

  v_bytes := gen_random_bytes(4);
  v_num := (get_byte(v_bytes, 0)::bigint * 16777216)
         + (get_byte(v_bytes, 1)::bigint * 65536)
         + (get_byte(v_bytes, 2)::bigint * 256)
         +  get_byte(v_bytes, 3)::bigint;
  v_pin := lpad((v_num % 10000)::text, 4, '0');

  update public.mascotas
     set pin_hash = crypt(v_pin, gen_salt('bf')),
         pin_intentos = 0,
         pin_bloqueado_hasta = null
   where id::text = p_mascota_id;

  return v_pin;
end;
$$;

revoke all on function public.generar_pin_mascota(text) from public, anon;
grant execute on function public.generar_pin_mascota(text) to authenticated;

-- 3) Activar / desactivar el modo perdido CON PIN (versión nueva de 3 parámetros).
--    5 intentos fallidos bloquean la mascota por 15 minutos.
--    Devuelve: ok | pin_incorrecto | bloqueado | sin_pin | no_encontrada
create or replace function public.set_modo_perdido(p_slug text, p_valor boolean, p_pin text)
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  m record;
begin
  select id, pin_hash, pin_intentos, pin_bloqueado_hasta
    into m
    from public.mascotas
   where slug = p_slug;

  if not found then
    return 'no_encontrada';
  end if;
  if m.pin_hash is null then
    return 'sin_pin';
  end if;
  if m.pin_bloqueado_hasta is not null and m.pin_bloqueado_hasta > now() then
    return 'bloqueado';
  end if;

  if p_pin is null or crypt(p_pin, m.pin_hash) <> m.pin_hash then
    update public.mascotas
       set pin_intentos = case when pin_intentos + 1 >= 5 then 0 else pin_intentos + 1 end,
           pin_bloqueado_hasta = case when pin_intentos + 1 >= 5
                                      then now() + interval '15 minutes'
                                      else pin_bloqueado_hasta end
     where id = m.id;
    return case when m.pin_intentos + 1 >= 5 then 'bloqueado' else 'pin_incorrecto' end;
  end if;

  update public.mascotas
     set modo_perdido = p_valor,
         pin_intentos = 0,
         pin_bloqueado_hasta = null
   where id = m.id;
  return 'ok';
end;
$$;

grant execute on function public.set_modo_perdido(text, boolean, text) to anon, authenticated;

-- ------------------------------------------------------------
-- OPCIONAL: cambiar los slugs que ya existen por unos aleatorios.
-- CUIDADO: los QR de carnet ya impresos con el slug viejo dejarán de funcionar
-- (los stickers /s/CODIGO NO se ven afectados). Quita los "--" para ejecutarlo.
-- ------------------------------------------------------------
-- update public.mascotas
--    set slug = regexp_replace(slug, '-[a-z0-9]+$', '') || '-'
--               || lower(substr(translate(encode(gen_random_bytes(9), 'base64'), '+/=', 'xyz'), 1, 8));
