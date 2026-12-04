-- Etapas propias por workspace y origen explícito del lead.
--
-- workspaces.stages: lista ordenada de estados que usa ese cliente. null = las
-- clásicas (nuevo, contactado, cotizado, ganado, perdido), así nadie cambia.
-- leads.origin_label: de dónde entró cuando no es el formulario de Forminator ni
-- Kommo (ej. 'Web Creative Center', 'Carga manual'). null = comportamiento previo.

alter table public.workspaces add column if not exists stages text[];
alter table public.leads add column if not exists origin_label text;

alter table public.leads
  drop constraint if exists leads_status_check,
  add constraint leads_status_check
    check (status in ('nuevo', 'contactado', 'reunion', 'cotizado', 'propuesta', 'negociacion', 'ganado', 'perdido'));
