// The page's style sheets as text, in the order they apply.
import { hiddenText } from '../hidden-sheets'

/** One sheet, or a part of one, and where the addresses in it start from. */
export interface SheetText {
  css: string
  base: string
  /** What it takes for the sheet to apply, such as `(min-width: 600px)`. */
  media: string
  /** The cascade layer it was brought in; null outside any. */
  layer: string | null
}

const IMPORT = /@import\b/i

function rulesOf(sheet: CSSStyleSheet): CSSRule[] | null {
  try {
    return [...sheet.cssRules]
  } catch {
    // A style sheet from another site hides its rules.
    return null
  }
}

/** The text the browser read the sheet from; null where a script changed the rules since. */
async function writtenText(
  sheet: CSSStyleSheet,
  rules: readonly CSSRule[]
): Promise<string | null> {
  const { ownerNode, href } = sheet
  let css: string | null = null
  if (ownerNode instanceof HTMLStyleElement) css = ownerNode.textContent
  else if (href)
    css = await fetch(href, { credentials: 'omit', cache: 'force-cache' })
      .then(async (response) => (response.ok ? await response.text() : null))
      .catch(() => null)
  if (!css) return null
  const again = new CSSStyleSheet()
  again.replaceSync(css)
  const own = rules.filter((rule) => !(rule instanceof CSSImportRule))
  return again.cssRules.length === own.length ? css : null
}

async function textsOf(
  sheet: CSSStyleSheet,
  within: Pick<SheetText, 'media' | 'layer'>
): Promise<SheetText[]> {
  const base = sheet.href ?? document.baseURI
  const rules = rulesOf(sheet)
  if (!rules) {
    const css = hiddenText(sheet.href)
    // What it says is then written on the elements it styles, as far as they show it now.
    if (css === null)
      console.warn(`Kalka Snapshot cannot read the rules of ${sheet.href ?? 'a style sheet'}.`)
    return css === null ? [] : [{ css, base, ...within }]
  }
  const brought = await Promise.all(
    rules.map(async (rule) => {
      if (!(rule instanceof CSSImportRule) || !rule.styleSheet) return []
      const queries = [within.media, rule.media.mediaText]
      const media = queries.filter((query) => query !== '').join(' and ')
      const layer = [within.layer, rule.layerName].filter((name) => name !== null).join('.')
      const isLayered = within.layer !== null || rule.layerName !== null
      return textsOf(rule.styleSheet, { media, layer: isLayered ? layer : null })
    })
  )
  const css =
    (await writtenText(sheet, rules)) ??
    rules.flatMap((rule) => (IMPORT.test(rule.cssText) ? [] : rule.cssText)).join('\n')
  return [...brought.flat(), { css, base, ...within }]
}

export async function pageSheets(): Promise<SheetText[]> {
  const sheets = [...document.styleSheets, ...document.adoptedStyleSheets]
  const texts = await Promise.all(
    sheets
      .filter(({ disabled }) => !disabled)
      .map((sheet) => textsOf(sheet, { media: sheet.media.mediaText, layer: null }))
  )
  return texts.flat()
}
