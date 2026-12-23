import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { functionError } from '../lib/functionError'
import { RESOURCE_KINDS, useResources } from '../hooks/useResources'

const inputCls = 'w-full rounded-md border border-brand-line bg-white px-2 py-1.5 text-sm'

// Enviar por email un recurso de la biblioteca a un lead.
export default function SendResource({ workspaceId, leadId, onSent }: { workspaceId: string; leadId: string; onSent: () => void }) {
  const { data: resources = [] } = useResources(workspaceId)
  const [resourceId, setResourceId] = useState('')
  const [subject, setSubject] = useState('')
  const [message, setMessage] = useState('')
  const [postHtml, setPostHtml] = useState('')
  const [buttonLabel, setButtonLabel] = useState('')

  function pick(id: string) {
    setResourceId(id)
    const r = resources.find((x) => x.id === id)
    setSubject(r ? r.email_subject || r.title : '')
    setMessage(r ? r.email_body || `Hola {nombre}, te comparto ${r.title}.` : '')
    setPostHtml('')
    setButtonLabel('')
    send.reset()
  }

  const send = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.functions.invoke('send-lead-email', {
        body: { workspace_id: workspaceId, lead_id: leadId, resource_id: resourceId, subject, message, post_html: postHtml, button_label: buttonLabel },
      })
      if (error) throw new Error(await functionError(error))
    },
    onSuccess: () => {
      setResourceId('')
      onSent()
    },
  })

  return (
    <div className="space-y-2 rounded-lg border border-brand-line bg-brand-cream/40 p-3">
      <p className="text-xs font-semibold text-brand-carbon">Enviar un recurso por email</p>
      <select value={resourceId} onChange={(e) => pick(e.target.value)} className={inputCls}>
        <option value="">{resources.length ? 'Elegí el recurso…' : 'Todavía no hay recursos en la biblioteca'}</option>
        {resources.map((r) => (
          <option key={r.id} value={r.id}>
            {r.title} · {RESOURCE_KINDS[r.kind]}
          </option>
        ))}
      </select>
      {resourceId && (
        <>
          <input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Asunto" className={inputCls} />
          <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={5} className={inputCls} />
          <input value={buttonLabel} onChange={(e) => setButtonLabel(e.target.value)} maxLength={60} placeholder={`Texto del botón (por defecto: Ver ${resources.find((r) => r.id === resourceId)?.title ?? ''})`} className={inputCls} />
          <textarea value={postHtml} onChange={(e) => setPostHtml(e.target.value)} rows={3} placeholder="Mensaje después del botón (opcional)" className={inputCls} />
          <p className="text-xs text-slate-500">{'{nombre}'} se reemplaza por el nombre del lead. El botón para ver el recurso se agrega solo.</p>
          <button
            type="button"
            disabled={send.isPending}
            onClick={() => window.confirm('¿Enviar este email al lead?') && send.mutate()}
            className="rounded-md bg-brand-orange px-3 py-1.5 text-xs font-semibold text-brand-carbon disabled:opacity-40"
          >
            {send.isPending ? 'Enviando…' : 'Enviar email'}
          </button>
        </>
      )}
      {send.isSuccess && <p className="text-xs text-green-700">Enviado.</p>}
      {send.isError && <p className="text-xs text-red-600">{send.error.message}</p>}
    </div>
  )
}
