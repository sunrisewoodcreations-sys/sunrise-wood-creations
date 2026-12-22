-- Per-year income-tax set-aside rates (applied via Supabase MCP 2026-12-22). 2025 and 2026 are locked at the rates in
-- report_settings at that time; later years inherit the latest earlier year until you set them.
create table if not exists tax_rates_by_year (
  year integer primary key check (year between 2000 and 2100),
  michigan_percent numeric not null check (michigan_percent between 0 and 100),
  federal_percent numeric not null check (federal_percent between 0 and 100),
  updated_at timestamptz not null default now()
);
alter table tax_rates_by_year enable row level security;
