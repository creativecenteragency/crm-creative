-- Seguimiento de oportunidades: próximo contacto e historial de interacciones.

alter table public.opportunities add column next_contact_at date;

create table public.opportunity_interactions (
  id uuid primary key default gen_random_uuid(),
  opportunity_id uuid not null references public.opportunities(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid default auth.uid(),
  occurred_on date not null default ((now() at time zone 'America/Argentina/Buenos_Aires')::date),
  channel text check (channel in ('whatsapp', 'email', 'llamada', 'reunion', 'instagram', 'linkedin', 'otro')),
  summary text not null check (length(trim(summary)) > 0),
  source text not null default 'crm',
  created_at timestamptz not null default now()
);

create index opportunity_interactions_opp_idx on public.opportunity_interactions (opportunity_id, occurred_on desc);

alter table public.opportunity_interactions enable row level security;

create policy opp_interactions_select on public.opportunity_interactions
  for select using (public.is_master() or public.is_workspace_member(workspace_id));
create policy opp_interactions_insert on public.opportunity_interactions
  for insert with check (public.is_master() or public.is_workspace_member(workspace_id));
create policy opp_interactions_delete on public.opportunity_interactions
  for delete using (public.is_master() or user_id = auth.uid());
