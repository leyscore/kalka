/** Finds and changes the addresses in the text of a style sheet, its comments left alone. */

const COMMENT = String.raw`\/\*[\s\S]*?\*\/`
/** A quoted or bare address: one of three groups holds it. */
const ADDRESS = String.raw`(?:"([^"]*)"|'([^']*)'|([^"')\s][^)]*?))`
const URL_VALUE = String.raw`url\(\s*${ADDRESS}\s*\)`
const ANY_URL = new RegExp(`${COMMENT}|${URL_VALUE}`, 'gi')
/** The files of fonts and the sheets brought in are no pictures. */
const PICTURE_URL = new RegExp(
  String.raw`${COMMENT}|@font-face\s*\{[^}]*\}|@import\s+url\([^)]*\)|${URL_VALUE}`,
  'gi'
)
const IMPORT = new RegExp(
  String.raw`${COMMENT}|@import\s+(?:url\(\s*${ADDRESS}\s*\)|"([^"]*)"|'([^']*)')\s*([^;]*);`,
  'gi'
)
const FONT_FACE = new RegExp(String.raw`${COMMENT}|@font-face\s*\{([^}]*)\}`, 'gi')

/**
 * A style sheet with the address of each picture changed, or kept where `change` gives nothing;
 * those of font files too with `inFonts`.
 */
export function mapURLs(
  css: string,
  change: (address: string) => string | undefined,
  { inFonts = false } = {}
): string {
  return css.replace(
    inFonts ? ANY_URL : PICTURE_URL,
    (whole: string, double?: string, single?: string, bare?: string) => {
      const address = double ?? single ?? bare
      const changed = address === undefined ? undefined : change(address)
      return changed === undefined ? whole : `url("${changed}")`
    }
  )
}

/** A sheet another one brings in, and when it applies: `layer(base) screen`. */
export interface ImportedSheet {
  address: string
  condition: string
}

export function mapImports(
  css: string,
  change: (sheet: ImportedSheet) => string | undefined
): string {
  return css.replace(IMPORT, (whole: string, ...parts: (string | undefined)[]) => {
    const address = parts.slice(0, 5).find((part) => part !== undefined)
    if (address === undefined) return whole
    return change({ address, condition: parts[5]?.trim() ?? '' }) ?? whole
  })
}

/** What each group of a pattern holds in `text`; one that takes no part holds nothing. */
function groups(text: string, pattern: RegExp): readonly (string | undefined)[] {
  return pattern.exec(text) ?? []
}

/** The rules of a sheet brought in under `condition`, written out where its `@import` was. */
export function underCondition(css: string, condition: string): string {
  const [, layer, layerName, supports, media] = groups(
    condition,
    /^(layer(?:\(\s*([^)]*)\))?)?\s*(?:supports\(((?:[^()]|\([^()]*\))*)\))?\s*([\s\S]*)$/i
  )
  let rules = css
  if (media) rules = `@media ${media} {\n${rules}\n}`
  if (supports) {
    const query = supports.trim().startsWith('(') ? supports : `(${supports})`
    rules = `@supports ${query} {\n${rules}\n}`
  }
  if (layer) rules = `@layer ${layerName ?? ''} {\n${rules}\n}`
  return rules
}

/** An `@font-face` rule: the family it names, and where its file is. */
export interface FontFaceRule {
  family: string
  weight: string
  style: 'normal' | 'italic'
  unicodeRange?: string
  /** The files it may use, those browsers prefer first. */
  addresses: string[]
}

function descriptor(body: string, name: string): string | undefined {
  return new RegExp(String.raw`(?:^|[;\s])${name}\s*:\s*([^;]+)`, 'i').exec(body)?.[1].trim()
}

/** What stands for a font's file that is worth less the later it comes. */
const FORMATS = [/woff2/i, /woff/i, /truetype|opentype|\.(?:ttf|otf)/i]

function preference(source: string): number {
  const rank = FORMATS.findIndex((format) => format.test(source))
  return rank === -1 ? FORMATS.length : rank
}

/** The font faces a sheet declares. */
export function fontFaces(css: string): FontFaceRule[] {
  return [...css.matchAll(FONT_FACE)].flatMap(([, body]) => {
    const family = body && descriptor(body, 'font-family')?.replace(/^(['"])(.*)\1$/, '$2')
    if (!body || !family) return []
    // An address can hold the `;` that ends a declaration, so they are read from the whole rule.
    const sources = [...body.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)[^,;}]*/gi)]
      .map(([whole, ...addresses]: (string | undefined)[]) => ({
        whole: whole ?? '',
        address: addresses.find((it) => it !== undefined)
      }))
      .toSorted((a, b) => preference(a.whole) - preference(b.whole))
    const unicodeRange = descriptor(body, 'unicode-range')
    return {
      family,
      weight: (descriptor(body, 'font-weight') ?? '400')
        .replace(/\bnormal\b/i, '400')
        .replace(/\bbold\b/i, '700'),
      style: /italic|oblique/i.test(descriptor(body, 'font-style') ?? '') ? 'italic' : 'normal',
      ...(unicodeRange && { unicodeRange }),
      addresses: sources.flatMap(({ address }) => address?.trim() ?? [])
    }
  })
}

/** A sheet without its font faces, comments and imports: whether it says anything else. */
export function onlyDeclaresFonts(css: string): boolean {
  const left = css.replace(FONT_FACE, '').replace(IMPORT, '')
  return !left.includes('{')
}

/** Whether one of `characters` is in a `unicode-range`, or any may be, without one. */
export function rangeHolds(range: string | undefined, characters: ReadonlySet<number>): boolean {
  if (!range) return true
  return range.split(',').some((part) => {
    const [, from, to] = groups(part, /^\s*U\+([0-9A-F?]+)(?:-([0-9A-F]+))?\s*$/i)
    if (!from) return false
    const first = Number.parseInt(from.replaceAll('?', '0'), 16)
    const last = Number.parseInt(to ?? from.replaceAll('?', 'F'), 16)
    for (const character of characters) if (character >= first && character <= last) return true
    return false
  })
}
