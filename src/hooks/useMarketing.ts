import { useQuery } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import type { AudienceFilter, Campaign, MarketingTag, TagCategory } from '../types/database'

export const TAG_CATEGORIES: Record<TagCategory, string> = {
  plataforma: 'Plataforma',
  rubro: 'Rubro',
  situacion: 'Situación',
  interes: 'Interés',
}

export function useMarketingTags(workspaceId: string) {
  return useQuery({
    queryKey: ['marketing-tags', workspaceId],
    queryFn: async () => {
      const { data, error } = await supabase.from('marketing_tags').select('*').eq('workspace_id', workspaceId).order('name')
      if (error) throw error
      return data as MarketingTag[]
    },
  })
}

export function useAudience(workspaceId: string, filter: AudienceFilter) {
  return useQuery({
    queryKey: ['audience', workspaceId, filter],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('campaign_audience', { p_workspace: workspaceId, p_filter: filter })
      if (error) throw error
      return data ?? []
    },
  })
}

export function useCampaigns(workspaceId: string) {
  return useQuery({
    queryKey: ['campaigns', workspaceId],
    queryFn: async () => {
      const { data, error } = await supabase.from('campaigns').select('*').eq('workspace_id', workspaceId).order('created_at', { ascending: false })
      if (error) throw error
      return data as Campaign[]
    },
  })
}

export function useRecipients(workspaceId: string) {
  return useQuery({
    queryKey: ['campaign-recipients', workspaceId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('campaign_recipient_status', { p_workspace: workspaceId })
      if (error) throw error
      return data ?? []
    },
  })
}
