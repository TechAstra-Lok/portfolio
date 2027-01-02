(function () {
    'use strict';

    const Safe = window.PortfolioSafe;
    const DRAFT_STORAGE_KEY = 'techastra_admin_draft_v2';
    const GH_SESSION_KEY = 'techastra_gh_session_v2';
    const PREVIEW_CHANNEL = 'techastra_portfolio_preview';
    const PLACEHOLDER_LOGO = '../assets/placeholders/logo.svg';
    const PLACEHOLDER_PROFILE = '../assets/placeholders/profile.svg';
    const PLACEHOLDER_PROJECT = '../assets/placeholders/project.svg';

    const MAX_UPLOAD_BYTES = 8 * 1024 * 1024; // 8 MB safe limit
    const ALLOWED_IMAGE_EXTS = ['jpg', 'jpeg', 'png', 'gif', 'webp'];
    const ALLOWED_FILE_EXTS = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'pdf', 'txt', 'doc', 'docx', 'csv', 'zip', 'xlsx', 'pptx'];

    // Application state
    const state = {
        mode: 'local', // 'backend' | 'github' | 'local'
        apiBase: '',
        csrfToken: '',
        username: '',
        gh: null, // { owner, repo, branch, token } — kept in memory + sessionStorage only
        data: null,
        originalSnapshot: '',
        dirty: false,
        activeTab: 'dashboard',
        filters: { projects: '', gallery: '', blogs: '', files: '', media: '' },
        mediaItems: [],
        messages: [],
        previewChannel: typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(PREVIEW_CHANNEL) : null,
        pendingUploadTarget: null
    };

    const TAB_TITLES = {
        dashboard: 'Dashboard',
        profile: 'Profile & Hero',
        layout: 'Nav, Sections & Footer',
        skills: 'Skills',
        services: 'Services',
        projects: 'Projects',
        gallery: 'Gallery',
        files: 'Files & Downloads',
        media: 'Media Library',
        blogs: 'Blogs',
        terminal: 'Terminal & Socials',
        settings: 'Contact, SEO & Theme',
        messages: 'Messages Inbox',
        publish: 'Publish & Storage'
    };

    // ---------- Helpers ----------

    function clone(obj) {
        return JSON.parse(JSON.stringify(obj));
    }

    function normalizeData(raw) {
        const base = (raw && typeof raw === 'object') ? clone(raw) : {};
        base.schemaVersion = 2;
        base.meta = base.meta && typeof base.meta === 'object' ? base.meta : {};
        base.theme = base.theme && typeof base.theme === 'object' ? base.theme : { defaultTheme: 'dark', accentBlue: '#3b82f6', accentPurple: '#8b5cf6', accentGreen: '#10b981' };
        base.settings = base.settings && typeof base.settings === 'object' ? base.settings : {};
        base.navigation = Array.isArray(base.navigation) ? base.navigation : [];
        base.sections = base.sections && typeof base.sections === 'object' ? base.sections : {};
        base.profile = base.profile && typeof base.profile === 'object' ? base.profile : {};
        base.terminal = base.terminal && typeof base.terminal === 'object' ? base.terminal : { title: 'lokesh@techastra:~', welcome: 'Type help to view available CLI commands.', prompt: '$', placeholder: 'enter command...', commands: [] };
        if (!Array.isArray(base.terminal.commands)) base.terminal.commands = [];
        base.contact = base.contact && typeof base.contact === 'object' ? base.contact : {};
        base.footer = base.footer && typeof base.footer === 'object' ? base.footer : { text: '© {year} TechAstra Solutions. All rights reserved.', links: [] };
        if (!Array.isArray(base.footer.links)) base.footer.links = [];
        base.skills = Array.isArray(base.skills) ? base.skills : [];
        base.services = Array.isArray(base.services) ? base.services : [];
        base.projects = Array.isArray(base.projects) ? base.projects : [];
        base.gallery = Array.isArray(base.gallery) ? base.gallery : [];
        base.files = Array.isArray(base.files) ? base.files : [];
        base.blogs = Array.isArray(base.blogs) ? base.blogs : [];

        // Migrate legacy stats / socials object format
        if (!Array.isArray(base.profile.stats)) {
            const st = base.profile.stats || {};
            base.profile.stats = [
                { value: st.experience || '3+', label: 'Years Experience' },
                { value: st.audits || '25+', label: 'Audits Conducted' },
                { value: st.models || '10+', label: 'AI Models Deployed' }
            ];
        }
        if (!Array.isArray(base.profile.summary)) {
            base.profile.summary = [];
            if (base.profile.brand) base.profile.summary.push({ icon: 'fas fa-shield-halved', label: 'Organization', value: base.profile.brand });
            if (base.profile.location) base.profile.summary.push({ icon: 'fas fa-location-dot', label: 'Location', value: base.profile.location });
            if (base.profile.title) base.profile.summary.push({ icon: 'fas fa-briefcase', label: 'Focus', value: base.profile.title });
            if (base.profile.availability) base.profile.summary.push({ icon: 'fas fa-clock', label: 'Status', value: base.profile.availability });
        }
        if (!Array.isArray(base.profile.socials)) {
            const so = base.profile.socials || {};
            const icons = { github: 'fab fa-github', linkedin: 'fab fa-linkedin', facebook: 'fab fa-facebook', instagram: 'fab fa-instagram' };
            base.profile.socials = Object.entries(so).filter(([, u]) => Boolean(u)).map(([k, u]) => ({
                name: k.charAt(0).toUpperCase() + k.slice(1),
                icon: icons[k] || 'fas fa-link',
                url: String(u),
                visible: true
            }));
        }
        return base;
    }

    function getDefaultData() {
        if (typeof window.SITE_DATA !== 'undefined' && window.SITE_DATA) {
            return normalizeData(window.SITE_DATA);
        }
        return normalizeData({
            profile: { name: 'Lokesh Prasai', brand: 'TechAstra Solutions', email: 'contact@lokeshprasai.com.np', stats: [], socials: [] }
        });
    }

    function getByPath(obj, pathStr) {
        return pathStr.split('.').reduce((acc, part) => (acc !== null && acc !== undefined ? acc[part] : undefined), obj);
    }

    function setByPath(obj, pathStr, val) {
        const parts = pathStr.split('.');
        let cur = obj;
        for (let i = 0; i < parts.length - 1; i++) {
            const key = parts[i];
            if (cur[key] === undefined || cur[key] === null || typeof cur[key] !== 'object') {
                cur[key] = /^\d+$/.test(parts[i + 1]) ? [] : {};
            }
            cur = cur[key];
        }
        cur[parts[parts.length - 1]] = val;
    }

    function markDirty() {
        state.dirty = true;
        const ind = document.getElementById('dirty-indicator');
        if (ind) ind.hidden = false;
        syncDraftToPreview();
    }

    function clearDirty() {
        state.dirty = false;
        state.originalSnapshot = JSON.stringify(state.data);
        const ind = document.getElementById('dirty-indicator');
        if (ind) ind.hidden = true;
        syncDraftToPreview();
    }

    function syncDraftToPreview() {
        try {
            localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(state.data));
        } catch (_err) { /* quota ignore */ }
        if (state.previewChannel) {
            try {
                state.previewChannel.postMessage({ type: 'DRAFT_UPDATE', payload: state.data });
            } catch (_err) { /* ignore */ }
        }
    }

    function showToast(message, type) {
        const container = document.getElementById('toast-container');
        if (!container) return;
        const t = document.createElement('div');
        const kind = type || 'info';
        const icon = kind === 'success' ? 'fa-check-circle' : kind === 'error' ? 'fa-circle-exclamation' : 'fa-circle-info';
        t.className = `toast ${kind}`;
        t.innerHTML = `<i class="fas ${icon}"></i><span>${Safe.escapeHtml(message)}</span>`;
        container.appendChild(t);
        setTimeout(() => {
            t.remove();
        }, 3800);
    }

    function confirmAction(title, message, okLabel) {
        return new Promise((resolve) => {
            const modal = document.getElementById('confirm-modal');
            const titleEl = document.getElementById('confirm-title');
            const msgEl = document.getElementById('confirm-message');
            const okBtn = document.getElementById('confirm-ok');
            const cancelBtn = document.getElementById('confirm-cancel');
            titleEl.textContent = title;
            msgEl.textContent = message;
            okBtn.textContent = okLabel || 'Confirm';
            modal.hidden = false;

            const cleanup = (result) => {
                modal.hidden = true;
                okBtn.removeEventListener('click', onOk);
                cancelBtn.removeEventListener('click', onCancel);
                modal.removeEventListener('click', onBg);
                document.removeEventListener('keydown', onKey);
                resolve(result);
            };
            const onOk = () => cleanup(true);
            const onCancel = () => cleanup(false);
            const onBg = (e) => { if (e.target === modal) cleanup(false); };
            const onKey = (e) => { if (e.key === 'Escape') cleanup(false); };

            okBtn.addEventListener('click', onOk);
            cancelBtn.addEventListener('click', onCancel);
            modal.addEventListener('click', onBg);
            document.addEventListener('keydown', onKey);
            cancelBtn.focus();
        });
    }

    function setTheme(t) {
        const next = t === 'light' ? 'light' : 'dark';
        document.documentElement.setAttribute('data-theme', next);
        try { localStorage.setItem('site_theme', next); } catch (_err) { /* ignore */ }
        const btn = document.getElementById('theme-toggle');
        if (btn) {
            const icon = btn.querySelector('i');
            if (icon) icon.className = next === 'light' ? 'fas fa-moon' : 'fas fa-sun';
            const span = btn.querySelector('span');
            if (span) span.textContent = next === 'light' ? 'Dark Theme' : 'Light Theme';
        }
    }

    function resolvePreviewUrl(rawPath, fallback) {
        const url = Safe.safeUrl(rawPath, { allowHash: false, allowMailTel: false, allowDataImage: true });
        if (!url) return fallback;
        if (url.startsWith('./')) return `../${url.slice(2)}`;
        return url;
    }

    function formatBytes(bytes) {
        const n = Number(bytes);
        if (!Number.isFinite(n) || n <= 0) return '0 B';
        if (n < 1024) return `${n} B`;
        if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
        return `${(n / (1024 * 1024)).toFixed(2)} MB`;
    }

    function safeFileName(originalName) {
        const raw = String(originalName || 'file').replace(/\\/g, '/').split('/').pop();
        const dotIdx = raw.lastIndexOf('.');
        const base = (dotIdx > 0 ? raw.slice(0, dotIdx) : raw)
            .toLowerCase()
            .replace(/[^a-z0-9_-]+/g, '-')
            .replace(/^-+|-+$/g, '')
            .slice(0, 48) || 'asset';
        const ext = dotIdx > 0 ? raw.slice(dotIdx + 1).toLowerCase().replace(/[^a-z0-9]/g, '') : '';
        return { base, ext };
    }

    function fileToBase64(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => {
                const res = String(reader.result || '');
                const idx = res.indexOf(',');
                resolve(idx >= 0 ? res.slice(idx + 1) : res);
            };
            reader.onerror = () => reject(new Error('Failed to read file'));
            reader.readAsDataURL(file);
        });
    }

    function utf8ToBase64(str) {
        const bytes = new TextEncoder().encode(str);
        let binary = '';
        for (let i = 0; i < bytes.length; i++) {
            binary += String.fromCharCode(bytes[i]);
        }
        return btoa(binary);
    }

    function generateConfigJs(d) {
        const json = JSON.stringify(d, null, 4)
            .replace(/\u2028/g, '\\u2028')
            .replace(/\u2029/g, '\\u2029');
        return `const SITE_DATA = ${json};\n`;
    }

    function generateSitemapXml(d) {
        const base = Safe.safeUrl((d.meta && d.meta.siteUrl) || 'https://lokeshprasai.com.np', { allowHash: false, allowMailTel: false }).replace(/\/+$/, '');
        const today = new Date().toISOString().slice(0, 10);
        const xmlEsc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        const urls = [
            `  <url>\n    <loc>${xmlEsc(base)}/</loc>\n    <lastmod>${today}</lastmod>\n    <priority>1.0</priority>\n  </url>`
        ];
        (d.blogs || []).forEach(b => {
            if (b && b.published !== false && b.id) {
                urls.push(`  <url>\n    <loc>${xmlEsc(base)}/blog.html?id=${xmlEsc(encodeURIComponent(b.id))}</loc>\n    <lastmod>${today}</lastmod>\n    <priority>0.8</priority>\n  </url>`);
            }
        });
        return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
    }

    function downloadTextFile(filename, content, mimeType) {
        const blob = new Blob([content], { type: mimeType || 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    // ---------- Backend API Client ----------

    async function apiRequest(path, options) {
        const opts = Object.assign({ credentials: 'include' }, options || {});
        opts.headers = Object.assign({}, opts.headers || {});
        if (opts.method && opts.method !== 'GET' && opts.method !== 'HEAD' && state.csrfToken) {
            opts.headers['X-CSRF-Token'] = state.csrfToken;
        }
        const res = await fetch(`${state.apiBase}${path}`, opts);
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            const err = new Error(data.error || `Request failed (${res.status})`);
            err.status = res.status;
            throw err;
        }
        return data;
    }

    // ---------- GitHub Pages REST API Client ----------

    function ghHeaders(token) {
        return {
            'Authorization': `Bearer ${token}`,
            'Accept': 'application/vnd.github+json',
            'X-GitHub-Api-Version': '2022-11-28',
            'Content-Type': 'application/json'
        };
    }

    async function ghFetch(url, options) {
        const res = await fetch(url, options);
        const body = await res.json().catch(() => ({}));
        if (!res.ok) {
            throw new Error(body.message || `GitHub API error (${res.status})`);
        }
        return body;
    }

    async function ghVerifyRepo(cfg) {
        const repo = await ghFetch(`https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}`, {
            headers: ghHeaders(cfg.token)
        });
        if (!repo.permissions || !repo.permissions.push) {
            throw new Error('This token does not have push/write permission to the repository.');
        }
        return repo;
    }

    async function ghGetFileSha(cfg, repoPath) {
        const encoded = repoPath.split('/').map(encodeURIComponent).join('/');
        const res = await fetch(`https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/contents/${encoded}?ref=${encodeURIComponent(cfg.branch)}`, {
            headers: ghHeaders(cfg.token)
        });
        if (res.status === 404) return null;
        if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            throw new Error(err.message || `GitHub lookup failed (${res.status})`);
        }
        const json = await res.json();
        return json.sha || null;
    }

    async function ghPutFile(cfg, repoPath, base64Content, message) {
        const sha = await ghGetFileSha(cfg, repoPath);
        const encoded = repoPath.split('/').map(encodeURIComponent).join('/');
        const payload = {
            message: message || `Update ${repoPath} via Master Admin`,
            content: base64Content,
            branch: cfg.branch
        };
        if (sha) payload.sha = sha;
        return ghFetch(`https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/contents/${encoded}`, {
            method: 'PUT',
            headers: ghHeaders(cfg.token),
            body: JSON.stringify(payload)
        });
    }

    async function ghDeleteFile(cfg, repoPath, message) {
        const sha = await ghGetFileSha(cfg, repoPath);
        if (!sha) throw new Error('File not found in repository.');
        const encoded = repoPath.split('/').map(encodeURIComponent).join('/');
        return ghFetch(`https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/contents/${encoded}`, {
            method: 'DELETE',
            headers: ghHeaders(cfg.token),
            body: JSON.stringify({
                message: message || `Delete ${repoPath} via Master Admin`,
                sha,
                branch: cfg.branch
            })
        });
    }

    async function ghListFolder(cfg, folder) {
        const encoded = folder.split('/').map(encodeURIComponent).join('/');
        const res = await fetch(`https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/contents/${encoded}?ref=${encodeURIComponent(cfg.branch)}`, {
            headers: ghHeaders(cfg.token)
        });
        if (res.status === 404) return [];
        if (!res.ok) return [];
        const items = await res.json().catch(() => []);
        if (!Array.isArray(items)) return [];
        return items.filter(it => it.type === 'file').map(it => {
            const ext = it.name.includes('.') ? it.name.split('.').pop().toLowerCase() : '';
            return {
                name: it.name,
                path: `./${it.path}`,
                repoPath: it.path,
                folder,
                size: it.size || 0,
                isImage: ALLOWED_IMAGE_EXTS.includes(ext)
            };
        });
    }

    async function ghLoadSiteData(cfg) {
        const encoded = 'data/site-data.json'.split('/').map(encodeURIComponent).join('/');
        const res = await fetch(`https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/contents/${encoded}?ref=${encodeURIComponent(cfg.branch)}`, {
            headers: ghHeaders(cfg.token)
        });
        if (!res.ok) return null;
        const json = await res.json();
        if (!json.content) return null;
        const binary = atob(json.content.replace(/\s+/g, ''));
        const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
        return JSON.parse(new TextDecoder().decode(bytes));
    }

    // ---------- Media & Messages Loaders ----------

    async function loadMedia() {
        if (state.mode === 'backend') {
            try {
                const res = await apiRequest('/api/media');
                state.mediaItems = Array.isArray(res.items) ? res.items : [];
            } catch (err) {
                showToast(`Could not load media: ${err.message}`, 'error');
            }
        } else if (state.mode === 'github' && state.gh) {
            try {
                const [rootAssets, gallery, files] = await Promise.all([
                    ghListFolder(state.gh, 'assets'),
                    ghListFolder(state.gh, 'assets/gallery'),
                    ghListFolder(state.gh, 'assets/files')
                ]);
                state.mediaItems = [
                    ...rootAssets.filter(x => x.isImage),
                    ...gallery,
                    ...files
                ];
            } catch (err) {
                showToast(`Could not list GitHub media: ${err.message}`, 'error');
            }
        } else {
            state.mediaItems = [];
        }
    }

    async function loadMessages() {
        if (state.mode !== 'backend') {
            state.messages = [];
            updateUnreadBadge();
            return;
        }
        try {
            const res = await apiRequest('/api/messages');
            state.messages = Array.isArray(res.messages) ? res.messages : [];
            updateUnreadBadge();
        } catch (_err) {
            state.messages = [];
            updateUnreadBadge();
        }
    }

    function updateUnreadBadge() {
        const badge = document.getElementById('unread-badge');
        if (!badge) return;
        const count = state.messages.filter(m => !m.read).length;
        badge.textContent = String(count);
        badge.hidden = count === 0;
    }

    async function uploadFile(file, folder) {
        if (!file) return null;
        if (file.size > MAX_UPLOAD_BYTES) {
            throw new Error(`File too large. Maximum allowed size is ${formatBytes(MAX_UPLOAD_BYTES)}.`);
        }
        const { base, ext } = safeFileName(file.name);
        const allowList = folder === 'files' ? ALLOWED_FILE_EXTS : ALLOWED_IMAGE_EXTS;
        if (!ext || !allowList.includes(ext)) {
            throw new Error(`File type ".${ext || '?'}" is not allowed here. Allowed: ${allowList.join(', ')}`);
        }

        if (state.mode === 'backend') {
            const contentBase64 = await fileToBase64(file);
            const res = await apiRequest('/api/upload', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    filename: `${base}.${ext}`,
                    folder: folder || 'gallery',
                    mimeType: file.type || '',
                    data: contentBase64
                })
            });
            return {
                path: res.path,
                name: res.name,
                size: res.size || file.size,
                type: file.type || ext
            };
        }

        if (state.mode === 'github' && state.gh) {
            const stamp = Date.now().toString(36);
            const cleanFolder = folder === 'root' ? 'assets' : folder === 'files' ? 'assets/files' : 'assets/gallery';
            const filename = `${base}-${stamp}.${ext}`;
            const repoPath = `${cleanFolder}/${filename}`;
            const b64 = await fileToBase64(file);
            await ghPutFile(state.gh, repoPath, b64, `Upload ${repoPath} via Master Admin`);
            return {
                path: `./${repoPath}`,
                name: filename,
                size: file.size,
                type: file.type || ext
            };
        }

        throw new Error('Connect Backend API or GitHub Pages mode to upload files and photos.');
    }

    // ---------- Validation ----------

    function validateBeforeSave(d) {
        const errors = [];
        if (!d.profile.name || !String(d.profile.name).trim()) {
            errors.push('Profile Name is required.');
        }
        if (d.profile.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(d.profile.email).trim())) {
            errors.push('Profile Email format is invalid.');
        }
        const slugs = new Set();
        (d.blogs || []).forEach((b, i) => {
            if (!b.title || !String(b.title).trim()) {
                errors.push(`Blog post #${i + 1} is missing a title.`);
            }
            const cleanSlug = Safe.safeSlug(b.id || b.title, `post-${i + 1}`);
            b.id = cleanSlug;
            b.link = `blog.html?id=${cleanSlug}`;
            if (slugs.has(cleanSlug)) {
                errors.push(`Duplicate blog slug "${cleanSlug}". Each post needs a unique ID.`);
            }
            slugs.add(cleanSlug);
        });
        (d.skills || []).forEach(cat => {
            (cat.items || []).forEach(it => {
                it.percent = Safe.safePercent(it.percent);
            });
        });
        return errors;
    }

    // ---------- Save / Publish ----------

    async function saveOrPublish() {
        const errors = validateBeforeSave(state.data);
        if (errors.length) {
            showToast(errors[0], 'error');
            return;
        }
        state.data.updatedAt = new Date().toISOString();
        const btn = document.getElementById('btn-save-publish');
        const label = document.getElementById('save-btn-label');
        const prevText = label ? label.textContent : 'Save';
        if (btn) btn.disabled = true;
        if (label) label.textContent = 'Saving...';

        try {
            if (state.mode === 'backend') {
                const res = await apiRequest('/api/site', {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(state.data)
                });
                if (res.data) state.data = normalizeData(res.data);
                clearDirty();
                showToast('Saved live! Visitors immediately see your updates.', 'success');
            } else if (state.mode === 'github' && state.gh) {
                const dataJson = JSON.stringify(state.data, null, 2) + '\n';
                const configJs = generateConfigJs(state.data);
                const sitemapXml = generateSitemapXml(state.data);
                await ghPutFile(state.gh, 'data/site-data.json', utf8ToBase64(dataJson), 'Update portfolio site-data.json via Master Admin');
                await ghPutFile(state.gh, 'data/config.js', utf8ToBase64(configJs), 'Update portfolio config.js via Master Admin');
                await ghPutFile(state.gh, 'sitemap.xml', utf8ToBase64(sitemapXml), 'Update sitemap.xml via Master Admin');
                clearDirty();
                showToast('Published to GitHub! GitHub Pages will redeploy shortly (~30–60s).', 'success');
            } else {
                syncDraftToPreview();
                clearDirty();
                showToast('Draft saved locally. Use Export or connect Backend/GitHub to publish.', 'info');
            }
            renderActiveTab();
        } catch (err) {
            showToast(`Save failed: ${err.message}`, 'error');
        } finally {
            if (btn) btn.disabled = false;
            if (label) label.textContent = prevText;
        }
    }

    // ---------- Rendering Helpers ----------

    function inputField(labelText, path, value, type, extra) {
        const opts = extra || {};
        const t = type || 'text';
        const placeholder = opts.placeholder ? ` placeholder="${Safe.escapeAttr(opts.placeholder)}"` : '';
        return `<div>
            <label>${Safe.escapeHtml(labelText)}${opts.hint ? ` <span class="hint">${Safe.escapeHtml(opts.hint)}</span>` : ''}</label>
            <input type="${t}" data-bind="${Safe.escapeAttr(path)}" value="${Safe.escapeAttr(value ?? '')}"${placeholder}>
        </div>`;
    }

    function textareaField(labelText, path, value, rows, extra) {
        const opts = extra || {};
        const cls = opts.code ? ' class="code-editor"' : '';
        return `<div>
            <label>${Safe.escapeHtml(labelText)}</label>
            <textarea rows="${rows || 3}" data-bind="${Safe.escapeAttr(path)}"${cls}>${Safe.escapeHtml(value ?? '')}</textarea>
        </div>`;
    }

    function checkboxField(labelText, path, checked) {
        return `<label class="check-row">
            <input type="checkbox" data-bind-bool="${Safe.escapeAttr(path)}"${checked ? ' checked' : ''}>
            <span>${Safe.escapeHtml(labelText)}</span>
        </label>`;
    }

    function uploadInputField(labelText, path, value, folder, previewFallback) {
        const canUpload = state.mode === 'backend' || state.mode === 'github';
        return `<div>
            <label>${Safe.escapeHtml(labelText)}</label>
            <div class="input-with-btn">
                <input type="text" data-bind="${Safe.escapeAttr(path)}" value="${Safe.escapeAttr(value ?? '')}" placeholder="./assets/...">
                <button type="button" class="btn btn-outline btn-sm" data-upload-path="${Safe.escapeAttr(path)}" data-upload-folder="${Safe.escapeAttr(folder)}" title="${canUpload ? 'Upload file' : 'Connect Backend or GitHub mode to upload'}">
                    <i class="fas fa-upload"></i> Upload
                </button>
            </div>
            ${previewFallback ? `<img class="thumb-preview" src="${Safe.escapeAttr(resolvePreviewUrl(value, previewFallback))}" alt="Preview" data-fallback="${Safe.escapeAttr(previewFallback)}">` : ''}
        </div>`;
    }

    function arrayControls(listName, idx, len) {
        return `
            <button type="button" class="btn btn-outline btn-sm" data-action="move-up" data-list="${listName}" data-index="${idx}"${idx === 0 ? ' disabled' : ''} title="Move up"><i class="fas fa-arrow-up"></i></button>
            <button type="button" class="btn btn-outline btn-sm" data-action="move-down" data-list="${listName}" data-index="${idx}"${idx >= len - 1 ? ' disabled' : ''} title="Move down"><i class="fas fa-arrow-down"></i></button>
            <button type="button" class="btn btn-outline btn-sm" data-action="duplicate" data-list="${listName}" data-index="${idx}" title="Duplicate"><i class="fas fa-copy"></i></button>
            <button type="button" class="btn btn-red btn-sm" data-action="delete" data-list="${listName}" data-index="${idx}"><i class="fas fa-trash"></i> Delete</button>
        `;
    }

    function attachAdminImageFallbacks(container) {
        container.querySelectorAll('img[data-fallback]').forEach(img => {
            img.addEventListener('error', function onErr() {
                img.removeEventListener('error', onErr);
                img.setAttribute('src', img.dataset.fallback);
            });
        });
    }

    // ---------- Tab Renderers ----------

    function renderDashboard() {
        const d = state.data;
        const unread = state.messages.filter(m => !m.read).length;
        const modeDesc = state.mode === 'backend'
            ? 'Connected to live Backend API. Saves update your website immediately for all visitors.'
            : state.mode === 'github'
                ? `Connected to GitHub repo ${d.settings.githubOwner || state.gh.owner}/${d.settings.githubRepo || state.gh.repo} (${state.gh.branch}). Publish commits JSON, config.js, sitemap.xml, photos & files directly.`
                : 'Offline Draft Mode. Changes save locally for Live Preview and Export. Connect Backend API or GitHub Pages mode to publish live.';
        return `
        <div class="alert ${state.mode === 'backend' ? 'alert-success' : state.mode === 'github' ? 'alert-info' : 'alert-warn'}">
            <strong>${state.mode === 'backend' ? 'Live Backend Active' : state.mode === 'github' ? 'GitHub Pages Backend Active' : 'Offline Draft Mode'}:</strong> ${Safe.escapeHtml(modeDesc)}
        </div>
        <div class="grid-4" style="margin-bottom:1.2rem;">
            <div class="stat-tile"><div class="num">${d.skills.reduce((a, c) => a + (c.items || []).length, 0)}</div><div class="lbl">Skills (${d.skills.length} Groups)</div></div>
            <div class="stat-tile"><div class="num">${d.services.length}</div><div class="lbl">Services</div></div>
            <div class="stat-tile"><div class="num">${d.projects.length}</div><div class="lbl">Projects</div></div>
            <div class="stat-tile"><div class="num">${d.gallery.length}</div><div class="lbl">Gallery Photos</div></div>
            <div class="stat-tile"><div class="num">${d.files.length}</div><div class="lbl">Files &amp; Docs</div></div>
            <div class="stat-tile"><div class="num">${d.blogs.length}</div><div class="lbl">Blog Posts</div></div>
            <div class="stat-tile"><div class="num">${state.mediaItems.length}</div><div class="lbl">Media Files</div></div>
            <div class="stat-tile"><div class="num">${unread}</div><div class="lbl">Unread Messages</div></div>
        </div>
        <div class="card">
            <div class="card-title-row"><h3><i class="fas fa-bolt"></i> Quick Actions</h3></div>
            <div class="inline-link-list">
                <button type="button" class="btn btn-blue" data-jump-tab="projects"><i class="fas fa-plus"></i> Manage Projects</button>
                <button type="button" class="btn btn-blue" data-jump-tab="gallery"><i class="fas fa-images"></i> Manage Gallery</button>
                <button type="button" class="btn btn-blue" data-jump-tab="blogs"><i class="fas fa-pen"></i> Manage Blogs</button>
                <button type="button" class="btn btn-outline" data-jump-tab="files"><i class="fas fa-file-arrow-down"></i> Manage Files</button>
                <button type="button" class="btn btn-outline" data-jump-tab="media"><i class="fas fa-photo-film"></i> Open Media Library</button>
                <button type="button" class="btn btn-outline" data-jump-tab="publish"><i class="fas fa-download"></i> Export / Backup</button>
            </div>
        </div>
        <div class="card">
            <div class="card-title-row"><h3><i class="fas fa-circle-info"></i> Last Updated</h3></div>
            <p class="card-subtitle" style="margin:0;">${Safe.escapeHtml(d.updatedAt ? new Date(d.updatedAt).toLocaleString() : 'Not yet recorded')}</p>
        </div>`;
    }

    function renderProfile() {
        const p = state.data.profile;
        return `
        <div class="card">
            <div class="card-title-row"><h3><i class="fas fa-id-card"></i> Identity &amp; Brand</h3></div>
            <div class="grid-2">
                ${inputField('Full Name', 'profile.name', p.name)}
                ${inputField('Hero Gradient Highlight Word', 'profile.nameHighlight', p.nameHighlight, 'text', { hint: '(e.g. Prasai)' })}
                ${inputField('Brand Name', 'profile.brand', p.brand)}
                ${inputField('Hero Top Pill Badge', 'profile.badge', p.badge, 'text', { hint: '(e.g. Cybersecurity • AI/ML)' })}
                ${inputField('Professional Title', 'profile.title', p.title)}
                ${inputField('Email', 'profile.email', p.email, 'email')}
                ${inputField('Phone / WhatsApp', 'profile.phone', p.phone)}
                ${inputField('Location', 'profile.location', p.location)}
                ${inputField('Availability Status', 'profile.availability', p.availability, 'text', { hint: '(optional)' })}
            </div>
        </div>
        <div class="card">
            <div class="card-title-row"><h3><i class="fas fa-image"></i> Profile Photo, Brand Logo &amp; Resume</h3></div>
            <div class="grid-2">
                ${uploadInputField('Hero Profile Photo', 'profile.photo', p.photo, 'root', PLACEHOLDER_PROFILE)}
                ${uploadInputField('Navbar Brand Logo', 'profile.logo', p.logo, 'root', PLACEHOLDER_LOGO)}
            </div>
            <div class="grid-2">
                ${uploadInputField('Resume / CV File (PDF)', 'profile.resumeUrl', p.resumeUrl, 'files', '')}
                ${inputField('Resume Button Label', 'profile.resumeLabel', p.resumeLabel)}
            </div>
        </div>
        <div class="card">
            <div class="card-title-row"><h3><i class="fas fa-align-left"></i> Hero Buttons &amp; Biography</h3></div>
            <div class="grid-3">
                ${inputField('Primary Button Label', 'profile.primaryCtaLabel', p.primaryCtaLabel)}
                ${inputField('Primary Button Link', 'profile.primaryCtaHref', p.primaryCtaHref)}
                ${inputField('Email Button Label', 'profile.secondaryCtaLabel', p.secondaryCtaLabel)}
            </div>
            ${textareaField('Short Hero Bio', 'profile.bioShort', p.bioShort, 2)}
            ${textareaField('About Paragraph 1', 'profile.bioParagraph1', p.bioParagraph1, 3)}
            ${textareaField('About Paragraph 2', 'profile.bioParagraph2', p.bioParagraph2, 3)}
        </div>
        <div class="card">
            <div class="card-title-row">
                <h3><i class="fas fa-chart-simple"></i> About Statistics</h3>
                <button type="button" class="btn btn-blue btn-sm" data-action="add-stat"><i class="fas fa-plus"></i> Add Stat</button>
            </div>
            ${(p.stats || []).map((st, i) => `
                <div class="inline-item-row">
                    <input type="text" data-bind="profile.stats.${i}.label" value="${Safe.escapeAttr(st.label)}" placeholder="Label">
                    <input type="text" data-bind="profile.stats.${i}.value" value="${Safe.escapeAttr(st.value)}" placeholder="Value (e.g. 25+)">
                    <button type="button" class="btn btn-red btn-sm" data-action="delete" data-list="profile.stats" data-index="${i}" title="Delete"><i class="fas fa-trash"></i></button>
                </div>
            `).join('') || '<div class="empty-state">No statistics yet.</div>'}
        </div>
        <div class="card">
            <div class="card-title-row">
                <h3><i class="fas fa-list-check"></i> Profile Summary Card (About Box)</h3>
                <button type="button" class="btn btn-blue btn-sm" data-action="add-summary"><i class="fas fa-plus"></i> Add Row</button>
            </div>
            ${(p.summary || []).map((sm, i) => `
                <div class="inline-nav-row">
                    <input type="text" data-bind="profile.summary.${i}.icon" value="${Safe.escapeAttr(sm.icon)}" placeholder="fas fa-star">
                    <input type="text" data-bind="profile.summary.${i}.label" value="${Safe.escapeAttr(sm.label)}" placeholder="Label (e.g. Focus)">
                    <input type="text" data-bind="profile.summary.${i}.value" value="${Safe.escapeAttr(sm.value)}" placeholder="Value">
                    <button type="button" class="btn btn-red btn-sm" data-action="delete" data-list="profile.summary" data-index="${i}" title="Delete"><i class="fas fa-trash"></i></button>
                </div>
            `).join('') || '<div class="empty-state">No summary rows yet.</div>'}
        </div>`;
    }

    function renderLayout() {
        const d = state.data;
        const secKeys = ['about', 'skills', 'services', 'projects', 'gallery', 'files', 'blog', 'contact'];
        return `
        <div class="card">
            <div class="card-title-row">
                <h3><i class="fas fa-bars"></i> Navigation Links</h3>
                <button type="button" class="btn btn-blue btn-sm" data-action="add-nav"><i class="fas fa-plus"></i> Add Link</button>
            </div>
            ${(d.navigation || []).map((n, i) => `
                <div class="inline-nav-row">
                    <input type="text" data-bind="navigation.${i}.label" value="${Safe.escapeAttr(n.label)}" placeholder="Label">
                    <input type="text" data-bind="navigation.${i}.href" value="${Safe.escapeAttr(n.href)}" placeholder="#section or URL">
                    <label class="check-row" style="margin:0;"><input type="checkbox" data-bind-bool="navigation.${i}.visible"${n.visible !== false ? ' checked' : ''}><span>Show</span></label>
                    <div style="display:flex;gap:4px;">
                        <button type="button" class="btn btn-outline btn-sm" data-action="move-up" data-list="navigation" data-index="${i}"${i === 0 ? ' disabled' : ''}><i class="fas fa-arrow-up"></i></button>
                        <button type="button" class="btn btn-outline btn-sm" data-action="move-down" data-list="navigation" data-index="${i}"${i >= d.navigation.length - 1 ? ' disabled' : ''}><i class="fas fa-arrow-down"></i></button>
                        <button type="button" class="btn btn-red btn-sm" data-action="delete" data-list="navigation" data-index="${i}"><i class="fas fa-trash"></i></button>
                    </div>
                </div>
            `).join('')}
        </div>
        <div class="card">
            <div class="card-title-row"><h3><i class="fas fa-heading"></i> Section Headers &amp; Visibility</h3></div>
            ${secKeys.map(key => {
                const s = d.sections[key] || { subtitle: '', title: key, description: '', visible: true };
                return `<div style="border-bottom:1px solid var(--border);padding-bottom:0.8rem;margin-bottom:0.9rem;">
                    <div class="grid-3" style="align-items:end;">
                        ${inputField(`${key.toUpperCase()} Subtitle Pill`, `sections.${key}.subtitle`, s.subtitle)}
                        ${inputField(`${key.toUpperCase()} Title`, `sections.${key}.title`, s.title)}
                        ${checkboxField(`Show ${key} section`, `sections.${key}.visible`, s.visible !== false)}
                    </div>
                    ${inputField(`${key.toUpperCase()} Description`, `sections.${key}.description`, s.description || '', 'text', { placeholder: 'Short centered subtitle under heading' })}
                </div>`;
            }).join('')}
        </div>
        <div class="card">
            <div class="card-title-row">
                <h3><i class="fas fa-copyright"></i> Footer &amp; UI Toggles</h3>
                <button type="button" class="btn btn-blue btn-sm" data-action="add-footer-link"><i class="fas fa-plus"></i> Add Footer Link</button>
            </div>
            ${inputField('Footer Copyright Text', 'footer.text', d.footer.text, 'text', { hint: 'use {year} for current year' })}
            ${(d.footer.links || []).map((l, i) => `
                <div class="inline-item-row">
                    <input type="text" data-bind="footer.links.${i}.label" value="${Safe.escapeAttr(l.label)}" placeholder="Label">
                    <input type="text" data-bind="footer.links.${i}.href" value="${Safe.escapeAttr(l.href)}" placeholder="#blog or https://...">
                    <button type="button" class="btn btn-red btn-sm" data-action="delete" data-list="footer.links" data-index="${i}"><i class="fas fa-trash"></i></button>
                </div>
            `).join('')}
            <hr class="section-divider">
            <div class="grid-3">
                ${checkboxField('Show Interactive Terminal', 'settings.showTerminal', d.settings.showTerminal !== false)}
                ${checkboxField('Show Floating Socials', 'settings.showFloatingSocials', d.settings.showFloatingSocials !== false)}
                ${checkboxField('Show Admin Link in Footer', 'settings.showAdminLink', d.settings.showAdminLink === true)}
            </div>
        </div>`;
    }

    function renderSkills() {
        const list = state.data.skills || [];
        return `
        <div class="toolbar">
            <button type="button" class="btn btn-blue" data-action="add-skill-cat"><i class="fas fa-plus"></i> Add Skill Category</button>
        </div>
        ${list.map((cat, ci) => `
        <div class="card">
            <div class="card-title-row">
                <h3><i class="${Safe.safeIconClass(cat.icon, 'fas fa-layer-group')}"></i> ${Safe.escapeHtml(cat.category || 'Category')}</h3>
                ${checkboxField('Visible', `skills.${ci}.visible`, cat.visible !== false)}
            </div>
            <div class="grid-2">
                ${inputField('Category Title', `skills.${ci}.category`, cat.category)}
                ${inputField('FontAwesome Icon Class', `skills.${ci}.icon`, cat.icon, 'text', { hint: 'e.g. fas fa-user-shield' })}
            </div>
            <label>Skills &amp; Proficiency (0–100%)</label>
            ${(cat.items || []).map((it, ii) => `
                <div class="inline-item-row">
                    <input type="text" data-bind="skills.${ci}.items.${ii}.name" value="${Safe.escapeAttr(it.name)}" placeholder="Skill name">
                    <input type="text" data-bind="skills.${ci}.items.${ii}.percent" value="${Safe.escapeAttr(it.percent)}" placeholder="85%">
                    <button type="button" class="btn btn-red btn-sm" data-action="delete-skill-item" data-cat="${ci}" data-item="${ii}" title="Delete skill"><i class="fas fa-trash"></i></button>
                </div>
            `).join('')}
            <div class="row-actions">
                <button type="button" class="btn btn-outline btn-sm" data-action="add-skill-item" data-cat="${ci}"><i class="fas fa-plus"></i> Add Skill</button>
                ${arrayControls('skills', ci, list.length)}
            </div>
        </div>`).join('') || '<div class="empty-state">No skill categories yet.</div>'}`;
    }

    function renderServices() {
        const list = state.data.services || [];
        return `
        <div class="toolbar">
            <button type="button" class="btn btn-blue" data-action="add-service"><i class="fas fa-plus"></i> Add Service</button>
        </div>
        ${list.map((s, i) => `
        <div class="card">
            <div class="card-title-row">
                <h3><i class="${Safe.safeIconClass(s.icon, 'fas fa-star')}"></i> ${Safe.escapeHtml(s.title || 'Service')}</h3>
                ${checkboxField('Visible', `services.${i}.visible`, s.visible !== false)}
            </div>
            <div class="grid-2">
                ${inputField('Title', `services.${i}.title`, s.title)}
                ${inputField('FontAwesome Icon Class', `services.${i}.icon`, s.icon, 'text', { hint: 'e.g. fas fa-shield-halved' })}
            </div>
            ${textareaField('Description', `services.${i}.description`, s.description, 2)}
            <div class="row-actions">${arrayControls('services', i, list.length)}</div>
        </div>`).join('') || '<div class="empty-state">No services yet.</div>'}`;
    }

    function renderProjects() {
        const q = (state.filters.projects || '').toLowerCase();
        const list = state.data.projects || [];
        return `
        <div class="toolbar">
            <button type="button" class="btn btn-blue" data-action="add-project"><i class="fas fa-plus"></i> Add Project</button>
            <input type="search" class="search-input" data-filter="projects" value="${Safe.escapeAttr(state.filters.projects)}" placeholder="Search projects...">
        </div>
        ${list.map((pr, i) => {
            if (q && !`${pr.title} ${pr.description} ${(pr.tags || []).join(' ')}`.toLowerCase().includes(q)) return '';
            const tagsStr = Array.isArray(pr.tags) ? pr.tags.join(', ') : '';
            return `
            <div class="card">
                <div class="card-title-row">
                    <h3>${Safe.escapeHtml(pr.title || 'Project')}</h3>
                    ${checkboxField('Visible', `projects.${i}.visible`, pr.visible !== false)}
                </div>
                <div class="grid-2">
                    <div>
                        ${inputField('Project Title', `projects.${i}.title`, pr.title)}
                        ${inputField('Live Demo URL', `projects.${i}.link`, pr.link, 'text', { placeholder: 'https://...' })}
                        ${inputField('GitHub / Source URL', `projects.${i}.repo`, pr.repo, 'text', { placeholder: 'https://github.com/...' })}
                        ${inputField('Tags (comma separated)', `projects.${i}.tags`, tagsStr, 'text', { placeholder: 'AI/ML, Security, Web' })}
                    </div>
                    ${uploadInputField('Project Thumbnail Image', `projects.${i}.image`, pr.image, 'gallery', PLACEHOLDER_PROJECT)}
                </div>
                ${textareaField('Description', `projects.${i}.description`, pr.description, 2)}
                <div class="row-actions">${arrayControls('projects', i, list.length)}</div>
            </div>`;
        }).join('') || '<div class="empty-state">No projects found.</div>'}`;
    }

    function renderGallery() {
        const q = (state.filters.gallery || '').toLowerCase();
        const list = state.data.gallery || [];
        return `
        <div class="toolbar">
            <button type="button" class="btn btn-blue" data-action="add-gallery"><i class="fas fa-plus"></i> Add Gallery Photo</button>
            <input type="search" class="search-input" data-filter="gallery" value="${Safe.escapeAttr(state.filters.gallery)}" placeholder="Search gallery...">
        </div>
        ${list.map((g, i) => {
            if (q && !`${g.title} ${g.caption} ${g.category || ''}`.toLowerCase().includes(q)) return '';
            return `
            <div class="card">
                <div class="card-title-row">
                    <h3>${Safe.escapeHtml(g.title || 'Photo')}</h3>
                    ${checkboxField('Visible', `gallery.${i}.visible`, g.visible !== false)}
                </div>
                <div class="grid-2">
                    <div>
                        ${inputField('Title', `gallery.${i}.title`, g.title)}
                        ${inputField('Category', `gallery.${i}.category`, g.category)}
                        ${inputField('Caption', `gallery.${i}.caption`, g.caption)}
                    </div>
                    ${uploadInputField('Photo File', `gallery.${i}.image`, g.image, 'gallery', PLACEHOLDER_PROJECT)}
                </div>
                <div class="row-actions">${arrayControls('gallery', i, list.length)}</div>
            </div>`;
        }).join('') || '<div class="empty-state">No gallery items found.</div>'}`;
    }

    function renderFiles() {
        const q = (state.filters.files || '').toLowerCase();
        const list = state.data.files || [];
        return `
        <div class="toolbar">
            <button type="button" class="btn btn-blue" data-action="add-file"><i class="fas fa-plus"></i> Add File / Document</button>
            <input type="search" class="search-input" data-filter="files" value="${Safe.escapeAttr(state.filters.files)}" placeholder="Search files...">
        </div>
        <p class="card-subtitle">Upload PDFs, resumes, certificates, ZIPs, docs, or link external downloads. This section automatically appears on your live site once at least one visible file exists.</p>
        ${list.map((f, i) => {
            if (q && !`${f.title} ${f.description} ${f.category}`.toLowerCase().includes(q)) return '';
            return `
            <div class="card">
                <div class="card-title-row">
                    <h3><i class="fas fa-file-lines"></i> ${Safe.escapeHtml(f.title || 'Document')}</h3>
                    ${checkboxField('Visible', `files.${i}.visible`, f.visible !== false)}
                </div>
                <div class="grid-2">
                    ${inputField('Document Title', `files.${i}.title`, f.title)}
                    ${inputField('Category', `files.${i}.category`, f.category, 'text', { placeholder: 'Resume / Certificate / Report' })}
                </div>
                <div class="grid-2">
                    ${uploadInputField('File Path or URL', `files.${i}.url`, f.url, 'files', '')}
                    ${inputField('Download Button Label', `files.${i}.buttonLabel`, f.buttonLabel || 'Download')}
                </div>
                ${textareaField('Short Description', `files.${i}.description`, f.description, 2)}
                <div class="row-actions">${arrayControls('files', i, list.length)}</div>
            </div>`;
        }).join('') || '<div class="empty-state">No downloadable files added yet. Click "Add File / Document" to upload one.</div>'}`;
    }

    function renderMedia() {
        const canManage = state.mode === 'backend' || state.mode === 'github';
        const q = (state.filters.media || '').toLowerCase();
        const items = state.mediaItems.filter(it => !q || it.name.toLowerCase().includes(q) || it.path.toLowerCase().includes(q));
        return `
        <div class="card">
            <div class="card-title-row">
                <h3><i class="fas fa-cloud-arrow-up"></i> Upload Media &amp; Files</h3>
                <button type="button" class="btn btn-outline btn-sm" data-action="refresh-media"><i class="fas fa-rotate"></i> Refresh</button>
            </div>
            ${!canManage ? '<div class="alert alert-warn">Connect <strong>Backend API</strong> or <strong>GitHub Pages</strong> mode to upload, browse, and delete files directly on the server/repo.</div>' : `
            <div class="inline-link-list">
                <button type="button" class="btn btn-blue" data-media-upload="gallery"><i class="fas fa-image"></i> Upload to Gallery (assets/gallery/)</button>
                <button type="button" class="btn btn-blue" data-media-upload="root"><i class="fas fa-user"></i> Upload Brand/Profile Photo (assets/)</button>
                <button type="button" class="btn btn-outline" data-media-upload="files"><i class="fas fa-file-arrow-up"></i> Upload Document/File (assets/files/)</button>
            </div>
            <p class="auth-note">Allowed images: JPG, PNG, GIF, WebP. Allowed documents: PDF, TXT, DOC, DOCX, CSV, XLSX, PPTX, ZIP. Max size: 8 MB. Executable/HTML/SVG uploads are blocked for security.</p>`}
        </div>
        <div class="toolbar">
            <input type="search" class="search-input" data-filter="media" value="${Safe.escapeAttr(state.filters.media)}" placeholder="Filter media files...">
        </div>
        <div class="media-grid">
            ${items.map(it => `
            <div class="media-card">
                ${it.isImage
                    ? `<img src="${Safe.escapeAttr(resolvePreviewUrl(it.path, PLACEHOLDER_PROJECT))}" alt="${Safe.escapeAttr(it.name)}" data-fallback="${Safe.escapeAttr(PLACEHOLDER_PROJECT)}">`
                    : `<div class="media-file-icon"><i class="fas fa-file-lines"></i></div>`}
                <div class="media-meta">
                    <div class="media-name">${Safe.escapeHtml(it.name)}</div>
                    <div class="media-sub">${Safe.escapeHtml(it.path)} • ${formatBytes(it.size)}</div>
                    <div class="media-actions">
                        <button type="button" class="btn btn-outline btn-sm" data-copy-path="${Safe.escapeAttr(it.path)}"><i class="fas fa-copy"></i> Copy</button>
                        ${canManage ? `<button type="button" class="btn btn-red btn-sm" data-delete-media="${Safe.escapeAttr(it.repoPath || it.path)}"><i class="fas fa-trash"></i></button>` : ''}
                    </div>
                </div>
            </div>`).join('') || '<div class="empty-state" style="grid-column:1/-1;">No uploaded media files found yet.</div>'}
        </div>`;
    }

    function renderBlogs() {
        const q = (state.filters.blogs || '').toLowerCase();
        const list = state.data.blogs || [];
        return `
        <div class="toolbar">
            <button type="button" class="btn btn-blue" data-action="add-blog"><i class="fas fa-plus"></i> Add Blog Post</button>
            <input type="search" class="search-input" data-filter="blogs" value="${Safe.escapeAttr(state.filters.blogs)}" placeholder="Search posts...">
        </div>
        ${list.map((b, i) => {
            if (q && !`${b.title} ${b.category} ${b.excerpt} ${b.id}`.toLowerCase().includes(q)) return '';
            return `
            <div class="card">
                <div class="card-title-row">
                    <h3>${Safe.escapeHtml(b.title || 'Untitled Post')}</h3>
                    ${checkboxField('Published', `blogs.${i}.published`, b.published !== false)}
                </div>
                <div class="grid-2">
                    ${inputField('Post Title', `blogs.${i}.title`, b.title)}
                    ${inputField('URL Slug / ID', `blogs.${i}.id`, b.id, 'text', { hint: '(unique, e.g. my-post)' })}
                    ${inputField('Category', `blogs.${i}.category`, b.category)}
                    ${inputField('Read Time', `blogs.${i}.readTime`, b.readTime)}
                    ${inputField('Publish Date', `blogs.${i}.date`, b.date, 'text', { placeholder: 'January 2027' })}
                    ${uploadInputField('Cover Image (optional)', `blogs.${i}.coverImage`, b.coverImage, 'gallery', '')}
                </div>
                ${textareaField('Excerpt', `blogs.${i}.excerpt`, b.excerpt, 2)}
                <label>Article HTML Content <span class="hint">(sanitized automatically on render — scripts/event handlers stripped)</span></label>
                <div class="editor-toolbar">
                    <button type="button" class="btn btn-outline btn-sm" data-fmt="h2" data-blog="${i}">H2</button>
                    <button type="button" class="btn btn-outline btn-sm" data-fmt="h3" data-blog="${i}">H3</button>
                    <button type="button" class="btn btn-outline btn-sm" data-fmt="p" data-blog="${i}">P</button>
                    <button type="button" class="btn btn-outline btn-sm" data-fmt="bold" data-blog="${i}"><b>B</b></button>
                    <button type="button" class="btn btn-outline btn-sm" data-fmt="italic" data-blog="${i}"><i>I</i></button>
                    <button type="button" class="btn btn-outline btn-sm" data-fmt="code" data-blog="${i}">Code</button>
                    <button type="button" class="btn btn-outline btn-sm" data-fmt="ul" data-blog="${i}">List</button>
                    <button type="button" class="btn btn-outline btn-sm" data-fmt="quote" data-blog="${i}">Quote</button>
                    <button type="button" class="btn btn-outline btn-sm" data-fmt="link" data-blog="${i}">Link</button>
                    <button type="button" class="btn btn-outline btn-sm" data-toggle-preview="${i}"><i class="fas fa-eye"></i> Preview HTML</button>
                </div>
                <textarea rows="6" class="code-editor" id="blog-editor-${i}" data-bind="blogs.${i}.content">${Safe.escapeHtml(b.content || '')}</textarea>
                <div class="blog-preview-box" id="blog-preview-${i}" hidden></div>
                <div class="row-actions">${arrayControls('blogs', i, list.length)}</div>
            </div>`;
        }).join('') || '<div class="empty-state">No blog posts found.</div>'}`;
    }

    function renderTerminalAndSocials() {
        const t = state.data.terminal;
        const socials = state.data.profile.socials || [];
        return `
        <div class="card">
            <div class="card-title-row">
                <h3><i class="fas fa-share-nodes"></i> Social Media Links</h3>
                <button type="button" class="btn btn-blue btn-sm" data-action="add-social"><i class="fas fa-plus"></i> Add Social</button>
            </div>
            ${socials.map((s, i) => `
                <div class="grid-3" style="align-items:end;border-bottom:1px solid var(--border);padding-bottom:0.5rem;margin-bottom:0.7rem;">
                    ${inputField('Platform Name', `profile.socials.${i}.name`, s.name)}
                    ${inputField('Icon Class (FontAwesome)', `profile.socials.${i}.icon`, s.icon, 'text', { hint: 'fab fa-github' })}
                    ${inputField('Profile URL', `profile.socials.${i}.url`, s.url, 'url')}
                </div>
                <div class="row-actions" style="margin-top:-0.4rem;margin-bottom:0.8rem;">
                    ${checkboxField('Visible', `profile.socials.${i}.visible`, s.visible !== false)}
                    ${arrayControls('profile.socials', i, socials.length)}
                </div>
            `).join('') || '<div class="empty-state">No social links added yet.</div>'}
        </div>
        <div class="card">
            <div class="card-title-row">
                <h3><i class="fas fa-terminal"></i> Interactive CLI Terminal</h3>
                <button type="button" class="btn btn-blue btn-sm" data-action="add-cmd"><i class="fas fa-plus"></i> Add Command</button>
            </div>
            <div class="grid-2">
                ${inputField('Window Title', 'terminal.title', t.title)}
                ${inputField('Prompt Symbol', 'terminal.prompt', t.prompt)}
                ${inputField('Input Placeholder', 'terminal.placeholder', t.placeholder)}
                ${inputField('Welcome Line', 'terminal.welcome', t.welcome)}
            </div>
            <label>Custom Commands (built-in commands: help, about, skills, services, projects, blog, files, socials, contact, date, echo, clear)</label>
            ${(t.commands || []).map((c, i) => `
                <div class="inline-item-row">
                    <input type="text" data-bind="terminal.commands.${i}.name" value="${Safe.escapeAttr(c.name)}" placeholder="command">
                    <input type="text" data-bind="terminal.commands.${i}.output" value="${Safe.escapeAttr(c.output)}" placeholder="output text">
                    <button type="button" class="btn btn-red btn-sm" data-action="delete" data-list="terminal.commands" data-index="${i}"><i class="fas fa-trash"></i></button>
                </div>
            `).join('') || '<div class="empty-state">No custom terminal commands yet.</div>'}
        </div>`;
    }

    function renderSettings() {
        const d = state.data;
        const m = d.meta;
        const th = d.theme;
        const c = d.contact;
        return `
        <div class="card">
            <div class="card-title-row"><h3><i class="fas fa-envelope-open-text"></i> Contact Form Settings</h3></div>
            <div class="grid-2">
                ${inputField('Formspree Form ID (for GitHub Pages)', 'contact.formspreeId', c.formspreeId, 'text', { hint: 'e.g. xzdogvnl' })}
                ${checkboxField('Save submissions to Backend Messages Inbox (when backend active)', 'contact.useBackendInbox', c.useBackendInbox !== false)}
                ${inputField('Email Label', 'contact.emailLabel', c.emailLabel)}
                ${inputField('Phone Label', 'contact.phoneLabel', c.phoneLabel)}
                ${inputField('Location Label', 'contact.locationLabel', c.locationLabel)}
                ${inputField('Availability Label', 'contact.availabilityLabel', c.availabilityLabel)}
                ${inputField('Name Placeholder', 'contact.namePlaceholder', c.namePlaceholder)}
                ${inputField('Email Placeholder', 'contact.emailPlaceholder', c.emailPlaceholder)}
                ${inputField('Subject Placeholder', 'contact.subjectPlaceholder', c.subjectPlaceholder)}
                ${inputField('Message Placeholder', 'contact.messagePlaceholder', c.messagePlaceholder)}
                ${inputField('Submit Button Text', 'contact.submitButtonText', c.submitButtonText)}
                ${inputField('Success Message', 'contact.successMessage', c.successMessage)}
            </div>
        </div>
        <div class="card">
            <div class="card-title-row"><h3><i class="fas fa-magnifying-glass"></i> SEO &amp; OpenGraph Metadata</h3></div>
            <div class="grid-2">
                ${inputField('Site URL (Canonical Base)', 'meta.siteUrl', m.siteUrl, 'url')}
                ${inputField('Author', 'meta.author', m.author)}
                ${inputField('Page Title', 'meta.title', m.title)}
                ${inputField('OG Social Title', 'meta.ogTitle', m.ogTitle)}
            </div>
            ${textareaField('Meta Description', 'meta.description', m.description, 2)}
            ${textareaField('Meta Keywords', 'meta.keywords', m.keywords, 2)}
            ${textareaField('OG Social Description', 'meta.ogDescription', m.ogDescription, 2)}
            ${inputField('OG Preview Image Path / URL', 'meta.ogImage', m.ogImage)}
        </div>
        <div class="card">
            <div class="card-title-row"><h3><i class="fas fa-palette"></i> Theme &amp; Accent Colors</h3></div>
            <div class="grid-4">
                <div>
                    <label>Default Theme (new visitors)</label>
                    <select data-bind="theme.defaultTheme">
                        <option value="light"${th.defaultTheme !== 'dark' ? ' selected' : ''}>Light Ice Blue</option>
                        <option value="dark"${th.defaultTheme === 'dark' ? ' selected' : ''}>Dark Mode</option>
                    </select>
                </div>
                ${inputField('Light Ice Blue Primary', 'theme.lightPrimary', th.lightPrimary || '#0284c7', 'color')}
                ${inputField('Dark Mode Primary', 'theme.accentBlue', th.accentBlue || '#3b82f6', 'color')}
                ${inputField('Secondary Accent (Purple)', 'theme.accentPurple', th.accentPurple || '#8b5cf6', 'color')}
                ${inputField('Success Accent (Green)', 'theme.accentGreen', th.accentGreen || '#10b981', 'color')}
            </div>
        </div>`;
    }

    function renderMessages() {
        if (state.mode !== 'backend') {
            return `<div class="card"><div class="empty-state">
                <i class="fas fa-inbox" style="font-size:2rem;margin-bottom:0.6rem;display:block;color:var(--blue);"></i>
                Contact form submissions are stored inside the <strong>Backend API</strong> inbox.<br>
                On static GitHub Pages, messages are sent directly to your configured Formspree ID (<code>${Safe.escapeHtml(state.data.contact.formspreeId || 'none')}</code>).
            </div></div>`;
        }
        return `
        <div class="toolbar">
            <button type="button" class="btn btn-outline btn-sm" data-action="refresh-messages"><i class="fas fa-rotate"></i> Refresh Inbox</button>
            ${state.messages.length ? `<button type="button" class="btn btn-outline btn-sm" data-action="export-messages-csv"><i class="fas fa-file-csv"></i> Export CSV</button>` : ''}
        </div>
        ${state.messages.map(m => `
        <div class="card msg-card ${m.read ? '' : 'unread'}">
            <div class="card-title-row">
                <div>
                    <strong>${Safe.escapeHtml(m.name || 'Visitor')}</strong>
                    <span class="msg-meta"> — ${Safe.escapeHtml(m.email || '')} • ${Safe.escapeHtml(new Date(m.createdAt).toLocaleString())}</span>
                </div>
                <span class="tag">${m.read ? 'Read' : 'New'}</span>
            </div>
            ${m.subject ? `<div style="font-weight:600;margin-bottom:0.25rem;">${Safe.escapeHtml(m.subject)}</div>` : ''}
            <div class="msg-body">${Safe.escapeHtml(m.message || '')}</div>
            <div class="row-actions">
                <a class="btn btn-outline btn-sm" href="${Safe.escapeAttr(Safe.safeUrl(`mailto:${m.email || ''}?subject=${encodeURIComponent('Re: ' + (m.subject || 'Portfolio Inquiry'))}`, { allowMailTel: true }))}"><i class="fas fa-reply"></i> Reply</a>
                <button type="button" class="btn btn-outline btn-sm" data-msg-toggle="${Safe.escapeAttr(m.id)}" data-msg-read="${m.read ? '0' : '1'}">${m.read ? 'Mark Unread' : 'Mark Read'}</button>
                <button type="button" class="btn btn-red btn-sm" data-msg-delete="${Safe.escapeAttr(m.id)}"><i class="fas fa-trash"></i> Delete</button>
            </div>
        </div>`).join('') || '<div class="empty-state">No messages yet.</div>'}`;
    }

    function renderPublish() {
        return `
        <div class="card">
            <div class="card-title-row"><h3><i class="fas fa-download"></i> Export Files &amp; Backup</h3></div>
            <p class="card-subtitle">Download ready-to-commit files for GitHub Pages or keep a full JSON backup.</p>
            <div class="inline-link-list">
                <button type="button" class="btn btn-green" data-action="export-config-js"><i class="fas fa-file-code"></i> Download data/config.js</button>
                <button type="button" class="btn btn-blue" data-action="export-site-json"><i class="fas fa-file-lines"></i> Download data/site-data.json</button>
                <button type="button" class="btn btn-outline" data-action="export-sitemap"><i class="fas fa-sitemap"></i> Download sitemap.xml</button>
                <button type="button" class="btn btn-outline" data-action="import-json"><i class="fas fa-file-import"></i> Import JSON Backup</button>
                <button type="button" class="btn btn-red" data-action="reset-defaults"><i class="fas fa-rotate-left"></i> Reset to Loaded Defaults</button>
            </div>
        </div>
        <div class="card">
            <div class="card-title-row"><h3><i class="fas fa-server"></i> Optional Custom Backend API URL</h3></div>
            <p class="card-subtitle">If hosting your portfolio on GitHub Pages with the Node.js backend hosted separately (e.g. Render/Railway/VPS), set the public API URL here so visitors fetch live updates.</p>
            ${inputField('Public API Base URL', 'settings.apiBaseUrl', state.data.settings.apiBaseUrl || '', 'url', { placeholder: 'https://your-portfolio-api.onrender.com' })}
        </div>
        ${state.mode === 'backend' ? `
        <div class="card">
            <div class="card-title-row"><h3><i class="fas fa-key"></i> Change Admin Password</h3></div>
            <form id="change-pw-form" class="grid-3" style="align-items:end;">
                <div><label>Current Password</label><input type="password" name="currentPassword" required autocomplete="current-password"></div>
                <div><label>New Password (min 10 chars)</label><input type="password" name="newPassword" required minlength="10" autocomplete="new-password"></div>
                <div><button type="submit" class="btn btn-blue" style="margin-bottom:0.85rem;"><i class="fas fa-lock"></i> Update Password</button></div>
            </form>
        </div>` : ''}
        <div class="card">
            <div class="card-title-row"><h3><i class="fas fa-circle-info"></i> Storage Architecture</h3></div>
            <p class="card-subtitle" style="margin-bottom:0;">
                <strong>Option A — GitHub Pages API Mode:</strong> Zero server cost. Admin authenticates with your Fine-Grained GitHub PAT (Contents read/write only) and commits updates + uploaded photos/files straight to your repository.<br><br>
                <strong>Option B — Lightweight Node.js Backend (<code>server/server.js</code>):</strong> Zero npm dependencies, instant live CRUD, real photo/file uploads, Contact Messages Inbox, scrypt auth, CSRF &amp; rate limiting.
            </p>
        </div>`;
    }

    function renderActiveTab() {
        const container = document.getElementById(`tab-${state.activeTab}`);
        if (!container) return;

        switch (state.activeTab) {
            case 'dashboard': container.innerHTML = renderDashboard(); break;
            case 'profile': container.innerHTML = renderProfile(); break;
            case 'layout': container.innerHTML = renderLayout(); break;
            case 'skills': container.innerHTML = renderSkills(); break;
            case 'services': container.innerHTML = renderServices(); break;
            case 'projects': container.innerHTML = renderProjects(); break;
            case 'gallery': container.innerHTML = renderGallery(); break;
            case 'files': container.innerHTML = renderFiles(); break;
            case 'media': container.innerHTML = renderMedia(); break;
            case 'blogs': container.innerHTML = renderBlogs(); break;
            case 'terminal': container.innerHTML = renderTerminalAndSocials(); break;
            case 'settings': container.innerHTML = renderSettings(); break;
            case 'messages': container.innerHTML = renderMessages(); break;
            case 'publish': container.innerHTML = renderPublish(); break;
            default: break;
        }
        attachAdminImageFallbacks(container);

        const pwForm = document.getElementById('change-pw-form');
        if (pwForm) {
            pwForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                const fd = new FormData(pwForm);
                const currentPassword = String(fd.get('currentPassword') || '');
                const newPassword = String(fd.get('newPassword') || '');
                try {
                    await apiRequest('/api/auth/password', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ currentPassword, newPassword })
                    });
                    pwForm.reset();
                    showToast('Admin password updated successfully.', 'success');
                } catch (err) {
                    showToast(err.message, 'error');
                }
            });
        }
    }

    function switchTab(tabName) {
        if (!TAB_TITLES[tabName]) return;
        state.activeTab = tabName;
        document.querySelectorAll('.section').forEach(s => s.classList.remove('active'));
        document.querySelectorAll('#sidebar-nav .nav-item').forEach(n => n.classList.toggle('active', n.dataset.tab === tabName));
        const sec = document.getElementById(`tab-${tabName}`);
        if (sec) sec.classList.add('active');
        document.getElementById('page-title').textContent = TAB_TITLES[tabName];
        closeMobileSidebar();

        if (tabName === 'media') {
            loadMedia().then(() => renderActiveTab());
        } else if (tabName === 'messages') {
            loadMessages().then(() => renderActiveTab());
        } else {
            renderActiveTab();
        }
    }

    function openMobileSidebar() {
        document.getElementById('sidebar').classList.add('open');
        document.getElementById('sidebar-backdrop').classList.add('open');
    }

    function closeMobileSidebar() {
        document.getElementById('sidebar').classList.remove('open');
        document.getElementById('sidebar-backdrop').classList.remove('open');
    }

    function updateModeUI() {
        const pill = document.getElementById('mode-pill');
        const pillText = document.getElementById('mode-pill-text');
        const saveLabel = document.getElementById('save-btn-label');
        const logoutLabel = document.getElementById('logout-label');
        pill.classList.remove('backend', 'github');
        if (state.mode === 'backend') {
            pill.classList.add('backend');
            pillText.textContent = `Backend: ${state.username || 'admin'}`;
            saveLabel.textContent = 'Save Live';
            logoutLabel.textContent = 'Sign Out';
        } else if (state.mode === 'github') {
            pill.classList.add('github');
            pillText.textContent = `GitHub: ${state.gh.repo}`;
            saveLabel.textContent = 'Publish to GitHub';
            logoutLabel.textContent = 'Disconnect Repo';
        } else {
            pillText.textContent = 'Offline Draft';
            saveLabel.textContent = 'Save Draft';
            logoutLabel.textContent = 'Switch Mode';
        }
    }

    async function enterAdminShell() {
        document.getElementById('auth-gate').hidden = true;
        document.getElementById('admin-shell').hidden = false;
        updateModeUI();
        syncDraftToPreview();
        await Promise.all([loadMedia(), loadMessages()]);
        switchTab('dashboard');
    }

    function showAuthGate(defaultTab) {
        document.getElementById('admin-shell').hidden = true;
        document.getElementById('auth-gate').hidden = false;
        if (defaultTab) switchAuthTab(defaultTab);
    }

    function switchAuthTab(mode) {
        document.querySelectorAll('.auth-tab').forEach(b => b.classList.toggle('active', b.dataset.authMode === mode));
        document.getElementById('auth-form-backend').hidden = mode !== 'backend';
        document.getElementById('auth-form-github').hidden = mode !== 'github';
        document.getElementById('auth-form-local').hidden = mode !== 'local';
        document.getElementById('auth-error').hidden = true;
        document.getElementById('auth-info').hidden = true;
    }

    function showAuthError(msg) {
        const el = document.getElementById('auth-error');
        el.textContent = msg;
        el.hidden = false;
    }

    function showAuthInfo(msg) {
        const el = document.getElementById('auth-info');
        el.textContent = msg;
        el.hidden = false;
    }

    // ---------- Delegated Event Handlers ----------

    function bindWorkspaceEvents() {
        const main = document.querySelector('.main');
        const fileInput = document.getElementById('global-file-input');

        // Live data binding WITHOUT re-rendering (keeps cursor & focus intact!)
        main.addEventListener('input', (e) => {
            const el = e.target;
            if (el.dataset.filter) {
                const key = el.dataset.filter;
                const pos = el.selectionStart;
                state.filters[key] = el.value;
                renderActiveTab();
                const ref = main.querySelector(`[data-filter="${key}"]`);
                if (ref) {
                    ref.focus();
                    try { ref.setSelectionRange(pos, pos); } catch (_err) { /* ignore */ }
                }
                return;
            }
            if (el.dataset.bind) {
                const path = el.dataset.bind;
                let value = el.value;
                if (path.endsWith('.tags')) {
                    value = value.split(',').map(s => s.trim()).filter(Boolean);
                }
                setByPath(state.data, path, value);
                if (/^blogs\.\d+\.id$/.test(path)) {
                    const idx = path.split('.')[1];
                    setByPath(state.data, `blogs.${idx}.link`, `blog.html?id=${Safe.safeSlug(value)}`);
                }
                if (path.endsWith('.image') || path.endsWith('.photo') || path.endsWith('.logo')) {
                    const card = el.closest('div').parentElement;
                    const img = card ? card.querySelector('.thumb-preview') : null;
                    if (img) img.setAttribute('src', resolvePreviewUrl(value, img.dataset.fallback || PLACEHOLDER_PROJECT));
                }
                markDirty();
            }
        });

        main.addEventListener('change', (e) => {
            const el = e.target;
            if (el.dataset.bindBool) {
                setByPath(state.data, el.dataset.bindBool, Boolean(el.checked));
                markDirty();
            } else if (el.tagName === 'SELECT' && el.dataset.bind) {
                setByPath(state.data, el.dataset.bind, el.value);
                markDirty();
            }
        });

        main.addEventListener('click', async (e) => {
            const jumpBtn = e.target.closest('[data-jump-tab]');
            if (jumpBtn) {
                switchTab(jumpBtn.dataset.jumpTab);
                return;
            }

            const uploadBtn = e.target.closest('[data-upload-path]');
            if (uploadBtn) {
                if (state.mode !== 'backend' && state.mode !== 'github') {
                    showToast('Connect Backend API or GitHub Pages mode first to upload files.', 'error');
                    return;
                }
                state.pendingUploadTarget = {
                    type: 'bind',
                    path: uploadBtn.dataset.uploadPath,
                    folder: uploadBtn.dataset.uploadFolder
                };
                fileInput.value = '';
                fileInput.accept = uploadBtn.dataset.uploadFolder === 'files'
                    ? '.pdf,.txt,.doc,.docx,.csv,.xlsx,.pptx,.zip,.jpg,.jpeg,.png,.gif,.webp'
                    : '.jpg,.jpeg,.png,.gif,.webp';
                fileInput.click();
                return;
            }

            const mediaUploadBtn = e.target.closest('[data-media-upload]');
            if (mediaUploadBtn) {
                const folder = mediaUploadBtn.dataset.mediaUpload;
                state.pendingUploadTarget = { type: 'media', folder };
                fileInput.value = '';
                fileInput.accept = folder === 'files'
                    ? '.pdf,.txt,.doc,.docx,.csv,.xlsx,.pptx,.zip,.jpg,.jpeg,.png,.gif,.webp'
                    : '.jpg,.jpeg,.png,.gif,.webp';
                fileInput.click();
                return;
            }

            const copyBtn = e.target.closest('[data-copy-path]');
            if (copyBtn) {
                try {
                    await navigator.clipboard.writeText(copyBtn.dataset.copyPath);
                    showToast(`Copied: ${copyBtn.dataset.copyPath}`, 'success');
                } catch (_err) {
                    showToast(copyBtn.dataset.copyPath, 'info');
                }
                return;
            }

            const delMediaBtn = e.target.closest('[data-delete-media]');
            if (delMediaBtn) {
                const target = delMediaBtn.dataset.deleteMedia;
                const ok = await confirmAction('Delete File', `Permanently delete "${target}"?`, 'Delete');
                if (!ok) return;
                try {
                    if (state.mode === 'backend') {
                        await apiRequest(`/api/media?path=${encodeURIComponent(target)}`, { method: 'DELETE' });
                    } else if (state.mode === 'github' && state.gh) {
                        await ghDeleteFile(state.gh, target, `Delete ${target} via Master Admin`);
                    }
                    await loadMedia();
                    renderActiveTab();
                    showToast('File deleted.', 'success');
                } catch (err) {
                    showToast(`Delete failed: ${err.message}`, 'error');
                }
                return;
            }

            const fmtBtn = e.target.closest('[data-fmt]');
            if (fmtBtn) {
                const idx = Number(fmtBtn.dataset.blog);
                const ta = document.getElementById(`blog-editor-${idx}`);
                if (!ta) return;
                const start = ta.selectionStart || 0;
                const end = ta.selectionEnd || 0;
                const sel = ta.value.slice(start, end) || 'Text';
                const map = {
                    h2: `<h2>${sel}</h2>`,
                    h3: `<h3>${sel}</h3>`,
                    p: `<p>${sel}</p>`,
                    bold: `<strong>${sel}</strong>`,
                    italic: `<em>${sel}</em>`,
                    code: `<code>${sel}</code>`,
                    ul: `<ul>\n  <li>${sel}</li>\n</ul>`,
                    quote: `<blockquote>${sel}</blockquote>`,
                    link: `<a href="https://example.com" target="_blank" rel="noopener noreferrer">${sel}</a>`
                };
                const insert = map[fmtBtn.dataset.fmt] || sel;
                ta.value = ta.value.slice(0, start) + insert + ta.value.slice(end);
                setByPath(state.data, `blogs.${idx}.content`, ta.value);
                markDirty();
                ta.focus();
                return;
            }

            const prevBtn = e.target.closest('[data-toggle-preview]');
            if (prevBtn) {
                const idx = Number(prevBtn.dataset.togglePreview);
                const box = document.getElementById(`blog-preview-${idx}`);
                const ta = document.getElementById(`blog-editor-${idx}`);
                if (!box || !ta) return;
                if (box.hidden) {
                    box.innerHTML = Safe.sanitizeHtml(ta.value);
                    box.hidden = false;
                } else {
                    box.hidden = true;
                }
                return;
            }

            const msgToggle = e.target.closest('[data-msg-toggle]');
            if (msgToggle) {
                const id = msgToggle.dataset.msgToggle;
                const read = msgToggle.dataset.msgRead === '1';
                try {
                    await apiRequest(`/api/messages/${encodeURIComponent(id)}`, {
                        method: 'PATCH',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ read })
                    });
                    await loadMessages();
                    renderActiveTab();
                } catch (err) {
                    showToast(err.message, 'error');
                }
                return;
            }

            const msgDel = e.target.closest('[data-msg-delete]');
            if (msgDel) {
                const ok = await confirmAction('Delete Message', 'Permanently delete this contact message?', 'Delete');
                if (!ok) return;
                try {
                    await apiRequest(`/api/messages/${encodeURIComponent(msgDel.dataset.msgDelete)}`, { method: 'DELETE' });
                    await loadMessages();
                    renderActiveTab();
                    showToast('Message deleted.', 'success');
                } catch (err) {
                    showToast(err.message, 'error');
                }
                return;
            }

            const actionBtn = e.target.closest('[data-action]');
            if (!actionBtn) return;
            const action = actionBtn.dataset.action;

            if (action === 'add-stat') {
                state.data.profile.stats.push({ value: '10+', label: 'New Metric' });
                markDirty(); renderActiveTab();
            } else if (action === 'add-summary') {
                if (!Array.isArray(state.data.profile.summary)) state.data.profile.summary = [];
                state.data.profile.summary.push({ icon: 'fas fa-circle-info', label: 'Label', value: 'Value' });
                markDirty(); renderActiveTab();
            } else if (action === 'add-nav') {
                state.data.navigation.push({ label: 'New Link', href: '#home', visible: true });
                markDirty(); renderActiveTab();
            } else if (action === 'add-footer-link') {
                state.data.footer.links.push({ label: 'Link', href: '#home' });
                markDirty(); renderActiveTab();
            } else if (action === 'add-skill-cat') {
                state.data.skills.push({ category: 'New Category', icon: 'fas fa-layer-group', visible: true, items: [{ name: 'Skill Name', percent: '80%' }] });
                markDirty(); renderActiveTab();
            } else if (action === 'add-skill-item') {
                state.data.skills[Number(actionBtn.dataset.cat)].items.push({ name: 'New Skill', percent: '75%' });
                markDirty(); renderActiveTab();
            } else if (action === 'delete-skill-item') {
                const ci = Number(actionBtn.dataset.cat);
                const ii = Number(actionBtn.dataset.item);
                state.data.skills[ci].items.splice(ii, 1);
                markDirty(); renderActiveTab();
            } else if (action === 'add-service') {
                state.data.services.push({ title: 'New Service', icon: 'fas fa-star', description: '', visible: true });
                markDirty(); renderActiveTab();
            } else if (action === 'add-project') {
                state.data.projects.push({ title: 'New Project', description: '', image: '', link: '', repo: '', tags: [], visible: true });
                markDirty(); renderActiveTab();
            } else if (action === 'add-gallery') {
                state.data.gallery.push({ title: 'New Photo', image: '', caption: '', category: '', visible: true });
                markDirty(); renderActiveTab();
            } else if (action === 'add-file') {
                state.data.files.push({ title: 'New Document', category: 'Resource', description: '', url: '', buttonLabel: 'Download', type: '', size: 0, visible: true });
                markDirty(); renderActiveTab();
            } else if (action === 'add-blog') {
                const id = `post-${Date.now().toString(36)}`;
                state.data.blogs.unshift({ id, title: 'New Article', category: 'Cybersecurity', readTime: '4 min read', date: new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' }), coverImage: '', excerpt: '', link: `blog.html?id=${id}`, published: true, content: '<p>Write your article here...</p>' });
                markDirty(); renderActiveTab();
            } else if (action === 'add-social') {
                state.data.profile.socials.push({ name: 'Platform', icon: 'fas fa-link', url: 'https://', visible: true });
                markDirty(); renderActiveTab();
            } else if (action === 'add-cmd') {
                state.data.terminal.commands.push({ name: 'hello', output: 'Welcome to TechAstra!' });
                markDirty(); renderActiveTab();
            } else if (action === 'move-up' || action === 'move-down') {
                const arr = getByPath(state.data, actionBtn.dataset.list);
                const idx = Number(actionBtn.dataset.index);
                const target = action === 'move-up' ? idx - 1 : idx + 1;
                if (Array.isArray(arr) && target >= 0 && target < arr.length) {
                    const tmp = arr[idx]; arr[idx] = arr[target]; arr[target] = tmp;
                    markDirty(); renderActiveTab();
                }
            } else if (action === 'duplicate') {
                const arr = getByPath(state.data, actionBtn.dataset.list);
                const idx = Number(actionBtn.dataset.index);
                if (Array.isArray(arr) && arr[idx]) {
                    const copy = clone(arr[idx]);
                    if (copy.id) {
                        copy.id = `${copy.id}-copy-${Date.now().toString(36)}`;
                        if (copy.link && copy.link.startsWith('blog.html')) copy.link = `blog.html?id=${copy.id}`;
                    }
                    arr.splice(idx + 1, 0, copy);
                    markDirty(); renderActiveTab();
                    showToast('Item duplicated.', 'info');
                }
            } else if (action === 'delete') {
                const listPath = actionBtn.dataset.list;
                const idx = Number(actionBtn.dataset.index);
                const ok = await confirmAction('Delete Item', 'Are you sure you want to remove this item?', 'Delete');
                if (!ok) return;
                const arr = getByPath(state.data, listPath);
                if (Array.isArray(arr)) {
                    arr.splice(idx, 1);
                    markDirty(); renderActiveTab();
                    showToast('Item deleted. Remember to Save/Publish.', 'info');
                }
            } else if (action === 'refresh-media') {
                await loadMedia(); renderActiveTab(); showToast('Media library refreshed.', 'info');
            } else if (action === 'refresh-messages') {
                await loadMessages(); renderActiveTab(); showToast('Inbox refreshed.', 'info');
            } else if (action === 'export-config-js') {
                downloadTextFile('config.js', generateConfigJs(state.data), 'application/javascript;charset=utf-8');
                showToast('Downloaded data/config.js', 'success');
            } else if (action === 'export-site-json') {
                downloadTextFile('site-data.json', JSON.stringify(state.data, null, 2) + '\n', 'application/json;charset=utf-8');
                showToast('Downloaded data/site-data.json', 'success');
            } else if (action === 'export-sitemap') {
                downloadTextFile('sitemap.xml', generateSitemapXml(state.data), 'application/xml;charset=utf-8');
                showToast('Downloaded sitemap.xml', 'success');
            } else if (action === 'export-messages-csv') {
                const csvCell = (v) => {
                    let s = String(v ?? '').replace(/\r?\n/g, ' ');
                    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // Formula injection protection
                    return `"${s.replace(/"/g, '""')}"`;
                };
                const rows = [['Date', 'Name', 'Email', 'Subject', 'Message', 'Status'].join(',')];
                state.messages.forEach(m => rows.push([m.createdAt, m.name, m.email, m.subject, m.message, m.read ? 'Read' : 'Unread'].map(csvCell).join(',')));
                downloadTextFile('messages.csv', rows.join('\n'), 'text/csv;charset=utf-8');
            } else if (action === 'import-json') {
                state.pendingUploadTarget = { type: 'import-json' };
                fileInput.value = '';
                fileInput.accept = '.json';
                fileInput.click();
            } else if (action === 'reset-defaults') {
                const ok = await confirmAction('Reset Data', 'Discard all unsaved edits and restore default site data?', 'Reset');
                if (!ok) return;
                state.data = getDefaultData();
                markDirty();
                renderActiveTab();
                showToast('Defaults restored.', 'info');
            }
        });

        fileInput.addEventListener('change', async () => {
            const file = fileInput.files && fileInput.files[0];
            const target = state.pendingUploadTarget;
            state.pendingUploadTarget = null;
            if (!file || !target) return;

            if (target.type === 'import-json') {
                try {
                    const text = await file.text();
                    const parsed = JSON.parse(text);
                    if (!parsed || typeof parsed !== 'object' || !parsed.profile) {
                        throw new Error('Invalid portfolio backup JSON file.');
                    }
                    state.data = normalizeData(parsed);
                    markDirty();
                    renderActiveTab();
                    showToast('Backup imported. Click Save/Publish to apply live.', 'success');
                } catch (err) {
                    showToast(`Import failed: ${err.message}`, 'error');
                }
                return;
            }

            try {
                showToast(`Uploading ${file.name}...`, 'info');
                const uploaded = await uploadFile(file, target.folder);
                if (uploaded && target.type === 'bind') {
                    setByPath(state.data, target.path, uploaded.path);
                    if (target.path.endsWith('.url') && target.path.startsWith('files.')) {
                        const idx = target.path.split('.')[1];
                        setByPath(state.data, `files.${idx}.size`, uploaded.size);
                        setByPath(state.data, `files.${idx}.type`, uploaded.type);
                    }
                    markDirty();
                }
                await loadMedia();
                renderActiveTab();
                showToast(`Uploaded ${uploaded.name}!`, 'success');
            } catch (err) {
                showToast(`Upload failed: ${err.message}`, 'error');
            }
        });
    }

    // ---------- Initialization & Auth Bootstrap ----------

    document.addEventListener('DOMContentLoaded', async () => {
        if (!Safe) return;

        let savedTheme = 'light';
        try { savedTheme = localStorage.getItem('site_theme') || 'light'; } catch (_err) { /* ignore */ }
        setTheme(savedTheme);

        document.getElementById('theme-toggle').addEventListener('click', () => {
            setTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
        });
        document.getElementById('sidebar-open').addEventListener('click', openMobileSidebar);
        document.getElementById('sidebar-close').addEventListener('click', closeMobileSidebar);
        document.getElementById('sidebar-backdrop').addEventListener('click', closeMobileSidebar);
        document.getElementById('sidebar-nav').addEventListener('click', (e) => {
            const btn = e.target.closest('.nav-item[data-tab]');
            if (btn) switchTab(btn.dataset.tab);
        });
        document.getElementById('btn-save-publish').addEventListener('click', saveOrPublish);
        document.getElementById('btn-live-preview').addEventListener('click', () => {
            syncDraftToPreview();
            window.open('../index.html?preview=1', '_blank', 'noopener');
        });
        document.getElementById('btn-logout').addEventListener('click', async () => {
            if (state.dirty) {
                const ok = await confirmAction('Unsaved Changes', 'You have unsaved changes. Leave this session anyway?', 'Leave');
                if (!ok) return;
            }
            if (state.mode === 'backend') {
                try { await apiRequest('/api/auth/logout', { method: 'POST' }); } catch (_err) { /* ignore */ }
            }
            if (state.mode === 'github') {
                try { sessionStorage.removeItem(GH_SESSION_KEY); } catch (_err) { /* ignore */ }
            }
            state.mode = 'local';
            state.csrfToken = '';
            state.username = '';
            state.gh = null;
            clearDirty();
            showAuthGate();
        });

        window.addEventListener('beforeunload', (e) => {
            if (state.dirty) {
                e.preventDefault();
                e.returnValue = '';
            }
        });

        // Auth tab switching
        document.querySelectorAll('.auth-tab').forEach(btn => {
            btn.addEventListener('click', () => switchAuthTab(btn.dataset.authMode));
        });

        // Backend login
        document.getElementById('auth-form-backend').addEventListener('submit', async (e) => {
            e.preventDefault();
            const submitBtn = document.getElementById('btn-backend-login');
            const apiInput = document.getElementById('login-api-url').value.trim().replace(/\/+$/, '');
            const username = document.getElementById('login-username').value.trim();
            const password = document.getElementById('login-password').value;
            document.getElementById('auth-error').hidden = true;
            submitBtn.disabled = true;

            try {
                state.apiBase = apiInput;
                const loginRes = await fetch(`${state.apiBase}/api/auth/login`, {
                    method: 'POST',
                    credentials: 'include',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ username, password })
                });
                const loginJson = await loginRes.json().catch(() => ({}));
                if (!loginRes.ok) {
                    throw new Error(loginJson.error || `Login failed (${loginRes.status})`);
                }
                state.mode = 'backend';
                state.csrfToken = loginJson.csrfToken || '';
                state.username = loginJson.username || username;
                document.getElementById('login-password').value = '';

                const siteRes = await apiRequest('/api/site?includeHidden=1');
                state.data = normalizeData(siteRes);
                clearDirty();
                await enterAdminShell();
                showToast('Signed in to live backend!', 'success');
            } catch (err) {
                showAuthError(err.message || 'Could not reach backend API.');
            } finally {
                submitBtn.disabled = false;
            }
        });

        // GitHub Pages API login
        document.getElementById('auth-form-github').addEventListener('submit', async (e) => {
            e.preventDefault();
            const submitBtn = document.getElementById('btn-github-login');
            const owner = document.getElementById('gh-owner').value.trim();
            const repo = document.getElementById('gh-repo').value.trim();
            const branch = document.getElementById('gh-branch').value.trim() || 'main';
            const token = document.getElementById('gh-token').value.trim();
            document.getElementById('auth-error').hidden = true;
            submitBtn.disabled = true;

            try {
                if (!owner || !repo || !token) throw new Error('Please fill in owner, repository, and token.');
                const cfg = { owner, repo, branch, token };
                await ghVerifyRepo(cfg);
                state.mode = 'github';
                state.gh = cfg;
                try { sessionStorage.setItem(GH_SESSION_KEY, JSON.stringify(cfg)); } catch (_err) { /* ignore */ }
                document.getElementById('gh-token').value = '';

                const remoteData = await ghLoadSiteData(cfg).catch(() => null);
                state.data = remoteData ? normalizeData(remoteData) : getDefaultData();
                state.data.settings.githubOwner = owner;
                state.data.settings.githubRepo = repo;
                state.data.settings.githubBranch = branch;
                clearDirty();
                await enterAdminShell();
                showToast(`Connected to ${owner}/${repo}!`, 'success');
            } catch (err) {
                showAuthError(err.message || 'GitHub verification failed.');
            } finally {
                submitBtn.disabled = false;
            }
        });

        // Offline local editor
        document.getElementById('btn-enter-local').addEventListener('click', async () => {
            state.mode = 'local';
            let loaded = null;
            try {
                const draftRaw = localStorage.getItem(DRAFT_STORAGE_KEY);
                if (draftRaw) loaded = JSON.parse(draftRaw);
            } catch (_err) { /* ignore */ }
            state.data = loaded && loaded.profile ? normalizeData(loaded) : getDefaultData();
            clearDirty();
            await enterAdminShell();
        });

        bindWorkspaceEvents();

        // Auto-detect active backend session or GitHub session in sessionStorage
        const runtime = window.PORTFOLIO_RUNTIME || {};
        const defaultData = getDefaultData();
        const apiBase = runtime.backendMode
            ? String(runtime.apiBaseUrl || '').replace(/\/+$/, '')
            : String((defaultData.settings && defaultData.settings.apiBaseUrl) || '').replace(/\/+$/, '');
        document.getElementById('login-api-url').value = apiBase;

        if (runtime.backendMode || apiBase) {
            state.apiBase = apiBase;
            try {
                const res = await fetch(`${apiBase}/api/auth/session`, { credentials: 'include' });
                if (res.ok) {
                    const sess = await res.json();
                    if (sess.authenticated) {
                        state.mode = 'backend';
                        state.csrfToken = sess.csrfToken || '';
                        state.username = sess.username || 'admin';
                        const siteRes = await apiRequest('/api/site?includeHidden=1');
                        state.data = normalizeData(siteRes);
                        clearDirty();
                        await enterAdminShell();
                        return;
                    }
                    showAuthGate('backend');
                    if (sess.configured === false) {
                        showAuthInfo('Backend running, admin credentials not configured yet. Run "node server/setup.js" or set ADMIN_USER and ADMIN_PASSWORD.');
                    }
                    return;
                }
            } catch (_err) { /* fall through to auth gate */ }
        }

        // Check existing GitHub sessionStorage token
        try {
            const rawGh = sessionStorage.getItem(GH_SESSION_KEY);
            if (rawGh) {
                const cfg = JSON.parse(rawGh);
                if (cfg && cfg.owner && cfg.repo && cfg.token) {
                    await ghVerifyRepo(cfg);
                    state.mode = 'github';
                    state.gh = cfg;
                    const remoteData = await ghLoadSiteData(cfg).catch(() => null);
                    state.data = remoteData ? normalizeData(remoteData) : defaultData;
                    clearDirty();
                    await enterAdminShell();
                    return;
                }
            }
        } catch (_err) {
            try { sessionStorage.removeItem(GH_SESSION_KEY); } catch (_ignore) { /* ignore */ }
        }

        showAuthGate(runtime.backendMode ? 'backend' : 'github');
    });
})();
