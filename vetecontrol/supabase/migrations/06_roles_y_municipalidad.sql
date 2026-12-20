-- ============================================================
-- PASO 6: equipos (varios usuarios por clínica), municipalidades y panel municipal
--
-- Qué hace:
--  * Permite varios usuarios por clínica o programa municipal (tabla miembros_clinica).
--  * Crea la tabla municipalidades y marca a una "clínica" como programa municipal.
--  * Lleva un historial de mascotas perdidas / encontradas (para las estadísticas).
--  * Crea panel_municipal(): lo único que la municipalidad puede ver de la comuna
--    son ALERTAS MÍNIMAS de mascotas perdidas (sin datos del dueño ni mensajes).
--  * Reemplaza las políticas RLS "user_id = auth.uid()" por "es miembro del equipo".
--
-- Es compatible hacia atrás: quien hoy es dueño de una clínica (clinicas.user_id)
-- sigue teniendo exactamente los mismos permisos.
-- Ejecutar DESPUÉS de los pasos 01 a 05.
-- ============================================================

-- 1) Municipalidades ------------------------------------------------------
create table if not exists public.municipalidades (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  comuna text not null,
  region text,
  activa boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.municipalidades enable row level security;  -- sin políticas: solo se usa desde funciones

-- 2) Columnas nuevas en clinicas -------------------------------------------
alter table public.clinicas
  add column if not exists tipo text not null default 'clinica',
  add column if not exists comuna text,
  add column if not exists municipalidad_id uuid references public.municipalidades(id) on delete set null,
  add column if not exists comparte_alertas_comuna boolean not null default true;

alter table public.clinicas drop constraint if exists clinicas_tipo_check;
alter table public.clinicas add constraint clinicas_tipo_check check (tipo in ('clinica', 'municipal'));

-- 3) Equipo de cada clínica / programa municipal ---------------------------
-- (el tipo de la columna clinica_id se toma de clinicas.id para no depender de si es uuid o número)
do $$
declare
  t_clinica text;
begin
  select format_type(a.atttypid, a.atttypmod) into t_clinica
  from pg_attribute a
  where a.attrelid = 'public.clinicas'::regclass and a.attname = 'id';

  execute format($f$
    create table if not exists public.miembros_clinica (
      clinica_id %s not null references public.clinicas(id) on delete cascade,
      user_id uuid not null references auth.users(id) on delete cascade,
      rol text not null default 'funcionario' check (rol in ('admin', 'funcionario')),
      created_at timestamptz not null default now(),
      primary key (clinica_id, user_id)
    )$f$, t_clinica);
end $$;

alter table public.miembros_clinica enable row level security;
drop policy if exists "ver mi membresia" on public.miembros_clinica;
create policy "ver mi membresia" on public.miembros_clinica
  for select to authenticated using (user_id = auth.uid());

-- 4) Funciones de permisos (sirven con ids uuid o numéricos) ----------------
create or replace function public.es_miembro_clinica(p_clinica_id anyelement)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and (
    exists (select 1 from public.clinicas c where c.id = p_clinica_id and c.user_id = auth.uid())
    or exists (select 1 from public.miembros_clinica mc where mc.clinica_id = p_clinica_id and mc.user_id = auth.uid())
  )
$$;

create or replace function public.es_admin_clinica(p_clinica_id anyelement)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and (
    exists (select 1 from public.clinicas c where c.id = p_clinica_id and c.user_id = auth.uid())
    or exists (select 1 from public.miembros_clinica mc
               where mc.clinica_id = p_clinica_id and mc.user_id = auth.uid() and mc.rol = 'admin')
  )
$$;

revoke all on function public.es_miembro_clinica(anyelement) from public, anon;
revoke all on function public.es_admin_clinica(anyelement) from public, anon;
grant execute on function public.es_miembro_clinica(anyelement) to authenticated;
grant execute on function public.es_admin_clinica(anyelement) to authenticated;

-- 5) Políticas RLS basadas en el equipo --------------------------------------
-- mascotas
drop policy if exists "vet puede escribir mascotas" on public.mascotas;
drop policy if exists "equipo escribe mascotas" on public.mascotas;
create policy "equipo escribe mascotas" on public.mascotas
  for all to authenticated
  using (public.es_miembro_clinica(clinica_id))
  with check (public.es_miembro_clinica(clinica_id));

-- atenciones
drop policy if exists "vet puede escribir atenciones" on public.atenciones;
drop policy if exists "equipo escribe atenciones" on public.atenciones;
create policy "equipo escribe atenciones" on public.atenciones
  for all to authenticated
  using (mascota_id in (select m.id from public.mascotas m where public.es_miembro_clinica(m.clinica_id)))
  with check (mascota_id in (select m.id from public.mascotas m where public.es_miembro_clinica(m.clinica_id)));

