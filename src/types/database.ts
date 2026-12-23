export type LeadStatus =
  | 'nuevo'
  | 'contactado'
  | 'reunion'
  | 'cotizado'
  | 'propuesta'
  | 'negociacion'
  | 'ganado'
  | 'perdido'
export type LeadRating = 'bueno' | 'regular' | 'malo'
export type FieldType = 'text' | 'textarea' | 'select' | 'checkbox'

// Nota: estos son `type` (no `interface`) a propósito — un `interface` con props
// requeridas no satisface el chequeo estructural `extends Record<string, unknown>`
// que usa internamente @supabase/postgrest-js, y todo el tipado de la tabla colapsa
// silenciosamente a `never`. Con `type` (object literal) sí funciona.
export type Workspace = {
  id: string
  name: string
  slug: string
  logo_url: string | null
  webhook_token: string
  // Fuente ACTIVA de leads de este cliente. Los históricos de la otra fuente
  // siguen en la misma tabla.
  lead_source: 'forminator' | 'kommo'
  // Etapas propias, en orden. null = las clásicas (ver lib/stages).
  stages: LeadStatus[] | null
  // 'basic' = ficha clásica; 'advanced' = ficha ampliada + línea de tiempo (piloto).
  crm_mode: 'basic' | 'advanced'
  field_mapping: Record<string, string>
  created_at: string
}

export type WorkspaceField = {
  id: string
  workspace_id: string
  key: string
  label: string
  field_type: FieldType
  options: string[] | null
  sort_order: number
  created_at: string
}

export type Profile = {
  id: string
  email: string | null
  full_name: string | null
  is_master: boolean
  created_at: string
  // Se refleja desde auth.users.last_sign_in_at vía trigger — null significa que
  // la persona nunca inició sesión (invitación pendiente), no que nunca fue invitada.
  last_sign_in_at: string | null
}

export type WorkspaceRole = 'admin' | 'member'

export type WorkspaceMember = {
  workspace_id: string
  user_id: string
  role: WorkspaceRole
  created_at: string
}

export type EmailTemplate = {
  id: string
  workspace_id: string
  slot: number
  name: string
  subject: string
  body: string
  updated_at: string
}

export type WorkspaceBranding = {
  workspace_id: string
  logo_url: string | null
  primary_color: string
  signature_name: string | null
  signature_role: string | null
  brand_name?: string | null
  secondary_color?: string | null
  website?: string | null
  about?: string | null
  services?: string | null
  contact_email?: string | null
  updated_at: string
}

export type SenderProfile = {
  workspace_id: string
  user_id: string
  full_name: string
  role_title: string | null
  photo_url: string | null
  email: string | null
  phone: string | null
  signature_text: string | null
  updated_at: string
}

export type LeadEmail = {
  id: string
  lead_id: string
  workspace_id: string
  template_slot: number | null
  subject: string
  body_html: string
  sent_by: string | null
  sent_at: string
}

export type PushSubscriptionRow = {
  id: string
  user_id: string
  workspace_id: string
  endpoint: string
  p256dh: string
  auth: string
  created_at: string
}

export type LeadProfile = {
  company?: string
  website?: string
  platform?: string
  owner?: string
  ad_budget?: string
  monthly_sales?: string
  needs?: string[]
  next_action?: string
}

export type LeadInteraction = {
  id: string
  lead_id: string
  workspace_id: string
  user_id: string | null
  kind: 'ingreso' | 'contacto' | 'respuesta' | 'reunion' | 'propuesta' | 'seguimiento' | 'otro'
  occurred_on: string
  channel: 'whatsapp' | 'email' | 'llamada' | 'reunion' | 'instagram' | 'linkedin' | 'otro' | null
  summary: string
  link: string | null
  source: string
  created_at: string
}

export type LeadNote = {
  id: string
  lead_id: string
  workspace_id: string
  user_id: string | null
  body: string
  source: string
  created_at: string
}

export type ClientStatus = 'activa' | 'recurrente' | 'en_trabajo' | 'finalizado' | 'no_activo' | 'baja'
export type ClientAudience = 'B2C' | 'B2B' | 'B2C/B2B'
export type Currency = 'ARS' | 'USD'

