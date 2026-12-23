import { useState } from 'react'
import type { Client, ClientAudience, ClientStatus, Currency, Opportunity } from '../types/database'
import TagInput from './TagInput'
import CallList from './CallList'
import SentFiles from './SentFiles'
import { CLIENT_STATUS_LABEL, FEE_SERVICE_SUGGESTIONS, ONESHOT_SUGGESTIONS } from '../lib/clientFields'
import { formatMoney, useDeleteClient, useSaveClient } from '../hooks/useClients'
import { OPP_STAGES } from './OpportunityModal'

const inputCls =
  'w-full rounded-md border border-brand-line bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-orange/40'

export default function ClientModal({
  workspaceId,
  client,
  opportunities,
  canDelete,
  industrySuggestions,
  onClose,
  onNewOpportunity,
  onOpenOpportunity,
}: {
  workspaceId: string
  client?: Client
  opportunities: Opportunity[]
  canDelete: boolean
  industrySuggestions: string[]
  onClose: () => void
  onNewOpportunity: (clientId: string) => void
  onOpenOpportunity: (o: Opportunity) => void
}) {
  const save = useSaveClient(workspaceId)
  const del = useDeleteClient(workspaceId)
  const [name, setName] = useState(client?.name ?? '')
  const [contactName, setContactName] = useState(client?.contact_name ?? '')
  const [email, setEmail] = useState(client?.email ?? '')
  const [phone, setPhone] = useState(client?.phone ?? '')
  const [website, setWebsite] = useState(client?.website ?? '')
  const [status, setStatus] = useState<ClientStatus>(client?.status ?? 'activa')
  const [since, setSince] = useState(client?.since ?? '')
  const [endedOn, setEndedOn] = useState(client?.ended_on ?? '')
  const [endReason, setEndReason] = useState(client?.end_reason ?? '')
  const [industries, setIndustries] = useState<string[]>(client?.industries ?? [])
  const [audience, setAudience] = useState<ClientAudience | ''>(client?.audience ?? '')
  const [feeServices, setFeeServices] = useState<string[]>(client?.fee_services ?? [])
  const [oneshot, setOneshot] = useState<string[]>(client?.oneshot_services ?? [])
  const [fee, setFee] = useState(client?.monthly_fee != null ? String(client.monthly_fee) : '')
  const [currency, setCurrency] = useState<Currency>(client?.fee_currency ?? 'ARS')
  const [notes, setNotes] = useState(client?.notes ?? '')
  const [error, setError] = useState<string | null>(null)

  async function handleSave() {
    setError(null)
    if (!name.trim()) return setError('Ponele un nombre al cliente.')
    try {
      await save.mutateAsync({
        id: client?.id,
        name: name.trim(),
        contact_name: contactName.trim() || null,
        email: email.trim() || null,
        phone: phone.trim() || null,
        website: website.trim() || null,
        status,
        since: since || null,
        ended_on: status === 'baja' ? endedOn || null : null,
        end_reason: status === 'baja' ? endReason.trim() || null : null,
        industries,
        audience: audience || null,
        fee_services: feeServices,
        oneshot_services: oneshot,
        monthly_fee: fee.trim() === '' ? null : Number(fee.replace(',', '.')),
        fee_currency: currency,
        notes: notes.trim() || null,
      })
      onClose()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  async function handleDelete() {
    if (!client || !window.confirm(`¿Eliminar a ${client.name} y sus oportunidades? No se puede deshacer.`)) return
    await del.mutateAsync(client.id)
    onClose()
  }

  const mine = client ? opportunities.filter((o) => o.client_id === client.id) : []

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div className="relative flex max-h-[90vh] w-full max-w-2xl flex-col rounded-xl bg-[#f8f6f2] shadow-2xl">
        <div className="flex items-center justify-between border-b border-brand-line px-6 py-4">
          <h2 className="font-display text-lg font-semibold text-brand-carbon">{client ? client.name : 'Nuevo cliente'}</h2>
          <button onClick={onClose} className="rounded-md px-2 py-1 text-slate-400 hover:bg-slate-100">
            ✕
          </button>
        </div>
        <div className="space-y-3 overflow-y-auto px-6 py-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-500">Empresa / cliente</label>
              <input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-500">Estado</label>
              <select value={status} onChange={(e) => setStatus(e.target.value as ClientStatus)} className={inputCls}>
                {(Object.keys(CLIENT_STATUS_LABEL) as ClientStatus[]).map((s) => (
                  <option key={s} value={s}>
                    {CLIENT_STATUS_LABEL[s]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-500">Contacto</label>
              <input value={contactName} onChange={(e) => setContactName(e.target.value)} className={inputCls} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-500">Teléfono</label>
              <input value={phone} onChange={(e) => setPhone(e.target.value)} className={inputCls} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-500">Email</label>
              <input value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-500">Sitio web</label>
              <input value={website} onChange={(e) => setWebsite(e.target.value)} className={inputCls} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-500">Cliente desde</label>
              <input type="date" value={since} onChange={(e) => setSince(e.target.value)} className={inputCls} />
            </div>
            <div className="grid grid-cols-[1fr_80px] gap-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-500">Abono mensual</label>
                <input inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} className={inputCls} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-500">Moneda</label>
                <select value={currency} onChange={(e) => setCurrency(e.target.value as Currency)} className={inputCls}>
                  <option value="ARS">ARS</option>
                  <option value="USD">USD</option>
                </select>
              </div>
            </div>
          </div>
          <div className="grid grid-cols-[1fr_150px] gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-500">Industria / categoría</label>
              <TagInput value={industries} onChange={setIndustries} suggestions={industrySuggestions} placeholder="Ej: Bazar, Óptica…" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-500">Público</label>
              <select value={audience} onChange={(e) => setAudience(e.target.value as ClientAudience | '')} className={inputCls}>
                <option value="">—</option>
                <option value="B2C">B2C</option>
                <option value="B2B">B2B</option>
                <option value="B2C/B2B">B2C/B2B</option>
              </select>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-500">Servicios con fee (recurrentes)</label>
            <TagInput value={feeServices} onChange={setFeeServices} suggestions={FEE_SERVICE_SUGGESTIONS} placeholder="Meta Ads, Google Ads, Redes orgánicas…" chipClass="bg-pink-100 text-pink-700" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-500">Servicios One Shot (proyectos puntuales)</label>
            <TagInput value={oneshot} onChange={setOneshot} suggestions={ONESHOT_SUGGESTIONS} placeholder="Tienda online, Logo, Desarrollo web…" chipClass="bg-violet-100 text-violet-700" />
          </div>
          {status === 'baja' && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-500">Fecha de baja</label>
                <input type="date" value={endedOn} onChange={(e) => setEndedOn(e.target.value)} className={inputCls} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-500">Motivo de la baja</label>
                <input value={endReason} onChange={(e) => setEndReason(e.target.value)} className={inputCls} />
              </div>
            </div>
          )}
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-500">Notas</label>
            <textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} className={inputCls} />
          </div>

          {client && (
            <div className="border-t border-brand-line pt-3">
              <div className="mb-2 flex items-center justify-between">
                <p className="text-xs font-semibold uppercase tracking-wide text-brand-gray">Oportunidades ({mine.length})</p>
                <button
                  onClick={() => onNewOpportunity(client.id)}
                  className="rounded-md border border-brand-line bg-white px-2.5 py-1 text-xs font-medium hover:bg-brand-cream"
                >
                  + Nueva
                </button>
              </div>
              {mine.length === 0 ? (
                <p className="text-sm text-slate-400">Sin oportunidades todavía.</p>
              ) : (
                <ul className="space-y-1.5">
                  {mine.map((o) => (
                    <li key={o.id}>
                      <button
                        onClick={() => onOpenOpportunity(o)}
                        className="flex w-full items-center justify-between gap-3 rounded-md border border-brand-line bg-white px-3 py-2 text-left text-sm hover:shadow-sm"
                      >
                        <span className="truncate font-medium text-brand-carbon">{o.title}</span>
                        <span className="shrink-0 text-xs text-brand-gray">
                          {OPP_STAGES.find((s) => s.key === o.stage)?.label} · {formatMoney(o.amount, o.currency)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {client && (
            <>
              <div className="border-t border-brand-line pt-3">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-brand-gray">Llamadas</p>
                <CallList column="client_id" id={client.id} />
              </div>
              <div className="border-t border-brand-line pt-3">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-brand-gray">Propuestas y archivos enviados</p>
                <SentFiles workspaceId={workspaceId} clientId={client.id} />
              </div>
            </>
          )}
          {error && <p className="text-sm text-red-600">{error}</p>}
        </div>
        <div className="flex items-center gap-3 border-t border-brand-line px-6 py-4">
          <button
            onClick={handleSave}
            disabled={save.isPending}
            className="rounded-md bg-brand-orange px-4 py-2 text-sm font-semibold text-brand-carbon hover:bg-brand-orange-dark disabled:opacity-50"
          >
            {save.isPending ? 'Guardando…' : 'Guardar'}
          </button>
          <button onClick={onClose} className="text-sm text-slate-500 hover:underline">
            Cancelar
          </button>
          {client && canDelete && (
            <button onClick={handleDelete} className="ml-auto text-xs text-red-500 hover:underline">
              Eliminar cliente
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
