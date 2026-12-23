import { useLocalStorage } from '@vueuse/core'

/**
 * Whether the canvas draws the artboards that rest on one surface. On trial, so off unless
 * `localStorage['kalka:one-surface']` is `on`, read as a document's canvas opens.
 */
export function drawsOnOneSurface(): boolean {
  const setting = useLocalStorage('kalka:one-surface', 'off', { writeDefaults: false })
  return setting.value === 'on'
}
