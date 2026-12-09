import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import type { LeadNote } from '../types/database'

const SOURCE_LABEL: Record<string, string> = { crm: 'CRM', chatgpt: 'Chat (IA)' }

// Historial de notas de un lead: lo que se habló o se hizo. También las escribe el
// conector (ChatGPT/Claude) cuando se actualiza el CRM conversando.
export default function LeadNotes({ leadId, workspaceId }: { leadId: string; workspaceId: string }) {
  const queryClient = useQueryClient()
  const [text, setText] = useState('')

  const { data: notes, isLoading } = useQuery({
    queryKey: ['lead-notes', leadId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('lead_notes')
        .select('*')
        .eq('lead_id', leadId)
        .order('created_at', { ascending: false })
      if (error) throw error
      return data as LeadNote[]
    },
  })

  const add = useMutation({
    mutationFn: async (body: string) => {
      const { error } = await supabase.from('lead_notes').insert({ lead_id: leadId, workspace_id: workspaceId, body, source: 'crm' })
      if (error) throw error
    },
    onSuccess: () => {
      setText('')
      queryClient.invalidateQueries({ queryKey: ['lead-notes', leadId] })
    },
  })

  return (
    <div className="space-y-2 pt-2 border-t border-slate-100">
      <label className="block text-xs font-medium text-slate-500">Notas</label>
      <div className="flex gap-2">
        <textarea
          rows={2}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Qué se habló, qué sigue…"
          className="flex-1 rounded-md border border-brand-line px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-orange/40"
        />
        <button
          type="button"
          disabled={!text.trim() || add.isPending}
          onClick={() => add.mutate(text.trim())}
          className="self-end rounded-md bg-brand-orange px-3 py-2 text-sm font-semibold text-brand-carbon hover:bg-brand-orange-dark disabled:opacity-40"
        >
          {add.isPending ? '…' : 'Agregar'}
        </button>
      </div>
      {add.isError && <p className="text-xs text-red-600">No se pudo guardar la nota.</p>}
      {isLoading && <p className="text-xs text-slate-400">Cargando…</p>}
      {!isLoading && (notes ?? []).length === 0 && <p className="text-xs text-slate-400">Todavía no hay notas.</p>}
      <ul className="space-y-2">
        {(notes ?? []).map((n) => (
          <li key={n.id} className="rounded-md bg-brand-cream/60 px-3 py-2 text-sm text-slate-700">
            <p className="whitespace-pre-wrap">{n.body}</p>
            <p className="mt-1 text-[11px] text-slate-400">
              {new Date(n.created_at).toLocaleString('es-AR', { dateStyle: 'medium', timeStyle: 'short' })} ·{' '}
              {SOURCE_LABEL[n.source] ?? n.source}
            </p>
          </li>
        ))}
      </ul>
    </div>
  )
}
