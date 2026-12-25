-- ============================================================
-- PASO 8 (Fase 2): roles, superadmin, creación de usuarios y opciones de privacidad
--
-- Qué hace (adaptado a lo que ya existe: no se duplican tablas):
--  * superadmins, perfiles_usuario (activo / debe cambiar contraseña) y auditoria, con RLS.
--  * Una cuenta desactivada, o con contraseña provisoria sin cambiar, NO puede leer ni
--    escribir datos (se valida en la base de datos, no solo en la pantalla).
--  * Funciones gestion_*: solo las puede llamar el servidor (service_role) desde las Edge Functions
--    admin-usuarios y cambiar-password-inicial. Ahí vive la lógica de quién puede qué.
--  * Vista del superadmin: plataforma_listar / plataforma_usuarios / plataforma_auditoria.
--  * Opciones por municipalidad: ver el mensaje y/o el teléfono de quien encontró la mascota
--    (apagadas por defecto), y la función para cambiarlas (solo el encargado/a).
-- Se puede ejecutar más de una vez. Ejecutar DESPUÉS de 07.
-- ============================================================

-- 1) Tablas -------------------------------------------------------------------
create table if not exists public.superadmins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  creado_en timestamptz not null default now()
);
alter table public.superadmins enable row level security;
drop policy if exists "ver mi fila superadmin" on public.superadmins;
create policy "ver mi fila superadmin" on public.superadmins
  for select to authenticated using (user_id = auth.uid());

create table if not exists public.perfiles_usuario (
  user_id uuid primary key references auth.users(id) on delete cascade,
  activo boolean not null default true,
  debe_cambiar_password boolean not null default false,
  creado_por uuid references auth.users(id) on delete set null,
  creado_en timestamptz not null default now()
);
alter table public.perfiles_usuario enable row level security;
drop policy if exists "ver mi perfil" on public.perfiles_usuario;
create policy "ver mi perfil" on public.perfiles_usuario
  for select to authenticated using (user_id = auth.uid());

create table if not exists public.auditoria (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id) on delete set null,
  accion text not null,
  entidad text,
  entidad_id text,
  detalle jsonb,
  creado_en timestamptz not null default now()
);
alter table public.auditoria enable row level security;   -- sin políticas: solo se lee con plataforma_auditoria()
create index if not exists auditoria_creado_idx on public.auditoria (creado_en desc);

-- 2) Tipo de organización y opciones de privacidad de la municipalidad -------------
alter table public.clinicas drop constraint if exists clinicas_tipo_check;
alter table public.clinicas
  add constraint clinicas_tipo_check check (tipo in ('clinica', 'vet_independiente', 'municipal'));

alter table public.municipalidades
  add column if not exists ver_mensaje_avisos boolean not null default false,
  add column if not exists ver_telefono_avisos boolean not null default false;

-- 3) Cuentas actuales: cada dueño de clínica queda con su perfil (activo, sin cambio obligatorio)
insert into public.perfiles_usuario (user_id)
select u.id from auth.users u
where u.id in (select c.user_id from public.clinicas c where c.user_id is not null
               union select mc.user_id from public.miembros_clinica mc)
on conflict (user_id) do nothing;

-- 3b) Utilidad usada por el panel municipal y la creación de municipalidades
--     (minúsculas, sin tildes ni espacios sobrantes; no necesita extensiones)
create or replace function public.normalizar_texto(t text)
returns text
language sql
immutable
as $$
  select translate(lower(trim(coalesce(t, ''))), 'áéíóúüñ', 'aeiouun')
$$;
grant execute on function public.normalizar_texto(text) to anon, authenticated, service_role;

-- 4) Permisos: una cuenta desactivada o con contraseña provisoria no opera -----------
create or replace function public.puede_operar()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null
     and coalesce((select p.activo and not p.debe_cambiar_password
                     from public.perfiles_usuario p where p.user_id = auth.uid()), true)
$$;

