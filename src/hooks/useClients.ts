import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import type { Client, Opportunity, OpportunityInteraction } from '../types/database'

export function useClients(workspaceId: string | undefined) {
  return useQuery({
    queryKey: ['clients', workspaceId],
    enabled: !!workspaceId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('clients')
        .select('*')
        .eq('workspace_id', workspaceId!)
        .order('name')
      if (error) throw error
      return data as Client[]
    },
  })
}

export function useOpportunities(workspaceId: string | undefined) {
  return useQuery({
    queryKey: ['opportunities', workspaceId],
    enabled: !!workspaceId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('opportunities')
        .select('*')
        .eq('workspace_id', workspaceId!)
        .order('created_at', { ascending: false })
      if (error) throw error
      return data as Opportunity[]
    },
  })
}

export function useSaveClient(workspaceId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (c: Partial<Client> & { id?: string; name: string }) => {
      const { id, ...rest } = c
      if (id) {
        const { error } = await supabase.from('clients').update(rest).eq('id', id)
        if (error) throw error
      } else {
        const { error } = await supabase.from('clients').insert({ ...rest, workspace_id: workspaceId })
        if (error) throw error
      }
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['clients', workspaceId] }),
  })
}

export function useDeleteClient(workspaceId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('clients').delete().eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['clients', workspaceId] })
      qc.invalidateQueries({ queryKey: ['opportunities', workspaceId] })
    },
  })
}

export function useSaveOpportunity(workspaceId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (o: Partial<Opportunity> & { id?: string; title: string }) => {
      const { id, ...rest } = o
      const closed = rest.stage === 'ganada' || rest.stage === 'perdida'
      const payload = { ...rest, ...(rest.stage ? { closed_at: closed ? new Date().toISOString() : null } : {}) }
      if (id) {
        const { error } = await supabase.from('opportunities').update(payload).eq('id', id)
        if (error) throw error
      } else {
        const { error } = await supabase.from('opportunities').insert({ ...payload, workspace_id: workspaceId })
        if (error) throw error
      }
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['opportunities', workspaceId] }),
  })
}

export function useDeleteOpportunity(workspaceId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('opportunities').delete().eq('id', id)
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['opportunities', workspaceId] }),
  })
}

export function formatMoney(amount: number | null | undefined, currency: string): string {
  if (amount == null) return '—'
  return (currency === 'USD' ? 'US$ ' : '$ ') + Math.round(amount).toLocaleString('es-AR')
}

export function useOpportunityInteractions(opportunityId: string | undefined) {
  return useQuery({
    queryKey: ['opportunity-interactions', opportunityId],
    enabled: !!opportunityId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('opportunity_interactions')
        .select('*')
        .eq('opportunity_id', opportunityId!)
        .order('occurred_on', { ascending: false })
        .order('created_at', { ascending: false })
      if (error) throw error
      return data as OpportunityInteraction[]
    },
  })
}

export function useAddOpportunityInteraction(workspaceId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (i: {
      opportunity_id: string
      summary: string
      channel: OpportunityInteraction['channel']
      occurred_on: string
    }) => {
      const { error } = await supabase.from('opportunity_interactions').insert({ ...i, workspace_id: workspaceId })
      if (error) throw error
    },
    onSuccess: (_d, i) => qc.invalidateQueries({ queryKey: ['opportunity-interactions', i.opportunity_id] }),
  })
}
