import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import jsPDF from 'jspdf'

export default function Carnet() {
  const { slug } = useParams()
  const [mascota, setMascota] = useState<any>(null)
  const [atenciones, setAtenciones] = useState<any[]>([])
  const [clinica, setClinica] = useState<any>(null)
  const [loading, setLoading] = useState(true)

  // GPS
  const [gpsEstado, setGpsEstado] = useState<'idle' | 'cargando' | 'enviado' | 'limite' | 'error'>('idle')
  const [gpsError, setGpsError] = useState('')

  // PIN del dueño para activar / desactivar el modo perdido
  const [pinAccion, setPinAccion] = useState<'activar' | 'desactivar' | null>(null)
  const [pin, setPin] = useState('')
  const [pinError, setPinError] = useState('')
  const [pinLoading, setPinLoading] = useState(false)
  const [mensajeGps, setMensajeGps] = useState('')
  const [telefonoContacto, setTelefonoContacto] = useState('')
  const [telError, setTelError] = useState('')

  useEffect(() => {
    async function cargar() {
      // Datos públicos del carnet: la función de Supabase devuelve solo los campos seguros
      const { data, error } = await supabase.rpc('get_carnet', { p_slug: slug })
      if (error || !data) { setLoading(false); return }
      setMascota(data.mascota)
      setClinica(data.clinica)
      setAtenciones(data.atenciones || [])
      setLoading(false)
    }
    cargar()
  }, [slug])

  function abrirPin(accion: 'activar' | 'desactivar') {
    setPinAccion(accion)
    setPin('')
    setPinError('')
  }

  async function confirmarPin(e: FormEvent) {
    e.preventDefault()
    if (!pinAccion) return
    setPinError('')
    setPinLoading(true)
    const { data, error } = await supabase.rpc('set_modo_perdido', {
      p_slug: slug, p_valor: pinAccion === 'activar', p_pin: pin.trim()
    })
    setPinLoading(false)
    if (error) {
      console.error('Error al cambiar el modo perdido:', error)
      setPinError('No se pudo completar la acción. Intenta de nuevo.')
      return
    }
    if (data === 'ok') { window.location.reload(); return }
    if (data === 'pin_incorrecto') setPinError('PIN incorrecto.')
    else if (data === 'bloqueado') setPinError('Demasiados intentos. Espera 15 minutos e intenta de nuevo.')
    else if (data === 'sin_pin') setPinError('Esta mascota aún no tiene PIN. Pídele a tu veterinaria que lo genere.')
    else setPinError('No se pudo completar la acción.')
  }

  async function reportarUbicacion() {
    setGpsError('')
    setTelError('')
    // Teléfono de contacto opcional: entre 8 y 15 dígitos
    const digitos = telefonoContacto.replace(/\D/g, '')
    if (telefonoContacto.trim() && (digitos.length < 8 || digitos.length > 15)) {
      setTelError('Revisa tu teléfono: debe tener entre 8 y 15 dígitos.')
      return
    }
    if (!navigator.geolocation) {
      setGpsError('Tu navegador no permite obtener la ubicación.')
      setGpsEstado('error')
      return
    }
    setGpsEstado('cargando')

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude, longitude } = pos.coords

        // La función del servidor guarda el aviso y notifica al dueño.
        // El teléfono y la apikey del dueño ya no pasan por el navegador.
        const { data, error } = await supabase.functions.invoke('notificar-dueno', {
          body: { slug, latitud: latitude, longitud: longitude, mensaje: mensajeGps || null, telefono_contacto: telefonoContacto.trim() || null }
        })
        if (data?.limite) {
          // Ya se recibieron varios avisos de esta mascota en la última hora
          setGpsEstado('limite')
          return
        }
        if (data?.error === 'telefono_invalido') {
          setTelError('Revisa tu teléfono: debe tener entre 8 y 15 dígitos.')
          setGpsEstado('idle')
          return
        }
        if (error || !data?.ok) {
          // Si la función respondió con error, intentamos leer el motivo que devolvió
          let detalle: unknown = null
          try { detalle = await (error as any)?.context?.json?.() } catch { /* sin detalle */ }
          console.error('Error al notificar al dueño:', error, detalle ?? data)
          setGpsError('Obtuvimos tu ubicación, pero no pudimos enviar el aviso. Intenta de nuevo en unos minutos.')
          setGpsEstado('error')
          return
        }
        setGpsEstado('enviado')
      },
      (err) => {
        console.error('Error de geolocalización:', err)
        if (err.code === 1) setGpsError('Bloqueaste el permiso de ubicación. Actívalo en el navegador (ícono del candado junto a la dirección) y reintenta.')
        else if (err.code === 3) setGpsError('Tardó demasiado en obtener tu ubicación. Revisa que el GPS esté activado y reintenta.')
        else setGpsError('No pudimos obtener tu ubicación. Revisa que el GPS esté activado y reintenta.')
        setGpsEstado('error')
      },
      { enableHighAccuracy: true, timeout: 10000 }
    )
  }

  function generarCertificado() {
    const doc = new jsPDF()
    const verde = [15, 110, 86] as [number, number, number]
    const gris = [168, 165, 160] as [number, number, number]

    doc.setFillColor(...verde)
    doc.rect(0, 0, 210, 45, 'F')
    doc.setTextColor(255, 255, 255)
    doc.setFontSize(9)
    doc.text('VETECONTROL', 20, 14)
    doc.setFontSize(20)
    doc.setFont('helvetica', 'bold')
    doc.text('Certificado de Vacunas', 20, 27)
    doc.setFontSize(11)
    doc.setFont('helvetica', 'normal')
    doc.text(clinica?.nombre || '', 20, 37)

    doc.setTextColor(26, 24, 20)
    doc.setFontSize(16)
    doc.setFont('helvetica', 'bold')
    doc.text(mascota.nombre, 20, 60)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(11)
    doc.setTextColor(...gris)
    const detalles = [mascota.raza, mascota.sexo, mascota.especie].filter(Boolean).join(' · ')
    doc.text(detalles, 20, 68)
    if (mascota.fecha_nacimiento) {
      doc.text(`Fecha de nacimiento: ${new Date(mascota.fecha_nacimiento).toLocaleDateString('es-CL')}`, 20, 75)
    }

    doc.setDrawColor(...verde)
    doc.setLineWidth(0.5)
    doc.line(20, 82, 190, 82)

    doc.setTextColor(...verde)
    doc.setFontSize(10)
    doc.setFont('helvetica', 'bold')
    doc.text('REGISTRO DE VACUNAS Y ATENCIONES', 20, 92)

    doc.setFillColor(232, 245, 240)
    doc.rect(20, 96, 170, 8, 'F')
    doc.setTextColor(26, 24, 20)
    doc.setFontSize(9)
    doc.text('Fecha', 22, 101)
    doc.text('Tipo', 55, 101)
    doc.text('Descripción', 95, 101)
    doc.text('Veterinario', 155, 101)

    let y = 110
    const vacunas = atenciones.filter(a =>
      a.tipo?.toLowerCase().includes('vacun') || a.tipo?.toLowerCase().includes('desparasit')
    )
    const lista = vacunas.length > 0 ? vacunas : atenciones

    lista.forEach((a, i) => {
      if (y > 265) { doc.addPage(); y = 20 }
      if (i % 2 === 0) {
        doc.setFillColor(250, 250, 249)
        doc.rect(20, y - 5, 170, 9, 'F')
      }
      doc.setTextColor(26, 24, 20)
      doc.setFontSize(9)
      doc.setFont('helvetica', 'normal')
      doc.text(new Date(a.fecha).toLocaleDateString('es-CL'), 22, y)
      doc.text((a.tipo || '').substring(0, 18), 55, y)
      doc.text((a.descripcion || '').substring(0, 28), 95, y)
      doc.text((a.veterinario || '—').substring(0, 18), 155, y)
      y += 9
    })

    if (lista.length === 0) {
      doc.setTextColor(...gris)
      doc.text('Sin atenciones registradas', 20, y)
    }

    y = Math.max(y + 15, 200)
    doc.setDrawColor(...gris)
    doc.setLineWidth(0.3)
    doc.line(20, y, 190, y)
    y += 8
    doc.setFontSize(9)
    doc.setTextColor(...gris)
    doc.text(`Emitido por: ${clinica?.nombre || ''}`, 20, y)
    if (clinica?.direccion) doc.text(clinica.direccion, 20, y + 6)
    if (clinica?.telefono) doc.text(`Tel: ${clinica.telefono}`, 20, y + 12)
    doc.text(`Fecha de emisión: ${new Date().toLocaleDateString('es-CL')}`, 130, y)

    doc.setFontSize(7)
    doc.setTextColor(180, 180, 180)
    doc.text(
      'Los datos de esta ficha son de uso clínico exclusivo y están protegidos por la Ley 19.628 sobre protección de la vida privada.',
      20, 282, { maxWidth: 170 }
    )
    doc.text('VeteControl no comparte ni comercializa información de mascotas ni de sus dueños.', 20, 287, { maxWidth: 170 })

    doc.save(`certificado-vacunas-${mascota.nombre}.pdf`)
  }

  if (loading) return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh', fontFamily: 'sans-serif', color: '#888' }}>
      Cargando...
    </div>
  )
  if (!mascota) return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh', fontFamily: 'sans-serif', color: '#888' }}>
      Mascota no encontrada 🐾
    </div>
  )

  const hoy = new Date()
  const proxima = atenciones.find(a => a.proxima_fecha && new Date(a.proxima_fecha) >= hoy)
  const diasParaProxima = proxima
    ? Math.ceil((new Date(proxima.proxima_fecha).getTime() - hoy.getTime()) / 86400000)
    : null
  const telefonoWsp = clinica?.telefono
    ? clinica.telefono.replace(/\+/g, '').replace(/\s/g, '').replace(/[^0-9]/g, '')
    : null

  return (
    <div style={{ fontFamily: 'sans-serif', background: '#F5F2ED', minHeight: '100vh', paddingBottom: 60 }}>

      {/* BANNER MASCOTA PERDIDA */}
      {mascota.modo_perdido && (
        <div style={{ background: '#C0392B', padding: '14px 20px', textAlign: 'center' }}>
          <div style={{ fontSize: 16, fontWeight: 700, color: '#fff' }}>🆘 Esta mascota está perdida</div>
          <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.85)', marginTop: 4 }}>
            Si la encontraste, por favor reporta tu ubicación abajo
          </div>
        </div>
      )}

      {/* HEADER */}
      <div style={{ background: '#0F6E56', padding: '48px 24px 80px', position: 'relative' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 32 }}>
          <span style={{ fontSize: 11, letterSpacing: '0.18em', color: 'rgba(255,255,255,0.55)', textTransform: 'uppercase', fontWeight: 500 }}>VeteControl</span>
          <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.65)', background: 'rgba(255,255,255,0.12)', border: '1px solid rgba(255,255,255,0.18)', borderRadius: 100, padding: '4px 10px', fontWeight: 500 }}>
            ● Registrada por su clínica
          </span>
        </div>
        <div style={{ fontSize: 44, color: '#fff', lineHeight: 1, marginBottom: 6 }}>{mascota.nombre}</div>
        <div style={{ fontSize: 14, color: 'rgba(255,255,255,0.6)', fontWeight: 300 }}>
          {mascota.raza} · {mascota.sexo}
        </div>
        <div style={{ position: 'absolute', right: 24, bottom: -36 }}>
          <div style={{ width: 88, height: 88, borderRadius: '50%', background: '#E8F5F0', border: '4px solid #FDFCFA', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 42 }}>
            {mascota.emoji || '🐾'}
          </div>
        </div>
      </div>

      <div style={{ padding: '0 16px' }}>

        {/* ALERTA próxima visita */}
        {diasParaProxima !== null && diasParaProxima <= 14 && (
          <div style={{ marginTop: 52, background: '#FEF3E2', border: '1px solid rgba(184,92,0,0.18)', borderRadius: 10, padding: '12px 14px', display: 'flex', gap: 10 }}>
            <span style={{ fontSize: 16 }}>⚠️</span>
            <div>
              <div style={{ fontSize: 13, fontWeight: 500, color: '#B85C00' }}>Próxima visita en {diasParaProxima} días</div>
              <div style={{ fontSize: 12, color: '#8A4700', marginTop: 2 }}>{proxima.descripcion}</div>
            </div>
          </div>
        )}

        {/* STATS */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', marginTop: diasParaProxima !== null && diasParaProxima <= 14 ? 14 : 52, background: '#FDFCFA', border: '1px solid rgba(26,24,20,0.08)', borderRadius: 16, overflow: 'hidden' }}>
          {[
            { val: atenciones.find(a => a.peso)?.peso ? `${atenciones.find(a => a.peso).peso} kg` : '—', lbl: 'último peso' },
            { val: atenciones.length, lbl: 'atenciones' },
            { val: mascota.fecha_nacimiento ? `${Math.floor((hoy.getTime() - new Date(mascota.fecha_nacimiento).getTime()) / 31557600000)} años` : '—', lbl: 'edad' },
          ].map((s, i) => (
            <div key={i} style={{ padding: '16px 12px', textAlign: 'center', borderRight: i < 2 ? '1px solid rgba(26,24,20,0.08)' : 'none' }}>
              <div style={{ fontSize: 20, color: '#1A1814', lineHeight: 1 }}>{s.val}</div>
              <div style={{ fontSize: 10, color: '#A8A5A0', fontWeight: 500, marginTop: 4, letterSpacing: '0.05em' }}>{s.lbl}</div>
            </div>
          ))}
        </div>

        {/* SECCIÓN GPS — MASCOTA PERDIDA */}
        {mascota.modo_perdido && (
          <div style={{ background: '#FDFCFA', border: '2px solid #C0392B', borderRadius: 16, marginTop: 12, overflow: 'hidden' }}>
            <div style={{ padding: '14px 16px 10px', borderBottom: '1px solid rgba(192,57,43,0.15)', fontSize: 10, fontWeight: 500, letterSpacing: '0.14em', color: '#C0392B', textTransform: 'uppercase' }}>
              🆘 Reportar ubicación
            </div>
            <div style={{ padding: 16 }}>
              <div style={{ fontSize: 13, color: '#6B6760', marginBottom: 12, lineHeight: 1.5 }}>
                Si encontraste a <strong>{mascota.nombre}</strong>, puedes ayudar enviando tu ubicación actual al dueño.
              </div>
              {gpsEstado === 'idle' && (
                <>
                  <textarea
                    placeholder="Mensaje opcional (ej: está en el parque frente al mercado)"
                    value={mensajeGps}
                    onChange={e => setMensajeGps(e.target.value)}
                    style={{ width: '100%', padding: '10px 14px', border: '1px solid rgba(26,24,20,0.14)', borderRadius: 10, fontSize: 13, fontFamily: 'sans-serif', background: '#F5F2ED', outline: 'none', resize: 'vertical', minHeight: 70, boxSizing: 'border-box', marginBottom: 10 }}
                  />
                  <input
                    type="tel" inputMode="tel" autoComplete="tel"
                    placeholder="Tu teléfono de contacto (opcional)"
                    value={telefonoContacto}
                    onChange={e => { setTelefonoContacto(e.target.value); setTelError('') }}
                    style={{ width: '100%', padding: '10px 14px', border: '1px solid rgba(26,24,20,0.14)', borderRadius: 10, fontSize: 13, fontFamily: 'sans-serif', background: '#F5F2ED', outline: 'none', boxSizing: 'border-box', marginBottom: 4 }}
                  />
                  <div style={{ fontSize: 11, color: '#A8A5A0', marginBottom: 10, lineHeight: 1.4 }}>
                    Si lo dejas, lo verán la clínica y el dueño de la mascota (y la municipalidad, solo si lo tiene activado). No se muestra públicamente.
                  </div>
                  {telError && <div style={{ fontSize: 12, color: '#C0392B', marginBottom: 10 }}>{telError}</div>}
                  <button onClick={reportarUbicacion}
                    style={{ width: '100%', background: '#C0392B', color: '#fff', border: 'none', borderRadius: 12, padding: '14px', fontSize: 15, fontWeight: 700, cursor: 'pointer', fontFamily: 'sans-serif' }}>
                    📍 Enviar mi ubicación ahora
                  </button>
                  <div style={{ fontSize: 11, color: '#A8A5A0', textAlign: 'center', marginTop: 8 }}>
                    El dueño y su clínica verán tu ubicación, tu mensaje y tu teléfono. Si tu comuna participa, la municipalidad verá la zona aproximada y, solo si tiene activada esa opción, también tu mensaje y tu teléfono.
                  </div>
                </>
              )}
              {gpsEstado === 'cargando' && (
                <div style={{ textAlign: 'center', padding: '20px 0', color: '#6B6760', fontSize: 14 }}>
                  Obteniendo tu ubicación...
                </div>
              )}
              {gpsEstado === 'enviado' && (
                <div style={{ textAlign: 'center', padding: '16px 0' }}>
                  <div style={{ fontSize: 32, marginBottom: 8 }}>✅</div>
                  <div style={{ fontSize: 15, fontWeight: 500, color: '#0F6E56' }}>¡Ubicación enviada!</div>
                  <div style={{ fontSize: 13, color: '#6B6760', marginTop: 4 }}>El dueño de {mascota.nombre} fue notificado. ¡Muchas gracias!</div>
                </div>
              )}
              {gpsEstado === 'limite' && (
                <div style={{ textAlign: 'center', padding: '16px 0' }}>
                  <div style={{ fontSize: 32, marginBottom: 8 }}>🙏</div>
                  <div style={{ fontSize: 15, fontWeight: 500, color: '#0F6E56' }}>¡Gracias por ayudar!</div>
                  <div style={{ fontSize: 13, color: '#6B6760', marginTop: 4, lineHeight: 1.5 }}>Ya recibimos varios avisos de {mascota.nombre} y su dueño fue notificado. No necesitas enviar más por ahora.</div>
                </div>
              )}
              {gpsEstado === 'error' && (
                <div style={{ textAlign: 'center', padding: '16px 0' }}>
                  <div style={{ fontSize: 13, color: '#C0392B', marginBottom: 10 }}>{gpsError || 'No pudimos obtener tu ubicación. Intenta de nuevo.'}</div>
                  <button onClick={() => setGpsEstado('idle')} style={{ background: '#FDECEA', color: '#C0392B', border: 'none', borderRadius: 8, padding: '8px 16px', fontSize: 13, cursor: 'pointer', fontFamily: 'sans-serif' }}>
                    Reintentar
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ATENCIONES */}
        <div style={{ background: '#FDFCFA', border: '1px solid rgba(26,24,20,0.08)', borderRadius: 16, marginTop: 12, overflow: 'hidden' }}>
          <div style={{ padding: '14px 16px 10px', borderBottom: '1px solid rgba(26,24,20,0.08)', fontSize: 10, fontWeight: 500, letterSpacing: '0.14em', color: '#A8A5A0', textTransform: 'uppercase' }}>
            Últimas atenciones
          </div>
          {atenciones.slice(0, 5).map((a, i) => {
            const f = new Date(a.fecha)
            return (
              <div key={i} style={{ display: 'flex', gap: 12, padding: '12px 16px', borderBottom: i < Math.min(atenciones.length, 5) - 1 ? '1px solid rgba(26,24,20,0.08)' : 'none', alignItems: 'flex-start' }}>
                <div style={{ textAlign: 'center', minWidth: 36 }}>
                  <div style={{ fontSize: 20, lineHeight: 1 }}>{f.getDate()}</div>
                  <div style={{ fontSize: 10, color: '#A8A5A0', fontWeight: 500, letterSpacing: '0.05em' }}>
                    {f.toLocaleString('es-CL', { month: 'short' }).toUpperCase()}
                  </div>
                </div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 13, fontWeight: 500 }}>{a.tipo}</div>
                  <div style={{ fontSize: 12, color: '#6B6760', marginTop: 3 }}>{a.descripcion}</div>
                  {a.veterinario && <div style={{ fontSize: 11, color: '#A8A5A0', marginTop: 4 }}>{a.veterinario}</div>}
                </div>
                {a.peso && <div style={{ fontSize: 12, color: '#A8A5A0' }}>{a.peso} kg</div>}
              </div>
            )
          })}
        </div>

        {/* BOTÓN PDF */}
        <button onClick={generarCertificado} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, background: '#1A1814', color: '#fff', border: 'none', borderRadius: 12, padding: '13px 24px', fontSize: 14, fontWeight: 600, width: '100%', marginTop: 12, cursor: 'pointer', fontFamily: 'sans-serif', boxSizing: 'border-box' }}>
          📄 Descargar Certificado de Vacunas (PDF)
        </button>

        {/* VETERINARIA */}
        {clinica && (
          <div style={{ background: '#FDFCFA', border: '1px solid rgba(26,24,20,0.08)', borderRadius: 16, marginTop: 12, overflow: 'hidden' }}>
            <div style={{ padding: '14px 16px 10px', borderBottom: '1px solid rgba(26,24,20,0.08)', fontSize: 10, fontWeight: 500, letterSpacing: '0.14em', color: '#A8A5A0', textTransform: 'uppercase' }}>
              Tu veterinaria
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '14px 16px' }}>
              <div style={{ width: 44, height: 44, borderRadius: 12, background: '#E8F5F0', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20, flexShrink: 0, overflow: 'hidden' }}>
                {clinica.logo_url
                  ? <img src={clinica.logo_url} alt={clinica.nombre} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  : '🏥'
                }
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 14, fontWeight: 500 }}>{clinica.nombre}</div>
                <div style={{ fontSize: 12, color: '#A8A5A0', marginTop: 2 }}>{clinica.direccion}</div>
              </div>
              {clinica.telefono && (
                <a href={`tel:${clinica.telefono}`} style={{ background: '#0F6E56', color: '#fff', border: 'none', borderRadius: 10, padding: '9px 16px', fontSize: 13, fontWeight: 500, textDecoration: 'none' }}>
                  Llamar
                </a>
              )}
            </div>
            {telefonoWsp && (
              <div style={{ padding: '0 16px 16px' }}>
                <a href={`https://wa.me/${telefonoWsp}?text=${encodeURIComponent(`Hola, quiero agendar una hora para ${mascota.nombre}`)}`}
                  target="_blank" rel="noopener noreferrer"
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, background: '#25D366', color: '#fff', borderRadius: 12, padding: '13px 24px', fontSize: 14, fontWeight: 600, textDecoration: 'none', width: '100%', boxSizing: 'border-box' }}>
                  💬 Pedir hora por WhatsApp
                </a>
              </div>
            )}
          </div>
        )}

        {/* BOTÓN MODO PERDIDO (requiere PIN del dueño) */}
        <div style={{ marginTop: 24, textAlign: 'center' }}>
          {!pinAccion && (!mascota.modo_perdido ? (
            <button onClick={() => abrirPin('activar')}
              style={{ background: 'none', border: '1px solid rgba(192,57,43,0.3)', borderRadius: 8, padding: '8px 16px', fontSize: 12, color: '#C0392B', cursor: 'pointer', fontFamily: 'sans-serif' }}>
              🆘 Reportar mascota perdida
            </button>
          ) : (
            <button onClick={() => abrirPin('desactivar')}
              style={{ background: 'none', border: '1px solid rgba(15,110,86,0.3)', borderRadius: 8, padding: '8px 16px', fontSize: 12, color: '#0F6E56', cursor: 'pointer', fontFamily: 'sans-serif' }}>
              ✅ Marcar como encontrada
            </button>
          ))}

          {pinAccion && (
            <form onSubmit={confirmarPin}
              style={{ background: '#FDFCFA', border: '1px solid rgba(26,24,20,0.08)', borderRadius: 16, padding: 16, maxWidth: 300, margin: '0 auto', fontFamily: 'sans-serif' }}>
              <div style={{ fontSize: 13, color: '#1A1814', fontWeight: 500, marginBottom: 4 }}>
                {pinAccion === 'activar' ? `Reportar a ${mascota.nombre} como perdida` : `Marcar a ${mascota.nombre} como encontrada`}
              </div>
              <div style={{ fontSize: 12, color: '#6B6760', marginBottom: 12 }}>Ingresa el PIN que te entregó tu veterinaria</div>
              <input
                type="password" inputMode="numeric" autoComplete="off" maxLength={6} required autoFocus
                value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, ''))}
                placeholder="PIN"
                style={{ width: '100%', boxSizing: 'border-box', textAlign: 'center', letterSpacing: '0.4em', fontSize: 20, padding: '10px 14px', border: '1px solid rgba(26,24,20,0.14)', borderRadius: 10, background: '#F5F2ED', outline: 'none', marginBottom: 10 }}
              />
              {pinError && <div style={{ fontSize: 12, color: '#C0392B', marginBottom: 10 }}>{pinError}</div>}
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" onClick={() => setPinAccion(null)}
                  style={{ flex: 1, background: '#F5F2ED', border: '1px solid rgba(26,24,20,0.14)', borderRadius: 8, padding: 10, fontSize: 13, cursor: 'pointer' }}>
                  Cancelar
                </button>
                <button type="submit" disabled={pinLoading || pin.length < 4}
                  style={{ flex: 1, background: '#0F6E56', color: '#fff', border: 'none', borderRadius: 8, padding: 10, fontSize: 13, cursor: 'pointer', opacity: pinLoading || pin.length < 4 ? 0.6 : 1 }}>
                  {pinLoading ? 'Verificando...' : 'Confirmar'}
                </button>
              </div>
            </form>
          )}
        </div>

        {/* PIE LEGAL */}
        <div style={{ marginTop: 24, background: 'rgba(26,24,20,0.04)', borderRadius: 10, padding: '12px 14px' }}>
          <p style={{ fontSize: 10, color: '#A8A5A0', lineHeight: 1.6, margin: 0 }}>
            Los datos de esta ficha son de uso clínico exclusivo y están protegidos por la <strong>Ley 19.628</strong> sobre protección de la vida privada. VeteControl no comparte ni comercializa información de mascotas ni de sus dueños.
          </p>
        </div>

        <div style={{ marginTop: 24, textAlign: 'center' }}>
          <div style={{ fontSize: 11, fontWeight: 500, letterSpacing: '0.16em', color: '#A8A5A0', textTransform: 'uppercase' }}>VeteControl</div>
          <div style={{ fontSize: 11, color: '#A8A5A0', marginTop: 4 }}>{window.location.host}/carnet/{slug}</div>
        </div>

      </div>
    </div>
  )
}