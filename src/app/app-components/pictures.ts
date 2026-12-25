import { shallowReactive } from 'vue'

import { native, type AppComponent } from './native'
import { onProjectRefreshed, openedProject } from './project'
import { sampleProps } from './samples'

/** What a tile shows of a component: its picture, or why it has none. */
export type ComponentPicture =
  | { source: string; width: number; height: number }
  | { failed: string }

const pictures = shallowReactive(new Map<string, ComponentPicture>())
/** Pictures taken before files of the app last changed, shown until new ones are there. */
const stale = new Set<string>()
const asked = new Set<string>()

onProjectRefreshed(() => {
  for (const key of pictures.keys()) stale.add(key)
})

const keyOf = (id: string) => `${openedProject()?.folder ?? ''}#${id}`

export const componentPicture = (id: string) => pictures.get(keyOf(id))

/** Has a component's picture taken, unless the one there is still good. */
export async function takePicture(component: AppComponent): Promise<void> {
  const open = openedProject()
  const key = keyOf(component.id)
  if (!open || asked.has(key) || (pictures.has(key) && !stale.has(key))) return
  asked.add(key)
  stale.delete(key)
  try {
    const drawn = await native.draw(open.folder, component.id, sampleProps(component), true)
    const { picture: source = '', width, height } = drawn
    pictures.set(key, { source, width, height })
  } catch (error) {
    pictures.set(key, { failed: error instanceof Error ? error.message : String(error) })
  } finally {
    asked.delete(key)
  }
}
