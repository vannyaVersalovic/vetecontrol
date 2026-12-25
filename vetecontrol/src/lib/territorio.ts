// Territorio donde opera VeteControl por ahora: región del Maule, provincia de Curicó.
// Para sumar más zonas basta con agregar otro grupo a GRUPOS_COMUNAS (y a la lista de la función admin-usuarios).
export const REGION = 'Maule'

export const GRUPOS_COMUNAS: { grupo: string; comunas: string[] }[] = [
  {
    grupo: 'Provincia de Curicó',
    comunas: ['Curicó', 'Hualañé', 'Licantén', 'Molina', 'Rauco', 'Romeral', 'Sagrada Familia', 'Teno', 'Vichuquén'],
  },
]

export const COMUNAS = GRUPOS_COMUNAS.flatMap(g => g.comunas)
