/**
 * The CSS object model in plain JavaScript, for where there is no browser. Its objects are the
 * browser's own for all this package asks of them, so they go by the same types.
 */
declare module '@acemir/cssom' {
  type Constructor<Class extends { prototype: unknown }> = new () => Class['prototype']
  export const CSSStyleSheet: Constructor<typeof globalThis.CSSStyleSheet>
  export const CSSFontFaceRule: Constructor<typeof globalThis.CSSFontFaceRule>
  /** Only its lists differ: they are arrays. */
  export function parse(css: string): { cssRules: CSSRule[] }
}
