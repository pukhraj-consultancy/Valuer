/* ===== Contact details ===== */
const CONFIG = {
  phone: "+91 98262 44220",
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

/* Gentle reveal on scroll */
document.documentElement.classList.add("js");
if ("IntersectionObserver" in window) {
  const io = new IntersectionObserver(entries => entries.forEach(en => {
    if (en.isIntersecting) { en.target.classList.add("visible"); io.unobserve(en.target); }
  }), { threshold: 0.08 });
  $$(".section-head, .services, .about-grid, .banks, .projects, .collab, .steps, .docs, .faq, .contact-grid").forEach(el => { el.classList.add("reveal"); io.observe(el); });
}

/* Enquiry form */
const form = $("#enquiryForm");
const STATIC = location.protocol === "file:" || location.hostname.endsWith(".github.io");
if (form) {
  if (STATIC) {
    // Files cannot travel through an email link: ask for them to be attached in the email instead
    const file = $(".file", form);
    if (file) file.hidden = true;
    $("button[type=submit]", form).textContent = "Send enquiry by email";
    const tip = document.createElement("p");
    tip.className = "form-tip";
    tip.textContent = "Pressing the button opens your email app with these details filled in. You can attach documents there.";
    $("button[type=submit]", form).before(tip);
  }
  // "Send a collaboration request" picks that option in the form
  const locLabel = $(".loc-label", form);
  const syncService = () => { if (locLabel) locLabel.textContent = form.service.value === "Collaboration" ? "Your city" : "Property location"; };
  form.service.addEventListener("change", syncService);
  $$("[data-pick]").forEach(a => a.addEventListener("click", () => { form.service.value = a.dataset.pick; syncService(); }));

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

    // On static hosting (no server) the enquiry is sent through the visitor's email app
    if (STATIC) {
      const v = n => (form[n]?.value || "").trim();
      const lines = [
        `Name: ${v("name")}`, `Mobile: ${v("phone")}`, v("email") && `Email: ${v("email")}`,
        `Service: ${v("service")}`, v("ptype") && `Property type: ${v("ptype")}`,
        `${v("service") === "Collaboration" ? "City" : "Property location"}: ${v("location")}`,
        v("institution") && `Bank / firm / institution: ${v("institution")}`,
        v("message") && `\nDetails:\n${v("message").slice(0, 1500)}`,
        "\n(Please attach any documents to this email before sending.)"
      ].filter(Boolean);
      const subject = `${v("service") === "Collaboration" ? "Collaboration request" : "Valuation enquiry"}: ${v("service")} – ${v("name")}`;
      location.href = `mailto:${CONFIG.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(lines.join("\n"))}`;
      return say(`Your email app should now be open with the enquiry filled in. Please press Send there. If nothing opened, email ${CONFIG.email} or call ${CONFIG.phone}.`, "ok");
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
