import { useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import { useLeads } from '../hooks/useLeads'
import { useClients, useOpportunities } from '../hooks/useClients'
import { useMyWorkspaceRole, useWorkspace } from '../hooks/useAdmin'
import { isOpenOpp, oppContact } from '../lib/opportunities'
import { formatDay, localDate } from '../lib/dates'
import type { Lead, Opportunity } from '../types/database'
import { StatusBadge } from '../components/LeadBadges'
import WhatsAppButton from '../components/WhatsAppButton'
import LeadDrawer from '../components/LeadDrawer'
import OpportunityModal, { OPP_STAGES } from '../components/OpportunityModal'

type Row = {
  key: string
  type: 'lead' | 'cliente'
  date: string | null
  name: string
  detail: string
  email: string | null
  phone: string | null
  lead?: Lead
  opp?: Opportunity
}

const FILTERS = [
  { key: 'todos', label: 'Todos' },
  { key: 'lead', label: 'Leads' },
  { key: 'cliente', label: 'Clientes' },
] as const

function dueLabel(date: string | null): { text: string; className: string } {
  const today = localDate()
  if (!date) return { text: 'Sin fecha', className: 'bg-violet-100 text-violet-700' }
  if (date < today) return { text: 'Atrasado', className: 'bg-red-100 text-red-700' }
  if (date === today) return { text: 'Hoy', className: 'bg-amber-100 text-amber-700' }
  return { text: 'Próximo', className: 'bg-slate-100 text-slate-600' }
}

// Seguimientos de leads y de oportunidades (con clientes o leads) en una sola lista.
export default function FollowUpsPage() {
  const { workspaceId } = useParams()
  const { data: leads, isLoading, error } = useLeads(workspaceId)
  const { data: workspace } = useWorkspace(workspaceId)
  const { data: opps = [] } = useOpportunities(workspaceId!)
  const { data: clients = [] } = useClients(workspaceId!)
  const { role } = useMyWorkspaceRole(workspaceId!)
  const advanced = workspace?.crm_mode === 'advanced'
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['key']>('todos')
  const [selectedLead, setSelectedLead] = useState<Lead | null>(null)
  const [selectedOpp, setSelectedOpp] = useState<Opportunity | null>(null)

  const rows = useMemo(() => {
    const fromLeads: Row[] = (leads ?? [])
      .filter((l) => l.next_contact_at && l.status !== 'ganado' && l.status !== 'perdido' && !l.is_spam)
      .map((l) => ({
        key: l.id,
        type: 'lead',
        date: l.next_contact_at!.slice(0, 10),
        name: `${l.first_name ?? ''} ${l.last_name ?? ''}`.trim() || 'Sin nombre',
        detail: l.profile?.company ?? l.inquiry_type ?? '',
        email: l.email,
        phone: l.phone,
        lead: l,
      }))
    // Las oportunidades abiertas aparecen aunque no tengan fecha, para que no queden olvidadas.
    const fromOpps: Row[] = (advanced ? opps : []).filter(isOpenOpp).map((o) => {
      const who = oppContact(o, clients, leads ?? [])
      return {
        key: o.id,
        type: who.isClient ? 'cliente' : 'lead',
        date: o.next_contact_at ?? null,
        name: who.name,
        detail: `Propuesta: ${o.title}`,
        email: who.email,
        phone: who.phone,
        opp: o,
      }
    })
    return [...fromLeads, ...fromOpps].sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999'))
  }, [leads, opps, clients, advanced])

  const visible = filter === 'todos' ? rows : rows.filter((r) => r.type === filter)

  if (isLoading) return <div className="p-8 text-sm text-slate-500">Cargando seguimientos…</div>
  if (error) return <div className="p-8 text-sm text-red-600">Error cargando seguimientos.</div>

  function open(row: Row) {
    if (row.opp) setSelectedOpp(row.opp)
    else setSelectedLead(row.lead!)
  }

  function status(row: Row) {
    return row.opp ? (
      <span className="inline-flex rounded-full bg-brand-orange/10 px-2.5 py-0.5 text-xs font-medium text-brand-orange-dark">
        {OPP_STAGES.find((s) => s.key === row.opp!.stage)?.label}
      </span>
    ) : (
      <StatusBadge status={row.lead!.status} />
    )
  }

  const typeBadge = (row: Row) => (
    <span className={`inline-flex rounded-md px-2 py-0.5 text-[11px] font-medium ${row.type === 'cliente' ? 'bg-brand-carbon text-brand-orange' : 'bg-sky-100 text-sky-700'}`}>
      {row.type === 'cliente' ? 'Cliente' : 'Lead'}
    </span>
  )

  return (
    <div className="space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-semibold text-brand-carbon">Seguimientos</h1>
        <p className="text-sm text-brand-gray">{visible.length} pendientes</p>
      </div>

      {advanced && (
        <div className="flex gap-2">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilter(f.key)}
              className={`rounded-full border px-3 py-1 text-xs font-medium ${filter === f.key ? 'border-brand-carbon bg-brand-carbon text-white' : 'border-brand-line bg-white text-slate-600'}`}
            >
              {f.label} ({f.key === 'todos' ? rows.length : rows.filter((r) => r.type === f.key).length})
            </button>
          ))}
        </div>
      )}

      <div className="hidden overflow-x-auto rounded-lg border border-brand-line bg-white md:block">
        <table className="w-full text-sm">
          <thead className="bg-brand-cream text-left text-xs font-medium uppercase text-brand-gray">
            <tr>
              <th className="px-4 py-2.5">Fecha</th>
              <th className="px-4 py-2.5">Tipo</th>
              <th className="px-4 py-2.5">Nombre</th>
              <th className="px-4 py-2.5">Contacto</th>
              <th className="px-4 py-2.5">Detalle</th>
              <th className="px-4 py-2.5">Estado</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {visible.map((row) => {
              const due = dueLabel(row.date)
              return (
                <tr key={row.key} onClick={() => open(row)} className="cursor-pointer hover:bg-slate-50">
                  <td className="whitespace-nowrap px-4 py-2.5">
                    <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${due.className}`}>{due.text}</span>
                    {row.date && <span className="ml-2 text-slate-500">{formatDay(row.date)}</span>}
                  </td>
                  <td className="px-4 py-2.5">{typeBadge(row)}</td>
                  <td className="px-4 py-2.5 font-medium text-slate-800">{row.name}</td>
                  <td className="px-4 py-2.5 text-slate-500">
                    <div>{row.email}</div>
                    <div className="flex items-center gap-1.5">
                      <span>{row.phone}</span>
                      <WhatsAppButton phone={row.phone} />
                    </div>
                  </td>
                  <td className="px-4 py-2.5 text-slate-600">{row.detail}</td>
                  <td className="px-4 py-2.5">{status(row)}</td>
                </tr>
              )
            })}
            {visible.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                  No hay seguimientos programados.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="space-y-2 md:hidden">
        {visible.map((row) => {
          const due = dueLabel(row.date)
          return (
            <div key={row.key} onClick={() => open(row)} className="cursor-pointer rounded-lg border border-brand-line bg-white p-3">
              <div className="flex items-center gap-2">
                {typeBadge(row)}
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${due.className}`}>{due.text}</span>
                {row.date && <span className="text-xs text-slate-500">{formatDay(row.date)}</span>}
                <span className="ml-auto">
                  <WhatsAppButton phone={row.phone} />
                </span>
              </div>
              <p className="mt-2 text-sm font-medium text-brand-carbon">{row.name}</p>
              <p className="truncate text-xs text-slate-500">{row.detail || row.email}</p>
            </div>
          )
        })}
        {visible.length === 0 && <p className="px-4 py-8 text-center text-sm text-slate-400">No hay seguimientos programados.</p>}
      </div>

      {selectedLead && <LeadDrawer lead={selectedLead} onClose={() => setSelectedLead(null)} />}
      {selectedOpp && (
        <OpportunityModal
          key={selectedOpp.id}
          workspaceId={workspaceId!}
          opp={selectedOpp}
          clients={clients}
          leads={leads ?? []}
          canDelete={role === 'admin'}
          onClose={() => setSelectedOpp(null)}
        />
      )}
    </div>
  )
}
