# RemoGM Founding Beta Waitlist Operations

## Production path

- Website: `https://remogm.com/beta.html` (GitHub Pages).
- Supabase project: `RemoGPTPro` (`vzgqxjjnaaaqwzfttqnu`, us-east-1).
- Public endpoint: `/functions/v1/remo-beta-waitlist`.
- Database table: `public.beta_waitlist`.
- Private abuse-control table: `private.beta_waitlist_rate_limits`.

## Security model

- The browser receives only the Supabase publishable key.
- The Edge Function uses the project service-role key server-side; never place it in website JavaScript or Git.
- The function accepts browser origins only from `https://remogm.com` and `https://www.remogm.com`.
- RLS is enabled on the waitlist table. Anonymous and authenticated users have no table grants or policies. The service role can write through server-side RPCs.
- Each IP is SHA-256 hashed before rate limiting. Limit: five applications per IP hash per rolling hour. Raw IP addresses are not written to the waitlist tables.
- The honeypot field is not persisted.
- Repeat submissions with the same normalized email update the existing applicant and increment the application count.

## Applicant data and workflow

The record stores name, email, organization, application track, industry, AI tools, interest, consent timestamp, source/referrer, UTM attribution, referral code, status, and first/last submission timestamps.

Statuses: `new`, `reviewing`, `invited`, `accepted`, `declined`, `onboarded`.

Review applications in Supabase Studio → Table Editor → `public.beta_waitlist`. Restrict dashboard access to authorized RemoGroup operators. Do not expose this table to public browser queries.

## Notifications

The Edge Function uses existing project secrets `RESEND_API_KEY`, `LEAD_NOTIFY_TO`, and `LEAD_NOTIFY_FROM` if present. It sends an internal lead notification and a submission confirmation to the applicant, using the existing `RESEND_API_KEY`, `LEAD_NOTIFY_TO`, and `LEAD_NOTIFY_FROM` project secrets. Email delivery is best-effort; the database write remains authoritative and is not rolled back if Resend fails.

## Deployment / smoke checks

- Function: `supabase/functions/remo-beta-waitlist/index.ts`.
- Migrations: `supabase/migrations/20261203232223_create_remogm_beta_waitlist.sql` and `supabase/migrations/20261203232241_add_beta_waitlist_submission_rpc.sql`.
- Browser submits JSON with the publishable key to the Edge Function. No service-role key is shipped to the client.
- Verify a test application appears in `public.beta_waitlist`, then remove the test row after validation.
- Review Edge Function logs and Supabase security issues after deployment.
