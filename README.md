# Mozhi Private Translator

Userscript para Tampermonkey / Violentmonkey que traduce el texto seleccionado
en cualquier página usando la API pública de Mozhi (`GET /api/translate`).
Por defecto usa **DuckDuckGo** como motor y
**MyMemory** como respaldo, con ofuscación opcional de datos personales y
peticiones anónimas (sin cookies ni `Referer`).

- **Archivo del userscript:** `mozhi-private-translator.user.js`
- **Versión:** `2.0`
- **Instancia por defecto:** `https://mozhi.pussthecat.org`

## Características

- Traduce la selección mediante el menú del gestor de userscripts o con el atajo `Shift + D`.
- Motor principal configurable (`duckduckgo` por defecto) y motor de respaldo (`mymemory` por defecto).
- Respuesta fallback automática ante errores HTTP, errores de red o timeout.
- **Ofuscación reversible de datos personales** antes de enviar el texto:
  - Correos electrónicos
  - Direcciones IPv4
  - Tarjetas de crédito (secuencias de 13 a 19 dígitos)
  - IBAN
  - Teléfonos internacionales (que empiezan por `+`)
- **Modo anónimo:** con `stripTracking` activado, `GM_xmlhttpRequest` se envía con
  `anonymous: true`, sin cookies ni `Referer`.
- **Caché LRU en RAM** de 50 entradas por página (no persistente, no usa disco).
- Panel de configuración integrado con prueba de conexión y restablecimiento de valores.
- Toast reutilizable con botón de copiar y autocierre configurable (6 s por defecto).
- No se ejecuta dentro de iframes (`@noframes` y comprobación de `window.top`).
- Sin claves de API ni secretos de terceros: toda la configuración se guarda
  localmente con `GM_getValue` / `GM_setValue`.

## Instalación

1. Instala [Tampermonkey](https://www.tampermonkey.net/) o
   [Violentmonkey](https://violentmonkey.github.io/).
2. Abre la URL raw del userscript:
   `https://raw.githubusercontent.com/Daskashk/Mozhi-Private-Translator-js/main/mozhi-private-translator.user.js`
3. Acepta la instalación cuando el gestor lo solicite.

## Uso

| Acción | Cómo |
|---|---|
| Traducir la selección | Selecciona texto → `Shift + D` o menú → **🌐 Traducir selección** |
| Configurar Mozhi | Menú → **⚙️ Configurar Mozhi** |
| Limpiar la caché en RAM | Menú → **🗑️ Limpiar caché** |
| Ver la configuración activa | Menú → **📊 Info de configuración** |

El atajo `Shift + D` se ignora cuando el foco está en un `input`, `textarea` o
elemento editable. La traducción usa el motor principal configurado; el respaldo
se aplica automáticamente si la petición falla.

### Panel de configuración

Desde **⚙️ Configurar Mozhi** se pueden editar estos campos:

| Campo | Valor por defecto | Descripción |
|---|---|---|
| Instancia Mozhi (base URL) | `https://mozhi.pussthecat.org` | URL base de la instancia |
| Engine | `duckduckgo` | Motor principal (por ejemplo `duckduckgo`, `mymemory`, `google`) |
| Engine de respaldo | `mymemory` | Motor usado si falla el principal (vacío = sin respaldo) |
| Idioma origen | `auto` | `auto` detecta el idioma automáticamente |
| Idioma destino | `es` | Código del idioma de destino |
| Timeout (ms) | `15000` | Tiempo máximo de espera de la petición |
| Ofuscar datos personales | activado | Sustituye emails, IPs, tarjetas, IBAN y teléfonos por tokens reversibles |
| No enviar cookies ni Referer (anonymous) | activado | Activa el modo anónimo de `GM_xmlhttpRequest` |

Botones del panel:

- **🧪 Probar:** lanza una petición de prueba con `text=hello` usando la
  configuración del formulario (timeout máximo de 10 s) y muestra el resultado.
- **↺ Reset:** guarda los valores por defecto y cierra el panel.
- **Cancelar:** cierra el panel sin guardar.
- **Guardar:** persiste los campos en el almacenamiento local del gestor de
  userscripts y aplica los cambios.

### Valores por defecto completos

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

`toastDuration` y `cacheMax` no tienen campo en el panel: se cambian editando
`DEFAULTS` en el propio archivo del userscript. El resto de ajustes se guarda
con las claves de `GM_setValue` y se puede restaurar desde el botón **Reset**.

## Cómo funciona la traducción

1. Se busca la selección en la caché en RAM. Si existe, se muestra directamente.
2. Si la ofuscación está activa, el texto se sustituye por tokens invisibles
   (`\u2063EM0\u2063`, `\u2063IP0\u2063`, etc.) antes de salir del navegador.
3. Se cancela cualquier petición anterior en curso y se llama a:

   ```
   GET {instancia}/api/translate?engine={engine}&from={fromLang}&to={toLang}&text={texto}
   ```

   con cabecera `Accept: application/json` y, si `stripTracking` está activo,
   `anonymous: true` (sin cookies ni `Referer`).
4. Se lee el campo `translated-text` de la respuesta JSON (si es un array, se
   unen las traducciones con saltos de línea).
5. Se restauran los datos ofuscados en el resultado, se guarda en caché y se
   muestra en el toast.

### Fallback

El motor de respaldo se intenta automáticamente cuando:

- La respuesta tiene un código HTTP distinto de 2xx.
- Hay un error de red.
- Se supera el timeout.

Solo se hace un reintento con el respaldo si `fallbackEngine` está definido y
es distinto del motor usado en la petición actual. Una respuesta no JSON o una
respuesta válida pero vacía muestran un aviso de error y **no** activan el
respaldo.

## Privacidad

- El texto se envía a la instancia de Mozhi configurada; no se envían
  cookies ni `Referer` cuando el modo anónimo está activo.
- La ofuscación de datos personales es opcional y sustituye los patrones
  detectados por tokens antes de construir la URL de la petición; al recibir la
  traducción se restauran los valores originales localmente.
- La caché vive solo en la memoria de la página: se pierde al recargar o cerrar
  la pestaña y no se escribe en disco.
- La configuración se guarda localmente en el gestor de userscripts.
- La petición usa `GET`, por lo que el texto (ya ofuscado si está activado)
  viaja en la query string de la URL.

## Notas

- Para usar una instancia distinta de `mozhi.pussthecat.org`, añade su dominio a
  la cabecera `@connect` del userscript; de lo contrario el gestor puede
  bloquear la petición.
- El script requiere los permisos `GM_registerMenuCommand`, `GM_xmlhttpRequest`,
  `GM_setClipboard`, `GM_getValue` y `GM_setValue`.
- El repositorio remoto es `Daskashk/Mozhi-Private-Translator-js`; la carpeta
  local puede conservar cualquier nombre.
