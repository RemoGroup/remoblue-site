const allowedOrigins = new Set([
  "https://remogm.com",
  "https://www.remogm.com",
]);

const jsonHeaders = { "Content-Type": "application/json" };

function cors(origin: string) {
  return {
    "Access-Control-Allow-Origin": allowedOrigins.has(origin) ? origin : "https://remogm.com",
    "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

function clean(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
}

async function digest(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function supabaseRpc<T>(name: string, payload: Record<string, unknown>, url: string, key: string): Promise<T> {
  const response = await fetch(`${url}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const detail = await response.text();
    console.error("Supabase RPC failed", name, response.status, detail.slice(0, 500));
    throw new Error("Database request failed");
  }
  return await response.json() as T;
}

async function sendApplicantConfirmation(resendKey: string, from: string, email: string, name: string) {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from,
      to: [email],
      subject: "We received your RemoGM founding beta application",
      html: `<p>Hi ${escapeHtml(name)},</p>
        <p>Thanks for applying to the RemoGM founding beta. Your application has been received and added to our review queue.</p>
        <p>We’re bringing together business operators, agency partners, and experienced business leaders to help shape the next generation of business intelligence and auditable automation.</p>
        <p>Our team will review your application and contact you about current cohort availability and next steps.</p>
        <p>— The RemoGM team</p>`,
    }),
  });
  if (!response.ok) {
    console.error("Beta applicant confirmation failed", response.status, (await response.text()).slice(0, 500));
    return false;
  }
  return true;
}

async function sendAdminNotification(
  resendKey: string,
  from: string,
  recipients: string[],
  record: Record<string, unknown>,
) {
  const rows = Object.entries(record)
    .filter(([, value]) => value !== null && value !== undefined && value !== "")
    .map(([label, value]) => `<p><strong>${escapeHtml(label)}:</strong> ${escapeHtml(Array.isArray(value) ? value.join(", ") : String(value))}</p>`)
    .join("");
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from,
      to: recipients,
      subject: `New RemoGM founding beta application — ${String(record.Name)}`,
      html: `<h2>New RemoGM founding beta application</h2>${rows}<p>Review the applicant in the RemoGM beta waitlist.</p>`,
    }),
  });
  if (!response.ok) {
    console.error("Beta notification email failed", response.status, (await response.text()).slice(0, 500));
    return false;
  }
  return true;
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin") ?? "";
  const headers = { ...cors(origin), ...jsonHeaders };

  if (req.method === "OPTIONS") {
    if (origin && !allowedOrigins.has(origin)) return new Response("Forbidden", { status: 403 });
    return new Response("ok", { headers: cors(origin) });
  }
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ ok: false, error: "Method not allowed" }), { status: 405, headers });
  }
  if (origin && !allowedOrigins.has(origin)) {
    return new Response(JSON.stringify({ ok: false, error: "Origin not allowed" }), { status: 403, headers });
  }

  try {
    const contentLength = Number(req.headers.get("content-length") ?? "0");
    if (contentLength > 12000) {
      return new Response(JSON.stringify({ ok: false, error: "Request too large" }), { status: 413, headers });
    }

    const payload = await req.json();
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      return new Response(JSON.stringify({ ok: false, error: "Invalid application" }), { status: 400, headers });
    }

    // Quietly accept bot submissions without storing them.
    if (clean(payload.website, 200)) {
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
    }

    const fullName = clean(payload.name, 100);
    const email = clean(payload.email, 254).toLowerCase();
    const company = clean(payload.company, 150);
    const applicantTrack = clean(payload.role, 80);
    const industry = clean(payload.industry, 120);
    const interest = clean(payload.interest, 1200);
    const validTracks = new Set([
      "Founding business operator",
      "Agency partner",
      "Business mastery contributor",
      "AI / robotics collaborator",
    ]);
    const emailPattern = /^[a-z0-9.!#$%&'*+/=?^`{|}~_-]+@[a-z0-9.-]+\.[a-z]{2,}$/i;

    if (fullName.length < 2 || !emailPattern.test(email) || !validTracks.has(applicantTrack)) {
      return new Response(JSON.stringify({ ok: false, error: "Please check your name, email, and application track." }), { status: 400, headers });
    }
    if (payload.consent !== true) {
      return new Response(JSON.stringify({ ok: false, error: "Consent is required to submit an application." }), { status: 400, headers });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceKey) {
      console.error("Missing Supabase Edge Function environment");
      return new Response(JSON.stringify({ ok: false, error: "Waitlist is temporarily unavailable. Please try again." }), { status: 503, headers });
    }

    const ip = req.headers.get("cf-connecting-ip")
      ?? req.headers.get("x-real-ip")
      ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
      ?? "unknown-client";
    const ipHash = await digest(ip);
    const permitted = await supabaseRpc<boolean>(
      "consume_beta_waitlist_rate_limit",
      { p_ip_hash: ipHash },
      supabaseUrl,
      serviceKey,
    );
    if (!permitted) {
      return new Response(JSON.stringify({ ok: false, error: "Too many applications from this connection. Please try again later." }), { status: 429, headers });
    }

    const tools = Array.isArray(payload.models)
      ? payload.models.map((item: unknown) => clean(item, 40)).filter(Boolean).slice(0, 12)
      : clean(payload.models, 300).split(",").map((item) => item.trim()).filter(Boolean).slice(0, 12);

    const referrer = clean(payload.referrer, 500);
    const url = new URL(req.url);
    const referralCode = clean(payload.referral_code, 80);
    const applicationId = await supabaseRpc<string>(
      "submit_beta_waitlist",
      {
        p_full_name: fullName,
        p_email: email,
        p_company: company,
        p_applicant_track: applicantTrack,
        p_industry: industry,
        p_ai_tools: tools,
        p_interest: interest,
        p_referrer: referrer,
        p_utm_source: clean(payload.utm_source, 120),
        p_utm_medium: clean(payload.utm_medium, 120),
        p_utm_campaign: clean(payload.utm_campaign, 120),
        p_referral_code: referralCode,
        p_consent_at: new Date().toISOString(),
      },
      supabaseUrl,
      serviceKey,
    );

    let notificationSent = false;
    let confirmationSent = false;
    const resendKey = Deno.env.get("RESEND_API_KEY");
    const notifyTo = Deno.env.get("LEAD_NOTIFY_TO");
    const notifyFrom = Deno.env.get("LEAD_NOTIFY_FROM");
    if (resendKey && notifyTo && notifyFrom) {
      notificationSent = await sendAdminNotification(
        resendKey,
        notifyFrom,
        Array.from(new Set([...notifyTo.split(",").map((item) => item.trim()).filter(Boolean), "remo@remogroup.ai"])),
        {
          Name: fullName,
          Email: email,
          Company: company,
          Track: applicantTrack,
          Industry: industry,
          "AI tools": tools,
          Interest: interest,
          "Application ID": applicationId,
          "Referral code": referralCode,
          "UTM source": clean(payload.utm_source, 120),
          "UTM campaign": clean(payload.utm_campaign, 120),
        },
      );
      confirmationSent = await sendApplicantConfirmation(resendKey, notifyFrom, email, fullName);
    }

    return new Response(JSON.stringify({
      ok: true,
      application_id: applicationId,
      notification_sent: notificationSent,
      confirmation_sent: confirmationSent,
    }), { status: 201, headers });
  } catch (error) {
    console.error("Beta waitlist submission failed", error instanceof Error ? error.message : "Unknown error");
    return new Response(JSON.stringify({ ok: false, error: "We couldn't save your application. Please try again." }), { status: 500, headers });
  }
});
