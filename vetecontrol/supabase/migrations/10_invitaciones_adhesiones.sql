-- ============================================================
-- PASO 10 (Fase 3): invitaciones y adhesión de clínicas a una municipalidad
--
--  * El encargado/a invita a una clínica por correo: la app le muestra un ENLACE (sin envío de correo)
--    que vence a las 12 horas. De cada enlace solo se guarda su "hash", nunca el enlace.
--  * La clínica abre el enlace, ve quién la invita y qué se comparte, y acepta de forma explícita.
--  * Al aceptar queda una adhesión con fecha y usuario. La clínica puede salir cuando quiera:
--    la municipalidad deja de verla de inmediato.
--  * Tras salir, los datos de la adhesión se conservan 30 días para el superadmin y luego se borran solos.
--    El panel conserva solo totales (sin nombres ni ubicaciones).
--  * El panel municipal pasa a mostrar SOLO clínicas adheridas (reemplaza la regla "misma comuna").
-- Se puede ejecutar más de una vez. Ejecutar DESPUÉS de 09.
-- ============================================================

-- 1) Tablas -------------------------------------------------------------------
create table if not exists public.invitaciones (
  id uuid primary key default gen_random_uuid(),
  municipalidad_id uuid not null references public.municipalidades(id) on delete cascade,
  email text not null,
  token_hash text not null unique,
  estado text not null default 'pendiente'
    check (estado in ('pendiente', 'aceptada', 'rechazada', 'cancelada', 'vencida')),
  creada_por uuid references auth.users(id) on delete set null,
  creada_en timestamptz not null default now(),
  expira_en timestamptz not null default now() + interval '12 hours',
  respondida_en timestamptz,
  respondida_por uuid references auth.users(id) on delete set null
);
create index if not exists invitaciones_muni_idx on public.invitaciones (municipalidad_id, creada_en desc);
alter table public.invitaciones enable row level security;   -- sin políticas: solo mediante funciones

do $$
declare
  t_clinica text;
begin
  select format_type(a.atttypid, a.atttypmod) into t_clinica
  from pg_attribute a where a.attrelid = 'public.clinicas'::regclass and a.attname = 'id';

  execute format($f$
    create table if not exists public.adhesiones (
      id uuid primary key default gen_random_uuid(),
      clinica_id %s not null references public.clinicas(id) on delete cascade,
      municipalidad_id uuid not null references public.municipalidades(id) on delete cascade,
      invitacion_id uuid references public.invitaciones(id) on delete set null,
      consentida_en timestamptz not null default now(),
      consentida_por uuid references auth.users(id) on delete set null,
      revocada_en timestamptz,
      revocada_por uuid references auth.users(id) on delete set null,
      purgar_en timestamptz
    )$f$, t_clinica);
end $$;
create unique index if not exists adhesiones_vigente_uq on public.adhesiones (clinica_id, municipalidad_id) where revocada_en is null;
create index if not exists adhesiones_purgar_idx on public.adhesiones (purgar_en) where purgar_en is not null;
alter table public.adhesiones enable row level security;     -- sin políticas: solo mediante funciones

-- Totales históricos de las clínicas que ya salieron (solo números, sin nombres ni ubicaciones)
create table if not exists public.historico_municipal (
  municipalidad_id uuid primary key references public.municipalidades(id) on delete cascade,
  perdidas int not null default 0,
  reencontradas int not null default 0,
  avisos int not null default 0,
  actualizado_en timestamptz not null default now()
);
alter table public.historico_municipal enable row level security;

-- 2) Utilidad: hash del enlace -----------------------------------------------------
create or replace function public.invitacion_hash(p_token text)
returns text
language sql
immutable
set search_path = public, extensions
as $$
  select encode(digest(coalesce(p_token, ''), 'sha256'), 'hex')
$$;

-- 3) Encargado/a: crear, reenviar, cancelar y listar invitaciones ---------------------
-- Municipalidad del encargado/a que llama (solo administradores del programa municipal)
create or replace function public.invitacion_municipalidad_del_actor()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select c.municipalidad_id
    from public.clinicas c
   where c.tipo = 'municipal' and c.municipalidad_id is not null and public.es_admin_clinica(c.id)
   limit 1
$$;

