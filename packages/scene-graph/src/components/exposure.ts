import type { SceneGraph } from '../index'
import { instanceMainComponent } from '../instances/main-component'
import { walkInstanceSources } from '../instances/source-walk'
import { closestAround, isInstance, layersInside } from '../tree'
import type { SceneNode } from '../types'
import { componentPropertyDefinitions } from './properties'

/**
 * Exposing an instance that sits in a component shows its properties on the component's own
 * instances. Only a component's own instances can be: what is inside them is not the component's.
 */
export function exposableInstances(graph: SceneGraph, componentId: string): SceneNode[] {
  const component = graph.getNode(componentId)
  if (!component) return []
  return layersInside(graph, component, (layer) => !isInstance(layer)).filter(isInstance)
}

/** In an instance, the copies of the instances that its component exposes. */
export function exposedInstances(graph: SceneGraph, instance: SceneNode): SceneNode[] {
  const exposed: SceneNode[] = []
  walkInstanceSources(graph, instance, (source, copy) => {
    if (source.isExposedInstance && isInstance(source)) exposed.push(copy)
    return !isInstance(source)
  })
  return exposed
}

/** What keeps an instance from being exposed, as Figma has it. */
export type InstanceExposureIssue = 'not-in-component' | 'not-primary' | 'nothing-to-expose'

/** What keeps this instance from being exposed, or null when nothing does. */
export function instanceExposureIssue(
  graph: SceneGraph,
  instance: SceneNode
): InstanceExposureIssue | null {
  const holder = closestAround(
    graph,
    instance,
    ({ type }) => type === 'INSTANCE' || type === 'COMPONENT' || type === 'COMPONENT_SET'
  )
  if (!holder) return 'not-in-component'
  // Inside another instance it is a copy, and follows what the instance it copies does.
  if (isInstance(holder)) return 'not-primary'
  if (componentPropertyDefinitions(graph, instance).length > 0) return null
  const component = instanceMainComponent(graph, instance)
  const inner = component ? exposableInstances(graph, component.id) : []
  return inner.some(({ isExposedInstance }) => isExposedInstance) ? null : 'nothing-to-expose'
}
