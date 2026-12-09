-- Campos de clientes según la planilla de Notion de la agencia: industria, público,
-- servicios con fee (recurrentes) vs one shot (puntuales) y estados propios.

alter table public.clients drop constraint if exists clients_status_check;
update public.clients set status = case status when 'pausado' then 'no_activo' when 'ex' then 'baja' else status end;
alter table public.clients alter column status set default 'activo';
alter table public.clients add constraint clients_status_check
  check (status in ('activo', 'finalizado', 'no_activo', 'baja'));

alter table public.clients
  add column industries text[] not null default '{}',
  add column audience text check (audience in ('B2C', 'B2B', 'B2C/B2B')),
  add column fee_services text[] not null default '{}',
  add column oneshot_services text[] not null default '{}';

update public.clients set fee_services = services where array_length(services, 1) > 0;
alter table public.clients drop column services;
