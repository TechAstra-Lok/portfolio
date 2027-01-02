(function (global) {
    'use strict';

    const SAFE_HTML_TAGS = new Set([
        'p', 'h2', 'h3', 'h4', 'ul', 'ol', 'li',
        'strong', 'b', 'em', 'i', 'u', 's', 'mark', 'small',
        'code', 'pre', 'blockquote', 'hr', 'br',
        'a', 'img', 'figure', 'figcaption',
        'table', 'thead', 'tbody', 'tr', 'th', 'td', 'span'
    ]);

    const BLOCKED_TAGS = new Set([
        'script', 'style', 'iframe', 'frame', 'frameset', 'object',
        'embed', 'applet', 'svg', 'math', 'form', 'input', 'button',
        'select', 'textarea', 'link', 'meta', 'base', 'template', 'noscript'
    ]);

    const SAFE_ATTRS_BY_TAG = {
        a: new Set(['href', 'title', 'target', 'rel']),
        img: new Set(['src', 'alt', 'title', 'loading', 'width', 'height']),
        th: new Set(['colspan', 'rowspan', 'scope']),
        td: new Set(['colspan', 'rowspan']),
        code: new Set(['class']),
        pre: new Set(['class'])
    };

    function escapeHtml(value) {
        return String(value ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function escapeAttr(value) {
        return escapeHtml(value).replace(/`/g, '&#96;');
    }

    function safeUrl(raw, options) {
        const opts = options || {};
        const allowHash = opts.allowHash !== false;
        const allowMailTel = opts.allowMailTel !== false;
        const allowDataImage = opts.allowDataImage === true;

        if (raw === null || raw === undefined) return '';
        const value = String(raw).trim();
        if (!value) return '';

        // Strip ASCII control characters and leading whitespace tricks
        const cleaned = value.replace(/[\u0000-\u001F\u007F]/g, '').trim();
        if (!cleaned) return '';

        if (cleaned.startsWith('#')) {
            return allowHash ? cleaned : '';
        }

        if (cleaned.startsWith('//') || cleaned.includes('\\')) {
            return '';
        }

        // Allow safe local relative paths (reject protocol-relative // and backslash bypasses)
        if (cleaned.startsWith('./') || cleaned.startsWith('../') || cleaned.startsWith('/')) {
            return cleaned;
        }

        // Allow simple relative filenames like "blog.html?id=..." or "assets/img.png"
        if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(cleaned)) {
            return cleaned;
        }

        if (allowDataImage && /^data:image\/(png|jpeg|jpg|gif|webp);base64,[a-zA-Z0-9+/=\s]+$/i.test(cleaned)) {
            return cleaned;
        }

        try {
            const parsed = new URL(cleaned, 'https://example.invalid');
            const protocol = parsed.protocol.toLowerCase();
            if (protocol === 'http:' || protocol === 'https:') {
                return cleaned;
            }
            if (allowMailTel && (protocol === 'mailto:' || protocol === 'tel:')) {
                return cleaned;
            }
        } catch (_err) {
            return '';
        }

        return '';
    }

    function safeIconClass(raw, fallback) {
        const fb = fallback || 'fas fa-star';
        if (typeof raw !== 'string') return fb;
        const tokens = raw.trim().split(/\s+/).filter(Boolean);
        if (!tokens.length) return fb;
        const valid = tokens.every(t => /^(fa[sbrld]?|fa-[a-z0-9-]+)$/i.test(t));
        return valid ? tokens.join(' ') : fb;
    }

    function safePercent(raw) {
        const match = String(raw ?? '').match(/-?\d+(?:\.\d+)?/);
        if (!match) return '0%';
        const num = Math.max(0, Math.min(100, Math.round(Number(match[0]))));
        return num + '%';
    }

    function safeColor(raw, fallback) {
        const value = String(raw ?? '').trim();
        if (/^#[0-9a-fA-F]{3}$/.test(value) || /^#[0-9a-fA-F]{6}$/.test(value)) {
            return value;
        }
        return fallback || '#3b82f6';
    }

    function safeSlug(raw, fallback) {
        const slug = String(raw ?? '')
            .toLowerCase()
            .trim()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '');
        return slug || (fallback || 'item-' + Date.now());
    }

    function sanitizeCodeClass(raw) {
        return String(raw ?? '')
            .split(/\s+/)
            .filter(t => /^language-[a-z0-9_-]{1,24}$/i.test(t))
            .join(' ');
    }

    function sanitizeNode(node, outDoc) {
        if (node.nodeType === Node.TEXT_NODE) {
            return outDoc.createTextNode(node.nodeValue || '');
        }
        if (node.nodeType !== Node.ELEMENT_NODE) {
            return null;
        }

        const tag = node.tagName.toLowerCase();
        if (BLOCKED_TAGS.has(tag)) {
            return null;
        }

        if (!SAFE_HTML_TAGS.has(tag)) {
            // Unwrap disallowed benign container tags while keeping sanitized children
            const frag = outDoc.createDocumentFragment();
            Array.from(node.childNodes).forEach(child => {
                const cleanChild = sanitizeNode(child, outDoc);
                if (cleanChild) frag.appendChild(cleanChild);
            });
            return frag;
        }

        const cleanEl = outDoc.createElement(tag);
        const allowedAttrs = SAFE_ATTRS_BY_TAG[tag];

        if (allowedAttrs) {
            Array.from(node.attributes).forEach(attr => {
                const name = attr.name.toLowerCase();
                if (!allowedAttrs.has(name) || name.startsWith('on')) return;

                if (tag === 'a' && name === 'href') {
                    const url = safeUrl(attr.value, { allowHash: true, allowMailTel: true, allowDataImage: false });
                    if (url) cleanEl.setAttribute('href', url);
                    return;
                }

                if (tag === 'img' && name === 'src') {
                    const url = safeUrl(attr.value, { allowHash: false, allowMailTel: false, allowDataImage: true });
                    if (url) cleanEl.setAttribute('src', url);
                    return;
                }

                if (tag === 'img' && name === 'loading') {
                    if (attr.value === 'lazy' || attr.value === 'eager') {
                        cleanEl.setAttribute('loading', attr.value);
                    }
                    return;
                }

                if ((tag === 'img' && (name === 'width' || name === 'height')) ||
                    ((tag === 'th' || tag === 'td') && (name === 'colspan' || name === 'rowspan'))) {
                    const num = parseInt(attr.value, 10);
                    if (Number.isFinite(num) && num > 0 && num <= 4000) {
                        cleanEl.setAttribute(name, String(num));
                    }
                    return;
                }

                if ((tag === 'code' || tag === 'pre') && name === 'class') {
                    const cls = sanitizeCodeClass(attr.value);
                    if (cls) cleanEl.setAttribute('class', cls);
                    return;
                }

                if (tag === 'a' && name === 'target') {
                    if (attr.value === '_blank') {
                        cleanEl.setAttribute('target', '_blank');
                        cleanEl.setAttribute('rel', 'noopener noreferrer');
                    }
                    return;
                }

                cleanEl.setAttribute(name, attr.value);
            });
        }

        if (tag === 'a' && cleanEl.getAttribute('href')) {
            const href = cleanEl.getAttribute('href');
            if (/^https?:\/\//i.test(href) && !cleanEl.getAttribute('target')) {
                cleanEl.setAttribute('rel', 'noopener noreferrer');
            }
            if (cleanEl.getAttribute('target') === '_blank') {
                cleanEl.setAttribute('rel', 'noopener noreferrer');
            }
        }

        if (tag === 'img' && !cleanEl.getAttribute('src')) {
            return null;
        }

        Array.from(node.childNodes).forEach(child => {
            const cleanChild = sanitizeNode(child, outDoc);
            if (cleanChild) cleanEl.appendChild(cleanChild);
        });

        return cleanEl;
    }

    function sanitizeHtml(rawHtml) {
        const input = String(rawHtml ?? '');
        if (!input.trim()) return '';
        if (typeof DOMParser === 'undefined') {
            return escapeHtml(input);
        }
        const parser = new DOMParser();
        const parsed = parser.parseFromString(`<div>${input}</div>`, 'text/html');
        const wrapper = parsed.body.firstElementChild;
        const container = document.createElement('div');
        if (wrapper) {
            Array.from(wrapper.childNodes).forEach(child => {
                const clean = sanitizeNode(child, document);
                if (clean) container.appendChild(clean);
            });
        }
        return container.innerHTML;
    }

    function toPlainText(rawHtml) {
        if (typeof DOMParser === 'undefined') {
            return String(rawHtml ?? '').replace(/<[^>]*>/g, '');
        }
        const parsed = new DOMParser().parseFromString(String(rawHtml ?? ''), 'text/html');
        return (parsed.body.textContent || '').trim();
    }

    global.PortfolioSafe = {
        escapeHtml,
        escapeAttr,
        safeUrl,
        safeIconClass,
        safePercent,
        safeColor,
        safeSlug,
        sanitizeHtml,
        toPlainText
    };
})(window);
