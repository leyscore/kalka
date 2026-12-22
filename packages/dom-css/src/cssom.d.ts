/**
 * The CSS object model in plain JavaScript, for where there is no browser. Its objects are the
 * browser's own for all this package asks of them, so they go by the same types.
 */
declare module '@acemir/cssom' {
  type Constructor<Class extends { prototype: unknown }> = new () => Class['prototype']
  /** A sheet, which says its rules as text when it is made a string. */
  export const CSSStyleSheet: new () => globalThis.CSSStyleSheet & { toString(): string }
  export const CSSFontFaceRule: Constructor<typeof globalThis.CSSFontFaceRule>
  /** Only its lists differ: they are arrays. */
  export function parse(css: string): { cssRules: CSSRule[] }
}
