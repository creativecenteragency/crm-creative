import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useParams } from 'react-router-dom'
import {
  useBulkDeleteLeads,
  useBulkUpdateLeads,
  useLeads,
  RATING_LABELS,
  STATUS_LABELS,
} from '../hooks/useLeads'
import { useAuth } from '../context/AuthContext'
import { useEmailTemplates } from '../hooks/useEmailTemplates'
import { useWorkspaceBranding } from '../hooks/useWorkspaceBranding'
import { useMyWorkspaceRole, useWorkspace, useWorkspaceFields } from '../hooks/useAdmin'
import {
  useLeadsColumnPreferences,
  useLeadsView,
  useSaveLeadsView,
  useUpdateLeadsColumnPreferences,
} from '../hooks/useLeadsColumnPreferences'
import type { Lead, LeadColumnConfig, LeadRating, LeadStatus, LeadsView } from '../types/database'
import LeadFilterBar from '../components/LeadFilterBar'
import NewLeadModal from '../components/NewLeadModal'
import { STAGE_RANK, stagesFor } from '../lib/stages'
import { normalizeOriginFilter, originOf } from '../lib/origin'
import { RatingBadge, StatusBadge } from '../components/LeadBadges'
import { RecontactBadge } from '../components/LostReasonField'
import { LOST_REASONS, lostReason } from '../lib/lostReasons'
import type { LostReason } from '../types/database'
import LeadCard from '../components/LeadCard'
import LeadDrawer from '../components/LeadDrawer'
import QualityScore from '../components/QualityScore'
import WhatsAppButton from '../components/WhatsAppButton'
import { leadQualityScore } from '../lib/leadQuality'
import { duplicateLeadIds } from '../lib/duplicates'
import { leadCountsForMetrics } from '../lib/leadValidity'
import { useKommoSyncState } from '../hooks/useKommoSync'
import { useSenders } from '../hooks/useSenders'
import { ensureHtml, htmlToPlainText, renderTemplate, wrapBrandedEmail } from '../lib/emailTemplate'
import { supabase } from '../lib/supabase'

function addDays(n: number): string {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return d.toISOString().slice(0, 10)
}

function companyOf(lead: Lead): string | null {
  const extra = (lead.extra ?? {}) as Record<string, string>
  return lead.profile?.company ?? extra.Empresa ?? extra.empresa ?? null
}

function initialsOf(lead: Lead): string {
  const base = companyOf(lead) || `${lead.first_name ?? ''} ${lead.last_name ?? ''}`
  return (
    base
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase())
      .join('') || '·'
  )
}

function localToday(): string {
  return new Date().toLocaleDateString('en-CA')
}

type SortKey = 'created_at' | 'name' | 'contact' | 'inquiry_type' | 'source_channel' | 'quality' | 'status' | 'rating'

const RATING_RANK: Record<LeadRating, number> = { malo: 0, regular: 1, bueno: 2 }

function sortValue(lead: Lead, key: SortKey): string | number {
  switch (key) {
    case 'created_at':
      return new Date(lead.created_at).getTime()
    case 'name':
      return `${lead.first_name ?? ''} ${lead.last_name ?? ''}`.trim().toLowerCase()
    case 'contact':
      return (lead.email ?? '').toLowerCase()
    case 'inquiry_type':
      return (lead.inquiry_type ?? '').toLowerCase()
    case 'source_channel':
      return (lead.source_channel ?? '').toLowerCase()
    case 'quality':
      return leadQualityScore(lead)
    case 'status':
      return STAGE_RANK[lead.status]
    case 'rating':
      return lead.rating ? RATING_RANK[lead.rating] : -1
  }
}

const DEFAULT_VIEW: LeadsView = {
  status: 'all',
  rating: 'all',
  origin: 'all',
  validity: 'all',
  recontact: 'all',
  tags: [],
  showSpam: false,
  hideDuplicates: true,
  sortKey: 'created_at',
  sortDirection: 'desc',
  pageSize: 25,
}

// Datos de seguimiento de Kommo (solo los leads que entraron desde la web los traen).
const TRACKING_COLUMNS = [
  ['utm_source', 'UTM fuente'],
  ['utm_medium', 'UTM medio'],
  ['utm_campaign', 'UTM campaña'],
  ['utm_content', 'UTM contenido'],
  ['utm_term', 'UTM término'],
  ['referrer', 'Referrer'],
] as const
const TRACKING_KEYS: string[] = TRACKING_COLUMNS.map(([field]) => field)

const VIEW_KEYS = Object.keys(DEFAULT_VIEW) as (keyof LeadsView)[]

// Una vista guardada puede venir incompleta o de una versión anterior: se
// completa con los valores por defecto.
function normalizeView(v: Partial<LeadsView> | null | undefined): LeadsView {
  return { ...DEFAULT_VIEW, ...(v ?? {}) }
}

