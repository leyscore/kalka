import { mapValues } from 'es-toolkit/object'
import type { ClassValue } from 'tailwind-variants'
import { computed, normalizeClass, type ComputedRef, type HTMLAttributes } from 'vue'

/**
 * One part of a themed component, as a `tv()` theme with slots returns it once its variants are
 * chosen: called with extra classes, it gives back the merged class list.
 */
type SlotStyle = (extra?: { class?: ClassValue }) => string

export type SlotStyles = Record<string, SlotStyle>

/** The `ui` prop of a themed component: extra classes for any part its theme names. */
export type ThemeUI<Theme extends { slots: Record<string, unknown> }> = Partial<
  Record<Extract<keyof Theme['slots'], string>, string>
>

/** What a themed component takes to be restyled: classes for its outer part, or for any by name. */
export interface Restyled<Theme extends { slots: Record<string, unknown> }> {
  class?: HTMLAttributes['class']
  ui?: ThemeUI<Theme>
}

/** Extra classes for the parts of an already resolved theme. */
export type SlotOverrides<Styles extends SlotStyles> = Partial<Record<keyof Styles, ClassValue>>

export type SlotClasses<Styles extends SlotStyles> = { readonly [Slot in keyof Styles]: string }

/** The component's own `class` attribute and the part, usually its outer element, that takes it. */
export interface OwnClass<Styles extends SlotStyles> {
  slot: keyof Styles
  class: unknown
}

/**
 * The finished class list of every part: the theme's classes, then the caller's `ui` override
 * for that part, then the component's own `class` on the part that takes it. Tailwind Merge runs
 * once per part, so a later class wins over a conflicting earlier one.
 */
export function slotClasses<Styles extends SlotStyles>(
  styles: Styles,
  ui?: SlotOverrides<Styles>,
  own?: OwnClass<Styles>
): SlotClasses<Styles> {
  return mapValues(styles, (style, slot) => {
    const extra: ClassValue[] = [ui?.[slot]]
    if (own?.slot === slot) extra.push(normalizeClass(own.class))
    return style({ class: extra })
  })
}

/**
 * `slotClasses` kept up to date: the getters read props, so a change of variant, override or
 * class recomputes the parts. Templates bind a part directly, `:class="classes.trigger"`.
 */
export function useSlotClasses<Styles extends SlotStyles>(
  styles: () => Styles,
  ui: () => SlotOverrides<Styles> | undefined,
  own?: () => OwnClass<Styles>
): ComputedRef<SlotClasses<Styles>> {
  return computed(() => slotClasses(styles(), ui(), own?.()))
}
