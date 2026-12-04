import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { STATUS_LABELS } from '../hooks/useLeads'
import { ORIGIN_MANUAL } from '../lib/origin'
import type { LeadStatus } from '../types/database'

const CHANNELS = ['Referido', 'WhatsApp', 'Instagram', 'LinkedIn', 'Reunión / evento', 'Otro']

const INPUT = 'w-full rounded-md border border-brand-line px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-orange/40'

function Labeled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-xs font-medium text-slate-500">{label}</span>
      {children}
    </label>
  )
}

// Alta manual de un lead (referidos, WhatsApp, reuniones): lo que no entra solo
// por un formulario o una integración.
export default function NewLeadModal({
  workspaceId,
  stages,
  onClose,
}: {
  workspaceId: string
  stages: LeadStatus[]
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const [form, setForm] = useState({
    first_name: '',
    last_name: '',
    email: '',
    phone: '',
    company: '',
    channel: CHANNELS[0],
    status: stages[0] ?? 'nuevo',
    next_contact_at: '',
    message: '',
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function set<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((f) => ({ ...f, [key]: value }))
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!form.first_name.trim()) {
      setError('Falta el nombre.')
      return
    }
    setSaving(true)
    setError(null)
    const { error: insertError } = await supabase.from('leads').insert({
      workspace_id: workspaceId,
      first_name: form.first_name.trim(),
      last_name: form.last_name.trim() || null,
      email: form.email.trim() || null,
      phone: form.phone.trim() || null,
      message: form.message.trim() || null,
      extra: form.company.trim() ? { Empresa: form.company.trim() } : {},
      source_channel: form.channel,
      origin_label: ORIGIN_MANUAL,
      status: form.status,
      next_contact_at: form.next_contact_at || null,
    })
    setSaving(false)
    if (insertError) {
      setError('No se pudo guardar: ' + insertError.message)
      return
    }
    queryClient.invalidateQueries({ queryKey: ['leads', workspaceId] })
    onClose()
  }

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="max-h-full w-full max-w-lg space-y-3 overflow-y-auto rounded-lg bg-white p-5 shadow-xl"
      >
        <h2 className="text-base font-semibold text-brand-carbon">Nuevo lead</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Labeled label="Nombre *">
            <input autoFocus value={form.first_name} onChange={(e) => set('first_name', e.target.value)} className={INPUT} />
          </Labeled>
          <Labeled label="Apellido">
            <input value={form.last_name} onChange={(e) => set('last_name', e.target.value)} className={INPUT} />
          </Labeled>
          <Labeled label="Email">
            <input type="email" value={form.email} onChange={(e) => set('email', e.target.value)} className={INPUT} />
          </Labeled>
          <Labeled label="Teléfono">
            <input value={form.phone} onChange={(e) => set('phone', e.target.value)} className={INPUT} />
          </Labeled>
          <Labeled label="Empresa">
            <input value={form.company} onChange={(e) => set('company', e.target.value)} className={INPUT} />
          </Labeled>
          <Labeled label="Cómo llegó">
            <select value={form.channel} onChange={(e) => set('channel', e.target.value)} className={INPUT}>
              {CHANNELS.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </Labeled>
          <Labeled label="Estado">
            <select value={form.status} onChange={(e) => set('status', e.target.value as LeadStatus)} className={INPUT}>
              {stages.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABELS[s]}
                </option>
              ))}
            </select>
          </Labeled>
          <Labeled label="Próximo contacto">
            <input type="date" value={form.next_contact_at} onChange={(e) => set('next_contact_at', e.target.value)} className={INPUT} />
          </Labeled>
        </div>
        <Labeled label="Consulta o nota">
          <textarea rows={3} value={form.message} onChange={(e) => set('message', e.target.value)} className={INPUT} />
        </Labeled>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-md border border-brand-line px-4 py-2 text-sm hover:bg-brand-cream">
            Cancelar
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-md bg-brand-orange px-4 py-2 text-sm font-semibold text-brand-carbon hover:bg-brand-orange-dark disabled:opacity-50"
          >
            {saving ? 'Guardando…' : 'Guardar lead'}
          </button>
        </div>
      </form>
    </div>
  )
}
