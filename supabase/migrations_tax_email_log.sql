-- Remembers which quarterly reports / due-date reminders were already emailed, so none go out twice.
create table if not exists public.tax_email_log (
  key text primary key,
  sent_at timestamptz not null default now()
);
alter table public.tax_email_log enable row level security;