create or replace function public.es_miembro_clinica(p_clinica_id anyelement)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.puede_operar() and (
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
  select public.puede_operar() and (
    exists (select 1 from public.clinicas c where c.id = p_clinica_id and c.user_id = auth.uid())
    or exists (select 1 from public.miembros_clinica mc
               where mc.clinica_id = p_clinica_id and mc.user_id = auth.uid() and mc.rol = 'admin')
  )
$$;

create or replace function public.es_superadmin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null
     and exists (select 1 from public.superadmins s where s.user_id = auth.uid())
     and coalesce((select p.activo from public.perfiles_usuario p where p.user_id = auth.uid()), true)
$$;

-- 5) Funciones para la pantalla (usuarios con sesión) ------------------------------
-- Contexto del usuario: lo usa la app para decidir qué pantalla mostrar
create or replace function public.mi_contexto()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_perfil record;
begin
  if auth.uid() is null then
    raise exception 'No autorizado';
  end if;
  select activo, debe_cambiar_password into v_perfil
    from public.perfiles_usuario where user_id = auth.uid();
  return jsonb_build_object(
    'es_superadmin', public.es_superadmin(),
    'activo', coalesce(v_perfil.activo, true),
    'debe_cambiar_password', coalesce(v_perfil.debe_cambiar_password, false),
    'email', (select u.email from auth.users u where u.id = auth.uid())
  );
end;
$$;

-- Organizaciones (solo superadmin)
create or replace function public.plataforma_listar()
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
  return jsonb_build_object('organizaciones', coalesce((
    select jsonb_agg(to_jsonb(x) order by x.tipo desc, x.nombre)
      from (
        select c.id::text as id, c.nombre, c.tipo, c.comuna, c.activa, c.plan, c.suscripcion_hasta,
               mu.nombre as municipalidad,
               (select u.email from auth.users u where u.id = c.user_id) as encargado_email,
               1 + (select count(*) from public.miembros_clinica mc
                     where mc.clinica_id = c.id and mc.user_id <> c.user_id) as usuarios,
               (select count(*) from public.mascotas m where m.clinica_id = c.id) as mascotas
          from public.clinicas c
          left join public.municipalidades mu on mu.id = c.municipalidad_id
      ) x
  ), '[]'::jsonb));
end;
$$;

-- Usuarios de una organización (solo superadmin)
create or replace function public.plataforma_usuarios(p_clinica_id text)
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
    select jsonb_agg(to_jsonb(x) order by x.es_propietario desc, x.email)
      from (
        select u.id as user_id, u.email, true as es_propietario, 'admin'::text as rol,
               coalesce(p.activo, true) as activo,
               coalesce(p.debe_cambiar_password, false) as debe_cambiar_password,
               u.last_sign_in_at as ultimo_ingreso
          from public.clinicas c
          join auth.users u on u.id = c.user_id
          left join public.perfiles_usuario p on p.user_id = u.id
         where c.id::text = p_clinica_id
        union all
        select u.id, u.email, false, mc.rol,
               coalesce(p.activo, true), coalesce(p.debe_cambiar_password, false), u.last_sign_in_at
          from public.miembros_clinica mc
          join public.clinicas c on c.id = mc.clinica_id
          join auth.users u on u.id = mc.user_id
          left join public.perfiles_usuario p on p.user_id = u.id
         where c.id::text = p_clinica_id and mc.user_id is distinct from c.user_id
      ) x
  ), '[]'::jsonb);
end;
$$;

-- Registro de auditoría (solo superadmin)
create or replace function public.plataforma_auditoria(p_limite int default 50)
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
    select jsonb_agg(to_jsonb(x) order by x.creado_en desc)
      from (
        select a.creado_en, a.accion, a.entidad, a.entidad_id, a.detalle,
               (select u.email from auth.users u where u.id = a.actor_id) as actor_email
          from public.auditoria a
         order by a.creado_en desc
         limit greatest(1, least(coalesce(p_limite, 50), 200))
      ) x
  ), '[]'::jsonb);
end;
$$;

