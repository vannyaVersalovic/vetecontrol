import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import jsPDF from 'jspdf'
const PanelMunicipal = lazy(() => import('./PanelMunicipal'))

type Vista = 'mascotas' | 'nueva-mascota' | 'editar-mascota' | 'nueva-atencion' | 'historial' | 'qr' | 'clinica' | 'stickers' | 'avisos' | 'municipal'

export default function Dashboard({ onPlataforma }: { onPlataforma?: () => void } = {}) {
  const [mascotas, setMascotas] = useState<any[]>([])
  const [clinica, setClinica] = useState<any>(null)
  const [vista, setVista] = useState<Vista>('mascotas')
  const [mascotaActiva, setMascotaActiva] = useState<any>(null)
  const [atenciones, setAtenciones] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [stickersList, setStickersList] = useState<any[]>([])
  const [exportando, setExportando] = useState(false)
  const [esAdmin, setEsAdmin] = useState(true)
  const [adhesiones, setAdhesiones] = useState<any[]>([])
  const vistaInicialAplicada = useRef(false)
  const [avisos, setAvisos] = useState<any[]>([])
  const [filtroAvisos, setFiltroAvisos] = useState<'activos' | 'historial'>('activos')
  const [pinModal, setPinModal] = useState<{ nombre: string; pin: string } | null>(null)

  const [fNombre, setFNombre] = useState('')
  const [fRaza, setFRaza] = useState('')
  const [fSexo, setFSexo] = useState('macho')
  const [fEspecie, setFEspecie] = useState('perro')
  const [fNacimiento, setFNacimiento] = useState('')
  const [fEmoji, setFEmoji] = useState('🐶')
  const [fTelDueno, setFTelDueno] = useState('')
  const [fCallmebotKey, setFCallmebotKey] = useState('')

  const [aTipo, setATipo] = useState('')
  const [aDesc, setADesc] = useState('')
  const [aPeso, setAPeso] = useState('')
  const [aFecha, setAFecha] = useState(new Date().toISOString().split('T')[0])
  const [aVet, setAVet] = useState('')
  const [aProxima, setAProxima] = useState('')

  const [cNombre, setCNombre] = useState('')
  const [cTelefono, setCTelefono] = useState('')
  const [cDireccion, setCDireccion] = useState('')
  const [cLogoUrl, setCLogoUrl] = useState('')
  const [subiendoLogo, setSubiendoLogo] = useState(false)
  const [guardandoClinica, setGuardandoClinica] = useState(false)

  const [nuevaPass, setNuevaPass] = useState('')
  const [confirmarPass, setConfirmarPass] = useState('')
  const [errorPass, setErrorPass] = useState('')
  const [exitoPass, setExitoPass] = useState(false)
  const [cambiandoPass, setCambiandoPass] = useState(false)

  useEffect(() => { cargarDatos() }, [])

  function clinicaActiva() {
    if (!clinica) return false
    if (!clinica.activa) return false
    if (clinica.suscripcion_hasta) {
      const vence = new Date(clinica.suscripcion_hasta)
      if (vence < new Date()) return false
    }
    return true
  }

  function limiteMascotasAlcanzado() {
    if (!clinica) return false
    if (clinica.max_mascotas === null) return false
    return mascotas.length >= clinica.max_mascotas
  }

  async function cargarDatos() {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return
    // Las políticas RLS solo devuelven clínicas de las que eres dueño o miembro del equipo
    const { data: c } = await supabase.from('clinicas').select('*').order('tipo', { ascending: false }).limit(1).maybeSingle()
    setClinica(c)
    if (c) {
      // El equipo municipal entra directo a su panel; las clínicas, a sus mascotas
      if (c.tipo === 'municipal' && !vistaInicialAplicada.current) {
        vistaInicialAplicada.current = true
        setVista('municipal')
      }
      if (c.user_id === user.id) {
        setEsAdmin(true)
      } else {
        const { data: mi } = await supabase.from('miembros_clinica').select('rol').eq('clinica_id', c.id).eq('user_id', user.id).maybeSingle()
        setEsAdmin(mi?.rol === 'admin')
      }
      const { data: m } = await supabase.from('mascotas').select('*').eq('clinica_id', c.id).order('created_at', { ascending: false })
      setMascotas(m || [])
      const { data: st } = await supabase.from('stickers').select('*, mascotas(nombre, emoji, slug)').eq('clinica_id', c.id).order('created_at', { ascending: false })
      setStickersList(st || [])
      // Avisos de mascotas perdidas (las políticas RLS limitan el resultado a tu clínica)
      const { data: av } = await supabase.from('avisos_perdida').select('*').order('fecha', { ascending: false }).limit(50)
      setAvisos(av || [])
    }
    setLoading(false)
  }

  async function activarSticker(stickerId: string, mascotaId: string) {
    await supabase.from('stickers').update({ mascota_id: mascotaId, activado: true }).eq('id', stickerId)
    cargarDatos()
  }

  async function desactivarSticker(stickerId: string) {
    if (!confirm('¿Desactivar este sticker? La mascota ya no estará vinculada a este código QR.')) return
    await supabase.from('stickers').update({ mascota_id: null, activado: false }).eq('id', stickerId)
    cargarDatos()
  }

  async function cargarAtenciones(mascotaId: string) {
    const { data } = await supabase.from('atenciones').select('*').eq('mascota_id', mascotaId).order('fecha', { ascending: false })
    setAtenciones(data || [])
  }

  async function exportarQRsPDF() {
    const sinActivar = stickersList.filter(s => !s.activado)
    if (sinActivar.length === 0) {
      alert('No hay stickers disponibles para exportar.')
      return
    }
    setExportando(true)
    try {
      const doc = new jsPDF({ unit: 'mm', format: 'a4' })
      const verde = [15, 110, 86] as [number, number, number]

      const agregarHeader = (pagina: number) => {
        doc.setFillColor(...verde)
        doc.rect(0, 0, 210, 18, 'F')
        doc.setTextColor(255, 255, 255)
        doc.setFontSize(10)
        doc.setFont('helvetica', 'bold')
        doc.text('VETECONTROL · Stickers QR', 14, 7)
        doc.setFont('helvetica', 'normal')
        doc.setFontSize(8)
        const info = pagina === 0
          ? `${clinica?.nombre || ''} · ${sinActivar.length} códigos · ${new Date().toLocaleDateString('es-CL')}`
          : `${clinica?.nombre || ''} · Página ${pagina + 1}`
        doc.text(info, 14, 13)
      }

      agregarHeader(0)

      const colSize = 46
      const rowSize = 46
      const startX = 10
      const startY = 24
      const cols = 4
      const porPagina = 24
      let paginaActual = 0

      for (let i = 0; i < sinActivar.length; i++) {
        const s = sinActivar[i]
        const pos = i % porPagina

        if (i > 0 && pos === 0) {
          doc.addPage()
          paginaActual++
          agregarHeader(paginaActual)
        }

        const col = pos % cols
        const row = Math.floor(pos / cols)
        const x = startX + col * colSize
        const y = startY + row * rowSize

        // Borde punteado para recortar
        doc.setDrawColor(200, 200, 200)
        doc.setLineWidth(0.2)
        doc.setLineDashPattern([1, 1], 0)
        doc.rect(x, y, colSize - 2, rowSize - 2)
        doc.setLineDashPattern([], 0)

        // Imagen QR
        const qrUrl = `${window.location.origin}/s/${s.codigo}`
        const qrImgUrl = `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(qrUrl)}&format=png&margin=4`

        try {
          const response = await fetch(qrImgUrl)
          const blob = await response.blob()
          const base64 = await new Promise<string>((resolve) => {
            const reader = new FileReader()
            reader.onload = () => resolve(reader.result as string)
            reader.readAsDataURL(blob)
          })
          doc.addImage(base64, 'PNG', x + 3, y + 3, 30, 30)
        } catch {
          doc.setFillColor(240, 240, 240)
          doc.rect(x + 3, y + 3, 30, 30, 'F')
        }

        // Código
        doc.setTextColor(15, 110, 86)
        doc.setFontSize(7)
        doc.setFont('helvetica', 'bold')
        doc.text(s.codigo, x + (colSize - 2) / 2, y + 36, { align: 'center' })

        // Marca
        doc.setTextColor(160, 160, 160)
        doc.setFontSize(5)
        doc.setFont('helvetica', 'normal')
        doc.text('vetecontrol.vercel.app', x + (colSize - 2) / 2, y + 40, { align: 'center' })
      }

      doc.save(`stickers-qr-${clinica?.nombre?.toLowerCase().replace(/\s/g, '-') || 'vetecontrol'}.pdf`)
    } catch (err) {
      alert('Error al generar el PDF. Intenta de nuevo.')
    }
    setExportando(false)
  }

  // Slug impredecible: nombre + 8 caracteres aleatorios (≈ 40 bits)
  function generarSlug(nombre: string) {
    const base = nombre.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '').slice(0, 20) || 'mascota'
    const alfabeto = 'abcdefghijkmnpqrstuvwxyz23456789' // 32 símbolos, sin letras ni números confusos
    const bytes = new Uint8Array(8)
    crypto.getRandomValues(bytes)
    const azar = Array.from(bytes, b => alfabeto[b & 31]).join('')
    return `${base}-${azar}`
  }

  async function crearMascota(e: any) {
    e.preventDefault()
    if (clinica.max_mascotas !== null && mascotas.length >= clinica.max_mascotas) {
      alert(`Tu plan permite hasta ${clinica.max_mascotas} mascotas. Contacta a VeteControl para subir de plan.`)
      return
    }
    const nombreCreada = fNombre
    const { data: nueva, error } = await supabase.from('mascotas').insert({
      nombre: fNombre, raza: fRaza, sexo: fSexo, especie: fEspecie,
      fecha_nacimiento: fNacimiento || null, emoji: fEmoji,
      slug: generarSlug(fNombre), clinica_id: clinica.id,
      telefono_dueno: fTelDueno || null, callmebot_apikey: fCallmebotKey || null
    }).select('id').single()
    if (error || !nueva) {
      alert('No se pudo crear la mascota: ' + (error?.message || 'error desconocido'))
      return
    }
    // PIN del dueño: se genera al crear y se muestra una sola vez
    const { data: pin, error: pinError } = await supabase.rpc('generar_pin_mascota', { p_mascota_id: String(nueva.id) })
    resetFormMascota()
    setVista('mascotas')
    cargarDatos()
    if (typeof pin === 'string') {
      setPinModal({ nombre: nombreCreada, pin })
    } else {
      console.error('Error al generar el PIN:', pinError)
      alert('La mascota se creó, pero no se pudo generar el PIN. Usa el botón "🔑 PIN" de su tarjeta para generarlo.')
    }
  }

  async function restablecerPin(m: any) {
    if (!confirm(`¿Generar un PIN nuevo para ${m.nombre}? El PIN anterior dejará de funcionar.`)) return
    const { data: pin, error } = await supabase.rpc('generar_pin_mascota', { p_mascota_id: String(m.id) })
    if (error || typeof pin !== 'string') { alert('No se pudo generar el PIN. Intenta de nuevo.'); return }
    setPinModal({ nombre: m.nombre, pin })
  }

  async function cambiarModoPerdido(m: any) {
    const nuevo = !m.modo_perdido
    const msg = nuevo
      ? `¿Marcar a ${m.nombre} como perdida? Se mostrará una alerta en su carnet.`
      : `¿Marcar a ${m.nombre} como encontrada? Se quitará la alerta de su carnet.`
    if (!confirm(msg)) return
    const { error } = await supabase.from('mascotas').update({ modo_perdido: nuevo }).eq('id', m.id)
    if (error) { alert('No se pudo actualizar. Intenta de nuevo.'); return }
    cargarDatos()
  }

  async function editarMascota(e: any) {
    e.preventDefault()
    await supabase.from('mascotas').update({
      nombre: fNombre, raza: fRaza, sexo: fSexo, especie: fEspecie,
      fecha_nacimiento: fNacimiento || null, emoji: fEmoji,
      telefono_dueno: fTelDueno || null, callmebot_apikey: fCallmebotKey || null
    }).eq('id', mascotaActiva.id)
    setVista('mascotas')
    cargarDatos()
  }

  async function eliminarMascota(id: string) {
    if (!confirm('¿Eliminar esta mascota y todas sus atenciones?')) return
    await supabase.from('mascotas').delete().eq('id', id)
    cargarDatos()
  }

  async function crearAtencion(e: any) {
    e.preventDefault()
    await supabase.from('atenciones').insert({
      mascota_id: mascotaActiva.id, tipo: aTipo, descripcion: aDesc,
      peso: aPeso ? parseFloat(aPeso) : null, fecha: aFecha,
      veterinario: aVet || null, proxima_fecha: aProxima || null
    })
    resetFormAtencion()
    setVista('historial')
    cargarAtenciones(mascotaActiva.id)
  }

  async function eliminarAtencion(id: string) {
    if (!confirm('¿Eliminar esta atención?')) return
    await supabase.from('atenciones').delete().eq('id', id)
    cargarAtenciones(mascotaActiva.id)
    cargarDatos()
  }

  function resetFormMascota() {
    setFNombre(''); setFRaza(''); setFNacimiento(''); setFSexo('macho')
    setFEspecie('perro'); setFEmoji('🐶'); setFTelDueno(''); setFCallmebotKey('')
  }

  function resetFormAtencion() {
    setATipo(''); setADesc(''); setAPeso(''); setAVet(''); setAProxima('')
    setAFecha(new Date().toISOString().split('T')[0])
  }

  function abrirEditar(m: any) {
    setMascotaActiva(m)
    setFNombre(m.nombre); setFRaza(m.raza || ''); setFSexo(m.sexo || 'macho')
    setFEspecie(m.especie || 'perro'); setFNacimiento(m.fecha_nacimiento || '')
    setFEmoji(m.emoji || '🐶'); setFTelDueno(m.telefono_dueno || '')
    setFCallmebotKey(m.callmebot_apikey || '')
    setVista('editar-mascota')
  }

  function abrirHistorial(m: any) {
    setMascotaActiva(m)
    cargarAtenciones(m.id)
    setVista('historial')
  }

  function abrirQR(m: any) {
    setMascotaActiva(m)
    setVista('qr')
  }

  function abrirClinica() {
    setCNombre(clinica?.nombre || '')
    setCTelefono(clinica?.telefono || '')
    setCDireccion(clinica?.direccion || '')
    setCLogoUrl(clinica?.logo_url || '')
    setNuevaPass(''); setConfirmarPass(''); setErrorPass(''); setExitoPass(false)
    setVista('clinica')
    if (clinica?.tipo !== 'municipal') cargarAdhesiones()
  }

  async function cargarAdhesiones() {
    const { data } = await supabase.rpc('mis_adhesiones')
    setAdhesiones((data as any[]) || [])
  }

  async function salirDelPrograma(a: any) {
    if (!confirm(`¿Salir del programa de ${a.municipalidad}? Dejarán de ver tus alertas de mascotas perdidas de inmediato. Puedes volver cuando te inviten de nuevo.`)) return
    const { error } = await supabase.rpc('adhesion_salir', { p_clinica_id: a.clinica_id, p_municipalidad_id: a.municipalidad_id })
    if (error) { alert('No se pudo salir del programa. Intenta de nuevo.'); return }
    cargarAdhesiones()
  }

  function abrirStickers() { setVista('stickers') }

  // Un aviso sin estado (antes de ejecutar el SQL 07) se considera nuevo
  const estadoDe = (a: any): 'nuevo' | 'avisado' | 'resuelto' => a.estado || 'nuevo'

  function abrirAvisos() {
    setFiltroAvisos('activos')
    setVista('avisos')
  }

  async function marcarAvisado(a: any) {
    // Se llama al abrir WhatsApp; solo cambia el estado si el aviso era nuevo
    if (estadoDe(a) !== 'nuevo') return
    const { error } = await supabase.rpc('marcar_aviso_avisado', { p_aviso_id: String(a.id) })
    if (error) { console.error('No se pudo marcar como avisado:', error); return }
    setAvisos(prev => prev.map(x => x.id === a.id ? { ...x, estado: 'avisado', avisado_en: new Date().toISOString() } : x))
  }

  async function descartarAviso(a: any) {
    if (!confirm('¿Descartar este aviso? Dejará de mostrarse en tu bandeja y en el panel municipal.')) return
    const { error } = await supabase.rpc('descartar_aviso', { p_aviso_id: String(a.id) })
    if (error) { alert('No se pudo descartar el aviso. Intenta de nuevo.'); return }
    setAvisos(prev => prev.map(x => x.id === a.id ? { ...x, descartado: true } : x))
  }

  async function cerrarAvisosAntiguos() {
    if (!confirm('¿Cerrar todos los avisos activos de más de 7 días? Pasarán a "resuelto".')) return
    const { error } = await supabase.rpc('cerrar_avisos_antiguos', { p_dias: 7 })
    if (error) { alert('No se pudieron cerrar los avisos. Intenta de nuevo.'); return }
    cargarDatos()
  }

  function telefonoWhatsapp(tel: string) {
    const d = (tel || '').replace(/\D/g, '')
    return d.length === 9 ? `56${d}` : d
  }

  async function subirLogo(file: File) {
    setSubiendoLogo(true)
    const ext = file.name.split('.').pop()
    const fileName = `${clinica.id}.${ext}`
    const { error } = await supabase.storage.from('logos').upload(fileName, file, { upsert: true })
    if (!error) {
      const { data } = supabase.storage.from('logos').getPublicUrl(fileName)
      setCLogoUrl(data.publicUrl)
    }
    setSubiendoLogo(false)
  }

  async function guardarClinica(e: any) {
    e.preventDefault()
    setGuardandoClinica(true)
    await supabase.from('clinicas').update({
      nombre: cNombre, telefono: cTelefono, direccion: cDireccion, logo_url: cLogoUrl || null
    }).eq('id', clinica.id)
    await cargarDatos()
    setGuardandoClinica(false)
    setVista('mascotas')
  }

  async function cambiarPassword(e: any) {
    e.preventDefault()
    setErrorPass(''); setExitoPass(false)
    if (nuevaPass.length < 8) { setErrorPass('La contraseña debe tener al menos 8 caracteres'); return }
    if (nuevaPass !== confirmarPass) { setErrorPass('Las contraseñas no coinciden'); return }
    setCambiandoPass(true)
    const { error } = await supabase.auth.updateUser({ password: nuevaPass })
    if (error) { setErrorPass('No se pudo cambiar la contraseña. Intenta de nuevo.') }
    else { setExitoPass(true); setNuevaPass(''); setConfirmarPass('') }
    setCambiandoPass(false)
  }

  async function cerrarSesion() {
    await supabase.auth.signOut()
    window.location.reload()
  }

  function generarFichaClinica() {
    if (!mascotaActiva) return
    const doc = new jsPDF()
    const verde = [15, 110, 86] as [number, number, number]
    const gris = [168, 165, 160] as [number, number, number]
    const oscuro = [26, 24, 20] as [number, number, number]

    doc.setFillColor(...verde)
    doc.rect(0, 0, 210, 50, 'F')
    doc.setTextColor(255, 255, 255)
    doc.setFontSize(9)
    doc.setFont('helvetica', 'normal')
    doc.text('VETECONTROL · FICHA CLÍNICA', 20, 14)
    doc.setFontSize(22)
    doc.setFont('helvetica', 'bold')
    doc.text(clinica?.nombre || 'Veterinaria', 20, 29)
    doc.setFontSize(10)
    doc.setFont('helvetica', 'normal')
    const infoClinica = [clinica?.direccion, clinica?.telefono].filter(Boolean).join(' · ')
    if (infoClinica) doc.text(infoClinica, 20, 39)
    doc.text(`Emitido: ${new Date().toLocaleDateString('es-CL')}`, 150, 39)

    doc.setFillColor(232, 245, 240)
    doc.rect(0, 50, 210, 38, 'F')
    doc.setTextColor(...oscuro)
    doc.setFontSize(18)
    doc.setFont('helvetica', 'bold')
    doc.text(mascotaActiva.nombre, 20, 65)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(10)
    doc.setTextColor(...gris)
    const fila1 = [mascotaActiva.especie, mascotaActiva.raza, mascotaActiva.sexo].filter(Boolean).join(' · ')
    doc.text(fila1, 20, 74)
    if (mascotaActiva.fecha_nacimiento) {
      const edad = Math.floor((new Date().getTime() - new Date(mascotaActiva.fecha_nacimiento).getTime()) / 31557600000)
      doc.text(`Nacimiento: ${new Date(mascotaActiva.fecha_nacimiento).toLocaleDateString('es-CL')} (${edad} años)`, 20, 81)
    }
    const ultimoPeso = atenciones.find(a => a.peso)
    if (ultimoPeso) doc.text(`Último peso registrado: ${ultimoPeso.peso} kg`, 130, 74)

    doc.setTextColor(...verde)
    doc.setFontSize(10)
    doc.setFont('helvetica', 'bold')
    doc.text('HISTORIAL CLÍNICO COMPLETO', 20, 102)

    doc.setFillColor(...verde)
    doc.rect(20, 106, 170, 8, 'F')
    doc.setTextColor(255, 255, 255)
    doc.setFontSize(8)
    doc.text('Fecha', 22, 111)
    doc.text('Tipo', 52, 111)
    doc.text('Descripción', 90, 111)
    doc.text('Vet.', 148, 111)
    doc.text('Peso', 172, 111)

    let y = 120
    atenciones.forEach((a, i) => {
      if (y > 265) { doc.addPage(); y = 20 }
      if (i % 2 === 0) {
        doc.setFillColor(250, 250, 249)
        doc.rect(20, y - 5, 170, 9, 'F')
      }
      doc.setTextColor(...oscuro)
      doc.setFontSize(8)
      doc.setFont('helvetica', 'normal')
      doc.text(new Date(a.fecha).toLocaleDateString('es-CL'), 22, y)
      doc.text((a.tipo || '').substring(0, 20), 52, y)
      doc.text((a.descripcion || '—').substring(0, 32), 90, y)
      doc.text((a.veterinario || '—').substring(0, 14), 148, y)
      doc.text(a.peso ? `${a.peso} kg` : '—', 172, y)
      if (a.proxima_fecha) {
        y += 5
        doc.setTextColor(...verde)
        doc.setFontSize(7)
        doc.text(`→ Próxima: ${new Date(a.proxima_fecha).toLocaleDateString('es-CL')}`, 90, y)
        doc.setTextColor(...oscuro)
        doc.setFontSize(8)
      }
      y += 9
    })

    if (atenciones.length === 0) {
      doc.setTextColor(...gris)
      doc.text('Sin atenciones registradas', 20, y)
    }

    const pageHeight = doc.internal.pageSize.height
    doc.setDrawColor(...gris)
    doc.setLineWidth(0.3)
    doc.line(20, pageHeight - 18, 190, pageHeight - 18)
    doc.setFontSize(7)
    doc.setTextColor(180, 180, 180)
    doc.text('Los datos de esta ficha son de uso clínico exclusivo y están protegidos por la Ley 19.628 sobre protección de la vida privada. VeteControl no comparte ni comercializa información de mascotas ni de sus dueños.', 20, pageHeight - 12, { maxWidth: 170 })
    doc.save(`ficha-clinica-${mascotaActiva.nombre}.pdf`)
  }

  const inp: any = { width: '100%', padding: '10px 14px', border: '1px solid rgba(26,24,20,0.14)', borderRadius: 10, fontSize: 14, fontFamily: 'sans-serif', background: '#F5F2ED', outline: 'none', boxSizing: 'border-box' }
  const lbl: any = { fontSize: 12, fontWeight: 500, color: '#6B6760', display: 'block', marginBottom: 6 }
  const fld: any = { marginBottom: 14 }
  const avisosNuevos = avisos.filter(a => estadoDe(a) === 'nuevo' && !a.descartado).length
  const btnVerde: any = { background: '#0F6E56', color: '#fff', border: 'none', borderRadius: 10, padding: '9px 16px', fontSize: 13, fontWeight: 500, cursor: 'pointer', fontFamily: 'sans-serif' }
  const btnClaro: any = { background: '#E8F5F0', color: '#0A4E3C', border: 'none', borderRadius: 8, padding: '7px 12px', fontSize: 12, fontWeight: 500, cursor: 'pointer', fontFamily: 'sans-serif' }
  const btnRojo: any = { background: '#FDECEA', color: '#C0392B', border: 'none', borderRadius: 8, padding: '7px 12px', fontSize: 12, fontWeight: 500, cursor: 'pointer', fontFamily: 'sans-serif' }
  const btnOscuro: any = { background: '#1A1814', color: '#fff', border: 'none', borderRadius: 8, padding: '7px 12px', fontSize: 12, fontWeight: 500, cursor: 'pointer', fontFamily: 'sans-serif' }

  if (loading) return <div style={{ padding: 40, fontFamily: 'sans-serif', color: '#888' }}>Cargando...</div>

  if (!clinica) return (
    <div style={{ padding: 40, fontFamily: 'sans-serif', textAlign: 'center', color: '#888' }}>
      <div style={{ fontSize: 32, marginBottom: 16 }}>🏥</div>
      <div style={{ fontSize: 16, fontWeight: 500, marginBottom: 8 }}>Clínica no configurada</div>
      <div style={{ fontSize: 14, marginBottom: 20 }}>Contacta a VeteControl para activar tu cuenta.</div>
      {onPlataforma && <button onClick={onPlataforma} style={{ background: '#0F6E56', color: '#fff', border: 'none', borderRadius: 8, padding: '10px 18px', fontSize: 13, cursor: 'pointer', marginRight: 8 }}>🛡️ Plataforma</button>}
      <button onClick={cerrarSesion} style={{ background: '#1A1814', color: '#fff', border: 'none', borderRadius: 8, padding: '10px 18px', fontSize: 13, cursor: 'pointer' }}>Cerrar sesión</button>
    </div>
  )

  const qrUrl = mascotaActiva ? `${window.location.origin}/carnet/${mascotaActiva.slug}` : ''
  const qrImgUrl = mascotaActiva ? `https://api.qrserver.com/v1/create-qr-code/?size=260x260&data=${encodeURIComponent(qrUrl)}` : ''
  const stickersDisponibles = stickersList.filter(s => !s.activado).length
  const stickersActivados = stickersList.filter(s => s.activado).length
  const stockBajo = stickersDisponibles <= 10
  const limiteAlcanzado = limiteMascotasAlcanzado()

  return (
    <div style={{ fontFamily: 'sans-serif', background: '#F5F2ED', minHeight: '100vh' }}>

      {/* TOPBAR */}
      <div style={{ background: '#0F6E56', padding: '16px 24px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 12 }} onClick={() => setVista('mascotas')}>
          {clinica?.logo_url
            ? <img src={clinica.logo_url} alt="logo" style={{ width: 36, height: 36, borderRadius: 8, objectFit: 'cover', border: '2px solid rgba(255,255,255,0.3)' }} />
            : null}
          <div>
            <div style={{ fontSize: 11, letterSpacing: '0.18em', color: 'rgba(255,255,255,0.55)', textTransform: 'uppercase', fontWeight: 500 }}>VeteControl</div>
            <div style={{ fontSize: 16, color: '#fff', fontWeight: 500, marginTop: 2 }}>{clinica?.nombre || 'Mi clínica'}</div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          {onPlataforma && (
            <button onClick={onPlataforma} style={{ background: 'rgba(255,255,255,0.12)', color: '#fff', border: '1px solid rgba(255,255,255,0.2)', borderRadius: 8, padding: '7px 14px', fontSize: 12, cursor: 'pointer', fontFamily: 'sans-serif' }}>
              🛡️ Plataforma
            </button>
          )}
          {clinica?.tipo === 'municipal' && (
            <button onClick={() => setVista('municipal')} style={{ background: 'rgba(255,255,255,0.12)', color: '#fff', border: '1px solid rgba(255,255,255,0.2)', borderRadius: 8, padding: '7px 14px', fontSize: 12, cursor: 'pointer', fontFamily: 'sans-serif' }}>
              🏛️ Panel
            </button>
          )}
          <button onClick={abrirAvisos} style={{ background: 'rgba(255,255,255,0.12)', color: '#fff', border: '1px solid rgba(255,255,255,0.2)', borderRadius: 8, padding: '7px 14px', fontSize: 12, cursor: 'pointer', fontFamily: 'sans-serif' }}>
            🔔 Avisos{avisosNuevos > 0 && <span style={{ background: '#E74C3C', color: '#fff', borderRadius: 100, padding: '1px 6px', fontSize: 10, marginLeft: 6, fontWeight: 700 }}>{avisosNuevos}</span>}
          </button>
          <button onClick={abrirStickers} style={{ background: 'rgba(255,255,255,0.12)', color: '#fff', border: '1px solid rgba(255,255,255,0.2)', borderRadius: 8, padding: '7px 14px', fontSize: 12, cursor: 'pointer', fontFamily: 'sans-serif' }}>
            🏷️ Stickers
          </button>
          <button onClick={abrirClinica} style={{ background: 'rgba(255,255,255,0.12)', color: '#fff', border: '1px solid rgba(255,255,255,0.2)', borderRadius: 8, padding: '7px 14px', fontSize: 12, cursor: 'pointer', fontFamily: 'sans-serif' }}>
            {clinica?.tipo === 'municipal' ? '⚙️ Mi programa' : '⚙️ Mi clínica'}
          </button>
          <button onClick={cerrarSesion} style={{ background: 'rgba(255,255,255,0.12)', color: '#fff', border: '1px solid rgba(255,255,255,0.2)', borderRadius: 8, padding: '7px 14px', fontSize: 12, cursor: 'pointer', fontFamily: 'sans-serif' }}>
            Salir
          </button>
        </div>
      </div>

      {/* BANNER SUSCRIPCIÓN */}
      {!clinicaActiva() && (
        <div style={{ background: '#FDECEA', borderBottom: '1px solid rgba(192,57,43,0.2)', padding: '12px 24px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <div>
            <div style={{ fontSize: 13, fontWeight: 500, color: '#C0392B' }}>Suscripción vencida o inactiva</div>
            <div style={{ fontSize: 12, color: '#922B21', marginTop: 2 }}>El carnet público sigue activo, pero no puedes agregar nuevas atenciones.</div>
          </div>
          <a href="https://wa.me/56912345678?text=Hola, quiero renovar mi suscripción VeteControl"
            target="_blank" rel="noreferrer"
            style={{ background: '#C0392B', color: '#fff', borderRadius: 8, padding: '8px 14px', fontSize: 12, fontWeight: 500, textDecoration: 'none', whiteSpace: 'nowrap' }}>
            Renovar
          </a>
        </div>
      )}

      <div style={{ padding: 16, maxWidth: 600, margin: '0 auto' }}>

        {/* ── LISTA MASCOTAS ── */}
        {vista === 'mascotas' && (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', margin: '20px 0 14px' }}>
              <div>
                <div style={{ fontSize: 18, fontWeight: 500 }}>Mascotas</div>
                {clinica.max_mascotas !== null && (
                  <div style={{ fontSize: 12, color: '#A8A5A0', marginTop: 2 }}>
                    {mascotas.length} / {clinica.max_mascotas} · Plan {clinica.plan}
                  </div>
                )}
              </div>
              {clinicaActiva() && !limiteAlcanzado && (
                <button onClick={() => { resetFormMascota(); setVista('nueva-mascota') }} style={btnVerde}>+ Nueva mascota</button>
              )}
              {clinicaActiva() && limiteAlcanzado && (
                <div style={{ fontSize: 12, color: '#B85C00', background: '#FEF3E2', borderRadius: 8, padding: '8px 14px', fontWeight: 500 }}>
                  Límite alcanzado · Sube de plan
                </div>
              )}
            </div>

            {/* CONTADOR STICKERS */}
            <div style={{
              background: stockBajo ? '#FEF3E2' : '#FDFCFA',
              border: `1px solid ${stockBajo ? 'rgba(184,92,0,0.18)' : 'rgba(26,24,20,0.08)'}`,
              borderRadius: 12, padding: '12px 16px', marginBottom: 14,
              display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer'
            }} onClick={abrirStickers}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span style={{ fontSize: 20 }}>🏷️</span>
                <div>
                  <div style={{ fontSize: 13, fontWeight: 500, color: '#1A1814' }}>Stickers QR disponibles</div>
                  <div style={{ fontSize: 12, color: '#A8A5A0', marginTop: 2 }}>{stickersActivados} activados · toca para gestionar</div>
                </div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: 22, fontWeight: 600, color: stockBajo ? '#B85C00' : '#0F6E56' }}>{stickersDisponibles}</div>
                {stockBajo && stickersDisponibles > 0 && <div style={{ fontSize: 11, color: '#B85C00', fontWeight: 500 }}>⚠️ Stock bajo</div>}
                {stickersDisponibles === 0 && <div style={{ fontSize: 11, color: '#C0392B', fontWeight: 500 }}>Sin stock</div>}
              </div>
            </div>

            {mascotas.length === 0 && (
              <div style={{ background: '#FDFCFA', border: '1px solid rgba(26,24,20,0.08)', borderRadius: 16, padding: 32, textAlign: 'center', color: '#A8A5A0', fontSize: 14 }}>
                Aún no hay mascotas registradas
              </div>
            )}

            {mascotas.map(m => (
              <div key={m.id} style={{ background: '#FDFCFA', border: '1px solid rgba(26,24,20,0.08)', borderRadius: 16, padding: '14px 16px', marginBottom: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <div style={{ fontSize: 28 }}>{m.emoji || '🐾'}</div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 15, fontWeight: 500 }}>{m.nombre}</div>
                    <div style={{ fontSize: 12, color: '#A8A5A0', marginTop: 2 }}>{m.raza} · {m.sexo}</div>
                    <div style={{ fontSize: 11, color: '#0F6E56', marginTop: 4, fontFamily: 'monospace' }}>/{m.slug}</div>
                  </div>
                  {m.modo_perdido && (
                    <span style={{ fontSize: 11, background: '#FDECEA', color: '#C0392B', borderRadius: 6, padding: '3px 8px', fontWeight: 500 }}>🆘 Perdido</span>
                  )}
                </div>
                <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
                  {clinicaActiva()
                    ? <button onClick={() => { setMascotaActiva(m); resetFormAtencion(); setVista('nueva-atencion') }} style={btnVerde}>+ Atención</button>
                    : <span style={{ fontSize: 11, color: '#C0392B', fontWeight: 500, padding: '7px 0' }}>Suscripción inactiva</span>
                  }
                  <button onClick={() => abrirHistorial(m)} style={btnClaro}>Historial</button>
                  <button onClick={() => abrirQR(m)} style={btnClaro}>Ver QR</button>
                  {clinicaActiva() && <button onClick={() => abrirEditar(m)} style={btnClaro}>Editar</button>}
                  {clinicaActiva() && <button onClick={() => restablecerPin(m)} style={btnClaro}>🔑 PIN</button>}
                  {clinicaActiva() && <button onClick={() => cambiarModoPerdido(m)} style={btnClaro}>{m.modo_perdido ? '✅ Encontrada' : '🆘 Perdida'}</button>}
                  {clinicaActiva() && <button onClick={() => eliminarMascota(m.id)} style={btnRojo}>Eliminar</button>}
                </div>
              </div>
            ))}
          </>
        )}

        {/* ── STICKERS ── */}
        {vista === 'municipal' && clinica?.tipo === 'municipal' && (
          <Suspense fallback={<div style={{ padding: 24, textAlign: 'center', color: '#6B6760' }}>Cargando panel...</div>}>
            <PanelMunicipal onVolver={() => setVista('mascotas')} />
          </Suspense>
        )}

        {vista === 'avisos' && (() => {
          const activos = avisos.filter(a => estadoDe(a) !== 'resuelto' && !a.descartado)
          const historial = avisos.filter(a => estadoDe(a) === 'resuelto' || a.descartado)
          const lista = filtroAvisos === 'activos' ? activos : historial
          const chip = (activo: boolean) => ({ background: activo ? '#0F6E56' : '#F5F2ED', color: activo ? '#fff' : '#6B6760', border: 'none', borderRadius: 100, padding: '6px 14px', fontSize: 12, cursor: 'pointer' })
          const fmt = (f?: string) => f ? new Date(f).toLocaleString('es-CL', { dateStyle: 'medium', timeStyle: 'short' }) : ''
          return (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, margin: '20px 0 14px' }}>
                <button onClick={() => setVista('mascotas')} style={{ background: 'none', border: 'none', fontSize: 20, cursor: 'pointer' }}>←</button>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 18, fontWeight: 500 }}>Avisos de mascotas perdidas</div>
                  <div style={{ fontSize: 13, color: '#A8A5A0' }}>Ubicaciones enviadas por quien escaneó el QR</div>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
                <button onClick={() => setFiltroAvisos('activos')} style={chip(filtroAvisos === 'activos')}>Activos ({activos.length})</button>
                <button onClick={() => setFiltroAvisos('historial')} style={chip(filtroAvisos === 'historial')}>Historial ({historial.length})</button>
                {filtroAvisos === 'activos' && activos.length > 0 && clinicaActiva() && (
                  <button onClick={cerrarAvisosAntiguos} style={{ ...chip(false), marginLeft: 'auto' }}>Cerrar los de más de 7 días</button>
                )}
              </div>

              {lista.length === 0 && (
                <div style={{ background: '#FDFCFA', border: '1px solid rgba(26,24,20,0.08)', borderRadius: 16, padding: 24, textAlign: 'center', color: '#6B6760', fontSize: 14, lineHeight: 1.5 }}>
                  {filtroAvisos === 'activos'
                    ? 'No hay avisos activos. Cuando alguien escanee el QR de una mascota perdida y envíe su ubicación, aparecerá aquí.'
                    : 'Todavía no hay avisos resueltos ni descartados.'}
                </div>
              )}

              {lista.map((a, i) => {
                const m = mascotas.find(x => String(x.id) === String(a.mascota_id))
                const estado = estadoDe(a)
                const mapa = `https://www.google.com/maps?q=${a.latitud},${a.longitud}`
                const tel = m?.telefono_dueno ? telefonoWhatsapp(m.telefono_dueno) : ''
                const textoWa = encodeURIComponent(`Hola, encontraron a ${m?.nombre || 'tu mascota'}. Ubicación: ${mapa}${a.mensaje ? `. Mensaje: ${a.mensaje}` : ''}${a.telefono_contacto ? `. Teléfono de contacto: ${a.telefono_contacto}` : ''}`)
                const etiqueta = a.descartado
                  ? { texto: 'Descartado', fondo: '#F5F2ED', color: '#6B6760' }
                  : estado === 'nuevo' ? { texto: 'Nuevo', fondo: '#FDECEA', color: '#C0392B' }
                  : estado === 'avisado' ? { texto: 'Avisado', fondo: '#E8F0FA', color: '#2471A3' }
                  : { texto: 'Resuelto', fondo: '#E8F5F0', color: '#0F6E56' }
                const activo = estado !== 'resuelto' && !a.descartado
                return (
                  <div key={a.id ?? i} style={{ background: '#FDFCFA', border: estado === 'nuevo' && !a.descartado ? '1px solid rgba(192,57,43,0.4)' : '1px solid rgba(26,24,20,0.08)', borderRadius: 16, padding: 16, marginBottom: 10, opacity: activo ? 1 : 0.8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
                      <div style={{ fontSize: 26 }}>{m?.emoji || '🐾'}</div>
                      <div style={{ flex: 1 }}>
                        <div style={{ fontSize: 15, fontWeight: 500 }}>{m?.nombre || 'Mascota'}</div>
                        <div style={{ fontSize: 12, color: '#A8A5A0' }}>{fmt(a.fecha)}</div>
                      </div>
                      <span style={{ background: etiqueta.fondo, color: etiqueta.color, borderRadius: 100, padding: '3px 10px', fontSize: 11, fontWeight: 700 }}>{etiqueta.texto}</span>
                    </div>
                    {a.mensaje && (
                      <div style={{ background: '#F5F2ED', borderRadius: 10, padding: '10px 12px', fontSize: 13, color: '#1A1814', marginBottom: 10, lineHeight: 1.5 }}>“{a.mensaje}”</div>
                    )}
                    {a.telefono_contacto && (
                      <div style={{ fontSize: 13, color: '#1A1814', marginBottom: 10 }}>
                        📞 Contacto de quien la encontró: <a href={`tel:${a.telefono_contacto}`} style={{ color: '#0F6E56' }}>{a.telefono_contacto}</a>
                      </div>
                    )}
                    {estado === 'avisado' && a.avisado_en && (
                      <div style={{ fontSize: 12, color: '#6B6760', marginBottom: 10 }}>Dueño avisado el {fmt(a.avisado_en)}</div>
                    )}
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <a href={mapa} target="_blank" rel="noreferrer" style={{ ...btnVerde, textDecoration: 'none', display: 'inline-block' }}>📍 Ver en el mapa</a>
                      {activo && tel && (
                        <a href={`https://wa.me/${tel}?text=${textoWa}`} target="_blank" rel="noreferrer" onClick={() => marcarAvisado(a)} style={{ ...btnClaro, textDecoration: 'none', display: 'inline-block', padding: '9px 14px' }}>💬 Avisar al dueño</a>
                      )}
                      {activo && clinicaActiva() && (
                        <button onClick={() => descartarAviso(a)} style={{ ...btnClaro, background: '#F5F2ED', color: '#6B6760' }}>Descartar</button>
                      )}
                    </div>
                  </div>
                )
              })}
            </>
          )
        })()}

        {vista === 'stickers' && (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, margin: '20px 0 14px' }}>
              <button onClick={() => setVista('mascotas')} style={{ background: 'none', border: 'none', fontSize: 20, cursor: 'pointer' }}>←</button>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 18, fontWeight: 500 }}>Stickers QR</div>
                <div style={{ fontSize: 13, color: '#A8A5A0' }}>{stickersDisponibles} disponibles · {stickersActivados} activados</div>
              </div>
              {stickersDisponibles > 0 && (
                <button onClick={exportarQRsPDF} disabled={exportando}
                  style={{ ...btnOscuro, opacity: exportando ? 0.7 : 1 }}>
                  {exportando ? '⏳ Generando...' : '📄 Exportar PDF'}
                </button>
              )}
            </div>

            {/* Info de uso */}
            <div style={{ background: '#E8F5F0', borderRadius: 12, padding: '12px 16px', marginBottom: 14, fontSize: 12, color: '#0A4E3C', lineHeight: 1.5 }}>
              💡 Exporta el PDF con todos tus QRs disponibles, imprímelo en papel adhesivo A4 y recórtalos. Lleva el PDF a una imprenta o imprímelo tú mismo.
            </div>

            {stickersList.length === 0 && (
              <div style={{ background: '#FDFCFA', border: '1px solid rgba(26,24,20,0.08)', borderRadius: 16, padding: 32, textAlign: 'center', color: '#A8A5A0', fontSize: 14 }}>
                No hay stickers asignados a tu clínica aún
              </div>
            )}

            {stickersList.map(s => {
              const stickerQrUrl = `${window.location.origin}/s/${s.codigo}`
              const stickerQrImg = `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(stickerQrUrl)}`
              return (
                <div key={s.id} style={{ background: '#FDFCFA', border: `1px solid ${s.activado ? 'rgba(15,110,86,0.2)' : 'rgba(26,24,20,0.08)'}`, borderRadius: 16, padding: '14px 16px', marginBottom: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <img src={stickerQrImg} alt="QR" style={{ width: 56, height: 56, borderRadius: 8, border: '1px solid rgba(26,24,20,0.08)' }} />
                    <div style={{ flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <div style={{ fontSize: 15, fontWeight: 600, fontFamily: 'monospace', color: '#0F6E56', letterSpacing: '0.1em' }}>{s.codigo}</div>
                        <span style={{ fontSize: 10, fontWeight: 500, padding: '2px 8px', borderRadius: 20, background: s.activado ? '#E8F5F0' : '#F5F2ED', color: s.activado ? '#0F6E56' : '#A8A5A0' }}>
                          {s.activado ? '✓ Activado' : 'Sin activar'}
                        </span>
                      </div>
                      {s.activado && s.mascotas && (
                        <div style={{ fontSize: 12, color: '#6B6760', marginTop: 4 }}>{s.mascotas.emoji} {s.mascotas.nombre}</div>
                      )}
                      <div style={{ fontSize: 11, color: '#A8A5A0', marginTop: 2, fontFamily: 'monospace' }}>/s/{s.codigo.toLowerCase()}</div>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <a href={stickerQrImg} download={`sticker-${s.codigo}.png`} style={{ ...btnClaro, textDecoration: 'none', fontSize: 11, padding: '5px 10px' }}>↓ QR</a>
                      {s.activado && <button onClick={() => desactivarSticker(s.id)} style={{ ...btnRojo, fontSize: 11, padding: '5px 10px' }}>Desactivar</button>}
                    </div>
                  </div>
                  {!s.activado && clinicaActiva() && (
                    <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid rgba(26,24,20,0.06)' }}>
                      <div style={{ fontSize: 12, color: '#6B6760', marginBottom: 6 }}>Vincular a una mascota:</div>
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        {mascotas.map(m => (
                          <button key={m.id} onClick={() => activarSticker(s.id, m.id)}
                            style={{ background: '#F5F2ED', border: '1px solid rgba(26,24,20,0.1)', borderRadius: 8, padding: '5px 10px', fontSize: 12, cursor: 'pointer', fontFamily: 'sans-serif' }}>
                            {m.emoji} {m.nombre}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </>
        )}

        {/* ── MI CLÍNICA ── */}
        {vista === 'clinica' && (
          <div style={{ background: '#FDFCFA', border: '1px solid rgba(26,24,20,0.08)', borderRadius: 20, padding: 24, marginTop: 20 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 24 }}>
              <button onClick={() => setVista('mascotas')} style={{ background: 'none', border: 'none', fontSize: 20, cursor: 'pointer' }}>←</button>
              <div style={{ fontSize: 18, fontWeight: 500 }}>Mi clínica</div>
            </div>
            {esAdmin ? (
              <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 24, padding: '16px', background: '#F5F2ED', borderRadius: 12 }}>
              <div style={{ width: 72, height: 72, borderRadius: 16, background: '#E8F5F0', border: '2px solid rgba(15,110,86,0.2)', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', flexShrink: 0 }}>
                {cLogoUrl ? <img src={cLogoUrl} alt="logo" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <span style={{ fontSize: 32 }}>🏥</span>}
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 13, fontWeight: 500, color: '#1A1814', marginBottom: 6 }}>Logo de la clínica</div>
                <div style={{ fontSize: 12, color: '#A8A5A0', marginBottom: 10 }}>Aparecerá en el carnet público de cada mascota</div>
                <label style={{ display: 'inline-block', background: '#0F6E56', color: '#fff', borderRadius: 8, padding: '7px 14px', fontSize: 12, fontWeight: 500, cursor: 'pointer' }}>
                  {subiendoLogo ? 'Subiendo...' : '📷 Subir logo'}
                  <input type="file" accept="image/*" style={{ display: 'none' }} disabled={subiendoLogo}
                    onChange={e => { if (e.target.files?.[0]) subirLogo(e.target.files[0]) }} />
                </label>
                {cLogoUrl && <button onClick={() => setCLogoUrl('')} style={{ ...btnRojo, marginLeft: 8 }}>Quitar logo</button>}
              </div>
            </div>
            <form onSubmit={guardarClinica}>
              <div style={fld}><label style={lbl}>Nombre de la clínica</label><input style={inp} value={cNombre} onChange={e => setCNombre(e.target.value)} required /></div>
              <div style={fld}><label style={lbl}>Teléfono</label><input style={inp} value={cTelefono} onChange={e => setCTelefono(e.target.value)} placeholder="+56912345678" /></div>
              <div style={fld}><label style={lbl}>Dirección</label><input style={inp} value={cDireccion} onChange={e => setCDireccion(e.target.value)} /></div>
              <button type="submit" style={{ ...btnVerde, width: '100%', padding: 12, fontSize: 14, marginTop: 8 }} disabled={guardandoClinica}>
                {guardandoClinica ? 'Guardando...' : 'Guardar cambios'}
              </button>
            </form>
            <div style={{ borderTop: '1px solid rgba(26,24,20,0.08)', margin: '28px 0' }} />
              </>
            ) : (
              <>
                <div style={{ fontSize: 13, color: '#6B6760', background: '#F5F2ED', borderRadius: 12, padding: 14, marginBottom: 24, lineHeight: 1.5 }}>
                  Solo los administradores pueden editar los datos y el logo. Aquí puedes cambiar tu contraseña.
                </div>
                <div style={{ borderTop: '1px solid rgba(26,24,20,0.08)', margin: '0 0 24px' }} />
              </>
            )}
            {esAdmin && clinica?.tipo !== 'municipal' && (
              <div style={{ marginBottom: 24 }}>
                <div style={{ fontSize: 14, fontWeight: 500, color: '#1A1814', marginBottom: 8 }}>🤝 Programas municipales</div>
                {adhesiones.length === 0 ? (
                  <div style={{ fontSize: 13, color: '#6B6760', lineHeight: 1.5 }}>Tu clínica no participa en ningún programa. Si una municipalidad te invita, recibirás un enlace para revisar qué se comparte y aceptar.</div>
                ) : adhesiones.map((a: any) => (
                  <div key={a.municipalidad_id} style={{ background: '#F5F2ED', borderRadius: 12, padding: 14, marginBottom: 8 }}>
                    <div style={{ fontSize: 14, fontWeight: 500 }}>{a.municipalidad}</div>
                    <div style={{ fontSize: 12, color: '#6B6760', margin: '4px 0 10px', lineHeight: 1.5 }}>
                      Participas desde el {new Date(a.consentida_en).toLocaleDateString('es-CL', { dateStyle: 'medium' })}. Solo ven tus mascotas perdidas y sus avisos de ubicación.
                    </div>
                    <button onClick={() => salirDelPrograma(a)} style={{ background: '#FDECEA', color: '#C0392B', border: 'none', borderRadius: 8, padding: '8px 14px', fontSize: 12, cursor: 'pointer' }}>Salir del programa</button>
                  </div>
                ))}
              </div>
            )}

            <div style={{ fontSize: 14, fontWeight: 500, color: '#1A1814', marginBottom: 16 }}>🔒 Cambiar contraseña</div>
            <form onSubmit={cambiarPassword}>
              <div style={fld}><label style={lbl}>Nueva contraseña</label><input type="password" style={inp} value={nuevaPass} onChange={e => setNuevaPass(e.target.value)} placeholder="Mínimo 8 caracteres" required /></div>
              <div style={fld}><label style={lbl}>Confirmar contraseña</label><input type="password" style={inp} value={confirmarPass} onChange={e => setConfirmarPass(e.target.value)} placeholder="Repite la contraseña" required /></div>
              {errorPass && <div style={{ fontSize: 13, color: '#C0392B', marginBottom: 12 }}>{errorPass}</div>}
              {exitoPass && <div style={{ fontSize: 13, color: '#0F6E56', background: '#E8F5F0', borderRadius: 8, padding: '10px 14px', marginBottom: 12 }}>✅ Contraseña actualizada correctamente</div>}
              <button type="submit" disabled={cambiandoPass}
                style={{ ...btnOscuro, width: '100%', padding: 12, fontSize: 14, borderRadius: 10, opacity: cambiandoPass ? 0.7 : 1 }}>
                {cambiandoPass ? 'Actualizando...' : 'Actualizar contraseña'}
              </button>
            </form>
          </div>
        )}

        {/* ── NUEVA / EDITAR MASCOTA ── */}
        {(vista === 'nueva-mascota' || vista === 'editar-mascota') && (
          <div style={{ background: '#FDFCFA', border: '1px solid rgba(26,24,20,0.08)', borderRadius: 20, padding: 24, marginTop: 20 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 24 }}>
              <button onClick={() => setVista('mascotas')} style={{ background: 'none', border: 'none', fontSize: 20, cursor: 'pointer' }}>←</button>
              <div style={{ fontSize: 18, fontWeight: 500 }}>{vista === 'editar-mascota' ? `Editar · ${mascotaActiva?.nombre}` : 'Nueva mascota'}</div>
            </div>
            <form onSubmit={vista === 'editar-mascota' ? editarMascota : crearMascota}>
              <div style={fld}><label style={lbl}>Nombre</label><input style={inp} value={fNombre} onChange={e => setFNombre(e.target.value)} required /></div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 14 }}>
                <div><label style={lbl}>Especie</label>
                  <select style={inp} value={fEspecie} onChange={e => setFEspecie(e.target.value)}>
                    <option>perro</option><option>gato</option><option>otro</option>
                  </select>
                </div>
                <div><label style={lbl}>Sexo</label>
                  <select style={inp} value={fSexo} onChange={e => setFSexo(e.target.value)}>
                    <option value="macho">Macho</option><option value="hembra">Hembra</option>
                  </select>
                </div>
              </div>
              <div style={fld}><label style={lbl}>Raza</label><input style={inp} value={fRaza} onChange={e => setFRaza(e.target.value)} /></div>
              <div style={fld}><label style={lbl}>Fecha de nacimiento</label><input type="date" style={inp} value={fNacimiento} onChange={e => setFNacimiento(e.target.value)} /></div>
              <div style={fld}><label style={lbl}>Emoji</label>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {['🐶', '🐱', '🐰', '🐹', '🦜', '🐠', '🐾'].map(em => (
                    <button type="button" key={em} onClick={() => setFEmoji(em)}
                      style={{ fontSize: 24, background: fEmoji === em ? '#E8F5F0' : 'transparent', border: fEmoji === em ? '2px solid #0F6E56' : '2px solid transparent', borderRadius: 8, padding: 4, cursor: 'pointer' }}>
                      {em}
                    </button>
                  ))}
                </div>
              </div>
              <div style={{ borderTop: '1px solid rgba(26,24,20,0.08)', margin: '16px 0', paddingTop: 16 }}>
                <div style={{ fontSize: 13, fontWeight: 500, color: '#1A1814', marginBottom: 12 }}>📱 Alertas WhatsApp al dueño</div>
                <div style={fld}>
                  <label style={lbl}>Teléfono del dueño (con código país)</label>
                  <input style={inp} placeholder="56912345678" value={fTelDueno} onChange={e => setFTelDueno(e.target.value)} />
                </div>
                <div style={fld}>
                  <label style={lbl}>ApiKey CallMeBot del dueño</label>
                  <input style={inp} placeholder="ej: 6087843" value={fCallmebotKey} onChange={e => setFCallmebotKey(e.target.value)} />
                  <span style={{ fontSize: 11, color: '#A8A5A0', marginTop: 6, display: 'block', lineHeight: 1.5 }}>
                    El dueño obtiene su apikey enviando "I allow callmebot to send me messages" al +34 644 26 33 77 por WhatsApp
                  </span>
                </div>
              </div>
              <button type="submit" style={{ ...btnVerde, width: '100%', padding: 12, fontSize: 14, marginTop: 8 }}>
                {vista === 'editar-mascota' ? 'Guardar cambios' : 'Guardar mascota'}
              </button>
            </form>
          </div>
        )}

        {/* ── HISTORIAL ── */}
        {vista === 'historial' && mascotaActiva && (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, margin: '20px 0 14px' }}>
              <button onClick={() => setVista('mascotas')} style={{ background: 'none', border: 'none', fontSize: 20, cursor: 'pointer' }}>←</button>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 18, fontWeight: 500 }}>Historial</div>
                <div style={{ fontSize: 13, color: '#A8A5A0' }}>{mascotaActiva.emoji} {mascotaActiva.nombre}</div>
              </div>
              <button onClick={generarFichaClinica} style={btnOscuro}>📄 PDF</button>
              {clinicaActiva() && (
                <button onClick={() => { resetFormAtencion(); setVista('nueva-atencion') }} style={btnVerde}>+ Atención</button>
              )}
            </div>
            {atenciones.length === 0 && (
              <div style={{ background: '#FDFCFA', border: '1px solid rgba(26,24,20,0.08)', borderRadius: 16, padding: 32, textAlign: 'center', color: '#A8A5A0', fontSize: 14 }}>
                Sin atenciones registradas
              </div>
            )}
            {atenciones.map((a, i) => {
              const f = new Date(a.fecha)
              return (
                <div key={i} style={{ background: '#FDFCFA', border: '1px solid rgba(26,24,20,0.08)', borderRadius: 16, padding: '14px 16px', marginBottom: 10 }}>
                  <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                    <div style={{ textAlign: 'center', minWidth: 36 }}>
                      <div style={{ fontSize: 20, lineHeight: 1 }}>{f.getDate()}</div>
                      <div style={{ fontSize: 10, color: '#A8A5A0', fontWeight: 500, letterSpacing: '0.05em' }}>
                        {f.toLocaleString('es-CL', { month: 'short' }).toUpperCase()}
                      </div>
                    </div>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: 14, fontWeight: 500 }}>{a.tipo}</div>
                      {a.descripcion && <div style={{ fontSize: 12, color: '#6B6760', marginTop: 3 }}>{a.descripcion}</div>}
                      {a.veterinario && <div style={{ fontSize: 11, color: '#A8A5A0', marginTop: 4 }}>{a.veterinario}</div>}
                      {a.proxima_fecha && (
                        <div style={{ fontSize: 11, color: '#0F6E56', marginTop: 4 }}>
                          Próxima: {new Date(a.proxima_fecha).toLocaleDateString('es-CL')}
                        </div>
                      )}
                    </div>
                    {a.peso && <div style={{ fontSize: 13, color: '#A8A5A0', fontWeight: 500 }}>{a.peso} kg</div>}
                  </div>
                  {clinicaActiva() && (
                    <div style={{ marginTop: 10, display: 'flex', justifyContent: 'flex-end' }}>
                      <button onClick={() => eliminarAtencion(a.id)} style={btnRojo}>Eliminar</button>
                    </div>
                  )}
                </div>
              )
            })}
          </>
        )}

        {/* ── NUEVA ATENCIÓN ── */}
        {vista === 'nueva-atencion' && mascotaActiva && (
          <div style={{ background: '#FDFCFA', border: '1px solid rgba(26,24,20,0.08)', borderRadius: 20, padding: 24, marginTop: 20 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
              <button onClick={() => setVista('historial')} style={{ background: 'none', border: 'none', fontSize: 20, cursor: 'pointer' }}>←</button>
              <div>
                <div style={{ fontSize: 18, fontWeight: 500 }}>Nueva atención</div>
                <div style={{ fontSize: 13, color: '#A8A5A0' }}>{mascotaActiva.emoji} {mascotaActiva.nombre}</div>
              </div>
            </div>
            <form onSubmit={crearAtencion}>
              <div style={fld}><label style={lbl}>Fecha</label><input type="date" style={inp} value={aFecha} onChange={e => setAFecha(e.target.value)} required /></div>
              <div style={fld}><label style={lbl}>Tipo de atención</label>
                <select style={inp} value={aTipo} onChange={e => setATipo(e.target.value)} required>
                  <option value="">Seleccionar...</option>
                  <option>Vacunación anual</option>
                  <option>Control preventivo</option>
                  <option>Desparasitario</option>
                  <option>Consulta médica</option>
                  <option>Cirugía</option>
                  <option>Examen</option>
                  <option>Otro</option>
                </select>
              </div>
              <div style={fld}><label style={lbl}>Descripción</label>
                <textarea style={{ ...inp, resize: 'vertical', minHeight: 80 }} value={aDesc} onChange={e => setADesc(e.target.value)} />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 14 }}>
                <div><label style={lbl}>Peso (kg)</label><input type="number" step="0.1" style={inp} value={aPeso} onChange={e => setAPeso(e.target.value)} /></div>
                <div><label style={lbl}>Veterinario</label><input style={inp} value={aVet} onChange={e => setAVet(e.target.value)} /></div>
              </div>
              <div style={fld}><label style={lbl}>Próxima visita (opcional)</label><input type="date" style={inp} value={aProxima} onChange={e => setAProxima(e.target.value)} /></div>
              <button type="submit" style={{ ...btnVerde, width: '100%', padding: 12, fontSize: 14, marginTop: 8 }}>Guardar atención</button>
            </form>
          </div>
        )}

        {/* ── QR ── */}
        {vista === 'qr' && mascotaActiva && (
          <div style={{ background: '#FDFCFA', border: '1px solid rgba(26,24,20,0.08)', borderRadius: 20, padding: 24, marginTop: 20, textAlign: 'center' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 24 }}>
              <button onClick={() => setVista('mascotas')} style={{ background: 'none', border: 'none', fontSize: 20, cursor: 'pointer' }}>←</button>
              <div style={{ textAlign: 'left' }}>
                <div style={{ fontSize: 18, fontWeight: 500 }}>Código QR</div>
                <div style={{ fontSize: 13, color: '#A8A5A0' }}>{mascotaActiva.emoji} {mascotaActiva.nombre}</div>
              </div>
            </div>
            <div style={{ background: '#fff', border: '1px solid rgba(26,24,20,0.08)', borderRadius: 16, padding: 24, display: 'inline-block', marginBottom: 20 }}>
              <img src={qrImgUrl} alt="QR" style={{ width: 220, height: 220, display: 'block' }} />
            </div>
            <div style={{ fontSize: 13, color: '#6B6760', marginBottom: 6 }}>URL del carnet</div>
            <div style={{ fontSize: 12, fontFamily: 'monospace', color: '#0F6E56', background: '#E8F5F0', borderRadius: 8, padding: '8px 14px', marginBottom: 20, wordBreak: 'break-all' }}>
              {qrUrl}
            </div>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
              <a href={qrImgUrl} download={`qr-${mascotaActiva.slug}.png`} style={{ ...btnVerde, textDecoration: 'none', display: 'inline-block' }}>Descargar QR</a>
              <a href={qrUrl} target="_blank" rel="noreferrer" style={{ ...btnClaro, textDecoration: 'none', display: 'inline-block' }}>Ver carnet</a>
            </div>
            <div style={{ marginTop: 20, fontSize: 12, color: '#A8A5A0', lineHeight: 1.6 }}>
              Imprime este QR y pégalo en el collar o carnet físico de {mascotaActiva.nombre}.
            </div>
          </div>
        )}

      </div>

      {pinModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(26,24,20,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, zIndex: 50 }}>
          <div style={{ background: '#FDFCFA', borderRadius: 20, padding: 28, width: '100%', maxWidth: 340, textAlign: 'center', boxSizing: 'border-box' }}>
            <div style={{ fontSize: 32, marginBottom: 8 }}>🔑</div>
            <div style={{ fontSize: 18, fontWeight: 500, marginBottom: 6 }}>PIN de {pinModal.nombre}</div>
            <div style={{ fontSize: 13, color: '#6B6760', marginBottom: 16, lineHeight: 1.5 }}>
              Entrégaselo al dueño: lo necesitará para marcar a su mascota como perdida o encontrada. Por seguridad no se vuelve a mostrar; si lo olvida, genera uno nuevo.
            </div>
            <div style={{ fontSize: 36, letterSpacing: '0.3em', paddingLeft: '0.3em', fontFamily: 'monospace', fontWeight: 700, color: '#0F6E56', background: '#E8F5F0', borderRadius: 12, padding: '14px 0', marginBottom: 18 }}>
              {pinModal.pin}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={() => navigator.clipboard?.writeText(pinModal.pin)} style={{ ...btnClaro, flex: 1, padding: 12 }}>Copiar</button>
              <button onClick={() => setPinModal(null)} style={{ ...btnVerde, flex: 1, padding: 12 }}>Listo</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}