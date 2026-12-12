"use strict";
/* Valuer website backend: serves the site, stores enquiries, provides the admin area.
   No npm packages needed (Node 24+). */
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { DatabaseSync } = require("node:sqlite");

const ROOT = path.join(__dirname, "..");
const SITE = path.join(ROOT, "website");
const ADMIN = path.join(__dirname, "admin");
const DATA = process.env.DATA_DIR || path.join(ROOT, "data"); // never served to the public
const UPLOADS = path.join(DATA, "uploads");
fs.mkdirSync(UPLOADS, { recursive: true });

/* ---------- Settings (.env) ---------- */
const ENV_FILE = path.join(ROOT, ".env");
if (!fs.existsSync(ENV_FILE)) {
  const password = crypto.randomBytes(12).toString("base64url");
  fs.writeFileSync(ENV_FILE, `ADMIN_PASSWORD=${password}\nPORT=8100\nHOST=127.0.0.1\n`);
  console.log("Created .env with a new admin password. Open that file to see it.");
}
process.loadEnvFile(ENV_FILE);
const PORT = Number(process.env.PORT) || 8100;
const HOST = process.env.HOST || "127.0.0.1";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "";
const PRODUCTION = process.env.NODE_ENV === "production"; // set once the site runs on HTTPS
if (ADMIN_PASSWORD.length < 10) {
  console.error("ADMIN_PASSWORD in .env must be at least 10 characters.");
  process.exit(1);
}

/* ---------- Database ---------- */
const db = new DatabaseSync(path.join(DATA, "valuer.db"));
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS enquiries (
    id INTEGER PRIMARY KEY, created_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'New', notes TEXT NOT NULL DEFAULT '',
    name TEXT, phone TEXT, email TEXT, service TEXT, property_type TEXT, location TEXT, institution TEXT,
    message TEXT, consent_at TEXT
  );
  CREATE TABLE IF NOT EXISTS files (
    id INTEGER PRIMARY KEY, enquiry_id INTEGER NOT NULL REFERENCES enquiries(id) ON DELETE CASCADE,
    original_name TEXT, stored_name TEXT, mime TEXT, size INTEGER
  );
