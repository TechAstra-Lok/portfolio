# Lokesh Prasai | TechAstra Solutions Portfolio

Modern, security-hardened portfolio website with **Light/Dark theme switching**, a **Project Gallery + Lightbox**, a **Files & Downloads section**, an **interactive CLI terminal**, a **full-CRUD Master Admin Panel** (`/masteradmin/`), and **dual live backend support** (zero-server GitHub Pages API **plus** an optional zero-dependency Node.js backend).

## Hosting & Live CRUD Options

### Option 1: GitHub Pages (Zero Server Required)
1. Host this repository on GitHub Pages (domain configured via `CNAME`).
2. Visit `https://lokeshprasai.com.np/masteradmin/` and choose the **GitHub Pages** tab.
3. Sign in with a **Fine-Grained GitHub Personal Access Token** (`Contents: Read & Write` on this repository only).
   - Your token is verified live against GitHub's API and stored only in `sessionStorage` (cleared automatically on logout or tab close).
   - Edit any item, upload photos/files, and click **Publish to GitHub**. It commits `data/site-data.json`, `data/config.js`, `sitemap.xml`, and uploaded media directly to your repo, triggering live deployment.

### Option 2: Lightweight Node.js Backend (`server/`)
Run locally or deploy to Render / Railway / Fly.io / a VPS for instant real-time updates (zero rebuild delay) and a built-in Contact Messages Inbox:
```bash
node server/setup.js
node server/server.js
```
See [`server/README.md`](./server/README.md) for full instructions and environment variables.

## Folder Structure
- `index.html` — Main portfolio site (hardened CSP, mobile drawer, lightbox, files section)
- `blog.html` — Dynamic blog article viewer (`blog.html?id=...`) with sanitized HTML & prev/next navigation
- `404.html` — Custom themed 404 page for GitHub Pages
- `data/config.js` & `data/site-data.json` — Synchronized `SITE_DATA` configuration
- `data/runtime.js` — Runtime backend detection flag (overridden dynamically by `server/server.js`)
- `assets/sanitize.js` — Shared XSS/URL/HTML allowlist sanitizer
- `assets/style.css` — Responsive Light/Dark styles
- `assets/theme-init.js` — Runs in `<head>` to prevent theme flash on load
- `assets/app.js` — Safe dynamic rendering, live preview sync, lightbox, contact form, terminal
- `assets/placeholders/` — Clean SVG fallbacks used until real photos are uploaded
- `assets/gallery/` — Project screenshots
- `assets/files/` — Uploaded downloadable files & documents (PDFs, resumes, certificates)
- `masteradmin/` — Authenticated full-CRUD Sidebar Admin Panel
- `server/` — Zero-dependency hardened Node.js backend (`server.js`, `setup.js`)
- `CNAME`, `robots.txt`, `sitemap.xml`, `BingSiteAuth.xml`, `.nojekyll` — Domain, SEO & GitHub Pages config

## Security Fixes Included
- Removed all DOM/stored XSS vectors (strict HTML allowlist sanitizer, attribute escaping, URL/protocol checks, FontAwesome class allowlist, skill bar clamping)
- Strict `<meta>` Content Security Policy (`script-src 'self'`, zero inline handlers)
- Eliminated unauthenticated admin editing & zero hardcoded passwords/backdoors
- Salted `scrypt` auth, `HttpOnly; SameSite=Strict` sessions, CSRF protection, rate limiting, magic-byte upload validation, and path traversal prevention in `server/server.js`
- CSV formula injection protection on message export and honeypot spam protection on the contact form
