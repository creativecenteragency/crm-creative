import { useEffect, useState } from 'react'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useAudience, useMarketingTags } from '../../hooks/useMarketing'
import { useResources } from '../../hooks/useResources'
import { ensureHtml } from '../../lib/emailTemplate'
import { VARIABLES } from '../../lib/variables'
import { functionError } from '../../lib/functionError'
import { useSenders } from '../../hooks/useSenders'
import { useAuth } from '../../context/AuthContext'
import type { AudienceFilter, Campaign } from '../../types/database'
import AudiencePicker from './AudiencePicker'

const inputCls = 'w-full rounded-md border border-brand-line bg-white px-3 py-2 text-sm'

export default function CampaignEditor({
  workspaceId,
  campaign,
  initialFilter,
  onClose,
}: {
  workspaceId: string
  campaign?: Campaign
  initialFilter?: AudienceFilter
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const { data: tags = [] } = useMarketingTags(workspaceId)
  const { data: resources = [] } = useResources(workspaceId)
  const { data: senders = [] } = useSenders(workspaceId)
  const { session } = useAuth()
  const user = session?.user
  const [senderId, setSenderId] = useState(campaign?.sender_id ?? user?.id ?? '')
  const [id, setId] = useState(campaign?.id)
  const [name, setName] = useState(campaign?.name ?? '')
  const [resourceId, setResourceId] = useState(campaign?.resource_id ?? '')
  const [subject, setSubject] = useState(campaign?.subject ?? '')
  const [body, setBody] = useState(campaign?.body_html ?? '')
  const [postBody, setPostBody] = useState(campaign?.post_html ?? '')
  const [insertInPost, setInsertInPost] = useState(false) // campo donde se insertan las variables
  const postHtml = postBody.trim() ? ensureHtml(postBody) : null
  const [buttonLabel, setButtonLabel] = useState(campaign?.button_label ?? '')
  const [filter, setFilter] = useState<AudienceFilter>(campaign?.filter ?? initialFilter ?? {})
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const { data: people = [] } = useAudience(workspaceId, { ...filter, resource_id: resourceId || undefined })
  const resource = resources.find((r) => r.id === resourceId)

  // La vista previa la arma la misma función que envía.
  const [previewId, setPreviewId] = useState('')
  const contact = people.find((p) => (p.client_id ?? p.lead_id) === previewId) ?? people[0]
  const contactId = contact ? (contact.client_id ?? contact.lead_id) : null
  const overrides = campaign?.overrides ?? {}
  const ownTexts = Object.keys(overrides).length
  const draft = JSON.stringify({ subject, body_html: ensureHtml(body), post_html: postHtml, button_label: buttonLabel.trim() || null, overrides, resource_id: resourceId || null, sender_id: senderId || null, filter })
  const [settled, setSettled] = useState(draft)
  useEffect(() => {
    const t = setTimeout(() => setSettled(draft), 700)
    return () => clearTimeout(t)
  }, [draft])
  const { data: preview, isError: previewFailed } = useQuery({
    queryKey: ['campaign-preview', workspaceId, contactId, settled],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke('send-lead-email', {
        body: { workspace_id: workspaceId, preview: true, recipient_id: contactId, draft: JSON.parse(settled) },
      })
      if (error) throw error
      return data as { subject: string; html: string; missing: string[]; group_missing: Record<string, number> }
    },
  })
  const incomplete = Object.entries(preview?.group_missing ?? {})

  function pickResource(value: string) {
    setResourceId(value)
    const r = resources.find((x) => x.id === value)
    if (!r) return
    if (!subject) setSubject(r.email_subject || r.title)
    if (!body) setBody(r.email_body || `Hola {nombre}, te comparto ${r.title}.`)
    if (!name) setName(r.title)
  }

  async function save(): Promise<string | null> {
    if (!name.trim() || !subject.trim() || !body.trim()) {
      setMessage({ ok: false, text: 'Completá nombre, asunto y mensaje.' })
      return null
    }
    const values = {
      workspace_id: workspaceId,
      name: name.trim(),
      resource_id: resourceId || null,
      subject: subject.trim(),
      body_html: ensureHtml(body),
      post_html: postHtml,
      button_label: buttonLabel.trim() || null,
      filter,
      sender_id: senderId || null,
    }
    const { data, error } = id
      ? await supabase.from('campaigns').update(values).eq('id', id).select('id').single()
      : await supabase.from('campaigns').insert(values).select('id').single()
    if (error) {
      setMessage({ ok: false, text: error.message })
      return null
    }
    setId(data.id)
    queryClient.invalidateQueries({ queryKey: ['campaigns', workspaceId] })
    return data.id
  }

  async function run(action: 'save' | 'test' | 'send') {
    setBusy(true)
    setMessage(null)
    try {
      const campaignId = await save()
      if (!campaignId) return
      if (action === 'save') return setMessage({ ok: true, text: 'Borrador guardado.' })
      if (action === 'test') {
        const { data, error } = await supabase.functions.invoke('send-lead-email', {
          body: { workspace_id: workspaceId, campaign_id: campaignId, test: true, recipient_id: contactId },
        })
        if (error) throw error
        return setMessage({ ok: true, text: `Prueba enviada a ${data.test_to}.` })
      }
      if (!window.confirm(`¿Enviar este email a ${people.length} contactos? No se puede deshacer.`)) return
      await sendCampaign(workspaceId, campaignId, (text) => setMessage({ ok: true, text }))
      queryClient.invalidateQueries()
      onClose()
    } catch (e) {
      setMessage({ ok: false, text: await functionError(e) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <button onClick={onClose} className="text-xs text-brand-gray hover:underline">
        ← Volver a campañas
      </button>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-3">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nombre de la campaña (interno)" className={inputCls} />
          <select value={resourceId} onChange={(e) => pickResource(e.target.value)} className={inputCls}>
            <option value="">Sin recurso adjunto</option>
            {resources.map((r) => (
              <option key={r.id} value={r.id}>
                {r.title}
              </option>
            ))}
          </select>
          <select value={senderId} onChange={(e) => setSenderId(e.target.value)} className={inputCls} aria-label="Remitente">
            {!senders.some((s) => s.user_id === senderId) && <option value={senderId}>Firma del workspace</option>}
            {senders.map((s) => (
              <option key={s.user_id} value={s.user_id}>
                Firma: {s.full_name}
              </option>
            ))}
          </select>
          <input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Asunto" className={inputCls} />
          <textarea value={body} onFocus={() => setInsertInPost(false)} onChange={(e) => setBody(e.target.value)} rows={9} placeholder="Mensaje. Ej: Hola {nombre|de nuevo}, vimos que {empresa|tu negocio}…" className={inputCls} />
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-brand-gray">Insertar:</span>
            {VARIABLES.map(([name, label]) => (
              <button key={name} type="button" onClick={() => (insertInPost ? setPostBody : setBody)((b) => `${b}{${name}|}`)} className="rounded-full border border-brand-line bg-white px-2 py-0.5 hover:bg-brand-cream">
                {label}
              </button>
            ))}
            <span className="w-full text-brand-gray">Después de la barra | va el texto a usar si falta el dato.</span>
          </div>
          {resource && (
            <label className="block space-y-1 text-xs font-medium text-brand-gray">
              Texto del botón
              <input value={buttonLabel} onChange={(e) => setButtonLabel(e.target.value)} maxLength={60} placeholder={`Ver ${resource.title}`} className={inputCls} />
            </label>
          )}
          <label className="block space-y-1 text-xs font-medium text-brand-gray">
            {resourceId ? 'Mensaje después del botón (opcional)' : 'Segundo bloque, después del mensaje (opcional)'}
            <textarea value={postBody} onFocus={() => setInsertInPost(true)} onChange={(e) => setPostBody(e.target.value)} rows={5} placeholder="Va antes de la firma." className={inputCls} />
          </label>
          <AudiencePicker value={filter} onChange={setFilter} tags={tags} />
          <p className="text-sm font-semibold text-brand-carbon">
            {people.length} destinatarios
            {resource && <span className="font-normal text-brand-gray"> (sin contar quienes ya recibieron este recurso)</span>}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => run('save')} disabled={busy} className="rounded-md border border-brand-line bg-white px-3 py-2 text-sm">
              Guardar borrador
            </button>
            <button onClick={() => run('test')} disabled={busy} className="rounded-md border border-brand-line bg-white px-3 py-2 text-sm">
              Enviarme una prueba
            </button>
            <button
              onClick={() => run('send')}
              disabled={busy || people.length === 0}
              className="rounded-md bg-brand-orange px-4 py-2 text-sm font-semibold text-brand-carbon disabled:opacity-40"
            >
              Enviar a {people.length}
            </button>
          </div>
          {ownTexts > 0 && <p className="text-xs text-brand-gray">{ownTexts} destinatarios tienen texto propio (cargado desde ChatGPT). Lo que edites acá vale para el resto.</p>}
          {incomplete.length > 0 && (
            <p className="text-sm text-amber-700">
              Sin dato y sin texto alternativo: {incomplete.map(([n, count]) => `{${n}} en ${count} contactos`).join(', ')}. Así no se puede enviar.
            </p>
          )}
          {message && <p className={`text-sm ${message.ok ? 'text-green-700' : 'text-red-600'}`}>{message.text}</p>}
        </div>
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-xs text-brand-gray">
            Ver como
            <select value={contactId ?? ''} onChange={(e) => setPreviewId(e.target.value)} className={inputCls}>
              {people.map((p) => (
                <option key={p.client_id ?? p.lead_id} value={(p.client_id ?? p.lead_id)!}>
                  {p.name || p.email}
                </option>
              ))}
            </select>
          </label>
          {preview && <p className="text-sm"><span className="text-brand-gray">Asunto:</span> {preview.subject}</p>}
          {previewFailed && <p className="text-sm text-red-600">No se pudo armar la vista previa.</p>}
          <iframe title="Vista previa" sandbox="" srcDoc={preview?.html ?? ''} className="h-[640px] w-full rounded-xl border border-brand-line bg-white" />
          <p className="text-xs text-brand-gray">La prueba a tu email usa los datos de este contacto.</p>
        </div>
      </div>
    </div>
  )
}

// Envía en tandas hasta terminar o hasta que Resend corte por límite.
export async function sendCampaign(workspaceId: string, campaignId: string, onProgress: (text: string) => void) {
  let total = 0
  for (;;) {
    const { data, error } = await supabase.functions.invoke('send-lead-email', { body: { workspace_id: workspaceId, campaign_id: campaignId } })
    if (error) throw error
    total += data.sent
    onProgress(`Enviados ${total}, quedan ${data.remaining}…`)
    if (data.stopped) {
      window.alert(`Se alcanzó el límite de envíos. Salieron ${total} y quedan ${data.remaining}: seguí más tarde desde la campaña.`)
      return
    }
    if (!data.remaining || data.sent + data.failed === 0) return
  }
}
