import { useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import { formatMoney, useClients, useOpportunities } from '../hooks/useClients'
import { useLeads } from '../hooks/useLeads'
import { useMyWorkspaceRole } from '../hooks/useAdmin'
import { useAuth } from '../context/AuthContext'
import type { Opportunity } from '../types/database'
import OpportunityModal, { OPP_STAGES } from '../components/OpportunityModal'
import WhatsAppButton from '../components/WhatsAppButton'
import { dueOpportunities, isOpenOpp, oppContact } from '../lib/opportunities'
import { localDate } from '../lib/dates'

function fmtDate(iso: string | null): string {
  if (!iso) return ''
  const [y, m, d] = iso.slice(0, 10).split('-')
  return `${d}/${m}/${y}`
}

export default function OpportunitiesPage() {
  const { workspaceId } = useParams()
  const { profile } = useAuth()
  const { role } = useMyWorkspaceRole(workspaceId)
  const { data: opps = [], isLoading } = useOpportunities(workspaceId)
  const { data: clients = [] } = useClients(workspaceId)
  const { data: leads = [] } = useLeads(workspaceId)
  const [modal, setModal] = useState<{ opp?: Opportunity } | null>(null)
  const canDelete = !!profile?.is_master || role === 'admin'

  const open = opps.filter(isOpenOpp)
  const due = dueOpportunities(opps)
  const today = localDate()
  const totals = useMemo(() => {
    const t = { ARS: 0, USD: 0 }
    for (const o of open) if (o.amount) t[o.currency] += Number(o.amount)
    return t
  }, [open])
  const fmtTotals = (t: { ARS: number; USD: number }) =>
    [t.ARS ? formatMoney(t.ARS, 'ARS') : '', t.USD ? formatMoney(t.USD, 'USD') : ''].filter(Boolean).join(' + ') || '—'

  const monthStart = new Date()
  monthStart.setDate(1)
  monthStart.setHours(0, 0, 0, 0)
  const wonThisMonth = opps.filter((o) => o.stage === 'ganada' && o.closed_at && new Date(o.closed_at) >= monthStart)
  const wonTotals = { ARS: 0, USD: 0 }
  for (const o of wonThisMonth) if (o.amount) wonTotals[o.currency] += Number(o.amount)

  return (
    <div className="flex h-[calc(100vh-3.25rem)] flex-col p-4 sm:p-6 md:h-screen">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-semibold text-brand-carbon">Oportunidades</h1>
        <button
          onClick={() => setModal({})}
          className="rounded-md bg-brand-orange px-4 py-2 text-sm font-semibold text-brand-carbon hover:bg-brand-orange-dark"
        >
          + Nueva oportunidad
        </button>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-brand-line bg-white px-4 py-3">
          <p className="text-xs text-brand-gray">Para contactar</p>
          <p className={`mt-1 font-display text-xl font-semibold ${due.length ? 'text-red-600' : 'text-brand-carbon'}`}>{due.length}</p>
        </div>
        <div className="rounded-xl border border-brand-line bg-white px-4 py-3">
          <p className="text-xs text-brand-gray">Abiertas</p>
          <p className="mt-1 font-display text-xl font-semibold text-brand-carbon">{open.length}</p>
        </div>
        <div className="rounded-xl border border-brand-line bg-white px-4 py-3">
          <p className="text-xs text-brand-gray">En juego</p>
          <p className="mt-1 font-display text-xl font-semibold text-brand-orange-dark">{fmtTotals(totals)}</p>
        </div>
        <div className="rounded-xl border border-brand-line bg-white px-4 py-3">
          <p className="text-xs text-brand-gray">Ganadas este mes</p>
          <p className="mt-1 font-display text-xl font-semibold text-green-700">
            {wonThisMonth.length} · {fmtTotals(wonTotals)}
          </p>
        </div>
      </div>

      {isLoading && <p className="text-sm text-slate-400">Cargando…</p>}

      <div className="flex min-h-0 flex-1 gap-4 overflow-x-auto pb-2">
        {OPP_STAGES.map((st) => {
          const col = opps.filter((o) => o.stage === st.key)
          const colTotal = { ARS: 0, USD: 0 }
          for (const o of col) if (o.amount) colTotal[o.currency] += Number(o.amount)
          return (
            <div key={st.key} className={`flex w-72 shrink-0 flex-col rounded-lg border border-t-4 border-brand-line bg-white ${st.color}`}>
              <div className="border-b border-brand-line px-3 py-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-brand-carbon">{st.label}</span>
                  <span className="text-xs text-slate-400">{col.length}</span>
                </div>
                {col.length > 0 && <p className="mt-0.5 text-xs text-brand-gray">{fmtTotals(colTotal)}</p>}
              </div>
              <div className="flex-1 space-y-2 overflow-y-auto p-2">
                {col.map((o) => {
                  const who = oppContact(o, clients, leads)
                  return (
                    <div
                      key={o.id}
                      onClick={() => setModal({ opp: o })}
                      className="cursor-pointer rounded-md border border-brand-line bg-white p-3 text-sm hover:shadow-sm"
                    >
                      <p className="font-medium text-brand-carbon">{o.title}</p>
                      <p className="mt-0.5 text-xs text-brand-gray">
                        {who.name}
                        {who.isClient && <span className="ml-1.5 rounded bg-green-100 px-1.5 py-0.5 text-[10px] font-medium text-green-700">cliente</span>}
                      </p>
                      <p className="mt-2 text-sm font-semibold text-brand-carbon">
                        {formatMoney(o.amount, o.currency)}
                        {o.recurring && <span className="font-normal text-brand-gray"> /mes</span>}
                      </p>
                      {o.expected_close && <p className="mt-1 text-xs text-brand-gray">Cierre: {fmtDate(o.expected_close)}</p>}
                      {o.next_step && <p className="mt-1 text-xs text-slate-500">→ {o.next_step}</p>}
                      {isOpenOpp(o) && (
                        <div className="mt-2 flex items-center justify-between gap-2">
                          {o.next_contact_at ? (
                            <span
                              className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                                o.next_contact_at < today
                                  ? 'bg-red-100 text-red-700'
                                  : o.next_contact_at === today
                                    ? 'bg-amber-100 text-amber-700'
                                    : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {o.next_contact_at === today ? 'Contactar hoy' : `${o.next_contact_at < today ? 'Atrasado' : 'Contactar'} ${fmtDate(o.next_contact_at)}`}
                            </span>
                          ) : (
                            <span className="text-xs text-slate-400">Sin seguimiento</span>
                          )}
                          <WhatsAppButton phone={who.phone} />
                        </div>
                      )}
                    </div>
                  )
                })}
                {col.length === 0 && <p className="py-4 text-center text-xs text-slate-400">Vacío</p>}
              </div>
            </div>
          )
        })}
      </div>

      {modal && workspaceId && (
        <OpportunityModal
          key={modal.opp?.id ?? 'new'}
          workspaceId={workspaceId}
          opp={modal.opp}
          clients={clients}
          leads={leads}
          canDelete={canDelete}
          onClose={() => setModal(null)}
        />
      )}
    </div>
  )
}
