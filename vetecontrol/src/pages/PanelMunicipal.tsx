import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import MapaAlertas from './MapaAlertas'
import InvitacionesMunicipal from './InvitacionesMunicipal'
import type { Foco } from './MapaAlertas'

interface PerdidaActiva {
  nombre: string
  especie: string | null
  raza: string | null
  emoji: string | null
  clinica: string
  clinica_telefono: string | null
  desde: string
  ultimo_aviso: string | null
  ultima_latitud: number | null
  ultima_longitud: number | null
  ultimo_mensaje?: string | null
  ultimo_telefono_contacto?: string | null
}

interface AvisoReciente {
  nombre: string
  emoji: string | null
  clinica: string
  fecha: string
  latitud: number
  longitud: number
  mensaje?: string | null
  telefono_contacto?: string | null
}

interface Panel {
  municipalidad: { nombre: string; comuna: string }
  centro?: { lat: number | null; lng: number | null }
  config: { ver_mensaje_avisos: boolean; ver_telefono_avisos: boolean; puede_configurar: boolean }
  programa: {
    mascotas: number
    atenciones_total: number
    atenciones_30d: number
    stickers_total: number
    stickers_activados: number
    atenciones_por_tipo: { tipo: string; total: number }[]
  }
  comuna: {
    clinicas_que_comparten: number
    perdidas_activas: number
    reencontradas_30d: number
    reencontradas_total: number
    avisos_30d: number
  }
  perdidas_activas: PerdidaActiva[]
  avisos_recientes: AvisoReciente[]
}

const card = {
  background: '#FDFCFA',
  border: '1px solid rgba(26,24,20,0.08)',
  borderRadius: 16,
  padding: 16,
  marginBottom: 12,
}
const titulo = {
  fontSize: 12,
  fontWeight: 500,
  letterSpacing: '0.08em',
  textTransform: 'uppercase' as const,
  color: '#A8A5A0',
  margin: '24px 0 10px',
}
const botonMapa = {
  background: '#0F6E56',
  color: '#fff',
  borderRadius: 8,
  padding: '7px 12px',
  fontSize: 12,
  textDecoration: 'none',
  display: 'inline-block',
}
const botonClaro = {
  background: '#E8F5F0',
  color: '#0F6E56',
  borderRadius: 8,
  padding: '7px 12px',
  fontSize: 12,
  textDecoration: 'none',
  display: 'inline-block',
}

function fmtFecha(f?: string | null) {
  if (!f) return ''
  return new Date(f).toLocaleString('es-CL', { dateStyle: 'medium', timeStyle: 'short' })
}

function Kpi({ valor, etiqueta, destacado }: { valor: string | number; etiqueta: string; destacado?: boolean }) {
  return (
    <div style={{ ...card, marginBottom: 0, textAlign: 'center', borderColor: destacado ? 'rgba(192,57,43,0.35)' : 'rgba(26,24,20,0.08)' }}>
      <div style={{ fontSize: 28, fontWeight: 500, color: destacado ? '#C0392B' : '#0F6E56' }}>{valor}</div>
      <div style={{ fontSize: 12, color: '#6B6760', marginTop: 4 }}>{etiqueta}</div>
    </div>
  )
}

