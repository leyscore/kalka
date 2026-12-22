import path from 'node:path'

import { captureLayer, figmaCaptureScript } from '#visual/document/capture'
import { compareCaptures, countCategories } from '#visual/document/compare'
import { groupDiagnostics } from '#visual/document/diagnostics'
import { CapturedNodeSchema } from '#visual/document/node'
import { askFigma } from '#visual/figma'
import { printJSON, REQUIRED_OUTPUT, writeJSON } from '#visual/options'
import { defineCommand } from 'citty'
import * as v from 'valibot'

import { materializeDocument, parseFigBuffer } from '@kalka/fig'
import type { InstancePathDiagnostic } from '@kalka/fig/instance-overrides'

export default defineCommand({
  meta: {
    name: 'interpreted-document',
    description: 'Compare an interpreted archive with the same document open in Figma'
  },
  args: {
    file: { type: 'string', required: true, description: 'The .fig file' },
    node: { type: 'string', required: true, description: 'Id of the layer to compare' },
    'figma-key': { type: 'string', required: true, description: 'Key of the open document' },
    output: REQUIRED_OUTPUT,
    'allow-partial-assignments': {
      type: 'boolean',
      default: false,
      description: 'Report component property assignments with no target instead of stopping'
    }
  },
  async run({ args }) {
    const { file, node, output, 'figma-key': fileKey } = args
    const oracle = await askFigma(
      figmaCaptureScript(fileKey, node),
      v.object({
        fileKey: v.literal(fileKey),
        rootId: v.literal(node),
        nodes: v.array(CapturedNodeSchema)
      })
    )

    const diagnostics: InstancePathDiagnostic[] = []
    const assignmentDiagnostics: unknown[] = []
    const { nodeChanges, blobs, images } = parseFigBuffer(await Bun.file(file).arrayBuffer())
    const { graph, sources } = materializeDocument(nodeChanges, blobs, {
      images: new Map(images),
      derivedBounds: true,
      onUnresolvedProperty: (diagnostic) => diagnostics.push(diagnostic),
      onUnresolvedAssignment: args['allow-partial-assignments']
        ? (diagnostic) => assignmentDiagnostics.push(diagnostic)
        : undefined
    })
    const root = sources.get(node)
    if (!root) throw new Error(`The interpreted document lacks ${node}`)
    const actual = captureLayer(graph, root, sources)
    const differences = compareCaptures(oracle.nodes, actual)
    const groupedDiagnostics = groupDiagnostics(diagnostics)

    const reports = {
      oracle,
      actual,
      differences,
      diagnostics,
      assignmentDiagnostics,
      groupedDiagnostics
    }
    for (const [name, report] of Object.entries(reports))
      await writeJSON(path.join(output, `${name}.json`), report)
    printJSON({
      partialAssignmentCallbacks: assignmentDiagnostics.length,
      expectedNodes: oracle.nodes.length,
      actualNodes: actual.length,
      differences: countCategories(differences),
      uniqueUnresolvedPaths: groupedDiagnostics.length,
      unresolvedCallbacks: diagnostics.length
    })
    if (differences.length > 0 || assignmentDiagnostics.length > 0) process.exitCode = 1
  }
})
