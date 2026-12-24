import pointerCursorSVG from '#vue/shared/assets/pointer-cursor.svg?raw'
import resizeCursorSVG from '#vue/shared/assets/resize-cursor.svg?raw'
import rotateCursorSVG from '#vue/shared/assets/rotate-cursor.svg?raw'

/** The arrow over the canvas, the same on every system, its tip on the point it shows. */
export const POINTER_CURSOR = `url("data:image/svg+xml,${encodeURIComponent(pointerCursorSVG)}") 4 4, default`

/**
 * A CSS cursor drawn from an SVG and turned by whole degrees about `pivot`. Pointer moves over a
 * handle ask for the same few angles again and again, so each is drawn once.
 */
function turningCursor(svg: string, pivot: number, pivotY = pivot) {
  const drawn = new Map<number, string>()
  return (angle: number): string => {
    const degrees = ((Math.round(angle) % 360) + 360) % 360
    const known = drawn.get(degrees)
    if (known) return known
    const turn = `translate(${pivot} ${pivotY}) rotate(${degrees}) translate(-${pivot} -${pivotY})`
    const turned = svg
      .replace('<path', `<g transform='${turn}'><path`)
      .replace('</svg>', '</g></svg>')
    const cursor = `url("data:image/svg+xml,${encodeURIComponent(turned)}") 12 12, auto`
    drawn.set(degrees, cursor)
    return cursor
  }
}

/** The double arrow over a resize handle, along the way it resizes. */
export const resizeCursor = turningCursor(resizeCursorSVG, 512)

/** The bent arrow just outside a corner, which rotates the layer. */
export const rotateCursor = turningCursor(rotateCursorSVG, 1002, 2110)
