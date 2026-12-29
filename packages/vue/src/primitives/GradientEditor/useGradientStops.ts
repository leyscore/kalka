import { clamp } from 'es-toolkit/math'
import { computed, ref, type Ref } from 'vue'

import type { Fill, GradientFocus, GradientSpread, GradientStop } from '@kalka/scene-graph'
import { colorToCSS } from '@kalka/scene-graph/color'
import { DEFAULT_GRADIENT_TRANSFORM, type GradientFillType } from '@kalka/scene-graph/gradient'
import type { Color } from '@kalka/scene-graph/primitives'

import { readTypedColor } from '#vue/controls/color-model/typed'
import { optionsOf } from '#vue/shared/options'

const SUBTYPES = optionsOf<GradientFillType>({
  GRADIENT_LINEAR: 'Linear',
  GRADIENT_RADIAL: 'Radial',
  GRADIENT_ANGULAR: 'Angular',
  GRADIENT_DIAMOND: 'Diamond'
})

/** A gradient cannot have fewer stops. */
const MIN_STOPS = 2

const fraction = (percent: number) => clamp(percent / 100, 0, 1)

/**
 * The stops of a gradient fill and the edits of them. Each edit hands `onUpdate` a new fill; the
 * selected stop is kept in `activeStopIndex`, which an owner can share with other views of it.
 */
export function useGradientStops(
  fill: Ref<Fill>,
  onUpdate: (fill: Fill) => void,
  activeStopIndex: Ref<number> = ref(0)
) {
  const stops = computed(() => fill.value.gradientStops ?? [])
  /** The selected stop's index, held inside a list that may have lost stops since. */
  const activeIndex = () => Math.min(activeStopIndex.value, stops.value.length - 1)
  const activeColor = computed(() => stops.value.at(activeIndex())?.color ?? fill.value.color)
  const barBackground = computed(() => {
    if (stops.value.length === 0) return ''
    const list = stops.value.map(({ color, position }) => `${colorToCSS(color)} ${position * 100}%`)
    return `linear-gradient(to right, ${list.join(', ')})`
  })

  const setStops = (gradientStops: GradientStop[]) => onUpdate({ ...fill.value, gradientStops })

  function changeStop(index: number, change: (stop: GradientStop) => Partial<GradientStop>) {
    setStops(stops.value.map((stop, i) => (i === index ? { ...stop, ...change(stop) } : stop)))
  }

  function selectStop(index: number) {
    activeStopIndex.value = index
  }

  /** Adds a stop halfway between the last two, in the selected stop's color, and selects it. */
  function addStop() {
    const before = stops.value.at(-2)
    const last = stops.value.at(-1)
    const position = before && last ? (before.position + last.position) / 2 : 0.5
    const added: GradientStop = { color: { ...activeColor.value }, position }
    const next = [...stops.value, added].sort((a, b) => a.position - b.position)
    selectStop(next.findIndex((stop) => stop.position === position))
    setStops(next)
  }

  function removeStop(index: number) {
    const left = stops.value.length - 1
    if (left < MIN_STOPS) return
    setStops(stops.value.filter((_, i) => i !== index))
    selectStop(Math.min(activeStopIndex.value, left - 1))
  }

  /** Changes the gradient's shape. Its transform stays, as in Figma: a radial one grows from the line. */
  function setSubtype(type: GradientFillType) {
    if (type === fill.value.type) return
    const gradientTransform = fill.value.gradientTransform ?? { ...DEFAULT_GRADIENT_TRANSFORM }
    onUpdate({ ...fill.value, type, gradientTransform })
  }

  const setSpread = (gradientSpread: GradientSpread) => onUpdate({ ...fill.value, gradientSpread })

  /** Moves or resizes the circle that a radial gradient starts from. */
  function setFocus(change: Partial<GradientFocus>) {
    const { gradientFocus } = fill.value
    if (gradientFocus) onUpdate({ ...fill.value, gradientFocus: { ...gradientFocus, ...change } })
  }

  const updateActiveColor = (color: Color) => changeStop(activeIndex(), () => ({ color }))

  return {
    activeStopIndex,
    stops,
    subtype: computed(() => fill.value.type as GradientFillType),
    subtypes: SUBTYPES,
    activeColor,
    barBackground,
    setSubtype,
    setSpread,
    setFocus,
    selectStop,
    addStop,
    removeStop,
    updateStopPosition: (index: number, percent: number) =>
      changeStop(index, () => ({ position: fraction(percent) })),
    /** Selects the stop, and gives it the color typed in its hex field if the text is a new one. */
    updateStopColor(index: number, text: string) {
      selectStop(index)
      const current = stops.value.at(index)?.color
      const color = current && readTypedColor(text, current)
      if (color) changeStop(index, () => ({ color }))
    },
    updateStopOpacity: (index: number, percent: number) =>
      changeStop(index, ({ color }) => ({ color: { ...color, a: fraction(percent) } })),
    updateActiveColor,
    /** Moves a stop to a fraction of the bar, as the pointer drags it. */
    dragStop: (index: number, position: number) => changeStop(index, () => ({ position }))
  }
}
