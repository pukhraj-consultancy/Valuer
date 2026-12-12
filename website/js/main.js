/* ===== Contact details ===== */
const CONFIG = {
  phone: "",   // e.g. "+91 98262 44200" – add once confirmed
  whatsapp: "", // digits only with country code, e.g. "919826244200"
  email: "harsshitgovindporwal77@gmail.com"
};

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

const year = $("#year");
if (year) year.textContent = new Date().getFullYear();

/* Contact links */
$$("[data-phone]").forEach(a => {
  if (CONFIG.phone) {
    a.href = `tel:${CONFIG.phone.replace(/\s/g, "")}`;
    if (a.textContent.trim() === "To be added") a.textContent = CONFIG.phone;
  } else {
    a.href = "#contact";
    if (a.closest(".hero-actions")) a.textContent = "Contact us";
    if (a.closest(".contact-list")) a.closest("li").hidden = true; // no number yet
  }
});
$$("[data-email]").forEach(a => { a.href = `mailto:${CONFIG.email}`; a.textContent = CONFIG.email; });

/* Mobile menu */
const toggle = $("#menuToggle"), nav = $("#mainNav");
if (toggle && nav) {
  const setMenu = open => {
    nav.classList.toggle("open", open);
    toggle.setAttribute("aria-expanded", open);
    toggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
  };
  toggle.addEventListener("click", () => setMenu(!nav.classList.contains("open")));
  nav.addEventListener("click", e => { if (e.target.closest("a")) setMenu(false); });
  addEventListener("keydown", e => { if (e.key === "Escape") setMenu(false); });
}

/* Enquiry form */
const form = $("#enquiryForm");
if (form) {
  const msg = $(".form-msg", form);
  const say = (text, kind) => { msg.textContent = text; msg.className = `form-msg ${kind}`; };
  const MB = 1024 * 1024;

  form.addEventListener("submit", async e => {
    e.preventDefault();
    $$(".invalid", form).forEach(el => el.classList.remove("invalid"));
    const required = $$("[required]", form).filter(el => el.type === "checkbox" ? !el.checked : !el.value.trim());
    if (required.length) {
      required.forEach(el => el.classList.add("invalid"));
      required[0].focus();
      return say("Please fill in the highlighted fields and tick the consent box.", "err");
    }
    const phone = form.phone.value.replace(/[\s\-()+]/g, "");
    if (!/^\d{10,13}$/.test(phone)) { form.phone.classList.add("invalid"); form.phone.focus(); return say("Please enter a valid mobile number.", "err"); }
    const files = [...form.files.files];
    if (files.length > 5) return say("Please attach up to 5 files.", "err");
    if (files.some(f => f.size > 15 * MB)) return say("Each file must be under 15 MB.", "err");

    // Static preview hosting has no server behind it
    if (location.protocol === "file:" || location.hostname.endsWith(".github.io")) {
      return say(`Online enquiries are not active on this preview yet, so nothing was sent. Please email ${CONFIG.email}.`, "err");
    }

    const button = $("button[type=submit]", form);
    button.disabled = true;
    say("Sending…", "");
    try {
      const res = await fetch("/api/enquiry", { method: "POST", body: new FormData(form) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Something went wrong. Please try again.");
      form.reset();
      say("Thank you. Your enquiry has been received.", "ok");
    } catch (err) {
      say(err.message, "err");
    } finally {
      button.disabled = false;
    }
  });
}
