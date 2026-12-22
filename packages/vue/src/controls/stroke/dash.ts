import type { Stroke } from '@kalka/scene-graph'

type Dashed = Pick<Stroke, 'dashPattern'>

/** The dash and the gap a stroke repeats, or those it would start with while it is solid. */
export function dashState(stroke: Stroke | undefined) {
  const [dash, gap = dash] = stroke?.dashPattern ?? []
  // A list may be empty, whatever its type says.
  return stroke?.dashPattern?.length ? { dash, gap, on: true } : { dash: 6, gap: 6, on: false }
}

const pattern = (dash: number, gap: number): Dashed => ({ dashPattern: [dash, gap] })

export function toggleDash(stroke: Stroke | undefined): Dashed {
  const { dash, gap, on } = dashState(stroke)
  return on ? { dashPattern: [] } : pattern(Math.max(dash, 1), Math.max(gap, 1))
}

export function setDash(stroke: Stroke | undefined, value: number): Dashed {
  return pattern(Math.max(1, value), dashState(stroke).gap)
}

export function setGap(stroke: Stroke | undefined, value: number): Dashed {
  return pattern(dashState(stroke).dash, Math.max(1, value))
}
