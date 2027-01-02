# TechAstra Portfolio — Lightweight Backend

A **zero-dependency Node.js backend** (`node >= 18`) providing instant live CRUD for every section, real photo & file uploads, a Contact Form Messages Inbox, and strict security controls.

> **Important Note about GitHub Pages:** GitHub Pages is static-only and cannot run server-side code. You have **two fully operational options**:
> 1. **GitHub Pages Only (Zero Server Needed):** Open `/masteradmin/` on GitHub Pages, switch to the **GitHub Pages** tab, and sign in with a Fine-Grained Personal Access Token (`Contents: Read & Write` only). Every edit, photo, and file commits directly to your repo and GitHub Pages auto-redeploys!
> 2. **Lightweight Backend (`server/server.js`):** Run locally or deploy to Render / Railway / Fly.io / a VPS for instant real-time updates (no rebuild delay) and a built-in Contact Messages Inbox.

## Quick Start (Local)

1. Configure your admin username and password (stored securely as a salted `scrypt` hash in `server/config.json`, which is gitignored):
   ```bash
   node server/setup.js
   ```
2. Start the server:
   ```bash
   node server/server.js
   ```
3. Open:
   - Portfolio: `http://127.0.0.1:3000/`
   - Master Admin: `http://127.0.0.1:3000/masteradmin/`

## Deploying the Backend (Optional)

Set environment variables on your host (Render, Railway, Fly.io, VPS):
- `HOST=0.0.0.0`
- `PORT=3000` (or host-assigned port)
- `ADMIN_USER=your-admin-username`
- `ADMIN_PASSWORD_HASH=scrypt$...` (generate using `node server/setup.js --print-hash`)
- `ALLOWED_ORIGINS=https://lokeshprasai.com.np`
- `COOKIE_SECURE=true`

Then in Master Admin → **Publish & Storage**, enter your deployed backend URL in `Public API Base URL`.

## Security Controls Built In
- Zero hardcoded passwords or backdoors (`503` until credentials are configured)
- Salted `scrypt` password hashing + `crypto.timingSafeEqual`
- `HttpOnly; SameSite=Strict` session cookies (tokens hashed with SHA-256 on disk)
- Mandatory `X-CSRF-Token` on all mutating API requests
- Sliding-window rate limiting on login & contact endpoints
- Extension allowlist + magic-byte validation on uploads (no `.svg`/`.html`/`.js` uploads)
- Strict path traversal protection & hidden/server directory blocking
- Atomic writes updating `data/site-data.json`, `data/config.js`, and `sitemap.xml` together
