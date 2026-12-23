import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { useLeads, useUpdateLead, STATUS_LABELS } from '../hooks/useLeads'
import type { Lead, LeadStatus, LostReason } from '../types/database'
import { KanbanCardFields, KanbanFieldsMenu, useKanbanFields } from '../lib/kanbanFields'
import LeadDrawer from '../components/LeadDrawer'
import LostReasonField, { RecontactBadge } from '../components/LostReasonField'
import KommoKanban from '../components/KommoKanban'
import { useWorkspace } from '../hooks/useAdmin'
import { useKommoSyncState } from '../hooks/useKommoSync'
import { stagesFor } from '../lib/stages'

export default function KanbanPage() {
  const { workspaceId } = useParams()
  const { data: leads, isLoading, error } = useLeads(workspaceId)
  const updateLead = useUpdateLead(workspaceId)
  const [selected, setSelected] = useState<Lead | null>(null)
  const [dragOverStatus, setDragOverStatus] = useState<LeadStatus | null>(null)
  // Lead recién pasado a Perdido, para preguntar el motivo.
  const [askReason, setAskReason] = useState<Lead | null>(null)
  const [reason, setReason] = useState<LostReason | null>(null)
  const [recontactDate, setRecontactDate] = useState('')

  function move(id: string, status: LeadStatus) {
    const lead = leads?.find((l) => l.id === id)
    if (!lead || lead.status === status) return
    updateLead.mutate({ id, changes: { status } })
    if (status === 'perdido') {
      setReason(null)
      setRecontactDate('')
      setAskReason(lead)
    }
  }

  function saveReason() {
    updateLead.mutate({
      id: askReason!.id,
      changes: {
        lost_reason: reason,
        ...(reason === 'no_ahora' && recontactDate ? { next_contact_at: recontactDate } : {}),
      },
    })
    setAskReason(null)
  }
  const { data: workspace } = useWorkspace(workspaceId)
  const cardFields = useKanbanFields(workspaceId)
  const { data: kommoState } = useKommoSyncState(workspaceId)
  // Con Kommo como fuente, el tablero por defecto refleja las etapas de Kommo; el de
  // estados propios del CRM (Nuevo → Ganado) sigue disponible con el selector.
  const hasKommoBoard = workspace?.lead_source === 'kommo' && !!kommoState
  const [board, setBoard] = useState<'kommo' | 'crm'>('kommo')
  const showKommo = hasKommoBoard && board === 'kommo'

  if (isLoading) return <div className="p-8 text-sm text-slate-500">Cargando leads…</div>
  if (error) return <div className="p-8 text-sm text-red-600">Error cargando leads.</div>

  const visibleLeads = (leads ?? []).filter((l) => !l.is_spam)
  const stages = stagesFor(workspace, visibleLeads.map((l) => l.status))

  return (
    <div className="flex h-[calc(100vh-3.25rem)] flex-col p-4 sm:p-6 md:h-screen">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="font-display text-2xl font-semibold text-brand-carbon">Kanban</h1>
        {hasKommoBoard && (
          <div className="inline-flex rounded-full border border-brand-line bg-white p-0.5 text-xs font-medium">
            {(
              [
                ['kommo', 'Etapas de Kommo'],
                ['crm', 'Estados del CRM'],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={board === value}
                onClick={() => setBoard(value)}
                className={`rounded-full px-3 py-1 transition-colors ${
                  board === value ? 'bg-brand-orange/15 text-brand-carbon' : 'text-brand-gray hover:text-brand-carbon'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        {!showKommo && <KanbanFieldsMenu fields={cardFields.fields} onToggle={cardFields.toggle} onReset={cardFields.reset} />}
      </div>
      {showKommo ? (
        <KommoKanban leads={visibleLeads} pipelines={kommoState?.pipelines} validTags={kommoState?.valid_tags} onOpen={setSelected} />
      ) : (
      <div className="flex min-h-0 flex-1 gap-4 overflow-x-auto pb-2">
        {stages.map((status) => {
          const columnLeads = visibleLeads.filter((l) => l.status === status)
          return (
            <div
              key={status}
              onDragOver={(e) => {
                e.preventDefault()
                setDragOverStatus(status)
              }}
              onDragLeave={() => setDragOverStatus(null)}
              onDrop={(e) => {
                e.preventDefault()
                const leadId = e.dataTransfer.getData('text/lead-id')
                if (leadId) move(leadId, status)
                setDragOverStatus(null)
              }}
              className={`w-72 shrink-0 rounded-lg border bg-white flex flex-col ${
                dragOverStatus === status ? 'border-brand-orange bg-brand-cream' : 'border-brand-line'
              }`}
            >
              <div className="px-3 py-2.5 border-b border-brand-line flex items-center justify-between">
                <span className="text-sm font-medium text-brand-carbon">{STATUS_LABELS[status]}</span>
                <span className="text-xs text-slate-400">{columnLeads.length}</span>
              </div>
              <div className="p-2 space-y-2 overflow-y-auto flex-1">
                {columnLeads.map((lead) => (
                  <div
                    key={lead.id}
                    draggable
                    onDragStart={(e) => e.dataTransfer.setData('text/lead-id', lead.id)}
                    onClick={() => setSelected(lead)}
                    className="rounded-md border border-brand-line bg-white p-3 text-sm cursor-pointer hover:shadow-sm"
                  >
                    <p className="font-medium text-brand-carbon">
                      {lead.first_name} {lead.last_name}
                    </p>
                    <KanbanCardFields lead={lead} fields={cardFields.fields} />
                    {lead.status === 'perdido' && <RecontactBadge reason={lead.lost_reason} />}
                    {/* El drag-and-drop es HTML5 nativo y no funciona por touch;
                        en mobile cambiamos el estado con este select en su lugar. */}
                    <select
                      value={lead.status}
                      onChange={(e) => move(lead.id, e.target.value as LeadStatus)}
                      onClick={(e) => e.stopPropagation()}
                      className="mt-2 w-full text-xs rounded border border-brand-line px-1.5 py-1 md:hidden"
                    >
                      {stages.map((s) => (
                        <option key={s} value={s}>
                          {STATUS_LABELS[s]}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
                {columnLeads.length === 0 && (
                  <p className="text-xs text-slate-400 text-center py-4">Sin leads</p>
                )}
              </div>
            </div>
          )
        })}
      </div>
      )}

      {askReason && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/50" />
          <div className="relative w-full max-w-sm space-y-3 rounded-xl bg-white p-5 shadow-2xl">
            <h2 className="font-display text-lg font-semibold text-brand-carbon">
              ¿Por qué se perdió {askReason.first_name} {askReason.last_name}?
            </h2>
            <LostReasonField value={reason} onChange={setReason} />
            {reason === 'no_ahora' && (
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-500">¿Cuándo recontactar? (opcional)</label>
                <input
                  type="date"
                  value={recontactDate}
                  onChange={(e) => setRecontactDate(e.target.value)}
                  className="w-full rounded-md border border-brand-line px-3 py-2 text-sm"
                />
              </div>
            )}
            <div className="flex items-center gap-3">
              <button onClick={saveReason} disabled={!reason} className="rounded-md bg-brand-orange px-4 py-2 text-sm font-semibold text-brand-carbon disabled:opacity-40">
                Guardar
              </button>
              <button onClick={() => setAskReason(null)} className="text-sm text-slate-500 hover:underline">
                Ahora no
              </button>
            </div>
          </div>
        </div>
      )}

      {selected && <LeadDrawer lead={selected} onClose={() => setSelected(null)} />}
    </div>
  )
}
