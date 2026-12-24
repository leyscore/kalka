import { expect, type Locator } from '@playwright/test'

import type { ComponentPropertyDefinition } from '@kalka/scene-graph'

import { openLayerSection, propertySection } from '#tests/helpers/properties'

import type { EditorSession, LayerPlan, Point } from './session'

/** A property of a component set whose variants each have one of these values. */
export function variantProperty(
  name: string,
  variantOptions: string[],
  defaultValue = variantOptions[0]
): ComponentPropertyDefinition {
  return { id: `prop:${name}`, name, type: 'VARIANT', defaultValue, variantOptions }
}

/** One variant, named as Figma names it: `Size=Small, Tone=Brand`. */
export function variant(
  values: Record<string, string>,
  fields: Partial<LayerPlan> = {}
): LayerPlan {
  const name = Object.entries(values)
    .map(([property, value]) => `${property}=${value}`)
    .join(', ')
  return { type: 'COMPONENT', name, componentPropertyValues: values, ...fields }
}

/** Returns the id of the new instance, which goes on the current page without a `parentId`. */
export async function placeInstance(
  editor: EditorSession,
  componentId: string,
  at: Point,
  parentId?: string
): Promise<string> {
  const id = await editor.page.evaluate(
    ([component, place, parent]) => {
      const store = window.kalka?.getStore?.()
      return store?.graph.createInstance(component, parent ?? store.state.currentPageId, place)?.id
    },
    [componentId, at, parentId] as const
  )
  if (!id) throw new Error(`No component ${componentId} to make an instance of`)
  await editor.canvas.waitForRender()
  return id
}

/** Preview on the canvas, where components with a behaviour answer as they would in a page. */
export class PreviewDesk {
  constructor(private readonly editor: EditorSession) {}

  private get leaveButton(): Locator {
    return this.editor.page.getByRole('button', { name: /Leave preview/ })
  }

  /** The live island that runs a top-level layer. */
  island(layerId: string): Locator {
    return this.editor.page.locator(`[data-island="${layerId}"]`)
  }

  async start(): Promise<void> {
    await this.editor.press('Mod+Alt+Enter')
    await expect(this.leaveButton).toBeVisible()
  }

  async leave(how: 'Escape' | 'button' = 'button'): Promise<void> {
    if (how === 'button') await this.leaveButton.click()
    else await this.editor.press('Escape')
    await expect(this.leaveButton).toHaveCount(0)
  }

  /** Gives the selected component a behaviour, and returns the panel section that sets it up. */
  async addBehaviour(name: RegExp): Promise<Locator> {
    await openLayerSection(this.editor.page, 'behaviour')
    const section = propertySection(this.editor.page, 'Behaviour')
    await section.getByRole('button', { name: 'Add behaviour' }).click()
    await this.editor.page.getByRole('option', { name }).click()
    return section
  }
}
