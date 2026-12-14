import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { supabase } from './lib/supabase'
import Carnet from './pages/Carnet'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import Sticker from './pages/Sticker'
import ResetPassword from './pages/ResetPassword'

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
        <Route path="/" element={user ? <Dashboard /> : <Login />} />
        <Route path="/panel" element={user ? <Dashboard /> : <Login />} />
        <Route path="/carnet/:slug" element={<Carnet />} />
        <Route path="/s/:codigo" element={<Sticker />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="*" element={<Navigate to="/" />} />
      </Routes>
    </BrowserRouter>
  )
}

export default App