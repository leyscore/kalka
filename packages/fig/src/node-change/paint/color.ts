import type { Color } from '@kalka/scene-graph/primitives'

/** A color as records hold it: its four channels and nothing else, opaque unless it says so. */
export function safeColor(color: Color | Omit<Color, 'a'>): Color {
  const { r, g, b } = color
  return { r, g, b, a: 'a' in color ? color.a : 1 }
}

/** A record's color, whose channels may be missing: opaque black where it says nothing. */
export function sceneColor({ r = 0, g = 0, b = 0, a = 1 }: Partial<Color> = {}): Color {
  return { r, g, b, a }
}
