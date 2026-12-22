/**
 * Families the browser provides by keyword rather than by name. Written in quotes they name no
 * font at all, so they stay bare in CSS, and no font file stands behind them to load.
 */
const GENERIC_FONT_FAMILY =
  /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|math|emoji|fangsong|ui-[a-z-]+)$/i

/** Engine-specific spellings of `system-ui` that pages still write first in a system stack. */
const SYSTEM_FONT_ALIASES = /^(-apple-system|blinkmacsystemfont)$/i

/**
 * Whether the browser provides `family` by keyword, such as `sans-serif`, `system-ui` or
 * `-apple-system`: no font file stands behind it to load or to report missing.
 */
export function isGenericFontFamily(family: string): boolean {
  const name = family.trim()
  return GENERIC_FONT_FAMILY.test(name) || SYSTEM_FONT_ALIASES.test(name)
}

/**
 * The family a text layer keeps from a CSS `font-family` list: its first, unquoted. A system
 * stack's `-apple-system` or `BlinkMacSystemFont` is `system-ui`: kept as written, Chromium knows
 * neither, and the text fell back to the browser's default serif.
 */
export function fontFamilyFromCSS(value: string): string | undefined {
  const first = value
    .split(',')[0]
    ?.trim()
    .replace(/^(["'])(.*)\1$/, '$2')
    .trim()
  if (!first) return undefined
  if (SYSTEM_FONT_ALIASES.test(first)) return 'system-ui'
  return GENERIC_FONT_FAMILY.test(first) ? first.toLowerCase() : first
}
