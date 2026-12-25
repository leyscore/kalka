import { CLIENT_CSS, CLIENT_JS, CONSOLE_JS, ICONS_JS, KIT_CSS, KIT_JS, STOPPED_JS, TEXTS_JS, TEXTS_VERSION } from './console/bundle'
import type { SignInStop } from './ee/types'

/** The Kalka K on its blue tile, for the browser tab. */
const ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="22" fill="#2F5BEA"/><svg x="14" y="14" width="72" height="72" viewBox="14 14 72 72"><rect x="14" y="14" width="22" height="72" fill="#EFEFEC"/><path d="M40 50 L86 14 L86 50 Z" fill="#EFEFEC"/><path d="M40 50 A46 36 0 0 0 86 86 L86 50 Z" fill="#EFEFEC"/></svg></svg>`

/**
 * Sets the theme before the first paint, as the console kit's `applyTheme` does once it runs, so a
 * dark page does not flash the day sky on load. Shared with Kalka Cloud's pages.
 */
export const THEME_BOOT = `(function(){var t=null;try{t=localStorage.getItem('kalka-theme')}catch(e){}var d=t==='dark'||(t!=='light'&&matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.dataset.theme=d?'dark':'light'})()`

/**
 * Fetches the reader's language before the page's own scripts start, with the choice the console
 * kit makes: the one kept, else the first of the browser's that we have. English needs no file.
 */
export const LANGUAGE_BOOT = `(function(){var have=${JSON.stringify(Object.keys(TEXTS_JS))},kept=null;window.KALKA_LANGUAGES=have;try{kept=localStorage.getItem('kalka-language')}catch(e){}var all=['en'].concat(have);var id=all.indexOf(kept)>-1?kept:(navigator.languages||[navigator.language||'en']).map(function(tag){return tag.slice(0,2).toLowerCase()}).find(function(tag){return all.indexOf(tag)>-1});if(have.indexOf(id)>-1)document.write('<script src="/assets/console-'+id+'.js?v=${TEXTS_VERSION}"><\\/script>')})()`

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
<script>${LANGUAGE_BOOT}</script>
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

/** What the member reads for each reason, translated by the page (src/console/<language>.json). */
const SIGN_IN_STOPS: Record<SignInStop, string> = {
  malformed: 'This sign-in link is malformed. Start again from Kalka.',
  elsewhere: 'This sign-in was started in another browser, or has expired. Start again from Kalka.',
  expired: 'This sign-in expired or was already used. Start again from Kalka.',
  return: 'This sign-in was not started from Kalka or an allowed address (KALKA_APP_ORIGINS).'
}

/**
 * The page a browser sign-in stops on, drawn with the console kit so it reads in the member's
 * language. A `problem` comes from the enterprise module and is shown as it is.
 */
export function signInStoppedPage(reason: SignInStop | { problem: string }): Response {
  const message = typeof reason === 'string' ? SIGN_IN_STOPS[reason] : reason.problem
  const safe = (text: string) => text.replaceAll('</', '<\\/')
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="color-scheme" content="light dark">
<script>${THEME_BOOT}</script>
<title>Kalka</title>
<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(ICON)}">
<link rel="preload" href="/assets/geist.woff2" as="font" type="font/woff2" crossorigin>
<style>${safe(KIT_CSS)}</style>
</head>
<body>
<div id="console"><h1>Sign-in stopped</h1><p>${escapeHtml(message)}</p></div>
<script>window.KALKA_SIGN_IN=${JSON.stringify({ message }).replaceAll('<', '\\u003c')}</script>
<script>${safe(ICONS_JS)}</script>
<script>${LANGUAGE_BOOT}</script>
<script>${safe(KIT_JS)}</script>
<script>${safe(STOPPED_JS)}</script>
</body>
</html>`
  return new Response(html, {
    status: 400,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy':
        "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data:; font-src 'self'; frame-ancestors 'none'",
      'Referrer-Policy': 'no-referrer'
    }
  })
}
