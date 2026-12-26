# Mozhi Private Translator

A Tampermonkey / Violentmonkey userscript that translates selected text on
any web page using Mozhi's public API (`GET /api/translate`). By default it
uses **DuckDuckGo** as the primary engine and **MyMemory** as the fallback,
with optional personal data redaction and anonymous requests (no cookies or
`Referer`).

- **Userscript file:** `mozhi-private-translator.user.js`
- **Version:** `2.0`
- **Default instance:** `https://mozhi.pussthecat.org`

## Features

- Translate the selection from the userscript manager menu or with `Shift + D`.
- Configurable primary engine (`duckduckgo` by default) and fallback engine
  (`mymemory` by default).
- Automatic fallback on HTTP errors, network errors, or timeouts.
- **Reversible personal data redaction** before sending the text:
  - Email addresses
  - IPv4 addresses
  - Credit cards (13 to 19 digit sequences)
  - IBANs
  - International phone numbers (starting with `+`)
- **Anonymous mode:** with `stripTracking` enabled, `GM_xmlhttpRequest` is sent
  with `anonymous: true`, without cookies or `Referer`.
- **In-memory LRU cache** of 50 entries per page (not persistent, does not use disk).
- Built-in settings panel with connection test and defaults reset.
- Reusable toast with a copy button and configurable auto-dismiss (6 s by default).
- Does not run inside iframes (`@noframes` and `window.top` check).
- No API keys or third-party secrets: all settings are stored locally with
  `GM_getValue` / `GM_setValue`.

## Installation

1. Install [Tampermonkey](https://www.tampermonkey.net/) or
   [Violentmonkey](https://violentmonkey.github.io/).
2. Open the raw userscript URL:
   `https://raw.githubusercontent.com/Daskashk/Mozhi-Private-Translator-js/main/mozhi-private-translator.user.js`
3. Accept the installation when the extension prompts you.

## Usage

| Action | How |
|---|---|
| Translate selection | Select text → `Shift + D` or menu → **🌐 Translate selection** |
| Configure Mozhi | Menu → **⚙️ Configure Mozhi** |
| Clear the in-memory cache | Menu → **🗑️ Clear cache** |
| View active settings | Menu → **📊 Configuration info** |

The `Shift + D` shortcut is ignored when focus is in an `input`, `textarea`, or
editable element. Translation uses the configured primary engine; the fallback
is applied automatically if the request fails.

### Settings panel

From **⚙️ Configure Mozhi** you can edit these fields:

| Field | Default value | Description |
|---|---|---|
| Mozhi instance (base URL) | `https://mozhi.pussthecat.org` | Base URL of the instance |
| Engine | `duckduckgo` | Primary engine (for example `duckduckgo`, `mymemory`, `google`) |
| Fallback engine | `mymemory` | Engine used if the primary one fails (empty = no fallback) |
| Source language | `auto` | `auto` detects the language automatically |
| Target language | `es` | Target language code |
| Timeout (ms) | `15000` | Maximum request wait time |
| Redact personal data | enabled | Replaces emails, IPs, cards, IBANs, and phone numbers with reversible tokens |
| Do not send cookies or Referer (anonymous) | enabled | Enables anonymous mode in `GM_xmlhttpRequest` |

Panel buttons:

- **🧪 Test:** sends a test request with `text=hello` using the form settings
  (maximum timeout of 10 s) and displays the result.
- **↺ Reset:** saves the default values and closes the panel.
- **Cancel:** closes the panel without saving.
- **Save:** persists the fields in the userscript manager's local storage and
  applies the changes.

### Full default values

```js
const DEFAULTS = {
    instance:       'https://mozhi.pussthecat.org',
    engine:         'duckduckgo',
    fallbackEngine: 'mymemory',
    fromLang:       'auto',
    toLang:         'es',
    timeout:        15000,
    toastDuration:  6000,
    cacheMax:       50,
    redactPII:      true,
    stripTracking:  true
};
```

`toastDuration` and `cacheMax` have no field in the panel: change them by
editing `DEFAULTS` in the userscript file itself. All other settings are saved
with `GM_setValue` keys and can be restored from the **Reset** button.

## How translation works

1. The selection is looked up in the in-memory cache. If found, it is shown directly.
2. If redaction is enabled, the text is replaced with invisible tokens
   (`\u2063EM0\u2063`, `\u2063IP0\u2063`, etc.) before leaving the browser.
3. Any in-flight previous request is cancelled and a request is made to:

   ```
   GET {instance}/api/translate?engine={engine}&from={fromLang}&to={toLang}&text={text}
   ```

   with the `Accept: application/json` header and, if `stripTracking` is
   enabled, `anonymous: true` (no cookies or `Referer`).
4. The `translated-text` field is read from the JSON response (if it is an
   array, the translations are joined with line breaks).
5. The redacted data is restored in the result, saved to the cache, and shown
   in the toast.

### Fallback

The fallback engine is attempted automatically when:

- The response has an HTTP status outside the 2xx range.
- There is a network error.
- The timeout is exceeded.

A retry with the fallback is only made if `fallbackEngine` is defined and
differs from the engine used in the current request. A non-JSON response or a
valid but empty response displays an error notice and does **not** trigger the
fallback.

## Privacy

- The text is sent to the configured Mozhi instance; no cookies or `Referer`
  are sent when anonymous mode is enabled.
- Personal data redaction is optional and replaces detected patterns with
  tokens before building the request URL; on receiving the translation, the
  original values are restored locally.
- The cache lives only in page memory: it is lost on reload or when the tab is
  closed and is not written to disk.
- Settings are stored locally in the userscript manager.
- The request uses `GET`, so the text (redacted if enabled) travels in the URL
  query string.

## Notes

- To use an instance other than `mozhi.pussthecat.org`, add its domain to the
  `@connect` header of the userscript; otherwise the manager may block the
  request.
- The script requires the `GM_registerMenuCommand`, `GM_xmlhttpRequest`,
  `GM_setClipboard`, `GM_getValue`, and `GM_setValue` permissions.
- The remote repository is `Daskashk/Mozhi-Private-Translator-js`; the local
  folder may keep any name.
