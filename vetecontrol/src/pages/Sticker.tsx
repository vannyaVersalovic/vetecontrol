import { useEffect, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'

export default function Sticker() {
  const { codigo } = useParams()
  const navigate = useNavigate()
  const [sticker, setSticker] = useState<any>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    async function cargar() {
      // Función pública de Supabase: devuelve solo nombre, teléfono y logo de la clínica y el slug si está activado
      const { data } = await supabase.rpc('get_sticker', { p_codigo: codigo?.toUpperCase() })

      setSticker(data)
      setLoading(false)

      // Si está activado, redirigir al carnet
      if (data?.activado && data?.mascotas?.slug) {
        navigate(`/carnet/${data.mascotas.slug}`, { replace: true })
      }
    }
    cargar()
  }, [codigo])

  if (loading) return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh', fontFamily: 'sans-serif', color: '#888' }}>
      Cargando...
    </div>
  )

  // Sticker no existe
  if (!sticker) return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100vh', fontFamily: 'sans-serif', padding: 24, textAlign: 'center' }}>
      <div style={{ fontSize: 48, marginBottom: 16 }}>❓</div>
      <div style={{ fontSize: 18, fontWeight: 500, color: '#1A1814', marginBottom: 8 }}>Código no encontrado</div>
      <div style={{ fontSize: 14, color: '#A8A5A0' }}>Este código QR no está registrado en VeteControl</div>
    </div>
  )

  // Sticker existe pero no está activado
  return (
    <div style={{ fontFamily: 'sans-serif', background: '#F5F2ED', minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 24 }}>

      <div style={{ background: '#FDFCFA', border: '1px solid rgba(26,24,20,0.08)', borderRadius: 24, padding: 32, maxWidth: 360, width: '100%', textAlign: 'center' }}>

        {/* Logo VeteControl */}
        <div style={{ marginBottom: 24 }}>
          {sticker.clinicas?.logo_url
            ? <img src={sticker.clinicas.logo_url} alt="logo" style={{ width: 64, height: 64, borderRadius: 16, objectFit: 'cover', margin: '0 auto' }} />
            : <div style={{ width: 64, height: 64, borderRadius: 16, background: '#E8F5F0', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 28, margin: '0 auto' }}>🏥</div>
          }
          <div style={{ fontSize: 11, fontWeight: 500, letterSpacing: '0.18em', color: '#A8A5A0', textTransform: 'uppercase', marginTop: 12 }}>VeteControl</div>
          {sticker.clinicas?.nombre && (
            <div style={{ fontSize: 14, color: '#6B6760', marginTop: 4 }}>{sticker.clinicas.nombre}</div>
          )}
        </div>

        {/* Icono paw */}
        <div style={{ fontSize: 56, marginBottom: 16 }}>🐾</div>

        <div style={{ fontSize: 20, fontWeight: 500, color: '#1A1814', marginBottom: 8 }}>
          Sticker aún no activado
        </div>
        <div style={{ fontSize: 14, color: '#6B6760', lineHeight: 1.6, marginBottom: 24 }}>
          Este código QR pertenece a <strong>{sticker.clinicas?.nombre || 'una veterinaria'}</strong> pero todavía no tiene una mascota asignada.
        </div>

        {/* Código */}
        <div style={{ background: '#F5F2ED', borderRadius: 10, padding: '10px 16px', marginBottom: 24 }}>
          <div style={{ fontSize: 11, color: '#A8A5A0', marginBottom: 4 }}>Código del sticker</div>
          <div style={{ fontSize: 22, fontWeight: 600, fontFamily: 'monospace', color: '#0F6E56', letterSpacing: '0.15em' }}>{codigo?.toUpperCase()}</div>
        </div>

        {/* Instrucción para el dueño */}
        <div style={{ background: '#FEF3E2', border: '1px solid rgba(184,92,0,0.15)', borderRadius: 12, padding: '12px 16px', marginBottom: 24, textAlign: 'left' }}>
          <div style={{ fontSize: 12, fontWeight: 500, color: '#B85C00', marginBottom: 4 }}>¿Encontraste a una mascota?</div>
          <div style={{ fontSize: 12, color: '#8A4700', lineHeight: 1.5 }}>
            Contacta a la veterinaria para que activen este sticker y puedas ver los datos de la mascota.
          </div>
        </div>

        {/* Botón llamar a la clínica */}
        {sticker.clinicas?.telefono && (
          <a
            href={`tel:${sticker.clinicas.telefono}`}
            style={{ display: 'block', background: '#0F6E56', color: '#fff', borderRadius: 12, padding: '13px 24px', fontSize: 14, fontWeight: 600, textDecoration: 'none', marginBottom: 12 }}>
            📞 Llamar a {sticker.clinicas.nombre || 'la veterinaria'}
          </a>
        )}

        {sticker.clinicas?.telefono && (
          <a
            href={`https://wa.me/${sticker.clinicas.telefono.replace(/\D/g, '')}?text=${encodeURIComponent(`Hola, encontré una mascota con el sticker QR código ${codigo?.toUpperCase()}`)}`}
            target="_blank" rel="noreferrer"
            style={{ display: 'block', background: '#25D366', color: '#fff', borderRadius: 12, padding: '13px 24px', fontSize: 14, fontWeight: 600, textDecoration: 'none' }}>
            💬 WhatsApp a la veterinaria
          </a>
        )}

        {/* Pie */}
        <div style={{ marginTop: 24, fontSize: 10, color: '#C8C5C0', lineHeight: 1.6 }}>
          Los datos de esta ficha son de uso clínico exclusivo y están protegidos por la Ley 19.628.
        </div>
      </div>

    </div>
  )
}