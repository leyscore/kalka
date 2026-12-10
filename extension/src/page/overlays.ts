// What a page opened from its link shows over itself is not the page: a cookie or consent
// banner, a newsletter or promotion pop-up, a chat bubble, a bar pinned to the bottom of the
// screen, and the dimmed backdrop behind a modal. `clearOverlays` takes them out before the page
// is copied, and gives the page back the scrolling they lock, so Open from a URL brings in the
// page itself. Known consent managers and chat widgets are named; everything else is read from
// how the element sits on the screen. Nothing that holds the page's own content (its `main`, or
// most of its text) is ever taken out, and a bar pinned to the top, the site's own header, stays.

/** Consent managers and chat widgets, by the elements they add to a page. */
const KNOWN_OVERLAYS = [
  // OneTrust
  '#onetrust-consent-sdk',
  '#onetrust-banner-sdk',
  '.onetrust-pc-dark-filter',
  // Cookiebot
  '#CybotCookiebotDialog',
  '#CybotCookiebotDialogBodyUnderlay',
  // Didomi
  '#didomi-host',
  '.didomi-popup-backdrop',
  // Axeptio
  '#axeptio_overlay',
  '#axeptio_main_button',
  // Usercentrics
  '#usercentrics-root',
  '#usercentrics-cmp-ui',
  // Quantcast
  '#qc-cmp2-container',
  '.qc-cmp2-container',
  // TrustArc
  '#truste-consent-track',
  '#consent_blackbar',
  '.truste_overlay',
  '.truste_box_overlay',
  // Osano
  '.osano-cm-window',
  // CookieYes
  '.cky-consent-container',
  '.cky-overlay',
  '.cky-modal',
  '#cookie-law-info-bar',
  // Iubenda
  '#iubenda-cs-banner',
  // Termly
  '#termly-code-snippet-support',
  // Klaro
  '#klaro',
  '.klaro',
  // tarteaucitron
  '#tarteaucitronRoot',
  // Sourcepoint
  '[id^="sp_message_container"]',
  // Google Funding Choices
  '.fc-consent-root',
  // Intercom
  '#intercom-container',
  '#intercom-frame',
  '.intercom-lightweight-app',
  // Crisp
  '#crisp-chatbox',
  '.crisp-client',
  // Drift
  '#drift-widget',
  '#drift-frame-controller',
  '#drift-frame-chat',
  // HubSpot
  '#hubspot-messages-iframe-container'
].join(',')

/** The hosts consent managers serve their frames from. */
const CONSENT_FRAME = /consent|cookiebot|privacy-mgmt|sourcepoint|fundingchoices|trustarc|cmp\./i
/** Names a consent banner goes by in its id, class or label. */
const CONSENT_NAME = /cookie|consent|gdpr|rgpd|(?:^|[^a-z])cmp(?:[^a-z]|$)/i
/** What a consent banner says. */
const CONSENT_TEXT =
  /\bcookies?\b|\bconsent|\bgdpr\b|\brgpd\b|\btracking technologies\b|\byour privacy\b|\bprivacy (?:settings|preferences|choices)\b/i
/** A banner says what it has to in a few sentences: longer text is the page's. */
const MAX_BANNER_TEXT = 2_000
/** An element holding this share of the page's text is the page, whatever it looks like. */
const PAGE_TEXT_SHARE = 0.4
/** A stacking level from which a fixed element covers the page rather than sitting behind it. */
const OVER_PAGE_Z = 10

/** What `clearOverlays` took out, and whether it gave the page its scrolling back. */
export interface ClearedOverlays {
  removed: number
  unlocked: boolean
}

function zIndex(style: CSSStyleDeclaration): number {
  const value = Number.parseInt(style.zIndex, 10)
  return Number.isNaN(value) ? 0 : value
}

/** The alpha of a computed color, 0 for a transparent one. */
function alpha(color: string): number {
  if (color === 'transparent') return 0
  const inside = /\(([^)]*)\)/.exec(color)?.[1]
  if (!inside) return 1
  const slash = inside.split('/')
  const last = slash.length > 1 ? slash[1] : inside.split(',')[3]
  if (last === undefined) return 1
  const value = Number.parseFloat(last)
  if (Number.isNaN(value)) return 1
  return last.trim().endsWith('%') ? value / 100 : value
}

function shows(element: Element, style: CSSStyleDeclaration): boolean {
  if (style.display === 'none' || style.visibility === 'hidden') return false
  if (Number.parseFloat(style.opacity) === 0) return false
  const box = element.getBoundingClientRect()
  return box.width > 0 && box.height > 0
}

function named(element: Element): string {
  const className = element.getAttribute('class') ?? ''
  return `${element.id} ${className} ${element.getAttribute('aria-label') ?? ''}`
}

function isDialog(element: Element): boolean {
  if (element instanceof HTMLDialogElement && element.open) return true
  const role = element.getAttribute('role')
  return (
    role === 'dialog' || role === 'alertdialog' || element.getAttribute('aria-modal') === 'true'
  )
}

