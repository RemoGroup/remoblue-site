const SUPABASE_URL = "https://vzgqxjjnaaaqwzfttqnu.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_V7KO6XZqU4lIXxa61x_rPA_L4e1MVqq";

document.addEventListener("DOMContentLoaded", () => {
  const form = document.getElementById("beta-form");
  if (!form) return;

  const params = new URLSearchParams(location.search);
  const role = document.getElementById("beta-role");
  const track = params.get("track");
  if (track === "mastery") role.value = "Business mastery contributor";
  else if (track === "operator") role.value = "Founding business operator";

  document.querySelectorAll("[data-track]").forEach((link) => {
    link.addEventListener("click", () => {
      role.value = link.dataset.track === "mastery"
        ? "Business mastery contributor"
        : "Founding business operator";
    });
  });

  const submitButton = form.querySelector('button[type="submit"]');
  const status = document.getElementById("beta-form-status");

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!form.reportValidity() || form.dataset.submitting === "true") return;

    const data = new FormData(form);
    const payload = {
      name: String(data.get("name") || "").trim(),
      email: String(data.get("email") || "").trim(),
      company: String(data.get("company") || "").trim(),
      role: String(data.get("role") || ""),
      industry: String(data.get("industry") || "").trim(),
      models: String(data.get("models") || "").split(",").map((item) => item.trim()).filter(Boolean),
      interest: String(data.get("interest") || "").trim(),
      consent: document.getElementById("beta-consent").checked,
      website: String(data.get("website") || ""),
      referrer: document.referrer,
      utm_source: params.get("utm_source") || "",
      utm_medium: params.get("utm_medium") || "",
      utm_campaign: params.get("utm_campaign") || "",
      referral_code: params.get("ref") || params.get("referral") || "",
    };

    form.dataset.submitting = "true";
    submitButton.disabled = true;
    submitButton.textContent = "Submitting your application…";
    status.textContent = "Securely submitting your application.";

    try {
      const response = await fetch(`${SUPABASE_URL}/functions/v1/remo-beta-waitlist`, {
        method: "POST",
        headers: {
          apikey: SUPABASE_PUBLISHABLE_KEY,
          Authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result.ok !== true) {
        throw new Error(result.error || "We couldn't save your application. Please try again.");
      }

      form.reset();
      role.value = "";
      form.querySelectorAll("input, select, textarea, button").forEach((element) => {
        element.disabled = true;
      });
      status.textContent = "Application received. You're on the RemoGM founding beta waitlist. Our team will review your application and contact you about the next steps.";
      status.classList.add("is-success");
      status.setAttribute("tabindex", "-1");
      status.focus();
    } catch (error) {
      status.textContent = error instanceof Error
        ? error.message
        : "We couldn't save your application. Please try again.";
      status.classList.remove("is-success");
      submitButton.disabled = false;
      submitButton.textContent = "Try submitting again →";
      form.dataset.submitting = "false";
    }
  });
});
