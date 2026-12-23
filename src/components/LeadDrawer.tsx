import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { Lead, LeadRating, LeadStatus } from '../types/database'
import LostReasonField from './LostReasonField'
import LeadTags from './marketing/LeadTags'
import { RATING_LABELS, STATUS_LABELS, useDeleteLead, useUpdateLead } from '../hooks/useLeads'
import { useAuth } from '../context/AuthContext'
import { useEmailTemplates } from '../hooks/useEmailTemplates'
import { useLeadEmails } from '../hooks/useLeadEmails'
import { useWorkspaceBranding } from '../hooks/useWorkspaceBranding'
import { useMyWorkspaceRole, useWorkspace } from '../hooks/useAdmin'
import { useSenders } from '../hooks/useSenders'
import { ensureHtml, htmlToPlainText, renderTemplate, wrapBrandedEmail } from '../lib/emailTemplate'
import { supabase } from '../lib/supabase'
import { leadCountsForMetrics } from '../lib/leadValidity'
import LeadNotes from './LeadNotes'
import CallList from './CallList'
import SentFiles from './SentFiles'
import LeadAdvanced from './LeadAdvanced'
import { stagesFor } from '../lib/stages'
import { useKommoSyncState } from '../hooks/useKommoSync'
import WhatsAppButton from './WhatsAppButton'
import { useClients, useSaveClient } from '../hooks/useClients'

function addDays(n: number): string {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return d.toISOString().slice(0, 10)
}

