import { importWritten } from '@kalka/core/tools'
import type { SceneNode } from '@kalka/scene-graph'
import type { Vector } from '@kalka/scene-graph/primitives'

import { pointInMiddle } from '@/app/editor/canvas/middle'
import type { EditorStore } from '@/app/editor/session'

import { readMarks } from './code'
import { linkedTo } from './link'
import { native, type AppComponent, type PropValues } from './native'
import { placedComponents } from './placed'
import { openedProject } from './project'
import { sampleProps } from './samples'

/** What a drag of one of the app's components carries. */
export const APP_COMPONENT_MIME = 'application/x-kalka-app-component'

/** Between a component and its variants beside it. */
const GAP = 48

async function draw(
  editor: EditorStore,
  component: AppComponent,
  props: PropValues,
  name: string,
  place: (size: { width: number; height: number }) => Vector
): Promise<SceneNode | null> {
  const open = openedProject()
  if (!open) return null
  const { html, width, height } = await native.draw(open.folder, component.id, props)
  const code = readMarks(html)
  const { graph, state } = editor
  const made = await importWritten(graph, state.currentPageId, code.html, {
    windowWidth: Math.max(width, 1),
    place: { ...place({ width, height }), name }
  })
  if (!made) return null
  const link = { project: open.project.name, component: component.id, props }
  graph.updateNode(made.id, linkedTo(made, link))
  placedComponents(editor).follow(made.id, code)
  return made
}

/** Runs work that adds artboards as one step of the document's history, and selects them. */
async function asOneStep(
  editor: EditorStore,
  label: string,
  work: () => Promise<SceneNode[]>
): Promise<void> {
  const finish = editor.captureDocumentChange()
  let made: SceneNode[] = []
  try {
    made = await work()
    editor.runLayoutForNode(editor.state.currentPageId)
  } finally {
    const change = finish()
    const ids = made.map(({ id }) => id)
    if (ids.length > 0) {
      editor.select(ids)
      editor.pushUndoStep({
        label,
        forward: () => editor.restoreDocumentChange(change, 'after'),
        inverse: () => editor.restoreDocumentChange(change, 'before')
      })
      await editor.loadFontsForNodes(ids)
      editor.requestRender()
    }
  }
}

/** Puts a component of the open app on the canvas, around a point or in the middle of the view. */
export function placeComponent(
  editor: EditorStore,
  component: AppComponent,
  props: PropValues,
  at: Vector = pointInMiddle(editor)
): Promise<void> {
  return asOneStep(editor, 'Place component', async () => {
    const made = await draw(editor, component, props, component.name, ({ width, height }) => ({
      x: Math.round(at.x - width / 2),
      y: Math.round(at.y - height / 2)
    }))
    return made ? [made] : []
  })
}

/** Puts a component dragged from the assets panel where it was dropped. */
export async function dropComponent(editor: EditorStore, id: string, at: Vector): Promise<void> {
  const component = openedProject()?.project.components.find((one) => one.id === id)
  if (component) await placeComponent(editor, component, sampleProps(component), at)
}

/** Puts a component beside its artboard once for each other choice of a property. */
export function placeVariants(
  editor: EditorStore,
  artboard: SceneNode,
  component: AppComponent,
  props: PropValues,
  { name, options }: { name: string; options: readonly string[] }
): Promise<void> {
  return asOneStep(editor, 'Show variants', async () => {
    const made: SceneNode[] = []
    let y = artboard.y + artboard.height + GAP
    for (const option of options) {
      const label = `${component.name} ${option}`
      const at = { x: artboard.x, y }
      const one = await draw(editor, component, { ...props, [name]: option }, label, () => at)
      if (!one) continue
      made.push(one)
      y += one.height + GAP
    }
    return made
  })
}
