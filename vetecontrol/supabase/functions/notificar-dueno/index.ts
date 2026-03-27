import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'

serve(async (req) => {
  const { telefono, apikey, nombre, latitud, longitud, mensaje } = await req.json()

  if (!telefono || !apikey) {
    return new Response(JSON.stringify({ error: 'Faltan datos' }), { status: 400 })
  }

  const mapsUrl = `https://maps.google.com/?q=${latitud},${longitud}`
  const texto = mensaje
    ? `🐾 ¡Encontraron a ${nombre}! Mensaje: "${mensaje}". Ver ubicación: ${mapsUrl}`
    : `🐾 ¡Encontraron a ${nombre}! Ver ubicación: ${mapsUrl}`

  const url = `https://api.callmebot.com/whatsapp.php?phone=${telefono}&text=${encodeURIComponent(texto)}&apikey=${apikey}`

  const res = await fetch(url)
  const body = await res.text()

  return new Response(JSON.stringify({ ok: true, body }), {
    headers: { 'Content-Type': 'application/json' }
  })
})