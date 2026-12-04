import type { LeadStatus, Workspace } from '../types/database'

export const DEFAULT_STAGES: LeadStatus[] = ['nuevo', 'contactado', 'cotizado', 'ganado', 'perdido']

// Orden global de avance, para ordenar la tabla por estado aunque los workspaces
// usen listas de etapas distintas.
export const STAGE_RANK: Record<LeadStatus, number> = {
  nuevo: 0,
  contactado: 1,
  reunion: 2,
  cotizado: 3,
  propuesta: 4,
  negociacion: 5,
  ganado: 6,
  perdido: 7,
}

// Etapas que usa un workspace. Si se pasan estados que ya tienen los leads y no
// están en la lista (ej. importados), se agregan para que no queden invisibles.
export function stagesFor(workspace: Workspace | null | undefined, present: LeadStatus[] = []): LeadStatus[] {
  const base = workspace?.stages?.length ? workspace.stages : DEFAULT_STAGES
  const extra = [...new Set(present)].filter((s) => !base.includes(s))
  if (extra.length === 0) return base
  return [...base, ...extra].sort((a, b) => STAGE_RANK[a] - STAGE_RANK[b])
}