-- stickers
drop policy if exists "vet puede ver sus stickers" on public.stickers;
drop policy if exists "equipo gestiona stickers" on public.stickers;
create policy "equipo gestiona stickers" on public.stickers
  for all to authenticated
  using (public.es_miembro_clinica(clinica_id))
  with check (public.es_miembro_clinica(clinica_id));

-- avisos de mascotas perdidas
drop policy if exists "dueno puede ver sus avisos" on public.avisos_perdida;
drop policy if exists "equipo ve avisos" on public.avisos_perdida;
create policy "equipo ve avisos" on public.avisos_perdida
  for select to authenticated
  using (mascota_id in (select m.id from public.mascotas m where public.es_miembro_clinica(m.clinica_id)));

-- clinicas: todo el equipo la ve; solo el dueño o un admin la edita
drop policy if exists "vet ve su clinica" on public.clinicas;
drop policy if exists "vet edita su clinica" on public.clinicas;
drop policy if exists "equipo ve su clinica" on public.clinicas;
drop policy if exists "admin edita su clinica" on public.clinicas;
create policy "equipo ve su clinica" on public.clinicas
  for select to authenticated using (public.es_miembro_clinica(id));
create policy "admin edita su clinica" on public.clinicas
  for update to authenticated
  using (public.es_admin_clinica(id))
  with check (public.es_admin_clinica(id));

-- logos (el archivo se llama <id-de-la-clinica>.<extensión>)
drop policy if exists "vet sube su logo" on storage.objects;
drop policy if exists "vet actualiza su logo" on storage.objects;
drop policy if exists "admin sube logo" on storage.objects;
drop policy if exists "admin actualiza logo" on storage.objects;
create policy "admin sube logo" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'logos'
    and split_part(name, '.', 1) in (select c.id::text from public.clinicas c where public.es_admin_clinica(c.id))
  );
create policy "admin actualiza logo" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'logos'
    and split_part(name, '.', 1) in (select c.id::text from public.clinicas c where public.es_admin_clinica(c.id))
  );

-- 6) Funciones que antes miraban clinicas.user_id ------------------------------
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
    select 1 from public.mascotas m
    where m.id::text = p_mascota_id
      and public.es_miembro_clinica(m.clinica_id)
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
       select m.id from public.mascotas m
       where public.es_miembro_clinica(m.clinica_id)
     );
$$;

-- El equipo no puede cambiar plan, suscripción, tipo, comuna ni municipalidad de su clínica.
-- Desde el SQL Editor y las Edge Functions (auth.uid() es null) sí se puede.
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
     or new.tipo              is distinct from old.tipo
     or new.comuna            is distinct from old.comuna
     or new.municipalidad_id  is distinct from old.municipalidad_id
  ) then
    raise exception 'No puedes modificar el plan, la suscripción ni los datos de la municipalidad de la clínica';
  end if;
  return new;
end;
$$;

-- 7) Historial de mascotas perdidas / encontradas (para las estadísticas) -----
do $$
declare
  t_mascota text;
  t_clinica text;
begin
  select format_type(a.atttypid, a.atttypmod) into t_mascota
  from pg_attribute a where a.attrelid = 'public.mascotas'::regclass and a.attname = 'id';
  select format_type(a.atttypid, a.atttypmod) into t_clinica
  from pg_attribute a where a.attrelid = 'public.clinicas'::regclass and a.attname = 'id';

  execute format($f$
    create table if not exists public.historial_perdidas (
      id uuid primary key default gen_random_uuid(),
      mascota_id %s not null references public.mascotas(id) on delete cascade,
      clinica_id %s references public.clinicas(id) on delete cascade,
      desde timestamptz not null default now(),
      hasta timestamptz
    )$f$, t_mascota, t_clinica);
end $$;
alter table public.historial_perdidas enable row level security;  -- sin políticas: solo funciones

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
  end if;
  return new;
end;
$$;

drop trigger if exists trg_historial_perdidas on public.mascotas;
create trigger trg_historial_perdidas
  after update of modo_perdido on public.mascotas
  for each row
  when (old.modo_perdido is distinct from new.modo_perdido)
  execute function public.registrar_historial_perdidas();

-- Las que ya están perdidas hoy quedan registradas
insert into public.historial_perdidas (mascota_id, clinica_id)
select m.id, m.clinica_id
from public.mascotas m
where m.modo_perdido is true
  and not exists (select 1 from public.historial_perdidas h where h.mascota_id = m.id and h.hasta is null);

-- 8) Panel municipal ----------------------------------------------------------
-- Solo para miembros de una clínica de tipo 'municipal'. Muestra:
--   * su propio programa (mascotas, atenciones y stickers que ella registra), y
--   * ALERTAS MÍNIMAS de la comuna: mascotas perdidas / encontradas de clínicas de la comuna
--     que comparten alertas. Nunca incluye datos del dueño ni mensajes de quien encontró;
--     las coordenadas se redondean a ~100 m.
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
            and lower(c.comuna) = lower(v_muni.comuna))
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
