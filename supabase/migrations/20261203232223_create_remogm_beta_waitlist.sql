create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to service_role;

create table if not exists public.beta_waitlist (
  id uuid primary key default gen_random_uuid(),
  full_name text not null check (char_length(btrim(full_name)) between 1 and 100),
  email text not null check (
    char_length(email) between 3 and 254
    and email = lower(btrim(email))
    and email ~* '^[A-Z0-9._%+\\-]+@[A-Z0-9.\\-]+\\.[A-Z]{2,}$'
  ),
  company text,
  applicant_track text not null check (applicant_track in (
    'Founding business operator',
    'Agency partner',
    'Business mastery contributor',
    'AI / robotics collaborator'
  )),
  industry text,
  ai_tools text[] not null default '{}',
  interest text,
  source text not null default 'remogm.com',
  referrer text,
  utm_source text,
  utm_medium text,
  utm_campaign text,
  referral_code text,
  consent_at timestamptz not null,
  status text not null default 'new' check (status in ('new','reviewing','invited','accepted','declined','onboarded')),
  application_count integer not null default 1 check (application_count >= 1),
  first_submitted_at timestamptz not null default now(),
  last_submitted_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists beta_waitlist_email_lower_uidx on public.beta_waitlist (email);
create index if not exists beta_waitlist_status_created_idx on public.beta_waitlist (status, created_at desc);
create index if not exists beta_waitlist_track_created_idx on public.beta_waitlist (applicant_track, created_at desc);

alter table public.beta_waitlist enable row level security;
revoke all on table public.beta_waitlist from public, anon, authenticated;
grant select, insert, update on table public.beta_waitlist to service_role;

create table if not exists private.beta_waitlist_rate_limits (
  ip_hash text primary key,
  window_started_at timestamptz not null default now(),
  hits integer not null default 0,
  updated_at timestamptz not null default now()
);
revoke all on table private.beta_waitlist_rate_limits from public, anon, authenticated;
grant select, insert, update, delete on table private.beta_waitlist_rate_limits to service_role;

create or replace function public.consume_beta_waitlist_rate_limit(p_ip_hash text)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, private
as $$
declare
  current_hits integer;
begin
  if p_ip_hash is null or length(p_ip_hash) < 16 then
    return false;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_ip_hash, 0));

  insert into private.beta_waitlist_rate_limits (ip_hash, window_started_at, hits, updated_at)
  values (p_ip_hash, now(), 1, now())
  on conflict (ip_hash) do update
    set window_started_at = case
          when private.beta_waitlist_rate_limits.window_started_at < now() - interval '1 hour' then now()
          else private.beta_waitlist_rate_limits.window_started_at
        end,
        hits = case
          when private.beta_waitlist_rate_limits.window_started_at < now() - interval '1 hour' then 1
          else private.beta_waitlist_rate_limits.hits + 1
        end,
        updated_at = now()
  returning hits into current_hits;

  return current_hits <= 5;
end;
$$;

revoke all on function public.consume_beta_waitlist_rate_limit(text) from public, anon, authenticated;
grant execute on function public.consume_beta_waitlist_rate_limit(text) to service_role;
