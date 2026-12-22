/**
 * A page without the addresses of what it would load from other sites. The frames that show and
 * measure pages load nothing, and a browser still looks for each file in vain and says so.
 */

const REMOTE = /^\s*(?:https?:)?\/\//i
const FONT_FACE = /@font-face\s*\{[^}]*\}/gi
const REMOTE_IMPORT = /@import\s+(?:url\(\s*)?["']?(?:https?:)?\/\/[^"')]+["']?\s*\)?[^;]*;/gi
const REMOTE_URL = /url\(\s*["']?(?:https?:)?\/\/(?:"[^"]*"|[^)"'])*["']?\s*\)/gi
/** Loads as an empty picture, so the rest of the declaration holds. */
const NOTHING = 'url("data:,")'

const LOADING_ATTRIBUTES = ['src', 'srcset', 'poster', 'href', 'xlink:href']
const LOADING_TAGS = 'img,video,audio,source,track,input,image,feImage,use'

export function offlineCSS(css: string): string {
  if (!css.includes('//')) return css
  return css
    .replace(REMOTE_IMPORT, '')
    .replace(FONT_FACE, (rule) => (rule.search(REMOTE_URL) === -1 ? rule : ''))
    .replace(REMOTE_URL, NOTHING)
}

/** Takes the addresses out of the elements of a page that is not shown yet. */
export function takeOffline(page: ParentNode): void {
  for (const element of page.querySelectorAll(LOADING_TAGS))
    for (const name of LOADING_ATTRIBUTES)
      if (REMOTE.test(element.getAttribute(name) ?? '')) element.removeAttribute(name)
  for (const element of page.querySelectorAll('[style*="//"]')) {
    const style = element.getAttribute('style') ?? ''
    element.setAttribute('style', offlineCSS(style))
  }
}
