import { shallowRef } from 'vue'

/**
 * Where the pictures an agent asks about show in large: over the canvas, while the editor has one
 * on screen. Without it, on a phone for instance, they stay in the chat.
 */
export const pictureBoardHost = shallowRef<HTMLElement | null>(null)
