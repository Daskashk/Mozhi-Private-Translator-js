// ==UserScript==
// @name         MeshLLM Gemma Translator
// @namespace    local
// @version      1.4
// @description  Traductor rápido con Gemma 4 E2B. max_tokens fijo + /no_think para evitar modo razonamiento.
// @author       you
// @match        *://*/*
// @grant        GM_registerMenuCommand
// @grant        GM_xmlhttpRequest
// @grant        GM_setClipboard
// @connect      public.meshllm.cloud
// @run-at       document-idle
// ==/UserScript==

(function() {
    'use strict';

    if (window.self !== window.top) return;

    const CONFIG = {
        API_URL: 'https://public.meshllm.cloud/v1/chat/completions',
        MODEL: 'unsloth/gemma-4-E2B-it-GGUF:Q4_K_M',
        FALLBACK_MODEL: 'unsloth/Qwen3.8-27B-GGUF:UD-Q4_K_M',
        API_KEY: 'dummy',
        TARGET_LANG: 'es',
        TOAST_DURATION: 8000,
        REQUEST_TIMEOUT: 20000,
        CACHE_MAX_ENTRIES: 50
    };

    // ------------------------------------------------------------------
    // CACHE LRU
    // ------------------------------------------------------------------
    const cache = new Map();
    function cacheGet(key) {
        if (!cache.has(key)) return null;
        const val = cache.get(key);
        cache.delete(key);
        cache.set(key, val);
        return val;
    }
    function cacheSet(key, value) {
        if (cache.has(key)) cache.delete(key);
        cache.set(key, value);
        if (cache.size > CONFIG.CACHE_MAX_ENTRIES) {
            cache.delete(cache.keys().next().value);
        }
    }

    // ------------------------------------------------------------------
    // TOAST REUTILIZABLE
    // ------------------------------------------------------------------
    let toastEl = null;
    let toastTimer = null;

    function ensureToast() {
        if (toastEl && toastEl.parentNode) return toastEl;

        toastEl = document.createElement('div');
        toastEl.id = 'meshllm-toast';
        Object.assign(toastEl.style, {
            position: 'fixed', bottom: '20px', right: '20px',
            color: '#e0e0e0', padding: '15px', borderRadius: '8px',
            boxShadow: '0 4px 12px rgba(0,0,0,0.5)',
                      zIndex: '2147483647', fontFamily: 'Arial, sans-serif',
                      maxWidth: '400px', minWidth: '250px', fontSize: '14px',
                      display: 'none', flexDirection: 'column', gap: '8px'
        });

        const header = document.createElement('div');
        header.dataset.role = 'header';
        Object.assign(header.style, {
            display: 'flex', justifyContent: 'space-between', alignItems: 'center',
            fontWeight: 'bold', borderBottom: '1px solid #444', paddingBottom: '5px'
        });

        const titleNode = document.createElement('span');
        titleNode.dataset.role = 'title';

        const closeBtn = document.createElement('span');
        closeBtn.textContent = '✖';
        Object.assign(closeBtn.style, { cursor: 'pointer', opacity: '0.7', fontSize: '12px' });
        closeBtn.onclick = () => { toastEl.style.display = 'none'; };

        header.appendChild(titleNode);
        header.appendChild(closeBtn);

        const bodyNode = document.createElement('div');
        bodyNode.dataset.role = 'body';
        Object.assign(bodyNode.style, {
            padding: '8px 0', maxHeight: '200px', overflowY: 'auto',
            whiteSpace: 'pre-wrap', lineHeight: '1.4', cursor: 'text'
        });

        const copyBtn = document.createElement('button');
        copyBtn.dataset.role = 'copy';
        copyBtn.textContent = '📋 Copiar';
        Object.assign(copyBtn.style, {
            background: '#444', border: '1px solid #555', color: '#fff',
            padding: '5px 10px', borderRadius: '4px', cursor: 'pointer',
            alignSelf: 'flex-start', marginTop: '5px', fontSize: '12px'
        });

        toastEl.appendChild(header);
        toastEl.appendChild(bodyNode);
        toastEl.appendChild(copyBtn);

        if (document.body) document.body.appendChild(toastEl);
        return toastEl;
    }

    function showToast(title, bodyText = null, type = 'info') {
        const el = ensureToast();
        if (!el || !el.parentNode) return;

        el.style.background = type === 'error' ? '#b71c1c'
        : type === 'warning' ? '#f57f17'
        : type === 'success' ? '#1b5e20'
        : '#2c2c2c';

        const titleNode = el.querySelector('[data-role="title"]');
        const bodyNode = el.querySelector('[data-role="body"]');
        const copyBtn = el.querySelector('[data-role="copy"]');
        const header = el.querySelector('[data-role="header"]');

        titleNode.textContent = title;

        if (bodyText) {
            bodyNode.textContent = bodyText;
            bodyNode.style.display = 'block';
            copyBtn.style.display = 'inline-block';
            header.style.borderBottom = '1px solid #444';
            header.style.paddingBottom = '5px';
            copyBtn.onclick = () => {
                try { GM_setClipboard(bodyText); } catch (e) { console.warn(e); }
                copyBtn.textContent = '✅ OK';
                setTimeout(() => { copyBtn.textContent = '📋 Copiar'; }, 1500);
            };
        } else {
            bodyNode.style.display = 'none';
            copyBtn.style.display = 'none';
            header.style.borderBottom = 'none';
            header.style.paddingBottom = '0';
        }

        el.style.display = 'flex';

        if (toastTimer) clearTimeout(toastTimer);
        if (CONFIG.TOAST_DURATION > 0) {
            toastTimer = setTimeout(() => { el.style.display = 'none'; }, CONFIG.TOAST_DURATION);
        }
    }

    // ------------------------------------------------------------------
    // UTILIDADES
    // ------------------------------------------------------------------
    function getSelectedText() {
        try { return (window.getSelection() || '').toString().trim(); }
        catch (e) { return ''; }
    }
    function isEditableElement(el) {
        if (!el) return false;
        const tag = el.tagName;
        return tag === 'INPUT' || tag === 'TEXTAREA' || el.isContentEditable;
    }

    // ------------------------------------------------------------------
    // PROMPT  (single-message + /no_think para evitar reasoning)
    // ------------------------------------------------------------------
    function buildPrompt(text) {
        return `/no_think\nTranslate the following text to ${CONFIG.TARGET_LANG}. Output ONLY the translation. Do not add explanations, quotes, or the original text. If the text is already in ${CONFIG.TARGET_LANG}, return it unchanged.\n\n${text}`;
    }

    // ------------------------------------------------------------------
    // CONTROL DE PETICIÓN ACTIVA
    // ------------------------------------------------------------------
    let activeRequest = null;

    // ------------------------------------------------------------------
    // TRADUCCIÓN
    // ------------------------------------------------------------------
    function translateWithMeshLLM(text, model, fallbackModel) {
        if (!text) return;

        const cacheKey = `${model}|${CONFIG.TARGET_LANG}|${text}`;
        const cached = cacheGet(cacheKey);
        if (cached) {
            showToast('⚡ Cache', cached, 'success');
            return;
        }

        if (activeRequest) {
            try { activeRequest.abort(); } catch (e) {}
            activeRequest = null;
        }

        showToast('⏳ Traduciendo...', null, 'info');

        const payload = {
            model: model,
            messages: [
                { role: 'user', content: buildPrompt(text) }
            ],
            temperature: 0.1,
            max_tokens: 1024,          // Fijo, como en v1.1 que funcionaba
            stream: false
        };

        console.log('[MeshLLM] →', { model, len: text.length });

        activeRequest = GM_xmlhttpRequest({
            method: 'POST',
            url: CONFIG.API_URL,
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${CONFIG.API_KEY}`
            },
            data: JSON.stringify(payload),
                                          timeout: CONFIG.REQUEST_TIMEOUT,

                                          onload: (res) => {
                                              activeRequest = null;
                                              console.log('[MeshLLM] Status:', res.status);

                                              if (res.status === 404) {
                                                  showToast('⚠️ Modelo no disponible', 'Probando respaldo...', 'warning');
                                                  if (fallbackModel && fallbackModel !== model) translateWithMeshLLM(text, fallbackModel, null);
                                                  return;
                                              }
                                              if (res.status >= 500) {
                                                  console.error('[MeshLLM] Server:', res.responseText);
                                                  showToast(`⚠️ Error ${res.status}`, 'Mesh sobrecargado.', 'error');
                                                  if (fallbackModel && fallbackModel !== model) translateWithMeshLLM(text, fallbackModel, null);
                                                  return;
                                              }

                                              let data;
                                              try { data = JSON.parse(res.responseText); }
                                              catch (e) {
                                                  console.error('[MeshLLM] Parse:', e, res.responseText);
                                                  showToast('⚠️ Respuesta no JSON', 'Revisa la consola.', 'error');
                                                  return;
                                              }

                                              if (data.error) {
                                                  const msg = data.error.message || JSON.stringify(data.error);
                                                  console.error('[MeshLLM] API Error:', msg);
                                                  showToast('⚠️ Error API', msg, 'error');
                                                  if (fallbackModel && fallbackModel !== model) translateWithMeshLLM(text, fallbackModel, null);
                                                  return;
                                              }

                                              let out = data.choices?.[0]?.message?.content;
                                              if (Array.isArray(out)) out = out.map(p => p.text || '').join('');

                                              if (out && out.trim()) {
                                                  // Algunos modelos dejan marcas de thinking en el output
                                                  const clean = out
                                                  .replace(/<think[\s\S]*?<\/think>/gi, '')
                                                  .trim()
                                                  .replace(/^["'`]+|["'`]+$/g, '')
                                                  .replace(/^Translation:\s*/i, '')
                                                  .trim();

                                                  if (clean) {
                                                      cacheSet(cacheKey, clean);
                                                      showToast('✅ Gemma', clean, 'success');
                                                  } else {
                                                      showToast('⚠️ Respuesta vacía', 'Solo contenido de razonamiento.', 'warning');
                                                      if (fallbackModel && fallbackModel !== model) translateWithMeshLLM(text, fallbackModel, null);
                                                  }
                                              } else {
                                                  const finish = data.choices?.[0]?.finish_reason || 'desconocido';
                                                  console.warn('[MeshLLM] Vacío. finish_reason:', finish, data);
                                                  showToast('⚠️ Respuesta vacía',
                                                            `finish_reason: ${finish}\nusage: ${JSON.stringify(data.usage || {})}`,
                                                            'warning');
                                                  if (fallbackModel && fallbackModel !== model) {
                                                      translateWithMeshLLM(text, fallbackModel, null);
                                                  }
                                              }
                                          },

                                          onerror: (err) => {
                                              activeRequest = null;
                                              console.error('[MeshLLM] Network:', err);
                                              showToast('🚫 Error de conexión', 'No se pudo contactar con el mesh.', 'error');
                                              if (fallbackModel && fallbackModel !== model) translateWithMeshLLM(text, fallbackModel, null);
                                          },

                                          ontimeout: () => {
                                              activeRequest = null;
                                              showToast('⏱️ Timeout', 'Reintentando con respaldo...', 'warning');
                                              if (fallbackModel && fallbackModel !== model) translateWithMeshLLM(text, fallbackModel, null);
                                          },

                                          onabort: () => { console.log('[MeshLLM] Petición abortada'); }
        });
    }

    // ------------------------------------------------------------------
    // MENÚ
    // ------------------------------------------------------------------
    function initMenu() {
        GM_registerMenuCommand('🌐 Traducir con Gemma 4 E2B', () => {
            const t = getSelectedText();
            if (t) translateWithMeshLLM(t, CONFIG.MODEL, CONFIG.FALLBACK_MODEL);
            else showToast('Selecciona texto primero', null, 'warning');
        });

            GM_registerMenuCommand('↻ Traducir con Qwen 3.8 27B', () => {
                const t = getSelectedText();
                if (t) translateWithMeshLLM(t, CONFIG.FALLBACK_MODEL, null);
                else showToast('Selecciona texto primero', null, 'warning');
            });

                GM_registerMenuCommand('🗑️ Limpiar cache', () => {
                    const n = cache.size;
                    cache.clear();
                    showToast('Cache limpiada', `${n} entradas eliminadas.`, 'info');
                });

                GM_registerMenuCommand('⚙️ Info de configuración', () => {
                    showToast('Configuración',
                              `Modelo: ${CONFIG.MODEL}\n` +
                              `Respaldo: ${CONFIG.FALLBACK_MODEL}\n` +
                              `Destino: ${CONFIG.TARGET_LANG}\n` +
                              `Cache: ${cache.size}/${CONFIG.CACHE_MAX_ENTRIES} entradas`,
                              'info');
                });
    }

    // ------------------------------------------------------------------
    // ATAJOS
    // ------------------------------------------------------------------
    document.addEventListener('keydown', (e) => {
        if (e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey && e.key.toLowerCase() === 'd') {
            if (isEditableElement(e.target)) return;
            const t = getSelectedText();
            if (t) {
                e.preventDefault();
                translateWithMeshLLM(t, CONFIG.MODEL, CONFIG.FALLBACK_MODEL);
            }
        }
    });

    // ------------------------------------------------------------------
    // INIT
    // ------------------------------------------------------------------
    initMenu();
    console.log('[MeshLLM Translator v1.4] Cargado. Modelo:', CONFIG.MODEL);

})();
