import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useClients, useOpportunities, useSaveOpportunity } from '../hooks/useClients'
import { useLeads } from '../hooks/useLeads'
import { useMyWorkspaceRole } from '../hooks/useAdmin'
import { dueOpportunities, oppContact } from '../lib/opportunities'
import { formatDay, localDate } from '../lib/dates'
import type { Opportunity } from '../types/database'
import OpportunityModal from './OpportunityModal'
import WhatsAppButton from './WhatsAppButton'

// Panel de la pantalla Hoy: propuestas a las que hay que escribirles.
export default function OpportunitiesDue({ workspaceId }: { workspaceId: string }) {
  const { data: opps = [] } = useOpportunities(workspaceId)
  const { data: clients = [] } = useClients(workspaceId)
  const { data: leads = [] } = useLeads(workspaceId)
  const { role } = useMyWorkspaceRole(workspaceId)
  const save = useSaveOpportunity(workspaceId)
  const [selected, setSelected] = useState<Opportunity | null>(null)
  const due = dueOpportunities(opps)
  const today = localDate()

  return (
    <section className="rounded-xl border border-brand-line bg-white shadow-sm">
      <div className="flex items-center justify-between border-b border-brand-line px-4 py-3">
        <h2 className="font-display text-sm font-semibold text-brand-carbon">Propuestas para contactar</h2>
        <Link to={`/w/${workspaceId}/oportunidades`} className="text-xs font-medium text-brand-orange-dark hover:underline">
          Ver oportunidades
        </Link>
      </div>
      {due.length === 0 ? (
        <p className="px-4 py-8 text-center text-sm text-slate-400">No hay propuestas pendientes de contacto para hoy.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {due.map((o) => {
            const who = oppContact(o, clients, leads)
            const late = o.next_contact_at! < today
            return (
              <li key={o.id} className="flex items-center gap-3 px-4 py-3 hover:bg-brand-cream/50">
                <button type="button" onClick={() => setSelected(o)} className="min-w-0 flex-1 text-left">
                  <span className="block truncate text-sm font-medium text-brand-carbon">{who.name}</span>
                  <span className="block truncate text-xs text-slate-500">{o.title}</span>
                </button>
                <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${late ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-700'}`}>
                  {late ? `Atrasado · ${formatDay(o.next_contact_at!)}` : 'Hoy'}
                </span>
                <WhatsAppButton phone={who.phone} />
                <button
                  type="button"
                  title="Posponer una semana"
                  onClick={() => save.mutate({ id: o.id, title: o.title, next_contact_at: localDate(7) })}
                  className="rounded-md border border-brand-line px-2 py-1 text-xs text-slate-600 hover:bg-brand-cream"
                >
                  +7 días
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {selected && (
        <OpportunityModal
          key={selected.id}
          workspaceId={workspaceId}
          opp={selected}
          clients={clients}
          leads={leads}
          canDelete={role === 'admin'}
          onClose={() => setSelected(null)}
        />
      )}
    </section>
  )
}
