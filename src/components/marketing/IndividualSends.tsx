import { useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'

type Row = {
  token: string
  lead_id: string
  created_at: string
  first_opened_at: string | null
  leads: { first_name: string | null; last_name: string | null; email: string | null } | null
  resources: { title: string } | null
  replied: boolean
}

// Recursos enviados de a uno (desde la ficha del lead o ChatGPT), que no forman parte de una campaña.
async function fetchSends(workspaceId: string): Promise<Row[]> {
  const [sends, campaign, replies] = await Promise.all([
    supabase
      .from('resource_sends')
      .select('token, lead_id, created_at, first_opened_at, leads(first_name, last_name, email), resources(title)')
      .eq('workspace_id', workspaceId)
      .order('created_at', { ascending: false })
      .limit(200),
    supabase.from('campaign_recipients').select('resource_send_id').eq('workspace_id', workspaceId).not('resource_send_id', 'is', null),
    supabase.from('lead_interactions').select('lead_id, created_at').eq('workspace_id', workspaceId).eq('kind', 'respuesta'),
  ])
  const error = sends.error ?? campaign.error ?? replies.error
  if (error) throw error
  const inCampaign = new Set((campaign.data as unknown as { resource_send_id: string }[]).map((r) => r.resource_send_id))
  const answers = replies.data as unknown as { lead_id: string; created_at: string }[]
  return (sends.data as unknown as Row[])
    .filter((s) => !inCampaign.has(s.token))
    .map((s) => ({ ...s, replied: answers.some((a) => a.lead_id === s.lead_id && new Date(a.created_at) > new Date(s.created_at)) }))
}

export default function IndividualSends({ workspaceId }: { workspaceId: string }) {
  const queryClient = useQueryClient()
  const key = ['individual-sends', workspaceId]
  const { data: rows = [], isError } = useQuery({ queryKey: key, queryFn: () => fetchSends(workspaceId) })

  async function markReplied(row: Row) {
    const { error } = await supabase.from('lead_interactions').insert({
      lead_id: row.lead_id,
      workspace_id: workspaceId,
      kind: 'respuesta',
      channel: 'email',
      summary: `Respondió al envío de: ${row.resources?.title ?? 'un recurso'}`,
    })
    if (error) return window.alert('No se pudo registrar. Volvé a intentar.')
    queryClient.invalidateQueries({ queryKey: key })
  }

  if (isError) return <p className="text-sm text-red-600">No se pudieron cargar los envíos individuales.</p>
  if (!rows.length) return null

  const stats: [string, number][] = [
    ['Enviados', rows.length],
    ['Abrieron el link', rows.filter((r) => r.first_opened_at).length],
    ['Respondieron', rows.filter((r) => r.replied).length],
  ]

  return (
    <div className="rounded-xl border border-brand-line bg-white p-4 shadow-sm">
      <h2 className="font-display text-base font-semibold text-brand-carbon">Envíos individuales</h2>
      <div className="mt-2 flex flex-wrap gap-5">
        {stats.map(([label, n]) => (
          <div key={label}>
            <p className="font-display text-lg font-semibold text-brand-carbon">{n}</p>
            <p className="text-[11px] text-brand-gray">{label}</p>
          </div>
        ))}
      </div>
      <ul className="mt-3 divide-y divide-brand-line text-sm">
        {rows.map((r) => (
          <li key={r.token} className="flex flex-wrap items-center gap-2 py-1.5">
            <span className="font-medium text-brand-carbon">
              {`${r.leads?.first_name ?? ''} ${r.leads?.last_name ?? ''}`.trim() || r.leads?.email}
            </span>
            <span className="text-xs text-slate-400">
              {new Date(r.created_at).toLocaleDateString('es-AR', { day: '2-digit', month: 'short' })} · {r.resources?.title} ·{' '}
              {r.first_opened_at ? 'tocó el botón' : 'sin abrir'}
            </span>
            {r.replied ? (
              <span className="ml-auto text-xs text-green-700">Respondió</span>
            ) : (
              <button onClick={() => markReplied(r)} className="ml-auto text-xs text-slate-600 hover:underline">
                Marcar que respondió
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
