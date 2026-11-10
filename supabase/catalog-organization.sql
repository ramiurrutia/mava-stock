-- Run once in the Supabase SQL Editor. Does not modify products or orders.
create table if not exists public.catalog_measure_organization (
  measure_code text primary key check (measure_code in ('XGM', 'XG', 'DNG', 'TC', 'SG', 'SGF', 'TEXTURADO')),
  themes jsonb not null default '[]'::jsonb check (jsonb_typeof(themes) = 'array'),
  assignments jsonb not null default '{}'::jsonb check (jsonb_typeof(assignments) = 'object'),
  version integer not null default 1 check (version > 0),
  updated_at timestamptz not null default now()
);
alter table public.catalog_measure_organization enable row level security;
revoke all on public.catalog_measure_organization from anon, authenticated;
grant all on public.catalog_measure_organization to service_role;
