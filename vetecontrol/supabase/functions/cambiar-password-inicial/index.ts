import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

// Cambio obligatorio de la contraseña provisoria. La marca "debe cambiar" solo se quita aquí,
// después de cambiar de verdad la contraseña (no se puede saltar desde el navegador).

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405)

  const url = Deno.env.get('SUPABASE_URL')!
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  const { data: sesion, error: sesionError } = await admin.auth.getUser(jwt)
  if (sesionError || !sesion?.user || !sesion.user.email) return json({ error: 'No autorizado' }, 401)
  const usuario = sesion.user

  let body: any
  try {
    body = await req.json()
  } catch {
    return json({ error: 'JSON inválido' }, 400)
  }
  const password = body?.password
  if (typeof password !== 'string' || password.length < 8 || password.length > 72) {
    return json({ error: 'La contraseña debe tener entre 8 y 72 caracteres.' }, 400)
  }

  // Solo si realmente tiene el cambio pendiente
  const { data: debe } = await admin.rpc('gestion_debe_cambiar', { p_user_id: usuario.id })
  if (!debe) return json({ error: 'No necesitas cambiar tu contraseña.' }, 400)

  // La nueva contraseña no puede ser igual a la provisoria (si sirve para entrar, es la misma)
  const anonimo = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: intento } = await anonimo.auth.signInWithPassword({ email: usuario.email, password })
  if (intento?.session) return json({ error: 'Elige una contraseña distinta de la provisoria.' }, 400)

  const { error: pwError } = await admin.auth.admin.updateUserById(usuario.id, { password })
  if (pwError) return json({ error: 'No se pudo cambiar la contraseña. Prueba con otra más segura.' }, 400)

  await admin.rpc('gestion_marcar_password_cambiada', { p_user_id: usuario.id })
  return json({ ok: true })
})
