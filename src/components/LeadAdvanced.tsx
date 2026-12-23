import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import type { Lead, LeadInteraction, LeadProfile } from '../types/database'

const KINDS: Record<LeadInteraction['kind'], { label: string; dot: string }> = {
  ingreso: { label: 'Ingreso del lead', dot: 'bg-slate-400' },
  contacto: { label: 'Contacto', dot: 'bg-sky-500' },
  respuesta: { label: 'Respuesta', dot: 'bg-teal-500' },
  reunion: { label: 'Reunión', dot: 'bg-violet-500' },
  propuesta: { label: 'Propuesta', dot: 'bg-brand-orange' },
  seguimiento: { label: 'Seguimiento', dot: 'bg-amber-500' },
  otro: { label: 'Otro', dot: 'bg-slate-300' },
}

const CHANNELS: Record<NonNullable<LeadInteraction['channel']>, { label: string; cls: string }> = {
  whatsapp: { label: 'WhatsApp', cls: 'bg-green-100 text-green-700' },
  email: { label: 'Email', cls: 'bg-sky-100 text-sky-700' },
  llamada: { label: 'Llamada', cls: 'bg-indigo-100 text-indigo-700' },
  reunion: { label: 'Reunión', cls: 'bg-violet-100 text-violet-700' },
  instagram: { label: 'Instagram', cls: 'bg-pink-100 text-pink-700' },
  linkedin: { label: 'LinkedIn', cls: 'bg-blue-100 text-blue-700' },
  otro: { label: 'Otro', cls: 'bg-slate-100 text-slate-600' },
}

const inputCls =
  'w-full rounded-lg border border-brand-line bg-white px-3 py-2 text-sm text-brand-carbon placeholder:text-slate-300 focus:outline-none focus:ring-2 focus:ring-brand-orange/40 focus:border-brand-orange'

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-brand-line bg-white p-4 shadow-sm">
      <h3 className="mb-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-brand-gray">{title}</h3>
      {children}
    </section>
  )
}

function Labeled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-slate-500">{label}</span>
      {children}
    </label>
  )
}

function initials(lead: Lead, company?: string) {
  const base = company || `${lead.first_name ?? ''} ${lead.last_name ?? ''}`
  return base
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('')
}

