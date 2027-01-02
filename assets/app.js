(function () {
    'use strict';

    const Safe = window.PortfolioSafe;
    const DRAFT_STORAGE_KEY = 'techastra_admin_draft_v2';
    const PREVIEW_CHANNEL = 'techastra_portfolio_preview';
    const PLACEHOLDERS = {
        logo: './assets/placeholders/logo.svg',
        profile: './assets/placeholders/profile.svg',
        project: './assets/placeholders/project.svg'
    };

    let currentThemeCfg = {};

    function applyAccentColors(themeCfg, activeTheme) {
        if (!themeCfg || !Safe) return;
        const root = document.documentElement.style;
        const isLight = activeTheme === 'light';
        if (isLight && themeCfg.lightPrimary) {
            root.setProperty('--primary', Safe.safeColor(themeCfg.lightPrimary, '#0284c7'));
        } else if (!isLight && themeCfg.accentBlue) {
            root.setProperty('--primary', Safe.safeColor(themeCfg.accentBlue, '#3b82f6'));
        } else {
            root.removeProperty('--primary');
        }
        if (themeCfg.accentPurple) root.setProperty('--accent-purple', Safe.safeColor(themeCfg.accentPurple, isLight ? '#4f46e5' : '#8b5cf6'));
        if (themeCfg.accentGreen) root.setProperty('--accent-green', Safe.safeColor(themeCfg.accentGreen, isLight ? '#059669' : '#10b981'));
    }

    function applyTheme(theme, persist) {
        const next = theme === 'dark' ? 'dark' : 'light';
        document.documentElement.setAttribute('data-theme', next);
        if (persist) {
            try { localStorage.setItem('site_theme', next); } catch (_err) { /* ignore */ }
        }
        const btn = document.getElementById('theme-toggle');
        if (btn) {
            btn.innerHTML = next === 'light'
                ? '<i class="fas fa-moon" aria-hidden="true"></i>'
                : '<i class="fas fa-sun" aria-hidden="true"></i>';
            btn.setAttribute('aria-pressed', next === 'dark' ? 'true' : 'false');
            btn.setAttribute('title', next === 'light' ? 'Switch to Dark Theme' : 'Switch to Light Theme');
        }
        const themeMeta = document.querySelector('meta[name="theme-color"]');
        if (themeMeta) {
            themeMeta.setAttribute('content', next === 'light' ? '#edf6fc' : '#0a0b10');
        }
        applyAccentColors(currentThemeCfg, next);
    }

    function setImageWithFallback(imgEl, rawSrc, fallbackSrc, altText) {
        if (!imgEl) return;
        const cleanSrc = Safe.safeUrl(rawSrc, { allowHash: false, allowMailTel: false, allowDataImage: true });
        imgEl.alt = altText || '';
        imgEl.onerror = function () {
            imgEl.onerror = null;
            if (imgEl.getAttribute('src') !== fallbackSrc) {
                imgEl.setAttribute('src', fallbackSrc);
            }
        };
        imgEl.setAttribute('src', cleanSrc || fallbackSrc);
    }

    function attachImageFallbacks(container, fallbackSrc) {
        if (!container) return;
        container.querySelectorAll('img').forEach(img => {
            img.addEventListener('error', function onErr() {
                img.removeEventListener('error', onErr);
                if (img.getAttribute('src') !== fallbackSrc) {
                    img.setAttribute('src', fallbackSrc);
                }
            });
        });
    }

    function getApiBase(data) {
        const runtime = window.PORTFOLIO_RUNTIME || {};
        if (runtime.backendMode) {
            return String(runtime.apiBaseUrl || '').replace(/\/+$/, '');
        }
        const configured = data && data.settings && data.settings.apiBaseUrl ? String(data.settings.apiBaseUrl).trim() : '';
        return configured ? configured.replace(/\/+$/, '') : '';
    }

    function isBackendActive(data) {
        const runtime = window.PORTFOLIO_RUNTIME || {};
        return Boolean(runtime.backendMode || (data && data.settings && data.settings.apiBaseUrl));
    }

    function normalizeData(raw) {
        const base = (raw && typeof raw === 'object') ? raw : {};
        const profile = (base.profile && typeof base.profile === 'object') ? base.profile : {};

        let stats = [];
        if (Array.isArray(profile.stats)) {
            stats = profile.stats;
        } else if (profile.stats && typeof profile.stats === 'object') {
            if (profile.stats.experience) stats.push({ value: profile.stats.experience, label: 'Years Experience' });
            if (profile.stats.audits) stats.push({ value: profile.stats.audits, label: 'Audits Conducted' });
            if (profile.stats.models) stats.push({ value: profile.stats.models, label: 'AI Models Deployed' });
        }

        let summary = [];
        if (Array.isArray(profile.summary)) {
            summary = profile.summary;
        } else {
            if (profile.brand) summary.push({ icon: 'fas fa-shield-halved', label: 'Organization', value: profile.brand });
            if (profile.location) summary.push({ icon: 'fas fa-location-dot', label: 'Location', value: profile.location });
            if (profile.title) summary.push({ icon: 'fas fa-briefcase', label: 'Focus', value: profile.title });
            if (profile.availability) summary.push({ icon: 'fas fa-clock', label: 'Status', value: profile.availability });
        }

        let socials = [];
        if (Array.isArray(profile.socials)) {
            socials = profile.socials;
        } else if (profile.socials && typeof profile.socials === 'object') {
            const iconMap = { github: 'fab fa-github', linkedin: 'fab fa-linkedin', facebook: 'fab fa-facebook', instagram: 'fab fa-instagram', twitter: 'fab fa-x-twitter', youtube: 'fab fa-youtube' };
            Object.entries(profile.socials).forEach(([k, v]) => {
                if (v) socials.push({ name: k.charAt(0).toUpperCase() + k.slice(1), icon: iconMap[k] || 'fas fa-link', url: String(v), visible: true });
            });
        }

        return {
            ...base,
            meta: (base.meta && typeof base.meta === 'object') ? base.meta : {},
            theme: (base.theme && typeof base.theme === 'object') ? base.theme : {},
            settings: (base.settings && typeof base.settings === 'object') ? base.settings : {},
            navigation: Array.isArray(base.navigation) ? base.navigation : [],
            sections: (base.sections && typeof base.sections === 'object') ? base.sections : {},
            profile: { ...profile, stats, summary, socials },
            terminal: (base.terminal && typeof base.terminal === 'object') ? base.terminal : {},
            contact: (base.contact && typeof base.contact === 'object') ? base.contact : {},
            footer: (base.footer && typeof base.footer === 'object') ? base.footer : {},
            skills: Array.isArray(base.skills) ? base.skills : [],
            services: Array.isArray(base.services) ? base.services : [],
            projects: Array.isArray(base.projects) ? base.projects : [],
            gallery: Array.isArray(base.gallery) ? base.gallery : [],
            files: Array.isArray(base.files) ? base.files : [],
            blogs: Array.isArray(base.blogs) ? base.blogs : []
        };
    }

    async function loadSiteData() {
        const params = new URLSearchParams(window.location.search);
        const isPreview = params.get('preview') === '1';

        if (isPreview) {
            try {
                const draftRaw = localStorage.getItem(DRAFT_STORAGE_KEY);
                if (draftRaw) {
                    const draft = JSON.parse(draftRaw);
                    if (draft && typeof draft === 'object' && draft.profile) {
                        const banner = document.getElementById('preview-banner');
                        if (banner) banner.hidden = false;
                        return { data: normalizeData(draft), isPreview: true };
                    }
                }
            } catch (_err) { /* fall through */ }
        }

        const fallback = (typeof window.SITE_DATA !== 'undefined' && window.SITE_DATA) ? window.SITE_DATA : null;
        const runtime = window.PORTFOLIO_RUNTIME || {};
        const apiBase = getApiBase(fallback);

        if (runtime.backendMode || apiBase) {
            try {
                const res = await fetch(`${apiBase}/api/site`, { cache: 'no-store' });
                if (res.ok) {
                    const json = await res.json();
                    if (json && typeof json === 'object' && json.profile) {
                        return { data: normalizeData(json), isPreview: false };
                    }
                }
            } catch (_err) { /* fall back to static */ }
        }

        if (window.location.protocol === 'http:' || window.location.protocol === 'https:') {
            try {
                const res = await fetch('./data/site-data.json', { cache: 'no-cache' });
                if (res.ok) {
                    const json = await res.json();
                    if (json && typeof json === 'object' && json.profile) {
                        return { data: normalizeData(json), isPreview: false };
                    }
                }
            } catch (_err) { /* fall back to config.js */ }
        }

        return { data: fallback ? normalizeData(fallback) : null, isPreview: false };
    }

    function setMetaContent(selector, value) {
        const el = document.querySelector(selector);
        if (el && value) el.setAttribute('content', String(value));
    }

    function renderShared(data) {
        const p = data.profile;
        const meta = data.meta;
        currentThemeCfg = data.theme || {};

        let savedTheme = null;
        try { savedTheme = localStorage.getItem('site_theme'); } catch (_err) { /* ignore */ }
        const activeTheme = (savedTheme === 'light' || savedTheme === 'dark')
            ? savedTheme
            : (currentThemeCfg.defaultTheme === 'dark' ? 'dark' : 'light');
        applyTheme(activeTheme, false);

        const navBrand = document.getElementById('nav-brand');
        const navLogo = document.getElementById('nav-logo');
        if (navBrand && p.brand) navBrand.textContent = p.brand;
        setImageWithFallback(navLogo, p.logo, PLACEHOLDERS.logo, `${p.brand || 'Brand'} Logo`);

        const footerText = document.getElementById('footer-text');
        const footerLinks = document.getElementById('footer-links');
        const year = String(new Date().getFullYear());
        if (footerText) {
            const tpl = (data.footer && data.footer.text)
                ? data.footer.text
                : `© {year} ${p.brand || 'TechAstra Solutions'} | ${p.name || 'Lokesh Prasai'}. All rights reserved.`;
            footerText.textContent = tpl.replace(/\{year\}/g, year);
        }
        if (footerLinks) {
            const links = Array.isArray(data.footer && data.footer.links) ? data.footer.links.slice() : [];
            if (data.settings && data.settings.showAdminLink) {
                links.push({ label: 'Admin', href: './masteradmin/' });
            }
            footerLinks.innerHTML = links.map(l => {
                const href = Safe.safeUrl(l.href, { allowHash: true, allowMailTel: true });
                if (!href || !l.label) return '';
                const isExternal = /^https?:\/\//i.test(href);
                return `<a href="${Safe.escapeAttr(href)}"${isExternal ? ' target="_blank" rel="noopener noreferrer"' : ''}>${Safe.escapeHtml(l.label)}</a>`;
            }).join('');
        }

        if (document.getElementById('hero-photo')) {
            if (meta.title) document.title = meta.title;
            setMetaContent('meta[name="description"]', meta.description);
            setMetaContent('meta[name="keywords"]', meta.keywords);
            setMetaContent('meta[name="author"]', meta.author || p.name);
            setMetaContent('meta[property="og:title"]', meta.ogTitle || meta.title);
            setMetaContent('meta[property="og:description"]', meta.ogDescription || meta.description);
            if (meta.siteUrl) {
                const siteUrl = Safe.safeUrl(meta.siteUrl, { allowHash: false, allowMailTel: false });
                if (siteUrl) {
                    const canon = document.getElementById('page-canonical');
                    if (canon) canon.setAttribute('href', siteUrl.replace(/\/?$/, '/'));
                    setMetaContent('#og-url', siteUrl.replace(/\/?$/, '/'));
                    if (meta.ogImage) {
                        const ogImg = /^https?:\/\//i.test(meta.ogImage)
                            ? meta.ogImage
                            : `${siteUrl.replace(/\/+$/, '')}/${meta.ogImage.replace(/^\.?\//, '')}`;
                        const safeOg = Safe.safeUrl(ogImg, { allowHash: false, allowMailTel: false });
                        if (safeOg) setMetaContent('#og-image', safeOg);
                    }
                }
            }
        }
    }

    function renderHeroName(el, fullName, highlight, flagSrc) {
        if (!el) return;
        const name = String(fullName || 'Lokesh Prasai').trim();
        const hl = String(highlight || '').trim();
        const safeFlag = Safe.safeUrl(flagSrc, { allowHash: false, allowMailTel: false, allowDataImage: true });
        const flagHtml = safeFlag
            ? `<img class="hero-name-flag" src="${Safe.escapeAttr(safeFlag)}" alt="animated nepal flag">`
            : '';

        if (hl && name.includes(hl)) {
            const idx = name.lastIndexOf(hl);
            const before = name.slice(0, idx);
            const after = name.slice(idx + hl.length);
            el.innerHTML = `${Safe.escapeHtml(before)}<span class="hero-name-tail"><span class="gradient-text">${Safe.escapeHtml(hl)}</span>${Safe.escapeHtml(after)}${flagHtml}</span>`;
        } else {
            const parts = name.split(/\s+/);
            if (parts.length > 1) {
                const last = parts.pop();
                el.innerHTML = `${Safe.escapeHtml(parts.join(' '))} <span class="hero-name-tail"><span class="gradient-text">${Safe.escapeHtml(last)}</span>${flagHtml}</span>`;
            } else {
                el.innerHTML = `<span class="hero-name-tail">${Safe.escapeHtml(name)}${flagHtml}</span>`;
            }
        }

        const flagImg = el.querySelector('.hero-name-flag');
        if (flagImg) {
            flagImg.addEventListener('error', () => { flagImg.hidden = true; }, { once: true });
        }
    }

    function applySectionMeta(id, cfg, hasContent, forceHideWhenEmpty) {
        const secEl = document.getElementById(id);
        if (!secEl) return false;
        const isVisible = cfg ? cfg.visible !== false : true;
        const show = isVisible && (!forceHideWhenEmpty || hasContent);
        secEl.hidden = !show;
        if (cfg) {
            const sub = document.getElementById(`sec-${id}-subtitle`);
            const title = document.getElementById(`sec-${id}-title`);
            const desc = document.getElementById(`sec-${id}-desc`);
            if (sub && cfg.subtitle !== undefined) sub.textContent = cfg.subtitle;
            if (title && cfg.title !== undefined) title.textContent = cfg.title;
            if (desc) {
                desc.textContent = cfg.description || '';
                desc.hidden = !cfg.description;
            }
        }
        return show;
    }

    function renderFileIcon(mimeOrName) {
        const s = String(mimeOrName || '').toLowerCase();
        if (s.includes('pdf')) return 'fas fa-file-pdf';
        if (s.includes('doc')) return 'fas fa-file-word';
        if (s.includes('xls') || s.includes('csv')) return 'fas fa-file-excel';
        if (s.includes('zip') || s.includes('rar') || s.includes('tar')) return 'fas fa-file-zipper';
        if (s.includes('png') || s.includes('jpg') || s.includes('jpeg') || s.includes('webp') || s.includes('image')) return 'fas fa-file-image';
        return 'fas fa-file-lines';
    }

    function formatBytes(bytes) {
        const n = Number(bytes);
        if (!Number.isFinite(n) || n <= 0) return '';
        if (n < 1024) return `${n} B`;
        if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
        return `${(n / (1024 * 1024)).toFixed(1)} MB`;
    }

    let cleanupScrollSpy = null;
    let cleanupTerminal = null;
    let cleanupContact = null;
    let lightboxItems = [];
    let lightboxIndex = 0;
    let activeBlogCategory = 'All';

    function openLightbox(idx) {
        if (!lightboxItems.length) return;
        const lb = document.getElementById('lightbox');
        const img = document.getElementById('lightbox-img');
        const cap = document.getElementById('lightbox-caption');
        const counter = document.getElementById('lightbox-counter');
        if (!lb || !img || !cap) return;

        lightboxIndex = (idx + lightboxItems.length) % lightboxItems.length;
        const item = lightboxItems[lightboxIndex];
        setImageWithFallback(img, item.image, PLACEHOLDERS.project, item.title || 'Gallery photo');
        cap.textContent = [item.title, item.caption].filter(Boolean).join(' — ');
        if (counter) counter.textContent = `${lightboxIndex + 1} / ${lightboxItems.length}`;
        lb.hidden = false;
        document.body.classList.add('modal-open');
        const closeBtn = document.getElementById('lightbox-close');
        if (closeBtn) closeBtn.focus();
    }

    function closeLightbox() {
        const lb = document.getElementById('lightbox');
        if (lb && !lb.hidden) {
            lb.hidden = true;
            document.body.classList.remove('modal-open');
        }
    }

    function bindLightboxOnce() {
        const lb = document.getElementById('lightbox');
        if (!lb || lb.dataset.bound === '1') return;
        lb.dataset.bound = '1';

        document.getElementById('lightbox-close').addEventListener('click', closeLightbox);
        document.getElementById('lightbox-prev').addEventListener('click', () => openLightbox(lightboxIndex - 1));
        document.getElementById('lightbox-next').addEventListener('click', () => openLightbox(lightboxIndex + 1));
        lb.addEventListener('click', (e) => {
            if (e.target === lb) closeLightbox();
        });
        document.addEventListener('keydown', (e) => {
            if (lb.hidden) return;
            if (e.key === 'Escape') closeLightbox();
            if (e.key === 'ArrowLeft') openLightbox(lightboxIndex - 1);
            if (e.key === 'ArrowRight') openLightbox(lightboxIndex + 1);
        });

        // Touch swipe support (matching lataprasai.com.np)
        let touchStartX = 0;
        const swipeArea = document.getElementById('lightbox-swipe-area') || lb;
        swipeArea.addEventListener('touchstart', (e) => {
            if (e.changedTouches && e.changedTouches[0]) touchStartX = e.changedTouches[0].clientX;
        }, { passive: true });
        swipeArea.addEventListener('touchend', (e) => {
            if (!e.changedTouches || !e.changedTouches[0]) return;
            const dx = e.changedTouches[0].clientX - touchStartX;
            if (Math.abs(dx) > 45) {
                if (dx < 0) openLightbox(lightboxIndex + 1);
                else openLightbox(lightboxIndex - 1);
            }
        }, { passive: true });
    }

    function renderBlogList(visibleBlogs) {
        const filtersEl = document.getElementById('blog-filters');
        const blogsEl = document.getElementById('blogs-container');
        if (!blogsEl) return;

        const categories = Array.from(new Set(visibleBlogs.map(b => String(b.category || '').trim()).filter(Boolean)));
        if (activeBlogCategory !== 'All' && !categories.includes(activeBlogCategory)) {
            activeBlogCategory = 'All';
        }

        if (filtersEl) {
            if (categories.length > 1) {
                const allCats = ['All', ...categories];
                filtersEl.hidden = false;
                filtersEl.innerHTML = allCats.map(cat => `
                    <button type="button" class="filter-btn${cat === activeBlogCategory ? ' active' : ''}" data-blog-cat="${Safe.escapeAttr(cat)}">${Safe.escapeHtml(cat)}</button>
                `).join('');
                filtersEl.querySelectorAll('[data-blog-cat]').forEach(btn => {
                    btn.addEventListener('click', () => {
                        activeBlogCategory = btn.dataset.blogCat;
                        renderBlogList(visibleBlogs);
                    });
                });
            } else {
                filtersEl.hidden = true;
                filtersEl.innerHTML = '';
            }
        }

        const filtered = activeBlogCategory === 'All'
            ? visibleBlogs
            : visibleBlogs.filter(b => String(b.category || '').trim() === activeBlogCategory);

        blogsEl.innerHTML = filtered.length ? filtered.map((b, i) => {
            const num = String(i + 1).padStart(2, '0');
            const postUrl = `blog.html?id=${encodeURIComponent(b.id || '')}`;
            const cover = Safe.safeUrl(b.coverImage, { allowHash: false, allowMailTel: false, allowDataImage: true });
            return `
            <article class="card post-item">
                <div class="post-num" aria-hidden="true">${num}</div>
                <div class="post-body">
                    <div class="post-meta-row">
                        <span class="tag-pill">${Safe.escapeHtml(b.category || 'Article')}</span>
                        ${b.readTime ? `<span class="meta-text">${Safe.escapeHtml(b.readTime)}</span>` : ''}
                        ${b.date ? `<span class="meta-dot">•</span><span class="meta-text">${Safe.escapeHtml(b.date)}</span>` : ''}
                    </div>
                    <a class="title-link" href="${Safe.escapeAttr(postUrl)}"><h3>${Safe.escapeHtml(b.title)}</h3></a>
                    ${cover ? `<img class="post-cover-thumb" src="${Safe.escapeAttr(cover)}" alt="${Safe.escapeAttr(b.title)}" loading="lazy">` : ''}
                    <p>${Safe.escapeHtml(b.excerpt)}</p>
                    <a href="${Safe.escapeAttr(postUrl)}" class="read-more">Read Article <i class="fas fa-arrow-right" aria-hidden="true"></i></a>
                </div>
            </article>`;
        }).join('') : '<div class="empty-state">No published articles match this category yet.</div>';
        attachImageFallbacks(blogsEl, PLACEHOLDERS.project);
    }

    function renderPortfolio(data) {
        const p = data.profile;
        const visibleFiles = data.files.filter(f => f && f.visible !== false);
        const visibleSkills = data.skills.filter(c => c && c.visible !== false);
        const visibleServices = data.services.filter(s => s && s.visible !== false);
        const visibleProjects = data.projects.filter(pr => pr && pr.visible !== false);
        const visibleGallery = data.gallery.filter(g => g && g.visible !== false);
        const visibleBlogs = data.blogs.filter(b => b && b.published !== false);

        const secState = {
            home: true,
            about: applySectionMeta('about', data.sections.about, true, false),
            skills: applySectionMeta('skills', data.sections.skills, visibleSkills.length > 0, false),
            services: applySectionMeta('services', data.sections.services, visibleServices.length > 0, false),
            projects: applySectionMeta('projects', data.sections.projects, visibleProjects.length > 0, false),
            gallery: applySectionMeta('gallery', data.sections.gallery, visibleGallery.length > 0, false),
            files: applySectionMeta('files', data.sections.files, visibleFiles.length > 0, true),
            blog: applySectionMeta('blog', data.sections.blog, visibleBlogs.length > 0, false),
            contact: applySectionMeta('contact', data.sections.contact, true, false)
        };

        // Nav links (Contact rendered as compact CTA pill like lataprasai.com.np)
        const navUl = document.getElementById('nav-links');
        if (navUl && data.navigation.length) {
            navUl.innerHTML = data.navigation.map(item => {
                if (!item || item.visible === false || !item.label) return '';
                const href = Safe.safeUrl(item.href, { allowHash: true, allowMailTel: false });
                if (!href) return '';
                if (href.startsWith('#')) {
                    const targetId = href.slice(1);
                    if (Object.prototype.hasOwnProperty.call(secState, targetId) && !secState[targetId]) return '';
                }
                const isExternal = /^https?:\/\//i.test(href);
                const isContact = href === '#contact';
                return `<li><a href="${Safe.escapeAttr(href)}"${isContact ? ' class="btn-nav"' : ''}${isExternal ? ' target="_blank" rel="noopener noreferrer"' : ''}>${Safe.escapeHtml(item.label)}</a></li>`;
            }).join('');
        }

        // Hero
        const heroPill = document.getElementById('hero-pill');
        const heroBadge = document.getElementById('hero-badge');
        if (heroPill && heroBadge) {
            const badgeText = p.badge || p.title || '';
            heroBadge.textContent = badgeText;
            heroPill.hidden = !badgeText;
        }
        renderHeroName(document.getElementById('hero-name'), p.name, p.nameHighlight, p.nameFlag);
        setImageWithFallback(document.getElementById('hero-photo'), p.photo, PLACEHOLDERS.profile, p.name || 'Profile photo');
        const locEl = document.getElementById('profile-location');
        if (locEl) locEl.textContent = p.location || '';
        const bioShortEl = document.getElementById('profile-bio-short');
        if (bioShortEl) bioShortEl.textContent = p.bioShort || '';

        // Hero inline rounded-square social icon boxes (lataprasai.com.np style)
        const heroSocials = document.getElementById('hero-socials');
        if (heroSocials) {
            const showSocials = !data.settings || data.settings.showFloatingSocials !== false;
            const items = showSocials ? p.socials.filter(s => s && s.visible !== false && s.url) : [];
            heroSocials.hidden = items.length === 0;
            heroSocials.innerHTML = items.map(s => {
                const url = Safe.safeUrl(s.url, { allowHash: false, allowMailTel: true });
                if (!url) return '';
                const icon = Safe.safeIconClass(s.icon, 'fas fa-link');
                return `<a href="${Safe.escapeAttr(url)}" target="_blank" rel="noopener noreferrer" aria-label="${Safe.escapeAttr(s.name || 'Social link')}" title="${Safe.escapeAttr(s.name || '')}"><i class="${icon}" aria-hidden="true"></i></a>`;
            }).join('');
        }

        const primaryBtn = document.getElementById('hero-primary-btn');
        if (primaryBtn) {
            primaryBtn.textContent = p.primaryCtaLabel || 'Featured Projects';
            const primaryHref = Safe.safeUrl(p.primaryCtaHref || '#projects', { allowHash: true, allowMailTel: true });
            primaryBtn.setAttribute('href', primaryHref || '#projects');
        }
        const emailBtn = document.getElementById('hero-email-btn');
        if (emailBtn) {
            emailBtn.textContent = p.secondaryCtaLabel || 'Email Me';
            const mailHref = p.email ? Safe.safeUrl(`mailto:${p.email}`, { allowMailTel: true }) : '';
            if (mailHref) {
                emailBtn.setAttribute('href', mailHref);
                emailBtn.hidden = false;
            } else {
                emailBtn.hidden = true;
            }
        }
        const resumeBtn = document.getElementById('hero-resume-btn');
        if (resumeBtn) {
            const resumeUrl = Safe.safeUrl(p.resumeUrl, { allowHash: false, allowMailTel: false });
            if (resumeUrl) {
                resumeBtn.setAttribute('href', resumeUrl);
                resumeBtn.innerHTML = `<i class="fas fa-download" aria-hidden="true"></i> <span>${Safe.escapeHtml(p.resumeLabel || 'Download CV')}</span>`;
                resumeBtn.hidden = false;
            } else {
                resumeBtn.hidden = true;
            }
        }

        // About bio box + Stats + Profile Summary card
        const aboutHeading = document.getElementById('about-heading');
        if (aboutHeading) aboutHeading.textContent = p.brand ? `${p.name || 'Owner'} — ${p.brand}` : (p.name || 'Profile Overview');
        const p1 = document.getElementById('about-p1');
        const p2 = document.getElementById('about-p2');
        if (p1) p1.textContent = p.bioParagraph1 || '';
        if (p2) p2.textContent = p.bioParagraph2 || '';
        const statsEl = document.getElementById('about-stats');
        if (statsEl) {
            statsEl.hidden = p.stats.length === 0;
            statsEl.innerHTML = p.stats.map(st => `
                <div class="stat-card">
                    <div class="stat-number">${Safe.escapeHtml(st.value)}</div>
                    <div class="stat-label">${Safe.escapeHtml(st.label)}</div>
                </div>
            `).join('');
        }

        const summaryCard = document.getElementById('summary-card');
        const summaryList = document.getElementById('profile-summary-list');
        const aboutGrid = document.querySelector('.about-grid');
        if (summaryCard && summaryList) {
            const validSummary = (p.summary || []).filter(item => item && (item.label || item.value));
            summaryCard.hidden = validSummary.length === 0;
            if (aboutGrid) aboutGrid.classList.toggle('no-summary', validSummary.length === 0);
            summaryList.innerHTML = validSummary.map(item => `
                <li>
                    <i class="${Safe.safeIconClass(item.icon, 'fas fa-circle-info')}" aria-hidden="true"></i>
                    <span>${item.label ? `<strong>${Safe.escapeHtml(item.label)}:</strong> ` : ''}${Safe.escapeHtml(item.value || '')}</span>
                </li>
            `).join('');
        }

        const termWrap = document.getElementById('terminal-wrap');
        const showTerm = !data.settings || data.settings.showTerminal !== false;
        if (termWrap) termWrap.hidden = !showTerm;

        // Skills (Boxed cards with rounded icon-box headers)
        const skillsEl = document.getElementById('skills-container');
        if (skillsEl) {
            skillsEl.innerHTML = visibleSkills.length ? visibleSkills.map(cat => `
                <div class="card">
                    <div class="skill-card-head">
                        <div class="icon-box"><i class="${Safe.safeIconClass(cat.icon, 'fas fa-layer-group')}" aria-hidden="true"></i></div>
                        <h3>${Safe.escapeHtml(cat.category)}</h3>
                    </div>
                    ${(Array.isArray(cat.items) ? cat.items : []).map(it => {
                const pct = Safe.safePercent(it.percent);
                return `
                        <div class="skill-item">
                            <div class="skill-info"><span>${Safe.escapeHtml(it.name)}</span><span>${pct}</span></div>
                            <div class="skill-bar" role="progressbar" aria-label="${Safe.escapeAttr(it.name)}" aria-valuenow="${parseInt(pct, 10)}" aria-valuemin="0" aria-valuemax="100">
                                <div class="skill-progress" style="width:${pct};"></div>
                            </div>
                        </div>`;
            }).join('')}
                </div>
            `).join('') : '<div class="empty-state">No skills added yet.</div>';
        }

        // Services (Boxed cards with rounded icon-box)
        const servicesEl = document.getElementById('services-container');
        if (servicesEl) {
            servicesEl.innerHTML = visibleServices.length ? visibleServices.map(srv => `
                <div class="card">
                    <div class="icon-box"><i class="${Safe.safeIconClass(srv.icon, 'fas fa-star')}" aria-hidden="true"></i></div>
                    <h3>${Safe.escapeHtml(srv.title)}</h3>
                    <p>${Safe.escapeHtml(srv.description)}</p>
                </div>
            `).join('') : '<div class="empty-state">No services added yet.</div>';
        }

        // Projects (Padded cards with inset rounded thumbnail boxes)
        const projectsEl = document.getElementById('projects-container');
        if (projectsEl) {
            projectsEl.innerHTML = visibleProjects.length ? visibleProjects.map(proj => {
                const liveUrl = proj.link && proj.link !== '#' ? Safe.safeUrl(proj.link, { allowHash: false, allowMailTel: false }) : '';
                const repoUrl = proj.repo && proj.repo !== '#' ? Safe.safeUrl(proj.repo, { allowHash: false, allowMailTel: false }) : '';
                const imgSrc = Safe.safeUrl(proj.image, { allowHash: false, allowMailTel: false, allowDataImage: true }) || PLACEHOLDERS.project;
                const tags = Array.isArray(proj.tags) ? proj.tags.filter(Boolean) : [];
                const imgBox = `<div class="card-thumb-box"><img src="${Safe.escapeAttr(imgSrc)}" alt="${Safe.escapeAttr(proj.title)}" loading="lazy"></div>`;
                return `
                <article class="card">
                    ${liveUrl ? `<a href="${Safe.escapeAttr(liveUrl)}" target="_blank" rel="noopener noreferrer">${imgBox}</a>` : imgBox}
                    ${liveUrl ? `<a class="title-link" href="${Safe.escapeAttr(liveUrl)}" target="_blank" rel="noopener noreferrer"><h3>${Safe.escapeHtml(proj.title)}</h3></a>` : `<h3>${Safe.escapeHtml(proj.title)}</h3>`}
                    <p>${Safe.escapeHtml(proj.description)}</p>
                    ${tags.length ? `<div class="tag-row">${tags.map(t => `<span class="tag-pill">${Safe.escapeHtml(t)}</span>`).join('')}</div>` : ''}
                    ${(liveUrl || repoUrl) ? `
                    <div class="card-links">
                        ${liveUrl ? `<a class="read-more" href="${Safe.escapeAttr(liveUrl)}" target="_blank" rel="noopener noreferrer"><i class="fas fa-arrow-up-right-from-square" aria-hidden="true"></i> Live Demo</a>` : ''}
                        ${repoUrl ? `<a class="read-more" href="${Safe.escapeAttr(repoUrl)}" target="_blank" rel="noopener noreferrer"><i class="fab fa-github" aria-hidden="true"></i> Source Code</a>` : ''}
                    </div>` : ''}
                </article>`;
            }).join('') : '<div class="empty-state">No projects added yet.</div>';
            attachImageFallbacks(projectsEl, PLACEHOLDERS.project);
        }

        // Gallery (Padded cards with inset rounded clickable photos)
        const galleryEl = document.getElementById('gallery-container');
        lightboxItems = visibleGallery;
        if (galleryEl) {
            galleryEl.innerHTML = visibleGallery.length ? visibleGallery.map((g, idx) => {
                const imgSrc = Safe.safeUrl(g.image, { allowHash: false, allowMailTel: false, allowDataImage: true }) || PLACEHOLDERS.project;
                return `
                <article class="card gallery-card">
                    <button type="button" class="gallery-card-btn" data-lightbox-index="${idx}" aria-label="View ${Safe.escapeAttr(g.title || 'photo')} fullscreen">
                        <div class="card-thumb-box"><img src="${Safe.escapeAttr(imgSrc)}" alt="${Safe.escapeAttr(g.title || '')}" loading="lazy"></div>
                        ${g.category ? `<span class="tag-pill">${Safe.escapeHtml(g.category)}</span>` : ''}
                        <h3>${Safe.escapeHtml(g.title)}</h3>
                        <p>${Safe.escapeHtml(g.caption)}</p>
                    </button>
                </article>`;
            }).join('') : '<div class="empty-state">No gallery photos added yet.</div>';
            attachImageFallbacks(galleryEl, PLACEHOLDERS.project);
            galleryEl.querySelectorAll('[data-lightbox-index]').forEach(btn => {
                btn.addEventListener('click', () => openLightbox(Number(btn.dataset.lightboxIndex)));
            });
            bindLightboxOnce();
        }

        // Files & Downloads
        const filesEl = document.getElementById('files-container');
        if (filesEl) {
            filesEl.innerHTML = visibleFiles.map(f => {
                const url = Safe.safeUrl(f.url, { allowHash: false, allowMailTel: false });
                if (!url) return '';
                const sizeText = formatBytes(f.size);
                const metaParts = [f.category, sizeText].filter(Boolean).join(' • ');
                return `
                <article class="card file-card">
                    <div class="file-header">
                        <div class="icon-box"><i class="${renderFileIcon(f.type || f.url)}" aria-hidden="true"></i></div>
                        <div>
                            <h3>${Safe.escapeHtml(f.title || 'Document')}</h3>
                            ${metaParts ? `<div class="file-meta">${Safe.escapeHtml(metaParts)}</div>` : ''}
                        </div>
                    </div>
                    ${f.description ? `<p>${Safe.escapeHtml(f.description)}</p>` : ''}
                    <a class="btn btn-outline" href="${Safe.escapeAttr(url)}" target="_blank" rel="noopener noreferrer" download>
                        <i class="fas fa-download" aria-hidden="true"></i> ${Safe.escapeHtml(f.buttonLabel || 'Download')}
                    </a>
                </article>`;
            }).join('');
        }

        // Blogs with filter bar & numbered boxes
        renderBlogList(visibleBlogs);

        // Contact section
        const c = data.contact;
        const setElText = (id, val) => { const el = document.getElementById(id); if (el && val) el.textContent = val; };
        setElText('contact-email-label', c.emailLabel || 'Direct Email');
        setElText('contact-phone-label', c.phoneLabel || 'Phone / WhatsApp');
        setElText('contact-location-label', c.locationLabel || 'Location');
        setElText('contact-availability-label', c.availabilityLabel || 'Availability');

        const emailEl = document.getElementById('contact-email');
        if (emailEl) {
            emailEl.textContent = p.email || '';
            emailEl.setAttribute('href', Safe.safeUrl(p.email ? `mailto:${p.email}` : '', { allowMailTel: true }) || '#');
        }
        const phoneEl = document.getElementById('contact-phone');
        if (phoneEl) {
            phoneEl.textContent = p.phone || '';
            const cleanTel = String(p.phone || '').replace(/[^+\d]/g, '');
            phoneEl.setAttribute('href', cleanTel ? `tel:${cleanTel}` : '#');
        }
        const locInfo = document.getElementById('contact-location');
        if (locInfo) locInfo.textContent = p.location || '';
        const availRow = document.getElementById('contact-availability-row');
        const availEl = document.getElementById('contact-availability');
        if (availRow && availEl) {
            availEl.textContent = p.availability || '';
            availRow.hidden = !p.availability;
        }

        const nameInput = document.getElementById('contact-name-input');
        const emailInput = document.getElementById('contact-email-input');
        const subjectInput = document.getElementById('contact-subject-input');
        const msgInput = document.getElementById('contact-message-input');
        const submitBtn = document.getElementById('contact-submit-btn');
        const successText = document.getElementById('form-success-text');
        if (nameInput && c.namePlaceholder) nameInput.placeholder = c.namePlaceholder;
        if (emailInput && c.emailPlaceholder) emailInput.placeholder = c.emailPlaceholder;
        if (subjectInput && c.subjectPlaceholder) subjectInput.placeholder = c.subjectPlaceholder;
        if (msgInput && c.messagePlaceholder) msgInput.placeholder = c.messagePlaceholder;
        if (submitBtn && c.submitButtonText) {
            submitBtn.innerHTML = `${Safe.escapeHtml(c.submitButtonText)} <i class="fas fa-paper-plane" aria-hidden="true"></i>`;
        }
        if (successText && c.successMessage) successText.textContent = c.successMessage;

        // Scroll-spy
        if (cleanupScrollSpy) cleanupScrollSpy();
        const sections = Array.from(document.querySelectorAll('main section')).filter(s => !s.hidden);
        const navAnchors = Array.from(document.querySelectorAll('.nav-links a'));
        const onScroll = () => {
            let current = sections.length ? sections[0].id : 'home';
            const scrollPos = window.scrollY + 180;
            sections.forEach(sec => {
                if (scrollPos >= sec.offsetTop) current = sec.id;
            });
            navAnchors.forEach(a => {
                const href = a.getAttribute('href') || '';
                a.classList.toggle('active', href === `#${current}`);
            });
        };
        window.addEventListener('scroll', onScroll, { passive: true });
        onScroll();
        cleanupScrollSpy = () => window.removeEventListener('scroll', onScroll);

        // Terminal
        if (cleanupTerminal) cleanupTerminal();
        const termTitle = document.getElementById('term-title');
        const termPrompt = document.getElementById('term-prompt');
        const termInput = document.getElementById('term-input');
        const termHistory = document.getElementById('term-history');
        const termCfg = data.terminal || {};
        if (termTitle) termTitle.textContent = termCfg.title || 'lokesh@techastra:~';
        if (termPrompt) termPrompt.textContent = termCfg.prompt || '$';
        if (termInput) termInput.placeholder = termCfg.placeholder || 'enter command...';
        if (termHistory && !termHistory.dataset.initialized) {
            termHistory.textContent = termCfg.welcome || 'Type help to view available CLI commands.';
            termHistory.dataset.initialized = '1';
        }
        const customCommands = {};
        if (Array.isArray(termCfg.commands)) {
            termCfg.commands.forEach(cmd => {
                if (cmd && cmd.name) customCommands[String(cmd.name).trim().toLowerCase()] = String(cmd.output || '');
            });
        }
        const builtins = {
            about: () => `${p.name || 'Owner'} — ${p.title || ''} (${p.location || ''})`,
            skills: () => visibleSkills.map(c => c.category).join(', ') || 'None listed',
            services: () => visibleServices.map(s => s.title).join(', ') || 'None listed',
            projects: () => visibleProjects.map(pr => pr.title).join(', ') || 'None listed',
            blog: () => visibleBlogs.map(b => b.title).join(' | ') || 'None published',
            files: () => visibleFiles.map(f => f.title).join(', ') || 'No downloadable files',
            socials: () => p.socials.filter(s => s.visible !== false && s.url).map(s => `${s.name}: ${s.url}`).join('\n') || 'None listed',
            contact: () => `Email: ${p.email || ''} | Phone: ${p.phone || ''} | Location: ${p.location || ''}`,
            date: () => new Date().toLocaleString(),
            ...Object.fromEntries(Object.entries(customCommands).map(([k, v]) => [k, () => v]))
        };
        const cmdHistory = [];
        let histIdx = -1;
        if (termInput && termHistory) {
            const onTermKey = (e) => {
                if (e.key === 'ArrowUp') {
                    if (cmdHistory.length) {
                        histIdx = Math.max(0, histIdx === -1 ? cmdHistory.length - 1 : histIdx - 1);
                        termInput.value = cmdHistory[histIdx];
                        e.preventDefault();
                    }
                    return;
                }
                if (e.key === 'ArrowDown') {
                    if (cmdHistory.length && histIdx !== -1) {
                        histIdx += 1;
                        if (histIdx >= cmdHistory.length) {
                            histIdx = -1;
                            termInput.value = '';
                        } else {
                            termInput.value = cmdHistory[histIdx];
                        }
                        e.preventDefault();
                    }
                    return;
                }
                if (e.key === 'Enter') {
                    const raw = termInput.value.trim();
                    const lower = raw.toLowerCase();
                    termInput.value = '';
                    histIdx = -1;
                    if (!raw) return;
                    cmdHistory.push(raw);
                    if (lower === 'clear') {
                        termHistory.textContent = termCfg.welcome || 'Type help to view available CLI commands.';
                        return;
                    }
                    let out = '';
                    if (lower === 'help') {
                        const allCmds = ['help', ...Object.keys(builtins), 'clear'];
                        out = `Available commands: ${Array.from(new Set(allCmds)).join(', ')}`;
                    } else if (Object.prototype.hasOwnProperty.call(builtins, lower)) {
                        out = builtins[lower]();
                    } else if (lower.startsWith('echo ')) {
                        out = raw.slice(5);
                    } else {
                        out = `Command not found: "${raw}". Type "help".`;
                    }
                    termHistory.textContent += `\n\n${termCfg.prompt || '$'} ${raw}\n${out}`;
                    termHistory.scrollTop = termHistory.scrollHeight;
                }
            };
            termInput.addEventListener('keydown', onTermKey);
            cleanupTerminal = () => termInput.removeEventListener('keydown', onTermKey);
        }

        // Contact form
        if (cleanupContact) cleanupContact();
        const form = document.getElementById('contact-form');
        const successBox = document.getElementById('form-status-success');
        const errorBox = document.getElementById('form-status-error');
        const errorText = document.getElementById('form-error-text');
        const resetBtn = document.getElementById('form-reset-btn');
        if (form) {
            const onSubmit = async (e) => {
                e.preventDefault();
                if (errorBox) errorBox.hidden = true;
                if (successBox) successBox.hidden = true;

                const fd = new FormData(form);
                if (String(fd.get('website') || '').trim() !== '') {
                    form.reset();
                    if (successBox) successBox.hidden = false;
                    return;
                }

                const payload = {
                    name: String(fd.get('name') || '').trim(),
                    email: String(fd.get('email') || '').trim(),
                    subject: String(fd.get('subject') || '').trim(),
                    message: String(fd.get('message') || '').trim()
                };

                if (!payload.name || !payload.email || !payload.message) {
                    if (errorText) errorText.textContent = 'Please fill in your name, email, and message.';
                    if (errorBox) errorBox.hidden = false;
                    return;
                }
                if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email)) {
                    if (errorText) errorText.textContent = 'Please enter a valid email address.';
                    if (errorBox) errorBox.hidden = false;
                    return;
                }

                const origHtml = submitBtn ? submitBtn.innerHTML : 'Send Message';
                if (submitBtn) {
                    submitBtn.disabled = true;
                    submitBtn.textContent = 'Sending...';
                }

                try {
                    let sent = false;
                    const apiBase = getApiBase(data);
                    if (isBackendActive(data) && c.useBackendInbox !== false) {
                        const res = await fetch(`${apiBase}/api/contact`, {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify(payload)
                        });
                        const result = await res.json().catch(() => ({}));
                        if (!res.ok) throw new Error(result.error || 'Submission failed');
                        sent = true;
                    } else if (c.formspreeId && /^[a-zA-Z0-9]+$/.test(c.formspreeId)) {
                        const res = await fetch(`https://formspree.io/f/${encodeURIComponent(c.formspreeId)}`, {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
                            body: JSON.stringify(payload)
                        });
                        if (!res.ok) throw new Error('Form service rejected request');
                        sent = true;
                    }

                    if (!sent) {
                        throw new Error('No contact endpoint configured. Please email directly.');
                    }

                    form.reset();
                    if (successBox) successBox.hidden = false;
                } catch (err) {
                    if (errorText) {
                        errorText.textContent = err.message || c.errorMessage || 'Could not send message. Please email directly.';
                    }
                    if (errorBox) errorBox.hidden = false;
                } finally {
                    if (submitBtn) {
                        submitBtn.disabled = false;
                        submitBtn.innerHTML = origHtml;
                    }
                }
            };
            const onReset = () => {
                if (successBox) successBox.hidden = true;
                if (errorBox) errorBox.hidden = true;
                if (nameInput) nameInput.focus();
            };
            form.addEventListener('submit', onSubmit);
            if (resetBtn) resetBtn.addEventListener('click', onReset);
            cleanupContact = () => {
                form.removeEventListener('submit', onSubmit);
                if (resetBtn) resetBtn.removeEventListener('click', onReset);
            };
        }
    }

    function renderBlogArticle(data) {
        const p = data.profile;
        const articleCard = document.getElementById('article-card');
        const notFound = document.getElementById('article-not-found');
        const params = new URLSearchParams(window.location.search);
        const requestedId = params.get('id');
        const publishedBlogs = data.blogs.filter(b => b && b.published !== false);

        const idx = requestedId
            ? publishedBlogs.findIndex(b => b.id === requestedId)
            : (publishedBlogs.length ? 0 : -1);

        if (idx === -1) {
            if (articleCard) articleCard.hidden = true;
            if (notFound) notFound.hidden = false;
            document.title = `Article Not Found | ${p.brand || 'TechAstra'}`;
            return;
        }

        if (articleCard) articleCard.hidden = false;
        if (notFound) notFound.hidden = true;
        const post = publishedBlogs[idx];

        document.title = `${post.title} | ${p.name || 'TechAstra'}`;
        setMetaContent('#page-desc', post.excerpt || '');
        const siteBase = Safe.safeUrl((data.meta && data.meta.siteUrl) || 'https://lokeshprasai.com.np', { allowHash: false, allowMailTel: false }).replace(/\/+$/, '');
        const canonEl = document.getElementById('page-canonical');
        if (canonEl && siteBase) {
            canonEl.setAttribute('href', `${siteBase}/blog.html?id=${encodeURIComponent(post.id)}`);
        }

        document.getElementById('blog-category').textContent = post.category || 'Article';
        document.getElementById('blog-readtime').textContent = post.readTime || '3 min read';
        document.getElementById('blog-date').textContent = post.date || '';
        document.getElementById('blog-title').textContent = post.title || '';
        document.getElementById('blog-excerpt').textContent = post.excerpt || '';

        const coverWrap = document.getElementById('blog-cover-wrap');
        const coverImg = document.getElementById('blog-cover');
        const coverUrl = Safe.safeUrl(post.coverImage, { allowHash: false, allowMailTel: false, allowDataImage: true });
        if (coverWrap && coverImg && coverUrl) {
            setImageWithFallback(coverImg, coverUrl, PLACEHOLDERS.project, post.title || 'Article cover');
            coverWrap.hidden = false;
        } else if (coverWrap) {
            coverWrap.hidden = true;
        }

        const contentEl = document.getElementById('blog-content');
        contentEl.innerHTML = Safe.sanitizeHtml(post.content || '');
        attachImageFallbacks(contentEl, PLACEHOLDERS.project);

        const copyBtn = document.getElementById('copy-article-link');
        if (copyBtn && !copyBtn.dataset.bound) {
            copyBtn.dataset.bound = '1';
            copyBtn.addEventListener('click', async () => {
                try {
                    await navigator.clipboard.writeText(window.location.href);
                    copyBtn.innerHTML = '<i class="fas fa-check" aria-hidden="true"></i> Link Copied';
                    setTimeout(() => {
                        copyBtn.innerHTML = '<i class="fas fa-link" aria-hidden="true"></i> Copy Link';
                    }, 1800);
                } catch (_err) {
                    copyBtn.textContent = 'Copy from address bar';
                }
            });
        }

        const pager = document.getElementById('article-pager');
        if (pager) {
            const prev = idx > 0 ? publishedBlogs[idx - 1] : null;
            const next = idx < publishedBlogs.length - 1 ? publishedBlogs[idx + 1] : null;
            pager.innerHTML = [
                prev ? `<a class="pager-link prev" href="blog.html?id=${encodeURIComponent(prev.id)}"><span>← Previous</span><strong>${Safe.escapeHtml(prev.title)}</strong></a>` : '<span></span>',
                next ? `<a class="pager-link next" href="blog.html?id=${encodeURIComponent(next.id)}"><span>Next →</span><strong>${Safe.escapeHtml(next.title)}</strong></a>` : ''
            ].join('');
        }
    }

    document.addEventListener('DOMContentLoaded', async () => {
        let initialTheme = 'light';
        try {
            const saved = localStorage.getItem('site_theme');
            if (saved === 'light' || saved === 'dark') initialTheme = saved;
        } catch (_err) { /* ignore */ }
        applyTheme(initialTheme, false);

        const themeBtn = document.getElementById('theme-toggle');
        if (themeBtn) {
            themeBtn.addEventListener('click', () => {
                const next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
                applyTheme(next, true);
            });
        }

        const menuBtn = document.getElementById('mobile-menu-btn');
        const navLinks = document.getElementById('nav-links');
        if (menuBtn && navLinks) {
            const closeMenu = () => {
                navLinks.classList.remove('open');
                menuBtn.setAttribute('aria-expanded', 'false');
                menuBtn.innerHTML = '<i class="fas fa-bars" aria-hidden="true"></i>';
            };
            menuBtn.addEventListener('click', () => {
                const isOpen = navLinks.classList.toggle('open');
                menuBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
                menuBtn.innerHTML = isOpen ? '<i class="fas fa-times" aria-hidden="true"></i>' : '<i class="fas fa-bars" aria-hidden="true"></i>';
            });
            navLinks.addEventListener('click', (e) => {
                if (e.target.tagName === 'A') closeMenu();
            });
            document.addEventListener('keydown', (e) => {
                if (e.key === 'Escape') closeMenu();
            });
        }

        if (!Safe) return;
        const { data, isPreview } = await loadSiteData();
        if (!data) return;

        const renderAll = (d) => {
            renderShared(d);
            if (document.getElementById('hero-photo')) renderPortfolio(d);
            if (document.getElementById('blog-content')) renderBlogArticle(d);
        };

        renderAll(data);

        if (isPreview && typeof BroadcastChannel !== 'undefined') {
            try {
                const ch = new BroadcastChannel(PREVIEW_CHANNEL);
                ch.addEventListener('message', (evt) => {
                    if (evt.data && evt.data.type === 'DRAFT_UPDATE' && evt.data.payload) {
                        renderAll(normalizeData(evt.data.payload));
                    }
                });
            } catch (_err) { /* ignore */ }
        }
    });
})();
