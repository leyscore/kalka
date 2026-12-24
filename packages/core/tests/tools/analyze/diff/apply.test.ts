import { describe, expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'
import { PROPERTY_CASES, subjectOf } from '#core-tests/helpers/property-cases'
import { pick } from 'es-toolkit'

import { FigmaAPI } from '@kalka/core/figma-api'
import { createDefaultNode, SceneGraph } from '@kalka/scene-graph'

import { callDiff, patchFrom } from './helpers'

describe('every property a layer exports goes through a patch', () => {
  for (const { name, draw, fields } of PROPERTY_CASES) {
    test(name, async () => {
      const graph = new SceneGraph()
      const pageId = expectDefined(graph.getPages()[0]).id
      const figma = new FigmaAPI(graph)
      const [wanted, bare] = [draw(graph, pageId), draw(graph, pageId)]
      const read = (root: typeof wanted) => pick(subjectOf(graph, root.id), fields)
      const target = subjectOf(graph, bare.id)
      graph.updateNode(
        target.id,
        pick(
          createDefaultNode(() => target.id, target.type),
          fields
        )
      )
      expect(read(bare)).not.toEqual(read(wanted))

      const ends = { from: bare.id, to: wanted.id }
      const patch = await patchFrom(figma, 'diff_create', ends)
      expect(await callDiff(figma, 'diff_apply', { patch })).toMatchObject({ failed: 0 })
      expect(read(bare)).toEqual(read(wanted))
      expect((await callDiff(figma, 'diff_create', ends)).diff).toBeNull()
    })
  }
})
