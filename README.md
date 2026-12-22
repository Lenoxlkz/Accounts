# Cuentas de Manga — Plugin para Kino

Plugin de Kino para conectar, aislar y gestionar múltiples cuentas de **OlympusScan** usando la ventana web real de Kino (`kino.visualBrowser`), sin copiar ni pegar cookies manualmente.

## Estructura del repositorio (`main`)

Los archivos del plugin están en la raíz para que Kino pueda instalarlo directamente desde GitHub:

- `kino-plugin.json` — manifiesto de Kino (`apiVersion: 20`, `hosts` mínimos, `visualBrowser: true` y puerta `mangaAccounts`).
- `plugin.js` — módulo ES compatible con QuickJS.
- `icon.png` — ícono del plugin (256×256 PNG).
- `README.md` — esta guía.
- `kino-plugin/test/plugin.test.mjs` — 4 pruebas fuera de línea.

## Qué hace

- Abre la ventana real del sitio con un *cookie jar* limpio para iniciar sesión (ideal para tener varias cuentas del mismo sitio).
- Valida cada sesión contra `/api/user` antes de darla por conectada (no acepta cookies de invitado).
- Separa claramente los 5 estados:
  - **Conectada**: sesión y verificación válidas.
  - **Necesita verificación**: Cloudflare pidió desafío (`403`/`503` con `cf-mitigated` o Turnstile). Solo pide verificar, sin repetir todo el login.
  - **Necesita iniciar sesión**: el sitio devolvió `401 Unauthorized` (Nuxt JSON).
  - **Error del sitio**: caída temporal (`5xx`, `429` o error de red). Conserva la sesión guardada.
  - **Sin conectar**: sitio aún sin cuentas.
- Guarda las sesiones únicamente en el aparato (`storageLarge`, no se sincronizan ni entran en copias de seguridad), separando los datos visibles (`accounts_index_v1`) de los secretos (`session_v1:<id>`).
- Expone la puerta `mangaAccounts` (`provides`) para que otros plugins consulten cuentas, favoritos, historial o marquen capítulos **sin recibir nunca cookies ni tokens**.
- Mantiene una opción avanzada y oculta para pegar el encabezado de sesión como respaldo en aparatos sin WebView.

## Antes de publicar en GitHub

1. Abre `kino-plugin.json` y reemplaza `"tu-usuario"` en `author` y `homepage` por tu usuario real de GitHub.
2. Envía los cambios a la rama `main` mediante la conexión directa con GitHub.
3. En la columna derecha del repositorio, junto a *About*, haz clic en el engranaje, agrega el topic `kino-plugin` y guarda.

## Cómo instalarlo en Kino

1. Abre **Kino** en tu celular o TV.
2. Ve a **Ajustes** → **Plugins** → **Instalar desde GitHub**.
3. Escribe `tu-usuario/kino-plugin-manga-accounts` (con tu usuario real).
4. Revisa los permisos y confirma **Instalar**.
5. Abre **Cuentas de Manga** desde el menú o desde Ajustes → Plugins → **Gestionar cuentas**.

## Cómo validarlo localmente con el SDK de Kino

Si tienes el kit de `kinotvapp/kino-plugin-archive`:

```bash
node sdk/validate.mjs .
node sdk/run.mjs . screen
node sdk/run.mjs . screen --device tv
node --test ./kino-plugin/test/plugin.test.mjs
```

Con **Kino 1.1.0+** y el **Modo desarrollador de plugins** activo por `adb`:

```bash
node sdk/dev.mjs push --watch
```

## Notas de seguridad

- La contraseña nunca pasa por el plugin: siempre se escribe en la ventana real de OlympusScan.
- Las cookies (`nuxt-session`, `cf_clearance`) no se muestran en pantalla, no se escriben en logs y no se entregan a otros plugins.
- Al borrar una cuenta se eliminan tanto su ficha visible como su sesión privada.
- El archivo de referencia `.md` en `public/assets/aistudio/` está cifrado con **AES-256-GCM + scrypt** (`*.md.enc`); la clave no se guarda en el repositorio y `.gitignore` bloquea cualquier copia `.md` descifrada localmente.
