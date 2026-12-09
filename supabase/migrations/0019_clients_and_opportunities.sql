-- Clientes (actuales y ex) y oportunidades comerciales (propuestas con monto y etapa).
-- Se muestran en los workspaces con crm_mode = 'advanced' (piloto: Creative Center).

create table public.clients (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  lead_id uuid references public.leads(id) on delete set null,
  name text not null check (length(trim(name)) > 0),
  contact_name text,
  email text,
  phone text,
  website text,
  status text not null default 'activo' check (status in ('activo', 'pausado', 'ex')),
  since date,
  ended_on date,
  end_reason text,
  services text[] not null default '{}',
  monthly_fee numeric,
  fee_currency text not null default 'ARS' check (fee_currency in ('ARS', 'USD')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index clients_workspace_idx on public.clients (workspace_id, status);
create index clients_lead_idx on public.clients (lead_id);

create trigger clients_set_updated_at
  before update on public.clients
  for each row execute procedure public.set_updated_at();

alter table public.clients enable row level security;

create policy clients_select on public.clients
  for select using (public.is_master() or public.is_workspace_member(workspace_id));
create policy clients_insert on public.clients
  for insert with check (public.is_master() or public.is_workspace_member(workspace_id));
create policy clients_update on public.clients
  for update using (public.is_master() or public.is_workspace_member(workspace_id));
create policy clients_delete on public.clients
  for delete using (public.is_master() or public.is_workspace_admin(workspace_id));

create table public.opportunities (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  client_id uuid references public.clients(id) on delete cascade,
  lead_id uuid references public.leads(id) on delete cascade,
  title text not null check (length(trim(title)) > 0),
  service text,
  amount numeric,
  currency text not null default 'ARS' check (currency in ('ARS', 'USD')),
  recurring boolean not null default false,
  stage text not null default 'propuesta' check (stage in ('detectada', 'propuesta', 'negociacion', 'ganada', 'perdida')),
  expected_close date,
  proposal_url text,
  next_step text,
  lost_reason text,
  notes text,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint opportunities_target check (client_id is not null or lead_id is not null)
);

create index opportunities_workspace_idx on public.opportunities (workspace_id, stage);
create index opportunities_client_idx on public.opportunities (client_id);
create index opportunities_lead_idx on public.opportunities (lead_id);

create trigger opportunities_set_updated_at
  before update on public.opportunities
  for each row execute procedure public.set_updated_at();

alter table public.opportunities enable row level security;

create policy opportunities_select on public.opportunities
  for select using (public.is_master() or public.is_workspace_member(workspace_id));
create policy opportunities_insert on public.opportunities
  for insert with check (public.is_master() or public.is_workspace_member(workspace_id));
create policy opportunities_update on public.opportunities
  for update using (public.is_master() or public.is_workspace_member(workspace_id));
create policy opportunities_delete on public.opportunities
  for delete using (public.is_master() or public.is_workspace_admin(workspace_id));
