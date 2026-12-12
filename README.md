# Pukhraj Engineering Consultancy – valuer website

- `website/` – the public site (static HTML/CSS/JS). Published on GitHub Pages from the `gh-pages` branch.
- `server/` – Node.js backend (Node 24+, no packages): serves the site, stores enquiries in `data/valuer.db`, admin page at `/admin/`.

## Run locally

Double-click **Start website.bat**, or run `node server/server.js`, then open http://localhost:8100/.
The first start creates `.env` with a random admin password (never committed).

## Before launch

- Add the phone / WhatsApp number in `website/js/main.js` (`CONFIG`).
- With your own domain, set `SITE_URL` in `.env`; canonical links and the sitemap switch to it.
- GitHub Pages has no backend, so the enquiry form only works where `server/server.js` runs.
