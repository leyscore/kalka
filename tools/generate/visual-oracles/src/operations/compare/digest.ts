import { captureDocument } from '#visual/document/capture'
import { compareCaptures, countCategories } from '#visual/document/compare'
import { CapturedNodeSchema } from '#visual/document/node'
import { printJSON } from '#visual/options'
import { defineCommand } from 'citty'
import * as v from 'valibot'

import { materializeFigArchive } from '@kalka/fig'

const BaselineSchema = v.pipe(v.string(), v.parseJson(), v.array(CapturedNodeSchema))

export default defineCommand({
  meta: {
    name: 'digest',
    description: 'Capture every page the .fig reader produces, and compare with an earlier capture'
  },
  args: {
    file: { type: 'string', required: true, description: 'The .fig file' },
    out: { type: 'string', description: 'Where to save the capture' },
    baseline: { type: 'string', description: 'A saved capture to compare with' },
    show: { type: 'string', default: '20', description: 'How many differences to print' }
  },
  async run({ args }) {
    // A change to the reader often moves these too, and no layer shows it.
    const unresolved = { assignment: 0, property: 0, binding: 0, component: 0 }
    const { graph, sources } = materializeFigArchive(await Bun.file(args.file).arrayBuffer(), {
      derivedBounds: true,
      onUnresolvedAssignment: () => unresolved.assignment++,
      onUnresolvedProperty: () => unresolved.property++,
      onUnresolvedBinding: () => unresolved.binding++,
      onMissingComponent: () => unresolved.component++
    })
    const nodes = captureDocument(graph, sources)
    if (args.out) await Bun.write(args.out, JSON.stringify(nodes))
    if (!args.baseline) {
      printJSON({ nodes: nodes.length, pages: graph.getPages().length, unresolved })
      return
    }

    const baseline = v.parse(BaselineSchema, await Bun.file(args.baseline).text())
    const differences = compareCaptures(baseline, nodes)
    printJSON({
      baselineNodes: baseline.length,
      nodes: nodes.length,
      differences: countCategories(differences),
      unresolved
    })
    for (const { path, field, category, expected, actual } of differences.slice(
      0,
      Number(args.show)
    )) {
      const change = `${JSON.stringify(expected)} -> ${JSON.stringify(actual)}`
      console.log(`  ${category} ${path.join(',')} ${field}: ${change}`)
    }
    if (differences.length > 0) process.exitCode = 1
  }
})