create or replace function public.invitacion_crear(p_email text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_muni uuid;
  v_email text;
  v_token text;
  v_id uuid;
  v_exp timestamptz;
begin
  v_muni := public.invitacion_municipalidad_del_actor();
  if v_muni is null then
    raise exception 'No autorizado';
  end if;

  v_email := lower(trim(coalesce(p_email, '')));
  if length(v_email) > 254 or v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
    raise exception 'El correo no es válido';
  end if;

  if exists (select 1 from public.invitaciones i
              where i.municipalidad_id = v_muni and i.email = v_email
                and i.estado = 'pendiente' and i.expira_en > now()) then
    raise exception 'Ya hay una invitación pendiente para ese correo. Usa "Reenviar" para obtener un enlace nuevo.';
  end if;

  if exists (select 1
               from public.adhesiones a
               join public.clinicas c on c.id = a.clinica_id
               join auth.users u on u.id = c.user_id
              where a.municipalidad_id = v_muni and a.revocada_en is null and lower(u.email) = v_email) then
    raise exception 'Esa clínica ya participa en tu programa.';
  end if;

  if (select count(*) from public.invitaciones i
       where i.municipalidad_id = v_muni and i.estado = 'pendiente' and i.expira_en > now()) >= 100 then
    raise exception 'Hay demasiadas invitaciones pendientes. Cancela algunas primero.';
  end if;

  v_token := encode(gen_random_bytes(32), 'hex');
  insert into public.invitaciones (municipalidad_id, email, token_hash, creada_por)
  values (v_muni, v_email, public.invitacion_hash(v_token), auth.uid())
  returning id, expira_en into v_id, v_exp;

  perform public.gestion_auditar(auth.uid(), 'crear_invitacion', 'invitacion', v_id::text,
          jsonb_build_object('email', v_email, 'municipalidad_id', v_muni));

  return jsonb_build_object('id', v_id, 'token', v_token, 'email', v_email, 'expira_en', v_exp);
end;
$$;

-- "Reenviar": genera un enlace nuevo (el anterior deja de funcionar) con otras 12 horas
create or replace function public.invitacion_reenviar(p_id text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_muni uuid;
  v_inv record;
  v_token text;
  v_exp timestamptz;
begin
  v_muni := public.invitacion_municipalidad_del_actor();
  if v_muni is null then
    raise exception 'No autorizado';
  end if;

  select i.id, i.email, i.estado into v_inv
    from public.invitaciones i
   where i.id::text = p_id and i.municipalidad_id = v_muni
   for update;
  if not found then
    raise exception 'Invitación no encontrada';
  end if;
  if v_inv.estado = 'aceptada' then
    raise exception 'Esa invitación ya fue aceptada';
  end if;

  v_token := encode(gen_random_bytes(32), 'hex');
  update public.invitaciones
     set token_hash = public.invitacion_hash(v_token),
         estado = 'pendiente',
         expira_en = now() + interval '12 hours',
         respondida_en = null,
         respondida_por = null
   where id = v_inv.id
  returning expira_en into v_exp;

  perform public.gestion_auditar(auth.uid(), 'reenviar_invitacion', 'invitacion', v_inv.id::text,
          jsonb_build_object('email', v_inv.email));

  return jsonb_build_object('id', v_inv.id, 'token', v_token, 'email', v_inv.email, 'expira_en', v_exp);
end;
$$;

create or replace function public.invitacion_cancelar(p_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_muni uuid;
  v_inv record;
begin
  v_muni := public.invitacion_municipalidad_del_actor();
  if v_muni is null then
    raise exception 'No autorizado';
  end if;

  update public.invitaciones i
     set estado = 'cancelada', respondida_en = now(), respondida_por = auth.uid()
   where i.id::text = p_id and i.municipalidad_id = v_muni and i.estado = 'pendiente'
  returning i.id, i.email into v_inv;
  if not found then
    raise exception 'Solo se pueden cancelar invitaciones pendientes';
  end if;

  perform public.gestion_auditar(auth.uid(), 'cancelar_invitacion', 'invitacion', v_inv.id::text,
          jsonb_build_object('email', v_inv.email));
end;
$$;

create or replace function public.invitaciones_listar()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_muni uuid;
begin
  v_muni := public.invitacion_municipalidad_del_actor();
  if v_muni is null then
    raise exception 'No autorizado';
  end if;

  return jsonb_build_object(
    'invitaciones', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.creada_en desc)
        from (
          select i.id::text as id, i.email, i.creada_en, i.expira_en, i.respondida_en,
                 case when i.estado = 'pendiente' and i.expira_en <= now() then 'vencida' else i.estado end as estado
            from public.invitaciones i
           where i.municipalidad_id = v_muni
           order by i.creada_en desc
           limit 50
        ) x
    ), '[]'::jsonb),
    'adheridas', coalesce((
      select jsonb_agg(to_jsonb(y) order by y.consentida_en desc)
        from (
          select c.nombre as clinica, c.tipo, a.consentida_en
            from public.adhesiones a
            join public.clinicas c on c.id = a.clinica_id
           where a.municipalidad_id = v_muni and a.revocada_en is null
        ) y
    ), '[]'::jsonb)
  );
