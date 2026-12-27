-- Contact and company details: { phone, jobTitle, taxId, address, registry, card }.
alter table public.customers add column if not exists details jsonb not null default '{}'::jsonb;
