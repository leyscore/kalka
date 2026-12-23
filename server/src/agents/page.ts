import { AUTHORIZE_JS, ICONS_JS, KIT_CSS, KIT_JS } from '../console/bundle'
import { LANGUAGE_BOOT, THEME_BOOT } from '../page'

/** What the consent page shows: the request to approve, or why there is none. */
export type AuthorizeRequest =
  | {
      clientId: string
      clientName: string
      redirectUri: string
      codeChallenge: string
      state?: string
      resource?: string
    }
  | { error: string }

function escapeHtml(text: string): string {
  return text.replace(/[<>&"]/g, (char) => `&#${char.charCodeAt(0)};`)
}

/**
 * The page an agent sends a member to: sign in if needed, then allow or deny. Drawn by
 * src/console/authorize.js with the console kit; it shares the console's session.
 */
export function authorizePage(serverName: string, serverUrl: string, request: AuthorizeRequest): Response {
  // A `</` inside the embedded script or style would end its element early; the request, which
  // carries the agent's own name, has every `<` escaped.
  const safe = (text: string) => text.replaceAll('</', '<\\/')
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="color-scheme" content="light dark">
<script>${THEME_BOOT}</script>
<title>${escapeHtml(serverName)}</title>
<link rel="preload" href="/assets/geist.woff2" as="font" type="font/woff2" crossorigin>
<style>${safe(KIT_CSS)}</style>
</head>
<body>
<div id="console"></div>
<script>window.KALKA_AUTHORIZE=${JSON.stringify({ serverName, serverUrl, ...request }).replaceAll('<', '\\u003c')}</script>
<script>${safe(ICONS_JS)}</script>
<script>${LANGUAGE_BOOT}</script>
<script>${safe(KIT_JS)}</script>
<script>${safe(AUTHORIZE_JS)}</script>
</body>
</html>`
  return new Response(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      // `form-action` stays open: the page sends the member back to the agent's own address.
      'Content-Security-Policy':
        "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data:; font-src 'self'; frame-ancestors 'none'",
      'Referrer-Policy': 'no-referrer'
    }
  })
}
