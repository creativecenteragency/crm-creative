import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { TAG_CATEGORIES, useMarketingTags } from '../../hooks/useMarketing'
import type { MarketingTag, TagCategory } from '../../types/database'

export default function Tags({ workspaceId }: { workspaceId: string }) {
  const queryClient = useQueryClient()
  const { data: tags = [] } = useMarketingTags(workspaceId)
  const [name, setName] = useState('')
  const [category, setCategory] = useState<TagCategory>('interes')
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['marketing-tags', workspaceId] })

  async function add() {
    if (!name.trim()) return
    const { error } = await supabase.from('marketing_tags').insert({ workspace_id: workspaceId, name: name.trim(), category })
    if (error) return window.alert(error.code === '23505' ? 'Esa etiqueta ya existe.' : error.message)
    setName('')
    refresh()
  }

  async function remove(t: MarketingTag) {
    if (!window.confirm(`¿Eliminar la etiqueta "${t.name}"? Deja de usarse para armar grupos.`)) return
    await supabase.from('marketing_tags').delete().eq('id', t.id)
    refresh()
  }

  return (
    <div className="max-w-2xl space-y-4">
      <p className="text-sm text-brand-gray">
        Las mismas etiquetas describen a tus contactos y a tus recursos. Si un video lleva la etiqueta Shopify, el grupo para enviarlo es el de quienes usan Shopify.
      </p>
      <div className="flex flex-wrap gap-2">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nueva etiqueta" className="rounded-md border border-brand-line px-3 py-2 text-sm" />
        <select value={category} onChange={(e) => setCategory(e.target.value as TagCategory)} className="rounded-md border border-brand-line px-2 py-2 text-sm">
          {(Object.keys(TAG_CATEGORIES) as TagCategory[]).map((c) => (
            <option key={c} value={c}>
              {TAG_CATEGORIES[c]}
            </option>
          ))}
        </select>
        <button onClick={add} className="rounded-md bg-brand-orange px-4 py-2 text-sm font-semibold text-brand-carbon">
          Agregar
        </button>
      </div>
      {(Object.keys(TAG_CATEGORIES) as TagCategory[]).map((c) => (
        <div key={c}>
          <h3 className="text-xs font-semibold uppercase tracking-wide text-brand-gray">{TAG_CATEGORIES[c]}</h3>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {tags
              .filter((t) => t.category === c)
              .map((t) => (
                <span key={t.id} className="rounded-full border border-brand-line bg-white px-2.5 py-0.5 text-xs">
                  {t.name}{' '}
                  <button aria-label={`Eliminar ${t.name}`} onClick={() => remove(t)} className="text-slate-400 hover:text-red-500">
                    ✕
                  </button>
                </span>
              ))}
          </div>
        </div>
      ))}
    </div>
  )
}
