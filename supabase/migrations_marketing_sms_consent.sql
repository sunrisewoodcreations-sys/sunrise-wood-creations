-- Marketing email opt-out and text-message consent (applied via Supabase MCP 2026-12-19).
alter table profiles add column if not exists marketing_opt_out boolean not null default false;
alter table profiles add column if not exists marketing_opt_out_at timestamptz;
alter table profiles add column if not exists sms_opt_in boolean not null default false;
alter table profiles add column if not exists sms_opt_in_at timestamptz;
alter table profiles add column if not exists sms_opt_in_source text;
alter table quote_requests add column if not exists sms_opt_in boolean not null default false;
