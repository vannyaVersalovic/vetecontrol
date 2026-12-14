-- ============================================================
-- PASO 1: funciones públicas seguras (ejecutar PRIMERO)
-- No cambia nada de lo que ya funciona: solo agrega funciones nuevas.
-- ============================================================

-- Carnet público: devuelve solo los campos que se pueden mostrar
create or replace function public.get_carnet(p_slug text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'mascota', jsonb_build_object(
      'nombre', m.nombre,
      'raza', m.raza,
      'sexo', m.sexo,
      'especie', m.especie,
      'fecha_nacimiento', m.fecha_nacimiento,
      'emoji', m.emoji,
      'modo_perdido', m.modo_perdido
    ),
    'clinica', jsonb_build_object(
      'nombre', c.nombre,
      'telefono', c.telefono,
      'direccion', c.direccion,
      'logo_url', c.logo_url
    ),
    'atenciones', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.fecha desc)
      from (
        select a.tipo, a.descripcion, a.peso, a.fecha, a.veterinario, a.proxima_fecha
        from public.atenciones a
        where a.mascota_id = m.id
      ) x
    ), '[]'::jsonb)
  )
  from public.mascotas m
  left join public.clinicas c on c.id = m.clinica_id
  where m.slug = p_slug
  limit 1
$$;

-- Sticker público: solo clínica (nombre, teléfono, logo) y slug si está activado
create or replace function public.get_sticker(p_codigo text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'codigo', s.codigo,
    'activado', s.activado,
    'mascotas', case when m.id is null then null
                     else jsonb_build_object('slug', m.slug) end,
    'clinicas', jsonb_build_object(
      'nombre', c.nombre,
      'telefono', c.telefono,
      'logo_url', c.logo_url
    )
  )
  from public.stickers s
  left join public.mascotas m on m.id = s.mascota_id
  left join public.clinicas c on c.id = s.clinica_id
  where s.codigo = upper(p_codigo)
  limit 1
$$;

-- Activar / desactivar modo perdido: toca SOLO esa columna
create or replace function public.set_modo_perdido(p_slug text, p_valor boolean)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.mascotas set modo_perdido = p_valor where slug = p_slug;
  return found;
end;
$$;

grant execute on function public.get_carnet(text) to anon, authenticated;
grant execute on function public.get_sticker(text) to anon, authenticated;
grant execute on function public.set_modo_perdido(text, boolean) to anon, authenticated;
