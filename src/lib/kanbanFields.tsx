import { useCallback, useState, type ReactNode } from 'react'
import type { Lead } from '../types/database'
import { originOf } from './origin'
import { RatingBadge } from '../components/LeadBadges'

export type KanbanFieldKey =
  | 'empresa'
  | 'telefono'
  | 'email'
  | 'origen'
  | 'canal'
  | 'consulta'
  | 'calificacion'
  | 'proximo'
  | 'ingreso'
  | 'plataforma'
  | 'presupuesto'
  | 'etiquetas'

function extraValue(lead: Lead, ...keys: string[]): string | null {
  const extra = (lead.extra ?? {}) as Record<string, string>
  for (const k of keys) if (extra[k]) return extra[k]
  return null
}

const today = () => new Date().toISOString().slice(0, 10)
const shortDate = (iso: string) => new Date(iso.slice(0, 10) + 'T12:00:00').toLocaleDateString('es-AR', { day: '2-digit', month: 'short' })

type FieldDef = { key: KanbanFieldKey; label: string; render: (lead: Lead) => ReactNode }

export const KANBAN_FIELDS: FieldDef[] = [
  {
    key: 'empresa',
    label: 'Empresa',
    render: (l) => {
      const v = l.profile?.company ?? extraValue(l, 'Empresa', 'empresa')
      return v ? <p className="truncate text-xs font-medium text-slate-600">{v}</p> : null
    },
  },
  {
    key: 'telefono',
    label: 'Teléfono',
    render: (l) => (l.phone ? <p className="truncate text-xs text-slate-500">📞 {l.phone}</p> : null),
  },
  {
    key: 'email',
    label: 'Email',
    render: (l) => (l.email ? <p className="truncate text-xs text-slate-500">{l.email}</p> : null),
  },
  {
    key: 'consulta',
    label: 'Consulta / mensaje',
    render: (l) => {
      const v = l.message || l.inquiry_type
      return v ? <p className="line-clamp-2 text-xs text-slate-500">{v}</p> : null
    },
  },
  {
    key: 'plataforma',
    label: 'Plataforma',
    render: (l) => {
      const v = l.profile?.platform ?? extraValue(l, 'Plataforma')
      return v ? <p className="truncate text-xs text-slate-500">Plataforma: {v}</p> : null
    },
  },
  {
    key: 'presupuesto',
    label: 'Presupuesto publicitario',
    render: (l) => (l.profile?.ad_budget ? <p className="truncate text-xs text-slate-500">💲 {l.profile.ad_budget}</p> : null),
  },
  {
    key: 'origen',
    label: 'Origen',
    render: (l) => <p className="truncate text-[11px] text-slate-400">{originOf(l)}</p>,
  },
  {
    key: 'canal',
    label: 'Canal / fuente',
    render: (l) => (l.source_channel ? <p className="truncate text-[11px] text-slate-400">{l.source_channel}</p> : null),
  },
  {
    key: 'etiquetas',
    label: 'Etiquetas',
    render: (l) =>
      l.tags && l.tags.length > 0 ? (
        <div className="flex flex-wrap gap-1">
          {l.tags.slice(0, 3).map((t) => (
            <span key={t} className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">
              {t}
            </span>
          ))}
        </div>
      ) : null,
  },
  {
    key: 'calificacion',
    label: 'Calificación',
    render: (l) => (
      <div>
        <RatingBadge rating={l.rating} />
      </div>
    ),
  },
  {
    key: 'proximo',
    label: 'Próximo contacto',
    render: (l) => {
      if (!l.next_contact_at) return null
      const overdue = l.next_contact_at.slice(0, 10) < today()
      return (
        <p className={`text-[11px] font-medium ${overdue ? 'text-red-600' : 'text-sky-700'}`}>
          {overdue ? 'Vencido · ' : 'Contactar · '}
          {shortDate(l.next_contact_at)}
        </p>
      )
    },
  },
  {
    key: 'ingreso',
    label: 'Fecha de ingreso',
    render: (l) => <p className="text-[11px] text-slate-400">Ingresó {shortDate(l.created_at)}</p>,
  },
]

const DEFAULT_FIELDS: KanbanFieldKey[] = ['empresa', 'telefono', 'calificacion', 'proximo']

// Los campos elegidos se recuerdan por cliente en este navegador.
export function useKanbanFields(workspaceId: string | undefined) {
  const storageKey = `crm.kanbanFields.${workspaceId ?? ''}`
  const read = (): KanbanFieldKey[] => {
    try {
      const raw = localStorage.getItem(storageKey)
      if (raw) {
        const keys = (JSON.parse(raw) as string[]).filter((k) => KANBAN_FIELDS.some((f) => f.key === k))
        return keys as KanbanFieldKey[]
      }
    } catch {
      /* sin storage: usa los de por defecto */
    }
    return DEFAULT_FIELDS
  }
  const [fields, setFields] = useState<KanbanFieldKey[]>(read)

  const toggle = useCallback(
    (key: KanbanFieldKey) => {
      setFields((cur) => {
        const next = cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key]
        try {
          localStorage.setItem(storageKey, JSON.stringify(next))
        } catch {
          /* ignora */
        }
        return next
      })
    },
    [storageKey]
  )

  const reset = useCallback(() => {
    setFields(DEFAULT_FIELDS)
    try {
      localStorage.removeItem(storageKey)
    } catch {
      /* ignora */
    }
  }, [storageKey])

  return { fields, toggle, reset }
}

export function KanbanCardFields({ lead, fields }: { lead: Lead; fields: KanbanFieldKey[] }) {
  // Se muestran en el orden fijo de la lista, no en el orden en que se tildaron.
  const shown = KANBAN_FIELDS.filter((f) => fields.includes(f.key))
    .map((f) => ({ key: f.key, node: f.render(lead) }))
    .filter((x) => x.node)
  if (shown.length === 0) return null
  return (
    <div className="mt-1.5 space-y-1">
      {shown.map((x) => (
        <div key={x.key}>{x.node}</div>
      ))}
    </div>
  )
}

export function KanbanFieldsMenu({
  fields,
  onToggle,
  onReset,
}: {
  fields: KanbanFieldKey[]
  onToggle: (key: KanbanFieldKey) => void
  onReset: () => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="rounded-lg border border-brand-line bg-white px-3 py-1.5 text-xs font-medium text-brand-carbon hover:bg-brand-cream"
      >
        Campos de la tarjeta ({fields.length})
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-20" onClick={() => setOpen(false)} />
          <div className="absolute left-0 z-30 mt-2 w-64 rounded-xl border border-brand-line bg-white p-3 shadow-lg">
            <p className="mb-2 text-xs text-brand-gray">Elegí qué se ve en cada tarjeta. El nombre siempre se muestra.</p>
            <div className="max-h-72 space-y-0.5 overflow-y-auto">
              {KANBAN_FIELDS.map((f) => (
                <label key={f.key} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-brand-cream">
                  <input type="checkbox" checked={fields.includes(f.key)} onChange={() => onToggle(f.key)} />
                  {f.label}
                </label>
              ))}
            </div>
            <button type="button" onClick={onReset} className="mt-2 text-xs text-brand-gray hover:text-brand-carbon hover:underline">
              Volver a lo predeterminado
            </button>
          </div>
        </>
      )}
    </div>
  )
}
