import { useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import { formatMoney, useClients, useOpportunities } from '../hooks/useClients'
import { useLeads } from '../hooks/useLeads'
import { useMyWorkspaceRole } from '../hooks/useAdmin'
import { useAuth } from '../context/AuthContext'
import type { Client, ClientStatus, Opportunity } from '../types/database'
import ClientModal from '../components/ClientModal'
import OpportunityModal from '../components/OpportunityModal'

const TABS: { key: ClientStatus | 'todos'; label: string }[] = [
  { key: 'activo', label: 'Activos' },
  { key: 'pausado', label: 'Pausados' },
  { key: 'ex', label: 'Ex clientes' },
  { key: 'todos', label: 'Todos' },
]

const STATUS_STYLE: Record<ClientStatus, string> = {
  activo: 'bg-green-100 text-green-700',
  pausado: 'bg-amber-100 text-amber-700',
  ex: 'bg-slate-200 text-slate-600',
}
const STATUS_LABEL: Record<ClientStatus, string> = { activo: 'Activo', pausado: 'Pausado', ex: 'Ex cliente' }

function fmtDate(iso: string | null): string {
  if (!iso) return '—'
  const [y, m, d] = iso.slice(0, 10).split('-')
  return `${d}/${m}/${y}`
}

export default function ClientsPage() {
  const { workspaceId } = useParams()
  const { profile } = useAuth()
  const { role } = useMyWorkspaceRole(workspaceId)
  const { data: clients = [], isLoading } = useClients(workspaceId)
  const { data: opps = [] } = useOpportunities(workspaceId)
  const { data: leads = [] } = useLeads(workspaceId)
  const [tab, setTab] = useState<ClientStatus | 'todos'>('activo')
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState<Client | 'new' | null>(null)
  const [oppModal, setOppModal] = useState<{ opp?: Opportunity; clientId?: string } | null>(null)
  const canDelete = !!profile?.is_master || role === 'admin'

  const openOpps = (cid: string) => opps.filter((o) => o.client_id === cid && !['ganada', 'perdida'].includes(o.stage))

  const counts = useMemo(() => {
    const c: Record<string, number> = { todos: clients.length, activo: 0, pausado: 0, ex: 0 }
    for (const x of clients) c[x.status]++
    return c
  }, [clients])

  const mrr = useMemo(() => {
    const t = { ARS: 0, USD: 0 }
    for (const c of clients) if (c.status === 'activo' && c.monthly_fee) t[c.fee_currency] += Number(c.monthly_fee)
    return t
  }, [clients])

  const withOpen = clients.filter((c) => c.status !== 'ex' && openOpps(c.id).length > 0).length

  const shown = clients.filter((c) => {
    if (tab !== 'todos' && c.status !== tab) return false
    const q = search.trim().toLowerCase()
    if (!q) return true
    return [c.name, c.contact_name, c.email, c.services.join(' ')].some((v) => (v ?? '').toLowerCase().includes(q))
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
        <Kpi label="Clientes activos" value={String(counts.activo)} />
        <Kpi
          label="Abono mensual"
          value={[mrr.ARS ? formatMoney(mrr.ARS, 'ARS') : '', mrr.USD ? formatMoney(mrr.USD, 'USD') : ''].filter(Boolean).join(' + ') || '—'}
        />
        <Kpi label="Con propuesta activa" value={String(withOpen)} accent />
        <Kpi label="Ex clientes" value={String(counts.ex)} />
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex gap-1 rounded-lg bg-white p-1 border border-brand-line">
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
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar cliente…"
          className="ml-auto w-full rounded-md border border-brand-line bg-white px-3 py-2 text-sm sm:w-64 focus:outline-none focus:ring-2 focus:ring-brand-orange/40"
        />
      </div>

      <div className="overflow-x-auto rounded-xl border border-brand-line bg-white">
        <table className="w-full text-sm">
          <thead className="border-b border-brand-line bg-brand-cream/60 text-left text-xs uppercase tracking-wide text-brand-gray">
            <tr>
              <th className="px-4 py-2.5">Cliente</th>
              <th className="px-4 py-2.5">Estado</th>
              <th className="px-4 py-2.5">Servicios</th>
              <th className="px-4 py-2.5">Abono</th>
              <th className="px-4 py-2.5">Desde</th>
              <th className="px-4 py-2.5">Propuestas</th>
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-slate-400">
                  Cargando…
                </td>
              </tr>
            )}
            {!isLoading && shown.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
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
                        {c.contact_name && <p className="truncate text-xs text-brand-gray">{c.contact_name}</p>}
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[c.status]}`}>{STATUS_LABEL[c.status]}</span>
                  </td>
                  <td className="px-4 py-3 text-brand-gray">{c.services.join(', ') || '—'}</td>
                  <td className="px-4 py-3 text-brand-carbon">{formatMoney(c.monthly_fee, c.fee_currency)}</td>
                  <td className="px-4 py-3 text-brand-gray">{fmtDate(c.since)}</td>
                  <td className="px-4 py-3">
                    {open.length > 0 ? (
                      <span className="rounded-full bg-brand-orange/15 px-2 py-0.5 text-xs font-semibold text-brand-orange-dark">
                        {open.length} abierta{open.length > 1 ? 's' : ''}
                      </span>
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

function Kpi({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="rounded-xl border border-brand-line bg-white px-4 py-3">
      <p className="text-xs text-brand-gray">{label}</p>
      <p className={`mt-1 font-display text-xl font-semibold ${accent ? 'text-brand-orange-dark' : 'text-brand-carbon'}`}>{value}</p>
    </div>
  )
}
