import { useState } from 'react'
import type { Client, Currency, Lead, Opportunity, OpportunityStage } from '../types/database'
import { useDeleteOpportunity, useSaveOpportunity } from '../hooks/useClients'
import { oppContact } from '../lib/opportunities'
import OpportunityFollowUp from './OpportunityFollowUp'

export const OPP_STAGES: { key: OpportunityStage; label: string; color: string }[] = [
  { key: 'detectada', label: 'Detectada', color: 'border-t-slate-400' },
  { key: 'propuesta', label: 'Propuesta enviada', color: 'border-t-sky-500' },
  { key: 'negociacion', label: 'Negociación', color: 'border-t-amber-500' },
  { key: 'ganada', label: 'Ganada', color: 'border-t-green-500' },
  { key: 'perdida', label: 'Perdida', color: 'border-t-red-400' },
]

const inputCls =
  'w-full rounded-md border border-brand-line bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-orange/40'

function leadLabel(l: Lead): string {
  const name = `${l.first_name ?? ''} ${l.last_name ?? ''}`.trim() || '(sin nombre)'
  const company = (l.profile as { company?: string } | null)?.company
  return company ? `${name} · ${company}` : name
}

export default function OpportunityModal({
  workspaceId,
  opp,
  defaultClientId,
  clients,
  leads,
  canDelete,
  onClose,
}: {
  workspaceId: string
  opp?: Opportunity
  defaultClientId?: string
  clients: Client[]
  leads: Lead[]
  canDelete: boolean
  onClose: () => void
}) {
  const save = useSaveOpportunity(workspaceId)
  const del = useDeleteOpportunity(workspaceId)
  const [target, setTarget] = useState(
    opp ? (opp.client_id ? `c:${opp.client_id}` : `l:${opp.lead_id}`) : defaultClientId ? `c:${defaultClientId}` : '',
  )
  const [title, setTitle] = useState(opp?.title ?? '')
  const [service, setService] = useState(opp?.service ?? '')
  const [amount, setAmount] = useState(opp?.amount != null ? String(opp.amount) : '')
  const [currency, setCurrency] = useState<Currency>(opp?.currency ?? 'ARS')
  const [recurring, setRecurring] = useState(opp?.recurring ?? false)
  const [stage, setStage] = useState<OpportunityStage>(opp?.stage ?? 'propuesta')
  const [expectedClose, setExpectedClose] = useState(opp?.expected_close ?? '')
  const [proposalUrl, setProposalUrl] = useState(opp?.proposal_url ?? '')
  const [nextStep, setNextStep] = useState(opp?.next_step ?? '')
  const [lostReason, setLostReason] = useState(opp?.lost_reason ?? '')
  const [notes, setNotes] = useState(opp?.notes ?? '')
  const [error, setError] = useState<string | null>(null)
  const [nextContact, setNextContact] = useState(opp?.next_contact_at ?? '')
  const [tab, setTab] = useState<'seguimiento' | 'datos'>(opp ? 'seguimiento' : 'datos')

  const openLeads = leads.filter((l) => !l.is_spam && l.status !== 'perdido')

  async function handleSave() {
    setError(null)
    if (!title.trim()) return setError('Ponele un título a la oportunidad.')
    if (!target) return setError('Elegí para quién es (cliente o lead).')
    const [kind, id] = [target.slice(0, 1), target.slice(2)]
    try {
      await save.mutateAsync({
        id: opp?.id,
        title: title.trim(),
        client_id: kind === 'c' ? id : null,
        lead_id: kind === 'l' ? id : null,
        service: service.trim() || null,
        amount: amount.trim() === '' ? null : Number(amount.replace(',', '.')),
        currency,
        recurring,
        stage,
        expected_close: expectedClose || null,
        proposal_url: proposalUrl.trim() || null,
        next_step: nextStep.trim() || null,
        lost_reason: stage === 'perdida' ? lostReason.trim() || null : null,
        notes: notes.trim() || null,
        next_contact_at: nextContact || null,
      })
      onClose()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  async function handleDelete() {
    if (!opp || !window.confirm('¿Eliminar esta oportunidad? No se puede deshacer.')) return
    await del.mutateAsync(opp.id)
    onClose()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div className="relative flex max-h-[90vh] w-full max-w-xl flex-col rounded-xl bg-[#f8f6f2] shadow-2xl">
        <div className="flex items-center justify-between border-b border-brand-line px-6 py-4">
          <h2 className="font-display text-lg font-semibold text-brand-carbon">
            {opp ? 'Oportunidad' : 'Nueva oportunidad'}
          </h2>
          <button onClick={onClose} className="rounded-md px-2 py-1 text-slate-400 hover:bg-slate-100">
            ✕
          </button>
        </div>
        {opp && (
          <div className="flex gap-1 border-b border-brand-line px-6 pt-2">
            {(['seguimiento', 'datos'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                className={`border-b-2 px-3 py-2 text-sm font-medium ${tab === t ? 'border-brand-orange text-brand-carbon' : 'border-transparent text-brand-gray'}`}
              >
                {t === 'seguimiento' ? 'Seguimiento' : 'Datos'}
              </button>
            ))}
          </div>
        )}
        <div className="space-y-3 overflow-y-auto px-6 py-4">
          {opp && tab === 'seguimiento' && (
            <OpportunityFollowUp
              workspaceId={workspaceId}
              opportunityId={opp.id}
              title={opp.title}
              contact={oppContact(opp, clients, leads)}
              nextContact={nextContact}
              onNextContact={setNextContact}
            />
          )}
          <div className={tab === 'datos' ? 'space-y-3' : 'hidden'}>
          {!opp && (
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-500">Próximo contacto</label>
              <input type="date" value={nextContact} onChange={(e) => setNextContact(e.target.value)} className={inputCls} />
            </div>
          )}
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-500">Para</label>
            <select value={target} onChange={(e) => setTarget(e.target.value)} className={inputCls}>
              <option value="">Elegí un cliente o un lead…</option>
              <optgroup label="Clientes">
                {clients.map((c) => (
                  <option key={c.id} value={`c:${c.id}`}>
                    {c.name}
                    {c.status === 'baja' ? ' (baja)' : ''}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Leads">
                {openLeads.map((l) => (
                  <option key={l.id} value={`l:${l.id}`}>
                    {leadLabel(l)}
                  </option>
                ))}
              </optgroup>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-500">Título</label>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ej: Ampliación a gestión de redes"
              className={inputCls}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-500">Servicio</label>
              <input value={service} onChange={(e) => setService(e.target.value)} placeholder="Ads, web, redes…" className={inputCls} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-500">Etapa</label>
              <select value={stage} onChange={(e) => setStage(e.target.value as OpportunityStage)} className={inputCls}>
                {OPP_STAGES.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-[1fr_90px] gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-500">Monto</label>
              <input
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0"
                className={inputCls}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-500">Moneda</label>
              <select value={currency} onChange={(e) => setCurrency(e.target.value as Currency)} className={inputCls}>
                <option value="ARS">ARS</option>
                <option value="USD">USD</option>
              </select>
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-600">
            <input type="checkbox" checked={recurring} onChange={(e) => setRecurring(e.target.checked)} />
            Es un monto mensual (abono)
          </label>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-500">Cierre estimado</label>
              <input type="date" value={expectedClose} onChange={(e) => setExpectedClose(e.target.value)} className={inputCls} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-500">Link a la propuesta</label>
              <input value={proposalUrl} onChange={(e) => setProposalUrl(e.target.value)} placeholder="https://…" className={inputCls} />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-500">Próximo paso</label>
            <input value={nextStep} onChange={(e) => setNextStep(e.target.value)} className={inputCls} />
          </div>
          {stage === 'perdida' && (
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-500">Motivo de la pérdida</label>
              <input value={lostReason} onChange={(e) => setLostReason(e.target.value)} className={inputCls} />
            </div>
          )}
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-500">Notas</label>
            <textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} className={inputCls} />
          </div>
          {error && <p className="text-sm text-red-600">{error}</p>}
          </div>
        </div>
        <div className="flex items-center gap-3 border-t border-brand-line px-6 py-4">
          <button
            onClick={handleSave}
            disabled={save.isPending}
            className="rounded-md bg-brand-orange px-4 py-2 text-sm font-semibold text-brand-carbon hover:bg-brand-orange-dark disabled:opacity-50"
          >
            {save.isPending ? 'Guardando…' : 'Guardar'}
          </button>
          <button onClick={onClose} className="text-sm text-slate-500 hover:underline">
            Cancelar
          </button>
          {opp && canDelete && (
            <button onClick={handleDelete} className="ml-auto text-xs text-red-500 hover:underline">
              Eliminar
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
