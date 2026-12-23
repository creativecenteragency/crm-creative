import { useState } from 'react'
import { useParams } from 'react-router-dom'
import Audiences from '../components/marketing/Audiences'
import Campaigns from '../components/marketing/Campaigns'
import Tags from '../components/marketing/Tags'
import type { AudienceFilter } from '../types/database'

const TABS = [
  ['grupos', 'A quién enviar'],
  ['campanas', 'Campañas y resultados'],
  ['etiquetas', 'Etiquetas'],
] as const

export default function MarketingPage() {
  const { workspaceId } = useParams()
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('grupos')
  const [draftFilter, setDraftFilter] = useState<AudienceFilter | null>(null)

  return (
    <div className="space-y-4 p-4 sm:p-6">
      <h1 className="font-display text-2xl font-semibold text-brand-carbon">Marketing</h1>
      <div className="flex gap-4 overflow-x-auto border-b border-brand-line">
        {TABS.map(([id, label]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`whitespace-nowrap border-b-2 pb-2 text-sm font-medium ${tab === id ? 'border-brand-orange text-brand-carbon' : 'border-transparent text-brand-gray'}`}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === 'grupos' && (
        <Audiences
          workspaceId={workspaceId!}
          onCreate={(filter) => {
            setDraftFilter(filter)
            setTab('campanas')
          }}
        />
      )}
      {tab === 'campanas' && <Campaigns workspaceId={workspaceId!} draftFilter={draftFilter} onDraftClosed={() => setDraftFilter(null)} />}
      {tab === 'etiquetas' && <Tags workspaceId={workspaceId!} />}
    </div>
  )
}
