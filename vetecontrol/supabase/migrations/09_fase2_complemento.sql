-- ============================================================
-- PASO 9: complemento de la fase 2
--   * Centro del mapa de cada municipalidad (lat, lng), tal como pide la spec.
--   * Crear clínicas y veterinarios independientes desde la plataforma
--     (reemplaza el SQL manual: usuario + clínica + plan + stickers).
-- Equivalencia con los nombres de la spec: organizaciones = clinicas (+ municipalidades),
-- miembros = miembros_clinica (+ clinicas.user_id como dueño/administrador) y perfiles_usuario.
-- Se puede ejecutar más de una vez. Ejecutar DESPUÉS de 08 y 08c.
-- ============================================================

-- 1) Centro del mapa -----------------------------------------------------------
alter table public.municipalidades
  add column if not exists lat double precision,
  add column if not exists lng double precision;

alter table public.municipalidades drop constraint if exists municipalidades_centro_check;
alter table public.municipalidades
  add constraint municipalidades_centro_check check (
    (lat is null) = (lng is null)
    and (lat is null or (lat between -90 and 90))
    and (lng is null or (lng between -180 and 180))
  );

-- 2) Crear municipalidad: ahora acepta el centro del mapa (opcional)
drop function if exists public.gestion_registrar_municipalidad(uuid, text, text, text, uuid, text);

create or replace function public.gestion_registrar_municipalidad(
  p_actor uuid, p_nombre text, p_comuna text, p_region text, p_encargado_id uuid, p_encargado_email text,
  p_lat double precision default null, p_lng double precision default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_muni uuid;
  v_clinica text;
  v_slug text;
begin
  if not public.gestion_es_superadmin(p_actor) then
    raise exception 'No autorizado';
  end if;
  if coalesce(trim(p_nombre), '') = '' or coalesce(trim(p_comuna), '') = '' then
    raise exception 'Nombre y comuna son obligatorios';
  end if;
  if (p_lat is null) <> (p_lng is null) then
    raise exception 'Indica latitud y longitud juntas, o ninguna';
  end if;
  if p_lat is not null and (p_lat not between -90 and 90 or p_lng not between -180 and 180) then
    raise exception 'Las coordenadas no son válidas';
  end if;

  insert into public.municipalidades (nombre, comuna, region, lat, lng)
  values (trim(p_nombre), trim(p_comuna), nullif(trim(coalesce(p_region, '')), ''), p_lat, p_lng)
  returning id into v_muni;

  v_slug := 'muni-' || regexp_replace(public.normalizar_texto(p_comuna), '[^a-z0-9]+', '-', 'g')
            || '-' || substr(md5(random()::text), 1, 4);

  insert into public.clinicas
    (nombre, telefono, direccion, slug, user_id, activa, plan, suscripcion_hasta, tipo, comuna, municipalidad_id)
  values
    ('Programa de Tenencia Responsable - ' || trim(p_comuna), '', trim(p_comuna), v_slug, p_encargado_id,
     true, 'clinica', now() + interval '365 days', 'municipal', trim(p_comuna), v_muni)
  returning id::text into v_clinica;

  insert into public.perfiles_usuario (user_id, activo, debe_cambiar_password, creado_por)
  values (p_encargado_id, true, true, p_actor)
  on conflict (user_id) do nothing;

  perform public.gestion_auditar(p_actor, 'crear_municipalidad', 'municipalidad', v_muni::text,
          jsonb_build_object('nombre', p_nombre, 'comuna', p_comuna, 'clinica_id', v_clinica,
                             'encargado_id', p_encargado_id, 'encargado_email', p_encargado_email));

  return jsonb_build_object('municipalidad_id', v_muni, 'clinica_id', v_clinica);
end;
$$;

revoke all on function public.gestion_registrar_municipalidad(uuid, text, text, text, uuid, text, double precision, double precision) from public, anon, authenticated;
grant execute on function public.gestion_registrar_municipalidad(uuid, text, text, text, uuid, text, double precision, double precision) to service_role;

-- 3) Crear una clínica o un veterinario independiente (solo superadmin).
--    Sigue las reglas del manual: plan, días de suscripción y stickers de regalo según el plan.
create or replace function public.gestion_registrar_clinica(
  p_actor uuid, p_nombre text, p_tipo text, p_telefono text, p_direccion text, p_comuna text,
  p_plan text, p_dias int, p_owner_id uuid, p_owner_email text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id text;
  v_slug text;
  v_max int;
  v_stickers int;
begin
  if not public.gestion_es_superadmin(p_actor) then
    raise exception 'No autorizado';
  end if;
  if p_tipo not in ('clinica', 'vet_independiente') then
    raise exception 'Tipo de organización no válido';
  end if;
  if p_plan not in ('trial', 'inicio', 'pro', 'clinica') then
    raise exception 'Plan no válido';
  end if;
  if p_dias is null or p_dias < 1 or p_dias > 400 then
    raise exception 'Los días de suscripción no son válidos';
  end if;
  if coalesce(trim(p_nombre), '') = '' then
    raise exception 'El nombre es obligatorio';
  end if;

  v_max := case p_plan when 'inicio' then 100 else null end;
  v_stickers := case p_plan when 'inicio' then 20 when 'pro' then 50 when 'clinica' then 100 else 0 end;
  v_slug := coalesce(nullif(regexp_replace(public.normalizar_texto(p_nombre), '[^a-z0-9]+', '-', 'g'), ''), 'clinica');
  v_slug := trim(both '-' from left(v_slug, 40)) || '-' || substr(md5(random()::text), 1, 4);

  insert into public.clinicas
    (nombre, telefono, direccion, slug, user_id, activa, plan, suscripcion_hasta, tipo, comuna)
  values
    (trim(p_nombre), coalesce(trim(p_telefono), ''), coalesce(trim(p_direccion), ''), v_slug, p_owner_id,
     true, p_plan, now() + make_interval(days => p_dias), p_tipo, nullif(trim(coalesce(p_comuna, '')), ''))
  returning id::text into v_id;

  if v_max is not null then
    update public.clinicas set max_mascotas = v_max where id::text = v_id;
  end if;

  if v_stickers > 0 then
    insert into public.stickers (codigo, clinica_id)
    select upper(substr(md5(random()::text || clock_timestamp()::text || g::text), 1, 10)), c.id
      from generate_series(1, v_stickers) g, public.clinicas c
     where c.id::text = v_id;
  end if;

  insert into public.perfiles_usuario (user_id, activo, debe_cambiar_password, creado_por)
  values (p_owner_id, true, true, p_actor)
  on conflict (user_id) do nothing;

  perform public.gestion_auditar(p_actor, 'crear_clinica', 'clinica', v_id,
          jsonb_build_object('nombre', p_nombre, 'tipo', p_tipo, 'plan', p_plan, 'dias', p_dias,
                             'stickers', v_stickers, 'owner_id', p_owner_id, 'email', p_owner_email));

  return jsonb_build_object('clinica_id', v_id, 'stickers', v_stickers, 'plan', p_plan);
end;
$$;

revoke all on function public.gestion_registrar_clinica(uuid, text, text, text, text, text, text, int, uuid, text) from public, anon, authenticated;
grant execute on function public.gestion_registrar_clinica(uuid, text, text, text, text, text, text, int, uuid, text) to service_role;

-- 4) Panel municipal: ahora entrega el centro del mapa
create or replace function public.panel_municipal()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_prog record;
  v_muni record;
  v_resultado jsonb;
