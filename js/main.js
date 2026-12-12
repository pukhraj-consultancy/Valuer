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
