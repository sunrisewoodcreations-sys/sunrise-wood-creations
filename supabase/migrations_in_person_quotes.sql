-- In-person quotes (site visits): admin-only schedule entries, e.g. measuring
-- for a planter. Each one also blocks the time so customers can't book over it.
create table if not exists public.in_person_quotes (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles(id) on delete cascade,
  visit_date date not null,
  visit_time time not null,
  duration_minutes integer not null default 60 check (duration_minutes between 15 and 480),
  address text,
  notes text,
  status text not null default 'scheduled' check (status in ('scheduled','done','cancelled')),
  blocked_time_id uuid references public.schedule_blocked_times(id) on delete set null,
  reminder_sent_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists in_person_quotes_date_idx on public.in_person_quotes (visit_date);
alter table public.in_person_quotes enable row level security;
drop policy if exists in_person_quotes_admin_only on public.in_person_quotes;
create policy in_person_quotes_admin_only on public.in_person_quotes for all using (is_admin()) with check (is_admin());

-- Private token the database timer uses to call the reminder route. RLS on,
-- no policies: only the server (service role) can read it.
create table if not exists public.internal_cron_token (
  id integer primary key default 1 check (id = 1),
  token text not null
);
alter table public.internal_cron_token enable row level security;