`);
const STATUSES = ["New", "Quoted", "In progress", "Report issued", "Closed"];

/* ---------- Helpers ---------- */
const MB = 1024 * 1024;
class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function send(res, status, body, type = "application/json; charset=utf-8", headers = {}) {
  const data = type.startsWith("application/json") ? JSON.stringify(body) : body;
  res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store", ...headers });
  res.end(data);
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const tooBig = new HttpError(413, "That upload is too large.");
    if (Number(req.headers["content-length"]) > limit) { req.resume(); return reject(tooBig); }
    const chunks = [];
    let size = 0;
    req.on("data", chunk => {
      size += chunk.length;
      if (size > limit) { chunks.length = 0; return reject(tooBig); }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

async function readForm(req, limit) {
  const body = await readBody(req, limit);
  try {
    return await new Request("http://local/", { method: "POST", headers: { "content-type": req.headers["content-type"] || "" }, body }).formData();
  } catch {
    throw new HttpError(400, "The form data could not be read.");
  }
}

async function readJson(req) {
  if (!String(req.headers["content-type"]).startsWith("application/json")) throw new HttpError(415, "Expected JSON.");
  try { return JSON.parse((await readBody(req, 64 * 1024)).toString("utf8")) || {}; }
  catch (e) { throw e.status ? e : new HttpError(400, "Invalid JSON."); }
}

const text = (form, key, max) => String(form.get(key) ?? "").trim().slice(0, max);
function need(value, message) { if (!value) throw new HttpError(400, message); return value; }

/* Simple in-memory rate limit per visitor */
const hits = new Map();
function rateLimit(req, bucket, max, windowMs) {
  // Behind a hosting proxy set TRUST_PROXY=1 so each visitor is counted separately.
  const ip = (process.env.TRUST_PROXY && String(req.headers["x-forwarded-for"] || "").split(",").pop().trim()) || req.socket.remoteAddress;
  const key = `${bucket}:${ip}`, now = Date.now();
  const recent = (hits.get(key) || []).filter(t => now - t < windowMs);
  if (recent.length >= max) throw new HttpError(429, "Too many attempts. Please try again later.");
  recent.push(now);
  hits.set(key, recent);
}

/* Accept a file only if its first bytes match an allowed type (the name is not trusted) */
function sniff(buf) {
  if (buf.subarray(0, 5).toString() === "%PDF-") return { ext: ".pdf", mime: "application/pdf" };
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: ".jpg", mime: "image/jpeg" };
  if (buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return { ext: ".png", mime: "image/png" };
  if (buf.subarray(4, 8).toString() === "ftyp" && /^(heic|heix|mif1|msf1|heim|heis|hevc)$/.test(buf.subarray(8, 12).toString())) return { ext: ".heic", mime: "image/heic" };
  return null;
}

/* ---------- Public enquiry form ---------- */
const SERVICES = ["Bank valuation", "IBBI valuation (IBC / Companies Act)", "LIE / TEV", "Tax valuation", "Collaboration", "Other"];

async function createEnquiry(req, res) {
  rateLimit(req, "enquiry", 8, 60 * 60 * 1000);
  const form = await readForm(req, 80 * MB);
  if (text(form, "website", 100)) return send(res, 201, { ok: true }); // honeypot: bots fill this in

  const name = need(text(form, "name", 120), "Please enter your name.");
  const phone = text(form, "phone", 20);
  need(/^\d{10,13}$/.test(phone.replace(/[\s\-()+]/g, "")), "Please enter a valid mobile number.");
  const email = text(form, "email", 200).toLowerCase();
  if (email) need(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), "Please enter a valid email or leave it empty.");
  const service = text(form, "service", 60);
  need(SERVICES.includes(service), "Please choose a service.");
  const location = need(text(form, "location", 300), "Please enter the property location.");
  need(form.get("consent"), "Please accept the privacy notice.");

  const uploads = form.getAll("files").filter(f => typeof f !== "string" && f.size > 0);
  need(uploads.length <= 5, "Maximum 5 files.");
  const checked = [];
  for (const file of uploads) {
    if (file.size > 15 * MB) throw new HttpError(400, `${file.name}: larger than 15 MB.`);
    const buf = Buffer.from(await file.arrayBuffer());
    const kind = sniff(buf);
    if (!kind) throw new HttpError(400, `${file.name}: only PDF, JPG, PNG or HEIC files are accepted.`);
    checked.push({ buf, ...kind, original: path.basename(file.name).slice(0, 150), stored: crypto.randomUUID() + kind.ext });
  }

  const now = new Date().toISOString();
  const written = [];
  db.exec("BEGIN");
  try {
    const { lastInsertRowid: id } = db.prepare(`INSERT INTO enquiries
      (created_at, name, phone, email, service, property_type, location, institution, message, consent_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)`).run(
      now, name, phone, email, service, text(form, "ptype", 60), location, text(form, "institution", 150), text(form, "message", 3000), now);
    const addFile = db.prepare("INSERT INTO files (enquiry_id, original_name, stored_name, mime, size) VALUES (?,?,?,?,?)");
    for (const f of checked) {
      const target = path.join(UPLOADS, f.stored);
      fs.writeFileSync(target, f.buf, { flag: "wx" });
      written.push(target);
      addFile.run(id, f.original, f.stored, f.mime, f.buf.length);
    }
    db.exec("COMMIT");
    console.log(`New enquiry #${id}`);
    send(res, 201, { ok: true });
  } catch (e) {
    db.exec("ROLLBACK");
    written.forEach(f => fs.rmSync(f, { force: true }));
    throw e;
  }
}