-- Opciones de privacidad de la municipalidad (solo el encargado/a de su programa)
create or replace function public.configurar_privacidad_municipal(p_ver_mensaje boolean, p_ver_telefono boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_prog record;
begin
  select c.id as clinica_id, c.municipalidad_id into v_prog
    from public.clinicas c
   where c.tipo = 'municipal' and public.es_admin_clinica(c.id)
   limit 1;
  if not found or v_prog.municipalidad_id is null then
    raise exception 'No autorizado';
  end if;

  update public.municipalidades
     set ver_mensaje_avisos = coalesce(p_ver_mensaje, false),
         ver_telefono_avisos = coalesce(p_ver_telefono, false)
   where id = v_prog.municipalidad_id;

  insert into public.auditoria (actor_id, accion, entidad, entidad_id, detalle)
  values (auth.uid(), 'config_privacidad_municipal', 'municipalidad', v_prog.municipalidad_id::text,
          jsonb_build_object('ver_mensaje_avisos', coalesce(p_ver_mensaje, false),
                             'ver_telefono_avisos', coalesce(p_ver_telefono, false)));

  return jsonb_build_object('ver_mensaje_avisos', coalesce(p_ver_mensaje, false),
                            'ver_telefono_avisos', coalesce(p_ver_telefono, false));
end;
$$;

revoke all on function public.puede_operar() from public, anon;
revoke all on function public.es_superadmin() from public, anon;
revoke all on function public.mi_contexto() from public, anon;
revoke all on function public.plataforma_listar() from public, anon;
revoke all on function public.plataforma_usuarios(text) from public, anon;
revoke all on function public.plataforma_auditoria(int) from public, anon;
revoke all on function public.configurar_privacidad_municipal(boolean, boolean) from public, anon;
grant execute on function public.puede_operar() to authenticated;
grant execute on function public.es_superadmin() to authenticated;
grant execute on function public.mi_contexto() to authenticated;
grant execute on function public.plataforma_listar() to authenticated;
grant execute on function public.plataforma_usuarios(text) to authenticated;
grant execute on function public.plataforma_auditoria(int) to authenticated;
grant execute on function public.configurar_privacidad_municipal(boolean, boolean) to authenticated;

-- 6) Funciones de gestión: SOLO el servidor (service_role) las puede llamar ----------
-- Reciben p_actor (quien llama, ya verificado por la Edge Function) y deciden aquí quién puede qué.
create or replace function public.gestion_auditar(p_actor uuid, p_accion text, p_entidad text, p_entidad_id text, p_detalle jsonb)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.auditoria (actor_id, accion, entidad, entidad_id, detalle)
  values (p_actor, p_accion, p_entidad, p_entidad_id, p_detalle)
$$;

create or replace function public.gestion_es_superadmin(p_actor uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.superadmins s where s.user_id = p_actor)
     and coalesce((select p.activo from public.perfiles_usuario p where p.user_id = p_actor), true)
$$;

-- ¿Es el actor administrador (dueño o admin) de esa clínica y puede operar?
create or replace function public.gestion_es_admin_de(p_actor uuid, p_clinica_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select p.activo and not p.debe_cambiar_password
                     from public.perfiles_usuario p where p.user_id = p_actor), true)
     and exists (
       select 1 from public.clinicas c
        where c.id::text = p_clinica_id
          and (c.user_id = p_actor
               or exists (select 1 from public.miembros_clinica mc
                           where mc.clinica_id = c.id and mc.user_id = p_actor and mc.rol = 'admin'))
     )
$$;

