'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// ---------- Configuration ----------

const ROOT_DIR = path.resolve(__dirname, '..');
const MUTABLE_ROOT = process.env.DATA_ROOT ? path.resolve(process.env.DATA_ROOT) : ROOT_DIR;
const IS_CUSTOM_DATA_ROOT = MUTABLE_ROOT !== ROOT_DIR;

const DATA_DIR = path.join(MUTABLE_ROOT, 'data');
const ASSETS_DIR = path.join(MUTABLE_ROOT, 'assets');
const GALLERY_DIR = path.join(ASSETS_DIR, 'gallery');
const FILES_DIR = path.join(ASSETS_DIR, 'files');
const STORAGE_DIR = IS_CUSTOM_DATA_ROOT ? path.join(MUTABLE_ROOT, 'storage') : path.join(__dirname, 'storage');

const SITE_JSON_PATH = path.join(DATA_DIR, 'site-data.json');
const CONFIG_JS_PATH = path.join(DATA_DIR, 'config.js');
const SITEMAP_PATH = path.join(MUTABLE_ROOT, 'sitemap.xml');
const AUTH_CONFIG_PATH = IS_CUSTOM_DATA_ROOT ? path.join(MUTABLE_ROOT, 'auth-config.json') : path.join(__dirname, 'config.json');
const SESSIONS_PATH = path.join(STORAGE_DIR, 'sessions.json');
const MESSAGES_PATH = path.join(STORAGE_DIR, 'messages.json');

const PORT = Math.max(1, Math.min(65535, parseInt(process.env.PORT || '3000', 10) || 3000));
const HOST = process.env.HOST || '127.0.0.1';
const COOKIE_SECURE = process.env.COOKIE_SECURE === 'true';
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_JSON_BYTES = 2 * 1024 * 1024; // 2 MB
const MAX_UPLOAD_JSON_BYTES = 12 * 1024 * 1024; // 12 MB JSON envelope
const MAX_UPLOAD_RAW_BYTES = 8 * 1024 * 1024; // 8 MB decoded file
const SESSION_COOKIE_NAME = 'techastra_sid';

const ALLOWED_ORIGINS = new Set(
    String(process.env.ALLOWED_ORIGINS || '')
        .split(',')
        .map(s => s.trim().replace(/\/+$/, ''))
        .filter(Boolean)
);

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.xml': 'application/xml; charset=utf-8',
    '.txt': 'text/plain; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.ico': 'image/x-icon',
    '.pdf': 'application/pdf',
    '.csv': 'text/csv; charset=utf-8',
    '.zip': 'application/zip',
    '.doc': 'application/msword',
    '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
};

const ALLOWED_IMAGE_EXTS = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp']);
const ALLOWED_FILE_EXTS = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'pdf', 'txt', 'doc', 'docx', 'csv', 'xlsx', 'pptx', 'zip']);

// Ensure directories exist
[DATA_DIR, ASSETS_DIR, GALLERY_DIR, FILES_DIR, STORAGE_DIR].forEach(dir => {
    fs.mkdirSync(dir, { recursive: true });
});

// Seed initial data & media into custom DATA_ROOT (e.g. Fly.io volume /data) on first boot
if (IS_CUSTOM_DATA_ROOT) {
    const seedFileIfMissing = (src, dest) => {
        if (fs.existsSync(src) && !fs.existsSync(dest)) {
            fs.mkdirSync(path.dirname(dest), { recursive: true });
            fs.copyFileSync(src, dest);
        }
    };
    const seedDir = (srcDir, destDir, imagesOnly) => {
        if (!fs.existsSync(srcDir)) return;
        for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
            if (!entry.isFile() || entry.name.startsWith('.')) continue;
            const ext = path.extname(entry.name).slice(1).toLowerCase();
            if (!ALLOWED_FILE_EXTS.has(ext)) continue;
            if (imagesOnly && !ALLOWED_IMAGE_EXTS.has(ext)) continue;
            seedFileIfMissing(path.join(srcDir, entry.name), path.join(destDir, entry.name));
        }
    };
    seedFileIfMissing(path.join(ROOT_DIR, 'data', 'site-data.json'), SITE_JSON_PATH);
    seedFileIfMissing(path.join(ROOT_DIR, 'data', 'config.js'), CONFIG_JS_PATH);
    seedDir(path.join(ROOT_DIR, 'assets'), ASSETS_DIR, true);
    seedDir(path.join(ROOT_DIR, 'assets', 'gallery'), GALLERY_DIR, false);
    seedDir(path.join(ROOT_DIR, 'assets', 'files'), FILES_DIR, false);
}

// ---------- Atomic File Helpers ----------

function writeFileAtomic(targetPath, content, mode) {
    const tmp = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, content, mode ? { mode } : undefined);
    fs.renameSync(tmp, targetPath);
}

