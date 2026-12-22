import type { Component } from 'vue'

/**
 * A story's `render`: a template over the components it names. The template reads the story's
 * controls as `args`, next to whatever `state` returns for it.
 */
export function stage<Args = unknown>(
  components: Record<string, Component>,
  template: string,
  state?: (args: Args) => Record<string, unknown>
) {
  return (args: Args) => ({
    components,
    template,
    setup: () => ({ args, ...state?.(args) })
  })
}
