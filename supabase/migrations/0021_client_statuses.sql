-- Estados de cliente tal cual los usa la agencia en Notion.
alter table public.clients drop constraint if exists clients_status_check;
update public.clients set status = 'activa' where status = 'activo';
alter table public.clients alter column status set default 'activa';
alter table public.clients add constraint clients_status_check
  check (status in ('activa', 'recurrente', 'en_trabajo', 'finalizado', 'no_activo', 'baja'));
