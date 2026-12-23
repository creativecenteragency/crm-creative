-- Marketing, etapa 1: biblioteca de recursos, envío individual con link propio y "responder a".
alter table public.workspaces add column reply_to text;
update public.workspaces set reply_to = 'hola@creativecenter.com.ar' where id = '952b7db3-f37d-47b4-8f31-d6b170189749';

create table public.resources (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  title text not null check (length(trim(title)) > 0),
  kind text not null default 'ebook' check (kind in ('ebook', 'brief', 'caso', 'novedad', 'presentacion', 'otro')),
  description text,
  tags text[] not null default '{}',
  url text not null check (url ~* '^https?://'),
  file_path text,
  email_subject text,
  email_body text,
  created_at timestamptz not null default now()
);
alter table public.resources enable row level security;
create policy resources_all on public.resources
  for all using (public.is_master() or public.is_workspace_member(workspace_id))
  with check (public.is_master() or public.is_workspace_member(workspace_id));

-- Cada envío tiene su propio link para saber si lo abrieron.
create table public.resource_sends (
  token uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  resource_id uuid not null references public.resources(id) on delete cascade,
  lead_id uuid not null references public.leads(id) on delete cascade,
  first_opened_at timestamptz,
  opens integer not null default 0,
  created_at timestamptz not null default now()
);
create index resource_sends_lead_idx on public.resource_sends (lead_id);
alter table public.resource_sends enable row level security;
create policy resource_sends_select on public.resource_sends
  for select using (public.is_master() or public.is_workspace_member(workspace_id));

alter table public.sent_files add column resource_send_id uuid references public.resource_sends(token) on delete set null;

create function public.open_resource(p_token uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare target text;
begin
  update public.resource_sends s set opens = s.opens + 1, first_opened_at = coalesce(s.first_opened_at, now())
    from public.resources r
   where s.token = p_token and r.id = s.resource_id
  returning r.url into target;
  return target;
end $$;
revoke all on function public.open_resource(uuid) from public;
grant execute on function public.open_resource(uuid) to anon, authenticated;

-- Archivos de la biblioteca: lectura pública por link, carga y borrado solo del equipo del espacio.
insert into storage.buckets (id, name, public) values ('resources', 'resources', true) on conflict (id) do nothing;
create policy resources_files_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'resources' and (public.is_master() or public.is_workspace_member(((storage.foldername(name))[1])::uuid)));
create policy resources_files_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'resources' and (public.is_master() or public.is_workspace_member(((storage.foldername(name))[1])::uuid)));
