import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  // Validar secret
  const cronSecret = req.headers.get('x-cron-secret')
  if (cronSecret !== Deno.env.get('CRON_SECRET')) {
    return new Response(JSON.stringify({ error: 'No autorizado' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    })
  }

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  )

  const hoy = new Date()
  const en3dias = new Date(hoy)
  en3dias.setDate(hoy.getDate() + 3)
  const fecha3dias = en3dias.toISOString().split('T')[0]

  const { data: atenciones, error } = await supabase
    .from('atenciones')
    .select('*, mascotas(nombre, telefono_dueno, callmebot_apikey)')
    .eq('proxima_fecha', fecha3dias)

  if (error) return new Response(JSON.stringify({ error }), {
    status: 500,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' }
  })

  const resultados = []

  for (const a of atenciones || []) {
    const m = a.mascotas
    if (!m?.telefono_dueno || !m?.callmebot_apikey) continue

    const texto = `🐾 Recordatorio VeteControl: ${m.nombre} tiene su próxima visita en 3 días (${fecha3dias}). Tipo: ${a.tipo}. ¡No olvides agendar hora!`
    const url = `https://api.callmebot.com/whatsapp.php?phone=${m.telefono_dueno}&text=${encodeURIComponent(texto)}&apikey=${m.callmebot_apikey}`

    const res = await fetch(url)
    const body = await res.text()
    resultados.push({ mascota: m.nombre, ok: res.ok, body })
  }

  return new Response(JSON.stringify({ enviados: resultados.length, resultados }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' }
  })
})