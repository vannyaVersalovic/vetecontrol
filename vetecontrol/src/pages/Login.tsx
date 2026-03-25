import { useState } from 'react'
import { supabase } from '../lib/supabase'

export default function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function handleLogin(e: any) {
    e.preventDefault()
    setLoading(true)
    setError('')
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) setError('Correo o contraseña incorrectos')
    setLoading(false)
  }

  return (
    <div style={{minHeight:'100vh', background:'#F5F2ED', display:'flex', alignItems:'center', justifyContent:'center', padding:24}}>
      <div style={{background:'#FDFCFA', border:'1px solid rgba(26,24,20,0.08)', borderRadius:20, padding:32, width:'100%', maxWidth:380}}>
        <div style={{fontSize:11, fontWeight:500, letterSpacing:'0.18em', color:'#A8A5A0', textTransform:'uppercase', marginBottom:24}}>VeteControl</div>
        <div style={{fontSize:28, color:'#1A1814', marginBottom:6}}>Bienvenido</div>
        <div style={{fontSize:14, color:'#6B6760', marginBottom:28}}>Ingresa a tu panel veterinario</div>

        <form onSubmit={handleLogin}>
          <div style={{marginBottom:14}}>
            <label style={{fontSize:12, fontWeight:500, color:'#6B6760', display:'block', marginBottom:6}}>Correo</label>
            <input
              type="email" value={email} onChange={e => setEmail(e.target.value)} required
              style={{width:'100%', padding:'10px 14px', border:'1px solid rgba(26,24,20,0.14)', borderRadius:10, fontSize:14, fontFamily:'sans-serif', background:'#F5F2ED', outline:'none'}}
            />
          </div>
          <div style={{marginBottom:20}}>
            <label style={{fontSize:12, fontWeight:500, color:'#6B6760', display:'block', marginBottom:6}}>Contraseña</label>
            <input
              type="password" value={password} onChange={e => setPassword(e.target.value)} required
              style={{width:'100%', padding:'10px 14px', border:'1px solid rgba(26,24,20,0.14)', borderRadius:10, fontSize:14, fontFamily:'sans-serif', background:'#F5F2ED', outline:'none'}}
            />
          </div>
          {error && <div style={{fontSize:13, color:'#C0392B', marginBottom:14}}>{error}</div>}
          <button type="submit" disabled={loading}
            style={{width:'100%', background:'#0F6E56', color:'#fff', border:'none', borderRadius:10, padding:'12px', fontSize:14, fontWeight:500, fontFamily:'sans-serif', cursor:'pointer', opacity: loading ? 0.7 : 1}}>
            {loading ? 'Ingresando...' : 'Ingresar'}
          </button>
        </form>
      </div>
    </div>
  )
}