end;
$$;

-- 4) La clínica: ver el enlace, aceptar o rechazar, ver sus programas y salir ------------
-- Cualquiera con el enlace puede ver quién invita (no se muestra nada sensible)
create or replace function public.invitacion_ver(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, extensions
as $$
declare
  v_inv record;
  v_estado text;
begin
  select i.estado, i.expira_en, i.email, mu.nombre, mu.comuna
    into v_inv
    from public.invitaciones i
    join public.municipalidades mu on mu.id = i.municipalidad_id
   where i.token_hash = public.invitacion_hash(p_token);
  if not found then
    return jsonb_build_object('estado', 'no_existe');
  end if;

  v_estado := case
    when v_inv.estado = 'pendiente' and v_inv.expira_en > now() then 'valida'
    when v_inv.estado = 'pendiente' then 'vencida'
    when v_inv.estado in ('aceptada', 'rechazada') then 'usada'
    else v_inv.estado
  end;

  return jsonb_build_object(
    'estado', v_estado,
    'municipalidad', v_inv.nombre,
    'comuna', v_inv.comuna,
    'expira_en', v_inv.expira_en,
    -- correo enmascarado (a***@dominio.cl) para que la persona sepa con qué cuenta entrar
    'email', regexp_replace(v_inv.email, '^(.).*(@.*)$', '\1***\2')
  );
end;
$$;

create or replace function public.invitacion_aceptar(p_token text, p_clinica_id text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_inv record;
  v_clinica record;
  v_email text;
  v_adh uuid;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión para aceptar';
  end if;
  if not public.puede_operar() then
    raise exception 'Primero debes crear tu contraseña definitiva';
  end if;

  select i.id, i.municipalidad_id, i.email, i.estado, i.expira_en, mu.nombre as municipalidad
    into v_inv
    from public.invitaciones i
    join public.municipalidades mu on mu.id = i.municipalidad_id
   where i.token_hash = public.invitacion_hash(p_token)
   for update of i;
  if not found then
    raise exception 'La invitación no es válida';
  end if;
  if v_inv.estado <> 'pendiente' then
    raise exception 'Esta invitación ya fue usada o cancelada';
  end if;
  if v_inv.expira_en <= now() then
    raise exception 'Esta invitación venció. Pide una nueva al encargado/a de la municipalidad.';
  end if;

  select c.id, c.nombre into v_clinica
    from public.clinicas c
   where c.id::text = p_clinica_id
     and c.tipo in ('clinica', 'vet_independiente')
     and public.es_admin_clinica(c.id);
  if not found then
    raise exception 'Solo el administrador/a de la clínica puede aceptar';
  end if;

  select lower(u.email) into v_email from auth.users u where u.id = auth.uid();
  if v_email is distinct from v_inv.email then
    raise exception 'Esta invitación fue enviada a otro correo. Entra con la cuenta de ese correo.';
  end if;

  if exists (select 1 from public.adhesiones a
              where a.clinica_id = v_clinica.id and a.municipalidad_id = v_inv.municipalidad_id and a.revocada_en is null) then
    raise exception 'Tu clínica ya participa en este programa';
  end if;

  insert into public.adhesiones (clinica_id, municipalidad_id, invitacion_id, consentida_por)
  values (v_clinica.id, v_inv.municipalidad_id, v_inv.id, auth.uid())
  returning id into v_adh;

  update public.invitaciones
     set estado = 'aceptada', respondida_en = now(), respondida_por = auth.uid()
   where id = v_inv.id;

  perform public.gestion_auditar(auth.uid(), 'aceptar_invitacion', 'adhesion', v_adh::text,
          jsonb_build_object('clinica_id', p_clinica_id, 'municipalidad_id', v_inv.municipalidad_id));

  return jsonb_build_object('ok', true, 'municipalidad', v_inv.municipalidad, 'clinica', v_clinica.nombre);
end;
$$;

create or replace function public.invitacion_rechazar(p_token text)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_id uuid;
begin
  update public.invitaciones
     set estado = 'rechazada', respondida_en = now(), respondida_por = auth.uid()
   where token_hash = public.invitacion_hash(p_token) and estado = 'pendiente' and expira_en > now()
  returning id into v_id;
  if found then
    perform public.gestion_auditar(auth.uid(), 'rechazar_invitacion', 'invitacion', v_id::text, null);
  end if;
end;
$$;

-- Programas municipales en los que participan las clínicas que administro
create or replace function public.mis_adhesiones()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'No autorizado';
  end if;
  return coalesce((
    select jsonb_agg(to_jsonb(x) order by x.consentida_en desc)
      from (
        select c.id::text as clinica_id, c.nombre as clinica, mu.id as municipalidad_id,
               mu.nombre as municipalidad, a.consentida_en
          from public.adhesiones a
          join public.clinicas c on c.id = a.clinica_id
          join public.municipalidades mu on mu.id = a.municipalidad_id
         where a.revocada_en is null and public.es_admin_clinica(c.id)
      ) x
  ), '[]'::jsonb);
end;
$$;

-- Salir del programa: efecto inmediato; los datos de la adhesión se borran a los 30 días
create or replace function public.adhesion_salir(p_clinica_id text, p_municipalidad_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_adh record;
  v_perdidas int;
  v_reencontradas int;
  v_avisos int;
begin
  if auth.uid() is null or not public.puede_operar() then
    raise exception 'No autorizado';
  end if;

  select a.id, a.consentida_en into v_adh
    from public.adhesiones a
    join public.clinicas c on c.id = a.clinica_id
   where c.id::text = p_clinica_id and a.municipalidad_id = p_municipalidad_id
     and a.revocada_en is null and public.es_admin_clinica(c.id)
   for update of a;
  if not found then
    raise exception 'No se encontró esa participación';
  end if;

  -- Se guardan solo totales de lo ocurrido mientras participó
  select count(*), count(*) filter (where h.hasta is not null)
    into v_perdidas, v_reencontradas
    from public.historial_perdidas h
   where h.clinica_id::text = p_clinica_id and h.desde >= v_adh.consentida_en;

  select count(*) into v_avisos
    from public.avisos_perdida av
    join public.mascotas m on m.id = av.mascota_id
   where m.clinica_id::text = p_clinica_id and av.fecha >= v_adh.consentida_en and av.descartado is not true;

  insert into public.historico_municipal (municipalidad_id, perdidas, reencontradas, avisos)
  values (p_municipalidad_id, v_perdidas, v_reencontradas, v_avisos)
  on conflict (municipalidad_id) do update
    set perdidas = historico_municipal.perdidas + excluded.perdidas,
        reencontradas = historico_municipal.reencontradas + excluded.reencontradas,
        avisos = historico_municipal.avisos + excluded.avisos,
        actualizado_en = now();

  update public.adhesiones
     set revocada_en = now(), revocada_por = auth.uid(), purgar_en = now() + interval '30 days'
   where id = v_adh.id;

  perform public.gestion_auditar(auth.uid(), 'revocar_adhesion', 'adhesion', v_adh.id::text,
          jsonb_build_object('clinica_id', p_clinica_id, 'municipalidad_id', p_municipalidad_id));
end;
$$;

-- 5) Superadmin: ver adhesiones (vigentes y las que salieron hace menos de 30 días) -----------
create or replace function public.plataforma_adhesiones()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.es_superadmin() then
    raise exception 'No autorizado';
  end if;
  return coalesce((
    select jsonb_agg(to_jsonb(x) order by x.consentida_en desc)
      from (
        select c.nombre as clinica, mu.nombre as municipalidad, a.consentida_en,
               (select u.email from auth.users u where u.id = a.consentida_por) as consentida_por_email,
               a.revocada_en, a.purgar_en
          from public.adhesiones a
          join public.clinicas c on c.id = a.clinica_id
          join public.municipalidades mu on mu.id = a.municipalidad_id
      ) x
  ), '[]'::jsonb);
end;
$$;

-- 6) Borrado automático a los 30 días -------------------------------------------------
create or replace function public.purgar_adhesiones()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_filas int;
begin
  delete from public.adhesiones where revocada_en is not null and purgar_en <= now();
  get diagnostics v_filas = row_count;
  return v_filas;
end;
$$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('purgar-adhesiones', '30 3 * * *', 'select public.purgar_adhesiones()');
  else
    raise notice 'pg_cron no está activado: activa la extensión (Database > Extensions) y vuelve a ejecutar este archivo para programar el borrado automático.';
  end if;
exception when others then
  raise notice 'No se pudo programar el borrado automático (%). Revisa pg_cron.', sqlerrm;
end $$;

-- 7) Permisos ------------------------------------------------------------------------
revoke all on function public.invitacion_hash(text) from public, anon, authenticated;
revoke all on function public.invitacion_municipalidad_del_actor() from public, anon;
revoke all on function public.invitacion_crear(text) from public, anon;
revoke all on function public.invitacion_reenviar(text) from public, anon;
revoke all on function public.invitacion_cancelar(text) from public, anon;
revoke all on function public.invitaciones_listar() from public, anon;
revoke all on function public.invitacion_aceptar(text, text) from public, anon;
revoke all on function public.mis_adhesiones() from public, anon;
revoke all on function public.adhesion_salir(text, uuid) from public, anon;
revoke all on function public.plataforma_adhesiones() from public, anon;
revoke all on function public.purgar_adhesiones() from public, anon, authenticated;
grant execute on function public.invitacion_municipalidad_del_actor() to authenticated;
grant execute on function public.invitacion_crear(text) to authenticated;
grant execute on function public.invitacion_reenviar(text) to authenticated;
grant execute on function public.invitacion_cancelar(text) to authenticated;
grant execute on function public.invitaciones_listar() to authenticated;
grant execute on function public.invitacion_aceptar(text, text) to authenticated;
grant execute on function public.mis_adhesiones() to authenticated;
grant execute on function public.adhesion_salir(text, uuid) to authenticated;
grant execute on function public.plataforma_adhesiones() to authenticated;
grant execute on function public.purgar_adhesiones() to service_role;
grant execute on function public.invitacion_ver(text) to anon, authenticated;
grant execute on function public.invitacion_rechazar(text) to anon, authenticated;

