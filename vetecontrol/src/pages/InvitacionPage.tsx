import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'

interface Vista {
  estado: 'valida' | 'vencida' | 'usada' | 'cancelada' | 'no_existe'
  municipalidad?: string
  comuna?: string
  expira_en?: string
  email?: string
}

interface MiClinica {
  id: string
  nombre: string
}

const pagina = { minHeight: '100vh', background: '#F5F2ED', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, fontFamily: 'sans-serif', color: '#1A1814' }
const tarjeta = { background: '#FDFCFA', border: '1px solid rgba(26,24,20,0.08)', borderRadius: 20, padding: 28, width: '100%', maxWidth: 440, boxSizing: 'border-box' as const }
const campo = { width: '100%', boxSizing: 'border-box' as const, padding: '10px 14px', border: '1px solid rgba(26,24,20,0.14)', borderRadius: 10, fontSize: 14, background: '#F5F2ED', outline: 'none', marginBottom: 10 }
const botonVerde = { width: '100%', background: '#0F6E56', color: '#fff', border: 'none', borderRadius: 10, padding: 12, fontSize: 14, fontWeight: 500, cursor: 'pointer' }
const botonClaro = { width: '100%', background: '#F5F2ED', color: '#6B6760', border: 'none', borderRadius: 10, padding: 12, fontSize: 13, cursor: 'pointer', marginTop: 8 }

const MENSAJES: Record<string, string> = {
  no_existe: 'Este enlace no es válido. Revisa que lo hayas copiado completo.',
  vencida: 'Esta invitación venció (duran 12 horas). Pídele a la municipalidad que te envíe una nueva.',
  usada: 'Esta invitación ya fue utilizada.',
  cancelada: 'La municipalidad canceló esta invitación.',
}

