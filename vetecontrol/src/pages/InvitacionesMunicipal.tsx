import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { supabase } from '../lib/supabase'

interface Invitacion {
  id: string
  email: string
  estado: 'pendiente' | 'aceptada' | 'rechazada' | 'cancelada' | 'vencida'
  creada_en: string
  expira_en: string
  respondida_en: string | null
}

interface Adherida {
  clinica: string
  tipo: string
  consentida_en: string
}

interface Enlace {
  email: string
  token: string
  expira_en: string
  titulo: string
}

const card = { background: '#FDFCFA', border: '1px solid rgba(26,24,20,0.08)', borderRadius: 16, padding: 16, marginBottom: 12 }
const input = { width: '100%', boxSizing: 'border-box' as const, padding: '9px 12px', border: '1px solid rgba(26,24,20,0.14)', borderRadius: 10, fontSize: 13, background: '#F5F2ED', outline: 'none' }
const btnVerde = { background: '#0F6E56', color: '#fff', border: 'none', borderRadius: 8, padding: '9px 14px', fontSize: 12, cursor: 'pointer' }
const btnClaro = { background: '#E8F5F0', color: '#0F6E56', border: 'none', borderRadius: 8, padding: '7px 12px', fontSize: 12, cursor: 'pointer' }
const btnGris = { background: '#F5F2ED', color: '#6B6760', border: 'none', borderRadius: 8, padding: '7px 12px', fontSize: 12, cursor: 'pointer' }

const ESTADOS: Record<string, { texto: string; fondo: string; color: string }> = {
  pendiente: { texto: 'Pendiente', fondo: '#E8F0FA', color: '#2471A3' },
  aceptada: { texto: 'Aceptada', fondo: '#E8F5F0', color: '#0F6E56' },
  rechazada: { texto: 'Rechazada', fondo: '#FDECEA', color: '#C0392B' },
  cancelada: { texto: 'Cancelada', fondo: '#F5F2ED', color: '#6B6760' },
  vencida: { texto: 'Vencida', fondo: '#FFF4E0', color: '#B9770E' },
}

function fmt(f?: string | null) {
  return f ? new Date(f).toLocaleString('es-CL', { dateStyle: 'medium', timeStyle: 'short' }) : '—'
}

function restante(expira: string) {
  const ms = new Date(expira).getTime() - Date.now()
  if (ms <= 0) return 'venció'
  const h = Math.floor(ms / 3600000)
  const m = Math.floor((ms % 3600000) / 60000)
  return `vence en ${h} h ${m} min`
}

