import { defineComponent, h, type Component } from 'vue'

/**
 * Renders a component in a box of the chat's width and color, bound to the story's args. The
 * classes are written out in the story, where Tailwind finds them.
 */
export function framed(component: Component, box: string) {
  return (args: object) =>
    defineComponent({
      setup: () => () => h('div', { class: box }, h(component, { ...args }))
    })
}