begin
  if auth.uid() is null then
    raise exception 'No autorizado';
  end if;

  select c.id as clinica_id, c.municipalidad_id
    into v_prog
    from public.clinicas c
   where c.tipo = 'municipal'
     and public.es_miembro_clinica(c.id)
   limit 1;

  if not found or v_prog.municipalidad_id is null then
    raise exception 'Sin acceso al panel municipal';
  end if;

  select id, nombre, comuna, lat, lng, ver_mensaje_avisos, ver_telefono_avisos into v_muni
    from public.municipalidades
   where id = v_prog.municipalidad_id and activa;

  if not found then
    raise exception 'Municipalidad inactiva';
  end if;

  with ambito as (
    -- el programa municipal + las clínicas de la comuna que comparten alertas
    select c.id, c.nombre, c.telefono
      from public.clinicas c
     where c.id = v_prog.clinica_id
        or (c.tipo = 'clinica'
            and c.comparte_alertas_comuna
            and c.comuna is not null
            and public.normalizar_texto(c.comuna) = public.normalizar_texto(v_muni.comuna))
  ),
  programa_mascotas as (
    select m.id from public.mascotas m where m.clinica_id = v_prog.clinica_id
  )
  select jsonb_build_object(
    'municipalidad', jsonb_build_object('nombre', v_muni.nombre, 'comuna', v_muni.comuna),
    'centro', jsonb_build_object('lat', v_muni.lat, 'lng', v_muni.lng),
    'config', jsonb_build_object(
      'ver_mensaje_avisos', v_muni.ver_mensaje_avisos,
      'ver_telefono_avisos', v_muni.ver_telefono_avisos,
      'puede_configurar', public.es_admin_clinica(v_prog.clinica_id)
    ),
    'programa', jsonb_build_object(
      'mascotas', (select count(*) from programa_mascotas),
      'atenciones_total', (select count(*) from public.atenciones a where a.mascota_id in (select id from programa_mascotas)),
      'atenciones_30d', (select count(*) from public.atenciones a
                          where a.mascota_id in (select id from programa_mascotas)
                            and a.fecha >= current_date - 30),
      'stickers_total', (select count(*) from public.stickers s where s.clinica_id = v_prog.clinica_id),
      'stickers_activados', (select count(*) from public.stickers s where s.clinica_id = v_prog.clinica_id and s.activado is true),
      'atenciones_por_tipo', coalesce((
        select jsonb_agg(jsonb_build_object('tipo', t.tipo, 'total', t.total) order by t.total desc)
          from (select coalesce(a.tipo, 'Sin tipo') as tipo, count(*) as total
                  from public.atenciones a
                 where a.mascota_id in (select id from programa_mascotas)
                 group by 1) t
      ), '[]'::jsonb)
    ),
    'comuna', jsonb_build_object(
      'clinicas_que_comparten', (select count(*) from ambito where id <> v_prog.clinica_id),
      'perdidas_activas', (select count(*) from public.historial_perdidas h
                            where h.clinica_id in (select id from ambito) and h.hasta is null),
      'reencontradas_30d', (select count(*) from public.historial_perdidas h
                             where h.clinica_id in (select id from ambito) and h.hasta >= now() - interval '30 days'),
      'reencontradas_total', (select count(*) from public.historial_perdidas h
                               where h.clinica_id in (select id from ambito) and h.hasta is not null),
      'avisos_30d', (select count(*) from public.avisos_perdida a
                      join public.mascotas m on m.id = a.mascota_id
                     where m.clinica_id in (select id from ambito)
                       and a.descartado is not true
                       and a.fecha >= now() - interval '30 days')
    ),
    'perdidas_activas', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.desde desc)
        from (
          select m.nombre, m.especie, m.raza, m.emoji,
                 amb.nombre as clinica, amb.telefono as clinica_telefono,
                 h.desde,
                 ua.fecha as ultimo_aviso,
                 round(ua.latitud::numeric, 3) as ultima_latitud,
                 round(ua.longitud::numeric, 3) as ultima_longitud,
                 case when v_muni.ver_mensaje_avisos then ua.mensaje end as ultimo_mensaje,
                 case when v_muni.ver_telefono_avisos then ua.telefono_contacto end as ultimo_telefono_contacto
            from public.historial_perdidas h
            join public.mascotas m on m.id = h.mascota_id
            join ambito amb on amb.id = h.clinica_id
            left join lateral (
              select a.fecha, a.latitud, a.longitud, a.mensaje, a.telefono_contacto
                from public.avisos_perdida a
               where a.mascota_id = m.id
                 and a.estado <> 'resuelto'
                 and a.descartado is not true
               order by a.fecha desc
               limit 1
            ) ua on true
           where h.hasta is null
        ) x
    ), '[]'::jsonb),
    'avisos_recientes', coalesce((
      select jsonb_agg(to_jsonb(y) order by y.fecha desc)
        from (
          select m.nombre, m.emoji, amb.nombre as clinica, a.fecha,
                 round(a.latitud::numeric, 3) as latitud,
                 round(a.longitud::numeric, 3) as longitud,
                 case when v_muni.ver_mensaje_avisos then a.mensaje end as mensaje,
                 case when v_muni.ver_telefono_avisos then a.telefono_contacto end as telefono_contacto
            from public.avisos_perdida a
            join public.mascotas m on m.id = a.mascota_id
            join ambito amb on amb.id = m.clinica_id
           where a.fecha >= now() - interval '30 days'
             and a.estado <> 'resuelto'
             and a.descartado is not true
           order by a.fecha desc
           limit 30
        ) y
    ), '[]'::jsonb)
  ) into v_resultado;

  return v_resultado;
end;
$$;

revoke all on function public.panel_municipal() from public, anon;
grant execute on function public.panel_municipal() to authenticated;

-- Ejemplo: poner el centro del mapa de Curicó (plaza de armas, aproximado)
-- update public.municipalidades set lat = -34.9857, lng = -71.2394 where public.normalizar_texto(comuna) = 'curico';