export type Client = {
  id: string
  workspace_id: string
  lead_id: string | null
  name: string
  contact_name: string | null
  email: string | null
  phone: string | null
  website: string | null
  status: ClientStatus
  since: string | null
  ended_on: string | null
  end_reason: string | null
  industries: string[]
  audience: ClientAudience | null
  // Servicios recurrentes (con fee) y proyectos puntuales (one shot).
  fee_services: string[]
  oneshot_services: string[]
  monthly_fee: number | null
  fee_currency: Currency
  notes: string | null
  created_at: string
  updated_at: string
}

export type OpportunityStage = 'detectada' | 'propuesta' | 'negociacion' | 'ganada' | 'perdida'

export type Opportunity = {
  id: string
  workspace_id: string
  client_id: string | null
  lead_id: string | null
  title: string
  service: string | null
  amount: number | null
  currency: Currency
  recurring: boolean
  stage: OpportunityStage
  expected_close: string | null
  proposal_url: string | null
  next_step: string | null
  lost_reason: string | null
  notes: string | null
  next_contact_at: string | null
  closed_at: string | null
  created_at: string
  updated_at: string
}

export type OpportunityInteraction = {
  id: string
  opportunity_id: string
  workspace_id: string
  user_id: string | null
  occurred_on: string
  channel: LeadInteraction['channel']
  summary: string
  source: string
  created_at: string
}

export type LeadCall = {
  id: string
  workspace_id: string
  external_id: string
  lead_id: string | null
  status: 'pendiente' | 'asignada' | 'descartada'
  kind: 'lead' | 'cliente'
  client_id: string | null
  title: string
  lead_name: string | null
  meeting_at: string
  note_url: string | null
  summary: string | null
  notes: string | null
  tasks: string[]
  participants: string[]
  attendee_emails: string[]
  next_contact: string | null
  created_at: string
}

export type SentFileKind = 'propuesta' | 'presupuesto' | 'presentacion' | 'archivo'

export type SentFile = {
  id: string
  workspace_id: string
  lead_id: string | null
  client_id: string | null
  title: string
  kind: SentFileKind
  url: string | null
  sent_on: string
  channel: string | null
  note: string | null
  user_id: string | null
  source: string
  resource_send_id: string | null
  created_at: string
}

export type ResourceKind = 'ebook' | 'brief' | 'caso' | 'video' | 'tutorial' | 'novedad' | 'presentacion' | 'otro'

export type Resource = {
  id: string
  workspace_id: string
  title: string
  kind: ResourceKind
  description: string | null
  tags: string[]
  url: string
  file_path: string | null
  email_subject: string | null
  email_body: string | null
  created_at: string
}

export type ResourceSend = {
  token: string
  workspace_id: string
  resource_id: string
  lead_id: string | null
  client_id: string | null
  first_opened_at: string | null
  opens: number
  created_at: string
}

export type LeadColumnConfig = { key: string; visible: boolean }

export type LeadsColumnPreferences = {
  user_id: string
  workspace_id: string
  columns: LeadColumnConfig[]
  view: LeadsView | null
  updated_at: string
}

// Filtros y orden de la tabla de leads que el usuario puede guardar como su vista.
export type TagCategory = 'plataforma' | 'rubro' | 'situacion' | 'interes'
export type MarketingTag = { id: string; workspace_id: string; name: string; category: TagCategory }
export type AudienceFilter = {
  lead_ids?: string[]
  client_ids?: string[]
  client_statuses?: string[]
  reasons?: string[]
  statuses?: string[]
  tags?: string[]
  exclude_tags?: string[]
  resource_id?: string
}
export type Campaign = {
  id: string
  workspace_id: string
  name: string
  resource_id: string | null
  subject: string
  body_html: string
  filter: AudienceFilter
  status: 'borrador' | 'enviando' | 'enviada'
  source: string
  sender_id?: string | null
  post_html?: string | null
  button_label?: string | null
  overrides?: Record<string, unknown>
  created_at: string
  sent_at: string | null
}
export type AudienceRow = { lead_id: string | null; client_id: string | null; name: string; email: string; status: string; lost_reason: string | null; mkt_tags: string[] }
export type CampaignRecipientStatus = {
  id: string
  campaign_id: string
  lead_id: string | null
  client_id: string | null
  name: string
  email: string
  status: string
  sent_at: string | null
  opened: boolean
  replied: boolean
  advanced: boolean
  unsubscribed: boolean
}

