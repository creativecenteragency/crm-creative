import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useMarketingTags } from '../../hooks/useMarketing'
import TagInput from '../TagInput'
import type { Lead } from '../../types/database'

export default function LeadTags({ lead }: { lead: Lead }) {
  const queryClient = useQueryClient()
  const { data: tags = [] } = useMarketingTags(lead.workspace_id)
  const [value, setValue] = useState(lead.mkt_tags)

  async function change(next: string[]) {
    setValue(next)
    const { error } = await supabase.from('leads').update({ mkt_tags: next }).eq('id', lead.id)
    if (error) return window.alert(error.message)
    queryClient.invalidateQueries({ queryKey: ['leads', lead.workspace_id] })
    queryClient.invalidateQueries({ queryKey: ['audience', lead.workspace_id] })
  }

  return (
    <div className="space-y-1">
      <p className="text-xs font-semibold text-brand-carbon">Etiquetas de marketing</p>
      <TagInput value={value} onChange={change} suggestions={tags.map((t) => t.name)} placeholder="Tiendanube, Bazar…" />
      {lead.unsubscribed_at && <p className="text-xs text-red-600">Se dio de baja de los envíos de marketing.</p>}
    </div>
  )
}
