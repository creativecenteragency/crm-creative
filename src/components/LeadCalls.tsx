import { useQuery } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { formatDay } from '../lib/dates'
import type { LeadCall } from '../types/database'

// Llamadas registradas desde Granola para este lead.
export default function LeadCalls({ leadId }: { leadId: string }) {
  const { data: calls = [], isLoading, error } = useQuery({
    queryKey: ['lead-calls', leadId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('lead_calls')
        .select('*')
        .eq('lead_id', leadId)
        .order('meeting_at', { ascending: false })
      if (error) throw error
      return data as LeadCall[]
    },
  })

  if (isLoading) return <p className="text-sm text-slate-500">Cargando…</p>
  if (error) return <p className="text-sm text-red-600">No se pudieron cargar las llamadas.</p>
  if (calls.length === 0)
    return (
      <p className="rounded-xl border border-brand-line bg-white p-5 text-sm text-slate-500">
        Todavía no hay llamadas. Se cargan solas desde Granola cuando el título de la reunión incluye “Lead”.
      </p>
    )

  return (
    <ul className="space-y-4">
      {calls.map((call) => (
        <li key={call.id} className="space-y-3 rounded-xl border border-brand-line bg-white p-5 shadow-sm">
          <div>
            <h3 className="font-display text-sm font-semibold text-brand-carbon">{call.title}</h3>
            <p className="text-xs text-slate-500">
              {formatDay(new Date(call.meeting_at).toLocaleDateString('en-CA'))}
              {call.participants.length > 0 && ` · ${call.participants.join(', ')}`}
            </p>
          </div>
          {call.summary && <p className="whitespace-pre-wrap text-sm text-brand-carbon">{call.summary}</p>}
          {call.tasks.length > 0 && (
            <div>
              <p className="text-xs font-semibold text-slate-500">Pendientes</p>
              <ul className="list-disc pl-5 text-sm text-brand-carbon">
                {call.tasks.map((task, i) => (
                  <li key={i}>{task}</li>
                ))}
              </ul>
            </div>
          )}
          {call.notes && (
            <details className="rounded-lg border border-brand-line bg-brand-cream/40 p-3">
              <summary className="cursor-pointer text-xs font-semibold text-brand-carbon">Notas completas</summary>
              <div className="mt-2 whitespace-pre-wrap text-sm text-brand-carbon">{call.notes}</div>
            </details>
          )}
          {call.note_url && (
            <a href={call.note_url} target="_blank" rel="noreferrer" className="inline-block text-xs text-brand-orange-dark hover:underline">
              Ver nota en Granola
            </a>
          )}
        </li>
      ))}
    </ul>
  )
}
