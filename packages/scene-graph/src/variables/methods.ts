import type { SceneGraph } from '..'
import * as Bind from './bind'
import * as Collections from './collections'
import * as Resolve from './resolve'

/** What a function on a graph takes after the graph. */
export type Asked<F> = F extends (graph: SceneGraph, ...asked: infer A) => unknown ? A : never

/**
 * The graph's methods on its variables and their collections, each the function of its name in
 * this folder. Those that need new ids are on the graph itself, which makes them.
 */
export abstract class VariableMethods {
  addVariable(this: SceneGraph, ...asked: Asked<typeof Collections.addVariable>) {
    Collections.addVariable(this, ...asked)
  }

  removeVariable(this: SceneGraph, ...asked: Asked<typeof Collections.removeVariable>) {
    Collections.removeVariable(this, ...asked)
  }

  getVariablesByType(this: SceneGraph, ...asked: Asked<typeof Collections.getVariablesByType>) {
    return Collections.getVariablesByType(this, ...asked)
  }

  getVariablesForCollection(
    this: SceneGraph,
    ...asked: Asked<typeof Collections.getVariablesForCollection>
  ) {
    return Collections.getVariablesForCollection(this, ...asked)
  }

  addCollection(this: SceneGraph, ...asked: Asked<typeof Collections.addCollection>) {
    Collections.addCollection(this, ...asked)
  }

  removeCollection(this: SceneGraph, ...asked: Asked<typeof Collections.removeCollection>) {
    Collections.removeCollection(this, ...asked)
  }

  addMode(this: SceneGraph, ...asked: Asked<typeof Collections.addMode>) {
    Collections.addMode(this, ...asked)
  }

  removeMode(this: SceneGraph, ...asked: Asked<typeof Collections.removeMode>) {
    Collections.removeMode(this, ...asked)
  }

  renameMode(this: SceneGraph, ...asked: Asked<typeof Collections.renameMode>) {
    Collections.renameMode(this, ...asked)
  }

  setActiveMode(this: SceneGraph, ...asked: Asked<typeof Collections.setActiveMode>) {
    Collections.setActiveMode(this, ...asked)
  }

  setDefaultMode(this: SceneGraph, ...asked: Asked<typeof Collections.setDefaultMode>) {
    Collections.setDefaultMode(this, ...asked)
  }

  getActiveModeId(this: SceneGraph, ...asked: Asked<typeof Resolve.getActiveModeId>) {
    return Resolve.getActiveModeId(this, ...asked)
  }

  getNodeVariableModeId(this: SceneGraph, nodeId: string, collectionId: string) {
    return Resolve.getNodeVariableModeId(this, nodeId, collectionId)
  }

  bindVariable(this: SceneGraph, ...asked: Asked<typeof Bind.bindVariable>) {
    Bind.bindVariable(this, ...asked)
  }

  unbindVariable(this: SceneGraph, ...asked: Asked<typeof Bind.unbindVariable>) {
    Bind.unbindVariable(this, ...asked)
  }

  resolveVariable(this: SceneGraph, ...asked: Asked<typeof Resolve.resolveVariable>) {
    return Resolve.resolveVariable(this, ...asked)
  }

  resolveColorVariable(this: SceneGraph, ...asked: Asked<typeof Resolve.resolveColorVariable>) {
    return Resolve.resolveColorVariable(this, ...asked)
  }

  resolveNumberVariable(this: SceneGraph, ...asked: Asked<typeof Resolve.resolveNumberVariable>) {
    return Resolve.resolveNumberVariable(this, ...asked)
  }

  resolveVariableForNode(this: SceneGraph, ...asked: Asked<typeof Resolve.resolveVariableForNode>) {
    return Resolve.resolveVariableForNode(this, ...asked)
  }

  resolveColorVariableForNode(
    this: SceneGraph,
    ...asked: Asked<typeof Resolve.resolveColorVariableForNode>
  ) {
    return Resolve.resolveColorVariableForNode(this, ...asked)
  }

  resolveNumberVariableForNode(
    this: SceneGraph,
    ...asked: Asked<typeof Resolve.resolveNumberVariableForNode>
  ) {
    return Resolve.resolveNumberVariableForNode(this, ...asked)
  }

  resolveStringVariableForNode(
    this: SceneGraph,
    ...asked: Asked<typeof Resolve.resolveStringVariableForNode>
  ) {
    return Resolve.resolveStringVariableForNode(this, ...asked)
  }
}
