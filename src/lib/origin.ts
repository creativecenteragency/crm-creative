import type { Lead } from '../types/database'

export const ORIGIN_KOMMO = 'Kommo (WhatsApp)'
export const ORIGIN_FORMINATOR = 'Forminator (WordPress)'
export const ORIGIN_MANUAL = 'Carga manual'

// Por qué sistema entró el lead (distinto de "Fuente", que es el canal).
export function originOf(lead: Lead): string {
  if (lead.external_source === 'kommo') return ORIGIN_KOMMO
  return lead.origin_label || ORIGIN_FORMINATOR
}

// Las vistas guardadas antes de tener orígenes con nombre usaban 'form' y 'kommo'.
export function normalizeOriginFilter(value: string): string {
  if (value === 'form') return ORIGIN_FORMINATOR
  if (value === 'kommo') return ORIGIN_KOMMO
  return value
}
