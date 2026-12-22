import { SceneGraph, type NodeType, type SceneNode } from '@kalka/scene-graph'

/** A page of components, made in one line each and found by name. */
export function componentLibrary() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id

  const add =
    (type: NodeType) =>
    (name: string, props: Partial<SceneNode> = {}, parentId = page) =>
      graph.createNode(type, parentId, { name, ...props })

  return {
    graph,
    page,
    component: add('COMPONENT'),
    componentSet: add('COMPONENT_SET'),
    frame: add('FRAME'),
    text: add('TEXT'),
    use(component: SceneNode, parentId = page): SceneNode {
      const instance = graph.createInstance(component.id, parentId)
      if (!instance) throw new Error(`${component.name} cannot be used there`)
      return instance
    }
  }
}