function readJsonSafe(filePath, fallback) {
    try {
        if (!fs.existsSync(filePath)) return fallback;
        return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch (_err) {
        return fallback;
    }
}

// ---------- Password Hashing & Auth ----------

function hashPassword(password) {
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(password, salt, 64).toString('hex');
    return `scrypt$${salt}$${derived}`;
}

function verifyPassword(password, storedHash) {
    if (typeof password !== 'string' || typeof storedHash !== 'string') return false;
    const parts = storedHash.split('$');
    if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
    const [, salt, hexHash] = parts;
    if (!salt || !hexHash) return false;
    try {
        const expected = Buffer.from(hexHash, 'hex');
        const actual = crypto.scryptSync(password, salt, expected.length);
        if (expected.length !== actual.length) return false;
        return crypto.timingSafeEqual(expected, actual);
    } catch (_err) {
        return false;
    }
}

function loadAuthCredentials() {
    const envUser = (process.env.ADMIN_USER || '').trim();
    const envHash = (process.env.ADMIN_PASSWORD_HASH || '').trim();
    const envPlain = process.env.ADMIN_PASSWORD || '';

    if (envUser && envHash) {
        return { source: 'env', adminUser: envUser, passwordHash: envHash };
    }
    if (envUser && envPlain && envPlain.length >= 10) {
        return { source: 'env-plain', adminUser: envUser, passwordHash: hashPassword(envPlain) };
    }

    const fileCfg = readJsonSafe(AUTH_CONFIG_PATH, null);
    if (fileCfg && fileCfg.adminUser && fileCfg.passwordHash) {
        return { source: 'file', adminUser: String(fileCfg.adminUser), passwordHash: String(fileCfg.passwordHash) };
    }
    return null;
}

let authCreds = loadAuthCredentials();

// ---------- Sessions (hashed tokens stored on disk) ----------

function hashSessionToken(token) {
    return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function loadSessions() {
    const raw = readJsonSafe(SESSIONS_PATH, {});
    const now = Date.now();
    const clean = {};
    if (raw && typeof raw === 'object') {
        for (const [k, v] of Object.entries(raw)) {
            if (v && Number(v.expiresAt) > now && v.username && v.csrfToken) {
                clean[k] = v;
            }
        }
    }
    return clean;
}

let sessions = loadSessions();

function persistSessions() {
    writeFileAtomic(SESSIONS_PATH, JSON.stringify(sessions, null, 2) + '\n', 0o600);
}

function parseCookies(req) {
    const out = {};
    const header = req.headers.cookie;
    if (!header) return out;
    header.split(';').forEach(pair => {
        const idx = pair.indexOf('=');
        if (idx <= 0) return;
        const name = pair.slice(0, idx).trim();
        const val = pair.slice(idx + 1).trim();
        try {
            out[name] = decodeURIComponent(val);
        } catch (_err) {
            out[name] = val;
        }
    });
    return out;
}

function isHttpsRequest(req) {
    if (COOKIE_SECURE) return true;
    const proto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
    return proto === 'https';
}

function buildCookie(name, value, maxAgeSec, secure, crossSite) {
    const parts = [
        `${name}=${encodeURIComponent(value)}`,
        'Path=/',
        'HttpOnly',
        `Max-Age=${maxAgeSec}`,
        `SameSite=${crossSite ? 'None' : 'Strict'}`
    ];
    if (secure || crossSite) parts.push('Secure');
    return parts.join('; ');
}

function getSession(req) {
    const cookies = parseCookies(req);
    const token = cookies[SESSION_COOKIE_NAME];
    if (!token || token.length < 32) return null;
    const key = hashSessionToken(token);
    const sess = sessions[key];
    if (!sess) return null;
    if (Date.now() > Number(sess.expiresAt)) {
        delete sessions[key];
        persistSessions();
        return null;
    }
    return { key, ...sess };
}

function verifyCsrf(req, sess) {
    const provided = String(req.headers['x-csrf-token'] || '');
    if (!provided || !sess || !sess.csrfToken) return false;
    const a = Buffer.from(provided);
    const b = Buffer.from(sess.csrfToken);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function constantTimeEqual(a, b) {
    const bufA = Buffer.from(String(a || ''));
    const bufB = Buffer.from(String(b || ''));
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
}

// ---------- Rate Limiter ----------

const rateBuckets = new Map();

function getClientIp(req) {
    const xff = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    return xff || req.socket.remoteAddress || 'unknown';
}

function checkRateLimit(key, maxHits, windowMs) {
    const now = Date.now();
    const list = (rateBuckets.get(key) || []).filter(ts => now - ts < windowMs);
    if (list.length >= maxHits) {
        const retryAfter = Math.ceil((windowMs - (now - list[0])) / 1000);
        return { allowed: false, retryAfter };
    }
    list.push(now);
    rateBuckets.set(key, list);
    return { allowed: true, retryAfter: 0 };
}

// Periodic cleanup of expired sessions & rate buckets
setInterval(() => {
    const now = Date.now();
    let changed = false;
    for (const [k, v] of Object.entries(sessions)) {
        if (!v || now > Number(v.expiresAt)) {
            delete sessions[k];
            changed = true;
        }
    }
    if (changed) persistSessions();
    for (const [k, list] of rateBuckets.entries()) {
        const kept = list.filter(ts => now - ts < 15 * 60 * 1000);
        if (kept.length === 0) rateBuckets.delete(k);
        else rateBuckets.set(k, kept);
    }
}, 5 * 60 * 1000).unref();

// ---------- Data Loading & Sanitization ----------

function safeUrlServer(raw, allowMailTel) {
    const s = String(raw ?? '').replace(/[\u0000-\u001F\u007F]/g, '').trim();
    if (!s) return '';
    if (s.startsWith('#')) return s;
    if (s.startsWith('//') || s.includes('\\')) return '';
    if (s.startsWith('./') || s.startsWith('/')) return s;
    if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(s)) return s;
    try {
        const u = new URL(s);
        if (u.protocol === 'http:' || u.protocol === 'https:') return s;
        if (allowMailTel && (u.protocol === 'mailto:' || u.protocol === 'tel:')) return s;
    } catch (_err) {
        return '';
    }
    return '';
}

function safeSlug(raw, fallback) {
    const slug = String(raw ?? '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    return slug || fallback;
}

function safePercent(raw) {
    const match = String(raw ?? '').match(/-?\d+(?:\.\d+)?/);
    if (!match) return '0%';
    return `${Math.max(0, Math.min(100, Math.round(Number(match[0]))))}%`;
}

function safeIcon(raw, fallback) {
    const tokens = String(raw ?? '').trim().split(/\s+/).filter(Boolean);
    if (!tokens.length) return fallback;
    return tokens.every(t => /^(fa[sbrld]?|fa-[a-z0-9-]+)$/i.test(t)) ? tokens.join(' ') : fallback;
}

function safeColor(raw, fallback) {
    const v = String(raw ?? '').trim();
    return /^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(v) ? v : fallback;
}

function stripDangerousHtml(html) {
    // Defense-in-depth server-side strip in addition to frontend DOM allowlist sanitizer
    return String(html ?? '')
        .replace(/<(script|style|iframe|frame|frameset|object|embed|applet|svg|math|form)[^>]*>[\s\S]*?<\/\1>/gi, '')
        .replace(/<(script|style|iframe|frame|frameset|object|embed|applet|svg|math|form|link|meta|base)[^>]*\/?>/gi, '')
        .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
        .replace(/(href|src)\s*=\s*(["']?)\s*(?:javascript|vbscript):[^"'\s>]*/gi, '$1=$2#');
}

function str(val, maxLen) {
    return String(val ?? '').slice(0, maxLen || 4000);
}

function sanitizeSiteData(input) {
    if (!input || typeof input !== 'object' || !input.profile || typeof input.profile !== 'object') {
        throw new Error('Invalid site data schema: missing profile object.');
    }

    const meta = input.meta && typeof input.meta === 'object' ? input.meta : {};
    const theme = input.theme && typeof input.theme === 'object' ? input.theme : {};
    const settings = input.settings && typeof input.settings === 'object' ? input.settings : {};
    const profile = input.profile;
    const contact = input.contact && typeof input.contact === 'object' ? input.contact : {};
    const terminal = input.terminal && typeof input.terminal === 'object' ? input.terminal : {};
    const footer = input.footer && typeof input.footer === 'object' ? input.footer : {};
    const sections = input.sections && typeof input.sections === 'object' ? input.sections : {};

    const cleanBlogs = [];
    const seenSlugs = new Set();
    (Array.isArray(input.blogs) ? input.blogs : []).slice(0, 200).forEach((b, i) => {
        if (!b || typeof b !== 'object') return;
        let slug = safeSlug(b.id || b.title, `post-${i + 1}`);
        if (seenSlugs.has(slug)) {
            let n = 2;
            while (seenSlugs.has(`${slug}-${n}`)) n++;
            slug = `${slug}-${n}`;
        }
        seenSlugs.add(slug);
        cleanBlogs.push({
            id: slug,
            title: str(b.title, 200),
            category: str(b.category, 80),
            readTime: str(b.readTime, 40),
            date: str(b.date, 60),
            coverImage: safeUrlServer(b.coverImage, false),
            excerpt: str(b.excerpt, 600),
            link: `blog.html?id=${slug}`,
            published: b.published !== false,
            content: stripDangerousHtml(str(b.content, 200000))
        });
    });

    const cleanSections = {};
    ['about', 'skills', 'services', 'projects', 'gallery', 'files', 'blog', 'contact'].forEach(key => {
        const s = sections[key] && typeof sections[key] === 'object' ? sections[key] : {};
        cleanSections[key] = {
            subtitle: str(s.subtitle, 80),
            title: str(s.title, 120),
            description: str(s.description, 320),
            visible: s.visible !== false
        };
    });

    return {
        schemaVersion: 2,
        updatedAt: new Date().toISOString(),
        meta: {
            siteUrl: safeUrlServer(meta.siteUrl, false) || 'https://lokeshprasai.com.np',
            title: str(meta.title, 160),
            description: str(meta.description, 400),
            keywords: str(meta.keywords, 400),
            author: str(meta.author, 100),
            ogTitle: str(meta.ogTitle, 160),
            ogDescription: str(meta.ogDescription, 400),
            ogImage: safeUrlServer(meta.ogImage, false),
            googleSiteVerification: str(meta.googleSiteVerification, 200)
        },
        theme: {
            defaultTheme: theme.defaultTheme === 'dark' ? 'dark' : 'light',
            lightPrimary: safeColor(theme.lightPrimary, '#0284c7'),
            accentBlue: safeColor(theme.accentBlue, '#3b82f6'),
            accentPurple: safeColor(theme.accentPurple, '#8b5cf6'),
            accentGreen: safeColor(theme.accentGreen, '#10b981')
        },
        settings: {
            apiBaseUrl: safeUrlServer(settings.apiBaseUrl, false),
            githubOwner: str(settings.githubOwner, 100),
            githubRepo: str(settings.githubRepo, 100),
            githubBranch: str(settings.githubBranch || 'main', 80),
            showAdminLink: settings.showAdminLink === true,
            showFloatingSocials: settings.showFloatingSocials !== false,
            showTerminal: settings.showTerminal !== false
        },
        navigation: (Array.isArray(input.navigation) ? input.navigation : []).slice(0, 20).map(n => ({
            label: str(n.label, 40),
            href: safeUrlServer(n.href, false),
            visible: n.visible !== false
        })).filter(n => n.label && n.href),
        sections: cleanSections,
        profile: {
            name: str(profile.name, 120),
            nameHighlight: str(profile.nameHighlight, 60),
            brand: str(profile.brand, 120),
            badge: str(profile.badge, 120),
            title: str(profile.title, 200),
            location: str(profile.location, 160),
            availability: str(profile.availability, 160),
            email: str(profile.email, 180),
            phone: str(profile.phone, 60),
            logo: safeUrlServer(profile.logo, false),
            photo: safeUrlServer(profile.photo, false),
            resumeUrl: safeUrlServer(profile.resumeUrl, false),
            resumeLabel: str(profile.resumeLabel, 60),
            primaryCtaLabel: str(profile.primaryCtaLabel, 60),
            primaryCtaHref: safeUrlServer(profile.primaryCtaHref, true) || '#projects',
            secondaryCtaLabel: str(profile.secondaryCtaLabel, 60),
            bioShort: str(profile.bioShort, 600),
            bioParagraph1: str(profile.bioParagraph1, 2000),
            bioParagraph2: str(profile.bioParagraph2, 2000),
            stats: (Array.isArray(profile.stats) ? profile.stats : []).slice(0, 12).map(st => ({
                value: str(st.value, 30),
                label: str(st.label, 60)
            })),
            summary: (Array.isArray(profile.summary) ? profile.summary : []).slice(0, 12).map(sm => ({
                icon: safeIcon(sm.icon, 'fas fa-circle-info'),
                label: str(sm.label, 60),
                value: str(sm.value, 160)
            })),
            socials: (Array.isArray(profile.socials) ? profile.socials : []).slice(0, 20).map(so => ({
                name: str(so.name, 50),
                icon: safeIcon(so.icon, 'fas fa-link'),
                url: safeUrlServer(so.url, true),
                visible: so.visible !== false
            })).filter(so => so.url)
        },
        terminal: {
            title: str(terminal.title, 100),
            welcome: str(terminal.welcome, 300),
            prompt: str(terminal.prompt || '$', 10),
            placeholder: str(terminal.placeholder, 80),
            commands: (Array.isArray(terminal.commands) ? terminal.commands : []).slice(0, 40).map(c => ({
                name: str(c.name, 40).toLowerCase().trim(),
                output: str(c.output, 1000)
            })).filter(c => c.name)
        },
        contact: {
            formspreeId: /^[a-zA-Z0-9]*$/.test(String(contact.formspreeId || '')) ? String(contact.formspreeId || '') : '',
            useBackendInbox: contact.useBackendInbox !== false,
            emailLabel: str(contact.emailLabel, 60),
            phoneLabel: str(contact.phoneLabel, 60),
            locationLabel: str(contact.locationLabel, 60),
            availabilityLabel: str(contact.availabilityLabel, 60),
            namePlaceholder: str(contact.namePlaceholder, 80),
            emailPlaceholder: str(contact.emailPlaceholder, 80),
            subjectPlaceholder: str(contact.subjectPlaceholder, 80),
            messagePlaceholder: str(contact.messagePlaceholder, 140),
            submitButtonText: str(contact.submitButtonText, 60),
            successMessage: str(contact.successMessage, 300),
            errorMessage: str(contact.errorMessage, 300)
        },
        footer: {
            text: str(footer.text, 300),
            links: (Array.isArray(footer.links) ? footer.links : []).slice(0, 12).map(l => ({
                label: str(l.label, 50),
                href: safeUrlServer(l.href, true)
            })).filter(l => l.label && l.href)
        },
        skills: (Array.isArray(input.skills) ? input.skills : []).slice(0, 30).map(cat => ({
            category: str(cat.category, 100),
            icon: safeIcon(cat.icon, 'fas fa-layer-group'),
            visible: cat.visible !== false,
            items: (Array.isArray(cat.items) ? cat.items : []).slice(0, 30).map(it => ({
                name: str(it.name, 100),
                percent: safePercent(it.percent)
            }))
        })),
        services: (Array.isArray(input.services) ? input.services : []).slice(0, 30).map(s => ({
            title: str(s.title, 120),
            icon: safeIcon(s.icon, 'fas fa-star'),
            description: str(s.description, 1000),
            visible: s.visible !== false
        })),
        projects: (Array.isArray(input.projects) ? input.projects : []).slice(0, 100).map(pr => ({
            title: str(pr.title, 140),
            description: str(pr.description, 1000),
            image: safeUrlServer(pr.image, false),
            link: safeUrlServer(pr.link, false),
            repo: safeUrlServer(pr.repo, false),
            tags: (Array.isArray(pr.tags) ? pr.tags : []).slice(0, 12).map(t => str(t, 40)).filter(Boolean),
            visible: pr.visible !== false
        })),
        gallery: (Array.isArray(input.gallery) ? input.gallery : []).slice(0, 200).map(g => ({
            title: str(g.title, 140),
            image: safeUrlServer(g.image, false),
            caption: str(g.caption, 400),
            category: str(g.category, 60),
            visible: g.visible !== false
        })),
        files: (Array.isArray(input.files) ? input.files : []).slice(0, 100).map(f => ({
            title: str(f.title, 140),
            category: str(f.category, 60),
            description: str(f.description, 400),
            url: safeUrlServer(f.url, false),
            buttonLabel: str(f.buttonLabel || 'Download', 40),
            type: str(f.type, 100),
            size: Math.max(0, Math.min(500 * 1024 * 1024, Number(f.size) || 0)),
            visible: f.visible !== false
        })),
        blogs: cleanBlogs
    };
}

function generateSitemapXml(d) {
    const base = safeUrlServer((d.meta && d.meta.siteUrl) || 'https://lokeshprasai.com.np', false).replace(/\/+$/, '');
    const today = new Date().toISOString().slice(0, 10);
    const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const urls = [`  <url>\n    <loc>${esc(base)}/</loc>\n    <lastmod>${today}</lastmod>\n    <priority>1.0</priority>\n  </url>`];
    (d.blogs || []).forEach(b => {
        if (b && b.published !== false && b.id) {
            urls.push(`  <url>\n    <loc>${esc(base)}/blog.html?id=${esc(encodeURIComponent(b.id))}</loc>\n    <lastmod>${today}</lastmod>\n    <priority>0.8</priority>\n  </url>`);
        }
    });
    return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
}

function loadCurrentSiteData() {
    const data = readJsonSafe(SITE_JSON_PATH, null);
    if (data && typeof data === 'object' && data.profile) return data;
    throw new Error('data/site-data.json not found or invalid.');
}

function persistSiteData(cleanData) {
    const jsonStr = JSON.stringify(cleanData, null, 2) + '\n';
    const jsJson = JSON.stringify(cleanData, null, 4)
        .replace(/\u2028/g, '\\u2028')
        .replace(/\u2029/g, '\\u2029');
    writeFileAtomic(SITE_JSON_PATH, jsonStr);
    writeFileAtomic(CONFIG_JS_PATH, `const SITE_DATA = ${jsJson};\n`);
    writeFileAtomic(SITEMAP_PATH, generateSitemapXml(cleanData));
}

function filterPublicSiteData(d) {
    return {
        ...d,
        settings: {
            apiBaseUrl: d.settings ? d.settings.apiBaseUrl : '',
            showAdminLink: Boolean(d.settings && d.settings.showAdminLink),
            showFloatingSocials: !d.settings || d.settings.showFloatingSocials !== false,
            showTerminal: !d.settings || d.settings.showTerminal !== false
        },
        skills: (d.skills || []).filter(x => x.visible !== false),
        services: (d.services || []).filter(x => x.visible !== false),
        projects: (d.projects || []).filter(x => x.visible !== false),
        gallery: (d.gallery || []).filter(x => x.visible !== false),
        files: (d.files || []).filter(x => x.visible !== false),
        blogs: (d.blogs || []).filter(x => x.published !== false)
    };
}

// ---------- File Upload Validation (Magic Bytes + Allowlist) ----------

function matchesMagicBytes(buf, ext) {
    if (!buf || buf.length < 4) return ext === 'txt' || ext === 'csv';
    if (ext === 'png') return buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47;
    if (ext === 'jpg' || ext === 'jpeg') return buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF;
    if (ext === 'gif') return buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38;
    if (ext === 'webp') return buf.length >= 12 && buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP';
    if (ext === 'pdf') return buf.slice(0, 4).toString('ascii') === '%PDF';
    if (ext === 'zip' || ext === 'docx' || ext === 'xlsx' || ext === 'pptx') return buf[0] === 0x50 && buf[1] === 0x4B;
    if (ext === 'doc') return buf.length >= 8 && buf[0] === 0xD0 && buf[1] === 0xCF && buf[2] === 0x11 && buf[3] === 0xE0;
    if (ext === 'txt' || ext === 'csv') return !buf.includes(0x00);
    return false;
}

function sanitizeUploadFilename(name) {
    const raw = String(name || 'file').replace(/\\/g, '/').split('/').pop();
    const dot = raw.lastIndexOf('.');
    const base = (dot > 0 ? raw.slice(0, dot) : raw)
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48) || 'asset';
    const ext = dot > 0 ? raw.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, '') : '';
    return { base, ext };
}

function resolveMediaPath(relPath) {
    const raw = String(relPath || '').trim().replace(/\\/g, '/').replace(/^\.\//, '');
    if (!raw || raw.includes('\0') || raw.includes('..')) return null;
    if (!raw.startsWith('assets/')) return null;
    const resolved = path.resolve(MUTABLE_ROOT, raw);
    const allowedPrefix = path.resolve(ASSETS_DIR) + path.sep;
    if (!resolved.startsWith(allowedPrefix)) return null;
    // Protect placeholders and code files
    if (resolved.startsWith(path.resolve(ASSETS_DIR, 'placeholders') + path.sep)) return null;
    const ext = path.extname(resolved).slice(1).toLowerCase();
    if (!ALLOWED_FILE_EXTS.has(ext)) return null;
    return { resolved, repoPath: raw };
}

function listMediaDir(dirPath, webPrefix, imagesOnly) {
    if (!fs.existsSync(dirPath)) return [];
    return fs.readdirSync(dirPath, { withFileTypes: true })
        .filter(d => d.isFile() && !d.name.startsWith('.'))
        .map(d => {
            const ext = path.extname(d.name).slice(1).toLowerCase();
            if (!ALLOWED_FILE_EXTS.has(ext)) return null;
            if (imagesOnly && !ALLOWED_IMAGE_EXTS.has(ext)) return null;
            const full = path.join(dirPath, d.name);
            const stat = fs.statSync(full);
            return {
                name: d.name,
                path: `./${webPrefix}/${d.name}`,
                repoPath: `${webPrefix}/${d.name}`,
                size: stat.size,
                isImage: ALLOWED_IMAGE_EXTS.has(ext)
            };
        })
        .filter(Boolean);
}

// ---------- HTTP Helpers ----------

function applySecurityHeaders(req, res, isApi) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

    const origin = String(req.headers.origin || '').replace(/\/+$/, '');
    if (isApi && origin && ALLOWED_ORIGINS.has(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-CSRF-Token');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
        res.setHeader('Vary', 'Origin');
    }
}

function sendJson(res, status, obj, extraHeaders) {
    const body = JSON.stringify(obj);
    res.writeHead(status, Object.assign({
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store'
    }, extraHeaders || {}));
    res.end(body);
}

function readJsonBody(req, maxBytes) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        let total = 0;
        req.on('data', chunk => {
            total += chunk.length;
            if (total > maxBytes) {
                reject(Object.assign(new Error('Request payload too large.'), { status: 413 }));
                req.destroy();
                return;
            }
            chunks.push(chunk);
        });
        req.on('end', () => {
            try {
                const raw = Buffer.concat(chunks).toString('utf8');
                resolve(raw ? JSON.parse(raw) : {});
            } catch (_err) {
                reject(Object.assign(new Error('Malformed JSON body.'), { status: 400 }));
            }
        });
        req.on('error', reject);
    });
}

function requireAuth(req, res, requireCsrf) {
    const sess = getSession(req);
    if (!sess) {
        sendJson(res, 401, { error: 'Authentication required.' });
        return null;
    }
    if (requireCsrf && !verifyCsrf(req, sess)) {
        sendJson(res, 403, { error: 'Invalid or missing CSRF token.' });
        return null;
    }
    return sess;
}

// ---------- Static File Serving ----------

function serveStaticFile(req, res, pathname) {
    if (pathname === '/data/runtime.js') {
        const body = `(function(g){'use strict';g.PORTFOLIO_RUNTIME={backendMode:true,apiBaseUrl:''};})(window);\n`;
        res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(body);
        return;
    }

    if (pathname === '/sitemap.xml') {
        try {
            const xml = generateSitemapXml(loadCurrentSiteData());
            res.writeHead(200, { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'no-cache' });
            res.end(xml);
            return;
        } catch (_err) { /* fall through */ }
    }

    let decoded;
    try {
        decoded = decodeURIComponent(pathname);
    } catch (_err) {
        sendJson(res, 400, { error: 'Bad request path.' });
        return;
    }
    if (decoded.includes('\0') || decoded.includes('\\')) {
        res.writeHead(404); res.end('Not Found'); return;
    }

    // Block hidden files, server source, secrets, and storage directories
    const segments = decoded.split('/').filter(Boolean);
    if (segments.some(seg => seg.startsWith('.') || seg === '..')) {
        res.writeHead(404); res.end('Not Found'); return;
    }
    if (segments[0] === 'server' || segments[0] === 'node_modules') {
        res.writeHead(404); res.end('Not Found'); return;
    }

    let target = path.resolve(ROOT_DIR, '.' + decoded);
    if (!target.startsWith(ROOT_DIR + path.sep) && target !== ROOT_DIR) {
        res.writeHead(404); res.end('Not Found'); return;
    }

    if (IS_CUSTOM_DATA_ROOT && (decoded.startsWith('/assets/') || decoded === '/data/site-data.json' || decoded === '/data/config.js')) {
        const mutableTarget = path.resolve(MUTABLE_ROOT, '.' + decoded);
        if (mutableTarget.startsWith(MUTABLE_ROOT + path.sep) && fs.existsSync(mutableTarget) && fs.statSync(mutableTarget).isFile()) {
            target = mutableTarget;
        }
    }

    if (fs.existsSync(target) && fs.statSync(target).isDirectory()) {
        target = path.join(target, 'index.html');
    }

    if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
        const notFoundPage = path.join(ROOT_DIR, '404.html');
        if (fs.existsSync(notFoundPage)) {
            res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
            fs.createReadStream(notFoundPage).pipe(res);
        } else {
            res.writeHead(404); res.end('Not Found');
        }
        return;
    }

    const ext = path.extname(target).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const headers = { 'Content-Type': contentType };

    if (decoded.startsWith('/assets/files/') && !ALLOWED_IMAGE_EXTS.has(ext.slice(1))) {
        headers['Content-Disposition'] = `attachment; filename="${path.basename(target).replace(/"/g, '')}"`;
    }
    if (ext === '.json' || ext === '.js' || ext === '.html' || ext === '.css') {
        headers['Cache-Control'] = 'no-cache';
    } else {
        headers['Cache-Control'] = 'public, max-age=3600';
    }

    res.writeHead(200, headers);
    fs.createReadStream(target).pipe(res);
}

// ---------- API Router ----------

async function handleApi(req, res, urlObj) {
    const pathname = urlObj.pathname;
    const method = req.method;

    if (method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
    }

    // Health
    if (pathname === '/api/health' && method === 'GET') {
        sendJson(res, 200, { ok: true, configured: Boolean(authCreds), version: '2.0.0' });
        return;
    }

    // Session status
    if (pathname === '/api/auth/session' && method === 'GET') {
        const sess = getSession(req);
        if (!sess) {
            sendJson(res, 200, { authenticated: false, configured: Boolean(authCreds) });
            return;
        }
        sendJson(res, 200, {
            authenticated: true,
            configured: Boolean(authCreds),
            username: sess.username,
            csrfToken: sess.csrfToken
        });
        return;
    }

    // Login
    if (pathname === '/api/auth/login' && method === 'POST') {
        if (!authCreds) {
            sendJson(res, 503, { error: 'Admin credentials not configured yet. Run "node server/setup.js" or set ADMIN_USER and ADMIN_PASSWORD.' });
            return;
        }
        const ip = getClientIp(req);
        const rl = checkRateLimit(`login:${ip}`, 8, 15 * 60 * 1000);
        if (!rl.allowed) {
            sendJson(res, 429, { error: 'Too many login attempts. Please wait and try again.' }, { 'Retry-After': String(rl.retryAfter) });
            return;
        }
        const body = await readJsonBody(req, 16 * 1024);
        const userOk = constantTimeEqual(body.username, authCreds.adminUser);
        const passOk = verifyPassword(String(body.password || ''), authCreds.passwordHash);
        if (!userOk || !passOk) {
            sendJson(res, 401, { error: 'Invalid username or password.' });
            return;
        }

        const rawToken = crypto.randomBytes(32).toString('base64url');
        const key = hashSessionToken(rawToken);
        const csrfToken = crypto.randomBytes(24).toString('base64url');
        sessions[key] = {
            username: authCreds.adminUser,
            csrfToken,
            createdAt: Date.now(),
            expiresAt: Date.now() + SESSION_TTL_MS
        };
        persistSessions();

        const origin = String(req.headers.origin || '').replace(/\/+$/, '');
        const crossSite = Boolean(origin && ALLOWED_ORIGINS.has(origin));
        const cookie = buildCookie(SESSION_COOKIE_NAME, rawToken, Math.floor(SESSION_TTL_MS / 1000), isHttpsRequest(req), crossSite);
        sendJson(res, 200, { ok: true, username: authCreds.adminUser, csrfToken }, { 'Set-Cookie': cookie });
        return;
    }

    // Logout
    if (pathname === '/api/auth/logout' && method === 'POST') {
        const sess = requireAuth(req, res, true);
        if (!sess) return;
        delete sessions[sess.key];
        persistSessions();
        const origin = String(req.headers.origin || '').replace(/\/+$/, '');
        const crossSite = Boolean(origin && ALLOWED_ORIGINS.has(origin));
        const clearCookie = buildCookie(SESSION_COOKIE_NAME, '', 0, isHttpsRequest(req), crossSite);
        sendJson(res, 200, { ok: true }, { 'Set-Cookie': clearCookie });
        return;
    }

    // Change Password
    if (pathname === '/api/auth/password' && method === 'POST') {
        const sess = requireAuth(req, res, true);
        if (!sess) return;
        if (!authCreds) {
            sendJson(res, 503, { error: 'Admin credentials not configured.' });
            return;
        }
        const body = await readJsonBody(req, 16 * 1024);
        const cur = String(body.currentPassword || '');
        const next = String(body.newPassword || '');
        if (!verifyPassword(cur, authCreds.passwordHash)) {
            sendJson(res, 401, { error: 'Current password is incorrect.' });
            return;
        }
        if (next.length < 10) {
            sendJson(res, 400, { error: 'New password must be at least 10 characters.' });
            return;
        }
        const newHash = hashPassword(next);
        authCreds = { source: 'file', adminUser: authCreds.adminUser, passwordHash: newHash };
        writeFileAtomic(AUTH_CONFIG_PATH, JSON.stringify({
            adminUser: authCreds.adminUser,
            passwordHash: newHash,
            updatedAt: new Date().toISOString()
        }, null, 2) + '\n', 0o600);
        // Revoke all other sessions
        for (const k of Object.keys(sessions)) {
            if (k !== sess.key) delete sessions[k];
        }
        persistSessions();
        sendJson(res, 200, { ok: true });
        return;
    }

    // GET /api/site (public returns filtered; authenticated ?includeHidden=1 returns full)
    if (pathname === '/api/site' && method === 'GET') {
        const data = loadCurrentSiteData();
        const includeHidden = urlObj.searchParams.get('includeHidden') === '1';
        if (includeHidden) {
            const sess = requireAuth(req, res, false);
            if (!sess) return;
            sendJson(res, 200, data);
            return;
        }
        sendJson(res, 200, filterPublicSiteData(data));
        return;
    }

    // PUT /api/site (full update, auth + CSRF)
    if (pathname === '/api/site' && method === 'PUT') {
        if (!requireAuth(req, res, true)) return;
        const body = await readJsonBody(req, MAX_JSON_BYTES);
        const clean = sanitizeSiteData(body);
        persistSiteData(clean);
        sendJson(res, 200, { ok: true, data: clean });
        return;
    }

    // PATCH /api/site/:section (partial section update, auth + CSRF)
    const patchMatch = pathname.match(/^\/api\/site\/([a-zA-Z]+)$/);
    if (patchMatch && method === 'PATCH') {
        if (!requireAuth(req, res, true)) return;
        const section = patchMatch[1];
        const allowed = new Set(['meta', 'theme', 'settings', 'navigation', 'sections', 'profile', 'terminal', 'contact', 'footer', 'skills', 'services', 'projects', 'gallery', 'files', 'blogs']);
        if (!allowed.has(section)) {
            sendJson(res, 404, { error: 'Unknown site section.' });
            return;
        }
        const body = await readJsonBody(req, MAX_JSON_BYTES);
        const current = loadCurrentSiteData();
        current[section] = body.value !== undefined ? body.value : body;
        const clean = sanitizeSiteData(current);
        persistSiteData(clean);
        sendJson(res, 200, { ok: true, data: clean });
        return;
    }

    // GET /api/media (auth)
    if (pathname === '/api/media' && method === 'GET') {
        if (!requireAuth(req, res, false)) return;
        const items = [
            ...listMediaDir(ASSETS_DIR, 'assets', true),
            ...listMediaDir(GALLERY_DIR, 'assets/gallery', false),
            ...listMediaDir(FILES_DIR, 'assets/files', false)
        ];
        sendJson(res, 200, { ok: true, items });
        return;
    }

    // POST /api/upload (auth + CSRF)
    if (pathname === '/api/upload' && method === 'POST') {
        if (!requireAuth(req, res, true)) return;
        const body = await readJsonBody(req, MAX_UPLOAD_JSON_BYTES);
        const folderKey = body.folder === 'root' ? 'root' : body.folder === 'files' ? 'files' : 'gallery';
        const { base, ext } = sanitizeUploadFilename(body.filename);
        const allowed = folderKey === 'files' ? ALLOWED_FILE_EXTS : ALLOWED_IMAGE_EXTS;
        if (!ext || !allowed.has(ext)) {
            sendJson(res, 400, { error: `File type ".${ext || '?'}" is not allowed.` });
            return;
        }
        const rawB64 = String(body.data || '').replace(/\s+/g, '');
        if (!rawB64 || !/^[A-Za-z0-9+/=]+$/.test(rawB64)) {
            sendJson(res, 400, { error: 'Invalid base64 file content.' });
            return;
        }
        const buffer = Buffer.from(rawB64, 'base64');
        if (!buffer.length || buffer.length > MAX_UPLOAD_RAW_BYTES) {
            sendJson(res, 400, { error: `File must be between 1 byte and ${MAX_UPLOAD_RAW_BYTES} bytes.` });
            return;
        }
        if (!matchesMagicBytes(buffer, ext)) {
            sendJson(res, 400, { error: 'File content does not match its declared extension.' });
            return;
        }

        const dirMap = { root: ASSETS_DIR, gallery: GALLERY_DIR, files: FILES_DIR };
        const prefixMap = { root: 'assets', gallery: 'assets/gallery', files: 'assets/files' };
        const finalName = `${base}-${Date.now().toString(36)}.${ext}`;
        const dest = path.join(dirMap[folderKey], finalName);
        writeFileAtomic(dest, buffer);

        sendJson(res, 201, {
            ok: true,
            name: finalName,
            path: `./${prefixMap[folderKey]}/${finalName}`,
            repoPath: `${prefixMap[folderKey]}/${finalName}`,
            size: buffer.length
        });
        return;
    }

    // DELETE /api/media?path=... (auth + CSRF)
    if (pathname === '/api/media' && method === 'DELETE') {
        if (!requireAuth(req, res, true)) return;
        const target = resolveMediaPath(urlObj.searchParams.get('path'));
        if (!target) {
            sendJson(res, 400, { error: 'Invalid or protected media path.' });
            return;
        }
        if (!fs.existsSync(target.resolved) || !fs.statSync(target.resolved).isFile()) {
            sendJson(res, 404, { error: 'File not found.' });
            return;
        }
        fs.unlinkSync(target.resolved);
        sendJson(res, 200, { ok: true });
        return;
    }

    // POST /api/contact (public, rate-limited, honeypot)
    if (pathname === '/api/contact' && method === 'POST') {
        const ip = getClientIp(req);
        const rl = checkRateLimit(`contact:${ip}`, 6, 15 * 60 * 1000);
        if (!rl.allowed) {
            sendJson(res, 429, { error: 'Too many messages sent. Please try again later.' }, { 'Retry-After': String(rl.retryAfter) });
            return;
        }
        const body = await readJsonBody(req, 32 * 1024);
        if (String(body.website || '').trim() !== '') {
            sendJson(res, 200, { ok: true });
            return;
        }
        const name = str(body.name, 120).trim();
        const email = str(body.email, 180).trim();
        const subject = str(body.subject, 180).trim();
        const message = str(body.message, 4000).trim();

        if (!name || !email || !message) {
            sendJson(res, 400, { error: 'Name, email, and message are required.' });
            return;
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            sendJson(res, 400, { error: 'Please provide a valid email address.' });
            return;
        }

        const list = readJsonSafe(MESSAGES_PATH, []);
        const msgs = Array.isArray(list) ? list : [];
        const entry = {
            id: `msg_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
            name,
            email,
            subject,
            message,
            read: false,
            createdAt: new Date().toISOString()
        };
        msgs.unshift(entry);
        writeFileAtomic(MESSAGES_PATH, JSON.stringify(msgs.slice(0, 500), null, 2) + '\n', 0o600);
        sendJson(res, 201, { ok: true, id: entry.id });
        return;
    }

    // GET /api/messages (auth)
    if (pathname === '/api/messages' && method === 'GET') {
        if (!requireAuth(req, res, false)) return;
        const list = readJsonSafe(MESSAGES_PATH, []);
        sendJson(res, 200, { ok: true, messages: Array.isArray(list) ? list : [] });
        return;
    }

    // PATCH/DELETE /api/messages/:id (auth + CSRF)
    const msgMatch = pathname.match(/^\/api\/messages\/([a-zA-Z0-9_-]+)$/);
    if (msgMatch && (method === 'PATCH' || method === 'DELETE')) {
        if (!requireAuth(req, res, true)) return;
        const id = msgMatch[1];
        const list = readJsonSafe(MESSAGES_PATH, []);
        const msgs = Array.isArray(list) ? list : [];
        const idx = msgs.findIndex(m => m.id === id);
        if (idx === -1) {
            sendJson(res, 404, { error: 'Message not found.' });
            return;
        }
        if (method === 'DELETE') {
            msgs.splice(idx, 1);
            writeFileAtomic(MESSAGES_PATH, JSON.stringify(msgs, null, 2) + '\n', 0o600);
            sendJson(res, 200, { ok: true });
            return;
        }
        const body = await readJsonBody(req, 4096);
        msgs[idx].read = Boolean(body.read);
        writeFileAtomic(MESSAGES_PATH, JSON.stringify(msgs, null, 2) + '\n', 0o600);
        sendJson(res, 200, { ok: true, message: msgs[idx] });
        return;
    }

    sendJson(res, 404, { error: 'API endpoint not found.' });
}

// ---------- Server Bootstrap ----------

const server = http.createServer(async (req, res) => {
    try {
        const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
        const isApi = urlObj.pathname.startsWith('/api/');
        applySecurityHeaders(req, res, isApi);

        if (isApi) {
            await handleApi(req, res, urlObj);
        } else {
            serveStaticFile(req, res, urlObj.pathname);
        }
    } catch (err) {
        const status = err && Number.isInteger(err.status) ? err.status : 500;
        const message = status >= 500 ? 'Internal server error.' : err.message;
        if (!res.headersSent) {
            sendJson(res, status, { error: message });
        } else {
            res.end();
        }
    }
});

server.listen(PORT, HOST, () => {
    console.log(`TechAstra Portfolio Server running at http://${HOST}:${PORT}`);
    console.log(`Master Admin Panel: http://${HOST}:${PORT}/masteradmin/`);
    if (!authCreds) {
        console.warn('NOTICE: Admin credentials are not configured yet. Run "node server/setup.js" to enable login.');
    }
});
