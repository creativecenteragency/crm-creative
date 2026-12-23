import type { ReactNode } from 'react'
import { TAG_CATEGORIES } from '../../hooks/useMarketing'
import { CLIENT_STATUS_LABEL } from '../../lib/clientFields'
import { LOST_REASONS } from '../../lib/lostReasons'
import type { AudienceFilter, MarketingTag, TagCategory } from '../../types/database'

const STATUSES = [
  ['nuevo', 'Nuevos'],
  ['contactado', 'Contactados'],
  ['propuesta', 'Con propuesta'],
  ['perdido', 'Perdidos'],
] as const

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${
        active ? 'border-brand-orange bg-brand-orange/15 text-brand-carbon' : 'border-brand-line bg-white text-brand-gray hover:bg-brand-cream'
      }`}
    >
      {children}
    </button>
  )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="w-28 shrink-0 text-[11px] font-semibold uppercase tracking-wide text-brand-gray">{label}</span>
      {children}
    </div>
  )
}

const toggle = (list: string[] | undefined, v: string) => (list?.includes(v) ? list.filter((x) => x !== v) : [...(list ?? []), v])

export default function AudiencePicker({
  value,
  onChange,
  tags,
}: {
  value: AudienceFilter
  onChange: (v: AudienceFilter) => void
  tags: MarketingTag[]
}) {
  return (
    <div className="space-y-2 rounded-xl border border-brand-line bg-white p-3">
      <Row label="Estado">
        {STATUSES.map(([v, label]) => (
          <Chip key={v} active={!!value.statuses?.includes(v)} onClick={() => onChange({ ...value, statuses: toggle(value.statuses, v) })}>
            {label}
          </Chip>
        ))}
      </Row>
      <Row label="Motivo">
        {LOST_REASONS.filter((r) => r.recontact).map((r) => (
          <Chip key={r.value} active={!!value.reasons?.includes(r.value)} onClick={() => onChange({ ...value, reasons: toggle(value.reasons, r.value) })}>
            {r.label}
          </Chip>
        ))}
      </Row>
      {(Object.keys(TAG_CATEGORIES) as TagCategory[]).map((c) => (
        <Row key={c} label={TAG_CATEGORIES[c]}>
          {tags
            .filter((t) => t.category === c)
            .map((t) => (
              <Chip key={t.id} active={!!value.tags?.includes(t.name)} onClick={() => onChange({ ...value, tags: toggle(value.tags, t.name) })}>
                {t.name}
              </Chip>
            ))}
        </Row>
      ))}
      <Row label="Clientes">
        {Object.entries(CLIENT_STATUS_LABEL).map(([v, label]) => (
          <Chip key={v} active={!!value.client_statuses?.includes(v)} onClick={() => onChange({ ...value, client_statuses: toggle(value.client_statuses, v) })}>
            {label}
          </Chip>
        ))}
        <span className="w-full text-[11px] text-brand-gray">
          Si elegís solo clientes, no se envía a leads.
          {(value.client_ids?.length || value.lead_ids?.length) ? ` Además hay ${(value.client_ids?.length ?? 0) + (value.lead_ids?.length ?? 0)} contactos elegidos uno por uno.` : ''}
        </span>
      </Row>
      <Row label="Excluir">
        <select
          value=""
          onChange={(e) => e.target.value && onChange({ ...value, exclude_tags: toggle(value.exclude_tags, e.target.value) })}
          className="rounded-md border border-brand-line px-2 py-1 text-xs"
        >
          <option value="">Excluir etiqueta…</option>
          {tags.map((t) => (
            <option key={t.id} value={t.name}>
              {t.name}
            </option>
          ))}
        </select>
        {(value.exclude_tags ?? []).map((t) => (
          <Chip key={t} active onClick={() => onChange({ ...value, exclude_tags: toggle(value.exclude_tags, t) })}>
            sin {t} ✕
          </Chip>
        ))}
      </Row>
    </div>
  )
}
