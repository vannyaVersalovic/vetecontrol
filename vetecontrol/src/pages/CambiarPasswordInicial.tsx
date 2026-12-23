import { useState } from 'react'
import type { FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { llamarFuncion } from '../lib/admin'

const inputStyle = {
  width: '100%', boxSizing: 'border-box' as const, padding: '10px 14px',
  border: '1px solid rgba(26,24,20,0.14)', borderRadius: 10, fontSize: 14,
  fontFamily: 'sans-serif', background: '#F5F2ED', outline: 'none',
}
const labelStyle = { fontSize: 12, fontWeight: 500, color: '#6B6760', display: 'block', marginBottom: 6 }

// Pantalla obligatoria: quien entra con una contraseña provisoria no puede usar nada más hasta cambiarla
export default function CambiarPasswordInicial({ email }: { email: string }) {
  const [password, setPassword] = useState('')
  const [confirmar, setConfirmar] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function guardar(e: FormEvent) {
    e.preventDefault()
    setError('')
    if (password.length < 8) { setError('La contraseña debe tener al menos 8 caracteres.'); return }
    if (password !== confirmar) { setError('Las contraseñas no coinciden.'); return }
    setLoading(true)
    const { error: errorFuncion } = await llamarFuncion('cambiar-password-inicial', { password })
    if (errorFuncion) { setError(errorFuncion); setLoading(false); return }
    // La contraseña cambió en el servidor: se inicia sesión de nuevo con la nueva
    const { error: errorLogin } = await supabase.auth.signInWithPassword({ email, password })
    if (errorLogin) await supabase.auth.signOut()
    window.location.reload()
  }

  async function salir() {
    await supabase.auth.signOut()
    window.location.reload()
  }

  return (
    <div style={{ minHeight: '100vh', background: '#F5F2ED', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
      <div style={{ background: '#FDFCFA', border: '1px solid rgba(26,24,20,0.08)', borderRadius: 20, padding: 32, width: '100%', maxWidth: 380, boxSizing: 'border-box', fontFamily: 'sans-serif' }}>
        <div style={{ fontSize: 11, fontWeight: 500, letterSpacing: '0.18em', color: '#A8A5A0', textTransform: 'uppercase', marginBottom: 24 }}>VeteControl</div>
        <div style={{ fontSize: 24, color: '#1A1814', marginBottom: 6 }}>Crea tu contraseña</div>
        <div style={{ fontSize: 14, color: '#6B6760', marginBottom: 24, lineHeight: 1.5 }}>
          Entraste con una contraseña provisoria. Por seguridad, elige una nueva antes de continuar.
        </div>
        <form onSubmit={guardar}>
          <div style={{ marginBottom: 14 }}>
            <label style={labelStyle}>Nueva contraseña</label>
            <input type="password" value={password} onChange={e => setPassword(e.target.value)} required autoComplete="new-password" style={inputStyle} />
          </div>
          <div style={{ marginBottom: 18 }}>
            <label style={labelStyle}>Repite la contraseña</label>
            <input type="password" value={confirmar} onChange={e => setConfirmar(e.target.value)} required autoComplete="new-password" style={inputStyle} />
          </div>
          {error && <div style={{ fontSize: 13, color: '#C0392B', marginBottom: 14 }}>{error}</div>}
          <button type="submit" disabled={loading}
            style={{ width: '100%', background: '#0F6E56', color: '#fff', border: 'none', borderRadius: 10, padding: 12, fontSize: 14, fontWeight: 500, cursor: 'pointer', opacity: loading ? 0.7 : 1 }}>
            {loading ? 'Guardando...' : 'Guardar y continuar'}
          </button>
        </form>
        <div style={{ textAlign: 'center', marginTop: 16 }}>
          <button onClick={salir} style={{ background: 'none', border: 'none', color: '#0F6E56', fontSize: 13, textDecoration: 'underline', cursor: 'pointer' }}>Salir</button>
        </div>
      </div>
    </div>
  )
}
