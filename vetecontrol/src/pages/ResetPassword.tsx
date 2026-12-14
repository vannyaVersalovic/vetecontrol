import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'

const inputStyle = {
  width: '100%', boxSizing: 'border-box' as const, padding: '10px 14px',
  border: '1px solid rgba(26,24,20,0.14)', borderRadius: 10, fontSize: 14,
  fontFamily: 'sans-serif', background: '#F5F2ED', outline: 'none',
}
const labelStyle = { fontSize: 12, fontWeight: 500, color: '#6B6760', display: 'block', marginBottom: 6 }

export default function ResetPassword() {
  const navigate = useNavigate()
  const [estado, setEstado] = useState<'verificando' | 'listo' | 'invalido' | 'exito'>('verificando')
  const [password, setPassword] = useState('')
  const [confirmar, setConfirmar] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    // Al abrir el enlace del correo, Supabase crea una sesión temporal de recuperación
    supabase.auth.getSession().then(({ data }) => {
      setEstado(data.session ? 'listo' : 'invalido')
    })
    const { data: sub } = supabase.auth.onAuthStateChange((evento, session) => {
      if (evento === 'PASSWORD_RECOVERY' || session) setEstado('listo')
    })
    return () => sub.subscription.unsubscribe()
  }, [])

  async function guardar(e: FormEvent) {
    e.preventDefault()
    setError('')
    if (password.length < 8) { setError('La contraseña debe tener al menos 8 caracteres'); return }
    if (password !== confirmar) { setError('Las contraseñas no coinciden'); return }
    setLoading(true)
    const { error } = await supabase.auth.updateUser({ password })
    setLoading(false)
    if (error) {
      console.error('Error al cambiar contraseña:', error)
      setError('No se pudo cambiar la contraseña. Pide un enlace nuevo e intenta de nuevo.')
      return
    }
    setEstado('exito')
    setTimeout(() => navigate('/', { replace: true }), 1500)
  }

  return (
    <div style={{ minHeight: '100vh', background: '#F5F2ED', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
      <div style={{ background: '#FDFCFA', border: '1px solid rgba(26,24,20,0.08)', borderRadius: 20, padding: 32, width: '100%', maxWidth: 380, boxSizing: 'border-box', fontFamily: 'sans-serif' }}>
        <div style={{ fontSize: 11, fontWeight: 500, letterSpacing: '0.18em', color: '#A8A5A0', textTransform: 'uppercase', marginBottom: 24 }}>VeteControl</div>

        {estado === 'verificando' && <div style={{ color: '#6B6760', fontSize: 14 }}>Verificando enlace...</div>}

        {estado === 'invalido' && (
          <>
            <div style={{ fontSize: 22, color: '#1A1814', marginBottom: 8 }}>Enlace no válido</div>
            <div style={{ fontSize: 14, color: '#6B6760', marginBottom: 20 }}>
              El enlace expiró o ya fue usado. Pide uno nuevo desde "¿Olvidaste tu contraseña?".
            </div>
            <button onClick={() => navigate('/', { replace: true })}
              style={{ width: '100%', background: '#0F6E56', color: '#fff', border: 'none', borderRadius: 10, padding: 12, fontSize: 14, fontWeight: 500, cursor: 'pointer' }}>
              Ir al inicio
            </button>
          </>
        )}

        {estado === 'listo' && (
          <form onSubmit={guardar}>
            <div style={{ fontSize: 26, color: '#1A1814', marginBottom: 6 }}>Nueva contraseña</div>
            <div style={{ fontSize: 14, color: '#6B6760', marginBottom: 24 }}>Elige una contraseña de al menos 8 caracteres</div>
            <div style={{ marginBottom: 14 }}>
              <label style={labelStyle}>Nueva contraseña</label>
              <input type="password" value={password} onChange={e => setPassword(e.target.value)} required
                autoComplete="new-password" style={inputStyle} />
            </div>
            <div style={{ marginBottom: 20 }}>
              <label style={labelStyle}>Repite la contraseña</label>
              <input type="password" value={confirmar} onChange={e => setConfirmar(e.target.value)} required
                autoComplete="new-password" style={inputStyle} />
            </div>
            {error && <div style={{ fontSize: 13, color: '#C0392B', marginBottom: 14 }}>{error}</div>}
            <button type="submit" disabled={loading}
              style={{ width: '100%', background: '#0F6E56', color: '#fff', border: 'none', borderRadius: 10, padding: 12, fontSize: 14, fontWeight: 500, cursor: 'pointer', opacity: loading ? 0.7 : 1 }}>
              {loading ? 'Guardando...' : 'Guardar contraseña'}
            </button>
          </form>
        )}

        {estado === 'exito' && (
          <>
            <div style={{ fontSize: 22, color: '#1A1814', marginBottom: 8 }}>¡Listo! 🐾</div>
            <div style={{ fontSize: 14, color: '#6B6760' }}>Tu contraseña fue actualizada. Entrando a tu panel...</div>
          </>
        )}
      </div>
    </div>
  )
}
