-- Identidad institucional del workspace y firma por usuario.
alter table public.workspace_branding
  add column brand_name text,
  add column secondary_color text,
  add column website text,
  add column about text,
  add column services text,
  add column contact_email text;

create table public.sender_profiles (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  full_name text not null check (length(trim(full_name)) > 0),
  role_title text,
  photo_url text,
  email text,
  phone text,
  signature_text text,
  updated_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
alter table public.sender_profiles enable row level security;
create policy sender_profiles_select on public.sender_profiles
  for select using (public.is_master() or public.is_workspace_member(workspace_id));
create policy sender_profiles_own on public.sender_profiles
  for all using (user_id = auth.uid() and (public.is_master() or public.is_workspace_member(workspace_id)))
  with check (user_id = auth.uid() and (public.is_master() or public.is_workspace_member(workspace_id)));

alter table public.campaigns add column sender_id uuid references public.profiles(id) on delete set null default auth.uid();
update public.campaigns set sender_id = created_by;

-- Punto de partida para Creative (lo demás se completa desde la pantalla).
update public.workspace_branding
   set brand_name = 'Creative Center', website = 'https://www.creativecenter.com.ar', contact_email = 'hola@creativecenter.com.ar'
 where workspace_id = '952b7db3-f37d-47b4-8f31-d6b170189749';
insert into public.sender_profiles (workspace_id, user_id, full_name, role_title, email)
select b.workspace_id, u.id, b.signature_name, b.signature_role, u.email
  from public.workspace_branding b join auth.users u on u.email = 'ignacio@creativecenter.com.ar'
 where b.workspace_id = '952b7db3-f37d-47b4-8f31-d6b170189749' and b.signature_name is not null;
