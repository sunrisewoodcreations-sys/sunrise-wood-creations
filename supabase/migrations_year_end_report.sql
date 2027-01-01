-- Year-end report email settings (applied via Supabase MCP 2027-01-01).
alter table report_settings add column if not exists year_end_enabled boolean not null default true;
alter table report_settings add column if not exists year_end_last_sent_year integer;
