import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { STATUS_LABELS, useLeads, useUpdateLead } from '../hooks/useLeads'
import { useWorkspace } from '../hooks/useAdmin'
import { useKommoSyncState } from '../hooks/useKommoSync'
import { leadCountsForMetrics } from '../lib/leadValidity'
import { stagesFor } from '../lib/stages'
import type { Lead } from '../types/database'
import { StatusBadge } from '../components/LeadBadges'
import LeadDrawer from '../components/LeadDrawer'
import WhatsAppButton from '../components/WhatsAppButton'
import OpportunitiesDue from '../components/OpportunitiesDue'
import OpenedNoReply from '../components/OpenedNoReply'
import PendingCalls from '../components/PendingCalls'
import { useOpportunities } from '../hooks/useClients'
import { dueOpportunities } from '../lib/opportunities'

// Fecha local (YYYY-MM-DD). toISOString() usa UTC y de noche en Argentina ya es "mañana".
function localDate(offsetDays = 0): string {
  const d = new Date()
  d.setDate(d.getDate() + offsetDays)
  return d.toLocaleDateString('en-CA')
}

function greeting(): string {
  const h = new Date().getHours()
  if (h < 12) return 'Buen día'
  if (h < 20) return 'Buenas tardes'
  return 'Buenas noches'
}

function nameOf(l: Lead) {
  return `${l.first_name ?? ''} ${l.last_name ?? ''}`.trim() || 'Sin nombre'
}

function companyOf(l: Lead): string | null {
  const extra = (l.extra ?? {}) as Record<string, string>
  return l.profile?.company ?? extra.Empresa ?? extra.empresa ?? null
}

function daysAgo(iso: string): string {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000)
  if (days <= 0) return 'hoy'
  if (days === 1) return 'ayer'
  return `hace ${days} días`
}

function shortDate(dateStr: string) {
  return new Date(dateStr.slice(0, 10) + 'T12:00:00').toLocaleDateString('es-AR', { day: '2-digit', month: 'short' })
}

function Avatar({ lead }: { lead: Lead }) {
  const base = companyOf(lead) || nameOf(lead)
  const letters = base
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('')
  return (
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-carbon text-xs font-semibold text-brand-orange">
      {letters || '·'}
    </span>
  )
}

function Kpi({ label, value, tone, hint }: { label: string; value: number; tone: 'red' | 'amber' | 'blue' | 'orange'; hint: string }) {
  const tones = {
    red: 'text-red-600 bg-red-50',
    amber: 'text-amber-600 bg-amber-50',
    blue: 'text-sky-600 bg-sky-50',
    orange: 'text-brand-orange-dark bg-brand-orange/10',
  }
  return (
    <div className="rounded-xl border border-brand-line bg-white p-4 shadow-sm">
      <p className="text-xs font-medium uppercase tracking-wide text-brand-gray">{label}</p>
      <p className="mt-2 flex items-baseline gap-2">
        <span className={`font-display text-3xl font-semibold ${tones[tone].split(' ')[0]}`}>{value}</span>
      </p>
      <p className="mt-1 text-xs text-slate-400">{hint}</p>
    </div>
  )
}

function Panel({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-brand-line bg-white shadow-sm">
      <div className="flex items-center justify-between border-b border-brand-line px-4 py-3">
        <h2 className="font-display text-sm font-semibold text-brand-carbon">{title}</h2>
        {action}
      </div>
      <div>{children}</div>
    </section>
  )
}

