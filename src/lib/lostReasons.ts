import type { LostReason } from '../types/database'

export const LOST_REASONS: { value: LostReason; label: string; recontact: boolean; hint: string }[] = [
  { value: 'sin_respuesta', label: 'Nunca respondió', recontact: true, hint: 'Recontactar con material de marketing' },
  { value: 'no_ahora', label: 'No ahora, más adelante', recontact: true, hint: 'Recontactar en la fecha que indiques' },
  { value: 'precio', label: 'Precio o presupuesto', recontact: true, hint: 'Recontactar con un ritmo más lento' },
  { value: 'otra_agencia', label: 'Eligió otra agencia', recontact: true, hint: 'Recontactar en unos 6 meses' },
  { value: 'no_califica', label: 'No era para nosotros', recontact: false, hint: 'No recontactar' },
  { value: 'cerro_no_contactar', label: 'Cerró o pidió no ser contactado', recontact: false, hint: 'No recontactar' },
]

export const lostReason = (value: string | null | undefined) => LOST_REASONS.find((r) => r.value === value)
