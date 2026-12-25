import * as v from 'valibot'

/**
 * An arrow from one screen of a page to another, which says how a site or an app fits together.
 * It is a note on the canvas: no click follows it, and no export writes it.
 */
export interface ScreenArrow {
  id: string
  /** The screens it leaves and reaches. */
  from: string
  to: string
  /** What leads from one to the other, such as "Sign in". */
  label?: string
}

export const MAX_ARROW_LABEL = 80

const layerId = v.pipe(v.string(), v.nonEmpty(), v.maxLength(64))

const arrowSchema: v.GenericSchema<unknown, ScreenArrow> = v.object({
  id: layerId,
  from: layerId,
  to: layerId,
  label: v.optional(v.pipe(v.string(), v.maxLength(MAX_ARROW_LABEL)))
})

/** Stored arrows, from a file: one that can't be read is left out, and an id counts once. */
export const screenArrowsSchema: v.GenericSchema<unknown, ScreenArrow[]> = v.pipe(
  v.array(v.fallback(v.nullable(arrowSchema), null)),
  v.transform((stored) => {
    const arrows = new Map<string, ScreenArrow>()
    for (const arrow of stored) if (arrow && !arrows.has(arrow.id)) arrows.set(arrow.id, arrow)
    return [...arrows.values()]
  })
)