/** A banner or dialog about cookies and consent, by its name, its text or the frame it holds. */
function aboutConsent(element: Element): boolean {
  if (CONSENT_NAME.test(named(element))) return true
  const text = element.textContent ?? ''
  if (text.length <= MAX_BANNER_TEXT && CONSENT_TEXT.test(text)) return true
  return Array.from(element.querySelectorAll('iframe')).some((frame) =>
    CONSENT_FRAME.test(frame.src)
  )
}

/** A bar pinned to the top of the screen that holds the site's header or navigation. */
function isHeader(element: Element): boolean {
  const box = element.getBoundingClientRect()
  if (box.top > 2 || box.height > window.innerHeight * 0.3) return false
  return (
    element.matches('header, nav, [role="banner"], [role="navigation"]') ||
    element.querySelector('header, nav, [role="banner"], [role="navigation"]') !== null
  )
}

/** Whether taking `element` out would take the page with it. */
function holdsThePage(element: Element, main: Element | null, pageText: number): boolean {
  if (element === document.body || element === document.documentElement) return true
  if (main && element.contains(main)) return true
  if (element.matches('main, [role="main"]')) return true
  const text = element.textContent?.length ?? 0
  return pageText > MAX_BANNER_TEXT && text > pageText * PAGE_TEXT_SHARE
}

/**
 * Whether a fixed element covers the page rather than belonging to it: a backdrop over the whole
 * screen, or a bar or bubble pinned to the lower half of it. A bar pinned to the top is the
 * site's header and stays, as do fixed elements behind the page or that let clicks through
 * (backgrounds drawn behind the content).
 */
function coversThePage(element: Element, style: CSSStyleDeclaration): boolean {
  const box = element.getBoundingClientRect()
  const width = window.innerWidth
  const height = window.innerHeight
  const z = zIndex(style)
  if (z < 0 || style.pointerEvents === 'none') return false
  const wholeScreen = box.width >= width * 0.9 && box.height >= height * 0.9
  if (wholeScreen) {
    // A backdrop dims the page or blurs it; a full-screen fixed element above it all is a modal.
    const dims = alpha(style.backgroundColor) > 0 && alpha(style.backgroundColor) < 1
    const blurs = style.backdropFilter !== 'none' && style.backdropFilter !== ''
    return dims || blurs || z >= OVER_PAGE_Z
  }
  // Pinned to the lower half: a cookie bar, an app banner, a chat bubble, a back-to-top button.
  return box.top >= height * 0.5
}

/** Gives the page back the scrolling a modal or banner locked on the root and the body. */
function unlockScrolling(): boolean {
  let unlocked = false
  for (const element of [document.documentElement, document.body]) {
    const style = getComputedStyle(element)
    if (style.overflowY === 'hidden' || style.overflowY === 'clip') {
      element.style.setProperty('overflow-y', 'visible', 'important')
      unlocked = true
    }
    // A body pinned in place, moved up by how far the page was scrolled, keeps its spot.
    if (element === document.body && style.position === 'fixed') {
      for (const [property, value] of [
        ['position', 'static'],
        ['top', 'auto'],
        ['left', 'auto'],
        ['right', 'auto'],
        ['bottom', 'auto']
      ] as const)
        element.style.setProperty(property, value, 'important')
      unlocked = true
    }
  }
  return unlocked
}

/** Whether `element` is laid over the page rather than part of it. */
function overlay(element: Element, main: Element | null, pageText: number): boolean {
  const style = getComputedStyle(element)
  const pinned = style.position === 'fixed' || style.position === 'sticky'
  const dialog = isDialog(element)
  if (!pinned && !dialog) return false
  if (!shows(element, style) || holdsThePage(element, main, pageText)) return false
  if (dialog) return true
  if (aboutConsent(element)) {
    // A header that links to a cookie or privacy page is still the header.
    const header = style.position === 'sticky' || isHeader(element)
    return !header || CONSENT_NAME.test(named(element))
  }
  return style.position === 'fixed' && coversThePage(element, style)
}

/**
 * Takes out what covers the page (consent banners and their frames, modals and their backdrops,
 * chat widgets, bars pinned to the bottom of the screen) and undoes the scroll lock they set.
 * Run it with the page scrolled to the top, as the screen's own boxes decide what is pinned where.
 */
export function clearOverlays(): ClearedOverlays {
  const body = document.body
  if (!body) return { removed: 0, unlocked: false }
  const main = document.querySelector('main, [role="main"]')
  const pageText = body.textContent?.length ?? 0
  const doomed = new Set<Element>()

  for (const element of document.querySelectorAll(KNOWN_OVERLAYS)) {
    if (!holdsThePage(element, main, pageText)) doomed.add(element)
  }
  for (const frame of document.querySelectorAll('iframe')) {
    if (CONSENT_FRAME.test(frame.src)) doomed.add(frame)
  }

  for (const element of body.querySelectorAll('*')) {
    if (!doomed.has(element) && overlay(element, main, pageText)) doomed.add(element)
  }

  let removed = 0
  for (const element of doomed) {
    // Taken out with an ancestor already.
    if (!element.isConnected) continue
    element.remove()
    removed++
  }
  return { removed, unlocked: unlockScrolling() }
}
