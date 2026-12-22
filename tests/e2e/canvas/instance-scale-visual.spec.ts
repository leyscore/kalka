import { expect, test } from '@playwright/test'
import { pick } from 'es-toolkit/object'
import { toUint8Array } from 'js-base64'

import { computeAllLayouts, computeLayout } from '@kalka/core/layout'
import { materializeDocument } from '@kalka/fig'
import type { NodeChange } from '@kalka/kiwi/fig/codec'
import {
  reconcileVariableBindings,
  rescaleNodeTree,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

import bindings from '#tests/fixtures/nested-binding-ownership-records.json' with { type: 'json' }
import nestedScale from '#tests/fixtures/nested-layout-scale.json' with { type: 'json' }
import { expectDefined } from '#tests/helpers/assert'
import { expectPicture } from '#tests/helpers/editor/picture'
import { useEditor, type LayerPlan } from '#tests/helpers/editor/session'
import { absoluteConstraintRecords } from '#tests/helpers/fig/absolute-constraints'
import { inheritedNestedBindingRecords } from '#tests/helpers/fig/nested-binding'
import { installHostLayout } from '#tests/helpers/layout/host'

const editor = useEditor('/?test&no-chrome&no-rulers')

// The files are read and laid out here, in a render host of the test's own as unit tests have.
// The page only draws the boxes that come out.
let closeLayoutHost: (() => unknown) | undefined
test.beforeAll(() => {
  const host = installHostLayout()
  closeLayoutHost = () => host.close()
})
test.afterAll(() => closeLayoutHost?.())

/** What is drawn of a layer: neither its layout nor its bindings, which would move it again. */
const DRAWN = [
  ...(['type', 'x', 'y', 'width', 'height', 'visible'] as const),
  ...(['fills', 'strokes', 'cornerRadius', 'opacity'] as const)
] satisfies (keyof SceneNode)[]

/** A document read from the records of a .fig file, whose layers go by their number there. */
class SavedDocument {
  private constructor(
    readonly graph: SceneGraph,
    private readonly ids: ReadonlyMap<string, string>
  ) {}

  static read(records: NodeChange[], blobs: string[] = []): SavedDocument {
    const shapes = blobs.map((blob) => toUint8Array(blob))
    const { graph, sources } = materializeDocument(records, shapes, { derivedBounds: true })
    return new SavedDocument(graph, sources)
  }

  id(number: string): string {
    return expectDefined(this.ids.get(number), `layer ${number}`)
  }

  /** The first layer inside another one. */
  inside(id: string): SceneNode {
    return expectDefined(this.graph.getChildren(id).at(0), `a layer in ${id}`)
  }

  /** The layer as it is now, to be drawn on the page. */
  drawn(id: string): LayerPlan {
    const node = expectDefined(this.graph.getNode(id), `layer ${id}`)
    const holds = node.childIds.map((child) => this.drawn(child))
    return { ...pick(node, DRAWN), name: id, holds }
  }
}

/** Draws layers side by side, seen from close, and compares them with the picture of that name. */
async function expectDrawn(name: string, layers: LayerPlan[], zoom = 6) {
  await editor.arrange(layers.map((layer, index) => ({ ...layer, x: 20 + index * 60, y: 20 })))
  await editor.lookAt({ zoom, panX: 0, panY: 0 })
  await editor.canvas.waitForRender()
  await expectPicture(editor, name)
}

test('a layer held to the right and the bottom follows the size of the instance', async () => {
  const saved = SavedDocument.read(absoluteConstraintRecords())
  const instance = saved.id('1:4')
  const { x, y, width, height } = saved.inside(instance)
  expect([x, y, width, height]).toEqual([180, 10, 10, 100])
  await expectDrawn('absolute-constraint-resize', [saved.drawn(instance)], 2)
})

test('padding inside a scaled instance is right as saved, and once edited', async () => {
  const [before, edited] = (['before', 'edited'] as const).map((phase) => {
    const root: NodeChange = { guid: { sessionID: 0, localID: 0 }, type: 'DOCUMENT' }
    const records = [root, ...(nestedScale[phase] as NodeChange[])]
    const saved = SavedDocument.read(records, nestedScale.blobs)
    computeAllLayouts(saved.graph)
    return saved.drawn(saved.id(nestedScale.ids.instance))
  })
  await expectDrawn('nested-layout-scale', [before, edited])
})

test.describe('a chip in a card at half its size, whose padding is a variable', () => {
  const COMPONENT = '1:2'
  const OUTER_COMPONENT = '1:4'
  const CARD = '293733:8'
  const PADDING = '293742:7'

  /** The document, with the card and the chip in it laid out again when asked. */
  function openCard(records: NodeChange[]) {
    const saved = SavedDocument.read(records, bindings.blobs)
    const card = saved.id(CARD)
    const chip = saved.inside(card)
    const layOut = () => {
      for (const id of [chip.id, card]) computeLayout(saved.graph, id)
    }
    return { saved, graph: saved.graph, card, chip, layOut }
  }

  test('follows the variable, scaled once', async () => {
    const { saved, graph, card, chip, layOut } = openCard(inheritedNestedBindingRecords())
    const variable = graph.variables.get(chip.boundVariables.paddingLeft)
    const { valuesByMode, collectionId } = expectDefined(variable, 'the variable of the padding')
    layOut()
    expect(chip.paddingLeft).toBe(5)
    const before = saved.drawn(card)

    valuesByMode[graph.getNodeVariableModeId(chip.id, collectionId)] = 40
    reconcileVariableBindings(graph)
    layOut()
    expect(chip.paddingLeft).toBe(10)
    await expectDrawn('expression-layout-scale', [before, saved.drawn(card)])
  })

  test('follows its component when that is scaled', async () => {
    const { saved, graph, card } = openCard(inheritedNestedBindingRecords())
    rescaleNodeTree(graph, card, 0.5)
    computeAllLayouts(graph)
    const before = saved.drawn(card)

    const outer = saved.id(OUTER_COMPONENT)
    rescaleNodeTree(graph, saved.inside(outer).id, 2)
    graph.syncInstances(outer)
    computeAllLayouts(graph)
    const { width, paddingLeft } = saved.inside(card)
    expect([graph.getNode(card)?.width, width, paddingLeft]).toEqual([22.5, 12.5, 5])
    await expectDrawn('definition-layout-scale', [before, saved.drawn(card)])
  })

  for (const { edit, picture, top, right } of [
    { edit: 'its component gets more padding', picture: 'component', top: 2, right: 6 },
    { edit: 'the card is scaled down', picture: 'rescale', top: 0.5, right: 3 }
  ]) {
    test(`keeps its own scale and its variables when ${edit}`, async () => {
      const { saved, graph, card, chip, layOut } = openCard(bindings.nodeChanges as NodeChange[])
      for (const id of [card, chip.id]) graph.bindVariable(id, 'paddingRight', PADDING)
      reconcileVariableBindings(graph)
      layOut()
      const before = saved.drawn(card)

      if (picture === 'component') {
        const component = saved.id(COMPONENT)
        graph.updateNode(component, { paddingTop: 8 })
        graph.syncInstances(component)
      } else {
        rescaleNodeTree(graph, card, 0.5)
      }
      computeAllLayouts(graph)
      expect(chip).toMatchObject({ paddingTop: top, paddingRight: right })
      await expectDrawn(`${picture}-layout-scale`, [before, saved.drawn(card)])
    })
  }
})
