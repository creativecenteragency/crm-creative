-- La primera vez que alguien abre un recurso queda anotado en el historial del lead.
create or replace function public.open_resource(p_token uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare s public.resource_sends%rowtype; r record;
begin
  select * into s from public.resource_sends where token = p_token for update;
  if not found then return null; end if;
  select title, url into r from public.resources where id = s.resource_id;
  update public.resource_sends set opens = opens + 1, first_opened_at = coalesce(first_opened_at, now()) where token = p_token;
  if s.first_opened_at is null then
    insert into public.lead_interactions (lead_id, workspace_id, user_id, kind, channel, summary, source)
    values (s.lead_id, s.workspace_id, null, 'otro', 'email', 'Abrió el recurso: ' || r.title, 'marketing');
  end if;
  return r.url;
end $$;
