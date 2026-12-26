// ==UserScript==
// @name         Mozhi Private Translator
// @namespace    local.privacy
// @version      2.0
// @description  Traductor privado usando la API de Mozhi (DuckDuckGo por defecto). Sin rastreo, sin cookies, con ofuscación opcional de datos personales.
// @author       you
// @grant        GM_registerMenuCommand
// @grant        GM_xmlhttpRequest
// @grant        GM_setClipboard
// @grant        GM_getValue
// @grant        GM_setValue
// @connect      mozhi.pussthecat.org
// @run-at       document-idle
// @noframes
// ==/UserScript==

(function () {
    'use strict';

    // Evita ejecución en iframes (privacidad + menos superficie)
    if (window.self !== window.top) return;

    // ------------------------------------------------------------------
    // CONFIGURACIÓN (todo local, sin secretos de terceros)
    // ------------------------------------------------------------------
    const DEFAULTS = {
        instance:      'https://mozhi.pussthecat.org',
        engine:        'duckduckgo',
        fallbackEngine:'mymemory',
        fromLang:      'auto',
        toLang:        'es',
        timeout:       15000,
        toastDuration: 6000,
        cacheMax:      50,
        redactPII:     true,   // ofusca emails/IPs/tarjetas/IBAN antes de enviar
        stripTracking: true    // no envía cookies/referer (anonymous)
    };

    function loadSettings() {
        const s = {};
        for (const k in DEFAULTS) s[k] = GM_getValue(k, DEFAULTS[k]);
        return s;
    }
    let settings = loadSettings();

    // ------------------------------------------------------------------
    // OFUSCACIÓN REVERSIBLE DE DATOS PERSONALES
    // Se sustituyen por tokens únicos, se traduce, y se restauran.
    // ------------------------------------------------------------------
    const PII_PATTERNS = [
        // email
        { re: /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, tag: 'EM' },
        // IPv4
        { re: /\b(?:\d{1,3}\.){3}\d{1,3}\b/g, tag: 'IP' },
        // tarjeta de crédito (4 grupos de 4)
        { re: /\b(?:\d[ -]?){13,19}\b/g, tag: 'CC' },
        // IBAN
        { re: /\b[A-Z]{2}\d{2}[A-Z0-9]{10,30}\b/gi, tag: 'IB' },
        // teléfono internacional
        { re: /\+\d[\d\s().-]{6,}\d/g, tag: 'PH' }
    ];

    function redactText(text) {
        if (!settings.redactPII) return { text, map: [] };
        let out = text;
        const map = [];
        let i = 0;
        for (const p of PII_PATTERNS) {
            out = out.replace(p.re, (m) => {
                const token = `\u2063${p.tag}${i++}\u2063`;
                map.push({ token, original: m });
                return token;
            });
        }
        return { text: out, map };
    }

    function restoreText(text, map) {
        if (!map.length) return text;
        let out = text;
        for (const { token, original } of map) {
            out = out.split(token).join(original);
        }
        return out;
    }

    // ------------------------------------------------------------------
    // CACHÉ EN RAM (no persistente)
    // ------------------------------------------------------------------
    const cache = new Map();
    function cacheGet(k) {
        if (!cache.has(k)) return null;
        const v = cache.get(k);
        cache.delete(k); cache.set(k, v);
        return v;
    }
    function cacheSet(k, v) {
        if (cache.has(k)) cache.delete(k);
        cache.set(k, v);
        if (cache.size > settings.cacheMax) cache.delete(cache.keys().next().value);
    }

    // ------------------------------------------------------------------
    // TOAST (sin listeners innecesarios, se elimina al cerrar)
    // ------------------------------------------------------------------
    let toastEl = null, toastTimer = null;

    function ensureToast() {
        if (toastEl && toastEl.isConnected) return toastEl;
        toastEl = document.createElement('div');
        toastEl.id = 'mozhi-toast';
        Object.assign(toastEl.style, {
            position: 'fixed', bottom: '20px', right: '20px',
            color: '#e0e0e0', padding: '15px', borderRadius: '8px',
            boxShadow: '0 4px 12px rgba(0,0,0,0.5)',
            zIndex: '2147483647', fontFamily: 'Arial, sans-serif',
            maxWidth: '400px', minWidth: '250px', fontSize: '14px',
            display: 'none', flexDirection: 'column', gap: '8px'
        });

        const header = document.createElement('div');
        Object.assign(header.style, {
            display: 'flex', justifyContent: 'space-between', alignItems: 'center',
            fontWeight: 'bold', borderBottom: '1px solid #444', paddingBottom: '5px'
        });
        const title = document.createElement('span');
        title.dataset.role = 'title';
        const close = document.createElement('span');
        close.textContent = '✖';
        Object.assign(close.style, { cursor: 'pointer', opacity: '0.7', fontSize: '12px' });
        close.onclick = () => { toastEl.style.display = 'none'; };
        header.append(title, close);

        const body = document.createElement('div');
        body.dataset.role = 'body';
        Object.assign(body.style, {
            padding: '8px 0', maxHeight: '200px', overflowY: 'auto',
            whiteSpace: 'pre-wrap', lineHeight: '1.4', cursor: 'text'
        });

        const copy = document.createElement('button');
        copy.dataset.role = 'copy';
        copy.textContent = '📋 Copiar';
        Object.assign(copy.style, {
            background: '#444', border: '1px solid #555', color: '#fff',
            padding: '5px 10px', borderRadius: '4px', cursor: 'pointer',
            alignSelf: 'flex-start', marginTop: '5px', fontSize: '12px'
        });

        toastEl.append(header, body, copy);
        (document.body || document.documentElement).appendChild(toastEl);
        return toastEl;
    }

    function showToast(title, bodyText = null, type = 'info') {
        const el = ensureToast();
        el.style.background =
            type === 'error'   ? '#b71c1c' :
            type === 'warning' ? '#f57f17' :
            type === 'success' ? '#1b5e20' : '#2c2c2c';

        const titleNode = el.querySelector('[data-role="title"]');
        const bodyNode  = el.querySelector('[data-role="body"]');
        const copyBtn   = el.querySelector('[data-role="copy"]');

        titleNode.textContent = title;

        if (bodyText) {
            bodyNode.textContent = bodyText;
            bodyNode.style.display = 'block';
            copyBtn.style.display = 'inline-block';
            copyBtn.onclick = () => {
                try { GM_setClipboard(bodyText); } catch (e) {}
                copyBtn.textContent = '✅ OK';
                setTimeout(() => { copyBtn.textContent = '📋 Copiar'; }, 1500);
            };
        } else {
            bodyNode.style.display = 'none';
            copyBtn.style.display = 'none';
        }

        el.style.display = 'flex';
        if (toastTimer) clearTimeout(toastTimer);
        if (settings.toastDuration > 0) {
            toastTimer = setTimeout(() => { el.style.display = 'none'; }, settings.toastDuration);
        }
    }

    // ------------------------------------------------------------------
    // UTILIDADES
    // ------------------------------------------------------------------
    function getSelectedText() {
        try { return (window.getSelection() || '').toString().trim(); }
        catch (e) { return ''; }
    }

    function isEditable(el) {
        if (!el) return false;
        const tag = el.tagName;
        return tag === 'INPUT' || tag === 'TEXTAREA' || el.isContentEditable;
    }

    // ------------------------------------------------------------------
    // PETICIÓN A MOZHI (GET /api/translate)
    // ------------------------------------------------------------------
    let activeRequest = null;

    function buildUrl(text, engine) {
        const base = settings.instance.replace(/\/+$/, '');
        const params = new URLSearchParams({
            engine,
            from: settings.fromLang,
            to:   settings.toLang,
            text
        });
        return `${base}/api/translate?${params.toString()}`;
    }

    function translateText(text, engineOverride = null) {
        if (!text) return;

        const engine = engineOverride || settings.engine;
        const cacheKey = `${settings.instance}|${engine}|${settings.fromLang}|${settings.toLang}|${text}`;
        const cached = cacheGet(cacheKey);
        if (cached) { showToast('⚡ Caché', cached, 'success'); return; }

        // Ofuscación antes de salir de la máquina
        const { text: redacted, map } = redactText(text);

        if (activeRequest) { try { activeRequest.abort(); } catch (e) {} activeRequest = null; }
        showToast('⏳ Traduciendo...', null, 'info');

        const url = buildUrl(redacted, engine);
        console.log('[Mozhi] →', { url: url.split('?')[0], engine });

        activeRequest = GM_xmlhttpRequest({
            method: 'GET',
            url,
            // anonymous: no envía cookies ni Referer → más privacidad
            anonymous: settings.stripTracking,
            headers: { 'Accept': 'application/json' },
            timeout: settings.timeout,

            onload: (res) => {
                activeRequest = null;
                if (res.status < 200 || res.status >= 300) {
                    if (settings.fallbackEngine && settings.fallbackEngine !== engine) {
                        showToast('⚠️ Reintentando con respaldo...', null, 'warning');
                        translateText(text, settings.fallbackEngine);
                    } else {
                        showToast(`⚠️ HTTP ${res.status}`, (res.responseText || '').slice(0, 300), 'error');
                    }
                    return;
                }

                let data;
                try { data = JSON.parse(res.responseText); }
                catch (e) {
                    showToast('⚠️ Respuesta no JSON', (res.responseText || '').slice(0, 300), 'error');
                    return;
                }

                // Campo real de la API: "translated-text" (con guion)
                let out = data['translated-text'];
                if (Array.isArray(out)) out = out.map(x => x['translated-text'] || '').join('\n');

                if (!out || !out.trim()) {
                    showToast('⚠️ Respuesta vacía',
                        `engine: ${data.engine || engine}\ndetected: ${data.detected || '?'}`, 'warning');
                    return;
                }

                // Restaurar datos ofuscados
                const final = restoreText(out.trim(), map);
                cacheSet(cacheKey, final);
                showToast('✅ Traducción', final, 'success');
            },
            onerror: (e) => {
                activeRequest = null;
                console.error('[Mozhi] Network:', e);
                showToast('🚫 Error de conexión', 'No se pudo contactar con la instancia.', 'error');
                if (settings.fallbackEngine && settings.fallbackEngine !== engine) {
                    translateText(text, settings.fallbackEngine);
                }
            },
            ontimeout: () => {
                activeRequest = null;
                showToast('⏱️ Timeout', 'Reintentando con respaldo...', 'warning');
                if (settings.fallbackEngine && settings.fallbackEngine !== engine) {
                    translateText(text, settings.fallbackEngine);
                }
            },
            onabort: () => { console.log('[Mozhi] Petición abortada'); }
        });
    }

    // ------------------------------------------------------------------
    // PANEL DE CONFIGURACIÓN
    // ------------------------------------------------------------------
    function openSettingsPanel() {
        const prev = document.getElementById('mozhi-settings');
        if (prev) { prev.remove(); return; }

        const overlay = document.createElement('div');
        overlay.id = 'mozhi-settings';
        Object.assign(overlay.style, {
            position: 'fixed', inset: '0', background: 'rgba(0,0,0,0.6)',
            zIndex: '2147483647', display: 'flex', alignItems: 'center',
            justifyContent: 'center', fontFamily: 'Arial, sans-serif'
        });
        overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });

        const panel = document.createElement('div');
        Object.assign(panel.style, {
            background: '#1e1e1e', color: '#e0e0e0', borderRadius: '10px',
            padding: '20px', maxWidth: '520px', width: '92%',
            maxHeight: '90vh', overflowY: 'auto',
            boxShadow: '0 8px 32px rgba(0,0,0,0.6)', border: '1px solid #333'
        });

        const h = document.createElement('h3');
        h.textContent = '⚙️ Configuración de Mozhi';
        Object.assign(h.style, { margin: '0 0 15px 0', fontSize: '16px' });
        panel.appendChild(h);

        function field(label, input) {
            const wrap = document.createElement('div');
            Object.assign(wrap.style, { marginBottom: '10px', display: 'flex', flexDirection: 'column', gap: '4px' });
            const l = document.createElement('label');
            l.textContent = label;
            Object.assign(l.style, { fontSize: '12px', color: '#aaa' });
            Object.assign(input.style, {
                padding: '6px 8px', borderRadius: '4px', border: '1px solid #444',
                background: '#2a2a2a', color: '#e0e0e0', fontSize: '13px',
                width: '100%', boxSizing: 'border-box'
            });
            wrap.append(l, input);
            panel.appendChild(wrap);
            return input;
        }

        const instanceIn   = field('Instancia Mozhi (base URL)', Object.assign(document.createElement('input'), { type: 'text', value: settings.instance }));
        const engineIn     = field('Engine (duckduckgo, mymemory, google...)', Object.assign(document.createElement('input'), { type: 'text', value: settings.engine }));
        const fallbackIn   = field('Engine de respaldo', Object.assign(document.createElement('input'), { type: 'text', value: settings.fallbackEngine }));
        const fromIn       = field('Idioma origen (auto = detectar)', Object.assign(document.createElement('input'), { type: 'text', value: settings.fromLang }));
        const toIn         = field('Idioma destino (código)', Object.assign(document.createElement('input'), { type: 'text', value: settings.toLang }));
        const timeoutIn    = field('Timeout (ms)', Object.assign(document.createElement('input'), { type: 'number', value: settings.timeout }));

        const redactCb = Object.assign(document.createElement('input'), { type: 'checkbox' });
        redactCb.checked = settings.redactPII;
        field('Ofuscar datos personales (email, IP, tarjeta, IBAN, teléfono)', redactCb);

        const trackCb = Object.assign(document.createElement('input'), { type: 'checkbox' });
        trackCb.checked = settings.stripTracking;
        field('No enviar cookies ni Referer (anonymous)', trackCb);

        const btns = document.createElement('div');
        Object.assign(btns.style, { display: 'flex', gap: '8px', marginTop: '15px', justifyContent: 'flex-end' });

        function mkBtn(label, bg) {
            const b = document.createElement('button');
            b.textContent = label;
            Object.assign(b.style, {
                background: bg, color: '#fff', border: 'none', padding: '8px 14px',
                borderRadius: '5px', cursor: 'pointer', fontSize: '13px'
            });
            return b;
        }

        const testBtn   = mkBtn('🧪 Probar', '#1565c0');
        const resetBtn  = mkBtn('↺ Reset',   '#555');
        const cancelBtn = mkBtn('Cancelar',  '#444');
        const saveBtn   = mkBtn('Guardar',   '#2e7d32');

        function readForm() {
            return {
                instance: instanceIn.value.trim() || DEFAULTS.instance,
                engine: engineIn.value.trim() || DEFAULTS.engine,
                fallbackEngine: fallbackIn.value.trim(),
                fromLang: fromIn.value.trim() || 'auto',
                toLang: toIn.value.trim() || 'es',
                timeout: parseInt(timeoutIn.value, 10) || 15000,
                redactPII: redactCb.checked,
                stripTracking: trackCb.checked
            };
        }

        testBtn.onclick = () => {
            const ns = readForm();
            const old = settings;
            settings = ns;
            showToast('🧪 Probando...', ns.instance, 'info');
            GM_xmlhttpRequest({
                method: 'GET',
                url: buildUrl('hello', ns.engine),
                anonymous: ns.stripTracking,
                headers: { 'Accept': 'application/json' },
                timeout: Math.min(ns.timeout, 10000),
                onload: (res) => {
                    settings = old;
                    if (res.status >= 200 && res.status < 300) {
                        try {
                            const d = JSON.parse(res.responseText);
                            const c = d['translated-text'];
                            showToast('✅ Instancia OK',
                                c ? `Resultado: ${c.slice(0, 200)}` : 'HTTP OK sin contenido',
                                'success');
                        } catch (e) {
                            showToast('⚠️ HTTP OK, JSON inválido', (res.responseText || '').slice(0, 200), 'warning');
                        }
                    } else {
                        showToast(`⚠️ HTTP ${res.status}`, (res.responseText || '').slice(0, 300), 'error');
                    }
                },
                onerror: (e) => { settings = old; showToast('🚫 Error de red', String(e), 'error'); },
                ontimeout: () => { settings = old; showToast('⏱️ Timeout', null, 'warning'); }
            });
        };

        saveBtn.onclick = () => {
            const ns = readForm();
            for (const k in ns) GM_setValue(k, ns[k]);
            settings = ns;
            showToast('✅ Configuración guardada', `Instancia: ${settings.instance}`, 'success');
            overlay.remove();
        };
        resetBtn.onclick = () => {
            for (const k in DEFAULTS) GM_setValue(k, DEFAULTS[k]);
            settings = { ...DEFAULTS };
            overlay.remove();
            showToast('↺ Restablecido a DuckDuckGo + puussthecat', null, 'info');
        };
        cancelBtn.onclick = () => overlay.remove();

        btns.append(testBtn, resetBtn, cancelBtn, saveBtn);
        panel.appendChild(btns);
        overlay.appendChild(panel);
        (document.body || document.documentElement).appendChild(overlay);
    }

    // ------------------------------------------------------------------
    // MENÚ
    // ------------------------------------------------------------------
    function initMenu() {
        GM_registerMenuCommand('🌐 Traducir selección', () => {
            const t = getSelectedText();
            if (t) translateText(t);
            else showToast('Selecciona texto primero', null, 'warning');
        });
        GM_registerMenuCommand('⚙️ Configurar Mozhi', openSettingsPanel);
        GM_registerMenuCommand('🗑️ Limpiar caché', () => {
            const n = cache.size;
            cache.clear();
            showToast('Caché limpiada', `${n} entradas eliminadas.`, 'info');
        });
        GM_registerMenuCommand('📊 Info de configuración', () => {
            showToast('Configuración',
                `Instancia : ${settings.instance}\n` +
                `Engine    : ${settings.engine}\n` +
                `Respaldo  : ${settings.fallbackEngine || '(ninguno)'}\n` +
                `Origen    : ${settings.fromLang}\n` +
                `Destino   : ${settings.toLang}\n` +
                `Ofuscar   : ${settings.redactPII ? 'sí' : 'no'}\n` +
                `Anónimo   : ${settings.stripTracking ? 'sí' : 'no'}\n` +
                `Caché     : ${cache.size}/${settings.cacheMax}`,
                'info');
        });
    }

    // ------------------------------------------------------------------
    // ATAJO Shift+D
    // ------------------------------------------------------------------
    document.addEventListener('keydown', (e) => {
        if (e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey && e.key.toLowerCase() === 'd') {
            if (isEditable(e.target)) return;
            const t = getSelectedText();
            if (t) {
                e.preventDefault();
                translateText(t);
            }
        }
    }, { passive: true });

    // ------------------------------------------------------------------
    // INIT
    // ------------------------------------------------------------------
    initMenu();
    console.log('[Mozhi Private Translator v2.0] Instancia:', settings.instance, '| Engine:', settings.engine);

})();
