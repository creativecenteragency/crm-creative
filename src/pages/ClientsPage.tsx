import { useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import { formatMoney, useClients, useOpportunities } from '../hooks/useClients'
import { useLeads } from '../hooks/useLeads'
import { useMyWorkspaceRole } from '../hooks/useAdmin'
import { useAuth } from '../context/AuthContext'
import type { Client, ClientStatus, Opportunity } from '../types/database'
import ClientModal from '../components/ClientModal'
import OpportunityModal from '../components/OpportunityModal'
import { CLIENT_STATUS_LABEL, CLIENT_STATUS_STYLE, CURRENT_STATUSES } from '../lib/clientFields'

type Tab = 'vigentes' | ClientStatus | 'todos'
const TABS: { key: Tab; label: string }[] = [
  { key: 'vigentes', label: 'Vigentes' },
  { key: 'finalizado', label: 'Trabajo finalizado' },
  { key: 'no_activo', label: 'No activos' },
  { key: 'baja', label: 'Bajas' },
  { key: 'todos', label: 'Todos' },
]

function Chips({ items, className }: { items: string[]; className: string }) {
  if (items.length === 0) return <span className="text-slate-300">—</span>
  return (
    <div className="flex flex-wrap gap-1">
      {items.map((i) => (
        <span key={i} className={`rounded px-1.5 py-0.5 text-xs font-medium ${className}`}>
          {i}
        </span>
      ))}
    </div>
  )
}

export default function ClientsPage() {
  const { workspaceId } = useParams()
  const { profile } = useAuth()
  const { role } = useMyWorkspaceRole(workspaceId)
  const { data: clients = [], isLoading } = useClients(workspaceId)
  const { data: opps = [] } = useOpportunities(workspaceId)
  const { data: leads = [] } = useLeads(workspaceId)
  const [tab, setTab] = useState<Tab>('vigentes')
  const [search, setSearch] = useState('')
  const [industryFilter, setIndustryFilter] = useState('')
  const [editing, setEditing] = useState<Client | 'new' | null>(null)
  const [oppModal, setOppModal] = useState<{ opp?: Opportunity; clientId?: string } | null>(null)
  const canDelete = !!profile?.is_master || role === 'admin'

  const openOpps = (cid: string) => opps.filter((o) => o.client_id === cid && !['ganada', 'perdida'].includes(o.stage))
  // Hizo un proyecto puntual, no tiene fee y no hay propuesta en curso: hay que ofrecerle un servicio recurrente.
  const isFeeCandidate = (c: Client) => c.status === 'finalizado' && c.fee_services.length === 0 && openOpps(c.id).length === 0

  const industries = useMemo(() => [...new Set(clients.flatMap((c) => c.industries))].sort(), [clients])

  const counts = useMemo(() => {
    const c: Record<string, number> = { todos: clients.length, vigentes: 0, finalizado: 0, no_activo: 0, baja: 0 }
    for (const x of clients) {
      c[x.status] = (c[x.status] ?? 0) + 1
      if (CURRENT_STATUSES.includes(x.status)) c.vigentes++
    }
    return c
  }, [clients])

  const mrr = useMemo(() => {
    const t = { ARS: 0, USD: 0 }
    for (const c of clients) if (CURRENT_STATUSES.includes(c.status) && c.monthly_fee) t[c.fee_currency] += Number(c.monthly_fee)
    return t
  }, [clients])

  const withOpen = clients.filter((c) => c.status !== 'baja' && openOpps(c.id).length > 0).length
  const candidates = clients.filter(isFeeCandidate).length

  const shown = clients.filter((c) => {
    if (tab === 'vigentes' ? !CURRENT_STATUSES.includes(c.status) : tab !== 'todos' && c.status !== tab) return false
    if (industryFilter && !c.industries.includes(industryFilter)) return false
    const q = search.trim().toLowerCase()
    if (!q) return true
    return [c.name, c.contact_name, c.email, c.industries.join(' '), c.fee_services.join(' '), c.oneshot_services.join(' ')].some((v) =>
      (v ?? '').toLowerCase().includes(q),
    )
  })

  return (
    <div className="p-4 sm:p-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-semibold text-brand-carbon">Clientes</h1>
        <button
          onClick={() => setEditing('new')}
          className="rounded-md bg-brand-orange px-4 py-2 text-sm font-semibold text-brand-carbon hover:bg-brand-orange-dark"
        >
          + Nuevo cliente
        </button>
      </div>

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Clientes vigentes" value={String(counts.vigentes)} />
        <Kpi
          label="Abono mensual (vigentes)"
          value={[mrr.ARS ? formatMoney(mrr.ARS, 'ARS') : '', mrr.USD ? formatMoney(mrr.USD, 'USD') : ''].filter(Boolean).join(' + ') || '—'}
        />
        <Kpi label="Con propuesta activa" value={String(withOpen)} accent />
        <Kpi label="Candidatos a fee" value={String(candidates)} hint="Trabajo finalizado, sin servicio recurrente ni propuesta" />
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1 rounded-lg border border-brand-line bg-white p-1">
          {TABS.map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`rounded-md px-3 py-1.5 text-sm font-medium ${tab === t.key ? 'bg-brand-carbon text-white' : 'text-brand-gray hover:bg-brand-cream'}`}
            >
              {t.label} <span className="opacity-60">{counts[t.key]}</span>
            </button>
          ))}
        </div>
        <div className="ml-auto flex w-full gap-2 sm:w-auto">
          <select
            value={industryFilter}
            onChange={(e) => setIndustryFilter(e.target.value)}
            className="rounded-md border border-brand-line bg-white px-3 py-2 text-sm"
          >
            <option value="">Todas las industrias</option>
            {industries.map((i) => (
              <option key={i} value={i}>
                {i}
              </option>
            ))}
          </select>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar…"
            className="w-full rounded-md border border-brand-line bg-white px-3 py-2 text-sm sm:w-56 focus:outline-none focus:ring-2 focus:ring-brand-orange/40"
          />
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-brand-line bg-white">
        <table className="w-full text-sm">
          <thead className="border-b border-brand-line bg-brand-cream/60 text-left text-xs uppercase tracking-wide text-brand-gray">
            <tr>
              <th className="px-4 py-2.5">Cliente</th>
              <th className="px-4 py-2.5">Estado</th>
              <th className="px-4 py-2.5">Público</th>
              <th className="px-4 py-2.5">Servicios con fee</th>
              <th className="px-4 py-2.5">One Shot</th>
              <th className="px-4 py-2.5">Abono</th>
              <th className="px-4 py-2.5">Propuestas</th>
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={7} className="px-4 py-6 text-center text-slate-400">
                  Cargando…
                </td>
              </tr>
            )}
            {!isLoading && shown.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                  {clients.length === 0 ? 'Todavía no hay clientes. Cargá uno o convertí un lead ganado.' : 'Sin resultados.'}
                </td>
              </tr>
            )}
            {shown.map((c) => {
              const open = openOpps(c.id)
              return (
                <tr key={c.id} onClick={() => setEditing(c)} className="cursor-pointer border-b border-brand-line last:border-0 hover:bg-brand-cream/40">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-carbon text-xs font-semibold text-white">
                        {c.name.slice(0, 1).toUpperCase()}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate font-medium text-brand-carbon">{c.name}</p>
                        {c.industries.length > 0 && <p className="truncate text-xs text-brand-gray">{c.industries.join(' · ')}</p>}
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${CLIENT_STATUS_STYLE[c.status]}`}>
                      {CLIENT_STATUS_LABEL[c.status]}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-brand-gray">{c.audience ?? '—'}</td>
                  <td className="px-4 py-3">
                    <Chips items={c.fee_services} className="bg-pink-100 text-pink-700" />
                  </td>
                  <td className="px-4 py-3">
                    <Chips items={c.oneshot_services} className="bg-violet-100 text-violet-700" />
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-brand-carbon">{formatMoney(c.monthly_fee, c.fee_currency)}</td>
                  <td className="px-4 py-3">
                    {open.length > 0 ? (
                      <span className="rounded-full bg-brand-orange/15 px-2 py-0.5 text-xs font-semibold text-brand-orange-dark">
                        {open.length} abierta{open.length > 1 ? 's' : ''}
                      </span>
                    ) : isFeeCandidate(c) ? (
                      <span className="whitespace-nowrap rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700">Ofrecer fee</span>
                    ) : (
                      <span className="text-slate-300">—</span>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {editing && workspaceId && (
        <ClientModal
          key={editing === 'new' ? 'new' : editing.id}
          workspaceId={workspaceId}
          client={editing === 'new' ? undefined : editing}
          opportunities={opps}
          canDelete={canDelete}
          industrySuggestions={industries}
          onClose={() => setEditing(null)}
          onNewOpportunity={(clientId) => setOppModal({ clientId })}
          onOpenOpportunity={(opp) => setOppModal({ opp })}
        />
      )}
      {oppModal && workspaceId && (
        <OpportunityModal
          key={oppModal.opp?.id ?? 'new'}
          workspaceId={workspaceId}
          opp={oppModal.opp}
          defaultClientId={oppModal.clientId}
          clients={clients}
          leads={leads}
          canDelete={canDelete}
          onClose={() => setOppModal(null)}
        />
      )}
    </div>
  )
}

function Kpi({ label, value, accent, hint }: { label: string; value: string; accent?: boolean; hint?: string }) {
  return (
    <div className="rounded-xl border border-brand-line bg-white px-4 py-3" title={hint}>
      <p className="text-xs text-brand-gray">{label}</p>
      <p className={`mt-1 font-display text-xl font-semibold ${accent ? 'text-brand-orange-dark' : 'text-brand-carbon'}`}>{value}</p>
    </div>
  )
}