type ColumnDef = {
  key: string
  label: string
  sortKey?: SortKey
  cellClassName?: string
  render: (lead: Lead) => ReactNode
}

// Columnas base del CRM. Las columnas de "campos adicionales" (definidas por
// workspace en Ajustes/Configuración) se agregan dinámicamente más abajo con
// el prefijo "extra:" para no chocar con estas keys.
const CORE_COLUMNS: ColumnDef[] = [
  {
    key: 'created_at',
    label: 'Fecha',
    sortKey: 'created_at',
    cellClassName: 'whitespace-nowrap text-slate-500',
    render: (lead) => new Date(lead.created_at).toLocaleDateString('es-AR'),
  },
  {
    key: 'name',
    label: 'Nombre',
    sortKey: 'name',
    cellClassName: 'font-medium text-slate-800',
    render: (lead) => (
      <>
        {lead.first_name} {lead.last_name}
        {lead.is_spam && <span className="ml-2 text-xs text-red-500">spam</span>}
      </>
    ),
  },
  {
    key: 'contact',
    label: 'Contacto',
    sortKey: 'contact',
    cellClassName: 'text-slate-500',
    render: (lead) => (
      <>
        <div>{lead.email}</div>
        <div className="flex items-center gap-1.5">
          <span>{lead.phone}</span>
          <WhatsAppButton phone={lead.phone} />
        </div>
      </>
    ),
  },
  {
    key: 'inquiry_type',
    label: 'Consulta',
    sortKey: 'inquiry_type',
    cellClassName: 'text-slate-600',
    render: (lead) => lead.inquiry_type,
  },
  {
    key: 'source_channel',
    label: 'Fuente',
    sortKey: 'source_channel',
    cellClassName: 'text-slate-500',
    // Algunas fuentes son URLs de campaña con parámetros utm/fbclid larguísimos
    // (cientos de caracteres) que, sin tope, estiran toda la columna y empujan
    // el resto de la tabla fuera de pantalla. Se corta con "…" y el valor
    // completo queda disponible al pasar el mouse (title) o en el detalle del lead.
    render: (lead) =>
      lead.source_channel ? (
        <span className="block max-w-[220px] truncate" title={lead.source_channel}>
          {lead.source_channel}
        </span>
      ) : (
        '—'
      ),
  },
  {
    key: 'quality',
    label: 'Calidad',
    sortKey: 'quality',
    render: (lead) => <QualityScore score={leadQualityScore(lead)} />,
  },
  {
    key: 'status',
    label: 'Estado',
    sortKey: 'status',
    render: (lead) => (
      <span className="inline-flex flex-wrap items-center gap-1">
        <StatusBadge status={lead.status} />
        {lead.status === 'perdido' && <RecontactBadge reason={lead.lost_reason} />}
      </span>
    ),
  },
  {
    key: 'rating',
    label: 'Calificación',
    sortKey: 'rating',
    render: (lead) => <RatingBadge rating={lead.rating} />,
  },
  {
    key: 'next_contact',
    label: 'Próx. contacto',
    cellClassName: 'whitespace-nowrap',
    render: (lead) => {
      if (!lead.next_contact_at) return <span className="text-slate-300">—</span>
      const d = lead.next_contact_at.slice(0, 10)
      const closed = lead.status === 'ganado' || lead.status === 'perdido'
      const overdue = !closed && d < localToday()
      return (
        <span className={overdue ? 'font-medium text-red-600' : closed ? 'text-slate-400' : 'text-slate-600'}>
          {new Date(d + 'T12:00:00').toLocaleDateString('es-AR', { day: '2-digit', month: 'short' })}
          {overdue && ' · vencido'}
        </span>
      )
    },
  },
]

