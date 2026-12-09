-- Canal de cada interacción del historial (WhatsApp, email, llamada, etc.).
alter table public.lead_interactions
  add column channel text check (channel in ('whatsapp', 'email', 'llamada', 'reunion', 'instagram', 'linkedin', 'otro'));
