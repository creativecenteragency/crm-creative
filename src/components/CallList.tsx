import { useQuery } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { formatDay } from '../lib/dates'
import type { LeadCall } from '../types/database'

// Llamadas registradas desde Granola para un lead o un cliente.
export default function CallList({ column, id }: { column: 'lead_id' | 'client_id'; id: string }) {
  const { data: calls = [], isLoading, error } = useQuery({
    queryKey: ['calls', column, id],
    queryFn: async () => {
      const { data, error } = await supabase.from('lead_calls').select('*').eq(column, id).order('meeting_at', { ascending: false })
      if (error) throw error
      return data as LeadCall[]
    },
  })

  if (isLoading) return <p className="text-sm text-slate-500">Cargando…</p>
  if (error) return <p className="text-sm text-red-600">No se pudieron cargar las llamadas.</p>
  if (calls.length === 0) return <p className="text-sm text-slate-400">Todavía no hay llamadas. Se cargan solas desde Granola.</p>

  return (
    <ul className="space-y-2">
      {calls.map((call) => (
        <li key={call.id} className="rounded-lg border border-brand-line bg-white">
          <details>
            <summary className="cursor-pointer px-4 py-3">
              <span className="text-sm font-semibold text-brand-carbon">{call.title}</span>
              <span className="ml-2 text-xs text-slate-500">{formatDay(new Date(call.meeting_at).toLocaleDateString('en-CA'))}</span>
            </summary>
            <div className="space-y-3 border-t border-brand-line px-4 py-3">
              {call.participants.length > 0 && <p className="text-xs text-slate-500">{call.participants.join(', ')}</p>}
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
                <div>
                  <p className="text-xs font-semibold text-slate-500">Notas completas</p>
                  <div className="whitespace-pre-wrap text-sm text-brand-carbon">{call.notes}</div>
                </div>
              )}
              {call.note_url && (
                <a href={call.note_url} target="_blank" rel="noreferrer" className="inline-block text-xs text-brand-orange-dark hover:underline">
                  Ver nota en Granola
                </a>
              )}
            </div>
          </details>
        </li>
      ))}
    </ul>
  )
}