-- Superadmin: cualquier usuario en cualquier organización.
-- Encargado/a: solo funcionarios de su propio programa municipal.
create or replace function public.gestion_puede_crear_usuario(p_actor uuid, p_clinica_id text, p_rol text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_rol in ('admin', 'funcionario')
     and exists (select 1 from public.clinicas c where c.id::text = p_clinica_id)
     and (
       public.gestion_es_superadmin(p_actor)
       or (p_rol = 'funcionario'
           and exists (select 1 from public.clinicas c where c.id::text = p_clinica_id and c.tipo = 'municipal')
           and public.gestion_es_admin_de(p_actor, p_clinica_id))
     )
$$;

-- Superadmin: a cualquiera. Encargado/a: solo a los funcionarios de su programa.
create or replace function public.gestion_puede_gestionar_usuario(p_actor uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_actor is distinct from p_user_id
     and (
       public.gestion_es_superadmin(p_actor)
       or exists (
         select 1
           from public.miembros_clinica mc
           join public.clinicas c on c.id = mc.clinica_id
          where mc.user_id = p_user_id
            and mc.rol = 'funcionario'
            and c.tipo = 'municipal'
            and c.user_id is distinct from p_user_id
            and public.gestion_es_admin_de(p_actor, c.id::text)
       )
     )
$$;

create or replace function public.gestion_registrar_usuario(p_actor uuid, p_user_id uuid, p_email text, p_clinica_id text, p_rol text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.gestion_puede_crear_usuario(p_actor, p_clinica_id, p_rol) then
    raise exception 'No autorizado';
  end if;

  insert into public.perfiles_usuario (user_id, activo, debe_cambiar_password, creado_por)
  values (p_user_id, true, true, p_actor)
  on conflict (user_id) do nothing;

  insert into public.miembros_clinica (clinica_id, user_id, rol)
  select c.id, p_user_id, p_rol from public.clinicas c where c.id::text = p_clinica_id
  on conflict (clinica_id, user_id) do update set rol = excluded.rol;

  perform public.gestion_auditar(p_actor, 'crear_usuario', 'clinica', p_clinica_id,
          jsonb_build_object('user_id', p_user_id, 'email', p_email, 'rol', p_rol));
end;
$$;

-- (si más adelante se ejecutó la 09, esta línea evita que queden dos versiones de la función)
drop function if exists public.gestion_registrar_municipalidad(uuid, text, text, text, uuid, text, double precision, double precision);

create or replace function public.gestion_registrar_municipalidad(p_actor uuid, p_nombre text, p_comuna text, p_region text, p_encargado_id uuid, p_encargado_email text)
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

  insert into public.municipalidades (nombre, comuna, region)
  values (trim(p_nombre), trim(p_comuna), nullif(trim(coalesce(p_region, '')), ''))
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

-- Reasignar encargado/a: el nuevo debe ser ya un usuario activo de ese programa
create or replace function public.gestion_reasignar_encargado(p_actor uuid, p_clinica_id text, p_nuevo_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_anterior uuid;
begin
  if not public.gestion_es_superadmin(p_actor) then
    raise exception 'No autorizado';
  end if;

  select c.user_id into v_anterior
    from public.clinicas c
   where c.id::text = p_clinica_id and c.tipo = 'municipal';
  if not found then
    raise exception 'La organización no es un programa municipal';
  end if;
  if v_anterior = p_nuevo_user_id then
    raise exception 'Esa persona ya es el encargado/a';
  end if;
  if not exists (select 1 from public.miembros_clinica mc join public.clinicas c on c.id = mc.clinica_id
                  where c.id::text = p_clinica_id and mc.user_id = p_nuevo_user_id) then
    raise exception 'La persona debe ser parte del equipo de ese programa';
  end if;
  if not coalesce((select p.activo from public.perfiles_usuario p where p.user_id = p_nuevo_user_id), true) then
    raise exception 'La persona está desactivada';
  end if;

  update public.clinicas set user_id = p_nuevo_user_id where id::text = p_clinica_id;
  delete from public.miembros_clinica mc
   using public.clinicas c
   where c.id = mc.clinica_id and c.id::text = p_clinica_id and mc.user_id = p_nuevo_user_id;
  if v_anterior is not null then
    insert into public.miembros_clinica (clinica_id, user_id, rol)
    select c.id, v_anterior, 'funcionario' from public.clinicas c where c.id::text = p_clinica_id
    on conflict (clinica_id, user_id) do update set rol = 'funcionario';
  end if;

  perform public.gestion_auditar(p_actor, 'reasignar_encargado', 'clinica', p_clinica_id,
          jsonb_build_object('anterior', v_anterior, 'nuevo', p_nuevo_user_id));
end;
$$;

-- Desactivar / reactivar usuarios
create or replace function public.gestion_cambiar_estado_usuario(p_actor uuid, p_user_id uuid, p_activo boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.gestion_puede_gestionar_usuario(p_actor, p_user_id) then
    raise exception 'No autorizado';
  end if;
  if exists (select 1 from public.superadmins s where s.user_id = p_user_id) then
    raise exception 'No se puede desactivar a un superadmin';
  end if;
  if not p_activo and exists (select 1 from public.clinicas c where c.user_id = p_user_id and c.tipo = 'municipal') then
    raise exception 'Primero reasigna al encargado/a de esa municipalidad';
  end if;

  insert into public.perfiles_usuario (user_id, activo) values (p_user_id, p_activo)
  on conflict (user_id) do update set activo = excluded.activo;

  perform public.gestion_auditar(p_actor, case when p_activo then 'reactivar_usuario' else 'desactivar_usuario' end,
          'usuario', p_user_id::text, null);
end;
$$;

-- Nueva contraseña provisoria: marca el cambio obligatorio
create or replace function public.gestion_registrar_reseteo(p_actor uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.gestion_puede_gestionar_usuario(p_actor, p_user_id) then
    raise exception 'No autorizado';
  end if;
  insert into public.perfiles_usuario (user_id, debe_cambiar_password) values (p_user_id, true)
  on conflict (user_id) do update set debe_cambiar_password = true;
  perform public.gestion_auditar(p_actor, 'resetear_password', 'usuario', p_user_id::text, null);
end;
$$;

-- Cambio de contraseña inicial
create or replace function public.gestion_debe_cambiar(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select p.debe_cambiar_password and p.activo from public.perfiles_usuario p where p.user_id = p_user_id), false)
$$;

create or replace function public.gestion_marcar_password_cambiada(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.perfiles_usuario set debe_cambiar_password = false where user_id = p_user_id;
  perform public.gestion_auditar(p_user_id, 'cambio_password_inicial', 'usuario', p_user_id::text, null);
end;
$$;

revoke all on function public.gestion_auditar(uuid, text, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.gestion_es_superadmin(uuid) from public, anon, authenticated;
revoke all on function public.gestion_es_admin_de(uuid, text) from public, anon, authenticated;
revoke all on function public.gestion_puede_crear_usuario(uuid, text, text) from public, anon, authenticated;
revoke all on function public.gestion_puede_gestionar_usuario(uuid, uuid) from public, anon, authenticated;
revoke all on function public.gestion_registrar_usuario(uuid, uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.gestion_registrar_municipalidad(uuid, text, text, text, uuid, text) from public, anon, authenticated;
revoke all on function public.gestion_reasignar_encargado(uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.gestion_cambiar_estado_usuario(uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function public.gestion_registrar_reseteo(uuid, uuid) from public, anon, authenticated;
revoke all on function public.gestion_debe_cambiar(uuid) from public, anon, authenticated;
revoke all on function public.gestion_marcar_password_cambiada(uuid) from public, anon, authenticated;
grant execute on function public.gestion_auditar(uuid, text, text, text, jsonb) to service_role;
grant execute on function public.gestion_es_superadmin(uuid) to service_role;
grant execute on function public.gestion_es_admin_de(uuid, text) to service_role;
grant execute on function public.gestion_puede_crear_usuario(uuid, text, text) to service_role;
grant execute on function public.gestion_puede_gestionar_usuario(uuid, uuid) to service_role;
grant execute on function public.gestion_registrar_usuario(uuid, uuid, text, text, text) to service_role;
grant execute on function public.gestion_registrar_municipalidad(uuid, text, text, text, uuid, text) to service_role;
grant execute on function public.gestion_reasignar_encargado(uuid, text, uuid) to service_role;
grant execute on function public.gestion_cambiar_estado_usuario(uuid, uuid, boolean) to service_role;
grant execute on function public.gestion_registrar_reseteo(uuid, uuid) to service_role;
grant execute on function public.gestion_debe_cambiar(uuid) to service_role;
grant execute on function public.gestion_marcar_password_cambiada(uuid) to service_role;

-- 7) Panel municipal con las opciones de privacidad (mensaje y teléfono de quien encontró la mascota)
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

  select id, nombre, comuna, ver_mensaje_avisos, ver_telefono_avisos into v_muni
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
