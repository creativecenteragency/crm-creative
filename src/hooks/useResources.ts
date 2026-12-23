import { useQuery } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import type { Resource, ResourceKind } from '../types/database'

export const RESOURCE_KINDS: Record<ResourceKind, string> = {
  ebook: 'Ebook',
  brief: 'Brief de servicios',
  caso: 'Caso de éxito',
  video: 'Video',
  tutorial: 'Tutorial',
  novedad: 'Novedad',
  presentacion: 'Presentación',
  otro: 'Otro',
}

export function useResources(workspaceId: string) {
  return useQuery({
    queryKey: ['resources', workspaceId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('resources')
        .select('*')
        .eq('workspace_id', workspaceId)
        .order('created_at', { ascending: false })
      if (error) throw error
      return data as Resource[]
    },
  })
}
