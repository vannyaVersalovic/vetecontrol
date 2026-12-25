import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

// Gestión de usuarios y municipalidades. Usa la clave service_role, que solo existe aquí en el servidor.
// Antes de actuar comprueba quién llama; las reglas de "quién puede qué" viven en las funciones gestion_* de la base de datos.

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

// Por ahora VeteControl opera solo en la región del Maule, provincia de Curicó (mantener igual que src/lib/territorio.ts)
const REGION = 'Maule'
// Centro aproximado de cada comuna: se usa como centro inicial del mapa de la municipalidad
const CENTROS_COMUNAS: Record<string, { lat: number; lng: number }> = {
  'Curicó': { lat: -34.9857, lng: -71.2394 },
  'Hualañé': { lat: -34.9764, lng: -71.8056 },
  'Licantén': { lat: -34.9794, lng: -72.0036 },
  'Molina': { lat: -35.1146, lng: -71.2806 },
  'Rauco': { lat: -34.9253, lng: -71.3128 },
  'Romeral': { lat: -34.9658, lng: -71.1203 },
  'Sagrada Familia': { lat: -34.9833, lng: -71.3667 },
  'Teno': { lat: -34.8696, lng: -71.1620 },
  'Vichuquén': { lat: -34.8828, lng: -72.0014 },
}
const COMUNAS_PERMITIDAS = Object.keys(CENTROS_COMUNAS)

const MINUSCULAS = 'abcdefghjkmnpqrstuvwxyz'
const MAYUSCULAS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
const NUMEROS = '23456789'

function azar(n: number) {
  const b = new Uint32Array(1)
  crypto.getRandomValues(b)
  return b[0] % n
}

// Contraseña provisoria de 12 caracteres (sin letras confusas) con minúsculas, mayúsculas y números
function generarPassword(): string {
  const todos = MINUSCULAS + MAYUSCULAS + NUMEROS
  const pick = (set: string) => set[azar(set.length)]
  const chars = [pick(MINUSCULAS), pick(MAYUSCULAS), pick(NUMEROS)]
  while (chars.length < 12) chars.push(pick(todos))
  for (let i = chars.length - 1; i > 0; i--) {
    const j = azar(i + 1)
    ;[chars[i], chars[j]] = [chars[j], chars[i]]
  }
  return chars.join('')
}

function correoValido(email: unknown): email is string {
  return typeof email === 'string' && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
}

// Crea el usuario en Auth con una contraseña provisoria; devuelve el usuario o una respuesta de error
async function crearUsuarioAuth(admin: any, email: string) {
  const password = generarPassword()
  const { data: creado, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true })
  if (error || !creado?.user) {
    if (error && (error.status === 422 || /already|registered|exists/i.test(error.message))) {
      return { respuesta: json({ error: 'Ya existe una cuenta con ese correo.' }, 409) }
    }
    return { respuesta: json({ error: 'No se pudo crear el usuario.' }, 400) }
  }
  return { usuario: creado.user, password }
}

