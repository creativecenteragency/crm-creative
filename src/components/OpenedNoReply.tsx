import { useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import type { Lead, LeadInteraction } from '../types/database'
import WhatsAppButton from './WhatsAppButton'

const DAY = 86_400_000
const WAIT_DAYS = 2 // margen para que respondan solos
const MAX_DAYS = 30 // después deja de ser una señal útil

type Row = { lead_id: string; first_opened_at: string; leads: Lead | null; resources: { title: string } | null }

async function fetchOpenedNoReply(workspaceId: string): Promise<Row[]> {
  const { data, error } = await supabase
    .from('resource_sends')
    .select('lead_id, first_opened_at, leads(*), resources(title)')
    .eq('workspace_id', workspaceId)
    .gte('first_opened_at', new Date(Date.now() - MAX_DAYS * DAY).toISOString())
    .lte('first_opened_at', new Date(Date.now() - WAIT_DAYS * DAY).toISOString())
    .order('first_opened_at', { ascending: false })
  if (error) throw error

  // Una fila por lead (la apertura más reciente), sin los que no hay que contactar.
  const rows = new Map<string, Row>()
  for (const r of data as unknown as Row[]) {
    const l = r.leads
    if (!l || rows.has(r.lead_id) || l.is_spam || l.status === 'ganado' || l.unsubscribed_at) continue
    if (l.lost_reason === 'no_califica' || l.lost_reason === 'cerro_no_contactar') continue
    rows.set(r.lead_id, r)
  }
  if (!rows.size) return []

  // Si después de abrir ya hubo contacto o respuesta, sale de la lista.
  const { data: history, error: historyError } = await supabase
    .from('lead_interactions')
    .select('lead_id, kind, source, created_at')
    .in('lead_id', [...rows.keys()])
  if (historyError) throw historyError
  for (const i of history as Pick<LeadInteraction, 'lead_id' | 'kind' | 'source' | 'created_at'>[]) {
    const row = rows.get(i.lead_id)
    const automatic = i.kind === 'ingreso' || (i.kind === 'otro' && i.source === 'marketing')
    if (row && !automatic && new Date(i.created_at) > new Date(row.first_opened_at)) rows.delete(i.lead_id)
  }
  return [...rows.values()]
}

// Panel de la pantalla Hoy: abrieron un recurso hace unos días y todavía no hubo conversación.
export default function OpenedNoReply({ workspaceId, onSelect }: { workspaceId: string; onSelect: (lead: Lead) => void }) {
  const queryClient = useQueryClient()
  const key = ['opened-no-reply', workspaceId]
  const { data: rows = [], isError } = useQuery({ queryKey: key, queryFn: () => fetchOpenedNoReply(workspaceId) })

  async function markContacted(row: Row) {
    const { error } = await supabase.from('lead_interactions').insert({
      lead_id: row.lead_id,
      workspace_id: workspaceId,
      kind: 'contacto',
      summary: `Seguimiento porque abrió: ${row.resources?.title ?? 'un recurso'}`,
    })
    if (error) return window.alert('No se pudo registrar. Volvé a intentar.')
    queryClient.invalidateQueries({ queryKey: key })
  }

  return (
    <section className="rounded-xl border border-brand-line bg-white shadow-sm">
      <div className="border-b border-brand-line px-4 py-3">
        <h2 className="font-display text-sm font-semibold text-brand-carbon">Abrió y no respondió</h2>
      </div>
      {rows.length === 0 ? (
        <p className="px-4 py-8 text-center text-sm text-slate-400">
          {isError ? 'No se pudo cargar esta lista.' : 'Nadie pendiente. Aparecen acá a los dos días de abrir un recurso.'}
        </p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {rows.map((row) => {
            const lead = row.leads!
            const days = Math.floor((Date.now() - new Date(row.first_opened_at).getTime()) / DAY)
            return (
              <li key={row.lead_id} className="flex items-center gap-3 px-4 py-3 hover:bg-brand-cream/50">
                <button type="button" onClick={() => onSelect(lead)} className="min-w-0 flex-1 text-left">
                  <span className="block truncate text-sm font-medium text-brand-carbon">
                    {`${lead.first_name ?? ''} ${lead.last_name ?? ''}`.trim() || lead.email}
                  </span>
                  <span className="block truncate text-xs text-slate-500">
                    {row.resources?.title} · lo abrió hace {days} días
                  </span>
                </button>
                <WhatsAppButton phone={lead.phone} />
                <button
                  type="button"
                  title="Deja registrado el contacto y lo saca de la lista"
                  onClick={() => markContacted(row)}
                  className="whitespace-nowrap rounded-md bg-brand-orange px-2.5 py-1 text-xs font-semibold text-brand-carbon hover:bg-brand-orange-dark"
                >
                  Ya le escribí
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
