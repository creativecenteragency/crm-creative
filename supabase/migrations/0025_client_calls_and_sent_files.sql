-- Llamadas con clientes (misma tabla que las de leads) y registro de propuestas/archivos enviados.
alter table public.lead_calls
  add column kind text not null default 'lead' check (kind in ('lead', 'cliente')),
  add column client_id uuid references public.clients(id) on delete set null;
create index lead_calls_client_idx on public.lead_calls (client_id);

create function public.ingest_client_call(p_token text, p_call jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  ws uuid;
  c public.lead_calls;
  emails text[];
  domains text[];
  matches uuid[];
  how text := 'nombre';
begin
  select workspace_id into ws from public.integration_tokens where token = p_token;
  if ws is null then raise exception 'token inválido' using errcode = '28000'; end if;

  select * into c from public.lead_calls where workspace_id = ws and external_id = p_call->>'external_id';
  if found then return jsonb_build_object('status', c.status, 'client_id', c.client_id, 'repetida', true); end if;

  select coalesce(array_agg(distinct lower(trim(e))), '{}') into emails
    from jsonb_array_elements_text(coalesce(p_call->'attendee_emails', '[]'::jsonb)) e
   where lower(e) !~ '@creativecenter\.(com\.)?ar$' and lower(e) not in ('joha.jem@gmail.com', 'johajem@gmail.com');
  select coalesce(array_agg(distinct split_part(e, '@', 2)), '{}') into domains
    from unnest(emails) e where split_part(e, '@', 2) !~ '^(gmail|hotmail|outlook|yahoo|live|icloud)\.';

  insert into public.lead_calls (workspace_id, external_id, kind, title, lead_name, meeting_at, note_url, summary, notes, tasks, participants, attendee_emails)
  values (
    ws, p_call->>'external_id', 'cliente', p_call->>'title', p_call->>'client_name', (p_call->>'meeting_at')::timestamptz,
    p_call->>'note_url', p_call->>'summary', p_call->>'notes',
    array(select jsonb_array_elements_text(coalesce(p_call->'tasks', '[]'::jsonb))),
    array(select jsonb_array_elements_text(coalesce(p_call->'participants', '[]'::jsonb))),
    emails
  ) returning * into c;

  select coalesce(array_agg(id), '{}') into matches from public.clients
   where workspace_id = ws and public.norm_name(name) = public.norm_name(c.lead_name);
  if cardinality(matches) <> 1 then
    how := 'email';
    select coalesce(array_agg(id), '{}') into matches from public.clients
     where workspace_id = ws and lower(trim(email)) = any(emails);
  end if;
  if cardinality(matches) <> 1 then
    how := 'dominio';
    select coalesce(array_agg(distinct x.client_id), '{}') into matches from public.lead_calls x
     where x.workspace_id = ws and x.client_id is not null
       and exists (select 1 from unnest(x.attendee_emails) e where split_part(e, '@', 2) = any(domains));
  end if;
  if cardinality(matches) <> 1 then
    how := 'título';
    select coalesce(array_agg(id), '{}') into matches from public.clients
     where workspace_id = ws and length(name) >= 4 and position(public.norm_name(name) in public.norm_name(c.title)) > 0;
  end if;

  if cardinality(matches) = 1 then
    update public.lead_calls set client_id = matches[1], status = 'asignada' where id = c.id;
    return jsonb_build_object('status', 'asignada', 'client_id', matches[1], 'por', how);
  end if;
  return jsonb_build_object('status', 'pendiente', 'coincidencias', cardinality(matches));
end $$;
revoke all on function public.ingest_client_call(text, jsonb) from public;
grant execute on function public.ingest_client_call(text, jsonb) to anon;

create table public.sent_files (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  lead_id uuid references public.leads(id) on delete cascade,
  client_id uuid references public.clients(id) on delete cascade,
  title text not null check (length(trim(title)) > 0),
  kind text not null default 'propuesta' check (kind in ('propuesta', 'presupuesto', 'presentacion', 'archivo')),
  url text,
  sent_on date not null default (now() at time zone 'America/Argentina/Buenos_Aires')::date,
  channel text check (channel in ('whatsapp', 'email', 'llamada', 'reunion', 'instagram', 'linkedin', 'otro')),
  note text,
  user_id uuid default auth.uid(),
  source text not null default 'crm',
  created_at timestamptz not null default now(),
  check (num_nonnulls(lead_id, client_id) = 1)
);
create index sent_files_lead_idx on public.sent_files (lead_id);
create index sent_files_client_idx on public.sent_files (client_id);
alter table public.sent_files enable row level security;
create policy sent_files_select on public.sent_files
  for select using (public.is_master() or public.is_workspace_member(workspace_id));
create policy sent_files_insert on public.sent_files
  for insert with check (public.is_master() or public.is_workspace_member(workspace_id));
create policy sent_files_delete on public.sent_files
  for delete using (public.is_master() or user_id = auth.uid());

-- Un envío a un lead también queda en su historial.
create function public.sent_file_to_history()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if new.lead_id is not null then
    insert into public.lead_interactions (lead_id, workspace_id, kind, channel, occurred_on, summary, link, source)
    values (new.lead_id, new.workspace_id,
            case when new.kind in ('propuesta', 'presupuesto') then 'propuesta' else 'contacto' end,
            new.channel, new.sent_on, 'Enviado: ' || new.title || coalesce(E'\n' || new.note, ''), new.url, new.source);
  end if;
  return new;
end $$;
create trigger sent_files_history after insert on public.sent_files
  for each row execute procedure public.sent_file_to_history();
