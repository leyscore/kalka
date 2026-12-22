import type { Page } from '@playwright/test'

import { editorStore } from '../editor/store'

/** A Button component that says "Button", in a Card component, beside an instance of the Card. */
export async function createPropertyAuthoringScene(page: Page) {
  const store = await editorStore(page)
  return store.evaluate(({ graph, state: { currentPageId: here } }) => {
    const button = graph.createNode('COMPONENT', here, { name: 'Button', width: 120 })
    const label = graph.createNode('TEXT', button.id, { name: 'Label', text: button.name })
    const card = graph.createNode('COMPONENT', here, { name: 'Card', width: 200, y: 120 })
    graph.createInstance(button.id, card.id, { name: 'Action' })
    const placed = graph.createInstance(card.id, here, { x: 300, y: 120 })
    if (!placed) throw new Error('The card has no instance')
    return {
      buttonId: button.id,
      labelId: label.id,
      cardId: card.id,
      cardInstanceId: placed.id
    }
  })
}

export type PropertyAuthoringScene = Awaited<ReturnType<typeof createPropertyAuthoringScene>>

export const selectNode = async (page: Page, nodeId: string) =>
  (await editorStore(page)).evaluate((store, id) => store.select([id]), nodeId)

/** The properties of a component, without the ids they were given. */
export const componentPropertyDefinitions = async (page: Page, componentId: string) =>
  (await editorStore(page)).evaluate(
    ({ graph }, id) =>
      graph.getNode(id)?.componentPropertyDefinitions.map(({ name, type, defaultValue }) => ({
        name,
        type,
        defaultValue
      })) ?? [],
    componentId
  )

/** What the instance called `nestedName`, inside another instance, says; null if it is not there. */
export const nestedInstanceText = async (page: Page, instanceId: string, nestedName: string) =>
  (await editorStore(page)).evaluate(
    ({ graph }, [outer, name]) => {
      const inner = graph.getChildren(outer).find((layer) => layer.name === name)
      const says = inner && graph.getChildren(inner.id).find(({ type }) => type === 'TEXT')
      return says?.text ?? null
    },
    [instanceId, nestedName]
  )
