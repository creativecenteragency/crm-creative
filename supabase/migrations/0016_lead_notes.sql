-- Notas por lead: historial de lo conversado / hecho. Se cargan desde el CRM o
-- conversando con ChatGPT/Claude a través del conector MCP (source indica cuál).

create table public.lead_notes (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.leads(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete set null default auth.uid(),
  body text not null check (length(trim(body)) > 0),
  source text not null default 'crm',
  created_at timestamptz not null default now()
);

create index lead_notes_lead_idx on public.lead_notes (lead_id, created_at desc);

alter table public.lead_notes enable row level security;

create policy lead_notes_select on public.lead_notes
  for select using (public.is_master() or public.is_workspace_member(workspace_id));

create policy lead_notes_insert on public.lead_notes
  for insert with check (public.is_master() or public.is_workspace_member(workspace_id));

create policy lead_notes_delete on public.lead_notes
  for delete using (public.is_master() or user_id = auth.uid());
