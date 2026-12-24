import { useLocalStorage } from '@vueuse/core'

/**
 * Whether the canvas draws the artboards that rest on one surface, which keeps a page of
 * thousands of them fluid. `localStorage['kalka:one-surface']` set to `off` gives each its own
 * element again, read as a document's canvas opens.
 */
export function drawsOnOneSurface(): boolean {
  const setting = useLocalStorage('kalka:one-surface', 'on', { writeDefaults: false })
  return setting.value !== 'off'
}
