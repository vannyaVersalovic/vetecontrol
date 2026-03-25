import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'

export default function Carnet() {
  const { slug } = useParams()
  const [mascota, setMascota] = useState<any>(null)
  const [atenciones, setAtenciones] = useState<any[]>([])
  const [clinica, setClinica] = useState<any>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    async function cargar() {
      const { data: m } = await supabase
        .from('mascotas')
        .select('*, clinicas(*)')
        .eq('slug', slug)
        .single()

      if (!m) { setLoading(false); return }

      const { data: a } = await supabase
        .from('atenciones')
        .select('*')
        .eq('mascota_id', m.id)
        .order('fecha', { ascending: false })

      setMascota(m)
      setClinica(m.clinicas)
      setAtenciones(a || [])
      setLoading(false)
    }
    cargar()
  }, [slug])

  if (loading) return (
    <div style={{display:'flex',alignItems:'center',justifyContent:'center',height:'100vh',fontFamily:'sans-serif',color:'#888'}}>
      Cargando...
    </div>
  )

  if (!mascota) return (
    <div style={{display:'flex',alignItems:'center',justifyContent:'center',height:'100vh',fontFamily:'sans-serif',color:'#888'}}>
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
    <div style={{fontFamily:'sans-serif', background:'#F5F2ED', minHeight:'100vh', paddingBottom:60}}>

      {/* HEADER */}
      <div style={{background:'#0F6E56', padding:'48px 24px 80px', position:'relative'}}>
        <div style={{display:'flex', justifyContent:'space-between', marginBottom:32}}>
          <span style={{fontSize:11, letterSpacing:'0.18em', color:'rgba(255,255,255,0.55)', textTransform:'uppercase', fontWeight:500}}>VeteControl</span>
          <span style={{fontSize:11, color:'rgba(255,255,255,0.65)', background:'rgba(255,255,255,0.12)', border:'1px solid rgba(255,255,255,0.18)', borderRadius:100, padding:'4px 10px', fontWeight:500}}>
            ● Ficha verificada
          </span>
        </div>
        <div style={{fontSize:44, color:'#fff', lineHeight:1, marginBottom:6}}>{mascota.nombre}</div>
        <div style={{fontSize:14, color:'rgba(255,255,255,0.6)', fontWeight:300}}>
          {mascota.raza} · {mascota.sexo}
        </div>
        <div style={{position:'absolute', right:24, bottom:-36}}>
          <div style={{width:88, height:88, borderRadius:'50%', background:'#E8F5F0', border:'4px solid #FDFCFA', display:'flex', alignItems:'center', justifyContent:'center', fontSize:42}}>
            {mascota.emoji || '🐾'}
          </div>
        </div>
      </div>

      <div style={{padding:'0 16px'}}>

        {/* ALERTA próxima visita */}
        {diasParaProxima !== null && diasParaProxima <= 14 && (
          <div style={{marginTop:52, background:'#FEF3E2', border:'1px solid rgba(184,92,0,0.18)', borderRadius:10, padding:'12px 14px', display:'flex', gap:10}}>
            <span style={{fontSize:16}}>⚠️</span>
            <div>
              <div style={{fontSize:13, fontWeight:500, color:'#B85C00'}}>
                Próxima visita en {diasParaProxima} días
              </div>
              <div style={{fontSize:12, color:'#8A4700', marginTop:2}}>{proxima.descripcion}</div>
            </div>
          </div>
        )}

        {/* STATS */}
        <div style={{display:'grid', gridTemplateColumns:'1fr 1fr 1fr', marginTop: diasParaProxima !== null && diasParaProxima <= 14 ? 14 : 52, background:'#FDFCFA', border:'1px solid rgba(26,24,20,0.08)', borderRadius:16, overflow:'hidden'}}>
          {[
            { val: atenciones.find(a => a.peso)?.peso ? `${atenciones.find(a=>a.peso).peso} kg` : '—', lbl: 'último peso' },
            { val: atenciones.length, lbl: 'atenciones' },
            { val: mascota.fecha_nacimiento ? `${Math.floor((hoy.getTime() - new Date(mascota.fecha_nacimiento).getTime()) / 31557600000)} años` : '—', lbl: 'edad' },
          ].map((s, i) => (
            <div key={i} style={{padding:'16px 12px', textAlign:'center', borderRight: i < 2 ? '1px solid rgba(26,24,20,0.08)' : 'none'}}>
              <div style={{fontSize:20, color:'#1A1814', lineHeight:1}}>{s.val}</div>
              <div style={{fontSize:10, color:'#A8A5A0', fontWeight:500, marginTop:4, letterSpacing:'0.05em'}}>{s.lbl}</div>
            </div>
          ))}
        </div>

        {/* ATENCIONES */}
        <div style={{background:'#FDFCFA', border:'1px solid rgba(26,24,20,0.08)', borderRadius:16, marginTop:12, overflow:'hidden'}}>
          <div style={{padding:'14px 16px 10px', borderBottom:'1px solid rgba(26,24,20,0.08)', fontSize:10, fontWeight:500, letterSpacing:'0.14em', color:'#A8A5A0', textTransform:'uppercase'}}>
            Últimas atenciones
          </div>
          {atenciones.slice(0, 5).map((a, i) => {
            const f = new Date(a.fecha)
            return (
              <div key={i} style={{display:'flex', gap:12, padding:'12px 16px', borderBottom: i < Math.min(atenciones.length,5)-1 ? '1px solid rgba(26,24,20,0.08)' : 'none', alignItems:'flex-start'}}>
                <div style={{textAlign:'center', minWidth:36}}>
                  <div style={{fontSize:20, lineHeight:1}}>{f.getDate()}</div>
                  <div style={{fontSize:10, color:'#A8A5A0', fontWeight:500, letterSpacing:'0.05em'}}>
                    {f.toLocaleString('es-CL',{month:'short'}).toUpperCase()}
                  </div>
                </div>
                <div style={{flex:1}}>
                  <div style={{fontSize:13, fontWeight:500}}>{a.tipo}</div>
                  <div style={{fontSize:12, color:'#6B6760', marginTop:3}}>{a.descripcion}</div>
                  {a.veterinario && <div style={{fontSize:11, color:'#A8A5A0', marginTop:4}}>{a.veterinario}</div>}
                </div>
                {a.peso && <div style={{fontSize:12, color:'#A8A5A0'}}>{a.peso} kg</div>}
              </div>
            )
          })}
        </div>

        {/* VETERINARIA */}
        {clinica && (
          <div style={{background:'#FDFCFA', border:'1px solid rgba(26,24,20,0.08)', borderRadius:16, marginTop:12, overflow:'hidden'}}>
            <div style={{padding:'14px 16px 10px', borderBottom:'1px solid rgba(26,24,20,0.08)', fontSize:10, fontWeight:500, letterSpacing:'0.14em', color:'#A8A5A0', textTransform:'uppercase'}}>
              Tu veterinaria
            </div>
            <div style={{display:'flex', alignItems:'center', gap:12, padding:'14px 16px'}}>
              <div style={{width:44, height:44, borderRadius:12, background:'#E8F5F0', display:'flex', alignItems:'center', justifyContent:'center', fontSize:20, flexShrink:0}}>🏥</div>
              <div style={{flex:1}}>
                <div style={{fontSize:14, fontWeight:500}}>{clinica.nombre}</div>
                <div style={{fontSize:12, color:'#A8A5A0', marginTop:2}}>{clinica.direccion}</div>
              </div>
              {clinica.telefono && (
                <a href={`tel:${clinica.telefono}`} style={{background:'#0F6E56', color:'#fff', border:'none', borderRadius:10, padding:'9px 16px', fontSize:13, fontWeight:500, textDecoration:'none'}}>
                  Llamar
                </a>
              )}
            </div>

            {/* BOTÓN WHATSAPP */}
            {telefonoWsp && (
              <div style={{padding:'0 16px 16px'}}>
                
                  <a href={`https://wa.me/${telefonoWsp}?text=${encodeURIComponent(`Hola, quiero agendar una hora para ${mascota.nombre}`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{display:'flex', alignItems:'center', justifyContent:'center', gap:8, background:'#25D366', color:'#fff', borderRadius:12, padding:'13px 24px', fontSize:14, fontWeight:600, textDecoration:'none', width:'100%', boxSizing:'border-box'}}
                >
                  <img src="https://upload.wikimedia.org/wikipedia/commons/6/6b/WhatsApp.svg" alt="WhatsApp" width={20} height={20} />
                  Pedir hora por WhatsApp
                </a>
              </div>
            )}
          </div>
        )}

        <div style={{marginTop:32, textAlign:'center'}}>
          <div style={{fontSize:11, fontWeight:500, letterSpacing:'0.16em', color:'#A8A5A0', textTransform:'uppercase'}}>VeteControl</div>
          <div style={{fontSize:11, color:'#A8A5A0', marginTop:4}}>vete.cl/{slug}</div>
        </div>

      </div>
    </div>
  )
}