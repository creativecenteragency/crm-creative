import { LOST_REASONS, lostReason } from '../lib/lostReasons'
import type { LostReason } from '../types/database'

export default function LostReasonField({ value, onChange }: { value: LostReason | null; onChange: (v: LostReason | null) => void }) {
  return (
    <div className="space-y-1">
      <label className="block text-xs font-medium text-slate-500">Motivo de pérdida</label>
      <select
        className="w-full rounded-md border border-brand-line bg-white px-3 py-2 text-sm"
        value={value ?? ''}
        onChange={(e) => onChange((e.target.value || null) as LostReason | null)}
      >
        <option value="">Sin indicar</option>
        {LOST_REASONS.map((r) => (
          <option key={r.value} value={r.value}>
            {r.label}
          </option>
        ))}
      </select>
      {value && <p className="text-xs text-slate-500">{lostReason(value)?.hint}</p>}
    </div>
  )
}

export function RecontactBadge({ reason }: { reason: LostReason | null }) {
  const r = lostReason(reason)
  if (!r) return null
  return (
    <span
      title={r.label}
      className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-medium ${r.recontact ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-700'}`}
    >
      {r.recontact ? 'Recontactable' : 'No contactar'}
    </span>
  )
}