// Página pública a la que llega la clínica desde el enlace de invitación
export default function InvitacionPage({ user }: { user: { id: string; email?: string | null } | null }) {
  const { token = '' } = useParams()
  const navigate = useNavigate()
  const [vista, setVista] = useState<Vista | null>(null)
  const [clinicas, setClinicas] = useState<MiClinica[] | null>(null)
  const [elegida, setElegida] = useState('')
  const [debeCambiarPassword, setDebeCambiarPassword] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [resultado, setResultado] = useState<'aceptada' | 'rechazada' | null>(null)

  useEffect(() => {
    supabase.rpc('invitacion_ver', { p_token: token }).then(({ data, error }) => {
      setVista(error || !data ? { estado: 'no_existe' } : (data as Vista))
    })
  }, [token])

  // Con sesión iniciada: ¿qué clínicas administra esta cuenta?
  useEffect(() => {
    if (!user) { setClinicas(null); return }
    async function cargar() {
      const { data: ctx } = await supabase.rpc('mi_contexto')
      if (ctx?.debe_cambiar_password) { setDebeCambiarPassword(true); setClinicas([]); return }
      const { data: cl } = await supabase.from('clinicas').select('id, nombre, tipo, user_id').in('tipo', ['clinica', 'vet_independiente'])
      const { data: mi } = await supabase.from('miembros_clinica').select('clinica_id, rol').eq('user_id', user!.id)
      const adminDe = new Set((mi || []).filter(m => m.rol === 'admin').map(m => String(m.clinica_id)))
      const propias = (cl || []).filter(c => c.user_id === user!.id || adminDe.has(String(c.id)))
      const lista = propias.map(c => ({ id: String(c.id), nombre: c.nombre as string }))
      setClinicas(lista)
      if (lista.length === 1) setElegida(lista[0].id)
    }
    cargar()
  }, [user])

  async function iniciarSesion(e: FormEvent) {
    e.preventDefault()
    setError('')
    setOcupado(true)
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    setOcupado(false)
    if (error) setError(error.status === 400 ? 'Correo o contraseña incorrectos.' : 'No se pudo iniciar sesión. Intenta de nuevo.')
  }

  async function aceptar() {
    setError('')
    setOcupado(true)
    const { error } = await supabase.rpc('invitacion_aceptar', { p_token: token, p_clinica_id: elegida })
    setOcupado(false)
    if (error) { setError(error.message || 'No se pudo aceptar la invitación.'); return }
    setResultado('aceptada')
  }

  async function rechazar() {
    if (!confirm('¿No participar en este programa?')) return
    setOcupado(true)
    await supabase.rpc('invitacion_rechazar', { p_token: token })
    setOcupado(false)
    setResultado('rechazada')
  }

  const encabezado = <div style={{ fontSize: 11, fontWeight: 500, letterSpacing: '0.18em', color: '#A8A5A0', textTransform: 'uppercase', marginBottom: 20 }}>VeteControl</div>

  if (!vista) return <div style={pagina}><div style={{ color: '#6B6760' }}>Cargando invitación...</div></div>

  if (resultado === 'aceptada') {
    return (
      <div style={pagina}><div style={{ ...tarjeta, textAlign: 'center' }}>
        {encabezado}
        <div style={{ fontSize: 40, marginBottom: 8 }}>🐾</div>
        <div style={{ fontSize: 20, marginBottom: 8 }}>¡Listo, gracias por participar!</div>
        <div style={{ fontSize: 14, color: '#6B6760', lineHeight: 1.5, marginBottom: 20 }}>
          Tu clínica ahora forma parte del programa de {vista.municipalidad}. Puedes salir cuando quieras desde "Mi clínica".
        </div>
        <button onClick={() => navigate('/', { replace: true })} style={botonVerde}>Ir a mi panel</button>
      </div></div>
    )
  }
  if (resultado === 'rechazada') {
    return (
      <div style={pagina}><div style={{ ...tarjeta, textAlign: 'center' }}>
        {encabezado}
        <div style={{ fontSize: 18, marginBottom: 8 }}>Invitación rechazada</div>
        <div style={{ fontSize: 14, color: '#6B6760' }}>No se compartirá nada con la municipalidad.</div>
      </div></div>
    )
  }

  if (vista.estado !== 'valida') {
    return (
      <div style={pagina}><div style={{ ...tarjeta, textAlign: 'center' }}>
        {encabezado}
        <div style={{ fontSize: 18, marginBottom: 8 }}>Invitación no disponible</div>
        <div style={{ fontSize: 14, color: '#6B6760', lineHeight: 1.5 }}>{MENSAJES[vista.estado] || MENSAJES.no_existe}</div>
      </div></div>
    )
  }

  return (
    <div style={pagina}><div style={tarjeta}>
      {encabezado}
      <div style={{ fontSize: 22, marginBottom: 6 }}>{vista.municipalidad} te invita</div>
      <div style={{ fontSize: 14, color: '#6B6760', marginBottom: 18, lineHeight: 1.5 }}>
        A participar en su programa de tenencia responsable ({vista.comuna}). Si aceptas, la municipalidad podrá ver las alertas de tus mascotas perdidas.
      </div>

      <div style={{ background: '#E8F5F0', borderRadius: 14, padding: 14, marginBottom: 12, fontSize: 13, lineHeight: 1.6 }}>
        <div style={{ fontWeight: 500, marginBottom: 4 }}>✅ Qué se comparte</div>
        Solo cuando marques una mascota como perdida: su nombre, especie y raza, los avisos de ubicación que reciba (zona aproximada de unos 100 m, fecha y hora) y el nombre y teléfono de tu clínica.
        El mensaje y el teléfono de quien la encuentre solo se muestran si la municipalidad activa esa opción.
      </div>
      <div style={{ background: '#F5F2ED', borderRadius: 14, padding: 14, marginBottom: 12, fontSize: 13, lineHeight: 1.6 }}>
        <div style={{ fontWeight: 500, marginBottom: 4 }}>🔒 Qué NO se comparte</div>
        Fichas, atenciones, historial médico ni datos de los dueños. Solo se cuenta lo que ocurra desde que aceptes.
      </div>
      <div style={{ fontSize: 12, color: '#6B6760', marginBottom: 18, lineHeight: 1.5 }}>
        Puedes salir del programa cuando quieras: la municipalidad deja de ver tus alertas de inmediato. Esta invitación vence el {vista.expira_en ? new Date(vista.expira_en).toLocaleString('es-CL', { dateStyle: 'medium', timeStyle: 'short' }) : ''}.
      </div>

      {error && <div style={{ fontSize: 13, color: '#C0392B', marginBottom: 12, lineHeight: 1.5 }}>{error}</div>}

      {!user && (
        <form onSubmit={iniciarSesion}>
          <div style={{ fontSize: 13, fontWeight: 500, marginBottom: 8 }}>Inicia sesión con la cuenta de tu clínica</div>
          <div style={{ fontSize: 12, color: '#6B6760', marginBottom: 10 }}>La invitación fue enviada al correo {vista.email}.</div>
          <input style={campo} type="email" placeholder="Correo" value={email} onChange={e => setEmail(e.target.value)} required autoComplete="email" />
          <input style={campo} type="password" placeholder="Contraseña" value={password} onChange={e => setPassword(e.target.value)} required autoComplete="current-password" />
          <button type="submit" disabled={ocupado} style={{ ...botonVerde, opacity: ocupado ? 0.7 : 1 }}>{ocupado ? 'Ingresando...' : 'Iniciar sesión'}</button>
          <div style={{ fontSize: 12, color: '#A8A5A0', marginTop: 12, lineHeight: 1.5 }}>
            ¿Tu clínica aún no tiene cuenta en VeteControl? Pide a quien administra VeteControl que la cree y vuelve a abrir este enlace antes de que venza.
          </div>
        </form>
      )}

      {user && debeCambiarPassword && (
        <div>
          <div style={{ fontSize: 13, color: '#6B6760', lineHeight: 1.5, marginBottom: 12 }}>Primero debes crear tu contraseña definitiva. Después vuelve a abrir este enlace.</div>
          <button onClick={() => navigate('/', { replace: true })} style={botonVerde}>Crear mi contraseña</button>
        </div>
      )}

      {user && !debeCambiarPassword && clinicas === null && <div style={{ color: '#6B6760', fontSize: 13 }}>Buscando tu clínica...</div>}

      {user && !debeCambiarPassword && clinicas !== null && clinicas.length === 0 && (
        <div style={{ fontSize: 13, color: '#6B6760', lineHeight: 1.5 }}>
          Esta cuenta no administra ninguna clínica. Entra con la cuenta de tu clínica (la del correo {vista.email}).
          <button onClick={async () => { await supabase.auth.signOut() }} style={botonClaro}>Cambiar de cuenta</button>
        </div>
      )}

      {user && !debeCambiarPassword && clinicas !== null && clinicas.length > 0 && (
        <div>
          {clinicas.length > 1 && (
            <select style={campo} value={elegida} onChange={e => setElegida(e.target.value)}>
              <option value="">Elige tu clínica</option>
              {clinicas.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </select>
          )}
          {clinicas.length === 1 && <div style={{ fontSize: 13, marginBottom: 10 }}>Clínica: <strong>{clinicas[0].nombre}</strong></div>}
          <button onClick={aceptar} disabled={ocupado || !elegida} style={{ ...botonVerde, opacity: ocupado || !elegida ? 0.6 : 1 }}>
            {ocupado ? 'Procesando...' : 'Acepto participar'}
          </button>
          <button onClick={rechazar} disabled={ocupado} style={botonClaro}>No participar</button>
        </div>
      )}
    </div></div>
  )
}
