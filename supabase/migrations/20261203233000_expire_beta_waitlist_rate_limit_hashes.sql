create index if not exists beta_waitlist_rate_limits_updated_idx
  on private.beta_waitlist_rate_limits (updated_at);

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

  delete from private.beta_waitlist_rate_limits
  where updated_at < now() - interval '30 days';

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
