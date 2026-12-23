-- Motivo de pérdida de un lead: define si conviene recontactarlo.
alter table public.leads add column lost_reason text
  check (lost_reason in ('sin_respuesta', 'no_ahora', 'precio', 'otra_agencia', 'no_califica', 'cerro_no_contactar'));

-- El motivo solo tiene sentido en un lead perdido: si vuelve a otra etapa, se borra.
create function public.clear_lost_reason()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status <> 'perdido' then new.lost_reason := null; end if;
  return new;
end $$;
create trigger leads_clear_lost_reason before insert or update on public.leads
  for each row execute function public.clear_lost_reason();
