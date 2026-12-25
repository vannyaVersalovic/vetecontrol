import type { CSSProperties } from 'react'
import { GRUPOS_COMUNAS } from '../lib/territorio'

// Lista desplegable agrupada de comunas (por provincia)
export default function SelectorComuna({ value, onChange, required, style }: {
  value: string
  onChange: (comuna: string) => void
  required?: boolean
  style?: CSSProperties
}) {
  return (
    <select value={value} onChange={e => onChange(e.target.value)} required={required} style={style} aria-label="Comuna">
      <option value="" disabled>Selecciona una comuna</option>
      {GRUPOS_COMUNAS.map(g => (
        <optgroup key={g.grupo} label={g.grupo}>
          {g.comunas.map(c => <option key={c} value={c}>{c}</option>)}
        </optgroup>
      ))}
    </select>
  )
}
