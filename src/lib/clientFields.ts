import type { ClientStatus } from '../types/database'

export const CLIENT_STATUS_LABEL: Record<ClientStatus, string> = {
  activa: 'Activa',
  recurrente: 'Recurrente',
  en_trabajo: 'En trabajo',
  finalizado: 'Trabajo finalizado',
  no_activo: 'No activo',
  baja: 'Baja definitiva',
}

export const CLIENT_STATUS_STYLE: Record<ClientStatus, string> = {
  activa: 'bg-green-100 text-green-700',
  recurrente: 'bg-teal-100 text-teal-700',
  en_trabajo: 'bg-sky-100 text-sky-700',
  finalizado: 'bg-violet-100 text-violet-700',
  no_activo: 'bg-slate-200 text-slate-600',
  baja: 'bg-red-100 text-red-700',
}

// Sugerencias iniciales; el campo acepta cualquier valor nuevo.
// Clientes con relación vigente: cuentan para el abono mensual y para "con propuesta activa".
export const CURRENT_STATUSES: ClientStatus[] = ['activa', 'recurrente', 'en_trabajo']

export const FEE_SERVICE_SUGGESTIONS = ['Plan Impulso', 'Meta Ads', 'Google Ads', 'Meli Ads', 'Redes orgánicas']
export const ONESHOT_SUGGESTIONS = [
  'Tienda Online',
  'Piezas gráficas',
  'Manual de Marca',
  'Diseño de Logo',
  'Desarrollo Web',
  'Desarrollo de Landing',
  'Producción audiovisual',
  'Catálogo',
  'Material POP',
  'Packaging',
]
