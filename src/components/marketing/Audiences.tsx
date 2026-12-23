import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useAudience, useMarketingTags } from '../../hooks/useMarketing'
import { useResources } from '../../hooks/useResources'
import { lostReason } from '../../lib/lostReasons'
import type { AudienceFilter } from '../../types/database'
import AudiencePicker from './AudiencePicker'

const GROUPS: { label: string; filter: AudienceFilter }[] = [
  { label: 'Todos los contactables', filter: {} },
  { label: 'Descargaron el ebook', filter: { tags: ['Descargó ebook 50 tests'] } },
  { label: 'Nunca respondieron', filter: { reasons: ['sin_respuesta'] } },
  { label: 'No ahora', filter: { reasons: ['no_ahora'] } },
  { label: 'Precio', filter: { reasons: ['precio'] } },
  { label: 'Tiendanube', filter: { tags: ['Tiendanube'] } },
  { label: 'Bazar', filter: { tags: ['Bazar'] } },
  { label: 'No venden online', filter: { tags: ['Todavía no vende online'] } },
]

function GroupCard({ workspaceId, label, filter, onPick }: { workspaceId: string; label: string; filter: AudienceFilter; onPick: () => void }) {
  const { data } = useAudience(workspaceId, filter)
  return (
    <button type="button" onClick={onPick} className="rounded-xl border border-brand-line bg-white p-3 text-left shadow-sm hover:border-brand-orange">
      <p className="font-display text-2xl font-semibold text-brand-carbon">{data?.length ?? '…'}</p>
      <p className="text-xs text-brand-gray">{label}</p>
    </button>
  )
}

export default function Audiences({ workspaceId, onCreate }: { workspaceId: string; onCreate: (filter: AudienceFilter) => void }) {
  const queryClient = useQueryClient()
  const [filter, setFilter] = useState<AudienceFilter>({})
  const [selected, setSelected] = useState<string[]>([])
  const [tag, setTag] = useState('')
  const { data: tags = [] } = useMarketingTags(workspaceId)
  const { data: resources = [] } = useResources(workspaceId)
  const { data: people = [], isLoading, error } = useAudience(workspaceId, filter)
  const { data: sends = [] } = useQuery({
    queryKey: ['resource-sends-all', workspaceId],
    queryFn: async () => {
      const { data, error } = await supabase.from('resource_sends').select('*').eq('workspace_id', workspaceId)
      if (error) throw error
      return data
    },
  })

  const received = (leadId: string) =>
    [...new Set(sends.filter((s) => s.lead_id === leadId).map((s) => resources.find((r) => r.id === s.resource_id)?.title))].filter(Boolean).join(', ')

  async function apply(add: boolean) {
    if (!tag || selected.length === 0) return
    const { error } = await supabase.rpc('tag_leads', { p_ids: selected, p_add: add ? [tag] : [], p_remove: add ? [] : [tag] })
    if (error) return window.alert(error.message)
    setSelected([])
    queryClient.invalidateQueries({ queryKey: ['audience', workspaceId] })
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {GROUPS.map((g) => (
          <GroupCard key={g.label} workspaceId={workspaceId} label={g.label} filter={g.filter} onPick={() => setFilter(g.filter)} />
        ))}
      </div>
      <AudiencePicker value={filter} onChange={setFilter} tags={tags} />

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold text-brand-carbon">{people.length} contactos</span>
        <button
          onClick={() => onCreate(filter)}
          disabled={people.length === 0}
          className="rounded-md bg-brand-orange px-3 py-1.5 text-xs font-semibold text-brand-carbon disabled:opacity-40"
        >
          Crear campaña para este grupo
        </button>
        {selected.length > 0 && (
          <span className="ml-auto flex flex-wrap items-center gap-2 text-xs">
            {selected.length} elegidos
            <select value={tag} onChange={(e) => setTag(e.target.value)} className="rounded-md border border-brand-line px-2 py-1">
              <option value="">Etiqueta…</option>
              {tags.map((t) => (
                <option key={t.id} value={t.name}>
                  {t.name}
                </option>
              ))}
            </select>
            <button onClick={() => apply(true)} className="rounded-md border border-brand-line px-2 py-1">
              Poner
            </button>
            <button onClick={() => apply(false)} className="rounded-md border border-brand-line px-2 py-1">
              Quitar
            </button>
          </span>
        )}
      </div>

      {isLoading && <p className="text-sm text-slate-500">Cargando…</p>}
      {error && <p className="text-sm text-red-600">No se pudo cargar el grupo.</p>}
      <div className="overflow-x-auto rounded-xl border border-brand-line bg-white">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-brand-gray">
            <tr>
              <th className="p-2">
                <input
                  type="checkbox"
                  aria-label="Elegir todos"
                  checked={people.length > 0 && selected.length === people.length}
                  onChange={(e) => setSelected(e.target.checked ? people.map((p) => p.lead_id!) : [])}
                />
              </th>
              <th className="p-2">Contacto</th>
              <th className="p-2">Motivo</th>
              <th className="p-2">Etiquetas</th>
              <th className="p-2">Ya recibió</th>
            </tr>
          </thead>
          <tbody>
            {people.map((p) => (
              <tr key={p.lead_id!} className="border-t border-brand-line">
                <td className="p-2">
                  <input
                    type="checkbox"
                    aria-label={`Elegir ${p.name}`}
                    checked={selected.includes(p.lead_id!)}
                    onChange={() => setSelected((s) => (s.includes(p.lead_id!) ? s.filter((x) => x !== p.lead_id!) : [...s, p.lead_id!]))}
                  />
                </td>
                <td className="p-2">
                  <p className="font-medium text-brand-carbon">{p.name || 'Sin nombre'}</p>
                  <p className="text-xs text-slate-400">{p.email}</p>
                </td>
                <td className="p-2 text-xs">{lostReason(p.lost_reason)?.label ?? p.status}</td>
                <td className="p-2 text-xs">{p.mkt_tags.join(', ')}</td>
                <td className="p-2 text-xs">{received(p.lead_id!)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