export default function PanelMunicipal({ onVolver }: { onVolver: () => void }) {
  const [panel, setPanel] = useState<Panel | null>(null)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState('')
  const [foco, setFoco] = useState<Foco | null>(null)
  const [guardandoConfig, setGuardandoConfig] = useState(false)

  async function cargar() {
    setCargando(true)
    setError('')
    const { data, error } = await supabase.rpc('panel_municipal')
    if (error || !data) {
      console.error('Error al cargar el panel municipal:', error)
      setError('No tienes acceso al panel municipal o no se pudo cargar. Intenta de nuevo.')
      setPanel(null)
    } else {
      setPanel(data as Panel)
    }
    setCargando(false)
  }

  useEffect(() => { cargar() }, [])

  async function cambiarOpcion(verMensaje: boolean, verTelefono: boolean) {
    setGuardandoConfig(true)
    const { error } = await supabase.rpc('configurar_privacidad_municipal', { p_ver_mensaje: verMensaje, p_ver_telefono: verTelefono })
    setGuardandoConfig(false)
    if (error) { alert('No se pudo guardar la opción. Intenta de nuevo.'); return }
    cargar()
  }

  function descargarCSV() {
    if (!panel) return
    const conMensaje = panel.config.ver_mensaje_avisos
    const conTelefono = panel.config.ver_telefono_avisos
    const extra = (m?: string | null, t?: string | null) => [...(conMensaje ? [m ?? ''] : []), ...(conTelefono ? [t ?? ''] : [])]
    const filas: string[][] = [
      ['Tipo', 'Mascota', 'Especie', 'Raza', 'Clínica', 'Fecha', 'Latitud (aprox.)', 'Longitud (aprox.)',
        ...(conMensaje ? ['Mensaje'] : []), ...(conTelefono ? ['Teléfono de contacto'] : [])],
    ]
    panel.perdidas_activas.forEach(p => filas.push([
      'Perdida activa', p.nombre, p.especie ?? '', p.raza ?? '', p.clinica, p.desde,
      String(p.ultima_latitud ?? ''), String(p.ultima_longitud ?? ''),
      ...extra(p.ultimo_mensaje, p.ultimo_telefono_contacto),
    ]))
    panel.avisos_recientes.forEach(a => filas.push([
      'Aviso de ubicación', a.nombre, '', '', a.clinica, a.fecha, String(a.latitud), String(a.longitud),
      ...extra(a.mensaje, a.telefono_contacto),
    ]))
    // Separador ";" y BOM para que Excel en español lo abra bien
    const csv = '\ufeff' + filas.map(f => f.map(c => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\r\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }))
    const a = document.createElement('a')
    const comuna = panel.municipalidad.comuna.normalize('NFD').replace(/[^\w-]/g, '')
    a.href = url
    a.download = `alertas-${comuna}-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const cabecera = (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, margin: '20px 0 6px' }}>
      <button onClick={onVolver} style={{ background: 'none', border: 'none', fontSize: 20, cursor: 'pointer' }}>←</button>
      <div style={{ flex: 1 }}>
        <div style={{ fontSize: 18, fontWeight: 500 }}>🏛️ Panel municipal</div>
        <div style={{ fontSize: 13, color: '#A8A5A0' }}>{panel ? `${panel.municipalidad.nombre} · ${panel.municipalidad.comuna}` : ''}</div>
      </div>
      <button onClick={cargar} style={{ background: '#E8F5F0', color: '#0F6E56', border: 'none', borderRadius: 8, padding: '8px 12px', fontSize: 12, cursor: 'pointer' }}>↻ Actualizar</button>
    </div>
  )

  if (cargando) return <>{cabecera}<div style={{ ...card, textAlign: 'center', color: '#6B6760' }}>Cargando panel...</div></>
  if (error || !panel) return <>{cabecera}<div style={{ ...card, color: '#C0392B', fontSize: 14 }}>{error}</div></>

  const { programa, comuna } = panel
  const totalCasos = comuna.reencontradas_total + comuna.perdidas_activas
  const tasa = totalCasos > 0 ? Math.round((comuna.reencontradas_total / totalCasos) * 100) : null
  const maxTipo = Math.max(1, ...programa.atenciones_por_tipo.map(t => t.total))

  return (
    <>
      {cabecera}

      <div style={titulo}>Mapa de alertas</div>
      <MapaAlertas perdidas={panel.perdidas_activas} avisos={panel.avisos_recientes} foco={foco} centro={panel.centro} />

      <div style={titulo}>Mascotas perdidas en la comuna</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 10 }}>
        <Kpi valor={comuna.perdidas_activas} etiqueta="Perdidas ahora" destacado={comuna.perdidas_activas > 0} />
        <Kpi valor={comuna.reencontradas_30d} etiqueta="Reencontradas (30 días)" />
        <Kpi valor={tasa === null ? '—' : `${tasa}%`} etiqueta="Tasa de reencuentro (histórica)" />
        <Kpi valor={comuna.avisos_30d} etiqueta="Avisos de ubicación (30 días)" />
      </div>
      <div style={{ fontSize: 12, color: '#A8A5A0', marginTop: 8 }}>
        Incluye tu programa y {comuna.clinicas_que_comparten} {comuna.clinicas_que_comparten === 1 ? 'clínica' : 'clínicas'} de la comuna que comparten alertas.
      </div>

      <div style={titulo}>Mi programa municipal</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 10 }}>
        <Kpi valor={programa.mascotas} etiqueta="Mascotas registradas" />
        <Kpi valor={programa.atenciones_30d} etiqueta="Atenciones (30 días)" />
        <Kpi valor={programa.atenciones_total} etiqueta="Atenciones totales" />
        <Kpi valor={`${programa.stickers_activados}/${programa.stickers_total}`} etiqueta="Stickers activados" />
      </div>

      {programa.atenciones_por_tipo.length > 0 && (
        <div style={{ ...card, marginTop: 12 }}>
          <div style={{ fontSize: 13, fontWeight: 500, marginBottom: 10 }}>Atenciones por tipo</div>
          {programa.atenciones_por_tipo.map(t => (
            <div key={t.tipo} style={{ marginBottom: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: '#6B6760', marginBottom: 3 }}>
                <span>{t.tipo}</span><span>{t.total}</span>
              </div>
              <div style={{ background: '#F5F2ED', borderRadius: 100, height: 8 }}>
                <div style={{ width: `${(t.total / maxTipo) * 100}%`, background: '#0F6E56', borderRadius: 100, height: 8 }} />
              </div>
            </div>
          ))}
        </div>
      )}

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={titulo}>Perdidas ahora</div>
        <button onClick={descargarCSV} style={{ background: '#1A1814', color: '#fff', border: 'none', borderRadius: 8, padding: '7px 12px', fontSize: 12, cursor: 'pointer', marginTop: 14 }}>
          ⬇️ Exportar CSV
        </button>
      </div>

      {panel.perdidas_activas.length === 0 && (
        <div style={{ ...card, textAlign: 'center', color: '#6B6760', fontSize: 14 }}>No hay mascotas perdidas en este momento. 🎉</div>
      )}
      {panel.perdidas_activas.map((p, i) => (
        <div key={i} style={{ ...card, borderColor: 'rgba(192,57,43,0.3)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
            <div style={{ fontSize: 26 }}>{p.emoji || '🐾'}</div>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 15, fontWeight: 500 }}>{p.nombre}</div>
              <div style={{ fontSize: 12, color: '#A8A5A0' }}>{[p.especie, p.raza].filter(Boolean).join(' · ')}</div>
            </div>
          </div>
          <div style={{ fontSize: 12, color: '#6B6760', lineHeight: 1.6, marginBottom: 10 }}>
            Perdida desde {fmtFecha(p.desde)}<br />
            Clínica: {p.clinica}
            {p.ultimo_aviso && <><br />Último aviso de ubicación: {fmtFecha(p.ultimo_aviso)}</>}
          </div>
          {p.ultimo_mensaje && (
            <div style={{ background: '#F5F2ED', borderRadius: 10, padding: '8px 10px', fontSize: 12, color: '#1A1814', marginBottom: 10, lineHeight: 1.5 }}>“{p.ultimo_mensaje}”</div>
          )}
          {p.ultimo_telefono_contacto && (
            <div style={{ fontSize: 12, color: '#1A1814', marginBottom: 10 }}>📞 Contacto de quien la encontró: <a href={`tel:${p.ultimo_telefono_contacto}`} style={{ color: '#0F6E56' }}>{p.ultimo_telefono_contacto}</a></div>
          )}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {p.ultima_latitud !== null && p.ultima_longitud !== null && (
              <button onClick={() => setFoco({ tipo: 'perdida', indice: i, n: Date.now() })} style={{ ...botonMapa, border: 'none', cursor: 'pointer' }}>📍 Ver en el mapa</button>
            )}
            {p.clinica_telefono && <a href={`tel:${p.clinica_telefono}`} style={botonClaro}>📞 Llamar a la clínica</a>}
          </div>
        </div>
      ))}

      <div style={titulo}>Avisos de ubicación recientes</div>
      {panel.avisos_recientes.length === 0 && (
        <div style={{ ...card, textAlign: 'center', color: '#6B6760', fontSize: 14 }}>Sin avisos en los últimos 30 días.</div>
      )}
      {panel.avisos_recientes.map((a, i) => (
        <div key={i} style={{ ...card, display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ fontSize: 22 }}>{a.emoji || '🐾'}</div>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 14, fontWeight: 500 }}>{a.nombre}</div>
            <div style={{ fontSize: 12, color: '#A8A5A0' }}>{fmtFecha(a.fecha)} · {a.clinica}</div>
            {a.mensaje && <div style={{ fontSize: 12, color: '#1A1814', marginTop: 4 }}>“{a.mensaje}”</div>}
            {a.telefono_contacto && <div style={{ fontSize: 12, marginTop: 4 }}>📞 <a href={`tel:${a.telefono_contacto}`} style={{ color: '#0F6E56' }}>{a.telefono_contacto}</a></div>}
          </div>
          <button onClick={() => setFoco({ tipo: 'aviso', indice: i, n: Date.now() })} style={{ ...botonMapa, border: 'none', cursor: 'pointer' }}>📍 En el mapa</button>
        </div>
      ))}

      {panel.config.puede_configurar && <InvitacionesMunicipal municipalidad={panel.municipalidad.nombre} />}

      {panel.config.puede_configurar && (
        <div style={{ ...card, marginTop: 20 }}>
          <div style={{ fontSize: 14, fontWeight: 500, marginBottom: 4 }}>🔒 Privacidad de los avisos</div>
          <div style={{ fontSize: 12, color: '#6B6760', lineHeight: 1.5, marginBottom: 12 }}>
            Quien encuentra una mascota puede dejar un mensaje y un teléfono. Por defecto la municipalidad no los ve; tú decides si quieres verlos.
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 13, marginBottom: 10, cursor: 'pointer' }}>
            <input type="checkbox" checked={panel.config.ver_mensaje_avisos} disabled={guardandoConfig}
              onChange={e => cambiarOpcion(e.target.checked, panel.config.ver_telefono_avisos)} style={{ width: 18, height: 18 }} />
            Ver el mensaje de quien encontró la mascota
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 13, cursor: 'pointer' }}>
            <input type="checkbox" checked={panel.config.ver_telefono_avisos} disabled={guardandoConfig}
              onChange={e => cambiarOpcion(panel.config.ver_mensaje_avisos, e.target.checked)} style={{ width: 18, height: 18 }} />
            Ver su teléfono de contacto
          </label>
        </div>
      )}

      <div style={{ fontSize: 11, color: '#A8A5A0', lineHeight: 1.5, margin: '20px 0 8px' }}>
        De las clínicas privadas solo se muestran alertas mínimas de mascotas perdidas, sin datos del dueño ni fichas, y con ubicaciones aproximadas (unos 100 m).
        {panel.config.ver_mensaje_avisos || panel.config.ver_telefono_avisos
          ? ' Tienes activada la opción de ver el mensaje y/o el teléfono de quien encontró la mascota.'
          : ' El mensaje y el teléfono de quien encontró la mascota no se muestran.'}
        {' '}Cada clínica puede dejar de compartir sus alertas.
      </div>
    </>
  )
}
