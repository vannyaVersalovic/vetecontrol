import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { llamarFuncion } from '../lib/admin'
import { REGION } from '../lib/territorio'
import SelectorComuna from '../components/SelectorComuna'

interface Organizacion {
  id: string
  nombre: string
  tipo: 'clinica' | 'vet_independiente' | 'municipal'
  comuna: string | null
  activa: boolean | null
  plan: string | null
  municipalidad: string | null
  encargado_email: string | null
  usuarios: number
  mascotas: number
}

interface Usuario {
  user_id: string
  email: string
  es_propietario: boolean
  rol: 'admin' | 'funcionario'
  activo: boolean
  debe_cambiar_password: boolean
  ultimo_ingreso: string | null
}

interface EntradaAuditoria {
  creado_en: string
  accion: string
  entidad: string | null
  entidad_id: string | null
  detalle: Record<string, unknown> | null
  actor_email: string | null
}

interface FilaAdhesion {
  clinica: string
  municipalidad: string
  consentida_en: string
  consentida_por_email: string | null
  revocada_en: string | null
  purgar_en: string | null
}

interface Credenciales {
  email: string
  password: string
  titulo: string
}

const card = { background: '#FDFCFA', border: '1px solid rgba(26,24,20,0.08)', borderRadius: 16, padding: 16, marginBottom: 12 }
const input = { width: '100%', boxSizing: 'border-box' as const, padding: '9px 12px', border: '1px solid rgba(26,24,20,0.14)', borderRadius: 10, fontSize: 13, background: '#F5F2ED', outline: 'none', marginBottom: 8 }
const btnVerde = { background: '#0F6E56', color: '#fff', border: 'none', borderRadius: 8, padding: '8px 14px', fontSize: 12, cursor: 'pointer' }
const btnClaro = { background: '#E8F5F0', color: '#0F6E56', border: 'none', borderRadius: 8, padding: '7px 12px', fontSize: 12, cursor: 'pointer' }
const btnGris = { background: '#F5F2ED', color: '#6B6760', border: 'none', borderRadius: 8, padding: '7px 12px', fontSize: 12, cursor: 'pointer' }

const PLANES = [
  { id: 'trial', nombre: 'Trial (prueba gratis)', dias: 7, stickers: 0 },
  { id: 'inicio', nombre: 'Inicio', dias: 30, stickers: 20 },
  { id: 'pro', nombre: 'Pro', dias: 30, stickers: 50 },
  { id: 'clinica', nombre: 'Clínica', dias: 30, stickers: 100 },
]

const ETIQUETA_TIPO: Record<string, string> = { clinica: 'Clínica', vet_independiente: 'Vet. independiente', municipal: 'Municipalidad' }
const ACCIONES: Record<string, string> = {
  crear_municipalidad: 'Creó una municipalidad',
  crear_usuario: 'Creó un usuario',
  crear_clinica: 'Creó una clínica o veterinario/a',
  reasignar_encargado: 'Reasignó al encargado/a',
  desactivar_usuario: 'Desactivó un usuario',
  reactivar_usuario: 'Reactivó un usuario',
  resetear_password: 'Dio una contraseña provisoria nueva',
  cambio_password_inicial: 'Cambió su contraseña inicial',
  config_privacidad_municipal: 'Cambió las opciones de privacidad',
  crear_invitacion: 'Invitó a una clínica',
  reenviar_invitacion: 'Reenvió una invitación',
  cancelar_invitacion: 'Canceló una invitación',
  aceptar_invitacion: 'Una clínica aceptó participar',
  rechazar_invitacion: 'Una clínica rechazó la invitación',
  revocar_adhesion: 'Una clínica salió del programa',
}

function fmt(f?: string | null) {
  return f ? new Date(f).toLocaleString('es-CL', { dateStyle: 'medium', timeStyle: 'short' }) : '—'
}

