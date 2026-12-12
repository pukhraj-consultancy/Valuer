const $ = s => document.querySelector(s);
let rows = [], statuses = [];

/* Visitor data is only ever inserted as text, never as HTML */
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

async function api(url, method = "GET", body) {
  const res = await fetch("/api/admin/" + url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && url !== "login") show(false);
  if (!res.ok) throw new Error(data.error || "Request failed");
  return data;
}

function show(signedIn) {
  $("#login").hidden = signedIn;
  $("#app").hidden = !signedIn;
}

async function load() {
  try {
    const data = await api("enquiries");
    rows = data.rows;
    statuses = data.statuses;
    show(true);
    render();
  } catch (e) {
    if ($("#app").hidden) show(false);
    else alert(e.message);
  }
}

const FIELDS = [["Mobile", "phone"], ["Email", "email"], ["Service", "service"], ["Property type", "property_type"],
  ["Location", "location"], ["Bank / institution", "institution"], ["Details", "message"]];

function card(row) {
  const badge = el("span", { className: "badge", textContent: row.status });
  badge.dataset.status = row.status;
  const list = el("dl");
  for (const [label, key] of FIELDS) {
    if (row[key] === null || row[key] === "") continue;
    list.append(el("dt", { textContent: label }), el("dd", { textContent: row[key] }));
  }

  const files = el("div", { className: "files" });
  for (const f of row.files || []) {
    files.append(el("a", { href: `/api/admin/files/${f.id}`, textContent: `⬇ ${f.original_name} (${(f.size / 1048576).toFixed(1)} MB)` }));
  }

  const select = el("select", { ariaLabel: "Status" }, ...statuses.map(s => el("option", { textContent: s, selected: s === row.status })));
  select.onchange = async () => {
    try {
      await api(`enquiries/${row.id}`, "PATCH", { status: select.value });
      row.status = badge.textContent = badge.dataset.status = select.value;
    } catch (e) { alert(e.message); }
  };

  const notes = el("textarea", { rows: 2, value: row.notes, placeholder: "Private notes", ariaLabel: "Private notes" });
  const save = el("button", { textContent: "Save note" });
  save.onclick = async () => {
    try {
      await api(`enquiries/${row.id}`, "PATCH", { notes: notes.value });
      row.notes = notes.value;
      save.textContent = "Saved ✓";
    } catch (e) { alert(e.message); }
  };
  notes.oninput = () => (save.textContent = "Save note");

  const remove = el("button", { textContent: "Delete", className: "danger" });
  remove.onclick = async () => {
    if (!confirm(`Permanently delete this enquiry${row.files?.length ? " and its files" : ""}?`)) return;
    try { await api(`enquiries/${row.id}`, "DELETE"); load(); } catch (e) { alert(e.message); }
  };

  return el("details", { className: "card item" },
    el("summary", {},
      el("strong", { textContent: `#${row.id} ${row.name}` }),
      el("span", { textContent: `${row.service} · ${row.location}` }),
      badge,
      el("time", { textContent: new Date(row.created_at).toLocaleString("en-IN") })),
    list, files,
    el("div", { className: "actions" }, select, notes, save, remove));
}

function render() {
  const q = $("#search").value.trim().toLowerCase();
  const found = rows.filter(r => !q || [r.name, r.phone, r.email, r.location, r.institution, r.service, r.status].join(" ").toLowerCase().includes(q));
  $("#count").textContent = `${found.length} enquir${found.length === 1 ? "y" : "ies"}`;
  $("#list").replaceChildren(...(found.length ? found.map(card) : [el("p", { className: "empty", textContent: "No enquiries yet." })]));
}

$("#login").onsubmit = async e => {
  e.preventDefault();
  $("#loginError").textContent = "";
  try {
    await api("login", "POST", { password: $("#password").value });
    $("#password").value = "";
    load();
  } catch (err) { $("#loginError").textContent = err.message; }
};
$("#logout").onclick = async () => { await api("logout", "POST").catch(() => {}); rows = []; $("#list").replaceChildren(); show(false); };
$("#refresh").onclick = load;
$("#search").oninput = render;
load();
