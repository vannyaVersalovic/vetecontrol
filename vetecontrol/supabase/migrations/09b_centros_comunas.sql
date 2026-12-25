-- ============================================================
-- PASO 9b: centro del mapa para las municipalidades que ya existen
-- Rellena latitud y longitud (solo si están vacías) según la comuna.
-- Las municipalidades nuevas ya lo reciben solas al crearlas desde la plataforma.
-- Se puede ejecutar más de una vez. Ejecutar DESPUÉS de 09.
-- ============================================================
update public.municipalidades m
   set lat = c.lat, lng = c.lng
  from (values
    ('curico',          -34.9857, -71.2394),
    ('hualane',         -34.9764, -71.8056),
    ('licanten',        -34.9794, -72.0036),
    ('molina',          -35.1146, -71.2806),
    ('rauco',           -34.9253, -71.3128),
    ('romeral',         -34.9658, -71.1203),
    ('sagrada familia', -34.9833, -71.3667),
    ('teno',            -34.8696, -71.1620),
    ('vichuquen',       -34.8828, -72.0014)
  ) as c(comuna, lat, lng)
 where m.lat is null
   and m.lng is null
   and public.normalizar_texto(m.comuna) = c.comuna;

-- Comprobación: muestra cada municipalidad con su centro
select nombre, comuna, lat, lng from public.municipalidades order by nombre;
