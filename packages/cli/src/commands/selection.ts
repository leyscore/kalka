import { defineCommand } from 'citty'

import type { SceneNode } from '@kalka/scene-graph'

import { rpc } from '#cli/app/client'
import { targetOf } from '#cli/app/target'
import { appOptions } from '#cli/args'
import { details, layerTitle, list, plural, type NamedLayer } from '#cli/format'
import { heading, orStop, print, printJSON } from '#cli/output'

type SelectedLayer = NamedLayer & Pick<SceneNode, 'width' | 'height'> & { xpath: string | null }

export default defineCommand({
  meta: { description: 'Get current selection from the running app' },
  args: appOptions,
  run: ({ args }) =>
    orStop(async () => {
      const layers = await rpc<SelectedLayer[]>('selection', targetOf(args))
      if (args.json) return printJSON(layers)
      if (layers.length === 0) return print(['  No nodes selected.'])
      const rows = layers.map((layer) => ({
        header: layerTitle(layer),
        details: details({ size: `${layer.width}×${layer.height}`, xpath: layer.xpath })
      }))
      return print([heading(plural(layers.length, 'selected node')), list(rows)])
    })
})
