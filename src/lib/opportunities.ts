import type { Client, Lead, Opportunity } from '../types/database'
import { localDate } from './dates'

export function isOpenOpp(o: Opportunity): boolean {
  return o.stage !== 'ganada' && o.stage !== 'perdida'
}

// Abiertas cuyo próximo contacto es hoy o ya pasó, las más atrasadas primero.
export function dueOpportunities(opps: Opportunity[]): Opportunity[] {
  const today = localDate()
  return opps
    .filter((o) => isOpenOpp(o) && o.next_contact_at && o.next_contact_at <= today)
    .sort((a, b) => (a.next_contact_at! < b.next_contact_at! ? -1 : 1))
}

// A quién hay que escribirle: el cliente o el lead de la oportunidad.
export function oppContact(o: Opportunity, clients: Client[], leads: Lead[]) {
  if (o.client_id) {
    const c = clients.find((x) => x.id === o.client_id)
    return { name: c?.name ?? 'Cliente', person: c?.contact_name ?? null, phone: c?.phone ?? null, email: c?.email ?? null, isClient: true }
  }
  const l = leads.find((x) => x.id === o.lead_id)
  return {
    name: l ? `${l.first_name ?? ''} ${l.last_name ?? ''}`.trim() || 'Lead' : 'Lead',
    person: null,
    phone: l?.phone ?? null,
    email: l?.email ?? null,
    isClient: false,
  }
}
