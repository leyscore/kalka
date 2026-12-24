import { exportFigFile, readFigFile } from '@kalka/core/io/formats/fig'
import { SceneGraph } from '@kalka/scene-graph'

const PAGES = ['Home', 'Pricing', 'About']

/** What each page of the site holds, by name. */
export const SITE_LAYERS: Record<string, string[]> = Object.fromEntries(
  PAGES.map((name) => [name, [`${name} card`, `${name} title`]])
)

/** A `.fig` of three pages as the app opens it: the first is loaded, the others still in the file. */
export async function openSiteOnFirstPage(): Promise<SceneGraph> {
  const site = new SceneGraph()
  for (const [index, name] of PAGES.entries()) {
    const page = index === 0 ? site.getPages()[0] : site.addPage(name)
    site.updateNode(page.id, { name })
    const card = site.createNode('FRAME', page.id, {
      name: `${name} card`,
      width: 320,
      height: 200
    })
    site.createNode('TEXT', card.id, { name: `${name} title`, text: `The ${name} page` })
  }
  const file = new File([Uint8Array.from(await exportFigFile(site))], 'Site.fig')
  return readFigFile(file, { populate: 'first-page' })
}

/** The names of the layers each page holds, by the page's name. */
export function layersByPage(graph: SceneGraph): Record<string, string[]> {
  const inside = (id: string): string[] =>
    graph.getChildren(id).flatMap((node) => [node.name, ...inside(node.id)])
  return Object.fromEntries(graph.getPages().map((page) => [page.name, inside(page.id)]))
}
