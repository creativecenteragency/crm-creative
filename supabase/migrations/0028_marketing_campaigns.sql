-- Marketing, paso 1: etiquetas de contactos y recursos, campañas por grupos, baja y resultados.
alter table public.leads add column mkt_tags text[] not null default '{}';
alter table public.leads add column unsubscribed_at timestamptz;

-- Vocabulario compartido: las mismas etiquetas describen contactos y recursos.
create table public.marketing_tags (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  category text not null check (category in ('plataforma', 'rubro', 'situacion', 'interes'))
);
create unique index marketing_tags_name_idx on public.marketing_tags (workspace_id, lower(name));
alter table public.marketing_tags enable row level security;
create policy marketing_tags_all on public.marketing_tags
  for all using (public.is_master() or public.is_workspace_member(workspace_id))
  with check (public.is_master() or public.is_workspace_member(workspace_id));

alter table public.resources drop constraint resources_kind_check;
alter table public.resources add constraint resources_kind_check
  check (kind in ('ebook', 'brief', 'caso', 'video', 'tutorial', 'novedad', 'presentacion', 'otro'));

create table public.campaigns (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null,
  resource_id uuid references public.resources(id) on delete set null,
  subject text not null,
  body_html text not null,
  filter jsonb not null default '{}',
  status text not null default 'borrador' check (status in ('borrador', 'enviando', 'enviada')),
  source text not null default 'crm',
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
alter table public.campaigns enable row level security;
create policy campaigns_select on public.campaigns
  for select using (public.is_master() or public.is_workspace_member(workspace_id));
create policy campaigns_insert on public.campaigns
  for insert with check ((public.is_master() or public.is_workspace_member(workspace_id)) and status = 'borrador');
create policy campaigns_update on public.campaigns
  for update using ((public.is_master() or public.is_workspace_member(workspace_id)) and status = 'borrador')
  with check (status = 'borrador');
create policy campaigns_delete on public.campaigns
  for delete using ((public.is_master() or public.is_workspace_member(workspace_id)) and status = 'borrador');

-- El id de cada destinatario sirve además como link de baja. Solo escribe la función de envío.
create table public.campaign_recipients (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  lead_id uuid not null references public.leads(id) on delete cascade,
  email text not null,
  status text not null default 'pendiente' check (status in ('pendiente', 'enviado', 'error', 'omitido')),
  error text,
  sent_at timestamptz,
  resource_send_id uuid references public.resource_sends(token) on delete set null,
  replied_at timestamptz,
  unsubscribed_at timestamptz,
  unique (campaign_id, lead_id)
);
create index campaign_recipients_lead_idx on public.campaign_recipients (lead_id);
alter table public.campaign_recipients enable row level security;
create policy campaign_recipients_select on public.campaign_recipients
  for select using (public.is_master() or public.is_workspace_member(workspace_id));

-- Quiénes entran en un grupo. Única fuente de verdad para la pantalla, ChatGPT y el envío.
-- Filtro: { reasons: [], statuses: [], tags: [], exclude_tags: [], resource_id }
-- Entre categorías de etiquetas se exige todas; dentro de una categoría alcanza con una.
create function public.campaign_audience(p_workspace uuid, p_filter jsonb default '{}')
returns table (lead_id uuid, name text, email text, status text, lost_reason text, mkt_tags text[])
language sql stable security invoker set search_path = '' as $$
  with f as (
    select
      array(select jsonb_array_elements_text(coalesce(p_filter->'reasons', '[]'))) as reasons,
      array(select jsonb_array_elements_text(coalesce(p_filter->'statuses', '[]'))) as statuses,
      array(select lower(jsonb_array_elements_text(coalesce(p_filter->'tags', '[]')))) as tags,
      array(select lower(jsonb_array_elements_text(coalesce(p_filter->'exclude_tags', '[]')))) as excl,
      nullif(p_filter->>'resource_id', '')::uuid as resource_id
  )
  select distinct on (lower(trim(l.email)))
    l.id, trim(concat_ws(' ', l.first_name, l.last_name)), trim(l.email), l.status::text, l.lost_reason, l.mkt_tags
  from public.leads l, f
  where l.workspace_id = p_workspace
    and not l.is_spam
    and l.email ~ '^\s*[^@\s]+@[^@\s]+\.[^@\s]+\s*$'
    and coalesce(l.lost_reason, '') not in ('no_califica', 'cerro_no_contactar')
    and l.status::text <> 'ganado'
    -- La baja y el "no contactar" valen para el email, aunque esté repetido en otro lead.
    and not exists (
      select 1 from public.leads x where x.workspace_id = p_workspace and lower(trim(x.email)) = lower(trim(l.email))
        and (x.unsubscribed_at is not null or x.lost_reason = 'cerro_no_contactar'))
    and (cardinality(f.reasons) = 0 or l.lost_reason = any(f.reasons))
    and (cardinality(f.statuses) = 0 or l.status::text = any(f.statuses))
    and not exists (select 1 from unnest(l.mkt_tags) t where lower(t) = any(f.excl))
    and not exists (
      select 1 from (
        select m.category from public.marketing_tags m where m.workspace_id = p_workspace and lower(m.name) = any(f.tags) group by m.category
      ) c
      where not exists (
        select 1 from public.marketing_tags m2, unnest(l.mkt_tags) t
        where m2.workspace_id = p_workspace and m2.category = c.category and lower(m2.name) = any(f.tags) and lower(t) = lower(m2.name)))
    and (f.resource_id is null or not exists (
      select 1 from public.resource_sends s where s.lead_id = l.id and s.resource_id = f.resource_id))
  order by lower(trim(l.email)), l.created_at desc
$$;

create function public.tag_leads(p_ids uuid[], p_add text[] default '{}', p_remove text[] default '{}')
returns integer language plpgsql security invoker set search_path = '' as $$
declare n integer;
begin
  update public.leads l set mkt_tags = array(
    select distinct t from unnest(l.mkt_tags || p_add) t
    where lower(t) <> all (select lower(r) from unnest(p_remove) r))
  where l.id = any(p_ids);
  get diagnostics n = row_count;
  return n;
end $$;

create function public.unsubscribe(p_token uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  update public.campaign_recipients set unsubscribed_at = coalesce(unsubscribed_at, now()) where id = p_token
  returning workspace_id, email into r;
  if not found then return false; end if;
  update public.leads set unsubscribed_at = coalesce(unsubscribed_at, now())
   where workspace_id = r.workspace_id and lower(trim(email)) = lower(r.email);
  return true;
end $$;
revoke all on function public.unsubscribe(uuid) from public;
grant execute on function public.unsubscribe(uuid) to anon, authenticated;

-- Etiquetas automáticas a partir de lo que el lead contó al entrar.
create function public.auto_mkt_tags(p_text text)
returns text[] language sql immutable set search_path = '' as $$
  select array_remove(array[
    case when p_text ~* 'tienda ?nube' then 'Tiendanube' end,
    case when p_text ~* 'shopify' then 'Shopify' end,
    case when p_text ~* 'woo ?commerce' then 'WooCommerce' end,
    case when p_text ~* 'bazar' then 'Bazar' end,
    case when p_text ~* 'todav[ií]a no vende' then 'Todavía no vende online' end,
    case when p_text ~* 'ebook .{0,3}50 tests' then 'Descargó ebook 50 tests' end
  ], null)
$$;

create function public.set_auto_mkt_tags()
returns trigger language plpgsql set search_path = '' as $$
begin
  if cardinality(new.mkt_tags) = 0 then
    new.mkt_tags := public.auto_mkt_tags(concat_ws(' ', new.message, new.inquiry_type, new.extra::text, new.origin_label));
  end if;
  return new;
end $$;
create trigger leads_auto_mkt_tags before insert on public.leads
  for each row execute function public.set_auto_mkt_tags();

-- Carga inicial para Creative.
insert into public.marketing_tags (workspace_id, name, category)
select '952b7db3-f37d-47b4-8f31-d6b170189749', t.name, t.category from (values
  ('Tiendanube', 'plataforma'), ('Shopify', 'plataforma'), ('WooCommerce', 'plataforma'), ('Todavía no vende online', 'plataforma'),
  ('Bazar', 'rubro'), ('Indumentaria', 'rubro'), ('Construcción', 'rubro'), ('B2B', 'rubro'),
  ('Descargó ebook 50 tests', 'situacion'),
  ('Publicidad digital', 'interes'), ('Diseño de tienda', 'interes'), ('Redes sociales', 'interes')
) t(name, category);

update public.leads l set mkt_tags = public.auto_mkt_tags(concat_ws(' ', l.message, l.inquiry_type, l.extra::text, l.origin_label, l.profile::text,
  (select string_agg(i.summary, ' ') from public.lead_interactions i where i.lead_id = l.id and i.kind = 'ingreso')))
where l.workspace_id = '952b7db3-f37d-47b4-8f31-d6b170189749' and not l.is_spam;

-- Resultados por campaña. "Respondió" cuenta lo marcado a mano o una respuesta en el historial posterior al envío.
create function public.campaign_recipient_status(p_workspace uuid)
returns table (id uuid, campaign_id uuid, lead_id uuid, name text, email text, status text, sent_at timestamptz,
               opened boolean, replied boolean, advanced boolean, unsubscribed boolean)
language sql stable security invoker set search_path = '' as $$
  select r.id, r.campaign_id, r.lead_id, trim(concat_ws(' ', l.first_name, l.last_name)), r.email, r.status, r.sent_at,
    s.first_opened_at is not null,
    r.replied_at is not null or exists (select 1 from public.lead_interactions i
      where i.lead_id = r.lead_id and i.kind = 'respuesta' and r.sent_at is not null and i.occurred_on >= r.sent_at::date),
    exists (select 1 from public.lead_interactions i
      where i.lead_id = r.lead_id and i.kind in ('reunion', 'propuesta') and r.sent_at is not null and i.occurred_on > r.sent_at::date),
    r.unsubscribed_at is not null
  from public.campaign_recipients r
  join public.leads l on l.id = r.lead_id
  left join public.resource_sends s on s.token = r.resource_send_id
  where r.workspace_id = p_workspace
$$;

create function public.mark_campaign_reply(p_recipient uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare r public.campaign_recipients%rowtype; n text;
begin
  select * into r from public.campaign_recipients where id = p_recipient;
  if not found or not (public.is_master() or public.is_workspace_member(r.workspace_id)) then return false; end if;
  if r.replied_at is null then
    update public.campaign_recipients set replied_at = now() where id = r.id;
    select name into n from public.campaigns where id = r.campaign_id;
    insert into public.lead_interactions (lead_id, workspace_id, user_id, kind, channel, summary, source)
    values (r.lead_id, r.workspace_id, auth.uid(), 'respuesta', 'email', 'Respondió la campaña: ' || n, 'marketing');
  end if;
  return true;
end $$;
revoke all on function public.mark_campaign_reply(uuid) from public, anon;
grant execute on function public.mark_campaign_reply(uuid) to authenticated;
