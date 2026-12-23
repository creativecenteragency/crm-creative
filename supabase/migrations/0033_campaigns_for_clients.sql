-- Campañas también para clientes de la cartera, selección por IDs y texto propio por destinatario.
alter table public.clients add column unsubscribed_at timestamptz;
-- { "<id de lead o cliente>": { subject, body_html, post_html } }
alter table public.campaigns add column overrides jsonb not null default '{}';

alter table public.campaign_recipients alter column lead_id drop not null;
alter table public.campaign_recipients add column client_id uuid references public.clients(id) on delete cascade;
alter table public.campaign_recipients add constraint campaign_recipients_one_target check (num_nonnulls(lead_id, client_id) = 1);
create unique index campaign_recipients_client_idx on public.campaign_recipients (campaign_id, client_id);

alter table public.resource_sends alter column lead_id drop not null;
alter table public.resource_sends add column client_id uuid references public.clients(id) on delete cascade;
alter table public.resource_sends add constraint resource_sends_one_target check (num_nonnulls(lead_id, client_id) = 1);
create index resource_sends_client_idx on public.resource_sends (client_id);

-- Filtro: { reasons, statuses, tags, exclude_tags, resource_id, lead_ids, client_ids, client_statuses }
-- Los clientes solo entran si se eligen (por id o estado). Si se elige gente y no hay filtros de leads, no entran otros leads.
drop function public.campaign_audience(uuid, jsonb);
create function public.campaign_audience(p_workspace uuid, p_filter jsonb default '{}')
returns table (lead_id uuid, client_id uuid, name text, email text, status text, lost_reason text, mkt_tags text[])
language sql stable security invoker set search_path = '' as $$
  with f as (
    select
      array(select jsonb_array_elements_text(coalesce(p_filter->'reasons', '[]'))) as reasons,
      array(select jsonb_array_elements_text(coalesce(p_filter->'statuses', '[]'))) as statuses,
      array(select lower(jsonb_array_elements_text(coalesce(p_filter->'tags', '[]')))) as tags,
      array(select lower(jsonb_array_elements_text(coalesce(p_filter->'exclude_tags', '[]')))) as excl,
      array(select jsonb_array_elements_text(coalesce(p_filter->'lead_ids', '[]'))::uuid) as lead_ids,
      array(select jsonb_array_elements_text(coalesce(p_filter->'client_ids', '[]'))::uuid) as client_ids,
      array(select jsonb_array_elements_text(coalesce(p_filter->'client_statuses', '[]'))) as client_statuses,
      nullif(p_filter->>'resource_id', '')::uuid as resource_id
  ), m as (
    select f.*,
      cardinality(f.lead_ids) + cardinality(f.client_ids) + cardinality(f.client_statuses) > 0 as picked,
      cardinality(f.reasons) + cardinality(f.statuses) + cardinality(f.tags) > 0 as general
    from f
  ), blocked as (
    -- La baja y el "no contactar" valen para la dirección, esté donde esté.
    select lower(trim(x.email)) as email from public.leads x
     where x.workspace_id = p_workspace and x.email is not null and (x.unsubscribed_at is not null or x.lost_reason = 'cerro_no_contactar')
    union
    select lower(trim(y.email)) from public.clients y
     where y.workspace_id = p_workspace and y.email is not null and y.unsubscribed_at is not null
  ), people as (
    select l.id as lead_id, null::uuid as client_id, trim(concat_ws(' ', l.first_name, l.last_name)) as name, trim(l.email) as email,
           l.status::text as status, l.lost_reason, l.mkt_tags, 1 as prio, l.created_at
    from public.leads l, m
    where l.workspace_id = p_workspace
      and not l.is_spam
      and l.email ~ '^\s*[^@\s]+@[^@\s]+\.[^@\s]+\s*$'
      and coalesce(l.lost_reason, '') not in ('no_califica', 'cerro_no_contactar')
      and (l.id = any(m.lead_ids) or (
        (not m.picked or m.general)
        and l.status::text <> 'ganado'
        and (cardinality(m.reasons) = 0 or l.lost_reason = any(m.reasons))
        and (cardinality(m.statuses) = 0 or l.status::text = any(m.statuses))
        and not exists (
          select 1 from (
            select t1.category from public.marketing_tags t1 where t1.workspace_id = p_workspace and lower(t1.name) = any(m.tags) group by t1.category
          ) c
          where not exists (
            select 1 from public.marketing_tags t2, unnest(l.mkt_tags) t
            where t2.workspace_id = p_workspace and t2.category = c.category and lower(t2.name) = any(m.tags) and lower(t) = lower(t2.name)))))
      and not exists (select 1 from unnest(l.mkt_tags) t where lower(t) = any(m.excl))
      and (m.resource_id is null or not exists (
        select 1 from public.resource_sends s where s.lead_id = l.id and s.resource_id = m.resource_id))
    union all
    select null, c.id, concat_ws(' · ', c.name, nullif(trim(c.contact_name), '')), trim(c.email), c.status, null, '{}'::text[], 0, c.created_at
    from public.clients c, m
    where c.workspace_id = p_workspace
      and c.email ~ '^\s*[^@\s]+@[^@\s]+\.[^@\s]+\s*$'
      and (c.id = any(m.client_ids) or c.status = any(m.client_statuses))
      and (m.resource_id is null or not exists (
        select 1 from public.resource_sends s where s.client_id = c.id and s.resource_id = m.resource_id))
  )
  select distinct on (lower(p.email)) p.lead_id, p.client_id, p.name, p.email, p.status, p.lost_reason, p.mkt_tags
  from people p
  where not exists (select 1 from blocked b where b.email = lower(p.email))
  order by lower(p.email), p.prio, p.created_at desc