/* ---------- Admin ---------- */
const sessions = new Map(); // token -> expiry
const SESSION_MS = 8 * 60 * 60 * 1000;
const hash = s => crypto.createHash("sha256").update(String(s)).digest();
const sessionToken = req => /(?:^|;\s*)sid=([\w-]+)/.exec(req.headers.cookie || "")?.[1];
const signedIn = req => (sessions.get(sessionToken(req)) || 0) > Date.now();
const cookie = (value, age) => `sid=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}${PRODUCTION ? "; Secure" : ""}`;

async function login(req, res) {
  rateLimit(req, "login", 8, 15 * 60 * 1000);
  const { password } = await readJson(req);
  if (!crypto.timingSafeEqual(hash(password), hash(ADMIN_PASSWORD))) throw new HttpError(401, "Wrong password.");
  const token = crypto.randomBytes(32).toString("base64url");
  sessions.set(token, Date.now() + SESSION_MS);
  send(res, 200, { ok: true }, undefined, { "Set-Cookie": cookie(token, SESSION_MS / 1000) });
}

function exportCsv(res) {
  const rows = db.prepare("SELECT * FROM enquiries ORDER BY id DESC").all();
  const cols = db.prepare("SELECT name FROM pragma_table_info('enquiries')").all().map(c => c.name);
  const cell = v => {
    let s = String(v ?? "");
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // stop spreadsheet formula injection
    return `"${s.replace(/"/g, '""')}"`;
  };
  const csv = "﻿" + [cols, ...rows.map(r => cols.map(c => r[c]))].map(r => r.map(cell).join(",")).join("\r\n");
  send(res, 200, csv, "text/csv; charset=utf-8", { "Content-Disposition": 'attachment; filename="enquiries.csv"' });
}

