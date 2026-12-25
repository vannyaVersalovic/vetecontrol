import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'

export interface PuntoPerdida {
  nombre: string
  especie: string | null
  raza: string | null
  emoji: string | null
  clinica: string
  desde: string
  ultimo_aviso: string | null
  ultima_latitud: number | null
  ultima_longitud: number | null
}

export interface PuntoAviso {
  nombre: string
  emoji: string | null
  clinica: string
  fecha: string
  latitud: number
  longitud: number
}

export interface Foco {
  tipo: 'perdida' | 'aviso'
  indice: number
  n: number // cambia en cada clic para volver a enfocar el mismo punto
}

// Centro por defecto (Curicó). A futuro puede venir de la tabla municipalidades.
const CENTRO_DEFECTO: [number, number] = [-34.9857, -71.2394]

function esc(texto: string) {
  const mapa: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
  return texto.replace(/[&<>"']/g, c => mapa[c])
}

function fmt(f?: string | null) {
  return f ? new Date(f).toLocaleString('es-CL', { dateStyle: 'medium', timeStyle: 'short' }) : ''
}

function iconoPerdida(emoji: string | null) {
  const color = '#C0392B'
  return L.divIcon({
    className: '',
    html: `<div style="position:relative;width:44px;height:44px;border-radius:50%;background:#fff;border:3px solid ${color};display:flex;align-items:center;justify-content:center;font-size:22px;box-shadow:0 2px 8px rgba(0,0,0,0.35)">${esc(emoji || '🐾')}<div style="position:absolute;bottom:-9px;left:50%;margin-left:-6px;width:12px;height:12px;background:#fff;border-right:3px solid ${color};border-bottom:3px solid ${color};transform:rotate(45deg)"></div></div>`,
    iconSize: [44, 44],
    iconAnchor: [22, 53],
    popupAnchor: [0, -50],
  })
}

function iconoAviso(emoji: string | null) {
  const color = '#2980B9'
  return L.divIcon({
    className: '',
    html: `<div style="width:28px;height:28px;border-radius:50%;background:#fff;border:2px solid ${color};display:flex;align-items:center;justify-content:center;font-size:14px;box-shadow:0 1px 5px rgba(0,0,0,0.3)">${esc(emoji || '🐾')}</div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    popupAnchor: [0, -14],
  })
}

function enlace(lat: number, lng: number) {
  return `https://www.google.com/maps?q=${lat},${lng}`
}

function popupPerdida(p: PuntoPerdida, lat: number, lng: number) {
  return `<div style="font-family:sans-serif;font-size:13px;line-height:1.5">
    <strong>${esc(p.nombre)}</strong><br>
    ${esc([p.especie, p.raza].filter(Boolean).join(' · '))}<br>
    Perdida desde ${esc(fmt(p.desde))}<br>
    Clínica: ${esc(p.clinica)}<br>
    <a href="${enlace(lat, lng)}" target="_blank" rel="noreferrer">Abrir en Google Maps</a>
  </div>`
}

function popupAviso(a: PuntoAviso) {
  return `<div style="font-family:sans-serif;font-size:13px;line-height:1.5">
    <strong>${esc(a.nombre)}</strong> · aviso de ubicación<br>
    ${esc(fmt(a.fecha))}<br>
    Clínica: ${esc(a.clinica)}<br>
    <a href="${enlace(a.latitud, a.longitud)}" target="_blank" rel="noreferrer">Abrir en Google Maps</a>
  </div>`
}

export default function MapaAlertas({ perdidas, avisos, foco, centro }: { perdidas: PuntoPerdida[]; avisos: PuntoAviso[]; foco: Foco | null; centro?: { lat: number | null; lng: number | null } | null }) {
  const centroInicial: [number, number] = centro && centro.lat !== null && centro.lng !== null ? [centro.lat, centro.lng] : CENTRO_DEFECTO
  const contenedor = useRef<HTMLDivElement | null>(null)
  const mapa = useRef<L.Map | null>(null)
  const capaPerdidas = useRef<L.LayerGroup | null>(null)
  const capaAvisos = useRef<L.LayerGroup | null>(null)
  const marcadores = useRef<Map<string, L.Marker>>(new Map())
  const [verPerdidas, setVerPerdidas] = useState(true)
  const [verAvisos, setVerAvisos] = useState(true)

  const perdidasConUbicacion = perdidas.filter(p => p.ultima_latitud !== null && p.ultima_longitud !== null).length
  const perdidasSinUbicacion = perdidas.length - perdidasConUbicacion

  // Crear el mapa una sola vez
  useEffect(() => {
    if (!contenedor.current) return
    const m = L.map(contenedor.current, { scrollWheelZoom: false }).setView(centroInicial, 13)
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; Colaboradores de OpenStreetMap',
    }).addTo(m)
    capaAvisos.current = L.layerGroup().addTo(m)
    capaPerdidas.current = L.layerGroup().addTo(m)
    mapa.current = m
    setTimeout(() => m.invalidateSize(), 0)
    return () => {
      m.remove()
      mapa.current = null
    }
  }, [])

  // Dibujar los puntos (las perdidas quedan por encima de los avisos)
  useEffect(() => {
    const gP = capaPerdidas.current
    const gA = capaAvisos.current
    if (!gP || !gA) return
    gP.clearLayers()
    gA.clearLayers()
    marcadores.current.clear()

    if (verAvisos) {
      avisos.forEach((a, i) => {
        const mk = L.marker([a.latitud, a.longitud], { icon: iconoAviso(a.emoji) }).bindPopup(popupAviso(a))
        mk.addTo(gA)
        marcadores.current.set(`aviso-${i}`, mk)
      })
    }
    if (verPerdidas) {
      perdidas.forEach((p, i) => {
        if (p.ultima_latitud === null || p.ultima_longitud === null) return
        const mk = L.marker([p.ultima_latitud, p.ultima_longitud], { icon: iconoPerdida(p.emoji), zIndexOffset: 1000 })
          .bindPopup(popupPerdida(p, p.ultima_latitud, p.ultima_longitud))
        mk.addTo(gP)
        marcadores.current.set(`perdida-${i}`, mk)
      })
    }
  }, [perdidas, avisos, verPerdidas, verAvisos])

  // Ajustar el zoom para ver todos los puntos cuando cambian los datos
  useEffect(() => {
    const m = mapa.current
    if (!m) return
    const puntos: [number, number][] = []
    perdidas.forEach(p => { if (p.ultima_latitud !== null && p.ultima_longitud !== null) puntos.push([p.ultima_latitud, p.ultima_longitud]) })
    avisos.forEach(a => puntos.push([a.latitud, a.longitud]))
    if (puntos.length > 0) m.fitBounds(L.latLngBounds(puntos), { padding: [40, 40], maxZoom: 16 })
    else m.setView(centroInicial, 13)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [perdidas, avisos])

  // Enfocar un punto cuando se pulsa "Ver en el mapa" en las listas
  useEffect(() => {
    if (!foco || !mapa.current) return
    const mk = marcadores.current.get(`${foco.tipo}-${foco.indice}`)
    if (!mk) return
    contenedor.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    mapa.current.flyTo(mk.getLatLng(), 16)
    mk.openPopup()
  }, [foco])

  const chip = (activo: boolean, color: string) => ({
    background: activo ? color : '#F5F2ED',
    color: activo ? '#fff' : '#6B6760',
    border: 'none',
    borderRadius: 100,
    padding: '6px 12px',
    fontSize: 12,
    cursor: 'pointer',
  })

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
        <button onClick={() => setVerPerdidas(v => !v)} style={chip(verPerdidas, '#C0392B')}>
          🔴 Perdidas ahora ({perdidasConUbicacion})
        </button>
        <button onClick={() => setVerAvisos(v => !v)} style={chip(verAvisos, '#2980B9')}>
          🔵 Avisos de ubicación ({avisos.length})
        </button>
      </div>
      <div style={{ position: 'relative', zIndex: 0, isolation: 'isolate', borderRadius: 16, overflow: 'hidden', border: '1px solid rgba(26,24,20,0.1)' }}>
        <div ref={contenedor} style={{ height: 320, width: '100%' }} />
      </div>
      <div style={{ fontSize: 11, color: '#A8A5A0', marginTop: 8, lineHeight: 1.5 }}>
        Las posiciones son aproximadas (unos 100 m).
        {perdidasSinUbicacion > 0 && ` ${perdidasSinUbicacion} ${perdidasSinUbicacion === 1 ? 'mascota perdida aún no tiene' : 'mascotas perdidas aún no tienen'} ubicación: aparecerá en el mapa cuando alguien envíe un aviso.`}
      </div>
    </div>
  )
}
