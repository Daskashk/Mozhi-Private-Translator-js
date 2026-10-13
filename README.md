# MeshLLM Gemma Translator

A Tampermonkey / Violentmonkey userscript that translates selected text on
any web page using Gemma 4 E2B through the public MeshLLM endpoint, with a
Qwen 3.8 27B fallback.

## Features

- Translate any selected text via the context menu or a keyboard shortcut.
- Primary model: `unsloth/gemma-4-E2B-it-GGUF:Q4_K_M`
- Fallback model: `unsloth/Qwen3.8-27B-GGUF:UD-Q4_K_M` (triggered on 404, 5xx, timeout or empty response).
- LRU cache (50 entries) to avoid repeated requests.
- Reusable toast UI with copy-to-clipboard.
- `/no_think` prompt prefix to skip reasoning mode.

## Installation

1. Install [Tampermonkey](https://www.tampermonkey.net/) or
   [Violentmonkey](https://violentmonkey.github.io/).
2. Open the raw userscript file:
   `https://raw.githubusercontent.com/TU_USUARIO/meshllm-gemma-translator/main/meshllm-gemma-translator.user.js`
3. The extension will prompt you to install it.

## Usage

| Action | How |
|---|---|
| Translate with Gemma 4 E2B | Select text → `Shift + D` or menu → **🌐 Traducir con Gemma 4 E2B** |
| Translate with Qwen fallback | Menu → **↻ Traducir con Qwen 3.8 27B** |
| Clear cache | Menu → **🗑️ Limpiar cache** |
| Show config | Menu → **⚙️ Info de configuración** |

The target language is set to `es` (Spanish). Edit `CONFIG.TARGET_LANG` in
the script to change it.

## Configuration

All settings live in the `CONFIG` object at the top of the script:

```js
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