export type LostReason = 'sin_respuesta' | 'no_ahora' | 'precio' | 'otra_agencia' | 'no_califica' | 'cerro_no_contactar'

export type LeadsView = {
  recontact?: 'all' | 'si' | 'no' | 'sin_motivo'
  status: LeadStatus | 'all'
  rating: LeadRating | 'all'
  // 'all' o el nombre del origen (ver lib/origin).
  origin: string
  validity: 'all' | 'counts' | 'excluded'
  // Etiquetas de Kommo elegidas (selección múltiple; el lead entra si tiene alguna).
  tags?: string[]
  showSpam: boolean
  hideDuplicates: boolean
  sortKey: string
  sortDirection: 'asc' | 'desc'
  pageSize: number
}

export type Lead = {
  lost_reason: LostReason | null
  mkt_tags: string[]
  unsubscribed_at: string | null
  id: string
  workspace_id: string
  created_at: string
  updated_at: string
  first_name: string | null
  last_name: string | null
  email: string | null
  phone: string | null
  message: string | null
  inquiry_type: string | null
  extra: Record<string, string>
  source_url: string | null
  source_channel: string | null
  source_campaign_id: string | null
  landing_page: string | null
  status: LeadStatus
  rating: LeadRating | null
  is_spam: boolean
  next_contact_at: string | null
  // Solo para leads traídos por polling desde un CRM externo (hoy: Kommo,
  // solo Mercator). null en cualquier lead que entró por el webhook normal.
  external_source: string | null
  external_id: string | null
  // Origen con nombre cuando no es Forminator ni Kommo (ej. 'Carga manual').
  origin_label: string | null
  profile: LeadProfile
  // Etiquetas del CRM externo (Kommo). [] en leads que entraron por formulario.
  tags: string[]
  // Seguimiento de origen (Kommo): solo los leads que entraron desde la web lo traen.
  utm_source: string | null
  utm_medium: string | null
  utm_campaign: string | null
  utm_content: string | null
  utm_term: string | null
  referrer: string | null
}

export type KommoSyncState = {
  workspace_id: string
  last_updated_ts: number
  // Un lead de Kommo cuenta para métricas solo si tiene alguna de estas etiquetas.
  valid_tags: string[]
  last_synced_at: string | null
  last_result: { revisados: number; upserted: number; errors: string[]; tope_alcanzado: boolean } | null
  // Embudos y etapas de Kommo en su orden original (null hasta la primera sincronización nueva).
  pipelines: KommoPipeline[] | null
}

// type: 0 etapa normal, 1 entrada, 142 ganado, 143 perdido.
export type KommoStage = { id: number; name: string; sort: number; type: number }
export type KommoPipeline = { id: number; name: string; sort: number; stages: KommoStage[] }

