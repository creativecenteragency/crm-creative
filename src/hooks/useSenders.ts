import { useQuery } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import type { SenderProfile } from '../types/database'

export function useSenders(workspaceId: string | undefined) {
  return useQuery({
    queryKey: ['senders', workspaceId],
    enabled: !!workspaceId,
    queryFn: async () => {
      const { data, error } = await supabase.from('sender_profiles').select('*').eq('workspace_id', workspaceId!).order('full_name')
      if (error) throw error
      return data as SenderProfile[]
    },
  })
}