function rolTexto(org: Organizacion, u: Usuario) {
  if (org.tipo === 'municipal') return u.es_propietario || u.rol === 'admin' ? 'Encargado/a' : 'Funcionario/a'
  return u.es_propietario || u.rol === 'admin' ? 'Administrador/a' : 'Equipo'
}

export default function PanelPlataforma({ onIrAClinica }: { onIrAClinica?: () => void }) {
  const [pestana, setPestana] = useState<'organizaciones' | 'adhesiones' | 'auditoria'>('organizaciones')
  const [orgs, setOrgs] = useState<Organizacion[]>([])
  const [auditoria, setAuditoria] = useState<EntradaAuditoria[]>([])
  const [adhesiones, setAdhesiones] = useState<FilaAdhesion[]>([])
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState('')
  const [mensaje, setMensaje] = useState('')
  const [credenciales, setCredenciales] = useState<Credenciales | null>(null)

  // Crear municipalidad
  const [creandoMuni, setCreandoMuni] = useState(false)
  const [mNombre, setMNombre] = useState('')
  const [mComuna, setMComuna] = useState('')
  const [mEmail, setMEmail] = useState('')

  // Crear clínica / veterinario independiente
  const [creandoClinica, setCreandoClinica] = useState(false)
  const [cNombre, setCNombre] = useState('')
  const [cTipo, setCTipo] = useState<'clinica' | 'vet_independiente'>('clinica')
  const [cTelefono, setCTelefono] = useState('')
  const [cDireccion, setCDireccion] = useState('')
  const [cComuna, setCComuna] = useState('')
  const [cEmail, setCEmail] = useState('')
  const [cPlan, setCPlan] = useState('trial')
  const [cDias, setCDias] = useState('7')
  const [ocupado, setOcupado] = useState(false)

  // Usuarios de una organización
  const [abierta, setAbierta] = useState<string | null>(null)
  const [usuarios, setUsuarios] = useState<Usuario[]>([])
  const [nuevoUsuarioOrg, setNuevoUsuarioOrg] = useState<string | null>(null)
  const [uEmail, setUEmail] = useState('')
  const [uRol, setURol] = useState<'admin' | 'funcionario'>('funcionario')

  async function cargarOrgs() {
    setCargando(true)
    setError('')
    const { data, error } = await supabase.rpc('plataforma_listar')
    if (error || !data) {
      console.error('Error al cargar organizaciones:', error)
      setError('No se pudo cargar la plataforma. ¿Ya corriste el SQL 08 y el SQL 08b (tu usuario superadmin)?')
    } else {
      setOrgs((data as { organizaciones: Organizacion[] }).organizaciones || [])
    }
    setCargando(false)
  }

  async function cargarAuditoria() {
    const { data, error } = await supabase.rpc('plataforma_auditoria', { p_limite: 100 })
    if (!error && data) setAuditoria(data as EntradaAuditoria[])
  }

  async function cargarAdhesiones() {
    const { data, error } = await supabase.rpc('plataforma_adhesiones')
    if (!error && data) setAdhesiones(data as FilaAdhesion[])
  }

  async function cargarUsuarios(orgId: string) {
    const { data, error } = await supabase.rpc('plataforma_usuarios', { p_clinica_id: orgId })
    if (error) { setError('No se pudieron cargar los usuarios.'); return }
    setUsuarios((data as Usuario[]) || [])
  }

  useEffect(() => { cargarOrgs() }, [])
  useEffect(() => { if (pestana === 'auditoria') cargarAuditoria() }, [pestana])
  useEffect(() => { if (pestana === 'adhesiones') cargarAdhesiones() }, [pestana])

  async function alternarUsuarios(org: Organizacion) {
    if (abierta === org.id) { setAbierta(null); return }
    setAbierta(org.id)
    setUsuarios([])
    await cargarUsuarios(org.id)
  }

  async function crearMunicipalidad(e: FormEvent) {
    e.preventDefault()
    setOcupado(true); setError(''); setMensaje('')
    const { data, error } = await llamarFuncion<{ email: string; password_provisoria: string }>('admin-usuarios', {
      accion: 'crear_municipalidad', nombre: mNombre, comuna: mComuna, region: REGION, encargado_email: mEmail,
    })
    setOcupado(false)
    if (error || !data) { setError(error || 'No se pudo crear la municipalidad.'); return }
    setCredenciales({ email: data.email, password: data.password_provisoria, titulo: 'Municipalidad creada' })
    setCreandoMuni(false); setMNombre(''); setMComuna(''); setMEmail('')
    cargarOrgs()
  }

  // Al elegir la comuna se sugiere el nombre de la municipalidad (si aún no escribiste uno)
  function elegirComunaMuni(comuna: string) {
    setMComuna(comuna)
    if (!mNombre.trim()) setMNombre(`Ilustre Municipalidad de ${comuna}`)
  }

  function elegirPlan(id: string) {
    setCPlan(id)
    setCDias(String(PLANES.find(p => p.id === id)?.dias ?? 30))
  }

  async function crearClinica(e: FormEvent) {
    e.preventDefault()
    setOcupado(true); setError(''); setMensaje('')
    const { data, error } = await llamarFuncion<{ email: string; password_provisoria: string }>('admin-usuarios', {
      accion: 'crear_clinica', nombre: cNombre, tipo: cTipo, telefono: cTelefono, direccion: cDireccion,
      comuna: cComuna, owner_email: cEmail, plan: cPlan, dias: Number(cDias),
    })
    setOcupado(false)
    if (error || !data) { setError(error || 'No se pudo crear la clínica.'); return }
    setCredenciales({ email: data.email, password: data.password_provisoria, titulo: 'Clínica creada' })
    setCreandoClinica(false)
    setCNombre(''); setCTelefono(''); setCDireccion(''); setCComuna(''); setCEmail(''); setCTipo('clinica'); elegirPlan('trial')
    cargarOrgs()
  }

  async function crearUsuario(e: FormEvent, orgId: string) {
    e.preventDefault()
    setOcupado(true); setError(''); setMensaje('')
    const { data, error } = await llamarFuncion<{ email: string; password_provisoria: string }>('admin-usuarios', {
      accion: 'crear_usuario', email: uEmail, clinica_id: orgId, rol: uRol,
    })
    setOcupado(false)
    if (error || !data) { setError(error || 'No se pudo crear el usuario.'); return }
    setCredenciales({ email: data.email, password: data.password_provisoria, titulo: 'Usuario creado' })
    setNuevoUsuarioOrg(null); setUEmail(''); setURol('funcionario')
    cargarOrgs()
    if (abierta === orgId) cargarUsuarios(orgId)
  }

  async function cambiarEstado(org: Organizacion, u: Usuario) {
    const activar = !u.activo
    if (!confirm(activar ? `¿Reactivar a ${u.email}?` : `¿Desactivar a ${u.email}? No podrá entrar ni ver datos.`)) return
    setError(''); setMensaje('')
    const { error } = await llamarFuncion('admin-usuarios', { accion: 'cambiar_estado', user_id: u.user_id, activo: activar })
    if (error) { setError(error); return }
    setMensaje(activar ? 'Usuario reactivado.' : 'Usuario desactivado.')
    cargarUsuarios(org.id)
  }

  async function resetear(org: Organizacion, u: Usuario) {
    if (!confirm(`¿Crear una contraseña provisoria nueva para ${u.email}? La anterior dejará de funcionar.`)) return
    setError(''); setMensaje('')
    const { data, error } = await llamarFuncion<{ password_provisoria: string }>('admin-usuarios', { accion: 'resetear_password', user_id: u.user_id })
    if (error || !data) { setError(error || 'No se pudo cambiar la contraseña.'); return }
    setCredenciales({ email: u.email, password: data.password_provisoria, titulo: 'Contraseña provisoria nueva' })
    cargarUsuarios(org.id)
  }

  async function hacerEncargado(org: Organizacion, u: Usuario) {
    if (!confirm(`¿Hacer a ${u.email} el encargado/a de ${org.nombre}? El anterior quedará como funcionario.`)) return
    setError(''); setMensaje('')
    const { error } = await llamarFuncion('admin-usuarios', { accion: 'reasignar_encargado', clinica_id: org.id, nuevo_user_id: u.user_id })
    if (error) { setError(error); return }
    setMensaje('Encargado/a reasignado.')
    cargarOrgs()
    cargarUsuarios(org.id)
  }

  async function salir() {
    await supabase.auth.signOut()
    window.location.reload()
  }

  function textoCredenciales(c: Credenciales) {
    return `Hola! Ya tienes acceso a VeteControl 🐾\n\nIngresa en: ${window.location.origin}\nCorreo: ${c.email}\nContraseña provisoria: ${c.password}\n\nLa primera vez te pedirá crear tu propia contraseña.`
  }

  const chip = (activo: boolean) => ({ background: activo ? '#0F6E56' : '#F5F2ED', color: activo ? '#fff' : '#6B6760', border: 'none', borderRadius: 100, padding: '6px 14px', fontSize: 12, cursor: 'pointer' })

  return (
    <div style={{ minHeight: '100vh', background: '#F5F2ED', fontFamily: 'sans-serif', color: '#1A1814' }}>
      <div style={{ background: '#0F6E56', color: '#fff', padding: '16px 20px', display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 11, letterSpacing: '0.18em', opacity: 0.7, textTransform: 'uppercase' }}>VeteControl</div>
          <div style={{ fontSize: 18 }}>🛡️ Plataforma</div>
        </div>
        {onIrAClinica && <button onClick={onIrAClinica} style={{ background: 'rgba(255,255,255,0.12)', color: '#fff', border: '1px solid rgba(255,255,255,0.2)', borderRadius: 8, padding: '7px 14px', fontSize: 12, cursor: 'pointer' }}>Mi clínica</button>}
        <button onClick={salir} style={{ background: 'rgba(255,255,255,0.12)', color: '#fff', border: '1px solid rgba(255,255,255,0.2)', borderRadius: 8, padding: '7px 14px', fontSize: 12, cursor: 'pointer' }}>Salir</button>
      </div>

      <div style={{ maxWidth: 720, margin: '0 auto', padding: '16px 16px 60px' }}>
        <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
          <button onClick={() => setPestana('organizaciones')} style={chip(pestana === 'organizaciones')}>Organizaciones</button>
          <button onClick={() => setPestana('adhesiones')} style={chip(pestana === 'adhesiones')}>Adhesiones</button>
          <button onClick={() => setPestana('auditoria')} style={chip(pestana === 'auditoria')}>Auditoría</button>
        </div>

        {error && <div style={{ ...card, color: '#C0392B', fontSize: 13, borderColor: 'rgba(192,57,43,0.3)' }}>{error}</div>}
        {mensaje && <div style={{ ...card, color: '#0F6E56', fontSize: 13, background: '#E8F5F0' }}>{mensaje}</div>}

        {pestana === 'organizaciones' && (
          <>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
              {!creandoMuni && <button onClick={() => { setCreandoMuni(true); setCreandoClinica(false) }} style={btnVerde}>➕ Crear municipalidad</button>}
              {!creandoClinica && <button onClick={() => { setCreandoClinica(true); setCreandoMuni(false) }} style={btnVerde}>➕ Crear clínica o veterinario/a</button>}
            </div>

            {creandoClinica && (
              <form onSubmit={crearClinica} style={card}>
                <div style={{ fontSize: 15, fontWeight: 500, marginBottom: 10 }}>Nueva clínica o veterinario/a</div>
                <select style={input} value={cTipo} onChange={e => setCTipo(e.target.value as 'clinica' | 'vet_independiente')}>
                  <option value="clinica">Clínica veterinaria</option>
                  <option value="vet_independiente">Veterinario/a independiente</option>
                </select>
                <input style={input} placeholder="Nombre" value={cNombre} onChange={e => setCNombre(e.target.value)} required maxLength={120} />
                <input style={input} placeholder="Teléfono (ej: 56912345678)" value={cTelefono} onChange={e => setCTelefono(e.target.value)} maxLength={30} />
                <input style={input} placeholder="Dirección" value={cDireccion} onChange={e => setCDireccion(e.target.value)} maxLength={200} />
                <SelectorComuna value={cComuna} onChange={setCComuna} required style={input} />
                <input style={{ ...input, color: '#6B6760' }} value={`Región: ${REGION}`} disabled aria-label="Región" />
                <input style={input} type="email" placeholder="Correo del administrador/a" value={cEmail} onChange={e => setCEmail(e.target.value)} required />
                <select style={input} value={cPlan} onChange={e => elegirPlan(e.target.value)}>
                  {PLANES.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
                </select>
                <input style={input} type="number" min={1} max={400} placeholder="Días de suscripción" value={cDias} onChange={e => setCDias(e.target.value)} required />
                <div style={{ fontSize: 12, color: '#6B6760', marginBottom: 10, lineHeight: 1.5 }}>
                  Se crearán {PLANES.find(p => p.id === cPlan)?.stickers ?? 0} stickers QR de regalo y una contraseña provisoria para el administrador/a.
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="submit" disabled={ocupado} style={{ ...btnVerde, opacity: ocupado ? 0.7 : 1 }}>{ocupado ? 'Creando...' : 'Crear'}</button>
                  <button type="button" onClick={() => setCreandoClinica(false)} style={btnGris}>Cancelar</button>
                </div>
              </form>
            )}

            {creandoMuni && (
              <form onSubmit={crearMunicipalidad} style={card}>
                <div style={{ fontSize: 15, fontWeight: 500, marginBottom: 10 }}>Nueva municipalidad</div>
                <input style={input} placeholder="Nombre (ej: Ilustre Municipalidad de Curicó)" value={mNombre} onChange={e => setMNombre(e.target.value)} required maxLength={120} />
                <SelectorComuna value={mComuna} onChange={elegirComunaMuni} required style={input} />
                <input style={{ ...input, color: '#6B6760' }} value={`Región: ${REGION}`} disabled aria-label="Región" />
                <input style={input} type="email" placeholder="Correo del encargado/a" value={mEmail} onChange={e => setMEmail(e.target.value)} required />
                <div style={{ fontSize: 12, color: '#6B6760', marginBottom: 10 }}>Se creará su programa municipal y una contraseña provisoria para el encargado/a.</div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="submit" disabled={ocupado} style={{ ...btnVerde, opacity: ocupado ? 0.7 : 1 }}>{ocupado ? 'Creando...' : 'Crear'}</button>
                  <button type="button" onClick={() => setCreandoMuni(false)} style={btnGris}>Cancelar</button>
                </div>
              </form>
            )}

            {cargando && <div style={{ ...card, textAlign: 'center', color: '#6B6760' }}>Cargando...</div>}

            {orgs.map(org => (
              <div key={org.id} style={card}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
                  <div style={{ fontSize: 15, fontWeight: 500, flex: 1 }}>{org.nombre}</div>
                  <span style={{ background: org.tipo === 'municipal' ? '#E8F0FA' : '#E8F5F0', color: org.tipo === 'municipal' ? '#2471A3' : '#0F6E56', borderRadius: 100, padding: '3px 10px', fontSize: 11, fontWeight: 700 }}>{ETIQUETA_TIPO[org.tipo] || org.tipo}</span>
                  {org.activa === false && <span style={{ background: '#FDECEA', color: '#C0392B', borderRadius: 100, padding: '3px 10px', fontSize: 11, fontWeight: 700 }}>Inactiva</span>}
                </div>
                <div style={{ fontSize: 12, color: '#6B6760', lineHeight: 1.6, marginBottom: 10 }}>
                  {org.comuna ? `Comuna: ${org.comuna} · ` : ''}{org.usuarios} {org.usuarios === 1 ? 'usuario' : 'usuarios'} · {org.mascotas} mascotas
                  {org.plan ? ` · Plan ${org.plan}` : ''}
                  <br />{org.tipo === 'municipal' ? 'Encargado/a' : 'Administrador/a'}: {org.encargado_email || '—'}
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button onClick={() => alternarUsuarios(org)} style={btnClaro}>{abierta === org.id ? 'Ocultar usuarios' : 'Ver usuarios'}</button>
                  <button onClick={() => { setNuevoUsuarioOrg(nuevoUsuarioOrg === org.id ? null : org.id); setURol('funcionario') }} style={btnClaro}>➕ Usuario</button>
                </div>

                {nuevoUsuarioOrg === org.id && (
                  <form onSubmit={e => crearUsuario(e, org.id)} style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid rgba(26,24,20,0.08)' }}>
                    <input style={input} type="email" placeholder="Correo del nuevo usuario" value={uEmail} onChange={e => setUEmail(e.target.value)} required />
                    <select style={input} value={uRol} onChange={e => setURol(e.target.value as 'admin' | 'funcionario')}>
                      <option value="funcionario">{org.tipo === 'municipal' ? 'Funcionario/a' : 'Equipo'}</option>
                      <option value="admin">{org.tipo === 'municipal' ? 'Encargado/a (administrador)' : 'Administrador/a'}</option>
                    </select>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button type="submit" disabled={ocupado} style={{ ...btnVerde, opacity: ocupado ? 0.7 : 1 }}>{ocupado ? 'Creando...' : 'Crear usuario'}</button>
                      <button type="button" onClick={() => setNuevoUsuarioOrg(null)} style={btnGris}>Cancelar</button>
                    </div>
                  </form>
                )}

                {abierta === org.id && (
                  <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid rgba(26,24,20,0.08)' }}>
                    {usuarios.length === 0 && <div style={{ fontSize: 13, color: '#6B6760' }}>Cargando usuarios...</div>}
                    {usuarios.map(u => (
                      <div key={u.user_id} style={{ padding: '10px 0', borderBottom: '1px solid rgba(26,24,20,0.06)' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
                          <div style={{ fontSize: 13, fontWeight: 500, flex: 1, wordBreak: 'break-all' }}>{u.email}</div>
                          <span style={{ fontSize: 11, color: '#6B6760' }}>{rolTexto(org, u)}</span>
                          {!u.activo && <span style={{ background: '#FDECEA', color: '#C0392B', borderRadius: 100, padding: '2px 8px', fontSize: 10, fontWeight: 700 }}>Desactivado</span>}
                          {u.debe_cambiar_password && <span style={{ background: '#FFF4E0', color: '#B9770E', borderRadius: 100, padding: '2px 8px', fontSize: 10, fontWeight: 700 }}>Contraseña provisoria</span>}
                        </div>
                        <div style={{ fontSize: 11, color: '#A8A5A0', marginBottom: 8 }}>Último ingreso: {fmt(u.ultimo_ingreso)}</div>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          <button onClick={() => cambiarEstado(org, u)} style={btnGris}>{u.activo ? 'Desactivar' : 'Reactivar'}</button>
                          <button onClick={() => resetear(org, u)} style={btnGris}>Contraseña provisoria nueva</button>
                          {org.tipo === 'municipal' && !u.es_propietario && u.activo && (
                            <button onClick={() => hacerEncargado(org, u)} style={btnClaro}>Hacer encargado/a</button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </>
        )}

        {pestana === 'adhesiones' && (
          <>
            <div style={{ fontSize: 12, color: '#6B6760', lineHeight: 1.5, marginBottom: 10 }}>
              Clínicas que aceptaron participar en un programa municipal. Cuando una sale, sus datos se conservan 30 días y luego se borran solos.
            </div>
            {adhesiones.length === 0 && <div style={{ ...card, textAlign: 'center', color: '#6B6760', fontSize: 14 }}>Todavía no hay adhesiones.</div>}
            {adhesiones.map((a, i) => (
              <div key={i} style={{ ...card, padding: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <div style={{ fontSize: 14, fontWeight: 500, flex: 1 }}>{a.clinica} → {a.municipalidad}</div>
                  <span style={{ background: a.revocada_en ? '#F5F2ED' : '#E8F5F0', color: a.revocada_en ? '#6B6760' : '#0F6E56', borderRadius: 100, padding: '2px 10px', fontSize: 11, fontWeight: 700 }}>{a.revocada_en ? 'Salió' : 'Vigente'}</span>
                </div>
                <div style={{ fontSize: 12, color: '#6B6760', marginTop: 4, lineHeight: 1.5 }}>
                  Aceptó el {fmt(a.consentida_en)}{a.consentida_por_email ? ` (${a.consentida_por_email})` : ''}
                  {a.revocada_en ? ` · salió el ${fmt(a.revocada_en)} · se borra el ${fmt(a.purgar_en)}` : ''}
                </div>
              </div>
            ))}
          </>
        )}

        {pestana === 'auditoria' && (
          <>
            {auditoria.length === 0 && <div style={{ ...card, textAlign: 'center', color: '#6B6760', fontSize: 14 }}>Todavía no hay acciones registradas.</div>}
            {auditoria.map((a, i) => (
              <div key={i} style={{ ...card, padding: 12 }}>
                <div style={{ fontSize: 13, fontWeight: 500 }}>{ACCIONES[a.accion] || a.accion}</div>
                <div style={{ fontSize: 12, color: '#6B6760', marginTop: 2 }}>
                  {fmt(a.creado_en)} · por {a.actor_email || 'sistema'}
                  {a.detalle && typeof a.detalle === 'object' && 'email' in a.detalle ? ` · ${String(a.detalle.email)}` : ''}
                </div>
              </div>
            ))}
          </>
        )}
      </div>

      {credenciales && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(26,24,20,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, zIndex: 50 }}>
          <div style={{ background: '#FDFCFA', borderRadius: 20, padding: 28, width: '100%', maxWidth: 360, boxSizing: 'border-box' }}>
            <div style={{ fontSize: 18, fontWeight: 500, marginBottom: 6, textAlign: 'center' }}>🔑 {credenciales.titulo}</div>
            <div style={{ fontSize: 13, color: '#6B6760', marginBottom: 14, lineHeight: 1.5, textAlign: 'center' }}>
              Entrégaselas a la persona. <strong>No se vuelven a mostrar.</strong> Deberá cambiar la contraseña al entrar.
            </div>
            <div style={{ background: '#F5F2ED', borderRadius: 12, padding: 14, marginBottom: 14, fontSize: 13, wordBreak: 'break-all' }}>
              <div style={{ color: '#6B6760', fontSize: 11 }}>Correo</div>
              <div style={{ marginBottom: 8 }}>{credenciales.email}</div>
              <div style={{ color: '#6B6760', fontSize: 11 }}>Contraseña provisoria</div>
              <div style={{ fontFamily: 'monospace', fontSize: 18, fontWeight: 700, color: '#0F6E56' }}>{credenciales.password}</div>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={() => navigator.clipboard?.writeText(textoCredenciales(credenciales))} style={{ ...btnClaro, flex: 1, padding: 12 }}>Copiar mensaje</button>
              <button onClick={() => setCredenciales(null)} style={{ ...btnVerde, flex: 1, padding: 12 }}>Listo</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
