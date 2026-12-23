import { useState } from 'react'
import type { OpportunityInteraction } from '../types/database'
import { useAddOpportunityInteraction, useOpportunityInteractions, useSaveOpportunity } from '../hooks/useClients'
import { formatDay, localDate } from '../lib/dates'
import WhatsAppButton from './WhatsAppButton'

const CHANNELS: { key: NonNullable<OpportunityInteraction['channel']>; label: string; color: string }[] = [
  { key: 'whatsapp', label: 'WhatsApp', color: 'bg-green-100 text-green-700' },
  { key: 'email', label: 'Email', color: 'bg-sky-100 text-sky-700' },
  { key: 'llamada', label: 'Llamada', color: 'bg-amber-100 text-amber-700' },
  { key: 'reunion', label: 'Reunión', color: 'bg-violet-100 text-violet-700' },
  { key: 'instagram', label: 'Instagram', color: 'bg-pink-100 text-pink-700' },
  { key: 'linkedin', label: 'LinkedIn', color: 'bg-blue-100 text-blue-700' },
  { key: 'otro', label: 'Otro', color: 'bg-slate-100 text-slate-600' },
]

const inputCls =
  'w-full rounded-md border border-brand-line bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-orange/40'

export default function OpportunityFollowUp({
  workspaceId,
  opportunityId,
  title,
  contact,
  nextContact,
  onNextContact,
}: {
  workspaceId: string
  opportunityId: string
  title: string
  contact: { name: string; person: string | null; phone: string | null; email: string | null }
  nextContact: string
  onNextContact: (v: string) => void
}) {
  const { data: items = [], isLoading } = useOpportunityInteractions(opportunityId)
  const add = useAddOpportunityInteraction(workspaceId)
  const save = useSaveOpportunity(workspaceId)
  const [channel, setChannel] = useState<NonNullable<OpportunityInteraction['channel']>>('whatsapp')
  const [date, setDate] = useState(localDate())
  const [summary, setSummary] = useState('')
  const [error, setError] = useState<string | null>(null)

  // La fecha se guarda en el momento, sin esperar al botón Guardar del formulario.
  async function setNext(value: string) {
    setError(null)
    onNextContact(value)
    try {
      await save.mutateAsync({ id: opportunityId, title, next_contact_at: value || null })
    } catch (e) {
      setError((e as Error).message)
    }
  }

  async function register() {
    if (!summary.trim()) return
    setError(null)
    try {
      await add.mutateAsync({ opportunity_id: opportunityId, summary: summary.trim(), channel, occurred_on: date })
      setSummary('')
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium text-brand-carbon">{contact.person ? `${contact.person} · ${contact.name}` : contact.name}</span>
        <WhatsAppButton phone={contact.phone} />
        {contact.email && (
          <a href={`mailto:${contact.email}`} className="text-xs text-brand-orange-dark hover:underline">
            {contact.email}
          </a>
        )}
        {!contact.phone && !contact.email && <span className="text-xs text-slate-400">Sin teléfono ni email cargados.</span>}
      </div>

      <div className="rounded-lg border border-brand-line bg-white p-3">
        <label className="mb-1.5 block text-xs font-medium text-slate-500">Próximo contacto</label>
        <div className="flex flex-wrap items-center gap-2">
          <input type="date" value={nextContact} onChange={(e) => setNext(e.target.value)} className={`${inputCls} !w-44`} />
          {[
            ['Mañana', 1],
            ['En 3 días', 3],
            ['En 1 semana', 7],
            ['En 15 días', 15],
          ].map(([label, d]) => (
            <button
              key={label}
              type="button"
              onClick={() => setNext(localDate(d as number))}
              className="rounded-md border border-brand-line px-2.5 py-1 text-xs hover:bg-brand-cream"
            >
              {label}
            </button>
          ))}
          {nextContact && (
            <button type="button" onClick={() => setNext('')} className="text-xs text-slate-400 hover:underline">
              Quitar
            </button>
          )}
        </div>
      </div>

      <div className="space-y-2 rounded-lg border border-brand-line bg-white p-3">
        <label className="block text-xs font-medium text-slate-500">Registrar interacción</label>
        <div className="flex gap-2">
          <select value={channel} onChange={(e) => setChannel(e.target.value as typeof channel)} className={inputCls}>
            {CHANNELS.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </select>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} />
        </div>
        <textarea rows={2} value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="Qué se habló, qué sigue…" className={inputCls} />
        <button
          type="button"
          onClick={register}
          disabled={!summary.trim() || add.isPending}
          className="rounded-md bg-brand-carbon px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
        >
          {add.isPending ? 'Guardando…' : 'Agregar al historial'}
        </button>
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}

      <div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-brand-gray">Historial</p>
        {isLoading ? (
          <p className="text-sm text-slate-400">Cargando…</p>
        ) : items.length === 0 ? (
          <p className="text-sm text-slate-400">Todavía no hay interacciones.</p>
        ) : (
          <ul className="space-y-2">
            {items.map((i) => {
              const ch = CHANNELS.find((c) => c.key === i.channel)
              return (
                <li key={i.id} className="rounded-md border border-brand-line bg-white p-3 text-sm">
                  <div className="mb-1 flex items-center gap-2 text-xs text-brand-gray">
                    <span>{formatDay(i.occurred_on)}</span>
                    {ch && <span className={`rounded-full px-2 py-0.5 font-medium ${ch.color}`}>{ch.label}</span>}
                    {i.source === 'chatgpt' && <span>Chat (IA)</span>}
                  </div>
                  <p className="whitespace-pre-wrap text-brand-carbon">{i.summary}</p>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}
