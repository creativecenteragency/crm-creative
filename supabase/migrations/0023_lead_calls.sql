-- Llamadas con leads que manda la rutina de Granola. Si la llamada matchea con un solo lead
-- se suma a su historial; si no, queda "pendiente" y se asigna a mano desde la pantalla Hoy.
-- No se crean leads automáticamente.

create table public.integration_tokens (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  token text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  created_at timestamptz not null default now()
);
-- Sin políticas: nadie la lee desde la app; solo las funciones de abajo y el panel de Supabase.
alter table public.integration_tokens enable row level security;

create table public.lead_calls (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  external_id text not null,
  lead_id uuid references public.leads(id) on delete set null,
  status text not null default 'pendiente' check (status in ('pendiente', 'asignada', 'descartada')),
  title text not null,
  lead_name text,
  meeting_at timestamptz not null,
  note_url text,
  summary text,
  tasks text[] not null default '{}',
  participants text[] not null default '{}',
  attendee_emails text[] not null default '{}',
  next_contact date,
  created_at timestamptz not null default now(),
  unique (workspace_id, external_id)
);
create index lead_calls_status_idx on public.lead_calls (workspace_id, status);
alter table public.lead_calls enable row level security;
create policy lead_calls_select on public.lead_calls
  for select using (public.is_master() or public.is_workspace_member(workspace_id));
create policy lead_calls_update on public.lead_calls
  for update using (public.is_master() or public.is_workspace_member(workspace_id));

-- Vincula una llamada con un lead: suma la reunión al historial y agenda el próximo contacto.
create function public.assign_lead_call(p_call uuid, p_lead uuid)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  c public.lead_calls;
  today date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  detail text;
begin
  select * into c from public.lead_calls where id = p_call for update;
  if not found then raise exception 'Llamada no encontrada'; end if;
  if c.status = 'asignada' then raise exception 'La llamada ya estaba asignada'; end if;
  if not exists (select 1 from public.leads l where l.id = p_lead and l.workspace_id = c.workspace_id) then
    raise exception 'Lead no encontrado';
  end if;

  detail := c.title || coalesce(E'\n' || c.summary, '');
  if cardinality(c.tasks) > 0 then
    detail := detail || E'\n\nPendientes:\n- ' || array_to_string(c.tasks, E'\n- ');
  end if;

  insert into public.lead_interactions (lead_id, workspace_id, kind, channel, occurred_on, summary, link, source)
  values (p_lead, c.workspace_id, 'reunion', 'reunion',
          (c.meeting_at at time zone 'America/Argentina/Buenos_Aires')::date, detail, c.note_url, 'granola');

  if c.next_contact >= today then
    update public.leads set next_contact_at = c.next_contact
     where id = p_lead
       and (next_contact_at is null or next_contact_at::date < today or next_contact_at::date > c.next_contact);
  end if;

  update public.lead_calls set lead_id = p_lead, status = 'asignada' where id = p_call;
end $$;

create function public.norm_name(t text) returns text language sql immutable set search_path = '' as $$
  select nullif(trim(regexp_replace(translate(lower(coalesce(t, '')), 'áéíóúüñ', 'aeiouun'), '\s+', ' ', 'g')), '')
$$;

create function public.ingest_lead_call(p_token text, p_call jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  ws uuid;
  c public.lead_calls;
  emails text[];
  matches uuid[];
  how text := 'email';
begin
  select workspace_id into ws from public.integration_tokens where token = p_token;
  if ws is null then raise exception 'token inválido' using errcode = '28000'; end if;

  select * into c from public.lead_calls where workspace_id = ws and external_id = p_call->>'external_id';
  if found then
    return jsonb_build_object('status', c.status, 'lead_id', c.lead_id, 'repetida', true);
  end if;

  select coalesce(array_agg(distinct lower(trim(e))), '{}') into emails
    from jsonb_array_elements_text(coalesce(p_call->'attendee_emails', '[]'::jsonb)) e
   where lower(e) !~ '@creativecenter\.(com\.)?ar$' and lower(e) not in ('joha.jem@gmail.com', 'johajem@gmail.com');

  insert into public.lead_calls (workspace_id, external_id, title, lead_name, meeting_at, note_url, summary, tasks, participants, attendee_emails, next_contact)
  values (
    ws, p_call->>'external_id', p_call->>'title', p_call->>'lead_name', (p_call->>'meeting_at')::timestamptz,
    p_call->>'note_url', p_call->>'summary',
    array(select jsonb_array_elements_text(coalesce(p_call->'tasks', '[]'::jsonb))),
    array(select jsonb_array_elements_text(coalesce(p_call->'participants', '[]'::jsonb))),
    emails, nullif(p_call->>'next_contact', '')::date
  ) returning * into c;

  select coalesce(array_agg(id), '{}') into matches from public.leads
   where workspace_id = ws and not is_spam and lower(trim(email)) = any(emails);

  if cardinality(matches) = 0 and public.norm_name(c.lead_name) is not null then
    how := 'nombre';
    select coalesce(array_agg(id), '{}') into matches from public.leads
     where workspace_id = ws and not is_spam and public.norm_name(c.lead_name) in (
       public.norm_name(coalesce(first_name, '') || ' ' || coalesce(last_name, '')),
       public.norm_name(profile->>'company'),
       public.norm_name(extra->>'Empresa'));
  end if;

  if cardinality(matches) = 1 then
    perform public.assign_lead_call(c.id, matches[1]);
    return jsonb_build_object('status', 'asignada', 'lead_id', matches[1], 'por', how);
  end if;

  return jsonb_build_object('status', 'pendiente', 'coincidencias', cardinality(matches));
end $$;

create function public.existing_lead_calls(p_token text, p_ids text[])
returns text[] language plpgsql security definer set search_path = '' as $$
declare ws uuid;
begin
  select workspace_id into ws from public.integration_tokens where token = p_token;
  if ws is null then raise exception 'token inválido' using errcode = '28000'; end if;
  return array(select external_id from public.lead_calls where workspace_id = ws and external_id = any(p_ids));
end $$;

revoke all on function public.ingest_lead_call(text, jsonb) from public;
revoke all on function public.existing_lead_calls(text, text[]) from public;
grant execute on function public.ingest_lead_call(text, jsonb) to anon;
grant execute on function public.existing_lead_calls(text, text[]) to anon;

insert into public.integration_tokens (workspace_id) values ('952b7db3-f37d-47b4-8f31-d6b170189749');