export default function LeadsPage() {
  const { workspaceId } = useParams()
  const { profile, session } = useAuth()
  const { role: myRole } = useMyWorkspaceRole(workspaceId)
  const canDelete = !!profile?.is_master || myRole === 'admin'
  const { data: leads, isLoading, error } = useLeads(workspaceId)
  const bulkUpdate = useBulkUpdateLeads(workspaceId)
  const bulkDelete = useBulkDeleteLeads(workspaceId)
  const { data: templates } = useEmailTemplates(workspaceId)
  const { data: branding } = useWorkspaceBranding(workspaceId)
  const { data: workspace } = useWorkspace(workspaceId)
  const { data: workspaceFields } = useWorkspaceFields(workspaceId)
  const { data: kommoState } = useKommoSyncState(workspaceId)
  const validTags = kommoState?.valid_tags
  const isKommoWorkspace = workspace?.lead_source === 'kommo'
  const { data: savedColumnConfig } = useLeadsColumnPreferences(workspaceId)
  const updateColumnPrefs = useUpdateLeadsColumnPreferences(workspaceId)
  const { data: savedView } = useLeadsView(workspaceId)
  const saveView = useSaveLeadsView(workspaceId)
  // Filtros, orden y tamaño de página viven juntos en `view` para poder guardarlos
  // como la vista del usuario. La búsqueda de texto y la página actual no se guardan.
  const { data: senders } = useSenders(workspaceId)
  const [view, setView] = useState<LeadsView>(DEFAULT_VIEW)
  const [useCustomPageSize, setUseCustomPageSize] = useState(false)
  const { status: statusFilter, rating: ratingFilter, origin: originFilter, validity: validityFilter } = view
  const { showSpam, hideDuplicates, pageSize } = view
  const sort = useMemo(
    () => ({ key: view.sortKey as SortKey, direction: view.sortDirection }),
    [view.sortKey, view.sortDirection]
  )
  function patchView(patch: Partial<LeadsView>) {
    setView((v) => ({ ...v, ...patch }))
  }
  const recontactFilter = view.recontact ?? 'all'
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<Lead | null>(null)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [bulkStatus, setBulkStatus] = useState<LeadStatus>('nuevo')
  const [bulkReason, setBulkReason] = useState<LostReason | ''>('')
  const [bulkRating, setBulkRating] = useState<LeadRating>('bueno')
  const [bulkTemplateSlot, setBulkTemplateSlot] = useState<number | null>(null)
  const [bulkEmailState, setBulkEmailState] = useState<'idle' | 'sending'>('idle')
  const [bulkEmailResult, setBulkEmailResult] = useState<string | null>(null)
  const [bulkFollowUpTargets, setBulkFollowUpTargets] = useState<string[] | null>(null)
  const [page, setPage] = useState(1)
  const [columnConfig, setColumnConfig] = useState<LeadColumnConfig[]>([])
  const [showColumnsMenu, setShowColumnsMenu] = useState(false)

  const customColumns = useMemo<ColumnDef[]>(
    () =>
      (workspaceFields ?? [])
        .filter((f) => f.key !== 'inquiry_type')
        .map((f) => ({
          key: `extra:${f.key}`,
          label: f.label,
          cellClassName: 'text-slate-600',
          render: (lead: Lead) => lead.extra?.[f.key] ?? '',
        })),
    [workspaceFields]
  )

  // Kommo trae los datos de otra forma que un formulario: en vez de campos propios
  // del form, el lead llega con etiquetas, embudo, etapa, CUIT, etc. (guardados en
  // extra). Solo se ofrecen esas columnas en workspaces cuya fuente activa es Kommo.
  const kommoColumns = useMemo<ColumnDef[]>(
    () =>
      isKommoWorkspace
        ? [
            ...['Etiquetas', 'Embudo', 'Etapa', 'CUIT', 'Empresa'].map((k) => ({
              key: 'extra:' + k,
              label: k,
              cellClassName: 'text-slate-600',
              render: (lead: Lead) => lead.extra?.[k] ?? '',
            })),
            ...TRACKING_COLUMNS.map(([field, label]) => ({
              key: field,
              label,
              cellClassName: 'text-slate-600',
              render: (lead: Lead) =>
                lead[field] ? (
                  <span className="block max-w-[200px] truncate" title={lead[field] ?? ''}>
                    {lead[field]}
                  </span>
                ) : (
                  '—'
                ),
            })),
          ]
        : [],
    [isKommoWorkspace]
  )

  // El nombre lleva la marca de los leads de Kommo que no cuentan para métricas.
  const coreColumns = useMemo<ColumnDef[]>(
    () =>
      CORE_COLUMNS.map((c) =>
        c.key === 'name'
          ? {
              ...c,
              render: (lead: Lead) => (
                <div className="flex items-center gap-3">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-carbon text-[11px] font-semibold text-brand-orange">
                    {initialsOf(lead)}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate">
                  {lead.first_name} {lead.last_name}
                  {lead.is_spam && <span className="ml-2 text-xs text-red-500">spam</span>}
                  {!leadCountsForMetrics(lead, validTags) && (
                    <span
                      className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800"
                      title={'Sin etiqueta válida (' + (validTags ?? []).join(', ') + '): no cuenta para métricas'}
                    >
                      no cuenta en métricas
                    </span>
                  )}
                    </div>
                    {companyOf(lead) && <div className="truncate text-xs font-normal text-slate-400">{companyOf(lead)}</div>}
                  </div>
                </div>
              ),
            }
          : c
      ),
    [validTags]
  )

  const availableColumns = useMemo(() => {
    const idx = coreColumns.findIndex((c) => c.key === 'source_channel')
    const core = [...coreColumns.slice(0, idx + 1), ...kommoColumns, ...coreColumns.slice(idx + 1)]
    return [...core, ...customColumns]
  }, [coreColumns, kommoColumns, customColumns])

  // Columnas por defecto según la fuente: con Kommo se ocultan las del formulario
  // (consulta y campos adicionales de Forminator), que en leads de Kommo van vacías.
  const defaultColumnConfig = useMemo<LeadColumnConfig[]>(
    () =>
      availableColumns.map((c) => ({
        key: c.key,
        // Las de seguimiento arrancan ocultas: solo el ~15% de los leads las trae.
        visible:
          !isKommoWorkspace ||
          (c.key !== 'inquiry_type' && !TRACKING_KEYS.includes(c.key) && !customColumns.some((cc) => cc.key === c.key)),
      })),
    [availableColumns, isKommoWorkspace, customColumns]
  )
  const columnByKey = useMemo(() => new Map(availableColumns.map((c) => [c.key, c])), [availableColumns])

  // Concilia la preferencia guardada del usuario con las columnas realmente
  // disponibles hoy: descarta keys que ya no existen (ej. un campo adicional
  // borrado) y agrega al final, visibles, las columnas nuevas que no estaban
  // guardadas todavía.
  useEffect(() => {
    if (savedColumnConfig === undefined) return
    const availableKeys = availableColumns.map((c) => c.key)
    const base = savedColumnConfig && savedColumnConfig.length > 0 ? savedColumnConfig : defaultColumnConfig
    const reconciled = base.filter((c) => availableKeys.includes(c.key))
    const missingKeys = availableKeys.filter((k) => !reconciled.some((c) => c.key === k))
    const visibleByDefault = new Map(defaultColumnConfig.map((c) => [c.key, c.visible]))
    setColumnConfig([...reconciled, ...missingKeys.map((k) => ({ key: k, visible: visibleByDefault.get(k) ?? true }))])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedColumnConfig, availableColumns, defaultColumnConfig])

  const visibleColumns = useMemo(
    () =>
      columnConfig
        .filter((c) => c.visible)
        .map((c) => columnByKey.get(c.key))
        .filter((c): c is ColumnDef => !!c),
    [columnConfig, columnByKey]
  )

  function persistColumnConfig(next: LeadColumnConfig[]) {
    setColumnConfig(next)
    updateColumnPrefs.mutate(next)
  }

  function toggleColumnVisible(key: string) {
    persistColumnConfig(columnConfig.map((c) => (c.key === key ? { ...c, visible: !c.visible } : c)))
  }

  function moveColumn(key: string, direction: -1 | 1) {
    const idx = columnConfig.findIndex((c) => c.key === key)
    const targetIdx = idx + direction
    if (idx === -1 || targetIdx < 0 || targetIdx >= columnConfig.length) return
    const next = [...columnConfig]
    ;[next[idx], next[targetIdx]] = [next[targetIdx], next[idx]]
    persistColumnConfig(next)
  }

  function toggleSort(key: SortKey) {
    setView((v) =>
      v.sortKey === key
        ? { ...v, sortDirection: v.sortDirection === 'asc' ? 'desc' : 'asc' }
        : { ...v, sortKey: key, sortDirection: 'asc' }
    )
  }

  // Al abrir la lista se aplica la vista guardada del usuario (una sola vez por cliente).
  const [appliedViewFor, setAppliedViewFor] = useState<string | null>(null)
  useEffect(() => {
    if (savedView === undefined || appliedViewFor === workspaceId) return
    const next = normalizeView(savedView)
    setView(next)
    setUseCustomPageSize(![10, 25, 50, 100].includes(next.pageSize))
    setAppliedViewFor(workspaceId ?? null)
  }, [savedView, appliedViewFor, workspaceId])

  // Cambios respecto de lo guardado (o de los valores por defecto si no hay vista guardada).
  const viewBaseline = normalizeView(savedView)
  const viewDirty = VIEW_KEYS.some((k) =>
    k === 'tags'
      ? [...(view.tags ?? [])].sort().join('\u0000') !== [...(viewBaseline.tags ?? [])].sort().join('\u0000')
      : view[k] !== viewBaseline[k]
  )

  // Etiquetas presentes en los leads (con cuántos las tienen), para el filtro múltiple.
  const availableTags = useMemo(() => {
    const counts = new Map<string, number>()
    for (const lead of leads ?? []) for (const t of lead.tags ?? []) counts.set(t, (counts.get(t) ?? 0) + 1)
    return [...counts.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
  }, [leads])
  const tagFilter = useMemo(() => new Set((view.tags ?? []).map((t) => t.toLowerCase())), [view.tags])

  const [showNewLead, setShowNewLead] = useState(false)
  const stages = useMemo(() => stagesFor(workspace, (leads ?? []).map((l) => l.status)), [workspace, leads])
  const availableOrigins = useMemo(() => [...new Set((leads ?? []).map(originOf))].sort(), [leads])

  const duplicateIds = useMemo(() => {
    // Mismo universo que Métricas: los que no cuentan para métricas no participan,
    // así uno nuevo sin etiqueta válida no oculta a uno válido con el mismo contacto.
    const counted = (leads ?? []).filter((lead) => !lead.is_spam && leadCountsForMetrics(lead, validTags))
    return duplicateLeadIds(counted)
  }, [leads, validTags])

  const filtered = useMemo(() => {
    if (!leads) return []
    const rows = leads.filter((lead) => {
      if (!showSpam && lead.is_spam) return false
      if (statusFilter !== 'all' && lead.status !== statusFilter) return false
      if (ratingFilter !== 'all' && lead.rating !== ratingFilter) return false
      if (originFilter !== 'all' && originOf(lead) !== normalizeOriginFilter(originFilter)) return false
      if (tagFilter.size > 0 && !(lead.tags ?? []).some((t) => tagFilter.has(t.toLowerCase()))) return false
      if (validityFilter !== 'all') {
        const counts = leadCountsForMetrics(lead, validTags)
        if (validityFilter === 'counts' && !counts) return false
        if (validityFilter === 'excluded' && counts) return false
      }
      if (recontactFilter !== 'all') {
        if (lead.status !== 'perdido') return false
        const r = lostReason(lead.lost_reason)
        if (recontactFilter === 'sin_motivo' ? r : !r || r.recontact !== (recontactFilter === 'si')) return false
      }
      if (hideDuplicates && duplicateIds.has(lead.id)) return false
      if (search) {
        const haystack = `${lead.first_name ?? ''} ${lead.last_name ?? ''} ${lead.email ?? ''} ${lead.phone ?? ''} ${lead.inquiry_type ?? ''} ${lead.extra?.company ?? ''} ${lead.source_channel ?? ''} ${lead.utm_campaign ?? ''} ${lead.utm_source ?? ''} ${lead.referrer ?? ''}`.toLowerCase()
        if (!haystack.includes(search.toLowerCase())) return false
      }
      return true
    })

    const dir = sort.direction === 'asc' ? 1 : -1
    return [...rows].sort((a, b) => {
      const av = sortValue(a, sort.key)
      const bv = sortValue(b, sort.key)
      if (av < bv) return -1 * dir
      if (av > bv) return 1 * dir
      return 0
    })
  }, [leads, statusFilter, recontactFilter, ratingFilter, originFilter, tagFilter, validityFilter, validTags, search, showSpam, hideDuplicates, duplicateIds, sort])

  // Si cambian los filtros, el orden o el tamaño de página, volvemos a la página 1
  // para no quedar mostrando una página vacía por accidente.
  useEffect(() => {
    setPage(1)
  }, [statusFilter, recontactFilter, ratingFilter, originFilter, tagFilter, validityFilter, search, showSpam, hideDuplicates, sort, pageSize])

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const currentPage = Math.min(page, totalPages)
  const paginated = useMemo(
    () => filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize),
    [filtered, currentPage, pageSize]
  )

  const allFilteredSelected = filtered.length > 0 && filtered.every((l) => selectedIds.has(l.id))

  function toggleOne(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function toggleAll() {
    setSelectedIds((prev) => {
      if (allFilteredSelected) return new Set()
      const next = new Set(prev)
      filtered.forEach((l) => next.add(l.id))
      return next
    })
  }

  async function applyBulk(changes: Partial<Pick<Lead, 'status' | 'rating' | 'is_spam' | 'lost_reason'>>) {
    await bulkUpdate.mutateAsync({ ids: [...selectedIds], changes })
    setSelectedIds(new Set())
  }

  async function handleBulkDelete() {
    const ok = window.confirm(
      `¿Eliminar ${selectedIds.size} lead${selectedIds.size === 1 ? '' : 's'}? Esta acción no se puede deshacer.`
    )
    if (!ok) return
    await bulkDelete.mutateAsync([...selectedIds])
    setSelectedIds(new Set())
  }

  const bulkTemplate = templates?.find((t) => t.slot === bulkTemplateSlot)

  async function handleBulkSendEmail() {
    if (!bulkTemplate) return
    const targets = (leads ?? []).filter((l) => selectedIds.has(l.id) && l.email)
    if (targets.length === 0) {
      setBulkEmailResult('Ninguno de los seleccionados tiene email.')
      return
    }
    setBulkEmailState('sending')
    setBulkEmailResult(null)
    const emails = targets.map((lead) => {
      const html = wrapBrandedEmail(ensureHtml(renderTemplate(bulkTemplate.body, lead)), branding, workspace?.name ?? '', senders?.find((s) => s.user_id === session?.user.id))
      return {
        to: lead.email!,
        subject: renderTemplate(bulkTemplate.subject, lead),
        html,
        text: htmlToPlainText(html),
        lead_id: lead.id,
        template_slot: bulkTemplate.slot,
      }
    })
    const { data, error } = await supabase.functions.invoke<{
      sent: number
      failed: number
      results: { to: string; lead_id?: string; ok: boolean }[]
    }>('send-lead-email', {
      body: { workspace_id: workspaceId, emails },
    })
    setBulkEmailState('idle')
    if (error) {
      setBulkEmailResult('Error al enviar.')
      return
    }
    setBulkEmailResult(`Enviados: ${data?.sent ?? 0}${data?.failed ? `, fallidos: ${data.failed}` : ''}.`)
    setSelectedIds(new Set())

    const sentLeadIds = (data?.results ?? []).filter((r) => r.ok && r.lead_id).map((r) => r.lead_id!)
    const toUpgrade = targets
      .filter((l) => sentLeadIds.includes(l.id) && l.status !== 'contactado' && l.status !== 'ganado' && l.status !== 'perdido')
      .map((l) => l.id)
    if (toUpgrade.length > 0) {
      await bulkUpdate.mutateAsync({ ids: toUpgrade, changes: { status: 'contactado' } })
    }
    if (sentLeadIds.length > 0) {
      setBulkFollowUpTargets(sentLeadIds)
    }
  }

  async function confirmBulkFollowUp(days: number) {
    if (!bulkFollowUpTargets) return
    await bulkUpdate.mutateAsync({ ids: bulkFollowUpTargets, changes: { next_contact_at: addDays(days) } })
    setBulkFollowUpTargets(null)
  }

  if (isLoading) return <div className="p-8 text-sm text-slate-500">Cargando leads…</div>
  if (error) return <div className="p-8 text-sm text-red-600">Error cargando leads.</div>

  const stageCounts = new Map<string, number>()
  let totalNonSpam = 0
  for (const l of leads ?? []) {
    if (l.is_spam) continue
    totalNonSpam++
    stageCounts.set(l.status, (stageCounts.get(l.status) ?? 0) + 1)
  }

  return (
    <div className="p-4 sm:p-6 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold text-brand-carbon">Leads</h1>
          <p className="text-sm text-brand-gray">
            {filtered.length === (leads?.length ?? 0) ? `${filtered.length} leads` : `${filtered.length} de ${leads?.length ?? 0} leads`}
          </p>
        </div>
        <div className="flex items-center gap-3">
          {canDelete && (
            <button
              type="button"
              onClick={() => setShowNewLead(true)}
              className="rounded-lg bg-brand-orange px-4 py-2 text-sm font-semibold text-brand-carbon shadow-sm hover:bg-brand-orange-dark"
            >
              + Nuevo lead
            </button>
          )}
        </div>
        {showNewLead && workspaceId && (
          <NewLeadModal workspaceId={workspaceId} stages={stagesFor(workspace)} onClose={() => setShowNewLead(false)} />
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <input
          placeholder="Buscar por nombre, email, consulta, empresa…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="rounded-lg border border-brand-line bg-white px-3.5 py-2 text-sm min-w-56 flex-1 max-w-md shadow-sm focus:border-brand-orange focus:outline-none focus:ring-2 focus:ring-brand-orange/30"
        />
        <div className="relative hidden md:block">
          <button
            type="button"
            onClick={() => setShowColumnsMenu((v) => !v)}
            className="rounded-lg border border-brand-line bg-white px-3.5 py-2 text-sm shadow-sm hover:bg-brand-cream"
          >
            Columnas
          </button>
          {showColumnsMenu && (
            <div className="absolute z-10 mt-1 w-72 rounded-md border border-brand-line bg-white p-2 shadow-lg">
              <div className="max-h-80 overflow-y-auto space-y-0.5">
                {columnConfig.map((c, i) => {
                  const col = columnByKey.get(c.key)
                  if (!col) return null
                  return (
                    <div key={c.key} className="flex items-center gap-2 px-1.5 py-1 rounded hover:bg-brand-cream">
                      <input
                        type="checkbox"
                        checked={c.visible}
                        onChange={() => toggleColumnVisible(c.key)}
                        className="shrink-0"
                      />
                      <span className="flex-1 text-sm text-slate-700 truncate">{col.label}</span>
                      <button
                        type="button"
                        onClick={() => moveColumn(c.key, -1)}
                        disabled={i === 0}
                        className="text-xs text-brand-gray hover:text-brand-carbon disabled:opacity-30"
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        onClick={() => moveColumn(c.key, 1)}
                        disabled={i === columnConfig.length - 1}
                        className="text-xs text-brand-gray hover:text-brand-carbon disabled:opacity-30"
                      >
                        ↓
                      </button>
                    </div>
                  )
                })}
              </div>
              <button
                type="button"
                onClick={() => persistColumnConfig(defaultColumnConfig)}
                className="mt-2 w-full rounded-md border border-brand-line px-3 py-1 text-sm text-brand-gray hover:bg-brand-cream"
              >
                Restaurar columnas por defecto
              </button>
              <button
                type="button"
                onClick={() => setShowColumnsMenu(false)}
                className="mt-2 w-full rounded-md border border-brand-line px-3 py-1 text-sm hover:bg-brand-cream"
              >
                Listo
              </button>
            </div>
          )}
        </div>

      </div>

      <div className="-mx-1 flex gap-1 overflow-x-auto border-b border-brand-line px-1">
        {[{ key: 'all' as const, label: 'Todos', n: totalNonSpam }, ...stages.map((s) => ({ key: s, label: STATUS_LABELS[s], n: stageCounts.get(s) ?? 0 }))].map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => patchView({ status: t.key })}
            className={`-mb-px flex items-center gap-2 whitespace-nowrap border-b-2 px-3.5 py-2 text-sm font-medium transition-colors ${
              statusFilter === t.key ? 'border-brand-orange text-brand-carbon' : 'border-transparent text-brand-gray hover:text-brand-carbon'
            }`}
          >
            {t.label}
            <span className={`rounded-full px-1.5 text-xs ${statusFilter === t.key ? 'bg-brand-orange/20 text-brand-carbon' : 'bg-slate-100 text-slate-500'}`}>{t.n}</span>
          </button>
        ))}
      </div>

      <LeadFilterBar
        view={view}
        onChange={patchView}
        showValidity={!!kommoState}
        stages={stages}
        availableOrigins={availableOrigins}
        availableTags={availableTags}
        duplicateCount={duplicateIds.size}
        customPageSize={useCustomPageSize}
        onCustomPageSize={setUseCustomPageSize}
        saved={!!savedView}
        dirty={viewDirty}
        saving={saveView.isPending}
        onSave={() => saveView.mutate(view)}
        onReset={() => {
          setView(DEFAULT_VIEW)
          setUseCustomPageSize(false)
          if (savedView) saveView.mutate(null)
        }}
      />

      {selectedIds.size > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-brand-orange bg-brand-cream px-4 py-2.5 text-sm">
          <span className="font-medium text-brand-carbon">{selectedIds.size} seleccionados</span>

          <div className="flex flex-wrap items-center gap-1.5">
            {bulkStatus === 'perdido' && (
              <select
                value={bulkReason}
                onChange={(e) => setBulkReason(e.target.value as LostReason | '')}
                className="order-1 rounded-md border border-brand-line px-2 py-1 text-sm"
              >
                <option value="">Motivo de pérdida…</option>
                {LOST_REASONS.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </select>
            )}
            <select
              value={bulkStatus}
              onChange={(e) => setBulkStatus(e.target.value as LeadStatus)}
              className="rounded-md border border-brand-line px-2 py-1 text-sm"
            >
              {stages.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABELS[s]}
                </option>
              ))}
            </select>
            <button
              onClick={() =>
                applyBulk({ status: bulkStatus, ...(bulkStatus === 'perdido' && bulkReason ? { lost_reason: bulkReason } : {}) })
              }
              disabled={bulkUpdate.isPending}
              className="rounded-md border border-brand-line px-3 py-1 text-sm hover:bg-white disabled:opacity-50"
            >
              Cambiar estado
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <select
              value={bulkRating}
              onChange={(e) => setBulkRating(e.target.value as LeadRating)}
              className="rounded-md border border-brand-line px-2 py-1 text-sm"
            >
              {Object.entries(RATING_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <button
              onClick={() => applyBulk({ rating: bulkRating })}
              disabled={bulkUpdate.isPending}
              className="rounded-md border border-brand-line px-3 py-1 text-sm hover:bg-white disabled:opacity-50"
            >
              Calificar
            </button>
          </div>

          <button
            onClick={() => applyBulk({ is_spam: true })}
            disabled={bulkUpdate.isPending}
            className="rounded-md border border-brand-line px-3 py-1 text-sm hover:bg-white disabled:opacity-50"
          >
            Marcar spam
          </button>
          <button
            onClick={() => applyBulk({ is_spam: false })}
            disabled={bulkUpdate.isPending}
            className="rounded-md border border-brand-line px-3 py-1 text-sm hover:bg-white disabled:opacity-50"
          >
            Quitar de spam
          </button>

          {templates && templates.length > 0 && (
            <div className="flex items-center gap-1.5">
              <select
                value={bulkTemplateSlot ?? ''}
                onChange={(e) => setBulkTemplateSlot(e.target.value ? Number(e.target.value) : null)}
                className="rounded-md border border-brand-line px-2 py-1 text-sm"
              >
                <option value="">Elegí plantilla…</option>
                {templates.map((t) => (
                  <option key={t.slot} value={t.slot}>
                    {t.name || `Plantilla ${t.slot}`}
                  </option>
                ))}
              </select>
              <button
                onClick={handleBulkSendEmail}
                disabled={!bulkTemplate || bulkEmailState === 'sending'}
                className="rounded-md border border-brand-line px-3 py-1 text-sm hover:bg-white disabled:opacity-50"
              >
                {bulkEmailState === 'sending' ? 'Enviando…' : 'Enviar email'}
              </button>
            </div>
          )}

          {canDelete && (
            <button
              onClick={handleBulkDelete}
              disabled={bulkDelete.isPending}
              className="rounded-md border border-red-200 text-red-600 px-3 py-1 text-sm hover:bg-red-50 disabled:opacity-50"
            >
              {bulkDelete.isPending ? 'Eliminando…' : 'Eliminar'}
            </button>
          )}

          <button
            onClick={() => setSelectedIds(new Set())}
            className="ml-auto text-sm text-brand-gray hover:text-brand-carbon"
          >
            Cancelar
          </button>
        </div>
      )}
      {bulkEmailResult && <p className="text-sm text-brand-gray">{bulkEmailResult}</p>}

      {bulkFollowUpTargets && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-brand-orange bg-brand-cream px-4 py-2.5 text-sm">
          <span className="text-brand-carbon">
            {bulkFollowUpTargets.length} marcados como Contactado. ¿Programamos un seguimiento?
          </span>
          <button
            onClick={() => confirmBulkFollowUp(1)}
            className="rounded-md border border-brand-line px-3 py-1 text-sm hover:bg-white"
          >
            Mañana
          </button>
          <button
            onClick={() => confirmBulkFollowUp(3)}
            className="rounded-md border border-brand-line px-3 py-1 text-sm hover:bg-white"
          >
            +3 días
          </button>
          <button
            onClick={() => confirmBulkFollowUp(7)}
            className="rounded-md border border-brand-line px-3 py-1 text-sm hover:bg-white"
          >
            +7 días
          </button>
          <button
            onClick={() => setBulkFollowUpTargets(null)}
            className="ml-auto text-sm text-brand-gray hover:text-brand-carbon"
          >
            No, gracias
          </button>
        </div>
      )}

      <div className="hidden md:block overflow-x-auto rounded-xl border border-brand-line bg-white shadow-sm">
        <table className="w-full text-sm">
          <thead className="bg-brand-cream/70 text-left text-[11px] font-semibold uppercase tracking-wider text-brand-gray">
            <tr>
              <th className="px-4 py-2.5 w-8">
                <input type="checkbox" checked={allFilteredSelected} onChange={toggleAll} />
              </th>
              {visibleColumns.map((col) => (
                <th
                  key={col.key}
                  onClick={col.sortKey ? () => toggleSort(col.sortKey!) : undefined}
                  className={`px-4 py-2.5 ${col.sortKey ? 'cursor-pointer select-none hover:text-brand-carbon' : ''}`}
                >
                  <span className="inline-flex items-center gap-1">
                    {col.label}
                    {col.sortKey && sort.key === col.sortKey && (
                      <span className="text-brand-orange">{sort.direction === 'asc' ? '↑' : '↓'}</span>
                    )}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {paginated.map((lead) => (
              <tr
                key={lead.id}
                onClick={() => setSelected(lead)}
                className="cursor-pointer transition-colors hover:bg-brand-cream/50"
              >
                <td className="px-4 py-2.5" onClick={(e) => e.stopPropagation()}>
                  <input type="checkbox" checked={selectedIds.has(lead.id)} onChange={() => toggleOne(lead.id)} />
                </td>
                {visibleColumns.map((col) => (
                  <td key={col.key} className={`px-4 py-3 ${col.cellClassName ?? ''}`}>
                    {col.render(lead)}
                  </td>
                ))}
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={visibleColumns.length + 1} className="px-4 py-8 text-center text-slate-400">
                  No hay leads que coincidan con el filtro.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="space-y-2 md:hidden">
        {paginated.map((lead) => (
          <LeadCard
            key={lead.id}
            lead={lead}
            selected={selectedIds.has(lead.id)}
            onToggleSelect={toggleOne}
            onClick={() => setSelected(lead)}
          />
        ))}
        {filtered.length === 0 && (
          <p className="px-4 py-8 text-center text-slate-400 text-sm">No hay leads que coincidan con el filtro.</p>
        )}
      </div>

      {filtered.length > 0 && (
        <div className="flex items-center justify-between px-1 text-sm text-brand-gray">
          <span>
            Mostrando {(currentPage - 1) * pageSize + 1}–{Math.min(currentPage * pageSize, filtered.length)} de{' '}
            {filtered.length}
          </span>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={currentPage <= 1}
              className="rounded-md border border-brand-line px-3 py-1 text-sm hover:bg-brand-cream disabled:opacity-40"
            >
              Anterior
            </button>
            <span>
              Página {currentPage} de {totalPages}
            </span>
            <button
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={currentPage >= totalPages}
              className="rounded-md border border-brand-line px-3 py-1 text-sm hover:bg-brand-cream disabled:opacity-40"
            >
              Siguiente
            </button>
          </div>
        </div>
      )}

      {selected && <LeadDrawer lead={selected} onClose={() => setSelected(null)} />}
    </div>
  )
}