-- 8) Panel municipal: ahora solo muestra las clínicas ADHERIDAS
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
    -- el programa municipal + SOLO las clínicas que aceptaron la invitación y siguen adheridas.
    -- "desde" = desde cuándo se puede contar su actividad (la fecha en que consintieron).
    select c.id, c.nombre, c.telefono, '-infinity'::timestamptz as desde
      from public.clinicas c
     where c.id = v_prog.clinica_id
    union all
    select c.id, c.nombre, c.telefono, ad.consentida_en
      from public.adhesiones ad
      join public.clinicas c on c.id = ad.clinica_id
     where ad.municipalidad_id = v_muni.id
       and ad.revocada_en is null
       and c.tipo in ('clinica', 'vet_independiente')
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
                            join ambito amb on amb.id = h.clinica_id
                           where h.hasta is null),
      'reencontradas_30d', (select count(*) from public.historial_perdidas h
                             join ambito amb on amb.id = h.clinica_id
                            where h.hasta >= now() - interval '30 days' and h.desde >= amb.desde),
      -- total = lo de las clínicas adheridas hoy + los totales (sin nombres ni ubicaciones) de las que ya salieron
      'reencontradas_total', (select count(*) from public.historial_perdidas h
                               join ambito amb on amb.id = h.clinica_id
                              where h.hasta is not null and h.desde >= amb.desde)
                             + coalesce((select hm.reencontradas from public.historico_municipal hm
                                          where hm.municipalidad_id = v_muni.id), 0),
      'avisos_30d', (select count(*) from public.avisos_perdida a
                      join public.mascotas m on m.id = a.mascota_id
                      join ambito amb on amb.id = m.clinica_id
                     where a.descartado is not true
                       and a.fecha >= amb.desde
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
                 and a.fecha >= amb.desde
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
             and a.fecha >= amb.desde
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