export default function TodayPage() {
  const { workspaceId } = useParams()
  const { data: leads, isLoading, error } = useLeads(workspaceId)
  const { data: workspace } = useWorkspace(workspaceId)
  const { data: kommoState } = useKommoSyncState(workspaceId)
  const updateLead = useUpdateLead(workspaceId)
  const [selected, setSelected] = useState<Lead | null>(null)
  const [snoozeFor, setSnoozeFor] = useState<string | null>(null)
  const queryClient = useQueryClient()

  const today = localDate()
  const { data: opps = [] } = useOpportunities(workspaceId!)
  const dueOpps = workspace?.crm_mode === 'advanced' ? dueOpportunities(opps) : []

  const active = useMemo(
    () => (leads ?? []).filter((l) => !l.is_spam && leadCountsForMetrics(l, kommoState?.valid_tags)),
    [leads, kommoState?.valid_tags]
  )
  const open = useMemo(() => active.filter((l) => l.status !== 'ganado' && l.status !== 'perdido'), [active])

  const due = useMemo(
    () =>
      open
        .filter((l) => l.next_contact_at && l.next_contact_at.slice(0, 10) <= today)
        .sort((a, b) => (a.next_contact_at! < b.next_contact_at! ? -1 : 1)),
    [open, today]
  )
  const overdueCount = due.filter((l) => l.next_contact_at!.slice(0, 10) < today).length
  const todayCount = due.length - overdueCount

  const fresh = useMemo(() => open.filter((l) => l.status === 'nuevo' && !l.next_contact_at), [open])
  const inProgress = open.filter((l) => ['reunion', 'cotizado', 'propuesta', 'negociacion'].includes(l.status))

  const stages = useMemo(() => stagesFor(workspace, active.map((l) => l.status)), [workspace, active])
  const byStage = stages.map((s) => ({ s, n: active.filter((l) => l.status === s).length }))
  const maxStage = Math.max(1, ...byStage.map((x) => x.n))

  if (isLoading) return <div className="p-8 text-sm text-slate-500">Cargando…</div>
  if (error) return <div className="p-8 text-sm text-red-600">Error cargando leads.</div>

  const base = `/w/${workspaceId}`
  const dateLabel = new Date().toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' })

  function snooze(lead: Lead, days: number) {
    updateLead.mutate({ id: lead.id, changes: { next_contact_at: localDate(days) } })
    setSnoozeFor(null)
  }

  return (
    <div className="space-y-6 p-4 sm:p-6">
      <div>
        <p className="text-sm capitalize text-brand-gray">{dateLabel}</p>
        <h1 className="font-display text-2xl font-semibold text-brand-carbon">
          {greeting()}
          {workspace ? ` · ${workspace.name}` : ''}
        </h1>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Kpi label="Atrasados" value={overdueCount + dueOpps.filter((o) => o.next_contact_at! < today).length} tone="red" hint="Leads y propuestas vencidos" />
        <Kpi label="Para hoy" value={todayCount + dueOpps.filter((o) => o.next_contact_at === today).length} tone="amber" hint="Leads y propuestas de hoy" />
        <Kpi label="Sin contactar" value={fresh.length} tone="blue" hint="Nuevos, sin fecha de contacto" />
        <Kpi label="En marcha" value={inProgress.length} tone="orange" hint="Reunión, propuesta o negociación" />
      </div>

      {workspace?.crm_mode === 'advanced' && workspaceId && <PendingCalls workspaceId={workspaceId} />}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Panel
            title="Para contactar hoy"
            action={
              <Link to={`${base}/followups`} className="text-xs font-medium text-brand-orange-dark hover:underline">
                Ver todos los seguimientos
              </Link>
            }
          >
            {due.length === 0 ? (
              <p className="px-4 py-10 text-center text-sm text-slate-400">Estás al día: no hay seguimientos para hoy ni atrasados.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {due.slice(0, 12).map((lead) => {
                  const late = lead.next_contact_at!.slice(0, 10) < today
                  return (
                    <li key={lead.id} className="flex items-center gap-3 px-4 py-3 hover:bg-brand-cream/50">
                      <button type="button" onClick={() => setSelected(lead)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                        <Avatar lead={lead} />
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium text-brand-carbon">{nameOf(lead)}</span>
                          <span className="block truncate text-xs text-slate-500">{companyOf(lead) ?? lead.email ?? lead.phone ?? '—'}</span>
                        </span>
                      </button>
                      <span className="hidden sm:block">
                        <StatusBadge status={lead.status} />
                      </span>
                      <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${late ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-700'}`}>
                        {late ? `Atrasado · ${shortDate(lead.next_contact_at!)}` : 'Hoy'}
                      </span>
                      <WhatsAppButton phone={lead.phone} />
                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => setSnoozeFor(snoozeFor === lead.id ? null : lead.id)}
                          className="rounded-md border border-brand-line px-2 py-1 text-xs text-slate-600 hover:bg-brand-cream"
                        >
                          Posponer
                        </button>
                        {snoozeFor === lead.id && (
                          <>
                            <div className="fixed inset-0 z-20" onClick={() => setSnoozeFor(null)} />
                            <div className="absolute right-0 z-30 mt-1 w-32 rounded-lg border border-brand-line bg-white p-1 shadow-lg">
                              {[
                                ['Mañana', 1],
                                ['En 3 días', 3],
                                ['En 1 semana', 7],
                              ].map(([label, d]) => (
                                <button
                                  key={label}
                                  type="button"
                                  onClick={() => snooze(lead, d as number)}
                                  className="block w-full rounded px-2 py-1.5 text-left text-xs hover:bg-brand-cream"
                                >
                                  {label}
                                </button>
                              ))}
                            </div>
                          </>
                        )}
                      </div>
                      <button
                        type="button"
                        title="Marcar como hecho (quita la fecha de contacto)"
                        onClick={() => updateLead.mutate({ id: lead.id, changes: { next_contact_at: null } })}
                        className="rounded-md bg-brand-orange px-2.5 py-1 text-xs font-semibold text-brand-carbon hover:bg-brand-orange-dark"
                      >
                        Hecho
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
            {due.length > 12 && <p className="border-t border-brand-line px-4 py-2 text-xs text-slate-400">Y {due.length - 12} más en Seguimientos.</p>}
          </Panel>
          {workspace?.crm_mode === 'advanced' && workspaceId && <OpenedNoReply workspaceId={workspaceId} onSelect={setSelected} />}
          {workspace?.crm_mode === 'advanced' && workspaceId && <OpportunitiesDue workspaceId={workspaceId} />}
        </div>

        <div className="space-y-6">
          <Panel
            title="Nuevos sin contactar"
            action={
              <Link to={`${base}/leads`} className="text-xs font-medium text-brand-orange-dark hover:underline">
                Ver leads
              </Link>
            }
          >
            {fresh.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-slate-400">No hay leads nuevos esperando.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {fresh.slice(0, 6).map((lead) => (
                  <li key={lead.id}>
                    <button type="button" onClick={() => setSelected(lead)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-brand-cream/50">
                      <Avatar lead={lead} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-brand-carbon">{nameOf(lead)}</span>
                        <span className="block truncate text-xs text-slate-400">
                          {companyOf(lead) ? `${companyOf(lead)} · ` : ''}
                          {daysAgo(lead.created_at)}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {fresh.length > 6 && <p className="border-t border-brand-line px-4 py-2 text-xs text-slate-400">Y {fresh.length - 6} más.</p>}
          </Panel>

          <Panel title="Leads por etapa">
            <ul className="space-y-2.5 p-4">
              {byStage.map(({ s, n }) => (
                <li key={s}>
                  <div className="mb-1 flex justify-between text-xs">
                    <span className="text-slate-600">{STATUS_LABELS[s]}</span>
                    <span className="font-medium text-brand-carbon">{n}</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100">
                    <div className="h-2 rounded-full bg-brand-orange" style={{ width: `${(n / maxStage) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      </div>

      {selected && <LeadDrawer
          lead={selected}
          onClose={() => {
            setSelected(null)
            // Puede haberse registrado un contacto desde la ficha.
            queryClient.invalidateQueries({ queryKey: ['opened-no-reply', workspaceId] })
          }}
        />}
    </div>
  )
}
