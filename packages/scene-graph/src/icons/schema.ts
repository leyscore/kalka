import * as v from 'valibot'

/** Names as Iconify writes them: the set, a colon, the icon. */
export const ICON_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*:[a-z0-9]+(?:[-_][a-z0-9]+)*$/

export const iconSchema = v.object({
  name: v.pipe(v.string(), v.regex(ICON_NAME)),
  /** What `iconGlyph` gave when the icon was placed, to compare with what it gives now. */
  glyph: v.optional(v.string())
})

/** What a frame remembers of the icon in it. */
export type Icon = v.InferOutput<typeof iconSchema>

export const ICON_PAINTS = ['fill', 'stroke'] as const
export type IconPaint = (typeof ICON_PAINTS)[number]

export const iconTintSchema = v.pipe(v.array(v.picklist(ICON_PAINTS)), v.minLength(1))
