import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { lazy, Suspense, useEffect, useState } from 'react'
import { supabase } from './lib/supabase'
import Carnet from './pages/Carnet'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import Sticker from './pages/Sticker'
import ResetPassword from './pages/ResetPassword'
import CambiarPasswordInicial from './pages/CambiarPasswordInicial'
import InvitacionPage from './pages/InvitacionPage'

// Solo se descarga si la persona es superadmin
const PanelPlataforma = lazy(() => import('./pages/PanelPlataforma'))

interface Contexto {
  es_superadmin: boolean
  activo: boolean
  debe_cambiar_password: boolean
  email: string | null
}

// Decide qué pantalla ve cada rol
function Entrada({ email }: { email: string }) {
  const [ctx, setCtx] = useState<Contexto | null>(null)
  const [fallo, setFallo] = useState(false)
  const [modo, setModo] = useState<'plataforma' | 'app'>('plataforma')

  useEffect(() => {
    supabase.rpc('mi_contexto').then(({ data, error }) => {
      if (error || !data) setFallo(true)
      else setCtx(data as Contexto)
    })
  }, [])

  if (!ctx && !fallo) return <div style={{ padding: 24, textAlign: 'center', fontFamily: 'sans-serif', color: '#6B6760' }}>Cargando...</div>
  // Si todavía no se ejecutó el SQL de roles, la app funciona como antes
  if (!ctx) return <Dashboard />

  if (!ctx.activo) {
    return (
      <div style={{ padding: 40, textAlign: 'center', fontFamily: 'sans-serif', color: '#6B6760' }}>
        <div style={{ fontSize: 18, marginBottom: 8 }}>Cuenta desactivada</div>
        <div style={{ fontSize: 14, marginBottom: 20 }}>Contacta a quien administra tu organización.</div>
        <button onClick={async () => { await supabase.auth.signOut(); window.location.reload() }}
          style={{ background: '#1A1814', color: '#fff', border: 'none', borderRadius: 8, padding: '10px 18px', fontSize: 13, cursor: 'pointer' }}>Cerrar sesión</button>
      </div>
    )
  }
  if (ctx.debe_cambiar_password) return <CambiarPasswordInicial email={ctx.email || email} />

  if (ctx.es_superadmin && modo === 'plataforma') {
    return (
      <Suspense fallback={<div style={{ padding: 24, textAlign: 'center' }}>Cargando...</div>}>
        <PanelPlataforma onIrAClinica={() => setModo('app')} />
      </Suspense>
    )
  }
  return <Dashboard onPlataforma={ctx.es_superadmin ? () => setModo('plataforma') : undefined} />
}

function App() {
  const [user, setUser] = useState<any>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      setUser(data.user)
      setLoading(false)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => {
      setUser(session?.user ?? null)
    })
    return () => sub.subscription.unsubscribe()
  }, [])

  if (loading) return <div>Cargando...</div>

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={user ? <Entrada email={user.email} /> : <Login />} />
        <Route path="/panel" element={user ? <Entrada email={user.email} /> : <Login />} />
        <Route path="/carnet/:slug" element={<Carnet />} />
        <Route path="/s/:codigo" element={<Sticker />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/invitacion/:token" element={<InvitacionPage user={user} />} />
        <Route path="*" element={<Navigate to="/" />} />
      </Routes>
    </BrowserRouter>
  )
}

export default App