$$;

create or replace function public.unsubscribe(p_token uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  update public.campaign_recipients set unsubscribed_at = coalesce(unsubscribed_at, now()) where id = p_token
  returning workspace_id, email into r;
  if not found then return false; end if;
  update public.leads set unsubscribed_at = coalesce(unsubscribed_at, now())
   where workspace_id = r.workspace_id and lower(trim(email)) = lower(r.email);
  update public.clients set unsubscribed_at = coalesce(unsubscribed_at, now())
   where workspace_id = r.workspace_id and lower(trim(email)) = lower(r.email);
  return true;
end $$;

create or replace function public.open_resource(p_token uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare s public.resource_sends%rowtype; r record;
begin
  select * into s from public.resource_sends where token = p_token for update;
  if not found then return null; end if;
  select title, url into r from public.resources where id = s.resource_id;
  update public.resource_sends set opens = opens + 1, first_opened_at = coalesce(first_opened_at, now()) where token = p_token;
  -- El historial de actividades es de leads; en clientes la apertura se ve en sus archivos enviados.
  if s.first_opened_at is null and s.lead_id is not null then
    insert into public.lead_interactions (lead_id, workspace_id, user_id, kind, channel, summary, source)
    values (s.lead_id, s.workspace_id, null, 'otro', 'email', 'Abrió el recurso: ' || r.title, 'marketing');
  end if;
  return r.url;
end $$;

drop function public.campaign_recipient_status(uuid);
create function public.campaign_recipient_status(p_workspace uuid)
returns table (id uuid, campaign_id uuid, lead_id uuid, client_id uuid, name text, email text, status text, sent_at timestamptz,
               opened boolean, replied boolean, advanced boolean, unsubscribed boolean)
language sql stable security invoker set search_path = '' as $$
  select r.id, r.campaign_id, r.lead_id, r.client_id,
    case when r.client_id is null then trim(concat_ws(' ', l.first_name, l.last_name)) else concat_ws(' · ', c.name, nullif(trim(c.contact_name), '')) end,
    r.email, r.status, r.sent_at,
    s.first_opened_at is not null,
    r.replied_at is not null or exists (select 1 from public.lead_interactions i
      where i.lead_id = r.lead_id and i.kind = 'respuesta' and r.sent_at is not null and i.occurred_on >= r.sent_at::date),
    exists (select 1 from public.lead_interactions i
      where i.lead_id = r.lead_id and i.kind in ('reunion', 'propuesta') and r.sent_at is not null and i.occurred_on > r.sent_at::date),
    r.unsubscribed_at is not null
  from public.campaign_recipients r
  left join public.leads l on l.id = r.lead_id
  left join public.clients c on c.id = r.client_id
  left join public.resource_sends s on s.token = r.resource_send_id
  where r.workspace_id = p_workspace
$$;

create or replace function public.mark_campaign_reply(p_recipient uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare r public.campaign_recipients%rowtype; n text;
begin
  select * into r from public.campaign_recipients where id = p_recipient;
  if not found or not (public.is_master() or public.is_workspace_member(r.workspace_id)) then return false; end if;
  if r.replied_at is null then
    update public.campaign_recipients set replied_at = now() where id = r.id;
    if r.lead_id is not null then
      select name into n from public.campaigns where id = r.campaign_id;
      insert into public.lead_interactions (lead_id, workspace_id, user_id, kind, channel, summary, source)
      values (r.lead_id, r.workspace_id, auth.uid(), 'respuesta', 'email', 'Respondió la campaña: ' || n, 'marketing');
    end if;
  end if;
  return true;
end $$;
