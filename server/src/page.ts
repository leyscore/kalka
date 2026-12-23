import { CLIENT_CSS, CLIENT_JS, CONSOLE_JS, FR_JS, ICONS_JS, KIT_CSS, KIT_JS } from './console/bundle'

/** The Kalka K on its blue tile, for the browser tab. */
const ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="22" fill="#2F5BEA"/><svg x="14" y="14" width="72" height="72" viewBox="14 14 72 72"><rect x="14" y="14" width="22" height="72" fill="#EFEFEC"/><path d="M40 50 L86 14 L86 50 Z" fill="#EFEFEC"/><path d="M40 50 A46 36 0 0 0 86 86 L86 50 Z" fill="#EFEFEC"/></svg></svg>`

/**
 * Sets the theme before the first paint, as the console kit's `applyTheme` does once it runs, so a
 * dark page does not flash the day sky on load. Shared with Kalka Cloud's pages.
 */
export const THEME_BOOT = `(function(){var t=null;try{t=localStorage.getItem('kalka-theme')}catch(e){}var d=t==='dark'||(t!=='light'&&matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.dataset.theme=d?'dark':'light'})()`

function escapeHtml(text: string): string {
  return text.replace(/[<>&"]/g, (char) => `&#${char.charCodeAt(0)};`)
}

/** The console: one page drawn by src/console/console.js with the console kit. */
export function consolePage(serverName: string): string {
  // A `</` inside the embedded script or style would end its element early.
  const safe = (text: string) => text.replaceAll('</', '<\\/')
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="color-scheme" content="light dark">
<script>${THEME_BOOT}</script>
<title>${escapeHtml(serverName)}</title>
<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(ICON)}">
<link rel="preload" href="/assets/geist.woff2" as="font" type="font/woff2" crossorigin>
<style>${safe(KIT_CSS)}</style>
</head>
<body>
<div id="console"></div>
<script>${safe(ICONS_JS)}</script>
<script>${safe(FR_JS)}</script>
<script>${safe(KIT_JS)}</script>
<script>${safe(CONSOLE_JS)}</script>
</body>
</html>`
}

/**
 * The page a client link opens: drawn by src/console/client.js. `documentName` is null when the
 * link is off, and the page says so. `embed` draws it to sit inside another page (Notion, a site,
 * a doc): the screens alone, without comments or settings.
 */
export function clientPage(
  serverName: string,
  documentName: string | null,
  options: { embed?: boolean } = {}
): string {
  const safe = (text: string) => text.replaceAll('</', '<\\/')
  const title = documentName ?? serverName
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="color-scheme" content="light dark">
<title>${escapeHtml(title)}</title>
<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(ICON)}">
<link rel="preload" href="/assets/geist.woff2" as="font" type="font/woff2" crossorigin>
<style>${safe(CLIENT_CSS)}</style>
</head>
<body>
<div id="client" data-name="${escapeHtml(documentName ?? '')}" data-off="${documentName === null}" data-embed="${options.embed === true}"></div>
<script>${safe(CLIENT_JS)}</script>
</body>
</html>`
}
