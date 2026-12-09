-- Run once in Supabase SQL Editor. Independent of catalog products and orders.
create table if not exists public.outlet_products (
  id uuid primary key,
  title text not null check (char_length(trim(title)) between 1 and 120),
  price integer not null check (price > 0 and price <= 1000000000),
  storage_path text not null unique,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.outlet_products enable row level security;
revoke all on public.outlet_products from anon, authenticated;
grant all on public.outlet_products to service_role;
