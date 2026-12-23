-- Notas completas de la llamada (Granola borra el contenido a los 30 días en el plan gratuito).
alter table public.lead_calls add column notes text;

create or replace function public.ingest_lead_call(p_token text, p_call jsonb)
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
    -- Reenviar la misma llamada completa las notas si faltaban.
    update public.lead_calls set notes = p_call->>'notes' where id = c.id and notes is null;
    return jsonb_build_object('status', c.status, 'lead_id', c.lead_id, 'repetida', true);
  end if;

  select coalesce(array_agg(distinct lower(trim(e))), '{}') into emails
    from jsonb_array_elements_text(coalesce(p_call->'attendee_emails', '[]'::jsonb)) e
   where lower(e) !~ '@creativecenter\.(com\.)?ar$' and lower(e) not in ('joha.jem@gmail.com', 'johajem@gmail.com');

  insert into public.lead_calls (workspace_id, external_id, title, lead_name, meeting_at, note_url, summary, tasks, participants, attendee_emails, next_contact, notes)
  values (
    ws, p_call->>'external_id', p_call->>'title', p_call->>'lead_name', (p_call->>'meeting_at')::timestamptz,
    p_call->>'note_url', p_call->>'summary',
    array(select jsonb_array_elements_text(coalesce(p_call->'tasks', '[]'::jsonb))),
    array(select jsonb_array_elements_text(coalesce(p_call->'participants', '[]'::jsonb))),
    emails, nullif(p_call->>'next_contact', '')::date, p_call->>'notes'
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

