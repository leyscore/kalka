import { describe, expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'
import { findByName, PROPERTY_CASES } from '#core-tests/helpers/property-cases'
import { pick } from 'es-toolkit'

import { FigmaAPI } from '@kalka/core/figma-api'
import { createDefaultNode, SceneGraph } from '@kalka/scene-graph'

import { callDiff, patchFrom } from './helpers'

describe('every property a layer exports goes through a patch', () => {
  for (const { name, build, fields } of PROPERTY_CASES) {
    test(name, async () => {
      const graph = new SceneGraph()
      const pageId = expectDefined(graph.getPages()[0]).id
      const figma = new FigmaAPI(graph)
      const [wanted, bare] = [build(graph, pageId), build(graph, pageId)]
      const read = (tree: typeof wanted) =>
        pick(findByName(graph, tree.rootId, tree.target), fields)
      const target = findByName(graph, bare.rootId, bare.target)
      graph.updateNode(target.id, pick(createDefaultNode(() => target.id, target.type), fields))
      expect(read(bare)).not.toEqual(read(wanted))

      const ends = { from: bare.rootId, to: wanted.rootId }
      const patch = await patchFrom(figma, 'diff_create', ends)
      expect(await callDiff(figma, 'diff_apply', { patch })).toMatchObject({ failed: 0 })
      expect(read(bare)).toEqual(read(wanted))
      expect((await callDiff(figma, 'diff_create', ends)).diff).toBeNull()
    })
  }
})