// Ficha avanzada: cabecera con identidad, datos del negocio, necesidades y línea de tiempo.
export default function LeadAdvanced({ lead, statusLabel, part }: { lead: Lead; statusLabel: string; part: 'profile' | 'timeline' }) {
  const queryClient = useQueryClient()
  const original: LeadProfile = lead.profile ?? {}
  const [p, setP] = useState<LeadProfile>(original)
  const [needsText, setNeedsText] = useState((original.needs ?? []).join('\n'))
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    setP(lead.profile ?? {})
    setNeedsText((lead.profile?.needs ?? []).join('\n'))
    setSaved(false)
  }, [lead.id])

  const set = (k: keyof LeadProfile) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setSaved(false)
    setP((cur) => ({ ...cur, [k]: e.target.value }))
  }

  const save = useMutation({
    mutationFn: async () => {
      const needs = needsText.split('\n').map((s) => s.trim()).filter(Boolean)
      const profile = { ...p, needs }
      const { error } = await supabase.from('leads').update({ profile }).eq('id', lead.id)
      if (error) throw error
    },
    onSuccess: () => {
      setSaved(true)
      queryClient.invalidateQueries({ queryKey: ['leads', lead.workspace_id] })
    },
  })

  const { data: items, isLoading } = useQuery({
    queryKey: ['lead-interactions', lead.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('lead_interactions')
        .select('*')
        .eq('lead_id', lead.id)
        .order('occurred_on', { ascending: false })
        .order('created_at', { ascending: false })
      if (error) throw error
      return data as LeadInteraction[]
    },
  })

  const [kind, setKind] = useState<LeadInteraction['kind']>('contacto')
  const [channel, setChannel] = useState<string>('')
  const [day, setDay] = useState(new Date().toISOString().slice(0, 10))
  const [summary, setSummary] = useState('')
  const [link, setLink] = useState('')

  const addItem = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from('lead_interactions').insert({
        lead_id: lead.id,
        workspace_id: lead.workspace_id,
        kind,
        occurred_on: day,
        channel: (channel || null) as LeadInteraction['channel'],
        summary: summary.trim(),
        link: link.trim() || null,
        source: 'crm',
      })
      if (error) throw error
    },
    onSuccess: () => {
      setSummary('')
      setLink('')
      setChannel('')
      queryClient.invalidateQueries({ queryKey: ['lead-interactions', lead.id] })
    },
  })

  const dirty =
    JSON.stringify({ ...p, needs: undefined }) !== JSON.stringify({ ...original, needs: undefined }) ||
    needsText !== (original.needs ?? []).join('\n')

  return (
    <div className="space-y-4">
      {part === 'profile' && (
        <>
      <div className="flex items-center gap-4 rounded-xl bg-brand-carbon p-4 text-white">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-brand-orange font-display text-lg font-bold text-brand-carbon">
          {initials(lead, p.company) || '·'}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate font-display text-lg font-semibold leading-tight">
            {p.company || `${lead.first_name ?? ''} ${lead.last_name ?? ''}`.trim() || 'Sin nombre'}
          </p>
          {p.company && (
            <p className="truncate text-sm text-white/60">{`${lead.first_name ?? ''} ${lead.last_name ?? ''}`.trim()}</p>
          )}
        </div>
        <span className="shrink-0 rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-brand-orange ring-1 ring-brand-orange/40">
          {statusLabel}
        </span>
      </div>

      <Section title="Negocio">
        <div className="grid grid-cols-2 gap-3">
          <Labeled label="Empresa">
            <input className={inputCls} value={p.company ?? ''} onChange={set('company')} placeholder="Nombre comercial" />
          </Labeled>
          <Labeled label="Sitio web">
            <input className={inputCls} value={p.website ?? ''} onChange={set('website')} placeholder="https://…" />
          </Labeled>
          <Labeled label="Plataforma">
            <input className={inputCls} value={p.platform ?? ''} onChange={set('platform')} placeholder="Tiendanube, Shopify…" />
          </Labeled>
          <Labeled label="Responsable">
            <input className={inputCls} value={p.owner ?? ''} onChange={set('owner')} placeholder="Quién lo lleva" />
          </Labeled>
          <Labeled label="Presupuesto publicitario mensual">
            <input className={inputCls} value={p.ad_budget ?? ''} onChange={set('ad_budget')} placeholder="$3.000.000 ARS" />
          </Labeled>
          <Labeled label="Ventas mensuales actuales">
            <input className={inputCls} value={p.monthly_sales ?? ''} onChange={set('monthly_sales')} placeholder="50 ventas" />
          </Labeled>
        </div>
      </Section>

      <Section title="Necesidades comerciales">
        <textarea
          rows={4}
          className={inputCls}
          value={needsText}
          onChange={(e) => {
            setSaved(false)
            setNeedsText(e.target.value)
          }}
          placeholder={'Una por línea\nGestión de Meta Ads y Google Ads\nEmail marketing'}
        />
        <Labeled label="Próxima acción sugerida">
          <input className={`${inputCls} mt-3`} value={p.next_action ?? ''} onChange={set('next_action')} placeholder="Ej. Seguimiento de la propuesta" />
        </Labeled>
        <div className="mt-3 flex items-center gap-3">
          <button
            type="button"
            disabled={!dirty || save.isPending}
            onClick={() => save.mutate()}
            className="rounded-lg bg-brand-orange px-4 py-2 text-sm font-semibold text-brand-carbon hover:bg-brand-orange-dark disabled:opacity-40"
          >
            {save.isPending ? 'Guardando…' : 'Guardar ficha'}
          </button>
          {saved && !dirty && <span className="text-xs text-teal-600">Guardado</span>}
          {save.isError && <span className="text-xs text-red-600">No se pudo guardar.</span>}
        </div>
      </Section>

        </>
      )}

      {part === 'timeline' && (
      <Section title="Historial de interacciones">
        <div className="mb-4 space-y-2 rounded-lg bg-brand-cream/60 p-3">
          <div className="grid grid-cols-3 gap-2">
            <select className={inputCls} value={kind} onChange={(e) => setKind(e.target.value as LeadInteraction['kind'])}>
              {Object.entries(KINDS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
            <select className={inputCls} value={channel} onChange={(e) => setChannel(e.target.value)}>
              <option value="">Canal…</option>
              {Object.entries(CHANNELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
            <input type="date" className={inputCls} value={day} onChange={(e) => setDay(e.target.value)} />
          </div>
          <textarea rows={2} className={inputCls} value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="Qué pasó…" />
          <input className={inputCls} value={link} onChange={(e) => setLink(e.target.value)} placeholder="Enlace (propuesta, reunión…) opcional" />
          <button
            type="button"
            disabled={!summary.trim() || addItem.isPending}
            onClick={() => addItem.mutate()}
            className="rounded-lg bg-brand-carbon px-4 py-2 text-sm font-semibold text-white hover:bg-black disabled:opacity-40"
          >
            {addItem.isPending ? '…' : 'Agregar al historial'}
          </button>
        </div>

        {isLoading && <p className="text-xs text-slate-400">Cargando…</p>}
        {!isLoading && (items ?? []).length === 0 && <p className="text-xs text-slate-400">Todavía no hay interacciones.</p>}
        <ol className="relative space-y-4 border-l border-brand-line pl-5">
          {(items ?? []).map((it) => (
            <li key={it.id} className="relative">
              <span className={`absolute -left-[26px] top-1 h-2.5 w-2.5 rounded-full ring-4 ring-white ${KINDS[it.kind].dot}`} />
              <p className="text-xs text-slate-400">
                {new Date(it.occurred_on + 'T12:00:00').toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' })}
                {it.source !== 'crm' && (it.source === 'granola' ? ' · Granola' : ' · Chat (IA)')}
              </p>
              <p className="flex items-center gap-2 text-sm font-semibold text-brand-carbon">
                {KINDS[it.kind].label}
                {it.channel && (
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${CHANNELS[it.channel].cls}`}>{CHANNELS[it.channel].label}</span>
                )}
              </p>
              <p className="whitespace-pre-wrap text-sm text-slate-600">{it.summary}</p>
              {it.link && (
                <a href={it.link} target="_blank" rel="noreferrer" className="text-xs font-medium text-brand-orange-dark hover:underline">
                  Abrir enlace ↗
                </a>
              )}
            </li>
          ))}
        </ol>
      </Section>
      )}
    </div>
  )
}