// `Relationships: []` es una simplificación deliberada — no describimos las FKs al tipo,
// así que los `select('tabla(*)')` embebidos devuelven `any` en vez de tipado estricto.
// Los hooks que hacen esos joins castean el resultado explícitamente.
export type Database = {
  public: {
    Tables: {
      workspaces: {
        Row: Workspace
        Insert: Partial<Workspace> & { name: string; slug: string }
        Update: Partial<Workspace>
        Relationships: []
      }
      workspace_fields: {
        Row: WorkspaceField
        Insert: Partial<WorkspaceField> & { workspace_id: string; key: string; label: string; field_type: FieldType }
        Update: Partial<WorkspaceField>
        Relationships: []
      }
      profiles: {
        Row: Profile
        Insert: Partial<Profile> & { id: string }
        Update: Partial<Profile>
        Relationships: []
      }
      workspace_members: {
        Row: WorkspaceMember
        Insert: Partial<WorkspaceMember> & { workspace_id: string; user_id: string }
        Update: Partial<WorkspaceMember>
        Relationships: []
      }
      leads: {
        Row: Lead
        Insert: Partial<Lead> & { workspace_id: string }
        Update: Partial<Lead>
        Relationships: []
      }
      email_templates: {
        Row: EmailTemplate
        Insert: Partial<EmailTemplate> & { workspace_id: string; slot: number }
        Update: Partial<EmailTemplate>
        Relationships: []
      }
      workspace_branding: {
        Row: WorkspaceBranding
        Insert: Partial<WorkspaceBranding> & { workspace_id: string }
        Update: Partial<WorkspaceBranding>
        Relationships: []
      }
      kommo_sync_state: {
        Row: KommoSyncState
        Insert: Partial<KommoSyncState> & { workspace_id: string }
        Update: Partial<KommoSyncState>
        Relationships: []
      }
      lead_interactions: {
        Row: LeadInteraction
        Insert: Partial<LeadInteraction> & { lead_id: string; workspace_id: string; summary: string }
        Update: Partial<LeadInteraction>
        Relationships: []
      }
      clients: {
        Row: Client
        Insert: Partial<Client> & { workspace_id: string; name: string }
        Update: Partial<Client>
        Relationships: []
      }
      opportunities: {
        Row: Opportunity
        Insert: Partial<Opportunity> & { workspace_id: string; title: string }
        Update: Partial<Opportunity>
        Relationships: []
      }
      opportunity_interactions: {
        Row: OpportunityInteraction
        Insert: Partial<OpportunityInteraction> & { opportunity_id: string; workspace_id: string; summary: string }
        Update: Partial<OpportunityInteraction>
        Relationships: []
      }
      lead_calls: {
        Row: LeadCall
        Insert: Partial<LeadCall> & { workspace_id: string; external_id: string; title: string; meeting_at: string }
        Update: Partial<LeadCall>
        Relationships: []
      }
      sent_files: {
        Row: SentFile
        Insert: Partial<SentFile> & { workspace_id: string; title: string }
        Update: Partial<SentFile>
        Relationships: []
      }
      sender_profiles: {
        Row: SenderProfile
        Insert: Partial<SenderProfile> & { workspace_id: string; user_id: string; full_name: string }
        Update: Partial<SenderProfile>
        Relationships: []
      }
      marketing_tags: {
        Row: MarketingTag
        Insert: Partial<MarketingTag> & { workspace_id: string; name: string; category: TagCategory }
        Update: Partial<MarketingTag>
        Relationships: []
      }
      campaigns: {
        Row: Campaign
        Insert: Partial<Campaign> & { workspace_id: string; name: string; subject: string; body_html: string }
        Update: Partial<Campaign>
        Relationships: []
      }
      resources: {
        Row: Resource
        Insert: Partial<Resource> & { workspace_id: string; title: string; url: string }
        Update: Partial<Resource>
        Relationships: []
      }
      resource_sends: {
        Row: ResourceSend
        Insert: Partial<ResourceSend>
        Update: Partial<ResourceSend>
        Relationships: []
      }
      lead_notes: {
        Row: LeadNote
        Insert: Partial<LeadNote> & { lead_id: string; workspace_id: string; body: string }
        Update: Partial<LeadNote>
        Relationships: []
      }
      lead_emails: {
        Row: LeadEmail
        Insert: Partial<LeadEmail> & { lead_id: string; workspace_id: string; subject: string; body_html: string }
        Update: Partial<LeadEmail>
        Relationships: []
      }
      leads_column_preferences: {
        Row: LeadsColumnPreferences
        Insert: Partial<LeadsColumnPreferences> & { user_id: string; workspace_id: string }
        Update: Partial<LeadsColumnPreferences>
        Relationships: []
      }
      push_subscriptions: {
        Row: PushSubscriptionRow
        Insert: Partial<PushSubscriptionRow> & {
          user_id: string
          workspace_id: string
          endpoint: string
          p256dh: string
          auth: string
        }
        Update: Partial<PushSubscriptionRow>
        Relationships: []
      }
    }
    Views: Record<string, never>
    Functions: {
      campaign_audience: {
        Args: { p_workspace: string; p_filter: AudienceFilter }
        Returns: AudienceRow[]
      }
      campaign_recipient_status: {
        Args: { p_workspace: string }
        Returns: CampaignRecipientStatus[]
      }
      mark_campaign_reply: {
        Args: { p_recipient: string }
        Returns: boolean
      }
      tag_leads: {
        Args: { p_ids: string[]; p_add: string[]; p_remove: string[] }
        Returns: number
      }
      unsubscribe: {
        Args: { p_token: string }
        Returns: boolean
      }
      open_resource: {
        Args: { p_token: string }
        Returns: string | null
      }
      assign_lead_call: {
        Args: { p_call: string; p_lead: string }
        Returns: void
      }
      update_workspace_field_mapping: {
        Args: { p_workspace_id: string; p_field_mapping: Record<string, string> }
        Returns: void
      }
    }
  }
}
