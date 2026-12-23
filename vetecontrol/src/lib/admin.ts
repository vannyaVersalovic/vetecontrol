import { supabase } from './supabase'

// Llama a una Edge Function y devuelve el mensaje de error que mandó el servidor (si lo hay)
export async function llamarFuncion<T = any>(nombre: string, body: unknown): Promise<{ data: T | null; error: string | null }> {
  const { data, error } = await supabase.functions.invoke(nombre, { body })
  if (error) {
    let mensaje = 'No se pudo completar la acción. Intenta de nuevo.'
    try {
      const detalle = await (error as any).context?.json?.()
      if (detalle?.error) mensaje = detalle.error
    } catch {
      /* sin detalle */
    }
    return { data: null, error: mensaje }
  }
  if (data?.error) return { data: null, error: data.error }
  return { data: data as T, error: null }
}
