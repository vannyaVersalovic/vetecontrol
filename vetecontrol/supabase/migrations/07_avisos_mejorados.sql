-- ============================================================
-- PASO 7 (Fase 1): avisos mejorados
--   * Estados del aviso: nuevo -> avisado -> resuelto, y "descartado".
--   * Teléfono de contacto opcional de quien encontró la mascota.
--   * Al marcar la mascota como encontrada (con PIN o desde la clínica),
--     sus avisos pasan solos a "resuelto".
--   * El panel municipal ya no muestra avisos resueltos ni descartados.
-- Se puede ejecutar más de una vez sin problema. Ejecutar DESPUÉS de 06 y 06c.
-- ============================================================

-- 1) Cada aviso necesita un identificador propio (si la tabla ya tiene id, no se toca)
alter table public.avisos_perdida add column if not exists id uuid default gen_random_uuid();
create unique index if not exists avisos_perdida_id_uq on public.avisos_perdida (id);

-- 2) Columnas nuevas
alter table public.avisos_perdida
  add column if not exists estado text not null default 'nuevo',
  add column if not exists avisado_en timestamptz,
  add column if not exists avisado_por uuid references auth.users(id) on delete set null,
  add column if not exists telefono_contacto text,
  add column if not exists descartado boolean not null default false;

alter table public.avisos_perdida drop constraint if exists avisos_perdida_estado_check;
alter table public.avisos_perdida
  add constraint avisos_perdida_estado_check check (estado in ('nuevo', 'avisado', 'resuelto'));

-- 3) Limpieza inicial: los avisos de mascotas que ya no están perdidas quedan resueltos
update public.avisos_perdida
   set estado = 'resuelto'
 where estado = 'nuevo'
   and mascota_id in (select m.id from public.mascotas m where m.modo_perdido is not true);

-- 4) Acciones de la bandeja (solo el equipo de la clínica dueña de la mascota)
create or replace function public.marcar_aviso_avisado(p_aviso_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'No autorizado';
  end if;
  update public.avisos_perdida a
     set estado = 'avisado', avisado_en = now(), avisado_por = auth.uid()
   where a.id::text = p_aviso_id
     and a.estado = 'nuevo'
     and a.mascota_id in (select m.id from public.mascotas m where public.es_miembro_clinica(m.clinica_id));
end;
$$;

create or replace function public.descartar_aviso(p_aviso_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'No autorizado';
  end if;
  update public.avisos_perdida a
     set descartado = true
   where a.id::text = p_aviso_id
     and a.mascota_id in (select m.id from public.mascotas m where public.es_miembro_clinica(m.clinica_id));
end;
$$;

-- Cierra (pasa a "resuelto") los avisos activos de más de p_dias días
create or replace function public.cerrar_avisos_antiguos(p_dias int default 7)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_filas int;
begin
  if auth.uid() is null then
    raise exception 'No autorizado';
  end if;
  if p_dias is null or p_dias < 1 or p_dias > 365 then
    raise exception 'Cantidad de días no válida';
  end if;
  update public.avisos_perdida a
     set estado = 'resuelto'
   where a.estado in ('nuevo', 'avisado')
     and a.fecha < now() - make_interval(days => p_dias)
     and a.mascota_id in (select m.id from public.mascotas m where public.es_miembro_clinica(m.clinica_id));
  get diagnostics v_filas = row_count;
  return v_filas;
end;
$$;

revoke all on function public.marcar_aviso_avisado(text) from public, anon;
revoke all on function public.descartar_aviso(text) from public, anon;
revoke all on function public.cerrar_avisos_antiguos(int) from public, anon;
grant execute on function public.marcar_aviso_avisado(text) to authenticated;
grant execute on function public.descartar_aviso(text) to authenticated;
grant execute on function public.cerrar_avisos_antiguos(int) to authenticated;

-- 5) Al marcar la mascota como encontrada (PIN o clínica) sus avisos pasan a "resuelto"
create or replace function public.registrar_historial_perdidas()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.modo_perdido is true and coalesce(old.modo_perdido, false) = false then
    insert into public.historial_perdidas (mascota_id, clinica_id) values (new.id, new.clinica_id);
  elsif coalesce(new.modo_perdido, false) = false and old.modo_perdido is true then
    update public.historial_perdidas set hasta = now()
     where mascota_id = new.id and hasta is null;
    update public.avisos_perdida set estado = 'resuelto'
     where mascota_id = new.id and estado <> 'resuelto';
  end if;
  return new;
end;
$$;

-- 6) Panel municipal: sin avisos resueltos ni descartados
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

  select id, nombre, comuna into v_muni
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
                 round(ua.longitud::numeric, 3) as ultima_longitud
            from public.historial_perdidas h
            join public.mascotas m on m.id = h.mascota_id
            join ambito amb on amb.id = h.clinica_id
            left join lateral (
              select a.fecha, a.latitud, a.longitud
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
                 round(a.longitud::numeric, 3) as longitud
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
