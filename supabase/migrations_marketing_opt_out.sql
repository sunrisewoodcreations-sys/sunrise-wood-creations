-- Marketing email opt-out (applied via Supabase MCP 2026-12-19).
alter table profiles add column if not exists marketing_opt_out boolean not null default false;
alter table profiles add column if not exists marketing_opt_out_at timestamptz;
