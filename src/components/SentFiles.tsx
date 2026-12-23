import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { formatDay, localDate } from '../lib/dates'
import type { SentFile, SentFileKind } from '../types/database'
import SendResource from './SendResource'

const KINDS: Record<SentFileKind, string> = {
  propuesta: 'Propuesta',
  presupuesto: 'Presupuesto',
  presentacion: 'Presentación',
  archivo: 'Archivo',
}

const inputCls = 'rounded-md border border-brand-line bg-white px-2 py-1.5 text-sm'

// Propuestas y archivos que se le enviaron a un lead o a un cliente (nombre y link).
export default function SentFiles({ workspaceId, leadId, clientId }: { workspaceId: string; leadId?: string; clientId?: string }) {
  const queryClient = useQueryClient()
  const column = leadId ? 'lead_id' : 'client_id'
  const id = (leadId ?? clientId)!
  const key = ['sent-files', column, id]
  const [title, setTitle] = useState('')
  const [kind, setKind] = useState<SentFileKind>('propuesta')
  const [url, setUrl] = useState('')
  const [sentOn, setSentOn] = useState(() => localDate())

  const { data: files = [] } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const { data, error } = await supabase.from('sent_files').select('*').eq(column, id).order('sent_on', { ascending: false })
      if (error) throw error
      return data as SentFile[]
    },
  })

  const add = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from('sent_files').insert({
        workspace_id: workspaceId,
        lead_id: leadId ?? null,
        client_id: clientId ?? null,
        title: title.trim(),
        kind,
        url: url.trim() || null,
        sent_on: sentOn,
      })
      if (error) throw error
    },
    onSuccess: () => {
      setTitle('')
      setUrl('')
      queryClient.invalidateQueries({ queryKey: key })
      if (leadId) queryClient.invalidateQueries({ queryKey: ['lead-interactions'] })
    },
  })

  const { data: sends = [] } = useQuery({
    queryKey: ['resource-sends', leadId],
    enabled: Boolean(leadId),
    queryFn: async () => {
      const { data, error } = await supabase.from('resource_sends').select('*').eq('lead_id', leadId!)
      if (error) throw error
      return data
    },
  })

  function opened(f: SentFile): string | null {
    const send = sends.find((s) => s.token === f.resource_send_id)
    if (!send) return null
    return send.first_opened_at ? `Abierto el ${formatDay(new Date(send.first_opened_at).toLocaleDateString('en-CA'))}` : 'Sin abrir'
  }

  return (
    <div className="space-y-3">
      {leadId && (
        <SendResource
          workspaceId={workspaceId}
          leadId={leadId}
          onSent={() => {
            queryClient.invalidateQueries({ queryKey: key })
            queryClient.invalidateQueries({ queryKey: ['resource-sends', leadId] })
            queryClient.invalidateQueries({ queryKey: ['lead-interactions'] })
          }}
        />
      )}
      {files.length === 0 ? (
        <p className="text-sm text-slate-400">Todavía no hay propuestas ni archivos registrados.</p>
      ) : (
        <ul className="space-y-1.5">
          {files.map((f) => (
            <li key={f.id} className="rounded-md border border-brand-line bg-white px-3 py-2 text-sm">
              <p className="font-medium text-brand-carbon">
                {f.url && /^https?:\/\//i.test(f.url) ? (
                  <a href={f.url} target="_blank" rel="noreferrer" className="text-brand-orange-dark hover:underline">
                    {f.title}
                  </a>
                ) : (
                  f.title
                )}
              </p>
              <p className="text-xs text-slate-500">
                {KINDS[f.kind]} · {formatDay(f.sent_on)}
                {f.note && ` · ${f.note}`}
                {opened(f) && ` · ${opened(f)}`}
              </p>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Qué enviaste" className={`${inputCls} min-w-40 flex-1`} />
        <select value={kind} onChange={(e) => setKind(e.target.value as SentFileKind)} className={inputCls}>
          {(Object.keys(KINDS) as SentFileKind[]).map((k) => (
            <option key={k} value={k}>
              {KINDS[k]}
            </option>
          ))}
        </select>
        <input type="date" value={sentOn} onChange={(e) => setSentOn(e.target.value)} className={inputCls} />
        <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Link (Drive, etc.)" className={`${inputCls} min-w-40 flex-1`} />
        <button
          type="button"
          disabled={!title.trim() || add.isPending}
          onClick={() => add.mutate()}
          className="rounded-md bg-brand-orange px-3 py-1.5 text-xs font-semibold text-brand-carbon disabled:opacity-40"
        >
          Registrar envío
        </button>
      </div>
      {add.isError && <p className="text-xs text-red-600">No se pudo guardar: {(add.error as Error).message}</p>}
    </div>
  )
}