// Los errores de las funciones gestion_* llegan como mensaje de la base de datos
function errorDeBase(mensaje: string) {
  if (/No autorizado/i.test(mensaje)) return json({ error: 'No tienes permiso para hacer esto.' }, 403)
  return json({ error: mensaje }, 400)
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405)

  const admin = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  )

  // 1) ¿Quién llama? (se valida el token de sesión; la clave anónima no sirve)
  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  const { data: sesion, error: sesionError } = await admin.auth.getUser(jwt)
  if (sesionError || !sesion?.user) return json({ error: 'No autorizado' }, 401)
  const actor = sesion.user.id

  let body: any
  try {
    body = await req.json()
  } catch {
    return json({ error: 'JSON inválido' }, 400)
  }

  switch (body?.accion) {
    // ----- Crear un usuario nuevo dentro de una organización -----
    case 'crear_usuario': {
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
      const clinicaId = String(body.clinica_id ?? '')
      const rol = String(body.rol ?? '')
      if (!correoValido(email) || !clinicaId) return json({ error: 'Datos inválidos' }, 400)

      const { data: puede } = await admin.rpc('gestion_puede_crear_usuario', { p_actor: actor, p_clinica_id: clinicaId, p_rol: rol })
      if (!puede) return json({ error: 'No tienes permiso para hacer esto.' }, 403)

      const password = generarPassword()
      const { data: creado, error: crearError } = await admin.auth.admin.createUser({ email, password, email_confirm: true })
      if (crearError || !creado?.user) {
        if (crearError && (crearError.status === 422 || /already|registered|exists/i.test(crearError.message))) {
          return json({ error: 'Ya existe una cuenta con ese correo.' }, 409)
        }
        return json({ error: 'No se pudo crear el usuario.' }, 400)
      }

      const { error: regError } = await admin.rpc('gestion_registrar_usuario', {
        p_actor: actor, p_user_id: creado.user.id, p_email: email, p_clinica_id: clinicaId, p_rol: rol,
      })
      if (regError) {
        await admin.auth.admin.deleteUser(creado.user.id) // no dejar cuentas a medias
        return errorDeBase(regError.message)
      }
      return json({ ok: true, email, password_provisoria: password })
    }

    // ----- Crear una municipalidad con su programa y su encargado/a -----
    case 'crear_municipalidad': {
      const email = typeof body.encargado_email === 'string' ? body.encargado_email.trim().toLowerCase() : ''
      const nombre = String(body.nombre ?? '').trim()
      const comuna = String(body.comuna ?? '').trim()
      const region = String(body.region ?? '').trim()
      if (!correoValido(email) || !nombre || !comuna || nombre.length > 120 || comuna.length > 80) {
        return json({ error: 'Datos inválidos' }, 400)
      }
      if (!COMUNAS_PERMITIDAS.includes(comuna)) return json({ error: 'Selecciona una comuna de la lista.' }, 400)
      if (region !== REGION) return json({ error: `La región debe ser ${REGION}.` }, 400)

      const centro = CENTROS_COMUNAS[comuna]

      const { data: esSuper } = await admin.rpc('gestion_es_superadmin', { p_actor: actor })
      if (!esSuper) return json({ error: 'No tienes permiso para hacer esto.' }, 403)

      const nuevo = await crearUsuarioAuth(admin, email)
      if (nuevo.respuesta) return nuevo.respuesta

      const { data: resultado, error: regError } = await admin.rpc('gestion_registrar_municipalidad', {
        p_actor: actor, p_nombre: nombre, p_comuna: comuna, p_region: region,
        p_encargado_id: nuevo.usuario.id, p_encargado_email: email, p_lat: centro.lat, p_lng: centro.lng,
      })
      if (regError) {
        await admin.auth.admin.deleteUser(nuevo.usuario.id)
        return errorDeBase(regError.message)
      }
      return json({ ok: true, email, password_provisoria: nuevo.password, ...resultado })
    }

    // ----- Crear una clínica o un veterinario independiente -----
    case 'crear_clinica': {
      const email = typeof body.owner_email === 'string' ? body.owner_email.trim().toLowerCase() : ''
      const nombre = String(body.nombre ?? '').trim()
      const tipo = String(body.tipo ?? '')
      const plan = String(body.plan ?? '')
      const dias = Number(body.dias)
      const telefono = String(body.telefono ?? '').trim()
      const direccion = String(body.direccion ?? '').trim()
      const comuna = String(body.comuna ?? '').trim()
      if (!correoValido(email) || !nombre || nombre.length > 120 || telefono.length > 30 || direccion.length > 200 || comuna.length > 80) {
        return json({ error: 'Datos inválidos' }, 400)
      }
      if (!['clinica', 'vet_independiente'].includes(tipo) || !['trial', 'inicio', 'pro', 'clinica'].includes(plan)) {
        return json({ error: 'Datos inválidos' }, 400)
      }
      if (!COMUNAS_PERMITIDAS.includes(comuna)) return json({ error: 'Selecciona una comuna de la lista.' }, 400)
      if (!Number.isInteger(dias) || dias < 1 || dias > 400) {
        return json({ error: 'Los días de suscripción deben estar entre 1 y 400.' }, 400)
      }

      const { data: esSuper } = await admin.rpc('gestion_es_superadmin', { p_actor: actor })
      if (!esSuper) return json({ error: 'No tienes permiso para hacer esto.' }, 403)

      const nuevo = await crearUsuarioAuth(admin, email)
      if (nuevo.respuesta) return nuevo.respuesta

      const { data: resultado, error: regError } = await admin.rpc('gestion_registrar_clinica', {
        p_actor: actor, p_nombre: nombre, p_tipo: tipo, p_telefono: telefono, p_direccion: direccion, p_comuna: comuna,
        p_plan: plan, p_dias: dias, p_owner_id: nuevo.usuario.id, p_owner_email: email,
      })
      if (regError) {
        await admin.auth.admin.deleteUser(nuevo.usuario.id)
        return errorDeBase(regError.message)
      }
      return json({ ok: true, email, password_provisoria: nuevo.password, ...resultado })
    }

    // ----- Reasignar al encargado/a de un programa municipal -----
    case 'reasignar_encargado': {
      const clinicaId = String(body.clinica_id ?? '')
      const nuevo = String(body.nuevo_user_id ?? '')
      if (!clinicaId || !nuevo) return json({ error: 'Datos inválidos' }, 400)
      const { error } = await admin.rpc('gestion_reasignar_encargado', { p_actor: actor, p_clinica_id: clinicaId, p_nuevo_user_id: nuevo })
      if (error) return errorDeBase(error.message)
      return json({ ok: true })
    }

    // ----- Desactivar o reactivar un usuario -----
    case 'cambiar_estado': {
      const userId = String(body.user_id ?? '')
      const activo = body.activo === true
      if (!userId || typeof body.activo !== 'boolean') return json({ error: 'Datos inválidos' }, 400)
      const { error } = await admin.rpc('gestion_cambiar_estado_usuario', { p_actor: actor, p_user_id: userId, p_activo: activo })
      if (error) return errorDeBase(error.message)
      // Además de bloquear los datos (base de datos), se impide iniciar sesión
      const { error: banError } = await admin.auth.admin.updateUserById(userId, { ban_duration: activo ? 'none' : '876000h' })
      if (banError) return json({ error: 'El usuario quedó sin acceso a los datos, pero no se pudo bloquear su inicio de sesión. Intenta de nuevo.' }, 500)
      return json({ ok: true })
    }

    // ----- Nueva contraseña provisoria -----
    case 'resetear_password': {
      const userId = String(body.user_id ?? '')
      if (!userId) return json({ error: 'Datos inválidos' }, 400)
      const { error } = await admin.rpc('gestion_registrar_reseteo', { p_actor: actor, p_user_id: userId })
      if (error) return errorDeBase(error.message)
      const password = generarPassword()
      const { error: pwError } = await admin.auth.admin.updateUserById(userId, { password })
      if (pwError) return json({ error: 'No se pudo asignar la contraseña. Intenta de nuevo.' }, 500)
      return json({ ok: true, password_provisoria: password })
    }

    default:
      return json({ error: 'Acción no reconocida' }, 400)
  }
})
