import { exposableInstances } from '@kalka/scene-graph'

import type { EditorContext } from '#core/editor/types'

import { componentAuthoringContext } from './context'
import {
  createComponentProperty,
  deleteComponentProperty,
  moveComponentProperty,
  renameComponentProperty,
  setComponentPropertyDefault
} from './definitions'
import {
  bindComponentProperty,
  exposeComponentProperty,
  getComponentPropertyBindings,
  setInstanceExposed
} from './links'

/**
 * A main component's text, boolean and swap properties: the properties themselves (in
 * `definitions`), and the layers they drive (in `links`).
 */
export function createComponentAuthoringActions(ctx: EditorContext) {
  const edit =
    <Args extends unknown[], Result>(command: (ctx: EditorContext, ...args: Args) => Result) =>
    (...args: Args): Result =>
      command(ctx, ...args)

  return {
    getComponentPropertyAuthoring: (nodeId: string) => componentAuthoringContext(ctx.graph, nodeId),
    getComponentPropertyBindings: edit(getComponentPropertyBindings),
    getExposableInstances: (componentId: string) => exposableInstances(ctx.graph, componentId),
    createComponentProperty: edit(createComponentProperty),
    exposeComponentProperty: edit(exposeComponentProperty),
    bindComponentProperty: edit(bindComponentProperty),
    renameComponentProperty: edit(renameComponentProperty),
    setComponentPropertyDefault: edit(setComponentPropertyDefault),
    deleteComponentProperty: edit(deleteComponentProperty),
    moveComponentProperty: edit(moveComponentProperty),
    setInstanceExposed: edit(setInstanceExposed)
  }
}
