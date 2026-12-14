import { useState } from 'react'
import type { FormEvent } from 'react'
import { supabase } from '../lib/supabase'

const inputStyle = {
  width: '100%', boxSizing: 'border-box' as const, padding: '10px 14px',
  border: '1px solid rgba(26,24,20,0.14)', borderRadius: 10, fontSize: 14,
  fontFamily: 'sans-serif', background: '#F5F2ED', outline: 'none',
}
const labelStyle = { fontSize: 12, fontWeight: 500, color: '#6B6760', display: 'block', marginBottom: 6 }
const buttonStyle = {
  width: '100%', background: '#0F6E56', color: '#fff', border: 'none', borderRadius: 10,
  padding: '12px', fontSize: 14, fontWeight: 500, fontFamily: 'sans-serif', cursor: 'pointer',
}
const googleButtonStyle = {
  width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10,
  background: '#fff', color: '#1A1814', border: '1px solid rgba(26,24,20,0.18)', borderRadius: 10,
  padding: '11px', fontSize: 14, fontWeight: 500, fontFamily: 'sans-serif', cursor: 'pointer',
}
const linkStyle = {
  background: 'none', border: 'none', padding: 0, color: '#0F6E56', fontSize: 13,
  fontFamily: 'sans-serif', cursor: 'pointer', textDecoration: 'underline',
}

export default function Login() {
  const [modo, setModo] = useState<'login' | 'recuperar'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [loading, setLoading] = useState(false)

  function cambiarModo(nuevo: 'login' | 'recuperar') {
    setModo(nuevo)
    setError('')
    setInfo('')
  }

  async function handleLogin(e: FormEvent) {
    e.preventDefault()
    setLoading(true)
    setError('')
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    if (error) {
      console.error('Error de login:', error)
      // 400 = credenciales inválidas; otro error = problema de conexión o configuración
      if (error.status === 400) setError('Correo o contraseña incorrectos')
      else setError('No se pudo conectar con el servidor. Intenta de nuevo en unos minutos.')
    }
    setLoading(false)
  }

  async function handleGoogle() {
    setError('')
    setInfo('')
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin },
    })
    if (error) {
      console.error('Error con Google:', error)
      setError('No se pudo iniciar sesión con Google. Intenta de nuevo.')
    }
  }

  async function handleRecuperar(e: FormEvent) {
    e.preventDefault()
    setLoading(true)
    setError('')
    setInfo('')
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/reset-password`,
    })
    if (error) {
      console.error('Error al recuperar contraseña:', error)
      if (error.status === 429) setError('Demasiados intentos. Espera unos minutos e intenta de nuevo.')
      else setError('No se pudo enviar el correo. Intenta de nuevo.')
    } else {
      // Mensaje genérico: no revela si el correo existe o no
      setInfo('Si el correo está registrado, te enviamos un enlace para crear una nueva contraseña. Revisa también la carpeta de spam.')
    }
    setLoading(false)
  }

  const recuperando = modo === 'recuperar'

  return (
    <div style={{ minHeight: '100vh', background: '#F5F2ED', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
      <div style={{ background: '#FDFCFA', border: '1px solid rgba(26,24,20,0.08)', borderRadius: 20, padding: 32, width: '100%', maxWidth: 380, boxSizing: 'border-box' }}>
        <div style={{ fontSize: 11, fontWeight: 500, letterSpacing: '0.18em', color: '#A8A5A0', textTransform: 'uppercase', marginBottom: 24 }}>VeteControl</div>
        <div style={{ fontSize: 28, color: '#1A1814', marginBottom: 6 }}>
          {recuperando ? 'Recuperar contraseña' : 'Bienvenido'}
        </div>
        <div style={{ fontSize: 14, color: '#6B6760', marginBottom: 28 }}>
          {recuperando
            ? 'Ingresa tu correo y te enviaremos un enlace para crear una nueva contraseña'
            : 'Ingresa a tu panel veterinario'}
        </div>

        <form onSubmit={recuperando ? handleRecuperar : handleLogin}>
          <div style={{ marginBottom: 14 }}>
            <label style={labelStyle}>Correo</label>
            <input
              type="email" value={email} onChange={e => setEmail(e.target.value)} required
              autoComplete="email" style={inputStyle}
            />
          </div>

          {!recuperando && (
            <div style={{ marginBottom: 8 }}>
              <label style={labelStyle}>Contraseña</label>
              <input
                type="password" value={password} onChange={e => setPassword(e.target.value)} required
                autoComplete="current-password" style={inputStyle}
              />
            </div>
          )}

          {!recuperando && (
            <div style={{ textAlign: 'right', marginBottom: 20 }}>
              <button type="button" onClick={() => cambiarModo('recuperar')} style={linkStyle}>
                ¿Olvidaste tu contraseña?
              </button>
            </div>
          )}
          {recuperando && <div style={{ marginBottom: 12 }} />}

          {error && <div style={{ fontSize: 13, color: '#C0392B', marginBottom: 14 }}>{error}</div>}
          {info && <div style={{ fontSize: 13, color: '#0F6E56', background: '#E8F5F0', borderRadius: 10, padding: '10px 12px', marginBottom: 14 }}>{info}</div>}

          <button type="submit" disabled={loading} style={{ ...buttonStyle, opacity: loading ? 0.7 : 1 }}>
            {recuperando
              ? (loading ? 'Enviando...' : 'Enviar enlace')
              : (loading ? 'Ingresando...' : 'Ingresar')}
          </button>

          {!recuperando && (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '18px 0' }}>
                <div style={{ flex: 1, height: 1, background: 'rgba(26,24,20,0.1)' }} />
                <span style={{ fontSize: 12, color: '#A8A5A0' }}>o</span>
                <div style={{ flex: 1, height: 1, background: 'rgba(26,24,20,0.1)' }} />
              </div>
              <button type="button" onClick={handleGoogle} style={googleButtonStyle}>
                <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
                  <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                  <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                  <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                  <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                </svg>
                Continuar con Google
              </button>
            </>
          )}

          {recuperando && (
            <div style={{ textAlign: 'center', marginTop: 16 }}>
              <button type="button" onClick={() => cambiarModo('login')} style={linkStyle}>
                Volver a iniciar sesión
              </button>
            </div>
          )}
        </form>
      </div>
    </div>
  )
}