export default function LeadDrawer({
  lead,
  onClose,
}: {
  lead: Lead
  onClose: () => void
}) {
  const updateLead = useUpdateLead(lead.workspace_id)
  const deleteLead = useDeleteLead(lead.workspace_id)
  const queryClient = useQueryClient()
  const { profile, session } = useAuth()
  const { role: myRole } = useMyWorkspaceRole(lead.workspace_id)
  const canDelete = !!profile?.is_master || myRole === 'admin'
  const ratings: LeadRating[] = ['bueno', 'regular', 'malo']

  const { data: senders } = useSenders(lead.workspace_id)
  const [status, setStatus] = useState<LeadStatus>(lead.status)
  const [lost, setLost] = useState(lead.lost_reason ?? null)
  const [rating, setRating] = useState<LeadRating | null>(lead.rating)
  const [isSpam, setIsSpam] = useState(lead.is_spam)
  const [nextContactAt, setNextContactAt] = useState<string | null>(lead.next_contact_at?.slice(0, 10) ?? null)
  const [baseline, setBaseline] = useState({
    status: lead.status,
    lost: lead.lost_reason ?? null,
    rating: lead.rating,
    is_spam: lead.is_spam,
    next_contact_at: lead.next_contact_at?.slice(0, 10) ?? null,
  })
  const [justSaved, setJustSaved] = useState(false)

  const { data: templates } = useEmailTemplates(lead.workspace_id)
  const { data: branding } = useWorkspaceBranding(lead.workspace_id)
  const { data: workspace } = useWorkspace(lead.workspace_id)
  const advanced = workspace?.crm_mode === 'advanced'
  const { data: clientList } = useClients(advanced ? lead.workspace_id : undefined)
  const saveClient = useSaveClient(lead.workspace_id)
  const existingClient = clientList?.find((c) => c.lead_id === lead.id)
  const [tab, setTab] = useState('ficha')
  const { data: kommoState } = useKommoSyncState(lead.workspace_id)
  const countsForMetrics = leadCountsForMetrics(lead, kommoState?.valid_tags)
  const { data: leadEmails, isLoading: emailsLoading } = useLeadEmails(lead.id)
  const [templateSlot, setTemplateSlot] = useState<number | null>(null)
  const [sendState, setSendState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle')
  const [sendError, setSendError] = useState<string | null>(null)
  const [showFollowUpPrompt, setShowFollowUpPrompt] = useState(false)
  const [expandedEmailId, setExpandedEmailId] = useState<string | null>(null)

  // El prop `lead` es una foto fija tomada al abrir el drawer (no se actualiza solo),
  // así que llevamos el estado de edición acá y lo reseteamos si se abre otro lead.
  useEffect(() => {
    setStatus(lead.status)
    setLost(lead.lost_reason ?? null)
    setRating(lead.rating)
    setIsSpam(lead.is_spam)
    setNextContactAt(lead.next_contact_at?.slice(0, 10) ?? null)
    setBaseline({
      status: lead.status,
      lost: lead.lost_reason ?? null,
      rating: lead.rating,
      is_spam: lead.is_spam,
      next_contact_at: lead.next_contact_at?.slice(0, 10) ?? null,
    })
    setJustSaved(false)
    setTemplateSlot(null)
    setSendState('idle')
    setSendError(null)
    setShowFollowUpPrompt(false)
    setExpandedEmailId(null)
    setTab('ficha')
  }, [lead.id])

  const dirty =
    status !== baseline.status ||
    (status === 'perdido' && lost !== baseline.lost) ||
    rating !== baseline.rating ||
    isSpam !== baseline.is_spam ||
    nextContactAt !== baseline.next_contact_at

  async function handleSave() {
    await updateLead.mutateAsync({ id: lead.id, changes: { status, lost_reason: status === 'perdido' ? lost : null, rating, is_spam: isSpam, next_contact_at: nextContactAt } })
    setBaseline({ status, lost, rating, is_spam: isSpam, next_contact_at: nextContactAt })
    setJustSaved(true)
  }

  const selectedTemplate = templates?.find((t) => t.slot === templateSlot)
  const previewSubject = selectedTemplate ? renderTemplate(selectedTemplate.subject, lead) : ''
  const previewBody = selectedTemplate ? renderTemplate(selectedTemplate.body, lead) : ''

  async function handleSendEmail() {
    if (!lead.email || !selectedTemplate) return
    setSendState('sending')
    setSendError(null)
    const html = wrapBrandedEmail(ensureHtml(previewBody), branding, workspace?.name ?? '', senders?.find((s) => s.user_id === session?.user.id))
    const { data, error } = await supabase.functions.invoke<{ sent: number }>('send-lead-email', {
      body: {
        workspace_id: lead.workspace_id,
        emails: [
          {
            to: lead.email,
            subject: previewSubject,
            html,
            text: htmlToPlainText(html),
            lead_id: lead.id,
            template_slot: selectedTemplate.slot,
          },
        ],
      },
    })
    if (error || !data?.sent) {
      setSendState('error')
      setSendError(error?.message ?? 'No se pudo enviar.')
      return
    }
    setSendState('sent')
    queryClient.invalidateQueries({ queryKey: ['lead-emails', lead.id] })
    if (status !== 'contactado' && status !== 'ganado' && status !== 'perdido') {
      await updateLead.mutateAsync({ id: lead.id, changes: { status: 'contactado' } })
      setStatus('contactado')
      setBaseline((b) => ({ ...b, status: 'contactado' }))
    }
    setShowFollowUpPrompt(true)
  }

  async function handleDeleteLead() {
    const fullName = `${lead.first_name ?? ''} ${lead.last_name ?? ''}`.trim() || 'este lead'
    const ok = window.confirm(`¿Eliminar a ${fullName}? Esta acción no se puede deshacer.`)
    if (!ok) return
    await deleteLead.mutateAsync(lead.id)
    onClose()
  }

  async function confirmFollowUp(days: number) {
    const date = addDays(days)
    await updateLead.mutateAsync({ id: lead.id, changes: { next_contact_at: date } })
    setNextContactAt(date)
    setBaseline((b) => ({ ...b, next_contact_at: date }))
    setShowFollowUpPrompt(false)
  }

  const contactBlock = (
    <>
        <div className="space-y-2 text-sm">
          <Field label="Email" value={lead.email} />
          {lead.phone && (
            <div>
              <p className="text-xs font-medium text-slate-400">Teléfono</p>
              <p className="text-slate-700 flex items-center gap-2">
                {lead.phone}
                <WhatsAppButton phone={lead.phone} />
              </p>
            </div>
          )}
          <Field label="Consulta" value={lead.inquiry_type} />
          <Field label="Mensaje" value={lead.message} multiline />
          <Field label="Fuente" value={sourceLabel(lead)} />
          {Object.entries(lead.extra ?? {}).map(([key, value]) => (
            <Field key={key} label={key} value={value} />
          ))}
        </div>

        {(lead.utm_source || lead.utm_medium || lead.utm_campaign || lead.utm_content || lead.utm_term || lead.referrer) && (
          <div className="space-y-2 rounded-md border border-brand-line bg-brand-cream/50 p-3 text-sm">
            <p className="text-xs font-semibold uppercase tracking-wide text-brand-gray">Origen del lead (seguimiento)</p>
            <Field label="Referrer" value={lead.referrer} />
            <Field label="UTM fuente" value={lead.utm_source} />
            <Field label="UTM medio" value={lead.utm_medium} />
            <Field label="UTM campaña" value={lead.utm_campaign} />
            <Field label="UTM contenido" value={lead.utm_content} />
            <Field label="UTM término" value={lead.utm_term} />
          </div>
        )}

    </>
  )
  const manageBlock = (
    <>
        <div className="space-y-1">
          <label className="block text-xs font-medium text-slate-500">Estado</label>
          <select
            className="w-full rounded-md border border-brand-line px-3 py-2 text-sm"
            value={status}
            onChange={(e) => setStatus(e.target.value as LeadStatus)}
          >
            {stagesFor(workspace, [lead.status]).map((s) => (
              <option key={s} value={s}>
                {STATUS_LABELS[s]}
              </option>
            ))}
          </select>
        </div>

        {status === 'perdido' && <LostReasonField value={lost} onChange={setLost} />}

        <div className="space-y-1">
          <label className="block text-xs font-medium text-slate-500">Calificación</label>
          <div className="flex gap-2">
            {ratings.map((r) => (
              <button
                key={r}
                onClick={() => setRating(r)}
                className={`flex-1 rounded-md border px-3 py-2 text-sm ${
                  rating === r
                    ? 'border-brand-orange bg-brand-orange text-brand-carbon font-medium'
                    : 'border-brand-line text-slate-600 hover:bg-brand-cream'
                }`}
              >
                {RATING_LABELS[r]}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1">
          <label className="block text-xs font-medium text-slate-500">Próximo contacto</label>
          <div className="flex flex-wrap gap-1.5 mb-1.5">
            <button
              type="button"
              onClick={() => setNextContactAt(addDays(0))}
              className="rounded-md border border-brand-line px-2 py-1 text-xs hover:bg-brand-cream"
            >
              Hoy
            </button>
            <button
              type="button"
              onClick={() => setNextContactAt(addDays(1))}
              className="rounded-md border border-brand-line px-2 py-1 text-xs hover:bg-brand-cream"
            >
              Mañana
            </button>
            <button
              type="button"
              onClick={() => setNextContactAt(addDays(3))}
              className="rounded-md border border-brand-line px-2 py-1 text-xs hover:bg-brand-cream"
            >
              +3 días
            </button>
            <button
              type="button"
              onClick={() => setNextContactAt(addDays(7))}
              className="rounded-md border border-brand-line px-2 py-1 text-xs hover:bg-brand-cream"
            >
              +7 días
            </button>
            {nextContactAt && (
              <button
                type="button"
                onClick={() => setNextContactAt(null)}
                className="rounded-md border border-brand-line px-2 py-1 text-xs text-red-500 hover:bg-red-50"
              >
                Quitar
              </button>
            )}
          </div>
          <input
            type="date"
            value={nextContactAt ?? ''}
            onChange={(e) => setNextContactAt(e.target.value || null)}
            className="w-full rounded-md border border-brand-line px-3 py-2 text-sm"
          />
        </div>

        <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
          <input
            id="is_spam"
            type="checkbox"
            checked={isSpam}
            onChange={(e) => setIsSpam(e.target.checked)}
          />
          <label htmlFor="is_spam" className="text-sm text-slate-600">
            Marcar como spam
          </label>
        </div>

    </>
  )
  const notesBlock = (
    <>
        <LeadNotes leadId={lead.id} workspaceId={lead.workspace_id} />

    </>
  )
  const emailBlock = (
    <>
        <div className="space-y-2 pt-2 border-t border-slate-100">
          <label className="block text-xs font-medium text-slate-500">Enviar email</label>
          {!lead.email && <p className="text-xs text-slate-400">Este lead no tiene email.</p>}
          {lead.email && (!templates || templates.length === 0) && (
            <p className="text-xs text-slate-400">Todavía no hay plantillas creadas (ver Plantillas en el menú).</p>
          )}
          {lead.email && templates && templates.length > 0 && (
            <>
              <select
                value={templateSlot ?? ''}
                onChange={(e) => {
                  setTemplateSlot(e.target.value ? Number(e.target.value) : null)
                  setSendState('idle')
                }}
                className="w-full rounded-md border border-brand-line px-3 py-2 text-sm"
              >
                <option value="">Elegí una plantilla</option>
                {templates.map((t) => (
                  <option key={t.slot} value={t.slot}>
                    {t.name || `Plantilla ${t.slot}`}
                  </option>
                ))}
              </select>
              {selectedTemplate && (
                <div className="rounded-md border border-brand-line bg-brand-cream p-3 text-xs space-y-1">
                  <p className="font-medium text-brand-carbon">{previewSubject}</p>
                  <div className="text-slate-600" dangerouslySetInnerHTML={{ __html: ensureHtml(previewBody) }} />
                </div>
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleSendEmail}
                  disabled={!selectedTemplate || sendState === 'sending'}
                  className="rounded-md border border-brand-line px-3 py-1.5 text-sm hover:bg-brand-cream disabled:opacity-50"
                >
                  {sendState === 'sending' ? 'Enviando…' : 'Enviar email'}
                </button>
                {sendState === 'sent' && <span className="text-xs text-green-600">Enviado ✓</span>}
                {sendState === 'error' && <span className="text-xs text-red-600">{sendError}</span>}
              </div>
              {showFollowUpPrompt && (
                <div className="rounded-md border border-brand-orange bg-brand-cream p-3 text-xs space-y-2">
                  <p className="text-brand-carbon">Se marcó como Contactado. ¿Programamos un seguimiento?</p>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => confirmFollowUp(1)}
                      className="rounded-md border border-brand-line px-2 py-1 hover:bg-white"
                    >
                      Mañana
                    </button>
                    <button
                      type="button"
                      onClick={() => confirmFollowUp(3)}
                      className="rounded-md border border-brand-line px-2 py-1 hover:bg-white"
                    >
                      +3 días
                    </button>
                    <button
                      type="button"
                      onClick={() => confirmFollowUp(7)}
                      className="rounded-md border border-brand-line px-2 py-1 hover:bg-white"
                    >
                      +7 días
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowFollowUpPrompt(false)}
                      className="rounded-md px-2 py-1 text-brand-gray hover:text-brand-carbon"
                    >
                      No, gracias
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        <div className="space-y-2 pt-2 border-t border-slate-100">
          <label className="block text-xs font-medium text-slate-500">Historial de emails</label>
          {emailsLoading && <p className="text-xs text-slate-400">Cargando…</p>}
          {!emailsLoading && (!leadEmails || leadEmails.length === 0) && (
            <p className="text-xs text-slate-400">Todavía no se envió ningún email a este lead.</p>
          )}
          {leadEmails && leadEmails.length > 0 && (
            <ul className="space-y-1.5 max-h-48 overflow-y-auto">
              {leadEmails.map((e) => (
                <li key={e.id} className="text-xs border border-brand-line rounded-md">
                  <button
                    type="button"
                    onClick={() => setExpandedEmailId((cur) => (cur === e.id ? null : e.id))}
                    className="w-full text-left px-2 py-1.5 flex items-center justify-between gap-2 hover:bg-brand-cream"
                  >
                    <span className="truncate text-slate-700">{e.subject}</span>
                    <span className="shrink-0 text-slate-400">{new Date(e.sent_at).toLocaleDateString('es-AR')}</span>
                  </button>
                  {expandedEmailId === e.id && (
                    <div
                      className="px-2 pb-2 border-t border-slate-100 pt-2 text-slate-600 overflow-x-auto"
                      dangerouslySetInnerHTML={{ __html: e.body_html }}
                    />
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

    </>
  )
  const footerBlock = (
    <>
        <div className="pt-4 border-t border-brand-line flex items-center gap-3">
          <button
            onClick={handleSave}
            disabled={!dirty || updateLead.isPending}
            className="rounded-md bg-brand-orange text-brand-carbon text-sm font-semibold px-4 py-2 hover:bg-brand-orange-dark disabled:opacity-50"
          >
            {updateLead.isPending ? 'Guardando…' : 'Guardar cambios'}
          </button>
          {justSaved && !dirty && !updateLead.isPending && <span className="text-xs text-green-600">Guardado ✓</span>}
          {updateLead.isError && <span className="text-xs text-red-600">Error al guardar.</span>}
          {advanced && lead.status === 'ganado' && (
            existingClient ? (
              <span className="text-xs text-green-700">Ya es cliente ✓</span>
            ) : (
              <button
                type="button"
                disabled={saveClient.isPending}
                onClick={async () => {
                  const p = (lead.profile ?? {}) as { company?: string; website?: string; needs?: string[] }
                  const person = `${lead.first_name ?? ''} ${lead.last_name ?? ''}`.trim()
                  await saveClient.mutateAsync({
                    name: p.company || person || 'Cliente',
                    contact_name: person || null,
                    email: lead.email,
                    phone: lead.phone,
                    website: p.website || null,
                    lead_id: lead.id,
                    status: 'activa',
                    since: new Date().toLocaleDateString('en-CA'),
                  })
                }}
                className="rounded-md border border-green-600 px-3 py-2 text-sm font-semibold text-green-700 hover:bg-green-50 disabled:opacity-50"
              >
                {saveClient.isPending ? 'Creando…' : 'Convertir en cliente'}
              </button>
            )
          )}
          {canDelete && (
            <button
              onClick={handleDeleteLead}
              disabled={deleteLead.isPending}
              className="ml-auto text-xs text-red-500 hover:underline disabled:opacity-50"
            >
              {deleteLead.isPending ? 'Eliminando…' : 'Eliminar lead'}
            </button>
          )}
        </div>
    </>
  )
  const warnBlock = (
    <>
        {!countsForMetrics && (
          <p className="rounded-md bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-800">
            Este lead no tiene ninguna etiqueta válida ({(kommoState?.valid_tags ?? []).join(', ')}), así que no cuenta
            para las métricas. Si se le agrega una en Kommo, pasa a contar en la próxima sincronización.
          </p>
        )}

    </>
  )

  // Todos los clientes usan la misma ventana; el modo avanzado suma Ficha e Historial.
  const tabs: { id: string; label: string }[] = advanced
    ? [
        { id: 'ficha', label: 'Ficha' },
        { id: 'historial', label: 'Historial' },
        { id: 'llamadas', label: 'Llamadas' },
        { id: 'envios', label: 'Envíos' },
        { id: 'gestion', label: 'Gestión' },
        { id: 'contacto', label: 'Contacto' },
        { id: 'notas', label: 'Notas' },
        { id: 'emails', label: 'Emails' },
      ]
    : [
        { id: 'contacto', label: 'Contacto' },
        { id: 'gestion', label: 'Gestión' },
        { id: 'notas', label: 'Notas' },
        { id: 'emails', label: 'Emails' },
      ]
  const activeTab = tabs.some((t) => t.id === tab) ? tab : tabs[0].id

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div className="relative flex h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-start justify-between gap-4 px-6 pt-5">
          <div className="min-w-0">
            <h2 className="truncate font-display text-xl font-semibold text-brand-carbon">
              {lead.first_name} {lead.last_name}
            </h2>
            <p className="text-xs text-slate-500">Ingresó el {new Date(lead.created_at).toLocaleString('es-AR')}</p>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-full bg-brand-carbon px-2.5 py-1 font-medium text-brand-orange">{STATUS_LABELS[status] ?? status}</span>
              {rating && (
                <span
                  className={`rounded-full px-2.5 py-1 font-medium ${
                    rating === 'bueno' ? 'bg-green-100 text-green-700' : rating === 'malo' ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-700'
                  }`}
                >
                  {RATING_LABELS[rating]}
                </span>
              )}
              {nextContactAt && (
                <span
                  className={`rounded-full px-2.5 py-1 font-medium ${
                    nextContactAt < addDays(0) ? 'bg-red-100 text-red-700' : 'bg-sky-100 text-sky-700'
                  }`}
                >
                  {nextContactAt < addDays(0) ? 'Vencido · ' : 'Próx. contacto · '}
                  {new Date(nextContactAt + 'T12:00:00').toLocaleDateString('es-AR', { day: '2-digit', month: 'short' })}
                </span>
              )}
              {lead.phone && (
                <span className="flex items-center gap-1.5 text-slate-600">
                  {lead.phone}
                  <WhatsAppButton phone={lead.phone} />
                </span>
              )}
              {lead.email && (
                <a href={`mailto:${lead.email}`} className="text-slate-600 hover:text-brand-orange-dark hover:underline">
                  {lead.email}
                </a>
              )}
            </div>
          </div>
          <button onClick={onClose} className="shrink-0 rounded-md px-2 py-1 text-sm text-slate-400 hover:bg-slate-100 hover:text-slate-600">
            Cerrar ✕
          </button>
        </div>

        <nav className="mt-3 flex gap-1 overflow-x-auto border-b border-brand-line px-4">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`-mb-px whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${
                activeTab === t.id
                  ? 'border-brand-orange text-brand-carbon'
                  : 'border-transparent text-brand-gray hover:text-brand-carbon'
              }`}
            >
              {t.label}
              {t.id === 'gestion' && dirty && <span className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-brand-orange align-middle" />}
            </button>
          ))}
        </nav>

        <div className="flex-1 space-y-5 overflow-y-auto bg-[#f8f6f2] p-6">
          {warnBlock}
          {activeTab === 'ficha' && <LeadAdvanced lead={lead} statusLabel={STATUS_LABELS[status] ?? status} part="profile" />}
          {activeTab === 'historial' && <LeadAdvanced lead={lead} statusLabel={STATUS_LABELS[status] ?? status} part="timeline" />}
          {activeTab === 'llamadas' && <CallList column="lead_id" id={lead.id} />}
          {activeTab === 'envios' && (
            <div className="space-y-4">
              <LeadTags key={lead.id} lead={lead} />
              <SentFiles workspaceId={lead.workspace_id} leadId={lead.id} />
            </div>
          )}
          {activeTab === 'gestion' && <div className="space-y-6 rounded-xl border border-brand-line bg-white p-5 shadow-sm">{manageBlock}</div>}
          {activeTab === 'contacto' && <div className="space-y-4 rounded-xl border border-brand-line bg-white p-5 shadow-sm">{contactBlock}</div>}
          {activeTab === 'notas' && <div className="rounded-xl border border-brand-line bg-white p-5 shadow-sm">{notesBlock}</div>}
          {activeTab === 'emails' && <div className="space-y-4 rounded-xl border border-brand-line bg-white p-5 shadow-sm">{emailBlock}</div>}
        </div>

        <div className="border-t border-brand-line bg-white px-6 pb-4">{footerBlock}</div>
      </div>
    </div>
  )
}

function sourceLabel(lead: Lead) {
  if (!lead.source_channel) return '—'
  const parts = [lead.source_channel]
  if (lead.source_campaign_id) parts.push(`campaña ${lead.source_campaign_id}`)
  if (lead.landing_page) parts.push(lead.landing_page)
  return parts.join(' · ')
}

function Field({ label, value, multiline = false }: { label: string; value: string | null; multiline?: boolean }) {
  if (!value) return null
  return (
    <div>
      <p className="text-xs font-medium text-slate-400">{label}</p>
      <p className={multiline ? 'whitespace-pre-wrap text-slate-700' : 'text-slate-700'}>{value}</p>
    </div>
  )
}