// Solo para el encargado/a: invitar clínicas (sin correo: se comparte un enlace) y ver quiénes participan
export default function InvitacionesMunicipal({ municipalidad }: { municipalidad: string }) {
  const [invitaciones, setInvitaciones] = useState<Invitacion[]>([])
  const [adheridas, setAdheridas] = useState<Adherida[]>([])
  const [cargando, setCargando] = useState(true)
  const [email, setEmail] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')
  const [enlace, setEnlace] = useState<Enlace | null>(null)
  const [copiado, setCopiado] = useState('')

  async function cargar() {
    const { data, error } = await supabase.rpc('invitaciones_listar')
    if (error || !data) { setError('No se pudieron cargar las invitaciones.'); setCargando(false); return }
    setInvitaciones((data as { invitaciones: Invitacion[] }).invitaciones || [])
    setAdheridas((data as { adheridas: Adherida[] }).adheridas || [])
    setCargando(false)
  }

  useEffect(() => { cargar() }, [])

  function urlDe(token: string) {
    return `${window.location.origin}/invitacion/${token}`
  }

  function mensajeDe(e: Enlace) {
    return `Hola! La ${municipalidad} te invita a participar en su programa de tenencia responsable en VeteControl 🐾\n\nRevisa qué se comparte y acepta aquí (vence en 12 horas):\n${urlDe(e.token)}\n\nEntra con la cuenta del correo ${e.email}.`
  }

  async function copiar(texto: string, clave: string) {
    try { await navigator.clipboard.writeText(texto); setCopiado(clave); setTimeout(() => setCopiado(''), 2000) } catch { /* sin portapapeles */ }
  }

  async function invitar(ev: FormEvent) {
    ev.preventDefault()
    setError('')
    setOcupado(true)
    const { data, error } = await supabase.rpc('invitacion_crear', { p_email: email })
    setOcupado(false)
    if (error || !data) { setError(error?.message || 'No se pudo crear la invitación.'); return }
    setEnlace({ email: data.email, token: data.token, expira_en: data.expira_en, titulo: 'Invitación creada' })
    setEmail('')
    cargar()
  }

  async function reenviar(i: Invitacion) {
    setError('')
    const { data, error } = await supabase.rpc('invitacion_reenviar', { p_id: i.id })
    if (error || !data) { setError(error?.message || 'No se pudo reenviar la invitación.'); return }
    setEnlace({ email: data.email, token: data.token, expira_en: data.expira_en, titulo: 'Enlace nuevo' })
    cargar()
  }

  async function cancelar(i: Invitacion) {
    if (!confirm(`¿Cancelar la invitación para ${i.email}? Su enlace dejará de funcionar.`)) return
    setError('')
    const { error } = await supabase.rpc('invitacion_cancelar', { p_id: i.id })
    if (error) { setError(error.message || 'No se pudo cancelar la invitación.'); return }
    cargar()
  }

  return (
    <div style={{ marginTop: 24 }}>
      <div style={{ fontSize: 12, fontWeight: 500, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#A8A5A0', marginBottom: 10 }}>Clínicas del programa</div>

      <form onSubmit={invitar} style={card}>
        <div style={{ fontSize: 14, fontWeight: 500, marginBottom: 4 }}>🤝 Invitar una clínica o veterinario/a</div>
        <div style={{ fontSize: 12, color: '#6B6760', lineHeight: 1.5, marginBottom: 10 }}>
          Escribe el correo de la cuenta de la clínica. Te mostraremos un enlace para que se lo envíes por WhatsApp o correo; vence a las 12 horas.
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <input style={input} type="email" placeholder="correo@clinica.cl" value={email} onChange={e => setEmail(e.target.value)} required />
          <button type="submit" disabled={ocupado} style={{ ...btnVerde, opacity: ocupado ? 0.7 : 1, whiteSpace: 'nowrap' }}>{ocupado ? '...' : 'Invitar'}</button>
        </div>
        {error && <div style={{ fontSize: 12, color: '#C0392B', marginTop: 8, lineHeight: 1.5 }}>{error}</div>}
      </form>

      <div style={card}>
        <div style={{ fontSize: 14, fontWeight: 500, marginBottom: 8 }}>Clínicas que participan ({adheridas.length})</div>
        {cargando && <div style={{ fontSize: 13, color: '#6B6760' }}>Cargando...</div>}
        {!cargando && adheridas.length === 0 && <div style={{ fontSize: 13, color: '#6B6760', lineHeight: 1.5 }}>Todavía ninguna clínica participa. Invita a la primera con el formulario de arriba.</div>}
        {adheridas.map((a, i) => (
          <div key={i} style={{ padding: '8px 0', borderTop: i ? '1px solid rgba(26,24,20,0.06)' : 'none', fontSize: 13 }}>
            <strong>{a.clinica}</strong>
            <div style={{ fontSize: 11, color: '#A8A5A0' }}>Participa desde {fmt(a.consentida_en)}</div>
          </div>
        ))}
        {adheridas.length > 0 && <div style={{ fontSize: 11, color: '#A8A5A0', marginTop: 8 }}>Solo cada clínica puede decidir salir del programa.</div>}
      </div>

      {invitaciones.length > 0 && (
        <div style={card}>
          <div style={{ fontSize: 14, fontWeight: 500, marginBottom: 8 }}>Invitaciones</div>
          {invitaciones.map((i, idx) => {
            const est = ESTADOS[i.estado] || ESTADOS.pendiente
            return (
              <div key={i.id} style={{ padding: '10px 0', borderTop: idx ? '1px solid rgba(26,24,20,0.06)' : 'none' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 4 }}>
                  <div style={{ fontSize: 13, fontWeight: 500, flex: 1, wordBreak: 'break-all' }}>{i.email}</div>
                  <span style={{ background: est.fondo, color: est.color, borderRadius: 100, padding: '2px 10px', fontSize: 11, fontWeight: 700 }}>{est.texto}</span>
                </div>
                <div style={{ fontSize: 11, color: '#A8A5A0', marginBottom: 8 }}>
                  Creada {fmt(i.creada_en)}{i.estado === 'pendiente' ? ` · ${restante(i.expira_en)}` : ''}
                </div>
                {i.estado !== 'aceptada' && (
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button onClick={() => reenviar(i)} style={btnClaro}>🔗 Reenviar (enlace nuevo)</button>
                    {i.estado === 'pendiente' && <button onClick={() => cancelar(i)} style={btnGris}>Cancelar</button>}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {enlace && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(26,24,20,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, zIndex: 50 }}>
          <div style={{ background: '#FDFCFA', borderRadius: 20, padding: 24, width: '100%', maxWidth: 380, boxSizing: 'border-box' }}>
            <div style={{ fontSize: 18, fontWeight: 500, marginBottom: 6, textAlign: 'center' }}>🔗 {enlace.titulo}</div>
            <div style={{ fontSize: 13, color: '#6B6760', marginBottom: 12, lineHeight: 1.5, textAlign: 'center' }}>
              Envíaselo a <strong style={{ wordBreak: 'break-all' }}>{enlace.email}</strong>. Vence el {fmt(enlace.expira_en)}.
              <strong> No se vuelve a mostrar:</strong> si lo pierdes, usa "Reenviar" para generar uno nuevo.
            </div>
            <div style={{ background: '#F5F2ED', borderRadius: 12, padding: 12, marginBottom: 12, fontSize: 11, wordBreak: 'break-all', fontFamily: 'monospace', color: '#0F6E56' }}>
              {urlDe(enlace.token)}
            </div>
            <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
              <button onClick={() => copiar(urlDe(enlace.token), 'enlace')} style={{ ...btnClaro, flex: 1, padding: 11 }}>{copiado === 'enlace' ? '¡Copiado!' : 'Copiar enlace'}</button>
              <button onClick={() => copiar(mensajeDe(enlace), 'mensaje')} style={{ ...btnClaro, flex: 1, padding: 11 }}>{copiado === 'mensaje' ? '¡Copiado!' : 'Copiar mensaje'}</button>
            </div>
            <button onClick={() => setEnlace(null)} style={{ ...btnVerde, width: '100%', padding: 12 }}>Listo</button>
          </div>
        </div>
      )}
    </div>
  )
}
