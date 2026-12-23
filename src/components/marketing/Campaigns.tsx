import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useCampaigns, useRecipients } from '../../hooks/useMarketing'
import type { AudienceFilter, Campaign, CampaignRecipientStatus } from '../../types/database'
import CampaignEditor, { sendCampaign } from './CampaignEditor'
import IndividualSends from './IndividualSends'

const STATUS = { borrador: 'Borrador', enviando: 'Envío incompleto', enviada: 'Enviada' }

export default function Campaigns({
  workspaceId,
  draftFilter,
  onDraftClosed,
}: {
  workspaceId: string
  draftFilter: AudienceFilter | null
  onDraftClosed: () => void
}) {
  const queryClient = useQueryClient()
  const { data: campaigns = [], isLoading, error } = useCampaigns(workspaceId)
  const { data: recipients = [] } = useRecipients(workspaceId)
  const [editing, setEditing] = useState<Campaign | 'new' | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)

  if (editing || draftFilter)
    return (
      <CampaignEditor
        workspaceId={workspaceId}
        campaign={editing && editing !== 'new' ? editing : undefined}
        initialFilter={draftFilter ?? undefined}
        onClose={() => {
          setEditing(null)
          onDraftClosed()
        }}
      />
    )

  async function remove(c: Campaign) {
    if (!window.confirm(`¿Eliminar el borrador "${c.name}"?`)) return
    await supabase.from('campaigns').delete().eq('id', c.id)
    queryClient.invalidateQueries({ queryKey: ['campaigns', workspaceId] })
  }

  async function resume(c: Campaign) {
    if (!window.confirm(`¿Seguir enviando "${c.name}"?`)) return
    try {
      await sendCampaign(workspaceId, c.id, () => {})
    } catch {
      window.alert('No se pudo seguir el envío.')
    }
    queryClient.invalidateQueries()
  }

  async function replied(r: CampaignRecipientStatus) {
    const { error } = await supabase.rpc('mark_campaign_reply', { p_recipient: r.id })
    if (error) return window.alert(error.message)
    queryClient.invalidateQueries({ queryKey: ['campaign-recipients', workspaceId] })
  }

  return (
    <div className="space-y-3">
      <button onClick={() => setEditing('new')} className="rounded-md bg-brand-orange px-4 py-2 text-sm font-semibold text-brand-carbon">
        + Nueva campaña
      </button>
      {isLoading && <p className="text-sm text-slate-500">Cargando…</p>}
      {error && <p className="text-sm text-red-600">No se pudieron cargar las campañas.</p>}
      {!isLoading && campaigns.length === 0 && <p className="text-sm text-slate-400">Todavía no hay campañas.</p>}
      {campaigns.map((c) => {
        const rows = recipients.filter((r) => r.campaign_id === c.id)
        const sent = rows.filter((r) => r.status === 'enviado')
        const stats: [string, number][] = [
          ['Enviados', sent.length],
          ['Abrieron el link', sent.filter((r) => r.opened).length],
          ['Respondieron', sent.filter((r) => r.replied).length],
          ['Reunión o propuesta', sent.filter((r) => r.advanced).length],
          ['Bajas', sent.filter((r) => r.unsubscribed).length],
        ]
        return (
          <div key={c.id} className="rounded-xl border border-brand-line bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-base font-semibold text-brand-carbon">{c.name}</h2>
              <span className="rounded-full bg-brand-cream px-2 py-0.5 text-[11px]">{STATUS[c.status]}</span>
              {c.source === 'chatgpt' && <span className="text-[11px] text-brand-gray">creada desde ChatGPT</span>}
              <span className="ml-auto flex gap-3 text-xs">
                {c.status === 'borrador' && (
                  <>
                    <button onClick={() => setEditing(c)} className="text-brand-orange-dark hover:underline">
                      Revisar y enviar
                    </button>
                    <button onClick={() => remove(c)} className="text-red-500 hover:underline">
                      Eliminar
                    </button>
                  </>
                )}
                {c.status === 'enviando' && (
                  <button onClick={() => resume(c)} className="text-brand-orange-dark hover:underline">
                    Seguir enviando
                  </button>
                )}
                {rows.length > 0 && (
                  <button onClick={() => setOpenId(openId === c.id ? null : c.id)} className="text-slate-600 hover:underline">
                    {openId === c.id ? 'Ocultar' : 'Ver destinatarios'}
                  </button>
                )}
              </span>
            </div>
            <p className="text-xs text-slate-500">{c.subject}</p>
            {c.status !== 'borrador' && (
              <div className="mt-2 flex flex-wrap gap-5">
                {stats.map(([label, n]) => (
                  <div key={label}>
                    <p className="font-display text-lg font-semibold text-brand-carbon">{n}</p>
                    <p className="text-[11px] text-brand-gray">{label}</p>
                  </div>
                ))}
              </div>
            )}
            {openId === c.id && (
              <ul className="mt-3 divide-y divide-brand-line text-sm">
                {rows.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center gap-2 py-1.5">
                    <span className="font-medium text-brand-carbon">{r.name || r.email}</span>
                    <span className="text-xs text-slate-400">
                      {r.status}
                      {r.opened && ' · abrió'}
                      {r.unsubscribed && ' · se dio de baja'}
                    </span>
                    {r.replied ? (
                      <span className="ml-auto text-xs text-green-700">Respondió</span>
                    ) : (
                      r.status === 'enviado' && (
                        <button onClick={() => replied(r)} className="ml-auto text-xs text-slate-600 hover:underline">
                          Marcar que respondió
                        </button>
                      )
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )
      })}
      <IndividualSends workspaceId={workspaceId} />
    </div>
  )
}