async function adminApi(req, res, route) {
  if (route === "/api/admin/login" && req.method === "POST") return login(req, res);
  if (!signedIn(req)) throw new HttpError(401, "Please sign in.");

  if (route === "/api/admin/logout" && req.method === "POST") {
    sessions.delete(sessionToken(req));
    return send(res, 200, { ok: true }, undefined, { "Set-Cookie": cookie("", 0) });
  }
  if (route === "/api/admin/enquiries" && req.method === "GET") {
    const files = db.prepare("SELECT id, original_name, size FROM files WHERE enquiry_id = ?");
    const rows = db.prepare("SELECT * FROM enquiries ORDER BY id DESC").all().map(r => ({ ...r, files: files.all(r.id) }));
    return send(res, 200, { statuses: STATUSES, rows });
  }
  if (route === "/api/admin/export" && req.method === "GET") return exportCsv(res);

  let m;
  if ((m = /^\/api\/admin\/enquiries\/(\d+)$/.exec(route))) {
    const id = Number(m[1]);
    if (req.method === "PATCH") {
      const body = await readJson(req);
      if (body.status !== undefined) {
        need(STATUSES.includes(body.status), "Unknown status.");
        db.prepare("UPDATE enquiries SET status = ? WHERE id = ?").run(body.status, id);
      }
      if (body.notes !== undefined) db.prepare("UPDATE enquiries SET notes = ? WHERE id = ?").run(String(body.notes).slice(0, 4000), id);
      return send(res, 200, { ok: true });
    }
    if (req.method === "DELETE") {
      const stored = db.prepare("SELECT stored_name FROM files WHERE enquiry_id = ?").all(id);
      db.prepare("DELETE FROM enquiries WHERE id = ?").run(id);
      stored.forEach(f => fs.rmSync(path.join(UPLOADS, f.stored_name), { force: true }));
      return send(res, 200, { ok: true });
    }
  }
  if ((m = /^\/api\/admin\/files\/(\d+)$/.exec(route)) && req.method === "GET") {
    const file = db.prepare("SELECT * FROM files WHERE id = ?").get(Number(m[1]));
    if (!file) throw new HttpError(404, "File not found.");
    const buf = fs.readFileSync(path.join(UPLOADS, file.stored_name));
    return send(res, 200, buf, file.mime, { "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.original_name).replace(/['()*]/g, "_")}` });
  }
  throw new HttpError(404, "Not found.");
}

/* ---------- Static files ---------- */
const SITE_URL = (process.env.SITE_URL || "").replace(/\/+$/, ""); // e.g. https://www.yourdomain.in

const TYPES = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp",
  ".ico": "image/x-icon", ".xml": "application/xml; charset=utf-8", ".txt": "text/plain; charset=utf-8", ".woff2": "font/woff2"
};

function serveStatic(req, res, pathname) {
  if (req.method !== "GET" && req.method !== "HEAD") throw new HttpError(405, "Method not allowed.");
  if (pathname === "/robots.txt") {
    return send(res, 200, `User-agent: *\nDisallow: /admin\nDisallow: /api/\n${SITE_URL ? `Sitemap: ${SITE_URL}/sitemap.xml\n` : ""}`, "text/plain; charset=utf-8");
  }
  let base = SITE, rel = pathname;
  if (pathname === "/admin") return send(res, 301, "", "text/plain", { Location: "/admin/" });
  if (pathname.startsWith("/admin/")) { base = ADMIN; rel = pathname.slice(6); }
  if (rel.endsWith("/")) rel += "index.html";
  const file = path.join(base, path.normalize(rel));
  const type = TYPES[path.extname(file).toLowerCase()];
  if (!file.startsWith(base + path.sep) || !type || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    return send(res, 404, "Page not found", "text/plain; charset=utf-8");
  }
  let body = fs.readFileSync(file);
  // On your own domain, point canonical links and the sitemap at it instead of the GitHub preview address
  if (SITE_URL && base === SITE && (type.startsWith("text/html") || type.startsWith("application/xml"))) {
    body = body.toString("utf8").replaceAll("https://pukhraj-consultancy.github.io/Valuer/", SITE_URL + "/");
  }
  send(res, 200, body, type);
}

/* ---------- Server ---------- */
const CSP = [
  "default-src 'self'", "script-src 'self'", "style-src 'self'", "font-src 'self'",
  "img-src 'self' data: blob:", "connect-src 'self'",
  "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'"
].join("; ");

setInterval(() => {
  const now = Date.now();
  sessions.forEach((expiry, token) => expiry < now && sessions.delete(token));
  hits.forEach((times, key) => times.every(t => now - t > 60 * 60 * 1000) && hits.delete(key));
}, 10 * 60 * 1000).unref();

const server = http.createServer(async (req, res) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Content-Security-Policy", CSP);
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  if (PRODUCTION) res.setHeader("Strict-Transport-Security", "max-age=31536000");
  try {
    let pathname;
    try { pathname = decodeURIComponent(new URL(req.url, "http://local").pathname); }
    catch { throw new HttpError(400, "Bad address."); }

    if (!pathname.startsWith("/api/")) return serveStatic(req, res, pathname);

    // Refuse writes sent from other websites
    const origin = req.headers.origin;
    if (req.method !== "GET" && origin && URL.parse(origin)?.host !== req.headers.host) throw new HttpError(403, "Not allowed.");

    if (pathname === "/api/enquiry" && req.method === "POST") return await createEnquiry(req, res);
    if (pathname.startsWith("/api/admin/")) return await adminApi(req, res, pathname);
    throw new HttpError(404, "Not found.");
  } catch (e) {
    if (!e.status) console.error(e);
    if (!res.headersSent) send(res, e.status || 500, { error: e.status ? e.message : "Something went wrong. Please try again." });
  }
});

server.requestTimeout = 120000;
server.headersTimeout = 15000;
server.listen(PORT, HOST, () => console.log(`Website: http://localhost:${PORT}/   Admin: http://localhost:${PORT}/admin/`));
