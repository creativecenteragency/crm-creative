-- CRM avanzado (piloto en Creative Center): ficha ampliada por lead + línea de tiempo.
-- crm_mode = 'basic' deja todo como estaba; 'advanced' muestra la ficha completa.

alter table public.workspaces
  add column crm_mode text not null default 'basic' check (crm_mode in ('basic', 'advanced'));

-- Datos de la ficha avanzada: company, website, platform, ad_budget, monthly_sales,
-- needs (lista), next_action, owner. Es jsonb para poder sumar campos sin migrar.
alter table public.leads
  add column profile jsonb not null default '{}'::jsonb;

create table public.lead_interactions (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.leads(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete set null default auth.uid(),
  kind text not null default 'otro'
    check (kind in ('ingreso', 'contacto', 'respuesta', 'reunion', 'propuesta', 'seguimiento', 'otro')),
  occurred_on date not null default current_date,
  summary text not null check (length(trim(summary)) > 0),
  link text,
  source text not null default 'crm',
  created_at timestamptz not null default now()
);

create index lead_interactions_lead_idx on public.lead_interactions (lead_id, occurred_on desc, created_at desc);

alter table public.lead_interactions enable row level security;

create policy lead_interactions_select on public.lead_interactions
  for select using (public.is_master() or public.is_workspace_member(workspace_id));

create policy lead_interactions_insert on public.lead_interactions
  for insert with check (public.is_master() or public.is_workspace_member(workspace_id));

create policy lead_interactions_delete on public.lead_interactions
  for delete using (public.is_master() or user_id = auth.uid());

-- Piloto: solo Creative Center.
update public.workspaces set crm_mode = 'advanced' where id = '952b7db3-f37d-47b4-8f31-d6b170189749';
