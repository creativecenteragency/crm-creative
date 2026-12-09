import type { ClientStatus } from '../types/database'

export const CLIENT_STATUS_LABEL: Record<ClientStatus, string> = {
  activo: 'Activo',
  finalizado: 'Trabajo finalizado',
  no_activo: 'No activo',
  baja: 'Baja definitiva',
}

export const CLIENT_STATUS_STYLE: Record<ClientStatus, string> = {
  activo: 'bg-green-100 text-green-700',
  finalizado: 'bg-violet-100 text-violet-700',
  no_activo: 'bg-slate-200 text-slate-600',
  baja: 'bg-red-100 text-red-700',
}

// Sugerencias iniciales; el campo acepta cualquier valor nuevo.
export const FEE_SERVICE_SUGGESTIONS = ['Meta Ads', 'Google Ads', 'Redes orgánicas', 'TikTok Ads', 'Email marketing', 'Community management']
export const ONESHOT_SUGGESTIONS = [
  'Tienda Online',
  'Piezas gráficas',
  'Manual de Marca',
  'Diseño de Logo',
  'Desarrollo Web',
  'Desarrollo de Landing',
]
