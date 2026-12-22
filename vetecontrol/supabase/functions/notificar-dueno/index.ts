import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

// Máximo de avisos por mascota en una hora
const MAX_AVISOS_POR_HORA = 3

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  let payload: any
  try {
    payload = await req.json()
  } catch {
    return json({ error: 'JSON inválido' }, 400)
  }

  const { slug, latitud, longitud } = payload ?? {}
  const mensaje =
    typeof payload?.mensaje === 'string' && payload.mensaje.trim()
      ? payload.mensaje.trim().slice(0, 300)
      : null

  // Validar datos de entrada
  if (typeof slug !== 'string' || !slug || slug.length > 100) {
    return json({ error: 'Datos inválidos' }, 400)
  }
  const lat = Number(latitud)
  const lng = Number(longitud)
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return json({ error: 'Ubicación inválida' }, 400)
  }

  // Teléfono de contacto opcional de quien encontró la mascota
  let telefonoContacto: string | null = null
  if (typeof payload?.telefono_contacto === 'string' && payload.telefono_contacto.trim()) {
    const limpio = payload.telefono_contacto.trim().replace(/[^\d+]/g, '')
    const digitos = limpio.replace(/\D/g, '')
    if (digitos.length < 8 || digitos.length > 15 || limpio.slice(1).includes('+')) {
      return json({ ok: false, error: 'telefono_invalido' })
    }
    telefonoContacto = limpio
  }

  // Cliente con service role: el teléfono y la apikey del dueño se leen aquí, nunca en el navegador
  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  )

  const { data: m } = await supabase
    .from('mascotas')
    .select('id, nombre, modo_perdido, telefono_dueno, callmebot_apikey')
    .eq('slug', slug)
    .maybeSingle()

  // Solo se aceptan avisos de mascotas marcadas como perdidas
  if (!m || !m.modo_perdido) {
    return json({ error: 'Mascota no disponible' }, 404)
  }

  // Límite anti-spam: máximo 3 avisos por mascota por hora (el cuarto se rechaza)
  const desde = new Date(Date.now() - 60 * 60 * 1000).toISOString()
  const { count } = await supabase
    .from('avisos_perdida')
    .select('mascota_id', { count: 'exact', head: true })
    .eq('mascota_id', m.id)
    .gte('fecha', desde)
  if ((count ?? 0) >= MAX_AVISOS_POR_HORA) {
    return json({ ok: false, limite: true })
  }

  // Guardar el aviso (queda en estado "nuevo")
  const { error: insErr } = await supabase
    .from('avisos_perdida')
    .insert({ mascota_id: m.id, latitud: lat, longitud: lng, mensaje, telefono_contacto: telefonoContacto })
  if (insErr) {
    return json({ error: 'No se pudo guardar el aviso' }, 500)
  }

  // Notificar al dueño por WhatsApp (si configuró CallMeBot)
  let whatsapp = false
  if (m.telefono_dueno && m.callmebot_apikey) {
    const mapsUrl = `https://maps.google.com/?q=${lat},${lng}`
    let texto = `🐾 ¡Encontraron a ${m.nombre}! Ver ubicación: ${mapsUrl}`
    if (mensaje) texto += `. Mensaje: "${mensaje}"`
    if (telefonoContacto) texto += `. Teléfono de contacto: ${telefonoContacto}`
    const url = `https://api.callmebot.com/whatsapp.php?phone=${encodeURIComponent(m.telefono_dueno)}&text=${encodeURIComponent(texto)}&apikey=${encodeURIComponent(m.callmebot_apikey)}`
    try {
      const res = await fetch(url)
      whatsapp = res.ok
    } catch {
      whatsapp = false
    }
  }

  return json({ ok: true, whatsapp })
})
