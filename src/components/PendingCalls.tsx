import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { useLeads } from '../hooks/useLeads'
import { useClients } from '../hooks/useClients'
import { formatDay } from '../lib/dates'
import type { Lead, LeadCall } from '../types/database'

function leadLabel(l: Lead): string {
  const name = `${l.first_name ?? ''} ${l.last_name ?? ''}`.trim() || l.email || '(sin nombre)'
  return l.profile?.company ? `${name} · ${l.profile.company}` : name
}

// Llamadas con leads o clientes (de Granola) que no se pudieron vincular solas. Solo aparece si hay alguna.
export default function PendingCalls({ workspaceId }: { workspaceId: string }) {
  const queryClient = useQueryClient()
  const { data: leads = [] } = useLeads(workspaceId)
  const { data: clients = [] } = useClients(workspaceId)
  const [choice, setChoice] = useState<Record<string, string>>({})

  const { data: calls = [] } = useQuery({
    queryKey: ['pending-calls', workspaceId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('lead_calls')
        .select('*')
        .eq('workspace_id', workspaceId)
        .eq('status', 'pendiente')
        .order('meeting_at', { ascending: false })
      if (error) throw error
      return data as LeadCall[]
    },
  })

  const resolve = useMutation({
    mutationFn: async ({ call, action }: { call: LeadCall; action: 'assign' | 'create' | 'discard' }) => {
      if (action === 'discard') {
        const { error } = await supabase.from('lead_calls').update({ status: 'descartada' }).eq('id', call.id)
        if (error) throw error
        return
      }
      if (call.kind === 'cliente') {
        const { error } = await supabase.from('lead_calls').update({ client_id: choice[call.id], status: 'asignada' }).eq('id', call.id)
        if (error) throw error
        return
      }
      let leadId = choice[call.id]
      if (action === 'create') {
        const { data, error } = await supabase
          .from('leads')
          .insert({
            workspace_id: workspaceId,
            first_name: call.lead_name ?? call.title,
            email: call.attendee_emails[0] ?? null,
            status: 'reunion',
            origin_label: 'Llamada (Granola)',
            source_channel: 'Llamada',
          })
          .select('id')
          .single()
        if (error) throw error
        leadId = data.id
      }
      const { error } = await supabase.rpc('assign_lead_call', { p_call: call.id, p_lead: leadId })
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pending-calls', workspaceId] })
      queryClient.invalidateQueries({ queryKey: ['leads', workspaceId] })
    },
  })

  if (calls.length === 0) return null

  return (
    <section className="rounded-xl border-2 border-amber-300 bg-amber-50 shadow-sm">
      <div className="border-b border-amber-200 px-4 py-3">
        <h2 className="font-display text-sm font-semibold text-brand-carbon">Llamadas sin asignar ({calls.length})</h2>
        <p className="text-xs text-amber-800">No coincidieron con un único lead o cliente. Elegí a cuál corresponden.</p>
      </div>
      <ul className="divide-y divide-amber-200">
        {calls.map((call) => (
          <li key={call.id} className="space-y-2 px-4 py-3">
            <div>
              <p className="text-sm font-medium text-brand-carbon">{call.title}</p>
              <p className="text-xs text-slate-600">
                {formatDay(new Date(call.meeting_at).toLocaleDateString('en-CA'))}
                {call.participants.length > 0 && ` · ${call.participants.join(', ')}`}
                {call.note_url && (
                  <>
                    {' · '}
                    <a href={call.note_url} target="_blank" rel="noreferrer" className="text-brand-orange-dark hover:underline">
                      Ver nota
                    </a>
                  </>
                )}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={choice[call.id] ?? ''}
                onChange={(e) => setChoice((c) => ({ ...c, [call.id]: e.target.value }))}
                className="min-w-0 max-w-full flex-1 rounded-md border border-brand-line bg-white px-2 py-1.5 text-xs"
              >
                <option value="">{call.kind === 'cliente' ? 'Elegí el cliente…' : 'Elegí el lead…'}</option>
                {call.kind === 'cliente'
                  ? clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))
                  : leads
                      .filter((l) => !l.is_spam)
                      .map((l) => (
                        <option key={l.id} value={l.id}>
                          {leadLabel(l)}
                        </option>
                      ))}
              </select>
              <button
                type="button"
                disabled={!choice[call.id] || resolve.isPending}
                onClick={() => resolve.mutate({ call, action: 'assign' })}
                className="rounded-md bg-brand-orange px-3 py-1.5 text-xs font-semibold text-brand-carbon disabled:opacity-40"
              >
                Asignar
              </button>
              {call.kind !== 'cliente' && (
                <button
                  type="button"
                  disabled={resolve.isPending}
                  onClick={() => resolve.mutate({ call, action: 'create' })}
                  className="rounded-md border border-brand-line bg-white px-3 py-1.5 text-xs"
                >
                  Crear lead nuevo
                </button>
              )}
              <button
                type="button"
                disabled={resolve.isPending}
                onClick={() => window.confirm('¿Descartar esta llamada?') && resolve.mutate({ call, action: 'discard' })}
                className="text-xs text-slate-500 hover:underline"
              >
                Descartar
              </button>
            </div>
          </li>
        ))}
      </ul>
      {resolve.isError && <p className="px-4 pb-3 text-xs text-red-600">No se pudo guardar: {(resolve.error as Error).message}</p>}
    </section>
  )
}
