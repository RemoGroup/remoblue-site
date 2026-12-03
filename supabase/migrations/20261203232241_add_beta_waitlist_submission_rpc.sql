create or replace function public.submit_beta_waitlist(
  p_full_name text,
  p_email text,
  p_company text,
  p_applicant_track text,
  p_industry text,
  p_ai_tools text[],
  p_interest text,
  p_referrer text,
  p_utm_source text,
  p_utm_medium text,
  p_utm_campaign text,
  p_referral_code text,
  p_consent_at timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  submitted_id uuid;
begin
  insert into public.beta_waitlist (
    full_name, email, company, applicant_track, industry, ai_tools,
    interest, source, referrer, utm_source, utm_medium, utm_campaign,
    referral_code, consent_at
  ) values (
    btrim(p_full_name), lower(btrim(p_email)), nullif(btrim(p_company), ''),
    p_applicant_track, nullif(btrim(p_industry), ''), coalesce(p_ai_tools, '{}'),
    nullif(btrim(p_interest), ''), 'remogm.com', nullif(p_referrer, ''),
    nullif(p_utm_source, ''), nullif(p_utm_medium, ''), nullif(p_utm_campaign, ''),
    nullif(p_referral_code, ''), p_consent_at
  )
  on conflict (email) do update set
    full_name = excluded.full_name,
    company = coalesce(excluded.company, public.beta_waitlist.company),
    applicant_track = excluded.applicant_track,
    industry = coalesce(excluded.industry, public.beta_waitlist.industry),
    ai_tools = excluded.ai_tools,
    interest = coalesce(excluded.interest, public.beta_waitlist.interest),
    referrer = coalesce(excluded.referrer, public.beta_waitlist.referrer),
    utm_source = coalesce(excluded.utm_source, public.beta_waitlist.utm_source),
    utm_medium = coalesce(excluded.utm_medium, public.beta_waitlist.utm_medium),
    utm_campaign = coalesce(excluded.utm_campaign, public.beta_waitlist.utm_campaign),
    referral_code = coalesce(excluded.referral_code, public.beta_waitlist.referral_code),
    consent_at = excluded.consent_at,
    application_count = public.beta_waitlist.application_count + 1,
    last_submitted_at = now(),
    updated_at = now()
  returning id into submitted_id;

  return submitted_id;
end;
$$;

revoke all on function public.submit_beta_waitlist(text,text,text,text,text,text[],text,text,text,text,text,text,timestamptz) from public, anon, authenticated;
grant execute on function public.submit_beta_waitlist(text,text,text,text,text,text[],text,text,text,text,text,text,timestamptz) to service_role;
